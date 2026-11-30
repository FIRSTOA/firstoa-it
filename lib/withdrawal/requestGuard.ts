/**
 * 반출 보고 일반 API(사진·임대리스트 찾기, ② OCR·요청자)의 "같은 사이트에서 온 요청만"(설계 W17·§3-4) — 순수 함수.
 * 로그인 전이라 막는 최소 장치: 브라우저가 붙이는 Sec-Fetch-Site(있으면 'same-origin' 만) → 없으면 Origin 의 host 가 요청 host 와 같은지.
 * 둘 다 없으면 allowNoHeaders(읽기 GET 만 — 오래된 Safari 는 같은 출처 GET 에 둘 다 안 붙임)일 때만 통과.
 * (서버 액션은 Next 가 Origin·Host 를 따로 확인함)
 */
export function isSameSiteRequest(
  headers: { get(name: string): string | null },
  opts: { allowNoHeaders?: boolean } = {},
): boolean {
  const site = headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  const origin = headers.get('origin');
  if (origin) {
    let originHost: string;
    try {
      originHost = new URL(origin).host.toLowerCase();
    } catch {
      return false;
    }
    const reqHost = (headers.get('x-forwarded-host') || headers.get('host') || '').split(',')[0].trim().toLowerCase();
    return reqHost !== '' && originHost === reqHost;
  }
  return Boolean(opts.allowNoHeaders);
}

/** 보고 id — uuid 꼴만(소문자로 돌려줌), 아니면 null */
export function parseWithdrawalId(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s) ? s : null;
}
