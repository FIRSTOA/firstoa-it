import { NextResponse } from 'next/server';
import { readWithdrawalPhoto } from '@/lib/ocrGuard';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { WITHDRAWAL_PHOTO_MAX_BYTES, WITHDRAWAL_PHOTO_MAX_COUNT } from '@/lib/withdrawal/config';
import {
  CONFIRM_ID_SHAPE,
  CONFIRM_IMAGE_MAX_BYTES,
  CONFIRM_IMAGE_MAX_PAGES,
  isFreshBatch,
  overConfirmFileLimit,
  pickCompleteBatches,
  pickConfirmFilesOf,
} from '@/lib/withdrawal/confirmImageRules';
import { isSameSiteRequest, parseWithdrawalId } from '@/lib/withdrawal/requestGuard';
import {
  isWithdrawalPhotoPath,
  listWithdrawalFolder,
  listWithdrawalPhotos,
  removeConfirmImageFiles,
  removeWithdrawalPhotos,
  storeConfirmImage,
  storeWithdrawalPhoto,
  withdrawalPublicUrl,
} from '@/lib/withdrawal/storage';
import {
  isMissingTableError,
  readConfirmImageTarget,
  readWithdrawalPhotoAddState,
  readWithdrawalPhotoPaths,
  withdrawalReportExists,
} from '@/lib/withdrawal/store';
import { requireApiUser } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * 반출 보고 사진(설계 W12·W13·§3-4) — 저장소 prep-photos 의 withdrawal/<보고 id>/ 폴더만.
 *   GET    ?id=<보고 id>                      → { ok, photos, saved, maxCount, confirmImages }  (저장소 목록 — 새로 고침해도 이어 쓰기)
 *   POST   { id, base64, mediaType?, read?, add? } → { ok, photo, read? }           (한 장 — 화면이 3장씩 동시에)
 *     read:true 면(2026-12-02 사진으로 기기 채우기 L3) 저장한 바로 그 JPEG 를 판독해 read(PhotoReadResult)에 실음 — 한도·표 오류·판독 실패여도 사진은 저장됨(ok:true).
 *     read 가 없으면 응답에도 read 칸이 없음(예전 모양 그대로).
 *   DELETE { id, paths: string[] }             → { ok, photos }                     (안 보낸 보고의 사진만)
 * + (2026-12-01 영업 확인서 그림 — docs/tasks/2026-12-01-withdrawal-confirm-image.md I10·I14·I17·I18·I24)
 *   POST   FormData { id, kind:'confirm', confirmId, batch(13자리 ms), page, total, file(JPEG) } → { ok, path }
 *   DELETE ?id=<보고 id>&confirm=<확인서 id>   → { ok, removed }                    (그 확인서 그림 전부 — 안 보낸 보고만)
 *   GET 의 confirmImages = 확인서별 가장 새 "다 갖춘" batch 만 [{ confirmId, batch, pages:[{path,url}] }](confirmImageRules.pickCompleteBatches).
 *   현장 사진 목록·장 수(photos·40장 한도)는 확인서 그림(cf-)을 안 셈.
 * 실패 = { ok:false, error, missingTable?, saved? }.
 * - 같은 사이트 요청만(Sec-Fetch-Site/Origin — GET 만 둘 다 없는 오래된 브라우저 허용).
 * - 경로는 서버가 정함. JPEG(머리 바이트 FF D8 FF)만, 한 장 2MB·보고당 40장까지(확인서 그림은 확인서당 6장·보고당 cf- 20개).
 * - 보고 줄이 이미 있으면(보낸 뒤 — 시험 보고 포함) 올리기·지우기 거절: 저장된 보고의 사진 목록은 안 바뀜(W15).
 *   **좁은 예외(I14)**: 확인서 그림 올리기만 — 그 보고 confirm_ids 에 있고 사본 confirms[i].image 가 아직 없는 확인서일 때(그 밖 409).
 *   붙이기(사본에 넣기)는 서버 액션 attachWithdrawalConfirmImage 가 함. 저장된 보고의 cf- 지우기는 여전히 거절.
 * + (2026-12-24 보낸 뒤 사진 더 올리기 — docs/tasks/2026-12-24-withdrawal-add-photos-after-send.md §6) **좁은 예외 둘**:
 *   POST 는 `add:true` 일 때만 저장된(보낸·취소 안 된) 보고를 받음 — `add` 가 없으면 **지금 글자 그대로 409**. `read:true` 와 같이 오면 400(조용히 무시하지 않음).
 *   DELETE 는 저장된 보고라도 **그 경로가 보고 사본(photos)에 없을 때만**(= 아직 안 넣은 사진). 들어 있으면 지금 글자 그대로 409.
 *   저장소에 올리기만 하고 보고 사본에 넣는 것은 서버 액션 attachWithdrawalPhotos(카톡 알림은 notifyWithdrawalPhotos).
 */

type PhotoFail = { ok: false; error: string; missingTable?: true; saved?: true };

const NO_STORE = { 'Cache-Control': 'no-store' };
const MSG_MISSING_TABLE =
  '반출 보고 표가 아직 없어요 — Supabase SQL Editor 에서 supabase/withdrawal_schema.sql 을 먼저 실행해 주세요.';
/** base64 글자 수 상한(2MB → 4/3 배 + 여유) */
const MAX_BASE64_CHARS = Math.ceil(WITHDRAWAL_PHOTO_MAX_BYTES / 3) * 4 + 8;
/** 요청 본문 상한(JSON 포장 여유 포함) — Vercel 함수 본문 한도 4.5MB 안 */
const MAX_BODY_BYTES = MAX_BASE64_CHARS + 4096;
/** 확인서 그림 FormData 본문 상한(한 장 2MB + 칸·경계 글자 여유) */
const MAX_CONFIRM_BODY_BYTES = CONFIRM_IMAGE_MAX_BYTES + 16 * 1024;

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
  const gate = await requireApiUser();
  if (!gate.ok) return gate.response;
  if (!isSameSiteRequest(req.headers, { allowNoHeaders: true })) return fail('이 앱 화면에서만 볼 수 있어요.', 403);
  if (!isSupabaseConfigured()) return fail('Supabase 설정이 없어요.', 503);
  const id = parseWithdrawalId(new URL(req.url).searchParams.get('id'));
  if (!id) return fail('보고 번호가 이상해요 — 새 보고를 다시 열어 주세요.', 400);
  const st = await savedState(id);
  if ('response' in st) return st.response;
  try {
    // 폴더 목록 한 번 — 현장 사진(지금 모양 그대로) + 확인서 그림(확인서별 가장 새 다 갖춘 batch)
    const folder = await listWithdrawalFolder(id);
    const pathOf = new Map(folder.confirmFiles.map((f) => [f.name, f.path] as const));
    const confirmImages = pickCompleteBatches(folder.confirmNames).map((cb) => ({
      confirmId: cb.confirmId,
      batch: cb.batch,
      pages: cb.names.map((n) => {
        const path = pathOf.get(n) ?? '';
        return { path, url: withdrawalPublicUrl(path) };
      }),
    }));
    return json({ ok: true, photos: folder.photos, saved: st.saved, maxCount: WITHDRAWAL_PHOTO_MAX_COUNT, confirmImages });
  } catch (err) {
    console.warn('[withdrawal] 사진 목록 실패', (err as { code?: string; statusCode?: string } | null)?.code ?? (err as { statusCode?: string } | null)?.statusCode ?? 'unknown');
    return fail('사진 목록을 못 읽었어요 — 잠시 뒤 다시 열어 주세요.', 503);
  }
}

/** '1'~'6' 같은 한 자리 정수 글자만(max 이하) */
function smallInt(v: FormDataEntryValue | null, max: number): number | null {
  if (typeof v !== 'string' || !/^[1-9]$/.test(v)) return null;
  const n = Number(v);
  return n <= max ? n : null;
}

/**
 * 확인서 그림 한 장(FormData — I10·I14·I24). 검사 순서: 크기(머리) → 칸 꼴 → 파일(JPEG 머리 바이트·2MB) →
 * 보고 상태(안 보냄이면 그대로 받음 / 저장됨이면 confirm_ids 에 있고 그림 없는 확인서만) → cf- 20개 한도 → 저장(이름은 서버가).
 */
async function postConfirmImage(req: Request): Promise<NextResponse> {
  const len = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(len) && len > MAX_CONFIRM_BODY_BYTES) return fail('확인서 그림이 너무 커요(한 장 2MB까지).', 413);
  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return fail('확인서 그림을 읽지 못했어요 — 다시 만들어 주세요.', 400);
  }
  const id = parseWithdrawalId(fd.get('id'));
  if (!id) return fail('보고 번호가 이상해요 — 새 보고를 다시 열어 주세요.', 400);
  if (fd.get('kind') !== 'confirm') return fail('올리는 종류가 이상해요.', 400);
  const confirmId = fd.get('confirmId');
  if (typeof confirmId !== 'string' || !CONFIRM_ID_SHAPE.test(confirmId)) return fail('확인서 번호가 이상해요 — 확인서를 다시 골라 주세요.', 400);
  const batch = fd.get('batch');
  if (typeof batch !== 'string' || !isFreshBatch(batch, Date.now())) return fail('그림 만든 시각이 이상해요 — 🔄 다시 만들어 주세요.', 400);
  const total = smallInt(fd.get('total'), CONFIRM_IMAGE_MAX_PAGES);
  const page = smallInt(fd.get('page'), CONFIRM_IMAGE_MAX_PAGES);
  if (total === null || page === null || page > total) return fail(`확인서 그림 장 번호가 이상해요(확인서당 ${CONFIRM_IMAGE_MAX_PAGES}장까지).`, 400);
  const file = fd.get('file');
  if (!file || typeof file === 'string') return fail('확인서 그림 파일이 없어요.', 400);
  if (file.type && file.type !== 'image/jpeg') return fail('확인서 그림은 JPEG 만 올릴 수 있어요.', 415);
  if (file.size < 128 || file.size > CONFIRM_IMAGE_MAX_BYTES) return fail('확인서 그림이 너무 크거나 작아요(한 장 2MB까지).', 413);
  const jpeg = Buffer.from(await file.arrayBuffer());
  if (jpeg.length < 128 || jpeg.length > CONFIRM_IMAGE_MAX_BYTES) return fail('확인서 그림이 너무 크거나 작아요(한 장 2MB까지).', 413);
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) return fail('확인서 그림은 JPEG 만 올릴 수 있어요.', 415);

  // 보고 상태 — 안 보낸 보고는 그대로, 저장된 보고는 좁은 예외만(I14)
  try {
    const t = await readConfirmImageTarget(id);
    if (t.exists) {
      if (t.columnsMissing) return fail('이 보고에는 확인서 칸이 없어 그림을 붙일 수 없어요.', 409, { saved: true });
      if (!t.confirmIds.includes(confirmId)) return fail('이 보고에 고른 확인서가 아니라 그림을 붙일 수 없어요.', 409, { saved: true });
      if (t.imaged.includes(confirmId)) return fail('이 확인서에는 이미 그림이 붙어 있어요(붙은 그림은 바꿀 수 없어요).', 409, { saved: true });
    }
  } catch (err) {
    if (isMissingTableError(err)) return fail(MSG_MISSING_TABLE, 503, { missingTable: true });
    return fail('보고를 확인하지 못했어요 — 잠시 뒤 다시 해 주세요.', 503);
  }

  try {
    const folder = await listWithdrawalFolder(id);
    if (overConfirmFileLimit(folder.confirmNames, 1)) {
      return fail('확인서 그림을 너무 많이 만들었어요(다시 만들기를 너무 많이 눌렀어요) — 확인서를 뺐다가 다시 골라 주세요.', 409);
    }
    const stored = await storeConfirmImage(id, { confirmId, batch, page, total }, jpeg);
    return json({ ok: true, path: stored.path });
  } catch (err) {
    console.warn('[withdrawal] 확인서 그림 올리기 실패', (err as { code?: string; statusCode?: string } | null)?.code ?? (err as { statusCode?: string } | null)?.statusCode ?? 'unknown');
    return fail('확인서 그림을 못 올렸어요 — 잠시 뒤 🔄 다시 만들어 주세요.', 503);
  }
}

export async function POST(req: Request) {
  const gate = await requireApiUser();
  if (!gate.ok) return gate.response;
  if (!isSameSiteRequest(req.headers)) return fail('이 앱 화면에서만 올릴 수 있어요.', 403);
  if (!isSupabaseConfigured()) return fail('Supabase 설정이 없어요.', 503);
  // 확인서 그림(FormData) — 현장 사진(JSON base64) 길은 아래 그대로
  if ((req.headers.get('content-type') ?? '').toLowerCase().startsWith('multipart/form-data')) return postConfirmImage(req);
  const body = await readBody(req);
  if (!body) return fail('사진이 너무 크거나 비어 있어요(한 장 2MB까지).', 413);
  const id = parseWithdrawalId(body.id);
  if (!id) return fail('보고 번호가 이상해요 — 새 보고를 다시 열어 주세요.', 400);
  // (2026-12-24) 보낸 뒤 사진 더 올리기 — add:true 일 때만 저장된 보고를 받는 좁은 예외. 글자 읽기(OCR)는 이 길에 안 붙임(§1-8 — 조용히 무시하지 않고 400)
  const add = body.add === true;
  if (add && body.read === true) return fail('사진을 더 올릴 때는 글자 읽기(기기 채우기)를 쓸 수 없어요.', 400);
  if (body.mediaType !== undefined && body.mediaType !== 'image/jpeg') return fail('사진은 JPEG 로 줄여서 올려 주세요.', 415);
  if (typeof body.base64 !== 'string' || !body.base64) return fail('사진 데이터가 없어요.', 400);
  if (body.base64.length > MAX_BASE64_CHARS) return fail('사진이 너무 커요(한 장 2MB까지).', 413);
  const jpeg = Buffer.from(body.base64, 'base64');
  if (jpeg.length < 128 || jpeg.length > WITHDRAWAL_PHOTO_MAX_BYTES) return fail('사진이 너무 크거나 작아요(한 장 2MB까지).', 413);
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) return fail('JPEG 사진만 올릴 수 있어요.', 415);

  const st = await savedState(id);
  if ('response' in st) return st.response;
  if (st.saved && !add) return fail('이미 저장된 보고라 사진을 더 올릴 수 없어요.', 409, { saved: true });
  if (st.saved) {
    // 좁은 예외 — 보낸(시험 포함) 보고만, 취소된 보고는 거절. 보고 사본(photos)에 넣는 것은 서버 액션 attachWithdrawalPhotos 가 함
    try {
      const s = await readWithdrawalPhotoAddState(id);
      if (!s.exists) return fail('보고를 찾지 못했어요 — 화면을 새로 고쳐 주세요.', 409, { saved: true });
      if (s.voidedAt) return fail('취소한 보고에는 사진을 더 넣지 않아요 — 다시 쓴 보고에 넣어 주세요.', 409, { saved: true });
      if (!s.sentAt) return fail('아직 카톡으로 안 보낸 보고예요 — 쓰는 화면에서 사진을 올려 주세요.', 409, { saved: true });
    } catch (err) {
      if (isMissingTableError(err)) return fail(MSG_MISSING_TABLE, 503, { missingTable: true });
      return fail('보고를 확인하지 못했어요 — 잠시 뒤 다시 해 주세요.', 503);
    }
  }
  try {
    const now = await listWithdrawalPhotos(id);
    if (now.length >= WITHDRAWAL_PHOTO_MAX_COUNT) return fail(`사진은 한 보고에 ${WITHDRAWAL_PHOTO_MAX_COUNT}장까지예요.`, 409);
    const photo = await storeWithdrawalPhoto(id, jpeg);
    if (body.read !== true) return json({ ok: true, photo });
    // 사진은 이미 저장됨 — 판독은 예외를 던지지 않고(한도·표 오류·실패 = read.state) 응답에만 실림
    return json({ ok: true, photo, read: await readWithdrawalPhoto(id, jpeg) });
  } catch (err) {
    console.warn('[withdrawal] 사진 올리기 실패', (err as { code?: string; statusCode?: string } | null)?.code ?? (err as { statusCode?: string } | null)?.statusCode ?? 'unknown');
    return fail('사진을 못 올렸어요 — 잠시 뒤 다시 올려 주세요.', 503);
  }
}

/** 그 확인서 그림 전부(모든 batch) 지우기 — 안 보낸 보고만(I17). 저장된 보고는 거절(카톡·앨범 링크) */
async function deleteConfirmImages(req: Request): Promise<NextResponse> {
  const q = new URL(req.url).searchParams;
  const id = parseWithdrawalId(q.get('id'));
  if (!id) return fail('보고 번호가 이상해요 — 새 보고를 다시 열어 주세요.', 400);
  const confirmId = q.get('confirm') ?? '';
  if (!CONFIRM_ID_SHAPE.test(confirmId)) return fail('확인서 번호가 이상해요.', 400);
  const st = await savedState(id);
  if ('response' in st) return st.response;
  if (st.saved) return fail('저장된 보고의 확인서 그림은 지울 수 없어요(사진 모아보기 링크가 깨지지 않게).', 409, { saved: true });
  try {
    const folder = await listWithdrawalFolder(id);
    const names = pickConfirmFilesOf(folder.confirmNames, confirmId);
    await removeConfirmImageFiles(id, names);
    return json({ ok: true, removed: names.length });
  } catch (err) {
    console.warn('[withdrawal] 확인서 그림 지우기 실패', (err as { code?: string; statusCode?: string } | null)?.code ?? (err as { statusCode?: string } | null)?.statusCode ?? 'unknown');
    return fail('확인서 그림을 못 지웠어요 — 잠시 뒤 다시 해 주세요.', 503);
  }
}

export async function DELETE(req: Request) {
  const gate = await requireApiUser();
  if (!gate.ok) return gate.response;
  if (!isSameSiteRequest(req.headers)) return fail('이 앱 화면에서만 지울 수 있어요.', 403);
  if (!isSupabaseConfigured()) return fail('Supabase 설정이 없어요.', 503);
  // 확인서 그림(?confirm=) — 현장 사진(JSON paths) 길은 아래 그대로
  if (new URL(req.url).searchParams.has('confirm')) return deleteConfirmImages(req);
  const body = await readBody(req);
  if (!body) return fail('지울 사진이 비어 있어요.', 400);
  const id = parseWithdrawalId(body.id);
  if (!id) return fail('보고 번호가 이상해요 — 새 보고를 다시 열어 주세요.', 400);
  const paths = Array.isArray(body.paths) ? [...new Set(body.paths)] : [];
  if (!paths.length || paths.length > WITHDRAWAL_PHOTO_MAX_COUNT * 2) return fail('지울 사진이 비어 있거나 너무 많아요.', 400);
  if (!paths.every((p) => isWithdrawalPhotoPath(id, p))) return fail('이 보고의 사진이 아닌 경로가 있어요.', 400);

  const st = await savedState(id);
  if ('response' in st) return st.response;
  if (st.saved) {
    // (2026-12-24 A2) 좁은 예외 — **아직 보고에 안 들어간** 사진(폴더에만 있는 경로)만 뺄 수 있음.
    // 보고 사본(photos)에 든 사진은 카톡 앨범에 보이는 사진이라 지금 글자 그대로 거절(W15).
    let inReport: string[] | null;
    try {
      inReport = await readWithdrawalPhotoPaths(id);
    } catch (err) {
      if (isMissingTableError(err)) return fail(MSG_MISSING_TABLE, 503, { missingTable: true });
      return fail('보고를 확인하지 못했어요 — 잠시 뒤 다시 해 주세요.', 503);
    }
    const inAlbum = new Set(inReport ?? []);
    if (paths.some((p) => inAlbum.has(p as string))) {
      return fail('저장된 보고의 사진은 지울 수 없어요(카톡의 사진 링크가 깨지지 않게).', 409, { saved: true });
    }
  }
  try {
    await removeWithdrawalPhotos(id, paths as string[]);
    return json({ ok: true, photos: await listWithdrawalPhotos(id) });
  } catch (err) {
    console.warn('[withdrawal] 사진 지우기 실패', (err as { code?: string; statusCode?: string } | null)?.code ?? (err as { statusCode?: string } | null)?.statusCode ?? 'unknown');
    return fail('사진을 못 지웠어요 — 잠시 뒤 다시 해 주세요.', 503);
  }
}
