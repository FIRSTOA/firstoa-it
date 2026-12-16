/**
 * AI 구독 결제 — 예상 설명 글의 스위치와 한도. 순수 상수(화면도 import 가능, 비밀 없음).
 * 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §5-3·§5-4 · 사용자 승인 2026-12-16("추천대로" — 유료 API).
 * 예상 **숫자** 계산의 상수는 forecast.ts 맨 위 한 곳(여기 아님).
 */

/** 비상 끄기 — false 면 AI 를 안 부르고 틀 문장만(예상 숫자는 그대로) */
export const AI_OUTLOOK_AI: boolean = true;
export const AI_OUTLOOK_MODEL = 'claude-opus-5-5';
export const AI_OUTLOOK_EFFORT: 'low' | 'medium' = 'low';
/** 생각 글까지 합친 한도 — 넘으면 그날은 틀 문장 */
export const AI_OUTLOOK_MAX_TOKENS = 5_000;
export const AI_OUTLOOK_TIMEOUT_MS = 40_000;
/** 하루(한국 날짜) 부르기 수 — 저절로 1번 + [다시 쓰기] 1번 */
export const AI_OUTLOOK_MAX_TRIES = 2;
/** "이번 달 움직임"에 보여 줄 날 수 */
export const AI_OUTLOOK_MOVE_DAYS = 31;
/** 이 날부터 다음 달 예상을 크게(홈 카드도 이때부터 다음 달을 보임) */
export const AI_OUTLOOK_NEXT_FROM_DAY = 25;
