'use server';

import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import type { GapDiagResult, GapLoadResult } from '@/lib/externalAs/gap';
import { diagGapSource, gapFailText, loadGapCustomers } from '@/lib/externalAs/gapSource';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';

/**
 * 외부AS이관 '업체 없는 지역' 서버 액션 — 읽기만(works 임대리스트), async 함수만 export('use server').
 * 설계 docs/tasks/2026-12-14-external-as-vendors.md G2·G3·G8~G10 · ③-0.
 *  - 첫 줄 requireUser()(읽기 — 'test' 모드면 사람 없이도 통과, 'on' 이면 로그인 필요) + 같은 사이트 확인(app/external-as/actions.ts 읽기 액션과 같은 방식).
 *  - 탭 처음 열 때 1번·[다시 읽기]·[임대리스트 칸 점검] 누를 때만 부름(폴링 없음). revalidatePath 없음. 서버 캐시 없음.
 *  - 로그는 lib/externalAs/gapSource.ts 의 '[external-as]' code·건수·ms 만 — 여기선 값을 안 남김.
 * 로그인 붙일 때 이 파일 같이 막을 것(IT 거래처 이름·지역이 나감).
 */

async function siteGuard(): Promise<string | null> {
  const h = await headers();
  return isSameSiteRequest(h) ? null : '이 앱 화면에서만 할 수 있어요.';
}

/** 충청 밖 IT 거래처(거래처 × 시·도) — works 를 못 읽으면 실패 그대로(사본으로 대신하지 않음) */
export async function loadExternalAsGap(): Promise<GapLoadResult> {
  await requireUser();
  const g = await siteGuard();
  if (g) return { ok: false, code: 'bad_request', error: g };
  try {
    return await loadGapCustomers();
  } catch {
    console.warn('[external-as] gap 예외');
    return { ok: false, code: 'internal', error: gapFailText('internal') };
  }
}

/** ③-0 [임대리스트 칸 점검] — 숫자·분류 글만(거래처명·주소·위탁 글·코드 값 없음). works 실패는 report.errors 에 */
export async function diagExternalAsGap(): Promise<GapDiagResult> {
  await requireUser();
  const g = await siteGuard();
  if (g) return { ok: false, code: 'bad_request', error: g };
  try {
    return { ok: true, report: await diagGapSource() };
  } catch {
    console.warn('[external-as] gap diag 예외');
    return { ok: false, code: 'internal', error: '점검을 하지 못했어요 — 잠시 뒤 다시 눌러 주세요.' };
  }
}
