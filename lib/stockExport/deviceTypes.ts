/**
 * 영업웹 기기 상세 사양 창구(GET /api/export/it-stock/device) — 타입·상수만(실행 코드 없음).
 * 설계 docs/tasks/2026-12-10-it-device-spec-export.md DV1~DV18 · §2.
 *
 * **여기 타입에 칸을 만들지 말 것**(설계 §2-1 안 보내는 칸): 시리얼·업체명·종료일·위치·구입처·매입가·담당자(작업자)·비고(history)·
 * 예약자·예약일·오버홀 원문·DB id·취소 칸. 칸을 더하는 건 it-device/1 그대로, 빼거나 뜻을 바꾸면 'it-device/2' + 영업웹에 먼저.
 */
export const DEVICE_EXPORT_SCHEMA = 'it-device/1' as const;
/** DV16 — 이 창구만 끄기(false 로 커밋 → 503 not_configured) */
export const DEVICE_EXPORT_ENABLED = true;
/** DV11·Q1 — 오버홀 기록 시리얼이 IT재고와 다를 때: 'blank' = 사양 칸 비움(추천), 'warn' = 그대로 + 경고 */
export const DEVICE_SERIAL_MISMATCH: 'blank' | 'warn' = 'blank';
export const DEVICE_REUSE_MS = 60_000; // DV5
export const DEVICE_MISS_REREAD_MS = 15_000; // DV6
export const DEVICE_RATE_PER_MIN = 120; // DV17
export const DEVICE_TEXT_MAX = 300; // DV14
export const DEVICE_ASSET_ID_MAX = 30; // DV4

export const DEVICE_CATEGORIES = ['노트북', '데스크탑', '모니터', '빔프로젝트', '기타주변기기'] as const;
export type DeviceCategory = (typeof DEVICE_CATEGORIES)[number];

/** 품목마다 IT 에 원래 없는 칸(응답 칸으로 안 만듦) */
export const DEVICE_NOT_TRACKED: Record<DeviceCategory, readonly string[]> = {
  노트북: ['weight'],
  데스크탑: ['cooler'],
  모니터: ['resolution', 'brightness', 'contrast', 'response', 'ports', 'stand', 'accessories'],
  빔프로젝트: [],
  기타주변기기: [],
};

export type DeviceExportDevice = {
  assetId: string;
  category: string;
  status: string;
  brand: string;
  model: string;
  specLabel: string;
  os: string;
  cpu: string;
  mainboard: string;
  memory: string;
  gpu: string;
  ssd: string;
  hdd: string;
  case: string;
  power: string;
  screen: string;
};

export type DeviceExportWarning =
  | 'serial_mismatch' // 오버홀 기록 시리얼 ≠ IT재고 시리얼 → 부품 칸 비움(Q1 추천)
  | 'serial_check_needed' // 같은 경우인데 Q1 = 경고만
  | 'spec_before_return' // 사양 날짜 ≤ 마지막으로 들어온 날(지난 임대 전 기록일 수 있음)
  | 'overhaul_db_unavailable'; // 앱 DB 를 못 읽어 IT재고 시트 상세 사양만 봄

export type DeviceSpecFrom = 'overhaul' | 'sheet' | 'none';
/** 영업웹이 복사·견적 넣기를 막을지 정하는 값 — ok = 사양 있음, mismatch = 시리얼이 달라 비움, none = 그 밖 */
export type DeviceSpecStatus = 'ok' | 'mismatch' | 'none';

export type DeviceExportCore = {
  device: DeviceExportDevice;
  specStatus: DeviceSpecStatus;
  specFrom: DeviceSpecFrom;
  specAt: string | null; // 'YYYY-MM-DD'
  warnings: DeviceExportWarning[];
  notTracked: string[];
};

export type DeviceExportOk = DeviceExportCore & {
  ok: true;
  schema: typeof DEVICE_EXPORT_SCHEMA;
  readAt: string; // IT재고 시트를 실제로 읽은 시각(ISO) — 재사용이면 그 전 시각
  servedAt: string;
  reused: boolean;
};

export type DeviceExportFailCode =
  | 'bad_request'
  | 'unauthorized'
  | 'not_found'
  | 'not_in_stock'
  | 'rate_limited'
  | 'not_configured'
  | 'sheet_unavailable'
  | 'internal';

export type DeviceExportFail = {
  ok: false;
  schema: typeof DEVICE_EXPORT_SCHEMA;
  code: DeviceExportFailCode;
  message: string; // 쉬운 말 한 줄(값 없음)
  field?: 'assetId' | 'category' | 'method';
  status?: string; // not_in_stock 일 때 지금 상태(예 '임대중')
  retryAfterSec?: number;
};

/** 앱 DB 오버홀 기록 — 좁은 모양(작업자·저장한 사람·원문·거울 칸은 읽지도 않음). serialRaw 는 같은 PC 확인에만 쓰고 응답엔 없음 */
export type DeviceOverhaulRecord = {
  overhaulDate: string | null;
  os: string;
  cpu: string;
  board: string;
  memory: string;
  gpu: string;
  ssd: string;
  hdd: string;
  power: string;
  caseName: string;
  serialRaw: string;
  createdAt: string;
};
