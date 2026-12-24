/**
 * 반출(회수) 기기 보고 — 스위치·상한·이름. 값 import 없음(브라우저도 읽음 — 비밀 없음).
 * 설계 docs/tasks/2026-11-30-it-withdrawal-report.md W9·W11·W12·W13·§3-4, + 2026-12-01 확인서(맨 아래 절).
 */
import type { MissingReason, ReturnConfirmType, WithdrawalCategory, WithdrawalCondition } from './types';

/**
 * 카톡방 이름 — 사용자 답 Q6(2026-11-30): 느낌표 뒤 띄어쓰기 **있음**(일반 공백 두 칸, 출고 방 '! IT 출고' 와 같은 모양).
 * 반출 쪽은 이 상수 하나만 씀(출고 방 상수와 섞지 말 것).
 */
export const WITHDRAWAL_KAKAO_ROOM = '! IT 반출';

/**
 * 시험 모드 스위치(W11) — 처음엔 둘 다 꺼짐. 사용자 승인 뒤 커밋으로 켬(카톡 = ① 확인 뒤, IT재고 = ③ 확인 뒤).
 * 카톡이 꺼져 있을 때 만든 보고는 서버가 is_test = true 로 저장(카톡·IT재고 안 씀). 스위치는 INSERT 때만 읽음 —
 * 이미 저장된 보고는 줄의 is_test 만 봄(나중에 켜도 시험 보고가 카톡으로 가지 않음).
 */
export const WITHDRAWAL_KAKAO_ENABLED = true; // 2026-12-01 사용자 승인("시험모드로 하지마") + 봇 초대 확인
/**
 * ③ IT재고 회수 입고(lib/withdrawal/stock.ts). false 면 보내기·🔁 재고 다시 넣기가 시트를 부르지 않음(코드로 — 차지도 안 함).
 * 켜는 커밋은 팀장이 integration-rules 후 검사 통과 뒤 따로(이 줄만).
 */
export const WITHDRAWAL_STOCK_ENABLED = true; // 2026-12-02 사용자 승인("재고에도 반영이 되고") + integration-rules 구현 후 검사 통과

/** 기기 품목(W3) — IT재고 탭 이름 그대로 */
export const WITHDRAWAL_CATEGORIES: readonly WithdrawalCategory[] = ['데스크탑', '노트북', '모니터', '빔프로젝트', '기타주변기기'];

/** 보고 하나 기기 최대(W2) */
export const WITHDRAWAL_MAX_UNITS = 50;

/** 사진(W12·W13·§3-4) — 저장소 = 기존 공개 버킷 prep-photos 의 withdrawal/<보고 id>/ 폴더 */
export const WITHDRAWAL_BUCKET = 'prep-photos';
export const WITHDRAWAL_PHOTO_FOLDER = 'withdrawal';
/** 화면이 줄이는 크기(resizeImageFile(file, 1800, 0.82)) */
export const WITHDRAWAL_PHOTO_MAX_DIM = 1800;
export const WITHDRAWAL_PHOTO_QUALITY = 0.82;
/** 한 장 상한(줄인 뒤 JPEG 바이트) */
export const WITHDRAWAL_PHOTO_MAX_BYTES = 2 * 1024 * 1024;
/** 보고 하나 사진 상한 */
export const WITHDRAWAL_PHOTO_MAX_COUNT = 40;

// ── 2026-12-24 보낸 뒤 사진 더 올리기(docs/tasks/2026-12-24-withdrawal-add-photos-after-send.md §3-4·§3-6) ──

/**
 * 사진을 더 넣은 뒤 카톡방 `! IT 반출`(WITHDRAWAL_KAKAO_ROOM 그대로 — 새 방·새 상수 없음)에 한 줄 알리기.
 * **사진 알림만 끄는 비상 스위치** — false 면 사진 넣기·앨범은 그대로 돌고 알림만 멈춤(설명서·릴리스 글도 같이 되돌릴 것).
 * 위에 기존 WITHDRAWAL_KAKAO_ENABLED 가 한 겹 더 — **둘 다 켜져야** 알림이 감(둘 다 차지(DB 쓰기) 전에 봄).
 */
export const WITHDRAWAL_PHOTO_NOTICE_ENABLED = true;

/**
 * 보고 하나에 사진 추가 알림 최대 번 수(폭주 막기). 세는 법 = 지금 photos 의 notice.round 가장 큰 값 — 넘으면 **알림만** 거절(사진 넣기는 계속 됨).
 */
export const WITHDRAWAL_PHOTO_NOTICE_MAX = 5;

/** S/N 으로 찾을 때 serialKey 최소 글자(W5·§5-2) — 짧으면 찾지 않음("S/N 을 더 적어 주세요") */
export const SERIAL_KEY_MIN_LENGTH = 5;

/** 입력 칸 길이 상한(§3-4) — 넘으면 서버가 거절 */
export const WITHDRAWAL_FIELD_MAX = {
  company: 100,
  companyFull: 200,
  region: 30,
  leaseNo: 50,
  requester: 50,
  reason: 300,
  author: 50,
  model: 100,
  assetId: 30,
  serial: 60,
} as const;

/** 사유 칩(화면 — 글은 자유) */
export const WITHDRAWAL_REASON_CHIPS = ['계약 종료', '교체', '추심', '고장', '기타'] as const;

// ── 2026-12-01 영업 철수·교체 확인서 먼저(docs/tasks/2026-12-01-withdrawal-pull-confirm.md P2·P7·P9·P14·P16·P20) ──
// WITHDRAWAL_FIELD_MAX 에 칸을 더하지 말 것(app/withdrawal/actions.ts FIELD_LABEL 이 그 키 전부를 요구) — 새 길이는 아래 따로.

/** 반출 보고가 보는 확인서 종류(P2) — ① type 값 그대로 */
export const WITHDRAWAL_CONFIRM_TYPES: readonly ReturnConfirmType[] = ['철수', '교체'];

/** 보고 하나에 고를 수 있는 확인서(P9 — 기본 1, `＋ 확인서 더`) */
export const WITHDRAWAL_CONFIRM_MAX = 5;

/** 확인서 id 꼴 — 영업 export id(16자 영문 소문자·숫자, lib/salesConfirms/source.ts SALES_ID_PATTERN 과 같은 규칙 — 바꾸면 같이) */
export const WITHDRAWAL_CONFIRM_ID_PATTERN = /^[a-z0-9]{6,32}$/;

/** 확인서 찾기·고르기 기간(P7) — 철수일·교체일이 오늘 −60일 ~ +30일 */
export const WITHDRAWAL_CONFIRM_PAST_DAYS = 60;
export const WITHDRAWAL_CONFIRM_FUTURE_DAYS = 30;
/**
 * '📝 보고 안 쓴 것'(mode 'unreported') 이 보는 지난 날짜 수 — 오늘 −10일 ~ 오늘(앞날은 안 봄). 2026-12-18 사용자 결정(설계 추천 90일 → 10일).
 * WITHDRAWAL_CONFIRM_PAST_DAYS(날짜칸·검색 범위)와 따로 — 이 값만 바꿔도 날짜칸·검색 읽는 양은 안 변함.
 */
export const WITHDRAWAL_TODO_PAST_DAYS = 10;
/** 날짜를 고르면 그 날 ±1일(기본 = 오늘 → 어제·오늘·내일) */
export const WITHDRAWAL_CONFIRM_PICK_SPAN_DAYS = 1;
/** 고르기·찾기 응답 확인서 최대(그보다 많으면 앞에서 자름 — 날짜 가까운 것 먼저) */
export const WITHDRAWAL_CONFIRM_LIST_MAX = 100;

/** 찾기 입력 길이(§6-1 — 번호 30자·글 40자, S/N 은 기기 칸과 같은 60자) */
export const WITHDRAWAL_CONFIRM_FIND_MAX = { assetId: 30, serial: 60, seq: 30, text: 40 } as const;

/** 기기 상태(P14) — '정상'이 아니면 broken: true */
export const WITHDRAWAL_CONDITIONS: readonly WithdrawalCondition[] = ['정상', '고장', '파손'];

/** 부속품 체크(P14 · 사용자 답 Q2) — 품목별. 서버는 이 목록 안의 이름만 받음 */
export const WITHDRAWAL_ACCESSORIES: Readonly<Record<WithdrawalCategory, readonly string[]>> = {
  노트북: ['어댑터', '가방', '마우스'],
  데스크탑: ['전원선', '키보드', '마우스'],
  모니터: ['전원선', '신호선'],
  빔프로젝트: ['전원선', '신호선', '리모컨'],
  기타주변기기: [],
};

/** 안 들어온 이유 칩(P16 · 사용자 답 Q4) — '기타'는 글 필수 */
export const WITHDRAWAL_MISSING_REASONS: readonly MissingReason[] = ['고객 보관', '분실', '다음에 회수', '확인서 잘못', '기타'];
/** `남은 것 전부: 다음에 회수` 한 번에 */
export const WITHDRAWAL_MISSING_BULK_REASON: MissingReason = '다음에 회수';

/** 길이 상한(P14) — 기기 메모 100 · 보고 특이사항 300 · 안 들어온 이유 글 100 */
export const WITHDRAWAL_UNIT_NOTE_MAX = 100;
export const WITHDRAWAL_NOTE_MAX = 300;
export const WITHDRAWAL_MISSING_TEXT_MAX = 100;

/** 영업 확인서 가져오기(⑤ 'main' 마지막 성공)가 이보다 오래되면 주황 띠 + `🔄 영업 확인서 다시 받기`(P20) */
export const SALES_IMPORT_STALE_MS = 30 * 60_000;

// ── 2026-12-01 ③ IT재고 회수 입고 + 기기마다 재고 위치(docs/tasks/2026-12-01-withdrawal-go-live-stock.md 맨 위 사용자 답 → S1~S16) ──
// WITHDRAWAL_FIELD_MAX 에 넣지 말 것(FIELD_LABEL 이 그 키 전부를 요구). 규칙 함수는 lib/withdrawal/stockRules.ts(순수).

/**
 * 데스크탑·노트북 재고 위치 칩(사용자 답 — 칩만, 직접 적기 없음). 서버는 PC 에 이 둘 밖의 값이 오면 거절.
 * 기본값: 정상 → 오버홀대기, 고장·파손 → 수리대기(모니터 고장·파손도 기본 수리대기 — 모니터 정상은 기본값 없음, 선반 위치 필수).
 */
export const WITHDRAWAL_STOCK_LOCATION_CHIPS = ['오버홀대기', '수리대기'] as const;

/**
 * IT재고 줄의 **지금 위치**가 이 넷(빈 칸 포함) 중 하나일 때만 바꿈(W21·S8) — 그 밖(선반 J2·판매·폐기·사람 이름 등)은 skipped.
 * 늦게 쓴 보고가 이미 선반에 올린 기기를 되돌리지 않게. 비교는 앞뒤 공백을 뗀 글자 그대로.
 */
export const WITHDRAWAL_STOCK_REPLACEABLE: readonly string[] = ['임대중', '', '오버홀대기', '수리대기'];

/** 재고 위치 글자 상한(S4) */
export const WITHDRAWAL_STOCK_LOCATION_MAX = 30;

/** 재고 위치로 못 쓰는 값(S4 — 회수한 기기를 '임대중'으로 적지 않게). 띄어쓰기를 뺀 글자에 들어 있으면 거절 */
export const WITHDRAWAL_STOCK_FORBIDDEN: readonly string[] = ['임대중'];

// ── 2026-12-02 사진으로 기기 채우기(docs/tasks/2026-12-02-withdrawal-photo-autofill.md L13·L14·L12) ──

/** 보고 하나에서 사진 읽기 최대 번 수(사진 40장 + 다시 읽기 20) */
export const WITHDRAWAL_OCR_PER_REPORT_MAX = 60;
/** 사진 한 장에서 읽는 기기 최대 대수 */
export const WITHDRAWAL_OCR_DEVICES_MAX = 10;
/** 임대리스트 묶어서 찾기 한 번에 묻는 칸 최대 */
export const WITHDRAWAL_LOOKUP_MANY_MAX = 50;
