'use client';

import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { readWho } from '@/components/auth/WhoAmI';
import { NOTICE_BY_MAX } from '@/lib/notice/config';
import { readNoticeBy, rememberNoticeBy, subscribeNoticeBy } from './noticeBy';

/**
 * 쓰는 분 이름 — 로그인 안 했을 때만 보임(로그인했으면 서버가 로그인 이름을 남김). 이 브라우저에 기억.
 * 한 화면에 여러 개 있어도(맨 위 · 보내기 확인 창 · 예약 상자) 같은 값을 봄.
 */
export default function NoticeByField({ hint = '공지·보낸 기록에 남아요(이 기기에 기억)' }: { hint?: string }) {
  const id = useId();
  const by = useSyncExternalStore(subscribeNoticeBy, readNoticeBy, () => '');
  const [loggedIn, setLoggedIn] = useState(false);
  useEffect(() => setLoggedIn(readWho() !== null), []);
  if (loggedIn) return null;
  return (
    <div className="nt-by">
      <label htmlFor={id}>쓰는 분 이름</label>
      <input
        id={id}
        className="nt-input"
        type="text"
        value={by}
        maxLength={NOTICE_BY_MAX}
        placeholder="예: 홍길동"
        autoComplete="off"
        onChange={(e) => rememberNoticeBy(e.target.value)}
      />
      <span className="nt-hint">{hint}</span>
    </div>
  );
}
