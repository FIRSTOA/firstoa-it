import 'server-only';

/**
 * AI 구독 결제 — 매일 자동 받기 한 번: 무엇을 읽을지 계산(loadAutoPlan) · 붙여 넣은 답을 판정하고 저장(runAuto). 서버 전용.
 * 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §4. 로그인·같은 사이트·하루 횟수 확인은 부르는 액션(app/ai-subscription/autoActions.ts)이.
 * - 시험('test') = 판정 숫자만 실행 기록에 남김 — **영수증·묶음·남겨 둠·메일함 표에 쓰지 않음**.
 * - 저장('on') = 실행 기록(running) → 묶음 → 영수증 → 묶음 마무리(intake.storeIntake — 사람 길과 같은 길) → 남겨 둠 → 메일함 → 실행 기록 마무리.
 *   어디서 멈추든 실행 기록이 'running'/'failed' 로 남아 그날은 "다 읽은 날"로 안 침 → 다음 실행이 다시 읽음(들어간 줄은 '같음').
 * - 글 원문·제목·금액은 실행 기록에도 로그에도 안 남김.
 */
import { AI_AUTO_BY, AI_AUTO_LOOKBACK_DAYS } from './autoConfig';
import { collapseCopies, placeRows } from './autoCopies';
import { chatgptDay, extraSearches, knownBoxes, lastFinished, lateFor, overdueServices, readDaysOf, recentPeriod, type AiOverdueService } from './autoPeriod';
import { decideRows, type AiPolicyRow } from './autoPolicy';
import { addBoxes, emptyCounts, finishRun, insertHolds, insertRun, listBoxes, listRuns, readHeldKeys, type AiBoxRow } from './autoStore';
import { AI_BOX_CHATGPT, AI_BOX_NEW, mailboxOfBox } from './autoTypes';
import type { AiAutoBox, AiAutoCounts, AiAutoPeriod, AiAutoRun, AiAutoRunBox, AiHoldReason } from './autoTypes';
import { assignDedupKeys, dedupBase, judgeRows, lookupPlan } from './dedup';
import { loadDailyUsdKrw } from './fxDaily';
import { isIncompleteRun, parseAutoImport } from './importParse';
import { fingerprintOf, storeIntake } from './intake';
import { fxFromRows } from './money';
import { listBatchRows, lookupExisting, readFxRows, readHistoryRows, type AiHistoryRow } from './store';
import { AI_MAILBOXES } from './types';
import type { AiBatchRow, AiParseFailCode } from './types';
import { addDaysYmd, addMonthsYmd } from '@/lib/contracts/renewal';

/** 최고 금액·다달이 결제를 보는 지난 달 수(1년 결제도 한 번은 보이게) */
const HISTORY_MONTHS = 14;

// ───────── 무엇을 읽을지 ─────────

export type AiAutoPlan = {
  today: string;
  mode: 'test' | 'on';
  /** 어느 표를 보고 읽었는지 — 오늘 + 마지막으로 끝난 실행. 저장할 때 같으면 밀린 날까지 읽은 것으로 침 */
  key: string;
  recent: AiAutoPeriod;
  /** 오늘 읽을 곳 */
  boxes: { box: AiAutoBox; late: AiAutoPeriod | null }[];
  extra: { name: string; from: string; to: string }[];
  overdue: AiOverdueService[];
  // ── 아래는 서버 안에서만 ──
  runs: AiAutoRun[];
  batches: AiBatchRow[];
  stored: AiBoxRow[];
  history: AiHistoryRow[];
};

/** 표가 없으면 던짐(isAiMissingTable — 순서표 53번 전) */
export async function loadAutoPlan(today: string, mode: 'test' | 'on'): Promise<AiAutoPlan> {
  const since = addDaysYmd(today, -AI_AUTO_LOOKBACK_DAYS);
  const [runs, stored, batches, history] = await Promise.all([
    listRuns(since),
    listBoxes(),
    // 60일 전에 올린 묶음은 그 뒤의 날을 읽었을 수 없음
    listBatchRows({ limit: 1000, since: `${since}T00:00:00+09:00` }),
    readHistoryRows(addMonthsYmd(today, -HISTORY_MONTHS)),
  ]);
  const overdue = overdueServices(history, today);
  const due = knownBoxes(stored, runs).filter((b) => b !== AI_BOX_CHATGPT || chatgptDay(today, chatgptDueOn(history)));
  return {
    today,
    mode,
    key: `${today}.${lastFinished(runs, mode)?.id ?? '0'}`,
    recent: recentPeriod(today),
    boxes: due.map((box) => ({ box, late: lateFor(box, readDaysOf(box, runs, batches, today), today) })),
    extra: extraSearches(overdue, runs, mode),
    overdue,
    runs,
    batches,
    stored,
    history,
  };
}

/** ChatGPT 구독료 예정일 — 마지막 결제 + 한 달(AI_CHATGPT_EVERY_DAY 를 껐을 때만 씀) */
function chatgptDueOn(history: readonly AiHistoryRow[]): string | null {
  const last = history.filter((h) => h.state !== 'void' && h.vendorKey === 'openai' && h.kind === 'sub' && !h.fromDomain).map((h) => h.paidOn).sort().at(-1);
  return last ? addMonthsYmd(last, 1) : null;
}

// ───────── 한 번 돌기 ─────────

export type AiAutoOutcome =
  | { ok: true; complete: boolean; missed: number; counts: AiAutoCounts }
  /** parse 글을 못 읽음(저장할 것 없음) · store 저장하다 멈춤 */
  | { ok: false; stage: 'parse' | 'store'; code: string };

const codeOf = (err: unknown) => String((err as { code?: unknown } | null)?.code ?? 'exception').slice(0, 12);

/** 글을 못 읽은 까닭 중 실행으로 안 적는 것(빈칸으로 [저장]을 잘못 누른 것) */
const NOT_A_RUN: ReadonlySet<AiParseFailCode> = new Set<AiParseFailCode>(['empty']);

/**
 * sessionUntil = 넣은 브라우저(어사이드)의 IT 웹앱 로그인 끝(ISO) — 실행 기록에 같이 적어 멈춤 카톡 알림의 "전날 예고" 재료로(설계 2026-12-30-ai-auto-stop-kakao §3 끝).
 * 안 주면 예전과 같음(칸을 안 보냄).
 */
export async function runAuto(input: { text: string; planKey: string | null; today: string; mode: 'test' | 'on'; sessionUntil?: string | null }): Promise<AiAutoOutcome> {
  const { today, mode, sessionUntil } = input;
  const parsed = parseAutoImport(input.text, today);
  if (!parsed.ok) {
    if (!NOT_A_RUN.has(parsed.code)) await insertRun({ day: today, mode, status: 'failed', code: parsed.code, sessionUntil });
    return { ok: false, stage: 'parse', code: parsed.code };
  }

  const [plan, held, fxRows, days] = await Promise.all([loadAutoPlan(today, mode), readHeldKeys(), readFxRows(), loadDailyUsdKrw(today)]);
  const boxes = runBoxes(parsed.run.boxes, plan, input.planKey);
  const retired = new Set(plan.stored.filter((b) => b.retired).map((b) => b.box));
  const missed = boxes.filter((b) => !b.done && !retired.has(b.box)).length;

  // 판정 — 사본 합치기 → 저장된 줄·남겨 둔 줄과 짝짓기 → 사람 길과 같은 판정 → 자동 규칙
  const { kept, copies } = collapseCopies(parsed.rows);
  const want = lookupPlan(assignDedupKeys(kept));
  // 번호 없는 줄은 #1~#9 를 다(결제일을 사람이 고친 줄은 날짜로 안 찾아짐 → 이미 쓰는 번호를 새 줄에 주지 않게)
  const bases = new Set(kept.filter((r) => r.receipt && !r.receipt.receiptNo).map((r) => dedupBase(r.receipt!)));
  const numbered = [...bases].flatMap((b) => Array.from({ length: 9 }, (_, i) => `${b}#${i + 1}`));
  const have = await lookupExisting({ ...want, keys: [...new Set([...want.keys, ...numbered])] }, { times: true });
  const existing = [...have.byKey, ...have.byReceiptNo, ...have.byPaidOn];
  const places = placeRows(kept, existing, held);
  const rows = kept.filter((r) => (places.get(r.index)?.kind ?? 'row') === 'row');
  const numbers = new Map<number, number>();
  for (const [index, p] of places) if (p.kind === 'row') numbers.set(index, p.n);
  const judged = judgeRows(assignDedupKeys(rows, numbers), have);
  const byIndex = new Map(rows.map((r) => [r.index, r]));
  const policyRows = judged.map((j): AiPolicyRow => {
    const p = places.get(j.index);
    return { auto: byIndex.get(j.index)!, judged: j, place: p?.kind === 'row' ? p : null };
  });
  const r = decideRows({ rows: policyRows, history: plan.history, existing, held, fx: fxFromRows(fxRows, days), today });

  const placed = [...places.values()];
  const savedCopies = placed.filter((p) => p.kind === 'saved_copy');
  const counts: AiAutoCounts = {
    ...emptyCounts(),
    rows: parsed.rows.length,
    copies: copies.size,
    new: r.inserts.filter((p) => p.state === 'ok').length,
    check: r.inserts.filter((p) => p.state === 'check').length,
    same: r.same + savedCopies.length,
    minor: r.minor,
    hold: r.holds.length,
    held_before: r.heldBefore + placed.filter((p) => p.kind === 'held').length,
    unreadable: r.unreadable,
    signals: parsed.signals.length,
    overdue: plan.overdue.length,
    unseen: missed === 0 ? countUnseen() : 0,
  };
  const holdReasons = tally(r.holds.flatMap((h) => h.reasons));
  let complete = missed === 0;

  const runId = await insertRun({ day: today, mode, status: 'running', promptVersion: parsed.run.promptVersion, boxes, missed, signals: parsed.signals, sessionUntil });
  if (mode === 'test') {
    await finishRun(runId, { status: 'saved', complete, counts, holdReasons });
    return { ok: true, complete, missed, counts };
  }

  let batchId: string | null = null;
  const stop = async (err: unknown): Promise<AiAutoOutcome> => {
    const code = codeOf(err);
    // 이 기록마저 못 남기면 'running' 인 채로 남음 → 10분 뒤 "실패했어요"로 보임
    await finishRun(runId, { status: 'failed', complete: false, counts, holdReasons, batchId, code }).catch((e: unknown) => console.warn(`[ai-auto] 실패 적기 실패 code=${codeOf(e)}`));
    return { ok: false, stage: 'store', code };
  };
  try {
    if (!r.heldAll) {
      const s = await storeIntake({
        fingerprint: fingerprintOf(parsed.batch),
        mailboxes: AI_MAILBOXES.filter((m) => caughtUp(m)),
        period: { from: boxes.flatMap((b) => b.periods.map((p) => p.from)).sort()[0] ?? plan.recent.from, to: today },
        collectedAt: parsed.batch.collectedAt,
        asideSession: parsed.batch.envelope.session,
        preview: {
          new: counts.new, same: counts.same, check: counts.check, changed: r.holds.filter((h) => h.kind === 'changed').length, unreadable: counts.unreadable,
          skipped: parsed.batch.skipped.reduce((n, x) => n + x.count, 0),
        },
        plan: { inserts: r.inserts, updates: [] },
        incomplete: isIncompleteRun(parsed.batch.envelope),
        by: AI_AUTO_BY,
      });
      batchId = s.batchId;
      counts.inserted = s.inserted;
      if (!s.ok) return await stop(s.err);
    }
    const h = await insertHolds(r.holds, runId);
    counts.hold_added = h.added;
    counts.hold_lost = h.lost;
    if (h.lost > 0) complete = false;
    await addBoxes(boxes.filter((b) => b.why !== 'not_reported').map((b) => b.box));
    await finishRun(runId, { status: r.heldAll ? 'held_all' : 'saved', complete, counts, holdReasons, batchId, code: h.lost > 0 ? 'hold_lost' : (r.heldAll ?? '') });
  } catch (err) {
    return await stop(err);
  }
  return { ok: true, complete, missed, counts };

  /**
   * 저장돼 있는데 이번 답에 없는 것 — 이번에 읽은 기간 안(밀린 날이 없으면 답에 적힌 기간 전체). 첫날은 뺌:
   * 결제일은 그날인데 메일은 하루 앞에 왔을 수 있어(미국 날짜) 읽은 기간 밖일 수 있음.
   */
  function countUnseen(): number {
    const from = plan.boxes.every((b) => !b.late) && parsed.ok && parsed.batch.period.from ? parsed.batch.period.from : plan.recent.from;
    const matched = new Set([...judged.map((j) => j.existing?.id), ...savedCopies.map((p) => (p.kind === 'saved_copy' ? p.id : ''))]);
    return plan.history.filter((x) => x.source === 'aside' && x.state !== 'void' && x.paidOn > from && !matched.has(x.id)).length;
  }

  /** 이 종류의 메일함을 전부 다 봤고 밀린 날도 안 남았는지 — 그럴 때만 묶음에 "이 메일함을 오늘까지 모음"으로 적음(대시보드·홈의 모은 상태) */
  function caughtUp(m: (typeof AI_MAILBOXES)[number]): boolean {
    const mine = boxes.filter((b) => mailboxOfBox(b.box) === m && !retired.has(b.box));
    return mine.length > 0 && mine.every((b) => {
      if (!b.done) return false;
      if (b.box === AI_BOX_NEW) return true;
      const me: AiAutoRun = { id: 'now', day: today, createdAt: '', mode: 'on', status: 'saved', complete: true, promptVersion: null, boxes, missed: 0, counts, holdReasons: [], code: '', batchId: null };
      return lateFor(b.box, readDaysOf(b.box, [...plan.runs, me], plan.batches, today), today) === null;
    });
  }
}

/** 까닭별 개수(많은 것부터) */
function tally(list: readonly AiHoldReason[]): { reason: AiHoldReason; count: number }[] {
  const m = new Map<AiHoldReason, number>();
  for (const c of list) m.set(c, (m.get(c) ?? 0) + 1);
  return [...m].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count);
}

/**
 * 실행 기록의 메일함 칸 — 답에 적힌 것 + 오늘 읽을 곳인데 답에 없는 것("이번에 안 봤어요").
 * 읽은 기간은 **앱이 화면에 보여 준 것**(답의 말을 안 믿음). 그 화면을 연 뒤 다른 실행이 끝났으면 밀린 날은 달라졌을 수 있어 최근 5일만,
 * 날짜가 넘어갔으면 아무 날도 읽은 것으로 안 침(→ 다음 실행이 다시 읽음).
 */
function runBoxes(reported: readonly { box: AiAutoBox; done: boolean; listed: number; why: AiAutoRunBox['why'] }[], plan: AiAutoPlan, planKey: string | null): AiAutoRunBox[] {
  const sameDay = planKey === null || planKey.startsWith(`${plan.today}.`);
  const late = new Map(plan.boxes.map((b) => [b.box, b.late]));
  const periods = (box: AiAutoBox): AiAutoPeriod[] => {
    if (!sameDay) return [];
    const l = planKey === plan.key ? late.get(box) : null;
    return l ? [plan.recent, l] : [plan.recent];
  };
  const seen = new Set(reported.map((b) => b.box));
  return [
    ...reported.map((b): AiAutoRunBox => ({ box: b.box, done: b.done, listed: b.listed, why: b.done ? '' : b.why, periods: periods(b.box) })),
    ...plan.boxes.filter((b) => !seen.has(b.box)).map((b): AiAutoRunBox => ({ box: b.box, done: false, listed: null, why: 'not_reported', periods: [] })),
  ];
}
