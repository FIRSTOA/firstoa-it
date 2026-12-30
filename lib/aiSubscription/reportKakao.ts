/**
 * AI 구독 결제 — **새 결제가 들어오면 카톡방에 하루 한 통 보고**(고르기 · 글 · 대시보드 줄). 순수(시계·DB 없음 — 오늘·지금은 인자, server-only 금지).
 * 설계 docs/tasks/2026-12-30-ai-new-payment-kakao.md §0 N1~N15 · 검사실 조건 R5~R10·R17~R19.
 *   표·카톡 한 길 watchStore.ts(server-only) · 한 번 돌기 reportRun.ts(server-only) · 깨움 app/api/cron/ai-auto-watch/route.ts(멈춤 점검 다음)
 *
 * - **무엇을**(N2·R9): 지난 보고 뒤로 새로 **들어온** 영수증 = `created_at` ∈ (since, until], state ≠ void. 결제일이 아니라 들어온 때 기준.
 *   구간 판정은 **inReportWindow 한 함수**(R6) — 시각은 마이크로초까지 견줌(DB 의 created_at 은 µs, Date 로 바꾸면 µs 가 잘려 경계가 흔들림).
 * - **구간 끝**(N13·R7) = 깨운 시각 − AI_REPORT_GRACE_MIN 분(가장 늦은 영수증 시각 아님). 첫 보고의 시작 = 그날 한국 00:00(R5).
 * - **글**(N6·N7·R17·R18): 서비스 이름은 서비스 사전 이름(vendors.ts — 사전에 없으면 '기타'). 이 파일이 받는 영수증 모양(AiReportReceipt)에는
 *   메일 주소·제목·보낸 곳·카드 끝자리·영수증 번호·메모·사람 이름·어사이드 원문(vendor_text·product) **칸이 아예 없음**. 앱에서도 '@' 를 거름.
 * - **원화**(R19): 줄마다 money.wonOf, 이번 달 합계·지난달 대비는 대시보드와 같은 aggregate.sumRows·deltaOf. 환율이 없으면 "환율 없음"(0원으로 섞지 않음).
 * - 이 파일은 lib/auth/session 을 import 하지 않음(깨움 경로 — 사람이 없음).
 */
import { deltaOf, sumRows } from './aggregate';
import { AI_AUTO_STALE_MIN } from './autoConfig';
import type { AiAutoRun, AiAutoTone, AiReportView, AiWatchLine } from './autoTypes';
import { dayLabel } from './autoWatch';
import { formatOriginal, formatWon, wonOf } from './money';
import type { AiDelta, AiFx, AiKind, AiReceiptState, AiSum, AiSumRow } from './types';
import { AI_KINDS, effectiveKind, vendorByKey } from './vendors';
import {
  AI_REPORT_GRACE_MIN,
  AI_REPORT_LINES_MAX,
  AI_REPORT_MESSAGE_MAX,
  AI_REPORT_ROOM,
  AI_WATCH_FIRST_CHECK,
  AI_WATCH_LAST_CHECK,
  type AiReportMode,
} from './watchConfig';

// ═════════════════════════ 타입 ═════════════════════════

/**
 * 보고에 쓰는 영수증 한 줄 — **이 칸들뿐**(store.readReportRows 가 이 모양으로 옮겨 담음). 글에 나갈 수 없는 칸(메일·제목·원문·카드·번호·메모)은
 * 일부러 없음(R18). kind 는 store 가 storedKind 로 바로잡은 규칙 종류, kindOverride 는 사람이 바꾼 종류.
 */
export type AiReportReceipt = {
  id: string;
  /** DB 글자 그대로(µs·시간대 포함 — 구간 판정용) */
  createdAt: string;
  state: AiReceiptState;
  vendorKey: string;
  kind: AiKind;
  kindOverride: AiKind | null;
  paidOn: string;
  currency: string;
  total: number;
  krwActual: number | null;
};

/** 보고 기록 표 한 줄(watchStore 가 DB 값을 이 모양으로) */
export type AiReportRecord = {
  day: string;
  mode: 'test' | 'on';
  receiptCount: number;
  sinceAt: string;
  untilAt: string;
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

/** 이번 달 합계·지난달 합계·대비 — 대시보드와 같은 함수로(R19) */
export type AiReportTotals = { month: string; cur: AiSum; prev: AiSum; delta: AiDelta };

// ═════════════════════════ 시각(한국 고정) ═════════════════════════

const KST = 9 * 3_600_000;
const minutesOf = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const kstMinutes = (ms: number) => {
  const d = new Date(ms + KST);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
/** 한국 'HH:MM' */
const hmOf = (ms: number) => new Date(ms + KST).toISOString().slice(11, 16);

const TS_RE = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}(?::?\d{2})?)?$/i;

/**
 * 시각 글자 → 1970 부터 마이크로초(정수). DB timestamptz 글자('2026-12-30T01:35:00.123456+00:00')·toISOString 글자 둘 다.
 * 시간대가 없거나 꼴이 다르면 null — **모르는 시각은 어느 구간에도 안 넣음**.
 */
export function reportMicros(iso: string): number | null {
  const m = TS_RE.exec(String(iso ?? '').trim());
  if (!m || !m[6]) return null;
  const tz = m[6].toUpperCase() === 'Z' ? 'Z' : m[6].length === 3 ? `${m[6]}:00` : m[6].includes(':') ? m[6] : `${m[6].slice(0, 3)}:${m[6].slice(3)}`;
  const base = Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}${tz}`);
  if (!Number.isFinite(base)) return null;
  const micro = Number((m[5] ?? '').padEnd(6, '0').slice(0, 6));
  return base * 1000 + micro;
}

/**
 * **구간 판정은 이 함수 하나**(R6) — (since, until]: since 와 같은 시각은 지난 보고에 들어간 것이라 빼고, until 과 같은 시각은 넣음.
 * 셋 중 하나라도 못 읽으면 false.
 */
export function inReportWindow(createdAt: string, sinceAt: string, untilAt: string): boolean {
  const c = reportMicros(createdAt);
  const s = reportMicros(sinceAt);
  const u = reportMicros(untilAt);
  return c !== null && s !== null && u !== null && c > s && c <= u;
}

/** 구간 끝 = 지금 − 여유(N13·R7). 줄을 만들 때 한 번 정하고 안 바꿈(ms 까지의 ISO) */
export function reportUntilAt(now: number): string {
  return new Date(now - AI_REPORT_GRACE_MIN * 60_000).toISOString();
}

/**
 * 구간 시작(R5·N15) — 가장 늦은 보고 줄의 until_at(**시험 줄이어도**). 줄이 하나도 없으면 그날 한국 00:00.
 */
export function reportSinceAt(latest: Pick<AiReportRecord, 'untilAt'> | null, today: string): string {
  if (latest && reportMicros(latest.untilAt) !== null) return latest.untilAt;
  return new Date(Date.parse(`${today}T00:00:00+09:00`)).toISOString();
}

/** 구간이 비어 있지 않은가(since < until) */
export function reportWindowOpen(sinceAt: string, untilAt: string): boolean {
  const s = reportMicros(sinceAt);
  const u = reportMicros(untilAt);
  return s !== null && u !== null && s < u;
}

/**
 * 이번 보고에 들어갈 영수증(R8 — 건수·글 목록·구간이 **이 목록 하나**에서). 뺀 줄 빼고, 구간 안만, 같은 id 는 한 번,
 * 결제일 늦은 것부터(같으면 늦게 들어온 것부터).
 */
export function pickReportReceipts(rows: readonly AiReportReceipt[], sinceAt: string, untilAt: string): AiReportReceipt[] {
  const seen = new Set<string>();
  const out: AiReportReceipt[] = [];
  for (const r of rows) {
    if (r.state === 'void' || seen.has(r.id) || !inReportWindow(r.createdAt, sinceAt, untilAt)) continue;
    seen.add(r.id);
    out.push(r);
  }
  return out.sort((a, b) => (a.paidOn !== b.paidOn ? (a.paidOn < b.paidOn ? 1 : -1) : (reportMicros(b.createdAt) ?? 0) - (reportMicros(a.createdAt) ?? 0)));
}

/** 마지막 깨움(11:40) 무렵부터인가(그 뒤 사람이 부른 것 포함) — 이때부터는 자동 받기가 도는 중이어도 기다리지 않음(N14). 멈춤 점검 isLastCheck 와 같은 10분 여유 */
export function reportIsLastWake(now: number): boolean {
  return kstMinutes(now) >= minutesOf(AI_WATCH_LAST_CHECK) - 10;
}

/**
 * 오늘 자동 받기가 아직 도는 중이라 보고를 미룰지(N14) — 멈춤 점검 planWatch 의 wait 와 **같은 근거**(오늘 'on' 실행 중 가장 새 것이
 * 'running' 이고 AI_AUTO_STALE_MIN 분 안). 단 마지막 깨움(11:40) 무렵부터는 끝났든 말든 보냄(그날 자동 받기분이 하루 늦게 가지 않게 10:40 만 기다림).
 */
export function reportShouldWait(x: { runs: readonly Pick<AiAutoRun, 'day' | 'mode' | 'status' | 'createdAt'>[]; today: string; now: number }): boolean {
  if (reportIsLastWake(x.now)) return false;
  const todays = x.runs.filter((r) => r.mode === 'on' && r.day === x.today);
  const newest = todays.reduce<(typeof todays)[number] | null>((a, b) => (!a || b.createdAt > a.createdAt ? b : a), null);
  if (!newest || newest.status !== 'running') return false;
  const started = Date.parse(newest.createdAt);
  return Number.isFinite(started) && x.now - started <= AI_AUTO_STALE_MIN * 60_000;
}

// ═════════════════════════ 합계(대시보드와 같은 함수) ═════════════════════════

/** 이번 달(결제일 기준)·지난달 줄 → 합계·대비. 줄은 store.readSumRows 가 읽은 것(뺀 줄은 sumRows 가 알아서 안 셈) */
export function reportTotals(input: { month: string; thisRows: readonly AiSumRow[]; lastRows: readonly AiSumRow[]; fx: AiFx }): AiReportTotals {
  const cur = sumRows(input.thisRows, input.fx);
  const prev = sumRows(input.lastRows, input.fx);
  return { month: input.month, cur, prev, delta: deltaOf(cur, prev) };
}

// ═════════════════════════ 카톡 글 ═════════════════════════

/** 짧은 원화 — `123만 원` · `2.9만 원` · `1.2억 원` · `9,800원` */
export function shortWonText(won: number): string {
  const n = Math.round(won);
  const one = (v: number) => (v >= 100 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString('ko-KR');
  if (Math.abs(n) >= 100_000_000) return `${one(n / 100_000_000)}억 원`;
  if (Math.abs(n) >= 10_000) return `${one(n / 10_000)}만 원`;
  return formatWon(n);
}

/** 서비스 이름 — **사전 이름만**(어사이드가 적은 원문은 안 씀, R18). 사전에 없으면 '기타' */
export function reportServiceName(vendorKey: string): string {
  return vendorByKey(vendorKey)?.name ?? '기타';
}

/** 줄 하나의 금액 글(R19 — wonOf) */
export function reportAmountText(r: Pick<AiReportReceipt, 'paidOn' | 'currency' | 'total' | 'krwActual'>, fx: AiFx): string {
  const w = wonOf(r, fx);
  if (w.won === null) return `${formatOriginal(r.total, r.currency)}(환율 없음)`;
  if (r.currency === 'KRW') return formatWon(w.won);
  if (w.basis === 'actual') return `${formatOriginal(r.total, r.currency)}(${formatWon(w.won)})`;
  return `${formatOriginal(r.total, r.currency)}(약 ${shortWonText(w.won)})`;
}

/** `· Vercel (인프라) — 12-29 · $20.00(약 2.9만 원) (확인 필요)` */
export function reportLine(r: AiReportReceipt, fx: AiFx): string {
  const kind = AI_KINDS[effectiveKind(r)]?.short ?? '';
  const md = /^\d{4}-\d{2}-\d{2}$/.test(r.paidOn) ? r.paidOn.slice(5) : '날짜 모름';
  return `· ${reportServiceName(r.vendorKey)}${kind ? ` (${kind})` : ''} — ${md} · ${reportAmountText(r, fx)}${r.state === 'check' ? ' (확인 필요)' : ''}`;
}

function sumWonText(s: AiSum): string {
  if (s.count === 0) return '0원';
  if (s.noWonCount === s.count) return '환율 없음';
  return `${s.estimated ? '약 ' : ''}${shortWonText(s.won)}`;
}

/** `이번 달 합계: 약 123만 원(12월 · 오늘까지) — 지난달 98만 원보다 ▲ 25%` (+ 환율 없는 건수) */
export function reportTotalLine(t: AiReportTotals): string {
  const monthNo = Number(t.month.slice(5, 7));
  const head = `이번 달 합계: ${sumWonText(t.cur)}(${monthNo}월 · 오늘까지)`;
  const prev = sumWonText(t.prev);
  const pct = `${Math.abs(t.delta.pct ?? 0).toLocaleString('ko-KR')}%`;
  const vs: Record<AiDelta['dir'], string> = {
    up: `지난달 ${prev}보다 ▲ ${pct}`,
    down: `지난달 ${prev}보다 ▼ ${pct}`,
    flat: `지난달 ${prev}과 비슷해요`,
    new: '지난달은 결제 없음',
    gone: `이번 달은 아직 없음(지난달 ${prev})`,
    none: '',
    unknown: '지난달 대비는 환율 없는 결제가 있어 못 봐요',
  };
  const noWon = t.cur.noWonCount > 0 ? ` · ${t.cur.noWonCount}건은 환율 없음` : '';
  return `${head}${vs[t.delta.dir] ? ` — ${vs[t.delta.dir]}` : ''}${noWon}`;
}

const lengthOf = (s: string) => [...s].length;
/** DB 검사(strpos(message,'@')=0)와 같은 약속 + 제어 문자 — 어떤 경로로도 안 나가게 */
const scrub = (s: string) => s.replace(/[@＠]/g, '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ');

/**
 * 카톡 글(N6) — **서버가 DB 값으로 이 함수 한 곳에서**, AI_REPORT_MESSAGE_MAX 자 안.
 * 줄은 AI_REPORT_LINES_MAX 까지, 넘으면 `외 n건`. 그래도 길면 **줄을 통째로 빼고 `외 n건` 을 늘림**(줄 중간을 자르지 않음 — R17).
 * receipts 는 pickReportReceipts 결과(건수 = 그 길이 — R8). origin = siteOrigin(requestOriginOf(headers)) — 비면 링크 대신 메뉴 이름.
 */
export function reportMessage(input: { receipts: readonly AiReportReceipt[]; fx: AiFx; totals: AiReportTotals; origin: string }): string {
  const { receipts, fx } = input;
  const n = receipts.length;
  const head = `[AI 결제 · 새 결제 ${n}건]`;
  const total = reportTotalLine(input.totals);
  const origin = String(input.origin ?? '').replace(/\/+$/, '');
  const link = /^https?:\/\/[^\s@]+$/i.test(origin) ? `확인: ${origin}/ai-subscription` : '확인: IT 웹앱 › 계약관리 › AI 구독 결제';
  const lines = receipts.map((r) => scrub(reportLine(r, fx)));

  const build = (shown: number, withLink: boolean): string => {
    const rest = n - shown;
    return [head, ...lines.slice(0, shown), ...(rest > 0 ? [`외 ${rest}건`] : []), total, ...(withLink ? [link] : [])].join('\n');
  };
  let text = '';
  for (let shown = Math.min(n, AI_REPORT_LINES_MAX); shown >= 0; shown--) {
    text = build(shown, true);
    if (lengthOf(text) <= AI_REPORT_MESSAGE_MAX) break;
  }
  if (lengthOf(text) > AI_REPORT_MESSAGE_MAX) text = build(0, false);
  // 마지막 안전장치 — 그래도 길면 끝 줄부터 통째로 뺌(머리 줄은 남김)
  const parts = text.split('\n');
  while (parts.length > 1 && lengthOf(parts.join('\n')) > AI_REPORT_MESSAGE_MAX) parts.pop();
  text = parts.join('\n');
  if (lengthOf(text) > AI_REPORT_MESSAGE_MAX) text = head;
  return scrub(text);
}

// ═════════════════════════ 대시보드 줄(N12) ═════════════════════════

const line = (tone: AiAutoTone, text: string): AiWatchLine => ({ tone, text });
/** 보내는 중 표시가 이보다 오래면 멈춘 것으로 봄(분) — 멈춤 알림·반출·공지와 같은 2분 */
const IN_FLIGHT_MIN = 2;

/**
 * 대시보드 자동 받기 상자의 한 줄 — `새 결제 카톡 보고(시험 — 카톡 안 감): 12-31 10:40 — 2건 …` / 보냄 / 갔는지 모름 [확인함].
 * 가장 최근 보고 줄 하나로(새 결제가 없는 날은 줄이 안 생기므로 "마지막 보고"가 며칠 전일 수 있음 — 정상).
 */
export function reportView(x: { mode: AiReportMode; noTable: boolean; latest: AiReportRecord | null; today: string; now: number }): AiReportView {
  const base = { mode: x.mode, noTable: x.noTable, message: '', confirm: null };
  const prefix = x.mode === 'test' ? '새 결제 카톡 보고(시험 — 카톡 안 감)' : '새 결제 카톡 보고';
  if (x.mode === 'off') return { ...base, line: line('muted', '새 결제 카톡 보고: 꺼져 있어요') };
  if (x.noTable) return { ...base, line: line('muted', `${prefix}: 준비 전이에요 — 순서표 75번 SQL 먼저`) };
  const rec = x.latest;
  if (!rec) return { ...base, line: line('muted', `${prefix}: 아직 보고한 적이 없어요 — 새 결제가 들어오면 평일 ${AI_WATCH_FIRST_CHECK}에 모아서 보내요`) };

  const created = Date.parse(rec.createdAt);
  const at = Number.isFinite(created) ? hmOf(created) : '';
  const when = rec.day === x.today ? `오늘 ${at}` : `마지막 보고 ${dayLabel(rec.day)} ${at}`;
  const head = `${prefix}: ${when} — ${rec.receiptCount}건`;
  const view = (tone: AiAutoTone, text: string, confirm: AiReportView['confirm'] = null): AiReportView => ({ ...base, line: line(tone, text), message: rec.message, confirm });

  if (rec.mode === 'test') return view('good', `${head}(시험이라 카톡은 안 보냈어요)`);
  if (rec.sentAt && rec.kakaoError === '') {
    const sent = Number.isFinite(Date.parse(rec.sentAt)) ? hmOf(Date.parse(rec.sentAt)) : '';
    return view('good', `${head}, 카톡 보냄 ${sent}${rec.kakaoConfirmedAt ? '(확인함)' : ''}`);
  }
  if (rec.kakaoError === 'in_flight') {
    const tried = Date.parse(rec.kakaoTriedAt ?? rec.sentAt ?? '');
    if (Number.isFinite(tried) && x.now - tried < IN_FLIGHT_MIN * 60_000) return view('muted', `${head}, 카톡 보내는 중이에요`);
  }
  if (rec.sentAt) {
    // 모름(uncertain_*) · 되돌리지 못함(revert_failed) · 보내는 중에 멈춤 — 사람이 카톡방을 보고 [확인함]
    return view('warn', `${head}, 카톡이 갔는지 모름 — 카톡방을 보고 [확인함]을 눌러 주세요`, { day: rec.day, updatedAt: rec.updatedAt });
  }
  if (rec.kakaoError.startsWith('rejected')) return view('bad', `${head}, 카톡을 못 보냈어요(확실히 안 감) — 이 ${rec.receiptCount}건은 다시 안 보내요, 아래 글을 복사해 붙여 넣어 주세요`);
  if (rec.room !== AI_REPORT_ROOM) return view('warn', `${head}, 보낼 방이 바뀌어 카톡을 안 보냈어요 — 아래 글을 복사해 붙여 넣어 주세요`);
  if (rec.day === x.today && kstMinutes(x.now) < minutesOf(AI_WATCH_LAST_CHECK)) return view('warn', `${head}, 카톡은 아직 안 보냈어요(${AI_WATCH_LAST_CHECK}에 이어서 보내요)`);
  return view('warn', `${head}, 카톡이 안 갔어요 — 아래 글을 복사해 붙여 넣어 주세요`);
}
