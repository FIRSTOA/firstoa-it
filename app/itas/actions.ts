'use server';

/**
 * ITAS 화면 액션 — 얇은 감싸기(설계 「①'-9」 + ② docs/tasks/2026-12-10-itas-window.md §6·§10). async 함수만 export('use server').
 * 쓰는 곳 = 처리 표 it_itas_work 와 접수 줄 has_work 한 칸(lib/itas/work.ts) + CS 로 보내기(lib/itas/push.ts 한 길 — it_itas_push 만 씀).
 * CS 로 보내기가 시작하는 곳은 이 파일 둘뿐(C7): ⓐ saveItasTicketWork 저장 **성공** 뒤 after() 의 runItasAutoPush ⓑ 사람 단추 pushItasTicketNow.
 * 실패 뒤 자동 재시도 없음. revalidatePath 는 부르지 않음(돌려준 값으로 화면이 갱신).
 * 로그인 붙일 때 같이 막을 곳: 이 파일(**getItasSimilar**(③-a 비슷한 접수 — 읽기만)·**saveItasTicketWork — 저장이 CS 에 씀**·pushItasTicketNow·getItasTicketPush) · /itas · /itas/[id] · /api/itas/import.
 */
import { after } from 'next/server';
import { runItasCalendarOnSave } from '@/lib/itas/calendar';
import { ITAS_CAL_SAVE_MODE } from '@/lib/itas/calendarConfig';
import { loadItasList } from '@/lib/itas/listQuery';
import { loadItasSimilar, type ItasSimilarResult } from '@/lib/itas/similarQuery';
import { pushItasNow, queueItasPush, readItasPush, runItasAutoPush } from '@/lib/itas/push';
import type { ItasPushViewFull, PushNowResultFull } from '@/lib/itas/pushPlan';
import type { ItasListFilter, ItasWorkInput, PushNowInput } from '@/lib/itas/types';
import { loadItasDetail, openItasWork, saveItasWork } from '@/lib/itas/work';
import { requireUser } from '@/lib/auth/session';

/** 화면이 보낸 필터를 믿지 않고 다듬음 */
function cleanFilter(f: ItasListFilter): ItasListFilter {
  const view = f?.view === 'done' || f?.view === 'all' ? f.view : 'open';
  const days = f?.days === 90 || f?.days === 365 ? f.days : 30;
  const q = typeof f?.q === 'string' ? f.q.slice(0, 100) : '';
  const handler = typeof f?.handler === 'string' ? f.handler.slice(0, 20) : '';
  return { view, days, q, handler };
}

export async function getItasList(f: ItasListFilter) {
  await requireUser();
  return loadItasList(cleanFilter(f));
}

export async function getItasDetail(id: string) {
  await requireUser();
  return loadItasDetail(typeof id === 'string' ? id : '');
}

export async function openItasTicket(id: string) {
  await requireUser();
  return openItasWork(typeof id === 'string' ? id : '');
}

/**
 * 저장(M41) — ① saveItasWork(조건부 update) ② 성공이면 queueItasPush(우리 표에 차례 — 스위치·시험 대상·이름·보낼 곳 확인)
 * ③ 저장 응답 바로(CS 를 안 기다림) ④ 차례에 넣었으면 after() 로 runItasAutoPush(잠금 → 키 조회 → R2 — 상세 page maxDuration 120 안).
 * 저장 실패면 차례·after() 0. 차례 넣기 실패(표 없음 등)는 push 상자로만 알림 — 저장 결과를 실패로 돌리지 않음(§12-3 8).
 * filledHandler(처리자를 비워 저장해 저장하는 사람으로 채운 이름 — '' 면 안 채움, X12)와 work(채운 값·updated_at)를 그대로 돌려줌 — 화면이 폼을 이 값으로 다시 맞춤.
 */
export async function saveItasTicketWork(input: ItasWorkInput, expectedUpdatedAt: string) {
  await requireUser();
  const res = await saveItasWork(input, typeof expectedUpdatedAt === 'string' ? expectedUpdatedAt : '');
  if (!res.ok) return res;
  const by = typeof input?.by === 'string' ? input.by : '';
  const q = await queueItasPush(res.work.ticketId, res.work.updatedAt, by);
  if (q.run) {
    const ticketId = res.work.ticketId;
    after(() => runItasAutoPush(ticketId, by));
  }
  // 네이버 IT 캘린더 완료 표시·제목 앞 처리자 이름(설계 docs/tasks/2026-12-18-itas-calendar-sheet.md — C1·C12·C27) — CS 보내기 after() 와 따로,
  // 스위치가 꺼져 있으면 아예 안 붙임. 응답 뒤라 저장 결과·CS 보내기에 영향 0, 안에서 requireUser 안 부름, 예외는 code 만 로그.
  if (ITAS_CAL_SAVE_MODE !== 'off') {
    const calTicketId = res.work.ticketId;
    after(async () => {
      try {
        await runItasCalendarOnSave(calTicketId, by);
      } catch {
        console.warn('[itas-cal] 저장 뒤 멈춤 code=exception');
      }
    });
  }
  return { ...res, push: q.push };
}

/**
 * [CS 로 다시 보내기]·[그래도 보내기] — 그 요청 안에서 끝까지(키 25초 + R2 30초). 보낸 뒤 접수를 다시 읽어 같이 돌려줌.
 * include·seen 은 push.ts 가 다듬음(seen 은 "그 사이 CS 가 또 바뀌었나" 확인에만 — before 로 쓰지 않음).
 */
export async function pushItasTicketNow(input: PushNowInput): Promise<PushNowResultFull> {
  await requireUser();
  const r = await pushItasNow(input);
  if (!r.ok) return r;
  const d = await loadItasDetail(typeof input?.ticketId === 'string' ? input.ticketId : '');
  const ticket = d && 'ticket' in d ? d.ticket : null;
  return { ok: true, push: r.push, ticket };
}

/** 보내기 상자 다시 읽기(화면이 저장 뒤 3초마다 최대 120초) — 우리 표 한 줄만, CS 호출 0. held 포함(상세 전용) */
export async function getItasTicketPush(id: string): Promise<ItasPushViewFull | null> {
  await requireUser();
  const tid = typeof id === 'string' ? id : '';
  const m = await readItasPush([tid], { withHeld: true });
  return m.get(tid.toLowerCase()) ?? null;
}

/** ③-a 비슷한 지난 접수 — 읽기만(우리 DB). 상세가 열릴 때 1번 + 🔄 만 부름. 자동 새로 고침·받기·저장에 붙이지 않음 */
export async function getItasSimilar(ticketId: string): Promise<ItasSimilarResult> {
  await requireUser();
  return loadItasSimilar(typeof ticketId === 'string' ? ticketId : '');
}
