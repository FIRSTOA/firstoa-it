'use client';

import { useEffect, useState } from 'react';
import { AI_BY_MAX } from '@/lib/aiSubscription/types';
import { rememberBy, typedBy } from './aiSubShared';

/** 쓰는 분 이름 — 로그인 안 했을 때만 보임. 이 브라우저에 기억, 저장·고치기 때 기록에 남음(안 적어도 저장은 됨) */
export default function ByField() {
  const [by, setBy] = useState('');
  useEffect(() => setBy(typedBy()), []);
  return (
    <label className="ais-by">
      <span>쓰는 분 이름</span>
      <input
        type="text"
        value={by}
        maxLength={AI_BY_MAX}
        placeholder="예: 홍길동"
        autoComplete="off"
        title="저장·고치기 기록에 남는 이름이에요(이 브라우저에 기억)"
        onChange={(e) => {
          setBy(e.target.value);
          rememberBy(e.target.value);
        }}
      />
    </label>
  );
}
