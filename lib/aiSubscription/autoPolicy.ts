/**
 * AI 구독 결제 — 매일 자동 받기에서 **무엇을 저장하고 무엇을 남겨 두나**(사람이 안 보는 저장이라 한 겹 더). 순수.
 * 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §4-4. 들어오는 줄은 사람 길과 같은 검사(parseAutoImport)·판정(judgeRows)을 이미 지난 것.
 *
 * 남겨 둘 까닭이 하나라도 있으면 남겨 둠(전부 적음) → 없고 확인할 것이 있으면 저장 + 확인 필요 → 그 밖 저장.
 * 이미 있는 줄과 같음·사람이 뺀 줄은 아무것도 안 함(되살리지 않음). 이미 있는데 **금액·날짜·통화**가 바뀐 줄은 덮지 않고 남겨 둠.
 */
import { AI_AUTO_JUMP, AI_AUTO_JUMP_FREE_WON, AI_AUTO_APART_MIN, AI_AUTO_MAX_NEW, AI_AUTO_ROUGH_RATE } from './autoConfig';
import { chatgptProduct, holdKeyOf, minuteOf, type AiHeldKey, type AiPlace } from './autoCopies';
import { AI_BOX_CHATGPT } from './autoTypes';
import type { AiAutoRow, AiHoldReason, AiHoldReceipt } from './autoTypes';
import type { AiInsertPlan } from './dedup';
import { wonOf, type AiMoneyRow } from './money';
import type { AiHistoryRow } from './store';
import type { AiCheckReason, AiExistingRow, AiFx, AiPreviewRow, AiReceiptClean } from './types';
import { effectiveKind, senderOk } from './vendors';
import { addMonthsYmd } from '@/lib/contracts/renewal';

/** 확인 필요 이유 중 저장하지 않고 남겨 둘 것(나머지는 저장 + 확인 필요) */
const HOLD_CODES: ReadonlySet<AiCheckReason> = new Set<AiCheckReason>([
  'unknown_vendor', 'unknown_currency', 'sender_mismatch', 'amount_text_mismatch', 'amount_text_missing', 'too_big', 'low_confidence', 'date_far',
  'possible_duplicate', 'batch_conflict', 'cross_mailbox',
]);

export type AiPolicyRow = {
  /** 이 글 안의 줄(메일함·받은 시각) */
  auto: AiAutoRow;
  judged: AiPreviewRow;
  /** 번호 없는 줄의 자리(번호 있는 줄은 null) */
  place: Extract<AiPlace, { kind: 'row' }> | null;
};

export type AiHoldPlan = { holdKey: string; kind: 'new' | 'changed'; receipt: AiHoldReceipt; receiptId: string | null; reasons: AiHoldReason[] };
export type AiPolicyResult = {
  inserts: AiInsertPlan[];
  holds: AiHoldPlan[];
  same: number;
  minor: number;
  unreadable: number;
  /** 전에 남겨 뒀거나 버린 줄이 또 온 것 */
  heldBefore: number;
  /** 통째로 남겨 둔 까닭(null = 줄마다 정함) */
  heldAll: 'run_too_many' | 'run_over_last_month' | null;
};

const round = (n: number) => Math.round(n * 100) / 100;

/** 크기 견주기용 원화 — 환율이 없으면 어림(달러), 달러·원이 아니면 null. **합계·화면에 쓰지 말 것** */
function roughWon(r: AiMoneyRow, fx: AiFx): number | null {
  const w = wonOf(r, fx).won;
  return w ?? (r.currency === 'USD' ? r.total * AI_AUTO_ROUGH_RATE : null);
}
const moneyOf = (r: AiReceiptClean): AiMoneyRow => ({ paidOn: r.paidOn, currency: r.currency, total: r.total, krwActual: null });

/** 같은 통화끼리 견줄 수 있으면 그것으로, 아니면 원화로 — 최고의 세 배 초과인지 */
function jumps(r: AiReceiptClean, pool: readonly AiHistoryRow[], fx: AiFx): boolean {
  const won = roughWon(moneyOf(r), fx);
  if (won !== null && won < AI_AUTO_JUMP_FREE_WON) return false;
  const same = pool.filter((h) => h.currency === r.currency).map((h) => h.total);
  if (same.length) return r.total > round(Math.max(...same) * AI_AUTO_JUMP);
  const wons = pool.map((h) => roughWon(h, fx)).filter((w): w is number => w !== null);
  return won === null || wons.length === 0 || won > Math.max(...wons) * AI_AUTO_JUMP;
}

/**
 * 줄마다 정하기. history = 지난 14달쯤의 영수증(얇은 줄, 뺀 줄 포함), existing = 판정에 쓴 저장된 줄(받은 시각까지), held = 남겨 둠 열쇠.
 */
export function decideRows(input: {
  rows: readonly AiPolicyRow[];
  history: readonly AiHistoryRow[];
  existing: readonly AiExistingRow[];
  held: readonly AiHeldKey[];
  fx: AiFx;
  today: string;
}): AiPolicyResult {
  const { rows, fx, today } = input;
  const history = input.history.filter((h) => h.state !== 'void');
  const byId = new Map(input.existing.map((e) => [e.id, e]));
  const heldKeys = new Set(input.held.map((h) => h.holdKey));
  const recentFrom = addMonthsYmd(today, -6);
  const out: AiPolicyResult = { inserts: [], holds: [], same: 0, minor: 0, unreadable: 0, heldBefore: 0, heldAll: null };

  const usedKeys = new Set<string>();
  const hold = (r: AiPolicyRow, kind: 'new' | 'changed', key: string, receiptId: string | null, reasons: readonly AiHoldReason[]) => {
    if (heldKeys.has(key)) return void out.heldBefore++;
    let holdKey = key;
    for (let i = 2; usedKeys.has(holdKey); i++) holdKey = `${key}~${i}`;
    usedKeys.add(holdKey);
    out.holds.push({ holdKey, kind, receipt: { ...r.judged.receipt!, box: r.auto.box, mailTime: r.auto.mailTime }, receiptId, reasons: [...new Set(reasons)].slice(0, 20) });
  };
  /** 저장하기로 한 줄(통째로 남겨 둘 때 되돌리려고 같이 둠) */
  const saves: { r: AiPolicyRow; plan: AiInsertPlan }[] = [];

  for (const r of rows) {
    const { judged, auto, place } = r;
    const x = judged.receipt;
    if (!x) {
      out.unreadable++;
      continue;
    }
    if (judged.verdict === 'same') {
      out.same++;
      continue;
    }
    if (judged.verdict === 'changed') {
      // 상품 글·좌석·세금은 메일함마다 조금씩 달리 읽힘 → 그대로 둠(금액이 같으면 합계가 안 바뀜)
      if (!judged.changes.some((c) => !c.locked && (c.field === 'total' || c.field === 'paidOn' || c.field === 'currency'))) {
        out.same++;
        out.minor++;
        continue;
      }
      hold(r, 'changed', `${judged.key}~${x.total}|${x.paidOn}|${x.currency}`, judged.existing?.id ?? null, ['changed', ...judged.reasons]);
      continue;
    }

    // ── 새 줄 ──
    const page = auto.box === AI_BOX_CHATGPT && x.fromDomain === '';
    const reasons = new Set<AiCheckReason>(judged.reasons);
    const holds: AiHoldReason[] = [];
    /** 적어 두되 남겨 둘 까닭으로는 안 치는 것 */
    const soft = new Set<AiCheckReason>();
    if (x.vendorKey && !page && !senderOk(x.vendorKey, x.fromDomain)) reasons.add('sender_mismatch');
    if (x.confidence === 'medium') reasons.add('medium_confidence');
    if (place?.twin) reasons.add('same_day_same_amount');
    if (reasons.has('possible_duplicate') && judged.similar.every((s) => clearlyApart(r, s.id ? byId.get(s.id) : undefined))) reasons.delete('possible_duplicate');
    // 같은 번호가 두 메일함에 다른 값으로 — 금액·날짜·통화가 다르면 남겨 둠, 세금·좌석·카드만 다르면 확인 필요, 한쪽만 읽었거나 상품 글만 다르면 봐줌
    if (reasons.has('batch_conflict')) {
      const others = rows.filter((o) => o.judged.sameIn === 'batch' && o.judged.key === judged.key && o.judged.receipt).map((o) => o.judged.receipt!);
      if (!others.some((o) => moneyDiffers(x, o))) {
        if (others.some((o) => partDiffers(x, o))) soft.add('batch_conflict');
        else reasons.delete('batch_conflict');
      }
    }
    // ChatGPT 화면 줄은 메일이 아니라 금액 글자를 안 적어 주는 일이 있음 → 확인 필요로만
    if (page) soft.add('amount_text_missing');

    const mine = history.filter((h) => h.vendorKey === x.vendorKey && effectiveKind(h) === x.kind);
    if (page) {
      const product = chatgptProduct(x.product);
      const past = history.filter((h) => h.vendorKey === x.vendorKey && product !== '' && chatgptProduct(h.product) === product).sort((a, b) => (a.paidOn < b.paidOn ? 1 : -1));
      if (past.length === 0 || past[0].currency !== x.currency || x.total > round(Math.max(...past.filter((h) => h.currency === x.currency).map((h) => h.total)) * AI_AUTO_JUMP)) holds.push('chatgpt_page');
    } else if (x.vendorKey && mine.length === 0) reasons.add('first_seen');
    else if (x.vendorKey) {
      const recent = mine.filter((h) => h.paidOn >= recentFrom);
      if (jumps(x, recent.length ? recent : mine, fx)) holds.push('amount_jump');
    }
    if (place?.hold) holds.push(place.hold);
    holds.push(...[...reasons].filter((c) => HOLD_CODES.has(c) && !soft.has(c)));

    if (holds.length) {
      hold(r, 'new', holdKeyOf(x, auto.mailTime, place?.n ?? 1), null, [...holds, ...reasons]);
      continue;
    }
    // 전에 남겨 둔 번호 있는 줄이 이번엔 멀쩡하게 읽혀 와도 저절로 넣지 않음(사람이 [넣기]를 누르면 두 번 들어감)
    if (x.receiptNo && heldKeys.has(judged.key)) {
      out.heldBefore++;
      continue;
    }
    saves.push({ r, plan: { dedupKey: judged.key, receipt: x, state: reasons.size ? 'check' : 'ok', checkReasons: [...reasons], mailTime: auto.mailTime } });
  }

  // ── 실행 전체 ──
  const newHolds = out.holds.filter((h) => h.kind === 'new').length;
  const lastMonth = addMonthsYmd(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
  const sum = (list: readonly AiMoneyRow[]) => list.reduce((s, m) => s + (roughWon(m, fx) ?? 0), 0);
  const before = sum(history.filter((h) => h.paidOn.slice(0, 7) === lastMonth));
  if (saves.length + newHolds > AI_AUTO_MAX_NEW) out.heldAll = 'run_too_many';
  else if (before > 0 && sum(saves.map((s) => moneyOf(s.plan.receipt))) > before) out.heldAll = 'run_over_last_month';
  if (out.heldAll) {
    const why = out.heldAll;
    for (const h of out.holds) h.reasons = [why, ...h.reasons].slice(0, 20);
    for (const { r, plan } of saves) hold(r, 'new', holdKeyOf(plan.receipt, r.auto.mailTime, r.place?.n ?? 1), null, [why, ...plan.checkReasons]);
  } else out.inserts = saves.map((s) => s.plan);
  return out;

  /** 의심한 저장 줄과 둘 다 번호가 없고 받은 시각이 한 시간 넘게 다르면 따로 낸 돈 */
  function clearlyApart(r: AiPolicyRow, e: AiExistingRow | undefined): boolean {
    if (!e || e.receiptNo || r.judged.receipt!.receiptNo) return false;
    const [a, b] = [minuteOf(r.judged.receipt!.mailDate, r.auto.mailTime), minuteOf(e.mailDate, e.mailTime)];
    return a !== null && b !== null && Math.abs(a - b) > AI_AUTO_APART_MIN;
  }
}

function moneyDiffers(a: AiReceiptClean, b: AiReceiptClean): boolean {
  return Math.abs(a.total - b.total) > 0.005 || a.paidOn !== b.paidOn || a.currency !== b.currency;
}
/** 둘 다 적혀 있는데 다른 칸(세금·좌석·카드) */
function partDiffers(a: AiReceiptClean, b: AiReceiptClean): boolean {
  return (['subtotal', 'tax', 'seats', 'cardLast4'] as const).some((f) => a[f] !== null && a[f] !== '' && b[f] !== null && b[f] !== '' && a[f] !== b[f]);
}
