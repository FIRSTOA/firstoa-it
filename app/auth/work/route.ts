import { after, NextResponse, type NextRequest } from 'next/server';
import { SESSION_DAYS, entryPolicy, readSessionSecret } from '@/lib/auth/config';
import {
  AUTH_RESPONSE_HEADERS,
  canEnter,
  gwCookieClears,
  safeNext,
  sessionCookie,
  whoCookie,
  whoCookieValue,
} from '@/lib/auth/rules';
import { clientIpOf, recordLogin } from '@/lib/auth/sessionStore';
import { sessionExpiry, signSession } from '@/lib/auth/token';
import { verifyWorkLogin } from '@/lib/auth/work';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';

/**
 * POST /auth/work — 로그인 화면(/login)의 [로그인] 단추가 부르는 곳. **WORK(ERP) 로그인 방식**(사용자 결정 2026-12-21 "다른웹앱과 똑같이 바꿔").
 * 본문 JSON { empNo, name, password, next } → 같은 사이트 요청 확인 → 이 서버의 틀림 제한 → WORK 로그인 주소에 한 번 묻기(lib/auth/work.ts) →
 * 맞으면 우리 서명 쿠키(__Host-it_session, 7일) + it_who + 기록 표(응답 뒤) → { ok:true, next } / 아니면 { ok:false, code }.
 *  - 비밀번호·사번·이름은 **저장·기록·로그 금지**(로그 = '[auth]' code·ms 만). 응답에도 안 실음.
 *  - 문지기(lib/auth/rules.ts isPublicRequest)가 이 주소의 POST 만 로그인 없이 통과시킴.
 */
export const dynamic = 'force-dynamic';

const BODY_MAX = 4096;
const EMPNO_MAX = 40;
const NAME_MAX = 40;
const PASSWORD_MAX = 200;

/** 이 서버 인스턴스의 틀림 제한 — 같은 접속지·같은 사번으로 10분에 5번 틀리면 10분 쉼(전략영업 앱과 같은 숫자). WORK 도 따로 잠금 */
const FAIL_WINDOW_MS = 10 * 60_000;
const FAIL_MAX = 5;
const fails = new Map<string, number[]>();

function recentFails(key: string, now: number): number[] {
  return (fails.get(key) ?? []).filter((t) => now - t < FAIL_WINDOW_MS);
}

function json(body: Record<string, unknown>, status: number): NextResponse {
  const res = NextResponse.json(body, { status });
  for (const [k, v] of Object.entries(AUTH_RESPONSE_HEADERS)) res.headers.set(k, v);
  return res;
}

function fail(code: string, status: number, t0: number): NextResponse {
  console.info(`[auth] work code=${code} ms=${Date.now() - t0}`);
  return json({ ok: false, code }, status);
}

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s.length > 0 && s.length <= max && !/[\u0000-\u001f\u007f]/.test(s) ? s : null;
};

export async function POST(req: NextRequest): Promise<NextResponse> {
  const t0 = Date.now();
  if (!isSameSiteRequest(req.headers)) return fail('origin', 403, t0);

  const secret = readSessionSecret();
  if (!secret) return fail('config', 503, t0);

  let raw: string;
  try {
    raw = await req.text();
  } catch {
    return fail('input', 400, t0);
  }
  if (raw.length > BODY_MAX) return fail('input', 400, t0);
  let body: Record<string, unknown>;
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return fail('input', 400, t0);
    body = v as Record<string, unknown>;
  } catch {
    return fail('input', 400, t0);
  }
  const empNo = text(body.empNo, EMPNO_MAX);
  const name = text(body.name, NAME_MAX);
  // 비밀번호는 앞뒤 빈칸도 그대로(비밀번호의 일부일 수 있음) — 길이만 봄
  const password = typeof body.password === 'string' && body.password.length > 0 && body.password.length <= PASSWORD_MAX ? body.password : null;
  if (!empNo || !name || !password) return fail('input', 400, t0);
  const next = safeNext(body.next);

  const now = Date.now();
  const failKey = `${clientIpOf(req.headers) ?? 'none'}|${empNo.toLowerCase()}`;
  if (recentFails(failKey, now).length >= FAIL_MAX) return fail('too_many', 429, t0);
  if (fails.size > 5000) fails.clear(); // 메모리 보호

  const r = await verifyWorkLogin({ empNo, name, password });
  if (!r.ok) {
    if (r.code === 'bad') fails.set(failKey, [...recentFails(failKey, Date.now()), Date.now()]);
    const status = r.code === 'bad' ? 401 : r.code === 'locked' ? 429 : r.code === 'work_down' || r.code === 'work_shape' ? 502 : 403;
    return fail(r.code, status, t0);
  }
  fails.delete(failKey);
  const u = r.user;
  if (!canEnter(u, entryPolicy())) return fail('not_allowed', 403, t0);

  const iat = Date.now();
  const exp = sessionExpiry(iat, SESSION_DAYS);
  const sid = crypto.randomUUID();
  const value = await signSession(
    { sid, sub: u.sub, username: u.username, name: u.name, department: u.department, position: u.position, role: u.role, iat, exp },
    secret,
  );
  if (!value) return fail('work_shape', 502, t0); // 1KB 넘음(칸이 너무 김)

  const maxAge = Math.max(1, Math.floor((exp - iat) / 1000));
  const res = json({ ok: true, next }, 200);
  res.cookies.set(sessionCookie(value, maxAge));
  res.cookies.set(whoCookie(whoCookieValue({ name: u.name || u.username || '직원', department: u.department, exp }), maxAge));
  // 새 사람 — 앞사람의 업무일지(/gw) 로그인이 남지 않게 지움(값은 안 읽음)
  for (const c of gwCookieClears()) res.cookies.set(c);

  // 기록 표 — 응답 뒤. 실패해도 로그인은 됨(sessionStore 가 code 로 로그)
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

  console.info(`[auth] work code=ok role=${u.role} ms=${Date.now() - t0}`);
  return res;
}
