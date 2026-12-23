/**
 * AI 구독 결제 — 매일 자동 받기가 **무엇을 읽을지**(메일함마다 최근 5일 + 밀린 날)와 어디까지 읽었는지. 순수(시계·DB 없음, 오늘은 인자).
 * 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §4-2.
 *
 * 다 읽은 날 = 그 메일함을 done 으로 끝낸 실행이 **그 다음 날 이후에** 읽은 날만(읽던 그날은 아직 안 끝난 날).
 *   - 저장까지 켠('on') 실행만 — 시험 실행은 영수증을 안 넣었으므로 안 침. 통째로 남겨 둔 실행(held_all)은 줄이 남겨 둠에 있으니 침.
 *   - 사람이 붙여 넣은 묶음도 같은 규칙(지메일 묶음 = 지메일 전부, 시작일을 모르는 묶음은 안 침).
 */
import { nextPaymentOf, serviceKeyOf } from './aggregate';
import { AI_AUTO_BY, AI_AUTO_LATE_DAYS, AI_AUTO_LOOKBACK_DAYS, AI_AUTO_OVERDUE_DAYS, AI_AUTO_RECENT_DAYS, AI_CHATGPT_EVERY_DAY } from './autoConfig';
import { AI_AUTO_BOXES, AI_BOX_CHATGPT, AI_BOX_DAUM, AI_BOX_NEW, mailboxOfBox } from './autoTypes';
import type { AiAutoBox, AiAutoPeriod, AiAutoRun } from './autoTypes';
import { nextBusinessDay } from '@/lib/businessDay';
import { addDaysYmd, kstTodayYmd } from '@/lib/contracts/renewal';
import type { AiBatchRow, AiKind, AiReceiptState } from './types';
import { effectiveKind, vendorName } from './vendors';

export type AiPeriodRun = Pick<AiAutoRun, 'id' | 'day' | 'mode' | 'status' | 'boxes'>;
export type AiPeriodBatch = Pick<AiBatchRow, 'mailboxes' | 'periodFrom' | 'periodTo' | 'collectedAt' | 'uploadedAt' | 'uploadedBy' | 'counts'>;

const finished = (r: Pick<AiAutoRun, 'status'>) => r.status === 'saved' || r.status === 'held_all';

/** 끝난 실행 중 가장 새것(runs 는 순서 상관없음) */
export function lastFinished<T extends Pick<AiAutoRun, 'status' | 'mode' | 'createdAt'>>(runs: readonly T[], mode: 'test' | 'on'): T | null {
  return runs.filter((r) => r.mode === mode && finished(r)).reduce<T | null>((a, b) => (!a || b.createdAt > a.createdAt ? b : a), null);
}

/** 그 메일함을 다 읽은 날들(오늘 앞 60일 안) */
export function readDaysOf(box: AiAutoBox, runs: readonly AiPeriodRun[], batches: readonly AiPeriodBatch[], today: string): Set<string> {
  const out = new Set<string>();
  const oldest = addDaysYmd(today, -AI_AUTO_LOOKBACK_DAYS);
  /** from ~ to 중 readOn 보다 앞의 날 */
  const add = (from: string, to: string, readOn: string) => {
    for (let d = from < oldest ? oldest : from; d <= to && d < readOn && d < today; d = addDaysYmd(d, 1)) out.add(d);
  };
  for (const r of runs) {
    if (r.mode !== 'on' || !finished(r)) continue;
    const b = r.boxes.find((x) => x.box === box);
    if (b?.done) for (const p of b.periods) add(p.from, p.to, r.day);
  }
  const mailbox = mailboxOfBox(box);
  for (const b of batches) {
    // 자동 받기가 만든 묶음은 위 실행 기록이 메일함마다 더 정확히 앎(지메일 하나만 본 날을 전부 본 것으로 치지 않게)
    if (!mailbox || b.uploadedBy === AI_AUTO_BY || b.counts.incomplete === 1 || !b.mailboxes.includes(mailbox) || !b.periodFrom) continue;
    const uploaded = kstTodayYmd(Date.parse(b.uploadedAt));
    const collected = b.collectedAt ? kstTodayYmd(Date.parse(b.collectedAt)) : uploaded;
    add(b.periodFrom, b.periodTo ?? uploaded, collected < uploaded ? collected : uploaded);
  }
  return out;
}

/** 늘 다시 읽는 최근 기간(오늘 포함) */
export function recentPeriod(today: string): AiAutoPeriod {
  return { from: addDaysYmd(today, 1 - AI_AUTO_RECENT_DAYS), to: today };
}

/** 밀린 날 — 최근 기간 앞 60일 안에서 처음으로 안 읽은 날부터 maxDays(기본 13일) 안의 마지막 안 읽은 날까지. 없으면 null */
export function latePeriod(read: ReadonlySet<string>, today: string, maxDays: number = AI_AUTO_LATE_DAYS): AiAutoPeriod | null {
  const last = addDaysYmd(today, -AI_AUTO_RECENT_DAYS);
  let from: string | null = null;
  let to = '';
  for (let d = addDaysYmd(today, -AI_AUTO_LOOKBACK_DAYS); d <= last; d = addDaysYmd(d, 1)) {
    if (read.has(d)) continue;
    from ??= d;
    if (d > addDaysYmd(from, maxDays - 1)) break;
    to = d;
  }
  return from ? { from, to } : null;
}

/**
 * 메일함마다 밀린 날(2026-12-23) — ChatGPT 결제 화면은 날짜로 검색하는 메일함이 아니라 **청구서 목록 한 장**이라
 * 한 번 열면 밀린 기간이 다 보임 → 13일씩 나누지 않고 60일 안 밀린 날 전체를 한 번에 맡김(사용자 "밀린날을 메우는중 계속 뜨네").
 * 메일함(지메일·다음메일)은 검색 결과가 잘려 빠지지 않게 예전처럼 13일씩.
 */
export function lateFor(box: AiAutoBox, read: ReadonlySet<string>, today: string): AiAutoPeriod | null {
  return latePeriod(read, today, box === AI_BOX_CHATGPT ? AI_AUTO_LOOKBACK_DAYS : AI_AUTO_LATE_DAYS);
}

/** 이 날까지 빈 날 없이 읽음(어제가 가장 늦음). 60일 앞부터 이미 비었으면 null */
export function readThrough(read: ReadonlySet<string>, today: string): string | null {
  const oldest = addDaysYmd(today, -AI_AUTO_LOOKBACK_DAYS);
  let d = oldest;
  while (d < today && read.has(d)) d = addDaysYmd(d, 1);
  return d === oldest ? null : addDaysYmd(d, -1);
}

/**
 * 아는 메일함(안 나오면 "못 봤음") — 한 번이라도 나온 것(저장된 목록 + 최근 실행, 시험 포함)과 늘 보는 다음메일·ChatGPT 결제 화면.
 * 번호 없는 `새 지메일` 과 사람이 [이제 안 봄]을 누른 것은 뺌. 개수는 어디에도 안 박음.
 */
export function knownBoxes(stored: readonly { box: AiAutoBox; retired: boolean }[], runs: readonly Pick<AiAutoRun, 'boxes'>[]): AiAutoBox[] {
  const seen = new Set<AiAutoBox>([AI_BOX_DAUM, AI_BOX_CHATGPT, ...stored.map((b) => b.box)]);
  // 답에 나온 것만(서버가 붙인 "이번에 안 봤어요"는 전에 이미 나온 것이라 다시 셀 필요 없음)
  for (const r of runs) for (const b of r.boxes) if (b.why !== 'not_reported') seen.add(b.box);
  for (const b of stored) if (b.retired) seen.delete(b.box);
  seen.delete(AI_BOX_NEW);
  return AI_AUTO_BOXES.filter((b) => seen.has(b));
}

/** 오늘 ChatGPT 결제 화면을 볼 날인지(AI_CHATGPT_EVERY_DAY 를 끄면 월요일과 구독료 예정일 앞뒤 하루만) */
export function chatgptDay(today: string, dueOn: string | null, everyDay: boolean = AI_CHATGPT_EVERY_DAY): boolean {
  if (everyDay || new Date(`${today}T00:00:00Z`).getUTCDay() === 1) return true;
  return dueOn !== null && today >= addDaysYmd(dueOn, -1) && today <= addDaysYmd(dueOn, 1);
}

/** last 다음 날부터 until 까지 영업일 수(주말만 뺌 — 공휴일은 모름) */
export function businessDaysAfter(last: string, until: string): number {
  let n = 0;
  for (let d = nextBusinessDay(last); d <= until; d = nextBusinessDay(d)) n++;
  return n;
}

// ───────── 다달이 오던 결제가 안 보임 ─────────

export type AiDueRow = {
  vendorKey: string;
  kind: AiKind;
  kindOverride: AiKind | null;
  state: AiReceiptState;
  fromDomain: string;
  paidOn: string;
};
export type AiOverdueService = { vendorKey: string; name: string; on: string };

/**
 * 다달이 오던 구독·인프라 결제가 예정일 + 5일이 지나도 없음. 주기가 한 달 꼴일 때만(nextPaymentOf — 짐작하지 않음), 한 주기 넘게 지나면 끊은 것으로 보고 뺌.
 * 메일로 안 오는 것(ChatGPT 화면에서 옮긴 줄 — 보낸 곳 없음)은 메일함을 다시 찾아도 없으므로 뺌.
 */
export function overdueServices(rows: readonly AiDueRow[], today: string): AiOverdueService[] {
  const groups = new Map<string, AiDueRow[]>();
  for (const r of rows) {
    const kind = effectiveKind(r);
    if (r.state === 'void' || !r.vendorKey || !r.fromDomain || (kind !== 'sub' && kind !== 'infra')) continue;
    const key = serviceKeyOf({ ...r, vendorText: '', currency: '', total: 0, krwActual: null, seats: null, cardLast4: '' });
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const out = new Map<string, AiOverdueService>();
  for (const list of groups.values()) {
    const next = nextPaymentOf(list.map((r) => r.paidOn), today);
    if (next.cycle !== 'monthly' || !next.nextOn || next.overdueDays <= AI_AUTO_OVERDUE_DAYS) continue;
    const { vendorKey } = list[0];
    if (!out.has(vendorKey)) out.set(vendorKey, { vendorKey, name: vendorName(vendorKey), on: next.nextOn });
  }
  return [...out.values()].sort((a, b) => (a.on < b.on ? -1 : 1));
}

/** 전용 화면의 "더 찾아볼 서비스" — 서비스마다 한 번만(예정일+6일 뒤로 같은 모드의 끝난 실행이 이미 있으면 그때 찾아본 것) */
export function extraSearches(list: readonly AiOverdueService[], runs: readonly AiPeriodRun[], mode: 'test' | 'on'): { name: string; from: string; to: string }[] {
  return list
    .filter((s) => !runs.some((r) => r.mode === mode && finished(r) && r.day > addDaysYmd(s.on, AI_AUTO_OVERDUE_DAYS)))
    .map((s) => ({ name: s.name, from: addDaysYmd(s.on, -3), to: addDaysYmd(s.on, AI_AUTO_OVERDUE_DAYS) }));
}
