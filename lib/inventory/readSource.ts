import 'server-only';
/**
 * IT 재고 **읽기 입구 한 곳** — 화면이 구글시트를 읽을지 앱 DB 를 읽을지 여기서만 갈립니다(②단계).
 * 설계 docs/tasks/2026-12-17-inventory-read-from-db.md §4-2(M0-C) · R1·R2·R4·R12·R14.
 *
 * ── 쓰는 법 ──
 *   const { assets, failed, from, readAt } = await readInventoryAssets('pc-lifecycle', { fields: 'list' });
 *   // assets·failed 는 지금 listAllAssets 가 주던 것과 **같은 모양**이라 부르는 쪽이 거의 안 바뀝니다.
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
 *
 * ── 아직 안 된 것(알고 쓰세요) ──
 *  **칸 묶음(`opts.fields`)이 아직 질의를 좁히지 않습니다.** 앱 DB 갈래는 `assetStore.readStockAssets`(모든 값 칸)로 읽습니다 —
 *  칸 목록을 받는 읽기 함수가 `assetStore` 에 아직 없고, 이번 묶음(M0-C)에서는 그 파일을 안 건드리기로 했기 때문입니다(M0-D 와 겹침).
 *  **처음으로 앱 DB 를 켜는 묶음(M1)에서** `assetStore` 에 "칸 목록을 받는 읽기" 하나를 더하고 아래 `readFromDb` 의 한 줄만 바꾸세요.
 *  그 전까지 `fields` 는 **"이 화면이 어떤 칸을 쓰는가"를 적어 두는 자리**입니다(§4-6 전송량 — M3 전에 실측).
 */
import { CATEGORIES, type Asset } from '@/lib/types';
import { isStockStoreError, readStockAssets, readSyncState } from './assetStore';
import {
  INVENTORY_DB_SCOPES,
  INVENTORY_READ_LOG_TAG,
  INVENTORY_READ_SOURCE,
  type InventoryFieldSet,
  type InventoryReadScope,
} from './config';
import { dbAssetToAsset } from './dbAsset';
import { listAllAssets } from './sheets';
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
  /**
   * 읽을 칸 묶음(lib/inventory/config.ts `STOCK_READ_SETS`). 기본 'list'.
   * ★ 위 "아직 안 된 것" 참고 — 지금은 **질의를 좁히지 않습니다**(적어 두기만 함).
   */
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

async function readFromDb(scope: InventoryReadScope, opts: InventoryReadOpts, started: number): Promise<InventoryReadResult> {
  try {
    // ★ 칸 묶음(opts.fields)은 아직 여기서 못 좁힙니다(머리 주석 "아직 안 된 것") — 지금은 값 칸 전부를 읽습니다.
    const rows = await readStockAssets({ categories: opts.categories, includeRemoved: false });
    const assets: Asset[] = rows
      // 시트에서 사라진 줄은 뺍니다(읽기가 이미 빼 주지만, 기본값이 바뀌어도 새어 나오지 않게 한 번 더)
      .filter((row) => !row.removed_at)
      .sort(
        (a, b) =>
          (CATEGORY_ORDER.get(a.category) ?? CATEGORIES.length) - (CATEGORY_ORDER.get(b.category) ?? CATEGORIES.length) ||
          a.sheet_row - b.sheet_row,
      )
      .map(dbAssetToAsset);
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
