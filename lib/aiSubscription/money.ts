/**
 * AI 구독 결제 — 원화 계산(AM12)과 금액 글. 순수. **원화는 화면에서 계산만 하고 저장하지 않음** — 환율을 고치면 지난 달까지 다시 계산돼야 함.
 * 순서(2026-12-16 사용자 "그 날짜 기준으로"): ① 사람이 넣은 카드 실제 원화 → ② 사람이 직접 정한 그 달 환율 → ③ **결제일 환율(저절로 — fxDaily.ts)** → ④ 기본 환율 → 없으면 null.
 * firstoa-system app/lib/ai-subscription/fx.ts 에는 ③이 없음. 그쪽과 다른 것: 환율이 없으면 0원이 아니라 null(모름) — 합계에서 조용히 0 으로 세지 않게. 원화 영수증도 카드 실제 원화가 있으면 그것을 씀.
 */
import { addDaysYmd } from '@/lib/contracts/renewal';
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

/** 결제일이 주말·휴일이면 앞 영업일을 며칠까지 거슬러 찾나(가장 긴 연휴보다 넉넉히) */
const DAY_BACK = 10;

/** 날짜별 환율 응답(`{ rates: { 'YYYY-MM-DD': { KRW: 1321.5 } } }`) → 날짜 → 환율. 모양이 다르거나 범위 밖이면 그 날은 버림 */
export function daysFromRates(v: unknown): Record<string, number> {
  const rates = v && typeof v === 'object' ? (v as { rates?: unknown }).rates : null;
  const out: Record<string, number> = {};
  if (!rates || typeof rates !== 'object') return out;
  for (const [day, r] of Object.entries(rates as Record<string, unknown>)) {
    const krw = r && typeof r === 'object' ? (r as { KRW?: unknown }).KRW : null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && typeof krw === 'number' && isValidRate(krw)) out[day] = krw;
  }
  return out;
}

/** 결제일 환율 — 그날 값이 없으면(주말·휴일·오늘) 바로 앞 영업일. 너무 멀거나 날짜 꼴이 아니면 null */
export function dayRateOf(paidOn: string, days: Readonly<Record<string, number>>): { on: string; rate: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) return null;
  for (let i = 0, d = paidOn; i <= DAY_BACK; i++, d = addDaysYmd(d, -1)) if (days[d]) return { on: d, rate: days[d] };
  return null;
}

/** it_ai_fx 줄들(사람이 넣은 것) + 날짜별 환율 → 화면 모양 */
export function fxFromRows(rows: readonly AiFxRow[], days: Record<string, number> = {}): AiFx {
  const fx: AiFx = { base: null, months: {}, days };
  for (const r of rows) {
    if (!isFxKey(r.key) || !isValidRate(r.rate)) continue;
    if (r.key === 'base') fx.base = r.rate;
    else fx.months[r.key] = r.rate;
  }
  return fx;
}

/** 한 줄의 원화. won 이 null 이면 "모름" — 0 으로 바꿔 쓰지 말 것 */
export function wonOf(r: AiMoneyRow, fx: AiFx): AiWon {
  if (r.krwActual !== null && r.krwActual > 0) return { won: Math.round(r.krwActual), basis: 'actual', rate: null, rateOn: null, estimated: false };
  if (r.currency === 'KRW') return { won: Math.round(r.total), basis: 'krw', rate: null, rateOn: null, estimated: false };
  if (r.currency === 'USD') {
    const monthly = fx.months[r.paidOn.slice(0, 7)];
    if (monthly) return { won: Math.round(r.total * monthly), basis: 'month', rate: monthly, rateOn: null, estimated: true };
    const day = dayRateOf(r.paidOn, fx.days);
    if (day) return { won: Math.round(r.total * day.rate), basis: 'day', rate: day.rate, rateOn: day.on, estimated: true };
    if (fx.base) return { won: Math.round(r.total * fx.base), basis: 'base', rate: fx.base, rateOn: null, estimated: true };
  }
  return { won: null, basis: 'none', rate: null, rateOn: null, estimated: false };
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

/** 원화 글 — `약 29,000원(12/3 환율)`(결제일) · `약 29,000원(12월 환율)`(직접 정함) · `약 29,000원(기본 환율)` · `29,410원(카드)` · `29,000원` · `원화 모름(환율을 못 찾았어요)` */
export function wonText(r: AiMoneyRow, fx: AiFx): string {
  const w = wonOf(r, fx);
  if (w.won === null) return r.currency === 'USD' ? '원화 모름(환율을 못 찾았어요)' : '원화 모름(카드 실제 원화를 넣어 주세요)';
  const s = formatWon(w.won);
  if (w.basis === 'actual') return `${s}(카드)`;
  if (w.basis === 'month') return `약 ${s}(${Number(r.paidOn.slice(5, 7))}월 환율)`;
  if (w.basis === 'day' && w.rateOn) return `약 ${s}(${Number(w.rateOn.slice(5, 7))}/${Number(w.rateOn.slice(8, 10))} 환율)`;
  if (w.basis === 'base') return `약 ${s}(기본 환율)`;
  return s;
}

/** 목록 한 칸 글 — `$20.00 · 약 29,000원(12/3 환율)`. 원화 영수증은 `29,000원` 하나만 */
export function moneyText(r: AiMoneyRow, fx: AiFx): string {
  const w = wonText(r, fx);
  return r.currency === 'KRW' && wonOf(r, fx).basis === 'krw' ? w : `${formatOriginal(r.total, r.currency)} · ${w}`;
}
