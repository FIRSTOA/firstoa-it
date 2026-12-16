'use server';

import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { readRentalStockGap, type RentalGapRead } from '@/lib/inventory/rentalGapSource';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';

/**
 * 임대중인데 IT재고에 없는 기기 — 점검(①) 서버 액션. **읽기만**.
 * 설계 docs/tasks/2026-12-16-rental-to-stock-register.md §7(①단계).
 *  - 첫 줄 requireUser()('test' 모드면 사람 없이도 통과, 'on' 이면 로그인 필요) + 같은 사이트 확인.
 *  - 사람이 [점검하기]·🔄 를 누를 때만(폴링 없음). revalidatePath 없음. works·구글시트·DB 쓰기 0.
 *  - 등록(②)은 아직 없음 — 시트에 새 줄을 만드는 일이라 사용자 승인 + integration-rules 뒤에.
 * 로그인 붙일 때 이 파일 같이 막을 것(거래처 이름·자산번호가 나감).
 */
export async function checkRentalStockGap(): Promise<RentalGapRead> {
  await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, code: 'not_same_site', message: '이 앱 화면에서만 할 수 있어요.' };
  try {
    return await readRentalStockGap();
  } catch {
    console.warn('[rental-gap] 액션 예외');
    return { ok: false, code: 'internal', message: '점검을 하지 못했어요 — 잠시 뒤 다시 눌러 주세요.' };
  }
}
