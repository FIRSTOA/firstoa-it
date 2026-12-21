/**
 * 예약 표식 줄 → 화면의 업체명·출고예상일(ReserveDueMark) 붙이기 — 순수.
 *
 * ★ 낡은 값이 안 보이게(설계 §6-2): **지금 예약자**가 비어 있으면 붙이지 않고, 표식의 이름(by_name)이 지금 예약자와
 *   다르면(사람이 예약자를 바꿈·다른 이름으로 다시 걺) 표식 값은 **없는 것처럼**(빈 글자) — 지우지는 않음.
 *   지금 예약자 = `Asset.reservedBy`(앱 DB `it_stock_assets.reserved_by` 가 원본, 옛 줄은 담기로 시트에서 들어온 값) — 2026-12-21.
 *   이름 비교는 `rules.markNameMatches` 한 곳(영업웹 창구 `reserveDueFromMarks` 와 같은 규칙 — 사본 금지).
 * 예약 줄에는 늘 ReserveDueMark 를 붙임(값이 비면 화면이 `—` 로 보여 주고 ✎ 로 채울 수 있게).
 */
import type { Asset, ReserveDueMark } from '@/lib/types';
import { dueStateOf } from './due';
import { assetKeyOf, markNameMatches } from './rules';

/** 표식 줄에서 화면에 필요한 칸만(store.readDueMarks 가 채움) */
export type DueMarkRow = {
  byName: string;
  clientName: string;
  dueDate: string;
  dueBy: string;
  dueAt: string;
  updatedAt: string;
};
export type DueMarkMap = ReadonlyMap<string, DueMarkRow>;

export function reserveExtraOf(reservedBy: string, row: DueMarkRow | undefined, today: string): ReserveDueMark | null {
  const by = String(reservedBy ?? '').trim();
  if (!by) return null;
  const sameName = !!row && markNameMatches(by, row.byName);
  const client = sameName ? row.clientName : '';
  const due = sameName ? row.dueDate : '';
  const st = dueStateOf(due, today);
  return {
    client,
    due,
    state: st.state,
    days: st.days,
    by: sameName ? row.dueBy : '',
    at: sameName ? row.dueAt : '',
    // 고치기의 "그 사이 바뀌었나" 비교용 — 표식 줄이 있으면(이름이 달라도) 그 줄의 updated_at, 없으면 ''
    seenUpdatedAt: row ? row.updatedAt : '',
  };
}

/** 예약 줄에만 붙인 새 배열(붙일 게 없으면 받은 배열 그대로) */
export function attachReserveDue(items: Asset[], map: DueMarkMap, today: string): Asset[] {
  let any = false;
  const out = items.map((it) => {
    const mark = reserveExtraOf(it.reservedBy ?? '', map.get(assetKeyOf(it.assetId)), today);
    if (!mark) return it;
    any = true;
    return { ...it, reserveDue: mark };
  });
  return any ? out : items;
}
