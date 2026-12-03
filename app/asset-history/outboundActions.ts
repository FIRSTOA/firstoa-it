'use server';

import type { OutboundSummary } from '@/lib/assetOutbound';
import { loadOutboundSummary } from '@/lib/assetOutboundSource';
import type { TabReadFailure } from '@/lib/stocktake';

/**
 * 나간 기기 집계 — 읽기만(쓰기 0, revalidatePath 없음). range = 한국 날짜 'YYYY-MM-DD' 양끝 포함, 최대 92일.
 * 읽기 본문은 lib/assetOutboundSource.ts 한 곳(입고 대장 📊 통계와 같이 씀 — 같은 기간이면 숫자가 같아야 함).
 */
export async function getOutboundSummary(range: {
  from: string;
  to: string;
}): Promise<{ ok: true; summary: OutboundSummary; failed: TabReadFailure[] } | { ok: false; error: string }> {
  const res = await loadOutboundSummary(range);
  if (!res.ok) return res;
  return { ok: true, summary: res.summary, failed: res.failed };
}
