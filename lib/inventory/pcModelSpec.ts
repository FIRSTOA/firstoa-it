/**
 * 품목항목 'PC 모델 사양' — 우리 노트북·데스크탑 줄을 모델마다 모아 "어떤 사양으로 몇 대" 를 보여 주는 순수 함수.
 * 설계 docs/tasks/2026-12-23-gubun-spec-display.md G9~G15 · 조각 B. 읽기만(쓰기 0) — 서버 액션이 줄을 읽어 넘김.
 *
 * - 판매·폐기는 센 기기에서 뺌(G15). 조립PC(제조사 조립 · 모델이 종류 이름뿐 · 모델 빔)는 표에서 뺌(G10).
 * - 묶음 열쇠 = (품목, catalogModelKey(모델)) (G11). 사양 한 가지 = CPU·RAM·SSD·HDD 넷이 같은 것(G12).
 * - 인치 = 노트북만, 그 모델 기기 화면크기 중 가장 많은 것. 노트북이 사전에 없으면 inDict=false (G13).
 * - 출력에는 자산번호·시리얼·위치·비고가 없음(모은 글자·숫자만).
 * import 는 순수 함수뿐(사본 금지).
 */
import { INTERNAL_STOCK_STATUSES } from '@/lib/filters';
import { catalogModelKey } from '@/lib/inventory/itemCatalog';
import { gubunLabelOf } from '@/lib/inventory/gubunLabel';
import { parseLocationStatus_ } from '@/lib/inventory/status';
import { isGenericModel, makerKey } from '@/lib/salesConfirms/specCompare';
import { specFromStockLabel } from '@/lib/salesConfirms/stockSpec';

export type PcModelInputRow = {
  category: string;
  model: string;
  brand: string;
  specLabel: string;
  gubunCode: string;
  screen: string;
  location: string;
};

export type PcSpecVariant = {
  cpu: string;
  ram: string;
  ssd: string;
  hdd: string;
  /** 이 사양 기기들 가운데 가장 많은 그래픽 */
  gpu: string;
  /** 이 사양 기기들 가운데 가장 많은 구분 글자('' = 구분 없음) */
  gubun: string;
  stock: number;
  rented: number;
  other: number;
  count: number;
};

export type PcModelLine = {
  /** 품목|모델열쇠 */
  id: string;
  category: '노트북' | '데스크탑';
  brand: string;
  model: string;
  /** 가장 많은 사양(읽힌 것이 없으면 모두 '') */
  top: PcSpecVariant | null;
  /** 많은 순 최대 VARIANT_MAX 가지 */
  variants: PcSpecVariant[];
  /** 읽힌 사양 가짓수 전체 */
  variantCount: number;
  /** 사양 글자를 못 읽은 기기 수 */
  unreadable: number;
  /** 노트북만 — 없으면 '' */
  inch: string;
  /** 노트북만 boolean, 데스크탑은 null(인치를 안 써서 해당 없음) */
  inDict: boolean | null;
  stock: number;
  rented: number;
  other: number;
  total: number;
};

export type PcModelSpecResult = {
  lines: PcModelLine[];
  /** 조립PC·종류 이름 모델·모델 빈 기기 수(표에서 뺌) */
  excludedAssembled: number;
  /** 판매·폐기라 안 센 기기 수 */
  excludedSoldOut: number;
  /** 센 기기 수(표에 든 것) */
  counted: number;
  unreadableTotal: number;
};

export const PC_VARIANT_MAX = 20;

const t = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function mode(counts: Map<string, number>): string {
  let best = '';
  let bestN = 0;
  for (const [k, n] of counts) {
    if (n > bestN || (n === bestN && k < best)) {
      best = k;
      bestN = n;
    }
  }
  return best;
}
function bump(m: Map<string, number>, k: string) {
  m.set(k, (m.get(k) ?? 0) + 1);
}

type Acc = {
  category: '노트북' | '데스크탑';
  models: Map<string, number>;
  brands: Map<string, number>;
  screens: Map<string, number>;
  variants: Map<
    string,
    { cpu: string; ram: string; ssd: string; hdd: string; gpus: Map<string, number>; gubuns: Map<string, number>; stock: number; rented: number; other: number; count: number }
  >;
  unreadable: number;
  stock: number;
  rented: number;
  other: number;
  total: number;
};

export function buildPcModelSpec(rows: readonly PcModelInputRow[], dictKeys: ReadonlySet<string>): PcModelSpecResult {
  const groups = new Map<string, Acc>();
  let excludedAssembled = 0;
  let excludedSoldOut = 0;
  let counted = 0;

  for (const r of rows) {
    const category = t(r.category);
    if (category !== '노트북' && category !== '데스크탑') continue;
    const model = t(r.model);
    const st = parseLocationStatus_(r.location, category, '').status;
    if (st === '판매' || st === '폐기') {
      excludedSoldOut += 1;
      continue;
    }
    if (model === '' || isGenericModel(model) || makerKey(r.brand) === '조립') {
      excludedAssembled += 1;
      continue;
    }
    const key = `${category}|${catalogModelKey(model)}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        category,
        models: new Map(),
        brands: new Map(),
        screens: new Map(),
        variants: new Map(),
        unreadable: 0,
        stock: 0,
        rented: 0,
        other: 0,
        total: 0,
      };
      groups.set(key, g);
    }
    counted += 1;
    g.total += 1;
    bump(g.models, model);
    if (t(r.brand)) bump(g.brands, t(r.brand));
    const scr = t(r.screen);
    if (category === '노트북' && scr !== '' && scr !== '-') bump(g.screens, scr);

    const bucket: 'stock' | 'rented' | 'other' =
      INTERNAL_STOCK_STATUSES.includes(st) ? 'stock' : st === '임대중' ? 'rented' : 'other';
    g[bucket] += 1;

    const s = specFromStockLabel(r.specLabel);
    if (!s.CPU) {
      g.unreadable += 1;
      continue;
    }
    const cpu = s.CPU ?? '';
    const ram = s.RAM ?? '';
    const ssd = s.SSD ?? '';
    const hdd = s.HDD ?? '';
    const vk = [cpu, ram, ssd, hdd].join('|');
    let v = g.variants.get(vk);
    if (!v) {
      v = { cpu, ram, ssd, hdd, gpus: new Map(), gubuns: new Map(), stock: 0, rented: 0, other: 0, count: 0 };
      g.variants.set(vk, v);
    }
    v.count += 1;
    v[bucket] += 1;
    bump(v.gpus, s['그래픽'] ?? '');
    bump(
      v.gubuns,
      gubunLabelOf({ category, gubunCode: r.gubunCode, specLabel: r.specLabel, model, screen: r.screen, subItem: '' }).text,
    );
  }

  const lines: PcModelLine[] = [];
  for (const [id, g] of groups) {
    const all: PcSpecVariant[] = [...g.variants.entries()]
      .sort((a, b) => b[1].count - a[1].count || (a[0] < b[0] ? -1 : 1))
      .map(([, v]) => ({
        cpu: v.cpu,
        ram: v.ram,
        ssd: v.ssd,
        hdd: v.hdd,
        gpu: mode(v.gpus),
        gubun: mode(v.gubuns),
        stock: v.stock,
        rented: v.rented,
        other: v.other,
        count: v.count,
      }));
    const model = mode(g.models);
    lines.push({
      id,
      category: g.category,
      brand: mode(g.brands),
      model,
      top: all[0] ?? null,
      variants: all.slice(0, PC_VARIANT_MAX),
      variantCount: all.length,
      unreadable: g.unreadable,
      inch: g.category === '노트북' ? mode(g.screens) : '',
      inDict: g.category === '노트북' ? dictKeys.has(catalogModelKey(model)) : null,
      stock: g.stock,
      rented: g.rented,
      other: g.other,
      total: g.total,
    });
  }
  lines.sort(
    (a, b) =>
      (a.category === b.category ? 0 : a.category === '노트북' ? -1 : 1) ||
      a.brand.localeCompare(b.brand, 'ko') ||
      a.model.localeCompare(b.model, 'ko'),
  );
  return {
    lines,
    excludedAssembled,
    excludedSoldOut,
    counted,
    unreadableTotal: lines.reduce((n, l) => n + l.unreadable, 0),
  };
}
