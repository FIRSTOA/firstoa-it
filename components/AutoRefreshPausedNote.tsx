'use client';

import { useEffect, useState } from 'react';
import { ATTENTION_IDLE_MS } from '@/lib/useAttentivePolling';

/** 다시 시작한 뒤 띠를 남겨 두는 시간 — 누르는 순간 띠가 사라지면 손가락 아래 화면이 밀려 다른 단추가 눌릴 수 있어서 */
const HIDE_DELAY_MS = 1500;

/** 손대지 않아 자동 새로 고침을 멈췄을 때 화면 위 작은 띠(lib/useAttentivePolling 의 paused). 화면 어디든 누르면 다시 시작 */
export default function AutoRefreshPausedNote({ paused }: { paused: boolean }) {
  const [show, setShow] = useState(paused);
  useEffect(() => {
    if (paused) {
      setShow(true);
      return;
    }
    const t = window.setTimeout(() => setShow(false), HIDE_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [paused]);
  if (!show) return null;
  return (
    <div className="ct-band muted" role="status">
      <span>⏸ {Math.round(ATTENTION_IDLE_MS / 60_000)}분 동안 손대지 않아 자동 새로 고침을 멈췄어요 — 화면을 누르면 다시 시작해요.</span>
    </div>
  );
}
