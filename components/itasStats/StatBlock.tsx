'use client';

import { useState } from 'react';
import type { HandlerRow, PersonRow, StatBlockData } from './types';
import { C_MAIN, C_REST, C_SECOND, Legend, Panel, VBars, niceTop, type BarRow } from './Bars';

export function pct(rate: number | null): string {
  return rate == null ? '-' : `${rate}%`;
}

/** 세로 막대에 그릴 사람 수 — 넘으면 나머지는 "그 밖 n명" 한 칸(라벨이 겹치지 않게) */
const MAX_PEOPLE = 10;

const TOP_NAME = 'S급 이상';
const REST_NAME = '그 밖';

/** 막대 하나 = 전체, 아래 조각 = S급(전체에 포함된 일부), 위 조각 = 나머지(전체 − S급, 음수면 0) */
function stacked(total: number, top: number, topColor: string): { value: number; color: string; name: string }[] {
  const t = Math.min(Math.max(top, 0), total);
  return [
    { value: t, color: topColor, name: TOP_NAME },
    { value: Math.max(total - t, 0), color: C_REST, name: REST_NAME },
  ];
}

/** 10명 넘으면 나머지는 "그 밖 n명" 한 칸 — 조각(S급/나머지)도 각각 합산 */
function withOthers(rows: BarRow[]): BarRow[] {
  if (rows.length <= MAX_PEOPLE) return rows;
  const shown = rows.slice(0, MAX_PEOPLE - 1);
  const rest = rows.slice(MAX_PEOPLE - 1);
  const sum = rest.reduce((n, r) => n + r.total, 0);
  const segs = rest[0].segs.map((s, i) => ({
    ...s,
    value: rest.reduce((n, r) => n + (r.segs[i]?.value ?? 0), 0),
  }));
  const topSum = segs[0]?.value ?? 0;
  return [
    ...shown,
    {
      key: '__others',
      label: `그 밖 ${rest.length}명`,
      total: sum,
      segs,
      tip: `그 밖 ${rest.length}명 합쳐 ${sum}건 (S급 이상 ${topSum})`,
    },
  ];
}

function authorBars(rows: PersonRow[]): BarRow[] {
  return withOthers(
    rows
      .filter((r) => r.total > 0)
      .map((r) => ({
        key: r.key,
        label: r.label,
        total: r.total,
        segs: stacked(r.total, r.top, C_MAIN),
        tip: `${r.label} 접수 ${r.total}건 (S급 이상 ${Math.min(r.top, r.total)})`,
      })),
  );
}

/** 처리한 사람 기준 — 끝남 많은 순(서버는 맡음 순이라 화면에서 다시 정렬). 끝낸 건이 없는 사람은 뺌. 맡음·남음·열어만은 올림 상자·작은 글씨 */
function handlerBars(rows: HandlerRow[], topColor: string): BarRow[] {
  return withOthers(
    [...rows]
      .filter((r) => r.done > 0)
      .sort((x, y) => (y.done !== x.done ? y.done - x.done : y.total !== x.total ? y.total - x.total : x.label.localeCompare(y.label, 'ko')))
      .map((r) => ({
        key: r.key,
        label: r.label,
        href: `/itas?handler=${encodeURIComponent(r.label)}`,
        total: r.done,
        segs: stacked(r.done, r.top, topColor),
        note: `맡음 ${r.total} · 남음 ${r.open}${r.openedOnly > 0 ? ` · 열어만 ${r.openedOnly}` : ''}`,
        tip: `${r.label} 끝남 ${r.done} (S급 이상 ${Math.min(r.top, r.done)}) · 맡음 ${r.total} · 남음 ${r.open} · 열어만 본 건 ${r.openedOnly}`,
      })),
  );
}

function legendOf(color: string) {
  return [
    { name: 'S급 이상(S·SS·V·VV)', color },
    { name: REST_NAME, color: C_REST },
  ];
}

/**
 * 접수자 그래프(전체 폭) + 처리 그래프 둘(IT(AS) · 원격, 나란히). 모두 S급을 아래에 쌓음.
 * 처리 두 그래프 세로 축 최댓값은 같게 — 다만 한쪽이 다른 쪽의 1/4 도 안 되면 작은 쪽이 안 보이므로 각자 눈금.
 */
function PeopleCharts({ data }: { data: StatBlockData }) {
  const a = authorBars(data.byAuthor);
  const as = handlerBars(data.byHandlerKind.as, C_MAIN);
  const rm = handlerBars(data.byHandlerKind.remote, C_SECOND);
  const ma = Math.max(0, ...as.map((r) => r.total));
  const mr = Math.max(0, ...rm.map((r) => r.total));
  const big = Math.max(ma, mr);
  const same = Math.min(ma, mr) * 4 >= big;
  const shared = same && big > 0 ? niceTop(big) : undefined;
  // 두 그래프에 안 드는 끝낸 건 = 종류가 ledger(누적 시트만)·unknown(모름 — 배포 90일 전 옛 줄)인 것.
  // 실측(2026-12-23 이번 달): 전체 129 중 50 이 빠짐(모름 49·누적 1) → 한 줄로 알려 주지 않으면 "그래프가 왜 적지" 가 됨.
  const doneAll = data.byHandler.reduce((n, r) => n + r.done, 0);
  const doneKind = [...data.byHandlerKind.as, ...data.byHandlerKind.remote].reduce((n, r) => n + r.done, 0);
  const offKind = Math.max(0, doneAll - doneKind);
  return (
    <div className="ist-stack">
      <Panel title="👥 접수한 사람별 접수 건수">
        <Legend items={legendOf(C_MAIN)} />
        <VBars rows={a} names mobileFirstNewest={false} emptyText="이 기간에는 접수가 없어요." />
      </Panel>
      {offKind > 0 ? (
        <p className="ist-kindnote">
          끝낸 {doneAll}건 가운데 <b>{offKind}건</b>은 AS·원격 어느 쪽인지 몰라 아래 두 그래프에 안 들어가요(대부분 종류를 담기 전의 옛 접수예요 — 시간이 지나면 줄어들어요).
        </p>
      ) : null}
      <div className="ist-cmp">
        <Panel title="🛠 IT(AS) 처리 건수">
          <Legend items={legendOf(C_MAIN)} />
          <VBars rows={as} names axisTop={shared} mobileFirstNewest={false} emptyText="이 기간에는 IT(AS)로 끝낸 건이 없어요." />
        </Panel>
        <Panel title="📡 원격 처리 건수">
          <Legend items={legendOf(C_SECOND)} />
          <VBars rows={rm} names axisTop={shared} mobileFirstNewest={false} emptyText="이 기간에는 원격으로 끝낸 건이 없어요." />
        </Panel>
      </div>
    </div>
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

          <PeopleCharts data={data} />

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

          <p className="ist-muted">
            아직 아무도 안 맡은 건 <b>{data.noWork}</b>건. 접수를 열어 보기만 해도 처리자가 저절로 채워져요 — 그런 건은
            실적에 안 넣고 &apos;열어만 본 건&apos;으로 따로 셌어요.
          </p>
        </div>
      ) : null}
    </section>
  );
}
