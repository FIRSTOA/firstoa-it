/**
 * CS 앱 접수 표(service_receptions) 한 줄 → R1 모양(ItasFeedRow) — 순수(import 는 타입만). 설계 「①' 읽기만」 J1·J3·J4.
 * 이 파일을 import 하는 곳은 lib/itas/source.ts 하나(J1). CS 창구(R1)가 생기면 source.ts 만 바꾸고 이 파일은 지움.
 * 나머지(normalize·importer·listQuery·화면)는 ItasFeedRow 만 앎.
 *
 * 읽는 칸 = CS_SELECT 한 곳(J4). report_text(카톡 글 — 전화가 섞임)·keyman_info(키맨 연락처)·remote_meta 통째는 안 읽음.
 * 이 파일은 읽기 모양만 다룸 — 네트워크 호출 없음.
 */
import type { CsHandling, ItasFeedRow } from './types';

/**
 * PostgREST select 값(J4). json 경로는 별명:remote_meta->>열쇠 로 골라 읽음(remote_meta 안의 다른 열쇠는 안 받음).
 * 칸을 더하거나 빼면 §8 R0 알림(CS 에 "읽는 칸 목록")도 같이 고칠 것.
 */
export const CS_SELECT = [
  'id',
  'created_at',
  'receipt_date',
  'author',
  'route',
  'type',
  'vendor',
  'lease_no',
  'asset_no',
  'serial',
  'model',
  'grade',
  'region',
  'title',
  'symptom',
  'paid',
  'notes',
  'status',
  'deleted',
  'address',
  'receiver_name',
  'receiver_phone',
  'photos',
  'sheet_row',
  'hanjo:remote_meta->>hanjo',
  'h_handler:remote_meta->>handler',
  'h_result:remote_meta->>result',
  'h_handled:remote_meta->>handled',
  'h_start:remote_meta->>start',
  'h_end:remote_meta->>end',
  'h_extra:remote_meta->>extraCount',
  'h_linked:remote_meta->>linked',
  'h_cs_at:remote_meta->>csTransferAt',
  'h_cs_by:remote_meta->>csTransferBy',
].join(',');

/** CS 접수 id 꼴(uuid·숫자·짧은 글자) — 열쇠·id=in.(…) 에 넣을 수 있는 것만 */
export const CS_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * CS IT 탭과 같은 판정(J3): 종류 'IT' 또는 (종류 '원격이관' 이고 한조처리에 'IT' 글자).
 * CS 엣지 `hanjo.includes("IT") ? "IT" : "원격이관"` 과 같게 대소문자 그대로 includes.
 */
export function isItTab(type: string, hanjo: string): boolean {
  const t = (type ?? '').trim();
  if (t === 'IT') return true;
  return t === '원격이관' && (hanjo ?? '').includes('IT');
}

type Raw = Record<string, unknown>;

function isObj(v: unknown): v is Raw {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** 글자 칸 — 글자·숫자·참거짓만 글자로, 나머지(객체 등)는 '' */
function text(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return '';
}

/** CS 접수 id(글자 또는 숫자) — 꼴이 아니면 '' */
export function csIdOf(raw: unknown): string {
  if (!isObj(raw)) return '';
  const v = raw.id;
  const s = typeof v === 'number' && Number.isInteger(v) ? String(v) : typeof v === 'string' ? v.trim() : '';
  return CS_ID_PATTERN.test(s) ? s : '';
}

function ymdKst(ms: number): string {
  return new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);
}

function validYmd(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** 사진 칸: 주소 글자 배열 또는 {url|src|publicUrl} 객체 배열 — http(s) 주소만 */
function photoList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const p of v) {
    let s = '';
    if (typeof p === 'string') s = p;
    else if (isObj(p)) s = text(p.url) || text(p.src) || text(p.publicUrl);
    s = s.trim();
    if (/^https?:\/\//i.test(s) && s.length <= 2000) out.push(s);
  }
  return out;
}

/**
 * CS 표 한 줄 → ItasFeedRow. 모양이 안 맞으면 null(그 줄만 건너뜀 — counts.badShape).
 * 필수 = id(꼴)·created_at(시각으로 읽힘). 나머지 칸은 없거나 글자가 아니면 ''.
 */
export function feedRowFromCs(raw: unknown): ItasFeedRow | null {
  if (!isObj(raw)) return null;
  const id = csIdOf(raw);
  if (!id) return null;
  const createdText = text(raw.created_at);
  const createdMs = createdText ? Date.parse(createdText) : NaN;
  if (!Number.isFinite(createdMs)) return null;
  const receivedAt = new Date(createdMs).toISOString();
  const rd = text(raw.receipt_date).slice(0, 10);
  const receiptDate = validYmd(rd) ? rd : ymdKst(createdMs);

  const csType = text(raw.type).trim();
  const hanjo = text(raw.hanjo);
  const handling: CsHandling = {
    handler: text(raw.h_handler),
    result: text(raw.h_result),
    handled: text(raw.h_handled),
    start: text(raw.h_start),
    end: text(raw.h_end),
    extraCount: text(raw.h_extra),
    linked: text(raw.h_linked),
    csTransferAt: text(raw.h_cs_at),
    csTransferBy: text(raw.h_cs_by),
  };
  const sheetRowNum = typeof raw.sheet_row === 'number' ? raw.sheet_row : Number(text(raw.sheet_row) || NaN);
  const sheetRow = Number.isInteger(sheetRowNum) && sheetRowNum > 0 && sheetRowNum < 2_147_483_647 ? sheetRowNum : null;
  const deleted = raw.deleted === true || raw.deleted === 'true';

  return {
    key: `app:${id}`,
    kind: 'app',
    type: isItTab(csType, hanjo) ? 'IT' : csType,
    deleted,
    receivedAt,
    receiptDate,
    author: text(raw.author),
    route: text(raw.route),
    vendor: text(raw.vendor),
    leaseNo: text(raw.lease_no),
    assetNo: text(raw.asset_no),
    serial: text(raw.serial),
    model: text(raw.model),
    item: '', // CS 표에 없는 칸(R1 이 줌)
    grade: text(raw.grade),
    region: text(raw.region),
    title: text(raw.title),
    symptom: text(raw.symptom),
    address: text(raw.address),
    receiverName: text(raw.receiver_name),
    receiverPhone: text(raw.receiver_phone),
    paid: text(raw.paid),
    notes: text(raw.notes),
    photos: photoList(raw.photos),
    hanjo,
    state: text(raw.status),
    handling,
    sheet: sheetRow !== null ? { month: '', seq: '', row: sheetRow } : null,
  };
}
