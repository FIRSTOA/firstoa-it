// 공지(/notice) 스위치·카톡방 목록·한도 — 비밀 없음(브라우저도 읽음). 값 import 는 순수 상수 파일에서만. 설계 docs/tasks/2026-12-11-notice-kakao.md §5-3.
// 시각 범위·글자 수 한도의 숫자는 schedule.ts·message.ts(순수 파일)에 한 곳씩 두고 여기서 다시 내보냄.

export {
  NOTICE_TIME_MIN,
  NOTICE_TIME_MAX,
  NOTICE_RULE_MAX_SPAN_DAYS,
} from './schedule';
export { NOTICE_TITLE_MAX, NOTICE_BODY_MAX, NOTICE_MESSAGE_MAX } from './message';

// 방 글자는 각 기능의 상수 한 줄이 원본 — 여기서 글자를 다시 적지 않음
import { KAKAO_ROOM } from '@/lib/shipmentPrep';
import { WITHDRAWAL_KAKAO_ROOM } from '@/lib/withdrawal/config';
import { RECEIVING_KAKAO_ROOM } from '@/lib/receivingReport/config';
import { ITAS_REPORT_KAKAO_ROOM } from '@/lib/itas/reportConfig';

/**
 * 공지 전용 카톡방 — 공지만 쓰는 방이라 이 상수 한 줄이 원본(2026-12-14 사용자가 카톡에 보이는 글자 그대로 확인 + 봇 초대함).
 * 글자는 소문자 it · 띄어쓰기 하나 · 반각 괄호. 바꾸면 카톡이 안 감 — 사용자에게 글자를 다시 받은 뒤에만.
 * AI 구독 결제 자동 받기 멈춤 알림도 이 방을 씀(lib/aiSubscription/watchConfig.ts AI_WATCH_ROOM 이 import — 2026-12-30, 사용자 답 Q1).
 */
export const NOTICE_IT_ROOM = 'it 공지(신)';

/**
 * 공지에서 고를 수 있는 카톡방. 맨 앞 = 새 공지 기본 방. 방 글자(room)는 각 기능 상수가 원본 — 표에는 열쇠(key)와 보낸 순간 글자만 저장.
 * key = ^[a-z0-9_]{1,20}$ . 글자는 띄어쓰기·괄호·느낌표까지 정확해야 함(한 글자만 틀려도 안 감).
 * 다른 방은 사용자가 글자 그대로 이름을 주고 봇을 초대한 뒤 한 줄씩 더함(이 목록 한 곳).
 */
export const NOTICE_ROOMS: readonly { key: string; label: string; room: string }[] = [
  { key: 'it_notice', label: 'IT 공지방', room: NOTICE_IT_ROOM },
  { key: 'it_ship', label: 'IT 출고방', room: KAKAO_ROOM },
  { key: 'it_return', label: 'IT 반출방', room: WITHDRAWAL_KAKAO_ROOM },
  { key: 'it_receive', label: 'IT 입고방', room: RECEIVING_KAKAO_ROOM },
  { key: 'itas_report', label: 'ITAS 접수방', room: ITAS_REPORT_KAKAO_ROOM },
];

/** 방 열쇠로 찾기 — 목록에 없으면 null(room_unknown) */
export function noticeRoomByKey(key: string): { key: string; label: string; room: string } | null {
  return NOTICE_ROOMS.find((r) => r.key === key) ?? null;
}

/** '지금 보내기'·다시 보내기·예약 보내기 모두의 바깥 스위치. 켜는 커밋은 사용자 승인 + integration-rules 뒤에만 — 2026-12-14 켬(사용자 "공지 카톡 켜"). 비상 끄기 = false 한 줄 */
export const NOTICE_KAKAO_ENABLED: boolean = true;
/**
 * 깨움 라우트가 실제로 보낼지(끄면 '꺼짐' 기록만). 켜는 커밋은 사용자 승인 뒤 — 2026-12-15 켬(사용자 "예약 켜" — SQL 순서표 44번·Vault 두 값 넣은 뒤).
 * 비상 끄기 = false 한 줄(그 뒤 깨움은 '꺼짐' 기록만 남기고 회차를 옮김 — 다시 켜도 지난 회차는 안 보냄) + 설명서 docs/notice.ts 팁 되돌리기.
 */
export const NOTICE_SCHEDULE_ENABLED: boolean = true;

/**
 * 담당 돌아가기(설계 docs/tasks/2026-12-17-duty-rotation.md §8) — 카톡 글에 담당표를 붙일지.
 * false 면 담당 표(it_notice_duties)를 아예 안 읽음 = 보내는 길·글이 예전과 완전히 같음. **true 커밋은 SQL 순서표 59번 실행 확인 + 사용자 승인 뒤**(C9).
 * 비상 끄기 = false 한 줄(글은 담당표 없이 계속 나감 — 글까지 멈추려면 예약을 끔).
 */
export const NOTICE_DUTY_ENABLED: boolean = true; // 2026-12-17 켬 — SQL 59번 실행함(사용자), integration-rules 뒤
/** 담당 팝업·홈 띠(GET /api/notice/duty) — false 면 DB 를 안 읽고 빈 목록. 위와 같은 조건에서만 켬 */
export const NOTICE_DUTY_POPUP_ENABLED: boolean = true; // 2026-12-17 켬(위와 같이)

export const NOTICE_PHOTO_MAX = 10;
export const NOTICE_PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export const NOTICE_PHOTO_BUCKET = 'prep-photos';
export const NOTICE_PHOTO_FOLDER = 'notice';

/** 하루 전체(바로+예약) 보내는 줄 수 */
export const NOTICE_DAILY_MAX = 30;
/** 공지 하나 '지금 보내기' 하루 횟수 */
export const NOTICE_NOW_PER_NOTICE_DAY = 5;
/** 같은 공지·같은 방을 이 분 안에 다시 보내면 한 번 더 확인 */
export const NOTICE_AGAIN_MINUTES = 10;
/** 켜진 예약 최대 */
export const NOTICE_RULES_ACTIVE_MAX = 20;
/** 늦게 깨면 이 분 안 = 보냄, 넘으면 놓침 */
export const NOTICE_GRACE_MINUTES = 30;
/** 깨움 한 번 최대 건수·동시 처리 수 */
export const NOTICE_TICK_MAX = 6;
export const NOTICE_TICK_PARALLEL = 3;
/** 쓰는 분 이름(로그인 이름 또는 화면에 적은 이름) 최대 글자 */
export const NOTICE_BY_MAX = 20;
