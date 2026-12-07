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
 *     cs_deleted · cs_not_it · sheet_gone bool · app_hash · sheet_hash · merged_into uuid · link_rule ('', 'time', 'asset') · linked_at
 *     has_work bool(화면만 씀) · first_seen_at · changed_at · last_seen_at
 *   it_itas_work — IT 처리 기록(화면 액션만 씀), 접수 하나에 한 줄
 *     ticket_id uuid · status · handler(≤20) · start_hm · end_hm · result(≤20) · handled(≤2000) · transfer_note(≤500)
 *     cs_base jsonb {app:{handler,result,handled,start,end}, sheet:{handler,result,handled}} · cs_unsent_at · first_opened_at
 *     created_at · updated_at(트리거 — DB 가 준 문자열 그대로 .eq) · updated_by(≤20)
 *   it_itas_import_state — 줄 'main'(앱 목록 받기)·'one'(앱 한 건)·'sheet'(IT AS접수 시트)
 *     id · last_attempt_at · last_success_at · last_deep_at · last_error_code(null 가능) · last_error · last_counts jsonb(null 금지) · updated_at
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
export type ItasImportTrigger = 'page' | 'interval' | 'manual' | 'home' | 'detail';
export type ItasImportCounts = {
  fetched: number;
  created: number;
  changed: number;
  same: number;
  deleted: number;
  notIt: number;
  rechecked: number;
  rekeyed: number;
  dup: number;
  shifted: number;
  badShape: number;
};
export type ItasPartResult =
  | { state: 'skipped' } // 차지 간격 안 — 방금 누가 받음
  | { state: 'done'; deep: boolean; counts: ItasImportCounts }
  | { state: 'failed'; code: ItasSourceErrorCode | ItasSheetErrorCode; error: string }; // error = 쉬운 말(값 없음)
export type ItasImportResult =
  | { ok: true; app: ItasPartResult; sheet: ItasPartResult; linked: number; lastSuccessAt: { app: string | null; sheet: string | null } }
  | { ok: false; code: 'no_table' | 'db_error'; error: string };
export type ItasImportStateRow = {
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastDeepAt: string | null;
  lastErrorCode: string;
  lastError: string;
};
export type ItasImportState = { app: ItasImportStateRow | null; sheet: ItasImportStateRow | null };

export type HandlingField = 'handler' | 'result' | 'handled' | 'start' | 'end';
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
  work: { status: ItasStatus; handler: string; result: string; updatedAt: string } | null;
  compare: CsCompare; // 앱이 있으면 앱 비교, 없으면 시트 비교
};
export type ItasTicketDetail = ItasListRow & {
  title: string;
  symptom: string;
  notes: string;
  paid: string;
  serial: string;
  grade: string;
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
  linkRule: '' | 'time' | 'asset';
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
