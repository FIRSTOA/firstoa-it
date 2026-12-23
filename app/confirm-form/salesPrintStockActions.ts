'use server';

/**
 * 영업 확인서 출력 창 — 그 확인서 자산번호의 IT재고(사양·구분) 읽기. 설계 docs/tasks/2026-12-23-gubun-spec-display.md 조각 C · G22.
 * **읽기만** — 쓰기 0 · revalidatePath 0 · 구글시트·네이버·카톡·works 0(IT재고 읽기 입구 readSource 'sales-print' 하나).
 * 서버가 ④ it_sales_confirm_units 에서 자산번호를 **다시 읽음**(화면이 보낸 번호를 안 믿음 — 장비·모니터 칸만, 최대 300개).
 * 못 읽은 탭이 있으면 state 'failed'(찾지 못한 번호를 "없음"으로 안 봄). 브라우저로는 칸 이름을 적어 옮겨 담은 8칸만
 * (시리얼·위치·비고·예약·금액·오버홀 칸 안 보냄). 로그 `[sales-print-stock]` code·건수·ms 만.
 * 'use server' 파일이라 async 함수만 export — 타입·상수는 lib/salesConfirms/printStock.ts.
 * 로그인 붙일 때: 이 파일(첫 줄 requireUser 는 이미 있음).
 */
import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { findInventoryAssets } from '@/lib/inventory/readSource';
import {
  PRINT_STOCK_MAX_IDS,
  failedPrintStock,
  printStockKey,
  printStockTargetKind,
  type PrintStockBrief,
  type SalesPrintStock,
} from '@/lib/salesConfirms/printStock';
import { kindOfSlotKey } from '@/lib/salesConfirms/slots';
import { readUnitsFor } from '@/lib/salesConfirms/work';
import { createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';

const TAG = '[sales-print-stock]';

const isConfirmId = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 200;
const s = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function log(code: string, ids: number, found: number, started: number): void {
  console.log(`${TAG} code=${code} ids=${ids} found=${found} ms=${Date.now() - started}`);
}

export async function getSalesPrintStock(input: { confirmId: string }): Promise<SalesPrintStock> {
  await requireUser();
  const started = Date.now();
  const h = await headers();
  if (!isSameSiteRequest(h)) {
    log('not_same_site', 0, 0, started);
    return failedPrintStock();
  }
  const confirmId = input?.confirmId;
  if (!isConfirmId(confirmId)) {
    log('bad_request', 0, 0, started);
    return failedPrintStock();
  }
  if (!isSupabaseConfigured()) {
    log('not_configured', 0, 0, started);
    return failedPrintStock();
  }

  // ④ 에서 그 확인서 자산번호를 서버가 다시 읽음 — 장비·모니터 칸만(유지보수 고객 PC·소프트웨어 설치 PC 는 안 찾음)
  let ids: string[];
  try {
    const { units } = await readUnitsFor(createAdminClient(), confirmId.trim());
    const set = new Set<string>();
    for (const u of units) {
      if (!printStockTargetKind(kindOfSlotKey(u.slotKey))) continue;
      const key = printStockKey(u.assetId);
      if (key) set.add(key);
      if (set.size >= PRINT_STOCK_MAX_IDS) break;
    }
    ids = [...set];
  } catch (err) {
    log(`units_${(err as { code?: string } | null)?.code ?? 'unknown'}`, 0, 0, started);
    return failedPrintStock();
  }
  if (!ids.length) {
    log('no_ids', 0, 0, started);
    return { state: 'ok', byAsset: {} };
  }

  try {
    const read = await findInventoryAssets('sales-print', ids, { fields: 'list' });
    const byAsset: Record<string, PrintStockBrief> = {};
    for (const [key, a] of read.found) {
      // 칸 이름을 적어 옮겨 담음(펼치기 금지) — 시리얼·위치·비고·예약·금액은 안 보냄
      byAsset[printStockKey(key)] = {
        assetId: s(a.assetId),
        category: s(a.category),
        brand: s(a.brand),
        model: s(a.model),
        specLabel: s(a.specLabel),
        gubunCode: s(a.gubunCode),
        screen: s(a.screen),
        subItem: s(a.subItem),
      };
    }
    // 못 읽은 탭이 있으면 "없음"이 아니라 "모름" — 찾은 기기는 그대로 넘김
    const failed = read.failed.length > 0 || !!read.error;
    log(failed ? `failed_${read.error?.code ?? 'tabs'}` : 'ok', ids.length, Object.keys(byAsset).length, started);
    return { state: failed ? 'failed' : 'ok', byAsset };
  } catch (err) {
    log(`read_${(err as { code?: string } | null)?.code ?? 'unknown'}`, ids.length, 0, started);
    return failedPrintStock();
  }
}
