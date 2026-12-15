'use client';

import { Fragment, useEffect, useState } from 'react';
import type { GapCustomer } from '@/lib/externalAs/gap';
import type { ProvinceOrUnknown } from '@/lib/externalAs/region';

const FIRST = 120;
const STEP = 120;

/** IT 거래처 목록. 앞 120줄 먼저 + [더 보기]. 줄을 펼치면 현장별 대수·참고 글 */
export default function GapCustomerTable({
  customers,
  vendorsReady,
  onShowVendors,
  scope = '',
}: {
  customers: GapCustomer[];
  vendorsReady: boolean;
  onShowVendors?: (p: ProvinceOrUnknown) => void;
  /** 지금 거른 지역 글(예 '강원' · '강원 강릉') — 비면 안 보임 */
  scope?: string;
}) {
  const [limit, setLimit] = useState(FIRST);
  const [open, setOpen] = useState<Set<string>>(() => new Set());

  // 거름이 바뀌어 목록이 새로 만들어지면 처음 120줄로
  useEffect(() => {
    setLimit(FIRST);
  }, [customers]);

  if (customers.length === 0) {
    return (
      <div className="panel xa-panel">
        <div className="empty-state">
          <div>📭</div>
          <div>이 조건에 맞는 IT 거래처가 없어요</div>
        </div>
      </div>
    );
  }

  const shown = customers.slice(0, limit);
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <>
      <div className="count-row xa-count">
        <span>
          {scope ? <strong className="xg-scope">{scope}</strong> : null}
          거래처 {customers.length}곳{customers.length > shown.length ? ` · ${shown.length}곳 먼저 보여 줘요` : ''}
        </span>
      </div>
      <div className="panel xa-panel xg-panel">
        <table className="m-cards xg-table xg-customers">
          <colgroup>
            <col style={{ width: '26%' }} />
            <col style={{ width: '9%' }} />
            <col style={{ width: '18%' }} />
            <col style={{ width: '21%' }} />
            <col style={{ width: '14%' }} />
            <col style={{ width: '12%' }} />
          </colgroup>
          <thead>
            <tr>
              <th data-m="title">거래처</th>
              <th data-m="badge">시·도</th>
              <th data-m="inline" data-label="시·군">시·군</th>
              <th data-m="sub">데스크탑·노트북·모니터</th>
              <th data-m="full">담당지역</th>
              <th data-m="actions">상세</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((c) => {
              const isOpen = open.has(c.key);
              return (
                <Fragment key={c.key}>
                  <tr className={`xg-row xg-cust${isOpen ? ' is-open' : ''}`}>
                    <td>
                      <span className="xg-name">{c.name}</span>
                    </td>
                    <td>{c.province}</td>
                    <td>{c.cities.length > 0 ? c.cities.join(' · ') : '-'}</td>
                    <td className="xg-sub">
                      데 {c.desktop} · 노 {c.laptop} · 모 {c.monitor}
                    </td>
                    <td>{c.manager.trim() || '-'}</td>
                    <td className="xg-act-cell">
                      <button
                        type="button"
                        className="btn btn-ghost xg-toggle"
                        aria-expanded={isOpen}
                        onClick={() => toggle(c.key)}
                      >
                        {isOpen ? '▴ 접기' : '▾ 펼치기'}
                      </button>
                    </td>
                  </tr>
                  {isOpen ? (
                    <tr className="xg-detail">
                      <td colSpan={6}>
                        <div className="xg-detail-grid">
                          <div>
                            <div className="xg-detail-title">현장별 IT 기기</div>
                            {c.sites.length > 0 ? (
                              <ul className="xg-sites">
                                {c.sites.map((s, i) => (
                                  <li key={`${s.name}-${i}`}>
                                    <span className="xg-site-name">{s.name || '(현장 이름 없음)'}</span>
                                    <span className="xg-site-n">{s.count}대</span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <div className="xg-sub">현장 정보가 없어요</div>
                            )}
                          </div>
                          <div>
                            <div className="xg-detail-title">시·군</div>
                            <div>{c.cities.length > 0 ? c.cities.join(', ') : '못 읽었어요'}</div>
                            {c.notes.length > 0 ? (
                              <>
                                <div className="xg-detail-title xg-gap-top">임대리스트 참고 글(위탁/유지보수)</div>
                                <ul className="xg-notes">
                                  {c.notes.map((n, i) => (
                                    <li key={i}>{n}</li>
                                  ))}
                                </ul>
                              </>
                            ) : null}
                          </div>
                        </div>
                        {vendorsReady && onShowVendors ? (
                          <div className="xg-detail-actions">
                            <button type="button" className="btn btn-ghost xg-go" onClick={() => onShowVendors(c.province)}>
                              이 시·도 업체 보기 →
                            </button>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {customers.length > shown.length ? (
        <div className="xg-more">
          <button type="button" className="btn btn-ghost" onClick={() => setLimit((n) => n + STEP)}>
            더 보기 ({customers.length - shown.length}곳 남음)
          </button>
        </div>
      ) : null}
    </>
  );
}
