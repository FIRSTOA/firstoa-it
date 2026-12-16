import 'server-only';

/**
 * IT 운영 보고서 — ITAS 접수·처리 읽기(**읽기만 — 쓰기 0**). ITAS 표(it_itas_tickets·it_itas_work)는 가져오기·처리 화면 몫이라 여기서 안 바꿈.
 * - 기간(접수일 receipt_date) 안 접수 중 흡수된 줄(merged_into)은 뺌, 목록 기본 숨김(앱 지움·IT 아님·시트에서 사라짐 + 처리 줄 없음)도 뺌
 *   — ITAS 목록과 같은 판정(rules.isHiddenByDefault·isOpenForIt — 사본 금지).
 * - 연락처·주소·증상 원문·사진은 안 읽음(요약 summary 는 가져올 때 전화 꼴을 가린 값). 처리여부는 jsonb 안 result 한 칸만(->>).
 * - 기간 안 접수 = readOpsTickets · 전체 기간 상호 글자만 = readAllVendors(업체 등록창).
 * - Supabase 한 번 1000줄 → 페이지로(상한 20000줄 → truncated).
 * - 로그 '[ops-report]' code·건수만.
 */
import { kstYmd } from '@/lib/itas/normalize';
import { isHiddenByDefault, isMissingCsSheetKeyError, isOpenForIt, sheetStatusKind } from '@/lib/itas/rules';
import type { ItasStatus } from '@/lib/itas/types';
import { createAdminClient, isSupabaseConfigured, ITAS_TICKETS_TABLE, ITAS_WORK_TABLE } from '@/lib/supabase/server';
import type { OpsTicket } from './aggregate';
import { periodRange } from './period';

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
  sheet_result: string | null;
};

const BASE_COLS =
  'id, app_key, receipt_date, vendor, lease_no, asset_no, model, item, title, summary, cs_done, cs_deleted, cs_not_it, sheet_gone, has_work, cs_result:cs_handling->>result, sheet_result:sheet_handling->>result';

type WorkRow = { ticket_id: string; status: string | null; result: string | null };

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

async function readTicketPages(sb: Supa, from: string, to: string, withCsKey: boolean): Promise<{ rows: TicketRow[]; truncated: boolean }> {
  const cols = withCsKey ? `${BASE_COLS}, cs_sheet_key` : BASE_COLS;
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
      if (withCsKey && isMissingCsSheetKeyError(error)) return readTicketPages(sb, from, to, false);
      check(error);
    }
    const rows = (data ?? []) as unknown as TicketRow[];
    out.push(...rows);
    if (rows.length < 1000) return { rows: out, truncated: false };
  }
  return { rows: out, truncated: true };
}

async function readWork(sb: Supa, ids: string[]): Promise<Map<string, WorkRow>> {
  const out = new Map<string, WorkRow>();
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const part = ids.slice(i, i + ID_CHUNK);
    const { data, error } = await sb.from(ITAS_WORK_TABLE).select('ticket_id, status, result').in('ticket_id', part);
    check(error);
    for (const r of (data ?? []) as unknown as WorkRow[]) out.set(r.ticket_id, r);
  }
  return out;
}

function text(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export type OpsSourceResult =
  | { ok: true; tickets: OpsTicket[]; truncated: boolean; today: string }
  | { ok: false; code: 'no_table' | 'db_error'; error: string };

const VENDORS_MAX = 60_000;
export type OpsVendorsResult =
  | { ok: true; tickets: OpsTicket[]; truncated: boolean }
  | { ok: false; code: 'no_table' | 'db_error'; error: string };

/**
 * 전체 기간 접수의 상호만(업체 등록창 — 어떤 업체가 몇 건). 세는 기준은 readOpsTickets 와 같음(흡수된 줄·기본 숨김 뺌).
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

/** 기간 안 ITAS 접수(보고서에 셀 것만) — 결과(진행·완료·취소)는 지금 기준 */
export async function readOpsTickets(period: string): Promise<OpsSourceResult> {
  if (!isSupabaseConfigured()) return { ok: false, code: 'db_error', error: 'Supabase 설정이 필요해요' };
  const t0 = Date.now();
  try {
    const sb = createAdminClient();
    const { from, to } = periodRange(period);
    const { rows, truncated } = await readTicketPages(sb, from, to, true);
    const work = await readWork(
      sb,
      rows.filter((r) => r.has_work).map((r) => r.id),
    );
    const tickets: OpsTicket[] = [];
    for (const r of rows) {
      const w = work.get(r.id);
      const brief = w ? { status: statusOf(w.status) } : null;
      if (isHiddenByDefault({ flag: flagOf(r) }, brief)) continue;
      const open = isOpenForIt({ csDone: r.cs_done === true }, brief);
      let result = '';
      let kind: OpsTicket['resultKind'] = 'none';
      let outcome: OpsTicket['outcome'] = 'open';
      if (!open) {
        result = (text(w?.result).trim() || text(r.cs_result).trim() || text(r.sheet_result).trim()).replace(/\s+/g, ' ');
        kind = sheetStatusKind(result);
        // 우리 처리 상태가 '이관'인데 글자가 없으면 이관으로 셈
        if (kind === 'none' && w && statusOf(w.status) === '이관') kind = 'transfer';
        outcome = kind === 'cancel' ? 'cancel' : 'done';
      }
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
        outcome,
        result,
        resultKind: kind,
      });
    }
    console.log(`[ops-report] tickets period=${period} rows=${rows.length} used=${tickets.length} truncated=${truncated} ms=${Date.now() - t0}`);
    return { ok: true, tickets, truncated, today: kstYmd(Date.now()) };
  } catch (err) {
    const code = err instanceof OpsSourceError ? err.pgCode : 'exception';
    if (code === '42P01' || code === 'PGRST205') return { ok: false, code: 'no_table', error: 'ITAS 표가 아직 없어요 — ITAS SQL 을 먼저 실행해 주세요' };
    console.warn(`[ops-report] tickets 읽기 실패(${code})`);
    return { ok: false, code: 'db_error', error: `ITAS 접수를 못 읽었어요(오류 ${code}) — 잠시 뒤 다시 해 보세요` };
  }
}
