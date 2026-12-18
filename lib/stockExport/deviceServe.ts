import 'server-only';

/**
 * 영업웹 기기 상세 사양 창구 — 설정·60초 사본·폭주 셈·찾기·본문 (설계 2026-12-10-it-device-spec-export DV2·DV5~DV8·DV16~DV18).
 *
 * **이 파일은 app/api/export/it-stock/device/route.ts 만 import 한다.** IT 화면·서버 액션·홈·다른 라우트가 import 하면 안 됨 —
 * "구글시트 읽은 결과는 보관하지 않음" 결정의 예외가 영업웹 창구 두 곳(목록 serve.ts + 이 파일)이고, 둘은 사본을 나눠 쓰지 않음.
 * listAllAssets 는 감싸거나 고치지 않고 부르기만 함. 기기 하나씩 시트를 읽지 않음(분당 60회 한도 보호).
 * 로그엔 키·자산번호·값·본문을 안 남김(Supabase 오류는 code 만).
 */
import { DATA_SOURCE } from '@/lib/dataSource';
import { INTERNAL_STOCK_STATUSES } from '@/lib/filters';
import { isInventorySheetConfigured } from '@/lib/inventory/sheets';
import type { InventoryRead } from '@/lib/inventory/tabRead';
import { overhaulAssetKey } from '@/lib/overhaulSpec/config';
import { readOverhaulLatestForExport, type OverhaulExportRecord } from '@/lib/overhaulSpec/store';
import type { Asset } from '@/lib/types';
import { buildDeviceExport } from './deviceBuild';
import { exportReadsFromDb, readExportInventory } from './dbRead';
import { exportKeyConfigured, keyMatchesEnv } from './keyCheck';
import {
  DEVICE_ASSET_ID_MAX,
  DEVICE_CATEGORIES,
  DEVICE_EXPORT_ENABLED,
  DEVICE_EXPORT_SCHEMA,
  DEVICE_MISS_REREAD_MS,
  DEVICE_RATE_PER_MIN,
  DEVICE_REUSE_MS,
  type DeviceCategory,
  type DeviceExportCore,
  type DeviceExportFail,
  type DeviceExportFailCode,
  type DeviceExportOk,
  type DeviceOverhaulRecord,
} from './deviceTypes';
import { keepAliveUntil, TIMED_OUT, waitUntilDeadline } from './waitLimit';

/** 읽기 창구와 같은 키(DV2) */
export const DEVICE_KEY_ENV = 'IT_STOCK_EXPORT_KEY';

/** 설정 확인(DV16·§2) — 이 창구 스위치 · 키 32자↑ · 시트 모드 · 시트 설정. 아니면 503 not_configured */
export function deviceConfigured(): boolean {
  if (!DEVICE_EXPORT_ENABLED) return false;
  if (!exportKeyConfigured(DEVICE_KEY_ENV)) return false;
  if (DATA_SOURCE !== 'sheets') return false;
  if (!isInventorySheetConfigured()) return false;
  return true;
}

export function deviceKeyMatches(header: string | null | undefined): boolean {
  return keyMatchesEnv(header, DEVICE_KEY_ENV);
}

// ───────── 폭주 셈(DV17) — 키가 맞은 요청만, 인스턴스 메모리 ─────────
const hits: number[] = [];

/** true = 허용(셈에 넣음), false = 60초 120회 넘음 */
export function deviceRateAllow(now = Date.now()): boolean {
  while (hits.length && now - hits[0] >= 60_000) hits.shift();
  if (hits.length >= DEVICE_RATE_PER_MIN) return false;
  hits.push(now);
  return true;
}

// ───────── 요청 검사(DV4) ─────────

export type DeviceRequest = { assetId: string; category: DeviceCategory };
export type DeviceRequestCheck = { ok: true; value: DeviceRequest } | { ok: false; field: 'assetId' | 'category' };

export function parseDeviceRequest(url: URL): DeviceRequestCheck {
  const category = (url.searchParams.get('category') ?? '').trim();
  if (!(DEVICE_CATEGORIES as readonly string[]).includes(category)) return { ok: false, field: 'category' };
  const assetId = (url.searchParams.get('assetId') ?? '').trim();
  if (!assetId || assetId.length > DEVICE_ASSET_ID_MAX || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(assetId)) {
    return { ok: false, field: 'assetId' };
  }
  return { ok: true, value: { assetId, category: category as DeviceCategory } };
}

// ───────── 60초 사본(DV5·DV6) ─────────
/**
 * 기다림 한도(2026-12-10 목록 창구 504 와 같은 구조 — 진행 중 읽기 공유에 끝이 없었음): 요청마다 15초까지만 읽기를 기다리고
 * 넘으면 503 sheet_unavailable(Retry-After 60). 읽기는 끊지 않고 after(keepDeviceReadAlive) 로 살려 다음 요청이 재사용.
 */
export const DEVICE_WAIT_MS = 15_000;
/** 답한 뒤 읽기를 살려 두는 한도(요청 시작부터) — route maxDuration 30 보다 짧게 */
export const DEVICE_KEEP_ALIVE_MS = 27_000;
/** 진행 중 읽기가 이보다 오래되면 붙지 않고 새로 읽음(구글 호출엔 기본 시간 제한이 없음) — route maxDuration 과 같게 */
const DEVICE_INFLIGHT_STALE_MS = 30_000;
const DEVICE_SLOW_READ_LOG_MS = 5_000;

type Snapshot = { at: number; startedAt: number; read: InventoryRead };
type Inflight = { startedAt: number; promise: Promise<Snapshot> };
// 사본은 읽는 범위마다 따로 — 시트 모드는 5탭을 한 번에 읽으므로 한 칸(''), 앱 DB 모드는 요청받은 품목 하나씩(전송량)
const lastBy = new Map<string, Snapshot>();
const inflightBy = new Map<string, Inflight>();
const snapKey = (category: string) => (exportReadsFromDb('export-device') ? category : '');

async function readSnapshot(startedAt: number, category: string): Promise<Snapshot> {
  const r = snapKey(category)
    ? await readExportInventory('export-device', {
        categories: [category],
        fields: category === '노트북' || category === '데스크탑' ? 'detail' : 'list',
      })
    : await readExportInventory('export-device');
  const read: InventoryRead = { assets: r.assets, failed: r.failed };
  if (r.dataAgeMin !== null) console.log(`[it-stock-device] dataAgeMin=${r.dataAgeMin}`);
  const at = Date.now();
  if (at - startedAt >= DEVICE_SLOW_READ_LOG_MS) console.warn(`[it-stock-device] 느린 읽기 sheet=${at - startedAt}ms`);
  return { at, startedAt, read };
}

/** 읽기 시작 — 담기·진행 중 풀기는 여기서 붙임(기다리던 요청이 먼저 떠나도 끝까지 감). 예외는 안 담음(다음 요청이 다시 시도) */
function startRead(category: string): Inflight {
  const key = snapKey(category);
  const startedAt = Date.now();
  const entry: Inflight = { startedAt, promise: readSnapshot(startedAt, category) };
  inflightBy.set(key, entry);
  entry.promise
    .then(
      (snap) => {
        const prev = lastBy.get(key);
        if (!prev || snap.startedAt >= prev.startedAt) lastBy.set(key, snap);
      },
      (err: unknown) => {
        console.warn(`[it-stock-device] 읽기 실패 ${err instanceof Error ? err.name : 'unknown'} ${Date.now() - startedAt}ms`);
      },
    )
    .finally(() => {
      if (inflightBy.get(key) === entry) inflightBy.delete(key);
    });
  return entry;
}

type SharedResult = { snap: Snapshot; joined: boolean } | { slow: true; pending: Promise<unknown> };

/** 진행 중 읽기를 deadline 까지만 같이 기다림(DEVICE_INFLIGHT_STALE_MS 넘은 진행 중 읽기는 버리고 새로) */
async function shared(category: string, deadline: number): Promise<SharedResult> {
  let entry = inflightBy.get(snapKey(category));
  let joined = true;
  if (!entry || Date.now() - entry.startedAt >= DEVICE_INFLIGHT_STALE_MS) {
    if (entry) console.warn(`[it-stock-device] 진행 중 읽기가 ${Date.now() - entry.startedAt}ms 째라 새로 읽어요`);
    entry = startRead(category);
    joined = false;
  }
  const snap = await waitUntilDeadline(entry.promise, deadline);
  if (snap === TIMED_OUT) return { slow: true, pending: entry.promise };
  return { snap, joined };
}

type SnapResult = { snap: Snapshot; reused: boolean } | { slow: true; pending: Promise<unknown> };

async function getSnapshot(category: string, deadline: number): Promise<SnapResult> {
  const now = Date.now();
  const last = lastBy.get(snapKey(category));
  if (last && now - last.at < DEVICE_REUSE_MS) return { snap: last, reused: true };
  const r = await shared(category, deadline);
  return 'slow' in r ? r : { snap: r.snap, reused: r.joined };
}

/** 사본이 이만큼 넘게 묵었으면 새로 읽음(DV6 — 15초 바닥). 방금 읽었으면 그대로 */
async function refreshIfOlderThan(category: string, snap: Snapshot, ms: number, deadline: number): Promise<SnapResult> {
  if (Date.now() - snap.at < ms) return { snap, reused: true };
  const r = await shared(category, deadline);
  return 'slow' in r ? r : { snap: r.snap, reused: r.joined };
}

/** 답한 뒤 after() 에서 부름 — 읽기가 끝나거나 deadline 까지만 함수를 살려 둠 */
export function keepDeviceReadAlive(pending: Promise<unknown>, deadline: number): Promise<void> {
  return keepAliveUntil(pending, deadline);
}

// ───────── 찾기 + 만들기 ─────────

export type DeviceServed =
  | { kind: 'ok'; core: DeviceExportCore; readAt: number; reused: boolean; specFrom: string }
  /** pending = 기다림 한도를 넘겨 답하는 경우의 진행 중 읽기(route 가 after 로 살려 둠). 탭을 못 읽은 경우엔 없음 */
  | { kind: 'sheet_unavailable'; pending?: Promise<unknown> }
  | { kind: 'not_found' }
  | { kind: 'not_in_stock'; status: string };

type Found = { kind: 'found'; asset: Asset } | { kind: 'not_found' } | { kind: 'not_in_stock'; status: string };

function findIn(snap: Snapshot, req: DeviceRequest): Found {
  const asset = snap.read.assets.find((a) => a.category === req.category && String(a.assetId ?? '').trim() === req.assetId);
  if (!asset) return { kind: 'not_found' };
  if (!INTERNAL_STOCK_STATUSES.includes(asset.status)) return { kind: 'not_in_stock', status: String(asset.status ?? '') };
  return { kind: 'found', asset };
}

const tabFailed = (snap: Snapshot, category: string) => snap.read.failed.some((f) => f.tab === category);

/** deadline = 읽기를 기다릴 끝 시각(요청 시작 + DEVICE_WAIT_MS) — 넘으면 sheet_unavailable + pending */
export async function serveDevice(req: DeviceRequest, deadline: number): Promise<DeviceServed> {
  const first = await getSnapshot(req.category, deadline);
  if ('slow' in first) return { kind: 'sheet_unavailable', pending: first.pending };
  let { snap, reused } = first;
  if (tabFailed(snap, req.category)) return { kind: 'sheet_unavailable' };

  let found = findIn(snap, req);
  if (found.kind !== 'found') {
    // 목록에 막 보인 기기를 "없음"으로 오래 두지 않게 — 사본이 15초 넘었으면 한 번만 새로 읽고 다시 봄.
    // 다시 읽기가 한도를 넘기면 옛 사본의 "없음"을 답하지 않고 503(확인 못 함)
    const again = await refreshIfOlderThan(req.category, snap, DEVICE_MISS_REREAD_MS, deadline);
    if ('slow' in again) return { kind: 'sheet_unavailable', pending: again.pending };
    if (again.snap !== snap) {
      snap = again.snap;
      reused = again.reused;
      if (tabFailed(snap, req.category)) return { kind: 'sheet_unavailable' };
      found = findIn(snap, req);
    }
  }
  if (found.kind === 'not_found') return { kind: 'not_found' };
  if (found.kind === 'not_in_stock') return { kind: 'not_in_stock', status: found.status };

  // 노트북·데스크탑만 앱 DB(요청마다 1번). 실패는 경고만 — 로그엔 code 만
  let record: OverhaulExportRecord | null = null;
  let recordFailed = false;
  if (req.category === '노트북' || req.category === '데스크탑') {
    try {
      record = await readOverhaulLatestForExport(overhaulAssetKey(found.asset.assetId));
    } catch (e) {
      recordFailed = true;
      console.warn('[it-stock-device] 오버홀 기록 읽기 실패', (e as { code?: string } | null)?.code ?? 'unknown');
    }
  }
  const core = buildDeviceExport({ asset: found.asset, record: record as DeviceOverhaulRecord | null, recordFailed, now: Date.now() });
  return { kind: 'ok', core, readAt: snap.at, reused, specFrom: core.specFrom };
}

// ───────── 본문 ─────────

export function okBody(core: DeviceExportCore, served: { reused: boolean; readAt: number }): DeviceExportOk {
  return {
    ok: true,
    schema: DEVICE_EXPORT_SCHEMA,
    readAt: new Date(served.readAt).toISOString(),
    servedAt: new Date().toISOString(),
    reused: served.reused,
    device: core.device,
    specStatus: core.specStatus,
    specFrom: core.specFrom,
    specAt: core.specAt,
    warnings: core.warnings,
    notTracked: core.notTracked,
  };
}

export function failBody(
  code: DeviceExportFailCode,
  extra?: { field?: DeviceExportFail['field']; status?: string; slow?: boolean },
): DeviceExportFail {
  const base = { ok: false as const, schema: DEVICE_EXPORT_SCHEMA, code };
  switch (code) {
    case 'unauthorized':
      return { ...base, message: '연결 키가 맞지 않아요.' };
    case 'not_configured':
      return { ...base, message: 'IT 기기 상세 창구가 아직 꺼져 있어요.' };
    case 'bad_request':
      return {
        ...base,
        message: extra?.field === 'method' ? 'GET 으로만 불러 주세요.' : '자산번호(assetId)와 품목(category)을 확인해 주세요.',
        ...(extra?.field ? { field: extra.field } : {}),
      };
    case 'not_found':
      return { ...base, message: 'IT재고에서 이 기기를 못 찾았어요. 목록을 새로 읽어 주세요.' };
    case 'not_in_stock':
      return {
        ...base,
        message: '이 기기는 지금 내부재고가 아니에요. 목록을 새로 읽어 주세요.',
        ...(extra?.status !== undefined ? { status: extra.status } : {}),
      };
    case 'rate_limited':
      return { ...base, message: '요청이 너무 많아요. 1분 뒤에 다시 해 주세요.', retryAfterSec: 60 };
    case 'sheet_unavailable':
      return {
        ...base,
        message: extra?.slow
          ? 'IT재고 시트를 읽는 데 오래 걸리고 있어요. 1분 뒤 다시 해 주세요.'
          : 'IT재고 시트를 지금 못 읽어요(읽기 한도일 수 있어요). 1분 뒤 다시 해 주세요.',
        retryAfterSec: 60,
      };
    default:
      return { ...base, code: 'internal', message: 'IT 기기 상세를 못 읽었어요. 잠시 뒤 다시 해 주세요.' };
  }
}
