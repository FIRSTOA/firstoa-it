// 공지 예약 회차 계산 — 순수 함수(값 import 없음, 화면·서버 공용). 설계 docs/tasks/2026-12-11-notice-kakao.md §5-1.
// 한국 시각 = UTC+9 고정(서머타임 없음) → Intl·로컬 Date 를 쓰지 않고 Date.UTC(…, hh-9, mm) 로만 계산.
// days 비트: 월=1·화=2·수=4·목=8·금=16·토=32·일=64 (매일=127, 평일=31).

export type NoticeRuleSpec = {
  days: number;
  /** 'HH:MM' 한국 시각 */
  at: string;
  /** 'YYYY-MM-DD' 한국 날짜 */
  startsOn: string;
  /** 'YYYY-MM-DD' 또는 '' = 끝 없음 */
  endsOn: string;
};

/** 예약 시각 범위(한밤 카톡 막기) — config.ts 가 다시 내보냄(숫자는 여기 한 곳) */
export const NOTICE_TIME_MIN = '06:00';
export const NOTICE_TIME_MAX = '22:00';
/** ends_on ≤ starts_on + 366일 */
export const NOTICE_RULE_MAX_SPAN_DAYS = 366;
/** 놓침 셈 안전 상한 */
export const NOTICE_MISSED_COUNT_CAP = 400;

const KST_MS = 9 * 3600_000;
const DAY_MS = 86_400_000;
const AT_RE = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;
const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const WEEKDAY_NAMES = ['월', '화', '수', '목', '금', '토', '일'] as const;

type Ymd = { y: number; m: number; d: number };

function parseYmd(s: string): Ymd | null {
  const m = YMD_RE.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 2000 || y > 2100) return null;
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return { y, m: mo, d };
}

/** 한국 날짜(YYYY-MM-DD) → 1970-01-01 부터의 날 수 */
function dayNum(p: Ymd): number {
  return Math.floor(Date.UTC(p.y, p.m - 1, p.d) / DAY_MS);
}

function ymdOfDayNum(n: number): Ymd {
  const t = new Date(n * DAY_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/** 날 수 → 비트(월=1 … 일=64). 1970-01-01 은 목요일 */
function bitOfDayNum(n: number): number {
  const dow = new Date(n * DAY_MS).getUTCDay(); // 0=일
  return 1 << ((dow + 6) % 7);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function ymdText(p: Ymd): string {
  return `${p.y}-${pad2(p.m)}-${pad2(p.d)}`;
}

/** 한국 달력으로 본 날 수 (UTC ms → 한국 날짜) */
function kstDayNumOf(ms: number): number {
  return Math.floor((ms + KST_MS) / DAY_MS);
}

function parseAt(at: string): { hh: number; mm: number } | null {
  const m = AT_RE.exec(at);
  return m ? { hh: Number(m[1]), mm: Number(m[2]) } : null;
}

function isSingleBit(n: number): boolean {
  return n > 0 && (n & (n - 1)) === 0;
}

export type RuleSpecErrorCode = 'days' | 'at' | 'at_range' | 'starts' | 'ends' | 'once_day';

/**
 * 규칙 모양 검사. todayYmd = 오늘 한국 날짜(호출하는 쪽이 kstToday 로).
 * 시작일이 오늘보다 과거면 기본은 'starts' 오류(새로 정할 때). **저장된 규칙을 그대로 다시 저장할 때는
 * opts.allowPastStart = true** 로 불러야 막히지 않음(시작일이 안 바뀐 경우).
 */
export function validateRuleSpec(
  spec: unknown,
  todayYmd: string,
  opts?: { allowPastStart?: boolean },
): { ok: true; spec: NoticeRuleSpec } | { ok: false; code: RuleSpecErrorCode } {
  const s = spec && typeof spec === 'object' ? (spec as Record<string, unknown>) : {};
  const days = s.days;
  if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 127) return { ok: false, code: 'days' };
  const at = s.at;
  if (typeof at !== 'string' || !parseAt(at)) return { ok: false, code: 'at' };
  if (at < NOTICE_TIME_MIN || at > NOTICE_TIME_MAX) return { ok: false, code: 'at_range' };
  const startsOn = s.startsOn;
  const startP = typeof startsOn === 'string' ? parseYmd(startsOn) : null;
  if (typeof startsOn !== 'string' || !startP) return { ok: false, code: 'starts' };
  if (!opts?.allowPastStart && parseYmd(todayYmd) && startsOn < todayYmd) return { ok: false, code: 'starts' };
  const endsOn = s.endsOn === undefined || s.endsOn === null ? '' : s.endsOn;
  if (typeof endsOn !== 'string') return { ok: false, code: 'ends' };
  if (endsOn !== '') {
    const endP = parseYmd(endsOn);
    if (!endP) return { ok: false, code: 'ends' };
    const span = dayNum(endP) - dayNum(startP);
    if (span < 0 || span > NOTICE_RULE_MAX_SPAN_DAYS) return { ok: false, code: 'ends' };
    // '한 번' = 같은 날 + 그 날 요일 비트 하나
    if (span === 0 && days !== bitOfDayNum(dayNum(startP))) return { ok: false, code: 'once_day' };
  }
  return { ok: true, spec: { days, at, startsOn, endsOn } };
}

function occMs(dn: number, at: string): number {
  const p = ymdOfDayNum(dn);
  const t = parseAt(at);
  if (!t) return NaN;
  return Date.UTC(p.y, p.m - 1, p.d, t.hh - 9, t.mm);
}

/** afterMs 보다 '뒤'(같으면 다음) 첫 회차의 UTC ms, 끝났거나 못 찾으면 null */
export function nextOccurrence(spec: NoticeRuleSpec, afterMs: number): number | null {
  const startP = parseYmd(spec.startsOn);
  if (!startP || !parseAt(spec.at) || !Number.isFinite(afterMs)) return null;
  const endP = spec.endsOn ? parseYmd(spec.endsOn) : null;
  if (spec.endsOn && !endP) return null;
  const endN = endP ? dayNum(endP) : Infinity;
  let dn = Math.max(dayNum(startP), kstDayNumOf(afterMs));
  for (let i = 0; i < 8; i++, dn++) {
    if (dn > endN) return null;
    if (!(spec.days & bitOfDayNum(dn))) continue;
    const t = occMs(dn, spec.at);
    if (t > afterMs) return t;
  }
  return null;
}

/** (fromMs, toMs] 안의 회차 수 — 놓침 셈 */
export function occurrencesBetween(spec: NoticeRuleSpec, fromMs: number, toMs: number, cap: number = NOTICE_MISSED_COUNT_CAP): number {
  let n = 0;
  let cur = fromMs;
  while (n < cap) {
    const nx = nextOccurrence(spec, cur);
    if (nx === null || nx > toMs) break;
    n++;
    cur = nx;
  }
  return n;
}

/** fromMs 뒤 회차 n 개(화면 "다음 3번") */
export function upcoming(spec: NoticeRuleSpec, fromMs: number, n: number): number[] {
  const out: number[] = [];
  let cur = fromMs;
  while (out.length < n) {
    const nx = nextOccurrence(spec, cur);
    if (nx === null) break;
    out.push(nx);
    cur = nx;
  }
  return out;
}

/** 회차 열쇠 `<rule id>@YYYY-MM-DDTHH:MM`(한국 분) */
export function occKey(ruleId: string, atMs: number): string {
  const t = new Date(atMs + KST_MS);
  return `${ruleId}@${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}T${pad2(t.getUTCHours())}:${pad2(t.getUTCMinutes())}`;
}

/** 한국 날짜 글 — 'M/D(요)' */
export function kstDateWithWeekday(ms: number): string {
  const n = kstDayNumOf(ms);
  const p = ymdOfDayNum(n);
  const w = WEEKDAY_NAMES[(new Date(n * DAY_MS).getUTCDay() + 6) % 7];
  return `${p.m}/${p.d}(${w})`;
}

/** '매일 09:00' · '평일 09:00' · '매주 월·수·금 09:00' · '12/15(월) 09:00 한 번' (+ ' · ~12/31') */
export function describeRule(spec: NoticeRuleSpec): string {
  const startP = parseYmd(spec.startsOn);
  const endP = spec.endsOn ? parseYmd(spec.endsOn) : null;
  if (startP && endP && dayNum(startP) === dayNum(endP)) {
    const dn = dayNum(startP);
    const w = WEEKDAY_NAMES[(new Date(dn * DAY_MS).getUTCDay() + 6) % 7];
    return `${startP.m}/${startP.d}(${w}) ${spec.at} 한 번`;
  }
  let base: string;
  if (spec.days === 127) base = `매일 ${spec.at}`;
  else if (spec.days === 31) base = `평일 ${spec.at}`;
  else {
    const names: string[] = [];
    for (let i = 0; i < 7; i++) if (spec.days & (1 << i)) names.push(WEEKDAY_NAMES[i]);
    base = `매주 ${names.join('·')} ${spec.at}`;
  }
  if (endP) {
    const sameYear = startP ? startP.y === endP.y : true;
    base += ` · ~${sameYear ? '' : `${endP.y}/`}${endP.m}/${endP.d}`;
  }
  return base;
}

export type TickPlan =
  | { kind: 'send'; next: number | null }
  | { kind: 'skip_once'; next: number | null }
  | { kind: 'late'; missed: number; next: number | null }
  | { kind: 'not_due' };

/**
 * 깨움 한 번의 판정. at = 규칙의 지금 회차(next_run_at), now = 지금.
 * next 는 늘 nextOccurrence(spec, now) — 지난 회차를 다시 잡지 않음.
 */
export function planTick(spec: NoticeRuleSpec, at: number, now: number, skipAt: number | null, graceMs: number): TickPlan {
  if (at > now) return { kind: 'not_due' };
  const next = nextOccurrence(spec, now);
  if (skipAt !== null && skipAt === at) return { kind: 'skip_once', next };
  if (now - at > graceMs) {
    return { kind: 'late', missed: Math.max(1, occurrencesBetween(spec, at - 1, now)), next };
  }
  return { kind: 'send', next };
}

/** 'YYYY-MM-DD' 모양·실제 날짜 검사(다른 파일이 날짜 입력을 거를 때) */
export function isValidYmd(s: string): boolean {
  return typeof s === 'string' && parseYmd(s) !== null;
}

export { ymdText as formatYmd };
