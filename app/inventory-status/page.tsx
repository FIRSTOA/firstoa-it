import { Suspense } from 'react';
import { listSafetyStock } from '@/app/inventoryStatus/actions';
import { listAllAssetsUnified } from '@/app/stocktake/actions';
import InventoryStatusPage from '@/components/inventoryStatus/InventoryStatusPage';
import InventoryReadWarning from '@/components/InventoryReadWarning';
import PageLoading from '@/components/PageLoading';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import { withRepairPending } from '@/lib/inventory/repairPendingSource';
import { loadStocktakeConfirmations } from '@/lib/inventory/stocktakeConfirmations';
import { failAllTabs } from '@/lib/inventory/tabRead';
import { isSupabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function Page() {
  if (!isSupabaseConfigured()) {
    return (
      <Shell activeMenu="재고 현황판" title="📊 재고 현황판">
        <SetupGuide schemaFile="supabase/schema.sql, supabase/zone_status_schema.sql" />
      </Shell>
    );
  }

  // 메뉴·제목은 바로 보내고, IT재고 시트를 읽는 동안 본문 자리에 "불러오는 중"을 보여 줍니다.
  return (
    <Shell
      activeMenu="재고 현황판"
      title="📊 재고 현황판"
      note="위치별/품목별 가용 재고 합산 — 렌탈 중 자산은 제외돼요."
    >
      <Suspense fallback={<PageLoading label="IT 재고 시트를 읽는 중이에요" />}>
        <InventoryStatusContent />
      </Suspense>
    </Shell>
  );
}

async function InventoryStatusContent() {
  const [read, stocktakeConfirmations, safetyStock] = await Promise.all([
    // 못 읽은 탭은 read.failed 로 옴 — 예전 .catch(() => []) 처럼 빈 현황판을 말없이 보여 주지 않고 위 띠로 알림
    listAllAssetsUnified().catch((err: unknown) => ({
      assets: [],
      failed: failAllTabs(null, err instanceof Error ? err.message : String(err)),
    })),
    loadStocktakeConfirmations(),
    listSafetyStock(),
  ]);
  // 수리 보냄(입고 대장 수리입고예정·입고대기) 표시를 붙여 '가용재고'가 IT 재고 리스트 '수리중' 카드와 같은 합집합이 되게 —
  // 읽기 1번(Supabase), 구글시트 읽기는 늘지 않음.
  const assets = await withRepairPending(read.assets);
  return (
    <>
      <InventoryReadWarning failed={read.failed} consequence="현황판의 대수가 모자랄 수 있어요." />
      <InventoryStatusPage assets={assets} stocktakeConfirmations={stocktakeConfirmations} safetyStock={safetyStock} />
    </>
  );
}
