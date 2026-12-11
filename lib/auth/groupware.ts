import 'server-only';
import { USERINFO_MAX_BYTES, USERINFO_TIMEOUT_MS, readSessionSecret } from './config';
import { normalizeRole } from './rules';

/**
 * 그룹웨어 SSO 를 부르는 **유일한 파일**(설계 G1·G17·G19). 환경값 GROUPWARE_SSO_URL 을 읽는 곳도 여기뿐.
 * - 주소 검사: https · 사용자/비밀번호/포트/?/# 없음 · 경로 '' 또는 '/' — 아니면 그룹웨어로 안 보냄(err=config). **주소를 코드·로그에 쓰지 말 것.**
 * - userinfo: `Authorization: Bearer <token>` · redirect 'error' · cache 'no-store' · 8초 · **재시도 0**(토큰이 한 번짜리일 수 있음) · 16KB · JSON 만.
 * - token 은 이 한 번에만 씀 — 저장·기록·로그·화면 어디에도 안 남김. 로그 = '[auth]' + code·HTTP·ms 만.
 */

const AUTHORIZE_PATH = '/sso/authorize';
const USERINFO_PATH = '/sso/userinfo';

/** 그룹웨어 주소 검사 — 통과하면 'https://<호스트>'(출처만), 아니면 null */
function checkGroupwareUrl(raw: string | undefined): string | null {
  const s = (raw ?? '').trim();
  if (!s) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  if (u.username !== '' || u.password !== '' || u.port !== '' || u.search !== '' || u.hash !== '') return null;
  if (u.pathname !== '' && u.pathname !== '/') return null;
  if (!u.hostname || u.hostname.startsWith('.')) return null;
  return `https://${u.hostname.toLowerCase()}`;
}

function groupwareBase(): string | null {
  return checkGroupwareUrl(process.env.GROUPWARE_SSO_URL);
}

/** 로그인을 끝까지 할 수 있는지 — 그룹웨어 주소(검사 통과) **와** 세션 비밀(32자 이상)이 둘 다 있을 때만 true */
export function isGroupwareConfigured(): boolean {
  return groupwareBase() !== null && readSessionSecret() !== null;
}

/** 검사 통과한 그룹웨어 주소의 출처('https://<호스트>/') — 로그인 화면 must_change 의 [그룹웨어 열기 ↗] 링크용. 없으면 null */
export function groupwareHomeUrl(): string | null {
  const base = groupwareBase();
  return base ? `${base}/` : null;
}

// ───────── 우리 주소(G19) ─────────

function originOf(raw: string | undefined): string | null {
  const s = (raw ?? '').trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username !== '' || u.password !== '') return null;
    return u.origin;
  } catch {
    return null;
  }
}

/**
 * 지금 요청의 출처 — Host(x-forwarded-host 먼저) + x-forwarded-proto(없으면 localhost·127.0.0.1 은 http, 그 밖 https).
 * (앨범 링크의 siteOrigin 들과 같은 순서 — Vercel 은 TLS 를 앞에서 끝내 요청 URL 만으론 https 를 모를 수 있음)
 */
export function requestOriginOf(h: { get(name: string): string | null }): string | null {
  const host = (h.get('x-forwarded-host') || h.get('host') || '').split(',')[0].trim();
  if (!host) return null;
  const fwdProto = (h.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  const local = /^(localhost|127\.0\.0\.1)(:\d{1,5})?$/i.test(host);
  const proto = fwdProto === 'https' || fwdProto === 'http' ? fwdProto : local ? 'http' : 'https';
  return originOf(`${proto}://${host}`);
}

/**
 * redirect_uri 앞부분(G19) = NEXT_PUBLIC_SITE_URL → Vercel 운영 주소(VERCEL_PROJECT_PRODUCTION_URL) → 요청 주소.
 * 요청 주소가 이것과 다르면(미리보기·다른 별칭) /auth/login 이 이 주소의 /login 으로 돌림.
 */
export function siteOrigin(requestOrigin: string): string {
  const prod = (process.env.VERCEL_PROJECT_PRODUCTION_URL ?? '').trim();
  return originOf(process.env.NEXT_PUBLIC_SITE_URL) ?? (prod ? originOf(`https://${prod}`) : null) ?? requestOrigin;
}

/** 그룹웨어 로그인 화면 주소 — 설정이 없으면 null */
export function authorizeUrl(redirectUri: string, state: string): string | null {
  const base = groupwareBase();
  if (!base) return null;
  const u = new URL(AUTHORIZE_PATH, base);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('state', state);
  return u.toString();
}

// ───────── userinfo ─────────

export type GroupwareUser = {
  sub: string;
  username: string;
  name: string;
  /** 사번 — 기록 표에만(쿠키·화면에 안 넣음) */
  empNo: string;
  department: string;
  position: string;
  role: 'ADMIN' | 'MANAGER' | 'STAFF';
  /** 그룹웨어 role 이 세 값 밖이라 STAFF 로 봄(로그 code role_unknown) */
  roleUnknown: boolean;
  mustChangePassword: boolean;
};

export type UserinfoResult =
  | { ok: true; user: GroupwareUser }
  /** expired = 401(토큰 5분 지남·틀림) / gw_down = 시간 초과·끊김·5xx·429 / gw_shape = 그 밖 모양이 다름 / config = 주소 없음 */
  | { ok: false; code: 'expired' | 'gw_down' | 'gw_shape' | 'config' };

/** 보이는 글자로 — 제어문자 지우고 앞뒤 공백 뗀 뒤 max 자까지. 글자가 아니면(null·없음은 '') undefined = 모양 틀림 */
function cleanText(v: unknown, max: number): string | undefined {
  if (v === undefined || v === null) return '';
  if (typeof v === 'number' && Number.isFinite(v)) v = String(v);
  if (typeof v !== 'string') return undefined;
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
}

/** 응답 모양 검사(안내 원문: 200 {ok:true, user:{sub,username,name,empNo,department,position,email,role,mustChangePassword}}) — 틀리면 null */
function parseUserinfo(body: unknown): GroupwareUser | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (b.ok !== true) return null;
  const u = b.user;
  if (!u || typeof u !== 'object' || Array.isArray(u)) return null;
  const o = u as Record<string, unknown>;
  // sub = 사람 열쇠 — 자르면 다른 사람이 될 수 있어 길면 모양 틀림으로 봄
  const subRaw = typeof o.sub === 'number' && Number.isFinite(o.sub) ? String(o.sub) : o.sub;
  if (typeof subRaw !== 'string') return null;
  const sub = subRaw.trim();
  // eslint-disable-next-line no-control-regex
  if (!sub || sub.length > 100 || /[\u0000-\u001f\u007f]/.test(sub)) return null;
  const username = cleanText(o.username, 100);
  const name = cleanText(o.name, 50);
  const empNo = cleanText(o.empNo, 30);
  const department = cleanText(o.department, 50);
  const position = cleanText(o.position, 50);
  if (username === undefined || name === undefined || empNo === undefined || department === undefined || position === undefined) return null;
  // mustChangePassword: 없으면 false, 있는데 참·거짓이 아니면 모양 틀림
  const mcp = o.mustChangePassword;
  if (mcp !== undefined && mcp !== null && typeof mcp !== 'boolean') return null;
  const { role, unknown } = normalizeRole(o.role);
  return { sub, username, name, empNo, department, position, role, roleUnknown: unknown, mustChangePassword: mcp === true };
}

/** 응답 본문을 max 바이트까지만 읽음 — 넘으면 null */
async function readCapped(res: Response, max: number): Promise<Uint8Array | null> {
  const len = Number(res.headers.get('content-length') ?? '');
  if (Number.isFinite(len) && len > max) {
    await res.body?.cancel().catch(() => undefined); // 버리는 본문 — 실패해도 결과에 영향 없음
    return null;
  }
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined); // 버리는 본문
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

/**
 * 그룹웨어 userinfo 한 번(G1 ③·G17). 401 → expired · 5xx·429·시간 초과·끊김 → gw_down · 그 밖(400 포함·모양 다름·JSON 아님·16KB 넘음) → gw_shape.
 * 쿼리(?token=)로 다시 부르지 않음 — 헤더로만, 재시도 0.
 */
export async function fetchUserinfo(token: string): Promise<UserinfoResult> {
  const base = groupwareBase();
  if (!base) return { ok: false, code: 'config' };
  const t0 = Date.now();
  let res: Response;
  try {
    res = await fetch(new URL(USERINFO_PATH, base), {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(USERINFO_TIMEOUT_MS),
    });
  } catch (err) {
    const timeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    console.warn(`[auth] userinfo code=${timeout ? 'timeout' : 'network'} ms=${Date.now() - t0}`);
    return { ok: false, code: 'gw_down' };
  }
  const ms = Date.now() - t0;
  if (res.status === 401) {
    await res.body?.cancel().catch(() => undefined); // 버리는 본문
    console.warn(`[auth] userinfo code=expired http=401 ms=${ms}`);
    return { ok: false, code: 'expired' };
  }
  if (res.status >= 500 || res.status === 429) {
    await res.body?.cancel().catch(() => undefined); // 버리는 본문
    console.warn(`[auth] userinfo code=gw_down http=${res.status} ms=${ms}`);
    return { ok: false, code: 'gw_down' };
  }
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => undefined); // 버리는 본문
    console.warn(`[auth] userinfo code=gw_shape http=${res.status} ms=${ms}`);
    return { ok: false, code: 'gw_shape' };
  }
  const type = (res.headers.get('content-type') ?? '').toLowerCase();
  if (!type.includes('application/json')) {
    await res.body?.cancel().catch(() => undefined); // 버리는 본문
    console.warn(`[auth] userinfo code=gw_shape why=not_json ms=${ms}`);
    return { ok: false, code: 'gw_shape' };
  }
  let bytes: Uint8Array | null;
  try {
    bytes = await readCapped(res, USERINFO_MAX_BYTES);
  } catch {
    console.warn(`[auth] userinfo code=gw_down why=body_read ms=${Date.now() - t0}`);
    return { ok: false, code: 'gw_down' };
  }
  if (!bytes) {
    console.warn(`[auth] userinfo code=gw_shape why=too_big ms=${ms}`);
    return { ok: false, code: 'gw_shape' };
  }
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    console.warn(`[auth] userinfo code=gw_shape why=bad_json ms=${ms}`);
    return { ok: false, code: 'gw_shape' };
  }
  const user = parseUserinfo(json);
  if (!user) {
    console.warn(`[auth] userinfo code=gw_shape why=fields ms=${ms}`);
    return { ok: false, code: 'gw_shape' };
  }
  return { ok: true, user };
}
