import 'server-only';

import { DATA_SOURCE } from '@/lib/dataSource';
import { inventoryAssetIdToDb, inventoryAssetIdToDbAny, inventoryRowUpdateToDbAny } from '@/lib/inventory/config';
import { readAssetIdDbRowsByNumber } from '@/lib/inventory/assetStore';
import { createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { listAllAssets } from '@/lib/inventory/sheets';
import { parseLocationStatus_ } from '@/lib/inventory/status';
import { assetIdKey, isAssetIdCategory, maskSerialTail } from '@/lib/inventory/assetIdRules';

/**
 * 자산번호 바꾸기 ① — 영향 미리 보기(읽기만). 설계 docs/tasks/2026-12-17-asset-id-change.md §3·§5-1·A18.
 * 쓰기 0 · 캐시 0 · revalidatePath 0. 로그는 code·건수·ms 만(자산번호·모델·시리얼·비고 금지). Supabase 오류는 code 만.
 *
 * 읽는 곳은 둘 중 하나(③ W-G, 2026-12-20):
 *  - **시트 길**(기본) — `listAllAssets` 1회 + Supabase 숫자 세기(count head).
 *  - **앱 DB 길**(`inventoryAssetIdToDbAny()`) — 그 번호 줄만 Supabase 에서 1회 + 숫자 세기. 구글시트 호출 0.
 *    켠 뒤에는 시트 자산번호 칸이 낡기 시작하므로(앱 DB 에만 새 번호를 씀) **시트로 보면 틀린 답**이 나옵니다.
 */

export type AssetIdPreviewInput = { assetId: string; category?: string };

export type AssetIdPreviewRow = {
  /**
   * ③ W-G — 앱 DB 줄 id(`it_stock_assets.id`). 화면이 그대로 돌려보내면 서버가 **이 id 로만** 그 줄을 고칩니다.
   * 시트 길에서는 빈 글자. **`Asset` 타입에는 넣지 마세요**(영업웹 창구로 샙니다).
   */
  rowId: string;
  category: string;
  /**
   * 시트 줄 번호. **앱이 만든 줄**(W-F 뒤)은 0 — 화면이 "앱에서 만든 줄"로 보여 줍니다.
   * 0 이어도 바꿀 수 있습니다(③ W-F2 M14 — 기록 표 줄 번호는 서버가 줄 id 로 만듭니다).
   */
  sheetRow: number;
  assetId: string;
  model: string;
  /** 뒤 4자리만(`…3421`) */
  serialTail: string;
  location: string;
  status: string;
  /**
   * 지금 이 줄은 못 바꿈 —
   *  `category_off` 그 품목은 아직 구글시트가 원본(그 품목을 앱 DB 로 켠 뒤에)
   */
  blocked?: 'category_off';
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
      /** 어디서 읽었나 — 'db' 면 구글시트를 한 번도 안 읽었고, 바꾸기도 앱 DB 에만 씁니다 */
      from: 'sheets' | 'db';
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
  const from: 'sheets' | 'db' = inventoryAssetIdToDbAny() ? 'db' : 'sheets';
  // ③ W-E2 ★2 — 줄 수정이 앱 DB 로 갔는데 자산번호 바꾸기는 아직 시트 길이면 막습니다
  //   (시트 길이 시트 비고를 읽어 앱 DB 에 되적는데, 그러면 앱에서 고친 비고가 조용히 사라집니다).
  //   ③ W-G 로 `'asset-id'` 를 같이 켜면 여기를 지나 앱 DB 길로 갑니다.
  if (from === 'sheets' && inventoryRowUpdateToDbAny()) {
    return { ok: false, code: 'paused', message: '자산번호 바꾸기는 지금 잠시 막혀 있어요 — IT재고를 앱 DB 로 옮기는 중이에요(그 사이에 번호를 바꾸면 앱에서 고친 비고가 조용히 사라집니다).' };
  }

  // 1) 그 번호의 줄 찾기 — 앱 DB 길이면 Supabase 1회(구글시트 0회), 아니면 시트 1회
  //    (시트 길은 전체를 열쇠로 비교 — findAssetsInSheets 는 한 줄만 돌려줘서 중복을 못 셉니다)
  let sheetFailed: string[] = [];
  let categories: string[] = [];
  let missingRow = false;
  const rows: AssetIdPreviewRow[] = [];

  if (from === 'db') {
    const read = await readAssetIdDbRowsByNumber(rawId);
    if (read.kind === 'no_table') {
      console.warn(`${logTag} code=db_no_table ms=${Date.now() - started}`);
      return { ok: false, code: 'stock_no_table', message: 'IT재고 표(앱 DB)가 아직 준비되지 않았어요 — SQL 67번을 먼저 해 주세요.' };
    }
    if (read.kind !== 'ok') {
      console.warn(`${logTag} code=db_fail ms=${Date.now() - started}`);
      return { ok: false, code: 'stock_read', message: 'IT재고(앱 DB)를 읽지 못했어요 — 잠시 뒤 다시 열어 주세요.' };
    }
    categories = Array.from(new Set(read.rows.map((r) => r.category)));
    for (const r of read.rows) {
      if (!isAssetIdCategory(r.category)) {
        missingRow = true;
        continue;
      }
      rows.push({
        rowId: r.id,
        category: r.category,
        sheetRow: r.sheetRow ?? 0,
        assetId: r.assetId,
        model: r.model,
        serialTail: maskSerial(r.serialNo),
        location: r.location,
        // 비고(history)는 **상태 계산에만** — 업체명이 섞여 있어 브라우저로 안 내보냅니다
        status: parseLocationStatus_(r.location, r.category, r.history).status,
        // 앱이 만든 줄(`sheetRow` 없음)도 바꿀 수 있습니다(③ W-F2 M14) — 막는 것은 "그 품목이 아직 시트 원본"일 때뿐
        blocked: inventoryAssetIdToDb(r.category) ? undefined : 'category_off',
      });
    }
  } else {
    let read;
    try {
      read = await listAllAssets();
    } catch {
      console.warn(`${logTag} code=sheet_fail ms=${Date.now() - started}`);
      return { ok: false, code: 'sheet', message: '시트를 읽지 못했어요 — 잠시 뒤 다시 열어 주세요.' };
    }
    sheetFailed = read.failed.map((f) => f.tab);
    const matches = read.assets.filter((a) => assetIdKey(a.assetId) === key);
    categories = Array.from(new Set(matches.map((a) => a.category)));
    for (const a of matches) {
      if (!isAssetIdCategory(a.category) || typeof a.sheetRow !== 'number') {
        missingRow = true;
        continue;
      }
      rows.push({
        rowId: '',
        category: a.category,
        sheetRow: a.sheetRow,
        assetId: a.assetId,
        model: a.model,
        serialTail: maskSerial(a.serialNo),
        location: a.location,
        status: a.status,
      });
    }
  }
  if (hint) rows.sort((x, y) => Number(y.category === hint) - Number(x.category === hint));
  if (rows.length === 0 && sheetFailed.length === 0) {
    console.warn(`${logTag} code=row_missing ms=${Date.now() - started}`);
    return {
      ok: false,
      code: 'row_missing',
      message:
        from === 'db'
          ? 'IT재고에서 이 기기를 찾지 못했어요 — 🔄 다시 읽은 뒤 열어 주세요.'
          : '시트에서 이 기기를 찾지 못했어요 — 🔄 다시 읽은 뒤 열어 주세요.',
    };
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

  // 3) 경고 — 고정 글자만(자산번호·모델·업체명 금지)
  /** 앱이 만든 줄(③ W-F1·W-F2) — 구글시트에 그 줄 자체가 없습니다. 바꾸는 데는 지장 없음(M14) */
  const appMadeOnly = rows.length > 0 && rows.every((r) => r.sheetRow === 0);
  const warnings: string[] =
    from === 'db'
      ? [
          // 시트 수식(업체명·종료일·오버홀 펼침) 이야기는 앱 DB 길에서는 해당 없음 — 대신 시트가 낡는다는 것을 알림
          appMadeOnly
            ? '앱에서 만든 기기예요 — 구글시트에는 줄이 없어요(이제 앱이 원본이라 바꾸는 데는 지장 없어요).'
            : '구글시트에는 안 바뀌어요 — 그 줄은 옛 번호 그대로 남아요(이제 앱이 원본이에요).',
          '임대리스트(works)는 앱이 못 고쳐요 — works 에서 사람이 바꿔야 해요.',
        ]
      : [
          '업체명·종료일·오버홀 칸이 비게 돼요(시트 수식이 자산번호로 찾아요).',
          '임대리스트(works)는 앱이 못 고쳐요 — works 에서 사람이 바꿔야 해요.',
        ];
  if (missingRow) warnings.push('줄 번호를 알 수 없는 줄이 있어 목록에서 뺐어요.');
  if (rows.length > 1) warnings.push('같은 번호가 IT재고에 여러 줄 있어요 — 바꾸려는 줄이 맞는지 꼭 확인하세요.');
  if (sheetFailed.length > 0) warnings.push('못 읽은 탭이 있어 같은 번호가 몇 줄인지 알 수 없어요.');
  if (rows.some((r) => r.blocked === 'category_off')) {
    warnings.push('그 품목은 아직 구글시트가 원본이라 지금은 못 바꿔요 — 그 품목을 앱 DB 로 켠 뒤에 해 주세요.');
  }
  if (!appMadeOnly && rows.some((r) => r.sheetRow === 0)) {
    warnings.push('앱에서 만든 줄이 섞여 있어요 — 그 줄은 구글시트에 없어요(바꾸는 데는 지장 없어요).');
  }

  console.info(`${logTag} code=ok from=${from} rows=${rows.length} ms=${Date.now() - started}`);
  return {
    ok: true,
    from,
    rows,
    sameNumber: { inSheet: sheetFailed.length > 0 ? null : rows.length, categories },
    uses,
    warnings,
    sheetFailed,
  };
}
