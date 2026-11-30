/**
 * S/N 표기 차이를 무시하는 열쇠 — 반출 보고 찾기·서버 다시 확인·(③) IT재고 찾기가 모두 이 함수 하나(W5).
 * import 없는 순수 함수(브라우저·서버·Node 시험 같이).
 *
 * 규칙(순서대로): 전각 → 반각(NFKC) · 대문자 · 괄호 안 지움 · 첫 낱말만 · 영문숫자만 · 영문 O → 숫자 0
 *   예) ' 5cd-1234 xyz' → '5CD1234',  '(S/N)ABC12345' → 'ABC12345',  'ABCO1234' → 'ABC01234'
 */
export function serialKey(raw: string | null | undefined): string {
  let s = String(raw ?? '').normalize('NFKC').toUpperCase();
  // 괄호 안 지움 — 닫는 괄호가 없으면 끝까지
  s = s.replace(/\([^)]*\)?/g, ' ');
  const first = s.trim().split(/\s+/)[0] ?? '';
  return first.replace(/[^A-Z0-9]/g, '').replace(/O/g, '0');
}

/** 같은 S/N 인지(대소문자·앞뒤 공백만 무시 — 표기 차이 무시는 serialKey 로) */
export function sameSerialExact(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = String(a ?? '').trim().toUpperCase();
  const y = String(b ?? '').trim().toUpperCase();
  return x !== '' && x === y;
}

/** 같은 S/N 열쇠인지(둘 다 비어 있지 않을 때만 true) */
export function sameSerialKey(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = serialKey(a);
  const y = serialKey(b);
  return x !== '' && x === y;
}

/**
 * works·사본에서 S/N 후보를 받아 올 ILIKE 패턴(서버 쪽 1차 거르기 — 받은 줄은 serialKey 로 정확히 다시 비교).
 * - tight: '%ABC_1234%' — 앞뒤 글자(괄호·꼬리 낱말)·대소문자·O/0(숫자 0 자리는 '_' 한 글자 아무거나) 차이
 * - loose: '%A%B%C%_%1%2%3%4%' — 사이에 하이픈·점 등이 낀 표기까지
 * key 는 serialKey 결과(영문 대문자·숫자만)여야 함 — 그 밖의 글자가 있으면 null(패턴에 와일드카드가 섞이지 않게).
 */
export function serialLikePatterns(key: string): { tight: string; loose: string } | null {
  if (!/^[A-Z0-9]+$/.test(key)) return null;
  const chars = [...key].map((c) => (c === '0' ? '_' : c));
  return { tight: `%${chars.join('')}%`, loose: `%${chars.join('%')}%` };
}
