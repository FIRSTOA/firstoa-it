import 'server-only';

/**
 * 공지 카톡 글을 서버가 만드는 **한 곳** — 미리 보기(previewNotice)·지금 보내기(sendNoticeNow)·예약 회차(dispatch)가 같이 씀(설계 §17 · NT4).
 * 재료 = readNoticeForSend 결과(DB 값) + 사진 장 수(앨범 폴더 list 1번) + 앨범 주소 → buildNoticeMessage(순수 — 미리 보기와 글자까지 같음).
 * 화면이 보낸 글은 여기 들어오지 않음(부르는 쪽이 seenMessage 와 비교만).
 * 앨범 주소 = `${origin}/album?id=${albumId}`(ITAS reportDraft 와 같은 꼴). origin 은 부르는 쪽이
 * lib/auth/groupware.ts siteOrigin(requestOriginOf(headers)) 로 만듦(NEXT_PUBLIC_SITE_URL → 운영 주소 → 요청 주소).
 * 사진을 못 세면 throw(store 오류 그대로) — 부르는 쪽이 처리(지금 보내기 = 오류, 깨움 = 건너뜀 read_failed).
 */
import { noticeRoomByKey } from './config';
import { buildNoticeMessage } from './message';
import { countNoticePhotos } from './photoStore';

export type NoticeComposeInput = { title: string; body: string; roomKey: string; albumId: string };

export type NoticeComposeResult =
  | { ok: true; message: string; photoCount: number; room: string; roomKey: string; roomLabel: string }
  | { ok: false; code: 'empty' | 'too_long' | 'room_unknown' | 'no_origin' };

export async function composeNoticeMessage(notice: NoticeComposeInput, origin: string): Promise<NoticeComposeResult> {
  const room = noticeRoomByKey(String(notice.roomKey ?? ''));
  if (!room) return { ok: false, code: 'room_unknown' };
  const photoCount = await countNoticePhotos(String(notice.albumId ?? ''));
  const base = String(origin ?? '').trim().replace(/\/+$/, '');
  // 사진이 있는데 링크 앞부분을 못 만들면 사진 줄이 빠진 글이 나가므로 보내지 않음
  if (photoCount > 0 && !/^https?:\/\/[^/\s]+$/i.test(base)) return { ok: false, code: 'no_origin' };
  const albumUrl = photoCount > 0 ? `${base}/album?id=${notice.albumId}` : '';
  const built = buildNoticeMessage({ title: notice.title, body: notice.body, photoCount, albumUrl });
  if (!built.ok) return { ok: false, code: built.code };
  return { ok: true, message: built.message, photoCount, room: room.room, roomKey: room.key, roomLabel: room.label };
}
