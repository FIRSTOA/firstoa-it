/**
 * 📊 구매·나감 통계 — 순수 계산(설계 2026-12-03-receiving-gubun-stats T3~T10).
 * 같은 열쇠 (품목, 세부구분) 로 구매·나감·지금 내부재고 세 숫자를 한 줄에 묶음(T6).
 *  구매 = 구매입고예정을 입고완료한 날(한국 날짜)이 기간 안 · 렌탈입고예정 완료는 rental 로 따로 · 수리입고는 안 셈
 *  나감 = 자산 이력 '나간 기기 집계'가 만든 이벤트 그대로(buildOutboundEvents)
 *  지금 내부재고 = IT재고 지금 값 중 상품화준비중·상품화완료(기간과 무관), 못 읽은 탭이면 null
 */
import { bucketOf, bucketWithoutFeatures, whatOf } from '@/lib/inventory/assetWhat';
import { kstYmd, type OutboundEvent } from '@/lib/assetOutbound';
import { INTERNAL_STOCK_STATUSES } from '@/lib/filters';
import { buildReceivingLive, receivingDetailOf, unitsOf, type ReceivingDetail } from '@/lib/receivingDetail';
import type { ReceivingEntry } from '@/lib/receiving';
import type { Asset } from '@/lib/types';

export type StatsReceivingEntry = Pick<
  ReceivingEntry,
  'id' | 'kind' | 'status' | 'category' | 'model' | 'screen' | 'specLabel' | 'assetId' | 'quantity' | 'completedAt' | 'vendor'
>;

export type InOutPurchaseItem = { date: string; model: string; assetId: string; vendor: string; kind: 'purchase' | 'rental' };

export type InOutRow = {
  bucket: string;
  purchase: number;
  rental: number;
  out: number;
  /** null = 모름(그 품목 탭을 못 읽었거나 IT재고를 안 읽음) */
  internal: number | null;
  purchaseItems: InOutPurchaseItem[];
  outEvents: OutboundEvent[];
};

export type InOutStats = {
  from: string;
  to: string;
  totals: { purchase: number; rental: number; out: number };
  groups: { category: string; rows: InOutRow[] }[];
  /** 구분을 못 채워 모델명·(미상)으로 묶인 구매 줄이 있는가(IT재고를 못 읽었을 때 주황 띠용) */
  detailFallback: boolean;
};

const CATEGORY_ORDER = ['노트북', '데스크탑', '모니터'];

export function buildInOutStats(input: {
  range: { from: string; to: string };
  receiving: readonly StatsReceivingEntry[];
  outboundEvents: readonly OutboundEvent[];
  inventory?: { assets: readonly Asset[]; failedCategories: readonly string[] };
  gubunOf?: (cat: '노트북' | '데스크탑', label: string) => string;
}): InOutStats {
  const { range, receiving, outboundEvents, inventory, gubunOf } = input;
  const failedCats = new Set(inventory?.failedCategories ?? []);
  const live = inventory
    ? buildReceivingLive(
        inventory.assets,
        receiving.map((r) => r.assetId).filter(Boolean),
      )
    : undefined;

  type Acc = { category: string; row: InOutRow };
  const map = new Map<string, Acc>();
  const rowOf = (category: string, bucket: string): InOutRow => {
    const key = `${category}\u0000${bucket}`;
    let acc = map.get(key);
    if (!acc) {
      acc = { category, row: { bucket, purchase: 0, rental: 0, out: 0, internal: null, purchaseItems: [], outEvents: [] } };
      map.set(key, acc);
    }
    return acc.row;
  };

  const totals = { purchase: 0, rental: 0, out: 0 };
  let detailFallback = false;

  for (const e of receiving) {
    if (e.status !== '입고완료') continue;
    const type = e.kind === '구매입고예정' ? 'purchase' : e.kind === '렌탈입고예정' ? 'rental' : null;
    if (!type) continue;
    const date = e.completedAt ? kstYmd(e.completedAt) : '';
    if (!date || date < range.from || date > range.to) continue;
    const detail: ReceivingDetail = receivingDetailOf(e, live, gubunOf);
    if (detail.from === 'model' || detail.from === 'none') {
      if (e.category === '노트북' || e.category === '데스크탑' || e.category === '모니터') detailFallback = true;
    }
    const row = rowOf(e.category, detail.bucket);
    const n = unitsOf(e);
    row[type] += n;
    totals[type] += n;
    row.purchaseItems.push({ date, model: e.model, assetId: e.assetId, vendor: e.vendor, kind: type });
  }

  for (const ev of outboundEvents) {
    // 모니터는 부가기능(커브드·높이조절…)을 뗀 인치로 묶음 — 입고 대장엔 부가기능 칸이 없어
    // 안 그러면 같은 인치가 "27인치"(입고)와 "27인치 높이조절"(나감·내부재고) 두 줄로 갈라짐.
    const row = rowOf(ev.category, bucketWithoutFeatures(ev.category, bucketOf(ev.category, ev.what)));
    row.out += 1;
    row.outEvents.push(ev);
    totals.out += 1;
  }

  if (inventory) {
    const internal = new Set(INTERNAL_STOCK_STATUSES);
    const counts = new Map<string, number>();
    for (const a of inventory.assets) {
      if (!internal.has(a.status)) continue;
      const key = `${a.category}\u0000${bucketWithoutFeatures(a.category, bucketOf(a.category, whatOf(a)))}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const [key, n] of counts) {
      const [category, bucket] = key.split('\u0000');
      if (failedCats.has(category)) continue;
      rowOf(category, bucket).internal = n;
    }
    // 읽은 탭의 줄은 내부재고가 없어도 0 으로(모름이 아님)
    for (const acc of map.values()) {
      if (!failedCats.has(acc.category) && acc.row.internal === null) acc.row.internal = 0;
    }
  }

  const rank = (c: string) => {
    const i = CATEGORY_ORDER.indexOf(c);
    return i < 0 ? CATEGORY_ORDER.length : i;
  };
  const byCat = new Map<string, InOutRow[]>();
  for (const acc of map.values()) {
    const arr = byCat.get(acc.category) ?? [];
    arr.push(acc.row);
    byCat.set(acc.category, arr);
  }
  const groups = [...byCat.entries()]
    .map(([category, rows]) => {
      for (const r of rows) {
        r.purchaseItems.sort((a, b) => (a.date === b.date ? a.assetId.localeCompare(b.assetId) : b.date.localeCompare(a.date)));
      }
      rows.sort((a, b) => {
        const sa = a.purchase + a.rental + a.out + (a.internal ?? 0);
        const sb = b.purchase + b.rental + b.out + (b.internal ?? 0);
        return sb - sa || a.bucket.localeCompare(b.bucket, 'ko');
      });
      return { category, rows };
    })
    .sort((a, b) => rank(a.category) - rank(b.category) || a.category.localeCompare(b.category, 'ko'));

  return { from: range.from, to: range.to, totals, groups, detailFallback };
}
