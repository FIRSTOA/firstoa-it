import 'server-only';
import { WORKS_APP_ORIGIN } from '@/lib/works/appUrl';
import { normalizeRole } from './rules';

/**
 * WORK(ERP) 로그인으로 사람 확인 — 다른 웹앱(복합기 백오피스·전략영업·택배)과 **같은 방식**(사용자 결정 2026-12-21 "다른웹앱과 똑같이 바꿔").
 * 우리 서버가 WORK 로그인 주소(`/api/auth/login`)에 사번·이름·비밀번호를 **한 번** 물어보고, 맞다고 하면 우리 쿠키를 발급(app/auth/work/route.ts).
 *
 *  - 비밀번호는 이 한 번 묻기에만 씀 — **저장·기록·로그 금지**(사번·이름도 로그에 안 남김, code·ms 만 '[auth]').
 *  - WORK 가 막는 규칙을 그대로 따름: 「ERP 접속」 권한 없음(403) · 임시 비밀번호(403 mustChangePassword) · 여러 번 틀림(429, WORK 가 15분 잠금).
 *  - WORK 가 돌려주는 세션 쿠키(Set-Cookie)는 버림(우리 쿠키만 씀). WORK 오류 글(message)도 버리고 code 만.
 *  - 시간 제한 8초 · 자동 재시도 0 · 다른 주소로 돌려보내면 실패(redirect:'error') · 응답 16KB 까지.
 *  - WORK 주소 = lib/works/appUrl.ts WORKS_APP_ORIGIN 한 곳(새 환경값 없음).
 */

const WORK_LOGIN_TIMEOUT_MS = 8_000;
const WORK_LOGIN_MAX_BYTES = 16 * 1024;

export type WorkLoginInput = { empNo: string; name: string; password: string };

export type WorkUser = {
  sub: string;
  username: string;
  empNo: string;
  name: string;
  department: string;
  position: string;
  role: 'ADMIN' | 'MANAGER' | 'STAFF';
};

export type WorkLoginResult =
  | { ok: true; user: WorkUser }
  /**
   * bad = 사번·이름·비밀번호가 안 맞음(WORK 401) · no_erp = 「ERP 접속」 권한 없음(403) · must_change = 임시 비밀번호(403) ·
   * locked = WORK 가 잠금(429) · work_down = 응답 없음·시간 초과·5xx·그 밖 · work_shape = 200 인데 모양이 다름
   */
  | { ok: false; code: 'bad' | 'no_erp' | 'must_change' | 'locked' | 'work_down' | 'work_shape' };

const str = (v: unknown, max = 50): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const text = await res.text();
    if (text.length > WORK_LOGIN_MAX_BYTES) return null;
    const v: unknown = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function verifyWorkLogin(input: WorkLoginInput): Promise<WorkLoginResult> {
  const t0 = Date.now();
  let res: Response;
  try {
    res = await fetch(`${WORKS_APP_ORIGIN}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ username: input.empNo, password: input.password, name: input.name }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(WORK_LOGIN_TIMEOUT_MS),
    });
  } catch {
    console.warn(`[auth] work_login code=work_down why=fetch ms=${Date.now() - t0}`);
    return { ok: false, code: 'work_down' };
  }

  const body = await readJson(res);
  if (!res.ok) {
    const code =
      res.status === 401 || res.status === 400
        ? 'bad'
        : res.status === 403
          ? body?.mustChangePassword === true
            ? 'must_change'
            : 'no_erp'
          : res.status === 429
            ? 'locked'
            : 'work_down';
    console.info(`[auth] work_login code=${code} status=${res.status} ms=${Date.now() - t0}`);
    return { ok: false, code };
  }

  if (!body) {
    console.warn(`[auth] work_login code=work_shape ms=${Date.now() - t0}`);
    return { ok: false, code: 'work_shape' };
  }
  const id = body.id;
  const username = str(body.username, 60) || input.empNo;
  const name = str(body.name) || input.name;
  // 사번: 그룹웨어가 알려 준 진짜 사번(sabun) → WORK 계정 사번(empNo) → 사람이 친 값
  const empNo = str(body.sabun, 30) || str(body.empNo, 30) || input.empNo;
  if (!name) {
    console.warn(`[auth] work_login code=work_shape why=no_name ms=${Date.now() - t0}`);
    return { ok: false, code: 'work_shape' };
  }
  const sub = typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? `work:${id}` : `work:${username}`;
  // WORK 관리자(isAdmin)만 ADMIN — 그 밖은 STAFF(가장 좁게). MANAGER 는 WORK 에 없음
  const role = normalizeRole(body.isAdmin === true ? 'ADMIN' : 'STAFF').role;
  console.info(`[auth] work_login code=ok role=${role} ms=${Date.now() - t0}`);
  return {
    ok: true,
    user: { sub, username, empNo, name, department: str(body.department), position: str(body.position), role },
  };
}
