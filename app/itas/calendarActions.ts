'use server';

/**
 * ITAS 📅 네이버 일정 상자 액션 — 얇은 감싸기(설계 docs/tasks/2026-12-18-itas-calendar-sheet.md §5 · C12·C28). async 함수만 export('use server').
 * 첫 줄 requireUser + 같은 사이트 요청만(isSameSiteRequest). 스위치는 lib/itas/calendar.ts 가 서버에서 다시 확인(C28).
 * revalidatePath 없음(돌려준 값으로 상자가 갱신), 던지지 않고 결과 값으로 돌려줌.
 * 로그인 붙일 때 같이 막을 곳: 이 파일 전부.
 */
import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { nextBusinessDay } from '@/lib/businessDay';
import { moveItasCalendar, readItasCalendar, retryItasCalendarOnSave, type CalFail, type CalReadResult } from '@/lib/itas/calendar';
import { isYmd, type CalLine, type ItasCalendarView, type MoveState } from '@/lib/itas/calendarPlan';
import { readItasStall } from '@/lib/itas/stallStore';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';

const DENIED = { ok: false as const, code: 'invalid' as const, error: '이 앱 화면에서만 할 수 있어요.' };
const BROKEN = { ok: false as const, code: 'db_error' as const, error: '네이버 일정 상자를 다루지 못했어요 — 잠시 뒤 다시 해 주세요.' };

async function allowed(): Promise<boolean> {
  return isSameSiteRequest(await headers());
}
const s = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * 날짜 칸 기본값 — 멈춘 이유 '방문 약속' 날짜가 옮길 수 있는 범위(오늘~끝 날) 안이면 그 날, 아니면 다음 영업일(주말만 건너뜀).
 * 방문 약속 날짜는 화면 기본값으로만 씀(바깥에 안 감 — 누르기 전엔 안 옮김).
 */
async function defaultDateOf(ticketId: string, view: ItasCalendarView): Promise<string> {
  const fallback = nextBusinessDay(view.today);
  try {
    const st = await readItasStall(ticketId);
    const p = st.ok && st.stall && st.stall.reason === 'visit' ? st.stall.promiseDate : null;
    if (p && isYmd(p) && p >= view.today && p <= view.maxDate) return p;
  } catch {
    // 멈춘 이유를 못 읽어도 상자는 뜸(기본값만 다음 영업일)
  }
  return fallback <= view.maxDate ? fallback : view.today;
}

/** 상자 읽기 — naver=false 면 우리 표만(저장 직후 3초마다, 네이버 0) */
export async function getItasCalendar(ticketId: string, opts?: { naver?: boolean }): Promise<CalReadResult | typeof DENIED> {
  await requireUser();
  if (!(await allowed())) return DENIED;
  try {
    const naver = opts?.naver !== false;
    const res = await readItasCalendar(s(ticketId), { naver });
    if (!res.ok || !naver) return res;
    return { ok: true, view: { ...res.view, defaultDate: await defaultDateOf(s(ticketId), res.view) } };
  } catch {
    return BROKEN;
  }
}

export type ItasCalMoveReply =
  | { ok: true; state: MoveState; line: CalLine | null; view: ItasCalendarView | null }
  | CalFail
  | typeof DENIED;

/** [이 날짜로 옮기기] — date = 고른 날, seenDate = 상자가 네이버에서 읽어 보여 준 날짜, by = "저장하는 사람" */
export async function moveItasCalendarDate(ticketId: string, date: string, seenDate: string, by: string): Promise<ItasCalMoveReply> {
  await requireUser();
  if (!(await allowed())) return DENIED;
  try {
    const res = await moveItasCalendar(s(ticketId), s(date), s(seenDate), s(by));
    if (!res.ok) return res;
    const again = await readItasCalendar(s(ticketId), { naver: true });
    const view = again.ok ? { ...again.view, defaultDate: await defaultDateOf(s(ticketId), again.view) } : null;
    return { ok: true, state: res.state, line: res.line, view };
  } catch {
    return BROKEN;
  }
}

export type ItasCalRetryReply =
  | { ok: true; done: CalLine | null; title: CalLine | null; view: ItasCalendarView | null }
  | CalFail
  | typeof DENIED;

/** [이름 붙이기·완료 표시 다시 하기] — 사람이 누를 때만(자동 재시도 0) */
export async function retryItasCalendar(ticketId: string, by: string): Promise<ItasCalRetryReply> {
  await requireUser();
  if (!(await allowed())) return DENIED;
  try {
    const res = await retryItasCalendarOnSave(s(ticketId), s(by));
    if (!res.ok) return res;
    const again = await readItasCalendar(s(ticketId), { naver: true });
    const view = again.ok ? { ...again.view, defaultDate: await defaultDateOf(s(ticketId), again.view) } : null;
    return { ok: true, done: res.done, title: res.title, view };
  } catch {
    return BROKEN;
  }
}
