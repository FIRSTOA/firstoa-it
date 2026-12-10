'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * 공개 점검표 페이지의 [인쇄]·[공유] 단추 + A4 한 장 맞추기(설계 S17).
 * - `--ck-zoom` 1 에서 종이 높이가 297mm(1122px)를 넘으면 1%씩 줄여 다시 재요(바닥 0.8). 그래도 넘으면 "두 장" 안내만.
 * - autoPrint(`?print=1`)면 글꼴이 로드된 뒤 한 번 window.print().
 * 쓰기·서버 호출 0. console 에는 코드만.
 */
const A4_PX = 1122;
const ZOOM_FLOOR = 0.8;

function fitPaper(): { zoom: number; over: boolean } {
  const paper = document.querySelector<HTMLElement>('.ck-paper');
  if (!paper) return { zoom: 1, over: false };
  let zoom = 1;
  paper.style.setProperty('--ck-zoom', '1');
  // 핸드폰 폭(≤640)은 종이가 한 열 카드라 높이로 A4 를 판정할 수 없음 → 줄이지 않고 안내도 안 함(인쇄는 @media print 의 A4 모양)
  if (window.matchMedia('(max-width: 640px)').matches) return { zoom: 1, over: false };
  while (paper.scrollHeight > A4_PX && zoom > ZOOM_FLOOR + 0.001) {
    zoom = Math.round((zoom - 0.01) * 100) / 100;
    paper.style.setProperty('--ck-zoom', String(zoom));
  }
  return { zoom, over: paper.scrollHeight > A4_PX };
}

export default function PrintOnOpen({ autoPrint, shareTitle }: { autoPrint: boolean; shareTitle: string }) {
  const [over, setOver] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [note, setNote] = useState('');
  const printedRef = useRef(false);

  useEffect(() => {
    setCanShare(typeof navigator !== 'undefined' && typeof navigator.share === 'function');
    let cancelled = false;
    const run = async () => {
      try {
        await document.fonts?.ready;
      } catch {
        /* 글꼴 대기를 못 해도 그대로 진행 */
      }
      if (cancelled) return;
      setOver(fitPaper().over);
      if (autoPrint && !printedRef.current) {
        printedRef.current = true;
        // 한 프레임 쉬고 인쇄 창(맞춘 배율이 그려진 뒤)
        window.setTimeout(() => {
          try {
            window.print();
          } catch {
            console.warn('[itas-checklist] print_failed');
          }
        }, 150);
      }
    };
    void run();
    const onBefore = () => setOver(fitPaper().over);
    window.addEventListener('beforeprint', onBefore);
    return () => {
      cancelled = true;
      window.removeEventListener('beforeprint', onBefore);
    };
  }, [autoPrint]);

  const print = useCallback(() => {
    setOver(fitPaper().over);
    window.print();
  }, []);

  const share = useCallback(async () => {
    const url = window.location.origin + window.location.pathname + window.location.search.replace(/[?&]print=1/, '');
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: shareTitle, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setNote('링크를 복사했어요');
    } catch (e) {
      // 공유 창을 닫은 것(AbortError)은 실패가 아님
      if (e instanceof DOMException && e.name === 'AbortError') return;
      setNote('공유하지 못했어요 — 주소창의 주소를 직접 복사해 주세요');
      console.warn('[itas-checklist] share_failed');
    }
  }, [shareTitle]);

  return (
    <>
      <div className="ck-public-actions">
        <button type="button" className="btn" onClick={print}>
          인쇄
        </button>
        {canShare && (
          <button type="button" className="btn btn-ghost" onClick={() => void share()}>
            공유
          </button>
        )}
      </div>
      {(over || note) && (
        <p className="ck-public-hint" role="status">
          {over && '한 장에 안 들어가요 — 두 장으로 나와요. '}
          {note}
        </p>
      )}
    </>
  );
}
