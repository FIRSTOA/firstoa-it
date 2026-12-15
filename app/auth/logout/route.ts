import { after, NextResponse, type NextRequest } from 'next/server';
import { readSessionSecret, sessionNotBeforeMs } from '@/lib/auth/config';
import { AUTH_RESPONSE_HEADERS, SESSION_COOKIE, gwCookieClears, sessionCookie, whoCookie } from '@/lib/auth/rules';
import { revokeSession } from '@/lib/auth/sessionStore';
import { verifySession } from '@/lib/auth/token';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';

/**
 * POST /auth/logout — 위 오른쪽 ⏻ → 확인 창의 <form method="post">(설계 G25).
 * 같은 사이트 요청만 → 기록 표 revoked_at(응답 뒤 — 실패해도 진행) → 쿠키 둘 + 업무일지(그룹웨어 /gw) 쿠키 넷 지움 → 303 /login?bye=1.
 * 기간이 끝난 쿠키도 서명이 맞으면 그 줄을 끊음. 그룹웨어 로그아웃은 안 함(주소 없음 — 담당자에게 물음 §12).
 * GET 은 없음(405) — 링크·미리 읽기로 로그아웃되지 않게.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!isSameSiteRequest(req.headers)) {
    console.warn('[auth] logout code=cross_site');
    const res = new NextResponse('이 화면에서만 로그아웃할 수 있어요', {
      status: 403,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
    for (const [k, v] of Object.entries(AUTH_RESPONSE_HEADERS)) res.headers.set(k, v);
    return res;
  }

  const raw = req.cookies.get(SESSION_COOKIE)?.value;
  const secret = readSessionSecret();
  if (raw && secret) {
    const v = await verifySession(raw, secret, { now: Date.now(), notBefore: sessionNotBeforeMs() });
    const sid = v.ok ? v.payload.sid : v.reason === 'expired' || v.reason === 'too_old' ? v.payload.sid : null;
    if (sid) {
      after(async () => {
        await revokeSession(sid); // 실패는 sessionStore 가 code 로 로그 — 로그아웃은 그대로 됨
      });
    }
  }

  const res = new NextResponse(null, { status: 303, headers: { Location: '/login?bye=1' } });
  for (const [k, v] of Object.entries(AUTH_RESPONSE_HEADERS)) res.headers.set(k, v);
  res.cookies.set(sessionCookie('', 0));
  res.cookies.set(whoCookie('', 0));
  // 업무일지(그룹웨어 /gw) 로그인도 같이 끊음 — 공용 PC 에서 앞사람 업무일지가 남지 않게(WL7). 값은 안 읽음
  for (const c of gwCookieClears()) res.cookies.set(c);
  console.info('[auth] logout code=ok');
  return res;
}
