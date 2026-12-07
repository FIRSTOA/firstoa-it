'use server';

import { revalidatePath } from 'next/cache';
import { CONSUMABLE_FIELDS, type ConsumableInput } from '@/lib/consumables';
import {
  createConsumableInSheet,
  deleteConsumablesInSheet,
  isConsumablesWriteRefused,
  updateConsumableInSheet,
  updateConsumablesInSheet,
} from '@/lib/inventory/consumablesSheet';
import { isPriceSearchConfigured, searchInternetPrice } from '@/lib/priceSearch';

/** message = 실제로 시트에 한 일(쓴 칸 수 등) — 화면 안내에 그대로 */
export type ActionResult = { ok: true; message: string } | { ok: false; error: string };

const MAX_FIELD_LENGTH = 2000;
const MAX_ROWS = 500;

/** 서버 액션은 누구나 부를 수 있으므로 모양을 다시 확인 — 칸마다 글자(없으면 빈 글자) */
function cleanValues(raw: unknown): ConsumableInput | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const src = raw as Record<string, unknown>;
  const out = {} as ConsumableInput;
  for (const f of CONSUMABLE_FIELDS) {
    const v = src[f];
    if (v !== undefined && v !== null && typeof v !== 'string') return null;
    const s = typeof v === 'string' ? v : '';
    if (s.length > MAX_FIELD_LENGTH) return null;
    out[f] = s;
  }
  return out;
}

function validRowNumber(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 2 && n < 100000;
}

function validate(entry: ConsumableInput): string | null {
  if (!entry.item.trim()) return '품목은 필수예요.';
  return null;
}

function failure(err: unknown, label: '저장' | '삭제'): { ok: false; error: string } {
  if (isConsumablesWriteRefused(err)) {
    // 그 사이 시트가 바뀐 거절이면 화면이 지금 시트 값을 다시 받게(다시 읽기 1번)
    if (err.kind === 'conflict' || err.kind === 'row_moved' || err.kind === 'ambiguous') revalidatePath('/consumables');
    return { ok: false, error: err.message };
  }
  const message = err instanceof Error ? err.message : String(err);
  return { ok: false, error: `${label}에 실패했어요(시트에 안 썼어요): ${message}` };
}

export async function createConsumable(entry: ConsumableInput): Promise<ActionResult> {
  const clean = cleanValues(entry);
  if (!clean) return { ok: false, error: '보낸 값의 모양이 이상해요 — 화면을 새로 고친 뒤 다시 해 주세요.' };
  const invalid = validate(clean);
  if (invalid) return { ok: false, error: invalid };

  let outcome;
  try {
    outcome = await createConsumableInSheet(clean);
  } catch (err) {
    console.error('[consumables] createConsumable 실패:', err);
    return failure(err, '저장');
  }

  revalidatePath('/consumables');
  return { ok: true, message: `시트 ${outcome.rowNumber}번째 줄에 새로 적었어요(${outcome.cells}칸).` };
}

/** 한 줄 고치기 — before = 화면이 그 줄을 열 때 값(시트에서 그 사이 바뀐 칸 검사·줄 확인에 씀) */
export async function updateConsumable(
  rowNumber: number,
  before: ConsumableInput,
  entry: ConsumableInput,
): Promise<ActionResult> {
  const cleanBefore = cleanValues(before);
  const clean = cleanValues(entry);
  if (!validRowNumber(rowNumber) || !cleanBefore || !clean) {
    return { ok: false, error: '보낸 값의 모양이 이상해요 — 화면을 새로 고친 뒤 다시 해 주세요.' };
  }
  const invalid = validate(clean);
  if (invalid) return { ok: false, error: invalid };

  let outcome;
  try {
    outcome = await updateConsumableInSheet(rowNumber, cleanBefore, clean);
  } catch (err) {
    console.error('[consumables] updateConsumable 실패:', err);
    return failure(err, '저장');
  }

  // 쓴 칸이 없어도 다시 읽음(모양만 다른 같은 금액 등 — 화면 칸을 시트 값으로 맞춤)
  revalidatePath('/consumables');
  if (outcome.cells === 0) {
    return { ok: true, message: '시트와 값이 같아 쓴 칸이 없어요.' };
  }
  const marginNote = outcome.formulaSkipped.includes('margin') ? ' 마진은 시트 수식이 다시 계산해요.' : '';
  return { ok: true, message: `시트 ${outcome.rowNumber}번째 줄 ${outcome.cells}칸을 저장했어요.${marginNote}` };
}

export async function deleteConsumable(rowNumber: number, before: ConsumableInput): Promise<ActionResult> {
  return deleteConsumables([{ rowNumber, before }]);
}

export async function deleteConsumables(targets: { rowNumber: number; before: ConsumableInput }[]): Promise<ActionResult> {
  if (!Array.isArray(targets) || targets.length === 0) return { ok: false, error: '선택한 항목이 없어요.' };
  if (targets.length > MAX_ROWS) return { ok: false, error: `한 번에 ${MAX_ROWS}줄까지만 지울 수 있어요.` };
  const clean: { rowNumber: number; before: ConsumableInput }[] = [];
  for (const t of targets) {
    const before = cleanValues(t?.before);
    if (!validRowNumber(t?.rowNumber) || !before) {
      return { ok: false, error: '보낸 값의 모양이 이상해요 — 화면을 새로 고친 뒤 다시 해 주세요.' };
    }
    clean.push({ rowNumber: t.rowNumber, before });
  }

  let outcome;
  try {
    outcome = await deleteConsumablesInSheet(clean);
  } catch (err) {
    console.error('[consumables] deleteConsumables 실패:', err);
    return failure(err, '삭제');
  }

  revalidatePath('/consumables');
  return { ok: true, message: `시트에서 ${outcome.deleted}줄을 지웠어요.` };
}

export type PriceSearchActionResult =
  | { ok: true; price: string; source: string }
  | { ok: false; error: string };

/** "품목조회" 버튼 — 인터넷가격을 실시간으로 찾아 채웁니다(lib/priceSearch.ts). */
export async function lookupInternetPrice(item: string, model: string, manufacturer: string): Promise<PriceSearchActionResult> {
  if (!isPriceSearchConfigured()) {
    return { ok: false, error: '가격 조회를 쓰려면 관리자가 ANTHROPIC_API_KEY를 설정해야 해요.' };
  }
  if (!item.trim() && !model.trim()) {
    return { ok: false, error: '품목이나 모델명을 먼저 입력해주세요.' };
  }
  try {
    const result = await searchInternetPrice(item, model, manufacturer);
    if (!result.price) return { ok: false, error: '인터넷에서 가격을 찾지 못했어요.' };
    return { ok: true, price: result.price, source: result.source };
  } catch (err) {
    console.error('[consumables] lookupInternetPrice 실패:', err);
    return { ok: false, error: err instanceof Error ? err.message : '가격 조회에 실패했어요.' };
  }
}

/** 일괄 수정 — 줄마다 before 와 같이. 하나라도 거절이면 아무것도 안 씀 */
export async function updateConsumablesBulk(
  updates: { rowNumber: number; before: ConsumableInput; entry: ConsumableInput }[],
): Promise<ActionResult> {
  if (!Array.isArray(updates) || updates.length === 0) return { ok: false, error: '선택한 항목이 없어요.' };
  if (updates.length > MAX_ROWS) return { ok: false, error: `한 번에 ${MAX_ROWS}줄까지만 고칠 수 있어요.` };
  const clean: { rowNumber: number; before: ConsumableInput; input: ConsumableInput }[] = [];
  for (const u of updates) {
    const before = cleanValues(u?.before);
    const input = cleanValues(u?.entry);
    if (!validRowNumber(u?.rowNumber) || !before || !input) {
      return { ok: false, error: '보낸 값의 모양이 이상해요 — 화면을 새로 고친 뒤 다시 해 주세요.' };
    }
    const invalid = validate(input);
    if (invalid) return { ok: false, error: `${u.rowNumber}번째 줄: ${invalid}` };
    clean.push({ rowNumber: u.rowNumber, before, input });
  }

  let outcome;
  try {
    outcome = await updateConsumablesInSheet(clean);
  } catch (err) {
    console.error('[consumables] updateConsumablesBulk 실패:', err);
    return failure(err, '저장');
  }

  revalidatePath('/consumables');
  if (outcome.cells === 0) return { ok: true, message: `고른 ${clean.length}줄 모두 시트와 값이 같아 쓴 칸이 없어요.` };
  const rest = outcome.unchanged > 0 ? ` (${outcome.unchanged}줄은 이미 같은 값이라 안 씀)` : '';
  return { ok: true, message: `시트 ${outcome.rows}줄 · ${outcome.cells}칸을 저장했어요.${rest}` };
}
