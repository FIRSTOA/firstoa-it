import 'server-only';

/**
 * 공지 사진 저장소 — 설계 docs/tasks/2026-12-11-notice-kakao.md §6-5 · NT17.
 * - 기존 공개 버킷 prep-photos 의 notice/<앨범 id>/ 폴더(새 버킷 없음). 앨범 id = 공지 표의 album_id(공지 id 와 다름).
 * - 파일 이름은 늘 서버가 정함 `<한국 시각 14자리>-<hex8>.jpg`. 화면이 준 경로는 isNoticePhotoPath(서버가 찾은 앨범 id, 경로)로만 받음.
 * - 검사(크기·머리 바이트·장수·보관 여부)는 부르는 쪽(API 라우트). 로그·오류엔 code 만.
 */
import { randomBytes } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/server';
import { parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import { NOTICE_PHOTO_BUCKET, NOTICE_PHOTO_FOLDER } from './config';
import type { NoticePhoto } from './types';

const NAME_RE = /^(\d{14})-[0-9a-f]{8}\.jpg$/;

/** 한국 시각 14자리 'YYYYMMDDHHMMSS' */
function kstStamp(ms: number): string {
  return new Date(ms + 9 * 3600_000).toISOString().replace(/[-:T]/g, '').slice(0, 14);
}

function folderOf(albumId: string): string {
  return `${NOTICE_PHOTO_FOLDER}/${albumId}`;
}

function storageErr(what: string, err: unknown): Error & { code: string } {
  const e = err as { statusCode?: string | number; status?: number } | null;
  const code = String(e?.statusCode ?? e?.status ?? 'unknown').slice(0, 12);
  return Object.assign(new Error(`${what}(${code})`), { code });
}

/** 그 앨범 폴더 안의, 서버가 만든 이름 꼴의 경로인지 */
export function isNoticePhotoPath(albumId: string, path: unknown): path is string {
  const aid = parseUuid(albumId);
  if (!aid || aid !== albumId || typeof path !== 'string') return false;
  const prefix = `${folderOf(aid)}/`;
  return path.startsWith(prefix) && NAME_RE.test(path.slice(prefix.length));
}

let bucketReady = false;
async function ensureBucket(): Promise<void> {
  if (bucketReady) return;
  const supabase = createAdminClient();
  const { data } = await supabase.storage.getBucket(NOTICE_PHOTO_BUCKET);
  if (!data) {
    const { error } = await supabase.storage.createBucket(NOTICE_PHOTO_BUCKET, { public: true });
    if (error && !/already exists/i.test(error.message)) throw storageErr('사진 저장소를 못 만들었어요', error);
  }
  bucketReady = true;
}

/** 공개 주소(문자열 계산만) */
function publicUrl(path: string): string {
  return createAdminClient().storage.from(NOTICE_PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** 앨범 폴더 사진(올린 순서). 이름 꼴이 다른 파일은 버림. 저장소를 못 읽으면 throw */
export async function listNoticePhotos(albumId: string): Promise<NoticePhoto[]> {
  const aid = parseUuid(albumId);
  if (!aid) return [];
  const folder = folderOf(aid);
  const { data, error } = await createAdminClient()
    .storage.from(NOTICE_PHOTO_BUCKET)
    .list(folder, { limit: 1000, sortBy: { column: 'name', order: 'asc' } });
  if (error) throw storageErr('사진 목록을 못 읽었어요', error);
  const photos: NoticePhoto[] = [];
  for (const f of data ?? []) {
    if (!NAME_RE.test(f.name)) continue;
    const path = `${folder}/${f.name}`;
    photos.push({ path, name: f.name, url: publicUrl(path) });
  }
  photos.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return photos;
}

/** 사진 장 수(보내는 글의 "사진 n장"·올리기 직전 한도) */
export async function countNoticePhotos(albumId: string): Promise<number> {
  return (await listNoticePhotos(albumId)).length;
}

/** JPEG 한 장 올리기. 이름은 여기서 정함 */
export async function storeNoticePhoto(albumId: string, jpeg: Buffer): Promise<NoticePhoto> {
  const aid = parseUuid(albumId);
  if (!aid) throw new Error('사진 앨범 번호가 이상해요');
  await ensureBucket();
  const name = `${kstStamp(Date.now())}-${randomBytes(4).toString('hex')}.jpg`;
  const path = `${folderOf(aid)}/${name}`;
  const { error } = await createAdminClient()
    .storage.from(NOTICE_PHOTO_BUCKET)
    .upload(path, jpeg, { contentType: 'image/jpeg', upsert: false });
  if (error) throw storageErr('사진을 못 올렸어요', error);
  return { path, name, url: publicUrl(path) };
}

/** 경로들 지우기(이 앨범 폴더 안 경로만 — 아니면 throw) */
export async function removeNoticePhotos(albumId: string, paths: readonly string[]): Promise<void> {
  if (!paths.length) return;
  if (!paths.every((p) => isNoticePhotoPath(albumId, p))) throw new Error('이 공지의 사진이 아닌 경로가 있어요.');
  const { error } = await createAdminClient().storage.from(NOTICE_PHOTO_BUCKET).remove([...paths]);
  if (error) throw storageErr('사진을 못 지웠어요', error);
}
