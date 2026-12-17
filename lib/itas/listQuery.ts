import 'server-only';
import { createAdminClient, isSupabaseConfigured, ITAS_TICKETS_TABLE, ITAS_WORK_TABLE } from '@/lib/supabase/server';
import { readItasImportState } from './importer';
import { maybeSameCases, type LinkCand } from './link';
import { kstYmd, linkTimeOf, shiftYmd, storedCsHandlingOf } from './normalize';
import { readItasPushAck, type ItasPushAckInfo } from './push';
import { baseFor, csReflectOf, type ItasListRowFull } from './pushPlan';
import { compareHandling, csSideOf, isHiddenByDefault, isMissingCsSheetKeyError, isOpenForIt, normSpace } from './rules';
import { ageDays, STALE_DAYS, STALE_WINDOW_DAYS, type ItasListRowStall } from './stall';
import { readStallBriefs, readVisitOverdueIds } from './stallStore';
import type { CsCompare, CsHandling, ItasImportState, ItasListFilter, ItasListRow, ItasStatus, ItasWork, SheetHandling } from './types';

/*
 * ITAS 목록·홈 숫자 읽기 — 읽기만(쓰기 0). 설계 「①'-8」·J16 + ② 창구(docs/tasks/2026-12-10-itas-window.md M33·M37).
 * 목록 응답(ItasListRow)에는 연락처·주소·증상 원문·사진 주소가 없음(타입에 칸이 없고 select 에도 안 넣음). 요약은 가져올 때 전화 꼴을 가린 summary.
 * 흡수된 줄(merged_into 있음)은 목록에 없음. Supabase 는 한 번에 1000줄 → 페이지로(목록 3000줄 상한 → truncated).
 * 비교(✓·✎·↔·⚠)는 처리 줄이 있는 접수만 — 그 접수들만 CS·시트 처리 칸을 따로 읽음(전송량).
 * ②: CS 쪽 = 창구 열쇠(앱·원격 탭)가 있으면 cs_handling(null = 모름 칸은 비교에서 뺌). 기준값 = baseFor(처리 줄, 보내기 ack).
 *     창구 열쇠 없는 누적만 줄·열기만 한 '대기' 줄은 비교 없음(2026-12-10 — compareOf 머리 주석).
 *     보내기 상태는 목록에 state·끊김만(push — held·ack 는 안 실음, C10). 숫자(M33): "CS 에 안 보냄" = ✎, "CS 에서 바뀜·못 보냄" = ↔·⚠(csReflectOf 한 곳).
 *     누적 시트와 다름은 숫자에 안 셈(Q4). A2 전 DB(cs_sheet_key 칸 없음)도 그대로 돎(그 칸 없이 읽음).
 */

type Supa = ReturnType<typeof createAdminClient>;
type DbError = { code?: string | null; message?: string | null } | null | undefined;

const LIST_MAX = 3000;
const ID_CHUNK = 150;
const HOME_NEW_DAYS = 30;
const HOME_WORK_DAYS = 90;

class ListDbError extends Error {
  constructor(readonly pgCode: string) {
    super('itas-list-db');
  }
}

function isMissingTableCode(code: string): boolean {
  return code === '42P01' || code === 'PGRST205';
}

function failOf(err: unknown): { ok: false; code: 'no_table' | 'db_error'; error: string } {
  const code = err instanceof ListDbError ? err.pgCode : 'exception';
  if (isMissingTableCode(code)) return { ok: false, code: 'no_table', error: 'ITAS 표가 아직 없어요 — SQL 을 먼저 실행해 주세요' };
  console.warn(`[itas-list] 읽기 실패(${code})`);
  return { ok: false, code: 'db_error', error: `ITAS 목록을 못 읽었어요(오류 ${code}) — 잠시 뒤 다시 해 보세요` };
}

function check(error: DbError): void {
  if (error) throw new ListDbError(String(error.code ?? '?').slice(0, 12));
}

function chunks<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

async function readAllPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: DbError }>,
  cap: number,
): Promise<{ rows: T[]; truncated: boolean }> {
  const out: T[] = [];
  for (let from = 0; from < cap; from += 1000) {
    const { data, error } = await page(from, Math.min(from + 999, cap - 1));
    check(error);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return { rows: out, truncated: false };
  }
  return { rows: out, truncated: true };
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}
function sheetHandlingOf(v: unknown): Partial<SheetHandling> | null {
  if (!isObj(v)) return null;
  return { handler: str(v.handler), result: str(v.result), handled: str(v.handled) };
}
function baseOf(v: unknown): ItasWork['csBase'] {
  if (!isObj(v)) return {};
  const out: ItasWork['csBase'] = {};
  if (isObj(v.app)) {
    const a = v.app;
    out.app = { handler: str(a.handler), result: str(a.result), handled: str(a.handled), start: str(a.start), end: str(a.end) } as Partial<CsHandling>;
  }
  if (isObj(v.sheet)) out.sheet = sheetHandlingOf(v.sheet) ?? undefined;
  return out;
}

const STATUSES: readonly ItasStatus[] = ['대기', '처리중', '보류', '이관', '완료'];
function statusOf(v: unknown): ItasStatus {
  return STATUSES.includes(v as ItasStatus) ? (v as ItasStatus) : '대기';
}

/** 블록 A2 칸(cs_sheet_key)이 있나 — 한 줄만 물어봄. 칸 없음(42703 + 칸 이름)만 false, 그 밖 오류는 던짐 */
async function hasCsSheetKeyColumn(sb: Supa): Promise<boolean> {
  const { error } = await sb.from(ITAS_TICKETS_TABLE).select('cs_sheet_key').limit(1);
  if (!error) return true;
  if (isMissingCsSheetKeyError(error)) return false;
  check(error);
  return false;
}

// ───────── 목록 ─────────

type TicketDbRow = {
  id: string;
  app_key: string | null;
  sheet_key: string | null;
  /** 블록 A2 — A2 전 DB 면 null 로 채움 */
  cs_sheet_key: string | null;
  received_at: string;
  receipt_date: string;
  vendor: string;
  lease_no: string;
  region: string;
  summary: string;
  cs_author: string;
  asset_no: string;
  serial: string;
  model: string;
  photo_count: number;
  cs_state: string;
  cs_done: boolean;
  cs_deleted: boolean;
  cs_not_it: boolean;
  sheet_gone: boolean;
  has_work: boolean;
};
// 연락처·주소·증상 원문·사진 주소·처리 칸은 안 읽음
const LIST_COLS =
  'id, app_key, sheet_key, received_at, receipt_date, vendor, lease_no, region, summary, cs_author, asset_no, serial, model, photo_count, cs_state, cs_done, cs_deleted, cs_not_it, sheet_gone, has_work';

type WorkDbRow = {
  ticket_id: string;
  status: string;
  handler: string;
  result: string;
  handled: string;
  start_hm: string;
  end_hm: string;
  cs_base: unknown;
  first_opened_at: string | null;
  updated_at: string;
  /** 서버 안에서만 — 사람이 저장했는지(humanSaved)만 목록으로 보냄, 이름 원문은 안 보냄(2026-12-17 F3) */
  updated_by: string | null;
};
const WORK_COLS = 'ticket_id, status, handler, result, handled, start_hm, end_hm, cs_base, first_opened_at, updated_at, updated_by';

type KeysOf = { app_key: string | null; sheet_key: string | null; cs_sheet_key: string | null };
type HandlingCols = { app: unknown; sheet: unknown };

/** 처리 줄 + 그 접수의 CS·시트 처리 칸(비교용) + 보내기 상태·ack(서버 안에서만 — 응답엔 상태만) — 처리 줄이 있는 접수만 */
async function readWorkAndHandling(
  sb: Supa,
  ids: string[],
): Promise<{ work: Map<string, WorkDbRow>; handling: Map<string, HandlingCols>; push: Map<string, ItasPushAckInfo> }> {
  const work = new Map<string, WorkDbRow>();
  const handling = new Map<string, HandlingCols>();
  for (const part of chunks(ids, ID_CHUNK)) {
    const [w, h] = await Promise.all([
      sb.from(ITAS_WORK_TABLE).select(WORK_COLS).in('ticket_id', part),
      sb.from(ITAS_TICKETS_TABLE).select('id, cs_handling, sheet_handling').in('id', part),
    ]);
    check(w.error);
    check(h.error);
    for (const r of (w.data ?? []) as unknown as WorkDbRow[]) work.set(r.ticket_id, r);
    for (const r of (h.data ?? []) as unknown as { id: string; cs_handling: unknown; sheet_handling: unknown }[]) {
      handling.set(r.id, { app: r.cs_handling, sheet: r.sheet_handling });
    }
  }
  const push = await readItasPushAck(sb, [...work.keys()]);
  return { work, handling, push };
}

/** 창구 열쇠(앱·원격 탭)가 있나 = CS 로 보낼 길이 있나(push.ts pushKeyOf 와 같은 기준 — 누적 열쇠는 CS 열쇠가 아님) */
function hasCsKey(keys: KeysOf): boolean {
  return !!keys.app_key || !!keys.cs_sheet_key;
}

/** '대기'(열기만 함)이고 IT 가 다섯 칸 중 아무것도 안 적은 처리 줄 — 비교할 우리 값이 없음 */
function isBlankWaiting(w: WorkDbRow): boolean {
  if (statusOf(w.status) !== '대기') return false;
  return [w.handler, w.result, w.handled, w.start_hm, w.end_hm].every((v) => normSpace(v) === '');
}

/**
 * CS 쪽 비교(창구 열쇠가 있을 때만 — cs_handling). 기준값 = baseFor(처리 줄 cs_base.app, 보내기 ack).
 * 'none'(2026-12-10 고침): ① 창구 열쇠 없음(누적만 줄 — CS 로 보낼 길이 없고, 누적 차이는 숫자에 안 셈 Q4 — 예전엔 누적 값과 비교해 "CS 에 안 보냄"으로 셌음)
 *                         ② '대기'이고 다섯 칸이 다 빈 처리 줄(열기만 함 — CS 쪽 값이 생기면 "CS 가 다름"으로 셌음).
 * 상세는 따로(work.ts — 누적 상자 비교는 그대로).
 */
function compareOf(keys: KeysOf, w: WorkDbRow | undefined, h: HandlingCols | undefined, p: ItasPushAckInfo | undefined): CsCompare {
  if (!w || !h) return { state: 'none', fields: {} };
  if (!hasCsKey(keys) || isBlankWaiting(w)) return { state: 'none', fields: {} };
  const ours = { handler: w.handler ?? '', result: w.result ?? '', handled: w.handled ?? '', startHm: w.start_hm ?? '', endHm: w.end_hm ?? '' };
  const base = baseOf(w.cs_base);
  const side = csSideOf({
    appKey: keys.app_key,
    csSheetKey: keys.cs_sheet_key,
    sheetKey: keys.sheet_key,
    csHandling: storedCsHandlingOf(h.app),
    sheetHandling: sheetHandlingOf(h.sheet),
  });
  if (side.side === 'app') {
    const appBase = baseFor({ csBase: { app: base.app }, updatedAt: w.updated_at }, p ? { ack: p.ack, ackAt: p.ackAt } : null);
    return compareHandling(ours, side.handling, appBase, 'app', { fromSheet: side.fromSheet });
  }
  return { state: 'none', fields: {} };
}

function flagOf(t: TicketDbRow): ItasListRow['flag'] {
  if (t.cs_deleted) return 'cs_deleted';
  if (t.cs_not_it) return 'cs_not_it';
  // 누적 사라짐(K9)은 창구 열쇠(앱·원격 탭)도 없는 시트만 접수에서만(§5-2)
  if (!t.app_key && !t.cs_sheet_key && t.sheet_gone) return 'sheet_gone';
  return '';
}

function matchQuery(t: TicketDbRow, q: string): boolean {
  const needle = q.replace(/\s+/g, '').toLowerCase();
  if (!needle) return true;
  return [t.vendor, t.asset_no, t.serial, t.summary, t.lease_no, t.model].some((v) =>
    (v ?? '').replace(/\s+/g, '').toLowerCase().includes(needle),
  );
}

/** 목록 행 = 기존 행 + 접수일·멈춘 이유(메모·since·이름 없음 — ST7) */
export type ItasListRowWithStall = ItasListRowFull & ItasListRowStall;

/**
 * 목록 — counts(M33): new = 새 접수, doing = 처리 중, ours = "CS 에 안 보냄"(✎), theirs = "CS 에서 바뀜·못 보냄"(↔·⚠).
 * 숫자 칸 이름은 예전 그대로(화면이 글자만 바꿈). 'CS 반영' 표시는 화면이 csReflectOf(compare.state, push) 로(같은 함수).
 */
export async function loadItasList(f: ItasListFilter): Promise<
  | {
      ok: true;
      rows: ItasListRowWithStall[];
      counts: { new: number; doing: number; ours: number; theirs: number };
      truncated: boolean;
      state: ItasImportState | null;
      /** 한국 오늘 'YYYY-MM-DD'(D+n·약속 지남 계산용) · 멈춘 이유 읽기 결과(no_table = 칩 없음, error = 안내 한 줄) */
      today: string;
      stallState: 'ok' | 'no_table' | 'error';
    }
  | { ok: false; code: 'no_table' | 'db_error'; error: string }
> {
  if (!isSupabaseConfigured()) return { ok: false, code: 'db_error', error: 'Supabase 설정이 필요해요' };
  const days = f.days === 90 || f.days === 365 ? f.days : 30;
  try {
    const sb = createAdminClient();
    const since = shiftYmd(kstYmd(Date.now()), -days);
    const withCsKey = await hasCsSheetKeyColumn(sb);
    const cols = withCsKey ? `${LIST_COLS}, cs_sheet_key` : LIST_COLS;
    const [{ rows: rawTickets, truncated }, state] = await Promise.all([
      readAllPages<TicketDbRow>(
        (from, to) =>
          sb
            .from(ITAS_TICKETS_TABLE)
            .select(cols)
            .is('merged_into', null)
            .gte('receipt_date', since)
            .order('received_at', { ascending: false })
            .order('id')
            .range(from, to) as unknown as PromiseLike<{ data: TicketDbRow[] | null; error: DbError }>,
        LIST_MAX,
      ),
      readItasImportState(),
    ]);
    const tickets = rawTickets.map((t) => ({ ...t, cs_sheet_key: typeof t.cs_sheet_key === 'string' ? t.cs_sheet_key : null }));

    const { work, handling, push } = await readWorkAndHandling(
      sb,
      tickets.filter((t) => t.has_work).map((t) => t.id),
    );

    // 멈춘 이유(ST15) — 처리 줄 있는 접수만, 실패해도 목록은 그대로(stallState 로만 알림)
    const stalls = await readStallBriefs(
      sb,
      tickets.filter((t) => t.has_work).map((t) => t.id),
    );

    const all: Array<{ t: TicketDbRow; row: ItasListRowWithStall; hidden: boolean }> = [];
    for (const t of tickets) {
      const w = work.get(t.id);
      const hasRemote = !!t.cs_sheet_key;
      const sources: ItasListRow['sources'] = t.app_key && (t.sheet_key || hasRemote) ? 'both' : t.app_key ? 'app' : 'sheet';
      const workBrief = w
        ? { status: statusOf(w.status), handler: w.handler ?? '', result: w.result ?? '', updatedAt: w.updated_at, humanSaved: (w.updated_by ?? '') !== '' }
        : null;
      const flag = flagOf(t);
      const p = w ? push.get(t.id) : undefined;
      const row: ItasListRowWithStall = {
        id: t.id,
        receivedAt: t.received_at,
        receiptDate: String(t.receipt_date ?? '').slice(0, 10),
        stall: w ? (stalls.map.get(t.id) ?? null) : null,
        vendor: t.vendor ?? '',
        leaseNo: t.lease_no ?? '',
        region: t.region ?? '',
        summary: t.summary ?? '',
        csAuthor: t.cs_author ?? '',
        assetNo: t.asset_no ?? '',
        model: t.model ?? '',
        photoCount: Number(t.photo_count) || 0,
        csState: t.cs_state ?? '',
        csDone: t.cs_done === true,
        sources,
        flag,
        isNew: false,
        maybeSame: [],
        work: workBrief,
        compare: compareOf(t, w, handling.get(t.id), p),
        // 창구 열쇠 없는 줄(누적만)은 CS 로 보낼 길이 없음 — 옛 보내기 결과(예: 누적 열쇠로 물어 404)로 "못 보냄"을 세지 않음(상세 상자엔 그대로)
        push: p && hasCsKey(t) ? p.brief : null,
        srcKeys: { app: !!t.app_key, remote: hasRemote, ledger: !!t.sheet_key },
      };
      row.isNew = (!w || !w.first_opened_at) && isOpenForIt(row, workBrief);
      all.push({ t, row, hidden: isHiddenByDefault(row, workBrief) });
    }
    const visible = all.filter((x) => !x.hidden);

    // "같은 건일 수 있어요" — 앱 열쇠 있는 줄(묶음 포함 — 2026-12-10: 누적 사본·원격 탭 줄이 따로 남은 묶음 줄도) ↔ 앱 열쇠 없는 줄(계산값 — 저장 안 함)
    const cands: LinkCand[] = visible
      .map((x) => {
        const side = x.t.app_key ? 'app' : 'sheet';
        return {
          id: x.t.id,
          side,
          date: x.t.receipt_date,
          time: linkTimeOf(side, x.t.received_at),
          vendor: x.t.vendor ?? '',
          asset: x.t.asset_no ?? '',
          serial: x.t.serial ?? '',
          hasWork: x.t.has_work,
        };
      });
    const maybe = maybeSameCases(cands);
    for (const x of visible) x.row.maybeSame = maybe.get(x.t.id) ?? [];

    const counts = { new: 0, doing: 0, ours: 0, theirs: 0 };
    for (const { row } of visible) {
      if (row.isNew) counts.new += 1;
      if (row.work?.status === '처리중') counts.doing += 1;
      const reflect = csReflectOf(row.compare.state, row.push);
      if (reflect === 'unsent') counts.ours += 1;
      if (reflect === 'changed' || reflect === 'failed') counts.theirs += 1;
    }

    const handler = (f.handler ?? '').trim();
    const rows = visible
      .filter(({ row }) => (f.view === 'open' ? isOpenForIt(row, row.work) : f.view === 'done' ? !isOpenForIt(row, row.work) : true))
      .filter(({ row }) => !handler || row.work?.handler === handler)
      .filter(({ t }) => matchQuery(t, f.q ?? ''))
      .map(({ row }) => row);

    return { ok: true, rows, counts, truncated, state, today: kstYmd(Date.now()), stallState: stalls.state };
  } catch (err) {
    return failOf(err);
  }
}

// ───────── 홈 숫자 ─────────

/**
 * 홈 카드 "ITAS": 새 접수(처리 줄 없고 CS 쪽도 안 끝난 최근 30일 — count head. cs_done 은 받기가 rules.csDoneOf 로 매긴 값 → 목록 isNew 와 같은 판정) ·
 * 처리 중(count head) · CS 에 안 보냄(최근 90일 안 저장한 처리 줄 — 목록과 같은 csReflectOf 'unsent' 계산값).
 * 2026-12-11 더함: stale = 접수 90일 안 미처리 중 D+7 이상(처리 줄 없는 접수 count head 1번 + 처리 줄 있는 접수는 아래 90일 고리 안에서),
 * promiseOverdue = 그 미처리 중 방문 약속이 지난 접수(멈춘 이유 표 select 1번 — 표 없음·실패면 0). 앞 세 숫자 계산은 그대로.
 */
export async function loadItasCounts(): Promise<
  | { ok: true; new: number; doing: number; ours: number; stale: number; promiseOverdue: number; state: ItasImportState | null }
  | { ok: false; code: 'no_table' | 'db_error'; error: string }
> {
  if (!isSupabaseConfigured()) return { ok: false, code: 'db_error', error: 'Supabase 설정이 필요해요' };
  try {
    const sb = createAdminClient();
    const nowMs = Date.now();
    const since = shiftYmd(kstYmd(nowMs), -HOME_NEW_DAYS);
    const [newRes, doingRes, state, withCsKey] = await Promise.all([
      sb
        .from(ITAS_TICKETS_TABLE)
        .select('id', { count: 'exact', head: true })
        .is('merged_into', null)
        .eq('has_work', false)
        .eq('cs_done', false)
        .eq('cs_deleted', false)
        .eq('cs_not_it', false)
        .gte('receipt_date', since)
        .or('app_key.not.is.null,sheet_gone.eq.false'),
      sb.from(ITAS_WORK_TABLE).select('ticket_id', { count: 'exact', head: true }).eq('status', '처리중'),
      readItasImportState(),
      hasCsSheetKeyColumn(sb),
    ]);
    check(newRes.error);
    check(doingRes.error);

    // 처리 줄 없는 접수 중 D+7 이상(90일 안) — "새 접수"와 같은 거르기, 날짜 범위만 다름(목록 flagOf 와 맞춤)
    const today = kstYmd(nowMs);
    const staleNoWork = await sb
      .from(ITAS_TICKETS_TABLE)
      .select('id', { count: 'exact', head: true })
      .is('merged_into', null)
      .eq('has_work', false)
      .eq('cs_done', false)
      .eq('cs_deleted', false)
      .eq('cs_not_it', false)
      .gte('receipt_date', shiftYmd(today, -STALE_WINDOW_DAYS))
      .lte('receipt_date', shiftYmd(today, -STALE_DAYS))
      .or(withCsKey ? 'app_key.not.is.null,cs_sheet_key.not.is.null,sheet_gone.eq.false' : 'app_key.not.is.null,sheet_gone.eq.false');
    check(staleNoWork.error);
    let stale = staleNoWork.count ?? 0;
    const openWithWork = new Set<string>();
    const staleSince = shiftYmd(today, -STALE_WINDOW_DAYS);

    const { rows: works } = await readAllPages<WorkDbRow>(
      (from, to) =>
        sb
          .from(ITAS_WORK_TABLE)
          .select(WORK_COLS)
          .gte('updated_at', new Date(nowMs - HOME_WORK_DAYS * 86_400_000).toISOString())
          .order('ticket_id')
          .range(from, to) as unknown as PromiseLike<{ data: WorkDbRow[] | null; error: DbError }>,
      5000,
    );
    const push = await readItasPushAck(
      sb,
      works.map((w) => w.ticket_id),
    );
    let ours = 0;
    type T = KeysOf & { id: string; cs_handling: unknown; sheet_handling: unknown; receipt_date: string; cs_done: boolean; merged_into: string | null };
    const tCols = withCsKey
      ? 'id, app_key, sheet_key, cs_sheet_key, cs_handling, sheet_handling, receipt_date, cs_done, merged_into'
      : 'id, app_key, sheet_key, cs_handling, sheet_handling, receipt_date, cs_done, merged_into';
    for (const part of chunks(works, ID_CHUNK)) {
      const { data, error } = await sb
        .from(ITAS_TICKETS_TABLE)
        .select(tCols)
        .in(
          'id',
          part.map((w) => w.ticket_id),
        );
      check(error);
      const byId = new Map<string, T>();
      for (const r of (data ?? []) as unknown as T[]) byId.set(r.id, { ...r, cs_sheet_key: typeof r.cs_sheet_key === 'string' ? r.cs_sheet_key : null });
      for (const w of part) {
        const t = byId.get(w.ticket_id);
        if (!t) continue;
        const workBrief = { status: statusOf(w.status), humanSaved: (w.updated_by ?? '') !== '' };
        if (!t.merged_into && isOpenForIt({ csDone: t.cs_done === true }, workBrief)) {
          openWithWork.add(t.id);
          const rd = String(t.receipt_date ?? '').slice(0, 10);
          const n = ageDays(rd, today);
          if (rd >= staleSince && n !== null && n >= STALE_DAYS) stale += 1;
        }
        const p = push.get(w.ticket_id);
        const c = compareOf(t, w, { app: t.cs_handling, sheet: t.sheet_handling }, p);
        if (csReflectOf(c.state, p && hasCsKey(t) ? p.brief : null) === 'unsent') ours += 1;
      }
    }
    const overdue = await readVisitOverdueIds(sb, today);
    let promiseOverdue = 0;
    for (const id of overdue.ids) if (openWithWork.has(id)) promiseOverdue += 1;
    return { ok: true, new: newRes.count ?? 0, doing: doingRes.count ?? 0, ours, stale, promiseOverdue, state };
  } catch (err) {
    return failOf(err);
  }
}
