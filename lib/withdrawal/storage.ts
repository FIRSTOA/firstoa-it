import 'server-only';

/**
 * 반출 보고 사진 저장소(설계 W12·W13·§3-4) — 기존 공개 버킷 prep-photos 의 withdrawal/<보고 id>/ 폴더(새 버킷 없음).
 * 경로는 늘 서버가 정함: 'withdrawal/<id>/<13자리 시각>-<16진 12자>.jpg'. 화면이 준 경로는 isWithdrawalPhotoPath 로만 받음.
 * 오류 문구엔 상태 코드만(값·원문 없음).
 */
import { randomBytes } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/server';
import { WITHDRAWAL_BUCKET, WITHDRAWAL_PHOTO_FOLDER } from './config';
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

/** 보고 폴더의 사진(올린 순서 — 파일 이름 앞 시각). 저장소를 못 읽으면 throw */
export async function listWithdrawalPhotos(id: string): Promise<WithdrawalPhoto[]> {
  const folder = withdrawalFolder(id);
  const { data, error } = await createAdminClient()
    .storage.from(WITHDRAWAL_BUCKET)
    .list(folder, { limit: 1000, sortBy: { column: 'name', order: 'asc' } });
  if (error) throw storageErr('사진 목록을 못 읽었어요', error);
  const out: WithdrawalPhoto[] = [];
  for (const f of data ?? []) {
    const m = FILE_NAME.exec(f.name);
    if (!m) continue; // 폴더 표시 파일 등
    const path = `${folder}/${f.name}`;
    out.push({ path, url: publicUrl(path), at: f.created_at || new Date(Number(m[1])).toISOString() });
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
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

/** 보고 폴더 통째 지우기(안 보낸·시험 보고를 지울 때) — 지운 장수 */
export async function removeWithdrawalFolder(id: string): Promise<number> {
  const photos = await listWithdrawalPhotos(id);
  await removeWithdrawalPhotos(
    id,
    photos.map((p) => p.path),
  );
  return photos.length;
}
