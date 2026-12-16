/**
 * 오버홀 기록 찾기 — **찾는 글자 다듬기 한 곳**(2026-12-17 사용자 "오버홀기록에서 업체명이나 자산번호 등으로 검색해서 기록볼수있게").
 * 순수(실행 import 는 같은 폴더 config.ts 하나 — 화면·서버·Node 시험이 같이 읽음). 로그 없음(업체명·자산번호가 섞임).
 *
 * ── 왜 다듬나 ──
 *   찾는 글자는 Supabase(PostgREST) `.or(...)` 글자 안에 그대로 들어간다. `,` `(` `)` 는 그 글자의 구분 기호,
 *   `%` `_` `*` 는 ilike 의 아무 글자 표시, `"` `\` 는 따옴표라서, 사람이 친 글을 그대로 끼워 넣으면
 *   질의가 깨지거나(오류) 엉뚱하게 넓어진다(예: `%` 하나면 **전부**가 걸림).
 *   그래서 **쓸 수 있는 글자만 남기고, 쓸 수 없는 글자가 나오면 그 앞까지만** 쓴다.
 *   (앞뒤를 이어 붙이면 — `OO상사(주)` → `OO상사주` — 어디에도 없는 글자가 되어 한 건도 못 찾음.
 *    앞부분만 쓰면 `…포함…` 찾기라 `OO상사(주)` 가 그대로 걸린다.)
 *
 * 예시 값은 전부 가짜(A0001 · OO상사).
 */
import { overhaulAssetKey } from './config';

/** 이 글자 수보다 짧으면 찾지 않음(한 글자면 거의 전부가 걸림) */
export const OVERHAUL_SEARCH_MIN = 2;
/** 찾는 글자 최대 길이 */
export const OVERHAUL_SEARCH_MAX = 60;
/** 한 번에 보여 주는 줄 수(기본) */
export const OVERHAUL_SEARCH_LIMIT = 200;
/** 한 번에 보여 주는 줄 수(최대) */
export const OVERHAUL_SEARCH_LIMIT_MAX = 500;

/** 남겨도 되는 글자 = 글자·숫자(한글 포함) · 공백 · 자산번호/시리얼/업체명에 흔한 `- . / + & #` */
const BAD_CHAR_RE = /[^\p{L}\p{N} \-./+&#]/u;
/** 줄바꿈·탭 같은 안 보이는 글자는 (자르지 말고) 공백으로 — 붙여넣기 끝에 흔히 붙음 */
const CONTROL_RE = /[\u0000-\u001f\u007f]/g;

export type OverhaulQueryClean =
  /** q = 글자로 찾을 값(asset_id·raw_asset_id·serial_raw·vendor_name) · key = 자산번호 열쇠로 찾을 값 */
  | { ok: true; q: string; key: string }
  /** empty = 아무것도 안 적음 · short = 두 글자 미만 */
  | { ok: false; reason: 'empty' | 'short' };

/**
 * 찾는 글자 다듬기 — NFKC → 안 보이는 글자 공백 → **쓸 수 없는 글자 앞까지만** → 공백 정리 → 60자.
 * `key` 는 자산번호 열쇠(overhaulAssetKey — NFKC·공백 뗌·대문자)라 `a-001` 로 쳐도 `A-001` 기록이 걸린다.
 */
export function cleanOverhaulQuery(raw: unknown): OverhaulQueryClean {
  const text = String(raw ?? '')
    .normalize('NFKC')
    .replace(CONTROL_RE, ' ');
  const bad = text.search(BAD_CHAR_RE);
  const cut = bad < 0 ? text : text.slice(0, bad);
  const q = cut.replace(/\s+/g, ' ').trim().slice(0, OVERHAUL_SEARCH_MAX).trim();
  if (!q) return { ok: false, reason: 'empty' };
  if (q.length < OVERHAUL_SEARCH_MIN) return { ok: false, reason: 'short' };
  return { ok: true, q, key: overhaulAssetKey(q) };
}

/**
 * 다듬은 값에 질의를 깨뜨릴 글자가 남아 있나 — 부르는 쪽(store.ts)이 `.or(...)` 에 넣기 전 한 번 더 보는 빗장.
 * 보통은 늘 false(cleanOverhaulQuery 가 이미 잘라 냄) — 다듬기 규칙을 고치다 구멍이 나도 질의가 안 새게.
 */
export function overhaulQueryRisky(value: string): boolean {
  return /[,()%_*"\\]/.test(value);
}
