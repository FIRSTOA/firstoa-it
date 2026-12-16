import 'server-only';
import type { sheets_v4 } from 'googleapis';
import { columnLetter, getSheetsClient, isGoogleServiceAccountConfigured } from '@/lib/googleAuth';
import { ITEM_CATALOG_TAB, ITEM_CATALOG_WRITE_ENABLED } from './itemCatalogConfig';
import {
  ITEM_CATALOG_COLS,
  ITEM_CATALOG_LABELS,
  ITEM_CATALOG_ROW_WIDTH,
  ITEM_CATALOG_SOURCE,
  buildCatalogValues,
  cellAt,
  checkFixAllowed,
  checkHeaderCells,
  checkInch,
  checkModelName,
  findForbiddenWrite,
  findHeaderRow,
  findModelRows,
  guessInchFromModel,
  inchCellState,
  isAppNote,
  isItemCatalogCategory,
  isWritableColumnRange,
  nextRowNumber,
  planInchWrite,
  planNewRowWrites,
  rawModelOf,
  sheetMatchKey,
  textAt,
  type CatalogCell,
  type CatalogRow,
  type CatalogWrite,
  type ItemCatalogCategory,
} from './itemCatalog';

/**
 * IT재고 워크북 '품목항목' 탭(모델 사전) **읽기 1번 / 쓰기 1번** — 이 파일이 그 탭을 건드리는 유일한 곳.
 * 설계 docs/tasks/2026-12-16-screen-inch-register.md §5.
 *
 * 지키는 규칙(연동희 검사 조건)
 * - `values.append`·행 삽입(INSERT_ROWS)을 **안 씁니다**. 새 줄 = 탭을 읽어 "값·수식이 있는 마지막 줄 + 1".
 *   그리드 줄 수가 모자랄 때만 같은 batchUpdate 맨 앞에 `appendDimension ROWS` 한 번.
 * - 쓰기는 `spreadsheets.batchUpdate` 의 `updateCells` + `fields:'userEnteredValue'` 만 — 서식·메모·검증은 안 건드립니다.
 * - 쓰기 범위는 **A~R(0~17)뿐**, S(주사율)·T(=IMAGE 수식) 이상은 어떤 경로로도 멈춥니다.
 * - D는 `numberValue`(10.0~110.0), 나머지는 `stringValue`. USER_ENTERED·RAW 문자열 경로는 안 씁니다.
 * - 새 줄은 **A~R 한 줄을 한 요청**으로(빈 칸은 `{}`) — 동시에 써도 칸이 섞인 줄이 안 생깁니다.
 * - 쓰기 직전 탭을 **새로 읽어** 탭·sheetId·머리줄(맨 위 5줄 안, A '품목'·D '화면…'·E '모델명'·Q '출처'·R '비고')을 확인하고,
 *   줄 번호를 믿지 않고 **모델 열쇠로 다시 찾습니다**(없거나 둘 이상이면 거절).
 * - 거절은 값으로 돌려주지 않고 `ItemCatalogWriteRefused` 로 **던집니다**(문구엔 줄 번호·칸 이름·모델명만).
 * - 읽은 결과를 캐시·모듈 변수에 보관하지 않습니다. 로그는 `[item-catalog]` code·건수·ms 만.
 */

// lib/inventory/sheets.ts:43 과 같은 값(그 파일은 다른 작업이 들고 있어 한 글자도 안 고치고 두 줄만 베껴 씀)
const SHEET_ID = process.env.GOOGLE_INVENTORY_SHEET_ID || process.env.GOOGLE_RENTAL_SHEET_ID;

export function isItemCatalogSheetConfigured(): boolean {
  return Boolean(SHEET_ID) && isGoogleServiceAccountConfigured();
}

function requireSheetId(): string {
  if (!SHEET_ID) throw new Error('GOOGLE_INVENTORY_SHEET_ID(또는 GOOGLE_RENTAL_SHEET_ID) 환경변수가 없어요.');
  return SHEET_ID;
}

/** 범위 글자용 탭 이름 — 작은따옴표로 감쌈 */
function quoteTab(tab: string): string {
  return `'${tab.replace(/'/g, "''")}'`;
}

// ───────── 거절·오류 ─────────

export type ItemCatalogRefusalKind =
  /** 스위치가 꺼져 있음(키·fetch 전에 멈춤) */
  | 'write_off'
  /** 탭·sheetId·머리줄이 기대와 다름 */
  | 'bad_header'
  /** 같은 모델 줄이 2개 이상 */
  | 'duplicate'
  /** 글자만 다른 같은 모델 줄이 있음(시트에서 글자를 맞춰야 함) */
  | 'similar'
  /** D칸에 이미 값이 있음(사람이 적은 값은 안 덮음) */
  | 'has_value'
  /** D칸이 수식 */
  | 'formula'
  /** 그 모델 줄을 못 찾음(고치기) */
  | 'row_missing'
  /** 앱이 적은 줄이 아니거나 그 사이 값이 바뀜(고치기) */
  | 'cannot_fix'
  /** 값·줄 번호가 이상함 */
  | 'invalid';

/** 시트에 **한 칸도 안 쓰고** 멈춘 이유 — 반드시 던짐. message 엔 줄 번호·칸 이름·모델명만 */
export class ItemCatalogWriteRefused extends Error {
  readonly kind: ItemCatalogRefusalKind;
  constructor(kind: ItemCatalogRefusalKind, message: string) {
    super(message);
    this.name = 'ItemCatalogWriteRefused';
    this.kind = kind;
  }
}

export function isItemCatalogWriteRefused(err: unknown): err is ItemCatalogWriteRefused {
  return err instanceof ItemCatalogWriteRefused || (err instanceof Error && err.name === 'ItemCatalogWriteRefused' && 'kind' in err);
}

/** 쓰기 요청을 보낸 뒤 응답을 못 받음 — 썼는지 모름(사람이 시트를 봐야 함) */
export class ItemCatalogWriteUncertain extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ItemCatalogWriteUncertain';
  }
}

export function isItemCatalogWriteUncertain(err: unknown): err is ItemCatalogWriteUncertain {
  return err instanceof ItemCatalogWriteUncertain || (err instanceof Error && err.name === 'ItemCatalogWriteUncertain');
}

/**
 * 구글 API 오류 → 상태·문구만 남긴 오류(구글 오류 객체엔 보낸 요청 본문이 붙어 있어 그대로 로그에 찍으면 값이 샘).
 * lib/inventory/consumablesSheet.ts plainError 와 같은 방식.
 */
function plainError(err: unknown): Error & { status?: number } {
  if (isItemCatalogWriteRefused(err) || isItemCatalogWriteUncertain(err)) return err;
  const e = (typeof err === 'object' && err !== null ? err : {}) as {
    status?: unknown;
    code?: unknown;
    response?: { status?: unknown } | null;
  };
  let status: number | undefined;
  for (const v of [e.response?.status, e.status, e.code]) {
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{3}$/.test(v) ? Number(v) : NaN;
    if (n >= 400 && n < 600) {
      status = n;
      break;
    }
  }
  const out = new Error(err instanceof Error ? err.message : String(err)) as Error & { status?: number };
  if (status !== undefined) out.status = status;
  return out;
}

/** 한도(429)인지 — 다시 시도하지 않고 "안 썼어요" 로 알림 */
export function isQuotaError(err: unknown): boolean {
  const status = (err as { status?: unknown })?.status;
  if (status === 429) return true;
  const msg = err instanceof Error ? err.message : '';
  return /\b429\b|quota|rate limit|RESOURCE_EXHAUSTED/i.test(msg);
}

// ───────── 읽기 ─────────

const READ_FIELDS =
  'sheets(properties(sheetId,title,gridProperties(rowCount)),data(startRow,rowData(values(formattedValue,userEnteredValue(numberValue,formulaValue)))))';

type CatalogSnapshot = {
  sheetId: number | null;
  /** 그리드 줄 수(appendDimension 판단용) */
  rowCount: number;
  headerRow: number;
  headerError: 'not_found' | 'ambiguous' | 'bad_cells' | null;
  /** 머리줄 글자가 다를 때 사람 안내용(칸 글자·기대 글자만) */
  headerDetail: string;
  /** 머리줄 아래, 값·수식이 있는 마지막 줄까지 */
  rows: CatalogRow[];
};

function cellsOf(r: sheets_v4.Schema$RowData | undefined): CatalogCell[] {
  return (r?.values ?? []).map((v) => ({
    text: String(v?.formattedValue ?? ''),
    formula: Boolean(v?.userEnteredValue?.formulaValue),
    num: typeof v?.userEnteredValue?.numberValue === 'number' ? v.userEnteredValue.numberValue : null,
  }));
}

/**
 * 탭 전체를 `spreadsheets.get` **1번**(보이는 글자 + 수식 여부 + 숫자 값 + 그리드 줄 수). 결과는 보관하지 않습니다(캐시 0).
 * 머리줄은 **맨 위 5줄 안에서만** 찾고, 후보가 둘이거나 못 찾으면 headerError 로 알립니다(쓰기는 거기서 멈춤).
 */
async function readTab(): Promise<CatalogSnapshot> {
  let res: { data: sheets_v4.Schema$Spreadsheet };
  try {
    res = await getSheetsClient().spreadsheets.get({
      spreadsheetId: requireSheetId(),
      ranges: [quoteTab(ITEM_CATALOG_TAB)],
      includeGridData: true,
      fields: READ_FIELDS,
    });
  } catch (err) {
    throw plainError(err);
  }
  const list = res.data.sheets ?? [];
  const sheet = list.find((s) => s.properties?.title === ITEM_CATALOG_TAB);
  if (!sheet) throw new Error(`"${ITEM_CATALOG_TAB}" 탭을 찾지 못했어요.`);
  const grid = sheet.data?.[0];
  const startRow = grid?.startRow ?? 0; // 0 이면 응답에서 빠짐
  const rowData = grid?.rowData ?? [];
  const sheetId = typeof sheet.properties?.sheetId === 'number' ? sheet.properties.sheetId : null;
  const rowCount = Number(sheet.properties?.gridProperties?.rowCount ?? 0);

  const topCount = Math.max(0, 5 - startRow);
  const top = rowData.slice(0, topCount).map((r) => cellsOf(r).map((c) => c.text));
  const found = findHeaderRow(top, startRow + 1);

  let headerRow = 0;
  let headerError: CatalogSnapshot['headerError'] = null;
  let headerDetail = '';
  if (!found.ok) {
    headerError = found.reason;
    headerDetail =
      found.reason === 'ambiguous'
        ? `맨 위 5줄 안에 머리줄처럼 보이는 줄이 ${found.count}개예요.`
        : `맨 위 5줄 안에서 A칸 '품목' · E칸 '모델명' 인 줄을 못 찾았어요.`;
  } else {
    headerRow = found.headerRow;
    const check = checkHeaderCells(top[headerRow - startRow - 1] ?? []);
    if (!check.ok) {
      headerError = 'bad_cells';
      headerDetail = `머리줄(${headerRow}행) ${columnLetter(check.col)}칸이 '${check.want}' 가 아니에요(지금 '${check.got}').`;
    }
  }

  const rows: CatalogRow[] = [];
  if (headerRow > 0) {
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
    }
  }
  return { sheetId, rowCount, headerRow, headerError, headerDetail, rows };
}

/** 화면으로 보내는 '품목항목' 한 줄 — A·B·C·D·E·Q·R 일곱 칸만(다른 칸은 안 내보냄) */
export type CatalogRowView = {
  rowNumber: number;
  item: string;
  maker: string;
  gubun: string;
  /** D칸 보이는 글자 */
  inchText: string;
  inchFormula: boolean;
  /** E칸 원문(앞뒤 공백도 그대로 — 그래야 글자가 다른 줄을 눈으로 봄) */
  model: string;
  source: string;
  note: string;
  /** 앱이 적은 줄(출처 'IT앱' + 비고 꼴) — [인치 고치기] 가 되는 줄 */
  appRow: boolean;
};

function viewOf(row: CatalogRow): CatalogRowView {
  const source = textAt(row, ITEM_CATALOG_COLS.source);
  const note = textAt(row, ITEM_CATALOG_COLS.note);
  return {
    rowNumber: row.rowNumber,
    item: textAt(row, ITEM_CATALOG_COLS.item),
    maker: textAt(row, ITEM_CATALOG_COLS.maker),
    gubun: textAt(row, ITEM_CATALOG_COLS.gubun),
    inchText: textAt(row, ITEM_CATALOG_COLS.inch),
    inchFormula: inchCellState(row) === 'formula',
    model: rawModelOf(row),
    source,
    note,
    appRow: source === ITEM_CATALOG_SOURCE && isAppNote(note),
  };
}

export type ItemCatalogView = {
  tab: string;
  headerRow: number;
  headerError: 'not_found' | 'ambiguous' | 'bad_cells' | null;
  headerDetail: string;
  /** 시트 MATCH 가 찾아 줄 줄(0·1·2+) */
  rows: CatalogRowView[];
  /** 열쇠는 같은데 글자가 달라 MATCH 가 못 찾는 줄 */
  similar: CatalogRowView[];
  /** 같은 품목의 최근 줄 하나(글자 관례를 눈으로 보라고) */
  sample: CatalogRowView | null;
  /** 새 줄이 들어갈 자리 */
  nextRow: number;
  rowCount: number;
  /** 모델 이름에서 보이는 인치 제안(미리 채우지 않음) */
  suggestInch: number | null;
};

/**
 * 창을 열 때 **한 번** — 그 모델 줄이 있는지/D가 비었는지/줄이 둘인지/머리줄이 이상한지. 쓰기는 안 함.
 */
export async function readItemCatalogView(input: { model: string; category: ItemCatalogCategory }): Promise<ItemCatalogView> {
  const started = Date.now();
  const snap = await readTab();
  const model = input.model;
  const { exact, similar } =
    snap.headerRow > 0 ? findModelRows(snap.rows, snap.headerRow, model) : { exact: [] as CatalogRow[], similar: [] as CatalogRow[] };

  let sample: CatalogRow | null = null;
  if (snap.headerRow > 0) {
    for (let i = snap.rows.length - 1; i >= 0; i--) {
      const r = snap.rows[i];
      if (textAt(r, ITEM_CATALOG_COLS.item) !== input.category) continue;
      if (rawModelOf(r).trim() === '' || textAt(r, ITEM_CATALOG_COLS.inch) === '') continue;
      sample = r;
      break;
    }
  }
  console.log(`[item-catalog] code=read rows=${snap.rows.length} ms=${Date.now() - started}`);
  return {
    tab: ITEM_CATALOG_TAB,
    headerRow: snap.headerRow,
    headerError: snap.headerError,
    headerDetail: snap.headerDetail,
    rows: exact.map(viewOf),
    similar: similar.map(viewOf),
    sample: sample ? viewOf(sample) : null,
    nextRow: snap.headerRow > 0 ? nextRowNumber(snap.rows, snap.headerRow) : 0,
    rowCount: snap.rowCount,
    suggestInch: guessInchFromModel(model, input.category),
  };
}

/** '품목항목' 탭을 통째로 읽은 결과(①단계 담기용) — 줄은 머리줄 아래 전부, 칸은 CatalogRowView 일곱 칸만 */
export type ItemCatalogAllRows = {
  tab: string;
  headerRow: number;
  /** 그리드 줄 수(담기 기록용 — 쓰기 판단에는 안 씀) */
  rowCount: number;
  rows: CatalogRowView[];
};

/**
 * '품목항목' 탭 **전부 읽기 — 쓰기 0**. 시트 → 앱 DB 담기(①단계, lib/inventory/importFromSheets.ts)가 부르는 길입니다.
 *
 * - 위 readItemCatalogView 와 **같은 readTab() 한 번**(spreadsheets.get 1회)·같은 머리줄 찾기를 그대로 씁니다. 캐시 0.
 * - 머리줄이 달라졌으면 assertHeader 가 던집니다(그 탭은 담지 않음 — 칸 자리가 밀린 값을 담으면 대조가 통째로 틀어짐).
 * - **쓰기 스위치(ITEM_CATALOG_WRITE_ENABLED)와 상관없습니다** — 읽기만이라 꺼져 있어도 읽힙니다(assertSwitchOn 안 부름).
 */
export async function readItemCatalogAllRows(): Promise<ItemCatalogAllRows> {
  const started = Date.now();
  const snap = await readTab();
  assertHeader(snap);
  const rows = snap.rows.map(viewOf);
  console.log(`[item-catalog] code=read_all rows=${rows.length} ms=${Date.now() - started}`);
  return { tab: ITEM_CATALOG_TAB, headerRow: snap.headerRow, rowCount: snap.rowCount, rows };
}

// ───────── 쓰기 공통 ─────────

function refuse(kind: ItemCatalogRefusalKind, message: string): never {
  throw new ItemCatalogWriteRefused(kind, message);
}

/** 첫 줄 스위치 — 꺼져 있으면 시트 키도 안 읽고 멈춤 */
function assertSwitchOn(): void {
  if (!ITEM_CATALOG_WRITE_ENABLED) {
    refuse('write_off', `지금은 시트 '${ITEM_CATALOG_TAB}' 에 쓰기가 꺼져 있어요 — 아무것도 안 썼어요.`);
  }
}

function assertHeader(snap: CatalogSnapshot): void {
  if (snap.sheetId === null) refuse('bad_header', `시트 '${ITEM_CATALOG_TAB}' 탭 번호를 못 읽어 아무것도 안 썼어요.`);
  if (snap.headerError || snap.headerRow <= 0) {
    refuse('bad_header', `시트 '${ITEM_CATALOG_TAB}' 머리줄이 달라져 아무것도 안 썼어요 — ${snap.headerDetail}`);
  }
}

/** 쓰기 직전 방어 — 아는 칸·A~R·값 종류(D만 숫자)까지 확인. 어긋나면 한 칸도 안 씀 */
function assertWritable(writes: readonly CatalogWrite[]): void {
  const bad = findForbiddenWrite(writes);
  if (bad) {
    console.error('[item-catalog] code=forbidden_cell col=', columnLetter(Math.max(0, bad.col)));
    refuse(
      'invalid',
      `시트 ${columnLetter(Math.max(0, bad.col))}칸은 앱이 쓰면 안 되는 칸이라 멈췄어요 — 아무것도 안 썼어요.`,
    );
  }
}

function rowNumbersText(rows: readonly CatalogRow[]): string {
  return rows.map((r) => `${r.rowNumber}행`).join(', ');
}

/** 한 칸짜리 updateCells(범위 방어 포함) */
function oneCellRequest(sheetId: number, rowNumber: number, write: CatalogWrite): sheets_v4.Schema$Request {
  if (!isWritableColumnRange(write.col, write.col + 1)) {
    refuse('invalid', `시트 ${columnLetter(Math.max(0, write.col))}칸은 앱이 쓸 수 없는 자리예요 — 아무것도 안 썼어요.`);
  }
  return {
    updateCells: {
      range: {
        sheetId,
        startRowIndex: rowNumber - 1,
        endRowIndex: rowNumber,
        startColumnIndex: write.col,
        endColumnIndex: write.col + 1,
      },
      rows: [
        {
          values: [
            { userEnteredValue: typeof write.value === 'number' ? { numberValue: write.value } : { stringValue: String(write.value) } },
          ],
        },
      ],
      fields: 'userEnteredValue',
    },
  };
}

/** 새 줄 A~R 한 줄을 한 요청으로(빈 칸은 `{}`) — 동시에 써도 칸이 섞인 줄이 안 생김 */
function wholeRowRequest(sheetId: number, rowNumber: number, writes: readonly CatalogWrite[]): sheets_v4.Schema$Request {
  if (!isWritableColumnRange(0, ITEM_CATALOG_ROW_WIDTH)) {
    refuse('invalid', '쓰려는 칸 범위가 A~R 밖이라 아무것도 안 썼어요.');
  }
  const values: sheets_v4.Schema$CellData[] = [];
  for (let col = 0; col < ITEM_CATALOG_ROW_WIDTH; col++) {
    const w = writes.find((x) => x.col === col);
    values.push(
      w ? { userEnteredValue: typeof w.value === 'number' ? { numberValue: w.value } : { stringValue: String(w.value) } } : {},
    );
  }
  return {
    updateCells: {
      range: { sheetId, startRowIndex: rowNumber - 1, endRowIndex: rowNumber, startColumnIndex: 0, endColumnIndex: ITEM_CATALOG_ROW_WIDTH },
      rows: [{ values }],
      fields: 'userEnteredValue',
    },
  };
}

async function sendRequests(requests: sheets_v4.Schema$Request[]): Promise<void> {
  try {
    await getSheetsClient().spreadsheets.batchUpdate({ spreadsheetId: requireSheetId(), requestBody: { requests } });
  } catch (err) {
    const e = plainError(err);
    // 429·한도는 구글이 받기 전에 거절한 것 → 안 썼음. 5xx·끊김·시간 초과는 **썼는지 모름**(다시 시도하지 않음).
    if (isQuotaError(e)) throw e;
    const status = e.status;
    if (status === undefined || status >= 500) {
      throw new ItemCatalogWriteUncertain('시트에서 답이 안 와서 썼는지 모르겠어요 — 시트를 열어 확인한 뒤 다시 해 주세요.');
    }
    throw e;
  }
}

export type CatalogWriteOutcome = {
  mode: 'new_row' | 'fill_inch' | 'fix_inch';
  rowNumber: number;
  /** 실제로 값을 넣은 칸 수 */
  cells: number;
  /** 쓴 뒤 확인 읽기: 그 줄 E = 방금 쓴 모델 · 같은 모델 줄 1개 · D = 쓴 인치 */
  verified: boolean;
  /** 확인 읽기 자체를 못 함(시트 읽기 실패) */
  verifyFailed: boolean;
};

/**
 * 쓴 뒤 확인 — 탭 1번 다시 읽기. 어긋나면 **재시도 없이** verified=false("충돌 의심")로 알림(등록 결과는 성공 그대로).
 */
async function verifyAfterWrite(rowNumber: number, model: string, inch: number): Promise<{ verified: boolean; verifyFailed: boolean }> {
  try {
    const snap = await readTab();
    if (snap.headerRow <= 0) return { verified: false, verifyFailed: true };
    const row = snap.rows.find((r) => r.rowNumber === rowNumber);
    if (!row) return { verified: false, verifyFailed: false };
    const sameModel = sheetMatchKey(rawModelOf(row)) === sheetMatchKey(model);
    const { exact } = findModelRows(snap.rows, snap.headerRow, model);
    // D는 숫자 칸 — 표시 형식이 어떻든 들어 있는 숫자로 봄(못 읽으면 보이는 글자로 한 번 더)
    const inchCell = cellAt(row.cells, ITEM_CATALOG_COLS.inch);
    const inchOk = inchCell.num === inch || Number(textAt(row, ITEM_CATALOG_COLS.inch)) === inch;
    return { verified: sameModel && exact.length === 1 && inchOk, verifyFailed: false };
  } catch {
    return { verified: false, verifyFailed: true };
  }
}

function requireModel(raw: unknown): string {
  const checked = checkModelName(raw);
  if (!checked.ok) refuse('invalid', `모델명을 시트에 쓸 수 없어요(${checked.reason}) — 아무것도 안 썼어요.`);
  return checked.model;
}

function requireInch(raw: unknown): number {
  const checked = checkInch(raw);
  if (!checked.ok) refuse('invalid', `인치 값이 이상해요(${checked.reason}) — 아무것도 안 썼어요.`);
  return checked.inch;
}

function requireCategory(raw: unknown): ItemCatalogCategory {
  if (!isItemCatalogCategory(raw)) refuse('invalid', '모니터·노트북만 등록할 수 있어요 — 아무것도 안 썼어요.');
  return raw;
}

// ───────── 등록(새 줄 / 빈 D칸 채우기) ─────────

/**
 * 모델 한 줄 등록 — 한 번에 **한 모델만**.
 * 순서: 스위치 → 값 검사 → 탭 새로 읽기 → 머리줄 확인 → 모델 열쇠로 줄 다시 찾기
 *      → (줄 없음) 마지막 줄 + 1 에 A~R 한 줄 / (줄 하나 + D 완전히 빔) D 한 칸 → batchUpdate 1번 → 확인 읽기 1번.
 */
export async function registerModelInchInSheet(input: {
  category: unknown;
  model: unknown;
  maker: unknown;
  inch: unknown;
  assetId: unknown;
  todayShort: string;
}): Promise<CatalogWriteOutcome> {
  assertSwitchOn();
  const started = Date.now();
  const category = requireCategory(input.category);
  const model = requireModel(input.model);
  const inch = requireInch(input.inch);

  const snap = await readTab();
  assertHeader(snap);
  const sheetId = snap.sheetId as number;

  const { exact, similar } = findModelRows(snap.rows, snap.headerRow, model);
  if (exact.length > 1) {
    refuse(
      'duplicate',
      `시트 '${ITEM_CATALOG_TAB}' 에 '${model}' 줄이 ${exact.length}개예요(${rowNumbersText(exact)}) — 시트에서 한 줄만 남겨 주세요. 아무것도 안 썼어요.`,
    );
  }

  let mode: CatalogWriteOutcome['mode'];
  let rowNumber: number;
  let writes: CatalogWrite[];
  const requests: sheets_v4.Schema$Request[] = [];

  if (exact.length === 1) {
    const row = exact[0];
    const state = inchCellState(row);
    if (state === 'formula') {
      refuse('formula', `${row.rowNumber}행 '${ITEM_CATALOG_LABELS.inch}' 칸이 수식이라 앱에서 못 바꿔요 — 아무것도 안 썼어요.`);
    }
    if (state === 'value') {
      refuse(
        'has_value',
        `'${model}' 줄(${row.rowNumber}행)에 이미 ${ITEM_CATALOG_LABELS.inch} 값이 적혀 있어요 — 앱은 사람이 적은 값을 안 바꿔요. 아무것도 안 썼어요.`,
      );
    }
    mode = 'fill_inch';
    rowNumber = row.rowNumber;
    writes = planInchWrite(inch); // D 한 칸만 — 출처(Q)·비고(R)는 안 건드림
    assertWritable(writes);
    requests.push(oneCellRequest(sheetId, rowNumber, writes[0]));
  } else {
    if (similar.length > 0) {
      refuse(
        'similar',
        `시트 '${ITEM_CATALOG_TAB}' 에 글자만 다른 같은 모델 줄이 있어요(${rowNumbersText(similar)}) — 새 줄을 만들지 않았어요. 시트에서 모델명 글자를 '${model}' 과 똑같이 맞춰 주세요.`,
      );
    }
    rowNumber = nextRowNumber(snap.rows, snap.headerRow);
    if (!Number.isInteger(rowNumber) || rowNumber <= snap.headerRow) {
      refuse('invalid', `새 줄 자리(${rowNumber}행)가 머리줄(${snap.headerRow}행) 위라 아무것도 안 썼어요.`);
    }
    mode = 'new_row';
    const values = buildCatalogValues({ category, model, maker: input.maker, inch, assetId: input.assetId, todayShort: input.todayShort });
    writes = planNewRowWrites(values);
    assertWritable(writes);
    // 그리드 줄 수가 모자랄 때만 — 줄 삽입(INSERT_ROWS)이 아니라 맨 아래에 줄을 더함
    if (snap.rowCount > 0 && rowNumber > snap.rowCount) {
      requests.push({ appendDimension: { sheetId, dimension: 'ROWS', length: rowNumber - snap.rowCount } });
    }
    requests.push(wholeRowRequest(sheetId, rowNumber, writes));
  }

  await sendRequests(requests);
  const check = await verifyAfterWrite(rowNumber, model, inch);
  console.log(`[item-catalog] code=${mode} rows=1 cells=${writes.length} ms=${Date.now() - started}`);
  return { mode, rowNumber, cells: writes.length, ...check };
}

// ───────── 고치기(앱이 적은 줄의 D 한 칸만) ─────────

/**
 * [인치 고치기] — 출처(Q)가 정확히 'IT앱' 이고 비고(R)가 앱이 적은 꼴이며, 화면이 본 값(before)이 지금 D와 같을 때만 D 한 칸.
 * 줄 번호는 받지 않고 **모델 열쇠로 다시 찾습니다**(없거나 둘 이상이면 거절).
 */
export async function fixModelInchInSheet(input: {
  category: unknown;
  model: unknown;
  inch: unknown;
  before: unknown;
}): Promise<CatalogWriteOutcome> {
  assertSwitchOn();
  const started = Date.now();
  requireCategory(input.category);
  const model = requireModel(input.model);
  const inch = requireInch(input.inch);

  const snap = await readTab();
  assertHeader(snap);
  const sheetId = snap.sheetId as number;

  const { exact } = findModelRows(snap.rows, snap.headerRow, model);
  if (exact.length === 0) {
    refuse('row_missing', `시트 '${ITEM_CATALOG_TAB}' 에서 '${model}' 줄을 못 찾았어요 — 아무것도 안 썼어요.`);
  }
  if (exact.length > 1) {
    refuse(
      'duplicate',
      `시트 '${ITEM_CATALOG_TAB}' 에 '${model}' 줄이 ${exact.length}개예요(${rowNumbersText(exact)}) — 시트에서 한 줄만 남겨 주세요. 아무것도 안 썼어요.`,
    );
  }
  const row = exact[0];
  const allowed = checkFixAllowed(row, input.before);
  if (!allowed.ok) {
    if (allowed.reason === 'formula') {
      refuse('formula', `${row.rowNumber}행 '${ITEM_CATALOG_LABELS.inch}' 칸이 수식이라 앱에서 못 바꿔요 — 아무것도 안 썼어요.`);
    }
    if (allowed.reason === 'changed') {
      refuse(
        'cannot_fix',
        `그 사이 시트에서 ${row.rowNumber}행 '${ITEM_CATALOG_LABELS.inch}' 칸이 바뀌어 아무것도 안 썼어요 — 화면을 새로 읽은 뒤 다시 해 주세요.`,
      );
    }
    refuse(
      'cannot_fix',
      `${row.rowNumber}행은 앱이 적은 줄이 아니라 앱에서 못 고쳐요(출처 '${ITEM_CATALOG_SOURCE}' 줄만) — 시트에서 고쳐 주세요. 아무것도 안 썼어요.`,
    );
  }

  const writes = planInchWrite(inch);
  assertWritable(writes);
  await sendRequests([oneCellRequest(sheetId, row.rowNumber, writes[0])]);
  const check = await verifyAfterWrite(row.rowNumber, model, inch);
  console.log(`[item-catalog] code=fix_inch rows=1 cells=1 ms=${Date.now() - started}`);
  return { mode: 'fix_inch', rowNumber: row.rowNumber, cells: 1, ...check };
}
