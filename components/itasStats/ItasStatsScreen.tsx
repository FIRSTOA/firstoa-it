'use client';

import { useEffect, useState } from 'react';
import StatBlock, { pct } from './StatBlock';
import { C_MAIN, C_REST, C_SECOND, Legend, VBars, type BarRow } from './Bars';
import type { FlowRow, RangeUnit, StatBlockData, ItasStatsViewData, ValueCount } from './types';
import './itasStats.css';

/** 흐름 그래프 — 접수 건수를 AS·원격·그 밖으로 쌓은 세로 막대(핸드폰은 가로 막대 목록) */
function FlowChart({ title, rows }: { title: string; rows: FlowRow[] }) {
  const barRows: BarRow[] = rows.map((r) => {
    const rest = Math.max(0, r.total - r.as - r.remote);
    return {
      key: r.key,
      label: r.label,
      total: r.total,
      segs: [
        { value: r.as, color: C_MAIN, name: 'AS' },
        { value: r.remote, color: C_SECOND, name: '원격' },
        { value: rest, color: C_REST, name: '그 밖' },
      ],
      note: `끝남 ${r.done} · 완료율 ${pct(r.rate)}`,
      tip: `${r.label} 접수 ${r.total}건 · AS ${r.as} · 원격 ${r.remote} · 끝남 ${r.done} · 완료율 ${pct(r.rate)}`,
    };
  });
  return (
    <section className="ist-fold ist-chart">
      <h4>{title}</h4>
      <Legend
        items={[
          { name: 'AS', color: C_MAIN },
          { name: '원격', color: C_SECOND },
          { name: '그 밖', color: C_REST },
        ]}
      />
      <VBars rows={barRows} emptyText="보여 줄 기록이 없어요." />
    </section>
  );
}

function ValueTable({ title, rows }: { title: string; rows: ValueCount[] }) {
  return (
    <div className="ist-sub">
      <h4>{title}</h4>
      {rows.length === 0 ? (
        <p className="ist-empty">값이 없어요.</p>
      ) : (
        <table className="ist-table m-cards">
          <thead>
            <tr>
              <th data-m="title">글자</th>
              <th data-m="inline">건수</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.value || '(빈 값)'}>
                <td>{r.value === '' ? '(빈 값)' : r.value}</td>
                <td>{r.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function RangePicker({
  today,
  busy,
  custom,
  onPick,
}: {
  today: string;
  busy: boolean;
  custom: StatBlockData | null;
  onPick: (from: string, to: string, unit: RangeUnit) => void;
}) {
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [unit, setUnit] = useState<RangeUnit>('day');
  const bad = !from || !to || from > to;
  return (
    <details className="ist-fold">
      <summary>▸ 기간을 직접 골라 보기</summary>
      <div className="ist-pick">
        <label>
          시작 <input type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          끝 <input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} />
        </label>
        <div className="ist-chips">
          {(
            [
              ['day', '일별'],
              ['week', '주간'],
              ['month', '월별'],
            ] as [RangeUnit, string][]
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              className={`chip${unit === k ? ' active' : ''}`}
              onClick={() => setUnit(k)}
            >
              {l}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-primary" disabled={busy || bad} onClick={() => onPick(from, to, unit)}>
          {busy ? '읽는 중…' : '이 기간 보기'}
        </button>
      </div>
      {bad ? <p className="ist-muted">시작 날짜가 끝 날짜보다 늦을 수 없어요.</p> : null}
      {custom ? <StatBlock data={custom} icon="🔎" /> : null}
    </details>
  );
}

export default function ItasStatsScreen({
  view,
  loading,
  error,
  onRefresh,
  onPickRange,
  rangeBusy = false,
  custom = null,
}: {
  view: ItasStatsViewData | null;
  loading: boolean;
  error: string;
  onRefresh: () => void;
  onPickRange?: (from: string, to: string, unit: RangeUnit) => void;
  rangeBusy?: boolean;
  custom?: StatBlockData | null;
}) {
  // 핸드폰에서는 '오늘' 덩이만 펴 둠 (화면 폭은 처음 한 번만 봄 — 폴링·interval 없음)
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    setNarrow(window.matchMedia('(max-width: 640px)').matches);
  }, []);

  const prevWeek = view?.prev.lastWeek;
  const prevMonth = view?.prev.lastMonth;

  return (
    <div className="ist-page">
      <div className="ist-top-bar">
        <div className="ist-notice" role="note">
          📌 지금은 FIRSTOA CS 의 <code>IT</code> 탭과 <code>원격</code> 탭(한조처리 IT) 접수만 세고 있어요.{' '}
          <code>CS 접수</code>·<code>경영지원</code>·<code>운영지원</code>·<code>전략영업</code> 탭은 아직 안 들어와
          0건으로 보여요.
        </div>
        <button type="button" className="btn btn-ghost ist-refresh" onClick={onRefresh} disabled={loading}>
          {loading ? '읽는 중…' : '🔄 다시 읽기'}
        </button>
      </div>

      {error ? <div className="ist-error">⚠ {error}</div> : null}

      {view?.truncated ? (
        <div className="ist-error">
          접수가 너무 많아 숫자를 보여 드릴 수 없어요 — 아래 &apos;기간을 직접 골라 보기&apos;로 기간을 줄여 주세요.
        </div>
      ) : null}

      {!view && loading ? <div className="ist-loading">통계를 읽는 중이에요…</div> : null}

      {!view && !loading && !error ? <div className="ist-empty">보여 줄 통계가 아직 없어요.</div> : null}

      {view && !view.truncated ? (
        <>
          <p className="ist-muted">
            접수일(한국 날짜) 기준이에요. 완료율은 <b>접수한 달 기준</b>이에요 — 끝낸 날짜를 적는 칸이 없어서,
            &quot;그 기간에 접수한 것 중 지금 끝난 비율&quot;로 보여 드려요. 업체 등급은 접수했을 때 값이에요.
          </p>
          {view.guessed > 0 ? (
            <p className="ist-muted">이 기간 중 {view.guessed}건은 옛 줄이라 한조처리로 어림잡았어요.</p>
          ) : null}

          <StatBlock key={`t${narrow}`} data={view.blocks.today} icon="📅" defaultOpen />
          <StatBlock
            key={`w${narrow}`}
            data={view.blocks.thisWeek}
            icon="📆"
            defaultOpen={!narrow}
            sub={prevWeek ? `지난주 ${prevWeek.total}건 · 완료율 ${pct(prevWeek.rate)}` : undefined}
          />
          <StatBlock
            key={`m${narrow}`}
            data={view.blocks.thisMonth}
            icon="🗓"
            defaultOpen={!narrow}
            sub={prevMonth ? `지난달 ${prevMonth.total}건 · 완료율 ${pct(prevMonth.rate)}` : undefined}
          />

          <FlowChart title="📈 이번 달 하루하루 접수 건수" rows={view.daily} />
          <FlowChart title="📈 달마다 접수 건수 (최근 12개월)" rows={view.monthly} />

          {onPickRange ? (
            <RangePicker today={view.today} busy={rangeBusy} custom={custom} onPick={onPickRange} />
          ) : null}

          <details className="ist-fold">
            <summary>▸ 값 글자별 건수 (맞게 읽고 있는지 눈으로 확인)</summary>
            <div className="ist-two">
              <ValueTable title="접수 종류 글자별" rows={view.values.csType} />
              <ValueTable title="한조처리 글자별" rows={view.values.hanjo} />
              <ValueTable title="유입 글자별" rows={view.values.route} />
              <ValueTable title="등급 글자별" rows={view.values.grade} />
              <ValueTable title="추가대수 글자별" rows={view.values.extra} />
            </div>
          </details>

          <p className="ist-muted">
            통계에서 뺀 것: FIRSTOA CS 에서 지움 {view.excluded.csDeleted} · IT 아님 {view.excluded.csNotIt} · 시트에서
            사라짐 {view.excluded.sheetGone} (그중 우리가 처리한 것 {view.excluded.withWork}건)
          </p>

          <div className="ist-why">
            <h4>숫자가 다를 수 있는 까닭</h4>
            <table className="ist-table m-cards">
              <thead>
                <tr>
                  <th data-m="title">견줄 화면</th>
                  <th data-m="full">달라지는 까닭</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>FIRSTOA CS 의 탭 숫자</td>
                  <td>많이 달라요. 네 탭이 아직 안 들어오고, 그 화면은 기간·거르기 기준이 달라요.</td>
                </tr>
                <tr>
                  <td>ITAS 접수·처리 목록</td>
                  <td>조금 달라요. 목록은 30·90·365일로 고정된 기간만 보여 줘요. 끝남 판정은 같아요.</td>
                </tr>
                <tr>
                  <td>홈의 ITAS 카드</td>
                  <td>조금 달라요. 홈도 최근 30일 고정 기간이에요.</td>
                </tr>
                <tr>
                  <td>IT 운영 보고서</td>
                  <td>많이 달라요. 보고서는 FIRSTOA CS 를 매번 읽어 세고, 취소·중복은 완료에서 빼요.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}
