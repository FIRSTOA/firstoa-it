'use client';

import type { WithdrawalPhoto } from '@/lib/withdrawal/types';

/**
 * 사진 작은 그림 줄 — 누르면 크게(onZoom), 안 보낸 보고만 × 지우기(onRemove 를 넘길 때만).
 * 보낸 보고는 onRemove 를 안 넘김(설계 W15 — 서버도 거절).
 */
export default function PhotoStrip({
  photos,
  onZoom,
  onRemove,
  disabled = false,
}: {
  photos: WithdrawalPhoto[];
  onZoom: (index: number) => void;
  onRemove?: (path: string) => void;
  disabled?: boolean;
}) {
  if (!photos.length) return null;
  return (
    <ul className="wd-photos" aria-label={`사진 ${photos.length}장`}>
      {photos.map((p, i) => (
        <li key={p.path} className="wd-photo">
          <button type="button" className="wd-photo-img" onClick={() => onZoom(i)} aria-label={`사진 ${i + 1} 크게 보기`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt="" loading="lazy" />
          </button>
          <span className="wd-photo-no">{i + 1}</span>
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
      ))}
    </ul>
  );
}
