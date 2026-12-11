/**
 * 외부AS이관 스위치·한도(순수 상수). 설계 K4·K6·K14.
 */

/**
 * K6 — false 면 쓰기 서버 액션은 창구를 부르지 않고 'write_off' 로 거절. 켜는 커밋 = 사용자 승인 + integration-rules + 첫 시험 1건.
 * 2026-12-11 켬(사용자 "우리도 입력을 해야하는데"·"응 빨리 해줘"). 비상 끄기 = 이 줄 false.
 */
export const EXTERNAL_AS_WRITE_ENABLED = true;

export const EXTERNAL_AS_LIST_TIMEOUT_MS = 10_000;
export const EXTERNAL_AS_ONE_TIMEOUT_MS = 8_000;
// 쓰기 시간 한도는 lib/externalAs/window.ts 의 쓰기 전용 상수(검사실 조건 Y13 — 8~10초)
export const EXTERNAL_AS_DIAG_WRITE_TIMEOUT_MS = 10_000;
export const EXTERNAL_AS_MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
export const EXTERNAL_AS_WRITE_BODY_MAX = 16 * 1024;

/** K14 자동 새로 고침(useAttentivePolling) */
export const EXTERNAL_AS_POLL_MS = 5 * 60 * 1000;

/** 요청일부터 이 날수 이상 안 끝나면 지연 */
export const EXTERNAL_AS_LATE_DAYS = 7;

/** 등록자 이름 길이 */
export const EXTERNAL_AS_BY_MAX = 20;
