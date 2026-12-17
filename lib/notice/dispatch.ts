import 'server-only';

/**
 * 공지 예약 깨움 한 번 — GET /api/cron/notice-dispatch 가 부름(설계 §6-3 · NT6·NT11·NT13~NT16·NT18 · §16 N2·N5~N9·N11).
 * - `lib/auth/session` 을 import 하지 않음(N2 — 사람 없음). 보낸 사람 = '예약'.
 * - 기준 시각은 앱 now 하나(readDueRules·planTick 같은 값 — N7). 회차 at = 읽은 next_run_at 그대로.
 * - 규칙마다: a 모양 검사 → b planTick + 결과 정하기(보관 → 건너뛰기 → 늦음 → 스위치(send 일 때만 — N11) → 방 → 글 → 모름 남음(N9) → 하루 한도)
 *   → c 기록 줄 insert(occ_key = 규칙@회차, 23505 = 다른 깨움이 이미 맡음 → d 만, deliver 절대 안 부름 — N5)
 *   → d 규칙 옮기기(조건부 — 실패는 failed 로 셈, N6) → e 보내는 줄이면 deliverNoticeKakao.
 *   insert 가 23505 말고 다른 오류로 실패해도 d 는 꼭 함 — **깨운 뒤 next_run_at 은 반드시 앞으로 가거나 비워짐**(NT14).
 * - not_due(시계가 몇 초 어긋남)면 아무것도 안 씀(N7). 한 번에 최대 NOTICE_TICK_MAX 건, NOTICE_TICK_PARALLEL 개씩 동시(NT18).
 * - 실패 줄을 다시 보내지 않음(NT11 — 다음 회차만). 결과·로그엔 숫자·code 만(NT16).
 */
import {
  NOTICE_DAILY_MAX,
  NOTICE_GRACE_MINUTES,
  NOTICE_KAKAO_ENABLED,
  NOTICE_SCHEDULE_ENABLED,
  NOTICE_TICK_MAX,
  NOTICE_TICK_PARALLEL,
  noticeRoomByKey,
} from './config';
import { composeNoticeMessage } from './compose';
import { occKey, planTick, validateRuleSpec, type TickPlan } from './schedule';
import { countSendsToday, deliverNoticeKakao, hasUncertainOpen, insertNoticeSend, type NoticeSendInsert } from './sendStore';
import { advanceRule, disableRule, isNoticeMissingTable, readDueRules, readNoticeForSend, type DueRule } from './store';

/** 예약 회차 줄의 보낸 사람(sent_by) */
const SCHEDULE_BY = '예약';
const KST_MS = 9 * 3600_000;

export type NoticeDispatchResult = {
  ok: boolean;
  /** ok=false 일 때만 — no_table(순서표 43번 전) · read_failed(규칙 읽기 실패) */
  code?: 'no_table' | 'read_failed';
  /** 읽은 '보낼 때가 된' 규칙 수 */
  due: number;
  sent: number;
  skipped: number;
  missed: number;
  /** 기록 넣기 실패 · 카톡 거절·못 넣음 · 규칙 옮기기/끄기 실패(N6) */
  failed: number;
  uncertain: number;
  /** 같은 회차를 다른 깨움이 이미 맡음(23505 — 보내지 않음) */
  taken: number;
  /** 시계 어긋남으로 아직 안 됨(아무것도 안 씀) */
  notDue: number;
  ms: number;
};

type Primary = 'sent' | 'skipped' | 'missed' | 'failed' | 'uncertain' | 'taken' | 'not_due';
type RunOut = { primary: Primary; moveFailed: boolean };
type Ctx = { now: number; today: string; origin: string };

type Decision =
  | { kind: 'archived'; room: string }
  | { kind: 'skip'; reason: string; room: string }
  | { kind: 'missed'; count: number; room: string }
  | { kind: 'send'; message: string; room: string; photoCount: number };

const codeOf = (err: unknown) => String((err as { code?: unknown } | null)?.code ?? 'unknown').slice(0, 12);
const warn = (what: string, code: unknown) => console.warn(`[notice-dispatch] ${what}`, String(code ?? 'unknown').slice(0, 24));

/** 예약 끄기(bad_rule·보관) — 성공 true. 예외는 삼키지 않고 false 로 돌려 failed 로 셈 */
async function turnOff(ruleId: string): Promise<boolean> {
  try {
    await disableRule(ruleId);
    return true;
  } catch (err) {
    warn('예약 끄기 실패', codeOf(err));
    return false;
  }
}

/** 규칙 옮기기(조건부) — 성공 true(moved false = 다른 깨움이 이미 옮김 — 괜찮음). 실패는 false(N6) */
async function move(ruleId: string, expectedNextIso: string, nextIso: string | null, clearSkip: boolean): Promise<boolean> {
  try {
    const r = await advanceRule(ruleId, expectedNextIso, nextIso, clearSkip);
    if (!r.ok) {
      warn('규칙 옮기기 실패', r.code);
      return false;
    }
    return true;
  } catch (err) {
    warn('규칙 옮기기 중단', codeOf(err));
    return false;
  }
}

/** b — planTick 이 not_due 가 아닐 때 이 회차를 어떻게 할지(예외를 던지지 않음 — 읽기 실패는 건너뜀 read_failed) */
async function decide(rule: DueRule, at: number, plan: Exclude<TickPlan, { kind: 'not_due' }>, ctx: Ctx): Promise<Decision> {
  let notice: Awaited<ReturnType<typeof readNoticeForSend>>;
  try {
    notice = await readNoticeForSend(rule.noticeId);
  } catch (err) {
    warn('공지 읽기 실패', codeOf(err));
    return { kind: 'skip', reason: 'read_failed', room: '' };
  }
  // 공지가 없으면(연결이 지우기를 막으므로 오지 않음) 보관과 같이 — 예약을 꺼서 다시 깨지 않게
  const room = notice ? noticeRoomByKey(notice.roomKey) : null;
  const roomText = room?.room ?? '';
  if (!notice || notice.archivedAt) return { kind: 'archived', room: roomText };
  if (plan.kind === 'skip_once') return { kind: 'skip', reason: 'skip_once', room: roomText };
  if (plan.kind === 'late') return { kind: 'missed', count: plan.missed, room: roomText };
  // N11: 스위치 꺼짐은 보낼 회차(send)일 때만 — 늦음·건너뛰기는 위에서 그대로 기록됨
  if (!NOTICE_SCHEDULE_ENABLED || !NOTICE_KAKAO_ENABLED) return { kind: 'skip', reason: 'switch_off', room: roomText };
  if (!room) return { kind: 'skip', reason: 'room_unknown', room: '' };

  let composed: Awaited<ReturnType<typeof composeNoticeMessage>>;
  try {
    composed = await composeNoticeMessage(notice, ctx.origin, at, rule.spec); // 담당표 날짜 = 읽은 next_run_at 그대로(늦게 깨도 같은 날), 예약 = 집중 청소 판단
  } catch (err) {
    warn('글 만들기 실패(사진 세기·담당 읽기)', codeOf(err));
    return { kind: 'skip', reason: 'read_failed', room: roomText };
  }
  if (!composed.ok) return { kind: 'skip', reason: composed.code, room: roomText };

  try {
    if (await hasUncertainOpen(notice.id)) return { kind: 'skip', reason: 'uncertain_open', room: roomText };
    if ((await countSendsToday({ nowMs: ctx.now })) >= NOTICE_DAILY_MAX) return { kind: 'skip', reason: 'daily_cap', room: roomText };
  } catch (err) {
    warn('한도·모름 확인 실패', codeOf(err));
    return { kind: 'skip', reason: 'read_failed', room: roomText };
  }
  return { kind: 'send', message: composed.message, room: composed.room, photoCount: composed.photoCount };
}

/** 규칙 하나 — a~e. 예외를 던지지 않음(모든 갈래가 규칙을 옮기거나 끔) */
async function runOne(rule: DueRule, ctx: Ctx): Promise<RunOut> {
  const ruleId = String(rule.id);
  const nextRunAt = String(rule.nextRunAt ?? '');
  const at = Date.parse(nextRunAt);
  if (!Number.isFinite(at)) {
    // 회차 열쇠를 만들 수 없음 — 기록 없이 끔(1분마다 다시 깨지 않게 — NT14)
    warn('회차 시각을 못 읽음 — 예약 끔', 'bad_next');
    return { primary: 'failed', moveFailed: !(await turnOff(ruleId)) };
  }
  const base = {
    noticeId: rule.noticeId,
    kind: 'schedule' as const,
    occKey: occKey(ruleId, at),
    ruleId,
    scheduledFor: nextRunAt,
    sentBy: SCHEDULE_BY,
  };

  // a. 규칙 모양 — 이상하면 건너뜀 기록 + 예약 끔(사람이 SQL 로 이상하게 넣은 경우에도 1분마다 깨지 않게)
  const v = validateRuleSpec(rule.spec, ctx.today, { allowPastStart: true });
  if (!v.ok) {
    const ins = await insertNoticeSend({ ...base, outcome: 'skipped', skipReason: 'bad_rule' });
    const off = await turnOff(ruleId);
    return { primary: ins.ok ? 'skipped' : ins.code === 'already' ? 'taken' : 'failed', moveFailed: !off };
  }

  // b. 회차 판정(N7 — not_due 면 줄·규칙 둘 다 안 씀)
  const skipMs = rule.skipAt ? Date.parse(rule.skipAt) : NaN;
  const plan = planTick(v.spec, at, ctx.now, Number.isFinite(skipMs) ? skipMs : null, NOTICE_GRACE_MINUTES * 60_000);
  if (plan.kind === 'not_due') return { primary: 'not_due', moveFailed: false };
  const nextIso = plan.next === null ? null : new Date(plan.next).toISOString();
  // 지난(지금 이전) 건너뛰기 표시는 지움 — 이번 회차(skip_once)도 여기에 들어감. 앞으로의 건너뛰기는 그대로
  const clearSkip = Number.isFinite(skipMs) && skipMs <= ctx.now;

  const d = await decide(rule, at, plan, ctx);

  // c. 기록 줄(회차 하나 = 줄 하나 — NT6)
  const row: NoticeSendInsert =
    d.kind === 'send'
      ? { ...base, outcome: '', room: d.room, message: d.message, photoCount: d.photoCount }
      : d.kind === 'missed'
        ? { ...base, outcome: 'missed', skipReason: 'late', missedCount: d.count, room: d.room }
        : { ...base, outcome: 'skipped', skipReason: d.kind === 'archived' ? 'archived' : d.reason, room: d.room };
  const ins = await insertNoticeSend(row);

  // d. 규칙 옮기기 — insert 결과와 상관없이 꼭(NT14). 보관이면 예약을 끔(+ next null)
  const moved = d.kind === 'archived' ? await turnOff(ruleId) : await move(ruleId, nextRunAt, nextIso, clearSkip);
  const moveFailed = !moved;

  if (!ins.ok) return { primary: ins.code === 'already' ? 'taken' : 'failed', moveFailed }; // 23505 = 이미 맡음 → deliver 안 부름(N5)
  if (d.kind === 'missed') return { primary: 'missed', moveFailed };
  if (d.kind !== 'send') return { primary: 'skipped', moveFailed };

  // e. 카톡 한 길(요청 안에서 — NT19)
  try {
    const r = await deliverNoticeKakao(ins.id);
    if (r.kakao === 'sent') return { primary: 'sent', moveFailed };
    if (r.kakao === 'already') return { primary: 'taken', moveFailed };
    if (r.kakao === 'uncertain') return { primary: 'uncertain', moveFailed };
    if (r.kakao === 'not_started') warn('카톡 안 넣음', r.code);
    return { primary: 'failed', moveFailed };
  } catch (err) {
    warn('카톡 넣기 중단', codeOf(err));
    return { primary: 'failed', moveFailed };
  }
}

/** 깨움 한 번. origin = 앨범 링크 앞부분(라우트가 siteOrigin 으로 만듦) */
export async function runNoticeDispatch(opts: { origin: string }): Promise<NoticeDispatchResult> {
  const t0 = Date.now();
  const now = t0;
  const res: NoticeDispatchResult = { ok: true, due: 0, sent: 0, skipped: 0, missed: 0, failed: 0, uncertain: 0, taken: 0, notDue: 0, ms: 0 };

  let rules: DueRule[];
  try {
    rules = await readDueRules(new Date(now).toISOString(), NOTICE_TICK_MAX);
  } catch (err) {
    const noTable = isNoticeMissingTable(err);
    warn('규칙 읽기 실패', codeOf(err));
    return { ...res, ok: false, code: noTable ? 'no_table' : 'read_failed', ms: Date.now() - t0 };
  }
  rules = rules.slice(0, NOTICE_TICK_MAX);
  res.due = rules.length;

  const ctx: Ctx = { now, today: new Date(now + KST_MS).toISOString().slice(0, 10), origin: String(opts?.origin ?? '') };
  const step = Math.max(1, NOTICE_TICK_PARALLEL);
  for (let i = 0; i < rules.length; i += step) {
    const outs = await Promise.all(
      rules.slice(i, i + step).map((r) =>
        runOne(r, ctx).catch((err): RunOut => {
          warn('규칙 처리 중단', codeOf(err));
          return { primary: 'failed', moveFailed: false };
        }),
      ),
    );
    for (const o of outs) {
      if (o.primary === 'sent') res.sent++;
      else if (o.primary === 'skipped') res.skipped++;
      else if (o.primary === 'missed') res.missed++;
      else if (o.primary === 'uncertain') res.uncertain++;
      else if (o.primary === 'taken') res.taken++;
      else if (o.primary === 'not_due') res.notDue++;
      else res.failed++;
      if (o.moveFailed) res.failed++;
    }
  }
  res.ms = Date.now() - t0;
  return res;
}
