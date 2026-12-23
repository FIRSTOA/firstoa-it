/**
 * 영업 확인서 출력 종이 — "그 자산번호의 IT재고 값"(출고 사양 · 모델명 · 모델명 뒤 `(구분)`) 순수 규칙.
 * 설계 docs/tasks/2026-12-23-gubun-spec-display.md 조각 C — **맨 위 사용자 답(Q1·Q2) → 결정 표 G16~G26** 이 기준.
 * 순수(브라우저·Node 어디서나 — DOM·서버 안 부름). 출력 창(SalesPrintDialog)이 IT재고를 한 번 읽어
 * (app/confirm-form/salesPrintStockActions.ts getSalesPrintStock) printFill.buildFillPlan 에 `input.stock` 으로 넘기면,
 * printFill 이 기기마다 이 파일의 effectiveUnit·paperGubun 을 부릅니다. **stock 을 안 넘기면 종이는 예전과 글자까지 같음(G26).**
 *
 * 칸마다 차례(G16·G19):
 *   제조사·모델명 = ④ 사람 값 → IT재고(종류 이름뿐인 모델·요청과 같은 제조사/모델은 안 씀 — SlotTableRows.fillFromStock 와 같은 조건)
 *                 → (없으면) 영업 요청(E15 — printFill 몫)
 *   출고 사양(장비 줄 중 사양 칸이 있는 노트북·데스크탑 품목만) = ④ 칸별 값 → ④ '사양' 칸 글(칸별 값이 없을 때 통째로)
 *                 → IT재고 그 자산번호의 지금 사양(stockSpec.specFromStockLabel — 상세 표의 자동 채우기와 **같은 함수**, G18)
 *                 → 못 찾음/못 읽음 = **빈칸**(Q2 — '요청과 같음'은 확인 안 한 값을 같다고 적는 글이라 안 씀)
 *   `(구분)` = IT재고 저장값(lib/inventory/gubunLabel.ts — 다시 계산 안 함, G2). 안 붙이는 경우는 paperGubun 주석(G20).
 * 품목이 안 맞으면(장비 줄 ↔ 노트북·데스크탑 / 모니터 줄 ↔ 모니터, G21) IT재고 값을 하나도 안 씀.
 * IT재고 값이 요청과 다른 칸은 [인쇄] 확인 창에 같이 보여 주되(stockOnlyDiffs — 꼬리표 `IT재고 값`), 확인 기록(diff_ack)은 안 남음(G23).
 *
 * 비상 끄기 = PRINT_STOCK_ENABLED = false 한 줄 → 출력 창이 IT재고를 안 읽고 printFill 도 stock 을 무시 → 예전 종이 그대로.
 */
import { gubunLabelOf } from '@/lib/inventory/gubunLabel';
import type { ItemKind } from './itemKind';
import { hasSpec } from './salesForm/confirm';
import { isAcked } from './slots';
import { diffsFor, isGenericModel, sameSpecValue } from './specCompare';
import { specFromStockLabel } from './stockSpec';
import type { DiffField, DiffItem, SalesConfirmDetailData, SalesSlot, SalesSlotLine, SalesSpec, SalesSpecKey } from './types';

/** 비상 끄기 — false 면 출력 창이 IT재고를 안 읽고(서버 액션 안 부름) printFill 도 stock 을 무시 → 예전 종이 글자까지 그대로(G26) */
export const PRINT_STOCK_ENABLED = true;
/** 한 확인서에서 IT재고를 찾을 자산번호 최대 개수(서버가 ④ 에서 다시 읽음) */
export const PRINT_STOCK_MAX_IDS = 300;
/** 출력 창이 IT재고 읽기를 기다리는 최대 시간 — 넘으면 '못 읽음'(state 'failed') + Q2 경로(G22) */
export const PRINT_STOCK_WAIT_MS = 8000;

/**
 * 출력 창으로 가는 IT재고 한 대 — **칸 이름을 적어 옮겨 담음**(펼치기 금지).
 * 시리얼·위치·비고·예약·금액·오버홀 칸은 안 보냄(설계 §3).
 */
export interface PrintStockBrief {
  assetId: string;
  category: string;
  brand: string;
  model: string;
  specLabel: string;
  gubunCode: string;
  screen: string;
  subItem: string;
}

/**
 * 출력 창이 받은 IT재고 — state 'failed' = 못 읽은 탭이 있거나 시간 초과(못 찾은 번호를 "없음"으로 보지 않음).
 * byAsset 열쇠 = printStockKey(자산번호). failed 여도 찾은 기기는 들어 있을 수 있음(시트 갈래 일부 탭 실패).
 */
export interface SalesPrintStock {
  state: 'ok' | 'failed';
  byAsset: Record<string, PrintStockBrief>;
}

/** 못 읽음(시간 초과·같은 사이트 아님·DB 오류 등) — 빈 byAsset */
export function failedPrintStock(): SalesPrintStock {
  return { state: 'failed', byAsset: {} };
}

/** 자산번호 열쇠 — 상세 저장(salesDetailActions assetText)과 같은 규칙: 공백 없앰 · 대문자 · 60자 */
export function printStockKey(v: unknown): string {
  return String(v ?? '')
    .replace(/\s+/g, '')
    .toUpperCase()
    .slice(0, 60);
}

/** IT재고를 찾아볼 줄 종류 — 장비·모니터만(유지보수·소프트웨어·기타는 안 찾음) */
export function printStockTargetKind(kind: ItemKind): boolean {
  return kind === 'device' || kind === 'monitor';
}

/** G21 — 확인서 줄 종류와 IT재고 품목이 맞는가(장비 ↔ 노트북·데스크탑 / 모니터 ↔ 모니터). 그 밖은 늘 안 맞음 */
export function stockFitsLine(kind: ItemKind, category: string): boolean {
  const c = String(category ?? '').trim();
  if (kind === 'device') return c === '노트북' || c === '데스크탑';
  if (kind === 'monitor') return c === '모니터';
  return false;
}

// ───────── 작은 도우미 ─────────

const tr = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const specOf = (s: SalesSpec | null | undefined, k: SalesSpecKey): string => tr((s as Record<string, unknown> | null | undefined)?.[k]);
/** printFill SPEC_LINE_ORDER 와 같은 목록(값 import 고리를 피하려고 여기 따로 — 바꾸면 같이) */
const SPEC_ORDER: readonly SalesSpecKey[] = ['인치', 'OS', 'CPU', 'RAM', 'SSD', 'HDD', '그래픽'];
/** 구분을 정하는 사양 칸(gubunRule.ts — 램·저장장치는 구분에 안 씀) */
const GUBUN_SPEC_KEYS: readonly SalesSpecKey[] = ['CPU', '그래픽'];

const anySpec = (s: SalesSpec | null | undefined): boolean => SPEC_ORDER.some((k) => !!specOf(s, k));

/**
 * IT재고 한 대의 사양 → 칸별 값. 사양(B) 글자를 못 읽으면 {}(인치만으로는 "찾았다"고 안 봄 — 나머지 칸을 영업 요청으로 채워 보이게 되므로).
 * 노트북만 화면크기 → '인치'(모델 사전으로 이미 계산돼 저장된 값, G13·G18).
 */
export function stockSpecOf(brief: PrintStockBrief | null | undefined): SalesSpec {
  if (!brief) return {};
  const base = specFromStockLabel(brief.specLabel);
  if (!anySpec(base)) return {};
  const out: SalesSpec = { ...base };
  const screen = tr(brief.screen);
  if (tr(brief.category) === '노트북' && screen && screen !== '-') out['인치'] = screen;
  return out;
}

// ───────── 기기 한 대 ─────────

/**
 * 그 기기의 IT재고 상태
 *  none = 찾아볼 대상 아님(장비·모니터 줄이 아니거나 자산번호 없음) · found = 품목 맞는 IT재고 줄 있음 ·
 *  mismatch = 있는데 품목이 다름(G21) · missing = IT재고에 없음 · unread = IT재고를 못 읽어 모름(state 'failed')
 */
export type PrintStockStatus = 'none' | 'found' | 'mismatch' | 'missing' | 'unread';

/** 값이 어디서 왔나 — unit = ④ 사람 값 · stock = IT재고 · '' = 없음(영업 요청으로 채우기는 printFill 몫) */
export type PrintValueFrom = 'unit' | 'stock' | '';

/**
 * 장비 사양 칸 출처
 *  unit = ④ 칸별 값(빈 칸은 IT재고로 채움) · text = ④ '사양' 칸 글 통째로 · stock = IT재고만 ·
 *  blank = 못 찾음/못 읽음 → 빈칸(Q2) · none = 사양 칸 대상 아님(모니터·기타·사양 칸 없는 장비) 또는 자산번호·시리얼 없음
 */
export type PrintSpecSource = 'unit' | 'text' | 'stock' | 'blank' | 'none';

export interface EffectiveUnit {
  status: PrintStockStatus;
  /** 품목이 맞는 IT재고 줄(status 'found' 일 때만) */
  brief: PrintStockBrief | null;
  /** 출고 제조사·모델명(④ → IT재고). 둘 다 없으면 '' */
  maker: string;
  makerFrom: PrintValueFrom;
  model: string;
  modelFrom: PrintValueFrom;
  /** 장비 사양 칸만 — 칸마다 ④ → IT재고(빈 칸만). **영업 요청 값은 안 넣음**(종이 줄을 만들 때 printFill 이 채움) */
  spec: SalesSpec;
  specFrom: Partial<Record<SalesSpecKey, 'unit' | 'stock'>>;
  specSource: PrintSpecSource;
  /** ④ '사양' 칸 글(specSource 'text' 이거나 사양 칸 대상이 아닌 줄의 글) */
  specText: string;
}

function lookup(kind: ItemKind, assetId: unknown, stock: SalesPrintStock): { status: PrintStockStatus; brief: PrintStockBrief | null } {
  if (!printStockTargetKind(kind)) return { status: 'none', brief: null };
  const key = printStockKey(assetId);
  if (!key) return { status: 'none', brief: null };
  const b = Object.prototype.hasOwnProperty.call(stock.byAsset, key) ? stock.byAsset[key] : undefined;
  if (b) return stockFitsLine(kind, b.category) ? { status: 'found', brief: b } : { status: 'mismatch', brief: null };
  return { status: stock.state === 'ok' ? 'missing' : 'unread', brief: null };
}

/**
 * G16·G19 — 기기 한 대의 출고 값(④ > ④ '사양' 칸 글 > IT재고(빈 칸만) > Q2). 영업 요청으로 채우기(E15)는 하지 않음.
 */
export function effectiveUnit(line: SalesSlotLine, slot: SalesSlot, stock: SalesPrintStock): EffectiveUnit {
  const u = slot.unit;
  const item = line.item;
  const { status, brief } = lookup(line.kind, u?.assetId, stock);
  const fit = status === 'found' ? brief : null;

  // 제조사·모델명 — ④ → IT재고(요청과 같은 값·종류 이름뿐인 모델은 안 씀: 비워 두면 영업 요청 그대로 — fillFromStock 와 같은 조건)
  const unitMaker = tr(u?.actualMaker);
  const unitModel = tr(u?.actualModel);
  let maker = unitMaker;
  let makerFrom: PrintValueFrom = unitMaker ? 'unit' : '';
  if (!maker && fit && tr(fit.brand) && !sameSpecValue('maker', tr(item.maker), tr(fit.brand))) {
    maker = tr(fit.brand);
    makerFrom = 'stock';
  }
  let model = unitModel;
  let modelFrom: PrintValueFrom = unitModel ? 'unit' : '';
  if (!model && fit && tr(fit.model) && !isGenericModel(fit.model) && !sameSpecValue('model', tr(item.model), tr(fit.model))) {
    model = tr(fit.model);
    modelFrom = 'stock';
  }

  const specText = tr(u?.extra?.specText);
  const base = { status, brief: fit, maker, makerFrom, model, modelFrom };
  const isSpecLine = line.kind === 'device' && hasSpec(item.cat);
  if (!u || !isSpecLine) return { ...base, spec: {}, specFrom: {}, specSource: 'none', specText };

  const override = u.specOverride ?? {};
  const fromStock = stockSpecOf(fit);
  if (anySpec(override)) {
    // 사람이 적은 칸이 이김, 안 적은 칸만 IT재고로(G16)
    const spec: SalesSpec = {};
    const specFrom: EffectiveUnit['specFrom'] = {};
    for (const k of SPEC_ORDER) {
      const o = specOf(override, k);
      const s = specOf(fromStock, k);
      if (o) {
        spec[k] = o;
        specFrom[k] = 'unit';
      } else if (s) {
        spec[k] = s;
        specFrom[k] = 'stock';
      }
    }
    return { ...base, spec, specFrom, specSource: 'unit', specText: '' };
  }
  if (specText) return { ...base, spec: {}, specFrom: {}, specSource: 'text', specText };
  if (anySpec(fromStock)) {
    const specFrom: EffectiveUnit['specFrom'] = {};
    for (const k of SPEC_ORDER) if (specOf(fromStock, k)) specFrom[k] = 'stock';
    return { ...base, spec: { ...fromStock }, specFrom, specSource: 'stock', specText: '' };
  }
  const has = !!(tr(u.assetId) || tr(u.serial));
  return { ...base, spec: {}, specFrom: {}, specSource: has ? 'blank' : 'none', specText: '' };
}

/**
 * G20 — 출고 모델명 뒤에 붙일 구분 글자(괄호 없이 — 붙일지·괄호는 gubunLabel.gubunSuffix 가 모델명을 보고 정함). 안 붙이면 ''.
 *  · IT재고에서 품목 맞는 줄을 못 찾음(없음·못 읽음·다른 품목) → ''
 *  · 장비: 구분이 코드 꼴이 아님(G3 — gubunLabelOf kind 'none') → '' ·
 *          사람이 ④ 에 CPU 나 그래픽을 IT재고와 다르게 적음(구분이 바뀌었을 수 있음 — IT재고 쪽 값이 없어 견줄 수 없어도 '') → '' ·
 *          ④ '사양' 칸 글로만 적음(CPU·그래픽이 바뀌었는지 못 봄) → ''
 *  · 모니터: 화면크기(+부가기능) `27인치 높이조절`
 */
export function paperGubun(line: SalesSlotLine, slot: SalesSlot, stock: SalesPrintStock, eff?: EffectiveUnit): string {
  const e = eff ?? effectiveUnit(line, slot, stock);
  if (e.status !== 'found' || !e.brief) return '';
  const g = gubunLabelOf(e.brief);
  if (line.kind === 'device') {
    if (g.kind !== 'code' || !g.text) return '';
    if (e.specSource === 'text') return '';
    const fromStock = specFromStockLabel(e.brief.specLabel);
    for (const k of GUBUN_SPEC_KEYS) {
      const o = specOf(slot.unit?.specOverride, k);
      if (!o) continue;
      const s = specOf(fromStock, k);
      if (!s || !sameSpecValue(`spec:${k}` as DiffField, s, o)) return '';
    }
    return g.text;
  }
  if (line.kind === 'monitor') return g.kind === 'size' ? g.text : '';
  return '';
}

/** 종이에 IT재고 값이 하나라도 들어가는가(제조사·모델명·사양 칸) — 출력 창 알림 "IT재고 값으로 적은 기기" 셈 */
export function usesStock(e: EffectiveUnit): boolean {
  return e.makerFrom === 'stock' || e.modelFrom === 'stock' || Object.values(e.specFrom).some((v) => v === 'stock');
}

// ───────── [인쇄] 확인 창 — IT재고 값이 요청과 다른 칸(G23) ─────────

/** IT재고 값 때문에 영업 요청과 다른 칸 — 출력 창이 PrintDiffGroup(source 'stock')으로 바꿔 확인 창에 붙임 */
export interface StockDiffGroup {
  unitId: string;
  itemIndex: number;
  cat: string;
  unitNo: number;
  added: boolean;
  assetId: string;
  kind: ItemKind;
  diffs: DiffItem[];
}

/**
 * G23 — 칸마다 IT재고에서 온 값만으로 영업 요청과 견준 차이(④ 칸 차이는 서버 unackedDiffs 가 따로 — 여기 안 넣음).
 * 같은 (영업, 출고) 쌍을 예전에 확인한 기록(isAcked)이 있으면 뺌. 이 차이는 **확인 기록(diff_ack)을 안 남김**(④ 에 저장된 값이 아님).
 */
export function stockOnlyDiffs(detail: SalesConfirmDetailData, stock: SalesPrintStock): StockDiffGroup[] {
  const out: StockDiffGroup[] = [];
  for (const line of detail.lines) {
    for (const s of line.slots) {
      const u = s.unit;
      if (!u) continue;
      const e = effectiveUnit(line, s, stock);
      if (e.status !== 'found') continue;
      const spec: SalesSpec = {};
      for (const k of SPEC_ORDER) if (e.specFrom[k] === 'stock') spec[k] = specOf(e.spec, k);
      const actual = {
        maker: e.makerFrom === 'stock' ? e.maker : '',
        model: e.modelFrom === 'stock' ? e.model : '',
        spec,
      };
      const diffs = diffsFor(line.kind, line.item, actual).filter((d) => !isAcked(u.diffAck, d));
      if (!diffs.length) continue;
      out.push({
        unitId: u.id,
        itemIndex: line.itemIndex,
        cat: tr(line.item.cat) || '기타',
        unitNo: s.unitNo,
        added: !!s.added,
        assetId: tr(u.assetId),
        kind: line.kind,
        diffs,
      });
    }
  }
  return out;
}
