import 'server-only';

/**
 * IT 기기 예약 — Supabase 기록·잠금·표식 (설계 docs/tasks/2026-12-10-it-stock-reserve.md RS9·RS11·RS13·RS16 · 검사실 C5·C6·C13,
 * 표 supabase/stock_reserve_schema.sql 머리 주석 "앱이 지킬 것"). 이 파일만 두 표를 읽고 씀.
 *
 * - 잠금 = 기록 줄(state 'pending'). 자산번호마다 진행 중 한 줄만(부분 고유 색인 — upsert 못 씀, insert 뒤 23505 = 잠김).
 * - 표 없음 판정은 42P01·PGRST205 만(그 밖 오류는 'error' — 부른 쪽이 쓰지 않고 거절).
 * - 로그엔 `[it-stock-reserve] store <단계> code=<오류 code>` 만(details 에 자산번호·줄 값이 통째로 들어 있음 — 절대 안 찍음).
 */
import { STOCK_RESERVE_LOG_TABLE, STOCK_RESERVE_MARKS_TABLE, createAdminClient } from '@/lib/supabase/server';
import {
  RESERVE_LOCK_RETRY_MS,
  RESERVE_LOCK_STALE_MS,
  RESERVE_RATE_WINDOW_MS,
  type ReserveAction,
  type ReserveLogCode,
  type ReserveMarkRow,
  type ReserveReason,
  type ReserveSource,
} from './types';
import { nameKey } from './rules';
import type { DueMarkRow } from './dueAttach';

type DbError = { code?: string | null } | null | undefined;

function codeOf(error: DbError): string {
  const c = typeof error?.code === 'string' ? error.code : '';
  return /^[A-Za-z0-9_]{1,12}$/.test(c) ? c : 'unknown';
}

/** 표 없음 — 42P01(Postgres)·PGRST205(PostgREST 스키마 캐시) 만 */
export function isMissingReserveTable(error: DbError): boolean {
  const c = error?.code ?? '';
  return c === '42P01' || c === 'PGRST205';
}

/**
 * 표식 표에 업체명·출고예상일 칸(SQL 블록 A)이 아직 없음 — 42703(Postgres)·PGRST204(PostgREST) 이고
 * 오류 글에 칸 이름이 낱말 경계로 있을 때만(다른 오류를 '칸 없음'으로 보지 않음).
 */
export function isMissingDueColumns(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  const c = error.code ?? '';
  if (c !== '42703' && c !== 'PGRST204') return false;
  return /\b(client_name|due_date|due_by|due_at)\b/.test(String(error.message ?? ''));
}

function logStore(stage: string, error: DbError): void {
  console.warn(`[it-stock-reserve] store ${stage} code=${codeOf(error)}`);
}

const nowIso = () => new Date().toISOString();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export type StoreFail = { kind: 'no_table' } | { kind: 'error'; code: string };

function fail(stage: string, error: DbError): StoreFail {
  logStore(stage, error);
  return isMissingReserveTable(error) ? { kind: 'no_table' } : { kind: 'error', code: codeOf(error) };
}

// ───────── 잠금(기록 줄 넣기) ─────────

/** 넣을 때 정하는 칸 — 검사(DB check)가 엄격해서 apply.ts 가 parseReserveRequest 로 먼저 거른 값만 */
export type ReserveLogStart = {
  source: ReserveSource;
  action: ReserveAction;
  assetKey: string;
  assetId: string;
  category: string;
  byName: string;
  expectBy: string;
  note: string;
  salesId: string;
  requestId: string;
};

function startRow(s: ReserveLogStart) {
  return {
    source: s.source,
    action: s.action,
    asset_key: s.assetKey,
    asset_id: s.assetId,
    category: s.category,
    by_name: s.byName,
    expect_by: s.expectBy,
    note: s.note,
    sales_id: s.salesId,
    request_id: s.requestId,
  };
}

export type ClaimResult = { kind: 'claimed'; id: string; createdAt: string } | { kind: 'busy' } | StoreFail;

/**
 * 그 기기 잠금(C5 — 시트 줄을 읽기 전에): ① 90초 지난 진행 중 줄 버리기(state·finished_at 두 칸만) ② 내 줄 넣기(pending)
 * → 23505 면 1.5초 쉬고 ①② 한 번 더 → 그래도 23505 면 refused·busy·locked 줄을 따로 하나 넣고 busy.
 */
export async function claimLock(start: ReserveLogStart): Promise<ClaimResult> {
  const sb = createAdminClient();
  const row = startRow(start);
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await sleep(RESERVE_LOCK_RETRY_MS);
    const cutoff = new Date(Date.now() - RESERVE_LOCK_STALE_MS).toISOString();
    const ab = await sb
      .from(STOCK_RESERVE_LOG_TABLE)
      .update({ state: 'abandoned', finished_at: nowIso() })
      .eq('asset_key', start.assetKey)
      .eq('state', 'pending')
      .lt('created_at', cutoff);
    if (ab.error) return fail('abandon', ab.error);

    const ins = await sb.from(STOCK_RESERVE_LOG_TABLE).insert(row).select('id,created_at').single();
    if (!ins.error && ins.data) {
      const d = ins.data as { id?: unknown; created_at?: unknown };
      if (typeof d.id === 'string' && d.id) return { kind: 'claimed', id: d.id, createdAt: String(d.created_at ?? '') };
      return fail('claim_shape', { code: 'shape' });
    }
    if (ins.error?.code !== '23505') return fail('claim', ins.error);
  }
  const busy = await sb
    .from(STOCK_RESERVE_LOG_TABLE)
    .insert({ ...row, state: 'refused', finished_at: nowIso(), code: 'busy', reason: 'locked' });
  if (busy.error) logStore('busy_row', busy.error);
  return { kind: 'busy' };
}

// ───────── 폭주 막기 ─────────

/** 최근 60초 영업웹 출처 줄 수(자기 포함 — C6). 못 세면 null */
export async function countRecentSales(): Promise<number | null> {
  const sb = createAdminClient();
  const since = new Date(Date.now() - RESERVE_RATE_WINDOW_MS).toISOString();
  const { count, error } = await sb
    .from(STOCK_RESERVE_LOG_TABLE)
    .select('id', { count: 'exact', head: true })
    .eq('source', 'sales')
    .gte('created_at', since);
  if (error) {
    logStore('rate_count', error);
    return null;
  }
  return typeof count === 'number' ? count : null;
}

// ───────── 끝내기 ─────────

export type ReserveLogFinish = {
  state: 'done' | 'refused' | 'failed';
  changed: boolean;
  code: ReserveLogCode;
  reason: ReserveReason | 'date_left' | 'date_cleanup' | '';
  /** 쓰기 전 시트 예약자·예약일(보이는 글자) — null = 시트 줄을 안 읽음 */
  prevBy: string | null;
  prevDate: string | null;
};

/** 기록 줄 마침(잠금 풂) — id 로만. 실패하면 같은 값으로 한 번 더(C5). 남겼으면 true */
export async function finishLog(id: string, f: ReserveLogFinish): Promise<boolean> {
  const sb = createAdminClient();
  const patch = {
    state: f.state,
    finished_at: nowIso(),
    changed: f.changed,
    code: f.code,
    reason: f.reason,
    prev_by: f.prevBy === null ? null : f.prevBy.slice(0, 200),
    prev_date: f.prevDate === null ? null : f.prevDate.slice(0, 40),
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const { error } = await sb.from(STOCK_RESERVE_LOG_TABLE).update(patch).eq('id', id);
    if (!error) return true;
    logStore(attempt === 0 ? 'finish' : 'finish_again', error);
  }
  return false;
}

// ───────── 표식 ─────────

/** 풀 때 자산 이력 메모 꼬리용(D13) — 표식에 업체명·출고예상일이 있으면 */
export type MarkDue = { client: string; date: string };
export type ReadMarkResult = { kind: 'ok'; mark: ReserveMarkRow | null; due: MarkDue | null } | StoreFail;

/** 한 기기 표식(잠금 안에서 — 영업웹 풀기 권한·released_it 판단) */
export async function readMark(assetKey: string): Promise<ReadMarkResult> {
  const sb = createAdminClient();
  // 업체명·출고예상일까지 한 번에(풀기 이력 꼬리용). SQL 블록 A 전이면 옛 칸만으로 한 번 더 — 호출 수는 평소 1번 그대로
  let res = await sb.from(STOCK_RESERVE_MARKS_TABLE).select('source,by_name,client_name,due_date').eq('asset_key', assetKey).maybeSingle();
  if (res.error && isMissingDueColumns(res.error)) {
    res = (await sb.from(STOCK_RESERVE_MARKS_TABLE).select('source,by_name').eq('asset_key', assetKey).maybeSingle()) as typeof res;
  }
  if (res.error) return fail('mark_read', res.error);
  const d = res.data as { client_name?: unknown; due_date?: unknown } | null;
  const client = typeof d?.client_name === 'string' ? d.client_name : '';
  const date = typeof d?.due_date === 'string' ? d.due_date : '';
  return { kind: 'ok', mark: markOf(res.data), due: client || date ? { client, date } : null };
}

/**
 * 표식 한 줄 → ReserveMarkRow. 업체명·출고예상일은 **select 에 그 칸이 있을 때만** 들어옴(없으면 '' — 칸 없음 갈래와 같은 값).
 * 사람 이름(due_by)·고친 때(due_at)·updated_at 은 **담지 않음** — 이 값이 영업웹 창구로 나감(설계 2026-12-21 S7).
 */
function markOf(row: unknown): ReserveMarkRow | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as { source?: unknown; by_name?: unknown; client_name?: unknown; due_date?: unknown };
  const source = r.source === 'sales' || r.source === 'it' ? r.source : null;
  const byName = typeof r.by_name === 'string' ? r.by_name : '';
  if (!source || !byName) return null;
  return {
    source,
    byName,
    client: typeof r.client_name === 'string' ? r.client_name : '',
    due: typeof r.due_date === 'string' ? r.due_date : '',
  };
}

export type ReserveMarkWrite = {
  assetKey: string;
  assetId: string;
  category: string;
  source: ReserveSource;
  byName: string;
  /** 시트 예약일에 쓴 바로 그 한국 날짜 글자(writeReservation 이 돌려준 값 — 새로 계산하지 말 것) */
  reservedOn: string;
  note: string;
  salesId: string;
  logId: string;
  /** 업체명·출고예상일('' = 안 적음) — 새 예약은 옛 값을 물려받지 않으므로 늘 같이 덮어씀 */
  clientName: string;
  dueDate: string;
  dueBy: string;
};

export type UpsertMarkResult = { ok: boolean; /** SQL 블록 A 전이라 업체명·출고일은 못 담음(예약 표식 자체는 담김) */ dueLost: boolean };

/** 걸기로 시트를 바꾼 때만 — 칸 없음(블록 A 전)이면 옛 칸만으로 한 번 더(최대 2번) */
export async function upsertMark(m: ReserveMarkWrite): Promise<UpsertMarkResult> {
  const sb = createAdminClient();
  const hasDue = m.clientName !== '' || m.dueDate !== '';
  const base = {
      asset_key: m.assetKey,
      asset_id: m.assetId,
      category: m.category,
      source: m.source,
      by_name: m.byName,
      reserved_on: m.reservedOn,
      note: m.note,
      sales_id: m.salesId,
      log_id: m.logId,
  };
  const withDue = {
    ...base,
    client_name: m.clientName,
    due_date: m.dueDate || null,
    due_by: hasDue ? m.dueBy : '',
    due_at: hasDue ? nowIso() : null,
  };
  let { error } = await sb.from(STOCK_RESERVE_MARKS_TABLE).upsert(withDue, { onConflict: 'asset_key' });
  if (error && isMissingDueColumns(error)) {
    logStore('mark_upsert_no_due', error);
    const again = await sb.from(STOCK_RESERVE_MARKS_TABLE).upsert(base, { onConflict: 'asset_key' });
    error = again.error;
    if (!error) return { ok: true, dueLost: hasDue };
  }
  if (error) {
    logStore('mark_upsert', error);
    return { ok: false, dueLost: false };
  }
  return { ok: true, dueLost: false };
}

/** 풀기로 시트를 바꾼 때만 */
export async function deleteMark(assetKey: string): Promise<boolean> {
  const sb = createAdminClient();
  const { error } = await sb.from(STOCK_RESERVE_MARKS_TABLE).delete().eq('asset_key', assetKey);
  if (error) {
    logStore('mark_delete', error);
    return false;
  }
  return true;
}

export type ReadMarksResult = { ok: true; marks: Map<string, ReserveMarkRow> } | { ok: false; missingTable: boolean };

/** 읽기 창구용 칸(2026-12-21 업체명·출고예상일 두 칸 더함 — **질의 수는 그대로 1번**). due_by·due_at·updated_at 은 일부러 안 읽음(S4·S7) */
const MARK_SELECT = 'asset_key,source,by_name,reserved_on,client_name,due_date';
const MARK_SELECT_OLD = 'asset_key,source,by_name,reserved_on';

/**
 * 표식 전부(읽기 창구 reservedVia·reservedClient·reservedDue). 1000줄씩 끝까지.
 * SQL 블록 A(순서표 64번) 전이면 옛 4칸으로 **한 번 다시** 읽어 창구가 200 으로 정상 응답(두 칸만 ''·null — 503 이 되면 안 됨).
 */
export async function readMarks(): Promise<ReadMarksResult> {
  const sb = createAdminClient();
  let cols = MARK_SELECT;
  let hasDueColumns = true;
  const marks = new Map<string, ReserveMarkRow>();
  for (let from = 0; ; from += 1000) {
    let res = await sb.from(STOCK_RESERVE_MARKS_TABLE).select(cols).order('asset_key').range(from, from + 999);
    if (res.error && hasDueColumns && isMissingDueColumns(res.error)) {
      logStore('marks_read_no_due', res.error);
      hasDueColumns = false;
      cols = MARK_SELECT_OLD;
      marks.clear();
      from = 0;
      res = await sb.from(STOCK_RESERVE_MARKS_TABLE).select(cols).order('asset_key').range(0, 999);
    }
    if (res.error) {
      logStore('marks_read', res.error);
      return { ok: false, missingTable: isMissingReserveTable(res.error) };
    }
    const rows = (res.data ?? []) as unknown as { asset_key?: unknown }[];
    for (const r of rows) {
      const m = markOf(r);
      if (m && typeof r.asset_key === 'string' && r.asset_key) marks.set(r.asset_key, m);
    }
    if (rows.length < 1000) return { ok: true, marks };
  }
}

/**
 * 지금 걸린 예약의 업체명·출고예상일(IT 재고 리스트가 화면을 열 때 1번 — 폴링 금지). 영업웹 읽기 창구용 readMarks() 와 **칸이 따로**
 * (창구는 표식을 통째로 읽고 60초 재사용하므로 쓰지도 않을 칸을 안 늘림). SQL 블록 A 전이면 옛 칸으로 다시 읽고 hasDueColumns=false.
 */
export type ReadDueMarksResult = { ok: true; marks: Map<string, DueMarkRow>; hasDueColumns: boolean } | { ok: false };

const DUE_SELECT = 'asset_key,by_name,client_name,due_date,due_by,due_at,updated_at';
const DUE_SELECT_OLD = 'asset_key,by_name,updated_at';

function dueRowOf(r: unknown): DueMarkRow {
  const x = (r ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    byName: str(x.by_name),
    clientName: str(x.client_name),
    dueDate: str(x.due_date),
    dueBy: str(x.due_by),
    dueAt: str(x.due_at),
    updatedAt: str(x.updated_at),
  };
}

export async function readDueMarks(): Promise<ReadDueMarksResult> {
  const sb = createAdminClient();
  let cols = DUE_SELECT;
  let hasDueColumns = true;
  const marks = new Map<string, DueMarkRow>();
  for (let from = 0; ; from += 1000) {
    let res = await sb.from(STOCK_RESERVE_MARKS_TABLE).select(cols).order('asset_key').range(from, from + 999);
    if (res.error && hasDueColumns && isMissingDueColumns(res.error)) {
      hasDueColumns = false;
      cols = DUE_SELECT_OLD;
      marks.clear();
      from = 0;
      res = await sb.from(STOCK_RESERVE_MARKS_TABLE).select(cols).order('asset_key').range(0, 999);
    }
    if (res.error) {
      logStore('due_marks_read', res.error);
      return { ok: false };
    }
    const rows = (res.data ?? []) as unknown as { asset_key?: unknown }[];
    for (const r of rows) {
      if (typeof r.asset_key === 'string' && r.asset_key) marks.set(r.asset_key, dueRowOf(r));
    }
    if (rows.length < 1000) return { ok: true, marks, hasDueColumns };
  }
}

// ───────── 업체명·출고예상일 고치기(시트 안 건드림) ─────────

export type DueWrite = {
  assetKey: string;
  assetId: string;
  category: string;
  /** 화면이 본 시트 예약자(= 표식 by_name 과 견줄 이름) */
  byName: string;
  /** 화면이 본 시트 예약일 'YYYY-MM-DD' — 표식 줄이 없을 때 새 줄을 만들 값(시트를 새로 읽지 않음) */
  reservedOn: string;
  clientName: string;
  dueDate: string;
  dueBy: string;
};

export type DueWriteResult =
  | { kind: 'ok'; row: DueMarkRow }
  | { kind: 'changed'; row: DueMarkRow | null }
  | { kind: 'no_column' }
  | { kind: 'no_table' }
  | { kind: 'no_reserved_on' }
  | { kind: 'error' };

/**
 * 업체명·출고예상일 쓰기 — **표식 줄만**(구글시트·기록 표·잠금 안 씀). 표식 줄이 있으면 화면이 본 updated_at 과 같을 때만:
 *  · 이름이 같으면 네 칸(client_name·due_date·due_by·due_at)만 — source·by_name·reserved_on·note·sales_id·log_id 는 한 글자도 안 건드림(영업웹이 건 예약 표시 불변).
 *  · 이름이 다르면(낡은 표식) 이 예약을 'it' 표식으로 바꿔 씀(이미 그 표식은 reservedVia 에서 'it' 로 읽히던 것).
 * 줄이 없으면(옛 예약) seenUpdatedAt 이 ''일 때만 새 줄(source 'it'). 만드는 사이 누가 만들었으면(23505) 바뀜.
 */
export async function writeDueMark(w: DueWrite, seenUpdatedAt: string, reservedOnKnown: boolean): Promise<DueWriteResult> {
  const sb = createAdminClient();
  const cur = await sb.from(STOCK_RESERVE_MARKS_TABLE).select(DUE_SELECT).eq('asset_key', w.assetKey).maybeSingle();
  if (cur.error) {
    if (isMissingDueColumns(cur.error)) return { kind: 'no_column' };
    const f = fail('due_read', cur.error);
    return f.kind === 'no_table' ? { kind: 'no_table' } : { kind: 'error' };
  }
  const dueCols = { client_name: w.clientName, due_date: w.dueDate || null, due_by: w.dueBy, due_at: nowIso() };
  const row = cur.data as unknown as Record<string, unknown> | null;
  if (row) {
    const now = dueRowOf(row);
    if (now.updatedAt !== seenUpdatedAt) return { kind: 'changed', row: now };
    const same = nameKey(now.byName) === nameKey(w.byName);
    const patch = same
      ? dueCols
      : { ...dueCols, source: 'it', by_name: w.byName, reserved_on: w.reservedOn, note: '', sales_id: '', log_id: null };
    if (!same && !reservedOnKnown) return { kind: 'no_reserved_on' };
    const up = await sb
      .from(STOCK_RESERVE_MARKS_TABLE)
      .update(patch)
      .eq('asset_key', w.assetKey)
      .eq('updated_at', seenUpdatedAt)
      .select(DUE_SELECT)
      .maybeSingle();
    if (up.error) {
      if (isMissingDueColumns(up.error)) return { kind: 'no_column' };
      logStore('due_update', up.error);
      return { kind: 'error' };
    }
    if (!up.data) return { kind: 'changed', row: null };
    return { kind: 'ok', row: dueRowOf(up.data) };
  }
  if (seenUpdatedAt !== '') return { kind: 'changed', row: null };
  if (!reservedOnKnown) return { kind: 'no_reserved_on' };
  const ins = await sb
    .from(STOCK_RESERVE_MARKS_TABLE)
    .insert({
      asset_key: w.assetKey,
      asset_id: w.assetId,
      category: w.category,
      source: 'it',
      by_name: w.byName,
      reserved_on: w.reservedOn,
      note: '',
      sales_id: '',
      ...dueCols,
    })
    .select(DUE_SELECT)
    .maybeSingle();
  if (ins.error) {
    if (ins.error.code === '23505') return { kind: 'changed', row: null };
    if (isMissingDueColumns(ins.error)) return { kind: 'no_column' };
    const f = fail('due_insert', ins.error);
    return f.kind === 'no_table' ? { kind: 'no_table' } : { kind: 'error' };
  }
  return ins.data ? { kind: 'ok', row: dueRowOf(ins.data) } : { kind: 'error' };
}

/** 마지막으로 예약이 바뀐 시각(RS16 — changed 줄 finished_at 최댓값, 한 줄). 없으면 at null, 못 읽으면 ok false */
export async function lastChangedAt(): Promise<{ ok: true; at: string | null } | { ok: false }> {
  const sb = createAdminClient();
  const { data, error } = await sb
    .from(STOCK_RESERVE_LOG_TABLE)
    .select('finished_at')
    .eq('changed', true)
    .not('finished_at', 'is', null)
    .order('finished_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    logStore('last_changed', error);
    return { ok: false };
  }
  const at = (data as { finished_at?: unknown } | null)?.finished_at;
  return { ok: true, at: typeof at === 'string' && at ? at : null };
}
