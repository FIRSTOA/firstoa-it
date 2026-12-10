import 'server-only';

/**
 * 영업웹 IT 재고 창구 — 설정·키 확인·60초 재사용 (설계 2026-12-09-it-stock-export S1·S5·S7·S10·§3-7).
 *
 * **이 파일은 app/api/export/it-stock/route.ts 만 import 한다.** IT 화면·서버 액션·홈이 import 하면 안 됨 —
 * CLAUDE.md "속도"의 "구글시트 읽은 결과는 보관하지 않음" 결정의 예외는 이 창구 하나(영업웹 요청 보호용 60초).
 * listAllAssets·loadStockForecastData 는 감싸거나 고치지 않고 부르기만 함. 로그엔 키·값·본문을 안 남김.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { DATA_SOURCE } from '@/lib/dataSource';
import { isInventorySheetConfigured, listAllAssets } from '@/lib/inventory/sheets';
import { loadIncomingData, type IncomingLoadResult } from '@/lib/stockForecast/incomingLoad';
import { loadStockForecastData } from '@/lib/stockForecast/load';
import { buildStockExport } from './build';
import {
  STOCK_EXPORT_SCHEMA,
  type StockExportCore,
  type StockExportFail,
  type StockExportFailedTab,
  type StockExportOk,
} from './types';

export const STOCK_EXPORT_KEY_ENV = 'IT_STOCK_EXPORT_KEY';
const MIN_KEY_LENGTH = 32;
const REUSE_MS = 60_000;

/** 설정 확인 — 키(32자 이상)·시트 설정·시트 모드. 아니면 503 not_configured */
export function checkExportConfigured(): { ok: true } | { ok: false } {
  const key = (process.env[STOCK_EXPORT_KEY_ENV] ?? '').trim();
  if (key.length < MIN_KEY_LENGTH) return { ok: false };
  if (DATA_SOURCE !== 'sheets') return { ok: false };
  if (!isInventorySheetConfigured()) return { ok: false };
  return { ok: true };
}

const sha = (v: string) => createHash('sha256').update(v, 'utf8').digest();

/** 키 비교(S7) — sha256 한 뒤 timingSafeEqual, 앞뒤 공백은 잘라서. 환경값이 없거나 32자 미만이면 늘 false */
export function keyMatches(header: string | null | undefined, envKey: string | undefined = process.env[STOCK_EXPORT_KEY_ENV]): boolean {
  const want = (envKey ?? '').trim();
  if (want.length < MIN_KEY_LENGTH) return false;
  const got = (header ?? '').trim();
  if (!got) return false;
  return timingSafeEqual(sha(got), sha(want));
}

type Built =
  | { kind: 'ok'; core: StockExportCore }
  | { kind: 'unavailable'; failed: StockExportFailedTab[] };

type Cached = { at: number; result: Built };
let last: Cached | null = null;
let inflight: Promise<Cached> | null = null;

async function readAndBuild(): Promise<Cached> {
  const [inv, forecast, incoming] = await Promise.all([
    listAllAssets(),
    loadStockForecastData(),
    // 들어올 예정(IN22) — 못 읽어도 기기·출고 예정은 그대로 나감(incoming 칸만 { ok:false, code:'read_failed' }). 로그엔 code 만
    loadIncomingData().catch((e: unknown): IncomingLoadResult => {
      console.warn('[it-stock-export] 들어올 예정 읽기 실패', (e as { code?: string } | null)?.code ?? 'unknown');
      return { ok: false, error: 'read_failed' };
    }),
  ]);
  const at = Date.now();
  const result = buildStockExport({ assets: inv.assets, failed: inv.failed, forecast, incoming, now: at });
  return { at, result };
}

export type StockExportServed = { reused: boolean; at: number; result: Built };

/** 60초 안이면 담아 둔 것, 읽는 중이면 같이 기다림. 예외는 안 담음(다음 요청이 다시 시도) */
export async function getStockExport(): Promise<StockExportServed> {
  const now = Date.now();
  if (last && now - last.at < REUSE_MS) return { reused: true, at: last.at, result: last.result };
  if (inflight) {
    const c = await inflight;
    return { reused: true, at: c.at, result: c.result };
  }
  const p = readAndBuild();
  inflight = p;
  try {
    const c = await p;
    last = c;
    return { reused: false, at: c.at, result: c.result };
  } finally {
    if (inflight === p) inflight = null;
  }
}

/** 200 본문 */
export function okBody(core: StockExportCore, served: { reused: boolean; at: number }): StockExportOk {
  const nowMs = Date.now();
  return {
    ok: true,
    schema: STOCK_EXPORT_SCHEMA,
    readAt: new Date(served.at).toISOString(),
    servedAt: new Date(nowMs).toISOString(),
    reused: served.reused,
    ageSec: Math.max(0, Math.round((nowMs - served.at) / 1000)),
    nextFreshAt: new Date(served.at + REUSE_MS).toISOString(),
    complete: core.complete,
    failed: core.failed,
    summary: core.summary,
    devices: core.devices,
    forecast: core.forecast,
    incoming: core.incoming,
  };
}

/** 실패 본문(쉬운 말, 값 없음) */
export function failBody(code: StockExportFail['code'], failed?: StockExportFailedTab[]): StockExportFail {
  switch (code) {
    case 'unauthorized':
      return { ok: false, schema: STOCK_EXPORT_SCHEMA, code, message: '연결 키가 맞지 않아요.' };
    case 'not_configured':
      return { ok: false, schema: STOCK_EXPORT_SCHEMA, code, message: 'IT 재고 창구가 아직 꺼져 있어요.' };
    case 'sheet_unavailable':
      return {
        ok: false,
        schema: STOCK_EXPORT_SCHEMA,
        code,
        message: 'IT재고 시트를 지금 못 읽어요(읽기 한도일 수 있어요). 1분 뒤 다시 해 주세요.',
        retryAfterSec: 60,
        failed: failed ?? [],
      };
    default:
      return { ok: false, schema: STOCK_EXPORT_SCHEMA, code: 'internal', message: 'IT 재고를 못 읽었어요. 잠시 뒤 다시 해 주세요.' };
  }
}
