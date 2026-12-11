import 'server-only';
import { createAdminClient, isSupabaseConfigured, ITAS_STALL_TABLE, ITAS_TICKETS_TABLE } from '@/lib/supabase/server';
import { kstYmd } from './normalize';
import {
  checkStallInput,
  cleanStallText,
  isStallReason,
  STALL_NOTE_MAX,
  type ItasStall,
  type ItasStallBrief,
  type StallInput,
} from './stall';

/*
 * ITAS 멈춘 이유 읽기·쓰기 — 새 표 it_itas_stall 만(설계 docs/tasks/2026-12-11-stalled-reasons.md §5-2). ITAS_STALL_TABLE 을 읽고 쓰는 파일은 이것 하나.
 * 처리 표(it_itas_work)·CS 로 보내기(push)·카톡·AI 는 건드리지 않음 — 접수 표는 id·merged_into·has_work·receipt_date 읽기만.
 * 로그엔 code 만(메모·이름·접수 값 금지). 던지지 않고 결과 값으로 돌려줌.
 */

type Supa = ReturnType<typeof createAdminClient>;
type DbErr = { code?: string | null; message?: string | null } | null | undefined;
type State = 'ok' | 'no_table' | 'error';

const ID_CHUNK = 150;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STALL_COLS = 'ticket_id, reason, promise_date, note, since, updated_at, updated_by';

function codeOf(e: DbErr): string {
  return String(e?.code ?? '?').slice(0, 12);
}
function isMissingTable(e: DbErr): boolean {
  const c = codeOf(e);
  return c === '42P01' || c === 'PGRST205';
}
function chunks<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

type StallDbRow = {
  ticket_id: string;
  reason: string;
  promise_date: string | null;
  note: string;
  since: string | null;
  updated_at: string;
  updated_by: string;
};

function fullOf(r: StallDbRow): ItasStall | null {
  if (!isStallReason(r.reason)) return null; // '' (지움) 또는 모르는 값 = 이유 없음
  return {
    reason: r.reason,
    promiseDate: typeof r.promise_date === 'string' ? r.promise_date.slice(0, 10) : null,
    note: r.note ?? '',
    since: r.since ?? null,
    updatedAt: r.updated_at,
    updatedBy: r.updated_by ?? '',
  };
}

/** 목록용 — 처리 줄 있는 접수 id 만 넘김. 이유가 있는 줄만 map 에(메모·since 안 읽음) */
export async function readStallBriefs(
  sb: Supa,
  ticketIds: string[],
): Promise<{ map: Map<string, ItasStallBrief>; state: State }> {
  const map = new Map<string, ItasStallBrief>();
  try {
    for (const part of chunks(ticketIds, ID_CHUNK)) {
      const { data, error } = await sb.from(ITAS_STALL_TABLE).select('ticket_id, reason, promise_date').in('ticket_id', part).neq('reason', '');
      if (error) {
        if (isMissingTable(error)) return { map: new Map(), state: 'no_table' };
        console.warn(`[itas-stall] 목록 읽기 실패(${codeOf(error)})`);
        return { map: new Map(), state: 'error' };
      }
      for (const r of (data ?? []) as unknown as { ticket_id: string; reason: string; promise_date: string | null }[]) {
        if (!isStallReason(r.reason)) continue;
        map.set(r.ticket_id, { reason: r.reason, promiseDate: typeof r.promise_date === 'string' ? r.promise_date.slice(0, 10) : null });
      }
    }
    return { map, state: 'ok' };
  } catch {
    console.warn('[itas-stall] 목록 읽기 실패(exception)');
    return { map: new Map(), state: 'error' };
  }
}

/** 홈용 — 방문 약속이 오늘(한국)보다 지난 접수 id */
export async function readVisitOverdueIds(sb: Supa, today: string): Promise<{ ids: Set<string>; state: State }> {
  try {
    const { data, error } = await sb.from(ITAS_STALL_TABLE).select('ticket_id').eq('reason', 'visit').lt('promise_date', today).limit(5000);
    if (error) {
      if (isMissingTable(error)) return { ids: new Set(), state: 'no_table' };
      console.warn(`[itas-stall] 홈 읽기 실패(${codeOf(error)})`);
      return { ids: new Set(), state: 'error' };
    }
    return { ids: new Set(((data ?? []) as unknown as { ticket_id: string }[]).map((r) => r.ticket_id)), state: 'ok' };
  } catch {
    console.warn('[itas-stall] 홈 읽기 실패(exception)');
    return { ids: new Set(), state: 'error' };
  }
}

/** 흡수된 줄이면 남은 줄 id(최대 4번 따라감 — work.ts followMerged 와 같은 방식) */
async function followMerged(sb: Supa, mergedInto: string): Promise<string> {
  let cur = mergedInto;
  for (let i = 0; i < 4; i += 1) {
    const { data, error } = await sb.from(ITAS_TICKETS_TABLE).select('merged_into').eq('id', cur).maybeSingle();
    if (error) throw new Error(`db:${codeOf(error)}`);
    const next = (data as { merged_into: string | null } | null)?.merged_into ?? null;
    if (!next) return cur;
    cur = next;
  }
  return cur;
}

const ticketPath = (id: string) => `/itas/${id}`;

type ReadResult =
  | { ok: true; today: string; receiptDate: string; stall: ItasStall | null }
  | { ok: false; code: 'no_table' | 'not_found' | 'merged' | 'db_error'; error: string; redirectTo?: string };

/** 상세 상자용 — 접수 receipt_date·merged_into 와 stall 한 줄 */
export async function readItasStall(ticketId: string): Promise<ReadResult> {
  if (!isSupabaseConfigured()) return { ok: false, code: 'db_error', error: 'Supabase 설정이 필요해요' };
  if (!UUID_RE.test(ticketId ?? '')) return { ok: false, code: 'not_found', error: '접수를 찾을 수 없어요' };
  try {
    const sb = createAdminClient();
    const t = await sb.from(ITAS_TICKETS_TABLE).select('id, receipt_date, merged_into').eq('id', ticketId).maybeSingle();
    if (t.error) {
      console.warn(`[itas-stall] 상세 읽기 실패(${codeOf(t.error)})`);
      return { ok: false, code: 'db_error', error: '멈춘 이유를 못 읽었어요 — 잠시 뒤 다시 해 보세요' };
    }
    const row = t.data as { id: string; receipt_date: string; merged_into: string | null } | null;
    if (!row) return { ok: false, code: 'not_found', error: '접수를 찾을 수 없어요' };
    if (row.merged_into) {
      return { ok: false, code: 'merged', redirectTo: ticketPath(await followMerged(sb, row.merged_into)), error: '같은 접수로 합쳐졌어요' };
    }
    const s = await sb.from(ITAS_STALL_TABLE).select(STALL_COLS).eq('ticket_id', ticketId).maybeSingle();
    if (s.error) {
      if (isMissingTable(s.error)) return { ok: false, code: 'no_table', error: '멈춘 이유 표가 아직 없어요 — SQL 을 먼저 실행해 주세요' };
      console.warn(`[itas-stall] 상세 읽기 실패(${codeOf(s.error)})`);
      return { ok: false, code: 'db_error', error: '멈춘 이유를 못 읽었어요 — 잠시 뒤 다시 해 보세요' };
    }
    const stall = s.data ? fullOf(s.data as unknown as StallDbRow) : null;
    return { ok: true, today: kstYmd(Date.now()), receiptDate: String(row.receipt_date ?? '').slice(0, 10), stall };
  } catch {
    console.warn('[itas-stall] 상세 읽기 실패(exception)');
    return { ok: false, code: 'db_error', error: '멈춘 이유를 못 읽었어요 — 잠시 뒤 다시 해 보세요' };
  }
}

type SaveFail = { ok: false; code: 'conflict' | 'invalid' | 'merged' | 'no_work' | 'no_table' | 'db_error'; error: string; redirectTo?: string };
type SaveResult = { ok: true; stall: ItasStall | null } | SaveFail;

const CONFLICT: SaveFail = { ok: false, code: 'conflict', error: '다른 사람이 먼저 바꿨어요 — 새로 보기를 눌러 주세요' };
const NO_TABLE: SaveFail = { ok: false, code: 'no_table', error: '멈춘 이유 표가 아직 없어요 — SQL 을 먼저 실행해 주세요' };
const DB_FAIL: SaveFail = { ok: false, code: 'db_error', error: '저장하지 못했어요 — 잠시 뒤 다시 해 보세요' };

/**
 * 저장 — ST9·ST12·ST13. expectedUpdatedAt '' = "아직 줄 없음"으로 본 화면.
 * 이유 '' 로 지울 때도 update(delete 없음) — since·날짜·메모 비움. 이유 바뀜·처음이면 since = 지금, 같은 이유면 그대로.
 */
export async function saveItasStall(input: StallInput, expectedUpdatedAt: string): Promise<SaveResult> {
  if (!isSupabaseConfigured()) return { ok: false, code: 'db_error', error: 'Supabase 설정이 필요해요' };
  const today = kstYmd(Date.now());
  const bad = checkStallInput(input, today);
  if (bad) return { ok: false, code: 'invalid', error: bad };
  const reason = input.reason;
  const by = cleanStallText(input.by, 20);
  const note = reason === '' ? '' : cleanStallText(input.note, STALL_NOTE_MAX);
  const promise = reason === 'visit' ? input.promiseDate.trim() : null;
  const expected = typeof expectedUpdatedAt === 'string' ? expectedUpdatedAt : '';
  try {
    const sb = createAdminClient();
    const t = await sb.from(ITAS_TICKETS_TABLE).select('id, merged_into, has_work').eq('id', input.ticketId).maybeSingle();
    if (t.error) {
      console.warn(`[itas-stall] 저장 실패(${codeOf(t.error)})`);
      return DB_FAIL;
    }
    const tk = t.data as { id: string; merged_into: string | null; has_work: boolean } | null;
    if (!tk) return { ok: false, code: 'invalid', error: '접수를 찾을 수 없어요' };
    if (tk.merged_into) {
      return { ok: false, code: 'merged', redirectTo: ticketPath(await followMerged(sb, tk.merged_into)), error: '같은 접수로 합쳐졌어요 — 남은 접수에서 다시 해 주세요' };
    }
    if (!tk.has_work) return { ok: false, code: 'no_work', error: '처리 줄이 아직 안 열렸어요 — 화면을 새로 열어 주세요' };

    const cur = await sb.from(ITAS_STALL_TABLE).select(STALL_COLS).eq('ticket_id', input.ticketId).maybeSingle();
    if (cur.error) {
      if (isMissingTable(cur.error)) return NO_TABLE;
      console.warn(`[itas-stall] 저장 실패(${codeOf(cur.error)})`);
      return DB_FAIL;
    }
    const existing = cur.data as unknown as StallDbRow | null;
    // 이유를 지운 줄(reason '')은 화면에 '이유 없음'(updatedAt 모름 → expected '')으로 보임 → 줄 없음과 같게 받고,
    // 조건은 방금 읽은 updated_at 으로(그 사이 누가 바꾸면 update 0줄 → 충돌). 이게 없으면 지운 뒤 다시 저장이 영영 충돌.
    const cleared = existing !== null && !isStallReason(existing.reason);
    if (!existing && expected !== '') return CONFLICT;
    if (existing && expected === '' && !cleared) return CONFLICT;
    const matchAt = expected !== '' ? expected : existing ? existing.updated_at : '';

    const nowIso = new Date().toISOString();
    const prevReason = existing ? existing.reason : '';
    const since = reason === '' ? null : prevReason === reason && existing?.since ? existing.since : nowIso;
    const fields = { reason, promise_date: promise, note, since, updated_by: by };

    if (!existing) {
      const ins = await sb.from(ITAS_STALL_TABLE).insert({ ticket_id: input.ticketId, ...fields }).select(STALL_COLS).maybeSingle();
      if (ins.error) {
        if (codeOf(ins.error) === '23505') return CONFLICT;
        if (isMissingTable(ins.error)) return NO_TABLE;
        console.warn(`[itas-stall] 저장 실패(${codeOf(ins.error)})`);
        return DB_FAIL;
      }
      return { ok: true, stall: ins.data ? fullOf(ins.data as unknown as StallDbRow) : null };
    }
    const upd = await sb
      .from(ITAS_STALL_TABLE)
      .update(fields)
      .eq('ticket_id', input.ticketId)
      .eq('updated_at', matchAt) // DB 가 준 문자열 그대로(JS Date 로 바꾸면 µs 가 잘려 늘 충돌)
      .select(STALL_COLS);
    if (upd.error) {
      if (isMissingTable(upd.error)) return NO_TABLE;
      console.warn(`[itas-stall] 저장 실패(${codeOf(upd.error)})`);
      return DB_FAIL;
    }
    const rows = (upd.data ?? []) as unknown as StallDbRow[];
    if (rows.length === 0) return CONFLICT;
    return { ok: true, stall: fullOf(rows[0]) };
  } catch {
    console.warn('[itas-stall] 저장 실패(exception)');
    return DB_FAIL;
  }
}
