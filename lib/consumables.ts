/**
 * 소모품 가격표 — 앱 DB(it_consumables) 가 원본(2026-12-19, 구글시트 연동 끊음). 읽고 쓰기는 lib/consumablesStore.ts 한 곳.
 * 화면은 금액을 글자("₩ 18,480")로 다루고, 서버가 숫자로 읽어 저장(lib/consumablesFormat.ts). 마진은 저장하지 않고
 * 두 단가로 늘 계산(lib/consumablesMargin.ts) — 화면 item.margin 은 보여 주기용 계산값.
 */
export const CONSUMABLE_FIELDS = [
  'gubun',
  'spec',
  'vendor',
  'purchasePrice',
  'item',
  'model',
  'manufacturer',
  'salePrice',
  'margin',
  'internetPrice',
  'note',
] as const;
export type ConsumableField = (typeof CONSUMABLE_FIELDS)[number];

/** 화면에서 고치는 값 — 칸마다 글자. margin 은 **사람이 마진율 칸을 직접 고쳤을 때만** 적고(아니면 ''), 서버가 그 값으로 판매단가를 다시 계산 */
export type ConsumableInput = {
  gubun: string; // 구분
  spec: string; // 사양
  vendor: string; // 매입처
  purchasePrice: string; // 구매단가
  item: string; // 품목
  model: string; // 모델명
  manufacturer: string; // 제조사
  salePrice: string; // 판매단가
  margin: string; // 마진율(직접 고쳤을 때만 — 안 고쳤으면 '')
  internetPrice: string; // 인터넷가격 "9,900원 (출처)"
  note: string; // 비고(가격 근거)
};

export type ConsumableItem = ConsumableInput & {
  id: string;
  /** DB 가 준 updated_at 글자 그대로 — 저장·삭제 때 같이 보내 그 사이 바뀐 줄을 막음 */
  updatedAt: string;
  /** 지금 두 단가로 계산한 마진율 글자("30.0%") — 보여 주기용, 구매단가가 없거나 0 이면 '' (저장 안 함) */
  marginShown: string;
};

export const BLANK_CONSUMABLE: ConsumableInput = {
  gubun: '',
  spec: '',
  vendor: '',
  purchasePrice: '',
  item: '',
  model: '',
  manufacturer: '',
  salePrice: '',
  margin: '',
  internetPrice: '',
  note: '',
};

/** 목록 줄 → 저장 때 보낼 값(margin 은 '' = 안 고침) */
export function consumableInputOf(item: ConsumableItem): ConsumableInput {
  const out = { ...BLANK_CONSUMABLE };
  for (const key of CONSUMABLE_FIELDS) out[key] = key === 'margin' ? '' : (item[key] ?? '');
  return out;
}

export function filterConsumables(items: ConsumableItem[], searchTerm: string): ConsumableItem[] {
  const term = searchTerm.trim().toLowerCase();
  if (!term) return items;
  return items.filter((c) => {
    const hay = `${c.gubun} ${c.spec} ${c.vendor} ${c.item} ${c.model} ${c.manufacturer} ${c.note}`.toLowerCase();
    return hay.includes(term);
  });
}
