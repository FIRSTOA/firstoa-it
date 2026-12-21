import 'server-only';

/**
 * PC 유지보수 점검 기록 표(it_pcm_visits — supabase/pcm_visits_schema.sql, SQL 순서표 70) — **읽고 쓰는 곳은 이 파일 하나**.
 * 설계 docs/tasks/2026-12-21-pcm-client-detail.md §3-4.
 *
 * 지킬 것
 *  - 점검 한 번 = 한 줄. 넣기 = insert 하나(id 는 창을 열 때 브라우저가 만든 uuid — 두 번 눌러도 23505 → 그 줄을 다시 읽어 "저장됨").
 *  - **진짜 삭제 없음** — 지움 표시 = `.eq('id').is('voided_at', null)` 조건부 update(이미 지운 줄이면 already). 고치기 없음(지우고 다시 적기).
 *  - 표 없음 판정은 **좁게**(42P01/PGRST205 + 표 이름 `it_pcm_visits`) — clients.ts `isMissingContractTable` 을 쓰지 말 것
 *    (그 함수는 아무 42P01 이나 "계약 표 없음"으로 봐서, 이 표가 없을 때 목록의 저장 거래처가 통째로 사라짐 — 설계 F11).
 *  - 로그·오류 문구에는 **code 만**(Supabase details 에 줄 값 — 메모·이름 — 이 통째로 들어감). 로그 머리 `[pcm]`.
 *  - 칸 이름을 적어 읽음(* 금지). 1000줄 넘는 읽기는 페이지로 끝까지.
 */
import { createAdminClient, isSupabaseConfigured, PCM_VISITS_TABLE } from '@/lib/supabase/server';
import type { PcmVisit } from './types';
import { PCM_LOG_TAG, PCM_VISITS_SHOW_MAX } from './pcmRules';

const T = PCM_VISITS_TABLE;
const PAGE = 1000;
const ID_CHUNK = 100;

type PgErr = { code?: string | null; message?: string | null } | null | undefined;

/** 점검 기록 표 오류 — message 는 쉬운 말(값 없음), code 는 DB code 만 */
export class PcmVisitStoreError extends Error {
  readonly code: string;
  readonly missingTable: boolean;
  constructor(code: string, message: string, missingTable = false) {
    super(message);
    this.name = 'PcmVisitStoreError';
    this.code = code;
    this.missingTable = missingTable;
  }
}

export function isPcmVisitStoreError(err: unknown): err is PcmVisitStoreError {
  return err instanceof PcmVisitStoreError || (err instanceof Error && err.name === 'PcmVisitStoreError' && 'code' in err);
}

/** 이 표가 아직 없음(SQL 70번 전) — 42P01/PGRST205 **이고** 글에 표 이름이 있을 때만. 권한 오류 등은 "없음"으로 안 봄 */
export function isMissingPcmVisitsTable(err: PgErr): boolean {
  if (!err) return false;
  if (err.code !== '42P01' && err.code !== 'PGRST205') return false;
  return String(err.message ?? '').includes(T);
}

export const PCM_VISITS_MISSING_MESSAGE = '점검 기록은 SQL 70번을 실행한 뒤에 쓸 수 있어요.';

function fail(step: string, err: PgErr): PcmVisitStoreError {
  const code = String(err?.code ?? 'unknown');
  if (isMissingPcmVisitsTable(err)) return new PcmVisitStoreError(code, PCM_VISITS_MISSING_MESSAGE, true);
  console.warn(`${PCM_LOG_TAG} visits ${step} 실패 code=${code}`);
  return new PcmVisitStoreError(
    code,
    `점검 기록을 ${step.startsWith('read') ? '읽지' : '저장하지'} 못했어요(${code}) — 잠시 뒤 다시 해 주세요.`,
  );
}

function admin() {
  if (!isSupabaseConfigured()) throw new PcmVisitStoreError('no_config', 'Supabase 설정이 없어요 — 관리자에게 알려 주세요.');
  return createAdminClient();
}

// ───────── 칸 ─────────

const VISIT_COLS = 'id,client_id,visited_on,checker,memo,unit_count,created_at,voided_at';

type VisitRow = {
  id: string;
  client_id: string;
  visited_on: string;
  checker: string;
  memo: string;
  unit_count: number | null;
  created_at: string;
  voided_at: string | null;
};

function toVisit(r: VisitRow): PcmVisit {
  return {
    id: String(r.id),
    visitedOn: String(r.visited_on ?? '').slice(0, 10),
    checker: String(r.checker ?? ''),
    memo: String(r.memo ?? ''),
    unitCount: typeof r.unit_count === 'number' ? r.unit_count : null,
    createdAt: String(r.created_at ?? ''),
  };
}

// ───────── 넣기 ─────────

export type NewPcmVisit = {
  id: string;
  client_id: string;
  client_name: string;
  visited_on: string;
  checker: string;
  memo: string;
  unit_count: number | null;
  created_by: string;
};

export type InsertPcmVisitResult =
  | { ok: true; visit: PcmVisit; duplicate: boolean }
  /** 같은 id 가 이미 있는데 다른 거래처 줄 — 화면이 같은 id 를 두 거래처에 쓴 것(있을 수 없는 일) */
  | { ok: false; reason: 'other_client' };

async function readRowById(id: string): Promise<VisitRow | null> {
  const supabase = admin();
  const { data, error } = await supabase.from(T).select(VISIT_COLS).eq('id', id).maybeSingle();
  if (error) throw fail('read_by_id', error);
  return (data as VisitRow | null) ?? null;
}

/** 점검 한 줄 넣기. 같은 id 가 이미 있으면(두 번 누름) 그 줄을 그대로 돌려줌(duplicate) */
export async function insertPcmVisit(row: NewPcmVisit): Promise<InsertPcmVisitResult> {
  const supabase = admin();
  const { data, error } = await supabase.from(T).insert(row).select(VISIT_COLS).single();
  if (!error) return { ok: true, visit: toVisit(data as VisitRow), duplicate: false };
  if (error.code !== '23505') throw fail('insert', error);
  const found = await readRowById(row.id);
  if (!found) throw fail('insert', error); // 유일 위반인데 줄이 없음 — 다른 색인이면 그대로 실패
  if (found.client_id !== row.client_id) return { ok: false, reason: 'other_client' };
  return { ok: true, visit: toVisit(found), duplicate: true };
}

// ───────── 지움 표시 ─────────

/** 잘못 적은 줄 지움 표시 — ok / already(이미 지움) / not_found(그런 줄 없음). 줄은 남음 */
export async function voidPcmVisitRow(input: { id: string; by: string; reason: string }): Promise<'ok' | 'already' | 'not_found'> {
  const supabase = admin();
  const { data, error } = await supabase
    .from(T)
    .update({ voided_at: new Date().toISOString(), voided_by: input.by, void_reason: input.reason })
    .eq('id', input.id)
    .is('voided_at', null)
    .select('id');
  if (error) throw fail('void', error);
  if (Array.isArray(data) && data.length > 0) return 'ok';
  const found = await readRowById(input.id);
  return found ? 'already' : 'not_found';
}

// ───────── 읽기 ─────────

/** 거래처 한 곳의 점검 기록 — 지운 것 빼고 최근 50(날짜 늦은 차례) + 지운 줄 수 */
export async function readPcmVisitsForClient(clientId: string): Promise<{ visits: PcmVisit[]; voided: number }> {
  const supabase = admin();
  const [list, voided] = await Promise.all([
    supabase
      .from(T)
      .select(VISIT_COLS)
      .eq('client_id', clientId)
      .is('voided_at', null)
      .order('visited_on', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(PCM_VISITS_SHOW_MAX),
    supabase.from(T).select('id', { count: 'exact', head: true }).eq('client_id', clientId).not('voided_at', 'is', null),
  ]);
  if (list.error) throw fail('read_client', list.error);
  if (voided.error) throw fail('read_voided', voided.error);
  return { visits: ((list.data ?? []) as VisitRow[]).map(toVisit), voided: voided.count ?? 0 };
}

/** 이 표가 있는지만 봄(거래처가 아직 우리 표에 없어 기록을 읽을 수 없을 때 — "SQL 70번 먼저" 띠용). 없음 = false, 그 밖 오류는 던짐 */
export async function pcmVisitsTableReady(): Promise<boolean> {
  const supabase = admin();
  // head:true(HEAD)는 표가 없을 때 404 빈 본문이라 supabase-js 가 "성공"으로 넘길 수 있음 → GET 한 줄로 봄
  const { error } = await supabase.from(T).select('id').limit(1);
  if (!error) return true;
  if (isMissingPcmVisitsTable(error)) return false;
  throw fail('read_probe', error);
}

export type PcmVisitSummary = { last: string; count: number };

/**
 * 목록용 — 거래처마다 마지막 점검일·건수(지운 것 뺌). 칸 둘만, 페이지로 끝까지.
 * clientIds = null 이면 표 전부(목록 화면 — 거래처 목록 읽기와 동시에 돌리려고), 배열이면 그 거래처만(100개씩).
 */
export async function readPcmVisitSummaries(clientIds: readonly string[] | null): Promise<Map<string, PcmVisitSummary>> {
  const out = new Map<string, PcmVisitSummary>();
  const ids = clientIds === null ? null : [...new Set(clientIds.filter(Boolean))];
  if (ids && !ids.length) return out;
  const supabase = admin();
  const parts: (string[] | null)[] = [];
  if (ids === null) parts.push(null);
  else for (let i = 0; i < ids.length; i += ID_CHUNK) parts.push(ids.slice(i, i + ID_CHUNK));
  for (const part of parts) {
    for (let from = 0; ; from += PAGE) {
      let q = supabase.from(T).select('id,client_id,visited_on').is('voided_at', null);
      if (part) q = q.in('client_id', part);
      const { data, error } = await q.order('id', { ascending: true }).range(from, from + PAGE - 1);
      if (error) throw fail('read_summary', error);
      const rows = (data ?? []) as { client_id: string; visited_on: string }[];
      for (const r of rows) {
        const day = String(r.visited_on ?? '').slice(0, 10);
        const cur = out.get(r.client_id);
        if (!cur) out.set(r.client_id, { last: day, count: 1 });
        else {
          cur.count += 1;
          if (day > cur.last) cur.last = day;
        }
      }
      if (rows.length < PAGE) break;
    }
  }
  return out;
}
