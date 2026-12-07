/**
 * 소모품 가격표 시트('소모품구매판매' 탭)에 어느 칸을 무슨 값으로 쓸지 계산 — 순수 함수(import 없음 → Node 24 로 바로 시험).
 * lib/inventory/consumablesSheet.ts 가 쓰기 직전 탭을 다시 읽은 값(보이는 글자 · 수식 여부 · 숫자 칸 여부)으로 계획을 세우고,
 * 계획대로만 씀. IT재고 쪽 sheetCellPlan.ts(2026-11-30)와 같은 규칙을 소모품 탭에 맞춘 것(2026-12-07).
 *
 * 규칙
 * - 쓸 수 있는 칸 = 머리줄 이름으로 찾은 11칸(구분·사양·매입처·구매단가·품목·모델명·제조사·판매단가·마진·인터넷가격·비고)뿐.
 *   그 밖 칸(머리 없는 칸 등)은 어떤 경로로도 안 씀(findForbiddenWrite).
 * - "부른 쪽이 바꾸려는 칸" = before(화면이 연 때 값)와 새 값이 다른 칸만. 나머지 칸은 시트 값이 어떻든 안 건드림
 *   (화면이 들고 있던 옛 값으로 사람이 시트에서 고친 다른 칸을 되돌리지 않음). 새 값 = 지금 시트 값이면 안 씀(이미 됨).
 * - 동시 수정: 바꾸려는 칸의 지금 값이 before 도 새 값도 아니면 아무 칸도 안 씀(conflict).
 * - 수식 칸은 절대 안 씀: 마진이 수식이면 그 칸만 빼고(시트가 계산), 그 밖 칸이 수식인데 바꾸려 하면 전부 안 씀(formula).
 * - 마진(값 칸)은 구매단가·판매단가가 바뀐 경우에만, 서버가 새 단가로 다시 계산한 값으로 씀(화면이 보낸 마진은 안 씀).
 *   단가를 안 바꿨는데 마진만 다르면 거절(margin_manual — 조용히 버리지 않음).
 * - 가격 칸(구매·판매단가·인터넷가격)·마진은 지금 칸이 숫자 칸(숫자 값이거나 숫자 표시 형식)이고 새 글자가 정확한 금액·%
 *   모양일 때만 숫자로 씀(표시 형식은 시트 그대로라 "₩ 14,520"·"26.08%" 모양 유지 — 마진 수식도 계속 계산됨). 아니면 글자 그대로.
 * - 비교는 앞뒤 공백을 떼고, 가격·마진은 숫자로 같은지(₩ 14,520 = 14520).
 */

export const CONSUMABLE_FIELDS = [
  'gubun',
  'spec',
  'vendor',
  'purchasePrice',
  'item',
  'model',
  'manufacturer',
  'salePrice',
  'margin',
  'internetPrice',
  'note',
] as const;
export type ConsumableField = (typeof CONSUMABLE_FIELDS)[number];
export type ConsumableValues = Record<ConsumableField, string>;

/** 시트 머리줄 글자(정확히 같아야 그 칸으로 봄) — 오류 문구의 칸 이름으로도 씀 */
export const FIELD_HEADERS: Record<ConsumableField, string> = {
  gubun: '구분',
  spec: '사양',
  vendor: '매입처',
  purchasePrice: '구매단가',
  item: '품목',
  model: '모델명',
  manufacturer: '제조사',
  salePrice: '판매단가',
  margin: '마진',
  internetPrice: '인터넷가격',
  note: '비고',
};

/** 줄 확인 열쇠 — 같은 품목+모델명 줄이 있어서 글자 칸 6개를 같이 봄(가격·마진·비고는 자주 바뀌어 안 씀) */
export const KEY_FIELDS: readonly ConsumableField[] = ['gubun', 'spec', 'vendor', 'item', 'model', 'manufacturer'];
const PRICE_FIELDS: readonly ConsumableField[] = ['purchasePrice', 'salePrice', 'internetPrice'];

export type FieldCols = Record<ConsumableField, number>;
/** 다시 읽은 칸 하나 — 보이는 글자, 수식 여부, 숫자 칸 여부(숫자 값이거나 숫자·통화·% 표시 형식) */
export type SheetCell = { text: string; formula: boolean; numeric: boolean };
export type SheetRow = { rowNumber: number; cells: readonly SheetCell[] };
/** 한 칸 쓰기 — value 가 number 면 숫자로(RAW), string 이면 글자 그대로(RAW) */
export type CellWrite = { field: ConsumableField; col: number; value: string | number };

// ───────── 금액·% 읽기 ─────────

const PRICE_RE = /^(-)?\s*(?:₩|￦|\\)?\s*(-)?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(?:원)?$/;
const PERCENT_RE = /^(-?\d+(?:\.\d+)?)\s*%$/;

/** 정확한 금액 모양("₩ 14,520"·"₩14,520"·"14520"·"14,520원")만 숫자로 — 글자가 섞이면 null("₩ 22,000 (쇼핑몰)" 등) */
export function parsePriceStrict(text: string): number | null {
  const m = PRICE_RE.exec(String(text ?? '').trim());
  if (!m) return null;
  if (m[1] && m[2]) return null;
  const n = Number(m[3].replace(/,/g, '') + (m[4] ?? ''));
  if (!Number.isFinite(n)) return null;
  return m[1] || m[2] ? -n : n;
}

/** "26.08%" → 26.08 (퍼센트 숫자). % 가 없으면 null(26.08 이 26.08% 인지 2608% 인지 모름) */
export function parsePercentStrict(text: string): number | null {
  const m = PERCENT_RE.exec(String(text ?? '').trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

/** "₩ 18,480"처럼 원화 기호/콤마/공백이 섞인 값에서 숫자만 뽑습니다(마진 계산용 — 느슨하게 받음). */
function parsePriceLoose(raw: string): number | null {
  const digits = String(raw ?? '').replace(/[^\d.]/g, '');
  if (!digits) return null;
  const n = Number(digits);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** 마진 = (판매단가 - 구매단가) / 구매단가 * 100, "26.08%" 형식. 둘 다 숫자로 못 읽으면 빈 문자열. (예전 lib/consumables.ts 그대로) */
export function computeMarginPercent(purchasePrice: string, salePrice: string): string {
  const buy = parsePriceLoose(purchasePrice);
  const sell = parsePriceLoose(salePrice);
  if (buy === null || sell === null) return '';
  const margin = ((sell - buy) / buy) * 100;
  return `${margin.toFixed(2)}%`;
}

/** 비교용 열쇠 — 앞뒤 공백 떼고, 가격은 금액 숫자, 마진은 % 숫자로(모양이 달라도 같은 값이면 같음) */
export function compareKey(field: ConsumableField, text: string | null | undefined): string {
  const t = String(text ?? '').trim();
  if (PRICE_FIELDS.includes(field)) {
    const n = parsePriceStrict(t);
    if (n !== null) return `\u0001n:${n}`;
  }
  if (field === 'margin') {
    const p = parsePercentStrict(t);
    if (p !== null) return `\u0001p:${Number(p.toFixed(6))}`;
  }
  return t;
}

/** 시트에 쓸 값 — 숫자 칸이고 정확한 금액·% 모양이면 숫자, 아니면 글자(앞뒤 공백만 뗌) */
export function writeValue(field: ConsumableField, text: string, numericCell: boolean): string | number {
  const t = String(text ?? '').trim();
  if (numericCell && t !== '') {
    if (PRICE_FIELDS.includes(field)) {
      const n = parsePriceStrict(t);
      if (n !== null) return n;
    }
    if (field === 'margin') {
      const p = parsePercentStrict(t);
      if (p !== null) return Number((p / 100).toFixed(10));
    }
  }
  return t;
}

// ───────── 줄 확인 ─────────

function cellAt(cells: readonly SheetCell[], col: number): SheetCell {
  return (col >= 0 ? cells[col] : undefined) ?? { text: '', formula: false, numeric: false };
}

function trimmed(v: string | null | undefined): string {
  return String(v ?? '').trim();
}

/** 열쇠 칸이 줄 확인에 쓸 만큼 있는지 — 품목 칸 + 열쇠 칸 2개 이상 */
export function keyColumnsReady(cols: FieldCols): boolean {
  if (cols.item < 0) return false;
  return KEY_FIELDS.filter((f) => cols[f] >= 0).length >= 2;
}

/** before 의 열쇠 칸이 하나라도 차 있어야 줄을 알아볼 수 있음 */
export function hasIdentity(cols: FieldCols, before: ConsumableValues): boolean {
  return KEY_FIELDS.some((f) => cols[f] >= 0 && trimmed(before[f]) !== '');
}

/**
 * 그 줄이 before 의 줄인지 — 열쇠 칸마다 지금 값 = before. desired 를 주면 부른 쪽이 바꾸려는 열쇠 칸은 지금 값 = 새 값도 인정
 * (일부만 써진 뒤 다시 해도 같은 줄로 봄).
 */
export function rowMatches(
  cols: FieldCols,
  cells: readonly SheetCell[],
  before: ConsumableValues,
  desired?: ConsumableValues,
): boolean {
  for (const f of KEY_FIELDS) {
    const col = cols[f];
    if (col < 0) continue;
    const cur = trimmed(cellAt(cells, col).text);
    const b = trimmed(before[f]);
    if (cur === b) continue;
    if (desired && trimmed(desired[f]) !== b && cur === trimmed(desired[f])) continue;
    return false;
  }
  return true;
}

export type LocateResult =
  | { kind: 'found'; rowNumber: number; moved: boolean }
  | { kind: 'not_found' }
  | { kind: 'ambiguous'; count: number };

/**
 * 화면이 넘긴 줄 번호(hint)의 줄이 before 와 맞으면 그 줄. 아니면(그 사이 줄이 끼거나 빠짐) 머리줄 아래 전체에서 맞는 줄을 찾아
 * 딱 하나면 그 줄, 없거나 둘 이상이면 못 정함(부른 쪽이 throw — 남의 줄에 안 씀).
 */
export function locateRow(input: {
  rows: readonly SheetRow[];
  hint: number;
  headerRow: number;
  cols: FieldCols;
  before: ConsumableValues;
  desired?: ConsumableValues;
}): LocateResult {
  const { rows, hint, headerRow, cols, before, desired } = input;
  const data = rows.filter((r) => r.rowNumber > headerRow);
  const atHint = data.find((r) => r.rowNumber === hint);
  if (atHint && rowMatches(cols, atHint.cells, before, desired)) return { kind: 'found', rowNumber: hint, moved: false };
  const hits = data.filter((r) => rowMatches(cols, r.cells, before, desired));
  if (hits.length === 1) return { kind: 'found', rowNumber: hits[0].rowNumber, moved: true };
  if (hits.length === 0) return { kind: 'not_found' };
  return { kind: 'ambiguous', count: hits.length };
}

// ───────── 이미 있는 줄 고치기 ─────────

export type RowPlan =
  | { kind: 'write'; writes: CellWrite[]; formulaSkipped: ConsumableField[] }
  | { kind: 'conflict'; field: ConsumableField }
  | { kind: 'formula'; field: ConsumableField }
  /** 시트 머리줄에 그 칸이 없음(비고 등) — 값을 버리지 않고 거절 */
  | { kind: 'no_column'; field: ConsumableField }
  /** 단가를 안 바꿨는데 마진만 바꾸려 함 */
  | { kind: 'margin_manual' }
  /** 두 칸이 한 열을 가리킴(머리줄이 이상함) */
  | { kind: 'bad_column'; field: ConsumableField };

/** 부른 쪽이 바꾸려는 칸(마진 빼고) — before 와 새 값의 비교 열쇠가 다른 칸 */
export function changedFields(before: ConsumableValues, desired: ConsumableValues): ConsumableField[] {
  return CONSUMABLE_FIELDS.filter((f) => f !== 'margin' && compareKey(f, desired[f]) !== compareKey(f, before[f]));
}

export function planRowUpdate(input: {
  cols: FieldCols;
  cells: readonly SheetCell[];
  before: ConsumableValues;
  desired: ConsumableValues;
}): RowPlan {
  const { cols, cells, before, desired } = input;
  const changed = changedFields(before, desired);
  const priceChanged = changed.includes('purchasePrice') || changed.includes('salePrice');
  if (!priceChanged && compareKey('margin', desired.margin) !== compareKey('margin', before.margin)) {
    return { kind: 'margin_manual' };
  }
  const work: { field: ConsumableField; text: string }[] = changed.map((field) => ({ field, text: desired[field] }));
  if (priceChanged) work.push({ field: 'margin', text: computeMarginPercent(desired.purchasePrice, desired.salePrice) });

  const writes: CellWrite[] = [];
  const formulaSkipped: ConsumableField[] = [];
  const usedCols = new Set<number>();
  for (const { field, text } of work) {
    const col = cols[field];
    if (col < 0) {
      if (field === 'margin') continue; // 마진 칸이 없으면 계산값도 안 씀(사람이 적은 값이 아님)
      return { kind: 'no_column', field };
    }
    const cell = cellAt(cells, col);
    if (field === 'margin' && cell.formula) {
      formulaSkipped.push(field); // 시트 수식이 새 단가로 다시 계산
      continue;
    }
    const cur = compareKey(field, cell.text);
    const want = compareKey(field, text);
    if (cur === want) continue; // 이미 새 값
    if (cell.formula) return { kind: 'formula', field };
    if (cur !== compareKey(field, before[field])) return { kind: 'conflict', field };
    if (usedCols.has(col)) return { kind: 'bad_column', field };
    usedCols.add(col);
    writes.push({ field, col, value: writeValue(field, text, cell.numeric) });
  }
  return { kind: 'write', writes, formulaSkipped };
}

// ───────── 새 줄 ─────────

/** 마지막으로 값(또는 수식)이 있는 줄 다음 번호 — 머리 밖 칸까지 봄. 머리줄 바로 아래보다 위로는 안 감 */
export function nextRowNumber(rows: readonly SheetRow[], headerRow: number): number {
  let last = headerRow;
  for (const r of rows) {
    if (r.rowNumber <= last) continue;
    if (r.cells.some((c) => c.formula || c.text.trim() !== '')) last = r.rowNumber;
  }
  return last + 1;
}

export type NewRowPlan =
  | { kind: 'write'; writes: CellWrite[] }
  | { kind: 'no_column'; field: ConsumableField }
  | { kind: 'bad_column'; field: ConsumableField };

/**
 * 새 줄 — 값이 있는 아는 칸만, 수식은 안 붙임. 마진은 새 단가로 다시 계산한 값(화면 값 안 씀).
 * numeric = 그 칸을 숫자로 쓸지(그 열의 위 줄이 숫자 표시 형식일 때 — 부른 쪽이 형식도 같이 붙임).
 */
export function planNewRow(input: {
  cols: FieldCols;
  desired: ConsumableValues;
  numeric: Partial<Record<ConsumableField, boolean>>;
}): NewRowPlan {
  const { cols, desired, numeric } = input;
  const writes: CellWrite[] = [];
  const usedCols = new Set<number>();
  for (const field of CONSUMABLE_FIELDS) {
    const text = field === 'margin' ? computeMarginPercent(desired.purchasePrice, desired.salePrice) : desired[field];
    if (trimmed(text) === '') continue;
    const col = cols[field];
    if (col < 0) {
      if (field === 'margin') continue;
      return { kind: 'no_column', field };
    }
    if (usedCols.has(col)) return { kind: 'bad_column', field };
    usedCols.add(col);
    writes.push({ field, col, value: writeValue(field, text, Boolean(numeric[field])) });
  }
  return { kind: 'write', writes };
}

// ───────── 지우기 ─────────

export type DeletePlan =
  | { kind: 'ok'; rowNumbers: number[] }
  | { kind: 'bad_row'; rowNumber: number }
  | { kind: 'mismatch'; rowNumber: number }
  /** 머리줄에 없는(앱이 모르는) 칸에 값이 있는 줄 — 줄을 지우면 그 값도 사라지므로 거절 */
  | { kind: 'unknown_values'; rowNumber: number; col: number };

/**
 * 지울 줄 — 줄 번호 중복 제거, 머리줄 아래만, 그 줄이 before 와 맞을 때만(다시 찾지 않음 — 안 맞으면 거절).
 * 돌려주는 줄 번호는 큰 것부터(아래 줄부터 지워야 위 줄 번호가 안 밀림).
 */
export function planDeletes(input: {
  rows: readonly SheetRow[];
  headerRow: number;
  cols: FieldCols;
  requests: readonly { rowNumber: number; before: ConsumableValues }[];
}): DeletePlan {
  const { rows, headerRow, cols, requests } = input;
  const known = new Set(Object.values(cols).filter((c) => c >= 0));
  const seen = new Set<number>();
  for (const req of requests) {
    const n = req.rowNumber;
    if (!Number.isInteger(n) || n <= headerRow) return { kind: 'bad_row', rowNumber: n };
    const row = rows.find((r) => r.rowNumber === n);
    if (!row || !hasIdentity(cols, req.before) || !rowMatches(cols, row.cells, req.before)) return { kind: 'mismatch', rowNumber: n };
    const unknownCol = row.cells.findIndex((c, i) => !known.has(i) && (c.formula || c.text.trim() !== ''));
    if (unknownCol >= 0) return { kind: 'unknown_values', rowNumber: n, col: unknownCol };
    seen.add(n);
  }
  return { kind: 'ok', rowNumbers: [...seen].sort((a, b) => b - a) };
}

// ───────── 쓰기 직전 방어 ─────────

/** 계획의 칸이 전부 그 칸 이름으로 찾은 열인지(허용 칸 밖·열 어긋남이면 그 쓰기를 돌려줌, null = 괜찮음) */
export function findForbiddenWrite(writes: readonly CellWrite[], cols: FieldCols): CellWrite | null {
  const allowed = new Set(Object.values(cols).filter((c) => c >= 0));
  for (const w of writes) {
    if (!CONSUMABLE_FIELDS.includes(w.field)) return w;
    if (w.col < 0 || !allowed.has(w.col) || cols[w.field] !== w.col) return w;
  }
  return null;
}
