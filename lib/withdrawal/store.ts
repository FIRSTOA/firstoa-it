import 'server-only';

/**
 * 반출 보고 표(it_withdrawal_reports) 읽기·쓰기 한 곳 + 카톡 넣기 한 길(설계 W8·W9·§5-3·§5-4·§8 A 보강).
 * - 보고 저장 = INSERT 한 줄(같은 id 두 번 = 23505 → "이미 저장됨"). id 는 서버가 정함(createWithdrawalId).
 * - 카톡 = 이 파일 안 **두 함수**(보고 글 deliverWithdrawalKakao · 사진 추가 알림 deliverWithdrawalPhotoNotice) — enqueueOutbox 를 import 하는 **파일**은 여기뿐.
 *   보고 글(deliverWithdrawalKakao, 보내기·다시 보내기가 둘 다 이 함수):
 *   줄 읽기 → 시험이면 안 감 → sent_at 이 빈 줄만 조건부 update 로 차지(DB 가 준 sent_at 문자열 기억) → outbox 1줄 →
 *   확실한 거절(설정 없음·4xx)만 "내가 차지한 값일 때" 되돌림, 시간 초과·연결 끊김·5xx 는 되돌리지 않고 "발송 여부 확인 필요".
 *   차지한 뒤엔 sent_at 을 다시 쓰지 않음(kakao_error·kakao_tried_at 만).
 *   사진 추가 알림(deliverWithdrawalPhotoNotice, 2026-12-24 — docs/tasks/2026-12-24-withdrawal-add-photos-after-send.md §3):
 *   차지 자리가 **photos[].notice**(SQL 0 — 그 사진들에 {round,state:'sending',at} 를 updated_at 조건부 한 문장으로 찍음),
 *   보고당 WITHDRAWAL_PHOTO_NOTICE_MAX(5)번, 스위치 두 겹(WITHDRAWAL_KAKAO_ENABLED + WITHDRAWAL_PHOTO_NOTICE_ENABLED)을 **차지 전에** 봄.
 *   **message·sent_at·kakao_error·kakao_tried_at 은 한 글자도 안 건드림**(🔁 다시 보내기가 저장된 글을 그대로 보냄).
 * - 표가 없으면(42P01/PGRST205 만) missingTable 오류. 그 밖 오류는 오류. 로그·오류 문구엔 code 만(details 에 행 값이 들어감).
 * - (2026-12-01 블록 C — 설계 docs/tasks/2026-12-01-withdrawal-pull-confirm.md §5-1) 칸 confirm_ids·confirms·missing_units·note.
 *   칸이 아직 없으면(42703/PGRST204 + 그 칸 이름 — isMissingConfirmColumns) 읽기는 옛 칸으로 한 번 더 읽고 confirmColumnsMissing 표시,
 *   쓰기는 confirmColumnsMissing 오류(부르는 쪽이 "SQL 블록 C 먼저"). 옛 보고는 새 칸 기본값([]·'')으로 읽음.
 * - (2026-12-01 ③ go-live-stock) units[].stock = { want, location? }(toStock), 재고 칸만 작게 읽기 readWithdrawalStockView·readWithdrawalStockSource.
 *   재고 차지·결과 기록·위치 넣기·입고 대장 연결 쓰기는 lib/withdrawal/stock.ts 한 곳.
 * - (2026-12-01 확인서 그림 — docs/tasks/2026-12-01-withdrawal-confirm-image.md I11·I14·I22) confirms[].image(경로만)를 읽는 곳은 여기 한 곳
 *   (readStoredConfirms 는 image 를 안 읽음 — draft 에 안 섞이게). 읽을 때 공개 URL 을 만들어 report.confirmImages 로.
 *   나중에 붙이기는 readConfirmImageTarget(원문 confirms + updated_at) → updateWithdrawalConfirms(DB 가 준 updated_at 문자열 그대로 .eq).
 * - (2026-12-02 블록 D — 보낸 보고 취소·다시 쓰기, docs/tasks/2026-12-02-withdrawal-edit-sent.md V2·V5·V7·V11·C8) 칸 voided_at·voided_by·void_reason·replaces_id.
 *   읽기는 D+C → C → 옛 칸 순서로 다시 읽음(isMissingVoidColumns → voidColumnsMissing 표시), 취소·되돌림 쓰기는 voidColumnsMissing 오류("SQL 블록 D 먼저").
 *   취소 = voidWithdrawalReportRow(updated_at 조건부 한 번 — confirm_ids 비움, confirms 사본은 남김), 되돌림 = restoreWithdrawalReportRow.
 *   취소·되돌림·대신 보고 읽기는 카톡(outbox)·시트·저장소를 부르지 않음. 카톡 한 길·INSERT(insertWithdrawalReport)는 그대로.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { enqueueOutbox } from '@/lib/messengerOutbox';
import { createAdminClient, WITHDRAWAL_REPORTS_TABLE } from '@/lib/supabase/server';
import { WITHDRAWAL_KAKAO_ENABLED, WITHDRAWAL_KAKAO_ROOM, WITHDRAWAL_PHOTO_NOTICE_ENABLED, WITHDRAWAL_PHOTO_NOTICE_MAX } from './config';
import { CONFIRM_IMAGE_MAX_PAGES } from './confirmImageRules';
import { companyOtherLabel, storedCompanyOthers } from './companyCheck';
import { readStoredConfirms, readStoredMissing } from './confirmLines';
import { confirmSummaryOf, unitCondition } from './confirmMatch';
import { isWithdrawalCategory } from './matchRules';
import {
  buildWithdrawalPhotoNotice,
  hasPhotoNotice,
  PHOTO_NOTICE_STALE_MS,
  photoNoticeOf,
  withdrawalKakaoState,
} from './message';
import { unreturnedLines } from './returnProgress';
import { isConfirmImagePath, removeWithdrawalFolder, withdrawalPublicUrl } from './storage';
import type {
  ConfirmImageStored,
  MissingUnit,
  ReturnConfirm,
  WithdrawalPhotoNotice,
  WithdrawalCategory,
  WithdrawalCondition,
  WithdrawalConfirmImage,
  WithdrawalEdit,
  WithdrawalListItem,
  WithdrawalPhoto,
  WithdrawalReplacementRef,
  WithdrawalReplacesRef,
  WithdrawalReport,
  WithdrawalStockIssue,
  WithdrawalStockView,
  WithdrawalUnit,
  WithdrawalUnreturnedLine,
} from './types';

const T = WITHDRAWAL_REPORTS_TABLE;

/** 블록 C 전 칸(①단계) — 블록 C 가 없을 때 이것으로 다시 읽음 */
const OLD_REPORT_COLS =
  'id,report_date,company,company_full,region,lease_no,requester,requester_check,reason,author,units,photos,message,is_test,' +
  'sent_at,kakao_error,kakao_tried_at,stock_applied,stock_issues,stock_started_at,receiving_links,prep_event_id,edits,created_at,updated_at';
const REPORT_COLS = `${OLD_REPORT_COLS},confirm_ids,confirms,missing_units,note`;
const OLD_LIST_COLS =
  'id,report_date,company,company_full,region,requester,author,reason,units,photos,is_test,sent_at,kakao_error,stock_applied,stock_issues,created_at,updated_at';
/** 목록은 요약(번호·n/m)만 — confirm_ids·note 는 안 읽음(전송량) */
const LIST_COLS = `${OLD_LIST_COLS},confirms,missing_units`;
/**
 * 블록 D 칸(2026-12-02). REPORT_COLS 자체는 안 바꿈 — insertWithdrawalReport 가 REPORT_COLS 로 돌려받으므로(블록 D 전에도 INSERT 가 되게).
 * 읽기만 VOID_REPORT_COLS → 칸이 없으면 REPORT_COLS → OLD_REPORT_COLS.
 */
const VOID_COLS = 'voided_at,voided_by,void_reason,replaces_id';
const VOID_REPORT_COLS = `${REPORT_COLS},${VOID_COLS}`;
const VOID_LIST_COLS = `${LIST_COLS},voided_at,replaces_id`;

/** 블록 D 칸 이름(낱말 경계) */
const VOID_COLUMN_RE = /(?:^|[^A-Za-z0-9_])(voided_at|voided_by|void_reason|replaces_id)(?:[^A-Za-z0-9_]|$)/;

/**
 * 블록 D 칸이 아직 없음 — code 42703·PGRST204 **이고** 오류 문구에 그 칸 이름(낱말 경계)이 있을 때만(isMissingConfirmColumns 와 같은 방식).
 * 문구는 판정에만(로그·응답엔 code 만). 권한 오류·다른 칸 오류는 오류로. stock.ts claimStock 의 안전망(C8-b)도 이것.
 */
export function isMissingVoidColumns(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err || (err.code !== '42703' && err.code !== 'PGRST204')) return false;
  return VOID_COLUMN_RE.test(String(err.message ?? ''));
}

/** 블록 C 칸 이름(낱말 경계 — note 는 흔한 낱말이라 앞뒤가 영문·숫자·밑줄이 아닐 때만) */
const CONFIRM_COLUMN_RE = /(?:^|[^A-Za-z0-9_])(confirm_ids|confirms|missing_units|note)(?:[^A-Za-z0-9_]|$)/;

/**
 * 블록 C 칸이 아직 없음 — code 42703(undefined_column)·PGRST204(스키마에 칸 없음) **이고** 오류 문구에 그 칸 이름이 있을 때만.
 * (문구는 판정에만 씀 — 로그·응답엔 code 만). 권한 오류·다른 칸 오류는 오류로.
 */
export function isMissingConfirmColumns(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err || (err.code !== '42703' && err.code !== 'PGRST204')) return false;
  return CONFIRM_COLUMN_RE.test(String(err.message ?? ''));
}

type Row = {
  id: string;
  report_date: string;
  company: string;
  company_full: string;
  region: string;
  lease_no: string;
  requester: string;
  requester_check: string;
  reason: string;
  author: string;
  units: unknown;
  photos: unknown;
  message: string;
  is_test: boolean;
  sent_at: string | null;
  kakao_error: string;
  kakao_tried_at: string | null;
  stock_applied: unknown;
  stock_issues: unknown;
  stock_started_at: string | null;
  receiving_links: unknown;
  prep_event_id: string | null;
  edits: unknown;
  created_at: string;
  updated_at: string;
  // 블록 C(없으면 옛 칸으로 읽은 줄 — undefined)
  confirm_ids?: unknown;
  confirms?: unknown;
  missing_units?: unknown;
  note?: unknown;
  // 블록 D(없으면 옛 칸으로 읽은 줄 — undefined)
  voided_at?: string | null;
  voided_by?: unknown;
  void_reason?: unknown;
  replaces_id?: string | null;
};

// ── 오류 ─────────────────────────────────────────────────────

type PgErr = { code?: string; message?: string } | null | undefined;

/** 표가 아직 없음 — 42P01(undefined_table)·PGRST205(스키마에 표 없음) 만. 권한 오류 등은 오류로 */
export function isMissingWithdrawalTable(err: PgErr): boolean {
  return err?.code === '42P01' || err?.code === 'PGRST205';
}

/** 표 오류 → code 만 담은 Error(missingTable·confirmColumnsMissing·voidColumnsMissing 표시). 메시지·details(행 값) 버림 */
function storeError(
  what: string,
  err: PgErr,
): Error & { code?: string; missingTable?: boolean; confirmColumnsMissing?: boolean; voidColumnsMissing?: boolean } {
  const code = err?.code ?? 'unknown';
  return Object.assign(new Error(`${what}(${code})`), {
    code,
    missingTable: isMissingWithdrawalTable(err),
    confirmColumnsMissing: isMissingConfirmColumns(err),
    voidColumnsMissing: isMissingVoidColumns(err),
  });
}

/** storeError 로 던진 오류가 "블록 D 칸 없음"인지(액션이 "SQL 블록 D 먼저"로 돌려줄 때) */
export function isVoidColumnsMissingError(err: unknown): boolean {
  return Boolean((err as { voidColumnsMissing?: boolean } | null)?.voidColumnsMissing);
}

/** storeError 로 던진 오류가 "표 없음"인지(액션이 missingTable 로 돌려줄 때) */
export function isMissingTableError(err: unknown): boolean {
  return Boolean((err as { missingTable?: boolean } | null)?.missingTable);
}

/** storeError 로 던진 오류가 "블록 C 칸 없음"인지(액션이 "SQL 블록 C 먼저"로 돌려줄 때) */
export function isConfirmColumnsMissingError(err: unknown): boolean {
  return Boolean((err as { confirmColumnsMissing?: boolean } | null)?.confirmColumnsMissing);
}

const logCode = (what: string, err: PgErr) => console.warn(`[withdrawal] ${what}`, err?.code ?? 'unknown');

// ── 줄 → 화면 모양 ──────────────────────────────────────────

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * 저장된 stock → { want, location? }(2026-12-01 ③ S5). want 는 true 일 때만 true(모양이 다르면 재고에 안 넣음),
 * location 은 글자이고 비어 있지 않을 때만(옛 보고·카톡만 켜진 사이 보고는 없음 — 넣을 때 상태로 기본값).
 */
function toStock(v: unknown): WithdrawalUnit['stock'] {
  const s = obj(v);
  const location = typeof s.location === 'string' ? s.location.trim() : '';
  return { want: s.want === true, ...(location ? { location } : {}) };
}

/**
 * 저장된 units → 화면 모양. 모양이 다른 항목은 버림(예전 그대로).
 * 블록 C 칸(2026-12-01)은 옛 보고에 없으므로 기본값: condition = unitCondition(broken 으로), accessories [], note ''.
 * confirmLine 은 모양이 맞을 때만, lineAck 는 true 일 때만 남김. stock 은 toStock(위치 칸 — ③).
 */
function toUnits(v: unknown): WithdrawalUnit[] {
  return arr(v)
    .filter((u): u is WithdrawalUnit => {
      const o = obj(u);
      return typeof o.key === 'string' && isWithdrawalCategory(o.category) && !!o.match && typeof o.match === 'object';
    })
    .map((u) => {
      const o = u as unknown as Record<string, unknown>;
      const { confirmLine: _cl, lineAck: _ack, ...rest } = u;
      void _cl;
      void _ack;
      const cl = obj(o.confirmLine);
      const confirmLine = typeof cl.confirmId === 'string' && typeof cl.lineKey === 'string' ? { confirmId: cl.confirmId, lineKey: cl.lineKey } : null;
      return {
        ...rest,
        stock: toStock(o.stock),
        ...(confirmLine ? { confirmLine } : {}),
        ...(o.lineAck === true ? { lineAck: true } : {}),
        condition: unitCondition({ condition: o.condition as WithdrawalCondition | undefined, broken: u.broken === true }),
        accessories: arr(o.accessories).filter((a): a is string => typeof a === 'string'),
        note: typeof o.note === 'string' ? o.note : '',
      };
    });
}

/** 블록 C 칸 → 화면 모양(옛 보고·옛 칸으로 읽은 줄은 [] · '') */
function confirmFields(r: Pick<Row, 'confirm_ids' | 'confirms' | 'missing_units' | 'note'>): {
  confirmIds: string[];
  confirms: ReturnConfirm[];
  missingUnits: MissingUnit[];
  note: string;
} {
  return {
    confirmIds: arr(r.confirm_ids).filter((x): x is string => typeof x === 'string'),
    confirms: readStoredConfirms(r.confirms),
    missingUnits: readStoredMissing(r.missing_units),
    note: typeof r.note === 'string' ? r.note : '',
  };
}

/**
 * 사본 한 칸의 image(경로만) → 모양 검사. pages 는 1~CONFIRM_IMAGE_MAX_PAGES 장, 경로는 **이 보고 폴더 안 cf- 꼴**만(아니면 그 장을 버림).
 * 남는 장이 없거나 capturedAt 이 글자가 아니면 null.
 */
export function readStoredConfirmImage(v: unknown, reportId: string): ConfirmImageStored | null {
  const o = obj(v);
  if (typeof o.capturedAt !== 'string' || !o.capturedAt) return null;
  const pages: ConfirmImageStored['pages'] = [];
  for (const p of arr(o.pages).slice(0, CONFIRM_IMAGE_MAX_PAGES)) {
    const po = obj(p);
    if (!isConfirmImagePath(reportId, po.path)) continue;
    pages.push({ path: po.path as string, at: typeof po.at === 'string' ? po.at : '' });
  }
  return pages.length ? { capturedAt: o.capturedAt, pages } : null;
}

/** 표 confirms 칸(원문) → 확인서 그림 목록(확인서 순서 · URL 은 지금 만듦). 그림 없는 확인서는 빠짐 */
function toConfirmImages(v: unknown, reportId: string): WithdrawalConfirmImage[] {
  const out: WithdrawalConfirmImage[] = [];
  for (const c of arr(v)) {
    const o = obj(c);
    if (typeof o.id !== 'string') continue;
    const img = readStoredConfirmImage(o.image, reportId);
    if (!img) continue;
    out.push({
      confirmId: o.id,
      docNo: typeof o.docNo === 'string' ? o.docNo : '',
      type: typeof o.type === 'string' ? o.type : '',
      capturedAt: img.capturedAt,
      pages: img.pages.map((p) => ({ url: withdrawalPublicUrl(p.path) })),
    });
  }
  return out;
}

function toPhotos(v: unknown): WithdrawalPhoto[] {
  return arr(v).filter((p): p is WithdrawalPhoto => {
    const o = obj(p);
    return typeof o.path === 'string' && typeof o.url === 'string';
  });
}

/** 블록 D 칸 → 화면 모양(옛 칸으로 읽은 줄·살아 있는 보고는 null · '') */
function voidFields(r: Pick<Row, 'voided_at' | 'voided_by' | 'void_reason' | 'replaces_id'>): {
  voidedAt: string | null;
  voidedBy: string;
  voidReason: string;
  replacesId: string | null;
} {
  return {
    voidedAt: typeof r.voided_at === 'string' && r.voided_at ? r.voided_at : null,
    voidedBy: typeof r.voided_by === 'string' ? r.voided_by : '',
    voidReason: typeof r.void_reason === 'string' ? r.void_reason : '',
    replacesId: typeof r.replaces_id === 'string' && r.replaces_id ? r.replaces_id : null,
  };
}

function toReport(r: Row, confirmColumnsMissing = false, voidColumnsMissing = false): WithdrawalReport {
  const requesterCheck = r.requester_check === 'ok' || r.requester_check === 'unavailable' ? r.requester_check : '';
  return {
    ...confirmFields(r),
    confirmImages: toConfirmImages(r.confirms, r.id),
    ...(confirmColumnsMissing ? { confirmColumnsMissing: true as const } : {}),
    ...voidFields(r),
    ...(voidColumnsMissing ? { voidColumnsMissing: true as const } : {}),
    id: r.id,
    reportDate: r.report_date,
    company: r.company,
    companyFull: r.company_full,
    region: r.region,
    leaseNo: r.lease_no,
    requester: r.requester,
    requesterCheck,
    reason: r.reason,
    author: r.author,
    units: toUnits(r.units),
    photos: toPhotos(r.photos),
    message: r.message,
    isTest: r.is_test,
    sentAt: r.sent_at,
    kakaoError: r.kakao_error,
    kakaoTriedAt: r.kakao_tried_at,
    kakao: withdrawalKakaoState({ isTest: r.is_test, sentAt: r.sent_at, kakaoError: r.kakao_error }),
    stockApplied: arr(r.stock_applied).filter((k): k is string => typeof k === 'string'),
    stockIssues: obj(r.stock_issues) as Record<string, WithdrawalStockIssue>,
    stockStartedAt: r.stock_started_at,
    receivingLinks: obj(r.receiving_links) as Record<string, { receivingId: string; at: string }>,
    prepEventId: r.prep_event_id,
    edits: arr(r.edits) as WithdrawalEdit[],
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

type ListRow = Pick<
  Row,
  | 'id'
  | 'report_date'
  | 'company'
  | 'company_full'
  | 'region'
  | 'requester'
  | 'author'
  | 'reason'
  | 'units'
  | 'photos'
  | 'is_test'
  | 'sent_at'
  | 'kakao_error'
  | 'stock_applied'
  | 'stock_issues'
  | 'created_at'
  | 'updated_at'
  | 'confirms'
  | 'missing_units'
  | 'voided_at'
  | 'replaces_id'
>;

/** 목록 한 줄. unreturnedCount 는 목록 전체를 본 뒤(readWithdrawalList — unreturnedLines) 넘겨 줌 */
function toListItem(r: ListRow, unreturnedCount = 0): WithdrawalListItem {
  const units = toUnits(r.units);
  const storedConfirms = readStoredConfirms(r.confirms);
  const confirmSummary = confirmSummaryOf(storedConfirms, units, readStoredMissing(r.missing_units));
  const keys = new Set(units.map((u) => u.key));
  const applied = arr(r.stock_applied).filter((k) => typeof k === 'string' && keys.has(k)).length;
  const issues = Object.keys(obj(r.stock_issues)).filter((k) => keys.has(k)).length;
  const categoryCounts: Partial<Record<WithdrawalCategory, number>> = {};
  for (const u of units) categoryCounts[u.category] = (categoryCounts[u.category] ?? 0) + 1;
  return {
    id: r.id,
    reportDate: r.report_date,
    company: r.company,
    companyFull: r.company_full,
    region: r.region,
    requester: r.requester,
    author: r.author,
    reason: r.reason,
    unitCount: units.length,
    assetIds: units.map((u) => u.assetId).filter(Boolean),
    categoryCounts,
    notInListCount: units.filter((u) => u.match.state === 'not_in_list').length,
    brokenCount: units.filter((u) => u.broken).length,
    photoCount: toPhotos(r.photos).length,
    isTest: r.is_test,
    kakao: withdrawalKakaoState({ isTest: r.is_test, sentAt: r.sent_at, kakaoError: r.kakao_error }),
    kakaoError: r.kakao_error,
    sentAt: r.sent_at,
    stockWantCount: units.filter((u) => u.stock?.want).length,
    stockAppliedCount: applied,
    stockIssueCount: issues,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    confirmSummary,
    voidedAt: typeof r.voided_at === 'string' && r.voided_at ? r.voided_at : null,
    replacesId: typeof r.replaces_id === 'string' && r.replaces_id ? r.replaces_id : null,
    unreturnedCount,
    companyOthers: storedCompanyOthers({ company: r.company, companyFull: r.company_full, confirms: storedConfirms, units }).map(companyOtherLabel),
  };
}

// ── id ───────────────────────────────────────────────────────

/** 새 보고 id(새 보고를 열 때 — /withdrawal/new 가 주소에 둠). 사진 폴더·공개 앨범 키 */
export function createWithdrawalId(): string {
  return randomUUID();
}

/** 기기 열쇠(보고 안에서 겹치지 않게) */
export function newUnitKeys(n: number): string[] {
  const out = new Set<string>();
  while (out.size < n) out.add(randomBytes(4).toString('hex'));
  return [...out];
}

// ── 읽기 ─────────────────────────────────────────────────────

type PgErrFull = { code?: string; message?: string } | null;

/**
 * 보고 하나(없으면 null). 표 없음·읽기 실패는 throw(storeError — isMissingTableError 로 구분).
 * 칸 순서: 블록 D+C → (D 없음) 블록 C → (C 없음) 옛 칸. 블록 C 가 없으면 report.confirmColumnsMissing(화면 "SQL 블록 C 먼저" 띠),
 * 블록 D 가 없으면 report.voidColumnsMissing(취소 단추 대신 "SQL 블록 D 먼저" — 취소 없음으로 읽음).
 * (2026-12-02) 취소된 보고면 대신 쓴 보고(replacement), 대신 쓴 보고면 옛 보고 머리(replaces)를 같이 읽음 — 그 경우에만 한 번씩 더.
 */
export async function readWithdrawalReport(id: string): Promise<WithdrawalReport | null> {
  const supabase = createAdminClient();
  const read = async (cols: string): Promise<{ data: unknown; error: PgErrFull }> => {
    const { data, error } = await supabase.from(T).select(cols).eq('id', id).maybeSingle();
    return { data, error };
  };
  let voidMissing = false;
  let confirmMissing = false;
  let res = await read(VOID_REPORT_COLS);
  if (res.error && isMissingVoidColumns(res.error)) {
    voidMissing = true;
    res = await read(REPORT_COLS);
  }
  if (res.error && isMissingConfirmColumns(res.error)) {
    // 블록 C 가 없으면 블록 D 도 없음(블록 D SQL 이 블록 C 먼저를 확인함)
    voidMissing = true;
    confirmMissing = true;
    res = await read(OLD_REPORT_COLS);
  }
  if (res.error) {
    logCode(voidMissing ? '보고 읽기 실패(옛 칸)' : '보고 읽기 실패', res.error);
    throw storeError('보고를 못 읽었어요', res.error);
  }
  if (!res.data) return null;
  const report = toReport(res.data as unknown as Row, confirmMissing, voidMissing);
  if (voidMissing) return report;
  if (report.voidedAt) report.replacement = await readReplacementOf(report.id);
  if (report.replacesId) report.replaces = await readReplacesHead(report.replacesId);
  return report;
}

// ── (2026-12-02) 취소·대신 쓴 보고 잇기 — 읽기만 ───────────────────────

/**
 * 취소된 보고(oldId)를 대신 쓴 보고 — replaces_id = oldId 이고 **취소 안 된** 것 중 가장 최근 하나(없으면 null).
 * 되돌리기(V7)·다시 쓰기(V9)·대신 보고 보내기(V11)·상세 띠가 이것으로 판단. units 는 V15 나눔용(번호만).
 * 실패는 throw(storeError — 블록 D 전이면 voidColumnsMissing).
 */
export async function readReplacementOf(oldId: string): Promise<WithdrawalReplacementRef | null> {
  const { data, error } = await createAdminClient()
    .from(T)
    .select('id,report_date,company,is_test,sent_at,units')
    .eq('replaces_id', oldId)
    .is('voided_at', null)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1);
  if (error) {
    logCode('대신 쓴 보고 읽기 실패', error);
    throw storeError('대신 쓴 보고를 못 읽었어요', error);
  }
  const r = ((data ?? []) as unknown as Pick<Row, 'id' | 'report_date' | 'company' | 'is_test' | 'sent_at' | 'units'>[])[0];
  if (!r) return null;
  return {
    id: r.id,
    reportDate: r.report_date,
    company: r.company,
    isTest: r.is_test,
    sentAt: r.sent_at,
    units: toUnits(r.units).map((u) => ({ category: u.category, assetId: u.assetId, serial: u.serial })),
  };
}

/**
 * 대신 쓴 보고가 가리키는 옛 보고 머리(회수일·업체·대수·취소됨) — 새 보고 화면 파란 띠·상세. 없으면 null. 실패는 throw.
 * unitCount 는 toUnits 뒤 개수(보내기 정정 줄 C1 과 같은 값 — readWithdrawalReport(oldId).units.length).
 */
export async function readReplacesHead(oldId: string): Promise<WithdrawalReplacesRef | null> {
  const { data, error } = await createAdminClient()
    .from(T)
    .select('id,report_date,company,units,voided_at')
    .eq('id', oldId)
    .maybeSingle();
  if (error) {
    logCode('대신하는 옛 보고 읽기 실패', error);
    throw storeError('대신하는 옛 보고를 못 읽었어요', error);
  }
  if (!data) return null;
  const r = data as unknown as Pick<Row, 'id' | 'report_date' | 'company' | 'units' | 'voided_at'>;
  return {
    id: r.id,
    reportDate: r.report_date,
    company: r.company,
    unitCount: toUnits(r.units).length,
    voided: typeof r.voided_at === 'string' && r.voided_at !== '',
  };
}

// ── ③ 재고 칸만 작게 읽기(2026-12-01 go-live-stock S12·S14) ──────────────

const STOCK_VIEW_COLS = 'stock_applied,stock_issues,stock_started_at,receiving_links,updated_at';
const STOCK_SOURCE_COLS = `id,is_test,report_date,company,units,${STOCK_VIEW_COLS}`;

type StockRow = Pick<Row, 'stock_applied' | 'stock_issues' | 'stock_started_at' | 'receiving_links' | 'updated_at'>;

function toStockView(r: StockRow): WithdrawalStockView {
  return {
    applied: arr(r.stock_applied).filter((k): k is string => typeof k === 'string'),
    issues: obj(r.stock_issues) as Record<string, WithdrawalStockIssue>,
    startedAt: r.stock_started_at,
    receivingLinks: obj(r.receiving_links) as Record<string, { receivingId: string; at: string }>,
    updatedAt: r.updated_at,
  };
}

/** 상세 "📦 IT재고 반영" 상자 갱신용 — 재고 4칸 + updated_at 만(전송량). 없으면 null, 실패는 throw(storeError) */
export async function readWithdrawalStockView(id: string): Promise<WithdrawalStockView | null> {
  const { data, error } = await createAdminClient().from(T).select(STOCK_VIEW_COLS).eq('id', id).maybeSingle();
  if (error) {
    logCode('재고 칸 읽기 실패', error);
    throw storeError('재고 결과를 못 읽었어요', error);
  }
  return data ? toStockView(data as unknown as StockRow) : null;
}

/**
 * (2026-12-02 V14·C5) 대신 쓴 보고의 재고 실행이 쓰는 옛 보고 값 — 옛 보고가 **취소됐고·보냈고·시험 아님**일 때만 채움(아니면 replaces null).
 * applied = 옛 stock_applied 열쇠 원문, appliedUnits = 옛 units 중 열쇠가 applied 에 든 기기의 자산번호·S/N(원문 — 서버 안에서만, 응답·로그에 싣지 말 것).
 * 기기 열쇠는 보고마다 새로 만들므로 새 보고의 같은 기기는 appliedUnits(번호)로 찾음(stock.ts wasAppliedBefore).
 */
export type WithdrawalStockReplaces = {
  reportDate: string;
  company: string;
  applied: string[];
  appliedUnits: { assetId: string; serial: string }[];
};

/** ③ 재고 실행·🔁·입고 대장 넘기기가 읽는 줄(카톡 글·사진·확인서 칸 없음). rawUnits = 저장된 units 원문(위치만 고쳐 다시 쓸 때 — 다른 칸 모양을 안 바꾸게) */
export type WithdrawalStockSource = WithdrawalStockView & {
  id: string;
  isTest: boolean;
  reportDate: string;
  company: string;
  units: WithdrawalUnit[];
  rawUnits: unknown[];
  /** (2026-12-02 V6·C8) 취소한 때 — 있으면 재고 넣기·위치 넣기·입고 대장 넘기기 거절. 블록 D 전이면 null */
  voidedAt: string | null;
  /** (2026-12-02 V14·C5) 대신 쓴 보고면 옛 보고 값(꼬리 바꿔 쓰기), 아니면 null. 블록 D 전이면 null */
  replaces: WithdrawalStockReplaces | null;
};

const STOCK_SOURCE_VOID_COLS = `${STOCK_SOURCE_COLS},voided_at,replaces_id`;

/** 대신 쓴 보고의 옛 보고 값(위 WithdrawalStockReplaces) — 옛 줄이 없거나 취소 안 됨·안 보냄·시험이면 null. 실패는 throw */
async function readStockReplaces(oldId: string): Promise<WithdrawalStockReplaces | null> {
  const { data, error } = await createAdminClient()
    .from(T)
    .select('id,is_test,sent_at,voided_at,report_date,company,units,stock_applied')
    .eq('id', oldId)
    .maybeSingle();
  if (error) {
    logCode('재고용 옛 보고 읽기 실패', error);
    throw storeError('대신하는 옛 보고를 못 읽었어요', error);
  }
  if (!data) return null;
  const r = data as unknown as Pick<Row, 'is_test' | 'sent_at' | 'voided_at' | 'report_date' | 'company' | 'units' | 'stock_applied'>;
  if (r.is_test || !r.sent_at || !r.voided_at) return null;
  const applied = arr(r.stock_applied).filter((k): k is string => typeof k === 'string');
  const set = new Set(applied);
  return {
    reportDate: r.report_date,
    company: r.company,
    applied,
    appliedUnits: toUnits(r.units)
      .filter((u) => set.has(u.key))
      .map((u) => ({ assetId: u.assetId, serial: u.serial })),
  };
}

/**
 * 재고 실행용 줄 읽기(블록 C 칸을 안 읽으므로 블록 C 전에도 됨). 없으면 null, 실패는 throw(storeError).
 * 블록 D 칸이 없으면 옛 칸으로 다시(voidedAt null·replaces null). replaces_id 가 있으면 옛 보고를 한 번 더 읽음(못 읽으면 throw — 꼬리를 잘못 붙이지 않게).
 */
export async function readWithdrawalStockSource(id: string): Promise<WithdrawalStockSource | null> {
  const supabase = createAdminClient();
  const read = async (cols: string): Promise<{ data: unknown; error: PgErrFull }> => {
    const { data, error } = await supabase.from(T).select(cols).eq('id', id).maybeSingle();
    return { data, error };
  };
  let res = await read(STOCK_SOURCE_VOID_COLS);
  if (res.error && isMissingVoidColumns(res.error)) res = await read(STOCK_SOURCE_COLS);
  if (res.error) {
    logCode('재고용 보고 읽기 실패', res.error);
    throw storeError('보고를 못 읽었어요', res.error);
  }
  if (!res.data) return null;
  const r = res.data as unknown as Pick<Row, 'id' | 'is_test' | 'report_date' | 'company' | 'units' | 'voided_at' | 'replaces_id'> & StockRow;
  const v = voidFields(r);
  return {
    ...toStockView(r),
    id: r.id,
    isTest: r.is_test,
    reportDate: r.report_date,
    company: r.company,
    units: toUnits(r.units),
    rawUnits: arr(r.units),
    voidedAt: v.voidedAt,
    replaces: v.replacesId ? await readStockReplaces(v.replacesId) : null,
  };
}

/** 그 id 의 보고 줄이 있는지(사진 올리기·지우기 — 저장된 보고는 사진을 안 바꿈). 실패는 throw */
export async function withdrawalReportExists(id: string): Promise<boolean> {
  const { data, error } = await createAdminClient().from(T).select('id').eq('id', id).maybeSingle();
  if (error) {
    logCode('보고 있음 확인 실패', error);
    throw storeError('보고를 못 읽었어요', error);
  }
  return Boolean(data);
}

// ── 확인서 그림 나중에 붙이기(2026-12-01 I14) ─────────────────────────

/**
 * 확인서 그림을 받을 수 있는지 볼 때 읽는 줄(작게 — id·confirm_ids·confirms·updated_at).
 * - exists false: 보고 줄 없음(안 보낸 보고 — 사진 라우트는 지금 규칙대로 받음)
 * - columnsMissing: 블록 C 칸이 없음(그림을 붙일 사본이 없음)
 * - imaged: 사본에 image 칸이 이미 있는 확인서 id(모양과 상관없이 — "더하기만", 있는 것은 절대 안 바꿈)
 * - rawConfirms: confirms 원문 그대로(붙일 때 다른 칸·다른 확인서를 안 바꾸고 다시 쓰려고)
 * 표 없음·읽기 실패는 throw(storeError — isMissingTableError 로 구분).
 */
export type ConfirmImageTarget =
  | { exists: false }
  | { exists: true; columnsMissing: true }
  | { exists: true; columnsMissing?: undefined; confirmIds: string[]; imaged: string[]; rawConfirms: unknown[]; updatedAt: string };

export async function readConfirmImageTarget(id: string): Promise<ConfirmImageTarget> {
  const supabase = createAdminClient();
  const { data, error } = await supabase.from(T).select('id,confirm_ids,confirms,updated_at').eq('id', id).maybeSingle();
  if (error) {
    if (isMissingConfirmColumns(error)) {
      // 블록 C 전 — 줄이 있는지만
      return (await withdrawalReportExists(id)) ? { exists: true, columnsMissing: true } : { exists: false };
    }
    logCode('확인서 그림 대상 읽기 실패', error);
    throw storeError('보고를 못 읽었어요', error);
  }
  if (!data) return { exists: false };
  const r = data as { confirm_ids: unknown; confirms: unknown; updated_at: string };
  const rawConfirms = arr(r.confirms);
  const imaged: string[] = [];
  for (const c of rawConfirms) {
    const o = obj(c);
    if (typeof o.id === 'string' && o.image !== undefined && o.image !== null) imaged.push(o.id);
  }
  return {
    exists: true,
    confirmIds: arr(r.confirm_ids).filter((x): x is string => typeof x === 'string'),
    imaged,
    rawConfirms,
    updatedAt: r.updated_at,
  };
}

/**
 * confirms 칸만 조건부로 다시 씀 — expectedUpdatedAt = readConfirmImageTarget 이 준 updated_at 문자열 그대로(Date 로 바꾸지 말 것).
 * 그 사이 줄이 바뀌었으면(재고 결과·카톡 표시 등도 updated_at 을 바꿈) false. 실패는 throw(storeError).
 */
export async function updateWithdrawalConfirms(id: string, confirms: unknown[], expectedUpdatedAt: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from(T)
    .update({ confirms })
    .eq('id', id)
    .eq('updated_at', expectedUpdatedAt)
    .select('id');
  if (error) {
    logCode('확인서 그림 붙이기 저장 실패', error);
    throw storeError('확인서 그림을 저장하지 못했어요', error);
  }
  return (data ?? []).length > 0;
}

/**
 * 목록(최근 것부터). 1000줄 넘으면 페이지로 이어 읽음(.range). limit 기본 500·최대 5000, since = 회수일 'YYYY-MM-DD' 이후만.
 * 블록 C 칸이 없으면 옛 칸으로 다시 읽고 confirmColumnsMissing(그때 confirmSummary 는 전부 null).
 * (2026-12-02) 블록 D 칸(voided_at·replaces_id)도 읽음 — 없으면 블록 C 칸으로 다시(voidColumnsMissing, 전부 살아 있는 보고로).
 * 취소된 보고도 목록에 들어감(숨김·`취소 n` 칩·재고 셈 빼기는 화면 — voidedAt).
 * (2026-12-03) unreturned = 지금도 안 들어온 확인서 기기(returnProgress.ts unreturnedLines — 시험·취소 보고 빼고, **이미 읽은 칸만** — 추가 읽기 0).
 * 읽은 보고(최근 limit 건) 안에서만 셈 — 화면이 "최근 n건 안에서"라고 적음. 블록 C 전이면 사본이 없어 빈 목록.
 */
export async function readWithdrawalList(opts: { limit?: number; since?: string } = {}): Promise<{
  items: WithdrawalListItem[];
  unreturned: WithdrawalUnreturnedLine[];
  confirmColumnsMissing: boolean;
  voidColumnsMissing: boolean;
}> {
  const limit = Math.max(1, Math.min(5000, Math.floor(opts.limit ?? 500)));
  const supabase = createAdminClient();
  const out: ListRow[] = [];
  let cols = VOID_LIST_COLS;
  let confirmColumnsMissing = false;
  let voidColumnsMissing = false;
  for (let from = 0; from < limit; ) {
    const to = Math.min(from + 1000, limit) - 1;
    let q = supabase.from(T).select(cols);
    if (opts.since && /^\d{4}-\d{2}-\d{2}$/.test(opts.since)) q = q.gte('report_date', opts.since);
    const { data, error } = await q.order('created_at', { ascending: false }).order('id', { ascending: false }).range(from, to);
    if (error) {
      if (!voidColumnsMissing && isMissingVoidColumns(error)) {
        // 블록 D 전 — 같은 페이지를 블록 C 칸으로 다시(한 번만)
        voidColumnsMissing = true;
        cols = LIST_COLS;
        continue;
      }
      if (!confirmColumnsMissing && isMissingConfirmColumns(error)) {
        // 블록 C 전 — 같은 페이지를 옛 칸으로 다시(한 번만, 블록 D 도 없음)
        confirmColumnsMissing = true;
        voidColumnsMissing = true;
        cols = OLD_LIST_COLS;
        continue;
      }
      logCode('목록 읽기 실패', error);
      throw storeError('반출 보고 목록을 못 읽었어요', error);
    }
    const rows = (data ?? []) as unknown as ListRow[];
    out.push(...rows);
    if (rows.length < to - from + 1) break;
    from += 1000;
  }
  // 미회수 — 목록은 최근 것부터라 뒤집어 저장된 순서(오래된 것 먼저)로
  const { lines: unreturned, byReport } = unreturnedLines(
    [...out].reverse().map((r) => ({
      id: r.id,
      reportDate: r.report_date,
      isTest: r.is_test === true,
      voided: typeof r.voided_at === 'string' && r.voided_at !== '',
      confirms: readStoredConfirms(r.confirms),
      units: toUnits(r.units),
      missing: readStoredMissing(r.missing_units),
    })),
  );
  return { items: out.map((r) => toListItem(r, byReport[r.id] ?? 0)), unreturned, confirmColumnsMissing, voidColumnsMissing };
}

// ── 저장(INSERT 한 줄) ───────────────────────────────────────

/** INSERT 할 칸(서버가 만든 값만 — is_test 는 부르는 쪽이 config 로 정함) */
export type WithdrawalInsertRow = {
  id: string;
  report_date: string;
  company: string;
  company_full: string;
  region: string;
  lease_no: string;
  requester: string;
  requester_check: '';
  reason: string;
  author: string;
  units: WithdrawalUnit[];
  photos: WithdrawalPhoto[];
  message: string;
  is_test: boolean;
  /**
   * 블록 C 칸(2026-12-01) — 확인서·특이사항이 있을 때만 넣음. 넷 다 빼면 옛 칸만 INSERT(블록 C 전 DB 에서도 됨 — 칸 기본값으로 채워짐).
   * 넣었는데 칸이 없으면 throw(isConfirmColumnsMissingError) — 부르는 쪽이 "SQL 블록 C 먼저".
   */
  confirm_ids?: string[];
  confirms?: ReturnConfirm[];
  missing_units?: MissingUnit[];
  note?: string;
  /**
   * (2026-12-02 V11) 대신하는 취소된 보고 id — 부르는 쪽이 옛 보고를 다시 읽어 확인한 뒤에만 넣음(블록 D 칸).
   * 칸이 없으면 throw(isVoidColumnsMissingError) — 보통은 그 전에 옛 보고 읽기에서 "SQL 블록 D 먼저"로 멈춤.
   */
  replaces_id?: string;
};

/**
 * 보고 한 줄 INSERT. 같은 id 가 이미 있으면(23505) duplicate(아무것도 안 씀 — 부르는 쪽이 그 줄을 읽어 "이미 저장됨").
 * 23514(검사 위반)·그 밖 오류는 code 로그 + throw(storeError). 표 없음은 missingTable, 블록 C 칸 없음은 confirmColumnsMissing.
 * 돌려받는 칸: 블록 C 칸을 넣었으면 새 칸까지, 아니면 옛 칸만(블록 C 전 DB 에서 42703 이 안 나게 — 새 칸은 기본값으로 보임).
 */
export async function insertWithdrawalReport(
  row: WithdrawalInsertRow,
): Promise<{ inserted: true; report: WithdrawalReport } | { inserted: false; duplicate: true }> {
  const withConfirm = row.confirm_ids !== undefined || row.confirms !== undefined || row.missing_units !== undefined || row.note !== undefined;
  const { data, error } = await createAdminClient()
    .from(T)
    .insert(row)
    .select(withConfirm ? REPORT_COLS : OLD_REPORT_COLS)
    .single();
  if (error) {
    if (error.code === '23505') return { inserted: false, duplicate: true };
    logCode('보고 저장 실패', error);
    throw storeError('보고를 저장하지 못했어요', error);
  }
  return { inserted: true, report: toReport(data as unknown as Row) };
}

// ── 카톡 한 길 ───────────────────────────────────────────────

/** 차지할 때 먼저 적어 두는 표시 — 성공하면 지움. 처리 중 끊기면 이 글이 남아 "확인 필요"로 보임 */
const KAKAO_ERR_IN_FLIGHT = '발송 여부 확인 필요(처리 중 끊김)';
const kakaoErrUncertain = (why: string) => `발송 여부 확인 필요(${why})`;
const kakaoErrRejected = (why: string) => `카톡 요청 거절(${why})`;
const kakaoErrRevertFailed = (why: string) => `되돌림 실패 — 카톡은 안 감(${why})`;

const ROOM_LABEL = `"${WITHDRAWAL_KAKAO_ROOM}"`;

export type KakaoDelivery =
  /** 카톡 넣음(note: 넣었는데 표시 정리를 못 함 — 화면엔 '확인 필요'로 보일 수 있음) */
  | { kakao: 'sent'; note?: string }
  /** 시험 보고 — outbox 안 부름 */
  | { kakao: 'test' }
  /** 이미 보냄(또는 다른 요청이 먼저 차지) — outbox 안 부름 */
  | { kakao: 'already' }
  /** 확실히 안 감(보냄 표시도 되돌림) → 🔁 다시 보내기 가능 */
  | { kakao: 'failed'; message: string }
  /** 갔는지 모름 / 안 갔는데 되돌리지 못함 → 사람이 카톡방 확인 */
  | { kakao: 'uncertain'; message: string }
  /** 줄 읽기·차지 단계에서 멈춤 — outbox 안 부름, 줄 안 바뀜 */
  | { kakao: 'not_started'; message: string };

type OutboxFailure = { outboxStatus?: number; outboxMaybeQueued?: boolean; message?: string };

/**
 * 보고 하나의 카톡 넣기 — submitWithdrawalReport·retryWithdrawalKakao 가 둘 다 이 함수 하나만 부름.
 * 저장된 message 를 그대로 보냄(글을 다시 만들지 않음). 보고당 outbox INSERT 최대 1번(sent_at 차지).
 */
export async function deliverWithdrawalKakao(id: string): Promise<KakaoDelivery> {
  const supabase = createAdminClient();

  // 1) 차지하기 전에 줄을 먼저 읽음 — 시험 보고는 여기서 끝(스위치는 안 봄, 줄의 is_test 만)
  const { data: cur, error: readErr } = await supabase.from(T).select('id,is_test,sent_at,message').eq('id', id).maybeSingle();
  if (readErr) {
    logCode('카톡 — 보고 읽기 실패', readErr);
    if (isMissingWithdrawalTable(readErr)) throw storeError('보고를 못 읽었어요', readErr);
    return { kakao: 'not_started', message: `보고를 못 읽어서 카톡을 보내지 않았어요(${readErr.code ?? 'unknown'}) — 잠시 뒤 다시 눌러 주세요.` };
  }
  const row = cur as { id: string; is_test: boolean; sent_at: string | null; message: string } | null;
  if (!row) return { kakao: 'not_started', message: '보고를 찾지 못했어요.' };
  if (row.is_test) return { kakao: 'test' };
  if (row.sent_at) return { kakao: 'already' };
  if (!row.message.trim()) return { kakao: 'not_started', message: '보낼 카톡 글이 비어 있어요.' };

  // 2) 차지 — 시험 아님 + sent_at 빈 줄만. DB 가 준 sent_at 문자열을 그대로 기억(되돌림·표시 정리에 .eq 로)
  const now = new Date().toISOString();
  const { data: claimed, error: claimErr } = await supabase
    .from(T)
    .update({ sent_at: now, kakao_tried_at: now, kakao_error: KAKAO_ERR_IN_FLIGHT })
    .eq('id', id)
    .eq('is_test', false)
    .is('sent_at', null)
    .select('sent_at');
  if (claimErr) {
    logCode('카톡 — 보냄 표시(차지) 실패', claimErr);
    return { kakao: 'not_started', message: `보냄 표시를 못 해서 카톡을 보내지 않았어요(${claimErr.code ?? 'unknown'}) — 잠시 뒤 다시 눌러 주세요.` };
  }
  const got = (claimed ?? []) as { sent_at: string | null }[];
  if (!got.length || !got[0].sent_at) return { kakao: 'already' };
  const claimedAt = got[0].sent_at;

  // 3) outbox 한 줄(재시도 없음)
  try {
    await enqueueOutbox(WITHDRAWAL_KAKAO_ROOM, row.message);
  } catch (err) {
    const f = (err ?? {}) as OutboxFailure;
    const maybeQueued = f.outboxMaybeQueued !== false; // 모양을 모르면 "들어갔을 수도"(되돌리지 않음)
    const why = typeof f.outboxStatus === 'number' ? `HTTP ${f.outboxStatus}` : maybeQueued ? (f.message === '시간 초과' ? '시간 초과' : '연결 끊김') : '설정 없음';
    console.warn('[withdrawal] 카톡 넣기 실패', why);

    if (maybeQueued) {
      // 큐에 들어갔을 수도 있음 → 되돌리지 않음(두 번 갈 수 있어서). 표시만 "발송 여부 확인 필요(이유)"
      const { error: markErr } = await supabase.from(T).update({ kakao_error: kakaoErrUncertain(why) }).eq('id', id).eq('sent_at', claimedAt);
      if (markErr) logCode('카톡 — 확인 필요 표시 실패(처리 중 표시가 남음)', markErr);
      return {
        kakao: 'uncertain',
        message: `카톡에 들어갔는지 확실하지 않아요(${why}). 카톡방 ${ROOM_LABEL}에 글이 왔는지 봐 주세요 — 안 왔으면 📋 글 복사로 직접 보내고 [확인함]을 눌러 주세요.`,
      };
    }

    // 확실한 거절 → 내가 차지한 값일 때만 되돌림
    const { data: undone, error: undoErr } = await supabase
      .from(T)
      .update({ sent_at: null, kakao_error: kakaoErrRejected(why) })
      .eq('id', id)
      .eq('sent_at', claimedAt)
      .select('id');
    if (undoErr || !(undone ?? []).length) {
      if (undoErr) logCode('카톡 — 보냄 표시 되돌림 실패', undoErr);
      else console.warn('[withdrawal] 카톡 — 보냄 표시 되돌림 0줄(그 사이 바뀜)');
      const { error: markErr } = await supabase.from(T).update({ kakao_error: kakaoErrRevertFailed(why) }).eq('id', id);
      if (markErr) logCode('카톡 — 되돌림 실패 표시도 실패', markErr);
      return {
        kakao: 'uncertain',
        message: `카톡은 안 갔는데(${why}) '보냄' 표시를 되돌리지 못했어요 — 📋 글 복사로 카톡방 ${ROOM_LABEL}에 직접 보내고 [확인함]을 눌러 주세요.`,
      };
    }
    return {
      kakao: 'failed',
      message: `카톡을 못 보냈어요(${why}) — 보고는 저장됐어요. 🔁 카톡 다시 보내기나 📋 글 복사로 보내 주세요.`,
    };
  }

  // 4) 성공 — sent_at 은 다시 안 씀. 처리 중 표시만 지움
  const { error: doneErr } = await supabase
    .from(T)
    .update({ kakao_error: '', kakao_tried_at: new Date().toISOString() })
    .eq('id', id)
    .eq('sent_at', claimedAt);
  if (doneErr) {
    logCode('카톡 — 넣은 뒤 표시 정리 실패', doneErr);
    return { kakao: 'sent', note: "카톡은 넣었는데 표시를 정리하지 못해 '확인 필요'로 보일 수 있어요 — 카톡방을 보고 [확인함]을 눌러 주세요." };
  }
  return { kakao: 'sent' };
}

// ── 보낸 뒤 사진 더 올리기 + 사진 추가 알림(2026-12-24 — docs/tasks/2026-12-24-withdrawal-add-photos-after-send.md §2·§3) ──
// SQL 0: 쓰는 칸은 이미 있는 photos·edits 두 칸뿐. message·sent_at·kakao_error·kakao_tried_at·units·confirms 는 **안 건드림**.

/** edits 기록 이름(§4) — 원소 모양은 withEdit 그대로(바꾸면 취소·되돌림과 어긋남) */
export const PHOTO_ADD_EDIT_FIELD = '사진 추가';
export const PHOTO_NOTICE_EDIT_FIELD = '사진 카톡';

const PHOTO_TARGET_COLS = 'id,report_date,company,photos,edits,is_test,sent_at,updated_at';
const PHOTO_TARGET_VOID_COLS = `${PHOTO_TARGET_COLS},voided_at`;

type PhotoRow = Pick<Row, 'id' | 'report_date' | 'company' | 'photos' | 'edits' | 'is_test' | 'sent_at' | 'updated_at' | 'voided_at'>;

/** 사진 더 넣기·알리기가 읽는 줄(작게 — 카톡 글·기기·확인서 칸 없음). 블록 D 전이면 취소 칸 없이 다시 읽음(voidedAt null) */
export type PhotoAddTarget =
  | { exists: false }
  | {
      exists: true;
      id: string;
      reportDate: string;
      company: string;
      photos: WithdrawalPhoto[];
      edits: WithdrawalEdit[];
      isTest: boolean;
      sentAt: string | null;
      voidedAt: string | null;
      /** DB 가 준 문자열 그대로(조건부 update 에 .eq — Date 로 바꾸지 말 것) */
      updatedAt: string;
    };

export async function readPhotoAddTarget(id: string): Promise<PhotoAddTarget> {
  const supabase = createAdminClient();
  const read = async (cols: string): Promise<{ data: unknown; error: PgErrFull }> => {
    const { data, error } = await supabase.from(T).select(cols).eq('id', id).maybeSingle();
    return { data, error };
  };
  let res = await read(PHOTO_TARGET_VOID_COLS);
  if (res.error && isMissingVoidColumns(res.error)) res = await read(PHOTO_TARGET_COLS);
  if (res.error) {
    logCode('사진 더 넣기 대상 읽기 실패', res.error);
    throw storeError('보고를 못 읽었어요', res.error);
  }
  if (!res.data) return { exists: false };
  const r = res.data as unknown as PhotoRow;
  return {
    exists: true,
    id: r.id,
    reportDate: r.report_date,
    company: r.company,
    photos: toPhotos(r.photos),
    edits: arr(r.edits) as WithdrawalEdit[],
    isTest: r.is_test,
    sentAt: r.sent_at,
    voidedAt: typeof r.voided_at === 'string' && r.voided_at ? r.voided_at : null,
    updatedAt: r.updated_at,
  };
}

/** 라우트 좁은 예외(add:true)가 보는 상태만 — 줄 있음·취소됨·보냄(photos·edits 는 안 읽음). 실패는 throw */
export type WithdrawalPhotoAddState = { exists: false } | { exists: true; voidedAt: string | null; sentAt: string | null; isTest: boolean };

export async function readWithdrawalPhotoAddState(id: string): Promise<WithdrawalPhotoAddState> {
  const supabase = createAdminClient();
  const read = async (cols: string): Promise<{ data: unknown; error: PgErrFull }> => {
    const { data, error } = await supabase.from(T).select(cols).eq('id', id).maybeSingle();
    return { data, error };
  };
  let res = await read('id,sent_at,is_test,voided_at');
  if (res.error && isMissingVoidColumns(res.error)) res = await read('id,sent_at,is_test');
  if (res.error) {
    logCode('사진 더 넣기 상태 읽기 실패', res.error);
    throw storeError('보고를 못 읽었어요', res.error);
  }
  if (!res.data) return { exists: false };
  const r = res.data as unknown as Pick<Row, 'is_test' | 'sent_at' | 'voided_at'>;
  return {
    exists: true,
    voidedAt: typeof r.voided_at === 'string' && r.voided_at ? r.voided_at : null,
    sentAt: r.sent_at,
    isTest: r.is_test,
  };
}

/** 저장된 보고의 사진 경로만(라우트 DELETE 좁은 예외 — 보고에 **든** 사진이면 거절). 줄이 없으면 null. 실패는 throw */
export async function readWithdrawalPhotoPaths(id: string): Promise<string[] | null> {
  const { data, error } = await createAdminClient().from(T).select('photos').eq('id', id).maybeSingle();
  if (error) {
    logCode('보고 사진 경로 읽기 실패', error);
    throw storeError('보고를 못 읽었어요', error);
  }
  if (!data) return null;
  return toPhotos((data as { photos: unknown }).photos).map((p) => p.path);
}

/**
 * photos(+edits) 두 칸만 조건부로 다시 씀 — expectedUpdatedAt 은 DB 가 준 문자열 그대로(Date 로 바꾸지 말 것).
 * 조건에 `.is('voided_at', null)` 을 거는데 **블록 D 전 DB 에서는 42703** 이라 그때는 그 조건만 빼고 한 번 더(취소 없음으로 — 읽기와 같은 결).
 * 0줄이면 null(그 사이 바뀜 — 재고 반영·카톡 표시도 updated_at 을 바꿈). 실패는 throw(storeError). 돌려주는 값 = 새 updated_at.
 */
async function writePhotoCells(
  id: string,
  patch: { photos: unknown[]; edits?: unknown[] },
  expectedUpdatedAt: string,
  opts: { what: string; requireSent?: boolean },
): Promise<string | null> {
  const supabase = createAdminClient();
  const run = async (withVoid: boolean) => {
    const base = supabase.from(T).update(patch).eq('id', id).eq('updated_at', expectedUpdatedAt);
    const v = withVoid ? base.is('voided_at', null) : base;
    const s = opts.requireSent ? v.eq('is_test', false).not('sent_at', 'is', null) : v;
    return s.select('updated_at');
  };
  let res = await run(true);
  if (res.error && isMissingVoidColumns(res.error)) res = await run(false);
  if (res.error) {
    logCode(opts.what, res.error);
    throw storeError('사진을 저장하지 못했어요', res.error);
  }
  const at = ((res.data ?? []) as { updated_at?: unknown }[])[0]?.updated_at;
  return typeof at === 'string' ? at : null;
}

/**
 * 사진 더 넣기 저장(§6 ①) — photos·edits 두 칸만, **더하기만**(부르는 쪽이 지금 값 + 새 경로로 배열을 만들어 넘김).
 * 폴더 목록으로 통째 교체하지 말 것(사람이 일부러 뺀 사진이 되살아남 — §7-3). 0줄이면 false.
 */
export async function updateWithdrawalPhotos(id: string, photos: unknown[], edits: unknown[], expectedUpdatedAt: string): Promise<boolean> {
  return (await writePhotoCells(id, { photos, edits }, expectedUpdatedAt, { what: '사진 더 넣기 저장 실패' })) !== null;
}

/** 알림 뒤 사진 상태 바꾸기 한 곳(§3-3 ⓑⓒ) — 'revert' 는 notice 를 지워 다시 알릴 수 있게, 기록(edits)은 안 남김 */
type PhotoNoticeFinish = 'sent' | 'uncertain' | 'revert';

/**
 * 차지가 준 updated_at 으로 한 번 → 0줄이면 **다시 읽어 내 round 의 'sending' 이 그대로일 때만 한 번 더**(무한 재시도 금지).
 * 그래도 못 바꾸면 false → 부르는 쪽이 'uncertain'(사람이 카톡방 확인)으로 돌려줌. 조용히 'failed' 로 하지 않음.
 */
async function finishPhotoNotice(
  id: string,
  v: {
    round: number;
    paths: Set<string>;
    /** 차지 전 그 사진의 notice(없었으면 undefined) — 'revert' 는 **그때 값으로 되돌림**(🔁 다시 알리기로 들어온 '모름'을 지워 없애지 않게) */
    prior: Map<string, WithdrawalPhotoNotice | undefined>;
    claimPhotos: readonly WithdrawalPhoto[];
    claimEdits: readonly WithdrawalEdit[];
    claimedUpdatedAt: string;
    kind: PhotoNoticeFinish;
    why: string;
    by: string;
  },
): Promise<boolean> {
  const apply = (photos: readonly WithdrawalPhoto[]): WithdrawalPhoto[] =>
    photos.map((p) => {
      if (!v.paths.has(p.path)) return p;
      if (v.kind === 'revert') {
        const back = v.prior.get(p.path);
        if (back) return { ...p, notice: back };
        const { notice: _notice, ...rest } = p;
        void _notice;
        return rest;
      }
      return { ...p, notice: { round: v.round, state: v.kind, at: new Date().toISOString(), ...(v.why ? { why: v.why } : {}) } };
    });
  const patchOf = (photos: readonly WithdrawalPhoto[], edits: readonly WithdrawalEdit[]) => ({
    photos: apply(photos),
    // 확실한 거절(되돌림)은 기록을 안 남김(§3-3 ⓑ) — 보냈거나 모름일 때만 한 줄
    ...(v.kind === 'revert'
      ? {}
      : { edits: [...edits, { at: new Date().toISOString(), by: v.by, fields: [PHOTO_NOTICE_EDIT_FIELD] }].slice(-200) }),
  });

  if ((await writePhotoCells(id, patchOf(v.claimPhotos, v.claimEdits), v.claimedUpdatedAt, { what: '사진 알림 표시 실패' })) !== null) return true;
  // 0줄 — 그 사이 다른 쓰기(재고 반영 after()·🔁·사진 더 넣기)가 줄을 바꿈. 한 번만 다시 읽어 내 묶음이 그대로일 때만
  const t = await readPhotoAddTarget(id);
  if (!t.exists) return false;
  let mine = 0;
  for (const p of t.photos) {
    if (!v.paths.has(p.path)) continue;
    const n = photoNoticeOf(p);
    if (!n || n.round !== v.round || n.state !== 'sending') return false;
    mine += 1;
  }
  if (!mine) return false;
  return (await writePhotoCells(id, patchOf(t.photos, t.edits), t.updatedAt, { what: '사진 알림 표시 실패(2차)' })) !== null;
}

/**
 * 보낸 보고에 사진을 더 넣은 뒤 **카톡방 `! IT 반출` 에 한 줄 알리기**(§3 — 사용자 답 A1 ⓑ). 사람이 `📨 카톡에 알리기` 를 누를 때만(저절로 안 감).
 * 원글(`message`)·`sent_at`·`kakao_error` 는 **한 글자도 안 건드림** — 차지 자리는 `photos[].notice`(SQL 0).
 * 두 겹으로 중복을 막음: ① 보낼 사진(addedAt 있고 notice 없음)이 0 이면 outbox 를 안 부름 ② 한 문장 조건부 update 로 'sending' 을 찍어 **하나만 이김**.
 * albumUrl 은 부르는 쪽(액션)이 원글과 **같은 siteOrigin()** 으로 만들어 넘김(화면 값 아님 — store 는 headers() 를 안 읽음).
 * opts.retry = `🔁 다시 알리기`(모름으로 남은 묶음을 다시 대상으로 — 두 번 갈 수 있음, §8).
 */
export async function deliverWithdrawalPhotoNotice(
  id: string,
  by: string,
  albumUrl: string,
  opts: { retry?: boolean } = {},
): Promise<KakaoDelivery> {
  // 스위치 두 겹 — DB 를 한 글자도 안 바꾸고 멈춤(§7-8)
  if (!WITHDRAWAL_KAKAO_ENABLED) {
    return { kakao: 'not_started', message: '지금은 카톡 보내기가 꺼져 있어요 — 사진은 보고에 들어갔어요(모아보기 링크로 보여요).' };
  }
  if (!WITHDRAWAL_PHOTO_NOTICE_ENABLED) {
    return { kakao: 'not_started', message: '사진 추가 알림이 꺼져 있어요 — 사진은 보고에 들어갔어요(모아보기 링크로 보여요).' };
  }

  let t: PhotoAddTarget;
  try {
    t = await readPhotoAddTarget(id);
  } catch (err) {
    if (isMissingTableError(err)) throw err;
    const code = (err as { code?: string } | null)?.code ?? 'unknown';
    return { kakao: 'not_started', message: `보고를 못 읽어서 카톡을 보내지 않았어요(${code}) — 잠시 뒤 다시 눌러 주세요.` };
  }
  if (!t.exists) return { kakao: 'not_started', message: '보고를 찾지 못했어요.' };
  if (t.voidedAt) return { kakao: 'not_started', message: '취소한 보고는 카톡으로 알리지 않아요.' };
  if (!t.sentAt) return { kakao: 'not_started', message: '아직 카톡으로 안 보낸 보고예요 — 보고를 먼저 보내 주세요.' };
  if (t.isTest) return { kakao: 'test' };

  const now = Date.now();
  const fresh = (n: { at: string }) => now - Date.parse(n.at) < PHOTO_NOTICE_STALE_MS; // at 이 이상하면 NaN → false(오래된 것으로)
  let maxRound = 0;
  let sendingNow = false;
  const targets: WithdrawalPhoto[] = [];
  const prior = new Map<string, WithdrawalPhotoNotice | undefined>();
  for (const p of t.photos) {
    if (typeof p.addedAt !== 'string' || !p.addedAt) continue;
    if (!hasPhotoNotice(p)) {
      targets.push(p);
      prior.set(p.path, undefined);
      continue;
    }
    const n = photoNoticeOf(p);
    if (!n) continue; // 모양이 깨진 notice — 다시 안 보냄(두 번 가지 않게)
    if (n.round > maxRound) maxRound = n.round;
    if (n.state === 'sending' && fresh(n)) {
      sendingNow = true;
      continue;
    }
    if (opts.retry && (n.state === 'uncertain' || n.state === 'sending')) {
      targets.push(p);
      prior.set(p.path, n);
    }
  }
  if (sendingNow) return { kakao: 'not_started', message: '지금 사진 알림을 보내는 중이에요 — 2분쯤 뒤에 다시 눌러 주세요.' };
  if (!targets.length) return { kakao: 'already' };

  const round = maxRound + 1;
  if (round > WITHDRAWAL_PHOTO_NOTICE_MAX) {
    return {
      kakao: 'not_started',
      message: `카톡 알림은 한 보고에 ${WITHDRAWAL_PHOTO_NOTICE_MAX}번까지예요. 사진은 계속 넣을 수 있고, 모아보기 링크를 열면 다 보여요.`,
    };
  }

  // 차지 — 한 문장 조건부 update(두 요청이 동시에 와도 하나만 이김). 취소·시험·안 보낸 보고는 조건에서 걸러짐
  const paths = new Set(targets.map((p) => p.path));
  const at = new Date().toISOString();
  const claimPhotos: WithdrawalPhoto[] = t.photos.map((p) =>
    paths.has(p.path) ? { ...p, notice: { round, state: 'sending' as const, at } } : p,
  );
  let claimedUpdatedAt: string | null;
  try {
    claimedUpdatedAt = await writePhotoCells(id, { photos: claimPhotos }, t.updatedAt, { what: '사진 알림 차지 실패', requireSent: true });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code ?? 'unknown';
    return { kakao: 'not_started', message: `보낼 표시를 못 해서 카톡을 보내지 않았어요(${code}) — 잠시 뒤 다시 눌러 주세요.` };
  }
  if (!claimedUpdatedAt) {
    return { kakao: 'not_started', message: '그 사이 보고가 바뀌어 카톡을 보내지 않았어요 — 화면을 새로 고쳐 다시 눌러 주세요.' };
  }
  // let 변수는 아래 닫힌 함수 안에서 좁혀진 꼴이 유지되지 않음 — const 로 잡아 둠
  const claimedAt: string = claimedUpdatedAt;
  const claimEdits: readonly WithdrawalEdit[] = t.edits;

  const text = buildWithdrawalPhotoNotice({
    date: t.reportDate,
    company: t.company,
    addedCount: targets.length,
    totalCount: t.photos.length,
    round,
    albumUrl,
  });
  const finish = async (kind: PhotoNoticeFinish, why: string): Promise<boolean> => {
    try {
      return await finishPhotoNotice(id, {
        round,
        paths,
        prior,
        claimPhotos,
        claimEdits,
        claimedUpdatedAt: claimedAt,
        kind,
        why,
        by,
      });
    } catch (err) {
      console.warn('[withdrawal] 사진 알림 표시 중단', (err as { code?: string } | null)?.code ?? 'unknown');
      return false;
    }
  };

  // outbox 한 줄(재시도 없음)
  try {
    await enqueueOutbox(WITHDRAWAL_KAKAO_ROOM, text);
  } catch (err) {
    const f = (err ?? {}) as OutboxFailure;
    const maybeQueued = f.outboxMaybeQueued !== false; // 모양을 모르면 "들어갔을 수도"(되돌리지 않음)
    const why = typeof f.outboxStatus === 'number' ? `HTTP ${f.outboxStatus}` : maybeQueued ? (f.message === '시간 초과' ? '시간 초과' : '연결 끊김') : '설정 없음';
    console.warn('[withdrawal] 사진 추가 알림 넣기 실패', why);

    if (maybeQueued) {
      const marked = await finish('uncertain', why);
      return {
        kakao: 'uncertain',
        message: `사진 알림이 카톡에 들어갔는지 확실하지 않아요(${why}). 카톡방 ${ROOM_LABEL}에 글이 왔는지 봐 주세요 — 왔으면 [확인함], 안 왔으면 🔁 다시 알리기를 눌러 주세요.${marked ? '' : ' (표시를 정리하지 못했어요 — 화면을 새로 고쳐 주세요.)'}`,
      };
    }
    // 확실한 거절 → 내가 찍은 표시를 지워 다시 알릴 수 있게. 못 지우면 조용히 'failed' 로 하지 않고 'uncertain'
    if (!(await finish('revert', why))) {
      return {
        kakao: 'uncertain',
        message: `사진 알림은 안 갔는데(${why}) 표시를 되돌리지 못했어요 — 카톡방 ${ROOM_LABEL}을 보고 [확인함]을 누르거나 화면을 새로 고쳐 주세요.`,
      };
    }
    return { kakao: 'failed', message: `사진 알림을 못 보냈어요(${why}) — 사진은 보고에 들어갔어요. 📨 카톡에 알리기를 다시 눌러 주세요.` };
  }

  if (!(await finish('sent', ''))) {
    return {
      kakao: 'uncertain',
      message: `사진 알림은 카톡에 넣었는데 표시를 정리하지 못했어요 — 카톡방 ${ROOM_LABEL}을 보고 [확인함]을 눌러 주세요.`,
    };
  }
  return { kakao: 'sent' };
}

/**
 * 사람이 카톡방을 보고 [확인함](§3-3 ⓒ) — **outbox 를 부르지 않음**. 모름(uncertain·2분 지난 sending)인 사진만 'sent' 로.
 * expectedUpdatedAt = 화면이 본 updated_at 문자열 그대로.
 */
export type PhotoNoticeConfirmResult = 'done' | 'nothing' | 'changed' | 'not_found';

export async function confirmWithdrawalPhotoNotice(id: string, expectedUpdatedAt: string): Promise<PhotoNoticeConfirmResult> {
  const t = await readPhotoAddTarget(id);
  if (!t.exists) return 'not_found';
  if (t.updatedAt !== expectedUpdatedAt) return 'changed';
  const now = Date.now();
  let changed = 0;
  const next = t.photos.map((p) => {
    const n = photoNoticeOf(p);
    if (!n) return p;
    const stale = !(now - Date.parse(n.at) < PHOTO_NOTICE_STALE_MS);
    if (n.state !== 'uncertain' && !(n.state === 'sending' && stale)) return p;
    changed += 1;
    return { ...p, notice: { round: n.round, state: 'sent' as const, at: new Date().toISOString() } };
  });
  if (!changed) return 'nothing';
  return (await writePhotoCells(id, { photos: next }, expectedUpdatedAt, { what: '사진 알림 확인함 실패' })) !== null ? 'done' : 'changed';
}

/**
 * 사람이 카톡방을 확인한 뒤 [확인함] — outbox 는 부르지 않음(카톡이 새로 가는 길 없음).
 * - 확인 필요(uncertain: sent_at 있음 + kakao_error): expectedSentAt = 화면이 본 sentAt → kakao_error 만 지움
 * - 실패·아직(failed/pending: sent_at 없음): expectedSentAt = null → "직접 보냈어요" = sent_at 을 지금으로(빈 줄일 때만 — 이후 🔁 다시 보내기 막힘)
 * 시험 보고는 안 됨. 바뀐 줄이 없으면 false(그 사이 상태가 바뀜 — 화면이 다시 읽기).
 */
export async function confirmWithdrawalKakaoManually(id: string, expectedSentAt: string | null): Promise<boolean> {
  const supabase = createAdminClient();
  const q =
    expectedSentAt === null
      ? supabase
          .from(T)
          .update({ sent_at: new Date().toISOString(), kakao_error: '' })
          .eq('id', id)
          .eq('is_test', false)
          .is('sent_at', null)
      : supabase.from(T).update({ kakao_error: '' }).eq('id', id).eq('is_test', false).eq('sent_at', expectedSentAt).neq('kakao_error', '');
  const { data, error } = await q.select('id');
  if (error) {
    logCode('카톡 확인함 실패', error);
    throw storeError('표시를 못 바꿨어요', error);
  }
  return (data ?? []).length > 0;
}

// ── 지우기(안 보낸·시험 보고만 — W15) ─────────────────────────

/**
 * 보고 지우기 — sent_at 이 빈 줄만(시험 보고는 늘 빈 줄). 보낸 보고는 거절(카톡 링크가 깨지지 않게).
 * 줄을 지운 뒤 사진 폴더도 지움 — 현장 사진 + 확인서 그림(cf-, I23). 못 지우면 photoError(보고는 지워짐).
 */
export async function deleteUnsentWithdrawalReport(
  id: string,
): Promise<
  | { deleted: true; photosRemoved: number; confirmImagesRemoved: number; photoError?: string }
  | { deleted: false; reason: 'not_found' | 'sent' }
> {
  const supabase = createAdminClient();
  const { data, error } = await supabase.from(T).delete().eq('id', id).is('sent_at', null).select('id');
  if (error) {
    logCode('보고 지우기 실패', error);
    throw storeError('보고를 못 지웠어요', error);
  }
  if (!(data ?? []).length) {
    const exists = await withdrawalReportExists(id);
    return { deleted: false, reason: exists ? 'sent' : 'not_found' };
  }
  try {
    const removed = await removeWithdrawalFolder(id);
    return { deleted: true, photosRemoved: removed.photos, confirmImagesRemoved: removed.confirmImages };
  } catch (err) {
    console.warn('[withdrawal] 지운 보고의 사진 지우기 실패', err instanceof Error ? err.message : 'unknown');
    return {
      deleted: true,
      photosRemoved: 0,
      confirmImagesRemoved: 0,
      photoError: '보고는 지웠는데 사진 파일을 저장소에서 못 지웠어요(용량만 남음).',
    };
  }
}

// ── 보낸 보고 취소·되돌림(2026-12-02 블록 D — V3·V5·V7·C8-a) — 카톡·시트·저장소 호출 0 ─────────

/** 카톡을 넣는 중으로 보는 시간(V3) — 처리 중 표시가 이보다 새로우면 취소를 막음(카톡 되돌림과 엇갈리지 않게) */
const KAKAO_IN_FLIGHT_HOLD_MS = 2 * 60_000;

/** 지금 카톡을 넣는 중인지 — kakao_error 가 처리 중 표시이고 kakao_tried_at 이 2분 안(V3). deliverWithdrawalKakao 는 안 바뀜(읽기만) */
export function withdrawalKakaoInFlight(r: { kakaoError: string; kakaoTriedAt: string | null }, now = Date.now()): boolean {
  if (r.kakaoError !== KAKAO_ERR_IN_FLIGHT) return false;
  const t = Date.parse(r.kakaoTriedAt ?? '');
  return Number.isFinite(t) && now - t < KAKAO_IN_FLIGHT_HOLD_MS;
}

/**
 * 취소 쓰기 — 조건부 update **한 번**(V5): voided_at=지금, voided_by, void_reason, **confirm_ids='{}'**(잠금·반출 끝이 바로 풀림 — confirms 사본·missing_units·units 는 그대로),
 * edits(부르는 쪽이 지금 edits + {at, by, fields:['취소']}). 조건 = 화면이 본 updated_at(문자열 그대로) · 아직 취소 안 됨 · 시험 아님 · 보냄(sent_at 있음).
 * 0줄이면 false(그 사이 바뀜 — 재고 차지·카톡 표시도 updated_at 을 바꿈, C8-a). 실패는 throw(storeError — 블록 D 전이면 voidColumnsMissing).
 */
export async function voidWithdrawalReportRow(
  id: string,
  v: { expectedUpdatedAt: string; by: string; reason: string; edits: unknown[] },
): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from(T)
    .update({ voided_at: new Date().toISOString(), voided_by: v.by, void_reason: v.reason, confirm_ids: [], edits: v.edits })
    .eq('id', id)
    .eq('updated_at', v.expectedUpdatedAt)
    .is('voided_at', null)
    .eq('is_test', false)
    .not('sent_at', 'is', null)
    .select('id');
  if (error) {
    logCode('보고 취소 저장 실패', error);
    throw storeError('보고를 취소하지 못했어요', error);
  }
  return (data ?? []).length > 0;
}

/**
 * 취소 되돌림 쓰기(V7) — voided_* 비움, confirm_ids = 사본(confirms) id 로 되돌림, edits(+ '취소 되돌림').
 * 조건 = 화면이 본 updated_at · 지금 취소돼 있음. 대신 쓴 보고·다른 보고가 가져간 줄 검사는 부르는 쪽(actions)이 먼저. 0줄이면 false. 실패는 throw.
 */
export async function restoreWithdrawalReportRow(
  id: string,
  v: { expectedUpdatedAt: string; confirmIds: string[]; edits: unknown[] },
): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from(T)
    .update({ voided_at: null, voided_by: '', void_reason: '', confirm_ids: v.confirmIds, edits: v.edits })
    .eq('id', id)
    .eq('updated_at', v.expectedUpdatedAt)
    .not('voided_at', 'is', null)
    .select('id');
  if (error) {
    logCode('보고 취소 되돌림 저장 실패', error);
    throw storeError('취소를 되돌리지 못했어요', error);
  }
  return (data ?? []).length > 0;
}
