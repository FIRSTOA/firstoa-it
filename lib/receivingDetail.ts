/**
 * 입고 대장 세부구분(K) — 순수 파일(서버 전용 아님, 화면·서버가 같이 씀). 설계 2026-12-03-receiving-gubun-stats K1~K4·T6.
 * 세부 정하기는 receivingDetailOf 한 곳, 통계(lib/receivingStats.ts)·표·카드·칩이 같은 열쇠를 씀.
 */
import { bucketOf, whatOf } from '@/lib/inventory/assetWhat';
import type { ReceivingEntry } from '@/lib/receiving';
import type { Asset } from '@/lib/types';

/** IT재고 지금 값 중 입고 줄의 세부를 정하는 데 쓰는 것(자산번호 → 값). 키 = assetKey(번호) */
export type ReceivingLiveItem = { category: string; gubunCode: string; specLabel: string; screen: string; model: string };
export type ReceivingLive = {
  byAsset: Record<string, ReceivingLiveItem>;
  /** 모니터 모델(modelKey) → 화면크기('27인치'). 같은 모델이 3대 이상이고 한 값이 2/3 이상일 때만 */
  inchByModel: Record<string, string>;
};

export type ReceivingDetail = {
  bucket: string;
  from: 'spec' | 'screen' | 'modelText' | 'stock' | 'stockModel' | 'model' | 'none';
};

/** 표 칸 title 용 — 어디서 정했는지 쉬운 말 */
export const DETAIL_FROM_LABEL: Record<ReceivingDetail['from'], string> = {
  spec: '입고 때 적은 사양으로 계산',
  screen: '입고 줄의 화면크기 칸',
  modelText: '모델명 글에 적힌 인치',
  stock: 'IT재고 같은 자산번호의 값',
  stockModel: 'IT재고의 같은 모델 인치',
  model: '모델명(구분을 못 구함)',
  none: '알 수 없음',
};

export const UNKNOWN_BUCKET = '(미상)';

const PC = new Set(['노트북', '데스크탑']);

/** 자산번호 비교 열쇠(공백·대소문자 무시) */
export function assetKey(assetId: string): string {
  return String(assetId ?? '').trim().toUpperCase();
}

/** 모델명 비교 열쇠(영숫자·한글만 소문자) */
export function modelKey(model: string): string {
  return String(model ?? '').toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
}

function fmtInch(n: number): string {
  return `${Number.isInteger(n) ? n : n.toFixed(1)}인치`;
}

/**
 * 인치 글자 → 'NN인치' (소수 한 자리 허용), 못 읽으면 ''.
 *  글 전체가 숫자(+단위)면 단위는 없어도 됨('27'). 글 안에서 찾을 땐 단위(인치·형·"·inch)가 꼭 있어야 하고
 *  바로 앞이 영문·숫자면 안 읽음(모델 코드 LS27… 의 숫자를 인치로 보지 않음). 10~99.9 만.
 */
export function inchLabel(text: string): string {
  const s = String(text ?? '').trim();
  if (!s) return '';
  const full = /^(\d{2}(?:\.\d)?)\s*(?:인치|형|"|”|″|inch|in)?$/i.exec(s);
  if (full) return fmtInch(Number(full[1]));
  const part = /(?<![0-9A-Za-z.])(\d{2}(?:\.\d)?)\s*(?:인치|형|"|”|″|inch)(?![A-Za-z])/i.exec(s);
  if (part) return fmtInch(Number(part[1]));
  return '';
}

type DetailInput = Pick<ReceivingEntry, 'category' | 'model' | 'screen' | 'assetId' | 'specLabel'>;

/**
 * 입고 줄의 세부구분 — K3 순서.
 *  PC(노트북·데스크탑) = ① 그 줄 사양 → gubunOf(② 배포부터, ① 은 안 넘김) ② IT재고 같은 자산번호(같은 품목)의 구분 ③ 모델명(bucketOf 규칙)
 *  모니터 = ① screen 칸 ② 모델명 글의 인치 ③ IT재고 같은 자산번호의 화면크기 ④ inchByModel ⑤ '(미상)'
 *  그 밖(빔·기타) = 모델명. 다른 품목의 IT재고 값은 쓰지 않음.
 */
export function receivingDetailOf(
  e: DetailInput,
  live?: ReceivingLive,
  gubunOf?: (cat: '노트북' | '데스크탑', label: string) => string,
): ReceivingDetail {
  const category = e.category;
  const model = (e.model ?? '').trim();
  const stock = live?.byAsset[assetKey(e.assetId)];
  const sameCat = stock && stock.category === category ? stock : undefined;

  if (category === '모니터') {
    const a = inchLabel(e.screen);
    if (a) return { bucket: a, from: 'screen' };
    const b = inchLabel(model);
    if (b) return { bucket: b, from: 'modelText' };
    const c = sameCat ? inchLabel(sameCat.screen) : '';
    if (c) return { bucket: c, from: 'stock' };
    const d = live?.inchByModel[modelKey(model)];
    if (d) return { bucket: d, from: 'stockModel' };
    return { bucket: UNKNOWN_BUCKET, from: 'none' };
  }

  if (PC.has(category)) {
    const label = (e.specLabel ?? '').trim();
    if (label && gubunOf) {
      const g = gubunOf(category as '노트북' | '데스크탑', label).trim();
      if (g) return { bucket: g, from: 'spec' };
    }
    const g2 = sameCat?.gubunCode.trim();
    if (g2) return { bucket: g2, from: 'stock' };
    const bucket = bucketOf(category, { detailCode: '', specLabel: '', model });
    return { bucket, from: model ? 'model' : 'none' };
  }

  const bucket = bucketOf(category, { detailCode: '', specLabel: '', model });
  return { bucket, from: model ? 'model' : 'none' };
}

/** 대수 — 기타주변기기는 수량, 그 밖은 1줄 = 1대 */
export function unitsOf(e: Pick<ReceivingEntry, 'category' | 'quantity'>): number {
  if (e.category !== '기타주변기기') return 1;
  const q = Number(e.quantity);
  return Number.isFinite(q) ? Math.max(0, Math.trunc(q)) : 1;
}

export type ReceivingView = {
  kind: string | null;
  status: string | null;
  categories: string[];
  details: string[];
  term: string;
  /** 입고대기인데 자산번호 꼴이 이상한 줄만 보기(기본 false) */
  oddAsset?: boolean;
};

/**
 * IT 자산번호 꼴 — **영문 1글자 + 숫자 4개**(`A0001`·`P1024`).
 * `lib/inventory/assetIdDup.isOddAssetId`(영문이 하나도 없는 번호)와는 **다른 규칙**이라 사본이 아닙니다 —
 * 그쪽은 "겹침을 셀 때 뺄 값"이고, 이쪽은 "입고 대장에 잘못 적힌 번호"예요.
 */
const RECEIVING_ASSET_ID_SHAPE = /^[A-Za-z]\d{4}$/;

/**
 * 입고대기인데 자산번호 꼴이 안 맞는 줄 — 지울 후보
 * (2026-12-30 사용자 "자산번호 영문1글자숫자4개 아닌 … 대기중에서 지워", 보기 `AUTO-261021-A7M1`).
 *
 * **빈 칸은 안 셉니다** — 입고대기는 번호를 나중에 붙여도 되는 정상 줄이에요.
 * **입고완료 줄도 안 셉니다** — 거기 붙은 `AUTO-` 는 소모품(기타주변기기) 자동 번호라
 * 지우면 입고 기록이 사라집니다(사용자 답 2026-12-30 "입고대기만").
 */
export function hasOddReceivingAssetId(e: Pick<ReceivingEntry, 'status' | 'assetId'>): boolean {
  if (e.status !== RECEIVING_PENDING_STATUS) return false;
  const id = String(e.assetId ?? '').trim();
  return id !== '' && !RECEIVING_ASSET_ID_SHAPE.test(id);
}

type FilterEntry = Pick<ReceivingEntry, 'kind' | 'status' | 'category' | 'assetId' | 'model' | 'brand' | 'vendor' | 'quantity'>;
type DetailOfFn<T> = (e: T) => ReceivingDetail | undefined;

function matches<T extends FilterEntry>(e: T, view: ReceivingView, detailOf: DetailOfFn<T>, skip?: 'categories' | 'details'): boolean {
  if (view.oddAsset && !hasOddReceivingAssetId(e)) return false;
  if (view.kind && e.kind !== view.kind) return false;
  if (view.status && e.status !== view.status) return false;
  if (skip !== 'categories' && view.categories.length > 0 && !view.categories.includes(e.category)) return false;
  if (skip !== 'details' && view.details.length > 0) {
    const b = detailOf(e)?.bucket ?? UNKNOWN_BUCKET;
    if (!view.details.includes(b)) return false;
  }
  const term = view.term.trim().toLowerCase();
  if (term) {
    const hay = `${e.assetId} ${e.model} ${e.brand} ${e.vendor}`.toLowerCase();
    if (!hay.includes(term)) return false;
  }
  return true;
}

/** 지금 필터로 보이는 줄 */
export function filterReceiving<T extends FilterEntry>(entries: readonly T[], view: ReceivingView, detailOf: DetailOfFn<T>): T[] {
  return entries.filter((e) => matches(e, view, detailOf));
}

/** 아직 입고 안 된 줄(입고대기) — 목록 맨 위에 둘 것(사용자 2026-12-17 "입고 아직안된 리스트는 항상 제일 위에") */
export const RECEIVING_PENDING_STATUS = '입고대기';

/**
 * **아직 입고 안 된 줄을 맨 위로.** 그 안의 차례와 아래쪽 차례는 **그대로**(서버가 준 등록 최신순) —
 * 두 덩이로 나눠 붙이기만 하므로 같은 상태끼리는 순서가 안 바뀝니다(안정).
 * 거르기·검색을 걸어도 늘 위에 오게 `filterReceiving` **뒤**에 한 번 적용합니다.
 * 숫자(표시 n건·상태별 대수)는 차례와 상관없으므로 영향 없음.
 */
export function pendingReceivingFirst<T extends Pick<FilterEntry, 'status'>>(rows: readonly T[]): T[] {
  const pending: T[] = [];
  const rest: T[] = [];
  for (const r of rows) (r.status === RECEIVING_PENDING_STATUS ? pending : rest).push(r);
  return pending.length === 0 || rest.length === 0 ? [...rows] : [...pending, ...rest];
}

/**
 * dim(품목 또는 세부) 필터만 빼고 나머지는 그대로 둔 채, 그 dim 이 value 인 줄의 **대수** —
 * 카드·칩 숫자("다른 걸 그대로 두고 이것만 바꾸면 몇 대"). lib/filters.ts countExcluding 방식.
 */
export function countReceivingExcluding<T extends FilterEntry>(
  entries: readonly T[],
  view: ReceivingView,
  detailOf: DetailOfFn<T>,
  dim: 'categories' | 'details',
  value: string,
): number {
  let n = 0;
  for (const e of entries) {
    if (!matches(e, view, detailOf, dim)) continue;
    const mine = dim === 'categories' ? e.category : (detailOf(e)?.bucket ?? UNKNOWN_BUCKET);
    if (mine !== value) continue;
    n += unitsOf(e);
  }
  return n;
}

/**
 * IT재고(지금 값)에서 입고 줄 세부 정하기에 쓸 값을 뽑음 — 화면·서버 공용 순수 함수.
 * byAsset = 요청한 자산번호만(같은 번호가 여러 탭이면 먼저 나온 것), inchByModel = 모니터 모델별 대표 인치.
 */
export function buildReceivingLive(assets: readonly Asset[], assetIds: readonly string[]): ReceivingLive {
  const wanted = new Set(assetIds.map(assetKey).filter(Boolean));
  const byAsset: Record<string, ReceivingLiveItem> = {};
  const perModel = new Map<string, Map<string, number>>();
  for (const a of assets) {
    const key = assetKey(a.assetId);
    if (key && wanted.has(key) && !byAsset[key]) {
      const w = whatOf(a);
      byAsset[key] = {
        category: a.category,
        gubunCode: (a.gubunCode ?? '').trim(),
        specLabel: w.specLabel,
        screen: (a.screen ?? '').trim(),
        model: (a.model ?? '').trim(),
      };
    }
    if (a.category === '모니터') {
      const mk = modelKey(a.model ?? '');
      const inch = inchLabel(a.screen ?? '');
      if (mk && inch) {
        const m = perModel.get(mk) ?? new Map<string, number>();
        m.set(inch, (m.get(inch) ?? 0) + 1);
        perModel.set(mk, m);
      }
    }
  }
  const inchByModel: Record<string, string> = {};
  for (const [mk, m] of perModel) {
    let total = 0;
    let best = '';
    let bestN = 0;
    for (const [inch, n] of m) {
      total += n;
      if (n > bestN) {
        best = inch;
        bestN = n;
      }
    }
    if (total >= 3 && bestN * 3 >= total * 2) inchByModel[mk] = best;
  }
  return { byAsset, inchByModel };
}
