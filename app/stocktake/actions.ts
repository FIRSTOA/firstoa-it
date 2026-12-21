'use server';

import { revalidatePath } from 'next/cache';
import { createAsset, updateAsset } from '@/app/actions';
import { DATA_SOURCE } from '@/lib/dataSource';
import { findInventoryAssets, readInventoryAssets } from '@/lib/inventory/readSource';
// listAllAssets 는 아래 listAllAssetsUnified 만 씀(다른 화면이 Supabase 모드에서 부르는 공용 함수 — ③에서 안 건드림).
// 실재고 조사 자신의 읽기는 전부 읽기 입구(readInventoryAssets·findInventoryAssets)로 갑니다.
import { listAllAssets } from '@/lib/inventory/sheets';
import { isQuotaFailure, type InventoryRead } from '@/lib/inventory/tabRead';
import {
  buildInitialResults,
  checkStocktakeHistory,
  checkStocktakeLocation,
  describeSheetReadError,
  isSameShelf,
  readAllStocktakePages,
  rowToStocktakeSession,
  shelfKeyOf,
  shelfLocationsFrom,
  type StocktakeItem,
  type StocktakeItemStatus,
  type StocktakeSession,
  type StocktakeSessionRow,
} from '@/lib/stocktake';
import { CATEGORIES, rowToAsset, type Asset, type AssetRow } from '@/lib/types';
import { ASSETS_TABLE, createAdminClient, STOCKTAKE_TABLE } from '@/lib/supabase/server';
import { looksLikeShelfLocation } from '@/lib/zoneStatus';

export type ActionResult = { ok: true } | { ok: false; error: string };

function toMessage(error: { code?: string; message: string }): string {
  if (error.code === '42P01') return '테이블이 없어요. supabase/stocktake_schema.sql 을 먼저 실행하세요.';
  return `저장에 실패했어요: ${error.message}`;
}

/**
 * DATA_SOURCE에 맞는 쪽에서 전체 자산을 읽습니다 (app/page.tsx와 동일한 분기).
 * 시트 모드는 5탭 한 번에 읽기(listAllAssets — 읽기 1회) — 못 읽은 탭은 failed 로 같이 옴(화면이 주황 띠로 알림).
 * Supabase 모드는 탭이 없으니 failed 늘 빈 목록, 오류면 throw.
 */
export async function listAllAssetsUnified(): Promise<InventoryRead> {
  if (DATA_SOURCE === 'sheets') return listAllAssets();

  const supabase = createAdminClient();
  const { data, error } = await supabase.from(ASSETS_TABLE).select('*');
  if (error) throw new Error(error.message);
  return { assets: ((data ?? []) as AssetRow[]).map(rowToAsset), failed: [] };
}

/**
 * 실재고 조사용 IT재고 읽기 — 한 번에 읽고, 못 읽은 탭을 조사 쪽 모양으로
 * (못 읽은 탭이 빠진 채 조사 목록이 저장되지 않게 — mergeTabReads 설명). 탭별 실패 로그는 읽기 쪽이 남김.
 * Supabase 모드는 오류면 throw.
 *
 * ③ W-E1 ⓔ(2026-12-19): 시트 모드는 읽기 입구 한 곳으로 — 구글시트면 예전과 같은 5탭 batchGet 1번,
 * 앱 DB('stocktake' 스위치가 켜졌을 때)면 Supabase 한 번. 칸 묶음 'list' 로 넉넉합니다
 * (조사 목록 buildInitialResults 의 assetId·category·model·brand·location, 선반 목록의 location,
 *  위치 쓰기 updateAsset 의 before = 방금 읽은 줄 — 시트에 쓰는 칸은 전부 'list' 안).
 * **Supabase 모드(DATA_SOURCE='supabase')는 예전 그대로 listAllAssetsUnified** — 앱 DB 사본은 시트 거울이라 그 모드에서 쓰면 안 됩니다.
 */
async function readInventoryForStocktake(): Promise<{ assets: Asset[]; failedTabs: string[]; quota: boolean }> {
  const { assets, failed } =
    DATA_SOURCE === 'sheets' ? await readInventoryAssets('stocktake', { fields: 'list' }) : await listAllAssetsUnified();
  return { assets, failedTabs: failed.map((f) => f.tab), quota: failed.some(isQuotaFailure) };
}

/**
 * 읽기 한도(429)로 못 읽었을 때 한 번 더 읽기 전 기다리는 시간. 구글 라이브러리가 이미 2초 안에 3번 다시 해 보고 실패한 것이라
 * 바로 다시 읽으면 또 막히고 한도만 더 씀 → 조금 기다렸다 **한 번만**. 함수 시간 한도는 넉넉함(Vercel 기본 300초 — 다른 page 의 maxDuration 300 이 배포됨).
 */
const QUOTA_RETRY_WAIT_MS = 8_000;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** readInventoryForStocktake + 읽기 한도로 못 읽었으면 잠깐 기다렸다 한 번만 더(조사 시작처럼 꼭 다 읽어야 하는 곳) */
async function readInventoryForStocktakeRetryingQuota(label: string): Promise<Awaited<ReturnType<typeof readInventoryForStocktake>>> {
  const first = await readInventoryForStocktake();
  if (first.failedTabs.length === 0 || !first.quota) return first;
  console.warn(`[stocktake] ${label} — 읽기 한도로 IT재고를 못 읽어 ${QUOTA_RETRY_WAIT_MS / 1000}초 뒤 한 번 더 읽어요`);
  await wait(QUOTA_RETRY_WAIT_MS);
  return readInventoryForStocktake();
}

function inventoryReadError(failedTabs: string[], quota: boolean, consequence: string): string {
  const what = failedTabs.length >= CATEGORIES.length ? 'IT재고 시트를' : `IT재고 시트의 ${failedTabs.join('·')} 탭을`;
  return (
    `${what} 못 읽어서 ${consequence}. ` +
    (quota
      ? '구글시트 읽기 한도(1분에 60번, 앱 전체가 같이 씀)에 걸린 것 같아요 — 1분쯤 뒤에 다시 해 주세요.'
      : '잠시 뒤에 다시 해 주세요.')
  );
}

export type StocktakeLocationsResult =
  | {
      ok: true;
      /** 선반 열쇠(shelfKeyOf) — 조사 시작·남은 위치·다음 후보 */
      shelves: string[];
      /** 시트에 있는 위치 이름 그대로 — "✎ 위치 수정"에서 사람이 고르는 목록(지난 조사 기록으로 대신할 땐 빈 목록) */
      names: string[];
      /** 일부 탭을 못 읽었거나 지난 조사 기록으로 대신했을 때 보여 줄 문구('' = 시트를 전부 읽음) */
      warning: string;
      /** 'sheet' = IT재고 시트에서(일부 탭만 읽었으면 지난 조사 기록을 보탬), 'history' = 시트를 못 읽어 지난 조사 기록의 선반만 */
      source: 'sheet' | 'history';
      /** 읽기 한도(429)로 못 읽음 — 화면이 잠시 뒤 저절로 한 번 다시 읽어 볼 만함 */
      retrySoon: boolean;
    }
  | { ok: false; error: string; retrySoon: boolean };

/** 시트를 못 읽을 때 위치 목록 대신 쓸 지난 조사 기록 기간 — 매일 선반을 돌므로 60일이면 쓰는 선반이 다 나옴 */
const HISTORY_FALLBACK_DAYS = 60;

/**
 * 지난 60일 조사 기록의 위치 → 선반 열쇠 목록(위치 목록 대신). location 칸만 읽고, 조사 표는 1000줄을 넘으므로 페이지로 끝까지
 * (Supabase 1000줄 잘림). 못 읽으면 null — 부른 쪽이 원래 오류를 그대로 보여 줌.
 */
async function shelvesFromRecentStocktakes(): Promise<string[] | null> {
  const since = new Date(Date.now() - HISTORY_FALLBACK_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const supabase = createAdminClient();
  const { rows, error } = await readAllStocktakePages<{ location: string | null }>((from, to) =>
    supabase
      .from(STOCKTAKE_TABLE)
      .select('location')
      .gte('started_at', since)
      .order('seq', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to)
      .returns<{ location: string | null }[]>(),
  );
  if (error) {
    console.error('[stocktake] 지난 조사 기록 위치 읽기 실패:', error.code ?? '-', error.message);
    return null;
  }
  return shelfLocationsFrom(
    rows.map((r) => r.location ?? ''),
    looksLikeShelfLocation,
  ).shelves;
}

/**
 * 조사 대상 선반 위치 목록(IT재고 위치 값 중 선반 코드처럼 생긴 것). 화면이 필요할 때만 부릅니다 —
 * page 에서 읽으면 조사 화면의 [확인] 한 번마다(서버 액션의 revalidatePath 가 page 를 다시 그림) 시트 5탭을
 * 또 읽어 읽기 한도를 금방 다 써 버림(components/stocktake/useStocktakeLocations.ts).
 *
 * 시트를 못 읽으면(읽기 한도 등) 목록을 텅 비우지 않고 지난 60일 조사 기록의 선반으로 대신 보여 줌(2026-12-01 신고 —
 * 선반 하나 조사 뒤 [＋ 새 조사 시작]의 위치 칸이 비고 빨간 안내만 뜸). 조사 시작(startStocktake)은 여전히 시트를 다 읽어야 함.
 */
export async function loadStocktakeLocations(): Promise<StocktakeLocationsResult> {
  let read: Awaited<ReturnType<typeof readInventoryForStocktake>> | null;
  try {
    read = await readInventoryForStocktake();
  } catch (err) {
    console.error('[stocktake] 위치 목록용 자산 조회 실패:', err instanceof Error ? err.message : err);
    read = null;
  }
  if (read && read.failedTabs.length === 0) {
    const { shelves, names } = shelfLocationsFrom(
      read.assets.map((a) => a.location),
      looksLikeShelfLocation,
    );
    return { ok: true, shelves, names, warning: '', source: 'sheet', retrySoon: false };
  }

  // 시트를 전부 또는 일부 못 읽음 — 지난 조사 기록의 선반을 보태서 목록이 비거나 빠지지 않게
  const quota = read?.quota ?? false;
  const history = await shelvesFromRecentStocktakes();
  if (!read || read.failedTabs.length >= CATEGORIES.length) {
    if (!history || history.length === 0) {
      return {
        ok: false,
        error: read
          ? inventoryReadError(read.failedTabs, quota, '위치 목록을 못 만들었어요')
          : '전산 재고를 불러오지 못해 위치 목록을 못 만들었어요. 잠시 뒤에 [다시 읽기]를 눌러 주세요.',
        retrySoon: quota,
      };
    }
    return {
      ok: true,
      shelves: history,
      names: [],
      warning:
        'IT재고 시트를 지금 못 읽어서' +
        (quota ? '(구글시트 읽기 한도 — 1분에 60번, 앱 전체가 같이 씀)' : '') +
        ` 최근 ${HISTORY_FALLBACK_DAYS}일 조사 기록에 있는 선반으로 보여 드려요 — 새로 생긴 선반은 빠졌을 수 있어요. ` +
        '조사 시작은 시트를 읽어야 해서, 안 되면 1분쯤 뒤에 다시 눌러 주세요.',
      source: 'history',
      retrySoon: quota,
    };
  }

  const fromSheet = shelfLocationsFrom(
    read.assets.map((a) => a.location),
    looksLikeShelfLocation,
  );
  const shelves = Array.from(new Set([...fromSheet.shelves, ...(history ?? [])])).sort();
  const warning =
    inventoryReadError(read.failedTabs, quota, '그 탭에만 있는 위치는 목록에서 빠졌을 수 있어요') +
    (history && history.length > 0 ? ` 최근 ${HISTORY_FALLBACK_DAYS}일 조사 기록의 선반도 같이 보여 드려요.` : '');
  return { ok: true, shelves, names: fromSheet.names, warning, source: 'sheet', retrySoon: quota };
}

type InventoryLookup = { kind: 'found'; asset: Asset } | { kind: 'missing' } | { kind: 'error'; message: string };

function inventoryLookupErrorMessage(quota: boolean): string {
  return 'IT재고 시트를 못 읽었어요' + (quota ? '(구글시트 읽기 한도 — 1분에 60번, 앱 전체가 같이 씀)' : '') + ' — 1분쯤 뒤에 다시 해 주세요.';
}

/**
 * 자산번호 여러 개를 IT재고 5탭에서 **읽기 1회**로 찾기(findAssetsInSheets — batchGet) — "없음"과 "못 읽음"을 나눔.
 * - found = 그 탭에 있음, missing = 5탭을 다 읽었는데 없음, error = 탭 하나라도 못 읽어 있는지 없는지 모름(→ 신규등록·새 줄 만들기 금지).
 * - 예전엔 getAssetFromSheets(...).catch(() => null) 이라 읽기 실패도 "없음"이 되어 사진 스캔이 다른 위치·다른 탭 장비를 "신규등록"으로
 *   분류하고 [재고 반영하기]가 시트에 중복 줄을 만들 수 있었음(11-27). 그 뒤엔 번호마다 getAssetFromSheets 라 서버가 새로 뜨면
 *   번호 하나에 최대 11회를 읽어 선반 하나에 분당 60회 한도를 거의 다 썼음(12-01).
 * - retryOnQuota: 한도(429)로 못 읽었으면 잠깐 기다렸다 한 번만 더(사진 여러 장·반영처럼 사람이 오래 기다린 묶음 작업).
 * - 시트 모드가 아니면 예전처럼 전부 "없음"(Supabase 모드엔 이 조회가 없었음).
 */
async function lookupInventoryMany(
  assetIds: readonly string[],
  opts: { retryOnQuota?: boolean } = {},
): Promise<Map<string, InventoryLookup>> {
  const ids = Array.from(new Set(assetIds.map((id) => id.trim()).filter(Boolean)));
  const out = new Map<string, InventoryLookup>();
  if (ids.length === 0) return out;
  if (DATA_SOURCE !== 'sheets') {
    for (const id of ids) out.set(id, { kind: 'missing' });
    return out;
  }

  // ③ W-E1 ⓔ(2026-12-19) — 읽기 입구 한 곳으로. 구글시트면 예전 findAssetsInSheets 와 같은 batchGet 1회,
  // 앱 DB('stocktake' 스위치가 켜졌을 때)면 그 번호 줄만. 같은 번호가 여러 줄일 때 고르는 규칙(앞 탭 · 같은 탭이면 뒤 줄)은
  // 두 갈래가 같습니다(readSource pickByAssetId). 앱 DB 실패는 429 가 아니라 다시 읽지 않고 바로 "모름"(error)으로 갑니다.
  let res: Awaited<ReturnType<typeof findInventoryAssets>>;
  try {
    res = await findInventoryAssets('stocktake', ids, { fields: 'list' });
    if (opts.retryOnQuota && res.failed.length > 0 && res.failed.some(isQuotaFailure)) {
      console.warn(`[stocktake] 자산번호 ${ids.length}개 찾기 — 읽기 한도로 IT재고를 못 읽어 ${QUOTA_RETRY_WAIT_MS / 1000}초 뒤 한 번 더 읽어요`);
      await wait(QUOTA_RETRY_WAIT_MS);
      res = await findInventoryAssets('stocktake', ids, { fields: 'list' });
    }
  } catch (err) {
    const { status, message } = describeSheetReadError(err);
    console.error('[stocktake] IT재고 자산번호 조회 실패:', status ?? '-', message);
    const msg = inventoryLookupErrorMessage(isQuotaFailure({ status, message }));
    for (const id of ids) out.set(id, { kind: 'error', message: msg });
    return out;
  }

  const unknownMsg = inventoryLookupErrorMessage(res.failed.some(isQuotaFailure));
  let unknown = 0;
  for (const id of ids) {
    const asset = res.found.get(id);
    if (asset) out.set(id, { kind: 'found', asset });
    else if (res.failed.length > 0) {
      out.set(id, { kind: 'error', message: unknownMsg });
      unknown++;
    } else out.set(id, { kind: 'missing' });
  }
  // 탭별 실패 이유는 listAllAssets 가 이미 남김 — 여기선 몇 개를 판단 못 했는지만(자산번호 값은 안 찍음)
  if (unknown > 0) console.error(`[stocktake] IT재고 일부 탭을 못 읽어 자산번호 ${unknown}개는 있는지 없는지 판단 못 함`);
  return out;
}

/** 자산번호 하나 — lookupInventoryMany 와 같은 길(읽기 1회, 서버가 새로 떠도 같음) */
async function lookupInventory(assetId: string): Promise<InventoryLookup> {
  const id = assetId.trim();
  return (await lookupInventoryMany([id])).get(id) ?? { kind: 'missing' };
}

function alreadyInInventoryMessage(found: Asset): string {
  return `이미 IT재고(${found.category} · 위치 ${found.location || '없음'})에 있는 자산번호라 새 줄을 만들지 않았어요 — 사진을 다시 올리면 위치변경으로 나와요.`;
}

export async function startStocktake(
  location: string,
  startedBy: string,
): Promise<ActionResult & { id?: string }> {
  // 사람이 직접 친 위치도 받습니다(2026-12-21 — 목록에 K·I 자리가 안 나와서). 검사는 lib/stocktake 한 곳.
  const checked = checkStocktakeLocation(location);
  if (!checked.ok) return { ok: false, error: checked.error };
  const loc = checked.location;

  let read: Awaited<ReturnType<typeof readInventoryForStocktake>>;
  try {
    // 읽기 한도(429)면 잠깐 기다렸다 한 번만 더 — 위치 목록은 지난 조사 기록으로 대신 보여 줄 수 있지만 조사 목록은 시트가 있어야 만듦
    read = await readInventoryForStocktakeRetryingQuota('조사 시작');
  } catch (err) {
    console.error('[stocktake] 자산 목록 조회 실패:', err);
    return { ok: false, error: '전산 재고를 불러오지 못했어요. 잠시 뒤에 다시 눌러 주세요.' };
  }
  // 한 탭이라도 못 읽었으면 시작하지 않음 — 조사 목록(results)은 시작할 때 한 번 만들어 저장되므로,
  // 그대로 만들면 그 탭 장비가 영영 빠진 조사가 됨("재고가 안 나타남").
  if (read.failedTabs.length > 0) {
    return {
      ok: false,
      error: inventoryReadError(read.failedTabs, read.quota, '조사를 시작하지 않았어요(그 탭 장비가 조사 목록에서 빠지니까요)'),
    };
  }

  // 선반 단위(사용자 결정 2026-11-27) — "B1" 조사에 "B1수리중"·"b1"·전각 "Ｂ１" 장비도 같이(shelfKeyOf).
  // 장비마다 원래 위치 이름은 results[].location 에 남겨 화면이 구분해 보여 줌. 조사 기록의 위치는 선반 열쇠로 저장.
  const shelf = shelfKeyOf(loc);
  const atLocation = read.assets.filter((a) => shelfKeyOf(a.location) === shelf);
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from(STOCKTAKE_TABLE)
    .insert({
      location: shelf,
      started_by: startedBy.trim(),
      results: buildInitialResults(atLocation),
    })
    .select('id')
    .single();

  if (error || !data) {
    console.error('[stocktake] startStocktake 실패:', error);
    return { ok: false, error: toMessage(error ?? { message: '알 수 없는 오류' }) };
  }

  revalidatePath('/stocktake');
  return { ok: true, id: (data as { id: string }).id };
}

async function loadSession(id: string): Promise<StocktakeSession | null> {
  const supabase = createAdminClient();
  const { data, error } = await supabase.from(STOCKTAKE_TABLE).select('*').eq('id', id).single();
  if (error || !data) return null;
  return rowToStocktakeSession(data as StocktakeSessionRow);
}

export async function updateStocktakeItem(
  sessionId: string,
  assetId: string,
  status: StocktakeItemStatus,
  note = '',
): Promise<ActionResult> {
  const session = await loadSession(sessionId);
  if (!session) return { ok: false, error: '조사 세션을 찾지 못했어요.' };

  const results: StocktakeItem[] = session.results.map((r) =>
    r.assetId === assetId ? { ...r, status, note, scannedAt: new Date().toISOString() } : r,
  );

  const supabase = createAdminClient();
  const { error } = await supabase.from(STOCKTAKE_TABLE).update({ results }).eq('id', sessionId);
  if (error) {
    console.error('[stocktake] updateStocktakeItem 실패:', error);
    return { ok: false, error: toMessage(error) };
  }

  revalidatePath(`/stocktake/${sessionId}`);
  return { ok: true };
}

/** 체크박스로 여러 건 골라 한 번에 확인 처리 — 한 번만 읽고 한 번만 써서 N번 왕복하지 않습니다. */
export async function bulkUpdateStocktakeItems(
  sessionId: string,
  assetIds: string[],
  status: StocktakeItemStatus,
): Promise<ActionResult> {
  const session = await loadSession(sessionId);
  if (!session) return { ok: false, error: '조사 세션을 찾지 못했어요.' };

  const idSet = new Set(assetIds);
  const now = new Date().toISOString();
  const results: StocktakeItem[] = session.results.map((r) =>
    idSet.has(r.assetId) ? { ...r, status, scannedAt: now } : r,
  );

  const supabase = createAdminClient();
  const { error } = await supabase.from(STOCKTAKE_TABLE).update({ results }).eq('id', sessionId);
  if (error) {
    console.error('[stocktake] bulkUpdateStocktakeItems 실패:', error);
    return { ok: false, error: toMessage(error) };
  }

  revalidatePath(`/stocktake/${sessionId}`);
  return { ok: true };
}

export type UnexpectedAssetInfo = {
  assetId: string;
  category: string;
  model: string;
  brand: string;
  location: string;
};

/**
 * 사진 스캔으로 읽은 자산번호가 이 세션 목록에 없을 때, 실제로 전산상 어디 있는 자산인지
 * 미리 보여주기 위한 조회입니다(확정은 addUnexpectedAssetToSession에서). "이 장비는 A3
 * 위치에 있는 장비입니다 — 강제변경하시겠습니까?" 안내에 씁니다.
 */
export async function lookupUnexpectedAsset(
  assetId: string,
): Promise<
  | { ok: true; info: UnexpectedAssetInfo }
  /** readFailed = 시트를 못 읽음(있는지 없는지 모름) — "신규등록"으로 분류하면 안 됨 */
  | { ok: false; error: string; readFailed?: true }
> {
  const trimmed = assetId.trim();
  if (!trimmed) return { ok: false, error: '자산번호가 비어있어요.' };
  const look = await lookupInventory(trimmed);
  if (look.kind === 'error') return { ok: false, error: look.message, readFailed: true };
  if (look.kind === 'missing') return { ok: false, error: `자산번호 ${trimmed}를 전산 재고에서 찾지 못했어요.` };
  const found = look.asset;
  return {
    ok: true,
    info: { assetId: found.assetId, category: found.category, model: found.model, brand: found.brand, location: found.location },
  };
}

export type ScannedAssetLookup =
  | { assetId: string; kind: 'found'; info: UnexpectedAssetInfo }
  /** 5탭을 다 읽었는데 없음 → "신규등록 필요" */
  | { assetId: string; kind: 'missing' }
  /** 시트를 못 읽어 있는지 없는지 모름 → "신규등록"으로 분류하면 안 됨 */
  | { assetId: string; kind: 'error'; error: string };

/** 사진 한 번에 올리는 장수보다 넉넉히 — 이보다 많으면 나눠 올리게 */
const SCAN_LOOKUP_MAX = 300;

/**
 * 사진 여러 장 스캔에서 이 조사 목록에 없던 자산번호들을 **한 번에** 찾음(IT재고 읽기 1회, 한도면 8초 뒤 한 번 더).
 * 예전엔 사진마다 lookupUnexpectedAsset(번호마다 최대 11회 읽기)이라 사진 몇 장에 읽기 한도를 다 써서,
 * 바로 뒤 [조사 종료] → [＋ 새 조사 시작]의 위치 목록 읽기가 막혔음(2026-12-01 신고).
 * 돌려주는 assetId 는 앞뒤 공백을 뗀 값(같은 번호는 한 번만).
 */
export async function lookupScannedAssets(
  assetIds: string[],
): Promise<{ ok: true; results: ScannedAssetLookup[] } | { ok: false; error: string }> {
  if (!Array.isArray(assetIds) || assetIds.some((id) => typeof id !== 'string')) {
    return { ok: false, error: '자산번호 목록이 이상해요.' };
  }
  const ids = Array.from(new Set(assetIds.map((id) => id.trim()).filter(Boolean)));
  if (ids.length > SCAN_LOOKUP_MAX) {
    return { ok: false, error: `한 번에 자산번호 ${SCAN_LOOKUP_MAX}개까지만 찾을 수 있어요 — 사진을 나눠 올려 주세요.` };
  }
  const looks = await lookupInventoryMany(ids, { retryOnQuota: true });
  return {
    ok: true,
    results: ids.map((assetId): ScannedAssetLookup => {
      const look = looks.get(assetId) ?? { kind: 'missing' as const };
      if (look.kind === 'found') {
        const a = look.asset;
        return {
          assetId,
          kind: 'found',
          info: { assetId: a.assetId, category: a.category, model: a.model, brand: a.brand, location: a.location },
        };
      }
      if (look.kind === 'error') return { assetId, kind: 'error', error: look.message };
      return { assetId, kind: 'missing' };
    }),
  };
}

/**
 * relocateTo를 넘기면 "강제변경" — 이 세션에 목록외발견으로 기록할 뿐 아니라, 그 자산의 실제
 * 전산 위치도 이 세션의 위치로 고쳐씁니다(updateAsset 재사용 — 다른 값은 그대로 두고 위치만).
 * 기본(넘기지 않음)은 기존처럼 기록만 하고 실제 재고는 건드리지 않습니다.
 */
export async function addUnexpectedAssetToSession(
  sessionId: string,
  assetId: string,
  relocateTo?: string,
): Promise<ActionResult> {
  const trimmed = assetId.trim();
  if (!trimmed) return { ok: false, error: '자산번호가 비어있어요.' };

  const session = await loadSession(sessionId);
  if (!session) return { ok: false, error: '조사 세션을 찾지 못했어요.' };

  if (session.results.some((r) => r.assetId === trimmed)) {
    return updateStocktakeItem(sessionId, trimmed, '확인됨');
  }

  const look = await lookupInventory(trimmed);
  if (look.kind === 'error') return { ok: false, error: look.message };
  if (look.kind === 'missing') {
    return { ok: false, error: `자산번호 ${trimmed}를 전산 재고에서 찾지 못했어요.` };
  }
  const found = look.asset;

  // 같은 선반이면 위치 이름을 안 바꿈 — "B1수리중" 장비를 B1 조사에서 찾았다고 "B1"로 고쳐 쓰면 꼬리말(상태)이 사라짐.
  const relocating = Boolean(relocateTo && relocateTo.trim() && !isSameShelf(relocateTo, found.location));
  if (relocating && relocateTo) {
    const relocateResult = await updateAsset(found.assetId, { ...found, location: relocateTo.trim() }, found);
    if (!relocateResult.ok) {
      return { ok: false, error: `위치 강제변경에 실패했어요: ${relocateResult.error}` };
    }
  }

  const newItem: StocktakeItem = {
    assetId: found.assetId,
    category: found.category,
    model: found.model,
    brand: found.brand,
    status: '목록외발견',
    scannedAt: new Date().toISOString(),
    note: relocating
      ? `원래 위치: ${found.location || '-'} → ${relocateTo}로 강제변경함`
      : `원래 위치: ${found.location || '-'}`,
    location: found.location.trim(),
  };

  const supabase = createAdminClient();
  const { error } = await supabase
    .from(STOCKTAKE_TABLE)
    .update({ results: [...session.results, newItem] })
    .eq('id', sessionId);
  if (error) {
    console.error('[stocktake] addUnexpectedAssetToSession 실패:', error);
    return { ok: false, error: toMessage(error) };
  }

  revalidatePath(`/stocktake/${sessionId}`);
  return { ok: true };
}

/**
 * 사진 일괄 스캔(여러 장)에서 "ERP 미등록" 자산번호를 발견했을 때 — 스티커에 자산번호는
 * 있는데 전산(구글시트)엔 아예 없는 경우, 최소 정보로 신규 등록하고 이 세션에도 확인됨으로
 * 기록합니다. 브랜드/모델 등 자세한 정보는 스티커 사진만으론 알기 어려워서 이후 IT재고
 * 리스트에서 ✎ 수정으로 보완하면 됩니다.
 */
export async function createAssetFromScan(
  sessionId: string,
  assetId: string,
  category: string,
  model: string,
  location: string,
): Promise<ActionResult> {
  const trimmed = assetId.trim();
  if (!trimmed) return { ok: false, error: '자산번호가 비어있어요.' };

  // 새 줄을 만들기 직전에 5탭 전체에서 다시 확인 — 못 읽었거나 이미 있으면 만들지 않음(중복 줄 방지).
  const look = await lookupInventory(trimmed);
  if (look.kind === 'error') return { ok: false, error: `새 줄을 만들지 않았어요. ${look.message}` };
  if (look.kind === 'found') return { ok: false, error: alreadyInInventoryMessage(look.asset) };

  const asset: Asset = {
    assetId: trimmed,
    category,
    brand: '',
    model: model.trim() || '확인필요',
    cpu: '',
    spec: '확인필요',
    specLabel: '',
    cpuType: '',
    gubunCode: '',
    subItem: '',
    ram: '',
    storage: '',
    screen: '-',
    location,
    status: '상품화준비중',
    history: '실재고 조사 사진 스캔으로 신규 등록',
    isNew: true,
    malicious: false,
    serialNo: '',
  };

  const result = await createAsset(asset);
  if (!result.ok) return result;

  // 방금 만들었으니 getAssetFromSheets로 바로 찾아져서, 이 세션에 "확인됨"으로 기록됩니다.
  return addUnexpectedAssetToSession(sessionId, trimmed);
}

async function runWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export type ReviewApplyInput = {
  assetId: string;
  status: '정상' | '위치변경' | '신규등록';
  category?: string;
  model?: string;
};

export type ReviewApplyResult =
  | { ok: true; successCount: number; failures: string[] }
  | { ok: false; error: string };

/**
 * 사진 일괄 스캔 검토 화면("재고 반영하기")의 배치 처리. 기존엔 항목마다 별도 서버 액션을
 * 순서대로 호출해서(위치변경/신규등록은 세션 results를 매번 읽고 다시 썼음) 느렸고, 여러
 * 건을 동시에 돌리면 세션 results 경쟁 조건(서로 덮어쓰기)이 생길 위험도 있었습니다.
 *
 * 느린 부분(구글시트 조회/쓰기 — 위치변경·신규등록)만 병렬로 처리하고, 세션 results는 맨
 * 마지막에 딱 한 번만 읽고 한 번만 씁니다(bulkUpdateStocktakeItems와 동일한 원칙).
 */
export async function applyStocktakeReviewBatch(
  sessionId: string,
  items: ReviewApplyInput[],
  location: string,
): Promise<ReviewApplyResult> {
  const session = await loadSession(sessionId);
  if (!session) return { ok: false, error: '조사 세션을 찾지 못했어요.' };

  const failures: string[] = [];
  const newItems: StocktakeItem[] = [];

  // 같은 자산번호가 두 번 오면(사진을 두 번 올림) 앞의 것 하나만 — 신규등록이 동시에 두 번 돌면 시트에 같은 번호 줄이 둘 생길 수 있음
  const seenIds = new Set<string>();
  const slowItems = items.filter((i) => {
    if (i.status === '정상') return false;
    const id = i.assetId.trim();
    if (seenIds.has(id)) return false;
    seenIds.add(id);
    return true;
  });

  // IT재고는 여기서 **한 번만** 읽음(findAssetsInSheets — batchGet 1회, 한도면 8초 뒤 한 번 더). 예전엔 항목마다
  // getAssetFromSheets(서버가 새로 뜨면 번호 하나에 최대 11회)라 선반 하나 반영에 읽기 한도를 거의 다 썼음.
  // 새 줄 만들기 직전 "5탭에 이미 있나" 확인도 이 읽기로 대신함 — 같은 요청 안에서 몇 초 전에 5탭 전체를 새로 읽은 값이라
  // 예전 확인(getAssetFromSheets 의 10분 색인·createAssetInSheet 의 1분 색인)보다 새것이고, 이 읽기가 쓰기용 색인도 갈아 두므로
  // createAssetInSheet 의 중복 검사도 같은 최신 색인으로 한 번 더 걸러짐. 못 읽은 탭이 있으면 "모름"(error) → 만들지 않음.
  // 위치 쓰기(updateAsset)는 예전처럼 쓰기 직전 그 줄을 다시 읽어 자산번호·동시 수정을 확인함(연동 규칙 — 안 바뀜).
  const looks = await lookupInventoryMany(
    slowItems.map((i) => i.assetId),
    { retryOnQuota: true },
  );
  const lookupOf = (assetId: string): InventoryLookup => looks.get(assetId.trim()) ?? { kind: 'missing' };

  await runWithConcurrency(slowItems, 3, async (item) => {
    if (item.status === '위치변경') {
      const look = lookupOf(item.assetId);
      if (look.kind === 'error') {
        failures.push(`${item.assetId}: ${look.message}`);
        return;
      }
      if (look.kind === 'missing') {
        failures.push(`${item.assetId}: 전산 재고에서 못 찾았어요.`);
        return;
      }
      const found = look.asset;
      const trimmedLocation = location.trim();
      // 같은 선반("B1" 조사에서 찾은 "B1수리중" 장비 등)이면 위치 이름을 안 바꿈 — 확인만 기록(꼬리말 = 상태가 사라지지 않게).
      const relocating = Boolean(trimmedLocation) && !isSameShelf(trimmedLocation, found.location);
      if (relocating) {
        const relocateResult = await updateAsset(found.assetId, { ...found, location: trimmedLocation }, found);
        if (!relocateResult.ok) {
          failures.push(`${item.assetId}: 위치 변경 실패 - ${relocateResult.error}`);
          return;
        }
      }
      newItems.push({
        assetId: found.assetId,
        category: found.category,
        model: found.model,
        brand: found.brand,
        status: '목록외발견',
        scannedAt: new Date().toISOString(),
        note: relocating
          ? `원래 위치: ${found.location || '-'} → ${trimmedLocation}로 강제변경함`
          : trimmedLocation
            ? `원래 위치: ${found.location || '-'} (같은 선반 — 위치 그대로)`
            : `원래 위치: ${found.location || '-'}`,
        location: found.location.trim(),
      });
    } else if (item.status === '신규등록') {
      const trimmed = item.assetId.trim();
      // 새 줄을 만들기 직전 5탭 전체 확인(위 한 번 읽기) — 못 읽었거나(한도 등) 이미 있으면 만들지 않음.
      // 화면 분류가 틀렸어도(예전 화면·조회 실패) 시트에 중복 줄이 생기지 않게 서버가 한 번 더 막음.
      const look = lookupOf(trimmed);
      if (look.kind === 'error') {
        failures.push(`${item.assetId}: 새 줄을 만들지 않았어요. ${look.message}`);
        return;
      }
      if (look.kind === 'found') {
        failures.push(`${item.assetId}: ${alreadyInInventoryMessage(look.asset)}`);
        return;
      }
      const asset: Asset = {
        assetId: trimmed,
        category: item.category ?? '',
        brand: '',
        model: (item.model ?? '').trim() || '확인필요',
        cpu: '',
        spec: '확인필요',
        specLabel: '',
        cpuType: '',
        gubunCode: '',
        subItem: '',
        ram: '',
        storage: '',
        screen: '-',
        location: location.trim(),
        status: '상품화준비중',
        history: '실재고 조사 사진 스캔으로 신규 등록',
        isNew: true,
        malicious: false,
        serialNo: '',
      };
      const result = await createAsset(asset);
      if (!result.ok) {
        failures.push(`${item.assetId}: ${result.error}`);
        return;
      }
      newItems.push({
        assetId: trimmed,
        category: asset.category,
        model: asset.model,
        brand: '',
        status: '목록외발견',
        scannedAt: new Date().toISOString(),
        note: '신규 등록(실재고 조사 사진 스캔)',
        location: asset.location,
      });
    }
  });

  // "정상" 항목(이미 이 세션 목록에 있는 자산)은 확인됨으로 상태만 바꿉니다.
  const confirmIds = new Set(
    items.filter((i) => i.status === '정상' && session.results.some((r) => r.assetId === i.assetId)).map((i) => i.assetId),
  );
  const now = new Date().toISOString();
  const updatedResults = session.results.map((r) =>
    confirmIds.has(r.assetId) ? { ...r, status: '확인됨' as const, scannedAt: now } : r,
  );
  const finalResults = [...updatedResults, ...newItems];

  const supabase = createAdminClient();
  const { error } = await supabase.from(STOCKTAKE_TABLE).update({ results: finalResults }).eq('id', sessionId);
  if (error) {
    console.error('[stocktake] applyStocktakeReviewBatch 세션 반영 실패:', error);
    return { ok: false, error: toMessage(error) };
  }

  revalidatePath(`/stocktake/${sessionId}`);
  return { ok: true, successCount: confirmIds.size + newItems.length, failures };
}

/**
 * 목록 페이지의 "미확인 자산" 패널에서, 그 자산을 실제로 찾았을 때(또는 원래 위치가
 * 잘못 기재돼 있었을 때) 바로 위치를 고쳐 반영합니다 — 전산 재고(구글시트) 위치를 실제로
 * 바꾸고, 그 자산이 미확인으로 남아있던 세션의 기록도 "확인됨"으로 정리합니다.
 */
/**
 * 「미확인 자산」 줄에서 `✎ 고치기` 를 **누를 때만** 그 기기의 지금 위치·비고를 한 번 읽습니다(2026-12-21).
 * 비고를 "고치려면" 지금 값을 보여 줘야 해서요 — 목록에는 비고가 없습니다. **읽기만 하고 아무것도 안 씁니다.**
 * 목록을 그릴 때 부르지 말 것(줄마다 한 번씩 읽게 됩니다).
 */
export async function readMissingAssetForEdit(
  assetId: string,
): Promise<{ ok: true; location: string; history: string } | { ok: false; error: string }> {
  const trimmed = assetId.trim();
  if (!trimmed) return { ok: false, error: '자산번호가 비어있어요.' };
  const look = await lookupInventory(trimmed);
  if (look.kind === 'error') return { ok: false, error: look.message };
  if (look.kind === 'missing') return { ok: false, error: `자산번호 ${trimmed}를 전산 재고에서 찾지 못했어요.` };
  return { ok: true, location: look.asset.location ?? '', history: look.asset.history ?? '' };
}

/**
 * 미확인 자산 한 대의 위치(와 비고)를 고칩니다 — 실재고 조사 목록 아래 「미확인 자산」 줄의 `✎ 고치기`.
 *
 * 2026-12-21 사용자 요청으로 둘이 늘었습니다: **목록에 없는 자리도 직접 쳐서** 넣을 수 있고(K·I 로 시작하는
 * 자리는 위치 목록에 아예 안 나옵니다), **기기 비고도 같이** 고칩니다. 검사는 순수 `lib/stocktake` 한 곳.
 * `history` 를 안 넘기면(undefined·null) 비고는 **한 글자도 안 건드립니다**.
 */
export async function relocateMissingAsset(
  sessionId: string,
  assetId: string,
  newLocation: string,
  history?: string | null,
): Promise<ActionResult & { moved?: boolean; historyChanged?: boolean }> {
  const trimmed = assetId.trim();
  if (!trimmed) return { ok: false, error: '자산번호가 비어있어요.' };
  const checkedLoc = checkStocktakeLocation(newLocation);
  if (!checkedLoc.ok) return { ok: false, error: checkedLoc.error };
  const trimmedLocation = checkedLoc.location;
  // 비고는 넘겼을 때만 봅니다 — 안 넘기면 null 이라 아래에서 건너뜁니다.
  let wantHistory: string | null = null;
  if (history !== undefined && history !== null) {
    const checkedHistory = checkStocktakeHistory(history);
    if (!checkedHistory.ok) return { ok: false, error: checkedHistory.error };
    wantHistory = checkedHistory.history;
  }

  const look = await lookupInventory(trimmed);
  if (look.kind === 'error') return { ok: false, error: look.message };
  if (look.kind === 'missing') return { ok: false, error: `자산번호 ${trimmed}를 전산 재고에서 찾지 못했어요.` };
  const found = look.asset;

  // 사람이 목록(시트에 있는 위치 이름 그대로)에서 고른 이름이라, 글자가 다를 때만 그 이름으로 씀(예전 그대로).
  // 같은 선반이어도 사람이 다른 이름을 골랐으면 씀(꼬리말을 붙이거나 떼는 것도 사람이 정함). 지금 위치 이름을 그대로
  // 고르면 "제자리에서 찾음" = 시트 안 씀(화면이 조사 때 위치 이름에 "(조사 때 위치)"를 붙여 보여 줌).
  const originalLocation = found.location || '-';
  const moved = trimmedLocation !== found.location.trim();
  // 비고도 같이(2026-12-21) — `.trim()` 끼리 견주고, 바뀐 것만 씁니다. 기기 수정 창과 같은 길(updateAsset)입니다.
  const historyChanged = wantHistory !== null && wantHistory !== (found.history ?? '').trim();
  if (moved || historyChanged) {
    const next: Asset = {
      ...found,
      ...(moved ? { location: trimmedLocation } : {}),
      ...(historyChanged ? { history: wantHistory as string } : {}),
    };
    const relocateResult = await updateAsset(found.assetId, next, found);
    if (!relocateResult.ok) {
      const what = moved ? (historyChanged ? '위치·비고' : '위치') : '비고';
      return { ok: false, error: `${what} 수정에 실패했어요: ${relocateResult.error}` };
    }
  }

  const session = await loadSession(sessionId);
  if (!session) return { ok: false, error: '조사 세션을 찾지 못했어요.' };

  const now = new Date().toISOString();
  const results = session.results.map((r) =>
    r.assetId === trimmed
      ? {
          ...r,
          status: '확인됨' as const,
          scannedAt: now,
          note:
            (moved ? `위치 수정: ${originalLocation} → ${trimmedLocation}` : `제자리에서 찾음(위치 그대로: ${originalLocation})`) +
            (historyChanged ? ' · 비고 수정' : ''),
        }
      : r,
  );
  const supabase = createAdminClient();
  const { error } = await supabase.from(STOCKTAKE_TABLE).update({ results }).eq('id', sessionId);
  if (error) {
    console.error('[stocktake] relocateMissingAsset 세션 반영 실패:', error);
    return { ok: false, error: toMessage(error) };
  }

  revalidatePath(`/stocktake/${sessionId}`);
  revalidatePath('/stocktake');
  return { ok: true, moved, historyChanged };
}

export async function deleteStocktakeSession(id: string): Promise<ActionResult> {
  const supabase = createAdminClient();
  const { error } = await supabase.from(STOCKTAKE_TABLE).delete().eq('id', id);
  if (error) {
    console.error('[stocktake] deleteStocktakeSession 실패:', error);
    return { ok: false, error: `삭제에 실패했어요: ${error.message}` };
  }

  revalidatePath('/stocktake');
  return { ok: true };
}

export async function completeStocktake(sessionId: string): Promise<ActionResult> {
  const supabase = createAdminClient();
  const { error } = await supabase
    .from(STOCKTAKE_TABLE)
    .update({ status: '완료', completed_at: new Date().toISOString() })
    .eq('id', sessionId);
  if (error) {
    console.error('[stocktake] completeStocktake 실패:', error);
    return { ok: false, error: toMessage(error) };
  }

  revalidatePath('/stocktake');
  revalidatePath(`/stocktake/${sessionId}`);
  return { ok: true };
}
