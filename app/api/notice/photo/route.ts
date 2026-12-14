import { NextResponse } from 'next/server';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { NOTICE_PHOTO_MAX, NOTICE_PHOTO_MAX_BYTES } from '@/lib/notice/config';
import { isNoticeMissingTable, readNoticeForSend } from '@/lib/notice/store';
import { isNoticePhotoPath, listNoticePhotos, removeNoticePhotos, storeNoticePhoto } from '@/lib/notice/photoStore';
import { isSameSiteRequest, parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import { loginRequiredResponse, requireApiUser } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * 공지 사진(설계 docs/tasks/2026-12-11-notice-kakao.md §6-5 · NT3·NT17 · 검사실 N1) — 저장소 prep-photos 의 notice/<앨범 id>/ 폴더만.
 *   GET    ?noticeId=<공지 id>                    → { ok, albumId, photos }
 *   POST   { noticeId, base64, mediaType? }       → { ok, photo }   (한 장 — 화면이 한 장씩)
 *   DELETE { noticeId, paths: string[] }          → { ok, removed }
 *   실패 = { ok:false, code, error }.
 * - 셋 다 로그인한 사람만(시험 모드여도 사람 없으면 거절 — 공지는 회사 카톡방 글) + 같은 사이트 요청만.
 * - **앨범 id 는 늘 서버가 noticeId 로 찾음**(화면 값 안 받음). 경로·이름도 서버가 정함. JPEG(머리 FF D8 FF)만, 한 장 128B~2MB, 공지당 10장
 *   (올리기 직전 폴더를 다시 셈 — 동시에 올리면 드물게 넘을 수 있음). 보관된 공지는 올리기·지우기 거절.
 * - 카톡 스위치와 상관없이 됨(복사한 글의 앨범 링크가 열려야 해서). 로그·응답엔 code 만. revalidatePath 없음.
 */

const NO_STORE = { 'Cache-Control': 'no-store' };
const MAX_BASE64_CHARS = Math.ceil(NOTICE_PHOTO_MAX_BYTES / 3) * 4 + 8;
const MAX_BODY_BYTES = MAX_BASE64_CHARS + 4096;
const MSG_NO_TABLE = '공지 표가 아직 없어요 — 순서표 43번 SQL 먼저 실행해 주세요.';
const MSG_BAD_ID = '공지 번호가 이상해요 — 화면을 새로 고쳐 주세요.';

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}
function fail(code: string, error: string, status: number) {
  return json({ ok: false, code, error }, status);
}
const errCode = (err: unknown) =>
  String((err as { code?: string } | null)?.code ?? (err as { statusCode?: string } | null)?.statusCode ?? 'unknown').slice(0, 12);

function failFrom(err: unknown, what: string, msg: string) {
  if (isNoticeMissingTable(err)) return fail('no_table', MSG_NO_TABLE, 503);
  console.warn(`[notice-photo] ${what}`, errCode(err));
  return fail('error', msg, 503);
}

async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  const len = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(len) && len > MAX_BODY_BYTES) return null;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return null;
    const body: unknown = JSON.parse(text);
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function GET(req: Request) {
  const g = await requireApiUser();
  if (!g.ok) return g.response;
  if (!g.user) return loginRequiredResponse();
  if (!isSameSiteRequest(req.headers, { allowNoHeaders: true })) return fail('denied', '이 앱 화면에서만 볼 수 있어요.', 403);
  if (!isSupabaseConfigured()) return fail('error', 'Supabase 설정이 없어요.', 503);
  const nid = parseUuid(new URL(req.url).searchParams.get('noticeId'));
  if (!nid) return fail('invalid', MSG_BAD_ID, 400);
  try {
    const n = await readNoticeForSend(nid);
    if (!n) return fail('not_found', '공지를 찾지 못했어요 — 목록을 새로 고쳐 주세요.', 404);
    return json({ ok: true, albumId: n.albumId, photos: await listNoticePhotos(n.albumId) });
  } catch (err) {
    return failFrom(err, '사진 목록 실패', '사진 목록을 못 읽었어요 — 잠시 뒤 다시 열어 주세요.');
  }
}

export async function POST(req: Request) {
  const g = await requireApiUser();
  if (!g.ok) return g.response;
  if (!g.user) return loginRequiredResponse();
  if (!isSameSiteRequest(req.headers)) return fail('denied', '이 앱 화면에서만 올릴 수 있어요.', 403);
  if (!isSupabaseConfigured()) return fail('error', 'Supabase 설정이 없어요.', 503);
  const body = await readBody(req);
  if (!body) return fail('too_big', '사진이 너무 크거나 비어 있어요(한 장 2MB까지).', 413);
  const nid = parseUuid(body.noticeId);
  if (!nid) return fail('invalid', MSG_BAD_ID, 400);
  if (body.mediaType !== undefined && body.mediaType !== 'image/jpeg') return fail('not_jpeg', '사진은 JPEG 로 줄여서 올려 주세요.', 415);
  if (typeof body.base64 !== 'string' || !body.base64) return fail('invalid', '사진 데이터가 없어요.', 400);
  if (body.base64.length > MAX_BASE64_CHARS) return fail('too_big', '사진이 너무 커요(한 장 2MB까지).', 413);
  const jpeg = Buffer.from(body.base64, 'base64');
  if (jpeg.length < 128 || jpeg.length > NOTICE_PHOTO_MAX_BYTES) return fail('too_big', '사진이 너무 크거나 작아요(한 장 2MB까지).', 413);
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) return fail('not_jpeg', 'JPEG 사진만 올릴 수 있어요.', 415);

  try {
    const n = await readNoticeForSend(nid);
    if (!n) return fail('not_found', '공지를 찾지 못했어요 — 목록을 새로 고쳐 주세요.', 404);
    if (n.archivedAt) return fail('archived', '보관한 공지예요 — 되살린 뒤 올려 주세요.', 409);
    // 올리기 직전 폴더를 다시 셈
    if ((await listNoticePhotos(n.albumId)).length >= NOTICE_PHOTO_MAX) {
      return fail('limit', `사진은 ${NOTICE_PHOTO_MAX}장까지예요.`, 409);
    }
    return json({ ok: true, photo: await storeNoticePhoto(n.albumId, jpeg) });
  } catch (err) {
    return failFrom(err, '사진 올리기 실패', '사진을 못 올렸어요 — 잠시 뒤 다시 올려 주세요.');
  }
}

export async function DELETE(req: Request) {
  const g = await requireApiUser();
  if (!g.ok) return g.response;
  if (!g.user) return loginRequiredResponse();
  if (!isSameSiteRequest(req.headers)) return fail('denied', '이 앱 화면에서만 지울 수 있어요.', 403);
  if (!isSupabaseConfigured()) return fail('error', 'Supabase 설정이 없어요.', 503);
  const body = await readBody(req);
  if (!body) return fail('invalid', '지울 사진이 비어 있어요.', 400);
  const nid = parseUuid(body.noticeId);
  if (!nid) return fail('invalid', MSG_BAD_ID, 400);
  const raw = Array.isArray(body.paths) ? [...new Set(body.paths)] : [];
  if (!raw.length || raw.length > NOTICE_PHOTO_MAX) return fail('invalid', '지울 사진이 비어 있거나 너무 많아요.', 400);
  try {
    const n = await readNoticeForSend(nid);
    if (!n) return fail('not_found', '공지를 찾지 못했어요 — 목록을 새로 고쳐 주세요.', 404);
    if (n.archivedAt) return fail('archived', '보관한 공지예요 — 되살린 뒤 지워 주세요.', 409);
    if (!raw.every((p) => isNoticePhotoPath(n.albumId, p))) return fail('invalid', '이 공지의 사진이 아닌 경로가 있어요.', 400);
    await removeNoticePhotos(n.albumId, raw as string[]);
    return json({ ok: true, removed: raw.length });
  } catch (err) {
    return failFrom(err, '사진 지우기 실패', '사진을 못 지웠어요 — 잠시 뒤 다시 해 주세요.');
  }
}
