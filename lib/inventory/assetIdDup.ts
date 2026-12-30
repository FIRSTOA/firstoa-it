/**
 * 자산번호가 **겹친 기기**를 찾는 순수 규칙 — 화면(IT 재고 리스트)과 재고 DB 옮기기 점검이 **같이** 씁니다.
 * import 0 — `node --experimental-strip-types` 로 바로 돌려 볼 수 있습니다.
 *
 * ── 왜 한 곳인가 ──
 *   같은 자산번호가 두 줄이면 앱이 기기를 **잘못 골라 고칠 수 있습니다**(남의 기기가 바뀜).
 *   그 위험을 알리는 곳이 둘(목록 경고 · 점검 목록)인데 세는 규칙이 다르면 숫자가 어긋나
 *   "경고는 뜨는데 목록엔 없다"가 됩니다. 그래서 열쇠·거르기를 이 파일 하나에 둡니다.
 */

/**
 * 자산번호를 묶을 때 쓰는 **느슨한 열쇠**(NFKC · 공백 전부 뗌 · 대문자).
 * "사람 눈에 같은 번호"를 모으려고만 씁니다 — 다른 곳의 자산번호 열쇠
 * (오버홀 `overhaulAssetKey` 등)와 **섞어 쓰지 말 것**(그쪽은 시트에서 똑같이 찾기용).
 */
/**
 * "같은 자산번호가 겹쳤다" 고 보는 줄 수(2026-12-19).
 * 오버홀 판·쓰기 두 곳이 이 상수를 import 합니다 — 숫자를 두 곳에 따로 적지 마세요.
 */
export const DUP_MIN_ROWS = 2;

export function dupAssetKey(v: unknown): string {
  return (typeof v === 'string' ? v : v == null ? '' : String(v)).normalize('NFKC').replace(/\s+/g, '').toUpperCase();
}

/**
 * 자산번호 자리에 사람이 **"번호가 없다"고 적은 글자**인가 — `없음`·`미부착`·`위탁`·`-` 처럼
 * 영문·숫자가 **하나도 없는** 글자입니다(빈칸은 아님).
 *
 * 이런 줄은 **겹침으로 세지 않습니다**(2026-12-19 사용자: 공유기 20대는 자산번호가 원래 없음 —
 * 같은 글자라 한 덩어리로 잡혀 "겹친 자산번호"로 보였지만 고칠 것이 아닙니다).
 * 빈칸(`blank_asset_id`)으로도 세지 않습니다 — 사람이 **일부러 적은** 글자라 빠뜨린 것이 아닙니다.
 */
export function isNoAssetIdText(v: unknown): boolean {
  const t = dupAssetKey(v);
  return t !== '' && !/[A-Z0-9]/.test(t);
}

/**
 * 자산번호 자리에 **영문이 하나도 없는** 글자인가 — `0`·`00`·`1234`·`미부착1` 처럼.
 *
 * IT재고 자산번호는 `A0001`·`P1024` 처럼 **영문 + 숫자** 꼴이라, 영문이 없는 값은 번호를
 * 아직 안 붙였거나 임시로 적어 둔 것일 때가 많습니다(2026-12-24 사용자: "미부착이나 0
 * 같은값이 아닌 정상적인 자산번호인데 중복으로 임대중인것").
 *
 * ★ **겹침에서 빼지는 않습니다** — 영문 없는 진짜 자산번호가 있을 수 있어서, 화면이 이
 * 판정으로 **따로 묶어** 보여 주기만 합니다(조용히 숨기면 진짜 겹침을 놓칩니다).
 * `isNoAssetIdText`(영문·숫자가 **둘 다** 없는 글자)와 다릅니다 — 그쪽은 아예 안 셉니다.
 */
export function isOddAssetId(v: unknown): boolean {
  const t = dupAssetKey(v);
  return t !== '' && !/[A-Z]/.test(t);
}
/** 겹침·빈칸 어느 쪽으로도 세지 않을 줄 — 번호가 원래 없는 기기 */
export function skipAssetIdCheck(v: unknown): boolean {
  return isNoAssetIdText(v);
}

/**
 * 줄 목록에서 **두 줄 이상인 자산번호**의 열쇠 집합. 화면이 "이 줄이 겹친 번호인가"를
 * `has(dupAssetKey(assetId))` 한 번으로 보게 만듭니다(목록을 다시 돌지 않게).
 * 번호가 원래 없는 줄(`isNoAssetIdText`)과 빈칸은 들어가지 않습니다.
 */
export function dupAssetKeySet(rows: readonly { assetId?: unknown; asset_id?: unknown }[]): Set<string> {
  const seen = new Map<string, number>();
  for (const r of rows) {
    const raw = r.assetId ?? r.asset_id;
    if (skipAssetIdCheck(raw)) continue;
    const key = dupAssetKey(raw);
    if (key === '') continue;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const out = new Set<string>();
  for (const [k, n] of seen) if (n > 1) out.add(k);
  return out;
}

/**
 * 번호 대신 **글자가 적힌 줄**(`없음`·`미확인`·`미부착`…)끼리 두 줄 이상 묶인 열쇠 집합 — `dupAssetKeySet` 의 거울.
 * `skipAssetIdCheck` 가 **참인** 줄만 모읍니다(그래서 `dupAssetKeySet` 과 결과가 겹치지 않음).
 * 겹침 숫자(점검·띠 제목)에는 안 들어가고, 띠의 넷째 덩이·표 배지에만 씁니다(2026-12-30).
 * 서버(`readRowUpdateRow`)는 이런 줄도 같은 글자가 둘 이상이면 수정을 거절합니다.
 */
export function noIdDupKeySet(rows: readonly { assetId?: unknown; asset_id?: unknown }[]): Set<string> {
  const seen = new Map<string, number>();
  for (const r of rows) {
    const raw = r.assetId ?? r.asset_id;
    if (!skipAssetIdCheck(raw)) continue;
    const key = dupAssetKey(raw);
    if (key === '') continue;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const out = new Set<string>();
  for (const [k, n] of seen) if (n >= DUP_MIN_ROWS) out.add(k);
  return out;
}
