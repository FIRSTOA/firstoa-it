/**
 * 자산번호 바꾸기 — **순수 규칙 한 곳**(설계 docs/tasks/2026-12-17-asset-id-change.md A16·A17·A5).
 *
 * 이 파일은 화면·서버가 같이 씁니다. **실행 import 는 순수 파일 다섯뿐**이라 Node 로 바로 시험할 수 있습니다.
 * 자산번호 꼴 정규식·열쇠 규칙·비고 꼬리 글자의 **사본을 다른 파일에 만들지 마세요** — 여기 하나만 고치면 되게.
 *
 * ★ 왜 조심해야 하나: 자산번호는 이 앱에서 기기를 가리키는 **유일한 이름표**입니다.
 *   비고에 붙이는 꼬리 글자(`구번호 A0001`)가 날짜 토막처럼 보이면
 *   ⓐ 반출 회수 입고가 "다시 나감"으로 막히고 ⓑ `새기기` 배지가 숨고 ⓒ `실재고체크완료` 배지가 숨습니다.
 *   그래서 꼬리는 **날짜로 시작하지 않고**, `/`·`*` 를 담지 않으며, **비고 맨 끝**에만 붙입니다.
 *   (2026-12-17 검사실 확인: 표본 21개로 historySegments 토막 수·SEG_DATE_RE·deriveIsNew·deriveMalicious·stripNewTag 모두 그대로)
 */

import { overhaulAssetKey } from '@/lib/overhaulSpec/config';
import { looksLikeAssetId as looksLikeTypicalAssetId } from '@/lib/overhaulSpec/paste';
import { looksLikeAssetId as looksLikeWideAssetId } from '@/lib/inventory/rentalGapRules';
import { hasManyAssetIds } from '@/lib/pcLifecycle/rules';
import { appendTail, historyHasTail } from '@/lib/withdrawal/stockRules';

// ───────── 상수 ─────────

/** 바꿀 수 있는 품목(IT재고 다섯 탭) — DB 검사 `it_asset_id_changes_category_values` 와 같아야 함 */
export const ASSET_ID_CATEGORIES = ['노트북', '데스크탑', '모니터', '빔프로젝트', '기타주변기기'] as const;
export type AssetIdCategory = (typeof ASSET_ID_CATEGORIES)[number];

/** 왜 바꾸나 — DB 검사 `it_asset_id_changes_reason_values` 와 같아야 함 */
export const ASSET_ID_REASONS = ['중복', '옛 번호', '그 밖'] as const;
export type AssetIdReason = (typeof ASSET_ID_REASONS)[number];

/** 되돌릴 수 없는 일이라 사람이 직접 쳐야 하는 글자 */
export const ASSET_ID_CONFIRM_WORD = '바꾸기';

/** 자산번호 길이 — works 쪽 꼴(`^[A-Z0-9._-]{1,30}$`)과 같게 */
export const ASSET_ID_MAX = 30;
export const ASSET_ID_MEMO_MAX = 120;
export const ASSET_ID_BY_MAX = 20;

/** 비고 꼬리 머리말. **날짜로 시작하지 않는 글자여야 합니다**(위 ★) */
export const OLD_ID_TAIL_HEAD = '구번호';

// ───────── 잠금·기록 줄 번호 (③ W-F2 M14, 2026-12-20) ─────────
//
// 기록 표 `it_asset_id_changes.row_number` 는 **not null · 2~1000000**(DB 검사 it_asset_id_changes_row_range)이고,
// 부분 유일 색인 `(category, row_number) where state='writing'` 이 **같은 줄 동시 바꾸기**를 막는 잠금입니다.
// 그런데 ③ W-F1·W-F2 뒤로는 **앱이 만든 줄**(`it_stock_assets.sheet_row` 가 비어 있음)이 생겨 넣을 값이 없었고,
// 그래서 그 기기는 자산번호를 영영 못 고쳤습니다. → **줄 id 로 만든 가짜 줄 번호**를 넣어 SQL 없이 풉니다.
//
// 지켜야 할 것:
//  · 같은 줄 id 는 **늘 같은 값**(그래야 잠금이 됩니다) · 값은 반드시 2~1000000 안
//  · 실제 시트 줄 번호와 **겹치지 않는 범위**(IT재고 탭이 가장 큰 것도 수천 줄이라 90만 위는 안 쓰입니다)
//  · 다른 줄끼리 부딪혀도 **값이 섞이지는 않습니다** — 그 둘을 같은 순간에 바꿀 때만 한쪽이 '다른 분이 쓰는 중'으로
//    잠시 막힐 뿐입니다(90초 뒤 저절로 풀림). 실제 쓰기는 늘 **줄 id** 로만 합니다.

/** 앱이 만든 줄의 가짜 줄 번호 범위 — 900000 ~ 999999 */
export const APP_LOCK_ROW_MIN = 900_000;
export const APP_LOCK_ROW_SPAN = 100_000;
/** 시트 줄 번호의 가장 작은 값(머리줄 1행 다음) — DB 검사 `it_asset_id_changes_row_range`(2~1000000)와 같음 */
export const LOCK_ROW_MIN = 2;

/**
 * 줄 id(uuid 글자) → 가짜 줄 번호 900000~999999. FNV-1a 32비트(순수·외부 의존 없음).
 * 같은 글자는 늘 같은 값이고, 값은 반드시 범위 안입니다.
 */
export function appLockRowNumber(rowId: string | null | undefined): number {
  const v = String(rowId ?? '');
  let h = 0x811c9dc5;
  for (let i = 0; i < v.length; i += 1) {
    h ^= v.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return APP_LOCK_ROW_MIN + (h % APP_LOCK_ROW_SPAN);
}

/**
 * 잠금·기록에 쓸 줄 번호 — 시트에서 온 줄이면 **그 줄 번호 그대로**(동작이 예전과 글자까지 같음),
 * 앱이 만든 줄이면 위 가짜 번호. 시트 줄이 90만 위일 수는 없어 두 값이 섞이지 않습니다.
 */
export function lockRowNumberFor(sheetRow: number | null | undefined, rowId: string | null | undefined): number {
  return typeof sheetRow === 'number' && Number.isInteger(sheetRow) && sheetRow >= LOCK_ROW_MIN && sheetRow < APP_LOCK_ROW_MIN
    ? sheetRow
    : appLockRowNumber(rowId);
}

// ───────── 열쇠·정리 ─────────

/**
 * 비교 열쇠 — NFKC · 띄어쓰기 없앰 · 대문자(`overhaulAssetKey` 와 **같은 규칙**).
 * 예약 열쇠·오버홀 열쇠와 같아야 서로 찾을 수 있습니다.
 */
export function assetIdKey(raw: string | null | undefined): string {
  return overhaulAssetKey(raw);
}

/**
 * 화면에서 친 글자 정리 — 앞뒤 공백 뗌 · NFKC · **영문 대문자**(사양 칸 `upperSpecInput` 과 같은 생각).
 * 시트에는 이 글자를 그대로 씁니다(열쇠가 아니라 보이는 값).
 */
export function cleanAssetIdInput(raw: string | null | undefined): string {
  return String(raw ?? '').normalize('NFKC').trim().replace(/[a-z]/g, (c) => c.toUpperCase());
}

export function cleanAssetIdMemo(raw: string | null | undefined): string {
  return String(raw ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, ASSET_ID_MEMO_MAX);
}

/** 쓰는 분 이름 — 전화·메일·주소 꼴은 이름으로 받지 않음(공지 `lib/notice/by.ts` 와 같은 생각) */
export function cleanAssetIdBy(raw: string | null | undefined): string {
  const v = String(raw ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  if (!v) return '';
  if (/[@:/\\]/.test(v) || /\d{3,}/.test(v)) return '';
  return v.slice(0, ASSET_ID_BY_MAX);
}

// ───────── 새 번호 검사 ─────────

export type AssetIdCheck =
  | { ok: true; value: string; key: string; typical: boolean }
  | { ok: false; code: 'empty' | 'many' | 'shape' | 'long' | 'same'; message: string };

/**
 * 새 자산번호가 쓸 수 있는 글자인가. **이 검사는 "시트 어딘가에 이미 있는지"는 보지 않습니다** —
 * 그것은 서버가 5탭을 읽어 따로 봅니다(설계 A4, 못 읽은 탭이 있으면 거절).
 *
 * `typical` = 흔한 꼴(영문 1~3자 + 숫자 3~6자)인지 — **막지 않고 화면에 "흔한 꼴이 아니에요"로 보여 주기만** 합니다.
 */
export function checkNewAssetId(raw: string | null | undefined, oldKey: string): AssetIdCheck {
  const value = cleanAssetIdInput(raw);
  if (!value) return { ok: false, code: 'empty', message: '새 자산번호를 적어 주세요.' };
  if (value.length > ASSET_ID_MAX) return { ok: false, code: 'long', message: `자산번호는 ${ASSET_ID_MAX}자까지예요.` };
  if (hasManyAssetIds(value)) return { ok: false, code: 'many', message: '자산번호를 하나만 적어 주세요.' };
  if (!looksLikeWideAssetId(assetIdKey(value))) {
    return { ok: false, code: 'shape', message: '영문·숫자와 . _ - 만 쓸 수 있어요(예: A0001).' };
  }
  const key = assetIdKey(value);
  if (key === assetIdKey(oldKey)) return { ok: false, code: 'same', message: '지금 번호와 같아요.' };
  return { ok: true, value, key, typical: looksLikeTypicalAssetId(value) };
}

// ───────── 비고 꼬리 ─────────

/** 꼬리 글자 — `구번호 A0001` */
export function oldIdTail(oldId: string): string {
  return `${OLD_ID_TAIL_HEAD} ${String(oldId ?? '').trim()}`;
}

/**
 * 옛 번호를 비고 꼬리로 써도 되는가.
 * `/` 는 토막을 쪼개고(= 날짜 판정·`새기기` 판정이 어긋남), `/*` 는 악성 표시(`deriveMalicious`)를 만듭니다.
 * 줄바꿈·탭도 거절합니다. 안 되면 **꼬리를 안 붙이고 앱 DB 에만 남깁니다**(설계 A6 — 시트 쓰기는 그래도 됨).
 */
export function canWriteOldTail(oldId: string | null | undefined): boolean {
  const v = String(oldId ?? '').trim();
  if (!v || v.length > ASSET_ID_MAX) return false;
  if (/[/*\u0000-\u001f]/.test(v)) return false;
  return /[A-Za-z0-9]/.test(v);
}

export type HistoryPlan = {
  /** 시트에 쓸 비고(안 바꾸면 before 와 같음) */
  history: string;
  /** 비고 칸을 쓸 필요가 있는지 */
  changed: boolean;
  reason: 'appended' | 'already' | 'unsafe';
};

/**
 * 비고에 `구번호 …` 꼬리를 **맨 끝에** 붙이는 계획(실제 쓰기는 서버).
 * - 이미 같은 꼬리가 있으면 다시 안 붙임(`already`)
 * - 옛 번호가 안전하지 않으면 비고를 안 건드림(`unsafe`)
 *
 * `appendTail` 을 **import 해서** 씁니다(사본 금지). 그 함수는 기존 비고의 앞뒤 공백을 뗍니다 —
 * 눈에 보이는 글자는 그대로이고, 토막 판정도 그대로입니다(검사실 확인).
 */
export function planHistoryWithOldId(history: string | null | undefined, oldId: string): HistoryPlan {
  const before = String(history ?? '');
  if (!canWriteOldTail(oldId)) return { history: before, changed: false, reason: 'unsafe' };
  const tail = oldIdTail(oldId);
  if (historyHasTail(before, tail)) return { history: before, changed: false, reason: 'already' };
  const next = appendTail(before, tail);
  return { history: next, changed: next !== before, reason: 'appended' };
}

// ───────── 시리얼 가리기·견주기 ─────────

/**
 * 시리얼 뒤 4자리만(`…3421`). **전체 시리얼을 브라우저로 보내지 않으려고** 미리 보기가 이 글자만 줍니다.
 * 미리 보기(`assetIdPreview`)와 줄 확인(`assetIdChange`)이 **같은 규칙을 써야** 하므로 여기 한 곳에 둡니다.
 */
export function maskSerialTail(raw: string | null | undefined): string {
  const v = String(raw ?? '').trim();
  if (!v) return '';
  return `…${v.slice(-4)}`;
}

/**
 * 시트에서 방금 읽은 시리얼(`full`)이 화면이 본 값(`seen`)과 같은 줄인가.
 * 화면은 가린 값(`…3421`)을 보내므로 그때는 **뒤 4자리로** 견줍니다. 가리지 않은 값이 오면 글자 전체로 견줍니다.
 * 둘 다 비어 있으면 같다고 봅니다(시리얼이 없는 기기도 있습니다).
 */
export function sameSerialSeen(full: string | null | undefined, seen: string | null | undefined): boolean {
  const s = String(seen ?? '').trim();
  const f = String(full ?? '').trim();
  if (!s) return f === '';
  if (s.startsWith('…')) return maskSerialTail(f) === s;
  const norm = (v: string) => v.normalize('NFKC').replace(/\s+/g, ' ').trim().toUpperCase();
  return norm(f) === norm(s);
}

// ───────── 자산 이력 메모 ─────────

/**
 * 자산 이력(`asset_movements.memo`) 한 줄 — 옛 번호 줄·새 번호 줄에 **같은 글자**를 넣습니다.
 * 두 줄 모두 `from_location`·`to_location` 을 **null** 로 넣어야 합니다(안 그러면 나간 기기 집계가 "오늘 나감"으로 셈 — 설계 A7).
 */
export function assetIdChangeMemo(oldId: string, newId: string, reason: AssetIdReason, by: string): string {
  const parts = [`자산번호 바꿈 — ${String(oldId).trim()} → ${String(newId).trim()}`, reason];
  const who = cleanAssetIdBy(by);
  if (who) parts.push(who);
  return parts.join(' · ');
}

// ───────── 확인 글자 ─────────

export function isConfirmWord(raw: string | null | undefined): boolean {
  return String(raw ?? '').trim() === ASSET_ID_CONFIRM_WORD;
}

export function isAssetIdCategory(v: string): v is AssetIdCategory {
  return (ASSET_ID_CATEGORIES as readonly string[]).includes(v);
}

export function isAssetIdReason(v: string): v is AssetIdReason {
  return (ASSET_ID_REASONS as readonly string[]).includes(v);
}
