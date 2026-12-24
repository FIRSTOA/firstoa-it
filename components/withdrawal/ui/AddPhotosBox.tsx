'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import PasteDropZone from '@/components/PasteDropZone';
import PhotoLightbox from '@/components/PhotoLightbox';
import {
  WITHDRAWAL_KAKAO_ROOM,
  WITHDRAWAL_PHOTO_MAX_COUNT,
  WITHDRAWAL_PHOTO_NOTICE_ENABLED,
  WITHDRAWAL_PHOTO_NOTICE_MAX,
} from '@/lib/withdrawal/config';
import { withdrawalPhotoNoticeView } from '@/lib/withdrawal/message';
import type { WithdrawalPhoto } from '@/lib/withdrawal/types';
import { listWithdrawalFolderPhotos, removeStagedPhoto, uploadWithdrawalPhotos, type PhotoUploadProgress } from '../photoUpload';
import PhotoStrip from './PhotoStrip';
import '../addPhotos.css';

/**
 * 📷 사진 더 올리기(2026-12-24 — docs/tasks/2026-12-24-withdrawal-add-photos-after-send.md §5).
 * 흐름 = 고르기 → **미리 보기**(여기서만 × 로 뺄 수 있음) → `보고에 넣기` → 노란 줄의 `📨 카톡에 알리기`(저절로 안 감 — §3-5).
 * 저장소에 올리는 것만 여기서 하고, 보고 사본에 넣기·카톡은 부모가 서버 액션으로(onAttach·onNotify·onConfirmNotice).
 * 한 번 넣은 사진은 못 지움(카톡 앨범 링크 — W15). 취소된 보고·안 보낸 보고에는 부모가 이 상자를 안 그림.
 */
export default function AddPhotosBox({
  reportId,
  photos,
  busy,
  onAttach,
  onNotify,
  onConfirmNotice,
}: {
  reportId: string;
  /** 보고에 든 사진(DB 사본) */
  photos: readonly WithdrawalPhoto[];
  /** 부모가 다른 서버 액션을 도는 중 */
  busy: boolean;
  /** 고른 경로를 보고에 넣기 — 성공하면 true(부모가 보고를 갈아 끼움) */
  onAttach: (paths: string[]) => Promise<boolean>;
  /** 📨 카톡에 알리기(retry = 🔁 다시 알리기) */
  onNotify: (retry: boolean) => Promise<void>;
  /** 카톡방을 보고 [확인함] */
  onConfirmNotice: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  /** 올렸지만 아직 보고에 안 넣은 사진 */
  const [staged, setStaged] = useState<WithdrawalPhoto[]>([]);
  const [uploading, setUploading] = useState<PhotoUploadProgress | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [notifying, setNotifying] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [okText, setOkText] = useState('');
  const [loading, setLoading] = useState(false);
  const [zoom, setZoom] = useState<number | null>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const albumRef = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  const loadedFor = useRef('');
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const inReport = new Set(photos.map((p) => p.path));
  const room = Math.max(0, WITHDRAWAL_PHOTO_MAX_COUNT - photos.length - staged.length);
  const view = withdrawalPhotoNoticeView(photos);
  const roundsLeft = WITHDRAWAL_PHOTO_NOTICE_MAX - view.rounds;
  const working = busy || uploading !== null || attaching || notifying || loading;

  /** 상자를 처음 열 때 — 올리다 끊겨 저장소에만 남은 사진을 되살림(보고에 든 것은 뺌) */
  const loadStaged = useCallback(async () => {
    setLoading(true);
    try {
      const all = await listWithdrawalFolderPhotos(reportId);
      if (!alive.current) return;
      const mine = new Set(photos.map((p) => p.path));
      setStaged(all.filter((p) => !mine.has(p.path)));
    } catch (err) {
      if (alive.current) setErrors([err instanceof Error ? err.message : '올려 둔 사진 목록을 못 읽었어요.']);
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [reportId, photos]);

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && loadedFor.current !== reportId) {
      loadedFor.current = reportId;
      void loadStaged();
    }
  }

  async function onFiles(files: File[]) {
    if (!files.length || working) return;
    setErrors([]);
    setOkText('');
    const res = await uploadWithdrawalPhotos(reportId, files, { room, onProgress: (p) => alive.current && setUploading(p) });
    if (!alive.current) return;
    setUploading(null);
    setErrors(res.errors);
    if (res.photos.length) {
      setStaged((prev) => {
        const have = new Set(prev.map((p) => p.path));
        return [...prev, ...res.photos.filter((p) => !have.has(p.path))].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
      });
    }
    if (res.refused) void loadStaged();
  }

  async function dropStaged(path: string) {
    if (working || inReport.has(path)) return;
    setErrors([]);
    const r = await removeStagedPhoto(reportId, path);
    if (!alive.current) return;
    if (r.ok) setStaged((prev) => prev.filter((p) => p.path !== path));
    else setErrors([r.error]);
  }

  async function attach() {
    if (!staged.length || working) return;
    setAttaching(true);
    setErrors([]);
    setOkText('');
    try {
      const n = staged.length;
      const ok = await onAttach(staged.map((p) => p.path));
      if (!alive.current) return;
      if (ok) {
        setStaged([]);
        setOkText(`${n}장을 보고에 넣었어요. 사진 모아보기에 바로 보여요.`);
      }
    } finally {
      if (alive.current) setAttaching(false);
    }
  }

  async function notify(retry: boolean) {
    if (working) return;
    setNotifying(true);
    setOkText('');
    try {
      await onNotify(retry);
    } finally {
      if (alive.current) setNotifying(false);
    }
  }

  async function confirmNotice() {
    if (working) return;
    setNotifying(true);
    try {
      await onConfirmNotice();
    } finally {
      if (alive.current) setNotifying(false);
    }
  }

  const room0 = room <= 0;
  const noticeRoom = roundsLeft > 0;

  return (
    <>
      {/* 아직 카톡에 안 알린 사진 — 상자를 닫아 두어도 보임(잊지 않게) */}
      {view.pending > 0 && (
        <div className="wda-pending" role="status">
          <span>
            아직 카톡에 안 알린 사진 {view.pending}장{view.rounds > 0 ? ` (지금까지 ${view.rounds}번 알렸어요)` : ''}
          </span>
          {WITHDRAWAL_PHOTO_NOTICE_ENABLED && noticeRoom ? (
            <button type="button" className="btn btn-primary wd-btn" onClick={() => void notify(false)} disabled={working}>
              📨 카톡에 알리기
            </button>
          ) : (
            <span className="wda-note">
              {WITHDRAWAL_PHOTO_NOTICE_ENABLED
                ? `카톡 알림은 한 보고에 ${WITHDRAWAL_PHOTO_NOTICE_MAX}번까지예요. 사진은 모아보기 링크를 열면 다 보여요.`
                : '지금은 사진 추가 알림이 꺼져 있어요 — 사진은 모아보기 링크를 열면 다 보여요.'}
            </span>
          )}
        </div>
      )}
      {view.needCheck > 0 && (
        <div className="wda-pending tone-check" role="status">
          <span>
            사진 {view.needCheck}장의 알림이 카톡에 들어갔는지 확실하지 않아요{view.why ? `(${view.why})` : ''}. 카톡방 &ldquo;{WITHDRAWAL_KAKAO_ROOM}
            &rdquo; 에 글이 왔는지 봐 주세요.
          </span>
          <span className="wda-pending-btns">
            <button type="button" className="btn btn-ghost wd-btn" onClick={() => void confirmNotice()} disabled={working}>
              확인함
            </button>
            {WITHDRAWAL_PHOTO_NOTICE_ENABLED && noticeRoom && (
              <button type="button" className="btn btn-ghost wd-btn" onClick={() => void notify(true)} disabled={working}>
                🔁 다시 알리기
              </button>
            )}
          </span>
        </div>
      )}

      <div className="wda-head">
        <button type="button" className="btn btn-ghost wd-btn" onClick={toggle} disabled={busy} aria-expanded={open}>
          {open ? '▲ 사진 더 올리기 닫기' : '📷 사진 더 올리기'}
        </button>
        {!open && <span>사진만 빠졌으면 취소하지 말고 여기서 더 넣어 주세요.</span>}
      </div>

      {open && (
        <div className="wda-box">
          <div className="wda-note">
            넣기 전에는 × 로 뺄 수 있어요. <b>보고에 넣기</b>를 누르면 사진 모아보기에 바로 보이고, 그 뒤에는 지울 수 없어요.
            {room0 ? ` 지금은 자리가 없어요(한 보고에 ${WITHDRAWAL_PHOTO_MAX_COUNT}장까지).` : ` 앞으로 ${room}장 더 넣을 수 있어요.`}
          </div>

          <div className="wda-cam">
            <button type="button" className="btn btn-primary wd-btn" onClick={() => camRef.current?.click()} disabled={working || room0}>
              📷 찍기
            </button>
            <button type="button" className="btn btn-ghost wd-btn" onClick={() => albumRef.current?.click()} disabled={working || room0}>
              🖼 앨범에서 고르기
            </button>
            <input
              ref={camRef}
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              onChange={(e) => {
                void onFiles(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
            />
            <input
              ref={albumRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                void onFiles(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
            />
          </div>

          <div className="wda-paste">
            <PasteDropZone
              multiple
              disabled={working || room0}
              status={uploading ? `사진 올리는 중… ${uploading.done}/${uploading.total}` : undefined}
              onFiles={(files) => void onFiles(files)}
            />
          </div>

          {uploading && <div className="wda-progress">사진 올리는 중… {uploading.done}/{uploading.total}</div>}
          {loading && <div className="wda-note">올려 둔 사진 목록 읽는 중…</div>}

          {staged.length > 0 && (
            <>
              <div className="wda-note">
                아직 보고에 안 넣은 사진 {staged.length}장 — 빠진 게 없으면 아래 단추를 눌러 주세요.
              </div>
              <PhotoStrip photos={staged} onZoom={setZoom} onRemove={(p) => void dropStaged(p)} disabled={working} />
              <div className="wda-attach">
                <button type="button" className="btn btn-primary wd-btn" onClick={() => void attach()} disabled={working}>
                  {attaching ? '넣는 중…' : `보고에 넣기 ${staged.length}장`}
                </button>
              </div>
            </>
          )}

          {okText && <div className="wda-ok">{okText}</div>}
          {errors.length > 0 && (
            <div className="wda-err">
              사진을 다 올리지 못했어요.
              <ul>
                {errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {zoom !== null && staged.length > 0 && (
        <PhotoLightbox photos={staged.map((p) => ({ url: p.url }))} startIndex={zoom} title="넣기 전 사진" onClose={() => setZoom(null)} />
      )}
    </>
  );
}
