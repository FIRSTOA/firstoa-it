/**
 * 자산기번 발번 — **카톡 글·복사 글**(순수: DB·fetch·시계 없음, 지금 시각은 인자. 같은 폴더 rules·config 만 씀).
 * 설계 docs/tasks/2026-12-18-asset-number-issue.md §6(글 모양) · §3-3(토막마다 한 줄) · D12(임계 아래일 때만 ⚠).
 *
 * 글은 **서버가 DB 값으로** 만들고(D19), 화면 미리 보기도 같은 함수를 부릅니다 — 글자까지 같아야 함.
 * 글 모양(보기 — 실제 접두·이름 아님):
 *   🔢 자산기번 출력
 *   1번 줄 (유지보수용)
 *   A0937 ~ A0999 · 63개
 *   A2000 ~ A2036 · 37개
 *   합 100개 · 요청 홍길동 · 12-18 14:30
 *   이 줄 마지막 → A2036
 *   ⚠ 이 줄 남은 번호 63개
 * (토막이 하나면 범위 줄도 하나, 남은 개수가 넉넉하면 마지막 ⚠ 줄은 없음)
 */
import { ASSET_NO_BY_MAX, ASSET_NO_LABEL_MAX, ASSET_NO_MESSAGE_MAX, LOW_REMAIN } from './config';
import type { AssetNoPiece } from './ranges';
import { formatAssetNo, listText, pieceLine, pieceSummary, piecesTotal } from './rules';

export type AssetNoMessageInput = {
  /** 사람이 말하는 "1번"(slot_no — 화면 차례가 아님, D4) */
  slotNo: number;
  /** 줄 쓰임(없으면 ''). 거래처 이름이 들어갈 수 있음 — 카톡·화면에만(로그·창구 응답 금지) */
  label: string;
  prefix: string;
  digits: number;
  /** 이번에 나간 토막들 */
  pieces: readonly AssetNoPiece[];
  /** 실제 개수(비우면 토막 합으로 셈) */
  count?: number;
  /** 요청자 이름(lib/assetNo/by.ts 로 거른 값) */
  byName: string;
  /** 뽑은 때(ms) — 글자는 한국 시각 */
  atMs: number;
  /** 이 줄의 마지막 번호(= 마지막 토막 끝). null 이면 그 줄을 안 적음 */
  lastNo: number | null;
  /** 이번 것을 뺀 **뒤** 남은 개수 — LOW_REMAIN 아래일 때만 마지막 ⚠ 줄 */
  remaining: number;
};

// ───────── 작은 도우미 ─────────

// eslint-disable-next-line no-control-regex
const BAD_CHARS_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028\u2029\u2060-\u2069\uFEFF]/g;

/** 한 줄 글로(줄바꿈·여러 칸 공백 → 한 칸), 글자 수(코드포인트)로 자르기 */
function oneLine(v: unknown, max: number): string {
  const s = String(v ?? '')
    .replace(/[\r\n\t]/g, ' ')
    .replace(BAD_CHARS_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  const cs = [...s];
  return cs.length <= max ? s : `${cs.slice(0, Math.max(1, max - 1)).join('').trimEnd()}…`;
}

/**
 * 한국 시각 `12-18 14:30` — `new Date().toISOString()` 을 그냥 쓰면 아침 9시 전에 하루 어긋남(lib/homeDashboard.ts kstToday 와 같은 규칙).
 * 읽을 수 없는 값이면 ''.
 */
export function kstStamp(atMs: number): string {
  if (typeof atMs !== 'number' || !Number.isFinite(atMs)) return '';
  const s = new Date(atMs + 9 * 3600_000).toISOString();
  return `${s.slice(5, 10)} ${s.slice(11, 16)}`;
}

/** 글자 수(코드포인트)로 자르기 */
function cut(s: string, max: number): string {
  const cs = [...s];
  return cs.length <= max ? s : cs.slice(0, max).join('');
}

// ───────── 카톡 글 ─────────

/** 카톡에 보내는 글(§6). 늘 글자를 돌려줍니다 — 길면 쓰임(label) 을 먼저 줄이고, 그래도 길면 ASSET_NO_MESSAGE_MAX 에서 자름 */
export function buildAssetNoMessage(input: AssetNoMessageInput): string {
  const total = Number.isSafeInteger(input?.count) && (input.count as number) > 0
    ? (input.count as number)
    : piecesTotal(input?.pieces ?? []);
  const by = oneLine(input?.byName, ASSET_NO_BY_MAX);
  const when = kstStamp(input?.atMs);

  const build = (labelMax: number): string => {
    const label = oneLine(input?.label, labelMax);
    const lines: string[] = ['🔢 자산기번 출력'];
    lines.push(`${input?.slotNo}번 줄${label ? ` (${label})` : ''}`);
    for (const p of input?.pieces ?? []) {
      const line = pieceLine(input.prefix, input.digits, p);
      if (line) lines.push(line);
    }
    const tail = [`합 ${total}개`];
    if (by) tail.push(`요청 ${by}`);
    if (when) tail.push(when);
    lines.push(tail.join(' · '));
    const last = input?.lastNo === null || input?.lastNo === undefined
      ? ''
      : formatAssetNo(input.prefix, input.digits, input.lastNo);
    if (last) lines.push(`이 줄 마지막 → ${last}`);
    const left = Number.isSafeInteger(input?.remaining) ? input.remaining : -1;
    if (left >= 0 && left < LOW_REMAIN) lines.push(`⚠ 이 줄 남은 번호 ${left}개`);
    return lines.join('\n');
  };

  let msg = build(ASSET_NO_LABEL_MAX);
  if ([...msg].length > ASSET_NO_MESSAGE_MAX) msg = build(10);
  return cut(msg, ASSET_NO_MESSAGE_MAX);
}

// ───────── 화면 복사 단추 ─────────

/** `[📋 범위만 복사]` — 토막마다 한 줄 + (두 토막 이상이면) `합 n개` */
export function assetNoCopyRanges(prefix: string, digits: number, pieces: readonly AssetNoPiece[]): string {
  return pieceSummary(prefix, digits, pieces);
}

/** `[📋 번호 전체 복사]` — 번호를 줄마다 하나씩(라벨 프로그램에 붙여넣는 글) */
export function assetNoCopyNumbers(prefix: string, digits: number, pieces: readonly AssetNoPiece[]): string {
  return listText(prefix, digits, pieces);
}
