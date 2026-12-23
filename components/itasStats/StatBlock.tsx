'use client';

import { useState } from 'react';
import type { StatBlockData, StatRow } from './types';
import { C_MAIN, C_REST, C_SECOND, HBars, Legend, Panel, type BarRow } from './Bars';

export function pct(rate: number | null): string {
  return rate == null ? '-' : `${rate}%`;
}

/**
 * 회색으로 칠할 줄 = **열쇠**로만 판정(글자로 보지 말 것 — `kindLabel`·`routeLabel` 글자를 바꾸면 색이 조용히 어긋남).
 * 열쇠는 `lib/itas/stats.ts` 의 `ITAS_KINDS`(as·remote·countOnly·ledger·unknown)·`ITAS_ROUTES`(phone·kakao·other·none).
 */
const GREY_KEYS = new Set(['countOnly', 'ledger', 'unknown', 'other', 'none']);

/** 종류·유입 막대 — AS=indigo · 원격=amber · 나머지=회색(이름 글자 같이) */
function kindRows(rows: StatRow[], byKey: boolean): BarRow[] {
  return rows.map((r) => {
    let color = C_MAIN;
    if (byKey) color = r.key === 'as' ? C_MAIN : r.key === 'remote' ? C_SECOND : C_REST;
    else if (GREY_KEYS.has(r.key)) color = C_REST;
    return {
      key: r.key,
      label: r.label,
      total: r.total,
      segs: [{ value: r.total, color, name: r.label }],
      tip: `${r.label} ${r.total}건 (끝남 ${r.done} · 남음 ${r.open})`,
    };
  });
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

  const authorRows: BarRow[] = data.byAuthor
    .filter((r) => r.total > 0)
    .map((r) => ({
      key: r.key,
      label: r.label,
      total: r.total,
      segs: [{ value: r.total, color: C_MAIN, name: '접수' }],
    }));
  // 처리한 사람 기준 — 끝남 많은 순(서버는 맡음 순이라 화면에서 다시 정렬)
  const handlerRows: BarRow[] = [...data.byHandler]
    .sort((x, y) => (y.done !== x.done ? y.done - x.done : y.total !== x.total ? y.total - x.total : x.label.localeCompare(y.label, 'ko')))
    .map((r) => ({
      key: r.key,
      label: r.label,
      href: `/itas?handler=${encodeURIComponent(r.label)}`,
      total: r.done,
      segs: [{ value: r.done, color: C_MAIN, name: '끝남' }],
      note: `맡음 ${r.total} · 남음 ${r.open}${r.openedOnly > 0 ? ` · 열어만 ${r.openedOnly}` : ''}`,
      tip: `${r.label} 끝남 ${r.done} · 맡음 ${r.total} · 남음 ${r.open} · 열어만 본 건 ${r.openedOnly}`,
    }));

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

          <div className="ist-two">
            <Panel title="종류별 접수 건수">
              <Legend
                items={[
                  { name: 'AS', color: C_MAIN },
                  { name: '원격', color: C_SECOND },
                  { name: '그 밖(접수만·모름 등)', color: C_REST },
                ]}
              />
              <HBars rows={kindRows(data.byKind, true)} emptyText="이 기간에는 건이 없어요." />
            </Panel>
            <Panel title="유입 경로별 접수 건수">
              <HBars rows={kindRows(data.byRoute, false)} emptyText="이 기간에는 건이 없어요." />
            </Panel>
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
            <Panel title="🙋 접수한 사람별 접수 건수">
              <HBars rows={authorRows} emptyText="이 기간에는 접수가 없어요." />
            </Panel>
            <Panel title="🧑‍🔧 처리한 사람별 끝낸 건수">
              <HBars rows={handlerRows} emptyText="이 기간에는 처리한 사람이 없어요." />
              {handlerRows.length > 0 && handlerRows.every((r) => r.total === 0) ? (
                <p className="ist-empty">아직 끝낸 건이 없어요.</p>
              ) : null}
            </Panel>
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
