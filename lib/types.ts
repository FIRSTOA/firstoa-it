export const STATUSES = ['상품화준비중', '상품화완료', '임대중', '수리중', '판매', '폐기', '미정', '기타'] as const;
export const CATEGORIES = ['노트북', '데스크탑', '모니터', '빔프로젝트', '기타주변기기'] as const;
/** 브랜드 기본 추천 — 자산 수정 창은 이것 + 지금 IT재고에 있는 브랜드를 추천하고, 목록에 없는 브랜드도 직접 적을 수 있음(2026-12-03 사용자 "조립PC가 없어서 … 없는것들은 추가하게") */
export const BRANDS = ['삼성', '레노버', 'APPLE', 'HP', 'LG', 'MSI', '조립PC'] as const;
/** 브랜드 칸 글자 길이 한도(시트 제조사 칸) */
export const BRAND_MAX = 30;
export const CPUS = ['I5', 'I7', 'U5', 'U7', 'M2', 'M3', '미상'] as const;
export const SPECS = ['사무용', '설계용', '저사양', '확인필요'] as const;

export type Status = (typeof STATUSES)[number];

/**
 * "수리 보냄" 표시 — 입고 대장(`it_receiving_log`)에 `수리입고예정 · 입고대기` 줄이 있는 기기
 * (= 수리 보냈는데 아직 `입고완료 처리` 를 안 누름). 2026-12-17 사용자 요청.
 * 시트 위치(status)는 **그대로 두고** '수리중'에 덧붙여 셉니다 — 판정·붙이기는 lib/inventory/repairPendingRules.ts,
 * 읽기는 lib/inventory/repairPendingSource.ts 한 곳.
 */
export type RepairPendingMark = {
  /** 입고 대장 줄이 생긴 때(ISO) = 수리 보낸 때 */
  sentAt: string;
  /** 수리처(입고 대장 vendor) — 배지 툴팁에만 */
  vendor: string;
  /** 수리 보낸 지 며칠(한국 날짜, 보낸 날 0). 날짜를 못 읽으면 null */
  days: number | null;
  /** REPAIR_STALE_DAYS(30일) 넘게 안 돌아옴 */
  stale: boolean;
};

/**
 * 예약 줄에 덧붙이는 "업체명·출고예상일"(2026-12-18) — 앱 DB 표식(it_stock_reserve_marks)에만 있고 구글시트엔 없습니다.
 * 서버(page.tsx)가 lib/stockReserve/dueAttach.ts 로 채움. 시트 예약자가 비었거나 표식 이름이 다르면 값은 빈 글자(— 로 보임).
 * 지남 계산은 서버가 그릴 때 한국 날짜로 해서 넘김(브라우저 시계를 안 씀).
 */
export type ReserveDueMark = {
  /** 업체명('' = 안 적음) */
  client: string;
  /** 출고예상일 'YYYY-MM-DD'('' = 안 적음) */
  due: string;
  /** none = 날짜 없음 · overdue = 지남 · today = 오늘 · later = 앞으로 */
  state: 'none' | 'overdue' | 'today' | 'later';
  /** 지난 날 수(overdue 일 때만 1 이상, 그 밖 null) */
  days: number | null;
  /** 마지막으로 고친 사람 · 때(표시용, 없으면 '') */
  by: string;
  at: string;
  /** 고치기가 "그 사이 바뀌었나"를 보려고 쓰는 표식 줄의 updated_at 글자 그대로('' = 표식 줄 없음) */
  seenUpdatedAt: string;
};

/** 앱 안에서 쓰는 자산 형태 (camelCase) */
export type Asset = {
  assetId: string;
  category: string;
  brand: string;
  model: string;
  cpu: string;
  spec: string;
  // 시트 B열("사양(PC라벨)"/"사양") 원문 — 카테고리 구분 없이 전부 채워짐. 표에서는 이 값을
  // cpu/ram/storage를 이어붙인 긴 문구 대신 간략 사양으로 보여줍니다.
  specLabel: string;
  ram: string;
  storage: string;
  screen: string;
  location: string;
  status: string;
  history: string;
  isNew: boolean;
  malicious: boolean;
  serialNo: string;
  // 데스크탑/노트북에만 parseGubunAndSpec_로 채워짐 (구분값 원문 그대로 두 필드). Supabase엔
  // 대응 컬럼이 없어서 rowToAsset은 빈 문자열로 채웁니다 — filterAssets/countExcluding이
  // it[dimension]을 항상 string으로 가정하므로 다른 필드들처럼 옵셔널이 아닌 빈 문자열로 둡니다.
  cpuType: string;
  gubunCode: string;
  // 기타주변기기 시트 자체의 "품목" 컬럼(나스/마우스/키보드 등 세부 항목명) — 다른 카테고리는
  // 그 컬럼이 카테고리명 고정값이라 의미가 없어서 기타주변기기에만 채웁니다.
  subItem: string;
  // 예약 기능은 지금 구글시트 소스에서만 씁니다 (Supabase it_assets엔 대응 컬럼이 없어서
  // 옵셔널로 둡니다 — rowToAsset/assetToRow는 안 건드려도 됨).
  reservedBy?: string;
  reservedAt?: string;
  // 자산 상세 팝업 전용 표시 필드 — 구글시트엔 이미 있는 컬럼이지만 지금까지 안 읽던
  // 것들. 필터링/검색엔 안 쓰고 순수 표시용이라, reservedBy/reservedAt과 동일하게
  // 옵셔널로 둡니다(시드/엑셀 등 다른 Asset 생성 지점을 전부 손 안 대도 되게).
  vendor?: string; // 구입처
  purchasePrice?: string; // 구매단가
  clientName?: string; // 업체명
  endDate?: string; // 종료일
  overhaulDate?: string; // 오버홀날짜
  manager?: string; // 담당자
  os?: string;
  motherboard?: string; // 메인보드
  gpu?: string; // 그래픽카드
  ssd?: string; // SSD 원문(storage는 SSD/HDD 합친 값)
  hdd?: string; // HDD 원문
  power?: string; // POWER
  caseName?: string; // 케이스
  usageClass?: string; // 용도구분 원문(예: "2.사무용") — spec(분류값)과는 다른 시트 원문
  /**
   * "수리 보냄"(입고 대장 `수리입고예정 · 입고대기`) — 서버(page·홈 카드·현황판)가 attachRepairPending 으로 채웁니다.
   * 시트에 없는 칸이라 옵셔널 — 안 채운 곳(서버 액션·시트 쓰기·영업웹 창구)은 예전과 똑같이 돕니다.
   * **영업웹 창구(lib/stockExport/*)·앱 DB 담기(importFromSheets)·엑셀은 칸 이름을 적어 옮겨 담으므로 저절로 안 나갑니다.**
   */
  repairPending?: RepairPendingMark;
  /** 예약 줄의 업체명·출고예상일(예약자가 있을 때만, 서버가 채움). 영업웹 창구·앱 DB 담기·엑셀은 칸 이름을 적어 옮겨 담아 저절로 안 나갑니다. */
  reserveDue?: ReserveDueMark;
  /**
   * 구글시트에서 읽은 **실제 줄 번호**(머리줄이 1행이라 2부터). 시트 모드의 `parseTabValues` 만 채웁니다.
   *
   * 왜 필요한가: **같은 자산번호가 두 줄 이상**일 때 "어느 줄"인지 가리키는 유일한 값입니다.
   * 쓰기용 색인(`rowByAssetId`)은 번호마다 한 줄만 기억해 중복을 못 가립니다 —
   * 그래서 자산번호 바꾸기(`lib/inventory/assetIdChange.ts`)는 번호가 아니라 **이 줄 번호로** 줄을 지정해 읽고 확인합니다.
   *
   * 시트에 없는 칸이라 옵셔널 — Supabase 모드·엑셀·영업웹 창구(`lib/stockExport/*`)·앱 DB 담기(`importFromSheets`)는
   * 칸 이름을 적어 옮겨 담으므로 저절로 안 나갑니다.
   */
  sheetRow?: number;
};

/** Supabase `it_assets` 테이블 행 (snake_case) */
export type AssetRow = {
  asset_id: string;
  category: string;
  brand: string;
  model: string;
  cpu: string;
  spec: string;
  ram: string;
  storage: string;
  screen: string;
  location: string;
  status: string;
  history: string;
  is_new: boolean;
  malicious: boolean;
  serial_no: string;
};

export function rowToAsset(row: AssetRow): Asset {
  return {
    assetId: row.asset_id,
    category: row.category,
    brand: row.brand,
    model: row.model,
    cpu: row.cpu,
    spec: row.spec,
    ram: row.ram,
    storage: row.storage,
    screen: row.screen,
    location: row.location,
    status: row.status,
    history: row.history,
    isNew: row.is_new,
    malicious: row.malicious,
    serialNo: row.serial_no,
    specLabel: '',
    cpuType: '',
    gubunCode: '',
    subItem: '',
    vendor: '',
    purchasePrice: '',
    clientName: '',
    endDate: '',
    overhaulDate: '',
    manager: '',
    os: '',
    motherboard: '',
    gpu: '',
    power: '',
    caseName: '',
    usageClass: '',
  };
}

export function assetToRow(asset: Asset): AssetRow {
  return {
    asset_id: asset.assetId,
    category: asset.category,
    brand: asset.brand,
    model: asset.model,
    cpu: asset.cpu,
    spec: asset.spec,
    ram: asset.ram,
    storage: asset.storage,
    screen: asset.screen,
    location: asset.location,
    status: asset.status,
    history: asset.history,
    is_new: asset.isNew,
    malicious: asset.malicious,
    serial_no: asset.serialNo,
  };
}
