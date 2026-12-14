import 'server-only';

/**
 * 공개 앨범(/album?id=) 다섯째 갈래 — 공지(설계 §6-5 · NT17). 로그인 없이 보이므로 **공지 제목(title 한 칸)과 사진만**:
 * 본문·방·이름·예약 없음. 찾는 열쇠 = album_id(공지 id 아님). DB 를 묻기 전에 uuid 꼴부터 봄(아무 글자면 22P02).
 * 표가 없거나(SQL 전)·읽기 실패면 null("앨범을 찾을 수 없어요") — 앨범 화면이 죽지 않게. 실패는 code 만 로그.
 */
import { createAdminClient, isSupabaseConfigured, NOTICES_TABLE } from '@/lib/supabase/server';
import { parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import { listNoticePhotos } from './photoStore';
import type { PrepPhoto } from '@/lib/shipmentPrep';

/** date 는 앨범 화면 공용 틀을 맞추는 빈 값(공지는 날짜를 안 보임) */
export type NoticeAlbum = { title: string; date: ''; photos: PrepPhoto[] };

const logCode = (what: string, code: unknown) => console.warn(`[notice-album] ${what}`, String(code ?? 'unknown').slice(0, 12));

export async function getNoticeAlbum(albumId: string): Promise<NoticeAlbum | null> {
  const id = parseUuid(albumId);
  if (!id || !isSupabaseConfigured()) return null;
  const { data, error } = await createAdminClient().from(NOTICES_TABLE).select('title').eq('album_id', id).maybeSingle();
  if (error) {
    logCode('앨범 읽기 실패', error.code);
    return null;
  }
  const title = (data as { title?: unknown } | null)?.title;
  if (typeof title !== 'string') return null;
  try {
    const photos = await listNoticePhotos(id);
    // 파일 이름 앞 14자리 = 올린 한국 시각(PrepPhoto.at 은 표시용 문자열)
    return { title, date: '', photos: photos.map((p) => ({ path: p.path, url: p.url, at: p.name.slice(0, 14) })) };
  } catch (err) {
    logCode('앨범 사진 읽기 실패', (err as { code?: unknown } | null)?.code);
    return null;
  }
}
