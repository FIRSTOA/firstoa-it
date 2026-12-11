'use server';

import { headers } from 'next/headers';
import { diagExternalAsWindow, externalAsFailText, fetchExternalAsList, fetchExternalAsOne } from '@/lib/externalAs/window';
import type { ExternalAsDiag, ExternalAsListResult, ExternalAsOneResult } from '@/lib/externalAs/types';
import { isSameSiteRequest, parseWithdrawalId } from '@/lib/withdrawal/requestGuard';

/**
 * 외부AS이관 — ①단계(읽기만 + 진단). 쓰기 액션(등록·고치기·지우기)은 ②단계 — 지금은 만들지 않음(쓰기 스위치 EXTERNAL_AS_WRITE_ENABLED = false).
 * 로그인 전이라 같은 사이트 요청만. revalidatePath 없음. 결과·로그에 고객 값(이름·연락처)은 화면으로만 가고 로그·오류 글엔 없음.
 * 로그인 붙일 때 이 파일 전부 같이 막을 것(두 팀 연락처가 나감).
 */

async function siteGuard(): Promise<string | null> {
  const h = await headers();
  return isSameSiteRequest(h) ? null : '이 앱 화면에서만 할 수 있어요.';
}

function bad(error: string): { ok: false; code: 'bad_request'; error: string } {
  return { ok: false, code: 'bad_request', error };
}

/** 목록 읽기 — 열 때·다시 읽기·5분 폴링. team 은 화면 거름이라 늘 전체를 읽음(숫자 카드·팀 칩을 화면에서 계산) */
export async function loadExternalAs(): Promise<ExternalAsListResult> {
  const g = await siteGuard();
  if (g) return bad(g);
  try {
    return await fetchExternalAsList('all');
  } catch {
    return { ok: false, code: 'internal', error: externalAsFailText('internal') };
  }
}

/** 한 건 다시 읽기(수정 창 열 때·저장됐는지 확인) */
export async function getExternalAsOne(id: string): Promise<ExternalAsOneResult> {
  const g = await siteGuard();
  if (g) return bad(g);
  const uuid = parseWithdrawalId(id);
  if (!uuid) return bad('건 번호가 올바르지 않아요.');
  try {
    return await fetchExternalAsOne(uuid);
  } catch {
    return { ok: false, code: 'internal', error: externalAsFailText('internal') };
  }
}

/** 첫 연결 진단(⋯ 메뉴, 사람이 누를 때만) — 값 없이 칸 이름·종류·건수·HTTP·code */
export async function diagExternalAs(): Promise<{ ok: true; diag: ExternalAsDiag } | { ok: false; error: string }> {
  const g = await siteGuard();
  if (g) return { ok: false, error: g };
  try {
    return { ok: true, diag: await diagExternalAsWindow() };
  } catch {
    return { ok: false, error: '진단을 하지 못했어요.' };
  }
}
