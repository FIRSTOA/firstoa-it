import { after } from 'next/server';
import {
  DEVICE_KEEP_ALIVE_MS,
  DEVICE_WAIT_MS,
  deviceConfigured,
  deviceKeyMatches,
  deviceRateAllow,
  failBody,
  keepDeviceReadAlive,
  okBody,
  parseDeviceRequest,
  serveDevice,
} from '@/lib/stockExport/deviceServe';

/**
 * 영업웹용 IT 기기 상세 사양 창구 — GET /api/export/it-stock/device?assetId=&category= (설계 docs/tasks/2026-12-10-it-device-spec-export.md).
 * 헤더 x-export-key = 읽기 키(IT_STOCK_EXPORT_KEY). GET 만(그 밖 405 + Allow: GET), 모든 응답 no-store, CORS 헤더 없음.
 * 순서: 설정(503) → 키(401) → 폭주(429) → 요청 검사(400) → 사본(503/500) → 찾기(404) → 앱 DB(실패는 경고) → 200.
 * 로그 = `[it-stock-device] <HTTP> <code> from=<…> reused=<…> <ms>ms` 만(자산번호·키·본문·IP 없음).
 * 읽기는 15초(DEVICE_WAIT_MS)까지만 기다림 — 넘으면 503 sheet_unavailable + Retry-After 60(로그 from=slow), 읽기는 after 로 끝까지(다음 요청이 재사용).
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

export async function GET(request: Request): Promise<Response> {
  const started = Date.now();
  let http = 500;
  let code = 'internal';
  let from = '-';
  let reused = 'false';
  try {
    if (!deviceConfigured()) {
      http = 503;
      code = 'not_configured';
      return json(failBody('not_configured'), http);
    }
    if (!deviceKeyMatches(request.headers.get('x-export-key'))) {
      http = 401;
      code = 'unauthorized';
      return json(failBody('unauthorized'), http);
    }
    if (!deviceRateAllow()) {
      http = 429;
      code = 'rate_limited';
      return json(failBody('rate_limited'), http, { 'Retry-After': '60' });
    }
    const req = parseDeviceRequest(new URL(request.url));
    if (!req.ok) {
      http = 400;
      code = 'bad_request';
      return json(failBody('bad_request', { field: req.field }), http);
    }

    const served = await serveDevice(req.value, started + DEVICE_WAIT_MS);
    switch (served.kind) {
      case 'sheet_unavailable': {
        http = 503;
        code = 'sheet_unavailable';
        const pending = served.pending;
        if (pending) {
          from = 'slow'; // 로그 칸만(응답 칸 아님) — 기다림 한도를 넘긴 503
          after(() => keepDeviceReadAlive(pending, started + DEVICE_KEEP_ALIVE_MS));
        }
        return json(failBody('sheet_unavailable', { slow: !!pending }), http, { 'Retry-After': '60' });
      }
      case 'not_found':
        http = 404;
        code = 'not_found';
        return json(failBody('not_found'), http);
      case 'not_in_stock':
        http = 404;
        code = 'not_in_stock';
        return json(failBody('not_in_stock', { status: served.status }), http);
      default:
        http = 200;
        code = 'ok';
        from = served.specFrom;
        reused = String(served.reused);
        return json(okBody(served.core, served), http);
    }
  } catch (err) {
    http = 500;
    code = 'internal';
    console.error(`[it-stock-device] 오류 ${err instanceof Error ? err.name : 'unknown'}`);
    return json(failBody('internal'), http);
  } finally {
    console.log(`[it-stock-device] ${http} ${code} from=${from} reused=${reused} ${Date.now() - started}ms`);
  }
}

/** GET 말고는 405(no-store, CORS 없음) */
function methodNotAllowed(): Response {
  return json(failBody('bad_request', { field: 'method' }), 405, { Allow: 'GET' });
}

export async function POST(): Promise<Response> {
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
