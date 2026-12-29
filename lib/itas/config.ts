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
export const ITAS_FEED_SOURCE: 'direct' | 'feed' = 'feed';
export const ITAS_LEDGER_SHEET_ENABLED: boolean = true;
export const ITAS_PUSH_MODE: 'off' | 'test' | 'on' = 'on';
export const ITAS_PUSH_TEST_WORDS = ['시험', '테스트'] as const;

/** M13 — 창구 키 조회(바로 읽은 값)가 목록 받기보다 이기는 시간(목록의 원격 시트 값은 최대 1시간 늦음) */
export const ITAS_KEY_FRESH_MS = 70 * 60_000;
/** M42·M44 — 보내기 잠금(이보다 오래 queued·sending 이면 끊김) */
export const ITAS_PUSH_LOCK_MS = 120_000;
/** M42 — 잠금을 못 잡은 after() 가 기다리는 최대 시간 */
export const ITAS_PUSH_WAIT_MS = 50_000;
/** M27·C6 — R2 본문(set+before 직렬화 UTF-8 바이트) 한도(CS 8192 보다 조금 작게) */
export const ITAS_HANDLING_BODY_MAX = 8000;
/**
 * 저장 뒤 자동 보내기의 원격 시트 다시 보내기(2026-12-17 사용자 "지금 바로 고침" — 원인규 F2, 검사실 연동희 조건 5·8).
 * 지난 결과가 "CS 앱엔 들어갔는데 시트 줄이 아직 안 이어져 시트는 건너뜀(no_sheet_row)"이고 이번 키 조회 갈 곳이 app_and_sheet 면
 * 저장 뒤 자동 보내기도 같음 칸(비지 않은 것)을 R2 에 같이 실음 — 같은 "시트 못 씀"에 한 번만(it_itas_push.history 맨 위 autoResent).
 * 비상 끄기 = false 한 줄(자동 길만 — 🔁 사람 단추의 다시 보내기·"보낼 것 없음"으로 주황을 덮지 않는 것은 그대로). ITAS_PUSH_MODE 와 따로.
 */
export const ITAS_AUTO_SHEET_RESEND: boolean = true;

/**
 * FIRSTOA CS **통계 전용 읽기 창구**(it-as-count) 쓰기 — `원격 IT 통계`(/itas-stats)의 `📡 원격 담당자별` 표 **하나만** 씁니다.
 * **비상 끄기 = false 한 줄** → 환경값을 읽기도 전에 멈추고(부르지 않음), 그 표는 **예전처럼 우리 DB 값**으로 그려집니다
 * (다른 표·카드·그래프는 애초에 창구를 안 써서 변화 0). 부르는 곳은 lib/itas/countWindow.ts 한 곳.
 */
export const ITAS_COUNT_ENABLED: boolean = true;
