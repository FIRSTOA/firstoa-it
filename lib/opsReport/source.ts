import 'server-only';

/**
 * IT 운영 보고서 — ITAS 접수·처리 읽기(**읽기만 — 쓰기 0**). ITAS 표(it_itas_tickets·it_itas_work)는 가져오기·처리 화면 몫이라 여기서 안 바꿈.
 * - **2026-10-01(CS_FROM)부터 = CS 서비스 기준**(사용자 2026-12-17): 볼 때마다 CS 창구(R1 목록 — 이미 있는 lib/itas/window.ts, 읽기만)를 읽어 접수·완료를 정함(csTickets.ts).
 *   창구는 92일까지만 주므로 그보다 옛날이거나 창구를 못 읽으면 CS 에서 받아 둔 값(cs_handling)으로. CS 에 없는 누적 시트 전용 줄은 안 셈(중복 집계 방지).
 * - 그 전 = CS 에 기록이 없어 예전 방식 그대로: 흡수된 줄(merged_into)·목록 기본 숨김(앱 지움·IT 아님·시트에서 사라짐 + 처리 줄 없음)을 뺌
 *   — ITAS 목록과 같은 판정(rules.isHiddenByDefault·isOpenForIt — 사본 금지).
 * - 연락처·주소·사진은 안 읽음(요약 summary 는 가져올 때 전화 꼴을 가린 값). 처리여부는 jsonb 안 result 한 칸만(->>).
 * - detail = 보고서 하나를 만들 때만 증상·처리내용 원문·작업 시각·S/N 도 읽어 **다듬은 글(detail.ts)만** 내보냄 — 원문·사람 이름은 이 파일 밖으로 안 나감(목록 화면은 안 읽음).
 * - 기간 안 접수 = readOpsTickets · 전체 기간 상호 글자만 = readAllVendors(업체 등록창).
 * - Supabase 한 번 1000줄 → 페이지로(상한 20000줄 → truncated).
 * - 로그 '[ops-report]' code·건수만.
 */
import { ITAS_FEED_SOURCE } from '@/lib/itas/config';
import { kstYmd, shiftYmd, summaryOf, ticketFromWindow } from '@/lib/itas/normalize';
import { isHiddenByDefault, isMissingCsSheetKeyError, isOpenForIt, sheetStatusKind } from '@/lib/itas/rules';
import type { ItasStatus, ItasWindowRow } from '@/lib/itas/types';
import { fetchWindowList } from '@/lib/itas/window';
import { createAdminClient, isSupabaseConfigured, ITAS_TICKETS_TABLE, ITAS_WORK_TABLE } from '@/lib/supabase/server';
import type { OpsTicket } from './aggregate';
import { CS_FROM, csLabelOf, csResultOf, matchCs } from './csTickets';
import { actionOf, holdOf, howOf, saidTimes, symptomOf, workMinutes } from './detail';
import { periodRange } from './period';
import { OPS_LINE_ACT_MAX, OPS_LINE_TEXT_MAX, type OpsCsInfo } from './types';

type Supa = ReturnType<typeof createAdminClient>;
type DbError = { code?: string | null; message?: string | null } | null | undefined;

const TICKETS_MAX = 20_000;
const ID_CHUNK = 150;

export class OpsSourceError extends Error {
  constructor(readonly pgCode: string) {
    super('ops-report-source');
  }
}

function check(error: DbError): void {
  if (error) throw new OpsSourceError(String(error.code ?? '?').slice(0, 12));
}

type TicketRow = {
  id: string;
  app_key: string | null;
  cs_sheet_key?: string | null;
  receipt_date: string;
  vendor: string | null;
  lease_no: string | null;
  asset_no: string | null;
  model: string | null;
  item: string | null;
  title: string | null;
  summary: string | null;
  cs_done: boolean | null;
  cs_deleted: boolean | null;
  cs_not_it: boolean | null;
  sheet_gone: boolean | null;
  has_work: boolean | null;
  cs_result: string | null;
  cs_sheet: string | null;
  cs_open: string | null;
  sheet_result: string | null;
  // 아래는 detail 일 때만
  serial?: string | null;
  symptom?: string | null;
  cs_author?: string | null;
  cs_handler?: string | null;
  cs_handled?: string | null;
  cs_start?: string | null;
  cs_end?: string | null;
  sheet_handler?: string | null;
  sheet_handled?: string | null;
};

const BASE_COLS =
  'id, app_key, receipt_date, vendor, lease_no, asset_no, model, item, title, summary, cs_done, cs_deleted, cs_not_it, sheet_gone, has_work, cs_result:cs_handling->>result, cs_sheet:cs_handling->>sheetState, cs_open:cs_handling->>_open, sheet_result:sheet_handling->>result';

const DETAIL_COLS =
  ', serial, symptom, cs_author, cs_handler:cs_handling->>handler, cs_handled:cs_handling->>handled, cs_start:cs_handling->>start, cs_end:cs_handling->>end, sheet_handler:sheet_handling->>handler, sheet_handled:sheet_handling->>handled';

// updated_by = 사람이 저장했는지만 봄(rules.isOpenForIt 의 humanSaved — 2026-12-17 F3). 이름 원문은 보고서로 안 감
type WorkRow = { ticket_id: string; status: string | null; result: string | null; updated_by?: string | null; handler?: string | null; handled?: string | null; start_hm?: string | null; end_hm?: string | null };

const STATUSES: readonly ItasStatus[] = ['대기', '처리중', '보류', '이관', '완료'];
function statusOf(v: unknown): ItasStatus {
  return STATUSES.includes(v as ItasStatus) ? (v as ItasStatus) : '대기';
}

type FlagRow = Pick<TicketRow, 'app_key' | 'cs_sheet_key' | 'cs_deleted' | 'cs_not_it' | 'sheet_gone'>;
function flagOf(t: FlagRow): '' | 'cs_deleted' | 'cs_not_it' | 'sheet_gone' {
  if (t.cs_deleted) return 'cs_deleted';
  if (t.cs_not_it) return 'cs_not_it';
  if (!t.app_key && !t.cs_sheet_key && t.sheet_gone) return 'sheet_gone';
  return '';
}

async function readTicketPages(sb: Supa, from: string, to: string, withCsKey: boolean, detail: boolean): Promise<{ rows: TicketRow[]; truncated: boolean }> {
  const cols = `${BASE_COLS}${detail ? DETAIL_COLS : ''}${withCsKey ? ', cs_sheet_key' : ''}`;
  const out: TicketRow[] = [];
  for (let start = 0; start < TICKETS_MAX; start += 1000) {
    const { data, error } = await sb
      .from(ITAS_TICKETS_TABLE)
      .select(cols)
      .is('merged_into', null)
      .gte('receipt_date', from)
      .lte('receipt_date', to)
      .order('receipt_date')
      .order('id')
      .range(start, Math.min(start + 999, TICKETS_MAX - 1));
    if (error) {
      if (withCsKey && isMissingCsSheetKeyError(error)) return readTicketPages(sb, from, to, false, detail);
      check(error);
    }
    const rows = (data ?? []) as unknown as TicketRow[];
    out.push(...rows);
    if (rows.length < 1000) return { rows: out, truncated: false };
  }
  return { rows: out, truncated: true };
}

async function readWork(sb: Supa, ids: string[], detail: boolean): Promise<Map<string, WorkRow>> {
  const out = new Map<string, WorkRow>();
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const part = ids.slice(i, i + ID_CHUNK);
    const { data, error } = await sb.from(ITAS_WORK_TABLE).select(`ticket_id, status, result, updated_by${detail ? ', handler, handled, start_hm, end_hm' : ''}`).in('ticket_id', part);
    check(error);
    for (const r of (data ?? []) as unknown as WorkRow[]) out.set(r.ticket_id, r);
  }
  return out;
}

function text(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export type OpsSourceResult =
  | { ok: true; tickets: OpsTicket[]; truncated: boolean; today: string; cs: OpsCsInfo }
  | { ok: false; code: 'no_table' | 'db_error'; error: string };

const VENDORS_MAX = 60_000;
export type OpsVendorsResult =
  | { ok: true; tickets: OpsTicket[]; truncated: boolean }
  | { ok: false; code: 'no_table' | 'db_error'; error: string };

/**
 * 전체 기간 접수의 상호만(업체 등록창 — 어떤 업체가 몇 건 · 업체 삭제 확인). 이력이 있는지 보는 것이라 누적 시트 전용 줄도 셈(흡수된 줄·기본 숨김만 뺌).
 * 상호·접수일만 채운 OpsTicket 을 돌려줘 업체 묶기(groupByCompany)를 그대로 씀 — 결과(완료·진행)는 안 읽음.
 */
export async function readAllVendors(): Promise<OpsVendorsResult> {
  if (!isSupabaseConfigured()) return { ok: false, code: 'db_error', error: 'Supabase 설정이 필요해요' };
  const t0 = Date.now();
  try {
    const sb = createAdminClient();
    const read = async (withCsKey: boolean): Promise<{ tickets: OpsTicket[]; truncated: boolean }> => {
      const cols = `id, vendor, receipt_date, app_key, cs_deleted, cs_not_it, sheet_gone, has_work${withCsKey ? ', cs_sheet_key' : ''}`;
      const tickets: OpsTicket[] = [];
      for (let start = 0; start < VENDORS_MAX; start += 1000) {
        const { data, error } = await sb.from(ITAS_TICKETS_TABLE).select(cols).is('merged_into', null).order('id').range(start, start + 999);
        if (error && withCsKey && isMissingCsSheetKeyError(error)) return read(false);
        check(error);
        const rows = (data ?? []) as unknown as (FlagRow & Pick<TicketRow, 'id' | 'vendor' | 'receipt_date' | 'has_work'>)[];
        for (const r of rows) {
          if (isHiddenByDefault({ flag: flagOf(r) }, r.has_work ? { status: '대기' } : null)) continue;
          tickets.push({ id: r.id, receiptDate: String(r.receipt_date ?? '').slice(0, 10), vendor: text(r.vendor), leaseNo: '', assetNo: '', model: '', item: '', title: '', summary: '', outcome: 'open', result: '', resultKind: 'none' });
        }
        if (rows.length < 1000) return { tickets, truncated: false };
      }
      return { tickets, truncated: true };
    };
    const { tickets, truncated } = await read(true);
    console.log(`[ops-report] vendors used=${tickets.length} truncated=${truncated} ms=${Date.now() - t0}`);
    return { ok: true, tickets, truncated };
  } catch (err) {
    const code = err instanceof OpsSourceError ? err.pgCode : 'exception';
    if (code === '42P01' || code === 'PGRST205') return { ok: false, code: 'no_table', error: 'ITAS 표가 아직 없어요 — ITAS SQL 을 먼저 실행해 주세요' };
    console.warn(`[ops-report] vendors 읽기 실패(${code})`);
    return { ok: false, code: 'db_error', error: `ITAS 업체를 못 읽었어요(오류 ${code}) — 잠시 뒤 다시 해 보세요` };
  }
}

/** 창구가 한 번에 주는 날수(92일) 안 */
const CS_DAYS = 91;
/** 접수일과 들어온 날이 며칠 다른 줄까지 받으려고 기간보다 앞당겨 읽는 날수 */
const CS_PAD = 3;

/** CS 목록을 지금 읽음 — 이 기간에 CS 로 볼 날이 없으면 null */
async function readCsNow(from: string, to: string, today: string): Promise<{ ok: boolean; rows: ItasWindowRow[]; goneFrom: string } | null> {
  const oldest = shiftYmd(today, -CS_DAYS);
  if (to < CS_FROM || to < oldest) return null;
  if (from > today) return { ok: true, rows: [], goneFrom: '' };
  if (ITAS_FEED_SOURCE !== 'feed') return { ok: false, rows: [], goneFrom: '' };
  const want = shiftYmd(from > CS_FROM ? from : CS_FROM, -CS_PAD);
  const since = want > oldest ? want : oldest;
  const r = await fetchWindowList({ since, open: false });
  // 한 줄도 없이 오면 못 읽은 것으로 봄(건수가 전부 0 으로 보이지 않게)
  if (!r.ok || !r.rows.length) return { ok: false, rows: [], goneFrom: '' };
  const whole = !r.truncated && !r.clipped && r.badShape === 0;
  return { ok: true, rows: r.rows, goneFrom: whole ? shiftYmd(since, CS_PAD) : '' };
}

/** CS 에서 온 줄 중 우리 표가 이미 아는 것(접수일이 달라 다른 달에 있음) — 두 달에서 세지 않게 */
async function knownKeys(sb: Supa, rows: readonly ItasWindowRow[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (const [col, kind] of [['app_key', 'app'], ['cs_sheet_key', 'sheet']] as const) {
    const keys = rows.filter((r) => r.kind === kind).map((r) => r.key);
    for (let i = 0; i < keys.length; i += ID_CHUNK) {
      const { data, error } = await sb.from(ITAS_TICKETS_TABLE).select(`key:${col}`).in(col, keys.slice(i, i + ID_CHUNK));
      if (error && isMissingCsSheetKeyError(error)) break;
      check(error);
      for (const r of (data ?? []) as unknown as { key: string }[]) out.add(r.key);
    }
  }
  return out;
}

/** CS 에서 받아 둔 '안 끝남'(창구가 준 값 — 없으면 예전 칸) */
function storedOpen(r: TicketRow): boolean {
  return r.cs_open ? r.cs_open === 'true' : r.cs_done !== true;
}

/** 끝났는지 + 처리여부 글자 → 보고서의 결과(취소·중복은 완료와 따로) */
function outcomeOf(open: boolean, raw: string, transfer = false): Pick<OpsTicket, 'outcome' | 'result' | 'resultKind'> {
  if (open) return { outcome: 'open', result: '', resultKind: 'none' };
  const result = raw.trim().replace(/\s+/g, ' ');
  const kind = sheetStatusKind(result);
  return { outcome: kind === 'cancel' ? 'cancel' : 'done', result, resultKind: kind === 'none' && transfer ? 'transfer' : kind };
}

/** 접수 하나의 원문(이 파일 안에서만) — handled·times 는 믿는 순서대로(우리 처리 기록 → 방금 읽은 CS → 받아 둔 CS → 누적 시트) */
type RawDetail = { serial: string; title: string; symptom: string; handled: string[]; times: [string, string][]; people: string[] };

const s0 = (v: unknown): string => text(v).trim();

function rawOf(r: TicketRow, w: WorkRow | undefined, hits: readonly ItasWindowRow[]): RawDetail {
  return {
    serial: s0(r.serial),
    title: s0(r.title),
    symptom: s0(r.symptom) || s0(r.summary),
    handled: [s0(w?.handled), ...hits.map((h) => s0(h.handling.handled)), s0(r.cs_handled), s0(r.sheet_handled)],
    times: [[s0(w?.start_hm), s0(w?.end_hm)], ...hits.map((h): [string, string] => [s0(h.handling.start), s0(h.handling.end)]), [s0(r.cs_start), s0(r.cs_end)]],
    people: [s0(w?.handler), s0(r.cs_author), s0(r.cs_handler), s0(r.sheet_handler)],
  };
}

/** 원문 → 부록 글·지원 방식·시간(규칙 = detail.ts). 방문은 작업 시각에 이동 시간이 섞일 수 있어 '방문 n분'이라고 적힌 것만 방문 시간으로 씀 */
function detailOf(x: RawDetail, people: readonly string[]): NonNullable<OpsTicket['detail']> {
  const handled = x.handled.find(Boolean) ?? '';
  const act = actionOf(handled, people, OPS_LINE_ACT_MAX);
  const how = howOf(handled);
  const said = saidTimes(handled);
  const at = x.times.find(([a, b]) => a && b);
  const span = at ? workMinutes(at[0], at[1]) : null;
  const work = said.work ?? span;
  return {
    serial: x.serial,
    symptom: symptomOf(x.title, x.symptom, people, OPS_LINE_TEXT_MAX),
    act,
    hold: act ? holdOf(act) : '',
    how,
    remote: how === 'visit' ? null : (said.remote ?? (how === 'remote' ? work : null)),
    visit: how === 'remote' ? null : said.visit,
    work,
    hm: at && span !== null ? `${at[0].slice(0, 5)}~${at[1].slice(0, 5)}` : '',
  };
}

/** 기간 안 IT AS 접수(보고서에 셀 것만) — 결과(진행·완료·취소)는 지금 기준. detail = 부록 글까지(보고서를 만들 때만) */
export async function readOpsTickets(period: string, opts: { detail?: boolean } = {}): Promise<OpsSourceResult> {
  const detail = opts.detail === true;
  if (!isSupabaseConfigured()) return { ok: false, code: 'db_error', error: 'Supabase 설정이 필요해요' };
  const t0 = Date.now();
  try {
    const sb = createAdminClient();
    const { from, to } = periodRange(period);
    const today = kstYmd(Date.now());
    const [{ rows, truncated }, live] = await Promise.all([readTicketPages(sb, from, to, true, detail), readCsNow(from, to, today)]);
    const work = await readWork(
      sb,
      rows.filter((r) => r.has_work).map((r) => r.id),
      detail,
    );
    const tickets: OpsTicket[] = [];
    const raws: RawDetail[] = [];
    const push = (r: TicketRow, res: ReturnType<typeof outcomeOf>, hits: readonly ItasWindowRow[] = []) => {
      if (detail) raws.push(rawOf(r, work.get(r.id), hits));
      tickets.push({
        id: r.id,
        receiptDate: String(r.receipt_date ?? '').slice(0, 10),
        vendor: text(r.vendor),
        leaseNo: text(r.lease_no),
        assetNo: text(r.asset_no),
        model: text(r.model),
        item: text(r.item),
        title: text(r.title),
        summary: text(r.summary),
        ...res,
      });
    };

    // ① CS 에 기록이 없던 때 — 예전 방식(우리 처리 기록 → CS → 누적 시트)
    for (const r of rows.filter((x) => x.receipt_date < CS_FROM)) {
      const w = work.get(r.id);
      const brief = w ? { status: statusOf(w.status), humanSaved: text(w.updated_by) !== '' } : null;
      if (isHiddenByDefault({ flag: flagOf(r) }, brief)) continue;
      // 우리 처리 상태가 '이관'인데 글자가 없으면 이관으로 셈
      push(r, outcomeOf(isOpenForIt({ csDone: r.cs_done === true }, brief), text(w?.result).trim() || text(r.cs_result).trim() || text(r.sheet_result), brief?.status === '이관'));
    }

    // ② CS 서비스 기준 — 방금 읽은 값이 있으면 그 값, 없으면 CS 에서 받아 둔 값
    const m = matchCs(rows.filter((x) => x.receipt_date >= CS_FROM), live?.rows ?? [], live?.goneFrom ?? '');
    for (const { row: r, hits } of m.picked) {
      const open = hits.length ? hits.every((h) => h.open) : storedOpen(r);
      push(r, outcomeOf(open, hits.map(csResultOf).find(Boolean) || text(r.cs_result).trim() || text(r.cs_sheet)), hits);
    }
    const inPeriod = m.fresh.filter((r) => r.receiptDate >= CS_FROM && r.receiptDate >= from && r.receiptDate <= to);
    const known = inPeriod.length ? await knownKeys(sb, inPeriod) : new Set<string>();
    const fresh = inPeriod.filter((r) => !known.has(r.key));
    for (const r of fresh) {
      const c = ticketFromWindow(r)?.content;
      if (!c) continue;
      if (detail) raws.push({ serial: c.serial, title: c.title, symptom: c.symptom, handled: [s0(r.handling.handled)], times: [[s0(r.handling.start), s0(r.handling.end)]], people: [s0(r.handling.handler), c.cs_author] });
      tickets.push({ id: r.key.replace(/^app:/, ''), receiptDate: r.receiptDate, vendor: c.vendor, leaseNo: c.lease_no, assetNo: c.asset_no, model: c.model, item: c.item, title: c.title, summary: summaryOf(c.title, c.symptom), ...outcomeOf(r.open, csResultOf(r)) });
    }

    const people = [...new Set(raws.flatMap((x) => x.people))].filter((x) => /^[가-힣]{3,4}$/.test(x));
    raws.forEach((x, i) => (tickets[i].detail = detailOf(x, people)));

    const cs: OpsCsInfo = {
      state: to < CS_FROM ? 'none' : !live ? 'stored' : live.ok ? 'live' : 'failed',
      count: { 접수: 0, 진행중: 0, 완료: 0 },
      ledgerOnly: m.ledgerOnly.filter((r) => !r.sheet_gone).length,
    };
    for (const p of m.picked) cs.count[p.hits.length ? csLabelOf(p.hits.find((h) => !h.open) ?? p.hits[0]) : storedOpen(p.row) ? '접수' : '완료'] += 1;
    for (const r of fresh) cs.count[csLabelOf(r)] += 1;
    console.log(
      `[ops-report] tickets period=${period} rows=${rows.length} used=${tickets.length} truncated=${truncated} cs=${cs.state} csRows=${live?.rows.length ?? 0} fresh=${fresh.length} ledgerOnly=${cs.ledgerOnly} ms=${Date.now() - t0}`,
    );
    return { ok: true, tickets, truncated, today, cs };
  } catch (err) {
    const code = err instanceof OpsSourceError ? err.pgCode : 'exception';
    if (code === '42P01' || code === 'PGRST205') return { ok: false, code: 'no_table', error: 'ITAS 표가 아직 없어요 — ITAS SQL 을 먼저 실행해 주세요' };
    console.warn(`[ops-report] tickets 읽기 실패(${code})`);
    return { ok: false, code: 'db_error', error: `ITAS 접수를 못 읽었어요(오류 ${code}) — 잠시 뒤 다시 해 보세요` };
  }
}
