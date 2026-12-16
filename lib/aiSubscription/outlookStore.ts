import 'server-only';

/**
 * AI 구독 결제 — 하루 한 줄 예상 표(it_ai_outlooks, 순서표 54번)를 읽고 쓰는 **유일한 곳**.
 * 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §5-4 · §6, SQL supabase/ai_subscription_schema.sql 블록 B "앱이 지킬 약속".
 * - day(한국 날짜)가 기본 열쇠. 금액은 원 단위 정수, 못 구한 값은 0 이 아니라 null(prev_actual·direction = 견줄 지난달이 없음).
 * - 줄을 처음 넣은 쪽(insertOutlook 이 줄을 돌려받은 쪽)만 AI 를 부름. 그 뒤의 글 고치기·다시 쓰기는 전부 tries 조건부 → 늦게 끝난 쪽이 새 글을 덮지 않음.
 * - 오류는 던짐(code 만). **Supabase 오류의 message·details 는 로그·응답에 쓰지 않음.** 표 없음 판정은 store.ts isAiMissingTable.
 * - 깨우는 길(after() 안)에서도 불리므로 requireUser·cookies 를 부르지 말 것.
 */
import { AI_AUTO_RUNS_TABLE, AI_OUTLOOKS_TABLE, createAdminClient } from '@/lib/supabase/server';
import { addDaysYmd } from '@/lib/contracts/renewal';
import { AI_OUTLOOK_MOVE_DAYS, AI_OUTLOOK_NEXT_FROM_DAY } from './outlookConfig';
import { AI_SIGNAL_TEXT } from './outlookTypes';
import type {
  AiDirection,
  AiForecast,
  AiLean,
  AiOutlookFacts,
  AiOutlookMove,
  AiOutlookRow,
  AiOutlookSummary,
  AiOutlookText,
  AiSignal,
  AiSignalType,
} from './outlookTypes';
import { isAiMissingTable } from './store';
import { vendorByKey } from './vendors';

type Db = Record<string, unknown>;
type PgErr = { code?: string | null } | null | undefined;

function outlookError(what: string, err: PgErr): Error & { code: string } {
  const code = String(err?.code || 'unknown').slice(0, 12);
  console.warn(`[ai-outlook] ${what} 실패 code=${code}`);
  return Object.assign(new Error(`${what}(${code})`), { code });
}

// facts 는 안 읽음(8KB 까지 — 화면이 안 씀)
const MOVE_COLS = 'day,month,paid,low,mid,high,prev_actual,direction,next_mid';
const ROW_COLS = `${MOVE_COLS},next_low,next_high,text,text_source,lean,tries,created_at,updated_at`;

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const numOrNull = (v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
const dirOf = (v: unknown): AiDirection | null => (v === 'up' || v === 'down' || v === 'same' ? v : null);

function textOf(v: unknown): AiOutlookText {
  const t = (typeof v === 'object' && v !== null ? v : {}) as Db;
  return {
    headline: str(t.headline),
    why: Array.isArray(t.why) ? t.why.filter((x): x is string => typeof x === 'string') : [],
    next: str(t.next),
    leanWhy: str(t.leanWhy),
  };
}

function moveOf(r: Db): AiOutlookMove {
  return {
    day: str(r.day).slice(0, 10),
    month: str(r.month),
    paid: num(r.paid),
    low: num(r.low),
    mid: num(r.mid),
    high: num(r.high),
    prevActual: numOrNull(r.prev_actual),
    direction: dirOf(r.direction),
    nextMid: numOrNull(r.next_mid),
  };
}

function rowOf(r: Db): AiOutlookRow {
  return {
    ...moveOf(r),
    nextLow: numOrNull(r.next_low),
    nextHigh: numOrNull(r.next_high),
    text: textOf(r.text),
    textSource: r.text_source === 'ai' ? 'ai' : 'rule',
    lean: r.lean === 'more' || r.lean === 'same' || r.lean === 'less' ? (r.lean as AiLean) : null,
    tries: num(r.tries),
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
  };
}

// ───────── 읽기 ─────────

/** day 이하에서 가장 최근 줄(오늘 줄이 있으면 오늘 줄) */
export async function readLatestOutlook(day: string): Promise<AiOutlookRow | null> {
  const { data, error } = await createAdminClient().from(AI_OUTLOOKS_TABLE).select(ROW_COLS).lte('day', day).order('day', { ascending: false }).limit(1);
  if (error) throw outlookError('예상 읽기', error);
  const r = ((data ?? []) as unknown as Db[])[0];
  return r ? rowOf(r) : null;
}

/** "이번 달 움직임" — 최근 31일(오늘까지), 오래된 날부터 */
export async function listOutlookMoves(today: string): Promise<AiOutlookMove[]> {
  const { data, error } = await createAdminClient()
    .from(AI_OUTLOOKS_TABLE)
    .select(MOVE_COLS)
    .gte('day', addDaysYmd(today, 1 - AI_OUTLOOK_MOVE_DAYS))
    .lte('day', today)
    .order('day', { ascending: true })
    .limit(AI_OUTLOOK_MOVE_DAYS);
  if (error) throw outlookError('움직임 읽기', error);
  return ((data ?? []) as unknown as Db[]).map(moveOf);
}

/** 홈 카드 — 이번 달에 저장된 가장 최근 줄 하나만. 없거나 못 읽으면 null(카드의 다른 줄은 그대로). 예외를 던지지 않음 */
export async function loadOutlookSummary(today: string): Promise<AiOutlookSummary | null> {
  try {
    const { data, error } = await createAdminClient()
      .from(AI_OUTLOOKS_TABLE)
      .select('day,mid,direction,next_mid,text')
      .eq('month', today.slice(0, 7))
      .lte('day', today)
      .order('day', { ascending: false })
      .limit(1);
    if (error) {
      if (!isAiMissingTable(error)) outlookError('홈 예상 읽기', error);
      return null;
    }
    const r = ((data ?? []) as unknown as Db[])[0];
    if (!r) return null;
    return {
      day: str(r.day).slice(0, 10),
      mid: num(r.mid),
      direction: dirOf(r.direction),
      headline: textOf(r.text).headline,
      nextMid: Number(today.slice(8)) >= AI_OUTLOOK_NEXT_FROM_DAY ? numOrNull(r.next_mid) : null,
    };
  } catch {
    console.warn('[ai-outlook] 홈 예상 읽기 실패 code=exception');
    return null;
  }
}

/**
 * 최근 14일 실행이 알려 준 알림 메일. it_ai_auto_runs 는 **읽기만**(쓰는 곳은 autoStore.ts).
 * 자동 받기 표(53번)가 없으면 빈 목록. 그 밖의 실패도 예상을 막을 일은 아니라 로그만 남기고 빈 목록.
 */
export async function readRecentSignals(today: string): Promise<AiSignal[]> {
  const { data, error } = await createAdminClient()
    .from(AI_AUTO_RUNS_TABLE)
    .select('signals')
    .gte('run_day', addDaysYmd(today, -14))
    .order('created_at', { ascending: false })
    .limit(60);
  if (error) {
    if (!isAiMissingTable(error)) outlookError('알림 읽기', error);
    return [];
  }
  return ((data ?? []) as unknown as Db[]).flatMap((r) => (Array.isArray(r.signals) ? r.signals.flatMap(signalOf) : []));
}

/** 저장된 알림 하나 — 사전에 있는 서비스·정해진 종류·날짜 꼴만(그 밖의 글자는 AI 에게 가지 않게 버림) */
function signalOf(v: unknown): AiSignal[] {
  const s = (typeof v === 'object' && v !== null ? v : {}) as Db;
  const key = str(s.vendorKey) || str(s.vendor);
  const type = str(s.type);
  const date = str(s.date);
  if (!Object.hasOwn(AI_SIGNAL_TEXT, type) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  return [{ vendorKey: vendorByKey(key) ? key : 'other', type: type as AiSignalType, date }];
}

// ───────── 쓰기 ─────────

export type OutlookWriting = { text: AiOutlookText; source: 'ai' | 'rule'; lean: AiLean | null; model: string; inTok: number | null; outTok: number | null };

/** DB 가 빈칸을 넣은 뒤 8,192자까지 → 여유 있게 */
const FACTS_MAX = 7_000;

function valuesOf(f: AiForecast, facts: AiOutlookFacts, w: OutlookWriting): Db {
  return {
    month: f.month,
    paid: f.paid,
    low: f.low,
    mid: f.mid,
    high: f.high,
    prev_actual: f.hasPrev ? f.prevActual : null,
    next_low: f.nextLow,
    next_mid: f.nextMid,
    next_high: f.nextHigh,
    direction: f.hasPrev ? f.direction : null,
    facts: JSON.stringify(facts).length <= FACTS_MAX ? facts : { v: facts.v, day: facts.day, cut: true },
    text: w.text,
    text_source: w.source,
    lean: w.lean,
    model: w.model,
    input_tokens: w.inTok,
    output_tokens: w.outTok,
  };
}

/** 오늘 줄 넣기 — 이미 있으면 아무것도 안 하고 null(= 다른 실행이 먼저 만듦) */
export async function insertOutlook(f: AiForecast, facts: AiOutlookFacts, w: OutlookWriting, tries: number): Promise<AiOutlookRow | null> {
  const { data, error } = await createAdminClient()
    .from(AI_OUTLOOKS_TABLE)
    .upsert({ day: f.today, ...valuesOf(f, facts, w), tries }, { onConflict: 'day', ignoreDuplicates: true })
    .select(ROW_COLS);
  if (error) throw outlookError('예상 넣기', error);
  const r = ((data ?? []) as unknown as Db[])[0];
  return r ? rowOf(r) : null;
}

/** AI 를 부르기 전 차지 — tries 가 본 값 그대로일 때만 +1. 다른 창이 먼저면 null */
export async function claimOutlookTry(day: string, seenTries: number): Promise<AiOutlookRow | null> {
  const { data, error } = await createAdminClient().from(AI_OUTLOOKS_TABLE).update({ tries: seenTries + 1 }).eq('day', day).eq('tries', seenTries).select(ROW_COLS);
  if (error) throw outlookError('다시 쓰기 차지', error);
  const r = ((data ?? []) as unknown as Db[])[0];
  return r ? rowOf(r) : null;
}

/** 오늘 줄의 숫자·글을 새것으로 — 내가 차지한 tries 일 때만(그사이 다른 창이 다시 쓰기를 시작했으면 null) */
export async function replaceOutlook(f: AiForecast, facts: AiOutlookFacts, w: OutlookWriting, myTries: number): Promise<AiOutlookRow | null> {
  const { data, error } = await createAdminClient().from(AI_OUTLOOKS_TABLE).update(valuesOf(f, facts, w)).eq('day', f.today).eq('tries', myTries).select(ROW_COLS);
  if (error) throw outlookError('예상 고치기', error);
  const r = ((data ?? []) as unknown as Db[])[0];
  return r ? rowOf(r) : null;
}
