import 'server-only';
/**
 * IT 재고 **읽기 입구 한 곳** — 화면이 구글시트를 읽을지 앱 DB 를 읽을지 여기서만 갈립니다(②단계).
 * 설계 docs/tasks/2026-12-17-inventory-read-from-db.md §4-2(M0-C) · R1·R2·R4·R12·R14.
 *
 * ── 쓰는 법 ──
 *   const { assets, failed, from, readAt } = await readInventoryAssets('pc-lifecycle', { fields: 'list' });
 *   // assets·failed 는 지금 listAllAssets 가 주던 것과 **같은 모양**이라 부르는 쪽이 거의 안 바뀝니다.
 *
 *   const { found, failed } = await findInventoryAssets('external-as', ['A0001'], { fields: 'list' });
 *   // 자산번호 몇 개만 — 지금 findAssetsInSheets 가 주던 것과 **같은 모양**(못 읽었으면 failed 가 참).
 *
 * ── 이 파일의 약속 ──
 *  - **`lib/inventory/sheets.ts` 는 한 글자도 안 고칩니다**(R1) — `listAllAssets` 를 감싸지 않고 **그대로 부릅니다**.
 *    부르는 쪽(화면·액션)을 한 줄씩 옮기면 **화면 하나씩** 켜고 끌 수 있습니다.
 *  - **되돌리기 두 겹**(R2): `INVENTORY_READ_SOURCE = 'sheets'` 한 줄이면 전부 시트로,
 *    화면 하나만 되돌리려면 `INVENTORY_DB_SCOPES` 에서 그 이름만 뺍니다. **목록에 없는 scope 는 늘 시트**입니다.
 *  - **앱 DB 읽기가 실패해도 시트로 되돌아가지 않습니다**(R4 · ITAS feed 와 같은 생각 — 돌아가면 구글 분당 한도가
 *    한꺼번에 터져 **쓰기(출고 준비·반출 회수·오버홀)가 429 로 막힙니다**). 대신 `failed` 를 다섯 탭 전부 실패로 채우고
 *    `error` 를 실어 **화면이 빨간 띠**를 띄우게 합니다 — **빈 목록을 "기기 0대"로 보여 주지 마세요.**
 *    **예외 하나** = 표가 아예 없을 때(42P01/PGRST205)만 시트로 한 번 되돌아가고 로그 `fallback_no_table`.
 *  - **폴링 금지**(R14) — 이 입구를 `setInterval`·`useAttentivePolling` 에 붙이지 마세요. 열 때 1번 + 🔄 만.
 *  - 로그는 `[inventory-read] code=· scope=· rows=· ms=` **만**(자산번호·업체명·비고 값 금지).
 *  - **빈 화면크기(인치)는 보여 줄 때 모델 사전으로 채웁니다**(2026-12-24 — 아래 `fillScreens`, **저장은 안 함**).
 *    스위치 `INVENTORY_COMPUTE_SCREEN_ON_READ = false` 면 그 보정이 통째로 빠져 **예전과 글자까지 같아집니다**.
 *
 * ── 칸 묶음(`opts.fields`) ──
 *  앱 DB 갈래는 **그 화면이 쓰는 칸만** 읽습니다(2026-12-18 M1 — `assetStore.readStockAssetsFields` +
 *  `config.STOCK_READ_SETS`). Supabase 전송량은 영업웹·택배와 **한 통(월 250GB)**을 쓰므로, 2,900줄짜리 목록을
 *  **모든 칸**으로 읽는 길을 화면에 열어 두지 않습니다(R12 · §4-6). 안 읽은 칸은 시트가 빈칸일 때와 같은 값이 됩니다
 *  → **화면이 쓰는 칸이 묶음에 다 들어 있는지** 꼭 보고 고르세요(모자라면 `STOCK_READ_SETS` 에 칸을 더함).
 *  시트 갈래는 예전처럼 한 줄을 통째로 읽습니다(탭을 읽는 값은 어차피 한 번에 옵니다).
 */
import type { TabReadFailure } from '@/lib/stocktake';
import { CATEGORIES, type Asset } from '@/lib/types';
import { isStockStoreError, readModelScreenEntries, readStockAssetsFields, readSyncState } from './assetStore';
import {
  INVENTORY_COMPUTE_SCREEN_ON_READ,
  INVENTORY_DB_SCOPES,
  INVENTORY_READ_LOG_TAG,
  INVENTORY_READ_SOURCE,
  STOCK_READ_SETS,
  type InventoryFieldSet,
  type InventoryReadScope,
} from './config';
import { dbAssetToAsset } from './dbAsset';
import { fillBlankScreen, needsScreenFill } from './derive';
import type { StockFreshness } from './freshness';
import { findAssetsInSheets, listAllAssets } from './sheets';
import { failAllTabs, type InventoryRead } from './tabRead';

export type { InventoryFieldSet, InventoryReadScope };

/** 이 목록을 어디서 읽었나 */
export type InventoryReadFrom = 'sheets' | 'db';

export type InventoryReadResult = InventoryRead & {
  from: InventoryReadFrom;
  /**
   * 이 목록의 값이 **언제 것인가**(ISO). 시트에서 읽었으면 방금, 앱 DB 면 **마지막 담기 성공 때**
   * (화면 띠 "📦 n분 전 재고 기준"). `''` = 모름(담기 상태 줄을 못 읽음).
   */
  readAt: string;
  /**
   * 앱 DB 읽기가 **실패**했을 때만 들어옵니다(시트로 되돌아가지 않음 — R4).
   * 이때 `assets` 는 비어 있습니다 — **"0대"로 보여 주지 말고 빨간 띠**를 띄우세요.
   */
  error?: { code: string; message: string };
};

export type InventoryReadOpts = {
  /** 이 품목만(안 주면 다섯 품목 전부). 시트 갈래도 **같은 결과**가 되게 읽은 뒤 걸러 줍니다 */
  categories?: readonly string[];
  /** 읽을 칸 묶음(lib/inventory/config.ts `STOCK_READ_SETS`). 기본 'list' — 앱 DB 갈래는 **이 칸만** 읽습니다 */
  fields?: InventoryFieldSet;
};

/** 품목 차례 = 시트 탭 차례(CATEGORIES) — 앱 DB 는 품목을 가나다로 주므로 여기서 시트와 같은 차례로 맞춥니다 */
const CATEGORY_ORDER = new Map<string, number>(CATEGORIES.map((c, i) => [c, i]));

function log(code: string, scope: string, rows: number, started: number): void {
  console.log(`${INVENTORY_READ_LOG_TAG} code=${code} scope=${scope} rows=${rows} ms=${Date.now() - started}`);
}

/** 이 화면을 앱 DB 로 읽나 — 스위치가 'db' 이고 **목록에 이름이 있을 때만** */
export function readsFromDb(scope: InventoryReadScope): boolean {
  return INVENTORY_READ_SOURCE === 'db' && (INVENTORY_DB_SCOPES as readonly string[]).includes(scope);
}

/** 시트 갈래도 앱 DB 갈래와 **같은 목록**이 되게 품목으로 거릅니다(못 읽은 탭도 그 품목만 알림) */
function narrow(read: InventoryRead, categories?: readonly string[]): InventoryRead {
  if (!categories || categories.length === 0) return read;
  const want = new Set(categories);
  return {
    assets: read.assets.filter((a) => want.has(a.category)),
    failed: read.failed.filter((f) => want.has(f.tab)),
  };
}

async function readFromSheets(scope: InventoryReadScope, opts: InventoryReadOpts, started: number, code: string): Promise<InventoryReadResult> {
  // listAllAssets 를 **그대로** 부릅니다(감싸거나 고치지 않음 — R1)
  const read = narrow(await listAllAssets(), opts.categories);
  log(code, scope, read.assets.length, started);
  return { ...read, from: 'sheets', readAt: new Date().toISOString() };
}

/** 마지막 담기 성공 때(화면 띠 "n분 전") — 못 읽어도 목록은 그대로 돌려줍니다(값이 아니라 꼬리표라서) */
async function lastImportAt(scope: InventoryReadScope, started: number): Promise<string> {
  try {
    const state = await readSyncState();
    return state?.last_success_at ?? '';
  } catch {
    log('state_unread', scope, 0, started);
    return '';
  }
}

/**
 * **빈 화면크기(인치)만 모델 사전으로 채웁니다** — 보여 줄 값만, **저장은 안 합니다**(2026-12-24).
 *
 * 왜(원인규 신고 "인치 적기가 안 먹혀"): ③에서 앱 DB 가 원본이 된 뒤 화면의 인치는 **저장된 글자**라,
 * 모델 사전에 인치를 새로 넣어도 이미 저장된 줄은 영영 빈 칸이었습니다(담기가 앱이 만든 줄·`app_fields` 에
 * `screen` 이 잡힌 줄을 일부러 안 덮음 — 반출 회수 입고를 거친 모니터가 여기 걸림).
 *
 * 지키는 것(바꾸지 말 것):
 *  - 계산은 **쓰기 길과 같은 함수**(`derive.fillBlankScreen` → `deriveScreenInch`·`deriveMonitorSpec`).
 *    `modelScreen.screenOf` 를 쓰면 **화면엔 보이는데 모델명을 저장하는 순간 쓰기 길이 '' 로 덮습니다**.
 *  - **빈 칸만** 채우고, 계산이 '' 면 **저장값 그대로**(사전 미스·부분 읽기로 보이던 인치가 사라지지 않게).
 *  - 모니터 사양(B)은 **인치를 채운 줄에서만** 다시 계산합니다.
 *  - 사전을 **못 읽으면 통째로 건너뜁니다**(목록을 막지 않음 — 인치는 보조 정보). 로그는 code 만.
 *  - 채울 줄이 하나도 없으면 **사전을 아예 안 읽습니다**. 읽어도 요청 하나에 **한 번**뿐.
 *  - `fields === 'count'` 는 모델·화면크기 칸을 안 읽으므로 **적용하지 않습니다**.
 *
 * ★ 알고 가는 것(쓰기 직전 읽기 scope — 'asset-action'·'prep-stock'·'withdrawal-stock'·'overhaul'·'stocktake'·
 *   'receiving-complete'·'asset-index'·'inventory'): 여기서 채운 값이 그대로 쓰기 길로 흘러갈 수 있습니다.
 *   지금은 안전합니다 — 노트북·모니터의 화면크기는 `rowCells.colsOf` 가 **쓸 수 있는 칸에서 빼고**(앱이 계산하는 칸),
 *   모니터 사양(B)도 `isPcCategory` 가 아니라 `desired` 에 안 실립니다. 시트 길로 되돌린 품목에서도 그 칸은
 *   수식이라 `planCellWrites` 가 `formulaSkipped` 로 건너뜁니다. **이 세 전제 중 하나라도 바꾸려면 여기를 먼저 보세요.**
 *   (드문 곁가지: 인치를 채운 모니터를 품목 바꾸기로 데스크탑으로 옮기면 그 인치가 새 줄에 따라갑니다 —
 *    인치가 저장돼 있던 모니터를 옮길 때와 같은 동작입니다.)
 */
async function fillScreens(assets: Asset[], scope: InventoryReadScope, fields: InventoryFieldSet, started: number): Promise<Asset[]> {
  if (!INVENTORY_COMPUTE_SCREEN_ON_READ) return assets;
  if (fields === 'count') return assets;
  if (!assets.some((a) => needsScreenFill({ category: a.category, model: a.model, screen: a.screen }))) return assets;

  const dict = await readModelScreenEntries();
  if (dict.kind !== 'ok') {
    // 못 읽으면 저장된 값 그대로 — 빨간 띠로 목록을 막지 않습니다(인치는 보조 정보).
    // 왜 못 읽었는지(pg code)는 `readModelScreenEntries` 가 이미 `[inventory] code=db_error step=…` 으로 남깁니다.
    log('dict_failed', scope, 0, started);
    return assets;
  }

  let filled = 0;
  const out = assets.map((a) => {
    const next = fillBlankScreen(
      { category: a.category, model: a.model, brand: a.brand, screen: a.screen, specLabel: a.specLabel },
      dict.entries,
    );
    if (!next) return a;
    filled += 1;
    return { ...a, screen: next.screen, specLabel: next.specLabel };
  });
  if (filled > 0) log('screen_filled', scope, filled, started);
  return out;
}

async function readFromDb(scope: InventoryReadScope, opts: InventoryReadOpts, started: number): Promise<InventoryReadResult> {
  const fields = opts.fields ?? 'list';
  try {
    // 그 화면이 쓰는 칸만(§4-6 전송량) — 묶음에 없는 칸은 Asset 에서 빈 글자가 됩니다
    const rows = await readStockAssetsFields(STOCK_READ_SETS[fields], {
      categories: opts.categories,
      includeRemoved: false,
    });
    const mapped: Asset[] = rows
      // 시트에서 사라진 줄은 뺍니다(읽기가 이미 빼 주지만, 기본값이 바뀌어도 새어 나오지 않게 한 번 더)
      .filter((row) => !row.removed_at)
      // 품목은 시트 탭 차례로, 품목 안은 시트 줄 차례로(DB 가 이미 그 차례로 주고, JS sort 는 차례를 안 흔듦)
      .sort(
        (a, b) =>
          (CATEGORY_ORDER.get(a.category) ?? CATEGORIES.length) - (CATEGORY_ORDER.get(b.category) ?? CATEGORIES.length) ||
          (a.sheet_row ?? 0) - (b.sheet_row ?? 0),
      )
      .map(dbAssetToAsset);
    // 빈 화면크기(인치)만 모델 사전으로 채움 — 보여 줄 값만, 저장 안 함(위 fillScreens 머리 주석)
    const assets = await fillScreens(mapped, scope, fields, started);
    const readAt = await lastImportAt(scope, started);
    log('db', scope, assets.length, started);
    return { assets, failed: [], from: 'db', readAt };
  } catch (err) {
    const code = isStockStoreError(err) ? err.code : 'unknown';
    const message = err instanceof Error ? err.message : '재고를 못 읽었어요.';

    // 안전핀 하나 — 표가 아예 없는 환경(SQL 57번 전)에서만 시트로 한 번 되돌아갑니다(R4 예외)
    if (isStockStoreError(err) && err.missingTable) {
      return readFromSheets(scope, opts, started, 'fallback_no_table');
    }

    log('db_failed', scope, 0, started);
    return {
      assets: [],
      // 화면의 기존 띠(lib/inventory/tabRead.ts inventoryReadWarning)가 **빨강**이 되게 — "0대"로 보이지 않게
      failed: failAllTabs(null, message),
      from: 'db',
      readAt: '',
      error: { code, message },
    };
  }
}

/**
 * IT 재고 목록 읽기 — **화면·액션은 이 함수만 부릅니다**(listAllAssets 를 직접 부르지 마세요).
 *
 * @param scope 화면 이름(lib/inventory/config.ts `InventoryReadScope`) — 되돌리기 단위입니다.
 */
export async function readInventoryAssets(
  scope: InventoryReadScope,
  opts: InventoryReadOpts = {},
): Promise<InventoryReadResult> {
  const started = Date.now();
  if (!readsFromDb(scope)) return readFromSheets(scope, opts, started, 'sheets');
  return readFromDb(scope, opts, started);
}

// ───────── 자산번호로 몇 대만 찾기 ─────────

export type InventoryFindResult = {
  /** 자산번호(넘긴 글자 그대로) → 기기. 못 찾은 번호는 들어 있지 않습니다 */
  found: Map<string, Asset>;
  /** 못 읽은 탭 — 앱 DB 갈래는 다 읽었으면 빈 목록, 못 읽었으면 다섯 탭 전부 */
  failed: TabReadFailure[];
  from: InventoryReadFrom;
  readAt: string;
  /** 앱 DB 읽기가 실패했을 때만(시트로 안 되돌아감 — R4). 이때 `found` 는 비어 있습니다 */
  error?: { code: string; message: string };
};

/** 같은 번호가 여러 줄일 때 고르는 규칙 — 시트 `findAssetsInSheets` 와 **글자까지 같은 규칙**입니다 */
function pickByAssetId(assets: readonly Asset[], wanted: ReadonlySet<string>): Map<string, Asset> {
  const order = (category: string) => (CATEGORIES as readonly string[]).indexOf(category);
  const found = new Map<string, Asset>();
  for (const a of assets) {
    if (!wanted.has(a.assetId)) continue;
    const prev = found.get(a.assetId);
    // 앞 탭이 이김, 같은 탭이면 뒤 줄(시트 줄 차례로 옴)이 이김
    if (!prev || order(a.category) <= order(prev.category)) found.set(a.assetId, a);
  }
  return found;
}

/**
 * **자산번호 몇 개만** 찾기 — 목록 전체를 받지 않아도 되는 곳(자산 이력 한 대·외부AS 기기 찾기)이 씁니다.
 *
 * 시트 갈래는 지금 쓰던 `findAssetsInSheets`(5탭 batchGet **1회**) 그대로이고,
 * 앱 DB 갈래는 **그 번호 줄만** 읽습니다(2,900줄을 다 받지 않음 — 전송량 §4-6).
 * 고르는 규칙·글자 비교(앞뒤 공백만 뗌, 대소문자 안 맞춤)는 두 갈래가 **같습니다**.
 *
 * 못 읽었을 때 "없음"으로 보지 마세요 — `failed` 가 비어 있을 때만 "정말 없음"입니다(기존 규칙 그대로).
 */
export async function findInventoryAssets(
  scope: InventoryReadScope,
  assetIds: readonly string[],
  opts: { fields?: InventoryFieldSet } = {},
): Promise<InventoryFindResult> {
  const started = Date.now();
  const wanted = new Set(assetIds.map((id) => id.trim()).filter(Boolean));
  if (wanted.size === 0) return { found: new Map(), failed: [], from: readsFromDb(scope) ? 'db' : 'sheets', readAt: '' };

  if (!readsFromDb(scope)) {
    const { found, failed } = await findAssetsInSheets([...wanted]);
    log('sheets_find', scope, found.size, started);
    return { found, failed, from: 'sheets', readAt: new Date().toISOString() };
  }

  const fields = opts.fields ?? 'list';
  try {
    const rows = await readStockAssetsFields(STOCK_READ_SETS[fields], {
      assetIds: [...wanted],
      includeRemoved: false,
    });
    // 목록 입구와 **같은 보정**(안 하면 자산 이력·외부AS·확인서 출력이 목록과 인치가 갈립니다)
    const mapped = await fillScreens(rows.filter((row) => !row.removed_at).map(dbAssetToAsset), scope, fields, started);
    const found = pickByAssetId(mapped, wanted);
    const readAt = await lastImportAt(scope, started);
    log('db_find', scope, found.size, started);
    return { found, failed: [], from: 'db', readAt };
  } catch (err) {
    const code = isStockStoreError(err) ? err.code : 'unknown';
    const message = err instanceof Error ? err.message : '재고를 못 읽었어요.';
    if (isStockStoreError(err) && err.missingTable) {
      const { found, failed } = await findAssetsInSheets([...wanted]);
      log('fallback_no_table', scope, found.size, started);
      return { found, failed, from: 'sheets', readAt: new Date().toISOString() };
    }
    log('db_find_failed', scope, 0, started);
    // "없음"이 아니라 "못 읽음" — 다섯 탭 전부 실패로 채워 부르는 쪽이 지금처럼 '모름'으로 보게
    return { found: new Map(), failed: failAllTabs(null, message), from: 'db', readAt: '', error: { code, message } };
  }
}

/**
 * 화면 위 띠("📦 n분 전 재고 기준")에 넘길 꼬리표만 뽑아 담음 — **글자 만들기는 순수 파일**
 * `lib/inventory/freshness.ts stockFreshnessView(여기 값, 지금)` 가 합니다(서버에서 한 번).
 * 읽기 결과를 통째로 브라우저에 보내지 않으려고 칸 이름을 적어 옮겨 담습니다(오류 code 는 안 보냄).
 *
 * `read.from === 'db'` 이면 화면은 **"못 읽은 탭" 띠(시트 글)를 띄우지 말고** 이 띠 하나만 보여 주세요 —
 * 앱 DB 는 '탭'이라는 게 없고, 못 읽었을 때도 이 띠가 빨갛게 알립니다.
 */
export function stockFreshnessOf(read: InventoryReadResult): StockFreshness {
  return { from: read.from, readAt: read.readAt, error: read.error?.message ?? '' };
}
