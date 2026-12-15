/**
 * 외부AS이관 — 업체 없는 지역(충청·서울·경기·인천 밖 IT 거래처 — 시·도 아래 시·군별 줄까지) 계산 · 순수(import 는 같은 폴더 region 만).
 * 'use client' 화면이 import 함 → server 파일·server-only·next/* 를 import 하지 말 것.
 * 설계 docs/tasks/2026-12-14-external-as-vendors.md G4·G7·G9·G11 (사용자 답 Q3 = 그 시·도를 맡는 PC 업체가 0곳인 곳, Q4 = 충청 = 대전·세종·충북·충남).
 *  - 거래처 줄(GapCustomer)은 서버(gapSource.ts)가 works 에서 만들어 보냄 — 연락처·키맨·주소·자산번호·S/N·금액·거래처 코드 없음.
 *  - 업체 셈(PC 업체 n · 모름 · 검증 중)은 브라우저가 업체 목록(②부터)과 이 줄로 계산. ①은 vendors = null → pc·없는 곳 숫자는 null(화면 '-').
 *  - 판단 기준: PC 업체 = 협력상태 active + PC유지보수 yes(G4). 모름·검증 중만 있는 시·도도 0곳(빨강)으로 봄.
 */
import { HOME_REGIONS, PROVINCES, UNKNOWN_CITY, UNKNOWN_PROVINCE, isHomeRegion, isSkipRegion, type Province, type ProvinceOrUnknown } from './region';

export type GapSite = { name: string; count: number };

/** 거래처 한 곳의 시·군별 대수(그 시·도 안 — 대수 많은 순, 못 읽은 기기는 UNKNOWN_CITY 로 맨 아래). 합 = 거래처 대수 */
export type GapCityCount = { city: string; desktop: number; laptop: number; monitor: number };

export type GapCustomer = {
  /** 응답 안 차례 번호 'g1','g2'… (거래처 코드·열쇠 아님 — 다시 읽으면 바뀔 수 있음) */
  key: string;
  /** 거래처명 */
  name: string;
  province: ProvinceOrUnknown;
  /** 시·군 최대 5(대수 많은 순) — 목록 칸·찾기용. 시·군 모름은 안 넣음 */
  cities: string[];
  /** 시·군별 대수 전부(사용자 2026-12-15 "도는 지역이 크니깐 세부 주소가 중요") — 시·도 아래 시·군별 줄을 만듦 */
  cityCounts: GapCityCount[];
  /** 현장 최대 10(현장마다 IT 대수, 많은 순) */
  sites: GapSite[];
  desktop: number;
  laptop: number;
  monitor: number;
  /** 담당지역(works manager 값 — 예 수도권A) */
  manager: string;
  /** '위탁/유지보수' 참고 글 최대 3, 전화 가림 뒤 40자 — 펼침에만 */
  notes: string[];
};

/** PC 업체 셈(②부터) — ok = PC 업체(셈), unknown = PC 모름, checking = 검증 중. ①에선 null */
export type VendorCount = { ok: number; unknown: number; checking: number };

export type GapRegionRow = {
  province: ProvinceOrUnknown;
  /** 충청이면 true */
  home: boolean;
  /** IT 거래처 수 */
  customers: number;
  /** desktop + laptop + monitor */
  devices: number;
  desktop: number;
  laptop: number;
  monitor: number;
  /** ①은 늘 null(화면 '-'). '지역 모름' 줄은 업체를 맞출 시·도가 없어 늘 null */
  pc: VendorCount | null;
};

/** 시·도 아래 시·군별 줄(buildCityRows) — 거래처 수 = 그 시·군에 기기가 있는 거래처(한 거래처가 두 시·군이면 둘 다 셈) */
export type GapCityRow = {
  city: string;
  customers: number;
  devices: number;
  desktop: number;
  laptop: number;
  monitor: number;
};

export type GapKpis = {
  /** 충청·수도권(SKIP_REGIONS) 밖(시·도를 아는) IT 거래처 수 — '지역 모름'은 따로 */
  customersOutside: number;
  devicesOutside: number;
  /** 시·도를 모르는 IT 거래처 수 */
  unknownRegion: number;
  /** 충청 밖, IT 거래처가 있고 PC 업체 0곳인 시·도 수 — 업체 목록 전엔 null */
  regionsWithoutPc: number | null;
  customersWithoutPc: number | null;
  devicesWithoutPc: number | null;
};

/** 업체 셈에 필요한 것만(vendorRules.toGapVendor 가 업체 줄에서 만듦) */
export type GapVendorLike = {
  coverProvinces: Province[];
  pcCare: 'yes' | 'no' | 'unknown';
  status: 'active' | 'stopped' | 'checking';
};

/** [임대리스트 칸 점검](③-0) 결과 — 숫자·분류 글만(거래처명·주소·위탁 글·코드 값 없음). 액션 diagExternalAsGap 이 돌려줌 */
export type GapDiagCount = { label: string; count: number };
export type GapDiagFill = { filled: number; total: number };
export type GapDiagReport = {
  readAt: string;
  ms: number;
  /** works 접속 설정이 있는지 */
  configured: boolean;
  /** 칸마다 있는지(true 있음 · false 없음(400 칸 없음) · null 확인 못 함) */
  columns: { name: string; ok: boolean | null; code?: string }[];
  /** 임대 중(임대종료 아님) 줄 전체 — 품목 거르기 전 */
  active: {
    rows: number;
    /** 품목 글자별 수(많은 순, 최대 60 + 나머지는 '(그 밖 n종)') — pattern = 우리 거르기 패턴에 걸림, category = 품목 판정(rentalItemToCategory, 모델 없이) */
    items: (GapDiagCount & { pattern: boolean; category: string })[];
    /** 패턴엔 안 걸렸는데 품목·모델로는 데스크탑·노트북·모니터인 줄 수(패턴을 넓힐지 볼 때) */
    missedByPattern: number;
    /** IT여부(is_it_asset) 글자별 수 — 칸이 없으면 null */
    itFlag: GapDiagCount[] | null;
    /** IT여부가 참 꼴인데 패턴에 안 걸린 줄 수 — 칸이 없으면 null */
    itFlagNotPattern: number | null;
  } | null;
  /** 우리 패턴으로 읽은 줄(화면이 실제로 쓰는 읽기와 같음). 시/도 셈·채움 비율은 그중 데스크탑·노트북·모니터 줄만(total = 그 줄 수) */
  it: {
    /** 패턴에 걸린 줄 전부 */
    rows: number;
    /** 품목 판정 뒤 */
    desktop: number;
    laptop: number;
    monitor: number;
    /** 패턴엔 걸렸지만 데스크탑·노트북·모니터가 아닌 줄(빔·그 밖) */
    other: number;
    /** province 칸 글자별 수(분류 글만 — 숫자 섞이거나 긴 글은 '(그 밖 글)'로 묶음) */
    provinceRaw: GapDiagCount[];
    /** 정리 뒤 시·도별 줄 수(17개 + 지역 모름) */
    provinceNorm: GapDiagCount[];
    /** 시·도를 주소로 채운 줄 수 */
    provinceFromAddress: number;
    province: GapDiagFill;
    cityDistrict: GapDiagFill;
    addressRaw: GapDiagFill;
    deliveryAddress: GapDiagFill;
    maintenance: GapDiagFill;
    manager: GapDiagFill;
    ecountCode: GapDiagFill;
    /** 묶은 거래처(거래처 × 시·도) 수 */
    customers: number;
  } | null;
  /** 단계별 실패(code 만) */
  errors: { step: 'columns' | 'active' | 'it'; code: string }[];
};

/** 액션 loadExternalAsGap 결과 — 실패면 code + 쉬운 말(error). works 를 못 읽으면 사본으로 대신하지 않음(G10) */
export type GapLoadResult =
  | { ok: true; customers: GapCustomer[]; readAt: string; truncated: false }
  | { ok: false; code: string; error: string };

/** 액션 diagExternalAsGap 결과 — works 실패는 report.errors 에(ok:true), ok:false 는 요청 자체를 못 받음(같은 사이트 아님 등) */
export type GapDiagResult = { ok: true; report: GapDiagReport } | { ok: false; code: string; error: string };

const devicesOf = (c: Pick<GapCustomer, 'desktop' | 'laptop' | 'monitor'>): number => c.desktop + c.laptop + c.monitor;

/** 표 순서 = 17개 시·도 + 지역 모름(고정) */
const ROW_ORDER: readonly ProvinceOrUnknown[] = [...PROVINCES, UNKNOWN_PROVINCE];

/** 그 시·도를 맡는 업체 셈 — 중단 업체는 안 셈, PC 불가 업체도 안 셈 */
export function vendorCountOf(province: Province, vendors: readonly GapVendorLike[]): VendorCount {
  const out: VendorCount = { ok: 0, unknown: 0, checking: 0 };
  for (const v of vendors) {
    if (v.status === 'stopped' || v.pcCare === 'no') continue;
    if (!v.coverProvinces.includes(province)) continue;
    if (v.status === 'checking') out.checking++;
    else if (v.pcCare === 'yes') out.ok++;
    else out.unknown++;
  }
  return out;
}

/** PC 업체 0곳(모름·검증 중만 있어도 0곳 — G4) */
export function isWithoutPc(count: VendorCount | null): boolean {
  return count !== null && count.ok === 0;
}

/** 시·도별 PC 업체 셈 표(업체 목록 전이면 null) — 화면이 한 번 만들어 여러 곳에 씀 */
export function vendorCountsByProvince(vendors: readonly GapVendorLike[] | null): Map<Province, VendorCount> | null {
  if (!vendors) return null;
  const m = new Map<Province, VendorCount>();
  for (const p of PROVINCES) m.set(p, vendorCountOf(p, vendors));
  return m;
}

/**
 * 시·도 표 — 17개 시·도 + 지역 모름, 순서 고정. 충청(HOME_REGIONS)은 includeHome 일 때만, 서울·경기·인천(SKIP_REGIONS)은 늘 뺌.
 * 거래처가 0인 시·도도 줄을 냄(업체 셈을 같이 보려고 — 숨길지는 화면이 정함).
 */
export function buildRegionRows(customers: GapCustomer[], vendors: GapVendorLike[] | null, opts: { includeHome: boolean }): GapRegionRow[] {
  const counts = vendorCountsByProvince(vendors);
  const sum = new Map<ProvinceOrUnknown, { customers: number; desktop: number; laptop: number; monitor: number }>();
  for (const c of customers) {
    const s = sum.get(c.province) ?? { customers: 0, desktop: 0, laptop: 0, monitor: 0 };
    s.customers++;
    s.desktop += c.desktop;
    s.laptop += c.laptop;
    s.monitor += c.monitor;
    sum.set(c.province, s);
  }
  const rows: GapRegionRow[] = [];
  for (const p of ROW_ORDER) {
    if (isSkipRegion(p)) continue;
    const home = isHomeRegion(p);
    if (home && !opts.includeHome) continue;
    const s = sum.get(p) ?? { customers: 0, desktop: 0, laptop: 0, monitor: 0 };
    rows.push({
      province: p,
      home,
      customers: s.customers,
      devices: s.desktop + s.laptop + s.monitor,
      desktop: s.desktop,
      laptop: s.laptop,
      monitor: s.monitor,
      pc: counts && p !== UNKNOWN_PROVINCE ? (counts.get(p) ?? null) : null,
    });
  }
  return rows;
}

function searchText(c: GapCustomer): string {
  return [c.name, c.province, c.manager, ...c.cities, ...c.sites.map((s) => s.name)].join(' ').toLowerCase();
}

/** 정렬 — IT 대수 많은 순 → 거래처명 가나다 */
function byDevices(a: GapCustomer, b: GapCustomer): number {
  return devicesOf(b) - devicesOf(a) || a.name.localeCompare(b.name, 'ko');
}

const cityDevices = (c: GapCustomer, city: string): number => {
  const hit = c.cityCounts.find((x) => x.city === city);
  return hit ? devicesOf(hit) : 0;
};

/**
 * 거래처 목록 — province 를 주면 그 시·도만(충청이어도 — 사람이 고른 것), null 이면 전체(충청은 includeHome 일 때만).
 * 서울·경기·인천(SKIP_REGIONS)은 어느 경우에도 안 나옴.
 * city 를 주면(province 를 고른 때만 뜻 있음) 그 시·군에 기기가 있는 거래처만 — 그 시·군 대수 많은 순.
 * query = 거래처명·시·도·시·군·현장·담당지역 글 찾기(대소문자 무시). IT 대수 많은 순.
 */
export function customersOf(
  customers: GapCustomer[],
  province: ProvinceOrUnknown | null,
  opts: { includeHome: boolean; query: string; city?: string | null },
): GapCustomer[] {
  const q = opts.query.trim().toLowerCase();
  const city = province !== null && opts.city ? opts.city : null;
  const list = customers.filter((c) => {
    if (isSkipRegion(c.province)) return false;
    if (province !== null) {
      if (c.province !== province) return false;
    } else if (!opts.includeHome && isHomeRegion(c.province)) return false;
    if (city !== null && cityDevices(c, city) === 0) return false;
    return q === '' || searchText(c).includes(q);
  });
  return city === null ? list.sort(byDevices) : list.sort((a, b) => cityDevices(b, city) - cityDevices(a, city) || byDevices(a, b));
}

/**
 * 고른 시·도 아래 시·군별 줄 — 그 시·도 거래처의 cityCounts 를 모음. 기기 많은 순, 시·군 모름은 맨 아래.
 * 서울·경기·인천이면 빈 배열(표에 안 나오는 시·도).
 */
export function buildCityRows(customers: GapCustomer[], province: ProvinceOrUnknown): GapCityRow[] {
  if (isSkipRegion(province)) return [];
  const sum = new Map<string, GapCityRow>();
  for (const c of customers) {
    if (c.province !== province) continue;
    for (const x of c.cityCounts) {
      const n = devicesOf(x);
      if (n === 0) continue;
      const r = sum.get(x.city) ?? { city: x.city, customers: 0, devices: 0, desktop: 0, laptop: 0, monitor: 0 };
      r.customers++;
      r.devices += n;
      r.desktop += x.desktop;
      r.laptop += x.laptop;
      r.monitor += x.monitor;
      sum.set(x.city, r);
    }
  }
  return [...sum.values()].sort(
    (a, b) => Number(a.city === UNKNOWN_CITY) - Number(b.city === UNKNOWN_CITY) || b.devices - a.devices || b.customers - a.customers || a.city.localeCompare(b.city, 'ko'),
  );
}

/**
 * ② 기본 보기 — PC 업체 0곳인 시·도(충청 밖, 시·도를 앎)의 거래처. 업체 목록 전(null)이면 빈 배열(①은 이 보기를 안 씀).
 * includeHome 이면 충청 중 PC 업체 0곳인 시·도도 넣음. query 는 customersOf 와 같음.
 */
export function customersWithoutPc(
  customers: GapCustomer[],
  vendors: GapVendorLike[] | null,
  opts: { includeHome: boolean; query: string },
): GapCustomer[] {
  const counts = vendorCountsByProvince(vendors);
  if (!counts) return [];
  return customersOf(customers, null, opts).filter((c) => c.province !== UNKNOWN_PROVINCE && isWithoutPc(counts.get(c.province) ?? null));
}

/** 숫자 카드 — 늘 충청·수도권 밖 기준(칩과 상관없음). 업체 목록 전이면 PC 업체 관련 셋은 null */
export function gapKpis(customers: GapCustomer[], vendors: GapVendorLike[] | null): GapKpis {
  const counts = vendorCountsByProvince(vendors);
  let customersOutside = 0;
  let devicesOutside = 0;
  let unknownRegion = 0;
  let customersWithoutPc = 0;
  let devicesWithoutPc = 0;
  const regions = new Set<Province>();
  for (const c of customers) {
    if (c.province === UNKNOWN_PROVINCE) {
      unknownRegion++;
      continue;
    }
    if (HOME_REGIONS.includes(c.province) || isSkipRegion(c.province)) continue;
    customersOutside++;
    devicesOutside += devicesOf(c);
    if (counts && isWithoutPc(counts.get(c.province) ?? null)) {
      customersWithoutPc++;
      devicesWithoutPc += devicesOf(c);
      regions.add(c.province);
    }
  }
  return {
    customersOutside,
    devicesOutside,
    unknownRegion,
    regionsWithoutPc: counts ? regions.size : null,
    customersWithoutPc: counts ? customersWithoutPc : null,
    devicesWithoutPc: counts ? devicesWithoutPc : null,
  };
}
