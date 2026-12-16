'use client';

import { useCallback, useEffect, useRef } from 'react';

/**
 * IT 운영 보고서 인쇄 페이지의 [인쇄·PDF 저장] 단추. 탭 제목 = PDF 파일 이름(브라우저가 "PDF로 저장"할 때 제목을 파일 이름으로 씀).
 * autoPrint(`?print=1`)면 글꼴이 다 뜬 뒤 한 번 window.print(). 쓰기·서버 호출 없음.
 */
export default function OpsPrintOnOpen({ autoPrint, fileName }: { autoPrint: boolean; fileName: string }) {
  const printedRef = useRef(false);

  useEffect(() => {
    document.title = fileName;
    let cancelled = false;
    const run = async () => {
      try {
        await document.fonts?.ready;
      } catch {
        /* 글꼴 대기를 못 해도 그대로 */
      }
      if (cancelled || !autoPrint || printedRef.current) return;
      printedRef.current = true;
      window.setTimeout(() => {
        try {
          window.print();
        } catch {
          console.warn('[ops-report] print_failed');
        }
      }, 200);
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [autoPrint, fileName]);

  const print = useCallback(() => {
    document.title = fileName;
    window.print();
  }, [fileName]);

  return (
    <button type="button" className="btn btn-primary" onClick={print}>
      인쇄 · PDF 저장
    </button>
  );
}
