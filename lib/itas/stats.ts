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
 * ★ 안 하는 것: DB·시트·창구 읽기, 저장, 완료한 날짜로 세기(그 칸이 없음 — D7: 접수한 달 기준 완료율).
 */
import { isOpenForIt } from './rules';
import type { ItasStatus } from './types';

// ───────── 들어오는 줄(서버가 만들어 넘김 — statsQuery.ts) ─────────

/** 처리 줄 요약 — humanSaved = 사람이 한 번이라도 [저장](updated_by 가 비지 않음). 이름 원문은 handler 만 */
export type ItasStatWork = { status: ItasStatus; handler: string; humanSaved: boolean };

/** 통계 한 줄 — 주소·연락처·증상·메모·처리내용 칸이 **없음**(타입으로 막음). vendor 는 주요 업체 줄에만 담김(D10) */
export type ItasStatSource = {
  id: string;
  /** 접수일(한국 'YYYY-MM-DD') */
  receiptDate: string;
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
    guessed: counted.filter((r) => kindGuessed(r)).length,
    excluded,
  };
}
