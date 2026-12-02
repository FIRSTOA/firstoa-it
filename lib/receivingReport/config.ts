/**
 * 입고 보고 카톡('! IT 입고') — 스위치·한도·이름. 값 import 없음(브라우저도 읽음 — 비밀 없음).
 * 설계 docs/tasks/2026-12-02-receiving-kakao.md (맨 위 사용자 답 Q1~Q4·T1~T8 → R1~R20, §8 연동 기준).
 * 반출(lib/withdrawal/config.ts)·출고 준비(lib/shipmentPrep.ts) 상수와 섞지 말 것 — 입고 보고는 이 파일 값만 씀.
 */

/**
 * 카톡방 이름(R10 · 사용자 답 Q3) — 느낌표 뒤 띄어쓰기 **있음**(일반 공백 0x20 두 칸, NFC 한글 2자).
 * 출고 '! IT 출고'·반출 '! IT 반출' 과 앞 5바이트(21 20 49 54 20)가 같은 모양. 글자가 하나라도 다르면 봇이 못 보냄.
 */
export const RECEIVING_KAKAO_ROOM = '! IT 입고';

/**
 * 끄는 스위치(R11 — 시험 모드 없음). 처음부터 켬(사용자 답 Q3: 봇 초대함).
 * false 면 화면 체크 상자 숨김 + 서버가 보고 줄을 만들지 않고 outbox 도 안 부름(사진 올리기도 거절).
 */
export const RECEIVING_KAKAO_ENABLED = true; // 2026-12-02 사용자 답 Q3("초대했어요")

/** 보고 하나 기기(입고 대장 줄) 최대(R18) — 표 검사 it_receiving_reports_receiving_ids_count(1~50)와 같이 */
export const RECEIVING_REPORT_MAX_UNITS = 50;

/** 사진(R12) — 저장소 = 기존 공개 버킷 prep-photos 의 receiving/<보고 id>/ 폴더(출고 `<일정 uuid>/`·반출 `withdrawal/<id>/` 와 안 겹침) */
export const RECEIVING_BUCKET = 'prep-photos';
export const RECEIVING_PHOTO_FOLDER = 'receiving';
/** 한 장 상한(줄인 뒤 JPEG 바이트) */
export const RECEIVING_PHOTO_MAX_BYTES = 2 * 1024 * 1024;
/** 보고 하나 사진 상한 */
export const RECEIVING_PHOTO_MAX_COUNT = 40;

/** 작성자 글자 상한(R18 — 필수) · 특이사항 상한(선택) */
export const RECEIVING_AUTHOR_MAX = 50;
export const RECEIVING_NOTE_MAX = 300;

/** 화면 "📨 입고 보고" 상자 — 최근 며칠(R19, 오늘 포함 한국 날짜) */
export const RECEIVING_REPORT_LIST_DAYS = 14;
