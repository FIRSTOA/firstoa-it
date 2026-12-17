'use server';

import type { OutboundSummary } from '@/lib/assetOutbound';
import { loadOutboundSummary } from '@/lib/assetOutboundSource';
import { readInventoryAssets } from '@/lib/inventory/readSource';
import type { TabReadFailure } from '@/lib/stocktake';

/**
 * 나간 기기 집계 — 읽기만(쓰기 0, revalidatePath 없음). range = 한국 날짜 'YYYY-MM-DD' 양끝 포함, 최대 92일.
 * 읽기 본문은 lib/assetOutboundSource.ts 한 곳(입고 대장 📊 통계와 같이 씀 — 같은 기간이면 숫자가 같아야 함).
 *
 * IT재고(구분·사양이 빈 줄을 지금 값으로 채울 때만 읽음)는 **읽기 입구**로 넘깁니다(②단계 M2 — 그래야
 * lib/assetOutboundSource.ts 를 안 고치고도 화면 하나씩 켜고 끌 수 있습니다). 칸 묶음 'list' = `whatOf` 가 보는 칸.
 * 입고 📊 통계 쪽은 자기 scope('receiving-stats')로 같은 함수에 넘깁니다 — 두 화면이 따로 되돌려집니다.
 */
export async function getOutboundSummary(range: {
  from: string;
  to: string;
}): Promise<{ ok: true; summary: OutboundSummary; failed: TabReadFailure[] } | { ok: false; error: string }> {
  const res = await loadOutboundSummary(range, {
    readInventory: () => readInventoryAssets('asset-history', { fields: 'list' }),
  });
  if (!res.ok) return res;
  return { ok: true, summary: res.summary, failed: res.failed };
}
