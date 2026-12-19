/**
 * 소모품 가격표 — 금액·인터넷가격 글자 읽기/합치기와 글자 길이 한도(순수 함수, import 0줄).
 * 한도 숫자는 supabase/consumables_schema.sql 검사와 **같아야 함**. 인터넷가격 나누기·합치기는 이 파일 한 곳(사본 금지).
 */

export const CONSUMABLE_LIMITS = {
  gubun: 100,
  spec: 300,
  vendor: 100,
  item: 200,
  model: 200,
  maker: 100,
  note: 1000,
  netSource: 200,
  by: 50,
  notice: 300,
} as const;

export const MAX_WON = 1_000_000_000;

/** 금액 글자 → 원(정수). 빈 글자 = {ok:true, value:null}(안 적음). "₩ 18,480"·"18480"·"18,480원" 만, 못 읽으면 {ok:false} */
export function parseWon(text: string | null | undefined): { ok: true; value: number | null } | { ok: false } {
  const s = String(text ?? '').trim();
  if (!s) return { ok: true, value: null };
  const m = /^(?:₩|￦|\\)?\s*(\d{1,3}(?:,\d{3})+|\d+)\s*원?$/.exec(s);
  if (!m) return { ok: false };
  const n = Number(m[1].replace(/,/g, ''));
  if (!Number.isInteger(n) || n < 0 || n > MAX_WON) return { ok: false };
  return { ok: true, value: n };
}

/** 원 → "₩ 18,480" (없으면 '') */
export function formatWon(n: number | null | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '';
  return `₩ ${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}

/** 인터넷가격 한 칸 글자 → DB 두 칸. 금액을 못 읽으면 금액 null + 출처에 원문 전체(값을 잃지 않게) */
export function splitInternetPrice(text: string | null | undefined): { amount: number | null; source: string } {
  const s = String(text ?? '').trim();
  if (!s) return { amount: null, source: '' };
  const m = /^(?:₩|￦)?\s*(\d{1,3}(?:,\d{3})+|\d+)\s*원?\s*(?:\(([^()]*)\))?$/.exec(s);
  if (m) {
    const n = Number(m[1].replace(/,/g, ''));
    if (Number.isInteger(n) && n >= 0 && n <= MAX_WON) return { amount: n, source: (m[2] ?? '').trim() };
  }
  return { amount: null, source: s };
}

/** DB 두 칸 → 화면 한 칸 글자 ("9,900원 (OO몰)" · "9,900원" · 금액 없으면 출처 원문) */
export function joinInternetPrice(amount: number | null | undefined, source: string | null | undefined): string {
  const src = String(source ?? '').trim();
  if (typeof amount !== 'number') return src;
  const base = `${String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}원`;
  return src ? `${base} (${src})` : base;
}
