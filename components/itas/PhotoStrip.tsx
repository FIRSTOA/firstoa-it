'use client';

import { useState } from 'react';

/** CS 앱 사진 주소는 https 만 — 그 밖의 글자는 그림으로 안 불러옴 */
function safeUrls(photos: string[]): string[] {
  return photos.filter((u) => /^https:\/\//i.test(u)).slice(0, 12);
}

/**
 * 사진 — 누를 때만 CS 저장소에서 그림을 불러옴(옮겨 저장 안 함, 전송량). 그림이 안 열리면 CS 앱에서 보라는 안내.
 */
export default function PhotoStrip({ photos }: { photos: string[] }) {
  const urls = safeUrls(photos);
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(0);
  if (photos.length === 0) return <span className="itas-note">사진 없음</span>;
  if (urls.length === 0) return <span className="itas-note">사진 {photos.length}장 — 주소를 열 수 없어요(CS 앱에서 보세요)</span>;
  if (!open) {
    return (
      <button type="button" className="btn btn-ghost" onClick={() => setOpen(true)}>
        📷 사진 {urls.length}장 보기
      </button>
    );
  }
  return (
    <div>
      <div className="itas-photos">
        {urls.map((u) => (
          <a key={u} href={u} target="_blank" rel="noopener noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={u} alt="접수 사진" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken((n) => n + 1)} />
          </a>
        ))}
      </div>
      {broken > 0 && <div className="itas-note">일부 사진이 안 열려요 — CS 앱에서 보기를 눌러 확인해 주세요.</div>}
    </div>
  );
}
