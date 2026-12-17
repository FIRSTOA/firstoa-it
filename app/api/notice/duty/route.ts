import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth/session';
import { NOTICE_DUTY_POPUP_ENABLED } from '@/lib/notice/config';
import { isDutyMissingTable, readTodayDuties } from '@/lib/notice/dutyStore';
import type { DutyPopupItem } from '@/lib/notice/types';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';

export const dynamic = 'force-dynamic';
export const maxDuration = 15;

/**
 * 오늘 담당(팝업·홈 띠) — GET → { ok:true, items: DutyPopupItem[] } · 실패 { ok:false, code, error }. 설계 docs/tasks/2026-12-17-duty-rotation.md §6-4.
 * - 오늘(한국) 회차만, 계산까지 끝낸 작은 답. 회차 전이라도 줌(브라우저가 from 에 띄움), 건너뛴 날은 안 줌. **쓰기 0**, no-store.
 * - 서버 액션이 아니라 GET 인 까닭: 서버 액션은 한 화면에서 줄을 서서 [저장] 이 늦어질 수 있음. 화면은 주기적으로 부르지 않음(새로 열 때·날 바뀜·안내 시각).
 * - 스위치가 꺼져 있으면 DB 를 안 읽고 빈 목록. 표가 없으면(SQL 59 전) 빈 목록 — 그 밖 실패는 503(화면이 나중에 한 번 더).
 * - 방 이름·본문은 안 보냄. 로그엔 code 만. 로그인 붙일 때 같이 막을 곳(첫 줄 requireApiUser — AUTH_MODE 'on' 이면 저절로 401).
 */

function json(body: { ok: true; items: DutyPopupItem[] } | { ok: false; code: string; error: string }, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function GET(req: Request) {
  const g = await requireApiUser();
  if (!g.ok) return g.response;
  if (!isSameSiteRequest(req.headers, { allowNoHeaders: true })) return json({ ok: false, code: 'denied', error: '이 앱 화면에서만 볼 수 있어요.' }, 403);
  if (!NOTICE_DUTY_POPUP_ENABLED) return json({ ok: true, items: [] });
  if (!isSupabaseConfigured()) return json({ ok: false, code: 'error', error: 'Supabase 설정이 없어요.' }, 503);
  try {
    return json({ ok: true, items: await readTodayDuties(Date.now()) });
  } catch (err) {
    if (isDutyMissingTable(err)) return json({ ok: true, items: [] });
    console.warn('[notice-duty] 오늘 담당 실패', String((err as { code?: unknown } | null)?.code ?? 'exception').slice(0, 12));
    return json({ ok: false, code: 'error', error: '오늘 담당을 못 읽었어요.' }, 503);
  }
}
