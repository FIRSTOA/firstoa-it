/**
 * ITAS 통계 — 순수(설계 docs/tasks/2026-12-23-itas-stats.md §8). 화면·서버 공용.
 * 값 import 는 `{ isOpenForIt } from './rules'` 하나뿐(D6 — 끝남 판정 사본 금지), 나머지는 `import type`
 * → `node --experimental-strip-types` 로 바로 시험됨(rules → feedRow·types 까지 전부 순수 TS).
 *
 * 이 파일이 하는 일
 *  - kindOf: AS / 원격 / 접수만 / 누적 시트만 / 모름 가름(§4-2 — ★ 차례를 바꾸지 말 것)
 *  - routeOf: 유입(전화 / 카카오 / 그 밖 / 안 적음, U8)
 *  - isTopGrade: 주요 업체(S·SS·V·VV — U3, 순서로 계산하지 않고 목록에 드는지만)
 *  - 기간(D8·D9): 한국 날짜 글자만 씀 — Date.now() 를 안 봄(오늘은 부르는 쪽이 kstYmd 로 넘김), 주 시작은 월요일
 *  - buildStatBlock / buildFlowRows / buildItasStats: 덩이 셋 + 흐름 + 글자별 표 + 뺀 것
 *  - 사람별(접수자·IT 처리자)은 authorRowsOf·handlerRowsOf **두 함수뿐** — 전체와 종류별(as·remote)이
 *    같은 함수를 인자만 달리해 씀(사본을 만들면 두 숫자가 갈라짐). 줄마다 top = **그 수에 이미 든** 주요 업체 몫(쌓기 막대)
 *
 * 2026-12-29 더함(설계 docs/tasks/2026-12-29-itas-stats-redesign.md §5 1·2차 — **더하기만 했고 위 함수들의 숫자는 그대로**)
 *  - authorRouteRowsOf: 접수자 × 유입(전화·카카오) 교차표(시트 ③④, R1)
 *  - periodHeadOf: 시작·끝·평일 수·주차(§4-2 B0) — ★ 공휴일은 못 뺌(V8 — 이 파일은 공휴일 목록을 import 하지 않음)
 *  - remoteHandlerRowsOf: 원격 담당자(cs_handling.handler)별 표(시트 ①②, R1) — IT 처리자와 **다른 사람**
 *  - halfDayOf: 접수 시각 오전 / 오후 / **시각 모름(00:00)**(V3 — 창구가 시각을 안 주면 한국 00:00 으로 채워져 옴)
 *  - durationOf: 'HH:mm' 둘 → 분(거꾸로·8시간 초과는 버림) + "적힌 건 n / 전체 m"(§4-5 — 먼저 재고 쓸지 정함)
 *  - doneDayApproxOf: "처리한 날" **어림**(R5 — 완료 시각 칸이 없어 마지막 저장 때로 대신, 고치면 날짜가 밀림)
 *  - csRemoteBlockOf: **FIRSTOA CS 통계 전용 창구**로 받은 줄(CsCountRow)로 `📡 원격 담당자별` 표 한 장
 *    (사용자 2026-12-29 "원격 담당자별 표만 CS 로" — 이 표 **하나만** 근거가 다릅니다.
 *     창구를 부르는 곳은 `lib/itas/countWindow.ts` 하나이고, 이 파일은 받은 줄을 세기만 합니다)
 *
 * ★ 안 하는 것: DB·시트·창구 읽기, 저장, 완료한 날짜로 **정확히** 세기(그 칸이 없음 — D7: 접수한 달 기준 완료율.
 *   doneApprox 는 이름 그대로 어림이라 all.done 과 다를 수 있고, 어느 쪽도 상대를 고치지 않음).
 */
import { isOpenForIt } from './rules';
import type { ItasStatus } from './types';

// ───────── 들어오는 줄(서버가 만들어 넘김 — statsQuery.ts) ─────────

/** 처리 줄 요약 — humanSaved = 사람이 한 번이라도 [저장](updated_by 가 비지 않음). 이름 원문은 handler 만 */
export type ItasStatWork = {
  status: ItasStatus;
  handler: string;
  humanSaved: boolean;
  /** 시작 'HH:mm' 또는 ''(it_itas_work.start_hm — 상세를 열 때 원격팀 값으로 미리 채워질 수 있음) */
  startHm: string;
  /** 종료 'HH:mm' 또는 '' */
  endHm: string;
  /** 처리 줄을 마지막으로 바꾼 때(ISO) — ★ **완료 시각이 아님**. "처리한 날" 어림에만 씀(R5) */
  updatedAt: string;
};

/** 통계 한 줄 — 주소·연락처·증상·메모·처리내용 칸이 **없음**(타입으로 막음). vendor 는 주요 업체 줄에만 담김(D10) */
export type ItasStatSource = {
  id: string;
  /** 접수일(한국 'YYYY-MM-DD') */
  receiptDate: string;
  /**
   * 접수 시각(ISO 글자, '' = 못 읽음) — 오전/오후 가름에만 씀(halfDayOf).
   * ★ 창구 줄에 시각이 없으면 받기가 **한국 00:00** 으로 채웁니다(feedRow.ts) → 00:00 은 '오전'이 아니라 '시각 모름'(V3).
   */
  receivedAt: string;
  /** 접수 종류 원문('IT'·'원격이관' … — 옛 줄은 빈 값일 수 있음, §4-3) */
  csType: string;
  hanjo: string;
  hasAppKey: boolean;
  hasCsSheetKey: boolean;
  hasSheetKey: boolean;
  route: string;
  grade: string;
  /** 주요 업체(isTopGrade) 줄만 — 나머지는 '' (§7-3) */
  vendor: string;
  csAuthor: string;
  csDone: boolean;
  csDeleted: boolean;
  csNotIt: boolean;
  sheetGone: boolean;
  /** 추가대수 원문(cs_handling.extraCount — 글자, 20자) — 끝낸 건의 '대수' 계산에만 씀 */
  extraCount: string;
  /**
   * 원격 담당자(cs_handling.handler) — 시트 ①② 의 '담당자'.
   * ★ IT 처리자(work.handler)와 **다른 사람**이고, 우리가 ITAS 에서 저장하면 처리자 이름을 CS 로 돌려보내므로
   *   **우리 팀원 이름이 섞여 돌아올 수 있음**(V2 — remoteHandlerRowsOf 의 sameAsIt 로 셈).
   */
  remoteHandler: string;
  /** 원격팀이 적은 시작 시각 글자(cs_handling.start — 보통 'HH:mm', 빈 값 많음) */
  remoteStart: string;
  /** 원격팀이 적은 종료 시각 글자(cs_handling.end) */
  remoteEnd: string;
  work: ItasStatWork | null;
};

/** 추가대수 상한 — 넘으면 오타로 보고 0 */
export const ITAS_EXTRA_MAX = 99;

/**
 * 추가대수 글자 → 숫자. 숫자만 뽑아 읽음('2'·'2대'·' 2 ' → 2). 못 읽음·음수·소수·상한 초과·빈 값 → 0.
 * 음수('-1')·소수('1.5')는 부호·소수점이 있어 통째로 0(숫자만 뽑아 1 로 읽지 않음).
 */
export function extraOf(raw: string | null | undefined): number {
  const s = (raw ?? '').normalize('NFKC').trim();
  if (s === '' || /[-.]/.test(s)) return 0;
  const m = s.match(/\d+/);
  if (!m) return 0;
  const n = Number(m[0]);
  return Number.isInteger(n) && n >= 0 && n <= ITAS_EXTRA_MAX ? n : 0;
}

/** 끝낸 한 건이 세는 대수 = 1 + 추가대수 */
function unitsOf(r: Pick<ItasStatSource, 'extraCount'>): number {
  return 1 + extraOf(r.extraCount);
}

// ───────── 종류(U9·D5) ─────────

export const ITAS_KINDS = ['as', 'remote', 'countOnly', 'ledger', 'unknown'] as const;
export type ItasKind = (typeof ITAS_KINDS)[number];

const KIND_LABEL: Record<ItasKind, string> = {
  as: 'AS',
  remote: '원격',
  countOnly: '접수만',
  ledger: '누적 시트만',
  unknown: '모름',
};
export function kindLabel(k: ItasKind): string {
  return KIND_LABEL[k] ?? '모름';
}

/** 'countOnly'(경영지원·운영지원·전략영업 …)는 접수 세기에만 — 완료율·처리자에서 뺌(U10) */
export function countsToward(k: ItasKind): boolean {
  return k !== 'countOnly';
}

type KindInput = Pick<ItasStatSource, 'csType' | 'hanjo' | 'hasAppKey' | 'hasCsSheetKey'>;

/**
 * ★ §4-2 가름 차례 — **바꾸지 말 것**.
 *   0) cs_type 이 있음: '원격' 들어감 → remote · 'IT' → as · 'CS' 들어감 → as · 그 밖 → countOnly
 *   1) cs_type 빔 + 창구 열쇠(app_key·cs_sheet_key) 둘 다 없음 → ledger
 *   2) cs_type 빔 + hanjo 에 'IT' → remote(어림)
 *   3) cs_type 빔 + hanjo 빔 → as(어림)
 *   4) 그 밖 → unknown
 * 1번을 2·3번 뒤로 옮기면 누적 'IT AS접수' 시트 줄이 전부 as 로 잘못 셈 — sheetRow.ts 는 그 줄에서 hanjo 를 아예 안 읽음(확인함).
 * hanjo 비교는 csRow.isItTab 과 같게 **대소문자 그대로 includes('IT')**.
 */
export function kindOf(row: KindInput): ItasKind {
  const type = (row.csType ?? '').trim();
  if (type !== '') {
    if (type.includes('원격')) return 'remote';
    const key = type.replace(/\s+/g, '').toUpperCase();
    if (key === 'IT') return 'as';
    if (key.includes('CS')) return 'as';
    return 'countOnly';
  }
  if (!row.hasAppKey && !row.hasCsSheetKey) return 'ledger';
  if ((row.hanjo ?? '').includes('IT')) return 'remote';
  if ((row.hanjo ?? '').trim() === '') return 'as';
  return 'unknown';
}

/** cs_type 이 비어 hanjo 로 어림잡은 줄인가(§4-3 — 화면 "n건은 옛 줄이라 어림잡았어요") */
export function kindGuessed(row: KindInput): boolean {
  if ((row.csType ?? '').trim() !== '') return false;
  if (!row.hasAppKey && !row.hasCsSheetKey) return false; // 누적 시트만 — 어림이 아님
  const k = kindOf(row);
  return k === 'remote' || k === 'as';
}

// ───────── 유입(U8) ─────────

export const ITAS_ROUTES = ['phone', 'kakao', 'other', 'none'] as const;
export type ItasRoute = (typeof ITAS_ROUTES)[number];

const ROUTE_LABEL: Record<ItasRoute, string> = { phone: '전화', kakao: '카카오', other: '그 밖', none: '안 적음' };
export function routeLabel(r: ItasRoute): string {
  return ROUTE_LABEL[r] ?? '그 밖';
}

/**
 * 실제 글자를 아직 모름(§8-3) → 글자 안에 '전화' / '카카오'·'카톡'·'톡' 이 있나로 어림.
 * 화면 아래 `유입 글자별 건수` 표로 실제 값이 바로 보이므로, 다르면 **이 함수 한 곳만** 고칠 것.
 */
export function routeOf(raw: string | null | undefined): ItasRoute {
  const s = (raw ?? '').replace(/\s+/g, '');
  if (s === '') return 'none';
  if (s.includes('전화')) return 'phone';
  if (s.includes('카카오') || s.includes('카톡') || s.includes('톡')) return 'kakao';
  return 'other';
}

// ───────── 접수 시각 오전/오후(시트 ① · 설계 §3-6 ⓐ) ─────────

export const ITAS_HALF_DAYS = ['am', 'pm', 'unknown'] as const;
export type ItasHalfDay = (typeof ITAS_HALF_DAYS)[number];

const HALF_DAY_LABEL: Record<ItasHalfDay, string> = { am: '오전', pm: '오후', unknown: '시각 모름(00:00)' };
export function halfDayLabel(h: ItasHalfDay): string {
  return HALF_DAY_LABEL[h] ?? '시각 모름(00:00)';
}

/** ISO 글자 → 한국 시각 조각(못 읽으면 null) — 시간대 라이브러리 없이 +9시간(normalize.kstYmd 와 같은 방식) */
function kstPartsOf(iso: string | null | undefined): { ymd: string; hour: number; minute: number } | null {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms + 9 * 3_600_000);
  return { ymd: d.toISOString().slice(0, 10), hour: d.getUTCHours(), minute: d.getUTCMinutes() };
}

/**
 * 접수 시각 → 오전(12시 앞) / 오후 / **시각 모름**.
 * ★ 한국 **00:00 은 '오전'이 아니라 '모름'**(V3) — 창구 줄에 시각이 없으면 받기가 그 값으로 채우기 때문(feedRow.ts).
 *   그래서 진짜 자정 접수도 '모름'으로 셉니다(드물고, 오전으로 쏠려 보이는 것보다 안전).
 * 가르는 기준 12:00 은 시트와 같게 **이 함수 한 곳**에만.
 */
export function halfDayOf(receivedAt: string | null | undefined): ItasHalfDay {
  const p = kstPartsOf(receivedAt);
  if (!p) return 'unknown';
  if (p.hour === 0 && p.minute === 0) return 'unknown';
  return p.hour < 12 ? 'am' : 'pm';
}

// ───────── 소요시간(시트 ① '시간:분'·'분'·'평균소요' · 설계 §3-1) ─────────

/**
 * 시각만 있고 날짜가 없어 자정을 넘긴 작업을 알 수 없음 — 이보다 길면 안 씀.
 * lib/opsReport/detail.ts 의 WORK_MIN_MAX 와 **같은 생각·같은 값**(이 파일은 값 import 가 isOpenForIt 하나뿐이라 사본 — 한쪽을 고치면 같이 볼 것).
 */
export const ITAS_DURATION_MAX_MIN = 480;

const HM_RE = /^\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*$/;
function hmMinutes(raw: string | null | undefined): number | null {
  const m = HM_RE.exec(raw ?? '');
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h < 24 && mi < 60 ? h * 60 + mi : null;
}

/**
 * 'HH:mm' 둘 → 걸린 분. 한쪽이 없거나·같거나·**거꾸로**이거나·8시간을 넘으면 null(= 미기록. **0분으로 안 셈**).
 */
export function durationOf(start: string | null | undefined, end: string | null | undefined): number | null {
  const a = hmMinutes(start);
  const b = hmMinutes(end);
  if (a === null || b === null) return null;
  const n = b - a;
  return n >= 1 && n <= ITAS_DURATION_MAX_MIN ? n : null;
}

/** 그 줄의 IT 처리 소요시간(it_itas_work.start_hm·end_hm) */
export function itDurationOf(row: Pick<ItasStatSource, 'work'>): number | null {
  return row.work ? durationOf(row.work.startHm, row.work.endHm) : null;
}
/** 그 줄의 원격팀 소요시간(cs_handling.start·end) */
export function remoteDurationOf(row: Pick<ItasStatSource, 'remoteStart' | 'remoteEnd'>): number | null {
  return durationOf(row.remoteStart, row.remoteEnd);
}
/** 둘 중 적힌 것 — IT 처리 줄 먼저(상세를 열면 원격팀 값으로 미리 채워 두므로 보통 같은 값) */
export function rowDurationOf(row: Pick<ItasStatSource, 'work' | 'remoteStart' | 'remoteEnd'>): number | null {
  return itDurationOf(row) ?? remoteDurationOf(row);
}

/** ★ 화면은 **먼저 filled / total 을 보고** 칸을 보일지 정할 것(§4-5 — 0 이면 칸을 통째로 숨김) */
export type DurationStat = {
  /** 소요시간이 적힌 건 수 */
  filled: number;
  /** 재려고 본 건 수 */
  total: number;
  /** 적힌 건들의 분 합 */
  sumMin: number;
  /** 평균(분, 반올림) — filled 가 0 이면 null(0분으로 안 보여 줌) */
  avgMin: number | null;
};

export function durationStatOf(
  members: readonly ItasStatSource[],
  pick: (r: ItasStatSource) => number | null = rowDurationOf,
): DurationStat {
  let filled = 0;
  let sumMin = 0;
  for (const r of members) {
    const n = pick(r);
    if (n === null) continue;
    filled += 1;
    sumMin += n;
  }
  return { filled, total: members.length, sumMin, avgMin: filled === 0 ? null : Math.round(sumMin / filled) };
}

/** 세 갈래를 한 번에 — it(우리 처리 줄) · remote(원격팀이 적은 시각) · any(둘 중 적힌 것) */
export type DurationStats = { it: DurationStat; remote: DurationStat; any: DurationStat };
function durationStatsOf(members: readonly ItasStatSource[]): DurationStats {
  return {
    it: durationStatOf(members, itDurationOf),
    remote: durationStatOf(members, remoteDurationOf),
    any: durationStatOf(members, rowDurationOf),
  };
}

// ───────── 등급(U3) ─────────

/** ★ 이 목록이 원본 — 주요 업체를 바꾸려면 여기만. 순서(이상/이하)로 계산하지 않음 */
export const ITAS_TOP_GRADES: readonly string[] = ['S', 'SS', 'V', 'VV'];

/** 등급 비교 열쇠 — NFKC(전각 Ｓ → S) → 공백 뗌 → 대문자 */
export function gradeKey(raw: string | null | undefined): string {
  return (raw ?? '').normalize('NFKC').replace(/\s+/g, '').toUpperCase();
}

export function isTopGrade(raw: string | null | undefined): boolean {
  const k = gradeKey(raw);
  return k !== '' && ITAS_TOP_GRADES.includes(k);
}

// ───────── 기간(D8·D9) — 한국 날짜 글자만 ─────────

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isYmd(s: string | null | undefined): boolean {
  return typeof s === 'string' && YMD_RE.test(s);
}

function utcOf(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}
function ymdOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** 한국 날짜 글자 더하기(달력 계산만 — 시간대 변환 없음) */
export function addDays(ymd: string, days: number): string {
  return ymdOf(utcOf(ymd) + days * 86_400_000);
}

const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'] as const;
/** 'YYYY-MM-DD' → '월'·'화' … (화면 제목용) */
export function weekdayKo(ymd: string): string {
  if (!isYmd(ymd)) return '';
  return WEEKDAY_KO[new Date(utcOf(ymd)).getUTCDay()];
}

/** 그 날이 든 주의 **월요일**(D8) */
export function weekMondayOf(ymd: string): string {
  if (!isYmd(ymd)) return ymd;
  const day = new Date(utcOf(ymd)).getUTCDay(); // 0 = 일
  return addDays(ymd, -((day + 6) % 7));
}

/** 달 첫날 'YYYY-MM-01' — n 달 앞뒤 */
export function monthStartOf(ymd: string, shift = 0): string {
  const [y, m] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + shift, 1));
  return dt.toISOString().slice(0, 10);
}
/** 그 달 마지막 날 */
export function monthEndOf(ymd: string): string {
  return addDays(monthStartOf(ymd, 1), -1);
}

export type FlowUnit = 'day' | 'week' | 'month';

/** 묶음 열쇠 — day 'YYYY-MM-DD' · week 그 주 월요일 · month 'YYYY-MM' */
export function bucketOf(ymd: string, unit: FlowUnit): string {
  if (unit === 'month') return ymd.slice(0, 7);
  if (unit === 'week') return weekMondayOf(ymd);
  return ymd;
}

export type StatRange = { label: string; from: string; to: string };

export function todayRange(today: string): StatRange {
  return { label: '오늘', from: today, to: today };
}
export function thisWeekRange(today: string): StatRange {
  return { label: '이번 주', from: weekMondayOf(today), to: today };
}
export function lastWeekRange(today: string): StatRange {
  const mon = weekMondayOf(today);
  return { label: '지난주', from: addDays(mon, -7), to: addDays(mon, -1) };
}
export function thisMonthRange(today: string): StatRange {
  return { label: '이번 달', from: monthStartOf(today), to: today };
}
export function lastMonthRange(today: string): StatRange {
  const start = monthStartOf(today, -1);
  return { label: '지난달', from: start, to: monthEndOf(start) };
}

/** 한 화면이 한 번에 읽는 기간 = 최근 12개월(§7-3 — 덩이 셋은 이 안에서 걸러 셈) */
export const STATS_MONTHS = 12;
export function statsReadRange(today: string): { from: string; to: string } {
  return { from: monthStartOf(today, -(STATS_MONTHS - 1)), to: today };
}

function inRange(ymd: string, from: string, to: string): boolean {
  return ymd !== '' && ymd >= from && ymd <= to;
}

/** 기간 머리(설계 §4-2 B0) — '2026-12-01 ~ 12-29 · 평일 21일 · 12월 5주차' 를 그리는 재료 */
export type PeriodHead = {
  from: string;
  to: string;
  /** 시작·끝을 넣은 날 수(기간이 이상하면 0) */
  days: number;
  /**
   * 주말(토·일)만 뺀 날 수.
   * ★ **공휴일은 안 뺐습니다**(V8 — 이 파일은 `lib/notice/duty.ts` 같은 값을 import 하지 않기로 약속).
   *   화면에 "공휴일은 안 뺐어요" 를 꼭 같이 적을 것.
   */
  weekdays: number;
  /** 끝 날 기준 달(1~12) */
  month: number;
  /** 끝 날이 그 달 **몇째 주**인가(그 달 1일이 든 주 = 1주차, 주 시작은 월요일 — weekMondayOf 와 같은 기준) */
  weekOfMonth: number;
  /** 기간이 걸친 주 수(월요일 기준, 1부터) — '주간평균' 나누기에 씀 */
  weeks: number;
};

/** 기간 머리 계산(순수 — 날짜 글자만 봄). from > to 이거나 꼴이 틀리면 숫자는 전부 0 */
export function periodHeadOf(from: string, to: string): PeriodHead {
  const bad: PeriodHead = { from, to, days: 0, weekdays: 0, month: 0, weekOfMonth: 0, weeks: 0 };
  if (!isYmd(from) || !isYmd(to) || from > to) return bad;
  let days = 0;
  let weekdays = 0;
  for (let cur = from; cur <= to; cur = addDays(cur, 1)) {
    days += 1;
    const d = new Date(utcOf(cur)).getUTCDay();
    if (d !== 0 && d !== 6) weekdays += 1;
  }
  const monToTo = weekMondayOf(to);
  const monthFirstMon = weekMondayOf(`${to.slice(0, 7)}-01`);
  const weekOfMonth = Math.round((utcOf(monToTo) - utcOf(monthFirstMon)) / (7 * 86_400_000)) + 1;
  const weeks = Math.round((utcOf(monToTo) - utcOf(weekMondayOf(from))) / (7 * 86_400_000)) + 1;
  return { from, to, days, weekdays, month: Number(to.slice(5, 7)), weekOfMonth, weeks };
}

// ───────── 줄 하나 판정 ─────────

export type ItasStatFlag = '' | 'cs_deleted' | 'cs_not_it' | 'sheet_gone';

/** 목록 listQuery.flagOf 와 **같은 차례** — 깃발이 붙은 줄은 통계에서 뺌(§6-1) */
export function flagOf(row: Pick<ItasStatSource, 'csDeleted' | 'csNotIt' | 'sheetGone' | 'hasAppKey' | 'hasCsSheetKey'>): ItasStatFlag {
  if (row.csDeleted) return 'cs_deleted';
  if (row.csNotIt) return 'cs_not_it';
  if (!row.hasAppKey && !row.hasCsSheetKey && row.sheetGone) return 'sheet_gone';
  return '';
}

/** 끝남 — ★ isOpenForIt 하나(D6). humanSaved 를 빼먹으면 목록·홈과 숫자가 갈라짐 */
export function isDoneRow(row: Pick<ItasStatSource, 'csDone' | 'work'>): boolean {
  return !isOpenForIt({ csDone: row.csDone }, row.work);
}

/** 사람 이름 — 앞뒤 공백만 뗌(R7 — 비슷한 이름을 **합치지 않음**) */
export function personOf(name: string | null | undefined): string {
  const s = (name ?? '').trim();
  return s === '' ? '(이름 없음)' : s;
}

// ───────── 결과 모양(§8-4) ─────────

export type StatRow = {
  key: string;
  label: string;
  /** 접수 수 */
  total: number;
  done: number;
  /** 끝낸 건의 대수 합(건마다 1 + 추가대수) — 추가대수가 없으면 done 과 같음 */
  doneUnits: number;
  open: number;
  /** done ÷ 처리 대상 수(정수 %) — 처리 대상이 0 이면 null → 화면 '-'(0% 아님, §8-6) */
  rate: number | null;
};
export type TopVendor = { vendor: string; grade: string; total: number; done: number };

/**
 * 사람별 한 줄 — top = 그중 주요 업체(S·SS·V·VV) 건수.
 * ★ top 은 **total 에 이미 든 일부**(따로 더하는 수가 아님 — 화면이 쌓기 막대로 그림). 늘 `top <= total`.
 */
export type PersonRow = StatRow & { top: number };

/**
 * 처리자 한 줄 — total = 맡음(사람이 [저장]한 건) · done = 끝남 · openedOnly = 열어만 본 건(§8-5 · U13).
 * ★ top = **끝낸 것 중** 주요 업체 건수 = done 에 든 일부. 늘 `top <= done`.
 */
export type HandlerRow = StatRow & {
  openedOnly: number;
  top: number;
  /** 끝낸 것 중 주요 업체의 대수 합(topUnits <= doneUnits) */
  topUnits: number;
};

/**
 * 한 표에 보여 주는 사람 수 — 넘으면 마지막 줄이 '그 밖 n명'(V7 — 서버에서 줄임).
 * ★ 그래프 쪽 `components/itasStats/StatBlock.tsx MAX_PEOPLE` 과 **같은 수**여야 합니다(표와 그래프에 다른 사람이 보이지 않게).
 */
export const ITAS_STAT_MAX_PEOPLE = 10;

/** 접수자 × 유입 교차표 한 줄(시트 ③④) */
export type AuthorRouteRow = {
  key: string;
  label: string;
  /** 유입별 접수 수 — 네 갈래가 **늘 다 있음**(0 이어도 칸을 보여 주려고, §4-5) */
  counts: Record<ItasRoute, number>;
  /** 그 줄 합계 */
  total: number;
  /** 'total' 맨 윗줄 총합 · 'person' 사람 · 'rest' 그 밖 n명 */
  kind: 'total' | 'person' | 'rest';
  /** kind 가 'rest' 일 때 합친 사람 수 — 아니면 0 */
  people: number;
};

/**
 * 원격 담당자 한 줄(시트 ①②) — ★ IT 처리자(HandlerRow)와 **다른 사람**.
 * top = 끝낸 것 중 주요 업체(done 에 든 일부) — handlerRowsOf 의 top 과 같은 뜻.
 */
export type RemoteHandlerRow = StatRow & {
  top: number;
  topUnits: number;
  /** 그중 우리 IT 처리자 이름과 **글자가 같은** 건수(V2 — 우리가 CS 로 돌려보낸 이름). total 에 든 일부 */
  sameAsIt: number;
};

/**
 * (2026-12-29 더함) FIRSTOA CS **통계 전용 읽기 창구**로 센 원격 담당자 한 줄.
 * ★ 위 `RemoteHandlerRow`(우리 DB 기준)와 **다른 타입**입니다 — 근거도 숫자도 다릅니다(섞지 말 것).
 *  - 우리 DB 판은 "한조처리에 IT 가 적힌 원격 접수"만 보지만, 이쪽은 **원격 탭 전부**를 봅니다.
 *  - 창구는 소요시간(시작·종료)을 안 줘서 `PersonDuration` 과 이어 붙이지 않습니다.
 *  - 우리 IT 처리자와 이름이 같은지(`sameAsIt`)도 셀 수 없습니다(창구 줄에 우리 처리 줄이 없음).
 */
export type CsRemoteHandlerRow = StatRow & {
  /** 끝낸 것 중 주요 업체(S·SS·V·VV) — done 에 든 일부라 늘 `top <= done` */
  top: number;
  /** topOfDone 의 대수판 — 늘 `topUnits <= doneUnits` */
  topUnits: number;
  /** 취소 — **완료율 분모에서 뺌**(할 일이 아니었던 건) */
  cancel: number;
  /** 처리여부를 몰라 끝남으로 안 센 건 — **분모에는 넣음**(모르는 것을 끝난 것으로 치지 않음) */
  unknown: number;
  /** `그 밖 n명` 줄이면 합친 사람 수, 아니면 0 */
  people: number;
};

/** 사람별 소요시간 — byHandler·byRemoteHandler 의 **같은 key** 로 이어 붙여 쓸 것(표 칸 하나) */
export type PersonDuration = { key: string; label: string; duration: DurationStat };

/**
 * (어림) 그 기간에 **처리한** 건 — 접수일이 아니라 처리 줄을 **마지막으로 저장한** 한국 날짜 기준(R5).
 * ★ 완료 시각 칸이 없어서 쓰는 임시값입니다. 그 건을 나중에 또 고치면 날짜가 **밀립니다** — 화면에 "어림"이라고 꼭 적을 것.
 */
export type DoneApproxStat = {
  /** 이 기간에 마지막 저장된 끝난 건 */
  done: number;
  /** 그 건들의 대수 합(1 + 추가대수) */
  doneUnits: number;
  /** 그중 **접수일이 이 기간 밖**인 것(= 접수일 기준 숫자 all.done 에는 안 든 건) */
  fromOtherDays: number;
  /** 사람이 저장한 적이 없어 날짜를 모르는 끝난 건(접수일이 이 기간 안인 것만 셈) */
  noSavedTime: number;
};

export type StatBlock = {
  label: string;
  from: string;
  to: string;
  /** 처리 대상(= countOnly 뺀 것) */
  all: StatRow;
  /** 접수 세기(countOnly 포함 — U10) */
  received: number;
  /** 끝낸 건의 추가대수 합(= all.doneUnits − all.done) — 0 이면 화면이 예전 그대로 */
  extraUnits: number;
  byKind: StatRow[];
  byRoute: StatRow[];
  byAuthor: PersonRow[];
  /** IT 처리자별 — 종류를 안 가린 전체(예전 그대로 + top 한 칸) */
  byHandler: HandlerRow[];
  /** IT 처리자별을 종류로 쪼갠 것 — as = AS 접수만 · remote = 원격 접수만(누적 시트만·모름은 어느 쪽에도 안 듦) */
  byHandlerKind: { as: HandlerRow[]; remote: HandlerRow[] };
  /** 아직 아무도 안 맡음(처리 줄 없음) */
  noWork: number;
  /** 열어만 본 건 합계(§8-5) */
  openedOnly: number;
  /** ⭐ 주요 업체(U7) — 숫자만 보이고 누르면 vendors 펼침 */
  top: { total: number; done: number; vendors: TopVendor[]; more: number };

  // ── 2026-12-29 더함(설계 §5 1·2차) — 위 칸은 하나도 안 바뀜 ──
  /** 기간 머리(B0) — 시작·끝·평일 수·주차. ★ 공휴일은 안 뺐음 */
  head: PeriodHead;
  /** 접수자 × 유입 교차표(시트 ③④) — 전체 / AS / 원격. 맨 윗줄이 '총합', 10명 넘으면 끝 줄 '그 밖 n명' */
  byAuthorRoute: { all: AuthorRouteRow[]; as: AuthorRouteRow[]; remote: AuthorRouteRow[] };
  /** 원격 담당자별(cs_handling.handler — 시트 ①②). 이름이 빈 줄은 표에 없음(remoteNoHandler 로 셈) */
  byRemoteHandler: RemoteHandlerRow[];
  /** 원격 담당자 이름이 비어 있는 처리 대상 줄 수 — 표가 비어 보이는 까닭을 화면이 말할 수 있게 */
  remoteNoHandler: number;
  /** 접수 시각 오전·오후·시각 모름(00:00) — ITAS_HALF_DAYS 차례, 0건도 줄이 있음(byRoute 와 같은 규칙) */
  byHalfDay: StatRow[];
  /** 소요시간(처리 대상 기준) — ★ 먼저 `filled / total` 을 보고 칸을 보일지 정할 것(§4-5) */
  duration: DurationStats;
  /** byHandler 와 **같은 key** 로 이어 붙이는 사람별 소요시간(rowDurationOf 기준) */
  byHandlerDuration: PersonDuration[];
  /** byRemoteHandler 와 **같은 key** */
  byRemoteHandlerDuration: PersonDuration[];
  /** (어림) 이 기간에 처리한 건 — R5. all.done(접수일 기준)과 **다른 숫자이고, 서로를 고치지 않음** */
  doneApprox: DoneApproxStat;
};

export type FlowRow = { key: string; label: string; total: number; as: number; remote: number; done: number; rate: number | null };
export type ValueCount = { value: string; label: string; count: number; top: boolean };
export type ItasStatValues = {
  csType: ValueCount[];
  hanjo: ValueCount[];
  route: ValueCount[];
  grade: ValueCount[];
  /** 추가대수 원문 글자별(실제로 어떤 글자로 오는지 눈으로 보려고) */
  extra: ValueCount[];
};

export type ItasStatsView = {
  today: string;
  rowCount: number;
  /** 5,000줄 상한에 걸렸나 — 걸리면 서버가 'too_many' 로 거절하므로 보통 false(R6) */
  truncated: boolean;
  from: string;
  to: string;
  blocks: { today: StatBlock; thisWeek: StatBlock; thisMonth: StatBlock };
  prev: { lastWeek: StatRow; lastMonth: StatRow };
  /** 이번 달 일별 */
  daily: FlowRow[];
  /** 최근 12개월 */
  monthly: FlowRow[];
  values: ItasStatValues;
  /**
   * (2026-12-29 더함) 읽은 기간 **전부**(최근 12개월)의 소요시간 — "이 칸을 아예 보여 줄 만한가"를 먼저 재는 용도(§4-5).
   * 덩이 하나의 `duration` 은 건수가 적어 0 이 나오기 쉬우므로, 칸을 숨길지는 **이 숫자**로 정할 것.
   */
  duration: DurationStats;
  /** cs_type 이 비어 hanjo 로 어림잡은 줄 수(§4-3) */
  guessed: number;
  excluded: { csDeleted: number; csNotIt: number; sheetGone: number; withWork: number };
};

// ───────── 집계 ─────────

const TOP_VENDOR_MAX = 100;

/** 접수 수 = members.length · 끝남/완료율 = countOnly 를 뺀 처리 대상에서만(U10) */
function statOf(key: string, label: string, members: readonly ItasStatSource[]): StatRow {
  const target = members.filter((r) => countsToward(kindOf(r)));
  const doneRows = target.filter(isDoneRow);
  const done = doneRows.length;
  return {
    key,
    label,
    total: members.length,
    done,
    doneUnits: doneRows.reduce((n, r) => n + unitsOf(r), 0),
    open: target.length - done,
    rate: target.length === 0 ? null : Math.round((done / target.length) * 100),
  };
}

function countedIn(rows: readonly ItasStatSource[], from: string, to: string): ItasStatSource[] {
  return rows.filter((r) => flagOf(r) === '' && inRange(r.receiptDate, from, to));
}

function byDescThenName(a: StatRow, b: StatRow): number {
  if (b.total !== a.total) return b.total - a.total;
  return a.label.localeCompare(b.label, 'ko');
}

/** 접수 중 주요 업체 수 — statOf 의 total(= members.length)에 든 일부라 늘 `top <= total` */
function topOfMembers(members: readonly ItasStatSource[]): number {
  return members.filter((r) => isTopGrade(r.grade)).length;
}

/**
 * 끝낸 것 중 주요 업체 수 — ★ statOf 의 done 과 **같은 차례**(countsToward → isDoneRow)에 isTopGrade 만 더한 것이라
 * 늘 `top <= done`. 차례를 바꾸거나 countsToward 를 빼면 쌓기 막대가 전체보다 길어짐.
 */
function topOfDone(members: readonly ItasStatSource[]): number {
  return members.filter((r) => countsToward(kindOf(r)) && isDoneRow(r) && isTopGrade(r.grade)).length;
}

/** topOfDone 의 대수판 — 늘 `topUnits <= doneUnits` */
function topUnitsOfDone(members: readonly ItasStatSource[]): number {
  return members
    .filter((r) => countsToward(kindOf(r)) && isDoneRow(r) && isTopGrade(r.grade))
    .reduce((n, r) => n + unitsOf(r), 0);
}

/**
 * 접수자별 — 넘긴 줄을 사람 이름으로 묶기만 함(countOnly 포함 — 접수 세기라서, U10).
 * ★ 사람별을 세는 곳은 **이 함수 하나** — 사본을 만들지 말 것. 업체명은 안 담음(D10 — 숫자뿐).
 */
function authorRowsOf(members: readonly ItasStatSource[]): PersonRow[] {
  const authors = new Map<string, ItasStatSource[]>();
  for (const r of members) {
    const name = personOf(r.csAuthor);
    const arr = authors.get(name);
    if (arr) arr.push(r);
    else authors.set(name, [r]);
  }
  return [...authors.entries()].map(([name, ms]) => ({ ...statOf(name, name, ms), top: topOfMembers(ms) })).sort(byDescThenName);
}

/**
 * IT 처리자별 — 사람이 [저장]한 줄만 '맡은 건', 열기만 한 줄은 openedOnly(§8-5 · U13).
 * ★ 넘기는 줄은 **처리 대상**(countsToward 로 거른 것)이어야 함.
 * 전체(byHandler)와 종류별(byHandlerKind.as·remote)이 **이 함수 하나**를 인자만 달리해 씀 — 사본 금지.
 */
function handlerRowsOf(target: readonly ItasStatSource[]): HandlerRow[] {
  const handlers = new Map<string, { saved: ItasStatSource[]; opened: number }>();
  for (const r of target) {
    if (!r.work) continue;
    const name = personOf(r.work.handler);
    const cur = handlers.get(name) ?? { saved: [], opened: 0 };
    if (r.work.humanSaved) cur.saved.push(r);
    else cur.opened += 1;
    handlers.set(name, cur);
  }
  return [...handlers.entries()]
    .map(([name, v]) => ({ ...statOf(name, name, v.saved), openedOnly: v.opened, top: topOfDone(v.saved), topUnits: topUnitsOfDone(v.saved) }))
    .sort((a, b) => (b.total !== a.total ? b.total - a.total : b.openedOnly !== a.openedOnly ? b.openedOnly - a.openedOnly : a.label.localeCompare(b.label, 'ko')));
}

function emptyRouteCounts(): Record<ItasRoute, number> {
  return { phone: 0, kakao: 0, other: 0, none: 0 };
}
function sumRouteCounts(c: Record<ItasRoute, number>): number {
  return ITAS_ROUTES.reduce((n, k) => n + c[k], 0);
}

/**
 * 접수자 × 유입(전화·카카오·그 밖·안 적음) 교차표 — 시트 ③④(R1).
 * 차례 = 맨 윗줄 '총합' → 사람(접수 많은 순 → 이름) → 10명 넘으면 끝 줄 '그 밖 n명'.
 * ★ 넘기는 줄은 **counted**(깃발 없는 줄, countOnly 포함 — 접수 세기라서 U10. byAuthor 와 같은 기준).
 * ★ 유입 네 갈래는 0 건이어도 칸이 있습니다 — 유입 글자를 못 읽고 있는지 바로 보이게(§4-5).
 */
export function authorRouteRowsOf(members: readonly ItasStatSource[]): AuthorRouteRow[] {
  const map = new Map<string, Record<ItasRoute, number>>();
  const total = emptyRouteCounts();
  for (const r of members) {
    const name = personOf(r.csAuthor);
    const cur = map.get(name) ?? emptyRouteCounts();
    const route = routeOf(r.route);
    cur[route] += 1;
    total[route] += 1;
    map.set(name, cur);
  }
  const people: AuthorRouteRow[] = [...map.entries()]
    .map(([name, counts]) => ({ key: name, label: name, counts, total: sumRouteCounts(counts), kind: 'person' as const, people: 0 }))
    .sort((a, b) => (b.total !== a.total ? b.total - a.total : a.label.localeCompare(b.label, 'ko')));
  const head: AuthorRouteRow = { key: '__total', label: '총합', counts: total, total: members.length, kind: 'total', people: 0 };
  if (people.length <= ITAS_STAT_MAX_PEOPLE) return [head, ...people];
  const shown = people.slice(0, ITAS_STAT_MAX_PEOPLE - 1);
  const rest = people.slice(ITAS_STAT_MAX_PEOPLE - 1);
  const restCounts = emptyRouteCounts();
  for (const p of rest) for (const k of ITAS_ROUTES) restCounts[k] += p.counts[k];
  return [
    head,
    ...shown,
    { key: '__rest', label: `그 밖 ${rest.length}명`, counts: restCounts, total: sumRouteCounts(restCounts), kind: 'rest', people: rest.length },
  ];
}

/** 원격 담당자 이름 — 앞뒤 공백만 뗌(personOf 와 같은 생각이되, **빈 이름은 줄을 안 만듦**) */
function remoteNameOf(r: Pick<ItasStatSource, 'remoteHandler'>): string {
  return (r.remoteHandler ?? '').trim();
}

/**
 * 원격 담당자(cs_handling.handler)별 — 시트 ①②(R1).
 * ★ IT 처리자 표(handlerRowsOf)와 **섞지 말 것** — 다른 사람입니다.
 * ★ 이름이 빈 줄은 표에 안 넣음(대부분이 빈 값일 수 있어 '(이름 없음)' 한 줄이 표를 덮지 않게) → 건수는 remoteNoHandler.
 * ★ 넘기는 줄은 **처리 대상**(countsToward 로 거른 것) — byHandler 와 같은 기준이라 완료율이 견줄 만함.
 * 숫자는 전부 기존 statOf·topOfDone·topUnitsOfDone 을 그대로 씀(V9 — 사본 금지).
 */
export function remoteHandlerRowsOf(target: readonly ItasStatSource[]): RemoteHandlerRow[] {
  const map = new Map<string, ItasStatSource[]>();
  for (const r of target) {
    const name = remoteNameOf(r);
    if (name === '') continue;
    const arr = map.get(name);
    if (arr) arr.push(r);
    else map.set(name, [r]);
  }
  return [...map.entries()]
    .map(([name, ms]) => ({
      ...statOf(name, name, ms),
      top: topOfDone(ms),
      topUnits: topUnitsOfDone(ms),
      sameAsIt: ms.filter((r) => (r.work?.handler ?? '').trim() === name).length,
    }))
    .sort(byDescThenName);
}

// ───────── FIRSTOA CS 통계 전용 창구로 센 원격 담당자별(2026-12-29) ─────────
/*
 * 여기 아래만 **창구 줄(CsCountRow)** 을 셉니다 — 위 함수들(우리 DB 줄 ItasStatSource)과 **섞지 말 것**.
 * 숫자가 서로 다른 게 정상입니다: 우리 DB 에는 "한조처리에 IT 가 적힌 원격 접수"만 들어와 있고,
 * 창구는 **원격 탭 전부**를 줍니다. 그래서 이 표만 창구 숫자로 그리고, 나머지 표·카드·그래프는 그대로 우리 DB 기준입니다.
 * 창구를 부르는 곳은 `lib/itas/countWindow.ts` 하나(이 파일은 받은 줄을 세기만 — 순수).
 */

/** 창구 `tab` 중 원격 탭 글자 — ★ 이 한 곳만(사본 금지). 창구가 한글 글자 그대로 줌 */
export const CS_TAB_REMOTE = '원격';

/** 창구 `status` 다섯 가지(FIRSTOA CS 가 매겨 줌) — 모르는 글자·빈 값은 'unknown' */
export const CS_STATUSES = ['done', 'open', 'hold', 'cancel', 'unknown'] as const;
export type CsStatus = (typeof CS_STATUSES)[number];

export function csStatusOf(raw: string | null | undefined): CsStatus {
  const s = (raw ?? '').trim().toLowerCase();
  return (CS_STATUSES as readonly string[]).includes(s) ? (s as CsStatus) : 'unknown';
}

/**
 * 창구가 주는 한 줄 중 **세기에 쓰는 여섯 칸만**(창구는 더 주지만 받지 않습니다 — countWindow.ts 가 여기 적힌 칸만 옮겨 담음).
 * ★ 안 받는 칸: `kind`·`receiver`·`route`·`result`·`vendor`(업체명)·`id` — 쓰지 않으므로 서버 메모리에도 두지 않습니다.
 *   쓸 일이 생기면 **여기와 countWindow.ts 두 곳**을 같이 고칠 것.
 */
export type CsCountRow = {
  /** 접수일(한국 'YYYY-MM-DD') */
  date: string;
  /** 탭 이름 원문 — 원격 탭만 셈(CS_TAB_REMOTE) */
  tab: string;
  /** 원격 담당자 */
  handler: string;
  /** 'done' | 'open' | 'hold' | 'cancel' | 'unknown' */
  status: string;
  /** 추가대수 원문(빈 값 많음) */
  extraCount: string;
  /** 업체 등급 — 주요 업체(S·SS·V·VV) 세기에만 */
  grade: string;
};

/**
 * 모르는 `status` 글자가 이 비율을 넘으면 화면이 한 줄로 알림(C — "그럴듯한 틀린 숫자"를 조용히 보여 주지 않게).
 * 창구가 보내는 `unknown` **원문은 정상값**이라 여기 안 셉니다 — 목록(CS_STATUSES) **밖** 글자만 셈.
 */
export const CS_UNREAD_STATUS_WARN_RATIO = 0.3;

/** 창구로 센 원격 담당자별 표 한 장 */
export type CsRemoteBlock = {
  from: string;
  to: string;
  /** FIRSTOA CS 가 시트를 마지막으로 맞춘 때(한국 '12-29 16:16') — '' 이면 못 읽음 */
  syncedText: string;
  /** 창구 extraCountFrom 그대로 — 'sheet' 가 아니면 추가대수를 다 못 붙인 기간 */
  extraFrom: string;
  /** 사람 줄(많으면 끝 줄이 '그 밖 n명') */
  rows: CsRemoteHandlerRow[];
  /** 담당자 이름이 안 적힌 줄 — 표에 없음 */
  noHandler: number;
  /** 그 기간 원격 탭 줄 수(= 사람 줄 합 + noHandler) */
  total: number;
  /** `status` 글자를 **목록에서 못 찾은** 줄 수(창구가 보낸 'unknown' 원문은 여기 안 셈) */
  unreadStatus: number;
  /** 그 비율이 CS_UNREAD_STATUS_WARN_RATIO 를 넘었나 — 화면이 한 줄로 알림 */
  statusWarn: boolean;
};

/** 화면이 받는 모양 — 덩이 셋(오늘·이번 주·이번 달) */
export type CsRemoteView = {
  /** 창구가 준 줄 수(거르기 전) */
  count: number;
  /** 창구는 줄을 줬는데 **'원격' 탭 줄이 하나도 없음** — 탭 글자가 바뀌었을 수 있음(D) */
  tabMissing: boolean;
  blocks: { today: CsRemoteBlock; thisWeek: CsRemoteBlock; thisMonth: CsRemoteBlock };
};
/** 화면이 받는 모양 — '기간을 직접 골라 보기' 한 장 */
export type CsRemoteOneView = { count: number; tabMissing: boolean; block: CsRemoteBlock };

/**
 * ★ "못 읽음"이 "없음"으로 보이는 마지막 구멍 막기(D) —
 * 창구가 줄을 줬는데(count > 0) 우리가 센 덩이가 **전부 0** 이면 탭 글자(CS_TAB_REMOTE)가 바뀐 것일 수 있음.
 */
export function csTabLooksMissing(count: number, blocks: readonly CsRemoteBlock[]): boolean {
  return count > 0 && blocks.length > 0 && blocks.every((b) => b.total === 0);
}

/**
 * 사람 한 명(또는 '그 밖') 줄.
 *  - 맡음(total) = 그 이름이 적힌 줄 전부 = 끝남 + 남음 + 취소 + 모름
 *  - 끝남(done) = status 'done' · 남음(open) = 'open' + 'hold'
 *  - 대수(doneUnits) = 끝낸 건마다 `1 + 추가대수`(기존 extraOf 그대로 — 사본 금지)
 *  - 완료율 = 끝남 ÷ (맡음 − 취소). **취소는 분모에서 빼고, 모름은 분모에 넣되 끝남으로 안 셈**
 */
function csStatOf(key: string, label: string, members: readonly CsCountRow[]): CsRemoteHandlerRow {
  let done = 0;
  let doneUnits = 0;
  let open = 0;
  let cancel = 0;
  let unknown = 0;
  let top = 0;
  let topUnits = 0;
  for (const r of members) {
    const st = csStatusOf(r.status);
    if (st === 'done') {
      const units = 1 + extraOf(r.extraCount);
      done += 1;
      doneUnits += units;
      if (isTopGrade(r.grade)) {
        top += 1;
        topUnits += units;
      }
    } else if (st === 'cancel') cancel += 1;
    else if (st === 'unknown') unknown += 1;
    else open += 1; // open · hold
  }
  const denom = members.length - cancel;
  return {
    key,
    label,
    total: members.length,
    done,
    doneUnits,
    open,
    cancel,
    unknown,
    top,
    topUnits,
    people: 0,
    rate: denom === 0 ? null : Math.round((done / denom) * 100),
  };
}

/** 10명 넘으면 끝 줄 하나로 — 칸마다 **더하기만** 하고 완료율만 같은 규칙으로 다시 냄(authorRouteRowsOf 와 같은 방식) */
function csRestRow(rest: readonly CsRemoteHandlerRow[]): CsRemoteHandlerRow {
  const sum = (pick: (r: CsRemoteHandlerRow) => number) => rest.reduce((n, r) => n + pick(r), 0);
  const total = sum((r) => r.total);
  const cancel = sum((r) => r.cancel);
  const done = sum((r) => r.done);
  const denom = total - cancel;
  return {
    key: '__rest',
    label: `그 밖 ${rest.length}명`,
    total,
    done,
    doneUnits: sum((r) => r.doneUnits),
    open: sum((r) => r.open),
    cancel,
    unknown: sum((r) => r.unknown),
    top: sum((r) => r.top),
    topUnits: sum((r) => r.topUnits),
    people: rest.length,
    rate: denom === 0 ? null : Math.round((done / denom) * 100),
  };
}

/**
 * 창구 줄 → 원격 담당자별 표 한 장(순수).
 *  - **`tab` 이 '원격' 인 줄만**(창구에 `tabs=remote` 를 보내지만, 창구가 그 값을 무시해도 여기서 다시 거름)
 *  - 기간은 `date` 글자 비교('YYYY-MM-DD')
 *  - 담당자 이름이 **빈 줄은 표에 안 넣고** `noHandler` 로만 셈(우리 DB 판 remoteHandlerRowsOf 와 같은 생각)
 *  - 이름 정리는 기존 `personOf`(앞뒤 공백만 — 비슷한 이름을 합치지 않음), 차례는 기존 `byDescThenName`
 */
export function csRemoteBlockOf(
  rows: readonly CsCountRow[],
  range: { from: string; to: string },
  meta: { syncedText: string; extraFrom: string },
): CsRemoteBlock {
  const { from, to } = range;
  const map = new Map<string, CsCountRow[]>();
  let noHandler = 0;
  let total = 0;
  let unreadStatus = 0;
  for (const r of rows) {
    if ((r.tab ?? '').trim() !== CS_TAB_REMOTE) continue;
    if (!inRange((r.date ?? '').trim(), from, to)) continue;
    total += 1;
    // 목록 밖 글자만 셈 — 창구가 보낸 'unknown' 원문은 정상값이라 안 셈(C)
    if (!(CS_STATUSES as readonly string[]).includes((r.status ?? '').trim().toLowerCase())) unreadStatus += 1;
    const trimmed = (r.handler ?? '').trim();
    if (trimmed === '') {
      noHandler += 1;
      continue;
    }
    const name = personOf(trimmed);
    const arr = map.get(name);
    if (arr) arr.push(r);
    else map.set(name, [r]);
  }
  const people = [...map.entries()].map(([name, ms]) => csStatOf(name, name, ms)).sort(byDescThenName);
  const shown =
    people.length <= ITAS_STAT_MAX_PEOPLE
      ? people
      : [...people.slice(0, ITAS_STAT_MAX_PEOPLE - 1), csRestRow(people.slice(ITAS_STAT_MAX_PEOPLE - 1))];
  return {
    from,
    to,
    syncedText: meta.syncedText,
    extraFrom: meta.extraFrom,
    rows: shown,
    noHandler,
    total,
    unreadStatus,
    statusWarn: unreadStatus > 0 && unreadStatus >= total * CS_UNREAD_STATUS_WARN_RATIO,
  };
}

function personDurationsOf(groups: Map<string, ItasStatSource[]>): PersonDuration[] {
  return [...groups.entries()]
    .map(([name, ms]) => ({ key: name, label: name, duration: durationStatOf(ms, rowDurationOf) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ko'));
}

/**
 * IT 처리자별 소요시간 — ★ byHandler 와 **같은 열쇠·같은 줄 묶기**.
 * 열어만 본 줄도 **이름 칸은 만들고**(byHandler 가 그 사람 줄을 만들므로 — 열쇠가 모자라면 안 됨) 시간은 [저장]한 줄만 셈
 * → `duration.total === byHandler 그 줄의 total`.
 */
function handlerDurationsOf(target: readonly ItasStatSource[]): PersonDuration[] {
  const map = new Map<string, ItasStatSource[]>();
  for (const r of target) {
    if (!r.work) continue;
    const name = personOf(r.work.handler);
    const arr = map.get(name) ?? [];
    if (r.work.humanSaved) arr.push(r);
    map.set(name, arr);
  }
  return personDurationsOf(map);
}

/** 원격 담당자별 소요시간 — ★ byRemoteHandler 와 같은 열쇠·같은 줄 묶기 */
function remoteHandlerDurationsOf(target: readonly ItasStatSource[]): PersonDuration[] {
  const map = new Map<string, ItasStatSource[]>();
  for (const r of target) {
    const name = remoteNameOf(r);
    if (name === '') continue;
    const arr = map.get(name);
    if (arr) arr.push(r);
    else map.set(name, [r]);
  }
  return personDurationsOf(map);
}

/**
 * "처리한 날" **어림**(R5) — 사람이 처리 줄을 마지막으로 저장한 한국 날짜. '' = 모름(처리 줄 없음·사람이 저장한 적 없음·시각 못 읽음).
 * ★ 완료 시각이 아닙니다 — 그 건을 나중에 또 고치면 날짜가 뒤로 밀립니다.
 */
export function doneDayApproxOf(row: Pick<ItasStatSource, 'work'>): string {
  const w = row.work;
  if (!w || !w.humanSaved) return '';
  return kstPartsOf(w.updatedAt)?.ymd ?? '';
}

/**
 * (어림) 그 기간에 처리한 건 — 접수일이 아니라 doneDayApproxOf 기준(R5).
 * ★ rows 는 **읽어 온 기간 전부**(최근 12개월)를 넘길 것 — 며칠 전 접수를 오늘 끝낸 건을 세려는 것이라
 *   접수일로 먼저 거르면 뜻이 없어집니다. 그래도 **12개월보다 옛 접수**를 오늘 끝낸 건은 읽지 않아 안 들어옵니다.
 */
export function doneApproxOf(rows: readonly ItasStatSource[], from: string, to: string): DoneApproxStat {
  let done = 0;
  let doneUnits = 0;
  let fromOtherDays = 0;
  let noSavedTime = 0;
  for (const r of rows) {
    if (flagOf(r) !== '') continue;
    if (!countsToward(kindOf(r))) continue;
    if (!isDoneRow(r)) continue;
    const day = doneDayApproxOf(r);
    if (day === '') {
      if (inRange(r.receiptDate, from, to)) noSavedTime += 1;
      continue;
    }
    if (day < from || day > to) continue;
    done += 1;
    doneUnits += unitsOf(r);
    if (!inRange(r.receiptDate, from, to)) fromOtherDays += 1;
  }
  return { done, doneUnits, fromOtherDays, noSavedTime };
}

/** 덩이 하나 — 오늘·이번 주·이번 달이 **같은 함수**(§5-1) */
export function buildStatBlock(rows: readonly ItasStatSource[], range: StatRange): StatBlock {
  const counted = countedIn(rows, range.from, range.to);
  const target = counted.filter((r) => countsToward(kindOf(r)));

  const byKind = ITAS_KINDS.map((k) =>
    statOf(
      k,
      kindLabel(k),
      counted.filter((r) => kindOf(r) === k),
    ),
  );
  // '그 밖'·'안 적음' 은 0건이어도 줄을 보여 줌(§8-3)
  const byRoute = ITAS_ROUTES.map((r) =>
    statOf(
      r,
      routeLabel(r),
      counted.filter((x) => routeOf(x.route) === r),
    ),
  );

  const allStat = statOf('all', '처리 대상', target);
  const byAuthor = authorRowsOf(counted);
  // IT 처리자 — 사람이 [저장]한 줄만 '맡은 건', 열기만 한 줄은 openedOnly(§8-5 · U13)
  const byHandler = handlerRowsOf(target);
  const openedOnly = byHandler.reduce((n, h) => n + h.openedOnly, 0);
  // 처리 건수 막대를 AS·원격 두 개로 — 같은 함수에 그 종류 줄만 넘김(누적 시트만·모름은 어느 쪽에도 안 듦)
  const byHandlerKind = {
    as: handlerRowsOf(target.filter((r) => kindOf(r) === 'as')),
    remote: handlerRowsOf(target.filter((r) => kindOf(r) === 'remote')),
  };

  const tops = counted.filter((r) => isTopGrade(r.grade));
  const topStat = statOf('top', '주요 업체', tops);
  const vendorMap = new Map<string, { grade: string; members: ItasStatSource[] }>();
  for (const r of tops) {
    const name = (r.vendor ?? '').trim() || '(업체명 없음)';
    const cur = vendorMap.get(name) ?? { grade: gradeKey(r.grade), members: [] };
    cur.members.push(r);
    vendorMap.set(name, cur);
  }
  const vendorRows = [...vendorMap.entries()]
    .map(([vendor, v]) => {
      const s = statOf(vendor, vendor, v.members);
      return { vendor, grade: v.grade, total: s.total, done: s.done };
    })
    .sort((a, b) => (b.total !== a.total ? b.total - a.total : b.done !== a.done ? b.done - a.done : a.vendor.localeCompare(b.vendor, 'ko')));

  return {
    label: range.label,
    from: range.from,
    to: range.to,
    all: allStat,
    received: counted.length,
    extraUnits: allStat.doneUnits - allStat.done,
    byKind,
    byRoute,
    byAuthor,
    byHandler,
    byHandlerKind,
    noWork: target.filter((r) => r.work === null).length,
    openedOnly,
    top: {
      total: topStat.total,
      done: topStat.done,
      vendors: vendorRows.slice(0, TOP_VENDOR_MAX),
      more: Math.max(0, vendorRows.length - TOP_VENDOR_MAX),
    },
    // ── 2026-12-29 더함 — 위 칸을 하나도 안 건드림 ──
    head: periodHeadOf(range.from, range.to),
    byAuthorRoute: {
      all: authorRouteRowsOf(counted),
      as: authorRouteRowsOf(counted.filter((r) => kindOf(r) === 'as')),
      remote: authorRouteRowsOf(counted.filter((r) => kindOf(r) === 'remote')),
    },
    byRemoteHandler: remoteHandlerRowsOf(target),
    remoteNoHandler: target.filter((r) => remoteNameOf(r) === '').length,
    // 0건이어도 줄을 보여 줌(byRoute 와 같은 규칙) — '시각 모름(00:00)' 이 몇 건인지 늘 보이게(V3)
    byHalfDay: ITAS_HALF_DAYS.map((h) =>
      statOf(
        h,
        halfDayLabel(h),
        counted.filter((r) => halfDayOf(r.receivedAt) === h),
      ),
    ),
    duration: durationStatsOf(target),
    byHandlerDuration: handlerDurationsOf(target),
    byRemoteHandlerDuration: remoteHandlerDurationsOf(target),
    // ★ 기간으로 먼저 거르지 않은 rows 전부를 넘김 — 며칠 전 접수를 이 기간에 끝낸 건을 세려는 것(R5)
    doneApprox: doneApproxOf(rows, range.from, range.to),
  };
}

function flowLabel(key: string, unit: FlowUnit): string {
  if (unit === 'month') return key;
  if (unit === 'week') return `${key.slice(5)} 주`;
  return key.slice(5);
}

/** 흐름 표 — 일별(이번 달) · 달마다(최근 12개월) · 접은 '기간을 직접 골라 보기'(§5-3)가 같은 함수. 0건 날도 줄을 만듦 */
export function buildFlowRows(rows: readonly ItasStatSource[], from: string, to: string, unit: FlowUnit): FlowRow[] {
  if (!isYmd(from) || !isYmd(to) || from > to) return [];
  const counted = countedIn(rows, from, to);
  const groups = new Map<string, ItasStatSource[]>();
  for (const r of counted) {
    const k = bucketOf(r.receiptDate, unit);
    const arr = groups.get(k);
    if (arr) arr.push(r);
    else groups.set(k, [r]);
  }
  const keys: string[] = [];
  if (unit === 'month') {
    for (let cur = monthStartOf(from); cur <= to; cur = monthStartOf(cur, 1)) keys.push(cur.slice(0, 7));
  } else if (unit === 'week') {
    for (let cur = weekMondayOf(from); cur <= to; cur = addDays(cur, 7)) keys.push(cur);
  } else {
    for (let cur = from; cur <= to; cur = addDays(cur, 1)) keys.push(cur);
  }
  return keys.map((key) => {
    const members = groups.get(key) ?? [];
    const s = statOf(key, key, members);
    return {
      key,
      label: flowLabel(key, unit),
      total: s.total,
      as: members.filter((r) => kindOf(r) === 'as').length,
      remote: members.filter((r) => kindOf(r) === 'remote').length,
      done: s.done,
      rate: s.rate,
    };
  });
}

function valueCounts(rows: readonly ItasStatSource[], pick: (r: ItasStatSource) => string, mark?: (v: string) => boolean): ValueCount[] {
  const map = new Map<string, number>();
  for (const r of rows) {
    const v = (pick(r) ?? '').trim();
    map.set(v, (map.get(v) ?? 0) + 1);
  }
  return [...map.entries()]
    .map(([value, count]) => ({ value, label: value === '' ? '(빈 값)' : value, count, top: mark ? mark(value) : false }))
    .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.label.localeCompare(b.label, 'ko')));
}

/**
 * 덩이 셋 + 흐름 + 글자별 표 + 뺀 것. rows 는 서버가 읽은 **최근 12개월** 전부(덩이는 이 안에서 걸러 셈 — 서버를 세 번 안 부름).
 * 글자별 표·어림 수는 통계에 **드는 줄만**(깃발 없는 줄) — 합계가 접수 수와 맞게.
 */
export function buildItasStats(rows: readonly ItasStatSource[], opts: { today: string; truncated?: boolean }): ItasStatsView {
  const today = isYmd(opts.today) ? opts.today : new Date().toISOString().slice(0, 10);
  const full = statsReadRange(today);
  const counted = rows.filter((r) => flagOf(r) === '');

  const excluded = { csDeleted: 0, csNotIt: 0, sheetGone: 0, withWork: 0 };
  for (const r of rows) {
    const f = flagOf(r);
    if (f === '') continue;
    if (f === 'cs_deleted') excluded.csDeleted += 1;
    else if (f === 'cs_not_it') excluded.csNotIt += 1;
    else excluded.sheetGone += 1;
    if (r.work) excluded.withWork += 1;
  }

  return {
    today,
    rowCount: rows.length,
    truncated: opts.truncated === true,
    from: full.from,
    to: full.to,
    blocks: {
      today: buildStatBlock(rows, todayRange(today)),
      thisWeek: buildStatBlock(rows, thisWeekRange(today)),
      thisMonth: buildStatBlock(rows, thisMonthRange(today)),
    },
    prev: {
      lastWeek: statOf('lastWeek', '지난주', countedIn(rows, lastWeekRange(today).from, lastWeekRange(today).to)),
      lastMonth: statOf('lastMonth', '지난달', countedIn(rows, lastMonthRange(today).from, lastMonthRange(today).to)),
    },
    daily: buildFlowRows(rows, thisMonthRange(today).from, today, 'day'),
    monthly: buildFlowRows(rows, full.from, full.to, 'month'),
    values: {
      csType: valueCounts(counted, (r) => r.csType),
      hanjo: valueCounts(counted, (r) => r.hanjo),
      route: valueCounts(counted, (r) => r.route),
      grade: valueCounts(
        counted,
        (r) => r.grade,
        (v) => isTopGrade(v),
      ),
      extra: valueCounts(counted, (r) => r.extraCount),
    },
    // 처리 대상(countOnly 뺀 것) 기준 — 덩이 안 duration 과 같은 기준
    duration: durationStatsOf(counted.filter((r) => countsToward(kindOf(r)))),
    guessed: counted.filter((r) => kindGuessed(r)).length,
    excluded,
  };
}
