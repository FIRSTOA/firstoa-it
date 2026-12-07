import 'server-only';
import type { sheets_v4 } from 'googleapis';
import { columnLetter, getSheetsClient, isGoogleServiceAccountConfigured } from '@/lib/googleAuth';
import type { ConsumableInput, ConsumableItem, ConsumablesRead } from '@/lib/consumables';
import {
  CONSUMABLE_FIELDS,
  FIELD_HEADERS,
  findForbiddenWrite,
  hasIdentity,
  keyColumnsReady,
  locateRow,
  nextRowNumber,
  planDeletes,
  planNewRow,
  planRowUpdate,
  type CellWrite,
  type ConsumableField,
  type ConsumableValues,
  type FieldCols,
  type SheetCell,
  type SheetRow,
} from './consumablesCellPlan';

/**
 * 소모품 가격표(lib/consumables.ts)의 소스 — 별도 구글시트("소모품구매판매" 탭) 하나.
 * IT재고 5개 탭과 다른 스프레드시트라 SHEET_ID/TAB을 따로 둡니다. 준비 방법은
 * GOOGLE_INVENTORY_SHEET_ID와 동일 — 서비스 계정에 이 시트를 편집자로 공유해야 씁니다.
 *
 * 2026-12-07 고침(IT재고 시트 쓰기 2026-11-30 과 같은 문제 — CLAUDE.md 「IT재고 시트 쓰기」):
 * 예전엔 수정·일괄 수정이 A~J 한 줄을 화면 값으로 통째 다시 써서(values.update USER_ENTERED) 마진 수식 칸을 값으로 굳히고,
 * 화면이 오래 들고 있던 값으로 사람이 시트에서 고친 다른 칸을 되돌렸음. 지금은
 * - 읽기·쓰기 전 확인 모두 탭 전체 spreadsheets.get 1번(보이는 글자 + 수식 여부 + 숫자 칸 여부). 결과는 보관 안 함(캐시 없음).
 * - 이미 있는 줄: 화면이 넘긴 줄 번호 + before(열 때 값)로 그 줄인지 확인(열쇠 칸 6개 — 안 맞으면 전체에서 딱 한 줄일 때만,
 *   아니면 throw) → consumablesCellPlan.planRowUpdate 로 **바뀐 칸만** → **수식 칸은 안 씀**(마진 수식은 건너뜀) →
 *   values.batchUpdate **RAW 한 칸씩**(가격·마진은 숫자 칸이면 숫자로 — 표시 형식은 시트 그대로).
 * - 새 줄: 쓰기 직전 마지막 줄 다시 확인 → 값이 있는 아는 칸만 한 칸씩(spreadsheets.batchUpdate updateCells 1번 —
 *   글자는 stringValue = RAW 와 같음, 가격·마진 숫자는 위 줄과 같은 표시 형식을 같이 붙여 "₩ 14,520"·"26.08%" 모양 유지), 수식 안 붙임.
 * - 지우기: 줄 번호 중복 제거 · 머리줄 아래만 · 그 줄이 before 와 맞을 때만(안 맞으면 거절) · 머리 없는 칸에 값 있는 줄은 거절.
 * - 비고: 머리줄에 '비고' 칸이 있을 때만(앱이 머리칸을 만들지 않음 — 사람이 시트에 적음). 없는데 비고 값을 보내면 거절.
 * - 거절은 ConsumablesWriteRefused 로 **던짐**(값으로 돌려주는 성공 없음). 문구엔 줄 번호·칸 이름만(줄 값 없음).
 */
const SHEET_ID = process.env.GOOGLE_CONSUMABLES_SHEET_ID;
const TAB = process.env.GOOGLE_CONSUMABLES_SHEET_TAB || '소모품구매판매';

export function isConsumablesSheetConfigured(): boolean {
  return Boolean(SHEET_ID) && isGoogleServiceAccountConfigured();
}

function requireSheetId(): string {
  if (!SHEET_ID) throw new Error('GOOGLE_CONSUMABLES_SHEET_ID 환경변수가 없어요.');
  return SHEET_ID;
}

/** 범위 글자용 탭 이름 — 작은따옴표로 감쌈 */
function quoteTab(tab: string): string {
  return `'${tab.replace(/'/g, "''")}'`;
}

// ───────── 거절 ─────────

export type ConsumablesRefusalKind =
  | 'conflict'
  | 'row_moved'
  | 'ambiguous'
  | 'formula'
  | 'no_column'
  | 'margin_manual'
  | 'bad_header'
  | 'invalid';

/** 시트에 안 쓰고 멈춘 이유 — 반드시 던짐. message 엔 줄 번호·칸 이름만(값 없음 — 서버 로그로 가도 안전) */
export class ConsumablesWriteRefused extends Error {
  readonly kind: ConsumablesRefusalKind;
  constructor(kind: ConsumablesRefusalKind, message: string) {
    super(message);
    this.name = 'ConsumablesWriteRefused';
    this.kind = kind;
  }
}

export function isConsumablesWriteRefused(err: unknown): err is ConsumablesWriteRefused {
  return (
    err instanceof ConsumablesWriteRefused || (err instanceof Error && err.name === 'ConsumablesWriteRefused' && 'kind' in err)
  );
}

/**
 * 구글 API 오류 → 상태·문구만 남긴 오류. 구글 오류 객체엔 보낸 요청 본문(칸 값)이 붙어 있어서
 * 부른 쪽이 통째로 로그에 찍어도 값이 안 새게(lib/inventory/sheets.ts plainSheetError 와 같은 방식).
 */
function plainError(err: unknown): Error {
  if (isConsumablesWriteRefused(err)) return err;
  const e = (typeof err === 'object' && err !== null ? err : {}) as { status?: unknown; code?: unknown; response?: { status?: unknown } | null };
  let status: number | undefined;
  for (const v of [e.response?.status, e.status, e.code]) {
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{3}$/.test(v) ? Number(v) : NaN;
    if (n >= 400 && n < 600) {
      status = n;
      break;
    }
  }
  const out = new Error(err instanceof Error ? err.message : String(err));
  if (status !== undefined) Object.assign(out, { status });
  return out;
}

function noteGuide(headerRow: number): string {
  return `시트 '${TAB}' 머리줄(${headerRow}행) 오른쪽 빈 칸에 '비고' 라고 적으면 이 칸이 생겨요.`;
}

function refusalFor(
  plan: { kind: 'conflict' | 'formula' | 'no_column' | 'bad_column'; field: ConsumableField } | { kind: 'margin_manual' },
  rowNumber: number,
  headerRow: number,
): ConsumablesWriteRefused {
  if (plan.kind === 'margin_manual') {
    return new ConsumablesWriteRefused('margin_manual', '마진은 구매단가·판매단가로 자동 계산돼요 — 마진만 따로 바꿀 수는 없어요. 아무것도 안 썼어요.');
  }
  const label = FIELD_HEADERS[plan.field];
  if (plan.kind === 'conflict') {
    return new ConsumablesWriteRefused(
      'conflict',
      `그 사이 시트에서 ${rowNumber}번째 줄 '${label}' 칸이 바뀌어 아무것도 안 썼어요 — 화면을 새로 읽은 뒤 다시 해 주세요.`,
    );
  }
  if (plan.kind === 'formula') {
    return new ConsumablesWriteRefused('formula', `${rowNumber}번째 줄 '${label}' 칸은 시트 자동 계산(수식)이라 앱에서 못 바꿔요 — 아무것도 안 썼어요.`);
  }
  if (plan.kind === 'no_column') {
    return new ConsumablesWriteRefused(
      'no_column',
      plan.field === 'note'
        ? `시트에 '비고' 칸이 없어 비고를 저장하지 못했어요(아무것도 안 썼어요). ${noteGuide(headerRow)}`
        : `시트 머리줄(${headerRow}행)에 '${label}' 칸이 없어 아무것도 안 썼어요 — 시트 머리줄을 확인해 주세요.`,
    );
  }
  return new ConsumablesWriteRefused('bad_header', `시트 머리줄(${headerRow}행)이 이상해요('${label}' 칸이 다른 칸과 겹침) — 아무것도 안 썼어요.`);
}

// ───────── 읽기 ─────────

type TabSnapshot = {
  /** 줄 지우기·새 줄 쓰기용 탭 번호 — 못 읽었으면 null */
  sheetGid: number | null;
  /** 맨 위 10줄 안에서 '품목'과 '판매단가'가 같이 있는 줄을 찾았는지 — 못 찾으면 쓰기 거절 */
  headerFound: boolean;
  headerRow: number;
  cols: FieldCols;
  /** 머리줄 아래 줄들(값·수식이 하나라도 있는 마지막 줄까지) */
  rows: SheetRow[];
  /** 칸마다 숫자 표시 형식(쓰기용 읽기에서만) — [줄 위치][열] */
  formats: (sheets_v4.Schema$NumberFormat | null)[][];
};

const NUMERIC_FORMAT_TYPES = new Set(['NUMBER', 'CURRENCY', 'PERCENT', 'SCIENTIFIC']);

const LIST_FIELDS = 'sheets(properties(sheetId,title),data(startRow,rowData(values(formattedValue,userEnteredValue(formulaValue)))))';
const WRITE_FIELDS =
  'sheets(properties(sheetId,title),data(startRow,rowData(values(formattedValue,userEnteredValue(numberValue,formulaValue),userEnteredFormat(numberFormat),effectiveFormat(numberFormat(type))))))';

function emptyCols(): FieldCols {
  const cols = {} as FieldCols;
  for (const f of CONSUMABLE_FIELDS) cols[f] = -1;
  return cols;
}

function colsFromHeader(header: readonly string[]): FieldCols {
  const cols = emptyCols();
  for (const f of CONSUMABLE_FIELDS) cols[f] = header.findIndex((h) => h.trim() === FIELD_HEADERS[f]);
  return cols;
}

/**
 * 탭 전체를 spreadsheets.get **1번**으로(머리줄 + 모든 줄, 보이는 글자·수식 여부 — 쓰기용이면 숫자 칸 여부·표시 형식도).
 * 데이터가 수십 줄이라 매번 전체를 다시 읽음(결과 보관 없음). 열 범위를 정하지 않아 '비고'가 Z 밖에 있어도 읽힘.
 */
async function readTab(forWrite: boolean): Promise<TabSnapshot> {
  let res: { data: sheets_v4.Schema$Spreadsheet };
  try {
    res = await getSheetsClient().spreadsheets.get({
      spreadsheetId: requireSheetId(),
      ranges: [quoteTab(TAB)],
      includeGridData: true,
      fields: forWrite ? WRITE_FIELDS : LIST_FIELDS,
    });
  } catch (err) {
    throw plainError(err);
  }
  const list = res.data.sheets ?? [];
  const sheet = list.find((s) => s.properties?.title === TAB) ?? (list.length === 1 ? list[0] : undefined);
  if (!sheet) throw new Error(`"${TAB}" 시트를 찾지 못했어요.`);
  const grid = sheet.data?.[0];
  const startRow = grid?.startRow ?? 0; // 0 이면 응답에서 빠짐
  const rowData = grid?.rowData ?? [];

  const cellsOf = (r: sheets_v4.Schema$RowData | undefined): SheetCell[] =>
    (r?.values ?? []).map((v) => ({
      text: String(v?.formattedValue ?? ''),
      formula: Boolean(v?.userEnteredValue?.formulaValue),
      numeric:
        typeof v?.userEnteredValue?.numberValue === 'number' ||
        NUMERIC_FORMAT_TYPES.has(String(v?.effectiveFormat?.numberFormat?.type ?? '')),
    }));

  // 머리줄 = 맨 위 10줄 중 '품목'과 '판매단가'가 같이 있는 줄(위에 "책정날짜…" 같은 안내 줄이 끼어도 찾음)
  const top = rowData.slice(0, Math.max(0, 10 - startRow)).map((r) => cellsOf(r).map((c) => c.text));
  const idx = top.findIndex((r) => r.some((h) => h.trim() === '품목') && r.some((h) => h.trim() === '판매단가'));
  const headerFound = idx >= 0;
  const headerRow = startRow + (headerFound ? idx : 0) + 1;
  const cols = colsFromHeader(top[headerFound ? idx : 0] ?? []);

  const rows: SheetRow[] = [];
  const formats: (sheets_v4.Schema$NumberFormat | null)[][] = [];
  let lastIndex = -1;
  rowData.forEach((r, i) => {
    const rowNumber = startRow + i + 1;
    if (rowNumber <= headerRow) return;
    if ((r?.values ?? []).some((v) => String(v?.formattedValue ?? '') !== '' || v?.userEnteredValue?.formulaValue)) lastIndex = i;
  });
  for (let i = 0; i <= lastIndex; i++) {
    const rowNumber = startRow + i + 1;
    if (rowNumber <= headerRow) continue;
    rows.push({ rowNumber, cells: cellsOf(rowData[i]) });
    if (forWrite) formats.push((rowData[i]?.values ?? []).map((v) => v?.userEnteredFormat?.numberFormat ?? null));
  }
  const sheetGid = sheet.properties?.title === TAB ? (sheet.properties.sheetId ?? 0) : null;
  return { sheetGid, headerFound, headerRow, cols, rows, formats };
}

function textAt(row: SheetRow, col: number): string {
  return col >= 0 ? (row.cells[col]?.text ?? '').trim() : '';
}

/**
 * 목록 — 탭 전체 읽기 1번. 칸이 하나도 안 찬 줄은 뺌. 그 줄에서 수식인 칸은 formulaFields 로(화면이 읽기 전용).
 * '비고' 머리칸이 없으면 noteColumn=false(화면이 비고 칸을 숨기고 안내 한 줄).
 */
export async function listConsumablesFromSheet(): Promise<ConsumablesRead> {
  const snap = await readTab(false);
  const { cols } = snap;
  const items: ConsumableItem[] = [];
  for (const row of snap.rows) {
    const item = { rowNumber: row.rowNumber, formulaFields: [] as ConsumableField[] } as ConsumableItem;
    let any = false;
    for (const f of CONSUMABLE_FIELDS) {
      const v = textAt(row, cols[f]);
      item[f] = v;
      if (v !== '') any = true;
      if (cols[f] >= 0 && row.cells[cols[f]]?.formula) item.formulaFields.push(f);
    }
    if (any) items.push(item);
  }
  return { items, noteColumn: cols.note >= 0, headerRow: snap.headerRow };
}

// ───────── 쓰기 공통 ─────────

function values(input: ConsumableInput): ConsumableValues {
  const out = {} as ConsumableValues;
  for (const f of CONSUMABLE_FIELDS) out[f] = typeof input?.[f] === 'string' ? input[f] : '';
  return out;
}

function requireWritableHeader(snap: TabSnapshot): void {
  if (!snap.headerFound || !keyColumnsReady(snap.cols)) {
    throw new ConsumablesWriteRefused(
      'bad_header',
      `시트 '${TAB}' 머리줄(품목·판매단가가 있는 줄)을 못 찾았거나 칸 이름이 달라 아무것도 안 썼어요 — 시트 머리줄을 확인해 주세요.`,
    );
  }
}

/** 쓰기 직전 방어 — 허용 칸(머리줄 이름으로 찾은 11칸) 밖이면 아무것도 안 쓰고 throw */
function assertWritable(snap: TabSnapshot, writes: readonly CellWrite[]): void {
  const bad = findForbiddenWrite(writes, snap.cols);
  if (bad) {
    console.error('[consumables] 앱이 쓰면 안 되는 칸을 쓰려 해서 멈춤:', columnLetter(Math.max(0, bad.col)), bad.field);
    throw new ConsumablesWriteRefused('bad_header', `시트 ${columnLetter(Math.max(0, bad.col))}칸은 앱이 쓰면 안 되는 칸이라 저장을 멈췄어요 — 시트 머리줄을 확인해 주세요.`);
  }
}

type RowWrite = { rowNumber: number; writes: CellWrite[] };

/** 이미 있는 줄의 바뀐 칸만 — 요청 1번, 칸마다 한 칸 범위('탭'!D7), RAW. 칸이 없으면 부르지 않음 */
async function writeExistingCells(snap: TabSnapshot, rowWrites: readonly RowWrite[]): Promise<void> {
  const data = rowWrites.flatMap((rw) => {
    assertWritable(snap, rw.writes);
    return rw.writes.map((w) => ({ range: `${quoteTab(TAB)}!${columnLetter(w.col)}${rw.rowNumber}`, values: [[w.value]] }));
  });
  if (data.length === 0) return;
  try {
    await getSheetsClient().spreadsheets.values.batchUpdate({
      spreadsheetId: requireSheetId(),
      requestBody: { valueInputOption: 'RAW', data },
    });
  } catch (err) {
    // 다시 하면 이미 된 칸은 "이미 새 값"이라 건너뛰고 이어서 씀
    throw plainError(err);
  }
}

type PlannedRow = { rowNumber: number; writes: CellWrite[]; formulaSkipped: ConsumableField[] };

function planOne(snap: TabSnapshot, hint: number, before: ConsumableValues, desired: ConsumableValues): PlannedRow {
  if (!Number.isInteger(hint) || hint <= snap.headerRow) {
    throw new ConsumablesWriteRefused('invalid', `줄 번호가 이상해요(${hint}) — 화면을 새로 읽은 뒤 다시 해 주세요.`);
  }
  if (!hasIdentity(snap.cols, before)) {
    throw new ConsumablesWriteRefused('invalid', `${hint}번째 줄을 알아볼 칸(구분·품목·모델명 등)이 비어 있어 앱에서 고치지 않았어요 — 시트에서 직접 고쳐 주세요.`);
  }
  const found = locateRow({ rows: snap.rows, hint, headerRow: snap.headerRow, cols: snap.cols, before, desired });
  if (found.kind === 'not_found') {
    throw new ConsumablesWriteRefused(
      'row_moved',
      `시트에서 이 줄(원래 ${hint}번째 줄)을 찾지 못했어요 — 그 사이 줄이 바뀐 것 같아요. 화면을 새로 읽은 뒤 다시 해 주세요.`,
    );
  }
  if (found.kind === 'ambiguous') {
    throw new ConsumablesWriteRefused(
      'ambiguous',
      `시트에서 원래 ${hint}번째 줄과 같은 줄이 ${found.count}개라 어느 줄인지 못 정했어요 — 아무것도 안 썼어요. 화면을 새로 읽은 뒤 다시 해 주세요.`,
    );
  }
  if (found.moved) console.warn('[consumables] 줄 위치가 바뀌어 다시 찾음:', hint, '→', found.rowNumber);
  const row = snap.rows.find((r) => r.rowNumber === found.rowNumber)!;
  const plan = planRowUpdate({ cols: snap.cols, cells: row.cells, before, desired });
  if (plan.kind !== 'write') throw refusalFor(plan, found.rowNumber, snap.headerRow);
  return { rowNumber: found.rowNumber, writes: plan.writes, formulaSkipped: plan.formulaSkipped };
}

export type ConsumableWriteOutcome = {
  /** 쓴 줄(새 줄이면 그 줄 번호) */
  rowNumber: number;
  /** 실제로 쓴 칸 수 — 0 이면 쓰기 API 를 안 부름 */
  cells: number;
  /** 시트 수식이라 건너뛴 칸(마진) */
  formulaSkipped: ConsumableField[];
};

// ───────── 새 줄 ─────────

/**
 * 새 줄 — 예전엔 values.append(INSERT_ROWS)가 중간 빈 줄 때문에 엉뚱한 자리에 끼워 넣어 아래 줄을 밀었음(실제 사고) → 마지막 줄 다음을 직접 계산.
 * 쓰기 직전 탭 전체를 다시 읽어 마지막 줄(머리 밖 칸·수식 포함)을 확인 → 그 다음 줄에 값 있는 아는 칸만 한 칸씩, 수식 안 붙임.
 * spreadsheets.batchUpdate updateCells 1번(요청 묶음은 다 되거나 하나도 안 됨): 글자 = stringValue(해석 안 함 — RAW 와 같음),
 * 가격·마진 숫자 = numberValue + 같은 열 위 줄의 표시 형식(예전 USER_ENTERED 가 "₩ 18,480"을 통화 숫자로 바꿔 주던 것과 같은 모양).
 */
export async function createConsumableInSheet(input: ConsumableInput): Promise<ConsumableWriteOutcome> {
  const desired = values(input);
  const snap = await readTab(true);
  requireWritableHeader(snap);
  if (snap.sheetGid === null) throw new Error(`"${TAB}" 시트 번호를 못 읽어 새 줄을 쓰지 않았어요.`);
  const rowNumber = nextRowNumber(snap.rows, snap.headerRow);
  if (rowNumber <= snap.headerRow) throw new ConsumablesWriteRefused('invalid', '새 줄 위치가 이상해 아무것도 안 썼어요.');

  // 칸마다 숫자로 쓸지·붙일 표시 형식 = 같은 열에서 가장 가까운 위 줄의 숫자 표시 형식
  const refFormat: Partial<Record<ConsumableField, sheets_v4.Schema$NumberFormat>> = {};
  for (const f of ['purchasePrice', 'salePrice', 'margin', 'internetPrice'] as const) {
    const col = snap.cols[f];
    if (col < 0) continue;
    for (let i = snap.formats.length - 1; i >= 0; i--) {
      const fmt = snap.formats[i]?.[col];
      if (fmt && NUMERIC_FORMAT_TYPES.has(String(fmt.type ?? ''))) {
        refFormat[f] = { type: fmt.type, ...(fmt.pattern ? { pattern: fmt.pattern } : {}) };
        break;
      }
    }
  }
  const numeric: Partial<Record<ConsumableField, boolean>> = {};
  for (const f of CONSUMABLE_FIELDS) numeric[f] = Boolean(refFormat[f]);

  const plan = planNewRow({ cols: snap.cols, desired, numeric });
  if (plan.kind !== 'write') throw refusalFor(plan, rowNumber, snap.headerRow);
  assertWritable(snap, plan.writes);
  if (plan.writes.length === 0) throw new ConsumablesWriteRefused('invalid', '적은 값이 없어 새 줄을 만들지 않았어요.');

  const gid = snap.sheetGid;
  const requests: sheets_v4.Schema$Request[] = plan.writes.map((w) => {
    const isNumber = typeof w.value === 'number';
    const fmt = isNumber ? refFormat[w.field] : undefined;
    return {
      updateCells: {
        range: { sheetId: gid, startRowIndex: rowNumber - 1, endRowIndex: rowNumber, startColumnIndex: w.col, endColumnIndex: w.col + 1 },
        rows: [
          {
            values: [
              {
                userEnteredValue: isNumber ? { numberValue: w.value as number } : { stringValue: String(w.value) },
                ...(fmt ? { userEnteredFormat: { numberFormat: fmt } } : {}),
              },
            ],
          },
        ],
        fields: fmt ? 'userEnteredValue,userEnteredFormat.numberFormat' : 'userEnteredValue',
      },
    };
  });
  try {
    await getSheetsClient().spreadsheets.batchUpdate({ spreadsheetId: requireSheetId(), requestBody: { requests } });
  } catch (err) {
    throw plainError(err);
  }
  return { rowNumber, cells: plan.writes.length, formulaSkipped: [] };
}

// ───────── 이미 있는 줄 고치기 ─────────

/** 한 줄 고치기 — rowNumber·before(화면이 열 때 값)·새 값. 바뀐 칸만, 수식 칸 안 씀 */
export async function updateConsumableInSheet(
  rowNumber: number,
  before: ConsumableInput,
  input: ConsumableInput,
): Promise<ConsumableWriteOutcome> {
  const snap = await readTab(true);
  requireWritableHeader(snap);
  const planned = planOne(snap, rowNumber, values(before), values(input));
  await writeExistingCells(snap, [planned]);
  return { rowNumber: planned.rowNumber, cells: planned.writes.length, formulaSkipped: planned.formulaSkipped };
}

/**
 * 여러 줄 고치기(일괄 수정) — 읽기 1번으로 줄마다 확인·계획 → 하나라도 거절이면 아무것도 안 씀 → 쓰기 1번(values.batchUpdate RAW 한 칸씩).
 */
export async function updateConsumablesInSheet(
  updates: { rowNumber: number; before: ConsumableInput; input: ConsumableInput }[],
): Promise<{ rows: number; cells: number; unchanged: number; formulaSkipped: number }> {
  if (updates.length === 0) return { rows: 0, cells: 0, unchanged: 0, formulaSkipped: 0 };
  const hints = new Set<number>();
  for (const u of updates) {
    if (hints.has(u.rowNumber)) throw new ConsumablesWriteRefused('invalid', `같은 줄(${u.rowNumber}번째)이 두 번 들어왔어요 — 아무것도 안 썼어요.`);
    hints.add(u.rowNumber);
  }
  const snap = await readTab(true);
  requireWritableHeader(snap);
  const planned = updates.map((u) => planOne(snap, u.rowNumber, values(u.before), values(u.input)));
  const targets = new Set<number>();
  for (const p of planned) {
    if (targets.has(p.rowNumber)) {
      throw new ConsumablesWriteRefused('ambiguous', `두 항목이 시트의 같은 줄(${p.rowNumber}번째)을 가리켜 아무것도 안 썼어요 — 화면을 새로 읽은 뒤 다시 해 주세요.`);
    }
    targets.add(p.rowNumber);
  }
  await writeExistingCells(snap, planned);
  const written = planned.filter((p) => p.writes.length > 0);
  return {
    rows: written.length,
    cells: written.reduce((n, p) => n + p.writes.length, 0),
    unchanged: planned.length - written.length,
    formulaSkipped: planned.filter((p) => p.formulaSkipped.length > 0).length,
  };
}

// ───────── 지우기 ─────────

/**
 * 여러 줄 지우기 — 읽기 1번(탭 번호도 같이) → 줄마다 before 대조(안 맞으면 거절, 다시 찾지 않음) → 큰 번호부터 deleteDimension 한 요청.
 * 낮은 줄을 먼저 지우면 그 아래 줄 번호가 밀려 나머지가 어긋나므로 내림차순(요청 묶음 안은 순서대로 적용).
 */
export async function deleteConsumablesInSheet(
  targets: { rowNumber: number; before: ConsumableInput }[],
): Promise<{ deleted: number }> {
  if (targets.length === 0) return { deleted: 0 };
  const snap = await readTab(false);
  requireWritableHeader(snap);
  if (snap.sheetGid === null) throw new Error(`"${TAB}" 시트 번호를 못 읽어 줄을 지우지 않았어요.`);
  const plan = planDeletes({
    rows: snap.rows,
    headerRow: snap.headerRow,
    cols: snap.cols,
    requests: targets.map((t) => ({ rowNumber: t.rowNumber, before: values(t.before) })),
  });
  if (plan.kind === 'bad_row') {
    throw new ConsumablesWriteRefused('invalid', `줄 번호가 이상해요(${plan.rowNumber}) — 아무것도 안 지웠어요.`);
  }
  if (plan.kind === 'mismatch') {
    throw new ConsumablesWriteRefused(
      'row_moved',
      `시트의 ${plan.rowNumber}번째 줄이 화면에 보이던 줄과 달라(그 사이 줄이 바뀐 것 같아요) 아무것도 안 지웠어요 — 화면을 새로 읽은 뒤 다시 해 주세요.`,
    );
  }
  if (plan.kind === 'unknown_values') {
    throw new ConsumablesWriteRefused(
      'invalid',
      `${plan.rowNumber}번째 줄의 ${columnLetter(plan.col)}칸에 앱이 모르는 값이 있어 줄을 지우지 않았어요 — 시트에서 직접 확인하고 지워 주세요.`,
    );
  }
  const gid = snap.sheetGid;
  try {
    await getSheetsClient().spreadsheets.batchUpdate({
      spreadsheetId: requireSheetId(),
      requestBody: {
        requests: plan.rowNumbers.map((rowNumber) => ({
          deleteDimension: { range: { sheetId: gid, dimension: 'ROWS', startIndex: rowNumber - 1, endIndex: rowNumber } },
        })),
      },
    });
  } catch (err) {
    throw plainError(err);
  }
  return { deleted: plan.rowNumbers.length };
}
