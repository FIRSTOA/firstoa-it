'use server';

/**
 * ITAS 🤖 AI 안내 — 저장된 안내 읽기만(AI 호출 0). 설계 docs/tasks/2026-12-11-itas-ai-guide-photos.md N4·N14.
 * AI 만들기는 서버 액션이 아니라 route POST /api/itas/ai(한 화면의 서버 액션은 차례로 돌아 [저장]이 멈추므로).
 * async 함수만 export('use server'). 같은 사이트 요청만(isSameSiteRequest). revalidatePath 없음.
 * 로그인 붙일 때 같이 막을 곳(N36): 이 파일 · /api/itas/ai.
 */
import { headers } from 'next/headers';
import { readItasGuide, type ItasGuideState } from '@/lib/itas/ai';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { requireUser } from '@/lib/auth/session';

/** 상세 AI 상자가 열 때 1번 — 최근 성공 안내 + 오늘 셈 + 진행 중 여부 */
export async function getItasGuide(ticketId: string): Promise<ItasGuideState> {
  await requireUser();
  if (!isSameSiteRequest(await headers())) return { ok: false, code: 'not_found', error: '이 앱 화면에서만 볼 수 있어요' };
  return readItasGuide(typeof ticketId === 'string' ? ticketId : '');
}
