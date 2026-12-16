'use client';

import { useMemo, useState } from 'react';
import { formatWon } from '@/lib/aiSubscription/money';
import type { AiMonthSummary } from '@/lib/aiSubscription/types';
import { AI_KINDS } from '@/lib/aiSubscription/vendors';
import { AI_SERIES, monthText, niceScale, noWonText, shortWon, stackMonth, sumText, type AiMonthStack, type AiStackItem } from './aiSubShared';

/** 그림 높이(px) — globals.css .ais-area 의 높이와 같게 */
const PLOT_H = 200;
/** 조각 사이 흰 틈 */
const GAP = 2;

const monthNo = (m: string) => Number(m.slice(5, 7));
const won = (n: number) => Math.round(n).toLocaleString('ko-KR');

/** 그 달 서비스별 금액 글 — 마우스 올림 상자·핸드폰 펼침이 같이 씀 */
function MonthDetail({ m }: { m: AiMonthStack }) {
  // 많이 나간 서비스부터(그림은 순서가 고정이지만 글은 큰 것부터가 읽기 쉬움)
  const items = [...m.items].sort((a, b) => b.won - a.won);
  const missing = noWonText(m.sum);
  return (
    <>
      {items.map((x) =>
        x.series.key === 'other' ? (
          // 회색 '그 밖' 은 안에 든 서비스를 이름대로 풀어 보여 줌
          x.parts.map((p) => <DetailLine key={p.key} color={x.series.color} name={p.name} won={p.won} unknown={p.won === 0 && p.noWonCount > 0} />)
        ) : (
          <DetailLine key={x.series.key} color={x.series.color} name={x.series.name} won={x.won} unknown={x.won === 0 && x.noWonCount > 0} />
        ),
      )}
      {m.items.length === 0 ? <span className="ais-tip-none">결제가 없어요</span> : null}
      {missing ? <span className="ais-tip-none">{missing}</span> : null}
    </>
  );
}
function DetailLine({ color, name, won: w, unknown }: { color: string; name: string; won: number; unknown: boolean }) {
  return (
    <span className="ais-tip-line">
      <i className="ais-dot" style={{ background: color }} aria-hidden="true" />
      <span className="ais-tip-name">{name}</span>
      <span className="ais-num">{unknown ? '원화 모름' : formatWon(w)}</span>
    </span>
  );
}

/** 막대 하나 — 서비스 조각을 아래부터 쌓음(순서 고정). 조각 사이는 테두리가 아니라 흰 틈 */
function Bar({ items, top }: { items: AiStackItem[]; top: number }) {
  const drawn = items.filter((x) => x.won > 0);
  const sum = drawn.reduce((s, x) => s + x.won, 0);
  if (sum <= 0) return null;
  const h = Math.max(2, (sum / top) * PLOT_H);
  // 아주 낮은 막대는 틈이 조각을 다 먹으므로 틈 없이
  const gap = h >= drawn.length * (GAP + 2) ? GAP : 0;
  return (
    <span className="ais-bar" style={{ height: `${h}px`, gap: `${gap}px` }}>
      {drawn.map((x) => (
        <i key={x.series.key} style={{ flexGrow: x.won, background: x.series.color }} />
      ))}
    </span>
  );
}

/**
 * 월별 막대(최근 12개월, 서비스별로 쌓음) + 같은 숫자 표. 차트 라이브러리 없음(CSS).
 * 핸드폰(≤640px)은 최근 6개월 가로 막대(합계만) — 누르면 그 달 서비스별 금액.
 */
export default function MonthBars({ months, thisMonth }: { months: readonly AiMonthSummary[]; thisMonth: string }) {
  const stacks = useMemo(() => months.map(stackMonth), [months]);
  const [open, setOpen] = useState('');

  const max = Math.max(0, ...stacks.map((m) => m.sum.won));
  const { top, ticks } = niceScale(max);
  // 막대 위 숫자는 이번 달과 가장 큰 달만(전부 적으면 글자가 겹침)
  const maxMonth = max > 0 ? stacks.find((m) => m.sum.won === max)?.month : undefined;
  const used = AI_SERIES.filter((s) => stacks.some((m) => m.items.some((x) => x.series.key === s.key)));
  const lost = stacks.reduce((n, m) => n + m.sum.noWonCount, 0);
  const estimated = stacks.some((m) => m.sum.estimated);
  const recent = stacks.slice(-6).reverse();
  const recentMax = Math.max(0, ...recent.map((m) => m.sum.won));

  return (
    <div className="ais-months">
      <ul className="ais-legend" aria-label="색이 뜻하는 서비스">
        {used.map((s) => (
          <li key={s.key}>
            <i className="ais-dot" style={{ background: s.color }} aria-hidden="true" />
            {s.name}
          </li>
        ))}
      </ul>

      <div className="ais-plot">
        <div className="ais-axis" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} style={{ bottom: `${(t / top) * PLOT_H}px` }}>
              {t === 0 ? '0' : shortWon(t)}
            </span>
          ))}
        </div>
        <div className="ais-cols">
          <div className="ais-lines" aria-hidden="true">
            {ticks.map((t) => (
              <i key={t} style={{ bottom: `${(t / top) * PLOT_H}px` }} />
            ))}
          </div>
          {stacks.map((m, i) => {
            const numbered = m.sum.won > 0 && (m.month === thisMonth || m.month === maxMonth);
            return (
              <button
                key={m.month}
                type="button"
                className={`ais-col${i >= stacks.length / 2 ? ' is-right' : ''}`}
                aria-label={`${monthText(m.month)} 합계 ${sumText(m.sum)}${noWonText(m.sum) ? ` — ${noWonText(m.sum)}` : ''}`}
              >
                <span className="ais-area">
                  {numbered ? (
                    <span className="ais-barnum" style={{ bottom: `${Math.max(2, (m.sum.won / top) * PLOT_H) + 4}px` }}>
                      {shortWon(m.sum.won)}
                    </span>
                  ) : null}
                  <Bar items={m.items} top={top} />
                </span>
                <span className="ais-colname">
                  {monthNo(m.month)}월{m.sum.noWonCount > 0 ? ' *' : ''}
                  <small>{m.month === thisMonth ? '오늘까지' : i === 0 || monthNo(m.month) === 1 ? m.month.slice(0, 4) : ''}</small>
                </span>
                <span className="ais-tip">
                  <span className="ais-tip-head">
                    <b>{monthText(m.month)}</b>
                    <b className="ais-num">{sumText(m.sum)}</b>
                  </span>
                  <MonthDetail m={m} />
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <ul className="ais-mbars">
        {recent.map((m) => (
          <li key={m.month}>
            <button type="button" aria-expanded={open === m.month} onClick={() => setOpen((v) => (v === m.month ? '' : m.month))}>
              <span className="ais-mbar-name">
                {monthNo(m.month)}월{m.sum.noWonCount > 0 ? ' *' : ''}
              </span>
              <span className="ais-mbar-track">
                {m.sum.won > 0 ? <i style={{ width: `${Math.max(1, (m.sum.won / recentMax) * 100)}%` }} /> : null}
              </span>
              <span className="ais-mbar-num ais-num">{m.sum.count === 0 ? '-' : m.sum.won > 0 ? shortWon(m.sum.won) : '모름'}</span>
              <span className="ais-mbar-caret" aria-hidden="true">
                {open === m.month ? '▴' : '▾'}
              </span>
            </button>
            {open === m.month ? (
              <div className="ais-mbar-detail">
                <MonthDetail m={m} />
              </div>
            ) : null}
          </li>
        ))}
      </ul>

      {estimated || lost > 0 ? (
        <p className="ais-help">
          {estimated ? '달러 결제는 결제한 날 환율로 어림잡은 원화예요(추정 포함). ' : ''}
          {lost > 0 ? `* 표시한 달은 원화를 알 수 없어 빠진 결제가 있어요(모두 ${lost}건).` : ''}
        </p>
      ) : null}

      <details className="ct-details">
        <summary>숫자로 보기(달 × 서비스, 단위 원)</summary>
        <div className="ais-tablewrap">
          <table className="m-cards ais-table ais-monthtable">
            <thead>
              <tr>
                <th data-m="title">달</th>
                {used.map((s) => (
                  <th key={s.key} className="ais-n">
                    {s.name}
                  </th>
                ))}
                <th data-m="badge" className="ais-n">
                  합계
                </th>
              </tr>
            </thead>
            <tbody>
              {[...stacks].reverse().map((m) => (
                <tr key={m.month}>
                  <td>{monthText(m.month)}</td>
                  {used.map((s) => (
                    <td key={s.key} className="ais-n">
                      <MonthCell item={m.items.find((x) => x.series.key === s.key)} />
                    </td>
                  ))}
                  <td className="ais-n">
                    <b className="ais-num">{m.sum.count === 0 ? '-' : m.sum.noWonCount === m.sum.count ? '원화 모름' : won(m.sum.won)}</b>
                    {noWonText(m.sum) ? <span className="ais-sub">{noWonText(m.sum)}</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/** 표 한 칸 — 같은 서비스에 구독·API 가 둘 다 있거나 '그 밖' 에 여럿이면 작은 글로 나눠 적음 */
function MonthCell({ item }: { item: AiStackItem | undefined }) {
  if (!item) return <>-</>;
  const part = (w: number, lost: number) => (w === 0 && lost > 0 ? '모름' : won(w));
  return (
    <>
      <span className="ais-num">{part(item.won, item.noWonCount)}</span>
      {item.parts.length > 1
        ? item.parts.map((p) => (
            <span key={p.key} className="ais-sub">
              {item.series.key === 'other' ? p.name : AI_KINDS[p.kind].short} {part(p.won, p.noWonCount)}
            </span>
          ))
        : null}
      {item.parts.length === 1 && item.series.key === 'other' ? <span className="ais-sub">{item.parts[0].name}</span> : null}
    </>
  );
}
