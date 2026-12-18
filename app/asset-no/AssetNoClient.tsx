'use client';

/**
 * 자산기번 발번 — 화면(components/assetNo)과 서버 액션(./actions)을 잇는 곳.
 *
 * 지킬 것
 *  - 값 읽기는 **열 때 1번 + 🔄 만**(설계 §5) — `setInterval`·폴링을 넣지 말 것.
 *  - 액션은 그대로 넘기기만 합니다(여기서 계산하지 않음 — 계산은 lib/assetNo 순수 함수 한 곳).
 */
import { useCallback, useEffect, useState } from 'react';
import AssetNoPage from '@/components/assetNo/AssetNoPage';
import type { AssetNoIssueRow, AssetNoSeriesRow } from '@/components/assetNo/types';
import {
  adjustLastNo,
  confirmAssetNoKakao,
  issueAssetNoAction,
  listAssetNoPage,
  resendAssetNoKakao,
  saveSeries,
} from './actions';

type Loaded = {
  series: AssetNoSeriesRow[];
  issues: AssetNoIssueRow[];
  kakaoEnabled: boolean;
  loadError: string;
  noTable: boolean;
};

const EMPTY: Loaded = { series: [], issues: [], kakaoEnabled: false, loadError: '', noTable: false };

export default function AssetNoClient() {
  const [data, setData] = useState<Loaded>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [reloading, setReloading] = useState(false);

  const load = useCallback(async (first: boolean) => {
    if (first) setLoading(true);
    else setReloading(true);
    try {
      const res = await listAssetNoPage();
      if (res.ok) {
        setData({
          series: res.series,
          issues: res.issues,
          kakaoEnabled: res.kakaoEnabled,
          loadError: '',
          noTable: false,
        });
      } else {
        // 실패해도 앞서 읽은 목록은 그대로 두고 띠만 보여 줍니다.
        setData((prev) => ({
          ...prev,
          kakaoEnabled: res.kakaoEnabled,
          loadError: res.message,
          noTable: res.noTable,
        }));
      }
    } catch {
      setData((prev) => ({ ...prev, loadError: '목록을 읽지 못했어요 — 🔄 다시 읽기를 눌러 주세요.' }));
    } finally {
      setLoading(false);
      setReloading(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  return (
    <AssetNoPage
      series={data.series}
      issues={data.issues}
      loading={loading}
      loadError={data.loadError}
      noTable={data.noTable}
      kakaoEnabled={data.kakaoEnabled}
      reloading={reloading}
      onReload={() => void load(false)}
      onIssue={issueAssetNoAction}
      onSaveSeries={saveSeries}
      onAdjust={adjustLastNo}
      onResendKakao={resendAssetNoKakao}
      onConfirmKakao={confirmAssetNoKakao}
    />
  );
}
