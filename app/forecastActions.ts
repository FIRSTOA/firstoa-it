'use server';

/**
 * IT 재고 리스트(`/`) 📦 출고 예정 상자 자료 — 영업 확인서만 읽음(Supabase, 쓰기 0, 시트 0).
 * **revalidatePath 부르지 말 것**: `/` page 가 IT재고 5탭을 읽으므로 다시 그리면 시트를 또 읽음(CLAUDE.md 「속도」).
 * `/` page 에 확인서 읽기를 넣지 말 것(그 화면 액션 21곳이 revalidatePath('/') — 예약·수정마다 확인서를 또 읽게 됨). 상자가 펼쳐질 때만 부름.
 * 'use server' 파일 — async 함수만 export(타입은 lib/stockForecast/types.ts).
 * 로그인 붙일 때 같이 막을 곳(지금은 누구나 부를 수 있음 — 확인서 업체명·납품일이 나감, R11).
 */
import { loadIncomingData, type IncomingLoadResult } from '@/lib/stockForecast/incomingLoad';
import { loadStockForecastData } from '@/lib/stockForecast/load';
import type { ForecastData } from '@/lib/stockForecast/types';
import { requireUser } from '@/lib/auth/session';

export async function getStockForecastData(): Promise<{ ok: true; data: ForecastData } | { ok: false; error: string; missingTable?: true }> {
  await requireUser();
  return loadStockForecastData();
}

/**
 * (2026-12-10 들어올 예정 — 설계 docs/tasks/2026-12-10-incoming-forecast.md IN15) 철수·교체 회수 기기 자료 — Supabase 만(쓰기 0, 시트 0).
 * 상자가 펼쳐질 때 getStockForecastData 와 나란히(Promise.all) 1번 + 🔄 때만 — 자동 새로 고침 없음. revalidatePath 부르지 말 것(위와 같은 이유).
 * 계산은 화면(lib/stockForecast/incoming.ts buildIncoming → mergeIncoming). 로그인 붙일 때 같이 막을 곳(업체명·자산번호가 나감).
 */
export async function getIncomingForecastData(): Promise<IncomingLoadResult> {
  await requireUser();
  return loadIncomingData();
}
