/**
 * 보낸 보고에 **사진만 더 올리기**(2026-12-24 — docs/tasks/2026-12-24-withdrawal-add-photos-after-send.md §6 ②) — 브라우저 전용.
 * 새 보고 화면(WithdrawalForm.tsx)은 **한 글자도 안 고침** — 그쪽 올리기(uploadFiles)와 같은 규칙만 여기에 따로 옮겨 적음:
 *   긴 변 1800·품질 0.82 → 줄인 JPEG 가 2MB 를 넘으면 1400·0.7 로 한 번 더 → 3장씩 동시 → 한 장 = 요청 1번.
 * 다른 점은 본문에 **`add: true`** 를 붙이는 것 하나(라우트 좁은 예외 — 저장된 보고도 저장소에 받아 줌).
 * 글자 읽기(read:true)는 이 길에 **안 붙임**(서버가 add+read 를 400 으로 거절함).
 * 여기서는 저장소에만 올림 — 보고 사본(photos)에 넣는 것은 서버 액션 attachWithdrawalPhotos.
 */
import { resizeImageFile } from '@/lib/imageResize';
import { WITHDRAWAL_PHOTO_MAX_BYTES, WITHDRAWAL_PHOTO_MAX_DIM, WITHDRAWAL_PHOTO_QUALITY } from '@/lib/withdrawal/config';
import type { WithdrawalPhoto } from '@/lib/withdrawal/types';

/** 한 번에 올리는 장 수(새 보고 화면과 같음) */
const PHOTO_PARALLEL = 3;

const approxBytes = (base64: string) => Math.floor((base64.length * 3) / 4);

export type PhotoUploadProgress = { done: number; total: number };

export type PhotoUploadResult = {
  /** 올라간 사진(저장소 경로) */
  photos: WithdrawalPhoto[];
  /** 사람에게 보여 줄 오류(장마다 한 줄) */
  errors: string[];
  /** 서버가 "이 보고는 더 못 받아요"로 거절함(화면을 다시 읽어야 함) */
  refused: boolean;
};

/**
 * 고른 파일들을 저장소에 올림. 막지 않고 장마다 결과를 모음(끊긴 장은 errors 한 줄).
 * room = 더 올릴 수 있는 장 수(보고 사진 + 올려 둔 사진을 뺀 나머지) — 넘으면 앞에서 자르고 한 줄 알림.
 */
export async function uploadWithdrawalPhotos(
  reportId: string,
  files: readonly File[],
  opts: { room: number; onProgress?: (p: PhotoUploadProgress) => void },
): Promise<PhotoUploadResult> {
  const errors: string[] = [];
  const photos: WithdrawalPhoto[] = [];
  let refused = false;
  if (!files.length) return { photos, errors, refused };
  if (opts.room <= 0) return { photos, errors: ['사진을 더 올릴 자리가 없어요.'], refused };
  let list = [...files];
  if (list.length > opts.room) {
    errors.push(`올릴 수 있는 자리가 ${opts.room}장이라 앞의 ${opts.room}장만 올려요.`);
    list = list.slice(0, opts.room);
  }
  let done = 0;
  opts.onProgress?.({ done, total: list.length });

  const one = async (file: File, no: number) => {
    try {
      let img = await resizeImageFile(file, WITHDRAWAL_PHOTO_MAX_DIM, WITHDRAWAL_PHOTO_QUALITY);
      if (approxBytes(img.base64) > WITHDRAWAL_PHOTO_MAX_BYTES) img = await resizeImageFile(file, 1400, 0.7);
      const res = await fetch('/api/withdrawal/photo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: reportId, base64: img.base64, mediaType: 'image/jpeg', add: true }),
      });
      const body = (await res.json().catch(() => null)) as
        | { ok: true; photo: WithdrawalPhoto }
        | { ok: false; error: string; saved?: true; missingTable?: true }
        | null;
      if (body?.ok) photos.push(body.photo);
      else if (body && !body.ok) {
        if (body.saved || body.missingTable) refused = true;
        errors.push(`${no}번째 사진: ${body.error}`);
      } else errors.push(`${no}번째 사진: 올리기 응답을 못 읽었어요(HTTP ${res.status}).`);
    } catch (err) {
      errors.push(`${no}번째 사진을 못 올렸어요 — ${err instanceof Error ? err.message : '연결이 끊겼어요'}`);
    }
    done += 1;
    opts.onProgress?.({ done, total: list.length });
  };

  for (let i = 0; i < list.length; i += PHOTO_PARALLEL) {
    await Promise.all(list.slice(i, i + PHOTO_PARALLEL).map((f, k) => one(f, i + k + 1)));
  }
  photos.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { photos, errors, refused };
}

/** 저장소 폴더 목록 — 보고에 아직 안 넣은 사진(올리다 끊긴 것)을 되살릴 때. 실패는 throw */
export async function listWithdrawalFolderPhotos(reportId: string): Promise<WithdrawalPhoto[]> {
  const res = await fetch(`/api/withdrawal/photo?id=${encodeURIComponent(reportId)}`, { cache: 'no-store' });
  const body = (await res.json().catch(() => null)) as { ok: true; photos: WithdrawalPhoto[] } | { ok: false; error: string } | null;
  if (!body?.ok) throw new Error(body && !body.ok ? body.error : `사진 목록을 못 읽었어요(HTTP ${res.status}).`);
  return body.photos;
}

/** 아직 보고에 안 넣은 사진 한 장 빼기(저장소에서 지움) — 넣은 사진은 서버가 거절함(A2). 실패는 글 한 줄로 */
export async function removeStagedPhoto(reportId: string, path: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/withdrawal/photo', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: reportId, paths: [path] }),
    });
    const body = (await res.json().catch(() => null)) as { ok: true } | { ok: false; error: string } | null;
    if (body?.ok) return { ok: true };
    return { ok: false, error: body && !body.ok ? body.error : `사진을 못 뺐어요(HTTP ${res.status}).` };
  } catch {
    return { ok: false, error: '연결이 끊겨 사진을 못 뺐어요 — 다시 해 주세요.' };
  }
}
