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
  | 'too_big'; // 본문 16KB 넘음(부르지 않음)

/** 목록 읽기 결과 */
export type ExternalAsListResult =
  | { ok: true; rows: ExternalAsRow[]; readAt: string | null; badRows: number; ms: number }
  | { ok: false; code: ExternalAsCode; error: string };

/** 한 건 읽기 결과 — count 0 이면 gone(지워졌거나 없는 건) */
export type ExternalAsOneResult =
  | { ok: true; kind: 'row'; row: ExternalAsRow }
  | { ok: true; kind: 'gone' }
  | { ok: false; code: ExternalAsCode; error: string };

/** 쓰기 결과(②단계) */
export type ExternalAsWriteResult =
  | { ok: true; action: 'create' | 'update' | 'delete'; row: ExternalAsRow; duplicate: boolean }
  | {
      ok: false;
      code: ExternalAsCode;
      error: string;
      field?: string;
      /** 409 — 복합기가 알려 준 다른 칸(snake_case, 지우기는 'updatedAt') */
      fields?: string[];
      current?: ExternalAsRow;
      /** 시간 초과·끊김·503 db_unavailable·500 = 저장됐는지 모름 → 다시 읽어 확인 */
      uncertain?: boolean;
    };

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
