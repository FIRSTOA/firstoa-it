/**
 * IT 재고 — **구글시트 수식이 채우던 칸을 앱이 계산하는 함수 모음**(③단계 W-A4, 설계 docs/tasks/2026-12-19-inventory-write-to-db.md §3-2·W6).
 * 순수 파일 — `import type` 과 순수 함수(./gubunRule · ./itemCatalog — 둘 다 server-only·Supabase·구글시트 import 0)만 끌어옵니다.
 * Node(`--experimental-strip-types`)로 바로 돌려 볼 수 있습니다.
 *
 * ── 왜 이 파일이 중요한가 ──
 *   ③에서 앱이 직접 쓰기 시작하면, 시트가 계산해 주던 **구분(A)·품목(G)·모니터 사양(B)·화면크기(인치)** 를
 *   앱이 새로 만든·바꾼 줄에 채워야 합니다. 이 계산이 **두 곳에 따로 있으면**(예: 화면 따로·서버 따로·시트 사본 따로)
 *   값이 조용히 어긋나 「화면에 보이는 것 ≠ 실제 저장된 것」이 됩니다. 그래서 **계산은 이 파일 한 곳**,
 *   규칙 원본(구분 = gubunRule, 열쇠 = itemCatalog)은 **import 만** 하고 사본을 만들지 않습니다.
 *
 * ── 지금(W-A4)은 아무도 부르지 않습니다 ──
 *   이번 조각은 준비입니다. 부르는 곳 0 · 쓰기 0 · 화면 변화 0. 다음 조각(A5 대조 → W-C~)에서 씁니다.
 *
 * ── 일부러 안 만드는 것(설계 W6~W9) ──
 *   VGA(C) · 업체명(K) · 종료일(L) · 오버홀 펼침(O~Y) · 용도구분(Z) — 범위 밖입니다.
 *
 * ── 규칙 ──
 *   값이 이상하면 **짐작하지 않고 빈 글자('')** 를 돌려줍니다(지금 시트 수식이 빈칸을 두는 것과 같게).
 *   예외를 던지지 않습니다.
 */
import { gubunFromLabel, type GubunCategory } from './gubunRule';
import { checkInch, inchGubunText, isEmptyInchText, sheetMatchKey } from './itemCatalog';

// ───────── 공백 정리 ─────────

/**
 * 시트에서 온 글자의 **공백만** 다듬습니다 — 앞뒤를 떼고, 사이에 겹친 공백(탭·전각 공백 포함)을 한 칸으로.
 * 글자 자체는 **하나도 바꾸지 않습니다**(대소문자·기호·NFKC 모두 그대로).
 *
 * ── 왜 필요한가 (2026-12-19 사용자 "공백은 너가 옮기면서 지워") ──
 *   시트에는 사람이 실수로 넣은 공백이 섞여 있습니다. 실측 둘:
 *     · 모델명 앞 공백 — 재고 쪽은 읽을 때 떼지는데 '품목항목' 사전 쪽은 안 떼져 **짝이 안 맞아 인치가 빔**
 *     · 모니터 제조사 뒤 공백 — 시트 수식 `제조사 & " " & 인치` 가 공백 **두 칸**짜리 사양을 만듦
 *   그래서 **앱 DB 로 담을 때** 정리하고(importFromSheets), 시트와 견줄 때도 같은 함수로 접어
 *   우리가 일부러 정리한 것이 "다름"으로 쌓이지 않게 합니다(compare.ts).
 *
 * ── 쓰면 안 되는 곳 ──
 *   **비고(history)** — `replaceTailInHistory`·`stripNewTag` 가 글자를 **그대로 잘라 붙입니다**.
 *   공백을 바꾸면 그 두 함수가 토막을 못 찾습니다. 비고는 담을 때도 견줄 때도 원문 그대로 둡니다.
 */
export function tidySpace(v: unknown): string {
  return (typeof v === 'string' ? v : v == null ? '' : String(v)).replace(/[ \t\u00A0\u3000]+/g, ' ').trim();
}

/** 사양(PC라벨) B칸을 쓰고 구분(A) 수식이 있는 품목 — sheets.ts `PC_CATEGORIES`(= SPEC_CLASSIFIED_CATEGORIES)와 같아야 함 */
const PC_CATEGORIES: ReadonlySet<string> = new Set(['노트북', '데스크탑']);
/** '품목' 칸이 세부 이름(나스·마우스 …)으로 실제 쓰이는 탭 — dbAsset.ts `SUB_ITEM_CATEGORIES` 와 같아야 함 */
const SUB_ITEM_CATEGORIES: ReadonlySet<string> = new Set(['기타주변기기']);

/**
 * 화면크기(인치)를 **모델명으로 계산**하는 품목 — sheets.ts `SCREEN_FORMULA_CATEGORIES` 와 같아야 합니다
 * (시트에서 그 칸이 수식이라 앱이 한 번도 못 썼던 품목 = 이제 앱이 계산하는 품목).
 * 그 밖 품목의 화면크기는 사람이 적는 값이라 그대로 둡니다.
 */
const SCREEN_DERIVED_CATEGORIES: ReadonlySet<string> = new Set(['노트북', '모니터']);

/** 사양(B)이 `제조사 & " " & 화면크기` 수식인 품목 — 지금은 모니터 하나 */
const MONITOR_SPEC_CATEGORIES: ReadonlySet<string> = new Set(['모니터']);

/** 이 품목의 화면크기는 앱이 계산하나(= 화면이 보낸 값을 버림) */
export function isScreenDerived(category: string): boolean {
  return SCREEN_DERIVED_CATEGORIES.has(String(category ?? ''));
}

/** 이 품목의 사양(B)은 앱이 계산하나(= 제조사·화면크기에서) */
export function isMonitorSpecDerived(category: string): boolean {
  return MONITOR_SPEC_CATEGORIES.has(String(category ?? ''));
}

/** 이 품목에 구분(A)·사양(PC라벨 B)이 있나(= 사람이 사양을 적고 앱이 구분을 계산) */
export function isPcCategory(category: string): boolean {
  return PC_CATEGORIES.has(String(category ?? ''));
}

// ───────── 구분(A) ─────────

/**
 * 노트북·데스크탑의 구분(A) — 사양 글자(B)로 계산.
 * **`sheets.ts mirrorGubun`·`newRowGubun` 과 결과가 같아야 합니다** — 같은 `gubunFromLabel` 을 같은 인자 모양
 * (`{ assetId, item }`, item = 품목 칸 = 탭 이름)으로 부릅니다. 그 두 함수는 PC 가 아니면 값을 안 돌려주므로 여기서도 ''.
 * 노트북·데스크탑이 아니면 '' (구분 칸이 없는 품목).
 */
export function deriveGubun(category: string, specLabel: string, assetId: string): string {
  try {
    if (!PC_CATEGORIES.has(category)) return '';
    return gubunFromLabel(category as GubunCategory, String(specLabel ?? ''), {
      assetId: String(assetId ?? ''),
      item: category,
    });
  } catch {
    return '';
  }
}

// ───────── 품목(G) / sub_item ─────────

/**
 * 품목(G) 칸 값. 시트 수식 `=탭 이름` 이라 **품목 이름 그대로**입니다(= category).
 * 알 수 없는 글자가 와도 그대로 돌려줍니다(품목 목록 검사는 부르는 쪽 — assetStore 가 이미 함).
 */
export function deriveItem(category: string): string {
  return String(category ?? '').trim();
}

/**
 * DB `sub_item` 칸에 넣을 값. **기타주변기기만** 뜻이 있고(나스·마우스 같은 세부 이름 — 사람이 적은 값),
 * 다른 품목은 `dbAsset.ts` 가 읽을 때 늘 '' 로 보므로 저장도 '' 로 둡니다.
 * (시트에서는 다른 탭의 G 칸에 품목 이름이 들어 있어 담기가 그 글자를 담지만, 읽을 때 버려지는 값입니다.)
 */
export function deriveSubItem(category: string, current: string): string {
  return SUB_ITEM_CATEGORIES.has(category) ? String(current ?? '').trim() : '';
}

// ───────── 화면크기(인치) ─────────

/** `it_stock_model_screen` 사본 한 줄에서 쓰는 두 칸(model_key = 담기가 `sheetMatchKey(모델)` 로 만든 열쇠, screen = 시트 D칸 글자) */
export type ModelScreenEntry = { model_key: string; screen: string };

/**
 * 사전 열쇠 — `deriveScreenInch` 가 사전 줄(`ModelScreenEntry.model_key` · 앱 줄 `match_key`)과 견주는 글자.
 * 재고 모델명을 `tidySpace` 로 다듬은 뒤 `sheetMatchKey`(소문자만 — 시트 MATCH 와 같은 눈).
 * 품목항목 '품목 목록'이 "이 모델 인치가 앱 줄에서 왔나"를 볼 때 같은 열쇠가 필요해 꺼냈습니다(2026-12-30 — 사본 금지).
 * 예외를 던지지 않습니다(이상한 값은 '').
 */
export function screenEntryKey(model: unknown): string {
  try {
    return sheetMatchKey(tidySpace(model));
  } catch {
    return '';
  }
}

/**
 * 모델명 → 화면크기. **'품목항목' 탭 사본**에서 찾습니다(시트 `MATCH(모델명, 품목항목!E:E, 0)` 와 같은 열쇠 규칙 =
 * `itemCatalog.sheetMatchKey`, 대소문자만 무시·공백은 그대로).
 *
 * - `entries` 는 **시트 줄 차례(위→아래)** 로 넘기세요 — 같은 모델이 여러 줄이면 시트 MATCH 처럼 **처음 걸린 줄**을 씁니다.
 * - D칸이 **숫자**(10~110, 소수 한 자리)일 때만 `NN인치`(= `inchGubunText`). 글자·빈칸·범위 밖이면 짐작하지 않고 ''.
 * - 모델이 비었거나 표에 없으면 '' (지금 시트도 새 모델은 빈칸).
 * 돌려주는 글자는 `Asset.screen` 이 아니라 **칸 값**입니다 — 빈칸('')이면 읽는 쪽(dbAsset)이 '-' 로 바꿉니다.
 */
export function deriveScreenInch(model: string, entries: readonly ModelScreenEntry[]): string {
  try {
    // 양쪽(재고 모델명·사전 열쇠)을 같은 규칙으로 다듬어 견줍니다 — 담기도 tidySpace 로 넣습니다.
    const key = screenEntryKey(model);
    if (key === '') return '';
    const hit = entries.find((e) => e.model_key === key);
    if (!hit) return '';
    const c = checkInch(hit.screen);
    return c.ok ? inchGubunText(c.inch) : '';
  } catch {
    return '';
  }
}

// ───────── 모니터 사양(B) ─────────

/**
 * 모니터 사양(B) — 시트 수식 `= 제조사(I) & " " & 화면크기(A)`.
 * 앞뒤 공백은 뗍니다(시트 읽기 `cell()` 이 뗌). 제조사·화면크기가 둘 다 비면 ''.
 * 화면크기가 '-'(= Asset 이 빈 칸을 보여 주려고 쓰는 글자)이면 빈 것으로 봅니다.
 * 커브드·높이조절 같은 부가기능 글자는 사람이 **제조사 칸**에 적어 둔 것이라 그대로 따라옵니다.
 */
export function deriveMonitorSpec(brand: string, screen: string): string {
  const b = tidySpace(brand);
  const s0 = tidySpace(screen);
  const s = s0 === '-' ? '' : s0;
  return tidySpace(`${b} ${s}`);
}

// ───────── 읽을 때 빈 화면크기만 채우기(2026-12-24) ─────────
//
// ── 왜 필요한가(원인규 2026-12-20 신고 "인치 적기가 안 먹혀") ──
//   ③에서 앱 DB 가 원본이 된 뒤로 화면은 `it_stock_assets.screen` 에 **저장된 글자**를 그대로 보여 줍니다.
//   모델 사전(품목항목)에 인치를 새로 넣어도 **이미 저장된 글자를 다시 계산하는 길이 없습니다** —
//   계산은 새 줄(`createRow`)·모델명을 바꿀 때(`rowUpdate`)·품목 바꾸기(`moveCategory`) 셋뿐이고,
//   담기도 ⓐ 앱이 만든 줄(`sheet_row` 없음)은 건너뛰고 ⓑ `app_fields` 에 `screen` 이 잡힌 줄은 일부러 안 덮습니다.
//   그래서 **보여 줄 때** 빈 칸만 사전으로 채웁니다(저장은 안 함 — 읽기 입구 lib/inventory/readSource.ts 한 곳).
//
// ── 규칙(바꾸지 말 것) ──
//   · **쓰기 길과 똑같은 계산기**(`deriveScreenInch`·`deriveMonitorSpec`)만 씁니다.
//     `modelScreen.screenOf`(①단계 견주기용)를 읽기에 쓰면 안 됩니다 — 그쪽은 사전 D칸 글자를 그대로 붙이고
//     느슨한 맞추기(`loose_gain`)가 있어, **화면엔 인치가 보이는데 모델명을 저장하는 순간 쓰기 길이 '' 로 덮습니다.**
//   · **빈 칸만** 채웁니다(저장된 인치는 안 건드림). 계산이 '' 면 **저장값 그대로** — 사전 미스·부분 읽기 때문에
//     보이던 인치가 사라지면 안 됩니다.
//   · 모니터 사양(B)은 **인치를 채운 줄에서만** 다시 계산합니다(`제조사 + 화면크기` — 시트 수식 자리).

/** 화면크기 칸이 비었나 — 앱 DB 는 빈 칸을 `'-'` 로 담습니다(`rowCells.dbText` · `dbAsset` 이 그대로 되읽음) */
/**
 * 읽기 보정이 "채워도 되는 빈 칸"으로 보는 글자 — `''`·`'-'` 와 **시트 수식 찌꺼기 `인치`·`0인치`**.
 * ★ `인치`·`0인치` 를 빼면 그 기기는 **영영 안 채워집니다**: 시트 D 칸에는 2026-12-24 부터 더는 쓰지 않아
 *   담기도 못 고치고, 앱 사전에 인치를 넣어도 이 함수가 "빈 칸이 아니다" 로 걸러 버립니다.
 * 글자 목록은 `itemCatalog.EMPTY_INCH_TEXTS` 한 곳(사본 금지) — `screenFixStateOf` 의 'empty_inch' 와 같은 눈입니다.
 * `modelScreen.isBlankScreen` 은 **고치지 말 것** — 그쪽 2번 갈래는 뜻이 다릅니다(모니터 품목 글자 지키기).
 */
function blankScreen(v: unknown): boolean {
  const t = typeof v === 'string' ? v.trim() : '';
  return t === '' || t === '-' || isEmptyInchText(t);
}

/** 읽을 때 화면크기를 채우는 데 쓰는 칸만(Asset 통째로 안 받음) */
export type ScreenFillInput = {
  category: string;
  model: string;
  brand: string;
  /** 지금 저장된 화면크기(빈 칸은 `''` 또는 `'-'`) */
  screen: string;
  /** 지금 저장된 사양(B) */
  specLabel: string;
};

/** 채울 값 — 바꿀 것이 없으면 `null` */
export type ScreenFill = { screen: string; specLabel: string };

/**
 * 이 줄이 **모델 사전을 봐야 하나** — 부르는 쪽이 이걸로 먼저 걸러, 한 줄도 없으면 사전을 **아예 안 읽습니다**.
 * (노트북·모니터이고 · 저장된 화면크기가 비었고 · 모델명이 있는 줄)
 */
export function needsScreenFill(a: { category: string; model: string; screen: string }): boolean {
  if (!isScreenDerived(String(a.category ?? ''))) return false;
  if (!blankScreen(a.screen)) return false;
  return tidySpace(a.model) !== '';
}

/**
 * **빈 화면크기만** 모델 사전으로 채우기(읽을 때). 바꿀 것이 없으면 `null` — 부르는 쪽은 그때 줄을 그대로 둡니다.
 * 저장은 하지 않습니다(화면·창구에 보여 줄 값만).
 */
export function fillBlankScreen(a: ScreenFillInput, entries: readonly ModelScreenEntry[]): ScreenFill | null {
  if (!needsScreenFill(a)) return null;
  const screen = deriveScreenInch(a.model, entries);
  // 못 찾았으면 **저장값 그대로** — 빈 값으로 덮지 않습니다
  if (screen === '') return null;
  const specLabel = isMonitorSpecDerived(String(a.category ?? ''))
    ? deriveMonitorSpec(a.brand, screen)
    : String(a.specLabel ?? '');
  return { screen, specLabel };
}

// ───────── 품목 바꾸기 — 새 품목 기준으로 다시 계산하는 네 칸(③ W-F2) ─────────

/** 품목을 바꿀 때 **새 품목 기준으로 다시 계산해야 하는** 네 칸(설계 2026-12-20-category-move-to-db §6-1 ③) */
export type MovedDerivedCells = {
  /** 사양(B) */
  spec_label: string;
  /** 화면크기 — 빈 칸은 `'-'`(담기·줄 수정과 같은 규칙) */
  screen: string;
  /** 구분(A) */
  gubun_code: string;
  /** 품목(G)에 해당하는 세부 이름 — 기타주변기기만 뜻이 있음 */
  sub_item: string;
};

/**
 * 품목 바꾸기의 ③ — **새 품목 기준 다시 계산**. 순수 함수라 Node(`--experimental-strip-types`)로 바로 시험할 수 있습니다.
 * 부르는 곳은 `lib/inventory/moveCategory.ts` 한 곳 — **사본을 만들지 마세요**(안 다시 계산하면 모니터였던 기기에
 * 옛 구분이 남아 재고 현황판·출고 예정·영업웹 `bucket` 이 갈라집니다).
 *
 * 돌려주는 값은 **앱 DB 에 그대로 넣을 글자**입니다(`rowCells.dbText` 를 또 거치지 않아도 되게 — 화면크기 빈 칸은 `'-'`).
 *
 * - `model`·`brand` 는 **이미 다듬은 DB 글자**(`dbText`)를 넘기세요.
 * - `entries` 가 **null 이면 모델 사전을 못 읽은 것** — 화면크기를 비웁니다(옮기기를 막지는 않음, 부르는 쪽이 경고).
 * - 사양(B)은 옛·새가 **둘 다 노트북·데스크탑일 때만** 사람이 적은 값을 가져갑니다(`carrySpec` — 시트 길과 같은 규칙).
 *   새 품목이 모니터면 `제조사 + 화면크기`, 그 밖(빔프로젝트·기타주변기기 …)이면 **빈 칸**입니다.
 */
export function deriveMovedCells(input: {
  from: string;
  to: string;
  assetId: string;
  model: string;
  brand: string;
  /** 화면이 보낸 화면크기 — 앱이 계산하지 않는 품목에서만 씁니다(`'-'` 는 빈 칸) */
  screenTyped: string;
  /** 사람이 적은 사양(PC라벨) */
  specTyped: string;
  /** 옛 줄의 sub_item */
  subItem: string;
  /** 모델 사전(시트 줄 차례) — **null = 못 읽음** */
  entries: readonly ModelScreenEntry[] | null;
}): MovedDerivedCells {
  const to = String(input.to ?? '');
  const carrySpec = isPcCategory(String(input.from ?? '')) && isPcCategory(to);
  const model = tidySpace(input.model);

  let screen: string;
  if (isScreenDerived(to)) {
    screen = input.entries ? deriveScreenInch(model, input.entries) : '';
  } else {
    const raw = String(input.screenTyped ?? '').trim();
    screen = raw === '-' ? '' : raw;
  }
  const screenCell = screen || '-';

  const specLabel = isMonitorSpecDerived(to)
    ? deriveMonitorSpec(input.brand, screenCell)
    : carrySpec
      ? tidySpace(input.specTyped)
      : '';

  return {
    spec_label: specLabel,
    screen: screenCell,
    gubun_code: deriveGubun(to, specLabel, String(input.assetId ?? '')),
    sub_item: deriveSubItem(to, String(input.subItem ?? '')),
  };
}
