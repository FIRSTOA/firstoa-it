'use server';

/**
 * ITAS 통계 액션 — async 함수만 export('use server'). 설계 docs/tasks/2026-12-23-itas-stats.md §8-1·§9 ③.
 * 읽기만(D2) — 어느 표에도 쓰지 않고, 창구(R1)·구글시트·네이버·카톡·works·영업웹을 부르지 않음(D3).
 * revalidatePath·after()·폴링 0(D4) — 화면이 열 때 1번 + 🔄, 접은 '기간을 직접 골라 보기'를 쓸 때만 1번 더(§5-3).
 * 첫 줄 requireUser() + 같은 사이트 요청 확인(isSameSiteRequest — ITAS aiActions 와 같은 모양).
 * 로그인 붙일 때 같이 막을 곳: 이 파일 전부 · /itas-stats(업체명·접수자·처리자 이름이 나감).
 */
import { headers } from 'next/headers';
import { readItasFlow, readItasStats, type ItasFlowResult, type ItasStatsResult } from '@/lib/itas/statsQuery';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { requireUser } from '@/lib/auth/session';
import type { FlowUnit } from '@/lib/itas/stats';

const NOT_HERE = '이 앱 화면에서만 볼 수 있어요';

/** 통계 한 판 — 최근 12개월을 한 번 읽어 오늘·이번 주·이번 달을 그 안에서 셈 */
export async function getItasStats(): Promise<ItasStatsResult> {
  await requireUser();
  if (!isSameSiteRequest(await headers())) return { ok: false, code: 'db_error', error: NOT_HERE };
  return readItasStats();
}

/** 기간을 직접 골라 보기 — 화면 값을 믿지 않고 서버가 날짜 꼴·길이를 다시 검사(readItasFlow) */
export async function getItasStatsFlow(from: string, to: string, unit: FlowUnit): Promise<ItasFlowResult> {
  await requireUser();
  if (!isSameSiteRequest(await headers())) return { ok: false, code: 'db_error', error: NOT_HERE };
  const u: FlowUnit = unit === 'week' || unit === 'month' ? unit : 'day';
  return readItasFlow(typeof from === 'string' ? from : '', typeof to === 'string' ? to : '', u);
}
