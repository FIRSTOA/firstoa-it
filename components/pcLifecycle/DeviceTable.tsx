'use client';

import Link from 'next/link';
import { useState } from 'react';
import { genLabel } from '@/lib/pcLifecycle/gens';
import type { PcRow } from '@/lib/pcLifecycle/types';
import { STATUS_GROUP_LABEL, ageText, startSourceText } from '@/lib/pcLifecycle/view';

const PAGE = 100;

/**
 * 기기 목록 표(PC: 폭에 맞춤 table-layout fixed · 핸드폰: m-cards 카드). 자산번호 → 자산 이력 화면 링크(상세 화면 새로 안 만듦).
 * showClient = 거래처 칸(교체 검토 목록에서만), extra = 오른쪽 끝 글 칸(교체 이유·확인 이유). 100대씩 이어 보기.
 */
export default function DeviceTable({
  rows,
  showClient = false,
  extraLabel,
  extraOf,
  empty = '해당하는 기기가 없어요.',
}: {
  rows: readonly PcRow[];
  showClient?: boolean;
  extraLabel?: string;
  extraOf?: (r: PcRow) => string;
  empty?: string;
}) {
  const [shown, setShown] = useState(PAGE);
  if (rows.length === 0) return <div className="pcl-empty">{empty}</div>;
  const list = rows.slice(0, shown);
  const left = rows.length - list.length;
  const hasExtra = Boolean(extraLabel && extraOf);
  return (
    <div className="pcl-devwrap">
      <table className={`pcl-dev m-cards${showClient ? ' with-client' : ''}${hasExtra ? ' with-extra' : ''}`}>
        <colgroup>
          <col className="pcl-c-id" />
          <col className="pcl-c-cat" />
          <col className="pcl-c-gen" />
          <col className="pcl-c-st" />
          <col className="pcl-c-age" />
          <col className="pcl-c-start" />
          {showClient ? <col className="pcl-c-client" /> : null}
          <col />
          {hasExtra ? <col className="pcl-c-extra" /> : null}
        </colgroup>
        <thead>
          <tr>
            <th data-m="title">자산번호</th>
            <th data-m="inline">품목</th>
            <th data-m="badge">세대</th>
            <th>상태</th>
            <th>사용 기간</th>
            <th>시작일</th>
            {showClient ? <th data-m="full">거래처</th> : null}
            <th data-m="sub">모델</th>
            {hasExtra ? <th data-m="full">{extraLabel}</th> : null}
          </tr>
        </thead>
        <tbody>
          {list.map((r, i) => (
            <tr key={`${r.assetId}-${i}`}>
              <td>
                <Link className="pcl-id" href={`/asset-history?q=${encodeURIComponent(r.assetId)}`}>
                  {r.assetId}
                </Link>
              </td>
              <td>{r.category}</td>
              <td>
                <span className={`pcl-gen${r.genKey ? '' : ' unknown'}`}>{genLabel(r.genKey)}</span>
              </td>
              <td>
                {STATUS_GROUP_LABEL[r.statusGroup]}
                {r.status !== STATUS_GROUP_LABEL[r.statusGroup] ? <span className="pcl-sub"> {r.status}</span> : null}
                {r.recovered ? <span className="pcl-tag">회수 뒤 대기</span> : null}
              </td>
              <td>{ageText(r.ageMonths) || '-'}</td>
              <td>
                {r.startDate ? (
                  <>
                    {r.startDate}
                    <span className="pcl-sub pcl-block">{startSourceText(r.startSource)}</span>
                  </>
                ) : (
                  '-'
                )}
              </td>
              {showClient ? <td>{r.clientName || '-'}</td> : null}
              <td className="pcl-model">{[r.brand, r.model].filter(Boolean).join(' ') || '-'}</td>
              {hasExtra && extraOf ? <td className="pcl-extra">{extraOf(r) || '-'}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
      {left > 0 ? (
        <div className="pcl-more">
          <button type="button" className="btn btn-ghost" onClick={() => setShown((n) => n + PAGE)}>
            ＋ {Math.min(PAGE, left)}대 더 보기 (남은 {left}대)
          </button>
        </div>
      ) : null}
    </div>
  );
}
