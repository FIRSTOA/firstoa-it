'use client';

import type { WithdrawalPhoto } from '@/lib/withdrawal/types';

/** 사진 딱지 — 사진 읽기 결과를 작은 글로(예: 읽는 중… / A0001 / 2대 / 번호 없음 / 📄 종이 / ⚠ 못 읽음) */
export type PhotoMark = { tone: 'info' | 'good' | 'warn' | 'bad' | 'muted'; text: string };

/**
 * 사진 작은 그림 줄 — 누르면 크게(onZoom), 안 보낸 보고만 × 지우기(onRemove 를 넘길 때만).
 * 보낸 보고는 onRemove 를 안 넘김(설계 W15 — 서버도 거절).
 * marks(선택): 사진 경로 → 딱지. 안 주면(또는 그 사진 줄이 없으면) 딱지 없이 예전 모양 그대로.
 */
export default function PhotoStrip({
  photos,
  onZoom,
  onRemove,
  disabled = false,
  marks,
}: {
  photos: WithdrawalPhoto[];
  onZoom: (index: number) => void;
  onRemove?: (path: string) => void;
  disabled?: boolean;
  marks?: Record<string, PhotoMark | undefined>;
}) {
  if (!photos.length) return null;
  return (
    <ul className="wd-photos" aria-label={`사진 ${photos.length}장`}>
      {photos.map((p, i) => {
        const mark = marks?.[p.path];
        return (
          <li key={p.path} className="wd-photo">
            <button type="button" className="wd-photo-img" onClick={() => onZoom(i)} aria-label={`사진 ${i + 1} 크게 보기`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt="" loading="lazy" />
            </button>
            <span className="wd-photo-no">{i + 1}</span>
            {mark && (
              <span className={`wd-photo-mark tone-${mark.tone}`} title={mark.text}>
                {mark.text}
              </span>
            )}
            {onRemove && (
              <button
                type="button"
                className="wd-photo-x"
                disabled={disabled}
                onClick={() => onRemove(p.path)}
                aria-label={`사진 ${i + 1} 지우기`}
                title="이 사진 지우기"
              >
                ×
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
