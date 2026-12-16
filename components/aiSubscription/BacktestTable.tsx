'use client';

import { useMemo, useState } from 'react';
import { BACKTEST_DAYS, runBacktest } from '@/lib/aiSubscription/forecastBacktest';
import { aboutWon } from '@/lib/aiSubscription/outlookText';
import type { AiBacktest } from '@/lib/aiSubscription/outlookTypes';
import { monthText } from './aiSubShared';
import type { AiSubData } from './useAiSubscription';

const pct = (x: number) => `${Math.round(x * 100)}%`;

function verdict(bt: AiBacktest): { tone: 'good' | 'warn' | 'muted'; head: string; lines: string[] } {
  if (bt.pass === null) {
    return { tone: 'muted', head: '아직 자료가 모자라서 맞춰 볼 수 없어요.', lines: ['지난 달이 3달 넘게 쌓이면 예상이 얼마나 맞았는지 보여 드려요.'] };
  }
  const d10 = bt.byDay.find((d) => d.day === 10);
  const lines: string[] = [];
  if (d10) lines.push(`10일 시점에 본 예상이 실제와 빗나간 정도: ${pct(d10.miss)} (지난달 그대로 봤다면 ${bt.prevMiss === null ? '-' : pct(bt.prevMiss)})`);
  if (bt.inRangeRate !== null) lines.push(`실제 금액이 예상 범위 안에 든 비율: ${pct(bt.inRangeRate)}`);
  if (bt.pass.ok) return { tone: 'good', head: '믿고 봐도 돼요.', lines };
  const why: string[] = [];
  if (!bt.pass.day10Better) why.push('10일 시점 예상이 “지난달 그대로”보다 낫지 않아요');
  if (!bt.pass.rangeOk) why.push('범위 안에 든 비율이 70%에 못 미쳐요');
  return { tone: 'warn', head: `아직 믿기 어려워요 — ${why.join(', ')}.`, lines };
}

/**
 * 설정 › 지난 달로 맞춰 보기 — 지난 달들을 5·10·15·20·25일로 되돌려 예상해 보고 실제와 견줌(runBacktest, 순수).
 * 펼칠 때 계산(실제 금액이 서버·로그로 안 나가게 브라우저에서만).
 */
export default function BacktestTable({ data }: { data: AiSubData }) {
  const { rows, fx, today } = data;
  const [opened, setOpened] = useState(false);
  const bt = useMemo(() => (opened ? runBacktest({ rows, fx, today }) : null), [opened, rows, fx, today]);
  const v = bt ? verdict(bt) : null;

  return (
    <div className="panel ais-panel">
      <div className="pcl-head">
        <h2>지난 달로 맞춰 보기</h2>
        <span className="pcl-hint">예상이 얼마나 맞는지 지난 달들로 시험해 봐요. 펼치면 계산해요.</span>
      </div>
      <details className="ct-details" onToggle={(e) => setOpened((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>맞춰 보기 펼치기</summary>
        {bt && v ? (
          <>
            <div className={`ais-btverdict tone-${v.tone}`} role="status">
              <b>{v.head}</b>
              {v.lines.map((l) => (
                <div key={l}>{l}</div>
              ))}
            </div>
            {bt.months.length === 0 ? (
              <p className="pcl-empty">맞춰 볼 달이 아직 없어요.</p>
            ) : (
              <div className="ais-tablewrap">
                <table className="m-cards ais-table ais-bt">
                  <thead>
                    <tr>
                      <th data-m="title" className="ais-w-month">
                        달
                      </th>
                      <th data-m="badge" className="ais-n ais-w-money">
                        실제
                      </th>
                      <th data-m="inline" className="ais-n ais-w-miss">
                        지난달 그대로
                      </th>
                      {BACKTEST_DAYS.map((d) => (
                        <th key={d} data-m="inline" className="ais-n ais-w-miss">
                          {d}일에 본 예상
                        </th>
                      ))}
                      <th data-m="inline" className="ais-n ais-w-miss">
                        다음 달 예상(25일)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...bt.months].reverse().map((m) => (
                      <tr key={m.month}>
                        <td className="ais-num">{monthText(m.month)}</td>
                        <td className="ais-n ais-num">{aboutWon(m.actual)}</td>
                        <td className="ais-n">빗나감 {pct(m.prevMiss)}</td>
                        {BACKTEST_DAYS.map((d) => {
                          const p = m.points.find((x) => x.day === d);
                          return (
                            <td key={d} className="ais-n">
                              {p ? (
                                <>
                                  빗나감 {pct(p.miss)}
                                  <span className={`ais-sub ${p.inRange ? 'ais-ok' : 'ais-lost'}`}>{p.inRange ? '✓ 범위 안' : '✕ 범위 밖'}</span>
                                </>
                              ) : (
                                '-'
                              )}
                            </td>
                          );
                        })}
                        <td className="ais-n">{m.next ? `빗나감 ${pct(m.next.miss)}` : '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="ais-help">
              “빗나감”은 예상과 실제의 차이를 실제 금액으로 나눈 값이에요. 작을수록 잘 맞은 거예요. 월초와 다음 달 예상은 “지난달과 비슷하다”고 보는 것보다 크게 낫지 않을 수 있어요.
            </p>
          </>
        ) : null}
      </details>
    </div>
  );
}
