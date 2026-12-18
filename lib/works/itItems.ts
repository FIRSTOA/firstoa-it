/**
 * IT 품목 이름 목록 — **한 곳**. 설계 docs/tasks/2026-12-17-works-open-api.md §4 · §4-3.
 *
 * ERP 읽기 전용 창구의 'IT 청구'(billing.it)는 임대리스트 품목이 아래 여섯 이름과 **정확히 같은**(앞뒤 빈칸·대소문자 무시) 기기의 청구만 줍니다.
 * 그래서 `PC(노트북)` 처럼 글자가 다른 품목으로 등록된 기기는 IT 청구에서 **조용히 빠집니다** →
 * "IT 처럼 보이는데 목록에 없는 품목"을 세어 사람에게 보여 줌(비교 상자 · 나중에 대조 창).
 *
 * 계산만 하는 파일이지만 지금 쓰는 품목 조각 `GAP_ITEM_PATTERNS` 를 lib/externalAs/gapSource.ts(server-only)에서 가져오므로
 * **서버에서만 import** 할 것(브라우저 화면 금지). 조각 사본을 이 파일에 만들지 말 것 — 그 조각을 순수 파일로 옮기는 일은
 * gapSource 를 고치는 다음 단계에서(1차-a 는 기존 부르는 곳을 안 고침).
 */
import { GAP_ITEM_PATTERNS } from '@/lib/externalAs/gapSource';

/**
 * 창구가 IT 로 보는 품목 — ERP `lib/openApi.ts IT_CATEGORIES` 와 **글자까지 같게**(2026-12-18 ERP 코드로 확인).
 * ERP 가 목록을 바꾸면(경영지원에 부탁한 PC(…)·맥·NAS 등) 여기도 같이.
 */
export const WORKS_IT_ITEMS: readonly string[] = ['PC모니터', '데스크탑', '노트북', '태블릿PC', '소프트웨어', 'PC유지보수'];

/** "IT 처럼 보이는" 조각 — 지금 쓰는 조각(GAP_ITEM_PATTERNS) 위에 더하는 것(설계 §4-3) */
export const WORKS_IT_LOOKALIKE_EXTRA: readonly string[] = ['PC(', '태블릿', '올인원'];

/** ERP 와 같은 맞추기 열쇠 = lower(btrim(품목)) — Postgres btrim 은 앞뒤 **빈칸(' ')만** 지움(탭·줄바꿈은 안 지움) */
export function worksItemKey(item: unknown): string {
  if (typeof item !== 'string') return '';
  return item.replace(/^ +| +$/g, '').toLowerCase();
}

const IT_KEYS: ReadonlySet<string> = new Set(WORKS_IT_ITEMS.map(worksItemKey));
const LOOKALIKE: readonly string[] = [...GAP_ITEM_PATTERNS, ...WORKS_IT_LOOKALIKE_EXTRA].map((p) => p.toUpperCase());

/** 창구가 IT 청구로 주는 품목인가(ERP 와 같은 규칙) */
export function isWorksItItem(item: unknown): boolean {
  const k = worksItemKey(item);
  return k !== '' && IT_KEYS.has(k);
}

/** IT 처럼 보이는가(대소문자 무시 — gapSource 의 서버 ilike 와 같은 뜻 + PC(·태블릿·올인원) */
export function looksLikeItItem(item: unknown): boolean {
  if (typeof item !== 'string') return false;
  const t = item.toUpperCase();
  return LOOKALIKE.some((p) => t.includes(p));
}

/** IT 처럼 보이는데 창구의 IT 목록에는 없는 품목인가 */
export function isOddItItem(item: unknown): boolean {
  return looksLikeItItem(item) && !isWorksItItem(item);
}

export type OddItItem = {
  /** 품목 이름(ERP 품목 목록 글자 — 거래처명 아님), 앞뒤 빈칸 뗌·40자까지 */
  name: string;
  /** 그 품목 줄 수(임대종료 포함) */
  rows: number;
  /** 그중 임대여부가 비지 않고 '임대종료' 가 아닌 줄(지금 우리 '임대중' 거르기와 같은 뜻) */
  active: number;
};

const ODD_NAME_MAX = 40;

/**
 * 줄 목록에서 "IT 처럼 보이는데 목록에 없는 품목"을 이름별로 셈 — 줄 수 많은 차례, 앞 max 개만(나머지는 more).
 * 이름은 앞뒤 빈칸만 떼고 그대로 묶음(대소문자 다르면 다른 이름 — 사람이 글자 차이를 봐야 해서).
 */
export function countOddItItems(
  rows: Iterable<{ item: unknown; status: unknown }>,
  max = 30,
): { items: OddItItem[]; more: number } {
  const by = new Map<string, OddItItem>();
  for (const r of rows) {
    if (!isOddItItem(r.item)) continue;
    const name = String(r.item).trim().slice(0, ODD_NAME_MAX);
    const status = typeof r.status === 'string' ? r.status.trim() : '';
    const cur = by.get(name) ?? { name, rows: 0, active: 0 };
    cur.rows++;
    if (status && status !== '임대종료') cur.active++;
    by.set(name, cur);
  }
  const all = [...by.values()].sort((a, b) => b.rows - a.rows || a.name.localeCompare(b.name, 'ko'));
  const n = Math.max(0, Math.floor(max));
  return { items: all.slice(0, n), more: Math.max(0, all.length - n) };
}
