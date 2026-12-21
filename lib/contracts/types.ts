/**
 * 계약 관리(/contracts) — 화면·서버가 주고받는 모양.
 * 설계: docs/tasks/2026-11-20-contract-management.md §3-7 (D9: 2차인증 평문 / 비밀 칸은 암호화 없이 서버 전용 표에 저장.
 *   D13 의 비밀번호 잠금은 2026-12-15 사용자 결정으로 없앰 — 소프트웨어 탭을 열면 비밀 칸 값도 바로 보임).
 * server-only 아님 — 클라이언트 컴포넌트도 import. works 거래처 코드는 어느 모양에도 싣지 않는다.
 * 비밀 값(secrets)은 ClientDetail 안에만 — 서버가 상세를 줄 때만 채움.
 * 바꿀 필요가 생기면 직원은 고치지 말고 팀장에게 보고.
 */

export const SW_ITEMS = ['소프트웨어'] as const;
export const PCM_ITEMS = ['PC유지보수'] as const; // 복합기유지보수는 CS팀 몫 — 넣지 않음

export type ContractTab = 'sw' | 'pcm';
export type ClientState = 'active' | 'ended' | 'manual';
export type EndedReason = 'rental_ended' | 'not_in_works' | 'manual' | null;
export type MatchedBy = 'asset' | 'code' | 'name' | 'new';
export type ListSource = 'works' | 'rental_copy' | 'none';
/** 암호화해 저장하는 칸. 2차인증(mfa)은 사용자 결정(D9)으로 평문 — 여기 없음. */
export type SecretField = 'license_key' | 'account' | 'admin_account' | 'card' | 'other';
export const SECRET_FIELDS: readonly SecretField[] = ['license_key', 'account', 'admin_account', 'card', 'other'];
export const SECRET_FIELD_LABEL: Record<SecretField, string> = {
  license_key: '라이선스 키/ID',
  account: '마스터 아이디·비번',
  admin_account: '관리자 계정',
  card: '결제 카드',
  other: '기타 비밀',
};
export type LicenseType = 'perpetual' | 'subscription' | 'free' | 'unknown';
export type RenewalState = 'expired' | 'due30' | 'ok' | 'nodate';

/** works assets 한 줄(품목 필터 후) — 거래처 코드는 안 실음 */
export type WorksLine = {
  assetId: number;
  seq: string;
  vendorName: string;
  siteName: string;
  assetCode: string;
  modelName: string;
  serial: string;
  item: string;
  status: string;
  contractDate: string;
  endDate: string;
  /** works address_raw → 비면 delivery_address_basic(정리한 글자, 300자). 사본(it_rental_list)으로 읽으면 '' */
  address: string;
  /** works manufacturer. 사본이면 '' */
  maker: string;
};

export type ClientSummary = {
  key: string; // 저장된 거래처 = id, 아직 없음 = 'new:<열쇠>'
  id: string | null;
  name: string;
  worksName: string;
  matchedBy: MatchedBy;
  state: ClientState;
  endedReason: EndedReason;
  needsDetail: boolean;
  activeLines: number;
  endedLines: number;
  firstContract: string;
  lastContract: string;
  sites: string[];
  notice: string | null; // "works 이름이 바뀌었어요: 옛 → 새" / "거래처가 둘로 나뉘어 있어요"
  products: { name: string; count: number }[]; // SW
  licenseCount: number; // SW
  nextDate: string | null; // SW
  renewal: RenewalState; // SW
  salesOwner: string;
  itOwner: string;
  searchText: string; // 상품·사용자·PC 자산번호(소문자) — 비밀 없음
  /** PC 유지보수만 — 임대 중 줄의 주소(많은 차례, 최대 8). 소프트웨어 탭은 [] */
  addresses: string[];
  /** PC 유지보수만 — 서로 다른 주소 수(8 넘을 수 있음). 소프트웨어 탭은 0 */
  addressCount: number;
  /** PC 유지보수만 — 마지막 점검일(YYYY-MM-DD, 지운 기록 뺌). 없거나 소프트웨어 탭이면 null */
  lastVisitOn: string | null;
  /** PC 유지보수만 — 점검 기록 수(지운 것 뺌) */
  visitCount: number;
};

export type ContractsOverview = {
  tab: ContractTab;
  clients: ClientSummary[];
  source: ListSource;
  sourceMs: number;
  sourceError: string | null;
  readAt: string;
  tablesMissing: boolean;
  /** PC 유지보수만 — 점검 기록 표(it_pcm_visits — SQL 70번)가 아직 없음. 목록·기기 보기는 그대로 */
  visitsMissing?: boolean;
  /** PC 유지보수만 — 점검 기록 요약을 못 읽음(표 없음 말고). 이때 목록의 "점검 기록 없음"은 믿으면 안 됨 */
  visitsError?: boolean;
};

/* ───────── PC 유지보수 거래처 창 — 설계 docs/tasks/2026-12-21-pcm-client-detail.md §3-5 ───────── */

/** works 'PC유지보수' 한 줄(칸 이름을 적어 옮겨 담음 — 펼치기 금지, 거래처 코드 없음) */
export type PcmLine = {
  assetId: number; // works assets.id
  seq: string;
  assetCode: string; // works 자산번호 칸 그대로(글자뿐일 수 있음)
  maker: string;
  modelName: string;
  serial: string;
  siteName: string;
  address: string;
  status: string;
  contractDate: string;
  endDate: string;
  active: boolean; // 임대 중(끝나지 않음)
};

/** 오버홀 기록의 업체 꼬리표: same 거래처와 같음 · other ⚠ 업체명 다름 · none 업체명 없이 올린 기록(우리 기기로 저장) */
export type PcmVendorTag = 'same' | 'other' | 'none';
/** S/N 꼬리표: same 같음 · diff 다름(사양 칸을 비움) · unknown 한쪽이 비어 확인 못 함 */
export type PcmSerialTag = 'same' | 'diff' | 'unknown';

/** 기기 한 대의 사양 — 오버홀 기록(현장 CMD) 가장 새 것 하나 */
export type PcmSpec = {
  gubun: string;
  specLabel: string; // serialTag 'diff' 면 ''
  overhaulDate: string; // YYYY-MM-DD
  vendorTag: PcmVendorTag;
  vendorWritten: string; // vendorTag 'other' 일 때만 — 기록에 적힌 업체명(60자)
  serialTag: PcmSerialTag;
};

/** 점검 기록 한 줄(지운 것은 안 옴) */
export type PcmVisit = {
  id: string;
  visitedOn: string; // YYYY-MM-DD
  checker: string;
  memo: string;
  unitCount: number | null; // 그때 임대 중 유지보수 대수(works 못 읽었으면 null)
  createdAt: string;
};

export type PcmAddressGroup = { address: string; sites: string[]; count: number };

export type PcmClientDetail = {
  key: string; // ClientSummary.key 그대로
  id: string | null; // 저장된 거래처 id(점검 기록을 처음 저장하면 생김)
  name: string;
  worksName: string;
  state: ClientState;
  activeCount: number;
  endedCount: number;
  /** 임대 중 줄을 주소별로(많은 차례). 주소가 빈 줄은 address '' 한 묶음 */
  addresses: PcmAddressGroup[];
  /** 임대 중 먼저(순번 차례), 끝난 줄 뒤 */
  lines: PcmLine[];
  /** 열쇠 = String(PcmLine.assetId). null = 사양을 못 읽음("기록 없음"과 다름) */
  specs: Record<string, PcmSpec> | null;
  specError: string | null;
  visits: PcmVisit[]; // 최근 50, 날짜 늦은 차례
  voidedVisits: number;
  visitsMissing: boolean; // SQL 70번 전
  source: ListSource;
  sourceError: string | null;
  readAt: string;
};

export type SwSeat = {
  id: string;
  userName: string;
  dept: string;
  pcAssetCode: string;
  mfaNote: string; // 2차인증(평문, D9)
  worksAssetId: number | null;
  worksSeq: string;
  installedOn: string | null;
  purchasedOn: string | null;
  renewsOn: string | null;
  endsOn: string | null;
  status: string;
  memo: string;
  secrets: Partial<Record<SecretField, string>>; // 잠금 해제 상태에서 서버가 채운 값(빈 칸은 키 없음)
  sourceRaw: Record<string, string> | null;
  updatedAt: string;
};

export type SwContract = {
  id: string;
  product: string;
  supplier: string;
  licenseType: LicenseType;
  term: '' | 'monthly' | 'yearly';
  payCycle: '' | 'monthly' | 'yearly' | 'once';
  licenseTypeRaw: string;
  quantity: number | null;
  startsOn: string | null;
  renewsOn: string | null;
  endsOn: string | null;
  costNote: string;
  adminPortal: string;
  setupVendor: string;
  status: string;
  memo: string;
  source: string;
  secrets: Partial<Record<SecretField, string>>; // 계약 단위 비밀(관리 콘솔 계정·결제 카드 등)
  seats: SwSeat[];
  nextDate: string | null;
  renewal: RenewalState;
};

export type ClientDetail = {
  client: ClientSummary & {
    memo: string;
    keyPerson: string;
    keyPhone: string;
    aliasKeys: string[];
    manualStatus: '' | 'ended' | 'hidden';
    notInWorks: boolean;
  };
  lines: WorksLine[];
  source: ListSource;
  contracts: SwContract[];
};

/** 소프트웨어 탭 잠금 상태 (D13) — 2026-12-15 비밀번호 잠금을 없애 늘 { passwordSet:true, unlocked:true } */
export type UnlockState = {
  passwordSet: boolean;
  unlocked: boolean;
  expiresAt: string | null;
  lockedUntil: string | null;
};
export type SecretOwner = { contractId: string } | { seatId: string };
export type SecretLogRow = {
  at: string;
  action: string;
  actor: string;
  clientName: string;
  field: string;
  count: number;
  ua: string;
  note: string;
};

// ── 시트 → 앱 옮기기 (한 번) ──────────────────────────────────────────
export type ImportMatch = 'exact' | 'similar' | 'none';
export type ImportGroup = {
  groupKey: string;
  tab: 'renew' | 'perm';
  sheetName: string;
  guessedBy: 'name' | 'domain' | 'none';
  domainHint: string;
  rows: number;
  products: { name: string; rows: number }[];
  secretCounts: Partial<Record<SecretField, number>>;
  match: ImportMatch;
  candidates: { key: string; name: string }[];
  alreadyImported: number;
  /** 줄마다 빼기용(비밀 값 없음 — 어떤 비밀 칸이 있는지 이름만). row = 시트 행 번호 */
  rowsDetail: ImportRowDetail[];
};
/** 미리보기 한 줄 — 수정 가능한 일반 칸(비밀 값 없음, 비밀 칸은 옮긴 뒤 화면에서 수정) */
export type ImportRowDetail = {
  row: number;
  product: string;
  supplier: string;
  userName: string;
  dept: string;
  pcAssetCode: string;
  mfaNote: string;
  purchasedOn: string | null; // YYYY-MM-DD(못 읽었으면 null — 원문은 dateRaw)
  renewsOn: string | null;
  endsOn: string | null;
  dateRaw: string; // 날짜 칸 원문 요약(표시용)
  secretFields: SecretField[];
  alreadyImported: boolean;
};
/** 줄 하나 고쳐서 옮기기 — 넣은 칸만 바꿈(빈 글자 = 비우기, 안 넣으면 시트 값 그대로) */
export type ImportRowEdit = {
  tab: 'renew' | 'perm';
  row: number;
  product?: string;
  supplier?: string;
  userName?: string;
  dept?: string;
  pcAssetCode?: string;
  mfaNote?: string;
  purchasedOn?: string | null;
  renewsOn?: string | null;
  endsOn?: string | null;
};
export type ImportCounts = {
  // 탭별
  sheetRows: number;
  blankRows: number;
  seats: number;
  secrets: Partial<Record<SecretField, number>>; // 시트에서 값이 있는 칸 수
};
export type ImportPreview = {
  fingerprint: string;
  groups: ImportGroup[];
  counts: { renew: ImportCounts; perm: ImportCounts };
  productNames: { name: string; rows: number }[];
  supplierNames: { name: string; rows: number }[];
  warnings: string[];
};
/** 'skip' = 이 묶음은 옮기지 않음(시트는 그대로) */
export type ImportChoice = {
  groupKey: string;
  target: { clientKey: string } | { newName: string } | 'unsorted' | 'skip';
};
export type ImportPlan = {
  fingerprint: string;
  choices: ImportChoice[];
  productRenames: Record<string, string>;
  supplierRenames: Record<string, string>;
  /** 줄 하나씩 빼기 — 시트 행 번호 */
  excludeRows: { tab: 'renew' | 'perm'; row: number }[];
  /** 줄 하나씩 고치기(상품명·매입처를 고치면 그 줄은 고친 이름의 계약 상품으로 들어감 — 이름 정리표보다 우선) */
  rowEdits: ImportRowEdit[];
};
export type ImportTabResult = {
  sheetRows: number;
  seatsInserted: number;
  seatsExisting: number;
  secrets: Partial<Record<SecretField, { sheet: number; inserted: number; existing: number; verified: number }>>;
  missing: { row: number; field: SecretField | 'seat' }[]; // 값 없이 위치만 — 뺀 줄은 여기 안 셈
  skippedRows: number; // 사람이 뺀 줄(묶음째 + 줄 하나씩)
};
export type ImportResult = {
  clientsCreated: number;
  contractsCreated: number;
  unsortedGroups: number;
  skippedGroups: number;
  renew: ImportTabResult;
  perm: ImportTabResult;
};

/** 서버 액션 공통 반환 */
export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string; needUnlock?: boolean };

// ── 입력 모양 (화면 → 서버 액션) ─────────────────────────────────────
export const SW_CONTRACT_STATUSES = ['사용중', '해지', '만료', '보류'] as const;
export const SW_SEAT_STATUSES = ['사용중', '미배정', '회수', '해지', '만료'] as const;

/** key 가 'new:…' 이면 서버가 거래처를 만들고 그때 맞은 works 줄 id·코드를 더함 */
export type ClientInput = {
  key: string;
  name: string;
  keyPerson: string;
  keyPhone: string;
  salesOwner: string;
  itOwner: string;
  memo: string;
  manualStatus: '' | 'ended' | 'hidden';
};
/** id null = 새로. clientKey 가 'new:…' 이면 서버가 거래처부터 만듦 */
export type SwContractInput = {
  id: string | null;
  clientKey: string;
  product: string;
  supplier: string;
  licenseType: LicenseType;
  term: '' | 'monthly' | 'yearly';
  payCycle: '' | 'monthly' | 'yearly' | 'once';
  quantity: number | null;
  startsOn: string | null;
  renewsOn: string | null;
  endsOn: string | null;
  costNote: string;
  adminPortal: string;
  setupVendor: string;
  status: (typeof SW_CONTRACT_STATUSES)[number];
  memo: string;
};
/** 비밀 칸은 여기 없음 — saveSecret 으로만 */
export type SwSeatInput = {
  id: string | null;
  contractId: string;
  userName: string;
  dept: string;
  pcAssetCode: string;
  mfaNote: string;
  worksAssetId: number | null;
  worksSeq: string;
  installedOn: string | null;
  purchasedOn: string | null;
  renewsOn: string | null;
  endsOn: string | null;
  status: (typeof SW_SEAT_STATUSES)[number];
  memo: string;
};

/*
 * 서버 액션 이름·인자 (고정 — 화면은 이것만 부름)
 * app/contracts/actions.ts (개발 B) — D13 비밀번호 잠금은 2026-12-15 없앰(needUnlock 은 이제 오지 않음)
 *   getContractsOverview(tab: ContractTab): ActionResult<{ overview: ContractsOverview }>
 *   (actor? = 화면이 기억한 "쓰는 분 이름" — 기록의 "누가". 그룹웨어 로그인 이름이 있으면 그게 우선)
 *   getClientDetail(key: string, actor?: string): ActionResult<{ detail: ClientDetail }>
 *   saveClient(input: ClientInput, actor: string): ActionResult<{ id: string }>
 *   addClientAlias(clientId: string, otherKey: string, actor: string): ActionResult
 *   createManualClient(name: string, actor: string): ActionResult<{ id: string }>   // works에 없는 거래처
 *   deleteClient(id: string, actor: string): ActionResult                          // 계약 상품 0개일 때만
 *   saveSwContract(input: SwContractInput, actor: string): ActionResult<{ id: string; clientId: string }>
 *   deleteSwContract(id: string, actor?: string): ActionResult                     // 좌석 0개일 때만("이 상품 지우기" = deleteSwSeats(전부) → deleteSwContract)
 *   moveSwContract(contractId: string, clientKey: string, actor: string): ActionResult<{ clientId: string }>
 *   saveSwSeat(input: SwSeatInput, actor: string): ActionResult<{ id: string }>
 *   addSwSeats(contractId: string, count: number, actor: string): ActionResult<{ ids: string[] }>  // 최대 200
 *   renewSwContract(id: string, actor: string): ActionResult<{ renewsOn: string | null }>
 * app/contracts/secretActions.ts (개발 A) — 비밀 칸 쓰기·좌석 지우기·기록(2026-12-15 비밀번호 잠금·해제·바꾸기 액션은 없앰)
 *   saveSecret(owner: SecretOwner, field: SecretField, value: string, actor?: string): ActionResult   // 빈 값 = 삭제
 *   deleteSwSeat(id: string, actor?: string): ActionResult
 *   deleteSwSeats(ids: string[], actor?: string): ActionResult<{ deleted: number }>   // 여러 좌석 한꺼번에(최대 500, 비밀 칸 함께) — "선택한 좌석 지우기"·"이 상품 지우기"
 *   listSecretLog(limit?: number): ActionResult<{ rows: SecretLogRow[] }>
 *   (revealSecret / revealContractSecrets 는 없앰 — 열면 getClientDetail 이 값을 같이 줌)
 * app/contracts/importActions.ts (개발 C)
 *   previewSheetImport(): ActionResult<{ preview: ImportPreview }>
 *   applySheetImport(plan: ImportPlan): ActionResult<{ result: ImportResult }>   // 'skip' 묶음·excludeRows 줄은 안 옮김, rowEdits 반영
 * (모두 Promise 로 감싸서 반환)
 */

/**
 * PC 유지보수 액션(app/contracts/pcmActions.ts) 결과 — 화면·서버가 같이 씀.
 *   getPcmClientDetail(key)                          → PcmDetailResult
 *   addPcmVisit({ key, visitId, visitedOn, checker, memo }) → PcmAddVisitResult   (visitId = 창을 열 때 브라우저가 만든 uuid — 두 번 눌러도 한 줄)
 *   voidPcmVisit({ visitId, by, reason })            → PcmVoidVisitResult
 * code: input 입력이 틀림 · no_table SQL 70번 전 · not_found 거래처/기록 없음 · already 이미 지운 기록 · works 임대리스트를 못 읽음 · db 저장 실패 · origin 다른 사이트 요청
 */
export type PcmFailCode = 'input' | 'no_table' | 'not_found' | 'already' | 'works' | 'db' | 'origin';
export type PcmActionFail = { ok: false; code: PcmFailCode; error: string };
export type PcmDetailResult = { ok: true; detail: PcmClientDetail } | PcmActionFail;
/** duplicate = 같은 visitId 가 이미 있었음(두 번 누름) — 그 줄을 그대로 돌려줌 */
export type PcmAddVisitResult = { ok: true; visit: PcmVisit; clientId: string; duplicate: boolean } | PcmActionFail;
export type PcmVoidVisitResult = { ok: true } | PcmActionFail;
