import { after, NextResponse, type NextRequest } from 'next/server';
import { SESSION_DAYS, entryPolicy, readSessionSecret } from '@/lib/auth/config';
import { fetchUserinfo } from '@/lib/auth/groupware';
import {
  AUTH_RESPONSE_HEADERS,
  STATE_COOKIE,
  canEnter,
  gwCookieClears,
  safeNext,
  sessionCookie,
  stateCookie,
  whoCookie,
  whoCookieValue,
} from '@/lib/auth/rules';
import { clientIpOf, recordLogin } from '@/lib/auth/sessionStore';
import { decodeStateCookie, sameText, sessionExpiry, signSession } from '@/lib/auth/token';

/**
 * GET /auth/callback?token=<JWT>&state=… — 그룹웨어가 돌려보내는 곳(설계 G1 ②~④ · 그룹웨어 허용목록에 등록할 주소 = 운영 주소 + 이 경로).
 * 순서: state 쿠키 대조(다르면 그룹웨어 안 부름) → 서버가 userinfo 한 번(Bearer) → mustChangePassword·들어올 수 있는 사람 →
 * 우리 서명 쿠키(__Host-it_session) + it_who → 기록 표는 응답 뒤(after — 표가 없거나 DB 가 실패해도 로그인은 됨) → 303 돌아갈 주소.
 * - token 은 userinfo 한 번에만 씀 — 저장·기록·로그·화면 어디에도 안 남김. state 쿠키는 성공·실패 모두 바로 지움.
 * - 실패는 전부 303 /login?err=<code>(§6-2 글). 로그 = '[auth]' + code·role·ms 만(token·state·이름·부서·IP 없음).
 */
export const dynamic = 'force-dynamic';

/** JWT 꼴(base64url 조각과 점) — 머리에 실을 수 있는 글자만, 4KB 까지 */
const TOKEN_RE = /^[A-Za-z0-9._~+/=-]{10,4096}$/;

function respond(location: string): NextResponse {
  const res = new NextResponse(null, { status: 303, headers: { Location: location } });
  for (const [k, v] of Object.entries(AUTH_RESPONSE_HEADERS)) res.headers.set(k, v);
  return res;
}

function fail(code: string, t0: number): NextResponse {
  console.warn(`[auth] callback code=${code} ms=${Date.now() - t0}`);
  const res = respond(`/login?err=${encodeURIComponent(code)}`);
  res.cookies.set(stateCookie('', 0));
  return res;
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const t0 = Date.now();
  // HEAD 등(Next 가 GET 으로 대신 부를 수 있음)은 토큰을 쓰지 않음
  if (req.method !== 'GET') return respond('/login');

  const sp = req.nextUrl.searchParams;
  const stateParam = sp.get('state') ?? '';
  const saved = decodeStateCookie(req.cookies.get(STATE_COOKIE)?.value);
  if (!saved || !stateParam || !sameText(saved.state, stateParam)) return fail('state', t0);

  const secret = readSessionSecret();
  if (!secret) return fail('config', t0);

  const token = sp.get('token') ?? '';
  if (!TOKEN_RE.test(token)) return fail('gw_shape', t0);

  const info = await fetchUserinfo(token);
  if (!info.ok) return fail(info.code, t0);
  const u = info.user;
  if (u.mustChangePassword) return fail('must_change', t0);
  if (u.roleUnknown) console.warn('[auth] callback code=role_unknown');
  if (!canEnter(u, entryPolicy())) return fail('not_allowed', t0);

  const now = Date.now();
  const exp = sessionExpiry(now, SESSION_DAYS);
  const sid = crypto.randomUUID();
  const value = await signSession(
    { sid, sub: u.sub, username: u.username, name: u.name, department: u.department, position: u.position, role: u.role, iat: now, exp },
    secret,
  );
  if (!value) return fail('gw_shape', t0); // 1KB 넘음(칸이 너무 김)

  const maxAge = Math.max(1, Math.floor((exp - now) / 1000));
  const res = respond(safeNext(saved.next));
  res.cookies.set(stateCookie('', 0));
  res.cookies.set(sessionCookie(value, maxAge));
  res.cookies.set(whoCookie(whoCookieValue({ name: u.name || u.username || '직원', department: u.department, exp }), maxAge));
  // 새 사람 — 앞사람의 업무일지(그룹웨어 /gw) 로그인이 남지 않게 지움(WL7, 다음에 업무일지를 열면 이 사람 확인증으로 새로). 값은 안 읽음
  for (const c of gwCookieClears()) res.cookies.set(c);

  // 기록 표(①: 기록용) — 응답 뒤. 실패는 sessionStore 가 code 로 로그(로그인과 무관)
  const userAgent = req.headers.get('user-agent');
  const ip = clientIpOf(req.headers);
  after(async () => {
    await recordLogin({
      sid,
      sub: u.sub,
      username: u.username,
      name: u.name,
      empNo: u.empNo,
      department: u.department,
      position: u.position,
      role: u.role,
      expiresAt: exp,
      userAgent,
      ip,
      secret,
    });
  });

  console.info(`[auth] callback code=ok role=${u.role} ms=${Date.now() - t0}`);
  return res;
}
