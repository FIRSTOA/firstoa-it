import 'server-only';

/**
 * 반출 보고 ③ IT재고 회수 입고 — 실행 한 곳(server-only, 'use server' 아님 — 액션은 app/withdrawal/actions.ts).
 * 설계 docs/tasks/2026-12-01-withdrawal-go-live-stock.md 맨 위 "사용자 답"(재고 위치) → S5~S16 · §4 연동 규칙 B(꼭 지킬 것).
 *
 * 흐름(보내기 뒤 after()·🔁 재고 다시 넣기가 같은 길):
 *   스위치·시험 확인(끔·시험이면 시트 호출 0, 차지도 안 함) → stock_started_at 조건부 차지(**시트 쓰기 전**, 한 번에 한 실행) →
 *   위치 검사(need_location 은 시트 안 씀) → listAllAssets **1번**(batchGet) → 기기마다 찾기·판정(stockRules — 순수) →
 *   updateAssetInSheet(줄 자산번호, {...줄, location, history}, 줄) — **before = 방금 읽은 줄**(바뀐 칸만·RAW·수식 칸 안 씀·쓰기 직전 줄 다시 읽어 자산번호 확인은 함수가 함) →
 *   기기마다 바로 기록(stock_applied / stock_issues — 내 차지 값일 때만, 차지를 잃으면 멈춤) → 12대 넘으면 기기 사이 3초 쉼·시간이 모자라면 멈춤.
 * - 시트에 쓰는 칸 = 위치·비고 두 칸뿐(category 안 바꿈·자산번호 칸 안 씀). SheetWriteRefused·실패는 issue(**applied 로 절대 안 적음**).
 * - 실행 결과·시트 값을 보관(캐시)하지 않음. 카톡(outbox)은 부르지 않음.
 * - 로그엔 code·상태 번호만(시트 오류 원문·행 값·자산번호 없음).
 * - 입고 대장 넘기기 = 앱 표 it_receiving_log 한 줄(시트 0), receiving_links 로 두 번 눌러도 한 줄.
 */
import { logAssetMovement } from '@/lib/inventory/movements';
import { readInventoryAssets } from '@/lib/inventory/readSource';
import { updateInventoryAsset } from '@/lib/inventory/rowUpdate';
import { isInventorySheetConfigured, isSheetWriteRefused } from '@/lib/inventory/sheets';
import { isNonStockShelf } from '@/lib/inventory/status';
import { failedEveryTab, isQuotaFailure } from '@/lib/inventory/tabRead';
import { receivingInputToRow } from '@/lib/receiving';
import { createAdminClient, LOCATION_FLOOR_MAP_TABLE, RECEIVING_TABLE, WITHDRAWAL_REPORTS_TABLE } from '@/lib/supabase/server';
import type { Asset } from '@/lib/types';
import { SERIAL_KEY_MIN_LENGTH, WITHDRAWAL_STOCK_ENABLED } from './config';
import { sameSerialKey, serialKey } from './serialKey';
import { isWithdrawalCategory, normalizeAssetId, sameAssetId } from './matchRules';
import {
  NO_ASSET_ID_MESSAGE,
  STOCK_LOCATION_REQUIRED_MESSAGE,
  ambiguousTailMessage,
  checkStockLocation,
  conditionOf,
  conflictMessage,
  findStockRow,
  judgeStockRow,
  reshippedMessage,
  resolveStockTarget,
  shortYmd,
  skippedMessage,
  stockMovementMemo,
  stockTail,
  tailCompany,
} from './stockRules';
import { isMissingVoidColumns, readWithdrawalStockSource, type WithdrawalStockSource } from './store';
import type {
  WithdrawalCategory,
  WithdrawalCondition,
  WithdrawalStockIssue,
  WithdrawalStockPreviewRow,
  WithdrawalUnit,
} from './types';

const T = WITHDRAWAL_REPORTS_TABLE;

/** 차지가 이보다 오래되면(결과 없는 기기가 남아 있어도) 끊긴 것으로 보고 다시 차지 가능(S12·S14 "끊김") */
export const STOCK_CLAIM_STALE_MS = 5 * 60_000;
/** 함수 한 번의 최대 시간 — app/withdrawal/new·[id] page.tsx 의 maxDuration = 300 과 맞출 것 */
const FUNCTION_MAX_MS = 300_000;
/** 남은 시간이 이보다 적으면 멈추고 나머지는 "시간 모자람 → 🔁"(S13) */
const STOCK_MIN_LEFT_MS = 30_000;
/** 이보다 많으면 기기 사이 3초 쉼(분당 약 20대 — 앱 전체가 같이 쓰는 분당 60회 한도 안, S13) */
const STOCK_REST_OVER = 12;
const STOCK_REST_MS = 3_000;

/** 요청이 시작된 때 → 재고 실행을 멈출 때(maxDuration − 30초) */
export function stockStopAt(requestStartMs: number): number {
  return requestStartMs + FUNCTION_MAX_MS - STOCK_MIN_LEFT_MS;
}

/** developer A 가 WithdrawalStockSource 에 더할 칸(취소 보고·대신 쓴 보고) — 아직 없어도 컴파일되게 선택 칸으로 받음 */
type ReplacesInfo = {
  reportDate: string;
  company: string;
  /** (선택·안 씀) 옛 보고 stock_applied 열쇠 — 열쇠는 보고마다 새로라 비교하지 않음 */
  applied?: string[];
  /** 옛 보고에서 stock_applied 에 든 기기의 자산번호·S/N(C5 대상 판정 — 없거나 비면 교체 없음) */
  appliedUnits?: { assetId: string; serial: string }[];
};
type VoidExt = { voidedAt?: string | null; replaces?: ReplacesInfo | null };
const voidedAtOf = (src: WithdrawalStockSource): string | null => (src as WithdrawalStockSource & VoidExt).voidedAt ?? null;
const replacesOf = (src: WithdrawalStockSource): ReplacesInfo | null => (src as WithdrawalStockSource & VoidExt).replaces ?? null;

/** 옛 보고가 IT재고에 넣었던 기기인지(C5) — 자산번호 같음 또는 S/N 열쇠 같음(5자 이상, sameSerialKey) */
export function wasAppliedBefore(unit: { assetId: string; serial: string }, rep: Pick<ReplacesInfo, 'appliedUnits'>): boolean {
  return (rep.appliedUnits ?? []).some(
    (o) => sameAssetId(unit.assetId, o.assetId) || (serialKey(unit.serial).length >= SERIAL_KEY_MIN_LENGTH && sameSerialKey(unit.serial, o.serial)),
  );
}

type PgErr = { code?: string } | null | undefined;
const logCode = (what: string, err: PgErr) => console.warn(`[withdrawal] ${what}`, err?.code ?? 'unknown');
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const nowIso = () => new Date().toISOString();
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

// ── 실패 이유(쉬운 말 — 원문 없음) ──────────────────────────────

function statusOf(err: unknown): number | null {
  const e = (typeof err === 'object' && err !== null ? err : {}) as { status?: unknown; code?: unknown; response?: { status?: unknown } | null };
  for (const v of [e.status, e.response?.status, e.code]) {
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{3}$/.test(v) ? Number(v) : NaN;
    if (n >= 400 && n < 600) return n;
  }
  return null;
}

/**
 * 시트 쓰기 실패 → stock_issues 문구. SheetWriteRefused 의 message 는 자산번호·칸 이름만 담도록 만든 글(lib/inventory/sheets.ts)이라 그대로,
 * 그 밖(구글 API 오류 등)은 원문을 쓰지 않고 상태 번호로만 쉬운 말(lib/syncFailure.ts sheetFailReason 과 같은 나눔 — 원문 꼬리만 뺌).
 */
function writeFailure(err: unknown): { message: string; quota: boolean; logTag: string } {
  if (isSheetWriteRefused(err)) {
    return { message: `IT재고 시트에 안 썼어요 — ${err.message}`, quota: false, logTag: `refused:${err.kind}` };
  }
  const status = statusOf(err);
  const raw = err instanceof Error ? err.message : String(err);
  const name = typeof err === 'object' && err !== null ? String((err as { name?: unknown }).name ?? '') : '';
  if (status === 429 || /quota|rate ?limit/i.test(raw)) {
    return { message: '구글시트 1분 사용 한도에 걸렸어요 — 1분쯤 뒤 🔁 재고 다시 넣기를 눌러 주세요.', quota: true, logTag: '429' };
  }
  if (status === 403) return { message: '구글시트 편집 권한이 없어요 — 관리자에게 알려 주세요.', quota: false, logTag: '403' };
  if (name === 'TimeoutError' || name === 'AbortError' || /timed? ?out|ETIMEDOUT|fetch failed|ECONNRESET|ECONNREFUSED|ENOTFOUND|socket hang up|network/i.test(raw)) {
    return { message: '구글시트에 연결하지 못했어요 — 잠시 뒤 🔁 재고 다시 넣기를 눌러 주세요.', quota: false, logTag: 'network' };
  }
  return {
    message: `IT재고 시트에 못 썼어요(${status ?? '알 수 없는 오류'}) — 잠시 뒤 🔁 재고 다시 넣기를 눌러 주세요.`,
    quota: false,
    logTag: String(status ?? 'unknown'),
  };
}

/** listAllAssets 가 다섯 탭 모두 못 읽음 → 기기마다 같은 문구 */
function allTabsFailedMessage(failed: readonly { status: number | null; message: string }[]): string {
  return failed.some(isQuotaFailure)
    ? '구글시트 1분 사용 한도에 걸려 IT재고를 못 읽었어요 — 1분쯤 뒤 🔁 재고 다시 넣기를 눌러 주세요.'
    : 'IT재고 시트를 못 읽었어요 — 잠시 뒤 🔁 재고 다시 넣기를 눌러 주세요.';
}

// ── 대상·진행 중 ────────────────────────────────────────────────

/**
 * 재고에 넣을 기기(S6) — 이 보고 units(들어온 기기만 — 안 들어온 줄 missing_units 는 units 가 아니라 절대 안 씀) 중
 * stock.want 이고 아직 안 넣은 것. 확인서 줄 기기(confirm_only 포함)·임대리스트 기록 기기·어디에도 없는 기기 모두.
 * retry 면 입고 대장으로 넘긴 기기(receiving_links)는 뺌(입고 대장이 맡음).
 */
function stockTargets(src: WithdrawalStockSource, retry: boolean): WithdrawalUnit[] {
  const applied = new Set(src.applied);
  return src.units.filter((u) => u.stock.want && !applied.has(u.key) && !(retry && src.receivingLinks[u.key]));
}

/** 지금 다른 실행이 넣는 중인지 — 차지가 5분 안이고, 넣을 기기 중 결과(넣음·이유)가 아직 없는 기기가 있음 */
export function stockRunInProgress(src: Pick<WithdrawalStockSource, 'startedAt' | 'units' | 'applied' | 'issues'>, now = Date.now()): boolean {
  if (!src.startedAt) return false;
  const t = Date.parse(src.startedAt);
  if (!Number.isFinite(t) || now - t >= STOCK_CLAIM_STALE_MS) return false;
  const applied = new Set(src.applied);
  return src.units.some((u) => u.stock.want && !applied.has(u.key) && !src.issues[u.key]);
}

// ── 차지·기록 ───────────────────────────────────────────────────

/**
 * 한 번에 한 실행(S12) — stock_started_at 을 "읽은 값과 같을 때만" 지금으로 바꿈(시트 쓰기 전). 같은 update 로 이번 대상의 옛 이유를 지움
 * (화면이 옛 결과 대신 "넣는 중"으로 봄). is_test = false 조건(시험 보고는 DB 검사도 막음). DB 가 준 문자열을 차지 표시로 기억.
 */
async function claimStock(
  src: WithdrawalStockSource,
  targetKeys: readonly string[],
): Promise<{ ok: true; token: string; issues: Record<string, WithdrawalStockIssue> } | { ok: false; why: 'raced' | 'error'; code?: string }> {
  const issues = { ...src.issues };
  for (const k of targetKeys) delete issues[k];
  const build = (withVoidCond: boolean) => {
    let q = createAdminClient().from(T).update({ stock_started_at: nowIso(), stock_issues: issues }).eq('id', src.id).eq('is_test', false);
    if (withVoidCond) q = q.is('voided_at', null); // 취소한 보고는 DB 단에서 차지 불가(C8)
    q = src.startedAt ? q.eq('stock_started_at', src.startedAt) : q.is('stock_started_at', null);
    return q.select('stock_started_at');
  };
  let { data, error } = await build(true);
  if (error && isMissingVoidColumns(error)) {
    // 블록 D(SQL) 전 배포 대비 안전망 — 칸이 없으면 조건 없이 다시(취소 자체가 SQL 전엔 안 됨)
    ({ data, error } = await build(false));
  }
  if (error) {
    logCode('재고 — 시작 표시(차지) 실패', error);
    return { ok: false, why: 'error', code: error.code };
  }
  const got = (data ?? []) as { stock_started_at: string | null }[];
  if (!got.length || !got[0].stock_started_at) return { ok: false, why: 'raced' };
  return { ok: true, token: got[0].stock_started_at, issues };
}

type RunState = { applied: Set<string>; issues: Record<string, WithdrawalStockIssue> };

/** 결과 기록 — 내 차지 값(stock_started_at = token)일 때만. 0줄 = 다른 실행이 차지함(lost) → 부른 쪽이 멈춤 */
async function recordStock(id: string, token: string, st: RunState): Promise<'ok' | 'lost' | 'error'> {
  const { data, error } = await createAdminClient()
    .from(T)
    .update({ stock_applied: [...st.applied], stock_issues: st.issues })
    .eq('id', id)
    .eq('stock_started_at', token)
    .select('id');
  if (error) {
    logCode('재고 — 결과 기록 실패', error);
    return 'error';
  }
  return (data ?? []).length ? 'ok' : 'lost';
}

// ── 실행 ────────────────────────────────────────────────────────

export type StockStartFail = {
  started: false;
  /** disabled: 스위치 끔 · test: 시험 보고 · missing: 보고 없음 · none: 넣을 기기 없음 · busy: 다른 실행이 넣는 중 · raced: 그 사이 다른 실행이 먼저 시작 · error: 못 읽음/못 씀 */
  reason: 'disabled' | 'test' | 'voided' | 'missing' | 'none' | 'busy' | 'raced' | 'error';
  message: string;
};
export type StockStartOk = {
  started: true;
  /** 이번에 넣을 대수 */
  count: number;
  /** 시트 일(차지 뒤) — after() 안에서 부름. 예외를 던지지 않음 */
  run: () => Promise<void>;
};

/**
 * 재고 넣기 시작 = 스위치·시험 확인 → 대상 → 진행 중 확인 → 차지까지(시트 0). 성공하면 run() 이 시트 일.
 * src 를 넘기면 다시 읽지 않음(🔁 이 방금 읽은 줄). 스위치 끔·시험 보고면 차지도 안 함(시트 호출 0 — 코드로).
 */
export async function startWithdrawalStock(
  id: string,
  opts: { stopAtMs: number; retry: boolean; src?: WithdrawalStockSource },
): Promise<StockStartOk | StockStartFail> {
  if (!WITHDRAWAL_STOCK_ENABLED) return { started: false, reason: 'disabled', message: 'IT재고 반영이 아직 꺼져 있어요.' };
  let src = opts.src ?? null;
  if (!src) {
    try {
      src = await readWithdrawalStockSource(id);
    } catch {
      return { started: false, reason: 'error', message: '보고를 못 읽어서 재고에 넣지 않았어요 — 잠시 뒤 🔁 재고 다시 넣기를 눌러 주세요.' };
    }
  }
  if (!src) return { started: false, reason: 'missing', message: '보고를 찾지 못했어요.' };
  if (src.isTest) return { started: false, reason: 'test', message: '시험 보고는 IT재고에 넣지 않아요.' };
  if (voidedAtOf(src)) return { started: false, reason: 'voided', message: '취소한 보고는 IT재고에 넣지 않아요.' };
  if (stockRunInProgress(src)) {
    return { started: false, reason: 'busy', message: '지금 IT재고에 넣는 중이에요 — 잠시 뒤 결과를 봐 주세요.' };
  }
  const targets = stockTargets(src, opts.retry);
  if (!targets.length) return { started: false, reason: 'none', message: '재고에 넣을 기기가 없어요(이미 넣었거나 재고 안 바꿈·입고 대장으로 넘긴 기기만 있어요).' };

  const claim = await claimStock(
    src,
    targets.map((u) => u.key),
  );
  if (!claim.ok) {
    return claim.why === 'raced'
      ? { started: false, reason: 'raced', message: '그 사이 다른 화면에서 재고 넣기를 시작했어요 — 잠시 뒤 결과를 봐 주세요.' }
      : { started: false, reason: 'error', message: `재고 넣기를 시작하지 못했어요(${claim.code ?? 'unknown'}) — 잠시 뒤 다시 눌러 주세요.` };
  }
  const claimedSrc = src;
  return {
    started: true,
    count: targets.length,
    run: async () => {
      try {
        await runClaimed(claimedSrc, claim.token, claim.issues, targets, opts.stopAtMs);
      } catch (err) {
        // 결과 없는 기기는 화면이 5분 뒤 "끊김"으로 보고 🔁 — 원문·행 값은 안 남김
        console.warn('[withdrawal] 재고 넣기 중단', (err as { code?: string } | null)?.code ?? statusOf(err) ?? 'unknown');
      }
    },
  };
}

/** 시작 + 실행(보내기 뒤 after() 한 덩어리) */
export async function applyWithdrawalStock(id: string, opts: { stopAtMs: number }): Promise<StockStartOk | StockStartFail> {
  const s = await startWithdrawalStock(id, { stopAtMs: opts.stopAtMs, retry: false });
  if (s.started) await s.run();
  return s;
}

/** 차지한 뒤의 시트 일 — 기기마다 결과를 바로 기록 */
async function runClaimed(
  src: WithdrawalStockSource,
  token: string,
  issuesAfterClaim: Record<string, WithdrawalStockIssue>,
  targets: readonly WithdrawalUnit[],
  stopAtMs: number,
): Promise<void> {
  const st: RunState = { applied: new Set(src.applied), issues: { ...issuesAfterClaim } };
  const issue = (key: string, reason: WithdrawalStockIssue['reason'], message: string, extra?: Partial<WithdrawalStockIssue>) => {
    st.issues[key] = { reason, message, at: nowIso(), ...extra };
  };
  const done = (key: string) => {
    st.applied.add(key);
    delete st.issues[key];
  };
  /** 기록 — 차지를 잃으면 false(멈춤) */
  const flush = async (): Promise<boolean> => {
    const r = await recordStock(src.id, token, st);
    if (r === 'lost') console.warn('[withdrawal] 재고 — 다른 실행이 차지해 멈춤');
    return r !== 'lost';
  };

  // 1) 위치(시트 0) — 저장된 위치를 다시 검사, 없으면 상태 기본값, 모니터 정상인데 없으면 need_location
  const work: { unit: WithdrawalUnit; target: string }[] = [];
  let early = false;
  for (const u of targets) {
    const t = resolveStockTarget(u);
    if (t.ok) work.push({ unit: u, target: t.location });
    else {
      issue(u.key, t.reason, t.message);
      early = true;
    }
  }
  if (!work.length) {
    await flush();
    return;
  }
  if (!isInventorySheetConfigured()) {
    for (const w of work) issue(w.unit.key, 'error', 'IT재고 시트 설정이 없어요(환경값) — 관리자에게 알려 주세요.');
    await flush();
    return;
  }
  if (early && !(await flush())) return;

  // 2) IT재고 한 번 읽기(이 실행의 유일한 목록 읽기 — 반복문 안 시트 읽기는 updateAssetInSheet 의 줄 다시 읽기 1개뿐).
  //    ③ W-E1 ⓒ(2026-12-19): 읽기 입구 한 곳으로 — 구글시트면 예전과 같은 5탭 batchGet 1번, 앱 DB('withdrawal-stock'
  //    스위치가 켜졌을 때)면 Supabase 한 번. 칸 묶음 'list' 로 넉넉합니다(찾기 assetId·serialNo·category,
  //    판정·쓰기 location·history — 시트에 쓰는 칸은 위치·비고 둘뿐이고 before = 방금 읽은 줄이라 나머지는 "바뀐 칸"이 안 됨).
  //    쓰기 직전 줄 다시 읽기·자산번호 확인은 updateAssetInSheet 가 **그대로** 합니다.
  let rows: Asset[];
  let failedTabs: string[];
  try {
    const read = await readInventoryAssets('withdrawal-stock', { fields: 'list' });
    rows = read.assets;
    failedTabs = read.failed.map((f) => f.tab);
    if (failedEveryTab(read.failed)) {
      const msg = allTabsFailedMessage(read.failed);
      for (const w of work) issue(w.unit.key, 'error', msg);
      await flush();
      return;
    }
  } catch (err) {
    console.warn('[withdrawal] 재고 — IT재고 읽기 실패', statusOf(err) ?? 'unknown');
    for (const w of work) issue(w.unit.key, 'error', 'IT재고 시트를 못 읽었어요 — 잠시 뒤 🔁 재고 다시 넣기를 눌러 주세요.');
    await flush();
    return;
  }

  const tail = stockTail(src.reportDate, src.company);
  // 꼬리 바꿔 쓰기(V14·C5) — 대신 쓴 보고만, 옛 보고가 넣었던 기기만, 옛 업체가 비면 안 바꾸고 붙이기
  const rep = replacesOf(src);
  const oldTail = rep && tailCompany(rep.company) ? stockTail(rep.reportDate, rep.company) : '';
  const rest = work.length > STOCK_REST_OVER;

  // 3) 기기마다 — 찾기·판정(순수) → 쓰기 → 바로 기록
  for (let i = 0; i < work.length; i++) {
    const { unit, target } = work[i];
    if (i > 0 && rest) await sleep(STOCK_REST_MS);
    if (Date.now() >= stopAtMs) {
      for (const w of work.slice(i)) issue(w.unit.key, 'error', '시간이 모자라 이 기기는 아직 못 넣었어요 — 🔁 재고 다시 넣기를 눌러 주세요.');
      await flush();
      return;
    }

    const found = findStockRow(unit, rows, failedTabs);
    let stopForQuota = false;
    if (found.state === 'not_found') issue(unit.key, 'not_found', found.message);
    else if (found.state === 'error') issue(unit.key, 'error', found.message);
    else {
      const row = found.row;
      const j = judgeStockRow(unit, row, target, tail, rep && oldTail && wasAppliedBefore(unit, rep) ? { replaceTail: { oldTail } } : undefined);
      if (j.result === 'no_asset_id') issue(unit.key, 'no_asset_id', NO_ASSET_ID_MESSAGE);
      else if (j.result === 'conflict') issue(unit.key, 'conflict', conflictMessage(j.sheetAssetId), { sheetAssetId: j.sheetAssetId });
      // 다시 나간 기기(reshipped)는 currentLocation 을 안 넘김 — 상세 상자가 "지금 위치 임대중 — 안 바꿈" 대신 이유 문구(message)를 보여 주게
      else if (j.result === 'skipped' && j.reshipped) issue(unit.key, 'skipped', reshippedMessage(j.reshipped, j.reshipped === shortYmd(src.reportDate), j.oldTailLeft));
      else if (j.result === 'skipped') issue(unit.key, 'skipped', skippedMessage(j.currentLocation, false, j.oldTailLeft), { currentLocation: j.currentLocation });
      else if (j.result === 'ambiguous_tail') issue(unit.key, 'error', ambiguousTailMessage(j.count), { currentLocation: String(row.location ?? '').trim() });
      else if (j.result === 'applied') done(unit.key);
      else {
        try {
          // 위치·비고 두 칸만 다름(나머지는 방금 읽은 줄 그대로) → 함수가 바뀐 칸만 씀. before = 방금 읽은 줄(동시 수정 검사)
          await updateInventoryAsset(row.assetId, { ...row, location: j.location, history: j.history }, row);
          done(unit.key);
          const logged = await logAssetMovement({
            assetNumber: row.assetId,
            category: row.category,
            fromLocation: null,
            toLocation: null,
            fromStatus: null,
            toStatus: null,
            memo: stockMovementMemo(src.company, conditionOf(unit)),
          });
          if (!logged) console.warn('[withdrawal] 재고 — 자산 이력 메모 못 남김(시트는 씀)');
        } catch (err) {
          const f = writeFailure(err);
          console.warn('[withdrawal] 재고 — 시트 쓰기 안 됨', f.logTag);
          issue(unit.key, 'error', f.message, { currentLocation: String(row.location ?? '').trim() });
          stopForQuota = f.quota;
        }
      }
    }

    if (stopForQuota) {
      // 한도 — 남은 기기는 시트를 부르지 않고 같은 이유로(한도만 더 쓰지 않게)
      for (const w of work.slice(i + 1)) issue(w.unit.key, 'error', '구글시트 1분 사용 한도에 걸려 멈췄어요 — 1분쯤 뒤 🔁 재고 다시 넣기를 눌러 주세요.');
      await flush();
      return;
    }
    if (!(await flush())) return;
  }
}

// ── 🔁 전에 위치 넣기(need_location) ─────────────────────────────

/**
 * 🔁 재고 다시 넣기의 locations(기기 열쇠 → 위치) 검사 + units[].stock.location 조건부 update(DB 가 준 updated_at 문자열 그대로 .eq).
 * 위치는 서버가 checkStockLocation 으로 다시 검사한 값만 씀. 넣은(applied)·재고 안 바꿈 기기는 거절.
 * 저장된 units 원문(rawUnits)에서 그 기기의 stock.location 만 바꿈(다른 칸 모양은 그대로).
 */
export async function saveStockLocations(
  src: WithdrawalStockSource,
  locations: unknown,
): Promise<{ ok: true; changed: number } | { ok: false; error: string }> {
  if (voidedAtOf(src)) return { ok: false, error: '취소한 보고는 재고 위치를 바꿀 수 없어요.' };
  const raw = obj(locations);
  if (locations !== undefined && locations !== null && (typeof locations !== 'object' || Array.isArray(locations))) {
    return { ok: false, error: '재고 위치 목록이 이상해요 — 화면을 새로 고쳐 주세요.' };
  }
  const keys = Object.keys(raw);
  if (!keys.length) return { ok: true, changed: 0 };
  if (keys.length > 60) return { ok: false, error: '재고 위치 목록이 너무 길어요 — 화면을 새로 고쳐 주세요.' };
  const applied = new Set(src.applied);
  const indexOf = new Map(src.units.map((u, i) => [u.key, i] as const));
  const errors: string[] = [];
  const clean = new Map<string, string>();
  for (const k of keys) {
    const i = indexOf.get(k);
    if (i === undefined) {
      errors.push('없는 기기의 위치가 왔어요 — 화면을 새로 고쳐 주세요');
      continue;
    }
    const u = src.units[i];
    const label = `${i + 1}번 기기(${u.category})`;
    if (applied.has(k)) {
      errors.push(`${label}: 이미 IT재고에 넣은 기기라 위치를 바꿀 수 없어요`);
      continue;
    }
    if (!u.stock.want) {
      errors.push(`${label}: '재고 안 바꿈'으로 보낸 기기예요`);
      continue;
    }
    const c = checkStockLocation(u.category, conditionOf(u), raw[k], true);
    if (!c.ok) errors.push(`${label}: ${c.error}`);
    else if (c.location !== (u.stock.location ?? '')) clean.set(k, c.location);
  }
  if (errors.length) return { ok: false, error: [...new Set(errors)].join('\n') };
  if (!clean.size) return { ok: true, changed: 0 };

  const nextUnits = src.rawUnits.map((ru) => {
    const o = obj(ru);
    const key = typeof o.key === 'string' ? o.key : '';
    const loc = clean.get(key);
    return loc === undefined ? ru : { ...o, stock: { ...obj(o.stock), location: loc } };
  });
  const { data, error } = await createAdminClient()
    .from(T)
    .update({ units: nextUnits })
    .eq('id', src.id)
    .eq('is_test', false)
    .eq('updated_at', src.updatedAt)
    .select('id');
  if (error) {
    logCode('재고 위치 저장 실패', error);
    return { ok: false, error: `재고 위치를 저장하지 못했어요(${error.code ?? 'unknown'}) — 잠시 뒤 다시 눌러 주세요.` };
  }
  if (!(data ?? []).length) return { ok: false, error: '그 사이 보고가 바뀌었어요 — 화면을 새로 고쳐 다시 눌러 주세요.' };
  return { ok: true, changed: clean.size };
}

// ── 미리 보기(S16 — 쓰기 0) ─────────────────────────────────────

export type StockPreviewUnit = {
  category: WithdrawalCategory;
  assetId: string;
  serial: string;
  condition: WithdrawalCondition;
  stockWant: boolean;
  stockLocation: string;
};

/**
 * 보내기 전 `📦 IT재고 미리 보기` — 누를 때만 listAllAssets 1번(batchGet), 쓰기 0. 판정은 실행과 같은 순수 규칙.
 * 꼬리(비고)는 회수일·업체를 모르므로 보지 않음 — 위치가 이미 목표면 no_change(비고에 회수 기록만 붙음).
 * 그래서 "회수 뒤 다시 나간 기기"(judgeStockRow reshipped) 판정도 미리 보기엔 없음 — 실행 때만(보내기 전이라 거의 안 생김).
 * 스위치 끔이면 시트를 부르지 않고 거절(보내도 재고가 안 바뀌니 미리 보기가 헷갈림).
 */
export async function previewStock(
  units: readonly StockPreviewUnit[],
): Promise<{ ok: true; rows: WithdrawalStockPreviewRow[]; failedTabs: string[] } | { ok: false; error: string }> {
  if (!WITHDRAWAL_STOCK_ENABLED) return { ok: false, error: 'IT재고 반영이 아직 꺼져 있어요 — 보내도 IT재고는 안 바뀌어요.' };
  const rows: (WithdrawalStockPreviewRow | null)[] = units.map(() => null);
  const lookups: { index: number; unit: StockPreviewUnit; target: string }[] = [];
  units.forEach((u, index) => {
    const assetId = normalizeAssetId(u.assetId);
    if (!u.stockWant) {
      rows[index] = { index, assetId, target: '', result: 'no_change', message: "'재고 안 바꿈'이라 IT재고를 안 바꿔요." };
      return;
    }
    const c = checkStockLocation(u.category, u.condition, u.stockLocation, true);
    if (!c.ok) {
      rows[index] = c.needLocation
        ? { index, assetId, target: '', result: 'need_location', message: STOCK_LOCATION_REQUIRED_MESSAGE }
        : { index, assetId, target: '', result: 'error', message: c.error };
      return;
    }
    lookups.push({ index, unit: u, target: c.location });
  });
  if (!lookups.length) return { ok: true, rows: rows as WithdrawalStockPreviewRow[], failedTabs: [] };
  if (!isInventorySheetConfigured()) return { ok: false, error: 'IT재고 시트 설정이 없어요(환경값) — 관리자에게 알려 주세요.' };

  let assets: Asset[];
  let failedTabs: string[];
  try {
    // ③ W-E1 ⓒ — 실행과 **같은 입구·같은 칸 묶음**(미리 보기와 실행 판정이 갈라지지 않게)
    const read = await readInventoryAssets('withdrawal-stock', { fields: 'list' });
    if (failedEveryTab(read.failed)) {
      return {
        ok: false,
        error: read.failed.some(isQuotaFailure)
          ? '구글시트 1분 사용 한도에 걸렸어요 — 1분쯤 뒤 다시 눌러 주세요(미리 보기는 안 봐도 보낼 수 있어요).'
          : 'IT재고 시트를 못 읽었어요 — 잠시 뒤 다시 눌러 주세요(미리 보기는 안 봐도 보낼 수 있어요).',
      };
    }
    assets = read.assets;
    failedTabs = [...new Set(read.failed.map((f) => f.tab))];
  } catch (err) {
    console.warn('[withdrawal] 재고 미리 보기 — IT재고 읽기 실패', statusOf(err) ?? 'unknown');
    return { ok: false, error: 'IT재고 시트를 못 읽었어요 — 잠시 뒤 다시 눌러 주세요(미리 보기는 안 봐도 보낼 수 있어요).' };
  }

  for (const { index, unit, target } of lookups) {
    const assetId = normalizeAssetId(unit.assetId);
    const found = findStockRow(unit, assets, failedTabs);
    if (found.state !== 'found') {
      rows[index] = { index, assetId, target, result: found.state, message: found.message };
      continue;
    }
    const row = found.row;
    const cur = String(row.location ?? '').trim();
    const j = judgeStockRow(unit, row, target, '');
    const base = { index, assetId: row.assetId || assetId, target, currentLocation: cur };
    if (j.result === 'no_asset_id') rows[index] = { ...base, result: 'no_asset_id', message: NO_ASSET_ID_MESSAGE.replace('안 썼어요', '안 쓸 거예요') };
    else if (j.result === 'conflict') rows[index] = { ...base, result: 'conflict', message: conflictMessage(j.sheetAssetId).replace('안 썼어요', '안 쓸 거예요') };
    else if (j.result === 'skipped') rows[index] = { ...base, result: 'skipped', message: skippedMessage(cur, true) };
    else if (cur === target) rows[index] = { ...base, result: 'no_change', message: `이미 ${target}이에요 — 비고에 회수 기록만 붙여요.` };
    else rows[index] = { ...base, result: 'will_apply', message: `지금 ${cur || '빈 칸'} → ${target}` };
  }
  return { ok: true, rows: rows as WithdrawalStockPreviewRow[], failedTabs };
}

// ── 입고 대장 넘기기(S15 — 앱 표만, 시트 0) ───────────────────────

/**
 * IT재고에 없는 기기(issue not_found)를 입고 대장 렌탈입고예정 한 줄로. receiving_links(기기 열쇠 → {receivingId, at})로 두 번 눌러도 한 줄:
 * 줄 INSERT(.select('id')) → receiving_links 를 updated_at 조건부로 더함(그 사이 바뀌면 다시 읽어 최대 3번) →
 * 다시 읽었더니 다른 요청이 먼저 넘김이면 내가 만든 줄을 지우고 그쪽 것을 돌려줌. app/receiving/actions.ts 는 import 안 함('use server' + revalidatePath).
 */
export async function handoffStockToReceiving(
  id: string,
  unitKey: string,
): Promise<{ ok: true; receivingId: string; already: boolean } | { ok: false; error: string; notFound?: true }> {
  let src: WithdrawalStockSource | null;
  try {
    src = await readWithdrawalStockSource(id);
  } catch {
    return { ok: false, error: '보고를 못 읽었어요 — 잠시 뒤 다시 눌러 주세요.' };
  }
  if (!src) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
  if (src.isTest) return { ok: false, error: '시험 보고는 입고 대장으로 넘기지 않아요.' };
  const index = src.units.findIndex((u) => u.key === unitKey);
  if (index < 0) return { ok: false, error: '그 기기를 찾지 못했어요 — 화면을 새로 고쳐 주세요.' };
  const unit = src.units[index];
  const link = obj(src.receivingLinks[unitKey]);
  if (typeof link.receivingId === 'string' && link.receivingId) return { ok: true, receivingId: link.receivingId, already: true };
  if (src.issues[unitKey]?.reason !== 'not_found') {
    return { ok: false, error: 'IT재고에 없는 기기(재고 결과 "IT재고에 없음")만 입고 대장으로 넘겨요.' };
  }
  if (!isWithdrawalCategory(unit.category)) return { ok: false, error: '품목이 이상한 기기예요.' };
  if (!unit.assetId) {
    return { ok: false, error: '자산번호가 없는 기기는 입고 대장(렌탈입고예정 — 자산번호 필수)으로 넘길 수 없어요 — 입고 대장에서 직접 적어 주세요.' };
  }

  const target = resolveStockTarget(unit);
  const supabase = createAdminClient();
  const { data: ins, error: insErr } = await supabase
    .from(RECEIVING_TABLE)
    .insert(
      receivingInputToRow({
        kind: '렌탈입고예정',
        status: '입고대기',
        category: unit.category,
        brand: unit.match.state === 'matched' ? unit.match.maker : '',
        model: unit.model || (unit.match.state === 'matched' ? unit.match.model : ''),
        cpu: '',
        spec: '',
        ram: '',
        storage: '',
        screen: '',
        vendor: src.company,
        purchasePrice: '',
        purchaseUrl: '',
        expectedDate: src.reportDate,
        manager: '',
        notes: `반출 보고 ${src.reportDate} ${src.company}`.trim(),
        assetId: unit.assetId,
        serialNumber: unit.serial,
        location: target.ok ? target.location : '',
        quantity: 1,
      }),
    )
    .select('id')
    .single();
  if (insErr || !ins) {
    logCode('입고 대장 넘기기 — 줄 만들기 실패', insErr);
    return {
      ok: false,
      error:
        insErr?.code === '42P01' || insErr?.code === 'PGRST205'
          ? '입고 대장 표가 없어요 — supabase/receiving_schema.sql 을 먼저 실행해 주세요.'
          : `입고 대장에 못 넣었어요(${insErr?.code ?? 'unknown'}) — 잠시 뒤 다시 눌러 주세요.`,
    };
  }
  const receivingId = String((ins as { id: string | number }).id);

  // receiving_links 에 더하기 — updated_at 조건부(재고 결과 기록 등으로 바뀌면 다시 읽어 최대 3번)
  let cur: WithdrawalStockSource | null = src;
  let linkErr = '';
  for (let attempt = 0; attempt < 3 && cur; attempt++) {
    const other = obj(cur.receivingLinks[unitKey]);
    if (typeof other.receivingId === 'string' && other.receivingId) {
      // 다른 요청이 먼저 넘김 — 내가 만든 줄은 지움(입고 대장 한 줄)
      const { error: delErr } = await supabase.from(RECEIVING_TABLE).delete().eq('id', receivingId);
      if (delErr) {
        logCode('입고 대장 넘기기 — 겹친 줄 지우기 실패', delErr);
        return { ok: false, error: '다른 화면에서 먼저 넘겼는데 이번에 만든 입고 대장 줄을 못 지웠어요 — 입고 대장에서 같은 기기 줄이 두 개인지 봐 주세요.' };
      }
      return { ok: true, receivingId: other.receivingId, already: true };
    }
    const links = { ...cur.receivingLinks, [unitKey]: { receivingId, at: nowIso() } };
    const { data, error } = await supabase
      .from(T)
      .update({ receiving_links: links })
      .eq('id', id)
      .eq('updated_at', cur.updatedAt)
      .select('id');
    if (error) {
      logCode('입고 대장 넘기기 — 연결 기록 실패', error);
      linkErr = error.code ?? 'unknown';
      break;
    }
    if ((data ?? []).length) return { ok: true, receivingId, already: false };
    try {
      cur = await readWithdrawalStockSource(id);
    } catch {
      linkErr = 'read';
      cur = null;
    }
  }
  // 연결을 못 적음 → 만든 줄을 지워 "두 번 누르면 두 줄"을 막음
  const { error: undoErr } = await supabase.from(RECEIVING_TABLE).delete().eq('id', receivingId);
  if (undoErr) {
    logCode('입고 대장 넘기기 — 되돌리기 실패', undoErr);
    return { ok: false, error: '입고 대장 줄은 만들었는데 보고에 연결을 못 적었어요 — 입고 대장에서 그 기기 줄을 확인하고, 다시 누르기 전에 알려 주세요.' };
  }
  return {
    ok: false,
    error: linkErr
      ? `보고에 연결을 못 적어서 넘기지 않았어요(${linkErr} — 입고 대장 줄은 지웠어요) — 잠시 뒤 다시 눌러 주세요.`
      : '그 사이 보고가 계속 바뀌어 넘기지 못했어요(입고 대장 줄은 지웠어요) — 잠시 뒤 다시 눌러 주세요.',
  };
}

// ── 위치 제안 목록(S3 — Supabase it_location_floor_map 의 선반 코드만, 시트 0) ─────────
// it_zone_locations 는 층·구역 이름(지하·1층 등)이라 모니터 선반(A1 등) 제안이 안 됨 → 재고 현황판의 "선반 코드 → 층" 표 code 를 씀(2026-12-02 팀장).

/**
 * 선반 코드 목록(A1·B1·L2 …, 최대 500). 표 없음(42P01/PGRST205)이면 [], 그 밖 오류는 code 로그 + [](제안일 뿐 — 글로 적을 수 있음).
 * **I·K 선반은 제안하지 않음**(2026-12-16 사용자 — 재고로 안 세는 자리라 거기로 넣으면 재고에서 빠짐). 판정은 status.ts isNonStockShelf 한 곳.
 */
export async function readZoneLocationNames(): Promise<string[]> {
  const { data, error } = await createAdminClient().from(LOCATION_FLOOR_MAP_TABLE).select('code').order('code').limit(500);
  if (error) {
    if (error.code !== '42P01' && error.code !== 'PGRST205') logCode('위치 목록 읽기 실패', error);
    return [];
  }
  return (data ?? [])
    .map((r) => (r as { code?: unknown }).code)
    .filter((n): n is string => typeof n === 'string' && n.trim() !== '')
    .map((n) => n.trim())
    .filter((n) => !isNonStockShelf(n));
}
