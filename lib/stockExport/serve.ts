import 'server-only';

/**
 * 영업웹 IT 재고 창구 — 설정·키 확인·60초 재사용 (설계 2026-12-09-it-stock-export S1·S5·S7·S10·§3-7).
 *
 * **이 파일은 app/api/export/it-stock/route.ts 만 import 한다.** IT 화면·서버 액션·홈이 import 하면 안 됨 —
 * CLAUDE.md "속도"의 "구글시트 읽은 결과는 보관하지 않음" 결정의 예외는 이 창구 하나(영업웹 요청 보호용 60초).
 * listAllAssets·loadStockForecastData 는 감싸거나 고치지 않고 부르기만 함. 로그엔 키·값·본문을 안 남김.
 */
import { DATA_SOURCE } from '@/lib/dataSource';
import { isInventorySheetConfigured, listAllAssets } from '@/lib/inventory/sheets';
import { loadIncomingData, type IncomingLoadResult } from '@/lib/stockForecast/incomingLoad';
import { loadStockForecastData } from '@/lib/stockForecast/load';
import { lastChangedAt, readMarks } from '@/lib/stockReserve/store';
import { buildStockExport } from './build';
import { keyMatchesEnv } from './keyCheck';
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
/** 예약이 바뀐 뒤 다시 읽기는 이만큼 간격을 둠(RS16 — 구글 읽기 한도 보호) */
const RESERVE_REREAD_FLOOR_MS = 10_000;

/** 설정 확인 — 키(32자 이상)·시트 설정·시트 모드. 아니면 503 not_configured */
export function checkExportConfigured(): { ok: true } | { ok: false } {
  const key = (process.env[STOCK_EXPORT_KEY_ENV] ?? '').trim();
  if (key.length < MIN_KEY_LENGTH) return { ok: false };
  if (DATA_SOURCE !== 'sheets') return { ok: false };
  if (!isInventorySheetConfigured()) return { ok: false };
  return { ok: true };
}

/** 키 비교(S7) — 실제 비교는 keyCheck.ts(읽기·쓰기 창구 공용): sha256 + timingSafeEqual, 앞뒤 공백 뗌, 환경값이 없거나 32자 미만이면 늘 false */
export function keyMatches(header: string | null | undefined): boolean {
  return keyMatchesEnv(header, STOCK_EXPORT_KEY_ENV);
}

type Built =
  | { kind: 'ok'; core: StockExportCore }
  | { kind: 'unavailable'; failed: StockExportFailedTab[] };

/** at = 다 읽은 시각, startedAt = 읽기 시작 시각(예약 기록이 이 뒤에 바뀌었는지 비교 — RS16) */
type Cached = { at: number; startedAt: number; result: Built };
let last: Cached | null = null;
let inflight: Promise<Cached> | null = null;

async function readAndBuild(): Promise<Cached> {
  const startedAt = Date.now();
  const [inv, forecast, incoming, marks] = await Promise.all([
    listAllAssets(),
    loadStockForecastData(),
    // 들어올 예정(IN22) — 못 읽어도 기기·출고 예정은 그대로 나감(incoming 칸만 { ok:false, code:'read_failed' }). 로그엔 code 만
    loadIncomingData().catch((e: unknown): IncomingLoadResult => {
      console.warn('[it-stock-export] 들어올 예정 읽기 실패', (e as { code?: string } | null)?.code ?? 'unknown');
      return { ok: false, error: 'read_failed' };
    }),
    // 예약 표식(reservedVia) — 못 읽으면 null(예약된 기기는 'unknown'). 로그엔 code 만(store 가 찍음)
    readMarks()
      .then((r) => (r.ok ? r.marks : null))
      .catch(() => null),
  ]);
  const at = Date.now();
  const result = buildStockExport({ assets: inv.assets, failed: inv.failed, forecast, incoming, marks, now: at });
  return { at, startedAt, result };
}

export type StockExportServed = { reused: boolean; at: number; result: Built };

/**
 * 담아 둔 결과가 "예약이 바뀐 뒤"에 낡았나(RS16) — 예약 기록의 마지막 변경 시각이 읽기 시작보다 새로우면 true.
 * 읽은 지 10초 안이면 보지 않음(한도 보호). 시각을 못 읽으면(표 없음·오류) false = 그냥 재사용.
 */
async function changedSince(c: Cached, now: number): Promise<boolean> {
  if (now - c.at < RESERVE_REREAD_FLOOR_MS) return false;
  try {
    const r = await lastChangedAt();
    if (!r.ok || !r.at) return false;
    const ms = Date.parse(r.at);
    return !Number.isNaN(ms) && ms > c.startedAt;
  } catch {
    return false;
  }
}

/** 60초 안이면(예약이 안 바뀌었을 때) 담아 둔 것, 읽는 중이면 같이 기다림. 예외는 안 담음(다음 요청이 다시 시도) */
export async function getStockExport(): Promise<StockExportServed> {
  const now = Date.now();
  if (last && now - last.at < REUSE_MS && !(await changedSince(last, now))) {
    return { reused: true, at: last.at, result: last.result };
  }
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
