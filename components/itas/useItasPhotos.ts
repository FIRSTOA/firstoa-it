'use client';

/**
 * ITAS 처리 전·후 사진 — 상세 사진 상자(ItasPhotoBox)와 카톡 상자(ItasReportBox, 올리는 중이면 보내기 막음)가 같이 쓰는 상태.
 * 설계 docs/tasks/2026-12-11-itas-ai-guide-photos.md N20~N23 · §5-1·§5-2 · K18·K20.
 * - 목록은 처리 줄이 열린 뒤 한 번만(GET /api/itas/photo?ticketId=) + 카톡을 보낸 뒤 reload() 때만(잠김 표시가 바뀌어서) — 폴링 없음.
 * - 올리기는 브라우저에서 JPEG 로 줄여(resizeImageFile 1600px·0.8, 2MB 넘으면 1400px·0.7) 3장씩, 부른 순서대로 한 줄 서기(입고 useReceivingPhotos 꼴).
 * - 사진은 올리면 바로 저장(처리 줄 [저장]과 따로). 앨범 id·경로는 서버가 정함 — 화면은 접수 id 만 보냄.
 * - 지우기는 카톡에 든(locked) 사진이면 서버가 409 로 거절. 로그(console)엔 HTTP 상태만.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { resizeImageFile } from '@/lib/imageResize';
import { ITAS_PHOTO_MAX_BYTES, ITAS_PHOTO_MAX_PER_KIND, type ItasPhotoKind } from '@/lib/itas/reportConfig';
import type { ItasPhotoDeleteOk, ItasPhotoFail, ItasPhotoListOk, ItasPhotoPostOk, ItasPhotoWithLock } from '@/lib/itas/reportMessage';

const PHOTO_URL = '/api/itas/photo';
const PARALLEL = 3;

export type ItasPhotosPhase = 'idle' | 'loading' | 'ready' | 'missingTable' | 'error';
export type ItasPhotoUploading = { kind: ItasPhotoKind; done: number; total: number };

export const ITAS_PHOTO_KIND_LABEL: Record<ItasPhotoKind, string> = { before: '처리 전', after: '처리 후' };

function approxBytes(base64: string): number {
  return Math.floor((base64.length * 3) / 4);
}
/** 이름 = 13자리 ms 로 시작 → 경로 순서 = 올린 순서 */
function byPath(a: ItasPhotoWithLock, b: ItasPhotoWithLock): number {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

async function readJson<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export type ItasPhotosState = ReturnType<typeof useItasPhotos>;

/**
 * @param ticketId 접수 id
 * @param ready    처리 줄이 열렸나(has_work) — 열린 뒤에 한 번 목록을 읽음(올리기 조건 N22 와 같은 때)
 * @param by       올린 사람(첫 사진 때 앨범 만든 사람으로만 남음 — 비어도 올라감)
 */
export function useItasPhotos(ticketId: string, ready: boolean, by: string) {
  const [phase, setPhase] = useState<ItasPhotosPhase>('idle');
  const [photos, setPhotos] = useState<ItasPhotoWithLock[]>([]);
  const [maxPerKind, setMaxPerKind] = useState(ITAS_PHOTO_MAX_PER_KIND);
  const [errorText, setErrorText] = useState('');
  const [uploading, setUploading] = useState<ItasPhotoUploading | null>(null);
  const [removing, setRemoving] = useState('');
  const [photoErrors, setPhotoErrors] = useState<string[]>([]);

  const alive = useRef(true);
  const loadedFor = useRef('');
  const photosRef = useRef<ItasPhotoWithLock[]>([]);
  const maxRef = useRef(ITAS_PHOTO_MAX_PER_KIND);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const pending = useRef(0); // 줄 선 올리기 묶음 수(돌고 있는 것 포함)
  const [queued, setQueued] = useState(0);
  const byRef = useRef(by);
  byRef.current = by;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const commit = useCallback((next: ItasPhotoWithLock[]) => {
    const sorted = [...next].sort(byPath);
    photosRef.current = sorted;
    setPhotos(sorted);
  }, []);

  const load = useCallback(async () => {
    setPhase((p) => (p === 'ready' ? p : 'loading'));
    setErrorText('');
    try {
      const res = await fetch(`${PHOTO_URL}?ticketId=${encodeURIComponent(ticketId)}`, { cache: 'no-store' });
      const body = await readJson<ItasPhotoListOk | ItasPhotoFail>(res);
      if (!alive.current) return;
      if (body?.ok) {
        maxRef.current = body.maxPerKind || ITAS_PHOTO_MAX_PER_KIND;
        setMaxPerKind(maxRef.current);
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
  }, [ticketId, commit]);

  // 처리 줄이 열린 뒤 한 번(같은 접수면 다시 안 읽음)
  useEffect(() => {
    if (!ready || loadedFor.current === ticketId) return;
    loadedFor.current = ticketId;
    void load();
  }, [ready, ticketId, load]);

  /** 사진 올리기 — 줄여서 3장씩 동시에, 부른 순서대로 한 줄 서기 */
  const addFiles = useCallback(
    (kind: ItasPhotoKind, files: File[]): Promise<void> => {
      if (files.length === 0) return Promise.resolve();
      pending.current += 1;
      setQueued(pending.current);
      const run = async () => {
        const errs: string[] = [];
        try {
          const have = photosRef.current.filter((p) => p.kind === kind).length;
          const room = maxRef.current - have;
          const label = ITAS_PHOTO_KIND_LABEL[kind];
          if (room <= 0) {
            errs.push(`${label} 사진은 ${maxRef.current}장까지예요.`);
            return;
          }
          let list = files;
          if (list.length > room) {
            errs.push(`${label} 사진은 ${maxRef.current}장까지라 앞의 ${room}장만 올려요.`);
            list = list.slice(0, room);
          }
          let done = 0;
          setUploading({ kind, done: 0, total: list.length });
          const one = async (file: File, n: number) => {
            try {
              let img = await resizeImageFile(file, 1600, 0.8);
              if (approxBytes(img.base64) > ITAS_PHOTO_MAX_BYTES) img = await resizeImageFile(file, 1400, 0.7);
              const res = await fetch(PHOTO_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ticketId, kind, base64: img.base64, mediaType: 'image/jpeg', by: byRef.current.trim().slice(0, 20) }),
              });
              const body = await readJson<ItasPhotoPostOk | ItasPhotoFail>(res);
              if (body?.ok) {
                if (alive.current) commit([...photosRef.current.filter((p) => p.path !== body.photo.path), body.photo]);
              } else if (body && !body.ok) {
                if (body.code === 'no_table' && alive.current) setPhase('missingTable');
                errs.push(`${label} ${n}번째 사진: ${body.error}`);
              } else {
                errs.push(`${label} ${n}번째 사진: 올리기 응답을 못 읽었어요(HTTP ${res.status}).`);
              }
            } catch (err) {
              errs.push(`${label} ${n}번째 사진을 못 올렸어요 — ${err instanceof Error ? err.message : '연결이 끊겼어요'}`);
            }
            done++;
            if (alive.current) setUploading({ kind, done, total: list.length });
          };
          for (let i = 0; i < list.length; i += PARALLEL) {
            await Promise.all(list.slice(i, i + PARALLEL).map((f, k) => one(f, i + k + 1)));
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
    [ticketId, commit],
  );

  /** 사진 한 장 지우기(카톡에 든 사진은 서버가 거절) */
  const removePhoto = useCallback(
    async (path: string) => {
      if (removing) return;
      setRemoving(path);
      try {
        const res = await fetch(PHOTO_URL, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ticketId, paths: [path] }),
        });
        const body = await readJson<ItasPhotoDeleteOk | ItasPhotoFail>(res);
        if (!alive.current) return;
        if (body?.ok) {
          commit(body.photos);
          setPhotoErrors([]);
        } else {
          setPhotoErrors([body?.error ?? `사진을 못 지웠어요(HTTP ${res.status}).`]);
          if (body?.code === 'locked') void load(); // 그 사이 카톡에 들어갔으면 🔒 로 바뀌게
        }
      } catch {
        if (alive.current) setPhotoErrors(['연결이 끊겨 사진을 못 지웠어요 — 다시 해 주세요.']);
      } finally {
        if (alive.current) setRemoving('');
      }
    },
    [ticketId, commit, load, removing],
  );

  const busy = queued > 0 || uploading !== null;
  const counts = {
    before: photos.filter((p) => p.kind === 'before').length,
    after: photos.filter((p) => p.kind === 'after').length,
  };

  return {
    phase,
    photos,
    counts,
    maxPerKind,
    errorText,
    uploading,
    /** 올리는 중(줄 선 것 포함) — 카톡 보내기 막음 */
    busy,
    removing,
    photoErrors,
    addFiles,
    removePhoto,
    /** 다시 읽기 — [다시 읽기] 단추·카톡 보낸 뒤(잠김 표시)만 */
    reload: load,
  };
}
