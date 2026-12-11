/**
 * 외부AS이관 창구 응답 읽기 — 순수(K5). 복합기 오류 글(message)은 읽지 않고 버림 — code·field·fields 만.
 * 줄은 칸 이름을 적어 하나씩 옮겨 담음(펼치기 금지 — 모르는 칸이 화면으로 새지 않게).
 */
import {
  EXTERNAL_AS_SCHEMA,
  EXTERNAL_AS_WRITE_FIELDS,
  type ExternalAsCode,
  type ExternalAsFieldName,
  type ExternalAsRow,
  type ExternalAsWriteAction,
  type ExternalAsWriteField,
  type ExternalAsWriteResult,
} from './types';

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

// ───────── 쓰기 응답(②단계) ─────────

/** 무엇을 보냈나 — 응답 줄이 이것과 맞아야 반영 */
export type WriteReplyExpect = {
  action: ExternalAsWriteAction;
  /** 고치기·지우기 id(소문자 uuid). 등록은 null */
  id: string | null;
  /** 고치기 — 화면이 본 X-n(숫자일 때만 비교) */
  transferNo?: number | null;
};

/** 쓰기 응답을 읽은 결과(화면 글·이름표는 window.ts 가 붙임) */
export type ParsedWriteFail = Omit<Extract<ExternalAsWriteResult, { ok: false }>, 'error' | 'fieldsLabel' | 'retryAfterSec'>;
export type ParsedWriteReply = Extract<ExternalAsWriteResult, { ok: true }> | ParsedWriteFail;

const isWriteFieldName = (v: string): v is ExternalAsWriteField => (EXTERNAL_AS_WRITE_FIELDS as readonly string[]).includes(v);

/** 400 field → 쓰기 칸 이름(앞의 'before.' 는 뗌). 쓰기 칸이 아니면(''·'action'·'by' 등) null */
function fieldOf400(v: unknown): ExternalAsWriteField | null {
  if (typeof v !== 'string') return null;
  const f = v.startsWith('before.') ? v.slice('before.'.length) : v;
  return isWriteFieldName(f) ? f : null;
}

/** 409 fields → 쓰기 칸 이름·'updatedAt' 만(그 밖 글자는 버림), 겹침 없이 30개까지 */
function fieldsOf409(v: unknown): ExternalAsFieldName[] {
  if (!Array.isArray(v)) return [];
  const out: ExternalAsFieldName[] = [];
  for (const x of v) {
    if (typeof x !== 'string') continue;
    const f: ExternalAsFieldName | null = x === 'updatedAt' ? 'updatedAt' : isWriteFieldName(x) ? x : null;
    if (f && !out.includes(f)) out.push(f);
    if (out.length >= 30) break;
  }
  return out;
}

/**
 * 쓰기 응답 → 결과. **복합기 code 만 믿고 message 는 읽지 않음**(Y11).
 * - 200: schema·action·row(읽기와 같은 parseRow)·id(·고치기 X-n)·팀이 맞을 때만 성공. 하나라도 다르면 반영하지 않고 모름(uncertain) — 200 이라 썼을 수 있음.
 * - 그 밖: 복합기 봉투({ok:false, schema:'external-as/1', code})일 때만 code 를 믿음.
 *   uncertain(저장됐는지 모름) = 503 db_unavailable · 500 internal · 5xx(봉투 없음 포함 — 게이트웨이 시간 초과는 함수가 썼을 수 있음) · 200 이 아닌 2xx.
 *   4xx 는 전부 확실히 안 씀(405·모르는 4xx 포함 — 조정 지시 4). 봉투 없는 404 는 gone 으로 보지 않음(주소가 틀렸을 수 있어 bad_shape).
 * - 409: current 는 parseRow 를 통과하고 id 가 같을 때만 싣음(모양이 틀리면 current 없이 — 화면이 한 건 다시 읽음).
 */
export function parseWriteReply(status: number, json: unknown, expect: WriteReplyExpect): ParsedWriteReply {
  const unsure = (code: ExternalAsCode): ParsedWriteFail => ({ ok: false, code, uncertain: true });
  const sure = (code: ExternalAsCode): ParsedWriteFail => ({ ok: false, code, uncertain: false });

  if (status === 200) {
    if (!isObj(json) || json.ok !== true) return unsure('bad_shape');
    if (json.schema !== EXTERNAL_AS_SCHEMA) return unsure('bad_schema');
    if (json.action !== expect.action) return unsure('bad_shape');
    const row = parseRow(json.row);
    if (!row) return unsure('bad_shape');
    if (expect.id !== null && row.id.toLowerCase() !== expect.id) return unsure('bad_shape');
    if (expect.action === 'update' && typeof expect.transferNo === 'number' && row.transferNo !== expect.transferNo) return unsure('bad_shape');
    if (row.team !== 'it') return unsure('bad_shape'); // 창구는 IT 건만 쓰고 지움 — 다른 팀 줄이 오면 믿지 않음
    return { ok: true, action: expect.action, row, duplicate: expect.action === 'create' && json.duplicate === true, deleted: expect.action === 'delete' };
  }
  if (status > 200 && status < 300) return unsure('bad_shape');

  const env = isObj(json) && json.ok === false && typeof json.schema === 'string' && typeof json.code === 'string' ? json : null;
  if (!env) {
    // 복합기 봉투가 아님(다른 서버·플랫폼 오류 화면 등) — code 를 믿지 않음
    if (status >= 500) return unsure('internal');
    if (status === 401) return sure('unauthorized');
    if (status === 429) return sure('rate_limited');
    return sure('bad_shape');
  }
  if (env.schema !== EXTERNAL_AS_SCHEMA) return status >= 500 ? unsure('bad_schema') : sure('bad_schema');

  const c = env.code as string;
  if (c === 'db_unavailable') return unsure('db_unavailable');
  if (c === 'internal' || (status >= 500 && c !== 'not_configured')) return unsure('internal');
  if (c === 'not_configured') return sure('not_configured');
  if (c === 'unauthorized') return sure('unauthorized');
  if (c === 'rate_limited') return sure('rate_limited');
  if (c === 'not_ours') return sure('not_ours');
  if (c === 'not_found') return { ok: false, code: 'not_found', uncertain: false, gone: true };
  if (c === 'conflict') {
    const o: ParsedWriteFail = { ok: false, code: 'conflict', uncertain: false };
    const f = fieldsOf409(env.fields);
    if (f.length) o.fields = f;
    const cur = env.current === undefined ? null : parseRow(env.current);
    if (cur && expect.id !== null && cur.id.toLowerCase() === expect.id && cur.team === 'it') o.current = cur;
    return o;
  }
  if (c === 'bad_request') {
    const o: ParsedWriteFail = { ok: false, code: 'bad_request', uncertain: false };
    const f = fieldOf400(env.field);
    if (f) o.fields = [f];
    return o;
  }
  // 405 method_not_allowed·모르는 code 의 4xx — 확실히 안 씀, "개발 담당에게"
  return sure('bad_request');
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
