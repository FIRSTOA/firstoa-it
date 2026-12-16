'use client';

import { useMemo } from 'react';
import { aboutWon } from '@/lib/aiSubscription/outlookText';
import type { AiOutlookMove } from '@/lib/aiSubscription/outlookTypes';
import { mdText } from './aiSubShared';

/** 이 만큼(원)보다 작은 하루 변화는 "비슷해요" — 만 원 단위로 보여 주므로 만 원 미만은 구별이 안 됨 */
const SAME_BELOW = 10_000;

/**
 * 이번 달 움직임 — 날마다 저장된 예상이 전날보다 얼마로 바뀌었나. 같은 달 줄이 2개 이상일 때만 보임, 접어 둠.
 * 숫자는 저장된 값 그대로(여기서 새로 계산하는 것은 전날과의 차이뿐).
 */
export default function OutlookMoves({ moves, month }: { moves: readonly AiOutlookMove[]; month: string }) {
  const list = useMemo(() => {
    const mine = moves.filter((m) => m.month === month).sort((a, b) => (a.day < b.day ? -1 : 1));
    return mine
      .map((m, i) => {
        const before = i > 0 ? mine[i - 1] : null;
        const diff = before ? m.mid - before.mid : 0;
        const dir: 'up' | 'down' | 'same' | 'first' = !before ? 'first' : Math.abs(diff) < SAME_BELOW ? 'same' : diff > 0 ? 'up' : 'down';
        return { m, before, diff, dir };
      })
      .reverse();
  }, [moves, month]);

  if (list.length < 2) return null;
  return (
    <details className="ct-details ais-moves">
      <summary>이번 달 움직임 {list.length}일치</summary>
      <table className="m-cards ais-table ais-movetable">
        <thead>
          <tr>
            <th data-m="title" className="ais-w-day">
              날짜
            </th>
            <th data-m="badge" className="ais-n ais-w-money">
              그날 예상
            </th>
            <th data-m="inline">전날과 견주면</th>
            <th data-m="inline" className="ais-n ais-w-money">
              이미 낸 돈
            </th>
          </tr>
        </thead>
        <tbody>
          {list.map(({ m, before, diff, dir }) => (
            <tr key={m.day}>
              <td className="ais-num">{mdText(m.day)}</td>
              <td className="ais-n ais-num">{aboutWon(m.mid)}</td>
              <td>
                {dir === 'first' || !before ? (
                  <span className="ais-dim">처음 저장된 날</span>
                ) : (
                  <span className={dir === 'up' ? 'ais-mv-up' : dir === 'down' ? 'ais-mv-down' : 'ais-dim'}>
                    <b aria-hidden="true">{dir === 'up' ? '▲ ' : dir === 'down' ? '▼ ' : '＝ '}</b>
                    {dir === 'same' ? '비슷해요' : `${dir === 'up' ? '늘었어요' : '줄었어요'}(${aboutWon(Math.abs(diff))})`}
                    <span className="ais-sub">
                      {aboutWon(before.mid)} → {aboutWon(m.mid)}
                    </span>
                  </span>
                )}
              </td>
              <td className="ais-n ais-num">{m.paid === 0 ? '0원' : aboutWon(m.paid)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
