'use client';

import { useEffect, useRef, useState } from 'react';
import { isWorklogNavMessage, worklogPageHref } from '@/lib/worklog/rules';
import { worksGroupwareUrl } from '@/lib/works/appUrl';

/**
 * 업무일지(그룹웨어 화면)를 우리 화면 안에 띄움 — 설계 docs/tasks/2026-12-15-it-worklog-embed.md WL8·WL9·WL12·R15.
 * 저장 0 · 폴링 0 · 자동 재시도 0. 🔄 는 사람이 누를 때만.
 * 메뉴를 다시 눌러 path 가 바뀌어도 안쪽이 이미 그 화면이면 다시 그리지 않음(쓰던 글 보호).
 */
export default function WorklogFrame({ path }: { path: string }) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  // 안쪽이 지금 어느 화면인지(우리가 아는 만큼) — gw:nav 메시지·onLoad 로 갱신
  const innerRef = useRef(path);
  const [src, setSrc] = useState(`/gw${path}`);
  const [frameKey, setFrameKey] = useState(0);
  const [loaded, setLoaded] = useState(false);

  // 메뉴로 path 가 바뀜 → 안쪽이 이미 그 화면이면 가만히, 다른 화면일 때만 이동
  useEffect(() => {
    const cur = innerRef.current;
    if (path === cur) return;
    // 홈 단추(/worklog)는 그룹웨어가 아침 브리핑/퇴근일지를 고름 — 이미 일지 양식 안이면 그대로 둠
    if (path === '/worklog' && cur.startsWith('/worklog/f/')) return;
    innerRef.current = path;
    setLoaded(false);
    setSrc(`/gw${path}`);
  }, [path]);

  // 안쪽 그룹웨어 화면이 바뀌었다는 알림 → 주소창의 ?p= 만 맞춤(서버 안 부름)
  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (e.origin !== window.location.origin) return;
      if (e.source !== iframeRef.current?.contentWindow) return;
      if (!isWorklogNavMessage(e.data)) return;
      innerRef.current = e.data.path;
      const href = worklogPageHref(e.data.path);
      if (`${window.location.pathname}${window.location.search}` !== href) {
        window.history.replaceState(window.history.state, '', href);
      }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  function onLoad() {
    setLoaded(true);
    // 같은 출처라 읽힘 — 실패(다른 출처로 간 경우 등)해도 조용히 넘어감
    try {
      const p = iframeRef.current?.contentWindow?.location.pathname ?? '';
      if (p.startsWith('/gw/worklog')) innerRef.current = p.slice(3);
    } catch {
      // 무시
    }
  }

  function reload() {
    setLoaded(false);
    setSrc(`/gw${innerRef.current}`);
    setFrameKey((k) => k + 1);
  }

  return (
    <div className="wl-page">
      <div className="wl-bar">
        <span>안 열리면</span>
        <button type="button" className="wl-reload" onClick={reload}>
          🔄 다시
        </button>
        <span className="wl-bar-sep">· 계속 안 되면</span>
        <a href={worksGroupwareUrl(innerRef.current)} target="_blank" rel="noopener noreferrer" className="wl-works">
          ERP(works)에서 ↗
        </a>
      </div>
      <div className="wl-stage">
        <iframe
          key={frameKey}
          ref={iframeRef}
          className="wl-frame"
          src={src}
          title="업무일지"
          allow="clipboard-write"
          onLoad={onLoad}
        />
        {!loaded && (
          <div className="wl-loading" role="status">
            <span className="nav-spinner" aria-hidden />
            연결 중…
          </div>
        )}
      </div>
    </div>
  );
}
