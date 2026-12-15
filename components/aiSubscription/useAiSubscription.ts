'use client';

/**
 * AI 구독 결제 화면 데이터 — 열 때 1번 + [다시 읽기] 만(폴링·자동 새로 고침 없음). 설계 docs/tasks/2026-12-15-ai-subscription-mail.md §6 · §7.
 * 영수증(24개월 전 달부터) + 환율 + 올린 묶음을 같이 읽음. 저장·고치기 뒤에는 화면이 replaceRow·addRow·setFxResult 로 그 줄만 바꿔 끼움
 * (붙여넣기 저장 뒤는 줄이 많으므로 reload).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { listAiImportBatches, listAiReceipts } from '@/app/ai-subscription/actions';
import { actionFailureMessage } from '@/components/stocktake/useStocktakeLocations';
import { dashboardFrom } from '@/lib/aiSubscription/aggregate';
import type { AiActionFail, AiBatchRow, AiFx, AiFxRow, AiReceiptRow } from '@/lib/aiSubscription/types';

export type AiSubLoad = 'loading' | 'ready' | 'no_table' | 'login' | 'error';
export type AiSubData = {
  load: AiSubLoad;
  /** 화면에 그대로 보일 글(load 가 ready 여도 다시 읽기 실패면 여기에) */
  error: string;
  refreshing: boolean;
  rows: AiReceiptRow[];
  fx: AiFx;
  fxRows: AiFxRow[];
  batches: AiBatchRow[];
  today: string;
  reload: () => Promise<void>;
  replaceRow: (row: AiReceiptRow) => void;
  addRow: (row: AiReceiptRow) => void;
  setFxResult: (r: { fx: AiFx; fxRows: AiFxRow[] }) => void;
};

type Loaded = { rows: AiReceiptRow[]; fx: AiFx; fxRows: AiFxRow[]; batches: AiBatchRow[]; today: string };

/** 목록 차례 = 결제일 최근 것부터, 같은 날은 나중에 넣은 것부터(서버 listReceiptRows 와 같게) */
function byPaidOnDesc(a: AiReceiptRow, b: AiReceiptRow): number {
  if (a.paidOn !== b.paidOn) return a.paidOn < b.paidOn ? 1 : -1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

export function useAiSubscription(initialToday: string): AiSubData {
  const [data, setData] = useState<Loaded>({ rows: [], fx: { base: null, months: {} }, fxRows: [], batches: [], today: initialToday });
  const [load, setLoad] = useState<AiSubLoad>('loading');
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  /** 읽기 번호 — 늦게 온 옛 답이 새 답을 덮지 않게 */
  const seq = useRef(0);
  const todayRef = useRef(initialToday);
  /** 한 번이라도 읽었는지 — 읽은 뒤 다시 읽기에 실패하면 있던 숫자를 그대로 두고 error 만 */
  const everReady = useRef(false);

  const reload = useCallback(async () => {
    const mine = ++seq.current;
    setRefreshing(true);
    const failWith = (state: AiSubLoad, text: string) => {
      setError(text);
      // 로그인이 끊겼거나 표가 없으면 있던 숫자도 가림, 그 밖(잠깐 끊김)은 있던 숫자를 둠
      if (!everReady.current || state !== 'error') setLoad(state);
    };
    try {
      const [list, batches] = await Promise.all([listAiReceipts({ from: dashboardFrom(todayRef.current), to: null }), listAiImportBatches()]);
      if (mine !== seq.current) return;
      const bad: AiActionFail | null = !list.ok ? list : !batches.ok ? batches : null;
      if (bad || !list.ok || !batches.ok) {
        const code = bad?.code ?? 'error';
        failWith(code === 'no_table' ? 'no_table' : code === 'login_needed' ? 'login' : 'error', bad?.error ?? '읽지 못했어요 — 다시 읽어 주세요.');
        return;
      }
      todayRef.current = list.today;
      everReady.current = true;
      setData({ rows: list.rows, fx: list.fx, fxRows: list.fxRows, batches: batches.batches, today: list.today });
      setError('');
      setLoad('ready');
    } catch (err) {
      if (mine !== seq.current) return;
      failWith('error', actionFailureMessage(err, 'AI 구독 결제를 읽지 못했어요'));
    } finally {
      if (mine === seq.current) setRefreshing(false);
    }
  }, []);

  // 열 때 한 번만(개발 모드 StrictMode 가 두 번 불러도 한 번)
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void reload();
  }, [reload]);

  const replaceRow = useCallback((row: AiReceiptRow) => {
    setData((d) => ({ ...d, rows: d.rows.map((r) => (r.id === row.id ? row : r)).sort(byPaidOnDesc) }));
  }, []);
  const addRow = useCallback((row: AiReceiptRow) => {
    setData((d) => ({ ...d, rows: [row, ...d.rows.filter((r) => r.id !== row.id)].sort(byPaidOnDesc) }));
  }, []);
  const setFxResult = useCallback((r: { fx: AiFx; fxRows: AiFxRow[] }) => {
    setData((d) => ({ ...d, fx: r.fx, fxRows: r.fxRows }));
  }, []);

  return { load, error, refreshing, ...data, reload, replaceRow, addRow, setFxResult };
}
