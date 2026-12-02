/**
 * 입고완료 처리 창(components/receiving/ReceivingCompleteModal.tsx)의 "📷 사진으로 스캔해서 채우기" —
 * 사진마다 읽은 자산번호·시리얼을 **어느 줄에 넣을지** 정하는 규칙. 화면·외부 호출 없는 순수 함수.
 *
 * 2026-12-02 사용자 신고 "입고대장에서 20개 선택 후 사진으로 스캔해서 채우기 하는데 잘 안 들어감". 예전 방식
 * (사진 한 장 끝날 때마다 setRows 함수 안에서 커서를 한 칸씩 옮김)의 문제:
 *  - 못 읽은·읽기 실패 사진은 조용히 빠지고 뒤 사진이 한 줄씩 당겨 들어감 → 안내는 "n장 못 읽음" 숫자뿐이라
 *    어느 사진(기기)이 빠졌는지 모름, 줄과 기기가 어긋남.
 *  - 그 자산번호가 이미 적힌 줄이 있어도 빈 줄을 하나 더 씀(같은 번호 두 줄 + 다른 기기 줄이 빔).
 *    같은 스티커를 두 번 찍어도 두 줄.
 *  - 고른 줄의 모델이 여럿이어도 사진 순서대로만 넣음 → 다른 모델 줄에 들어감.
 *  - 커서·건너뜀 수를 setState 함수 안에서 바꿈 → 개발 모드(StrictMode 가 그 함수를 두 번 부름)에선 한 줄씩
 *    건너뛰고, 넘친 사진은 안내 숫자에 안 잡힘(함수가 안내를 만든 뒤에 돎).
 * 지금: 스캔 시작 때 줄 사본 + 지금까지 읽은 사진 전부 → 이 함수가 처음부터 다시 계산(같은 입력 = 같은 결과),
 * 사진마다 결과(outcomes)를 돌려줘 화면이 "n번째 사진: 이유"를 보여 줌.
 *
 * 사진마다, 위에서부터 먼저 맞는 것:
 *  ① 읽기 실패 → error / 자산번호를 못 읽었거나 꼴이 아님 → unreadable  (줄을 안 씀)
 *  ② 이번에 고른 앞 사진과 같은 자산번호 → duplicate
 *  ③ 그 자산번호가 이미 적힌 줄 → already (그 줄 시리얼이 비었으면 채움 — 빈 줄을 안 씀)
 *  ④ 시리얼이 같은 빈 줄(등록 때 시리얼을 적어 둔 줄) → filled by 'serial'
 *  ⑤ 빈 줄의 모델이 두 가지 이상일 때만: 사진에서 읽은 모델과 맞는 첫 빈 줄 → filled by 'model'
 *  ⑥ 남은 사진은 남은 빈 줄에 위에서부터 → filled by 'order'
 *     (빈 줄 모델이 한 가지뿐이면 ⑤ 없이 전부 여기 — 예전과 같은 자리)
 *  ⑦ 빈 줄이 없으면 → noRoom
 *
 * import 없음 + 지울 수 있는 TypeScript 문법만 — Node 24 가 이 파일을 바로 불러 시나리오를 돌려 볼 수 있게.
 * 자산번호 꼴 검사는 부르는 쪽이 넘김(lib/stocktake.ts isLikelyAssetId — 실재고 조사 스캔과 같은 기준).
 */

export type ScanRow = { id: string; model: string; assetId: string; serialNumber: string };

/** 사진 한 장을 읽은 결과(photo = 고른 순서, 1부터) */
export type PhotoScan =
  | { photo: number; ok: true; assetId: string; serialNumber: string; model: string }
  | { photo: number; ok: false; error: string };

export type FillBy = 'serial' | 'model' | 'order';

export type PhotoOutcome =
  | { photo: number; kind: 'filled'; rowId: string; assetId: string; by: FillBy }
  | { photo: number; kind: 'already'; rowId: string; assetId: string }
  | { photo: number; kind: 'duplicate'; assetId: string; samePhoto: number }
  | { photo: number; kind: 'unreadable'; raw: string }
  | { photo: number; kind: 'error'; error: string }
  | { photo: number; kind: 'noRoom'; assetId: string };

export type ApplyOptions<T extends ScanRow> = {
  /** 자산번호 꼴인지(isLikelyAssetId) */
  isAssetId: (value: string) => boolean;
  /** 자산번호를 받는 줄인지(기타주변기기 줄은 false — 스캔이 안 씀) */
  needsAsset: (row: T) => boolean;
};

export type ApplyResult<T extends ScanRow> = {
  rows: T[];
  /** scans 와 같은 순서·같은 길이 */
  outcomes: PhotoOutcome[];
  /** 빈 줄의 모델이 두 가지 이상이었음 — 'order' 로 넣은 줄은 모델을 사람이 확인해야 함 */
  multiModel: boolean;
};

/** 자산번호 비교 열쇠(앞뒤 공백·대소문자 무시) */
export function assetKey(value: string): string {
  return String(value ?? '').trim().toUpperCase();
}

/**
 * OCR 이 읽은 자산번호를 줄에 넣을 모양으로. "p3613"·"P 3613"·"P-3613" → "P3613"(글자 1~3 과 숫자 사이 기호 하나만 뗌).
 * 그래도 자산번호 꼴이 아니면 ''.
 */
export function normalizeScannedAssetId(raw: string, isAssetId: (value: string) => boolean): string {
  const s = String(raw ?? '').normalize('NFKC').trim().toUpperCase();
  if (!s) return '';
  const m = /^([A-Z]{1,3})[\s\-_.]?(\d{3,6})$/.exec(s);
  const joined = m ? `${m[1]}${m[2]}` : s;
  return isAssetId(joined) ? joined : '';
}

/** 시리얼 비교 열쇠 — 대문자·공백·하이픈 무시. 5글자 미만은 비교 안 함('') */
function serialKey(value: string): string {
  const k = String(value ?? '')
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[\s_\-‐-―−－]+/g, '');
  return k.length >= 5 ? k : '';
}

/** 모델명 자리에 적힌 종류 이름(모델 정보 없음) — lib/salesConfirms/specCompare.ts GENERIC_MODEL_RE 와 같은 말들 */
const GENERIC_MODEL_RE =
  /^(데스크탑|데스크톱|desktop|노트북|notebook|laptop|모니터|monitor|pc|본체|조립pc|조립|컴퓨터|미니pc|올인원|일체형pc|일체형|태블릿|tablet)$/;

/** 모델 비교 열쇠 — NFKC·소문자·공백·하이픈 뗌, 종류 이름뿐이면 '' */
function modelKey(value: string): string {
  const k = String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s_\-‐-―−－]+/g, '');
  return GENERIC_MODEL_RE.test(k) ? '' : k;
}

/** 모델 번호처럼 생긴 조각(영문·숫자가 섞인 5글자 이상) */
function modelTokens(value: string): string[] {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^0-9a-z]+/)
    .filter((t) => t.length >= 5 && /\d/.test(t) && /[a-z]/.test(t));
}

/**
 * 줄의 모델과 사진에서 읽은 모델이 같은 모델인지 — 빡빡하게(애매하면 false → 순서대로 넣음).
 * 같음 / 한쪽이 다른 쪽을 6글자 이상 그대로 품음("15Z90S" ⊂ "15Z90S-GA5PK") / 모델 번호 조각이 다른 쪽에 들어 있음("그램 15Z90S").
 */
export function modelsMatch(rowModel: string, photoModel: string): boolean {
  const a = modelKey(rowModel);
  const b = modelKey(photoModel);
  if (!a || !b) return false;
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length >= 6 && long.includes(short)) return true;
  return modelTokens(rowModel).some((t) => b.includes(t)) || modelTokens(photoModel).some((t) => a.includes(t));
}

export function applyPhotoScans<T extends ScanRow>(
  rows: readonly T[],
  scans: readonly PhotoScan[],
  opts: ApplyOptions<T>,
): ApplyResult<T> {
  const next: T[] = rows.map((r) => ({ ...r }));
  const outcomes: (PhotoOutcome | null)[] = scans.map(() => null);
  const isEmpty = (r: T) => opts.needsAsset(r) && !r.assetId.trim();
  const firstPhotoByAsset = new Map<string, number>();
  type Pending = { index: number; photo: number; assetId: string; serialNumber: string; model: string };
  const pending: Pending[] = [];

  const fill = (at: number, p: Pending, by: FillBy) => {
    const row = next[at];
    next[at] = { ...row, assetId: p.assetId, serialNumber: p.serialNumber || row.serialNumber };
    outcomes[p.index] = { photo: p.photo, kind: 'filled', rowId: row.id, assetId: p.assetId, by };
  };

  scans.forEach((s, index) => {
    // ①
    if (!s.ok) {
      outcomes[index] = { photo: s.photo, kind: 'error', error: s.error };
      return;
    }
    const assetId = normalizeScannedAssetId(s.assetId, opts.isAssetId);
    if (!assetId) {
      outcomes[index] = { photo: s.photo, kind: 'unreadable', raw: String(s.assetId ?? '').trim() };
      return;
    }
    // ②
    const key = assetKey(assetId);
    const samePhoto = firstPhotoByAsset.get(key);
    if (samePhoto !== undefined) {
      outcomes[index] = { photo: s.photo, kind: 'duplicate', assetId, samePhoto };
      return;
    }
    firstPhotoByAsset.set(key, s.photo);
    const serialNumber = String(s.serialNumber ?? '').trim();
    // ③
    const existing = next.findIndex((r) => opts.needsAsset(r) && assetKey(r.assetId) === key);
    if (existing >= 0) {
      const row = next[existing];
      if (!row.serialNumber.trim() && serialNumber) next[existing] = { ...row, serialNumber };
      outcomes[index] = { photo: s.photo, kind: 'already', rowId: row.id, assetId };
      return;
    }
    const p: Pending = { index, photo: s.photo, assetId, serialNumber, model: String(s.model ?? '') };
    // ④
    const sk = serialKey(serialNumber);
    if (sk) {
      const at = next.findIndex((r) => isEmpty(r) && serialKey(r.serialNumber) === sk);
      if (at >= 0) {
        fill(at, p, 'serial');
        return;
      }
    }
    pending.push(p);
  });

  // ⑤ — 빈 줄 모델이 한 가지뿐이면 건너뜀(그땐 어느 빈 줄이든 같은 모델이라 순서대로가 예전과 같음)
  const multiModel = new Set(next.filter(isEmpty).map((r) => modelKey(r.model))).size >= 2;
  let rest = pending;
  if (multiModel) {
    rest = [];
    for (const p of pending) {
      const at = next.findIndex((r) => isEmpty(r) && modelsMatch(r.model, p.model));
      if (at >= 0) fill(at, p, 'model');
      else rest.push(p);
    }
  }
  // ⑥ ⑦
  for (const p of rest) {
    const at = next.findIndex(isEmpty);
    if (at >= 0) fill(at, p, 'order');
    else outcomes[p.index] = { photo: p.photo, kind: 'noRoom', assetId: p.assetId };
  }

  return { rows: next, outcomes: outcomes as PhotoOutcome[], multiModel };
}
