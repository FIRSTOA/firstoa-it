'use client';

import { Fragment } from 'react';
import { GEN_FAMILIES } from '@/lib/pcLifecycle/gens';
import type { StatusGroup } from '@/lib/pcLifecycle/types';
import { STATUS_COLUMNS, STATUS_GROUP_LABEL, sumLines, type GenLine } from '@/lib/pcLifecycle/view';

/** 표 ①에서 고른 칸 — gen: 세대 열쇠('' = 정보 확인 필요, '*' = 전체) · group: 상태 묶음('recovered' = 회수 뒤 대기, '*' = 합) */
export type StatusPick = { gen: string; group: StatusGroup | 'recovered' | '*' };

function Num({ n, on, onClick, label }: { n: number; on: boolean; onClick: () => void; label: string }) {
  if (n <= 0) return <span className="pcl-zero">-</span>;
  return (
    <button type="button" className={`pcl-num${on ? ' on' : ''}`} aria-pressed={on} aria-label={`${label} ${n}대 기기 보기`} onClick={onClick}>
      {n}
    </button>
  );
}

/** ① CPU 세대 × 상태 — 행 = 새 세대 → 옛 세대(체계별 머리줄), 마지막 줄 '정보 확인 필요', 맨 아래 합계. 숫자를 누르면 그 조건의 기기 목록 */
export default function GenStatusTable({
  lines,
  includeGone,
  pick,
  onPick,
}: {
  lines: readonly GenLine[];
  includeGone: boolean;
  pick: StatusPick | null;
  onPick: (p: StatusPick) => void;
}) {
  const cols = STATUS_COLUMNS.filter((c) => c !== 'gone' || includeGone);
  const width = cols.length + 2;
  const total = sumLines(lines);
  const isOn = (gen: string, group: StatusPick['group']) => pick !== null && pick.gen === gen && pick.group === group;

  const row = (g: GenLine, gen: string, cls: string) => (
    <tr key={`r-${gen}`} className={cls}>
      <td className="pcl-genname">{g.label}</td>
      {cols.map((c) => (
        <td key={c} className="pcl-n">
          <Num n={g.status[c]} on={isOn(gen, c)} label={`${g.label} ${STATUS_GROUP_LABEL[c]}`} onClick={() => onPick({ gen, group: c })} />
          {c === 'stock' && g.recovered > 0 ? (
            <button
              type="button"
              className={`pcl-recov${isOn(gen, 'recovered') ? ' on' : ''}`}
              aria-pressed={isOn(gen, 'recovered')}
              title="재고 중 비고 마지막 기록이 회수인 기기"
              onClick={() => onPick({ gen, group: 'recovered' })}
            >
              회수 뒤 {g.recovered}
            </button>
          ) : null}
        </td>
      ))}
      <td className="pcl-n pcl-total">
        <Num n={g.total} on={isOn(gen, '*')} label={`${g.label} 합`} onClick={() => onPick({ gen, group: '*' })} />
      </td>
    </tr>
  );

  const sure = lines.filter((g) => g.genKey !== null);
  const unknown = lines.find((g) => g.genKey === null);
  return (
    <div className="pcl-tablewrap">
      <table className="pcl-table pcl-st m-cards">
        <colgroup>
          <col className="pcl-c-name" />
          {cols.map((c) => (
            <col key={c} />
          ))}
          <col className="pcl-c-sum" />
        </colgroup>
        <thead>
          <tr>
            <th data-m="title">세대</th>
            {cols.map((c) => (
              <th key={c} className="pcl-n">
                {STATUS_GROUP_LABEL[c]}
              </th>
            ))}
            <th data-m="badge" className="pcl-n">
              합
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.length === 0 ? (
            <tr>
              <td colSpan={width} className="pcl-empty">
                보여 줄 PC 가 없어요.
              </td>
            </tr>
          ) : null}
          {GEN_FAMILIES.map((f) => {
            const fl = sure.filter((g) => g.family === f.family);
            if (fl.length === 0) return null;
            return (
              <Fragment key={f.family}>
                <tr className="pcl-fam">
                  <td colSpan={width}>{f.label}</td>
                </tr>
                {fl.map((g) => row(g, g.genKey ?? '', ''))}
              </Fragment>
            );
          })}
          {unknown ? row(unknown, '', 'pcl-unknown') : null}
        </tbody>
        {lines.length > 0 ? <tfoot>{row(total, '*', 'pcl-sumrow')}</tfoot> : null}
      </table>
    </div>
  );
}
