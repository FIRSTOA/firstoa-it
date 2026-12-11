'use server';

/**
 * 영업 확인서 목록의 "📥 반출 끝 / 반출 1/2" 표시를 위한 읽기 액션. 설계 docs/tasks/2026-12-01-withdrawal-confirm-image.md R6~R10.
 * **읽기만** — it_sales_*·반출 표·카톡·시트 어디에도 안 씀. 계산은 lib/withdrawal/returnProgressSource.ts 가 함.
 * 화면은 목록을 열 때·🔄·날짜 받기·다시 읽은 뒤에만 부름(1분 자동 새로 고침엔 안 붙임 — 전송량). 로그·응답엔 값 없음.
 * 'use server' 파일이라 async 함수만 export.
 * 로그인 붙일 때 같이 막을 곳(연락처는 안 보내지만 반출 보고 id 가 감).
 */
import { isConfirmId } from '@/lib/withdrawal/confirmMatch';
import type { ReturnDone } from '@/lib/withdrawal/returnProgress';
import { RETURN_PROGRESS_MAX_IDS, returnProgressForConfirms } from '@/lib/withdrawal/returnProgressSource';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { requireUser } from '@/lib/auth/session';

type WithdrawalProgressResult = { ok: true; data: Record<string, ReturnDone> } | { ok: false; error: string };

export async function getWithdrawalProgress(ids: string[]): Promise<WithdrawalProgressResult> {
  await requireUser();
  if (!Array.isArray(ids) || ids.length > RETURN_PROGRESS_MAX_IDS || !ids.every(isConfirmId)) {
    return { ok: false, error: '요청 값이 올바르지 않아요 — 새로고침한 뒤 다시 해 주세요.' };
  }
  if (ids.length === 0) return { ok: true, data: {} };
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase 설정이 필요해요.' };
  try {
    const res = await returnProgressForConfirms(ids);
    return { ok: true, data: res.progress };
  } catch (e) {
    const code = (e as { code?: string } | null)?.code;
    console.warn('[withdrawal] 반출 끝 표시 읽기 실패', code ?? 'unknown');
    return { ok: false, error: '반출 보고 표시를 못 읽었어요 — 잠시 뒤 [🔄 새로고침]을 눌러 다시 읽어 보세요.' };
  }
}
