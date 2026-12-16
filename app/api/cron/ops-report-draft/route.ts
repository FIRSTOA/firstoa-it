import { NextResponse } from 'next/server';
import { OPS_REPORT_AUTO_ENABLED } from '@/lib/opsReport/config';
import { generateOpsDrafts, lastMonthKst, recordSwitchOff } from '@/lib/opsReport/generate';
import { EXPORT_KEY_MIN_LENGTH, keyMatches } from '@/lib/stockExport/keyCheck';
import { isSupabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * IT 운영 보고서 매월 초안 깨움 — Supabase pg_cron(순서표 50번 — supabase/ops_report_schema.sql 블록 B)이 매월 1일 09:00(한국)에 부름.
 * **지금은 꺼 둠(2026-12-16 사용자 지시 "실제 운영 스케줄을 바로 활성화하지 마세요")** — 두 겹:
 *   ① 순서표 50번(예약 등록)을 아직 실행하지 않음 → 아무도 이 주소를 안 부름
 *   ② lib/opsReport/config.ts OPS_REPORT_AUTO_ENABLED = false → 불려도 기록 한 줄(switch_off)만 남기고 초안은 안 만듦
 *   켜는 법 = ②를 true 로 바꿔 배포 → 순서표 50번 실행(CLAUDE.md "IT 운영 보고서" 절).
 * - GET 만. 사람 확인 안 부름(사람이 없는 요청). 문지기는 /api/cron/* GET 을 통과시킴.
 * - DB 를 읽기 전에 비밀값 확인(공지 깨움과 같은 CRON_SECRET·같은 비교): 없거나 32자 미만 → 503, 다르면 401.
 * - 대상 = 한국 기준 지난달. 같은 업체·같은 달은 한 줄(DB 유일 열쇠)이라 두 번 불려도 중복 없음, 담당자 칸·검토 완료·확정은 안 건드림.
 * - 응답·로그 `[ops-report-cron]` 은 숫자·code 만(업체명·비밀값 없음). 전부 Cache-Control: no-store.
 */

const NO_STORE = { 'Cache-Control': 'no-store' };

function reply(body: Record<string, unknown>, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export async function GET(req: Request) {
  const secret = (process.env.CRON_SECRET ?? '').trim();
  if (secret.length < EXPORT_KEY_MIN_LENGTH) {
    console.warn('[ops-report-cron] not_configured');
    return reply({ ok: false, code: 'not_configured' }, 503);
  }
  const auth = (req.headers.get('authorization') ?? '').trim();
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  if (!m || !keyMatches(m[1], secret)) {
    console.warn('[ops-report-cron] unauthorized');
    return reply({ ok: false, code: 'unauthorized' }, 401);
  }
  if (!isSupabaseConfigured()) {
    console.warn('[ops-report-cron] no_db');
    return reply({ ok: false, code: 'no_db' }, 503);
  }

  const period = lastMonthKst(Date.now());
  if (!OPS_REPORT_AUTO_ENABLED) {
    const rec = await recordSwitchOff(period);
    console.log(`[ops-report-cron] switch_off period=${period} record=${rec}`);
    return reply({ ok: true, state: 'switch_off', period }, 200);
  }

  const r = await generateOpsDrafts({ period, trigger: 'cron', by: '자동' });
  if (!r.ok) {
    console.warn(`[ops-report-cron] ${r.code} period=${period}`);
    const status = r.code === 'busy' ? 409 : r.code === 'no_table' ? 503 : 500;
    return reply({ ok: false, code: r.code, period }, status);
  }
  console.log(
    `[ops-report-cron] ${r.state} period=${period} companies=${r.counts.companies} created=${r.counts.created} refreshed=${r.counts.refreshed} kept=${r.counts.keptReviewed + r.counts.keptFinal} failed=${r.counts.failed}`,
  );
  return reply({ ok: true, state: r.state, period, counts: r.counts, assets: r.assetsState }, 200);
}
