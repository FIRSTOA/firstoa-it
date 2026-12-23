/**
 * ITAS(IT AS 접수·처리) 공용 타입·상수 — 순수(화면도 import). 설계 docs/tasks/2026-12-03-itas.md 「①' 읽기만」 ①'-9 계약 그대로.
 *
 * 표 칸 이름(supabase/itas_schema.sql 블록 A ①'' 판과 1:1 — 코드가 이 이름으로 읽고 씀):
 *   it_itas_tickets — 접수 하나 = 한 줄(앱·시트 사본, 가져오기 lib/itas/importer.ts 만 씀 — has_work 만 화면 lib/itas/work.ts)
 *     id uuid · app_key text(null 가능, unique, 'app:<CS 접수 id>') · sheet_key text(null 가능, unique, 'sheet:<YYYY-MM>:<순2>' | 'sheet:<YYYY-MM>:h<지문 12자>')
 *     sheet_fp · sheet_row_no int · via ('direct'|'feed') · received_at timestamptz · receipt_date date
 *     cs_type · cs_author · route · hanjo · vendor · lease_no · asset_no · serial · model · item · grade · region · title
 *     symptom(≤4000) · summary(≤120, 전화 꼴 가림) · paid · notes · address · receiver_name · receiver_phone(개인정보 — 상세만)
 *     photos jsonb 배열(≤12) · photo_count int · cs_state · cs_done bool · cs_handling jsonb · sheet_handling jsonb · cs_sheet_row int
 *     cs_deleted · cs_not_it · sheet_gone bool · app_hash · sheet_hash · merged_into uuid · link_rule ('', 'time', 'asset', A2 뒤 'cs') · linked_at
 *     has_work bool(화면만 씀) · first_seen_at · changed_at · last_seen_at
 *   it_itas_work — IT 처리 기록(화면 액션만 씀), 접수 하나에 한 줄
 *     ticket_id uuid · status · handler(≤20) · start_hm · end_hm · result(≤20) · handled(≤2000) · transfer_note(≤500)
 *     cs_base jsonb {app:{handler,result,handled,start,end}, sheet:{handler,result,handled}} · cs_unsent_at · first_opened_at
 *     created_at · updated_at(트리거 — DB 가 준 문자열 그대로 .eq) · updated_by(≤20)
 *   it_itas_import_state — 줄 'main'(앱 목록 받기)·'one'(앱 한 건)·'sheet'(IT AS접수 시트)
 *     id · last_attempt_at · last_success_at · last_deep_at · last_error_code(null 가능) · last_error · last_counts jsonb(null 금지) · updated_at
 *
 * 블록 A2(② CS 창구, 설계 docs/tasks/2026-12-10-itas-window.md §8):
 *   it_itas_tickets.cs_sheet_key text(null 가능, unique, 'sheet:<YYYY-MM>:<순번>') — 창구 원격 탭 줄 열쇠(창구 받기만 씀, M16).
 *     누적 시트 열쇠 sheet_key 와 따로(보통 글자가 같음). link_rule 에 'cs'(CS 가 이어 준 줄 — M18).
 *     A2 전 DB 판정: select 면 42703, 쓰기면 PGRST204 + 오류 글에 낱말 cs_sheet_key 가 있을 때만 "칸 없음".
 *   it_itas_push — CS 로 보내기 결과(접수 하나 한 줄, lib/itas/push.ts 만 씀).
 *
 * jsonb 안 약속(SQL 없음 — 창구('feed') 길이 씀, 읽기는 normalize.ts storedCsHandlingOf 한 곳):
 *   cs_handling = { handler·result·handled·start·end·extraCount·linked: 글자 | null(= 모름 — 지우지 않음, M12),
 *                   csTransferAt·csTransferBy: 글자, sheetState: 원격 탭 처리여부 원문(M15),
 *                   _freshAt: ISO | null(키 조회로 받은 때 — 70분 동안 목록이 안 덮음, M13), _stale: 키 조회가 원격 시트를 바로 못 읽음(M14),
 *                   _open: 창구가 준 안 끝남(M11 — 없으면 null), _h: 창구 줄 hash(같으면 안 씀) }
 *   'direct' 길이 쓴 줄은 아홉 칸 모두 글자(null·밑줄 칸 없음).
 */

/** 처리여부(J15) — CS 대기열 고르기 9개 그대로. DB check 없음(CS 가 목록을 또 바꾸면 상수만) */
export const ITAS_RESULT_OPTIONS = ['처리완료', '재접수', 'A/S이관', '자체해결', '방문이관', '교체이관', '접수취소', 'A/S접수', '중복접수'] as const;
export const ITAS_TRANSFER_RESULTS = ['방문이관', 'A/S이관', '교체이관'] as const;
export type ItasResultOption = (typeof ITAS_RESULT_OPTIONS)[number];
export type ItasStatus = '대기' | '처리중' | '보류' | '이관' | '완료';

export type CsHandling = {
  handler: string;
  result: string;
  handled: string;
  start: string;
  end: string;
  extraCount: string;
  linked: string;
  csTransferAt: string;
  csTransferBy: string;
};
/** result = 시트 원문 */
export type SheetHandling = { handler: string; result: string; handled: string };

/** = §8 R1 rows[] 한 줄과 같은 이름 (앱 접수) */
export type ItasFeedRow = {
  key: string;
  kind: 'app' | 'sheet';
  type: string;
  deleted: boolean;
  receivedAt: string; // ISO
  /**
   * 접수일(한국 'YYYY-MM-DD') — 계약에 더한 칸(데이터 A, 2026-12-07): 표 receipt_date(not null) = 앱 receipt_date 라서.
   * ①' 는 CS receipt_date(못 읽으면 receivedAt 의 한국 날짜), R1 창구로 바꾸면 receivedAt 의 한국 날짜.
   */
  receiptDate: string;
  author: string;
  route: string;
  vendor: string;
  leaseNo: string;
  assetNo: string;
  serial: string;
  model: string;
  item: string;
  grade: string;
  region: string;
  title: string;
  symptom: string;
  address: string;
  receiverName: string;
  receiverPhone: string;
  paid: string;
  notes: string;
  photos: string[];
  hanjo: string;
  state: string;
  handling: CsHandling;
  sheet: { month: string; seq: string; row: number | null } | null;
};

/** 'IT AS접수' 시트 한 줄(K2 칸만 — 금액·키맨·비고 칸 없음) */
export type ItasSheetRow = {
  key: string;
  fp: string;
  month: string /* YYYY-MM */;
  seq: string;
  rowNo: number;
  date: string /* YYYY-MM-DD */;
  time: string /* HH:mm 또는 '' */;
  vendor: string;
  region: string;
  author: string;
  route: string;
  asset: string;
  serial: string;
  model: string;
  item: string;
  symptom: string;
  phone: string;
  address: string;
  handling: SheetHandling;
  shifted: boolean;
};

export type ItasSourceErrorCode = 'no_key' | 'forbidden' | 'not_found' | 'unreachable' | 'bad_shape' | 'too_many';
export type ItasSheetErrorCode = 'no_key' | 'quota' | 'forbidden' | 'header_changed' | 'moved' | 'unreachable' | 'too_many';
/** CS 창구(R1) 받기 실패 code(설계 §5-4). 쉬운 말은 window.ts 한 곳 */
export type ItasWindowErrorCode = 'no_key' | 'forbidden' | 'cs_off' | 'bad_request' | 'unreachable' | 'bad_shape' | 'too_many';
export type ItasImportTrigger = 'page' | 'interval' | 'manual' | 'home' | 'detail';
export type ItasImportCounts = {
  fetched: number;
  created: number;
  changed: number;
  same: number;
  deleted: number;
  notIt: number;
  rechecked: number;
  rekeyed: number; // 열쇠를 바꾸거나 붙임(누적 K8 · 창구 열쇠 붙이기 M17 · 누적 열쇠 붙이기 §5-3)
  dup: number;
  shifted: number;
  badShape: number;
  linkMismatch: number; // 창구: 우리가 합친 줄인데 CS 는 따로 봄(M20 — 빈 내용 칸만 채움) · CS 잇기를 못 함
  needSql: number; // 창구: SQL 블록 A2 전이라 건너뛴 원격 탭 줄
};
export type ItasPartResult =
  | { state: 'skipped' } // 차지 간격 안 — 방금 누가 받음
  | { state: 'done'; deep: boolean; counts: ItasImportCounts }
  | { state: 'failed'; code: ItasSourceErrorCode | ItasSheetErrorCode | ItasWindowErrorCode; error: string }; // error = 쉬운 말(값 없음)
export type ItasImportResult =
  | {
      ok: true;
      app: ItasPartResult;
      sheet: ItasPartResult;
      linked: number;
      lastSuccessAt: { app: string | null; sheet: string | null };
      /** 'main'·'one' 갈래가 받은 길 — 'direct'(CS DB 직접) | 'feed'(CS 창구, 앱 + 원격 탭) */
      appVia: 'direct' | 'feed';
    }
  | { ok: false; code: 'no_table' | 'db_error'; error: string };
export type ItasImportStateRow = {
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastDeepAt: string | null;
  lastErrorCode: string;
  lastError: string;
};
/** via = 지금 스위치(ITAS_FEED_SOURCE) — 띠가 'CS 앱' / 'CS 창구(앱 + 원격 시트)' 글자를 고르게 */
export type ItasImportState = { app: ItasImportStateRow | null; sheet: ItasImportStateRow | null; via?: 'direct' | 'feed' };

export type HandlingField = 'handler' | 'result' | 'handled' | 'start' | 'end';

// ───────── ② CS 창구(R1 받기·R2 돌려쓰기) — 설계 2026-12-10 §10 계약 ─────────

/** CS 로 보내는 칸(Q3 — 추가대수·연동완료는 이번엔 안 함) */
export type PushField = HandlingField;
export const ITAS_PUSH_FIELDS: readonly PushField[] = ['handler', 'result', 'handled', 'start', 'end'];

/** R1 handling(창구가 준 값). null = 모름(원격 탭 보관 값엔 처리내용·추가대수·연동완료가 없음 — M12) */
export type WindowHandling = Record<PushField | 'extraCount' | 'linked', string | null> & { csTransferAt: string; csTransferBy: string };

/** 접수 표 cs_handling jsonb 를 읽은 모양(맨 위 주석 "jsonb 안 약속" — normalize.ts storedCsHandlingOf) */
export type StoredCsHandling = WindowHandling & {
  sheetState: string;
  _freshAt: string | null;
  _stale: boolean;
  _open: boolean | null;
  _h: string;
};

/** R1 rows[] 한 줄 중 우리가 쓰는 칸(이름 그대로 — CS _shared/itas-bridge.ts ItasFeedRow). itasTransfer 는 안 씀(이관 요청은 ③) */
export type ItasWindowRow = {
  key: string;
  kind: 'app' | 'sheet';
  /** 접수 종류 원문(CS 가 준 글자 — 'IT'·'원격이관' 등). 창구가 안 주면 '' → 그때는 예전처럼 cs_type 을 앱 'IT' / 시트 '' 로 씀 */
  type: string;
  deleted: boolean;
  receivedAt: string; // ISO(UTC)
  receiptDate: string; // 'YYYY-MM-DD'
  open: boolean;
  stale: boolean;
  author: string;
  route: string;
  vendor: string;
  leaseNo: string;
  assetNo: string;
  serial: string;
  model: string;
  item: string;
  grade: string;
  region: string;
  title: string;
  symptom: string;
  address: string;
  receiverName: string;
  receiverPhone: string;
  paid: string;
  notes: string;
  photos: string[];
  hanjo: string;
  state: string;
  handling: WindowHandling;
  sheet: { month: string; seq: string; row: number | null; state: string } | null;
};

/** 갈 곳(M28) */
export type PushTarget = 'app_and_sheet' | 'app_only_no_sheet' | 'app_only_past_month' | 'sheet_only' | 'nowhere';
export type PushHoldReason = 'cs_changed' | 'clear' | 'blocked' | 'cs_moved';
export type PushHeld = Partial<Record<PushField, { reason: PushHoldReason; cs: string | null; note: string }>>;
export type PushState = '' | 'queued' | 'sending' | 'ok' | 'partial' | 'skipped' | 'conflict' | 'refused' | 'failed';
export type ItasPushView = {
  state: PushState;
  code: string;
  message: string;
  queuedAt: string | null;
  startedAt: string | null;
  okAt: string | null;
  attemptedAt: string | null;
  pushedBy: string;
  dbResult: '' | 'applied' | 'same';
  sheetResult: '' | 'queued' | 'skipped' | 'failed';
  sheetRow: number | null;
  target: PushTarget | '';
  held: PushHeld;
  conflictFields: PushField[];
  stuck: boolean; // M44 — 화면 계산
} | null;
export type PushNowInput = { ticketId: string; include: PushField[]; seen: Partial<Record<PushField, string | null>>; by: string };
export type PushNowResult =
  | { ok: true; push: NonNullable<ItasPushView>; ticket: ItasTicketDetail }
  | { ok: false; code: 'busy' | 'off' | 'test_only' | 'no_name' | 'invalid' | 'no_table' | 'db_error'; error: string };
export type CsFieldState = 'same' | 'ours' | 'theirs' | 'both';
export type CsCompare = { state: 'none' | CsFieldState; fields: Partial<Record<HandlingField, CsFieldState>> };

/** 목록 한 줄 — 연락처·주소·증상 원문·사진 주소 칸이 없음(타입으로 막음) */
export type ItasListRow = {
  id: string;
  receivedAt: string;
  vendor: string;
  leaseNo: string;
  region: string;
  summary: string;
  csAuthor: string;
  assetNo: string;
  model: string;
  photoCount: number;
  csState: string;
  csDone: boolean;
  sources: 'app' | 'sheet' | 'both';
  flag: '' | 'cs_deleted' | 'cs_not_it' | 'sheet_gone';
  isNew: boolean;
  maybeSame: string[]; // 같은 건일 수 있는 다른 접수 id(계산값 — 저장 안 함)
  // humanSaved = 사람이 [저장]한 적 있음(처리 줄 updated_by 빈칸 아님 — 이름 원문은 목록으로 안 보냄, 2026-12-17 F3 isOpenForIt)
  work: { status: ItasStatus; handler: string; result: string; updatedAt: string; humanSaved: boolean } | null;
  compare: CsCompare; // 앱이 있으면 앱 비교, 없으면 시트 비교
  push: { state: PushState; stuck: boolean } | null; // ② CS 로 보내기 상태(목록 'CS 반영' 칸 — 값 없음)
};
export type ItasTicketDetail = ItasListRow & {
  title: string;
  symptom: string;
  notes: string;
  paid: string;
  serial: string;
  grade: string;
  csType: string; // 접수 종류 원문(CS 가 준 글자 — 'IT'·'원격이관' 등). 창구가 안 주던 때 줄은 'IT' 또는 ''
  hanjo: string;
  route: string;
  address: string;
  receiverName: string;
  receiverPhone: string;
  photos: string[];
  csHandling: CsHandling | null;
  sheetHandling: SheetHandling | null;
  appCompare: CsCompare | null;
  sheetCompare: CsCompare | null;
  csSheetRow: number | null;
  sheetRowNo: number | null;
  sheetUrl: string | null;
  linkRule: '' | 'time' | 'asset' | 'cs';
  push: ItasPushView; // ② CS 로 보내기 상자
  csFreshAt: string | null; // cs_handling._freshAt — 키 조회로 받은 때(M13)
  csStale: boolean; // cs_handling._stale — 원격 시트를 바로 못 읽어 1시간 안쪽 옛 값(M14)
  sheetState: string; // cs_handling.sheetState — 원격 탭 처리여부 원문(M15)
  csSheetKey: string | null; // 창구 원격 탭 열쇠(M16)
};
export type ItasWork = {
  ticketId: string;
  status: ItasStatus;
  handler: string;
  startHm: string;
  endHm: string;
  result: string;
  handled: string;
  transferNote: string;
  csBase: { app?: Partial<CsHandling>; sheet?: Partial<SheetHandling> };
  firstOpenedAt: string | null;
  updatedAt: string;
  updatedBy: string;
};
export type ItasWorkInput = {
  ticketId: string;
  handler: string;
  startHm: string;
  endHm: string;
  result: string;
  handled: string;
  transferNote: string;
  hold: boolean;
  by: string;
};
export type ItasListFilter = { view: 'open' | 'done' | 'all'; days: 30 | 90 | 365; q: string; handler: string };
export type CopyField = { label: string; value: string; copy: boolean /* false = 고르기 칸(복사 대신 안내) */ };
