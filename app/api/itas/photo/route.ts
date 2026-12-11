import { NextResponse } from 'next/server';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import {
  checkPhotoTicket,
  ensureItasAlbum,
  isItasMissingTableError,
  isItasPhotoPath,
  listItasPhotos,
  readItasAlbumId,
  removeItasPhotos,
  storeItasPhoto,
  type ItasPhoto,
} from '@/lib/itas/photoStore';
import { ITAS_PHOTO_MAX_BYTES, ITAS_PHOTO_MAX_PER_KIND, ITAS_REPORT_PHOTO_PATHS_MAX, type ItasPhotoKind } from '@/lib/itas/reportConfig';
import type { ItasPhotoFail, ItasPhotoFailCode, ItasPhotoWithLock } from '@/lib/itas/reportMessage';
import { lockedPhotoPaths } from '@/lib/itas/reportStore';
import { isSameSiteRequest, parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import { requireApiUser } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * ITAS 처리 전·후 사진(설계 docs/tasks/2026-12-11-itas-ai-guide-photos.md N20~N23 · §5-2 · 검사실 K18·K20) — 저장소 prep-photos 의 itas/<앨범 id>/ 폴더만.
 * 입고 app/api/receiving/photo/route.ts 의 JSON base64 길과 같은 모양.
 *   GET    ?ticketId=<접수 id>                                → ItasPhotoListOk   { ok, albumId, photos(+locked), maxPerKind }
 *   POST   { ticketId, kind:'before'|'after', base64, mediaType?, by? } → ItasPhotoPostOk   { ok, albumId, photo }  (한 장 — 화면이 3장씩)
 *   DELETE { ticketId, paths: string[] }                       → ItasPhotoDeleteOk { ok, photos }  (카톡에 든 사진이 하나라도 있으면 409 locked)
 *   실패 = ItasPhotoFail { ok:false, code, error }.
 * - 셋 다 같은 사이트 요청만(GET 만 헤더 둘 다 없는 오래된 브라우저 허용). **앨범 id 는 늘 서버가 ticketId 로 찾음**(화면 값 안 받음 — K20).
 * - 경로·이름은 서버가 정함. JPEG(머리 FF D8 FF)만, 한 장 128B~2MB, 처리 전·후 각 15장(올리기 직전 폴더 다시 읽음 — 동시에 올리면 드물게 1~2장 넘을 수 있음).
 * - 올리기 조건(N22) = 접수 있음 · 합쳐지지 않음 · 처리 줄을 연 접수. 지우기는 카톡 보고 줄(상태 무관)의 사진이면 거절(N23 —
 *   잘못 올린 잠긴 사진은 사람이 Supabase Storage 에서 직접 지움, K18).
 * - 카톡 스위치와 상관없이 됨(복사한 글의 앨범 링크가 열려야 해서). 로그·응답엔 code 만. revalidatePath 없음.
 * 로그인 붙일 때 같이 막을 곳(N36).
 */

const NO_STORE = { 'Cache-Control': 'no-store' };
/** base64 글자 수 상한(2MB → 4/3 배 + 여유) */
const MAX_BASE64_CHARS = Math.ceil(ITAS_PHOTO_MAX_BYTES / 3) * 4 + 8;
/** 요청 본문 상한(JSON 포장 여유 포함) — Vercel 함수 본문 한도 4.5MB 안 */
const MAX_BODY_BYTES = MAX_BASE64_CHARS + 4096;

const MSG_NO_TABLE = '사진 표가 아직 없어요 — 순서표 40번 SQL 먼저 실행해 주세요.';
const MSG_BAD_ID = '접수 번호가 이상해요 — 화면을 새로 고쳐 주세요.';

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}
function fail(code: ItasPhotoFailCode, error: string, status: number) {
  return json({ ok: false, code, error } satisfies ItasPhotoFail, status);
}

const errCode = (err: unknown) =>
  String((err as { code?: string } | null)?.code ?? (err as { statusCode?: string } | null)?.statusCode ?? 'unknown').slice(0, 12);

/** 표 없음은 no_table, 그 밖은 error(code 로그) */
function failFrom(err: unknown, what: string, msg: string) {
  if (isItasMissingTableError(err)) return fail('no_table', MSG_NO_TABLE, 503);
  console.warn(`[itas-photo] ${what}`, errCode(err));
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

function withLock(photos: readonly ItasPhoto[], locked: ReadonlySet<string>): ItasPhotoWithLock[] {
  return photos.map((p) => ({ ...p, locked: locked.has(p.path) }));
}

const TICKET_FAIL: Record<'not_found' | 'merged' | 'no_work', [ItasPhotoFailCode, string, number]> = {
  not_found: ['not_found', '접수를 찾지 못했어요 — 목록을 새로 고쳐 주세요.', 404],
  merged: ['merged', '같은 접수로 합쳐졌어요 — 남은 접수에서 사진을 올려 주세요.', 409],
  no_work: ['no_work', '처리 칸을 먼저 열어 주세요(접수 상세를 다시 열면 돼요).', 409],
};

export async function GET(req: Request) {
  const gate = await requireApiUser();
  if (!gate.ok) return gate.response;
  if (!isSameSiteRequest(req.headers, { allowNoHeaders: true })) return fail('denied', '이 앱 화면에서만 볼 수 있어요.', 403);
  if (!isSupabaseConfigured()) return fail('error', 'Supabase 설정이 없어요.', 503);
  const tid = parseUuid(new URL(req.url).searchParams.get('ticketId'));
  if (!tid) return fail('invalid', MSG_BAD_ID, 400);
  try {
    const albumId = await readItasAlbumId(tid);
    const locked = await lockedPhotoPaths(tid);
    const photos = albumId ? await listItasPhotos(albumId) : [];
    return json({ ok: true, albumId, photos: withLock(photos, locked), maxPerKind: ITAS_PHOTO_MAX_PER_KIND });
  } catch (err) {
    return failFrom(err, '사진 목록 실패', '사진 목록을 못 읽었어요 — 잠시 뒤 다시 열어 주세요.');
  }
}

export async function POST(req: Request) {
  const gate = await requireApiUser();
  if (!gate.ok) return gate.response;
  if (!isSameSiteRequest(req.headers)) return fail('denied', '이 앱 화면에서만 올릴 수 있어요.', 403);
  if (!isSupabaseConfigured()) return fail('error', 'Supabase 설정이 없어요.', 503);
  const body = await readBody(req);
  if (!body) return fail('too_big', '사진이 너무 크거나 비어 있어요(한 장 2MB까지).', 413);
  const tid = parseUuid(body.ticketId);
  if (!tid) return fail('invalid', MSG_BAD_ID, 400);
  const kind: ItasPhotoKind | null = body.kind === 'before' || body.kind === 'after' ? body.kind : null;
  if (!kind) return fail('invalid', '처리 전·처리 후 중 하나를 골라 주세요.', 400);
  if (body.mediaType !== undefined && body.mediaType !== 'image/jpeg') return fail('not_jpeg', '사진은 JPEG 로 줄여서 올려 주세요.', 415);
  if (typeof body.base64 !== 'string' || !body.base64) return fail('invalid', '사진 데이터가 없어요.', 400);
  if (body.base64.length > MAX_BASE64_CHARS) return fail('too_big', '사진이 너무 커요(한 장 2MB까지).', 413);
  const jpeg = Buffer.from(body.base64, 'base64');
  if (jpeg.length < 128 || jpeg.length > ITAS_PHOTO_MAX_BYTES) return fail('too_big', '사진이 너무 크거나 작아요(한 장 2MB까지).', 413);
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) return fail('not_jpeg', 'JPEG 사진만 올릴 수 있어요.', 415);
  const by = typeof body.by === 'string' ? body.by : '';

  try {
    const st = await checkPhotoTicket(tid);
    if (st !== 'ok') {
      const [code, msg, status] = TICKET_FAIL[st];
      return fail(code, msg, status);
    }
    const albumId = await ensureItasAlbum(tid, by);
    const now = await listItasPhotos(albumId);
    if (now.filter((p) => p.kind === kind).length >= ITAS_PHOTO_MAX_PER_KIND) {
      return fail('limit', `${kind === 'before' ? '처리 전' : '처리 후'} 사진은 ${ITAS_PHOTO_MAX_PER_KIND}장까지예요.`, 409);
    }
    const photo = await storeItasPhoto(albumId, kind, jpeg);
    return json({ ok: true, albumId, photo: { ...photo, locked: false } });
  } catch (err) {
    return failFrom(err, '사진 올리기 실패', '사진을 못 올렸어요 — 잠시 뒤 다시 올려 주세요.');
  }
}

export async function DELETE(req: Request) {
  const gate = await requireApiUser();
  if (!gate.ok) return gate.response;
  if (!isSameSiteRequest(req.headers)) return fail('denied', '이 앱 화면에서만 지울 수 있어요.', 403);
  if (!isSupabaseConfigured()) return fail('error', 'Supabase 설정이 없어요.', 503);
  const body = await readBody(req);
  if (!body) return fail('invalid', '지울 사진이 비어 있어요.', 400);
  const tid = parseUuid(body.ticketId);
  if (!tid) return fail('invalid', MSG_BAD_ID, 400);
  const raw = Array.isArray(body.paths) ? [...new Set(body.paths)] : [];
  if (!raw.length || raw.length > ITAS_REPORT_PHOTO_PATHS_MAX) return fail('invalid', '지울 사진이 비어 있거나 너무 많아요.', 400);

  try {
    // 앨범 id 는 서버가 ticketId 로 찾음 — 경로 검사도 그 값으로(K20)
    const albumId = await readItasAlbumId(tid);
    if (!albumId) return fail('not_found', '이 접수에 올린 사진이 없어요.', 404);
    if (!raw.every((p) => isItasPhotoPath(albumId, p))) return fail('invalid', '이 접수의 사진이 아닌 경로가 있어요.', 400);
    const paths = raw as string[];
    const locked = await lockedPhotoPaths(tid);
    if (paths.some((p) => locked.has(p))) {
      return fail('locked', '카톡에 들어간 사진은 못 지워요(카톡의 사진 장 수·앨범이 맞게).', 409);
    }
    await removeItasPhotos(albumId, paths);
  } catch (err) {
    return failFrom(err, '사진 지우기 실패', '사진을 못 지웠어요 — 잠시 뒤 다시 해 주세요.');
  }
  try {
    const albumId = await readItasAlbumId(tid);
    return json({ ok: true, photos: withLock(albumId ? await listItasPhotos(albumId) : [], await lockedPhotoPaths(tid)) });
  } catch (err) {
    return failFrom(err, '지운 뒤 목록 실패', '사진은 지웠는데 목록을 다시 못 읽었어요 — 사진 상자를 다시 열어 주세요.');
  }
}
