'use client';

import { useState } from 'react';
import PhotoLightbox from '@/components/PhotoLightbox';
import { NOTICE_PHOTO_MAX } from '@/lib/notice/config';
import type { NoticePhotosState } from './useNoticePhotos';

/** 📷 사진 상자 — 설계 §15-3 ⑤. 안쪽 모양은 ITAS 사진 상자(.itas-photo-*)와 같음. 올리면 바로 저장(글 [저장]과 따로). */
type Props = { state: NoticePhotosState; archived: boolean; hasSent: boolean };

export default function NoticePhotoBox({ state, archived, hasSent }: Props) {
  const [zoom, setZoom] = useState<number | null>(null);
  const { phase, photos, uploading, removing, photoErrors, errorText } = state;
  const full = photos.length >= NOTICE_PHOTO_MAX;
  const off = full || archived;

  function onPick(input: HTMLInputElement) {
    const files = Array.from(input.files ?? []);
    input.value = ''; // 같은 사진을 다시 골라도 바뀜이 잡히게
    if (files.length) void state.addFiles(files);
  }

  function remove(path: string) {
    const ask = hasSent
      ? '예전에 보낸 카톡의 링크에서도 사라져요. 지울까요?'
      : '이 사진을 지울까요? 지우면 카톡 링크에서도 빠져요.';
    if (!window.confirm(ask)) return;
    void state.removePhoto(path);
  }

  return (
    <div className="panel nt-box">
      <div className="nt-photo">
        <div className="itas-photo-title">
          <h3>📷 사진</h3>
          <span className="itas-photo-count">
            {photos.length}/{NOTICE_PHOTO_MAX}장
          </span>
        </div>
        <div className="itas-photo-hint">
          사진은 카톡 글 맨 아래 &quot;📷 사진 n장 보기&quot; 링크로 가요. 링크를 아는 사람은 로그인 없이 볼 수 있으니 고객 정보·비밀번호가 보이는 사진은 올리지 마세요. 사진을 바꾸면 예전에 보낸 카톡의 링크에서도 바뀐 사진이 보여요.
        </div>

        {phase === 'loading' && <span className="itas-photo-empty">사진을 읽는 중이에요…</span>}
        {phase === 'missingTable' && <div className="itas-photo-warn">공지 표가 아직 없어요 — 순서표 43번 SQL 먼저</div>}
        {phase === 'error' && (
          <div className="itas-photo-warn" role="alert">
            {errorText || '사진 목록을 못 읽었어요.'}{' '}
            <button type="button" className="btn btn-ghost" onClick={() => void state.reload()}>
              다시 읽기
            </button>
          </div>
        )}

        {phase === 'ready' && (
          <>
            {archived ? (
              <div className="itas-photo-limit">보관한 공지라 사진을 올리거나 지울 수 없어요.</div>
            ) : (
              <div className="itas-photo-lhead">
                <label className={`itas-photo-add${off ? ' is-off' : ''}`} aria-disabled={off}>
                  📷 사진 찍기
                  <input type="file" accept="image/*" capture="environment" disabled={off} aria-label="사진 찍기" onChange={(e) => onPick(e.currentTarget)} />
                </label>
                <label className={`itas-photo-add${off ? ' is-off' : ''}`} aria-disabled={off}>
                  🖼 앨범에서 고르기
                  <input type="file" accept="image/*" multiple disabled={off} aria-label="앨범에서 사진 고르기" onChange={(e) => onPick(e.currentTarget)} />
                </label>
              </div>
            )}
            {full && !archived && <div className="itas-photo-limit">사진은 {NOTICE_PHOTO_MAX}장까지예요.</div>}

            {photos.length > 0 || uploading ? (
              <ul className="itas-photo-grid">
                {photos.map((p, i) => (
                  <li key={p.path} className="itas-photo-cell">
                    <button type="button" className="itas-photo-img" onClick={() => setZoom(i)} aria-label={`사진 ${i + 1} 크게 보기`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.url} alt={`공지 사진 ${i + 1}`} loading="lazy" />
                    </button>
                    {!archived && (
                      <button type="button" className="itas-photo-x" aria-label="사진 지우기" disabled={!!removing} onClick={() => remove(p.path)}>
                        ×
                      </button>
                    )}
                  </li>
                ))}
                {uploading && (
                  <li className="itas-photo-cell is-up">
                    <div className="itas-photo-img">
                      <span className="itas-photo-prog" role="status">
                        {uploading.done}/{uploading.total}
                      </span>
                    </div>
                  </li>
                )}
              </ul>
            ) : (
              <div className="itas-photo-empty">아직 올린 사진이 없어요(사진은 없어도 돼요).</div>
            )}
            {errorText && (
              <div className="itas-photo-warn" role="alert">
                {errorText}{' '}
                <button type="button" className="btn btn-ghost" onClick={() => void state.reload()}>
                  다시 읽기
                </button>
              </div>
            )}
            {photoErrors.length > 0 && (
              <div className="itas-photo-warn" role="alert">
                {photoErrors.map((m, i) => (
                  <div key={i}>{m}</div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {zoom !== null && photos.length > 0 && (
        <PhotoLightbox photos={photos.map((p) => ({ url: p.url }))} startIndex={Math.min(zoom, photos.length - 1)} title="공지 사진" onClose={() => setZoom(null)} />
      )}
    </div>
  );
}
