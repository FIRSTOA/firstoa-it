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
  type ReserveMarkView,
  type ReserveReason,
  type ReserveSource,
} from './types';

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

export type ReadMarkResult = { kind: 'ok'; mark: ReserveMarkView | null } | StoreFail;

/** 한 기기 표식(잠금 안에서 — 영업웹 풀기 권한·released_it 판단) */
export async function readMark(assetKey: string): Promise<ReadMarkResult> {
  const sb = createAdminClient();
  const { data, error } = await sb.from(STOCK_RESERVE_MARKS_TABLE).select('source,by_name').eq('asset_key', assetKey).maybeSingle();
  if (error) return fail('mark_read', error);
  return { kind: 'ok', mark: markOf(data) };
}

function markOf(row: unknown): ReserveMarkView | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as { source?: unknown; by_name?: unknown };
  const source = r.source === 'sales' || r.source === 'it' ? r.source : null;
  const byName = typeof r.by_name === 'string' ? r.by_name : '';
  return source && byName ? { source, byName } : null;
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
};

/** 걸기로 시트를 바꾼 때만 */
export async function upsertMark(m: ReserveMarkWrite): Promise<boolean> {
  const sb = createAdminClient();
  const { error } = await sb.from(STOCK_RESERVE_MARKS_TABLE).upsert(
    {
      asset_key: m.assetKey,
      asset_id: m.assetId,
      category: m.category,
      source: m.source,
      by_name: m.byName,
      reserved_on: m.reservedOn,
      note: m.note,
      sales_id: m.salesId,
      log_id: m.logId,
    },
    { onConflict: 'asset_key' },
  );
  if (error) {
    logStore('mark_upsert', error);
    return false;
  }
  return true;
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

export type ReadMarksResult = { ok: true; marks: Map<string, ReserveMarkView> } | { ok: false; missingTable: boolean };

/** 표식 전부(읽기 창구 reservedVia — developer B 가 serve.ts 에서). 칸 4개, 1000줄씩 끝까지 */
export async function readMarks(): Promise<ReadMarksResult> {
  const sb = createAdminClient();
  const marks = new Map<string, ReserveMarkView>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb
      .from(STOCK_RESERVE_MARKS_TABLE)
      .select('asset_key,source,by_name,reserved_on')
      .order('asset_key')
      .range(from, from + 999);
    if (error) {
      logStore('marks_read', error);
      return { ok: false, missingTable: isMissingReserveTable(error) };
    }
    const rows = (data ?? []) as { asset_key?: unknown }[];
    for (const r of rows) {
      const m = markOf(r);
      if (m && typeof r.asset_key === 'string' && r.asset_key) marks.set(r.asset_key, m);
    }
    if (rows.length < 1000) return { ok: true, marks };
  }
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
