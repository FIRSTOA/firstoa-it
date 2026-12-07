'use server';

/**
 * ITAS 화면 액션 — 얇은 감싸기(설계 「①'-9」). async 함수만 export('use server').
 * 쓰는 곳 = 처리 표 it_itas_work 와 접수 줄 has_work 한 칸뿐(lib/itas/work.ts). CS 앱·'IT AS접수' 시트에는 아무것도 안 씀.
 * revalidatePath 는 부르지 않음(돌려준 값으로 화면이 갱신).
 * 로그인 붙일 때 같이 막을 곳: 이 파일 · /itas · /itas/[id] · /api/itas/import.
 */
import { loadItasList } from '@/lib/itas/listQuery';
import { loadItasDetail, openItasWork, saveItasWork } from '@/lib/itas/work';
import type { ItasListFilter, ItasWorkInput } from '@/lib/itas/types';

/** 화면이 보낸 필터를 믿지 않고 다듬음 */
function cleanFilter(f: ItasListFilter): ItasListFilter {
  const view = f?.view === 'done' || f?.view === 'all' ? f.view : 'open';
  const days = f?.days === 90 || f?.days === 365 ? f.days : 30;
  const q = typeof f?.q === 'string' ? f.q.slice(0, 100) : '';
  const handler = typeof f?.handler === 'string' ? f.handler.slice(0, 20) : '';
  return { view, days, q, handler };
}

export async function getItasList(f: ItasListFilter) {
  return loadItasList(cleanFilter(f));
}

export async function getItasDetail(id: string) {
  return loadItasDetail(typeof id === 'string' ? id : '');
}

export async function openItasTicket(id: string) {
  return openItasWork(typeof id === 'string' ? id : '');
}

export async function saveItasTicketWork(input: ItasWorkInput, expectedUpdatedAt: string) {
  return saveItasWork(input, typeof expectedUpdatedAt === 'string' ? expectedUpdatedAt : '');
}
