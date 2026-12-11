/**
 * 로그인 쿠키 서명·검사·만료 계산 — **import 없는 순수**(Web Crypto `crypto.subtle` 만). 문지기(edge)·서버(Node 20+) 둘 다 이 파일을 씀(설계 G9·G10·G11).
 * - 쿠키 모양 `v1.<내용 base64url>.<HMAC-SHA256 base64url>`, 1KB(1024자) 넘으면 만들지도 받지도 않음.
 * - 열쇠 = 세션 비밀에서 HKDF-SHA256 으로 용도별로 뽑음('session-sign' 서명 · 'ip-hash' 기록 표 IP 해시) — 비밀 원문으로 바로 서명하지 않음.
 * - 서명 비교는 `crypto.subtle.verify`(시간 일정). 내용 = sid·sub·username·name·department·position·role·iat·exp — **이메일·사번은 넣지 않음**.
 * - 시각은 전부 ms(Date.now() 와 같은 단위).
 */

export type SessionRole = 'ADMIN' | 'MANAGER' | 'STAFF';

export type SessionPayload = {
  sid: string;
  sub: string;
  username: string;
  name: string;
  department: string;
  position: string;
  role: SessionRole;
  /** 만든 시각(ms) */
  iat: number;
  /** 끝나는 시각(ms) */
  exp: number;
};

export type VerifyResult =
  | { ok: true; payload: SessionPayload }
  /** 서명은 맞는데 기간이 끝남(expired) 또는 "모두 다시 로그인" 전에 만든 것(too_old) — 화면엔 "로그인 기간이 끝났어요" */
  | { ok: false; reason: 'expired' | 'too_old'; payload: SessionPayload }
  /** 모양이 틀림·서명이 틀림 — 없는 것과 같게 봄 */
  | { ok: false; reason: 'malformed' | 'bad_sig' };

/** 쿠키 한 개 최대 길이(G10) */
export const SESSION_COOKIE_MAX = 1024;

const VERSION = 'v1';
const HKDF_SALT = 'firstoa-it-auth:v1';
const KST_MS = 9 * 3600_000;

// ───────── 글자 ↔ 바이트 ─────────

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function utf8(s: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(s);
}

/** base64url(패딩 없음) */
export function b64urlEncode(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i] << 16;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63];
  }
  return out;
}

/** base64url(패딩 없음) → 바이트. 꼴이 틀리면 null */
export function b64urlDecode(s: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return null;
  const out = new Uint8Array(Math.floor((s.length * 3) / 4));
  let o = 0;
  let buf = 0;
  let bits = 0;
  for (let i = 0; i < s.length; i++) {
    buf = ((buf << 6) | B64.indexOf(s[i])) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (buf >> bits) & 0xff;
    }
  }
  // 남은 비트는 0 이어야 함(같은 바이트를 두 가지 글자로 못 쓰게)
  if (bits > 0 && (buf & ((1 << bits) - 1)) !== 0) return null;
  return out;
}

// ───────── 열쇠(HKDF → HMAC) ─────────

const keyCache = new Map<string, Promise<CryptoKey>>();

function hmacKey(secret: string, purpose: 'session-sign' | 'ip-hash'): Promise<CryptoKey> {
  const cacheKey = `${purpose}\u0000${secret}`;
  const hit = keyCache.get(cacheKey);
  if (hit) return hit;
  const p = (async () => {
    const base = await crypto.subtle.importKey('raw', utf8(secret), 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: utf8(HKDF_SALT), info: utf8(purpose) },
      base,
      { name: 'HMAC', hash: 'SHA-256', length: 256 },
      false,
      ['sign', 'verify'],
    );
  })();
  // 비밀이 바뀌면(재배포) 새 인스턴스라 쌓이지 않지만, 혹시 몰라 4개까지만
  if (keyCache.size >= 4) keyCache.clear();
  keyCache.set(cacheKey, p);
  p.catch(() => keyCache.delete(cacheKey));
  return p;
}

// ───────── 내용 검사 ─────────

const ROLES: readonly SessionRole[] = ['ADMIN', 'MANAGER', 'STAFF'];

function str(v: unknown, max: number): string | null {
  return typeof v === 'string' && v.length <= max ? v : null;
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

/** 서명이 맞은 내용이라도 모양을 다시 봄(옛 판·실수) — 틀리면 null */
function parsePayload(v: unknown): SessionPayload | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const sid = str(o.sid, 64);
  const sub = str(o.sub, 100);
  const username = str(o.username, 100);
  const name = str(o.name, 50);
  const department = str(o.department, 50);
  const position = str(o.position, 50);
  const role = typeof o.role === 'string' && (ROLES as readonly string[]).includes(o.role) ? (o.role as SessionRole) : null;
  const iat = num(o.iat);
  const exp = num(o.exp);
  if (!sid || !sub || username === null || name === null || department === null || position === null || !role || !iat || !exp) return null;
  if (exp <= iat) return null;
  return { sid, sub, username, name, department, position, role, iat, exp };
}

// ───────── 서명·검사 ─────────

/**
 * 세션 쿠키 값 만들기. 1024자 넘으면 null(만들지 않음 — 부르는 쪽이 로그인 실패로 처리).
 * 칸 길이는 부르는 쪽이 먼저 맞춰 넘길 것(parsePayload 와 같은 한도 — 넘으면 검사에서 떨어짐).
 */
export async function signSession(payload: SessionPayload, secret: string): Promise<string | null> {
  const clean = parsePayload(payload);
  if (!clean) return null;
  const body = b64urlEncode(utf8(JSON.stringify(clean)));
  const head = `${VERSION}.${body}`;
  const key = await hmacKey(secret, 'session-sign');
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, utf8(head)));
  const out = `${head}.${b64urlEncode(sig)}`;
  return out.length <= SESSION_COOKIE_MAX ? out : null;
}

/**
 * 세션 쿠키 값 검사(서명 → 모양 → 기간). 순서: 서명이 틀리면 내용은 아예 안 봄.
 * notBefore(ms) 보다 먼저 만든 것은 too_old. now 는 부르는 쪽이 넘김(시험하기 쉽게).
 */
export async function verifySession(
  raw: string | undefined | null,
  secret: string,
  opts: { now: number; notBefore: number },
): Promise<VerifyResult> {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > SESSION_COOKIE_MAX) return { ok: false, reason: 'malformed' };
  const parts = raw.split('.');
  if (parts.length !== 3 || parts[0] !== VERSION || parts[1] === '' || parts[2] === '') return { ok: false, reason: 'malformed' };
  const sig = b64urlDecode(parts[2]);
  const bodyBytes = b64urlDecode(parts[1]);
  if (!sig || !bodyBytes || sig.length !== 32) return { ok: false, reason: 'malformed' };
  let good = false;
  try {
    const key = await hmacKey(secret, 'session-sign');
    good = await crypto.subtle.verify('HMAC', key, sig, utf8(`${parts[0]}.${parts[1]}`));
  } catch {
    good = false;
  }
  if (!good) return { ok: false, reason: 'bad_sig' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bodyBytes));
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  const payload = parsePayload(parsed);
  if (!payload) return { ok: false, reason: 'malformed' };
  if (payload.iat < opts.notBefore) return { ok: false, reason: 'too_old', payload };
  if (payload.exp <= opts.now) return { ok: false, reason: 'expired', payload };
  return { ok: true, payload };
}

// ───────── 그 밖 ─────────

/**
 * 끝나는 시각(G11) = 지금의 **한국 날짜** + days 일의 한국 새벽 04:00(ms).
 * 예: 한국 12-11 15:00 에 7일 → 12-18 04:00(한국). 한국 12-11 02:00 에 로그인해도 12-18 04:00.
 */
export function sessionExpiry(nowMs: number, days: number): number {
  const k = new Date(nowMs + KST_MS);
  return Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() + days, 4, 0, 0, 0) - KST_MS;
}

/** 무작위 글자(base64url) — state 등. 기본 32바이트(43자) */
export function randomToken(bytes = 32): string {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return b64urlEncode(b);
}

/** 기록 표 ip_hash(G16) — 세션 비밀에서 뽑은 'ip-hash' 열쇠의 HMAC-SHA256, 16진수 64자(SQL 42 검사 ≤64 · IP 원문은 어디에도 안 남김) */
export async function ipHashOf(secret: string, ip: string): Promise<string> {
  const key = await hmacKey(secret, 'ip-hash');
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, utf8(ip)));
  let hex = '';
  for (const b of mac) hex += b.toString(16).padStart(2, '0');
  return hex;
}

/** state 쿠키 값 `<state>.<돌아갈 주소 base64url>` — 돌아갈 주소는 콜백에서 safeNext 로 **다시** 검사할 것(G18) */
export function encodeStateCookie(state: string, next: string): string {
  return `${state}.${b64urlEncode(utf8(next))}`;
}

/** state 쿠키 값 풀기 — 꼴이 틀리면 null. next 는 검사 전 원문 */
export function decodeStateCookie(raw: string | undefined | null): { state: string; next: string } | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 1024) return null;
  const parts = raw.split('.');
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]{32,64}$/.test(parts[0])) return null;
  const bytes = b64urlDecode(parts[1]);
  if (!bytes) return null;
  try {
    return { state: parts[0], next: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return null;
  }
}

/** 같은 글자인지(길이가 같으면 끝까지 다 봄) — state 대조용 */
export function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
