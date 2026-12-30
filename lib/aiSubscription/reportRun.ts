import 'server-only';

/**
 * AI 구독 결제 — **새 결제 카톡 보고 한 번**(깨움 라우트 app/api/cron/ai-auto-watch/route.ts 가 멈춤 점검 **다음에** 부름 — N11). 서버 전용.
 * 설계 docs/tasks/2026-12-30-ai-new-payment-kakao.md §0 N1~N15 · 검사실 조건 R1~R12·R20·R21.
 *  0 스위치 'off' → DB 도 안 읽고 끝(R20)
 *  1 쉬는 날(평일 아님·공휴일 — 멈춤 점검과 같은 autoWatch.isWatchDay = lib/notice/duty DUTY_HOLIDAYS) → 끝(줄 없음 — 다음 평일이 모아서 보냄, N1·R10)
 *  2 오늘 줄이 이미 있으면 — 켜진 줄이 아직 차지 안 됐고 오류 표시도 없으면 카톡만 이어받음(R3), 아니면 already
 *  3 10:40 무렵에 오늘 자동 받기가 아직 돌고 있으면 줄 없이 기다림(N14 — 11:40 은 끝났든 말든 보냄)
 *  4 구간 = (가장 늦은 줄의 until_at — 시험 줄 포함(N15), 없으면 그날 한국 00:00, 지금 − 5분](R5·R7) → 그 안에 들어온 영수증(void 빼고 — R9)
 *  5 0건이면 줄 안 만듦(N3·R10) · 있으면 글을 만들어 줄 insert(23505 = 다른 깨움이 맡음 → 안 보냄 — R1·R4)
 *  6 'on' 이고 이번에 줄을 넣었을 때만 deliverAiReportKakao. 'test' 면 줄에 보냈을 글만 남기고 끝(R12).
 * - **lib/auth/session·requireUser·after() 를 import 하지 않음**(사람이 없는 요청). 예외를 던지지 않고 결과 code 로.
 * - 로그는 부르는 라우트가 code·건수·ms·mode 만(여기서도 금액·서비스 이름·글·id·구간 날짜는 안 찍음 — R21).
 */
import { addMonthKey, monthEnd } from './aggregate';
import { AI_AUTO_MODE, type AiAutoMode } from './autoConfig';
import { listRuns } from './autoStore';
import { isWatchDay } from './autoWatch';
import { fxFromRows } from './money';
import { loadDailyUsdKrw } from './fxDaily';
import {
  pickReportReceipts,
  reportIsLastWake,
  reportMessage,
  reportShouldWait,
  reportSinceAt,
  reportTotals,
  reportUntilAt,
  reportWindowOpen,
} from './reportKakao';
import { isAiMissingTable, readFxRows, readReportRows, readSumRows } from './store';
import { AI_REPORT_MODE, type AiReportMode } from './watchConfig';
import { deliverAiReportKakao, insertReport, isReportMissingTable, readLatestReport, readReport, type AiReportDelivery } from './watchStore';
import { kstTodayYmd } from '@/lib/contracts/renewal';

export type AiReportRunResult = {
  ok: boolean;
  /**
   * switch_off · day_off · already · resume(같은 날 카톡 이어받기) · wait · empty(새 결제 0건 — 줄 없음) · reported(줄 넣음) · no_table · error
   */
  code: string;
  mode: AiReportMode;
  /** 이번 보고에 든 영수증 수(줄을 넣었을 때 — 그 밖 0. 이어받기면 그 줄의 수) */
  count: number;
  /** 카톡 결과 code('' = 안 부름) */
  kakao: string;
  /** DB 오류 code(있을 때만 — 값 없음) */
  db: string;
  ms: number;
};

const kakaoCode = (d: AiReportDelivery) => (d.kakao === 'uncertain' || d.kakao === 'failed' || d.kakao === 'not_started' ? `${d.kakao}:${d.code}` : d.kakao);
const dbCodeOf = (err: unknown) => String((err as { code?: unknown } | null)?.code ?? 'exception').slice(0, 12);

/** 보고 한 번 — origin = siteOrigin(requestOriginOf(headers))(카톡 글 링크 앞부분) */
export async function runAiReport(input: { origin: string; now?: number }): Promise<AiReportRunResult> {
  const t0 = Date.now();
  const now = input.now ?? t0;
  const mode: AiReportMode = AI_REPORT_MODE;
  const done = (r: Omit<AiReportRunResult, 'ms' | 'db' | 'mode'> & { db?: string }): AiReportRunResult => ({ db: '', mode, ...r, ms: Date.now() - t0 });
  if (mode === 'off') return done({ ok: true, code: 'switch_off', count: 0, kakao: '' });
  const today = kstTodayYmd(now);
  if (!isWatchDay(today)) return done({ ok: true, code: 'day_off', count: 0, kakao: '' });

  try {
    // 2) 오늘 줄 — 하루 한 통(R1·R3)
    const existing = await readReport(today);
    if (existing) {
      if (mode === 'on' && existing.mode === 'on' && !existing.sentAt && existing.kakaoError === '') {
        const d = await deliverAiReportKakao(today);
        return done({ ok: true, code: 'resume', count: existing.receiptCount, kakao: kakaoCode(d) });
      }
      return done({ ok: true, code: 'already', count: existing.receiptCount, kakao: '' });
    }

    // 3) 오늘 자동 받기가 아직 도는 중이면 기다림(N14) — 실행 기록을 못 읽으면 기다림 쪽(11:40 이 보냄)
    const autoMode: AiAutoMode = AI_AUTO_MODE;
    if (autoMode === 'on' && !reportIsLastWake(now)) {
      let wait: boolean;
      let db = '';
      try {
        wait = reportShouldWait({ runs: await listRuns(today), today, now });
      } catch (err) {
        wait = true;
        db = dbCodeOf(err);
      }
      if (wait) return done({ ok: true, code: 'wait', count: 0, kakao: '', db });
    }

    // 4) 구간(R5·R7·N15) → 새로 들어온 영수증(R6·R8·R9)
    const latest = await readLatestReport();
    const sinceAt = reportSinceAt(latest, today);
    const untilAt = reportUntilAt(now);
    if (!reportWindowOpen(sinceAt, untilAt)) return done({ ok: true, code: 'empty', count: 0, kakao: '' });
    const picked = pickReportReceipts(await readReportRows(sinceAt, untilAt), sinceAt, untilAt);

    // 5) 0건이면 줄 안 만듦(N3·R10 — until 은 안 움직임)
    if (picked.length === 0) return done({ ok: true, code: 'empty', count: 0, kakao: '' });

    // 이번 달·지난달 합계 — 대시보드와 같은 환율·함수(R19). 날짜 환율은 못 읽으면 빈 것(던지지 않음)
    const month = today.slice(0, 7);
    const last = addMonthKey(month, -1);
    const [fxRows, days, thisRows, lastRows] = await Promise.all([
      readFxRows(),
      loadDailyUsdKrw(today),
      readSumRows(`${month}-01`, monthEnd(month)),
      readSumRows(`${last}-01`, monthEnd(last)),
    ]);
    const fx = fxFromRows(fxRows, days);
    const message = reportMessage({ receipts: picked, fx, totals: reportTotals({ month, thisRows, lastRows, fx }), origin: input.origin });
    const put = await insertReport({ day: today, mode, receiptCount: picked.length, sinceAt, untilAt, message });
    if (put === 'already') return done({ ok: true, code: 'already', count: 0, kakao: '' });

    // 6) 카톡 — 'on' 일 때만(시험이면 줄에 보냈을 글만). deliverAiReportKakao 안에서도 스위치를 다시 봄(R11)
    if (mode !== 'on') return done({ ok: true, code: 'reported', count: picked.length, kakao: '' });
    const d = await deliverAiReportKakao(today);
    return done({ ok: true, code: 'reported', count: picked.length, kakao: kakaoCode(d) });
  } catch (err) {
    if (isReportMissingTable(err) || isAiMissingTable(err)) return done({ ok: false, code: 'no_table', count: 0, kakao: '', db: dbCodeOf(err) });
    return done({ ok: false, code: 'error', count: 0, kakao: '', db: dbCodeOf(err) });
  }
}
