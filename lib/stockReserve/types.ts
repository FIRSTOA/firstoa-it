/**
 * IT 기기 예약 걸기·풀기 — 타입·상수 (설계 docs/tasks/2026-12-10-it-stock-reserve.md §5-4 · RS1~RS22 · 검사실 C1~C16 — C 가 RS 보다 우선).
 * 타입·상수만(실행 코드 없음). server-only 아님 — 화면·서버·저장소 밖 시험이 같이 import.
 *
 * 쓰기 창구 응답 schema = 'it-reserve/1'. 칸을 **더하는 것**은 1 그대로, 칸을 빼거나 뜻을 바꾸면 'it-reserve/2' 로 올리고 영업웹에 먼저 알릴 것.
 * 예약 쓰기 길은 lib/stockReserve/apply.ts applyReservation 하나(영업웹 창구·IT 화면 둘 다).
 */
import type { StockExportDevice } from '@/lib/stockExport/types';

export const STOCK_RESERVE_SCHEMA = 'it-reserve/1' as const;

/** 쓰기 창구 키 환경값 이름(값은 Vercel 에만 — 32자 이상, 읽기 키·확인서 키와 다른 값일 때만 창구가 켜짐) */
export const STOCK_RESERVE_KEY_ENV = 'IT_STOCK_RESERVE_KEY';
/** 키가 같으면 안 되는 다른 창구 키(읽기 창구 · 영업 확인서 가져오기) */
export const STOCK_RESERVE_OTHER_KEY_ENVS: readonly string[] = ['IT_STOCK_EXPORT_KEY', 'SALES_EXPORT_KEY'];
export const STOCK_RESERVE_MIN_KEY_LENGTH = 32;
/** 본문 한도 — 실제로 읽은 바이트 기준(C15) */
export const RESERVE_BODY_MAX_BYTES = 4096;

/** 요청 category — 읽기 창구 devices[].category 그대로(5품목) */
export const RESERVE_CATEGORIES = ['노트북', '데스크탑', '모니터', '빔프로젝트', '기타주변기기'] as const;
export type ReserveCategory = (typeof RESERVE_CATEGORIES)[number];
/**
 * **구글시트에** 예약 칸이 없는 품목(2026-12-10 '전' 검사 실측) — 시트에 쓸 때만 409 not_available(reason 'category')(C3).
 * 앱 DB 로 쓰면(③ W-C) 품목을 안 가림 — 거르는 곳은 apply.ts ③ 한 곳(2026-12-21).
 */
export const RESERVE_NO_COLUMN_CATEGORIES: readonly string[] = ['기타주변기기'];

/** 글자 수 한도(JS .length — 한글·영문은 DB char_length 와 같음) */
export const RESERVE_ASSET_ID_MAX_SALES = 30;
export const RESERVE_ASSET_ID_MAX_IT = 40;
export const RESERVE_BY_MAX_SALES = 20;
export const RESERVE_BY_MAX_IT = 50;
export const RESERVE_EXPECT_BY_MAX = 200;
export const RESERVE_NOTE_MAX = 100;
/** 업체명 글자 한도 · 출고예상일은 오늘부터 이만큼 앞까지(2026-12-18) */
export const RESERVE_CLIENT_MAX = 60;
export const RESERVE_DUE_MAX_AHEAD_DAYS = 365;
export const RESERVE_SALES_ID_MAX = 64;
export const RESERVE_REQUEST_ID_MAX = 64;
/** 응답·실패 본문의 reservedBy 글자 한도(읽기 창구 reservedBy 와 같음) */
export const RESERVE_REPLY_NAME_MAX = 50;
/** 자산 이력 메모에 넣는 메모 글자 */
export const RESERVE_HISTORY_NOTE_MAX = 40;

/** 폭주 막기(RS13·C6) — 영업웹 출처 시도가 최근 60초에 이보다 많으면(자기 포함) rate_limited */
export const RESERVE_RATE_PER_MIN = 10;
export const RESERVE_RATE_WINDOW_MS = 60_000;
/** 잠금(RS9·C5) — 진행 중 줄이 이보다 오래되면 다음 요청이 abandoned 로 버림 / 잠겨 있으면 이만큼 쉬고 한 번 더 */
export const RESERVE_LOCK_STALE_MS = 90_000;
export const RESERVE_LOCK_RETRY_MS = 1_500;
/** 첫 시트 쓰기를 이 시간(요청 시작부터) 안에만 시작 — 쓰기 두 번(칸마다 시간 제한)이 라우트 maxDuration 30초 안에 끝나게 */
export const RESERVE_WRITE_DEADLINE_MS = 15_000;
/** IT 화면 일괄 예약 한 번에(C12 — 20 은 쓰기 분당 한도에 닿음). 넘으면 "나눠 주세요" */
export const RESERVE_IT_BATCH_MAX = 10;

/**
 * 영업웹 풀기 권한(RS8). 사용자 답 Q1 = "요청대로 전부 풀기" → 'all'(C8). 분기 코드는 rules.ts planReservation 에 남겨 둠.
 * 'own' = 영업웹이 건 예약 + 본인 이름 예약만 / 'sales_only' = 영업웹이 건 예약만.
 */
export type SalesCanRelease = 'all' | 'own' | 'sales_only';
export const SALES_CAN_RELEASE: SalesCanRelease = 'all';

/**
 * 예약 업체명·출고예상일을 영업웹과 주고받기(설계 docs/tasks/2026-12-21-reserve-fields-to-sales.md S14 — 2026-12-18 D11·D12 를 대체).
 *  · 'off'  = 어느 창구에도 안 보내고 안 받음(두 칸이 늘 ''·null — 비상 끄기 한 줄. 칸 자체는 남으므로 영업웹이 읽고 있어도 안 깨짐)
 *  · 'read' = 읽기 창구·쓰기 응답 `devices[]`·`device` 에 **보여 주기만**(영업웹이 보낸 client·due 는 지금처럼 조용히 버림)
 *  · 'on'   = 영업웹이 보낸 client·due 도 **받음**(조각 2 — 영업웹이 "그 이름을 다른 뜻으로 안 씁니다" 회신 + 사용자 승인 뒤에만)
 * IT 화면(source 'it')은 이 스위치와 상관없이 늘 업체명 필수·출고예상일 선택(지금 그대로).
 */
export type SalesReserveFields = 'off' | 'read' | 'on';
export const SALES_RESERVE_FIELDS: SalesReserveFields = 'on'; // 2026-12-22 켬 — 영업웹 회신(그 이름 안 씀) + 사용자 승인

export type ReserveSource = 'sales' | 'it';
export type ReserveAction = 'reserve' | 'release';
/** 지금 예약이 어디서 걸렸나 — sales(표식이 영업웹이고 그 이름 = 지금 예약자) · it(그 밖) · unknown(표식을 못 읽음) */
export type ReserveVia = 'sales' | 'it' | 'unknown';

/** 검사를 통과한 요청(rules.ts parseReserveRequest 결과 — 없는 칸은 '') */
export type ReserveRequest = {
  assetId: string;
  category: ReserveCategory;
  action: ReserveAction;
  /** 영업웹 = 보낸 이름(1~20자) · IT = 화면에서 넣은 이름(걸기 1~50자, 풀기는 '' 가능) */
  by: string;
  /** 풀 때 화면에 보였던 예약자(영업웹 풀기 필수) — 걸기면 '' */
  expectBy: string;
  note: string;
  salesId: string;
  requestId: string;
  /** 업체명 — IT 걸기만 필수(1~60자), 그 밖은 '' */
  client: string;
  /** 출고예상일 'YYYY-MM-DD' — IT 걸기에서만 받음(비워도 됨), 그 밖은 '' */
  due: string;
};

export type ReserveWarning = 'assignment_unknown' | 'log_failed';

export type ReserveFailCode =
  | 'bad_request'
  | 'unauthorized'
  | 'not_found'
  | 'not_available'
  | 'already_reserved'
  | 'cannot_release'
  | 'busy'
  | 'rate_limited'
  | 'not_configured'
  | 'sheet_unavailable'
  | 'uncertain'
  | 'internal';

export type ReserveReason =
  | 'status'
  | 'assigned'
  | 'category'
  | 'changed'
  | 'it_reservation'
  | 'locked'
  | 'row_moved'
  | 'off'
  | 'no_table'
  | 'no_reserve_columns'
  | 'quota'
  | 'network'
  | 'formula';

/** 기록 줄의 code — 성공은 ok, 영업웹이 IT 예약(표식 it·unknown)을 풀면 released_it(C9) */
export type ReserveLogCode = 'ok' | 'released_it' | ReserveFailCode;

/** 성공 200 본문 */
export type ReserveOkBody = {
  ok: true;
  schema: typeof STOCK_RESERVE_SCHEMA;
  action: ReserveAction;
  /** false = 이미 그 상태(같은 사람 예약 / 이미 비어 있음) */
  changed: boolean;
  /** 읽기 창구 devices[] 한 줄과 같은 함수(build.ts deviceOf)로 만든 모양 — 내부재고가 아니면 null */
  device: StockExportDevice | null;
  warnings: ReserveWarning[];
};

/** 실패 본문 — message 는 쉬운 말 한 줄(값 없음), 값은 따로 칸 */
export type ReserveFailBody = {
  ok: false;
  schema: typeof STOCK_RESERVE_SCHEMA;
  code: ReserveFailCode;
  message: string;
  reason?: ReserveReason;
  reservedBy?: string;
  reservedVia?: ReserveVia;
  status?: string;
  assignedSalesId?: string;
  field?: string;
  retryAfterSec?: number;
};

/** 앱이 건 예약 표식(it_stock_reserve_marks 한 줄에서 reservedVia 에 필요한 것만) */
export type ReserveMarkView = { source: ReserveSource; byName: string };
/**
 * 표식 한 줄 — 출처·이름 + 업체명·출고예상일(2026-12-21). `client`·`due` 는 글자('' = 없음, due 는 'YYYY-MM-DD').
 * **사람 이름(due_by)·고친 때(due_at)·updated_at 은 여기 넣지 말 것** — 이 타입이 영업웹 창구로 나가는 값의 재료입니다(S7).
 * 그 칸들이 필요한 IT 화면은 따로 `dueAttach.DueMarkRow`(store.readDueMarks)를 씁니다.
 */
export type ReserveMarkRow = ReserveMarkView & { client: string; due: string };
/** 자산번호 열쇠(rules.ts assetKeyOf) → 표식. 읽기 창구·쓰기 응답이 reservedVia 를 같은 함수(rules.ts reservedViaFromMarks)로 */
export type ReserveMarkMap = ReadonlyMap<string, ReserveMarkRow>;

/** 아직 안 나간 영업 확인서에 IT가 배정한 기기(assigned.ts) — salesId = 영업 확인서 id */
export type ReserveAssignmentRef = { salesId: string; deliveryDate: string | null };
