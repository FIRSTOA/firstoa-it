import { NextResponse } from 'next/server';
import { runAiWatch } from '@/lib/aiSubscription/watchRun';
import { AI_WATCH_LOG, AI_WATCH_MODE, type AiWatchMode } from '@/lib/aiSubscription/watchConfig';
import { requestOriginOf, siteOrigin } from '@/lib/auth/groupware';
import { EXPORT_KEY_MIN_LENGTH, keyMatches } from '@/lib/stockExport/keyCheck';
import { isSupabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * AI 구독 결제 — 매일 자동 받기 **멈춤 점검** 깨움. Supabase pg_cron 일 `it-ai-auto-watch`(순서표 74번 블록 C)가 매일 한국 10:40·11:40 에 부름.
 * 설계 docs/tasks/2026-12-30-ai-auto-stop-kakao.md §2 · D5. 공지 깨움(app/api/cron/notice-dispatch/route.ts)과 같은 비밀값 확인.
 * - GET 만(그 밖은 Next 가 405). 사람 확인 안 부름(사람이 없는 요청 — lib/auth/session 을 import 하지 않음). 문지기는 /api/cron/* GET 을 통과시킴.
 * - 차례(C10): `CRON_SECRET` 없음·32자 미만 → 503 not_configured → `Authorization: Bearer` 다름 → 401(**DB 읽기 전**, keyMatches) →
 *   Supabase 설정 없음 → 503 → 스위치 'off' → 200 switch_off(**DB 안 읽음**) → runAiWatch(요청 안에서 끝냄 — after() 없음).
 * - 하루 한 통은 점검 기록 표의 날짜 열쇠가 지킴(10:40·11:40 둘 다 돌아도, 사람이 비밀값으로 불러도 한 통).
 * - 응답·로그 `[ai-watch]` 는 code·숫자·ms·outcome 만(글·방 글자·별명·메일함 이름·비밀값 없음 — C16). 전부 Cache-Control: no-store.
 */

const NO_STORE = { 'Cache-Control': 'no-store' };

function reply(body: Record<string, unknown>, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export async function GET(req: Request) {
  const secret = (process.env.CRON_SECRET ?? '').trim();
  if (secret.length < EXPORT_KEY_MIN_LENGTH) {
    console.warn(`${AI_WATCH_LOG} not_configured`);
    return reply({ ok: false, code: 'not_configured' }, 503);
  }
  const auth = (req.headers.get('authorization') ?? '').trim();
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  if (!m || !keyMatches(m[1], secret)) {
    console.warn(`${AI_WATCH_LOG} unauthorized`);
    return reply({ ok: false, code: 'unauthorized' }, 401);
  }
  if (!isSupabaseConfigured()) {
    console.warn(`${AI_WATCH_LOG} no_db`);
    return reply({ ok: false, code: 'no_db' }, 503);
  }
  const mode: AiWatchMode = AI_WATCH_MODE;
  if (mode === 'off') {
    console.log(`${AI_WATCH_LOG} switch_off`);
    return reply({ ok: true, code: 'switch_off', mode }, 200);
  }

  const origin = siteOrigin(requestOriginOf(req.headers) ?? '');
  const r = await runAiWatch({ origin });
  console.log(
    AI_WATCH_LOG,
    r.code,
    `mode=${mode} outcome=${r.outcome || '-'} reasons=${r.reasons} kakao=${r.kakao || '-'}${r.db ? ` db=${r.db}` : ''} ms=${r.ms}`,
  );
  const status = r.ok ? 200 : r.code === 'no_table' ? 503 : 500;
  return reply({ ok: r.ok, code: r.code, mode, outcome: r.outcome, reasons: r.reasons, kakao: r.kakao, ms: r.ms }, status);
}
