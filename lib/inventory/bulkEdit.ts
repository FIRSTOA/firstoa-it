/**
 * IT 재고 리스트 — 「✎ 한 번에 바꾸기」 **순수 규칙**(화면과 서버 액션이 **같은 함수**를 씁니다).
 * 설계 `docs/tasks/2026-12-30-inventory-bulk-edit.md` + 2026-12-30 사용자 답(위치 · 제조사 · **비고 덧붙이기** 셋 · PC 20대 · 핸드폰 10대 · 핸드폰도 씀).
 *
 * ── 왜 한 곳인가 ──
 *   화면은 "지금 누르면 무슨 일이 생기나"를 미리 보여 주고, 서버는 **화면 말을 믿지 않고 다시** 검사합니다.
 *   두 곳이 규칙을 따로 들고 있으면 "화면은 된다는데 서버가 막는" 일이 생기므로 이 파일 하나만 고칩니다.
 *
 * ── 실행 import 는 전부 **재사용**(사본 금지) ──
 *   · 위치 검사      `lib/stocktake.ts checkStocktakeLocation`  — 빈 값·제어문자·30자·**`임대중` 금지**가 이미 들어 있음
 *   · 비고 길이      `lib/stocktake.ts checkStocktakeHistory`   — 앱 DB `history` 칸과 같은 8000자
 *   · 비고 덧붙이기  `lib/withdrawal/stockRules.ts appendTail`·`historyHasTail`
 *   · 겹친 자산번호  `./assetIdDup`
 *   · 상태 판정      `./status parseLocationStatus_` · 재고로 안 세는 선반 `isNonStockShelf`
 *   · 임대중 글자    `./repairPendingRules RENTED_STATUS`
 *
 * ── ★ 비고 덧붙이기가 위험한 까닭 ──
 *   비고에는 `yy.mm.dd 업체명`(출고)·`… 회수`(반출)·`새기기` 가 **글자 그대로** 들어 있고
 *   `stripNewTag`·`replaceTailInHistory`·`judge.historySegments`·`stockRules.SEG_DATE_RE` 가 그 토막을 잘라 읽습니다.
 *   그래서 **덮어쓰기는 안 만들고 덧붙이기만** 하고, 아래 일곱 가지를 거절합니다(`checkHistoryAppend` + `planHistoryAppend`).
 */
import { checkStocktakeHistory, checkStocktakeLocation, STOCKTAKE_HISTORY_MAX } from '@/lib/stocktake';
import { appendTail, historyHasTail } from '@/lib/withdrawal/stockRules';
import { dupAssetKey, skipAssetIdCheck } from './assetIdDup';
import { RENTED_STATUS } from './repairPendingRules';
import { isNonStockShelf, parseLocationStatus_ } from './status';

// ───────── 한도 ─────────

/** 한 번에 바꿀 수 있는 대수 — **서버 상한**(PC 화면도 이 값) */
export const BULK_EDIT_MAX = 20;
/** 핸드폰(≤640px) 화면에서만 줄여 쓰는 상한. 서버는 늘 `BULK_EDIT_MAX` 로 봅니다 */
export const BULK_EDIT_MAX_MOBILE = 10;
/** 제조사 글자 수 — 창 입력칸 `maxLength` 와 같은 값(앱 DB 칸은 100자라 넉넉) */
export const BULK_BRAND_MAX = 60;
/** 비고에 덧붙이는 한 줄의 글자 수 — 창 입력칸 `maxLength` 와 같은 값 */
export const BULK_HISTORY_APPEND_MAX = 200;

// ───────── 글자 검사 ─────────

/** 줄바꿈·탭을 포함한 제어 문자 */
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
/**
 * `26.01.05 …` 처럼 **날짜로 시작하는** 토막 — 앱이 출고 기록으로 읽는 꼴.
 * ★ 같은 뜻의 사본이 이미 **세 곳**에 있습니다 — `lib/withdrawal/stockRules.ts` · `lib/overhaulSpec/judge.ts` 의 `SEG_DATE_RE`
 *   와 `lib/stockForecast/incoming.ts`(그 파일도 주석에 "사본"이라고 적혀 있음).
 *   앞 둘이 `export` 가 아니라 가져다 쓸 수 없어 여기에 넷째를 둡니다 — **꼴을 바꾸면 네 곳을 같이 고칠 것.**
 *   정리하는 길(다음 작업 추천): `stockRules.SEG_DATE_RE` 를 export 하고 나머지 셋이 import.
 */
const APPEND_DATE_HEAD_RE = /^\s*\d{2}\.\d{2}\.\d{2}(?:\s|$)/;
/** 비고가 비어 있을 때 `새기기` 를 덧붙이면 '새 기기' 표시로 읽힘(`deriveIsNew` 는 **첫 토막이 정확히 `새기기`** 일 때 참) */
const NEW_TAG_TEXT = '새기기';

export type BulkTextCheck<K extends string> = ({ ok: true } & Record<K, string>) | { ok: false; error: string };

/** 제조사 한 칸 — 앞뒤 공백만 떼고 가운데는 그대로(시트 시절부터 그 글자 그대로 써 왔습니다) */
export function checkBulkBrand(raw: unknown): BulkTextCheck<'brand'> {
  if (raw !== undefined && raw !== null && typeof raw !== 'string') return { ok: false, error: '제조사가 이상해요 — 다시 적어 주세요.' };
  const s = String(raw ?? '').trim();
  if (!s) return { ok: false, error: '제조사를 적어 주세요.' };
  if (CONTROL_RE.test(s)) return { ok: false, error: '제조사에 줄바꿈·특수 문자는 넣을 수 없어요.' };
  if (s.length > BULK_BRAND_MAX) return { ok: false, error: `제조사는 ${BULK_BRAND_MAX}자까지예요.` };
  return { ok: true, brand: s };
}

/**
 * 비고에 덧붙일 한 줄 — **`.trim()` 만**(`tidySpace` 금지: 비고는 글자 그대로 잘라 읽힙니다).
 * 거절 ①빈 글 ②제어문자·줄바꿈 ③`/` ④날짜로 시작 ⑤`*` 로 시작 ⑥`새기기` (⑦길이는 줄마다 `planHistoryAppend`).
 */
export function checkHistoryAppend(raw: unknown): BulkTextCheck<'text'> {
  if (raw !== undefined && raw !== null && typeof raw !== 'string') return { ok: false, error: '덧붙일 글이 이상해요 — 다시 적어 주세요.' };
  const t = String(raw ?? '').trim();
  // ① 빈 덧붙이기
  if (!t) return { ok: false, error: '비고에 덧붙일 글을 적어 주세요.' };
  // ② 줄바꿈·제어 문자 — 토막이 깨집니다
  if (CONTROL_RE.test(t)) return { ok: false, error: '덧붙이는 글에 줄바꿈·특수 문자는 넣을 수 없어요.' };
  // ③ `/` — 비고를 나누는 글자라 토막이 갈라지고 날짜 토막·`/*`(악성 표시)이 생길 수 있어요
  if (t.includes('/')) return { ok: false, error: "덧붙이는 글에 `/` 는 넣을 수 없어요 — 비고를 나누는 글자예요." };
  // ④ 날짜로 시작 — 출고 기록으로 읽혀 반출 회수 입고가 막히고 배지가 숨습니다
  if (APPEND_DATE_HEAD_RE.test(t)) {
    return { ok: false, error: "`26.01.05 …` 처럼 날짜로 시작하는 글은 넣을 수 없어요 — 출고 기록으로 읽혀요." };
  }
  // ⑤ `*` 로 시작 — 비고의 `새기기` 를 떼는 규칙(stripNewTag)이 멈춥니다
  if (/^\s*\*/.test(t)) return { ok: false, error: "`*` 로 시작하는 글은 넣을 수 없어요." };
  // ⑥ `새기기` — 비고가 비어 있던 기기가 '새 기기' 로 읽힙니다
  if (t.replace(/\s+/g, '') === NEW_TAG_TEXT) {
    return { ok: false, error: '`새기기` 는 넣을 수 없어요 — 새 기기 표시로 읽혀요.' };
  }
  if (t.length > BULK_HISTORY_APPEND_MAX) return { ok: false, error: `덧붙이는 글은 ${BULK_HISTORY_APPEND_MAX}자까지예요.` };
  return { ok: true, text: t };
}

export type HistoryAppendPlan =
  | { kind: 'append'; history: string }
  /** 이미 같은 글이 있음 — 두 번 붙이지 않음 */
  | { kind: 'unchanged' }
  /** ⑦ 붙이면 칸 길이를 넘음 — **자르지 않고 그 줄만 거절** */
  | { kind: 'too_long'; error: string };

/** 줄 하나의 비고 + 덧붙일 글 → 새 비고(이미 있으면 그대로). `appendTail` 이 `' / '` 로 이어 붙입니다 */
export function planHistoryAppend(history: string, text: string): HistoryAppendPlan {
  const h = String(history ?? '');
  if (historyHasTail(h, text)) return { kind: 'unchanged' };
  const next = appendTail(h, text);
  const c = checkStocktakeHistory(next);
  if (!c.ok) return { kind: 'too_long', error: `비고가 ${STOCKTAKE_HISTORY_MAX}자를 넘어 이 기기는 안 바꿨어요.` };
  return { kind: 'append', history: c.history };
}

// ───────── 바꿀 값 ─────────

/** 창이 들고 있는 세 칸 — **빈 글자 = 그 칸은 안 바꿈** */
export type BulkEditValues = { location: string; brand: string; historyAppend: string };
/** 검사를 지난 값(빈 글자 = 안 바꿈) */
export type BulkEditPatch = BulkEditValues;

export type BulkEditValuesCheck = { ok: true; patch: BulkEditPatch } | { ok: false; error: string };

/** 창이 보낸 세 칸을 검사 — **서버가 화면 값을 다시 이 함수로** 봅니다 */
export function checkBulkEditValues(raw: unknown): BulkEditValuesCheck {
  const v = (raw ?? {}) as Partial<BulkEditValues>;
  const rawLocation = typeof v.location === 'string' ? v.location : '';
  const rawBrand = typeof v.brand === 'string' ? v.brand : '';
  const rawAppend = typeof v.historyAppend === 'string' ? v.historyAppend : '';
  if (rawLocation === '' && rawBrand === '' && rawAppend === '') {
    return { ok: false, error: '바꿀 칸을 체크하고 값을 적어 주세요.' };
  }

  let location = '';
  if (rawLocation !== '') {
    const c = checkStocktakeLocation(rawLocation);
    if (!c.ok) return { ok: false, error: c.error };
    location = c.location;
  }
  let brand = '';
  if (rawBrand !== '') {
    const c = checkBulkBrand(rawBrand);
    if (!c.ok) return { ok: false, error: c.error };
    brand = c.brand;
  }
  let historyAppend = '';
  if (rawAppend !== '') {
    const c = checkHistoryAppend(rawAppend);
    if (!c.ok) return { ok: false, error: c.error };
    historyAppend = c.text;
  }
  return { ok: true, patch: { location, brand, historyAppend } };
}

// ───────── 고른 기기 ─────────

/** 한 줄에서 보는 것만 — `Asset` 이 그대로 들어맞습니다(화면·서버 공용) */
export type BulkEditItem = {
  assetId: string;
  category: string;
  location: string;
  history: string;
};

const SOLD_STATUSES = ['판매', '폐기'];

/** 지금 **임대 중**인가 — 위치 글자로만 판정(목록·현황판과 같은 `parseLocationStatus_`) */
export function isRentedRow(row: BulkEditItem): boolean {
  return parseLocationStatus_(row.location, row.category, row.history).status === RENTED_STATUS;
}

export type BulkEditCounts = {
  total: number;
  /** 지금 임대 중 — **위치는 안 바꿈**(나가 있는 기기를 창고 자리로 돌리면 돌아온 것처럼 보임) */
  rented: number;
  /** 판매·폐기 — 그대로 바꾸되 알려 줌 */
  sold: number;
  /** 자산번호가 겹쳐 서버가 거절할 줄 */
  dup: number;
};

export function bulkEditCounts(items: readonly BulkEditItem[], dupKeys: ReadonlySet<string>): BulkEditCounts {
  let rented = 0;
  let sold = 0;
  let dup = 0;
  for (const it of items) {
    const status = parseLocationStatus_(it.location, it.category, it.history).status;
    if (status === RENTED_STATUS) rented++;
    else if (SOLD_STATUSES.includes(status)) sold++;
    if (!skipAssetIdCheck(it.assetId) && dupKeys.has(dupAssetKey(it.assetId))) dup++;
  }
  return { total: items.length, rented, sold, dup };
}

/** 임대 중 기기에서 위치를 건너뛸 때 보여 주는 글 — 화면 안내와 서버 결과가 **같은 글자** */
export const RENTED_SKIP_TEXT = '임대 중이라 위치를 안 바꿨어요 — 반출 보고로 처리해 주세요.';

// ───────── 화면이 보여 줄 것(막는 까닭 · 미리 알림) ─────────

export type BulkEditView = {
  /** 저장을 막는 까닭('' 이면 저장 가능) */
  problem: string;
  /** 미리 알리는 말(막지는 않음) */
  notes: string[];
  /** 검사를 지난 값(problem 이 있으면 null) */
  patch: BulkEditPatch | null;
};

export function bulkEditView(
  items: readonly BulkEditItem[],
  raw: unknown,
  max: number,
  dupKeys: ReadonlySet<string>,
): BulkEditView {
  const counts = bulkEditCounts(items, dupKeys);
  const notes: string[] = [];
  const check = checkBulkEditValues(raw);
  const patch = check.ok ? check.patch : null;

  if (counts.dup > 0) {
    notes.push(`고른 것 중 ${counts.dup}대는 자산번호가 겹쳐 바꿀 수 없어요 — 기기 상세 창의 🔢 자산번호 바꾸기 로 먼저 정리해 주세요.`);
  }
  if (patch?.location && counts.rented > 0) {
    const rest = patch.brand || patch.historyAppend ? ' (제조사·비고는 그대로 바꿔요)' : '';
    notes.push(`임대 중 ${counts.rented}대는 위치를 안 바꿔요 — 반출 보고로 처리해 주세요.${rest}`);
  }
  if (counts.sold > 0) notes.push(`판매·폐기된 ${counts.sold}대도 그대로 바꿔요.`);
  if (patch?.location && isNonStockShelf(patch.location)) {
    notes.push('I·K 선반에 둔 기기는 재고 수에 안 들어가요.');
  }
  if (patch?.historyAppend) {
    notes.push(`비고 맨 뒤에 ' / ${patch.historyAppend}' 가 붙어요(이미 같은 글이 있으면 그대로 둬요).`);
  }

  let problem = '';
  if (items.length === 0) problem = '고른 기기가 없어요.';
  else if (items.length > max) problem = `한 번에 ${max}대까지 바꿀 수 있어요 — 선택을 줄여 주세요.`;
  else if (!check.ok) problem = check.error;
  else if (patch && patch.location !== '' && !patch.brand && !patch.historyAppend && counts.rented === items.length) {
    problem = '고른 기기가 모두 임대 중이라 위치를 바꿀 수 없어요.';
  }

  return { problem, notes, patch: problem ? null : patch };
}

/** 마지막 확인 창 글(글자 입력은 안 받음 — 자산 이력에 기기마다 한 줄씩 남습니다) */
export function bulkEditConfirmText(
  items: readonly BulkEditItem[],
  patch: BulkEditPatch,
  dupKeys: ReadonlySet<string>,
): string {
  const counts = bulkEditCounts(items, dupKeys);
  const lines: string[] = [];
  if (patch.location) lines.push(`· 위치 → ${patch.location}`);
  if (patch.brand) lines.push(`· 제조사 → ${patch.brand}`);
  if (patch.historyAppend) lines.push(`· 비고 뒤에 덧붙이기 → ${patch.historyAppend}`);
  const tail: string[] = [];
  if (patch.location && counts.rented > 0) tail.push(`임대 중 ${counts.rented}대는 위치를 안 바꿔요`);
  if (counts.dup > 0) tail.push(`자산번호가 겹친 ${counts.dup}대는 못 바꿔요`);
  return (
    `고른 ${items.length}대를 바꿀까요?\n\n${lines.join('\n')}` +
    (tail.length > 0 ? `\n\n(${tail.join(' · ')})` : '')
  );
}

// ───────── 줄마다 무엇을 쓸지(서버) ─────────

/** 실제로 바꿀 칸만 — 없는 칸은 손대지 않습니다 */
export type BulkRowChange = { location?: string; brand?: string; history?: string };

export type BulkRowPlan =
  | { kind: 'write'; next: BulkRowChange }
  /** 이미 그 값(바꿀 것이 없음) — 끝난 것으로 보고 체크를 풉니다 */
  | { kind: 'unchanged' }
  /** 아무것도 안 함(임대 중 기기의 위치) — 체크는 남겨 둡니다 */
  | { kind: 'skip'; reason: string }
  /** 그 줄만 거절(비고가 칸 길이를 넘음) */
  | { kind: 'refuse'; error: string };

/**
 * 줄 하나에 적용할 계획. **임대 중이면 위치만 건너뛰고** 제조사·비고는 그대로 바꿉니다
 * (오타 고치기 같은 일은 나가 있는 기기에도 해야 하므로).
 */
export function planBulkRow(row: BulkEditItem, patch: BulkEditPatch): BulkRowPlan {
  const next: BulkRowChange = {};
  let rentedBlocked = false;

  if (patch.location) {
    if (isRentedRow(row)) rentedBlocked = true;
    else next.location = patch.location;
  }
  if (patch.brand) next.brand = patch.brand;
  if (patch.historyAppend) {
    const p = planHistoryAppend(row.history, patch.historyAppend);
    if (p.kind === 'too_long') return { kind: 'refuse', error: p.error };
    if (p.kind === 'append') next.history = p.history;
  }

  if (next.location !== undefined || next.brand !== undefined || next.history !== undefined) {
    return { kind: 'write', next };
  }
  if (rentedBlocked) return { kind: 'skip', reason: RENTED_SKIP_TEXT };
  return { kind: 'unchanged' };
}

// ───────── 결과 ─────────

export type BulkEditRef = { assetId: string; category: string };
export type BulkEditNote = { assetId: string; message: string };

export type BulkEditResult = {
  /** 하나도 안 틀리고 끝까지 갔나 */
  ok: boolean;
  /** 값이 실제로 바뀐 대수 */
  done: number;
  /** 이미 그 값이라 바뀐 게 없던 대수 */
  unchanged: number;
  /** 일부러 안 한 줄(임대 중 기기의 위치 · 앱 DB 에 줄이 없음) */
  skipped: BulkEditNote[];
  /** 충돌·거절 */
  failed: BulkEditNote[];
  /** 끝난 기기(바뀜 + 이미 그 값) — 화면이 **이것만** 선택에서 뺍니다 */
  handled: BulkEditRef[];
  /** 더 해 봐야 다 같은 까닭으로 막혀 멈춤(표 없음·연결·한도) */
  stopped: boolean;
  /** 멈춰서 시도 못 한 대수 */
  notTried: number;
  /** 바꾸기는 됐는데 사람이 알면 좋은 것(자산 이력에 못 남김 등) */
  warnings: string[];
  /** 요청 자체를 거절한 까닭(줄마다가 아닌 전체) */
  error?: string;
};

/** 결과 → 알림 한 줄 */
export function bulkEditResultText(r: BulkEditResult): { text: string; kind: 'default' | 'warn' | 'error' } {
  if (r.error) return { text: r.error, kind: 'error' };
  const okCount = r.done + r.unchanged;
  const bits: string[] = [];
  if (r.done > 0) bits.push(`${r.done}대 바꿈`);
  if (r.unchanged > 0) bits.push(`${r.unchanged}대는 이미 그 값`);
  if (r.skipped.length > 0) bits.push(`${r.skipped.length}대는 안 바꿈`);
  if (r.failed.length > 0) bits.push(`${r.failed.length}대 못 함`);
  if (r.stopped && r.notTried > 0) bits.push(`${r.notTried}대는 시도 못 함`);

  if (r.failed.length === 0 && r.skipped.length === 0 && !r.stopped) {
    const warn = r.warnings.length > 0 ? ` — ${r.warnings[0]}` : '';
    if (r.done === 0 && r.unchanged > 0) {
      return { text: okCount === 1 ? '이미 그 값이에요.' : `${okCount}대 모두 이미 그 값이에요.`, kind: 'default' };
    }
    return { text: `${okCount}대 바꿨어요.${warn}`, kind: r.warnings.length > 0 ? 'warn' : 'default' };
  }

  const why = [...r.failed, ...r.skipped].slice(0, 2).map((f) => `${f.assetId}: ${f.message}`).join(' / ');
  return { text: `${bits.join(' · ')} — ${why}`, kind: r.failed.length > 0 ? 'warn' : 'default' };
}
