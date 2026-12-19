import 'server-only';

import { DATA_SOURCE } from '@/lib/dataSource';
import { inventoryRowUpdateToDbAny } from '@/lib/inventory/config';
import { createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { listAllAssets } from '@/lib/inventory/sheets';
import { assetIdKey, isAssetIdCategory, maskSerialTail } from '@/lib/inventory/assetIdRules';

/**
 * 자산번호 바꾸기 ① — 영향 미리 보기(읽기만). 설계 docs/tasks/2026-12-17-asset-id-change.md §3·§5-1·A18.
 * 구글시트 listAllAssets 1회 + Supabase 숫자 세기(count head)만. 쓰기 0 · 캐시 0 · revalidatePath 0.
 * 로그는 code·품목·줄번호·ms 만(자산번호·모델·시리얼·비고 금지). Supabase 오류는 code 만.
 */

export type AssetIdPreviewInput = { assetId: string; category?: string };

export type AssetIdPreviewRow = {
  category: string;
  sheetRow: number;
  assetId: string;
  model: string;
  /** 뒤 4자리만(`…3421`) */
  serialTail: string;
  location: string;
  status: string;
};

export type AssetIdUses = {
  movements: number | null;
  receiving: number | null;
  billingAssign: number | null;
  reserveMark: number | null;
  overhaul: number | null;
  confirmUnits: number | null;
  withdrawal: number | null;
  swSeats: number | null;
  purchase: number | null;
  zone: number | null;
};

export type AssetIdPreview =
  | {
      ok: true;
      /** 같은 번호를 가진 줄 전부(힌트 품목이 있으면 그 품목 줄이 먼저) */
      rows: AssetIdPreviewRow[];
      /** inSheet = 못 읽은 탭이 있으면 null(모름) */
      sameNumber: { inSheet: number | null; categories: string[] };
      uses: AssetIdUses;
      warnings: string[];
      sheetFailed: string[];
    }
  | { ok: false; code: string; message: string };

/** 시리얼 뒤 4자리만 — 규칙은 assetIdRules 한 곳(줄 확인 sameSerialSeen 과 같은 글자여야 함) */
const maskSerial = maskSerialTail;

/** ilike 패턴에서 % _ \ 를 글자 그대로 취급 */
function ilikeExact(v: string): string {
  return v.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export async function getAssetIdChangePreview(input: AssetIdPreviewInput): Promise<AssetIdPreview> {
  const started = Date.now();
  const hint = String(input?.category ?? '');
  const rawId = String(input?.assetId ?? '').trim();
  const key = assetIdKey(rawId);
  const logTag = `[asset-id-change] preview`;

  if (!rawId || !key) return { ok: false, code: 'empty', message: '지금 자산번호가 비어 있어요.' };
  if (DATA_SOURCE !== 'sheets') {
    return { ok: false, code: 'off', message: '지금은 구글시트 연동 중이 아니라 이 기능이 꺼져 있어요.' };
  }
  // ③ W-E2 ★2 — 바꾸기가 막혀 있으면 미리 보기도 열지 않습니다(시트 1회 읽기도 아낌)
  if (inventoryRowUpdateToDbAny()) {
    return { ok: false, code: 'paused', message: '자산번호 바꾸기는 지금 잠시 막혀 있어요 — IT재고를 앱 DB 로 옮기는 중이에요(그 사이에 번호를 바꾸면 앱에서 고친 비고가 조용히 사라집니다).' };
  }

  // 1) 시트 1회 — 전체를 열쇠로 비교(findAssetsInSheets 는 한 줄만 돌려줘서 중복을 못 셈)
  let read;
  try {
    read = await listAllAssets();
  } catch {
    console.warn(`${logTag} code=sheet_fail ms=${Date.now() - started}`);
    return { ok: false, code: 'sheet', message: '시트를 읽지 못했어요 — 잠시 뒤 다시 열어 주세요.' };
  }
  const sheetFailed = read.failed.map((f) => f.tab);
  const matches = read.assets.filter((a) => assetIdKey(a.assetId) === key);
  const categories = Array.from(new Set(matches.map((a) => a.category)));
  let missingRow = false;
  const rows: AssetIdPreviewRow[] = [];
  for (const a of matches) {
    if (!isAssetIdCategory(a.category) || typeof a.sheetRow !== 'number') {
      missingRow = true;
      continue;
    }
    rows.push({
      category: a.category,
      sheetRow: a.sheetRow,
      assetId: a.assetId,
      model: a.model,
      serialTail: maskSerial(a.serialNo),
      location: a.location,
      status: a.status,
    });
  }
  if (hint) rows.sort((x, y) => Number(y.category === hint) - Number(x.category === hint));
  if (rows.length === 0 && sheetFailed.length === 0) {
    console.warn(`${logTag} code=row_missing ms=${Date.now() - started}`);
    return { ok: false, code: 'row_missing', message: '시트에서 이 기기를 찾지 못했어요 — 🔄 다시 읽은 뒤 열어 주세요.' };
  }

  // 2) 앱 DB 숫자 — 표·칸이 없거나 실패하면 그 항목만 null
  const uses: AssetIdUses = {
    movements: null, receiving: null, billingAssign: null, reserveMark: null, overhaul: null,
    confirmUnits: null, withdrawal: null, swSeats: null, purchase: null, zone: null,
  };
  if (isSupabaseConfigured()) {
    const db = createAdminClient();
    const variants = Array.from(new Set([rawId, key]));
    const count = async (name: keyof AssetIdUses, run: () => PromiseLike<{ count: number | null; error: { code?: string } | null }>) => {
      try {
        const { count: n, error } = await run();
        if (error) {
          console.warn(`${logTag} code=count_fail item=${name} err=${error.code ?? '-'}`);
          return;
        }
        uses[name] = n ?? 0;
      } catch {
        console.warn(`${logTag} code=count_fail item=${name}`);
      }
    };
    await Promise.all([
      count('movements', () => db.from('asset_movements').select('*', { count: 'exact', head: true }).ilike('asset_number', ilikeExact(rawId))),
      count('receiving', () => db.from('it_receiving_log').select('*', { count: 'exact', head: true }).in('asset_id', variants)),
      count('billingAssign', () => db.from('it_rental_asset_assignments').select('*', { count: 'exact', head: true }).in('asset_id', variants)),
      count('reserveMark', () => db.from('it_stock_reserve_marks').select('*', { count: 'exact', head: true }).eq('asset_key', key)),
      count('overhaul', () =>
        db.from('it_overhaul_specs').select('*', { count: 'exact', head: true }).eq('asset_key', key).eq('device_owner', 'ours').is('voided_at', null)),
      count('confirmUnits', () => db.from('it_sales_confirm_units').select('*', { count: 'exact', head: true }).in('asset_id', variants)),
      count('withdrawal', () => db.from('it_withdrawal_reports').select('*', { count: 'exact', head: true }).contains('units', [{ assetId: rawId }])),
      count('swSeats', () => db.from('it_sw_seats').select('*', { count: 'exact', head: true }).in('pc_asset_code', variants)),
      count('purchase', () => db.from('it_asset_purchase_info').select('*', { count: 'exact', head: true }).in('asset_id', variants)),
      count('zone', () => db.from('it_zone_status').select('*', { count: 'exact', head: true }).in('asset_id', variants)),
    ]);
  }

  // 3) 경고 — 고정 글자만
  const warnings: string[] = [
    '업체명·종료일·오버홀 칸이 비게 돼요(시트 수식이 자산번호로 찾아요).',
    '임대리스트(works)는 앱이 못 고쳐요 — works 에서 사람이 바꿔야 해요.',
  ];
  if (missingRow) warnings.push('줄 번호를 알 수 없는 줄이 있어 목록에서 뺐어요.');
  if (rows.length > 1) warnings.push('같은 번호가 IT재고에 여러 줄 있어요 — 바꾸려는 줄이 맞는지 꼭 확인하세요.');
  if (sheetFailed.length > 0) warnings.push('못 읽은 탭이 있어 같은 번호가 몇 줄인지 알 수 없어요.');

  console.info(`${logTag} code=ok rows=${rows.length} ms=${Date.now() - started}`);
  return {
    ok: true,
    rows,
    sameNumber: { inSheet: sheetFailed.length > 0 ? null : rows.length, categories },
    uses,
    warnings,
    sheetFailed,
  };
}
