'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { readWho } from '@/components/auth/WhoAmI';

/**
 * 왼쪽 메뉴 맨 위 프로필 칸 — 로그인한 사람 이름·부서(it_who 쿠키, 화면 표시만).
 * 예전엔 이름·직함이 코드에 박혀 있었음(공개 저장소 — 실제 이름을 코드에 쓰지 말 것).
 * 처음 그림은 늘 같은 글(서버·브라우저 어긋남 방지) → 쿠키를 읽은 뒤 바꿈.
 */
export default function SidebarProfile() {
  const pathname = usePathname();
  const [who, setWho] = useState<{ name: string; department: string } | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setWho(readWho());
    setReady(true);
  }, [pathname]);

  return (
    <div className="profile-card">
      <div className="profile-avatar">🐰</div>
      <div className="profile-name">{who ? who.name : '퍼스트전산 IT'}</div>
      <div className="profile-role">{who ? who.department || '그룹웨어 로그인' : ready ? '로그인 전' : 'IT팀'}</div>
    </div>
  );
}
