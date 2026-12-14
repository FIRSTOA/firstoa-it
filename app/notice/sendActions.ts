'use server';

/**
 * 공지 카톡 액션 — 미리 보기·지금 보내기·보낸 기록·글 보기·🔁 다시 보내기·[확인함]. async 함수만 export('use server' — 상수·타입은 lib/notice/*).
 * 설계 docs/tasks/2026-12-11-notice-kakao.md §6-1 · §6-4 · §17 C · §10 NT3~NT5·NT19 · §16 N1·N4·N8.
 * - 전부 첫 줄 `requireUser()` — 사람이 없으면(null) login_needed 로 거절(시험 모드여도 — N1). 'on' 의 throw 는 잡지 않고 그대로.
 *   그다음 같은 사이트 요청 확인. 이름 = 로그인 이름(NOTICE_BY_MAX 로 자름) — 적는 칸 없음.
 * - 보내는 글은 **서버가 DB 값으로** lib/notice/compose.ts 한 곳에서 만듦(NT4). 화면이 본 글(seenMessage)은 비교에만 — 다르면 changed + 새 글.
 * - 보내기 전 막기(스위치·보관·방·글·하루 한도·이 공지 하루 바로·모름 남음·10분 안 다시)는 전부 줄 넣기·차지 **전**(NT5).
 * - 카톡은 lib/notice/sendStore.ts deliverNoticeKakao 한 길 — 요청 안에서 끝냄(after() 아님 — NT19), 자동 재시도 0.
 * - revalidatePath 를 부르지 않음(돌려준 값으로 화면이 갱신). 로그·오류엔 code 만(글·방·제목·이름 없음).
 */
import { headers } from 'next/headers';
import { requireUser, type SessionUser } from '@/lib/auth/session';
import { requestOriginOf, siteOrigin } from '@/lib/auth/groupware';
import { composeNoticeMessage } from '@/lib/notice/compose';
import {
  NOTICE_AGAIN_MINUTES,
  NOTICE_BY_MAX,
  NOTICE_DAILY_MAX,
  NOTICE_KAKAO_ENABLED,
  NOTICE_MESSAGE_MAX,
  NOTICE_NOW_PER_NOTICE_DAY,
} from '@/lib/notice/config';
import type { NoticeSendState } from '@/lib/notice/message';
import {
  confirmNoticeSendManually,
  countSendsToday,
  deliverNoticeKakao,
  hasUncertainOpen,
  insertNoticeSend,
  lastSentWithin,
  readNoticeSend,
  readNoticeSendMessage,
  readNoticeSends,
  type NoticeKakaoDelivery,
} from '@/lib/notice/sendStore';
import { isNoticeMissingTable, readNoticeForSend } from '@/lib/notice/store';
import type { NoticeActionFail, NoticeActionResult, NoticeSendRow } from '@/lib/notice/types';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { isSameSiteRequest, parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';

const TEXT: Record<string, string> = {
  login_needed: '로그인한 사람만 쓸 수 있어요 — 화면을 새로 고쳐 로그인한 뒤 다시 해 주세요.',
  denied: '이 앱 화면에서만 할 수 있어요.',
  no_table: '공지 표가 아직 없어요 — 순서표 43번 SQL 먼저 실행해 주세요.',
  error: '공지를 다루지 못했어요 — 잠시 뒤 다시 해 주세요.',
  invalid: '번호나 입력 모양이 이상해요 — 화면을 새로 고쳐 주세요.',
  not_found: '공지나 기록을 찾지 못했어요 — 화면을 새로 고쳐 주세요.',
  archived: '보관한 공지예요 — 되살린 뒤 보내 주세요.',
  room_unknown: '보낼 카톡방이 목록에 없어요 — 글쓰기에서 방을 다시 골라 저장해 주세요.',
  room_changed: '그 사이 이 공지의 카톡방이 바뀌어 예전 글은 보내지 않았어요 — 새로 [📨 지금 보내기] 해 주세요.',
  empty: '글이나 사진이 있어야 보내요.',
  too_long: `글이 ${NOTICE_MESSAGE_MAX.toLocaleString('ko-KR')}자를 넘었어요 — 줄여서 저장해 주세요.`,
  no_origin: '사진 링크 주소를 만들지 못했어요 — 화면을 새로 고쳐 다시 해 주세요.',
  off: '카톡 보내기는 아직 꺼져 있어요 — [📋 글 복사]로 카톡방에 붙여 주세요.',
  changed: '그 사이 글이 바뀌었어요 — 아래 글을 확인하고 다시 눌러 주세요.',
  too_soon: `${NOTICE_AGAIN_MINUTES}분 안에 같은 방에 보냈어요 — 또 보낼까요?`,
  daily_cap: `오늘 보낼 수 있는 공지(${NOTICE_DAILY_MAX}건)를 다 썼어요 — 내일 다시 보내 주세요.`,
  too_many: `이 공지는 오늘 '지금 보내기'를 ${NOTICE_NOW_PER_NOTICE_DAY}번 했어요 — 내일 다시 보내 주세요.`,
  uncertain_open: '앞서 보낸 글이 갔는지 몰라요 — 카톡방을 보고 [확인함]을 먼저 눌러 주세요.',
  already: '이미 보낸 요청이에요 — 보낸 기록을 다시 읽어 확인해 주세요.',
  not_retryable: '다시 보낼 수 있는 줄이 아니에요 — 실패한(안 간) 줄만 다시 보낼 수 있어요.',
  conflict: '그 사이 카톡 상태가 바뀌었어요 — 보낸 기록을 다시 읽어 확인해 주세요.',
};

function fail(code: string, error?: string): NoticeActionFail {
  return { ok: false, code, error: error ?? TEXT[code] ?? TEXT.error };
}

/** lib 가 던진 오류 → 표 없음 / 그 밖(code 로그 — 행 값 없음) */
function failFrom(err: unknown, what: string): NoticeActionFail {
  if (isNoticeMissingTable(err)) return fail('no_table');
  const code = String((err as { code?: unknown } | null)?.code ?? 'exception').slice(0, 12);
  console.warn(`[notice-send] ${what}`, code);
  return fail('error', `공지를 다루지 못했어요(오류 ${code}) — 잠시 뒤 다시 해 주세요.`);
}

type ReqHeaders = Awaited<ReturnType<typeof headers>>;

/** requireUser 다음 — 같은 사이트·Supabase 설정 */
async function guard(): Promise<{ h: ReqHeaders } | { fail: NoticeActionFail }> {
  const h = await headers();
  if (!isSameSiteRequest(h)) return { fail: fail('denied') };
  if (!isSupabaseConfigured()) return { fail: fail('error', 'Supabase 설정이 없어 공지를 쓸 수 없어요.') };
  return { h };
}

/** 로그인 이름(없으면 아이디) — DB 검사 20자(코드포인트) */
function byOf(u: SessionUser): string {
  return Array.from(String(u.name || u.username || '').trim()).slice(0, NOTICE_BY_MAX).join('');
}

/** 앨범 링크 앞부분 — 깨움과 같은 함수(NEXT_PUBLIC_SITE_URL → 운영 주소 → 요청 주소) → 미리 보기·지금 보내기·예약 글이 같음 */
function originOf(h: ReqHeaders): string {
  return siteOrigin(requestOriginOf(h) ?? '');
}

/** 카톡 결과 → 줄 상태(줄을 다시 못 읽었을 때만) */
function stateOfDelivery(d: NoticeKakaoDelivery): NoticeSendState {
  if (d.kakao === 'sent' || d.kakao === 'already') return 'sent';
  if (d.kakao === 'uncertain') return 'uncertain';
  if (d.kakao === 'failed') return 'failed';
  return 'pending';
}

/** 넣은 뒤 줄을 다시 읽어 상태 — 못 읽으면 카톡 결과로 */
async function stateAfter(sendId: string, d: NoticeKakaoDelivery): Promise<{ state: NoticeSendState; kakaoError: string; row: NoticeSendRow | null }> {
  try {
    const row = await readNoticeSend(sendId);
    if (row) return { state: row.state, kakaoError: row.kakaoError, row };
  } catch {
    // 아래로 — 줄을 다시 못 읽어도 카톡 결과는 알려 줌(로그는 readNoticeSend 가 code 로 남김)
  }
  const kakaoError = d.kakao === 'failed' || d.kakao === 'uncertain' ? d.code : '';
  return { state: stateOfDelivery(d), kakaoError, row: null };
}

async function deliverSafe(sendId: string, what: string): Promise<NoticeKakaoDelivery> {
  try {
    return await deliverNoticeKakao(sendId);
  } catch (err) {
    console.warn(`[notice-send] ${what}`, String((err as { code?: unknown } | null)?.code ?? 'unknown').slice(0, 12));
    return { kakao: 'not_started', code: 'read_failed' };
  }
}

// ───────── 미리 보기 ─────────

/**
 * 미리 보기(§6-4) — 서버가 저장된 값으로 만든 글 + 사진 수 + 방. 쓰기 0. 지금 보내기 확인 창·말풍선이 이 글을 그대로 씀.
 * 글·사진이 없거나 너무 길면 실패(empty·too_long) — 화면이 그 이유를 보여 줌.
 */
export async function previewNotice(
  id: string,
): Promise<NoticeActionResult<{ message: string; photoCount: number; roomLabel: string; room: string; kakaoEnabled: boolean }>> {
  const u = await requireUser();
  if (!u) return fail('login_needed');
  const g = await guard();
  if ('fail' in g) return g.fail;
  const nid = parseUuid(id);
  if (!nid) return fail('invalid');
  try {
    const notice = await readNoticeForSend(nid);
    if (!notice) return fail('not_found');
    if (notice.archivedAt) return fail('archived');
    const c = await composeNoticeMessage(notice, originOf(g.h));
    if (!c.ok) return fail(c.code);
    return { ok: true, message: c.message, photoCount: c.photoCount, roomLabel: c.roomLabel, room: c.room, kakaoEnabled: NOTICE_KAKAO_ENABLED };
  } catch (err) {
    return failFrom(err, '미리 보기 실패');
  }
}

// ───────── 지금 보내기 ─────────

/**
 * 지금 보내기(§6-1): 사람 → 같은 사이트 → 스위치(꺼짐 = off, 줄 0) → 공지 다시 읽기(보관 = archived) → 서버가 글(방·사진·글 검사)
 * → seenMessage 와 글자까지 다르면 changed(새 글) → 하루 전체 → 이 공지 오늘 바로 → 모름 남음 → 10분 안 다시(again 없으면 too_soon)
 * → 줄 insert(occ_key 'now:<nonce>' — 23505 = already, 두 번 누름) → deliverNoticeKakao → 줄 상태.
 */
export async function sendNoticeNow(input: {
  noticeId: string;
  seenMessage: string;
  nonce: string;
  again?: boolean;
}): Promise<NoticeActionResult<{ state: NoticeSendState; sendId: string; kakaoError: string }> | (NoticeActionFail & { message: string })> {
  const u = await requireUser();
  if (!u) return fail('login_needed');
  const g = await guard();
  if ('fail' in g) return g.fail;
  if (!NOTICE_KAKAO_ENABLED) return fail('off');
  const nid = parseUuid(input?.noticeId);
  const nonce = parseUuid(input?.nonce); // 소문자 uuid(DB 검사 'now:<소문자 uuid>')
  const seen = input?.seenMessage;
  if (!nid || !nonce || typeof seen !== 'string' || seen.length > 8000) return fail('invalid');
  const by = byOf(u);

  try {
    const notice = await readNoticeForSend(nid);
    if (!notice) return fail('not_found');
    if (notice.archivedAt) return fail('archived');
    const c = await composeNoticeMessage(notice, originOf(g.h));
    if (!c.ok) return fail(c.code);
    if (c.message !== seen) return { ...fail('changed'), message: c.message };

    // 막기 — 전부 줄 넣기 전(NT5). 하루 한도는 한국 날짜·보내는 줄(대기·실패 포함 — N8)
    if ((await countSendsToday()) >= NOTICE_DAILY_MAX) return fail('daily_cap');
    if ((await countSendsToday({ noticeId: nid, kind: 'now' })) >= NOTICE_NOW_PER_NOTICE_DAY) return fail('too_many');
    if (await hasUncertainOpen(nid)) return fail('uncertain_open');
    if (input?.again !== true) {
      const last = await lastSentWithin(nid, c.room, NOTICE_AGAIN_MINUTES);
      if (last) {
        const min = Math.max(0, Math.floor((Date.now() - Date.parse(last)) / 60_000));
        return fail('too_soon', `${min < 1 ? '방금' : `${min}분 전에`} 같은 방에 보냈어요 — 또 보낼까요?`);
      }
    }

    const ins = await insertNoticeSend({
      noticeId: nid,
      kind: 'now',
      occKey: `now:${nonce}`,
      outcome: '',
      room: c.room,
      message: c.message,
      photoCount: c.photoCount,
      sentBy: by,
    });
    if (!ins.ok) return ins.code === 'already' ? fail('already') : fail('error', '보낸 기록을 남기지 못해 보내지 않았어요 — 잠시 뒤 다시 해 주세요.');

    const d = await deliverSafe(ins.id, '지금 보내기 — 카톡 넣기 중단');
    const after = await stateAfter(ins.id, d);
    return { ok: true, state: after.state, sendId: ins.id, kakaoError: after.kakaoError };
  } catch (err) {
    return failFrom(err, '지금 보내기 실패');
  }
}

// ───────── 보낸 기록 ─────────

/** 공지 하나의 보낸 기록(최근 30줄, 보낸 글 칸 없음) — 상세 기록 상자(2분 자동 새로 고침이 이것만 부름) */
export async function listNoticeSends(noticeId: string): Promise<NoticeActionResult<{ rows: NoticeSendRow[] }>> {
  const u = await requireUser();
  if (!u) return fail('login_needed');
  const g = await guard();
  if ('fail' in g) return g.fail;
  const nid = parseUuid(noticeId);
  if (!nid) return fail('invalid');
  try {
    return { ok: true, rows: await readNoticeSends(nid, 30) };
  } catch (err) {
    return failFrom(err, '기록 읽기 실패');
  }
}

/** 기록 한 줄의 보낸 글(펼칠 때만) */
export async function getNoticeSendMessage(sendId: string): Promise<NoticeActionResult<{ message: string }>> {
  const u = await requireUser();
  if (!u) return fail('login_needed');
  const g = await guard();
  if ('fail' in g) return g.fail;
  const sid = parseUuid(sendId);
  if (!sid) return fail('invalid');
  try {
    const message = await readNoticeSendMessage(sid);
    if (message === null) return fail('not_found');
    return { ok: true, message };
  } catch (err) {
    return failFrom(err, '보낸 글 읽기 실패');
  }
}

// ───────── 🔁 다시 보내기 · [확인함] ─────────

/**
 * 🔁 다시 보내기 — **안 간 보내는 줄(실패·멈춘 대기 — sent_at 없음)만, 저장된 글 그대로**(다시 만들지 않음).
 * 스위치 꺼짐 = off · 보관 = archived · 같은 공지에 모름 남음 = uncertain_open · 하루 한도(이 줄은 빼고 셈 — 이미 만든 줄이라) = daily_cap.
 * 차지가 sent_at 조건부라 두 사람이 동시에 눌러도 카톡은 1번. 방이 바뀌었으면 보내지 않음(room_changed — N3).
 */
export async function retryNoticeSend(input: {
  sendId: string;
}): Promise<NoticeActionResult<{ state: NoticeSendState; kakaoError: string; row: NoticeSendRow | null }>> {
  const u = await requireUser();
  if (!u) return fail('login_needed');
  const g = await guard();
  if ('fail' in g) return g.fail;
  if (!NOTICE_KAKAO_ENABLED) return fail('off');
  const sid = parseUuid(input?.sendId);
  if (!sid) return fail('invalid');
  try {
    const cur = await readNoticeSend(sid);
    if (!cur) return fail('not_found');
    if (cur.outcome !== '' || cur.sentAt) return fail('not_retryable');
    const notice = await readNoticeForSend(cur.noticeId);
    if (!notice) return fail('not_found');
    if (notice.archivedAt) return fail('archived');
    if (await hasUncertainOpen(cur.noticeId)) return fail('uncertain_open');
    if ((await countSendsToday({ excludeId: sid })) >= NOTICE_DAILY_MAX) return fail('daily_cap');

    const d = await deliverSafe(sid, '다시 보내기 — 카톡 넣기 중단');
    if (d.kakao === 'not_started' && (d.code === 'room_changed' || d.code === 'room_unknown' || d.code === 'off' || d.code === 'empty')) {
      return fail(d.code);
    }
    const after = await stateAfter(sid, d);
    return { ok: true, state: after.state, kakaoError: after.kakaoError, row: after.row };
  } catch (err) {
    return failFrom(err, '다시 보내기 실패');
  }
}

/**
 * [확인함] — 사람이 카톡방을 본 뒤(outbox 안 부름 — N4). 스위치와 상관없이 됨.
 * - 모름(uncertain): expectedSentAt = 화면이 본 row.sentAt 그대로 → 모름 표시만 지움
 * - 실패·대기인데 📋 글 복사로 직접 보냄: expectedSentAt = null → '보냄'으로(이후 🔁 막힘)
 * 이름 = 로그인 이름. 그 사이 상태가 바뀌었으면 conflict.
 */
export async function confirmNoticeSend(input: {
  sendId: string;
  expectedSentAt: string | null;
}): Promise<NoticeActionResult<{ state: NoticeSendState; row: NoticeSendRow }>> {
  const u = await requireUser();
  if (!u) return fail('login_needed');
  const g = await guard();
  if ('fail' in g) return g.fail;
  const sid = parseUuid(input?.sendId);
  if (!sid) return fail('invalid');
  const exp = input?.expectedSentAt ?? null;
  if (exp !== null && (typeof exp !== 'string' || !exp || exp.length > 64)) return fail('invalid');
  try {
    const changed = await confirmNoticeSendManually(sid, exp, byOf(u));
    const cur = await readNoticeSend(sid);
    if (!cur) return fail('not_found');
    if (!changed) return fail('conflict');
    return { ok: true, state: cur.state, row: cur };
  } catch (err) {
    return failFrom(err, '확인함 실패');
  }
}
