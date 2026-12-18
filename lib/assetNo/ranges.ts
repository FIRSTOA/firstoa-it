/**
 * 자산기번 발번 — 번호 구간 계산(**import 0줄**: `node --experimental-strip-types lib/assetNo/ranges.ts` 로 바로 돌려 볼 수 있어야 함).
 * 설계 docs/tasks/2026-12-18-asset-number-issue.md — 맨 위 ⓘ 사용자 답 → §0-2 D7·D8·D9·D10·D11·D12 → §3.
 *
 * ── 이 파일이 왜 중요한가 ──
 *   **다음 번호는 +1 이 아닙니다**(사용자 답 Q2). 줄마다 사람이 넣은 "쓸 수 있는 구간"에서 "건너뛸 구간"을 뺀 **토막**들이 진짜 번호대이고,
 *   다음 번호는 그 토막 안에서 마지막으로 쓴 번호 **다음에 오는 번호**입니다. 보기: 구간 0001~9999 · 건너뛸 1000~1999 · 마지막 0999 → 다음 **2000**.
 *   화면·서버·창구가 **전부 이 함수들만** 부릅니다(사본 금지 — 한쪽만 고치면 "화면엔 2000, 실제론 1000" 이 됩니다).
 *
 * ── 안전 쪽으로 기울이는 규칙(값이 이상할 때) ──
 *   · 읽을 수 없는 값(정수 아님·자리수 넘음·구간 거꾸로)이면 **쓸 수 있는 토막을 0개로** 돌려줍니다 = 아무 번호도 안 나감(막는 쪽).
 *   · 건너뛸 구간이 거꾸로 적혔으면(from > to) **두 수 사이를 통째로 막습니다**(덜 막는 쪽으로 짐작하지 않음).
 *   · 구간 밖으로 삐져나온 건너뛸 구간은 구간 안쪽으로 잘라서 뺍니다. 저장을 막는 것은 checkSeries 가 따로 합니다.
 *   · `lastNo` 가 건너뛸 구간 안이거나 구간 밖이어도(사람이 잘못 넣음) **그보다 큰 첫 번째 쓸 수 있는 번호**를 돌려줍니다.
 *
 * 실제 접두 글자·번호대는 여기에 한 글자도 없습니다(공개 저장소) — 보기는 전부 A·0001 꼴.
 */

// ───────── 모양 ─────────

/** 번호 토막 하나(둘 다 포함 — from ≤ to). 건너뛸 구간(blocks)·뽑은 토막(pieces)이 같은 모양 */
export type AssetNoPiece = { from: number; to: number };

/**
 * 번호 줄에서 **구간 계산에 쓰는 칸만** 모은 모양(DB 줄 it_asset_no_series 를 그대로 넘겨도 됨 — 나머지 칸은 안 봄).
 * `lastNo` null = 아직 하나도 안 뽑음.
 */
export type AssetNoSeries = {
  readonly slotNo: number;
  readonly prefix: string;
  readonly digits: number;
  readonly rangeStart: number;
  readonly rangeEnd: number;
  readonly blocks: readonly AssetNoPiece[];
  readonly lastNo: number | null;
};

/** takeNumbers 가 거절한 까닭 */
export type AssetNoTakeFail =
  /** 줄 값이 올바르지 않음(checkSeries 가 글을 줌) */
  | 'series'
  /** 요청 개수가 1 이상 정수가 아님 */
  | 'count'
  /** 남은 번호가 요청 개수보다 적음 — **한 개도 안 뽑음**(D10) */
  | 'short'
  /** 토막이 maxPieces 보다 많아짐(D9) */
  | 'pieces';

/** takeNumbers 결과. 실패해도 `short`(= 남은 개수)를 늘 같이 줌 — 화면이 "이 줄은 n개 남았어요" 를 바로 쓸 수 있게 */
export type AssetNoTake =
  | {
      ok: true;
      /** 나갈 토막들(차례대로, 1개 이상 maxPieces 개 이하) */
      pieces: AssetNoPiece[];
      /** 첫 토막 시작 */
      startNo: number;
      /** 마지막 토막 끝 — 토막이 나뉘면 `startNo + total − 1` 보다 **큽니다**(건너뛴 만큼) */
      endNo: number;
      /** 실제 개수(= 요청 개수) */
      total: number;
      /** 이번 것을 뺀 뒤 남는 개수 */
      remainingAfter: number;
    }
  | {
      ok: false;
      code: AssetNoTakeFail;
      /** **남은 개수**(모자랄 때 "n개 남았어요" 에 쓰는 값) */
      short: number;
      /** 요청했던 개수 */
      need: number;
      /** code='pieces' 일 때 몇 토막이 되는지 보여 주려고(그 밖에는 빈 배열) */
      pieces: AssetNoPiece[];
    };

// ───────── 한도 ─────────

/** 자리수 한도 — DB 검사(supabase/asset_no_schema.sql)와 같아야 함 */
export const DIGITS_MIN = 1;
export const DIGITS_MAX = 10;
/** 줄 번호(사람이 말하는 "1번") 한도 — D4 */
export const SLOT_NO_MIN = 1;
export const SLOT_NO_MAX = 999;
/** 접두 글자 최대 */
export const PREFIX_MAX = 8;
/** 건너뛸 구간 최대 개수 */
export const BLOCKS_MAX = 10;
/**
 * 토막 최대(takeNumbers 기본값) — **config.ts `ISSUE_PIECES_MAX` 와 같은 값이어야 함**(이 파일은 import 0 이라 사본).
 * 고칠 때는 **두 곳 다**. 부르는 쪽은 `takeNumbers(series, count, { maxPieces: ISSUE_PIECES_MAX })` 로 넘겨 주세요.
 */
export const RANGE_MAX_PIECES = 5;

// ───────── 값 읽기(작은 도우미) ─────────

/** 정수일 때만 그 수, 아니면 null(짐작하지 않음) */
function intOf(v: unknown): number | null {
  return typeof v === 'number' && Number.isSafeInteger(v) ? v : null;
}

/** 자리수로 적을 수 있는 가장 큰 수(자리수 4 → 9999) */
export function maxNoOf(digits: number): number | null {
  const d = intOf(digits);
  if (d === null || d < DIGITS_MIN || d > DIGITS_MAX) return null;
  return 10 ** d - 1;
}

/** 접두 글자 견주기용 열쇠 — 띄어쓰기·대소문자 차이를 같은 것으로 봄(겹침 검사가 헐거워지지 않게) */
export function prefixKey(prefix: unknown): string {
  return String(prefix ?? '')
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .toUpperCase();
}

/** 쓸 수 있는 구간 자체(건너뛰기 빼기 전). 값이 이상하면 null */
function baseRangeOf(series: AssetNoSeries): AssetNoPiece | null {
  const max = maxNoOf(series?.digits);
  if (max === null) return null;
  const from = intOf(series?.rangeStart);
  const to = intOf(series?.rangeEnd);
  if (from === null || to === null) return null;
  if (from < 0 || to > max || from > to) return null;
  return { from, to };
}

/** 건너뛸 구간 목록 읽기 — 한 칸이라도 못 읽으면 ok:false(그러면 쓸 수 있는 토막을 0개로 = 막는 쪽) */
function blocksOf(series: AssetNoSeries): { ok: boolean; list: AssetNoPiece[] } {
  const raw = series?.blocks;
  if (raw === null || raw === undefined) return { ok: true, list: [] };
  if (!Array.isArray(raw)) return { ok: false, list: [] };
  const list: AssetNoPiece[] = [];
  for (const p of raw) {
    if (!p || typeof p !== 'object') return { ok: false, list: [] };
    const a = intOf((p as { from?: unknown }).from);
    const b = intOf((p as { to?: unknown }).to);
    if (a === null || b === null || a < 0 || b < 0) return { ok: false, list: [] };
    // 거꾸로 적혔으면 두 수 사이를 통째로 막음(짐작해서 덜 막지 않음)
    list.push(a <= b ? { from: a, to: b } : { from: b, to: a });
  }
  return { ok: true, list };
}

/** 토막들을 시작 번호 순으로 정렬하고, 겹치거나 맞닿은 것(to + 1 === from)은 하나로 합침 */
export function mergePieces(list: readonly AssetNoPiece[]): AssetNoPiece[] {
  const xs = [...list].filter((p) => p.from <= p.to).sort((a, b) => a.from - b.from || a.to - b.to);
  const out: AssetNoPiece[] = [];
  for (const p of xs) {
    const last = out[out.length - 1];
    if (last && p.from <= last.to + 1) {
      if (p.to > last.to) last.to = p.to;
    } else {
      out.push({ from: p.from, to: p.to });
    }
  }
  return out;
}

/** 토막 목록의 번호 개수 합 */
export function countOfSpans(spans: readonly AssetNoPiece[]): number {
  let n = 0;
  for (const s of spans) n += s.to - s.from + 1;
  return n;
}

// ───────── 쓸 수 있는 토막 ─────────

/**
 * **쓸 수 있는 구간 − 건너뛸 구간** = 쓸 수 있는 토막 목록(시작 번호 순, 서로 안 겹침).
 * `lastNo` 는 보지 않습니다(= 이 줄이 통틀어 쓸 수 있는 번호대). 값이 이상하면 **빈 배열**(아무 번호도 못 씀).
 */
export function usableSpans(series: AssetNoSeries): AssetNoPiece[] {
  const base = baseRangeOf(series);
  if (!base) return [];
  const read = blocksOf(series);
  if (!read.ok) return [];

  // 구간 안쪽으로 자른 뒤 합치기 — 구간 밖으로 삐져나온 건너뛰기는 겹치는 부분만 막음
  const clipped: AssetNoPiece[] = [];
  for (const b of read.list) {
    const from = Math.max(b.from, base.from);
    const to = Math.min(b.to, base.to);
    if (from <= to) clipped.push({ from, to });
  }
  const blocks = mergePieces(clipped);

  const out: AssetNoPiece[] = [];
  let cur = base.from;
  for (const b of blocks) {
    if (b.from > cur) out.push({ from: cur, to: b.from - 1 });
    if (b.to + 1 > cur) cur = b.to + 1;
    if (cur > base.to) break;
  }
  if (cur <= base.to) out.push({ from: cur, to: base.to });
  return out;
}

/**
 * **아직 안 쓴** 토막들(= usableSpans 에서 `lastNo` 이하를 잘라낸 것).
 * `lastNo` 가 null 이면 usableSpans 그대로, 정수가 아니면 **빈 배열**(못 읽는 값으로 번호를 내보내지 않음).
 */
export function remainingSpans(series: AssetNoSeries): AssetNoPiece[] {
  const spans = usableSpans(series);
  const raw = series?.lastNo;
  if (raw === null || raw === undefined) return spans;
  const last = intOf(raw);
  if (last === null) return [];
  const out: AssetNoPiece[] = [];
  for (const s of spans) {
    if (s.to <= last) continue;
    out.push({ from: Math.max(s.from, last + 1), to: s.to });
  }
  return out;
}

/** **다음에 쓸 수 있는 번호** 하나(다 썼으면 null) — 건너뛸 구간은 이미 지나간 값(D8) */
export function nextNo(series: AssetNoSeries): number | null {
  const spans = remainingSpans(series);
  return spans.length ? spans[0].from : null;
}

/** 이 줄에 **남은 번호 개수**(D12) */
export function remainingCount(series: AssetNoSeries): number {
  return countOfSpans(remainingSpans(series));
}

/**
 * 번호 `count` 개를 집음 — 건너뛸 구간을 **지나서 이어 채움**(D9).
 * **부분 발급 없음**(D10): 다 못 채우면 `{ ok:false, code:'short', short: 남은 개수 }` 로 돌려주고 **한 개도 안 집습니다**.
 * 토막이 `maxPieces`(기본 RANGE_MAX_PIECES = config.ts ISSUE_PIECES_MAX) 보다 많아지면 `code:'pieces'`.
 * 한 번에 몇 개까지인지(ISSUE_MAX)는 여기서 안 봅니다 — 부르는 쪽(서버·화면)이 봅니다.
 */
export function takeNumbers(
  series: AssetNoSeries,
  count: number,
  opts: { maxPieces?: number } = {},
): AssetNoTake {
  const maxPieces = intOf(opts.maxPieces) ?? RANGE_MAX_PIECES;
  const need = intOf(count) ?? 0;
  const bad = (code: AssetNoTakeFail, short: number, pieces: AssetNoPiece[] = []): AssetNoTake => ({
    ok: false,
    code,
    short,
    need,
    pieces,
  });

  if (checkSeries(series)) return bad('series', 0);
  if (need < 1) return bad('count', remainingCount(series));
  if (maxPieces < 1) return bad('pieces', remainingCount(series));

  const spans = remainingSpans(series);
  const remaining = countOfSpans(spans);
  if (remaining < need) return bad('short', remaining);

  const pieces: AssetNoPiece[] = [];
  let left = need;
  for (const s of spans) {
    if (left <= 0) break;
    const size = s.to - s.from + 1;
    const take = Math.min(size, left);
    pieces.push({ from: s.from, to: s.from + take - 1 });
    left -= take;
  }
  if (left > 0 || !pieces.length) return bad('short', remaining); // 위에서 걸러지지만 방어
  if (pieces.length > maxPieces) return bad('pieces', remaining, pieces);

  return {
    ok: true,
    pieces,
    startNo: pieces[0].from,
    endNo: pieces[pieces.length - 1].to,
    total: need,
    remainingAfter: remaining - need,
  };
}

// ───────── 줄끼리 겹침(D11) ─────────

/**
 * 같은 접두·같은 자리수인 **다른 줄**과 쓸 수 있는 토막이 겹치면 그 줄 번호(slotNo) 목록을 돌려줌(겹치는 게 없으면 빈 배열).
 * 자기 줄은 `slotNo` 로 뺍니다(slot_no 는 표에서 유일). 쉼(active=false) 줄을 뺄지는 **부르는 쪽**에서 — 여기선 받은 목록 전부를 봅니다.
 */
export function overlapsOthers(series: AssetNoSeries, others: readonly AssetNoSeries[]): number[] {
  const mine = usableSpans(series);
  if (!mine.length) return [];
  const key = prefixKey(series?.prefix);
  const digits = intOf(series?.digits);
  const hit = new Set<number>();
  for (const o of others ?? []) {
    if (!o) continue;
    const slot = intOf(o.slotNo);
    if (slot === null || slot === intOf(series?.slotNo)) continue;
    if (intOf(o.digits) !== digits || prefixKey(o.prefix) !== key) continue;
    const theirs = usableSpans(o);
    if (theirs.some((t) => mine.some((m) => t.from <= m.to && m.from <= t.to))) hit.add(slot);
  }
  return [...hit].sort((a, b) => a - b);
}

// ───────── 줄 값 검사 ─────────

/**
 * 줄 값이 올바른지 — 틀렸으면 **사람이 읽을 한국어 한 줄**, 괜찮으면 null.
 * 번호대 글자(실제 값)는 넣지 않습니다 — 자리수로 정해지는 한도만 적습니다.
 *
 * `lastNo` 가 구간 밖이거나 건너뛸 구간 안인 것은 **틀린 값으로 보지 않습니다**(사람이 옛 번호를 적을 수 있음 — nextNo 가 알아서 건너뜀).
 * 자리수로 적을 수 없는 `lastNo`(음수·자리수 넘음)만 막습니다.
 */
export function checkSeries(series: AssetNoSeries): string | null {
  if (!series || typeof series !== 'object') return '줄 값을 읽을 수 없어요.';

  const slot = intOf(series.slotNo);
  if (slot === null || slot < SLOT_NO_MIN || slot > SLOT_NO_MAX) {
    return `줄 번호는 ${SLOT_NO_MIN}~${SLOT_NO_MAX} 사이 정수여야 해요.`;
  }

  const prefix = String(series.prefix ?? '');
  if ([...prefix].length > PREFIX_MAX) return `접두 글자는 ${PREFIX_MAX}자까지예요.`;
  if (prefix !== prefix.trim() || /\s/.test(prefix)) return '접두 글자에 띄어쓰기를 넣을 수 없어요.';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028\u2029\uFEFF]/.test(prefix)) {
    return '접두 글자에 보이지 않는 글자가 섞여 있어요. 다시 적어 주세요.';
  }

  const max = maxNoOf(series.digits);
  if (max === null) return `자리수는 ${DIGITS_MIN}~${DIGITS_MAX} 사이 정수여야 해요.`;

  const from = intOf(series.rangeStart);
  const to = intOf(series.rangeEnd);
  if (from === null || to === null) return '쓸 수 있는 구간의 시작·끝은 정수로 적어 주세요.';
  if (from < 0 || to < 0) return '쓸 수 있는 구간에 음수를 넣을 수 없어요.';
  if (from > to) return '쓸 수 있는 구간의 시작이 끝보다 커요.';
  if (to > max) return `쓸 수 있는 구간이 자리수를 넘어요(자리수 ${intOf(series.digits)} 이면 ${max} 까지).`;

  const raw = series.blocks;
  if (raw !== null && raw !== undefined && !Array.isArray(raw)) return '건너뛸 구간 목록을 읽을 수 없어요.';
  const read = blocksOf(series);
  if (!read.ok) return '건너뛸 구간의 시작·끝은 0 이상 정수로 적어 주세요.';
  if (read.list.length > BLOCKS_MAX) return `건너뛸 구간은 ${BLOCKS_MAX}개까지예요.`;
  for (const b of Array.isArray(raw) ? raw : []) {
    const a = intOf((b as { from?: unknown })?.from);
    const z = intOf((b as { to?: unknown })?.to);
    if (a !== null && z !== null && a > z) return '건너뛸 구간의 시작이 끝보다 커요.';
  }
  for (const b of read.list) {
    if (b.from < from || b.to > to) return '건너뛸 구간이 쓸 수 있는 구간 밖으로 나가요.';
  }
  // 서로 겹치는지 — 맞닿은 것(앞 토막 to + 1 === 뒤 토막 from)은 겹침이 아니라 괜찮음
  for (let i = 1; i < read.list.length; i += 1) {
    for (let j = 0; j < i; j += 1) {
      const a = read.list[i];
      const b = read.list[j];
      if (a.from <= b.to && b.from <= a.to) return '건너뛸 구간끼리 겹쳐요.';
    }
  }

  const last = series.lastNo;
  if (last !== null && last !== undefined) {
    const n = intOf(last);
    if (n === null || n < 0 || n > max) return '마지막으로 쓴 번호가 자리수를 넘거나 숫자가 아니에요.';
  }

  if (!usableSpans(series).length) {
    return '건너뛸 구간이 쓸 수 있는 구간을 전부 덮어서 쓸 수 있는 번호가 하나도 없어요.';
  }
  return null;
}
