'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import type { StockFreshnessView } from '@/lib/inventory/freshness';
import { useStreamedValue } from '@/lib/useStreamedValue';

/**
 * "이 재고 숫자는 언제 것인가" 한 줄 띠 — **앱 DB(담아 둔 사본)를 읽은 화면에만** 뜹니다(②단계).
 * 구글시트에서 바로 읽은 화면은 `view = null` 이라 **아무것도 안 그립니다**(지금 화면 그대로).
 *
 * 글자·색은 **서버가 미리 만들어** 넘깁니다(lib/inventory/freshness.ts `stockFreshnessView`) —
 * 브라우저가 시계로 다시 세지 않아 되돌아 그릴 때 글자가 달라지지 않습니다.
 * `view` 는 값 그대로 또는 Promise(판매 리스트처럼 재고를 기다리지 않고 먼저 그리는 화면 — 도착하면 채움).
 *
 * 띠·단추 모양은 기존 `.ct-band`(muted·warn·bad) 를 그대로 씁니다 — **새 CSS 없음**(app/globals.css 안 건드림).
 * [다시 읽기] = router.refresh(서버가 한 번 더 읽음) — 홈 화면 앱(주소창 없음)에서도 누를 수 있게.
 */
export default function StockFreshnessBand({
  view: source,
  className,
}: {
  view: Promise<StockFreshnessView | null> | StockFreshnessView | null;
  /** 화면 틀에 맞춘 여백이 필요할 때(예: .app 바깥 띠) */
  className?: string;
}) {
  const view = useStreamedValue<StockFreshnessView | null>(source, null);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  if (!view) return null;
  return (
    <div className={`ct-band ${view.tone}${className ? ` ${className}` : ''}`} role={view.tone === 'bad' ? 'alert' : undefined}>
      <span>{view.text}</span>
      <button type="button" className="btn" disabled={pending} onClick={() => startTransition(() => router.refresh())}>
        {pending ? '읽는 중…' : '🔄 지금 다시 읽기'}
      </button>
    </div>
  );
}
