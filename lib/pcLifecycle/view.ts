/**
 * PC 세대·교체 검토 — 화면 계산(순수, 브라우저에서 돎). 기준·칩을 바꿔도 서버를 다시 부르지 않음.
 * 실행 import = gens·config(둘 다 import 없음). 설계 §4-6(교체 검토) · §6(화면 흐름).
 */
import { REPLACE_GEN_AT_OR_BELOW, REPLACE_GEN_CHOICES, REPLACE_YEARS, REPLACE_YEAR_CHOICES } from './config';
import { compareGenKeys, genInfo, type GenFamily } from './gens';
import type { AgeBucket, CheckCode, PcCategory, PcRow, StatusGroup } from './types';

export type CategoryFilter = 'all' | PcCategory;
export type StatusFilter = 'all' | Exclude<StatusGroup, 'gone'>;

export const STATUS_GROUP_LABEL: Record<StatusGroup, string> = {
  rented: '임대중',
  stock: '재고',
  repair: '수리중',
  other: '기타',
  gone: '판매·폐기',
};

/** 표 ① 칸 순서(판매·폐기는 칩을 켰을 때만) */
export const STATUS_COLUMNS: readonly StatusGroup[] = ['rented', 'stock', 'repair', 'other', 'gone'];

export const AGE_BUCKETS: readonly { key: AgeBucket; label: string }[] = [
  { key: 'lt1', label: '1년 미만' },
  { key: 'y1', label: '1~2년' },
  { key: 'y2', label: '2~3년' },
  { key: 'y3', label: '3~4년' },
  { key: 'y4', label: '4~5년' },
  { key: 'y5', label: '5년 이상' },
  { key: 'none', label: '날짜 없음' },
];

export function ageBucketLabel(b: AgeBucket): string {
  return AGE_BUCKETS.find((x) => x.key === b)?.label ?? '';
}

/** 개월 → "2년 6개월" / "8개월" */
export function ageText(months: number | null): string {
  if (months === null || months < 0) return '';
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y === 0) return `${m}개월`;
  return m === 0 ? `${y}년` : `${y}년 ${m}개월`;
}

export function startSourceText(s: PcRow['startSource']): string {
  return s === 'purchase' ? '구매일' : s === 'delivery' ? '처음 나간 날' : '';
}

/** 칩으로 거르기 — 판매·폐기는 상태 '전체'이고 includeGone 일 때만 */
export function filterRows(rows: readonly PcRow[], f: { category: CategoryFilter; status: StatusFilter; includeGone: boolean }): PcRow[] {
  return rows.filter(
    (r) =>
      (f.category === 'all' || r.category === f.category) &&
      (f.status === 'all' ? r.statusGroup !== 'gone' || f.includeGone : r.statusGroup === f.status),
  );
}

/** 판매·폐기 대수(품목 칩만 적용 — "따로 한 줄"용) */
export function goneCount(rows: readonly PcRow[], category: CategoryFilter): number {
  return rows.filter((r) => r.statusGroup === 'gone' && (category === 'all' || r.category === category)).length;
}

/** 목록 정렬 — 세대(새 → 옛, 모름 맨 뒤) → 자산번호 */
export function sortRows(rows: readonly PcRow[]): PcRow[] {
  return [...rows].sort((a, b) => compareGenKeys(a.genKey, b.genKey) || a.assetId.localeCompare(b.assetId, 'ko'));
}

// ───────── 숫자 카드 ─────────

export type Kpis = {
  total: number;
  laptop: number;
  desktop: number;
  rented: number;
  stock: number;
  recovered: number;
  /** 날짜 없음만 빼고 하나라도 걸린 기기 */
  checkDevices: number;
  checkGen: number;
  checkRental: number;
  checkDate: number;
  checkAsset: number;
  /** 날짜 없음(따로) */
  dateNone: number;
};

const GEN_CODES: readonly CheckCode[] = ['gen_blank', 'gen_unknown', 'gen_mismatch', 'gen_oh_only'];
const RENTAL_CODES: readonly CheckCode[] = ['not_in_rental', 'status_mismatch'];
const DATE_BAD_CODES: readonly CheckCode[] = ['date_conflict', 'date_multi', 'date_future'];
const ASSET_CODES: readonly CheckCode[] = ['asset_multi', 'asset_dup'];

const has = (r: PcRow, codes: readonly CheckCode[]) => r.checks.some((c) => codes.includes(c.code));

export function kpisOf(rows: readonly PcRow[]): Kpis {
  const k: Kpis = { total: 0, laptop: 0, desktop: 0, rented: 0, stock: 0, recovered: 0, checkDevices: 0, checkGen: 0, checkRental: 0, checkDate: 0, checkAsset: 0, dateNone: 0 };
  for (const r of rows) {
    k.total++;
    if (r.category === '노트북') k.laptop++;
    else k.desktop++;
    if (r.statusGroup === 'rented') k.rented++;
    if (r.statusGroup === 'stock') {
      k.stock++;
      if (r.recovered) k.recovered++;
    }
    if (r.checks.some((c) => c.code !== 'date_none')) k.checkDevices++;
    if (has(r, GEN_CODES)) k.checkGen++;
    if (has(r, RENTAL_CODES)) k.checkRental++;
    if (has(r, DATE_BAD_CODES)) k.checkDate++;
    if (has(r, ASSET_CODES)) k.checkAsset++;
    if (has(r, ['date_none'])) k.dateNone++;
  }
  return k;
}

// ───────── 표 ① 세대 × 상태 · 표 ② 세대 × 사용 기간 ─────────

export type GenLine = {
  genKey: string | null;
  label: string;
  family: GenFamily | null;
  status: Record<StatusGroup, number>;
  recovered: number;
  age: Record<AgeBucket, number>;
  fromPurchase: number;
  fromDelivery: number;
  total: number;
};

const zeroStatus = (): Record<StatusGroup, number> => ({ rented: 0, stock: 0, repair: 0, other: 0, gone: 0 });
const zeroAge = (): Record<AgeBucket, number> => ({ lt1: 0, y1: 0, y2: 0, y3: 0, y4: 0, y5: 0, none: 0 });

/** 세대마다 한 줄(새 → 옛, '정보 확인 필요'는 맨 뒤) */
export function genLines(rows: readonly PcRow[]): GenLine[] {
  const map = new Map<string, GenLine>();
  for (const r of rows) {
    const id = r.genKey ?? '';
    let g = map.get(id);
    if (!g) {
      const info = genInfo(r.genKey);
      g = {
        genKey: r.genKey,
        label: info?.label ?? '정보 확인 필요',
        family: info?.family ?? null,
        status: zeroStatus(),
        recovered: 0,
        age: zeroAge(),
        fromPurchase: 0,
        fromDelivery: 0,
        total: 0,
      };
      map.set(id, g);
    }
    g.total++;
    g.status[r.statusGroup]++;
    if (r.recovered) g.recovered++;
    g.age[r.ageBucket]++;
    if (r.startSource === 'purchase') g.fromPurchase++;
    if (r.startSource === 'delivery') g.fromDelivery++;
  }
  return [...map.values()].sort((a, b) => compareGenKeys(a.genKey, b.genKey));
}

/** 합계 줄 */
export function sumLines(lines: readonly GenLine[]): GenLine {
  const t: GenLine = { genKey: null, label: '합계', family: null, status: zeroStatus(), recovered: 0, age: zeroAge(), fromPurchase: 0, fromDelivery: 0, total: 0 };
  for (const g of lines) {
    for (const k of STATUS_COLUMNS) t.status[k] += g.status[k];
    for (const b of AGE_BUCKETS) t.age[b.key] += g.age[b.key];
    t.recovered += g.recovered;
    t.fromPurchase += g.fromPurchase;
    t.fromDelivery += g.fromDelivery;
    t.total += g.total;
  }
  return t;
}

// ───────── 교체 검토 ─────────

export type ReplaceCriteria = { years: number | null; gen: number | null };

export const DEFAULT_CRITERIA: ReplaceCriteria = { years: REPLACE_YEARS, gen: REPLACE_GEN_AT_OR_BELOW };

/** 주소 값 → 기준(없음 = 코드 기본값, 'none' = 미확정, 목록 밖 숫자는 무시) */
export function criteriaFromParams(years: string | null | undefined, gen: string | null | undefined): ReplaceCriteria {
  const pick = (v: string | null | undefined, choices: readonly number[], fallback: number | null): number | null => {
    if (v === null || v === undefined || v === '') return fallback;
    if (v === 'none') return null;
    const n = Number(v);
    return choices.includes(n) ? n : fallback;
  };
  return { years: pick(years, REPLACE_YEAR_CHOICES, DEFAULT_CRITERIA.years), gen: pick(gen, REPLACE_GEN_CHOICES, DEFAULT_CRITERIA.gen) };
}

export function criteriaDecided(c: ReplaceCriteria): boolean {
  return c.years !== null || c.gen !== null;
}

/** 교체 검토 대상 — 세대 확실 + (사용 기간 ≥ 기준 연수 또는 인텔 i 세대 ≤ 기준 세대). 판매·폐기·세대 모름은 빠짐 */
export function isReplaceCandidate(r: PcRow, c: ReplaceCriteria): boolean {
  return replaceWhy(r, c) !== '';
}

/** 대상이면 왜인지 한 줄('' = 대상 아님) */
export function replaceWhy(r: PcRow, c: ReplaceCriteria): string {
  if (!criteriaDecided(c) || r.statusGroup === 'gone' || r.genKey === null) return '';
  const parts: string[] = [];
  if (c.years !== null && r.ageMonths !== null && r.ageMonths >= c.years * 12) parts.push(`${c.years}년 이상 사용`);
  const info = genInfo(r.genKey);
  if (c.gen !== null && info?.kind === 'intel' && info.n <= c.gen) parts.push(`인텔 ${c.gen}세대 이하`);
  return parts.join(' · ');
}

/** 대상이 아닌데 정보가 모자라 판단을 못 한 기기 수(세대 모름 · 연수 기준인데 날짜 없음) */
export function undecidedCounts(rows: readonly PcRow[], c: ReplaceCriteria): { noGen: number; noDate: number } {
  let noGen = 0;
  let noDate = 0;
  if (!criteriaDecided(c)) return { noGen, noDate };
  for (const r of rows) {
    if (r.statusGroup === 'gone' || isReplaceCandidate(r, c)) continue;
    if (r.genKey === null) noGen++;
    else if (c.years !== null && r.ageMonths === null) noDate++;
  }
  return { noGen, noDate };
}

// ───────── 정보 확인 필요 묶음 ─────────

export type CheckGroupKey = 'gen' | 'gen_mismatch' | 'date_bad' | 'not_in_rental' | 'status' | 'asset' | 'date_none';

export const CHECK_GROUPS: readonly { key: CheckGroupKey; label: string; codes: readonly CheckCode[] }[] = [
  { key: 'gen', label: '세대 못 읽음', codes: ['gen_blank', 'gen_unknown', 'gen_oh_only'] },
  { key: 'gen_mismatch', label: '사양 ≠ 오버홀 CPU', codes: ['gen_mismatch'] },
  { key: 'date_bad', label: '날짜 안 맞음', codes: DATE_BAD_CODES },
  { key: 'not_in_rental', label: '임대리스트에 없음', codes: ['not_in_rental'] },
  { key: 'status', label: '상태 안 맞음', codes: ['status_mismatch'] },
  { key: 'asset', label: '자산번호 확인', codes: ASSET_CODES },
  { key: 'date_none', label: '날짜 없음', codes: ['date_none'] },
];

export function rowsOfCheckGroup(rows: readonly PcRow[], key: CheckGroupKey): PcRow[] {
  const g = CHECK_GROUPS.find((x) => x.key === key);
  return g ? rows.filter((r) => has(r, g.codes)) : [];
}

/** 그 묶음의 이유 글(한 기기에 여럿이면 ' · ') */
export function checkTextOf(r: PcRow, key: CheckGroupKey | null): string {
  const g = key ? CHECK_GROUPS.find((x) => x.key === key) : null;
  return r.checks
    .filter((c) => !g || g.codes.includes(c.code))
    .map((c) => c.text)
    .join(' · ');
}
