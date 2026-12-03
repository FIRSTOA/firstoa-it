/**
 * 앱이 IT재고 시트에 **방금 만든 새 줄**의 자동 계산 칸(수식)을 어느 줄에서 어느 칸으로 붙일지 계산 — 순수 함수
 * (실행 import 없음, `import type` 만 → Node 24 로 바로 시험). 설계 docs/tasks/2026-12-03-receiving-gubun-stats.md F1~F10 + 연동 규칙 기준 1~9.
 * lib/inventory/sheets.ts 가 새 줄 주변을 한 번 읽은 값(보이는 글자 + 수식 여부)으로 계획을 세우고, 계획대로만
 * spreadsheets.batchUpdate copyPaste(PASTE_FORMULA, 1칸 → 1칸)를 부름. **수식 글자를 앱이 만들지 않음**(행 번호 맞추기는 시트가 함).
 *
 * 자동 칸 목록(AUTO_ROLES)은 이 파일 한 곳 — 값 쓰기 금지 칸(sheets.ts forbiddenCols·assertWritable)과 섞지 않음(값 쓰기는 여전히 금지).
 * 2026-12-03 실측(읽기 전용): 미리 든 줄의 수식 칸 = 노트북 A·C·D·G·K·L·O / 데스크탑 A·C·G·K·L·O / 모니터 A·B·G·K·L·Z. 빔·기타주변기기 = 수식 0.
 *
 * 규칙
 * - 붙이는 칸 = AUTO_ROLES(머리줄 역할로 찾은 칸, -1 이면 뺌) ∩ 본보기에서 수식 ∩ 새 줄에서 빈 칸(글자 '' 이고 수식 아님 — 공백 한 칸도 빈 칸 아님).
 * - 새 줄 확인: 같은 읽기에서 그 줄 자산번호 = 대상(앞뒤 공백·대소문자 무시)이 아니면 안 붙임.
 * - 새 줄 모양 확인: 그 줄 자동 칸 중 하나라도 이미 수식이면 안 붙임(필수 칸이 전부 수식 = 이미 됨 'already', 일부만 = 'not_new_row').
 *   → 여러 번 불러도 같은 결과, 사람이 만든 줄·예전 앱 줄(수식이 일부 남은 줄)은 건드리지 않음.
 * - 본보기: 아래쪽 먼저(자산번호 빈 미리 든 줄), 없으면 위쪽 — 필수 자동 칸이 전부 수식인 가장 가까운 줄. 새 줄·다른 대상 줄은 본보기 아님.
 * - 오버홀날짜(노트북·데스크탑 O)는 그 오른쪽 10칸(펼침 자리 P~Y)이 다 빌 때만 — 아니면 그 칸만 빼고 'overhaul_spill_busy'.
 * - 용도구분(모니터 Z)은 선택 — 본보기가 수식일 때만.
 * - 자동 칸이 값 칸(자산번호·모델명·제조사·위치·시리얼·비고·PC 사양·예약)과 같은 자리거나 두 역할이 한 칸이면 머리줄이 이상한 것 → 아무것도 안 붙임.
 */
import type { RowCell } from './sheetCellPlan';

export type AutoRole = 'gubun' | 'vga' | 'screen' | 'spec' | 'item' | 'client' | 'endDate' | 'overhaul' | 'usage';
export type FormulaCategory = '노트북' | '데스크탑' | '모니터';

/** 탭마다 자동 칸 — required = 본보기가 전부 수식이어야 하는 칸, optional = 본보기가 수식일 때만 붙임 */
export const AUTO_ROLES: Record<FormulaCategory, { required: readonly AutoRole[]; optional: readonly AutoRole[] }> = {
  노트북: { required: ['gubun', 'vga', 'screen', 'item', 'client', 'endDate', 'overhaul'], optional: [] },
  데스크탑: { required: ['gubun', 'vga', 'item', 'client', 'endDate', 'overhaul'], optional: [] },
  모니터: { required: ['screen', 'spec', 'item', 'client', 'endDate'], optional: ['usage'] },
};

/** 경고·로그에 쓰는 칸 이름(값은 안 씀) */
export const AUTO_ROLE_LABELS: Record<AutoRole, string> = {
  gubun: '구분',
  vga: 'VGA',
  screen: '화면크기',
  spec: '사양',
  item: '품목',
  client: '업체명',
  endDate: '종료일',
  overhaul: '오버홀날짜',
  usage: '용도구분',
};

/** 오버홀날짜 수식이 오른쪽으로 펼치는 칸 수(P~Y) */
export const OVERHAUL_SPILL = 10;

export function isFormulaCategory(category: string): category is FormulaCategory {
  return category === '노트북' || category === '데스크탑' || category === '모니터';
}

/**
 * 머리줄로 찾은 칸 위치(0부터, 못 찾으면 -1).
 * valueCols = 앱이 값을 쓰는 칸·예약 칸(자산번호·모델명·제조사·위치·시리얼·비고·PC 사양·예약자·예약일) — 자동 칸과 겹치면 안 붙임.
 */
export type HeaderRoles = { assetIdCol: number; auto: Partial<Record<AutoRole, number>>; valueCols: readonly number[] };

export type FormulaCopy = { fromRow: number; toRow: number; col: number; role: AutoRole; assetId: string };

export type FillSkipReason =
  | 'bad_header' // 머리줄이 이상함(자산번호 칸 없음·자동 칸이 값 칸과 겹침)
  | 'bad_row' // 줄 번호가 이상함·두 대상이 같은 줄
  | 'asset_mismatch' // 그 줄 자산번호가 대상과 다름(줄이 밀림)
  | 'already' // 필수 자동 칸이 이미 전부 수식 — 할 일 없음(경고 아님)
  | 'not_new_row' // 자동 칸 일부가 이미 수식 — 새 줄 모양이 아니라 안 건드림
  | 'no_template' // 필수 자동 칸이 전부 수식인 본보기 줄이 주변에 없음
  | 'nothing_blank' // 자동 칸이 다 값으로 차 있음
  | 'overhaul_spill_busy'; // 오버홀날짜만 뺌(오른쪽 펼침 자리에 값) — 다른 칸은 붙임

export type FormulaFillPlan = { copies: FormulaCopy[]; skipped: { assetId: string; reason: FillSkipReason }[] };

const EMPTY: RowCell = { text: '', formula: false };

function cellAt(cells: readonly RowCell[] | undefined, col: number): RowCell {
  return (cells && cells[col]) || EMPTY;
}

/** 빈 칸 = 보이는 글자 '' 이고 수식 아님(공백 한 칸도 값으로 봄 — 오버홀 펼침을 막으므로) */
function isBlank(c: RowCell): boolean {
  return c.text === '' && !c.formula;
}

function idKey(v: string): string {
  return String(v ?? '').trim().toUpperCase();
}

export function planFormulaFill(input: {
  category: FormulaCategory;
  header: HeaderRoles;
  rows: readonly { rowNumber: number; cells: readonly RowCell[] }[];
  targets: readonly { assetId: string; rowNumber: number }[];
}): FormulaFillPlan {
  const { category, header, targets } = input;
  const copies: FormulaCopy[] = [];
  const skipped: FormulaFillPlan['skipped'] = [];
  const spec = AUTO_ROLES[category];
  if (!spec) return { copies, skipped: targets.map((t) => ({ assetId: t.assetId, reason: 'bad_header' as const })) };

  // 이 탭에서 찾은 자동 칸만(-1 빼기)
  const colOf = (role: AutoRole): number => {
    const c = header.auto[role];
    return typeof c === 'number' && Number.isInteger(c) && c >= 0 ? c : -1;
  };
  const required = spec.required.filter((r) => colOf(r) >= 0);
  const optional = spec.optional.filter((r) => colOf(r) >= 0);
  const autoRoles = [...required, ...optional];

  // 머리줄 이상 → 아무것도 안 붙임
  const autoCols = autoRoles.map(colOf);
  const valueSet = new Set(header.valueCols.filter((c) => c >= 0));
  const badHeader =
    header.assetIdCol < 0 ||
    autoRoles.length === 0 ||
    new Set(autoCols).size !== autoCols.length ||
    autoCols.some((c) => c === header.assetIdCol || valueSet.has(c)) ||
    (autoRoles.includes('overhaul') &&
      Array.from({ length: OVERHAUL_SPILL }, (_, k) => colOf('overhaul') + 1 + k).some(
        (c) => c === header.assetIdCol || valueSet.has(c) || autoCols.includes(c),
      ));
  if (badHeader) return { copies, skipped: targets.map((t) => ({ assetId: t.assetId, reason: 'bad_header' as const })) };

  const byRow = new Map<number, readonly RowCell[]>();
  for (const r of input.rows) if (Number.isInteger(r.rowNumber) && r.rowNumber >= 2) byRow.set(r.rowNumber, r.cells);
  const sortedRows = [...byRow.keys()].sort((a, b) => a - b);

  // 같은 줄을 두 대상이 가리키면(색인이 이상함) 둘 다 안 붙임
  const rowCount = new Map<number, number>();
  for (const t of targets) rowCount.set(t.rowNumber, (rowCount.get(t.rowNumber) ?? 0) + 1);
  const targetRows = new Set(targets.map((t) => t.rowNumber));

  const requiredAllFormula = (cells: readonly RowCell[] | undefined) =>
    cells !== undefined && required.length > 0 && required.every((r) => cellAt(cells, colOf(r)).formula);

  const pickTemplate = (r: number): number | null => {
    // 아래쪽 먼저 — 자산번호 빈 미리 든 줄, 가까운 순
    for (const n of sortedRows) {
      if (n <= r || targetRows.has(n)) continue;
      const cells = byRow.get(n);
      if (cellAt(cells, header.assetIdCol).text.trim() !== '') continue;
      if (requiredAllFormula(cells)) return n;
    }
    // 없으면 위쪽 — 가까운 순
    for (let i = sortedRows.length - 1; i >= 0; i--) {
      const n = sortedRows[i];
      if (n >= r || targetRows.has(n)) continue;
      if (requiredAllFormula(byRow.get(n))) return n;
    }
    return null;
  };

  for (const t of targets) {
    const r = t.rowNumber;
    if (!Number.isInteger(r) || r < 2 || (rowCount.get(r) ?? 0) > 1) {
      skipped.push({ assetId: t.assetId, reason: 'bad_row' });
      continue;
    }
    const cells = byRow.get(r);
    const want = idKey(t.assetId);
    if (!cells || !want || idKey(cellAt(cells, header.assetIdCol).text) !== want) {
      skipped.push({ assetId: t.assetId, reason: 'asset_mismatch' });
      continue;
    }
    // 새 줄 모양 — 자동 칸이 하나라도 이미 수식이면 안 건드림
    const formulaRoles = autoRoles.filter((role) => cellAt(cells, colOf(role)).formula);
    if (formulaRoles.length > 0) {
      const done = required.every((role) => cellAt(cells, colOf(role)).formula);
      skipped.push({ assetId: t.assetId, reason: done ? 'already' : 'not_new_row' });
      continue;
    }
    const tpl = pickTemplate(r);
    if (tpl === null || tpl === r) {
      skipped.push({ assetId: t.assetId, reason: 'no_template' });
      continue;
    }
    const tplCells = byRow.get(tpl);
    const mine: FormulaCopy[] = [];
    let spillBusy = false;
    for (const role of autoRoles) {
      const col = colOf(role);
      if (!cellAt(tplCells, col).formula) continue; // 선택 칸 — 본보기가 수식일 때만(필수 칸은 이미 확인함)
      if (!isBlank(cellAt(cells, col))) continue; // 빈 칸만
      if (role === 'overhaul') {
        let free = true;
        for (let k = 1; k <= OVERHAUL_SPILL; k++) if (!isBlank(cellAt(cells, col + k))) free = false;
        if (!free) {
          spillBusy = true;
          continue;
        }
      }
      mine.push({ fromRow: tpl, toRow: r, col, role, assetId: t.assetId });
    }
    if (mine.length === 0) {
      skipped.push({ assetId: t.assetId, reason: spillBusy ? 'overhaul_spill_busy' : 'nothing_blank' });
      continue;
    }
    copies.push(...mine);
    if (spillBusy) skipped.push({ assetId: t.assetId, reason: 'overhaul_spill_busy' });
  }
  return { copies, skipped };
}
