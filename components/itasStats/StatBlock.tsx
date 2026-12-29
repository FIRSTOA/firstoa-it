'use client';

import { useState } from 'react';
import type { HandlerRow, PersonRow, StatBlockData } from './types';
import { C_MAIN, C_REST, C_SECOND, Legend, Panel, PairBars, VBars, type BarRow, type PairBar, type PairRow } from './Bars';

export function pct(rate: number | null): string {
  return rate == null ? '-' : `${rate}%`;
}

/** 세로 막대에 그릴 사람 수 — 넘으면 나머지는 "그 밖 n명" 한 칸(라벨이 겹치지 않게) */
const MAX_PEOPLE = 10;

const REST_NAME = '그 밖';

/**
 * 10명 넘으면 나머지는 "그 밖 n명" 한 칸 — 조각도 각각 합산.
 * 조각이 둘(처리자 = S급/그 밖)일 때만 꼬리에 S급 수를 적음 — 접수자는 조각이 하나라 안 적음.
 */
function withOthers(rows: BarRow[]): BarRow[] {
  if (rows.length <= MAX_PEOPLE) return rows;
  const shown = rows.slice(0, MAX_PEOPLE - 1);
  const rest = rows.slice(MAX_PEOPLE - 1);
  const sum = rest.reduce((n, r) => n + r.total, 0);
  const segs = rest[0].segs.map((s, i) => ({
    ...s,
    value: rest.reduce((n, r) => n + (r.segs[i]?.value ?? 0), 0),
  }));
  const topTail = segs.length > 1 ? ` (S급 이상 ${segs[0]?.value ?? 0})` : '';
  return [
    ...shown,
    {
      key: '__others',
      label: `그 밖 ${rest.length}명`,
      total: sum,
      segs,
      tip: `그 밖 ${rest.length}명 합쳐 ${sum}건${topTail}`,
    },
  ];
}

/**
 * 접수자 그래프 — **S급을 나누지 않음**(사용자 2026-12-23 "접수는 s급 분류할 필요없어").
 * 한 색 한 조각이라 범례도 안 붙임(색이 하나면 뜻할 것이 없음).
 */
function authorBars(rows: PersonRow[]): BarRow[] {
  return withOthers(
    rows
      .filter((r) => r.total > 0)
      .map((r) => ({
        key: r.key,
        label: r.label,
        total: r.total,
        segs: [{ value: r.total, color: C_MAIN, name: '접수' }],
        tip: `${r.label} 접수 ${r.total}건`,
      })),
  );
}

const EMPTY_HANDLER = { done: 0, doneUnits: 0, top: 0, topUnits: 0, total: 0, open: 0, openedOnly: 0 };

/**
 * 원격·IT 두 배열을 사람 열쇠(key)로 합쳐 한 사람 = 막대 둘. 한쪽에만 있으면 없는 쪽은 0.
 * 정렬 = 두 막대 합이 큰 순(같으면 이름 가나다). 둘 다 0 인 사람은 뺌. 10명 넘으면 조각별 합산한 "그 밖 n명".
 */
function pairRows(as: HandlerRow[], remote: HandlerRow[]): PairRow[] {
  const map = new Map<string, { label: string; as: HandlerRow | null; rm: HandlerRow | null }>();
  for (const r of as) map.set(r.key, { label: r.label, as: r, rm: null });
  for (const r of remote) {
    const cur = map.get(r.key);
    if (cur) cur.rm = r;
    else map.set(r.key, { label: r.label, as: null, rm: r });
  }
  const people = [...map.entries()]
    .map(([key, v]) => ({
      key,
      label: v.label,
      rm: v.rm ?? EMPTY_HANDLER,
      as: v.as ?? EMPTY_HANDLER,
    }))
    .filter((p) => p.rm.doneUnits + p.as.doneUnits > 0)
    .sort((x, y) => {
      const dx = x.rm.doneUnits + x.as.doneUnits;
      const dy = y.rm.doneUnits + y.as.doneUnits;
      return dy !== dx ? dy - dx : x.label.localeCompare(y.label, 'ko');
    });
  // 막대 길이 = 끝낸 건의 대수(건마다 1 + 추가대수), S급 조각도 같은 대수. 추가대수가 없으면 건수와 같음
  const mk = (rm: { doneUnits: number; topUnits: number }, a: { doneUnits: number; topUnits: number }): PairBar[] => [
    { name: '원격', icon: '📡', done: rm.doneUnits, top: rm.topUnits, topColor: C_SECOND },
    { name: 'IT(AS)', icon: '🛠', done: a.doneUnits, top: a.topUnits, topColor: C_MAIN },
  ];
  const rows: PairRow[] = people.map((p) => ({
    key: p.key,
    label: p.label,
    href: `/itas?handler=${encodeURIComponent(p.label)}`,
    note: `맡음 ${p.rm.total + p.as.total} · 남음 ${p.rm.open + p.as.open}${
      p.rm.openedOnly + p.as.openedOnly > 0 ? ` · 열어만 ${p.rm.openedOnly + p.as.openedOnly}` : ''
    }`,
    bars: mk(p.rm, p.as),
  }));
  if (rows.length <= MAX_PEOPLE) return rows;
  const shown = rows.slice(0, MAX_PEOPLE - 1);
  const rest = people.slice(MAX_PEOPLE - 1);
  const sum = (f: (p: (typeof people)[number]) => number) => rest.reduce((n, p) => n + f(p), 0);
  return [
    ...shown,
    {
      key: '__others',
      label: `그 밖 ${rest.length}명`,
      bars: mk(
        { doneUnits: sum((p) => p.rm.doneUnits), topUnits: sum((p) => Math.min(p.rm.topUnits, p.rm.doneUnits)) },
        { doneUnits: sum((p) => p.as.doneUnits), topUnits: sum((p) => Math.min(p.as.topUnits, p.as.doneUnits)) },
      ),
    },
  ];
}

/**
 * 차례(사용자 2026-12-23 "원격처리를 젤위로 보여주고 접수는 s급 분류할 필요없어"):
 * ① 안내 줄 → ② 처리 그래프 둘(**원격이 왼쪽/먼저** · IT(AS)) → ③ 접수자 그래프.
 * 처리 그래프만 S급을 아래에 쌓음. 접수자는 한 색이라 범례 없음.
 * 처리 두 그래프 세로 축 최댓값은 같게 — 다만 한쪽이 다른 쪽의 1/4 도 안 되면 작은 쪽이 안 보이므로 각자 눈금.
 */
/** 추가대수가 있을 때만 ` (대수 k)` — 없으면 아무것도 안 그림 */
function unitNote(r: { done: number; doneUnits: number } | undefined) {
  return r && r.doneUnits > r.done ? (
    <>
      {' '}
      (대수 <b>{r.doneUnits}</b>)
    </>
  ) : null;
}

function PeopleCharts({ data }: { data: StatBlockData }) {
  const a = authorBars(data.byAuthor);
  const pairs = pairRows(data.byHandlerKind.as, data.byHandlerKind.remote);
  // 두 그래프에 안 드는 끝낸 건 = 종류가 ledger(누적 시트만)·unknown(모름 — 배포 90일 전 옛 줄)인 것.
  // 실측(2026-12-23 이번 달): 전체 129 중 50 이 빠짐(모름 49·누적 1) → 한 줄로 알려 주지 않으면 "그래프가 왜 적지" 가 됨.
  const doneAll = data.byHandler.reduce((n, r) => n + r.done, 0);
  const doneKind = [...data.byHandlerKind.as, ...data.byHandlerKind.remote].reduce((n, r) => n + r.done, 0);
  const offKind = Math.max(0, doneAll - doneKind);
  // 종류별 막대는 사용자가 빼라고 했지만(2026-12-23 "전체 종류별 유입경로별은 필요없어"),
  // 그 뒤 "원격처리 건수가 안보여" — 끝낸 건이 0 이면 막대가 안 서서 접수 건수까지 화면에서 사라졌음.
  // 그래서 **숫자 한 줄**로만 되살림(막대 아님). 값은 서버 byKind 그대로 — 새 계산 0.
  const kRemote = data.byKind.find((r) => r.key === 'remote');
  const kAs = data.byKind.find((r) => r.key === 'as');
  return (
    <div className="ist-stack">
      {offKind > 0 ? (
        <p className="ist-kindnote">
          끝낸 {doneAll}건 가운데 <b>{offKind}건</b>은 AS·원격 어느 쪽인지 몰라 아래 그래프에 안 들어가요(접수 종류 글자가 없거나 알아볼 수 없는 줄이에요 — 맨 아래 `값 글자별 건수` 표에서 실제 글자를 볼 수 있어요).
        </p>
      ) : null}
      <Panel title="📊 처리한 사람별 끝낸 건수">
        <p className="ist-kindsum">
          <span>
            <i className="ist-dot" style={{ background: C_SECOND }} aria-hidden="true" />
            📡 원격 — 접수 <b>{kRemote?.total ?? 0}</b> · 끝남 <b>{kRemote?.done ?? 0}</b>{unitNote(kRemote)}
          </span>
          <span>
            <i className="ist-dot" style={{ background: C_MAIN }} aria-hidden="true" />
            🛠 IT(AS) — 접수 <b>{kAs?.total ?? 0}</b> · 끝남 <b>{kAs?.done ?? 0}</b>{unitNote(kAs)}
          </span>
        </p>
        <Legend
          items={[
            { name: '📡 원격', color: C_SECOND },
            { name: '🛠 IT(AS)', color: C_MAIN },
            { name: REST_NAME, color: C_REST },
          ]}
        />
        <p className="ist-legend-note">※ 막대 아래쪽 진한 색이 S급 이상(S·SS·V·VV)이에요.</p>
        {/* 통계는 접수한 날 기준이라(it_itas_work 에 완료 시각 칸이 없음) "오늘" 칸이 비기 쉬움 —
            고장으로 오해하지 않게 어디를 봐야 하는지까지 적음(2026-12-29) */}
        <PairBars
          rows={pairs}
          emptyText="이 기간에 접수된 것 중 끝낸 건이 없어요 — 며칠 전 접수를 오늘 끝낸 건은 이번 주·이번 달 쪽에 있어요."
        />
      </Panel>
      {/* 2026-12-29 — 접혀 있어 "접수자별 통계가 없다"고 보였음. 펴 두되 접을 수는 있게 둠 */}
      <details className="ist-fold-who" open>
        <summary>
          👥 접수한 사람별 접수 건수
          {data.byAuthor.length > 0 ? ` · ${data.byAuthor.length}명` : ''}
        </summary>
        <VBars rows={a} names mobileFirstNewest={false} emptyText="이 기간에는 접수가 없어요." />
      </details>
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
              {data.extraUnits > 0 ? <small>대수 {a.doneUnits}</small> : null}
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
