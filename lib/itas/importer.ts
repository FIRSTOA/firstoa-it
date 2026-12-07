import 'server-only';
import { createHash } from 'node:crypto';
import { createAdminClient, isSupabaseConfigured, ITAS_IMPORT_STATE_TABLE, ITAS_TICKETS_TABLE } from '@/lib/supabase/server';
import { matchCases, type LinkCand } from './link';
import {
  appHashInput,
  CONTENT_COLS,
  fillEmpty,
  filledOnly,
  kstYmd,
  kstYmdOf,
  linkTimeOf,
  mergedDisplay,
  monthOfYymm,
  recentMonths,
  sheetHashInput,
  shiftYmd,
  summaryOf,
  ticketFromApp,
  ticketFromSheet,
  type ContentCols,
} from './normalize';
import { csDoneOf } from './rules';
import { fetchItasSheet, itasSheetReady } from './sheetSource';
import { diagItasSource, fetchItasByKeys, fetchItasWindow, itasSourceReady } from './source';
import type {
  CsHandling,
  ItasFeedRow,
  ItasImportCounts,
  ItasImportResult,
  ItasImportState,
  ItasImportStateRow,
  ItasImportTrigger,
  ItasPartResult,
  ItasSheetErrorCode,
  ItasSheetRow,
  ItasSourceErrorCode,
  SheetHandling,
} from './types';

/*
 * ITAS 가져오기(설계 「①' 읽기만」 J5~J14 · K5~K16). 이 파일은 접수 사본(it_itas_tickets)과 상태 표(it_itas_import_state)만 읽고 씀.
 * IT 처리 기록 표는 import 도 하지 않음(I6). 접수 줄의 처리 기록 표시 칸은 읽기·조건으로만 쓰고 값으로는 절대 안 씀(화면만 씀 — K14).
 * CS·시트에는 아무것도 안 씀(source.ts·sheetSource.ts 가 읽기만).
 *
 * 한 번 부르면 두 갈래를 따로 차지해 동시에 돎(상태 표 줄마다 조건부 차지 — 한쪽이 실패·건너뛰어도 다른 쪽은 함):
 *   앱 'main' 100초(🔄 10초) · 앱 한 건 'one' 3초 · 시트 'sheet' 280초(🔄 30초). 끝에 최근 14일 안 같은 접수 합치기(K12~K14).
 * 실패면 그 갈래는 우리 표에 아무것도 안 씀(상태 표 last_error_code·쉬운 말만). 로그·응답·상태 표엔 code·건수만(값·업체·연락처 없음).
 */

type Supa = ReturnType<typeof createAdminClient>;
type DbError = { code?: string | null; message?: string | null } | null | undefined;
type Json = Record<string, unknown>;

const CLAIM_MAIN_MS = 100_000;
const CLAIM_MAIN_FORCE_MS = 10_000;
const CLAIM_ONE_MS = 3_000;
const CLAIM_SHEET_MS = 280_000;
const CLAIM_SHEET_FORCE_MS = 30_000;

const APP_DEEP_DAYS = 90;
const APP_NORMAL_DAYS = 2;
const RECHECK_DAYS = 120;
const RECHECK_MAX = 200;
const SHEET_NORMAL_MONTHS = 2;
const SHEET_DEEP_MONTHS = 4;
const LINK_DAYS = 14;

const KEY_CHUNK = 100; // .in(열쇠) 한 번에(주소 길이)
const ID_CHUNK = 150;
const WRITE_CHUNK = 100; // 새 줄 묶음(증상 4000자까지라 작게)
const PARALLEL = 5;
const ROWNO_MAX = 300; // 줄 번호만 바뀐 줄 고치기 한 차례 상한(사람이 위에 줄을 끼우면 한꺼번에 밀림 — 나머지는 다음 차례)

type StateId = 'main' | 'one' | 'sheet';
type StateDbRow = {
  id: string;
  last_attempt_at: string | null;
  last_success_at: string | null;
  last_deep_at: string | null;
  last_error_code: string | null;
  last_error: string | null;
  last_counts: unknown;
};

// ───────── 공통 ─────────

class DbFailure extends Error {
  constructor(
    readonly kind: 'no_table' | 'db_error',
    readonly pgCode: string,
  ) {
    super('itas-db');
  }
}

/** 표 없음 = 42P01/PGRST205 만(권한 오류를 "없음"으로 안 봄) */
function isMissingTable(error: DbError): boolean {
  return !!error && (error.code === '42P01' || error.code === 'PGRST205');
}

function dbFail(error: DbError, where: string): never {
  const code = String(error?.code ?? '?').slice(0, 12);
  console.warn(`[itas-import] DB ${where} 실패(${code})`);
  throw new DbFailure(isMissingTable(error) ? 'no_table' : 'db_error', code);
}

const NO_TABLE_TEXT = 'ITAS 표가 아직 없어요 — SQL 을 먼저 실행해 주세요';
function dbText(f: DbFailure): string {
  return f.kind === 'no_table' ? NO_TABLE_TEXT : `저장 중 문제가 생겼어요(오류 ${f.pgCode}) — 잠시 뒤 다시 해 보세요`;
}

function sha256(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

function chunks<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/** 작업을 n 개씩 동시에(실패는 그대로 throw) */
async function runLimited(tasks: Array<() => Promise<void>>, n = PARALLEL): Promise<void> {
  for (let i = 0; i < tasks.length; i += n) await Promise.all(tasks.slice(i, i + n).map((t) => t()));
}

/** 1000줄씩 끝까지(cap 줄까지) */
async function readAllPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: DbError }>,
  where: string,
  cap = 20_000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < cap; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) dbFail(error, where);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

function zeroCounts(): ItasImportCounts {
  return { fetched: 0, created: 0, changed: 0, same: 0, deleted: 0, notIt: 0, rechecked: 0, rekeyed: 0, dup: 0, shifted: 0, badShape: 0 };
}

function isObj(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}
function sheetHandlingOf(v: unknown): SheetHandling | null {
  if (!isObj(v)) return null;
  return { handler: str(v.handler), result: str(v.result), handled: str(v.handled) };
}
function csHandlingOf(v: unknown): Partial<CsHandling> | null {
  if (!isObj(v)) return null;
  return { result: str(v.result), end: str(v.end) };
}

// ───────── 상태 표 ─────────

type ClaimResult = { kind: 'claimed'; row: StateDbRow } | { kind: 'skipped' };

/** 상태 줄을 조건부 update 로 한 명만 잡음(줄이 없으면 만들고 진행). 막히면 skipped — 오류 아님 */
async function claimStateRow(sb: Supa, rowId: StateId, gapMs: number, nowMs: number): Promise<ClaimResult> {
  const nowIso = new Date(nowMs).toISOString();
  const cutoff = new Date(nowMs - gapMs).toISOString();
  const claim = await sb
    .from(ITAS_IMPORT_STATE_TABLE)
    .update({ last_attempt_at: nowIso })
    .eq('id', rowId)
    .or(`last_attempt_at.is.null,last_attempt_at.lt."${cutoff}"`)
    .select('*');
  if (claim.error) dbFail(claim.error, `상태 줄(${rowId}) 차지`);
  const got = ((claim.data ?? []) as StateDbRow[])[0];
  if (got) return { kind: 'claimed', row: got };
  const exist = await sb.from(ITAS_IMPORT_STATE_TABLE).select('id').eq('id', rowId).maybeSingle();
  if (exist.error) dbFail(exist.error, `상태 줄(${rowId}) 읽기`);
  if (exist.data) return { kind: 'skipped' };
  // SQL 은 했는데 줄이 없음 → 만들고 진행(동시에 만들면 한쪽만)
  const ins = await sb
    .from(ITAS_IMPORT_STATE_TABLE)
    .upsert({ id: rowId, last_attempt_at: nowIso, last_error: '', last_counts: {} }, { onConflict: 'id', ignoreDuplicates: true })
    .select('*');
  if (ins.error) dbFail(ins.error, `상태 줄(${rowId}) 만들기`);
  const made = ((ins.data ?? []) as StateDbRow[])[0];
  return made ? { kind: 'claimed', row: made } : { kind: 'skipped' };
}

/** 실패 기록(쉬운 말·code 만). 기록이 안 되면 로그만(받은 값은 안 씀) */
async function recordFail(sb: Supa, rowId: StateId, code: string, error: string): Promise<void> {
  const { error: e } = await sb
    .from(ITAS_IMPORT_STATE_TABLE)
    .update({ last_error_code: code, last_error: error })
    .eq('id', rowId);
  if (e) console.warn(`[itas-import] 실패 기록 못 함 ${rowId}(${e.code ?? '?'})`);
}

async function recordSuccess(
  sb: Supa,
  rowId: StateId,
  v: { deep: boolean; nowIso: string; counts: Json; errorCode: string | null; error: string },
): Promise<void> {
  const { error } = await sb
    .from(ITAS_IMPORT_STATE_TABLE)
    .update({
      last_success_at: new Date().toISOString(),
      ...(v.deep ? { last_deep_at: v.nowIso } : {}),
      last_error_code: v.errorCode,
      last_error: v.error,
      last_counts: v.counts,
    })
    .eq('id', rowId);
  if (error) console.warn(`[itas-import] 성공 기록 못 함 ${rowId}(${error.code ?? '?'})`);
}

function stateRowOf(r: StateDbRow | undefined): ItasImportStateRow | null {
  if (!r) return null;
  return {
    lastAttemptAt: r.last_attempt_at,
    lastSuccessAt: r.last_success_at,
    lastDeepAt: r.last_deep_at,
    lastErrorCode: r.last_error_code ?? '',
    lastError: r.last_error ?? '',
  };
}

/** 연결 띠·홈이 읽는 상태('main' = CS 앱, 'sheet' = IT AS접수 시트). 표가 없거나 못 읽으면 null */
export async function readItasImportState(): Promise<ItasImportState | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const { data, error } = await createAdminClient()
      .from(ITAS_IMPORT_STATE_TABLE)
      .select('id, last_attempt_at, last_success_at, last_deep_at, last_error_code, last_error')
      .in('id', ['main', 'sheet']);
    if (error) {
      if (!isMissingTable(error)) console.warn(`[itas-import] 상태 읽기 실패(${error.code ?? '?'})`);
      return null;
    }
    const rows = (data ?? []) as StateDbRow[];
    return { app: stateRowOf(rows.find((r) => r.id === 'main')), sheet: stateRowOf(rows.find((r) => r.id === 'sheet')) };
  } catch {
    console.warn('[itas-import] 상태 읽기 예외');
    return null;
  }
}

// ───────── 앱 갈래 ─────────

type PartOutcome = { part: ItasPartResult; touched: boolean };

type AppExisting = {
  id: string;
  app_key: string;
  sheet_key: string | null;
  app_hash: string;
  cs_deleted: boolean;
  cs_not_it: boolean;
  cs_done: boolean;
  sheet_handling: unknown;
};
const APP_EXISTING_COLS = 'id, app_key, sheet_key, app_hash, cs_deleted, cs_not_it, cs_done, sheet_handling';

/**
 * 받은 앱 줄(창·확인 읽기)을 접수 사본에 반영. missing = 확인 읽기에 아예 안 나온 열쇠(→ 지움 표시).
 *  새 열쇠: 지운 줄·IT 아닌 줄은 안 만듦, 나머지는 새 줄(같은 열쇠가 동시에 생기면 하나만 — on conflict do nothing).
 *  있는 줄: hash·지움·IT 아님·끝남 표시가 같으면 안 씀. 다르면 그 줄만 고침(합친 줄은 앱에 값이 있는 내용 칸만 — 빈 칸은 시트 값 유지).
 */
async function applyAppRows(
  sb: Supa,
  rows: ItasFeedRow[],
  missing: string[],
  counts: ItasImportCounts,
  nowIso: string,
): Promise<void> {
  const keys = [...new Set([...rows.map((r) => r.key), ...missing])];
  const existing = new Map<string, AppExisting>();
  for (const part of chunks(keys, KEY_CHUNK)) {
    const { data, error } = await sb.from(ITAS_TICKETS_TABLE).select(APP_EXISTING_COLS).in('app_key', part);
    if (error) dbFail(error, '앱 접수 읽기');
    for (const r of (data ?? []) as AppExisting[]) existing.set(r.app_key, r);
  }

  const inserts: Json[] = [];
  const updates: Array<{ id: string; patch: Json }> = [];
  for (const row of rows) {
    const t = ticketFromApp(row);
    if (!t) {
      counts.badShape += 1;
      continue;
    }
    const hash = sha256(appHashInput(row));
    const notIt = row.type !== 'IT';
    const ex = existing.get(row.key);
    if (!ex) {
      if (row.deleted || notIt) continue; // 처음 보는 지운 줄·IT 아닌 줄은 안 만듦(J7)
      inserts.push({
        ...t.app,
        ...t.content,
        summary: summaryOf(t.content.title, t.content.symptom),
        app_hash: hash,
        cs_done: csDoneOf(row.state, t.app.cs_handling, null),
        changed_at: nowIso,
        last_seen_at: nowIso,
      });
      continue;
    }
    const csDone = csDoneOf(row.state, t.app.cs_handling, sheetHandlingOf(ex.sheet_handling));
    if (ex.app_hash === hash && ex.cs_deleted === row.deleted && ex.cs_not_it === notIt) {
      counts.same += 1;
      // 끝남 표시만 어긋남(두 갈래가 같은 줄을 동시에 고친 경우) — 그 칸만 맞춤
      if (ex.cs_done !== csDone) updates.push({ id: ex.id, patch: { cs_done: csDone } });
      continue;
    }
    if (!ex.cs_deleted && row.deleted) counts.deleted += 1;
    if (!ex.cs_not_it && notIt) counts.notIt += 1;
    const merged = ex.sheet_key !== null;
    const { app_key: _sameKey, ...appCols } = t.app;
    void _sameKey;
    const patch: Json = {
      ...appCols,
      ...(merged ? filledOnly(t.content) : t.content),
      app_hash: hash,
      cs_done: csDone,
      changed_at: nowIso,
      last_seen_at: nowIso,
    };
    if (!merged || t.content.title !== '' || t.content.symptom !== '') patch.summary = summaryOf(t.content.title, t.content.symptom);
    updates.push({ id: ex.id, patch });
    counts.changed += 1;
  }
  for (const k of missing) {
    const ex = existing.get(k);
    if (ex && !ex.cs_deleted) {
      updates.push({ id: ex.id, patch: { cs_deleted: true, changed_at: nowIso } });
      counts.deleted += 1;
    }
  }

  for (const part of chunks(inserts, WRITE_CHUNK)) {
    const { data, error } = await sb
      .from(ITAS_TICKETS_TABLE)
      .upsert(part, { onConflict: 'app_key', ignoreDuplicates: true })
      .select('id');
    if (error) dbFail(error, '앱 접수 새 줄');
    counts.created += (data ?? []).length;
  }
  await runLimited(
    updates.map((u) => async () => {
      // 그 사이 흡수된 줄(열쇠가 비고 남은 줄을 가리킴)은 안 고침 — 남은 줄은 다음 받기 때 hash 가 달라 맞춰짐
      const { error } = await sb.from(ITAS_TICKETS_TABLE).update(u.patch).eq('id', u.id).is('merged_into', null);
      if (error) dbFail(error, '앱 접수 고치기');
    }),
  );
}

/** 앱 목록 받기('main') — 창 읽기 → 확인 읽기 → 반영. 읽기가 하나라도 실패하면 아무것도 안 씀 */
async function runAppMain(sb: Supa, force: boolean, nowMs: number, trigger: ItasImportTrigger): Promise<PartOutcome> {
  const claim = await claimStateRow(sb, 'main', force ? CLAIM_MAIN_FORCE_MS : CLAIM_MAIN_MS, nowMs);
  if (claim.kind === 'skipped') return { part: { state: 'skipped' }, touched: false };
  const failed = async (code: ItasSourceErrorCode, error: string): Promise<PartOutcome> => {
    console.warn(`[itas-import] 앱 받기 실패 ${code} (${trigger})`);
    await recordFail(sb, 'main', code, error);
    return { part: { state: 'failed', code, error }, touched: false };
  };
  if (!itasSourceReady()) return failed('no_key', 'CS 앱 연결 키가 아직 없어요 — 개발 담당에게 알려 주세요');

  const nowIso = new Date(nowMs).toISOString();
  const today = kstYmd(nowMs);
  const lastDeep = claim.row.last_deep_at ? kstYmdOf(claim.row.last_deep_at) : '';
  const deep = lastDeep !== today;
  const since = shiftYmd(today, -(deep ? APP_DEEP_DAYS : APP_NORMAL_DAYS));
  const win = await fetchItasWindow({ since, openSince: deep ? null : shiftYmd(today, -APP_DEEP_DAYS) });
  if (!win.ok) return failed(win.code, win.error);

  // J7: deep 창이 0줄인데 우리 쪽에 90일 안 앱 접수가 있으면 — 권한이 빈 결과를 준 것으로 봄
  if (deep && win.rows.length === 0) {
    const c = await sb
      .from(ITAS_TICKETS_TABLE)
      .select('id', { count: 'exact', head: true })
      .not('app_key', 'is', null)
      .gte('receipt_date', since);
    if (c.error) dbFail(c.error, '앱 접수 세기');
    if ((c.count ?? 0) > 0) return failed('bad_shape', 'CS 앱에서 받은 접수가 0건이에요(전에 받은 건이 있는데) — 권한이 바뀌었는지 확인이 필요해요. 아무것도 바꾸지 않았어요');
  }

  // 확인 읽기 대상(J5): 앱 열쇠 있고 CS 기준 안 끝났고 지움·IT 아님·흡수됨 아니고 접수 120일 안인데 이번 창에 안 온 것
  const windowKeys = new Set(win.rows.map((r) => r.key));
  const openRes = await sb
    .from(ITAS_TICKETS_TABLE)
    .select('app_key')
    .not('app_key', 'is', null)
    .eq('cs_done', false)
    .eq('cs_deleted', false)
    .eq('cs_not_it', false)
    .is('merged_into', null)
    .gte('received_at', new Date(nowMs - RECHECK_DAYS * 86_400_000).toISOString())
    .order('received_at', { ascending: false })
    .range(0, 999);
  if (openRes.error) dbFail(openRes.error, '확인 읽기 대상');
  const recheckKeys = ((openRes.data ?? []) as { app_key: string }[])
    .map((r) => r.app_key)
    .filter((k) => !windowKeys.has(k))
    .slice(0, RECHECK_MAX);

  let reRows: ItasFeedRow[] = [];
  let missing: string[] = [];
  let reBad = 0;
  if (recheckKeys.length > 0) {
    const re = await fetchItasByKeys(recheckKeys);
    if (!re.ok) return failed(re.code, re.error);
    // J7: 3개 이상 물었는데 하나도 안 옴 — 권한이 빈 결과를 준 것으로 보고 아무것도 표시하지 않음
    if (recheckKeys.length >= 3 && re.rows.length === 0 && re.badShape === 0 && re.missing.length >= recheckKeys.length) {
      return failed('bad_shape', 'CS 앱에서 다시 읽은 접수가 하나도 안 왔어요 — 권한이 바뀌었는지 확인이 필요해요. 아무것도 바꾸지 않았어요');
    }
    reRows = re.rows;
    missing = re.missing;
    reBad = re.badShape;
  }

  const counts = zeroCounts();
  counts.fetched = win.rows.length + reRows.length;
  counts.rechecked = recheckKeys.length;
  counts.badShape = win.badShape + reBad;
  await applyAppRows(sb, [...win.rows, ...reRows], missing, counts, nowIso);

  // deep 때만 받은 줄 전부의 last_seen_at 한 번에(평소엔 바뀐 줄만 씀)
  if (deep) {
    for (const part of chunks([...windowKeys], KEY_CHUNK)) {
      const { error } = await sb.from(ITAS_TICKETS_TABLE).update({ last_seen_at: nowIso }).in('app_key', part);
      if (error) dbFail(error, '앱 접수 본 때');
    }
  }

  const bad = counts.badShape > 0;
  await recordSuccess(sb, 'main', {
    deep,
    nowIso,
    counts,
    errorCode: bad ? 'bad_shape' : null,
    error: bad ? `${counts.badShape}건은 모양이 달라 건너뛰었어요` : '',
  });
  return { part: { state: 'done', deep, counts }, touched: deep || counts.created + counts.changed > 0 };
}

/** 앱 한 건 받기('one' — 상세 화면). 시트만 줄·없는 접수면 할 일 없음(done 0건) */
async function runAppOne(sb: Supa, ticketId: string, nowMs: number): Promise<PartOutcome> {
  const done0: PartOutcome = { part: { state: 'done', deep: false, counts: zeroCounts() }, touched: false };
  const first = await sb.from(ITAS_TICKETS_TABLE).select('id, app_key, merged_into').eq('id', ticketId).maybeSingle();
  if (first.error) dbFail(first.error, '한 건 읽기');
  let row = first.data as { id: string; app_key: string | null; merged_into: string | null } | null;
  if (row?.merged_into) {
    const next = await sb.from(ITAS_TICKETS_TABLE).select('id, app_key, merged_into').eq('id', row.merged_into).maybeSingle();
    if (next.error) dbFail(next.error, '한 건 읽기(남은 줄)');
    row = next.data as typeof row;
  }
  if (!row?.app_key) return done0;

  const claim = await claimStateRow(sb, 'one', CLAIM_ONE_MS, nowMs);
  if (claim.kind === 'skipped') return { part: { state: 'skipped' }, touched: false };
  const failed = async (code: ItasSourceErrorCode, error: string): Promise<PartOutcome> => {
    console.warn(`[itas-import] 한 건 받기 실패 ${code}`);
    await recordFail(sb, 'one', code, error);
    return { part: { state: 'failed', code, error }, touched: false };
  };
  if (!itasSourceReady()) return failed('no_key', 'CS 앱 연결 키가 아직 없어요 — 개발 담당에게 알려 주세요');
  const got = await fetchItasByKeys([row.app_key]);
  if (!got.ok) return failed(got.code, got.error);

  const nowIso = new Date(nowMs).toISOString();
  const counts = zeroCounts();
  counts.fetched = got.rows.length;
  counts.rechecked = 1;
  counts.badShape = got.badShape;
  await applyAppRows(sb, got.rows, got.missing, counts, nowIso);
  await recordSuccess(sb, 'one', { deep: false, nowIso, counts, errorCode: null, error: '' });
  return { part: { state: 'done', deep: false, counts }, touched: counts.created + counts.changed > 0 };
}

// ───────── 시트 갈래 ─────────

type SheetExisting = {
  id: string;
  app_key: string | null;
  sheet_key: string;
  sheet_fp: string;
  sheet_hash: string;
  sheet_row_no: number | null;
  sheet_gone: boolean;
  cs_done: boolean;
  cs_state: string;
  cs_handling: unknown;
};
const SHEET_EXISTING_COLS = 'id, app_key, sheet_key, sheet_fp, sheet_hash, sheet_row_no, sheet_gone, cs_done, cs_state, cs_handling';

/** 'IT AS접수' 시트 받기('sheet') — 5분 차례(🔄 30초), 그날 첫 번은 4개월(deep) */
async function runSheet(sb: Supa, force: boolean, nowMs: number, trigger: ItasImportTrigger): Promise<PartOutcome> {
  const claim = await claimStateRow(sb, 'sheet', force ? CLAIM_SHEET_FORCE_MS : CLAIM_SHEET_MS, nowMs);
  if (claim.kind === 'skipped') return { part: { state: 'skipped' }, touched: false };
  const failed = async (code: ItasSheetErrorCode, error: string): Promise<PartOutcome> => {
    console.warn(`[itas-import] 시트 받기 실패 ${code} (${trigger})`);
    await recordFail(sb, 'sheet', code, error);
    return { part: { state: 'failed', code, error }, touched: false };
  };
  if (!itasSheetReady()) return failed('no_key', '구글 서비스계정이 설정되지 않았어요 — 개발 담당에게 알려 주세요');

  const nowIso = new Date(nowMs).toISOString();
  const today = kstYmd(nowMs);
  const lastDeep = claim.row.last_deep_at ? kstYmdOf(claim.row.last_deep_at) : '';
  const deep = lastDeep !== today;
  const months = recentMonths(today, deep ? SHEET_DEEP_MONTHS : SHEET_NORMAL_MONTHS);
  const prevCounts = isObj(claim.row.last_counts) ? claim.row.last_counts : {};
  const prevDeepRows = typeof prevCounts.deepRows === 'number' && Number.isFinite(prevCounts.deepRows) ? prevCounts.deepRows : null;

  const got = await fetchItasSheet({ months });
  if (!got.ok) return failed(got.code, got.error);

  const counts = zeroCounts();
  counts.fetched = got.rows.length;
  counts.dup = got.dup;
  counts.shifted = got.shifted;
  counts.badShape = got.badShape;

  // 넣을 수 있는 줄만(열쇠·날짜)
  const prepared: Array<{ row: ItasSheetRow; t: NonNullable<ReturnType<typeof ticketFromSheet>>; hash: string }> = [];
  for (const row of got.rows) {
    const t = ticketFromSheet(row);
    if (!t) {
      counts.badShape += 1;
      continue;
    }
    prepared.push({ row, t, hash: sha256(sheetHashInput(row)) });
  }
  const readKeys = new Set(prepared.map((p) => p.row.key));

  // 있는 줄(열쇠로)
  const existing = new Map<string, SheetExisting>();
  for (const part of chunks([...readKeys], KEY_CHUNK)) {
    const { data, error } = await sb.from(ITAS_TICKETS_TABLE).select(SHEET_EXISTING_COLS).in('sheet_key', part);
    if (error) dbFail(error, '시트 접수 읽기');
    for (const r of (data ?? []) as SheetExisting[]) existing.set(r.sheet_key, r);
  }

  // K8: 처음 보는 열쇠 → 같은 지문의 기존 시트 접수(흡수 안 된 줄)가 딱 하나이고 그 열쇠가 이번 읽기에 없으면 그 줄의 열쇠만 바꿈
  const unknown = prepared.filter((p) => !existing.has(p.row.key) && p.t.sheet.sheet_fp !== '');
  const byFp = new Map<string, SheetExisting[]>();
  for (const part of chunks([...new Set(unknown.map((p) => p.t.sheet.sheet_fp))], KEY_CHUNK)) {
    const { data, error } = await sb
      .from(ITAS_TICKETS_TABLE)
      .select(SHEET_EXISTING_COLS)
      .in('sheet_fp', part)
      .is('merged_into', null)
      .not('sheet_key', 'is', null);
    if (error) dbFail(error, '시트 지문 찾기');
    for (const r of (data ?? []) as SheetExisting[]) {
      const list = byFp.get(r.sheet_fp) ?? [];
      list.push(r);
      byFp.set(r.sheet_fp, list);
    }
  }
  const rekeyOf = new Map<string, SheetExisting>(); // 새 열쇠 → 열쇠를 바꿀 기존 줄
  const usedRekey = new Set<string>();
  let ambiguous = 0;
  for (const p of unknown) {
    const cands = byFp.get(p.t.sheet.sheet_fp) ?? [];
    if (cands.length === 1 && !readKeys.has(cands[0].sheet_key) && !usedRekey.has(cands[0].id)) {
      rekeyOf.set(p.row.key, cands[0]);
      usedRekey.add(cands[0].id);
    } else if (cands.length >= 2) ambiguous += 1;
  }
  if (ambiguous > 0) console.warn(`[itas-import] 시트 지문 겹침 ${ambiguous}건 — 새 줄로 둠(rekey_ambiguous)`);

  const inserts: Json[] = [];
  const updates: Array<{ id: string; oldKey: string; patch: Json; mergedFill: boolean; ex: SheetExisting; content: ContentCols }> = [];
  const rowNoOnly: Array<{ id: string; rowNo: number | null }> = [];
  const flagOnly: Array<{ id: string; patch: Json }> = [];
  for (const { row, t, hash } of prepared) {
    const rekey = rekeyOf.get(row.key);
    const ex = existing.get(row.key) ?? rekey;
    if (!ex) {
      inserts.push({
        ...t.sheet,
        ...t.content,
        summary: summaryOf(t.content.title, t.content.symptom),
        received_at: t.received_at,
        receipt_date: t.receipt_date,
        sheet_hash: hash,
        cs_done: csDoneOf('', null, t.sheet.sheet_handling),
        changed_at: nowIso,
        last_seen_at: nowIso,
      });
      continue;
    }
    const csDone = csDoneOf(ex.cs_state, ex.app_key ? csHandlingOf(ex.cs_handling) : null, t.sheet.sheet_handling);
    if (!rekey && ex.sheet_hash === hash && !ex.sheet_gone) {
      counts.same += 1;
      if (ex.sheet_row_no !== t.sheet.sheet_row_no) rowNoOnly.push({ id: ex.id, rowNo: t.sheet.sheet_row_no });
      if (ex.cs_done !== csDone) flagOnly.push({ id: ex.id, patch: { cs_done: csDone } });
      continue;
    }
    const patch: Json = {
      ...(rekey ? { sheet_key: row.key } : {}),
      sheet_fp: t.sheet.sheet_fp,
      sheet_row_no: t.sheet.sheet_row_no,
      sheet_handling: t.sheet.sheet_handling,
      sheet_gone: false,
      sheet_hash: hash,
      cs_done: csDone,
      changed_at: nowIso,
      last_seen_at: nowIso,
    };
    if (!ex.app_key) {
      Object.assign(patch, t.content, {
        summary: summaryOf(t.content.title, t.content.symptom),
        received_at: t.received_at,
        receipt_date: t.receipt_date,
      });
    }
    updates.push({ id: ex.id, oldKey: ex.sheet_key, patch, mergedFill: !!ex.app_key, ex, content: t.content });
    if (rekey) counts.rekeyed += 1;
    else counts.changed += 1;
  }

  // 합친 줄(앱 열쇠도 있음)은 빈 내용 칸만 시트 값으로 — 지금 내용 칸을 읽어서
  const mergedIds = updates.filter((u) => u.mergedFill).map((u) => u.id);
  const contentOf = new Map<string, Partial<ContentCols>>();
  for (const part of chunks(mergedIds, ID_CHUNK)) {
    const { data, error } = await sb.from(ITAS_TICKETS_TABLE).select(`id, ${CONTENT_COLS.join(', ')}`).in('id', part);
    if (error) dbFail(error, '합친 줄 내용 읽기');
    for (const r of (data ?? []) as unknown as Array<{ id: string } & Partial<ContentCols>>) contentOf.set(r.id, r);
  }
  for (const u of updates) {
    if (!u.mergedFill) continue;
    const cur = contentOf.get(u.id) ?? {};
    const fill = fillEmpty(cur, u.content);
    Object.assign(u.patch, fill);
    if (fill.symptom !== undefined) u.patch.summary = summaryOf(cur.title ?? '', fill.symptom);
  }

  for (const part of chunks(inserts, WRITE_CHUNK)) {
    const { data, error } = await sb
      .from(ITAS_TICKETS_TABLE)
      .upsert(part, { onConflict: 'sheet_key', ignoreDuplicates: true })
      .select('id');
    if (error) dbFail(error, '시트 접수 새 줄');
    counts.created += (data ?? []).length;
  }
  await runLimited(
    updates.map((u) => async () => {
      // 열쇠 조건: 그 사이 흡수됐거나(열쇠가 빔) 열쇠가 바뀐 줄은 안 고침
      const { error } = await sb.from(ITAS_TICKETS_TABLE).update(u.patch).eq('id', u.id).eq('sheet_key', u.oldKey).is('merged_into', null);
      if (error) dbFail(error, '시트 접수 고치기');
    }),
  );
  await runLimited(
    [
      ...flagOnly.map((f) => async () => {
        const { error } = await sb.from(ITAS_TICKETS_TABLE).update(f.patch).eq('id', f.id).is('merged_into', null);
        if (error) dbFail(error, '시트 접수 끝남 표시');
      }),
      ...rowNoOnly.slice(0, ROWNO_MAX).map((r) => async () => {
        const { error } = await sb.from(ITAS_TICKETS_TABLE).update({ sheet_row_no: r.rowNo }).eq('id', r.id).is('merged_into', null);
        if (error) dbFail(error, '시트 줄 번호');
      }),
    ],
    PARALLEL * 2,
  );

  // K9: deep 이 성공했고 줄 수가 지난 deep 의 절반 이상일 때만 — 그 기간인데 안 나온 시트 열쇠 → 사라짐 표시(지우지 않음)
  if (deep && prevDeepRows !== null && prevDeepRows > 0 && got.rows.length >= prevDeepRows / 2) {
    const goneIds: string[] = [];
    for (const yymm of months) {
      const ym = monthOfYymm(yymm);
      if (!ym) continue;
      const list = await readAllPages<{ id: string; sheet_key: string; sheet_gone: boolean }>(
        (from, to) =>
          sb
            .from(ITAS_TICKETS_TABLE)
            .select('id, sheet_key, sheet_gone')
            .like('sheet_key', `sheet:${ym}:%`)
            .is('merged_into', null)
            .order('id')
            .range(from, to),
        '시트 사라짐 찾기',
      );
      for (const r of list) if (!r.sheet_gone && !readKeys.has(r.sheet_key)) goneIds.push(r.id);
    }
    for (const part of chunks(goneIds, ID_CHUNK)) {
      const { error } = await sb.from(ITAS_TICKETS_TABLE).update({ sheet_gone: true, changed_at: nowIso }).in('id', part);
      if (error) dbFail(error, '시트 사라짐 표시');
    }
    counts.deleted += goneIds.length;
  }
  if (deep) {
    for (const part of chunks([...readKeys], KEY_CHUNK)) {
      const { error } = await sb.from(ITAS_TICKETS_TABLE).update({ last_seen_at: nowIso }).in('sheet_key', part);
      if (error) dbFail(error, '시트 접수 본 때');
    }
  }

  const deepRows = deep ? got.rows.length : prevDeepRows;
  const bad = counts.badShape > 0;
  await recordSuccess(sb, 'sheet', {
    deep,
    nowIso,
    counts: { ...counts, ...(deepRows !== null ? { deepRows } : {}) },
    errorCode: bad ? 'bad_shape' : null,
    error: bad ? `${counts.badShape}줄은 날짜·열쇠를 못 읽어 건너뛰었어요` : '',
  });
  return { part: { state: 'done', deep, counts }, touched: deep || counts.created + counts.changed + counts.rekeyed > 0 };
}

// ───────── 같은 접수 합치기(K12~K14) ─────────

const MERGE_COLS = [
  'id',
  'app_key',
  'sheet_key',
  'merged_into',
  'has_work',
  'via',
  'app_hash',
  'cs_type',
  'hanjo',
  'paid',
  'notes',
  'photos',
  'photo_count',
  'cs_state',
  'cs_handling',
  'cs_sheet_row',
  'cs_deleted',
  'cs_not_it',
  'received_at',
  'receipt_date',
  'sheet_fp',
  'sheet_row_no',
  'sheet_handling',
  'sheet_hash',
  'sheet_gone',
  ...CONTENT_COLS,
].join(', ');
type MergeRow = Json & {
  id: string;
  app_key: string | null;
  sheet_key: string | null;
  merged_into: string | null;
  has_work: boolean;
};

function contentFrom(r: Json): ContentCols {
  const out = {} as ContentCols;
  for (const c of CONTENT_COLS) out[c] = str(r[c]);
  return out;
}

/**
 * 한 짝 합치기. ① 흡수될 줄: 열쇠 비우기 + merged_into + link_rule + linked_at 을 한 번에(처리 기록 없음·흡수 안 됨 조건 — 0줄이면 건너뜀, hash 는 남김)
 * → ② 남은 줄: 흡수된 쪽 열쇠·칸 + 합친 내용(앱 먼저) — 실패하면 ① 을 되돌림. 돌려주는 값: 합쳤으면 true.
 */
async function mergePair(sb: Supa, keepId: string, absorbId: string, rule: 'time' | 'asset', nowIso: string): Promise<boolean> {
  const { data, error } = await sb.from(ITAS_TICKETS_TABLE).select(MERGE_COLS).in('id', [keepId, absorbId]);
  if (error) {
    console.warn(`[itas-import] 합치기 읽기 실패(${error.code ?? '?'})`);
    return false;
  }
  const rows = (data ?? []) as unknown as MergeRow[];
  const keep = rows.find((r) => r.id === keepId);
  const absorb = rows.find((r) => r.id === absorbId);
  if (!keep || !absorb || keep.merged_into || absorb.merged_into || absorb.has_work) return false;
  const keepIsApp = !!keep.app_key && !keep.sheet_key && !!absorb.sheet_key && !absorb.app_key;
  const keepIsSheet = !!keep.sheet_key && !keep.app_key && !!absorb.app_key && !absorb.sheet_key;
  if (!keepIsApp && !keepIsSheet) return false;
  const appRow = keepIsApp ? keep : absorb;
  const sheetRow = keepIsApp ? absorb : keep;

  // ① 흡수될 줄 — 열쇠만 비움(app_hash·sheet_hash 는 남김 — 되돌릴 때 줄 종류 확인용)
  const a = await sb
    .from(ITAS_TICKETS_TABLE)
    .update({ app_key: null, sheet_key: null, merged_into: keepId, link_rule: rule, linked_at: nowIso })
    .eq('id', absorbId)
    .eq('has_work', false)
    .is('merged_into', null)
    .select('id');
  if (a.error) {
    console.warn(`[itas-import] 합치기 ①(흡수) 실패(${a.error.code ?? '?'})`);
    return false;
  }
  if ((a.data ?? []).length !== 1) return false; // 그 사이 누가 열었음 — 이번엔 건너뜀

  // ② 남은 줄
  const content = mergedDisplay(contentFrom(appRow), contentFrom(sheetRow));
  const sideCols: Json = keepIsApp
    ? {
        sheet_key: absorb.sheet_key,
        sheet_fp: absorb.sheet_fp,
        sheet_row_no: absorb.sheet_row_no,
        sheet_handling: absorb.sheet_handling,
        sheet_hash: absorb.sheet_hash,
        sheet_gone: absorb.sheet_gone,
      }
    : {
        app_key: absorb.app_key,
        via: absorb.via,
        app_hash: absorb.app_hash,
        cs_type: absorb.cs_type,
        hanjo: absorb.hanjo,
        paid: absorb.paid,
        notes: absorb.notes,
        photos: absorb.photos,
        photo_count: absorb.photo_count,
        cs_state: absorb.cs_state,
        cs_handling: absorb.cs_handling,
        cs_sheet_row: absorb.cs_sheet_row,
        cs_deleted: absorb.cs_deleted,
        cs_not_it: absorb.cs_not_it,
        received_at: absorb.received_at,
        receipt_date: absorb.receipt_date,
      };
  const k = await sb
    .from(ITAS_TICKETS_TABLE)
    .update({
      ...sideCols,
      ...content,
      summary: summaryOf(content.title, content.symptom),
      cs_done: csDoneOf(str(appRow.cs_state), csHandlingOf(appRow.cs_handling), sheetHandlingOf(sheetRow.sheet_handling)),
      link_rule: rule,
      linked_at: nowIso,
      changed_at: nowIso,
    })
    .eq('id', keepId)
    .is('merged_into', null)
    .select('id');
  if (!k.error && (k.data ?? []).length === 1) return true;

  // ② 실패 → ① 되돌림(열쇠를 흡수될 줄에 다시)
  console.warn(`[itas-import] 합치기 ②(남은 줄) 실패(${k.error?.code ?? '0줄'}) — 되돌림`);
  const back = await sb
    .from(ITAS_TICKETS_TABLE)
    .update({
      ...(keepIsApp ? { sheet_key: absorb.sheet_key } : { app_key: absorb.app_key }),
      merged_into: null,
      link_rule: '',
      linked_at: null,
    })
    .eq('id', absorbId)
    .eq('merged_into', keepId);
  if (back.error) console.warn(`[itas-import] 합치기 되돌리기 실패(${back.error.code ?? '?'}) — 흡수된 줄이 남은 줄을 가리킨 채로 남음`);
  return false;
}

/** 최근 14일 안 앱만 줄 ↔ 시트만 줄을 확실할 때만 합침. 돌려주는 값 = 합친 수 */
async function runLink(sb: Supa, nowMs: number): Promise<number> {
  const since = shiftYmd(kstYmd(nowMs), -LINK_DAYS);
  type Cand = {
    id: string;
    app_key: string | null;
    sheet_key: string | null;
    received_at: string;
    receipt_date: string;
    vendor: string;
    asset_no: string;
    serial: string;
    has_work: boolean;
    cs_deleted: boolean;
    cs_not_it: boolean;
    sheet_gone: boolean;
  };
  const rows = await readAllPages<Cand>(
    (from, to) =>
      sb
        .from(ITAS_TICKETS_TABLE)
        .select('id, app_key, sheet_key, received_at, receipt_date, vendor, asset_no, serial, has_work, cs_deleted, cs_not_it, sheet_gone')
        .is('merged_into', null)
        .gte('receipt_date', since)
        .or('app_key.is.null,sheet_key.is.null')
        .order('id')
        .range(from, to),
    '합치기 후보',
    5000,
  );
  const cand = (r: Cand, side: 'app' | 'sheet'): LinkCand => ({
    id: r.id,
    side,
    date: r.receipt_date,
    time: linkTimeOf(side, r.received_at),
    vendor: r.vendor,
    asset: r.asset_no,
    serial: r.serial,
    hasWork: r.has_work,
  });
  // 앱에서 지운·IT 아닌 접수, 시트에서 사라진 줄은 합치지 않음(합치면 살아 있는 쪽까지 숨겨짐)
  const app = rows.filter((r) => r.app_key && !r.sheet_key && !r.cs_deleted && !r.cs_not_it).map((r) => cand(r, 'app'));
  const sheet = rows.filter((r) => r.sheet_key && !r.app_key && !r.sheet_gone).map((r) => cand(r, 'sheet'));
  if (app.length === 0 || sheet.length === 0) return 0;
  const nowIso = new Date(nowMs).toISOString();
  let linked = 0;
  for (const p of matchCases(app, sheet)) {
    if (await mergePair(sb, p.keepId, p.absorbId, p.rule, nowIso)) linked += 1;
  }
  if (linked > 0) console.warn(`[itas-import] 같은 접수 합침 ${linked}건`);
  return linked;
}

// ───────── 바깥 ─────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 가져오기 한 번. ticketId 가 있으면(상세 화면) 앱은 그 접수 한 건, 시트는 차례가 됐을 때만(🔄 강제 없음).
 * 두 갈래는 동시에 돌고, 둘 다 끝난 뒤 합치기. 우리 표 쓰기 실패(DB)는 ok:false — 한 갈래만 실패해도 이번 결과는 db_error.
 */
export async function runItasImport(opts: { trigger: ItasImportTrigger; force?: boolean; ticketId?: string }): Promise<ItasImportResult> {
  if (!isSupabaseConfigured()) return { ok: false, code: 'db_error', error: 'Supabase 설정이 필요해요' };
  if (opts.ticketId !== undefined && !UUID_RE.test(opts.ticketId)) {
    return { ok: false, code: 'db_error', error: '접수 번호가 올바르지 않아요' };
  }
  const sb = createAdminClient();
  const nowMs = Date.now();
  const force = opts.ticketId === undefined && opts.force === true;
  const settle = async (p: Promise<PartOutcome>): Promise<PartOutcome | DbFailure> => {
    try {
      return await p;
    } catch (err) {
      if (err instanceof DbFailure) return err;
      console.warn(`[itas-import] 예외(${err instanceof Error ? err.name : '?'})`);
      return new DbFailure('db_error', 'exception');
    }
  };
  const [app, sheet] = await Promise.all([
    settle(opts.ticketId ? runAppOne(sb, opts.ticketId.toLowerCase(), nowMs) : runAppMain(sb, force, nowMs, opts.trigger)),
    settle(runSheet(sb, force, nowMs, opts.trigger)),
  ]);
  const dbErr = app instanceof DbFailure ? app : sheet instanceof DbFailure ? sheet : null;
  if (dbErr) return { ok: false, code: dbErr.kind, error: dbText(dbErr) };
  const a = app as PartOutcome;
  const s = sheet as PartOutcome;

  let linked = 0;
  if (a.touched || s.touched) {
    try {
      linked = await runLink(sb, nowMs);
    } catch (err) {
      // 합치기는 다음 받기 때 다시 함 — 받은 결과는 그대로 돌려주고 로그만(code)
      if (!(err instanceof DbFailure)) console.warn(`[itas-import] 합치기 예외(${err instanceof Error ? err.name : '?'})`);
    }
  }
  const st = await readItasImportState();
  return {
    ok: true,
    app: a.part,
    sheet: s.part,
    linked,
    lastSuccessAt: { app: st?.app?.lastSuccessAt ?? null, sheet: st?.sheet?.lastSuccessAt ?? null },
  };
}

/** 배포 뒤 확인용 — 우리 표에 아무것도 안 씀, 값 없이 건수·칸 이름·머리 이름만 */
export async function runItasDiag(): Promise<{
  app: { ok: boolean; code?: string; fetched: number; it: number; anyRows: number; columns: string[] };
  sheet: { ok: boolean; code?: string; rows: number; headers: string[] };
}> {
  const today = kstYmd(Date.now());
  const [app, sheetGot] = await Promise.all([
    diagItasSource(shiftYmd(today, -30)),
    itasSheetReady() ? fetchItasSheet({ months: recentMonths(today, SHEET_NORMAL_MONTHS) }) : Promise.resolve(null),
  ]);
  const sheet = !sheetGot
    ? { ok: false, code: 'no_key', rows: 0, headers: [] as string[] }
    : sheetGot.ok
      ? { ok: true, rows: sheetGot.rows.length, headers: sheetGot.headers }
      : { ok: false, code: sheetGot.code, rows: 0, headers: [] as string[] };
  return { app, sheet };
}
