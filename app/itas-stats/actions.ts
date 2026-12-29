'use server';

/**
 * ITAS 통계 액션 — async 함수만 export('use server'). 설계 docs/tasks/2026-12-23-itas-stats.md §8-1·§9 ③.
 * 읽기만(D2) — 어느 표에도 쓰지 않고, 구글시트·네이버·카톡·works·영업웹을 부르지 않음(D3).
 * 2026-12-29 부터 **FIRSTOA CS 통계 전용 읽기 창구**(lib/itas/countWindow.ts)를 나란히 한 번 부름 —
 * `📡 원격 담당자별` 표 **하나에만** 쓰고(사용자 "원격 담당자별 표만 CS 로"), 읽기만 하며 CS 에 한 글자도 안 씀.
 * revalidatePath·after()·폴링 0(D4) — 화면이 열 때 1번 + 🔄, 접은 '기간을 직접 골라 보기'를 쓸 때만 1번 더(§5-3).
 * 첫 줄 requireUser() + 같은 사이트 요청 확인(isSameSiteRequest — ITAS aiActions 와 같은 모양).
 * 로그인 붙일 때 같이 막을 곳: 이 파일 전부 · /itas-stats(업체명·접수자·처리자 이름이 나감).
 */
import { headers } from 'next/headers';
import { readItasFlow, readItasStats, type ItasFlowResult, type ItasStatsFail, type ItasStatsResult } from '@/lib/itas/statsQuery';
import {
  readCsRemoteFlow,
  readCsRemoteStats,
  type CsRemoteFail,
  type CsRemoteOneResult,
  type CsRemoteStatsResult,
} from '@/lib/itas/countWindow';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { requireUser } from '@/lib/auth/session';
import type { FlowUnit } from '@/lib/itas/stats';

const NOT_HERE = '이 앱 화면에서만 볼 수 있어요';
/** 같은 사이트 요청이 아닐 때 — 두 함수(한 판·고른 기간)가 같이 씀(둘 다 실패 갈래가 같은 모양) */
const NOT_HERE_STATS: ItasStatsFail = { ok: false, code: 'db_error', error: NOT_HERE };
const NOT_HERE_CS: CsRemoteFail = { ok: false, code: 'bad_request', error: NOT_HERE };
const CS_THREW: CsRemoteFail = { ok: false, code: 'unreachable', error: 'FIRSTOA CS 통계 창구를 읽다 멈췄어요' };

/**
 * ★ 창구가 **예상 밖으로 throw 해도** 우리 DB 통계는 살아야 함 — 그래서 CS 쪽만 감쌈(구조로 지킴).
 * 여기서 삼키는 것은 "그 표 하나를 우리 DB 값으로 되돌린다"는 뜻이고, 까닭은 그 표 아래에 글로 보입니다(조용히 넘기지 않음).
 */
async function csOrFail<T extends { ok: boolean }>(run: () => Promise<T>): Promise<T | CsRemoteFail> {
  try {
    return await run();
  } catch (err) {
    // err.message 는 안 남김(주소·열쇠가 섞일 수 있음) — 이름만
    console.warn(`[itas-count] 액션에서 예외(${err instanceof Error ? err.name : 'unknown'})`);
    return CS_THREW;
  }
}

/**
 * 통계 한 판 — 우리 DB(최근 12개월)와 **FIRSTOA CS 통계 창구**를 `Promise.all` 로 나란히 읽음.
 * 창구 값은 `📡 원격 담당자별` 표 **하나에만** 쓰이고, 못 읽어도 그 표는 우리 DB 값으로 그려짐(cs.ok === false).
 */
export async function getItasStats(): Promise<{ stats: ItasStatsResult; cs: CsRemoteStatsResult }> {
  await requireUser();
  if (!isSameSiteRequest(await headers())) return { stats: NOT_HERE_STATS, cs: NOT_HERE_CS };
  const [stats, cs] = await Promise.all([readItasStats(), csOrFail(readCsRemoteStats)]);
  return { stats, cs };
}

/** 기간을 직접 골라 보기 — 화면 값을 믿지 않고 서버가 날짜 꼴·길이를 다시 검사(readItasFlow·readCsRemoteFlow) */
export async function getItasStatsFlow(
  from: string,
  to: string,
  unit: FlowUnit,
): Promise<{ flow: ItasFlowResult; cs: CsRemoteOneResult }> {
  await requireUser();
  if (!isSameSiteRequest(await headers())) return { flow: NOT_HERE_STATS, cs: NOT_HERE_CS };
  const u: FlowUnit = unit === 'week' || unit === 'month' ? unit : 'day';
  const f = typeof from === 'string' ? from : '';
  const t = typeof to === 'string' ? to : '';
  const [flow, cs] = await Promise.all([readItasFlow(f, t, u), csOrFail(() => readCsRemoteFlow(f, t))]);
  return { flow, cs };
}
