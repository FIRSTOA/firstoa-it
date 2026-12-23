/**
 * CS 창구 응답 읽기 — 순수(import 는 types 만, 네트워크·DB 없음 → Node 로 바로 시험). 설계 docs/tasks/2026-12-10-itas-window.md §4-1·§5-4·§5-5·§6-3, 검사실 C10.
 *  - parseWindowList: R1 목록 { ok, since, openOnly, clipped, truncated, count, rows } → 줄마다 모양 검사(틀린 줄만 건너뜀 = badShape)
 *  - parseWindowKey:  R1 한 건(?key=) — 200 줄 / 404 + mergedInto(시트 열쇠가 앱 접수에 이어짐) / 404(없음·IT 아님) / 그 밖 실패
 *  - parseHandlingReply: R2 응답 → 상태·결과 칸만. **CS 의 error·message·sheetError.message 글은 여기서 버림**(code 만 정리해 남김 — C10)
 *  - describeShape: 첫 연결 진단(M30) — 칸 이름·종류·건수만(값 0)
 *  - normHm: 시각 '9:30' → '09:30'(비교용 — M32)
 * 줄 칸 이름은 CS _shared/itas-bridge.ts ItasFeedRow 그대로(FEED_ROW_KEYS). itasTransfer 는 읽지 않음(이관 요청은 ③).
 * type(접수 종류 원문 — 'IT'·'원격이관' 등)은 읽어 ItasWindowRow.type 으로 담음: 창구는 IT 줄만 주지만 원격 ↔ IT 를 가르려면 종류 글자가 있어야 함.
 *   값을 믿지 않고 글자 칸 규칙(text)만 거쳐 넘김 — DB 칸 길이에 맞춰 자르는 것은 normalize.ts 의 line(…, 50).
 */
import type { HandlingField, ItasWindowRow, WindowHandling } from './types';

type Raw = Record<string, unknown>;

function isObj(v: unknown): v is Raw {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** 글자 칸 — 글자·유한 숫자만 글자로, 나머지는 '' */
function text(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

/** 처리 칸 — 글자·숫자는 글자, null·없음·그 밖은 null(= 모름, M12) */
function handlingValue(v: unknown): string | null {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return null;
}

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_KEY = 200;

function validYmd(s: string): boolean {
  if (!YMD_RE.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

function kstYmdOfMs(ms: number): string {
  return new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);
}

/**
 * 창구 열쇠 꼴(CS parseItasKey 와 같은 기준): 'app:<uuid>' · 'sheet:<YYYY-MM>:<순번>'(순번은 '~'·'h:' 를 담을 수 있음, 60자, 빈칸·쉼표 없음).
 * 맞으면 종류, 아니면 null.
 */
export function windowKeyKind(key: string): 'app' | 'sheet' | null {
  if (typeof key !== 'string' || key.length > MAX_KEY || key !== key.trim()) return null;
  if (key.startsWith('app:')) return UUID_RE.test(key.slice(4)) ? 'app' : null;
  if (key.startsWith('sheet:')) {
    const rest = key.slice(6);
    const i = rest.indexOf(':');
    if (i < 0) return null;
    const month = rest.slice(0, i);
    const seq = rest.slice(i + 1);
    if (!YM_RE.test(month) || !seq || seq.length > 60 || /[\s,]/.test(seq) || /[\u0000-\u001f]/.test(seq)) return null;
    return 'sheet';
  }
  return null;
}

/** 'sheet:<YYYY-MM>:<순번>' 열쇠 만들기(꼴이 안 맞으면 null) — 앱 줄의 sheet{month,seq} = CS 가 이은 원격 탭 줄(M18) */
export function windowSheetKeyOf(month: string, seq: string): string | null {
  const k = `sheet:${(month ?? '').trim()}:${(seq ?? '').trim()}`;
  return windowKeyKind(k) === 'sheet' ? k : null;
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

const HANDLING_NULLABLE: Array<HandlingField | 'extraCount' | 'linked'> = ['handler', 'result', 'handled', 'start', 'end', 'extraCount', 'linked'];

/** R1·R2 처리 칸 객체 → WindowHandling(없는 칸·null = 모름). 객체가 아니면 전부 모름 */
export function windowHandlingOf(v: unknown): WindowHandling {
  const o = isObj(v) ? v : {};
  const out = { csTransferAt: text(o.csTransferAt), csTransferBy: text(o.csTransferBy) } as WindowHandling;
  for (const f of HANDLING_NULLABLE) out[f] = handlingValue(o[f]);
  return out;
}

const APP_DONE_STATES = new Set(['완료', '원격완료', '취소']);

/**
 * R1 한 줄 → ItasWindowRow. 모양이 안 맞으면 null(그 줄만 건너뜀).
 * 필수 = key(꼴)·kind(열쇠와 같은 종류 — 없으면 열쇠로)·접수 시각 또는 접수일(둘 다 못 읽으면 null). 나머지 칸은 없거나 틀리면 기본값.
 * open 이 참거짓이 아니면(CS 가 칸을 뺀 경우) 앱 = 지움·완료·원격완료·취소 아님, 시트 = 처리여부 빈칸으로 대신 판정.
 */
export function parseWindowRow(raw: unknown): ItasWindowRow | null {
  if (!isObj(raw)) return null;
  const key = typeof raw.key === 'string' ? raw.key : '';
  const keyKind = windowKeyKind(key);
  if (!keyKind) return null;
  const kind = raw.kind === 'app' || raw.kind === 'sheet' ? raw.kind : keyKind;
  if (kind !== keyKind) return null;

  const recvMs = Date.parse(text(raw.receivedAt));
  const rd = text(raw.receiptDate).slice(0, 10);
  let receivedAt = '';
  let receiptDate = '';
  if (Number.isFinite(recvMs)) {
    receivedAt = new Date(recvMs).toISOString();
    receiptDate = validYmd(rd) ? rd : kstYmdOfMs(recvMs);
  } else if (validYmd(rd)) {
    receiptDate = rd;
    receivedAt = new Date(Date.parse(`${rd}T00:00:00+09:00`)).toISOString();
  } else {
    return null;
  }

  const deleted = raw.deleted === true;
  const state = text(raw.state);
  let sheet: ItasWindowRow['sheet'] = null;
  if (isObj(raw.sheet)) {
    const rowNum = typeof raw.sheet.row === 'number' ? raw.sheet.row : NaN;
    sheet = {
      month: text(raw.sheet.month),
      seq: text(raw.sheet.seq),
      row: Number.isInteger(rowNum) && rowNum > 0 && rowNum < 2_147_483_647 ? rowNum : null,
      state: text(raw.sheet.state),
    };
  }
  const open =
    typeof raw.open === 'boolean'
      ? raw.open
      : kind === 'app'
        ? !deleted && !APP_DONE_STATES.has(state.trim())
        : state.trim() === '';

  return {
    key,
    kind,
    // 접수 종류 원문. 글자가 아니면 ''(= 안 준 것과 같게), 아주 긴 값만 넉넉히 자름(DB 칸 길이는 normalize 의 line(…, 50))
    type: text(raw.type).slice(0, 200),
    deleted,
    receivedAt,
    receiptDate,
    open,
    stale: raw.stale === true,
    author: text(raw.author),
    route: text(raw.route),
    vendor: text(raw.vendor),
    leaseNo: text(raw.leaseNo),
    assetNo: text(raw.assetNo),
    serial: text(raw.serial),
    model: text(raw.model),
    item: text(raw.item),
    grade: text(raw.grade),
    region: text(raw.region),
    title: text(raw.title),
    symptom: text(raw.symptom),
    address: text(raw.address),
    receiverName: text(raw.receiverName),
    receiverPhone: text(raw.receiverPhone),
    paid: text(raw.paid),
    notes: text(raw.notes),
    photos: photoList(raw.photos),
    hanjo: text(raw.hanjo),
    state,
    handling: windowHandlingOf(raw.handling),
    sheet,
  };
}

/**
 * R1 목록 본문 → 줄들. 바깥이 객체가 아니거나 rows 가 배열이 아니면 { ok:false }(아무것도 안 씀 — bad_shape).
 * 같은 열쇠가 두 번 오면 앞 줄만(겹침은 badShape 로 안 셈).
 */
export function parseWindowList(
  json: unknown,
): { ok: true; rows: ItasWindowRow[]; truncated: boolean; clipped: boolean; badShape: number } | { ok: false } {
  if (!isObj(json) || !Array.isArray(json.rows)) return { ok: false };
  if (json.ok === false) return { ok: false };
  const rows: ItasWindowRow[] = [];
  const seen = new Set<string>();
  let badShape = 0;
  for (const raw of json.rows) {
    const row = parseWindowRow(raw);
    if (!row) {
      badShape += 1;
      continue;
    }
    if (seen.has(row.key)) continue;
    seen.add(row.key);
    rows.push(row);
  }
  return { ok: true, rows, truncated: json.truncated === true, clipped: json.clipped === true, badShape };
}

export type WindowKeyParse =
  | { kind: 'row'; row: ItasWindowRow }
  | { kind: 'merged'; mergedInto: string } // 404 + mergedInto(시트 열쇠인데 앱 접수에 이어진 줄 — 그 앱 열쇠로 다시 물음)
  | { kind: 'gone' } // 404(없음·IT 아님 — CS 는 글로만 구분, 우리는 같게 봄)
  | { kind: 'bad_shape' };

/**
 * R1 한 건(?key=) 본문 → 결과. 200 이 아니고 404 도 아니면 부르는 쪽(window.ts)이 HTTP 숫자로 실패를 정함 — 여기는 200·404 만.
 * askedKey 가 있으면 200 의 줄 열쇠가 물은 열쇠와 같아야 함(다르면 bad_shape).
 */
export function parseWindowKey(status: number, json: unknown, askedKey?: string): WindowKeyParse {
  if (status === 404) {
    const m = isObj(json) && typeof json.mergedInto === 'string' ? json.mergedInto.trim() : '';
    if (m && windowKeyKind(m) === 'app' && m !== askedKey) return { kind: 'merged', mergedInto: m };
    return { kind: 'gone' };
  }
  if (status !== 200 || !isObj(json) || !Array.isArray(json.rows) || json.rows.length !== 1) return { kind: 'bad_shape' };
  const row = parseWindowRow(json.rows[0]);
  if (!row) return { kind: 'bad_shape' };
  if (askedKey !== undefined && row.key !== askedKey) return { kind: 'bad_shape' };
  return { kind: 'row', row };
}

/** CS 코드 글 → 우리 코드 꼴(소문자·숫자·밑줄, '-' 는 '_', 30자). 글(message)은 받지 않음 */
function codeOf(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v
    .toLowerCase()
    .replace(/-/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 30);
}

const PUSH_FIELD_SET = new Set<string>(['handler', 'result', 'handled', 'start', 'end']);

export type HandlingReply = {
  status: number; // HTTP 숫자
  isJson: boolean; // 본문이 JSON 객체였나(아니면 cs_error 로 볼 것 — 5xx·게이트웨이 글)
  ok: boolean; // 본문 ok === true
  db: '' | 'applied' | 'same';
  sheet: '' | 'queued' | 'skipped' | 'failed';
  sheetRow: number | null;
  sheetErrorCode: string; // sheetError.code 정리(예 'masked_content'·'edit_off') — message 는 버림
  reason: string; // 409 reason 정리('conflict'·'deleted'·'not_it'·'use_app_key' …)
  mergedInto: string | null; // 409 use_app_key 때 앱 열쇠
  fields: HandlingField[]; // 409 conflict 칸 이름(아는 칸만)
  current: WindowHandling | null; // CS 지금 값(처리내용 글 포함 — 상세 응답에만, 로그 금지)
};

/** R2 응답 → 결과 칸(설계 §6-3 해석은 pushPlan.pushOutcome). error·message 글은 읽지 않음 */
export function parseHandlingReply(status: number, json: unknown): HandlingReply {
  const o = isObj(json) ? json : null;
  const db = o?.db === 'applied' || o?.db === 'same' ? o.db : '';
  const sheet = o?.sheet === 'queued' || o?.sheet === 'skipped' || o?.sheet === 'failed' ? o.sheet : '';
  const sr = typeof o?.sheetRow === 'number' ? o.sheetRow : NaN;
  const fields: HandlingField[] = [];
  if (o && Array.isArray(o.fields)) {
    for (const f of o.fields) if (typeof f === 'string' && PUSH_FIELD_SET.has(f) && !fields.includes(f as HandlingField)) fields.push(f as HandlingField);
  }
  const merged = o && typeof o.mergedInto === 'string' ? o.mergedInto.trim() : '';
  return {
    status,
    isJson: o !== null,
    ok: o?.ok === true,
    db,
    sheet,
    sheetRow: Number.isInteger(sr) && sr > 0 && sr < 2_147_483_647 ? sr : null,
    sheetErrorCode: o && isObj(o.sheetError) ? codeOf(o.sheetError.code) : '',
    reason: o ? codeOf(o.reason) : '',
    mergedInto: merged && windowKeyKind(merged) === 'app' ? merged : null,
    fields,
    current: o && isObj(o.current) ? windowHandlingOf(o.current) : null,
  };
}

/** 시각 비교용 — '9:30' → '09:30'. 시각 꼴이 아니면 앞뒤 공백만 뗀 원문, 빈칸이면 '' */
export function normHm(s: string | null | undefined): string {
  const t = (s ?? '').trim();
  const m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (!m) return t;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return t;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

// ───────── 진단(M30) — 값 없이 칸 이름·종류·건수만 ─────────

/** R1 줄 칸(CS FEED_ROW_KEYS) · 처리 칸(FEED_HANDLING_KEYS) · sheet 칸 — 진단에서 빠진 칸·더 온 칸을 셈 */
export const WINDOW_ROW_KEYS = [
  'key', 'kind', 'type', 'deleted', 'receivedAt', 'author', 'route', 'vendor', 'leaseNo', 'assetNo', 'serial', 'model', 'item', 'grade',
  'region', 'title', 'symptom', 'address', 'receiverName', 'receiverPhone', 'paid', 'notes', 'photos', 'hanjo', 'state', 'handling', 'sheet',
  'receiptDate', 'open', 'stale',
] as const;
export const WINDOW_HANDLING_KEYS = ['handler', 'result', 'handled', 'start', 'end', 'extraCount', 'linked', 'csTransferAt', 'csTransferBy', 'itasTransfer'] as const;
export const WINDOW_SHEET_KEYS = ['month', 'seq', 'row', 'state'] as const;

/** 값 종류 글자 */
export function kindOfValue(v: unknown): 'string' | 'null' | 'boolean' | 'number' | 'array' | 'object' | 'undefined' {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  const t = typeof v;
  if (t === 'string' || t === 'boolean' || t === 'number' || t === 'object' || t === 'undefined') return t;
  return 'object';
}

/** 칸 이름 — 진단 응답에 싣기 전에 이상한 글자를 거름(이름이 값처럼 길게 오는 경우 대비) */
function safeName(k: string): string {
  return k.replace(/[^A-Za-z0-9_]/g, '?').slice(0, 40);
}

export type WindowShape = {
  top: Record<string, string>;
  count: number | null;
  rows: number;
  badRows: number;
  truncated: boolean | null;
  clipped: boolean | null;
  kinds: { app: number; sheet: number; other: number };
  rowKeys: Record<string, string[]>;
  missingKeys: string[];
  extraKeys: string[];
  handling: Record<string, { string: number; null: number; empty: number; other: number }>;
  sheetKeys: Record<string, string[]>;
  open: number;
  stale: number;
  deleted: number;
  keyForms: { app: number; sheetPlain: number; sheetTilde: number; sheetH: number; other: number };
};

/** R1 목록 본문 → 모양 요약(값 0). 본문이 객체가 아니면 rows 0 */
export function describeShape(json: unknown): WindowShape {
  const out: WindowShape = {
    top: {},
    count: null,
    rows: 0,
    badRows: 0,
    truncated: null,
    clipped: null,
    kinds: { app: 0, sheet: 0, other: 0 },
    rowKeys: {},
    missingKeys: [],
    extraKeys: [],
    handling: {},
    sheetKeys: {},
    open: 0,
    stale: 0,
    deleted: 0,
    keyForms: { app: 0, sheetPlain: 0, sheetTilde: 0, sheetH: 0, other: 0 },
  };
  if (!isObj(json)) return out;
  for (const k of Object.keys(json).slice(0, 50)) out.top[safeName(k)] = kindOfValue(json[k]);
  out.count = typeof json.count === 'number' && Number.isFinite(json.count) ? json.count : null;
  out.truncated = typeof json.truncated === 'boolean' ? json.truncated : null;
  out.clipped = typeof json.clipped === 'boolean' ? json.clipped : null;
  const list = Array.isArray(json.rows) ? json.rows : [];
  out.rows = list.length;
  const known = new Set<string>(WINDOW_ROW_KEYS);
  const missing = new Set<string>();
  const extra = new Set<string>();
  const add = (bag: Record<string, string[]>, k: string, kind: string) => {
    const name = safeName(k);
    const arr = bag[name] ?? [];
    if (!arr.includes(kind)) arr.push(kind);
    bag[name] = arr;
  };
  for (const raw of list) {
    if (!parseWindowRow(raw)) out.badRows += 1;
    if (!isObj(raw)) continue;
    for (const k of WINDOW_ROW_KEYS) if (!(k in raw)) missing.add(k);
    for (const k of Object.keys(raw)) {
      add(out.rowKeys, k, kindOfValue(raw[k]));
      if (!known.has(k) && extra.size < 50) extra.add(safeName(k));
    }
    if (raw.kind === 'app') out.kinds.app += 1;
    else if (raw.kind === 'sheet') out.kinds.sheet += 1;
    else out.kinds.other += 1;
    if (raw.open === true) out.open += 1;
    if (raw.stale === true) out.stale += 1;
    if (raw.deleted === true) out.deleted += 1;
    const key = typeof raw.key === 'string' ? raw.key : '';
    const kk = windowKeyKind(key);
    if (kk === 'app') out.keyForms.app += 1;
    else if (kk === 'sheet') {
      const seq = key.slice(key.indexOf(':', 6) + 1);
      if (seq.startsWith('h:')) out.keyForms.sheetH += 1;
      else if (seq.includes('~')) out.keyForms.sheetTilde += 1;
      else out.keyForms.sheetPlain += 1;
    } else out.keyForms.other += 1;
    if (isObj(raw.handling)) {
      for (const k of WINDOW_HANDLING_KEYS) {
        const v = raw.handling[k];
        const slot = out.handling[k] ?? { string: 0, null: 0, empty: 0, other: 0 };
        if (typeof v === 'string') {
          if (v.trim() === '') slot.empty += 1;
          else slot.string += 1;
        } else if (v === null || v === undefined) slot.null += 1;
        else slot.other += 1;
        out.handling[k] = slot;
      }
      for (const k of Object.keys(raw.handling)) {
        if (!(WINDOW_HANDLING_KEYS as readonly string[]).includes(k) && extra.size < 50) extra.add(`handling.${safeName(k)}`);
      }
    }
    if (isObj(raw.sheet)) for (const k of Object.keys(raw.sheet)) add(out.sheetKeys, k, kindOfValue(raw.sheet[k]));
  }
  out.missingKeys = [...missing].sort();
  out.extraKeys = [...extra].sort();
  return out;
}
