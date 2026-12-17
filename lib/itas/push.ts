import 'server-only';
import { createAdminClient, isSupabaseConfigured, ITAS_PUSH_TABLE, ITAS_TICKETS_TABLE, ITAS_WORK_TABLE } from '@/lib/supabase/server';
import { ITAS_AUTO_SHEET_RESEND, ITAS_FEED_SOURCE, ITAS_PUSH_LOCK_MS, ITAS_PUSH_MODE, ITAS_PUSH_WAIT_MS } from './config';
import { applyPushedHandling, refreshFromWindowRow } from './importer';
import { kstYmd } from './normalize';
import {
  AUTO_RESENT_MARK,
  PUSH_FIELDS,
  baseFor,
  buildHandlingBody,
  effectivePushMode,
  emptyPushView,
  isSheetMissed,
  isTestVendor,
  keyKindOf,
  mergeAck,
  planPush,
  pushAllowed,
  pushBriefOf,
  pushOutcome,
  pushTargetOf,
  pushViewOf,
  sheetMissOf,
  sheetResendTargetOk,
  withSheetResend,
  type CsValues,
  type HandlingBody,
  type HandlingCall,
  type ItasPushBrief,
  type ItasPushViewFull,
  type PushDbRow,
  type PushField,
  type PushHeld,
  type PushState,
  type PushTarget,
  type PushValues,
} from './pushPlan';
import { isMissingCsSheetKeyError, normSpace, sameHandlingValue } from './rules';
import type { ItasWindowRow, PushNowInput } from './types';
import { fetchWindowKey, postWindowHandling } from './window';

/*
 * ITAS ② CS 로 보내기 — 차례·잠금·키 조회·R2·결과 쓰기 한 길(설계 docs/tasks/2026-12-10-itas-window.md §6, M23~M29·M41~M45,
 * 검사실 '전' 조건 C1~C13 — §12-4 가 M 결정보다 우선).
 *
 * 시작하는 곳 둘뿐(C7): ⓐ app/itas/actions.ts saveItasTicketWork 저장 성공 뒤 after() → runItasAutoPush
 *                       ⓑ 사람 단추 pushItasTicketNow → pushItasNow. 받기·홈·라우트·cron 은 부르지 않음. 실패 뒤 자동 재시도 없음.
 * 원격 시트 다시 보내기(2026-12-11 검사실 X1~X6): 지난 결과가 "CS 앱엔 들어갔는데 시트 못 씀"(sheetMissOf — 잠금 잡은 뒤 읽은 줄의 결과 칸, state 안 봄)이고
 *   이번 키 조회 갈 곳이 app_and_sheet 면 같음 칸(비지 않은 것)도 R2 에 실음(withSheetResend). 갈 곳이 아직 아니면 R2 안 부르고 지난 결과 그대로.
 *   처음엔 ⓑ 만. 2026-12-17(원인규 F2 — 사용자 "지금 바로 고침", 검사실 연동희 조건): ⓐ 도 no_sheet_row 일 때 같은 "시트 못 씀"에 한 번만
 *   (스위치 config ITAS_AUTO_SHEET_RESEND), 그리고 두 길 다 보낼 칸 0 이면 지난 주황을 'nothing' 초록으로 덮지 않음.
 * 쓰는 표 = it_itas_push 하나. 처리 표(it_itas_work)는 읽기만(M29 — 열린 입력 창이 가짜 충돌을 안 냄),
 * 접수 표(it_itas_tickets)는 읽기만 — 우리 사본 갱신은 importer 의 refreshFromWindowRow·applyPushedHandling 만(C13·I6).
 * 스위치는 세 곳(queueItasPush · pushOnce · pushItasNow)에서 서버가 확인(C8). revalidatePath 0, 구글 API 0.
 * 로그 = code 만(본문·열쇠·업체·처리내용 금지 — C10). CS 의 error·message 글은 feedRow 가 버림.
 *
 * 겹침·순서(M42·C4): 접수마다 잠금 = started_at 조건부 update(비었거나 120초 지남) → 그 값(DB 문자열)이 같을 때만 결과를 씀.
 *   잠금을 잡은 뒤 처리 줄을 읽은 updated_at 을 보냄(pushed_work_at). 끝낼 때 처리 줄이 그새 바뀌었으면 state 를 queued 로.
 *   실패·시간 초과면 pushed_work_at 안 바꿈. auto 는 pushed_work_at == 지금 처리 줄이면 안 보냄(이미 보냄).
 * 시간(C7): 저장 뒤 after() = 기다림 ≤ 50초 + 키 25초 + R2 30초 ≤ 상세 page maxDuration 120.
 */

type Supa = ReturnType<typeof createAdminClient>;
type DbError = { code?: string | null; message?: string | null; details?: string | null; hint?: string | null } | null | undefined;

class PushDbError extends Error {
  constructor(readonly pgCode: string) {
    super('itas-push-db');
  }
}

function check(error: DbError): void {
  if (error) throw new PushDbError(String(error.code ?? '?').slice(0, 12));
}

function errCode(err: unknown): string {
  return err instanceof PushDbError ? err.pgCode : 'exception';
}

function isMissingTableCode(code: string): boolean {
  return code === '42P01' || code === 'PGRST205';
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_CHUNK = 150;
/** 잠금을 못 잡았을 때 다시 해 보는 간격(M42 — 기다림에만, 보내기 재시도 아님) */
const LOCK_POLL_MS = 2_000;
/** after() 가 키 조회를 시작하려면 남아 있어야 하는 시간(키 25 + R2 30 + 우리 표 몇 번) */
const NEED_FOR_SEND_MS = 62_000;
/** 상세 page maxDuration(초) 과 같게 — app/itas/[id]/page.tsx */
const RUN_BUDGET_MS = 118_000;
const HISTORY_MAX = 20;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function cleanId(v: unknown): string | null {
  return typeof v === 'string' && UUID_RE.test(v) ? v.toLowerCase() : null;
}

// ───────── 줄 모양 ─────────

const VIEW_COLS =
  'ticket_id, state, queued_at, queued_work_at, started_at, push_key, target, db_result, sheet_result, code, sheet_row, conflict_fields, held, attempted_at, ok_at, pushed_by, pushed_work_at';
const LOCK_COLS = `${VIEW_COLS}, ack, ack_at, attempts, history`;
const ACK_COLS = 'ticket_id, state, queued_at, started_at, attempted_at, ack, ack_at';

type PushFullRow = PushDbRow & { ack: unknown; ack_at: string | null; attempts: number; history: unknown };

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function ackOf(v: unknown): Partial<Record<PushField, string>> {
  const out: Partial<Record<PushField, string>> = {};
  if (!isObj(v)) return out;
  for (const f of PUSH_FIELDS) if (typeof v[f] === 'string') out[f] = v[f] as string;
  return out;
}

function historyOf(v: unknown): unknown[] {
  return Array.isArray(v) ? v.filter((x) => isObj(x)) : [];
}

function baseAppOf(csBase: unknown): Partial<Record<PushField, string>> | undefined {
  if (!isObj(csBase) || !isObj(csBase.app)) return undefined;
  const a = csBase.app;
  const out: Partial<Record<PushField, string>> = {};
  for (const f of PUSH_FIELDS) if (typeof a[f] === 'string') out[f] = a[f] as string;
  return out;
}

function heldJson(held: PushHeld): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of PUSH_FIELDS) {
    const h = held[f];
    if (h) out[f] = { reason: h.reason, cs: h.cs, note: h.note };
  }
  return out;
}

// ───────── 창구 부르기(window.ts — 한 길) 결과를 이 파일 모양으로 ─────────

type KeyLookup =
  | { kind: 'row'; row: ItasWindowRow }
  | { kind: 'merged'; mergedInto: string }
  | { kind: 'gone' }
  | { kind: 'fail'; code: string };

/** R1 한 건(25초 — window.ts). error 글은 버리고 code 만 */
async function lookupKey(key: string): Promise<KeyLookup> {
  const r = await fetchWindowKey(key);
  if (r.kind === 'row') return { kind: 'row', row: r.row };
  if (r.kind === 'merged') return { kind: 'merged', mergedInto: r.mergedInto };
  if (r.kind === 'gone') return { kind: 'gone' };
  return { kind: 'fail', code: r.code };
}

/** R2 한 번(30초 — window.ts) */
async function sendHandling(body: HandlingBody): Promise<HandlingCall> {
  const r = await postWindowHandling(body);
  if (r.kind === 'reply') return { kind: 'reply', reply: r.reply };
  return { kind: 'fail', code: r.code };
}

// ───────── 읽기(화면·목록) ─────────

/**
 * 상자(상세 — withHeld) 또는 상태만. 줄이 없으면 state '' + code(스위치 off → 'off'). 표가 없으면(A2 전) 'no_table'
 * (그래서 A2 전엔 보내기 상자만 "SQL A2 먼저" — 저장·받기는 그대로). DB 실패 = 'db_error'(그 접수들만).
 */
export async function readItasPush(ticketIds: string[], opts: { withHeld?: boolean } = {}): Promise<Map<string, ItasPushViewFull>> {
  const out = new Map<string, ItasPushViewFull>();
  const ids = [...new Set(ticketIds.map((x) => cleanId(x)).filter((x): x is string => x !== null))];
  const mode = effectivePushMode();
  if (ids.length === 0) return out;
  if (!isSupabaseConfigured()) {
    for (const id of ids) out.set(id, emptyPushView('db_error', mode));
    return out;
  }
  try {
    const sb = createAdminClient();
    const nowMs = Date.now();
    for (let i = 0; i < ids.length; i += ID_CHUNK) {
      const part = ids.slice(i, i + ID_CHUNK);
      const { data, error } = await sb.from(ITAS_PUSH_TABLE).select(VIEW_COLS).in('ticket_id', part);
      check(error);
      for (const r of (data ?? []) as unknown as PushDbRow[]) out.set(r.ticket_id, pushViewOf(r, nowMs, mode, opts.withHeld === true));
    }
    for (const id of ids) if (!out.has(id)) out.set(id, emptyPushView(mode === 'off' ? 'off' : '', mode));
  } catch (err) {
    const code = errCode(err);
    const c = isMissingTableCode(code) ? 'no_table' : 'db_error';
    if (c === 'db_error') console.warn(`[itas-push] 상태 읽기 실패(${code})`);
    for (const id of ids) out.set(id, emptyPushView(c, mode));
  }
  return out;
}

/** 목록·홈·저장이 쓰는 것 — 상태(값 없음) + 기준값 ack(서버 안에서만 — 응답에 싣지 말 것, C10) */
export type ItasPushAckInfo = { brief: ItasPushBrief; ack: Partial<Record<PushField, string>>; ackAt: string | null };

/** 표가 없거나 못 읽으면 빈 Map(비교는 처리 줄 기준값만으로 — 저장·목록을 막지 않음) */
export async function readItasPushAck(sb: Supa, ticketIds: string[]): Promise<Map<string, ItasPushAckInfo>> {
  const out = new Map<string, ItasPushAckInfo>();
  const ids = [...new Set(ticketIds.map((x) => cleanId(x)).filter((x): x is string => x !== null))];
  if (ids.length === 0) return out;
  try {
    const nowMs = Date.now();
    for (let i = 0; i < ids.length; i += ID_CHUNK) {
      const part = ids.slice(i, i + ID_CHUNK);
      const { data, error } = await sb.from(ITAS_PUSH_TABLE).select(ACK_COLS).in('ticket_id', part);
      check(error);
      type R = Pick<PushDbRow, 'ticket_id' | 'state' | 'queued_at' | 'started_at' | 'attempted_at'> & { ack: unknown; ack_at: string | null };
      for (const r of (data ?? []) as unknown as R[]) {
        out.set(r.ticket_id, { brief: pushBriefOf(r, nowMs), ack: ackOf(r.ack), ackAt: r.ack_at });
      }
    }
  } catch (err) {
    const code = errCode(err);
    if (!isMissingTableCode(code)) console.warn(`[itas-push] 기준값 읽기 실패(${code})`);
    return new Map();
  }
  return out;
}

// ───────── 접수·처리 줄 읽기(읽기만) ─────────

type TicketForPush = {
  id: string;
  vendor: string;
  app_key: string | null;
  sheet_key: string | null;
  cs_sheet_key: string | null;
  merged_into: string | null;
};

async function readTicketForPush(sb: Supa, id: string): Promise<TicketForPush | null> {
  const cols = 'id, vendor, app_key, sheet_key, merged_into';
  let res = await sb.from(ITAS_TICKETS_TABLE).select(`${cols}, cs_sheet_key`).eq('id', id).maybeSingle();
  if (res.error && isMissingCsSheetKeyError(res.error)) {
    // A2 전 — 창구 원격 탭 열쇠 칸 없음
    res = (await sb.from(ITAS_TICKETS_TABLE).select(cols).eq('id', id).maybeSingle()) as typeof res;
  }
  check(res.error);
  const t = res.data as unknown as Partial<TicketForPush> | null;
  if (!t || !t.id) return null;
  return {
    id: t.id,
    vendor: t.vendor ?? '',
    app_key: t.app_key ?? null,
    sheet_key: t.sheet_key ?? null,
    cs_sheet_key: t.cs_sheet_key ?? null,
    merged_into: t.merged_into ?? null,
  };
}

/**
 * 보낼 창구 열쇠 — 앱 > 창구 원격 탭. 없으면 null(M28 못 씀 → 붙일 값).
 * 누적 시트 열쇠(sheet_key)는 **쓰지 않음**(2026-12-10 원인규): 누적 '순2'(I열 '순')는 임대 순번이라 CS 원격 탭 열쇠(A열 순번)와
 * 재료가 달라(진단 sameAsLedgerKey 0/36) 우연히 글자가 같으면 다른 고객 접수에 우리 처리를 쓸 수 있음.
 */
function pushKeyOf(t: TicketForPush): string | null {
  if (t.merged_into) return null;
  if (t.app_key) return t.app_key;
  if (t.cs_sheet_key) return t.cs_sheet_key;
  return null;
}

type WorkForPush = {
  ticket_id: string;
  handler: string;
  start_hm: string;
  end_hm: string;
  result: string;
  handled: string;
  cs_base: unknown;
  updated_at: string;
  updated_by: string;
};
const WORK_PUSH_COLS = 'ticket_id, handler, start_hm, end_hm, result, handled, cs_base, updated_at, updated_by';

// ───────── 잠금 ─────────

/** 잠금 잡기 — started_at 이 비었거나 120초 지났을 때만(조건부 update). 잡으면 그 줄(started_at = 잠금 값), 못 잡거나 줄이 없으면 null */
async function tryLock(sb: Supa, id: string): Promise<PushFullRow | null> {
  const nowMs = Date.now();
  const cutoff = new Date(nowMs - ITAS_PUSH_LOCK_MS).toISOString();
  const { data, error } = await sb
    .from(ITAS_PUSH_TABLE)
    .update({ started_at: new Date(nowMs).toISOString() })
    .eq('ticket_id', id)
    .or(`started_at.is.null,started_at.lt."${cutoff}"`)
    .select(LOCK_COLS);
  check(error);
  const row = ((data ?? []) as unknown as PushFullRow[])[0];
  return row && typeof row.started_at === 'string' ? row : null;
}

/** 줄이 없으면 만듦(처리 줄이 없으면 23503 — 부르는 쪽이 판정) */
async function ensureRow(sb: Supa, id: string): Promise<void> {
  const { error } = await sb.from(ITAS_PUSH_TABLE).upsert({ ticket_id: id }, { onConflict: 'ticket_id', ignoreDuplicates: true });
  check(error);
}

// ───────── 한 번 보내기 ─────────

type RunOpts = {
  trigger: 'auto' | 'manual';
  /** 사람 단추 — 누른 사람 이름. auto 는 저장한 사람(처리 줄 updated_by 가 비었을 때만) */
  by: string;
  include: PushField[];
  seen: Partial<Record<PushField, string | null>>;
  startMs: number;
};

type FinishInput = {
  state: Exclude<PushState, ''>;
  code: string;
  /** 보낸(또는 "보낼 것 없음"으로 본) 처리 줄 updated_at — 실패·시간 초과면 undefined(안 바꿈 — C4) */
  sentWorkAt?: string;
  /** 잠금을 잡은 뒤 읽은 처리 줄 updated_at — 끝낼 때 다시 보고 바뀌었으면 queued(C4) */
  readWorkAt?: string;
  key?: string;
  target?: PushTarget | '';
  db?: '' | 'applied' | 'same';
  sheet?: '' | 'queued' | 'skipped' | 'failed';
  sheetRow?: number | null;
  conflictFields?: PushField[];
  held?: PushHeld;
  ack?: Partial<Record<PushField, string>>;
  called?: boolean;
  inserted?: boolean;
  fields?: PushField[];
  by?: string;
  /** 이 "시트 못 씀"에 자동 다시 보내기를 했음(지난 표시를 이어 가거나 이번에 함) — 끝난 결과도 시트 못 씀일 때만 history 에 표시 */
  autoResent?: boolean;
};

/** 결과 쓰기 — 내 잠금일 때만(started_at = 잠금 값), 잠금 풂. history 에 값 없음(때·이름·열쇠·칸 이름·결과 코드) */
async function finish(sb: Supa, id: string, row: PushFullRow, trigger: 'auto' | 'manual', f: FinishInput): Promise<PushState> {
  const nowIso = new Date().toISOString();
  let state: PushState = f.state;
  if (f.readWorkAt) {
    const { data, error } = await sb.from(ITAS_WORK_TABLE).select('updated_at').eq('ticket_id', id).maybeSingle();
    check(error);
    const now = (data as { updated_at: string } | null)?.updated_at ?? '';
    if (now && now !== f.readWorkAt) state = 'queued'; // 그새 다시 저장됨 — 마지막 저장은 아직 안 감(C4)
  }
  const held = f.held ?? {};
  const entry: Record<string, unknown> = {
    at: nowIso,
    by: (f.by ?? '').slice(0, 20),
    trigger,
    key: f.key ?? '',
    fields: f.fields ?? [],
    held: Object.keys(held),
    db: f.db ?? '',
    sheet: f.sheet ?? '',
    code: f.code,
  };
  // F2 — 자동 다시 보내기 표시는 이번 결과도 "시트 못 씀"일 때만 이어 감(시트에 써졌으면 그 사건은 끝 — 다음 사건은 다시 한 번 됨).
  // 표시가 없는 실행은 칸 자체를 안 넣음(예전 history 와 글자까지 같게)
  if (f.autoResent === true && isSheetMissed({ keyKind: keyKindOf(f.key ?? ''), db: f.db ?? '', sheet: f.sheet ?? '', code: f.code, target: f.target ?? '' })) {
    entry[AUTO_RESENT_MARK] = true;
  }
  const patch: Record<string, unknown> = {
    state,
    code: f.code,
    started_at: null,
    db_result: f.db ?? '',
    sheet_result: f.sheet ?? '',
    sheet_row: f.sheetRow ?? null,
    history: [entry, ...historyOf(row.history)].slice(0, HISTORY_MAX),
  };
  // 보류 칸·409 칸은 계획을 세웠을 때만 새로(키 조회 전에 멈춘 실행은 지난 보류를 그대로 둠 — 상세 [그래도 보내기]가 사라지지 않게)
  if (f.held !== undefined) {
    patch.held = heldJson(held);
    patch.conflict_fields = f.conflictFields ?? [];
  }
  if (state === 'queued') patch.queued_at = nowIso;
  if (f.key) patch.push_key = f.key;
  if (f.target !== undefined) patch.target = f.target;
  if (f.sentWorkAt !== undefined) patch.pushed_work_at = f.sentWorkAt;
  if (f.ack !== undefined) {
    patch.ack = f.ack;
    patch.ack_at = nowIso;
  }
  if (f.inserted) patch.ok_at = nowIso;
  if (f.called && f.by) patch.pushed_by = f.by.slice(0, 20);
  const { data, error } = await sb
    .from(ITAS_PUSH_TABLE)
    .update(patch)
    .eq('ticket_id', id)
    .eq('started_at', row.started_at as string)
    .select('ticket_id');
  check(error);
  if ((data ?? []).length === 0) console.warn('[itas-push] 잠금을 잃어 결과를 못 적음');
  return state;
}

/** 잠금을 잡은 뒤 한 번 — 처리 줄 최신 값 → 키 조회 → 계획 → R2 → 결과(같은 서버 실행 안 — C4·M25) */
async function pushOnce(sb: Supa, id: string, row: PushFullRow, o: RunOpts): Promise<PushState> {
  const T = o.trigger;
  // X1·X2 — 원격 시트 다시 보내기 후보: 잠금을 잡은 뒤 읽은 이 줄의 **결과 칸**으로만 판정(화면 값 안 믿음, state 안 봄 —
  //   저장 직후 queueItasPush 가 state 만 'queued' 로 바꿈). 자동(auto)은 no_sheet_row 한 번만·스위치 — 2026-12-17 F2
  const miss = sheetMissOf(row, T, ITAS_AUTO_SHEET_RESEND);
  // 1) 처리 줄(잠금 잡은 뒤 읽은 값을 보냄 — C4)
  const { data: wData, error: wErr } = await sb.from(ITAS_WORK_TABLE).select(WORK_PUSH_COLS).eq('ticket_id', id).maybeSingle();
  check(wErr);
  const w = wData as unknown as WorkForPush | null;
  if (!w) return finish(sb, id, row, T, { state: 'skipped', code: 'no_work' });
  const workAt = w.updated_at;
  if (T === 'auto' && row.pushed_work_at !== '' && row.pushed_work_at === workAt) {
    // 이미 보냄(앞선 실행이 이 저장을 보냈음 — M42) → 결과는 그대로, 잠금만 풂.
    // (pushed_work_at 은 ok·partial 때만 적으므로 state 가 queued·sending 으로 남아 있으면 그 결과로 되돌림 — 끊김으로 안 보이게)
    const prev = pushStateOfRow(row);
    const fix: Record<string, unknown> = { started_at: null };
    if (prev === 'queued' || prev === 'sending') {
      // partial 판정은 pushOutcome 과 같은 함수(X8) — 지난 결과 칸(열쇠·CS 앱·시트·이유·갈 곳)으로
      const missed = isSheetMissed({ keyKind: keyKindOf(row.push_key), db: row.db_result, sheet: row.sheet_result, code: row.code, target: row.target });
      fix.state = missed ? 'partial' : 'ok';
    }
    const { error } = await sb.from(ITAS_PUSH_TABLE).update(fix).eq('ticket_id', id).eq('started_at', row.started_at as string);
    check(error);
    return (fix.state as PushState | undefined) ?? prev;
  }

  // 2) 접수(읽기만) · 스위치(C8 — 서버가 읽은 업체명) · 이름(M45)
  const t = await readTicketForPush(sb, id);
  if (!t) return finish(sb, id, row, T, { state: 'skipped', code: 'nowhere', readWorkAt: workAt });
  const by = normSpace(T === 'manual' ? o.by : w.updated_by || o.by);
  const allowed0 = pushAllowed(ITAS_PUSH_MODE, ITAS_FEED_SOURCE, [t.vendor]);
  if (allowed0 !== 'ok') return finish(sb, id, row, T, { state: 'skipped', code: allowed0, readWorkAt: workAt });
  if (!by || by.length > 20) return finish(sb, id, row, T, { state: 'skipped', code: 'no_name', readWorkAt: workAt });
  let key = pushKeyOf(t);
  if (!key) return finish(sb, id, row, T, { state: 'skipped', code: 'nowhere', target: 'nowhere', readWorkAt: workAt });

  // 시간: 키 25초 + R2 30초가 남아 있어야 시작(after() 는 page maxDuration 안 — C7). 모자라면 차례 그대로(끊김이면 화면이 🔁)
  if (Date.now() - o.startMs > RUN_BUDGET_MS - NEED_FOR_SEND_MS) {
    const { error } = await sb.from(ITAS_PUSH_TABLE).update({ started_at: null }).eq('ticket_id', id).eq('started_at', row.started_at as string);
    check(error);
    console.warn('[itas-push] 시간이 모자라 보내지 않고 차례로 둠');
    return 'queued';
  }

  // 3) 키 조회 — CS 지금 값(before). 404 + mergedInto 면 그 앱 열쇠로 한 번 더(M25·§6-2.3)
  let got = await lookupKey(key);
  if (got.kind === 'merged') {
    key = got.mergedInto;
    got = await lookupKey(key);
    if (got.kind === 'merged') return finish(sb, id, row, T, { state: 'refused', code: 'use_app_key', key, readWorkAt: workAt });
  }
  if (got.kind === 'gone') return finish(sb, id, row, T, { state: 'refused', code: 'not_found', key, readWorkAt: workAt });
  if (got.kind === 'fail') {
    const code = ['no_key', 'forbidden', 'cs_off', 'bad_request', 'bad_shape'].includes(got.code) ? got.code : 'unreachable';
    console.warn(`[itas-push] 키 조회 실패(${code})`);
    return finish(sb, id, row, T, { state: 'failed', code, key, readWorkAt: workAt });
  }
  const cur = got.row;
  // 4) 받은 줄을 우리 사본에(importer — 우리 접수 표 쓰기는 거기만, C13). 실패해도 보내기는 받은 줄로 계속
  try {
    await refreshFromWindowRow(cur);
  } catch {
    console.warn('[itas-push] 키 조회 줄 반영 실패(보내기는 계속)');
  }
  if (cur.deleted) return finish(sb, id, row, T, { state: 'refused', code: 'deleted', key, readWorkAt: workAt });
  // C8 — 시험 모드면 키 조회로 받은 CS 업체명도
  const allowed1 = pushAllowed(ITAS_PUSH_MODE, ITAS_FEED_SOURCE, [t.vendor, cur.vendor]);
  if (allowed1 !== 'ok') return finish(sb, id, row, T, { state: 'skipped', code: allowed1, key, readWorkAt: workAt });

  // 5) 계획(M26·C1~C3·C6)
  const keyKind: 'app' | 'sheet' = key.startsWith('app:') ? 'app' : 'sheet';
  const ours: PushValues = { handler: w.handler ?? '', result: w.result ?? '', handled: w.handled ?? '', start: w.start_hm ?? '', end: w.end_hm ?? '' };
  const cs: CsValues = {
    handler: cur.handling.handler,
    result: cur.handling.result,
    handled: cur.handling.handled,
    start: cur.handling.start,
    end: cur.handling.end,
  };
  const oldAck = { ack: ackOf(row.ack), ackAt: row.ack_at };
  const base = baseFor({ csBase: { app: baseAppOf(w.cs_base) }, updatedAt: workAt }, oldAck);
  const target = pushTargetOf(cur, kstYmd(Date.now()).slice(0, 7));
  const fromSheet = cur.kind === 'sheet' || cur.stale === true;
  const plan0 = planPush({
    ours,
    cs,
    base,
    target,
    include: T === 'manual' ? o.include : [],
    seen: T === 'manual' ? o.seen : {},
    fromSheet,
    keyKind,
    sheetSeqEmpty: !cur.sheet || (cur.sheet.seq ?? '').trim() === '', // P4 — 키 조회 줄 기준(cur.sheet 없으면 빈칸)
  });
  // X3~X5 — 시트 다시 보내기: 이번 키 조회로 갈 곳이 app_and_sheet(앱 열쇠)일 때만, 분류가 끝난 뒤 같음 칸을 따로 더함(일반 보내기 영향 0)
  const resend = miss.resend && sheetResendTargetOk(keyKind, target) ? withSheetResend(plan0, ours) : null;
  const plan = resend ? resend.plan : plan0;
  if (resend) console.info(`[itas-push] 원격 시트 다시 보내기 ${T}(같음 칸 ${resend.added.length}개 더함)`);
  // 이번 실행이 자동 다시 보내기를 하나(R2 를 실제로 부를 때만 표시로 남김 — 아래 끝내기)
  const autoNow = T === 'auto' && resend !== null && resend.added.length > 0;
  const sameNow: Partial<Record<PushField, string>> = {};
  for (const f of plan.same) {
    const v = cs[f];
    if (typeof v === 'string') sameNow[f] = v;
  }
  const ackAfterLookup = mergeAck(oldAck, workAt, sameNow);
  const common = { key, target, held: plan.held, ack: ackAfterLookup, readWorkAt: workAt, by, autoResent: miss.autoDone };

  if (plan.blocked === 'nowhere') return finish(sb, id, row, T, { ...common, state: 'skipped', code: 'nowhere' });
  if (plan.send.length === 0 && miss.missed) {
    // 지난 결과가 시트 못 씀인데 보낼 칸이 없음 — 대개 CS 가 아직 시트 줄을 안 이어 갈 곳이 app_and_sheet 가 아님(X5 — R2 안 부름),
    // 또는 자동 다시 보내기 대상이 아님(시트 failed·이미 한 번 함·스위치 끔). 사람 🔁·저장 뒤 자동 둘 다(2026-12-17 F2 — 예전엔 🔁 만).
    // 시트는 이번에도 안 썼으니 지난 결과(앱엔 들어감 · 시트 못 씀 · 이유 code)를 그대로 적음 — 'nothing' 으로 덮으면 주황·🔁 가 사라짐.
    const prevDb = row.db_result === 'applied' || row.db_result === 'same' ? row.db_result : '';
    const prevSheet = row.sheet_result === 'skipped' || row.sheet_result === 'failed' ? row.sheet_result : '';
    // 주황 판정은 pushOutcome 과 같은 함수(X8) — 이번 키 조회 갈 곳으로(옛 'ok' + no_sheet_row 줄도 여기서 partial 로 맞춰짐)
    const missedNow = isSheetMissed({ keyKind: keyKindOf(row.push_key), db: prevDb, sheet: prevSheet, code: row.code, target });
    // 보류(blocked — 가린 번호 등)로 못 보낸 칸이 남아 있으면 "저장한 처리를 보냄" 표시(sentWorkAt)는 안 적음(검사실 권고 — 안 보낸 표시가 지워지지 않게)
    const heldBlocked = Object.values(plan.held).some((h) => h?.reason === 'blocked');
    return finish(sb, id, row, T, {
      ...common,
      state: missedNow ? 'partial' : 'ok',
      code: row.code,
      db: prevDb,
      sheet: prevSheet,
      sheetRow: row.sheet_row,
      ...(heldBlocked ? {} : { sentWorkAt: workAt }),
    });
  }
  if (plan.send.length === 0) {
    const anyBlocked = Object.values(plan.held).some((h) => h?.reason === 'blocked');
    if (anyBlocked) return finish(sb, id, row, T, { ...common, state: 'skipped', code: 'blocked' });
    return finish(sb, id, row, T, { ...common, state: 'ok', code: 'nothing', sentWorkAt: workAt });
  }

  // 6) 본문(8,000바이트·가린 번호 두 번째 검사 — C6)
  const built = buildHandlingBody({ key, send: plan.send, ours, cs, by });
  if ('error' in built) {
    const code = built.error === 'no_name' ? 'no_name' : built.error === 'too_big' ? 'too_big' : built.error === 'bad_key' ? 'nowhere' : 'blocked';
    return finish(sb, id, row, T, { ...common, state: 'skipped', code });
  }

  // 7) 보내는 중 표시(내 잠금일 때만 — 못 하면 R2 를 부르지 않음)
  const mark = await sb
    .from(ITAS_PUSH_TABLE)
    .update({ state: 'sending', attempted_at: new Date().toISOString(), attempts: (Number(row.attempts) || 0) + 1, push_key: key, target })
    .eq('ticket_id', id)
    .eq('started_at', row.started_at as string)
    .select('ticket_id');
  check(mark.error);
  if ((mark.data ?? []).length === 0) {
    console.warn('[itas-push] 잠금을 잃어 보내지 않음');
    return 'queued';
  }

  // 8) R2(30초 — window.ts). before = 3) 의 키 조회 값(C4·§12-1.4)
  const call = await sendHandling(built.body);
  const out = pushOutcome(call, keyKind, target);
  if (call.kind === 'fail' || out.state === 'failed') console.warn(`[itas-push] 보내기 결과 ${out.state}(${out.code})`);

  // 9) 결과 — 들어간 칸은 ack(보낸 뒤 CS == 우리 — M31), 409 conflict 칸은 보류로(상세에만)
  const inserted = out.state === 'ok' || out.state === 'partial';
  const held: PushHeld = { ...plan.held };
  if (out.state === 'conflict') {
    for (const f of out.conflictFields) {
      const c = out.current?.[f];
      held[f] = { reason: 'cs_changed', cs: typeof c === 'string' ? c : cs[f], note: 'CS 에서 바뀌어 안 보냈어요' };
    }
  }
  let ack = ackAfterLookup;
  if (inserted && out.current) {
    const now: Partial<Record<PushField, string>> = { ...sameNow };
    for (const f of PUSH_FIELDS) {
      const c = out.current[f];
      if (typeof c === 'string' && sameHandlingValue(f, ours[f], c, fromSheet)) now[f] = c;
    }
    ack = mergeAck(oldAck, workAt, now);
  }
  const state = await finish(sb, id, row, T, {
    ...common,
    held,
    ack,
    state: out.state,
    code: out.code,
    db: out.db,
    sheet: out.sheet,
    sheetRow: out.sheetRow,
    conflictFields: out.conflictFields,
    sentWorkAt: inserted ? workAt : undefined,
    called: true,
    inserted,
    fields: plan.send,
    autoResent: miss.autoDone || autoNow,
  });
  // 10) 받은 CS 지금 값을 우리 사본에(importer — _freshAt)
  const current = call.kind === 'reply' ? call.reply.current : null;
  if (inserted && current) {
    try {
      await applyPushedHandling(id, current);
    } catch {
      console.warn('[itas-push] 보낸 뒤 값 반영 실패');
    }
  }
  return state;
}

function pushStateOfRow(row: PushFullRow): PushState {
  const s = row.state as PushState;
  return ['', 'queued', 'sending', 'ok', 'partial', 'skipped', 'conflict', 'refused', 'failed'].includes(s) ? s : '';
}

/** 잠금을 잡은 채로 pushOnce — 예외면 한 번만 failed 'error' 로 적고 끝(다시 부르기·루프 없음 — C7) */
async function runLocked(sb: Supa, id: string, row: PushFullRow, o: RunOpts): Promise<void> {
  try {
    await pushOnce(sb, id, row, o);
  } catch (err) {
    console.warn(`[itas-push] 보내기 중 멈춤(${errCode(err)})`);
    try {
      await sb
        .from(ITAS_PUSH_TABLE)
        .update({ state: 'failed', code: 'error', started_at: null })
        .eq('ticket_id', id)
        .eq('started_at', row.started_at as string);
    } catch {
      // 기록도 못 하면 잠금은 120초 뒤 풀림 → 화면이 "끊김"(M44)
    }
  }
}

// ───────── 차례(저장 액션) ─────────

/**
 * 저장 성공 직후(M41) — 스위치·시험 대상·보낼 곳·이름 확인 → 보낼 대상이면 state 'queued'(보내는 중인 줄은 state 를 안 바꿈 — 잠금 주인이 끝에 최신 값을 봄).
 * 대상 아님(off·test_only)이면 표에 안 씀. 이름 없음(M45)·보낼 곳 없음은 skipped 로 적음(다시 열어도 같은 상자).
 * **예외를 던지지 않음** — 표 없음·DB 실패도 view 로(저장 결과를 실패로 돌리지 않음, §12-3 8). run = after() 로 보낼지.
 */
export async function queueItasPush(ticketId: string, workUpdatedAt: string, by: string): Promise<{ push: ItasPushViewFull; run: boolean }> {
  const mode = effectivePushMode();
  const id = cleanId(ticketId);
  if (!id || typeof workUpdatedAt !== 'string' || workUpdatedAt === '' || workUpdatedAt.length > 64) {
    return { push: emptyPushView('error', mode), run: false };
  }
  if (mode === 'off') {
    // C8 — 꺼짐: 표에 안 씀. 상자는 지금 줄(있으면 지난 결과) 또는 'off'/'no_table'
    const v = (await readItasPush([id], { withHeld: true })).get(id) ?? emptyPushView('off', mode);
    return { push: v, run: false };
  }
  if (!isSupabaseConfigured()) return { push: emptyPushView('db_error', mode), run: false };
  try {
    const sb = createAdminClient();
    const t = await readTicketForPush(sb, id);
    if (!t) return { push: emptyPushView('nowhere', mode), run: false };
    const allowed = pushAllowed(ITAS_PUSH_MODE, ITAS_FEED_SOURCE, [t.vendor]);
    if (allowed !== 'ok') return { push: emptyPushView(allowed, mode), run: false };
    const name = normSpace(by);
    const key = pushKeyOf(t);
    const skip = !key ? 'nowhere' : !name || name.length > 20 ? 'no_name' : '';
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const cur = await sb.from(ITAS_PUSH_TABLE).select('state, started_at').eq('ticket_id', id).maybeSingle();
    check(cur.error);
    const c = cur.data as { state: string; started_at: string | null } | null;
    const patchFull: Record<string, unknown> = skip
      ? { state: 'skipped', code: skip, queued_at: nowIso, queued_work_at: workUpdatedAt }
      : { state: 'queued', queued_at: nowIso, queued_work_at: workUpdatedAt };
    let wrote = false;
    if (!c) {
      const ins = await sb.from(ITAS_PUSH_TABLE).insert({ ticket_id: id, ...patchFull });
      if (!ins.error) wrote = true;
      else if (ins.error.code !== '23505') check(ins.error); // 23505 = 그새 누가 만듦 → 아래 update
    }
    if (!wrote) {
      const startedMs = Date.parse(c?.started_at ?? '');
      const lockAlive = Number.isFinite(startedMs) && nowMs - startedMs < ITAS_PUSH_LOCK_MS;
      // 보내는 중(잠금 살아 있음)이면 state 는 그대로 — 잠금 주인이 끝낼 때 처리 줄이 바뀐 걸 보고 queued 로(C4)
      const patch = lockAlive ? { queued_at: nowIso, queued_work_at: workUpdatedAt } : patchFull;
      const { error } = await sb.from(ITAS_PUSH_TABLE).update(patch).eq('ticket_id', id);
      check(error);
    }
    const v = (await readItasPush([id], { withHeld: true })).get(id) ?? emptyPushView(skip || 'queued', mode);
    return { push: v, run: !skip };
  } catch (err) {
    const code = errCode(err);
    const c = isMissingTableCode(code) ? 'no_table' : 'db_error';
    if (c === 'db_error') console.warn(`[itas-push] 차례 넣기 실패(${code})`);
    return { push: emptyPushView(c, mode), run: false };
  }
}

// ───────── 저절로(after() 전용) ─────────

/**
 * 저장 성공 뒤 after() 에서만(C7). 잠금 → 못 잡으면 2초마다 최대 50초 → 그래도 못 잡으면 끝('queued' 그대로 — 화면 M44).
 * 잡으면 한 번 보내고 끝. 예외는 로그(code)만, 다시 부르지 않음.
 */
export async function runItasAutoPush(ticketId: string, by: string): Promise<void> {
  const startMs = Date.now();
  const id = cleanId(ticketId);
  if (!id) return;
  if (effectivePushMode() === 'off') return; // C8
  if (!isSupabaseConfigured()) return;
  try {
    const sb = createAdminClient();
    let row = await tryLock(sb, id);
    while (!row) {
      if (Date.now() - startMs + LOCK_POLL_MS > ITAS_PUSH_WAIT_MS) {
        console.info('[itas-push] 자동 보내기 — 잠금을 못 잡아 차례로 둠');
        return;
      }
      await sleep(LOCK_POLL_MS);
      row = await tryLock(sb, id);
    }
    await runLocked(sb, id, row, { trigger: 'auto', by: typeof by === 'string' ? by : '', include: [], seen: {}, startMs });
  } catch (err) {
    console.warn(`[itas-push] 자동 보내기 멈춤(${errCode(err)})`);
  }
}

// ───────── 사람 단추(pushItasTicketNow 전용) ─────────

export type PushNowCore = { ok: true; push: ItasPushViewFull } | { ok: false; code: 'busy' | 'off' | 'test_only' | 'no_name' | 'invalid' | 'no_table' | 'db_error'; error: string };

function cleanNowInput(raw: PushNowInput): { id: string; include: PushField[]; seen: Partial<Record<PushField, string | null>>; by: string } | null {
  const id = cleanId(raw?.ticketId);
  if (!id) return null;
  const include: PushField[] = [];
  if (raw.include !== undefined && !Array.isArray(raw.include)) return null;
  for (const f of raw.include ?? []) {
    if (!(PUSH_FIELDS as readonly string[]).includes(f as string)) return null;
    if (!include.includes(f)) include.push(f);
  }
  const seen: Partial<Record<PushField, string | null>> = {};
  if (raw.seen !== undefined && raw.seen !== null) {
    if (!isObj(raw.seen)) return null;
    for (const [k, v] of Object.entries(raw.seen)) {
      if (!(PUSH_FIELDS as readonly string[]).includes(k)) return null;
      if (v !== null && (typeof v !== 'string' || v.length > 4000)) return null;
      seen[k as PushField] = v;
    }
  }
  return { id, include, seen, by: typeof raw.by === 'string' ? raw.by.replace(/\u0000/g, '') : '' };
}

/**
 * [CS 로 다시 보내기]·[그래도 보내기] — 그 요청 안에서 끝까지(키 25 + R2 30초). 잠금을 못 잡으면 바로 busy.
 * include = [그래도 보내기] 칸, seen = 화면이 본 CS 값(서버 키 조회 값과 다르면 그 칸은 cs_moved 로 보류 — before 로 쓰지 않음, §12-1.4).
 */
export async function pushItasNow(input: PushNowInput): Promise<PushNowCore> {
  const startMs = Date.now();
  const inp = cleanNowInput(input);
  if (!inp) return { ok: false, code: 'invalid', error: '보내기 요청이 올바르지 않아요 — 새로 보기를 눌러 주세요' };
  const mode = effectivePushMode();
  if (mode === 'off') return { ok: false, code: 'off', error: 'CS 로 보내기가 꺼져 있어요 — [CS 에 붙일 값]으로 직접 적어 주세요' };
  const name = normSpace(inp.by);
  if (!name || name.length > 20) return { ok: false, code: 'no_name', error: '보내는 사람 이름을 적어 주세요(20자까지)' };
  if (!isSupabaseConfigured()) return { ok: false, code: 'db_error', error: 'Supabase 설정이 필요해요' };
  try {
    const sb = createAdminClient();
    const t = await readTicketForPush(sb, inp.id);
    if (!t) return { ok: false, code: 'invalid', error: '접수를 찾을 수 없어요' };
    if (mode === 'test' && !isTestVendor(t.vendor)) {
      return { ok: false, code: 'test_only', error: '시험 중이라 이 접수는 CS 로 안 보내요(업체 이름에 시험·테스트가 든 접수만)' };
    }
    try {
      await ensureRow(sb, inp.id);
    } catch (err) {
      if (errCode(err) === '23503') return { ok: false, code: 'invalid', error: '처리 줄이 아직 없어요 — 화면을 새로 열어 주세요' };
      throw err;
    }
    const row = await tryLock(sb, inp.id);
    if (!row) return { ok: false, code: 'busy', error: 'CS 로 보내는 중이에요 — 잠시 뒤 다시 확인해 주세요' };
    await runLocked(sb, inp.id, row, { trigger: 'manual', by: name, include: inp.include, seen: inp.seen, startMs });
    const v = (await readItasPush([inp.id], { withHeld: true })).get(inp.id) ?? emptyPushView('db_error', mode);
    return { ok: true, push: v };
  } catch (err) {
    const code = errCode(err);
    if (isMissingTableCode(code)) return { ok: false, code: 'no_table', error: 'CS 로 보내기 표가 아직 없어요 — SQL A2 먼저 실행해 주세요' };
    console.warn(`[itas-push] 단추 보내기 실패(${code})`);
    return { ok: false, code: 'db_error', error: `CS 로 보내지 못했어요(오류 ${code}) — 잠시 뒤 다시 해 보세요` };
  }
}
