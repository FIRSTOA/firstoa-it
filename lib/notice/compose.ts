import 'server-only';

/**
 * 공지 카톡 글을 서버가 만드는 **한 곳** — 미리 보기(previewNotice)·지금 보내기(sendNoticeNow)·예약 회차(dispatch)가 같이 씀(설계 §17 · NT4).
 * 재료 = readNoticeForSend 결과(DB 값) + 사진 장 수(앨범 폴더 list 1번) + 앨범 주소 → buildNoticeMessage(순수 — 미리 보기와 글자까지 같음).
 * 화면이 보낸 글은 여기 들어오지 않음(부르는 쪽이 seenMessage 와 비교만).
 * 앨범 주소 = `${origin}/album?id=${albumId}`(ITAS reportDraft 와 같은 꼴). origin 은 부르는 쪽이
 * lib/auth/groupware.ts siteOrigin(requestOriginOf(headers)) 로 만듦(NEXT_PUBLIC_SITE_URL → 운영 주소 → 요청 주소).
 * 사진을 못 세면 throw(store 오류 그대로) — 부르는 쪽이 처리(지금 보내기 = 오류, 깨움 = 건너뜀 read_failed).
 * 담당 돌아가기(설계 docs/tasks/2026-12-17-duty-rotation.md §5 · C1~C9): 담당이 켜진 공지만 본문과 사진 사이에 담당표를 붙임 — **붙이는 곳은 여기 하나**(DR3).
 *   스위치(NOTICE_DUTY_ENABLED)가 꺼져 있으면 담당 표를 안 읽음. 표 없음(SQL 59 전)·줄 없음·끔 = 담당표 없이 예전 글 그대로.
 *   못 읽으면 throw(dutyStore 가 한 번 다시 읽은 뒤) — 담당표 빠진 글이 나가는 것보다 안 가는 쪽.
 */
import { NOTICE_DUTY_ENABLED, NOTICE_PHOTO_MAX, noticeRoomByKey } from './config';
import { dutyText, dutyTextNow, longestDutyText, type DutySpec } from './duty';
import type { NoticeRuleSpec } from './schedule';
import { readDutyForSend } from './dutyStore';
import { buildNoticeMessage } from './message';
import { countNoticePhotos } from './photoStore';
import { readRule } from './store';

export type NoticeComposeInput = { id: string; title: string; body: string; roomKey: string; albumId: string };

export type NoticeComposeResult =
  | { ok: true; message: string; photoCount: number; room: string; roomKey: string; roomLabel: string }
  | { ok: false; code: 'empty' | 'too_long' | 'room_unknown' | 'no_origin' | 'duty_no_rule' | 'duty_invalid' };

/**
 * 담당표 글 — 없으면 ''. occMs = 예약 회차(읽은 next_run_at 그대로 — C1), 없으면(지금 보내기·미리 보기) 규칙을 읽어 오늘 → 다음 회차(C3 — 예약이 꺼져 있어도 읽음).
 * occRule = 그 회차의 예약(깨움이 이미 읽은 것 — 집중 청소를 그 달 마지막 회차로 셈. 없으면 + 7일로).
 */
async function dutyPart(noticeId: string, occMs?: number, occRule?: NoticeRuleSpec): Promise<{ ok: true; text: string } | { ok: false; code: 'duty_no_rule' | 'duty_invalid' }> {
  if (!NOTICE_DUTY_ENABLED) return { ok: true, text: '' };
  const duty = await readDutyForSend(noticeId);
  if (!duty?.enabled) return { ok: true, text: '' };
  if (!duty.spec) return { ok: false, code: 'duty_invalid' };
  if (occMs !== undefined) return { ok: true, text: dutyText(duty.spec, occMs, occRule) };
  const rule = await readRule(noticeId);
  const text = rule ? dutyTextNow(duty.spec, rule.spec, rule.skipAt ? Date.parse(rule.skipAt) : null, Date.now()) : null;
  return text === null ? { ok: false, code: 'duty_no_rule' } : { ok: true, text };
}

/**
 * 담당표를 붙여도 1,500자 안인가(C6 — 담당·본문을 저장할 때 미리 봄, 그날 아침 too_long 으로 조용히 빠지지 않게).
 * 가장 긴 회차(집중 청소 주 포함) + 사진 줄(장 수 한도까지 — 저장 뒤에 사진을 더 올려도 안 넘게)로 실제 글을 만들어 봄.
 */
export function fitsWithDuty(n: { title: string; body: string }, duty: DutySpec, origin: string): boolean {
  const base = String(origin ?? '').trim().replace(/\/+$/, '') || 'https://'.padEnd(60, 'x');
  const albumUrl = `${base}/album?id=00000000-0000-0000-0000-000000000000`;
  const built = buildNoticeMessage({ title: n.title, body: n.body, photoCount: NOTICE_PHOTO_MAX, albumUrl, dutyText: longestDutyText(duty) });
  return built.ok || built.code !== 'too_long';
}

export async function composeNoticeMessage(notice: NoticeComposeInput, origin: string, occMs?: number, occRule?: NoticeRuleSpec): Promise<NoticeComposeResult> {
  const room = noticeRoomByKey(String(notice.roomKey ?? ''));
  if (!room) return { ok: false, code: 'room_unknown' };
  const photoCount = await countNoticePhotos(String(notice.albumId ?? ''));
  const base = String(origin ?? '').trim().replace(/\/+$/, '');
  // 사진이 있는데 링크 앞부분을 못 만들면 사진 줄이 빠진 글이 나가므로 보내지 않음
  if (photoCount > 0 && !/^https?:\/\/[^/\s]+$/i.test(base)) return { ok: false, code: 'no_origin' };
  const albumUrl = photoCount > 0 ? `${base}/album?id=${notice.albumId}` : '';
  const duty = await dutyPart(String(notice.id ?? ''), occMs, occRule);
  if (!duty.ok) return { ok: false, code: duty.code };
  const built = buildNoticeMessage({ title: notice.title, body: notice.body, photoCount, albumUrl, dutyText: duty.text });
  if (!built.ok) return { ok: false, code: built.code };
  return { ok: true, message: built.message, photoCount, room: room.room, roomKey: room.key, roomLabel: room.label };
}
