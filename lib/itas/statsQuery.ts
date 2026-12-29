import 'server-only';
import { createAdminClient, isSupabaseConfigured, ITAS_TICKETS_TABLE, ITAS_WORK_TABLE } from '@/lib/supabase/server';
import { kstYmd } from './normalize';
import { isMissingCsSheetKeyError } from './rules';
import {
  buildFlowRows,
  buildItasStats,
  buildStatBlock,
  isTopGrade,
  isYmd,
  statsReadRange,
  type FlowRow,
  type FlowUnit,
  type ItasStatSource,
  type ItasStatsView,
  type StatBlock,
} from './stats';
import type { ItasStatus } from './types';

/*
 * ITAS 통계 읽기 한 곳 — 읽기만. 설계 docs/tasks/2026-12-23-itas-stats.md §7(D2·D3·D4).
 *  - 우리 Supabase 두 표(it_itas_tickets·it_itas_work)만. **창구(R1)·구글시트·네이버·카톡·works·영업웹 호출 0**(D3)
 *  - 쓰기 0 · revalidatePath 0 · 폴링 0(화면이 열 때 1번 + 🔄, §7-4)
 *  - select 는 §7-2 칸만(`select('*')` 금지) — 주소·연락처·접수자 성함(receiver_name)·증상·메모·처리내용·사진은 **안 읽음**
 *    (cs_handling 은 통째로 안 읽고 **키 네 개만** ->> 로)
 *  - 2026-12-29 더한 칸(설계 2026-12-29-itas-stats-redesign.md §5 2차): received_at(오전/오후) · cs_handling 의 handler·start·end(원격 담당자·소요시간)
 *    · work 의 start_hm·end_hm·updated_at(소요시간·"처리한 날" 어림). **전부 짧은 값**(시각 글자 5자 · ISO 32자 · 이름 50자까지 자름)이라
 *    줄당 약 150~180바이트(대부분 빈 값이면 ~110) 늘어남 = 12개월 2,200줄 기준 0.3~0.4MB. 이 값들은 **서버에서 집계로 접혀** 브라우저로는 안 감
 *  - 업체명(vendor)은 **주요 업체(S·SS·V·VV) 줄에만** 담고 나머지는 '' 로 버림(D10·§7-3)
 *  - 1000줄 페이지로 끝까지 + 5,000줄 상한 → 넘으면 숫자를 아예 안 보여 줌('too_many', R6)
 *  - 로그는 [itas-stats] + code·건수·ms 만(값 금지, Supabase 오류는 code 만 — details 에 줄 값이 통째로 들어감)
 */

type Supa = ReturnType<typeof createAdminClient>;
type DbError = { code?: string | null; message?: string | null; details?: string | null; hint?: string | null } | null | undefined;

/** 한 번에 읽는 상한(§7-3 — 실측 월 180건이라 12개월 약 2,200줄) */
const ROW_MAX = 5000;
const ID_CHUNK = 150;
const PAGE = 1000;
/** 직접 고른 기간의 최대 길이(날) */
const CUSTOM_RANGE_MAX_DAYS = 400;

export type ItasStatsFail = { ok: false; code: 'no_table' | 'db_error' | 'too_many' | 'bad_range'; error: string };
export type ItasStatsResult = { ok: true; view: ItasStatsView } | ItasStatsFail;
export type ItasFlowResult = { ok: true; from: string; to: string; unit: FlowUnit; block: StatBlock; rows: FlowRow[] } | ItasStatsFail;

class StatsDbError extends Error {
  constructor(readonly pgCode: string) {
    super('itas-stats-db');
  }
}
function check(error: DbError): void {
  if (error) throw new StatsDbError(String(error.code ?? '?').slice(0, 12));
}
function isMissingTableCode(code: string): boolean {
  return code === '42P01' || code === 'PGRST205';
}
function failOf(err: unknown, ms: number): ItasStatsFail {
  const code = err instanceof StatsDbError ? err.pgCode : 'exception';
  if (isMissingTableCode(code)) {
    console.warn(`[itas-stats] no_table code=${code} ms=${ms}`);
    return { ok: false, code: 'no_table', error: 'ITAS 표가 아직 없어요 — SQL 을 먼저 실행해 주세요' };
  }
  console.warn(`[itas-stats] db_error code=${code} ms=${ms}`);
  return { ok: false, code: 'db_error', error: `통계를 못 읽었어요(오류 ${code}) — 잠시 뒤 다시 해 보세요` };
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
  for (let from = 0; from < cap; from += PAGE) {
    const { data, error } = await page(from, Math.min(from + PAGE - 1, cap - 1));
    check(error);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return { rows: out, truncated: false };
  }
  return { rows: out, truncated: true };
}

// ───────── 읽을 칸(§7-2 — 이 목록 밖 칸을 더하지 말 것) ─────────

type TicketDbRow = {
  id: string;
  receipt_date: string | null;
  received_at: string | null;
  cs_type: string | null;
  hanjo: string | null;
  app_key: string | null;
  cs_sheet_key: string | null;
  sheet_key: string | null;
  route: string | null;
  grade: string | null;
  vendor: string | null;
  cs_author: string | null;
  cs_done: boolean | null;
  cs_deleted: boolean | null;
  cs_not_it: boolean | null;
  sheet_gone: boolean | null;
  has_work: boolean | null;
  extra: string | number | null;
  rhandler: string | null;
  rstart: string | null;
  rend: string | null;
};
/*
 * 주소·연락처·증상·메모·처리내용·사진·sheet_handling 은 **없음**(D13).
 * ★ cs_handling 은 **통째로 읽지 말 것** — `->>키` 로 필요한 키만(extraCount·handler·start·end 넷).
 *   그 jsonb 에는 처리내용(handled)이 들어 있어 통째로 읽으면 고객 글이 서버로 따라옵니다.
 */
const TICKET_COLS =
  'id, receipt_date, received_at, cs_type, hanjo, app_key, sheet_key, route, grade, vendor, cs_author, cs_done, cs_deleted, cs_not_it, sheet_gone, has_work, extra:cs_handling->>extraCount, rhandler:cs_handling->>handler, rstart:cs_handling->>start, rend:cs_handling->>end';

type WorkDbRow = {
  ticket_id: string;
  status: string | null;
  handler: string | null;
  result: string | null;
  updated_by: string | null;
  start_hm: string | null;
  end_hm: string | null;
  updated_at: string | null;
};
/** result 는 설계 §7-2 목록 그대로 읽되 세기에는 안 씀(끝남은 status + humanSaved — isOpenForIt) */
const WORK_COLS = 'ticket_id, status, handler, result, updated_by, start_hm, end_hm, updated_at';

const STATUSES: readonly ItasStatus[] = ['대기', '처리중', '보류', '이관', '완료'];
function statusOf(v: unknown): ItasStatus {
  return STATUSES.includes(v as ItasStatus) ? (v as ItasStatus) : '대기';
}
function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

/** 블록 A2 칸(cs_sheet_key)이 있나 — 한 줄만 물어봄(목록 listQuery 와 같은 방식). 칸 없음만 false, 그 밖 오류는 던짐 */
async function hasCsSheetKeyColumn(sb: Supa): Promise<boolean> {
  const { error } = await sb.from(ITAS_TICKETS_TABLE).select('cs_sheet_key').limit(1);
  if (!error) return true;
  if (isMissingCsSheetKeyError(error)) return false;
  check(error);
  return false;
}

/**
 * 기간 안 접수 + 그 접수의 처리 줄 → 통계 줄.
 * ★ vendor 는 isTopGrade 인 줄에만 담고 나머지는 '' (§7-3 — 브라우저로 가는 양도, 뜻도 분명해짐).
 */
async function readRows(sb: Supa, from: string, to: string): Promise<{ rows: ItasStatSource[]; truncated: boolean }> {
  const withCsKey = await hasCsSheetKeyColumn(sb);
  const cols = withCsKey ? `${TICKET_COLS}, cs_sheet_key` : TICKET_COLS;
  const { rows: tickets, truncated } = await readAllPages<TicketDbRow>(
    (a, b) =>
      sb
        .from(ITAS_TICKETS_TABLE)
        .select(cols)
        .is('merged_into', null)
        .gte('receipt_date', from)
        .lte('receipt_date', to)
        .order('receipt_date', { ascending: false })
        .order('id')
        .range(a, b) as unknown as PromiseLike<{ data: TicketDbRow[] | null; error: DbError }>,
    ROW_MAX,
  );
  if (truncated) return { rows: [], truncated: true };

  const work = new Map<string, WorkDbRow>();
  const ids = tickets.filter((t) => t.has_work === true).map((t) => t.id);
  for (const part of chunks(ids, ID_CHUNK)) {
    const { data, error } = await sb.from(ITAS_WORK_TABLE).select(WORK_COLS).in('ticket_id', part);
    check(error);
    for (const r of (data ?? []) as unknown as WorkDbRow[]) work.set(r.ticket_id, r);
  }

  const rows: ItasStatSource[] = tickets.map((t) => {
    const w = work.get(t.id);
    const grade = text(t.grade, 20);
    return {
      id: t.id,
      receiptDate: text(t.receipt_date, 10),
      // 접수 시각 ISO(오전/오후 가름에만 — halfDayOf). 창구가 시각을 안 주면 한국 00:00 으로 채워져 옴(= '시각 모름')
      receivedAt: text(t.received_at, 40),
      csType: text(t.cs_type, 50),
      hanjo: text(t.hanjo, 50),
      hasAppKey: !!t.app_key,
      hasCsSheetKey: !!t.cs_sheet_key,
      hasSheetKey: !!t.sheet_key,
      route: text(t.route, 30),
      grade,
      // 주요 업체 줄만 업체명을 담음 — 나머지는 버림(D10)
      vendor: isTopGrade(grade) ? text(t.vendor, 60) : '',
      csAuthor: text(t.cs_author, 20),
      csDone: t.cs_done === true,
      csDeleted: t.cs_deleted === true,
      csNotIt: t.cs_not_it === true,
      sheetGone: t.sheet_gone === true,
      extraCount: typeof t.extra === 'number' ? String(t.extra).slice(0, 20) : text(t.extra, 20),
      // 원격 담당자·원격팀이 적은 시각(cs_handling 의 키 셋) — 이름은 50자, 시각 글자는 10자까지만
      remoteHandler: text(t.rhandler, 50),
      remoteStart: text(t.rstart, 10),
      remoteEnd: text(t.rend, 10),
      work: w
        ? {
            status: statusOf(w.status),
            handler: text(w.handler, 20),
            humanSaved: text(w.updated_by, 20).trim() !== '',
            startHm: text(w.start_hm, 10),
            endHm: text(w.end_hm, 10),
            // 완료 시각이 아님 — "처리한 날" 어림에만 씀(R5)
            updatedAt: text(w.updated_at, 40),
          }
        : null,
    };
  });
  return { rows, truncated: false };
}

const TOO_MANY: ItasStatsFail = {
  ok: false,
  code: 'too_many',
  error: `접수가 너무 많아요(${ROW_MAX.toLocaleString('ko-KR')}줄 넘음) — 기간을 줄여서 봐 주세요`,
};

/** 통계 화면이 열 때 1번 + 🔄 — 최근 12개월을 한 번 읽어 오늘·이번 주·이번 달을 그 안에서 셈(§7-3) */
export async function readItasStats(): Promise<ItasStatsResult> {
  if (!isSupabaseConfigured()) return { ok: false, code: 'db_error', error: 'Supabase 설정이 필요해요' };
  const t0 = Date.now();
  const today = kstYmd(t0);
  const { from, to } = statsReadRange(today);
  try {
    const sb = createAdminClient();
    const { rows, truncated } = await readRows(sb, from, to);
    if (truncated) {
      console.warn(`[itas-stats] too_many rows=${ROW_MAX} ms=${Date.now() - t0}`);
      return TOO_MANY;
    }
    const view = buildItasStats(rows, { today });
    console.info(`[itas-stats] ok rows=${rows.length} ms=${Date.now() - t0}`);
    return { ok: true, view };
  } catch (err) {
    return failOf(err, Date.now() - t0);
  }
}

/** 접은 '기간을 직접 골라 보기'(§5-3) — 펼치고 기간을 바꿀 때만 1번. 같은 읽기·같은 순수 함수 */
export async function readItasFlow(from: string, to: string, unit: FlowUnit): Promise<ItasFlowResult> {
  if (!isSupabaseConfigured()) return { ok: false, code: 'db_error', error: 'Supabase 설정이 필요해요' };
  if (!isYmd(from) || !isYmd(to) || from > to) return { ok: false, code: 'bad_range', error: '기간을 올바르게 골라 주세요' };
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
  if (days > CUSTOM_RANGE_MAX_DAYS) return { ok: false, code: 'bad_range', error: `기간은 ${CUSTOM_RANGE_MAX_DAYS}일까지 고를 수 있어요` };
  const t0 = Date.now();
  try {
    const sb = createAdminClient();
    const { rows, truncated } = await readRows(sb, from, to);
    if (truncated) {
      console.warn(`[itas-stats] flow too_many rows=${ROW_MAX} ms=${Date.now() - t0}`);
      return TOO_MANY;
    }
    const block = buildStatBlock(rows, { label: '고른 기간', from, to });
    console.info(`[itas-stats] flow ok rows=${rows.length} unit=${unit} ms=${Date.now() - t0}`);
    return { ok: true, from, to, unit, block, rows: buildFlowRows(rows, from, to, unit) };
  } catch (err) {
    return failOf(err, Date.now() - t0);
  }
}
