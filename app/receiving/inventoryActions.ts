'use server';

import { listAllAssetsUnified } from '@/app/stocktake/actions';
import { failAllTabs } from '@/lib/inventory/tabRead';
import { buildReceivingLive, type ReceivingLive } from '@/lib/receivingDetail';
import type { TabReadFailure } from '@/lib/stocktake';

const MAX_IDS = 2000;
const MAX_ID_LEN = 30;

/**
 * 입고 대장 화면이 열릴 때(+ 🔄·못 읽은 탭 띠의 다시 읽기) 한 번 부르는 IT재고 읽기 — 읽기만(쓰기 0), revalidatePath 없음.
 * 예전엔 /receiving page 가 5탭을 읽었는데 입고 액션 7곳이 revalidatePath 를 불러 액션마다 시트를 또 읽었음(분당 60회 한도) →
 * 화면이 부르는 액션으로 옮김(설계 2026-12-03-receiving-gubun-stats I1~I4). 시트 읽기는 listAllAssets 1번, 결과 캐시 없음.
 *  locations = 위치 고르기 목록(예전 page 와 같은 계산), live = 입고 줄 세부 정하기용(요청한 자산번호만 + 모니터 모델별 인치),
 *  failed = 못 읽은 탭(빈 목록으로 보지 않고 그대로 돌려줌).
 */
export async function loadReceivingInventory(
  assetIds: string[],
): Promise<{ ok: true; locations: string[]; live: ReceivingLive; failed: TabReadFailure[] } | { ok: false; error: string }> {
  if (!Array.isArray(assetIds)) return { ok: false, error: '요청이 올바르지 않아요.' };
  const ids = Array.from(
    new Set(
      assetIds
        .filter((v): v is string => typeof v === 'string')
        .map((v) => v.trim().slice(0, MAX_ID_LEN))
        .filter(Boolean),
    ),
  ).slice(0, MAX_IDS);

  try {
    const { assets, failed } = await listAllAssetsUnified();
    const locations = Array.from(new Set(assets.map((a) => a.location.trim()).filter(Boolean))).sort();
    return { ok: true, locations, live: buildReceivingLive(assets, ids), failed };
  } catch (err) {
    console.error('[receiving-inventory] IT재고 읽기 실패:', err instanceof Error ? err.message.slice(0, 120) : 'unknown');
    return {
      ok: true,
      locations: [],
      live: { byAsset: {}, inchByModel: {} },
      failed: failAllTabs(null, 'IT재고를 읽지 못했어요'),
    };
  }
}
