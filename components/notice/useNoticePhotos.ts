'use client';

/**
 * 공지 사진 — 사진 상자(NoticePhotoBox)와 미리 보기(장 수)가 같이 쓰는 상태. 설계 §6-5.
 * 목록은 열 때 한 번 + [다시 읽기] 때만(폴링 없음). 올리기는 브라우저에서 JPEG 로 줄여(1600px) 3장씩, 부른 순서대로 한 줄 서기.
 * 앨범 id·경로는 서버가 noticeId 로 찾음 — 화면은 공지 id 만 보냄. 로그(console)엔 아무것도 안 씀.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { resizeImageFile } from '@/lib/imageResize';
import { NOTICE_PHOTO_MAX, NOTICE_PHOTO_MAX_BYTES } from '@/lib/notice/config';
import type { NoticePhoto } from '@/lib/notice/types';

const PHOTO_URL = '/api/notice/photo';
const PARALLEL = 3;

export type NoticePhotosPhase = 'idle' | 'loading' | 'ready' | 'missingTable' | 'error';
export type NoticePhotoUploading = { done: number; total: number };

type Fail = { ok: false; code: string; error: string };
type ListOk = { ok: true; albumId?: string; photos: NoticePhoto[] };
type PostOk = { ok: true; photo: NoticePhoto };
type DelOk = { ok: true; removed?: number | string[] };

function approxBytes(base64: string): number {
  return Math.floor((base64.length * 3) / 4);
}
function byPath(a: NoticePhoto, b: NoticePhoto): number {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}
async function readJson<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export type NoticePhotosState = ReturnType<typeof useNoticePhotos>;

/** @param enabled 공지를 읽은 뒤(보관 여부와 상관없이 목록은 읽음) true */
export function useNoticePhotos(noticeId: string, enabled: boolean) {
  const [phase, setPhase] = useState<NoticePhotosPhase>('idle');
  const [photos, setPhotos] = useState<NoticePhoto[]>([]);
  const [errorText, setErrorText] = useState('');
  const [uploading, setUploading] = useState<NoticePhotoUploading | null>(null);
  const [removing, setRemoving] = useState('');
  const [photoErrors, setPhotoErrors] = useState<string[]>([]);

  const alive = useRef(true);
  const loadedFor = useRef('');
  const photosRef = useRef<NoticePhoto[]>([]);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const pending = useRef(0);
  const [queued, setQueued] = useState(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const commit = useCallback((next: NoticePhoto[]) => {
    const sorted = [...next].sort(byPath);
    photosRef.current = sorted;
    setPhotos(sorted);
  }, []);

  const load = useCallback(async () => {
    setPhase((p) => (p === 'ready' ? p : 'loading'));
    setErrorText('');
    try {
      const res = await fetch(`${PHOTO_URL}?noticeId=${encodeURIComponent(noticeId)}`, { cache: 'no-store' });
      const body = await readJson<ListOk | Fail>(res);
      if (!alive.current) return;
      if (body?.ok) {
        commit(body.photos);
        setPhase('ready');
        return;
      }
      if (body && body.code === 'no_table') {
        setPhase('missingTable');
        return;
      }
      setErrorText(body?.error ?? `사진 목록을 못 읽었어요(HTTP ${res.status}) — [다시 읽기]를 눌러 주세요.`);
      setPhase((p) => (p === 'ready' ? p : 'error'));
    } catch {
      if (!alive.current) return;
      setErrorText('연결이 끊겨 사진 목록을 못 읽었어요 — [다시 읽기]를 눌러 주세요.');
      setPhase((p) => (p === 'ready' ? p : 'error'));
    }
  }, [noticeId, commit]);

  useEffect(() => {
    if (!enabled || loadedFor.current === noticeId) return;
    loadedFor.current = noticeId;
    void load();
  }, [enabled, noticeId, load]);

  const addFiles = useCallback(
    (files: File[]): Promise<void> => {
      if (files.length === 0) return Promise.resolve();
      pending.current += 1;
      setQueued(pending.current);
      const run = async () => {
        const errs: string[] = [];
        try {
          const room = NOTICE_PHOTO_MAX - photosRef.current.length;
          if (room <= 0) {
            errs.push(`사진은 ${NOTICE_PHOTO_MAX}장까지예요.`);
            return;
          }
          let list = files;
          if (list.length > room) {
            errs.push(`사진은 ${NOTICE_PHOTO_MAX}장까지라 앞의 ${room}장만 올려요.`);
            list = list.slice(0, room);
          }
          let done = 0;
          setUploading({ done: 0, total: list.length });
          const one = async (file: File, n: number) => {
            try {
              let img = await resizeImageFile(file, 1600, 0.8);
              if (approxBytes(img.base64) > NOTICE_PHOTO_MAX_BYTES) img = await resizeImageFile(file, 1400, 0.7);
              const res = await fetch(PHOTO_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ noticeId, base64: img.base64 }),
              });
              const body = await readJson<PostOk | Fail>(res);
              if (body?.ok) {
                if (alive.current) commit([...photosRef.current.filter((p) => p.path !== body.photo.path), body.photo]);
              } else if (body && !body.ok) {
                if (body.code === 'no_table' && alive.current) setPhase('missingTable');
                errs.push(`${n}번째 사진: ${body.error}`);
              } else {
                errs.push(`${n}번째 사진: 올리기 응답을 못 읽었어요(HTTP ${res.status}).`);
              }
            } catch (err) {
              errs.push(`${n}번째 사진을 못 올렸어요 — ${err instanceof Error ? err.message : '연결이 끊겼어요'}`);
            }
            done++;
            if (alive.current) setUploading({ done, total: list.length });
          };
          for (let i = 0; i < list.length; i += PARALLEL) {
            await Promise.all(list.slice(i, i + PARALLEL).map((file, k) => one(file, i + k + 1)));
          }
        } finally {
          pending.current -= 1;
          if (alive.current) {
            setQueued(pending.current);
            if (pending.current === 0) setUploading(null);
            setPhotoErrors(errs);
          }
        }
      };
      queue.current = queue.current.then(run, run);
      return queue.current;
    },
    [noticeId, commit],
  );

  const removePhoto = useCallback(
    async (path: string) => {
      if (removing) return;
      setRemoving(path);
      try {
        const res = await fetch(PHOTO_URL, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ noticeId, paths: [path] }),
        });
        const body = await readJson<DelOk | Fail>(res);
        if (!alive.current) return;
        if (body?.ok) {
          commit(photosRef.current.filter((p) => p.path !== path));
          setPhotoErrors([]);
        } else {
          setPhotoErrors([body?.error ?? `사진을 못 지웠어요(HTTP ${res.status}).`]);
        }
      } catch {
        if (alive.current) setPhotoErrors(['연결이 끊겨 사진을 못 지웠어요 — 다시 해 주세요.']);
      } finally {
        if (alive.current) setRemoving('');
      }
    },
    [noticeId, commit, removing],
  );

  const busy = queued > 0 || uploading !== null;

  return { phase, photos, errorText, uploading, busy, removing, photoErrors, addFiles, removePhoto, reload: load };
}
