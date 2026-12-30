import { after } from 'next/server';
import { Suspense } from 'react';
import { listSafetyStock } from '@/app/inventoryStatus/actions';
import { listAllAssetsUnified } from '@/app/stocktake/actions';
import InventoryStatusPage from '@/components/inventoryStatus/InventoryStatusPage';
import InventoryReadWarning from '@/components/InventoryReadWarning';
import StockFreshnessBand from '@/components/inventory/StockFreshnessBand';
import PageLoading from '@/components/PageLoading';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import { DATA_SOURCE } from '@/lib/dataSource';
import { stockFreshnessView } from '@/lib/inventory/freshness';
import { wakeInventoryImport } from '@/lib/inventory/importFromSheets';
import { STOCK_CHECK_VALID_DAYS } from '@/lib/inventory/stockCheckBoard';
import { readInventoryAssets, stockFreshnessOf, type InventoryReadResult } from '@/lib/inventory/readSource';
import { withRepairPending } from '@/lib/inventory/repairPendingSource';
import { loadStocktakeVerdicts } from '@/lib/inventory/stocktakeConfirmations';
import { failAllTabs } from '@/lib/inventory/tabRead';
import { kstTodayOf } from '@/lib/overhaulSpec/judge';
import { isSupabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * 현황판이 쓰는 IT재고 한 번 읽기 — 읽기 입구(readInventoryAssets) 하나로 갑니다(②단계 M2).
 * 칸 묶음은 'list' — 위치·비고(상태) 말고도 **구분·사양·화면크기·모델·자산번호**를 세부구분 표와
 * 드릴다운 목록이 그대로 보여 주기 때문입니다('count' 묶음은 구분·사양이 비어 세부구분이 통째로 갈라집니다).
 *
 * **구글시트 모드가 아닐 때(INVENTORY_DATA_SOURCE=supabase — 옛 it_assets 표)는 예전 길 그대로**:
 * 담아 둔 사본(it_stock_assets)은 시트에서 담은 거울이라 그 모드에서는 쓰지 않습니다.
 */
async function readStatusInventory(): Promise<InventoryReadResult> {
  if (DATA_SOURCE === 'sheets') return readInventoryAssets('inventory-status', { fields: 'list' });
  const read = await listAllAssetsUnified();
  return { ...read, from: 'sheets', readAt: new Date().toISOString() };
}

export default async function Page() {
  if (!isSupabaseConfigured()) {
    return (
      <Shell activeMenu="재고 현황판" title="📊 재고 현황판">
        <SetupGuide schemaFile="supabase/schema.sql, supabase/zone_status_schema.sql" />
      </Shell>
    );
  }

  // 화면을 보낸 뒤 "시트 → 앱 DB 담기"를 한 번 깨웁니다(마지막 성공이 10분 안이면 아무것도 안 함).
  // 홈을 안 거치고 바로 들어와도 값이 오래되지 않게 — 실패해도 화면은 그대로 뜹니다.
  after(wakeInventoryImport);

  // 메뉴·제목은 바로 보내고, IT재고를 읽는 동안 본문 자리에 "불러오는 중"을 보여 줍니다.
  return (
    <Shell
      activeMenu="재고 현황판"
      title="📊 재고 현황판"
      note={`실재고 조사로 본 대수를 구분코드마다 보여 줘요(최근 ${STOCK_CHECK_VALID_DAYS}일 기준) — 임대중·폐기는 아래 상세 표에.`}
    >
      <Suspense fallback={<PageLoading label="IT 재고를 읽는 중이에요" />}>
        <InventoryStatusContent />
      </Suspense>
    </Shell>
  );
}

async function InventoryStatusContent() {
  const now = Date.now();
  // 오늘(한국 날짜)은 서버에서 한 번만 — 브라우저가 따로 세면 자정 무렵 어긋남(설계 §4-4)
  const todayKst = kstTodayOf(now);
  const [read, stocktake, safetyStock] = await Promise.all([
    // 못 읽은 탭은 read.failed 로 옴 — 예전 .catch(() => []) 처럼 빈 현황판을 말없이 보여 주지 않고 위 띠로 알림
    readStatusInventory().catch(
      (err: unknown): InventoryReadResult => ({
        assets: [],
        failed: failAllTabs(null, err instanceof Error ? err.message : String(err)),
        from: 'sheets',
        readAt: '',
      }),
    ),
    // 장비마다 가장 최근 조사 사건(봄·못 봄) — 실재고 타일 판·위치별 비교가 같이 씀
    loadStocktakeVerdicts(),
    listSafetyStock(),
  ]);
  // 수리 보냄(입고 대장 수리입고예정·입고대기) 표시를 붙여 '가용재고'가 IT 재고 리스트 '수리중' 카드와 같은 합집합이 되게 —
  // 읽기 1번(Supabase), 구글시트 읽기는 늘지 않음.
  const assets = await withRepairPending(read.assets);
  return (
    <>
      {/* 앱 DB(담아 둔 사본)를 읽었을 때만 — 구글시트에서 바로 읽으면 아무것도 안 그림 */}
      <StockFreshnessBand view={stockFreshnessView(stockFreshnessOf(read), now)} />
      {/* 앱 DB 갈래는 '탭'이 없으니 시트 글로 된 띠 대신 위 띠 하나만(못 읽었을 때도 그 띠가 빨갛게 알림) */}
      <InventoryReadWarning
        failed={read.from === 'db' ? [] : read.failed}
        consequence="현황판의 대수가 모자랄 수 있어요."
      />
      <InventoryStatusPage
        assets={assets}
        stocktakeVerdicts={stocktake.verdicts}
        stocktakeFailed={stocktake.failed}
        todayKst={todayKst}
        safetyStock={safetyStock}
      />
    </>
  );
}
