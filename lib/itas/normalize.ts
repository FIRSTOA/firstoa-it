/**
 * ITAS 정규화 — 순수(import 는 rules·types 만, Node 로 바로 시험 가능). 설계 「①' 읽기만」 J14·J16·K4·K15·①'-6.
 * 앱 줄(ItasFeedRow)·시트 줄(ItasSheetRow) → 표 it_itas_tickets 칸 값. 넣기 전에 자름(symptom 4000·summary 120·사진 12장·열쇠 200 —
 * 한도를 넘으면 23514 로 묶음째 실패). 글 안의 \u0000(Postgres 글자 칸이 거절)은 지움.
 * hash 입력(키 정렬 JSON)만 만듦 — sha256 은 importer(node:crypto).
 *
 * ② CS 창구(설계 docs/tasks/2026-12-10-itas-window.md §5): 창구 줄(ItasWindowRow) → 칸 값(ticketFromWindow),
 * 처리 칸 합치기(mergeKnownHandling — null = 모름 M12 · 키 조회 70분 우선 M13 · stale M14), 내용 칸 믿는 순서(mergeContent — M46),
 * 창구 줄 hash 입력(windowHashInput), 저장된 cs_handling 읽기(storedCsHandlingOf — 화면 쪽 work.ts 도 이것으로).
 */
import { csDoneOf, maskPhones } from './rules';
import type { CsHandling, ItasFeedRow, ItasSheetRow, ItasWindowRow, SheetHandling, StoredCsHandling, WindowHandling } from './types';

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

// ───────── ② CS 창구 줄(설계 2026-12-10 §5) ─────────

/** 연락처·주소 칸(M46 — 창구 원격 탭 줄의 가린 연락처는 안 씀: 앱 > 누적 시트 원문만) */
export const CONTACT_COLS = ['address', 'receiver_name', 'receiver_phone'] as const;

/** 누적 시트 열쇠 중 순번 꼴(숫자만)인가 — 창구 키 조회에 그대로 물어볼 수 있는 것(M28 — h<지문> 꼴은 안 물음) */
export function isSeqSheetKey(key: string | null | undefined): boolean {
  return typeof key === 'string' && /^sheet:\d{4}-(0[1-9]|1[0-2]):[0-9]{1,20}$/.test(key);
}

const WINDOW_NULLABLE = ['handler', 'result', 'handled', 'start', 'end', 'extraCount', 'linked'] as const;

function strOf(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

/** 빈 저장 값(처음 보는 접수 — 전부 모름) */
export function emptyStoredCsHandling(): StoredCsHandling {
  return {
    handler: null,
    result: null,
    handled: null,
    start: null,
    end: null,
    extraCount: null,
    linked: null,
    csTransferAt: '',
    csTransferBy: '',
    sheetState: '',
    _freshAt: null,
    _stale: false,
    _open: null,
    _h: '',
  };
}

/**
 * 접수 표 cs_handling jsonb → StoredCsHandling(types.ts 맨 위 "jsonb 안 약속"). 읽기는 이 함수 한 곳.
 * 글자가 아니면 null(= 모름). 'direct' 길이 쓴 줄(아홉 칸 모두 글자)도 그대로 읽힘 — 그 줄엔 _open 이 없어 null.
 */
export function storedCsHandlingOf(v: unknown): StoredCsHandling {
  const o = isObj(v) ? v : {};
  const out = emptyStoredCsHandling();
  for (const f of WINDOW_NULLABLE) out[f] = typeof o[f] === 'string' ? (o[f] as string) : null;
  out.csTransferAt = strOf(o.csTransferAt);
  out.csTransferBy = strOf(o.csTransferBy);
  out.sheetState = strOf(o.sheetState);
  out._freshAt = typeof o._freshAt === 'string' && Number.isFinite(Date.parse(o._freshAt)) ? o._freshAt : null;
  out._stale = o._stale === true;
  out._open = typeof o._open === 'boolean' ? o._open : null;
  out._h = strOf(o._h);
  return out;
}

/** cs_handling 에 쓸 jsonb 값(칸 순서 고정 — null 그대로) */
export function storedCsHandlingJson(s: StoredCsHandling): Record<string, unknown> {
  return {
    handler: s.handler,
    result: s.result,
    handled: s.handled,
    start: s.start,
    end: s.end,
    extraCount: s.extraCount,
    linked: s.linked,
    csTransferAt: s.csTransferAt,
    csTransferBy: s.csTransferBy,
    sheetState: s.sheetState,
    _freshAt: s._freshAt,
    _stale: s._stale,
    _open: s._open,
    _h: s._h,
  };
}

/**
 * CS 쪽 끝남(M11) — 저장된 cs_handling 에 창구의 _open 이 있으면 (!_open 또는 누적 시트 처리여부가 끝난 꼴),
 * 없으면('direct' 길 줄·시트만 줄) 예전 규칙 csDoneOf 그대로.
 */
export function csDoneStored(
  csState: string | null | undefined,
  csHandling: unknown,
  sheetHandling: Partial<SheetHandling> | null | undefined,
): boolean {
  const s = storedCsHandlingOf(csHandling);
  if (s._open !== null) return !s._open || csDoneOf('', null, sheetHandling);
  return csDoneOf(csState, { result: s.result ?? '', end: s.end ?? '' }, sheetHandling);
}

/** 창구에서 받은 CS 쪽 상태 한 벌 — sheetState·open 이 null 이면 저장된 값 유지(R2 current 처럼 처리 칸만 온 경우) */
export type CsSnapshotIn = { handling: WindowHandling; sheetState: string | null; open: boolean | null };

/**
 * M12·M13·M14 — 저장된 처리 칸 + 새로 받은 값 → 다음 저장 값.
 *  - 키 조회이고 stale 아님(바로 읽은 값): 받은 값이 이김(null 칸만 저장 값 유지), _freshAt = 지금, _stale = false
 *  - 그 밖(목록·stale 키 조회)인데 _freshAt 이 freshMs 안: 저장 값 유지(모름 칸만 받은 값으로 채움) → keptFresh = true
 *  - 그 밖: 받은 값(null 칸은 저장 값 유지 — 모름으로 지우지 않음). stale 키 조회면 _stale = true
 * csTransferAt·csTransferBy 는 늘 받은 값(앱 meta 원문 — 신선도와 무관).
 */
export function mergeKnownHandling(
  stored: StoredCsHandling | null,
  incoming: CsSnapshotIn,
  o: { fromKey: boolean; stale: boolean; nowIso: string; freshMs: number },
): { next: StoredCsHandling; keptFresh: boolean } {
  const s = stored ?? emptyStoredCsHandling();
  const live = o.fromKey && !o.stale;
  const age = s._freshAt ? Date.parse(o.nowIso) - Date.parse(s._freshAt) : Number.POSITIVE_INFINITY;
  const fresh = s._freshAt !== null && Number.isFinite(age) && age < o.freshMs;
  const next: StoredCsHandling = { ...s, csTransferAt: incoming.handling.csTransferAt, csTransferBy: incoming.handling.csTransferBy };
  if (!live && fresh) {
    for (const f of WINDOW_NULLABLE) if (s[f] === null && incoming.handling[f] !== null) next[f] = incoming.handling[f];
    if (next._open === null && incoming.open !== null) next._open = incoming.open;
    return { next, keptFresh: true };
  }
  for (const f of WINDOW_NULLABLE) next[f] = incoming.handling[f] !== null ? incoming.handling[f] : s[f];
  if (incoming.sheetState !== null) next.sheetState = incoming.sheetState;
  if (incoming.open !== null) next._open = incoming.open;
  if (live) {
    next._freshAt = o.nowIso;
    next._stale = false;
  } else if (o.fromKey) {
    next._stale = true;
  }
  return { next, keptFresh: false };
}

/** 창구 줄 → 우리가 쓰는 칸(접수 쪽). sheet 줄은 notes(원격 탭 특이사항 — K2 와 같은 까닭)·사진을 안 씀 */
export type WindowCols = {
  via: 'feed';
  received_at: string;
  receipt_date: string;
  cs_type: string;
  hanjo: string;
  paid: string;
  notes: string;
  photos: string[];
  photo_count: number;
  cs_state: string;
  cs_sheet_row: number | null;
};

export type WindowTicket = {
  kind: 'app' | 'sheet';
  key: string;
  /** 앱 줄: CS 가 이은 원격 탭 줄 열쇠(M18 — sheet{month,seq}), 시트 줄: null */
  linkedSheetKey: string | null;
  /** 시트 줄 지문 재료(누적 시트 sheetFp 와 같은 모양 — 월 'YYYY-MM'·접수일·시각(00:00 = 빈칸)·접수자·상호). 앱 줄 null */
  fpParts: { month: string; date: string; time: string; author: string; vendor: string } | null;
  app: WindowCols;
  /** 시트 줄은 연락처·주소 '' (가린 값 — M46) */
  content: ContentCols;
  snapshot: CsSnapshotIn;
  stale: boolean;
  deleted: boolean;
};

/** 창구 처리 칸 글자 정리(길이 자름·\u0000 지움, null 은 그대로) — 목록·키 조회·R2 current 모두 이것으로 */
export function cleanWindowHandling(h: WindowHandling): WindowHandling {
  const keep = (v: string | null, max: number, multi = false): string | null => (v === null ? null : multi ? clean(v, max) : line(v, max));
  return {
    handler: keep(h.handler, 100),
    result: keep(h.result, 100),
    handled: keep(h.handled, 4000, true),
    start: keep(h.start, 20),
    end: keep(h.end, 20),
    extraCount: keep(h.extraCount, 20),
    linked: keep(h.linked, 50),
    csTransferAt: line(h.csTransferAt, 50),
    csTransferBy: line(h.csTransferBy, 100),
  };
}

/** 창구 줄 → 칸 값. 열쇠 꼴이 안 맞으면 null(그 줄만 건너뜀 — feedRow.parseWindowRow 가 이미 거름) */
export function ticketFromWindow(row: ItasWindowRow): WindowTicket | null {
  const isApp = row.kind === 'app';
  if (isApp ? !row.key.startsWith('app:') : !row.key.startsWith('sheet:')) return null;
  if (row.key.length > MAX_KEY) return null;
  let linkedSheetKey: string | null = null;
  if (isApp && row.sheet) {
    const k = `sheet:${row.sheet.month.trim()}:${row.sheet.seq.trim()}`;
    if (/^sheet:\d{4}-(0[1-9]|1[0-2]):[^\s,]{1,60}$/.test(k) && k.length <= MAX_KEY) linkedSheetKey = k;
  }
  let fpParts: WindowTicket['fpParts'] = null;
  if (!isApp) {
    const fromSheet = row.sheet && /^\d{4}-(0[1-9]|1[0-2])$/.test(row.sheet.month.trim()) ? row.sheet.month.trim() : '';
    const fromKey = /^sheet:(\d{4}-(0[1-9]|1[0-2])):/.exec(row.key)?.[1] ?? '';
    const hm = kstHm(row.receivedAt);
    fpParts = { month: fromSheet || fromKey, date: row.receiptDate, time: hm === '00:00' ? '' : hm, author: row.author, vendor: row.vendor };
  }
  const photos = isApp ? row.photos.slice(0, MAX_PHOTOS) : [];
  const handling = cleanWindowHandling(row.handling);
  return {
    kind: row.kind,
    key: row.key,
    linkedSheetKey,
    fpParts,
    app: {
      via: 'feed',
      received_at: row.receivedAt,
      receipt_date: row.receiptDate,
      // 창구가 준 접수 종류 원문('IT'·'원격이관' 등). 안 주거나 빈 값이면 예전 그대로(앱 'IT' / 시트 '')
      cs_type: line(row.type, 50) || (isApp ? 'IT' : ''),
      hanjo: line(row.hanjo, 100),
      paid: line(row.paid, 50),
      notes: isApp ? clean(row.notes, 4000) : '',
      photos,
      photo_count: photos.length,
      cs_state: line(row.state, 100),
      cs_sheet_row: row.sheet?.row ?? null,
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
      address: isApp ? line(row.address, 500) : '',
      receiver_name: isApp ? line(row.receiverName, 100) : '',
      receiver_phone: isApp ? line(row.receiverPhone, 100) : '',
    },
    snapshot: { handling, sheetState: row.sheet ? line(row.sheet.state, 100) : '', open: row.open },
    stale: row.stale,
    deleted: row.deleted,
  };
}

/**
 * M46 — 내용 칸 믿는 순서: 앱 > 창구 원격 탭 > 누적 시트(칸마다, 위가 비었을 때만 아래).
 * 연락처·주소는 앱 > 누적 시트(원격 탭 줄 값은 안 씀 — 가린 값).
 */
export function mergeContent(app: ContentCols | null, windowSheet: ContentCols | null, ledger: ContentCols | null): ContentCols {
  const out = {} as ContentCols;
  const contact = new Set<string>(CONTACT_COLS);
  for (const c of CONTENT_COLS) {
    const a = app?.[c] ?? '';
    const w = contact.has(c) ? '' : (windowSheet?.[c] ?? '');
    const l = ledger?.[c] ?? '';
    out[c] = a !== '' ? a : w !== '' ? w : l;
  }
  return out;
}

/** 내용 칸 중 연락처·주소를 뺀 것(창구 원격 탭 줄을 쓸 때) */
export function withoutContacts(c: Partial<ContentCols>): Partial<ContentCols> {
  const out: Partial<ContentCols> = { ...c };
  for (const k of CONTACT_COLS) delete out[k];
  return out;
}

/**
 * 창구 줄 hash 입력(키 정렬 JSON) — 우리가 쓰는 값 전부(합친 뒤 처리 칸 — M13). _freshAt·_h 는 뺌(같은 값을 다시 받아도 안 씀).
 * app 은 신선도로 유지한 값(keptFresh 면 저장된 cs_state·hanjo·cs_sheet_row)을 넣어 부름.
 */
export function windowHashInput(
  t: Pick<WindowTicket, 'kind' | 'key' | 'linkedSheetKey' | 'content' | 'deleted'> & { app: WindowCols },
  next: StoredCsHandling,
): string {
  const cs: Record<string, unknown> = storedCsHandlingJson(next);
  delete cs._freshAt;
  delete cs._h;
  return stableStringify({ v: 'w1', kind: t.kind, key: t.key, linked: t.linkedSheetKey, app: t.app, content: t.content, deleted: t.deleted, cs });
}
