/**
 * 영업웹 IT 재고 읽기 창구 — 응답 타입 (설계 docs/tasks/2026-12-09-it-stock-export.md §3).
 * 타입·상수만(실행 코드 없음). 칸을 **더하는 것**은 schema 1 그대로, 칸을 빼거나 뜻을 바꾸면 'it-stock/2' 로 올리고 영업웹에 먼저 알릴 것(S11).
 * 안 보내는 칸(§3-3): 비고·업체명·종료일·예약일·시리얼·위치·구입처·매입가·오버홀 상세(예약자 이름은 사용자 결정으로 reservedBy 로 보냄) — 여기 타입에 칸을 만들지 말 것.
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
  /** 예약한 사람 이름(사람이 적은 글 그대로, 50자까지) — 사용자 결정 2026-12-09. 예약일은 안 보냄 */
  reservedBy: string;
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

/** build.ts 가 만드는 본문 재료(시각 칸 빼고) */
export type StockExportCore = {
  complete: boolean;
  failed: StockExportFailedTab[];
  summary: StockExportSummary;
  devices: StockExportDevice[];
  forecast: StockExportForecast;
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
