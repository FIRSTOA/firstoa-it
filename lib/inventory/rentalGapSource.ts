import 'server-only';

/**
 * 임대중인데 IT재고에 없는 기기 — 점검(①) 읽기 한 곳.
 * 설계 docs/tasks/2026-12-16-rental-to-stock-register.md §3·§4.
 *
 * **읽기만** — works·구글시트·Supabase 어디에도 한 글자도 쓰지 않습니다.
 * 캐시 없음·revalidatePath 없음·자동 재시도 없음. 사람이 [점검하기]·🔄 를 누를 때만 돕니다.
 *
 * 한 번 = works 1회 + IT재고 읽기 1회(읽기 입구 — 구글시트 5탭 batchGet 또는 앱 DB) + 입고 대장 페이지 읽기.
 * 로그는 `[rental-gap]` + code·건수·ms 만(자산번호·거래처·연락처 금지).
 *
 * **②단계 M3(2026-12-18)**: IT재고를 `readInventoryAssets('rental-gap')` 으로 읽습니다.
 * **등록(②, rentalGapRegister.ts)은 2026-12-20 ③ W-F1 부터 앱 DB**입니다(`createRow.ts` 가 가름) — 시트에 새 줄을 쓰기 전에 "정말 없는지"를 봐야 해서
 * 10분 전 사본으로 판단하면 **중복 줄**이 생길 수 있습니다(설계 R8). 점검은 보여 주기만 해서 옮겼습니다.
 */
import { readInventoryAssets } from '@/lib/inventory/readSource';
import { GAP_ITEM_PATTERNS } from '@/lib/externalAs/gapSource';
import { worksDeliveryColumn } from '@/lib/pcLifecycle/config';
import { fetchWorksAssetsForGap, WorksGapReadError } from '@/lib/works/client';
import { createAdminClient, isSupabaseConfigured, RECEIVING_TABLE } from '@/lib/supabase/server';
import { overhaulAssetKey } from '@/lib/overhaulSpec/config';
import { buildRentalGap, stockRowOf, type GapReceivingRow, type RentalGapResult, type StockKeyRow } from './rentalGapRules';

/** works 에서 읽는 칸 — 연락처(contact_person·contact_phone)·금액(base_amount)은 읽지 않음 */
const WORKS_COLS_BASE = [
  'id',
  'classification_number',
  'name',
  'asset_code',
  'model_name',
  'manufacturer',
  'device_sn',
  'item_category',
  'rental_status',
] as const;

/**
 * works select 칸 — 점검(①)과 등록(②)이 **같은 칸**을 읽게 한 곳에서(글자 사본 금지).
 * 납품/교체일 칸은 정해졌을 때만 더함(lib/pcLifecycle/config.ts — 계약일·첫계약일로 대신하지 말 것).
 */
export function worksGapSelectCols(): string {
  const deliveryCol = worksDeliveryColumn();
  return deliveryCol ? [...WORKS_COLS_BASE, deliveryCol].join(',') : WORKS_COLS_BASE.join(',');
}

/** 쉬운 말 실패 이유(code 만 — 값·주소 없음) */
export const RENTAL_GAP_FAIL_TEXT: Record<string, string> = {
  works_config: '임대리스트(works) 접속 설정이 없어요',
  works_column: '임대리스트 칸 이름이 달라요',
  works_query: '임대리스트를 읽는 조건이 맞지 않아요',
  works_timeout: '임대리스트를 읽는 데 너무 오래 걸렸어요',
  works_http: '임대리스트(works)를 못 읽었어요',
  works_shape: '임대리스트 응답 모양이 이상해요',
  works_too_many: '임대리스트 줄이 너무 많아 끝까지 못 읽었어요',
  internal: '점검하다 오류가 났어요',
};

export type RentalGapRead = { ok: true; result: RentalGapResult } | { ok: false; code: string; message: string };

export async function readRentalStockGap(): Promise<RentalGapRead> {
  const t0 = Date.now();
  const cols = worksGapSelectCols();

  // ① works — 실패하면 점검 전체를 멈춤(사본 it_rental_list 로 대신하지 않음: 낡은 값이면 끝난 임대를 임대중으로 봄)
  let worksRows: Record<string, unknown>[];
  try {
    worksRows = await fetchWorksAssetsForGap<Record<string, unknown>>(cols, {
      itemIlike: GAP_ITEM_PATTERNS,
      activeOnly: true,
      totalTimeoutMs: 40_000,
    });
  } catch (e) {
    const code = e instanceof WorksGapReadError ? e.code : 'internal';
    console.error('[rental-gap] works 읽기 실패 code=%s ms=%d', code, Date.now() - t0);
    return { ok: false, code, message: RENTAL_GAP_FAIL_TEXT[code] ?? RENTAL_GAP_FAIL_TEXT.internal };
  }

  // ② IT재고 — 못 읽은 탭은 "없음"이 아니라 "모름"(rentalGapRules 가 그렇게 셈).
  // 칸 묶음은 'count' — 이 점검이 기기에서 쓰는 것은 `stockRowOf` 의 **자산번호·위치·상태·품목 넷뿐**입니다
  // (상태는 위치+비고로 계산하므로 둘도 같이 읽힘). 모델·사양·시리얼은 한 글자도 안 씁니다.
  const { assets, failed } = await readInventoryAssets('rental-gap', { fields: 'count' });
  const stock: StockKeyRow[] = assets.map((a) => stockRowOf(a));
  const failedTabs = [...new Set(failed.map((f) => f.tab))];

  // ③ 입고 대장 — 입고완료인데 IT재고에 줄이 없는 것(일괄 수정 구멍). 실패해도 나머지는 보여 줌
  const stockKeys = new Set(stock.map((s) => s.key).filter(Boolean));
  const receiving = await readReceivingGap(stockKeys, failedTabs.length > 0);

  const result = buildRentalGap({
    readAt: new Date().toISOString(),
    worksRows,
    stock,
    failedTabs,
    receiving,
  });

  console.info(
    '[rental-gap] ok works=%d 재고=%d 못읽은탭=%d 없음=%d 다른위치=%d 입고구멍=%d ms=%d',
    worksRows.length,
    assets.length,
    failedTabs.length,
    result.missing.length,
    result.elsewhere.length,
    result.receiving.n,
    Date.now() - t0,
  );
  return { ok: true, result };
}

/** Supabase 는 한 번에 1000줄까지 — 끝까지 페이지로(select('*') 금지, 필요한 칸만) */
async function readReceivingGap(
  stockKeys: ReadonlySet<string>,
  tabsFailed: boolean,
): Promise<{ rows: GapReceivingRow[]; failed: boolean }> {
  if (!isSupabaseConfigured()) return { rows: [], failed: true };
  // 못 읽은 탭이 있으면 "IT재고에 없음"을 못 가림 → 이 갈래는 건너뜀(틀린 목록을 보여 주지 않음)
  if (tabsFailed) return { rows: [], failed: true };

  const supabase = createAdminClient();
  const out: GapReceivingRow[] = [];
  try {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from(RECEIVING_TABLE)
        .select('id, seq, asset_id, category, model, completed_at')
        .eq('status', '입고완료')
        .order('seq', { ascending: false })
        .range(from, from + 999);
      if (error) {
        console.error('[rental-gap] 입고 대장 읽기 실패 code=%s', error.code ?? '-');
        return { rows: out, failed: true };
      }
      const rows = (data ?? []) as {
        id: string;
        seq: number;
        asset_id: string | null;
        category: string | null;
        model: string | null;
        completed_at: string | null;
      }[];
      for (const r of rows) {
        const key = overhaulAssetKey(r.asset_id ?? '');
        if (!key || stockKeys.has(key)) continue;
        out.push({
          id: String(r.id),
          seq: Number(r.seq ?? 0),
          assetId: String(r.asset_id ?? '').trim().slice(0, 40),
          category: String(r.category ?? '').trim().slice(0, 20),
          model: String(r.model ?? '').trim().slice(0, 60),
          noCompletedAt: !r.completed_at,
        });
      }
      if (rows.length < 1000) break;
    }
  } catch (e) {
    console.error('[rental-gap] 입고 대장 읽기 오류 code=%s', e instanceof Error ? e.name : '-');
    return { rows: out, failed: true };
  }
  return { rows: out, failed: false };
}
