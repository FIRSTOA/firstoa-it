import { MONITOR_FEATURES, monitorFeaturesOf, bucketOf, whatOf } from './inventory/assetWhat';
import { showNewTag } from './inventory/outboundClear';
import { isRepairPending, REPAIR_STATUS } from './inventory/repairPendingRules';
import type { Asset, RepairPendingMark } from './types';

/** 다중 선택(OR 안에서, 필터끼리는 AND)이 적용되는 필드 7개 */
export const MULTI_FILTER_KEYS = ['status', 'category', 'spec', 'cpuType', 'gubunCode', 'subItem', 'feature'] as const;
export type MultiFilterKey = (typeof MULTI_FILTER_KEYS)[number];
/**
 * 그중 **Asset 에 같은 이름 칸이 있는** 열쇠 — countExcluding·cascadingOptions 처럼 `asset[열쇠]` 를 바로 읽는 곳에 씁니다.
 * 'feature'(부가기능)는 시트 칸이 아니라 사양 글에서 계산하는 값이라 여기서 빠집니다(assetFeatures·cascadingFeatureOptions 로).
 */
export type AssetFilterKey = Exclude<MultiFilterKey, 'feature'>;

export type Filters = {
  status: string[]; // [] = 전체
  category: string[]; // [] = 전체
  spec: string[]; // [] = 전체
  cpuType: string[]; // [] = 전체 (데스크탑/노트북만 값이 있음)
  gubunCode: string[]; // [] = 전체 (데스크탑/노트북만 값이 있음, "I5고설데" 같은 세부 구분코드)
  subItem: string[]; // [] = 전체 (기타주변기기만 값이 있음, "나스"/"마우스" 등 세부 품목명)
  feature: string[]; // [] = 전체 (모니터만 값이 있음, 부가기능 "커브드"/"높이조절"/"틸트"/"스위블"/"피벗")
  malicious: boolean; // 기존 '__malicious__' 특수값을 진짜 boolean 필드로 분리
  brand: string | null;
  newDevice: 'new' | null;
  screenGroup: string | null;
  /** 예약 거르기(단일 선택) — reserved = 예약된 것 · overdue = 출고일이 지난 예약(날짜가 있는 것만). 품목과 상관없어 applyCategoryChange 가 안 지움 */
  reserveState: ReserveFilterState | null;
};

export type ReserveFilterState = 'reserved' | 'overdue';

export const EMPTY_FILTERS: Filters = {
  status: [],
  category: [],
  spec: [],
  cpuType: [],
  gubunCode: [],
  subItem: [],
  feature: [],
  malicious: false,
  brand: null,
  newDevice: null,
  screenGroup: null,
  reserveState: null,
};

export function hasActiveFilters(filters: Filters, searchTerm: string): boolean {
  return (
    filters.status.length > 0 ||
    filters.category.length > 0 ||
    filters.spec.length > 0 ||
    filters.cpuType.length > 0 ||
    filters.gubunCode.length > 0 ||
    filters.subItem.length > 0 ||
    filters.feature.length > 0 ||
    filters.malicious ||
    filters.brand !== null ||
    filters.newDevice !== null ||
    filters.screenGroup !== null ||
    filters.reserveState !== null ||
    searchTerm.trim() !== ''
  );
}

/** "내부재고" 상태 프리셋 — 실제 상태값이 아니라 이 두 상태를 한번에 켜는 단축 칩입니다. */
export const INTERNAL_STOCK_STATUSES = ['상품화준비중', '상품화완료'];

/**
 * 주소에 `status=all` — "사람이 일부러 전체로 두었다"는 표시.
 * 기본값이 내부재고인 화면에서 칩을 꺼 전체로 만들었을 때 주소에 남겨,
 * 새로 고쳐도 기본값(내부재고)으로 되돌아가지 않게 합니다.
 */
export const STATUS_ALL_MARK = 'all';

/** 상태 필터가 정확히 "내부재고" 프리셋(순서 무관, 이 두 값만) 상태인지 확인합니다. */
export function isInternalStockActive(status: string[]): boolean {
  if (status.length !== INTERNAL_STOCK_STATUSES.length) return false;
  return INTERNAL_STOCK_STATUSES.every((s) => normalizedMembership(status, s));
}

/**
 * IT 재고 리스트를 주소 없이 열었을 때 처음 걸리는 필터 — **내부재고**
 * (2026-12-17 사용자 "IT 재고 리스트 눌르면 기본화면이 내부재고로 선택되어야해").
 * 링크(`?asset=`·`?q=`·`?status=`)로 들어오면 안 걸립니다.
 */
export const INVENTORY_DEFAULT_FILTERS = { status: INTERNAL_STOCK_STATUSES } as const;

/** "내부재고" 칩 클릭: 이미 그 프리셋이면 전체 해제, 아니면 프리셋 두 값으로 교체합니다. */
export function toggleInternalStock(status: string[]): string[] {
  return isInternalStockActive(status) ? [] : [...INTERNAL_STOCK_STATUSES];
}

export type CategoryVisibility = {
  showSpec: boolean;
  showCpuType: boolean;
  showScreen: boolean;
  showSubItem: boolean;
  /** 부가기능(커브드·높이조절…) — 모니터만 */
  showFeature: boolean;
};

/**
 * 품목 선택에 따라 어떤 필터 줄을 보여줄지 결정합니다 (원본 대시보드 캡처 기준). 품목을
 * 하나만 선택했을 때만 의미가 있고, 미선택이거나 여러 개 선택했을 때는 "사양"만 보입니다.
 * FilterPanel(필터 줄 표시)과 applyCategoryChange(숨겨진 줄의 선택값 정리)가 이 함수 하나를
 * 공통으로 써서 기준이 갈라지지 않게 합니다.
 */
export function categoryVisibility(categorySelection: string[]): CategoryVisibility {
  const single = categorySelection.length === 1 ? categorySelection[0] : null;
  return {
    showSpec: single === null || single === '노트북' || single === '데스크탑',
    showCpuType: single === '노트북' || single === '데스크탑',
    showScreen: single !== null && ['노트북', '모니터', '빔프로젝트'].includes(single),
    showSubItem: single === '기타주변기기',
    showFeature: single === '모니터',
  };
}

/**
 * 품목 필터가 바뀔 때 호출합니다. 새 품목 선택 기준으로 숨겨지는 줄(사양/CPU종류/구분코드/
 * 화면크기/세부품목)의 선택값을 같이 비워서, 화면엔 안 보이는데 필터만 몰래 걸려있는 상태를
 * 막습니다.
 */
export function applyCategoryChange(filters: Filters, newCategory: string[]): Filters {
  const v = categoryVisibility(newCategory);
  return {
    ...filters,
    category: newCategory,
    spec: v.showSpec ? filters.spec : [],
    cpuType: v.showCpuType ? filters.cpuType : [],
    gubunCode: v.showCpuType ? filters.gubunCode : [],
    screenGroup: v.showScreen ? filters.screenGroup : null,
    subItem: v.showSubItem ? filters.subItem : [],
    feature: v.showFeature ? filters.feature : [],
  };
}

/**
 * 앞뒤 공백/연속 공백/영문 대소문자 차이로 같은 값을 다르게 취급하지 않도록 비교용으로만
 * 씁니다. 원본 데이터(Asset)는 그대로 두고, 필터 매칭에만 적용합니다.
 * (실제 구글시트 데이터 확인 결과 브랜드에서 "APPLE"/"Apple", "조립PC"/"조립pc" 같은
 * 대소문자 차이 표기가 발견돼서, 이 정규화가 없으면 같은 브랜드인데 필터가 서로 안 걸립니다.)
 */
export function normalizeForCompare(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizedEquals(a: string, b: string): boolean {
  return normalizeForCompare(a) === normalizeForCompare(b);
}

/** 실제로 배열 안에 그 값이 있는지 확인합니다 (빈 배열이면 당연히 false). */
function normalizedMembership(list: string[], value: string): boolean {
  return list.some((v) => normalizedEquals(v, value));
}

/**
 * ★ 상태 칸 판정 한 곳 — 숫자(StatsRow·홈 카드·현황판)와 목록(filterAssets)이 **반드시 이 함수 하나**를 봅니다.
 *
 * 시트 위치로 계산한 `status`(lib/inventory/status.ts parseLocationStatus_)가 그 상태이면 당연히 맞고,
 * **'수리중' 만 합집합** — 입고 대장에 `수리입고예정 · 입고대기` 줄이 있는 기기(= 수리 보냈는데 아직 안 돌아옴)도 같이 셉니다
 * (2026-12-17 사용자 "입고대기에 수리입고 대기면 메인화면에 수리중에도 카운트가 되어야해").
 *  - 🔧 로 보낸 기기(위치가 `수리발주(…)` → status '수리중')는 두 조건에 다 걸리지만 **한 번만** 셉니다(기기 하나 = 한 줄).
 *  - `/receiving` 에서 직접 등록한 수리 건(시트 위치는 임대중·선반 그대로)은 **임대중 칸에도 그대로 남고** 수리중에 덧붙습니다
 *    (사용자 답 ① — 상태를 바꿔치기하지 않음. 그래서 상태 카드를 전부 더하면 '전체'보다 커질 수 있음).
 */
export function assetHasStatus(
  it: { status: string; repairPending?: RepairPendingMark | boolean | null },
  status: string,
): boolean {
  if (normalizedEquals(it.status, status)) return true;
  return normalizedEquals(status, REPAIR_STATUS) && isRepairPending(it);
}

/**
 * 필터 매칭용: 빈 배열은 "전체"(=조건 없음)라서 무엇이든 통과시킵니다.
 * normalizedMembership과 반드시 구분해서 써야 합니다 — 토글(있으면 빼고 없으면 더하기)에
 * 이 함수를 쓰면 빈 배열에서 "이미 있다"고 잘못 판단해서 첫 클릭이 항상 무시됩니다.
 */
function normalizedIncludes(list: string[], value: string): boolean {
  if (list.length === 0) return true;
  return normalizedMembership(list, value);
}

/** 다중선택 칩 토글: 이미 있으면 빼고, 없으면 더합니다. 항상 중복 없는 배열을 돌려줍니다. */
export function toggleMultiValue(list: string[], value: string): string[] {
  return normalizedMembership(list, value)
    ? list.filter((v) => !normalizedEquals(v, value))
    : [...list, value];
}

/**
 * 화면크기 필터(screenGroup)가 비교하는 값 — **모니터만** "화면크기 + 부가기능"(예 `27인치 높이조절`) 구분(bucketOf)으로 보고,
 * 노트북·빔프로젝트는 예전처럼 화면크기 글자 그대로(2026-12-15 — 같은 인치여도 커브드·높이조절을 따로 보기).
 * 필터·칩 목록·출고 예정 상자 [좁혀 보기]가 모두 이 값 하나를 기준으로 씀(필터 이름 screenGroup 은 그대로 — 저장된 주소 호환).
 */
/**
 * 자산 한 대의 부가기능(모니터만) — 사양(B)칸 글에서 읽음(assetWhat.monitorFeaturesOf 한 곳).
 * 모니터가 아니면 늘 빈 배열이라 부가기능 필터가 걸리면 다른 품목은 전부 빠짐(필터 줄도 모니터일 때만 보임).
 */
export function assetFeatures(it: Pick<Asset, 'category' | 'specLabel' | 'model'>): string[] {
  if (String(it.category ?? '').trim() !== '모니터') return [];
  return monitorFeaturesOf(String(it.specLabel ?? '') || String(it.model ?? ''));
}

/** 부가기능이 하나도 없는 모니터 = 일반 모니터(칩 '일반') */
export const PLAIN_MONITOR_FEATURE = '일반';

export function screenFilterValue(it: Pick<Asset, 'category' | 'screen' | 'specLabel' | 'model'>): string {
  if (String(it.category ?? '').trim() !== '모니터') return String(it.screen ?? '');
  const code = bucketOf('모니터', whatOf(it));
  return code === '(미상)' ? '' : code;
}

/**
 * 예약 거르기 판정 — 칩 숫자(countReserve)와 목록(filterAssets)이 이 함수 하나를 봄.
 * overdue 는 **날짜가 있는 예약만**(출고일이 빈 예약은 지남도 안 지남도 아님 — 사용자 답 2026-12-18).
 */
export function matchesReserveState(it: Pick<Asset, 'reservedBy' | 'reserveDue'>, kind: ReserveFilterState): boolean {
  if (String(it.reservedBy ?? '').trim() === '') return false;
  return kind === 'reserved' ? true : it.reserveDue?.state === 'overdue';
}

/** 예약 칩 숫자 — 그 칩만 뺀 나머지 거르기(검색어 포함)로 센 수. 칩을 눌렀을 때 표 줄 수와 늘 같음 */
export function countReserve(items: Asset[], filters: Filters, searchTerm: string, kind: ReserveFilterState): number {
  const relaxed: Filters = { ...filters, reserveState: null };
  return filterAssets(items, relaxed, searchTerm).filter((it) => matchesReserveState(it, kind)).length;
}

export function filterAssets(items: Asset[], filters: Filters, searchTerm: string): Asset[] {
  const term = normalizeForCompare(searchTerm);
  return items.filter((it) => {
    if (filters.malicious && !it.malicious) return false;
    // 상태만 assetHasStatus — '수리중' 은 "수리 보냄"까지 합집합(빈 배열은 '전체'라 통과)
    if (filters.status.length > 0 && !filters.status.some((s) => assetHasStatus(it, s))) return false;
    if (!normalizedIncludes(filters.category, it.category)) return false;
    if (!normalizedIncludes(filters.spec, it.spec)) return false;
    if (!normalizedIncludes(filters.cpuType, it.cpuType)) return false;
    if (!normalizedIncludes(filters.gubunCode, it.gubunCode)) return false;
    if (!normalizedIncludes(filters.subItem, it.subItem)) return false;
    if (filters.feature.length > 0) {
      // 부가기능은 모니터만 있는 값 — 걸려 있으면 다른 품목은 전부 빠짐('일반' = 부가기능 없는 **모니터**)
      if (String(it.category ?? '').trim() !== '모니터') return false;
      const own = assetFeatures(it);
      const want = own.length ? own : [PLAIN_MONITOR_FEATURE];
      if (!want.some((f) => normalizedMembership(filters.feature, f))) return false;
    }
    if (filters.brand && !normalizedEquals(it.brand, filters.brand)) return false;
    if (filters.newDevice === 'new' && !showNewTag(it)) return false; // 배지와 같은 판정(나간 기기는 빠짐)
    if (filters.screenGroup && !normalizedEquals(screenFilterValue(it), filters.screenGroup)) return false;
    if (filters.reserveState && !matchesReserveState(it, filters.reserveState)) return false;
    if (term) {
      const hay = normalizeForCompare(`${it.assetId} ${it.model} ${it.brand} ${it.screen}`);
      if (!hay.includes(term)) return false;
    }
    return true;
  });
}

/**
 * 특정 필터 항목(dimension = value)을 뺀 나머지 조건(검색어 포함)만 적용했을 때, 그 항목에
 * 해당하는 건수를 셉니다. 상태/품목 카드에 "이 항목을 추가로 선택하면 몇 건인지"를 보여줄 때
 * 씁니다 — 이렇게 하면 카드 숫자와 실제로 그 항목을 선택했을 때의 표 행 수가 항상 일치합니다.
 */
export function countExcluding(
  items: Asset[],
  filters: Filters,
  searchTerm: string,
  dimension: AssetFilterKey,
  value: string,
): number {
  const relaxed: Filters = { ...filters, [dimension]: [] };
  // 상태 카드 숫자는 filterAssets 와 **같은 assetHasStatus** 로 — 카드를 눌렀을 때 나오는 표 줄 수와 늘 같아야 함
  const match =
    dimension === 'status'
      ? (it: Asset) => assetHasStatus(it, value)
      : (it: Asset) => normalizedEquals(it[dimension], value);
  return filterAssets(items, relaxed, searchTerm).filter(match).length;
}

/**
 * 캐스케이딩 옵션 목록: 한 필터 줄(dimension)의 선택만 뺀 나머지 조건(검색어 포함)으로 좁힌
 * 데이터에서 실제 존재하는 값만 뽑습니다. 예: 품목=데스크탑, 사양=설계용인 상태에서 브랜드
 * 줄의 옵션을 구하면 실제 데이터에 있는 브랜드("조립PC")만 나옵니다 — 상태/품목처럼 항상 고정
 * 옵션을 보여주는 줄에는 쓰지 않습니다.
 */
export function cascadingOptions(
  items: Asset[],
  filters: Filters,
  searchTerm: string,
  dimension: AssetFilterKey,
): string[] {
  const relaxed: Filters = { ...filters, [dimension]: [] };
  const scoped = filterAssets(items, relaxed, searchTerm);
  return [...new Set(scoped.map((it) => it[dimension]).filter(Boolean))];
}

/** brand처럼 MultiFilterKey가 아닌 단일선택 필드용 캐스케이딩 옵션. */
export function cascadingBrandOptions(items: Asset[], filters: Filters, searchTerm: string): string[] {
  const relaxed: Filters = { ...filters, brand: null };
  const scoped = filterAssets(items, relaxed, searchTerm);
  return [...new Set(scoped.map((it) => it.brand).filter(Boolean))];
}

/**
 * 화면크기 옵션 — "15인치 이상/미만" 2분류 대신 실제 존재하는 인치값 그대로(예: 13.3인치/
 * 14인치/15.6인치) 보여줍니다. 문자열 정렬은 "13.3인치" > "9인치"로 잘못 정렬되므로 숫자로
 * 뽑아 오름차순 정렬합니다.
 * 모니터는 부가기능까지 붙은 구분(`27인치`·`27인치 높이조절`)이 각각 칩으로 뜹니다(screenFilterValue 와 같은 기준) —
 * 인치가 같으면 보통(접미사 없는 것)이 먼저 오게 글자로 한 번 더 정렬합니다.
 */
/**
 * 부가기능 칩 — 지금 보이는 모니터에 실제로 있는 낱말만(MONITOR_FEATURES 차례), 부가기능 없는 모니터가 있으면 '일반' 칩도.
 */
export function cascadingFeatureOptions(items: Asset[], filters: Filters, searchTerm: string): string[] {
  const relaxed: Filters = { ...filters, feature: [] };
  const scoped = filterAssets(items, relaxed, searchTerm);
  const found = new Set<string>();
  let plain = false;
  for (const it of scoped) {
    const own = assetFeatures(it);
    if (own.length) own.forEach((f) => found.add(f));
    else if (String(it.category ?? '').trim() === '모니터') plain = true;
  }
  const list = MONITOR_FEATURES.filter((f) => found.has(f)) as string[];
  return plain ? [...list, PLAIN_MONITOR_FEATURE] : list;
}

export function cascadingScreenOptions(items: Asset[], filters: Filters, searchTerm: string): string[] {
  const relaxed: Filters = { ...filters, screenGroup: null };
  const scoped = filterAssets(items, relaxed, searchTerm);
  const values = [...new Set(scoped.map((it) => screenFilterValue(it).trim()).filter((s) => s && s !== '-'))];
  return values.sort((a, b) => (parseFloat(a) || 0) - (parseFloat(b) || 0) || a.localeCompare(b, 'ko'));
}
