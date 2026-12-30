'use client';

import { useMemo, useRef, useState } from 'react';
import { copyElementAsImage } from '@/lib/captureImage';
import { buildDashboard } from '@/lib/aiSubscription/aggregate';
import { formatOriginal, formatWon, wonOf } from '@/lib/aiSubscription/money';
import { AI_PERIOD_LABEL, type AiPeriodKey, type AiServiceSummary, type AiSum } from '@/lib/aiSubscription/types';
import { AI_KINDS } from '@/lib/aiSubscription/vendors';
import { deltaText, mdText, noWonText, seriesOf, sumText } from './aiSubShared';
import AutoStatusBar from './AutoStatusBar';
import CollectStatusBar from './CollectStatusBar';
import HoldList from './HoldList';
import MonthBars from './MonthBars';
import OutlookBox from './OutlookBox';
import type { AiAutoData } from './useAiAuto';
import type { AiSubData } from './useAiSubscription';
import './aiReport.css';

const PERIODS: AiPeriodKey[] = ['this', 'last', '3', '6', '12'];

function SumCell({ s }: { s: AiSum }) {
  const lost = noWonText(s);
  return (
    <>
      <span className="ais-num">{sumText(s)}</span>
      {lost ? <span className="ais-sub ais-lost">{lost}</span> : null}
    </>
  );
}

function NextCell({ s, today }: { s: AiServiceSummary; today: string }) {
  const n = s.next;
  if (n.stopped) return <span className="ais-sub">멈춘 것 같아요</span>;
  if (!n.nextOn) return n.cycle === 'irregular' ? <span className="ais-sub">날짜가 불규칙해요</span> : <>-</>;
  return (
    <>
      <span>{n.nextOn.slice(0, 4) === today.slice(0, 4) ? mdText(n.nextOn) : n.nextOn}</span>
      <span className="ais-sub">{n.overdueDays > 0 ? `${n.overdueDays}일 지남` : n.cycle === 'yearly' ? '1년마다' : '달마다'}</span>
    </>
  );
}

/** 대시보드 — 숫자는 전부 aggregate.buildDashboard 가 계산(여기는 보여 주기만) */
export default function Dashboard({
  data,
  auto,
  onImport,
  onSettings,
  onCheck,
}: {
  data: AiSubData;
  auto: AiAutoData;
  onImport: () => void;
  onSettings: () => void;
  onCheck: () => void;
}) {
  const { rows, fx, today, batches } = data;
  const [period, setPeriod] = useState<AiPeriodKey>('this');
  const d = useMemo(() => buildDashboard({ rows, fx, today, period }), [rows, fx, today, period]);
  const empty = useMemo(() => rows.every((r) => r.state === 'void'), [rows]);
  // 카톡 보고용 그림 복사 — 기간 합계·숫자 카드·서비스별·월별만 찍힘(단추·기간 칩·카드 끝 4자리는 no-capture 로 빠짐)
  const reportRef = useRef<HTMLDivElement>(null);
  const [capturing, setCapturing] = useState(false);
  const [copyNote, setCopyNote] = useState<{ ok: boolean; text: string } | null>(null);
  async function copyReport() {
    if (!reportRef.current || capturing) return;
    setCapturing(true);
    setCopyNote(null);
    const r = await copyElementAsImage(reportRef.current, `AI구독결제_${today}`);
    setCapturing(false);
    if (!r.ok) setCopyNote({ ok: false, text: r.error });
    else setCopyNote({ ok: true, text: r.downloaded ? '그림을 내려받았어요(이 브라우저는 클립보드 복사를 지원하지 않아요).' : '그림을 복사했어요 — 카톡에 붙여 넣어 주세요.' });
  }

  // 자동 받기가 켜져 있고 잘 돌면 "지난달 안 모음" 줄은 같은 말이라 숨김(문제가 있으면 둘 다 보임)
  const autoGood = auto.status !== null && auto.status.mode === 'on' && !auto.status.noTable && auto.status.tone === 'good';
  // 남겨 둠을 넣거나 버린 뒤 — 영수증 목록(합계)과 자동 받기 상태를 다시 읽음
  const decided = async () => {
    await Promise.all([data.reload(), auto.reload()]);
  };
  const autoBlocks = (
    <>
      <AutoStatusBar status={auto.status} error={auto.statusError} onChanged={auto.reloadStatus} />
      <HoldList status={auto.status} onDecided={decided} />
    </>
  );

  if (empty) {
    return (
      <>
        {autoBlocks}
        {autoGood ? null : <CollectStatusBar batches={batches} today={today} />}
        <div className="panel ais-panel ais-start">
          <h2>결제 영수증을 넣으면 여기에 달마다 얼마 나갔는지 나와요</h2>
          <ol>
            <li>
              <b>지시문을 복사해 어사이드에 시켜요.</b> 어사이드가 메일함에서 결제 영수증을 찾아 정리해 줘요.
            </li>
            <li>
              <b>어사이드가 준 답을 붙여 넣어요.</b> 미리보기로 확인하고 저장하면 끝이에요.
              <button type="button" className="btn btn-primary" onClick={onImport}>
                📥 영수증 넣기
              </button>
            </li>
          </ol>
          <p className="ais-help">환율은 넣지 않아도 돼요. 달러로 낸 것은 결제한 날의 환율로 저절로 바꿔 보여 줘요.</p>
        </div>
      </>
    );
  }

  const delta = deltaText(d.delta);
  const usdLost = rows.filter((r) => r.state !== 'void' && r.currency === 'USD' && wonOf(r, fx).won === null).length;
  const usdBase = rows.filter((r) => r.state !== 'void' && r.currency === 'USD' && wonOf(r, fx).basis === 'base').length;
  const noDays = Object.keys(fx.days).length === 0;
  const showPeriodCol = period === '3' || period === '6' || period === '12';

  return (
    <>
      <OutlookBox data={data} auto={auto} />
      {autoBlocks}
      {autoGood ? null : <CollectStatusBar batches={batches} today={today} onImport={onImport} />}

      {usdLost > 0 || (noDays && usdBase > 0) ? (
        <div className="ct-band warn" role="alert">
          <span>
            <b>{noDays ? '날짜별 환율을 지금 못 읽었어요.' : '환율을 못 찾은 날짜가 있어요.'}</b>{' '}
            {usdLost > 0 ? `달러로 낸 ${usdLost}건이 원화 합계에서 빠져 있어요(0원으로 세지 않아요). ` : `달러로 낸 ${usdBase}건을 기본 환율로 계산했어요. `}
            {noDays ? '몇 분 뒤 다시 읽어 주세요.' : '설정에서 그 달 환율을 직접 정하면 들어가요.'}
          </span>
          {noDays ? (
            <button type="button" className="btn btn-primary" disabled={data.refreshing} onClick={() => void data.reload()}>
              🔄 다시 읽기
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={onSettings}>
              ⚙️ 설정 열기
            </button>
          )}
        </div>
      ) : d.noWonCount > 0 ? (
        <div className="ct-band warn" role="status">
          <span>
            달러·원이 아닌 돈으로 낸 {d.noWonCount}건은 원화를 알 수 없어 합계에서 빠져 있어요 — 영수증의 [고치기]에서 &lsquo;카드 실제 원화&rsquo;를 넣어 주세요.
          </span>
        </div>
      ) : null}

      <div className="ais-copybar">
        <button type="button" className="btn btn-ghost" disabled={capturing} onClick={() => void copyReport()}>
          {capturing ? '그림 만드는 중…' : '📋 이미지 복사 (카톡 보고용)'}
        </button>
        {copyNote ? (
          <span className={copyNote.ok ? 'ais-ok' : 'ais-bad'} role={copyNote.ok ? 'status' : 'alert'}>
            {copyNote.text}
          </span>
        ) : null}
      </div>

      <div ref={reportRef} className="ais-report">
      <div className="ais-report-title">AI 구독 결제 · {today} 기준</div>
      <div className="ais-periodbar">
        <div className="chip-group no-capture" role="group" aria-label="기간">
          {PERIODS.map((p) => (
            <button key={p} type="button" className={`chip${period === p ? ' active' : ''}`} aria-pressed={period === p} onClick={() => setPeriod(p)}>
              {AI_PERIOD_LABEL[p]}
            </button>
          ))}
        </div>
        <div className="ais-periodsum" role="status">
          <span>{AI_PERIOD_LABEL[period]} 합계</span>
          <b className="ais-num">{sumText(d.period.sum)}</b>
          <small>
            {d.period.sum.count}건{noWonText(d.period.sum) ? ` · ${noWonText(d.period.sum)}` : ''}
          </small>
        </div>
      </div>

      <div className="xg-kpis four ais-kpis">
        <div className="stat-card xg-kpi ais-kpi">
          <div className="stat-num ais-num">{d.thisMonthSum.count === 0 ? '0원' : sumText(d.thisMonthSum)}</div>
          <div className="stat-label">이번 달 합계(오늘까지)</div>
          <div className="ais-kpi-sub">
            {d.thisMonthSum.count}건{d.thisMonthSum.estimated ? ' · 추정 포함' : ''}
            {noWonText(d.thisMonthSum) ? <b className="ais-lost"> · {noWonText(d.thisMonthSum)}</b> : null}
          </div>
        </div>
        <div className="stat-card xg-kpi ais-kpi">
          <div className="stat-num ais-num">{formatOriginal(d.thisMonthSum.usd, 'USD')}</div>
          <div className="stat-label">이번 달 달러 결제</div>
          <div className="ais-kpi-sub">지난달 {formatOriginal(d.lastMonthSum.usd, 'USD')}</div>
        </div>
        <div className="stat-card xg-kpi ais-kpi">
          <div className="stat-num ais-num">{delta.main}</div>
          <div className="stat-label">지난달 대비</div>
          <div className="ais-kpi-sub">
            {delta.sub ? `${delta.sub} · ` : ''}지난달 {sumText(d.lastMonthSum)}
            <br />
            이번 달은 오늘까지라 줄어 보일 수 있어요
          </div>
        </div>
        <button type="button" className={`stat-card xg-kpi${d.checkCount > 0 ? ' tone-warn' : ''}`} onClick={onCheck}>
          <div className="stat-num ais-num">{d.checkCount}건</div>
          <div className="stat-label">확인 필요</div>
          <div className="ais-kpi-sub">{d.checkCount > 0 ? '눌러서 확인하기 → (합계에는 들어가 있어요)' : '확인할 것이 없어요'}</div>
        </button>
      </div>

      <div className="panel ais-panel">
        <div className="pcl-head">
          <h2>서비스별</h2>
          <span className="pcl-hint">같은 서비스라도 구독과 쓴 만큼 내는 돈(API·추가 사용)은 따로 세요. 다음 결제는 지난 결제 날짜로 어림잡은 것이에요.</span>
        </div>
        <div className="ais-tablewrap">
          <table className="m-cards ais-table ais-svc">
            <thead>
              <tr>
                <th data-m="title">서비스</th>
                {showPeriodCol ? <th className="ais-n ais-w-won">{AI_PERIOD_LABEL[period]}</th> : null}
                <th data-m="badge" className="ais-n ais-w-won">
                  이번 달
                </th>
                <th data-m="hide" className="ais-n ais-w-won">
                  지난달
                </th>
                <th className="ais-n ais-w-delta">증감</th>
                <th className="ais-n ais-w-seat">좌석</th>
                <th data-m="hide" className="ais-w-day">
                  마지막 결제일
                </th>
                <th data-m="hide" className="ais-w-day">
                  다음 결제 예상
                </th>
              </tr>
            </thead>
            <tbody>
              {d.services.map((s) => {
                const dt = deltaText(s.delta);
                return (
                  <tr key={s.key} className={s.next.stopped ? 'is-off' : undefined}>
                    <td>
                      <i className="ais-dot" style={{ background: seriesOf(s.vendorKey).color }} aria-hidden="true" />
                      <b className="ais-svcname">{s.name}</b> <span className="ais-kind">{AI_KINDS[s.kind].short}</span>
                      {s.missing ? (
                        <span className="ais-sub">
                          {s.missing === 'this_month' ? '석 달 내리 냈는데 이번 달은 아직 없어요' : '내리 내다가 지난달부터 없어요 — 해지했는지 확인해 보세요'}
                        </span>
                      ) : null}
                    </td>
                    {showPeriodCol ? (
                      <td className="ais-n">
                        <SumCell s={s.period} />
                      </td>
                    ) : null}
                    <td className="ais-n">
                      <SumCell s={s.thisMonth} />
                    </td>
                    <td className="ais-n">
                      <SumCell s={s.lastMonth} />
                    </td>
                    <td className="ais-n">
                      <span className="ais-num">{dt.main}</span>
                      {dt.sub ? <span className="ais-sub">{dt.sub}</span> : null}
                    </td>
                    <td className="ais-n">{s.seats === null ? '-' : `${s.seats}명`}</td>
                    <td>
                      <span className="ais-num">{s.lastPaidOn}</span>
                      {s.cards.length > 0 ? (
                        <span className="ais-sub no-capture" title={`카드 끝 4자리 ${s.cards.join(' · ')}`}>
                          카드 {s.cards.slice(0, 2).join(' · ')}
                          {s.cards.length > 2 ? ` 외 ${s.cards.length - 2}` : ''}
                        </span>
                      ) : null}
                    </td>
                    <td>
                      <NextCell s={s} today={today} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td>합계</td>
                {showPeriodCol ? (
                  <td className="ais-n">
                    <SumCell s={d.period.sum} />
                  </td>
                ) : null}
                <td className="ais-n">
                  <SumCell s={d.thisMonthSum} />
                </td>
                <td className="ais-n">
                  <SumCell s={d.lastMonthSum} />
                </td>
                <td className="ais-n">
                  {d.delta.dir === 'unknown' || d.delta.dir === 'none' ? '-' : `${d.delta.wonDiff >= 0 ? '+' : '-'}${formatWon(Math.abs(d.delta.wonDiff))}`}
                </td>
                <td className="ais-n">-</td>
                <td>-</td>
                <td>-</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <div className="panel ais-panel">
        <div className="pcl-head">
          <h2>월별</h2>
          <span className="pcl-hint">
            <span className="ais-only-pc">최근 12개월 — 막대에 마우스를 올리면 그 달 서비스별 금액이 나와요. 구독과 API·사용량은 합쳐 그려요.</span>
            <span className="ais-only-m">최근 6개월 — 누르면 그 달 서비스별 금액이 나와요.</span>
          </span>
        </div>
        <MonthBars months={d.months} thisMonth={d.month} />
      </div>
      </div>
    </>
  );
}
