'use server';

/**
 * ITAS 멈춘 이유 액션 — async 함수만 export('use server'). 설계 docs/tasks/2026-12-11-stalled-reasons.md §5-3 · ST5.
 * 쓰는 곳 = 새 표 it_itas_stall 하나(lib/itas/stallStore.ts). CS·시트·네이버·카톡 호출 0 — 이유만 바꿔도 CS 로 보내기가 안 돎
 * (after()·queueItasPush·revalidatePath 없음, 돌려준 값으로 화면이 갱신).
 * 로그인 붙일 때 같이 막을 곳: 이 파일 전부(메모에 이름·전화가 섞일 수 있음).
 */
import { readItasStall, saveItasStall } from '@/lib/itas/stallStore';
import type { StallInput } from '@/lib/itas/stall';
import { requireUser } from '@/lib/auth/session';

export async function getItasStall(ticketId: string) {
  await requireUser();
  return readItasStall(typeof ticketId === 'string' ? ticketId : '');
}

/** 화면이 보낸 값을 믿지 않고 stallStore 가 다시 검사함 */
export async function saveItasTicketStall(input: StallInput, expectedUpdatedAt: string) {
  await requireUser();
  return saveItasStall(input, typeof expectedUpdatedAt === 'string' ? expectedUpdatedAt : '');
}
