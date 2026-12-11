'use server';

/**
 * 영업 확인서 목록·상세의 "회수 기기"(구분·사양) 읽기 액션 — 설계 docs/tasks/2026-12-10-incoming-forecast.md IN17~IN21.
 * **읽기만** — 확인서·반출 보고·IT재고 어디에도 안 씀. 계산·읽기는 lib/stockForecast/returnDeviceLoad.ts.
 * revalidatePath 부르지 말 것. 화면은 열 때·새 확인서/ver 오름·🔄 때만 부름(60초 가져오기·필터에 붙이지 말 것 — IT재고 batchGet 1회씩).
 * 'use server' 파일이라 async 함수만 export. 응답·로그에 연락처·주소·임대료·비고 없음(목록 응답엔 자산번호도 없음).
 * 로그인 붙일 때 같이 막을 곳(업체 이름은 안 나가지만 자산번호·S/N 이 상세에 나감).
 */
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { isConfirmId } from '@/lib/withdrawal/confirmMatch';
import {
  loadReturnDevices,
  loadReturnDeviceSummaries,
  RETURN_SUMMARY_MAX_IDS,
  type ReturnDevicesResult,
  type ReturnSummariesResult,
} from '@/lib/stockForecast/returnDeviceLoad';
import { requireUser } from '@/lib/auth/session';

const BAD_REQUEST = '요청 값이 올바르지 않아요 — 새로고침한 뒤 다시 해 주세요.';

/** 목록 '품목 · 사양' 칸 회수 요약(철수·교체 줄만 — ids 는 최대 200개) */
export async function listReturnDeviceSummaries(ids: string[]): Promise<ReturnSummariesResult> {
  await requireUser();
  if (!Array.isArray(ids) || ids.length > RETURN_SUMMARY_MAX_IDS || !ids.every(isConfirmId)) return { ok: false, error: BAD_REQUEST };
  if (ids.length === 0) return { ok: true, summaries: {}, sheet: { state: 'skipped', failedTabs: [], quota: false } };
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase 설정이 필요해요.' };
  try {
    return await loadReturnDeviceSummaries(ids);
  } catch (e) {
    console.warn('[return-devices] 목록 요약 실패', (e as { code?: string } | null)?.code ?? 'unknown');
    return { ok: false, error: '회수 기기를 못 읽었어요 — 잠시 뒤 🔄 다시 읽어 주세요.' };
  }
}

/** 상세 '회수할 기기'(한 건 — 줄마다 구분·사양·IT재고 상태·반출 상태) */
export async function getReturnDevices(id: string): Promise<ReturnDevicesResult> {
  await requireUser();
  if (typeof id !== 'string' || !isConfirmId(id)) return { ok: false, error: BAD_REQUEST };
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase 설정이 필요해요.' };
  try {
    return await loadReturnDevices(id);
  } catch (e) {
    console.warn('[return-devices] 상세 읽기 실패', (e as { code?: string } | null)?.code ?? 'unknown');
    return { ok: false, error: '회수 기기를 못 읽었어요 — 잠시 뒤 🔄 다시 읽어 주세요.' };
  }
}
