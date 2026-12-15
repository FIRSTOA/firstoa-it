/**
 * AI 구독 결제 — 대시보드 집계(월별·서비스별·지난달 대비·다음 결제 예상)와 메일함마다 모은 상태. 순수(시계 없음 — 오늘은 인자).
 * 설계 docs/tasks/2026-12-15-ai-subscription-mail.md §6 · §7-1. 다음 결제 예상은 firstoa-system aggregate.ts computeNextPayment 를 옮긴 것(차이는 그 함수 주석).
 *
 * 세는 규칙: 뺀 줄(void)은 어디에도 안 셈 · 확인 필요(check)는 세고 checkCount 로 알림 ·
 *   원화를 못 구한 줄(환율 없음·모르는 통화)은 won 에 안 넣고 **noWonCount 로 알림**(0원으로 섞지 않음).
 * 날짜는 결제일(paidOn) 글자의 앞 7자(월)로만 나눔 — Date 로 바꾸지 않아 시간대 영향 없음.
 */
import { addDaysYmd, addMonthsYmd, kstTodayYmd } from '@/lib/contracts/renewal';
import { wonOf } from './money';
import { AI_MAILBOXES } from './types';
import type {
  AiBatchRow,
  AiCollectStatus,
  AiDashboard,
  AiDelta,
  AiFx,
  AiMonthSummary,
  AiNextPayment,
  AiPeriodKey,
  AiServiceSummary,
  AiSum,
  AiSumRow,
} from './types';
import { effectiveKind, vendorName } from './vendors';

/** 이번 달 이 날이 지나도 지난달을 안 모았으면 알림(§6) */
export const COLLECT_DUE_DAY = 5;

// ───────── 달 계산 ─────────

/** 'YYYY-MM' 에 n 달 더하기 */
export function addMonthKey(month: string, n: number): string {
  return addMonthsYmd(`${month}-01`, n).slice(0, 7);
}
/** 그 달 말일 'YYYY-MM-DD' */
export function monthEnd(month: string): string {
  return addDaysYmd(`${addMonthKey(month, 1)}-01`, -1);
}
/** end 달까지 count 개월(오래된 달부터) */
export function monthsEndingAt(end: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addMonthKey(end, i - count + 1));
}

/** 기간 칩 → 시작·끝. '3' = 이번 달까지 석 달(달력 달 기준) */
export function periodOf(key: AiPeriodKey, today: string): { from: string; to: string } {
  const month = today.slice(0, 7);
  if (key === 'last') {
    const last = addMonthKey(month, -1);
    return { from: `${last}-01`, to: monthEnd(last) };
  }
  const n = key === 'this' ? 1 : Number(key);
  return { from: `${addMonthKey(month, 1 - n)}-01`, to: monthEnd(month) };
}

/**
 * 대시보드용으로 읽을 시작일 — 24개월 전 달 1일(12개월 막대 + 1년에 한 번 내는 서비스의 지난 결제 두 번).
 * listAiReceipts({ from: dashboardFrom(today), to: null })
 */
export function dashboardFrom(today: string): string {
  return `${addMonthKey(today.slice(0, 7), -24)}-01`;
}

// ───────── 합계 ─────────

/** 줄들의 합계(뺀 줄은 알아서 안 셈) */
export function sumRows(rows: readonly AiSumRow[], fx: AiFx): AiSum {
  const s: AiSum = { count: 0, won: 0, estimated: false, usd: 0, noWonCount: 0, checkCount: 0 };
  for (const r of rows) {
    if (r.state === 'void') continue;
    s.count++;
    if (r.state === 'check') s.checkCount++;
    if (r.currency === 'USD') s.usd += r.total;
    const w = wonOf(r, fx);
    if (w.won === null) s.noWonCount++;
    else {
      s.won += w.won;
      if (w.estimated) s.estimated = true;
    }
  }
  s.usd = Math.round(s.usd * 100) / 100;
  return s;
}

/** 지난달 대비(원화). 한쪽이라도 원화를 못 구한 줄이 있으면 견주지 않음(unknown) */
export function deltaOf(cur: AiSum, prev: AiSum): AiDelta {
  const wonDiff = cur.won - prev.won;
  if (cur.noWonCount > 0 || prev.noWonCount > 0) return { dir: 'unknown', wonDiff, pct: null };
  if (cur.count === 0 && prev.count === 0) return { dir: 'none', wonDiff: 0, pct: null };
  if (prev.won === 0) return { dir: 'new', wonDiff, pct: null };
  const pct = (wonDiff / prev.won) * 100;
  if (cur.count === 0) return { dir: 'gone', wonDiff, pct: -100 };
  return { dir: Math.abs(pct) < 0.5 ? 'flat' : pct > 0 ? 'up' : 'down', wonDiff, pct: Math.round(pct * 10) / 10 };
}

// ───────── 다음 결제 예상 ─────────

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

function median(nums: readonly number[]): number {
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * 결제한 날들 → 다음 결제 예상. firstoa-system computeNextPayment 와 같은 판단(서로 다른 날 2번 이상일 때만 · 간격의 가운데 값 ·
 * 25~40일 = 한 달, 330~400일 = 일 년). 그쪽과 다른 것: ① 영수증 결제일은 카드 명세서처럼 밀리지 않으므로 마지막 날 + 한 달/일 년(달력)으로 셈
 * ② 불규칙하면 날짜를 만들지 않음 ③ 예상일에서 한 주기가 더 지났으면 '멈춘 것 같음'으로 보고 날짜를 안 줌 ④ 오늘은 꼭 인자로(그쪽 기본값은 UTC 날짜).
 */
export function nextPaymentOf(paidOns: readonly string[], today: string): AiNextPayment {
  const dates = [...new Set(paidOns)].sort();
  if (dates.length < 2) return { cycle: 'unknown', nextOn: null, overdueDays: 0, stopped: false };
  const med = median(dates.slice(1).map((d, i) => daysBetween(dates[i], d)));
  const cycle = med >= 25 && med <= 40 ? 'monthly' : med >= 330 && med <= 400 ? 'yearly' : 'irregular';
  if (cycle === 'irregular') return { cycle, nextOn: null, overdueDays: 0, stopped: false };
  const step = cycle === 'monthly' ? 1 : 12;
  const last = dates[dates.length - 1];
  // 31일 결제가 2월에 28일로 당겨진 뒤에도 3월은 31일로(마지막 날이 말일이면 지난 결제들 중 가장 늦은 날짜를 씀)
  const day = last === monthEnd(last.slice(0, 7)) ? Math.max(...dates.map((d) => Number(d.slice(8)))) : Number(last.slice(8));
  const nextMonth = addMonthKey(last.slice(0, 7), step);
  const nextOn = `${nextMonth}-${String(Math.min(day, Number(monthEnd(nextMonth).slice(8)))).padStart(2, '0')}`;
  const overdueDays = Math.max(0, daysBetween(nextOn, today));
  const stopped = today > addMonthsYmd(nextOn, step);
  return { cycle, nextOn: stopped ? null : nextOn, overdueDays, stopped };
}

// ───────── 서비스별 ─────────

/** 서비스별 묶음 열쇠 — 서비스|종류(firstoa-system unitKey 와 같은 나눔). 모르는 서비스는 적힌 글자로 */
export function serviceKeyOf(r: AiSumRow): string {
  return `${r.vendorKey || `?${r.vendorText.trim().toLowerCase()}`}|${effectiveKind(r)}`;
}

function seatsOf(rows: readonly AiSumRow[]): number | null {
  const withSeats = rows.filter((r) => r.seats !== null);
  if (withSeats.length === 0) return null;
  const month = withSeats.map((r) => r.paidOn.slice(0, 7)).sort().at(-1)!;
  return Math.max(...withSeats.filter((r) => r.paidOn.startsWith(month)).map((r) => r.seats!));
}

/** 석 달 내리 있었는데 이번 달 아직 없음 / 지난달도 없음(§6) */
function missingOf(rows: readonly AiSumRow[], month: string): AiServiceSummary['missing'] {
  const has = new Set(rows.map((r) => r.paidOn.slice(0, 7)));
  const run = (end: string) => monthsEndingAt(end, 3).every((m) => has.has(m));
  if (has.has(month)) return null;
  const last = addMonthKey(month, -1);
  if (has.has(last)) return run(last) ? 'this_month' : null;
  return run(addMonthKey(month, -2)) ? 'last_month' : null;
}

// ───────── 대시보드 ─────────

/**
 * 대시보드 전부. rows = dashboardFrom(today) 부터 읽은 줄(뺀 줄이 섞여 있어도 됨), today = 서버가 준 한국 날짜.
 * 이번 달은 아직 안 끝난 달이라 "지난달 대비"가 달 초엔 줄어든 것처럼 보임 — 화면에서 "이번 달은 오늘까지"를 같이 적을 것.
 */
export function buildDashboard(input: { rows: readonly AiSumRow[]; fx: AiFx; today: string; period: AiPeriodKey }): AiDashboard {
  const { fx, today } = input;
  const rows = input.rows.filter((r) => r.state !== 'void');
  const month = today.slice(0, 7);
  const lastMonth = addMonthKey(month, -1);
  const inMonth = (list: readonly AiSumRow[], m: string) => list.filter((r) => r.paidOn.startsWith(m));
  const p = periodOf(input.period, today);
  const inPeriod = (list: readonly AiSumRow[]) => list.filter((r) => r.paidOn >= p.from && r.paidOn <= p.to);

  const groups = new Map<string, AiSumRow[]>();
  for (const r of rows) {
    const k = serviceKeyOf(r);
    const g = groups.get(k);
    if (g) g.push(r);
    else groups.set(k, [r]);
  }

  const services = [...groups].map(([key, list]): AiServiceSummary => {
    const sorted = [...list].sort((a, b) => (a.paidOn < b.paidOn ? 1 : a.paidOn > b.paidOn ? -1 : 0));
    const thisMonth = sumRows(inMonth(list, month), fx);
    const last = sumRows(inMonth(list, lastMonth), fx);
    return {
      key,
      vendorKey: sorted[0].vendorKey,
      name: vendorName(sorted[0].vendorKey, sorted[0].vendorText),
      kind: effectiveKind(sorted[0]),
      thisMonth,
      lastMonth: last,
      delta: deltaOf(thisMonth, last),
      period: sumRows(inPeriod(list), fx),
      seats: seatsOf(list),
      lastPaidOn: sorted[0].paidOn,
      next: nextPaymentOf(list.map((r) => r.paidOn), today),
      cards: [...new Set(sorted.map((r) => r.cardLast4).filter(Boolean))],
      missing: missingOf(list, month),
    };
  });
  services.sort((a, b) => b.period.won - a.period.won || b.thisMonth.won - a.thisMonth.won || (a.lastPaidOn < b.lastPaidOn ? 1 : -1));

  const months = monthsEndingAt(month, 12).map((m): AiMonthSummary => {
    const parts = services
      .map((s) => ({ s, sum: sumRows(inMonth(groups.get(s.key)!, m), fx) }))
      .filter((x) => x.sum.count > 0)
      .map(({ s, sum }) => ({ key: s.key, name: s.name, kind: s.kind, won: sum.won, noWonCount: sum.noWonCount }))
      .sort((a, b) => b.won - a.won);
    return { month: m, sum: sumRows(inMonth(rows, m), fx), parts };
  });

  const all = sumRows(rows, fx);
  const thisMonthSum = sumRows(inMonth(rows, month), fx);
  const lastMonthSum = sumRows(inMonth(rows, lastMonth), fx);
  return {
    today, month, lastMonth, thisMonthSum, lastMonthSum, delta: deltaOf(thisMonthSum, lastMonthSum),
    period: { key: input.period, ...p, sum: sumRows(inPeriod(rows), fx) },
    checkCount: all.checkCount, noWonCount: all.noWonCount, services, months,
  };
}

// ───────── 모은 상태·알림(§6) ─────────

/**
 * 메일함마다 어디까지 모았나 + "지난달 아직 안 모음"(홈 카드도 이 함수).
 * - 묶음의 끝날 = period_to, 없으면 올린 날(한국). period_to 가 올린 날보다 뒤면 올린 날(답이 앞날을 적어도 안 믿음).
 * - 어사이드가 끝까지 못 한 묶음(counts.incomplete)은 "모았다"로 안 셈.
 * - 지난달을 모음 = 끝날 ≥ 지난달 말일 이면서 시작일이 지난달 안이거나 그 전(시작일을 모르면 인정).
 * 묶음이 어느 서비스만 모은 것인지는 기록이 없어 모름(처음 12개월을 서비스별로 나눠 돌릴 때 — 화면에서 안내).
 */
export function collectStatus(batches: readonly AiBatchRow[], today: string): AiCollectStatus[] {
  const lastMonth = addMonthKey(today.slice(0, 7), -1);
  const end = monthEnd(lastMonth);
  return AI_MAILBOXES.map((mailbox): AiCollectStatus => {
    const mine = batches
      .filter((b) => b.mailboxes.includes(mailbox) && b.counts.incomplete !== 1)
      .map((b) => {
        const uploaded = kstTodayYmd(Date.parse(b.uploadedAt));
        return { b, from: b.periodFrom, to: b.periodTo && b.periodTo < uploaded ? b.periodTo : uploaded };
      })
      .sort((x, y) => (x.b.uploadedAt < y.b.uploadedAt ? 1 : -1));
    const collectedTo = mine.map((x) => x.to).sort().at(-1) ?? null;
    const lastMonthDone = mine.some((x) => x.to >= end && (x.from === null || x.from <= end));
    return {
      mailbox,
      collectedTo,
      lastUploadedAt: mine[0]?.b.uploadedAt ?? null,
      lastUploadedBy: mine[0]?.b.uploadedBy ?? '',
      lastMonth,
      lastMonthDone,
      overdue: !lastMonthDone && Number(today.slice(8)) > COLLECT_DUE_DAY,
    };
  });
}
