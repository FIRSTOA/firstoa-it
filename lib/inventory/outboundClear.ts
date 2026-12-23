/**
 * 출고(IT재고 반영)될 때 '새기기'·예약·실재고체크 표시 지우기 — 스위치 + 순수 판정.
 * 설계 docs/tasks/2026-12-15-purchase-info-new-device.md §0 사용자 답 4 · §3-5 · §6(안전장치).
 *
 * 순수(시트·DB 안 읽음, server-only 아님) — IT 재고 리스트 화면(components/InventoryTable.tsx)과
 * 서버(app/shipment-prep/reportActions.ts applyStockUnit)가 같이 읽습니다. 비밀값 없음.
 *
 * ── 지우는 것(§6-1) ──
 *  ⓐ 비고의 `새기기` 토막 하나 — lib/inventory/history.ts stripNewTag(지금 쓰는 비고 칸에 묻어감, 시트 호출 추가 0)
 *  ⓑ 예약자·예약일 — lib/stockReserve/apply.ts applyReservation(action 'release') **한 길**로만(직접 안 씀).
 *  ⓒ `✅ 실재고체크완료` 배지 — **화면에서만**(Supabase 조사 기록은 안 지움, §6-3 · 사용자 답 Q2)
 */
import { historySegments, kstDateOf } from '@/lib/overhaulSpec/judge';
import { inventoryWritesToDb } from '@/lib/inventory/config';
import { RESERVE_CATEGORIES, RESERVE_NO_COLUMN_CATEGORIES } from '@/lib/stockReserve/types';

/**
 * 끄는 스위치(§6-4) — **처음 배포는 둘 다 false**(지금과 글자까지 같은 동작, 시트 호출·지우기 0).
 * 켜는 커밋은 사용자 승인 뒤 따로(1대 시험과 같이). 비상 끄기 = 이 두 줄을 false 로.
 */
/** 비고에서 `새기기` 토막 지우기(되돌릴 수 없음 — 사람이 다시 적어야 함) */
export const OUTBOUND_CLEAR_NEW_TAG = true;
/**
 * 출고되면 그 기기 예약 비우기 — **2026-12-22 켬**(사용자 "확인서에서 출고작업 마처서 임대중으로 바뀔때 예약기록은 지워줘").
 * 영업웹 화면의 그 예약도 같이 사라짐(사용자 답 Q2 — 2026-12-15) → 영업웹에 알림.
 * 쓰는 곳은 앱 DB `it_stock_assets.reserved_by`·`reserved_at`(③ W-C 뒤 — 구글시트 예약 칸은 2026-12-19부터 안 씀).
 * 비상 끄기 = 이 줄 false(이미 풀린 예약은 안 되돌아감 — 사람이 다시 검).
 */
export const OUTBOUND_CLEAR_RESERVATION = true;

/** 나간 기기의 위치 글자 */
export const OUT_LOCATION = '임대중';

/** 예약을 풀 때 쓰는 메모(자산 이력 `예약 풂 · 이름 · IT 화면 · 메모: 출고 반영`) */
export const OUTBOUND_RESERVE_NOTE = '출고 반영';
/** 비고에서 `새기기` 를 뗐을 때 자산 이력에 남기는 메모(값 없음 — 흔적용) */
export const OUTBOUND_NEW_TAG_MEMO = "출고 반영 — 비고 '새기기' 지움";

/**
 * ⓒ `✅ 실재고체크완료` 배지를 보일지(§3-5).
 *  - 조사 기록(scannedAt)이 없으면 → 안 보임(지금과 같음)
 *  - 위치가 `임대중`(나가 있음) → 안 보임
 *  - 비고의 **회수가 아닌 마지막 날짜**(출고 기록)가 조사 날짜(한국)와 같거나 뒤 → 안 보임
 *    (회수돼 돌아온 기기가 출고 전 조사 기록으로 다시 ✅ 되지 않게. 같은 날은 숨기는 쪽 = 안전)
 *  - 그 밖 → 보임(지금과 같음). 조사 시각을 못 읽으면 날짜 판정은 건너뜀(위치 판정만).
 * 날짜 토막 읽기는 lib/overhaulSpec/judge.ts historySegments 한 곳(사본 금지 — CLAUDE.md).
 * 이 판정은 화면 표시만 바꿉니다 — Supabase 조사 기록·비고는 안 건드림(§6-3).
 */
export function showStocktakeCheck(x: { location?: string | null; history?: string | null; scannedAt?: string | null }): boolean {
  if (!String(x.scannedAt ?? '').trim()) return false;
  if (String(x.location ?? '').trim() === OUT_LOCATION) return false;
  const scanned = kstDateOf(x.scannedAt);
  if (!scanned) return true;
  let lastShip = '';
  for (const seg of historySegments(String(x.history ?? ''))) {
    if (seg.recovery) continue;
    if (seg.date > lastShip) lastShip = seg.date;
  }
  if (!lastShip) return true;
  return lastShip < scanned;
}

/**
 * ⓓ `새기기` 표시를 보일지 — 사용자 2026-12-16 "임대중으로 바뀌면 새기기 표시가 사라져야 한다고 / 임대나갔는데 어떻게 새기기가 되".
 * **화면·거르기에서만** 가립니다 — 시트 비고·`deriveIsNew`(status.ts)는 안 건드립니다(위 ⓐ 와 달리 되돌릴 수 있음).
 * ⓐ(OUTBOUND_CLEAR_NEW_TAG)는 **앞으로** 출고되는 기기의 비고만 떼므로, 이미 나가 있던 기기는 이 판정으로 가려집니다.
 *  - 비고 첫 토막이 `새기기` 가 아님(isNew=false) → 안 보임(지금과 같음)
 *  - 위치가 `임대중`(나가 있음) → 안 보임
 *  - 비고에 **회수가 아닌 날짜 토막**(출고 기록)이 하나라도 있음 = 한 번이라도 나갔던 기기 → 안 보임
 *  - 그 밖(한 번도 안 나간 기기) → 보임
 * 날짜 토막 읽기는 lib/overhaulSpec/judge.ts historySegments 한 곳(사본 금지 — CLAUDE.md).
 */
export function showNewTag(x: { isNew?: boolean | null; location?: string | null; history?: string | null }): boolean {
  if (!x.isNew) return false;
  if (String(x.location ?? '').trim() === OUT_LOCATION) return false;
  for (const seg of historySegments(String(x.history ?? ''))) if (!seg.recovery) return false;
  return true;
}

/**
 * ⓑ 이 기기의 예약을 풀어 볼지(시트 호출을 괜히 늘리지 않게 — §7 분당 60회).
 *  - 스위치가 꺼져 있으면 false(= 시트 호출 0)
 *  - 예약자(또는 끊긴 쓰기로 남은 예약일)가 있을 때만
 *  - 예약 칸이 있는 품목만 — **구글시트에 쓸 때만** 기타주변기기를 거름(그 탭에 `예약자`·`예약일` 칸이 없음).
 *    예약 쓰기가 앱 DB 면(③ W-C) `it_stock_assets` 가 품목을 안 가려 **기타주변기기도 풀림**
 *    — `apply.ts` ③ 의 `!toDb &&` 와 **같은 모양**(2026-12-21·2026-12-22). 시트로 되돌리면 이 거절도 저절로 돌아옴.
 */
export function shouldReleaseReservation(x: { category?: string | null; reservedBy?: string | null; reservedAt?: string | null }): boolean {
  if (!OUTBOUND_CLEAR_RESERVATION) return false;
  const category = String(x.category ?? '').trim();
  if (!(RESERVE_CATEGORIES as readonly string[]).includes(category)) return false;
  if (!inventoryWritesToDb('reserve') && RESERVE_NO_COLUMN_CATEGORIES.includes(category)) return false;
  return String(x.reservedBy ?? '').trim() !== '' || String(x.reservedAt ?? '').trim() !== '';
}
