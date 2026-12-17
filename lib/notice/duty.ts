// 공지 '담당 돌아가기' 계산 — 순수 함수(값 import 는 './schedule' 만, 화면·서버 공용). 설계 docs/tasks/2026-12-17-duty-rotation.md 맨 위 OR1~OR14 → §15 C1~C11 → §3.
// 담당 = 사람[((구역 번호 − k) mod n + n) mod n], k = (회차가 든 주의 월요일 − 기준 주 월요일) ÷ 7 — 매주 사람이 **다음 구역으로** 한 칸씩(OR3).
// rotate=false(늘 같은 장소 — 사용자 2026-12-17 "담당자는 매일 그 구역을 담당") 면 k 는 늘 0 = 적은 짝(장소 → 사람) 그대로. 한 사람이 여러 장소를 맡을 수 있음(이름 겹침 허용).
// 집중 청소 = 그 달 **마지막 회차** — 예약을 알면 다음 회차가 다음 달인지로, 모르면 회차 + 7일이 다음 달인지로(주 1회 예약이면 둘이 같음).
// 달력 주로만 셈(쉰 주에도 순번은 흘러감 — OR4). 결과는 저장하지 않음. 날짜·요일·주는 전부 한국 시각(UTC+9 고정 — C2: 08:50 은 UTC 로 전날 23:50).
// 실제 사람·구역 이름은 DB 에만 — 이 파일 예시는 홍길동.
import { isValidYmd, kstDateWithWeekday, nextOccurrence, upcoming, type NoticeRuleSpec } from './schedule';

// ───────── 모양 ─────────

/** 구역 하나 — todo(할 일)는 팝업에만(카톡엔 안 넣음), 비워도 됨 */
export type DutyZone = { zone: string; todo: string };

/** 사람이 화면에서 고치는 값 */
export type DutyFields = {
  /** 'HH:MM' 시작 시각(글·팝업에 적는 값 — 카톡 보내는 시각은 예약 규칙의 at) */
  startAt: string;
  /** 시작부터 몇 분 */
  minutes: number;
  zones: DutyZone[];
  /** baseWeek 주의 차례 — 첫 사람 = 첫 구역 */
  people: string[];
  /** 매월 마지막 회차 = 집중 청소 */
  deepOn: boolean;
  deepMinutes: number;
  deepItems: string[];
  /** '먼저 내 자리 5분' 목록 */
  deskItems: string[];
  /** 총괄 이름('' = 없음) */
  lead: string;
  /** true = 매주 한 칸씩 돌아감 · false = 늘 같은 장소(zones[i] ↔ people[i] 짝 그대로, 두 목록 길이가 같음) */
  rotate: boolean;
};

/** baseWeek = 기준 주 월요일 'YYYY-MM-DD'(한국) */
export type DutySpec = DutyFields & { baseWeek: string };

/** 담당표 한 줄 — 이름이 같은 구역은 한 줄로 합쳐져 있음 */
export type DutyRow = { zone: string; todo: string; names: string[] };

/** 그날 담당 — 팝업·띠·표가 같이 쓰는 계산 결과 */
export type DutyDay = {
  rows: DutyRow[];
  /** 이번 주 쉬는 차례 */
  rest: string[];
  /** '오전 9시부터 15분'(집중 청소 주면 그 분) */
  when: string;
  /** 이번 회차가 집중 청소 */
  deep: boolean;
  deepItems: string[];
  deskItems: string[];
  lead: string;
  /** 명단 전체(그 주 차례 순, 겹친 이름은 한 번) */
  people: string[];
  /** false = 늘 같은 장소(팝업 글이 '이번 주' 대신 그냥 '맡은 구역') */
  rotate: boolean;
};

/** '다음 회차' 표의 한 회차 */
export type DutyRound = DutyDay & {
  /** 안내 시각(예약 회차, ms) */
  ms: number;
  ymd: string;
  /** '12/22(화)' */
  label: string;
};

// ───────── 한도·기본값(숫자는 여기 한 곳 — DB 검사는 supabase/notice_duty_schema.sql, 바꾸면 같이) ─────────

export const DUTY_ZONES_MAX = 12;
export const DUTY_ZONE_LEN = 20;
export const DUTY_TODO_LEN = 60;
export const DUTY_PEOPLE_MAX = 20;
export const DUTY_PERSON_LEN = 10;
export const DUTY_ITEMS_MAX = 10;
export const DUTY_ITEM_LEN = 60;
export const DUTY_LEAD_LEN = 30;
export const DUTY_MINUTES_MIN = 5;
export const DUTY_MINUTES_MAX = 120;
export const DUTY_DEEP_MINUTES_MAX = 240;
/** 팝업 = 안내 시각 ~ (시작 시각과 안내 시각 중 늦은 쪽) + 이 분 */
export const DUTY_POPUP_AFTER_MIN = 60;

/** '먼저 내 자리 5분' 처음 목록(OR6) — 이름 없는 일반 글 */
export const DUTY_DEFAULT_DESK_ITEMS: readonly string[] = [
  '모니터·데스크탑 먼지 닦기',
  '쓰레기 버리기, 안 쓰는 물건 치우기',
  '책상 위·키보드·마우스·전화기 닦기',
  '의자 등받이·팔걸이·바퀴',
  '발밑·전선 주변 겉먼지',
];
/** 집중 청소 처음 목록(OR5) */
export const DUTY_DEFAULT_DEEP_ITEMS: readonly string[] = ['가구·복합기 뒤편', '책상 밑 배선 정리', '손이 안 닿던 수납장 윗면'];

/** 처음 값 — 구역·사람은 비어 있음(화면에서 넣음). 부를 때마다 새 것 */
export function dutyDefaults(): DutyFields {
  return {
    startAt: '09:00',
    minutes: 15,
    zones: [],
    people: [],
    deepOn: true,
    deepMinutes: 30,
    deepItems: [...DUTY_DEFAULT_DEEP_ITEMS],
    deskItems: [...DUTY_DEFAULT_DESK_ITEMS],
    lead: '',
    rotate: true,
  };
}

// ───────── 한국 날짜 ─────────

const KST_MS = 9 * 3600_000;
const DAY_MS = 86_400_000;
const HM_RE = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;

/** 'YYYY-MM-DD' → 1970-01-01 부터의 날 수(잘못된 날짜 = NaN) */
function dayNumOf(ymd: string): number {
  if (!isValidYmd(ymd)) return NaN;
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY_MS;
}
const ymdOfDayNum = (n: number): string => new Date(n * DAY_MS).toISOString().slice(0, 10);
/** 그 날이 든 주의 월요일(날 수) — 1970-01-01 은 목요일 */
const mondayNum = (n: number): number => n - ((((n + 3) % 7) + 7) % 7);

/** UTC ms → 한국 날짜 'YYYY-MM-DD' */
export function dutyYmd(ms: number): string {
  return new Date(ms + KST_MS).toISOString().slice(0, 10);
}

/** 그 날이 든 주의 월요일 'YYYY-MM-DD'(월요일 시작). 잘못된 날짜면 '' */
export function dutyWeekOf(ymd: string): string {
  const n = dayNumOf(ymd);
  return Number.isFinite(n) ? ymdOfDayNum(mondayNum(n)) : '';
}

/** 한국 날짜 + 'HH:MM' → UTC ms */
function msOfKst(ymd: string, hm: string): number {
  const m = HM_RE.exec(hm);
  const n = dayNumOf(ymd);
  return m && Number.isFinite(n) ? n * DAY_MS - KST_MS + (Number(m[1]) * 60 + Number(m[2])) * 60_000 : NaN;
}

// ───────── 담당 계산 ─────────

const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** 기준 주부터 몇 주째(앞 날짜면 음수) */
function weeksFrom(baseWeek: string, ymd: string): number {
  const k = (mondayNum(dayNumOf(ymd)) - mondayNum(dayNumOf(baseWeek))) / 7;
  return Number.isFinite(k) ? k : 0;
}

/** 몇 칸 돌았나 — 늘 같은 장소면 0(rotate 가 없으면 돌아감) */
function shiftOf(d: { baseWeek: string; rotate?: boolean }, ymd: string): number {
  return d.rotate === false ? 0 : weeksFrom(d.baseWeek, ymd);
}

/** k 주째의 사람 차례 — [j] = j번째 구역 담당, 구역 수를 넘는 자리 = 쉬는 차례 */
function orderAt(people: readonly string[], k: number): string[] {
  return people.map((_, j) => people[mod(j - k, people.length)]);
}

function assignAt(zones: readonly DutyZone[], people: readonly string[], k: number): { rows: DutyRow[]; rest: string[] } {
  const order = orderAt(people, k);
  const rows: DutyRow[] = [];
  const todos = new Map<string, string[]>();
  zones.forEach((z, i) => {
    let row = rows.find((r) => r.zone === z.zone);
    if (!row) {
      row = { zone: z.zone, todo: '', names: [] };
      rows.push(row);
      todos.set(z.zone, []);
    }
    const name = order.length ? order[i % order.length] : '';
    if (name && !row.names.includes(name)) row.names.push(name);
    const t = todos.get(z.zone)!;
    if (z.todo && !t.includes(z.todo)) t.push(z.todo);
    row.todo = t.join(' · ');
  });
  return { rows, rest: order.slice(zones.length) };
}

/** 그 날(한국 날짜)이 든 주의 담당. 이름이 같은 구역(한 구역에 두 명)은 한 줄로 합침 */
export function assignDuty(d: Pick<DutySpec, 'zones' | 'people' | 'baseWeek'> & { rotate?: boolean }, ymd: string): { rows: DutyRow[]; rest: string[] } {
  return assignAt(d.zones, d.people, shiftOf(d, ymd));
}

/**
 * 기준 주를 ymd 가 든 주로 다시 잡고 사람 차례도 그 주 순서로 돌려 놓음 — **담당은 하나도 안 바뀜**(앞뒤 어느 주든).
 * 편집 화면이 보여 주는 명단 = 이 결과(첫 사람 = 첫 구역), 저장도 "보이는 순서 + 그 주"(설계 §3-3). 늘 같은 장소면 명단은 그대로(주만 바뀜).
 */
export function rebaseDuty<T extends Pick<DutySpec, 'people' | 'baseWeek'> & { rotate?: boolean }>(d: T, ymd: string): T {
  const week = dutyWeekOf(ymd);
  if (!week) return d;
  return { ...d, people: orderAt(d.people, shiftOf(d, ymd)), baseWeek: week };
}

/**
 * 이번 회차가 그 달 마지막인가. deepOn 이 꺼져 있으면 늘 false.
 * nextYmd(예약이 알려 준 다음 회차 날짜)가 있으면 그것이 다음 달인지로 — 매일·평일 예약도 그 달 마지막 회차 하나만.
 * 없으면(예약을 모름·끝남) 회차 날짜 + 7일이 다음 달인지로(OR5 — 주 1회 예약이면 같은 답).
 */
export function isDeepDay(d: Pick<DutySpec, 'deepOn'>, ymd: string, nextYmd?: string | null): boolean {
  const n = dayNumOf(ymd);
  if (!d.deepOn || !Number.isFinite(n)) return false;
  if (typeof nextYmd === 'string' && isValidYmd(nextYmd)) return nextYmd.slice(0, 7) !== ymd.slice(0, 7);
  return ymdOfDayNum(n + 7).slice(0, 7) !== ymd.slice(0, 7);
}

/** 예약의 다음 회차 날짜(한국) — 건너뛰기 표시는 안 봄(건너뛴 회차도 그 달의 회차로 셈). 없으면 null */
function nextYmdOf(rule: NoticeRuleSpec | undefined, occMs: number): string | null | undefined {
  if (!rule) return undefined;
  const n = nextOccurrence(rule, occMs);
  return n === null ? null : dutyYmd(n);
}

// ───────── 글 ─────────

/** '09:00' → '오전 9시' · '09:15' → '오전 9시 15분' · '13:00' → '오후 1시' */
export function startTimeText(hm: string): string {
  const m = HM_RE.exec(hm);
  if (!m) return hm;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return `${h < 12 ? '오전' : '오후'} ${h > 12 ? h - 12 : h}시${mi ? ` ${mi}분` : ''}`;
}

function minutesText(n: number): string {
  if (n < 60) return `${n}분`;
  return `${Math.floor(n / 60)}시간${n % 60 ? ` ${n % 60}분` : ''}`;
}

/** '오전 9시부터 15분' */
export function dutyWhenText(d: Pick<DutySpec, 'startAt' | 'minutes' | 'deepMinutes'>, deep: boolean): string {
  return `${startTimeText(d.startAt)}부터 ${minutesText(deep ? d.deepMinutes : d.minutes)}`;
}

/** 그날 담당 + 글자(팝업·띠·미리 보기가 쓰는 모양). nextYmd = 예약의 다음 회차 날짜(집중 청소 판단 — isDeepDay) */
export function dutyDay(d: DutySpec, ymd: string, nextYmd?: string | null): DutyDay {
  const deep = isDeepDay(d, ymd, nextYmd);
  const { rows, rest } = assignDuty(d, ymd);
  return {
    rows,
    rest,
    when: dutyWhenText(d, deep),
    deep,
    deepItems: [...d.deepItems],
    deskItems: [...d.deskItems],
    lead: d.lead,
    people: [...new Set(rebaseDuty(d, ymd).people)],
    rotate: d.rotate !== false,
  };
}

/** 카톡 글 조각(OR12 모양) — 할 일(todo)은 안 넣음. 글의 나머지(제목·본문·사진)는 message.ts buildNoticeMessage */
function textOf(d: DutySpec, dateLabel: string, deep: boolean, a: { rows: DutyRow[]; rest: string[] }): string {
  const lines = [`🧹 ${dateLabel} ${dutyWhenText(d, deep)}${deep ? ' · 이번 달 집중 청소' : ''}`];
  // '내 자리' 목록을 비워 두면 팝업에도 그 칸이 없으므로 글에서도 뺌
  if (d.deskItems.length) lines.push('먼저 내 자리 5분, 그다음 공용 구역이에요.');
  lines.push('');
  for (const r of a.rows) lines.push(`· ${r.zone} — ${r.names.join(', ')}`);
  if (a.rest.length) lines.push(`· 쉬는 차례 — ${a.rest.join(', ')}`);
  if (deep && d.deepItems.length) lines.push(`집중 청소(다 같이) — ${d.deepItems.join(', ')}`);
  if (d.lead) lines.push(`총괄 — ${d.lead}`);
  return lines.join('\n');
}

/** 그 회차(ms — 예약이 읽은 next_run_at 그대로, C1)의 담당표 글. rule = 그 예약(집중 청소를 그 달 마지막 회차로 — 없으면 + 7일로) */
export function dutyText(d: DutySpec, occMs: number, rule?: NoticeRuleSpec): string {
  const ymd = dutyYmd(occMs);
  return textOf(d, kstDateWithWeekday(occMs), isDeepDay(d, ymd, nextYmdOf(rule, occMs)), assignDuty(d, ymd));
}

/** 앞으로 나올 수 있는 **가장 긴** 담당표 글(C6 — 사람 수만큼의 차례 × 집중 청소 주까지, 날짜도 가장 긴 꼴) */
export function longestDutyText(d: DutySpec): string {
  let best = '';
  let len = -1;
  for (let k = 0; k < (d.rotate === false ? 1 : Math.max(1, d.people.length)); k++) {
    const a = assignAt(d.zones, d.people, k);
    for (const deep of d.deepOn ? [false, true] : [false]) {
      const t = textOf(d, '12/22(화)', deep, a);
      const n = [...t].length;
      if (n > len) {
        best = t;
        len = n;
      }
    }
  }
  return best;
}

// ───────── 회차 ─────────

/** 오늘(한국) 회차 — 이미 지난 시각이어도. 없으면 null */
export function todayOccurrence(rule: NoticeRuleSpec, nowMs: number): number | null {
  const start = Math.floor((nowMs + KST_MS) / DAY_MS) * DAY_MS - KST_MS;
  const t = nextOccurrence(rule, start - 1);
  return t !== null && t < start + DAY_MS ? t : null;
}

/** after 뒤의, 건너뛰지 않은 첫 회차 */
function nextUnskipped(rule: NoticeRuleSpec, skipAtMs: number | null, after: number): number | null {
  const n = nextOccurrence(rule, after);
  return n !== null && n === skipAtMs ? nextOccurrence(rule, n) : n;
}

/**
 * 지금 보내기·미리 보기가 붙일 회차(C3) — 오늘 회차가 있으면 오늘(지난 시각이어도), 없으면 건너뛰지 않은 다음 회차. 예약이 없거나 끝났으면 null.
 * 예약이 꺼져 있어도 요일·시각만 있으면 됨(부르는 쪽이 enabled 를 안 봄).
 */
export function dutyOccurrence(rule: NoticeRuleSpec, skipAtMs: number | null, nowMs: number): { ms: number; today: boolean } | null {
  const t = todayOccurrence(rule, nowMs);
  if (t !== null && t !== skipAtMs) return { ms: t, today: true };
  const n = nextUnskipped(rule, skipAtMs, nowMs);
  return n === null ? null : { ms: n, today: false };
}

/** 지금 보내기·미리 보기의 담당표 글 — 서버(compose)와 화면 초안 미리 보기가 같이 씀. 붙일 날짜가 없으면 null(duty_no_rule) */
export function dutyTextNow(d: DutySpec, rule: NoticeRuleSpec, skipAtMs: number | null, nowMs: number): string | null {
  const occ = dutyOccurrence(rule, skipAtMs, nowMs);
  return occ ? dutyText(d, occ.ms, rule) : null;
}

/** 팝업이 떠 있는 때 — 안내 시각 ~ (시작 시각과 안내 시각 중 늦은 쪽) + 60분(기본 08:50~10:00) */
export function dutyPopupWindow(d: Pick<DutySpec, 'startAt'>, occMs: number): { from: number; until: number } {
  const start = msOfKst(dutyYmd(occMs), d.startAt);
  return { from: occMs, until: Math.max(occMs, Number.isFinite(start) ? start : occMs) + DUTY_POPUP_AFTER_MIN * 60_000 };
}

/**
 * 명단을 고칠 때의 기준 회차 — 오늘 회차의 팝업이 아직 안 끝났으면 오늘, 끝났으면 건너뛰지 않은 다음 회차.
 * (오늘 10시가 지난 뒤 명단을 고치면 "다음 주 차례"를 고치는 것)
 */
export function dutyEditOccurrence(rule: NoticeRuleSpec, d: Pick<DutySpec, 'startAt'>, skipAtMs: number | null, nowMs: number): number | null {
  const t = todayOccurrence(rule, nowMs);
  if (t !== null && t !== skipAtMs && nowMs < dutyPopupWindow(d, t).until) return t;
  return nextUnskipped(rule, skipAtMs, nowMs);
}

/** 명단 저장을 막는 때 — 오늘 회차의 안내 시각 ~ 팝업 끝(카톡과 팝업 담당이 달라지지 않게). 안 막으면 null, 막으면 풀리는 때(ms) */
export function dutyLockedUntil(rule: NoticeRuleSpec, d: Pick<DutySpec, 'startAt'>, nowMs: number): number | null {
  const t = todayOccurrence(rule, nowMs);
  if (t === null) return null;
  const w = dutyPopupWindow(d, t);
  return nowMs >= w.from && nowMs < w.until ? w.until : null;
}

/** 기준 회차부터 n 회차의 담당(건너뛰는 회차는 뺌) — 화면 '다음 회차 · 그다음' 표 */
export function dutyRounds(d: DutySpec, rule: NoticeRuleSpec, skipAtMs: number | null, nowMs: number, n: number): DutyRound[] {
  const out: DutyRound[] = [];
  let ms = dutyEditOccurrence(rule, d, skipAtMs, nowMs);
  while (ms !== null && out.length < n) {
    const ymd = dutyYmd(ms);
    out.push({ ms, ymd, label: kstDateWithWeekday(ms), ...dutyDay(d, ymd, nextYmdOf(rule, ms)) });
    ms = nextUnskipped(rule, skipAtMs, ms);
  }
  return out;
}

// ───────── 공휴일 알림(OR10 — 저절로 옮기지 않고 알려만 줌) ─────────

/**
 * 한국 공휴일·대체공휴일 — **아는 범위는 DUTY_HOLIDAYS_UNTIL 까지**(저장소에 다른 공휴일 목록이 없어 여기 둠, 해마다 더할 것).
 * 2026-12-17 공개 달력 두 곳과 대조함. 임시공휴일은 정해지면 한 줄 더함.
 */
export const DUTY_HOLIDAYS: Readonly<Record<string, string>> = {
  '2026-12-25': '크리스마스',
  '2027-01-01': '새해 첫날',
  '2027-02-06': '설 연휴',
  '2027-02-07': '설날',
  '2027-02-08': '설 연휴',
  '2027-02-09': '설날 대체공휴일',
  '2027-03-01': '삼일절',
  '2027-05-01': '노동절',
  '2027-05-03': '노동절 대체공휴일',
  '2027-05-05': '어린이날',
  '2027-05-13': '부처님오신날',
  '2027-06-06': '현충일',
  '2027-07-17': '제헌절',
  '2027-07-19': '제헌절 대체공휴일',
  '2027-08-15': '광복절',
  '2027-08-16': '광복절 대체공휴일',
  '2027-09-14': '추석 연휴',
  '2027-09-15': '추석',
  '2027-09-16': '추석 연휴',
  '2027-10-03': '개천절',
  '2027-10-04': '개천절 대체공휴일',
  '2027-10-09': '한글날',
  '2027-10-11': '한글날 대체공휴일',
  '2027-12-25': '크리스마스',
  '2027-12-27': '크리스마스 대체공휴일',
};
export const DUTY_HOLIDAYS_UNTIL = '2027-12-31';

export type DutyHoliday = {
  ms: number;
  ymd: string;
  /** '2/9(화)' */
  label: string;
  /** '설날 대체공휴일' */
  name: string;
  /** 바로 다음 회차라 지금 [다음 한 번 건너뛰기] 를 누를 수 있음 */
  next: boolean;
};

/** 앞으로 count 회차 안의 공휴일(이미 건너뛰기를 건 회차는 뺌) */
export function dutyHolidays(rule: NoticeRuleSpec, skipAtMs: number | null, nowMs: number, count = 8): DutyHoliday[] {
  const out: DutyHoliday[] = [];
  upcoming(rule, nowMs, count).forEach((ms, i) => {
    const ymd = dutyYmd(ms);
    const name = DUTY_HOLIDAYS[ymd];
    if (name && ms !== skipAtMs) out.push({ ms, ymd, label: kstDateWithWeekday(ms), name, next: i === 0 });
  });
  return out;
}

/** 공휴일 알림 한 줄 */
export function dutyHolidayText(h: DutyHoliday): string {
  return h.next
    ? `${h.label}는 공휴일이에요(${h.name}) — 쉬려면 예약 상자의 [다음 한 번 건너뛰기]를 눌러 주세요.`
    : `${h.label}는 공휴일이에요(${h.name}) — 그 주가 되면 [다음 한 번 건너뛰기]를 눌러 주세요.`;
}

// ───────── 입력 검사 ─────────

export type DutyErrorCode =
  | 'start_at'
  | 'minutes'
  | 'deep_minutes'
  | 'zones'
  | 'zone_text'
  | 'todo_text'
  | 'people'
  | 'person_text'
  | 'person_dup'
  | 'pairs'
  | 'items'
  | 'item_text'
  | 'lead_text'
  | 'private_text';

/** 검사 이유 → 쉬운 말(화면·서버 공용) */
export const DUTY_ERROR_TEXT: Readonly<Record<DutyErrorCode, string>> = {
  start_at: '시작 시각을 HH:MM 으로 적어 주세요.',
  minutes: `시간(분)은 ${DUTY_MINUTES_MIN}~${DUTY_MINUTES_MAX}분으로 적어 주세요.`,
  deep_minutes: `집중 청소 시간(분)은 ${DUTY_MINUTES_MIN}~${DUTY_DEEP_MINUTES_MAX}분으로 적어 주세요.`,
  zones: `구역은 1~${DUTY_ZONES_MAX}개로 넣어 주세요.`,
  zone_text: `구역 이름은 1~${DUTY_ZONE_LEN}자로 적어 주세요.`,
  todo_text: `구역의 할 일은 ${DUTY_TODO_LEN}자까지예요.`,
  people: `사람은 1~${DUTY_PEOPLE_MAX}명으로 넣어 주세요.`,
  person_text: `사람 이름은 ${DUTY_PERSON_LEN}자까지, 한 칸에 한 명씩 적어 주세요.`,
  person_dup: '같은 이름이 두 번 있어요 — 이름이 같은 분은 홍길동A처럼 나눠 적어 주세요.',
  pairs: '늘 같은 장소로 두려면 줄마다 장소와 사람 이름을 둘 다 적어 주세요.',
  items: `할 일 목록은 ${DUTY_ITEMS_MAX}개까지예요.`,
  item_text: `할 일 한 줄은 ${DUTY_ITEM_LEN}자까지예요.`,
  lead_text: `총괄 이름은 ${DUTY_LEAD_LEN}자까지예요.`,
  private_text: '전화번호·메일·인터넷 주소는 넣을 수 없어요 — 카톡방과 화면에 그대로 보여요.',
};

/** 한 줄 글로 다듬음 — 글자가 아니면 null. 줄바꿈·여러 칸은 한 칸, 안 보이는 글자·깨진 글자 조각은 지움 */
function oneLine(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  return v
    .slice(0, 1000)
    .normalize('NFC')
    .replace(/[\uD800-\uDFFF]/gu, '')
    .replace(/\s+/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F-\u009F​-‏‪-‮⁠-⁩]/g, '')
    .replace(/ {2,}/g, ' ')
    .trim();
}
const len = (s: string): number => [...s].length;
const minutesOk = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= DUTY_MINUTES_MIN && v <= max;

/**
 * 화면 값 → 다듬은 값 또는 이유 code. 통째로 빈 줄(구역·사람·목록)은 버림 — 차례는 그대로.
 * isSafe = 전화·메일·주소(URL) 꼴이 아닌가 — 기준은 lib/notice/by.ts 한 곳이라 **서버가 넘김**(화면에서 부를 땐 생략 — 저장할 때 서버가 봄).
 */
export function cleanDuty(
  input: unknown,
  isSafe: (s: string) => boolean = () => true,
): { ok: true; duty: DutyFields } | { ok: false; code: DutyErrorCode } {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const bad = (code: DutyErrorCode) => ({ ok: false as const, code });

  const startAt = o.startAt;
  if (typeof startAt !== 'string' || !HM_RE.test(startAt)) return bad('start_at');
  if (!minutesOk(o.minutes, DUTY_MINUTES_MAX)) return bad('minutes');
  if (!minutesOk(o.deepMinutes, DUTY_DEEP_MINUTES_MAX)) return bad('deep_minutes');

  const zones: DutyZone[] = [];
  for (const z of Array.isArray(o.zones) ? o.zones.slice(0, 100) : []) {
    const r = (z && typeof z === 'object' ? z : {}) as Record<string, unknown>;
    const zone = oneLine(r.zone);
    const todo = oneLine(r.todo ?? '');
    if (zone === null) return bad('zone_text');
    if (todo === null) return bad('todo_text');
    if (!zone && !todo) continue;
    if (!zone || len(zone) > DUTY_ZONE_LEN) return bad('zone_text');
    if (len(todo) > DUTY_TODO_LEN) return bad('todo_text');
    zones.push({ zone, todo });
  }
  if (zones.length < 1 || zones.length > DUTY_ZONES_MAX) return bad('zones');

  // 없으면 돌아감(예전 값·SQL 62번 전 줄)
  const rotate = o.rotate !== false;
  const people: string[] = [];
  for (const p of Array.isArray(o.people) ? o.people.slice(0, 100) : []) {
    const name = oneLine(p);
    if (name === null) return bad('person_text');
    if (!name) continue;
    // 쉼표 = 두 사람을 한 칸에, '*' = 기기 기억 값(여럿이·담당 아님)과 겹침
    if (len(name) > DUTY_PERSON_LEN || /[,，、]/.test(name) || name.startsWith('*')) return bad('person_text');
    // 늘 같은 장소면 한 사람이 여러 장소를 맡을 수 있음(돌아갈 때만 겹침 금지 — 차례가 꼬임)
    if (rotate && people.includes(name)) return bad('person_dup');
    people.push(name);
  }
  if (people.length < 1 || people.length > DUTY_PEOPLE_MAX) return bad('people');
  // 늘 같은 장소 = 줄마다 장소 ↔ 사람 짝 — 남는 장소·사람이 있으면 누가 어디인지 모름
  if (!rotate && people.length !== zones.length) return bad('pairs');

  const lists: string[][] = [];
  for (const src of [o.deepItems, o.deskItems]) {
    const out: string[] = [];
    for (const v of Array.isArray(src) ? src.slice(0, 100) : []) {
      const t = oneLine(v);
      if (t === null || len(t) > DUTY_ITEM_LEN) return bad('item_text');
      if (t && !out.includes(t)) out.push(t);
    }
    if (out.length > DUTY_ITEMS_MAX) return bad('items');
    lists.push(out);
  }
  const [deepItems, deskItems] = lists;

  const lead = oneLine(o.lead ?? '');
  if (lead === null || len(lead) > DUTY_LEAD_LEN) return bad('lead_text');

  const texts = [...zones.flatMap((z) => [z.zone, z.todo]), ...people, ...deepItems, ...deskItems, lead];
  if (texts.some((t) => t !== '' && !isSafe(t))) return bad('private_text');

  return {
    ok: true,
    duty: { startAt, minutes: o.minutes, zones, people, deepOn: o.deepOn === true, deepMinutes: o.deepMinutes, deepItems, deskItems, lead, rotate },
  };
}
