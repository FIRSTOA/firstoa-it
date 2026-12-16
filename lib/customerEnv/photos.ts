import 'server-only';

/**
 * 고객 환경 파악 사진 — **비공개** 저장소 customer-env-photos(다른 사진이 쓰는 prep-photos 는 공개라 여기엔 안 씀).
 * - 경로 = <업체 폴더>/<영역>/<시각>-<무작위>.jpg — 업체 폴더는 업체 열쇠의 지문(sha256 앞 32자)이라 업체마다 갈리고 업체명이 드러나지 않음. 이름은 늘 서버가 정함.
 * - 화면은 app/api/customer-env/photo 를 거쳐서만 봄(저장소 주소·서명 주소를 내보내지 않음).
 * - 버킷이 없으면 첫 사진 때 비공개로 만듦. **공개로 바뀌어 있으면 올리지 않음**(bucket_public).
 * - 오류·로그엔 code 만.
 */
import { createHash, randomBytes } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/server';
import { isCePhotoPath } from './rules';
import { CE_PHOTO_MAX_BYTES, type CeAreaKey } from './types';

const BUCKET = 'customer-env-photos';

export class CePhotoError extends Error {
  constructor(readonly code: string) {
    super('customer-env-photo');
  }
}

function fail(err: unknown): never {
  const e = err as { statusCode?: string | number; status?: number } | null;
  throw new CePhotoError(String(e?.statusCode ?? e?.status ?? 'unknown').slice(0, 12));
}

function folderOf(companyKey: string): string {
  return createHash('sha256').update(`customer-env:${companyKey}`).digest('hex').slice(0, 32);
}

/** 이 업체·이 영역 폴더의, 서버가 만든 이름 꼴인가 */
export function isPhotoOf(companyKey: string, area: CeAreaKey, path: unknown): path is string {
  return isCePhotoPath(path) && path.startsWith(`${folderOf(companyKey)}/${area}/`);
}

/** 경로의 시각 → 올린 때 */
export function photoTime(path: string): string {
  const ms = Number(path.split('/')[2]?.slice(0, 13));
  return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
}

let bucketReady = false;
async function ensurePrivateBucket(): Promise<void> {
  if (bucketReady) return;
  const storage = createAdminClient().storage;
  let { data } = await storage.getBucket(BUCKET);
  if (!data) {
    const { error } = await storage.createBucket(BUCKET, { public: false, fileSizeLimit: CE_PHOTO_MAX_BYTES, allowedMimeTypes: ['image/jpeg'] });
    if (error && !/already exists/i.test(error.message)) fail(error);
    ({ data } = await storage.getBucket(BUCKET));
  }
  if (!data) throw new CePhotoError('no_bucket');
  if (data.public) throw new CePhotoError('bucket_public');
  bucketReady = true;
}

export async function storePhoto(companyKey: string, area: CeAreaKey, jpeg: Buffer): Promise<string> {
  await ensurePrivateBucket();
  const path = `${folderOf(companyKey)}/${area}/${Date.now()}-${randomBytes(6).toString('hex')}.jpg`;
  const { error } = await createAdminClient().storage.from(BUCKET).upload(path, jpeg, { contentType: 'image/jpeg', upsert: false });
  if (error) fail(error);
  return path;
}

/** 사진 한 장 읽기(없으면 null) */
export async function readPhoto(path: string): Promise<ArrayBuffer | null> {
  if (!isCePhotoPath(path)) return null;
  const { data, error } = await createAdminClient().storage.from(BUCKET).download(path);
  if (error || !data) return null;
  return data.arrayBuffer();
}

/** 저장이 끝난 뒤 빠진 사진 파일 지우기 — 부르는 쪽이 이 업체·영역 경로만 넘김 */
export async function removePhotos(paths: readonly string[]): Promise<void> {
  const list = paths.filter(isCePhotoPath);
  if (!list.length) return;
  const { error } = await createAdminClient().storage.from(BUCKET).remove(list);
  if (error) fail(error);
}
