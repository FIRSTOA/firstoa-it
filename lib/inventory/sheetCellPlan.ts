/**
 * IT재고 시트 "이미 있는 줄"에서 어느 칸을 쓸지 계산 — 순수 함수(실행 import 없음, `import type` 만 → Node 24 로 바로 시험).
 * lib/inventory/sheets.ts 가 쓰기 직전 그 줄을 다시 읽은 값(보이는 글자 + 수식 여부)으로 계획을 세우고, 계획대로만
 * values.batchUpdate(RAW, 칸마다 한 칸 범위)를 부름. 설계 docs/tasks/2026-11-27-pc-spec-edit.md §3-2 + 연동 규칙 기준 A2·A5·C.
 *
 * 규칙
 * - 쓸 수 있는 칸 = 머리줄 이름(역할)으로 찾은 WRITABLE_ROLES 뿐(열 글자 아님 — 탭마다 머리줄이 다름). 못 찾은 칸(-1)은 안 씀.
 * - 비교는 양쪽 앞뒤 공백을 떼고, 화면크기는 '-' = 빈 칸(화면 Asset 이 빈 화면크기를 '-' 로 들고 있음).
 * - before(화면이 연 때 값)가 있으면 "부른 쪽이 바꾸려는 칸" = before 와 새 값이 다른 칸만. 나머지 칸은 시트 값이 어떻든 안 건드림
 *   (화면이 오래 들고 있던 값으로 사람이 시트에서 고친 다른 칸을 되돌려 쓰지 않음).
 *   before 가 없으면 새 값과 지금 시트 값이 다른 칸 전부(예전 호출 — 동시 수정 검사 없음).
 * - 새 값 = 지금 시트 값이면 안 씀(이미 됨 — 일부만 써진 뒤 다시 해도 이어서 완성, 거짓 충돌 없음).
 * - 동시 수정: 바꾸려는 칸의 지금 시트 값이 before 도 새 값도 아니면 → 아무 칸도 안 씀(conflict).
 * - 수식 칸은 절대 안 씀: 화면크기만 그 칸을 빼고 경고(formulaSkipped), 그 밖 칸(사양 등)이 수식이면 전부 안 씀(formula).
 * - 쓸 값은 화면 값 그대로(앞뒤 공백 정리는 비교에만), 화면크기 '-' 는 빈 글자.
 */
import type { Asset } from '@/lib/types';

export const WRITABLE_ROLES = ['spec', 'remark', 'model', 'brand', 'location', 'serial', 'screen'] as const;
export type WritableRole = (typeof WRITABLE_ROLES)[number];

/** 오류·경고 문구에 쓰는 칸 이름(값은 안 씀) */
export const ROLE_LABELS: Record<WritableRole, string> = {
  spec: '사양(PC라벨)',
  remark: '비고',
  model: '모델명',
  brand: '제조사',
  location: '위치',
  serial: '시리얼',
  screen: '화면크기',
};

/** 다시 읽은 줄의 칸 하나 — 보이는 글자(formattedValue)와 수식 여부(userEnteredValue.formulaValue 있음) */
export type RowCell = { text: string; formula: boolean };
export type RoleValues = Partial<Record<WritableRole, string>>;
export type RoleCols = Partial<Record<WritableRole, number>>;
export type CellWrite = { role: WritableRole; col: number; value: string };

export type CellPlan =
  | { kind: 'write'; writes: CellWrite[]; formulaSkipped: WritableRole[] }
  | { kind: 'conflict'; role: WritableRole; current: string }
  | { kind: 'formula'; role: WritableRole }
  /** 두 역할이 한 칸을 가리킴(머리줄이 이상함) — 안 씀 */
  | { kind: 'bad_column'; role: WritableRole };

/** 비교용 글자 — 앞뒤 공백 떼고, 화면크기 '-' 는 빈 칸 */
export function compareText(role: WritableRole, value: string | null | undefined): string {
  const t = String(value ?? '').trim();
  return role === 'screen' && t === '-' ? '' : t;
}

/** 시트에 쓸 글자 — 화면 값 그대로, 화면크기 '-' 만 빈 글자 */
export function writeText(role: WritableRole, value: string): string {
  return role === 'screen' && String(value ?? '').trim() === '-' ? '' : String(value ?? '');
}

/**
 * 화면 Asset → 역할별 값. includeSpec = 노트북·데스크탑이고 사양 칸을 쓸 수 있을 때만(모니터 등의 B칸은 안 씀).
 * specOverride = 서버가 다시 만든 사양 글자(planSpecEdit 결과)를 넣을 때.
 */
export function assetRoleValues(asset: Asset, includeSpec: boolean, specOverride?: string): RoleValues {
  const out: RoleValues = {
    remark: asset.history,
    model: asset.model,
    brand: asset.brand,
    location: asset.location,
    serial: asset.serialNo,
    screen: asset.screen,
  };
  if (includeSpec) out.spec = specOverride ?? asset.specLabel ?? '';
  return out;
}

function cellAt(current: readonly RowCell[], col: number): RowCell {
  return current[col] ?? { text: '', formula: false };
}

/** 같은 탭 안 수정 — 위 규칙대로 쓸 칸 계획 */
export function planCellWrites(input: {
  cols: RoleCols;
  current: readonly RowCell[];
  desired: RoleValues;
  before?: RoleValues;
}): CellPlan {
  const writes: CellWrite[] = [];
  const formulaSkipped: WritableRole[] = [];
  const usedCols = new Set<number>();
  for (const role of WRITABLE_ROLES) {
    const raw = input.desired[role];
    if (raw === undefined) continue;
    const col = input.cols[role] ?? -1;
    if (col < 0) continue; // 이 탭엔 그 칸이 없음
    const want = compareText(role, raw);
    const beforeRaw = input.before?.[role];
    if (beforeRaw !== undefined && compareText(role, beforeRaw) === want) continue; // 부른 쪽이 바꾸려는 칸이 아님
    const cell = cellAt(input.current, col);
    const cur = compareText(role, cell.text);
    if (cur === want) continue; // 이미 새 값
    if (beforeRaw !== undefined && cur !== compareText(role, beforeRaw)) {
      return { kind: 'conflict', role, current: cell.text.trim() };
    }
    if (cell.formula) {
      if (role === 'screen') {
        formulaSkipped.push(role);
        continue;
      }
      return { kind: 'formula', role };
    }
    if (usedCols.has(col)) return { kind: 'bad_column', role };
    usedCols.add(col);
    writes.push({ role, col, value: writeText(role, raw) });
  }
  return { kind: 'write', writes, formulaSkipped };
}

/**
 * 품목 바꾸기(다른 탭에 새 줄 → 원래 줄 지움) 전 동시 수정 검사 — 원래 줄은 통째로 지워지므로 새 줄로 옮기는 칸 전부를 봄:
 * 지금 시트 값이 before 도 새 값도 아닌 칸이 있으면 그 칸(사람이 그 사이 고친 값이 사라짐).
 */
export function findMoveConflict(input: {
  cols: RoleCols;
  current: readonly RowCell[];
  desired: RoleValues;
  before: RoleValues;
}): { role: WritableRole; current: string } | null {
  for (const role of WRITABLE_ROLES) {
    const raw = input.desired[role];
    const beforeRaw = input.before[role];
    if (raw === undefined || beforeRaw === undefined) continue;
    const col = input.cols[role] ?? -1;
    if (col < 0) continue;
    const cell = cellAt(input.current, col);
    const cur = compareText(role, cell.text);
    if (cur !== compareText(role, beforeRaw) && cur !== compareText(role, raw)) return { role, current: cell.text.trim() };
  }
  return null;
}

/**
 * 쓰기 직전 방어 한 줄(A2): 계획의 칸이 전부 허용 칸(역할로 찾은 칸)이고 금지 칸(수식·자동 칸·오버홀 펼침 칸 등)이 아닌지.
 * 어긋난 첫 칸을 돌려줌(null = 괜찮음).
 */
export function findForbiddenWrite(
  writes: readonly CellWrite[],
  allowedCols: readonly number[],
  forbiddenCols: readonly number[],
): CellWrite | null {
  const allowed = new Set(allowedCols.filter((c) => c >= 0));
  const forbidden = new Set(forbiddenCols.filter((c) => c >= 0));
  for (const w of writes) {
    if (w.col < 0 || !allowed.has(w.col) || forbidden.has(w.col)) return w;
  }
  return null;
}
