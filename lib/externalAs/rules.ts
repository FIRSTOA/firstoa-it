/**
 * 외부AS이관 규칙 — 순수(import 는 같은 폴더 types·config 만. 화면('use client')도 import 가능).
 * 복합기 backoffice 의 xaDays·xaLate·xaStatusPatch·xaCleanItValue 와 같은 답을 내게 옮김(날짜만 한국 시각).
 */
import { EXTERNAL_AS_BY_MAX, EXTERNAL_AS_LATE_DAYS } from './config';
import {
  EXTERNAL_AS_FIELD_TO_ROW,
  EXTERNAL_AS_OPEN,
  EXTERNAL_AS_STATUSES,
  EXTERNAL_AS_WRITE_FIELDS,
  type ExternalAsKpis,
  type ExternalAsRow,
  type ExternalAsStatus,
  type ExternalAsWriteField,
  type ExternalAsWriteValue,
} from './types';

// ───────── 날짜 ─────────

/** 오늘(한국) 'YYYY-MM-DD' — new Date().toISOString() 은 아침 9시 전에 하루 어긋남 */
export function kstToday(now: number = Date.now()): string {
  return new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
}

export function isYmd(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

// ───────── 상태 ─────────

export function isKnownStatus(s: string | null | undefined): s is ExternalAsStatus {
  return typeof s === 'string' && (EXTERNAL_AS_STATUSES as readonly string[]).includes(s);
}

/** 진행중(접수대기·접수완료·처리중) — 모르는 상태는 false */
export function isOpen(row: Pick<ExternalAsRow, 'status'>): boolean {
  return isKnownStatus(row.status) && EXTERNAL_AS_OPEN.includes(row.status);
}

/** 경과 날수 — 진행중이면 오늘까지, 끝났으면 처리일까지, 끝났는데 처리일 없으면 null. 모르는 상태·요청일 없음도 null */
export function daysOf(row: Pick<ExternalAsRow, 'requestDate' | 'doneDate' | 'status'>, today: string = kstToday()): number | null {
  if (!isKnownStatus(row.status) || !row.requestDate) return null;
  const open = isOpen(row);
  if (!open && !row.doneDate) return null;
  const end = open ? today : (row.doneDate as string);
  const n = Math.round((Date.parse(end) - Date.parse(row.requestDate)) / 86400000);
  return Number.isFinite(n) ? Math.max(0, n) : null;
}

/** 지연 줄 표시(취소 빼고 경과 7일 이상 — 완료 건도 표시) */
export function isLate(row: Pick<ExternalAsRow, 'requestDate' | 'doneDate' | 'status'>, today: string = kstToday()): boolean {
  const d = daysOf(row, today);
  return row.status !== '취소' && d !== null && d >= EXTERNAL_AS_LATE_DAYS;
}

/** 해피콜 대기 = 완료인데 해피콜 안 함 */
export function isHappyCallWaiting(row: Pick<ExternalAsRow, 'status' | 'happyCallDone'>): boolean {
  return row.status === '완료' && !row.happyCallDone;
}

/** 청구 대기 = 완료인데 이카운트·세금계산서 중 하나라도 안 함 */
export function isBillingWaiting(row: Pick<ExternalAsRow, 'status' | 'ecountEntered' | 'taxInvoiceDone'>): boolean {
  return row.status === '완료' && (!row.ecountEntered || !row.taxInvoiceDone);
}

// ───────── 숫자 카드·거르기 ─────────

export type ExternalAsFilter = {
  team: 'all' | 'it' | 'mfp';
  /** 'open' = 진행중, 'all' = 전체, 그 밖 = 그 상태 하나 */
  status: 'open' | 'all' | ExternalAsStatus;
  vendor: string; // '' = 전체
  search: string;
  /** 숫자 카드를 눌러 고른 거름 */
  card: '' | 'late' | 'happy' | 'billing' | 'month';
};

export const DEFAULT_EXTERNAL_AS_FILTER: ExternalAsFilter = { team: 'all', status: 'open', vendor: '', search: '', card: '' };

function inTeamVendor(rows: ExternalAsRow[], team: ExternalAsFilter['team'], vendor: string): ExternalAsRow[] {
  return rows.filter((r) => (team === 'all' || r.team === team) && (vendor === '' || (r.vendorName ?? '') === vendor));
}

/** 숫자 카드 — 고른 팀·업체 기준. 모르는 상태 줄은 세지 않음 */
export function computeKpis(rows: ExternalAsRow[], opts: { team: ExternalAsFilter['team']; vendor: string; today?: string }): ExternalAsKpis {
  const today = opts.today ?? kstToday();
  const month = today.slice(0, 7);
  const base = inTeamVendor(rows, opts.team, opts.vendor).filter((r) => isKnownStatus(r.status));
  const open = base.filter(isOpen);
  return {
    open: open.length,
    openBeforeSent: open.filter((r) => r.status === '접수대기').length,
    late: open.filter((r) => isLate(r, today)).length,
    happyCallWait: base.filter(isHappyCallWaiting).length,
    billingWait: base.filter(isBillingWaiting).length,
    thisMonth: base.filter((r) => (r.requestDate ?? '').startsWith(month)).length,
    total: base.length,
  };
}

function searchText(r: ExternalAsRow): string {
  return [
    r.transferNo !== null ? `x-${r.transferNo} x${r.transferNo}` : '',
    r.sheetNo,
    r.vendorName,
    r.customerName,
    r.requesterName,
    r.receiverName,
    r.requestDept,
    r.requestType,
    r.symptom,
    r.modelName,
    r.serialNumber,
    r.assetNumber,
    r.contactName,
    r.contactPhone,
    r.checkerName,
    r.resultNote,
    r.happyCallNote,
    r.memo,
  ]
    .filter((v): v is string => typeof v === 'string' && v !== '')
    .join(' ')
    .toLowerCase();
}

/** 목록 거르기(화면 위 칩·고르기·검색·카드). 모르는 상태 줄은 '전체'에서만 보임 */
export function filterRows(rows: ExternalAsRow[], f: ExternalAsFilter, today: string = kstToday()): ExternalAsRow[] {
  const q = f.search.trim().toLowerCase();
  const month = today.slice(0, 7);
  return inTeamVendor(rows, f.team, f.vendor).filter((r) => {
    if (f.status === 'open') {
      if (!isOpen(r)) return false;
    } else if (f.status !== 'all' && r.status !== f.status) return false;
    if (f.card === 'late' && !(isOpen(r) && isLate(r, today))) return false;
    if (f.card === 'happy' && !isHappyCallWaiting(r)) return false;
    if (f.card === 'billing' && !isBillingWaiting(r)) return false;
    if (f.card === 'month' && !(r.requestDate ?? '').startsWith(month)) return false;
    return q === '' || searchText(r).includes(q);
  });
}

/** 유지보수업체 고르기 목록(이름 가나다) */
export function vendorOptions(rows: ExternalAsRow[]): string[] {
  const s = new Set<string>();
  for (const r of rows) if (r.vendorName) s.add(r.vendorName);
  return [...s].sort((a, b) => a.localeCompare(b, 'ko'));
}

// ───────── 권한(화면·서버 같이 씀) ─────────

/** 고칠 수 있나 = 우리(IT)가 만든 팀 건이고 상태를 아는 줄 */
export function canEdit(row: Pick<ExternalAsRow, 'team' | 'status'>): boolean {
  return row.team === 'it' && isKnownStatus(row.status);
}

/** K13 / E2 추천 — IT 가 만든 건 중 접수대기만 지움. 나머지는 상태를 '취소'로 */
export function canDelete(row: Pick<ExternalAsRow, 'team' | 'createdVia' | 'status'>): boolean {
  return row.team === 'it' && row.createdVia === 'it' && row.status === '접수대기';
}

// ───────── 값 정리(복합기 xaCleanItValue 와 같은 답) ─────────

const BOOL_FIELDS: readonly ExternalAsWriteField[] = ['happy_call_done', 'ecount_entered', 'tax_invoice_done'];
const LONG_FIELDS: readonly ExternalAsWriteField[] = ['symptom', 'result_note', 'happy_call_note', 'memo'];
const DATE_FIELDS: readonly ExternalAsWriteField[] = ['request_date', 'sent_date', 'done_date'];
const REQUIRED_FIELDS: readonly ExternalAsWriteField[] = ['symptom', 'customer_name'];
const SHORT_MAX = 200;
const LONG_MAX = 2000;

export function isWriteField(v: string): v is ExternalAsWriteField {
  return (EXTERNAL_AS_WRITE_FIELDS as readonly string[]).includes(v);
}

export function cleanWriteValue(
  field: ExternalAsWriteField,
  v: unknown,
): { ok: true; value: ExternalAsWriteValue } | { ok: false } {
  if (BOOL_FIELDS.includes(field)) return typeof v === 'boolean' ? { ok: true, value: v } : { ok: false };
  if (v !== null && typeof v !== 'string') return { ok: false };
  const mustHave = REQUIRED_FIELDS.includes(field) || field === 'status' || field === 'request_date';
  if (v === null) return mustHave ? { ok: false } : { ok: true, value: null };
  const long = LONG_FIELDS.includes(field);
  const raw = long
    ? // eslint-disable-next-line no-control-regex
      v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    : // eslint-disable-next-line no-control-regex
      v.replace(/[\u0000-\u001f\u007f]/g, ' ');
  const t = raw.trim();
  const out = t === '' ? '' : field === 'asset_number' ? t.toUpperCase() : t;
  if (out === '') return mustHave ? { ok: false } : { ok: true, value: null };
  if (out.length > (long ? LONG_MAX : SHORT_MAX)) return { ok: false };
  if (field === 'status' && !isKnownStatus(out)) return { ok: false };
  if (DATE_FIELDS.includes(field) && !isYmd(out)) return { ok: false };
  return { ok: true, value: out };
}

/** 등록자 이름(by) — 제어 문자 → 공백, 앞뒤 공백 뗌, 1~20자. 아니면 null */
export function cleanBy(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return s.length >= 1 && s.length <= EXTERNAL_AS_BY_MAX ? s : null;
}

// ───────── 바뀐 칸 계산(K8) ─────────

export type ChangePlan =
  | { ok: true; set: Partial<Record<ExternalAsWriteField, ExternalAsWriteValue>>; before: Partial<Record<ExternalAsWriteField, ExternalAsWriteValue>> }
  | { ok: false; badField: ExternalAsWriteField };

/**
 * 창을 연 때 본 줄(seen)과 사람이 적은 값(next)을 정리한 값끼리 비교해 다른 칸만 set 에.
 * before = 본 줄 그 칸의 원래 값 **그대로**(정리하지 않음 — 복합기가 그대로 비교). set 이 비면 부르는 쪽이 "바뀐 게 없어요".
 */
export function changedFields(
  seen: ExternalAsRow,
  next: Partial<Record<ExternalAsWriteField, ExternalAsWriteValue>>,
): ChangePlan {
  const set: Partial<Record<ExternalAsWriteField, ExternalAsWriteValue>> = {};
  const before: Partial<Record<ExternalAsWriteField, ExternalAsWriteValue>> = {};
  for (const f of EXTERNAL_AS_WRITE_FIELDS) {
    if (!(f in next)) continue;
    const c = cleanWriteValue(f, next[f]);
    if (!c.ok) return { ok: false, badField: f };
    const seenRaw = seen[EXTERNAL_AS_FIELD_TO_ROW[f]] as ExternalAsWriteValue | undefined;
    const seenVal: ExternalAsWriteValue = seenRaw === undefined ? null : seenRaw;
    const sc = cleanWriteValue(f, seenVal);
    const seenNorm = sc.ok ? sc.value : seenVal;
    if (seenNorm === c.value) continue;
    set[f] = c.value;
    before[f] = seenVal;
  }
  return { ok: true, set, before };
}

// ───────── 상태 바꿀 때 자동 칸(K9) ─────────

/**
 * 상태를 바꿀 때 같이 채울 칸(비어 있을 때만). 오늘 = 서버가 넘긴 한국 날짜.
 * 접수완료·처리중 + 업체 접수일 빔 → 오늘 / 완료 + 처리일 빔 → 오늘 / 완료 + 체크자 빔 → by.
 */
export function statusPatch(
  row: Pick<ExternalAsRow, 'sentDate' | 'doneDate' | 'checkerName'>,
  next: ExternalAsStatus,
  today: string,
  by: string,
): Partial<Record<ExternalAsWriteField, ExternalAsWriteValue>> {
  const p: Partial<Record<ExternalAsWriteField, ExternalAsWriteValue>> = { status: next };
  if ((next === '접수완료' || next === '처리중') && !row.sentDate) p.sent_date = today;
  if (next === '완료') {
    if (!row.doneDate) p.done_date = today;
    if (!row.checkerName) p.checker_name = by;
  }
  return p;
}
