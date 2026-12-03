'use client';

import { useMemo, useState } from 'react';
import InventoryReadWarning from '@/components/InventoryReadWarning';
import type { HistoryRow } from '@/lib/assetMovements';
import type { LiveWhatResult } from '@/lib/inventory/assetWhat';
import { useStreamedValue } from '@/lib/useStreamedValue';

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('ko-KR', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Seoul',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

const NO_FAILED: never[] = [];
const LIVE_TIP = '기록 당시 값이 없어 IT재고의 지금 값을 보여 줘요';

type Props = { rows: HistoryRow[]; liveWhat: Promise<LiveWhatResult> | null };

type Cells = { code: string; spec: string; model: string; live: boolean; waiting: boolean };

export default function AssetHistoryTable({ rows, liveWhat }: Props) {
  const [searchTerm, setSearchTerm] = useState('');
  const live = useStreamedValue<LiveWhatResult | null>(liveWhat, null);

  const visible = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((m) => m.assetNumber.toLowerCase().includes(term));
  }, [rows, searchTerm]);

  function cellsOf(m: HistoryRow): Cells {
    if (m.whatFrom !== 'none') {
      return { code: m.detailCode, spec: m.specLabel, model: m.model, live: false, waiting: false };
    }
    // 기록 당시 값이 없는 줄 — IT재고 지금 값으로(도착 전 '…', 못 찾으면 '-')
    if (!liveWhat) return { code: '', spec: '', model: '', live: false, waiting: false };
    if (!live) return { code: '', spec: '', model: '', live: false, waiting: true };
    const found = live.ok ? live.byAsset[m.assetNumber] : undefined;
    if (!found) return { code: '', spec: '', model: '', live: false, waiting: false };
    return { code: found.detailCode, spec: found.specLabel, model: found.model, live: true, waiting: false };
  }

  function whatText(c: Cells, kind: 'code' | 'spec'): React.ReactNode {
    if (c.waiting) return <span className="ah-dim">…</span>;
    const value = kind === 'code' ? c.code : c.spec;
    if (kind === 'code' && !c.code && c.model) {
      return (
        <span className="ah-dim" title={c.live ? LIVE_TIP : undefined}>
          {c.model}
        </span>
      );
    }
    if (!value) return '-';
    return c.live ? (
      <span className="ah-dim" title={LIVE_TIP}>
        {value}
        <span className="ah-live">지금 값</span>
      </span>
    ) : (
      value
    );
  }

  const warnFailed = live && live.ok ? live.failed : NO_FAILED;
  const liveError = live && !live.ok ? live.error : '';

  return (
    <div className="app">
      <div className="panel">
        <div className="search-row">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="자산번호로 검색"
          />
        </div>
      </div>

      {liveError && (
        <div className="ct-band warn" role="alert">
          <span>⚠️ IT재고의 지금 값을 못 읽었어요. 기록 당시 값이 없는 줄은 구분·사양이 비어 보일 수 있어요. ({liveError})</span>
        </div>
      )}
      {warnFailed.length > 0 && (
        <InventoryReadWarning failed={warnFailed} consequence="기록 당시 값이 없는 줄의 구분·사양이 모자랄 수 있어요." />
      )}

      <div className="panel" style={{ paddingTop: '6px' }}>
        {/* 핸드폰에선 카드(m-cards) — data-m 은 components/MobileTableCards.tsx 참고 */}
        <table className="m-cards ah-table">
          <thead>
            <tr>
              <th data-m="badge">품목</th>
              <th data-m="title">자산번호</th>
              <th data-m="inline">구분</th>
              <th data-m="inline">사양</th>
              <th data-m="sub">이동일시</th>
              <th data-m="full">위치 변경</th>
              <th data-m="full">상태 변화</th>
              <th>담당자</th>
              <th data-m="full">메모</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((m) => {
              const c = cellsOf(m);
              return (
                <tr key={m.id}>
                  <td>{m.category}</td>
                  <td>
                    <span className="asset-id">{m.assetNumber}</span>
                  </td>
                  <td>{whatText(c, 'code')}</td>
                  <td className="ah-spec">{whatText(c, 'spec')}</td>
                  <td style={{ fontSize: '12px', color: 'var(--ink-500)' }}>{formatDateTime(m.movedAt)}</td>
                  <td>
                    {m.fromLocation || m.toLocation
                      ? `${m.fromLocation || '(신규)'} → ${m.toLocation || '(없음)'}`
                      : '-'}
                  </td>
                  <td>
                    {m.fromStatus || m.toStatus ? `${m.fromStatus || '-'} → ${m.toStatus || '-'}` : '-'}
                  </td>
                  <td>{m.actor || '-'}</td>
                  <td>{m.memo || '-'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {visible.length === 0 && (
          <div className="empty-state">
            <div>🕘</div>
            <div>이력이 없어요. 자산을 등록·수정·삭제하면 여기에 자동으로 기록됩니다.</div>
          </div>
        )}
      </div>
    </div>
  );
}
