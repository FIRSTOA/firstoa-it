import 'server-only';

/**
 * AI 구독 결제 — 오늘의 예상 한 줄 만들기(숫자 = forecast.ts, 글 = AI 또는 틀 문장). 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §5.
 * - 저절로(runDailyOutlook('auto')) = 자동 저장 뒤 `after()` 에서. 새 결제가 없어도 하루 한 줄(한국 날짜), 오늘 줄이 있으면 아무것도 안 함.
 *   **after() 안이라 requireUser·headers·cookies 를 부르지 말 것**(부르면 오류). 사람의 [다시 쓰기]는 outlookActions.ts 가 확인한 뒤 runOutlook('manual').
 * - 줄을 먼저 틀 문장으로 넣어 차지한 쪽만 AI 를 부름 → 두 번 겹쳐 불려도 요금은 한 번, 중간에 끊겨도 틀 문장은 남음.
 * - AI 에게 가는 글은 outlookText.buildOutlookPrompt 가 만든 것뿐(영수증 줄을 직접 넘기지 말 것). 답은 checkOutlookAnswer 를 통과한 것만 씀.
 * - 로그 `[ai-outlook]` code·ms·토큰 수만 — 금액·서비스 이름·답 글 금지.
 */
import { callClaude, hasClaudeKey } from '@/lib/ai/anthropic';
import { addDaysYmd, kstTodayYmd } from '@/lib/contracts/renewal';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { dashboardFrom } from './aggregate';
import { buildForecast, dataThroughOf } from './forecast';
import { loadDailyUsdKrw } from './fxDaily';
import { fxFromRows } from './money';
import { AI_OUTLOOK_AI, AI_OUTLOOK_EFFORT, AI_OUTLOOK_MAX_TOKENS, AI_OUTLOOK_MAX_TRIES, AI_OUTLOOK_MODEL, AI_OUTLOOK_TIMEOUT_MS } from './outlookConfig';
import { claimOutlookTry, insertOutlook, readLatestOutlook, readRecentSignals, replaceOutlook, type OutlookWriting } from './outlookStore';
import { buildOutlookFacts, buildOutlookPrompt, checkOutlookAnswer, OUTLOOK_JSON_SCHEMA, ruleOutlookText } from './outlookText';
import type { AiForecast, AiOutlookFacts, AiOutlookRow } from './outlookTypes';
import { isAiMissingTable, listBatchRows, listReceiptRows, readFxRows } from './store';

export type OutlookRun =
  | { code: 'ok'; row: AiOutlookRow; fellBack: boolean }
  /** exists 오늘 줄이 있음(저절로) · limit 오늘 다 씀 · busy 다른 실행이 만드는 중 · no_rows·no_fx 예상을 못 냄(저장 안 함) */
  | { code: 'exists' | 'limit' | 'busy' | 'no_rows' | 'no_fx' | 'no_table' | 'error' };

/** 만드는 중으로 볼 시간 — AI 한도 40초 + 앞뒤 읽기·쓰기 */
const BUSY_MS = AI_OUTLOOK_TIMEOUT_MS + 20_000;

/** 자동 저장 뒤 하루 한 번. 예외를 던지지 않음 — 결과는 로그와 표에만 */
export async function runDailyOutlook(trigger: 'auto' | 'manual'): Promise<void> {
  await runOutlook(trigger);
}

/** 예외를 던지지 않음 */
export async function runOutlook(trigger: 'auto' | 'manual'): Promise<OutlookRun> {
  const t0 = Date.now();
  let r: OutlookRun;
  try {
    r = isSupabaseConfigured() ? await make(trigger) : { code: 'error' };
  } catch (err) {
    // DB 오류는 store 가 code 를 이미 남김
    r = { code: isAiMissingTable(err) ? 'no_table' : 'error' };
  }
  console.info(`[ai-outlook] ${trigger} code=${r.code}${r.code === 'ok' ? ` src=${r.row.textSource}` : ''} ms=${Date.now() - t0}`);
  return r;
}

async function make(trigger: 'auto' | 'manual'): Promise<OutlookRun> {
  const today = kstTodayYmd();
  const latest = await readLatestOutlook(today);
  const mine = latest?.day === today ? latest : null;
  if (mine && trigger === 'auto') return { code: 'exists' };
  if (mine && mine.tries >= AI_OUTLOOK_MAX_TRIES) return { code: 'limit' };
  // 틀 문장을 넣고 AI 답을 기다리는 중일 수 있음(같은 글을 두 번 만들지 않게)
  if (mine && mine.textSource === 'rule' && mine.tries > 0 && Date.now() - Date.parse(mine.updatedAt) < BUSY_MS) return { code: 'busy' };

  // 화면(useAiSubscription)과 같은 것을 같은 범위로 읽음 → 화면 숫자와 저장한 숫자가 같음
  const [rows, fxRows, days, batches, signals, before] = await Promise.all([
    listReceiptRows(dashboardFrom(today), null),
    readFxRows(),
    loadDailyUsdKrw(today),
    listBatchRows({ limit: 200 }),
    readRecentSignals(today),
    mine ? readLatestOutlook(addDaysYmd(today, -1)) : latest,
  ]);
  const f = buildForecast({ rows, fx: fxFromRows(fxRows, days), today, dataThrough: dataThroughOf(batches, today), signals });
  // 환율을 못 읽은 날 등 — 모자란 숫자를 "오늘의 예상"으로 남기지 않음
  if (f.blocked) return { code: f.blocked };

  const facts = buildOutlookFacts(f, before);
  const rule: OutlookWriting = { text: ruleOutlookText(facts), source: 'rule', lean: null, model: '', inTok: null, outTok: null };
  // 견줄 지난달이 없으면 설명할 것도 없음 → 틀 문장
  const useAi = AI_OUTLOOK_AI && hasClaudeKey() && f.hasPrev;

  if (!mine) {
    const row = await insertOutlook(f, facts, rule, useAi ? 1 : 0);
    if (!row) return { code: trigger === 'auto' ? 'exists' : 'busy' };
    return useAi ? write(f, facts, rule, row) : { code: 'ok', row, fellBack: true };
  }
  if (!useAi) {
    const row = await replaceOutlook(f, facts, rule, mine.tries);
    return row ? { code: 'ok', row, fellBack: true } : { code: 'busy' };
  }
  const claimed = await claimOutlookTry(today, mine.tries);
  return claimed ? write(f, facts, rule, claimed) : { code: 'busy' };
}

/** 차지한 뒤 — AI 를 한 번 부르고 결과를 그 줄에. AI 가 실패하면 앞서 쓴 AI 글은 그대로, 틀 문장이었으면 새 틀 문장으로 */
async function write(f: AiForecast, facts: AiOutlookFacts, rule: OutlookWriting, cur: AiOutlookRow): Promise<OutlookRun> {
  const w = await askAi(facts, rule);
  if (w.source === 'rule' && cur.textSource === 'ai') return { code: 'ok', row: cur, fellBack: true };
  const row = await replaceOutlook(f, facts, w, cur.tries);
  return row ? { code: 'ok', row, fellBack: w.source === 'rule' } : { code: 'busy' };
}

async function askAi(facts: AiOutlookFacts, rule: OutlookWriting): Promise<OutlookWriting> {
  const t0 = Date.now();
  const { system, user } = buildOutlookPrompt(facts);
  const a = await callClaude({
    model: AI_OUTLOOK_MODEL,
    maxTokens: AI_OUTLOOK_MAX_TOKENS,
    effort: AI_OUTLOOK_EFFORT,
    timeoutMs: AI_OUTLOOK_TIMEOUT_MS,
    system,
    user,
    schema: OUTLOOK_JSON_SCHEMA,
  });
  const log = (code: string) =>
    console.info(`[ai-outlook] AI code=${code} ms=${Date.now() - t0}${a.kind === 'ok' ? ` in=${a.inTok ?? '-'} out=${a.outTok ?? '-'}` : ` http=${a.http ?? '-'}`}`);
  if (a.kind === 'err') {
    log(a.code);
    return rule;
  }
  // 쓰지 못한 답도 요금은 나감 → 토큰 수는 남김
  const spent: OutlookWriting = { ...rule, inTok: a.inTok, outTok: a.outTok };
  if (a.stop !== 'end_turn') {
    log(a.stop === 'refusal' || a.stop === 'max_tokens' ? a.stop : 'bad_stop');
    return spent;
  }
  const c = checkOutlookAnswer(a.text, facts);
  log(c.ok ? 'ok' : `drop_${c.code}`);
  return c.ok ? { text: c.text, source: 'ai', lean: c.lean, model: a.model, inTok: a.inTok, outTok: a.outTok } : spent;
}
