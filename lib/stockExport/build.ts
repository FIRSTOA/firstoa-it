/**
 * 영업웹 IT 재고 창구 — 응답 재료 만들기(순수, 설계 2026-12-09-it-stock-export S2~S4·§3).
 * import 는 타입·순수 함수만(server-only 아님 — 저장소 밖 시험이 Node 로 바로 돌림).
 *
 * **칸 이름을 적어서 옮겨 담음 — 자산(Asset)·출고 예정 결과(row·ref)를 `...` 로 펼쳐 복사하지 말 것.**
 * 그래야 Asset·ForecastConfirmRef 에 칸이 늘어도(업체명·비고·시리얼 등) 저절로 밖으로 안 나감.
 * 안 보내는 칸(§3-3): history·clientName·endDate·serialNo·location·vendor·purchasePrice·오버홀 상세.
 * 예약일은 reservedAt(날짜 꼴만 'YYYY-MM-DD'), 예약 출처는 reservedVia 로만(2026-12-10).
 * **임대 업체명(clientName — 그 기기를 지금 쓰는 고객, 시트 K칸)은 계속 안 보냄 / 예약 업체명(reservedClient — 예약 창에 적은
 * "어디로 나갈 기기인가")만 보냄**(2026-12-21 설계 S6·G-6 — 두 값을 섞지 말 것).
 */
import { INTERNAL_STOCK_STATUSES } from '@/lib/filters';
import { bucketOf, whatOf } from '@/lib/inventory/assetWhat';
import { splitSpecLabel } from '@/lib/inventory/specLabel';
import { failedEveryTab, isQuotaFailure } from '@/lib/inventory/tabRead';
import type { TabReadFailure } from '@/lib/stocktake';
import { reserveDueFromMarks, reservedAtOf, reservedViaFromMarks } from '@/lib/stockReserve/rules';
import type { ReserveMarkMap } from '@/lib/stockReserve/types';
import { buildStockForecast, countConfirmBands } from '@/lib/stockForecast/forecast';
import { buildIncoming, mergeIncoming, type IncomingConfirmRef } from '@/lib/stockForecast/incoming';
import type { IncomingLoadResult } from '@/lib/stockForecast/incomingLoad';
import type { ForecastConfirmRef } from '@/lib/stockForecast/types';
import type { ForecastLoadResult } from '@/lib/stockForecast/load';
import { CATEGORIES, type Asset } from '@/lib/types';
import type {
  StockExportCore,
  StockExportCounts,
  StockExportDevice,
  StockExportFailedTab,
  StockExportForecast,
  StockExportIncoming,
  StockExportIncomingOk,
  StockExportIncomingRef,
  StockExportRef,
  StockExportSpecParts,
  StockExportSummary,
} from './types';

const PC = new Set(['노트북', '데스크탑']);
const SCREEN_CATS = new Set(['노트북', '모니터', '빔프로젝트']);
const STALE_MS = 10 * 60_000;

const t = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function specPartsOf(label: string): StockExportSpecParts | null {
  if (!label.trim()) return null;
  const p = splitSpecLabel(label);
  if (!p || p.length !== 6) return null;
  return { cpu: p[0], gen: p[1], ram: p[2], ssd: p[3], hdd: p[4], gpu: p[5] };
}

/** 기기 한 줄 — 읽기 창구 devices[] 와 쓰기 창구(예약) 응답 device 가 같이 씀(설계 2026-12-10-it-stock-reserve RS14·C15) */
/** marks = 예약 표식 지도(키 = 자산번호 열쇠). null = 표식을 못 읽음 → 예약된 기기는 reservedVia 'unknown' */
export function deviceOf(a: Asset, marks: ReserveMarkMap | null): StockExportDevice {
  const isPc = PC.has(a.category);
  const label = t(a.specLabel);
  const screen = t(a.screen);
  const reservedFull = t(a.reservedBy); // 표식 비교는 50자로 자르기 전 이름으로
  const reservedBy = reservedFull.slice(0, 50);
  // 예약 업체명·출고예상일 — 거짓말 방지(지금 예약자 ↔ 표식 이름)는 rules.reserveDueFromMarks 한 곳(2026-12-21 S9)
  const dueMark = reserveDueFromMarks(a.assetId, reservedFull, marks);
  return {
    assetId: t(a.assetId),
    category: a.category,
    status: t(a.status),
    bucket: bucketOf(a.category, whatOf(a)),
    gubunCode: isPc ? t(a.gubunCode) : '',
    cpuType: isPc ? t(a.cpuType) : '',
    specTier: isPc ? t(a.spec) : '',
    specLabel: label,
    specParts: isPc ? specPartsOf(a.specLabel) : null,
    brand: t(a.brand),
    model: t(a.model),
    screen: SCREEN_CATS.has(a.category) && screen !== '-' ? screen : '',
    subItem: a.category === '기타주변기기' ? t(a.subItem) : '',
    isNew: a.isNew === true,
    malicious: a.malicious === true,
    reserved: reservedBy !== '',
    reservedBy,
    reservedAt: reservedAtOf(reservedFull, a.reservedAt),
    reservedVia: reservedViaFromMarks(a.assetId, reservedFull, marks),
    reservedClient: dueMark.client,
    reservedDue: dueMark.due,
  };
}

function zero(): StockExportCounts {
  return { total: 0, ready: 0, preparing: 0, reserved: 0 };
}

function add(c: StockExportCounts, d: StockExportDevice) {
  c.total++;
  if (d.status === '상품화완료') c.ready++;
  else c.preparing++;
  if (d.reserved) c.reserved++;
}

function refsOf(list: readonly ForecastConfirmRef[]): StockExportRef[] {
  return list.map((r) => ({ salesId: r.id, deliveryDate: r.deliveryDate, type: r.type, count: r.count, how: r.how }));
}

function ageMinOf(importedAt: string | null, nowMs: number): number | null {
  if (!importedAt) return null;
  const ms = new Date(importedAt).getTime();
  return Number.isNaN(ms) ? null : Math.max(0, Math.floor((nowMs - ms) / 60_000));
}

function forecastOf(assets: readonly Asset[], failedTabs: readonly string[], load: ForecastLoadResult, nowMs: number): StockExportForecast {
  if (!load.ok) return { ok: false, code: load.missingTable ? 'no_table' : 'read_failed' };
  const data = load.data;
  const f = buildStockForecast({ assets, failedCategories: failedTabs, data });
  const bands = countConfirmBands(f.confirms, data.today, data.nextBusinessDay);
  const importMs = data.importedAt ? new Date(data.importedAt).getTime() : NaN;
  const warnings: ('direct_ship_unknown' | 'units_unknown' | 'added_lines_unknown')[] = [];
  if (data.modesFailed) warnings.push('direct_ship_unknown');
  if (!data.unitsReady) warnings.push('units_unknown');
  if (!data.addedLinesKnown) warnings.push('added_lines_unknown');
  return {
    ok: true,
    today: data.today,
    nextBusinessDay: data.nextBusinessDay,
    importedAt: data.importedAt,
    importAgeMin: ageMinOf(data.importedAt, nowMs),
    importStale: Number.isNaN(importMs) || nowMs - importMs > STALE_MS,
    warnings,
    bands: { total: bands.total, today: bands.a, next: bands.b, later: bands.c },
    categories: f.categories.map((c) => ({
      category: c.category,
      stock: c.stock,
      sure: c.sure,
      remaining: c.remaining,
      reserved: c.reserved,
      free: c.free,
      newPending: c.newPending,
      unknown: c.unknown,
      unreadable: c.unreadable === true,
    })),
    rows: f.rows.map((r) => ({
      category: r.category,
      code: r.code,
      stock: r.stock,
      today: r.today,
      next: r.next,
      later: r.later,
      remaining: r.remaining,
      reserved: r.reserved,
      free: r.free,
      newPending: r.newPending,
      confirms: refsOf(r.confirms),
    })),
    unsure: f.unsure.map((u) => ({
      category: u.category,
      label: u.label,
      candidates: u.candidates ? u.candidates.slice() : null,
      count: u.count,
      remaining: u.remaining,
      reserved: u.reserved,
      free: u.free,
      confirms: refsOf(u.confirms),
    })),
    newPending: f.newPending.map((n) => ({
      category: n.category,
      code: n.code,
      label: n.label,
      count: n.count,
      confirms: refsOf(n.confirms),
    })),
    // details(자산번호·업체명·위치 원문)·confirms(업체명) 는 안 옮김
    excluded: f.excluded.map((e) => ({ label: e.label, count: e.count, unit: e.unit })),
  };
}

function incRefsOf(list: readonly IncomingConfirmRef[]): StockExportIncomingRef[] {
  return list.map((r) => ({ salesId: r.id, deliveryDate: r.deliveryDate, type: r.type, count: r.count, when: r.when }));
}

/** 들어올 예정(IN22) — 상자와 같은 buildIncoming·mergeIncoming. 업체명·문서번호·자산번호(details)·excluded 는 안 옮김 */
function incomingOf(assets: readonly Asset[], failedTabs: readonly string[], load: ForecastLoadResult, inc: IncomingLoadResult): StockExportIncoming {
  if (!inc.ok) return { ok: false, code: inc.missingTable ? 'no_table' : 'read_failed' };
  if (!load.ok) return { ok: false, code: 'forecast_unavailable' };
  const f = buildStockForecast({ assets, failedCategories: failedTabs, data: load.data });
  const built = buildIncoming({ assets, failedCategories: failedTabs, data: inc.data, forecastData: load.data });
  const m = mergeIncoming(f, built);
  const warnings: StockExportIncomingOk['warnings'] = [];
  for (const w of built.warnings) {
    if (w.key === 'reports') warnings.push('reports_unknown');
    else if (w.key === 'reportColumns') warnings.push('report_columns_missing');
    else if (w.key === 'modes') warnings.push('modes_unknown');
  }
  return {
    ok: true,
    warnings,
    categories: m.categories.map((c) => ({
      category: c.category,
      incoming: c.incoming,
      unknown: c.incomingUnknown,
      afterIncoming: c.afterIncoming,
      unreadable: c.unreadable === true,
    })),
    rows: m.rows
      .filter((r) => r.incoming > 0)
      .map((r) => ({
        category: r.category,
        code: r.code,
        free: r.free,
        incoming: r.incoming,
        afterIncoming: r.afterIncoming,
        incomingOnly: r.incomingOnly,
        confirms: incRefsOf(r.incomingRefs),
      })),
    unknown: m.categories
      .filter((c) => c.incomingUnknown > 0)
      .map((c) => ({ category: c.category, count: c.incomingUnknown, confirms: incRefsOf(c.incomingUnknownRefs) })),
  };
}

export type BuildStockExportInput = {
  assets: readonly Asset[];
  failed: readonly TabReadFailure[];
  forecast: ForecastLoadResult;
  /** 들어올 예정 자료(incomingLoad.loadIncomingData 결과) */
  incoming: IncomingLoadResult;
  now: number;
  /** 예약 표식 지도 — 못 읽었으면 null */
  marks: ReserveMarkMap | null;
};

export type BuildStockExportResult =
  | { kind: 'ok'; core: StockExportCore }
  | { kind: 'unavailable'; failed: StockExportFailedTab[] };

export function buildStockExport(input: BuildStockExportInput): BuildStockExportResult {
  const failed: StockExportFailedTab[] = input.failed.map((f) => ({ tab: f.tab, status: f.status, quota: isQuotaFailure(f) }));
  if (failedEveryTab(input.failed)) return { kind: 'unavailable', failed };

  const failedTabs = new Set(input.failed.map((f) => f.tab));
  const internal = new Set<string>(INTERNAL_STOCK_STATUSES);

  // 기기 — 품목 순(CATEGORIES) → 시트 줄 순서. 상태는 다시 계산하지 않고 이미 매겨진 값(status)만 봄(S2)
  const devices: StockExportDevice[] = [];
  for (const cat of CATEGORIES) {
    for (const a of input.assets) {
      if (a.category !== cat) continue;
      if (!internal.has(t(a.status))) continue;
      devices.push(deviceOf(a, input.marks));
    }
  }

  const total = zero();
  const byCat = new Map<string, StockExportCounts>();
  for (const c of CATEGORIES) byCat.set(c, zero());
  const byBucket = new Map<string, { category: string; bucket: string; c: StockExportCounts }>();
  for (const d of devices) {
    add(total, d);
    add(byCat.get(d.category)!, d);
    const k = `${d.category}\u0000${d.bucket}`;
    let b = byBucket.get(k);
    if (!b) {
      b = { category: d.category, bucket: d.bucket, c: zero() };
      byBucket.set(k, b);
    }
    add(b.c, d);
  }
  const catIdx = (c: string) => (CATEGORIES as readonly string[]).indexOf(c);
  const summary: StockExportSummary = {
    total: total.total,
    ready: total.ready,
    preparing: total.preparing,
    reserved: total.reserved,
    byCategory: CATEGORIES.map((c) => {
      const n = byCat.get(c)!;
      return { category: c, total: n.total, ready: n.ready, preparing: n.preparing, reserved: n.reserved, unreadable: failedTabs.has(c) };
    }),
    byBucket: Array.from(byBucket.values())
      .sort((x, y) => catIdx(x.category) - catIdx(y.category) || y.c.total - x.c.total || x.bucket.localeCompare(y.bucket))
      .map((b) => ({ category: b.category, bucket: b.bucket, total: b.c.total, ready: b.c.ready, preparing: b.c.preparing, reserved: b.c.reserved })),
  };

  return {
    kind: 'ok',
    core: {
      complete: failed.length === 0,
      failed,
      summary,
      devices,
      forecast: forecastOf(input.assets, Array.from(failedTabs), input.forecast, input.now),
      incoming: incomingOf(input.assets, Array.from(failedTabs), input.forecast, input.incoming),
    },
  };
}
