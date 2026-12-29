'use client';

/**
 * ITAS 통계 — 화면과 서버 액션을 잇는 얇은 껍데기. 설계 docs/tasks/2026-12-23-itas-stats.md §5·§9 ⑤.
 * 그리는 일은 전부 components/itasStats/ItasStatsScreen.tsx 가 함(이 파일엔 모양 코드 없음).
 *
 * 읽는 때 = **열 때 1번 + 🔄 + 접은 '기간을 직접 골라 보기'를 쓸 때만 1번 더** — 폴링·setInterval 금지(D4).
 * 쓰기 0 · revalidatePath 0.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import ItasStatsScreen from '@/components/itasStats/ItasStatsScreen';
import type { CsRemoteOneViewData, CsRemoteViewData, ItasStatsViewData, RangeUnit, StatBlockData } from '@/components/itasStats/types';
import { getItasStats, getItasStatsFlow } from './actions';

export default function ItasStatsClient() {
  const [view, setView] = useState<ItasStatsViewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [custom, setCustom] = useState<StatBlockData | null>(null);
  const [rangeBusy, setRangeBusy] = useState(false);
  // 📡 원격 담당자별 표만 FIRSTOA CS 통계 창구 값 — 못 읽으면 null + 까닭 한 줄(표는 우리 DB 값으로 그려짐)
  const [cs, setCs] = useState<CsRemoteViewData | null>(null);
  const [csError, setCsError] = useState('');
  const [csCustom, setCsCustom] = useState<CsRemoteOneViewData | null>(null);
  const [csCustomError, setCsCustomError] = useState('');
  // 열 때 두 번 부르지 않게(StrictMode 는 effect 를 두 번 돌림)
  const started = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const r = await getItasStats();
      if (r.stats.ok) {
        setView(r.stats.view);
      } else {
        setView(null);
        setError(r.stats.error);
      }
      // 창구를 못 읽어도 화면은 그대로 — 그 표만 우리 DB 값으로 그리고 까닭을 한 줄 적음
      if (r.cs.ok) {
        setCs(r.cs.view);
        setCsError('');
      } else {
        setCs(null);
        setCsError(r.cs.error);
      }
    } catch {
      setView(null);
      setCs(null);
      setCsError('');
      setError('통계를 읽지 못했어요. 잠시 뒤 🔄 를 눌러 주세요.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void load();
  }, [load]);

  const pickRange = useCallback(async (from: string, to: string, unit: RangeUnit) => {
    setRangeBusy(true);
    try {
      const r = await getItasStatsFlow(from, to, unit);
      if (r.flow.ok) setCustom(r.flow.block);
      else {
        setCustom(null);
        setError(r.flow.error);
      }
      if (r.cs.ok) {
        setCsCustom(r.cs.view);
        setCsCustomError('');
      } else {
        setCsCustom(null);
        setCsCustomError(r.cs.error);
      }
    } catch {
      setCustom(null);
      setCsCustom(null);
      setCsCustomError('');
      setError('그 기간을 읽지 못했어요.');
    } finally {
      setRangeBusy(false);
    }
  }, []);

  return (
    <ItasStatsScreen
      view={view}
      loading={loading}
      error={error}
      onRefresh={() => void load()}
      onPickRange={(f, t, u) => void pickRange(f, t, u)}
      rangeBusy={rangeBusy}
      custom={custom}
      cs={cs}
      csError={csError}
      csCustom={csCustom}
      csCustomError={csCustomError}
    />
  );
}
