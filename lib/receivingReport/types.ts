/**
 * 입고 보고 카톡('! IT 입고') — 화면·서버 공용 타입(값 없음). 서버 액션 결과 모양도 여기('use server' 파일엔 async 함수만).
 * 설계 docs/tasks/2026-12-02-receiving-kakao.md §3·T6·§8 A.
 * 액션 응답·목록·앨범에는 기기 사본(units — 요청자 이름)·카톡 글 전문을 싣지 않음(T7·§8 A) — 글은 getReceivingReportMessage 로 한 건씩.
 */

/**
 * 카톡 상태(줄의 sent_at·kakao_error 로만 계산 — message.ts receivingKakaoState)
 * - sent      : 넣음
 * - uncertain : 넣었는지 모름(시간 초과·끊김·5xx·처리 중 끊김·되돌림 실패) → 카톡방 보고 [확인함]만(🔁 없음)
 * - failed    : 확실히 안 감(되돌림) → 🔁 다시 보내기
 * - pending   : 아직 안 보냄 → 🔁 다시 보내기
 */
export type ReceivingKakaoState = 'sent' | 'uncertain' | 'failed' | 'pending';

/** 사진 한 장 — path = 'receiving/<보고 id>/<13자리 시각>-<16진 12>.jpg'(서버가 정함) */
export type ReceivingReportPhoto = { path: string; url: string; at: string };

/**
 * 보낼 때의 기기 사본 한 줄(표 units 칸 — T6). 입고 대장 줄을 나중에 지워도 글·앨범은 그대로.
 * 매입가·구매 링크·비고(notes)·연락처 없음. requester·requestDate 는 구매입고(구매입고예정) 줄만 값, 아니면 ''.
 */
export type ReceivingReportUnit = {
  receivingId: string;
  /** 입고 대장 kind 원문('구매입고예정' | '렌탈입고예정' | '수리입고예정') */
  kind: string;
  category: string;
  brand: string;
  model: string;
  /** 기타주변기기의 AUTO- 번호도 사본엔 그대로(글에는 안 나옴 — message.ts) */
  assetId: string;
  serial: string;
  location: string;
  /** 구매 = 발주처, 렌탈 = 회수 업체, 수리 = 수리처 */
  vendor: string;
  quantity: number;
  /** T4 정리 뒤 요청자(manager) — 구매입고 줄만, 비면 '' */
  requester: string;
  /** 'YYYY-MM-DD' 한국 날짜(created_at) — 구매입고 줄만, 아니면 '' */
  requestDate: string;
};

/** 액션이 화면에 돌려주는 보고 한 건(좁게 — units·message·note 없음) */
export type ReceivingReportView = {
  id: string;
  /** 보고한 날 'YYYY-MM-DD'(한국) */
  reportDate: string;
  receivingIds: string[];
  unitCount: number;
  photoCount: number;
  author: string;
  kakao: ReceivingKakaoState;
  /** 쉬운 말 이유(키·원문 없음) — 성공이면 '' */
  kakaoError: string;
  /** DB 가 준 문자열 그대로([확인함] 의 expectedSentAt 로 다시 보냄 — Date 로 바꾸지 말 것) */
  sentAt: string | null;
  createdAt: string;
};

/** 목록(최근 14일) 한 줄 — 칸 좁게(R19 · units·message·photos 원문 안 읽음) */
export type ReceivingReportListItem = {
  id: string;
  reportDate: string;
  /** 이 보고에 든 입고 대장 줄 — 표의 📨 표시용 */
  receivingIds: string[];
  unitCount: number;
  /** 사진이 1장 이상(앨범 단추를 보일지) — 첫 사진 경로만 읽어 판단 */
  hasPhotos: boolean;
  author: string;
  kakao: ReceivingKakaoState;
  kakaoError: string;
  sentAt: string | null;
  createdAt: string;
};

/** 보고에서 뺀 입고 대장 줄(id) — 화면이 표의 줄과 맞춰 보여 줌 */
export type ReceivingSkipped = {
  /** 이미 다른 보고(보냄·안 보냄·처리 중 모두)에 든 줄 — 그 보고의 🔁 로만(R7) */
  alreadyReported: string[];
  /** 입고완료가 아닌 줄(입고대기·취소) */
  notCompleted: string[];
  /** 입고 대장에 없는 줄(지워짐) */
  notFound: string[];
};

/** 실패 공통 */
export type ReceivingReportFail = {
  ok: false;
  /** 사람이 읽는 쉬운 말(값·원문·details 없음) */
  error: string;
  /** 표가 아직 없음(42P01/PGRST205 — SQL 먼저). 입고완료는 막지 않음(R20) */
  missingTable?: true;
  /** 스위치 꺼짐(RECEIVING_KAKAO_ENABLED = false) */
  disabled?: true;
  notFound?: true;
};

/** sendReceivingReport 실패 — 다 빠져서 거절이면 skipped 도 */
export type ReceivingSendFail = ReceivingReportFail & { skipped?: ReceivingSkipped };

/** newReceivingReportId 성공 — 창을 열 때 받은 id 로 사진을 올리고 보냄 */
export type ReceivingReportIdOk = { ok: true; id: string; maxPhotos: number; maxUnits: number };

/** retryReceivingKakao·confirmReceivingKakao 성공 */
export type ReceivingKakaoActionOk = {
  ok: true;
  report: ReceivingReportView;
  kakao: ReceivingKakaoState;
  kakaoMessage?: string;
};

/** findUnreportedReceivingIds 성공 — eligible = 입고완료이고 아직 어느 보고에도 안 든 줄(고른 순서) */
export type ReceivingUnreportedOk = { ok: true; eligible: string[]; skipped: ReceivingSkipped };

/** sendReceivingReport 성공 */
export type ReceivingSendOk = {
  ok: true;
  /** 같은 id 로 이미 저장돼 있었음(두 번 누름) — 카톡은 새로 안 감, 지금 상태만 */
  alreadySaved: boolean;
  report: ReceivingReportView;
  kakao: ReceivingKakaoState;
  /** 카톡이 안 갔거나 확인이 필요할 때의 안내(보냄이면 없음) */
  kakaoMessage?: string;
  /** 보고에서 뺀 줄(alreadySaved 면 비어 있음) */
  skipped: ReceivingSkipped;
  /** 그 밖 알림(뺀 줄 요약·사진 장수 초과 등) */
  warnings?: string[];
};
