/**
 * AI 구독 결제 — 원화 계산(AM12)과 금액 글. 순수. **원화는 화면에서 계산만 하고 저장하지 않음** — 환율을 고치면 지난 달까지 다시 계산돼야 함.
 * 순서는 firstoa-system app/lib/ai-subscription/fx.ts 와 같음: ① 사람이 넣은 카드 실제 원화 → ② 그 달 환율 → ③ 기본 환율 → 없으면 null.
 * 그쪽과 다른 것: 환율이 없으면 0원이 아니라 null(모름) — 합계에서 조용히 0 으로 세지 않게. 원화 영수증도 카드 실제 원화가 있으면 그것을 씀.
 */
import { AI_FX_MAX, AI_FX_MIN } from './types';
import type { AiFx, AiFxRow, AiReceiptRow, AiWon } from './types';

export type AiMoneyRow = Pick<AiReceiptRow, 'paidOn' | 'currency' | 'total' | 'krwActual'>;

/** 환율 값이 쓸 수 있는 범위인지(DB 검사와 같게 — 소수 2자리) */
export function isValidRate(rate: number): boolean {
  return Number.isFinite(rate) && rate >= AI_FX_MIN && rate <= AI_FX_MAX;
}
/** 환율 열쇠 꼴 — 'base' 또는 'YYYY-MM'(01~12). DB 검사와 같게 */
export function isFxKey(key: string): boolean {
  return key === 'base' || /^\d{4}-(?:0[1-9]|1[0-2])$/.test(key);
}

/** it_ai_fx 줄들 → 화면 모양 */
export function fxFromRows(rows: readonly AiFxRow[]): AiFx {
  const fx: AiFx = { base: null, months: {} };
  for (const r of rows) {
    if (!isFxKey(r.key) || !isValidRate(r.rate)) continue;
    if (r.key === 'base') fx.base = r.rate;
    else fx.months[r.key] = r.rate;
  }
  return fx;
}

/** 한 줄의 원화. won 이 null 이면 "모름" — 0 으로 바꿔 쓰지 말 것 */
export function wonOf(r: AiMoneyRow, fx: AiFx): AiWon {
  if (r.krwActual !== null && r.krwActual > 0) return { won: Math.round(r.krwActual), basis: 'actual', rate: null, estimated: false };
  if (r.currency === 'KRW') return { won: Math.round(r.total), basis: 'krw', rate: null, estimated: false };
  if (r.currency === 'USD') {
    const monthly = fx.months[r.paidOn.slice(0, 7)];
    if (monthly) return { won: Math.round(r.total * monthly), basis: 'month', rate: monthly, estimated: true };
    if (fx.base) return { won: Math.round(r.total * fx.base), basis: 'base', rate: fx.base, estimated: true };
  }
  return { won: null, basis: 'none', rate: null, estimated: false };
}

// ───────── 글 ─────────

/** `29,410원` */
export function formatWon(n: number): string {
  return `${Math.round(n).toLocaleString('ko-KR')}원`;
}

/** 원래 돈 글 — `$20.00` · `29,000원` · `20.00 EUR` */
export function formatOriginal(total: number, currency: string): string {
  if (currency === 'KRW') return formatWon(total);
  const n = total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency === 'USD' ? `$${n}` : `${n} ${currency}`;
}

/** 원화 글 — `약 29,000원(12월 환율)` · `약 29,000원(기본 환율)` · `29,410원(카드)` · `29,000원` · `원화 모름(환율을 넣어 주세요)` */
export function wonText(r: AiMoneyRow, fx: AiFx): string {
  const w = wonOf(r, fx);
  if (w.won === null) return r.currency === 'USD' ? '원화 모름(환율을 넣어 주세요)' : '원화 모름(카드 실제 원화를 넣어 주세요)';
  const s = formatWon(w.won);
  if (w.basis === 'actual') return `${s}(카드)`;
  if (w.basis === 'month') return `약 ${s}(${Number(r.paidOn.slice(5, 7))}월 환율)`;
  if (w.basis === 'base') return `약 ${s}(기본 환율)`;
  return s;
}

/** 목록 한 칸 글 — `$20.00 · 약 29,000원(12월 환율)`. 원화 영수증은 `29,000원` 하나만 */
export function moneyText(r: AiMoneyRow, fx: AiFx): string {
  const w = wonText(r, fx);
  return r.currency === 'KRW' && wonOf(r, fx).basis === 'krw' ? w : `${formatOriginal(r.total, r.currency)} · ${w}`;
}
