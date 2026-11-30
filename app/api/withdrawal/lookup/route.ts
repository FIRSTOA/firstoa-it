import { NextResponse } from 'next/server';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { lookupRental } from '@/lib/withdrawal/rentalLookup';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import type { RentalLookupResult } from '@/lib/withdrawal/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const NO_STORE = { 'Cache-Control': 'no-store' };

function reply(body: RentalLookupResult, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

/**
 * 반출 보고 — 임대리스트 찾기(설계 §5-2). 서버 액션이 아니라 일반 API(한 화면에서 서버 액션은 줄 서서 돌아 다른 단추를 붙잡음),
 * 화면은 입력 멈추고 0.45초 뒤 부르고 앞 요청은 AbortController 로 취소.
 * 본문 { assetId?, serial?, category? } → RentalLookupResult(lib/withdrawal/types.ts). category 는 지금 안 씀(후보마다 category 를 돌려줌).
 * 응답엔 W30 칸만(키맨 이름·전화 없음). 읽기만.
 */
export async function POST(req: Request) {
  if (!isSameSiteRequest(req.headers)) return reply({ state: 'error', error: '이 앱 화면에서만 찾을 수 있어요.' }, 403);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return reply({ state: 'input', message: '찾을 내용이 비어 있어요.' }, 400);
  }
  if (!body || typeof body !== 'object') return reply({ state: 'input', message: '찾을 내용이 비어 있어요.' }, 400);
  if (!isSupabaseConfigured()) return reply({ state: 'error', error: 'Supabase 설정이 없어 임대리스트를 찾을 수 없어요.' });
  const b = body as { assetId?: unknown; serial?: unknown };
  try {
    return reply(await lookupRental({ assetId: b.assetId, serial: b.serial }));
  } catch (err) {
    console.warn('[withdrawal] 임대리스트 찾기 중단', (err as { code?: string } | null)?.code ?? 'unknown');
    return reply({ state: 'error', error: '임대리스트를 못 찾았어요 — 잠시 뒤 다시 찾아 주세요.' });
  }
}
