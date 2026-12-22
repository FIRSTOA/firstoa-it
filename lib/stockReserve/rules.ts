/**
 * IT 기기 예약 걸기·풀기 — 판단·검사 (순수, 설계 docs/tasks/2026-12-10-it-stock-reserve.md RS2·RS4~RS8·RS17 · 검사실 C3·C7~C9·C14).
 * import 는 타입·상수·순수 파일만(server-only 아님) — 저장소 밖 Node 시험이 바로 돌림. 시트·DB 호출 없음.
 *
 * 쓰는 곳: apply.ts(쓰기 한 길) · build.ts(읽기 창구 reservedAt·reservedVia — developer B) · 쓰기 라우트.
 */
import { INTERNAL_STOCK_STATUSES } from '@/lib/filters';
import { kstTodayOf } from '@/lib/overhaulSpec/judge';
import { cleanClientName, isValidYmd, parseDueDate } from './due';
import {
  RESERVE_ASSET_ID_MAX_IT,
  RESERVE_ASSET_ID_MAX_SALES,
  RESERVE_BY_MAX_IT,
  RESERVE_BY_MAX_SALES,
  RESERVE_CATEGORIES,
  RESERVE_CLIENT_MAX,
  RESERVE_EXPECT_BY_MAX,
  RESERVE_HISTORY_NOTE_MAX,
  RESERVE_NOTE_MAX,
  RESERVE_REPLY_NAME_MAX,
  RESERVE_REQUEST_ID_MAX,
  RESERVE_SALES_ID_MAX,
  SALES_RESERVE_FIELDS,
  type ReserveAction,
  type ReserveAssignmentRef,
  type ReserveCategory,
  type ReserveFailCode,
  type ReserveMarkMap,
  type ReserveMarkView,
  type ReserveReason,
  type ReserveRequest,
  type ReserveSource,
  type ReserveVia,
  type SalesCanRelease,
} from './types';

// ───────── 자산번호 열쇠 — 잠금·표식이 영업웹·IT 두 길에서 같아야 함(이 함수 하나) ─────────

/** 자산번호 열쇠 = 앞뒤 공백 빼고 대문자 (DB check asset_key = btrim·소문자 없음과 같은 꼴) */
export function assetKeyOf(assetId: string): string {
  return String(assetId ?? '').trim().toUpperCase();
}

// ───────── 본문 검사(RS2·C15) ─────────

/** 제어 문자(C0·DEL·C1) */
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
/** 메모용 — 줄바꿈·탭은 공백으로 바꾸므로 그 셋만 허용 */
const CONTROL_EXCEPT_SPACE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;
/** 보이지 않는 글자(폭 없는 공백·방향 바꾸기) — 이름 비교를 속이지 않게 */
const INVISIBLE = /[​-‏‪-‮⁠-⁯﻿]/;
/** 영업웹 이름 첫 글자 금지(RS2 — 시트 수식·외부 프로그램이 식으로 읽는 꼴) */
const FORMULA_LEAD = /^[=+\-@']/;
const SALES_ID_FORM = /^[A-Za-z0-9_-]+$/;

export type ParseReserveResult = { ok: true; value: ReserveRequest } | { ok: false; field: string };

type TextOpts = { max: number; required: boolean; formulaLead?: boolean; allowBreaks?: boolean };

/** 글 칸 하나 — undefined·null 은 없음, 문자열이 아니면 틀림. 앞뒤 공백 자르고 공백 하나로, NFC */
function textField(v: unknown, opts: TextOpts): { ok: true; value: string } | { ok: false } {
  if (v === undefined || v === null) return opts.required ? { ok: false } : { ok: true, value: '' };
  if (typeof v !== 'string') return { ok: false };
  if ((opts.allowBreaks ? CONTROL_EXCEPT_SPACE : CONTROL).test(v) || INVISIBLE.test(v)) return { ok: false };
  const s = v.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!s) return opts.required ? { ok: false } : { ok: true, value: '' };
  if (s.length > opts.max) return { ok: false };
  if (opts.formulaLead && FORMULA_LEAD.test(s)) return { ok: false };
  return { ok: true, value: s };
}

function isCategory(v: string): v is ReserveCategory {
  return (RESERVE_CATEGORIES as readonly string[]).includes(v);
}

/**
 * 요청 본문 검사 — 영업웹(sales)·IT 화면(it) 둘 다 이 함수. 모르는 칸은 무시.
 * 영업웹: assetId 1~30 · by 1~20(필수) · 풀기 expectBy 필수 · by·expectBy 첫 글자 `= + - @ '` 거절.
 * IT: assetId 1~40 · 걸기 by 1~50(필수) · 풀기 by 선택 · 첫 글자 규칙 없음(예약자는 RAW 로 써서 식이 안 됨 — C15).
 */
export function parseReserveRequest(raw: unknown, source: ReserveSource): ParseReserveResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, field: 'body' };
  const r = raw as Record<string, unknown>;
  const sales = source === 'sales';

  const action = r.action;
  if (action !== 'reserve' && action !== 'release') return { ok: false, field: 'action' };

  const assetId = textField(r.assetId, { max: sales ? RESERVE_ASSET_ID_MAX_SALES : RESERVE_ASSET_ID_MAX_IT, required: true });
  if (!assetId.ok) return { ok: false, field: 'assetId' };

  const categoryRaw = typeof r.category === 'string' ? r.category.trim() : '';
  if (!isCategory(categoryRaw)) return { ok: false, field: 'category' };

  const by = textField(r.by, {
    max: sales ? RESERVE_BY_MAX_SALES : RESERVE_BY_MAX_IT,
    required: sales || action === 'reserve',
    formulaLead: sales,
  });
  if (!by.ok) return { ok: false, field: 'by' };

  let expectBy = '';
  if (action === 'release') {
    const e = textField(r.expectBy, { max: RESERVE_EXPECT_BY_MAX, required: sales, formulaLead: sales });
    if (!e.ok) return { ok: false, field: 'expectBy' };
    expectBy = e.value;
  }

  const note = textField(r.note, { max: RESERVE_NOTE_MAX, required: false, allowBreaks: true });
  if (!note.ok) return { ok: false, field: 'note' };

  const salesId = textField(r.salesId, { max: RESERVE_SALES_ID_MAX, required: false });
  if (!salesId.ok || (salesId.value !== '' && !SALES_ID_FORM.test(salesId.value))) return { ok: false, field: 'salesId' };

  const requestId = textField(r.requestId, { max: RESERVE_REQUEST_ID_MAX, required: false });
  if (!requestId.ok) return { ok: false, field: 'requestId' };

  // 업체명·출고예상일(2026-12-18) — IT 화면의 걸기에서만 받음(업체명 필수, 출고예상일은 비워도 됨).
  // 영업웹 요청이나 풀기에 와도 조용히 버림(it-reserve/1 그대로 — 영업웹이 보내도 안 깨짐)
  let client = '';
  let due = '';
  // 영업웹은 스위치가 'on' 일 때만, 그리고 **선택**(안 보내면 '' — 설계 2026-12-21 S10. 필수로 하면 영업웹이
  // 화면을 고치기 전까지 영업웹 예약이 전부 400 으로 막힘). IT 화면은 예전 그대로 업체명 필수.
  if (action === 'reserve' && (!sales || SALES_RESERVE_FIELDS === 'on')) {
    const c = cleanClientName(r.client, { required: !sales });
    if (!c.ok) return { ok: false, field: 'client' };
    client = c.value;
    const d = parseDueDate(r.due, kstTodayOf(Date.now()), { allowPast: false });
    if (!d.ok) return { ok: false, field: 'due' };
    due = d.value;
  }

  return {
    ok: true,
    value: {
      assetId: assetId.value,
      category: categoryRaw,
      action,
      by: by.value,
      expectBy,
      note: note.value,
      salesId: salesId.value,
      requestId: requestId.value,
      client,
      due,
    },
  };
}

// ───────── 같은 사람(RS7·C7) ─────────

/** 이름 열쇠 = NFC → 공백 모두 제거 → 소문자 */
export function nameKey(name: string): string {
  return String(name ?? '').normalize('NFC').replace(/\s+/g, '').toLowerCase();
}

/** 예약자 글을 괄호·빗금·쉼표·가운뎃점·공백·하이픈으로 나눈 조각 열쇠(2글자 이상만) — `홍길동(OO상사)`·`홍길동/12월` */
export function nameFragments(reservedBy: string): string[] {
  return String(reservedBy ?? '')
    .normalize('NFC')
    .split(/[()（）[\]{}<>\/／\\,，·・ㆍ\s\-‐‑–—]+/)
    .map(nameKey)
    .filter((k) => k.length >= 2);
}

/**
 * 같은 사람인가. 전체 열쇠가 같으면 늘 같음(한 글자 이름 포함).
 * cross(영업웹 이름 ↔ IT 가 적은 예약자, 또는 IT 이름 ↔ 영업웹이 건 예약자)일 때만 예약자 조각 하나가 요청 이름 전체와 같아도 같음(2글자 이상).
 * 요청 이름은 나누지 않음(`김철수 팀장` 과 `이영희 팀장` 이 '팀장' 으로 같아지지 않게).
 */
export function sameReserver(by: string, reservedBy: string, cross: boolean): boolean {
  const k = nameKey(by);
  if (!k) return false;
  if (k === nameKey(reservedBy)) return true;
  if (!cross || k.length < 2) return false;
  return nameFragments(reservedBy).includes(k);
}

/** 풀기 expectBy(화면에 보였던 예약자) = 지금 예약자인가 — 전체 열쇠만. 읽기 창구가 50자로 자른 이름도 같게 봄 */
export function expectMatches(expectBy: string, reservedBy: string): boolean {
  const e = nameKey(expectBy);
  if (!e) return false;
  const cur = String(reservedBy ?? '').trim();
  if (e === nameKey(cur)) return true;
  return cur.length > RESERVE_REPLY_NAME_MAX && e === nameKey(cur.slice(0, RESERVE_REPLY_NAME_MAX));
}

// ───────── reservedVia·reservedAt (RS17 — 쓰기 응답과 읽기 창구가 같은 함수) ─────────

/**
 * 지금 예약이 어디서 걸렸나. 예약자 없음 → null · 표식을 못 읽음(undefined) → 'unknown' ·
 * 표식이 영업웹이고 그 이름 = 지금 예약자 → 'sales' · 그 밖(표식 없음·IT 표식·이름 다름 = 사람이 시트에서 고침) → 'it'.
 */
export function reservedViaOf(reservedBy: string, mark: ReserveMarkView | null | undefined): ReserveVia | null {
  if (!String(reservedBy ?? '').trim()) return null;
  if (mark === undefined) return 'unknown';
  if (mark && mark.source === 'sales' && markNameMatches(reservedBy, mark.byName)) return 'sales';
  return 'it';
}

/**
 * 표식 줄의 이름 = 지금 예약자인가(nameKey 비교 — 공백 다 떼고 소문자). **이 비교는 여기 한 곳**:
 * reservedViaOf · reserveDueFromMarks · dueAttach.reserveExtraOf 가 같이 씀(정규식·글자 사본 금지).
 * 비어 있는지는 보지 않음 — 부르는 쪽이 먼저 걸러 둠.
 */
export function markNameMatches(reservedBy: string, byName: string): boolean {
  return nameKey(byName) === nameKey(reservedBy);
}

/** 표식 지도로 — marks null = 표식을 못 읽음 */
export function reservedViaFromMarks(assetId: string, reservedBy: string, marks: ReserveMarkMap | null): ReserveVia | null {
  return reservedViaOf(reservedBy, marks ? (marks.get(assetKeyOf(assetId)) ?? null) : undefined);
}

/**
 * ★ 영업웹 창구로 내보낼 예약 업체명·출고예상일(설계 2026-12-21 S6·S9) — **거짓말 방지**:
 * 지금 예약자가 비었거나 · 표식을 못 읽었거나(marks null) · 표식 줄이 없거나 · 표식 이름이 지금 예약자와 다르면
 * 남의 예약 업체명이 샐 수 있으므로 ''·null. 스위치가 'off' 면 늘 ''·null.
 * 날짜는 'YYYY-MM-DD' 로 읽히는 것만(그 밖은 null — 거짓 날짜를 만들지 않음).
 */
export function reserveDueFromMarks(
  assetId: string,
  reservedBy: string,
  marks: ReserveMarkMap | null,
): { client: string; due: string | null } {
  const none = { client: '', due: null } as const;
  if (SALES_RESERVE_FIELDS === 'off') return { ...none };
  if (!String(reservedBy ?? '').trim() || !marks) return { ...none };
  const row = marks.get(assetKeyOf(assetId));
  if (!row || !markNameMatches(reservedBy, row.byName)) return { ...none };
  const client = String(row.client ?? '').trim().slice(0, RESERVE_CLIENT_MAX);
  const due = String(row.due ?? '').trim();
  return { client, due: isValidYmd(due) ? due : null };
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * 시트 예약일 보이는 글자 → 'YYYY-MM-DD' (못 읽는 꼴이면 null — 거짓 날짜를 만들지 않음).
 * 꼴: 2026-12-10 · 2026. 12. 10(.) · 2026.12.10 · 2026/12/10 · 26.12.10 (월·일 한 자리도).
 */
export function normalizeReservedDate(text: string | null | undefined): string | null {
  const s = String(text ?? '').trim().replace(/\.\s*$/, '').trim();
  if (!s) return null;
  const m = /^(\d{4}|\d{2})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})$/.exec(s);
  if (!m) return null;
  const y = m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad2(mo)}-${pad2(d)}`;
}

/** 읽기 창구·쓰기 응답 reservedAt — 예약자가 비면 null(C14 — 끊긴 쓰기로 날짜만 남은 줄) */
export function reservedAtOf(reservedBy: string, dateText: string | null | undefined): string | null {
  return String(reservedBy ?? '').trim() ? normalizeReservedDate(dateText) : null;
}

// ───────── 판단(RS4~RS8 · C7~C9 · C14) ─────────

export function isInternalStatus(status: string): boolean {
  return INTERNAL_STOCK_STATUSES.includes(String(status ?? '').trim());
}

export type PlanInput = {
  source: ReserveSource;
  action: ReserveAction;
  by: string;
  expectBy: string;
  salesId: string;
  /** 방금(잠금 안에서) 읽은 시트 예약 칸 */
  current: { by: string; date: string; byFormula: boolean; dateFormula: boolean };
  /** 방금 읽은 줄로 매긴 상태(parseLocationStatus_) */
  status: string;
  /** 표식 — undefined = 못 읽음(또는 표 없음) */
  mark: ReserveMarkView | null | undefined;
  /** 이 기기를 배정한 아직 안 나간 확인서 — null = 없음, undefined = 모름(막지 않음) */
  assignment: readonly ReserveAssignmentRef[] | null | undefined;
  canRelease: SalesCanRelease;
};

export type PlanWriteOp = { kind: 'set'; by: string } | { kind: 'clear'; dateOnly: boolean };

export type PlanResult =
  | {
      kind: 'write';
      op: PlanWriteOp;
      /** 기록 줄 code — 영업웹이 IT 예약(표식 it·unknown)을 풀면 released_it */
      code: 'ok' | 'released_it';
      /** 예약(예약자 칸)이 바뀌나 — dateOnly(날짜만 남은 줄 정리)면 false */
      changesReservation: boolean;
      /** 쓰기 전 예약의 출처(풀기 이력 메모·기록용) */
      prevVia: ReserveVia | null;
    }
  | { kind: 'noop' }
  | {
      kind: 'refuse';
      http: number;
      code: ReserveFailCode;
      reason: ReserveReason | '';
      reservedBy?: string;
      reservedVia?: ReserveVia;
      status?: string;
      assignedSalesId?: string;
    };

const reply = (name: string) => String(name ?? '').trim().slice(0, RESERVE_REPLY_NAME_MAX);

/**
 * 걸기: 예약 칸 수식 → (영업웹) 내부재고 아님 → 지금 예약자 있음(같은 사람 noop / 다른 사람 already_reserved) → (영업웹) 다른 확인서 배정 → 씀.
 * 풀기: 수식 → 예약자 비었음(날짜만 남았으면 날짜만 정리, 아니면 noop) → expectBy ≠ 지금 예약자(changed) → (영업웹) RS8 → 씀.
 * IT 출처: 상태·배정·RS8 검사 없음.
 */
export function planReservation(input: PlanInput): PlanResult {
  const { current } = input;
  const sales = input.source === 'sales';
  const curBy = String(current.by ?? '').trim();
  const curDate = String(current.date ?? '').trim();

  if (current.byFormula || current.dateFormula) {
    return { kind: 'refuse', http: 503, code: 'sheet_unavailable', reason: 'formula' };
  }

  const via = reservedViaOf(curBy, input.mark);

  if (input.action === 'reserve') {
    if (sales && !isInternalStatus(input.status)) {
      return { kind: 'refuse', http: 409, code: 'not_available', reason: 'status', status: String(input.status ?? '').trim() };
    }
    if (curBy) {
      // C7: 조각 일치는 출처가 엇갈릴 때만(영업웹 이름 ↔ IT 예약자, IT 이름 ↔ 영업웹 예약자)
      const cross = sales ? via !== 'sales' : via === 'sales';
      if (sameReserver(input.by, curBy, cross)) return { kind: 'noop' };
      return { kind: 'refuse', http: 409, code: 'already_reserved', reason: '', reservedBy: reply(curBy), reservedVia: via ?? 'it' };
    }
    if (sales && input.assignment && input.assignment.length > 0 && !input.assignment.some((a) => a.salesId === input.salesId)) {
      return { kind: 'refuse', http: 409, code: 'not_available', reason: 'assigned', assignedSalesId: input.assignment[0].salesId };
    }
    return { kind: 'write', op: { kind: 'set', by: input.by }, code: 'ok', changesReservation: true, prevVia: null };
  }

  // 풀기
  if (!curBy) {
    // C14: 끊긴 쓰기로 날짜만 남은 줄 → 날짜만 정리(예약 상태는 그대로 = 응답 changed false)
    if (curDate) return { kind: 'write', op: { kind: 'clear', dateOnly: true }, code: 'ok', changesReservation: false, prevVia: null };
    return { kind: 'noop' };
  }
  if (!expectMatches(input.expectBy, curBy)) {
    return { kind: 'refuse', http: 409, code: 'cannot_release', reason: 'changed', reservedBy: reply(curBy), reservedVia: via ?? 'it' };
  }
  if (sales) {
    const allowed =
      input.canRelease === 'all' ||
      via === 'sales' ||
      (input.canRelease === 'own' && sameReserver(input.by, curBy, true));
    if (!allowed) {
      return { kind: 'refuse', http: 409, code: 'cannot_release', reason: 'it_reservation', reservedBy: reply(curBy), reservedVia: via ?? 'it' };
    }
  }
  return {
    kind: 'write',
    op: { kind: 'clear', dateOnly: false },
    code: sales && via !== 'sales' ? 'released_it' : 'ok',
    changesReservation: true,
    prevVia: via,
  };
}

// ───────── 구글 오류 나누기(RS13·RS15·C4) ─────────

export type SheetErrorInfo = { status: number | null; quota: boolean };

/** 구글 오류에서 HTTP 상태·한도 여부만(문구는 밖으로 안 냄 — 판단에만) */
export function sheetErrorInfo(err: unknown): SheetErrorInfo {
  let status: number | null = null;
  if (typeof err === 'object' && err !== null) {
    const e = err as { status?: unknown; code?: unknown; response?: { status?: unknown } | null };
    for (const v of [e.status, e.response?.status, e.code]) {
      const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{3}$/.test(v) ? Number(v) : NaN;
      if (n >= 400 && n < 600) {
        status = n;
        break;
      }
    }
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return { status, quota: status === 429 || /quota|rate ?limit/i.test(msg) };
}

/**
 * 쓰기 한 번이 실패했을 때 — quota(429·한도: 확실히 안 씀) · definite(408 뺀 4xx: 확실히 안 씀) ·
 * uncertain(5xx·408·시간 초과·끊김 = 응답이 없거나 서버 오류: 썼는지 모름).
 */
export function writeFailKind(info: SheetErrorInfo): 'quota' | 'definite' | 'uncertain' {
  if (info.quota) return 'quota';
  if (info.status !== null && info.status >= 400 && info.status < 500 && info.status !== 408) return 'definite';
  return 'uncertain';
}

// ───────── 쉬운 말(값 없음 — 영업웹 화면에 그대로 보여도 됨) ─────────

export function reserveFailMessage(code: ReserveFailCode, reason?: ReserveReason | ''): string {
  switch (code) {
    case 'bad_request':
      return '요청 모양이 맞지 않아요.';
    case 'unauthorized':
      return '연결 키가 맞지 않아요.';
    case 'not_found':
      return 'IT재고에서 이 기기를 못 찾았어요.';
    case 'not_available':
      if (reason === 'assigned') return '다른 확인서 출고에 배정된 기기예요.';
      if (reason === 'category') return '기타주변기기는 예약할 수 없어요.';
      return '지금 예약할 수 없는 상태의 기기예요.';
    case 'already_reserved':
      return '이미 다른 사람 이름으로 예약돼 있어요.';
    case 'cannot_release':
      if (reason === 'it_reservation') return 'IT 가 건 예약이에요 — IT 팀에 말해 주세요.';
      return '그 사이 예약이 바뀌었어요 — 새로 읽은 뒤 다시 해 주세요.';
    case 'busy':
      if (reason === 'row_moved') return 'IT재고 시트 줄 위치가 방금 바뀌었어요 — 잠시 뒤 다시 해 주세요.';
      return '같은 기기를 다른 곳에서 지금 바꾸는 중이에요 — 잠시 뒤 다시 해 주세요.';
    case 'rate_limited':
      return '예약 요청이 너무 많아요 — 1분 뒤 다시 해 주세요.';
    case 'not_configured':
      if (reason === 'no_table') return 'IT 예약 창구 준비가 아직 안 끝났어요.';
      if (reason === 'no_reserve_columns') return '이 품목 IT재고 시트에 예약 칸이 없어요.';
      return 'IT 예약 창구가 꺼져 있어요.';
    case 'sheet_unavailable':
      if (reason === 'formula') return '이 기기의 예약 칸이 시트 자동 계산(수식)이라 앱에서 못 써요.';
      if (reason === 'quota') return 'IT재고 시트 사용 한도에 걸렸어요 — 1분 뒤 다시 해 주세요.';
      return 'IT재고 시트에 지금 못 써요 — 1분 뒤 다시 해 주세요.';
    case 'uncertain':
      return '예약이 반영됐는지 확인하지 못했어요 — 같은 요청을 한 번 다시 보내 주세요.';
    default:
      return '예약을 처리하지 못했어요 — 잠시 뒤 다시 해 주세요.';
  }
}

/** Retry-After 초 — busy 2 · rate_limited 60 · sheet_unavailable(quota·network) 60 · 그 밖 없음 */
export function retryAfterOf(code: ReserveFailCode, reason?: ReserveReason | ''): number | undefined {
  if (code === 'busy') return 2;
  if (code === 'rate_limited') return 60;
  if (code === 'sheet_unavailable' && (reason === 'quota' || reason === 'network')) return 60;
  return undefined;
}

// ───────── 자산 이력 메모(RS11·C9) ─────────

/**
 * 바뀐 때만 남기는 자산 이력 한 줄 메모.
 * 걸기: `예약 · 홍길동 · 영업웹 · 메모: …` / 풀기: `예약 풂 · 홍길동(풂: 김철수) · 영업웹` /
 * 영업웹이 IT 예약을 풂(C9): `IT 예약 풂 · 영업웹 · 풂: 김철수 · 예약자: 홍길동`.
 */
export function reserveHistoryMemo(x: {
  source: ReserveSource;
  action: ReserveAction;
  by: string;
  prevBy: string;
  note: string;
  releasedIt: boolean;
  /** 풀 때 표식에 있던 업체명·출고예상일(없으면 생략 — 생략하면 예전과 글자까지 같음) */
  due?: { client: string; date: string };
}): string {
  const where = x.source === 'sales' ? '영업웹' : 'IT 화면';
  const by = reply(x.by);
  const prev = reply(x.prevBy);
  const note = String(x.note ?? '').trim().slice(0, RESERVE_HISTORY_NOTE_MAX);
  const tail0 = note ? ` · 메모: ${note}` : '';
  const planned = x.action === 'release' && x.due ? [x.due.client.trim().slice(0, 60), x.due.date.trim().slice(0, 10)].filter(Boolean).join(' ') : '';
  const tail = planned ? `${tail0} · 예정: ${planned}` : tail0;
  if (x.action === 'reserve') return `예약 · ${by} · ${where}${tail}`;
  if (x.releasedIt) return `IT 예약 풂 · 영업웹 · 풂: ${by} · 예약자: ${prev}${tail}`;
  if (x.source === 'sales') return `예약 풂 · ${prev}(풂: ${by}) · 영업웹${tail}`;
  return `예약 풂 · ${prev} · IT 화면${tail}`;
}
