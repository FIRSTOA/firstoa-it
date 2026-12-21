import { NextResponse, type NextRequest } from 'next/server';
import { AUTH_RESPONSE_HEADERS, DEFAULT_NEXT, safeNext } from '@/lib/auth/rules';

/**
 * GET /auth/login?next=… — 예전 [그룹웨어로 로그인] 단추 주소. 2026-12-21 부터 로그인은 /login 화면에서 사번·이름·비밀번호로
 * (WORK 로그인 방식 — POST /auth/work). 예전 링크·북마크가 깨지지 않게 /login 으로 돌려보내기만(상대 주소, 303).
 */
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest): Promise<NextResponse> {
  const next = safeNext(req.nextUrl.searchParams.get('next'));
  const to = next === DEFAULT_NEXT ? '/login' : `/login?next=${encodeURIComponent(next)}`;
  const res = new NextResponse(null, { status: 303, headers: { Location: to } });
  for (const [k, v] of Object.entries(AUTH_RESPONSE_HEADERS)) res.headers.set(k, v);
  return res;
}
