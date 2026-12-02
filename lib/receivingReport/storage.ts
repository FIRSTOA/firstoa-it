import 'server-only';

/**
 * 입고 보고 사진 저장소(설계 R12·R13·R14) — 기존 공개 버킷 prep-photos 의 receiving/<보고 id>/ 폴더(새 버킷 없음).
 * 경로는 늘 서버가 정함: 'receiving/<id>/<13자리 시각>-<16진 12자>.jpg'. 화면이 준 경로는 isReceivingPhotoPath 로만 받음.
 * 반출(lib/withdrawal/storage.ts)과 같은 규칙으로 새로 씀(그쪽 함수는 안 부름 — 폴더가 다름).
 * 오류 문구엔 상태 코드만(값·원문 없음).
 */
import { randomBytes } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/server';
import { RECEIVING_BUCKET, RECEIVING_PHOTO_FOLDER } from './config';
import type { ReceivingReportPhoto } from './types';

const FILE_NAME = /^(\d{13})-[0-9a-f]{12}\.jpg$/;

/** 보고 폴더 'receiving/<id>' (id 는 uuid 꼴 검사를 거친 소문자) */
export function receivingFolder(id: string): string {
  return `${RECEIVING_PHOTO_FOLDER}/${id}`;
}

/** 그 보고 폴더 안의, 서버가 만든 모양의 경로인지 */
export function isReceivingPhotoPath(id: string, path: unknown): path is string {
  if (typeof path !== 'string') return false;
  const prefix = `${receivingFolder(id)}/`;
  return path.startsWith(prefix) && FILE_NAME.test(path.slice(prefix.length));
}

function storageErr(what: string, err: unknown): Error & { code: string } {
  const e = err as { statusCode?: string | number; status?: number } | null;
  const code = String(e?.statusCode ?? e?.status ?? 'unknown');
  return Object.assign(new Error(`${what}(${code})`), { code });
}

let bucketReady = false;
/** 버킷이 없으면 만듦(출고 준비·반출과 같은 공개 버킷 — 보통 이미 있음) */
async function ensureBucket(): Promise<void> {
  if (bucketReady) return;
  const supabase = createAdminClient();
  const { data } = await supabase.storage.getBucket(RECEIVING_BUCKET);
  if (!data) {
    const { error } = await supabase.storage.createBucket(RECEIVING_BUCKET, { public: true });
    if (error && !/already exists/i.test(error.message)) throw storageErr('사진 저장소를 못 만들었어요', error);
  }
  bucketReady = true;
}

/** 공개 URL(문자열 계산만 — 저장소를 부르지 않음) */
export function receivingPublicUrl(path: string): string {
  return createAdminClient().storage.from(RECEIVING_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** 보고 폴더의 사진(올린 순서 — 파일 이름 앞 시각). 이름 모양이 다른 파일은 버림. 저장소를 못 읽으면 throw */
export async function listReceivingPhotos(id: string): Promise<ReceivingReportPhoto[]> {
  const folder = receivingFolder(id);
  const { data, error } = await createAdminClient()
    .storage.from(RECEIVING_BUCKET)
    .list(folder, { limit: 1000, sortBy: { column: 'name', order: 'asc' } });
  if (error) throw storageErr('사진 목록을 못 읽었어요', error);
  const photos: ReceivingReportPhoto[] = [];
  for (const f of data ?? []) {
    const m = FILE_NAME.exec(f.name);
    if (!m) continue;
    const path = `${folder}/${f.name}`;
    photos.push({ path, url: receivingPublicUrl(path), at: f.created_at || new Date(Number(m[1])).toISOString() });
  }
  photos.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return photos;
}

/** JPEG 한 장 올리기(검사는 부르는 쪽 — 크기·머리 바이트·장수·보고 상태). 이름은 여기서 정함 */
export async function storeReceivingPhoto(id: string, jpeg: Buffer): Promise<ReceivingReportPhoto> {
  await ensureBucket();
  const path = `${receivingFolder(id)}/${Date.now()}-${randomBytes(6).toString('hex')}.jpg`;
  const { error } = await createAdminClient()
    .storage.from(RECEIVING_BUCKET)
    .upload(path, jpeg, { contentType: 'image/jpeg', upsert: false });
  if (error) throw storageErr('사진을 못 올렸어요', error);
  return { path, url: receivingPublicUrl(path), at: new Date().toISOString() };
}

/** 경로들 지우기(이 보고 폴더 안 경로만 — 아니면 throw) */
export async function removeReceivingPhotos(id: string, paths: readonly string[]): Promise<void> {
  if (!paths.length) return;
  if (!paths.every((p) => isReceivingPhotoPath(id, p))) throw new Error('이 보고의 사진이 아닌 경로가 있어요.');
  const { error } = await createAdminClient().storage.from(RECEIVING_BUCKET).remove([...paths]);
  if (error) throw storageErr('사진을 못 지웠어요', error);
}

/** 보고 폴더 통째 지우기(창 [취소]·체크 끄고 [확인] — R14, 안 보낸 보고만: 부르는 쪽이 확인). 지운 장 수 */
export async function removeReceivingFolder(id: string): Promise<number> {
  const photos = await listReceivingPhotos(id);
  if (photos.length) {
    const { error } = await createAdminClient()
      .storage.from(RECEIVING_BUCKET)
      .remove(photos.map((p) => p.path));
    if (error) throw storageErr('사진을 못 지웠어요', error);
  }
  return photos.length;
}
