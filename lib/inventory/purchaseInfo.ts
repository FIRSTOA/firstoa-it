import 'server-only';

import { rowToAssetPurchaseInfo, type AssetPurchaseInfo, type AssetPurchaseInfoRow } from '@/lib/billing';
import { ASSET_PURCHASE_INFO_TABLE, createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';

/**
 * 구입처·구매금액 — 앱 DB 표 it_asset_purchase_info 한 곳만(구글시트에는 안 씀).
 * 설계 docs/tasks/2026-12-15-purchase-info-new-device.md §3-3. 서버 액션이 아님(새 주소 안 생김).
 */

/** 금액 글자 정리 — 숫자·점만. 빈 글자 → null, 숫자가 아니면 'invalid'. upsertAssetPurchaseInfo 와 같은 규칙 */
export function parsePurchasePrice(raw: string): number | null | 'invalid' {
  const digits = raw.replace(/[^0-9.]/g, '');
  if (digits === '') return null;
  const n = Number(digits);
  return Number.isNaN(n) ? 'invalid' : n;
}

export type PurchaseWriteResult = { ok: true; wrote: boolean } | { ok: false; code: string };

const PAGE = 1000;

/**
 * 입고완료(구매입고, 새 자산)가 부름 — 빈 칸만 채움(사람이 적은 값은 안 덮음), updated_by='입고완료'.
 * 실패는 던지지 않고 code 만 돌려줌(값은 로그·응답에 안 실음).
 */
export async function writeReceivedPurchaseInfo(input: {
  assetId: string;
  vendor: string;
  priceRaw: string;
}): Promise<PurchaseWriteResult> {
  const assetId = input.assetId.trim();
  const vendor = input.vendor.trim();
  const price = parsePurchasePrice(input.priceRaw);
  if (!assetId) return { ok: false, code: 'no_asset' };
  if (price === 'invalid') return { ok: false, code: 'bad_price' };
  if (!vendor && price === null) return { ok: true, wrote: false };
  if (!isSupabaseConfigured()) return { ok: false, code: 'no_supabase' };

  const supabase = createAdminClient();
  const now = new Date().toISOString();
  const read = await supabase
    .from(ASSET_PURCHASE_INFO_TABLE)
    .select('purchase_price,purchase_vendor')
    .eq('asset_id', assetId)
    .maybeSingle();
  if (read.error) return { ok: false, code: read.error.code || 'read_failed' };

  if (!read.data) {
    const ins = await supabase.from(ASSET_PURCHASE_INFO_TABLE).insert({
      asset_id: assetId,
      purchase_price: price,
      purchase_vendor: vendor,
      updated_by: '입고완료',
      updated_at: now,
    });
    if (!ins.error) return { ok: true, wrote: true };
    if (ins.error.code !== '23505') return { ok: false, code: ins.error.code || 'insert_failed' };
    // 그 사이 다른 줄이 생김 → 아래 빈 칸 채우기로
    const again = await supabase
      .from(ASSET_PURCHASE_INFO_TABLE)
      .select('purchase_price,purchase_vendor')
      .eq('asset_id', assetId)
      .maybeSingle();
    if (again.error || !again.data) return { ok: false, code: again.error?.code || 'read_failed' };
    return fillEmpty(assetId, vendor, price, again.data as { purchase_price: unknown; purchase_vendor: string | null }, now);
  }
  return fillEmpty(assetId, vendor, price, read.data as { purchase_price: unknown; purchase_vendor: string | null }, now);
}

async function fillEmpty(
  assetId: string,
  vendor: string,
  price: number | null,
  cur: { purchase_price: unknown; purchase_vendor: string | null },
  now: string,
): Promise<PurchaseWriteResult> {
  const patch: Record<string, unknown> = {};
  if (vendor && !(cur.purchase_vendor ?? '').trim()) patch.purchase_vendor = vendor;
  if (price !== null && (cur.purchase_price === null || cur.purchase_price === undefined)) patch.purchase_price = price;
  if (Object.keys(patch).length === 0) return { ok: true, wrote: false };
  const upd = await createAdminClient()
    .from(ASSET_PURCHASE_INFO_TABLE)
    .update({ ...patch, updated_by: '입고완료', updated_at: now })
    .eq('asset_id', assetId);
  if (upd.error) return { ok: false, code: upd.error.code || 'update_failed' };
  return { ok: true, wrote: true };
}

/** 전체 읽기 — 필요한 칸만 + 페이지(1000줄 잘림 방지). 실패하면 빈 지도(예전과 같음)이되 code 만 로그 */
export async function readPurchaseInfoMap(): Promise<Map<string, AssetPurchaseInfo>> {
  const map = new Map<string, AssetPurchaseInfo>();
  if (!isSupabaseConfigured()) return map;
  const supabase = createAdminClient();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(ASSET_PURCHASE_INFO_TABLE)
      .select('asset_id,purchase_price,purchase_vendor')
      .order('asset_id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) {
      console.error('[purchase-info] 읽기 실패', error.code);
      return map;
    }
    for (const row of (data ?? []) as Pick<AssetPurchaseInfoRow, 'asset_id' | 'purchase_price' | 'purchase_vendor'>[]) {
      map.set(
        row.asset_id,
        rowToAssetPurchaseInfo({ ...row, note: '', updated_by: '', updated_at: '' } as AssetPurchaseInfoRow),
      );
    }
    if (!data || data.length < PAGE) return map;
  }
}
