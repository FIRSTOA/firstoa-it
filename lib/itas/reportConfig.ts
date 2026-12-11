/**
 * ITAS 처리 사진·카톡 처리 보고 — 스위치·한도·이름(순수 상수, 값 import 없음 — 화면도 읽음, 비밀 없음).
 * 설계 docs/tasks/2026-12-11-itas-ai-guide-photos.md(맨 위 사용자 답 QA4·QA7 → N20~N36 → §5).
 * 반출·입고·출고 준비 카톡 상수와 섞지 말 것 — ITAS 처리 보고는 이 파일 값만 씀.
 */

/**
 * 카톡방 이름(QA7 — 사용자가 다시 적은 글자: 세로줄 없음, `it접수` 붙임, `접수`와 `as` 사이 일반 공백 한 칸, 소문자, 끝 공백 없음).
 * **방 이름 글자는 저장소에서 이 줄 하나에만**(K2·K15 — 다른 파일·주석에 옮겨 적지 말 것). 한 글자만 달라도 봇이 못 보냄.
 * 켜기 전에(ITAS_REPORT_KAKAO_ENABLED) 사용자와 끝 공백·봇 초대를 다시 확인(N31).
 */
export const ITAS_REPORT_KAKAO_ROOM = '신)it접수 as';

/**
 * 끄는 스위치(N31). 첫 배포 = false(미리 보기 + [📋 보고 글 복사]만 — 보고 줄 insert 0 · outbox 0, K6).
 * **2026-12-11 켬** — 사용자 승인("사용자가 난데") + 봇 초대 확인 + integration-rules 뒤, 첫 1건은 사용자와 방을 같이 보며.
 * 비상 끄기 = 이 줄을 false 로(보내기·다시 보내기만 막힘 — 미리 보기·복사·[확인함]·사진은 그대로).
 * 사진 올리기·지우기·공개 앨범은 이 스위치와 상관없이 됨(복사한 글의 앨범 링크가 열려야 해서).
 */
export const ITAS_REPORT_KAKAO_ENABLED: boolean = true;

/** 사진(N20) — 기존 공개 버킷 prep-photos 의 itas/<앨범 id>/ 폴더(출고 `<일정 uuid>/`·반출 `withdrawal/`·입고 `receiving/` 와 안 겹침) */
export const ITAS_PHOTO_BUCKET = 'prep-photos';
export const ITAS_PHOTO_FOLDER = 'itas';
/** 한 장 상한(화면이 1600px·0.8 로 줄인 뒤 JPEG 바이트) */
export const ITAS_PHOTO_MAX_BYTES = 2 * 1024 * 1024;
/** 처리 전·처리 후 각각 상한 — DB 검사 photo_before·photo_after 0~15 와 같이 */
export const ITAS_PHOTO_MAX_PER_KIND = 15;
/** 보고 한 줄의 사진 경로 상한 — DB 검사 photo_paths 길이 ≤30 과 같이(15 + 15) */
export const ITAS_REPORT_PHOTO_PATHS_MAX = ITAS_PHOTO_MAX_PER_KIND * 2;

/** 접수당 보고(카톡) 최대 — DB 검사 seq 1~20 과 같이 */
export const ITAS_REPORT_MAX_PER_TICKET = 20;
/** 카톡 글 상한(코드포인트) — DB 검사 message 1~2000 보다 좁게 */
export const ITAS_REPORT_MESSAGE_MAX = 1500;
/** 화면이 보낸 seenMessage 상한(K20 — 비교에만 씀) */
export const ITAS_REPORT_SEEN_MAX = 2000;
/** 보낸 사람·확인한 사람·앨범 만든 사람 이름 상한 — DB 검사 ≤20 과 같이 */
export const ITAS_REPORT_BY_MAX = 20;

export type ItasPhotoKind = 'before' | 'after';
