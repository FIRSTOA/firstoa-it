'use client';

import { useCallback, useRef, useState } from 'react';
import { diagExternalAsGap, loadExternalAsGap } from '@/app/external-as/gapActions';
import type { GapCustomer, GapDiagReport } from '@/lib/externalAs/gap';

export type GapDiagState = { ok: true; report: GapDiagReport } | { ok: false; error: string } | null;

/**
 * 업체 없는 지역 읽기 — 탭을 처음 열 때 1번(start) · 🔄(reload) · [임대리스트 칸 점검](runDiag) 만. 폴링 없음.
 * 실패해도 마지막으로 읽은 목록은 그대로 둠(목록 탭에는 영향 없음).
 */
export function useExternalAsGap() {
  const [customers, setCustomers] = useState<GapCustomer[] | null>(null);
  const [readAt, setReadAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [diag, setDiag] = useState<GapDiagState>(null);
  const [diagBusy, setDiagBusy] = useState(false);
  const seq = useRef(0);
  const started = useRef(false);

  const load = useCallback(async () => {
    const my = ++seq.current;
    setLoading(true);
    try {
      const r = await loadExternalAsGap();
      if (my !== seq.current) return;
      if (r.ok) {
        setCustomers(r.customers);
        setReadAt(r.readAt);
        setError(null);
      } else {
        setError(r.error);
      }
    } catch {
      if (my !== seq.current) return;
      setError('임대리스트를 읽지 못했어요. 잠시 뒤 다시 읽어 주세요.');
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, []);

  /** 탭을 처음 열 때 한 번만 읽음(다시 부르면 아무것도 안 함) */
  const start = useCallback(() => {
    if (started.current) return;
    started.current = true;
    void load();
  }, [load]);

  const runDiag = useCallback(async () => {
    setDiagBusy(true);
    try {
      const r = await diagExternalAsGap();
      setDiag(r.ok ? { ok: true, report: r.report } : { ok: false, error: r.error });
    } catch {
      setDiag({ ok: false, error: '점검을 하지 못했어요. 잠시 뒤 다시 눌러 주세요.' });
    } finally {
      setDiagBusy(false);
    }
  }, []);

  return { customers, readAt, loading, error, diag, diagBusy, start, reload: load, runDiag };
}
