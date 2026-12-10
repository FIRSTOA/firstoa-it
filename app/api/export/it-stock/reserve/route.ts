import { DATA_SOURCE } from '@/lib/dataSource';
import { isInventorySheetConfigured } from '@/lib/inventory/sheets';
import { exportKeyConfigured, keyMatchesEnv, sameKeyValue } from '@/lib/stockExport/keyCheck';
import { applyReservation, type ApplyReservationResult } from '@/lib/stockReserve/apply';
import { reserveFailMessage, retryAfterOf } from '@/lib/stockReserve/rules';
import {
  RESERVE_BODY_MAX_BYTES,
  STOCK_RESERVE_KEY_ENV,
  STOCK_RESERVE_OTHER_KEY_ENVS,
  STOCK_RESERVE_SCHEMA,
  type ReserveFailBody,
  type ReserveFailCode,
  type ReserveOkBody,
  type ReserveReason,
} from '@/lib/stockReserve/types';
import { isSupabaseConfigured } from '@/lib/supabase/server';

/**
 * 영업웹용 IT 기기 예약 쓰기 창구 — POST /api/export/it-stock/reserve (설계 docs/tasks/2026-12-10-it-stock-reserve.md RS1·RS2·RS13·RS14·RS19·RS22 · C15).
 * 헤더 x-export-key = 환경값 IT_STOCK_RESERVE_KEY(32자 이상, 읽기 키 IT_STOCK_EXPORT_KEY·SALES_EXPORT_KEY 와 같은 값이면 안 켜짐 — 503).
 * POST 만(그 밖 405), 본문 JSON 4KB(실제로 읽은 바이트), 모든 응답 no-store, CORS 헤더 없음(브라우저 직접 호출은 막힘이 의도).
 * 순서: 설정(503) → 키(401) → 본문(400) → applyReservation(폭주 429 · 잠금 · 시트 · 기록 — 한 길).
 * 읽기 창구(serve.ts)는 import 하지 않음(keyCheck·build.deviceOf 만 — apply 를 거쳐).
 * 로그 = `[it-stock-reserve] <HTTP> <code> action=<…> changed=<…> <ms>ms` 만(키·자산번호·이름·메모·본문 없음).
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

function json(body: unknown, status: number, extra?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(extra ?? {}),
    },
  });
}

function failBody(code: ReserveFailCode, reason?: ReserveReason, extra?: Partial<ReserveFailBody>): ReserveFailBody {
  const body: ReserveFailBody = { ok: false, schema: STOCK_RESERVE_SCHEMA, code, message: reserveFailMessage(code, reason ?? '') };
  if (reason) body.reason = reason;
  const retry = retryAfterOf(code, reason ?? '');
  if (retry !== undefined) body.retryAfterSec = retry;
  if (extra?.field) body.field = extra.field;
  return body;
}

function retryHeader(sec: number | undefined): Record<string, string> | undefined {
  return sec === undefined ? undefined : { 'Retry-After': String(sec) };
}

/** 창구 켜짐 — 키 32자↑ · 다른 창구 키와 다른 값 · 시트 모드 · 시트·DB 설정 (아니면 503 not_configured/off) */
function reserveWindowConfigured(): boolean {
  if (!exportKeyConfigured(STOCK_RESERVE_KEY_ENV)) return false;
  if (STOCK_RESERVE_OTHER_KEY_ENVS.some((other) => sameKeyValue(STOCK_RESERVE_KEY_ENV, other))) return false;
  if (DATA_SOURCE !== 'sheets') return false;
  if (!isInventorySheetConfigured()) return false;
  if (!isSupabaseConfigured()) return false;
  return true;
}

/** 본문 — 실제로 읽은 바이트가 4KB 넘으면 거기서 멈춤(Content-Length 를 믿지 않음, 넘게 적혀 있으면 읽지도 않음) */
async function readJsonBody(request: Request): Promise<{ ok: true; value: unknown } | { ok: false }> {
  const declared = Number(request.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > RESERVE_BODY_MAX_BYTES) return { ok: false };
  if (!request.body) return { ok: false };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > RESERVE_BODY_MAX_BYTES) {
      // 이미 거절로 정함 — 남은 본문 받기만 끊음(끊기가 실패해도 응답은 400 그대로)
      try {
        await reader.cancel();
      } catch {
        /* 끊기 실패는 응답과 상관없음 */
      }
      return { ok: false };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.byteLength;
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

/** applyReservation 결과 → 응답(칸 이름을 적어서 — 펼치기 없음) */
function respond(r: ApplyReservationResult): { status: number; body: ReserveOkBody | ReserveFailBody; headers?: Record<string, string> } {
  if (r.ok) {
    const body: ReserveOkBody = {
      ok: true,
      schema: STOCK_RESERVE_SCHEMA,
      action: r.action,
      changed: r.changed,
      device: r.device,
      warnings: r.warnings.slice(),
    };
    return { status: 200, body };
  }
  const body: ReserveFailBody = { ok: false, schema: STOCK_RESERVE_SCHEMA, code: r.code, message: r.message };
  if (r.reason) body.reason = r.reason;
  if (r.reservedBy !== undefined) body.reservedBy = r.reservedBy;
  if (r.reservedVia) body.reservedVia = r.reservedVia;
  if (r.status !== undefined) body.status = r.status;
  if (r.assignedSalesId) body.assignedSalesId = r.assignedSalesId;
  if (r.field) body.field = r.field;
  if (r.retryAfterSec !== undefined) body.retryAfterSec = r.retryAfterSec;
  return { status: r.http, body, headers: retryHeader(r.retryAfterSec) };
}

export async function POST(request: Request): Promise<Response> {
  const started = Date.now();
  let http = 500;
  let code: string = 'internal';
  let action = '-';
  let changed = 'false';
  try {
    if (!reserveWindowConfigured()) {
      http = 503;
      code = 'not_configured';
      return json(failBody('not_configured', 'off'), http);
    }
    if (!keyMatchesEnv(request.headers.get('x-export-key'), STOCK_RESERVE_KEY_ENV)) {
      http = 401;
      code = 'unauthorized';
      return json(failBody('unauthorized'), http);
    }
    const body = await readJsonBody(request);
    if (!body.ok) {
      http = 400;
      code = 'bad_request';
      return json(failBody('bad_request', undefined, { field: 'body' }), http);
    }

    const result = await applyReservation({ source: 'sales', request: body.value });
    const out = respond(result);
    http = out.status;
    code = result.ok ? 'ok' : result.code;
    action = result.action ?? '-';
    changed = result.ok ? String(result.changed) : result.changed === null ? 'unknown' : 'false';
    return json(out.body, out.status, out.headers);
  } catch {
    // applyReservation 은 던지지 않음 — 여기는 본문 받기가 끊긴 때 등. 로그는 아래 한 줄(HTTP·code)만
    http = 500;
    code = 'internal';
    return json(failBody('internal'), 500);
  } finally {
    console.log(`[it-stock-reserve] ${http} ${code} action=${action} changed=${changed} ${Date.now() - started}ms`);
  }
}

/** POST 말고는 405(no-store, CORS 없음) */
function methodNotAllowed(): Response {
  return json({ ...failBody('bad_request', undefined, { field: 'method' }), message: 'POST 로만 불러 주세요.' }, 405, { Allow: 'POST' });
}

export async function GET(): Promise<Response> {
  return methodNotAllowed();
}
export async function PUT(): Promise<Response> {
  return methodNotAllowed();
}
export async function PATCH(): Promise<Response> {
  return methodNotAllowed();
}
export async function DELETE(): Promise<Response> {
  return methodNotAllowed();
}
export async function OPTIONS(): Promise<Response> {
  return methodNotAllowed();
}
