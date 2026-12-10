/**
 * 아직 안 나간 영업 확인서에 IT가 배정한 기기 지도 (순수, 설계 docs/tasks/2026-12-10-it-stock-reserve.md RS5).
 * 확인서 상태 판단은 forecast.ts classifyConfirm 그대로(import 만 — forecast.ts 는 안 고침):
 *   숫자에 셈(count) 또는 목록만(ex)의 past·noDate·hold·deletedTouched 인 확인서의 ④ 기기 칸 자산번호.
 *   직송·상대방이 감·완료 보고 보냄·출고·취소·판매 등은 안 넣음(우리 창고 기기가 그 확인서로 안 나가거나 이미 나감).
 * 영업웹 걸기에서만 씀(IT 화면 예약엔 이 검사 없음). 같은 기기가 여러 확인서에 배정됐으면 납품일 빠른 순으로 모두.
 */
import { classifyConfirm } from '@/lib/stockForecast/forecast';
import type { ForecastData } from '@/lib/stockForecast/types';
import { assetKeyOf } from './rules';
import type { ReserveAssignmentRef } from './types';

const OPEN_EX_KEYS: readonly string[] = ['past', 'noDate', 'hold', 'deletedTouched'];

export type OpenAssignments = {
  /** 자산번호 열쇠(assetKeyOf) → 배정한 확인서(납품일 빠른 순, 날짜 없음은 뒤) */
  map: Map<string, ReserveAssignmentRef[]>;
  /** ④ 기기 칸을 다 읽었나 — false 면 배정을 다 모름(warnings 'assignment_unknown') */
  complete: boolean;
};

export function openAssignments(data: ForecastData): OpenAssignments {
  const map = new Map<string, ReserveAssignmentRef[]>();
  for (const c of data.confirms) {
    const cls = classifyConfirm(c, data.today);
    const open = cls.kind === 'count' || (cls.kind === 'ex' && OPEN_EX_KEYS.includes(cls.key));
    if (!open) continue;
    const salesId = String(c.id ?? '').trim();
    if (!salesId) continue;
    const ref: ReserveAssignmentRef = { salesId, deliveryDate: c.deliveryDate ?? null };
    for (const line of c.lines) {
      for (const slot of line.slots) {
        const key = assetKeyOf(slot.assetId);
        if (!key) continue;
        const list = map.get(key) ?? [];
        if (!list.some((r) => r.salesId === salesId)) list.push(ref);
        map.set(key, list);
      }
    }
  }
  for (const list of map.values()) {
    list.sort(
      (a, b) =>
        (a.deliveryDate ?? '9999-99-99').localeCompare(b.deliveryDate ?? '9999-99-99') || a.salesId.localeCompare(b.salesId),
    );
  }
  return { map, complete: data.unitsReady && data.addedLinesKnown };
}
