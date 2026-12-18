/**
 * 자산기번 발번 — **번호 글자** 만들기(순수. 값 import 없음, 같은 폴더 ranges.ts 의 타입만 가져옴 — 화면·서버·창구 공용).
 * 설계 docs/tasks/2026-12-18-asset-number-issue.md §3-2 끝줄 · §3-3(쪼개진 범위를 어디에 어떻게 적나) · §6.
 *
 * 번호 글자 = **접두 + 0으로 채운 번호**(D6). 보기는 전부 A·0001 꼴 — 실제 접두·번호대는 DB 에만 있습니다(공개 저장소).
 * 화면·카톡·창구가 **같은 글자**를 보여 주어야 하므로 여기 말고 다른 곳에서 번호 글자를 만들지 말 것.
 */
import type { AssetNoPiece } from './ranges';

/** `[📋 번호 전체 복사]` 가 한 번에 적는 번호 최대 — 넘으면 끊고 마지막에 몇 개가 빠졌는지 적음(조용히 자르지 않음) */
export const LIST_TEXT_MAX = 2000;

// 글자가 깨지지 않게 — 접두에 섞여 들어온 줄바꿈·보이지 않는 글자만 뗌(띄어쓰기는 checkSeries 가 막음)
// eslint-disable-next-line no-control-regex
const BAD_CHARS_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028\u2029\u2060-\u2069\uFEFF]/g;

function prefixText(prefix: unknown): string {
  return String(prefix ?? '').replace(BAD_CHARS_RE, '');
}

function digitsOf(digits: unknown): number {
  const d = typeof digits === 'number' && Number.isSafeInteger(digits) ? digits : 0;
  return d > 0 && d <= 10 ? d : 0;
}

/**
 * 번호 하나 → 글자(`A` + `0001`). 자리수보다 긴 수는 **자르지 않고 그대로** 적습니다(라벨에 틀린 번호가 나가지 않게).
 * 정수가 아니거나 음수면 ''(부르는 쪽이 빈 글자를 보고 알아챌 수 있게).
 */
export function formatAssetNo(prefix: string, digits: number, n: number): string {
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return '';
  return `${prefixText(prefix)}${String(n).padStart(digitsOf(digits), '0')}`;
}

/** 번호 하나 읽기 — 0 이상 정수일 때만(아니면 null) */
function noOf(v: unknown): number | null {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;
}

/** 토막 하나의 번호 개수(값이 이상하면 0) */
export function pieceCount(piece: AssetNoPiece): number {
  const a = noOf(piece?.from);
  const b = noOf(piece?.to);
  if (a === null || b === null || b < a) return 0;
  return b - a + 1;
}

/** 토막 목록의 번호 개수 합 */
export function piecesTotal(pieces: readonly AssetNoPiece[]): number {
  let n = 0;
  for (const p of pieces ?? []) n += pieceCount(p);
  return n;
}

/** 토막 하나 → 범위 글자 `A0937 ~ A0999`(한 개짜리는 `A0937`). 개수는 안 붙음 — 개수까지 필요하면 pieceLine */
export function rangeText(prefix: string, digits: number, piece: AssetNoPiece): string {
  const from = noOf(piece?.from);
  const to = noOf(piece?.to);
  if (from === null || to === null || to < from) return '';
  const a = formatAssetNo(prefix, digits, from);
  const b = formatAssetNo(prefix, digits, to);
  if (!a || !b) return '';
  return a === b ? a : `${a} ~ ${b}`;
}

/** 토막 하나 → 카톡·화면에 적는 한 줄 `A0937 ~ A0999 · 63개` */
export function pieceLine(prefix: string, digits: number, piece: AssetNoPiece): string {
  const r = rangeText(prefix, digits, piece);
  return r ? `${r} · ${pieceCount(piece)}개` : '';
}

/**
 * 토막마다 한 줄 + (두 토막 이상이면) 마지막에 `합 n개` — `[📋 범위만 복사]` 와 확인 창이 쓰는 글(§3-3).
 * 한 토막이면 합계 줄을 안 붙입니다(같은 숫자가 두 번 나와 헷갈리지 않게).
 */
export function pieceSummary(prefix: string, digits: number, pieces: readonly AssetNoPiece[]): string {
  const lines = (pieces ?? []).map((p) => pieceLine(prefix, digits, p)).filter(Boolean);
  if (!lines.length) return '';
  if (lines.length === 1) return lines[0];
  return `${lines.join('\n')}\n합 ${piecesTotal(pieces)}개`;
}

/**
 * 번호를 **줄마다 하나씩** — `[📋 번호 전체 복사]`(라벨 프로그램에 붙여넣는 글).
 * 한 번에 뽑는 수는 ISSUE_MAX(500) 라 걸릴 일이 없지만, 방어로 `max` 개에서 끊고 **몇 개가 빠졌는지 마지막 줄에 적습니다**.
 */
export function listText(
  prefix: string,
  digits: number,
  pieces: readonly AssetNoPiece[],
  max: number = LIST_TEXT_MAX,
): string {
  const cap = Number.isSafeInteger(max) && max > 0 ? max : LIST_TEXT_MAX;
  const out: string[] = [];
  let cut = 0;
  for (const p of pieces ?? []) {
    const n = pieceCount(p);
    if (!n) continue;
    for (let i = 0; i < n; i += 1) {
      if (out.length >= cap) {
        cut += 1;
        continue;
      }
      const s = formatAssetNo(prefix, digits, p.from + i);
      if (s) out.push(s);
    }
  }
  if (cut > 0) out.push(`… 그 밖 ${cut}개(복사가 너무 길어 끊었어요)`);
  return out.join('\n');
}
