'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { loadExternalAs } from '@/app/external-as/actions';
import { EXTERNAL_AS_POLL_MS } from '@/lib/externalAs/config';
import type { ExternalAsRow } from '@/lib/externalAs/types';
import { useAttentivePolling } from '@/lib/useAttentivePolling';

/** 외부AS이관 목록 읽기 — 열 때 1번 · 🔄 · 5분 자동(손대는 동안만). 실패해도 마지막으로 읽은 목록은 그대로 둠 */
export function useExternalAs() {
  const [rows, setRows] = useState<ExternalAsRow[] | null>(null);
  const [readAt, setReadAt] = useState<string | null>(null);
  const [badRows, setBadRows] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const lastRunAt = useRef(0);

  const load = useCallback(async () => {
    const my = ++seq.current;
    lastRunAt.current = Date.now();
    setLoading(true);
    try {
      const r = await loadExternalAs();
      if (my !== seq.current) return;
      if (r.ok) {
        setRows(r.rows);
        setReadAt(r.readAt);
        setBadRows(r.badRows);
        setError(null);
      } else {
        setError(r.error);
      }
    } catch {
      if (my !== seq.current) return;
      setError('목록을 읽지 못했어요. 잠시 뒤 다시 읽어 주세요.');
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const { paused } = useAttentivePolling(() => void load(), EXTERNAL_AS_POLL_MS, { lastRunAt: () => lastRunAt.current });

  return { rows, readAt, badRows, loading, error, paused, reload: load };
}
