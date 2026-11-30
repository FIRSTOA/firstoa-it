import 'server-only';

/**
 * 공개 앨범(/album?id=) — 출고 준비 보고에 없는 id 면 반출 보고에서 찾음(설계 W14). 로그인 없이 보이므로
 * 제목(업체·대수)·회수일·사진만 돌려줌 — 요청자·작성자·기기 번호·카톡 글은 안 보냄.
 * 표가 없거나(SQL 전) 읽기 실패면 null("앨범을 찾을 수 없어요") — 앨범 화면이 죽지 않게. 실패는 code 로그.
 */
import { createAdminClient, isSupabaseConfigured, WITHDRAWAL_REPORTS_TABLE } from '@/lib/supabase/server';
import { parseWithdrawalId } from './requestGuard';
import type { WithdrawalPhoto } from './types';

export async function getWithdrawalAlbum(rawId: string): Promise<{ title: string; date: string; photos: WithdrawalPhoto[] } | null> {
  const id = parseWithdrawalId(rawId);
  if (!id || !isSupabaseConfigured()) return null;
  const { data, error } = await createAdminClient()
    .from(WITHDRAWAL_REPORTS_TABLE)
    .select('company,report_date,units,photos')
    .eq('id', id)
    .maybeSingle();
  if (error) {
    console.warn('[withdrawal] 앨범 읽기 실패', error.code ?? 'unknown');
    return null;
  }
  if (!data) return null;
  const r = data as { company: string; report_date: string; units: unknown; photos: unknown };
  const count = Array.isArray(r.units) ? r.units.length : 0;
  const photos = (Array.isArray(r.photos) ? r.photos : []).filter(
    (p): p is WithdrawalPhoto => !!p && typeof (p as WithdrawalPhoto).path === 'string' && typeof (p as WithdrawalPhoto).url === 'string',
  );
  const label = `반출 보고${count ? `(${count}대)` : ''}`;
  return { title: [r.company.trim(), label].filter(Boolean).join(' · '), date: r.report_date ?? '', photos };
}
