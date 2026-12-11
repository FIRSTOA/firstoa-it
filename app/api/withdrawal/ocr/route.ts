import { NextResponse } from 'next/server';
import { readWithdrawalPhoto } from '@/lib/ocrGuard';
import { createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { WITHDRAWAL_BUCKET, WITHDRAWAL_PHOTO_MAX_BYTES } from '@/lib/withdrawal/config';
import { isSameSiteRequest, parseWithdrawalId } from '@/lib/withdrawal/requestGuard';
import { isWithdrawalPhotoPath, listWithdrawalPhotos } from '@/lib/withdrawal/storage';
import { isMissingTableError, withdrawalReportExists } from '@/lib/withdrawal/store';
import type { PhotoReadResult } from '@/lib/withdrawal/types';
import { requireApiUser } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * 반출 보고 · 사진 다시 읽기 한 장(설계 docs/tasks/2026-12-02-withdrawal-photo-autofill.md L4·§5-2).
 *   POST { id, path } → { ok:true, path, read: PhotoReadResult } | { ok:false, error, saved?, missingTable? }
 * 못 읽음·한도·끊김(결과 못 받음)이었던 사진을 사람이 `다시 읽기`로 누를 때만 — 저장소에서 그 한 장을 내려받아(2MB 상한)
 * 올리면서 읽기(photo route read:true)와 **같은 함수**(lib/ocrGuard.ts readWithdrawalPhoto)로 판독.
 * 같은 사이트 요청만·보고 id uuid·서버가 만든 모양의 경로만·저장된 보고면 409(saved)·폴더 목록에 그 경로가 있을 때만 내려받음.
 * 읽기만(저장소·표에 쓰는 것은 한도 기록 한 줄뿐). 로그엔 code·상태만.
 */

type OcrFail = { ok: false; error: string; missingTable?: true; saved?: true };

const NO_STORE = { 'Cache-Control': 'no-store' };
const MSG_MISSING_TABLE =
  '반출 보고 표가 아직 없어요 — Supabase SQL Editor 에서 supabase/withdrawal_schema.sql 을 먼저 실행해 주세요.';

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}
function fail(error: string, status: number, extra: Partial<OcrFail> = {}) {
  return json({ ok: false, error, ...extra } satisfies OcrFail, status);
}

export async function POST(req: Request) {
  const gate = await requireApiUser();
  if (!gate.ok) return gate.response;
  if (!isSameSiteRequest(req.headers)) return fail('이 앱 화면에서만 읽을 수 있어요.', 403);
  if (!isSupabaseConfigured()) return fail('Supabase 설정이 없어요.', 503);
  const len = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(len) && len > 4096) return fail('요청이 너무 커요.', 413);
  let body: Record<string, unknown> | null = null;
  try {
    const b: unknown = await req.json();
    body = b && typeof b === 'object' ? (b as Record<string, unknown>) : null;
  } catch {
    body = null;
  }
  if (!body) return fail('읽을 사진이 비어 있어요.', 400);
  const id = parseWithdrawalId(body.id);
  if (!id) return fail('보고 번호가 이상해요 — 새 보고를 다시 열어 주세요.', 400);
  const path = body.path;
  if (!isWithdrawalPhotoPath(id, path)) return fail('이 보고의 사진이 아니에요.', 400);

  try {
    if (await withdrawalReportExists(id)) return fail('이미 저장된 보고예요.', 409, { saved: true });
  } catch (err) {
    if (isMissingTableError(err)) return fail(MSG_MISSING_TABLE, 503, { missingTable: true });
    return fail('보고를 확인하지 못했어요 — 잠시 뒤 다시 해 주세요.', 503);
  }

  let jpeg: Buffer;
  try {
    const photos = await listWithdrawalPhotos(id);
    if (!photos.some((p) => p.path === path)) return fail('그 사진이 보고 폴더에 없어요 — 사진 목록을 새로 고쳐 주세요.', 404);
    const { data, error } = await createAdminClient().storage.from(WITHDRAWAL_BUCKET).download(path);
    if (error || !data) throw Object.assign(new Error('download'), { code: (error as { statusCode?: string } | null)?.statusCode ?? 'unknown' });
    if (data.size > WITHDRAWAL_PHOTO_MAX_BYTES) return fail('사진이 너무 커서 읽지 못했어요(한 장 2MB까지).', 413);
    jpeg = Buffer.from(await data.arrayBuffer());
  } catch (err) {
    console.warn('[withdrawal] 다시 읽기 — 사진 내려받기 실패', (err as { code?: string; statusCode?: string } | null)?.code ?? 'unknown');
    return fail('사진을 저장소에서 못 가져왔어요 — 잠시 뒤 다시 눌러 주세요.', 503);
  }
  if (jpeg.length < 128 || jpeg.length > WITHDRAWAL_PHOTO_MAX_BYTES || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) {
    return fail('JPEG 사진만 읽을 수 있어요.', 415);
  }
  const read: PhotoReadResult = await readWithdrawalPhoto(id, jpeg);
  return json({ ok: true, path, read });
}
