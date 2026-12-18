import 'server-only';
import { appEventTimeLines, firstEventProp, patchEventProps, rewriteSummaryPrefix } from '@/lib/icsPatch';
import { eventHref, isNaverCalDavConfigured, putEventByHref, readEventByHref } from '@/lib/naverCaldav';
import { createAdminClient, isSupabaseConfigured, ITAS_TICKETS_TABLE, ITAS_WORK_TABLE } from '@/lib/supabase/server';
import { ITAS_CAL_MOVE_ENABLED, ITAS_CAL_MOVE_MAX_DAYS, ITAS_CAL_NAME, ITAS_CAL_SAVE_MODE, ITAS_CAL_TITLE_ENABLED } from './calendarConfig';
import {
  changedOnly,
  cleanCalCode,
  confirmUncertainPrefix,
  decideTitle,
  doneLine,
  doneWantOf,
  eventShapeProblem,
  eventWhen,
  historyOf,
  icsCompleted,
  isTransferResult,
  isYmd,
  itasEventUid,
  moveDateCheck,
  moveLine,
  moveRangeOf,
  MOVE_PROPS,
  SAVE_PROPS,
  saveSatisfied,
  saveTargetOk,
  summaryRaw,
  titleKindOf,
  titleLine,
  titleWantOf,
  withHistory,
  type CalHistoryEntry,
  type CalLine,
  type CalRowBrief,
  type CalState,
  type ItasCalendarEventView,
  type ItasCalendarView,
  type MoveState,
  type TitleState,
  type TitleWant,
} from './calendarPlan';
import { kstYmd } from './normalize';
import type { ItasStatus } from './types';

/*
 * ITAS → 네이버 IT 캘린더 — ITAS 에서 네이버(lib/naverCaldav)를 부르는 **유일한 파일**(C1). 설계 docs/tasks/2026-12-18-itas-calendar-sheet.md
 * 맨 위 "★ 사용자 답"·P1~P9·C17~C30 → §4·§5 → §7 C1~C16.
 *
 * 하는 일 셋(CS 가 IT 캘린더에 만든 그 접수의 일정 하나 — UID 'firstoa-r-<CS 접수 id>' — 에만):
 *   ① 저장 뒤 완료 표시(X-NAVER-COMPLETED — C6·C30) ② 제목 SUMMARY 날 값 앞 처리자 머리 붙이기·떼기(P1~P9) — ①② 는 PUT 한 번(P6)
 *   ③ 상세 상자에서 사람이 고른 날짜로 DTSTART·DTEND 만 옮기기(C7·C24 — 시각·길이 그대로).
 * 안 하는 것(C14·C15·C17): 설명·장소·알림·완료 풀기·일정 만들기·지우기·캘린더 옮기기, it_calendar_events·it_naver_sync_state 쓰기,
 *   it_naver_calendars 넣고 빼기. 결과는 우리 표 it_itas_calendar 에만(SQL 순서표 65 — 블록 C1).
 * 스위치(calendarConfig): 꺼져 있으면 열쇠·DB·네이버 전에 멈춤(C27·C28). 'test' 는 pushPlan.isTestVendor 와 같은 판정(C26).
 * 잠금(C11): started_at — 비었거나 60초 지났을 때만 조건부 update, 줄이 없으면 insert(23505 = 다른 쪽이 먼저). 잡은 값이 같을 때만 결과를 적고 풂.
 * 쓰기(C4·C8·C9·C23): 읽기 = readEventByHref(PROPFIND → GET). 404 면 no_event(만들지 않음). 버전(etag) 없으면 안 씀. If-Match PUT,
 *   412 면 **한 번만** 다시 읽어 전부 다시 판정(그 사이 CS 가 완료했거나 날짜가 바뀌었으면 conflict). 자동 재시도 0.
 *   401·403 → refused no_permission · 429 → failed quota · 5xx·시간 초과·끊김 → uncertain(쓰였는지 모름 — 사람이 상자를 새로 봄).
 * 로그 = `[itas-cal]` + code·ms 만(UID·제목·캘린더 id·주소·이름 금지 — C13). Supabase 오류도 code 만. 오류 글(message)은 상태 숫자만 뽑고 버림.
 */

type Supa = ReturnType<typeof createAdminClient>;
type DbError = { code?: string | null } | null | undefined;

const CAL_TABLE = 'it_itas_calendar';
const NAVER_CALENDARS_TABLE = 'it_naver_calendars';
const SYNC_STATE_TABLE = 'it_naver_sync_state';

/** 잠금 시간(C11) — 읽기 16초 + 쓰기 8초, 412 면 두 번(최대 약 48초) 안에 듦 */
const LOCK_MS = 60_000;
/** 저장 뒤 after() 가 잠금을 기다리는 최대 시간(사람 단추는 기다리지 않고 busy) */
const SAVE_LOCK_WAIT_MS = 20_000;
const LOCK_POLL_MS = 2_000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CAL_COLS =
  'ticket_id, uid, done_state, done_at, title_state, title_prefix, move_state, moved_to, moved_time, moved_at, moved_by, code, started_at, attempted_at, history, updated_at';

class CalDbError extends Error {
  constructor(readonly pgCode: string) {
    super('itas-cal-db');
  }
}

function check(error: DbError): void {
  if (error) throw new CalDbError(String(error.code ?? '?').slice(0, 12));
}
function errCode(err: unknown): string {
  return err instanceof CalDbError ? err.pgCode : 'exception';
}
function isMissingTableCode(code: string): boolean {
  return code === '42P01' || code === 'PGRST205';
}
function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
function cleanId(v: unknown): string | null {
  return typeof v === 'string' && UUID_RE.test(v) ? v.toLowerCase() : null;
}
/** 이름(by) — 앞뒤 공백·여러 칸 정리, 20자(DB moved_by 검사) */
function cleanBy(v: unknown): string {
  const s = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim() : '';
  return Array.from(s).slice(0, 20).join('');
}
function log(what: string, code: string, startMs: number): void {
  console.info(`[itas-cal] ${what} code=${cleanCalCode(code) || 'none'} ms=${Date.now() - startMs}`);
}

// ───────── 줄 모양 ─────────

type CalRow = {
  ticket_id: string;
  uid: string;
  done_state: string;
  done_at: string | null;
  title_state: string;
  title_prefix: string;
  move_state: string;
  moved_to: string | null;
  moved_time: string;
  moved_at: string | null;
  moved_by: string;
  code: string;
  started_at: string | null;
  attempted_at: string | null;
  history: unknown;
  updated_at: string;
};

type CalPatch = Partial<
  Pick<
    CalRow,
    | 'uid'
    | 'done_state'
    | 'done_at'
    | 'title_state'
    | 'title_prefix'
    | 'move_state'
    | 'moved_to'
    | 'moved_time'
    | 'moved_at'
    | 'moved_by'
    | 'code'
    | 'attempted_at'
  >
>;

const STATUSES: readonly ItasStatus[] = ['대기', '처리중', '보류', '이관', '완료'];

type Ctx = {
  ticket: { id: string; app_key: string | null; vendor: string; merged_into: string | null };
  work: { status: ItasStatus; handler: string; result: string; humanSaved: boolean } | null;
};

/** 접수(UID 재료·업체명·합쳐짐)와 처리 줄(상태·처리자·처리여부·저장한 사람 있음) — 필요한 칸만 */
async function readCtx(sb: Supa, id: string): Promise<Ctx | null> {
  const [t, w] = await Promise.all([
    sb.from(ITAS_TICKETS_TABLE).select('id, app_key, vendor, merged_into').eq('id', id).maybeSingle(),
    sb.from(ITAS_WORK_TABLE).select('ticket_id, status, handler, result, updated_by').eq('ticket_id', id).maybeSingle(),
  ]);
  check(t.error);
  check(w.error);
  const tr = t.data as { id: string; app_key: string | null; vendor: string | null; merged_into: string | null } | null;
  if (!tr) return null;
  const wr = w.data as { status: string; handler: string | null; result: string | null; updated_by: string | null } | null;
  return {
    ticket: { id: tr.id, app_key: tr.app_key ?? null, vendor: tr.vendor ?? '', merged_into: tr.merged_into ?? null },
    work: wr
      ? {
          status: STATUSES.includes(wr.status as ItasStatus) ? (wr.status as ItasStatus) : '대기',
          handler: wr.handler ?? '',
          result: wr.result ?? '',
          humanSaved: (wr.updated_by ?? '') !== '',
        }
      : null,
  };
}

/** 우리 표 한 줄 — 표 없음(42P01/PGRST205)이면 'no_table', 그 밖 오류는 던짐 */
async function readCalRow(sb: Supa, id: string): Promise<CalRow | null | 'no_table'> {
  const { data, error } = await sb.from(CAL_TABLE).select(CAL_COLS).eq('ticket_id', id).maybeSingle();
  if (error) {
    const code = String(error.code ?? '?').slice(0, 12);
    if (isMissingTableCode(code)) return 'no_table';
    throw new CalDbError(code);
  }
  return (data as unknown as CalRow | null) ?? null;
}

function briefOf(row: CalRow | null): CalRowBrief | null {
  return row ? { uid: row.uid ?? '', done_state: row.done_state ?? '', title_state: row.title_state ?? '', title_prefix: row.title_prefix ?? '', code: row.code ?? '' } : null;
}

function isBusy(row: CalRow | null): boolean {
  if (!row || !row.started_at) return false;
  const ms = Date.parse(row.started_at);
  return Number.isFinite(ms) && Date.now() - ms < LOCK_MS;
}

/** 마지막 제목 시도가 '모름'이었나(C29 — 네이버를 다시 읽어 확정할 일이 남음) */
function lastTitleUncertain(row: CalRow | null): boolean {
  if (!row) return false;
  const last = historyOf(row.history).find((h) => h.kind === 'title');
  return !!last && last.state === 'uncertain';
}

// ───────── 잠금 ─────────

/** 잠금 잡기 — 줄이 있으면 started_at 비었거나 60초 지났을 때만 조건부 update, 없으면 insert(23505 = 다른 쪽이 먼저). 23503(처리 줄 없음)은 던짐 */
async function lockRow(sb: Supa, id: string): Promise<CalRow | 'busy'> {
  const nowMs = Date.now();
  const cutoff = new Date(nowMs - LOCK_MS).toISOString();
  const nowIso = new Date(nowMs).toISOString();
  const up = await sb
    .from(CAL_TABLE)
    .update({ started_at: nowIso })
    .eq('ticket_id', id)
    .or(`started_at.is.null,started_at.lt."${cutoff}"`)
    .select(CAL_COLS);
  check(up.error);
  const got = ((up.data ?? []) as unknown as CalRow[])[0];
  if (got && typeof got.started_at === 'string') return got;
  const ins = await sb.from(CAL_TABLE).insert({ ticket_id: id, started_at: nowIso }).select(CAL_COLS);
  if (ins.error) {
    if (String(ins.error.code ?? '') === '23505') return 'busy';
    check(ins.error);
  }
  const made = ((ins.data ?? []) as unknown as CalRow[])[0];
  return made && typeof made.started_at === 'string' ? made : 'busy';
}

/** 결과 쓰기 + 잠금 풀기 — 내가 잡은 잠금일 때만(started_at = 잡은 값). 실패해도 던지지 않음(로그 code 만) */
async function finishLocked(sb: Supa, row: CalRow, patch: CalPatch, entries: CalHistoryEntry[]): Promise<boolean> {
  try {
    const { data, error } = await sb
      .from(CAL_TABLE)
      // entries 는 일어난 차례로 쌓였으니 뒤집어 최신을 앞에(historyOf·C29 는 앞에서부터 찾음)
      .update({ ...patch, started_at: null, history: withHistory(row.history, [...entries].reverse()) })
      .eq('ticket_id', row.ticket_id)
      .eq('started_at', row.started_at as string)
      .select('ticket_id');
    if (error) {
      console.warn(`[itas-cal] 결과 쓰기 실패 code=${String(error.code ?? '?').slice(0, 12)}`);
      // 잠금만이라도 풂(결과 글은 못 남김 — 상자를 새로 보면 네이버 값으로 확인)
      await sb.from(CAL_TABLE).update({ started_at: null, code: 'db_error' }).eq('ticket_id', row.ticket_id).eq('started_at', row.started_at as string);
      return false;
    }
    if (!data || data.length === 0) {
      console.warn('[itas-cal] 결과 쓰기 code=lock_lost');
      return false;
    }
    return true;
  } catch {
    console.warn('[itas-cal] 결과 쓰기 code=exception');
    return false;
  }
}

// ───────── 네이버 ─────────

/** 오류 글에서 HTTP 상태 숫자만(글 자체는 버림) */
function statusOfError(err: unknown): number | null {
  const msg = err instanceof Error ? err.message : '';
  const m = /\((\d{3})\)/.exec(msg);
  return m ? Number(m[1]) : null;
}
function isTimeoutError(err: unknown): boolean {
  const n = err instanceof Error ? err.name : '';
  return n === 'TimeoutError' || n === 'AbortError';
}

type NaverRead = { kind: 'ok'; ics: string; etag: string | null } | { kind: 'none' } | { kind: 'fail'; state: 'refused' | 'failed'; code: string };

async function readNaver(href: string): Promise<NaverRead> {
  try {
    const r = await readEventByHref(href);
    if (!r) return { kind: 'none' };
    return { kind: 'ok', ics: r.ics, etag: r.etag };
  } catch (err) {
    const s = statusOfError(err);
    if (s === 401 || s === 403) return { kind: 'fail', state: 'refused', code: 'no_permission' };
    if (s === 429) return { kind: 'fail', state: 'failed', code: 'quota' };
    if (isTimeoutError(err)) return { kind: 'fail', state: 'failed', code: 'read_timeout' };
    return { kind: 'fail', state: 'failed', code: 'read_failed' };
  }
}

type PutOutcome = { kind: 'ok' } | { kind: 'conflict' } | { kind: 'fail'; state: CalState; code: string };

/** If-Match PUT 한 번(자동 재시도 0 — C9). 결과를 낱말로 */
async function putNaver(href: string, ics: string, etag: string): Promise<PutOutcome> {
  try {
    const r = await putEventByHref(href, ics, etag);
    return r === 'conflict' ? { kind: 'conflict' } : { kind: 'ok' };
  } catch (err) {
    const s = statusOfError(err);
    if (s === 401 || s === 403) return { kind: 'fail', state: 'refused', code: 'no_permission' };
    if (s === 429) return { kind: 'fail', state: 'failed', code: 'quota' };
    if (s === 404) return { kind: 'fail', state: 'no_event', code: 'gone' };
    if (s !== null && s >= 400 && s < 500) return { kind: 'fail', state: 'failed', code: `http_${s}` };
    if (s !== null && s >= 500) return { kind: 'fail', state: 'uncertain', code: 'server_error' };
    if (isTimeoutError(err)) return { kind: 'fail', state: 'uncertain', code: 'timeout' };
    return { kind: 'fail', state: 'uncertain', code: 'network' };
  }
}

type Target = { kind: 'ok'; href: string } | { kind: 'fail'; state: 'no_calendar' | 'failed'; code: string };

/** 캘린더(이름이 정확히 같은 줄 하나 — C3) → 일정 주소(우리 동기화 상태 표에 그 UID·캘린더 줄이 딱 하나면 그 주소, 아니면 eventHref) */
async function targetOf(sb: Supa, uid: string): Promise<Target> {
  if (!isNaverCalDavConfigured()) return { kind: 'fail', state: 'failed', code: 'no_key' };
  const cal = await sb.from(NAVER_CALENDARS_TABLE).select('id, name').eq('name', ITAS_CAL_NAME);
  check(cal.error);
  const cals = ((cal.data ?? []) as { id: string | null; name: string | null }[]).filter((c) => c.name === ITAS_CAL_NAME && typeof c.id === 'string' && c.id !== '');
  if (cals.length !== 1) return { kind: 'fail', state: 'no_calendar', code: 'no_calendar' };
  const calId = cals[0].id as string;
  const st = await sb.from(SYNC_STATE_TABLE).select('href').eq('uid', uid).eq('calendar_id', calId);
  if (st.error) console.warn(`[itas-cal] 일정 주소 찾기 code=${String(st.error.code ?? '?').slice(0, 12)} — 만든 주소로`);
  const hrefs = ((st.error ? [] : st.data ?? []) as { href: string | null }[]).filter((r) => typeof r.href === 'string' && r.href !== '');
  return { kind: 'ok', href: hrefs.length === 1 ? (hrefs[0].href as string) : eventHref(calId, uid) };
}

function dtstartRaw(ics: string): string {
  const p = firstEventProp(ics, 'DTSTART');
  return p ? `${p.params}:${p.value.trim()}` : '';
}

// ───────── 저장 뒤 완료 표시 + 제목 머리(①② — PUT 한 번) ─────────

type Res<S> = { state: S; code: string } | null;
export type CalSaveOutcome = { done: Res<CalState>; title: Res<TitleState>; code: string };

function overallCode(done: Res<string>, title: Res<string>): string {
  const okish = (s: string) => s === 'ok' || s === 'already' || s === 'same' || s === '';
  if (done && !okish(done.state)) return done.code;
  if (title && !okish(title.state)) return title.code;
  return done?.code || title?.code || '';
}

/**
 * 잠금을 잡은 뒤 한 번. force = 사람 [다시 하기](우리 표가 됐다고 해도 네이버를 다시 읽어 판정).
 * 처리 줄·접수는 잠금 뒤에 새로 읽은 ctx. 결과를 우리 표에 적고 잠금을 풂(예외여도 풂).
 */
async function runSaveLocked(sb: Supa, row: CalRow, ctx: Ctx, by: string, force: boolean): Promise<CalSaveOutcome> {
  const nowIso = () => new Date().toISOString();
  const patch: CalPatch = {};
  const entries: CalHistoryEntry[] = [];
  let done: Res<CalState> = null;
  let title: Res<TitleState> = null;
  let finished = false;

  const setDone = (state: CalState, code: string) => {
    done = { state, code: cleanCalCode(code) };
    patch.done_state = state;
    if (state === 'ok') patch.done_at = nowIso();
    entries.push({ at: nowIso(), kind: 'done', state, code: cleanCalCode(code), by });
  };
  const setTitle = (state: TitleState, code: string, prefix: string | null, tried?: string) => {
    title = { state, code: cleanCalCode(code) };
    patch.title_state = state;
    if (prefix !== null) patch.title_prefix = prefix;
    const e: CalHistoryEntry = { at: nowIso(), kind: 'title', state, code: cleanCalCode(code), by };
    if (tried !== undefined) e.prefix = tried;
    else if (prefix !== null) e.prefix = prefix;
    entries.push(e);
  };

  try {
    const work = ctx.work;
    if (!work) {
      patch.code = 'no_work';
      return { done, title, code: 'no_work' };
    }
    const uid = itasEventUid(ctx.ticket.app_key);
    const wantDone = doneWantOf(work);
    const tw: TitleWant = titleWantOf(work, ITAS_CAL_TITLE_ENABLED);
    const history = historyOf(row.history);
    const uncertainTitle = lastTitleUncertain(row);

    if (!uid) {
      patch.uid = '';
      if (wantDone) setDone('no_uid', 'no_uid');
      if (tw.kind === 'add' || tw.kind === 'bad') setTitle('no_uid', 'no_uid', null);
      patch.code = 'no_uid';
      return { done, title, code: 'no_uid' };
    }
    patch.uid = uid;

    const sameUid = (row.uid ?? '') === uid;
    const needDone = wantDone && (force || !(sameUid && (row.done_state === 'ok' || row.done_state === 'already')));
    let needTitle = false;
    if (tw.kind === 'add') needTitle = force || uncertainTitle || !(sameUid && row.title_prefix === tw.prefix);
    else if (tw.kind === 'remove') needTitle = (row.title_prefix ?? '') !== '' || uncertainTitle;
    if (tw.kind === 'bad') setTitle('bad_name', 'bad_name', null);

    if (!needDone && !needTitle) {
      patch.code = overallCode(done, title);
      return { done, title, code: patch.code };
    }

    const target = await targetOf(sb, uid);
    if (target.kind === 'fail') {
      if (needDone) setDone(target.state, target.code);
      if (needTitle) setTitle(target.state, target.code, null);
      patch.code = target.code;
      return { done, title, code: target.code };
    }

    let stored = row.title_prefix ?? '';
    let confirmedOnce = false;
    let first: { completed: boolean; when: string } | null = null;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const read = await readNaver(target.href);
      patch.attempted_at = nowIso();
      if (read.kind === 'none') {
        if (needDone) setDone('no_event', 'no_event');
        if (needTitle) setTitle('no_event', 'no_event', null);
        break;
      }
      if (read.kind === 'fail') {
        if (needDone) setDone(read.state, read.code);
        if (needTitle) setTitle(read.state, read.code, null);
        break;
      }
      const ics = read.ics;
      const shape = eventShapeProblem(ics, uid); // C5
      if (shape) {
        if (needDone) setDone('refused', shape);
        if (needTitle) setTitle('refused', shape, null);
        break;
      }
      const completed = icsCompleted(ics);
      const when = dtstartRaw(ics);
      // C23 — 412 뒤 다시 읽었을 때 그 사이 완료됐거나 날짜가 바뀌었으면 쓰지 않음
      if (first && ((!first.completed && completed) || first.when !== when)) {
        if (needDone) setDone('conflict', 'changed_meanwhile');
        if (needTitle) setTitle('conflict', 'changed_meanwhile', null);
        break;
      }
      if (!first) first = { completed, when };

      const raw = summaryRaw(ics);
      // C29 — 지난 '모름' 시도가 실제로 들어갔는지 지금 제목으로 확정
      if (!confirmedOnce) {
        confirmedOnce = true;
        const confirmed = confirmUncertainPrefix(history, raw);
        if (confirmed !== null && confirmed !== stored) {
          stored = confirmed;
          patch.title_prefix = confirmed;
          entries.push({ at: nowIso(), kind: 'title', state: 'ok', code: 'confirmed', by, prefix: confirmed });
        } else if (confirmed !== null) {
          entries.push({ at: nowIso(), kind: 'title', state: 'ok', code: 'confirmed', by, prefix: confirmed });
        }
      }

      const doneAct: 'none' | 'already' | 'write' = needDone ? (completed ? 'already' : 'write') : 'none';
      const tDec = needTitle ? decideTitle(raw, stored, tw) : null;
      let next = ics;
      if (doneAct === 'write') next = patchEventProps(next, { completed: true });
      if (tDec?.write) {
        const r = rewriteSummaryPrefix(next, tDec.write.remove, tDec.write.add);
        if (r !== null) next = r;
      }
      const titleWrites = !!tDec?.write && next !== ics;

      const recordNoWrite = () => {
        if (doneAct === 'already') setDone('already', 'already');
        if (tDec && !tDec.write) setTitle(tDec.state, tDec.code, tDec.prefix);
        else if (tDec && tDec.write && !titleWrites) setTitle('same', 'same', stored);
      };

      if (next === ics) {
        recordNoWrite();
        break;
      }
      // C6·P7 — 바뀐 줄이 SUMMARY·X-NAVER-COMPLETED 뿐인지
      if (!changedOnly(ics, next, SAVE_PROPS)) {
        if (doneAct === 'write') setDone('refused', 'shape_changed');
        else if (doneAct === 'already') setDone('already', 'already');
        if (tDec) {
          if (tDec.write) setTitle('refused', 'shape_changed', null);
          else setTitle(tDec.state, tDec.code, tDec.prefix);
        }
        break;
      }
      if (!read.etag) {
        // C4 — 버전 없이 쓰지 않음
        if (doneAct === 'write') setDone('refused', 'no_etag');
        else if (doneAct === 'already') setDone('already', 'already');
        if (tDec) {
          if (tDec.write) setTitle('refused', 'no_etag', null);
          else setTitle(tDec.state, tDec.code, tDec.prefix);
        }
        break;
      }
      const put = await putNaver(target.href, next, read.etag);
      patch.attempted_at = nowIso();
      if (put.kind === 'conflict') {
        if (attempt === 0) continue; // C8 — 한 번만 다시 읽어 전부 다시 판정
        if (needDone) setDone('conflict', 'etag_conflict');
        if (needTitle) setTitle('conflict', 'etag_conflict', null);
        break;
      }
      if (put.kind === 'ok') {
        if (doneAct === 'write') setDone('ok', 'done_marked');
        else if (doneAct === 'already') setDone('already', 'already');
        if (tDec) {
          if (tDec.write && titleWrites) setTitle('ok', tDec.code, tDec.prefix);
          else if (tDec.write) setTitle('same', 'same', stored);
          else setTitle(tDec.state, tDec.code, tDec.prefix);
        }
        break;
      }
      // 실패·모름 — 제목은 PUT ok 일 때만 머리를 바꿔 적음(C29: 모름이면 시도한 머리를 history 에만)
      if (doneAct === 'write') setDone(put.state, put.code);
      else if (doneAct === 'already') setDone('already', 'already');
      if (tDec) {
        if (tDec.write) setTitle(put.state as TitleState, put.code, null, tDec.write.add ?? '');
        else setTitle(tDec.state, tDec.code, tDec.prefix);
      }
      break;
    }
    patch.code = overallCode(done, title);
    return { done, title, code: patch.code };
  } catch (err) {
    const code = err instanceof CalDbError ? 'db_error' : 'exception';
    console.warn(`[itas-cal] 저장 길 멈춤 code=${errCode(err)}`);
    patch.code = code;
    return { done, title, code };
  } finally {
    if (!finished) {
      finished = true;
      await finishLocked(sb, row, patch, entries);
    }
  }
}

/**
 * 저장 성공 뒤 after() 에서만(app/itas/actions.ts saveItasTicketWork). 스위치가 꺼져 있으면 첫 줄에서 끝(C27 — 열쇠·DB 전).
 * 'test' 인데 시험 업체가 아니면 아무것도 안 함(우리 표에도 안 씀). 우리 표 기준 이미 원하는 상태면 네이버를 안 부름.
 * 잠금을 못 잡으면 2초마다 최대 20초 기다린 뒤 끝(다른 쪽이 도는 중). 예외는 로그(code)만, 다시 부르지 않음(C9).
 * after() 안이라 requireUser 를 부르지 않음(C12).
 */
export async function runItasCalendarOnSave(ticketId: string, by: string): Promise<void> {
  if (ITAS_CAL_SAVE_MODE === 'off') return;
  const id = cleanId(ticketId);
  if (!id || !isSupabaseConfigured()) return;
  const startMs = Date.now();
  try {
    const sb = createAdminClient();
    const ctx = await readCtx(sb, id);
    if (!ctx || !ctx.work || ctx.ticket.merged_into) return;
    if (!saveTargetOk(ITAS_CAL_SAVE_MODE, ctx.ticket.vendor)) return;
    const cur = await readCalRow(sb, id);
    if (cur === 'no_table') {
      log('save', 'no_table', startMs);
      return;
    }
    const uid = itasEventUid(ctx.ticket.app_key);
    if (saveSatisfied(briefOf(cur), uid, doneWantOf(ctx.work), titleWantOf(ctx.work, ITAS_CAL_TITLE_ENABLED)) && !lastTitleUncertain(cur)) return;

    let row = await lockRow(sb, id);
    while (row === 'busy') {
      if (Date.now() - startMs + LOCK_POLL_MS > SAVE_LOCK_WAIT_MS) {
        log('save', 'busy', startMs);
        return;
      }
      await sleep(LOCK_POLL_MS);
      row = await lockRow(sb, id);
    }
    let fresh: Ctx | null = null;
    try {
      fresh = await readCtx(sb, id);
    } catch {
      fresh = null;
    }
    if (!fresh || fresh.ticket.merged_into || !saveTargetOk(ITAS_CAL_SAVE_MODE, fresh.ticket.vendor)) {
      await finishLocked(sb, row, {}, []);
      log('save', 'skipped', startMs);
      return;
    }
    const out = await runSaveLocked(sb, row, fresh, cleanBy(by), false);
    log('save', out.code, startMs);
  } catch (err) {
    log('save', errCode(err) === 'exception' ? 'exception' : 'db_error', startMs);
  }
}

// ───────── 사람 단추 결과 ─────────

export type CalFail = { ok: false; code: 'off' | 'test_only' | 'busy' | 'invalid' | 'no_name' | 'no_table' | 'no_work' | 'db_error'; error: string };
export type CalRetryResult = { ok: true; done: CalLine | null; title: CalLine | null } | CalFail;
export type CalMoveResult = { ok: true; state: MoveState; line: CalLine | null } | CalFail;

const BUSY: CalFail = { ok: false, code: 'busy', error: '이 접수의 네이버 일정을 지금 다른 쪽이 고치는 중이에요 — 잠시 뒤 다시 눌러 주세요.' };
const NO_TABLE: CalFail = { ok: false, code: 'no_table', error: 'SQL 65번(네이버 일정 결과 표)을 먼저 실행해야 해요 — 네이버에 안 썼어요.' };
const DB_FAIL: CalFail = { ok: false, code: 'db_error', error: '기록을 다루지 못했어요 — 잠시 뒤 다시 해 주세요(네이버에 안 썼어요).' };
const NOT_FOUND: CalFail = { ok: false, code: 'invalid', error: '접수를 찾을 수 없어요 — 화면을 새로 열어 주세요.' };
const NO_WORK: CalFail = { ok: false, code: 'no_work', error: '처리 줄이 아직 없어요 — 화면을 새로 열어 주세요.' };

/**
 * 사람 [이름 붙이기·완료 표시 다시 하기] — 저장 길과 같은 판정(force — 우리 표가 됐다고 해도 네이버를 다시 읽음). 잠금을 못 잡으면 바로 busy.
 * 스위치·시험 대상을 서버가 다시 확인(C28). 첫 줄 requireUser 는 액션(app/itas/calendarActions.ts)이 함.
 */
export async function retryItasCalendarOnSave(ticketId: string, by: string): Promise<CalRetryResult> {
  if (ITAS_CAL_SAVE_MODE === 'off') return { ok: false, code: 'off', error: '네이버 일정 쓰기가 꺼져 있어요.' };
  const id = cleanId(ticketId);
  if (!id) return NOT_FOUND;
  const who = cleanBy(by);
  if (!who) return { ok: false, code: 'no_name', error: '"저장하는 사람" 이름을 먼저 적어 주세요.' };
  if (!isSupabaseConfigured()) return DB_FAIL;
  const startMs = Date.now();
  try {
    const sb = createAdminClient();
    const ctx = await readCtx(sb, id);
    if (!ctx || ctx.ticket.merged_into) return NOT_FOUND;
    if (!ctx.work) return NO_WORK;
    if (!saveTargetOk(ITAS_CAL_SAVE_MODE, ctx.ticket.vendor)) {
      return { ok: false, code: 'test_only', error: "시험 중이라 업체 이름에 '시험'·'테스트'가 든 접수만 네이버에 써요." };
    }
    if ((await readCalRow(sb, id)) === 'no_table') return NO_TABLE;
    let row: CalRow | 'busy';
    try {
      row = await lockRow(sb, id);
    } catch (err) {
      if (errCode(err) === '23503') return NO_WORK;
      throw err;
    }
    if (row === 'busy') return BUSY;
    let fresh: Ctx | null = null;
    try {
      fresh = await readCtx(sb, id);
    } catch {
      fresh = null;
    }
    if (!fresh || !fresh.work) {
      await finishLocked(sb, row, {}, []);
      return NO_WORK;
    }
    const out = await runSaveLocked(sb, row, fresh, who, true);
    log('retry', out.code, startMs);
    return {
      ok: true,
      done: out.done ? doneLine(out.done.state, out.done.code) : null,
      title: out.title ? titleLine(out.title.state, out.title.code) : null,
    };
  } catch (err) {
    log('retry', errCode(err), startMs);
    return DB_FAIL;
  }
}

// ───────── 날짜 옮기기(③ — DTSTART·DTEND 만) ─────────

/**
 * 사람 [이 날짜로 옮기기](C7·C24). date = 고른 날(오늘~+MAX_DAYS), seenDate = 상자가 네이버에서 읽어 보여 준 날짜(그 사이 바뀌었으면 conflict).
 * 시각·길이는 appEventTimeLines(원문, 새 날짜, 지금 시각)로 그대로. 네이버에서 완료된 일정은 거절. 잠금을 못 잡으면 busy.
 */
export async function moveItasCalendar(ticketId: string, date: string, seenDate: string, by: string): Promise<CalMoveResult> {
  if (!ITAS_CAL_MOVE_ENABLED) return { ok: false, code: 'off', error: '날짜 옮기기가 꺼져 있어요.' };
  const id = cleanId(ticketId);
  if (!id) return NOT_FOUND;
  if (!isYmd(date) || !isYmd(seenDate)) return { ok: false, code: 'invalid', error: '날짜가 올바르지 않아요 — 상자를 새로 보고 다시 골라 주세요.' };
  const who = cleanBy(by);
  if (!who) return { ok: false, code: 'no_name', error: '"저장하는 사람" 이름을 먼저 적어 주세요.' };
  if (!isSupabaseConfigured()) return DB_FAIL;
  const startMs = Date.now();
  try {
    const sb = createAdminClient();
    const ctx = await readCtx(sb, id);
    if (!ctx || ctx.ticket.merged_into) return NOT_FOUND;
    if (!ctx.work) return NO_WORK;
    if ((await readCalRow(sb, id)) === 'no_table') return NO_TABLE;
    let row: CalRow | 'busy';
    try {
      row = await lockRow(sb, id);
    } catch (err) {
      if (errCode(err) === '23503') return NO_WORK;
      throw err;
    }
    if (row === 'busy') return BUSY;
    const out = await runMoveLocked(sb, row, ctx, date, seenDate, who);
    log('move', out.code, startMs);
    return { ok: true, state: out.state, line: moveLine(out.state, out.code) };
  } catch (err) {
    log('move', errCode(err), startMs);
    return DB_FAIL;
  }
}

async function runMoveLocked(sb: Supa, row: CalRow, ctx: Ctx, date: string, seenDate: string, by: string): Promise<{ state: MoveState; code: string }> {
  const nowIso = () => new Date().toISOString();
  const patch: CalPatch = {};
  const entries: CalHistoryEntry[] = [];
  let res: { state: MoveState; code: string } = { state: 'failed', code: 'exception' };
  const set = (state: MoveState, code: string, to?: string) => {
    res = { state, code: cleanCalCode(code) };
    patch.move_state = state;
    patch.code = res.code;
    const e: CalHistoryEntry = { at: nowIso(), kind: 'move', state, code: res.code, by };
    if (to) e.to = to;
    entries.push(e);
  };
  try {
    const uid = itasEventUid(ctx.ticket.app_key);
    if (!uid) {
      patch.uid = '';
      set('no_uid', 'no_uid', date);
      return res;
    }
    patch.uid = uid;
    const today = kstYmd(Date.now());
    if (moveDateCheck(date, today) !== 'ok') {
      set('out_of_range', 'out_of_range', date);
      return res;
    }
    const target = await targetOf(sb, uid);
    if (target.kind === 'fail') {
      set(target.state, target.code, date);
      return res;
    }
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const read = await readNaver(target.href);
      patch.attempted_at = nowIso();
      if (read.kind === 'none') {
        set('no_event', 'no_event', date);
        break;
      }
      if (read.kind === 'fail') {
        set(read.state, read.code, date);
        break;
      }
      const ics = read.ics;
      const shape = eventShapeProblem(ics, uid);
      if (shape) {
        set('refused', shape, date);
        break;
      }
      const when = eventWhen(ics);
      if (!when) {
        set('refused', 'time_form', date);
        break;
      }
      if (icsCompleted(ics)) {
        set('refused', 'event_done', date);
        break;
      }
      // C7·C23 — 화면이 본 날짜와 방금 읽은 날짜가 다르면(그 사이 CS·사람이 옮김) 쓰지 않음
      if (when.date !== seenDate) {
        set('conflict', 'date_moved', date);
        break;
      }
      const time = when.allDay ? '' : when.time;
      const to = time ? `${date} ${time}` : date;
      if (when.date === date) {
        set('already', 'already', to);
        break;
      }
      if (!when.movable) {
        set('refused', 'time_form', to);
        break;
      }
      let lines: { dtstart: string; dtend: string };
      try {
        lines = appEventTimeLines(ics, date, time);
      } catch {
        set('refused', 'time_form', to);
        break;
      }
      const next = patchEventProps(ics, { dtstart: lines.dtstart, dtend: lines.dtend });
      if (next === ics) {
        set('already', 'already', to);
        break;
      }
      if (!changedOnly(ics, next, MOVE_PROPS)) {
        set('refused', 'shape_changed', to);
        break;
      }
      if (!read.etag) {
        set('refused', 'no_etag', to);
        break;
      }
      const put = await putNaver(target.href, next, read.etag);
      patch.attempted_at = nowIso();
      if (put.kind === 'conflict') {
        if (attempt === 0) continue;
        set('conflict', 'etag_conflict', to);
        break;
      }
      if (put.kind === 'ok') {
        set('ok', 'moved', to);
        patch.moved_to = date;
        patch.moved_time = time;
        patch.moved_at = nowIso();
        patch.moved_by = by;
        break;
      }
      set(put.state, put.code, to);
      break;
    }
    return res;
  } catch (err) {
    console.warn(`[itas-cal] 옮기기 멈춤 code=${errCode(err)}`);
    set('failed', err instanceof CalDbError ? 'db_error' : 'exception', date);
    return res;
  } finally {
    await finishLocked(sb, row, patch, entries);
  }
}

// ───────── 상자 읽기 ─────────

export type CalReadResult = { ok: true; view: ItasCalendarView } | { ok: false; code: 'invalid' | 'not_found' | 'merged' | 'db_error'; error: string };

function rowView(row: CalRow | null): ItasCalendarView['row'] {
  if (!row) return null;
  return {
    busy: isBusy(row),
    updatedAt: row.updated_at,
    attemptedAt: row.attempted_at,
    doneAt: row.done_at,
    hasPrefix: (row.title_prefix ?? '') !== '',
    movedTo: row.moved_to ? String(row.moved_to).slice(0, 10) : null,
    movedTime: row.moved_time ?? '',
    movedAt: row.moved_at,
    movedBy: row.moved_by ?? '',
    done: doneLine(row.done_state ?? '', latestCode(row, 'done')),
    title: titleLine(row.title_state ?? '', latestCode(row, 'title')),
    move: moveLine(row.move_state ?? '', latestCode(row, 'move')),
  };
}

/** 그 종류의 가장 최근 기록 코드(표의 code 칸은 셋이 같이 씀) */
function latestCode(row: CalRow, kind: 'done' | 'title' | 'move'): string {
  const h = historyOf(row.history).find((e) => e.kind === kind);
  return h ? h.code : '';
}

/**
 * 상세 📅 네이버 일정 상자 — 우리 표 한 줄 + (naver 이고 기능이 하나라도 켜져 있고 이 접수가 대상이면) 네이버 일정 한 번 읽기(PROPFIND 1 + GET 1).
 * 제목 글자·설명·UID·캘린더 id·주소는 돌려주지 않음 — 제목은 "우리 이름 붙음 / CS 담당자 / 이름 없음 / 그 밖"만.
 * naver=false 는 저장 직후 3초마다 우리 표만(네이버 0). C29 확정은 네이버를 읽었을 때 잠금이 없을 때만(조건부 update).
 */
export async function readItasCalendar(ticketId: string, opts: { naver: boolean }): Promise<CalReadResult> {
  const id = cleanId(ticketId);
  if (!id) return { ok: false, code: 'invalid', error: '접수를 찾을 수 없어요.' };
  if (!isSupabaseConfigured()) return { ok: false, code: 'db_error', error: 'Supabase 설정이 필요해요.' };
  const startMs = Date.now();
  try {
    const sb = createAdminClient();
    const ctx = await readCtx(sb, id);
    if (!ctx) return { ok: false, code: 'not_found', error: '접수를 찾을 수 없어요.' };
    if (ctx.ticket.merged_into) return { ok: false, code: 'merged', error: '같은 접수로 합쳐졌어요 — 남은 접수에서 봐 주세요.' };

    const today = kstYmd(Date.now());
    const range = moveRangeOf(today);
    const mode = ITAS_CAL_SAVE_MODE;
    const testSkip = mode === 'test' && !saveTargetOk(mode, ctx.ticket.vendor);
    const uid = itasEventUid(ctx.ticket.app_key);
    const work = ctx.work;

    let table: ItasCalendarView['table'] = 'ok';
    let row: CalRow | null = null;
    try {
      const r = await readCalRow(sb, id);
      if (r === 'no_table') table = 'no_table';
      else row = r;
    } catch (err) {
      console.warn(`[itas-cal] 상자 읽기 code=${errCode(err)}`);
      table = 'error';
    }

    const saveOn = mode !== 'off' && !testSkip;
    const needsWork =
      saveOn && table === 'ok' && !!work && !saveSatisfied(briefOf(row), uid, doneWantOf(work), titleWantOf(work, ITAS_CAL_TITLE_ENABLED));

    let event: ItasCalendarEventView | null = null;
    let mismatch = '';
    if (opts.naver && table === 'ok' && uid && (saveOn || ITAS_CAL_MOVE_ENABLED)) {
      const blank = { code: '', date: '', time: '', allDay: false, completed: false, titleKind: 'other' as const, movable: false };
      const target = await targetOf(sb, uid);
      if (target.kind === 'fail') {
        event = { ...blank, state: target.state === 'no_calendar' ? 'no_calendar' : target.code === 'no_key' ? 'no_key' : 'failed', code: target.code };
      } else {
        const read = await readNaver(target.href);
        if (read.kind === 'none') event = { ...blank, state: 'none', code: 'no_event' };
        else if (read.kind === 'fail') event = { ...blank, state: read.state === 'refused' ? 'refused' : 'failed', code: read.code };
        else {
          const shape = eventShapeProblem(read.ics, uid);
          const when = eventWhen(read.ics);
          const completed = icsCompleted(read.ics);
          const raw = summaryRaw(read.ics);
          // C29 — 지난 '모름' 제목 시도를 지금 제목으로 확정(잠금이 없을 때만, 옛 머리 값 조건)
          if (row && !isBusy(row) && !shape) {
            const confirmed = confirmUncertainPrefix(historyOf(row.history), raw);
            if (confirmed !== null) {
              const upd = await sb
                .from(CAL_TABLE)
                .update({
                  title_prefix: confirmed,
                  title_state: 'ok',
                  history: withHistory(row.history, [{ at: new Date().toISOString(), kind: 'title', state: 'ok', code: 'confirmed', by: '', prefix: confirmed }]),
                })
                .eq('ticket_id', id)
                .is('started_at', null)
                .eq('title_prefix', row.title_prefix ?? '')
                .select(CAL_COLS);
              if (upd.error) console.warn(`[itas-cal] 머리 확정 code=${String(upd.error.code ?? '?').slice(0, 12)}`);
              else if (upd.data && upd.data.length) row = (upd.data as unknown as CalRow[])[0];
            }
          }
          event = {
            state: shape ? 'refused' : 'ok',
            code: shape ?? '',
            date: when?.date ?? '',
            time: when?.time ?? '',
            allDay: when?.allDay ?? false,
            completed,
            titleKind: titleKindOf(raw, row?.title_prefix ?? ''),
            movable: !shape && !!when && when.movable && !completed,
          };
          // C22 — 우리 표엔 됐다고 적혔는데 네이버가 다르면 알림(자동으로 다시 쓰지 않음)
          if (!shape && row && row.done_state === 'ok' && !completed) mismatch = '완료 표시를 했다고 적혀 있는데 네이버 일정은 완료가 아니에요 — 네이버에서 누가 풀었을 수 있어요.';
          else if (!shape && row && (row.title_prefix ?? '') !== '' && event.titleKind !== 'ours') mismatch = '제목 앞 이름이 지금 제목엔 없어요 — 누가 제목을 바꿨을 수 있어요.';
        }
      }
      log('read', event.code || event.state, startMs);
    }

    const view: ItasCalendarView = {
      mode,
      titleOn: ITAS_CAL_TITLE_ENABLED,
      moveOn: ITAS_CAL_MOVE_ENABLED,
      testSkip,
      calName: ITAS_CAL_NAME,
      today,
      maxDate: range.max,
      maxDays: ITAS_CAL_MOVE_MAX_DAYS,
      table,
      hasUid: !!uid,
      workStatus: work?.status ?? null,
      transferred: !!work && work.status === '이관' && isTransferResult(work.result),
      row: rowView(row),
      needsWork,
      event,
      mismatch,
      defaultDate: '',
    };
    return { ok: true, view };
  } catch (err) {
    console.warn(`[itas-cal] 상자 읽기 code=${errCode(err)}`);
    return { ok: false, code: 'db_error', error: '네이버 일정 상자를 못 읽었어요 — 잠시 뒤 🔄 를 눌러 주세요.' };
  }
}
