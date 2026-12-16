import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth/session';
import { CePhotoError, readPhoto, storePhoto } from '@/lib/customerEnv/photos';
import { isCePhotoPath, isCompanyKey } from '@/lib/customerEnv/rules';
import { assertTable, codeOf, isMissingTable } from '@/lib/customerEnv/store';
import { CE_PHOTO_MAX_BYTES, isCeArea, type CePhotoUploadResult } from '@/lib/customerEnv/types';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * 고객 환경 파악 현장 사진 — 비공개 저장소(lib/customerEnv/photos.ts)를 이 길로만 보고 올림. ITAS 사진 라우트와 같은 JSON base64 모양.
 *   GET  ?p=<경로>                         → JPEG 그대로(이 앱 화면에서 부른 것만 — 주소를 복사해 열면 403)
 *   POST { companyKey, area, base64 }      → { ok, path } (한 장 — 화면이 [저장] 때 한 장씩)
 *   지우기는 따로 없음 — 저장할 때 빠진 사진을 서버(store.ts saveArea)가 지움.
 * JPEG(머리 FF D8 FF)만, 한 장 128B~2MB. 경로·이름은 서버가 정함. 로그·응답엔 code 만.
 * 로그인 붙일 때 같이 막을 곳.
 */

const NO_STORE = { 'Cache-Control': 'no-store' };
const MAX_BASE64_CHARS = Math.ceil(CE_PHOTO_MAX_BYTES / 3) * 4 + 8;
const MAX_BODY_BYTES = MAX_BASE64_CHARS + 4096;

function json(body: CePhotoUploadResult, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}
function fail(code: string, error: string, status: number) {
  return json({ ok: false, code, error }, status);
}

export async function GET(req: Request) {
  const gate = await requireApiUser();
  if (!gate.ok) return gate.response;
  if (!isSameSiteRequest(req.headers, { allowNoHeaders: true })) return fail('denied', '이 앱 화면에서만 볼 수 있어요.', 403);
  if (!isSupabaseConfigured()) return fail('error', 'Supabase 설정이 없어요.', 503);
  const path = new URL(req.url).searchParams.get('p');
  if (!isCePhotoPath(path)) return fail('invalid', '사진 주소가 이상해요.', 400);
  const body = await readPhoto(path);
  if (!body) return fail('not_found', '사진을 찾지 못했어요.', 404);
  return new Response(body, {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=600', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline' },
  });
}

export async function POST(req: Request) {
  const gate = await requireApiUser();
  if (!gate.ok) return gate.response;
  if (!isSameSiteRequest(req.headers)) return fail('denied', '이 앱 화면에서만 올릴 수 있어요.', 403);
  if (!isSupabaseConfigured()) return fail('error', 'Supabase 설정이 없어요.', 503);
  const len = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(len) && len > MAX_BODY_BYTES) return fail('too_big', '사진이 너무 커요(한 장 2MB까지).', 413);
  let body: Record<string, unknown>;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return fail('too_big', '사진이 너무 커요(한 장 2MB까지).', 413);
    const v: unknown = JSON.parse(text);
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('shape');
    body = v as Record<string, unknown>;
  } catch {
    return fail('invalid', '사진 데이터가 이상해요.', 400);
  }
  const key = body.companyKey;
  if (!isCompanyKey(key) || !isCeArea(body.area)) return fail('invalid', '업체·영역을 다시 골라 주세요.', 400);
  if (typeof body.base64 !== 'string' || !body.base64) return fail('invalid', '사진 데이터가 없어요.', 400);
  const jpeg = Buffer.from(body.base64, 'base64');
  if (jpeg.length < 128 || jpeg.length > CE_PHOTO_MAX_BYTES) return fail('too_big', '사진이 너무 크거나 작아요(한 장 2MB까지).', 413);
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) return fail('not_jpeg', 'JPEG 사진만 올릴 수 있어요.', 415);
  try {
    await assertTable();
    return json({ ok: true, path: await storePhoto(key, body.area, jpeg) });
  } catch (err) {
    if (isMissingTable(err)) return fail('no_table', '점검 표가 아직 없어요 — 순서표 52번 SQL 먼저 실행해 주세요.', 503);
    const code = err instanceof CePhotoError ? err.code : codeOf(err);
    console.warn('[customer-env-photo] 올리기 실패', code);
    if (code === 'bucket_public') return fail(code, '사진 저장소가 공개로 바뀌어 있어 올리지 않았어요 — 팀장에게 알려 주세요.', 503);
    return fail('error', '사진을 못 올렸어요 — 잠시 뒤 다시 저장해 주세요.', 503);
  }
}
