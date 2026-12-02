'use client';

/**
 * 입고 보고 카톡('! IT 입고') — 창 안 상자(ReceivingReportBox)의 모든 상태.
 * 설계 docs/tasks/2026-12-02-receiving-kakao.md R2·R12~R15·R18·R19 + 사용자 답 Q1·Q2.
 * - 창을 열 때 begin() → 서버가 준 보고 id(= 사진 폴더·앨범 키). 표가 없으면(missingTable) 상자는 "SQL 먼저" 한 줄, 입고완료는 그대로.
 * - 사진은 /api/receiving/photo 로 3장씩 올림(줄이기 resizeImageFile — 반출 보고와 같은 방식). 올리기는 한 줄 서기(두 번 눌러도 순서대로).
 * - 카톡 체크는 사진이 1장 이상이면 저절로 켜짐, 0장이면 꺼짐 — 사람이 한 번 눌러 바꾸면 그 뒤론 저절로 안 바뀜.
 * - 폴링 없음. 보낸 보고의 사진은 못 지움(서버가 거절) — 창 [취소]·체크 끄고 [확인]일 때만 폴더 통째 지움(최선, 실패하면 로그만).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { newReceivingReportId } from '@/app/receiving/reportActions';
import { listPrepPeople } from '@/app/shipment-prep/actions';
import { resizeImageFile } from '@/lib/imageResize';
import { RECEIVING_PHOTO_MAX_BYTES } from '@/lib/receivingReport/config';
import { buildReceivingMessage, kstToday } from '@/lib/receivingReport/message';
import type {
  ReceivingReportPhoto,
  ReceivingReportUnit,
  ReceivingSendFail,
  ReceivingSendOk,
} from '@/lib/receivingReport/types';

export type ReceivingReportPhase = 'idle' | 'loading' | 'ready' | 'missingTable' | 'disabled' | 'error';

const AUTHOR_KEY = 'it-receiving-report-author';
const PARALLEL = 3;

/** 사진 올리기·지우기 — 같은 사이트 JSON(반출 /api/withdrawal/photo 와 같은 모양) */
const PHOTO_URL = '/api/receiving/photo';

function approxBytes(base64: string): number {
  return Math.floor((base64.length * 3) / 4);
}
function byPath(a: ReceivingReportPhoto, b: ReceivingReportPhoto): number {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

/** 작성자 명단(출고 준비 담당자) — 창을 열 때마다 읽지 않게 한 번만(실패하면 다음에 다시) */
let peopleCache: Promise<string[]> | null = null;
function loadPeople(): Promise<string[]> {
  if (!peopleCache) {
    peopleCache = listPrepPeople()
      .then((list) => list.filter((p) => p.isActive).map((p) => p.name))
      .catch(() => {
        peopleCache = null;
        return [] as string[]; // 명단은 제안일 뿐 — 직접 적을 수 있음
      });
  }
  return peopleCache;
}

/** 안 보낸 보고의 사진 폴더 통째 지우기(창 취소·체크 끄고 확인·입고완료가 다 실패) — 최선, 실패는 로그만(주소를 모르면 안 보임) */
export async function discardReceivingPhotoFolder(id: string): Promise<void> {
  try {
    const res = await fetch(PHOTO_URL, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, all: true }),
    });
    if (!res.ok) console.warn('[receiving-report] 사진 폴더 정리 못 함', res.status);
  } catch {
    console.warn('[receiving-report] 사진 폴더 정리 못 함(연결)');
  }
}

/** 보낸 결과 → 화면 안내(주황 = 확인·조치가 필요) */
export function describeSendResult(res: ReceivingSendOk | ReceivingSendFail): { text: string; warn: boolean } {
  if (!res.ok) {
    return { text: `카톡 보고는 안 됐어요 — ${res.error}`, warn: true };
  }
  const parts: string[] = [];
  if (res.kakao === 'sent') parts.push(res.alreadySaved ? '카톡 보고는 이미 저장돼 있어요' : '카톡 보냄');
  else if (res.kakaoMessage) parts.push(res.kakaoMessage);
  else parts.push('카톡 상태를 확인해 주세요');
  if (res.warnings?.length) parts.push(...res.warnings);
  return { text: parts.join(' '), warn: res.kakao !== 'sent' || !!res.warnings?.length };
}

export type ReceivingReportState = ReturnType<typeof useReceivingPhotos>;

export function useReceivingPhotos() {
  const [phase, setPhase] = useState<ReceivingReportPhase>('idle');
  const [reportId, setReportId] = useState<string | null>(null);
  const [maxPhotos, setMaxPhotos] = useState(40);
  const [maxUnits, setMaxUnits] = useState(50);
  const [errorText, setErrorText] = useState('');
  const [photos, setPhotos] = useState<ReceivingReportPhoto[]>([]);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [photoErrors, setPhotoErrors] = useState<string[]>([]);
  const [enabled, setEnabledState] = useState(false);
  const [author, setAuthorState] = useState('');
  const [note, setNote] = useState('');
  const [people, setPeople] = useState<string[]>([]);

  const gen = useRef(0); // 창을 열고 닫을 때마다 바뀜 — 돌던 올리기·읽기가 새 창을 건드리지 않게
  const alive = useRef(true);
  const touched = useRef(false); // 사람이 체크를 눌렀으면 저절로 안 바꿈
  const idRef = useRef<string | null>(null);
  const photosRef = useRef<ReceivingReportPhoto[]>([]);
  const maxRef = useRef(40);
  const busyRef = useRef(false);
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const commitPhotos = useCallback((next: ReceivingReportPhoto[]) => {
    photosRef.current = next;
    setPhotos(next);
  }, []);

  const resetState = useCallback(() => {
    idRef.current = null;
    busyRef.current = false;
    queue.current = Promise.resolve();
    photosRef.current = [];
    touched.current = false;
    setReportId(null);
    setPhotos([]);
    setUploading(null);
    setPhotoErrors([]);
    setEnabledState(false);
    setNote('');
    setErrorText('');
    setPhase('idle');
  }, []);

  /** 창을 열 때 — 새 보고 id */
  const begin = useCallback(async () => {
    const g = ++gen.current;
    resetState();
    setPhase('loading');
    try {
      const a = window.localStorage.getItem(AUTHOR_KEY);
      if (a) setAuthorState(a.slice(0, 50));
    } catch {
      // 기억 못 해도 직접 적으면 됨
    }
    let res: Awaited<ReturnType<typeof newReceivingReportId>> | null = null;
    try {
      res = await newReceivingReportId();
    } catch {
      res = null;
    }
    if (g !== gen.current || !alive.current) return;
    if (!res) {
      setErrorText('입고 보고를 준비하지 못했어요(연결 확인) — 입고완료는 그대로 할 수 있어요.');
      setPhase('error');
      return;
    }
    if (res.ok) {
      idRef.current = res.id;
      maxRef.current = res.maxPhotos;
      setReportId(res.id);
      setMaxPhotos(res.maxPhotos);
      setMaxUnits(res.maxUnits);
      setPhase('ready');
      void loadPeople().then((list) => {
        if (g === gen.current && alive.current) setPeople(list);
      });
      return;
    }
    if (res.missingTable) setPhase('missingTable');
    else if (res.disabled) setPhase('disabled');
    else {
      setErrorText(res.error);
      setPhase('error');
    }
  }, [resetState]);

  /** 창을 닫을 때(보고를 이미 넘겼거나 입고완료가 끝남) — 사진은 그대로 둠 */
  const end = useCallback(() => {
    gen.current++;
    resetState();
  }, [resetState]);

  /** 창 [취소] — 올린 사진 폴더도 지움(안 보낸 보고라 서버가 허락) */
  const cancel = useCallback(() => {
    const id = idRef.current;
    const has = photosRef.current.length > 0 || busyRef.current;
    gen.current++;
    resetState();
    if (id && has) void discardReceivingPhotoFolder(id);
  }, [resetState]);

  /** 보낼 때 카톡 체크를 껐으면 — 올린 사진 폴더만 지우고 상태는 그대로(창은 곧 닫힘) */
  const discardFolder = useCallback(() => {
    const id = idRef.current;
    if (id && (photosRef.current.length > 0 || busyRef.current)) void discardReceivingPhotoFolder(id);
  }, []);

  /** 사진 올리기(스캔으로 고른 사진도 같은 길) — 줄여서 3장씩 동시에, 부른 순서대로 한 줄 서기 */
  const addFiles = useCallback((files: File[]): Promise<void> => {
    const g = gen.current;
    const id = idRef.current;
    if (!id || files.length === 0) return Promise.resolve();
    const run = async () => {
      if (g !== gen.current) return;
      const room = maxRef.current - photosRef.current.length;
      const errs: string[] = [];
      if (room <= 0) {
        if (alive.current) setPhotoErrors([`사진은 한 보고에 ${maxRef.current}장까지예요.`]);
        return;
      }
      let list = files;
      if (list.length > room) {
        errs.push(`사진은 한 보고에 ${maxRef.current}장까지라 앞의 ${room}장만 올려요.`);
        list = list.slice(0, room);
      }
      busyRef.current = true;
      let done = 0;
      setUploading({ done: 0, total: list.length });
      const one = async (file: File, n: number) => {
        try {
          let img = await resizeImageFile(file, 1600, 0.8);
          if (approxBytes(img.base64) > RECEIVING_PHOTO_MAX_BYTES) img = await resizeImageFile(file, 1400, 0.7);
          const res = await fetch(PHOTO_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, base64: img.base64, mediaType: 'image/jpeg' }),
          });
          const body = (await res.json().catch(() => null)) as
            | { ok: true; photo: ReceivingReportPhoto }
            | { ok: false; error: string; missingTable?: true }
            | null;
          if (g !== gen.current) return;
          if (body?.ok) {
            commitPhotos([...photosRef.current.filter((p) => p.path !== body.photo.path), body.photo].sort(byPath));
          } else if (body && !body.ok) errs.push(`${n}번째 사진: ${body.error}`);
          else errs.push(`${n}번째 사진: 올리기 응답을 못 읽었어요(HTTP ${res.status}).`);
        } catch (err) {
          errs.push(`${n}번째 사진을 못 올렸어요 — ${err instanceof Error ? err.message : '연결이 끊겼어요'}`);
        }
        done++;
        if (alive.current && g === gen.current) setUploading({ done, total: list.length });
      };
      try {
        for (let i = 0; i < list.length; i += PARALLEL) {
          if (g !== gen.current) return;
          await Promise.all(list.slice(i, i + PARALLEL).map((f, k) => one(f, i + k + 1)));
        }
      } finally {
        if (g === gen.current) {
          busyRef.current = false;
          if (alive.current) {
            setUploading(null);
            setPhotoErrors(errs);
          }
        }
      }
    };
    queue.current = queue.current.then(run, run);
    return queue.current;
  }, [commitPhotos]);

  const removePhoto = useCallback(
    async (path: string) => {
      const g = gen.current;
      const id = idRef.current;
      if (!id) return;
      try {
        const res = await fetch(PHOTO_URL, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, paths: [path] }),
        });
        const body = (await res.json().catch(() => null)) as
          | { ok: true; photos: ReceivingReportPhoto[] }
          | { ok: false; error: string }
          | null;
        if (g !== gen.current || !alive.current) return;
        if (body?.ok) {
          commitPhotos(body.photos);
          setPhotoErrors([]);
        } else setPhotoErrors([body?.error ?? `사진을 못 지웠어요(HTTP ${res.status}).`]);
      } catch {
        if (alive.current) setPhotoErrors(['연결이 끊겨 사진을 못 지웠어요 — 다시 해 주세요.']);
      }
    },
    [commitPhotos],
  );

  // 카톡 체크 — 사람이 안 눌렀으면 사진이 있을 때만 켜짐(Q2)
  useEffect(() => {
    if (phase === 'ready' && !touched.current) setEnabledState(photos.length > 0);
  }, [photos.length, phase]);

  const setEnabled = useCallback((v: boolean) => {
    touched.current = true;
    setEnabledState(v);
  }, []);

  const setAuthor = useCallback((v: string) => {
    const next = v.slice(0, 50);
    setAuthorState(next);
    try {
      if (next.trim()) window.localStorage.setItem(AUTHOR_KEY, next.trim());
    } catch {
      // 기억 못 해도 보내기엔 지장 없음
    }
  }, []);

  /** 보낼 글 미리보기(서버는 입고완료 뒤 DB 값으로 다시 만듦 — R16, 이건 창 값 기준) */
  const previewMessage = useCallback(
    (units: ReceivingReportUnit[]): string => {
      const origin = typeof window === 'undefined' ? '' : window.location.origin;
      return buildReceivingMessage({
        date: kstToday(),
        author: author.trim() || '(작성자를 적어 주세요)',
        note: note.trim(),
        units,
        photoCount: photos.length,
        albumUrl: `${origin}/album?id=${reportId ?? ''}`,
      });
    },
    [author, note, photos.length, reportId],
  );

  return {
    phase,
    reportId,
    maxPhotos,
    maxUnits,
    errorText,
    photos,
    uploading,
    photoErrors,
    enabled,
    author,
    note,
    people,
    begin,
    end,
    cancel,
    discardFolder,
    addFiles,
    removePhoto,
    setEnabled,
    setAuthor,
    setNote,
    previewMessage,
  };
}
