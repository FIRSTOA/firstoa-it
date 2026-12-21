'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { WHO_COOKIE, parseWhoCookie } from '@/lib/auth/rules';

type Who = { name: string; department: string; exp: number };

/** it_who 쿠키(화면 표시만 — 권한 판단에 쓰지 말 것). 브라우저에서만 부를 것(useEffect 안) */
export function readWho(): Who | null {
  const hit = document.cookie.split('; ').find((c) => c.startsWith(WHO_COOKIE + '='));
  if (!hit) return null;
  let raw = hit.slice(WHO_COOKIE.length + 1);
  try {
    raw = decodeURIComponent(raw);
  } catch {
    // 그대로 씀
  }
  return parseWhoCookie(raw);
}

function untilText(exp: number): string {
  const d = new Date(exp + 9 * 3600 * 1000); // 한국 시각을 UTC 칸으로 읽음
  const wd = ['일', '월', '화', '수', '목', '금', '토'][d.getUTCDay()];
  const h = d.getUTCHours();
  const part = h < 6 ? '새벽' : h < 12 ? '오전' : h < 18 ? '오후' : '저녁';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const mm = d.getUTCMinutes();
  return `${d.getUTCMonth() + 1}-${d.getUTCDate()}(${wd}) ${part} ${h12}시${mm ? ` ${mm}분` : ''}까지`;
}

export default function WhoAmI() {
  const pathname = usePathname();
  const [who, setWho] = useState<Who | null>(null);
  const [ready, setReady] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    setWho(readWho());
    setReady(true);
  }, [pathname]);

  // 처음 그림은 지금 ⏻ 모양 그대로(어긋남 방지)
  if (!ready || who) {
    return (
      <>
        <div className="who-wrap">
          {who && <span className="who-name">{who.name}</span>}
          <button
            type="button"
            className="logout-btn who-btn"
            title={who ? untilText(who.exp) : '로그아웃'}
            aria-label="로그아웃"
            onClick={() => who && setConfirmOpen(true)}
          >
            ⏻
          </button>
        </div>
        {confirmOpen && who && (
          <div className="modal-overlay open who-overlay" onClick={() => setConfirmOpen(false)}>
            <div className="modal who-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
              <h2>{who.name} 님, 로그아웃할까요?</h2>
              <div className="sub">다시 들어올 때는 WORK(ERP) 사번·이름·비밀번호로 로그인해요.</div>
              <form method="post" action="/auth/logout" className="modal-footer who-footer">
                <button type="button" className="btn btn-ghost" onClick={() => setConfirmOpen(false)}>
                  취소
                </button>
                <button type="submit" className="btn btn-primary">
                  로그아웃
                </button>
              </form>
            </div>
          </div>
        )}
      </>
    );
  }

  const here = typeof window !== 'undefined' ? window.location.pathname + window.location.search : '/';
  return (
    <a className="who-login" href={'/login?next=' + encodeURIComponent(here)}>
      로그인
    </a>
  );
}
