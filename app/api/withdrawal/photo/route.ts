import { NextResponse } from 'next/server';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { WITHDRAWAL_PHOTO_MAX_BYTES, WITHDRAWAL_PHOTO_MAX_COUNT } from '@/lib/withdrawal/config';
import { isSameSiteRequest, parseWithdrawalId } from '@/lib/withdrawal/requestGuard';
import { isWithdrawalPhotoPath, listWithdrawalPhotos, removeWithdrawalPhotos, storeWithdrawalPhoto } from '@/lib/withdrawal/storage';
import { isMissingTableError, withdrawalReportExists } from '@/lib/withdrawal/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * 반출 보고 사진(설계 W12·W13·§3-4) — 저장소 prep-photos 의 withdrawal/<보고 id>/ 폴더만.
 *   GET    ?id=<보고 id>                      → { ok, photos, saved, maxCount }    (저장소 목록 — 새로 고침해도 이어 쓰기)
 *   POST   { id, base64, mediaType? }          → { ok, photo }                      (한 장 — 화면이 3장씩 동시에)
 *   DELETE { id, paths: string[] }             → { ok, photos }                     (안 보낸 보고의 사진만)
 * 실패 = { ok:false, error, missingTable?, saved? }.
 * - 같은 사이트 요청만(Sec-Fetch-Site/Origin — GET 만 둘 다 없는 오래된 브라우저 허용).
 * - 경로는 서버가 정함. JPEG(머리 바이트 FF D8 FF)만, 한 장 2MB·보고당 40장까지.
 * - 보고 줄이 이미 있으면(보낸 뒤 — 시험 보고 포함) 올리기·지우기 거절: 저장된 보고의 사진 목록은 안 바뀜(W15).
 */

type PhotoFail = { ok: false; error: string; missingTable?: true; saved?: true };

const NO_STORE = { 'Cache-Control': 'no-store' };
const MSG_MISSING_TABLE =
  '반출 보고 표가 아직 없어요 — Supabase SQL Editor 에서 supabase/withdrawal_schema.sql 을 먼저 실행해 주세요.';
/** base64 글자 수 상한(2MB → 4/3 배 + 여유) */
const MAX_BASE64_CHARS = Math.ceil(WITHDRAWAL_PHOTO_MAX_BYTES / 3) * 4 + 8;
/** 요청 본문 상한(JSON 포장 여유 포함) — Vercel 함수 본문 한도 4.5MB 안 */
const MAX_BODY_BYTES = MAX_BASE64_CHARS + 4096;

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}
function fail(error: string, status: number, extra: Partial<PhotoFail> = {}) {
  return json({ ok: false, error, ...extra } satisfies PhotoFail, status);
}

/** 보고 줄 있음 확인 — 표 없음은 missingTable, 그 밖 실패는 오류(사진을 막음) */
async function savedState(id: string): Promise<{ saved: boolean } | { response: NextResponse }> {
  try {
    return { saved: await withdrawalReportExists(id) };
  } catch (err) {
    if (isMissingTableError(err)) return { response: fail(MSG_MISSING_TABLE, 503, { missingTable: true }) };
    return { response: fail('보고를 확인하지 못했어요 — 잠시 뒤 다시 해 주세요.', 503) };
  }
}

async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  const len = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(len) && len > MAX_BODY_BYTES) return null;
  try {
    const body: unknown = await req.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function GET(req: Request) {
  if (!isSameSiteRequest(req.headers, { allowNoHeaders: true })) return fail('이 앱 화면에서만 볼 수 있어요.', 403);
  if (!isSupabaseConfigured()) return fail('Supabase 설정이 없어요.', 503);
  const id = parseWithdrawalId(new URL(req.url).searchParams.get('id'));
  if (!id) return fail('보고 번호가 이상해요 — 새 보고를 다시 열어 주세요.', 400);
  const st = await savedState(id);
  if ('response' in st) return st.response;
  try {
    const photos = await listWithdrawalPhotos(id);
    return json({ ok: true, photos, saved: st.saved, maxCount: WITHDRAWAL_PHOTO_MAX_COUNT });
  } catch (err) {
    console.warn('[withdrawal] 사진 목록 실패', err instanceof Error ? err.message : 'unknown');
    return fail('사진 목록을 못 읽었어요 — 잠시 뒤 다시 열어 주세요.', 503);
  }
}

export async function POST(req: Request) {
  if (!isSameSiteRequest(req.headers)) return fail('이 앱 화면에서만 올릴 수 있어요.', 403);
  if (!isSupabaseConfigured()) return fail('Supabase 설정이 없어요.', 503);
  const body = await readBody(req);
  if (!body) return fail('사진이 너무 크거나 비어 있어요(한 장 2MB까지).', 413);
  const id = parseWithdrawalId(body.id);
  if (!id) return fail('보고 번호가 이상해요 — 새 보고를 다시 열어 주세요.', 400);
  if (body.mediaType !== undefined && body.mediaType !== 'image/jpeg') return fail('사진은 JPEG 로 줄여서 올려 주세요.', 415);
  if (typeof body.base64 !== 'string' || !body.base64) return fail('사진 데이터가 없어요.', 400);
  if (body.base64.length > MAX_BASE64_CHARS) return fail('사진이 너무 커요(한 장 2MB까지).', 413);
  const jpeg = Buffer.from(body.base64, 'base64');
  if (jpeg.length < 128 || jpeg.length > WITHDRAWAL_PHOTO_MAX_BYTES) return fail('사진이 너무 크거나 작아요(한 장 2MB까지).', 413);
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) return fail('JPEG 사진만 올릴 수 있어요.', 415);

  const st = await savedState(id);
  if ('response' in st) return st.response;
  if (st.saved) return fail('이미 저장된 보고라 사진을 더 올릴 수 없어요.', 409, { saved: true });
  try {
    const now = await listWithdrawalPhotos(id);
    if (now.length >= WITHDRAWAL_PHOTO_MAX_COUNT) return fail(`사진은 한 보고에 ${WITHDRAWAL_PHOTO_MAX_COUNT}장까지예요.`, 409);
    const photo = await storeWithdrawalPhoto(id, jpeg);
    return json({ ok: true, photo });
  } catch (err) {
    console.warn('[withdrawal] 사진 올리기 실패', err instanceof Error ? err.message : 'unknown');
    return fail('사진을 못 올렸어요 — 잠시 뒤 다시 올려 주세요.', 503);
  }
}

export async function DELETE(req: Request) {
  if (!isSameSiteRequest(req.headers)) return fail('이 앱 화면에서만 지울 수 있어요.', 403);
  if (!isSupabaseConfigured()) return fail('Supabase 설정이 없어요.', 503);
  const body = await readBody(req);
  if (!body) return fail('지울 사진이 비어 있어요.', 400);
  const id = parseWithdrawalId(body.id);
  if (!id) return fail('보고 번호가 이상해요 — 새 보고를 다시 열어 주세요.', 400);
  const paths = Array.isArray(body.paths) ? [...new Set(body.paths)] : [];
  if (!paths.length || paths.length > WITHDRAWAL_PHOTO_MAX_COUNT * 2) return fail('지울 사진이 비어 있거나 너무 많아요.', 400);
  if (!paths.every((p) => isWithdrawalPhotoPath(id, p))) return fail('이 보고의 사진이 아닌 경로가 있어요.', 400);

  const st = await savedState(id);
  if ('response' in st) return st.response;
  if (st.saved) return fail('저장된 보고의 사진은 지울 수 없어요(카톡의 사진 링크가 깨지지 않게).', 409, { saved: true });
  try {
    await removeWithdrawalPhotos(id, paths as string[]);
    return json({ ok: true, photos: await listWithdrawalPhotos(id) });
  } catch (err) {
    console.warn('[withdrawal] 사진 지우기 실패', err instanceof Error ? err.message : 'unknown');
    return fail('사진을 못 지웠어요 — 잠시 뒤 다시 해 주세요.', 503);
  }
}
