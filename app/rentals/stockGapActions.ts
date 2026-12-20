'use server';

import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { DATA_SOURCE } from '@/lib/dataSource';
import { registerRentalGapAssets as runRegister } from '@/lib/inventory/rentalGapRegister';
import type { RentalGapRegisterInput, RentalGapRegisterResult } from '@/lib/inventory/rentalGapRules';
import { readRentalStockGap, type RentalGapRead } from '@/lib/inventory/rentalGapSource';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';

/**
 * 임대중인데 IT재고에 없는 기기 — 점검(①) 서버 액션. **읽기만**.
 * 설계 docs/tasks/2026-12-16-rental-to-stock-register.md §7(①단계).
 *  - 첫 줄 requireUser()('test' 모드면 사람 없이도 통과, 'on' 이면 로그인 필요) + 같은 사이트 확인.
 *  - 사람이 [점검하기]·🔄 를 누를 때만(폴링 없음). revalidatePath 없음. works·구글시트·DB 쓰기 0.
 *  - 등록(②)은 아래 registerRentalGapAssets — **데스크탑만**, 한 번에 20대, 되돌리기 없음.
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

/**
 * 등록(②) — 고른 기기를 **IT재고에 새 줄로** 만들고 위치를 `임대중` 으로(2026-12-20 ③ W-F1 부터 앱 DB — `lib/inventory/createRow.ts` 가 갈래를 가름).
 * 설계 docs/tasks/2026-12-16-rental-to-stock-register.md §6.
 *
 *  - **되돌리기가 없습니다.** 화면은 확인 창 + 확인 칸(`등록`)을 거친 뒤에만 부를 것.
 *  - 화면이 보내는 것은 **자산번호 열쇠 목록과 확인 문구뿐** — 모델·제조사·시리얼·품목·위치는 서버가 works 에서 다시 읽어 만듦.
 *  - 서버가 works·IT재고를 **다시 읽어** 지금도 임대중이고 지금도 IT재고에 없는 데스크탑만 만듦. 한 요청 최대 20대.
 *  - revalidatePath 없음(이 화면은 Supabase 목록만 그림 — 새 줄은 IT 재고 리스트에서 🔄 로 보임).
 * 로그인 붙일 때 같이 막을 곳(위 checkRentalStockGap 과 같음).
 */
export async function registerRentalGapAssets(input: RentalGapRegisterInput): Promise<RentalGapRegisterResult> {
  await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, code: 'not_same_site', message: '이 앱 화면에서만 할 수 있어요.' };
  if (DATA_SOURCE !== 'sheets') {
    return { ok: false, code: 'not_sheets', message: 'IT재고가 구글시트 모드일 때만 새 줄을 만들 수 있어요.' };
  }
  try {
    return await runRegister(input);
  } catch {
    // 여기까지 온 예외는 "만들었는지 모름" — 다시 하기 전에 시트를 보라고 말해 줍니다(조용히 성공으로 넘기지 않음)
    console.warn('[rental-gap] 등록 액션 예외');
    return {
      ok: false,
      code: 'internal',
      message: '등록하다 오류가 났어요 — IT재고 시트에 줄이 생겼는지 보고, 없는 것만 다시 골라 주세요.',
    };
  }
}
