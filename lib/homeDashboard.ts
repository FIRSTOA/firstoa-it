import 'server-only';

/**
 * 홈 대시보드(/home) 데이터 — 각 메뉴의 원본(Supabase·구글시트·네이버 동기화·카톡 큐)에서 숫자만 모아 옴.
 * 구글시트(IT 재고·확인서)는 느려서 따로(Suspense로 나중에 채움), 나머지는 한꺼번에 동시에 읽음.
 * 어느 하나가 실패해도 그 카드만 "못 읽음"으로 표시하고 화면은 뜨게 — 모든 함수가 예외를 안 던짐.
 */
import { listPrepEvents, type PrepEventRow } from '@/app/shipment-prep/actions';
import { collectStatus, monthEnd, sumRows } from '@/lib/aiSubscription/aggregate';
import { loadAutoSummary } from '@/lib/aiSubscription/autoStatus';
import { loadDailyUsdKrw } from '@/lib/aiSubscription/fxDaily';
import { fxFromRows } from '@/lib/aiSubscription/money';
import { loadOutlookSummary } from '@/lib/aiSubscription/outlookStore';
import { countCheckReceipts, isAiMissingTable, listBatchRows, readFxRows, readSumRows } from '@/lib/aiSubscription/store';
import { AI_MAILBOX_LABEL } from '@/lib/aiSubscription/types';
import { summarizeReview } from '@/lib/billingAllocation';
import { buildContractsOverview } from '@/lib/contracts/clients';
import { addDaysYmd } from '@/lib/contracts/renewal';
import { readItasImportState } from '@/lib/itas/importer';
import { loadItasCounts } from '@/lib/itas/listQuery';
import type { ItasImportState } from '@/lib/itas/types';
import { countProblemSends, countSendsToday } from '@/lib/notice/sendStore';
import { isNoticeMissingTable } from '@/lib/notice/store';
import { nextBusinessDay } from '@/lib/businessDay';
import { whoGoes } from '@/lib/salesConfirms/deliveryMode';
import { readDeliveryHints } from '@/lib/salesConfirms/listQuery';
import { readConfirmPrepBadges } from '@/lib/salesConfirms/prepLink';
import { assetHasStatus } from '@/lib/filters';
import { getSheetsClient } from '@/lib/googleAuth';
import { withRepairPending } from '@/lib/inventory/repairPendingSource';
import { readInventoryAssets } from '@/lib/inventory/readSource';
import { isInventorySheetConfigured } from '@/lib/inventory/sheets';
import { failedEveryTab, inventoryReadShortWarning } from '@/lib/inventory/tabRead';
import {
  SALES_STATE_DELETED,
  importStateFromRow,
  isOtherSalesType,
  salesChangedSince,
  type SalesImportState,
  type SalesImportStateRow,
} from '@/lib/salesConfirms/types';
import { isPrepDone, isPrepInProgress, shortDateLabel } from '@/lib/shipmentPrep';
import {
  BILLING_LINES_TABLE,
  CALENDAR_TABLE,
  NOTICE_RULES_TABLE,
  RECEIVING_TABLE,
  SALES_CONFIRMS_TABLE,
  SALES_CONFIRM_WORK_TABLE,
  SALES_IMPORT_STATE_TABLE,
  STOCKTAKE_TABLE,
  createAdminClient,
  isSupabaseConfigured,
} from '@/lib/supabase/server';

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------- 날짜(한국 시간) ----------

/** 한국 시간 오늘 'YYYY-MM-DD' */
export function kstToday(): string {
  return new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
}

function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fmtYmd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// 다음 영업일은 lib/businessDay.ts(순수 — 확인서 목록 화면도 같이 씀)

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** 맨 위 날짜 줄: "11월 18일 수요일" + "2026 · 4분기 · 11월 3주차" */
export function todayHeading(ymd: string): { title: string; sub: string } {
  const d = parseYmd(ymd);
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).getUTCDay();
  const weekOfMonth = Math.ceil((day + first) / 7);
  return {
    title: `${month}월 ${day}일 ${WEEKDAYS[d.getUTCDay()]}요일`,
    sub: `${d.getUTCFullYear()} · ${Math.ceil(month / 3)}분기 · ${month}월 ${weekOfMonth}주차`,
  };
}

/** "방금" / "12분 전" / "3시간 전" / "어제" / "11/12" */
export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return '-';
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff)) return '-';
  const min = Math.floor(diff / 60000);
  if (min < 1) return '방금';
  if (min < 60) return `${min}분 전`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}시간 전`;
  const days = Math.floor(h / 24);
  if (days === 1) return '어제';
  if (days < 7) return `${days}일 전`;
  const k = new Date(new Date(iso).getTime() + 9 * 3600_000);
  return `${k.getUTCMonth() + 1}/${k.getUTCDate()}`;
}

// ---------- 업무 현황 카드 ----------

export type Tone = 'good' | 'warn' | 'bad' | 'muted';
export type Metric = { label: string; value: string | number; tone?: Tone };
export type WorkCard = {
  key: string;
  title: string;
  icon: string;
  href: string;
  metrics: Metric[];
  /** 지금 손봐야 할 것 한 줄(없으면 "이상 없음") */
  alert: string | null;
  /** 카드 위 띠 색 */
  tone: Tone;
  error?: string;
};

function errorCard(key: string, title: string, icon: string, href: string, error: string): WorkCard {
  return { key, title, icon, href, metrics: [], alert: null, tone: 'muted', error };
}

const isPrepared = (e: PrepEventRow) => Object.values(e.prepChecks).some(isPrepDone);
/** 상대방(위탁사)이 가는 건 — 준비할 숫자에서 뺌(2026-12-10 DM10, 출고 준비 화면 잔여와 같은 계산) */
const isNotOurs = (e: PrepEventRow) => whoGoes(e.delivery, e.consignPrep.value).notOurs;

export type PrepStatus = 'done' | 'doing' | 'waiting';
export function prepStatusOf(e: PrepEventRow): PrepStatus {
  const entries = Object.values(e.prepChecks);
  if (entries.some(isPrepDone)) return 'done';
  if (entries.some((x) => isPrepInProgress(x) || !!x?.overhaul_at)) return 'doing';
  return 'waiting';
}

export type PrepOverview = {
  card: WorkCard;
  today: string;
  target: string;
  todayEvents: PrepEventRow[];
  targetEvents: PrepEventRow[];
};

/** 출고 준비 — 오늘 준비할 것 = 다음 영업일 출고분, 오늘 출고분은 완료 보고(카톡) 발송 여부 */
export async function loadPrepOverview(today: string): Promise<PrepOverview> {
  const target = nextBusinessDay(today);
  const base = { today, target, todayEvents: [] as PrepEventRow[], targetEvents: [] as PrepEventRow[] };
  try {
    const res = await listPrepEvents();
    if (!res.ok) return { ...base, card: errorCard('prep', '출고 준비', '✨', '/shipment-prep', res.error) };
    const todayEvents = res.events.filter((e) => e.date === today);
    const targetEvents = res.events.filter((e) => e.date === target);
    const remaining = targetEvents.filter((e) => !isPrepared(e) && !isNotOurs(e)).length;
    // 상대방(위탁사)이 가는 건은 우리가 완료 보고를 안 보내므로 '보고 미발송'에서도 뺌(2026-12-10 팀장 결정 — 준비 잔여와 같은 판정)
    const unreported = todayEvents.filter((e) => !e.reportSent && !isNotOurs(e)).length;
    // 보낸 완료 보고 중 IT재고 위치를 못 바꾼 것(목록 범위 -14~+60일 전체)
    const stockProblemEvents = res.events.filter((e) => e.stockProblem > 0);
    const stockProblemUnits = stockProblemEvents.reduce((n, e) => n + e.stockProblem, 0);
    const stockAlert = stockProblemEvents.length
      ? `IT재고 반영 안 된 완료 보고 ${stockProblemEvents.length}건(${stockProblemUnits}대) — 출고 준비에서 완료 보고를 열어 [재고 다시 반영]`
      : null;
    const mainAlert = remaining
      ? `${shortDateLabel(target)} 출고분 중 준비 안 된 일정 ${remaining}건`
      : unreported
        ? `오늘 출고분 중 완료 보고(카톡) 안 보낸 일정 ${unreported}건`
        : null;
    return {
      ...base,
      todayEvents,
      targetEvents,
      card: {
        key: 'prep',
        title: '출고 준비',
        icon: '✨',
        href: '/shipment-prep',
        metrics: [
          { label: `${shortDateLabel(target)} 출고`, value: targetEvents.length },
          { label: '준비 잔여', value: remaining, tone: remaining ? 'bad' : 'good' },
          { label: '오늘 출고', value: todayEvents.length },
          { label: '보고 미발송', value: unreported, tone: unreported ? 'warn' : undefined },
        ],
        alert: [mainAlert, stockAlert].filter(Boolean).join(' · ') || null,
        tone: remaining ? 'bad' : unreported || stockAlert ? 'warn' : 'good',
      },
    };
  } catch (err) {
    return { ...base, card: errorCard('prep', '출고 준비', '✨', '/shipment-prep', errMsg(err)) };
  }
}

/**
 * Supabase 는 한 번에 최대 1000줄만 돌려줌(.limit 을 더 크게 줘도) — 끝까지 페이지로 읽음.
 * 건수만 필요하면 이것 말고 count: 'exact', head: true 로.
 */
async function readAllPages<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

/** 입고 — 대기·지연(예상입고일 지남)·오늘 예정·이번 달 완료 */
export async function loadReceivingCard(today: string): Promise<WorkCard> {
  const href = '/receiving';
  if (!isSupabaseConfigured()) return errorCard('receiving', '입고', '📥', href, 'Supabase 설정이 필요해요.');
  try {
    const supabase = createAdminClient();
    const monthStart = `${today.slice(0, 8)}01T00:00:00+09:00`;
    const [waitingRes, doneRes] = await Promise.all([
      supabase.from(RECEIVING_TABLE).select('expected_date').eq('status', '입고대기').limit(2000),
      supabase.from(RECEIVING_TABLE).select('id', { count: 'exact', head: true }).eq('status', '입고완료').gte('completed_at', monthStart),
    ]);
    if (waitingRes.error) throw waitingRes.error;
    const waiting = (waitingRes.data ?? []) as { expected_date: string | null }[];
    const late = waiting.filter((r) => r.expected_date && r.expected_date < today).length;
    const dueToday = waiting.filter((r) => r.expected_date === today).length;
    return {
      key: 'receiving',
      title: '입고',
      icon: '📥',
      href,
      metrics: [
        { label: '입고 대기', value: waiting.length },
        { label: '지연', value: late, tone: late ? 'bad' : 'good' },
        { label: '오늘 예정', value: dueToday },
        { label: '이번 달 완료', value: doneRes.count ?? '-' },
      ],
      alert: late ? `예상입고일 지난 입고 대기 ${late}건` : null,
      tone: late ? 'bad' : 'good',
    };
  } catch (err) {
    return errorCard('receiving', '입고', '📥', href, errMsg(err));
  }
}

/** 실재고 조사 — 진행중·이번 달 완료·마지막 조사 */
export async function loadStocktakeCard(today: string): Promise<WorkCard> {
  const href = '/stocktake';
  if (!isSupabaseConfigured()) return errorCard('stocktake', '실재고 조사', '📋', href, 'Supabase 설정이 필요해요.');
  try {
    const supabase = createAdminClient();
    const monthStart = `${today.slice(0, 8)}01T00:00:00+09:00`;
    // 완료 건수는 DB에서 셈 — 최근 몇백 줄만 읽어 세면 그 수에서 잘림(배포 직후 "297"이 그랬음)
    const [openRes, doneRes, lastRes] = await Promise.all([
      supabase.from(STOCKTAKE_TABLE).select('started_at').eq('status', '진행중'),
      supabase.from(STOCKTAKE_TABLE).select('id', { count: 'exact', head: true }).eq('status', '완료').gte('completed_at', monthStart),
      supabase.from(STOCKTAKE_TABLE).select('location,started_at').order('started_at', { ascending: false }).limit(1),
    ]);
    if (openRes.error) throw openRes.error;
    if (doneRes.error) throw doneRes.error;
    if (lastRes.error) throw lastRes.error;
    const open = (openRes.data ?? []) as { started_at: string }[];
    const stale = open.filter((r) => Date.now() - new Date(r.started_at).getTime() > 24 * 3600_000).length;
    const monthDone = doneRes.count ?? 0;
    const last = (lastRes.data?.[0] ?? null) as { location: string; started_at: string } | null;
    return {
      key: 'stocktake',
      title: '실재고 조사',
      icon: '📋',
      href,
      metrics: [
        { label: '진행중', value: open.length, tone: stale ? 'warn' : undefined },
        { label: '이번 달 완료', value: monthDone },
        { label: '마지막 조사', value: last ? relativeTime(last.started_at) : '-' },
      ],
      alert: stale ? `하루 넘게 진행중인 조사 ${stale}건 — 마무리(조사 종료)가 필요해요` : last ? `마지막: ${last.location}` : null,
      tone: stale ? 'warn' : 'good',
    };
  } catch (err) {
    return errorCard('stocktake', '실재고 조사', '📋', href, errMsg(err));
  }
}

function shortWon(n: number): string {
  if (Math.abs(n) >= 100_000_000) return `${(n / 100_000_000).toFixed(1)}억`;
  if (Math.abs(n) >= 10_000) return `${Math.round(n / 10_000).toLocaleString('ko-KR')}만`;
  return n.toLocaleString('ko-KR');
}

/** 청구 — 배분 확인 필요·이번 달 청구 건수·금액 */
export async function loadBillingCard(today: string): Promise<WorkCard> {
  const href = '/billing';
  if (!isSupabaseConfigured()) return errorCard('billing', '청구', '🧾', href, 'Supabase 설정이 필요해요.');
  try {
    const supabase = createAdminClient();
    const monthStart = `${today.slice(0, 8)}01`;
    // 이번 달 청구는 1000줄을 넘음 — 건수는 DB에서 세고, 금액은 페이지로 끝까지 읽어 더함
    const thisMonth = () =>
      supabase.from(BILLING_LINES_TABLE).select('amount').gte('billing_date', monthStart).lte('billing_date', today).neq('status', '취소');
    const [summary, countRes, amounts] = await Promise.all([
      summarizeReview(),
      supabase
        .from(BILLING_LINES_TABLE)
        .select('id', { count: 'exact', head: true })
        .gte('billing_date', monthStart)
        .lte('billing_date', today)
        .neq('status', '취소'),
      readAllPages<{ amount: number | string }>((from, to) => thisMonth().order('id').range(from, to)),
    ]);
    if (countRes.error) throw countRes.error;
    const monthCount = countRes.count ?? amounts.length;
    const sum = amounts.reduce((s, l) => s + Number(l.amount || 0), 0);
    const review = summary.rentals;
    return {
      key: 'billing',
      title: '청구',
      icon: '🧾',
      href: review ? '/billing?view=review' : href,
      metrics: [
        { label: '자산번호 없는 임대 건', value: review, tone: review ? 'warn' : 'good' },
        ...(summary.orphanLines > 0 ? [{ label: '임대 건 모르는 줄', value: summary.orphanLines }] : []),
        { label: '이번 달 건수', value: monthCount },
        { label: '이번 달 금액', value: `${shortWon(sum)}원` },
      ],
      alert: review ? `자산번호 없는 임대 건 ${review}개` : null,
      tone: review ? 'warn' : 'good',
    };
  } catch (err) {
    return errorCard('billing', '청구', '🧾', href, errMsg(err));
  }
}

/**
 * 계약 — 소프트웨어 계약의 30일 안 갱신·만료 / 날짜 지남 / 상세 미입력. firstoa-works 를 읽으므로 홈에선 Suspense 로.
 * works 를 못 읽어 임대리스트 사본으로 대신하면 제목에 "(사본 기준)". bad(빨강)는 안 씀 — warn 까지만.
 */
export async function loadContractsCard(): Promise<WorkCard> {
  const href = '/contracts';
  if (!isSupabaseConfigured()) return errorCard('contracts', '계약', '📑', href, 'Supabase 설정이 필요해요.');
  try {
    const o = await buildContractsOverview('sw');
    if (o.tablesMissing) {
      return errorCard('contracts', '계약', '📑', href, '계약 표를 아직 안 만들었어요 — supabase/contracts_schema.sql 먼저 실행');
    }
    if (o.source === 'none') return errorCard('contracts', '계약', '📑', href, o.sourceError ?? '거래처 목록을 못 읽었어요');
    const live = o.clients.filter((c) => c.state !== 'ended');
    const due = live.filter((c) => c.renewal === 'due30').length;
    const expired = live.filter((c) => c.renewal === 'expired').length;
    const needsDetail = live.filter((c) => c.needsDetail).length;
    // WORK 소프트웨어 임대중 줄인데 이어진 좌석이 없는 줄 수(설계 2026-12-22-sw-contract-seats.md §2-2 — seatLink.ts 한 곳에서 셈)
    const seatShortage = live.reduce((sum, c) => sum + c.seatShortage, 0);
    return {
      key: 'contracts',
      title: o.source === 'rental_copy' ? '계약 (사본 기준)' : '계약',
      icon: '📑',
      href,
      metrics: [
        { label: '30일 안 갱신·만료', value: due, tone: due ? 'warn' : 'good' },
        { label: '날짜 지남', value: expired, tone: expired ? 'warn' : 'good' },
        { label: '상세 미입력', value: needsDetail },
        { label: '좌석 모자람', value: seatShortage, tone: seatShortage > 0 ? 'warn' : undefined },
      ],
      alert: expired ? `날짜 지난 계약 ${expired}곳` : due ? `30일 안 갱신·만료 ${due}곳` : null,
      tone: expired || due ? 'warn' : 'good',
    };
  } catch (err) {
    return errorCard('contracts', '계약', '📑', href, errMsg(err));
  }
}

/**
 * IT 재고 카드 — 바로 출고 가능한 상품화완료가 핵심.
 * 읽기는 **입구 한 곳**(lib/inventory/readSource.ts)으로 — 스위치에 따라 구글시트 batchGet 1회 또는 앱에 담아 둔 사본(2026-12-18 M2).
 * 칸 묶음은 'count'(품목·자산번호·위치·비고) — 이 카드는 **상태별 대수와 악성 표시만** 세고 사양·모델을 안 보여 주기 때문입니다.
 * 홈 카드는 재고가 보조라 "📦 n분 전" 띠를 달지 않습니다(못 읽으면 지금처럼 카드에 "못 읽었어요").
 */
export async function loadInventoryCard(): Promise<WorkCard> {
  const href = '/';
  if (!isInventorySheetConfigured()) return errorCard('inventory', 'IT 재고', '🖥️', href, '재고 시트 설정이 필요해요.');
  try {
    const read = await readInventoryAssets('home-card', { fields: 'count' });
    // 앱 DB 를 못 읽었을 때(시트로 안 되돌아감 — R4): 숫자 대신 그 까닭을 그대로(0대로 보이지 않게)
    if (read.error) return errorCard('inventory', 'IT 재고', '🖥️', href, read.error.message);
    // 다섯 탭 다 못 읽으면 숫자 대신 "못 읽었어요"(0대로 보이지 않게), 일부만이면 숫자는 보여 주고 한 줄 경고(주황)
    if (failedEveryTab(read.failed)) {
      return errorCard('inventory', 'IT 재고', '🖥️', href, inventoryReadShortWarning(read.failed));
    }
    // 수리 보냄(입고 대장 수리입고예정·입고대기) 표시를 붙여 '수리중'을 IT 재고 리스트와 같은 합집합으로(2026-12-17).
    // 못 읽어도 빈 표라 숫자는 예전 그대로 — 카드가 죽지 않음.
    const items = await withRepairPending(read.assets);
    // 상태 판정은 lib/filters.ts assetHasStatus 한 곳 — IT 재고 리스트 상태 카드와 같은 함수
    const count = (s: string) => items.filter((a) => assetHasStatus(a, s)).length;
    const ready = count('상품화완료');
    const prepping = count('상품화준비중');
    const repair = count('수리중');
    const malicious = items.filter((a) => a.malicious).length;
    const partial = read.failed.length > 0;
    return {
      key: 'inventory',
      title: 'IT 재고',
      icon: '🖥️',
      href,
      metrics: [
        { label: '상품화완료', value: ready, tone: 'good' },
        { label: '상품화준비중', value: prepping },
        { label: '수리중', value: repair, tone: repair ? 'warn' : undefined },
        { label: '임대중', value: count('임대중') },
      ],
      alert: partial
        ? inventoryReadShortWarning(read.failed)
        : repair
          ? `수리중 ${repair}대`
          : malicious
            ? `악성 표시 ${malicious}대`
            : null,
      tone: partial || repair ? 'warn' : 'good',
    };
  } catch (err) {
    return errorCard('inventory', 'IT 재고', '🖥️', href, errMsg(err));
  }
}

/** 영업 확인서 가져오기 상태(⑤) — 표가 없거나 못 읽으면 null. 홈이 "10분 넘었나" 판단에도 씀 */
export async function loadSalesImportState(): Promise<SalesImportState | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const { data, error } = await createAdminClient().from(SALES_IMPORT_STATE_TABLE).select('*').eq('id', 'main').maybeSingle();
    if (error) return null;
    return importStateFromRow(data as SalesImportStateRow | null);
  } catch {
    return null;
  }
}

/**
 * 영업 확인서 — 새로 들어온 것 · 오늘·다음 영업일 납품인데 준비 안 끝난 것 · 영업에서 수정된 것
 * · 다음 영업일 납품인데 출고 일정 없음(4-1, 0이면 안 보임)(개인정보 없이 건수만).
 * 범위: 최근 30일에 받았거나 납품일이 일주일 전 이후인 건 중 끝나지 않은(출고·취소 아님) 건.
 */
export async function loadSalesConfirmCard(today: string): Promise<WorkCard> {
  const href = '/confirm-form';
  const title = '영업 확인서';
  const icon = '📋';
  if (!isSupabaseConfigured()) return errorCard('salesConfirm', title, icon, href, 'Supabase 설정이 필요해요.');
  try {
    const supabase = createAdminClient();
    const since = new Date(Date.now() - 30 * 24 * 3600_000).toISOString();
    const weekAgo = fmtYmd(new Date(parseYmd(today).getTime() - 7 * 24 * 3600_000));
    const confirmsAll = await readAllPages<{
      id: string;
      ver: number | null;
      payload_hash: string | null;
      delivery_date: string | null;
      sales_state: string | null;
      type: string | null;
    }>((from, to) =>
      supabase
        .from(SALES_CONFIRMS_TABLE)
        .select('id,ver,payload_hash,delivery_date,sales_state,type')
        .or(`first_seen_at.gte.${since},delivery_date.gte.${weekAgo}`)
        .order('id')
        .range(from, to),
    );
    // 숫자에서 뺌: 따로 보는 종류(판매·철수·이전)와 영업에서 지운 건
    const confirms = confirmsAll.filter((c) => !isOtherSalesType(c.type) && c.sales_state !== SALES_STATE_DELETED);
    // 영업에서 지웠는데 IT가 손댄 건 — 범위(최근 30일)와 상관없이 전부(옛 건도 놓치지 않게)
    const deletedRows = await readAllPages<{ id: string; type: string | null }>((from, to) =>
      supabase.from(SALES_CONFIRMS_TABLE).select('id,type').eq('sales_state', SALES_STATE_DELETED).order('id').range(from, to),
    );
    const deletedIds = deletedRows.filter((c) => !isOtherSalesType(c.type)).map((c) => c.id);
    let deletedBusy = 0;
    for (let i = 0; i < deletedIds.length; i += 200) {
      const { data, error } = await supabase
        .from(SALES_CONFIRM_WORK_TABLE)
        .select('confirm_id,status')
        .in('confirm_id', deletedIds.slice(i, i + 200));
      if (error) throw error;
      for (const w of (data ?? []) as { confirm_id: string; status: string | null }[]) {
        if (w.status === '준비중' || w.status === '준비완료' || w.status === '보류') deletedBusy++;
      }
    }
    type W = {
      confirm_id: string;
      status: string | null;
      first_opened_at: string | null;
      seen_ver: number | null;
      seen_hash: string | null;
      prep_event_id: string | null;
    };
    const work = new Map<string, W>();
    for (let i = 0; i < confirms.length; i += 200) {
      const ids = confirms.slice(i, i + 200).map((c) => c.id);
      const { data, error } = await supabase
        .from(SALES_CONFIRM_WORK_TABLE)
        .select('confirm_id,status,first_opened_at,seen_ver,seen_hash,prep_event_id')
        .in('confirm_id', ids);
      if (error) throw error;
      for (const w of (data ?? []) as W[]) work.set(w.confirm_id, w);
    }
    const target = nextBusinessDay(today);
    let isNew = 0;
    let urgent = 0;
    let changed = 0;
    const urgentIds: string[] = [];
    const targetIds: string[] = []; // 다음 영업일 납품(출고·취소 아님) — "출고 일정 없음" 알림 대상(4-1 F5·F18)
    for (const c of confirms) {
      const w = work.get(c.id);
      const status = w?.status || '접수';
      if (status === '출고' || status === '취소') continue;
      if (!w || !w.first_opened_at) isNew++;
      if (c.delivery_date && c.delivery_date >= today && c.delivery_date <= target && (status === '접수' || status === '준비중')) urgentIds.push(c.id);
      if (c.delivery_date === target) targetIds.push(c.id);
      const ver = c.ver ?? 0;
      if (w && salesChangedSince(w.seen_ver, ver)) changed++;
    }
    // 직송(매입처 → 고객사, 우리가 준비 안 함)은 "준비 안 끝남"에서 뺌(4-0 F29). 칸을 못 읽으면 빼지 않고 센다(로그에 code).
    // 상대방(위탁사)이 가는 건도 뺌(2026-12-10 DM10 — 확인서 목록 '준비하는 날'과 같은 readDeliveryHints).
    if (urgentIds.length) {
      const urgentSet = new Set(urgentIds);
      const dlv = await readDeliveryHints(
        supabase,
        confirms.filter((c) => urgentSet.has(c.id)).map((c) => ({ id: c.id, type: c.type })),
        work,
      );
      urgent = urgentIds.filter((id) => !dlv.modes.map.get(id)?.directShip && !dlv.map.get(id)?.who.notOurs).length;
    }
    // 다음 영업일 납품인데 출고 일정 없음(4-1 F5·F18, 주황) = 연결 상태 alertNoEvent — 판정은 prepLink 한 곳
    // (직송·'출고 일정 없음으로 두기'(none)·지움·취소는 거기서 빠짐, 따로 보는 종류·지움은 위 confirms 에서 이미 뺌).
    // 못 읽으면 카드 전체를 죽이지 않고 이 숫자만 "못 읽음"(로그 code 만).
    let noEvent = 0;
    let noEventFailed = false;
    if (targetIds.length) {
      try {
        const states = await readConfirmPrepBadges(targetIds);
        noEvent = targetIds.filter((id) => states[id]?.alertNoEvent).length;
      } catch (err) {
        noEventFailed = true;
        console.warn('[home] 영업 확인서 출고 일정 연결 읽기 실패', (err as { code?: string } | null)?.code ?? 'unknown');
      }
    }
    const noEventLabel = `${shortDateLabel(target)} 출고 일정 없음`;
    return {
      key: 'salesConfirm',
      title,
      icon,
      href,
      metrics: [
        ...(deletedBusy ? [{ label: '영업에서 지웠는데 준비 중', value: deletedBusy, tone: 'bad' as const }] : []),
        { label: '새로 들어옴', value: isNew, tone: isNew ? 'warn' : 'good' },
        { label: `${shortDateLabel(target)}까지 준비 안 끝남`, value: urgent, tone: urgent ? 'bad' : 'good' },
        { label: '영업에서 수정됨', value: changed, tone: changed ? 'warn' : 'good' },
        // 0이면 안 보임(F18), 못 읽으면 "못 읽음"(회색)
        ...(noEventFailed
          ? [{ label: noEventLabel, value: '못 읽음', tone: 'muted' as const }]
          : noEvent
            ? [{ label: noEventLabel, value: noEvent, tone: 'warn' as const }]
            : []),
      ],
      alert: deletedBusy
        ? `영업에서 지웠는데 IT가 준비 중인 확인서 ${deletedBusy}건 — 확인 필요`
        : urgent
        ? `${shortDateLabel(target)}까지 납품인데 준비 안 끝난 영업 확인서 ${urgent}건`
        : noEvent
          ? `${shortDateLabel(target)} 납품인데 네이버 출고 일정이 없는 영업 확인서 ${noEvent}건 — 영업에 일정 부탁`
          : changed
            ? `영업에서 수정된 확인서 ${changed}건 — 바뀐 내용 확인`
            : isNew
              ? `새로 들어온 영업 확인서 ${isNew}건`
              : null,
      tone: deletedBusy || urgent ? 'bad' : isNew || changed || noEvent ? 'warn' : 'good',
    };
  } catch (err) {
    const e = err as { code?: string; message?: string } | null;
    if (e?.code === '42P01' || e?.code === 'PGRST205' || /does not exist|could not find the table/i.test(e?.message ?? '')) {
      return errorCard('salesConfirm', title, icon, href, '영업 확인서 표를 아직 안 만들었어요 — supabase/sales_confirms_schema.sql 먼저 실행');
    }
    return errorCard('salesConfirm', title, icon, href, '영업 확인서를 읽지 못했어요');
  }
}

/** ITAS 받기 상태(CS 앱 'main'·시트 'sheet') — 표가 없거나 못 읽으면 null. 홈이 "10분 넘었나" 판단에도 씀 */
export async function loadItasImportState(): Promise<ItasImportState | null> {
  return readItasImportState();
}

/** 받기 성공 기록에 같이 남는 경고 code — 실패가 아님(components/itas/CsLinkBand.tsx WARN_CODES 와 같은 목록) */
const ITAS_WARN_CODES = ['need_sql', 'truncated', 'bad_shape'];
type ItasStateRow = { lastErrorCode: string; lastError: string } | null | undefined;
const itasIsWarn = (r: ItasStateRow) => !!r?.lastErrorCode && ITAS_WARN_CODES.includes(r.lastErrorCode);
const itasIsFail = (r: ItasStateRow) => !!r?.lastErrorCode && !ITAS_WARN_CODES.includes(r.lastErrorCode);

/**
 * ITAS — 새 접수(처리 줄 안 연 것) · 처리 중 · CS 에 안 보냄(ITAS 에는 적었지만 CS 로 저절로 못 간 것 — 설계 M33). 건수만(연락처·업체 없음).
 * 새 접수가 있으면 warn, CS 앱·시트 받기가 둘 다 실패면 muted(숫자는 그대로 보여 줌).
 */
export async function loadItasCard(): Promise<WorkCard> {
  const href = '/itas';
  const title = 'ITAS';
  const icon = '🛠';
  if (!isSupabaseConfigured()) return errorCard('itas', title, icon, href, 'Supabase 설정이 필요해요.');
  const r = await loadItasCounts();
  if (!r.ok) return errorCard('itas', title, icon, href, r.error);
  // 받기는 됐는데 일부만 알려 주는 경고(need_sql·truncated·bad_shape)는 실패로 안 셈
  const bothFailed = itasIsFail(r.state?.app) && itasIsFail(r.state?.sheet);
  return {
    key: 'itas',
    title,
    icon,
    href,
    metrics: [
      { label: '새 접수', value: r.new, tone: r.new ? 'warn' : 'good' },
      { label: '처리 중', value: r.doing },
      { label: '7일 이상 멈춤', value: r.stale, tone: r.stale ? 'warn' : 'good' },
      { label: 'CS 에 안 보냄', value: r.ours, tone: r.ours ? 'warn' : 'good' },
      ...(bothFailed ? [{ label: 'CS 앱·시트 받기', value: '실패', tone: 'muted' as const }] : []),
    ],
    alert:
      [
        r.promiseOverdue ? `방문 약속 지남 ${r.promiseOverdue}건` : '',
        r.stale ? `7일 이상 멈춘 ITAS ${r.stale}건` : '',
        r.new ? `새 ITAS 접수 ${r.new}건` : '',
      ]
        .filter(Boolean)
        .join(' · ') || null,
    tone: bothFailed ? 'muted' : r.promiseOverdue ? 'bad' : r.new || r.stale ? 'warn' : 'good',
  };
}

/**
 * 공지 — 켜진 예약 · 오늘 보냄 · 실패·모름 · 밀린 예약(켜졌는데 보낼 시각이 10분 넘게 지남 — 깨우는 장치 의심).
 * 건수만(count head — 예약은 부분 색인 it_notice_rules_due_idx, 실패·모름은 it_notice_sends_attention_idx, 오늘 보냄은 created_at 색인 — 설계 N14).
 * 실패·모름·밀림이 있으면 bad, 표가 없으면(순서표 43번 전) muted.
 */
export async function loadNoticeCard(): Promise<WorkCard> {
  const href = '/notice';
  const title = '공지';
  const icon = '📢';
  if (!isSupabaseConfigured()) return errorCard('notice', title, icon, href, 'Supabase 설정이 필요해요.');
  try {
    const supabase = createAdminClient();
    const lateIso = new Date(Date.now() - 10 * 60_000).toISOString();
    const [onRes, lateRes, sentToday, problems] = await Promise.all([
      supabase.from(NOTICE_RULES_TABLE).select('id', { count: 'exact', head: true }).eq('enabled', true).not('next_run_at', 'is', null),
      supabase.from(NOTICE_RULES_TABLE).select('id', { count: 'exact', head: true }).eq('enabled', true).lt('next_run_at', lateIso),
      countSendsToday(),
      countProblemSends(),
    ]);
    if (onRes.error) throw onRes.error;
    if (lateRes.error) throw lateRes.error;
    const late = lateRes.count ?? 0;
    return {
      key: 'notice',
      title,
      icon,
      href,
      metrics: [
        { label: '켜진 예약', value: onRes.count ?? 0 },
        { label: '오늘 보냄', value: sentToday },
        { label: '실패·모름', value: problems, tone: problems ? 'bad' : 'good' },
        { label: '밀린 예약', value: late, tone: late ? 'bad' : 'good' },
      ],
      alert:
        [
          late ? `보낼 시각이 10분 넘게 지났는데 안 간 예약 ${late}건 — 예약 장치 확인` : '',
          problems ? `카톡 실패·모름 공지 ${problems}건 — 보낸 기록에서 확인` : '',
        ]
          .filter(Boolean)
          .join(' · ') || null,
      tone: late || problems ? 'bad' : 'good',
    };
  } catch (err) {
    if (isNoticeMissingTable(err)) {
      return { key: 'notice', title, icon, href, metrics: [], alert: '공지 표가 아직 없어요 — 순서표 43번 SQL 먼저', tone: 'muted' };
    }
    return errorCard('notice', title, icon, href, '공지 숫자를 읽지 못했어요');
  }
}

/**
 * AI 구독 결제 — 이번 달 합계(원화) · 이번 달 예상(25일부터는 다음 달) · 확인할 것(로그인 없이도 보임 — 2026-12-16 사용자 결정,
 * 로그인을 'on' 으로 켜면 홈이 통째로 잠김). 표가 없으면(순서표 48번 전) muted.
 * - 예상은 그날 한 번 적어 둔 값(outlookStore) — 홈이 AI 를 부르지 않음. 아직 없으면 그 칸은 예전의 '지난달 모으기'.
 * - 매일 자동 받기를 켜 뒀으면('on') 그 상태(autoHealth — 대시보드와 같은 글)가 띠 색과 알림에 들어감. 자동 받기가 잘 돌면
 *   "지난달 안 모음" 알림은 뺌(메일함을 매일 봄). 시험·꺼짐이면 예전 그대로.
 * - 환율이 없어 원화를 못 구한 영수증은 0원으로 섞지 않고 몇 건 빠졌는지 알림.
 */
export async function loadAiSubscriptionCard(today: string): Promise<WorkCard> {
  const href = '/ai-subscription';
  const title = 'AI 구독 결제';
  const icon = '💳';
  const note = (alert: string): WorkCard => ({ key: 'ai-subscription', title, icon, href, metrics: [], alert, tone: 'muted' });
  if (!isSupabaseConfigured()) return errorCard('ai-subscription', title, icon, href, 'Supabase 설정이 필요해요.');
  try {
    const monthStart = `${today.slice(0, 7)}-01`;
    const [rows, fxRows, check, batches, days, outlook, auto] = await Promise.all([
      readSumRows(monthStart, monthEnd(today.slice(0, 7))),
      readFxRows(),
      countCheckReceipts(),
      // 지난달을 말일까지 덮으려면 지난달 말일(한국) 뒤에 올린 묶음이어야 함 → 그 뒤 것만
      listBatchRows({ limit: 1000, since: `${addDaysYmd(monthStart, -1)}T00:00:00+09:00` }),
      loadDailyUsdKrw(today),
      // 이 둘은 던지지 않음(없으면 null · 회색 한 줄)
      loadOutlookSummary(today),
      loadAutoSummary(today),
    ]);
    const sum = sumRows(rows, fxFromRows(fxRows, days));
    const status = collectStatus(batches, today);
    const autoOn = auto.mode === 'on';
    const late = autoOn && auto.tone === 'good' ? [] : status.filter((s) => s.overdue).map((s) => AI_MAILBOX_LABEL[s.mailbox]);
    const noWonOnly = sum.count > 0 && sum.noWonCount === sum.count;
    const todo = check + auto.openHolds;
    const autoAlert = autoOn && (auto.tone === 'bad' || auto.tone === 'warn') ? auto.line : '';
    const mark = outlook?.direction === 'up' ? '▲ ' : outlook?.direction === 'down' ? '▼ ' : '';
    return {
      key: 'ai-subscription',
      title,
      icon,
      href,
      metrics: [
        {
          // 카드 칸이 좁아 청구 카드처럼 만 단위로(정확한 값은 화면에서). 환율로 어림잡은 것은 '약'
          label: sum.estimated ? '이번 달 합계(약)' : '이번 달 합계',
          value: noWonOnly ? '환율 없음' : `${shortWon(sum.won)}원`,
          tone: sum.noWonCount ? 'warn' : undefined,
        },
        !outlook
          ? {
              label: '지난달 모으기',
              value: late.length ? '안 모음' : status.every((s) => s.lastMonthDone) ? '모음' : '아직',
              tone: late.length ? 'warn' : undefined,
            }
          : outlook.nextMid !== null
            ? { label: '다음 달 예상(약)', value: `${shortWon(outlook.nextMid)}원` }
            : { label: '이번 달 예상(약)', value: `${mark}${shortWon(outlook.mid)}원` },
        { label: '확인할 것', value: todo, tone: todo ? 'warn' : 'good' },
      ],
      alert:
        [
          autoAlert,
          late.length ? `지난달 AI 영수증 아직 안 모음(${late.join('·')})` : '',
          check ? `AI 영수증 확인 필요 ${check}건` : '',
          sum.noWonCount ? `원화를 몰라 합계에서 빠진 영수증 ${sum.noWonCount}건(환율을 못 찾음)` : '',
        ]
          .filter(Boolean)
          .join(' · ') || null,
      tone: autoAlert && auto.tone === 'bad' ? 'bad' : autoAlert || todo || late.length ? 'warn' : 'good',
    };
  } catch (err) {
    if (isAiMissingTable(err)) return note('AI 구독 결제 표가 아직 없어요 — 순서표 48번 SQL 먼저');
    return errorCard('ai-subscription', title, icon, href, 'AI 구독 결제 숫자를 읽지 못했어요');
  }
}

// ---------- 운영·시스템 상태 ----------

export type StatusTile = { key: string; label: string; value: string; detail?: string; tone: Tone };

async function timed<T>(fn: () => Promise<T>): Promise<{ ms: number; value: T | null; error: string | null }> {
  const t0 = Date.now();
  try {
    const value = await fn();
    return { ms: Date.now() - t0, value, error: null };
  } catch (err) {
    return { ms: Date.now() - t0, value: null, error: errMsg(err) };
  }
}

const speedTone = (ms: number, slow: number): Tone => (ms <= slow ? 'good' : ms <= slow * 3 ? 'warn' : 'bad');

/** 응답 시간은 지금 이 화면을 만들면서 실제로 한 번 재 본 값 */
export async function loadSystemStatus(opts: { sheet?: boolean } = {}): Promise<StatusTile[]> {
  const readSheet = opts.sheet !== false; // false = 공개 상태 창구(/api/health) — 구글시트는 읽지 않음(분당 한도 보호)
  const supabase = isSupabaseConfigured() ? createAdminClient() : null;
  const messengerUrl = process.env.MESSENGER_SUPABASE_URL || 'https://kkdiihazgzesbqxjytqv.supabase.co';
  const messengerKey = process.env.MESSENGER_SUPABASE_ANON_KEY || '';

  const [db, sheet, naver, outbox, report, salesImport, itasImport] = await Promise.all([
    timed(async () => {
      if (!supabase) throw new Error('설정 없음');
      const { error } = await supabase.from('it_prep_people').select('name').limit(1);
      if (error) throw error;
    }),
    timed(async () => {
      if (!readSheet) return;
      const id = process.env.GOOGLE_INVENTORY_SHEET_ID;
      if (!id) throw new Error('설정 없음');
      await getSheetsClient().spreadsheets.get({ spreadsheetId: id, fields: 'properties.title' });
    }),
    timed(async () => {
      if (!supabase) throw new Error('설정 없음');
      const { data, error } = await supabase
        .from(CALENDAR_TABLE)
        .select('naver_synced_at')
        .not('naver_synced_at', 'is', null)
        .order('naver_synced_at', { ascending: false })
        .limit(1);
      if (error) throw error;
      return (data?.[0] as { naver_synced_at: string } | undefined)?.naver_synced_at ?? null;
    }),
    timed(async () => {
      // 카톡봇은 보내고 나서 줄을 지우므로 남아 있는 줄 = 아직 안 나간 메시지
      if (!messengerKey) throw new Error('설정 없음');
      const res = await fetch(`${messengerUrl}/rest/v1/outbox?select=id`, {
        headers: { apikey: messengerKey, Authorization: `Bearer ${messengerKey}`, Prefer: 'count=exact', Range: '0-0' },
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const total = res.headers.get('content-range')?.split('/')[1];
      return total && total !== '*' ? Number(total) : null;
    }),
    timed(async () => {
      if (!supabase) throw new Error('설정 없음');
      const { data, error } = await supabase
        .from('it_prep_reports')
        .select('sent_at')
        .not('sent_at', 'is', null)
        .order('sent_at', { ascending: false })
        .limit(1);
      if (error) throw error;
      return (data?.[0] as { sent_at: string } | undefined)?.sent_at ?? null;
    }),
    loadSalesImportState(),
    readItasImportState(),
  ]);
  const si: SalesImportState | null = salesImport;
  const siOk = si?.lastSuccessAt ? new Date(si.lastSuccessAt).getTime() : null;
  const siStale = siOk === null || Date.now() - siOk > 30 * 60_000;
  const siTile: StatusTile = !process.env.SALES_EXPORT_KEY
    ? { key: 'salesImport', label: '영업 확인서 가져오기', value: '키 없음', detail: '영업 웹앱 연결 키가 아직 없어요', tone: 'muted' }
    : !si
      ? { key: 'salesImport', label: '영업 확인서 가져오기', value: '확인 불가', detail: '상태 표를 못 읽었어요(SQL 실행 전일 수 있어요)', tone: 'muted' }
      : {
          key: 'salesImport',
          label: '영업 확인서 가져오기',
          value: si.lastSuccessAt ? relativeTime(si.lastSuccessAt) : '기록 없음',
          detail: si.lastErrorCode ? si.lastError || '마지막 시도에 오류가 있었어요' : '홈·확인서 화면을 열 때 자동으로 가져와요',
          tone: si.lastErrorCode && siStale ? 'warn' : si.lastErrorCode || !si.lastSuccessAt ? 'muted' : 'good',
        };

  // ITAS 받기 — CS 앱(main)·IT AS접수 시트(sheet) 마지막 성공. 읽기만 하는 받기라 실패해도 다른 화면엔 영향 없음
  const itasApp = itasImport?.app ?? null;
  const itasSheet = itasImport?.sheet ?? null;
  const itasViaLabel = itasImport?.via === 'feed' ? 'CS 창구' : 'CS 앱';
  const itasFail = [
    itasIsFail(itasApp) ? `${itasViaLabel}: ${itasApp?.lastError || '문제가 있었어요'}` : '',
    itasIsFail(itasSheet) ? `시트: ${itasSheet?.lastError || '문제가 있었어요'}` : '',
  ]
    .filter(Boolean)
    .join(' / ');
  // 경고(일부만 받음)는 실패 글이 아니라 "주의"로
  const itasWarn = [itasIsWarn(itasApp) ? itasApp?.lastError : '', itasIsWarn(itasSheet) ? itasSheet?.lastError : ''].filter(Boolean).join(' / ');
  const itasOkMs = Math.max(
    itasApp?.lastSuccessAt ? new Date(itasApp.lastSuccessAt).getTime() : 0,
    itasSheet?.lastSuccessAt ? new Date(itasSheet.lastSuccessAt).getTime() : 0,
  );
  const itasTile: StatusTile = !itasImport
    ? { key: 'itasImport', label: 'ITAS 받기', value: '확인 불가', detail: '상태 표를 못 읽었어요(SQL 실행 전일 수 있어요)', tone: 'muted' }
    : {
        key: 'itasImport',
        label: 'ITAS 받기',
        value: `${itasViaLabel} ${relativeTime(itasApp?.lastSuccessAt)} · 시트 ${relativeTime(itasSheet?.lastSuccessAt)}`,
        detail: itasFail || (itasWarn ? `주의: ${itasWarn}` : 'ITAS 화면·홈을 열 때 받아요(저장한 처리를 CS 로 보내는 것은 저장할 때만)'),
        tone: itasFail ? (itasOkMs && Date.now() - itasOkMs < 30 * 60_000 ? 'warn' : 'muted') : itasWarn ? 'warn' : itasOkMs ? 'good' : 'muted',
      };

  const sha = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7);
  const commitMsg = process.env.VERCEL_GIT_COMMIT_MESSAGE?.split('\n')[0];
  const region = process.env.VERCEL_REGION;
  const naverAt = naver.value as string | null;
  const naverAgeH = naverAt ? (Date.now() - new Date(naverAt).getTime()) / 3600_000 : Infinity;
  const pending = outbox.value as number | null;

  const sheetTiles: StatusTile[] = readSheet
    ? [
        {
          key: 'sheet',
          label: '구글시트',
          value: sheet.error ? '응답 없음' : `응답 ${sheet.ms}ms`,
          detail: sheet.error ?? 'IT재고·확인서·소모품 시트',
          tone: sheet.error ? 'bad' : speedTone(sheet.ms, 700),
        },
      ]
    : [];

  return [
    {
      key: 'db',
      label: '데이터베이스(Supabase)',
      value: db.error ? '응답 없음' : `응답 ${db.ms}ms`,
      detail: db.error ?? '서울 리전',
      tone: db.error ? 'bad' : speedTone(db.ms, 300),
    },
    ...sheetTiles,
    {
      key: 'naver',
      label: '네이버 캘린더 반영',
      value: naver.error ? '확인 불가' : naverAt ? relativeTime(naverAt) : '기록 없음',
      detail: naver.error ?? '캘린더·출고 준비 화면을 열 때 + 매일 06:00 자동 점검',
      tone: naver.error ? 'bad' : naverAgeH <= 26 ? 'good' : 'warn',
    },
    {
      key: 'kakao',
      label: '카톡 발송 대기',
      value: outbox.error ? '확인 불가' : pending === null ? '-' : `${pending}건`,
      detail: outbox.error ? `메신저 큐를 못 읽었어요 (${outbox.error})` : pending ? '카톡봇이 아직 안 가져감 — 몇 분 넘게 그대로면 봇 확인' : '밀린 메시지 없음',
      tone: outbox.error ? 'muted' : pending ? 'warn' : 'good',
    },
    siTile,
    itasTile,
    {
      key: 'report',
      label: '마지막 완료 보고',
      value: report.error ? '확인 불가' : relativeTime(report.value as string | null),
      detail: report.error ?? '출고 준비 → 완료 카톡 발송 기준',
      tone: report.error ? 'muted' : 'good',
    },
    {
      key: 'deploy',
      label: '배포 버전',
      value: sha ?? '로컬',
      detail: sha ? `${commitMsg ? `${commitMsg.slice(0, 40)}${commitMsg.length > 40 ? '…' : ''} · ` : ''}서버 ${region ?? 'icn1'}` : '개발 PC에서 실행 중',
      tone: 'muted',
    },
  ];
}
