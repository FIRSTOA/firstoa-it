/**
 * AI 구독 결제 — "지난 달로 맞춰 보기": 지난 달마다 5·10·15·20·25일로 되돌려 예상과 실제를 견줌. 순수(화면이 브라우저에서 계산 — 실제 금액이 저장소·로그로 안 나감).
 * 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §5-2. 계산은 forecast.ts 와 **같은 함수**(coreOf·spanOf·rangeOf)라 화면에 보이는 예상을 그대로 채점함.
 * 되돌린 날 뒤의 결제·환율은 안 봄. 단 나중에 사람이 고친 값(금액·종류·뺀 줄)과 나중에 넣은 줄은 그때도 있던 것으로 침.
 */
import { addMonthKey, monthEnd } from './aggregate';
import { actualOf, median, openBook, rangeOf, replayOf, spanOf } from './forecast';
import type { AiBacktest, AiBacktestMonth, AiForecastInput } from './outlookTypes';

export const BACKTEST_DAYS: readonly number[] = [5, 10, 15, 20, 25];
/** 최근 몇 달까지 채점하나 */
const MONTHS_MAX = 12;
/** 앞의 세 달은 견줄 지난 자료가 모자라 채점 안 함 */
const SKIP_FIRST = 3;
/** 합격선 — 10일 시점이 "지난달 그대로"보다 덜 빗나가고, 범위 안에 든 비율 70% 이상 */
const RANGE_PASS = 0.7;
const MONTHS_MIN = 3;

const missOf = (guess: number, actual: number) => Math.abs(guess - actual) / actual;

export function runBacktest(input: Pick<AiForecastInput, 'rows' | 'fx' | 'today'>): AiBacktest {
  const book = openBook(input.rows, input.fx);
  const thisMonth = input.today.slice(0, 7);
  const days = [...BACKTEST_DAYS];
  const months: AiBacktestMonth[] = [];
  const firstScored = book.first === null ? thisMonth : addMonthKey(book.first, SKIP_FIRST);
  for (let i = MONTHS_MAX; i >= 1; i--) {
    const month = addMonthKey(thisMonth, -i);
    const actual = actualOf(book, month);
    if (month < firstScored || actual <= 0) continue;
    const prevActual = actualOf(book, addMonthKey(month, -1));
    const nextMonth = addMonthKey(month, 1);
    const nextActual = actualOf(book, nextMonth);
    const nextMid = replayOf(book, month, 25).nextMid;
    months.push({
      month,
      actual,
      prevActual,
      prevMiss: missOf(prevActual, actual),
      points: days.map((day) => {
        const c = replayOf(book, month, day);
        const { low, high } = rangeOf(c, spanOf(book, month, day).span, Number(monthEnd(month).slice(8)) - day);
        return { day, low, mid: c.mid, high, miss: missOf(c.mid, actual), inRange: actual >= low && actual <= high };
      }),
      next:
        nextMonth < thisMonth && nextActual > 0
          ? { mid: nextMid, actual: nextActual, miss: missOf(nextMid, nextActual), prevMiss: missOf(actual, nextActual) }
          : null,
    });
  }

  const at = (day: number) => months.flatMap((m) => m.points.filter((p) => p.day === day));
  const rate = (list: readonly { inRange: boolean }[]) => list.filter((p) => p.inRange).length / list.length;
  const all = months.flatMap((m) => m.points);
  const nexts = months.flatMap((m) => (m.next ? [m.next] : []));
  const prevMiss = months.length ? median(months.map((m) => m.prevMiss)) : null;
  const inRangeRate = all.length ? rate(all) : null;
  const day10Better = prevMiss !== null && median(at(10).map((p) => p.miss)) < prevMiss;
  const rangeOk = inRangeRate !== null && inRangeRate >= RANGE_PASS;
  return {
    days,
    months,
    byDay: months.length ? days.map((day) => ({ day, miss: median(at(day).map((p) => p.miss)), inRangeRate: rate(at(day)) })) : [],
    prevMiss,
    next: nexts.length ? { count: nexts.length, miss: median(nexts.map((n) => n.miss)), prevMiss: median(nexts.map((n) => n.prevMiss)) } : null,
    inRangeRate,
    pass: months.length < MONTHS_MIN ? null : { ok: day10Better && rangeOk, day10Better, rangeOk },
  };
}
