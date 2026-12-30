import 'server-only';

/**
 * AI 구독 결제 — 자동 받기 상태 읽기(읽기만): 대시보드(loadAutoStatus) · 홈 카드 한 줄(loadAutoSummary). 서버 전용.
 * 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §7. 글과 색은 autoHealth.ts 한 곳 — 두 화면이 같은 말을 함.
 */
import { AI_AUTO_LOOKBACK_DAYS, AI_AUTO_MODE, AI_DAILY_PROMPT_VERSION, type AiAutoMode } from './autoConfig';
import { autoHealth, daysMissedOf } from './autoHealth';
import { knownBoxes, lastFinished, lateFor, overdueServices, readDaysOf, readThrough } from './autoPeriod';
import { countOpenHolds, listBoxes, listHolds, listRuns, readLastFinished, readLatestSessionUntil, readSignalsSince, type AiBoxRow, type AiHoldRow } from './autoStore';
import { AI_AUTO_BOXES } from './autoTypes';
import type { AiAutoBox, AiAutoBoxView, AiAutoHold, AiAutoRun, AiAutoStatus, AiAutoSummary, AiReportView, AiWatchView } from './autoTypes';
import { watchView, type AiWatchRecord } from './autoWatch';
import { reportView, type AiReportRecord } from './reportKakao';
import { isAiMissingTable, listBatchRows, readExistingByIds, readHistoryRows } from './store';
import { AI_REPORT_MODE, AI_WATCH_MODE, type AiReportMode, type AiWatchMode } from './watchConfig';
import { isReportMissingTable, isWatchMissingTable, readLatestReport, readLatestWatch } from './watchStore';
import type { AiBatchRow } from './types';
import { addDaysYmd, addMonthsYmd } from '@/lib/contracts/renewal';

/** 홈은 이만큼만 읽음(그 안에 끝난 실행이 없으면 마지막 한 번을 따로) */
const HOME_DAYS = 14;
const SIGNAL_DAYS = 7;
const SHOW_RUNS = 14;
const HISTORY_MONTHS = 14;

const kstHour = (now: number) => new Date(now + 9 * 3_600_000).getUTCHours();

/** 실행 기록 + 그 안에 끝난 것이 없으면 마지막으로 끝난 실행(오래 멈춰 있던 것을 "한 번도 안 돎"으로 보지 않게) */
async function runsSince(since: string, mode: 'test' | 'on'): Promise<AiAutoRun[]> {
  const runs = await listRuns(since);
  if (lastFinished(runs, mode)) return runs;
  const old = await readLastFinished(mode);
  return old ? [...runs, old] : runs;
}

/** 메일함마다 한 칸. batches 를 안 주면(홈) 어디까지 읽었는지는 안 셈. 시험 중에도 안 셈(시험은 다 읽은 날로 안 쳐서 늘 '밀림'으로 보임) */
function viewBoxes(today: string, mode: 'test' | 'on', runs: readonly AiAutoRun[], stored: readonly AiBoxRow[], batches: readonly AiBatchRow[] | null): AiAutoBoxView[] {
  const last = lastFinished(runs, mode);
  const live = new Set<AiAutoBox>(knownBoxes(stored, runs));
  const rows = new Map(stored.map((b) => [b.box, b]));
  return AI_AUTO_BOXES.filter((b) => live.has(b) || rows.get(b)?.retired).map((box): AiAutoBoxView => {
    const row = rows.get(box);
    const seen = last?.boxes.find((b) => b.box === box);
    const read = batches && mode === 'on' ? readDaysOf(box, runs, batches, today) : null;
    return {
      box,
      alias: row?.alias ?? '',
      retired: row?.retired ?? false,
      done: seen ? seen.done : null,
      why: seen?.why ?? '',
      readTo: read ? readThrough(read, today) : null,
      late: read ? lateFor(box, read, today) : null,
      daysMissed: daysMissedOf(box, runs, mode, today),
      updatedAt: row?.updatedAt ?? '',
    };
  });
}

async function viewHolds(rows: readonly AiHoldRow[]): Promise<AiAutoHold[]> {
  const ids = [...new Set(rows.filter((h) => h.kind === 'changed' && h.receiptId).map((h) => h.receiptId!))];
  const now = new Map((await readExistingByIds(ids)).map((e) => [e.id, e]));
  return rows.map((h) => {
    const cur = h.kind === 'changed' && h.receiptId ? now.get(h.receiptId) : undefined;
    return {
      id: h.id,
      kind: h.kind,
      receipt: h.receipt,
      reasons: h.reasons,
      current: cur ? { paidOn: cur.paidOn, currency: cur.currency, total: cur.total } : null,
      stuck: h.state === 'added',
      createdAt: h.createdAt,
      updatedAt: h.updatedAt,
    };
  });
}

const emptyStatus = (mode: AiAutoMode, today: string, noTable: boolean): AiAutoStatus => ({
  mode, noTable, today, promptVersion: AI_DAILY_PROMPT_VERSION,
  ...autoHealth({ mode, noTable, today, hour: 0, now: 0, runs: [], boxes: [], openHolds: 0, signals: [], overdue: [] }),
  lastRun: null, runs: [], boxes: [], holds: [], openHolds: 0, overdue: [], watch: null, sessionUntil: null, report: null,
});

/**
 * 멈춤 카톡 알림 두 줄(설계 docs/tasks/2026-12-30-ai-auto-stop-kakao.md D11) — **던지지 않음**: 점검 표가 없으면 "SQL 74번 먼저" 줄,
 * 그 밖에 못 읽으면 watch null(화면은 줄을 숨김). 로그인 끝 시각은 칸이 없거나 못 읽으면 null. 홈 한 줄(loadAutoSummary)은 안 씀.
 */
async function watchPart(today: string, now: number): Promise<{ watch: AiWatchView | null; sessionUntil: string | null }> {
  const mode: AiWatchMode = AI_WATCH_MODE;
  const [until, latest] = await Promise.all([
    readLatestSessionUntil().catch((err: unknown) => {
      console.warn(`[ai-watch] 상태 — 로그인 끝 시각 못 읽음 code=${codeOf(err)}`);
      return null;
    }),
    mode === 'off'
      ? Promise.resolve<{ rec: AiWatchRecord | null; noTable: boolean } | null>({ rec: null, noTable: false })
      : readLatestWatch().then(
          (rec) => ({ rec, noTable: false }),
          (err: unknown) => {
            if (isWatchMissingTable(err)) return { rec: null, noTable: true };
            console.warn(`[ai-watch] 상태 — 점검 줄 못 읽음 code=${codeOf(err)}`);
            return null;
          },
        ),
  ]);
  const t = until !== null ? Date.parse(until) : NaN;
  const watch = latest ? watchView({ mode, noTable: latest.noTable, latest: latest.rec, today, now, sessionUntil: Number.isFinite(t) ? t : null }) : null;
  return { watch, sessionUntil: Number.isFinite(t) ? until : null };
}

const codeOf = (err: unknown) => String((err as { code?: unknown } | null)?.code ?? 'exception').slice(0, 12);

/**
 * 새 결제 카톡 보고 한 줄(설계 docs/tasks/2026-12-30-ai-new-payment-kakao.md N12) — **던지지 않음**: 보고 표가 없으면 "SQL 75번 먼저" 줄,
 * 그 밖에 못 읽으면 null(화면은 줄을 숨김). 'off' 면 표를 안 읽음. 홈 한 줄(loadAutoSummary)은 안 씀.
 */
async function reportPart(today: string, now: number): Promise<AiReportView | null> {
  const mode: AiReportMode = AI_REPORT_MODE;
  if (mode === 'off') return reportView({ mode, noTable: false, latest: null, today, now });
  try {
    const latest: AiReportRecord | null = await readLatestReport();
    return reportView({ mode, noTable: false, latest, today, now });
  } catch (err) {
    if (isReportMissingTable(err)) return reportView({ mode, noTable: true, latest: null, today, now });
    console.warn(`[ai-report] 상태 — 보고 줄 못 읽음 code=${codeOf(err)}`);
    return null;
  }
}

/** 대시보드 — 표가 없으면 noTable, 그 밖 DB 오류는 던짐. 꺼져 있어도 남겨 둔 줄은 보여 줌(정해야 하므로) */
export async function loadAutoStatus(today: string, now: number = Date.now()): Promise<AiAutoStatus> {
  const mode: AiAutoMode = AI_AUTO_MODE;
  try {
    if (mode === 'off') {
      const rows = await listHolds();
      return { ...emptyStatus('off', today, false), holds: await viewHolds(rows), openHolds: await countOpenHolds() };
    }
    const [runs, stored, batches, holdRows, openHolds, signals, history, watch, report] = await Promise.all([
      runsSince(addDaysYmd(today, -AI_AUTO_LOOKBACK_DAYS), mode),
      listBoxes(),
      listBatchRows({ limit: 1000, since: `${addDaysYmd(today, -AI_AUTO_LOOKBACK_DAYS)}T00:00:00+09:00` }),
      listHolds(),
      countOpenHolds(),
      readSignalsSince(addDaysYmd(today, -SIGNAL_DAYS)),
      readHistoryRows(addMonthsYmd(today, -HISTORY_MONTHS)),
      watchPart(today, now),
      reportPart(today, now),
    ]);
    const boxes = viewBoxes(today, mode, runs, stored, batches);
    const overdue = overdueServices(history, today).map((o) => ({ name: o.name, on: o.on }));
    return {
      mode, noTable: false, today, promptVersion: AI_DAILY_PROMPT_VERSION,
      ...autoHealth({ mode, noTable: false, today, hour: kstHour(now), now, runs, boxes, openHolds, signals, overdue }),
      lastRun: lastFinished(runs, mode),
      runs: [...runs].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, SHOW_RUNS),
      boxes,
      holds: await viewHolds(holdRows),
      openHolds,
      overdue,
      watch: watch.watch,
      sessionUntil: watch.sessionUntil,
      report,
    };
  } catch (err) {
    if (isAiMissingTable(err)) return emptyStatus(mode, today, true);
    throw err;
  }
}

/** 홈 카드 한 줄 — 영수증 표는 안 읽음. 던지지 않음(못 읽으면 회색 "못 읽었어요") */
export async function loadAutoSummary(today: string, now: number = Date.now()): Promise<AiAutoSummary> {
  const mode: AiAutoMode = AI_AUTO_MODE;
  const rest = (noTable: boolean) => {
    const h = autoHealth({ mode, noTable, today, hour: 0, now, runs: [], boxes: [], openHolds: 0, signals: [], overdue: [] });
    return { mode, lastRunAt: null, tone: h.tone, line: h.line, openHolds: 0 };
  };
  if (mode === 'off') return rest(false);
  try {
    const [runs, stored, openHolds, signals] = await Promise.all([
      runsSince(addDaysYmd(today, -HOME_DAYS), mode),
      listBoxes(),
      countOpenHolds(),
      readSignalsSince(addDaysYmd(today, -SIGNAL_DAYS)),
    ]);
    const h = autoHealth({
      mode, noTable: false, today, hour: kstHour(now), now, runs, openHolds, signals, overdue: [],
      boxes: viewBoxes(today, mode, runs, stored, null),
    });
    return { mode, lastRunAt: lastFinished(runs, mode)?.createdAt ?? null, tone: h.tone, line: h.line, openHolds };
  } catch (err) {
    if (isAiMissingTable(err)) return rest(true);
    console.warn(`[ai-auto] 홈 한 줄 실패 code=${String((err as { code?: unknown } | null)?.code ?? 'exception').slice(0, 12)}`);
    return { mode, lastRunAt: null, tone: 'muted', line: '자동 받기 상태를 못 읽었어요', openHolds: 0 };
  }
}
