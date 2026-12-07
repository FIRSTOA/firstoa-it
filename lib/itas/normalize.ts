/**
 * ITAS 정규화 — 순수(import 는 rules·types 만, Node 로 바로 시험 가능). 설계 「①' 읽기만」 J14·J16·K4·K15·①'-6.
 * 앱 줄(ItasFeedRow)·시트 줄(ItasSheetRow) → 표 it_itas_tickets 칸 값. 넣기 전에 자름(symptom 4000·summary 120·사진 12장·열쇠 200 —
 * 한도를 넘으면 23514 로 묶음째 실패). 글 안의 \u0000(Postgres 글자 칸이 거절)은 지움.
 * hash 입력(키 정렬 JSON)만 만듦 — sha256 은 importer(node:crypto).
 */
import { maskPhones } from './rules';
import type { CsHandling, ItasFeedRow, ItasSheetRow, SheetHandling } from './types';

// ───────── 날짜(한국 시간) ─────────

/** 한국 날짜 'YYYY-MM-DD' */
export function kstYmd(ms: number): string {
  return new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);
}

/** ISO 시각 → 한국 'HH:mm'(못 읽으면 '') */
export function kstHm(iso: string | null | undefined): string {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + 9 * 3600_000).toISOString().slice(11, 16);
}

/** ISO 시각 → 한국 'YYYY-MM-DD'(못 읽으면 '') */
export function kstYmdOf(iso: string | null | undefined): string {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) ? kstYmd(ms) : '';
}

export function shiftYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** 오늘(한국 'YYYY-MM-DD')부터 거슬러 n 달의 월 칸 값 'YYMM'(이번 달 먼저) */
export function recentMonths(todayYmd: string, n: number): string[] {
  const [y, m] = todayYmd.split('-').map(Number);
  const out: string[] = [];
  for (let i = 0; i < n; i += 1) {
    const dt = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${String(dt.getUTCFullYear()).slice(2)}${String(dt.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

/** 월 칸 'YYMM' → 시트 열쇠의 'YYYY-MM' */
export function monthOfYymm(yymm: string): string {
  return /^\d{4}$/.test(yymm) ? `20${yymm.slice(0, 2)}-${yymm.slice(2)}` : '';
}

/**
 * 합치기 규칙(link.ts)에 넣을 접수 시각 'HH:mm'. 앱 = created_at 한국 시각,
 * 시트만 줄 = 접수일+시각(시각이 없던 줄은 00:00 으로 저장했으므로 00:00 = 모름 → '').
 */
export function linkTimeOf(side: 'app' | 'sheet', receivedAt: string | null | undefined): string {
  const hm = kstHm(receivedAt);
  if (side === 'sheet' && hm === '00:00') return '';
  return hm;
}

// ───────── 글자 정리 ─────────

/** \u0000 지우고 앞뒤 공백 자르고 max 자까지(글자 수 = 코드 포인트 — Postgres char_length 와 같은 셈) */
export function clean(v: string | null | undefined, max: number): string {
  const s = (v ?? '').replace(/\u0000/g, '').trim();
  const chars = Array.from(s);
  return chars.length > max ? chars.slice(0, max).join('').trimEnd() : s;
}

/** 한 줄 칸 — 줄바꿈·여러 공백을 한 칸으로 */
function line(v: string | null | undefined, max: number): string {
  return clean((v ?? '').replace(/\s+/g, ' '), max);
}

/** 목록 한 줄(J16) — 제목, 없으면 증상 첫 줄 → 전화 꼴 가림 → 80자 */
export function summaryOf(title: string, symptom: string): string {
  const t = (title ?? '').replace(/\u0000/g, '').trim();
  const firstLine = (symptom ?? '')
    .replace(/\u0000/g, '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .find((s) => s !== '');
  const base = (t || firstLine || '').replace(/\s+/g, ' ');
  return clean(maskPhones(base), 80);
}

// ───────── 칸 나누기 ─────────

/** 내용 칸(K15 — 앱 먼저, 빈 칸만 시트). summary 는 따로(summaryOf) */
export const CONTENT_COLS = [
  'vendor',
  'lease_no',
  'asset_no',
  'serial',
  'model',
  'item',
  'grade',
  'region',
  'title',
  'symptom',
  'cs_author',
  'route',
  'address',
  'receiver_name',
  'receiver_phone',
] as const;
export type ContentCol = (typeof CONTENT_COLS)[number];
export type ContentCols = Record<ContentCol, string>;

/** 앱 쪽 칸(시트만 줄은 기본값) */
export type AppCols = {
  app_key: string;
  via: 'direct' | 'feed';
  received_at: string;
  receipt_date: string;
  cs_type: string;
  hanjo: string;
  paid: string;
  notes: string;
  photos: string[];
  photo_count: number;
  cs_state: string;
  cs_handling: CsHandling;
  cs_sheet_row: number | null;
  cs_deleted: boolean;
  cs_not_it: boolean;
};
export const APP_COLS: readonly (keyof AppCols)[] = [
  'app_key',
  'via',
  'received_at',
  'receipt_date',
  'cs_type',
  'hanjo',
  'paid',
  'notes',
  'photos',
  'photo_count',
  'cs_state',
  'cs_handling',
  'cs_sheet_row',
  'cs_deleted',
  'cs_not_it',
];

/** 시트 쪽 칸(앱만 줄은 기본값). sheet_hash 는 importer 가 붙임 */
export type SheetCols = {
  sheet_key: string;
  sheet_fp: string;
  sheet_row_no: number | null;
  sheet_handling: SheetHandling;
  sheet_gone: boolean;
};
export const SHEET_COLS: readonly (keyof SheetCols)[] = ['sheet_key', 'sheet_fp', 'sheet_row_no', 'sheet_handling', 'sheet_gone'];

const MAX_PHOTOS = 12;
const MAX_KEY = 200;

function handlingFromApp(h: CsHandling): CsHandling {
  return {
    handler: line(h.handler, 100),
    result: line(h.result, 100),
    handled: clean(h.handled, 4000),
    start: line(h.start, 20),
    end: line(h.end, 20),
    extraCount: line(h.extraCount, 20),
    linked: line(h.linked, 50),
    csTransferAt: line(h.csTransferAt, 50),
    csTransferBy: line(h.csTransferBy, 100),
  };
}

function handlingFromSheet(h: SheetHandling): SheetHandling {
  return { handler: line(h.handler, 100), result: line(h.result, 100), handled: clean(h.handled, 4000) };
}

/** 앱 줄 → 앱 쪽 칸 + 내용 칸. 열쇠가 200자를 넘으면 null(그 줄만 건너뜀) */
export function ticketFromApp(row: ItasFeedRow): { app: AppCols; content: ContentCols } | null {
  if (!row.key.startsWith('app:') || row.key.length > MAX_KEY || row.key.slice(4).trim() === '') return null;
  const photos = row.photos.slice(0, MAX_PHOTOS);
  return {
    app: {
      app_key: row.key,
      via: 'direct',
      received_at: row.receivedAt,
      receipt_date: row.receiptDate,
      cs_type: line(row.type, 50),
      hanjo: line(row.hanjo, 100),
      paid: line(row.paid, 50),
      notes: clean(row.notes, 4000),
      photos,
      photo_count: photos.length,
      cs_state: line(row.state, 100),
      cs_handling: handlingFromApp(row.handling),
      cs_sheet_row: row.sheet?.row ?? null,
      cs_deleted: row.deleted,
      cs_not_it: row.type !== 'IT',
    },
    content: {
      vendor: line(row.vendor, 200),
      lease_no: line(row.leaseNo, 100),
      asset_no: line(row.assetNo, 100),
      serial: line(row.serial, 100),
      model: line(row.model, 200),
      item: line(row.item, 100),
      grade: line(row.grade, 50),
      region: line(row.region, 50),
      title: line(row.title, 300),
      symptom: clean(row.symptom, 4000),
      cs_author: line(row.author, 100),
      route: line(row.route, 100),
      address: line(row.address, 500),
      receiver_name: line(row.receiverName, 100),
      receiver_phone: line(row.receiverPhone, 100),
    },
  };
}

/** 시트 접수일+시각(한국) → ISO. 시각이 없으면 00:00 */
export function sheetReceivedAt(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const hm = /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(time) ? time : '00:00';
  const ms = Date.parse(`${date}T${hm}:00+09:00`);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** 시트 줄 → 시트 쪽 칸 + 내용 칸 + 시트만 줄의 접수 시각·날짜. 열쇠·날짜가 안 맞으면 null */
export function ticketFromSheet(
  row: ItasSheetRow,
): { sheet: SheetCols; content: ContentCols; received_at: string; receipt_date: string } | null {
  if (!row.key.startsWith('sheet:') || row.key.length > MAX_KEY || row.key.slice(6).trim() === '') return null;
  const receivedAt = sheetReceivedAt(row.date, row.time);
  if (!receivedAt) return null;
  return {
    sheet: {
      sheet_key: row.key,
      sheet_fp: clean(row.fp, 100),
      sheet_row_no: Number.isInteger(row.rowNo) && row.rowNo > 0 && row.rowNo < 2_147_483_647 ? row.rowNo : null,
      sheet_handling: handlingFromSheet(row.handling),
      sheet_gone: false,
    },
    content: {
      vendor: line(row.vendor, 200),
      lease_no: '',
      asset_no: line(row.asset, 100),
      serial: line(row.serial, 100),
      model: line(row.model, 200),
      item: line(row.item, 100),
      grade: '',
      region: line(row.region, 50),
      title: '',
      symptom: clean(row.symptom, 4000),
      cs_author: line(row.author, 100),
      route: line(row.route, 100),
      address: line(row.address, 500),
      receiver_name: '',
      receiver_phone: line(row.phone, 100),
    },
    received_at: receivedAt,
    receipt_date: row.date,
  };
}

/** K15 — 칸마다 앱 값, 비었으면 시트 값 */
export function mergedDisplay(app: ContentCols, sheet: ContentCols): ContentCols {
  const out = {} as ContentCols;
  for (const c of CONTENT_COLS) out[c] = (app[c] ?? '') !== '' ? app[c] : (sheet[c] ?? '');
  return out;
}

/** 내용 칸 중 값이 있는 것만(합친 줄을 앱 쪽에서 고칠 때 — 빈 칸은 시트 값을 남김) */
export function filledOnly(c: ContentCols): Partial<ContentCols> {
  const out: Partial<ContentCols> = {};
  for (const k of CONTENT_COLS) if (c[k] !== '') out[k] = c[k];
  return out;
}

/** 내용 칸 중 지금 빈 칸에 시트 값이 있는 것만(합친 줄을 시트 쪽에서 고칠 때 — 앱 값은 안 덮음) */
export function fillEmpty(existing: Partial<ContentCols>, sheet: ContentCols): Partial<ContentCols> {
  const out: Partial<ContentCols> = {};
  for (const k of CONTENT_COLS) if ((existing[k] ?? '') === '' && sheet[k] !== '') out[k] = sheet[k];
  return out;
}

// ───────── hash 입력(J14) ─────────

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** 키를 정렬한 JSON 문자열(키 순서가 달라도 같은 값이면 같은 글) */
export function stableStringify(raw: unknown): string {
  if (Array.isArray(raw)) return `[${raw.map((x) => (x === undefined ? 'null' : stableStringify(x))).join(',')}]`;
  if (isObj(raw)) {
    const keys = Object.keys(raw)
      .filter((k) => raw[k] !== undefined)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(raw[k])}`).join(',')}}`;
  }
  if (typeof raw === 'number' && !Number.isFinite(raw)) return 'null';
  const s = JSON.stringify(raw);
  return s === undefined ? 'null' : s;
}

/** 앱 줄 hash 입력 = FeedRow 전체(키 정렬 JSON) */
export function appHashInput(row: ItasFeedRow): string {
  return stableStringify(row);
}

/** 시트 줄 hash 입력 = K2 칸(열쇠·줄 번호·밀림 표시는 뺌 — 줄 번호는 따로 고침) */
export function sheetHashInput(row: ItasSheetRow): string {
  return stableStringify({
    month: row.month,
    seq: row.seq,
    date: row.date,
    time: row.time,
    vendor: row.vendor,
    region: row.region,
    author: row.author,
    route: row.route,
    asset: row.asset,
    serial: row.serial,
    model: row.model,
    item: row.item,
    symptom: row.symptom,
    phone: row.phone,
    address: row.address,
    handling: row.handling,
  });
}
