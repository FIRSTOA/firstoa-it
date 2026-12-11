/**
 * 외부AS이관(유지보수업체에 넘긴 고객 AS) 타입 — 순수(서버·브라우저 둘 다 import 가능, server 의존 없음).
 * 설계 docs/tasks/2026-12-11-external-as-transfer.md 「복합기 창구 실제 모양」·K1~K18.
 * 읽기 rows 는 camelCase(35칸), 쓰기 set/before 는 snake_case(24칸) — 이름이 다르니 섞지 말 것.
 */

export const EXTERNAL_AS_SCHEMA = 'external-as/1';

export const EXTERNAL_AS_STATUSES = ['접수대기', '접수완료', '처리중', '완료', '취소'] as const;
export type ExternalAsStatus = (typeof EXTERNAL_AS_STATUSES)[number];
/** 진행중 = 아직 안 끝난 상태 */
export const EXTERNAL_AS_OPEN: readonly ExternalAsStatus[] = ['접수대기', '접수완료', '처리중'];

export type ExternalAsTeam = 'mfp' | 'it';
export type ExternalAsVia = 'backoffice' | 'it';

/** 읽기 창구 rows 한 줄(35칸). 빈 값은 null. 시각 2칸은 DB 글자 그대로(Date 로 바꾸지 말 것 — 지우기 expectUpdatedAt 에 그대로) */
export type ExternalAsRow = {
  id: string;
  transferNo: number | null;
  team: ExternalAsTeam;
  createdVia: ExternalAsVia;
  sheetNo: string | null;
  vendorName: string | null;
  requesterName: string | null;
  receiverName: string | null;
  requestDept: string | null;
  requestType: string | null;
  requestDate: string | null;
  symptom: string | null;
  customerName: string | null;
  modelName: string | null;
  serialNumber: string | null;
  assetNumber: string | null;
  machineLinked: boolean;
  contactName: string | null;
  contactPhone: string | null;
  /** 창구 원문 그대로. 5개 밖이면 보기만(`isKnownStatus` 로 확인) */
  status: string | null;
  sentDate: string | null;
  doneDate: string | null;
  checkerName: string | null;
  checkerDept: string | null;
  resultNote: string | null;
  happyCallDone: boolean;
  ecountEntered: boolean;
  taxInvoiceDone: boolean;
  happyCallNote: string | null;
  memo: string | null;
  handledByName: string | null;
  updatedByName: string | null;
  updatedVia: ExternalAsVia | null;
  createdAt: string | null;
  updatedAt: string | null;
};

/** 쓰기 창구 set/before 에 받는 칸 24개(snake_case) */
export const EXTERNAL_AS_WRITE_FIELDS = [
  'vendor_name', 'request_date', 'requester_name', 'receiver_name', 'request_dept', 'request_type',
  'symptom', 'customer_name', 'model_name', 'serial_number', 'asset_number', 'contact_name', 'contact_phone',
  'status', 'sent_date', 'done_date', 'checker_name', 'checker_dept', 'result_note',
  'happy_call_done', 'happy_call_note', 'ecount_entered', 'tax_invoice_done', 'memo',
] as const;
export type ExternalAsWriteField = (typeof EXTERNAL_AS_WRITE_FIELDS)[number];
export type ExternalAsWriteValue = string | boolean | null;

/** 쓰기 칸 → 읽기 줄 칸(이 이름표로 바뀐 칸 비교·409 안내를 함) */
export const EXTERNAL_AS_FIELD_TO_ROW: Record<ExternalAsWriteField, keyof ExternalAsRow> = {
  vendor_name: 'vendorName',
  request_date: 'requestDate',
  requester_name: 'requesterName',
  receiver_name: 'receiverName',
  request_dept: 'requestDept',
  request_type: 'requestType',
  symptom: 'symptom',
  customer_name: 'customerName',
  model_name: 'modelName',
  serial_number: 'serialNumber',
  asset_number: 'assetNumber',
  contact_name: 'contactName',
  contact_phone: 'contactPhone',
  status: 'status',
  sent_date: 'sentDate',
  done_date: 'doneDate',
  checker_name: 'checkerName',
  checker_dept: 'checkerDept',
  result_note: 'resultNote',
  happy_call_done: 'happyCallDone',
  happy_call_note: 'happyCallNote',
  ecount_entered: 'ecountEntered',
  tax_invoice_done: 'taxInvoiceDone',
  memo: 'memo',
};

/** 화면 칸 이름표(409·400 안내) */
export const EXTERNAL_AS_FIELD_LABEL: Record<ExternalAsWriteField | 'updatedAt', string> = {
  vendor_name: '유지보수업체',
  request_date: '요청일',
  requester_name: '퍼스트 요청자',
  receiver_name: '퍼스트 접수자',
  request_dept: '요청부서',
  request_type: '요청품목',
  symptom: '증상',
  customer_name: '거래처',
  model_name: '모델명',
  serial_number: 'S/N',
  asset_number: '자산번호',
  contact_name: '고객 담당자',
  contact_phone: '고객 연락처',
  status: '상태',
  sent_date: '업체 접수일',
  done_date: '처리일',
  checker_name: '체크자',
  checker_dept: '체크부서',
  result_note: '특이사항',
  happy_call_done: '해피콜',
  happy_call_note: '해피콜 내용',
  ecount_entered: '이카운트',
  tax_invoice_done: '세금계산서',
  memo: '메모',
  updatedAt: '수정 시각',
};

/** 창구를 부른 결과 code — 복합기 오류 글은 버리고 이 code 만 씀 */
export type ExternalAsCode =
  | 'no_config' // 환경값 없음·주소 꼴 틀림(부르지 않음)
  | 'unauthorized' // 401 — 키가 맞지 않음
  | 'not_configured' // 503 — 키 환경값 없음 또는 SQL 전(복합기 쪽)
  | 'db_unavailable' // 503 — 복합기 DB 못 읽음
  | 'rate_limited' // 429
  | 'bad_request' // 400(우리 요청 또는 복합기 검사)
  | 'not_ours' // 403 — IT 건 아님
  | 'not_found' // 404
  | 'conflict' // 409
  | 'internal' // 500
  | 'timeout' // 시간 초과 — 쓰기면 모름
  | 'network' // 끊김 — 쓰기면 모름
  | 'bad_shape' // 응답 모양 달라 아무것도 안 씀
  | 'bad_schema' // schema 가 external-as/1 아님
  | 'write_off' // 쓰기 스위치 꺼짐(창구를 부르지 않음)
  | 'too_big' // 본문 16KB 넘음(부르지 않음)
  | 'no_change' // 바뀐 칸이 없음(부르지 않음)
  | 'bad_input' // 우리 서버가 부르기 전에 거절한 값(이름·칸·필수 칸·확인 칸 등 — 부르지 않음)
  | 'cannot_delete'; // 지울 수 없는 건(IT 가 만든 접수대기만 — 부르지 않음)

/** 목록 읽기 결과 */
export type ExternalAsListResult =
  | { ok: true; rows: ExternalAsRow[]; readAt: string | null; badRows: number; ms: number }
  | { ok: false; code: ExternalAsCode; error: string };

/** 한 건 읽기 결과 — count 0 이면 gone(지워졌거나 없는 건) */
export type ExternalAsOneResult =
  | { ok: true; kind: 'row'; row: ExternalAsRow }
  | { ok: true; kind: 'gone' }
  | { ok: false; code: ExternalAsCode; error: string };

// ───────── 쓰기(②단계) — 서버 액션 입력·결과. 화면은 이 타입만 import(window.ts·actions 의 내부 함수 import 금지) ─────────

export type ExternalAsWriteAction = 'create' | 'update' | 'delete';

/** 칸 이름 — 쓰기 칸(snake_case) 또는 지우기 409 의 'updatedAt' */
export type ExternalAsFieldName = ExternalAsWriteField | 'updatedAt';

/** 사람이 적은 값(snake_case). 서버가 칸 이름·값을 다시 검사·정리함 */
export type ExternalAsSetValues = Partial<Record<ExternalAsWriteField, ExternalAsWriteValue>>;

/**
 * 화면이 창을 열 때(또는 표에서 누를 때) 본 줄의 쓰기 칸 값(snake_case) — **정리하지 않은 원래 값 그대로**.
 * `rules.seenValuesOf(row)` 로 24칸을 통째로 만들어 넘기면 됨(자동 칸 처리일·체크자의 before 도 여기서 꺼냄).
 */
export type ExternalAsSeenValues = Partial<Record<ExternalAsWriteField, ExternalAsWriteValue>>;

/** 해피콜·이카운트·세금계산서 체크 칸 */
export const EXTERNAL_AS_CHECK_FIELDS = ['happy_call_done', 'ecount_entered', 'tax_invoice_done'] as const;
export type ExternalAsCheckField = (typeof EXTERNAL_AS_CHECK_FIELDS)[number];

/** createExternalAs — clientKey = 창을 열 때 crypto.randomUUID(), 성공(또는 duplicate) 전까지 같은 값(같은 내용 다시 보내기에도 그대로) */
export type ExternalAsCreateInput = { set: ExternalAsSetValues; by: string; clientKey: string };

/**
 * updateExternalAs — set = 창의 지금 값(바뀐 칸만이 아니어도 됨 — 서버가 before 와 정리한 값끼리 비교해 다른 칸만 보냄),
 * before = 창을 연 때 본 값(`seenValuesOf(창을 연 때 줄)` — set 의 칸이 before 에 없으면 거절).
 * transferNo = 본 줄의 X-n 숫자(선택 — 주면 응답 줄 번호가 다를 때 "모름"으로 돌려줌).
 */
export type ExternalAsUpdateInput = {
  id: string;
  set: ExternalAsSetValues;
  before: ExternalAsSeenValues;
  by: string;
  transferNo?: number | null;
};

/** setExternalAsStatus — seen 에 status·sent_date·done_date·checker_name 네 칸이 꼭 있어야 함(`seenValuesOf(row)` 그대로 주면 됨) */
export type ExternalAsStatusInput = {
  id: string;
  status: ExternalAsStatus;
  seen: ExternalAsSeenValues;
  by: string;
  transferNo?: number | null;
};

/** toggleExternalAsCheck — seen = 그 칸의 본 값(참거짓), next = 바꿀 값 */
export type ExternalAsCheckInput = {
  id: string;
  field: ExternalAsCheckField;
  next: boolean;
  seen: boolean;
  by: string;
  transferNo?: number | null;
};

/** deleteExternalAs — expectUpdatedAt = 본 줄 updatedAt 글자 그대로, confirmText = 사람이 친 '삭제' */
export type ExternalAsDeleteInput = { id: string; expectUpdatedAt: string; confirmText: string; by: string };

/** 쓰기 성공 — 등록·고치기는 row 로 그 줄을 바꿔 끼움(등록은 맨 위에). **deleted 면 row = 지우기 직전 줄 → 바꿔 끼우지 말고 목록에서 뺌** */
export type ExternalAsWriteOk = {
  ok: true;
  action: ExternalAsWriteAction;
  row: ExternalAsRow;
  /** 등록 — 같은 clientKey 로 이미 등록된 줄(이번 내용은 안 씀) → "이미 등록된 건이에요" */
  duplicate: boolean;
  /** 지우기 성공 */
  deleted: boolean;
};

/**
 * 쓰기 실패. error = 화면에 그대로 보일 쉬운 말(우리 상수로만 만듦 — 복합기 글 없음).
 * - uncertain: 저장됐는지 모름(시간 초과·끊김·503 db_unavailable·5xx·200 인데 줄 모양 다름) → [다시 읽어 확인](getExternalAsOne 한 번),
 *   등록은 [같은 내용 다시 보내기](같은 clientKey). 자동 재시도 없음. 그 밖(4xx·우리가 부르기 전 거절)은 **확실히 안 씀**.
 * - gone: 그 건이 없음(지워졌거나 없는 id) → 목록에서 뺌.
 * - current: 409(또는 지우기 전 확인에서 읽은 줄) — 복합기 지금 줄(읽기와 같은 파서를 통과한 것만). 그 줄로 바꿔 끼우고 다시 열기.
 * - fields·fieldsLabel: 409 다른 칸 / 400·bad_input 문제 칸(쓰기 칸 이름표만).
 * - retryAfterSec: 429 — 몇 초 뒤 다시(안내만, 자동 재시도 없음).
 */
export type ExternalAsWriteFail = {
  ok: false;
  code: ExternalAsCode;
  error: string;
  uncertain: boolean;
  gone?: boolean;
  current?: ExternalAsRow;
  fields?: ExternalAsFieldName[];
  fieldsLabel?: string[];
  retryAfterSec?: number;
};

export type ExternalAsWriteResult = ExternalAsWriteOk | ExternalAsWriteFail;

/** 기기 찾기(K16) 입력 — 자산번호(+ 선택 S/N, 임대리스트를 S/N 으로도 찾음) */
export type ExternalAsDeviceInput = { assetNo: string; serial?: string };

/** 빈 칸만 채울 값(화면이 지금 **빈 칸에만** 넣음) */
export type ExternalAsDeviceSuggest = Partial<Record<'model_name' | 'serial_number' | 'asset_number' | 'customer_name', string>>;

/**
 * 기기 찾기 결과 — 쓰기 0. 키맨 이름·전화·임대 기록 id 없음.
 * stock: IT재고 — found / none(다섯 탭 다 읽고 없음) / unknown(못 읽은 탭이 있어 없다고 못 함) / skip(자산번호 없음·시트 설정 없음) / error(못 읽음)
 * rental: 임대리스트(works → 사본) — found / none / skip(찾을 값 없음) / error(둘 다 못 읽음)
 */
export type ExternalAsDeviceResult =
  | {
      ok: true;
      stock:
        | { state: 'found'; category: string; maker: string; model: string; serial: string }
        | { state: 'none' | 'unknown' | 'skip' | 'error' };
      rental:
        | {
            state: 'found';
            customerName: string;
            site: string;
            model: string;
            serial: string;
            assetNo: string;
            rentalStatus: string;
            /** 이 밖에 찾은 기록 수(다른 업체·끝난 임대 등) */
            others: number;
            /** 임대리스트 사본 기준(works 를 못 읽음 — 늦을 수 있음) */
            fromCopy: boolean;
          }
        | { state: 'none'; fromCopy: boolean }
        | { state: 'skip' | 'error' };
      suggest: ExternalAsDeviceSuggest;
      /** 쉬운 말 안내 한 줄('' = 없음) */
      note: string;
    }
  | { ok: false; code: 'bad_input' | 'error'; error: string };

/** 진단 — 값 없음(칸 이름·종류·건수·HTTP 숫자·code 만) */
export type ExternalAsDiag = {
  configured: {
    url: boolean; // 환경값 있음
    urlShape: 'ok' | 'origin_only' | 'full_read_url' | 'bad' | 'empty'; // 주소 꼴 종류(글자 없음)
    readKey: boolean;
    writeKey: boolean;
    keysDiffer: boolean | null; // 둘 다 있을 때만
  };
  read: {
    http: number | null;
    code: ExternalAsCode | null;
    ms: number;
    schemaOk: boolean | null;
    countIt: number | null;
    countAll: number | null;
    /** 첫 줄의 칸 이름 → 종류(string|number|boolean|null) — 값 없음 */
    shape: Record<string, string> | null;
    missingFields: string[]; // 기대한 35칸 중 첫 줄에 없는 것
    extraFields: string[]; // 첫 줄에 있는데 모르는 칸
    unknownStatusCount: number;
  };
  write: {
    http: number | null;
    code: ExternalAsCode | null;
    ms: number;
    /** 빈 본문 {} → 400 field 'action' 이면 쓰기 키 맞음(아무것도 안 씀) */
    keyOk: boolean;
  };
};

/** 목록 숫자 카드 5개 */
export type ExternalAsKpis = {
  open: number; // 진행중
  openBeforeSent: number; // 진행중 중 업체 접수 전(접수대기)
  late: number; // 진행중이고 7일 이상
  happyCallWait: number;
  billingWait: number;
  thisMonth: number;
  total: number;
};
