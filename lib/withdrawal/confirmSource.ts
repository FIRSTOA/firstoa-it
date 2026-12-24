import 'server-only';

/**
 * 반출 보고 — 영업 철수·교체 확인서 읽기(설계 docs/tasks/2026-12-01-withdrawal-pull-confirm.md P1·P2·P4·P7·P16·P20·§6-1).
 * **읽기만 한다** — it_sales_* 표(①③⑤)·반출 표 어디에도 쓰는 코드 없음. 영업 서버·영업 Supabase 를 부르지 않음(우리 DB ① 만).
 * - ① select 는 필요한 칸만(confirmLines.ts RETURN_CONFIRM_HEAD_SELECT → 필요한 확인서만 RETURN_CONFIRM_DOC_SELECT) —
 *   연락처·주소·payload 통째는 안 읽음. 조직 Supabase 전송량이 한도 근처라 반복 읽기·폴링 없음(부를 때 한 번).
 * - 오류는 code 만 로그·Error 문구에(행 값·details 없음). 못 읽음은 throw — 부르는 쪽이 state 'error'(none 아님, P20).
 */
import { rentalItemToCategory } from '@/lib/rentals/spec';
import {
  createAdminClient,
  SALES_CONFIRMS_TABLE,
  SALES_CONFIRM_WORK_TABLE,
  SALES_IMPORT_STATE_TABLE,
  WITHDRAWAL_REPORTS_TABLE,
} from '@/lib/supabase/server';
import { WITHDRAWAL_CONFIRM_LIST_MAX, WITHDRAWAL_CONFIRM_TYPES } from './config';
import {
  itLines,
  confirmPickable,
  needsDocLines,
  parseReturnConfirmRow,
  readStoredMissing,
  RETURN_CONFIRM_DOC_SELECT,
  RETURN_CONFIRM_HEAD_SELECT,
  RETURN_CONFIRM_LINES_SELECT,
  RETURN_CONFIRM_SWAP_LINES_SELECT,
  seqTokens,
  withRawDefaults,
  type ReturnConfirmRawRow,
} from './confirmLines';
import { confirmFreshness, findInConfirm, isConfirmId, sortReturnConfirms, type ConfirmFindQuery } from './confirmMatch';
import { isConfirmLineCategory } from './matchRules';
import { pendingConfirmIds, type ProgressReport } from './returnProgress';
import { serialKey, serialLikePatterns } from './serialKey';
import { isMissingConfirmColumns, isMissingVoidColumns, isMissingWithdrawalTable } from './store';
import type { ConfirmEarlierLine, ConfirmImportFreshness, MissingUnit, ReturnConfirmView, WithdrawalCategory } from './types';

const PAGE = 1000;
/** id in(…) 한 번에 */
const CHUNK = 100;
/** 영업 가져오기 상태 줄(⑤) — 상태 띠·홈이 읽는 곳은 늘 'main'(CLAUDE.md 영업 확인서 절) */
const IMPORT_STATE_ID = 'main';

type PgErr = { code?: string; message?: string } | null | undefined;

/** 읽기 오류 → code 만 로그 + code 만 담은 Error */
function readError(what: string, err: PgErr): Error & { code?: string } {
  const code = err?.code ?? 'unknown';
  console.warn(`[withdrawal] ${what}`, code);
  return Object.assign(new Error(`${what}(${code})`), { code });
}

function chunks<T>(list: readonly T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

/** 품목 판정(서버) — 데스크탑·노트북·모니터가 아니면 '' (P3 — W3 와 같은 함수) */
export function confirmCategoryOf(item: string, model: string): WithdrawalCategory | '' {
  const c = rentalItemToCategory(item, model);
  return isConfirmLineCategory(c) ? c : '';
}

/**
 * 읽은 양(로그·보고용 — 값 없음). bytes = 받은 JSON 의 UTF-8 바이트(대략 — 압축 전 기준).
 * prefilter(find 만): used = 서버 쪽 1차 거르기로 맞을 만한 확인서만 읽음 / fallback = 거르기 요청이 실패해 기간 전체를 읽음 / none = 기간 전체
 */
export type ConfirmReadStats = { rows: number; docRows: number; bytes: number; prefilter?: 'used' | 'fallback' | 'none' };

const newStats = (): ConfirmReadStats => ({ rows: 0, docRows: 0, bytes: 0 });
const sizeOf = (v: unknown) => Buffer.byteLength(JSON.stringify(v ?? null), 'utf8');

/**
 * ① 원문 조각 1차(머리 + items + replace_info.before — doc 빼고).
 * where = 기간(철수·교체만, delivery_date 범위 — or 를 주면 PostgREST or=(…) 로 더 거름, 1000줄 넘으면 페이지로 끝까지)
 *       또는 id 목록(종류 거르기 없음 — 파싱이 거름).
 */
async function readHeadRows(
  where: { from: string; to: string; or?: string } | { ids: readonly string[] },
  stats: ConfirmReadStats,
): Promise<ReturnConfirmRawRow[]> {
  const supabase = createAdminClient();
  const rows: ReturnConfirmRawRow[] = [];
  if ('ids' in where) {
    for (const part of chunks(where.ids, CHUNK)) {
      const { data, error } = await supabase.from(SALES_CONFIRMS_TABLE).select(RETURN_CONFIRM_HEAD_SELECT).in('id', part);
      if (error) throw readError('영업 확인서 읽기 실패', error);
      stats.bytes += sizeOf(data);
      rows.push(...((data ?? []) as unknown as ReturnConfirmRawRow[]));
    }
    return rows;
  }
  for (let from = 0; ; from += PAGE) {
    let q = supabase
      .from(SALES_CONFIRMS_TABLE)
      .select(RETURN_CONFIRM_HEAD_SELECT)
      .in('type', [...WITHDRAWAL_CONFIRM_TYPES])
      .gte('delivery_date', where.from)
      .lte('delivery_date', where.to);
    if (where.or) q = q.or(where.or);
    const { data, error } = await q
      .order('delivery_date', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw readError('영업 확인서 읽기 실패', error);
    stats.bytes += sizeOf(data);
    const page = (data ?? []) as unknown as ReturnConfirmRawRow[];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

/**
 * ① 원문 조각 읽기 — 1차 머리(readHeadRows) → needsDocLines 인 확인서만 2차 doc(units·before). 두 결과를 합쳐 돌려줌.
 */
async function readRawRows(
  where: { from: string; to: string; or?: string } | { ids: readonly string[] },
  stats: ConfirmReadStats,
): Promise<ReturnConfirmRawRow[]> {
  return withDocLines(await readHeadRows(where, stats), stats);
}

/** 2차 — 맨 위 items 에 번호 칸이 없는 철수·replace_info.before 가 빈 교체만 doc 을 id 로 더 읽어 합침(전송량 — confirmLines.ts 주석) */
async function withDocLines(rows: ReturnConfirmRawRow[], stats: ConfirmReadStats): Promise<ReturnConfirmRawRow[]> {
  const supabase = createAdminClient();
  stats.rows += rows.length;
  const needDoc = rows.filter(needsDocLines).map((r) => r.id);
  if (needDoc.length) {
    const byId = new Map(rows.map((r) => [r.id, r] as const));
    for (const part of chunks(needDoc, CHUNK)) {
      const { data, error } = await supabase.from(SALES_CONFIRMS_TABLE).select(RETURN_CONFIRM_DOC_SELECT).in('id', part);
      if (error) throw readError('영업 확인서(기기 표) 읽기 실패', error);
      stats.bytes += sizeOf(data);
      for (const d of (data ?? []) as unknown as { id: string; d_units: unknown; d_before: unknown }[]) {
        const r = byId.get(d.id);
        if (!r) continue;
        r.d_units = d.d_units;
        r.d_before = d.d_before;
        stats.docRows += 1;
      }
    }
  }
  return rows;
}

/**
 * ③ 처리여부(IT) — 화면에 '취소' 흐리게 보이는 데만 씀(P2). 못 읽으면 빈 맵(workStatus '' — 타입 주석대로 "못 읽었거나 줄 없음")
 * + code 로그. 확인서 고르기·보내기 판단에는 안 씀.
 */
async function readWorkStatus(ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const supabase = createAdminClient();
  for (const part of chunks(ids, CHUNK)) {
    const { data, error } = await supabase.from(SALES_CONFIRM_WORK_TABLE).select('confirm_id,status').in('confirm_id', part);
    if (error) {
      console.warn('[withdrawal] 확인서 처리여부 읽기 실패(흐림 표시만 빠짐)', error.code ?? 'unknown');
      return out;
    }
    for (const r of (data ?? []) as { confirm_id: string; status: string | null }[]) out.set(r.confirm_id, String(r.status ?? ''));
  }
  return out;
}

function parseRows(rows: readonly ReturnConfirmRawRow[]): ReturnConfirmView[] {
  return rows.map((r) => parseReturnConfirmRow(r, confirmCategoryOf)).filter((c): c is ReturnConfirmView => c !== null);
}

async function withStatus(list: ReturnConfirmView[]): Promise<ReturnConfirmView[]> {
  const st = await readWorkStatus(list.map((c) => c.id));
  return list.map((c) => ({ ...c, workStatus: st.get(c.id) ?? '' }));
}

function capList(list: ReturnConfirmView[]): { confirms: ReturnConfirmView[]; omitted: number } {
  return { confirms: list.slice(0, WITHDRAWAL_CONFIRM_LIST_MAX), omitted: Math.max(0, list.length - WITHDRAWAL_CONFIRM_LIST_MAX) };
}

/**
 * 고르기(mode 'day') — 기간 안 철수·교체 확인서 중 영업에서 안 지웠고 IT 줄이 있는 것(P2·P3). 정렬 = 오늘에 가까운 날 → 늦게 저장.
 * 못 읽으면 throw.
 */
export async function listReturnConfirms(
  range: { from: string; to: string },
  today: string,
): Promise<{ confirms: ReturnConfirmView[]; omitted: number; stats: ConfirmReadStats }> {
  const stats = newStats();
  const list = parseRows(await readRawRows(range, stats)).filter((c) => !c.salesDeleted && confirmPickable(c));
  const capped = capList(sortReturnConfirms(list, today));
  return { ...capped, confirms: await withStatus(capped.confirms), stats };
}

/**
 * (2026-12-18 mode 'unreported' 재료) 기간 안 철수·교체 확인서 중 영업에서 안 지웠고 고를 수 있는 것 — 자르기·정렬·처리여부 없음(부르는 쪽 confirmTodo.ts 가 함).
 * 기간이 10일이라 한 번에 읽음(머리 + 필요한 것만 doc 2차). 못 읽으면 throw(code 만).
 */
export async function listReturnConfirmsInRange(
  range: { from: string; to: string },
): Promise<{ confirms: ReturnConfirmView[]; stats: ConfirmReadStats }> {
  const stats = newStats();
  const confirms = parseRows(await readRawRows(range, stats)).filter((c) => !c.salesDeleted && confirmPickable(c));
  return { confirms, stats };
}

/** ③ 처리여부(취소 흐리게·거르기용)를 붙임 — confirmTodo.ts 가 부름 */
export const attachWorkStatus = withStatus;

/** 원문 글(JSON 글자) 안에서 번호를 찾을 경로 — 철수 items·doc.units, 교체 전 replace_info.before·doc.before */
const LINE_TEXT_PATHS = ['payload->>items', 'payload->doc->>units', 'replace_info->>before', 'payload->doc->>before'];
/** 순번은 확인서 머리에도 */
const SEQ_TEXT_PATHS = ['payload->>leaseNo', 'payload->doc->>leaseNo', 'payload->>items', 'payload->doc->>units'];

/**
 * 찾기 질문 → 서버 쪽 1차 거르기(PostgREST or=(…), ilike — `*` = 아무 글자). 결과는 **맞을 수 있는 것의 상위 집합**이고
 * 정확한 판정은 읽은 뒤 findInConfirm 이 함(자산번호 대소문자·S/N 표기 차이·순번 앞 0·상호 띄어쓰기 → 느슨한 패턴).
 * 질문 칸마다 or 하나(칸끼리는 합집합 — 따로 읽어 id 로 합침). 거를 수 없는 칸이 하나라도 있으면 null(= 기간 전체를 읽음).
 * 값은 영문·숫자·한글만 남겨 넣음(쉼표·괄호·따옴표·별표가 PostgREST 문법을 깨지 않게).
 */
function findPrefilters(q: Partial<ConfirmFindQuery>): string[] | null {
  const out: string[] = [];
  const ors = (paths: readonly string[], pattern: string) => paths.map((p) => `${p}.ilike.${pattern}`).join(',');
  if (q.assetId) {
    const v = q.assetId.replace(/[^A-Za-z0-9]/g, '*');
    if (!/[A-Za-z0-9]/.test(v)) return null;
    out.push(ors(LINE_TEXT_PATHS, `*${v}*`));
  }
  if (q.serial) {
    const key = serialKey(q.serial);
    const pats = key ? serialLikePatterns(key) : null;
    if (!pats) return null;
    out.push(ors(LINE_TEXT_PATHS, pats.loose.replace(/%/g, '*')));
  }
  if (q.seq) {
    const toks = seqTokens(q.seq).map((t) => t.replace(/^0+(?=\d)/, ''));
    if (!toks.length) return null;
    out.push(toks.map((t) => ors(SEQ_TEXT_PATHS, `*${t}*`)).join(','));
  }
  if (q.text) {
    const chars = [...q.text.normalize('NFKC')].filter((ch) => /[\p{L}\p{N}]/u.test(ch));
    if (!chars.length) return null;
    const pat = `*${chars.join('*')}*`;
    out.push(`company.ilike.${pat},doc_no.ilike.${pat}`);
  }
  return out.length ? out : null;
}

/**
 * 찾기(mode 'find') — 기간 안 철수·교체 확인서 중 질문에 맞는 것(findInConfirm — 자산번호·S/N·순번·상호/번호 글, OR).
 * 영업에서 지운 확인서도 돌려줌(화면이 흐리게, P2). IT 줄 0인 확인서는 안 잡힘(P3). 못 읽으면 throw.
 * 전송량: 서버 쪽 1차 거르기(findPrefilters)로 맞을 만한 확인서만 읽음. 거르기 요청이 실패하면(PostgREST 가 json 경로 or 를 못 받는 등)
 * code 로그 후 기간(90일) 전체를 읽어 같은 결과(stats.prefilter 'fallback'). 부를 때 한 번 — 화면은 입력이 멈춘 뒤에만.
 */
export async function findReturnConfirms(
  query: Partial<ConfirmFindQuery>,
  range: { from: string; to: string },
  today: string,
): Promise<{ confirms: ReturnConfirmView[]; omitted: number; stats: ConfirmReadStats }> {
  const stats = newStats();
  let rows: ReturnConfirmRawRow[] | null = null;
  const filters = findPrefilters(query);
  if (filters) {
    try {
      const parts = await Promise.all(filters.map((or) => readHeadRows({ ...range, or }, stats)));
      const byId = new Map<string, ReturnConfirmRawRow>();
      for (const r of parts.flat()) if (!byId.has(r.id)) byId.set(r.id, r);
      rows = await withDocLines([...byId.values()], stats);
      stats.prefilter = 'used';
    } catch (err) {
      console.warn('[withdrawal] 확인서 찾기 — 1차 거르기 실패, 기간 전체로', (err as { code?: string } | null)?.code ?? 'unknown');
      rows = null;
      stats.prefilter = 'fallback';
    }
  }
  if (!rows) {
    stats.prefilter ??= 'none';
    rows = await readRawRows(range, stats);
  }
  const found: ReturnConfirmView[] = [];
  for (const c of parseRows(rows)) {
    if (!confirmPickable(c)) continue;
    const hit = findInConfirm(c, query);
    if (!hit) continue;
    found.push({ ...c, ...(hit.hits.length ? { hits: hit.hits } : {}), ...(hit.headMatch ? { headMatch: hit.headMatch } : {}) });
  }
  const capped = capList(sortReturnConfirms(found, today));
  return { ...capped, confirms: await withStatus(capped.confirms), stats };
}

/**
 * id 로 읽기(mode 'ids'·보내기 다시 확인 P19) — 기간 제한 없음. 지운 확인서·IT 줄 0인 확인서도 그대로 돌려줌(부르는 쪽이 판단).
 * missingIds = 없거나 철수·교체가 아닌 id. 못 읽으면 throw.
 */
export async function readReturnConfirmsByIds(
  ids: readonly string[],
): Promise<{ confirms: ReturnConfirmView[]; missingIds: string[]; stats: ConfirmReadStats }> {
  const stats = newStats();
  const want = [...new Set(ids)].filter(isConfirmId);
  if (!want.length) return { confirms: [], missingIds: [...new Set(ids)], stats };
  const parsed = parseRows(await readRawRows({ ids: want }, stats));
  const byId = new Map(parsed.map((c) => [c.id, c] as const));
  const confirms = await withStatus(want.map((id) => byId.get(id)).filter((c): c is ReturnConfirmView => Boolean(c)));
  const missingIds = [...new Set(ids)].filter((id) => !byId.has(id));
  return { confirms, missingIds, stats };
}

/**
 * (2026-12-03 사용자 "반출로 아직 안 들어온 거는 계속 남겨 줘야 미회수인지 아닌지 알지") mode 'open' — 아직 다 안 들어온 확인서 **후보**.
 * ① 반출 보고(시험 아님·취소 아님·확인서 있음)에서 **confirm_ids·missing_units 두 칸만**(units jsonb 는 안 읽음 — 전송량) 저장된 순서로 끝까지
 *   → pendingConfirmIds(returnProgress.ts — 확인서마다 가장 늦은 보고에 안 들어옴 줄이 있으면 후보)
 * ② 후보 확인서를 id 로 읽음(readReturnConfirmsByIds — 기간 제한 없음, 영업에서 지운 것도 그대로 → 화면이 흐리게). IT 줄 0인 확인서는 뺌.
 * 정확한 "아직 안 들어옴" 판정(units 로 computeReturnProgress)은 부르는 쪽(route)이 earlierReportsByConfirm 결과로 함 — 같은 요청, 추가 읽기 없음.
 * 블록 D 전(voided_at 없음 — 취소된 보고도 없음)이면 취소 거르기 없이 다시, 블록 C 전·표 없음이면 columnsMissing. 그 밖 실패는 throw(code 만).
 * 부를 때 한 번(새 보고 고르기 단계를 열 때) — 폴링 없음. 후보는 앞 WITHDRAWAL_CONFIRM_LIST_MAX 장(가장 최근 보고 먼저), 나머지는 omitted.
 */
export async function listPendingReturnConfirms(): Promise<{
  confirms: ReturnConfirmView[];
  omitted: number;
  stats: ConfirmReadStats;
  columnsMissing: boolean;
}> {
  const stats = newStats();
  const supabase = createAdminClient();
  const reports: { confirmIds: string[]; missing: MissingUnit[] }[] = [];
  let voidFilter = true;
  for (let from = 0; ; ) {
    let q = supabase.from(WITHDRAWAL_REPORTS_TABLE).select('confirm_ids,missing_units').eq('is_test', false).neq('confirm_ids', '{}');
    if (voidFilter) q = q.is('voided_at', null);
    const { data, error } = await q
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) {
      if (voidFilter && isMissingVoidColumns(error as PgErr)) {
        // 블록 D 전 — 취소 칸이 없으면 취소된 보고도 없음 → 거르기 없이 같은 페이지를 다시(한 번만)
        console.warn('[withdrawal] 미회수 확인서 읽기 — 블록 D 칸 없음, 취소 거르기 없이', error.code ?? 'unknown');
        voidFilter = false;
        continue;
      }
      if (isMissingConfirmColumns(error as PgErr) || isMissingWithdrawalTable(error)) {
        console.warn('[withdrawal] 미회수 확인서 읽기 — 블록 C 칸(또는 표) 없음', error.code ?? 'unknown');
        return { confirms: [], omitted: 0, stats, columnsMissing: true };
      }
      throw readError('반출 보고(미회수) 읽기 실패', error);
    }
    stats.bytes += sizeOf(data);
    const page = (data ?? []) as { confirm_ids: unknown; missing_units: unknown }[];
    for (const r of page) {
      reports.push({
        confirmIds: (Array.isArray(r.confirm_ids) ? r.confirm_ids : []).filter((x): x is string => typeof x === 'string'),
        missing: readStoredMissing(r.missing_units),
      });
    }
    if (page.length < PAGE) break;
    from += PAGE;
  }

  const candidates = pendingConfirmIds(reports).filter(isConfirmId);
  const want = candidates.slice(0, WITHDRAWAL_CONFIRM_LIST_MAX);
  if (!want.length) return { confirms: [], omitted: 0, stats, columnsMissing: false };
  const r = await readReturnConfirmsByIds(want);
  stats.rows += r.stats.rows;
  stats.docRows += r.stats.docRows;
  stats.bytes += r.stats.bytes;
  return {
    confirms: r.confirms.filter((c) => itLines(c).length > 0),
    omitted: Math.max(0, candidates.length - want.length),
    stats,
    columnsMissing: false,
  };
}

/**
 * 이미 저장된 반출 보고에 "들어옴"으로 적힌 확인서 줄(P16·P19) — confirm_ids **&&(ov, 겹침)** 로 찾음
 * (cs(@>)는 id 여럿이면 "전부 가진 보고"만 나옴 — 데이터실 메모. GIN 색인 it_withdrawal_reports_confirm_ids_idx 가 둘 다 씀).
 * 시험 보고도 돌려줌(isTest — 잠그지 않고 흐린 표시만). excludeReportId = 지금 보고(④ 고치기 등)는 빼고.
 * 블록 C 전(칸 없음)·반출 표 없음 → { lines: [], progressReports: [], columnsMissing: true }. 그 밖 실패는 throw(잠금을 못 셈 — 부르는 쪽이 알림·거절).
 * (2026-12-01 확인서 그림 R9·R10 ⓐ) 같은 요청에 confirm_ids·missing_units 칸만 더 읽어 progressReports(**시험 아닌** 보고만 —
 * returnProgress.ts computeReturnProgress 재료, returnProgressSource.ts 와 같은 모양·순서)도 돌려줌. lines 는 예전과 같은 결과.
 */
export async function earlierReportsByConfirm(
  ids: readonly string[],
  opts: { excludeReportId?: string } = {},
): Promise<{ lines: ConfirmEarlierLine[]; progressReports: ProgressReport[]; columnsMissing: boolean }> {
  const want = [...new Set(ids)].filter(isConfirmId);
  if (!want.length) return { lines: [], progressReports: [], columnsMissing: false };
  const wantSet = new Set(want);
  const supabase = createAdminClient();
  const lines: ConfirmEarlierLine[] = [];
  const progressReports: ProgressReport[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(WITHDRAWAL_REPORTS_TABLE)
      .select('id,report_date,is_test,units,confirm_ids,missing_units')
      .overlaps('confirm_ids', want)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) {
      if (isMissingConfirmColumns(error as PgErr) || isMissingWithdrawalTable(error)) {
        console.warn('[withdrawal] 이전 반출 보고 읽기 — 블록 C 칸(또는 표) 없음', error.code ?? 'unknown');
        return { lines: [], progressReports: [], columnsMissing: true };
      }
      throw readError('이전 반출 보고 읽기 실패', error);
    }
    const page = (data ?? []) as {
      id: string;
      report_date: string;
      is_test: boolean;
      units: unknown;
      confirm_ids: unknown;
      missing_units: unknown;
    }[];
    for (const r of page) {
      if (opts.excludeReportId && r.id === opts.excludeReportId) continue;
      const refs: { confirmLine: { confirmId: string; lineKey: string } }[] = [];
      for (const u of Array.isArray(r.units) ? r.units : []) {
        const cl = u && typeof u === 'object' ? (u as { confirmLine?: unknown }).confirmLine : null;
        if (!cl || typeof cl !== 'object') continue;
        const { confirmId, lineKey } = cl as { confirmId?: unknown; lineKey?: unknown };
        if (typeof confirmId !== 'string' || typeof lineKey !== 'string' || !wantSet.has(confirmId)) continue;
        lines.push({ confirmId, lineKey, reportId: r.id, reportDate: String(r.report_date ?? ''), isTest: r.is_test === true });
        refs.push({ confirmLine: { confirmId, lineKey } });
      }
      // 반출 진행 — 시험 보고는 뺌(R4 바뀜 — returnProgressSource 와 같은 기준 is_test=false)
      if (r.is_test === false) {
        progressReports.push({
          id: r.id,
          reportDate: String(r.report_date ?? ''),
          confirmIds: (Array.isArray(r.confirm_ids) ? r.confirm_ids : []).filter((x): x is string => typeof x === 'string' && wantSet.has(x)),
          units: refs,
          missing: readStoredMissing(r.missing_units),
        });
      }
    }
    if (page.length < PAGE) break;
  }
  return { lines, progressReports, columnsMissing: false };
}

/**
 * 영업 확인서 가져오기가 얼마나 최근인지(P20) — ⑤ 'main' 줄의 마지막 성공·오류 코드만 읽음(2칸).
 * 못 읽으면 "언제 받았는지 못 읽었어요"(unknown — 성공으로 보지 않음) + code 로그.
 */
export async function importFreshness(nowMs: number = Date.now()): Promise<ConfirmImportFreshness> {
  const { data, error } = await createAdminClient()
    .from(SALES_IMPORT_STATE_TABLE)
    .select('last_success_at,last_error_code')
    .eq('id', IMPORT_STATE_ID)
    .maybeSingle();
  if (error) {
    console.warn('[withdrawal] 영업 가져오기 상태 읽기 실패', error.code ?? 'unknown');
    return confirmFreshness(null, nowMs);
  }
  const row = data as { last_success_at: string | null; last_error_code: string | null } | null;
  return confirmFreshness({ lastSuccessAt: row?.last_success_at ?? null, lastErrorCode: row?.last_error_code ?? null }, nowMs);
}

// ── (2026-12-10 들어올 예정 — 설계 docs/tasks/2026-12-10-incoming-forecast.md IN1·§5-3) 줄만 읽기 — 기존 함수 결과는 안 바뀜 ──────────────

/** 철수·교체 따로 읽는 칸 — 교체는 p_items(교체 후 품목)를 안 읽음 */
const LINES_SELECT_OF: Record<'철수' | '교체', string> = { 철수: RETURN_CONFIRM_LINES_SELECT, 교체: RETURN_CONFIRM_SWAP_LINES_SELECT };

/**
 * 기간으로 ① 철수·교체 확인서 줄 재료 읽기(IT 재고 상자 들어올 예정). 쓰기 0.
 * 날짜 ≥ from(YYYY-MM-DD) — noDateSeenSince(ISO)를 주면 납품일 없는 건도 처음 받은 때가 그 뒤면 같이.
 * 철수·교체를 따로 읽음(교체는 p_items 안 읽음) → 1000줄 넘으면 페이지로 끝까지 → needsDocLines 인 것만 doc 2차.
 * 돌려주는 줄은 withRawDefaults 로 채운 원문 조각(parseReturnConfirmRow 에 그대로) — 서버 안에서만(p_items 원소 안 rent 등이 있을 수 있음).
 * 못 읽으면 throw(code 만).
 */
export async function readReturnLinesByRange(range: {
  from: string;
  noDateSeenSince?: string;
}): Promise<{ rows: ReturnConfirmRawRow[]; stats: ConfirmReadStats }> {
  const stats = newStats();
  const supabase = createAdminClient();
  const rows: ReturnConfirmRawRow[] = [];
  for (const type of WITHDRAWAL_CONFIRM_TYPES) {
    for (let from = 0; ; from += PAGE) {
      let q = supabase.from(SALES_CONFIRMS_TABLE).select(LINES_SELECT_OF[type]).eq('type', type);
      q = range.noDateSeenSince
        ? q.or(`delivery_date.gte.${range.from},and(delivery_date.is.null,first_seen_at.gte.${range.noDateSeenSince})`)
        : q.gte('delivery_date', range.from);
      const { data, error } = await q.order('id', { ascending: true }).range(from, from + PAGE - 1);
      if (error) throw readError('영업 확인서(회수 기기) 읽기 실패', error);
      stats.bytes += sizeOf(data);
      const page = (data ?? []) as unknown as (Partial<ReturnConfirmRawRow> & { id: string })[];
      rows.push(...page.map(withRawDefaults));
      if (page.length < PAGE) break;
    }
  }
  return { rows: await withDocLines(rows, stats), stats };
}

/**
 * id 로 ① 철수·교체 확인서 줄 재료 읽기(확인서 목록 회수 요약·상세 회수할 기기). 기간 제한 없음, 철수·교체 아닌 id 는 결과에 없음.
 * 같은 칸 규칙(교체는 p_items 안 읽음). 꼴이 맞는 id 만·중복 없이. 못 읽으면 throw(code 만).
 */
export async function readReturnLinesByIds(ids: readonly string[]): Promise<{ rows: ReturnConfirmRawRow[]; stats: ConfirmReadStats }> {
  const stats = newStats();
  const want = [...new Set(ids)].filter(isConfirmId);
  if (!want.length) return { rows: [], stats };
  const supabase = createAdminClient();
  const rows: ReturnConfirmRawRow[] = [];
  for (const part of chunks(want, CHUNK)) {
    for (const type of WITHDRAWAL_CONFIRM_TYPES) {
      const { data, error } = await supabase.from(SALES_CONFIRMS_TABLE).select(LINES_SELECT_OF[type]).eq('type', type).in('id', part);
      if (error) throw readError('영업 확인서(회수 기기) 읽기 실패', error);
      stats.bytes += sizeOf(data);
      rows.push(...((data ?? []) as unknown as (Partial<ReturnConfirmRawRow> & { id: string })[]).map(withRawDefaults));
    }
  }
  return { rows: await withDocLines(rows, stats), stats };
}
