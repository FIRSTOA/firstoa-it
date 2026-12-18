import { after } from 'next/server';
import { Suspense } from 'react';
import InventoryPage from '@/components/InventoryPage';
import InventoryReadWarning from '@/components/InventoryReadWarning';
import StockFreshnessBand from '@/components/inventory/StockFreshnessBand';
import PageLoading from '@/components/PageLoading';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import { listAssetPurchaseInfoMap } from '@/app/billing/actions';
import type { AssetPurchaseInfo } from '@/lib/billing';
import { DATA_SOURCE } from '@/lib/dataSource';
import { stockFreshnessView, type StockFreshness } from '@/lib/inventory/freshness';
import { wakeInventoryImport } from '@/lib/inventory/importFromSheets';
import { readInventoryAssets, stockFreshnessOf } from '@/lib/inventory/readSource';
import { isInventorySheetConfigured } from '@/lib/inventory/sheets';
import { attachRepairPending } from '@/lib/inventory/repairPendingRules';
import { loadRepairPendingMap } from '@/lib/inventory/repairPendingSource';
import { loadStocktakeConfirmations } from '@/lib/inventory/stocktakeConfirmations';
import { attachReserveDue } from '@/lib/stockReserve/dueAttach';
import { loadDueMarkMap } from '@/lib/stockReserve/dueSource';
import { kstTodayNow } from '@/lib/stockReserve/due';
import type { TabReadFailure } from '@/lib/stocktake';
import { getInventorySpreadsheetUrl } from '@/lib/spreadsheetLink';
import { ASSETS_TABLE, createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { rowToAsset, type Asset, type AssetRow } from '@/lib/types';

// 재고는 매 요청마다 최신 상태를 읽습니다.
export const dynamic = 'force-dynamic';
// 일괄 예약(서버 액션, 최대 10대 차례로)이 이 주소에서 돌아서 시간을 넉넉히(기본값이면 중간에 끊길 수 있음)
export const maxDuration = 60;

/**
 * 구매단가/구입처 오버레이(it_asset_purchase_info)를 덮어씁니다 — 저장된 값이 있으면 그걸
 * 우선하고, 없으면 시트에서 읽은 기존 값(데스크탑 등 일부 품목만 있음)을 그대로 둡니다.
 */
function applyPurchaseInfoOverlay(items: Asset[], overlay: Map<string, AssetPurchaseInfo>): Asset[] {
  if (overlay.size === 0) return items;
  return items.map((item) => {
    const info = overlay.get(item.assetId);
    if (!info) return item;
    return {
      ...item,
      vendor: info.purchaseVendor || item.vendor,
      purchasePrice: info.purchasePrice !== null ? String(info.purchasePrice) : item.purchasePrice,
    };
  });
}

/**
 * 재고 원본(구글시트 5개 탭 또는 앱 DB, 또는 옛 Supabase 표)을 읽습니다. 실패하면 화면에 보여 줄 안내를 돌려줍니다.
 *
 * **②단계 M3(2026-12-18)**: 시트 모드일 때는 읽기 입구(`readInventoryAssets`) 하나로 갑니다 —
 * `INVENTORY_DB_SCOPES` 에 'inventory' 가 있으면 앱에 담아 둔 재고, 없으면 예전처럼 구글시트 5탭 batchGet 1회.
 * 못 읽은 탭은 failed(목록 위 띠로 알림, 예전엔 그 탭이 말없이 빠졌음).
 *
 * 칸 묶음은 **'detail'** — 이 화면은 목록·거르기뿐 아니라 **기기 상세 창**(OS·메인보드·그래픽·파워·케이스·
 * 업체명·종료일·오버홀날짜·담당자·용도구분)과 **엑셀 내려받기**(RAM·저장용량)까지 그려서,
 * 'list' 로 읽으면 그 칸들이 조용히 빈칸이 됩니다(lib/inventory/config.ts `STOCK_READ_SETS` 머리 주석).
 *
 * **구글시트 모드가 아닐 때(INVENTORY_DATA_SOURCE=supabase — 옛 it_assets 표)는 예전 길 그대로**:
 * 담아 둔 사본(it_stock_assets)은 시트에서 담은 거울이라 그 모드에서는 쓰지 않습니다.
 */
async function loadItems(): Promise<
  { items: Asset[]; failed: TabReadFailure[]; freshness: StockFreshness } | { error: string }
> {
  if (DATA_SOURCE === 'sheets') {
    try {
      const read = await readInventoryAssets('inventory', { fields: 'detail' });
      return { items: read.assets, failed: read.failed, freshness: stockFreshnessOf(read) };
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  }
  const sheets: StockFreshness = { from: 'sheets', readAt: '', error: '' };
  const { data, error } = await createAdminClient()
    .from(ASSETS_TABLE)
    .select('*')
    // 새로 등록한 자산이 위로. 같은 시각에 들어온 시드는 입력 순서를 유지합니다.
    .order('created_at', { ascending: false })
    .order('seq', { ascending: true });
  if (error) return { error: error.message };
  return { items: ((data ?? []) as AssetRow[]).map(rowToAsset), failed: [], freshness: sheets };
}

export default async function Page({ searchParams }: { searchParams: Promise<{ asset?: string }> }) {
  const { asset: initialAssetId } = await searchParams;

  if (DATA_SOURCE === 'sheets' ? !isInventorySheetConfigured() : !isSupabaseConfigured()) {
    return (
      <Shell activeMenu="IT 재고 리스트" title="🖥️ IT 재고 리스트">
        <SetupGuide source={DATA_SOURCE} />
      </Shell>
    );
  }

  // 화면을 보낸 뒤 "시트 → 앱 DB 담기"를 한 번 깨웁니다(마지막 성공이 10분 안이면 아무것도 안 함).
  // 홈을 안 거치고 바로 들어와도 값이 오래되지 않게 — 실패해도 화면은 그대로 뜹니다.
  after(wakeInventoryImport);

  // 메뉴·제목은 바로 보내고, 재고를 읽는 동안(0.5~1초) 본문 자리에 "불러오는 중"을 보여 줍니다.
  return (
    <Shell activeMenu="IT 재고 리스트" title="🖥️ IT 재고 리스트" note="영업 → 재고관리로 전달된 건만. 본인 팀 큐.">
      <Suspense fallback={<PageLoading label="IT 재고를 읽는 중이에요" />}>
        <InventoryContent initialAssetId={initialAssetId ?? null} />
      </Suspense>
    </Shell>
  );
}

async function InventoryContent({ initialAssetId }: { initialAssetId: string | null }) {
  const now = Date.now();
  // 재고 읽기와 Supabase 세 가지(구매정보·실재고 확인·수리 보냄)를 동시에 — 예전엔 하나씩 차례로 기다렸음.
  // 수리 보냄 = 입고 대장 `수리입고예정 · 입고대기`(2026-12-17) — Supabase 읽기 1번만 늘고 **구글시트 읽기는 안 늘어남**.
  const [loaded, overlay, stocktakeConfirmations, repairPending, dueMarks] = await Promise.all([
    loadItems(),
    listAssetPurchaseInfoMap(),
    loadStocktakeConfirmations(),
    loadRepairPendingMap(),
    // 예약 업체명·출고예상일(2026-12-18) — Supabase 표식 표 1번 읽기, 구글시트 읽기는 안 늘어남
    loadDueMarkMap(),
  ]);

  if ('error' in loaded) {
    return <SetupGuide source={DATA_SOURCE} error={loaded.error} />;
  }

  return (
    <>
      {/* 앱 DB(담아 둔 사본)를 읽었을 때만 — 구글시트에서 바로 읽으면 아무것도 안 그림 */}
      <StockFreshnessBand view={stockFreshnessView(loaded.freshness, now)} />
      {/* 앱 DB 갈래는 '탭'이 없으니 시트 글로 된 띠 대신 위 띠 하나만(못 읽었을 때도 그 띠가 빨갛게 알림) */}
      <InventoryReadWarning
        failed={loaded.freshness.from === 'db' ? [] : loaded.failed}
        consequence="이 화면의 목록·대수가 모자랄 수 있어요."
      />
      <InventoryPage
        items={attachReserveDue(
          attachRepairPending(applyPurchaseInfoOverlay(loaded.items, overlay), repairPending, Date.now()),
          dueMarks,
          kstTodayNow(),
        )}
        dataSource={DATA_SOURCE}
        spreadsheetUrl={getInventorySpreadsheetUrl()}
        stocktakeConfirmations={stocktakeConfirmations}
        initialAssetId={initialAssetId}
        // 못 읽은 탭의 품목 — 출고 예정 상자가 그 품목은 예측 안 함(설계 Y8). 영업 확인서는 page 에서 안 읽음(상자가 따로)
        failedCategories={Array.from(new Set(loaded.failed.map((f) => f.tab)))}
      />
    </>
  );
}
