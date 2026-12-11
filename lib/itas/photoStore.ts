import 'server-only';

/**
 * ITAS 처리 사진 저장소 + 앨범 표(it_itas_albums) — 설계 docs/tasks/2026-12-11-itas-ai-guide-photos.md N20~N24 · §5-2.
 * - 저장소 = 기존 공개 버킷 prep-photos 의 itas/<앨범 id>/ 폴더(새 버킷 없음). 이름은 늘 서버가 정함(reportMessage.itasPhotoName).
 *   화면이 준 경로는 isItasPhotoPath(서버가 찾은 앨범 id, 경로)로만 받음.
 * - 앨범 id = 접수마다 DB 가 만든 무작위 uuid(접수 id 와 다름 — 카톡 링크가 접수 상세 주소를 드러내지 않게, N21). 첫 사진 올릴 때 만듦.
 * - 사진 올리기 조건(N22) = checkPhotoTicket: 접수 있음 · merged_into 비어 있음 · has_work(처리 줄을 연 접수).
 * - 입고(lib/receivingReport/storage.ts)와 같은 규칙으로 새로 씀(그쪽 함수는 안 부름 — 폴더가 다름).
 * - 오류 문구·로그엔 code 만(값·details 없음). 표 없음 = 42P01/PGRST205 만(missingTable 표시).
 */
import { randomBytes } from 'node:crypto';
import { createAdminClient, ITAS_ALBUMS_TABLE, ITAS_TICKETS_TABLE } from '@/lib/supabase/server';
import { parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import { ITAS_PHOTO_BUCKET, ITAS_PHOTO_FOLDER, type ItasPhotoKind } from './reportConfig';
import { cleanReportBy, itasPhotoName, parseItasPhotoName, type ItasPhoto } from './reportMessage';

export type { ItasPhoto } from './reportMessage';

type PgErr = { code?: string | null } | null | undefined;

/** 표가 아직 없음 — 42P01·PGRST205 만(권한 오류 등은 오류로) */
export function isItasMissingTable(err: PgErr): boolean {
  return err?.code === '42P01' || err?.code === 'PGRST205';
}

/** 표 오류 → code 만 담은 Error(missingTable 표시) */
export function itasStoreError(what: string, err: PgErr): Error & { code: string; missingTable: boolean } {
  const code = String(err?.code ?? 'unknown').slice(0, 12);
  return Object.assign(new Error(`${what}(${code})`), { code, missingTable: isItasMissingTable(err) });
}

/** itasStoreError(이 파일·reportStore.ts)로 던진 오류가 "표 없음"인지 */
export function isItasMissingTableError(err: unknown): boolean {
  return Boolean((err as { missingTable?: boolean } | null)?.missingTable);
}

const logCode = (what: string, code: unknown) => console.warn(`[itas-photo] ${what}`, String(code ?? 'unknown').slice(0, 12));

// ───────── 접수 조건 · 앨범 열쇠 ─────────

/** 사진 올리기 조건(N22). 읽기 실패는 throw */
export async function checkPhotoTicket(ticketId: string): Promise<'ok' | 'not_found' | 'merged' | 'no_work'> {
  const tid = parseUuid(ticketId);
  if (!tid) return 'not_found';
  const { data, error } = await createAdminClient().from(ITAS_TICKETS_TABLE).select('id,merged_into,has_work').eq('id', tid).maybeSingle();
  if (error) {
    logCode('접수 확인 실패', error.code);
    throw itasStoreError('접수를 확인하지 못했어요', error);
  }
  const t = data as { id: string; merged_into: string | null; has_work: boolean } | null;
  if (!t) return 'not_found';
  if (t.merged_into) return 'merged';
  if (t.has_work !== true) return 'no_work';
  return 'ok';
}

/** 그 접수의 앨범 id(없으면 null). 표 없음·실패는 throw */
export async function readItasAlbumId(ticketId: string): Promise<string | null> {
  const tid = parseUuid(ticketId);
  if (!tid) return null;
  const { data, error } = await createAdminClient().from(ITAS_ALBUMS_TABLE).select('id').eq('ticket_id', tid).maybeSingle();
  if (error) {
    logCode('앨범 열쇠 읽기 실패', error.code);
    throw itasStoreError('사진 앨범을 못 읽었어요', error);
  }
  const id = (data as { id: string } | null)?.id;
  return typeof id === 'string' ? (parseUuid(id) ?? null) : null;
}

/**
 * 앨범 열쇠 — 있으면 그대로, 없으면 한 줄 넣음(id 는 DB 가 gen_random_uuid). 동시에 둘이 넣으면(23505) 다시 읽음.
 * 부르는 쪽이 checkPhotoTicket 으로 접수 조건을 먼저 봄. 실패는 throw.
 */
export async function ensureItasAlbum(ticketId: string, by: string): Promise<string> {
  const tid = parseUuid(ticketId);
  if (!tid) throw new Error('접수 번호가 이상해요');
  const have = await readItasAlbumId(tid);
  if (have) return have;
  const { data, error } = await createAdminClient()
    .from(ITAS_ALBUMS_TABLE)
    .insert({ ticket_id: tid, created_by: cleanReportBy(by) })
    .select('id')
    .single();
  if (error) {
    if (error.code === '23505') {
      const again = await readItasAlbumId(tid);
      if (again) return again;
    }
    logCode('앨범 만들기 실패', error.code);
    throw itasStoreError('사진 앨범을 못 만들었어요', error);
  }
  const id = parseUuid((data as { id?: unknown } | null)?.id);
  if (!id) throw new Error('사진 앨범 번호가 이상해요');
  return id;
}

// ───────── 저장소 ─────────

/** 앨범 폴더 'itas/<앨범 id>'(uuid 꼴 검사를 거친 소문자만) */
function albumFolder(albumId: string): string {
  return `${ITAS_PHOTO_FOLDER}/${albumId}`;
}

/** 그 앨범 폴더 안의, 서버가 만든 이름 꼴의 경로인지(앨범 id 는 서버가 ticketId 로 찾은 값 — K20) */
export function isItasPhotoPath(albumId: string, path: unknown): path is string {
  const aid = parseUuid(albumId);
  if (!aid || aid !== albumId || typeof path !== 'string') return false;
  const prefix = `${albumFolder(aid)}/`;
  return path.startsWith(prefix) && parseItasPhotoName(path.slice(prefix.length)) !== null;
}

function storageErr(what: string, err: unknown): Error & { code: string } {
  const e = err as { statusCode?: string | number; status?: number } | null;
  const code = String(e?.statusCode ?? e?.status ?? 'unknown').slice(0, 12);
  return Object.assign(new Error(`${what}(${code})`), { code });
}

let bucketReady = false;
/** 버킷이 없으면 만듦(출고 준비·반출·입고와 같은 공개 버킷 — 보통 이미 있음) */
async function ensureBucket(): Promise<void> {
  if (bucketReady) return;
  const supabase = createAdminClient();
  const { data } = await supabase.storage.getBucket(ITAS_PHOTO_BUCKET);
  if (!data) {
    const { error } = await supabase.storage.createBucket(ITAS_PHOTO_BUCKET, { public: true });
    if (error && !/already exists/i.test(error.message)) throw storageErr('사진 저장소를 못 만들었어요', error);
  }
  bucketReady = true;
}

/** 공개 URL(문자열 계산만 — 저장소를 부르지 않음) */
function publicUrl(path: string): string {
  return createAdminClient().storage.from(ITAS_PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** 앨범 폴더 사진(올린 순서 — 이름 앞 시각). 이름 꼴이 다른 파일은 버림. 저장소를 못 읽으면 throw */
export async function listItasPhotos(albumId: string): Promise<ItasPhoto[]> {
  const aid = parseUuid(albumId);
  if (!aid) return [];
  const folder = albumFolder(aid);
  const { data, error } = await createAdminClient()
    .storage.from(ITAS_PHOTO_BUCKET)
    .list(folder, { limit: 1000, sortBy: { column: 'name', order: 'asc' } });
  if (error) throw storageErr('사진 목록을 못 읽었어요', error);
  const photos: ItasPhoto[] = [];
  for (const f of data ?? []) {
    const p = parseItasPhotoName(f.name);
    if (!p) continue;
    const path = `${folder}/${f.name}`;
    photos.push({ path, url: publicUrl(path), kind: p.kind, at: f.created_at || new Date(p.ms).toISOString() });
  }
  photos.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return photos;
}

/** JPEG 한 장 올리기(검사는 부르는 쪽 — 크기·머리 바이트·장수·접수 조건). 이름은 여기서 정함 */
export async function storeItasPhoto(albumId: string, kind: ItasPhotoKind, jpeg: Buffer): Promise<ItasPhoto> {
  const aid = parseUuid(albumId);
  if (!aid) throw new Error('사진 앨범 번호가 이상해요');
  await ensureBucket();
  const path = `${albumFolder(aid)}/${itasPhotoName(kind, Date.now(), randomBytes(6).toString('hex'))}`;
  const { error } = await createAdminClient()
    .storage.from(ITAS_PHOTO_BUCKET)
    .upload(path, jpeg, { contentType: 'image/jpeg', upsert: false });
  if (error) throw storageErr('사진을 못 올렸어요', error);
  return { path, url: publicUrl(path), kind, at: new Date().toISOString() };
}

/**
 * 경로들 지우기(이 앨범 폴더 안 경로만 — 아니면 throw). 카톡 보고에 든 사진인지(잠김)는 부르는 쪽이 먼저 봄(N23).
 * 잘못 올린 잠긴 사진은 앱에서 못 지움 — 사람이 Supabase Storage 에서 직접 지움(K18).
 */
export async function removeItasPhotos(albumId: string, paths: readonly string[]): Promise<void> {
  if (!paths.length) return;
  if (!paths.every((p) => isItasPhotoPath(albumId, p))) throw new Error('이 접수의 사진이 아닌 경로가 있어요.');
  const { error } = await createAdminClient().storage.from(ITAS_PHOTO_BUCKET).remove([...paths]);
  if (error) throw storageErr('사진을 못 지웠어요', error);
}
