/**
 * 소모품 가격표 — 구글시트 "소모품구매판매" 탭을 그대로 읽고 씁니다(재고 시트와 동일한
 * 패턴). 가격 관련 값은 시트에 "₩ 14,520" 같은 모양으로 보여서, 화면은 숫자로 파싱하지 않고
 * 보이는 글자 그대로 다룹니다(시트에 쓸 때 숫자로 바꿀지는 lib/inventory/consumablesCellPlan.ts 가 정함).
 */
import { CONSUMABLE_FIELDS, computeMarginPercent, type ConsumableField } from './inventory/consumablesCellPlan';

export { CONSUMABLE_FIELDS, computeMarginPercent, type ConsumableField };

/** 화면에서 고치는 값 — 칸마다 시트에 보이는 글자 */
export type ConsumableInput = {
  gubun: string; // 구분
  spec: string; // 사양
  vendor: string; // 매입처
  purchasePrice: string; // 구매단가
  item: string; // 품목
  model: string; // 모델명
  manufacturer: string; // 제조사
  salePrice: string; // 판매단가
  margin: string; // 마진(구매·판매단가로 자동 계산 — 직접 안 고침)
  internetPrice: string; // 인터넷가격
  note: string; // 비고(가격 근거 — "12/5 대표님 측정" 등). 시트 머리줄에 '비고' 칸이 있어야 씀
};

export type ConsumableItem = ConsumableInput & {
  rowNumber: number; // 시트 상의 실제 1-based 행 번호. 수정/삭제 때 before(열 때 값)와 같이 보내 그 줄을 다시 확인
  /** 그 줄에서 시트 수식인 칸 — 화면은 읽기 전용(마진이 수식이면 시트가 계산) */
  formulaFields: ConsumableField[];
};

/** 목록 읽기 결과 — 비고 칸(머리줄 '비고')이 시트에 있는지, 머리줄이 몇 행인지(안내 문구용) */
export type ConsumablesRead = {
  items: ConsumableItem[];
  noteColumn: boolean;
  headerRow: number;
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

/** 목록 줄 → 저장 때 보낼 값(before·새 값 둘 다 이 모양) */
export function consumableInputOf(item: ConsumableItem): ConsumableInput {
  const out = { ...BLANK_CONSUMABLE };
  for (const key of CONSUMABLE_FIELDS) out[key] = item[key] ?? '';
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
