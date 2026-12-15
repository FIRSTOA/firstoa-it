import 'server-only';
import { b64urlEncode } from '@/lib/auth/token';
import { EMBED_TOKEN_TTL_SEC } from './config';
import { embedTokenBody } from './rules';

/**
 * 업무일지 확인증 만들기 — 환경값 GW_EMBED_SECRET 을 읽는 **유일한 파일**(설계 docs/tasks/2026-12-15-it-worklog-embed.md WL4 ⑥⑦).
 * 부르는 곳 = app/api/gw-handoff/route.ts 하나.
 *
 * 모양은 그룹웨어 lib/worklog/embed-token.ts verifyEmbedToken · works routes/gw-handoff.ts 와 글자까지 맞춤(2026-12-15 GitHub 에서 읽어 확인):
 *   확인증 = <앞부분> + '.' + base64url(HMAC-SHA256(열쇠, <앞부분> 글자 그대로 UTF-8)) — 패딩 없음
 *   앞부분 = base64url(JSON {e: 사번, n: nonce, exp: 만료 유닉스 **초** 정수}) — lib/worklog/rules.ts embedTokenBody
 *   - 열쇠 = 비밀 **원문 UTF-8 그대로**(우리 lib/auth/token.ts 의 HKDF 열쇠 아님 — 그걸 쓰면 그룹웨어가 못 읽음).
 *   - 그룹웨어는 exp 가 지났거나 **5분 넘게 남으면** 거절 → 지금+120초.
 *   - n = 16바이트 hex(32자) — 같은 값을 gw_nonce 쿠키로도 심음(그룹웨어 consume 이 둘이 글자째 같을 때만 받고 지움).
 *   - **v(직원 화면으로 보기)는 절대 안 넣음** — 늘 로그인한 본인 사번만.
 * 비밀 값·확인증·nonce 는 로그·화면·응답 본문 어디에도 안 남김.
 */

const SECRET_MIN_LENGTH = 32;

/**
 * 열쇠 — **원문 그대로**(그룹웨어·works 가 공백을 떼지 않고 원문으로 서명을 확인함 — 우리가 떼면 같은 값을 넣어도 서명이 어긋남).
 * 32자 이상이고 앞뒤 공백이 없을 때만(아니면 null = 기능 꺼짐 → 503). 공백이 섞였으면 로그 code=secret_space(값은 안 찍음) —
 * 열쇠는 공백 없는 무작위 글자로 만들 것.
 * `process.env.<이름>` 을 글자 그대로 적음(이름 상수 = config.ts GW_EMBED_SECRET_ENV).
 */
function readEmbedSecret(): string | null {
  const raw = process.env.GW_EMBED_SECRET ?? '';
  if (raw.length < SECRET_MIN_LENGTH) return null;
  if (raw !== raw.trim()) {
    console.warn('[worklog] handoff code=secret_space');
    return null;
  }
  return raw;
}

/** 확인증을 만들 수 있는지(열쇠 있음) — 스위치는 부르는 쪽이 따로 봄 */
export function isEmbedSecretConfigured(): boolean {
  return readEmbedSecret() !== null;
}

function randomHex(bytes: number): string {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  let hex = '';
  for (const x of b) hex += x.toString(16).padStart(2, '0');
  return hex;
}

export type EmbedTicket = {
  /** /gw/sso/consume?token= 에 넣을 확인증 */
  token: string;
  /** gw_nonce 쿠키 값(확인증 안 n 과 같음) */
  nonce: string;
};

/**
 * 사번으로 확인증 하나 — 열쇠 없음·사번 빈칸이면 null. nowMs 는 시험용(기본 지금).
 * 만들 때마다 새 nonce(한 번짜리).
 */
export async function issueEmbedToken(empNo: string, nowMs: number = Date.now()): Promise<EmbedTicket | null> {
  const secret = readEmbedSecret();
  if (!secret) return null;
  const nonce = randomHex(16);
  const exp = Math.floor(nowMs / 1000) + EMBED_TOKEN_TTL_SEC;
  const body = embedTokenBody(empNo, nonce, exp);
  if (!body) return null;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(body)));
  return { token: `${body}.${b64urlEncode(sig)}`, nonce };
}
