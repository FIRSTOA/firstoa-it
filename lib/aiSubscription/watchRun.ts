import 'server-only';

/**
 * AI 구독 결제 — 자동 받기 멈춤 점검 한 번(깨움 라우트 app/api/cron/ai-auto-watch/route.ts 가 부름). 서버 전용. 설계 docs/tasks/2026-12-30-ai-auto-stop-kakao.md §2 3~7.
 *  1 오늘(한국) 줄이 이미 있으면 끝(already) — 단 켜진 알림 줄이 아직 안 갔고 오류 표시도 없으면 카톡만 이어받음(새 줄 아님 — C2)
 *  2 쉬는 날·자동 받기가 'on' 아님 → 건너뜀 줄(감시가 살아 있다는 표시)
 *  3 실행 기록·메일함·로그인 끝 시각을 읽어 planWatch(순수)
 *  4 wait → 줄 없이 끝(다음 깨움이 다시 봄 — C5) · ok → 줄 · alert → 글을 만들어 줄(23505 = 다른 깨움이 맡음 → 안 보냄 — C4)
 *  5 'on' 이고 이번에 알림 줄을 넣었을 때만 deliverAiWatchKakao. 'test' 면 줄에 보냈을 글만 남기고 끝.
 * - **lib/auth/session·requireUser·after() 를 import 하지 않음**(사람이 없는 요청 — C10). 예외를 던지지 않고 결과 code 로.
 * - 로그는 부르는 라우트가 code·숫자·ms 만(여기서도 글·방·별명·메일함 이름은 안 찍음).
 */
import { AI_AUTO_MODE, type AiAutoMode } from './autoConfig';
import { lastFinished } from './autoPeriod';
import { listBoxes, listRuns, readLastFinished, readLatestSessionUntil } from './autoStore';
import { planWatch, watchMessage, watchSkip } from './autoWatch';
import { isAiMissingTable } from './store';
import { AI_WATCH_MODE, type AiWatchMode } from './watchConfig';
import { deliverAiWatchKakao, insertWatch, isWatchMissingTable, readWatch, type AiWatchDelivery } from './watchStore';
import { addDaysYmd, kstTodayYmd } from '@/lib/contracts/renewal';

/** 실행 기록을 읽는 날 수(그 안에 끝난 실행이 없으면 마지막 끝난 실행 한 번을 따로 — autoStatus.runsSince 와 같은 방식) */
const RUN_DAYS = 14;

export type AiWatchRunResult = {
  ok: boolean;
  /**
   * switch_off · already · resume(같은 날 카톡 이어받기) · wait · skipped · ok · alert · no_table · error
   */
  code: string;
  /** 줄에 적은 결과(없으면 '') */
  outcome: '' | 'ok' | 'alert' | 'skipped';
  /** 알릴 까닭 수 */
  reasons: number;
  /** 카톡 결과 code('' = 안 부름) */
  kakao: string;
  /** DB 오류 code(있을 때만 — 값 없음) */
  db: string;
  ms: number;
};

const kakaoCode = (d: AiWatchDelivery) => (d.kakao === 'uncertain' || d.kakao === 'failed' || d.kakao === 'not_started' ? `${d.kakao}:${d.code}` : d.kakao);
const dbCodeOf = (err: unknown) => String((err as { code?: unknown } | null)?.code ?? 'exception').slice(0, 12);

/** 점검 한 번 — origin = siteOrigin(requestOriginOf(headers))(카톡 글 링크 앞부분) */
export async function runAiWatch(input: { origin: string; now?: number }): Promise<AiWatchRunResult> {
  const t0 = Date.now();
  const now = input.now ?? t0;
  const done = (r: Omit<AiWatchRunResult, 'ms' | 'db'> & { db?: string }): AiWatchRunResult => ({ db: '', ...r, ms: Date.now() - t0 });
  const mode: AiWatchMode = AI_WATCH_MODE;
  if (mode === 'off') return done({ ok: true, code: 'switch_off', outcome: '', reasons: 0, kakao: '' });
  const autoMode: AiAutoMode = AI_AUTO_MODE;
  const today = kstTodayYmd(now);

  try {
    // 1) 오늘 줄이 이미 있으면 끝 — 이미 ok·건너뜀이면 알림으로 올리지 않음(C6)
    const existing = await readWatch(today);
    if (existing) {
      if (mode === 'on' && existing.mode === 'on' && existing.outcome === 'alert' && !existing.sentAt && existing.kakaoError === '') {
        const d = await deliverAiWatchKakao(today);
        return done({ ok: true, code: 'resume', outcome: 'alert', reasons: existing.reasons.length, kakao: kakaoCode(d) });
      }
      return done({ ok: true, code: 'already', outcome: existing.outcome, reasons: existing.reasons.length, kakao: '' });
    }

    // 2) 쉬는 날·자동 받기 꺼짐 — 실행 기록을 안 읽고 건너뜀 줄만
    const skip = watchSkip(today, autoMode);
    if (skip) {
      const put = await insertWatch({ day: today, mode, outcome: 'skipped', skipReason: skip });
      return done({ ok: true, code: put === 'already' ? 'already' : 'skipped', outcome: 'skipped', reasons: 0, kakao: '' });
    }

    // 3) 읽기 — 로그인 끝 시각은 칸이 없거나 못 읽으면 null(예고만 빠지고 멈춤·못 본 곳 판정은 그대로)
    const [recent, boxes, until] = await Promise.all([
      listRuns(addDaysYmd(today, -RUN_DAYS)),
      listBoxes(),
      readLatestSessionUntil().catch(() => null),
    ]);
    let runs = recent;
    if (!lastFinished(runs, 'on')) {
      const old = await readLastFinished('on');
      if (old) runs = [...runs, old];
    }
    const sessionUntil = until !== null && Number.isFinite(Date.parse(until)) ? Date.parse(until) : null;
    const plan = planWatch({ today, now, autoMode, runs, boxes, sessionUntil });

    // 4) 결과
    if (plan.outcome === 'wait') return done({ ok: true, code: 'wait', outcome: '', reasons: 0, kakao: '' });
    if (plan.outcome === 'skipped') {
      const put = await insertWatch({ day: today, mode, outcome: 'skipped', skipReason: plan.skipReason });
      return done({ ok: true, code: put === 'already' ? 'already' : 'skipped', outcome: 'skipped', reasons: 0, kakao: '' });
    }
    if (plan.outcome === 'ok') {
      const put = await insertWatch({ day: today, mode, outcome: 'ok' });
      return done({ ok: true, code: put === 'already' ? 'already' : 'ok', outcome: 'ok', reasons: 0, kakao: '' });
    }
    const message = watchMessage(plan, { today, now, origin: input.origin });
    const put = await insertWatch({ day: today, mode, outcome: 'alert', reasons: plan.reasons, message });
    if (put === 'already') return done({ ok: true, code: 'already', outcome: 'alert', reasons: plan.reasons.length, kakao: '' });

    // 5) 카톡 — 'on' 일 때만(시험이면 줄에 보냈을 글만). deliverAiWatchKakao 안에서도 스위치를 다시 봄(C3)
    if (mode !== 'on') return done({ ok: true, code: 'alert', outcome: 'alert', reasons: plan.reasons.length, kakao: '' });
    const d = await deliverAiWatchKakao(today);
    return done({ ok: true, code: 'alert', outcome: 'alert', reasons: plan.reasons.length, kakao: kakaoCode(d) });
  } catch (err) {
    if (isWatchMissingTable(err) || isAiMissingTable(err)) return done({ ok: false, code: 'no_table', outcome: '', reasons: 0, kakao: '', db: dbCodeOf(err) });
    return done({ ok: false, code: 'error', outcome: '', reasons: 0, kakao: '', db: dbCodeOf(err) });
  }
}
