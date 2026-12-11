/**
 * 외부AS이관 창구 응답 읽기 — 순수(K5). 복합기 오류 글(message)은 읽지 않고 버림 — code·field·fields 만.
 * 줄은 칸 이름을 적어 하나씩 옮겨 담음(펼치기 금지 — 모르는 칸이 화면으로 새지 않게).
 */
import { EXTERNAL_AS_SCHEMA, type ExternalAsCode, type ExternalAsRow, type ExternalAsWriteResult } from './types';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 글자 칸: 글자 → 그대로, null·없음 → null, 그 밖 종류 → undefined(이 줄은 모양 다름) */
function str(v: unknown): string | null | undefined {
  if (v === null || v === undefined) return null;
  return typeof v === 'string' ? v : undefined;
}
function bool(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined;
}

/** rows 한 줄 → 우리 줄. id 없음·종류 틀림이면 null(그 줄은 뺌) */
export function parseRow(v: unknown): ExternalAsRow | null {
  if (!isObj(v)) return null;
  if (typeof v.id !== 'string' || v.id === '') return null;
  const tn = v.transferNo;
  if (!(tn === null || tn === undefined || (typeof tn === 'number' && Number.isFinite(tn)))) return null;

  const s = {
    sheetNo: str(v.sheetNo), vendorName: str(v.vendorName), requesterName: str(v.requesterName), receiverName: str(v.receiverName),
    requestDept: str(v.requestDept), requestType: str(v.requestType), requestDate: str(v.requestDate), symptom: str(v.symptom),
    customerName: str(v.customerName), modelName: str(v.modelName), serialNumber: str(v.serialNumber), assetNumber: str(v.assetNumber),
    contactName: str(v.contactName), contactPhone: str(v.contactPhone), status: str(v.status), sentDate: str(v.sentDate),
    doneDate: str(v.doneDate), checkerName: str(v.checkerName), checkerDept: str(v.checkerDept), resultNote: str(v.resultNote),
    happyCallNote: str(v.happyCallNote), memo: str(v.memo), handledByName: str(v.handledByName), updatedByName: str(v.updatedByName),
    createdAt: str(v.createdAt), updatedAt: str(v.updatedAt),
  };
  for (const x of Object.values(s)) if (x === undefined) return null;
  const b = { machineLinked: bool(v.machineLinked), happyCallDone: bool(v.happyCallDone), ecountEntered: bool(v.ecountEntered), taxInvoiceDone: bool(v.taxInvoiceDone) };
  for (const x of Object.values(b)) if (x === undefined) return null;

  const t = s as { [K in keyof typeof s]: string | null };
  return {
    id: v.id,
    transferNo: typeof tn === 'number' ? tn : null,
    team: v.team === 'it' ? 'it' : 'mfp', // 모르는 값은 복합기 건(보기만)
    createdVia: v.createdVia === 'it' ? 'it' : 'backoffice',
    sheetNo: t.sheetNo,
    vendorName: t.vendorName,
    requesterName: t.requesterName,
    receiverName: t.receiverName,
    requestDept: t.requestDept,
    requestType: t.requestType,
    requestDate: t.requestDate,
    symptom: t.symptom,
    customerName: t.customerName,
    modelName: t.modelName,
    serialNumber: t.serialNumber,
    assetNumber: t.assetNumber,
    machineLinked: b.machineLinked as boolean,
    contactName: t.contactName,
    contactPhone: t.contactPhone,
    status: t.status,
    sentDate: t.sentDate,
    doneDate: t.doneDate,
    checkerName: t.checkerName,
    checkerDept: t.checkerDept,
    resultNote: t.resultNote,
    happyCallDone: b.happyCallDone as boolean,
    ecountEntered: b.ecountEntered as boolean,
    taxInvoiceDone: b.taxInvoiceDone as boolean,
    happyCallNote: t.happyCallNote,
    memo: t.memo,
    handledByName: t.handledByName,
    updatedByName: t.updatedByName,
    updatedVia: v.updatedVia === 'it' ? 'it' : v.updatedVia === 'backoffice' ? 'backoffice' : null,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

export type ParsedList =
  | { ok: true; rows: ExternalAsRow[]; readAt: string | null; badRows: number }
  | { ok: false; code: 'bad_shape' | 'bad_schema' };

/** 200 읽기 본문. schema 가 external-as/1 이 아니면 목록을 하나도 안 씀(bad_schema) */
export function parseListBody(json: unknown): ParsedList {
  if (!isObj(json) || json.ok !== true) return { ok: false, code: 'bad_shape' };
  if (json.schema !== EXTERNAL_AS_SCHEMA) return { ok: false, code: 'bad_schema' };
  if (!Array.isArray(json.rows)) return { ok: false, code: 'bad_shape' };
  const rows: ExternalAsRow[] = [];
  let bad = 0;
  const seen = new Set<string>();
  for (const r of json.rows) {
    const p = parseRow(r);
    if (!p || seen.has(p.id)) {
      bad += 1;
      continue;
    }
    seen.add(p.id);
    rows.push(p);
  }
  return { ok: true, rows, readAt: typeof json.readAt === 'string' ? json.readAt : null, badRows: bad };
}

const KNOWN_CODES: readonly string[] = [
  'unauthorized', 'not_configured', 'db_unavailable', 'rate_limited', 'bad_request', 'not_ours', 'not_found', 'conflict', 'internal',
];

/** 실패 응답 → 우리 code. 복합기 code 글자가 목록에 있으면 그것, 아니면 HTTP 숫자로 */
export function failCode(status: number, json: unknown): ExternalAsCode {
  const c = isObj(json) && typeof json.code === 'string' ? json.code : '';
  if (KNOWN_CODES.includes(c)) return c as ExternalAsCode;
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'not_ours';
  if (status === 404) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 429) return 'rate_limited';
  if (status === 400) return 'bad_request';
  if (status === 503) return 'db_unavailable';
  return 'internal';
}

/** 한 건 읽기 본문 — rows 가 비면 gone */
export function parseOneBody(json: unknown): { kind: 'row'; row: ExternalAsRow } | { kind: 'gone' } | { kind: 'bad'; code: 'bad_shape' | 'bad_schema' } {
  const l = parseListBody(json);
  if (!l.ok) return { kind: 'bad', code: l.code };
  if (l.rows.length === 0) {
    // 줄이 있었는데 전부 모양이 틀려 뺀 것은 "없음"이 아님
    return l.badRows > 0 ? { kind: 'bad', code: 'bad_shape' } : { kind: 'gone' };
  }
  return { kind: 'row', row: l.rows[0] };
}

/** 쓰기 응답(②단계) → 결과. 복합기 message 는 버림 */
export function parseWriteReply(status: number, json: unknown): ExternalAsWriteResult {
  if (status === 200 && isObj(json) && json.ok === true) {
    if (json.schema !== EXTERNAL_AS_SCHEMA) return { ok: false, code: 'bad_schema', error: '' };
    const row = parseRow(json.row);
    const action = json.action === 'create' || json.action === 'update' || json.action === 'delete' ? json.action : null;
    if (!row || !action) return { ok: false, code: 'bad_shape', error: '', uncertain: true };
    return { ok: true, action, row, duplicate: json.duplicate === true };
  }
  const code = failCode(status, json);
  const o: Extract<ExternalAsWriteResult, { ok: false }> = { ok: false, code, error: '' };
  if (isObj(json)) {
    if (typeof json.field === 'string') o.field = json.field.slice(0, 60);
    if (Array.isArray(json.fields)) o.fields = json.fields.filter((x): x is string => typeof x === 'string').slice(0, 30);
    if (json.current !== undefined) {
      const cur = parseRow(json.current);
      if (cur) o.current = cur;
    }
  }
  if (code === 'db_unavailable' || code === 'internal') o.uncertain = true; // DB 는 썼는데 답을 못 받았을 수도
  return o;
}

// ───────── 진단용 모양 ─────────

const EXPECTED_ROW_FIELDS: readonly string[] = [
  'id', 'transferNo', 'team', 'createdVia', 'sheetNo', 'vendorName', 'requesterName', 'receiverName', 'requestDept', 'requestType',
  'requestDate', 'symptom', 'customerName', 'modelName', 'serialNumber', 'assetNumber', 'machineLinked', 'contactName', 'contactPhone',
  'status', 'sentDate', 'doneDate', 'checkerName', 'checkerDept', 'resultNote', 'happyCallDone', 'ecountEntered', 'taxInvoiceDone',
  'happyCallNote', 'memo', 'handledByName', 'updatedByName', 'updatedVia', 'createdAt', 'updatedAt',
];

/** 첫 줄의 칸 이름 → 종류만(값 없음), 기대 칸 중 빠진 것·모르는 칸 */
export function describeFirstRow(json: unknown): { shape: Record<string, string> | null; missing: string[]; extra: string[]; count: number | null } {
  if (!isObj(json)) return { shape: null, missing: [], extra: [], count: null };
  const count = typeof json.count === 'number' ? json.count : Array.isArray(json.rows) ? json.rows.length : null;
  const first = Array.isArray(json.rows) ? json.rows[0] : undefined;
  if (!isObj(first)) return { shape: null, missing: [], extra: [], count };
  const shape: Record<string, string> = {};
  for (const k of Object.keys(first).slice(0, 80)) {
    const v = first[k];
    shape[k.slice(0, 40)] = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
  }
  return {
    shape,
    missing: EXPECTED_ROW_FIELDS.filter((k) => !(k in first)),
    extra: Object.keys(first).filter((k) => !EXPECTED_ROW_FIELDS.includes(k)).slice(0, 20).map((k) => k.slice(0, 40)),
    count,
  };
}
