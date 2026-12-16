/**
 * AI 구독 결제 — 자동 받기가 **조용히 멈추지 않았는지**(홈·대시보드가 같은 글). 순수(시계 없음 — 오늘·지금 시는 인자).
 * 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §7-2. 멈춤은 영업일로만 셈(공휴일은 모름 — 연휴엔 뜰 수 있음).
 * 지금 스위치와 같은 모드의 실행만 봄 — 시험('test')일 때는 "시험 중"(멈춤 알림 없음), 못 본 메일함 같은 것은 시험에서도 alerts 로.
 */
import { AI_AUTO_LATE_HOUR, AI_AUTO_STALE_MIN, AI_DAILY_PROMPT_VERSION, type AiAutoMode } from './autoConfig';
import { businessDaysAfter, lastFinished } from './autoPeriod';
import { AI_AUTO_WHY_TEXT, AI_BOX_NEW } from './autoTypes';
import type { AiAutoAlert, AiAutoBox, AiAutoBoxView, AiAutoRun, AiAutoTone } from './autoTypes';
import type { AiSignal } from './outlookTypes';
import { vendorName } from './vendors';
import { addDaysYmd, kstTodayYmd } from '@/lib/contracts/renewal';

/** 못 본 채 지난 영업일이 이보다 많으면 빨강 */
const BOX_BAD_DAYS = 3;
/** 결제 실패 메일을 알리는 날 수 */
const PAYMENT_FAILED_DAYS = 7;

const day = (ymd: string) => `${Number(ymd.slice(5, 7))}월 ${Number(ymd.slice(8))}일`;
const hm = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(11, 16);
/** `오늘 10:20` · `12월 15일 10:20`(한국 시각) */
export function whenText(iso: string, today: string): string {
  const d = kstTodayYmd(Date.parse(iso));
  return `${d === today ? '오늘' : d === addDaysYmd(today, -1) ? '어제' : day(d)} ${hm(iso)}`;
}

/** 메일함마다 마지막으로 다 본 실행 뒤로 지난 영업일 — runs 안에 없으면 null */
export function daysMissedOf(box: AiAutoBox, runs: readonly AiAutoRun[], mode: 'test' | 'on', today: string): number | null {
  const last = runs.filter((r) => r.mode === mode && (r.status === 'saved' || r.status === 'held_all') && r.boxes.some((b) => b.box === box && b.done)).map((r) => r.day).sort().at(-1);
  return last ? businessDaysAfter(last, today) : null;
}

export type AiHealthInput = {
  mode: AiAutoMode;
  noTable: boolean;
  today: string;
  /** 지금 몇 시(한국, 0~23) · 지금(ms) */
  hour: number;
  now: number;
  /** 최근 실행(순서 상관없음) */
  runs: readonly AiAutoRun[];
  boxes: readonly Pick<AiAutoBoxView, 'box' | 'alias' | 'retired' | 'done' | 'why' | 'readTo' | 'daysMissed'>[];
  openHolds: number;
  signals: readonly AiSignal[];
  /** 안 보이는 다달이 결제 이름(모르면 빈 목록 — 마지막 실행이 센 수로 대신) */
  overdue: readonly { name: string }[];
};

export function autoHealth(x: AiHealthInput): { tone: AiAutoTone; line: string; alerts: AiAutoAlert[] } {
  if (x.mode === 'off') return { tone: 'muted', line: '자동 받기 꺼져 있음', alerts: [] };
  if (x.noTable) return { tone: 'muted', line: '자동 받기 준비 전(순서표 53번 SQL)', alerts: [] };
  const { mode, today } = x;
  const bad: AiAutoAlert[] = [];
  const warn: AiAutoAlert[] = [];
  const mine = x.runs.filter((r) => r.mode === mode);
  const last = lastFinished(mine, mode);
  const newest = mine.reduce<AiAutoRun | null>((a, b) => (!a || b.createdAt > a.createdAt ? b : a), null);

  if (mode === 'on') {
    // 오늘은 오후 2시가 지나야 "안 돌았다"고 봄
    const until = x.hour >= AI_AUTO_LATE_HOUR ? today : addDaysYmd(today, -1);
    const gap = last ? businessDaysAfter(last.day, until) : 0;
    if (!last) warn.push({ code: 'never', tone: 'warn', text: '저장을 켠 뒤로 자동 받기가 아직 한 번도 안 돌았어요' });
    else if (gap >= 2) bad.push({ code: 'stopped', tone: 'bad', text: '자동 받기가 멈췄어요 — PC·어사이드를 확인해 주세요' });
    else if (gap === 1) {
      const isToday = businessDaysAfter(last.day, addDaysYmd(today, -1)) === 0;
      warn.push({ code: 'not_yet', tone: 'warn', text: isToday ? '오늘 자동 받기가 아직이에요' : '지난 영업일에 자동 받기가 안 돌았어요 — 다음 실행이 저절로 메워요' });
    }
  }
  const failedOn = [...new Set(x.signals.filter((s) => s.type === 'payment_failed' && s.date > addDaysYmd(today, -PAYMENT_FAILED_DAYS)).map((s) => vendorName(s.vendorKey)))];
  if (failedOn.length) bad.push({ code: 'payment_failed', tone: 'bad', text: `결제 실패 메일이 왔어요 — ${failedOn.join(', ')}` });

  if (newest && newest !== last) {
    const stale = newest.status === 'running' && x.now - Date.parse(newest.createdAt) > AI_AUTO_STALE_MIN * 60_000;
    if (newest.status === 'failed' || stale) warn.push({ code: 'failed', tone: 'warn', text: `${whenText(newest.createdAt, today)} 실행이 실패했어요 — 다음 실행이 다시 읽어요` });
  }
  if (last) {
    if (last.counts.hold_lost > 0) bad.push({ code: 'hold_lost', tone: 'bad', text: `남겨 둘 영수증 ${last.counts.hold_lost}건을 적지 못했어요 — 영수증 넣기에서 손으로 넣어 주세요` });
    for (const b of x.boxes) {
      if (b.retired || b.done !== false) continue;
      // 한 번도 다 본 적이 없으면 최근 실행이 얼마나 쌓였는지로
      const missed = b.daysMissed ?? businessDaysAfter(addDaysYmd(mine.map((r) => r.day).sort()[0], -1), today);
      const since = b.readTo ? `(${day(addDaysYmd(b.readTo, 1))}부터 밀림)` : '';
      const one: AiAutoAlert = {
        code: `box:${b.box}`,
        tone: missed > BOX_BAD_DAYS ? 'bad' : 'warn',
        text: `${b.box}${b.alias ? ` (${b.alias})` : ''} — ${AI_AUTO_WHY_TEXT[b.why] || AI_AUTO_WHY_TEXT.not_finished}${mode === 'on' ? since : ''}`,
      };
      (one.tone === 'bad' ? bad : warn).push(one);
    }
    if (last.boxes.some((b) => b.box === AI_BOX_NEW)) warn.push({ code: 'new_gmail', tone: 'warn', text: '목록에 없는 지메일이 있어요 — 지시문에 번호를 더해 주세요' });
  }
  if (x.overdue.length) for (const o of x.overdue) warn.push({ code: `overdue:${o.name}`, tone: 'warn', text: `${o.name} 이번 달 결제가 안 보여요` });
  else if (last && last.counts.overdue > 0) warn.push({ code: 'overdue', tone: 'warn', text: `다달이 오던 결제 ${last.counts.overdue}곳이 안 보여요` });
  if (x.openHolds > 0) warn.push({ code: 'holds', tone: 'warn', text: `남겨 둔 영수증 ${x.openHolds}건 — 넣을지 버릴지 골라 주세요` });
  if (last) {
    if (last.counts.unreadable > 0) warn.push({ code: 'unreadable', tone: 'warn', text: `못 읽은 영수증 ${last.counts.unreadable}줄 — 메일에서 확인해 영수증 넣기에서 넣어 주세요` });
    if (last.promptVersion !== null && last.promptVersion < AI_DAILY_PROMPT_VERSION) warn.push({ code: 'old_prompt', tone: 'warn', text: '지시문이 옛 판이에요 — 다시 복사해 루틴에 넣어 주세요' });
  }

  const alerts = [...bad, ...warn];
  if (mode === 'test') {
    return { tone: 'muted', line: last ? `시험 중 — 마지막 시험 ${whenText(last.createdAt, today)}(저장은 안 해요)` : '시험 중 — 아직 시험한 적이 없어요', alerts };
  }
  if (!alerts.length) return { tone: 'good', line: `${whenText(last!.createdAt, today)}에 받았어요`, alerts };
  const top = alerts[0];
  const missed = alerts.filter((a) => a.code.startsWith('box:')).length;
  const line = !top.code.startsWith('box:') ? top.text : `일부만 — 못 본 곳 ${missed}${top.tone === 'bad' ? '(사흘 넘게)' : ''}`;
  return { tone: top.tone, line, alerts };
}
