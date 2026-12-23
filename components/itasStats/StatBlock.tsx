'use client';

import { useState } from 'react';
import type { StatBlockData, StatRow } from './types';

export function pct(rate: number | null): string {
  return rate == null ? '-' : `${rate}%`;
}

/** 사람별·종류별 표 — 핸드폰에선 카드로 접힘 */
function RowTable({
  title,
  rows,
  nameHead,
  handlerLink,
  extra,
}: {
  title: string;
  rows: (StatRow & { openedOnly?: number })[];
  nameHead: string;
  handlerLink?: boolean;
  extra?: { head: string; value: (r: StatRow & { openedOnly?: number }) => string };
}) {
  return (
    <div className="ist-sub">
      <h4>{title}</h4>
      {rows.length === 0 ? (
        <p className="ist-empty">이 기간에는 건이 없어요.</p>
      ) : (
        <table className="ist-table m-cards">
          <thead>
            <tr>
              <th data-m="title">{nameHead}</th>
              <th data-m="inline">접수</th>
              <th data-m="inline">끝남</th>
              <th data-m="inline">남음</th>
              <th data-m="inline">완료율</th>
              {extra ? <th data-m="inline">{extra.head}</th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>
                  {handlerLink ? (
                    <a href={`/itas?handler=${encodeURIComponent(r.label)}`}>{r.label}</a>
                  ) : (
                    r.label
                  )}
                </td>
                <td>{r.total}</td>
                <td>{r.done}</td>
                <td>{r.open}</td>
                <td>{pct(r.rate)}</td>
                {extra ? <td>{extra.value(r)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Chips({ rows }: { rows: StatRow[] }) {
  return (
    <span className="ist-pills">
      {rows.map((r) => (
        <span key={r.key} className="ist-pill">
          {r.label} <b>{r.total}</b>
        </span>
      ))}
    </span>
  );
}

export default function StatBlock({
  data,
  icon,
  sub,
  defaultOpen = true,
}: {
  data: StatBlockData;
  icon: string;
  /** 제목 옆 작은 글씨 (지난주 41건 · 완료율 88%) */
  sub?: string;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [vendorsOpen, setVendorsOpen] = useState(false);
  const a = data.all;
  const noneAtAll = data.received === 0;
  const countOnly = data.received - a.total;

  return (
    <section className="ist-block">
      <button type="button" className="ist-block-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="ist-block-title">
          {icon} {data.label}
        </span>
        {sub ? <span className="ist-block-sub">{sub}</span> : null}
        <span className="ist-caret">{open ? '▴' : '▾'}</span>
      </button>

      {open ? (
        <div className="ist-block-body">
          <div className="ist-cards">
            <div className="ist-card">
              <span>접수</span>
              <b>{data.received}</b>
              {countOnly > 0 ? <small>그중 처리 대상 {a.total}건</small> : <small>IT 탭 + 원격 탭만</small>}
            </div>
            <div className="ist-card ist-good">
              <span>끝남</span>
              <b>{a.done}</b>
            </div>
            <div className={`ist-card${a.open > 0 ? ' ist-warn' : ''}`}>
              <span>남은 건</span>
              <b>{a.open}</b>
            </div>
            <div className="ist-card">
              <span>완료율</span>
              <b>{pct(a.rate)}</b>
              <small>접수한 달 기준</small>
            </div>
          </div>

          {noneAtAll ? <p className="ist-empty">이 기간에 들어온 접수가 없어요.</p> : null}

          <div className="ist-line">
            <span className="ist-line-label">종류</span>
            <Chips rows={data.byKind} />
          </div>
          <div className="ist-line">
            <span className="ist-line-label">유입</span>
            <Chips rows={data.byRoute} />
          </div>

          <div className="ist-top">
            <button
              type="button"
              className="ist-top-btn"
              aria-expanded={vendorsOpen}
              onClick={() => setVendorsOpen((o) => !o)}
            >
              ⭐ 주요 업체 (S·SS·V·VV) <b>{data.top.total}건</b>
              {data.top.total > 0 ? <span className="ist-muted"> · 끝 {data.top.done}</span> : null}
              <span className="ist-caret">{vendorsOpen ? '▴' : '▾'}</span>
            </button>
            {vendorsOpen ? (
              data.top.vendors.length === 0 ? (
                <p className="ist-empty">이 기간에 주요 업체 접수는 없어요.</p>
              ) : (
                <>
                  <table className="ist-table m-cards">
                    <thead>
                      <tr>
                        <th data-m="title">업체</th>
                        <th data-m="badge">등급</th>
                        <th data-m="inline">접수</th>
                        <th data-m="inline">끝남</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.top.vendors.map((v) => (
                        <tr key={`${v.vendor}|${v.grade}`}>
                          <td>{v.vendor || '(업체명 없음)'}</td>
                          <td>{v.grade}</td>
                          <td>{v.total}</td>
                          <td>{v.done}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {data.top.more > 0 ? <p className="ist-muted">{data.top.more}곳 더 있어요.</p> : null}
                </>
              )
            ) : null}
          </div>

          <div className="ist-two">
            <RowTable title="🙋 접수자별" rows={data.byAuthor} nameHead="접수자" />
            <RowTable
              title="🧑‍🔧 IT 처리자별"
              rows={data.byHandler}
              nameHead="처리자"
              handlerLink
              extra={{ head: '열어만 본 건', value: (r) => String(r.openedOnly ?? 0) }}
            />
          </div>
          <p className="ist-muted">
            아직 아무도 안 맡은 건 <b>{data.noWork}</b>건. 접수를 열어 보기만 해도 처리자가 저절로 채워져요 — 그런 건은
            실적에 안 넣고 &apos;열어만 본 건&apos;으로 따로 셌어요.
          </p>
        </div>
      ) : null}
    </section>
  );
}
