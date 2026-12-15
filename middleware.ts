import { NextResponse, type NextRequest } from 'next/server';
import { AUTH_MODE, entryPolicy, readSessionSecret, sessionNotBeforeMs } from '@/lib/auth/config';
import {
  AUTH_RESPONSE_HEADERS,
  LOGIN_REQUIRED_CODE,
  LOGIN_REQUIRED_TEXT,
  GW_COOKIES,
  SESSION_COOKIE,
  WHO_COOKIE,
  canEnter,
  frameNoticeHtml,
  gateDecision,
  gwCookieClears,
  isEmbedPath,
  isLocalDevHost,
  loginRedirectTarget,
  pageBlockStatus,
  safeNext,
  sessionCookie,
  whoCookie,
  type GateInput,
} from '@/lib/auth/rules';
import { verifySession } from '@/lib/auth/token';

/**
 * 문지기(설계 G3~G8·G26 — docs/tasks/2026-12-11-groupware-login.md). **edge** — node:crypto·supabase·server-only 를 import 하지 말 것(Web Crypto 만).
 * - 판단은 lib/auth/rules.ts gateDecision 한 곳 — 여기는 그 결과대로만 응답.
 * - 'off' = 바로 통과 / 'test' = 아무것도 안 막고 응답 머리 `x-it-auth: pass|public|would-block` 만 / 'on' = 막음.
 * - 막을 때(G8, 전부 no-store, 남은 it_who·세션 쿠키 + 그룹웨어 업무일지 쿠키 지움 — WL7): 화면·RSC = 307 `/login?next=…`(GET·HEAD 밖은 303) /
 *   업무일지 /gw 화면 = 401 짧은 HTML + 맨 위 창 로그인 링크(iframe 안이라 — WL6) /
 *   API(/api/* · /gw/api/*) = 401 JSON {ok:false, code:'login_required', error} / 서버 액션(Next-Action 머리) = 401 **`text/plain` 글자 그대로**
 *   (Next 클라이언트가 content-type 이 정확히 'text/plain' 일 때만 그 글로 오류를 냄 — charset 을 붙이지 말 것).
 * - 문지기는 DB 를 안 읽음(서명 쿠키만, G9). 로그를 안 남김(요청마다 도는 곳).
 */

/** /login·/auth/* 응답 보안 머리(G23) */
function authPageHeaders(res: NextResponse): NextResponse {
  for (const [k, v] of Object.entries(AUTH_RESPONSE_HEADERS)) res.headers.set(k, v);
  return res;
}

/** 우리 경로('/…' — safeNext·loginRedirectTarget 결과만)를 요청과 같은 출처의 주소로 */
function sameOriginUrl(req: NextRequest, pathAndSearch: string): URL {
  return new URL(pathAndSearch, req.nextUrl.origin);
}

function isAuthPagePath(path: string): boolean {
  return path === '/login' || path.startsWith('/auth/');
}

/** 남은 쿠키 지우기 — 세션(__Host- 는 Secure·Path=/ 를 같이 줘야 지워짐)·it_who */
function clearLoginCookies(res: NextResponse, req: NextRequest): void {
  if (req.cookies.has(SESSION_COOKIE)) res.cookies.set(sessionCookie('', 0));
  if (req.cookies.has(WHO_COOKIE)) res.cookies.set(whoCookie('', 0));
}

/** 요청에 실려 온 그룹웨어(업무일지) 쿠키도 지움(WL7 — 우리 로그인이 끝났으면 업무일지 로그인도). 값은 안 읽음(있는지만) */
function clearGroupwareCookies(res: NextResponse, req: NextRequest): void {
  const clears = gwCookieClears();
  GW_COOKIES.forEach((c, i) => {
    if (req.cookies.has(c.name)) res.cookies.set(clears[i]);
  });
}

/** /gw(업무일지 iframe 안) 화면을 막을 때 — /login 은 X-Frame-Options DENY 라 iframe 안이 빈 칸이 되므로 307 대신 짧은 안내 + 맨 위 창 로그인 링크(WL6) */
const EMBED_BLOCK_TEXT = '로그인이 끝났어요.';
const EMBED_BLOCK_LINK = '다시 로그인';

export async function middleware(req: NextRequest): Promise<NextResponse> {
  if (AUTH_MODE === 'off') return NextResponse.next();

  const path = req.nextUrl.pathname;
  const method = req.method;
  const secret = readSessionSecret();

  let session: GateInput['session'] = 'none';
  const raw = req.cookies.get(SESSION_COOKIE)?.value;
  if (raw && secret) {
    const v = await verifySession(raw, secret, { now: Date.now(), notBefore: sessionNotBeforeMs() });
    if (v.ok) session = canEnter(v.payload, entryPolicy()) ? 'valid' : 'none';
    else if (v.reason === 'expired' || v.reason === 'too_old') session = 'ended';
  }

  const decision = gateDecision({
    mode: AUTH_MODE,
    method,
    path,
    hasNextAction: req.headers.has('next-action'),
    devLocal: process.env.NODE_ENV === 'development' && isLocalDevHost(req.headers.get('host')),
    session,
    configured: secret !== null,
  });

  if (decision.act === 'next') {
    const res = NextResponse.next();
    if (decision.tag !== 'off') res.headers.set('x-it-auth', decision.tag);
    return isAuthPagePath(path) ? authPageHeaders(res) : res;
  }

  if (decision.act === 'leave-login') {
    // G26 — 로그인돼 있는데 /login 에 옴 → 검사 통과한 next 또는 /home(같은 출처)
    const dest = safeNext(req.nextUrl.searchParams.get('next'));
    return authPageHeaders(NextResponse.redirect(sameOriginUrl(req, dest), 307));
  }

  // 'on' 에서 막음
  let res: NextResponse;
  if (decision.kind === 'action') {
    res = new NextResponse(LOGIN_REQUIRED_TEXT, { status: 401, headers: { 'Content-Type': 'text/plain' } });
  } else if (decision.kind === 'api') {
    // /api/* 와 그룹웨어 /gw/api/*(requestKind 가 api 로 봄)
    res = NextResponse.json({ ok: false, code: LOGIN_REQUIRED_CODE, error: LOGIN_REQUIRED_TEXT }, { status: 401 });
  } else if (isEmbedPath(path)) {
    res = new NextResponse(frameNoticeHtml(EMBED_BLOCK_TEXT, EMBED_BLOCK_LINK), {
      status: 401,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  } else {
    const target = loginRedirectTarget(path + req.nextUrl.search, decision.why);
    res = NextResponse.redirect(sameOriginUrl(req, target), pageBlockStatus(method));
  }
  res.headers.set('Cache-Control', 'no-store');
  res.headers.set('x-it-auth', 'block');
  clearLoginCookies(res, req);
  clearGroupwareCookies(res, req);
  return res;
}

/**
 * 정적 파일은 문지기가 아예 안 돎(G6·§4 첫 줄). public/ 최상위 = confirm/ · icons/ · vendor/ (2026-12-11 확인) + app/manifest.ts 의 /manifest.webmanifest.
 * **`confirm/` 는 슬래시까지**(슬래시 없이 쓰면 /confirm-form — 고객 연락처 — 이 통째로 열림). public 에 새 폴더를 만들면 '이름/' 로 여기에.
 * `gw/_next/static/` = 업무일지(IT용 그룹웨어 /gw 배포를 우리 주소로 넘겨 붙임)의 공개 정적 파일(설계 2026-12-15-it-worklog-embed §7) — 그 밖 /gw 는 문지기가 돎.
 */
export const config = {
  matcher: ['/((?!_next/static/|_next/image$|gw/_next/static/|icons/|vendor/|confirm/|favicon\\.ico$|manifest\\.webmanifest$).*)'],
};
