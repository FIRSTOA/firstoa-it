import 'server-only';

/**
 * 공개 앨범(/album?id=) — 출고 준비 → 반출 → 입고 → **ITAS 처리 사진**(넷째, 설계 docs/tasks/2026-12-11-itas-ai-guide-photos.md N24·K10).
 * 로그인 없이 보이므로 제목(업체명)·접수일·처리 전/후 사진만 — 증상·처리내용·처리자·연락처·주소·자산번호 없음.
 * 찾는 열쇠 = 앨범 id(접수 id 아님). DB 를 묻기 전에 uuid 꼴부터 봄(K20 — 아무 글자면 22P02).
 * select = 앨범 표 2칸(id·ticket_id) + 접수 표 vendor·receipt_date 2칸. 사진은 폴더를 바로 읽음(보낸 뒤 더 올린 사진도 보임).
 * 표가 없거나(SQL 전)·읽기 실패면 null("앨범을 찾을 수 없어요") — 앨범 화면이 죽지 않게. 실패는 code 로그.
 */
import { createAdminClient, isSupabaseConfigured, ITAS_ALBUMS_TABLE, ITAS_TICKETS_TABLE } from '@/lib/supabase/server';
import { parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import { listItasPhotos } from './photoStore';
import { itasAlbumTitle, type ItasPhoto } from './reportMessage';

export type ItasAlbumSection = { label: '처리 전' | '처리 후'; photos: ItasPhoto[] };
/** sections = 사진이 있는 묶음만(처리 전 → 처리 후) */
export type ItasAlbum = { title: string; date: string; photos: ItasPhoto[]; sections: ItasAlbumSection[] };

const logCode = (what: string, code: unknown) => console.warn(`[itas-photo] ${what}`, String(code ?? 'unknown').slice(0, 12));

export async function getItasAlbum(albumId: string): Promise<ItasAlbum | null> {
  const id = parseUuid(albumId);
  if (!id || !isSupabaseConfigured()) return null;
  const sb = createAdminClient();

  const { data: a, error: aErr } = await sb.from(ITAS_ALBUMS_TABLE).select('id,ticket_id').eq('id', id).maybeSingle();
  if (aErr) {
    logCode('앨범 읽기 실패', aErr.code);
    return null;
  }
  const album = a as { id: string; ticket_id: string } | null;
  if (!album) return null;

  const { data: t, error: tErr } = await sb.from(ITAS_TICKETS_TABLE).select('vendor,receipt_date').eq('id', album.ticket_id).maybeSingle();
  if (tErr) {
    logCode('앨범 접수 읽기 실패', tErr.code);
    return null;
  }
  const ticket = t as { vendor: string | null; receipt_date: string | null } | null;

  let photos: ItasPhoto[];
  try {
    photos = await listItasPhotos(id);
  } catch (err) {
    logCode('앨범 사진 읽기 실패', (err as { code?: unknown } | null)?.code);
    return null;
  }
  const sections: ItasAlbumSection[] = [];
  const before = photos.filter((p) => p.kind === 'before');
  const after = photos.filter((p) => p.kind === 'after');
  if (before.length) sections.push({ label: '처리 전', photos: before });
  if (after.length) sections.push({ label: '처리 후', photos: after });
  return {
    title: itasAlbumTitle(ticket?.vendor ?? ''),
    date: /^\d{4}-\d{2}-\d{2}/.test(ticket?.receipt_date ?? '') ? (ticket?.receipt_date ?? '').slice(0, 10) : '',
    photos: [...before, ...after],
    sections,
  };
}
