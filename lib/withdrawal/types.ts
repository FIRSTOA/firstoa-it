/**
 * 반출(회수) 기기 보고 — 모양(타입)만. import 없음(브라우저·서버·Node 시험 어디서나).
 * 설계 docs/tasks/2026-11-30-it-withdrawal-report.md (맨 위 "사용자 답" → W1~W31 → "데이터실 보충"이 우선),
 * 표 supabase/withdrawal_schema.sql(칸 이름·검사는 그 파일이 기준).
 *
 * - 보고 하나 = 한 업체 한 번 회수(기기 1~50대). 보내기 = INSERT 한 줄(반쯤 저장 없음, W8).
 * - 임대리스트 기록에는 키맨 이름·전화를 담지 않음(W30) — RentalRecord 칸이 전부.
 */

/** 기기 품목(IT재고 탭 이름 그대로 — W3, 사용자 답 Q1) */
export type WithdrawalCategory = '데스크탑' | '노트북' | '모니터';

/** 사진 한 장 — path 는 늘 'withdrawal/<보고 id>/<시각>-<난수>.jpg'(서버가 정함) */
export type WithdrawalPhoto = { path: string; url: string; at: string };

/** 임대리스트 기록을 어디서 읽었나 — works 실시간 / it_rental_list 사본(works 를 못 읽었을 때, W4) */
export type RentalSource = 'works' | 'rental_copy';

/** 임대리스트 기록 한 건(찾기 응답·기기 match 사본 공통) — W30 칸만(키맨 이름·전화 없음) */
export type RentalRecord = {
  /** works assets.id = it_rental_list.sheet_row */
  rentalRow: number;
  /** 순번(works classification_number) */
  seq: string;
  /** 업체(거래처명 — 상호 전체) */
  vendor: string;
  /** 현장(부서명/현장명) */
  site: string;
  /** 지역(works manager 칸 — 값은 담당지역 수도권A 등. 사람 이름 아님) */
  region: string;
  /** 임대여부(임대중/임대종료 등) */
  status: string;
  /** 'YYYY-MM-DD'(못 읽으면 원문) */
  contractDate: string;
  endDate: string;
  /** 품목 원문(works item_category) */
  item: string;
  /** 제조사 */
  maker: string;
  /** 모델명 */
  model: string;
  /** 자산번호(works asset_code — 비어 있을 수 있음) */
  assetCode: string;
  /** S/N(works device_sn) */
  serial: string;
};

/** 어떻게 찾았나 — 자산번호 같음 / S/N 같음(대소문자·앞뒤 공백만 무시) / S/N 표기 차이 무시(serialKey) */
export type RentalMatchedBy = 'assetId' | 'serial' | 'serialKey';

/** 찾기 후보 한 건 */
export type RentalCandidate = RentalRecord & {
  /** 품목 판정(lib/rentals/spec.ts rentalItemToCategory) — 데스크탑·노트북·모니터가 아니면 '' */
  category: WithdrawalCategory | '';
  /** category 가 데스크탑·노트북·모니터일 때만 true — false 면 화면은 흐리게, 고를 수 없음(W3) */
  selectable: boolean;
  matchedBy: RentalMatchedBy;
};

/**
 * 임대리스트 찾기 결과(POST /api/withdrawal/lookup).
 * - found: 후보 1건 이상(임대중 먼저 → 계약일 최근 먼저, 최대 20건)
 * - none : 정말 없음(works — 또는 works 를 못 읽어 사본 — 를 끝까지 봄)
 * - input: 찾지 않음(자산번호·S/N 둘 다 비었거나, S/N 이 짧음 등) — 화면은 message 만
 * - error: 못 찾았는지 알 수 없음(works·사본 둘 다 실패 등). **none 으로 보지 말 것** — "다시 찾기", 보내기 막음
 * warning: 사본 기준일 때 주황 띠 문구(사본은 사람이 "대조→반영"을 눌러야 갱신돼 늦을 수 있음)
 * note   : none 인데 S/N 이 짧아 자산번호로만 찾았을 때 안내
 */
export type RentalLookupResult =
  | { state: 'found'; source: RentalSource; candidates: RentalCandidate[]; warning?: string }
  | { state: 'none'; source: RentalSource; warning?: string; note?: string }
  | { state: 'input'; message: string }
  | { state: 'error'; error: string };

/** 기기에 붙은 임대리스트 기록 사본(보낼 때 서버가 다시 읽은 값) */
export type WithdrawalUnitMatch =
  | ({ state: 'matched'; source: RentalSource; checkedAt: string } & RentalRecord)
  | { state: 'not_in_list'; checkedAt: string };

/** 저장된 기기 한 대(표 units 칸의 한 항목) */
export type WithdrawalUnit = {
  /** 서버가 만들고 안 바뀜(재고 결과·고친 기록이 이것으로 가리킴) */
  key: string;
  category: WithdrawalCategory;
  model: string;
  /** 대문자 */
  assetId: string;
  serial: string;
  broken: boolean;
  match: WithdrawalUnitMatch;
  /** ③ IT재고 회수 입고 대상인지(①에선 저장만 — IT재고 코드 없음) */
  stock: { want: boolean };
};

/** 화면 → 서버: 기기 한 대 */
export type WithdrawalUnitDraft = {
  category: WithdrawalCategory;
  model: string;
  assetId: string;
  serial: string;
  broken: boolean;
  /** `이 기록이 맞아요` 로 고른 기록(RentalCandidate.rentalRow). 고르지 않았으면 null */
  rentalRow: number | null;
  /** ☐ 임대리스트에 없는 기기예요 — rentalRow 가 null 일 때만 봄(둘 다 있으면 rentalRow 우선) */
  notInList: boolean;
  /** ③ 재고에 넣기(빼면 true) */
  stockWant?: boolean;
};

/** 화면 → 서버: 보내기 내용. 시험 여부는 서버가 정함(화면 값은 받지 않음 — W11) */
export type WithdrawalDraft = {
  /** 회수일 'YYYY-MM-DD'(빼면 오늘 — 한국 날짜) */
  reportDate?: string;
  company: string;
  companyFull: string;
  region: string;
  leaseNo: string;
  requester: string;
  reason: string;
  author: string;
  units: WithdrawalUnitDraft[];
  /**
   * 보낼 사진 경로(보여 준 순서). 빼면 저장소 withdrawal/<id>/ 에 있는 사진 전부(올린 순서).
   * 넣으면 서버가 저장소 목록에 있는 경로인지 확인 — 하나라도 없으면 거절(사진 목록이 바뀜).
   */
  photoPaths?: string[];
};

/**
 * 카톡 상태(줄에서 계산 — lib/withdrawal/message.ts withdrawalKakaoState)
 * - test     : 시험 보고(카톡 안 감, 다시 보내기 불가)
 * - sent     : 카톡 넣음
 * - uncertain: '보냄'으로 차지했지만 넣었는지 확실하지 않음(시간 초과·연결 끊김·되돌림 실패) → 사람이 카톡방 확인
 *              (안 왔으면 📋 글 복사로 직접 보내고 ackWithdrawalKakaoCheck 로 표시 지움). 🔁 다시 보내기는 안 됨(두 번 갈 수 있어서)
 * - failed   : 카톡 요청이 확실히 거절됨 → 🔁 카톡 다시 보내기 / 📋 글 복사
 * - pending  : 아직 보내지 않음(저장 직후 끊김 등) → 🔁 카톡 다시 보내기
 */
export type WithdrawalKakaoState = 'test' | 'sent' | 'uncertain' | 'failed' | 'pending';

/** ③ 재고 결과(①은 읽기만 — 늘 빈 값) */
export type WithdrawalStockIssue = {
  reason: 'not_found' | 'no_asset_id' | 'conflict' | 'skipped' | 'error';
  message: string;
  at: string;
  currentLocation?: string;
  sheetAssetId?: string;
};

/** ④ 고친 기록(값 없음) */
export type WithdrawalEdit = { at: string; by: string; fields: string[] };

/** 저장된 보고(상세 화면) */
export type WithdrawalReport = {
  id: string;
  reportDate: string;
  company: string;
  companyFull: string;
  region: string;
  leaseNo: string;
  requester: string;
  requesterCheck: '' | 'ok' | 'unavailable';
  reason: string;
  author: string;
  units: WithdrawalUnit[];
  photos: WithdrawalPhoto[];
  /** 카톡 글 전문(서버가 만듦 — 📋 글 복사는 이 값) */
  message: string;
  isTest: boolean;
  sentAt: string | null;
  /** 마지막 카톡 실패 이유(짧은 문구 + HTTP 상태/코드만). 성공하면 '' */
  kakaoError: string;
  kakaoTriedAt: string | null;
  /** 계산값(위 WithdrawalKakaoState) */
  kakao: WithdrawalKakaoState;
  stockApplied: string[];
  stockIssues: Record<string, WithdrawalStockIssue>;
  stockStartedAt: string | null;
  receivingLinks: Record<string, { receivingId: string; at: string }>;
  prepEventId: string | null;
  edits: WithdrawalEdit[];
  createdAt: string;
  /** DB 가 준 문자열 그대로(④ 동시 수정 비교용 — Date 로 바꾸지 말 것) */
  updatedAt: string;
};

/** 목록 한 줄(상세보다 가벼움 — 카톡 글·사진 주소 없음) */
export type WithdrawalListItem = {
  id: string;
  reportDate: string;
  company: string;
  companyFull: string;
  region: string;
  requester: string;
  author: string;
  reason: string;
  unitCount: number;
  /** 기기 자산번호(빈 것 빼고, 넣은 순서 — 화면은 앞 2개) */
  assetIds: string[];
  /** 품목별 대수 */
  categoryCounts: Partial<Record<WithdrawalCategory, number>>;
  notInListCount: number;
  brokenCount: number;
  photoCount: number;
  isTest: boolean;
  kakao: WithdrawalKakaoState;
  kakaoError: string;
  sentAt: string | null;
  /** ③ 재고에 넣기로 한 대수 / 넣은 대수 / 못 넣은 이유가 있는 대수 */
  stockWantCount: number;
  stockAppliedCount: number;
  stockIssueCount: number;
  createdAt: string;
  updatedAt: string;
};

/** 서버가 다시 확인했더니 화면이 고른 기록과 맞지 않음 → 저장 안 함, 화면이 그 기기를 다시 고르게 */
export type WithdrawalRecheck = {
  /** draft.units 의 순서(0부터) */
  index: number;
  reason: 'record_gone' | 'asset_differs' | 'serial_differs' | 'no_common' | 'not_selectable';
  message: string;
  /** 지금 임대리스트 기록(있으면 — W30 칸만) */
  record?: RentalRecord & { category: WithdrawalCategory | ''; selectable: boolean };
};

/** 서버 액션 실패 공통 */
export type WithdrawalFail = {
  ok: false;
  /** 쉬운 말 한두 줄(오류 원문·행 값 없음 — code 만) */
  error: string;
  /** 표가 아직 없음(supabase/withdrawal_schema.sql 실행 전 — 42P01/PGRST205 만) → 화면은 "SQL 먼저" 안내 */
  missingTable?: true;
  /** 그 id 의 보고가 없음 */
  notFound?: true;
};

/** submitWithdrawalReport 실패 — 입력 잘못(badUnits)·다시 매칭 필요(needRecheck)는 저장 안 함 */
export type WithdrawalSubmitFail = WithdrawalFail & {
  badUnits?: { index: number; message: string }[];
  needRecheck?: WithdrawalRecheck[];
};

/** submitWithdrawalReport 성공(저장됨). 카톡은 kakao 로 따로 */
export type WithdrawalSubmitOk = {
  ok: true;
  saved: true;
  /** 같은 id 로 이미 저장돼 있었음(두 번 누름 — 23505). 이번 요청은 아무것도 안 씀 */
  alreadySaved: boolean;
  kakao: WithdrawalKakaoState;
  /** 카톡이 sent/test 가 아닐 때 쉬운 말 안내 */
  kakaoMessage?: string;
  /** 저장된 카톡 글(📋 글 복사) */
  message: string;
  /** ③ 응답 뒤 재고에 넣을 대수(①은 늘 0) */
  stockPending: number;
  /** 매칭을 사본 기준으로 다시 확인했을 때 주황 띠 문구 */
  warning?: string;
  report: WithdrawalReport;
};

/** retryWithdrawalKakao 결과 — ok:true 여도 kakao 를 볼 것(failed·uncertain 이면 kakaoMessage) */
export type WithdrawalKakaoRetryOk = {
  ok: true;
  kakao: WithdrawalKakaoState;
  kakaoMessage?: string;
  report: WithdrawalReport;
};
