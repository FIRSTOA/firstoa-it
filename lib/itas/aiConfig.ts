/**
 * ITAS 🤖 AI 안내 — 순수 상수(화면도 import, 비밀 없음). 설계 docs/tasks/2026-12-11-itas-ai-guide-photos.md N4~N19 · 사용자 답 QA1·QA2·QA5·QA6.
 *  - 값을 바꾸면 lib/itas/ai.ts(부르기·한도)·aiPrompt.ts(프롬프트)·aiGuide.ts(검사)가 같이 따라감 — 다른 파일에 숫자를 따로 적지 말 것.
 *  - 새 Vercel 환경값을 만들지 않음(두 PC 규칙) — 키는 기존 ANTHROPIC_API_KEY 를 ai.ts 한 곳에서만 읽음.
 *  - 인터넷 검색(web_search 도구)은 이번엔 안 씀(QA5 — 비용 2~3배·시간). 쓰게 되면 여기 스위치 + ai.ts tools 칸을 같이(사용자 결정 뒤).
 */

/** 비상 끄기 — false 면 단추를 숨기고 route 가 'off' 로 거절(저장된 안내 읽기는 그대로) */
export const ITAS_AI_ENABLED: boolean = true;
/** 모델 문자열(날짜 꼬리 없음 — 팀장 지시). 응답의 model 은 fallback 이면 다를 수 있어 따로 기록 */
export const ITAS_AI_MODEL = 'claude-opus-5-5';
/** output_config.effort — 'low' 면 생각 토큰이 줄어 싸고 빠름(써 보고 판단 — §11) */
export const ITAS_AI_EFFORT: 'low' | 'medium' = 'medium';
/** 하루(한국 0시~) ITAS AI 부르기 전부(kind 합) */
export const ITAS_AI_DAILY_LIMIT = 30;
/** 한 접수 하루(한국 0시~) — kind 합 */
export const ITAS_AI_PER_TICKET_DAILY = 5;
/** SDK 요청 시간 한도 — route maxDuration 120 안 */
export const ITAS_AI_TIMEOUT_MS = 90_000;
export const ITAS_AI_MAX_TOKENS = 8_000;
/** 근거로 보낼 지난 접수(처리내용 있는 것만) — 번호 #1~#8 */
export const ITAS_AI_CASES_MAX = 8;
/** 이보다 오래된 '부르는 중'(ok is null) 줄은 abandoned 로 닫음(N5) */
export const ITAS_AI_INFLIGHT_STALE_MS = 180_000;

/** QA5 — '싸게 처리할 방법' 묶음 전체 글(제목+순서+비용) 글자 수: 프롬프트엔 MIN~MAX, 서버는 MAX 안으로 맞춤 */
export const ITAS_AI_CHEAP_TEXT_MIN = 500;
export const ITAS_AI_CHEAP_TEXT_MAX = 1_000;

/**
 * 비용 기준(QA5·§13 Q1 추천안): 원격·전화 "0원" · 택배·방문은 회사 기준 항목만(금액을 AI 가 지어내지 않게) · 부품값만 AI 가 "약 n만 원", 모르면 "확인 필요".
 * label 은 화면 채널 배지 글자로도 씀(aiGuide CHANNEL_LABEL).
 */
export const ITAS_AI_COST_HINTS: readonly { channel: 'remote' | 'parcel' | 'visit'; label: string; hint: string }[] = [
  { channel: 'remote', label: '원격·전화', hint: '0원' },
  { channel: 'parcel', label: '부품만 택배', hint: '택배비(회사 기준) + 부품값' },
  { channel: 'visit', label: '방문·교체', hint: '방문비(회사 기준) + 부품값' },
];
/** 부품값을 모를 때·기준이 없을 때 쓰는 글 */
export const ITAS_AI_COST_UNKNOWN = '확인 필요';

/** 누가 내는지 규칙(QA6 — §13 Q2 추천 기준 그대로). 애매하면 check */
export const ITAS_AI_PAYER_RULES: readonly string[] = [
  '임대 기기(임대기기 = 예)가 고장 나거나 오래 써서(노후) 생긴 문제 → first(퍼스트)',
  '고객 잘못(떨어뜨림·물 쏟음·파손 등), 고객 소유 기기, 소모품, 고객이 산 프로그램 → customer(고객)',
  "접수 '유무상' 칸이 '유상' → customer(고객)",
  '위에 딱 맞지 않거나 애매하면 → check(확인 필요)',
];
