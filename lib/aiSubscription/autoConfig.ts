/**
 * AI 구독 결제 — 매일 자동 받기 스위치와 한도. 순수 상수(화면·서버 공용). 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §4.
 */

/**
 * 'off' 전용 화면이 "꺼져 있음" · 'test' 판정만 하고 실행 기록만 남김(영수증·묶음·남겨 둠 표에 안 씀) · 'on' 저장까지.
 * **'on' 으로 올리는 커밋은 사용자 "켜" 뒤에만**. 비상 끄기 = 'off' 한 줄(이미 들어온 줄은 그대로 — 목록에서 '자동(어사이드)' 만 골라 숫자에서 빼기).
 */
export type AiAutoMode = 'off' | 'test' | 'on';
export const AI_AUTO_MODE: AiAutoMode = 'on'; // 2026-12-21 켬(사용자 "저장도 해야지")

/** 매일용 지시문 판 — prompt.dailyPrompt 의 글을 고치면 하나 올림(옛 판으로 돌면 화면이 "다시 복사해 주세요") */
export const AI_DAILY_PROMPT_VERSION = 2;

/** 하루에 넣을 수 있는 횟수(실패·시험 포함) — 실수로 계속 도는 것 막기 */
export const AI_AUTO_DAILY_MAX = 6;

/** 늘 다시 읽는 최근 날 수(오늘 포함) — 끝난 날이 두 번 넘게 읽힘 */
export const AI_AUTO_RECENT_DAYS = 5;
/** 밀린 날은 한 번에 이만큼까지(다 못 메우면 다음 실행이 이어서) */
export const AI_AUTO_LATE_DAYS = 13;
/** 밀린 날을 찾아보는 범위(오늘에서 며칠 전까지) */
export const AI_AUTO_LOOKBACK_DAYS = 60;

/** ChatGPT 결제 화면을 매일 볼지 — false 면 구독료 예정일 앞뒤와 그 주 첫날(월요일)만 */
export const AI_CHATGPT_EVERY_DAY = true;

/** 다달이 오던 결제가 예정일에서 이만큼 지나도 없으면 한 번 더 찾게 함 */
export const AI_AUTO_OVERDUE_DAYS = 5;

/** 한 번에 새 줄이 이보다 많으면 그 실행 전체를 남겨 둠 */
export const AI_AUTO_MAX_NEW = 60;
/** 같은 서비스·종류의 최근 6달 최고 금액의 몇 배를 넘으면 남겨 둠 */
export const AI_AUTO_JUMP = 3;
/** 이보다 작은 금액(원)은 배수를 안 따짐 */
export const AI_AUTO_JUMP_FREE_WON = 30_000;
/** 환율을 하나도 못 읽었을 때 크기만 어림할 값 — **저장·합계·화면에 쓰지 말 것** */
export const AI_AUTO_ROUGH_RATE = 1_400;

/** 같은 메일의 사본으로 보는 받은 시각 차이(분, 포함) */
export const AI_AUTO_COPY_MIN = 5;
/** 다른 메일함에서 이보다 많이 차이 나면(분) 따로 낸 돈 — 그 사이는 애매해서 남겨 둠 */
export const AI_AUTO_APART_MIN = 60;

/** 만든 이 이름(영수증 created_by · 묶음 uploaded_by) */
export const AI_AUTO_BY = '자동(어사이드)';

/** 오늘 실행이 없다고 알리기 시작하는 시각(한국, 시) */
export const AI_AUTO_LATE_HOUR = 14;
/** 'running' 이 이보다 오래면 저장하다 멈춘 것(분) */
export const AI_AUTO_STALE_MIN = 10;
