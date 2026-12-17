import AssetHistoryTable from '@/components/AssetHistoryTable';
import AssetLifecycleLookup from '@/components/AssetLifecycleLookup';
import OutboundSummary from '@/components/assetHistory/OutboundSummary';
import { AS_SHEET_URL } from '@/lib/as/sheet';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import { rowToAssetMovement, type AssetMovementRow, type HistoryRow } from '@/lib/assetMovements';
import { isEmptyWhat, whatOf, type LiveWhatResult } from '@/lib/inventory/assetWhat';
import { isMissingWhatColumns } from '@/lib/inventory/movements';
import { readInventoryAssets } from '@/lib/inventory/readSource';
import { isInventorySheetConfigured } from '@/lib/inventory/sheets';
import { ASSET_MOVEMENTS_TABLE, createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';

// 이력은 매 요청마다 최신 상태를 읽습니다.
export const dynamic = 'force-dynamic';

const PAIR_MS = 10 * 60_000;
const COLS_NEW = 'id,asset_number,category,moved_at,from_location,to_location,from_status,to_status,actor,memo,detail_code,spec_label,model';
const COLS_OLD = 'id,asset_number,category,moved_at,from_location,to_location,from_status,to_status,actor,memo';

/** H4 ①: 기록이 없는 줄은 같은 기기 10분 안 '위치 수정' 짝 줄의 값을(없으면 none → 화면이 지금 값으로) */
function withWhatFrom(movements: ReturnType<typeof rowToAssetMovement>[]): HistoryRow[] {
  const recorded = new Map<string, typeof movements>();
  for (const m of movements) {
    if (m.memo !== '위치 수정' || isEmptyWhat(m)) continue;
    const list = recorded.get(m.assetNumber) ?? [];
    list.push(m);
    recorded.set(m.assetNumber, list);
  }
  return movements.map((m) => {
    if (!isEmptyWhat(m)) return { ...m, whatFrom: 'record' as const };
    const t = Date.parse(m.movedAt);
    const pair = (recorded.get(m.assetNumber) ?? [])
      .filter((r) => Math.abs(Date.parse(r.movedAt) - t) <= PAIR_MS)
      .sort((a, b) => Math.abs(Date.parse(a.movedAt) - t) - Math.abs(Date.parse(b.movedAt) - t))[0];
    if (!pair) return { ...m, whatFrom: 'none' as const };
    return { ...m, detailCode: pair.detailCode, specLabel: pair.specLabel, model: pair.model, whatFrom: 'pair' as const };
  });
}

/**
 * 빈 '무엇' 칸을 IT재고 **지금 값**으로 채우기 — 읽기 입구(readInventoryAssets) 하나로 갑니다(②단계 M2).
 * 칸 묶음은 'list' — `whatOf` 가 품목·구분코드·사양·화면크기·모델을 봅니다(lib/inventory/assetWhat.ts).
 * 못 읽으면 failed 가 다섯 탭 전부로 와서 표가 지금처럼 "못 채웠어요"로 알립니다(빈 값을 조용히 넘기지 않음).
 */
async function readLiveWhat(rows: HistoryRow[]): Promise<LiveWhatResult> {
  try {
    const wanted = new Set(rows.filter((r) => r.whatFrom === 'none').map((r) => r.assetNumber));
    const { assets, failed } = await readInventoryAssets('asset-history', { fields: 'list' });
    const byAsset: Record<string, ReturnType<typeof whatOf> & { category: string }> = {};
    for (const a of assets) {
      if (!wanted.has(a.assetId)) continue;
      if (byAsset[a.assetId]) continue; // 같은 번호가 여러 탭이면 앞 탭
      byAsset[a.assetId] = { ...whatOf(a), category: a.category };
    }
    return { ok: true, byAsset, failed };
  } catch (err) {
    console.error('[asset-history] IT재고 읽기 실패:', err instanceof Error ? err.message.slice(0, 120) : 'unknown');
    return { ok: false, error: 'IT재고를 읽지 못해 구분·사양의 지금 값을 못 채웠어요.' };
  }
}

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  if (!isSupabaseConfigured()) {
    return (
      <Shell activeMenu="자산 이력" title="🕘 자산 이력">
        <SetupGuide schemaFile="supabase/schema.sql, supabase/asset_lifecycle_schema.sql" />
      </Shell>
    );
  }

  const supabase = createAdminClient();
  const read = (cols: string) =>
    supabase.from(ASSET_MOVEMENTS_TABLE).select(cols).order('moved_at', { ascending: false }).limit(500);
  let { data, error } = await read(COLS_NEW);
  // SQL 전(새 칸 없음) — 새 칸 없이 다시 읽음, 전부 "지금 값"으로 보임
  if (error && isMissingWhatColumns(error)) ({ data, error } = await read(COLS_OLD));

  if (error) {
    return (
      <Shell activeMenu="자산 이력" title="🕘 자산 이력">
        <SetupGuide error={error.message} schemaFile="supabase/asset_lifecycle_schema.sql" />
      </Shell>
    );
  }

  const rows = withWhatFrom(((data ?? []) as unknown as AssetMovementRow[]).map(rowToAssetMovement));
  // 빈 줄이 있을 때만 시트를 읽음(1회) — await 하지 않고 넘겨 틀·표를 먼저 그림
  const liveWhat = rows.some((r) => r.whatFrom === 'none') && isInventorySheetConfigured() ? readLiveWhat(rows) : null;

  return (
    <Shell activeMenu="자산 이력" title="🕘 자산 이력" note="자산번호·시리얼로 입고/매입/임대/AS 통합 조회 + 위치·상태 변경 이력 (최근 500건)">
      <AssetLifecycleLookup initialQuery={q ?? ''} asSheetUrl={AS_SHEET_URL} />
      <OutboundSummary />
      <AssetHistoryTable rows={rows} liveWhat={liveWhat} />
    </Shell>
  );
}
