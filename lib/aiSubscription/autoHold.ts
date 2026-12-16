import 'server-only';

/**
 * AI 구독 결제 — 남겨 둠 한 줄 [넣기]/[버리기]. 서버 전용. 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §4-4 끝.
 * 로그인·같은 사이트 확인은 부르는 액션(app/ai-subscription/autoActions.ts)이. 결과는 code 만(글은 액션이) — 표 오류는 던짐.
 *  - 새 줄(new): **먼저 다 확인** → 남겨 둠을 차지(added) → 영수증 넣기 → 잇기. 두 사람이 같이 눌러도 한 번만 들어감.
 *    차지한 뒤 멈추면(stuck) 다시 [넣기] — 같은 메일의 영수증이 이미 생겼으면 새로 안 넣고 잇기만.
 *  - 바뀜(changed): 영수증을 **먼저** 고치고(본 뒤로 안 바뀌었을 때만) 그다음 정함 — 중간에 멈춰도 줄이 목록에 그대로 남음.
 */
import { AI_AUTO_APART_MIN, AI_AUTO_BY, AI_AUTO_COPY_MIN } from './autoConfig';
import { minuteOf } from './autoCopies';
import { decideHold, linkHold, readHold, type AiHoldRow } from './autoStore';
import type { AiHoldReason } from './autoTypes';
import { dedupBase, judgeRows, manualDedupKey, planSave, similarExisting } from './dedup';
import { applyUpdatePlan, insertManual, lookupExisting, readExistingByIds, readKeysStartingWith } from './store';
import type { AiExistingRow, AiReceiptClean } from './types';

export type AiHoldOutcome =
  | 'ok'
  /** 그 사이 누가 정했거나 바꿈 */
  | 'conflict'
  | 'not_found'
  /** 같은 영수증이 이미 목록에 있음 · 숫자에서 뺀 것 중에 있음 */
  | 'duplicate'
  | 'duplicate_void'
  /** 남겨 둔 **뒤에** 같은 날 같은 금액이 들어옴 — 사람이 그 사실을 못 봤으므로 막음 */
  | 'same_day'
  /** 바뀜 — 고칠 영수증이 없어졌거나 숫자에서 뺀 것 · 사람이 고친 값이라 안 덮음 */
  | 'target_gone'
  | 'person_edited'
  /** 넣었는지 모름 — 다시 누르면 이어서 함 */
  | 'unsure';

/** 남겨 둘 때 "같은 돈일 수 있음"을 이미 알렸는지 */
const TWIN_TOLD: ReadonlySet<AiHoldReason> = new Set<AiHoldReason>(['same_day_same_amount', 'time_differs', 'twin_unclear', 'possible_duplicate', 'cross_mailbox', 'batch_conflict']);

/** DB 가 분명히 거절한 오류(= 안 들어감). 끊김·시간 초과는 code 가 없음 */
const refusedByDb = (err: unknown) => /^(?:[0-9A-Z]{5}|PGRST\d+)$/.test(String((err as { code?: unknown } | null)?.code ?? ''));

export async function dropHold(id: string, expectedUpdatedAt: string, by: string): Promise<AiHoldOutcome> {
  const hold = await readHold(id);
  if (!hold) return 'not_found';
  if (hold.updatedAt !== expectedUpdatedAt || (hold.state !== 'open' && !isStuck(hold))) return 'conflict';
  // 넣다 멈춘 줄은 이미 들어갔을 수 있음 → 버리지 않고 먼저 잇기
  if (isStuck(hold) && (await findInserted(hold))) return 'duplicate';
  return (await decideHold(id, expectedUpdatedAt, 'dropped', by)) ? 'ok' : 'conflict';
}

export async function addHold(id: string, expectedUpdatedAt: string, by: string): Promise<AiHoldOutcome> {
  const hold = await readHold(id);
  if (!hold) return 'not_found';
  if (hold.updatedAt !== expectedUpdatedAt || (hold.state !== 'open' && !isStuck(hold))) return 'conflict';
  return hold.kind === 'changed' ? fixReceipt(hold, by) : insertReceipt(hold, by);
}

const isStuck = (h: AiHoldRow) => h.state === 'added' && h.kind === 'new' && h.receiptId === null;

function cleanOf(hold: AiHoldRow): { receipt: AiReceiptClean; mailTime: string | null } {
  const { box: _box, mailTime, ...receipt } = hold.receipt;
  return { receipt, mailTime };
}

/** 이 줄과 견줄 저장된 영수증들 — 같은 열쇠 앞부분·같은 번호·앞뒤 하루 */
async function nearby(receipt: AiReceiptClean): Promise<{ all: AiExistingRow[]; keys: string[] }> {
  const base = dedupBase(receipt);
  const no = receipt.receiptNo;
  const keys = no ? [base] : await readKeysStartingWith(`${base}#`);
  const have = await lookupExisting({ keys, receiptNos: no ? [no] : [], paidFrom: receipt.paidOn, paidTo: receipt.paidOn }, { times: true });
  return { all: [...new Map([...have.byKey, ...have.byReceiptNo, ...have.byPaidOn].map((e) => [e.id, e])).values()], keys };
}

/** 같은 메일의 영수증(번호가 같거나, 번호가 없으면 열쇠 앞부분·받은 날·시각이 같음) */
function sameMail(hold: AiHoldRow, all: readonly AiExistingRow[]): AiExistingRow | undefined {
  const { receipt, mailTime } = cleanOf(hold);
  const base = dedupBase(receipt);
  if (receipt.receiptNo) return all.find((e) => e.dedupKey === base || e.receiptNo === receipt.receiptNo);
  const at = minuteOf(receipt.mailDate, mailTime);
  if (at === null) return undefined;
  return all.find((e) => {
    const t = minuteOf(e.mailDate, e.mailTime);
    return e.dedupKey.startsWith(`${base}#`) && t !== null && Math.abs(t - at) <= AI_AUTO_COPY_MIN;
  });
}

/** 넣다 멈춘 줄의 영수증이 이미 생겼는지 — 받은 시각을 모르면 시각 없이 들어간 같은 줄 */
async function findInserted(hold: AiHoldRow): Promise<AiExistingRow | null> {
  const { receipt, mailTime } = cleanOf(hold);
  const { all } = await nearby(receipt);
  const hit = sameMail(hold, all);
  if (hit || receipt.receiptNo || (mailTime && receipt.mailDate)) return hit ?? null;
  const base = dedupBase(receipt);
  return all.find((e) => e.dedupKey.startsWith(`${base}#`) && e.source === 'aside' && e.mailDate === receipt.mailDate && !e.mailTime && e.editedAt !== null) ?? null;
}

async function insertReceipt(hold: AiHoldRow, by: string): Promise<AiHoldOutcome> {
  const { receipt, mailTime } = cleanOf(hold);
  if (isStuck(hold)) {
    const done = await findInserted(hold);
    if (done) {
      await linkHold(hold.id, done.id);
      return 'ok';
    }
  }
  const { all, keys } = await nearby(receipt);
  const same = sameMail(hold, all);
  if (same) return same.state === 'void' ? 'duplicate_void' : 'duplicate';
  // 같은 돈일 수 있는 줄 — 받은 시각이 한 시간 넘게 다르면 따로 낸 돈
  const at = minuteOf(receipt.mailDate, mailTime);
  const base = dedupBase(receipt);
  const alike = new Set(similarExisting(receipt, all).map((s) => s.id));
  const twin = all.some((e) => {
    if (e.state === 'void' || !(alike.has(e.id) || (!receipt.receiptNo && e.dedupKey.startsWith(`${base}#`)))) return false;
    const t = minuteOf(e.mailDate, e.mailTime);
    return at === null || t === null || Math.abs(t - at) <= AI_AUTO_APART_MIN;
  });
  if (twin && !hold.reasons.some((c) => TWIN_TOLD.has(c))) return 'same_day';

  const { key } = manualDedupKey(receipt, keys);
  const claimed = await decideHold(hold.id, hold.updatedAt, 'added', by);
  if (!claimed) return 'conflict';
  let rowId: string;
  try {
    const r = await insertManual({ dedupKey: key, receipt, kindOverride: null, krwActual: null, by, auto: { createdBy: AI_AUTO_BY, mailTime } });
    if (r.kind === 'duplicate') {
      await decideHold(hold.id, claimed.updatedAt, 'open', '');
      return 'duplicate';
    }
    rowId = r.row.id;
  } catch (err) {
    if (!refusedByDb(err)) return 'unsure';
    await decideHold(hold.id, claimed.updatedAt, 'open', '');
    throw err;
  }
  try {
    await linkHold(hold.id, rowId);
  } catch {
    return 'unsure';
  }
  return 'ok';
}

/** 바뀜 — 사람 붙여넣기의 '고치기'와 같은 길(judgeRows → planSave → updated_at 조건부) */
async function fixReceipt(hold: AiHoldRow, by: string): Promise<AiHoldOutcome> {
  const { receipt } = cleanOf(hold);
  const now = hold.receiptId ? (await readExistingByIds([hold.receiptId]))[0] : undefined;
  if (!now || now.state === 'void') return 'target_gone';
  const [row] = judgeRows([{ index: 1, receipt, reasons: [], unreadable: null, hint: '', key: now.dedupKey, sameAs: null }], { byKey: [now], byReceiptNo: [], byPaidOn: [] });
  if (row.verdict === 'changed') {
    const plan = planSave([row], [{ key: row.key, expectedUpdatedAt: now.updatedAt }]);
    if (!plan.updates[0] || !(await applyUpdatePlan(plan.updates[0]))) return 'conflict';
  } else if (row.changes.length > 0) return 'person_edited';
  return (await decideHold(hold.id, hold.updatedAt, 'added', by)) ? 'ok' : 'conflict';
}
