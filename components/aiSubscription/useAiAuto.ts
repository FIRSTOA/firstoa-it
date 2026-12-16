'use client';

/**
 * AI 구독 결제 — 자동 받기 상태 + 예상 글 읽기. 열 때 1번 + 다시 읽기 때만(폴링·setInterval 없음).
 * 한쪽이 실패해도 다른 쪽과 대시보드의 나머지는 그대로(예상 숫자는 화면이 영수증으로 바로 계산).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getAutoStatus } from '@/app/ai-subscription/autoActions';
import { loadAiOutlook } from '@/app/ai-subscription/outlookActions';
import { actionFailureMessage } from '@/components/stocktake/useStocktakeLocations';
import type { AiAutoStatus } from '@/lib/aiSubscription/autoTypes';
import type { AiOutlookMove, AiOutlookRow } from '@/lib/aiSubscription/outlookTypes';

export type AiAutoData = {
  /** 읽는 중(처음) */
  loading: boolean;
  refreshing: boolean;
  status: AiAutoStatus | null;
  /** 상태를 못 읽었을 때 화면에 보일 글('' = 정상) */
  statusError: string;
  /** 저장된 설명 글(없으면 null → 화면이 틀 문장) */
  latest: AiOutlookRow | null;
  moves: AiOutlookMove[];
  canRewrite: boolean;
  /** 설명 저장 표가 없음(순서표 54번 전) — 숫자는 그대로 보임 */
  outlookNoTable: boolean;
  reload: () => Promise<void>;
  reloadStatus: () => Promise<void>;
  /** [다시 쓰기] 결과를 바로 반영 */
  setLatest: (row: AiOutlookRow, canRewrite: boolean) => void;
};

export function useAiAuto(): AiAutoData {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState<AiAutoStatus | null>(null);
  const [statusError, setStatusError] = useState('');
  const [latest, setLatestState] = useState<AiOutlookRow | null>(null);
  const [moves, setMoves] = useState<AiOutlookMove[]>([]);
  const [canRewrite, setCanRewrite] = useState(false);
  const [outlookNoTable, setOutlookNoTable] = useState(false);
  const seq = useRef(0);

  const readStatus = useCallback(async (mine: number) => {
    try {
      const r = await getAutoStatus();
      if (mine !== seq.current) return;
      if (r.ok) {
        setStatus(r.status);
        setStatusError('');
      } else setStatusError(r.error);
    } catch (err) {
      if (mine !== seq.current) return;
      setStatusError(actionFailureMessage(err, '자동 받기 상태를 읽지 못했어요'));
    }
  }, []);

  const readOutlook = useCallback(async (mine: number) => {
    try {
      const r = await loadAiOutlook();
      if (mine !== seq.current) return;
      if (r.ok) {
        setLatestState(r.latest);
        setMoves(r.moves);
        setCanRewrite(r.canRewrite);
        setOutlookNoTable(false);
      } else {
        setLatestState(null);
        setMoves([]);
        setCanRewrite(false);
        setOutlookNoTable(r.code === 'no_table');
      }
    } catch {
      if (mine !== seq.current) return;
      // 설명 글을 못 읽어도 숫자는 보임 — 틀 문장으로
      setLatestState(null);
      setMoves([]);
      setCanRewrite(false);
    }
  }, []);

  const reload = useCallback(async () => {
    const mine = ++seq.current;
    setRefreshing(true);
    await Promise.all([readStatus(mine), readOutlook(mine)]);
    if (mine === seq.current) {
      setRefreshing(false);
      setLoading(false);
    }
  }, [readStatus, readOutlook]);

  const reloadStatus = useCallback(async () => {
    // 설명 글 읽기와 겹쳐도 서로 안 끊게 번호를 올리지 않음
    await readStatus(seq.current);
  }, [readStatus]);

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void reload();
  }, [reload]);

  const setLatest = useCallback((row: AiOutlookRow, can: boolean) => {
    setLatestState(row);
    setCanRewrite(can);
  }, []);

  return { loading, refreshing, status, statusError, latest, moves, canRewrite, outlookNoTable, reload, reloadStatus, setLatest };
}
