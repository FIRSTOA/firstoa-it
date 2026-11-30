/**
 * 반출(회수) 기기 보고 — 스위치·상한·이름. 값 import 없음(브라우저도 읽음 — 비밀 없음).
 * 설계 docs/tasks/2026-11-30-it-withdrawal-report.md W9·W11·W12·W13·§3-4.
 */
import type { WithdrawalCategory } from './types';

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
export const WITHDRAWAL_KAKAO_ENABLED = false;
/** ③ IT재고 회수 입고(①에는 재고 코드 없음 — 스위치만 미리) */
export const WITHDRAWAL_STOCK_ENABLED = false;

/** 기기 품목(W3) — IT재고 탭 이름 그대로 */
export const WITHDRAWAL_CATEGORIES: readonly WithdrawalCategory[] = ['데스크탑', '노트북', '모니터'];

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
