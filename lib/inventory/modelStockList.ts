/**
 * 품목항목 '품목 목록' — **IT 재고에 실제로 있는 모델**을 (품목, 모델 열쇠)로 묶어 인치·대수·구분을 보여 주는 순수 계산.
 * 설계 docs/tasks/2026-12-30-model-catalog-from-stock.md (맨 위 결정 표 M1~M14 가 본문보다 우선).
 * 사용자 요청(2026-12-30): "품목항목에 있는거 … 시트가 아니라 it 재고리스트에 갖춰와야하는거야" → 답 "추천대로"
 *   Q1 다섯 품목 전부(인치는 모니터·노트북만) · Q2 재고에 없는 사전 줄은 지우지 않고 기본 숨김.
 *
 * 바뀌는 것은 "어떤 줄을 보여 주나"뿐 — **인치는 IT 재고 리스트가 쓰는 계산기 그대로**(M5):
 *   `derive.deriveScreenInch`·`derive.fillBlankScreen` + 사전 `readModelScreenEntries()`(앱 줄 맨 앞).
 *   ★ `modelScreen.screenOf`(느슨한 맞추기)는 쓰지 않습니다 — derive.ts 머리 주석의 금지.
 *
 * 약속
 *  - 대수·조립PC·대표 글자 규칙은 `pcModelSpec.ts` 에서 꺼낸 함수를 **그대로** 씀(두 탭 숫자가 갈라지지 않게 — 사본 금지).
 *  - 사전을 못 읽으면(entries = null) **'사전에 없음'으로 보이지 않게** — 출처 'unknown', '새 모델' 깃발 0(M10).
 *  - 브라우저로 가는 줄에는 자산번호·시리얼·위치·비고·업체명이 없습니다(모은 글자·숫자만). 칸 이름을 적어 옮겨 담음(펼치기 금지).
 *  - import 는 순수 함수와 `import type` 뿐 → `node --experimental-strip-types` 로 바로 시험할 수 있습니다.
 *  - 쓰기 0 · 예외를 던지지 않음.
 */
import type { ModelDictRow } from '@/lib/inventory/assetStore';
import { CATEGORIES } from '@/lib/types';
import {
  deriveScreenInch,
  fillBlankScreen,
  isScreenDerived,
  screenEntryKey,
  type ModelScreenEntry,
} from '@/lib/inventory/derive';
import { gubunLabelOf } from '@/lib/inventory/gubunLabel';
import { catalogModelKey, checkInch, formatInch, isItemCatalogCategory } from '@/lib/inventory/itemCatalog';
import { isItemTextScreen } from '@/lib/inventory/modelScreen';
import { isAssembledPc, mode, modelCountBucket } from '@/lib/inventory/pcModelSpec';
import { isGenericModel } from '@/lib/salesConfirms/specCompare';

/**
 * SQL 순서표 73번(거울 한 번 옮기기)이 넣은 앱 줄의 `created_by` — `supabase/model_dict_schema.sql` 블록 A 와 **같은 글자**.
 * 그 줄은 출처 배지가 '시트에서 옮김'(사람이 정한 줄과 구분 — M6).
 */
export const MODEL_DICT_MOVED_BY = '시트 옮기기';

/** 기기 한 대(서버 액션이 칸 이름을 적어 옮겨 담아 넘김) */
export type StockModelInputRow = {
  category: string;
  model: string;
  brand: string;
  location: string;
  /** 저장된 화면크기(빈 칸은 ''·'-') */
  screen: string;
  specLabel: string;
  gubunCode: string;
  subItem: string;
  /** 비고 — **모니터만** 채워 옵니다(파손 메모가 상태를 '기타'로 바꾸는 갈래가 모니터에만 있음). 나머지는 '' */
  history: string;
};

/** 시트 사본(거울) 한 줄 — 거울이 꺼지면 빈 목록 */
export type StockModelMirrorRow = {
  modelRaw: string;
  item: string;
  maker: string;
  /** D칸 보이는 글자 */
  screen: string;
  sheetRow: number;
};

/**
 * 인치가 어디서 왔나(M6) —
 * app 앱에서 정함 · app_moved 시트에서 옮김(73번) · app_off 인치 없음(앱) · sheet 시트 사본 · none 사전에 없음 ·
 * unknown 사전 못 읽음 · na 인치를 안 쓰는 품목(데스크탑·빔·기타주변기기)
 */
export type InchFrom = 'app' | 'app_moved' | 'app_off' | 'sheet' | 'none' | 'unknown' | 'na';

/** 브라우저로 가는 한 줄(묶음 하나) — 자산번호·시리얼·위치·비고 없음 */
export type StockModelLine = {
  /** 품목|모델열쇠 */
  id: string;
  category: string;
  model: string;
  brand: string;
  gubun: string;
  /** 모니터·노트북: 사전 인치(`NN인치`, '' = 없음). 그 밖 품목: '' */
  inch: string;
  inchFrom: InchFrom;
  /** 묶음 안 기기들의 사전 인치가 두 가지 이상(글자 변형 — 전각·NFKC 등으로 일부만 찾힘) */
  inchSplit: boolean;
  /** 사전과 다른 인치가 이미 적힌 기기 수(✎ 로 바꿔도 이 기기들은 안 바뀜 — 읽기 보정은 빈 칸만 채움) */
  inchDiff: number;
  /** 화면크기 칸에 품목 글자(모니터암 등)가 든 기기 수 */
  itemText: number;
  stock: number;
  rented: number;
  other: number;
  total: number;
  flags: {
    /** ⚠ 새 모델(사전에 인치 없음) — 모니터·노트북만 */
    newModel: boolean;
    /** 기기에 다른 인치 */
    diff: boolean;
    /** 🖊 앱에서 정함(app·app_off) */
    app: boolean;
  };
};

/** 재고에 없는 사전 줄(기본 숨김 — 칩으로 봄, M9) */
export type DictOnlyLine = {
  /** 모델 열쇠(catalogModelKey) */
  id: string;
  /** app·app_moved·app_off = 앱 줄 · sheet = 시트 사본에만 */
  source: 'app' | 'app_moved' | 'app_off' | 'sheet';
  item: string;
  model: string;
  maker: string;
  /** 모니터·노트북만 — 쓰기 길과 같은 답(`NN인치`, '' = 없음) */
  inch: string;
  /** 같은 열쇠의 시트 사본 줄 수(거울 꺼짐이면 0) */
  sheetRows: number;
  /** ✎ 미리 채움 — 시트 사본 줄이면 가장 위 줄 번호, 앱 줄이면 그 줄의 근거 */
  decidedFrom: number | null;
  /** ✎ 미리 채움 인치('24' 꼴, 숫자가 아니면 '') */
  seedInch: string;
};

export type StockModelCounts = {
  /** 센 기기(표에 든 것) */
  counted: number;
  models: number;
  newModel: number;
  diff: number;
  app: number;
  dictOnly: number;
  /** 모니터·노트북 중 인치가 시트 사본에서만 오는 모델 수 — SQL 73번 뒤 0 이어야 거울을 끔(M14) */
  sheetOnly: number;
  /** 조립PC·모델 빈 PC */
  excludedAssembled: number;
  /** 모델명이 없거나 종류 이름뿐인 기기(노트북·데스크탑 밖) */
  excludedNoModel: number;
  /** 판매·폐기 */
  excludedSoldOut: number;
};

export type StockModelListResult = {
  lines: StockModelLine[];
  dictOnly: DictOnlyLine[];
  counts: StockModelCounts;
  /** 사전을 못 읽음(M10) — 인치·깃발·사전 숫자를 믿지 말 것 */
  dictFailed: boolean;
};

const t = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function bump(m: Map<string, number>, k: string) {
  m.set(k, (m.get(k) ?? 0) + 1);
}

/** 품목 차례 — CATEGORIES 차례, 모르는 품목은 맨 뒤 */
function categoryRank(c: string): number {
  const i = (CATEGORIES as readonly string[]).indexOf(c);
  return i < 0 ? CATEGORIES.length : i;
}

function appSourceOf(r: ModelDictRow): 'app' | 'app_moved' | 'app_off' {
  if (r.state === 'off') return 'app_off';
  return r.createdBy === MODEL_DICT_MOVED_BY ? 'app_moved' : 'app';
}

/**
 * 모델 하나의 인치 출처(M6) — '품목 목록'과 'PC 모델 사양' 탭의 `사전에 없음` 이 **같은 판정**이 되게 꺼내 둠.
 * `entries` 가 null(사전 못 읽음)이면 'unknown'. 모니터·노트북이 아니면 부르지 마세요('na' 는 부르는 쪽이 정함).
 */
export function inchFromOf(
  model: string,
  inch: string,
  entries: readonly ModelScreenEntry[] | null,
  appByMatch: ReadonlyMap<string, ModelDictRow>,
): InchFrom {
  if (!entries) return 'unknown';
  const app = appByMatch.get(screenEntryKey(model));
  if (app) return appSourceOf(app);
  return inch !== '' ? 'sheet' : 'none';
}

/**
 * 앱 사전 줄을 쓰기 길과 같은 열쇠(`match_key` = 사전 열쇠)로 찾는 색인 — 같은 열쇠가 여럿이면 처음 것(앱 줄 차례 = model_key 차례).
 * 서버 액션이 PC 모델 사양 탭에서도 같이 씁니다.
 */
export function appRowsByMatchKey(appRows: readonly ModelDictRow[]): Map<string, ModelDictRow> {
  const m = new Map<string, ModelDictRow>();
  for (const r of appRows) {
    // 다듬지 않음 — deriveScreenInch 가 사전 열쇠를 글자 그대로 견주므로 같은 눈으로
    const k = typeof r.matchKey === 'string' ? r.matchKey : '';
    if (k !== '' && !m.has(k)) m.set(k, r);
  }
  return m;
}

type Acc = {
  category: string;
  models: Map<string, number>;
  brands: Map<string, number>;
  gubuns: Map<string, number>;
  /** 사전 인치(빈 글자 포함) → 기기 수 */
  dictInches: Map<string, number>;
  /** 보이는 인치(빈칸·품목 글자 뺌) → 기기 수 */
  shownInches: Map<string, number>;
  itemText: number;
  stock: number;
  rented: number;
  other: number;
  total: number;
};

export function buildStockModelList(
  rows: readonly StockModelInputRow[],
  entries: readonly ModelScreenEntry[] | null,
  appRows: readonly ModelDictRow[],
  mirrorRows: readonly StockModelMirrorRow[],
  opts: { mirrorOn: boolean },
): StockModelListResult {
  const groups = new Map<string, Acc>();
  /** 재고에 있는 모델 열쇠(품목 무관) — 사전에만 있는 줄 가르기(4-4) */
  const stockKeys = new Set<string>();
  let excludedAssembled = 0;
  let excludedNoModel = 0;
  let excludedSoldOut = 0;
  let counted = 0;

  for (const r of rows) {
    // 1) 다섯 품목 밖이면 건너뜀
    const category = t(r.category);
    if (categoryRank(category) >= CATEGORIES.length) continue;
    const model = t(r.model);
    // 2) 판매·폐기는 안 셈 — PC 모델 사양 탭과 같은 함수
    const bucket = modelCountBucket(category, String(r.location ?? ''), category === '모니터' ? String(r.history ?? '') : '');
    if (bucket === 'soldOut') {
      excludedSoldOut += 1;
      continue;
    }
    // 3) 조립PC(노트북·데스크탑) · 모델명 없는 기기(그 밖)는 표에서 뺌
    if (category === '노트북' || category === '데스크탑') {
      if (isAssembledPc(model, r.brand)) {
        excludedAssembled += 1;
        continue;
      }
    } else if (model === '' || isGenericModel(model)) {
      excludedNoModel += 1;
      continue;
    }
    // 4) 묶음 열쇠
    const mk = catalogModelKey(model);
    if (mk === '') {
      excludedNoModel += 1;
      continue;
    }
    const key = `${category}|${mk}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        category,
        models: new Map(),
        brands: new Map(),
        gubuns: new Map(),
        dictInches: new Map(),
        shownInches: new Map(),
        itemText: 0,
        stock: 0,
        rented: 0,
        other: 0,
        total: 0,
      };
      groups.set(key, g);
    }
    stockKeys.add(mk);
    counted += 1;
    g.total += 1;
    g[bucket] += 1;
    bump(g.models, model);
    if (t(r.brand)) bump(g.brands, t(r.brand));

    // 5) 모니터·노트북만 — IT 재고 리스트가 보여 주는 값과 같게
    const storedScreen = t(r.screen);
    let shownScreen = storedScreen === '-' ? '' : storedScreen;
    let shownSpec = String(r.specLabel ?? '');
    if (isScreenDerived(category)) {
      const dictInch = entries ? deriveScreenInch(model, entries) : '';
      bump(g.dictInches, dictInch);
      if (entries) {
        const fill = fillBlankScreen(
          { category, model, brand: String(r.brand ?? ''), screen: String(r.screen ?? ''), specLabel: shownSpec },
          entries,
        );
        if (fill) {
          shownScreen = fill.screen;
          shownSpec = fill.specLabel;
        }
      }
      const itemText = isItemTextScreen(category, String(r.screen ?? ''));
      if (itemText) g.itemText += 1;
      else if (shownScreen !== '') bump(g.shownInches, shownScreen);
    }

    // 6) 구분 — IT 재고 리스트 '구분' 칸과 같은 함수
    const gubun = gubunLabelOf({
      category,
      gubunCode: String(r.gubunCode ?? ''),
      specLabel: shownSpec,
      model,
      screen: shownScreen,
      subItem: String(r.subItem ?? ''),
    }).text;
    if (gubun) bump(g.gubuns, gubun);
  }

  const appByMatch = appRowsByMatchKey(appRows);
  const lines: StockModelLine[] = [];
  for (const [id, g] of groups) {
    const model = mode(g.models);
    const screenOn = isScreenDerived(g.category);
    let inch = '';
    let inchFrom: InchFrom = 'na';
    let inchSplit = false;
    let inchDiff = 0;
    if (screenOn) {
      const nonEmpty = new Map<string, number>();
      for (const [k, n] of g.dictInches) if (k !== '') nonEmpty.set(k, n);
      inch = mode(nonEmpty);
      inchFrom = inchFromOf(model, inch, entries, appByMatch);
      // 대표 모델이 '사전에 없음'인데 글자가 조금 다른 같은 모델에 앱 줄(인치 없음)이 있으면 그것을 씀 —
      // 'PC 모델 사양' 탭(기기마다 보고 하나라도 있으면 '사전에 있음')과 같은 답이 되게
      if (inchFrom === 'none') {
        for (const v of g.models.keys()) {
          const a = appByMatch.get(screenEntryKey(v));
          if (a) {
            inchFrom = appSourceOf(a);
            break;
          }
        }
      }
      inchSplit = entries !== null && g.dictInches.size >= 2;
      if (inch !== '') for (const [k, n] of g.shownInches) if (k !== inch) inchDiff += n;
    }
    const newModel = screenOn && inchFrom === 'none' && g.itemText < g.total;
    lines.push({
      id,
      category: g.category,
      model,
      brand: mode(g.brands),
      gubun: mode(g.gubuns),
      inch,
      inchFrom,
      inchSplit,
      inchDiff,
      itemText: g.itemText,
      stock: g.stock,
      rented: g.rented,
      other: g.other,
      total: g.total,
      flags: {
        newModel,
        diff: inchDiff > 0,
        app: inchFrom === 'app' || inchFrom === 'app_off',
      },
    });
  }
  lines.sort(
    (a, b) =>
      categoryRank(a.category) - categoryRank(b.category) ||
      a.brand.localeCompare(b.brand, 'ko') ||
      a.model.localeCompare(b.model, 'ko'),
  );

  // ── 재고에 없는 사전 줄(4-4) ──
  type DictAcc = { app: ModelDictRow | null; mirror: StockModelMirrorRow[] };
  const dict = new Map<string, DictAcc>();
  for (const a of appRows) {
    const k = catalogModelKey(a.modelRaw);
    if (k === '' || stockKeys.has(k)) continue;
    const cur = dict.get(k);
    if (cur) {
      if (!cur.app) cur.app = a;
    } else dict.set(k, { app: a, mirror: [] });
  }
  if (opts.mirrorOn) {
    for (const m of mirrorRows) {
      const k = catalogModelKey(m.modelRaw);
      if (k === '' || stockKeys.has(k)) continue;
      const cur = dict.get(k);
      if (cur) cur.mirror.push(m);
      else dict.set(k, { app: null, mirror: [m] });
    }
  }
  const dictOnly: DictOnlyLine[] = [];
  for (const [id, d] of dict) {
    const mirror = [...d.mirror].sort((a, b) => a.sheetRow - b.sheetRow);
    const top = mirror[0] ?? null;
    const a = d.app;
    const item = a ? t(a.item) : t(top?.item);
    const model = a ? t(a.modelRaw) : t(top?.modelRaw);
    const maker = a ? t(a.maker) : t(top?.maker);
    const inch = entries && isItemCatalogCategory(item) ? deriveScreenInch(model, entries) : '';
    let seedInch = '';
    if (a) seedInch = a.state === 'use' && a.inch != null ? formatInch(a.inch) : '';
    else if (top) {
      const c = checkInch(top.screen);
      seedInch = c.ok ? formatInch(c.inch) : '';
    }
    dictOnly.push({
      id,
      source: a ? appSourceOf(a) : 'sheet',
      item,
      model,
      maker,
      inch,
      sheetRows: mirror.length,
      decidedFrom: a ? a.decidedFrom : top && top.sheetRow > 0 ? top.sheetRow : null,
      seedInch,
    });
  }
  dictOnly.sort(
    (a, b) =>
      categoryRank(a.item) - categoryRank(b.item) ||
      a.maker.localeCompare(b.maker, 'ko') ||
      a.model.localeCompare(b.model, 'ko'),
  );

  const dictFailed = entries === null;
  return {
    lines,
    dictOnly,
    counts: {
      counted,
      models: lines.length,
      newModel: lines.filter((l) => l.flags.newModel).length,
      diff: lines.filter((l) => l.flags.diff).length,
      app: lines.filter((l) => l.flags.app).length,
      dictOnly: dictOnly.length,
      sheetOnly: opts.mirrorOn ? lines.filter((l) => l.inchFrom === 'sheet').length : 0,
      excludedAssembled,
      excludedNoModel,
      excludedSoldOut,
    },
    dictFailed,
  };
}
