import 'server-only';

/**
 * 공개 앨범(/album?id=) — 출고 준비 → 반출 → **입고 보고** 순서로 찾을 때 세 번째(설계 R15). 로그인 없이 보이므로
 * 제목(업체·대수)·보고일·사진만 돌려줌 — 요청자(T7)·작성자·기기 번호·카톡 글은 안 보냄.
 * 표가 없거나(SQL 전) 읽기 실패면 null("앨범을 찾을 수 없어요") — 앨범 화면이 죽지 않게. 실패는 code 로그.
 */
import { parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import { createAdminClient, isSupabaseConfigured, RECEIVING_REPORTS_TABLE } from '@/lib/supabase/server';
import { receivingAlbumTitle } from './message';
import type { ReceivingReportPhoto } from './types';

export type ReceivingAlbum = { title: string; date: string; photos: ReceivingReportPhoto[] };

export async function getReceivingAlbum(rawId: string): Promise<ReceivingAlbum | null> {
  const id = parseUuid(rawId);
  if (!id || !isSupabaseConfigured()) return null;
  // units 는 업체 이름만 씀(요청자 등 다른 칸은 서버 안에서 버림)
  const { data, error } = await createAdminClient()
    .from(RECEIVING_REPORTS_TABLE)
    .select('report_date,units,photos')
    .eq('id', id)
    .maybeSingle();
  if (error) {
    console.warn('[receiving-report] 앨범 읽기 실패', error.code ?? 'unknown');
    return null;
  }
  if (!data) return null;
  const r = data as { report_date: string | null; units: unknown; photos: unknown };
  const vendors = (Array.isArray(r.units) ? r.units : []).map((u) =>
    u && typeof u === 'object' ? (u as { vendor?: unknown }).vendor : '',
  );
  const photos = (Array.isArray(r.photos) ? r.photos : [])
    .filter((p): p is ReceivingReportPhoto => !!p && typeof (p as ReceivingReportPhoto).path === 'string' && typeof (p as ReceivingReportPhoto).url === 'string')
    .map((p) => ({ path: p.path, url: p.url, at: typeof p.at === 'string' ? p.at : '' }));
  return { title: receivingAlbumTitle(vendors), date: r.report_date ?? '', photos };
}
