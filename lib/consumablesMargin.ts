/**
 * 소모품 마진율 ↔ 판매단가 — 순수 함수(import 0줄 → `node --experimental-strip-types` 로 바로 시험).
 * 화면·서버가 **같은 함수**를 부름(사본 금지). 마진은 DB 에 저장하지 않고 두 단가로 늘 계산.
 * 식(사용자 2026-12-07 결정): 마진율(%) = (판매단가 − 구매단가) ÷ 구매단가 × 100  (시트 수식의 ÷판매단가는 따르지 않음)
 * 되계산: 판매단가 = 구매단가 × (1 + 마진율/100) → 원 단위 반올림(되읽은 마진율이 1/100 % 쯤 다를 수 있음 — 정상).
 * 구매단가가 없거나 0 이면 마진율을 구할 수 없음(null).
 */

const MAX_WON = 1_000_000_000;

/** 구매·판매단가(원, 정수) → 마진율(%) 숫자. 못 구하면 null */
export function marginPercent(buy: number | null | undefined, sell: number | null | undefined): number | null {
  if (typeof buy !== 'number' || typeof sell !== 'number') return null;
  if (!Number.isFinite(buy) || !Number.isFinite(sell) || buy <= 0) return null;
  return ((sell - buy) / buy) * 100;
}

/** 화면에 보이는 마진율 글자 — 소수 한 자리 + %. 못 구하면 '' */
export function marginText(buy: number | null | undefined, sell: number | null | undefined): string {
  const m = marginPercent(buy, sell);
  return m === null ? '' : `${m.toFixed(1)}%`;
}

/** 사람이 친 마진율 글자 → 숫자. "30"·"30%"·"-5.5 %" 만. 비었거나 이상하면 null */
export function parseMargin(text: string | null | undefined): number | null {
  const m = /^(-?\d+(?:\.\d+)?)\s*%?$/.exec(String(text ?? '').trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

/** 구매단가 + 마진율(%) → 판매단가(원 단위 반올림). 구매단가 없음/0 이거나 범위(0~10억) 밖이면 null */
export function sellFromMargin(buy: number | null | undefined, margin: number | null | undefined): number | null {
  if (typeof buy !== 'number' || typeof margin !== 'number') return null;
  if (!Number.isFinite(buy) || !Number.isFinite(margin) || buy <= 0) return null;
  const sell = Math.round(buy * (1 + margin / 100));
  if (!Number.isFinite(sell) || sell < 0 || sell > MAX_WON) return null;
  return sell;
}
