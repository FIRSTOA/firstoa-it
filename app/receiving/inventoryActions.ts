'use server';

import { after } from 'next/server';

import { listAllAssetsUnified } from '@/app/stocktake/actions';
import { DATA_SOURCE } from '@/lib/dataSource';
import { wakeInventoryImport } from '@/lib/inventory/importFromSheets';
import { readInventoryAssets, type InventoryReadResult } from '@/lib/inventory/readSource';
import { failAllTabs } from '@/lib/inventory/tabRead';
import { buildReceivingLive, type ReceivingLive } from '@/lib/receivingDetail';
import type { TabReadFailure } from '@/lib/stocktake';

const MAX_IDS = 2000;
const MAX_ID_LEN = 30;

/**
 * 입고 화면이 쓰는 IT재고 한 번 읽기 — 읽기 입구(readInventoryAssets) 하나로 갑니다(②단계 M2).
 * 칸 묶음은 'list' — 위치 고르기 목록(위치)뿐 아니라 입고 줄 세부 구분에 **품목·구분코드·사양·화면크기·모델**이
 * 다 필요합니다(lib/receivingDetail.ts buildReceivingLive).
 *
 * **구글시트 모드가 아닐 때(INVENTORY_DATA_SOURCE=supabase — 옛 it_assets 표)는 예전 길 그대로.**
 */
async function readForReceiving(): Promise<InventoryReadResult> {
  if (DATA_SOURCE === 'sheets') return readInventoryAssets('receiving-inventory', { fields: 'list' });
  const read = await listAllAssetsUnified();
  return { ...read, from: 'sheets', readAt: new Date().toISOString() };
}

/**
 * 입고 대장 화면이 열릴 때(+ 🔄·못 읽은 탭 띠의 다시 읽기) 한 번 부르는 IT재고 읽기 — 읽기만(쓰기 0), revalidatePath 없음.
 * 예전엔 /receiving page 가 5탭을 읽었는데 입고 액션 7곳이 revalidatePath 를 불러 액션마다 시트를 또 읽었음(분당 60회 한도) →
 * 화면이 부르는 액션으로 옮김(설계 2026-12-03-receiving-gubun-stats I1~I4). 읽기는 입구 1번(시트 batchGet 1회 또는 앱 DB), 결과 캐시 없음.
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

  // 응답 뒤에 '시트 → 앱 DB 담기'를 한 번 깨웁니다(마지막 성공이 10분 안이면 아무것도 안 함).
  // 입고 화면은 page 가 아니라 이 액션으로 재고를 읽어서 여기에 붙였습니다 — 실패해도 결과는 그대로 돌려줍니다.
  after(wakeInventoryImport);

  try {
    // 못 읽으면(앱 DB 든 시트든) failed 가 다섯 탭 전부로 와서 화면이 지금처럼 띠로 알립니다 — 빈 목록을 조용히 넘기지 않음
    const { assets, failed } = await readForReceiving();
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
