import 'server-only';

/**
 * IT 운영 보고서 — 개선 제안 금액에 쓸 기존 가격표 읽기(**읽기만**). 지금 앱에 있는 가격표는 소모품 가격표(구글시트 '소모품구매판매') 하나뿐 —
 * PC 예방점검·백업 점검 같은 서비스 상품의 단가표는 없어 그런 상품은 '별도 견적'이 기본(금액을 지어내지 않음).
 * - 품목 이름과 **판매단가만** 보냄(구매단가·매입처·마진·비고는 고객에게 나가는 보고서와 상관없고 새면 안 됨).
 * - 시트 읽기 한도 때문에 편집 창에서 [가격표에서 고르기]를 눌렀을 때와, 새로 고른 금액을 저장할 때만 한 번씩 읽음.
 */
import { isConsumablesSheetConfigured, listConsumablesFromSheet } from '@/lib/inventory/consumablesSheet';
import { priceNameOf, wonOf } from './sections';
import type { OpsPriceItem, OpsPriceListResult } from './types';

const FAIL = '소모품 가격표를 못 읽었어요 — 잠시 뒤 다시 하거나 별도 견적으로 두세요';

export async function loadPriceList(): Promise<OpsPriceListResult> {
  if (!isConsumablesSheetConfigured()) return { ok: false, error: '소모품 가격표가 연결돼 있지 않아요 — 별도 견적으로 두거나 사유와 함께 직접 적어 주세요' };
  try {
    const { items } = await listConsumablesFromSheet();
    const out: OpsPriceItem[] = [];
    for (const x of items) {
      const price = wonOf(x.salePrice);
      const name = priceNameOf([x.gubun, x.item, x.manufacturer, x.model, x.spec]);
      if (price && name && !out.some((y) => y.name === name && y.price === price)) out.push({ name, price });
    }
    return { ok: true, items: out };
  } catch {
    console.warn('[ops-report] price list 읽기 실패');
    return { ok: false, error: FAIL };
  }
}
