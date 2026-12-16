/**
 * 입고 등록할 때 "입고대기에 같은 기기가 있나" 판정 — **순수 파일**(실행 import 는 아래 세 함수뿐, Node 로 바로 돌려 볼 수 있음).
 * 설계 docs/tasks/2026-12-17-receiving-duplicate-check.md — **맨 위 「0-답. 사용자 답」표가 본문보다 우선**.
 *
 * 사용자 답(2026-12-17)
 *  - A1 같은 모델 = **품목 + 모델명**(띄어쓰기·대소문자·하이픈 무시). **브랜드는 안 봄**(구매입력이 브랜드를 늘 빈 칸으로 만듦).
 *    자산번호·시리얼이 같으면 더 센 근거로 따로 알림.
 *  - A2 **기타주변기기는 모델로 안 물음**(같은 랜선이 늘 여러 줄이라 매번 창이 뜸). 자산번호가 같으면 그때는 물음.
 *  - A3 **유형이 달라도 물어봄**(구매입고예정 ↔ 렌탈입고예정) → 유형(kind)은 판정에서 **빼고**, 다를 때는 창에 "유형이 달라요" 표시만.
 *
 * 글자 정리는 **이미 있는 것만 가져다 씀 — 정규식·글자 목록 사본을 여기에 만들지 말 것**(CLAUDE.md 규칙):
 *   modelKey·assetKey = lib/receivingDetail.ts · isGenericModel = lib/salesConfirms/specCompare.ts
 * 시리얼 열쇠도 assetKey(= 앞뒤 공백 떼고 대문자)를 그대로 씁니다(새 정규식 없음).
 */
import { assetKey, modelKey } from '@/lib/receivingDetail';
import { isGenericModel } from '@/lib/salesConfirms/specCompare';

/** 한 번에 서버로 보내는 후보 수(서버도 같은 수로 자름) */
export const DUP_CANDIDATE_MAX = 50;
/** 창에서 한 묶음에 보여 주는 줄 수(넘으면 "외 n건") */
export const DUP_SHOW_MAX = 10;
/** 모델로 묻기 시작하는 가장 짧은 모델명(정리한 글자 기준) */
export const DUP_MODEL_MIN = 3;
/** 「비슷한 모델」로 보는 가장 짧은 겹침 */
export const DUP_MODEL_LIKE_MIN = 6;
/** 시리얼로 묻기 시작하는 가장 짧은 시리얼 */
export const DUP_SERIAL_MIN = 6;
/** 모델로는 묻지 않는 품목(A2) */
export const DUP_SKIP_CATEGORY = '기타주변기기';

/** 지금 등록하려는 것 한 묶음(같은 품목·모델·자산번호·시리얼끼리 하나로 모음) */
export type DupCandidate = {
  /** 묶음 열쇠 — 화면·서버가 같은 규칙으로 만듦(candidateKey) */
  key: string;
  kind: string;
  category: string;
  /** 보여 주기만 함 — 판정에는 안 씀(A1) */
  brand: string;
  model: string;
  assetId: string;
  serialNumber: string;
  /** 이 묶음으로 넣으려는 줄 수(표시만) */
  count: number;
};

/**
 * 입고대기 줄 — **브라우저로 가는 칸은 이것뿐**(칸 이름을 적어 옮겨 담음, 펼치기 금지).
 * 매입가·발주처(구입처)·구매링크·담당자·비고는 **안 보냄** — 어느 줄인지 알아보는 데 필요 없음.
 */
export type DupRow = {
  id: string;
  seq: number;
  kind: string;
  category: string;
  brand: string;
  model: string;
  assetId: string;
  serialNumber: string;
  quantity: number;
  createdAt: string;
};

/** 왜 걸렸나 — 센 차례대로. 한 줄은 한 가지 이유로만 셈 */
export type DupWhy = 'asset' | 'serial' | 'model' | 'modelLike';

export const DUP_WHY_LABEL: Record<DupWhy, string> = {
  asset: '자산번호가 같아요',
  serial: '시리얼이 같아요',
  model: '같은 모델',
  modelLike: '비슷한 모델',
};

export type DupHit = {
  row: DupRow;
  why: DupWhy;
  /** 유형이 다름(구매입고예정 ↔ 렌탈입고예정) — 표시만(A3) */
  kindDiffers: boolean;
};

export type DupGroup = {
  candidate: DupCandidate;
  hits: DupHit[];
};

/** 등록하려는 줄에서 판정에 쓰는 칸만 */
export type DupInput = {
  kind: string;
  category: string;
  brand: string;
  model: string;
  assetId: string;
  serialNumber: string;
};

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** 시리얼 비교 열쇠 — assetKey 와 같은 정리(공백 떼고 대문자). 짧으면 ''(안 비교) */
function serialKeyOf(v: string): string {
  const k = assetKey(v);
  return k.length >= DUP_SERIAL_MIN ? k : '';
}

/** 묶음 열쇠 — 화면과 서버가 같은 규칙으로 만들어야 결과를 짝 지을 수 있음 */
export function candidateKey(c: Pick<DupInput, 'category' | 'model' | 'assetId' | 'serialNumber'>): string {
  return [text(c.category), modelKey(c.model), assetKey(c.assetId), assetKey(c.serialNumber)].join('|');
}

/**
 * 등록하려는 줄들 → 후보 묶음. 같은 품목·모델·자산번호·시리얼은 한 묶음(count 로 셈).
 * 앞에서부터 DUP_CANDIDATE_MAX 개까지만(넘는 묶음은 안 물어봄 — 창이 너무 길어짐).
 */
/**
 * 서로 다른 기기가 DUP_CANDIDATE_MAX 가지를 **넘었나**(= 뒤쪽 줄은 물어보지 못했나).
 * 넘었으면 부른 쪽이 "일부만 비교했어요" 를 띄워야 합니다 —
 * 사용자 답 A4("한 줄이라도 걸리면 전부 멈춤")와 어긋나지 않게 알리는 것.
 */
export function dupCandidatesCapped(inputs: readonly DupInput[]): boolean {
  const keys = new Set<string>();
  for (const raw of inputs) {
    keys.add(
      candidateKey({
        category: text(raw.category),
        model: text(raw.model),
        assetId: text(raw.assetId),
        serialNumber: text(raw.serialNumber),
      }),
    );
    if (keys.size > DUP_CANDIDATE_MAX) return true;
  }
  return false;
}

export function buildDupCandidates(inputs: readonly DupInput[]): DupCandidate[] {
  const out: DupCandidate[] = [];
  const byKey = new Map<string, DupCandidate>();
  for (const raw of inputs) {
    const c: DupCandidate = {
      key: '',
      kind: text(raw.kind),
      category: text(raw.category),
      brand: text(raw.brand),
      model: text(raw.model),
      assetId: text(raw.assetId),
      serialNumber: text(raw.serialNumber),
      count: 1,
    };
    c.key = candidateKey(c);
    const had = byKey.get(c.key);
    if (had) {
      had.count += 1;
      continue;
    }
    if (out.length >= DUP_CANDIDATE_MAX) continue;
    byKey.set(c.key, c);
    out.push(c);
  }
  return out;
}

/**
 * 이 후보를 **모델로** 물어볼 수 있나.
 *  - 품목이 비었거나 기타주변기기면 안 물음(A2 · 붙여넣기는 품목을 비울 수 있음)
 *  - 모델명이 비었거나 정리하면 DUP_MODEL_MIN 글자 미만이면 안 물음
 *  - 모델명이 종류 이름뿐이면('데스크탑'·'노트북' — IT재고 조립PC 모델 칸) 안 물음
 *    → 안 빼면 조립 데스크탑끼리 전부 서로 걸림
 */
export function canMatchByModel(c: Pick<DupCandidate, 'category' | 'model'>): boolean {
  const category = text(c.category);
  if (!category || category === DUP_SKIP_CATEGORY) return false;
  const model = text(c.model);
  if (!model || isGenericModel(model)) return false;
  return modelKey(model).length >= DUP_MODEL_MIN;
}

/** 한쪽이 다른 쪽을 DUP_MODEL_LIKE_MIN 글자 이상 그대로 품음(NT751XHD ⊂ NT751XHD-KR735) */
function modelLike(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= DUP_MODEL_LIKE_MIN && long.includes(short);
}

/**
 * 후보 하나에 걸리는 입고대기 줄. 한 줄은 **한 가지 이유로만**(센 차례 asset → serial → model → modelLike).
 * 자산번호·시리얼은 품목·유형을 안 봄, 모델은 품목만 봄(유형은 A3 로 안 봄).
 */
export function findDupHits(c: DupCandidate, rows: readonly DupRow[]): DupHit[] {
  const candAsset = assetKey(c.assetId);
  const candSerial = serialKeyOf(c.serialNumber);
  const byModel = canMatchByModel(c);
  const candModel = byModel ? modelKey(c.model) : '';
  const candKind = text(c.kind);
  const category = text(c.category);

  const hits: DupHit[] = [];
  for (const row of rows) {
    let why: DupWhy | null = null;
    if (candAsset && assetKey(row.assetId) === candAsset) why = 'asset';
    else if (candSerial && serialKeyOf(row.serialNumber) === candSerial) why = 'serial';
    else if (candModel && text(row.category) === category) {
      const rowModel = modelKey(row.model);
      if (rowModel.length >= DUP_MODEL_MIN && !isGenericModel(row.model)) {
        if (rowModel === candModel) why = 'model';
        else if (modelLike(rowModel, candModel)) why = 'modelLike';
      }
    }
    if (!why) continue;
    hits.push({ row, why, kindDiffers: candKind !== '' && text(row.kind) !== '' && text(row.kind) !== candKind });
  }
  return sortHits(hits);
}

const WHY_ORDER: Record<DupWhy, number> = { asset: 0, serial: 1, model: 2, modelLike: 3 };

/** 센 이유 먼저, 같은 이유면 새로 등록된 것 먼저 */
function sortHits(hits: DupHit[]): DupHit[] {
  return hits.sort((a, b) => {
    const d = WHY_ORDER[a.why] - WHY_ORDER[b.why];
    if (d !== 0) return d;
    if (a.row.createdAt !== b.row.createdAt) return a.row.createdAt < b.row.createdAt ? 1 : -1;
    return b.row.seq - a.row.seq;
  });
}

/** 후보마다 걸린 줄 — **걸린 것이 있는 묶음만** 돌려줌(없으면 빈 목록 = 그냥 등록) */
export function groupDuplicates(candidates: readonly DupCandidate[], rows: readonly DupRow[]): DupGroup[] {
  const groups: DupGroup[] = [];
  for (const candidate of candidates) {
    const hits = findDupHits(candidate, rows);
    if (hits.length > 0) groups.push({ candidate, hits });
  }
  return groups;
}

/** 걸린 줄 수(묶음이 여럿이면 같은 줄이 두 번 셀 수 있어 id 로 모음) */
export function dupRowCount(groups: readonly DupGroup[]): number {
  const ids = new Set<string>();
  for (const g of groups) for (const h of g.hits) ids.add(h.row.id);
  return ids.size;
}

/** 걸린 줄이 있는 등록 줄 수(여러 줄 등록일 때 "20줄 중 3줄") */
export function dupInputCount(groups: readonly DupGroup[]): number {
  let n = 0;
  for (const g of groups) n += g.candidate.count;
  return n;
}

/** 창 제목 줄에 쓰는 묶음 이름 — '모니터 · LG 27GL850'(브랜드는 적혀 있을 때만) */
export function dupCandidateLabel(c: DupCandidate): string {
  const parts = [c.category || '품목 없음', [c.brand, c.model].filter(Boolean).join(' ') || '모델명 없음'];
  return parts.join(' · ');
}

/** 자산번호가 같은 줄이 하나라도 있나(더 센 경고 — 빨간 띠) */
export function hasAssetHit(groups: readonly DupGroup[]): boolean {
  return groups.some((g) => g.hits.some((h) => h.why === 'asset'));
}
