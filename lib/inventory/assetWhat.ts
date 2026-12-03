import type { Asset } from '@/lib/types';
import type { TabReadFailure } from '@/lib/stocktake';

/**
 * 자산 한 대가 "무엇인지" — 구분 + 사양 + 모델 (설계 2026-12-02-asset-history-spec-forecast H1).
 * 순수 파일(서버 전용 아님 — 화면도 import). 재고 현황판 세부구분 식(bucketOf)을 자산 이력·집계가 같이 씀.
 */
export type AssetWhat = { detailCode: string; specLabel: string; model: string };

export type LiveWhatResult =
  | { ok: true; byAsset: Record<string, AssetWhat & { category: string }>; failed: TabReadFailure[] }
  | { ok: false; error: string };

type WhatInput = Pick<Asset, 'category' | 'gubunCode' | 'specLabel' | 'model' | 'screen' | 'subItem'>;

const PC = new Set(['노트북', '데스크탑']);

const t = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/**
 * H1: 노트북·데스크탑 = 구분(A) + 사양(B), 모니터 = 화면크기 + 사양(비면 모델명), 그 밖 = 품목(기타주변기기)·모델명(빔).
 * detailCode 가 빈 PC 는 '' 로 둠(화면이 "구분 없음"으로 보여 줌) — bucketOf 는 예전처럼 모델명으로 묶음.
 * 빈 입력·undefined 에도 던지지 않음(전부 '').
 */
export function whatOf(a: Partial<WhatInput> | null | undefined): AssetWhat {
  const category = t(a?.category);
  const model = t(a?.model);
  const specLabel = t(a?.specLabel);
  if (category === '모니터') {
    const screen = t(a?.screen);
    return { detailCode: screen === '-' ? '' : screen, specLabel: specLabel || model, model };
  }
  const detail = t(a?.gubunCode) || t(a?.subItem) || (PC.has(category) ? '' : model);
  return { detailCode: detail, specLabel, model };
}

/** 지금 buildCategoryBreakdown 의 세부구분 식과 글자까지 같음 */
export function bucketOf(category: string, w: AssetWhat): string {
  if (category === '모니터') return w.detailCode.trim() || '(미상)';
  return w.detailCode.trim() || w.model.trim() || '(미상)';
}

/** 기록된 값이 하나도 없는가 */
export function isEmptyWhat(w: AssetWhat): boolean {
  return !w.detailCode && !w.specLabel && !w.model;
}
