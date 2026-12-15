'use server';

import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { diagWorksColumns } from '@/lib/pcLifecycle/load';
import type { WorksDiagResult } from '@/lib/pcLifecycle/types';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';

/**
 * PC 세대·교체 검토 서버 액션 — 읽기만, async 함수만 export('use server'). 설계 docs/tasks/2026-12-15-pc-generation-lifecycle.md 팀장 결정.
 *  - 첫 줄 requireUser()('test' 모드면 사람 없이도 통과, 'on' 이면 로그인 필요) + 같은 사이트 확인(외부AS gapActions 와 같은 방식).
 *  - 화면 맨 아래 `🔍 임대리스트 칸 점검`을 누를 때만 부름(폴링 없음). revalidatePath 없음. 쓰기 0.
 *  - 돌려주는 것 = works 칸 이름 + 칸마다 날짜꼴 줄 수(값·자산번호·거래처 없음). 로그는 lib/pcLifecycle/load.ts 의 '[pc-lifecycle]' code·건수·ms 만.
 * 로그인 붙일 때 이 파일 같이 막을 것.
 */
export async function diagPcLifecycleWorks(): Promise<WorksDiagResult> {
  await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, error: '이 앱 화면에서만 할 수 있어요.' };
  try {
    return { ok: true, report: await diagWorksColumns() };
  } catch {
    console.warn('[pc-lifecycle] diag 예외');
    return { ok: false, error: '점검을 하지 못했어요 — 잠시 뒤 다시 눌러 주세요.' };
  }
}
