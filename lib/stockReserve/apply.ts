import 'server-only';

/**
 * IT 기기 예약 걸기·풀기 — **한 길** (설계 docs/tasks/2026-12-10-it-stock-reserve.md §6-1 · RS4~RS20 · 검사실 C1~C16 — C 가 우선).
 * 영업웹 쓰기 창구(app/api/export/it-stock/reserve/route.ts, source 'sales')와 IT 화면 서버 액션(source 'it')이 **이것만** 부름.
 * IT재고 시트 예약 칸을 쓰는 곳은 여기서 부르는 lib/inventory/sheets.ts writeReservation 하나.
 *
 * 순서: 본문 검사 → 설정 → 잠금(= 기록 줄, 줄 읽기 전 — C5) → 폭주(영업웹, 자기 줄 넣은 뒤 셈 — C6) → 품목(기타주변기기 거절 — C3)
 *   → 확인서 배정(영업웹 걸기만, 줄 읽기 전 — RS5·RS10) → 표식 → **시트 줄 읽기 → 판단(동기) → 시트 쓰기**(사이에 다른 await 없음 — C1)
 *   → 표식 → 기록 마침(잠금 풂) → 자산 이력(바뀐 때만).
 * SQL 전(표 없음 42P01·PGRST205)만: 영업웹 = 503 no_table, IT = 잠금·기록·표식 없이 줄 확인 쓰기(C13). 그 밖 DB 오류는 쓰지 않고 거절.
 * 로그 = `[it-stock-reserve] …` + 단계·HTTP 상태·오류 code 만(자산번호·이름·메모·키 없음 — RS19).
 */
import { DATA_SOURCE } from '@/lib/dataSource';
import { logAssetMovement } from '@/lib/inventory/movements';
import {
  isInventorySheetConfigured,
  isReservationWriteError,
  isSheetWriteRefused,
  readReservationRow,
  reservationAssetAfter,
  writeReservation,
  type ReservationTarget,
} from '@/lib/inventory/sheets';
import { deviceOf } from '@/lib/stockExport/build';
import type { StockExportDevice } from '@/lib/stockExport/types';
import { loadStockForecastData, type ForecastLoadResult } from '@/lib/stockForecast/load';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import type { Asset } from '@/lib/types';
import { openAssignments } from './assigned';
import {
  assetKeyOf,
  isInternalStatus,
  parseReserveRequest,
  planReservation,
  reserveFailMessage,
  reserveHistoryMemo,
  retryAfterOf,
  sheetErrorInfo,
  writeFailKind,
  type PlanResult,
} from './rules';
import { claimLock, countRecentSales, deleteMark, finishLog, readMark, upsertMark, type MarkDue, type ReserveLogFinish } from './store';
import {
  RESERVE_NO_COLUMN_CATEGORIES,
  RESERVE_RATE_PER_MIN,
  RESERVE_WRITE_DEADLINE_MS,
  SALES_CAN_RELEASE,
  type ReserveAction,
  type ReserveAssignmentRef,
  type ReserveFailCode,
  type ReserveMarkView,
  type ReserveReason,
  type ReserveRequest,
  type ReserveSource,
  type ReserveVia,
  type ReserveWarning,
} from './types';

export type ApplyReservationInput = {
  source: ReserveSource;
  /**
   * 요청 — 이 함수가 parseReserveRequest 로 다시 검사함(영업웹 = 받은 JSON 그대로, IT = 화면 값으로 만든 객체).
   * 칸: assetId · category · action('reserve'|'release') · by · expectBy(풀기) · note · salesId · requestId.
   */
  request: unknown;
};

export type ApplyReservationOk = {
  ok: true;
  action: ReserveAction;
  /** 예약 상태가 바뀜(false = 이미 그 상태 — 같은 사람 예약 / 이미 비어 있음) */
  changed: boolean;
  /** 읽기 창구 devices[] 한 줄과 같은 모양 — 내부재고가 아니면 null */
  device: StockExportDevice | null;
  warnings: ReserveWarning[];
  /** 쓴 뒤 시트 예약자(앞뒤 공백 뗀 글자, 없으면 '') — IT 화면 문구용 */
  reservedBy: string;
  /** 기록 code — 영업웹이 IT 예약을 풀었으면 released_it */
  logCode: 'ok' | 'released_it';
  /** IT 화면만 보는 값 — 예약은 걸렸지만 SQL 블록 A 전이라 업체명·출고일은 못 담음(영업웹 응답 body 에는 안 실음) */
  dueLost?: true;
};

export type ApplyReservationFail = {
  ok: false;
  /** 요청의 action(본문이 틀려 모르면 null) */
  action: ReserveAction | null;
  http: number;
  code: ReserveFailCode;
  reason?: ReserveReason;
  /** 쉬운 말(값 없음) */
  message: string;
  field?: string;
  /** already_reserved·cannot_release 때 지금 예약자(50자) */
  reservedBy?: string;
  reservedVia?: ReserveVia;
  /** not_available(status) 때 지금 상태 */
  status?: string;
  assignedSalesId?: string;
  retryAfterSec?: number;
  /** 시트 예약을 바꿨나 — false = 안 바꿈(확실), null = 모름(uncertain) */
  changed: false | null;
};

export type ApplyReservationResult = ApplyReservationOk | ApplyReservationFail;

const HTTP_OF: Record<ReserveFailCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  not_found: 404,
  not_available: 409,
  already_reserved: 409,
  cannot_release: 409,
  busy: 409,
  rate_limited: 429,
  not_configured: 503,
  sheet_unavailable: 503,
  uncertain: 503,
  internal: 500,
};

type FailExtra = Partial<Pick<ApplyReservationFail, 'field' | 'reservedBy' | 'reservedVia' | 'status' | 'assignedSalesId'>> & {
  /** null = 시트를 바꿨는지 모름 */
  changed?: false | null;
};

function failOf(action: ReserveAction | null, code: ReserveFailCode, reason: ReserveReason | '', extra?: FailExtra): ApplyReservationFail {
  const out: ApplyReservationFail = {
    ok: false,
    action,
    http: HTTP_OF[code],
    code,
    message: reserveFailMessage(code, reason),
    changed: extra?.changed === null ? null : false,
  };
  if (reason) out.reason = reason;
  const retry = retryAfterOf(code, reason);
  if (retry !== undefined) out.retryAfterSec = retry;
  if (extra?.field) out.field = extra.field;
  if (extra?.reservedBy !== undefined) out.reservedBy = extra.reservedBy;
  if (extra?.reservedVia) out.reservedVia = extra.reservedVia;
  if (extra?.status !== undefined) out.status = extra.status;
  if (extra?.assignedSalesId) out.assignedSalesId = extra.assignedSalesId;
  return out;
}

const uncertainOf = (action: ReserveAction) => failOf(action, 'uncertain', '', { changed: null });

function logStep(stage: string, detail: string): void {
  console.warn(`[it-stock-reserve] ${stage} ${detail}`);
}

const errName = (err: unknown) => (err instanceof Error && /^[A-Za-z]{1,40}$/.test(err.name) ? err.name : 'unknown');

function rawAction(raw: unknown): ReserveAction | null {
  const a = typeof raw === 'object' && raw !== null ? (raw as { action?: unknown }).action : undefined;
  return a === 'reserve' || a === 'release' ? a : null;
}

/**
 * 응답 device — 읽기 창구 devices[] 와 같은 함수(build.ts deviceOf — C15, 펼치기 없음).
 * mark = 쓴 뒤 그 기기 표식(걸면 이번 표식, 풀면 null, 바뀐 게 없으면 읽은 표식, 못 읽음 undefined).
 * 표식 지도는 이 기기 하나짜리(못 읽었으면 null → reservedVia 'unknown').
 */
function responseDevice(asset: Asset, mark: ReserveMarkView | null | undefined): StockExportDevice | null {
  if (!isInternalStatus(asset.status)) return null;
  return deviceOf(asset, mark === undefined ? null : new Map(mark ? [[assetKeyOf(asset.assetId), mark]] : []));
}

function okOf(
  action: ReserveAction,
  changed: boolean,
  asset: Asset,
  mark: ReserveMarkView | null | undefined,
  warnings: readonly ReserveWarning[],
  logCode: 'ok' | 'released_it',
): ApplyReservationOk {
  return {
    ok: true,
    action,
    changed,
    device: responseDevice(asset, mark),
    warnings: [...new Set(warnings)],
    reservedBy: String(asset.reservedBy ?? '').trim(),
    logCode,
  };
}

/** 영업웹 걸기만 — 이 기기를 배정한 아직 안 나간 확인서(null = 없음, undefined = 모름 → 막지 않고 경고) */
async function assignmentFor(assetKey: string, warnings: ReserveWarning[]): Promise<readonly ReserveAssignmentRef[] | null | undefined> {
  let load: ForecastLoadResult;
  try {
    load = await loadStockForecastData();
  } catch (err) {
    logStep('assignment', `code=${errName(err)}`);
    warnings.push('assignment_unknown');
    return undefined;
  }
  if (!load.ok) {
    logStep('assignment', load.missingTable ? 'code=no_table' : 'code=read_failed');
    warnings.push('assignment_unknown');
    return undefined;
  }
  const open = openAssignments(load.data);
  const list = open.map.get(assetKey);
  if (list && list.length > 0) return list;
  if (!open.complete) {
    warnings.push('assignment_unknown');
    return undefined;
  }
  return null;
}

/** 줄 읽기 실패 → 응답(아무것도 안 씀) */
function readFailOf(action: ReserveAction, err: unknown): ApplyReservationFail {
  if (isSheetWriteRefused(err)) {
    if (err.kind === 'not_found') return failOf(action, 'not_found', '');
    if (err.kind === 'row_moved') return failOf(action, 'busy', 'row_moved');
    if (err.kind === 'formula') return failOf(action, 'sheet_unavailable', 'formula');
    if (err.kind === 'invalid') {
      if (err.field === 'category') return failOf(action, 'not_available', 'category');
      if (err.field === 'assetId') return failOf(action, 'bad_request', '', { field: 'assetId' });
      return failOf(action, 'not_configured', 'no_reserve_columns');
    }
    return failOf(action, 'internal', '');
  }
  const info = sheetErrorInfo(err);
  logStep('sheet_read', `status=${info.status ?? 'none'}`);
  return failOf(action, 'sheet_unavailable', info.quota ? 'quota' : 'network');
}

type Prev = { by: string; date: string };
type WritePlan = Extract<PlanResult, { kind: 'write' }>;

/** 한 요청의 맥락(잠금 줄·요청·경고) — 아래 단계 함수들이 같이 씀 */
type Ctx = {
  source: ReserveSource;
  action: ReserveAction;
  req: ReserveRequest;
  assetKey: string;
  /** 기록·잠금 줄 id — null = SQL 전 IT 화면(잠금·기록·표식 없음) */
  logId: string | null;
  warnings: ReserveWarning[];
  /** 풀기 때 표식에 있던 업체명·출고예상일(자산 이력 메모 꼬리용 — 시트 읽기 전에 읽어 둠) */
  releaseDue: MarkDue | null;
};

async function finish(ctx: Ctx, f: ReserveLogFinish): Promise<boolean> {
  return ctx.logId ? finishLog(ctx.logId, f) : true;
}

/** 거절·실패로 기록 줄을 마치고(잠금 풂) 그 결과를 돌려줌 */
async function refuse(
  ctx: Ctx,
  fail: ApplyReservationFail,
  prev: Prev | null,
  state: 'refused' | 'failed' = 'refused',
  sheetMaybeChanged = false,
): Promise<ApplyReservationFail> {
  await finish(ctx, {
    state,
    changed: sheetMaybeChanged,
    code: fail.code,
    reason: fail.reason ?? '',
    prevBy: prev ? prev.by : null,
    prevDate: prev ? prev.date : null,
  });
  return fail;
}

function markWrite(ctx: Ctx, by: string, reservedOn: string, logId: string) {
  return {
    assetKey: ctx.assetKey,
    assetId: ctx.req.assetId,
    category: ctx.req.category,
    source: ctx.source,
    byName: by,
    reservedOn,
    note: ctx.req.note,
    salesId: ctx.req.salesId,
    logId,
    // 새 예약은 옛 값을 안 물려받음 — 걸 때마다 창에서 받은 값으로 덮어씀(영업웹 걸기는 '')
    clientName: ctx.req.client,
    dueDate: ctx.req.due,
    dueBy: ctx.req.by,
  };
}

/** 쓰기 끝(전부, 또는 풀기에서 예약자만 지움 = dateLeft): 표식 → 기록 마침(잠금 풂) → 자산 이력(바뀐 때만) */
async function completeWrite(
  ctx: Ctx,
  p: WritePlan,
  t: ReservationTarget,
  date: string | null,
  dateLeft: boolean,
  markBefore: ReserveMarkView | null | undefined,
): Promise<ApplyReservationOk> {
  const op = p.op;
  const afterBy = op.kind === 'set' ? op.by : '';
  const afterDate = op.kind === 'set' ? (date ?? '') : dateLeft ? t.dateText : '';

  let marksOk = true;
  let dueLost = false;
  if (ctx.logId) {
    if (op.kind === 'set' && date) {
      const up = await upsertMark(markWrite(ctx, op.by, date, ctx.logId));
      marksOk = up.ok;
      dueLost = up.dueLost;
    }
    else if (op.kind === 'clear' && !op.dateOnly) marksOk = await deleteMark(ctx.assetKey);
  }
  const reason: ReserveLogFinish['reason'] = dateLeft ? 'date_left' : op.kind === 'clear' && op.dateOnly ? 'date_cleanup' : '';
  const logged = await finish(ctx, { state: 'done', changed: p.changesReservation, code: p.code, reason, prevBy: t.byText, prevDate: t.dateText });

  let moved = true;
  if (p.changesReservation) {
    moved = await logAssetMovement({
      assetNumber: t.assetId || ctx.req.assetId,
      category: ctx.req.category,
      fromLocation: null,
      toLocation: null,
      fromStatus: null,
      toStatus: null,
      actor: ctx.req.by,
      memo: reserveHistoryMemo({
        source: ctx.source,
        action: ctx.action,
        by: ctx.req.by,
        prevBy: t.byText,
        note: ctx.req.note,
        releasedIt: p.code === 'released_it',
        due: ctx.releaseDue ?? undefined,
      }),
      what: t.what,
    });
  }
  const warnings = [...ctx.warnings];
  if (!marksOk || !logged || !moved) warnings.push('log_failed');

  const after = reservationAssetAfter(t, { by: afterBy, date: afterDate });
  const markAfter: ReserveMarkView | null | undefined =
    op.kind === 'set' ? { source: ctx.source, byName: op.by } : op.dateOnly ? markBefore : null;
  const ok = okOf(ctx.action, p.changesReservation, after, markAfter, warnings, p.code);
  if (dueLost) ok.dueLost = true;
  return ok;
}

/**
 * 쓰기 실패 나누기 — RS10 순서(걸기: 예약일 → 예약자 / 풀기: 예약자 → 예약일) 덕분에 "예약 상태"는 대부분 확실.
 * 결과를 모를 때만 uncertain(같은 본문을 다시 보내면 안전 — RS6).
 */
async function writeFailed(
  ctx: Ctx,
  p: WritePlan,
  t: ReservationTarget,
  prev: Prev,
  markBefore: ReserveMarkView | null | undefined,
  err: unknown,
): Promise<ApplyReservationResult> {
  const { action } = ctx;
  if (isSheetWriteRefused(err)) {
    // 쓰기 전에 멈춤 — 아무것도 안 씀
    if (err.kind === 'formula') return refuse(ctx, failOf(action, 'sheet_unavailable', 'formula'), prev);
    if (err.kind === 'invalid') return refuse(ctx, failOf(action, 'not_configured', 'no_reserve_columns'), prev);
    logStep('write_refused', `code=${err.kind}`);
    return refuse(ctx, failOf(action, 'internal', ''), prev, 'failed');
  }
  if (!isReservationWriteError(err)) {
    logStep('write', `code=${errName(err)}`);
    return refuse(ctx, uncertainOf(action), prev, 'failed', true);
  }
  const kind = writeFailKind({ status: err.status, quota: err.quota });
  logStep('sheet_write', `status=${err.status ?? 'none'} step=${err.completed + 1}`);
  const sheetFail = () => failOf(action, 'sheet_unavailable', kind === 'quota' ? 'quota' : 'network');
  const op = p.op;

  if (op.kind === 'set') {
    // 예약자 칸 쓰기를 시작 못 했거나 확실히 거절됨 = 예약 아님(예약일만 남았을 수 있음 — 예약자가 비면 reservedAt null, 풀기가 정리 — C14)
    if (err.completed === 0 || kind !== 'uncertain') return refuse(ctx, sheetFail(), prev, 'failed');
    // 예약자 칸이 써졌는지 모름 → 표식은 남김(이름이 안 맞으면 저절로 무시됨)
    if (ctx.logId && err.date) await upsertMark(markWrite(ctx, op.by, err.date, ctx.logId));
    return refuse(ctx, uncertainOf(action), prev, 'failed', true);
  }
  if (op.dateOnly) {
    // 예약자는 원래 없음 — 날짜만 못 지움. 풀기 요청은 이미 그 상태(RS6)라 성공·바뀐 것 없음
    const logged = await finish(ctx, { state: 'done', changed: false, code: 'ok', reason: 'date_left', prevBy: t.byText, prevDate: t.dateText });
    return okOf(action, false, t.asset, markBefore, logged ? ctx.warnings : [...ctx.warnings, 'log_failed'], 'ok');
  }
  if (err.completed === 0) {
    // 예약자 '' 쓰기 — 확실히 거절이면 그대로, 모르면 uncertain(표식은 그대로 둠)
    if (kind === 'uncertain') return refuse(ctx, uncertainOf(action), prev, 'failed', true);
    return refuse(ctx, sheetFail(), prev, 'failed');
  }
  // 예약자는 지움(풀림) — 예약일만 남음(다음 풀기가 날짜만 정리 — C14)
  return completeWrite(ctx, p, t, null, true, markBefore);
}

/**
 * 예약 걸기·풀기 한 번(기기 한 대). 예외를 던지지 않음 — 결과로 돌려줌.
 * IT 화면(source 'it'): 상태·배정·풀기 권한(RS8) 검사 없음, 그 밖은 같음(잠금·줄 확인·기록·한국 날짜·예약자 RAW).
 */
export async function applyReservation(input: ApplyReservationInput): Promise<ApplyReservationResult> {
  const started = Date.now();
  const source = input.source;
  const parsed = parseReserveRequest(input.request, source);
  if (!parsed.ok) return failOf(rawAction(input.request), 'bad_request', '', { field: parsed.field });
  const req = parsed.value;
  const action = req.action;

  if (DATA_SOURCE !== 'sheets' || !isInventorySheetConfigured() || !isSupabaseConfigured()) {
    return failOf(action, 'not_configured', 'off');
  }

  const ctx: Ctx = { source, action, req, assetKey: assetKeyOf(req.assetId), logId: null, warnings: [], releaseDue: null };

  // ① 잠금 = 기록 줄(C5 — 시트 줄을 읽기 전에, 끝낼 때까지 유지)
  try {
    const claim = await claimLock({
      source,
      action,
      assetKey: ctx.assetKey,
      assetId: req.assetId,
      category: req.category,
      byName: req.by,
      expectBy: req.expectBy,
      note: req.note,
      salesId: req.salesId,
      requestId: req.requestId,
    });
    if (claim.kind === 'busy') return failOf(action, 'busy', 'locked');
    if (claim.kind === 'error') return failOf(action, 'internal', '');
    if (claim.kind === 'no_table') {
      // C13 — SQL 전: 영업웹은 기록·잠금 없이 남의 원본에 쓰지 않음. IT 화면만 줄 확인 쓰기(조용히 — 로그 code 만)
      if (source === 'sales') return failOf(action, 'not_configured', 'no_table');
    } else {
      ctx.logId = claim.id;
    }
  } catch (err) {
    logStep('claim', `code=${errName(err)}`);
    return failOf(action, 'internal', '');
  }

  let writeStarted = false;
  let prev: Prev | null = null;
  try {
    // ② 폭주(영업웹만 — 자기 줄을 넣은 뒤 셈, 자기 포함 > 10 이면 거절. 못 세면 쓰지 않음)
    if (source === 'sales') {
      const n = await countRecentSales();
      if (n === null) return await refuse(ctx, failOf(action, 'internal', ''), null, 'failed');
      if (n > RESERVE_RATE_PER_MIN) return await refuse(ctx, failOf(action, 'rate_limited', ''), null);
    }

    // ③ 예약 칸 없는 품목(C3)
    if (RESERVE_NO_COLUMN_CATEGORIES.includes(req.category)) {
      return await refuse(ctx, failOf(action, 'not_available', 'category'), null);
    }

    // ④ 확인서 배정 — 영업웹 걸기만, 시트 줄 읽기 **전**(읽기~쓰기 사이에 다른 await 를 안 두려고)
    const assignment = source === 'sales' && action === 'reserve' ? await assignmentFor(ctx.assetKey, ctx.warnings) : null;

    // ⑤ 표식(잠금 안 — 우리 두 길은 이 기기 표식을 지금 못 바꿈). 못 읽으면 undefined(= 출처 모름)
    let mark: ReserveMarkView | null | undefined = undefined;
    if (ctx.logId) {
      const m = await readMark(ctx.assetKey);
      if (m.kind === 'ok') {
        mark = m.mark;
        ctx.releaseDue = m.due;
      }
    }

    // ⑥ 시트 줄 읽기(스냅샷 하나) → ⑦ 판단(동기) → ⑧ 쓰기. 사이에 다른 await 없음(C1)
    let target: ReservationTarget;
    try {
      target = await readReservationRow(req.category, req.assetId);
    } catch (err) {
      return await refuse(ctx, readFailOf(action, err), null, isSheetWriteRefused(err) ? 'refused' : 'failed');
    }
    prev = { by: target.byText, date: target.dateText };

    const plan = planReservation({
      source,
      action,
      by: req.by,
      expectBy: req.expectBy,
      salesId: req.salesId,
      current: { by: target.byText, date: target.dateText, byFormula: target.byFormula, dateFormula: target.dateFormula },
      status: target.asset.status,
      mark,
      assignment,
      canRelease: SALES_CAN_RELEASE,
    });

    if (plan.kind === 'refuse') {
      const fail = failOf(action, plan.code, plan.reason, {
        reservedBy: plan.reservedBy,
        reservedVia: plan.reservedVia,
        status: plan.status,
        assignedSalesId: plan.assignedSalesId,
      });
      return await refuse(ctx, fail, prev);
    }
    if (plan.kind === 'noop') {
      // 같은 사람 예약 / 이미 비어 있음 — 시트·표식·자산 이력 안 씀(C7)
      const logged = await finish(ctx, { state: 'done', changed: false, code: 'ok', reason: '', prevBy: prev.by, prevDate: prev.date });
      return okOf(action, false, target.asset, mark, logged ? ctx.warnings : [...ctx.warnings, 'log_failed'], 'ok');
    }

    if (Date.now() - started > RESERVE_WRITE_DEADLINE_MS) {
      // 쓰기 두 번이 라우트 시간 안에 못 끝날 수 있음 — 안 쓰고 멈춤(확실히 안 씀)
      logStep('deadline', `ms=${Date.now() - started}`);
      return await refuse(ctx, failOf(action, 'sheet_unavailable', 'network'), prev, 'failed');
    }

    writeStarted = true;
    let wrote: { date: string | null };
    try {
      wrote = await writeReservation(target, plan.op);
    } catch (err) {
      return await writeFailed(ctx, plan, target, prev, mark, err);
    }
    return await completeWrite(ctx, plan, target, wrote.date, false, mark);
  } catch (err) {
    // 예상 못 한 오류 — 쓰기를 시작했으면 결과를 모름
    logStep('unexpected', `code=${errName(err)}`);
    if (writeStarted) return refuse(ctx, uncertainOf(action), prev, 'failed', true);
    return refuse(ctx, failOf(action, 'internal', ''), prev, 'failed');
  }
}
