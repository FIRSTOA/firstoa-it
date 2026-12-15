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
 * 모니터 부가기능(2026-12-15 사용자 "품목밑에 부가기능 으로 커브드 높이조절 틸트 스위블 피벗 같은거 추가해서 넣어줘 일반모니터랑 따로 보이게").
 * 시트에 부가기능 칸이 따로 없어 **사양(B)칸 글**에서만 읽는 순수 함수 — 사양(B) = 제조사(I) + 화면크기(A) 수식이라
 * 사람이 제조사 칸에 적어 둔 `LG 커브드`·`삼성 높이조절`이 그대로 들어옴(새 부가기능도 제조사 칸에 그렇게 적으면 바로 잡힘).
 * (시트 C칸 '높이변경'은 거의 비어 있고 값이 들쭉날쭉해 쓰지 않음 — 실측 1,585줄 빈칸·사양 글자와 40줄 어긋남)
 * 구분 글자·필터 값·칩 목록이 모두 이 목록을 쓰므로 **낱말을 더하거나 뺄 때는 여기 하나만** 고칠 것.
 */
export const MONITOR_FEATURES = ['커브드', '높이조절', '틸트', '스위블', '피벗'] as const;
export type MonitorFeature = (typeof MONITOR_FEATURES)[number];

/** 낱말마다 시트에 적힐 수 있는 글자 — 붙이는 차례는 MONITOR_FEATURES 순서 */
const FEATURE_RE: Record<MonitorFeature, RegExp> = {
  커브드: /커브/,
  높이조절: /높이\s*(조절|조정|변경)/,
  틸트: /틸트|tilt/i,
  스위블: /스위블|스위벨|swivel/i,
  피벗: /피벗|pivot/i,
};

/** 사양(B)칸 글에 든 부가기능 — 없으면 빈 배열(= 일반 모니터) */
export function monitorFeaturesOf(text: unknown): MonitorFeature[] {
  const s = t(text);
  if (!s) return [];
  return MONITOR_FEATURES.filter((f) => FEATURE_RE[f].test(s));
}

/** 구분 글자에 붙일 부가기능 — 여러 개면 `커브드·피벗`, 없으면 '' (= 일반 모니터) */
export function monitorKindOf(text: unknown): string {
  return monitorFeaturesOf(text).join('·');
}

/**
 * H1: 노트북·데스크탑 = 구분(A) + 사양(B), 모니터 = 화면크기 + 부가기능 + 사양(비면 모델명), 그 밖 = 품목(기타주변기기)·모델명(빔).
 * detailCode 가 빈 PC 는 '' 로 둠(화면이 "구분 없음"으로 보여 줌) — bucketOf 는 예전처럼 모델명으로 묶음.
 * 빈 입력·undefined 에도 던지지 않음(전부 '').
 */
export function whatOf(a: Partial<WhatInput> | null | undefined): AssetWhat {
  const category = t(a?.category);
  const model = t(a?.model);
  const specLabel = t(a?.specLabel);
  if (category === '모니터') {
    const screen = t(a?.screen);
    const size = screen === '-' ? '' : screen;
    // 부가기능은 사양(B)칸 글에서만(없으면 모델명) — 화면크기가 비면 부가기능만, 둘 다 없으면 예전처럼 ''
    const kind = monitorKindOf(specLabel || model);
    const detailCode = size && kind ? `${size} ${kind}` : size || kind;
    return { detailCode, specLabel: specLabel || model, model };
  }
  const detail = t(a?.gubunCode) || t(a?.subItem) || (PC.has(category) ? '' : model);
  return { detailCode: detail, specLabel, model };
}

/**
 * 부가기능을 뗀 구분(`27인치 높이조절` → `27인치`) — **부가기능을 모르는 쪽과 숫자를 묶을 때만** 씁니다.
 * 지금 쓰는 곳은 입고 📊 통계 한 곳(입고 대장엔 부가기능 칸이 없어 모니터가 인치로만 나옴 — 같은 인치가 두 줄로 갈라지지 않게).
 * 재고 현황판·출고 예정·자산 이력·영업웹 창구는 부가기능이 붙은 구분을 그대로 씁니다.
 */
export function bucketWithoutFeatures(category: string, bucket: string): string {
  if (category !== '모니터') return bucket;
  const kind = monitorKindOf(bucket);
  if (!kind || !bucket.endsWith(kind)) return bucket;
  return bucket.slice(0, bucket.length - kind.length).trim() || bucket;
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
