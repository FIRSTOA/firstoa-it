'use server';

import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import type { ConsumableInput } from '@/lib/consumables';
import { CONSUMABLE_FIELDS } from '@/lib/consumables';
import { CONSUMABLE_LIMITS } from '@/lib/consumablesFormat';
import {
  createConsumableRow,
  saveConsumablesNotice,
  softDeleteConsumableRows,
  toDbValues,
  updateConsumableRows,
} from '@/lib/consumablesStore';
import { isPriceSearchConfigured, searchInternetPrice } from '@/lib/priceSearch';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';

/** message = 실제로 한 일(줄 수 등) — 화면 안내에 그대로. 저장 뒤 화면은 router.refresh 로 새 값을 읽음(revalidatePath 안 씀) */
export type ActionResult = { ok: true; message: string } | { ok: false; error: string };

const MAX_ROWS = 500;
const BAD_SHAPE = '보낸 값의 모양이 이상해요 — 화면을 새로 고친 뒤 다시 해 주세요.';
/** 한 칸이 이보다 길면 모양 이상으로 봄(칸별 정확한 한도는 toDbValues 가 다시 검사) */
const MAX_RAW_LENGTH = 2000;

/** 모든 액션 첫 줄 — 로그인('on' 이면 필요) + 같은 사이트 요청. 이름 = 로그인 이름 → ''(적은 이름은 본인 확인이 아님) */
async function guard(): Promise<{ ok: true; by: string } | { ok: false; error: string }> {
  const user = await requireUser();
  if (!isSameSiteRequest(await headers())) return { ok: false, error: '이 앱 화면에서만 할 수 있어요.' };
  const name = String(user?.name || user?.username || '').trim();
  return { ok: true, by: [...name].slice(0, CONSUMABLE_LIMITS.by).join('') };
}

/** 서버 액션은 누구나 부를 수 있으므로 모양을 다시 확인 — 칸마다 글자(없으면 빈 글자) */
function cleanValues(raw: unknown): ConsumableInput | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const src = raw as Record<string, unknown>;
  const out = {} as ConsumableInput;
  for (const f of CONSUMABLE_FIELDS) {
    const v = src[f];
    if (v !== undefined && v !== null && typeof v !== 'string') return null;
    const s = typeof v === 'string' ? v : '';
    if (s.length > MAX_RAW_LENGTH) return null;
    out[f] = s;
  }
  return out;
}

function validId(v: unknown): v is string {
  return typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

function validStamp(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= 64;
}

export async function createConsumable(entry: ConsumableInput): Promise<ActionResult> {
  const g = await guard();
  if (!g.ok) return g;
  const clean = cleanValues(entry);
  if (!clean) return { ok: false, error: BAD_SHAPE };
  const db = toDbValues(clean);
  if (!db.ok) return db;
  const r = await createConsumableRow(db.values, g.by);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, message: '새 소모품을 저장했어요.' };
}

/** 한 줄 고치기 — updatedAt = 화면이 그 줄을 읽은 때 값(그 사이 다른 사람이 고쳤으면 저장하지 않음) */
export async function updateConsumable(id: string, updatedAt: string, entry: ConsumableInput): Promise<ActionResult> {
  const g = await guard();
  if (!g.ok) return g;
  const clean = cleanValues(entry);
  if (!validId(id) || !validStamp(updatedAt) || !clean) return { ok: false, error: BAD_SHAPE };
  const db = toDbValues(clean);
  if (!db.ok) return db;
  const r = await updateConsumableRows([{ id, expectUpdatedAt: updatedAt, values: db.values }], g.by);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, message: '저장했어요.' };
}

export async function deleteConsumable(id: string, updatedAt: string): Promise<ActionResult> {
  return deleteConsumables([{ id, updatedAt }]);
}

export async function deleteConsumables(targets: { id: string; updatedAt: string }[]): Promise<ActionResult> {
  const g = await guard();
  if (!g.ok) return g;
  if (!Array.isArray(targets) || targets.length === 0) return { ok: false, error: '선택한 항목이 없어요.' };
  if (targets.length > MAX_ROWS) return { ok: false, error: `한 번에 ${MAX_ROWS}줄까지만 지울 수 있어요.` };
  const clean: { id: string; expectUpdatedAt: string }[] = [];
  for (const t of targets) {
    if (!validId(t?.id) || !validStamp(t?.updatedAt)) return { ok: false, error: BAD_SHAPE };
    clean.push({ id: t.id, expectUpdatedAt: t.updatedAt });
  }
  const r = await softDeleteConsumableRows(clean, g.by);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, message: `${r.deleted}줄을 지웠어요(목록에서만 빠지고 기록은 남아요).` };
}

export type PriceSearchActionResult =
  | { ok: true; price: string; source: string }
  | { ok: false; error: string };

/**
 * "품목조회" 버튼 — 인터넷가격을 실시간으로 찾아 채웁니다(lib/priceSearch.ts).
 * **유료 API(ANTHROPIC_API_KEY)를 쓰므로 다른 액션과 같이 guard() 를 첫 줄에 부릅니다** —
 * 서버 액션은 번호만 알면 아무 주소로 POST 해도 돌아서, 없으면 주소를 아는 사람이 돈을 쓰게 할 수 있어요.
 * 바깥(Anthropic)에서 온 오류 글은 **그대로 돌려주지 않습니다**(내부 사정이 새지 않게 — code 만 로그에).
 */
export async function lookupInternetPrice(item: string, model: string, manufacturer: string): Promise<PriceSearchActionResult> {
  const g = await guard();
  if (!g.ok) return g;
  if (!isPriceSearchConfigured()) {
    return { ok: false, error: '가격 조회를 쓰려면 관리자가 ANTHROPIC_API_KEY를 설정해야 해요.' };
  }
  if (typeof item !== 'string' || typeof model !== 'string' || typeof manufacturer !== 'string') {
    return { ok: false, error: BAD_SHAPE };
  }
  // 긴 글을 그대로 외부에 보내지 않게 — 품목·모델·제조사 칸 한도와 같은 길이로 자름
  const q = {
    item: [...item.trim()].slice(0, CONSUMABLE_LIMITS.item).join(''),
    model: [...model.trim()].slice(0, CONSUMABLE_LIMITS.model).join(''),
    maker: [...manufacturer.trim()].slice(0, CONSUMABLE_LIMITS.maker).join(''),
  };
  if (!q.item && !q.model) {
    return { ok: false, error: '품목이나 모델명을 먼저 입력해주세요.' };
  }
  try {
    const result = await searchInternetPrice(q.item, q.model, q.maker);
    if (!result.price) return { ok: false, error: '인터넷에서 가격을 찾지 못했어요.' };
    return { ok: true, price: result.price, source: result.source };
  } catch (err) {
    console.error(`[consumables] 가격 조회 실패 code=${err instanceof Error ? err.name : 'unknown'}`);
    return { ok: false, error: '가격 조회에 실패했어요 — 잠시 뒤 다시 해 주세요.' };
  }
}

/** 일괄 수정 — 줄마다 updatedAt 과 같이. 하나라도 그 사이 바뀌었으면 아무 줄도 안 씀 */
export async function updateConsumablesBulk(
  updates: { id: string; updatedAt: string; entry: ConsumableInput }[],
): Promise<ActionResult> {
  const g = await guard();
  if (!g.ok) return g;
  if (!Array.isArray(updates) || updates.length === 0) return { ok: false, error: '선택한 항목이 없어요.' };
  if (updates.length > MAX_ROWS) return { ok: false, error: `한 번에 ${MAX_ROWS}줄까지만 고칠 수 있어요.` };
  const rows: Parameters<typeof updateConsumableRows>[0] = [];
  for (const [i, u] of updates.entries()) {
    const input = cleanValues(u?.entry);
    if (!validId(u?.id) || !validStamp(u?.updatedAt) || !input) return { ok: false, error: BAD_SHAPE };
    const db = toDbValues(input);
    if (!db.ok) return { ok: false, error: `${i + 1}번째 줄: ${db.error}` };
    rows.push({ id: u.id, expectUpdatedAt: u.updatedAt, values: db.values });
  }
  const r = await updateConsumableRows(rows, g.by);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, message: `${r.changed}줄을 저장했어요.` };
}

/** 머리 안내 글 고치기(예: "책정날짜 : …") — 300자, 비우면 안내가 사라짐 */
export async function saveConsumablesNoticeAction(text: string, updatedAt: string): Promise<ActionResult> {
  const g = await guard();
  if (!g.ok) return g;
  if (typeof text !== 'string' || typeof updatedAt !== 'string' || updatedAt.length > 64) return { ok: false, error: BAD_SHAPE };
  const clean = text.trim();
  if ([...clean].length > CONSUMABLE_LIMITS.notice) return { ok: false, error: `안내 글은 ${CONSUMABLE_LIMITS.notice}자까지만 적을 수 있어요.` };
  const r = await saveConsumablesNotice(clean, g.by, updatedAt);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, message: '안내 글을 저장했어요.' };
}
