/**
 * 반출(회수) 기기 보고 — 모양(타입)만. import 없음(브라우저·서버·Node 시험 어디서나 — 타입 자리 `import('./returnProgress')` 하나는 지워지는 타입).
 * 설계 docs/tasks/2026-11-30-it-withdrawal-report.md (맨 위 "사용자 답" → W1~W31 → "데이터실 보충"이 우선),
 * 표 supabase/withdrawal_schema.sql(칸 이름·검사는 그 파일이 기준).
 * + 2026-12-01 "영업 철수·교체 확인서 먼저" docs/tasks/2026-12-01-withdrawal-pull-confirm.md(P1~P28, §5-2·§5-3) — 이 파일 맨 아래 절.
 *
 * - 보고 하나 = 한 업체 한 번 회수(기기 1~50대). 보내기 = INSERT 한 줄(반쯤 저장 없음, W8).
 * - 임대리스트 기록에는 키맨 이름·전화를 담지 않음(W30) — RentalRecord 칸이 전부.
 * - 영업 확인서 모양(ReturnConfirm·ConfirmLine)에는 연락처·임대료·주소 칸이 **없음**(P4) — 서버 응답·저장 사본도 이 칸이 전부.
 */

/** 기기 품목(IT재고 탭 이름 그대로 — W3, 사용자 답 Q1) */
export type WithdrawalCategory = '데스크탑' | '노트북' | '모니터' | '빔프로젝트' | '기타주변기기';

/**
 * (2026-12-24 보낸 뒤 사진 더 올리기 — docs/tasks/2026-12-24-withdrawal-add-photos-after-send.md §2)
 * 그 사진이 **몇 번째 알림**으로 카톡에 알려졌는지와 그 상태. SQL 0 — photos jsonb 원소에 묻어감(칸 검사는 배열인지만 봄).
 * sending 이 2분 넘게 그대로면 uncertain 처럼 다룸(끊긴 것). why 는 짧은 까닭(HTTP 500·시간 초과 — 값·업체명 금지).
 */
export type WithdrawalPhotoNoticeState = 'sending' | 'sent' | 'uncertain';
export type WithdrawalPhotoNotice = { round: number; state: WithdrawalPhotoNoticeState; at: string; why?: string };

/**
 * 사진 한 장 — path 는 늘 'withdrawal/<보고 id>/<시각>-<난수>.jpg'(서버가 정함).
 * (2026-12-24) addedAt = **보낸 뒤 더 넣은 사진**(ISO). 원래 보고와 같이 간 사진에는 **없음** — 그래서 둘이 구분됨.
 * **공개 앨범(/album)에는 path·url·at 세 칸만 나감**(lib/withdrawal/album.ts 가 적어 옮겨 담음 — 두 칸을 거기로 흘리지 말 것).
 */
export type WithdrawalPhoto = { path: string; url: string; at: string; addedAt?: string; notice?: WithdrawalPhotoNotice };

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

/**
 * 기기에 붙은 임대리스트 기록 사본(보낼 때 서버가 다시 읽은 값)
 * - matched     : 기록과 이음. via = 'direct'(사람이 `이 기록이 맞아요` — 빠지면 direct, 옛 보고) /
 *                 'confirm_seq'(확인서 줄 기기 — 서버가 순번으로 붙임, P13). differs = 순번으로 붙인 기록과 실제 번호가 다름(철수 줄만, 막지 않음 — 주황)
 * - not_in_list : ☐ "임대리스트(·확인서) 어디에도 없는 기기" 체크
 * - confirm_only: 확인서 줄로 이었는데 순번으로 임대리스트 기록을 못 찾음(none)·못 읽음(error) — 막지 않음, 상세 "임대리스트 기록 없이(확인서 기준)"(P13)
 */
export type WithdrawalUnitMatch =
  | ({
      state: 'matched';
      source: RentalSource;
      checkedAt: string;
      via?: 'direct' | 'confirm_seq' | 'photo_auto';
      differs?: ConfirmDiffField[];
    } & RentalRecord)
  | { state: 'not_in_list'; checkedAt: string }
  | { state: 'confirm_only'; reason: 'none' | 'error'; checkedAt: string };

/** 기기 상태(P14) — 고장·파손 = broken: true(③ 재고는 수리대기 — ③ 때 다시 확인) */
export type WithdrawalCondition = '정상' | '고장' | '파손';

/**
 * 저장된 기기 한 대(표 units 칸의 한 항목).
 * 확인서 칸(confirmLine 이하 5칸, 2026-12-01 P18)은 **옛 보고(블록 C 전·확인서 없음)엔 없음** → 읽을 때 기본값:
 * condition = unitCondition(u)(confirmMatch.ts — 없으면 broken 이면 '고장' 아니면 '정상'), accessories = [], note = ''.
 */
export type WithdrawalUnit = {
  /** 서버가 만들고 안 바뀜(재고 결과·고친 기록이 이것으로 가리킴) */
  key: string;
  category: WithdrawalCategory;
  model: string;
  /** 대문자 */
  assetId: string;
  serial: string;
  /** = condition 이 '정상'이 아님(옛 보고·③ 재고·목록 숫자가 이 칸을 읽음 — 지우지 않음) */
  broken: boolean;
  match: WithdrawalUnitMatch;
  /**
   * ③ IT재고 회수 입고 — want = 재고에 넣을지, location = 넣을 위치(서버가 stockRules.checkStockLocation 으로 검사한 값).
   * location 이 없으면(옛 보고·카톡만 켜진 사이 보고) 넣을 때 그 순간 상태로 기본값(defaultStockLocation) — 모니터 정상은 기본값이 없어 issue need_location.
   * (2026-12-01 docs/tasks/2026-12-01-withdrawal-go-live-stock.md S5 — SQL 없음, units jsonb 안)
   */
  stock: { want: boolean; location?: string };
  /** 이 기기가 들어온 확인서 줄(확인서 밖 기기·옛 보고는 없음) */
  confirmLine?: ConfirmLineRef;
  /** 실제 자산번호·S/N 이 그 줄 값과 다른데 사람이 ☑ 확인함(P11) */
  lineAck?: boolean;
  condition?: WithdrawalCondition;
  /** 부속품(품목별 목록 WITHDRAWAL_ACCESSORIES 안의 이름만 — 서버가 거름) */
  accessories?: string[];
  /** 기기 메모(WITHDRAWAL_UNIT_NOTE_MAX 자까지) */
  note?: string;
};

/** 화면 → 서버: 기기 한 대 */
export type WithdrawalUnitDraft = {
  category: WithdrawalCategory;
  model: string;
  /** 실제 자산번호(확인서 값이 있으면 화면이 미리 채움 — 고칠 수 있음) */
  assetId: string;
  /** 실제 S/N */
  serial: string;
  /** 옛 화면용 — condition 이 있으면 서버는 condition 만 봄(broken = condition ≠ '정상') */
  broken: boolean;
  /**
   * `이 기록이 맞아요` 로 고른 기록(RentalCandidate.rentalRow). 고르지 않았으면 null.
   * confirmLine 이 있으면 안 봄(서버가 순번으로 붙임 — P12·P13).
   */
  rentalRow: number | null;
  /** (2026-12-02 L18) 사진으로 저절로 이은 기록 — 서버는 match.via='photo_auto' 로 적기만 함(재확인은 그대로, 이 값을 믿지 않음) */
  autoLinked?: boolean;
  /** ☐ 임대리스트(·확인서) 어디에도 없는 기기 — confirmLine·rentalRow 가 둘 다 없을 때만 봄 */
  notInList: boolean;
  /** ③ 재고에 넣기(빼면 true) — false = `재고 안 바꿈` */
  stockWant?: boolean;
  /**
   * ③ 재고 위치(2026-12-01 S1·사용자 답) — 데스크탑·노트북은 '오버홀대기'·'수리대기' 칩만, 모니터는 정상이면 선반 위치 필수(예 A1)·고장/파손은 기본 '수리대기'.
   * 비면 서버가 상태로 기본값(모니터 정상은 기본값 없음 → stockWant 가 false 가 아니면 거절). 서버는 화면 값을 그대로 쓰지 않고 다시 검사함.
   */
  stockLocation?: string;
  /** 화면 전용 — 사람이 위치를 직접 고름(그 뒤엔 상태를 바꿔도 위치가 안 따라감). 서버는 안 읽음 */
  locationTouched?: boolean;
  // ── 2026-12-01 확인서 칸(§5-3) — 옛 화면은 안 보냄(서버 기본값: 줄 없음·확인 안 함·broken 으로 상태·부속품 없음·메모 '') ──
  /** 이 기기가 들어온 확인서 줄(draft.confirmIds 안의 확인서여야 함) */
  confirmLine?: ConfirmLineRef | null;
  /** 줄 값과 다른데 ☑ 확인 — 다른데 없으면 서버가 badUnits(P11) */
  lineAck?: boolean;
  condition?: WithdrawalCondition;
  accessories?: string[];
  note?: string;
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
  // ── 2026-12-01 확인서 칸(§5-3) — 옛 화면은 안 보냄(= 확인서 없는 보고). 확인서 사본·글은 서버가 만듦(화면 값 안 믿음) ──
  /** 고른 확인서 id(최대 WITHDRAWAL_CONFIRM_MAX, WITHDRAWAL_CONFIRM_ID_PATTERN 꼴) */
  confirmIds?: string[];
  /** 고른 확인서의 IT 줄 중 이 보고에 안 들어온 줄 — 줄마다 이유(P16). 이미 보낸 보고에 들어온 줄은 안 적어도 됨 */
  missing?: MissingUnit[];
  /** 보고 전체 특이사항(WITHDRAWAL_NOTE_MAX 자까지) */
  note?: string;
  /**
   * (2026-12-02 보낸 보고 취소·다시 쓰기 — docs/tasks/2026-12-02-withdrawal-edit-sent.md V11) 이 보고가 대신하는 **취소된** 보고 id.
   * 서버가 옛 보고를 다시 읽어 취소됨·시험 아님·다른 대신 보고 없음을 확인한 뒤에만 replaces_id 로 저장 + 카톡 맨 위 정정 줄(값은 서버가 옛 줄에서 읽음 — C1).
   * 없으면(옛 화면·보통 보고) 지금과 같음.
   */
  replacesId?: string | null;
  /**
   * (2026-12-23) 위 칸 업체명이 붙인 확인서·이은 임대 기록 업체와 다른데 사람이 '업체가 달라도 맞아요'를 체크함(companyCheck.ts).
   * 다른데 이게 없으면 서버가 거절. 같으면 칸 자체가 없음(예전 본문 그대로).
   */
  companyAck?: boolean;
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

/**
 * ③ 재고 결과 — 기기 열쇠마다 하나(stock_issues 칸). 넣으면 이 칸에서 빠지고 stock_applied 로 감.
 * - not_found  : IT재고에 없음(→ 📦 입고 대장으로 넘기기)
 * - no_asset_id: S/N 으로 찾은 IT재고 줄의 자산번호가 빔(앱은 자산번호 칸을 못 씀)
 * - conflict   : 찾은 줄의 자산번호가 보고 자산번호와 다름(sheetAssetId)
 * - skipped    : 지금 위치가 임대중·빈 칸·오버홀대기·수리대기가 아님(currentLocation — 이미 선반·판매 등)
 * - need_location: 모니터 정상인데 위치가 없음(옛 보고) → 상세에서 위치를 적고 🔁
 * - error      : 못 읽음·못 씀·시간 모자람(message 에 쉬운 말)
 */
export type WithdrawalStockIssue = {
  reason: 'not_found' | 'no_asset_id' | 'conflict' | 'skipped' | 'need_location' | 'error';
  message: string;
  at: string;
  currentLocation?: string;
  sheetAssetId?: string;
};

/** ③ getWithdrawalStock 응답 — 상세 "📦 IT재고 반영" 상자가 3초마다(보낸 직후·🔁 직후 90초만) 읽는 작은 값 */
export type WithdrawalStockView = {
  /** 넣은 기기 열쇠 */
  applied: string[];
  /** 기기 열쇠 → 못 넣은 이유 */
  issues: Record<string, WithdrawalStockIssue>;
  /** 마지막으로 재고 넣기를 시작한 때(결과 없는 기기가 5분 지나면 "끊김") */
  startedAt: string | null;
  /** 입고 대장으로 넘긴 기기(열쇠 → 입고 대장 줄 id) */
  receivingLinks: Record<string, { receivingId: string; at: string }>;
  /** DB 가 준 문자열 그대로 */
  updatedAt: string;
};

/**
 * ③ previewWithdrawalStock 한 줄(보내기 전 `📦 IT재고 미리 보기` — 쓰기 없음)
 * - will_apply : 넣을 수 있음(currentLocation → target)
 * - no_change  : 이미 그 위치·같은 비고(또는 `재고 안 바꿈`)
 * - skipped    : 지금 위치가 다른 곳이라 안 바꿀 것(currentLocation)
 * - not_found / no_asset_id / conflict / need_location / error : WithdrawalStockIssue 와 같은 뜻
 * index = 보낸 units 순서(0부터), assetId = 찾은 IT재고 줄의 자산번호(못 찾으면 화면 값), target = 넣을 위치(검사한 값, 없으면 '')
 */
export type WithdrawalStockPreviewRow = {
  index: number;
  assetId: string;
  target: string;
  result: 'will_apply' | 'no_change' | 'skipped' | 'not_found' | 'no_asset_id' | 'conflict' | 'need_location' | 'error';
  currentLocation?: string;
  message: string;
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
  // ── 2026-12-01 블록 C 칸(P18) — 옛 보고·블록 C 전엔 없음(읽을 때 [] · '') ──
  /** 고른 확인서 id */
  confirmIds?: string[];
  /** 보낼 때 서버가 다시 읽은 확인서 **사본**(머리 + IT 줄만 — confirmSnapshot, 연락처·임대료·주소 없음) */
  confirms?: ReturnConfirm[];
  /** 안 들어온 줄 + 이유 */
  missingUnits?: MissingUnit[];
  /** 특이사항 */
  note?: string;
  /** 표에 블록 C 칸이 아직 없어 옛 칸으로 읽음 → 화면 "SQL 블록 C 먼저" 띠 + 확인서 불러오기 끔(§5-1) */
  confirmColumnsMissing?: true;
  /**
   * (2026-12-01 확인서 그림 I11·I22) 사본(confirms[].image)에 붙은 영업 확인서 그림 — 확인서 순서, 장은 p1..pn.
   * store 가 읽을 때 공개 URL 을 만들어 채움(사본엔 경로만). 그림 없는 확인서는 안 들어감. 상세는 `보기`를 누를 때만 이 URL 을 내려받음.
   */
  confirmImages?: WithdrawalConfirmImage[];
  // ── 2026-12-02 블록 D 칸(보낸 보고 취소·다시 쓰기 — docs/tasks/2026-12-02-withdrawal-edit-sent.md V2·V5·V7·V11) ──
  // 블록 D 전(칸 없음)이면 voidedAt null · '' · null + voidColumnsMissing(화면 "SQL 블록 D 먼저" — 취소 단추 대신 안내).
  /** 취소한 때(ISO). null = 살아 있는 보고 */
  voidedAt: string | null;
  /** 취소한 사람(20자) — 살아 있으면 '' */
  voidedBy: string;
  /** 취소 이유 '칩 — 글'(살아 있으면 '') */
  voidReason: string;
  /** 이 보고가 대신하는 취소된 보고 id(대신 쓴 보고만) */
  replacesId: string | null;
  /** 표에 블록 D 칸이 아직 없어 옛 칸으로 읽음 → 취소·다시 쓰기 단추 대신 "SQL 블록 D 먼저" */
  voidColumnsMissing?: true;
  /**
   * 취소된 보고만 — 이 보고를 대신 쓴 보고(취소 안 된 것, 가장 최근 하나). 없으면 null(✍ 다시 쓰기·↩ 되돌리기 가능).
   * 살아 있는 보고는 칸 없음(안 읽음).
   */
  replacement?: WithdrawalReplacementRef | null;
  /** 대신 쓴 보고만(replacesId 있음) — 대신하는 옛 보고 머리. 옛 줄이 없으면 null */
  replaces?: WithdrawalReplacesRef | null;
};

/** 취소된 보고를 대신 쓴 보고(V8·V15) — units 는 "새 보고가 이어받음" 나눔(voidRules.handoverOf)에만 */
export type WithdrawalReplacementRef = {
  id: string;
  reportDate: string;
  company: string;
  isTest: boolean;
  sentAt: string | null;
  units: { category: WithdrawalCategory; assetId: string; serial: string }[];
};

/** 대신 쓴 보고가 가리키는 옛 보고 머리(V11·§5-2 파란 띠) */
export type WithdrawalReplacesRef = {
  id: string;
  reportDate: string;
  company: string;
  /** 옛 보고 기기 수(units.length) — 정정 줄 "(3대)" */
  unitCount: number;
  /** 옛 보고가 지금 취소돼 있음(대신 쓴 보고를 보낸 뒤 옛 보고를 되돌렸으면 false — 보통 true) */
  voided: boolean;
};

/**
 * (V9·V10) `✍ 같은 사진으로 다시 쓰기` 가 돌려주는 미리 채울 칸 — voidRules.carryDraft(순수)가 만듦.
 * 화면은 이것으로 브라우저 기억(draftStorage StoredDraft v2)을 만들어 `/withdrawal/new?id=<newId>&replaces=<replacesId>` 로 감.
 * **임대리스트 기록(chosen)·확인서 줄·확인서 사본·안 들어옴·사진 칩은 안 옮김**(사고 원인이 확인서를 잘못 고른 것 — 다시 고름).
 * 작성자는 비움(화면이 그 기기에 기억된 이름으로 채움).
 */
export type WithdrawalCarryDraft = {
  /** 대신할(취소된) 보고 id — 보내기 draft.replacesId 로 그대로 */
  replacesId: string;
  /** 늘 'pick'(확인서 고르기부터) */
  flow: 'pick';
  /** 취소 이유가 "다른 현장·업체를 잘못 고름"이라 업체·상호 전체·지역·순번을 비웠음 */
  companyCleared: boolean;
  head: {
    reportDate: string;
    company: string;
    companyFull: string;
    region: string;
    leaseNo: string;
    requester: string;
    /** 회수사유 칩(WITHDRAWAL_REASON_CHIPS 중 하나 또는 '') + 글 — 저장된 '칩 — 글'을 나눈 것 */
    reasonChip: string;
    reasonText: string;
    /** 늘 '' — 화면이 기억된 작성자로 */
    author: string;
    note: string;
  };
  units: WithdrawalCarryUnit[];
};

/** 미리 채울 기기 한 대 — 번호·상태·부속품·메모·재고(chosen·confirmLine 없음) */
export type WithdrawalCarryUnit = {
  category: WithdrawalCategory;
  model: string;
  assetId: string;
  serial: string;
  broken: boolean;
  condition: WithdrawalCondition;
  accessories: string[];
  note: string;
  stockWant: boolean;
  /** 저장된 재고 위치(없으면 칸 없음 — 화면이 상태로 기본값) */
  stockLocation?: string;
};

/** (V15) `📦 IT재고 지금 값 보기` 한 기기 — label 은 상자에 그대로 보일 한 줄 */
export type WithdrawalVoidStockNow =
  | { state: 'found'; assetId: string; location: string; history: string; label: string }
  | { state: 'not_found' | 'error'; label: string };

/** 저장된 보고의 확인서 그림 하나(확인서 하나 = 여러 장일 수 있음) — 상세 "📄 확인서 그림 n장 · 보기" */
export type WithdrawalConfirmImage = {
  confirmId: string;
  docNo: string;
  /** '철수' | '교체' (사본 값) */
  type: string;
  /** 캡처 시작 시각(ISO — batch) */
  capturedAt: string;
  pages: { url: string }[];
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
  /**
   * 2026-12-01 목록 칸 `확인서`(번호 · n/m)·칩 [확인서 있음][확인서 없음][안 들어온 기기 있음] — 확인서 없는 보고·블록 C 전은 null/없음.
   * 숫자는 저장된 사본(confirms)·units·missing_units 로만 셈(영업 표 안 읽음).
   */
  confirmSummary?: WithdrawalConfirmSummary | null;
  /** (2026-12-02 V8) 취소한 때 — null = 살아 있음(블록 D 전이면 늘 null). 목록은 기본 숨김·`취소 n` 칩·재고 셈에서 뺌(화면) */
  voidedAt: string | null;
  /** 대신 쓴 보고면 옛 보고 id */
  replacesId: string | null;
  /**
   * (2026-12-03) 이 보고에서 "안 들어옴"이라고 적은 기기 중 **지금도** 안 들어온 수(나중 보고로 들어온 건 빠짐 — 목록 최근 500건 안에서 셈).
   * 시험·취소 보고는 0(셈에서 뺌). confirmSummary.missingCount 는 그 보고 때 기록(그대로).
   */
  unreturnedCount: number;
  /**
   * (2026-12-23) 업체명과 다른 확인서·임대 기록 업체(companyCheck.ts companyOtherLabel 글 — '확인서 R-…(B 업체)'). 같으면 [].
   * 저장된 확인서 사본·기기 칸으로만 셈(추가 읽기 0) — 목록 `업체 다름` 표시.
   */
  companyOthers: string[];
};

/**
 * (2026-12-03) 반출 보고 목록 "미회수 남음" 한 줄 = 지금도 안 들어온 확인서 기기 하나(returnProgress.ts unreturnedLines).
 * 시험·취소 보고 제외, 목록이 읽은 보고(최근 500건) 안에서. 값은 저장된 확인서 사본 — 연락처·임대료 없음.
 */
export type WithdrawalUnreturnedLine = {
  confirmId: string;
  docNo: string;
  type: ReturnConfirmType;
  /** 확인서 상호(사본) */
  company: string;
  /** 사본(그 확인서가 든 가장 늦은 보고)의 줄 열쇠 */
  lineKey: string;
  category: WithdrawalCategory | '';
  item: string;
  model: string;
  assetId: string;
  serial: string;
  /** 마지막으로 "안 들어옴"이라고 적은 보고의 이유 */
  reason: MissingReason;
  text: string;
  reportId: string;
  /** 그 보고의 회수일 'YYYY-MM-DD' */
  reportDate: string;
};

/** 목록 한 줄의 확인서 요약 — "R-… 외 1장 · 3대 중 2대" */
export type WithdrawalConfirmSummary = {
  /** 확인서 번호(docNo, 고른 순서) */
  docNos: string[];
  /** 고른 확인서의 IT 줄 합 */
  total: number;
  /** 이 보고에 들어온 줄 수 */
  inCount: number;
  /** 안 들어옴(이유 적은 줄) 수 */
  missingCount: number;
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
  /** (2026-12-01) 블록 C 칸이 아직 없어 확인서를 고른 보고를 저장 못 함 → 화면 "SQL 블록 C 먼저"(확인서 없이 쓰기는 됨) */
  confirmColumnsMissing?: true;
  /** (2026-12-02) 블록 D 칸이 아직 없어 취소·되돌리기·다시 쓰기·대신 보고 보내기를 못 함 → 화면 "SQL 블록 D 먼저" */
  voidColumnsMissing?: true;
};

/**
 * (2026-12-01 P19) 기기가 가리키던 확인서 줄을 서버가 다시 읽은 확인서에서 지문으로도 못 찾음 → 저장 안 함.
 * 화면은 그 확인서를 다시 불러(mode 'ids') 이 기기만 다시 맞춤. needRecheck 에 WithdrawalRecheck 와 섞여 옴(index·message 는 같은 뜻).
 */
export type WithdrawalConfirmRecheck = {
  /** draft.units 의 순서(0부터) */
  index: number;
  reason: 'confirm_changed';
  message: string;
  /** 화면이 보낸 줄(옛 lineKey) */
  confirmLine: ConfirmLineRef;
};

/**
 * (2026-12-01 P19) 확인서 단위로 못 보냄 — 저장 안 함.
 * - gone      : 그 id 의 확인서가 없음(또는 철수·교체가 아니거나 IT 줄 0) → "그 확인서를 빼 주세요"
 * - deleted   : 영업에서 지움 → 빼고 보내기(확인서 없이) 안내
 * - changed   : 확인서가 바뀌어 화면이 보낸 줄(안 들어옴 이유 등)을 지문으로 못 찾음 → 다시 불러오기
 * - unreadable: 확인서를 못 읽음(우리 DB) → "잠시 뒤"(none 아님 — P20)
 */
export type WithdrawalConfirmProblem = {
  confirmId: string;
  reason: 'gone' | 'deleted' | 'changed' | 'unreadable';
  /** changed 일 때 못 찾은 줄(화면이 보낸 lineKey) */
  lineKeys?: string[];
  message: string;
};

/** submitWithdrawalReport 실패 — 입력 잘못(badUnits)·다시 매칭 필요(needRecheck)는 저장 안 함 */
export type WithdrawalSubmitFail = WithdrawalFail & {
  /** 입력 잘못 — (2026-12-01) 확인서와 다른데 ☑ 확인 없음(P11)·같은 줄에 두 기기·반출 대상 아닌 줄도 여기 */
  badUnits?: { index: number; message: string }[];
  needRecheck?: (WithdrawalRecheck | WithdrawalConfirmRecheck)[];
  /** (2026-12-01) 확인서 단위 문제 */
  confirmProblems?: WithdrawalConfirmProblem[];
  /** (2026-12-01 P16) 안 들어왔는데 이유가 없는 줄(또는 '기타'인데 글이 빔) — remainingLineProblems 와 같은 모양 */
  missingLines?: ConfirmLineProblem[];
  /**
   * (2026-12-02 V11) draft.replacesId 가 받아들여지지 않음(옛 보고가 없음·취소 안 됨·시험·이미 다른 대신 보고가 있음) — 아무것도 안 씀.
   * 화면은 error 를 보여 주고, 옛 보고를 먼저 취소하거나 대신 쓰기를 빼고(새 보고로) 보내게.
   */
  replacesRejected?: true;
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
  /** ③ 응답 뒤 재고에 넣을 대수(시험 보고·재고 스위치 끔·이미 저장됨이면 0) */
  stockPending: number;
  /** 매칭을 사본 기준으로 다시 확인했을 때 주황 띠 문구 */
  warning?: string;
  /**
   * (2026-12-01 P19) 저장은 됐지만 알릴 것 — 이미 다른 보낸 보고에 들어온 줄을 또 "들어옴"으로 보냄(노란 띠, 막지 않음),
   * 순번으로 임대리스트 기록을 못 읽음(confirm_only/error) 등. 쉬운 말 한 줄씩.
   */
  confirmWarnings?: string[];
  report: WithdrawalReport;
};

/** retryWithdrawalKakao 결과 — ok:true 여도 kakao 를 볼 것(failed·uncertain 이면 kakaoMessage) */
export type WithdrawalKakaoRetryOk = {
  ok: true;
  kakao: WithdrawalKakaoState;
  kakaoMessage?: string;
  report: WithdrawalReport;
};

// ═════════════════════════════════════════════════════════════════════════════════════════════
// 2026-12-01 영업 철수·교체 확인서 먼저 — docs/tasks/2026-12-01-withdrawal-pull-confirm.md (사용자 답 Q1~Q4 → P1~P28 → §5-2·§5-3)
// 확인서 원본 = 우리 DB ① it_sales_confirms(영업 가져오기가 받아 둔 것 — 반출 코드는 읽기만, P4·P24).
// 줄 읽기 = lib/withdrawal/confirmLines.ts(P5·P6), 맞추기·상태·검사 = lib/withdrawal/confirmMatch.ts(P10·P11·P16) — 둘 다 순수.
// 브라우저로 가는 모양에는 연락처(contacts·custRequester·siteManager)·임대료(rent)·주소 칸이 없음 — 아래 타입 칸이 전부.
// ═════════════════════════════════════════════════════════════════════════════════════════════

/** 반출 보고가 보는 확인서 종류(P2) — ① type 이 이 둘일 때만. 이전·판매·출고 준비 종류는 안 봄 */
export type ReturnConfirmType = '철수' | '교체';

/** 줄 종류 — 철수 기기 / 교체 전 기기(교체 확인서의 '교체 전') */
export type ConfirmLineKind = 'pull' | 'swap_before';

/**
 * 줄을 원문 어디서 읽었나(P5 — 확인·진단용, 화면은 안 보여 줘도 됨)
 * items = payload.items[](영업 391dfbb — asset·sn·leaseNo) · doc_units = payload.doc.units[] ·
 * replace_before = ① replace_info.before · doc_before = payload.doc.before
 */
export type ConfirmLinesFrom = 'items' | 'doc_units' | 'replace_before' | 'doc_before';

/** 확인서 줄 하나(P5) — 확인서 값(읽기만). 연락처·임대료 없음 */
export type ConfirmLine = {
  /** 줄 열쇠(P6) — 종류 + 순서 + 지문. 같은 원문이면 늘 같음. 순서가 밀려도 findLineByKey 가 지문으로 찾음 */
  lineKey: string;
  kind: ConfirmLineKind;
  /** 품목 원문(영업 값 — 예: 노트북, 복합기) */
  item: string;
  model: string;
  maker: string;
  /** 자산번호(대문자, 빈 값 가능 — 영업이 모를 때가 많음) */
  assetId: string;
  /** S/N(원문, 빈 값 가능) */
  serial: string;
  /** 순번(숫자 토막 하나 — 줄 leaseNo/no → 없으면 확인서 leaseNo, 토막이 여럿이면 '') */
  seq: string;
  /** 품목 판정(rentalItemToCategory — 서버가 넘겨 줌). 데스크탑·노트북·모니터가 아니면 '' */
  category: WithdrawalCategory | '';
  /** category 가 있을 때만 true — false(복합기 등)는 회색 "반출 보고 대상 아님"(P3) */
  selectable: boolean;
};

/** 기기 → 확인서 줄 가리키기 */
export type ConfirmLineRef = { confirmId: string; lineKey: string };

/** 실제 값 ↔ 확인서 줄 값이 둘 다 있고 다른 칸(P11) — 자산번호(대소문자 무시) / S/N(serialKey) */
export type ConfirmDiffField = 'assetId' | 'serial';

/**
 * 확인서 한 장(§5-2 confirms[] 의 한 항목). 서버 응답(ReturnConfirmView)의 바탕이자 보낼 때 저장하는 **사본** 모양.
 * 저장 사본(confirmSnapshot)은 lines 를 IT 줄(selectable)만 남김 — otherLineCount 는 그대로.
 */
export type ReturnConfirm = {
  /** ① id(영업 확인서 id — 16자 영문숫자, WITHDRAWAL_CONFIRM_ID_PATTERN) */
  id: string;
  /** 영업 번호(R-000000-01 철수 · C-000000-01 교체 꼴) */
  docNo: string;
  type: ReturnConfirmType;
  /** 영업 판 번호 */
  ver: number;
  /** 상호(교체는 '상호-현장명' 꼴일 수 있음) */
  company: string;
  /** 지역(수도권A…) */
  region: string;
  /** 철수일·교체일 'YYYY-MM-DD'(① delivery_date, 없으면 '') */
  date: string;
  /** 확인서 순번 원문(짧게 — '10001' · '10001, 10002'). 줄 seq 는 ConfirmLine.seq */
  leaseNo: string;
  /** 회수사유 채우기 값(P15) — '계약종료 — 계약기간 만료' · '교체 — 기기고장' */
  reasonLabel: string;
  /** 요청자 채우기 값(P15) — 확인서 철수·교체 요청(영업) → 없으면 영업담당 */
  requester: string;
  /** 영업에서 지움(① sales_state '지움') — 고르기 목록엔 안 나오고, 번호로 찾았을 때만 흐리게(P2) */
  salesDeleted: boolean;
  /** 줄(API 응답 = 전부·selectable 표시 / 저장 사본 = IT 줄만) */
  lines: ConfirmLine[];
  /** 반출 보고 대상 아닌 줄 수(복합기 등) */
  otherLineCount: number;
  /** 줄을 원문 어디서 읽었나(줄이 없으면 '') */
  linesFrom: ConfirmLinesFrom | '';
  /** 원문 줄이 너무 많아 뒤를 잘랐음(CONFIRM_MAX_LINES) — 화면은 "확인서 줄이 너무 많아 일부만" 띠 */
  linesTruncated?: true;
  /**
   * (2026-12-01 확인서 그림 I11) **저장 사본에만** — 보낼 때(또는 상세 `📄 확인서 그림 붙이기` 때) 서버가 저장소에서 다시 읽은
   * 가장 새 "다 갖춘" batch. 경로만(공개 URL 은 읽을 때 만듦 → WithdrawalReport.confirmImages). 그림이 없으면 칸 없음.
   * readStoredConfirms(화면·draft 모양)는 이 칸을 읽지 않음(설계 위험 12) — 읽는 곳은 store.ts 한 곳.
   */
  image?: ConfirmImageStored;
};

/** 확인서 사본 안 그림(경로·올라간 시각) — pages 는 p1..pn 순, path = 'withdrawal/<보고 id>/cf-…'(confirmImageRules CONFIRM_FILE_NAME) */
export type ConfirmImageStored = { capturedAt: string; pages: { path: string; at: string }[] };

/** 찾기에서 줄이 어떻게 맞았나 — 자산번호 / S/N 같음 / S/N 표기 차이 무시 / 순번 */
export type ConfirmMatchedBy = RentalMatchedBy | 'seq';

/** 찾기(mode 'find')에서 맞은 줄 */
export type ConfirmHit = { lineKey: string; matchedBy: ConfirmMatchedBy };

/** 확인서 고르기·찾기 응답의 확인서 한 장 */
export type ReturnConfirmView = ReturnConfirm & {
  /** 영업 마지막 저장 시각(ISO, ① saved_at) — 정렬(늦게 저장된 것 먼저)·표시 */
  savedAt: string | null;
  /** ③ 처리여부(IT — '접수'·'취소' 등). 못 읽었거나 줄이 없으면 ''. '취소'면 흐리게(P2) */
  workStatus: string;
  /** mode 'find' 일 때 맞은 줄(자산번호·S/N·순번) */
  hits?: ConfirmHit[];
  /** mode 'find' 에서 줄이 아니라 머리로 잡힘 — 확인서 순번(seq) / 상호·번호 글(text) */
  headMatch?: 'seq' | 'text';
};

/**
 * 같은 확인서로 이미 저장된 반출 보고에 "들어옴"으로 적힌 줄(P16·P19).
 * 시험 보고가 아닌 것만 잠금(🔒) — 시험 보고(isTest)는 흐린 "시험 보고에 있음" 표시만.
 * lineKey 는 그 보고를 보낼 때의 열쇠 → 지금 줄은 findLineByKey(지문)로 찾음.
 */
export type ConfirmEarlierLine = {
  confirmId: string;
  lineKey: string;
  reportId: string;
  /** 그 보고의 회수일 'YYYY-MM-DD' */
  reportDate: string;
  isTest: boolean;
};

/**
 * (2026-12-03) 같은 확인서로 이미 보낸 반출 보고(시험 아님·취소 아님)에 "안 들어옴"으로 적힌 줄과 이유.
 * 새 보고 체크표의 흐린 "지난 보고 12/1: 고객 보관"에만 씀(**보여 주기만 — 미리 채우지 않음, 잠그지 않음**).
 * lineKey 는 그 보고를 보낼 때의 열쇠 → 지금 줄은 findLineByKey(지문)로. 저장된 순서(뒤가 더 늦음).
 */
export type ConfirmEarlierMissing = {
  confirmId: string;
  lineKey: string;
  reason: MissingReason;
  text: string;
  reportId: string;
  /** 그 보고의 회수일 'YYYY-MM-DD' */
  reportDate: string;
};

/**
 * 영업 확인서 가져오기가 얼마나 최근인지(P20 — ⑤ 'main' 줄). stale 이면 주황 띠 + `🔄 영업 확인서 다시 받기`.
 * 막지는 않음.
 */
export type ConfirmImportFreshness = {
  /** 마지막 성공(ISO). 한 번도 없으면 null */
  lastSuccessAt: string | null;
  /** ⑤ last_error_code(no_key·unreachable·bad_shape 등) — 없으면 null */
  lastErrorCode: string | null;
  /** 30분(SALES_IMPORT_STALE_MS) 넘게 성공 없음 / 오류 코드 있음 / 상태를 못 읽음 */
  stale: boolean;
  /** 상태(⑤)를 못 읽음 */
  unknown?: true;
  /** stale 일 때 띠 문구(쉬운 말) */
  message?: string;
};

/**
 * POST /api/withdrawal/confirms 요청(§4·§6-1)
 * - day : 그 날 ±1일(WITHDRAWAL_CONFIRM_PICK_SPAN_DAYS). 날짜는 오늘 −60 ~ +30 안(P7). 영업에서 지운 확인서는 빼고 줌
 * - find: 자산번호·S/N·순번·글(상호·확인서 번호) 중 하나 이상(맞는 것 아무거나 — OR). 기간 −60 ~ +30. 지운 확인서도 줌(흐리게)
 * - ids : 그 확인서들(최대 WITHDRAWAL_CONFIRM_MAX) — 기간 제한 없음(`?confirm=`·다시 불러오기·나머지 보고)
 * - unreported: (2026-12-18) 지난 WITHDRAWAL_TODO_PAST_DAYS(10)일 철수·교체 확인서 중 반출 보고(시험 아님·취소 아님)를 한 번도 안 쓴 것. 누를 때 1번(폴링 없음)
 * - open: (2026-12-03) 아직 다 안 들어온 확인서 — 이미 보낸 반출 보고(시험 아님·취소 아님)에 안 들어온 기기가 남은 것.
 *         기간 제한 없음(철수일과 상관없이 다 들어올 때까지). 새 보고 고르기 단계를 열 때 1번만(폴링 없음). 영업에서 지운 확인서도 줌(흐리게)
 */
export type ConfirmLookupRequest =
  | { mode: 'day'; date: string }
  | { mode: 'find'; assetId?: string; serial?: string; seq?: string; text?: string }
  | { mode: 'ids'; ids: string[] }
  | { mode: 'open' }
  | { mode: 'unreported' };

type ConfirmLookupCommon = {
  fresh: ConfirmImportFreshness;
  /** 찾은 기간(day·find) 'YYYY-MM-DD' — ids 는 없음 */
  range?: { from: string; to: string };
  /** 블록 C 전 — 이미 들어온 줄을 못 셈 → 화면 "SQL 블록 C 먼저" 띠 + 확인서 불러오기 끔(§5-1) */
  confirmColumnsMissing?: true;
};

/**
 * 확인서 고르기·찾기 결과(P20 — 못 읽음 ≠ 없음)
 * - found: 확인서 1장 이상(IT 줄 0인 확인서는 안 옴 — P3). 정렬: 날짜가 오늘에 가까운 것 → 늦게 저장된 것
 * - none : 정말 없음(① 을 끝까지 봄) — message 는 "이 번호가 든 철수·교체 확인서가 없어요(11/1~12/31)" 꼴
 * - input: 찾지 않음(입력이 비었거나 꼴이 다름) — 화면은 message 만
 * - error: ① 을 못 읽음(우리 DB). **none 으로 보지 말 것** — "다시 찾기". 임대리스트 찾기·확인서 없이 보내기는 그대로
 * earlier: 이미 저장된 반출 보고에 들어온 줄(시험 보고 포함 — isTest 로 가름). 못 읽으면 [] + earlierError(잠금을 못 셈 — 주황)
 * missingIds: mode 'ids' 에서 못 찾은 id(없음·철수/교체 아님·IT 줄 0). 지운 확인서는 salesDeleted 로 옴
 */
export type ConfirmLookupResult =
  | ({
      state: 'found';
      confirms: ReturnConfirmView[];
      earlier: ConfirmEarlierLine[];
      earlierError?: string;
      missingIds?: string[];
      /** 너무 많아 앞 WITHDRAWAL_CONFIRM_LIST_MAX 장만 보냄 — 빠진 장 수(화면 "더 좁혀 찾아 주세요") */
      omitted?: number;
      /**
       * (2026-12-01 R9·R10 ⓐ) 확인서 id → 반출 진행(📥 반출 끝 / 📥 반출 1/2). **시험 아닌** 보고가 있는 확인서만(returnProgress.ts — 시험 보고는 뺌).
       * earlier 를 읽는 같은 요청에서 계산(추가 요청 0). 이전 보고를 못 읽었으면(earlierError) 없음. 진행이 하나도 없으면 칸 없음.
       */
      progress?: Record<string, import('./returnProgress').ReturnDone>;
      /**
       * (2026-12-03) 이미 보낸 보고(시험 아님)에 "안 들어옴"으로 적힌 줄과 이유 — 체크표 흐린 "지난 보고 12/1: 고객 보관"(보여 주기만).
       * earlier 를 읽는 같은 요청의 missing_units 로 만듦(추가 요청 0). 없으면 칸 없음.
       */
      earlierMissing?: ConfirmEarlierMissing[];
      /**
       * (2026-12-18) 회수 기기가 안 적힌 확인서(줄 0)가 이미 들어 있는 반출 보고 — 줄이 없어 잠금(earlier)·반출 끝 배지가 못 걸리므로
       * 고르기 카드에 "이미 반출 보고 n건에 들어 있어요"만 보여 줌. 가장 늦게 저장된 보고 기준. earlier 를 읽는 같은 요청 결과(추가 읽기 0).
       */
      noLineReports?: Record<string, { reportId: string; reportDate: string; reports: number }>;
    } & ConfirmLookupCommon)
  | ({ state: 'none'; message: string; missingIds?: string[] } & ConfirmLookupCommon)
  | { state: 'input'; message: string }
  | { state: 'error'; error: string; fresh?: ConfirmImportFreshness };

/** 안 들어온 이유(P16) — '기타'는 글(text) 필수 */
export type MissingReason = '고객 보관' | '분실' | '다음에 회수' | '확인서 잘못' | '기타';

/** 확인서에 있는데 이 보고에 안 들어온 IT 줄 + 이유(§5-2 missing_units[] · draft.missing) */
export type MissingUnit = {
  confirmId: string;
  lineKey: string;
  reason: MissingReason;
  /** 덧붙이는 글(WITHDRAWAL_MISSING_TEXT_MAX 자까지, '기타'면 필수) */
  text: string;
};

/**
 * 확인서 줄 하나의 상태(confirmMatch.ts confirmLineStatuses — 화면 체크표·서버 검사·상세가 같이 씀)
 * - not_target: 반출 보고 대상 아님(복합기 등, selectable false)
 * - in        : 이 보고에 들어옴(unitIndex = 기기 순서). earlier 가 있으면 이미 보낸 다른 보고에도 들어옴(P19 노란 경고, 막지 않음)
 * - locked    : 이미 보낸 보고(시험 아님)에 들어옴 — 🔒 잠금(그 보고 날짜)
 * - missing   : 안 들어옴 + 이유
 * - open      : 아직 안 정함(보내기 전에 이유가 있어야 함 — P16)
 * testEarlier: 시험 보고에만 들어옴(잠그지 않음 — 흐린 "시험 보고에 있음")
 */
export type ConfirmLineStatus =
  | { state: 'not_target' }
  | { state: 'in'; unitIndex: number; earlier?: ConfirmEarlierLine; testEarlier?: ConfirmEarlierLine }
  | { state: 'locked'; earlier: ConfirmEarlierLine }
  | { state: 'missing'; reason: MissingReason; text: string; testEarlier?: ConfirmEarlierLine }
  | { state: 'open'; testEarlier?: ConfirmEarlierLine };

/** 체크표 한 줄 = 확인서 줄 + 상태 */
export type ConfirmLineView = { confirmId: string; line: ConfirmLine; status: ConfirmLineStatus };

/** 확인서 한 장의 진행(맨 위 "들어옴 2 / 3", 카톡 "IT 3대 중 2대 들어옴") */
export type ConfirmProgress = {
  confirmId: string;
  /** IT 줄 수 */
  total: number;
  /** 이 보고에 들어옴 */
  inNow: number;
  /** 이미 보낸 보고(시험 아님)에 들어와 잠긴 줄 */
  inEarlier: number;
  /** 안 들어옴 + 이유 */
  missing: number;
  /** 아직 안 정함 */
  open: number;
  /** 이 보고에 들어왔는데 이미 보낸 다른 보고에도 있음(P19 경고) */
  overlap: number;
};

/** 보내기 전 "남은 줄" 문제(P16) — 이유 없음 / '기타'인데 글 없음 */
export type ConfirmLineProblem = ConfirmLineRef & { message: string };

/**
 * 자산번호·S/N 을 쳤을 때 확인서 줄 자동 맞춤(P10 — confirmMatch.ts autoMatchLine). 자산번호 → S/N 같음 → serialKey 순서,
 * 앞 단계에서 맞는 줄이 하나라도 있으면 거기서 멈춤. 번호가 빈 줄·반출 대상 아닌 줄은 자동으로 안 맞춤.
 * - one   : 맞는 줄 하나 → 그 줄로(✅)
 * - many  : 맞는 줄이 여럿(같은 번호가 두 줄 등) → 자동 안 맞춤, 사람이 고름
 * - taken : 이 보고의 다른 기기가 이미 그 줄(unitIndex) — 같은 기기를 두 번 넣었을 수 있음
 * - locked: 이미 보낸 보고(시험 아님)에 들어온 줄 → 🔒 "이미 ○/○ 보고에 들어왔어요"
 * - none  : 맞는 줄 없음(→ 확인서 밖 기기 — 임대리스트 찾기)
 */
export type ConfirmAutoMatch =
  | { state: 'one'; ref: ConfirmLineRef; matchedBy: RentalMatchedBy }
  | { state: 'many'; refs: ConfirmLineRef[]; matchedBy: RentalMatchedBy }
  | { state: 'taken'; ref: ConfirmLineRef; unitIndex: number; matchedBy: RentalMatchedBy }
  | { state: 'locked'; ref: ConfirmLineRef; earlier: ConfirmEarlierLine; matchedBy: RentalMatchedBy }
  | { state: 'none' };

// ═════════════════════════════════════════════════════════════════════════════════════════════
// 2026-12-02 사진으로 기기 채우기 — docs/tasks/2026-12-02-withdrawal-photo-autofill.md §3-3
// ═════════════════════════════════════════════════════════════════════════════════════════════

/** 라벨 사진에서 읽은 기기 한 대 — assetId 는 꼴 검사 통과분만(아니면 ''), assetSure/serialSure = 또렷이 읽었다고 한 것 */
export type PhotoLabelDevice = {
  assetId: string;
  serial: string;
  model: string;
  maker: string;
  category: WithdrawalCategory | '';
  assetSure: boolean;
  serialSure: boolean;
};

/**
 * 사진 한 장 판독 결과.
 * - done : 읽음(kind = label 라벨 / paper 종이 / other 그 밖 — devices ≤ 10, 종이·그 밖은 [])
 * - limit: 하루·보고 한도 — 사진은 저장됨, 손으로 적게
 * - error: 판독 실패(다시 읽기)
 * - off  : 키 없음·한도 표 오류 — 읽지 않음
 */
export type PhotoReadResult =
  | { state: 'done'; kind: 'label' | 'paper' | 'other'; devices: PhotoLabelDevice[] }
  | { state: 'limit'; message: string }
  | { state: 'error'; message: string }
  | { state: 'off'; message: string };

/** POST /api/withdrawal/lookup {items} 응답 — results 는 items 와 같은 순서·길이 */
export type RentalLookupManyResult = { state: 'many'; results: RentalLookupResult[] } | { state: 'error'; error: string };
