import 'server-only';

/**
 * AI 구독 결제 — 매일 자동 받기의 표 셋(it_ai_auto_runs · it_ai_auto_boxes · it_ai_holds)을 읽고 쓰는 **유일한 곳**.
 * 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §6 · SQL supabase/ai_subscription_schema.sql 블록 A(순서표 53번) 머리 주석 "앱이 지킬 약속".
 * - 오류는 던짐(code 만). **Supabase 오류의 message·details 는 로그·응답에 쓰지 않음**(줄 값이 들어 있음). 표 없음은 store.isAiMissingTable 로.
 * - delete 없음(메일함은 retired_at, 남겨 둠은 state). 메일 주소는 어느 칸에도 없음 — 이름은 정해진 글자만(DB 검사도 '@' 를 거절).
 */
import { AI_AUTO_BOXES, AI_AUTO_COUNT_KEYS, AI_HOLD_REASON_TEXT } from './autoTypes';
import type { AiAutoBox, AiAutoCounts, AiAutoPeriod, AiAutoRun, AiAutoRunBox, AiAutoRunStatus, AiAutoWhy, AiHoldReason, AiHoldReceipt } from './autoTypes';
import type { AiHeldKey } from './autoCopies';
import type { AiHoldPlan } from './autoPolicy';
import { AI_SIGNAL_TEXT } from './outlookTypes';
import type { AiSignal, AiSignalType } from './outlookTypes';
import { AI_AUTO_BOXES_TABLE, AI_AUTO_RUNS_TABLE, AI_HOLDS_TABLE, createAdminClient } from '@/lib/supabase/server';

type PgErr = { code?: string | null } | null | undefined;
type Db = Record<string, unknown>;
const PAGE = 1000;

function storeError(what: string, err: PgErr): Error & { code: string } {
  const code = String(err?.code || 'unknown').slice(0, 12);
  console.warn(`[ai-auto] ${what} 실패 code=${code}`);
  return Object.assign(new Error(`${what}(${code})`), { code });
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const arr = (v: unknown): Db[] => (Array.isArray(v) ? v.filter((x): x is Db => typeof x === 'object' && x !== null && !Array.isArray(x)) : []);
const isBox = (v: unknown): v is AiAutoBox => (AI_AUTO_BOXES as readonly unknown[]).includes(v);

async function readAll(what: string, page: (from: number, to: number) => PromiseLike<{ data: unknown; error: PgErr }>): Promise<Db[]> {
  const out: Db[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw storeError(what, error);
    const rows = (data ?? []) as Db[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

// ───────── 실행 기록 ─────────

const RUN_COLS = 'id,run_day,created_at,mode,status,complete,prompt_version,boxes,missed,counts,code,batch_id';
/** 남겨 둠 까닭별 개수는 counts 안에 `hold_<code>` 로(숫자만 든 객체라 펼쳐 둠) */
const HOLD_PREFIX = 'hold_';
const HOLD_KEYS: ReadonlySet<string> = new Set(Object.keys(AI_HOLD_REASON_TEXT));

export function emptyCounts(): AiAutoCounts {
  return Object.fromEntries(AI_AUTO_COUNT_KEYS.map((k) => [k, 0])) as AiAutoCounts;
}

/** counts → DB 칸(1,000자 안 — 까닭별 개수는 많은 것부터 들어가는 만큼) */
function countCols(c: AiAutoCounts, reasons: readonly { reason: AiHoldReason; count: number }[]): Record<string, number> {
  const out: Record<string, number> = { ...c };
  for (const r of reasons) {
    const next = { ...out, [`${HOLD_PREFIX}by_${r.reason}`]: r.count };
    // DB 는 빈칸을 넣어 조금 더 길게 셈
    if (JSON.stringify(next).length > 850) break;
    Object.assign(out, next);
  }
  return out;
}

function runOf(r: Db): AiAutoRun {
  const c = (typeof r.counts === 'object' && r.counts !== null ? r.counts : {}) as Record<string, unknown>;
  const holdReasons = Object.entries(c)
    .filter(([k]) => k.startsWith(`${HOLD_PREFIX}by_`))
    .map(([k, v]) => ({ reason: k.slice(HOLD_PREFIX.length + 3) as AiHoldReason, count: num(v) }))
    .filter((x) => HOLD_KEYS.has(x.reason))
    .sort((a, b) => b.count - a.count);
  return {
    id: str(r.id),
    day: str(r.run_day).slice(0, 10),
    createdAt: str(r.created_at),
    mode: r.mode === 'on' ? 'on' : 'test',
    status: str(r.status) as AiAutoRunStatus,
    complete: r.complete === true,
    promptVersion: typeof r.prompt_version === 'number' ? r.prompt_version : null,
    boxes: arr(r.boxes).flatMap((b): AiAutoRunBox[] =>
      isBox(b.box)
        ? [{
            box: b.box,
            done: b.done === true,
            listed: typeof b.listed === 'number' ? b.listed : null,
            why: str(b.why) as AiAutoWhy,
            periods: arr(b.periods).map((p): AiAutoPeriod => ({ from: str(p.from), to: str(p.to) })),
          }]
        : [],
    ),
    missed: num(r.missed),
    counts: Object.fromEntries(AI_AUTO_COUNT_KEYS.map((k) => [k, num(c[k])])) as AiAutoCounts,
    holdReasons,
    code: str(r.code),
    batchId: strOrNull(r.batch_id),
  };
}

/** 실행 기록 — since(한국 날짜) 뒤의 것 전부, 새것부터 */
export async function listRuns(since: string): Promise<AiAutoRun[]> {
  const sb = createAdminClient();
  const rows = await readAll('실행 기록 읽기', (a, b) =>
    sb.from(AI_AUTO_RUNS_TABLE).select(RUN_COLS).gte('run_day', since).order('created_at', { ascending: false }).order('id').range(a, b),
  );
  return rows.map(runOf);
}

/** 그 모드로 마지막에 끝난 실행 한 번(아무리 오래전이어도). 없으면 null */
export async function readLastFinished(mode: 'test' | 'on'): Promise<AiAutoRun | null> {
  const { data, error } = await createAdminClient()
    .from(AI_AUTO_RUNS_TABLE)
    .select(RUN_COLS)
    .eq('mode', mode)
    .in('status', ['saved', 'held_all'])
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) throw storeError('마지막 실행 읽기', error);
  const hit = ((data ?? []) as unknown as Db[])[0];
  return hit ? runOf(hit) : null;
}

/** 오늘 몇 번 돌았나(실패·시험 포함) */
export async function countRunsOn(day: string): Promise<number> {
  const { count, error } = await createAdminClient().from(AI_AUTO_RUNS_TABLE).select('id', { count: 'exact', head: true }).eq('run_day', day);
  if (error) throw storeError('오늘 실행 세기', error);
  return count ?? 0;
}

/** 실행 기록 한 줄을 먼저 넣음 — 보통 'running'(끝나면 finishRun). 글을 못 읽은 실행은 처음부터 'failed' */
export async function insertRun(input: {
  day: string;
  mode: 'test' | 'on';
  status: 'running' | 'failed';
  promptVersion?: number | null;
  boxes?: readonly AiAutoRunBox[];
  missed?: number;
  signals?: readonly AiSignal[];
  code?: string;
  /**
   * 어사이드 브라우저의 IT 웹앱 로그인 끝(ISO) — 멈춤 카톡 알림의 "전날 예고" 재료(설계 docs/tasks/2026-12-30-ai-auto-stop-kakao.md §4 C-②).
   * 안 주거나 null 이면 칸을 아예 안 보냄(예전 insert 와 글자까지 같음). 칸이 아직 없으면(순서표 74번 전) 그 칸만 빼고 한 번 다시 — **매일 받기를 멈추지 않음**.
   */
  sessionUntil?: string | null;
}): Promise<string> {
  const row: Db = {
    run_day: input.day,
    mode: input.mode,
    status: input.status,
    prompt_version: input.promptVersion ?? null,
    boxes: input.boxes ?? [],
    missed: input.missed ?? 0,
    signals: input.signals ?? [], // AiSignal 모양 그대로 {vendorKey, date, type}
    code: codeText(input.code),
  };
  const until = sessionUntilText(input.sessionUntil);
  const send = (cols: Db) => createAdminClient().from(AI_AUTO_RUNS_TABLE).insert(cols).select('id').single();
  let { data, error } = await send(until ? { ...row, session_until: until } : row);
  if (error && until && isMissingSessionUntil(error)) {
    // 칸 없음(42703/PGRST204 + 칸 이름) — 그 칸만 빼고 딱 한 번 다시
    console.warn(`[ai-auto] 실행 기록 넣기 code=no_session_until_column`);
    ({ data, error } = await send(row));
  }
  if (error) throw storeError('실행 기록 넣기', error);
  return str((data as unknown as Db).id);
}

/** ISO 시각만(못 읽으면 null — 그 칸을 안 보냄) */
function sessionUntilText(v: string | null | undefined): string | null {
  if (typeof v !== 'string' || v.length > 40) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/**
 * session_until 칸이 아직 없음(순서표 74번 전) — 코드 42703(Postgres)·PGRST204(PostgREST 스키마 캐시) **이고** 오류 글에 그 칸 이름이 낱말로 있을 때만.
 * 오류 글은 판정에만 쓰고 로그·응답에 싣지 않음.
 */
function isMissingSessionUntil(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  const code = err?.code;
  return (code === '42703' || code === 'PGRST204') && /\bsession_until\b/.test(String(err?.message ?? ''));
}

/**
 * 가장 최근에 적힌 어사이드 로그인 끝 시각(ISO) — 저장('on') 실행 중 값이 있는 최신 한 줄. 없으면 null.
 * 칸이 아직 없으면(순서표 74번 전) null(던지지 않음). 그 밖 DB 오류는 던짐(code 만).
 */
export async function readLatestSessionUntil(): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from(AI_AUTO_RUNS_TABLE)
    .select('session_until')
    .eq('mode', 'on')
    .not('session_until', 'is', null)
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) {
    if (isMissingSessionUntil(error)) return null;
    throw storeError('로그인 끝 시각 읽기', error);
  }
  const hit = ((data ?? []) as unknown as Db[])[0];
  return hit ? strOrNull(hit.session_until) : null;
}

const codeText = (code: string | undefined) => String(code ?? '').replace(/[^A-Za-z0-9_.:-]/g, '').slice(0, 60);

/** 실행 기록 마무리 — status 와 complete 를 같은 update 에서(DB 검사). 0줄이면 오류 */
export async function finishRun(
  id: string,
  input: {
    status: Exclude<AiAutoRunStatus, 'running'>;
    complete: boolean;
    counts: AiAutoCounts;
    holdReasons: readonly { reason: AiHoldReason; count: number }[];
    batchId?: string | null;
    code?: string;
  },
): Promise<void> {
  const { data, error } = await createAdminClient()
    .from(AI_AUTO_RUNS_TABLE)
    .update({
      status: input.status,
      complete: input.complete && input.status !== 'failed',
      counts: countCols(input.counts, input.holdReasons),
      batch_id: input.batchId ?? null,
      code: codeText(input.code),
    })
    .eq('id', id)
    .select('id');
  if (error) throw storeError('실행 기록 마무리', error);
  if ((data ?? []).length === 0) throw storeError('실행 기록 마무리', { code: 'no_row' });
}

/**
 * 알림 메일(사용량 경고·결제 실패 …) — 최근 실행들이 남긴 것, 같은 것은 한 번(며칠 겹쳐 읽으므로). 날짜가 since 이후인 것만.
 * 시험 실행이 본 것도 들어감(알림 메일은 실제로 온 것). 화면 알림용 — 예상은 outlookStore.readRecentSignals(못 읽으면 빈 목록)를 씀. 여기는 던짐.
 */
export async function readSignalsSince(since: string): Promise<AiSignal[]> {
  const sb = createAdminClient();
  const rows = await readAll('알림 메일 읽기', (a, b) =>
    sb.from(AI_AUTO_RUNS_TABLE).select('id,signals').gte('run_day', since).order('created_at', { ascending: false }).order('id').range(a, b),
  );
  const out = new Map<string, AiSignal>();
  for (const r of rows) {
    for (const s of arr(r.signals)) {
      const x: AiSignal = { vendorKey: str(s.vendorKey), date: str(s.date), type: str(s.type) as AiSignalType };
      if (x.vendorKey && x.date >= since && Object.hasOwn(AI_SIGNAL_TEXT, x.type)) out.set(`${x.vendorKey}|${x.date}|${x.type}`, x);
    }
  }
  return [...out.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}

// ───────── 아는 메일함 ─────────

export type AiBoxRow = { box: AiAutoBox; alias: string; retired: boolean; updatedAt: string };
const boxOf = (r: Db): AiBoxRow => ({ box: r.box as AiAutoBox, alias: str(r.alias), retired: strOrNull(r.retired_at) !== null, updatedAt: str(r.updated_at) });

export async function listBoxes(): Promise<AiBoxRow[]> {
  const { data, error } = await createAdminClient().from(AI_AUTO_BOXES_TABLE).select('box,alias,retired_at,updated_at').limit(100);
  if (error) throw storeError('메일함 읽기', error);
  return ((data ?? []) as unknown as Db[]).filter((r) => isBox(r.box)).map(boxOf);
}

/** 나온 메일함 적어 두기(있으면 그대로 — 별명·[이제 안 봄]을 안 건드림) */
export async function addBoxes(boxes: readonly AiAutoBox[]): Promise<void> {
  if (boxes.length === 0) return;
  const { error } = await createAdminClient()
    .from(AI_AUTO_BOXES_TABLE)
    .upsert(boxes.map((box) => ({ box })), { onConflict: 'box', ignoreDuplicates: true });
  if (error) throw storeError('메일함 적기', error);
}

/** 별명·[이제 안 봄] — 본 뒤로 안 바뀌었을 때만. 아직 줄이 없던 메일함(expected '')은 새로 넣음. null = 그 사이 누가 바꿈 */
export async function saveBox(box: AiAutoBox, expectedUpdatedAt: string, patch: { alias?: string; retired?: boolean }): Promise<AiBoxRow | null> {
  const cols: Db = {};
  if (patch.alias !== undefined) cols.alias = patch.alias;
  if (patch.retired !== undefined) cols.retired_at = patch.retired ? new Date().toISOString() : null;
  const table = () => createAdminClient().from(AI_AUTO_BOXES_TABLE);
  const { data, error } = expectedUpdatedAt
    ? await table().update(cols).eq('box', box).eq('updated_at', expectedUpdatedAt).select('box,alias,retired_at,updated_at')
    : await table().insert({ box, ...cols }).select('box,alias,retired_at,updated_at');
  if (error) {
    if (!expectedUpdatedAt && error.code === '23505') return null;
    throw storeError('메일함 고치기', error);
  }
  const hit = ((data ?? []) as unknown as Db[])[0];
  return hit ? boxOf(hit) : null;
}

// ───────── 남겨 둠 ─────────

export type AiHoldRow = {
  id: string;
  kind: 'new' | 'changed';
  receipt: AiHoldReceipt;
  receiptId: string | null;
  reasons: AiHoldReason[];
  state: 'open' | 'added' | 'dropped';
  createdAt: string;
  updatedAt: string;
};
const HOLD_COLS = 'id,kind,receipt,receipt_id,reasons,state,created_at,updated_at';
function holdOf(r: Db): AiHoldRow {
  return {
    id: str(r.id),
    kind: r.kind === 'changed' ? 'changed' : 'new',
    receipt: r.receipt as AiHoldReceipt,
    receiptId: strOrNull(r.receipt_id),
    reasons: (Array.isArray(r.reasons) ? r.reasons : []).filter((c): c is AiHoldReason => HOLD_KEYS.has(String(c))),
    state: str(r.state) as AiHoldRow['state'],
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
  };
}

/**
 * 또 온 줄을 알아보는 열쇠 — 아직·버림 전부 + [넣기]를 누른 뒤 멈춘 것(새 줄인데 영수증이 안 생김).
 * 넣기가 끝난 것은 뺌: 저장된 영수증이 대신 '같음'으로 잡음.
 */
export async function readHeldKeys(): Promise<AiHeldKey[]> {
  const sb = createAdminClient();
  const rows = await readAll('남겨 둠 열쇠 읽기', (a, b) => sb.from(AI_HOLDS_TABLE).select('id,hold_key,state,receipt_id').order('id').range(a, b));
  return rows.filter((r) => r.state !== 'added' || !r.receipt_id).map((r) => ({ id: str(r.id), holdKey: str(r.hold_key) }));
}

/** 사람이 정해야 할 수 — 아직 안 정한 것 + [넣기]를 누른 뒤 멈춘 것(listHolds 와 같은 조건) */
export async function countOpenHolds(): Promise<number> {
  const table = () => createAdminClient().from(AI_HOLDS_TABLE).select('id', { count: 'exact', head: true });
  const [open, stuck] = await Promise.all([table().eq('state', 'open'), table().eq('state', 'added').eq('kind', 'new').is('receipt_id', null)]);
  if (open.error) throw storeError('남겨 둠 세기', open.error);
  if (stuck.error) throw storeError('남겨 둠 세기', stuck.error);
  return (open.count ?? 0) + (stuck.count ?? 0);
}

/** 아직 안 정한 것(새것부터 200개) + [넣기]를 누른 뒤 저장하다 멈춘 것 */
export async function listHolds(): Promise<AiHoldRow[]> {
  const sb = createAdminClient();
  const [open, stuck] = await Promise.all([
    sb.from(AI_HOLDS_TABLE).select(HOLD_COLS).eq('state', 'open').order('created_at', { ascending: false }).order('id').limit(200),
    sb.from(AI_HOLDS_TABLE).select(HOLD_COLS).eq('state', 'added').eq('kind', 'new').is('receipt_id', null).limit(50),
  ]);
  if (open.error) throw storeError('남겨 둠 읽기', open.error);
  if (stuck.error) throw storeError('남겨 둠 읽기', stuck.error);
  return [...((stuck.data ?? []) as unknown as Db[]), ...((open.data ?? []) as unknown as Db[])].map(holdOf);
}

export async function readHold(id: string): Promise<AiHoldRow | null> {
  const { data, error } = await createAdminClient().from(AI_HOLDS_TABLE).select(HOLD_COLS).eq('id', id).maybeSingle();
  if (error) throw storeError('남겨 둠 한 줄 읽기', error);
  return data ? holdOf(data as unknown as Db) : null;
}

/** 한 번에 넣는 줄 수 — 실패하면 그 묶음만 한 줄씩 다시(한 줄이 검사에 걸려도 나머지는 남게) */
const HOLD_CHUNK = 50;

/** 남겨 둠 넣기 — 이미 있는 열쇠는 건너뜀(버린 줄이 안 되살아남). lost = 끝내 못 적은 줄 수 */
export async function insertHolds(plans: readonly AiHoldPlan[], runId: string): Promise<{ added: number; lost: number }> {
  const send = (list: readonly AiHoldPlan[]) =>
    createAdminClient()
      .from(AI_HOLDS_TABLE)
      .upsert(
        list.map((p) => ({ hold_key: p.holdKey, kind: p.kind, receipt: p.receipt, receipt_id: p.receiptId, reasons: p.reasons, run_id: runId })),
        { onConflict: 'hold_key', ignoreDuplicates: true },
      )
      .select('id');
  let added = 0;
  let lost = 0;
  for (let i = 0; i < plans.length; i += HOLD_CHUNK) {
    const chunk = plans.slice(i, i + HOLD_CHUNK);
    const all = await send(chunk);
    if (!all.error) {
      added += (all.data ?? []).length;
      continue;
    }
    storeError('남겨 둠 넣기', all.error);
    for (const one of chunk) {
      const r = await send([one]);
      if (r.error) lost++;
      else added += (r.data ?? []).length;
    }
  }
  return { added, lost };
}

/**
 * 남겨 둠 정하기 — 내가 본 그대로일 때만(updated_at). state 와 decided_at 은 같은 update 에서(DB 검사).
 * 새 줄 [넣기]는 먼저 이것으로 차지하고(added) 영수증을 넣은 뒤 linkHold — 두 사람이 같이 눌러도 한 번만 들어감. null = 그 사이 누가 정함
 */
export async function decideHold(id: string, expectedUpdatedAt: string, state: 'open' | 'added' | 'dropped', by: string): Promise<AiHoldRow | null> {
  const { data, error } = await createAdminClient()
    .from(AI_HOLDS_TABLE)
    .update({ state, decided_at: state === 'open' ? null : new Date().toISOString(), decided_by: state === 'open' ? '' : [...by].slice(0, 50).join('') })
    .eq('id', id)
    .eq('updated_at', expectedUpdatedAt)
    .select(HOLD_COLS);
  if (error) throw storeError('남겨 둠 정하기', error);
  const hit = ((data ?? []) as unknown as Db[])[0];
  return hit ? holdOf(hit) : null;
}

/** [넣기]로 생긴 영수증을 이어 둠 */
export async function linkHold(id: string, receiptId: string): Promise<void> {
  const { error } = await createAdminClient().from(AI_HOLDS_TABLE).update({ receipt_id: receiptId }).eq('id', id).eq('state', 'added');
  if (error) throw storeError('남겨 둠 잇기', error);
}
