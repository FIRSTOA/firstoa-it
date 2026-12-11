import { NextResponse, type NextRequest } from 'next/server';
import { STATE_MAX_AGE_SEC, readSessionSecret } from '@/lib/auth/config';
import { authorizeUrl, requestOriginOf, siteOrigin } from '@/lib/auth/groupware';
import { AUTH_RESPONSE_HEADERS, DEFAULT_NEXT, safeNext, stateCookie } from '@/lib/auth/rules';
import { encodeStateCookie, randomToken } from '@/lib/auth/token';

/**
 * GET /auth/login?next=… — [그룹웨어로 로그인] 단추가 오는 곳(설계 G1 ①·G2·G18·G19).
 * state(무작위 32바이트)를 만들어 state 쿠키(Path=/auth·10분)에 돌아갈 주소와 같이 넣고 그룹웨어 authorize 로 보냄.
 * - 운영 주소가 아닌 주소(미리보기·다른 별칭)로 들어오면 운영 주소의 /login 으로(쿠키가 엉뚱한 주소에 생기지 않게, 허용목록 밖 오류 방지).
 * - 세션 비밀·그룹웨어 주소가 없거나 틀리면 그룹웨어로 안 보내고 /login?err=config.
 * - 로그 = '[auth]' + code 만(state·주소 안 찍음).
 */
export const dynamic = 'force-dynamic';

function withAuthHeaders(res: NextResponse): NextResponse {
  for (const [k, v] of Object.entries(AUTH_RESPONSE_HEADERS)) res.headers.set(k, v);
  return res;
}

/** 우리 화면으로(상대 주소 — 브라우저가 지금 주소 기준으로 풂) */
function toOurPage(pathAndSearch: string): NextResponse {
  return withAuthHeaders(new NextResponse(null, { status: 303, headers: { Location: pathAndSearch } }));
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const next = safeNext(req.nextUrl.searchParams.get('next'));

  // G19 — 운영 주소가 아니면 운영 주소의 /login 으로
  const here = requestOriginOf(req.headers);
  const site = siteOrigin(here ?? req.nextUrl.origin);
  if (here !== null && here !== site) {
    const to = new URL('/login', site);
    if (next !== DEFAULT_NEXT) to.searchParams.set('next', next);
    console.info('[auth] login_start code=other_origin');
    return withAuthHeaders(NextResponse.redirect(to, 303));
  }

  if (!readSessionSecret()) {
    console.warn('[auth] login_start code=config why=no_secret');
    return toOurPage('/login?err=config');
  }
  const state = randomToken(32);
  const authorize = authorizeUrl(`${site}/auth/callback`, state);
  if (!authorize) {
    console.warn('[auth] login_start code=config why=no_groupware_url');
    return toOurPage('/login?err=config');
  }

  const res = withAuthHeaders(NextResponse.redirect(authorize, 303));
  res.cookies.set(stateCookie(encodeStateCookie(state, next), STATE_MAX_AGE_SEC));
  return res;
}
