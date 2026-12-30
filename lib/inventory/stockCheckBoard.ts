/**
 * 재고 현황판 — 실재고 조사 기준 · 구분코드 타일 판(2026-12-30). 순수(DB·시트·시계 모름 — 오늘 날짜는 부르는 쪽이 넘김).
 * 설계 docs/tasks/2026-12-30-inventory-status-stocktake.md §0(사용자 답: Q1 30일 · Q2 상품화완료+준비중+창고 수리중,
 * 업체 수리는 따로 · Q3 가장 최근 조사에서 못 찾은 기기는 실재고에서 뺌) → §4-2.
 *
 * ★ 기기 한 대의 판정은 `stockCheckStateOf` 한 곳(그 안의 조사 판정 3~7단계 = `checkOfVerdict` — 위치별 비교 표도 같은 함수).
 *   재고 셋은 접힌 상세 표 '가용재고'와 **같은 식**(AVAILABLE_BREAKDOWN_STATUSES + assetHasStatus, 판매·자산번호 빈 줄 뺌)
 *   이라 품목마다 `확인 + 미확인 + 업체 수리 = 가용재고` 가 늘 같아야 합니다.
 * 쓰는 기존 함수는 전부 import(사본 금지): outboundClear.showStocktakeCheck · filters.assetHasStatus ·
 * zoneStatus.AVAILABLE_BREAKDOWN_STATUSES · assetWhat.bucketOf/whatOf · gubunRule.isGubunCode · stocktake.shelfKeyOf ·
 * overhaulSpec/judge 한국 날짜 · assetIdRules.assetIdKey.
 * (zoneStatus 는 이 파일을 import 하지 않음 — 위치 표는 판정 함수를 인자로 받음. 고리가 생기지 않게.)
 */
import { assetHasStatus } from '@/lib/filters';
import { addDays, kstDateOf, shortDate } from '@/lib/overhaulSpec/judge';
import { shelfKeyOf, type StocktakeVerdict } from '@/lib/stocktake';
import { CATEGORIES, type Asset } from '@/lib/types';
import { AVAILABLE_BREAKDOWN_STATUSES, type SafetyStock } from '@/lib/zoneStatus';
import { assetIdKey } from './assetIdRules';
import { bucketOf, whatOf } from './assetWhat';
import { isGubunCode } from './gubunRule';
import { showStocktakeCheck } from './outboundClear';

/** D2 — 며칠 안의 '봄'을 확인으로 셀까. **숫자는 여기 한 곳**(사용자 답 Q1 2026-12-30) */
export const STOCK_CHECK_VALID_DAYS = 30;

/** 구분코드 꼴이 아닌 노트북·데스크탑 + 모니터 `(미상)` 을 묶는 타일 이름(D10) */
export const NO_CODE_TILE = '구분 없음';

/** 업체 수리로 보는 위치 앞글자 — `🔧 수리요청` 이 쓰는 `수리발주(업체)`(app/actions.ts requestRepair) */
const OFFSITE_LOCATION_HEAD = '수리발주';

/** 상세 표 '가용재고'와 같은 줄 거르기 — buildCategoryBreakdown 이 판매를 아예 집계에서 뺌 */
const SOLD_STATUS = '판매';

export type CheckReason = 'missed' | 'in_progress' | 'old' | 'shipped_after' | 'never';

export type StockCheckState =
  | { kind: 'out' } // 재고 셋 밖(임대중·폐기·기타·미정·판매) → 타일에 안 들어감
  | { kind: 'offsite' } // 업체 수리 — 조사 불가
  | { kind: 'checked'; at: string; shelf: string; by: string; elsewhere: boolean }
  | { kind: 'unchecked'; reason: CheckReason; text: string };

/** 미확인 목록 차례(§3 목록 창) — 못 찾음 → 조사 중 → 오래됨 → 조사 뒤 나갔다 들어옴 → 조사 안 함 */
export const UNCHECKED_REASON_ORDER: readonly CheckReason[] = ['missed', 'in_progress', 'old', 'shipped_after', 'never'];

/** 짧은 날짜 + 선반('12-30 B2') — 날짜를 못 읽으면 선반만 */
function whenWhere(at: string, shelf: string, todayKst: string): string {
  const d = shortDate(kstDateOf(at), todayKst);
  return [d, shelf].filter(Boolean).join(' ');
}

/** 그 '봄'이 기준(STOCK_CHECK_VALID_DAYS)보다 오래됐나 — 한국 날짜로. 날짜를 못 읽으면 오래된 것으로 봄 */
export function isStaleCheck(at: string | null | undefined, todayKst: string): boolean {
  return kstDateOf(at) < addDays(todayKst, -STOCK_CHECK_VALID_DAYS);
}

/**
 * 판정 3~7단계만(재고 셋·업체 수리는 안 봄) — 위치 표(zoneStatus.buildLocationCheckTables 에 넘기는 판정)와
 * stockCheckStateOf 가 같이 부름. 판정 글자는 이 함수에만.
 */
export function checkOfVerdict(
  asset: Asset,
  verdict: StocktakeVerdict | undefined,
  todayKst: string,
): Extract<StockCheckState, { kind: 'checked' | 'unchecked' }> {
  // 3. 조사 기록 없음
  if (!verdict) return { kind: 'unchecked', reason: 'never', text: '조사 안 함' };
  // 4. 마지막 사건이 '못 봄'
  if (verdict.kind === 'missed') {
    const where = whenWhere(verdict.at, verdict.shelf, todayKst);
    if (verdict.inProgress) {
      return { kind: 'unchecked', reason: 'in_progress', text: `조사 중 ${where} (아직 안 찍음)`.replace(/\s+/g, ' ') };
    }
    const before = verdict.seenBefore ? ` (${whenWhere(verdict.seenBefore.at, verdict.seenBefore.shelf, todayKst)} 에서 봄)` : '';
    return { kind: 'unchecked', reason: 'missed', text: `못 찾음 ${where}${before}`.replace(/\s+/g, ' ').trim() };
  }
  // 5. '봄'인데 오래됨
  if (isStaleCheck(verdict.at, todayKst)) {
    return { kind: 'unchecked', reason: 'old', text: `오래됨 ${whenWhere(verdict.at, verdict.shelf, todayKst)}`.trim() };
  }
  // 6. '봄'인데 조사 뒤 나갔다 들어옴 — IT 재고 리스트 ✅ 배지와 같은 함수(사본 금지)
  if (!showStocktakeCheck({ location: asset.location, history: asset.history, scannedAt: verdict.at })) {
    return {
      kind: 'unchecked',
      reason: 'shipped_after',
      text: `조사 뒤 나갔다 들어옴 (${whenWhere(verdict.at, verdict.shelf, todayKst)} 에서 봄)`,
    };
  }
  // 7. 확인
  return {
    kind: 'checked',
    at: verdict.at,
    shelf: verdict.shelf,
    by: verdict.by,
    elsewhere: verdict.shelf !== shelfKeyOf(String(asset.location ?? '')),
  };
}

/** 상태 글자만으로 재고 셋인가(수리 보냄 표시는 안 봄) */
function statusInStock(status: string): boolean {
  return AVAILABLE_BREAKDOWN_STATUSES.some((s) => assetHasStatus({ status }, s));
}

/** 기기 한 대의 판정(§4-2 차례 1~7) */
export function stockCheckStateOf(asset: Asset, verdict: StocktakeVerdict | undefined, todayKst: string): StockCheckState {
  // 1. 재고 셋 밖 — 상세 표 '가용재고'와 같은 식(자산번호 빈 줄·판매는 buildCategoryBreakdown 이 먼저 뺌)
  if (!String(asset.assetId ?? '').trim()) return { kind: 'out' };
  if (asset.status === SOLD_STATUS) return { kind: 'out' };
  if (!AVAILABLE_BREAKDOWN_STATUSES.some((s) => assetHasStatus(asset, s))) return { kind: 'out' };
  // 2. 업체 수리 — 위치가 `수리발주…` 또는 상태 자체는 셋 밖인데 수리 보냄 표시로만 들어옴(예: 임대중 기기에 🔧)
  if (String(asset.location ?? '').trim().startsWith(OFFSITE_LOCATION_HEAD)) return { kind: 'offsite' };
  if (!statusInStock(asset.status)) return { kind: 'offsite' };
  // 3~7
  return checkOfVerdict(asset, verdict, todayKst);
}

// ───────── 조사 결과를 재고 열쇠로 접기 ─────────

function ms(iso: string): number {
  const t = Date.parse(String(iso ?? ''));
  return Number.isFinite(t) ? t : Number.NEGATIVE_INFINITY;
}

/** 두 '봄' 중 늦은 것 */
function laterSeen(
  a: { at: string; shelf: string } | null,
  b: { at: string; shelf: string } | null,
): { at: string; shelf: string } | null {
  if (!a) return b;
  if (!b) return a;
  return ms(b.at) > ms(a.at) ? b : a;
}

/** 같은 열쇠로 접힌 두 조사 결과 합치기 — 늦은 사건(같은 시각이면 '봄'), 못 봄이 이기면 그 전 마지막 '봄'을 다시 고름 */
function mergeVerdicts(a: StocktakeVerdict, b: StocktakeVerdict): StocktakeVerdict {
  const ta = ms(a.at);
  const tb = ms(b.at);
  const bWins = tb > ta || (tb === ta && b.kind === 'seen' && a.kind === 'missed');
  const win = bWins ? b : a;
  const lose = bWins ? a : b;
  if (win.kind === 'seen') return win;
  const loseSeen = lose.kind === 'seen' ? { at: lose.at, shelf: lose.shelf } : lose.seenBefore;
  return { ...win, seenBefore: laterSeen(win.seenBefore, loseSeen) };
}

/**
 * 조사 결과(자산번호 원문 열쇠) → assetIdKey 열쇠(공백·대소문자 무시). 두 원문이 한 열쇠로 오면 늦은 것.
 * 위치 표·타일 판이 같이 씀.
 */
export function foldVerdicts(verdicts: Readonly<Record<string, StocktakeVerdict>>): Map<string, StocktakeVerdict> {
  const out = new Map<string, StocktakeVerdict>();
  for (const [raw, v] of Object.entries(verdicts)) {
    const key = assetIdKey(raw);
    if (!key) continue;
    const cur = out.get(key);
    out.set(key, cur ? mergeVerdicts(cur, v) : v);
  }
  return out;
}

/** 재고 한 대의 조사 결과(접힌 표에서) */
export function verdictOf(folded: ReadonlyMap<string, StocktakeVerdict>, assetId: string): StocktakeVerdict | undefined {
  const key = assetIdKey(assetId);
  return key ? folded.get(key) : undefined;
}

// ───────── 타일 판 ─────────

export type BoardAssetRef = {
  assetId: string;
  model: string;
  specLabel: string;
  status: string;
  location: string;
  state: Exclude<StockCheckState, { kind: 'out' }>;
};

export type BoardTile = {
  key: string;
  noCode: boolean;
  system: number;
  checked: BoardAssetRef[];
  unchecked: BoardAssetRef[];
  offsite: BoardAssetRef[];
  missed: number; // unchecked 중 missed
  checkedByStatus: { 상품화완료: number; 상품화준비중: number; 수리중: number };
  safety: number | null; // 안전재고(적힌 경우만)
};

export type BoardGroup = {
  category: string;
  tiles: BoardTile[];
  hiddenZero: number;
  totals: { checked: number; system: number; unchecked: number; missed: number; offsite: number };
};

export type StockCheckBoard = {
  groups: BoardGroup[];
  totals: BoardGroup['totals'];
  lastCheckedAt: string | null;
  validDays: number;
};

const PC_CATEGORIES = new Set(['노트북', '데스크탑']);
const CHECKED_STATUS_KEYS = ['상품화완료', '상품화준비중', '수리중'] as const;

/**
 * 타일 열쇠(D10) — 노트북·데스크탑은 구분코드 꼴(isGubunCode)이 아니면 `구분 없음`, 모니터 `(미상)` 도 `구분 없음`,
 * 그 밖은 bucketOf 그대로.
 */
export function tileKeyOf(category: string, bucket: string): string {
  if (PC_CATEGORIES.has(category)) return isGubunCode(bucket) ? bucket : NO_CODE_TILE;
  if (category === '모니터' && bucket === '(미상)') return NO_CODE_TILE;
  return bucket;
}

function byAssetId(a: BoardAssetRef, b: BoardAssetRef): number {
  return a.assetId.localeCompare(b.assetId, 'ko');
}

function reasonRank(r: BoardAssetRef): number {
  if (r.state.kind !== 'unchecked') return UNCHECKED_REASON_ORDER.length;
  const i = UNCHECKED_REASON_ORDER.indexOf(r.state.reason);
  return i < 0 ? UNCHECKED_REASON_ORDER.length : i;
}

/** 미확인 목록 차례로 정렬(새 배열) — 못 찾음 → 조사 중 → 오래됨 → 조사 뒤 나갔다 들어옴 → 조사 안 함, 같은 까닭이면 자산번호 */
export function sortUncheckedRefs(refs: readonly BoardAssetRef[]): BoardAssetRef[] {
  return [...refs].sort((a, b) => reasonRank(a) - reasonRank(b) || byAssetId(a, b));
}

/**
 * 목록 창(드릴다운) 한 줄의 까닭/조사 글 — 실재고 = `12-30 B2 · 홍길동`(다른 자리에서 찾았으면 `· 위치 다름`),
 * 미확인 = 판정 글(state.text), 업체 수리 = 고정 글. tone 은 색(bad = 못 찾음 빨강 · ok = 확인 초록).
 */
export function boardRefWhy(ref: BoardAssetRef, todayKst: string): { text: string; tone: 'bad' | 'ok' | '' } {
  const s = ref.state;
  if (s.kind === 'checked') {
    const parts = [whenWhere(s.at, s.shelf, todayKst), s.by.trim()].filter(Boolean);
    return { text: `${parts.join(' · ')}${s.elsewhere ? ' · 위치 다름' : ''}` || '확인', tone: 'ok' };
  }
  if (s.kind === 'offsite') return { text: '업체 수리 중 — 조사할 수 없어요', tone: '' };
  return { text: s.text, tone: s.reason === 'missed' ? 'bad' : '' };
}

type TileAcc = {
  key: string;
  checked: BoardAssetRef[];
  unchecked: BoardAssetRef[];
  offsite: BoardAssetRef[];
  missed: number;
  byStatus: { 상품화완료: number; 상품화준비중: number; 수리중: number };
  safety: number | null;
};

function newTile(key: string): TileAcc {
  return { key, checked: [], unchecked: [], offsite: [], missed: 0, byStatus: { 상품화완료: 0, 상품화준비중: 0, 수리중: 0 }, safety: null };
}

function emptyTotals(): BoardGroup['totals'] {
  return { checked: 0, system: 0, unchecked: 0, missed: 0, offsite: 0 };
}

/**
 * 타일 판 만들기(§4-2). 같은 기기는 한 칸에 한 번 — checked·unchecked·offsite 셋 중 하나.
 * 전산(system) = checked + unchecked + offsite = 상세 표 가용재고(품목 합계로 같아야 함).
 * 재고 0인 구분(전산 0, 안전재고 없음)은 타일 없이 hiddenZero 수만.
 */
export function buildStockCheckBoard(
  assets: readonly Asset[],
  verdicts: Readonly<Record<string, StocktakeVerdict>>,
  todayKst: string,
  safety: readonly SafetyStock[],
): StockCheckBoard {
  const folded = foldVerdicts(verdicts);
  const byCategory = new Map<string, Map<string, TileAcc>>();
  const tileOf = (category: string, key: string): TileAcc => {
    let tiles = byCategory.get(category);
    if (!tiles) {
      tiles = new Map();
      byCategory.set(category, tiles);
    }
    let t = tiles.get(key);
    if (!t) {
      t = newTile(key);
      tiles.set(key, t);
    }
    return t;
  };

  for (const asset of assets) {
    // 상세 표(buildCategoryBreakdown)와 같은 줄만 — 재고 0인 구분 수(hiddenZero)도 그 표의 줄에서 셈
    if (!String(asset.assetId ?? '').trim()) continue;
    if (asset.status === SOLD_STATUS) continue;
    const category = asset.category;
    const tile = tileOf(category, tileKeyOf(category, bucketOf(category, whatOf(asset))));
    const state = stockCheckStateOf(asset, verdictOf(folded, asset.assetId), todayKst);
    if (state.kind === 'out') continue;
    const ref: BoardAssetRef = {
      assetId: asset.assetId,
      model: asset.model,
      specLabel: asset.specLabel || asset.spec,
      status: asset.status,
      location: asset.location,
      state,
    };
    if (state.kind === 'offsite') tile.offsite.push(ref);
    else if (state.kind === 'checked') {
      tile.checked.push(ref);
      const s = CHECKED_STATUS_KEYS.find((k) => assetHasStatus({ status: asset.status }, k));
      if (s) tile.byStatus[s] += 1;
    } else {
      tile.unchecked.push(ref);
      if (state.reason === 'missed') tile.missed += 1;
    }
  }

  // 안전재고 — 타일 열쇠가 bucketOf 그대로일 때만(구분 없음 은 안 붙임). 재고가 0이어도 안전재고가 있으면 타일을 보여 부족을 알림.
  const known = new Set<string>(CATEGORIES);
  for (const row of safety) {
    if (!(row.safetyCount > 0)) continue;
    if (row.detailCode === NO_CODE_TILE) continue;
    if (!known.has(row.category) && !byCategory.has(row.category)) continue;
    if (tileKeyOf(row.category, row.detailCode) !== row.detailCode) continue;
    tileOf(row.category, row.detailCode).safety = row.safetyCount;
  }

  const order = [
    ...CATEGORIES.filter((c) => byCategory.has(c)),
    ...[...byCategory.keys()].filter((c) => !known.has(c)).sort((a, b) => a.localeCompare(b, 'ko')),
  ];

  const groups: BoardGroup[] = [];
  const totals = emptyTotals();
  for (const category of order) {
    const accs = [...(byCategory.get(category)?.values() ?? [])];
    let hiddenZero = 0;
    const tiles: BoardTile[] = [];
    for (const a of accs) {
      const system = a.checked.length + a.unchecked.length + a.offsite.length;
      if (system === 0 && !(a.safety !== null && a.safety > 0)) {
        hiddenZero += 1;
        continue;
      }
      tiles.push({
        key: a.key,
        noCode: a.key === NO_CODE_TILE,
        system,
        checked: [...a.checked].sort(byAssetId),
        unchecked: sortUncheckedRefs(a.unchecked),
        offsite: [...a.offsite].sort(byAssetId),
        missed: a.missed,
        checkedByStatus: a.byStatus,
        safety: a.safety,
      });
    }
    tiles.sort((x, y) => {
      if (x.noCode !== y.noCode) return x.noCode ? 1 : -1;
      return y.checked.length - x.checked.length || y.system - x.system || x.key.localeCompare(y.key, 'ko');
    });
    if (tiles.length === 0 && hiddenZero === 0) continue;
    const gt = emptyTotals();
    for (const t of tiles) {
      gt.checked += t.checked.length;
      gt.system += t.system;
      gt.unchecked += t.unchecked.length;
      gt.missed += t.missed;
      gt.offsite += t.offsite.length;
    }
    totals.checked += gt.checked;
    totals.system += gt.system;
    totals.unchecked += gt.unchecked;
    totals.missed += gt.missed;
    totals.offsite += gt.offsite;
    groups.push({ category, tiles, hiddenZero, totals: gt });
  }

  // 마지막 조사 = 가장 늦은 '봄'(못 봄이 이긴 장비도 그 전 '봄'은 실제로 본 사건)
  let last: string | null = null;
  for (const v of Object.values(verdicts)) {
    const seenAt = v.kind === 'seen' ? v.at : v.seenBefore?.at ?? null;
    if (seenAt && (last === null || ms(seenAt) > ms(last))) last = seenAt;
  }

  return { groups, totals, lastCheckedAt: last, validDays: STOCK_CHECK_VALID_DAYS };
}
