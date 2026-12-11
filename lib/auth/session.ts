import 'server-only';
import { cookies, headers } from 'next/headers';
import { AUTH_MODE, entryPolicy, readSessionSecret, sessionNotBeforeMs } from './config';
import { LOGIN_REQUIRED_CODE, LOGIN_REQUIRED_TEXT, SESSION_COOKIE, canEnter, isLocalDevHost } from './rules';
import { verifySession } from './token';

/**
 * 서버 안 2차 확인(설계 G20 · §10 약속) — 쿠키를 **서버가 다시** 검사함(문지기를 믿지 않음, 문지기가 붙인 머리도 안 읽음).
 * - requireUser(): 서버 액션 첫 줄 `await requireUser();` — 'on' 에서 로그인 없으면 throw(LoginRequiredError). 'off'·'test' 에선 사람 또는 null.
 * - requireApiUser(): API 라우트 첫 줄 — 'on' 에서 없으면 { ok:false, response: 401 JSON }(G8 과 같은 모양).
 * - 로컬 개발(NODE_ENV==='development' + Host localhost·127.0.0.1)은 문지기처럼 통과(null) — G5.
 * - **after() 안·공개 화면(예: /album 의 getAlbum)에서 부르는 함수엔 넣지 말 것**(쿠키가 없거나 못 읽음 — R15).
 */

export type SessionUser = {
  sid: string;
  sub: string;
  username: string;
  name: string;
  department: string;
  position: string;
  role: 'ADMIN' | 'MANAGER' | 'STAFF';
  /** 끝나는 시각(ms) */
  exp: number;
};

/** 'on' 에서 로그인 없이 서버 액션을 부르면 던짐. 글 = "로그인이 끊겼어요 — 화면을 새로 고쳐 다시 로그인해 주세요" */
export class LoginRequiredError extends Error {
  readonly code = LOGIN_REQUIRED_CODE;
  constructor() {
    super(LOGIN_REQUIRED_TEXT);
    this.name = 'LoginRequiredError';
  }
}

/** 쿠키 다시 검사(서명·기간·SESSION_NOT_BEFORE·들어올 수 있는 사람). 없거나 틀리면 null */
export async function getSessionUser(): Promise<SessionUser | null> {
  const secret = readSessionSecret();
  if (!secret) return null;
  // cookies() 는 try 로 감싸지 않음 — Next 가 동적 화면 판정에 쓰는 오류를 삼키면 안 됨
  const raw = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  const v = await verifySession(raw, secret, { now: Date.now(), notBefore: sessionNotBeforeMs() });
  if (!v.ok) return null;
  const p = v.payload;
  if (!canEnter(p, entryPolicy())) return null;
  return {
    sid: p.sid,
    sub: p.sub,
    username: p.username,
    name: p.name,
    department: p.department,
    position: p.position,
    role: p.role,
    exp: p.exp,
  };
}

async function isDevLocalRequest(): Promise<boolean> {
  if (process.env.NODE_ENV !== 'development') return false;
  return isLocalDevHost((await headers()).get('host'));
}

/** 서버 액션용 — 'on': 없으면 throw / 'off'·'test': 있으면 사람, 없으면 null */
export async function requireUser(): Promise<SessionUser | null> {
  const user = await getSessionUser();
  if (user) return user;
  if (AUTH_MODE !== 'on') return null;
  if (await isDevLocalRequest()) return null;
  throw new LoginRequiredError();
}

/** API 401 JSON(G8) — 지금 API 들의 { ok, error } 모양 + code */
export function loginRequiredResponse(): Response {
  return Response.json(
    { ok: false, code: LOGIN_REQUIRED_CODE, error: LOGIN_REQUIRED_TEXT },
    { status: 401, headers: { 'Cache-Control': 'no-store' } },
  );
}

/** API 라우트용 — 'on' 에서 없으면 { ok:false, response: 401 JSON }. 'off'·'test' 는 늘 ok(user 는 사람 또는 null) */
export async function requireApiUser(): Promise<{ ok: true; user: SessionUser | null } | { ok: false; response: Response }> {
  const user = await getSessionUser();
  if (user) return { ok: true, user };
  if (AUTH_MODE !== 'on' || (await isDevLocalRequest())) return { ok: true, user: null };
  return { ok: false, response: loginRequiredResponse() };
}
