import { NextResponse } from 'next/server';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { RECEIVING_KAKAO_ENABLED, RECEIVING_PHOTO_MAX_BYTES, RECEIVING_PHOTO_MAX_COUNT } from '@/lib/receivingReport/config';
import {
  isReceivingPhotoPath,
  listReceivingPhotos,
  removeReceivingFolder,
  removeReceivingPhotos,
  storeReceivingPhoto,
} from '@/lib/receivingReport/storage';
import { isMissingTableError, receivingReportExists } from '@/lib/receivingReport/store';
import { isSameSiteRequest, parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import { requireApiUser } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * 입고 보고 사진(설계 docs/tasks/2026-12-02-receiving-kakao.md R12·R13·R14) — 저장소 prep-photos 의 receiving/<보고 id>/ 폴더만.
 * 반출 app/api/withdrawal/photo/route.ts 의 JSON base64 길과 같은 모양(확인서 그림 길은 없음).
 *   GET    ?id=<보고 id>                       → { ok, photos, saved, maxCount }   (저장소 목록 — 창을 다시 열어도 이어 쓰기)
 *   POST   { id, base64, mediaType? }           → { ok, photo }                      (한 장 — 화면이 3장씩 동시에)
 *   DELETE { id, paths: string[] }              → { ok, photos }                     (안 보낸 보고의 사진만)
 *   DELETE { id, all: true }                    → { ok, removed }                    (창 [취소]·카톡 끄고 [확인] — 폴더 통째, 안 보낸 보고만)
 * 실패 = { ok:false, error, missingTable?, saved?, disabled? }.
 * - 같은 사이트 요청만(lib/withdrawal/requestGuard 순수 함수 — GET 만 헤더 둘 다 없는 오래된 브라우저 허용).
 * - 경로·이름은 서버가 정함. JPEG(머리 바이트 FF D8 FF)만, 한 장 2MB·보고당 40장.
 * - 보고 줄이 이미 있으면(보낸 뒤) 올리기·지우기 거절 — 저장된 보고의 사진·앨범 주소는 안 바뀜(R14).
 * - 스위치가 꺼져 있으면(RECEIVING_KAKAO_ENABLED = false) 올리기 거절(목록·지우기는 됨 — 정리용).
 * - 로그·응답엔 상태 코드만(값·원문·details 없음).
 */

type PhotoFail = { ok: false; error: string; missingTable?: true; saved?: true; disabled?: true };

const NO_STORE = { 'Cache-Control': 'no-store' };
const MSG_MISSING_TABLE =
  '입고 보고 표가 아직 없어요 — Supabase SQL Editor 에서 supabase/receiving_report_schema.sql 을 먼저 실행해 주세요. (입고완료는 그대로 돼요)';
const MSG_BAD_ID = '보고 번호가 이상해요 — 입고완료 창을 닫았다가 다시 열어 주세요.';
/** base64 글자 수 상한(2MB → 4/3 배 + 여유) */
const MAX_BASE64_CHARS = Math.ceil(RECEIVING_PHOTO_MAX_BYTES / 3) * 4 + 8;
/** 요청 본문 상한(JSON 포장 여유 포함) — Vercel 함수 본문 한도 4.5MB 안 */
const MAX_BODY_BYTES = MAX_BASE64_CHARS + 4096;

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}
function fail(error: string, status: number, extra: Partial<PhotoFail> = {}) {
  return json({ ok: false, error, ...extra } satisfies PhotoFail, status);
}

const errCode = (err: unknown) =>
  (err as { code?: string } | null)?.code ?? (err as { statusCode?: string } | null)?.statusCode ?? 'unknown';

/** 보고 줄 있음 확인 — 표 없음은 missingTable, 그 밖 실패는 오류(사진을 막음) */
async function savedState(id: string): Promise<{ saved: boolean } | { response: NextResponse }> {
  try {
    return { saved: await receivingReportExists(id) };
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
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function GET(req: Request) {
  const gate = await requireApiUser();
  if (!gate.ok) return gate.response;
  if (!isSameSiteRequest(req.headers, { allowNoHeaders: true })) return fail('이 앱 화면에서만 볼 수 있어요.', 403);
  if (!isSupabaseConfigured()) return fail('Supabase 설정이 없어요.', 503);
  const id = parseUuid(new URL(req.url).searchParams.get('id'));
  if (!id) return fail(MSG_BAD_ID, 400);
  const st = await savedState(id);
  if ('response' in st) return st.response;
  try {
    const photos = await listReceivingPhotos(id);
    return json({ ok: true, photos, saved: st.saved, maxCount: RECEIVING_PHOTO_MAX_COUNT });
  } catch (err) {
    console.warn('[receiving-report] 사진 목록 실패', errCode(err));
    return fail('사진 목록을 못 읽었어요 — 잠시 뒤 다시 열어 주세요.', 503);
  }
}

export async function POST(req: Request) {
  const gate = await requireApiUser();
  if (!gate.ok) return gate.response;
  if (!isSameSiteRequest(req.headers)) return fail('이 앱 화면에서만 올릴 수 있어요.', 403);
  if (!RECEIVING_KAKAO_ENABLED) return fail('입고 보고 카톡이 꺼져 있어 사진을 올리지 않아요.', 403, { disabled: true });
  if (!isSupabaseConfigured()) return fail('Supabase 설정이 없어요.', 503);
  const body = await readBody(req);
  if (!body) return fail('사진이 너무 크거나 비어 있어요(한 장 2MB까지).', 413);
  const id = parseUuid(body.id);
  if (!id) return fail(MSG_BAD_ID, 400);
  if (body.mediaType !== undefined && body.mediaType !== 'image/jpeg') return fail('사진은 JPEG 로 줄여서 올려 주세요.', 415);
  if (typeof body.base64 !== 'string' || !body.base64) return fail('사진 데이터가 없어요.', 400);
  if (body.base64.length > MAX_BASE64_CHARS) return fail('사진이 너무 커요(한 장 2MB까지).', 413);
  const jpeg = Buffer.from(body.base64, 'base64');
  if (jpeg.length < 128 || jpeg.length > RECEIVING_PHOTO_MAX_BYTES) return fail('사진이 너무 크거나 작아요(한 장 2MB까지).', 413);
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) return fail('JPEG 사진만 올릴 수 있어요.', 415);

  const st = await savedState(id);
  if ('response' in st) return st.response;
  if (st.saved) return fail('이미 보낸 보고라 사진을 더 올릴 수 없어요.', 409, { saved: true });
  try {
    const now = await listReceivingPhotos(id);
    if (now.length >= RECEIVING_PHOTO_MAX_COUNT) return fail(`사진은 한 보고에 ${RECEIVING_PHOTO_MAX_COUNT}장까지예요.`, 409);
    const photo = await storeReceivingPhoto(id, jpeg);
    return json({ ok: true, photo });
  } catch (err) {
    console.warn('[receiving-report] 사진 올리기 실패', errCode(err));
    return fail('사진을 못 올렸어요 — 잠시 뒤 다시 올려 주세요.', 503);
  }
}

export async function DELETE(req: Request) {
  const gate = await requireApiUser();
  if (!gate.ok) return gate.response;
  if (!isSameSiteRequest(req.headers)) return fail('이 앱 화면에서만 지울 수 있어요.', 403);
  if (!isSupabaseConfigured()) return fail('Supabase 설정이 없어요.', 503);
  const body = await readBody(req);
  if (!body) return fail('지울 사진이 비어 있어요.', 400);
  const id = parseUuid(body.id);
  if (!id) return fail(MSG_BAD_ID, 400);

  const all = body.all === true;
  let paths: string[] = [];
  if (!all) {
    const raw = Array.isArray(body.paths) ? [...new Set(body.paths)] : [];
    if (!raw.length || raw.length > RECEIVING_PHOTO_MAX_COUNT * 2) return fail('지울 사진이 비어 있거나 너무 많아요.', 400);
    if (!raw.every((p) => isReceivingPhotoPath(id, p))) return fail('이 보고의 사진이 아닌 경로가 있어요.', 400);
    paths = raw as string[];
  }

  const st = await savedState(id);
  if ('response' in st) return st.response;
  if (st.saved) return fail('보낸 보고의 사진은 지울 수 없어요(카톡의 사진 링크가 깨지지 않게).', 409, { saved: true });
  try {
    if (all) return json({ ok: true, removed: await removeReceivingFolder(id) });
    await removeReceivingPhotos(id, paths);
    return json({ ok: true, photos: await listReceivingPhotos(id) });
  } catch (err) {
    console.warn('[receiving-report] 사진 지우기 실패', errCode(err));
    return fail('사진을 못 지웠어요 — 잠시 뒤 다시 해 주세요.', 503);
  }
}
