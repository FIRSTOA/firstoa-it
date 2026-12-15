/**
 * 비고(history) 원문을 "/"로 구분된 건별 이력으로 쪼갭니다. InventoryTable의 HistoryCell과
 * AssetDetailModal이 동일한 로직을 공유합니다 — deriveIsNew/deriveMalicious(status.ts)와
 * 같은 "/" 구분자 규칙.
 */
export function parseHistoryEntries(history: string): string[] {
  return history
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 비고 첫 토막에 붙는 '새기기' 글자 — status.ts deriveIsNew 가 보는 글자와 같아야 함 */
export const NEW_DEVICE_TAG = '새기기';

/**
 * 출고(IT재고 반영)될 때 비고에서 `새기기` 토막 하나만 뗌 — 설계 2026-12-15-purchase-info-new-device §3-5·§6-2.
 * lib/withdrawal/stockRules.ts replaceTailInHistory 와 같은 방식: **지울 자리만 slice 로 잘라내고 나머지는 글자 그대로**
 * (재조립·정규식 치환 금지 — 사람이 적은 글·공백 간격이 안 바뀌게).
 *
 * 떼는 조건
 *  - `/` 로 나눈 **첫 토막**의 앞뒤 공백을 뗀 글자가 **정확히** `새기기`(deriveIsNew 와 같은 판정)
 *  - 바로 다음 토막이 `*` 로 시작하지 **않음** — `새기기 /* 불량` 처럼 붙어 있으면 앞 `/` 를 떼는 순간
 *    악성 표시(deriveMalicious = 비고에 `/*` 있음)가 같이 사라짐. §6-2 "바뀌면 안 되는 것" 목록의 `새기기 / * 불량` 도 이 규칙으로 그대로 둠.
 * 그 밖(`구매입고 / 새기기`·`새기기입고`·`새기기 2대`)은 **안 건드림**.
 */
export function stripNewTag(history: string): { history: string; removed: boolean } {
  const h = String(history ?? '');
  const keep = { history: h, removed: false };
  const slash = h.indexOf('/');
  const end = slash < 0 ? h.length : slash;

  // 첫 토막의 앞뒤 공백을 뺀 자리 [s, e)
  let s = 0;
  let e = end;
  while (s < e && /\s/.test(h[s])) s++;
  while (e > s && /\s/.test(h[e - 1])) e--;
  if (h.slice(s, e) !== NEW_DEVICE_TAG) return keep;

  // 토막 + 뒤따르는 '/' 와 공백까지만 잘라냄
  let cut = slash < 0 ? h.length : slash + 1;
  while (cut < h.length && /\s/.test(h[cut])) cut++;
  if (h[cut] === '*') return keep; // 악성 표시(`/*`)를 건드리지 않음
  return { history: h.slice(0, s) + h.slice(cut), removed: true };
}
