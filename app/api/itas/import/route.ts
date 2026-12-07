import { NextResponse } from 'next/server';
import { runItasDiag, runItasImport } from '@/lib/itas/importer';
import type { ItasImportTrigger } from '@/lib/itas/types';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // 시트 batchGet 2~3번(8초씩) + CS 읽기 + 우리 표 쓰기

/** 목록 받기에 쓰는 trigger('detail' 은 한 건 전용) */
const LIST_TRIGGERS: readonly ItasImportTrigger[] = ['page', 'interval', 'manual', 'home'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * ITAS 받기(CS 앱 접수 + 'IT AS접수' 시트 — 둘 다 읽기만). 설계 「①' 읽기만」 J13·①'-9.
 *   목록: { trigger, force? }                    — 앱 'main' 100초(🔄 force 10초) · 시트 280초(🔄 30초)
 *   한 건: { id: <우리 접수 uuid>, trigger: 'detail' } — 앱은 그 접수 한 건, 시트는 차례일 때만
 *   diag: { diag: true }                          — 건수·칸 이름·머리 이름만(값 없음, 쓰기 0)
 * 같은 사이트 요청만. 응답 = 건수·상태·쉬운 말만(연락처·업체·값 없음).
 * 로그인 붙일 때 같이 막을 곳(J16): /itas · /itas/[id] · app/itas/actions.ts · 이 라우트.
 */
export async function POST(req: Request) {
  if (!isSameSiteRequest(req.headers)) {
    return NextResponse.json({ ok: false, error: '이 화면에서만 부를 수 있어요' }, { status: 403, headers: NO_STORE });
  }
  let body: unknown = null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const b = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};

  try {
    if (b.diag === true) {
      return NextResponse.json(await runItasDiag(), { headers: NO_STORE });
    }

    if (b.id !== undefined) {
      const id = typeof b.id === 'string' ? b.id.trim() : '';
      if (!UUID_RE.test(id) || b.trigger !== 'detail') {
        return NextResponse.json({ ok: false, error: '요청이 올바르지 않아요' }, { status: 400, headers: NO_STORE });
      }
      return NextResponse.json(await runItasImport({ trigger: 'detail', ticketId: id.toLowerCase() }), { headers: NO_STORE });
    }

    const trigger = LIST_TRIGGERS.includes(b.trigger as ItasImportTrigger) ? (b.trigger as ItasImportTrigger) : 'page';
    return NextResponse.json(await runItasImport({ trigger, force: b.force === true }), { headers: NO_STORE });
  } catch (err) {
    console.warn(`[itas-import] 라우트 예외(${err instanceof Error ? err.name : '?'})`);
    return NextResponse.json({ ok: false, code: 'db_error', error: '받기 중 문제가 생겼어요 — 잠시 뒤 다시 해 보세요' }, { status: 500, headers: NO_STORE });
  }
}
