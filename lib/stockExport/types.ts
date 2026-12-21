/**
 * 영업웹 IT 재고 읽기 창구 — 응답 타입 (설계 docs/tasks/2026-12-09-it-stock-export.md §3).
 * 타입·상수만(실행 코드 없음). 칸을 **더하는 것**은 schema 1 그대로, 칸을 빼거나 뜻을 바꾸면 'it-stock/2' 로 올리고 영업웹에 먼저 알릴 것(S11).
 * 안 보내는 칸(§3-3): 비고·업체명·종료일·시리얼·위치·구입처·매입가·오버홀 상세 — 여기 타입에 칸을 만들지 말 것.
 * 예약자 이름(reservedBy)은 사용자 결정(2026-12-09), 예약한 날(reservedAt)·어디서 걸었나(reservedVia)는 사용자 결정(2026-12-10 예약 쓰기 창구 Q3)으로 보냄 — 칸 더하기라 schema 1 그대로.
 */

export const STOCK_EXPORT_SCHEMA = 'it-stock/1' as const;

/** 못 읽은 탭(품목 이름) — message 는 밖으로 안 보냄 */
export type StockExportFailedTab = { tab: string; status: number | null; quota: boolean };

export type StockExportSpecParts = { cpu: string; gen: string; ram: string; ssd: string; hdd: string; gpu: string };

/** 기기 줄 — 내부재고(상품화준비중·상품화완료)만 */
export type StockExportDevice = {
  assetId: string;
  category: string;
  status: string;
  bucket: string;
  gubunCode: string;
  cpuType: string;
  specTier: string;
  specLabel: string;
  specParts: StockExportSpecParts | null;
  brand: string;
  model: string;
  screen: string;
  subItem: string;
  isNew: boolean;
  malicious: boolean;
  reserved: boolean;
  /** 예약한 사람 이름(사람이 적은 글 그대로, 50자까지) — 사용자 결정 2026-12-09 */
  reservedBy: string;
  /** 예약한 날 'YYYY-MM-DD'(시트 예약일을 읽은 것 — 예약이 없거나 날짜 꼴이 아니면 null) — 2026-12-10 */
  reservedAt: string | null;
  /** 예약을 어디서 걸었나 — sales(영업웹) · it(IT 화면·시트 직접·예전 예약) · unknown(표식을 못 읽음) · null(예약 없음) — 2026-12-10 */
  reservedVia: 'sales' | 'it' | 'unknown' | null;
  /**
   * 예약 업체명 = 예약 창에 적은 "어디로 나갈 기기인가"(60자) — '' = 안 적었거나 보여 줄 수 없음(지금 예약자와 표식 이름이 다름). 2026-12-21.
   * **이 기기를 지금 쓰고 있는 임대 거래처(clientName)가 아닙니다** — 그 칸은 여전히 안 보냄(§3-3).
   */
  reservedClient: string;
  /**
   * 출고예상일 'YYYY-MM-DD'(나갈 예정 날) — null = 안 적음. 2026-12-21.
   * **예약을 건 날 `reservedAt` 과 다른 값입니다 — 섞지 말 것.**
   */
  reservedDue: string | null;
};

export type StockExportCounts = { total: number; ready: number; preparing: number; reserved: number };

export type StockExportSummary = StockExportCounts & {
  byCategory: (StockExportCounts & { category: string; unreadable: boolean })[];
  byBucket: (StockExportCounts & { category: string; bucket: string })[];
};

/** 영업웹 확인서 id 만 — 업체명·문서번호 없음 */
export type StockExportRef = {
  salesId: string;
  deliveryDate: string | null;
  type: string;
  count: number;
  how: 'assigned' | 'guess' | 'new';
};

export type StockExportForecastOk = {
  ok: true;
  today: string;
  nextBusinessDay: string;
  importedAt: string | null;
  importAgeMin: number | null;
  importStale: boolean;
  warnings: ('direct_ship_unknown' | 'units_unknown' | 'added_lines_unknown')[];
  bands: { total: number; today: number; next: number; later: number };
  categories: {
    category: '데스크탑' | '노트북' | '모니터';
    stock: number;
    sure: number;
    remaining: number;
    /** (더함 2026-12-10) 예약 걸린 내부재고 대수(확인서 배정과 겹치면 한 번만) */
    reserved: number;
    /** (더함) remaining − reserved */
    free: number;
    newPending: number;
    unknown: number;
    unreadable: boolean;
  }[];
  rows: {
    category: string;
    code: string;
    stock: number;
    today: number;
    next: number;
    later: number;
    remaining: number;
    reserved: number;
    free: number;
    newPending: number;
    confirms: StockExportRef[];
  }[];
  unsure: { category: string; label: string; candidates: string[] | null; count: number; remaining: number; reserved: number; free: number; confirms: StockExportRef[] }[];
  newPending: { category: string; code: string | null; label: string; count: number; confirms: StockExportRef[] }[];
  excluded: { label: string; count: number; unit: '건' | '대' }[];
};

export type StockExportForecast = StockExportForecastOk | { ok: false; code: 'no_table' | 'read_failed' };

/**
 * (더함 2026-12-10, 설계 2026-12-10-incoming-forecast IN22) 들어올 예정 = 철수·교체로 회수하는데 아직 IT재고로 안 들어온 기기.
 * **새 칸 하나만 더함 → schema 'it-stock/1' 그대로**(기존 칸은 하나도 안 바뀜). 구분별 숫자·영업 확인서 id·날짜·when 만 — 업체명·문서번호·자산번호·S/N·위치·비고 없음.
 * when: dated = 철수·교체 날짜가 오늘 이후 · late = 날짜가 지났는데(2주 안) 아직 안 들어옴 · nextTime = 반출 보고에 '다음에 회수'로 남김.
 * 들어오면 = free + incoming(구분 줄은 그 구분의 free, 품목은 품목의 free). 들어온 PC 는 오버홀대기(내부재고)로 잡히지만 바로 나갈 수 있는 상태는 아님.
 */
export type StockExportIncomingRef = {
  salesId: string;
  deliveryDate: string | null;
  type: '철수' | '교체';
  count: number;
  when: 'dated' | 'late' | 'nextTime';
};

export type StockExportIncomingOk = {
  ok: true;
  /** reports_unknown = 반출 보고를 못 읽어 분실·고객 보관이 섞였을 수 있음 · report_columns_missing = 반출 보고 칸(SQL 블록 C) 없음 · modes_unknown = 위탁·직송 못 읽음 */
  warnings: ('reports_unknown' | 'report_columns_missing' | 'modes_unknown')[];
  categories: {
    category: '데스크탑' | '노트북' | '모니터';
    /** 들어올 예정 합(구분 모름 포함) */
    incoming: number;
    /** 그중 구분 모름(구분 줄엔 안 들어감) */
    unknown: number;
    /** free + incoming */
    afterIncoming: number;
    unreadable: boolean;
  }[];
  /** 들어올 예정이 있는 구분만 */
  rows: {
    category: string;
    code: string;
    free: number;
    incoming: number;
    afterIncoming: number;
    /** 내부재고·출고 예정이 0인 구분(들어옴만 있음) */
    incomingOnly: boolean;
    confirms: StockExportIncomingRef[];
  }[];
  /** 구분 모름 — 품목별 확인서 */
  unknown: { category: string; count: number; confirms: StockExportIncomingRef[] }[];
};

/** forecast_unavailable = 출고 예정을 못 읽어 들어올 예정도 안 셈(안전하게 숨김) */
export type StockExportIncoming = StockExportIncomingOk | { ok: false; code: 'no_table' | 'read_failed' | 'forecast_unavailable' };

/** build.ts 가 만드는 본문 재료(시각 칸 빼고) */
export type StockExportCore = {
  complete: boolean;
  failed: StockExportFailedTab[];
  summary: StockExportSummary;
  devices: StockExportDevice[];
  forecast: StockExportForecast;
  /** (더함 2026-12-10) 들어올 예정 — 영업웹이 아직 안 읽어도 안 깨짐 */
  incoming: StockExportIncoming;
};

/** 성공 200 본문 */
export type StockExportOk = {
  ok: true;
  schema: typeof STOCK_EXPORT_SCHEMA;
  readAt: string;
  servedAt: string;
  reused: boolean;
  ageSec: number;
  nextFreshAt: string;
} & StockExportCore;

export type StockExportFailCode = 'unauthorized' | 'not_configured' | 'sheet_unavailable' | 'internal';

/** 실패 본문(401·503·500) */
export type StockExportFail = {
  ok: false;
  schema: typeof STOCK_EXPORT_SCHEMA;
  code: StockExportFailCode;
  message: string;
  retryAfterSec?: number;
  failed?: StockExportFailedTab[];
};
