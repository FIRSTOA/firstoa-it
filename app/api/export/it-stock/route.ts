import { after } from 'next/server';
import { runSalesConfirmImport } from '@/lib/salesConfirms/importer';
import {
  checkExportConfigured,
  failBody,
  getStockExport,
  keepReadAlive,
  keyMatches,
  okBody,
  slowFailedTabs,
  STOCK_EXPORT_KEEP_ALIVE_MS,
  STOCK_EXPORT_WAIT_MS,
} from '@/lib/stockExport/serve';

/**
 * 영업웹용 IT 재고 읽기 창구 — GET /api/export/it-stock (설계 docs/tasks/2026-12-09-it-stock-export.md).
 * 헤더 x-export-key = 환경값 IT_STOCK_EXPORT_KEY. GET 만, 모든 응답 no-store, CORS 헤더 없음(브라우저 직접 호출은 막힘이 의도).
 * 로그엔 상태 코드·재사용·기기 수·못 읽은 탭 이름·ms 만(키·값·본문·IP 없음).
 * 읽기를 15초(STOCK_EXPORT_WAIT_MS)까지만 기다림 — 넘으면 503 sheet_unavailable + Retry-After 60(2026-12-10 504 신고, serve.ts 머리 참고).
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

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
  const ms = () => Date.now() - started;
  try {
    if (!checkExportConfigured().ok) {
      console.warn(`[it-stock-export] 503 not_configured ${ms()}ms`);
      return json(failBody('not_configured'), 503);
    }
    if (!keyMatches(request.headers.get('x-export-key'))) {
      console.warn(`[it-stock-export] 401 ${ms()}ms`);
      return json(failBody('unauthorized'), 401);
    }

    const served = await getStockExport(started + STOCK_EXPORT_WAIT_MS);
    if ('slow' in served) {
      // 읽기가 15초 넘게 걸림 → 영업웹 20초 제한 전에 503(Retry-After 60)으로 답하고, 읽기는 끝까지 살려 둠(다음 요청이 재사용)
      after(() => keepReadAlive(served.pending, started + STOCK_EXPORT_KEEP_ALIVE_MS));
      console.warn(`[it-stock-export] 503 sheet_unavailable slow joined=${served.joined} ${ms()}ms`);
      return json(failBody('sheet_unavailable', slowFailedTabs(), 'slow'), 503, { 'Retry-After': '60' });
    }
    if (served.result.kind === 'unavailable') {
      const failed = served.result.failed;
      console.warn(`[it-stock-export] 503 sheet_unavailable reused=${served.reused} failed=${failed.map((f) => f.tab).join(',')} ${ms()}ms`);
      return json(failBody('sheet_unavailable', failed), 503, { 'Retry-After': '60' });
    }

    const core = served.result.core;
    const body = okBody(core, served);
    console.log(
      `[it-stock-export] 200 reused=${served.reused} devices=${core.devices.length} failed=${core.failed.map((f) => f.tab).join(',') || '-'} ${ms()}ms`,
    );

    // S9(B안): 응답은 바로 주고, 영업 확인서 사본이 10분 넘게 묵었으면 응답 뒤에 받기만 깨움(홈과 같은 조건·같은 함수).
    // 새로 읽은 응답일 때만(재사용이면 건너뜀) — 키가 새도 받기를 1분에 1번 넘게 못 돌림(받기 쪽 55초 겹침 막기도 그대로).
    if (!served.reused && core.forecast.ok && core.forecast.importStale && process.env.SALES_EXPORT_KEY) {
      after(async () => {
        try {
          const r = await runSalesConfirmImport({ trigger: 'export' });
          if (!r.ok) console.warn('[it-stock-export] 확인서 받기 실패', r.errorCode ?? 'unknown');
        } catch (err) {
          console.warn('[it-stock-export] 확인서 받기 오류', err instanceof Error ? err.name : 'unknown');
        }
      });
    }
    return json(body, 200);
  } catch (err) {
    console.error(`[it-stock-export] 500 ${err instanceof Error ? err.name : 'unknown'} ${ms()}ms`);
    return json(failBody('internal'), 500);
  }
}
