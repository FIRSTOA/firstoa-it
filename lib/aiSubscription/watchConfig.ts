/**
 * AI 구독 결제 — 매일 자동 받기가 **멈추면 카톡으로 알리기**(점검) 스위치와 숫자. 순수 상수(화면·서버 공용).
 * 설계 docs/tasks/2026-12-30-ai-auto-stop-kakao.md §0 D4·D7·D9 · §7.
 *   판정·글 autoWatch.ts(순수) · 표 watchStore.ts(server-only — 카톡 한 길 deliverAiWatchKakao) · 한 번 돌기 watchRun.ts · 깨움 app/api/cron/ai-auto-watch/route.ts
 */
import { NOTICE_IT_ROOM } from '@/lib/notice/config';

/**
 * 'off' 깨움 라우트가 DB 도 안 읽음 · 'test' 판정과 "보냈을 글"만 점검 기록 표에 남김(카톡 안 감 — **이 값으로 배포**) · 'on' 카톡까지.
 * **'on' 으로 올리는 커밋은 사용자 "켜" + integration-rules 뒤에만**(그때 lib/releases.ts·설명서·CLAUDE.md 글도 같이 볼 것).
 * 비상 끄기 = 'off' 한 줄.
 */
export type AiWatchMode = 'off' | 'test' | 'on';
export const AI_WATCH_MODE: AiWatchMode = 'test';

/**
 * 로그인이 다음 점검 전에 끝나면 **전날** 미리 알릴지(설계 Q3 "예"). false 면 이유 login_soon 만 꺼짐 — 멈춤·못 본 곳 알림은 그대로.
 * **읽는 곳은 autoWatch.planWatch 한 곳**(C21).
 */
export const AI_WATCH_LOGIN_SOON: boolean = true;

/** 메일함이 마지막으로 다 본 뒤로 이 영업일 수 이상 못 봤으면 까닭이 무엇이든 알림(box_missed) */
export const AI_WATCH_BOX_DAYS = 2;

/**
 * 알릴 카톡방 — **방 글자는 lib/notice/config.ts NOTICE_IT_ROOM 이 원본**(사본 글자 금지, 사용자 답 Q1 "IT 공지방").
 * 다른 방으로 바꿀 때는 이 한 줄만(방 글자는 그 방 상수 파일에서 import — 사용자에게 글자를 받고 봇 초대를 확인한 뒤).
 * 점검 기록 줄의 room 칸에 그때 값을 적고, 카톡 차지 때 이 값과 다르면 안 보냄.
 */
export const AI_WATCH_ROOM: string = NOTICE_IT_ROOM;

/** 어사이드 루틴이 도는 시각(한국, 시) — 예고 계산("다음 점검일 10:00 전에 로그인이 끝나나")용 */
export const AI_WATCH_CHECK_HOUR = 10;

/** 깨우는 시각(한국) — pg_cron `40 1,2 * * *`(UTC) 와 같은 값. 화면 글·"점검 기록 없음" 판정용 */
export const AI_WATCH_FIRST_CHECK = '10:40';
export const AI_WATCH_LAST_CHECK = '11:40';
/** 이 시각(한국)이 지나도 오늘 점검 줄이 없으면 대시보드가 주황 "깨움 확인" */
export const AI_WATCH_LATE_VIEW = '11:50';

/** 카톡 글 최대 글자(DB 검사와 같은 값) */
export const AI_WATCH_MESSAGE_MAX = 1000;

/** 로그 머리 — 뒤에는 code·건수·ms·outcome 만(별명·메일함 이름·글·방 글자 금지) */
export const AI_WATCH_LOG = '[ai-watch]';

// ═════════════════════════ 새 결제 카톡 보고(2026-12-30) ═════════════════════════
// 설계 docs/tasks/2026-12-30-ai-new-payment-kakao.md §0 N5·N8·N13 · 검사실 조건 R7·R13·R15.
// 같은 깨움(it-ai-auto-watch)이 멈춤 점검 다음에 돎. 판정·글 reportKakao.ts(순수) · 표·카톡 한 길 watchStore.ts · 한 번 돌기 reportRun.ts.

/**
 * 새 결제 보고 스위치 — **멈춤 알림 AI_WATCH_MODE 와 따로**(R13 — 하나를 켜고 끄는 것이 다른 하나를 안 바꿈).
 * 'off' 보고 단계가 DB 도 안 읽음 · 'test' 판정과 "보냈을 글"만 보고 기록 표에 남김(카톡 안 감 — **이 값으로 배포**) · 'on' 카톡까지.
 * **'on' 으로 올리는 커밋은 봇 초대·방 글자 확인 + 사용자 "켜" + integration-rules 뒤에만**(R14 — 그때 설명서·lib/releases.ts 의 "시험 중" 글도 같이).
 * 비상 끄기 = 'off' 한 줄.
 */
export type AiReportMode = 'off' | 'test' | 'on';
export const AI_REPORT_MODE: AiReportMode = 'test';

/**
 * 새 결제 보고를 넣는 카톡방 — **이 한 줄이 원본**(사용자가 준 글자 그대로 — 띄어쓰기까지. 사본 금지, R15).
 * 멈춤 알림 방(AI_WATCH_ROOM = IT 공지방)과 **다른 방**(사용자 답 2026-12-30). 보고 줄의 room 칸에 그때 값을 적고, 카톡 차지 때 이 값과 다르면 안 보냄.
 * 바꿀 때는 사용자에게 카톡에 보이는 글자를 다시 받고 봇 초대를 확인한 뒤.
 */
export const AI_REPORT_ROOM: string = '퍼스트전산 ERP 구축 TFT';

/** 글에 영수증 줄을 이만큼까지(넘으면 `외 n건`) */
export const AI_REPORT_LINES_MAX = 10;

/**
 * 보고 구간 끝 = 깨운 시각 − 이만큼(분) — N13·R7. 영수증 넣기는 트랜잭션 시작 시각이 created_at 이라, 늦게 커밋된 묶음이
 * 이미 지나간 구간에 떨어져 **영영 빠지는** 일을 막음(Vercel 함수 60초라 5분이면 넉넉). 그 5분 안에 들어온 것은 다음 보고로.
 */
export const AI_REPORT_GRACE_MIN = 5;

/** 카톡 글 최대 글자(DB 검사 it_ai_report_sends 와 같은 값) */
export const AI_REPORT_MESSAGE_MAX = 1000;

/** 한 줄에 적는 건수 상한(DB 검사 receipt_count 1~500) — 더 많으면 줄에는 이 값, 글에는 실제 건수 */
export const AI_REPORT_COUNT_MAX = 500;

/** 로그 머리 — 뒤에는 code·건수·ms·mode 만(금액·서비스 이름·글·id·구간 날짜·방 글자 금지 — R21) */
export const AI_REPORT_LOG = '[ai-report]';
