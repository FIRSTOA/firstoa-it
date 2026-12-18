import 'server-only';

/**
 * 모델 사전 읽기 — 앱 DB 사본(it_stock_model_screen)을 읽어 순수 `buildModelDict` 에 넣는 **한 곳**.
 * ①단계(견주기)는 **읽기만**입니다(구글시트 호출 0 · 쓰기 0). 쓰기 함수는 ③단계에서 이 파일에 더합니다.
 */
import { readModelScreenRows } from '@/lib/inventory/assetStore';
import { buildModelDict, dictRowFromSheet, type DictSourceRow, type ModelDict } from '@/lib/inventory/modelScreen';

export type LoadedModelDict = {
  dict: ModelDict;
  /** 사본 줄 수(모델명이 빈 줄 포함) */
  mirrorRows: number;
  /** 줄 갱신 시각 중 가장 늦은 것(담은 때 어림) — ISO */
  latestAt: string | null;
};

export async function readModelDict(): Promise<LoadedModelDict> {
  const rows = await readModelScreenRows();
  const src: DictSourceRow[] = [];
  let latestAt: string | null = null;
  for (const r of rows) {
    const s = dictRowFromSheet(r.model_raw, r.screen, Number(r.sheet_row));
    if (s) src.push(s);
    const at = r.imported_at ?? r.updated_at;
    if (at && (!latestAt || at > latestAt)) latestAt = at;
  }
  return { dict: buildModelDict(src), mirrorRows: rows.length, latestAt };
}
