'use client';

import { useEffect, useState } from 'react';
import StatBlock, { pct } from './StatBlock';
import { C_MAIN, C_REST, C_SECOND, Legend, VBars, type BarRow } from './Bars';
import StatTable, { type StatTableCol, type StatTableRow } from './StatTable';
import type {
  CsRemoteBlock,
  CsRemoteOneViewData,
  CsRemoteViewData,
  FlowRow,
  RangeUnit,
  StatBlockData,
  ItasStatsViewData,
  ValueCount,
} from './types';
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

/** B5 월별 추이 표(설계 §4-2) — 그래프는 추세, 표는 숫자. 값은 `view.monthly` **그대로**(새 집계 0). */
function MonthTable({ rows, guessed }: { rows: FlowRow[]; guessed: number }) {
  const sum = (pick: (r: FlowRow) => number) => rows.reduce((n, r) => n + pick(r), 0);
  const cols: StatTableCol[] = [
    { label: '달', m: 'title' },
    { label: '접수', num: true },
    { label: 'AS', num: true, hint: 'FIRSTOA CS 의 IT 탭 접수' },
    { label: '원격', num: true, hint: '원격 탭 중 한조처리에 IT 가 적힌 접수' },
    { label: '끝남', num: true },
    { label: '완료율', m: 'badge', num: true },
  ];
  const body: StatTableRow[] = rows.map((r) => ({
    key: r.key,
    cells: [r.label, r.total, r.as, r.remote, r.done, pct(r.rate)],
  }));
  // 합계 줄은 달 숫자를 **더하기만** 함. 완료율은 분모(처리 대상)가 달라 안 적음 — 지어내지 않음
  const total: StatTableRow = {
    key: '__sum',
    cells: ['12개월 합', sum((r) => r.total), sum((r) => r.as), sum((r) => r.remote), sum((r) => r.done), '-'],
  };
  return (
    <section className="ist-sheet">
      <h4>📋 달마다 숫자로 보기 (최근 12개월)</h4>
      <StatTable
        cols={cols}
        rows={body}
        total={rows.length > 0 ? total : null}
        empty="보여 줄 기록이 없어요."
        note={
          <>
            접수한 날(한국 날짜) 기준이에요. 맨 윗줄은 달 숫자를 더하기만 한 것이고, <b>완료율은 달마다만</b> 보여
            줘요(합계 줄은 분모가 달라 안 적어요).
            {guessed > 0 ? ` 옛 줄 ${guessed}건은 접수 종류 글자가 없어 한조처리로 AS·원격을 어림잡았어요.` : ''}
          </>
        }
      />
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
  showDuration,
  csCustom,
  csCustomError,
  onPick,
}: {
  today: string;
  busy: boolean;
  custom: StatBlockData | null;
  /** 소요시간 칸을 그릴지 — 읽은 기간 **전부**로 판단한 값(§4-5) */
  showDuration: boolean;
  /** 고른 기간의 `📡 원격 담당자별` 표만 FIRSTOA CS 창구 값(못 읽으면 null) */
  csCustom: CsRemoteBlock | null;
  csCustomError: string;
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
      {custom ? (
        <StatBlock data={custom} icon="🔎" showDuration={showDuration} cs={csCustom} csError={csCustomError} />
      ) : null}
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
  cs = null,
  csError = '',
  csCustom = null,
  csCustomError = '',
}: {
  view: ItasStatsViewData | null;
  loading: boolean;
  error: string;
  onRefresh: () => void;
  onPickRange?: (from: string, to: string, unit: RangeUnit) => void;
  rangeBusy?: boolean;
  custom?: StatBlockData | null;
  /**
   * FIRSTOA CS 통계 전용 창구 값 — **`📡 원격 담당자별` 표 하나에만** 씀(사용자 2026-12-29 "원격 담당자별 표만 CS 로").
   * 숫자 카드·접수 통계 표·IT 처리자별 표·오전/오후·그래프·흐름은 그대로 우리 앱 기록 기준.
   */
  cs?: CsRemoteViewData | null;
  /** 창구를 못 읽은 까닭 — 그 표 아래 한 줄로만 보임(화면은 그대로 뜸) */
  csError?: string;
  csCustom?: CsRemoteOneViewData | null;
  csCustomError?: string;
}) {
  // 핸드폰에서는 '오늘' 덩이만 펴 둠 (화면 폭은 처음 한 번만 봄 — 폴링·interval 없음)
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    setNarrow(window.matchMedia('(max-width: 640px)').matches);
  }, []);

  const prevWeek = view?.prev.lastWeek;
  const prevMonth = view?.prev.lastMonth;
  // ★ 소요시간 칸을 보일지는 **읽은 기간 전부**로 판단(§4-5) — 덩이 값으로 정하면 건수가 적은 날만 칸이 사라짐
  const showDuration = (view?.duration.any.filled ?? 0) > 0;

  return (
    <div className="ist-page">
      <div className="ist-top-bar">
        <div className="ist-notice" role="note">
          📌 지금은 FIRSTOA CS 의 <code>IT</code> 탭과 <code>원격</code> 탭(한조처리 IT) 접수만 세고 있어요.{' '}
          <code>CS 접수</code>·<code>경영지원</code>·<code>운영지원</code>·<code>전략영업</code> 탭은 아직 안 들어와
          0건으로 보여요.
          {/* ★ 창구를 읽었을 때만 — 못 읽으면 바로 아래 표에 "우리 앱 기록으로 센 숫자" 가 떠서 두 글이 서로 어긋남 */}
          {cs ? (
            <>
              {' '}
              다만 <b>📡 원격 담당자별 표 하나만</b> FIRSTOA CS 에서 <b>원격 탭 전부</b>를 바로 세어 오므로, 그 표
              숫자는 다른 표·카드보다 클 수 있어요.
            </>
          ) : null}
        </div>
        <button type="button" className="btn btn-ghost ist-refresh" onClick={onRefresh} disabled={loading}>
          {loading ? '읽는 중…' : '🔄 다시 읽기'}
        </button>
      </div>

      {/* B0 기간 머리(설계 §4-2) — 덩이마다의 `2026-12-01 ~ 12-29 · 평일 21일 · 12월 5주차` 는
          덩이 제목 바로 밑(StatBlock PeriodHeadLine)에 둡니다(세 덩이가 기간이 서로 달라 한 줄로는 헷갈림).
          여기에는 **읽어 온 기간 전체**와 평일 수 단서를 한 줄로. */}
      {view && !view.truncated ? (
        <p className="ist-range" role="note">
          📅 읽어 온 기간 <b>{view.from}</b> ~ <b>{view.to}</b> (최근 12개월) · 덩이마다의 기간은 제목 바로 아래에
          적었어요. 평일 수는 <b>주말만</b> 뺀 것이에요 — <b>공휴일은 안 뺐어요</b>.
        </p>
      ) : null}

      {/* D — 창구는 줄을 줬는데 `원격` 탭 줄이 하나도 없음. 이게 "못 읽음"이 "없음"으로 보이는 마지막 구멍이라 꼭 알림 */}
      {cs?.tabMissing || csCustom?.tabMissing ? (
        <div className="ist-error">
          ⚠ FIRSTOA CS 통계 창구는 응답했는데 <code>원격</code> 탭 줄이 하나도 없어요 — 탭 글자가 달라졌을 수 있어요.
          아래 <b>📡 원격 담당자별</b> 표가 비어 보이면 그 때문이니 개발 담당에게 알려 주세요.
        </div>
      ) : null}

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

          <StatBlock
            key={`t${narrow}`}
            data={view.blocks.today}
            icon="📅"
            defaultOpen
            showDuration={showDuration}
            cs={cs?.blocks.today ?? null}
            csError={csError}
          />
          <StatBlock
            key={`w${narrow}`}
            data={view.blocks.thisWeek}
            icon="📆"
            defaultOpen={!narrow}
            showDuration={showDuration}
            cs={cs?.blocks.thisWeek ?? null}
            csError={csError}
            sub={prevWeek ? `지난주 ${prevWeek.total}건 · 완료율 ${pct(prevWeek.rate)}` : undefined}
          />
          <StatBlock
            key={`m${narrow}`}
            data={view.blocks.thisMonth}
            icon="🗓"
            defaultOpen={!narrow}
            showDuration={showDuration}
            cs={cs?.blocks.thisMonth ?? null}
            csError={csError}
            sub={prevMonth ? `지난달 ${prevMonth.total}건 · 완료율 ${pct(prevMonth.rate)}` : undefined}
          />

          <FlowChart title="📈 이번 달 하루하루 접수 건수" rows={view.daily} />
          <FlowChart title="📈 달마다 접수 건수 (최근 12개월)" rows={view.monthly} />

          <MonthTable rows={view.monthly} guessed={view.guessed} />

          {onPickRange ? (
            <RangePicker
              today={view.today}
              busy={rangeBusy}
              custom={custom}
              showDuration={showDuration}
              csCustom={csCustom?.block ?? null}
              csCustomError={csCustomError}
              onPick={onPickRange}
            />
          ) : null}

          {/* B7(설계 §4-2) — 접혀 있던 것을 **폄**. 사용자 답 R2(2026-12-29): 등급 규칙을 정하기 전에
              `등급`·`한조처리`·`유입` 에 **실제로 어떤 글자가 오는지** 먼저 눈으로 보기로 함
              → 접기 단추를 없애고 그 셋을 앞으로. (닻 `#ist-values` 는 §4-5 안내 글에서 가리킬 자리) */}
          <section className="ist-sheet" id="ist-values">
            <h4>🔤 값 글자별 건수 — 맞게 읽고 있는지 눈으로 확인</h4>
            <p className="ist-muted">
              FIRSTOA CS 에서 온 글자를 그대로 센 것이에요. <b>등급</b>·<b>한조처리</b>·<b>유입</b>에 실제로 어떤 글자가
              들어오는지 보고 셈 규칙을 정할 거예요.
            </p>
            <div className="ist-two">
              <ValueTable title="등급 글자별" rows={view.values.grade} />
              <ValueTable title="한조처리 글자별" rows={view.values.hanjo} />
              <ValueTable title="유입 글자별" rows={view.values.route} />
              <ValueTable title="접수 종류 글자별" rows={view.values.csType} />
              <ValueTable title="추가대수 글자별" rows={view.values.extra} />
            </div>
          </section>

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
                  <td>같은 화면의 📡 원격 담당자별 표</td>
                  <td>
                    그 표 <b>하나만</b> FIRSTOA CS 에서 <code>원격</code> 탭 전부를 바로 세어 와요 — 위 숫자 카드·다른
                    표와 <b>더해서 맞춰 보면 안 돼요</b>. 그 표가 못 읽히면 그때만 우리 앱 기록으로 바뀌고, 표 아래에
                    까닭이 적혀요.
                  </td>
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
