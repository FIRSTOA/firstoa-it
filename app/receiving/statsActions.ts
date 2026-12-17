'use server';

import { listAllAssetsUnified } from '@/app/stocktake/actions';
import { loadOutboundSummary } from '@/lib/assetOutboundSource';
import { DATA_SOURCE } from '@/lib/dataSource';
import { gubunFromLabel } from '@/lib/inventory/gubunRule';
import { readInventoryAssets } from '@/lib/inventory/readSource';
import { isInventorySheetConfigured } from '@/lib/inventory/sheets';
import { failAllTabs, type InventoryRead } from '@/lib/inventory/tabRead';
import { isMissingSpecLabelColumn } from '@/lib/receiving';
import { buildInOutStats, type InOutStats, type StatsReceivingEntry } from '@/lib/receivingStats';
import type { TabReadFailure } from '@/lib/stocktake';
import { createAdminClient, RECEIVING_TABLE } from '@/lib/supabase/server';

const DAY_MS = 24 * 3600_000;
const COLS_NEW = 'id,kind,status,category,model,screen,spec_label,asset_id,quantity,completed_at,vendor';
const COLS_OLD = 'id,kind,status,category,model,screen,asset_id,quantity,completed_at,vendor';

type Row = {
  id: string;
  kind: string;
  status: string;
  category: string;
  model: string | null;
  screen: string | null;
  spec_label?: string | null;
  asset_id: string | null;
  quantity: number | null;
  completed_at: string | null;
  vendor: string | null;
};

type PgErr = { code?: string | null; message?: string | null };

/**
 * 📊 구매·나감 통계 — 읽기만(쓰기 0), revalidatePath 없음. range = 한국 날짜 'YYYY-MM-DD' 양끝 포함, 최대 92일.
 * 나감 = 자산 이력 '나간 기기 집계'와 같은 읽기(lib/assetOutboundSource.ts), 구매 = 입고 대장(필요한 칸만·페이지로 끝까지),
 * IT재고 = 요청당 읽기 입구 최대 1번(나감 빈 칸·구매 줄 구분·지금 내부재고가 같이 씀). 못 읽은 탭은 failed 로.
 */
export async function getReceivingInOutStats(range: {
  from: string;
  to: string;
}): Promise<{ ok: true; stats: InOutStats; failed: TabReadFailure[] } | { ok: false; error: string }> {
  // IT재고는 이 요청에서 한 번만 읽음(나감 쪽이 먼저 부르든 아래에서 부르든 같은 결과를 나눠 씀).
  // 읽는 곳은 입구 한 곳(readInventoryAssets) — 스위치에 따라 구글시트 batchGet 1회 또는 앱 DB(2026-12-18 M2).
  // 칸 묶음 'list' — 나감·구매 줄의 세부 구분과 '지금 내부재고'가 품목·구분코드·사양·화면크기·모델·위치·비고를 다 씁니다.
  // (INVENTORY_DATA_SOURCE=supabase 모드는 예전 길 그대로 — 담아 둔 사본은 시트 거울이라 그 모드에서는 안 씀)
  let inventoryPromise: Promise<InventoryRead> | null = null;
  const readInventory = (): Promise<InventoryRead> => {
    inventoryPromise ??=
      DATA_SOURCE === 'sheets' ? readInventoryAssets('receiving-stats', { fields: 'list' }) : listAllAssetsUnified();
    return inventoryPromise;
  };

  const out = await loadOutboundSummary(range, { readInventory });
  if (!out.ok) return out;

  // 입고 대장: 입고완료 + 기간(한국 날짜 → UTC 시각). 날짜 검사는 loadOutboundSummary 가 이미 함.
  const startIso = new Date(Date.parse(`${range.from}T00:00:00+09:00`)).toISOString();
  const endIso = new Date(Date.parse(`${range.to}T00:00:00+09:00`) + DAY_MS).toISOString();
  const supabase = createAdminClient();

  const readAll = async (cols: string): Promise<{ rows: Row[]; error: PgErr | null }> => {
    const rows: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from(RECEIVING_TABLE)
        .select(cols)
        .eq('status', '입고완료')
        .in('kind', ['구매입고예정', '렌탈입고예정'])
        .gte('completed_at', startIso)
        .lt('completed_at', endIso)
        .order('completed_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + 999);
      if (error) return { rows, error };
      const page = (data ?? []) as unknown as Row[];
      rows.push(...page);
      if (page.length < 1000) return { rows, error: null };
    }
  };

  let res: { rows: Row[]; error: PgErr | null };
  try {
    res = await readAll(COLS_NEW);
    if (isMissingSpecLabelColumn(res.error)) res = await readAll(COLS_OLD);
  } catch (err) {
    console.error('[receiving-stats] 입고 대장 읽기 오류:', (err as { code?: string } | null)?.code ?? 'unknown');
    return { ok: false, error: '입고 대장을 읽지 못했어요. 잠시 뒤 다시 눌러 주세요.' };
  }
  if (res.error) {
    console.error('[receiving-stats] 입고 대장 읽기 실패:', res.error.code ?? '');
    return { ok: false, error: '입고 대장을 읽지 못했어요. 잠시 뒤 다시 눌러 주세요.' };
  }

  const receiving: StatsReceivingEntry[] = res.rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    status: r.status,
    category: r.category,
    model: r.model ?? '',
    screen: r.screen ?? '',
    specLabel: r.spec_label ?? '',
    assetId: r.asset_id ?? '',
    quantity: r.quantity ?? 1,
    completedAt: r.completed_at,
    vendor: r.vendor ?? '',
  }));

  // IT재고(같은 요청에서 한 번) — 못 읽은 탭은 그대로 알림
  let inventory: { assets: InventoryRead['assets']; failedCategories: string[] } | undefined;
  let failed: TabReadFailure[] = out.failed;
  if (DATA_SOURCE !== 'sheets' || isInventorySheetConfigured()) {
    try {
      const read = await readInventory();
      inventory = { assets: read.assets, failedCategories: Array.from(new Set(read.failed.map((f) => f.tab))) };
      failed = mergeFailed(out.failed, read.failed);
    } catch (err) {
      console.error('[receiving-stats] IT재고 읽기 실패:', err instanceof Error ? err.message.slice(0, 120) : 'unknown');
      const all = failAllTabs(null, 'IT재고를 읽지 못했어요');
      failed = mergeFailed(out.failed, all);
    }
  }

  // 구매 줄 구분 = 입고 때 적은 사양 → 시트 A 수식 사본(② 배포 — 사양 없는 줄은 IT재고·모델명 순서 그대로)
  const stats = buildInOutStats({ range, receiving, outboundEvents: out.events, inventory, gubunOf: gubunFromLabel });
  return { ok: true, stats, failed };
}

function mergeFailed(a: TabReadFailure[], b: TabReadFailure[]): TabReadFailure[] {
  const seen = new Set<string>();
  const merged: TabReadFailure[] = [];
  for (const f of [...a, ...b]) {
    const key = `${f.tab}|${f.status ?? ''}|${f.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(f);
  }
  return merged;
}
