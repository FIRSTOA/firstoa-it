import 'server-only';
import { createHash } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { createAdminClient, isSupabaseConfigured, ITAS_AI_RUNS_TABLE, ITAS_TICKETS_TABLE, ITAS_WORK_TABLE } from '@/lib/supabase/server';
import {
  ITAS_AI_CASES_MAX,
  ITAS_AI_DAILY_LIMIT,
  ITAS_AI_EFFORT,
  ITAS_AI_ENABLED,
  ITAS_AI_INFLIGHT_STALE_MS,
  ITAS_AI_MAX_TOKENS,
  ITAS_AI_MODEL,
  ITAS_AI_PER_TICKET_DAILY,
  ITAS_AI_TIMEOUT_MS,
} from './aiConfig';
import {
  buildGuideOutput,
  GUIDE_JSON_SCHEMA,
  readStoredGuide,
  validateGuide,
  type GuideCase,
  type ItasGuide,
  type ItasGuideFailCode,
  type ItasGuideRunResult,
  type ItasGuideState,
  type ItasGuideUsage,
  type ItasGuideView,
} from './aiGuide';
import { areaOf, buildGuidePrompt, redactWordsFrom, ticketFpSource, type GuidePromptCase } from './aiPrompt';
import { loadItasSimilar } from './similarQuery';

export type { ItasGuideFailCode, ItasGuideRunResult, ItasGuideState, ItasGuideUsage, ItasGuideView };

/*
 * ITAS 🤖 AI 안내 — Anthropic 부르기 한 길(server-only). 설계 docs/tasks/2026-12-11-itas-ai-guide-photos.md §4-2 · N4~N14 · QA1·QA5.
 *  - **`@anthropic-ai/sdk` import 는 저장소 전체에서 이 파일 하나**, ITAS 에서 ANTHROPIC_API_KEY 읽기도 여기만(N10). lib/ocr.ts·priceSearch.ts 는 그대로.
 *  - 부르는 곳 = route POST /api/itas/ai(runItasGuide — 서버 액션 아님: 한 화면의 액션은 차례로 돌아 20~60초 동안 [저장]이 멈춤, N14) 뿐.
 *    저장된 안내 읽기(readItasGuide)는 AI 호출 0 — 상세 열기·받기·저장·폴링·목록·홈에 AI 를 붙이지 말 것(N4).
 *  - 한도(N13): 부르기 **전에** it_itas_ai_runs 에 한 줄 → 오늘(한국 0시~) 줄 수(limit_day·limit_ticket 줄 뺌, abandoned·실패도 셈) > 30 이면 limit_day,
 *    이 접수 오늘 > 5 면 limit_ticket. 한 접수에 진행 중 하나(부분 유일 색인 it_itas_ai_runs_inflight_uq — 둘째는 busy, 줄 안 남김), 3분 넘은 진행 중 줄은 abandoned.
 *  - 결과는 validateGuide 통과한 것만 저장(N12). 끝내기는 .is('ok', null) 조건부 — 그 사이 abandoned 가 됐으면 결과는 돌려주되 note 'not_saved'.
 *  - 로그 = `[itas-ai] code=… ms=… in=… out=… model=…`(+ 오류면 http=상태 또는 pg=코드) 한 줄 — 고객 글·프롬프트·AI 응답 글·응답 본문 없음.
 *  - 업체명·성함·주소·자산번호·시리얼은 가리기 목록으로만 쓰고 이 파일 밖으로 안 나감(프롬프트 칸은 aiPrompt.ts 가 고정).
 */

const KIND = 'guide';
const INFLIGHT_INDEX = 'it_itas_ai_runs_inflight_uq';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NAME_MAX = 20;
/** 한도 셈에서 빼는 줄(한도로 거절돼 AI 를 안 부른 줄) — PostgREST not.in */
const NOT_COUNTED = '(limit_day,limit_ticket)';

type Supa = ReturnType<typeof createAdminClient>;
type DbError = { code?: string | null; message?: string | null } | null | undefined;

class AiDbError extends Error {
  constructor(readonly pgCode: string) {
    super('itas-ai-db');
  }
}
function check(error: DbError): void {
  if (error) throw new AiDbError(String(error.code ?? '?').slice(0, 12));
}
const isNoTable = (code: string): boolean => code === '42P01' || code === 'PGRST205';

const MSG: Record<ItasGuideFailCode, string> = {
  off: 'AI 안내를 지금 쓸 수 없어요(설정)',
  no_table: 'AI 안내 표가 아직 없어요 — 순서표 40번 SQL 먼저',
  not_found: '접수를 찾을 수 없어요',
  merged: '같은 접수로 합쳐졌어요 — 남은 접수에서 다시 해 주세요',
  no_name: '이름을 먼저 적어 주세요',
  limit_day: `오늘 AI 안내를 ${ITAS_AI_DAILY_LIMIT}번 다 썼어요(내일 다시 돼요)`,
  limit_ticket: `이 접수는 오늘 ${ITAS_AI_PER_TICKET_DAILY}번 다 만들었어요`,
  busy: '다른 사람이 이 접수 안내를 지금 만들고 있어요 — 잠시 뒤 🔄',
  timeout: `AI 가 ${Math.round(ITAS_AI_TIMEOUT_MS / 1000)}초 안에 답하지 않았어요 — 잠시 뒤 다시`,
  overloaded: 'AI 가 붐벼요 — 잠시 뒤 다시',
  refusal: 'AI 가 이 접수엔 답하지 않았어요 — 비슷한 지난 접수를 참고해 주세요',
  too_long: 'AI 답 모양이 이상해요 — 다시 만들기',
  bad_json: 'AI 답 모양이 이상해요 — 다시 만들기',
  bad_shape: 'AI 답 모양이 이상해요 — 다시 만들기',
  api_error: 'AI 안내를 못 만들었어요(오류 api_error)',
  db_error: 'AI 안내를 못 만들었어요(오류 db_error)',
};
function fail(code: ItasGuideFailCode, error: string = MSG[code]): Extract<ItasGuideRunResult, { ok: false }> {
  return { ok: false, code, error };
}

function apiKey(): string {
  return (process.env.ANTHROPIC_API_KEY ?? '').trim();
}
/** 스위치 + 키 — 화면 단추 보이기(enabled)와 부르기 전 확인이 같은 판정 */
function aiReady(): boolean {
  return ITAS_AI_ENABLED && apiKey() !== '';
}
function parseId(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  return UUID_RE.test(s) ? s : null;
}
function cleanName(v: unknown): string {
  return (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
}
const lenOf = (s: string): number => Array.from(s).length;
function sha256(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex');
}
/** 한국 오늘 0시(ISO, UTC 표기) — 서버 로컬 시간대 무관 */
function kstMidnightIso(ms: number): string {
  const ymd = new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);
  return new Date(`${ymd}T00:00:00+09:00`).toISOString();
}
/** DB 검사 ^[a-z0-9.\-]{0,80}$ 에 맞춤 */
function cleanModel(v: unknown): string {
  return (typeof v === 'string' ? v : '').toLowerCase().replace(/[^a-z0-9.-]/g, '-').slice(0, 80);
}
const tokenCount = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);

async function followMerged(sb: Supa, mergedInto: string): Promise<string> {
  let cur = mergedInto;
  for (let i = 0; i < 4; i += 1) {
    const { data, error } = await sb.from(ITAS_TICKETS_TABLE).select('merged_into').eq('id', cur).maybeSingle();
    check(error);
    const next = (data as { merged_into: string | null } | null)?.merged_into ?? null;
    if (!next) return cur;
    cur = next;
  }
  return cur;
}

/** 오늘(한국) 셈 — 하루 전부(kind 합)·이 접수(kind 합). 줄을 안 가져옴(count head) */
async function countUsage(sb: Supa, ticketId: string): Promise<ItasGuideUsage> {
  const since = kstMidnightIso(Date.now());
  const [day, one] = await Promise.all([
    sb.from(ITAS_AI_RUNS_TABLE).select('id', { count: 'exact', head: true }).gte('at', since).not('error_code', 'in', NOT_COUNTED),
    sb
      .from(ITAS_AI_RUNS_TABLE)
      .select('id', { count: 'exact', head: true })
      .eq('ticket_id', ticketId)
      .gte('at', since)
      .not('error_code', 'in', NOT_COUNTED),
  ]);
  check(day.error);
  check(one.error);
  if (day.count === null || one.count === null) {
    // 줄 수만 묻는 HEAD 요청은 표가 없을 때도 오류 코드 없이 count null 만 줌(배포 화면 실측 12-11 — SQL 40번 전) →
    // 보통 읽기 한 번으로 진짜 원인(42P01/PGRST205 = "SQL 40번 먼저")을 받아 냄
    const probe = await sb.from(ITAS_AI_RUNS_TABLE).select('id').limit(1);
    check(probe.error);
    throw new AiDbError('no_count');
  }
  return { today: day.count, dayLimit: ITAS_AI_DAILY_LIMIT, ticketToday: one.count, ticketLimit: ITAS_AI_PER_TICKET_DAILY };
}

// ───────── 읽기(AI 호출 0) ─────────

type StoredRow = { id: number | string; at: string; by: string | null; model: string | null; ticket_fp: string | null; output: unknown; done_at: string | null };

/** 상세 AI 상자가 열 때 1번 — 저장된 최근 성공 1건 + 오늘 셈 + 진행 중 여부(N4·N5·N17) */
export async function readItasGuide(ticketId: string): Promise<ItasGuideState> {
  if (!isSupabaseConfigured()) return { ok: false, code: 'no_table', error: MSG.no_table };
  const id = parseId(ticketId);
  if (!id) return { ok: false, code: 'not_found', error: MSG.not_found };
  try {
    const sb = createAdminClient();
    const staleIso = new Date(Date.now() - ITAS_AI_INFLIGHT_STALE_MS).toISOString();
    const [tk, latest, running, usage] = await Promise.all([
      sb.from(ITAS_TICKETS_TABLE).select('id, title, symptom, item, model').eq('id', id).maybeSingle(),
      sb
        .from(ITAS_AI_RUNS_TABLE)
        .select('id, at, by, model, ticket_fp, output, done_at')
        .eq('ticket_id', id)
        .eq('kind', KIND)
        .eq('ok', true)
        .order('at', { ascending: false })
        .limit(1),
      sb.from(ITAS_AI_RUNS_TABLE).select('id', { count: 'exact', head: true }).eq('ticket_id', id).eq('kind', KIND).is('ok', null).gte('at', staleIso),
      countUsage(sb, id),
    ]);
    check(tk.error);
    if (!tk.data) return { ok: false, code: 'not_found', error: MSG.not_found };
    check(latest.error);
    check(running.error);
    const t = tk.data as { title: string | null; symptom: string | null; item: string | null; model: string | null };
    const fp = sha256(ticketFpSource({ title: t.title ?? '', symptom: t.symptom ?? '', item: t.item ?? '', model: t.model ?? '' }));
    const row = ((latest.data ?? []) as StoredRow[])[0];
    let view: ItasGuideView | null = null;
    if (row) {
      const guide = readStoredGuide(row.output);
      if (guide) {
        view = {
          runId: Number(row.id),
          at: row.done_at ?? row.at,
          by: row.by ?? '',
          model: row.model ?? '',
          guide,
          stale: Boolean(row.ticket_fp) && row.ticket_fp !== fp,
        };
      }
    }
    return { ok: true, enabled: aiReady(), latest: view, usage, running: (running.count ?? 0) > 0 };
  } catch (err) {
    const code = err instanceof AiDbError ? err.pgCode : 'exception';
    if (isNoTable(code)) return { ok: false, code: 'no_table', error: MSG.no_table };
    console.warn(`[itas-ai] code=read_db_error pg=${code}`);
    return { ok: false, code: 'db_error', error: `AI 안내를 못 읽었어요(오류 ${code}) — 🔄 로 다시 해 보세요` };
  }
}

// ───────── 부르기 ─────────

type TicketRow = {
  id: string;
  title: string | null;
  symptom: string | null;
  item: string | null;
  model: string | null;
  paid: string | null;
  lease_no: string | null;
  region: string | null;
  vendor: string | null;
  asset_no: string | null;
  serial: string | null;
  receiver_name: string | null;
  address: string | null;
  merged_into: string | null;
};
// 위 다섯(vendor·asset_no·serial·receiver_name·address)은 가리기 목록으로만 — 프롬프트 칸이 아님
const TICKET_COLS = 'id, title, symptom, item, model, paid, lease_no, region, vendor, asset_no, serial, receiver_name, address, merged_into';

/** 로그 한 줄 재료(글 없음) */
type Trace = { ms: number | null; inTok: number | null; outTok: number | null; model: string; extra: string };

type RunPatch = {
  ok: boolean;
  error_code: string;
  done_at: string;
  output?: ItasGuide;
  model?: string;
  in_tokens?: number | null;
  out_tokens?: number | null;
  ms?: number | null;
};
/** 내 줄 끝내기 — .is('ok', null) 조건부(그 사이 abandoned 가 됐으면 0줄 → 'not_saved'). 예외 안 던짐 */
async function finishRun(sb: Supa, rowId: number, patch: Omit<RunPatch, 'done_at'>): Promise<'saved' | 'not_saved'> {
  try {
    const { data, error } = await sb
      .from(ITAS_AI_RUNS_TABLE)
      .update({ ...patch, done_at: new Date().toISOString() })
      .eq('id', rowId)
      .is('ok', null)
      .select('id');
    if (error) {
      console.warn(`[itas-ai] code=finish_db_error pg=${String(error.code ?? '?').slice(0, 12)}`);
      return 'not_saved';
    }
    return (data ?? []).length > 0 ? 'saved' : 'not_saved';
  } catch {
    console.warn('[itas-ai] code=finish_exception');
    return 'not_saved';
  }
}

type ModelReply =
  | { kind: 'ok'; text: string; stop: string | null; model: string; inTok: number | null; outTok: number | null }
  | { kind: 'err'; code: ItasGuideFailCode; http: number | null };

/** SDK 오류 → code(문구 비교 없음 — 타입 클래스로) */
function sdkFailCode(err: unknown): { code: ItasGuideFailCode; http: number | null } {
  if (err instanceof Anthropic.APIConnectionTimeoutError) return { code: 'timeout', http: null };
  if (err instanceof Anthropic.APIConnectionError) return { code: 'api_error', http: null };
  if (err instanceof Anthropic.RateLimitError) return { code: 'overloaded', http: 429 };
  if (err instanceof Anthropic.OverloadedError) return { code: 'overloaded', http: 529 };
  if (err instanceof Anthropic.InternalServerError && err.type === 'overloaded_error') {
    return { code: 'overloaded', http: typeof err.status === 'number' ? err.status : null };
  }
  if (err instanceof Anthropic.APIError) {
    const http = typeof err.status === 'number' ? err.status : null;
    return { code: http === 529 ? 'overloaded' : 'api_error', http };
  }
  return { code: 'api_error', http: null };
}

/** Anthropic 한 번(N11 그대로 — thinking·temperature·top_p·미리 채우기 없음, 자동 재시도 0) */
async function callModel(system: string, user: string): Promise<ModelReply> {
  try {
    const client = new Anthropic({ apiKey: apiKey() });
    const msg = await client.beta.messages.create(
      {
        model: ITAS_AI_MODEL,
        max_tokens: ITAS_AI_MAX_TOKENS,
        system,
        messages: [{ role: 'user', content: user }],
        output_config: { effort: ITAS_AI_EFFORT, format: { type: 'json_schema', schema: GUIDE_JSON_SCHEMA } },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      },
      { timeout: ITAS_AI_TIMEOUT_MS, maxRetries: 0 },
    );
    // 글 블록만 이어 붙임(생각·fallback 등 다른 블록은 건너뜀)
    const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    return {
      kind: 'ok',
      text,
      stop: msg.stop_reason ?? null,
      model: cleanModel(msg.model),
      inTok: tokenCount(msg.usage?.input_tokens),
      outTok: tokenCount(msg.usage?.output_tokens),
    };
  } catch (err) {
    const f = sdkFailCode(err);
    return { kind: 'err', code: f.code, http: f.http };
  }
}

/**
 * [🤖 AI 안내 받기]·[🔄 다시 만들기] 한 번(route 만 부름). 예외를 던지지 않음.
 * 순서(§4-2): 스위치·키·이름 → 접수(merged 면 redirectTo) → 처리 줄 → 비슷한 지난 접수(처리내용 있는 것 8) → 프롬프트·지문
 * → abandoned 정리·내 줄 넣기(busy)·한도 → SDK → 판정·검사 → 내 줄 끝내기 → 로그 한 줄.
 */
export async function runItasGuide(ticketId: string, by: string): Promise<ItasGuideRunResult> {
  const tr: Trace = { ms: null, inTok: null, outTok: null, model: '', extra: '' };
  let res: ItasGuideRunResult;
  try {
    res = await runGuide(ticketId, by, tr);
  } catch (err) {
    const code = err instanceof AiDbError ? err.pgCode : 'exception';
    tr.extra += ` pg=${code}`;
    res = isNoTable(code) ? fail('no_table') : fail('db_error', `AI 안내를 못 만들었어요(오류 ${code})`);
  }
  if (res.ok && res.notes.includes('not_saved')) tr.extra += ' note=not_saved';
  const line = `[itas-ai] code=${res.ok ? 'ok' : res.code} ms=${tr.ms ?? '-'} in=${tr.inTok ?? '-'} out=${tr.outTok ?? '-'} model=${tr.model || '-'}${tr.extra}`;
  if (res.ok) console.info(line);
  else console.warn(line);
  return res;
}

async function runGuide(ticketIdRaw: string, byRaw: string, tr: Trace): Promise<ItasGuideRunResult> {
  // 1. 스위치·키·Supabase · 이름
  if (!aiReady() || !isSupabaseConfigured()) return fail('off');
  const by = cleanName(byRaw);
  if (lenOf(by) < 1 || lenOf(by) > NAME_MAX) return fail('no_name');
  const id = parseId(ticketIdRaw);
  if (!id) return fail('not_found');
  const sb = createAdminClient();

  // 2. 접수(프롬프트 칸 + 가리기 목록 칸)
  const tk = await sb.from(ITAS_TICKETS_TABLE).select(TICKET_COLS).eq('id', id).maybeSingle();
  check(tk.error);
  if (!tk.data) return fail('not_found');
  const t = tk.data as TicketRow;
  if (t.merged_into) return { ...fail('merged'), redirectTo: `/itas/${await followMerged(sb, t.merged_into)}` };

  // 3. 처리 줄(저장된 값)
  const wk = await sb.from(ITAS_WORK_TABLE).select('handled, result').eq('ticket_id', id).maybeSingle();
  check(wk.error);
  const work = (wk.data ?? null) as { handled: string | null; result: string | null } | null;

  // 4. 비슷한 지난 접수 — 처리내용 있는 것만 앞에서 8개, 번호 1~8(번호 ↔ 접수 id 는 cases 로만 저장)
  const sim = await loadItasSimilar(id, { max: 12 });
  if (!sim.ok) {
    tr.extra += ` similar=${sim.code}`;
    return sim.code === 'not_found' ? fail('not_found') : fail('db_error', '비슷한 지난 접수를 못 읽어 AI 안내를 만들지 않았어요 — 잠시 뒤 다시');
  }
  const hits = sim.symptom.filter((h) => h.handled.trim() !== '').slice(0, ITAS_AI_CASES_MAX);
  const promptCases: GuidePromptCase[] = hits.map((h, i) => ({
    n: i + 1,
    item: h.item,
    model: h.model,
    text: `${h.title} ${h.summary}`.trim(),
    result: h.result,
    handled: h.handled,
  }));
  const cases: GuideCase[] = hits.map((h, i) => ({ n: i + 1, ticketId: h.id, date: h.date, result: h.result }));
  const redact = redactWordsFrom(
    [t.asset_no ?? '', t.serial ?? '', ...hits.flatMap((h) => [h.assetNo, h.serial])],
    [t.vendor ?? '', t.address ?? '', t.receiver_name ?? '', ...hits.map((h) => h.vendor)],
  );

  // 5. 프롬프트·지문(글은 저장 안 함)
  const prompt = buildGuidePrompt(
    {
      title: t.title ?? '',
      symptom: t.symptom ?? '',
      item: t.item ?? '',
      model: t.model ?? '',
      paid: t.paid ?? '',
      rental: (t.lease_no ?? '').trim() !== '',
      area: areaOf(t.region ?? ''),
      handledNow: work?.handled ?? '',
      resultNow: work?.result ?? '',
    },
    promptCases,
    redact,
  );
  const inputFp = sha256(`${prompt.system}\n${prompt.user}`);
  const ticketFp = sha256(ticketFpSource({ title: t.title ?? '', symptom: t.symptom ?? '', item: t.item ?? '', model: t.model ?? '' }));

  // 6. 차지·한도 — 3분 넘은 진행 중 줄 abandoned → 내 줄 → 셈
  const nowMs = Date.now();
  const ab = await sb
    .from(ITAS_AI_RUNS_TABLE)
    .update({ ok: false, error_code: 'abandoned', done_at: new Date(nowMs).toISOString() })
    .eq('ticket_id', id)
    .eq('kind', KIND)
    .is('ok', null)
    .lt('at', new Date(nowMs - ITAS_AI_INFLIGHT_STALE_MS).toISOString());
  check(ab.error);
  const ins = await sb.from(ITAS_AI_RUNS_TABLE).insert({ kind: KIND, ticket_id: id, by, input_fp: inputFp, ticket_fp: ticketFp }).select('id').single();
  if (ins.error) {
    if (ins.error.code === '23505' && String(ins.error.message ?? '').includes(INFLIGHT_INDEX)) return fail('busy');
    check(ins.error);
  }
  const rowId = Number((ins.data as { id: number | string } | null)?.id);
  if (!Number.isFinite(rowId)) throw new AiDbError('no_id');

  // 여기부터 내 줄이 '부르는 중' — 예상 못 한 예외에도 줄을 닫고(다음 누름이 3분 동안 busy 가 되지 않게) 다시 던짐
  try {
    const usage = await countUsage(sb, id);
    if (usage.today > ITAS_AI_DAILY_LIMIT || usage.ticketToday > ITAS_AI_PER_TICKET_DAILY) {
      const code = usage.today > ITAS_AI_DAILY_LIMIT ? 'limit_day' : 'limit_ticket';
      await finishRun(sb, rowId, { ok: false, error_code: code });
      // 이 줄은 이제 셈에서 빠짐
      return { ...fail(code), usage: { ...usage, today: Math.max(0, usage.today - 1), ticketToday: Math.max(0, usage.ticketToday - 1) } };
    }

    // 7. SDK
    const started = Date.now();
    const reply = await callModel(prompt.system, prompt.user);
    tr.ms = Date.now() - started;
    if (reply.kind === 'err') {
      if (reply.http !== null) tr.extra += ` http=${reply.http}`;
      await finishRun(sb, rowId, { ok: false, error_code: reply.code, ms: tr.ms });
      const error = reply.code === 'api_error' && reply.http !== null ? `AI 안내를 못 만들었어요(오류 api_error · HTTP ${reply.http})` : MSG[reply.code];
      return { ...fail(reply.code, error), usage };
    }
    tr.inTok = reply.inTok;
    tr.outTok = reply.outTok;
    tr.model = reply.model;
    const meta = { model: reply.model, in_tokens: reply.inTok, out_tokens: reply.outTok, ms: tr.ms };

    // 8. 판정(N12) → 검사
    let failCode: ItasGuideFailCode | null = null;
    let output: ItasGuide | null = null;
    let notes: string[] = [];
    if (reply.stop === 'refusal') failCode = 'refusal';
    else if (reply.stop === 'max_tokens' || reply.stop === 'model_context_window_exceeded') failCode = 'too_long';
    else {
      let parsed: unknown;
      try {
        parsed = JSON.parse(reply.text);
      } catch {
        parsed = undefined;
      }
      if (parsed === undefined) failCode = 'bad_json';
      else {
        const v = validateGuide(parsed, cases.length);
        if (!v.ok) failCode = 'bad_shape';
        else {
          output = buildGuideOutput(v, cases);
          notes = v.notes;
          if (!output) failCode = 'bad_shape';
        }
      }
    }
    if (failCode || !output) {
      const code = failCode ?? 'bad_shape';
      await finishRun(sb, rowId, { ok: false, error_code: code, ...meta });
      return { ...fail(code), usage };
    }

    // 9. 내 줄 끝내기(조건부)
    const saved = await finishRun(sb, rowId, { ok: true, error_code: '', output, ...meta });
    if (saved === 'not_saved') notes = [...notes, 'not_saved'];
    const view: ItasGuideView = { runId: rowId, at: new Date().toISOString(), by, model: reply.model, guide: output, stale: false };
    return { ok: true, view, usage, notes };
  } catch (err) {
    await finishRun(sb, rowId, { ok: false, error_code: 'db_error' });
    throw err;
  }
}
