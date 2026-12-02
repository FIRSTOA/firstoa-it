import 'server-only';

/**
 * 공개 앨범(/album?id=) — 출고 준비 보고에 없는 id 면 반출 보고에서 찾음(설계 W14). 로그인 없이 보이므로
 * 제목(업체·대수)·회수일·사진만 돌려줌 — 요청자·작성자·기기 번호·카톡 글은 안 보냄.
 * + (2026-12-01 확인서 그림 — docs/tasks/2026-12-01-withdrawal-confirm-image.md I19, 사용자 답 "그대로 올릴꺼야")
 *   사본 confirms[].image 의 영업 확인서 그림(JPEG — 연락처·금액이 그림 안에 그대로 보임, 사용자 결정)을 확인서 순서·장 순서로.
 *   글자로 돌려주는 것은 확인서 번호·종류(이름표 "R-… 철수 확인서")뿐 — 연락처·임대료·주소 글자는 여전히 안 보냄(P4).
 *   confirms 칸이 아직 없으면(블록 C 전 — 42703/PGRST204) 옛 칸으로 다시 읽음(앨범이 안 죽게, 그림만 없음).
 * 표가 없거나(SQL 전) 읽기 실패면 null("앨범을 찾을 수 없어요") — 앨범 화면이 죽지 않게. 실패는 code 로그.
 */
import { createAdminClient, isSupabaseConfigured, WITHDRAWAL_REPORTS_TABLE } from '@/lib/supabase/server';
import { parseWithdrawalId } from './requestGuard';
import { withdrawalPublicUrl } from './storage';
import { isMissingConfirmColumns, readStoredConfirmImage } from './store';
import type { WithdrawalPhoto } from './types';

/** 앨범의 확인서 하나 — label = "R-000000-01 철수 확인서", pages 는 p1..pn(AlbumGallery 에 그대로 넣는 모양) */
export type WithdrawalAlbumConfirm = { confirmId: string; label: string; pages: WithdrawalPhoto[] };

export type WithdrawalAlbum = {
  title: string;
  date: string;
  /** 현장 사진(지금 그대로) */
  photos: WithdrawalPhoto[];
  /** 영업 확인서 그림(확인서 순서) — 없으면 [] */
  confirms: WithdrawalAlbumConfirm[];
};

type AlbumRow = { company: string; report_date: string; units: unknown; photos: unknown; confirms?: unknown };

function albumConfirms(v: unknown, reportId: string): WithdrawalAlbumConfirm[] {
  const out: WithdrawalAlbumConfirm[] = [];
  for (const c of Array.isArray(v) ? v : []) {
    if (!c || typeof c !== 'object') continue;
    const o = c as Record<string, unknown>;
    if (typeof o.id !== 'string') continue;
    const img = readStoredConfirmImage(o.image, reportId);
    if (!img) continue;
    const docNo = typeof o.docNo === 'string' ? o.docNo.trim() : '';
    const type = o.type === '철수' || o.type === '교체' ? o.type : '';
    out.push({
      confirmId: o.id,
      label: [docNo, `${type}${type ? ' ' : ''}확인서`].filter(Boolean).join(' '),
      pages: img.pages.map((p) => ({ path: p.path, url: withdrawalPublicUrl(p.path), at: p.at || img.capturedAt })),
    });
  }
  return out;
}

export async function getWithdrawalAlbum(rawId: string): Promise<WithdrawalAlbum | null> {
  const id = parseWithdrawalId(rawId);
  if (!id || !isSupabaseConfigured()) return null;
  const supabase = createAdminClient();
  const read = async (cols: string): Promise<{ data: unknown; error: { code?: string; message?: string } | null }> => {
    const { data, error } = await supabase.from(WITHDRAWAL_REPORTS_TABLE).select(cols).eq('id', id).maybeSingle();
    return { data, error };
  };
  let res = await read('company,report_date,units,photos,confirms');
  // 블록 C 전 — 옛 칸으로(그림 없이)
  if (res.error && isMissingConfirmColumns(res.error)) res = await read('company,report_date,units,photos');
  const { data, error } = res;
  if (error) {
    console.warn('[withdrawal] 앨범 읽기 실패', error.code ?? 'unknown');
    return null;
  }
  if (!data) return null;
  const r = data as unknown as AlbumRow;
  const count = Array.isArray(r.units) ? r.units.length : 0;
  const photos = (Array.isArray(r.photos) ? r.photos : []).filter(
    (p): p is WithdrawalPhoto => !!p && typeof (p as WithdrawalPhoto).path === 'string' && typeof (p as WithdrawalPhoto).url === 'string',
  );
  const label = `반출 보고${count ? `(${count}대)` : ''}`;
  return {
    title: [r.company.trim(), label].filter(Boolean).join(' · '),
    date: r.report_date ?? '',
    photos,
    confirms: albumConfirms(r.confirms, id),
  };
}
