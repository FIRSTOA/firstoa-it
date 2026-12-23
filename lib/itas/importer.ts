import 'server-only';
import { createHash } from 'node:crypto';
import { createAdminClient, isSupabaseConfigured, ITAS_IMPORT_STATE_TABLE, ITAS_TICKETS_TABLE } from '@/lib/supabase/server';
import { ITAS_FEED_SOURCE, ITAS_KEY_FRESH_MS, ITAS_LEDGER_SHEET_ENABLED } from './config';
import { csLinkPlan, feedLinkPairs, matchCases, windowSheetMatch, type CsLinkAction, type FeedLinkRow, type LinkCand, type WindowTicketLite } from './link';
import {
  appHashInput,
  cleanWindowHandling,
  CONTENT_COLS,
  csDoneStored,
  fillEmpty,
  filledOnly,
  isSeqSheetKey,
  kstYmd,
  kstYmdOf,
  linkTimeOf,
  mergeContent,
  mergedDisplay,
  mergeKnownHandling,
  monthOfYymm,
  recentMonths,
  sheetHashInput,
  shiftYmd,
  storedCsHandlingJson,
  storedCsHandlingOf,
  summaryOf,
  ticketFromApp,
  ticketFromSheet,
  ticketFromWindow,
  windowHashInput,
  withoutContacts,
  type ContentCols,
  type WindowTicket,
} from './normalize';
import { csDoneOf } from './rules';
import { sheetFp } from './sheetRow';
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
  ItasWindowErrorCode,
  ItasWindowRow,
  SheetHandling,
  WindowHandling,
} from './types';
import { diagWindow, fetchWindowKey, fetchWindowList, itasWindowReady, windowFailText, type WindowDiag } from './window';

/*
 * ITAS 가져오기(설계 「①' 읽기만」 J5~J14 · K5~K16). 이 파일은 접수 사본(it_itas_tickets)과 상태 표(it_itas_import_state)만 읽고 씀.
 * IT 처리 기록 표는 import 도 하지 않음(I6). 접수 줄의 처리 기록 표시 칸은 읽기·조건으로만 쓰고 값으로는 절대 안 씀(화면만 씀 — K14).
 * CS·시트에는 아무것도 안 씀(source.ts·sheetSource.ts·window.ts 의 받기만 부름 — 돌려쓰기 R2 는 push.ts 만).
 *
 * 한 번 부르면 두 갈래를 따로 차지해 동시에 돎(상태 표 줄마다 조건부 차지 — 한쪽이 실패·건너뛰어도 다른 쪽은 함):
 *   앱 'main' 100초(🔄 10초) · 앱 한 건 'one' 3초 · 시트 'sheet' 280초(🔄 30초). 끝에 최근 14일 안 같은 접수 합치기(K12~K14).
 * 실패면 그 갈래는 우리 표에 아무것도 안 씀(상태 표 last_error_code·쉬운 말만). 로그·응답·상태 표엔 code·건수만(값·업체·연락처 없음).
 *
 * ② 받는 길 스위치(config.ts ITAS_FEED_SOURCE — 설계 docs/tasks/2026-12-10-itas-window.md M6·M7·M19, 검사실 C11):
 *   'direct' = 위 그대로(CS DB 공개 키 읽기 — source.ts 를 부르는 곳은 runAppMain·runAppOne·runItasDiag 의 direct 분기 안뿐).
 *             새 칸(cs_sheet_key)은 select·쓰기에 안 넣음(A2 전 DB 에서도 그대로 돎).
 *   'feed'   = CS 창구(window.ts)로 앱 줄 + 원격 탭 줄('main'·'one' 같은 상태 줄). 공개 키 읽기 0번, 창구가 실패해도 direct 로 되돌아가지 않음.
 *             열쇠로 먼저 이음(M16~M18). 그 뒤 열쇠로 안 이어진 누적 사본·원격 탭 줄은 runFeedLink(같은 규칙 matchCases — 2026-12-10 M19 고침).
 *             A2 전(칸 없음)이면 원격 탭 줄은 건너뛰고 앱 줄만(needSql), runFeedLink 도 안 함.
 *   누적 시트 받기(runSheet)는 두 길 모두 돎(Q2). 'feed' 에선 창구 열쇠로 이어진 접수에 누적 열쇠를 붙이고, 내용은 빈 칸만 채움(M46).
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
// 'direct' 합치기 범위(12-10 사용자 결정 "정리함"): 보통 = 목록 기본 30일, 그날 첫 넓은 받기 뒤 한 번 = 90일(앞 받기 창과 같은 폭)
const LINK_DAYS = 30;
const LINK_DEEP_DAYS = 90;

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
  return {
    fetched: 0,
    created: 0,
    changed: 0,
    same: 0,
    deleted: 0,
    notIt: 0,
    rechecked: 0,
    rekeyed: 0,
    dup: 0,
    shifted: 0,
    badShape: 0,
    linkMismatch: 0,
    needSql: 0,
  };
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
    return {
      app: stateRowOf(rows.find((r) => r.id === 'main')),
      sheet: stateRowOf(rows.find((r) => r.id === 'sheet')),
      via: ITAS_FEED_SOURCE,
    };
  } catch {
    console.warn('[itas-import] 상태 읽기 예외');
    return null;
  }
}

// ───────── 앱 갈래 ─────────

/** linked = 'feed' 갈래가 CS 잇기(M18)·같은 열쇠 두 줄 고치기로 합친 수('direct' 는 runLink 가 따로 셈) */
type PartOutcome = { part: ItasPartResult; touched: boolean; linked?: number };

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
  // C11 — CS DB 공개 키 읽기는 'direct' 에서만(부르는 쪽도 나눠 부르지만 한 번 더 막음)
  if (ITAS_FEED_SOURCE !== 'direct') return { part: { state: 'skipped' }, touched: false };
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
  // C11 — CS DB 공개 키 읽기는 'direct' 에서만
  if (ITAS_FEED_SOURCE !== 'direct') return { part: { state: 'skipped' }, touched: false };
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
  sheet_key: string | null; // 창구 열쇠로 찾은 줄(누적 열쇠 붙이기 전)만 null
  cs_sheet_key?: string | null; // 'feed' + A2 뒤에만 읽음
  sheet_fp: string;
  sheet_hash: string;
  sheet_row_no: number | null;
  sheet_gone: boolean;
  cs_done: boolean;
  cs_state: string;
  cs_handling: unknown;
};
const SHEET_EXISTING_COLS = 'id, app_key, sheet_key, sheet_fp, sheet_hash, sheet_row_no, sheet_gone, cs_done, cs_state, cs_handling';

/**
 * 'IT AS접수' 시트 받기('sheet') — 5분 차례(🔄 30초), 그날 첫 번은 4개월(deep).
 * mode.feed && mode.hasCs(창구 + A2 뒤)일 때만 설계 §5-3: 처음 보는 누적 열쇠를 ⓐ 누적 열쇠 없고 창구 열쇠가 같은 글자인 접수
 * ⓑ (K8 다음) 같은 지문이고 누적 열쇠 없는 창구 접수 딱 하나 에 붙이고, 창구 열쇠가 있는 접수는 빈 내용 칸만 채움(M46).
 * 'direct' 에선 예전 그대로(새 칸 select 안 함).
 */
async function runSheet(
  sb: Supa,
  force: boolean,
  nowMs: number,
  trigger: ItasImportTrigger,
  mode: { feed: boolean; hasCs: boolean },
): Promise<PartOutcome> {
  const cs = mode.feed && mode.hasCs;
  const existingCols = cs ? `${SHEET_EXISTING_COLS}, cs_sheet_key` : SHEET_EXISTING_COLS;
  const claim = await claimStateRow(sb, 'sheet', force ? CLAIM_SHEET_FORCE_MS : CLAIM_SHEET_MS, nowMs);
  if (claim.kind === 'skipped') return { part: { state: 'skipped' }, touched: false };
  const failed = async (code: ItasSheetErrorCode, error: string): Promise<PartOutcome> => {
    console.warn(`[itas-import] 시트 받기 실패 ${code} (${trigger})`);
    await recordFail(sb, 'sheet', code, error);
    return { part: { state: 'failed', code, error }, touched: false };
  };
  if (!itasSheetReady()) return failed('no_key', '구글 서비스계정 또는 IT AS접수 시트 설정이 없어요 — 개발 담당에게 알려 주세요');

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
    const { data, error } = await sb.from(ITAS_TICKETS_TABLE).select(existingCols).in('sheet_key', part);
    if (error) dbFail(error, '시트 접수 읽기');
    for (const r of (data ?? []) as unknown as SheetExisting[]) if (r.sheet_key) existing.set(r.sheet_key, r);
  }

  // §5-3 ⓐ('feed' + A2 뒤): 처음 보는 누적 열쇠 → 누적 열쇠 없고 창구 열쇠가 같은 글자인 접수에 누적 열쇠를 붙임
  const attachOf = new Map<string, SheetExisting>(); // 누적 열쇠 → 그 열쇠를 붙일 창구 접수
  const usedAttach = new Set<string>();
  if (cs) {
    const want = prepared.filter((p) => !existing.has(p.row.key)).map((p) => p.row.key);
    for (const part of chunks(want, KEY_CHUNK)) {
      const { data, error } = await sb
        .from(ITAS_TICKETS_TABLE)
        .select(existingCols)
        .in('cs_sheet_key', part)
        .is('sheet_key', null)
        .is('merged_into', null);
      if (error) dbFail(error, '시트 창구 열쇠 찾기');
      for (const r of (data ?? []) as unknown as SheetExisting[]) {
        if (r.cs_sheet_key && !usedAttach.has(r.id)) {
          attachOf.set(r.cs_sheet_key, r);
          usedAttach.add(r.id);
        }
      }
    }
  }

  // K8: 처음 보는 열쇠 → 같은 지문의 기존 시트 접수(흡수 안 된 줄)가 딱 하나이고 그 열쇠가 이번 읽기에 없으면 그 줄의 열쇠만 바꿈
  const unknown = prepared.filter((p) => !existing.has(p.row.key) && !attachOf.has(p.row.key) && p.t.sheet.sheet_fp !== '');
  const byFp = new Map<string, SheetExisting[]>();
  for (const part of chunks([...new Set(unknown.map((p) => p.t.sheet.sheet_fp))], KEY_CHUNK)) {
    const { data, error } = await sb
      .from(ITAS_TICKETS_TABLE)
      .select(existingCols)
      .in('sheet_fp', part)
      .is('merged_into', null)
      .not('sheet_key', 'is', null);
    if (error) dbFail(error, '시트 지문 찾기');
    for (const r of (data ?? []) as unknown as SheetExisting[]) {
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
    if (cands.length === 1 && !readKeys.has(cands[0].sheet_key as string) && !usedRekey.has(cands[0].id)) {
      rekeyOf.set(p.row.key, cands[0]);
      usedRekey.add(cands[0].id);
    } else if (cands.length >= 2) ambiguous += 1;
  }
  if (ambiguous > 0) console.warn(`[itas-import] 시트 지문 겹침 ${ambiguous}건 — 새 줄로 둠(rekey_ambiguous)`);

  // §5-3 ⓑ('feed' + A2 뒤, K8 다음): 아직 못 찾은 열쇠 → 같은 지문이고 누적 열쇠 없는 창구 접수가 딱 하나면 그 접수에 붙임
  if (cs) {
    const left = unknown.filter((p) => !rekeyOf.has(p.row.key));
    const byFpCs = new Map<string, SheetExisting[]>();
    for (const part of chunks([...new Set(left.map((p) => p.t.sheet.sheet_fp))], KEY_CHUNK)) {
      const { data, error } = await sb
        .from(ITAS_TICKETS_TABLE)
        .select(existingCols)
        .in('sheet_fp', part)
        .is('merged_into', null)
        .is('sheet_key', null)
        .not('cs_sheet_key', 'is', null);
      if (error) dbFail(error, '시트 창구 지문 찾기');
      for (const r of (data ?? []) as unknown as SheetExisting[]) {
        const list = byFpCs.get(r.sheet_fp) ?? [];
        list.push(r);
        byFpCs.set(r.sheet_fp, list);
      }
    }
    // 같은 지문 누적 줄이 이번 읽기에 둘 이상이면(어느 쪽인지 모름) 안 붙임
    const fpCount = new Map<string, number>();
    for (const p of left) fpCount.set(p.t.sheet.sheet_fp, (fpCount.get(p.t.sheet.sheet_fp) ?? 0) + 1);
    for (const p of left) {
      const cands = byFpCs.get(p.t.sheet.sheet_fp) ?? [];
      if (cands.length === 1 && fpCount.get(p.t.sheet.sheet_fp) === 1 && !usedAttach.has(cands[0].id)) {
        attachOf.set(p.row.key, cands[0]);
        usedAttach.add(cands[0].id);
      }
    }
  }

  const inserts: Json[] = [];
  const updates: Array<{ id: string; oldKey: string | null; patch: Json; mergedFill: boolean; ex: SheetExisting; content: ContentCols }> = [];
  const rowNoOnly: Array<{ id: string; rowNo: number | null }> = [];
  const flagOnly: Array<{ id: string; patch: Json }> = [];
  for (const { row, t, hash } of prepared) {
    const rekey = rekeyOf.get(row.key);
    const attach = existing.has(row.key) ? undefined : attachOf.get(row.key);
    const ex = existing.get(row.key) ?? rekey ?? attach;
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
    // 'feed' = 창구의 안 끝남(_open)이 있으면 그것 + 누적 처리여부(M11), 없으면 예전 규칙(csDoneStored 가 같은 식으로 되돌아감)
    const csDone = mode.feed
      ? csDoneStored(ex.cs_state, ex.cs_handling, t.sheet.sheet_handling)
      : csDoneOf(ex.cs_state, ex.app_key ? csHandlingOf(ex.cs_handling) : null, t.sheet.sheet_handling);
    if (!rekey && !attach && ex.sheet_hash === hash && !ex.sheet_gone) {
      counts.same += 1;
      if (ex.sheet_row_no !== t.sheet.sheet_row_no) rowNoOnly.push({ id: ex.id, rowNo: t.sheet.sheet_row_no });
      if (ex.cs_done !== csDone) flagOnly.push({ id: ex.id, patch: { cs_done: csDone } });
      continue;
    }
    const patch: Json = {
      ...(rekey || attach ? { sheet_key: row.key } : {}),
      sheet_fp: t.sheet.sheet_fp,
      sheet_row_no: t.sheet.sheet_row_no,
      sheet_handling: t.sheet.sheet_handling,
      sheet_gone: false,
      sheet_hash: hash,
      cs_done: csDone,
      changed_at: nowIso,
      last_seen_at: nowIso,
    };
    // 앱 열쇠·창구 열쇠가 있는 접수는 앱·창구 값이 먼저(M46) — 빈 내용 칸만 누적 값으로(아래), 접수 시각도 안 바꿈
    const mergedFill = !!ex.app_key || (cs && !!ex.cs_sheet_key);
    if (!mergedFill) {
      Object.assign(patch, t.content, {
        summary: summaryOf(t.content.title, t.content.symptom),
        received_at: t.received_at,
        receipt_date: t.receipt_date,
      });
    }
    updates.push({ id: ex.id, oldKey: attach ? null : ex.sheet_key, patch, mergedFill, ex, content: t.content });
    if (rekey || attach) counts.rekeyed += 1;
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
      if (u.oldKey === null) {
        // §5-3 누적 열쇠 붙이기('feed') — 그 사이 누가 같은 누적 열쇠로 새 줄을 만들었으면(23505) 이번엔 건너뜀(창구 받기가 같은 열쇠 두 줄을 합침)
        const { error } = await sb.from(ITAS_TICKETS_TABLE).update(u.patch).eq('id', u.id).is('sheet_key', null).is('merged_into', null);
        if (error?.code === '23505') {
          console.warn('[itas-import] 누적 열쇠 붙이기 겹침(23505) — 건너뜀');
          return;
        }
        if (error) dbFail(error, '시트 접수 열쇠 붙이기');
        return;
      }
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
  cs_sheet_key?: string | null; // hasCs 일 때만 읽음
  merged_into: string | null;
  has_work: boolean;
};

function contentFrom(r: Json): ContentCols {
  const out = {} as ContentCols;
  for (const c of CONTENT_COLS) out[c] = str(r[c]);
  return out;
}

/** 앱 쪽 칸(흡수될 줄이 앱 열쇠를 가졌을 때 남은 줄로 옮김) */
const MERGE_APP_SIDE = [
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
] as const;
/** 누적 시트 쪽 칸 */
const MERGE_SHEET_SIDE = ['sheet_fp', 'sheet_row_no', 'sheet_handling', 'sheet_hash', 'sheet_gone'] as const;
/** 창구 원격 탭 쪽 칸(앱 열쇠가 양쪽 다 없을 때 창구 줄 값이 누적 값보다 먼저 — M46) */
const MERGE_CS_SIDE = ['via', 'hanjo', 'paid', 'cs_state', 'cs_handling', 'cs_sheet_row', 'cs_not_it', 'received_at', 'receipt_date'] as const;

/**
 * 한 짝 합치기. ① 흡수될 줄: 열쇠 비우기 + merged_into + link_rule + linked_at 을 한 번에(처리 기록 없음·흡수 안 됨 조건 — 0줄이면 건너뜀, hash 는 남김)
 * → ② 남은 줄: 흡수된 쪽 열쇠·칸 + 합친 내용(앱 먼저) — 실패하면 ① 을 되돌림. 돌려주는 값: 합쳤으면 true.
 * hasCs = A2 뒤('feed'): 창구 원격 탭 열쇠(cs_sheet_key)도 같은 순서로 — 흡수될 줄에서 **먼저** 비우고(겹침 막기 unique) 남은 줄에 넣음,
 *   되돌릴 때도 흡수될 줄에 다시 넣음. 열쇠 셋(app·sheet·cs_sheet) 중 양쪽이 같이 가진 것이 있으면 안 합침.
 * hasCs = false('direct' — runLink): 예전 규칙 그대로(앱만 줄 ↔ 시트만 줄, 새 칸 select·쓰기 없음).
 */
async function mergePair(
  sb: Supa,
  keepId: string,
  absorbId: string,
  rule: 'time' | 'asset' | 'cs',
  nowIso: string,
  hasCs = false,
): Promise<boolean> {
  const { data, error } = await sb.from(ITAS_TICKETS_TABLE).select(hasCs ? `${MERGE_COLS}, cs_sheet_key` : MERGE_COLS).in('id', [keepId, absorbId]);
  if (error) {
    console.warn(`[itas-import] 합치기 읽기 실패(${error.code ?? '?'})`);
    return false;
  }
  const rows = (data ?? []) as unknown as MergeRow[];
  const keep = rows.find((r) => r.id === keepId);
  const absorb = rows.find((r) => r.id === absorbId);
  if (!keep || !absorb || keep.merged_into || absorb.merged_into || absorb.has_work) return false;
  const kCs = hasCs ? (keep.cs_sheet_key ?? null) : null;
  const aCs = hasCs ? (absorb.cs_sheet_key ?? null) : null;
  if (hasCs) {
    if ((keep.app_key && absorb.app_key) || (keep.sheet_key && absorb.sheet_key) || (kCs && aCs)) return false;
    if (!absorb.app_key && !absorb.sheet_key && !aCs) return false;
  } else {
    const keepIsApp = !!keep.app_key && !keep.sheet_key && !!absorb.sheet_key && !absorb.app_key;
    const keepIsSheet = !!keep.sheet_key && !keep.app_key && !!absorb.app_key && !absorb.sheet_key;
    if (!keepIsApp && !keepIsSheet) return false;
  }

  // ① 흡수될 줄 — 열쇠만 비움(app_hash·sheet_hash 는 남김 — 되돌릴 때 줄 종류 확인용)
  const a = await sb
    .from(ITAS_TICKETS_TABLE)
    .update({ app_key: null, sheet_key: null, ...(hasCs ? { cs_sheet_key: null } : {}), merged_into: keepId, link_rule: rule, linked_at: nowIso })
    .eq('id', absorbId)
    .eq('has_work', false)
    .is('merged_into', null)
    .select('id');
  if (a.error) {
    console.warn(`[itas-import] 합치기 ①(흡수) 실패(${a.error.code ?? '?'})`);
    return false;
  }
  if ((a.data ?? []).length !== 1) return false; // 그 사이 누가 열었음 — 이번엔 건너뜀

  // ② 남은 줄 — 흡수된 쪽 열쇠와 그 쪽 칸을 옮김
  const sideCols: Json = {};
  if (absorb.app_key) {
    sideCols.app_key = absorb.app_key;
    for (const c of MERGE_APP_SIDE) sideCols[c] = absorb[c];
  } else if (aCs && !keep.app_key) {
    // 창구 원격 탭 접수를 누적만 접수에 합침 — 창구 쪽 값이 먼저(M46)
    for (const c of MERGE_CS_SIDE) sideCols[c] = absorb[c];
  }
  if (absorb.sheet_key) {
    sideCols.sheet_key = absorb.sheet_key;
    for (const c of MERGE_SHEET_SIDE) sideCols[c] = absorb[c];
  } else if (aCs && !keep.sheet_key && str(keep.sheet_fp) === '') {
    sideCols.sheet_fp = absorb.sheet_fp; // 창구 지문 — 누적 시트 줄이 나중에 와도 이어지게(§5-3)
  }
  if (aCs) sideCols.cs_sheet_key = aCs;
  const after: Json = { ...keep, ...sideCols };
  // 내용: 앱 > 창구 원격 탭 > 누적(M46). 'direct' 는 예전처럼 앱 먼저·빈 칸만 시트
  const appSide = keep.app_key ? keep : absorb.app_key ? absorb : null;
  const otherSide = appSide === keep ? absorb : appSide === absorb ? keep : null;
  let content: ContentCols;
  if (appSide && otherSide) {
    content = mergedDisplay(contentFrom(appSide), contentFrom(otherSide));
  } else {
    const csSide = kCs ? keep : aCs ? absorb : null;
    const ledgerSide = csSide === keep ? absorb : csSide === absorb ? keep : absorb;
    content = mergeContent(null, csSide ? contentFrom(csSide) : null, contentFrom(ledgerSide));
    // 원격 탭 줄 연락처는 저장하지 않았으므로(가린 값) 위 순서로 충분 — 누적 연락처 원문이 남음
  }
  const k = await sb
    .from(ITAS_TICKETS_TABLE)
    .update({
      ...sideCols,
      ...content,
      summary: summaryOf(content.title, content.symptom),
      cs_done: csDoneStored(str(after.cs_state), after.cs_handling, sheetHandlingOf(after.sheet_handling)),
      link_rule: rule,
      linked_at: nowIso,
      changed_at: nowIso,
    })
    .eq('id', keepId)
    .is('merged_into', null)
    .select('id');
  if (!k.error && (k.data ?? []).length === 1) return true;

  // ② 실패 → ① 되돌림(열쇠를 흡수될 줄에 다시 — 남은 줄엔 안 들어갔으므로 겹침 없음)
  console.warn(`[itas-import] 합치기 ②(남은 줄) 실패(${k.error?.code ?? '0줄'}) — 되돌림`);
  const back = await sb
    .from(ITAS_TICKETS_TABLE)
    .update({
      ...(absorb.app_key ? { app_key: absorb.app_key } : {}),
      ...(absorb.sheet_key ? { sheet_key: absorb.sheet_key } : {}),
      ...(aCs ? { cs_sheet_key: aCs } : {}),
      merged_into: null,
      link_rule: '',
      linked_at: null,
    })
    .eq('id', absorbId)
    .eq('merged_into', keepId);
  if (back.error) console.warn(`[itas-import] 합치기 되돌리기 실패(${back.error.code ?? '?'}) — 흡수된 줄이 남은 줄을 가리킨 채로 남음`);
  return false;
}

/**
 * 앱만 줄 ↔ 시트만 줄을 확실할 때만 합침('direct' 길만 — 'feed' 는 열쇠로만 이음, M19). 돌려주는 값 = 합친 수.
 * 범위: 보통 최근 LINK_DAYS(30일 — 목록 기본 기간), 그날 첫 넓은 받기(deep) 뒤엔 LINK_DEEP_DAYS(90일) 한 번
 *   (12-10 사용자 결정 "정리함" — ITAS 첫 받기 때 이미 14일이 지난 짝이 영영 안 합쳐지던 것).
 * 합치는 기준은 그대로(link.ts matchCases — 시각 ±2분 + 상호·자산, 또는 그날 하나뿐인 자산). 처리 기록 있는 줄은 흡수 안 됨(mergePair 조건).
 * 새 칸(cs_sheet_key)은 select·쓰기 안 함 — 흡수될 줄에 창구 열쇠가 남아 있으면(②-b 뒤 'direct' 로 되돌린 경우만) A2 검사가 ① 을 막아 안 합쳐짐(안전).
 */
async function runLink(sb: Supa, nowMs: number, days: number): Promise<number> {
  const since = shiftYmd(kstYmd(nowMs), -days);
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
  if (linked > 0) console.warn(`[itas-import] 같은 접수 합침 ${linked}건(${days}일)`);
  return linked;
}

/**
 * 'feed' 받기 뒤 같은 접수 합치기(2026-12-10 고침 — 설계 M19 를 바꿈, 디버거 조사). 우리 표만 씀(CS·시트 쓰기 0).
 * 까닭: 누적 'IT AS접수' 열쇠(월+I열 '순')와 창구 원격 탭 열쇠가 글자로 안 맞고(진단 sameAsLedgerKey 0/36), CS 앱 접수 줄엔 지문(sheet_fp)도 없어
 *   원격팀이 옮겨 적은 누적 사본·CS 가 안 이은 원격 탭 줄이 앱 접수와 영영 안 이어짐 → 같은 접수가 두 줄('접수'로 남는 사본 + 거기서 처리하면 CS 로 못 감).
 * 규칙 = link.ts feedLinkPairs(matchCases 그대로 — 시각 ±2분 + 상호·자산, 1:1, 둘 다 처리 기록이면 안 합침). 누적 사본 먼저, 그다음 원격 탭 줄(합친 결과를 다시 읽고).
 * 합치기는 mergePair(hasCs) — 열쇠 셋을 다 옮김, 처리 기록 있는 줄은 흡수 안 됨. 돌려주는 값 = 합친 수.
 */
async function runFeedLink(sb: Supa, nowMs: number, days: number): Promise<number> {
  const since = shiftYmd(kstYmd(nowMs), -days);
  type Cand = {
    id: string;
    app_key: string | null;
    sheet_key: string | null;
    cs_sheet_key: string | null;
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
  const readCands = async (): Promise<FeedLinkRow[]> => {
    const rows = await readAllPages<Cand>(
      (from, to) =>
        sb
          .from(ITAS_TICKETS_TABLE)
          .select('id, app_key, sheet_key, cs_sheet_key, received_at, receipt_date, vendor, asset_no, serial, has_work, cs_deleted, cs_not_it, sheet_gone')
          .is('merged_into', null)
          .gte('receipt_date', since)
          .or('app_key.is.null,sheet_key.is.null,cs_sheet_key.is.null')
          .order('id')
          .range(from, to),
      '창구 합치기 후보',
      5000,
    );
    return rows.map((r) => ({
      id: r.id,
      app_key: r.app_key,
      sheet_key: r.sheet_key,
      cs_sheet_key: r.cs_sheet_key ?? null,
      date: r.receipt_date,
      appTime: linkTimeOf('app', r.received_at),
      sheetTime: linkTimeOf('sheet', r.received_at),
      vendor: r.vendor ?? '',
      asset: r.asset_no ?? '',
      serial: r.serial ?? '',
      has_work: r.has_work === true,
      out: r.cs_deleted === true || r.cs_not_it === true || r.sheet_gone === true,
    }));
  };
  const nowIso = new Date(nowMs).toISOString();
  let linked = 0;
  for (const pass of ['ledger', 'remote'] as const) {
    const pairs = feedLinkPairs(await readCands(), pass);
    for (const p of pairs) {
      if (await mergePair(sb, p.keepId, p.absorbId, p.rule, nowIso, true)) linked += 1;
    }
  }
  if (linked > 0) console.warn(`[itas-import] 창구 같은 접수 합침 ${linked}건(${days}일)`);
  return linked;
}

// ───────── ② CS 창구 갈래('feed' — 설계 docs/tasks/2026-12-10-itas-window.md §5) ─────────

const WINDOW_DEEP_DAYS = 90; // 그날 첫 성공 전(deep) — 창구 상한 92일 안(M10)
/**
 * 보통 받기의 since(= 오늘−n & open=1). **2026-12-23 2 → 7**(사용자 "오늘 완료한 건이 통계에 안 보여").
 *
 * ★ `open=1` 은 "안 끝난 줄만"이 **아니라 "안 끝난 줄도 더 줘"**(확장)입니다 —
 *   CS 는 `receipt_date >= since` **또는** (안 끝남 + `receipt_date >= 오늘−90`) 을 줍니다
 *   (설계 docs/tasks/2026-12-03-itas.md:95 · lib/itas/source.ts fetchItasWindow 의 같은 뜻 `or(...)`).
 *   그래서 **open 을 빼면 더 나빠집니다**(90일 안 안 끝난 줄이 목록에서 빠져 전부 확인 읽기 5개/회 몫이 됨).
 *
 * 메우는 구멍 = "이 창보다 옛 접수가 오늘 CS 에서 완료로 바뀜" — 그 줄은 목록에서 빠져
 *   확인 읽기(SWEEP_MAX 5개/회)에만 기대고 있었습니다. 창을 7일로 넓히면 그 기간 접수는
 *   끝났든 안 끝났든 받기마다 다시 읽혀 **다음 받기(100초)에 상태가 맞춰집니다**.
 * 창구 호출 **횟수는 그대로**(목록 1번) — 한 번에 오는 줄 수만 늘어납니다.
 * 더 늘리기 전에 전송량을 다시 잴 것(실측 월 180건 기준 7일 ≈ 40여 줄 + 안 끝난 줄 수십).
 */
const WINDOW_NORMAL_DAYS = 7;
const SWEEP_MAX = 5; // 확인 읽기 한 차례 최대(M21)
const SWEEP_PARALLEL = 3;
const SWEEP_BUDGET_MS = 25_000;
const SWEEP_SEEN_MS = 10 * 60_000; // 본 지 10분 안 된 건 건너뜀
const CLAIM_DIAG_MS = 10_000; // 진단도 'one' 줄 10초 차지(§5-5)

/** A2 전(칸 없음) 판정 — select 는 42703, 쓰기는 PGRST204. 둘 다 오류 글에 낱말 cs_sheet_key 가 있을 때만(권한 오류 등을 "없음"으로 안 봄) */
function isMissingCsColumn(error: DbError, op: 'select' | 'write'): boolean {
  if (!error) return false;
  if (error.code !== (op === 'select' ? '42703' : 'PGRST204')) return false;
  return /(^|[^A-Za-z0-9_])cs_sheet_key([^A-Za-z0-9_]|$)/.test(error.message ?? '');
}

/** 쓰는 중 창구 열쇠 칸이 없다고 함(스키마 사본이 아직 옛 모양) → 그 차례는 창구 열쇠 없이(앱 줄만) 한 번 더 */
class NeedA2 extends Error {
  constructor() {
    super('itas-need-a2');
  }
}

/** 창구 원격 탭 열쇠 칸(A2)이 있나 — 한 칸 한 줄만 읽어 봄 */
async function probeCsColumn(sb: Supa): Promise<boolean> {
  const { error } = await sb.from(ITAS_TICKETS_TABLE).select('cs_sheet_key').limit(1);
  if (!error) return true;
  if (isMissingCsColumn(error, 'select')) return false;
  return dbFail(error, '창구 열쇠 칸 확인');
}

function writeFail(error: DbError, where: string): never {
  if (isMissingCsColumn(error, 'write')) throw new NeedA2();
  return dbFail(error, where);
}

type WinTicket = {
  id: string;
  app_key: string | null;
  sheet_key: string | null;
  cs_sheet_key?: string | null; // hasCs 일 때만 읽음
  sheet_fp: string;
  has_work: boolean;
  merged_into: string | null;
  cs_handling: unknown;
  cs_state: string;
  hanjo: string;
  cs_sheet_row: number | null;
  cs_done: boolean;
  cs_deleted: boolean;
  cs_not_it: boolean;
  sheet_handling: unknown;
};
// 연락처·주소·증상은 안 읽음(필요한 줄만 따로 CONTENT_COLS)
const WIN_COLS =
  'id, app_key, sheet_key, sheet_fp, has_work, merged_into, cs_handling, cs_state, hanjo, cs_sheet_row, cs_done, cs_deleted, cs_not_it, sheet_handling';

function liteOf(t: WinTicket): WindowTicketLite {
  return {
    id: t.id,
    app_key: t.app_key,
    sheet_key: t.sheet_key,
    cs_sheet_key: t.cs_sheet_key ?? null,
    sheet_fp: t.sheet_fp ?? '',
    has_work: t.has_work === true,
    merged_into: t.merged_into,
  };
}

/** 열쇠·지문으로 접수 줄 찾기(흡수된 줄 빼고). csKeys 는 hasCs 일 때만 */
async function readWinTickets(
  sb: Supa,
  hasCs: boolean,
  by: { appKeys?: string[]; csKeys?: string[]; sheetKeys?: string[]; fps?: string[] },
): Promise<Map<string, WinTicket>> {
  const out = new Map<string, WinTicket>();
  const cols = hasCs ? `${WIN_COLS}, cs_sheet_key` : WIN_COLS;
  const run = async (col: 'app_key' | 'cs_sheet_key' | 'sheet_key' | 'sheet_fp', vals: string[] | undefined) => {
    const list = [...new Set((vals ?? []).filter((v) => typeof v === 'string' && v !== ''))];
    for (const part of chunks(list, KEY_CHUNK)) {
      const { data, error } = await sb.from(ITAS_TICKETS_TABLE).select(cols).in(col, part).is('merged_into', null);
      if (error) {
        if (isMissingCsColumn(error, 'select')) throw new NeedA2();
        dbFail(error, `창구 접수 읽기(${col})`);
      }
      for (const r of (data ?? []) as unknown as WinTicket[]) out.set(r.id, r);
    }
  };
  await run('app_key', by.appKeys);
  if (hasCs) await run('cs_sheet_key', by.csKeys);
  await run('sheet_key', by.sheetKeys);
  await run('sheet_fp', by.fps);
  return out;
}

async function readContent(sb: Supa, ids: string[]): Promise<Map<string, ContentCols>> {
  const out = new Map<string, ContentCols>();
  for (const part of chunks([...new Set(ids)], ID_CHUNK)) {
    const { data, error } = await sb.from(ITAS_TICKETS_TABLE).select(`id, ${CONTENT_COLS.join(', ')}`).in('id', part);
    if (error) dbFail(error, '창구 접수 내용 읽기');
    for (const r of (data ?? []) as unknown as Array<{ id: string } & Json>) out.set(r.id, contentFrom(r));
  }
  return out;
}

/** 창구 열쇠만 채움(겹침 23505 = 그 사이 누가 채움 → 건너뜀) */
async function claimCsKey(sb: Supa, ticketId: string, key: string): Promise<boolean> {
  const { data, error } = await sb.from(ITAS_TICKETS_TABLE).update({ cs_sheet_key: key }).eq('id', ticketId).is('merged_into', null).select('id');
  if (error) {
    if (error.code === '23505') {
      console.warn('[itas-import] 창구 열쇠 채우기 겹침(23505) — 건너뜀');
      return false;
    }
    writeFail(error, '창구 열쇠 채우기');
  }
  return (data ?? []).length === 1;
}

type WinItem = { t: WindowTicket; fromKey: boolean };
type WinOut = { linked: number; ticketOf: Map<string, string>; hasCs: boolean };

function handlingOpts(x: WinItem, nowIso: string) {
  return { fromKey: x.fromKey, stale: x.t.stale, nowIso, freshMs: ITAS_KEY_FRESH_MS };
}

/** keptFresh(키 조회 70분 안)면 키 조회가 같이 고친 칸(상태·한조·원격 시트 행)도 저장된 값 유지 — hash 출렁임 막기 */
function effectiveApp(t: WindowTicket, keptFresh: boolean, ex: WinTicket): WindowTicket['app'] {
  return keptFresh ? { ...t.app, cs_state: str(ex.cs_state), hanjo: str(ex.hanjo), cs_sheet_row: ex.cs_sheet_row ?? null } : t.app;
}

function addCounts(dst: ItasImportCounts, src: ItasImportCounts): void {
  for (const k of Object.keys(src) as Array<keyof ItasImportCounts>) dst[k] += src[k];
}

/**
 * 창구 줄들 → 접수 사본(설계 §5-3). 같은 열쇠가 두 번 오면 키 조회(바로 읽은 값) > stale 키 조회 > 목록.
 * 앱 줄: 앱 열쇠로 찾음 → 없으면 CS 잇기(M18 attach) 또는 새 줄, 있으면 hash 가 다를 때만 고침 → CS 잇기(합치기·창구 열쇠 채우기).
 * 원격 탭 줄(hasCs 만 — A2 전이면 needSql 로 세고 건너뜀): M17 순서로 찾아 창구 열쇠 채우기·고치기, M20 은 빈 내용 칸만.
 * 쓰는 중 창구 열쇠 칸이 없다고 하면(PGRST204) 한 번만 창구 열쇠 없이 다시.
 */
async function applyWindowRows(
  sb: Supa,
  inputs: Array<{ row: ItasWindowRow; fromKey: boolean }>,
  hasCs: boolean,
  counts: ItasImportCounts,
  nowIso: string,
): Promise<WinOut> {
  const byKey = new Map<string, WinItem>();
  const rank = (x: WinItem) => (x.fromKey ? (x.t.stale ? 1 : 2) : 0);
  let bad = 0;
  for (const inp of inputs) {
    const t = ticketFromWindow(inp.row);
    if (!t) {
      bad += 1;
      continue;
    }
    const cur: WinItem = { t, fromKey: inp.fromKey };
    const prev = byKey.get(t.key);
    if (!prev || rank(cur) > rank(prev)) byKey.set(t.key, cur);
  }
  counts.badShape += bad;
  const items = [...byKey.values()];
  const attempt = async (cs: boolean, c: ItasImportCounts, out: WinOut): Promise<void> => {
    await applyWindowApp(
      sb,
      items.filter((x) => x.t.kind === 'app'),
      cs,
      c,
      nowIso,
      out,
    );
    const sheetItems = items.filter((x) => x.t.kind === 'sheet');
    if (sheetItems.length > 0) {
      if (!cs) c.needSql += sheetItems.length;
      else await applyWindowSheet(sb, sheetItems, c, nowIso, out);
    }
  };
  const c1 = zeroCounts();
  const out1: WinOut = { linked: 0, ticketOf: new Map(), hasCs };
  try {
    await attempt(hasCs, c1, out1);
    addCounts(counts, c1);
    return out1;
  } catch (err) {
    if (!(err instanceof NeedA2) || !hasCs) throw err;
    console.warn('[itas-import] 창구 열쇠 칸을 아직 못 씀(PGRST204) — 이번 차례는 창구 열쇠 없이');
    const c2 = zeroCounts();
    const out2: WinOut = { linked: 0, ticketOf: new Map(out1.ticketOf), hasCs: false };
    await attempt(false, c2, out2);
    // 첫 시도에서 이미 쓴 것(새 줄·고침·붙임)은 그대로 셈 — 다시 돌 땐 그 줄이 '같음'으로 나옴
    for (const k of ['created', 'changed', 'rekeyed', 'deleted', 'notIt'] as const) c2[k] += c1[k];
    c2.same = Math.max(0, c2.same - c1.changed);
    addCounts(counts, c2);
    out2.linked += out1.linked;
    return out2;
  }
}

/** 앱 줄들(설계 §5-3·M18) */
async function applyWindowApp(sb: Supa, items: WinItem[], hasCs: boolean, counts: ItasImportCounts, nowIso: string, out: WinOut): Promise<void> {
  if (items.length === 0) return;
  const linkItems = hasCs ? items.filter((x) => !x.t.deleted && x.t.linkedSheetKey) : [];
  const Ls = linkItems.map((x) => x.t.linkedSheetKey as string);
  const tickets = await readWinTickets(sb, hasCs, { appKeys: items.map((x) => x.t.key), csKeys: Ls, sheetKeys: Ls });
  const byApp = new Map<string, WinTicket>();
  for (const t of tickets.values()) if (t.app_key) byApp.set(t.app_key, t);
  const plan = hasCs
    ? csLinkPlan(
        linkItems.map((x) => ({ appKey: x.t.key, linkedSheetKey: x.t.linkedSheetKey })),
        [...tickets.values()].map(liteOf),
      )
    : [];
  const actionsOf = new Map<string, CsLinkAction[]>();
  for (const a of plan) {
    const list = actionsOf.get(a.appKey) ?? [];
    list.push(a);
    actionsOf.set(a.appKey, list);
  }

  const newRow = (x: WinItem): Json => {
    const { next } = mergeKnownHandling(null, x.t.snapshot, handlingOpts(x, nowIso));
    const hash = sha256(windowHashInput(x.t, next));
    return {
      app_key: x.t.key,
      ...x.t.app,
      ...x.t.content,
      summary: summaryOf(x.t.content.title, x.t.content.symptom),
      cs_handling: storedCsHandlingJson({ ...next, _h: hash }),
      cs_done: next._open === false,
      cs_deleted: false,
      cs_not_it: false,
      app_hash: '',
      changed_at: nowIso,
      last_seen_at: nowIso,
    };
  };

  const inserts: Json[] = [];
  const updates: Array<{ id: string; patch: Json }> = [];
  const flagOnly: Array<{ id: string; patch: Json }> = [];
  const attaches: Array<{ x: WinItem; action: Extract<CsLinkAction, { kind: 'attach' }>; target: WinTicket }> = [];
  for (const x of items) {
    const t = x.t;
    const ex = byApp.get(t.key);
    if (!ex) {
      if (t.deleted) continue; // 처음 보는 지운 줄은 안 만듦(J7)
      const first = actionsOf.get(t.key)?.[0];
      const target = first?.kind === 'attach' ? tickets.get(first.ticketId) : undefined;
      if (first?.kind === 'attach' && target) attaches.push({ x, action: first, target });
      else inserts.push(newRow(x));
      continue;
    }
    out.ticketOf.set(t.key, ex.id);
    const stored = storedCsHandlingOf(ex.cs_handling);
    const { next, keptFresh } = mergeKnownHandling(stored, t.snapshot, handlingOpts(x, nowIso));
    const app = effectiveApp(t, keptFresh, ex);
    const hash = sha256(windowHashInput({ ...t, app }, next));
    const csDone = next._open === false || csDoneOf('', null, sheetHandlingOf(ex.sheet_handling));
    if (stored._h === hash && ex.cs_deleted === t.deleted && !ex.cs_not_it) {
      counts.same += 1;
      if (ex.cs_done !== csDone) flagOnly.push({ id: ex.id, patch: { cs_done: csDone } });
      continue;
    }
    if (!ex.cs_deleted && t.deleted) counts.deleted += 1;
    // 누적·원격 탭 값이 같이 있는 접수는 앱 값이 있는 칸만(빈 칸은 그 값을 남김 — M46)
    const hasOther = !!ex.sheet_key || !!ex.cs_sheet_key;
    const patch: Json = {
      ...app,
      ...(hasOther ? filledOnly(t.content) : t.content),
      cs_handling: storedCsHandlingJson({ ...next, _h: hash }),
      cs_done: csDone,
      cs_deleted: t.deleted,
      cs_not_it: false,
      app_hash: '', // 'direct' 길로 되돌리면 그 길이 다시 씀(hash 모양이 달라서)
      changed_at: nowIso,
      last_seen_at: nowIso,
    };
    if (!hasOther || t.content.title !== '' || t.content.symptom !== '') patch.summary = summaryOf(t.content.title, t.content.symptom);
    if (t.deleted) {
      // M21 — CS 와 같게 앱에서 온 연락처·주소·사진을 비움. 누적 시트 연락처 원문은 다음 누적 받기가 다시 채우게(sheet_hash 비움 → 그 줄을 다시 씀)
      Object.assign(patch, { address: '', receiver_name: '', receiver_phone: '', photos: [], photo_count: 0 });
      if (ex.sheet_key) patch.sheet_hash = '';
    }
    updates.push({ id: ex.id, patch });
    counts.changed += 1;
  }

  // M18 ⓐ 앱 접수가 처음 → 이어진 원격 탭 접수에 앱 열쇠를 붙임(실패하면 새 줄로 — 다음 받기가 다시 이음)
  const attached = new Set<string>();
  if (attaches.length > 0) {
    const contentOf = await readContent(
      sb,
      attaches.map((a) => a.target.id),
    );
    for (const at of attaches) {
      const t = at.x.t;
      const stored = { ...storedCsHandlingOf(at.target.cs_handling), _freshAt: null }; // 값 출처가 원격 탭 → 앱 줄로 바뀜
      const { next } = mergeKnownHandling(stored, t.snapshot, handlingOpts(at.x, nowIso));
      const hash = sha256(windowHashInput(t, next));
      const content = mergedDisplay(t.content, contentOf.get(at.target.id) ?? contentFrom({}));
      const { data, error } = await sb
        .from(ITAS_TICKETS_TABLE)
        .update({
          app_key: t.key,
          ...t.app,
          ...content,
          summary: summaryOf(content.title, content.symptom),
          cs_handling: storedCsHandlingJson({ ...next, _h: hash }),
          cs_done: next._open === false || csDoneOf('', null, sheetHandlingOf(at.target.sheet_handling)),
          cs_deleted: false,
          cs_not_it: false,
          app_hash: '',
          link_rule: 'cs',
          linked_at: nowIso,
          changed_at: nowIso,
          last_seen_at: nowIso,
          ...(at.action.setCsKey ? { cs_sheet_key: at.action.csSheetKey } : {}),
        })
        .eq('id', at.target.id)
        .is('app_key', null)
        .is('merged_into', null)
        .select('id');
      if (error && error.code !== '23505' && error.code !== '23514') writeFail(error, '창구 앱 접수 붙이기');
      if (!error && (data ?? []).length === 1) {
        attached.add(t.key);
        out.ticketOf.set(t.key, at.target.id);
        out.linked += 1;
      } else {
        if (error) console.warn(`[itas-import] 창구 앱 접수 붙이기 건너뜀(${error.code})`);
        inserts.push(newRow(at.x));
      }
    }
  }

  for (const part of chunks(inserts, WRITE_CHUNK)) {
    const { data, error } = await sb
      .from(ITAS_TICKETS_TABLE)
      .upsert(part, { onConflict: 'app_key', ignoreDuplicates: true })
      .select('id, app_key');
    if (error) writeFail(error, '창구 앱 접수 새 줄');
    for (const r of (data ?? []) as Array<{ id: string; app_key: string }>) out.ticketOf.set(r.app_key, r.id);
    counts.created += (data ?? []).length;
  }
  await runLimited(
    updates.map((u) => async () => {
      // 그 사이 흡수된 줄은 안 고침 — 남은 줄은 다음 받기 때 hash 가 달라 맞춰짐
      const { error } = await sb.from(ITAS_TICKETS_TABLE).update(u.patch).eq('id', u.id).is('merged_into', null);
      if (error) writeFail(error, '창구 앱 접수 고치기');
    }),
  );
  await runLimited(
    flagOnly.map((f) => async () => {
      const { error } = await sb.from(ITAS_TICKETS_TABLE).update(f.patch).eq('id', f.id).is('merged_into', null);
      if (error) writeFail(error, '창구 앱 접수 끝남 표시');
    }),
  );

  // M18 나머지 — 앱 줄마다 순서대로(앞이 안 되면 그 줄의 나머지는 다음 받기로)
  for (const [appKey, acts] of actionsOf) {
    for (const a of acts) {
      let ok = true;
      if (a.kind === 'attach') ok = attached.has(appKey);
      else if (a.kind === 'insert_claim' || a.kind === 'claim') {
        const id = a.kind === 'claim' ? a.ticketId : out.ticketOf.get(appKey);
        ok = id ? await claimCsKey(sb, id, a.csSheetKey) : false;
        if (ok) counts.rekeyed += 1;
      } else if (a.kind === 'merge') {
        ok = await mergePair(sb, a.keepId, a.absorbId, 'cs', nowIso, true);
        if (ok) {
          out.linked += 1;
          if (out.ticketOf.get(appKey) === a.absorbId) out.ticketOf.set(appKey, a.keepId);
        }
      } else {
        counts.linkMismatch += 1; // mismatch · both_work — 두 줄 그대로("같은 건일 수 있어요")
      }
      if (!ok) break;
    }
  }
}

/** 원격 탭 줄들(hasCs 뒤만 — 설계 §5-3·M17·M20) */
async function applyWindowSheet(sb: Supa, items: WinItem[], counts: ItasImportCounts, nowIso: string, out: WinOut): Promise<void> {
  const withFp = items.map((x) => {
    const p = x.t.fpParts;
    const fp = p && /^\d{4}-\d{2}$/.test(p.month) && /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? sheetFp(p) : '';
    return { x, fp };
  });
  const keys = items.map((x) => x.t.key);
  const tickets = await readWinTickets(sb, true, { csKeys: keys, sheetKeys: keys, fps: withFp.map((w) => w.fp) });
  const lites = [...tickets.values()].map(liteOf);
  const taken = new Set<string>();

  const inserts: Json[] = [];
  const updates: Array<{ id: string; key: string; attach: boolean; patch: Json }> = [];
  const flagOnly: Array<{ id: string; patch: Json }> = [];
  const mismatches: Array<{ id: string; content: ContentCols }> = [];
  const dupMerges: Array<{ keepId: string; absorbId: string }> = [];
  for (const { x, fp } of withFp) {
    const t = x.t;
    const m = windowSheetMatch({ key: t.key, fp }, lites, taken);
    if (m.how === 'new' || !m.ticketId) {
      const { next } = mergeKnownHandling(null, t.snapshot, handlingOpts(x, nowIso));
      const hash = sha256(windowHashInput(t, next));
      inserts.push({
        cs_sheet_key: t.key,
        sheet_fp: fp,
        ...t.app,
        ...t.content, // 연락처·주소는 '' (가린 값 안 씀)
        summary: summaryOf(t.content.title, t.content.symptom),
        cs_handling: storedCsHandlingJson({ ...next, _h: hash }),
        cs_done: next._open === false,
        changed_at: nowIso,
        last_seen_at: nowIso,
      });
      continue;
    }
    taken.add(m.ticketId);
    const T = tickets.get(m.ticketId);
    if (!T) continue;
    out.ticketOf.set(t.key, T.id);
    if (m.how === 'mismatch') {
      // M20 — 우리가 앱 접수와 합친 줄인데 CS 는 따로 봄: 빈 내용 칸만, 처리 칸은 안 씀(보내기는 앱 열쇠로만)
      mismatches.push({ id: T.id, content: t.content });
      counts.linkMismatch += 1;
      continue;
    }
    const stored = storedCsHandlingOf(T.cs_handling);
    const { next, keptFresh } = mergeKnownHandling(stored, t.snapshot, handlingOpts(x, nowIso));
    const app = effectiveApp(t, keptFresh, T);
    const hash = sha256(windowHashInput({ ...t, app }, next));
    const csDone = next._open === false || csDoneOf('', null, sheetHandlingOf(T.sheet_handling));
    const attach = m.how !== 'cs';
    if (m.dupLedgerId) {
      // 같은 열쇠 글자의 누적만 접수가 따로 있음(두 받기가 같은 때 새 줄을 만듦) — 처리 기록 있는 쪽이 남음, 없으면 이 접수
      const dup = tickets.get(m.dupLedgerId);
      if (dup && !(dup.has_work && T.has_work)) {
        dupMerges.push(dup.has_work && !T.has_work ? { keepId: dup.id, absorbId: T.id } : { keepId: T.id, absorbId: dup.id });
      } else if (dup) counts.linkMismatch += 1;
    }
    if (!attach && stored._h === hash && !T.cs_not_it) {
      counts.same += 1;
      if (T.cs_done !== csDone) flagOnly.push({ id: T.id, patch: { cs_done: csDone } });
      continue;
    }
    // 원격 탭 값 > 누적 값(M46): 누적이 같이 있으면 값이 있는 칸만, 연락처·주소는 안 씀(가린 값)
    const content = withoutContacts(T.sheet_key ? filledOnly(t.content) : t.content);
    const patch: Json = {
      ...app,
      ...content,
      cs_handling: storedCsHandlingJson({ ...next, _h: hash }),
      cs_done: csDone,
      cs_not_it: false,
      changed_at: nowIso,
      last_seen_at: nowIso,
      ...(T.sheet_key ? {} : { sheet_fp: fp }),
      ...(attach ? { cs_sheet_key: t.key } : {}),
    };
    if (!T.sheet_key || t.content.title !== '' || t.content.symptom !== '') patch.summary = summaryOf(t.content.title, t.content.symptom);
    updates.push({ id: T.id, key: t.key, attach, patch });
    if (attach) counts.rekeyed += 1;
    else counts.changed += 1;
  }

  for (const part of chunks(inserts, WRITE_CHUNK)) {
    const { data, error } = await sb
      .from(ITAS_TICKETS_TABLE)
      .upsert(part, { onConflict: 'cs_sheet_key', ignoreDuplicates: true })
      .select('id, cs_sheet_key');
    if (error) writeFail(error, '창구 원격 탭 새 줄');
    for (const r of (data ?? []) as Array<{ id: string; cs_sheet_key: string }>) out.ticketOf.set(r.cs_sheet_key, r.id);
    counts.created += (data ?? []).length;
  }
  await runLimited(
    updates.map((u) => async () => {
      // 열쇠 조건: 앱 열쇠가 그 사이 붙었거나 흡수됐거나 창구 열쇠가 바뀐 줄은 안 고침(다음 받기가 다시 봄)
      let q = sb.from(ITAS_TICKETS_TABLE).update(u.patch).eq('id', u.id).is('merged_into', null).is('app_key', null);
      q = u.attach ? q.is('cs_sheet_key', null) : q.eq('cs_sheet_key', u.key);
      const { error } = await q;
      if (error?.code === '23505' && u.attach) {
        console.warn('[itas-import] 창구 열쇠 붙이기 겹침(23505) — 건너뜀');
        return;
      }
      if (error) writeFail(error, '창구 원격 탭 고치기');
    }),
  );
  await runLimited(
    flagOnly.map((f) => async () => {
      const { error } = await sb.from(ITAS_TICKETS_TABLE).update(f.patch).eq('id', f.id).is('merged_into', null);
      if (error) writeFail(error, '창구 원격 탭 끝남 표시');
    }),
  );
  if (mismatches.length > 0) {
    const contentOf = await readContent(
      sb,
      mismatches.map((m) => m.id),
    );
    await runLimited(
      mismatches.map((m) => async () => {
        const fill = fillEmpty(contentOf.get(m.id) ?? {}, m.content); // 연락처·주소는 원격 탭 값이 '' 라 안 채움
        if (Object.keys(fill).length === 0) return;
        const { error } = await sb.from(ITAS_TICKETS_TABLE).update(fill).eq('id', m.id).is('merged_into', null);
        if (error) writeFail(error, '창구 원격 탭 빈 칸 채우기');
      }),
    );
  }
  for (const d of dupMerges) {
    if (await mergePair(sb, d.keepId, d.absorbId, 'cs', nowIso, true)) {
      out.linked += 1;
      for (const [k, v] of out.ticketOf) if (v === d.absorbId) out.ticketOf.set(k, d.keepId);
    }
  }
}

/** 창구 목록 받기('main' — 'feed'): 목록 1번 + 확인 읽기 키 ≤5(M21). 목록이 실패하면 아무것도 안 씀(M7 — 공개 키 읽기로 안 되돌아감) */
async function runWindowMain(sb: Supa, force: boolean, nowMs: number, trigger: ItasImportTrigger, hasCs: boolean): Promise<PartOutcome> {
  const claim = await claimStateRow(sb, 'main', force ? CLAIM_MAIN_FORCE_MS : CLAIM_MAIN_MS, nowMs);
  if (claim.kind === 'skipped') return { part: { state: 'skipped' }, touched: false };
  const failed = async (code: ItasWindowErrorCode, error: string): Promise<PartOutcome> => {
    console.warn(`[itas-import] 창구 받기 실패 ${code} (${trigger})`);
    await recordFail(sb, 'main', code, error);
    return { part: { state: 'failed', code, error }, touched: false };
  };
  const ready = itasWindowReady();
  if (!ready.token || !ready.base) return failed('no_key', windowFailText('no_key'));

  const nowIso = new Date(nowMs).toISOString();
  const today = kstYmd(nowMs);
  const lastDeep = claim.row.last_deep_at ? kstYmdOf(claim.row.last_deep_at) : '';
  const deep = lastDeep !== today;
  const since = shiftYmd(today, -(deep ? WINDOW_DEEP_DAYS : WINDOW_NORMAL_DAYS));
  // open 은 **확장**(안 끝난 줄을 90일까지 더 줌) — 빼지 말 것. 까닭은 WINDOW_NORMAL_DAYS 주석
  const win = await fetchWindowList({ since, open: !deep });
  if (!win.ok) return failed(win.code, win.error);

  // J7: deep 창이 0줄인데 우리 쪽에 90일 안 창구 접수가 있으면 — 창구가 빈 결과를 준 것으로 봄
  if (deep && win.rows.length === 0) {
    const base = sb.from(ITAS_TICKETS_TABLE).select('id', { count: 'exact', head: true }).is('merged_into', null).gte('receipt_date', since);
    const c = await (hasCs ? base.or('app_key.not.is.null,cs_sheet_key.not.is.null') : base.not('app_key', 'is', null));
    if (c.error) dbFail(c.error, '창구 접수 세기');
    if ((c.count ?? 0) > 0) return failed('bad_shape', 'CS 창구에서 받은 접수가 0건이에요(전에 받은 건이 있는데) — 아무것도 바꾸지 않았어요. 개발 담당에게 알려 주세요');
  }

  // M21 확인 읽기 — 우리 쪽 안 끝난 창구 접수(90일 안)가 이번 응답에 없으면 ?key= 로(한 차례 5개·동시 3개·25초, 본 지 10분 안 된 건 건너뜀)
  const inputs: Array<{ row: ItasWindowRow; fromKey: boolean }> = win.rows.map((row) => ({ row, fromKey: false }));
  const goneIds: string[] = [];
  const seenIds: string[] = [];
  let swept = 0;
  if (!win.truncated) {
    const listKeys = new Set(win.rows.map((r) => r.key));
    const base = sb
      .from(ITAS_TICKETS_TABLE)
      .select(hasCs ? 'id, app_key, cs_sheet_key' : 'id, app_key')
      .is('merged_into', null)
      .eq('cs_done', false)
      .eq('cs_deleted', false)
      .eq('cs_not_it', false)
      .gte('receipt_date', shiftYmd(today, -WINDOW_DEEP_DAYS))
      .lt('last_seen_at', new Date(nowMs - SWEEP_SEEN_MS).toISOString());
    const res = await (hasCs ? base.or('app_key.not.is.null,cs_sheet_key.not.is.null') : base.not('app_key', 'is', null))
      .order('last_seen_at', { ascending: true })
      .range(0, 999);
    if (res.error) dbFail(res.error, '확인 읽기 대상');
    const waiting = ((res.data ?? []) as unknown as Array<{ id: string; app_key: string | null; cs_sheet_key?: string | null }>)
      .map((r) => ({ id: r.id, key: r.app_key ?? r.cs_sheet_key ?? '' }))
      .filter((r) => r.key !== '' && !listKeys.has(r.key));
    const targets = waiting.slice(0, SWEEP_MAX);
    // 밀린 수만 로그(값·열쇠 없음) — 늘 SWEEP_MAX 를 넘으면 보통 창(WINDOW_NORMAL_DAYS)을 다시 잴 때
    if (waiting.length > SWEEP_MAX) console.info(`[itas-import] 확인 읽기 밀림 ${waiting.length}건(이번 ${targets.length}건)`);
    const deadline = Date.now() + SWEEP_BUDGET_MS;
    for (let i = 0; i < targets.length; i += SWEEP_PARALLEL) {
      if (deadline - Date.now() < 2_000) break;
      await Promise.all(
        targets.slice(i, i + SWEEP_PARALLEL).map(async (tg) => {
          const left = deadline - Date.now();
          if (left < 1_000) return;
          swept += 1;
          const got = await fetchWindowKey(tg.key, { timeoutMs: left });
          if (got.kind === 'row') {
            inputs.push({ row: got.row, fromKey: true });
            seenIds.push(tg.id);
          } else if (got.kind === 'gone') {
            goneIds.push(tg.id);
            seenIds.push(tg.id);
          } else if (got.kind === 'merged') {
            // 원격 탭 줄이 앱 접수에 이어짐 → 그 앱 열쇠로 한 번 더(받은 앱 줄의 sheet 가 M18 로 이음)
            seenIds.push(tg.id);
            const left2 = deadline - Date.now();
            if (left2 < 1_000) return;
            const g2 = await fetchWindowKey(got.mergedInto, { timeoutMs: left2 });
            if (g2.kind === 'row') inputs.push({ row: g2.row, fromKey: true });
          }
          // failed — 그 열쇠만 이번엔 건너뜀(다음 차례에 다시)
        }),
      );
    }
  }

  const counts = zeroCounts();
  counts.fetched = inputs.length;
  counts.rechecked = swept;
  counts.badShape = win.badShape;
  const applied = await applyWindowRows(sb, inputs, hasCs, counts, nowIso);

  // 키 404(없음·IT 아님) → IT 아님 표시(지우지 않음 — 다시 IT 로 오면 받기가 false 로)
  for (const part of chunks(goneIds, ID_CHUNK)) {
    const { data, error } = await sb
      .from(ITAS_TICKETS_TABLE)
      .update({ cs_not_it: true, changed_at: nowIso })
      .in('id', part)
      .is('merged_into', null)
      .eq('cs_not_it', false)
      .select('id');
    if (error) dbFail(error, '창구 IT 아님 표시');
    counts.notIt += (data ?? []).length;
  }
  for (const part of chunks(seenIds, ID_CHUNK)) {
    const { error } = await sb.from(ITAS_TICKETS_TABLE).update({ last_seen_at: nowIso }).in('id', part);
    if (error) dbFail(error, '확인 읽기 본 때');
  }
  // deep 때만 받은 줄 전부의 last_seen_at 한 번에
  if (deep) {
    const appKeys = win.rows.filter((r) => r.kind === 'app').map((r) => r.key);
    const csKeys = applied.hasCs ? win.rows.filter((r) => r.kind === 'sheet').map((r) => r.key) : [];
    for (const [col, list] of [['app_key', appKeys], ['cs_sheet_key', csKeys]] as const) {
      for (const part of chunks(list, KEY_CHUNK)) {
        const { error } = await sb.from(ITAS_TICKETS_TABLE).update({ last_seen_at: nowIso }).in(col, part);
        if (error) dbFail(error, '창구 접수 본 때');
      }
    }
  }

  const warn =
    counts.badShape > 0
      ? { code: 'bad_shape', text: `${counts.badShape}건은 모양이 달라 건너뛰었어요` }
      : counts.needSql > 0
        ? { code: 'need_sql', text: `원격 시트 줄 ${counts.needSql}건은 SQL 블록 A2 를 실행한 뒤부터 받아요 — 앱 접수만 받았어요` }
        : win.truncated
          ? { code: 'truncated', text: 'CS 창구가 한 번에 2,000줄까지만 줘서 일부만 받았어요(지움·IT 아님 확인은 건너뜀)' }
          : null;
  await recordSuccess(sb, 'main', { deep, nowIso, counts, errorCode: warn?.code ?? null, error: warn?.text ?? '' });
  const moved = counts.created + counts.changed + counts.rekeyed + counts.deleted + counts.notIt + applied.linked;
  return { part: { state: 'done', deep, counts }, touched: deep || moved > 0, linked: applied.linked };
}

/** 창구 한 건('one' — 상세 화면, M35): 앱 열쇠 > 창구 열쇠 > 순번 꼴 누적 열쇠로 ?key= 한 번 */
async function runWindowOne(sb: Supa, ticketId: string, nowMs: number, hasCs: boolean): Promise<PartOutcome> {
  const done0: PartOutcome = { part: { state: 'done', deep: false, counts: zeroCounts() }, touched: false };
  type One = { id: string; app_key: string | null; sheet_key: string | null; cs_sheet_key?: string | null; merged_into: string | null };
  const cols = hasCs ? 'id, app_key, sheet_key, cs_sheet_key, merged_into' : 'id, app_key, sheet_key, merged_into';
  const first = await sb.from(ITAS_TICKETS_TABLE).select(cols).eq('id', ticketId).maybeSingle();
  if (first.error) dbFail(first.error, '한 건 읽기');
  let row = first.data as unknown as One | null;
  if (row?.merged_into) {
    const next = await sb.from(ITAS_TICKETS_TABLE).select(cols).eq('id', row.merged_into).maybeSingle();
    if (next.error) dbFail(next.error, '한 건 읽기(남은 줄)');
    row = next.data as unknown as One | null;
  }
  if (!row) return done0;
  const ownKey = row.app_key ?? (hasCs ? (row.cs_sheet_key ?? null) : null);
  const askKey = ownKey ?? (hasCs && isSeqSheetKey(row.sheet_key) ? row.sheet_key : null);
  if (!askKey) return done0;

  const claim = await claimStateRow(sb, 'one', CLAIM_ONE_MS, nowMs);
  if (claim.kind === 'skipped') return { part: { state: 'skipped' }, touched: false };
  const failed = async (code: ItasWindowErrorCode, error: string): Promise<PartOutcome> => {
    console.warn(`[itas-import] 창구 한 건 받기 실패 ${code}`);
    await recordFail(sb, 'one', code, error);
    return { part: { state: 'failed', code, error }, touched: false };
  };
  const ready = itasWindowReady();
  if (!ready.token || !ready.base) return failed('no_key', windowFailText('no_key'));

  const nowIso = new Date(nowMs).toISOString();
  const counts = zeroCounts();
  counts.rechecked = 1;
  const inputs: Array<{ row: ItasWindowRow; fromKey: boolean }> = [];
  let gone = false;
  const got = await fetchWindowKey(askKey);
  if (got.kind === 'failed') return failed(got.code, got.error);
  if (got.kind === 'row') inputs.push({ row: got.row, fromKey: true });
  else if (got.kind === 'merged') {
    const g2 = await fetchWindowKey(got.mergedInto);
    if (g2.kind === 'failed') return failed(g2.code, g2.error);
    if (g2.kind === 'row') inputs.push({ row: g2.row, fromKey: true });
  } else gone = true;

  counts.fetched = inputs.length;
  const applied = inputs.length > 0 ? await applyWindowRows(sb, inputs, hasCs, counts, nowIso) : { linked: 0 };
  // 404 는 그 접수 자기 열쇠(앱·창구)로 물었을 때만 IT 아님 — 누적 열쇠로 물어 본 404 는 아무것도 안 함
  if (gone && ownKey) {
    const { data, error } = await sb
      .from(ITAS_TICKETS_TABLE)
      .update({ cs_not_it: true, changed_at: nowIso })
      .eq('id', row.id)
      .is('merged_into', null)
      .eq('cs_not_it', false)
      .select('id');
    if (error) dbFail(error, '창구 IT 아님 표시');
    counts.notIt += (data ?? []).length;
  }
  await recordSuccess(sb, 'one', { deep: false, nowIso, counts, errorCode: null, error: '' });
  const moved = counts.created + counts.changed + counts.rekeyed + counts.notIt + applied.linked;
  return { part: { state: 'done', deep: false, counts }, touched: moved > 0, linked: applied.linked };
}

/**
 * 보내기(push.ts)가 키 조회로 받은 줄을 우리 사본에(설계 §6-2 4 — 접수 줄에 쓰는 곳은 이 파일 하나, I6).
 * 받기와 같은 길(applyWindowRows, fromKey — stale 아니면 70분 우선). 상태 줄은 안 건드림. 'feed' 가 아니면 아무것도 안 씀.
 * 돌려주는 ticketId = 그 열쇠를 지금 가진 접수(합쳐졌으면 남은 쪽), 못 찾으면 null. ok = 쓰기까지 문제없었나.
 */
export async function refreshFromWindowRow(row: ItasWindowRow): Promise<{ ticketId: string | null; ok: boolean }> {
  if (ITAS_FEED_SOURCE !== 'feed' || !isSupabaseConfigured()) return { ticketId: null, ok: false };
  try {
    const sb = createAdminClient();
    const hasCs = await probeCsColumn(sb);
    const applied = await applyWindowRows(sb, [{ row, fromKey: true }], hasCs, zeroCounts(), new Date().toISOString());
    const col = row.kind === 'app' ? 'app_key' : applied.hasCs ? 'cs_sheet_key' : null;
    let ticketId: string | null = null;
    if (col) {
      const { data, error } = await sb.from(ITAS_TICKETS_TABLE).select('id').eq(col, row.key).is('merged_into', null).maybeSingle();
      if (error) dbFail(error, '보낸 접수 찾기');
      ticketId = (data as { id: string } | null)?.id ?? null;
    }
    return { ticketId: ticketId ?? applied.ticketOf.get(row.key) ?? null, ok: true };
  } catch (err) {
    console.warn(`[itas-import] 키 조회 반영 실패(${err instanceof DbFailure ? err.pgCode : err instanceof Error ? err.name : '?'})`);
    return { ticketId: null, ok: false };
  }
}

/**
 * R2 가 돌려준 CS 지금 값(current)을 우리 사본 cs_handling 에(설계 §6-2 9 — 키 조회처럼 70분 우선, null 칸은 저장 값 유지).
 * 원격 탭 처리여부·안 끝남은 current 에 없어 저장 값 유지. 'feed' 가 아니면 아무것도 안 씀.
 */
export async function applyPushedHandling(ticketId: string, current: WindowHandling): Promise<{ ok: boolean }> {
  if (ITAS_FEED_SOURCE !== 'feed' || !isSupabaseConfigured() || !UUID_RE.test(ticketId)) return { ok: false };
  try {
    const sb = createAdminClient();
    type Row = { id: string; merged_into: string | null; cs_handling: unknown };
    const first = await sb.from(ITAS_TICKETS_TABLE).select('id, merged_into, cs_handling').eq('id', ticketId.toLowerCase()).maybeSingle();
    if (first.error) dbFail(first.error, '보낸 값 반영 읽기');
    let row = first.data as Row | null;
    if (row?.merged_into) {
      const next = await sb.from(ITAS_TICKETS_TABLE).select('id, merged_into, cs_handling').eq('id', row.merged_into).maybeSingle();
      if (next.error) dbFail(next.error, '보낸 값 반영 읽기(남은 줄)');
      row = next.data as Row | null;
    }
    if (!row || row.merged_into) return { ok: false };
    const nowIso = new Date().toISOString();
    const { next } = mergeKnownHandling(
      storedCsHandlingOf(row.cs_handling),
      { handling: cleanWindowHandling(current), sheetState: null, open: null },
      { fromKey: true, stale: false, nowIso, freshMs: ITAS_KEY_FRESH_MS },
    );
    // _h 를 비움 → 다음 받기가 그 값으로 hash 를 다시 계산해 한 번 씀
    const { error } = await sb
      .from(ITAS_TICKETS_TABLE)
      .update({ cs_handling: storedCsHandlingJson({ ...next, _h: '' }), changed_at: nowIso })
      .eq('id', row.id)
      .is('merged_into', null);
    if (error) dbFail(error, '보낸 값 반영');
    return { ok: true };
  } catch (err) {
    console.warn(`[itas-import] 보낸 값 반영 실패(${err instanceof DbFailure ? err.pgCode : err instanceof Error ? err.name : '?'})`);
    return { ok: false };
  }
}

// ───────── 바깥 ─────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 가져오기 한 번. ticketId 가 있으면(상세 화면) 앱은 그 접수 한 건, 시트는 차례가 됐을 때만(🔄 강제 없음).
 * 두 갈래는 동시에 돌고, 둘 다 끝난 뒤 합치기('direct' 만). 우리 표 쓰기 실패(DB)는 ok:false — 한 갈래만 실패해도 이번 결과는 db_error.
 * 받는 길은 config.ts ITAS_FEED_SOURCE 한 줄로 나뉨 — 'feed' 에서 창구가 실패해도 'direct' 로 되돌아가지 않음(M7).
 */
export async function runItasImport(opts: { trigger: ItasImportTrigger; force?: boolean; ticketId?: string }): Promise<ItasImportResult> {
  if (!isSupabaseConfigured()) return { ok: false, code: 'db_error', error: 'Supabase 설정이 필요해요' };
  if (opts.ticketId !== undefined && !UUID_RE.test(opts.ticketId)) {
    return { ok: false, code: 'db_error', error: '접수 번호가 올바르지 않아요' };
  }
  const sb = createAdminClient();
  const nowMs = Date.now();
  const force = opts.ticketId === undefined && opts.force === true;
  const feed = ITAS_FEED_SOURCE === 'feed';
  let hasCs = false;
  if (feed) {
    try {
      hasCs = await probeCsColumn(sb);
    } catch (err) {
      const f = err instanceof DbFailure ? err : new DbFailure('db_error', 'exception');
      return { ok: false, code: f.kind, error: dbText(f) };
    }
  }
  const settle = async (p: () => Promise<PartOutcome>): Promise<PartOutcome | DbFailure> => {
    try {
      return await p();
    } catch (err) {
      if (err instanceof DbFailure) return err;
      console.warn(`[itas-import] 예외(${err instanceof Error ? err.name : '?'})`);
      return new DbFailure('db_error', 'exception');
    }
  };
  const ticketId = opts.ticketId?.toLowerCase();
  const appRun = (): Promise<PartOutcome> => {
    if (ticketId) return feed ? runWindowOne(sb, ticketId, nowMs, hasCs) : runAppOne(sb, ticketId, nowMs);
    return feed ? runWindowMain(sb, force, nowMs, opts.trigger, hasCs) : runAppMain(sb, force, nowMs, opts.trigger);
  };
  const sheetRun = (): Promise<PartOutcome> =>
    ITAS_LEDGER_SHEET_ENABLED
      ? runSheet(sb, force, nowMs, opts.trigger, { feed, hasCs })
      : Promise.resolve({ part: { state: 'skipped' }, touched: false });
  const [app, sheet] = await Promise.all([settle(appRun), settle(sheetRun)]);
  const dbErr = app instanceof DbFailure ? app : sheet instanceof DbFailure ? sheet : null;
  if (dbErr) return { ok: false, code: dbErr.kind, error: dbText(dbErr) };
  const a = app as PartOutcome;
  const s = sheet as PartOutcome;

  let linked = 0;
  if (feed) {
    linked = a.linked ?? 0; // 창구 열쇠로 이은 수(M18)
    // 열쇠로 안 이어지는 누적 사본·CS 가 안 이은 원격 탭 줄 — 같은 규칙으로 합침(2026-12-10 고침 — M19). A2 전(칸 없음)이면 안 함.
    // 🔄(force)도 부름 — 이미 갈라져 생긴 줄을 사람이 다시 받기로 정리할 수 있게.
    if (hasCs && (a.touched || s.touched || force)) {
      const deepToday = (a.part.state === 'done' && a.part.deep) || (s.part.state === 'done' && s.part.deep);
      try {
        linked += await runFeedLink(sb, nowMs, deepToday ? LINK_DEEP_DAYS : LINK_DAYS);
      } catch (err) {
        if (!(err instanceof DbFailure)) console.warn(`[itas-import] 창구 합치기 예외(${err instanceof Error ? err.name : '?'})`);
      }
    }
  } else if (a.touched || s.touched) {
    const deepToday = (a.part.state === 'done' && a.part.deep) || (s.part.state === 'done' && s.part.deep);
    try {
      linked = await runLink(sb, nowMs, deepToday ? LINK_DEEP_DAYS : LINK_DAYS);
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
    appVia: ITAS_FEED_SOURCE,
  };
}

/** 진단의 "우리 표와 몇 개 맞는지"(건수만 — 쓰기 0, M30) */
export type ItasWindowMatchDiag = {
  hasCsColumn: boolean; // A2 를 실행했나
  appKnown: number; // 창구 앱 줄 중 우리 표에 같은 앱 열쇠가 있는 수
  csSheetKnown: number | null; // 창구 원격 탭 줄 중 같은 창구 열쇠가 있는 수(A2 전 null)
  sameAsLedgerKey: number; // 창구 원격 탭 열쇠가 누적 시트 열쇠와 글자로 같은 수(M16 이 맞는지)
  sheetByFp: number; // 지문으로 이어질 원격 탭 줄 수(M17 ③)
  csLinkToSeparate: number; // CS 가 이은 원격 탭 접수가 우리 표에 따로 있어 붙이기·합치기가 될 수(M18)
  wouldCreate: number; // 새 줄이 될 수
};

async function diagMatch(sb: Supa, rows: ItasWindowRow[]): Promise<ItasWindowMatchDiag> {
  const hasCs = await probeCsColumn(sb);
  const items = rows.map(ticketFromWindow).filter((t): t is WindowTicket => t !== null);
  const app = items.filter((t) => t.kind === 'app');
  const sh = items
    .filter((t) => t.kind === 'sheet')
    .map((t) => {
      const p = t.fpParts;
      return { t, fp: p && /^\d{4}-\d{2}$/.test(p.month) && /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? sheetFp(p) : '' };
    });
  const Ls = app.map((t) => t.linkedSheetKey).filter((k): k is string => !!k);
  const shKeys = sh.map((s) => s.t.key);
  const tickets = await readWinTickets(sb, hasCs, {
    appKeys: app.map((t) => t.key),
    csKeys: [...shKeys, ...Ls],
    sheetKeys: [...shKeys, ...Ls],
    fps: sh.map((s) => s.fp),
  });
  const lites = [...tickets.values()].map(liteOf);
  const taken = new Set<string>();
  const matches = sh.map((s) => {
    const m = windowSheetMatch({ key: s.t.key, fp: s.fp }, lites, taken);
    if (m.ticketId) taken.add(m.ticketId);
    return m;
  });
  const plan = csLinkPlan(
    app.filter((t) => !t.deleted).map((t) => ({ appKey: t.key, linkedSheetKey: t.linkedSheetKey })),
    lites,
  );
  const attachKeys = new Set(plan.filter((a) => a.kind === 'attach').map((a) => a.appKey));
  const known = (k: string) => lites.some((t) => t.app_key === k);
  return {
    hasCsColumn: hasCs,
    appKnown: app.filter((t) => known(t.key)).length,
    csSheetKnown: hasCs ? sh.filter((s) => lites.some((t) => t.cs_sheet_key === s.t.key)).length : null,
    sameAsLedgerKey: sh.filter((s) => lites.some((t) => t.sheet_key === s.t.key)).length,
    sheetByFp: matches.filter((m) => m.how === 'fp').length,
    csLinkToSeparate: plan.filter((a) => a.kind === 'attach' || a.kind === 'merge').length,
    wouldCreate: app.filter((t) => !t.deleted && !known(t.key) && !attachKeys.has(t.key)).length + matches.filter((m) => m.how === 'new').length,
  };
}

/**
 * 배포 뒤 확인용 — 우리 접수 표엔 아무것도 안 씀(상태 표 'one' 줄 10초 차지만), 값 없이 건수·칸 이름·머리 이름만.
 *  app    = CS DB 공개 키 읽기 진단 — **'direct' 일 때만**(C11 — 'feed' 면 null, 공개 키 읽기 0번)
 *  sheet  = 'IT AS접수' 누적 시트
 *  window = CS 창구(M30): 칸 이름·종류·건수 + 키 조회 1번 + R2 빈 본문(400 = 열쇠·주소 맞음) + 우리 표와 맞는 수
 */
export async function runItasDiag(): Promise<{
  mode: 'direct' | 'feed';
  app: { ok: boolean; code?: string; fetched: number; it: number; anyRows: number; columns: string[] } | null;
  sheet: { ok: boolean; code?: string; rows: number; headers: string[] };
  window: { report: WindowDiag; match: ItasWindowMatchDiag | null; matchError?: string } | { skipped: 'busy' | 'no_db' | 'db_error' };
}> {
  const today = kstYmd(Date.now());
  const windowPart = async (): Promise<
    { report: WindowDiag; match: ItasWindowMatchDiag | null; matchError?: string } | { skipped: 'busy' | 'no_db' | 'db_error' }
  > => {
    if (!isSupabaseConfigured()) return { skipped: 'no_db' };
    const sb = createAdminClient();
    try {
      const claim = await claimStateRow(sb, 'one', CLAIM_DIAG_MS, Date.now());
      if (claim.kind === 'skipped') return { skipped: 'busy' };
    } catch {
      return { skipped: 'db_error' };
    }
    const { report, rows } = await diagWindow(null);
    if (rows.length === 0) return { report, match: null };
    try {
      return { report, match: await diagMatch(sb, rows) };
    } catch (err) {
      return { report, match: null, matchError: err instanceof DbFailure ? err.pgCode : 'exception' };
    }
  };
  const [app, sheetGot, window] = await Promise.all([
    ITAS_FEED_SOURCE === 'direct' ? diagItasSource(shiftYmd(today, -30)) : Promise.resolve(null),
    itasSheetReady() ? fetchItasSheet({ months: recentMonths(today, SHEET_NORMAL_MONTHS) }) : Promise.resolve(null),
    windowPart(),
  ]);
  const sheet = !sheetGot
    ? { ok: false, code: 'no_key', rows: 0, headers: [] as string[] }
    : sheetGot.ok
      ? { ok: true, rows: sheetGot.rows.length, headers: sheetGot.headers }
      : { ok: false, code: sheetGot.code, rows: 0, headers: [] as string[] };
  return { mode: ITAS_FEED_SOURCE, app, sheet, window };
}
