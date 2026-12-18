/**
 * IT 재고 ③단계 W-A5 — 「앱이 계산한 값 ↔ 지금 시트 값(앱 DB 에 담긴 값)」 대조. **순수 파일**(읽기·쓰기 0).
 * 설계 docs/tasks/2026-12-19-inventory-write-to-db.md W-A5. 이 숫자가 0 이 되기 전에는 쓰기를 뒤집지 않습니다.
 *
 * 계산은 `./derive` 한 곳을 import 해서 씁니다(사본 금지). compare.ts 는 "import type 만" 약속이라 따로 뒀습니다.
 */
import { deriveGubun, deriveMonitorSpec, deriveScreenInch, type ModelScreenEntry } from './derive';

/** 대조에 쓰는 담긴 줄의 칸 일곱(필요한 칸만 읽음) */
export type DeriveInputRow = {
  category: string;
  asset_id?: string;
  brand?: string;
  model?: string;
  spec_label?: string;
  screen?: string;
  gubun_code?: string;
};

export type DeriveField = 'gubun' | 'monitorSpec' | 'screen';
export const DERIVE_FIELD_LABEL: Record<DeriveField, string> = {
  gubun: '구분',
  monitorSpec: '모니터 사양',
  screen: '화면크기',
};

export type DeriveDiffSample = {
  category: string;
  assetId: string;
  field: DeriveField;
  sheetValue: string;
  appValue: string;
};

export type DeriveCategoryCount = {
  category: string;
  /** 견준 칸 수(빈 칸끼리 포함 안 함) */
  compared: number;
  /** 시트 값 ≠ 앱 계산 값인 칸 수 */
  diff: number;
  /** 시트도 앱도 빈 칸 수 */
  bothEmpty: number;
  /** 칸별 다름 수 */
  byField: Record<DeriveField, number>;
};

export type DeriveCompareResult = {
  rowsChecked: number;
  modelEntries: number;
  counts: DeriveCategoryCount[];
  totalDiff: number;
  totalBothEmpty: number;
  samples: DeriveDiffSample[];
};

export const DERIVE_SAMPLE_MAX = 20;
const clean = (v: unknown): string => String(v ?? '').trim();
/** 화면크기 칸의 '-' 는 빈 칸 표시 */
const cleanScreen = (v: unknown): string => {
  const s = clean(v);
  return s === '-' ? '' : s;
};

export function compareDerived(
  rows: readonly DeriveInputRow[],
  modelEntries: readonly ModelScreenEntry[],
): DeriveCompareResult {
  const byCat = new Map<string, DeriveCategoryCount>();
  const samples: DeriveDiffSample[] = [];
  let totalDiff = 0;
  let totalBothEmpty = 0;

  const get = (category: string): DeriveCategoryCount => {
    let c = byCat.get(category);
    if (!c) {
      c = { category, compared: 0, diff: 0, bothEmpty: 0, byField: { gubun: 0, monitorSpec: 0, screen: 0 } };
      byCat.set(category, c);
    }
    return c;
  };

  const check = (r: DeriveInputRow, field: DeriveField, sheetValue: string, appValue: string) => {
    const c = get(r.category);
    if (sheetValue === '' && appValue === '') {
      c.bothEmpty += 1;
      totalBothEmpty += 1;
      return;
    }
    c.compared += 1;
    if (sheetValue === appValue) return;
    c.diff += 1;
    c.byField[field] += 1;
    totalDiff += 1;
    if (samples.length < DERIVE_SAMPLE_MAX) {
      samples.push({ category: r.category, assetId: clean(r.asset_id), field, sheetValue, appValue });
    }
  };

  for (const r of rows) {
    get(r.category);
    const id = clean(r.asset_id);
    if (r.category === '노트북' || r.category === '데스크탑') {
      check(r, 'gubun', clean(r.gubun_code), deriveGubun(r.category, clean(r.spec_label), id));
    }
    if (r.category === '모니터') {
      check(r, 'monitorSpec', clean(r.spec_label), deriveMonitorSpec(clean(r.brand), cleanScreen(r.screen)));
    }
    if (r.category === '노트북' || r.category === '모니터') {
      check(r, 'screen', cleanScreen(r.screen), deriveScreenInch(clean(r.model), modelEntries));
    }
  }

  return {
    rowsChecked: rows.length,
    modelEntries: modelEntries.length,
    counts: [...byCat.values()],
    totalDiff,
    totalBothEmpty,
    samples,
  };
}

export type DeriveOk = { ok: true; code: 'ok'; message: string; readAt: string; result: DeriveCompareResult };
export type DeriveFail = { ok: false; code: string; message: string };
export type DeriveResult = DeriveOk | DeriveFail;
