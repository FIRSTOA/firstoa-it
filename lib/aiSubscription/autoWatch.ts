/**
 * AI 구독 결제 — 매일 자동 받기가 **멈췄는지 점검**(판정 · 카톡 글 · 대시보드 줄). 순수(시계·DB 없음 — 오늘·지금은 인자, server-only 금지).
 * 설계 docs/tasks/2026-12-30-ai-auto-stop-kakao.md §3(판정) · §5(글) · D11(대시보드 줄).
 *   표 watchStore.ts(server-only) · 한 번 돌기 watchRun.ts · 깨움 app/api/cron/ai-auto-watch/route.ts
 * - 무엇을 알리나(D1): no_run 오늘 받은 기록 없음 · failed 오늘 실행이 실패·중간에 멈춤 · box_logged_out 메일함 로그인 풀림 ·
 *   box_missed 2영업일 넘게 못 봄 · login_soon 어사이드의 IT 웹앱 로그인이 다음 점검 전에 끝남(전날 예고). 한 통에 모아 하루 한 번.
 * - **카톡 글에 메일 주소·금액·메일 제목·상품 이름·사람 이름 금지**(D10) — 메일함은 정해진 이름(`지메일 3`) + 별명(거른 것)만, 까닭 글은 AI_AUTO_WHY_TEXT.
 * - 이 파일은 lib/auth/session 을 import 하지 않음(깨움 경로 — 사람이 없음).
 */
import { AI_AUTO_STALE_MIN, type AiAutoMode } from './autoConfig';
import { daysMissedOf } from './autoHealth';
import { businessDaysAfter, lastFinished } from './autoPeriod';
import { AI_AUTO_WHY_TEXT, AI_BOX_ALIAS_MAX, AI_BOX_NEW } from './autoTypes';
import type { AiAutoBox, AiAutoRun, AiAutoTone, AiAutoWhy, AiWatchLine, AiWatchView } from './autoTypes';
import {
  AI_WATCH_BOX_DAYS,
  AI_WATCH_CHECK_HOUR,
  AI_WATCH_FIRST_CHECK,
  AI_WATCH_LAST_CHECK,
  AI_WATCH_LATE_VIEW,
  AI_WATCH_LOGIN_SOON,
  AI_WATCH_MESSAGE_MAX,
  AI_WATCH_ROOM,
  type AiWatchMode,
} from './watchConfig';
import { addDaysYmd } from '@/lib/contracts/renewal';
import { DUTY_HOLIDAYS } from '@/lib/notice/duty';

// ═════════════════════════ 타입 ═════════════════════════

/** 알릴 까닭(DB reasons 칸 글자 — 바꾸면 SQL 검사도 같이). 글 머리 차례도 이 순서 */
export type AiWatchReason = 'no_run' | 'failed' | 'box_logged_out' | 'box_missed' | 'login_soon';
export const AI_WATCH_REASONS: readonly AiWatchReason[] = ['no_run', 'failed', 'box_logged_out', 'box_missed', 'login_soon'];
/** 점검 안 한 까닭(DB skip_reason 칸 글자) */
export type AiWatchSkip = 'day_off' | 'auto_off';

/** 못 본 메일함 한 곳 — box 는 정해진 이름, alias 는 이미 거른 별명('' = 없음) */
export type AiWatchBoxIssue = { box: AiAutoBox; alias: string; reason: 'box_logged_out' | 'box_missed'; why: AiAutoWhy; days: number | null };
export type AiWatchFacts = {
  /** 마지막으로 받은(끝난) 날 — 없으면 null */
  lastDay: string | null;
  boxes: AiWatchBoxIssue[];
  /** 어사이드 IT 웹앱 로그인 끝(ms) */
  sessionUntil: number | null;
  /** 다음 점검일 */
  nextDay: string;
};
export type AiWatchAlert = { outcome: 'alert'; reasons: AiWatchReason[]; facts: AiWatchFacts };
export type AiWatchPlan =
  | { outcome: 'skipped'; skipReason: AiWatchSkip }
  /** 오늘 실행이 아직 도는 중(10분 안) — **줄을 안 남기고** 끝냄(다음 깨움이 다시 봄 — C5) */
  | { outcome: 'wait' }
  | { outcome: 'ok' }
  | AiWatchAlert;

export type AiWatchInput = {
  /** 한국 날짜 */
  today: string;
  /** 지금(ms) */
  now: number;
  /** 매일 자동 받기 스위치(autoConfig.AI_AUTO_MODE) */
  autoMode: AiAutoMode;
  /** 실행 기록(순서 상관없음 — 'on' 만 봄). 최근 14일 + 오래 멈췄으면 마지막 끝난 실행 */
  runs: readonly AiAutoRun[];
  /** 아는 메일함(별명·이제 안 봄) */
  boxes: readonly { box: AiAutoBox; alias: string; retired: boolean }[];
  /** 가장 최근에 적힌 어사이드 로그인 끝(ms) — null = 모름 */
  sessionUntil: number | null;
  /** 시험용 — 안 주면 AI_WATCH_LOGIN_SOON(이 스위치를 읽는 곳은 여기 한 곳 — C21) */
  loginSoon?: boolean;
};

/** 점검 기록 표 한 줄(watchStore 가 DB 값을 이 모양으로) */
export type AiWatchRecord = {
  day: string;
  mode: 'test' | 'on';
  outcome: 'ok' | 'alert' | 'skipped';
  skipReason: string;
  reasons: AiWatchReason[];
  message: string;
  room: string;
  sentAt: string | null;
  kakaoTriedAt: string | null;
  kakaoError: string;
  kakaoConfirmedAt: string | null;
  kakaoConfirmedBy: string;
  createdAt: string;
  /** 동시 수정 검사용 — 글자 그대로 */
  updatedAt: string;
};

// ═════════════════════════ 날짜·시각(한국 고정) ═════════════════════════

const KST = 9 * 3_600_000;
const WEEK = ['일', '월', '화', '수', '목', '금', '토'] as const;
const pad = (n: number) => String(n).padStart(2, '0');
const weekdayOf = (ymd: string) => new Date(`${ymd}T00:00:00Z`).getUTCDay();
/** 'HH:MM' → 하루 안 분 */
const minutesOf = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
/** 그 시각의 한국 하루 안 분 */
const kstMinutes = (ms: number) => {
  const d = new Date(ms + KST);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
const kstYmd = (ms: number) => new Date(ms + KST).toISOString().slice(0, 10);
/** 한국 'HH:MM' */
const hmOf = (ms: number) => new Date(ms + KST).toISOString().slice(11, 16);

/** '12월 30일(수)' */
export function dayLabel(ymd: string): string {
  return `${Number(ymd.slice(5, 7))}월 ${Number(ymd.slice(8, 10))}일(${WEEK[weekdayOf(ymd)]})`;
}

/** '1월 6일(수) 새벽 4시' · '1월 6일(수) 오후 3시 30분'(한국) */
export function clockText(ms: number): string {
  const d = new Date(ms + KST);
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  const part = h < 6 ? '새벽' : h < 12 ? '오전' : '오후';
  const hh = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${dayLabel(kstYmd(ms))} ${part} ${hh}시${m ? ` ${m}분` : ''}`;
}

/** 점검일 = 평일이고 공휴일(lib/notice/duty.ts DUTY_HOLIDAYS — 사본 금지, 2027년 말까지라 해마다 같이 더함)이 아닌 날 */
export function isWatchDay(ymd: string): boolean {
  const wd = weekdayOf(ymd);
  return wd >= 1 && wd <= 5 && !Object.hasOwn(DUTY_HOLIDAYS, ymd);
}

/** 그다음 점검일(오늘은 안 침) */
export function nextWatchDay(ymd: string): string {
  let d = addDaysYmd(ymd, 1);
  for (let i = 0; i < 40 && !isWatchDay(d); i++) d = addDaysYmd(d, 1);
  return d;
}

/** 그날 루틴 시각(한국 AI_WATCH_CHECK_HOUR:00)의 ms */
export function checkTimeMs(ymd: string): number {
  return Date.parse(`${ymd}T${pad(AI_WATCH_CHECK_HOUR)}:00:00+09:00`);
}

// ═════════════════════════ 판정 ═════════════════════════

/** 점검을 건너뛸 까닭 — 쉬는 날 먼저, 그다음 자동 받기가 저장('on')이 아님. 없으면 null */
export function watchSkip(today: string, autoMode: AiAutoMode): AiWatchSkip | null {
  if (!isWatchDay(today)) return 'day_off';
  if (autoMode !== 'on') return 'auto_off';
  return null;
}

const newestOf = (runs: readonly AiAutoRun[]) => runs.reduce<AiAutoRun | null>((a, b) => (!a || b.createdAt > a.createdAt ? b : a), null);

/** 이 메일함이 처음 실행 기록에 나온 날부터 지난 영업일(한 번도 다 본 적이 없을 때) */
function daysSinceFirstSeen(box: AiAutoBox, runs: readonly AiAutoRun[], today: string): number {
  const first = runs.filter((r) => r.boxes.some((b) => b.box === box)).map((r) => r.day).sort()[0];
  return first ? businessDaysAfter(addDaysYmd(first, -1), today) : 1;
}

/** 오늘 끝난 실행의 못 본 메일함 — 이제 안 봄·`새 지메일`(지시문에 번호 더하기 — 화면 알림 그대로)은 뺌 */
function boxIssues(run: AiAutoRun, runs: readonly AiAutoRun[], known: AiWatchInput['boxes'], today: string): AiWatchBoxIssue[] {
  const retired = new Set(known.filter((b) => b.retired).map((b) => b.box));
  const alias = new Map(known.map((b) => [b.box, b.alias]));
  const out: AiWatchBoxIssue[] = [];
  const seen = new Set<AiAutoBox>();
  for (const b of run.boxes) {
    if (b.done || b.box === AI_BOX_NEW || retired.has(b.box) || seen.has(b.box)) continue;
    seen.add(b.box);
    const days = daysMissedOf(b.box, runs, 'on', today) ?? daysSinceFirstSeen(b.box, runs, today);
    const base = { box: b.box, alias: safeAlias(alias.get(b.box) ?? ''), why: b.why, days };
    if (b.why === 'logged_out') out.push({ ...base, reason: 'box_logged_out' });
    // 그 밖 까닭이어도 이틀째면 저절로 안 풀린다고 봄
    else if (days >= AI_WATCH_BOX_DAYS) out.push({ ...base, reason: 'box_missed' });
  }
  return out;
}

/** 마지막 깨움(11:40) 무렵인가 — 이때는 막 시작한 실행 때문에 하루를 통째로 놓치지 않게 오늘 끝난 실행으로 판정 */
const isLastCheck = (now: number) => kstMinutes(now) >= minutesOf(AI_WATCH_LAST_CHECK) - 10;

/**
 * 판정(설계 §3) — 위에서 걸리면 그것:
 *  1 쉬는 날 → skipped/day_off · 2 자동 받기가 'on' 아님 → skipped/auto_off
 *  3 오늘 실행 — 없음 → no_run · 가장 새 것이 10분 안 'running' 이면 wait(마지막 깨움 무렵에 오늘 끝난 실행이 있으면 그것으로 판정) ·
 *    오늘 끝난 실행이 하나도 없고 실패·10분 넘은 'running' → failed
 *  4 오늘 끝난 실행의 메일함 — 로그인 풀림 → box_logged_out · 2영업일 넘게 못 봄 → box_missed
 *  5 예고 — 다음 점검일 10:00 전에 로그인이 끝나고(이미 끝났으면 안 함 — 내일 no_run 이 알림) → login_soon
 *  6 이유 없음 → ok, 있으면 alert
 */
export function planWatch(x: AiWatchInput): AiWatchPlan {
  const skip = watchSkip(x.today, x.autoMode);
  if (skip) return { outcome: 'skipped', skipReason: skip };

  const runs = x.runs.filter((r) => r.mode === 'on');
  const todays = runs.filter((r) => r.day === x.today);
  const newest = newestOf(todays);
  const finishedToday = lastFinished(todays, 'on');
  const reasons: AiWatchReason[] = [];
  let boxes: AiWatchBoxIssue[] = [];

  if (!newest) reasons.push('no_run');
  else {
    const started = Date.parse(newest.createdAt);
    const running = newest.status === 'running' && Number.isFinite(started) && x.now - started <= AI_AUTO_STALE_MIN * 60_000;
    if (running && !(finishedToday && isLastCheck(x.now))) return { outcome: 'wait' };
    if (!finishedToday) reasons.push('failed');
    else boxes = boxIssues(finishedToday, runs, x.boxes, x.today);
  }
  if (boxes.some((b) => b.reason === 'box_logged_out')) reasons.push('box_logged_out');
  if (boxes.some((b) => b.reason === 'box_missed')) reasons.push('box_missed');

  const nextDay = nextWatchDay(x.today);
  const until = x.sessionUntil !== null && Number.isFinite(x.sessionUntil) ? x.sessionUntil : null;
  if ((x.loginSoon ?? AI_WATCH_LOGIN_SOON) && until !== null && until > x.now && checkTimeMs(nextDay) > until) reasons.push('login_soon');

  if (reasons.length === 0) return { outcome: 'ok' };
  return { outcome: 'alert', reasons, facts: { lastDay: lastFinished(runs, 'on')?.day ?? null, boxes, sessionUntil: until, nextDay } };
}

// ═════════════════════════ 카톡 글 ═════════════════════════

/**
 * 별명 한 번 더 거르기(C8) — DB 가 이미 '@' 를 막지만 글을 만드는 쪽에서도: 메일·URL·도메인·전화·긴 숫자 꼴이면 버림(메일함 이름만 나감), 20자.
 */
export function safeAlias(raw: string): string {
  const s = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  if (/[@＠]/.test(s)) return '';
  if (/(https?:|\/\/|www\.)/i.test(s)) return '';
  if (/[a-z0-9-]+\.(com|net|org|kr|io|co|me|ai|app|dev)\b/i.test(s)) return '';
  if (/\d{2,4}[-.\s)]?\d{3,4}[-.\s]?\d{4}/.test(s) || /\d{6,}/.test(s)) return '';
  return [...s].slice(0, AI_BOX_ALIAS_MAX).join('');
}

/** "내일 10시" · "1월 4일(월) 10시" */
function nextRunText(today: string, nextDay: string): string {
  return nextDay === addDaysYmd(today, 1) ? `내일 ${AI_WATCH_CHECK_HOUR}시` : `${dayLabel(nextDay)} ${AI_WATCH_CHECK_HOUR}시`;
}

function boxLine(b: AiWatchBoxIssue): string {
  const why = AI_AUTO_WHY_TEXT[b.why] || AI_AUTO_WHY_TEXT.not_finished;
  const days = b.reason === 'box_missed' && b.days !== null && b.days >= 2 ? ` (${b.days}영업일째)` : '';
  return `· ${b.box}${b.alias ? ` (${b.alias})` : ''} — ${why}${days}`;
}

/** 글자 수(코드 포인트) */
const lengthOf = (s: string) => [...s].length;

/**
 * 카톡 글(설계 §5) — **서버가 DB 값으로 이 함수 한 곳에서**, 1,000자 안. 머리 차례 = 멈춤(no_run/failed) > 메일함 > 예고(다른 문제가 있으면 맨 아래 한 덩이).
 * origin = siteOrigin(requestOriginOf(headers)) — 링크 앞부분(주소를 코드에 적지 않음). 비면 링크 대신 메뉴 이름.
 */
export function watchMessage(plan: AiWatchAlert, ctx: { today: string; now: number; origin: string }): string {
  const { today } = ctx;
  const f = plan.facts;
  const has = (r: AiWatchReason) => plan.reasons.includes(r);
  const head = `${dayLabel(today)} ${hmOf(ctx.now)} 확인`;
  const next = nextRunText(today, f.nextDay);
  const origin = String(ctx.origin ?? '').replace(/\/+$/, '');
  const link = /^https?:\/\/[^\s@]+$/i.test(origin) ? `확인: ${origin}/ai-subscription` : '확인: IT 웹앱 › 계약관리 › AI 구독 결제';

  const build = (boxLimit: number): string => {
    const blocks: string[][] = [];
    if (has('no_run')) {
      blocks.push([
        '[AI 결제 자동 받기 · 멈춤]',
        `${head} — 오늘 받은 기록이 없어요`,
        `마지막으로 받은 날: ${f.lastDay ? dayLabel(f.lastDay) : '기록 없음'}`,
        '까닭은 대개 어사이드 브라우저의 IT 웹앱 로그인이 풀린 거예요(7일마다).',
        `할 일: 어사이드 브라우저에서 IT 웹앱에 다시 로그인 → 루틴을 손으로 한 번(안 해도 ${next}에 밀린 날을 저절로 메워요)`,
      ]);
    } else if (has('failed')) {
      blocks.push([
        '[AI 결제 자동 받기 · 멈춤]',
        `${head} — 오늘 받기가 중간에 멈췄어요(실패)`,
        '까닭은 대개 어사이드가 답을 끝까지 못 넣었거나 저장하다 멈춘 거예요.',
        `할 일: 어사이드 브라우저에서 루틴을 손으로 한 번(안 해도 ${next}에 밀린 날을 저절로 메워요)`,
      ]);
    } else if (f.boxes.length > 0) {
      const shown = f.boxes.slice(0, boxLimit).map(boxLine);
      const rest = f.boxes.length - shown.length;
      const allLoggedOut = f.boxes.every((b) => b.reason === 'box_logged_out');
      blocks.push([
        '[AI 결제 자동 받기 · 못 본 곳]',
        `${head} — 받기는 끝났지만 ${f.boxes.length}곳을 못 봤어요`,
        ...shown,
        ...(rest > 0 ? [`· 그 밖 ${rest}곳`] : []),
        allLoggedOut
          ? `할 일: 어사이드 브라우저에서 위 계정에 다시 로그인(${next} 받기가 밀린 날을 저절로 메워요)`
          : `할 일: 어사이드 브라우저에서 위 계정에 로그인돼 있는지 보고 필요하면 다시 로그인(${next} 받기가 밀린 날을 저절로 메워요)`,
      ]);
    }
    if (has('login_soon') && f.sessionUntil !== null) {
      const when = f.nextDay === addDaysYmd(today, 1) ? '내일' : dayLabel(f.nextDay);
      blocks.push([
        '[AI 결제 자동 받기 · 로그인 곧 끝남]',
        `어사이드 브라우저의 IT 웹앱 로그인이 ${clockText(f.sessionUntil)}에 끝나요.`,
        `오늘 안에 어사이드 브라우저에서 IT 웹앱에 다시 로그인해 두면 ${when} 받기가 안 멈춰요.`,
      ]);
    }
    return `${blocks.map((b) => b.join('\n')).join('\n\n')}\n${link}`;
  };

  let text = build(f.boxes.length);
  for (let limit = f.boxes.length - 1; limit >= 1 && lengthOf(text) > AI_WATCH_MESSAGE_MAX; limit--) text = build(limit);
  if (lengthOf(text) > AI_WATCH_MESSAGE_MAX) text = [...text].slice(0, AI_WATCH_MESSAGE_MAX).join('');
  // DB 검사(strpos(message,'@')=0)와 같은 약속 — 어떤 경로로도 '@' 가 나가지 않게
  return text.replace(/[@＠]/g, '');
}

// ═════════════════════════ 대시보드 줄(D11) ═════════════════════════

const line = (tone: AiAutoTone, text: string): AiWatchLine => ({ tone, text });
/** 보내는 중 표시가 이보다 오래면 멈춘 것으로 봄(분) — 반출·공지와 같은 2분 */
const IN_FLIGHT_MIN = 2;

/** 다음 루틴 시각 — 오늘이 점검일이고 아직 10시 전이면 오늘, 아니면 다음 점검일 */
function nextRunMs(today: string, now: number): number {
  return isWatchDay(today) && now < checkTimeMs(today) ? checkTimeMs(today) : checkTimeMs(nextWatchDay(today));
}

/** 마지막 점검 줄 뒤로 건너뛴 점검일 수(오늘은 늦은 시각이 지났을 때만 셈) */
function missedChecks(lastDay: string, today: string, now: number): number {
  let n = 0;
  for (let d = addDaysYmd(lastDay, 1); d < today; d = addDaysYmd(d, 1)) if (isWatchDay(d)) n++;
  if (isWatchDay(today) && kstMinutes(now) >= minutesOf(AI_WATCH_LATE_VIEW)) n++;
  return n;
}

function loginLine(sessionUntil: number | null, today: string, now: number): AiWatchLine {
  if (sessionUntil === null || !Number.isFinite(sessionUntil)) return line('muted', '어사이드 로그인: 끝나는 시각 모름(어사이드가 다음에 넣을 때 적혀요)');
  const when = clockText(sessionUntil);
  if (sessionUntil <= now) return line('bad', `어사이드 로그인: ${when}에 끝났어요 — 어사이드 브라우저에서 IT 웹앱에 다시 로그인해 주세요(다시 했으면 다음 받기 때 새로 적혀요)`);
  if (sessionUntil < nextRunMs(today, now)) return line('warn', `어사이드 로그인: ${when}까지 — 다음 받기 전에 끝나요, 미리 다시 로그인해 두세요`);
  return line('good', `어사이드 로그인: ${when}까지`);
}

function kakaoLine(prefix: string, rec: AiWatchRecord, now: number): { kakao: AiWatchLine; confirm: { day: string; updatedAt: string } | null } {
  const at = Number.isFinite(Date.parse(rec.createdAt)) ? hmOf(Date.parse(rec.createdAt)) : '';
  const checked = `오늘 ${at} 점검`;
  const none = { confirm: null };
  if (rec.outcome === 'skipped') {
    const why = rec.skipReason === 'day_off' ? '오늘은 쉬는 날이라 안 봐요' : rec.skipReason === 'auto_off' ? '자동 받기가 저장으로 켜져 있지 않아 안 봐요' : '오늘은 안 봐요';
    return { kakao: line('muted', `${prefix}: ${why}`), ...none };
  }
  if (rec.outcome === 'ok') return { kakao: line('good', `${prefix}: ${checked} — 이상 없음`), ...none };
  const n = rec.reasons.length;
  if (rec.mode === 'test') return { kakao: line('warn', `${prefix}: ${checked} — 알릴 것 ${n}가지(시험이라 카톡은 안 보냈어요)`), ...none };
  if (rec.sentAt && rec.kakaoError === '') {
    const sent = Number.isFinite(Date.parse(rec.sentAt)) ? hmOf(Date.parse(rec.sentAt)) : '';
    return { kakao: line('warn', `${prefix}: ${checked} — 알릴 것 ${n}가지, 카톡 보냄 ${sent}${rec.kakaoConfirmedAt ? '(확인함)' : ''}`), ...none };
  }
  if (rec.kakaoError === 'in_flight') {
    const tried = Date.parse(rec.kakaoTriedAt ?? rec.sentAt ?? '');
    if (Number.isFinite(tried) && now - tried < IN_FLIGHT_MIN * 60_000) return { kakao: line('muted', `${prefix}: ${checked} — 카톡 보내는 중이에요`), ...none };
  }
  if (rec.sentAt) {
    // 모름(uncertain_*) · 되돌리지 못함(revert_failed) · 보내는 중에 멈춤 — 사람이 카톡방을 보고 [확인함]
    return { kakao: line('warn', `${prefix}: ${checked} — 카톡이 갔는지 모름, 카톡방을 보고 [확인함]을 눌러 주세요`), confirm: { day: rec.day, updatedAt: rec.updatedAt } };
  }
  if (rec.kakaoError.startsWith('rejected')) return { kakao: line('bad', `${prefix}: ${checked} — 카톡을 못 보냈어요(확실히 안 감) · 다음 점검일에 다시 보내요`), ...none };
  if (rec.room !== AI_WATCH_ROOM) return { kakao: line('warn', `${prefix}: ${checked} — 알릴 방이 바뀌어 카톡을 안 보냈어요`), ...none };
  return {
    kakao: line('warn', `${prefix}: ${checked} — 알릴 것 ${n}가지, 카톡은 아직 안 보냈어요${kstMinutes(now) < minutesOf(AI_WATCH_LAST_CHECK) ? `(${AI_WATCH_LAST_CHECK}에 이어서 보내요)` : ''}`),
    ...none,
  };
}

/**
 * 대시보드 두 줄 — 카톡 멈춤 알림 상태 · 어사이드 로그인 끝. 점검 자체가 끊기면 주황(오늘 늦은 시각까지 줄 없음)·빨강(2점검일 넘게 없음).
 * 감시 장치가 멈춘 것은 카톡으로 알릴 수 없어 화면으로만(설계 §8-1).
 */
export function watchView(x: {
  mode: AiWatchMode;
  noTable: boolean;
  latest: AiWatchRecord | null;
  today: string;
  now: number;
  sessionUntil: number | null;
}): AiWatchView {
  const { today, now } = x;
  const login = loginLine(x.sessionUntil, today, now);
  const base = { mode: x.mode, noTable: x.noTable, login, message: '', confirm: null };
  const prefix = x.mode === 'test' ? '카톡 멈춤 알림(시험 — 카톡 안 감)' : '카톡 멈춤 알림';
  if (x.mode === 'off') return { ...base, kakao: line('muted', '카톡 멈춤 알림: 꺼져 있어요') };
  if (x.noTable) return { ...base, kakao: line('muted', `${prefix}: 준비 전이에요 — 순서표 74번 SQL 먼저`) };

  const rec = x.latest;
  if (rec && rec.day === today) {
    const k = kakaoLine(prefix, rec, now);
    return { ...base, kakao: k.kakao, confirm: k.confirm, message: rec.outcome === 'alert' ? rec.message : '' };
  }

  const missed = rec ? missedChecks(rec.day, today, now) : 0;
  const lastText = rec ? ` · 마지막 점검 ${dayLabel(rec.day)}` : '';
  if (rec && missed >= 2) return { ...base, kakao: line('bad', `${prefix}: 점검이 ${missed}점검일째 안 돌았어요 — 깨움(pg_cron·CRON_SECRET)을 확인해 주세요${lastText}`) };
  if (!isWatchDay(today)) return { ...base, kakao: line('muted', `${prefix}: 오늘은 쉬는 날${lastText}`) };
  const min = kstMinutes(now);
  if (min < minutesOf(AI_WATCH_FIRST_CHECK)) return { ...base, kakao: line('muted', `${prefix}: 오늘 ${AI_WATCH_FIRST_CHECK}에 점검해요${lastText}`) };
  if (min < minutesOf(AI_WATCH_LATE_VIEW)) return { ...base, kakao: line('muted', `${prefix}: 오늘 점검 중이거나 아직이에요(${AI_WATCH_LAST_CHECK}에 한 번 더 봐요)${lastText}`) };
  return {
    ...base,
    kakao: line('warn', rec ? `${prefix}: 오늘 점검 기록이 없어요 — 깨움(pg_cron·CRON_SECRET)을 확인해 주세요${lastText}` : `${prefix}: 아직 점검 기록이 없어요 — 깨움(pg_cron·CRON_SECRET)을 확인해 주세요`),
  };
}

/** 점검 기록 reasons 칸 값 고르기(모르는 글자는 버림) */
export function watchReasonsOf(v: unknown): AiWatchReason[] {
  return (Array.isArray(v) ? v : []).filter((c): c is AiWatchReason => (AI_WATCH_REASONS as readonly unknown[]).includes(c));
}
