'use client';

import { useState } from 'react';
import PhotoLightbox from '@/components/PhotoLightbox';
import type { ItasPhotoKind } from '@/lib/itas/reportConfig';
import { ITAS_PHOTO_KIND_LABEL, type ItasPhotosState } from './useItasPhotos';

/**
 * ITAS 📷 처리 사진 상자(설계 docs/tasks/2026-12-11-itas-ai-guide-photos.md §5-1 · N20~N23) — IT 처리 패널 안, 폼 **밖** 다음 형제
 * (핸드폰 sticky 저장 막대가 이 상자를 가리지 않게). 상태는 useItasPhotos(상세가 한 번 만들어 카톡 상자와 나눠 씀).
 * 사진은 올리면 바로 저장(위 [저장]과 따로). 카톡에 든 사진(locked)은 🔒 — × 없음. 폴링 없음.
 */
type Props = { state: ItasPhotosState };

const KINDS: readonly ItasPhotoKind[] = ['before', 'after'];

export default function ItasPhotoBox({ state }: Props) {
  const [zoom, setZoom] = useState<{ kind: ItasPhotoKind; index: number } | null>(null);
  const { phase, photos, maxPerKind, uploading, removing, photoErrors, errorText } = state;

  if (phase === 'idle') return null;

  const ofKind = (k: ItasPhotoKind) => photos.filter((p) => p.kind === k);

  function onPick(kind: ItasPhotoKind, input: HTMLInputElement) {
    const files = Array.from(input.files ?? []);
    input.value = ''; // 같은 사진을 다시 골라도 바뀜이 잡히게
    if (files.length) void state.addFiles(kind, files);
  }

  function remove(path: string) {
    if (!window.confirm('이 사진을 지울까요? 지우면 사진 모아보기에서도 빠져요.')) return;
    void state.removePhoto(path);
  }

  const zoomList = zoom ? ofKind(zoom.kind) : [];

  return (
    // 위 여백: 폼(저장 막대) 바로 아래라 붙지 않게 — 디자인실 클래스에 여백이 생기면 이 style 은 지울 것
    <div className="itas-photo">
      <div className="itas-photo-title">
        <h3>📷 처리 사진</h3>
      </div>
      <p className="itas-photo-hint">올리면 바로 저장돼요(위 저장 단추와 따로). 처리 전·처리 후 각 {maxPerKind}장까지.</p>

      {phase === 'loading' && <span className="itas-photo-empty">사진을 읽는 중이에요…</span>}
      {phase === 'missingTable' && (
        <div className="itas-photo-limit" role="alert">
          사진 표가 아직 없어요 — 순서표 40번 SQL 을 먼저 실행해 주세요.
        </div>
      )}
      {phase === 'error' && (
        <div className="itas-photo-limit" role="alert">
          {errorText || '사진 목록을 못 읽었어요.'}{' '}
          <button type="button" className="btn btn-ghost" onClick={() => void state.reload()}>
            다시 읽기
          </button>
        </div>
      )}

      {phase === 'ready' &&
        KINDS.map((kind) => {
          const list = ofKind(kind);
          const label = ITAS_PHOTO_KIND_LABEL[kind];
          const full = list.length >= maxPerKind;
          const up = uploading && uploading.kind === kind ? uploading : null;
          return (
            <div key={kind} className="itas-photo-line">
              <div className="itas-photo-lhead">
                <b>{label}</b>
                <span className="itas-photo-count">
                  {list.length}/{maxPerKind}
                </span>
                <label className={`itas-photo-add${full ? ' is-off' : ''}`} aria-disabled={full}>
                  + 사진
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={full}
                    aria-label={`${label} 사진 고르기`}
                    onChange={(e) => onPick(kind, e.currentTarget)}
                  />
                </label>
              </div>
              {list.length > 0 || up ? (
                <ul className="itas-photo-grid">
                  {list.map((p, i) => (
                    <li key={p.path} className="itas-photo-cell">
                      <button type="button" className="itas-photo-img" onClick={() => setZoom({ kind, index: i })} aria-label={`${label} 사진 ${i + 1} 크게 보기`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.url} alt={`${label} 사진 ${i + 1}`} loading="lazy" />
                      </button>
                      {p.locked ? (
                        <span className="itas-photo-lock" title="카톡에 들어간 사진이라 못 지워요">
                          🔒
                        </span>
                      ) : (
                        <button type="button" className="itas-photo-x" aria-label="지우기" disabled={!!removing} onClick={() => remove(p.path)}>
                          ×
                        </button>
                      )}
                    </li>
                  ))}
                  {up && (
                    <li className="itas-photo-cell is-up">
                      <div className="itas-photo-img">
                        <span className="itas-photo-prog" role="status">
                          <span className="itas-ai-spin" aria-hidden="true" />
                          {up.done}/{up.total}
                        </span>
                      </div>
                    </li>
                  )}
                </ul>
              ) : (
                <span className="itas-photo-empty">아직 없어요</span>
              )}
              {full && <div className="itas-photo-limit">{label} 사진은 {maxPerKind}장까지예요</div>}
            </div>
          );
        })}

      {phase === 'ready' && errorText && (
        <div className="itas-photo-limit" role="alert">
          {errorText}{' '}
          <button type="button" className="btn btn-ghost" onClick={() => void state.reload()}>
            다시 읽기
          </button>
        </div>
      )}
      {photoErrors.length > 0 && (
        <div className="itas-photo-limit" role="alert">
          {photoErrors.map((m, i) => (
            <div key={i}>{m}</div>
          ))}
        </div>
      )}
      {phase === 'ready' && <p className="itas-photo-warn">고객 개인정보가 보이는 화면은 찍지 마세요(카톡 링크로 누구나 열 수 있어요).</p>}

      {zoom && zoomList.length > 0 && (
        <PhotoLightbox
          photos={zoomList.map((p) => ({ url: p.url }))}
          startIndex={Math.min(zoom.index, zoomList.length - 1)}
          title={`${ITAS_PHOTO_KIND_LABEL[zoom.kind]} 사진`}
          onClose={() => setZoom(null)}
        />
      )}
    </div>
  );
}
