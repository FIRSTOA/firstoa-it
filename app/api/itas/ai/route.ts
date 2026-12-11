import { NextResponse } from 'next/server';
import { runItasGuide, type ItasGuideRunResult } from '@/lib/itas/ai';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { requireApiUser } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';
export const maxDuration = 120; // AI 한 번 최대 90초(ITAS_AI_TIMEOUT_MS) + DB 읽기·쓰기

const NO_STORE = { 'Cache-Control': 'no-store' };
const BODY_MAX = 1024;

/**
 * ITAS 🤖 AI 안내 만들기 — POST { ticketId, by } → ItasGuideRunResult(설계 docs/tasks/2026-12-11-itas-ai-guide-photos.md N14).
 * 서버 액션이 아니라 route 인 까닭: 한 화면의 서버 액션은 차례로 돌아 AI 20~60초 동안 [저장]·보내기 상자 다시 읽기가 멈춤.
 * [🤖 AI 안내 받기]·[🔄 다시 만들기]를 누를 때만 화면이 부름 — 상세 열기·받기·저장·폴링에 붙이지 말 것(N4).
 * 같은 사이트 요청만 · 본문 1KB · POST 만(다른 방법은 Next 가 405) · no-store · revalidatePath 없음.
 * 응답·로그에 고객 글·프롬프트·AI 응답 원문 없음(결과는 validateGuide 를 거친 안내만).
 * 로그인 붙일 때 같이 막을 곳(N36): 이 라우트 · app/itas/aiActions.ts.
 */
export async function POST(req: Request) {
  const gate = await requireApiUser();
  if (!gate.ok) return gate.response;
  if (!isSameSiteRequest(req.headers)) {
    return reply({ ok: false, code: 'off', error: '이 앱 화면에서만 부를 수 있어요' }, 403);
  }
  const declared = Number(req.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > BODY_MAX) {
    return reply({ ok: false, code: 'not_found', error: '요청이 너무 커요' }, 413);
  }
  let text = '';
  try {
    text = await req.text();
  } catch {
    text = '';
  }
  if (new TextEncoder().encode(text).length > BODY_MAX) {
    return reply({ ok: false, code: 'not_found', error: '요청이 너무 커요' }, 413);
  }
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  const b = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const ticketId = typeof b.ticketId === 'string' ? b.ticketId : '';
  const by = typeof b.by === 'string' ? b.by : '';
  if (!ticketId) return reply({ ok: false, code: 'not_found', error: '요청이 올바르지 않아요' }, 400);

  try {
    return reply(await runItasGuide(ticketId, by), 200);
  } catch (err) {
    // runItasGuide 는 예외를 안 던짐 — 여기는 만일을 위한 자리(이름만 로그)
    console.warn(`[itas-ai] code=route_exception name=${err instanceof Error ? err.name.slice(0, 40) : '?'}`);
    return reply({ ok: false, code: 'db_error', error: 'AI 안내를 못 만들었어요 — 잠시 뒤 다시 해 보세요' }, 500);
  }
}

function reply(body: ItasGuideRunResult, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}
