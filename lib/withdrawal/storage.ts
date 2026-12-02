import 'server-only';

/**
 * 반출 보고 사진 저장소(설계 W12·W13·§3-4) — 기존 공개 버킷 prep-photos 의 withdrawal/<보고 id>/ 폴더(새 버킷 없음).
 * 경로는 늘 서버가 정함: 'withdrawal/<id>/<13자리 시각>-<16진 12자>.jpg'. 화면이 준 경로는 isWithdrawalPhotoPath 로만 받음.
 * 오류 문구엔 상태 코드만(값·원문 없음).
 * + (2026-12-01 확인서 그림 — docs/tasks/2026-12-01-withdrawal-confirm-image.md I10·I11·I23·I24) 같은 폴더의
 *   'cf-<확인서 id>-<batch 13자리>-p<k>of<n>-<16진 8>.jpg'(이름 규칙 confirmImageRules.ts). 현장 사진 이름(FILE_NAME)과 안 겹쳐서
 *   listWithdrawalPhotos·사진 수·photos 칸은 cf- 를 모름(그대로). 폴더 목록은 listWithdrawalFolder 한 번으로 둘 다.
 * + (2026-12-02 보낸 보고 다시 쓰기 V9) copyWithdrawalPhotos — 현장 사진만 새 보고 폴더로 복사(원본·cf- 는 안 건드림, 이름은 서버가 정함).
 */
import { randomBytes } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/server';
import { WITHDRAWAL_BUCKET, WITHDRAWAL_PHOTO_FOLDER } from './config';
import { buildConfirmFileName, parseConfirmFileName } from './confirmImageRules';
import type { WithdrawalPhoto } from './types';

const FILE_NAME = /^(\d{13})-[0-9a-f]{12}\.jpg$/;

/** 보고 폴더 'withdrawal/<id>' (id 는 parseWithdrawalId 를 거친 소문자 uuid) */
export function withdrawalFolder(id: string): string {
  return `${WITHDRAWAL_PHOTO_FOLDER}/${id}`;
}

/** 그 보고 폴더 안의, 서버가 만든 모양의 경로인지 */
export function isWithdrawalPhotoPath(id: string, path: unknown): path is string {
  if (typeof path !== 'string') return false;
  const prefix = `${withdrawalFolder(id)}/`;
  return path.startsWith(prefix) && FILE_NAME.test(path.slice(prefix.length));
}

/** 그 보고 폴더 안의 확인서 그림(cf-) 경로인지 */
export function isConfirmImagePath(id: string, path: unknown): path is string {
  if (typeof path !== 'string') return false;
  const prefix = `${withdrawalFolder(id)}/`;
  return path.startsWith(prefix) && parseConfirmFileName(path.slice(prefix.length)) !== null;
}

function storageErr(what: string, err: unknown): Error {
  const e = err as { statusCode?: string | number; status?: number } | null;
  const code = e?.statusCode ?? e?.status ?? 'unknown';
  return new Error(`${what}(${code})`);
}

let bucketReady = false;
/** 버킷이 없으면 만듦(출고 준비와 같은 공개 버킷 — 보통 이미 있음) */
export async function ensureWithdrawalBucket(): Promise<void> {
  if (bucketReady) return;
  const supabase = createAdminClient();
  const { data } = await supabase.storage.getBucket(WITHDRAWAL_BUCKET);
  if (!data) {
    const { error } = await supabase.storage.createBucket(WITHDRAWAL_BUCKET, { public: true });
    if (error && !/already exists/i.test(error.message)) throw storageErr('사진 저장소를 못 만들었어요', error);
  }
  bucketReady = true;
}

function publicUrl(path: string): string {
  return createAdminClient().storage.from(WITHDRAWAL_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** 공개 URL(문자열 계산만 — 저장소를 부르지 않음). 저장된 경로에서 URL 을 만들 때(확인서 그림 — 사본엔 경로만) */
export function withdrawalPublicUrl(path: string): string {
  return publicUrl(path);
}

/** 확인서 그림 파일 하나(폴더 목록에서) — name = 폴더 뺀 이름, at = 올라간 시각 */
export type ConfirmImageFile = { name: string; path: string; at: string };

/** 보고 폴더 한 번 읽은 결과 — 현장 사진(지금 모양 그대로) + 확인서 그림(cf-) */
export type WithdrawalFolderListing = {
  photos: WithdrawalPhoto[];
  /** cf- 파일(이름 순) */
  confirmFiles: ConfirmImageFile[];
  /** confirmFiles 의 이름만 — 고르기는 confirmImageRules.pickCompleteBatches(confirmNames, …) */
  confirmNames: string[];
};

/** 보고 폴더 목록 한 번 — 사진과 확인서 그림을 나눠 돌려줌(그 밖 파일은 버림). 저장소를 못 읽으면 throw */
export async function listWithdrawalFolder(id: string): Promise<WithdrawalFolderListing> {
  const folder = withdrawalFolder(id);
  const { data, error } = await createAdminClient()
    .storage.from(WITHDRAWAL_BUCKET)
    .list(folder, { limit: 1000, sortBy: { column: 'name', order: 'asc' } });
  if (error) throw storageErr('사진 목록을 못 읽었어요', error);
  const photos: WithdrawalPhoto[] = [];
  const confirmFiles: ConfirmImageFile[] = [];
  for (const f of data ?? []) {
    const m = FILE_NAME.exec(f.name);
    if (m) {
      const path = `${folder}/${f.name}`;
      photos.push({ path, url: publicUrl(path), at: f.created_at || new Date(Number(m[1])).toISOString() });
      continue;
    }
    const c = parseConfirmFileName(f.name);
    if (c) confirmFiles.push({ name: f.name, path: `${folder}/${f.name}`, at: f.created_at || new Date(Number(c.batch)).toISOString() });
    // 그 밖(폴더 표시 파일 등)은 버림
  }
  photos.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  confirmFiles.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { photos, confirmFiles, confirmNames: confirmFiles.map((f) => f.name) };
}

/** 보고 폴더의 사진(올린 순서 — 파일 이름 앞 시각). 확인서 그림(cf-)은 안 셈. 저장소를 못 읽으면 throw */
export async function listWithdrawalPhotos(id: string): Promise<WithdrawalPhoto[]> {
  return (await listWithdrawalFolder(id)).photos;
}

/** JPEG 한 장 올리기(검사는 부르는 쪽 — 크기·머리 바이트·장수) */
export async function storeWithdrawalPhoto(id: string, jpeg: Buffer): Promise<WithdrawalPhoto> {
  await ensureWithdrawalBucket();
  const path = `${withdrawalFolder(id)}/${Date.now()}-${randomBytes(6).toString('hex')}.jpg`;
  const { error } = await createAdminClient()
    .storage.from(WITHDRAWAL_BUCKET)
    .upload(path, jpeg, { contentType: 'image/jpeg', upsert: false });
  if (error) throw storageErr('사진을 못 올렸어요', error);
  return { path, url: publicUrl(path), at: new Date().toISOString() };
}

/** 경로들 지우기(이 보고 폴더 안 경로만 — 아니면 throw) */
export async function removeWithdrawalPhotos(id: string, paths: readonly string[]): Promise<void> {
  if (!paths.length) return;
  if (!paths.every((p) => isWithdrawalPhotoPath(id, p))) throw new Error('이 보고의 사진이 아닌 경로가 있어요.');
  const { error } = await createAdminClient().storage.from(WITHDRAWAL_BUCKET).remove([...paths]);
  if (error) throw storageErr('사진을 못 지웠어요', error);
}

/**
 * 확인서 그림 한 장 올리기 — 이름은 여기서 정함(buildConfirmFileName + 16진 8). 검사(크기·머리 바이트·batch·장 번호·한도·보고 상태)는 부르는 쪽.
 * 값이 이름 규칙에 안 맞으면 throw.
 */
export async function storeConfirmImage(
  id: string,
  a: { confirmId: string; batch: string; page: number; total: number },
  jpeg: Buffer,
): Promise<{ path: string; url: string; at: string }> {
  const name = buildConfirmFileName({ ...a, hex8: randomBytes(4).toString('hex') });
  if (!name) throw new Error('확인서 그림 이름을 못 만들었어요(값 모양)');
  await ensureWithdrawalBucket();
  const path = `${withdrawalFolder(id)}/${name}`;
  const { error } = await createAdminClient()
    .storage.from(WITHDRAWAL_BUCKET)
    .upload(path, jpeg, { contentType: 'image/jpeg', upsert: false });
  if (error) throw storageErr('확인서 그림을 못 올렸어요', error);
  return { path, url: publicUrl(path), at: new Date().toISOString() };
}

/** 확인서 그림 파일 지우기 — 폴더 뺀 이름(cf- 꼴만, 아니면 throw). 이 보고 폴더 안만 */
export async function removeConfirmImageFiles(id: string, names: readonly string[]): Promise<void> {
  if (!names.length) return;
  if (!names.every((n) => parseConfirmFileName(n) !== null)) throw new Error('확인서 그림이 아닌 이름이 있어요.');
  const folder = withdrawalFolder(id);
  const { error } = await createAdminClient()
    .storage.from(WITHDRAWAL_BUCKET)
    .remove(names.map((n) => `${folder}/${n}`));
  if (error) throw storageErr('확인서 그림을 못 지웠어요', error);
}

/** 사진 복사를 한 번에 몇 장씩(V9 — 3장씩 동시) */
const COPY_CONCURRENCY = 3;

/**
 * (2026-12-02 보낸 보고 다시 쓰기 V9) 옛 보고의 **현장 사진만** 새 보고 폴더로 저장소 안 복사(storage.copy — 서버 안 복사라 전송량 거의 0).
 * - 받는 것: isWithdrawalPhotoPath(oldId, …) 꼴 경로만(확인서 그림 cf- 는 이름 꼴이 달라 저절로 빠짐), 겹침 없이, WITHDRAWAL 사진 상한(40장)까지.
 * - 새 이름 = 'withdrawal/<newId>/<원래 13자리 시각>-<새 16진 12자>.jpg' — 지금 이름 규칙(FILE_NAME) 그대로라 사진 목록·보내기 검사 변경 0, 올린 순서도 그대로.
 * - 원본은 안 건드림(복사만). 못 옮긴 장은 failed 로 셈(막지 않음 — 부르는 쪽이 "n장 못 옮김 — 직접 올려 주세요").
 * - 같은 이름이 이미 있으면(upsert 없음) 그 장은 실패로 셈.
 */
export async function copyWithdrawalPhotos(
  oldId: string,
  newId: string,
  paths: readonly string[],
  max: number,
): Promise<{ copied: WithdrawalPhoto[]; failed: number; skipped: number }> {
  if (oldId === newId) throw new Error('같은 보고로는 사진을 옮기지 않아요.');
  const wanted = [...new Set(paths.filter((p) => isWithdrawalPhotoPath(oldId, p)))];
  const skipped = paths.length - wanted.length;
  const list = wanted.slice(0, Math.max(0, max));
  const over = wanted.length - list.length;
  if (!list.length) return { copied: [], failed: over, skipped };
  await ensureWithdrawalBucket();
  const bucket = createAdminClient().storage.from(WITHDRAWAL_BUCKET);
  const prefix = `${withdrawalFolder(oldId)}/`;
  const results: (WithdrawalPhoto | null)[] = list.map(() => null);
  let failed = over;
  for (let i = 0; i < list.length; i += COPY_CONCURRENCY) {
    const chunk = list.slice(i, i + COPY_CONCURRENCY);
    await Promise.all(
      chunk.map(async (from, j) => {
        const m = FILE_NAME.exec(from.slice(prefix.length));
        if (!m) {
          failed += 1;
          return;
        }
        const to = `${withdrawalFolder(newId)}/${m[1]}-${randomBytes(6).toString('hex')}.jpg`;
        try {
          const { error } = await bucket.copy(from, to);
          if (error) {
            const e = error as { statusCode?: string | number; status?: number };
            console.warn('[withdrawal] 사진 복사 실패', e.statusCode ?? e.status ?? 'unknown');
            failed += 1;
            return;
          }
          results[i + j] = { path: to, url: publicUrl(to), at: new Date(Number(m[1])).toISOString() };
        } catch (err) {
          console.warn('[withdrawal] 사진 복사 중단', (err as { statusCode?: string | number } | null)?.statusCode ?? 'unknown');
          failed += 1;
        }
      }),
    );
  }
  return { copied: results.filter((p): p is WithdrawalPhoto => p !== null), failed, skipped };
}

/**
 * 보고 폴더 통째 지우기(안 보낸·시험 보고를 지울 때) — 현장 사진 + 확인서 그림(cf-, I23)을 한 번에. 지운 수(종류별).
 * 폴더 목록 1번 + 지우기 1번(파일이 없으면 지우기 안 부름).
 */
export async function removeWithdrawalFolder(id: string): Promise<{ photos: number; confirmImages: number }> {
  const listed = await listWithdrawalFolder(id);
  const paths = [...listed.photos.map((p) => p.path), ...listed.confirmFiles.map((f) => f.path)];
  if (paths.length) {
    const { error } = await createAdminClient().storage.from(WITHDRAWAL_BUCKET).remove(paths);
    if (error) throw storageErr('사진을 못 지웠어요', error);
  }
  return { photos: listed.photos.length, confirmImages: listed.confirmFiles.length };
}
