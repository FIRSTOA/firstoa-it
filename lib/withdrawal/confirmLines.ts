/**
 * 반출 보고 — 영업 철수·교체 확인서 원문 조각 → 줄 목록(순수). 설계 docs/tasks/2026-12-01-withdrawal-pull-confirm.md P4·P5·P6.
 *
 * - 원문(① payload)에서 다시 읽는 이유: normalize 의 otherItemsFromDoc 은 자산번호·S/N 을 버림(normalize 는 안 고침 — P5).
 * - 줄 읽기 순서(P5): 철수 = payload.items[](영업 391dfbb — asset·sn·leaseNo) → 없으면 payload.doc.units[](no·item·model·sn·asset)
 *                    교체 = ① replace_info.before → 없으면 payload.doc.before (item·model·maker·sn·asset) — 교체 전 기기 한 줄
 *   2026-12-01 실측(배포 가져오기 diag — 칸 이름만): 맨 위 items[] 에 asset·sn·leaseNo(글자) 칸 있음. doc 은 칸이 많아 이름 생략 →
 *   doc.units·doc.before 는 영업 사본 lib/salesConfirms/salesForm/pull.ts PullUnit · swap.ts SwapDoc.before 모양으로 읽음.
 * - 품목 판정(rentalItemToCategory)은 서버 파일이라 부르는 쪽이 categoryOf 로 넘겨 줌.
 * - 연락처(contacts·custRequester·siteManager)·임대료(rent)·주소는 select 하지도, 줄에 담지도 않음(P4).
 *
 * import: 같은 폴더의 순수 파일(serialKey — import 없는 잎 파일, config — 타입만 import)만. 설계 §4 는 "import 없음"이지만
 * P6 지문이 serialKey 를 쓰고 serialKey 는 "이 함수 하나"(W5)라 그대로 가져옴(복사하면 둘이 어긋날 수 있음).
 */
import { WITHDRAWAL_FIELD_MAX } from './config';
import { serialKey } from './serialKey';
import type {
  ConfirmLine,
  ConfirmLineKind,
  ConfirmLinesFrom,
  MissingReason,
  MissingUnit,
  ReturnConfirm,
  ReturnConfirmType,
  ReturnConfirmView,
  WithdrawalCategory,
} from './types';

// ── ① 에서 읽는 칸(P4) ─────────────────────────────────────────────────────────────────

/**
 * ① it_sales_confirms select — 필요한 칸만(P4). 별칭 = ReturnConfirmRawRow 칸 이름.
 * **연락처(contacts·custRequester·siteManager)·주소(address)·임대료는 안 읽음** — payload 통째도 안 읽음.
 * (items·doc.units 원소 안의 rent 는 배열째 와서 어쩔 수 없음 → parseReturnConfirmRow 가 버림, 응답·사본에 없음)
 * ③ 처리여부(status)는 다른 표라 부르는 쪽이 id 로 따로 읽어 workStatus 에 넣음.
 */
export const RETURN_CONFIRM_SELECT = [
  'id',
  'doc_no',
  'ver',
  'type',
  'company',
  'region',
  'delivery_date',
  'saved_at',
  'sales_rep',
  'sales_state',
  'r_before:replace_info->before',
  'p_lease:payload->>leaseNo',
  'p_reason:payload->>reason',
  'p_items:payload->items',
  'd_units:payload->doc->units',
  'd_before:payload->doc->before',
  'd_lease:payload->doc->>leaseNo',
  'd_requester:payload->doc->>requester',
  'd_type:payload->doc->>type',
  'd_reason:payload->doc->>reason',
].join(',');

/**
 * 전송량 줄이기(2026-12-01 — Supabase 전송량 한도 근처): 1차 = doc.units·doc.before 없이(철수 원문은 items 와 doc.units 에
 * 같은 기기가 두 번 있어 둘 다 읽으면 줄 자료가 두 배) → needsDocLines 인 확인서만 id 로 2차(RETURN_CONFIRM_DOC_SELECT).
 * 두 번 읽은 결과를 합치면 RETURN_CONFIRM_SELECT 한 번과 같은 줄이 나옴(parseReturnConfirmRow 규칙 그대로).
 */
export const RETURN_CONFIRM_HEAD_SELECT = RETURN_CONFIRM_SELECT.split(',')
  .filter((c) => !c.startsWith('d_units:') && !c.startsWith('d_before:'))
  .join(',');
export const RETURN_CONFIRM_DOC_SELECT = 'id,d_units:payload->doc->units,d_before:payload->doc->before';

/**
 * (2026-12-10 들어올 예정 — 설계 docs/tasks/2026-12-10-incoming-forecast.md IN1·§5-3) 줄·lineKey 를 만드는 데 드는 칸만 —
 * RETURN_CONFIRM_SELECT 에서 별칭 그대로 골라 냄(그래서 parseReturnConfirmRow 가 같은 줄·같은 lineKey 를 만듦).
 * lineKey 재료(type·p_items·r_before·p_lease·d_lease) + 머리(id·doc_no·ver·company·delivery_date·sales_state) + 사유(p_reason·d_reason — 고장 교체 판정).
 * region·saved_at·sales_rep·d_requester·d_type 은 안 읽음. doc.units·doc.before 는 needsDocLines 인 것만 RETURN_CONFIRM_DOC_SELECT 로 2차.
 * 철수용. 교체는 RETURN_CONFIRM_SWAP_LINES_SELECT(p_items = 교체 후 품목이라 안 읽음).
 */
const LINES_ALIASES: ReadonlySet<string> = new Set([
  'id',
  'doc_no',
  'ver',
  'type',
  'company',
  'delivery_date',
  'sales_state',
  'r_before',
  'p_lease',
  'p_reason',
  'p_items',
  'd_lease',
  'd_reason',
]);
const aliasOf = (col: string): string => col.split(':')[0];
export const RETURN_CONFIRM_LINES_SELECT = RETURN_CONFIRM_SELECT.split(',')
  .filter((c) => LINES_ALIASES.has(aliasOf(c)))
  .join(',');
/** 교체용 — RETURN_CONFIRM_LINES_SELECT 에서 p_items 만 뺌 */
export const RETURN_CONFIRM_SWAP_LINES_SELECT = RETURN_CONFIRM_LINES_SELECT.split(',')
  .filter((c) => aliasOf(c) !== 'p_items')
  .join(',');

/** RETURN_CONFIRM_SELECT 로 읽은 한 줄(값 모양은 영업 원문 그대로라 unknown 으로 받음) */
export type ReturnConfirmRawRow = {
  id: string;
  doc_no: string | null;
  ver: number | null;
  type: string | null;
  company: string | null;
  region: string | null;
  delivery_date: string | null;
  saved_at: string | null;
  sales_rep: string | null;
  sales_state: string | null;
  /** ① replace_info->before(교체 전 — 실측 모양 {item, model, maker, sn, asset, spec, sw}) */
  r_before: unknown;
  /** payload->>leaseNo(확인서 순번) */
  p_lease: unknown;
  /** payload->>reason */
  p_reason: unknown;
  /** payload->items(철수 = asset·sn·leaseNo 가 든 줄) */
  p_items: unknown;
  /** payload->doc->units(철수 PullUnit — no·item·model·sn·asset·rent) */
  d_units: unknown;
  /** payload->doc->before(교체 SwapDoc.before) */
  d_before: unknown;
  d_lease: unknown;
  /** payload->doc->>requester(철수·교체 요청 — 영업) */
  d_requester: unknown;
  /** payload->doc->>type(철수 구분 — 추심·계약종료·현장/단기 종료·기타) */
  d_type: unknown;
  /** payload->doc->>reason(철수사유 / 교체 사유) */
  d_reason: unknown;
};

/**
 * (2026-12-10 더함) 칸을 덜 읽은 줄(RETURN_CONFIRM_LINES_SELECT 등) → ReturnConfirmRawRow 모양. 안 읽은 칸은 null(parseReturnConfirmRow 가 빈 글로 읽음).
 * 읽은 칸 값은 그대로 둠.
 */
export function withRawDefaults(row: Partial<ReturnConfirmRawRow> & { id: string }): ReturnConfirmRawRow {
  return {
    doc_no: null,
    ver: null,
    type: null,
    company: null,
    region: null,
    delivery_date: null,
    saved_at: null,
    sales_rep: null,
    sales_state: null,
    r_before: null,
    p_lease: null,
    p_reason: null,
    p_items: null,
    d_units: null,
    d_before: null,
    d_lease: null,
    d_requester: null,
    d_type: null,
    d_reason: null,
    ...row,
  };
}

/** 품목 판정(서버가 rentalItemToCategory + isWithdrawalCategory 로 만들어 넘김) */
export type CategoryOf = (item: string, model: string) => WithdrawalCategory | '';

/** 확인서 한 장에서 읽는 줄 최대 — 넘으면 자르고 linesTruncated(화면이 알림) */
export const CONFIRM_MAX_LINES = 300;
/** 맨 위 items 한 줄의 수량(qty)이 2 이상이고 번호가 없으면 그만큼 줄을 펼침 — 이 수까지만 */
const MAX_QTY_EXPAND = 100;

/** lib/salesConfirms/types.ts SALES_STATE_DELETED 와 같은 값(값 import 를 피하려고 여기 따로 — 바꾸면 같이) */
const SALES_STATE_DELETED = '지움';

// ── 작은 도우미 ──────────────────────────────────────────────────────────────────────

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: unknown): string {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

/** 한 줄 값 — 줄바꿈·여러 칸 공백을 한 칸으로, 길이 상한 */
function line1(v: unknown, max: number): string {
  return str(v).replace(/\s+/g, ' ').slice(0, max);
}

function qtyOf(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v.replace(/[^\d.]/g, '')) : NaN;
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.floor(n);
}

// ── 순번 토막 ────────────────────────────────────────────────────────────────────────

/**
 * 순번 원문 → 숫자 토막들. '(순 10001)' → ['10001'], '10001, 10002' → ['10001','10002'], '순번 10001' → ['10001'], 빈 값 → [].
 * 숫자(number)도 받음. 토막 = 연속 숫자 2~12자리(1자리 숫자는 순번으로 안 봄 — '1대' 같은 꼬리).
 */
export function seqTokens(raw: unknown): string[] {
  const s = typeof raw === 'number' && Number.isFinite(raw) ? String(Math.trunc(raw)) : str(raw);
  if (!s) return [];
  return (s.normalize('NFKC').match(/\d+/g) ?? []).filter((t) => t.length >= 2 && t.length <= 12);
}

/** 숫자 토막이 딱 하나일 때만 그 토막(앞 0 은 그대로), 아니면 '' — P5 "숫자 토막 하나일 때만" */
export function singleSeq(raw: unknown): string {
  const t = seqTokens(raw);
  return t.length === 1 ? t[0] : '';
}

/** 순번 비교 열쇠 — 숫자 토막 하나일 때 앞 0 을 뗀 값, 아니면 '' (Map 열쇠·같음 비교용) */
export function seqKey(raw: unknown): string {
  const s = singleSeq(raw);
  return s ? s.replace(/^0+(?=\d)/, '') : '';
}

/** 같은 순번인지 — 숫자로 같음(앞 0 무시). 둘 중 하나라도 숫자 토막 하나가 아니면 false */
export function sameSeq(a: unknown, b: unknown): boolean {
  const x = seqKey(a);
  return x !== '' && x === seqKey(b);
}

// ── 지문·줄 열쇠(P6) ─────────────────────────────────────────────────────────────────

/** cyrb53 — 짧은 해시(53비트, Node crypto 없이 순수 JS). 같은 글이면 늘 같은 값 */
function cyrb53(text: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

const KIND_CODE: Record<ConfirmLineKind, string> = { pull: 'p', swap_before: 'b' };

/**
 * 줄 지문 — 종류·순번·자산번호(대문자)·serialKey·모델(공백 빼고 대문자)로 만든 짧은 해시(영문 소문자·숫자 1~11자).
 * 영업이 줄 순서를 바꿔도 내용이 같으면 같은 지문. 내용(번호·모델·순번)이 바뀌면 다른 지문 → 서버가 needRecheck(P19).
 */
export function lineFingerprint(l: { kind: ConfirmLineKind; seq: string; assetId: string; serial: string; model: string }): string {
  const model = String(l.model ?? '').normalize('NFKC').toUpperCase().replace(/\s+/g, '');
  const parts = [l.kind, String(l.seq ?? '').trim(), String(l.assetId ?? '').trim().toUpperCase(), serialKey(l.serial), model];
  return cyrb53(parts.join('|')).toString(36);
}

const LINE_KEY_RE = /^([pb])(\d{1,4})-([0-9a-z]{1,11})(?:\.(\d{1,4}))?$/;

/**
 * 줄 열쇠 읽기 — 'p3-1k2j3h4g5f' · 'p4-1k2j3h4g5f.1'(같은 지문 두 번째) → { kind, order(1부터), fp, occ(같은 지문 안 순서, 0부터) }.
 * 꼴이 다르면 null.
 */
export function parseLineKey(key: string): { kind: ConfirmLineKind; order: number; fp: string; occ: number } | null {
  const m = LINE_KEY_RE.exec(String(key ?? ''));
  if (!m) return null;
  return { kind: m[1] === 'p' ? 'pull' : 'swap_before', order: Number(m[2]), fp: m[3], occ: m[4] ? Number(m[4]) : 0 };
}

/**
 * 줄 열쇠로 지금 줄 찾기(P6·P19): ① 열쇠가 똑같은 줄 → ② 같은 종류·같은 지문 중 같은 occ(같은 지문 안 몇 번째) → 없으면 null.
 * (영업이 줄을 앞에 끼워 넣어 순서가 밀려도 ② 로 찾음. 내용이 바뀐 줄은 못 찾음 = 다시 맞춰야 함)
 */
export function findLineByKey<T extends { lineKey: string }>(lines: readonly T[], key: string): T | null {
  const exact = lines.find((l) => l.lineKey === key);
  if (exact) return exact;
  const want = parseLineKey(key);
  if (!want) return null;
  for (const l of lines) {
    const got = parseLineKey(l.lineKey);
    if (got && got.kind === want.kind && got.fp === want.fp && got.occ === want.occ) return l;
  }
  return null;
}

// ── 줄 읽기(P5) ──────────────────────────────────────────────────────────────────────

type RawLine = { item: string; model: string; maker: string; assetId: string; serial: string; seqRaw: unknown };

const MAX = { item: 60, model: WITHDRAWAL_FIELD_MAX.model, maker: 60, assetId: WITHDRAWAL_FIELD_MAX.assetId, serial: WITHDRAWAL_FIELD_MAX.serial };

function rawLineOf(o: Record<string, unknown>, itemKeys: readonly string[], seqKeys: readonly string[]): RawLine | null {
  const pick = (keys: readonly string[]) => {
    for (const k of keys) {
      const s = str(o[k]);
      if (s) return o[k];
    }
    return '';
  };
  const r: RawLine = {
    item: line1(pick(itemKeys), MAX.item),
    model: line1(o.model, MAX.model),
    maker: line1(o.maker, MAX.maker),
    assetId: line1(o.asset, MAX.assetId).toUpperCase(),
    serial: line1(o.sn, MAX.serial),
    seqRaw: pick(seqKeys),
  };
  // 이름도 번호도 없는 빈 줄은 버림(영업 빈 행)
  if (!r.item && !r.model && !r.assetId && !r.serial) return null;
  return r;
}

const hasNumberKeys = (o: Record<string, unknown>) => 'asset' in o || 'sn' in o || 'leaseNo' in o;

/** 철수 줄 — items(번호 칸이 하나라도 있거나 doc.units 가 비었을 때) → doc.units */
function pullRawLines(row: ReturnConfirmRawRow): { from: ConfirmLinesFrom | ''; raws: RawLine[] } {
  const top = (Array.isArray(row.p_items) ? row.p_items : []).filter(isObj);
  const units = (Array.isArray(row.d_units) ? row.d_units : []).filter(isObj);
  const topRaws: RawLine[] = [];
  for (const o of top) {
    const r = rawLineOf(o, ['cat', 'item'], ['leaseNo', 'no']);
    if (!r) continue;
    // 수량 2 이상인데 번호가 없는 줄 = 같은 기기 여러 대 → 그만큼 펼침(번호 있는 줄은 한 대)
    const n = !r.assetId && !r.serial ? Math.min(qtyOf(o.qty), MAX_QTY_EXPAND) : 1;
    for (let i = 0; i < n; i++) topRaws.push(r);
  }
  const unitRaws = units.map((o) => rawLineOf(o, ['item', 'cat'], ['no', 'leaseNo'])).filter((r): r is RawLine => r !== null);
  if (topRaws.length && (top.some(hasNumberKeys) || !unitRaws.length)) return { from: 'items', raws: topRaws };
  if (unitRaws.length) return { from: 'doc_units', raws: unitRaws };
  return { from: '', raws: [] };
}

/** 교체 전 기기 — ① replace_info.before → 없거나 비었으면 doc.before */
function swapRawLines(row: ReturnConfirmRawRow): { from: ConfirmLinesFrom | ''; raws: RawLine[] } {
  const rb = isObj(row.r_before) ? rawLineOf(row.r_before, ['item', 'cat'], ['leaseNo', 'no']) : null;
  if (rb) return { from: 'replace_before', raws: [rb] };
  const db = isObj(row.d_before) ? rawLineOf(row.d_before, ['item', 'cat'], ['leaseNo', 'no']) : null;
  if (db) return { from: 'doc_before', raws: [db] };
  return { from: '', raws: [] };
}

/**
 * 1차(RETURN_CONFIRM_HEAD_SELECT — doc.units·doc.before 없음)로 읽은 줄이 2차(doc)를 더 읽어야 줄을 정할 수 있는지.
 * 철수: 맨 위 items 에 번호 칸(asset·sn·leaseNo)이 하나도 없거나 쓸 줄이 없음 / 교체: replace_info.before 가 없거나 빔.
 * 철수·교체가 아니면 false.
 */
export function needsDocLines(row: Pick<ReturnConfirmRawRow, 'type' | 'p_items' | 'r_before'>): boolean {
  const type = str(row.type);
  if (type === '철수') {
    const top = (Array.isArray(row.p_items) ? row.p_items : []).filter(isObj);
    const usable = top.some((o) => rawLineOf(o, ['cat', 'item'], ['leaseNo', 'no']) !== null);
    return !usable || !top.some(hasNumberKeys);
  }
  if (type === '교체') return !(isObj(row.r_before) && rawLineOf(row.r_before, ['item', 'cat'], ['leaseNo', 'no']) !== null);
  return false;
}

/** 회수사유 채우기 값(P15) — 철수 '구분 — 사유', 교체 '교체 — 사유'(같은 글이면 한 번) */
function reasonLabelOf(type: ReturnConfirmType, row: ReturnConfirmRawRow): string {
  const reason = line1(row.d_reason, 200) || line1(row.p_reason, 200);
  const head = type === '교체' ? '교체' : line1(row.d_type, 40);
  const parts = [head, reason].filter(Boolean);
  const label = parts.length === 2 && (parts[0] === parts[1] || parts[1].startsWith(parts[0])) ? parts[1] : parts.join(' — ');
  return label.slice(0, WITHDRAWAL_FIELD_MAX.reason);
}

/**
 * ① 한 줄(RETURN_CONFIRM_SELECT) → 확인서 한 장(고르기·찾기 응답 모양). 종류가 철수·교체가 아니거나 id 가 없으면 null.
 * workStatus 는 '' (부르는 쪽이 ③ 에서 채움). IT 줄이 0인 확인서도 돌려줌 — 고르기·찾기에서 뺄지는 부르는 쪽(itLines(c).length).
 */
export function parseReturnConfirmRow(row: ReturnConfirmRawRow, categoryOf: CategoryOf): ReturnConfirmView | null {
  if (!isObj(row)) return null;
  const id = str(row.id);
  const typeRaw = str(row.type);
  if (!id || (typeRaw !== '철수' && typeRaw !== '교체')) return null;
  const type: ReturnConfirmType = typeRaw;
  const kind: ConfirmLineKind = type === '철수' ? 'pull' : 'swap_before';

  const leaseNo = line1(row.p_lease, 50) || line1(row.d_lease, 50);
  const confirmSeq = singleSeq(leaseNo);
  const { from, raws } = type === '철수' ? pullRawLines(row) : swapRawLines(row);
  const truncated = raws.length > CONFIRM_MAX_LINES;

  const lines: ConfirmLine[] = [];
  const occSeen = new Map<string, number>();
  raws.slice(0, CONFIRM_MAX_LINES).forEach((r, i) => {
    const seq = singleSeq(r.seqRaw) || confirmSeq;
    const fp = lineFingerprint({ kind, seq, assetId: r.assetId, serial: r.serial, model: r.model });
    const occ = occSeen.get(fp) ?? 0;
    occSeen.set(fp, occ + 1);
    const category = categoryOf(r.item, r.model);
    lines.push({
      lineKey: `${KIND_CODE[kind]}${i + 1}-${fp}${occ ? `.${occ}` : ''}`,
      kind,
      item: r.item,
      model: r.model,
      maker: r.maker,
      assetId: r.assetId,
      serial: r.serial,
      seq,
      category,
      selectable: category !== '',
    });
  });

  const savedAt = str(row.saved_at);
  const date = str(row.delivery_date);
  const ver = typeof row.ver === 'number' && Number.isFinite(row.ver) ? Math.trunc(row.ver) : 0;
  return {
    id,
    docNo: line1(row.doc_no, 40),
    type,
    ver,
    company: line1(row.company, 200),
    region: line1(row.region, 30),
    date: /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : '',
    leaseNo,
    reasonLabel: reasonLabelOf(type, row),
    requester: line1(row.d_requester, WITHDRAWAL_FIELD_MAX.requester) || line1(row.sales_rep, WITHDRAWAL_FIELD_MAX.requester),
    salesDeleted: str(row.sales_state) === SALES_STATE_DELETED,
    lines,
    otherLineCount: lines.filter((l) => !l.selectable).length,
    linesFrom: lines.length ? from : '',
    ...(truncated ? { linesTruncated: true as const } : {}),
    savedAt: savedAt || null,
    workStatus: '',
  };
}

/** 반출 보고 대상 줄(데스크탑·노트북·모니터)만 */
export function itLines(c: Pick<ReturnConfirm, 'lines'>): ConfirmLine[] {
  return c.lines.filter((l) => l.selectable);
}

/** 회수 기기가 아예 안 적힌 확인서 — 줄이 통째로 0(영업이 교체 전 기기를 안 적은 경우 등, 2026-12-18) */
export function confirmNoLines(c: Pick<ReturnConfirm, 'lines'>): boolean {
  return c.lines.length === 0;
}

/**
 * 반출 보고 고르기·보내기에 쓸 수 있는 확인서인가(2026-12-18 설계 §4-1) — IT 줄이 있거나 줄이 **통째로 0**(손으로 적음).
 * 복합기 등 IT 대상 아닌 줄만 있는 확인서(lines>0 이지만 itLines 0)는 우리 일이 아니라 계속 뺌. 이 조건 사본을 다른 파일에 만들지 말 것.
 */
export function confirmPickable(c: Pick<ReturnConfirm, 'lines'>): boolean {
  return confirmNoLines(c) || itLines(c).length > 0;
}

/**
 * 보낼 때 저장하는 확인서 사본(§5-2 confirms[]) — 머리 + IT 줄만. 화면 전용 칸(savedAt·workStatus·hits·headMatch)은 뺌.
 * 연락처·임대료·주소는 원래 없음.
 */
export function confirmSnapshot(c: ReturnConfirm): ReturnConfirm {
  return {
    id: c.id,
    docNo: c.docNo,
    type: c.type,
    ver: c.ver,
    company: c.company,
    region: c.region,
    date: c.date,
    leaseNo: c.leaseNo,
    reasonLabel: c.reasonLabel,
    requester: c.requester,
    salesDeleted: c.salesDeleted,
    lines: itLines(c).map((l) => ({
      lineKey: l.lineKey,
      kind: l.kind,
      item: l.item,
      model: l.model,
      maker: l.maker,
      assetId: l.assetId,
      serial: l.serial,
      seq: l.seq,
      category: l.category,
      selectable: l.selectable,
    })),
    otherLineCount: c.otherLineCount,
    linesFrom: c.linesFrom,
    ...(c.linesTruncated ? { linesTruncated: true as const } : {}),
  };
}

// ── 저장된 jsonb 읽기(블록 C 칸 — 옛 보고는 [] ) ─────────────────────────────────────────

const LINE_KINDS: ReadonlySet<string> = new Set<ConfirmLineKind>(['pull', 'swap_before']);
const CATEGORIES: ReadonlySet<string> = new Set<WithdrawalCategory>(['데스크탑', '노트북', '모니터']);
const MISSING_REASONS: ReadonlySet<string> = new Set<MissingReason>(['고객 보관', '분실', '다음에 회수', '확인서 잘못', '기타']);

/** 표 confirms 칸(jsonb) → 확인서 사본 목록. 모양이 다른 항목·줄은 버림(그 항목만) */
export function readStoredConfirms(v: unknown): ReturnConfirm[] {
  if (!Array.isArray(v)) return [];
  const out: ReturnConfirm[] = [];
  for (const c of v) {
    if (!isObj(c) || typeof c.id !== 'string' || (c.type !== '철수' && c.type !== '교체') || !Array.isArray(c.lines)) continue;
    const lines: ConfirmLine[] = [];
    for (const l of c.lines) {
      if (!isObj(l) || typeof l.lineKey !== 'string' || !LINE_KINDS.has(String(l.kind))) continue;
      const category = CATEGORIES.has(String(l.category)) ? (l.category as WithdrawalCategory) : '';
      lines.push({
        lineKey: l.lineKey,
        kind: l.kind as ConfirmLineKind,
        item: str(l.item),
        model: str(l.model),
        maker: str(l.maker),
        assetId: str(l.assetId),
        serial: str(l.serial),
        seq: str(l.seq),
        category,
        selectable: l.selectable === true && category !== '',
      });
    }
    const from = c.linesFrom;
    out.push({
      id: c.id,
      docNo: str(c.docNo),
      type: c.type,
      ver: typeof c.ver === 'number' && Number.isFinite(c.ver) ? c.ver : 0,
      company: str(c.company),
      region: str(c.region),
      date: str(c.date),
      leaseNo: str(c.leaseNo),
      reasonLabel: str(c.reasonLabel),
      requester: str(c.requester),
      salesDeleted: c.salesDeleted === true,
      lines,
      otherLineCount: typeof c.otherLineCount === 'number' && c.otherLineCount >= 0 ? Math.trunc(c.otherLineCount) : 0,
      linesFrom: from === 'items' || from === 'doc_units' || from === 'replace_before' || from === 'doc_before' ? from : '',
      ...(c.linesTruncated === true ? { linesTruncated: true as const } : {}),
    });
  }
  return out;
}

/** 표 missing_units 칸(jsonb) → 안 들어온 줄 목록. 모양이 다른 항목은 버림 */
export function readStoredMissing(v: unknown): MissingUnit[] {
  if (!Array.isArray(v)) return [];
  const out: MissingUnit[] = [];
  for (const m of v) {
    if (!isObj(m) || typeof m.confirmId !== 'string' || typeof m.lineKey !== 'string' || !MISSING_REASONS.has(String(m.reason))) continue;
    out.push({ confirmId: m.confirmId, lineKey: m.lineKey, reason: m.reason as MissingReason, text: str(m.text) });
  }
  return out;
}
