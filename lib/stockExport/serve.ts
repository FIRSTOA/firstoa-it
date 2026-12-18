import 'server-only';

/**
 * 영업웹 IT 재고 창구 — 설정·키 확인·60초 재사용 (설계 2026-12-09-it-stock-export S1·S5·S7·S10·§3-7).
 *
 * **이 파일은 app/api/export/it-stock/route.ts 만 import 한다.** IT 화면·서버 액션·홈이 import 하면 안 됨 —
 * CLAUDE.md "속도"의 "구글시트 읽은 결과는 보관하지 않음" 결정의 예외는 이 창구 하나(영업웹 요청 보호용 60초).
 * listAllAssets·loadStockForecastData 는 감싸거나 고치지 않고 부르기만 함. 로그엔 키·값·본문을 안 남김.
 *
 * 기다림 한도(2026-12-10 18:44~18:46 504·느린 200 신고): 진행 중 읽기 공유에 끝이 없어서, 읽기 하나가 66·80초 걸리자
 * 그 뒤 요청이 전부 같은 읽기에 붙어 60초 504(영업웹은 20초 시간 초과). 구글 호출(googleapis)엔 기본 시간 제한이 없음.
 * → 요청마다 STOCK_EXPORT_WAIT_MS(15초)까지만 기다리고 503 sheet_unavailable(Retry-After 60), 읽기는 끊지 않고
 *   after(keepReadAlive) 로 끝까지 살려 다음 요청이 재사용. 60초 넘은 진행 중 읽기는 버리고 새로 읽음.
 */
import { DATA_SOURCE } from '@/lib/dataSource';
import { isInventorySheetConfigured } from '@/lib/inventory/sheets';
import { loadIncomingData, type IncomingLoadResult } from '@/lib/stockForecast/incomingLoad';
import { loadStockForecastData } from '@/lib/stockForecast/load';
import { lastChangedAt, readMarks } from '@/lib/stockReserve/store';
import { CATEGORIES } from '@/lib/types';
import { buildStockExport } from './build';
import { readExportInventory } from './dbRead';
import { keyMatchesEnv } from './keyCheck';
import {
  STOCK_EXPORT_SCHEMA,
  type StockExportCore,
  type StockExportFail,
  type StockExportFailedTab,
  type StockExportOk,
} from './types';
import { keepAliveUntil, TIMED_OUT, waitUntilDeadline } from './waitLimit';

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

/**
 * 한 요청이 읽기를 기다리는 최대 시간(2026-12-10 18:44~18:46 504 — 읽기 하나가 66·80초 걸렸는데 기다림에 끝이 없어
 * 같이 기다린 요청이 전부 60초 504 가 됨). 영업웹 fetch 제한 20초보다 짧게 → 넘으면 503 sheet_unavailable + Retry-After 60.
 * 읽기 자체는 끊지 않음(다음 요청이 그 결과를 60초 재사용).
 */
export const STOCK_EXPORT_WAIT_MS = 15_000;
/** 답한 뒤에도 읽기가 끝날 때까지 함수를 살려 두는 한도(요청 시작부터) — route maxDuration 60 보다 짧게(시간 초과 줄이 안 생기게) */
export const STOCK_EXPORT_KEEP_ALIVE_MS = 55_000;
/** 진행 중 읽기가 이보다 오래되면 붙지 않고 새로 읽음(구글 호출엔 기본 시간 제한이 없어 영영 안 끝날 수 있음) — route maxDuration 과 같게 */
const INFLIGHT_STALE_MS = 60_000;
/** 읽기가 이보다 오래 걸리면 부분별 ms 를 로그에 남김(어디가 느렸는지 — 값 없음) */
const SLOW_READ_LOG_MS = 5_000;
/** 담아 둔 것이 있을 때 예약 변경 시각(Supabase) 확인을 기다리는 한도 — 넘으면 못 읽은 것으로 보고 재사용(RS16 원래 규칙) */
const CHANGED_CHECK_WAIT_MS = 3_000;

type Built =
  | { kind: 'ok'; core: StockExportCore }
  | { kind: 'unavailable'; failed: StockExportFailedTab[] };

/** at = 다 읽은 시각, startedAt = 읽기 시작 시각(예약 기록이 이 뒤에 바뀌었는지 비교 — RS16) */
type Cached = { at: number; startedAt: number; result: Built };
type Inflight = { startedAt: number; promise: Promise<Cached> };
let last: Cached | null = null;
let inflight: Inflight | null = null;

/** p 가 끝나는 시각을 시작부터 ms 로 적어 둠(로그용) */
function timed<T>(p: Promise<T>, startedAt: number, into: Record<string, number>, key: string): Promise<T> {
  return p.finally(() => {
    into[key] = Date.now() - startedAt;
  });
}

async function readAndBuild(startedAt: number): Promise<Cached> {
  const ms: Record<string, number> = {};
  const [inv, forecast, incoming, marks] = await Promise.all([
    timed(readExportInventory('export-stock', { fields: 'list' }), startedAt, ms, 'sheet'),
    timed(loadStockForecastData(), startedAt, ms, 'forecast'),
    // 들어올 예정(IN22) — 못 읽어도 기기·출고 예정은 그대로 나감(incoming 칸만 { ok:false, code:'read_failed' }). 로그엔 code 만
    timed(
      loadIncomingData().catch((e: unknown): IncomingLoadResult => {
        console.warn('[it-stock-export] 들어올 예정 읽기 실패', (e as { code?: string } | null)?.code ?? 'unknown');
        return { ok: false, error: 'read_failed' };
      }),
      startedAt,
      ms,
      'incoming',
    ),
    // 예약 표식(reservedVia) — 못 읽으면 null(예약된 기기는 'unknown'). 로그엔 code 만(store 가 찍음)
    timed(
      readMarks()
        .then((r) => (r.ok ? r.marks : null))
        .catch(() => null),
      startedAt,
      ms,
      'marks',
    ),
  ]);
  const at = Date.now();
  if (inv.dataAgeMin !== null) console.log(`[it-stock-export] dataAgeMin=${inv.dataAgeMin}`);
  if (at - startedAt >= SLOW_READ_LOG_MS) {
    console.warn(
      `[it-stock-export] 느린 읽기 sheet=${ms.sheet}ms forecast=${ms.forecast}ms incoming=${ms.incoming}ms marks=${ms.marks}ms total=${at - startedAt}ms`,
    );
  }
  const result = buildStockExport({ assets: inv.assets, failed: inv.failed, forecast, incoming, marks, now: at });
  return { at, startedAt, result };
}

/**
 * 읽기를 시작해 진행 중으로 둠. 결과 담기·진행 중 풀기는 여기서 붙임 — 기다리던 요청이 먼저 답하고 떠나도 읽기는 끝까지 가서
 * 다음 요청이 재사용(예외는 안 담음 — 다음 요청이 다시 시도, 로그엔 이름만). 버린(오래된) 읽기가 늦게 끝나도 더 새 결과를 덮지 않음.
 */
function startRead(): Inflight {
  const startedAt = Date.now();
  const entry: Inflight = { startedAt, promise: readAndBuild(startedAt) };
  inflight = entry;
  entry.promise
    .then(
      (c) => {
        if (!last || c.startedAt >= last.startedAt) last = c;
      },
      (err: unknown) => {
        console.warn(`[it-stock-export] 읽기 실패 ${err instanceof Error ? err.name : 'unknown'} ${Date.now() - startedAt}ms`);
      },
    )
    .finally(() => {
      if (inflight === entry) inflight = null;
    });
  return entry;
}

/** 답한 뒤 after() 에서 부름 — 진행 중 읽기가 끝나거나 deadline 이 될 때까지만 함수를 살려 둠(읽기 결과·예외는 startRead 가 처리) */
export function keepReadAlive(pending: Promise<unknown>, deadline: number): Promise<void> {
  return keepAliveUntil(pending, deadline);
}

export type StockExportServed = { reused: boolean; at: number; result: Built };
/** 기다림 한도를 넘김 — 503 sheet_unavailable 로 답하고, pending 은 keepReadAlive 로 살려 둠 */
export type StockExportSlow = { slow: true; joined: boolean; pending: Promise<unknown> };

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

/**
 * 60초 안이면(예약이 안 바뀌었을 때) 담아 둔 것, 읽는 중이면 같이 기다림 — 단 deadline(시각)까지만.
 * 넘으면 { slow } (읽기는 계속 — 다음 요청이 재사용). 예외는 안 담음(다음 요청이 다시 시도).
 * 예약 변경 시각 확인(changedSince)은 3초까지만 — 못 보면 그냥 재사용(원래 규칙: 시각을 못 읽으면 재사용).
 */
export async function getStockExport(deadline: number): Promise<StockExportServed | StockExportSlow> {
  const now = Date.now();
  const cached = last;
  if (cached && now - cached.at < REUSE_MS) {
    const changed = await waitUntilDeadline(changedSince(cached, now), Math.min(deadline, now + CHANGED_CHECK_WAIT_MS));
    if (changed !== true) return { reused: true, at: cached.at, result: cached.result };
  }
  let entry = inflight;
  let joined = true;
  if (!entry || Date.now() - entry.startedAt >= INFLIGHT_STALE_MS) {
    if (entry) console.warn(`[it-stock-export] 진행 중 읽기가 ${Date.now() - entry.startedAt}ms 째라 새로 읽어요`);
    entry = startRead();
    joined = false;
  }
  const c = await waitUntilDeadline(entry.promise, deadline);
  if (c === TIMED_OUT) return { slow: true, joined, pending: entry.promise };
  return { reused: joined, at: c.at, result: c.result };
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

/**
 * 기다림 한도를 넘긴 503 의 failed — 이번 응답 안에 다섯 탭 전부 못 읽음(sheet_unavailable 의 원래 뜻 그대로).
 * status null = 구글 응답 없음(연결 끊김과 같은 꼴), quota false = 한도라고 확인한 게 아님.
 */
export function slowFailedTabs(): StockExportFailedTab[] {
  return CATEGORIES.map((tab) => ({ tab, status: null, quota: false }));
}

/** 실패 본문(쉬운 말, 값 없음). reason 'slow' = 읽기가 오래 걸려 기다림 한도를 넘김(글만 다름 — code·칸은 같음) */
export function failBody(code: StockExportFail['code'], failed?: StockExportFailedTab[], reason?: 'slow'): StockExportFail {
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
        message:
          reason === 'slow'
            ? 'IT재고 시트를 읽는 데 오래 걸리고 있어요. 1분 뒤 다시 해 주세요.'
            : 'IT재고 시트를 지금 못 읽어요(읽기 한도일 수 있어요). 1분 뒤 다시 해 주세요.',
        retryAfterSec: 60,
        failed: failed ?? [],
      };
    default:
      return { ok: false, schema: STOCK_EXPORT_SCHEMA, code: 'internal', message: 'IT 재고를 못 읽었어요. 잠시 뒤 다시 해 주세요.' };
  }
}
