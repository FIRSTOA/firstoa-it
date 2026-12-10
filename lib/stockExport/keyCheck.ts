import 'server-only';

/**
 * 영업웹 창구 키 비교 — 읽기 창구(serve.ts)와 쓰기 창구(예약 — app/api/export/it-stock/reserve/route.ts)가 같이 씀
 * (설계 2026-12-09-it-stock-export S7 · 2026-12-10-it-stock-reserve RS1·C15).
 * 동작은 serve.ts 의 keyMatches 와 글자까지 같음: 앞뒤 공백 자르고 sha256 → timingSafeEqual, 환경값이 없거나 32자 미만이면 늘 false.
 * 로그·응답에 키를 남기지 않음.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

export const EXPORT_KEY_MIN_LENGTH = 32;

const sha = (v: string) => createHash('sha256').update(v, 'utf8').digest();

/** 헤더 값이 환경값(envKey — 값 자체)과 같은가 */
export function keyMatches(header: string | null | undefined, envKey: string | undefined): boolean {
  const want = (envKey ?? '').trim();
  if (want.length < EXPORT_KEY_MIN_LENGTH) return false;
  const got = (header ?? '').trim();
  if (!got) return false;
  return timingSafeEqual(sha(got), sha(want));
}

/** 환경값 이름으로 — process.env[name] 을 읽어 keyMatches */
export function keyMatchesEnv(header: string | null | undefined, envName: string): boolean {
  return keyMatches(header, process.env[envName]);
}

/** 환경값(앞뒤 공백 뗌)이 32자 이상인가 */
export function exportKeyConfigured(envName: string): boolean {
  return (process.env[envName] ?? '').trim().length >= EXPORT_KEY_MIN_LENGTH;
}

/** 두 환경값이 같은 값인가(둘 다 있을 때만 — 쓰기 키가 읽기·확인서 키와 같으면 창구를 안 켬) */
export function sameKeyValue(envA: string, envB: string): boolean {
  const a = (process.env[envA] ?? '').trim();
  const b = (process.env[envB] ?? '').trim();
  return a !== '' && a === b;
}
