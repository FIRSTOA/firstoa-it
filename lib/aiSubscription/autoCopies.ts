/**
 * AI 구독 결제 — 매일 자동 받기에서 **번호 없는 줄**(API 충전)이 같은 메일의 사본인지 따로 낸 돈인지. 순수.
 * 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §4-3. 번호 있는 줄은 열쇠(서비스|번호)로 저절로 한 건이라 여기서 안 건드림.
 *
 *  ① collapseCopies — 이 글 안: 서비스·통화·금액이 같고 **메일함이 다르고** 받은 시각이 5분 안이면 같은 메일 → 하나만.
 *  ② placeRows — 남은 줄을 이미 저장된 줄·남겨 둔 줄과 **받은 시각으로 짝지은 뒤**, 짝이 없는 줄에만 빈 번호(#n)를 줌.
 *     설계 글의 "시각 순으로 #1·#2"를 그대로 하면, 09:12(#1)가 저장된 뒤 밀린 메일함에서 08:00 이 나올 때 08:00 이 #1(같음)·09:12 가 #2(새로)가 되어
 *     **08:00 은 사라지고 09:12 는 두 번** 저장됨 → 시각이 같은 것끼리 먼저 짝.
 * 시각은 메일 날짜까지 합친 분으로 견줌(자정을 넘긴 사본도 알아봄).
 */
import { AI_AUTO_APART_MIN, AI_AUTO_COPY_MIN } from './autoConfig';
import { AI_BOX_CHATGPT } from './autoTypes';
import type { AiAutoBox, AiAutoRow } from './autoTypes';
import { dedupBase } from './dedup';
import type { AiExistingRow, AiReceiptClean } from './types';

/** ChatGPT 결제 화면에서 옮긴 줄의 상품 이름(지시문 CHATGPT_PAGE 와 같은 글자) */
export const CHATGPT_PRODUCTS = ['ChatGPT Business', '워크스페이스 크레딧'] as const;
const plain = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
export function chatgptProduct(product: string): string {
  return CHATGPT_PRODUCTS.find((p) => plain(p) === plain(product)) ?? '';
}

/** 받은 때 → 분(견주기용). 날짜나 시각을 모르면 null */
export function minuteOf(mailDate: string | null | undefined, mailTime: string | null | undefined): number | null {
  if (!mailDate || !mailTime) return null;
  const t = Date.parse(`${mailDate}T${mailTime}:00Z`);
  return Number.isFinite(t) ? t / 60_000 : null;
}

/** 서비스·통화·금액만(결제일·번호 뺌) */
const amountKey = (r: AiReceiptClean) => dedupBase({ ...r, receiptNo: '', paidOn: '' });

type Seen = { box: AiAutoBox | ''; minute: number | null };
/** 사본을 합친 뒤 남은 줄 + 어느 메일함에서 몇 시에 봤는지 */
export type AiKeptRow = AiAutoRow & { seen: Seen[] };

const CONF: Record<string, number> = { high: 0, medium: 1, low: 2, '': 3 };

/** ① 같은 메일의 사본 합치기. copies = 사본이라 버린 줄 → 남긴 줄(index) */
export function collapseCopies(rows: readonly AiAutoRow[]): { kept: AiKeptRow[]; copies: Map<number, number> } {
  type Cluster = { seen: Seen[]; rows: AiAutoRow[] };
  const groups = new Map<string, Cluster[]>();
  const timed: { r: AiAutoRow; minute: number }[] = [];
  const alone: AiAutoRow[] = [];
  for (const r of rows) {
    const minute = r.receipt && !r.receipt.receiptNo && r.box && r.box !== AI_BOX_CHATGPT ? minuteOf(r.receipt.mailDate, r.mailTime) : null;
    if (minute === null) alone.push(r);
    else timed.push({ r, minute });
  }
  timed.sort((a, b) => a.minute - b.minute || a.r.index - b.r.index);
  for (const { r, minute } of timed) {
    const key = amountKey(r.receipt!);
    const list = groups.get(key) ?? [];
    groups.set(key, list);
    // 이 메일함이 아직 없는 무리 중 시각이 가장 가까운 것(같은 메일함에 두 통이면 따로 낸 돈)
    const gap = (c: Cluster) => Math.min(...c.seen.map((s) => Math.abs(s.minute! - minute)));
    const near = list.filter((c) => !c.seen.some((s) => s.box === r.box) && gap(c) <= AI_AUTO_COPY_MIN).sort((a, b) => gap(a) - gap(b))[0];
    if (near) {
      near.seen.push({ box: r.box, minute });
      near.rows.push(r);
    } else list.push({ seen: [{ box: r.box, minute }], rows: [r] });
  }
  const kept: AiKeptRow[] = alone.map((r) => ({ ...r, seen: [{ box: r.box, minute: r.receipt ? minuteOf(r.receipt.mailDate, r.mailTime) : null }] }));
  const copies = new Map<number, number>();
  for (const c of [...groups.values()].flat()) {
    // 가장 온전히 읽은 줄을 남김
    const [best, ...rest] = [...c.rows].sort((a, b) => CONF[a.receipt!.confidence] - CONF[b.receipt!.confidence] || a.reasons.length - b.reasons.length || a.index - b.index);
    kept.push({ ...best, seen: c.seen });
    for (const r of rest) copies.set(r.index, best.index);
  }
  return { kept: kept.sort((a, b) => a.index - b.index), copies };
}

// ───────── ② 저장된 줄·남겨 둔 줄과 짝짓기 ─────────

/**
 * 남겨 둠 열쇠 — 번호 있는 줄은 중복 열쇠, 번호 없는 줄은 `앞부분@날짜 시각`(시각을 모르면 `앞부분@#n`). 300자 안.
 * 번호 없는 줄을 #n 만으로 적지 않는 까닭: #n 은 저장된 줄이 늘면 달라져, 다음 날 같은 메일이 또 남겨짐.
 */
export function holdKeyOf(receipt: AiReceiptClean, mailTime: string | null, n: number): string {
  const base = dedupBase(receipt);
  if (receipt.receiptNo) return base;
  return receipt.mailDate && mailTime ? `${base}@${receipt.mailDate} ${mailTime}` : `${base}@#${n}`;
}

/** 이미 남겨 둔 줄(열쇠만) — [넣기]가 끝난 것(영수증이 생긴 것)은 저장된 줄이 대신하므로 부르는 쪽이 빼고 넘김 */
export type AiHeldKey = { id: string; holdKey: string };

/** 번호 없는 줄 하나의 자리 */
export type AiPlace =
  /** 이미 저장된 줄(id)과 같은 메일(결제일이 하루 달리 적힌 사본) — 아무것도 안 함 */
  | { kind: 'saved_copy'; id: string }
  /** 전에 남겨 뒀거나 버린 줄이 또 옴 — 아무것도 안 함 */
  | { kind: 'held' }
  /**
   * n = 중복 열쇠의 #n. twin = 같은 날 같은 금액이 이미 있는데 따로 낸 돈으로 봄(확인 필요) ·
   * hold = time_differs 저장된 줄과 받은 시각이 다름 · twin_unclear 사본인지 따로 낸 돈인지 모름
   */
  | { kind: 'row'; n: number; twin: boolean; hold: 'time_differs' | 'twin_unclear' | null };

type Saved = { e: AiExistingRow; base: string; amount: string; n: number; minute: number | null; page: boolean; used: boolean };
type Held = { base: string; amount: string; minute: number | null; used: boolean };

function savedOf(e: AiExistingRow): Saved | null {
  const m = /^(n:.*)#(\d+)$/.exec(e.dedupKey);
  if (!m) return null;
  return { e, base: m[1], amount: amountOfBase(m[1]), n: Number(m[2]), minute: minuteOf(e.mailDate, e.mailTime), page: chatgptProduct(e.product) !== '', used: false };
}
/** `n:서비스|결제일|통화|합계` 에서 결제일을 뺀 것(서비스 자리엔 '|' 가 못 들어감) */
function amountOfBase(base: string): string {
  const p = base.split('|');
  return [p[0], '', p[2], p[3]].join('|');
}
function heldOf(h: AiHeldKey): Held | null {
  // 끝의 ~2 = 한 번에 같은 열쇠가 둘(autoPolicy 가 붙임)
  const m = /^(n:.*)@(?:(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})|#\d+)(?:~\d+)?$/.exec(h.holdKey);
  return m ? { base: m[1], amount: amountOfBase(m[1]), minute: minuteOf(m[2], m[3]), used: false } : null;
}

/** 두 줄이 따로 낸 돈인지 — 같은 메일함에 다른 시각으로 있거나, 메일함이 달라도 한 시간 넘게 차이 */
function apart(a: readonly Seen[], b: readonly Seen[]): boolean {
  let closest = Infinity;
  for (const x of a) {
    for (const y of b) {
      if (x.minute === null || y.minute === null) return false;
      if (x.box && x.box === y.box && x.minute !== y.minute) return true;
      closest = Math.min(closest, Math.abs(x.minute - y.minute));
    }
  }
  return closest > AI_AUTO_APART_MIN;
}

/**
 * 번호 없는 줄마다 자리 정하기. existing = lookupExisting(times) 로 읽은 줄(같은 줄이 겹쳐도 됨), held = 남겨 둠 열쇠.
 * 짝짓는 차례: 받은 시각이 5분 안(날짜가 하루 달라도) → 시각을 모르는 저장 줄 → 시각을 모르는 이번 줄은 남은 아무 줄.
 * ChatGPT 결제 화면 줄과 메일 줄은 서로 짝짓지 않음(같은 날 같은 금액이어도 다른 상품).
 */
export function placeRows(kept: readonly AiKeptRow[], existing: readonly AiExistingRow[], held: readonly AiHeldKey[]): Map<number, AiPlace> {
  const out = new Map<number, AiPlace>();
  const saved = [...new Map(existing.map((e) => [e.id, e])).values()].map(savedOf).filter((s): s is Saved => s !== null);
  const holds = held.map(heldOf).filter((h): h is Held => h !== null);
  const groups = new Map<string, AiKeptRow[]>();
  for (const r of kept) {
    if (!r.receipt || r.receipt.receiptNo) continue;
    const base = dedupBase(r.receipt);
    groups.set(base, [...(groups.get(base) ?? []), r]);
  }
  const first = (r: AiKeptRow) => r.seen.reduce<number | null>((m, s) => (s.minute === null ? m : m === null ? s.minute : Math.min(m, s.minute)), null);
  const gapTo = (r: AiKeptRow, minute: number | null) => (minute === null ? Infinity : Math.min(...r.seen.map((s) => (s.minute === null ? Infinity : Math.abs(s.minute - minute)))));
  const isPage = (r: AiKeptRow) => r.box === AI_BOX_CHATGPT;

  // 시각이 맞는 짝은 모든 무리에서 먼저(가까운 것부터) — 날짜가 하루 달리 적힌 사본이 다른 무리의 짝을 빼앗지 않게
  const rows = [...groups.values()].flat();
  const pair = new Map<number, Saved>();
  const near = rows
    .flatMap((r) => saved.filter((s) => s.page === isPage(r) && s.amount === amountKey(r.receipt!)).map((s) => ({ r, s, gap: gapTo(r, s.minute), same: s.base === dedupBase(r.receipt!) })))
    .filter((x) => x.gap <= AI_AUTO_COPY_MIN)
    .sort((a, b) => Number(b.same) - Number(a.same) || a.gap - b.gap || a.r.index - b.r.index);
  for (const x of near) {
    if (x.s.used || pair.has(x.r.index)) continue;
    x.s.used = true;
    pair.set(x.r.index, x.s);
  }

  for (const [base, list] of groups) {
    const mine = [...list].sort((a, b) => (first(a) ?? Infinity) - (first(b) ?? Infinity) || a.index - b.index);
    const here = saved.filter((s) => s.base === base);
    for (const r of [...mine.filter((x) => first(x) !== null), ...mine.filter((x) => first(x) === null)]) {
      if (pair.has(r.index)) continue;
      const s = here.find((x) => !x.used && x.page === isPage(r) && (first(r) === null || x.minute === null));
      if (!s) continue;
      s.used = true;
      pair.set(r.index, s);
    }
    /** 이미 자리 잡은 줄들 — 새 줄이 이것들과 따로 낸 돈인지 봄 */
    const settled: AiKeptRow[] = [];
    const fresh: AiKeptRow[] = [];
    for (const r of mine) {
      const s = pair.get(r.index);
      if (s) {
        out.set(r.index, s.base === base ? { kind: 'row', n: s.n, twin: false, hold: null } : { kind: 'saved_copy', id: s.e.id });
        settled.push(r);
        continue;
      }
      const key = amountKey(r.receipt!);
      const h =
        holds.filter((x) => !x.used && x.amount === key && gapTo(r, x.minute) <= AI_AUTO_COPY_MIN).sort((a, b) => gapTo(r, a.minute) - gapTo(r, b.minute))[0] ??
        holds.find((x) => !x.used && x.base === base && (first(r) === null || x.minute === null));
      if (h) {
        h.used = true;
        out.set(r.index, { kind: 'held' });
        settled.push(r);
      } else fresh.push(r);
    }
    const taken = new Set(here.map((s) => s.n));
    for (const r of fresh) {
      let n = 1;
      while (taken.has(n)) n++;
      taken.add(n);
      const left = here.filter((s) => !s.used);
      const nearHold = holds.some((h) => h.base === base && gapTo(r, h.minute) <= AI_AUTO_APART_MIN);
      let hold: 'time_differs' | 'twin_unclear' | null = null;
      if (left.some((s) => s.page === isPage(r))) hold = 'time_differs';
      else if (nearHold || here.some((s) => s.page !== isPage(r)) || settled.some((s) => isPage(s) !== isPage(r) || !apart(s.seen, r.seen))) hold = 'twin_unclear';
      out.set(r.index, { kind: 'row', n, twin: settled.length > 0 || here.length > 0 || holds.some((h) => h.base === base), hold });
      settled.push(r);
    }
  }
  return out;
}
