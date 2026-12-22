/**
 * 그룹웨어 로그인(SSO) ①단계 스위치·숫자 — import 없음(문지기 edge·서버 Node·라우트가 같이 씀).
 * 설계 docs/tasks/2026-12-11-groupware-login.md(맨 위 사용자 답 → G1~G26).
 *
 * - AUTH_MODE(G4): 'off' = 문지기 바로 통과(예전과 같음) / 'test' = 아무것도 안 막고 응답 머리 `x-it-auth` 만 / 'on' = 잠금.
 *   **처음 커밋 = 'test'. 'on' 으로 올리는 커밋은 사용자 승인 뒤.** 비상 끄기 = 'off' 한 줄 커밋.
 * - 모두 다시 로그인(G12) = SESSION_NOT_BEFORE 를 지금 시각으로 올리는 커밋(그 전에 받은 쿠키 전부 무효 — 환경값 안 건드림).
 * - 환경값은 **이름만** 여기(값·주소를 저장소에 쓰지 말 것). 세션 비밀은 readSessionSecret 한 곳, 그룹웨어 주소는 lib/auth/groupware.ts 한 곳이 읽음.
 */

export type AuthMode = 'off' | 'test' | 'on';

/** 문지기 스위치(G4) — 'on' 커밋은 사용자 승인 뒤 */
export const AUTH_MODE: AuthMode = 'on'; // 2026-12-22 켬(사용자 "로그인 기능 이제 켜") — 비상 끄기 = 'off' 한 줄

export type AuthEntry = 'all' | 'departments';

/** 누가 들어오나(G14, 사용자 답 Q1 = 그룹웨어 직원 누구나) */
export const AUTH_ENTRY: AuthEntry = 'all';

/** AUTH_ENTRY 'departments' 일 때만 — 그룹웨어 department 글자와 **정확히** 같아야 함(시험 날 기록 표에서 글자를 확인한 뒤 채울 것). ADMIN 은 늘 통과 */
export const IT_DEPARTMENTS: readonly string[] = [];

/** 로그인 유지 날수(G11, 사용자 답 Q2) — 끝나는 시각은 그날 한국 새벽 4시(token.ts sessionExpiry) */
export const SESSION_DAYS = 7;

/** 이 시각 전에 만든 세션 쿠키는 전부 무효(G12 "모두 다시 로그인") — 올리는 커밋으로만 바꿈 */
export const SESSION_NOT_BEFORE = '2026-12-11T00:00:00+09:00';

/** 환경값 이름(값은 Vercel 에만) — 세션 서명 비밀(32자 이상 무작위) */
export const SESSION_SECRET_ENV = 'IT_SESSION_SECRET';
/** 환경값 이름 — 그룹웨어 주소(https 출처만). 읽는 곳 = lib/auth/groupware.ts 한 곳 */
export const GROUPWARE_URL_ENV = 'GROUPWARE_SSO_URL';

/** 세션 비밀 최소 길이 — 짧으면 "설정 없음"으로 봄 */
export const SESSION_SECRET_MIN_LENGTH = 32;

/** userinfo 한 번 시간 한도(G17) — 재시도 0 */
export const USERINFO_TIMEOUT_MS = 8_000;
/** userinfo 응답 크기 한도(G17) */
export const USERINFO_MAX_BYTES = 16 * 1024;

/** state 쿠키 수명(G10) — 10분 */
export const STATE_MAX_AGE_SEC = 600;

/**
 * 세션 서명 비밀(G9). 앞뒤 공백 뗌, 32~512자일 때만 — 아니면 null(= 설정 없음 → 배포에선 잠금 쪽 + /login?err=config).
 * `process.env.<이름>` 을 글자 그대로 적음(edge 미들웨어에서도 읽히게 — 동적 키로 바꾸지 말 것).
 */
export function readSessionSecret(): string | null {
  const s = (process.env.IT_SESSION_SECRET ?? '').trim();
  return s.length >= SESSION_SECRET_MIN_LENGTH && s.length <= 512 ? s : null;
}

/** SESSION_NOT_BEFORE 를 ms 로(못 읽으면 0 — 막지 않음 쪽이 아니라 "이 기준 없음") */
export function sessionNotBeforeMs(): number {
  const t = Date.parse(SESSION_NOT_BEFORE);
  return Number.isFinite(t) ? t : 0;
}

/** rules.canEnter 에 넘길 정책(G14) */
export function entryPolicy(): { entry: AuthEntry; departments: readonly string[] } {
  return { entry: AUTH_ENTRY, departments: IT_DEPARTMENTS };
}
