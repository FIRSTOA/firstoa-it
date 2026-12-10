/**
 * ITAS ② 스위치 — 순수 상수(설계 docs/tasks/2026-12-10-itas-window.md M6·M8·M13·M24·M27·M42, 검사실 C12).
 * **값을 바꾸는 커밋은 사용자 승인 뒤**(②-b 'feed' · ②-c 'test' · ②-d 'on'). 비상 끄기 = ITAS_PUSH_MODE 를 'off' 로 한 줄.
 *
 *  - ITAS_FEED_SOURCE: 'direct' = ①'' 그대로(CS DB 를 공개 키로 직접 읽음 — lib/itas/source.ts) /
 *                      'feed'   = CS 가 열어 준 IT 창구로 받음(lib/itas/window.ts) — 이때 CS DB 공개 키 읽기 0번(M6·C11).
 *                      'feed' 에서 창구가 실패해도 공개 키 읽기로 저절로 되돌아가지 않음(M7).
 *  - ITAS_LEDGER_SHEET_ENABLED: 'IT AS접수' 누적 시트 받기(Q2 답 "계속 같이 읽기") — 비상 끄기용으로만 false.
 *  - ITAS_PUSH_MODE: CS 로 돌려쓰기(R2). off = 안 보냄 / test = 업체 이름에 ITAS_PUSH_TEST_WORDS 가 든 접수만 / on = 전부.
 *                    'feed' 일 때만 켜짐(보내기 판단은 lib/itas/push.ts·pushPlan.ts).
 */
export const ITAS_FEED_SOURCE: 'direct' | 'feed' = 'direct';
export const ITAS_LEDGER_SHEET_ENABLED: boolean = true;
export const ITAS_PUSH_MODE: 'off' | 'test' | 'on' = 'off';
export const ITAS_PUSH_TEST_WORDS = ['시험', '테스트'] as const;

/** M13 — 창구 키 조회(바로 읽은 값)가 목록 받기보다 이기는 시간(목록의 원격 시트 값은 최대 1시간 늦음) */
export const ITAS_KEY_FRESH_MS = 70 * 60_000;
/** M42·M44 — 보내기 잠금(이보다 오래 queued·sending 이면 끊김) */
export const ITAS_PUSH_LOCK_MS = 120_000;
/** M42 — 잠금을 못 잡은 after() 가 기다리는 최대 시간 */
export const ITAS_PUSH_WAIT_MS = 50_000;
/** M27·C6 — R2 본문(set+before 직렬화 UTF-8 바이트) 한도(CS 8192 보다 조금 작게) */
export const ITAS_HANDLING_BODY_MAX = 8000;
