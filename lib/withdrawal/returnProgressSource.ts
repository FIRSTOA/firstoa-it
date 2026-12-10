import 'server-only';

/**
 * 반출 보고 끝 읽기(서버) — 영업 확인서 목록 배지(returnProgress.ts 계산)의 재료. 설계 docs/tasks/2026-12-01-withdrawal-confirm-image.md R10·§7-2.
 * **읽기만 한다** — it_sales_*·반출 표 어디에도 쓰는 코드 없음. 영업 서버를 안 부름.
 * 순서(전송량): ① 반출 보고 먼저(confirm_ids 겹침, **is_test=false 만** — R4 바뀜: 시험 보고는 끝 계산에서 뺌, 걸러내는 곳은 여기 한 곳)
 *   → ② 보고가 있는 확인서만 ① it_sales_confirms 줄 읽기(RETURN_CONFIRM_* select — 연락처·주소·임대료 안 읽음).
 *   보고 없는 확인서는 ① 을 안 읽음. 열 때·🔄 때만 부를 것(1분 자동 새로 고침에 붙이지 말 것 — 호출하는 화면 쪽 규칙).
 * 오류는 code 만 로그·Error 에. 로그엔 읽은 장 수·KB 만(값 없음). 블록 C 칸·반출 표가 없으면 빈 결과(columnsMissing).
 */
import { createAdminClient, SALES_CONFIRMS_TABLE, WITHDRAWAL_REPORTS_TABLE } from '@/lib/supabase/server';
import {
  needsDocLines,
  parseReturnConfirmRow,
  RETURN_CONFIRM_DOC_SELECT,
  RETURN_CONFIRM_HEAD_SELECT,
  readStoredMissing,
  type ReturnConfirmRawRow,
} from './confirmLines';
import { isConfirmId } from './confirmMatch';
import { confirmCategoryOf } from './confirmSource';
import {
  computeReturnProgress,
  latestMissingByConfirm,
  type LatestMissing,
  type ProgressConfirm,
  type ProgressReport,
  type ReturnDone,
} from './returnProgress';
import { isMissingConfirmColumns, isMissingWithdrawalTable } from './store';
import type { ConfirmLineRef, ReturnConfirmView } from './types';

const PAGE = 1000;
/** id 목록을 한 번에 이만큼씩(주소 길이 — 겹침 조건·in 조건 모두) */
const CHUNK = 100;
/** 한 번에 받는 확인서 id 최대 */
export const RETURN_PROGRESS_MAX_IDS = 500;

type PgErr = { code?: string; message?: string } | null | undefined;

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

const sizeOf = (v: unknown) => Buffer.byteLength(JSON.stringify(v ?? null), 'utf8');

function confirmLineRefsOf(units: unknown): { confirmLine?: ConfirmLineRef | null }[] {
  const out: { confirmLine?: ConfirmLineRef | null }[] = [];
  for (const u of Array.isArray(units) ? units : []) {
    const cl = u && typeof u === 'object' ? (u as { confirmLine?: unknown }).confirmLine : null;
    if (!cl || typeof cl !== 'object') continue;
    const { confirmId, lineKey } = cl as { confirmId?: unknown; lineKey?: unknown };
    if (typeof confirmId === 'string' && typeof lineKey === 'string') out.push({ confirmLine: { confirmId, lineKey } });
  }
  return out;
}

export type ReturnProgressResult = {
  progress: Record<string, ReturnDone>;
  /** 블록 C 칸(또는 반출 표)이 아직 없음 — 빈 결과 */
  columnsMissing: boolean;
  /** 읽은 양(로그용 — 값 없음) */
  stats: { reports: number; confirms: number; bytes: number };
};

/**
 * 확인서 id 들의 반출 진행. 반출 보고(시험 아님)가 있는 확인서만 결과에 들어감. 못 읽으면 throw(code 만).
 * ids 는 꼴이 맞는 것만·중복 없이·앞 RETURN_PROGRESS_MAX_IDS 개.
 */
export async function returnProgressForConfirms(ids: readonly string[]): Promise<ReturnProgressResult> {
  const want = [...new Set(ids)].filter(isConfirmId).slice(0, RETURN_PROGRESS_MAX_IDS);
  const stats = { reports: 0, confirms: 0, bytes: 0 };
  if (!want.length) return { progress: {}, columnsMissing: false, stats };
  const wantSet = new Set(want);
  const supabase = createAdminClient();

  // ① 반출 보고 먼저 — 시험 보고는 뺌(is_test=false)
  const reports = new Map<string, ProgressReport & { order: number }>();
  let order = 0;
  for (const part of chunks(want, CHUNK)) {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from(WITHDRAWAL_REPORTS_TABLE)
        .select('id,report_date,confirm_ids,units,missing_units')
        .overlaps('confirm_ids', part)
        .eq('is_test', false)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) {
        if (isMissingConfirmColumns(error as PgErr) || isMissingWithdrawalTable(error)) {
          console.warn('[withdrawal] 반출 끝 계산 — 블록 C 칸(또는 표) 없음', error.code ?? 'unknown');
          return { progress: {}, columnsMissing: true, stats };
        }
        throw readError('반출 보고 읽기 실패', error);
      }
      stats.bytes += sizeOf(data);
      const page = (data ?? []) as { id: string; report_date: string | null; confirm_ids: unknown; units: unknown; missing_units: unknown }[];
      for (const r of page) {
        if (reports.has(r.id)) continue;
        const confirmIds = (Array.isArray(r.confirm_ids) ? r.confirm_ids : []).filter(
          (x): x is string => typeof x === 'string' && wantSet.has(x),
        );
        reports.set(r.id, {
          id: r.id,
          reportDate: String(r.report_date ?? ''),
          confirmIds,
          units: confirmLineRefsOf(r.units),
          missing: readStoredMissing(r.missing_units),
          order: order++,
        });
      }
      if (page.length < PAGE) break;
    }
  }
  stats.reports = reports.size;
  if (!reports.size) {
    console.info(`[withdrawal] 반출 끝 계산 — 보고 0건(약 ${Math.ceil(stats.bytes / 1024)}KB)`);
    return { progress: {}, columnsMissing: false, stats };
  }
  const ordered = [...reports.values()].sort((a, b) => a.order - b.order);

  // ② 보고가 있는 확인서만 ① 줄 읽기
  const withReport = [...new Set(ordered.flatMap((r) => r.confirmIds))];
  const rows: ReturnConfirmRawRow[] = [];
  for (const part of chunks(withReport, CHUNK)) {
    const { data, error } = await supabase.from(SALES_CONFIRMS_TABLE).select(RETURN_CONFIRM_HEAD_SELECT).in('id', part);
    if (error) throw readError('영업 확인서 읽기 실패', error);
    stats.bytes += sizeOf(data);
    rows.push(...((data ?? []) as unknown as ReturnConfirmRawRow[]));
  }
  // 1차에 기기 줄이 없는 확인서만 doc 을 id 로 한 번 더(confirmSource 와 같은 규칙)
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
      }
    }
  }
  const confirms: ProgressConfirm[] = rows
    .map((r) => parseReturnConfirmRow(r, confirmCategoryOf))
    .filter((c): c is ReturnConfirmView => c !== null)
    .map((c) => ({ id: c.id, lines: c.lines }));
  stats.confirms = confirms.length;

  console.info(`[withdrawal] 반출 끝 계산 — 보고 ${stats.reports}건·확인서 ${stats.confirms}장(약 ${Math.ceil(stats.bytes / 1024)}KB)`);
  return { progress: computeReturnProgress(confirms, ordered), columnsMissing: false, stats };
}

// ── (2026-12-10 들어올 예정 — 설계 docs/tasks/2026-12-10-incoming-forecast.md IN4·§5-3) 세 칸만 읽기 ──────────────

export type ReturnStateResult = {
  /** 확인서 id → 가장 늦은 보고의 안 들어옴 줄(보고가 있는 확인서만) */
  map: Map<string, LatestMissing>;
  /** 블록 C 칸(또는 반출 표)이 아직 없음 — 빈 결과(= 보고 없음으로 봄) */
  columnsMissing: boolean;
  /** 읽은 양(로그용 — 값 없음) */
  stats: { reports: number; bytes: number };
};

/**
 * 확인서 id 들의 반출 보고 상태 — 시험 아닌 보고의 **id·report_date·confirm_ids·missing_units 만**(units jsonb 안 읽음 — 전송량).
 * id 100개씩 겹침(&&)으로 찾고 저장된 순서(created_at, id)로 페이지 끝까지. 한 확인서의 보고는 모두 그 확인서가 든 묶음 질의에 나오므로
 * 묶음마다 latestMissingByConfirm(가장 늦게 저장된 보고)을 따로 계산해도 결과가 같음. 취소된 보고는 confirm_ids 가 비어 안 잡힘.
 * 블록 C 칸·반출 표 없음(42703/PGRST204 + 칸 이름 · 42P01/PGRST205)이면 빈 결과 + columnsMissing. 그 밖 실패는 throw(code 만).
 */
export async function returnStateForConfirms(ids: readonly string[]): Promise<ReturnStateResult> {
  const want = [...new Set(ids)].filter(isConfirmId);
  const stats = { reports: 0, bytes: 0 };
  const map = new Map<string, LatestMissing>();
  if (!want.length) return { map, columnsMissing: false, stats };
  const supabase = createAdminClient();
  for (const part of chunks(want, CHUNK)) {
    const partSet = new Set(part);
    const reports: { id: string; reportDate: string; confirmIds: string[]; missing: ReturnType<typeof readStoredMissing> }[] = [];
    const seen = new Set<string>();
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from(WITHDRAWAL_REPORTS_TABLE)
        .select('id,report_date,confirm_ids,missing_units')
        .overlaps('confirm_ids', part)
        .eq('is_test', false)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) {
        if (isMissingConfirmColumns(error as PgErr) || isMissingWithdrawalTable(error)) {
          console.warn('[withdrawal] 들어올 예정 — 블록 C 칸(또는 표) 없음', error.code ?? 'unknown');
          return { map: new Map(), columnsMissing: true, stats };
        }
        throw readError('반출 보고(들어올 예정) 읽기 실패', error);
      }
      stats.bytes += sizeOf(data);
      const page = (data ?? []) as { id: string; report_date: string | null; confirm_ids: unknown; missing_units: unknown }[];
      for (const r of page) {
        if (seen.has(r.id)) continue;
        seen.add(r.id);
        reports.push({
          id: r.id,
          reportDate: String(r.report_date ?? ''),
          confirmIds: (Array.isArray(r.confirm_ids) ? r.confirm_ids : []).filter((x): x is string => typeof x === 'string' && partSet.has(x)),
          missing: readStoredMissing(r.missing_units),
        });
      }
      if (page.length < PAGE) break;
    }
    stats.reports += reports.length;
    for (const [cid, v] of latestMissingByConfirm(reports)) map.set(cid, v);
  }
  return { map, columnsMissing: false, stats };
}
