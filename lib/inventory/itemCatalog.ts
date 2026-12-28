/**
 * IT재고 '품목항목' 탭(= 모델 사전)에 **모델 한 줄을 넣어 화면크기(인치)가 수식으로 채워지게** 하는 규칙 — 순수 함수.
 * 설계 docs/tasks/2026-12-16-screen-inch-register.md §4~§7.
 *
 * **실행 import 0** (타입도 밖에서 안 가져옴) — Node 로 바로 돌려 볼 수 있어야 합니다.
 *   예) node --experimental-strip-types lib/inventory/itemCatalog.ts
 * 그래서 `inchLabel`(lib/receivingDetail.ts)·`INTERNAL_STOCK_STATUSES`(lib/filters.ts) 처럼 이미 있는 규칙은
 * **사본을 만들지 않고 부르는 쪽이 넘겨 줍니다**(pickScreenFixRows 의 ScreenFixOptions).
 *
 * 왜 이 표인가
 * - 모니터·노트북의 화면크기 칸은 **시트 수식**입니다(모델명으로 '품목항목' E칸을 찾아 같은 줄 D칸 + "인치").
 *   그래서 기기 줄에는 앱이 못 씁니다(sheets.ts 는 수식 칸을 절대 안 씀) — 고칠 곳은 '품목항목' 표입니다.
 * - 소비자 수식이 `'품목항목'!$D:$D`·`$E:$E` 를 **열 주소로 박아** 두었습니다 → **D·E 자리는 고정**이고,
 *   머리줄 글자는 "기대한 글자일 때만 쓴다"는 확인용입니다(옮겨 가면 멈춤).
 * - 시트 `MATCH(값, 범위, 0)` 은 **대소문자를 안 가리지만 앞뒤 공백은 가리고** `* ? ~` 를 와일드카드로 읽습니다
 *   → 모델명에 그 글자가 있으면 엉뚱한 기기에 인치가 붙으므로 아예 거절합니다(checkModelName).
 *
 * 쓰는 곳: lib/inventory/itemCatalogSheet.ts(시트 읽기·쓰기) · app/inventoryScreenActions.ts(서버 액션) · 화면(목록·등록 창).
 */

// ───────── 칸 자리 · 약속 ─────────

export const ITEM_CATALOG_FIELDS = ['item', 'maker', 'gubun', 'inch', 'model', 'source', 'note'] as const;
export type ItemCatalogField = (typeof ITEM_CATALOG_FIELDS)[number];

/**
 * 0-based 칸 번호 — A 품목 · B 제조사 · C 사양코드/구분 · D 화면(인치) · E 모델명 · Q 출처 · R 비고.
 * (F~P 별칭·CPU·…·확정구분, S 주사율, T 사진(=IMAGE 수식)은 앱이 **안 씁니다**)
 */
export const ITEM_CATALOG_COLS: Record<ItemCatalogField, number> = {
  item: 0,
  maker: 1,
  gubun: 2,
  inch: 3,
  model: 4,
  source: 16,
  note: 17,
};

/** 오류 문구에 쓰는 칸 이름(값은 안 넣음) */
export const ITEM_CATALOG_LABELS: Record<ItemCatalogField, string> = {
  item: '품목',
  maker: '제조사',
  gubun: '사양코드/구분',
  inch: '화면(인치)',
  model: '모델명',
  source: '출처',
  note: '비고',
};

/** 앱이 쓸 수 있는 마지막 칸 = R(17). **S(18 주사율)·T(19 =IMAGE 수식) 이상은 어떤 경로로도 안 씀** */
export const ITEM_CATALOG_MAX_WRITE_COL = 17;
/** 새 줄을 한 요청으로 쓸 때의 칸 수(A~R) — 동시에 쓰더라도 칸이 섞인 줄이 안 생기게 한 줄을 통째로 보냄 */
export const ITEM_CATALOG_ROW_WIDTH = ITEM_CATALOG_MAX_WRITE_COL + 1;

/** 출처(Q) 표식 — 이 글자일 때만 앱이 그 줄을 고칠 수 있음(인치 고치기) */
export const ITEM_CATALOG_SOURCE = 'IT앱';

/** 머리줄은 맨 위 몇 줄 안에서만 찾음(실측: 1행 안내 글 · 2행 머리줄) */
export const ITEM_CATALOG_HEADER_SEARCH_ROWS = 5;

/** 머리줄 글자 약속 — 정확히 같아야 하는 칸 */
export const ITEM_CATALOG_HEADER_EXACT: readonly { col: number; text: string }[] = [
  { col: ITEM_CATALOG_COLS.item, text: '품목' },
  { col: ITEM_CATALOG_COLS.model, text: '모델명' },
  { col: ITEM_CATALOG_COLS.source, text: '출처' },
  { col: ITEM_CATALOG_COLS.note, text: '비고' },
];
/** 머리줄 글자 약속 — 이 글자로 시작하면 되는 칸(지금 '화면(인치)') */
export const ITEM_CATALOG_HEADER_PREFIX: readonly { col: number; text: string }[] = [
  { col: ITEM_CATALOG_COLS.inch, text: '화면' },
];

/** 이 공사가 다루는 품목 — 화면크기가 시트 수식인 둘뿐(빔프로젝트는 값 칸이라 지금도 수정 창에서 바뀜) */
export const ITEM_CATALOG_CATEGORIES = ['모니터', '노트북'] as const;
export type ItemCatalogCategory = (typeof ITEM_CATALOG_CATEGORIES)[number];

export const INCH_MIN = 10;
export const INCH_MAX = 110;
export const MODEL_MAX = 60;
export const MAKER_MAX = 40;

export function isItemCatalogCategory(v: unknown): v is ItemCatalogCategory {
  return typeof v === 'string' && (ITEM_CATALOG_CATEGORIES as readonly string[]).includes(v);
}

// ───────── 글자 열쇠 ─────────

/**
 * 시트 `MATCH(…,0)` 이 같은 줄로 보는 열쇠 — **대소문자만 무시**(앞뒤·가운데 공백은 그대로).
 * 이 열쇠가 같아야 실제로 인치가 채워집니다.
 */
export function sheetMatchKey(model: unknown): string {
  return (typeof model === 'string' ? model : '').toLowerCase();
}

/**
 * 사람 눈에 같은 모델 — NFKC · 겹친 공백 하나로 · 앞뒤 공백 떼고 · 소문자.
 * MATCH 로는 못 찾지만 이 열쇠가 같은 줄 = "글자만 다른 같은 모델"(새 줄을 만들면 중복이 됨 → 거절).
 * (입고 세부구분의 lib/receivingDetail.ts modelKey 와는 **다른 규칙**입니다 — 그쪽은 기호를 전부 떼어 더 느슨해서
 *  시트 MATCH 판정에는 쓸 수 없습니다. 그 함수를 고치지 말 것.)
 */
export function catalogModelKey(model: unknown): string {
  return (typeof model === 'string' ? model : '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}

// ───────── 값 검사 ─────────

export type ModelBadReason = 'empty' | 'control' | 'space' | 'wildcard' | 'too_long';
export type ModelCheck = { ok: true; model: string } | { ok: false; reason: ModelBadReason };

export const MODEL_BAD_MESSAGE: Record<ModelBadReason, string> = {
  empty: '모델명이 비어 있어요 — 기기 수정 창에서 모델명부터 적어 주세요.',
  control: '모델명에 줄바꿈·보이지 않는 글자가 있어요 — 기기 수정 창에서 모델명을 고쳐 주세요.',
  space: '모델명 앞이나 뒤에 공백이 있어요 — 시트가 공백까지 가려서 인치가 안 채워져요. 기기 수정 창에서 모델명을 고쳐 주세요.',
  wildcard: "모델명에 * ? ~ 가 있어요 — 시트가 이 글자를 '아무 글자나'로 읽어서 엉뚱한 기기에 인치가 붙어요. 모델명을 고쳐 주세요.",
  too_long: `모델명이 너무 길어요(${MODEL_MAX}자까지).`,
};

const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const WILDCARD_RE = /[*?~]/;

/**
 * 시트에 쓸 수 있는 모델명인지 — 비었거나 / 제어문자·줄바꿈 / 앞뒤 공백 / `* ? ~` / 60자 초과면 거절.
 * (`* ? ~` 는 시트 MATCH 의 와일드카드라 그대로 두면 다른 모델 기기에 인치가 붙습니다)
 */
export function checkModelName(raw: unknown): ModelCheck {
  const s = typeof raw === 'string' ? raw : '';
  if (s === '' || s.trim() === '') return { ok: false, reason: 'empty' };
  if (CONTROL_RE.test(s)) return { ok: false, reason: 'control' };
  if (s !== s.trim()) return { ok: false, reason: 'space' };
  if (WILDCARD_RE.test(s)) return { ok: false, reason: 'wildcard' };
  if (s.length > MODEL_MAX) return { ok: false, reason: 'too_long' };
  return { ok: true, model: s };
}

export type InchBadReason = 'empty' | 'not_number' | 'decimals' | 'range';
export type InchCheck = { ok: true; inch: number } | { ok: false; reason: InchBadReason };

export const INCH_BAD_MESSAGE: Record<InchBadReason, string> = {
  empty: '인치를 골라 주세요.',
  not_number: '인치는 숫자로 적어 주세요(예: 24, 23.8).',
  decimals: '인치는 소수 한 자리까지만 적을 수 있어요(예: 23.8).',
  range: `인치는 ${INCH_MIN}~${INCH_MAX} 사이로 적어 주세요.`,
};

/** D칸에 쓸 인치 — 숫자 10.0~110.0, 소수 한 자리까지(시트 D는 반드시 **숫자**, 글자 '24인치'면 결과가 '24인치인치'가 됨) */
export function checkInch(raw: unknown): InchCheck {
  const s = typeof raw === 'number' ? (Number.isFinite(raw) ? String(raw) : '') : typeof raw === 'string' ? raw.trim() : '';
  if (s === '') return { ok: false, reason: 'empty' };
  if (!/^\d{1,3}(?:\.\d+)?$/.test(s)) return { ok: false, reason: 'not_number' };
  if (!/^\d{1,3}(?:\.\d)?$/.test(s)) return { ok: false, reason: 'decimals' };
  const n = Number(s);
  if (!Number.isFinite(n) || n < INCH_MIN || n > INCH_MAX) return { ok: false, reason: 'range' };
  return { ok: true, inch: n };
}

/** 24 → '24', 23.8 → '23.8' */
export function formatInch(inch: number): string {
  return Number.isInteger(inch) ? String(inch) : inch.toFixed(1);
}

/** 사양코드/구분(C) 글자 — 모니터 줄 관례 '24인치' */
export function inchGubunText(inch: number): string {
  return `${formatInch(inch)}인치`;
}

/** 제조사(B) — 제어문자·겹친 공백 정리, 40자까지(모르면 빈 글자 = 안 씀) */
export function cleanMaker(raw: unknown): string {
  return (typeof raw === 'string' ? raw : '')
    .replace(CONTROL_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAKER_MAX);
}

const ASSET_ID_RE = /^[A-Z0-9._-]{1,30}$/;

/** 비고(R)에 적을 자산번호 하나 — 꼴이 아니면 빈 글자(이름 칸은 만들지 않음 — 설계 Q6) */
export function cleanAssetIdForNote(raw: unknown): string {
  const s = (typeof raw === 'string' ? raw : '').trim().toUpperCase();
  return ASSET_ID_RE.test(s) ? s : '';
}

/**
 * 'YYYY-MM-DD' → 'yy.mm.dd' (비고 날짜 글자용). 모양이 다르면 ''.
 * (IT재고 비고 꼬리 판정 lib/withdrawal/stockRules.ts 와는 **다른 일**입니다 — 그 규칙과 섞지 말 것)
 */
export function toShortYmd(ymd: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((typeof ymd === 'string' ? ymd : '').trim());
  return m ? `${m[1].slice(2)}.${m[2]}.${m[3]}` : '';
}

/** 비고(R) — '26.12.16 IT앱 등록 · A0001'(날짜 + 그 자리에서 본 자산번호 하나) */
export function catalogNote(todayShort: string, assetId: unknown): string {
  const head = `${String(todayShort ?? '').trim()} IT앱 등록`;
  const id = cleanAssetIdForNote(assetId);
  return id ? `${head} · ${id}` : head;
}

const APP_NOTE_RE = /^\d{2}\.\d{2}\.\d{2} IT앱 등록(?: · [A-Z0-9._-]{1,30})?$/;

/** 앱이 적은 비고 꼴인지 — [인치 고치기] 는 출처(Q)가 'IT앱' 이고 비고가 이 꼴일 때만 */
export function isAppNote(text: unknown): boolean {
  return APP_NOTE_RE.test((typeof text === 'string' ? text : '').trim());
}

// ───────── 모델 이름에서 인치 "제안"(미리 채우지 않음) ─────────

/** 제안이 허용되는 범위 — 이 밖이면 제안 안 함(설계 §7-3) */
export const INCH_GUESS_RANGE: Record<ItemCatalogCategory, { min: number; max: number }> = {
  노트북: { min: 10, max: 18.4 },
  모니터: { min: 15, max: 98 },
};

/**
 * 모델 이름 앞머리의 두 자리 숫자를 **제안만** 함(미리 채우지 않음 — 틀리면 그 모델 전체가 틀어짐).
 * 조건: 맨 앞(또는 영문 1~2자 뒤) 두 자리 숫자 + **바로 뒤가 영문** · 후보가 둘이면 제안 안 함 · 품목별 범위 밖이면 제안 안 함.
 * 예) '27AB950-X' → 27 · 'AB32XY75' → 32 · 'X2412YY' → null(뒤가 숫자) · 'XX550YYY' → null(55는 노트북 범위 밖)
 */
export function guessInchFromModel(model: unknown, category: unknown): number | null {
  const s = (typeof model === 'string' ? model : '').trim();
  const range = isItemCatalogCategory(category) ? INCH_GUESS_RANGE[category] : null;
  if (!range || s === '') return null;
  const found = new Set<number>();
  for (let k = 0; k <= 2; k++) {
    if (k + 3 > s.length) break; // 숫자 2자 + 뒤 영문 1자가 있어야 함
    if (k > 0 && !/^[A-Za-z]+$/.test(s.slice(0, k))) continue;
    if (!/^\d{2}$/.test(s.slice(k, k + 2))) continue;
    if (!/^[A-Za-z]$/.test(s.charAt(k + 2))) continue;
    found.add(Number(s.slice(k, k + 2)));
  }
  if (found.size !== 1) return null;
  const n = [...found][0];
  return n >= range.min && n <= range.max ? n : null;
}

// ───────── 시트에서 다시 읽은 줄 ─────────

/** 다시 읽은 칸 하나 — 보이는 글자 + 수식 여부(숫자면 num) */
export type CatalogCell = { text: string; formula: boolean; num?: number | null };
export type CatalogRow = { rowNumber: number; cells: readonly CatalogCell[] };

const EMPTY_CELL: CatalogCell = { text: '', formula: false, num: null };

export function cellAt(cells: readonly CatalogCell[], col: number): CatalogCell {
  return (col >= 0 ? cells[col] : undefined) ?? EMPTY_CELL;
}

export function textAt(row: CatalogRow, col: number): string {
  return String(cellAt(row.cells, col).text ?? '').trim();
}

/** E칸 원문(앞뒤 공백을 떼지 않음 — MATCH 는 공백을 가림) */
export function rawModelOf(row: CatalogRow): string {
  return String(cellAt(row.cells, ITEM_CATALOG_COLS.model).text ?? '');
}

// ───────── 등록 창이 보는 모양 ─────────
//
// ★ 이 두 타입은 **여기(순수 파일)가 원본**입니다 — `itemCatalogSheet.ts`(시트)와
// `modelDict.ts`(앱 사전) **두 곳이 같은 모양을 만들기** 때문입니다(④ 거울 끊기, 2026-12-24).
// `modelDict.ts` 는 `itemCatalogSheet.ts` 를 import 하면 안 돼서(그 파일 머리 주석) 여기로 옮겼고,
// `itemCatalogSheet.ts` 가 다시 내보내므로 예전 import 경로는 그대로 돕니다.

/** 화면으로 보내는 '품목항목' 한 줄 — A·B·C·D·E·Q·R 일곱 칸만(다른 칸은 안 내보냄) */
export type CatalogRowView = {
  /** 시트 줄 번호 — **앱 사전에서 만든 줄은 0**(시트 줄이 아님) */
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

export type ItemCatalogView = {
  tab: string;
  headerRow: number;
  headerError: 'not_found' | 'ambiguous' | 'bad_cells' | null;
  headerDetail: string;
  /** 시트 MATCH 가 찾아 줄 줄(0·1·2+) — 앱 사전이면 그 모델 열쇠로 찾은 줄 */
  rows: CatalogRowView[];
  /** 열쇠는 같은데 글자가 달라 MATCH 가 못 찾는 줄 */
  similar: CatalogRowView[];
  /** 같은 품목의 최근 줄 하나(글자 관례를 눈으로 보라고) */
  sample: CatalogRowView | null;
  /** 새 줄이 들어갈 자리 — **앱 사전이면 0**(줄 자리가 없음) */
  nextRow: number;
  rowCount: number;
  /** 모델 이름에서 보이는 인치 제안(미리 채우지 않음) */
  suggestInch: number | null;
};

export type HeaderFind = { ok: true; headerRow: number } | { ok: false; reason: 'not_found' | 'ambiguous'; count: number };

/**
 * 머리줄 찾기 — **맨 위 5줄 안에서만**, A가 정확히 '품목' + E가 정확히 '모델명' 인 줄.
 * 후보가 둘이거나 못 찾으면 실패(2행 하드코딩 금지 — 찾은 줄 번호를 headerRow 로 씀).
 */
export function findHeaderRow(top: readonly (readonly string[])[], firstRowNumber = 1): HeaderFind {
  const hits: number[] = [];
  const n = Math.min(top.length, ITEM_CATALOG_HEADER_SEARCH_ROWS);
  for (let i = 0; i < n; i++) {
    const row = top[i] ?? [];
    const a = String(row[ITEM_CATALOG_COLS.item] ?? '').trim();
    const e = String(row[ITEM_CATALOG_COLS.model] ?? '').trim();
    if (a === '품목' && e === '모델명') hits.push(firstRowNumber + i);
  }
  if (hits.length === 1) return { ok: true, headerRow: hits[0] };
  return { ok: false, reason: hits.length === 0 ? 'not_found' : 'ambiguous', count: hits.length };
}

export type HeaderCheck = { ok: true } | { ok: false; col: number; want: string; got: string };

/** 머리줄 글자 확인 — A '품목' · D '화면…' · E '모델명' · Q '출처' · R '비고'(하나라도 다르면 한 칸도 안 씀) */
export function checkHeaderCells(header: readonly string[]): HeaderCheck {
  for (const { col, text } of ITEM_CATALOG_HEADER_EXACT) {
    const got = String(header[col] ?? '').trim();
    if (got !== text) return { ok: false, col, want: text, got };
  }
  for (const { col, text } of ITEM_CATALOG_HEADER_PREFIX) {
    const got = String(header[col] ?? '').trim();
    if (!got.startsWith(text)) return { ok: false, col, want: `${text}…`, got };
  }
  return { ok: true };
}

/**
 * 마지막으로 값(또는 수식)이 있는 줄 다음 번호 — 머리 밖 칸(T의 =IMAGE 포함)까지 봄.
 * 미리 `=IMAGE()` 만 넣어 둔 빈 줄 위에 덮어쓰지 않게 하기 위함. 머리줄 아래로는 안 감.
 */
export function nextRowNumber(rows: readonly CatalogRow[], headerRow: number): number {
  let last = headerRow;
  for (const r of rows) {
    if (r.rowNumber <= last) continue;
    if (r.cells.some((c) => c.formula || String(c.text ?? '').trim() !== '')) last = r.rowNumber;
  }
  return last + 1;
}

export type ModelRowsFind = {
  /** 시트 MATCH 가 찾아 줄 줄(대소문자만 무시) */
  exact: CatalogRow[];
  /** MATCH 로는 못 찾지만 열쇠(catalogModelKey)가 같은 줄 — 새 줄 대신 "글자를 맞춰 달라" */
  similar: CatalogRow[];
};

export function findModelRows(rows: readonly CatalogRow[], headerRow: number, model: string): ModelRowsFind {
  const mk = sheetMatchKey(model);
  const ck = catalogModelKey(model);
  const exact: CatalogRow[] = [];
  const similar: CatalogRow[] = [];
  for (const r of rows) {
    if (r.rowNumber <= headerRow) continue;
    const raw = rawModelOf(r);
    if (raw.trim() === '') continue;
    if (sheetMatchKey(raw) === mk) exact.push(r);
    else if (ck !== '' && catalogModelKey(raw) === ck) similar.push(r);
  }
  return { exact, similar };
}

export type InchCellState = 'empty' | 'value' | 'formula';

/** D칸 상태 — 'empty'(완전히 빈 칸)일 때만 앱이 그 줄 D를 채울 수 있음(숫자든 글자든 값이 있으면 사람 줄은 거절) */
export function inchCellState(row: CatalogRow): InchCellState {
  const c = cellAt(row.cells, ITEM_CATALOG_COLS.inch);
  if (c.formula) return 'formula';
  return String(c.text ?? '').trim() === '' ? 'empty' : 'value';
}

/** 화면이 본 인치 값과 지금 D칸이 같은지(글자가 달라도 같은 숫자면 같음 — '24' 와 '24.0') */
export function sameInchText(cellText: unknown, before: unknown): boolean {
  const x = String(cellText ?? '').trim();
  const y = String(before ?? '').trim();
  if (x === y) return true;
  if (x === '' || y === '') return false;
  const nx = Number(x);
  const ny = Number(y);
  return Number.isFinite(nx) && Number.isFinite(ny) && nx === ny;
}

export type FixCheck = { ok: true } | { ok: false; reason: 'formula' | 'not_app_row' | 'changed' };

/** [인치 고치기] 허용 — 출처(Q)가 정확히 'IT앱' · 비고(R)가 앱이 적은 꼴 · 화면이 본 값이 지금 D와 같을 때만 */
export function checkFixAllowed(row: CatalogRow, before: unknown): FixCheck {
  const cell = cellAt(row.cells, ITEM_CATALOG_COLS.inch);
  if (cell.formula) return { ok: false, reason: 'formula' };
  const source = textAt(row, ITEM_CATALOG_COLS.source);
  const note = textAt(row, ITEM_CATALOG_COLS.note);
  if (source !== ITEM_CATALOG_SOURCE || !isAppNote(note)) return { ok: false, reason: 'not_app_row' };
  if (!sameInchText(cell.text, before)) return { ok: false, reason: 'changed' };
  return { ok: true };
}

// ───────── 쓸 값 만들기 ─────────

export type CatalogValues = {
  item: string;
  maker: string;
  gubun: string;
  inch: number;
  model: string;
  source: string;
  note: string;
};

/** 시트에 들어갈 줄(설계 §6) — 품목·제조사·구분(모니터만)·인치·모델명·출처·비고. 나머지 칸은 비움 */
export function buildCatalogValues(input: {
  category: ItemCatalogCategory;
  model: string;
  maker: unknown;
  inch: number;
  assetId: unknown;
  todayShort: string;
}): CatalogValues {
  return {
    item: input.category,
    maker: cleanMaker(input.maker),
    gubun: input.category === '모니터' ? inchGubunText(input.inch) : '',
    inch: input.inch,
    model: input.model,
    source: ITEM_CATALOG_SOURCE,
    note: catalogNote(input.todayShort, input.assetId),
  };
}

/** 한 칸 쓰기 — inch 만 숫자(numberValue), 나머지는 글자(stringValue). USER_ENTERED·RAW 문자열 경로는 안 씀 */
export type CatalogWrite = { field: ItemCatalogField; col: number; value: string | number };

/** 새 줄 — 값이 있는 칸만(빈 칸은 부른 쪽이 `{}` 로 채워 A~R 한 줄을 한 요청으로 보냄) */
export function planNewRowWrites(values: CatalogValues): CatalogWrite[] {
  const out: CatalogWrite[] = [];
  for (const field of ITEM_CATALOG_FIELDS) {
    const raw = values[field];
    if (field === 'inch') {
      out.push({ field, col: ITEM_CATALOG_COLS.inch, value: values.inch });
      continue;
    }
    const text = String(raw ?? '');
    if (text.trim() === '') continue;
    out.push({ field, col: ITEM_CATALOG_COLS[field], value: text });
  }
  return out;
}

/** 이미 있는 줄 — D 한 칸만(Q·R 은 안 건드림) */
export function planInchWrite(inch: number): CatalogWrite[] {
  return [{ field: 'inch', col: ITEM_CATALOG_COLS.inch, value: inch }];
}

/**
 * 쓰기 직전 방어 — 아는 칸(7개) · 칸 번호가 그 칸 · A~R(0~17) 안 · 같은 칸 두 번 아님 ·
 * inch 만 숫자(범위 안)이고 나머지는 글자일 때만 통과. 하나라도 어긋나면 그 쓰기를 돌려줌(부른 쪽이 던짐).
 */
export function findForbiddenWrite(writes: readonly CatalogWrite[]): CatalogWrite | null {
  const used = new Set<number>();
  for (const w of writes) {
    if (!(ITEM_CATALOG_FIELDS as readonly string[]).includes(w.field)) return w;
    if (ITEM_CATALOG_COLS[w.field] !== w.col) return w;
    if (!Number.isInteger(w.col) || w.col < 0 || w.col > ITEM_CATALOG_MAX_WRITE_COL) return w;
    if (used.has(w.col)) return w;
    used.add(w.col);
    const wantNumber = w.field === 'inch';
    if (wantNumber !== (typeof w.value === 'number')) return w;
    if (typeof w.value === 'number' && !(Number.isFinite(w.value) && w.value >= INCH_MIN && w.value <= INCH_MAX)) return w;
    if (typeof w.value === 'string' && (w.value === '' || CONTROL_RE.test(w.value))) return w;
  }
  return null;
}

/** 칸 범위 방어 — 한 요청이 건드리는 열이 A~R 안인지(S·T 는 어떤 경로로도 안 됨) */
export function isWritableColumnRange(startColumnIndex: number, endColumnIndex: number): boolean {
  return (
    Number.isInteger(startColumnIndex) &&
    Number.isInteger(endColumnIndex) &&
    startColumnIndex >= 0 &&
    endColumnIndex > startColumnIndex &&
    endColumnIndex <= ITEM_CATALOG_MAX_WRITE_COL + 1
  );
}

// ───────── "인치 모르는 기기" 묶기 (시트 추가 읽기 0 — 화면이 이미 든 Asset[] 으로) ─────────

/** 기기 한 대에서 보는 칸만(Asset 전체를 안 받음 — 브라우저로 가는 값은 부른 쪽이 정함) */
export type ScreenFixAsset = {
  assetId: string;
  category: string;
  model: string;
  /** 시트 화면크기 칸 글자(빈 칸은 '-' 로 들어옴) */
  screen: string;
  status: string;
  brand: string;
};

export type ScreenFixOptions = {
  /** lib/receivingDetail.ts 의 inchLabel 을 **그대로** 넘길 것(규칙 사본을 만들지 말 것) */
  inchLabel: (text: string) => string;
  /** lib/filters.ts 의 INTERNAL_STOCK_STATUSES 를 그대로 넘길 것 */
  internalStockStatuses: readonly string[];
};

/**
 * 시트 수식이 **D칸이 빌 때** 만들어 둔 찌꺼기 글자 — 사람이 적은 값이 아닙니다(`=INDEX(D:D)&"인치"` 의 결과).
 * 앱이 인치를 계산할 때는 **빈 칸과 같게** 봅니다(안 그러면 그 기기는 영영 안 채워집니다 — 시트 D 에 더는 안 쓰므로).
 * 글자 목록은 **여기 한 곳** — `derive.blankScreen`·`screenFixStateOf` 가 같이 씁니다(사본 금지).
 */
export const EMPTY_INCH_TEXTS = ['인치', '0인치'] as const;

export function isEmptyInchText(v: unknown): boolean {
  const t = typeof v === 'string' ? v.trim() : '';
  return (EMPTY_INCH_TEXTS as readonly string[]).includes(t);
}

export type ScreenFixState = 'ok' | 'no_row' | 'empty_inch' | 'no_model' | 'skip';

/**
 * 기기 한 대 판정(설계 §4-2) — 화면크기 칸 글자가 수식 결과라는 점을 이용.
 *  - 인치로 읽히면 ok(대상 아님)
 *  - '-'/빈 칸 + 모델명 있음 → no_row('품목항목' 에 그 모델 줄이 없음)
 *  - '인치'/'0인치' → empty_inch(줄은 있는데 D 가 빔)
 *  - '-'/빈 칸 + 모델명 없음 → no_model(모델명부터 적어야 함)
 *  - 그 밖(품목이 'PC모니터' 가 아닌 줄은 A칸에 품목 글자가 들어옴) → skip(건드리지 않음)
 */
export function screenFixStateOf(
  a: { category: string; model: string; screen: string },
  inchFound: string,
): ScreenFixState {
  if (!isItemCatalogCategory(a.category)) return 'skip';
  if (String(inchFound ?? '').trim() !== '') return 'ok';
  const screen = String(a.screen ?? '').trim();
  const model = String(a.model ?? '').trim();
  const blank = screen === '' || screen === '-';
  if (blank) return model ? 'no_row' : 'no_model';
  if (isEmptyInchText(screen)) return model ? 'empty_inch' : 'no_model';
  return 'skip';
}

export type ScreenFixVariant = { model: string; count: number };

export type ScreenFixGroup = {
  /** 품목 + 모델 열쇠 */
  key: string;
  /** 시트에 쓸 모델명 — 그 묶음에서 **가장 많은 글자 그대로**(사람이 못 고침) */
  model: string;
  category: ItemCatalogCategory;
  /** 가장 많은 제조사 글자(없으면 '') */
  maker: string;
  state: 'no_row' | 'empty_inch';
  total: number;
  inStock: number;
  /** 보기용 자산번호(내부재고 먼저, 최대 3개) */
  samples: string[];
  /** 비고(R)에 적을 자산번호 하나 */
  assetId: string;
  /** 대표 모델명과 글자가 다른 줄 — 등록해도 그 기기는 안 채워짐(모델명을 고쳐야 함) */
  variants: ScreenFixVariant[];
  mismatch: number;
  /** 모델 이름에서 보이는 인치 — **제안만**(미리 채우지 않음) */
  suggestInch: number | null;
};

export type ScreenFixRows = {
  groups: ScreenFixGroup[];
  /** 모델명부터 없는 기기(앱 수정 창에서 모델명을 적어야 함) */
  noModel: { assetId: string; category: ItemCatalogCategory; inStock: boolean }[];
  totals: { devices: number; models: number; noModel: number };
};

const SAMPLE_MAX = 3;

function topOf(counts: Map<string, number>): string {
  let best = '';
  let bestN = 0;
  for (const [k, n] of counts) {
    if (n > bestN || (n === bestN && k.length > best.length)) {
      best = k;
      bestN = n;
    }
  }
  return best;
}

/**
 * 화면이 이미 들고 있는 Asset[] 으로 "인치 모르는 기기"를 **모델 단위로** 묶음(구글시트 읽기 0).
 * 한 줄 = 한 모델 = 한 번 등록. 목록은 내부재고가 많은 모델을 위로.
 */
export function pickScreenFixRows(assets: readonly ScreenFixAsset[], opts: ScreenFixOptions): ScreenFixRows {
  const stock = new Set(opts.internalStockStatuses ?? []);
  type Bucket = {
    key: string;
    category: ItemCatalogCategory;
    models: Map<string, number>;
    makers: Map<string, number>;
    total: number;
    inStock: number;
    stockSamples: string[];
    anySamples: string[];
    emptyInch: number;
  };
  const buckets = new Map<string, Bucket>();
  const noModel: ScreenFixRows['noModel'] = [];

  for (const a of assets ?? []) {
    const category = a?.category ?? '';
    if (!isItemCatalogCategory(category)) continue;
    const screen = String(a?.screen ?? '');
    const state = screenFixStateOf({ category, model: String(a?.model ?? ''), screen }, opts.inchLabel(screen));
    const assetId = String(a?.assetId ?? '').trim();
    const inStock = stock.has(String(a?.status ?? ''));
    if (state === 'no_model') {
      noModel.push({ assetId, category, inStock });
      continue;
    }
    if (state !== 'no_row' && state !== 'empty_inch') continue;

    const rawModel = String(a?.model ?? '');
    const key = `${category}\u0000${catalogModelKey(rawModel)}`;
    const b = buckets.get(key) ?? {
      key,
      category,
      models: new Map<string, number>(),
      makers: new Map<string, number>(),
      total: 0,
      inStock: 0,
      stockSamples: [],
      anySamples: [],
      emptyInch: 0,
    };
    b.models.set(rawModel, (b.models.get(rawModel) ?? 0) + 1);
    const maker = String(a?.brand ?? '').trim();
    if (maker !== '') b.makers.set(maker, (b.makers.get(maker) ?? 0) + 1);
    b.total += 1;
    if (state === 'empty_inch') b.emptyInch += 1;
    if (inStock) {
      b.inStock += 1;
      if (assetId !== '' && b.stockSamples.length < SAMPLE_MAX) b.stockSamples.push(assetId);
    } else if (assetId !== '' && b.anySamples.length < SAMPLE_MAX) {
      b.anySamples.push(assetId);
    }
    buckets.set(key, b);
  }

  const groups: ScreenFixGroup[] = [];
  for (const b of buckets.values()) {
    const model = topOf(b.models);
    const mine = b.models.get(model) ?? 0;
    const variants: ScreenFixVariant[] = [...b.models.entries()]
      .filter(([m]) => m !== model)
      .map(([m, count]) => ({ model: m, count }))
      .sort((x, y) => y.count - x.count);
    const samples = [...b.stockSamples, ...b.anySamples].slice(0, SAMPLE_MAX);
    groups.push({
      key: b.key,
      model,
      category: b.category,
      maker: topOf(b.makers),
      state: b.emptyInch > 0 ? 'empty_inch' : 'no_row',
      total: b.total,
      inStock: b.inStock,
      samples,
      assetId: samples[0] ?? '',
      variants,
      mismatch: b.total - mine,
      suggestInch: guessInchFromModel(model, b.category),
    });
  }
  groups.sort((x, y) => y.inStock - x.inStock || y.total - x.total || x.model.localeCompare(y.model));

  return {
    groups,
    noModel,
    totals: {
      devices: groups.reduce((n, g) => n + g.total, 0),
      models: groups.length,
      noModel: noModel.length,
    },
  };
}
