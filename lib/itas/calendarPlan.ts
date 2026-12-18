/**
 * ITAS → 네이버 IT 캘린더 — 순수 판정(설계 docs/tasks/2026-12-18-itas-calendar-sheet.md 맨 위 "★ 사용자 답"·P1~P9·C17~C30 → §4 → §7 C1~C16).
 * 네이버·DB 를 부르지 않음 — 부르는 쪽은 lib/itas/calendar.ts 한 곳(C1). Node `--experimental-strip-types` 로 바로 시험할 수 있게
 * import 는 순수 파일만(lib/icsPatch · ./calendarConfig · ./pushPlan(isTestVendor — C26 사본 금지) · ./rules · ./types).
 * 화면(components/itas/ItasCalendarBox.tsx)은 여기서 **타입만** 가져감(이 파일의 함수는 서버에서 돌고, 글은 서버가 만들어 보냄).
 *
 * 제목은 SUMMARY 의 **날 값(raw — ICS 이스케이프된 그대로)** 으로만 견줌(P3·C19). 우리 머리(title_prefix)는 이스케이프 전 글자로 저장하고
 * 견줄 때 icalEscape 꼴로 바꿈. 제목 원문은 어디에도 저장하지 않음(P8).
 */
import { firstEventProp, icalEscape, icsLinesExcept, isRecurringIcs } from '@/lib/icsPatch';
import { ITAS_CAL_DONE_RESULTS, ITAS_CAL_MOVE_MAX_DAYS } from './calendarConfig';
import { isTestVendor } from './pushPlan';
import { normSpace } from './rules';
import type { ItasStatus } from './types';

// ───────── 결과 낱말(supabase/itas_schema.sql 블록 C1 검사와 같은 목록 — 바꾸면 SQL 도 같이) ─────────

export const CAL_STATES = ['', 'ok', 'already', 'no_event', 'no_calendar', 'no_uid', 'skipped', 'refused', 'conflict', 'failed', 'uncertain'] as const;
export type CalState = (typeof CAL_STATES)[number];
export const TITLE_STATES = [
  '',
  'ok',
  'same',
  'cs_named',
  'title_form',
  'bad_name',
  'no_event',
  'no_calendar',
  'no_uid',
  'skipped',
  'refused',
  'conflict',
  'failed',
  'uncertain',
] as const;
export type TitleState = (typeof TITLE_STATES)[number];
export const MOVE_STATES = [...CAL_STATES, 'out_of_range'] as const;
export type MoveState = (typeof MOVE_STATES)[number];

/** 이유 코드 꼴(DB 검사 — 소문자·숫자·밑줄 40자) */
export function cleanCalCode(code: string): string {
  const c = String(code ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .slice(0, 40);
  return c;
}

// ───────── 일정 UID(C2) ─────────

export const ITAS_CAL_UID_PREFIX = 'firstoa-r-';
const CS_ID_RE = /^[A-Za-z0-9-]{1,64}$/;

/**
 * CS 가 만든 그 접수의 기본 일정 UID = 'firstoa-r-' + CS 접수 id(ITAS app_key 'app:<CS 접수 id>' 의 뒤).
 * app_key 가 'app:' 로 시작하지 않거나(누적 시트 접수 등) 뒤 글자가 영문·숫자·하이픈 1~64자가 아니면 null(no_uid).
 * 다른 UID('-cs' 복제·'-<일정id>' 두 번째 일정)는 만들지 않음.
 */
export function itasEventUid(appKey: string | null | undefined): string | null {
  if (typeof appKey !== 'string' || !appKey.startsWith('app:')) return null;
  const rest = appKey.slice(4);
  return CS_ID_RE.test(rest) ? `${ITAS_CAL_UID_PREFIX}${rest}` : null;
}

// ───────── 제목 앞 이름(P2 — CS titleAssigneeLabel 과 같은 꼴) ─────────

const NAME_SEP_RE = /[,，/·・]/;
const NAME_MAX = 20;

/** 처리자 글 → 이름 배열(CS parseAssignees 와 같음 — 앞뒤 공백 제거·빈 것 뺌·중복 뺌, 순서 유지) */
export function handlerNames(value: string | null | undefined): string[] {
  const out: string[] = [];
  for (const part of String(value ?? '').split(NAME_SEP_RE)) {
    const name = part.trim();
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

/** 제목 머리용 이름(CS titleAssigneeLabel 과 같음) — 3명까지는 처리자 글 그대로(앞뒤 공백만 뗌), 4명 이상 "첫이름 외 n명". 이름이 없으면 '' */
export function titleNameLabel(value: string | null | undefined): string {
  const names = handlerNames(value);
  if (names.length === 0) return '';
  if (names.length <= 3) return String(value ?? '').trim();
  return `${names[0]} 외 ${names.length - 1}명`;
}

/** P2 — 붙일 수 있는 이름인가(1~20자, 앞뒤 공백 없음, '-'·탭·줄바꿈·제어 글자 없음 — DB title_prefix 검사와 같은 뜻) */
export function isPrefixName(label: string): boolean {
  if (typeof label !== 'string' || label === '' || label !== label.trim()) return false;
  const n = Array.from(label).length;
  if (n < 1 || n > NAME_MAX) return false;
  if (label.includes('-')) return false;
  if (/[\u0000-\u001f\u007f-\u009f]/.test(label)) return false;
  return true;
}

/** 이번 저장에서 제목에 하고 싶은 것 — off(제목 스위치 꺼짐) · remove(우리 머리만 떼기) · add(이 머리) · bad(이름이 P2 에 걸림) */
export type TitleWant = { kind: 'off' } | { kind: 'remove' } | { kind: 'add'; prefix: string } | { kind: 'bad' };

/**
 * P1·P5·C21 — 상태가 '대기'가 아니고, 사람이 [저장]한 줄(updated_by 있음 — 상세를 열기만 해 CS 처리자가 미리 채워진 것 아님)이고,
 * 처리자가 있으면 그 이름 머리. 아니면 우리 머리만 뗌. 제목 스위치가 꺼져 있으면 제목은 아예 안 건드림(C25).
 */
export function titleWantOf(w: { status: ItasStatus; handler: string; humanSaved: boolean }, titleOn: boolean): TitleWant {
  if (!titleOn) return { kind: 'off' };
  if (w.status === '대기' || !w.humanSaved) return { kind: 'remove' };
  const label = titleNameLabel(w.handler);
  if (!label) return { kind: 'remove' };
  if (!isPrefixName(label)) return { kind: 'bad' };
  return { kind: 'add', prefix: `${label}-` };
}

// ───────── 완료 표시(C30) ─────────

/** 네이버 완료 표시를 할 처리 줄인가 — 상태 '완료'(workStatusOf) + 처리여부가 C30 넷 중 하나 */
export function doneWantOf(w: { status: ItasStatus; result: string }): boolean {
  return w.status === '완료' && ITAS_CAL_DONE_RESULTS.includes(normSpace(w.result));
}

export function isTransferResult(result: string): boolean {
  return ['방문이관', 'A/S이관', '교체이관'].includes(normSpace(result));
}

// ───────── 일정 원문 읽기 ─────────

/** 첫 VEVENT 의 SUMMARY 날 값(이스케이프 그대로). 없으면 null */
export function summaryRaw(ics: string): string | null {
  const p = firstEventProp(ics, 'SUMMARY');
  return p ? p.value : null;
}

/** 네이버 완료 표시(X-NAVER-COMPLETED — 대소문자 안 가림, CS 는 'TRUE') */
export function icsCompleted(ics: string): boolean {
  const p = firstEventProp(ics, 'X-NAVER-COMPLETED');
  return !!p && /^(true|1|yes)$/i.test(p.value.trim());
}

/**
 * C5 꼴 검사 — VEVENT 하나 · 그 안 UID 줄 하나가 기대 UID 와 같음 · 반복 아님(isRecurringIcs) · RECURRENCE-ID 없음.
 * 문제가 있으면 이유 코드, 없으면 null.
 */
export function eventShapeProblem(ics: string, uid: string): string | null {
  const vevents = (ics.match(/^BEGIN:VEVENT[ \t]*\r?$/gim) ?? []).length;
  if (vevents !== 1) return 'not_single';
  const u = firstEventProp(ics, 'UID');
  if (!u || u.count !== 1 || u.value.trim() !== uid) return 'uid_mismatch';
  if (isRecurringIcs(ics) || firstEventProp(ics, 'RECURRENCE-ID')) return 'recurring';
  return null;
}

export type EventWhen = {
  /** 한국 날짜 YYYY-MM-DD */
  date: string;
  /** 'HH:MM'(종일이면 '') */
  time: string;
  allDay: boolean;
  /** 서울 시간대(TZID=Asia/Seoul) 또는 종일(VALUE=DATE) 꼴 — appEventTimeLines 가 받는 꼴(아니면 옮기기 불가) */
  movable: boolean;
};

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 첫 VEVENT 의 DTSTART → 날짜·시각. UTC(Z) 꼴은 한국 시각으로 바꿔 보여 주기만(옮기기 불가). 읽을 수 없으면 null */
export function eventWhen(ics: string): EventWhen | null {
  const p = firstEventProp(ics, 'DTSTART');
  if (!p) return null;
  const v = p.value.trim();
  const params = p.params.replace(/"/g, '');
  const d = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (d) {
    const movable = /(^|;)VALUE=DATE(;|$)/i.test(params) && !/(^|;)TZID=/i.test(params);
    return { date: `${d[1]}-${d[2]}-${d[3]}`, time: '', allDay: true, movable };
  }
  const t = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/i.exec(v);
  if (!t) return null;
  if (t[7]) {
    const ms = Date.UTC(+t[1], +t[2] - 1, +t[3], +t[4], +t[5], +t[6]) + 9 * 3_600_000;
    const k = new Date(ms);
    return {
      date: `${k.getUTCFullYear()}-${pad2(k.getUTCMonth() + 1)}-${pad2(k.getUTCDate())}`,
      time: `${pad2(k.getUTCHours())}:${pad2(k.getUTCMinutes())}`,
      allDay: false,
      movable: false,
    };
  }
  const movable = /(^|;)TZID=Asia\/Seoul(;|$)/i.test(params);
  return { date: `${t[1]}-${t[2]}-${t[3]}`, time: `${t[4]}:${t[5]}`, allDay: false, movable };
}

/** C6·C7·P7 — 두 원문이 names 속성(첫 VEVENT 바로 안) 밖에서는 글자 하나 다르지 않은가 */
export function changedOnly(before: string, after: string, names: readonly string[]): boolean {
  const a = icsLinesExcept(before, names);
  const b = icsLinesExcept(after, names);
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
export const SAVE_PROPS = ['SUMMARY', 'X-NAVER-COMPLETED'] as const;
export const MOVE_PROPS = ['DTSTART', 'DTEND'] as const;

// ───────── 제목 판정(P4·P5·C18·C20·C21) ─────────

/** C18 — 출고 준비 태그(이름오버홀·이름준비중·이름완료 + 띄어쓰기)로 시작 */
const PREP_TAG_RE = /^\S+(오버홀|준비중|완료)\s/;
/** CS 담당자 머리 — `무엇-IT A/S` (탭 앞까지 아무 글자 + '-IT A/S') */
const CS_NAMED_RE = /^[^\t]+-IT A\/S(\t|$)/;

/** C20 — 첫 탭 칸이 정확히 'IT A/S' 이고 탭으로 8칸(CS itScheduleTitle 꼴) */
export function isItasTitleRaw(raw: string): boolean {
  const cells = raw.split('\t');
  return cells.length === 8 && cells[0] === 'IT A/S';
}

export type TitleKind = 'ours' | 'cs_named' | 'plain' | 'other';

/** 상자용 — 지금 제목 앞이 어떤 꼴인가(글자는 안 돌려줌). stored = 우리가 붙였다고 아는 머리 */
export function titleKindOf(raw: string | null, stored: string): TitleKind {
  if (raw === null) return 'other';
  if (stored && raw.startsWith(icalEscape(stored)) && isItasTitleRaw(raw.slice(icalEscape(stored).length))) return 'ours';
  if (isItasTitleRaw(raw)) return 'plain';
  if (CS_NAMED_RE.test(raw)) return 'cs_named';
  return 'other';
}

export type TitleDecision = {
  /** 쓰지 않는 판정이면 그대로 기록, 쓰는 판정이면 PUT ok 일 때 'ok' */
  state: TitleState;
  code: string;
  /** null = 제목은 안 씀 */
  write: { remove: string | null; add: string | null } | null;
  /** 판정대로 되면 title_prefix(쓰지 않는 판정은 지금 저장, 쓰는 판정은 PUT ok 일 때만 — C29) */
  prefix: string;
};

/** 머리를 안 건드리는 판정의 상태 글(이미 같은 이름 / CS 담당자 / 그 밖) */
function noTouchState(raw: string, want: TitleWant): TitleState {
  if (want.kind === 'add' && raw.startsWith(icalEscape(want.prefix))) return 'same';
  if (CS_NAMED_RE.test(raw)) return 'cs_named';
  return 'title_form';
}

/**
 * 제목 판정 — raw = SUMMARY 날 값(없으면 null), stored = 우리가 붙였다고 아는 머리(이스케이프 전), want = 이번에 하고 싶은 것.
 *   ① 우리 머리가 있다고 알았는데 제목이 그것으로 시작하지 않음 → 사람·CS 가 바꿈: 안 씀, 머리 기억은 비움(C21 — 'prefix_gone').
 *   ② 우리 머리를 뗀 나머지(rest)로 P4: 출고 준비 태그(C18) → title_form · 이미 그 이름- → same · IT A/S 8칸(C20) → 붙임(옛 머리 떼고) ·
 *      `무엇-IT A/S` → cs_named · 그 밖 → title_form. 떼기만 할 때도 나머지가 IT A/S 8칸일 때만(보수적).
 * off 면 null(제목 안 건드림).
 */
export function decideTitle(raw: string | null, stored: string, want: TitleWant): TitleDecision | null {
  if (want.kind === 'off') return null;
  if (want.kind === 'bad') return { state: 'bad_name', code: 'bad_name', write: null, prefix: stored };
  if (raw === null) return { state: 'title_form', code: 'no_summary', write: null, prefix: stored };

  const storedEsc = stored ? icalEscape(stored) : '';
  const ours = stored !== '' && raw.startsWith(storedEsc);
  if (stored !== '' && !ours) return { state: noTouchState(raw, want), code: 'prefix_gone', write: null, prefix: '' };
  const rest = ours ? raw.slice(storedEsc.length) : raw;

  if (want.kind === 'remove') {
    if (!ours) return { state: '', code: 'no_handler', write: null, prefix: '' };
    if (!isItasTitleRaw(rest)) return { state: 'title_form', code: 'title_form', write: null, prefix: stored };
    return { state: 'ok', code: 'prefix_removed', write: { remove: stored, add: null }, prefix: '' };
  }

  const want1 = want.prefix;
  if (ours && stored === want1) return { state: 'same', code: 'same', write: null, prefix: stored };
  if (PREP_TAG_RE.test(rest)) return { state: 'title_form', code: 'prep_tag', write: null, prefix: stored };
  if (rest.startsWith(icalEscape(want1))) return { state: 'same', code: 'same', write: null, prefix: stored };
  if (isItasTitleRaw(rest)) {
    return { state: 'ok', code: ours ? 'prefix_changed' : 'prefix_added', write: { remove: ours ? stored : null, add: want1 }, prefix: want1 };
  }
  if (CS_NAMED_RE.test(rest)) return { state: 'cs_named', code: 'cs_named', write: null, prefix: stored };
  return { state: 'title_form', code: 'title_form', write: null, prefix: stored };
}

// ───────── 기록(history — 최근 20개, 제목·ICS 글 없음) ─────────

export type CalHistoryKind = 'done' | 'title' | 'move';
export type CalHistoryEntry = { at: string; kind: CalHistoryKind; state: string; code: string; by: string; to?: string; prefix?: string };
export const CAL_HISTORY_MAX = 20;

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
const cut = (v: unknown, n: number): string => (typeof v === 'string' ? Array.from(v).slice(0, n).join('') : '');

/** DB 에서 읽은 history → 모양 맞춘 배열(모르는 칸·긴 글은 버림, 최신이 앞) */
export function historyOf(v: unknown): CalHistoryEntry[] {
  if (!Array.isArray(v)) return [];
  const out: CalHistoryEntry[] = [];
  for (const x of v) {
    if (!isObj(x)) continue;
    const kind = x.kind;
    if (kind !== 'done' && kind !== 'title' && kind !== 'move') continue;
    const e: CalHistoryEntry = { at: cut(x.at, 40), kind, state: cut(x.state, 20), code: cleanCalCode(cut(x.code, 40)), by: cut(x.by, NAME_MAX) };
    if (typeof x.to === 'string') e.to = cut(x.to, 16);
    if (typeof x.prefix === 'string') e.prefix = cut(x.prefix, NAME_MAX + 1);
    out.push(e);
  }
  return out.slice(0, CAL_HISTORY_MAX);
}

/** 새 기록을 앞에 붙이고 20개로 자름 */
export function withHistory(old: unknown, add: CalHistoryEntry[]): CalHistoryEntry[] {
  return [...add, ...historyOf(old)].slice(0, CAL_HISTORY_MAX);
}

/**
 * C29 — 마지막 제목 시도가 '모름'(uncertain)이었고, 지금 제목이 그때 시도한 머리 + IT A/S 8칸이면 그 머리를 확정(떼기 시도였으면 '').
 * 확정할 것이 없으면 null.
 */
export function confirmUncertainPrefix(history: CalHistoryEntry[], raw: string | null): string | null {
  if (raw === null) return null;
  const last = history.find((h) => h.kind === 'title');
  if (!last || last.state !== 'uncertain') return null;
  const tried = last.prefix ?? '';
  if (tried) {
    const esc = icalEscape(tried);
    return raw.startsWith(esc) && isItasTitleRaw(raw.slice(esc.length)) ? tried : null;
  }
  return isItasTitleRaw(raw) ? '' : null;
}

// ───────── 날짜(C7·C24) ─────────

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isYmd(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  const m = YMD_RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

export function addDaysYmd(ymd: string, n: number): string {
  const m = YMD_RE.exec(ymd);
  if (!m) return ymd;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
  return d.toISOString().slice(0, 10);
}

/** 옮길 수 있는 날 — 오늘(한국) ~ 오늘 + ITAS_CAL_MOVE_MAX_DAYS */
export function moveRangeOf(today: string): { min: string; max: string } {
  return { min: today, max: addDaysYmd(today, ITAS_CAL_MOVE_MAX_DAYS) };
}

export function moveDateCheck(date: unknown, today: string): 'ok' | 'invalid' | 'out_of_range' {
  if (!isYmd(date)) return 'invalid';
  const r = moveRangeOf(today);
  return date < r.min || date > r.max ? 'out_of_range' : 'ok';
}

// ───────── 시험 모드(C26) ─────────

/** 'test' 면 업체명에 '시험'·'테스트'가 든 접수만 — ITAS 보내기 test 와 같은 함수(pushPlan.isTestVendor) */
export function saveTargetOk(mode: 'off' | 'test' | 'on', vendor: string | null | undefined): boolean {
  if (mode === 'on') return true;
  if (mode === 'test') return isTestVendor(vendor);
  return false;
}

// ───────── 표 줄 기준 "이미 원하는 상태인가"(네이버 안 부르고 건너뛰기) ─────────

export type CalRowBrief = { uid: string; done_state: string; title_state: string; title_prefix: string; code: string };

/**
 * 저장 길이 네이버를 부를 필요가 없나 — 우리 표 기준(C22: 쓴 뒤 확인 읽기 없음, 상자를 열 때 네이버와 견줌).
 * 완료: 원하면 같은 UID 로 ok/already 가 적혀 있어야 · 제목: off 면 상관없음, 떼기는 우리 머리 기억이 '', 붙이기는 같은 머리, 이름 걸림은 bad_name 이 적혀 있어야.
 * UID 가 없는 접수(누적 시트 등)는 no_uid 가 적혀 있으면 끝.
 */
export function saveSatisfied(row: CalRowBrief | null, uid: string | null, wantDone: boolean, title: TitleWant): boolean {
  const titleActive = title.kind === 'add' || title.kind === 'bad';
  if (!uid) {
    if (!wantDone && !titleActive) return true;
    return !!row && row.code === 'no_uid';
  }
  const doneOk = !wantDone || (!!row && row.uid === uid && (row.done_state === 'ok' || row.done_state === 'already'));
  let titleOk = true;
  if (title.kind === 'remove') titleOk = !row || row.title_prefix === '';
  else if (title.kind === 'add') titleOk = !!row && row.uid === uid && row.title_prefix === title.prefix;
  else if (title.kind === 'bad') titleOk = !!row && row.title_state === 'bad_name';
  return doneOk && titleOk;
}

// ───────── 쉬운 말(서버가 만들어 상자로 보냄 — 핸드폰 두 줄 안) ─────────

export type CalTone = 'ok' | 'warn' | 'muted';
export type CalLine = { tone: CalTone; text: string };

const COMMON_FAIL: Record<string, string> = {
  no_calendar: 'IT 캘린더를 못 찾았어요 — 통합 캘린더의 캘린더 연결을 확인해 주세요.',
  no_uid: 'CS 앱 접수가 아니라 네이버 일정이 없어요.',
  no_event: '네이버 일정이 없어요 — CS 에서 네이버 단계를 안 눌렀을 수 있어요.',
};

function failText(state: string, code: string): string {
  if (code === 'no_permission') return 'IT 캘린더에 쓸 권한이 없어요 — 네이버 공유 설정을 확인해 주세요.';
  if (code === 'no_key') return '네이버 연결 설정이 없어 안 썼어요.';
  if (code === 'quota') return '네이버가 잠깐 막았어요(요청 많음) — 조금 뒤 다시 해 주세요.';
  if (code === 'no_etag') return '네이버가 일정 버전을 안 알려 줘 안 썼어요 — 잠시 뒤 다시 해 주세요.';
  if (code === 'not_single' || code === 'uid_mismatch' || code === 'recurring') return '반복 일정이거나 꼴이 달라 안 썼어요 — 네이버에서 직접 해 주세요.';
  if (code === 'shape_changed') return '다른 줄까지 바뀔 뻔해 안 썼어요 — 네이버에서 직접 해 주세요.';
  if (code === 'event_done') return '네이버에서 완료된 일정은 옮기지 않아요.';
  if (code === 'time_form') return '일정 시간 꼴이 달라 앱에서 못 옮겨요 — 네이버에서 옮겨 주세요.';
  if (code === 'date_moved') return '그 사이 일정 날짜가 바뀌었어요 — 새로 보고 다시 골라 주세요.';
  if (code === 'no_table') return 'SQL 65번을 먼저 실행해야 해요 — 네이버에 안 썼어요.';
  if (code === 'read_timeout' || code === 'read_failed') return '네이버 일정을 못 읽었어요 — 잠시 뒤 다시 해 주세요.';
  if (code === 'db_error') return '기록을 못 남겨 안 썼어요 — 잠시 뒤 다시 해 주세요.';
  if (/^http_4\d\d$/.test(code)) return `네이버가 받지 않았어요(오류 ${code.slice(5)}) — 쓰지 않았어요.`;
  if (state === 'conflict') return '그 사이 누가 일정을 바꿔 안 썼어요 — 새로 보고 다시 해 주세요.';
  if (state === 'uncertain') return '네이버에 들어갔는지 몰라요(응답 끊김) — 🔄 로 새로 보면 확인돼요.';
  if (state === 'refused') return '이 일정은 앱에서 바꾸지 않아요 — 네이버에서 직접 해 주세요.';
  return '네이버에 쓰지 못했어요 — 잠시 뒤 다시 해 주세요.';
}

/** 완료 표시 결과 한 줄 */
export function doneLine(state: string, code: string): CalLine | null {
  if (!state) return null;
  if (state === 'ok') return { tone: 'ok', text: '✓ 네이버 일정에 완료 표시를 했어요.' };
  if (state === 'already') return { tone: 'ok', text: '✓ 네이버 일정은 이미 완료 표시돼 있어요.' };
  if (state === 'skipped') return { tone: 'muted', text: '완료 표시는 이번엔 안 했어요(꺼짐·시험 대상 아님).' };
  if (COMMON_FAIL[state]) return { tone: 'warn', text: COMMON_FAIL[state] };
  return { tone: 'warn', text: `완료 표시: ${failText(state, code)}` };
}

/** 제목 앞 이름 결과 한 줄 */
export function titleLine(state: string, code: string): CalLine | null {
  if (!state) return null;
  if (state === 'ok') return { tone: 'ok', text: code === 'prefix_removed' ? '✓ 제목 앞 처리자 이름을 뗐어요.' : '✓ 제목 앞에 처리자 이름을 붙였어요.' };
  if (state === 'same') return { tone: 'ok', text: '제목 앞에 이미 같은 이름이 있어요.' };
  if (state === 'cs_named') return { tone: 'muted', text: 'CS 에서 담당자를 정한 제목이라 이름은 그대로 뒀어요.' };
  if (state === 'title_form') {
    if (code === 'prefix_gone') return { tone: 'muted', text: '제목이 바뀌어 있어 이름은 건드리지 않았어요.' };
    if (code === 'prep_tag') return { tone: 'muted', text: '출고 준비 표시가 붙은 제목이라 이름은 안 붙였어요.' };
    return { tone: 'muted', text: '제목 꼴이 달라 이름은 안 붙였어요.' };
  }
  if (state === 'bad_name') return { tone: 'warn', text: "처리자 이름에 '-'·탭 같은 글자가 있어 제목엔 안 붙였어요." };
  if (state === 'skipped') return { tone: 'muted', text: '제목은 이번엔 안 건드렸어요(꺼짐·시험 대상 아님).' };
  if (COMMON_FAIL[state]) return { tone: 'warn', text: COMMON_FAIL[state] };
  return { tone: 'warn', text: `제목 앞 이름: ${failText(state, code)}` };
}

/** 날짜 옮기기 결과 한 줄 */
export function moveLine(state: string, code: string): CalLine | null {
  if (!state) return null;
  if (state === 'ok') return { tone: 'ok', text: '✓ 네이버 일정 날짜를 옮겼어요.' };
  if (state === 'already') return { tone: 'ok', text: '이미 그 날짜·시각이에요 — 안 바꿨어요.' };
  if (state === 'out_of_range') return { tone: 'warn', text: `오늘부터 ${ITAS_CAL_MOVE_MAX_DAYS}일 안에서만 옮길 수 있어요.` };
  if (COMMON_FAIL[state]) return { tone: 'warn', text: COMMON_FAIL[state] };
  return { tone: 'warn', text: `날짜 옮기기: ${failText(state, code)}` };
}

// ───────── 상자 보기 값(서버 → 화면, 제목·설명·UID·캘린더 id·주소 없음) ─────────

export type ItasCalendarEventView = {
  /** 읽기 결과 — ok 면 아래 값이 있음 */
  state: 'ok' | 'none' | 'no_calendar' | 'no_key' | 'failed' | 'refused';
  code: string;
  date: string;
  time: string;
  allDay: boolean;
  completed: boolean;
  /** 제목 앞 — ours(우리가 붙인 이름) · cs_named(CS 담당자) · plain(이름 없음) · other(그 밖 꼴) */
  titleKind: TitleKind;
  /** 옮길 수 있는 시간 꼴(서울 시간대·종일)이고 완료 아님 */
  movable: boolean;
};

export type ItasCalendarView = {
  mode: 'off' | 'test' | 'on';
  titleOn: boolean;
  moveOn: boolean;
  /** 시험 모드인데 이 접수는 시험 업체가 아님(저장 때 아무것도 안 함) */
  testSkip: boolean;
  calName: string;
  today: string;
  maxDate: string;
  maxDays: number;
  /** 우리 표 — no_table 이면 SQL 65번 먼저 */
  table: 'ok' | 'no_table' | 'error';
  /** CS 앱 접수라 일정 UID 를 만들 수 있나 */
  hasUid: boolean;
  /** 처리 줄 요약 */
  workStatus: ItasStatus | null;
  /** 처리여부가 이관 셋 중 하나(안내 띠) */
  transferred: boolean;
  /** 우리 표 줄(없으면 null) */
  row: {
    busy: boolean;
    updatedAt: string;
    attemptedAt: string | null;
    doneAt: string | null;
    hasPrefix: boolean;
    movedTo: string | null;
    movedTime: string;
    movedAt: string | null;
    movedBy: string;
    done: CalLine | null;
    title: CalLine | null;
    move: CalLine | null;
  } | null;
  /** 지금 처리 줄 기준으로 저장 때 할 일이 남았나(저장 직후 상자가 우리 표만 다시 읽을 때 멈출지 판단) */
  needsWork: boolean;
  /** 네이버에서 읽은 일정(읽지 않았으면 null) */
  event: ItasCalendarEventView | null;
  /** C22 — 표엔 됐다고 적혔는데 네이버가 다르면 주황 한 줄 */
  mismatch: string;
  /** 날짜 칸 기본값(방문 약속 → 다음 영업일 — 액션이 채움) */
  defaultDate: string;
};
