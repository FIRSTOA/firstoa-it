import 'server-only';

/**
 * 영업웹 창구 둘(it-stock/1 · it-device/1)의 **재고 읽기 입구** — 구글시트 또는 앱 DB (③단계 W-B, 설계 2026-12-19-inventory-write-to-db).
 *
 * **이 파일은 `serve.ts`·`deviceServe.ts` 만 import 한다.** 쓰기는 한 줄도 없음(읽기만).
 *  - scope 가 `INVENTORY_DB_SCOPES` 에 없으면(지금) `listAllAssets()` 를 **그대로** 부름 — 예전과 글자까지 같음(담기 깨우기·나이 검사 없음).
 *  - 앱 DB 로 읽을 때: ① 읽기 앞에 `wakeInventoryImport()` 를 WAKE_WAIT_MS 까지만 기다려 부름(밤·주말엔 아무도 화면을 안 열어
 *    담기가 멈춰 있으므로 — 시간이 지나거나 실패해도 DB 값으로 계속) ② 담기 마지막 성공이 STALE_LIMIT_MS(3시간)보다 오래됐으면
 *    낡은 값을 정상으로 내보내지 않고 **다섯 탭 전부 못 읽음**으로 돌려줌 → 창구가 503 sheet_unavailable. readAt 이 비면(상태 줄 못 읽음) 서비스하고 로그만.
 *  - 로그엔 scope·dataAgeMin·줄 수만(자산번호·값 금지).
 */
import { wakeInventoryImport } from '@/lib/inventory/importFromSheets';
import { readInventoryAssets, readsFromDb, type InventoryFieldSet, type InventoryReadScope } from '@/lib/inventory/readSource';
import { listAllAssets } from '@/lib/inventory/sheets';
import { failAllTabs, type InventoryRead } from '@/lib/inventory/tabRead';

/** 읽기 앞 담기 깨우기를 기다리는 한도 */
const WAKE_WAIT_MS = 8_000;
/** 담기 마지막 성공이 이보다 오래되면 503 */
export const EXPORT_DATA_STALE_MS = 3 * 60 * 60 * 1000;

export type ExportInventoryRead = InventoryRead & {
  /** 앱 DB 로 읽었을 때 담은 지 몇 분(모르면 null) — 로그용 */
  dataAgeMin: number | null;
  fromDb: boolean;
};

async function wakeBounded(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      wakeInventoryImport(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, WAKE_WAIT_MS);
      }),
    ]);
  } catch {
    // 깨우기 실패는 DB 값으로 계속(wakeInventoryImport 는 원래 던지지 않음)
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function exportReadsFromDb(scope: InventoryReadScope): boolean {
  return readsFromDb(scope);
}

export async function readExportInventory(
  scope: 'export-stock' | 'export-device',
  opts: { categories?: readonly string[]; fields?: InventoryFieldSet } = {},
): Promise<ExportInventoryRead> {
  if (!readsFromDb(scope)) {
    const read = await listAllAssets();
    return { assets: read.assets, failed: read.failed, dataAgeMin: null, fromDb: false };
  }
  await wakeBounded();
  const r = await readInventoryAssets(scope, { categories: opts.categories, fields: opts.fields ?? 'list' });
  const at = r.readAt ? Date.parse(r.readAt) : NaN;
  const ageMs = Number.isNaN(at) ? null : Math.max(0, Date.now() - at);
  const dataAgeMin = ageMs === null ? null : Math.round(ageMs / 60_000);
  if (ageMs !== null && ageMs > EXPORT_DATA_STALE_MS && r.failed.length === 0) {
    console.warn(`[it-stock-export] scope=${scope} dataAgeMin=${dataAgeMin} 너무 낡아 503`);
    return { assets: [], failed: failAllTabs(null, 'stale'), dataAgeMin, fromDb: true };
  }
  return { assets: r.assets, failed: r.failed, dataAgeMin, fromDb: true };
}
