/**
 * AI 구독 결제 — 이번 달·다음 달 비용 예상. 순수(시계 없음 — 오늘은 인자, server-only 금지): **화면과 서버가 같은 함수**를 써야 숫자가 같음.
 * 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §5-1. 금액은 전부 이 코드가 계산 — AI 는 설명만(outlookText.ts).
 *
 * 이번 달 예상 = 이미 낸 돈 + 아직 안 온 정해진 돈(구독·인프라) + 남은 날의 쓴 만큼 내는 돈(API·충전)
 * 범위 = 지난 달들을 같은 날짜로 되돌려 같은 식으로 계산했을 때 빗나간 비율(90% 자리). 이미 낸 돈보다 낮게는 안 내려감.
 * 다음 달 범위는 nextRangeOf — 위아래 같은 폭으로 벌리면 아래가 0원까지 내려가 쓸모가 없었음(2026-12-16 실제 자료: 맞은 비율은 같고 폭만 줄어듦).
 * 원화 = 낸 것은 money.wonOf, **앞날은 가장 최근 환율을 직접 씀**(wonOf 는 마지막 환율에서 열흘이 지난 날짜엔 null 이라 월말 결제가 조용히 빠짐).
 *
 * 상수를 바꾸면 forecastBacktest.ts("지난 달로 맞춰 보기")로 다시 잴 것.
 */
import { addDaysYmd, addMonthsYmd } from '@/lib/contracts/renewal';
import { addMonthKey, collectStatus, monthEnd, serviceKeyOf } from './aggregate';
import { wonOf } from './money';
import type { AiBatchRow, AiFx, AiKind } from './types';
import type {
  AiDirection,
  AiExpectedPayment,
  AiExpectedStatus,
  AiForecast,
  AiForecastInput,
  AiForecastReason,
  AiForecastRow,
  AiReasonCause,
  AiSignal,
  AiSignalCount,
} from './outlookTypes';
import { AI_SIGNAL_TEXT } from './outlookTypes';
import { AI_KINDS, effectiveKind, vendorName } from './vendors';

// ───────── 상수(§5-1) ─────────

/** 지난달 결제와 이번 달 결제를 같은 것으로 보는 차이 — 날짜 6일·금액 1.67배 안 */
const PAIR_DAYS = 6;
const PAIR_RATIO = 1.67;
/** 금액이 더 크게 바뀌었어도(좌석을 두 배로 등) 날짜가 이만큼 가까우면 같은 결제로 봄 — 안 그러면 새 금액과 옛 금액이 둘 다 들어감 */
const PAIR_DAYS_ANY = 3;
/** 예정일 + 5일까지 '올 예정', + 15일까지 '안 왔어요'(지지난달에도 있던 것만), 그 뒤 뺌 */
const GRACE_DAYS = 5;
const DROP_DAYS = 15;
/** 남은 날의 충전을 어림할 때 보는 지난 달 수 */
const REST_MONTHS = 3;
/** 이번 달 속도의 몫 = 날짜 ÷ (날짜 + 15), 최대 60% */
const PACE_DAYS = 15;
const PACE_MAX = 0.6;
/** 범위 — 되돌려 볼 지난 달 수 · 자리(90%) · 3달 미만이면 ±25% */
const REPLAY_MONTHS = 9;
const RANGE_AT = 0.9;
const REPLAY_MIN = 3;
const FEW_SPAN = 0.25;
/** 다음 달 범위 — 위·아래로 빗나간 정도를 따로(양 끝 10%씩 뗌), 아무리 잘 맞았어도 ±15% 는 둠 */
const NEXT_AT = 0.1;
const NEXT_SPAN_MIN = 0.15;
/** 메일이 안 오는 ChatGPT 구독료를 계속 넣어 두는 달 수 */
const NO_MAIL_MONTHS = 3;
/** 늘어남/줄어듦 — 둘 다 넘을 때만 */
export const DIRECTION_PCT = 0.05;
export const DIRECTION_WON = 30_000;
const REASONS_MAX = 3;
const REASON_MIN_WON = 1_000;
/** 알림 메일은 최근 이만큼만 봄 */
const SIGNAL_DAYS = 14;

// ───────── 작은 것들 ─────────

export function median(nums: readonly number[]): number {
  if (nums.length === 0) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
const sum = (nums: readonly number[]) => nums.reduce((a, b) => a + b, 0);
const dayOf = (ymd: string) => Number(ymd.slice(8, 10));
const daysIn = (month: string) => dayOf(monthEnd(month));
const ymdOf = (month: string, day: number) => `${month}-${String(day).padStart(2, '0')}`;
const apart = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

/** 견주기 — 5%와 3만 원을 둘 다 넘을 때만 늘어남/줄어듦 */
export function directionOf(now: number, prev: number): AiDirection {
  const d = now - prev;
  if (Math.abs(d) <= DIRECTION_WON || Math.abs(d) <= prev * DIRECTION_PCT) return 'same';
  return d > 0 ? 'up' : 'down';
}

/** 화면 이름 — `OpenAI (ChatGPT) API`. 모르는 서비스는 적힌 글자(AI 에는 safeLabel 을 보냄) */
export function serviceLabel(vendorKey: string, vendorText: string, kind: AiKind): string {
  return `${vendorName(vendorKey, vendorText)} ${AI_KINDS[kind].short}`;
}

/**
 * 어디까지 모은 자료인가 — 메일함들 중 가장 늦은 날(하나도 안 모았으면 null). 화면·서버 둘 다 이 함수로.
 * 가장 이른 날이 아니라 늦은 날을 쓰는 까닭: 그 뒤에 들어온 결제가 있으면 "낸 돈"과 "남은 날의 돈"에 두 번 들어감.
 */
export function dataThroughOf(batches: readonly AiBatchRow[], today: string): string | null {
  return collectStatus(batches, today).map((s) => s.collectedTo).filter((d): d is string => d !== null).sort().at(-1) ?? null;
}

/** 알림 메일 — 최근 14일, 같은 서비스·종류끼리 셈. 매일 며칠씩 겹쳐 읽으므로 같은 날 것은 한 번만 */
export function countSignals(signals: readonly AiSignal[], today: string): AiSignalCount[] {
  const from = addDaysYmd(today, -SIGNAL_DAYS);
  const days = new Map<string, Set<string>>();
  for (const s of signals) {
    if (!Object.hasOwn(AI_SIGNAL_TEXT, s.type) || s.date < from || s.date > today) continue;
    const k = `${s.vendorKey}|${s.type}`;
    days.set(k, (days.get(k) ?? new Set()).add(s.date));
  }
  return [...days]
    .map(([k, set]): AiSignalCount => {
      const [vendorKey, type] = k.split('|') as [string, AiSignalCount['type']];
      return { vendorKey, name: vendorName(vendorKey), type, count: set.size, lastOn: [...set].sort().at(-1)! };
    })
    .sort((a, b) => b.count - a.count || (a.lastOn < b.lastOn ? 1 : -1));
}

// ───────── 자료 정리(한 번) ─────────

/** 1년짜리라고 적힌 상품 */
const YEARLY_RE = /\bannual(?:ly)?\b|\byearly\b|\b1\s*year\b|연간|년간|1\s*년|연\s*구독/i;

type Pay = {
  row: AiForecastRow;
  key: string;
  kind: AiKind;
  month: string;
  day: number;
  on: string;
  /** null = 원화를 모름(합계에 안 넣음) */
  won: number | null;
  /** 정해진 돈(구독·인프라) — 아니면 쓴 만큼 내는 돈(API·충전) */
  fixed: boolean;
  /** 영수증 메일이 안 오는 것 — ChatGPT 구독료를 결제 화면에서 옮긴 줄(메일함 칸이 비어 있음) */
  noMail: boolean;
  yearlyText: boolean;
};

export type ForecastBook = {
  fx: AiFx;
  byMonth: Map<string, Pay[]>;
  byKey: Map<string, Pay[]>;
  /** 첫 결제가 있는 달(없으면 null) */
  first: string | null;
  /** 환율 날짜(오래된 것부터) */
  fxDays: string[];
  /** 되돌려 계산한 것 기억(`2026-11|10`) — 같은 달·날짜를 여러 번 되돌리므로 */
  memo: Map<string, Core>;
};

export function openBook(rows: readonly AiForecastRow[], fx: AiFx): ForecastBook {
  const book: ForecastBook = { fx, byMonth: new Map(), byKey: new Map(), first: null, fxDays: Object.keys(fx.days).sort(), memo: new Map() };
  const list = rows
    .filter((r) => r.state !== 'void')
    .map((row): Pay => {
      const kind = effectiveKind(row);
      const fixed = kind === 'sub' || kind === 'infra';
      return {
        row, kind, fixed,
        key: serviceKeyOf(row),
        month: row.paidOn.slice(0, 7),
        day: dayOf(row.paidOn),
        on: row.paidOn,
        won: wonOf(row, fx).won,
        noMail: fixed && row.vendorKey === 'openai' && row.mailbox === '',
        yearlyText: YEARLY_RE.test(row.product),
      };
    })
    .sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0));
  const put = (m: Map<string, Pay[]>, k: string, p: Pay) => {
    const g = m.get(k);
    if (g) g.push(p);
    else m.set(k, [p]);
  };
  for (const p of list) {
    put(book.byMonth, p.month, p);
    put(book.byKey, p.key, p);
  }
  book.first = list[0]?.month ?? null;
  return book;
}

/** 그 달 실제(원화를 아는 것만) */
export function actualOf(book: ForecastBook, month: string): number {
  return sum((book.byMonth.get(month) ?? []).map((p) => p.won ?? 0));
}

// ───────── 앞날 환율 ─────────

/** 앞날 결제에 쓸 환율 — 사람이 정한 그 달 환율 → 그때까지의 가장 최근 날짜 환율 → 기본 환율 → 가장 최근에 정한 달 환율 */
function aheadRate(book: ForecastBook, month: string, until: string): number | null {
  const { fx, fxDays } = book;
  if (fx.months[month]) return fx.months[month];
  for (let i = fxDays.length - 1; i >= 0; i--) if (fxDays[i] <= until) return fx.days[fxDays[i]];
  if (fx.base) return fx.base;
  const last = Object.keys(fx.months).filter((m) => m <= month).sort().at(-1);
  return last ? fx.months[last] : null;
}
function aheadWon(p: Pay, rate: number | null): number | null {
  if (p.row.currency === 'USD' && rate) return Math.round(p.row.total * rate);
  // 원화는 그대로, 그 밖의 돈은 카드 실제 원화가 있을 때만(없으면 null)
  return p.won;
}

// ───────── 정해진 결제 — 이번 달에 올 것 ─────────

/** 금액이 몇 배 다른지(통화가 같으면 원래 돈으로, 다르면 원화로). 견줄 수 없으면 무한대 */
function timesApart(a: Pay, b: Pay): number {
  const [x, y] = a.row.currency === b.row.currency ? [a.row.total, b.row.total] : [a.won, b.won];
  return x && y && x > 0 && y > 0 ? Math.max(x, y) / Math.min(x, y) : Infinity;
}
/** a 다음 달 결제가 b 인가 */
const follows = (a: Pay, b: Pay) => a.key === b.key && apart(addMonthsYmd(a.on, 1), b.on) <= PAIR_DAYS && timesApart(a, b) <= PAIR_RATIO;

/**
 * 1년에 한 번 내는 결제인가 — 상품에 적혀 있거나, 1년 전후에 짝이 있으면서 **앞뒤 한 달쯤엔 비슷한 결제가 없을 때**
 * (앞뒤를 안 보면 1년 넘게 다달이 낸 구독이 전부 1년짜리로 보임).
 */
function isYearly(book: ForecastBook, p: Pay, cutoff: string): boolean {
  if (p.yearlyText) return true;
  const same = (book.byKey.get(p.key) ?? []).filter((q) => q !== p && q.on <= cutoff && timesApart(p, q) <= PAIR_RATIO);
  if (same.some((q) => apart(p.on, q.on) >= 20 && apart(p.on, q.on) <= 45)) return false;
  return same.some((q) => Math.abs(apart(p.on, q.on) - 365) <= 20);
}

type Slot = { pay: Pay; on: string; status: AiExpectedStatus; lateDays: number; yearly: boolean; won: number | null };

/**
 * month 에 아직 안 온 정해진 결제. day = 자료를 모은 날(그 달 며칠, 0 = 아직 하루도 안 봄).
 * base = 앞달의 정해진 결제(1년짜리 뺌), before = 앞앞달, arrived = 이 달에 이미 온 정해진 결제.
 */
function slotsOf(book: ForecastBook, q: { month: string; day: number; cutoff: string; base: Pay[]; before: Pay[]; arrived: Pay[]; rate: number | null }): Slot[] {
  const dim = daysIn(q.month);
  const cands = q.base.map((pay) => {
    // 31일 결제가 2월에 28일로 당겨진 뒤에도 3월은 31일로
    const mates = q.before.filter((x) => follows(x, pay));
    const anchor = pay.on === monthEnd(pay.month) ? Math.max(pay.day, ...mates.map((x) => x.day)) : pay.day;
    return { pay, on: ymdOf(q.month, Math.min(anchor, dim)), known: mates.length > 0, hit: false };
  });

  // 앞달 말에 이미 온 것(30일마다 내는 결제가 1일 → 31일로 당겨짐)도 짝으로 봄 — 제 짝이 앞앞달에 있는 것은 다른 구독이라 뺌
  const early = q.base.filter((x) => apart(x.on, `${q.month}-01`) <= PAIR_DAYS && !q.before.some((y) => follows(y, x)));
  const pairs = cands.flatMap((c) =>
    [...q.arrived, ...early.filter((x) => x !== c.pay && x.on > c.pay.on)]
      .filter((x) => x.key === c.pay.key)
      .map((x) => ({ c, x, days: apart(c.on, x.on), times: timesApart(c.pay, x) })),
  );
  const used = new Set<Pay>();
  const take = (list: typeof pairs) => {
    for (const p of list.sort((a, b) => a.days - b.days || a.times - b.times)) {
      if (p.c.hit || used.has(p.x)) continue;
      p.c.hit = true;
      used.add(p.x);
    }
  };
  take(pairs.filter((p) => p.days <= PAIR_DAYS && p.times <= PAIR_RATIO));
  take(pairs.filter((p) => p.days <= PAIR_DAYS_ANY && q.arrived.includes(p.x)));

  // 메일이 안 오는 구독료는 날짜가 지나도 계속 넣어 둠. 단 가장 큰 것(본 요금)이 이미 왔으면 나머지(중간에 더한 좌석 값 등)는 보통 규칙으로
  const mainOf = new Map<string, (typeof cands)[number]>();
  for (const c of cands) {
    const m = mainOf.get(c.pay.key);
    if (c.pay.noMail && (!m || c.pay.row.total > m.pay.row.total)) mainOf.set(c.pay.key, c);
  }

  const out: Slot[] = [];
  const add = (pay: Pay, on: string, yearly: boolean, known: boolean, keep: boolean) => {
    const late = q.day - dayOf(on);
    const status: AiExpectedStatus | null =
      keep && late > 0 ? 'unconfirmed' : late <= GRACE_DAYS ? 'due' : known && late <= DROP_DAYS ? 'missing' : null;
    if (status) out.push({ pay, on, status, lateDays: Math.max(0, late), yearly, won: aheadWon(pay, q.rate) });
  };
  for (const c of cands) if (!c.hit) add(c.pay, c.on, false, c.known, c.pay.noMail && mainOf.get(c.pay.key)?.hit === false);

  // 1년짜리 — 작년 같은 달에 있던 것만
  for (const p of book.byMonth.get(addMonthKey(q.month, -12)) ?? []) {
    if (!p.fixed || !isYearly(book, p, q.cutoff)) continue;
    const on = addMonthsYmd(p.on, 12);
    const came = (book.byKey.get(p.key) ?? []).some((x) => x.on <= q.cutoff && apart(x.on, on) <= 20 && timesApart(p, x) <= 3);
    if (!came) add(p, on, true, true, false);
  }
  return out.sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0));
}

// ───────── 한 달 계산 ─────────

type Service = { pay: Pay; paid: number; expected: number; rest: number; prev: number; yearly: boolean };
type Core = {
  paid: number;
  mid: number;
  expectedWon: number;
  restWon: number;
  nextMid: number;
  slots: Slot[];
  services: Map<string, Service>;
  noWon: number;
};

/**
 * 그 달 day 일까지의 자료로 본 예상. live = 지금(그 달에 있는 결제를 전부 낸 돈으로), 아니면 지난 달을 되돌린 것(그 날 뒤 결제는 안 봄).
 * rateUntil = 앞날 환율을 고를 때 볼 마지막 날(되돌릴 때 그 뒤 환율을 미리 보지 않게).
 */
function coreOf(book: ForecastBook, month: string, day: number, live: boolean, rateUntil: string): Core {
  const cutoff = live ? monthEnd(month) : ymdOf(month, day);
  const of = (m: string) => book.byMonth.get(m) ?? [];
  const nowAll = of(month).filter((p) => p.on <= cutoff);
  const lastMonth = addMonthKey(month, -1);
  const last = of(lastMonth);
  const fixedOf = (list: readonly Pay[]) => list.filter((p) => p.fixed);

  // 정해진 돈
  const monthly = (list: readonly Pay[]) => fixedOf(list).filter((p) => !isYearly(book, p, cutoff));
  const base = monthly(last);
  for (let n = 2; n <= NO_MAIL_MONTHS; n++) {
    // 메일이 안 오는 구독료는 지난달에 못 봤어도(결제 화면을 안 읽음) 석 달 안 가장 최근 것을 씀
    const have = new Set(base.filter((p) => p.noMail).map((p) => p.key));
    base.push(...monthly(of(addMonthKey(month, -n))).filter((p) => p.noMail && !have.has(p.key)));
  }
  const arrived = fixedOf(nowAll);
  const slots = slotsOf(book, { month, day, cutoff, base, before: monthly(of(addMonthKey(month, -2))), arrived, rate: aheadRate(book, month, rateUntil) });

  // 쓴 만큼 내는 돈 — 이번 달 속도와 지난 석 달의 "그 날짜 뒤에 쓴 돈"을 섞음
  const varOf = (m: string) => of(m).filter((p) => !p.fixed && p.won !== null);
  const pastMonths = Array.from({ length: REST_MONTHS }, (_, i) => addMonthKey(month, -1 - i)).filter((m) => book.first !== null && m >= book.first);
  const left = daysIn(month) - day;
  const nowVar = nowAll.filter((p) => !p.fixed && p.won !== null);
  const restLists = pastMonths.map((m) => varOf(m).filter((p) => p.day > day));
  const w = pastMonths.length ? Math.min(PACE_MAX, day / (day + PACE_DAYS)) : 1;
  const blend = (has: (p: Pay) => boolean): number => {
    const won = (list: readonly Pay[]) => sum(list.filter(has).map((p) => p.won!));
    const pace = day > 0 ? (won(nowVar) / day) * left : 0;
    return w * pace + (1 - w) * median(restLists.map(won));
  };
  const restWon = left > 0 ? Math.round(blend(() => true)) : 0;

  // 서비스별 몫
  const services = new Map<string, Service>();
  const svc = (p: Pay): Service => {
    const s = services.get(p.key) ?? { pay: p, paid: 0, expected: 0, rest: 0, prev: 0, yearly: false };
    services.set(p.key, s);
    return s;
  };
  for (const p of nowAll) svc(p).paid += p.won ?? 0;
  for (const s of slots) svc(s.pay).expected += s.won ?? 0;
  for (const p of last) svc(p).prev += p.won ?? 0;
  for (const p of [...arrived, ...fixedOf(last)]) if (isYearly(book, p, cutoff)) svc(p).yearly = true;
  for (const s of slots) if (s.yearly) svc(s.pay).yearly = true;
  if (restWon > 0) {
    // 서비스마다 같은 식으로 어림한 뒤, 합이 전체 어림과 같게 맞춤(가운데 값의 합 ≠ 합의 가운데 값)
    const keys = [...new Map([...nowVar, ...restLists.flat()].map((p) => [p.key, p])).values()];
    let parts = keys.map((p) => ({ p, v: blend((x) => x.key === p.key) }));
    if (sum(parts.map((x) => x.v)) <= 0) parts = keys.map((p) => ({ p, v: sum(restLists.flat().filter((x) => x.key === p.key).map((x) => x.won!)) }));
    const total = sum(parts.map((x) => x.v));
    if (total > 0) for (const { p, v } of parts) svc(p).rest += (v / total) * restWon;
  }

  const paid = sum(nowAll.map((p) => p.won ?? 0));
  const expectedWon = sum(slots.map((s) => s.won ?? 0));

  // 다음 달 — 정해진 돈 전부(온 것 + 올 것) + 다음 달에 오는 1년짜리 + 충전(이번 달 예상·지난 두 달의 가운데 값)
  const nextMonth = addMonthKey(month, 1);
  const carried = slots.filter((s) => !s.yearly).map((s): Pay => ({ ...s.pay, on: s.on, month, day: dayOf(s.on), won: s.won }));
  const nextSlots = slotsOf(book, {
    month: nextMonth,
    day: 0,
    cutoff,
    base: [...monthly(nowAll), ...carried],
    before: base,
    arrived: [],
    rate: aheadRate(book, nextMonth, rateUntil),
  });
  const varMonths = [sum(nowVar.map((p) => p.won!)) + restWon, ...pastMonths.slice(0, 2).map((m) => sum(varOf(m).map((p) => p.won!)))];
  const nextMid = Math.round(sum(nextSlots.map((s) => s.won ?? 0)) + median(varMonths));

  const noWon = [...nowAll, ...last].filter((p) => p.won === null).length + slots.filter((s) => s.won === null).length;
  return { paid, mid: paid + expectedWon + restWon, expectedWon, restWon, nextMid, slots, services, noWon };
}

/** 지난 달을 그 날짜로 되돌려 본 것(기억해 둠) */
export function replayOf(book: ForecastBook, month: string, day: number): { paid: number; mid: number; nextMid: number } {
  const d = Math.min(day, daysIn(month));
  const k = `${month}|${d}`;
  const hit = book.memo.get(k);
  if (hit) return hit;
  const c = coreOf(book, month, d, false, ymdOf(month, d));
  book.memo.set(k, c);
  return c;
}

/** month 앞의 지난 달들을 같은 날짜로 되돌렸을 때 실제 ÷ 예상(작은 것부터). ahead = 1 이면 다음 달 예상 */
function hitsOf(book: ForecastBook, month: string, day: number, ahead: 0 | 1): number[] {
  const hits: number[] = [];
  for (let i = 1 + ahead; i <= REPLAY_MONTHS + ahead; i++) {
    const h = addMonthKey(month, -i);
    // 앞의 두 달은 견줄 지난달이 없어 되돌려 볼 수 없음
    if (book.first === null || h < addMonthKey(book.first, 2)) break;
    const c = replayOf(book, h, day);
    const guess = ahead ? c.nextMid : c.mid;
    if (guess > 0) hits.push(actualOf(book, addMonthKey(h, ahead)) / guess);
  }
  return hits.sort((a, b) => a - b);
}

/** 이번 달 범위 폭(비율) — 빗나간 비율의 90% 자리 */
export function spanOf(book: ForecastBook, month: string, day: number): { span: number; few: boolean } {
  const misses = hitsOf(book, month, day, 0).map((x) => Math.abs(x - 1)).sort((a, b) => a - b);
  if (misses.length < REPLAY_MIN) return { span: FEW_SPAN, few: true };
  return { span: misses[Math.ceil(misses.length * RANGE_AT) - 1], few: false };
}

/** 다음 달 범위 — 늘 0 ≤ low ≤ mid ≤ high */
export function nextRangeOf(book: ForecastBook, month: string, day: number, mid: number): { low: number; high: number; few: boolean } {
  const hits = hitsOf(book, month, day, 1);
  const few = hits.length < REPLAY_MIN;
  const at = (q: number) => {
    const k = (hits.length - 1) * q;
    const i = Math.floor(k);
    return hits[i] + (hits[Math.min(i + 1, hits.length - 1)] - hits[i]) * (k - i);
  };
  const down = few ? 1 - FEW_SPAN : Math.min(1 - NEXT_SPAN_MIN, at(NEXT_AT));
  const up = few ? 1 + FEW_SPAN : Math.max(1 + NEXT_SPAN_MIN, at(1 - NEXT_AT));
  return { low: Math.round(Math.max(0, mid * down)), high: Math.round(mid * up), few };
}

/** 이번 달 범위 — 늘 paid ≤ low ≤ mid ≤ high, 마지막 날은 남은 날이 없으므로 낸 돈 ~ 예상 */
export function rangeOf(c: { paid: number; mid: number }, span: number, daysLeft: number): { low: number; high: number } {
  if (daysLeft <= 0) return { low: c.paid, high: c.mid };
  return { low: Math.round(Math.max(c.paid, c.mid * (1 - span))), high: Math.round(c.mid * (1 + span)) };
}

// ───────── 이유 ─────────

function reasonsOf(book: ForecastBook, month: string, services: Map<string, Service>): AiForecastReason[] {
  const list = [...services].map(([key, s]): AiForecastReason => {
    const forecast = Math.round(s.paid + s.expected + s.rest);
    const first = book.byKey.get(key)?.[0]?.month ?? month;
    const cause: AiReasonCause = s.yearly
      ? 'yearly'
      : forecast === 0
        ? 'gone'
        : s.prev === 0 && first === month && book.first !== month
          ? 'new'
          : s.pay.fixed
            ? 'plan'
            : 'usage';
    const { vendorKey, vendorText } = s.pay.row;
    return { key, vendorKey, kind: s.pay.kind, label: serviceLabel(vendorKey, vendorText, s.pay.kind), forecast, prev: s.prev, diff: forecast - s.prev, cause };
  });
  return list
    .filter((r) => Math.abs(r.diff) >= REASON_MIN_WON)
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || (a.key < b.key ? -1 : 1))
    .slice(0, REASONS_MAX);
}

// ───────── 전부 ─────────

/** 이번 달·다음 달 예상. 화면은 useAiSubscription 의 rows·fx·today 와 dataThroughOf(batches, today) 를 그대로 넘기면 서버와 같은 숫자가 나옴 */
export function buildForecast(input: AiForecastInput): AiForecast {
  const { today, fx } = input;
  const book = openBook(input.rows, fx);
  const month = today.slice(0, 7);
  const lastMonth = addMonthKey(month, -1);
  const mine = book.byMonth.get(month) ?? [];

  // 모은 날 — 그 뒤에 들어온 결제가 있으면 그 날까지는 본 것으로, 오늘을 넘지 않게
  const seenTo = [input.dataThrough ?? today, ...mine.map((p) => p.on)].sort().at(-1)!;
  const dataThrough = seenTo < today ? seenTo : today;
  const day = dataThrough.startsWith(month) ? dayOf(dataThrough) : 0;
  const daysLeft = daysIn(month) - day;

  const c = coreOf(book, month, day, true, today);
  const now = spanOf(book, month, day);
  const next = nextRangeOf(book, month, day, c.nextMid);
  const range = rangeOf(c, now.span, daysLeft);
  const prevRows = book.byMonth.get(lastMonth) ?? [];
  const prevActual = actualOf(book, lastMonth);
  const hasPrev = prevRows.length > 0;

  const recent = Array.from({ length: NO_MAIL_MONTHS + 1 }, (_, i) => book.byMonth.get(addMonthKey(month, -i)) ?? []).flat();
  const blocked = recent.length === 0 ? 'no_rows' : [...mine, ...prevRows].some((p) => p.won === null && p.row.currency === 'USD') ? 'no_fx' : null;

  return {
    today,
    month,
    dataThrough,
    blocked,
    paid: c.paid,
    ...range,
    mid: c.mid,
    expectedWon: c.expectedWon,
    restWon: c.restWon,
    lastMonth,
    prevActual,
    hasPrev,
    diff: c.mid - prevActual,
    direction: hasPrev ? directionOf(c.mid, prevActual) : 'same',
    reasons: hasPrev ? reasonsOf(book, month, c.services) : [],
    expected: c.slots.map((s, i): AiExpectedPayment => {
      const { vendorKey, vendorText, currency, total } = s.pay.row;
      return {
        id: `${s.pay.key}|${s.on}|${i}`, key: s.pay.key, vendorKey, kind: s.pay.kind, label: serviceLabel(vendorKey, vendorText, s.pay.kind),
        on: s.on, status: s.status, lateDays: s.lateDays, yearly: s.yearly, won: s.won, currency, total,
      };
    }),
    nextMonth: addMonthKey(month, 1),
    nextLow: next.low,
    nextMid: c.nextMid,
    nextHigh: next.high,
    few: now.few,
    nextFew: next.few,
    noWonCount: c.noWon,
    signals: countSignals(input.signals ?? [], today),
  };
}
