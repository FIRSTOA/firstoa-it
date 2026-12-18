/**
 * '품목항목'(모델 → 인치 사전) 보기용 순수 계산 — 겹친 모델 묶기 · 인치 없음 · 글자 인치 · 앞뒤 공백 · 숫자 카드 · 검색.
 * 설계 docs/tasks/2026-12-17-item-catalog-to-app.md §6·§7 0단계. 읽기만(시트·DB 호출 없음).
 *
 * - 겹친 모델 열쇠는 compare.ts `modelKeyOf`(점검 화면의 dup_model_key)와 **같은 규칙**이라 두 화면 숫자가 같습니다
 *   (그 함수는 compare.ts 안 비공개라 꺼내지 않고 같은 두 줄을 여기에 둠 — compare.ts 는 이사 작업 파일이라 안 건드림).
 * - 검색은 `catalogModelKey`(NFKC·공백 정리·소문자)에서 **공백을 전부 뗀** 글자로 품음(includes) 비교.
 * - import 는 타입과 itemCatalog 순수 함수뿐.
 */
import type { ModelScreenRow } from '@/lib/inventory/assetStore';
import { catalogModelKey, isItemCatalogCategory } from '@/lib/inventory/itemCatalog';

/** 브라우저로 가는 한 줄 — 칸 이름을 적어 옮겨 담습니다(펼치기 금지) */
export type CatalogLine = {
  id: string;
  sheetRow: number;
  item: string;
  maker: string;
  gubun: string;
  /** D 칸 보이는 글자 */
  screen: string;
  model: string;
  origin: string;
  /** 비고 — 길면 80자로 자름 */
  note: string;
  /** 같은 모델 열쇠 */
  key: string;
};

export type CatalogFlag = 'dup' | 'noInch' | 'textInch' | 'space';

export type CatalogItem = CatalogLine & {
  /** 같은 모델이 몇 줄인가(1이면 겹침 아님) */
  groupSize: number;
  flags: Record<CatalogFlag, boolean>;
};

export type CatalogCounts = {
  total: number;
  withInch: number;
  noInch: number;
  /** 겹친 모델 "묶음" 수 */
  dupGroups: number;
  /** 겹침에 걸린 줄 수 */
  dupRows: number;
  textInch: number;
  space: number;
};

export type CatalogView = { items: CatalogItem[]; counts: CatalogCounts };

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

/** compare.ts modelKeyOf 와 같은 규칙 */
export function modelKeyOfRow(row: Pick<ModelScreenRow, 'model_key' | 'model_raw'>): string {
  const key = str(row.model_key).trim();
  return key !== '' ? key : str(row.model_raw).trim().toLowerCase();
}

/** 인치 칸 상태 — 'none' 비어 있음 · 'number' 숫자 · 'text' 숫자가 아닌 글자 */
export function inchKindOf(screen: unknown): 'none' | 'number' | 'text' {
  const t = str(screen).trim();
  if (t === '') return 'none';
  return /^\d+(\.\d+)?$/.test(t) ? 'number' : 'text';
}

const NOTE_MAX = 80;

export function toCatalogLine(row: ModelScreenRow): CatalogLine {
  const note = str(row.note);
  return {
    id: str(row.id),
    sheetRow: Number(row.sheet_row),
    item: str(row.item),
    maker: str(row.maker),
    gubun: str(row.gubun),
    screen: str(row.screen),
    model: str(row.model_raw),
    origin: str(row.origin),
    note: note.length > NOTE_MAX ? `${note.slice(0, NOTE_MAX)}…` : note,
    key: modelKeyOfRow(row),
  };
}

export function buildCatalogView(lines: readonly CatalogLine[]): CatalogView {
  const sizes = new Map<string, number>();
  for (const l of lines) {
    if (l.key === '') continue;
    sizes.set(l.key, (sizes.get(l.key) ?? 0) + 1);
  }
  const items: CatalogItem[] = lines.map((l) => {
    const groupSize = l.key === '' ? 1 : (sizes.get(l.key) ?? 1);
    const kind = inchKindOf(l.screen);
    return {
      ...l,
      groupSize,
      flags: {
        dup: groupSize > 1,
        // 인치를 안 쓰는 품목(데스크탑·나스·빔 …)은 셈에서 뺌 — 모니터·노트북만(설계 §4-5)
        noInch: kind === 'none' && isItemCatalogCategory(l.item),
        textInch: kind === 'text' && isItemCatalogCategory(l.item),
        space: l.model !== l.model.trim(),
      },
    };
  });
  items.sort(
    (a, b) =>
      a.item.localeCompare(b.item, 'ko') ||
      (a.groupSize > 1 && b.groupSize > 1 ? a.key.localeCompare(b.key) : 0) ||
      a.sheetRow - b.sheetRow,
  );
  let dupGroups = 0;
  for (const n of sizes.values()) if (n > 1) dupGroups += 1;
  const counts: CatalogCounts = {
    total: items.length,
    withInch: items.filter((i) => inchKindOf(i.screen) !== 'none').length,
    noInch: items.filter((i) => i.flags.noInch).length,
    dupGroups,
    dupRows: items.filter((i) => i.flags.dup).length,
    textInch: items.filter((i) => i.flags.textInch).length,
    space: items.filter((i) => i.flags.space).length,
  };
  return { items, counts };
}

/** 검색용 글자 — NFKC·소문자·공백 전부 뗌 */
export function searchText(v: unknown): string {
  return catalogModelKey(v).replace(/\s+/g, '');
}

/** 품목·모델명·제조사에 검색어가 들어 있는 줄만(빈 검색어면 전부) */
export function filterBySearch(items: readonly CatalogItem[], query: string): CatalogItem[] {
  const q = searchText(query);
  if (q === '') return [...items];
  return items.filter(
    (i) => searchText(i.item).includes(q) || searchText(i.model).includes(q) || searchText(i.maker).includes(q),
  );
}

export type CatalogChip = 'all' | CatalogFlag;

export function filterByChip(items: readonly CatalogItem[], chip: CatalogChip): CatalogItem[] {
  if (chip === 'all') return [...items];
  return items.filter((i) => i.flags[chip]);
}
