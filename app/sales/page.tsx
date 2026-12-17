import { after } from 'next/server';
import InventoryReadWarning from '@/components/InventoryReadWarning';
import StockFreshnessBand from '@/components/inventory/StockFreshnessBand';
import SalesPage from '@/components/sales/SalesPage';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import { listAllAssetsUnified } from '@/app/stocktake/actions';
import { DATA_SOURCE } from '@/lib/dataSource';
import { stockFreshnessView } from '@/lib/inventory/freshness';
import { wakeInventoryImport } from '@/lib/inventory/importFromSheets';
import { readInventoryAssets, stockFreshnessOf, type InventoryReadResult } from '@/lib/inventory/readSource';
import { failAllTabs } from '@/lib/inventory/tabRead';
import { rowToSale, type SaleRow } from '@/lib/sales';
import type { Asset } from '@/lib/types';
import { createAdminClient, isSupabaseConfigured, SALES_TABLE } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * "재고에서 판매로 표시된 자산" 한 번 읽기 — 읽기 입구(readInventoryAssets) 하나로 갑니다(②단계 M1).
 * 쓰는 칸은 'list' 묶음(품목·자산번호·브랜드·모델·시리얼·위치·비고) — 위치+비고로 상태('판매')를 계산합니다.
 *
 * **구글시트 모드가 아닐 때(INVENTORY_DATA_SOURCE=supabase — 옛 it_assets 표)는 예전 길 그대로**:
 * 담아 둔 사본(it_stock_assets)은 시트에서 담은 거울이라 그 모드에서는 쓰지 않습니다.
 */
async function readSalesInventory(): Promise<InventoryReadResult> {
  if (DATA_SOURCE === 'sheets') return readInventoryAssets('sales', { fields: 'list' });
  const read = await listAllAssetsUnified();
  return { ...read, from: 'sheets', readAt: new Date().toISOString() };
}

export default async function Page() {
  if (!isSupabaseConfigured()) {
    return (
      <Shell activeMenu="판매리스트" title="💰 판매 리스트">
        <SetupGuide schemaFile="supabase/schema.sql, supabase/sales_schema.sql" />
      </Shell>
    );
  }

  // 화면을 보낸 뒤 "시트 → 앱 DB 담기"를 한 번 깨웁니다(마지막 성공이 10분 안이면 아무것도 안 함).
  // 홈을 안 거치고 바로 들어와도 값이 오래되지 않게 — 실패해도 화면은 그대로 뜹니다.
  after(wakeInventoryImport);

  // "재고에서 판매로 표시된 자산"은 IT재고(구글시트 5탭 또는 앱 DB)를 읽어야 합니다. 기다리지 않고
  // 판매 기록부터 보낸 뒤, 도착하면 그 칸만 채웁니다(useStreamedValue).
  // 읽기는 한 번 — 못 읽은 탭은 위 띠로 알림(예전엔 말없이 빈 목록).
  const now = Date.now();
  const inventoryRead: Promise<InventoryReadResult> = readSalesInventory().catch((err: unknown) => ({
    assets: [] as Asset[],
    failed: failAllTabs(null, err instanceof Error ? err.message : String(err)),
    from: 'sheets' as const,
    readAt: '',
  }));
  const soldFromInventory = inventoryRead.then(({ assets }) => assets.filter((a) => a.status === '판매'));
  // 앱 DB 에서 읽었으면 '탭'이라는 게 없습니다 — 시트 글로 된 띠 대신 아래 "언제 것인가" 띠 하나만(실패도 그 띠가 알림)
  const inventoryFailed = inventoryRead.then((read) => (read.from === 'db' ? [] : read.failed));
  const freshness = inventoryRead.then((read) => stockFreshnessView(stockFreshnessOf(read), now));

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from(SALES_TABLE)
    .select('*')
    .order('created_at', { ascending: false })
    .order('seq', { ascending: false });

  if (error) {
    return (
      <Shell activeMenu="판매리스트" title="💰 판매 리스트">
        <SetupGuide error={error.message} schemaFile="supabase/sales_schema.sql" />
      </Shell>
    );
  }

  const entries = ((data ?? []) as SaleRow[]).map(rowToSale);

  return (
    <Shell activeMenu="판매리스트" title="💰 판매 리스트" note="IT재고와 별도로 관리하는 판매 기록">
      <StockFreshnessBand view={freshness} />
      <InventoryReadWarning failed={inventoryFailed} consequence="'재고에서 판매로 표시된 자산'이 모자랄 수 있어요(판매 기록은 그대로예요)." />
      <SalesPage entries={entries} soldFromInventory={soldFromInventory} />
    </Shell>
  );
}
