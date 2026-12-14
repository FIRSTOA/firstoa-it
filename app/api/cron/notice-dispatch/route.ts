import { NextResponse } from 'next/server';
import { requestOriginOf, siteOrigin } from '@/lib/auth/groupware';
import { runNoticeDispatch } from '@/lib/notice/dispatch';
import { EXPORT_KEY_MIN_LENGTH, keyMatches } from '@/lib/stockExport/keyCheck';
import { isSupabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * 공지 예약 깨움 — Supabase pg_cron(순서표 44번 블록 W)이 "보낼 예약이 있을 때만" 1분마다 부름(설계 §3 · §6-3 · NT20 · N13).
 * - GET 만(그 밖은 Next 가 405). 사람 확인(requireApiUser) 안 부름 — 사람이 없는 요청. 문지기는 /api/cron/* GET 을 통과시킴.
 * - **DB 를 읽기 전에** 비밀값 확인: `CRON_SECRET` 이 없거나 32자 미만 → 503 not_configured(잠긴 채로 시작 — 있을 때만 확인하는 옛 라우트 방식 아님),
 *   `Authorization: Bearer <값>` 이 다르면 401. 비교 = lib/stockExport/keyCheck.ts keyMatches(앞뒤 공백 자르고 sha256 → timingSafeEqual).
 * - 실제 판정·보내기는 lib/notice/dispatch.ts runNoticeDispatch(요청 안에서 끝냄 — after() 없음).
 * - 응답·로그 `[notice-dispatch]` 는 숫자·code 만(제목·글·방·이름·비밀값 없음 — NT16). 전부 Cache-Control: no-store.
 */

const NO_STORE = { 'Cache-Control': 'no-store' };

function reply(body: Record<string, unknown>, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export async function GET(req: Request) {
  const secret = (process.env.CRON_SECRET ?? '').trim();
  if (secret.length < EXPORT_KEY_MIN_LENGTH) {
    console.warn('[notice-dispatch] not_configured');
    return reply({ ok: false, code: 'not_configured' }, 503);
  }
  const auth = (req.headers.get('authorization') ?? '').trim();
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  if (!m || !keyMatches(m[1], secret)) {
    console.warn('[notice-dispatch] unauthorized');
    return reply({ ok: false, code: 'unauthorized' }, 401);
  }
  if (!isSupabaseConfigured()) {
    console.warn('[notice-dispatch] no_db');
    return reply({ ok: false, code: 'no_db' }, 503);
  }

  const origin = siteOrigin(requestOriginOf(req.headers) ?? '');
  const r = await runNoticeDispatch({ origin });
  console.log(
    '[notice-dispatch]',
    r.ok ? 'ok' : r.code ?? 'error',
    `due=${r.due} sent=${r.sent} skipped=${r.skipped} missed=${r.missed} failed=${r.failed} uncertain=${r.uncertain} taken=${r.taken} notDue=${r.notDue} ms=${r.ms}`,
  );
  const status = r.ok ? 200 : r.code === 'no_table' ? 503 : 500;
  return reply(
    {
      ok: r.ok,
      ...(r.code ? { code: r.code } : {}),
      due: r.due,
      sent: r.sent,
      skipped: r.skipped,
      missed: r.missed,
      failed: r.failed,
      uncertain: r.uncertain,
      taken: r.taken,
      notDue: r.notDue,
      ms: r.ms,
    },
    status,
  );
}
