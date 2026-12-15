import 'server-only';

/**
 * 외부AS이관 — 업체 없는 지역: works 임대리스트에서 IT 거래처 줄을 만드는 곳(읽기만, 쓰기 0).
 * 설계 docs/tasks/2026-12-14-external-as-vendors.md G7·G8·G9·G10 · ③-0 점검.
 *  - works assets 를 lib/works/client.ts fetchWorksAssetsForGap 한 번(임대종료 아닌 줄 + 품목 고정 패턴, 필요한 칸만, 1000줄씩, 한 장 8초·전체 25초).
 *  - rentalItemToCategory 로 데스크탑·노트북·모니터만 → 거래처 × 시·도로 묶음(열쇠 = vendorCodeKey 또는 nameKey — **열쇠·코드는 이 파일 밖으로 안 나감**).
 *  - 브라우저로 가는 줄(GapCustomer)은 칸 이름을 적어 옮겨 담음(펼치기 금지) — 연락처·키맨·주소·자산번호·S/N·금액·코드 없음. 주소는 시·도·시·군 판정에만.
 *  - works 실패면 실패를 그대로 돌려줌 — 임대리스트 사본(it_rental_list)으로 대신하지 않음(시군·주소가 없어 숫자가 틀림, G10). 서버 캐시 없음.
 *  - 로그 '[external-as]' + code·건수·ms 만(거래처명·주소·위탁 글 없음).
 */
import { nameKey, vendorCodeKey } from '@/lib/contracts/nameKey';
import { maskPhones } from '@/lib/itas/rules';
import { rentalItemToCategory } from '@/lib/rentals/spec';
import { WorksGapReadError, fetchWorksAssetsForGap, isWorksConfigured } from '@/lib/works/client';
import type { GapCityCount, GapCustomer, GapDiagCount, GapDiagFill, GapDiagReport, GapLoadResult, GapSite } from './gap';
import { PROVINCES, UNKNOWN_CITY, UNKNOWN_PROVINCE, cityOf, provinceOf, type ProvinceOrUnknown } from './region';

/** 품목(item_category) 글자 조각 — 고정 값(사람이 넣는 값 없음). ③-0 점검 결과로 확정(설계 G8) */
export const GAP_ITEM_PATTERNS: readonly string[] = ['노트북', '맥북', '데스크', '본체', '조립PC', '미니PC', '모니터'];

/** 읽는 칸(G8 목록 그대로 13칸) */
const GAP_COL_LIST = [
  'id',
  'name',
  'ecount_code',
  'sales_location',
  'item_category',
  'model_name',
  'rental_status',
  'province',
  'city_district',
  'address_raw',
  'delivery_address_basic',
  'maintenance_company',
  'manager',
] as const;
const GAP_COLS = GAP_COL_LIST.join(',');
/** 점검에서만 있는지 보는 칸(IT여부) */
const IT_FLAG_COL = 'is_it_asset';

const PAGE_TIMEOUT_MS = 8_000;
const TOTAL_TIMEOUT_MS = 25_000;

const MAX_CITIES = 5;
const MAX_SITES = 10;
const MAX_NOTES = 3;
const NOTE_MAX = 40;

type GapWorksRow = {
  id: number | null;
  name: unknown;
  ecount_code: unknown;
  sales_location: unknown;
  item_category: unknown;
  model_name: unknown;
  rental_status: unknown;
  province: unknown;
  city_district: unknown;
  address_raw: unknown;
  delivery_address_basic: unknown;
  maintenance_company: unknown;
  manager: unknown;
};

type ItCategory = 'desktop' | 'laptop' | 'monitor';

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/g;

/** 글 정리 — 제어 문자 → 공백, 여러 칸 → 한 칸, 앞뒤 자름, max 자까지 */
function clean(v: unknown, max = 200): string {
  if (v === null || v === undefined) return '';
  return String(v).replace(CONTROL, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function categoryOf(item: string, model: string): ItCategory | null {
  const c = rentalItemToCategory(item, model);
  return c === '데스크탑' ? 'desktop' : c === '노트북' ? 'laptop' : c === '모니터' ? 'monitor' : null;
}

/** 품목 글자가 우리 거르기 패턴에 걸리는지(서버 ilike 와 같은 뜻 — 대소문자 무시 포함) */
function matchesPattern(item: string): boolean {
  const t = item.toUpperCase();
  return GAP_ITEM_PATTERNS.some((p) => t.includes(p.toUpperCase()));
}

/** 주소 → 시·군(시·도 낱말로 시작할 때만 — "충남 천안시 …" → "천안") */
function cityFromAddress(address: string): string {
  const s = address.replace(/^[[(（【]\s*[\d-]{3,7}\s*[\])）】]\s*/, '').replace(/^\d{5}(?:-\d{1,3})?\s+/, '').trim();
  const first = s.split(/\s+/)[0] ?? '';
  if (!first || provinceOf(first) === UNKNOWN_PROVINCE) return '';
  return cityOf(s);
}

function addressOf(r: GapWorksRow): string {
  return clean(r.address_raw, 300) || clean(r.delivery_address_basic, 300);
}

function bump(m: Map<string, number>, k: string, n = 1): void {
  m.set(k, (m.get(k) ?? 0) + n);
}

/** 많은 순(같으면 먼저 본 것) 위에서 limit 개 */
function topKeys(m: Map<string, number>, limit: number): [string, number][] {
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
}

type CityAcc = { desktop: number; laptop: number; monitor: number };

type Acc = {
  province: ProvinceOrUnknown;
  names: Map<string, number>;
  /** 시·군별 데스크탑·노트북·모니터(못 읽은 기기는 UNKNOWN_CITY) */
  cities: Map<string, CityAcc>;
  sites: Map<string, number>;
  managers: Map<string, number>;
  notes: Map<string, number>;
  desktop: number;
  laptop: number;
  monitor: number;
};

/**
 * works 줄 → 거래처 × 시·도 묶음(G7). 거래처 열쇠 = vendorCodeKey(있으면) → 같은 이름(nameKey)에 코드가 하나뿐이면 그 코드 → nameKey.
 * 열쇠는 이 함수 안에서만 — 나가는 줄의 key 는 차례 번호('g1'…, IT 대수 많은 순).
 */
function groupCustomers(rows: readonly GapWorksRow[]): { customers: GapCustomer[]; itRows: number } {
  type Prepared = { row: GapWorksRow; cat: ItCategory; code: string; nk: string };
  const prepared: Prepared[] = [];
  const codesByName = new Map<string, Set<string>>();
  for (const row of rows) {
    const cat = categoryOf(clean(row.item_category), clean(row.model_name));
    if (!cat) continue;
    const code = vendorCodeKey(clean(row.ecount_code, 60));
    const nk = nameKey(clean(row.name, 120));
    prepared.push({ row, cat, code, nk });
    if (code && nk) {
      const set = codesByName.get(nk) ?? new Set<string>();
      set.add(code);
      codesByName.set(nk, set);
    }
  }

  const groups = new Map<string, Acc>();
  for (const { row, cat, code, nk } of prepared) {
    let vendorId: string;
    if (code) vendorId = `c:${code}`;
    else {
      const codes = nk ? codesByName.get(nk) : undefined;
      vendorId = codes && codes.size === 1 ? `c:${[...codes][0]}` : `n:${nk}`;
    }
    const address = addressOf(row);
    const province = provinceOf(clean(row.province, 60), address);
    const gk = `${vendorId}|${province}`;
    let g = groups.get(gk);
    if (!g) {
      g = { province, names: new Map(), cities: new Map(), sites: new Map(), managers: new Map(), notes: new Map(), desktop: 0, laptop: 0, monitor: 0 };
      groups.set(gk, g);
    }
    g[cat]++;
    const name = clean(row.name, 60);
    if (name) bump(g.names, name);
    const city = (cityOf(clean(row.city_district, 60)) || cityFromAddress(address)).slice(0, 20) || UNKNOWN_CITY;
    const ca = g.cities.get(city) ?? { desktop: 0, laptop: 0, monitor: 0 };
    ca[cat]++;
    g.cities.set(city, ca);
    bump(g.sites, maskPhones(clean(row.sales_location, 40)) || '(현장 이름 없음)');
    const manager = clean(row.manager, 20);
    if (manager) bump(g.managers, manager);
    const note = maskPhones(clean(row.maintenance_company, 300)).slice(0, NOTE_MAX).trim();
    if (note) bump(g.notes, note);
  }

  const list = [...groups.values()].map((g) => {
    const sites: GapSite[] = topKeys(g.sites, MAX_SITES).map(([name, count]) => ({ name, count }));
    // 시·군별 대수 — 많은 순(같으면 먼저 본 것), 시·군 모름은 맨 아래. 한 시·도 안이라 많아야 수십 개
    const cityCounts: GapCityCount[] = [...g.cities.entries()]
      .map(([city, n]) => ({ city, desktop: n.desktop, laptop: n.laptop, monitor: n.monitor }))
      .sort(
        (a, b) =>
          Number(a.city === UNKNOWN_CITY) - Number(b.city === UNKNOWN_CITY) ||
          b.desktop + b.laptop + b.monitor - (a.desktop + a.laptop + a.monitor),
      );
    return {
      name: topKeys(g.names, 1)[0]?.[0] ?? '(거래처 이름 없음)',
      province: g.province,
      cities: cityCounts.filter((x) => x.city !== UNKNOWN_CITY).slice(0, MAX_CITIES).map((x) => x.city),
      cityCounts,
      sites,
      desktop: g.desktop,
      laptop: g.laptop,
      monitor: g.monitor,
      manager: topKeys(g.managers, 1)[0]?.[0] ?? '',
      notes: topKeys(g.notes, MAX_NOTES).map(([n]) => n),
    };
  });
  list.sort((a, b) => b.desktop + b.laptop + b.monitor - (a.desktop + a.laptop + a.monitor) || a.name.localeCompare(b.name, 'ko'));

  // 칸 이름을 적어 옮겨 담음(펼치기 금지 — 칸이 늘어도 저절로 안 나가게)
  const customers: GapCustomer[] = list.map((c, i) => ({
    key: `g${i + 1}`,
    name: c.name,
    province: c.province,
    cities: c.cities,
    cityCounts: c.cityCounts.map((x) => ({ city: x.city, desktop: x.desktop, laptop: x.laptop, monitor: x.monitor })),
    sites: c.sites,
    desktop: c.desktop,
    laptop: c.laptop,
    monitor: c.monitor,
    manager: c.manager,
    notes: c.notes,
  }));
  return { customers, itRows: prepared.length };
}

const FAIL_TEXT: Record<string, string> = {
  works_config: '임대리스트(works) 접속 설정이 없어요 — 개발 담당에게 알려 주세요.',
  works_column: '임대리스트 칸 이름이 달라요 — 개발 담당에게 알려 주세요.',
  works_query: '임대리스트를 읽는 조건이 맞지 않아요 — 개발 담당에게 알려 주세요.',
  works_timeout: '임대리스트를 읽는 데 너무 오래 걸렸어요 — 잠시 뒤 [다시 읽기]를 눌러 주세요.',
  works_http: '임대리스트를 못 읽었어요 — 잠시 뒤 [다시 읽기]를 눌러 주세요.',
  works_shape: '임대리스트 응답 모양이 이상해요 — 잠시 뒤 [다시 읽기]를 눌러 주세요.',
  works_too_many: '임대리스트 줄이 너무 많아 끝까지 못 읽었어요 — 개발 담당에게 알려 주세요.',
  internal: '임대리스트를 정리하다 오류가 났어요 — 잠시 뒤 [다시 읽기]를 눌러 주세요.',
};

export function gapFailText(code: string): string {
  return FAIL_TEXT[code] ?? FAIL_TEXT.internal;
}

function codeOf(e: unknown): string {
  return e instanceof WorksGapReadError ? e.code : 'internal';
}

async function readGapRows(totalTimeoutMs: number): Promise<GapWorksRow[]> {
  return fetchWorksAssetsForGap<GapWorksRow>(GAP_COLS, {
    itemIlike: GAP_ITEM_PATTERNS,
    activeOnly: true,
    pageTimeoutMs: PAGE_TIMEOUT_MS,
    totalTimeoutMs,
  });
}

/** 업체 없는 지역 탭 — 탭 처음 열 때·[다시 읽기] 때만(자동 새로 고침 없음, 서버 캐시 없음) */
export async function loadGapCustomers(): Promise<GapLoadResult> {
  const t0 = Date.now();
  if (!isWorksConfigured()) {
    console.warn('[external-as] gap works_config');
    return { ok: false, code: 'works_config', error: gapFailText('works_config') };
  }
  let rows: GapWorksRow[];
  try {
    rows = await readGapRows(TOTAL_TIMEOUT_MS);
  } catch (e) {
    const code = codeOf(e);
    const status = e instanceof WorksGapReadError && e.status !== null ? ` http=${e.status}` : '';
    console.warn(`[external-as] gap ${code}${status} ms=${Date.now() - t0}`); // err.message 는 안 남김
    return { ok: false, code, error: gapFailText(code) };
  }
  try {
    const { customers, itRows } = groupCustomers(rows);
    console.warn(`[external-as] gap ok rows=${rows.length} it=${itRows} customers=${customers.length} ms=${Date.now() - t0}`);
    return { ok: true, customers, readAt: new Date().toISOString(), truncated: false };
  } catch {
    console.warn(`[external-as] gap internal ms=${Date.now() - t0}`);
    return { ok: false, code: 'internal', error: gapFailText('internal') };
  }
}

// ───────── ③-0 [임대리스트 칸 점검] — 숫자·분류 글만 ─────────

/** 분류 글 라벨 — 빈칸 '(빈칸)', 숫자 5자리 이상·max 넘는 글은 '(그 밖 글)'(이름·주소가 섞인 칸이 그대로 안 나가게) */
function diagLabel(v: unknown, max: number): string {
  const s = clean(v, 500);
  if (!s) return '(빈칸)';
  if (s.length > max || /\d{5,}/.test(s)) return '(그 밖 글)';
  return maskPhones(s);
}

/** 많은 순 limit 개 + 나머지는 '(그 밖 n종)' 한 줄 */
function countList(m: Map<string, number>, limit: number): GapDiagCount[] {
  const all = [...m.entries()].sort((a, b) => b[1] - a[1]);
  const out = all.slice(0, limit).map(([label, count]) => ({ label, count }));
  const rest = all.slice(limit);
  if (rest.length) out.push({ label: `(그 밖 ${rest.length}종)`, count: rest.reduce((s, [, n]) => s + n, 0) });
  return out;
}

const filled = (v: unknown): boolean => clean(v) !== '';

function isTruthyFlag(v: unknown): boolean {
  if (v === true) return true;
  if (typeof v === 'number') return v === 1;
  return typeof v === 'string' && /^(y|yes|true|t|1|it|o|예|○)$/i.test(v.trim());
}

/**
 * 사람이 누를 때만(⋯ [임대리스트 칸 점검]) — 칸마다 1줄로 있는지 · 임대 중 줄 품목 글자별 수 · IT여부 글자별 수 · 우리 패턴 줄의 시/도 글자별 수·채움 비율.
 * 거래처명·주소·위탁 글·코드 값은 안 돌려줌(시/도·품목·IT여부는 분류 글이라 보임 — 숫자 섞이거나 긴 글은 '(그 밖 글)'). 쓰기 0. 전체 25초 안.
 */
export async function diagGapSource(): Promise<GapDiagReport> {
  const t0 = Date.now();
  const deadline = t0 + TOTAL_TIMEOUT_MS;
  const report: GapDiagReport = {
    readAt: new Date().toISOString(),
    ms: 0,
    configured: isWorksConfigured(),
    columns: [],
    active: null,
    it: null,
    errors: [],
  };
  const finish = (): GapDiagReport => {
    report.ms = Date.now() - t0;
    console.warn(
      `[external-as] gap diag cols=${report.columns.filter((c) => c.ok === true).length}/${report.columns.length} active=${report.active?.rows ?? '-'} it=${report.it?.rows ?? '-'} errors=${report.errors.map((e) => `${e.step}:${e.code}`).join(',') || '-'} ms=${report.ms}`,
    );
    return report;
  };
  if (!report.configured) {
    report.errors.push({ step: 'columns', code: 'works_config' });
    return finish();
  }

  // 1. 칸마다 1줄(거르기 없이 — 칸 하나가 없어도 다른 칸 결과가 보이게)
  const cols: string[] = [...GAP_COL_LIST, IT_FLAG_COL];
  report.columns = await Promise.all(
    cols.map(async (name): Promise<GapDiagReport['columns'][number]> => {
      try {
        await fetchWorksAssetsForGap<unknown>(name, { itemIlike: null, activeOnly: false, maxRows: 1, pageTimeoutMs: PAGE_TIMEOUT_MS, totalTimeoutMs: PAGE_TIMEOUT_MS });
        return { name, ok: true };
      } catch (e) {
        const code = codeOf(e);
        return code === 'works_column' ? { name, ok: false } : { name, ok: null, code };
      }
    }),
  );
  const has = (c: string): boolean => report.columns.some((x) => x.name === c && x.ok === true);
  const unchecked = report.columns.find((c) => c.ok === null);
  if (unchecked) report.errors.push({ step: 'columns', code: unchecked.code ?? 'internal' });
  if (!has('rental_status') || !has('item_category')) {
    // 임대 중·품목을 못 거르면 아래 두 읽기는 뜻이 없음
    if (!report.errors.some((e) => e.step === 'columns')) report.errors.push({ step: 'columns', code: 'works_column' });
    return finish();
  }
  const left = (): number => Math.max(1_000, deadline - Date.now());

  // 2·3 같이 — 2 = 임대 중 전체(품목 거르기 전, 작은 칸만) / 3 = 화면이 실제로 쓰는 읽기와 같은 조건
  const activeCols = ['item_category', 'model_name', IT_FLAG_COL].filter(has);
  const itCols = GAP_COL_LIST.filter(has);
  const [activeRes, itRes] = await Promise.allSettled([
    fetchWorksAssetsForGap<Record<string, unknown>>(activeCols.join(','), { itemIlike: null, activeOnly: true, pageTimeoutMs: PAGE_TIMEOUT_MS, totalTimeoutMs: left() }),
    fetchWorksAssetsForGap<GapWorksRow>(itCols.join(','), { itemIlike: GAP_ITEM_PATTERNS, activeOnly: true, pageTimeoutMs: PAGE_TIMEOUT_MS, totalTimeoutMs: left() }),
  ]);

  if (activeRes.status === 'fulfilled') {
    const rows = activeRes.value;
    const items = new Map<string, number>();
    const itemMeta = new Map<string, { pattern: boolean; category: string }>();
    const flags = new Map<string, number>();
    let missedByPattern = 0;
    let itFlagNotPattern = 0;
    const hasFlag = has(IT_FLAG_COL);
    for (const r of rows) {
      const item = clean(r.item_category);
      const pattern = matchesPattern(item);
      const label = diagLabel(r.item_category, 20);
      bump(items, label);
      if (!itemMeta.has(label)) itemMeta.set(label, { pattern, category: label === '(그 밖 글)' ? '' : rentalItemToCategory(item) });
      if (!pattern && categoryOf(item, clean(r.model_name))) missedByPattern++;
      if (hasFlag) {
        const v = r[IT_FLAG_COL];
        bump(flags, v === null || v === undefined || v === '' ? '(빈칸)' : diagLabel(String(v), 10));
        if (isTruthyFlag(v) && !pattern) itFlagNotPattern++;
      }
    }
    report.active = {
      rows: rows.length,
      items: countList(items, 60).map((c) => ({ ...c, pattern: itemMeta.get(c.label)?.pattern ?? false, category: itemMeta.get(c.label)?.category ?? '' })),
      missedByPattern,
      itFlag: hasFlag ? countList(flags, 20) : null,
      itFlagNotPattern: hasFlag ? itFlagNotPattern : null,
    };
  } else {
    report.errors.push({ step: 'active', code: codeOf(activeRes.reason) });
  }

  if (itRes.status === 'fulfilled') {
    const rows = itRes.value;
    const fill = (): GapDiagFill => ({ filled: 0, total: 0 });
    const f = {
      province: fill(),
      cityDistrict: fill(),
      addressRaw: fill(),
      deliveryAddress: fill(),
      maintenance: fill(),
      manager: fill(),
      ecountCode: fill(),
    };
    const provinceRaw = new Map<string, number>();
    const provinceNorm = new Map<string, number>();
    let desktop = 0;
    let laptop = 0;
    let monitor = 0;
    let other = 0;
    let provinceFromAddress = 0;
    for (const r of rows) {
      const cat = categoryOf(clean(r.item_category), clean(r.model_name));
      if (!cat) {
        other++;
        continue;
      }
      if (cat === 'desktop') desktop++;
      else if (cat === 'laptop') laptop++;
      else monitor++;
      // 채움 비율·시/도 셈은 화면에 쓰는 줄(데스크탑·노트북·모니터)만
      const mark = (k: keyof typeof f, ok: boolean) => {
        f[k].total++;
        if (ok) f[k].filled++;
      };
      mark('province', filled(r.province));
      mark('cityDistrict', filled(r.city_district));
      mark('addressRaw', filled(r.address_raw));
      mark('deliveryAddress', filled(r.delivery_address_basic));
      mark('maintenance', filled(r.maintenance_company));
      mark('manager', filled(r.manager));
      mark('ecountCode', vendorCodeKey(clean(r.ecount_code, 60)) !== '');
      bump(provinceRaw, diagLabel(r.province, 15));
      const raw = clean(r.province, 60);
      const p = provinceOf(raw, addressOf(r));
      bump(provinceNorm, p);
      if (provinceOf(raw) === UNKNOWN_PROVINCE && p !== UNKNOWN_PROVINCE) provinceFromAddress++;
    }
    const order: string[] = [...PROVINCES, UNKNOWN_PROVINCE];
    report.it = {
      rows: rows.length,
      desktop,
      laptop,
      monitor,
      other,
      provinceRaw: countList(provinceRaw, 40),
      provinceNorm: order.map((label) => ({ label, count: provinceNorm.get(label) ?? 0 })),
      provinceFromAddress,
      province: f.province,
      cityDistrict: f.cityDistrict,
      addressRaw: f.addressRaw,
      deliveryAddress: f.deliveryAddress,
      maintenance: f.maintenance,
      manager: f.manager,
      ecountCode: f.ecountCode,
      customers: groupCustomers(rows).customers.length,
    };
  } else {
    report.errors.push({ step: 'it', code: codeOf(itRes.reason) });
  }
  return finish();
}
