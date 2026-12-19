import 'server-only';
import { revalidateTag, unstable_cache } from 'next/cache';
import type { Asset } from '@/lib/types';
import { readInventoryAssets } from './readSource';
import { isQuotaFailure } from './tabRead';

/**
 * 자산번호 → 핵심 정보(시리얼·모델·사양·구분) 색인. IT재고 5개 탭을 매번 읽으면 구글시트
 * 분당 읽기 한도에 걸려 조회가 가끔 실패해서(출고 준비 완료 보고), 서버 인스턴스끼리 공유되는
 * 캐시(5분)에 작게 담아 둡니다. 한 탭이라도 못 읽으면 캐시하지 않습니다(빈 결과가 굳지 않게).
 */
export type AssetBrief = {
  assetId: string;
  category: string;
  brand: string;
  model: string;
  serialNo: string;
  specLabel: string; // 합쳐진 사양(예: I7/12/16/512/X/4050)
  gubun: string; // 구분(예: I5고사노)
};

/**
 * 한 번에 읽기 — 구글 읽기 1회(5탭 batchGet), 예전엔 탭마다 1회. 못 읽은 탭이 전부 읽기 한도(429)면
 * 4초·8초 뒤 두 번까지 다시(예전 탭별 재시도와 같은 간격), 그래도 못 읽었거나 다른 이유면 throw(빈 결과를 캐시하지 않게).
 *
 * ③ W-E1 ⓖ(2026-12-19): 읽기 입구 한 곳으로 — 'asset-index' 스위치를 켜면 앱 DB 한 번을 읽습니다.
 * 칸 묶음 'list' 로 넉넉합니다(AssetBrief 가 쓰는 assetId·category·brand·model·serialNo·specLabel·gubunCode 가 전부 'list' 안).
 * 앱 DB 읽기는 실패해도 던지지 않고 failed 를 다섯 탭으로 채워 주므로, 아래 throw 가 **빈 색인이 굳는 것**을 그대로 막습니다
 * (DB 실패는 429 가 아니라 다시 시도하지 않고 바로 throw — 예전 "한도가 아닌 실패"와 같은 길).
 */
async function readAllTabs(): Promise<Asset[]> {
  for (let attempt = 0; ; attempt++) {
    const read = await readInventoryAssets('asset-index', { fields: 'list' });
    if (read.failed.length === 0) return read.assets;
    if (attempt < 2 && read.failed.every(isQuotaFailure)) {
      await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
      continue;
    }
    throw new Error(`IT재고 ${read.failed.map((f) => f.tab).join('·')} 탭을 못 읽었어요: ${read.failed[0].message}`);
  }
}

async function buildIndex(): Promise<Record<string, AssetBrief[]>> {
  const out: Record<string, AssetBrief[]> = {};
  for (const a of await readAllTabs()) {
    const id = a.assetId.trim().toUpperCase();
    if (!id) continue;
    (out[id] ??= []).push({
      assetId: id,
      category: a.category,
      brand: a.brand,
      model: a.model,
      serialNo: a.serialNo,
      specLabel: a.specLabel ?? '',
      gubun: a.gubunCode || '',
    });
  }
  return out;
}

/** 색인 캐시 이름표 — 앱이 IT재고의 사양·모델·시리얼을 바꾼 뒤 forgetAssetBriefs 가 이것으로 무효화(설계 pc-spec-edit G13) */
export const ASSET_INDEX_TAG = 'it-asset-brief-index';

const cachedIndex = unstable_cache(buildIndex, ['it-asset-brief-index-v2'], { revalidate: 300, tags: [ASSET_INDEX_TAG] });

let memo: { at: number; index: Record<string, AssetBrief[]> } | null = null;

/**
 * 앱이 IT재고 시트의 사양(PC라벨)·모델명·제조사·시리얼을 바꾼 **뒤**(쓰기 성공 뒤) 부름 — 확인서 빈 칸 채우기·출고 준비 기기 조회가
 * 옛 값을 안 보게. 같은 서버의 memo 를 비우고 서버끼리 같이 쓰는 캐시(unstable_cache)를 tag 로 무효화.
 * 다른 서버 인스턴스의 memo 는 최대 5분 옛 값(설계 R5 — 받아들임).
 * **서버 액션·라우트 안에서만** 부를 것(revalidateTag 는 화면 그리는 중엔 못 씀). 또 Next 15 는 서버 액션 안에서 revalidateTag 를 부르면
 * 그 액션을 부른 화면(page)을 응답에 다시 그림 — page 에서 시트를 읽는 화면이면 그만큼 읽기가 늘어남.
 * 무효화가 실패해도 시트 쓰기는 이미 성공이라 저장을 실패로 바꾸지 않고 서버 로그만 남김(최대 5분 옛 값).
 */
export function forgetAssetBriefs(): void {
  memo = null;
  try {
    revalidateTag(ASSET_INDEX_TAG);
  } catch (err) {
    console.error('[asset-index] IT재고 색인 무효화 실패(최대 5분 옛 값):', err instanceof Error ? err.message : String(err));
  }
}

/**
 * 같은 자산번호가 여러 탭(예: P1024 노트북·모니터)에 있으면 전부 돌려줍니다.
 * hint(일정 품목 글자)에 맞는 품목을 맨 앞에, 그 외엔 노트북·데스크탑 먼저.
 */
export async function findAssetBriefs(assetId: string, hint = ''): Promise<AssetBrief[]> {
  const key = assetId.trim().toUpperCase();
  if (!key) return [];
  if (!memo || Date.now() - memo.at > 300_000) {
    memo = { at: Date.now(), index: await cachedIndex() };
  }
  const list = [...(memo.index[key] ?? [])];
  const score = (c: string) => {
    const hinted =
      (c === '노트북' && /노트북|사노|설노|맥북|갤럭시북|그램/.test(hint)) ||
      (c === '데스크탑' && /데스크|사데|설데|PC/i.test(hint)) ||
      (c === '모니터' && /모니터/.test(hint)) ||
      (c === '빔프로젝트' && /빔|프로젝터/.test(hint));
    return (hinted ? 0 : 10) + ['노트북', '데스크탑', '모니터', '빔프로젝트', '기타주변기기'].indexOf(c);
  };
  return list.sort((a, b) => score(a.category) - score(b.category));
}
