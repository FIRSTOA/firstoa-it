'use server';

import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import type { BillingFullCompareOutcome, LookupCompareOutcome, WorksCompareOutcome } from '@/lib/works/compareRows';
import { compareWorksSources } from '@/lib/works/compareSources';
import { compareLookupPaths } from '@/lib/withdrawal/lookupCompare';
import { compareBillingFull } from '@/lib/rentals/billingCompare';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';

/**
 * 🔎 옛 길·새 길 비교(임대리스트 화면 맨 아래 상자) — **읽기만**.
 * 설계 docs/tasks/2026-12-17-works-open-api.md §6 · §7 · §11 1차.
 *  - 첫 줄 requireUser()('test' 모드면 사람 없이도 통과, 'on' 이면 로그인 필요) + 같은 사이트 확인(stockGapActions 와 같은 방식).
 *  - 사람이 [비교하기]를 누를 때만(폴링 없음). revalidatePath 없음. 우리 DB·구글시트·ERP 쓰기 0.
 *  - 돌려주는 것은 숫자·칸 이름·묶음 이름뿐(값·거래처명·자산번호 없음). 예외는 삼키지 않고 쉬운 말 실패로.
 * 로그인 붙일 때 이 파일 같이 막을 것.
 */
export async function runWorksSourceCompare(): Promise<WorksCompareOutcome> {
  await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, code: 'not_same_site', message: '이 앱 화면에서만 할 수 있어요.' };
  try {
    return await compareWorksSources();
  } catch {
    console.warn('[works-compare] 액션 예외');
    return { ok: false, code: 'internal', message: '비교하다 오류가 났어요 — 잠시 뒤 다시 눌러 주세요.' };
  }
}

/**
 * 🔎 찾기 비교 — 반출·외부AS 의 임대리스트 찾기를 옛 길·새 길로 같은 입력에 돌려 찾은 기록이 같은지(숫자만). **읽기만**.
 * 설계 §7 2단계 통과 기준. 같은 규칙: requireUser + 같은 사이트 확인, revalidatePath 없음, 쓰기 0.
 */
export async function runWorksLookupCompare(): Promise<LookupCompareOutcome> {
  await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, code: 'not_same_site', message: '이 앱 화면에서만 할 수 있어요.' };
  try {
    return await compareLookupPaths();
  } catch {
    console.warn('[works-compare] lookup 액션 예외');
    return { ok: false, code: 'internal', message: '찾기 비교 중 오류가 났어요 — 잠시 뒤 다시 눌러 주세요.' };
  }
}

/**
 * 🔎 청구 전체 비교 — ERP 청구 표 전체(복합기 등 포함)를 옛 길·새 길로 읽어 번호마다 견줌(숫자만). **읽기만**.
 * 설계 §7 4단계(청구 대조를 새 길로 옮기기 전 확인). 같은 규칙: requireUser + 같은 사이트 확인, revalidatePath 없음, 쓰기 0.
 */
export async function runWorksBillingCompare(): Promise<BillingFullCompareOutcome> {
  await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, code: 'not_same_site', message: '이 앱 화면에서만 할 수 있어요.' };
  try {
    return await compareBillingFull();
  } catch {
    console.warn('[works-compare] billing-full 액션 예외');
    return { ok: false, code: 'internal', message: '청구 비교 중 오류가 났어요 — 잠시 뒤 다시 눌러 주세요.' };
  }
}
