import 'server-only';

/**
 * 영업 확인서 ↔ 출고 준비 일정 연결 — 읽기(확인서 하나·목록 줄·출고 준비 일정 배지)와 연결 쓰기 한 곳 (4-1, 설계 §4-A·§4-C, F2·F4·F8).
 *   판정은 전부 prepLinkRules.resolvePrepLinks(순수) — 여기는 DB 에서 "판정할 것들의 ±3일 창"을 모아 넘기기만.
 *   쓰는 것은 ③ it_sales_confirm_work 의 prep_event_id · link_source · updated_by 뿐(③ 줄이 없으면 그 칸들로만 만듦 —
 *   first_opened_at·seen_ver 는 안 채움 → "새로" 유지). **화면 열기만으로는 아무것도 안 씀**(F4) — 읽기 함수는 쓰기 0.
 *   네이버·카톡·시트·it_prep_* 표·캘린더 표는 읽기만. ① payload 는 서버 안에서 제목을 만들 때만(상호가 맞는 건만) 읽고 응답에 안 실음.
 *   동시 수정: 화면이 본 ③ updated_at(DB 문자열 그대로)과 같을 때만 .eq — 0줄이면 conflict.
 *   로그는 code 만(Supabase details 에 행 값이 들어감).
 * 가져오기 코드(importer·normalize·source·라우트)는 이 파일을 import 하지 말 것.
 *
 * 4-2(맨 아래 절 — §4-D): linkedReportSource(eventId) = 그 일정의 완료 보고 기기 출처(연결된 확인서 ④ 칸 → 보고 기기). 읽기만 —
 *   ①④·캘린더·it_prep_reports 읽기 + IT재고 색인(5분 캐시) 한 번. 보고에 쓰는 것은 app/shipment-prep/reportActions.ts 저장 한 곳.
 */
import {
  CALENDAR_TABLE,
  SALES_CONFIRMS_TABLE,
  SALES_CONFIRM_UNITS_TABLE,
  SALES_CONFIRM_WORK_TABLE,
  createAdminClient,
} from '@/lib/supabase/server';
import { findAssetBriefs } from '@/lib/inventory/assetIndex';
import { isItPrepTarget, isPrepDone, isPrepInProgress, isPrepOverhaul, type PrepChecks, type PrepUnit } from '@/lib/shipmentPrep';
import { sheetFailReason } from '@/lib/syncFailure';
import {
  isMissingSalesColumn,
  isMissingSalesTable,
  readDeliveryModes,
  salesDeliveryHints,
  type DeliveryModeEntry,
} from './listQuery';
import { normalizeSalesConfirm } from './normalize';
import { regionWithGuess } from './prepMatch';
import {
  PREP_LINK_MAX_DAYS,
  companyMatch,
  droppedReportUnits,
  isReportSlotKind,
  prepUnitsFromLines,
  resolvePrepLinks,
  salesTitleOf,
  sameReportUnitSet,
  shiftYmd,
  sortCandidates,
  type LinkRuleConfirm,
  type LinkRuleEvent,
  type PrepUnitsConfirmInput,
  type ReportUnitBrief,
} from './prepLinkRules';
import { buildSlotLines, slotItems, toSalesItems, unitRowFromDb } from './slots';
import {
  SALES_STATE_DELETED,
  isOtherSalesType,
  isPrepLinkSource,
  isSalesConfirmStatus,
  type LinkedReportConfirm,
  type LinkedReportExcluded,
  type LinkedReportSource,
  type PrepConfirmBadge,
  type PrepConfirmBadgeItem,
  type PrepLinkCandidate,
  type PrepLinkSaveResult,
  type PrepLinkSource,
  type PrepLinkState,
  type SalesSlotLine,
  type SalesUnitRow,
} from './types';

type Supa = ReturnType<typeof createAdminClient>;

const PREP_EVENTS_TABLE = 'it_prep_events'; // 출고 준비 상태(읽기만)
const PREP_REPORTS_TABLE = 'it_prep_reports'; // 완료 보고(읽기만)
const CHUNK = 200;
/** 목록 줄 한 번에 최대 */
export const MAX_CONFIRM_BADGES = 500;
/** 출고 준비 일정 한 번에 최대 */
export const MAX_EVENT_BADGES = 300;
/** 날짜 창을 합칠 때 이 날수 안의 틈은 한 창으로(읽기 횟수 줄이기) */
const MERGE_GAP_DAYS = 14;

const CONFIRM_LIGHT_COLS = 'id,doc_no,company,delivery_date,type,region,address,sales_state';
const WORK_LINK_COLS = 'confirm_id,status,prep_event_id,link_source,updated_at';
const CAL_COLS = 'id,date,time,title,important,naver_important';

export const MSG_LINK_CONFLICT = '다른 사람이 방금 이 확인서를 고쳤어요 — 새로 불러올게요.';
export const MSG_LINK_EVENT_GONE = '그 출고 일정이 방금 지워졌어요 — 새로고침해 주세요.';
export const MSG_LINK_CONFIRM_GONE = '확인서를 못 찾았어요 — 목록을 새로고침해 주세요.';
export const MSG_LINK_FAIL = '연결을 저장하지 못했어요 — 잠시 뒤 다시 해 주세요.';
export const MSG_LINK_NO_TABLE = '영업 확인서 표가 아직 없어요 — SQL 실행이 필요해요.';

// ───────────────────────── 작은 도우미 ─────────────────────────

interface ConfirmLight {
  id: string;
  doc_no: string | null;
  company: string | null;
  delivery_date: string | null;
  type: string | null;
  region: string | null;
  address: string | null;
  sales_state: string | null;
}
interface WorkLink {
  confirm_id: string;
  status: string | null;
  prep_event_id: string | null;
  link_source: string | null;
  updated_at: string;
}
interface CalRow {
  id: string;
  date: string;
  time: string | null;
  title: string | null;
  important: boolean | null;
  naver_important: boolean | null;
}

function logFail(where: string, err: unknown) {
  console.warn(`[sales-confirms] ${where} 실패`, (err as { code?: string } | null)?.code ?? 'unknown');
}

function chunks<T>(arr: readonly T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/** 페이지로 끝까지(1000줄 잘림 방지) */
async function readAllPages<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

const isYmd = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isUuid = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const cleanActor = (a: unknown) => String(a ?? '').trim().slice(0, 40);
const cleanId = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** 날짜들 → 각 ±3일 창을 합친 범위들(틈이 MERGE_GAP_DAYS 안이면 한 창) */
function windowsOf(dates: readonly string[]): { from: string; to: string }[] {
  const sorted = [...new Set(dates.filter(isYmd))].sort();
  const out: { from: string; to: string }[] = [];
  for (const d of sorted) {
    const from = shiftYmd(d, -PREP_LINK_MAX_DAYS);
    const to = shiftYmd(d, PREP_LINK_MAX_DAYS);
    const last = out[out.length - 1];
    if (last && from <= shiftYmd(last.to, MERGE_GAP_DAYS)) {
      if (to > last.to) last.to = to;
    } else out.push({ from, to });
  }
  return out;
}

/** 출고 준비 상태 한 줄 — "홍길동 준비완료 · 김철수 준비중" / "준비 전" */
export function prepStateText(checks: PrepChecks | null | undefined): string {
  const parts: string[] = [];
  for (const [person, e] of Object.entries(checks ?? {})) {
    if (isPrepDone(e)) parts.push(`${person} 준비완료`);
    else if (isPrepInProgress(e)) parts.push(`${person} 준비중`);
    else if (isPrepOverhaul(e)) parts.push(`${person} 오버홀`);
  }
  return parts.join(' · ') || '준비 전';
}

// ───────────────────────── 읽기 조각 ─────────────────────────

async function readConfirmsByIds(supabase: Supa, ids: readonly string[]): Promise<ConfirmLight[]> {
  const out: ConfirmLight[] = [];
  for (const part of chunks(ids, CHUNK)) {
    const { data, error } = await supabase.from(SALES_CONFIRMS_TABLE).select(CONFIRM_LIGHT_COLS).in('id', part);
    if (error) throw error;
    out.push(...((data ?? []) as ConfirmLight[]));
  }
  return out;
}

async function readConfirmsInRange(supabase: Supa, from: string, to: string): Promise<ConfirmLight[]> {
  return readAllPages<ConfirmLight>((a, b) =>
    supabase
      .from(SALES_CONFIRMS_TABLE)
      .select(CONFIRM_LIGHT_COLS)
      .gte('delivery_date', from)
      .lte('delivery_date', to)
      .order('delivery_date')
      .order('id')
      .range(a, b) as unknown as PromiseLike<{ data: ConfirmLight[] | null; error: unknown }>,
  );
}

async function readWorkByConfirm(supabase: Supa, ids: readonly string[]): Promise<WorkLink[]> {
  const out: WorkLink[] = [];
  for (const part of chunks(ids, CHUNK)) {
    const { data, error } = await supabase.from(SALES_CONFIRM_WORK_TABLE).select(WORK_LINK_COLS).in('confirm_id', part);
    if (error) throw error;
    out.push(...((data ?? []) as WorkLink[]));
  }
  return out;
}

/** 이 일정들에 저장 연결된 ③ 줄(일정 1 → 확인서 여럿) */
async function readWorkByEvent(supabase: Supa, eventIds: readonly string[]): Promise<WorkLink[]> {
  const out: WorkLink[] = [];
  for (const part of chunks(eventIds, CHUNK)) {
    const rows = await readAllPages<WorkLink>((a, b) =>
      supabase
        .from(SALES_CONFIRM_WORK_TABLE)
        .select(WORK_LINK_COLS)
        .in('prep_event_id', part)
        .order('confirm_id')
        .range(a, b) as unknown as PromiseLike<{ data: WorkLink[] | null; error: unknown }>,
    );
    out.push(...rows);
  }
  return out;
}

async function readCalendarInRange(supabase: Supa, from: string, to: string): Promise<CalRow[]> {
  return readAllPages<CalRow>((a, b) =>
    supabase
      .from(CALENDAR_TABLE)
      .select(CAL_COLS)
      .gte('date', from)
      .lte('date', to)
      .order('date')
      .order('id')
      .range(a, b) as unknown as PromiseLike<{ data: CalRow[] | null; error: unknown }>,
  );
}

async function readCalendarByIds(supabase: Supa, ids: readonly string[]): Promise<CalRow[]> {
  const out: CalRow[] = [];
  for (const part of chunks(ids.filter(isUuid), CHUNK)) {
    const { data, error } = await supabase.from(CALENDAR_TABLE).select(CAL_COLS).in('id', part);
    if (error) throw error;
    out.push(...((data ?? []) as CalRow[]));
  }
  return out;
}

/** 영업 제목 만들 재료(renderer·doc)만 — payload 통째가 아니라 두 칸. 응답으로 안 나감 */
async function readSalesTitles(supabase: Supa, ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const part of chunks(ids, CHUNK)) {
    const { data, error } = await supabase.from(SALES_CONFIRMS_TABLE).select('id,renderer:payload->>renderer,doc:payload->doc').in('id', part);
    if (error) throw error;
    for (const r of (data ?? []) as unknown as { id: string; renderer: unknown; doc: unknown }[]) {
      out.set(r.id, salesTitleOf(r.renderer, r.doc));
    }
  }
  return out;
}

const toRuleEvent = (r: CalRow): LinkRuleEvent => ({
  id: r.id,
  date: r.date,
  time: r.time ?? '',
  title: r.title ?? '',
  listed: !!(r.naver_important || r.important),
});

// ───────────────────────── 창 모으기 ─────────────────────────

interface GatherInput {
  /** 짝을 찾을 날짜 창들(없으면 저장된 연결만 — 직송·따로 보기·납품일 없는 건) */
  windows: { from: string; to: string }[];
  /** 꼭 넣을 확인서(판정할 것) */
  seedConfirms: ConfirmLight[];
  /** 꼭 짝 계산에 넣을 일정(판정할 일정 — IT 표시와 상관없이) */
  seedEvents?: CalRow[];
  /** 직송 판정을 이미 읽었으면(같은 칸 두 번 안 읽게) */
  knownModes?: Map<string, DeliveryModeEntry>;
}

interface Gathered {
  confirms: LinkRuleConfirm[];
  events: LinkRuleEvent[];
  extraEvents: LinkRuleEvent[];
  /** (2026-12-10) 📋 pill 택배를 특이사항까지 다시 볼 때 쓰는 재료(서버 안에서만) */
  deliveryOf: Map<string, { row: ConfirmLight; entry: DeliveryModeEntry | undefined }>;
}

async function gather(supabase: Supa, input: GatherInput): Promise<Gathered> {
  // 1) 일정: 창 안 IT 출고 일정 + 판정할 일정
  const evRows = new Map<string, CalRow>();
  const ranged = await Promise.all(input.windows.map((w) => readCalendarInRange(supabase, w.from, w.to)));
  for (const r of ranged.flat()) if (isItPrepTarget(r.title ?? '', '')) evRows.set(r.id, r);
  for (const r of input.seedEvents ?? []) evRows.set(r.id, r);

  // 2) 확인서: 창 안 납품일 + 판정할 것
  const cRows = new Map<string, ConfirmLight>();
  const cRanged = await Promise.all(input.windows.map((w) => readConfirmsInRange(supabase, w.from, w.to)));
  for (const r of cRanged.flat()) cRows.set(r.id, r);
  for (const r of input.seedConfirms) cRows.set(r.id, r);

  // 3) ③ 연결 칸: 이 확인서들 + 이 일정들에 저장 연결된 줄(창 밖 확인서도 — "다른 확인서가 이미 연결" 판정에 필요)
  const eventIds = [...evRows.keys()];
  const [workA, workB] = await Promise.all([readWorkByConfirm(supabase, [...cRows.keys()]), readWorkByEvent(supabase, eventIds)]);
  const work = new Map<string, WorkLink>();
  for (const w of [...workA, ...workB]) work.set(w.confirm_id, w);
  const missingConfirmIds = workB.map((w) => w.confirm_id).filter((id) => !cRows.has(id));
  if (missingConfirmIds.length) for (const r of await readConfirmsByIds(supabase, [...new Set(missingConfirmIds)])) cRows.set(r.id, r);

  const confirmRows = [...cRows.values()];
  const otherIds = new Set(confirmRows.filter((c) => isOtherSalesType(c.type)).map((c) => c.id));

  // 4) 직송(payload 세 칸 + 손 제목만 — listQuery 와 같은 읽기). 못 읽으면 직송 아님으로(목록과 같음, 로그 code)
  const known = input.knownModes ?? new Map<string, DeliveryModeEntry>();
  const needModes = confirmRows.map((c) => c.id).filter((id) => !otherIds.has(id) && !known.has(id));
  const modes = new Map(known);
  if (needModes.length) for (const [id, m] of (await readDeliveryModes(supabase, needModes)).map) modes.set(id, m);

  // 5) 영업 제목: 같은 날짜 일정 중 상호가 맞는 게 있는 확인서만 payload 두 칸을 읽음(§4-C — 속도)
  const evByDate = new Map<string, CalRow[]>();
  for (const e of evRows.values()) {
    const list = evByDate.get(e.date) ?? [];
    list.push(e);
    evByDate.set(e.date, list);
  }
  const titleIds = confirmRows
    .filter((c) => !otherIds.has(c.id) && isYmd(c.delivery_date))
    .filter((c) => (evByDate.get(c.delivery_date!) ?? []).some((e) => companyMatch(c.company, e.title) !== null))
    .map((c) => c.id);
  const titles = titleIds.length ? await readSalesTitles(supabase, titleIds) : new Map<string, string>();

  // 6) 저장 연결 일정 중 위에서 안 읽은 것(창 밖·IT 표시 빠짐) — 보여 주기만
  const extraIds = [...new Set([...work.values()].map((w) => w.prep_event_id).filter((id): id is string => !!id && !evRows.has(id)))];
  const extraRows = extraIds.length ? await readCalendarByIds(supabase, extraIds) : [];

  const deliveryOf = new Map<string, { row: ConfirmLight; entry: DeliveryModeEntry | undefined }>();
  const confirms: LinkRuleConfirm[] = confirmRows.map((c) => {
    const w = work.get(c.id);
    const other = otherIds.has(c.id);
    // 📋 pill(DM16) — 영업 쪽 단서만(일정 ★ 반영 전). 특이사항은 여기서 안 읽음(readEventConfirmBadges 가 배지에 든 것만 더 봄)
    const entry = other ? undefined : modes.get(c.id);
    const dh = other ? null : salesDeliveryHints({ id: c.id, type: c.type, address: c.address }, entry?.fields);
    if (!other) deliveryOf.set(c.id, { row: c, entry });
    return {
      id: c.id,
      docNo: c.doc_no ?? '',
      company: c.company ?? '',
      deliveryDate: isYmd(c.delivery_date) ? c.delivery_date : null,
      type: c.type ?? '',
      region: regionWithGuess(c.region, c.address).region,
      salesTitle: titles.get(c.id) ?? '',
      salesDeleted: c.sales_state === SALES_STATE_DELETED,
      status: w && isSalesConfirmStatus(w.status) ? w.status : '접수',
      directShip: !other && !!modes.get(c.id)?.directShip,
      other,
      savedEventId: w?.prep_event_id ?? null,
      savedSource: w?.link_source ?? '',
      workUpdatedAt: w?.updated_at ?? null,
      consignName: dh?.consignName ?? '',
      parcel: dh?.parcel ?? null,
      leadStar: !!dh?.leadStar,
    };
  });
  return { confirms, events: [...evRows.values()].map(toRuleEvent), extraEvents: extraRows.map(toRuleEvent), deliveryOf };
}

/** 상세용: 연결·후보 일정의 준비 기록·완료 보고를 채우고 후보를 다시 정렬(복사본이면 기록 있는 쪽이 위로) */
async function fillRecords(supabase: Supa, state: PrepLinkState): Promise<PrepLinkState> {
  const ids = [state.event?.eventId, ...state.candidates.map((c) => c.eventId)].filter((x): x is string => !!x);
  if (!ids.length) return state;
  const [ev, rep] = await Promise.all([
    supabase.from(PREP_EVENTS_TABLE).select('event_id,prep_checks').in('event_id', ids),
    supabase.from(PREP_REPORTS_TABLE).select('event_id,sent_at').in('event_id', ids),
  ]);
  if (ev.error) throw ev.error;
  if (rep.error) throw rep.error;
  const checks = new Map(((ev.data ?? []) as { event_id: string; prep_checks: PrepChecks | null }[]).map((r) => [r.event_id, r.prep_checks]));
  const sent = new Map(((rep.data ?? []) as { event_id: string; sent_at: string | null }[]).map((r) => [r.event_id, !!r.sent_at]));
  const fill = (c: PrepLinkCandidate): PrepLinkCandidate => {
    const ch = checks.get(c.eventId);
    const text = prepStateText(ch);
    return { ...c, prepState: text, reportSent: sent.get(c.eventId) ?? false, hasPrepRecord: text !== '준비 전' || sent.has(c.eventId) };
  };
  return { ...state, event: state.event ? fill(state.event) : null, candidates: sortCandidates(state.candidates.map(fill)) };
}

// ───────────────────────── 내보내는 읽기 ─────────────────────────

/**
 * 확인서 하나의 연결 상태(상세 — §4-C). 확인서가 없으면 null, DB 오류는 던짐(부르는 쪽이 isMissingSalesTable 로 나눔).
 * 따로 보는 종류·직송·납품일 없음 → 캘린더 창을 안 읽음(F29 — 저장된 연결만). withRecords = 후보의 준비 기록·완료 보고까지(상세).
 */
export async function readPrepLinkForConfirm(
  confirmId: string,
  opts: { withRecords?: boolean; supabase?: Supa } = {},
): Promise<PrepLinkState | null> {
  const id = cleanId(confirmId);
  if (!id) return null;
  const supabase = opts.supabase ?? createAdminClient();
  const [row] = await readConfirmsByIds(supabase, [id]);
  if (!row) return null;
  const other = isOtherSalesType(row.type);
  const knownModes = new Map<string, DeliveryModeEntry>();
  if (!other) {
    const m = (await readDeliveryModes(supabase, [id])).map.get(id);
    if (m) knownModes.set(id, m);
    else
      knownModes.set(id, {
        directShip: false,
        consignName: '',
        fields: { consign: '', shipType: '', head: '', title: '', doc: { consign: '', shipType: '', head: '', title: '' } },
      });
  }
  const skip = other || !!knownModes.get(id)?.directShip || !isYmd(row.delivery_date);
  const windows = skip ? [] : windowsOf([row.delivery_date!]);
  const g = await gather(supabase, { windows, seedConfirms: [row], knownModes });
  const state = resolvePrepLinks(g).byConfirm.get(id) ?? null;
  if (!state || !opts.withRecords) return state;
  return fillRecords(supabase, state);
}

/** 목록 보이는 줄의 출고 준비 칸(확인서 id → 상태). 없는 id 는 빠짐. 최대 MAX_CONFIRM_BADGES */
export async function readConfirmPrepBadges(confirmIds: readonly string[]): Promise<Record<string, PrepLinkState>> {
  const ids = [...new Set(confirmIds.map(cleanId).filter(Boolean))].slice(0, MAX_CONFIRM_BADGES);
  if (!ids.length) return {};
  const supabase = createAdminClient();
  const rows = await readConfirmsByIds(supabase, ids);
  // 따로 보는 종류는 창이 필요 없음(직송은 아직 모름 — 같이 넣어도 판정은 notTarget)
  const windows = windowsOf(rows.filter((r) => !isOtherSalesType(r.type)).map((r) => r.delivery_date ?? ''));
  const g = await gather(supabase, { windows, seedConfirms: rows });
  const { byConfirm } = resolvePrepLinks({ ...g, maxCandidates: 5 });
  const out: Record<string, PrepLinkState> = {};
  for (const r of rows) {
    const st = byConfirm.get(r.id);
    if (st) out[r.id] = st;
  }
  return out;
}

/** 출고 준비 리스트 보이는 일정의 확인서 배지(일정 id → 배지). 없는 일정 id 는 빠짐. 최대 MAX_EVENT_BADGES */
export async function readEventConfirmBadges(eventIds: readonly string[]): Promise<Record<string, PrepConfirmBadge>> {
  const ids = [...new Set(eventIds.map(cleanId).filter(isUuid))].slice(0, MAX_EVENT_BADGES);
  if (!ids.length) return {};
  const supabase = createAdminClient();
  const rows = await readCalendarByIds(supabase, ids);
  if (!rows.length) return {};
  const g = await gather(supabase, { windows: windowsOf(rows.map((r) => r.date)), seedConfirms: [], seedEvents: rows });
  const { byEvent } = resolvePrepLinks(g);
  const out: Record<string, PrepConfirmBadge> = {};
  for (const r of rows) {
    const b = byEvent.get(r.id);
    if (b) out[r.id] = b;
  }
  await fillBadgeParcels(supabase, out, g.deliveryOf);
  return out;
}

/**
 * 📋 줄 '확인서에 택배' pill(DM16) — 앞머리글·손 제목·주소로 못 찾은 배지 확인서만 ① 특이사항을 더 읽어 다시 판정(배지에 든 것만, 칸 하나).
 * 품목 요청사항(items 통째)은 안 읽음(전송량) — 확인서 목록은 그것까지 봄. 못 읽으면 그대로(로그 code 만 — 배지는 표시만).
 */
async function fillBadgeParcels(
  supabase: Supa,
  badges: Record<string, PrepConfirmBadge>,
  deliveryOf: Gathered['deliveryOf'],
): Promise<void> {
  const items = Object.values(badges).flatMap((b) => [...b.linked, ...b.candidates]);
  const ids = [...new Set(items.filter((it) => !it.other && it.parcel === null && deliveryOf.has(it.confirmId)).map((it) => it.confirmId))];
  if (!ids.length) return;
  const parcelOf = new Map<string, PrepConfirmBadgeItem['parcel']>();
  try {
    for (const part of chunks(ids, CHUNK)) {
      const { data, error } = await supabase.from(SALES_CONFIRMS_TABLE).select('id,special').in('id', part);
      if (error) throw error;
      for (const r of (data ?? []) as { id: string; special: string | null }[]) {
        const d = deliveryOf.get(r.id);
        if (!d) continue;
        const h = salesDeliveryHints({ id: r.id, type: d.row.type, address: d.row.address, special: r.special ?? '' }, d.entry?.fields);
        if (h.parcel) parcelOf.set(r.id, h.parcel);
      }
    }
  } catch (err) {
    logFail('배지 특이사항 읽기(택배)', err);
    return;
  }
  for (const it of items) {
    const p = parcelOf.get(it.confirmId);
    if (p && it.parcel === null) it.parcel = p;
  }
}

// ───────────────────────── 쓰기(③ prep_event_id · link_source 만) ─────────────────────────

export interface WriteConfirmLinkInput {
  confirmId: string;
  /** source 'manual' 이면 일정 id(uuid), 'none'·'' 이면 null */
  eventId: string | null;
  /** 'manual' 연결·바꾸기 · 'none' 풀기·출고 일정 없음으로 두기 · '' 'none' 되돌리기(다시 자동으로 찾기) */
  source: 'manual' | 'none' | '';
  /** 화면이 본 ③ updated_at(DB 문자열 그대로) — ③ 줄이 없었으면 null(그때만 새로 만듦) */
  expectedUpdatedAt: string | null;
  actor: string;
}

/**
 * 연결 쓰기(§4-A). 확인서 1 → 일정 1(바꾸면 덮음), 일정 1 → 확인서 여럿 허용(검사 안 함).
 * DB 오류도 던지지 않고 쉬운 말로 돌려줌(로그 code 만). 성공하면 새 workUpdatedAt — 화면이 갱신해야 다음 저장에서 가짜 충돌이 안 남(H16).
 */
export async function writeConfirmLink(input: WriteConfirmLinkInput): Promise<PrepLinkSaveResult> {
  const confirmId = cleanId(input.confirmId);
  const source = input.source;
  if (!confirmId || (source !== 'manual' && source !== 'none' && source !== '')) return { ok: false, error: MSG_LINK_FAIL };
  const eventId = source === 'manual' ? input.eventId : null;
  if (source === 'manual' && !isUuid(eventId)) return { ok: false, error: MSG_LINK_EVENT_GONE };
  const expected = typeof input.expectedUpdatedAt === 'string' && input.expectedUpdatedAt ? input.expectedUpdatedAt : null;
  const supabase = createAdminClient();
  try {
    if (eventId) {
      const { data, error } = await supabase.from(CALENDAR_TABLE).select('id').eq('id', eventId).maybeSingle();
      if (error) throw error;
      if (!data) return { ok: false, error: MSG_LINK_EVENT_GONE };
    }
    const patch = { prep_event_id: eventId, link_source: source, updated_by: cleanActor(input.actor) };
    const back = 'updated_at,prep_event_id,link_source';
    type SavedRow = { updated_at: string; prep_event_id: string | null; link_source: string | null };
    let saved: SavedRow | null = null;
    if (expected === null) {
      const { data, error } = await supabase
        .from(SALES_CONFIRM_WORK_TABLE)
        .insert({ confirm_id: confirmId, ...patch })
        .select(back)
        .single();
      if (error) {
        if (error.code === '23505') return { ok: false, conflict: true, error: MSG_LINK_CONFLICT };
        if (error.code === '23503') return { ok: false, error: /prep_event_id/.test(error.message ?? '') ? MSG_LINK_EVENT_GONE : MSG_LINK_CONFIRM_GONE };
        throw error;
      }
      saved = data as unknown as SavedRow;
    } else {
      const { data, error } = await supabase
        .from(SALES_CONFIRM_WORK_TABLE)
        .update(patch)
        .eq('confirm_id', confirmId)
        .eq('updated_at', expected)
        .select(back);
      if (error) {
        if (error.code === '23503') return { ok: false, error: MSG_LINK_EVENT_GONE };
        throw error;
      }
      const rows = (data ?? []) as unknown as SavedRow[];
      if (!rows.length) return { ok: false, conflict: true, error: MSG_LINK_CONFLICT };
      saved = rows[0];
    }
    if (!saved) return { ok: false, error: MSG_LINK_FAIL };
    const linkSource: PrepLinkSource = isPrepLinkSource(saved.link_source) ? saved.link_source : '';
    return { ok: true, workUpdatedAt: saved.updated_at, prepEventId: saved.prep_event_id ?? null, linkSource };
  } catch (err) {
    logFail('출고 준비 연결 쓰기', err);
    return { ok: false, error: isMissingSalesTable(err) ? MSG_LINK_NO_TABLE : MSG_LINK_FAIL };
  }
}

/**
 * 자동 짝 저장('auto' — F4, 4-2·4-3 에서 부름: 완료 보고 저장·발송, 준비 단추).
 * 지금도 그 일정이 이 확인서의 화면 계산 자동 짝(kind 'auto')이고, ③ 이 prep_event_id null + link_source '' 일 때만 씀
 * (사람이 정한 것·풀어 둔 것 안 덮음). 조건이 안 맞으면 saved false(오류 아님). DB 오류는 던짐 — 부르는 쪽이 잡아 로그 code 만
 * (보고 발송·준비 단추를 막지 말 것).
 */
export async function saveComputedAutoLink(
  confirmId: string,
  eventId: string,
  actor: string,
): Promise<{ saved: boolean; workUpdatedAt: string | null }> {
  const id = cleanId(confirmId);
  if (!id || !isUuid(eventId)) return { saved: false, workUpdatedAt: null };
  const supabase = createAdminClient();
  const state = await readPrepLinkForConfirm(id, { supabase });
  if (!state || state.kind !== 'auto' || state.event?.eventId !== eventId) return { saved: false, workUpdatedAt: state?.workUpdatedAt ?? null };
  const patch = { prep_event_id: eventId, link_source: 'auto', updated_by: cleanActor(actor) };
  const updateIfUnset = async () => {
    const { data, error } = await supabase
      .from(SALES_CONFIRM_WORK_TABLE)
      .update(patch)
      .eq('confirm_id', id)
      .is('prep_event_id', null)
      .eq('link_source', '')
      .select('updated_at');
    if (error) throw error;
    const rows = (data ?? []) as { updated_at: string }[];
    return rows.length ? rows[0].updated_at : null;
  };
  const first = await updateIfUnset();
  if (first) return { saved: true, workUpdatedAt: first };
  if (state.workUpdatedAt !== null) return { saved: false, workUpdatedAt: state.workUpdatedAt }; // ③ 줄이 있는데 그 사이 누가 정함
  // ③ 줄이 없었음 → 만듦(그 사이 누가 만들었으면 조건부로 한 번 더)
  const { data, error } = await supabase.from(SALES_CONFIRM_WORK_TABLE).insert({ confirm_id: id, ...patch }).select('updated_at').single();
  if (!error) return { saved: true, workUpdatedAt: (data as { updated_at: string }).updated_at };
  if (error.code !== '23505') throw error;
  const again = await updateIfUnset();
  return { saved: !!again, workUpdatedAt: again };
}

// ───────────────────────── 4-2 완료 보고 기기 출처(§4-D · F9~F14) ─────────────────────────

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** ① 에서 칸 계산에 필요한 것만(payload 는 서버 안에서 지금 normalize 로 다시 읽음 — 응답에 안 실음) */
const REPORT_SRC_CONFIRM_COLS = 'id,items,replace_info,payload';
/** ④ 1단계부터 있는 칸만(블록 A 의 extra·diff_ack 는 보고 기기에 필요 없음 — 칸 없음 판정 없이 읽음) */
const REPORT_SRC_UNIT_COLS =
  'id,confirm_id,slot_key,unit_no,item_snapshot,asset_id,serial,actual_maker,actual_model,spec_override,checks,note,updated_at,updated_by';
/** + extra — `＋ 줄 추가` 표시(extra.added)가 있어야 추가 줄이 보고 기기로 감(없으면 "영업에서 빠진 칸"으로 셈). SQL 블록 A 전이면 칸 없이 */
const REPORT_SRC_UNIT_COLS_FULL = `${REPORT_SRC_UNIT_COLS},extra`;

/**
 * 확인서들의 칸(상세와 같은 계산 — 저장된 payload 를 지금 normalize 로, 안 읽히면 ① 칸 사본) + ④ 를 붙임.
 * ①·④ 를 id 묶음으로 한 번씩(확인서마다 따로 안 읽음). 없는 확인서는 빠짐.
 * ④ 는 extra 칸까지(추가 줄 표시) — 블록 A 전(칸 없음, isMissingSalesColumn 으로 좁게)이면 extra 없이 다시(그땐 추가 줄도 있을 수 없음).
 */
export async function readSlotLinesFor(
  supabase: Supa,
  confirmIds: readonly string[],
): Promise<Map<string, { lines: SalesSlotLine[]; orphans: SalesUnitRow[] }>> {
  const ids = [...new Set(confirmIds.map(cleanId).filter(Boolean))];
  const out = new Map<string, { lines: SalesSlotLine[]; orphans: SalesUnitRow[] }>();
  if (!ids.length) return out;
  const confirmRows: Json[] = [];
  const unitsBy = new Map<string, SalesUnitRow[]>();
  let unitCols = REPORT_SRC_UNIT_COLS_FULL;
  const readUnits = (part: string[]) =>
    readAllPages<Json>((a, b) =>
      supabase
        .from(SALES_CONFIRM_UNITS_TABLE)
        .select(unitCols)
        .in('confirm_id', part)
        .order('confirm_id')
        .order('slot_key')
        .order('unit_no')
        .order('id')
        .range(a, b) as unknown as PromiseLike<{ data: Json[] | null; error: unknown }>,
    );
  for (const part of chunks(ids, CHUNK)) {
    const { data, error } = await supabase.from(SALES_CONFIRMS_TABLE).select(REPORT_SRC_CONFIRM_COLS).in('id', part);
    if (error) throw error;
    confirmRows.push(...((data ?? []) as unknown as Json[]));
    let units: Json[];
    try {
      units = await readUnits(part);
    } catch (err) {
      if (unitCols === REPORT_SRC_UNIT_COLS || !isMissingSalesColumn(err)) throw err;
      unitCols = REPORT_SRC_UNIT_COLS;
      units = await readUnits(part);
    }
    for (const r of units) {
      const cid = String(r.confirm_id ?? '');
      (unitsBy.get(cid) ?? unitsBy.set(cid, []).get(cid)!).push(unitRowFromDb(r));
    }
  }
  for (const r of confirmRows) {
    const id = String(r.id ?? '');
    if (!id) continue;
    const n = normalizeSalesConfirm(r.payload);
    const rep = isObj(r.replace_info) ? { before: r.replace_info.before ?? null, after: r.replace_info.after ?? null } : null;
    const items = n.ok ? slotItems(n.value) : slotItems({ items: toSalesItems(r.items), replaceInfo: rep });
    out.set(id, buildSlotLines(items, unitsBy.get(id) ?? []));
  }
  return out;
}

/**
 * 자산번호들 → IT재고 한 줄(같은 번호가 여러 탭이면 hint(품목 글자)에 맞는 쪽 — findAssetBriefs 규칙).
 * 색인(lib/inventory/assetIndex — 5분 캐시)은 **한 번만** 읽음: 첫 번호에서 색인을 채우고 나머지는 메모리에서 찾음.
 * 색인을 못 읽으면(시트 한도 등) 거기서 멈추고 error — 번호마다 시트를 다시 읽지 않게(나머지 번호는 안 부름).
 */
export async function readAssetBriefs(
  list: readonly { assetId: string | null | undefined; hint?: string }[],
): Promise<{ briefs: Record<string, ReportUnitBrief>; error: unknown }> {
  const briefs: Record<string, ReportUnitBrief> = {};
  const seen = new Set<string>();
  for (const x of list) {
    const id = String(x.assetId ?? '').trim().toUpperCase();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    try {
      const [b] = await findAssetBriefs(id, x.hint ?? '');
      if (b) briefs[id] = { category: b.category ?? '', gubun: b.gubun ?? '', specLabel: b.specLabel ?? '' };
    } catch (err) {
      return { briefs, error: err };
    }
  }
  return { briefs, error: null };
}

export interface LinkedReportSourceOptions {
  /** 지금 보고 줄(units·sent_at) — undefined 면 읽음, null 이면 보고 없음 */
  report?: { units?: PrepUnit[] | null; sent_at?: string | null } | null;
  /** IT재고 색인으로 구분·사양을 채움(보고 창·저장·발송). 상자 요약은 false — 시트를 안 읽음 */
  withBriefs?: boolean;
  supabase?: Supa;
}

const NO_SKIPPED: LinkedReportSource['skipped'] = { svc: 0, orphan: 0, empty: 0, dupe: 0 };

function legacySource(confirms: LinkedReportConfirm[] = [], excluded: LinkedReportExcluded[] = []): LinkedReportSource {
  return {
    mode: 'legacy',
    confirms,
    excluded,
    units: [],
    skipped: { ...NO_SKIPPED },
    reportOnly: [],
    changedSinceSent: false,
    copyReports: [],
    inventoryWarning: null,
  };
}

/**
 * 일정 하나의 완료 보고 기기 출처(§4-D). 읽기만 — 쓰기 0(자동 짝 'auto' 저장은 부르는 쪽이 saveComputedAutoLink 로).
 *   연결 = 출고 준비 배지와 같은 판정(resolvePrepLinks): ③ 에 저장된 연결('manual'·'auto') + 확실 자동('computed'). **후보는 안 셈.**
 *   그중 영업에서 지움·처리여부 취소·따로 보는 종류는 뺌(excluded) — 취소된 확인서 기기가 카톡·IT재고로 가지 않게.
 *   mode 'confirm' = 남은 확인서에 장비·모니터·기타 칸이 하나라도 있음. 아니면 'legacy'(보고 창에서 직접 — 지금 그대로).
 * DB 오류는 던짐 — 부르는 쪽이 isMissingSalesTable 로 "표 없음(예전처럼)"과 "못 읽음(경고 + 화면 기기 — F23)"을 나눔.
 * IT재고 색인 실패는 던지지 않고 inventoryWarning(구분·사양은 지금 보고 값).
 */
export async function linkedReportSource(eventId: string, opts: LinkedReportSourceOptions = {}): Promise<LinkedReportSource> {
  const id = cleanId(eventId).toLowerCase();
  if (!isUuid(id)) return legacySource();
  const supabase = opts.supabase ?? createAdminClient();
  const rows = await readCalendarByIds(supabase, [id]);
  if (!rows.length) return legacySource();

  // 1) 연결된 확인서 — 출고 준비 리스트 배지와 같은 읽기·판정
  const g = await gather(supabase, { windows: windowsOf(rows.map((r) => r.date)), seedConfirms: [], seedEvents: rows });
  const resolved = resolvePrepLinks(g);
  const included: PrepConfirmBadgeItem[] = [];
  const excluded: LinkedReportExcluded[] = [];
  for (const b of resolved.byEvent.get(id)?.linked ?? []) {
    if (!b.link) continue;
    const reason: LinkedReportExcluded['reason'] | null = b.other ? 'other' : b.salesDeleted ? 'deleted' : b.status === '취소' ? 'cancelled' : null;
    if (reason) excluded.push({ confirmId: b.confirmId, docNo: b.docNo, reason });
    else included.push(b);
  }
  if (!included.length) return legacySource([], excluded);

  // 2) 칸(①④ 한 번씩) · 지금 보고 · IT재고(색인 한 번)
  const slotMap = await readSlotLinesFor(
    supabase,
    included.map((b) => b.confirmId),
  );
  const inputs: PrepUnitsConfirmInput[] = included
    .filter((b) => slotMap.has(b.confirmId))
    .map((b) => ({ confirmId: b.confirmId, docNo: b.docNo, lines: slotMap.get(b.confirmId)!.lines, orphans: slotMap.get(b.confirmId)!.orphans }));
  let report = opts.report;
  if (report === undefined) {
    const { data, error } = await supabase.from(PREP_REPORTS_TABLE).select('units,sent_at').eq('event_id', id).maybeSingle();
    if (error) throw error;
    report = (data as { units: PrepUnit[] | null; sent_at: string | null } | null) ?? null;
  }
  const prevUnits = Array.isArray(report?.units) ? report!.units! : [];
  let briefs: Record<string, ReportUnitBrief> = {};
  let inventoryWarning: string | null = null;
  if (opts.withBriefs) {
    const wanted = inputs.flatMap((c) =>
      c.lines
        .filter((l) => isReportSlotKind(l.kind))
        .flatMap((l) => l.slots.map((s) => ({ assetId: s.unit?.assetId ?? '', hint: `${l.item.cat} ${l.item.model}` }))),
    );
    const r = await readAssetBriefs(wanted);
    briefs = r.briefs;
    if (r.error) {
      logFail('IT재고 색인 읽기(완료 보고 기기)', r.error);
      inventoryWarning = `IT재고를 못 읽어서(${sheetFailReason(r.error)}) 구분·사양은 지금 보고 값으로 넣었어요 — 잠시 뒤 다시 저장하면 채워져요.`;
    }
  }
  const built = prepUnitsFromLines({ confirms: inputs, briefs, prevUnits });

  const confirms: LinkedReportConfirm[] = included
    .map((b) => ({
      confirmId: b.confirmId,
      docNo: b.docNo,
      company: b.company,
      type: b.type,
      deliveryDate: b.deliveryDate,
      link: b.link as LinkedReportConfirm['link'],
      status: b.status,
      directShip: b.directShip,
      deviceSlots: built.perConfirm[b.confirmId]?.deviceSlots ?? 0,
      unitCount: built.perConfirm[b.confirmId]?.unitCount ?? 0,
    }))
    .sort((a, b) => a.docNo.localeCompare(b.docNo) || a.confirmId.localeCompare(b.confirmId));
  if (built.deviceSlots === 0) return legacySource(confirms, excluded);

  // 3) 같은 확인서의 복사본 일정(제목·날짜가 같은 다른 일정 — sure)에서 이미 보낸 보고(F14 경고)
  const copies = new Map<string, PrepLinkCandidate>();
  for (const b of included) {
    const st = resolved.byConfirm.get(b.confirmId);
    for (const c of [st?.event ?? null, ...(st?.candidates ?? [])]) {
      if (c && c.grade === 'sure' && c.eventId !== id) copies.set(c.eventId, c);
    }
  }
  const copyReports: LinkedReportSource['copyReports'] = [];
  if (copies.size) {
    const { data, error } = await supabase
      .from(PREP_REPORTS_TABLE)
      .select('event_id,sent_at')
      .in('event_id', [...copies.keys()])
      .not('sent_at', 'is', null);
    if (error) throw error;
    for (const r of (data ?? []) as { event_id: string; sent_at: string | null }[]) {
      const c = copies.get(r.event_id);
      if (c && r.sent_at) copyReports.push({ eventId: c.eventId, date: c.date, title: c.title, sentAt: r.sent_at });
    }
  }

  return {
    mode: 'confirm',
    confirms,
    excluded,
    units: built.units,
    skipped: built.skipped,
    reportOnly: droppedReportUnits(prevUnits, built.units),
    changedSinceSent: !!report?.sent_at && !sameReportUnitSet(prevUnits, built.units),
    copyReports,
    inventoryWarning,
  };
}
