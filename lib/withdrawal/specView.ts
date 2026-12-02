/**
 * 확인서 기기 줄에 같이 보여 주는 "IT재고 간단 사양"(2026-12-02) — import 없는 순수 함수(서버 액션·화면 공용, Node 로 바로 돌려 볼 수 있음).
 * 간단 사양 = IT재고 시트 B열 '사양(PC라벨)' 원문(예 `I5/12/16/500/2/1660S`). 모니터처럼 비어 있으면 인치·모델로 대신.
 */

/** 서버가 돌려주는 기기 한 대의 재고 사양 */
export type SpecFound = { category: string; spec: string; model: string };

/** 화면이 자산번호마다 들고 있는 상태 */
export type SpecEntry = ({ state: 'found' } & SpecFound) | { state: 'none' } | { state: 'unread' };

/** 카드·체크표가 그리는 한 칸 */
export type SpecCell =
  | { kind: 'loading' }
  | { kind: 'blank'; category: string }
  | { kind: 'none' }
  | { kind: 'unread' }
  | { kind: 'found'; spec: string; category: string };

/** 한 번 부름에 보낼 번호 수 상한(서버도 같은 값으로 자름) */
export const SPEC_LOOKUP_MAX = 200;

export function simpleSpecOf(a: { category?: string; specLabel?: string; screen?: string; model?: string }): string {
  const label = String(a.specLabel ?? '').trim();
  if (label) return label;
  const screen = String(a.screen ?? '').trim();
  const model = String(a.model ?? '').trim();
  const inch = /^\d+(\.\d+)?$/.test(screen) ? `${screen}인치` : screen;
  return [inch, model].filter(Boolean).join(' ');
}

/** 자산번호 꼴(영문·숫자·-_ 만, 1~40자) — 그 밖 글자는 시트 찾기에서 뺌 */
export function cleanSpecIds(ids: readonly unknown[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of ids) {
    if (typeof v !== 'string') continue;
    const id = v.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{0,39}$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= SPEC_LOOKUP_MAX) break;
  }
  return out;
}

/** 아직 상태를 모르고 읽는 중도 아닌 번호만(이미 받은 번호는 다시 안 부름) */
export function idsToLookup(
  wanted: readonly string[],
  known: Readonly<Record<string, SpecEntry | undefined>>,
  inflight: ReadonlySet<string>,
): string[] {
  return cleanSpecIds(wanted).filter((id) => !known[id] && !inflight.has(id));
}

/** 서버 응답 → 번호마다 상태. 못 읽은 탭이 있는데 못 찾은 번호는 "없음"이 아니라 "못 읽음" */
export function entriesFromResponse(
  asked: readonly string[],
  specs: Readonly<Record<string, SpecFound>>,
  failedTabs: readonly string[],
): Record<string, SpecEntry> {
  const out: Record<string, SpecEntry> = {};
  for (const id of asked) {
    const f = specs[id];
    if (f) out[id] = { state: 'found', ...f };
    else out[id] = failedTabs.length > 0 ? { state: 'unread' } : { state: 'none' };
  }
  return out;
}

export function specCellFor(
  assetId: string,
  known: Readonly<Record<string, SpecEntry | undefined>>,
): SpecCell {
  const id = assetId.trim().toUpperCase();
  // 자산번호 꼴이 아니면(공백·한글 등) 찾기에서 빠지므로 "읽는 중"으로 영영 남지 않게 바로 "재고에 없음"
  if (!cleanSpecIds([id]).length) return { kind: 'none' };
  const e = known[id];
  if (!e) return { kind: 'loading' };
  if (e.state === 'found') return e.spec ? { kind: 'found', spec: e.spec, category: e.category } : { kind: 'blank', category: e.category };
  return { kind: e.state };
}
