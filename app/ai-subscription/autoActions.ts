'use server';

/**
 * AI 구독 결제 › 매일 자동 받기 액션 — async 함수만 export('use server'). 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §3-2 · §4 · §7.
 * 입출력 모양은 lib/aiSubscription/autoTypes.ts "액션 입출력" 절 그대로.
 * - 첫 줄 requireUser()(로그인이 'on' 이면 로그인한 사람만 — 그 throw 는 잡지 않음) + 같은 사이트 요청만. revalidatePath 없음.
 * - **전용 화면이 쓰는 둘(getAutoIntake · submitAutoReceipts)의 답에는 고정 글·날짜·숫자·정해진 이름만** — 어사이드가 그 화면을 읽으므로
 *   별명·메일 제목·상품 이름 같은 남이 쓴 글이 실리면 그대로 지시가 될 수 있음(AU5). 칸을 더할 때 꼭 볼 것.
 * - 시험('test')이면 실행 기록만 남김. 로그 `[ai-auto]` code·건수·ms 만(제목·금액·주소·이름 금지).
 * - 저장 뒤 예상 만들기(AI 최대 40초)를 after() 로 부름 → 전용 화면 page 의 maxDuration 은 60 이상이어야 함.
 * 로그인 붙일 때 같이 막을 곳: 이 파일 전부('on' 이면 저절로).
 */
import { headers } from 'next/headers';
import { after } from 'next/server';
import { AI_AUTO_DAILY_MAX, AI_AUTO_MODE, AI_DAILY_PROMPT_VERSION, type AiAutoMode } from '@/lib/aiSubscription/autoConfig';
import { addHold, dropHold, type AiHoldOutcome } from '@/lib/aiSubscription/autoHold';
import { recentPeriod } from '@/lib/aiSubscription/autoPeriod';
import { loadAutoPlan, runAuto } from '@/lib/aiSubscription/autoRun';
import { loadAutoStatus } from '@/lib/aiSubscription/autoStatus';
import { countRunsOn, saveBox } from '@/lib/aiSubscription/autoStore';
import { AI_AUTO_BOXES, AI_BOX_ALIAS_MAX, AI_HOLD_DECIDE_MAX } from '@/lib/aiSubscription/autoTypes';
import type {
  AiAutoBoxInput,
  AiAutoBoxResult,
  AiAutoCounts,
  AiAutoIntakeResult,
  AiAutoStatusResult,
  AiAutoSubmitInput,
  AiAutoSubmitResult,
  AiHoldDecideInput,
  AiHoldDecideResult,
  AiHoldDecideRow,
  AiReportConfirmInput,
  AiReportConfirmResult,
  AiWatchConfirmInput,
  AiWatchConfirmResult,
} from '@/lib/aiSubscription/autoTypes';
import { confirmAiReport, confirmAiWatch, isReportMissingTable, isWatchMissingTable } from '@/lib/aiSubscription/watchStore';
import { cleanText, cutText, maskSensitive } from '@/lib/aiSubscription/importParse';
import { isAiMissingTable } from '@/lib/aiSubscription/store';
import { AI_BY_MAX } from '@/lib/aiSubscription/types';
import type { AiActionFail } from '@/lib/aiSubscription/types';
import { requireUser, type SessionUser } from '@/lib/auth/session';
import { kstTodayYmd } from '@/lib/contracts/renewal';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { isSameSiteRequest, parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';

const fail = (code: string, error: string): AiActionFail => ({ ok: false, code, error });
const codeOf = (err: unknown) => String((err as { code?: unknown } | null)?.code ?? 'exception').slice(0, 12);

/** 전용 화면의 실패 글(설계 §3-2) — 지시문이 "글이 깨졌어요"만 한 번 더 해 보므로 글자를 바꾸면 지시문도 같이 */
const RUN_TEXT = {
  off: '꺼져 있음',
  denied: '실패 — 이 앱 화면에서만 넣을 수 있음',
  broken: '실패 — 글이 깨졌어요(한 번만 다시 붙여넣기)',
  too_big: '실패 — 글이 너무 길어요',
  limit: `실패 — 오늘은 더 못 넣음(하루 ${AI_AUTO_DAILY_MAX}번까지)`,
  store: '실패 — 저장 중 멈춤',
} as const;
const runFail = (code: keyof typeof RUN_TEXT, as: string = code) => fail(as, RUN_TEXT[code]);

async function ready(): Promise<'ok' | 'denied' | 'no_db'> {
  if (!isSameSiteRequest(await headers())) return 'denied';
  return isSupabaseConfigured() ? 'ok' : 'no_db';
}

/** 1) 전용 화면 — 읽을 곳과 기간. 꺼져 있거나 표가 없으면 mode 'off' */
export async function getAutoIntake(): Promise<AiAutoIntakeResult> {
  await requireUser();
  const g = await ready();
  if (g === 'denied') return runFail('denied');
  const mode: AiAutoMode = AI_AUTO_MODE;
  const today = kstTodayYmd();
  const off = { ok: true as const, intake: { mode: 'off' as const, today, promptVersion: AI_DAILY_PROMPT_VERSION, plan: '', boxes: [], otherPeriod: recentPeriod(today), extra: [] } };
  if (mode === 'off' || g === 'no_db') return off;
  const t0 = Date.now();
  try {
    const p = await loadAutoPlan(today, mode);
    console.info(`[ai-auto] 표 읽기 code=ok 곳=${p.boxes.length} 밀림=${p.boxes.filter((b) => b.late).length} ms=${Date.now() - t0}`);
    return {
      ok: true,
      intake: {
        mode, today, promptVersion: AI_DAILY_PROMPT_VERSION, plan: p.key,
        boxes: p.boxes.map((b) => ({ box: b.box, recent: p.recent, late: b.late })),
        otherPeriod: p.recent,
        extra: p.extra,
      },
    };
  } catch (err) {
    if (isAiMissingTable(err)) return off;
    console.warn(`[ai-auto] 표 읽기 실패 code=${codeOf(err)}`);
    return fail('error', '읽을 곳을 못 읽음 — 이 화면을 다시 열기');
  }
}

/** `끝 — 새로 2 · 같음 5 …` — 숫자와 고정 글만. "끝"으로 시작해야 지시문이 성공으로 앎 */
function lineOf(mode: 'test' | 'on', c: AiAutoCounts, missed: number): string {
  return [
    `끝 — ${mode === 'test' ? '시험이라 저장은 안 함 · ' : ''}새로 ${c.new}`,
    `같음 ${c.same + c.copies}`,
    `확인 필요 ${c.check}`,
    `남겨 둠 ${c.hold}`,
    ...(c.unreadable > 0 ? [`못 읽은 줄 ${c.unreadable}`] : []),
    `못 본 곳 ${missed}`,
  ].join(' · ');
}

/** 2) 답 받기 — 시험이면 실행 기록만, 켰으면 저장까지. 같은 글을 또 넣어도 영수증은 두 번 안 들어감 */
export async function submitAutoReceipts(input: AiAutoSubmitInput): Promise<AiAutoSubmitResult> {
  const u = await requireUser();
  // 넣는 브라우저(어사이드)의 로그인 끝 시각 — 멈춤 카톡 알림의 "전날 예고" 재료. 로그인이 꺼져 있거나 모르면 null(오류 아님 — C15). 답에는 안 실음(C9)
  const sessionUntil = u && Number.isFinite(u.exp) && u.exp > 0 ? new Date(u.exp).toISOString() : null;
  const g = await ready();
  if (g === 'denied') return runFail('denied');
  const mode: AiAutoMode = AI_AUTO_MODE;
  if (mode === 'off' || g === 'no_db') return runFail('off');
  if (typeof input?.text !== 'string') return runFail('broken', 'invalid');
  const planKey = typeof input.plan === 'string' && input.plan.length > 0 && input.plan.length <= 100 ? input.plan : null;
  const today = kstTodayYmd();
  const t0 = Date.now();
  try {
    if ((await countRunsOn(today)) >= AI_AUTO_DAILY_MAX) {
      console.warn('[ai-auto] 받기 code=limit');
      return runFail('limit');
    }
    const r = await runAuto({ text: input.text, planKey, today, mode, sessionUntil });
    if (!r.ok) {
      console.warn(`[ai-auto] 받기 code=${r.stage}:${r.code} ms=${Date.now() - t0}`);
      if (r.stage === 'store') return runFail('store', 'store');
      return r.code === 'too_large' || r.code === 'too_many_rows' ? runFail('too_big', r.code) : runFail('broken', r.code);
    }
    const { counts: c, missed, complete } = r;
    console.info(
      `[ai-auto] 받기 code=ok mode=${mode} 줄=${c.rows} 새로=${c.new} 확인=${c.check} 같음=${c.same} 남김=${c.hold} 넣음=${c.inserted} 못본곳=${missed} ms=${Date.now() - t0}`,
    );
    after(outlookAfterRun);
    return { ok: true, line: lineOf(mode, c, missed), mode, complete, missed, counts: c };
  } catch (err) {
    if (isAiMissingTable(err)) return runFail('off');
    console.warn(`[ai-auto] 받기 실패 code=${codeOf(err)} ms=${Date.now() - t0}`);
    return runFail('store', 'store');
  }
}

/** 응답 뒤 — 오늘의 예상 글(하루 한 번, 시험이어도). **여기서 requireUser·headers·cookies 를 부르지 말 것**(after() 안이라 오류) */
async function outlookAfterRun(): Promise<void> {
  try {
    const { runDailyOutlook } = await import('@/lib/aiSubscription/outlookRun');
    await runDailyOutlook('auto');
  } catch (err) {
    console.warn(`[ai-auto] 예상 부르기 실패 code=${codeOf(err)}`);
  }
}

// ───────── 사람이 보는 화면(대시보드) ─────────

const TEXT = {
  denied: '이 앱 화면에서만 할 수 있어요.',
  no_db: 'Supabase 설정이 없어요.',
  no_table: '자동 받기 표가 아직 없어요 — 순서표 53번 SQL 먼저 실행해 주세요.',
  invalid: '입력 모양이 이상해요 — 화면을 새로 고친 뒤 다시 해 주세요.',
  conflict: '다른 사람이 먼저 정했거나 바꿨어요 — 화면을 다시 읽은 뒤 해 주세요.',
  error: '처리하지 못했어요 — 잠시 뒤 화면을 다시 읽어 확인한 뒤 해 주세요.',
} as const;
const say = (code: keyof typeof TEXT) => fail(code, TEXT[code]);

const HOLD_TEXT: Record<Exclude<AiHoldOutcome, 'ok'>, string> = {
  conflict: TEXT.conflict,
  not_found: '없는 줄이에요 — 화면을 다시 읽어 주세요.',
  duplicate: '같은 영수증이 이미 목록에 있어요 — 영수증 목록에서 확인해 주세요. 맞으면 이 줄은 [버리기]를 눌러 주세요.',
  duplicate_void: '같은 영수증이 "숫자에서 뺀 것"에 있어요 — 넣으려면 영수증 목록에서 그 줄을 되살리고, 이 줄은 [버리기]를 눌러 주세요.',
  same_day: '남겨 둔 뒤에 같은 날 같은 금액의 영수증이 들어왔어요 — 따로 낸 돈이 맞으면 영수증 넣기의 직접 넣기로 넣고, 이 줄은 [버리기]를 눌러 주세요.',
  target_gone: '고칠 영수증이 숫자에서 빠져 있어요 — 영수증 목록에서 확인한 뒤 이 줄은 [버리기]를 눌러 주세요.',
  person_edited: '사람이 고친 값이라 안 덮었어요 — 영수증 목록에서 확인한 뒤 이 줄은 [버리기]를 눌러 주세요.',
  unsure: '넣었는지 확인을 못 했어요 — 화면을 다시 읽고 [넣기]를 한 번 더 누르면 이어서 해요(두 번 들어가지 않아요).',
};

/** 화면에 적은 이름 → 20자. 메일 주소·전화 꼴이면 안 남김(actions.ts 와 같은 규칙) */
function nameOf(u: SessionUser | null, typed: unknown): string {
  const s = cleanText(typed);
  return [...String(u?.name ?? '')].slice(0, 50).join('') || (maskSensitive(s).masked ? '' : cutText(s, AI_BY_MAX));
}

/** updated_at 글자 — 그대로 돌려받은 것만 */
const stamp = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= 64 ? v : null);

/** 3) 자동 받기 상태 + 남겨 둠 + 최근 실행. 표가 없으면 ok:true + noTable */
export async function getAutoStatus(): Promise<AiAutoStatusResult> {
  await requireUser();
  const g = await ready();
  if (g !== 'ok') return say(g);
  try {
    return { ok: true, status: await loadAutoStatus(kstTodayYmd()) };
  } catch (err) {
    console.warn(`[ai-auto] 상태 실패 code=${codeOf(err)}`);
    return fail('error', '자동 받기 상태를 읽지 못했어요 — 잠시 뒤 다시 읽어 주세요.');
  }
}

/** 4) 남겨 둠 [넣기](add)/[버리기](drop) — 한 줄씩 차례로(번호 없는 같은 날 줄이 서로 번호를 안 뺏게). 한 줄이 안 돼도 나머지는 함 */
export async function decideAutoHolds(input: AiHoldDecideInput): Promise<AiHoldDecideResult> {
  const u = await requireUser();
  const g = await ready();
  if (g !== 'ok') return say(g);
  const action = input?.action;
  if ((action !== 'add' && action !== 'drop') || !Array.isArray(input.items) || input.items.length === 0 || input.items.length > AI_HOLD_DECIDE_MAX) return say('invalid');
  const items: { id: string; at: string }[] = [];
  for (const x of input.items) {
    const id = parseUuid(x?.id);
    const at = stamp(x?.expectedUpdatedAt);
    if (!id || !at) return say('invalid');
    if (!items.some((i) => i.id === id)) items.push({ id, at });
  }
  const by = nameOf(u, input.by);
  const t0 = Date.now();
  const results: AiHoldDecideRow[] = [];
  for (const { id, at } of items) {
    let code: AiHoldOutcome | 'error';
    try {
      code = action === 'add' ? await addHold(id, at, by) : await dropHold(id, at, by);
    } catch (err) {
      if (isAiMissingTable(err)) return say('no_table');
      console.warn(`[ai-auto] 남겨 둠 실패 code=${codeOf(err)}`);
      code = 'error';
    }
    results.push({ id, ok: code === 'ok', code, error: code === 'ok' ? '' : code === 'error' ? TEXT.error : HOLD_TEXT[code] });
  }
  const done = results.filter((r) => r.ok).length;
  console.info(`[ai-auto] 남겨 둠 ${action} 됨=${done} 안됨=${results.length - done} ms=${Date.now() - t0}`);
  return { ok: true, done, results };
}

/** 5) 메일함 별명 · [이제 안 봄]/되돌리기 — 별명에 메일 주소·전화는 못 적음 */
export async function saveAutoBox(input: AiAutoBoxInput): Promise<AiAutoBoxResult> {
  await requireUser();
  const g = await ready();
  if (g !== 'ok') return say(g);
  const box = AI_AUTO_BOXES.find((b) => b === input?.box);
  const expected = input?.expectedUpdatedAt === '' ? '' : stamp(input?.expectedUpdatedAt);
  const patch: { alias?: string; retired?: boolean } = {};
  if (input?.alias !== undefined) {
    if (typeof input.alias !== 'string') return say('invalid');
    const alias = cleanText(input.alias);
    if ([...alias].length > AI_BOX_ALIAS_MAX) return fail('invalid', `별명은 ${AI_BOX_ALIAS_MAX}자까지 적을 수 있어요.`);
    if (/[@＠]/.test(alias) || maskSensitive(alias).masked) return fail('invalid', '별명에 메일 주소·전화번호는 적지 말아 주세요.');
    patch.alias = alias;
  }
  if (input?.retired !== undefined) {
    if (typeof input.retired !== 'boolean') return say('invalid');
    patch.retired = input.retired;
  }
  if (!box || expected === null || Object.keys(patch).length === 0) return say('invalid');
  try {
    const row = await saveBox(box, expected, patch);
    return row ? { ok: true, alias: row.alias, retired: row.retired, updatedAt: row.updatedAt } : say('conflict');
  } catch (err) {
    if (isAiMissingTable(err)) return say('no_table');
    console.warn(`[ai-auto] 메일함 고치기 실패 code=${codeOf(err)}`);
    return say('error');
  }
}

/**
 * 6) 멈춤 카톡 알림 [확인함] — 카톡이 '갔는지 모름'일 때 사람이 IT 공지방을 보고 누름(outbox 안 부름). 설계 docs/tasks/2026-12-30-ai-auto-stop-kakao.md §2 '사람'.
 * 화면이 본 updated_at 그대로일 때만(그 사이 바뀌면 conflict). revalidatePath 없음.
 */
export async function confirmAiWatchKakao(input: AiWatchConfirmInput): Promise<AiWatchConfirmResult> {
  const u = await requireUser();
  const g = await ready();
  if (g !== 'ok') return say(g);
  const day = typeof input?.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.day) ? input.day : null;
  const at = stamp(input?.expectedUpdatedAt);
  if (!day || !at) return say('invalid');
  try {
    const ok = await confirmAiWatch(day, at, nameOf(u, input.by));
    console.info(`[ai-watch] 확인함 code=${ok ? 'ok' : 'conflict'}`);
    return ok ? { ok: true, day } : say('conflict');
  } catch (err) {
    if (isWatchMissingTable(err)) return fail('no_table', '멈춤 알림 표가 아직 없어요 — 순서표 74번 SQL 먼저 실행해 주세요.');
    console.warn(`[ai-watch] 확인함 실패 code=${codeOf(err)}`);
    return say('error');
  }
}

/**
 * 7) 새 결제 카톡 보고 [확인함] — 카톡이 '갔는지 모름'일 때 사람이 보고 카톡방을 보고 누름(outbox 안 부름). 설계 docs/tasks/2026-12-30-ai-new-payment-kakao.md N12 · R22.
 * 첫 줄 requireUser + 같은 사이트 + 화면이 본 updated_at 그대로일 때만(그 사이 바뀌면 conflict). revalidatePath 없음.
 * **전용 화면(/ai-subscription/auto)의 액션이 아님** — 그 화면 답에는 보고 글을 싣지 않음(R21).
 */
export async function confirmAiReportKakao(input: AiReportConfirmInput): Promise<AiReportConfirmResult> {
  const u = await requireUser();
  const g = await ready();
  if (g !== 'ok') return say(g);
  const day = typeof input?.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.day) ? input.day : null;
  const at = stamp(input?.expectedUpdatedAt);
  if (!day || !at) return say('invalid');
  try {
    const ok = await confirmAiReport(day, at, nameOf(u, input.by));
    console.info(`[ai-report] 확인함 code=${ok ? 'ok' : 'conflict'}`);
    return ok ? { ok: true, day } : say('conflict');
  } catch (err) {
    if (isReportMissingTable(err)) return fail('no_table', '새 결제 보고 표가 아직 없어요 — 순서표 75번 SQL 먼저 실행해 주세요.');
    console.warn(`[ai-report] 확인함 실패 code=${codeOf(err)}`);
    return say('error');
  }
}
