'use client';

import { Fragment } from 'react';
import { GEN_FAMILIES } from '@/lib/pcLifecycle/gens';
import type { AgeBucket } from '@/lib/pcLifecycle/types';
import { AGE_BUCKETS, sumLines, type GenLine } from '@/lib/pcLifecycle/view';

/** 표 ②에서 고른 칸 — gen: 세대 열쇠('' = 정보 확인 필요, '*' = 전체) · bucket: 사용 기간 묶음('*' = 합) */
export type AgePick = { gen: string; bucket: AgeBucket | '*' };

function Num({ n, on, onClick, label }: { n: number; on: boolean; onClick: () => void; label: string }) {
  if (n <= 0) return <span className="pcl-zero">-</span>;
  return (
    <button type="button" className={`pcl-num${on ? ' on' : ''}`} aria-pressed={on} aria-label={`${label} ${n}대 기기 보기`} onClick={onClick}>
      {n}
    </button>
  );
}

function sourceText(g: GenLine): string {
  const parts: string[] = [];
  if (g.fromPurchase > 0) parts.push(`구매일 ${g.fromPurchase}`);
  if (g.fromDelivery > 0) parts.push(`처음 나간 날 ${g.fromDelivery}`);
  return parts.join(' · ');
}

/** ② 사용 기간 × 세대 — 행 = 세대, 칸 = 1년 단위 묶음 + 날짜 없음. 세대 이름 아래 작은 글 = 시작일 출처(구매일·처음 나간 날 대수) */
export default function GenAgeTable({ lines, pick, onPick }: { lines: readonly GenLine[]; pick: AgePick | null; onPick: (p: AgePick) => void }) {
  const width = AGE_BUCKETS.length + 2;
  const total = sumLines(lines);
  const isOn = (gen: string, bucket: AgePick['bucket']) => pick !== null && pick.gen === gen && pick.bucket === bucket;

  const row = (g: GenLine, gen: string, cls: string) => {
    const src = sourceText(g);
    return (
      <tr key={`a-${gen}`} className={cls}>
        <td className="pcl-genname">
          {g.label}
          {src ? <span className="pcl-sub pcl-block">{src}</span> : null}
        </td>
        {AGE_BUCKETS.map((b) => (
          <td key={b.key} className={`pcl-n${b.key === 'none' ? ' pcl-none' : ''}`}>
            <Num n={g.age[b.key]} on={isOn(gen, b.key)} label={`${g.label} ${b.label}`} onClick={() => onPick({ gen, bucket: b.key })} />
          </td>
        ))}
        <td className="pcl-n pcl-total">
          <Num n={g.total} on={isOn(gen, '*')} label={`${g.label} 합`} onClick={() => onPick({ gen, bucket: '*' })} />
        </td>
      </tr>
    );
  };

  const sure = lines.filter((g) => g.genKey !== null);
  const unknown = lines.find((g) => g.genKey === null);
  return (
    <div className="pcl-tablewrap">
      <table className="pcl-table pcl-age m-cards">
        <colgroup>
          <col className="pcl-c-name" />
          {AGE_BUCKETS.map((b) => (
            <col key={b.key} />
          ))}
          <col className="pcl-c-sum" />
        </colgroup>
        <thead>
          <tr>
            <th data-m="title">세대</th>
            {AGE_BUCKETS.map((b) => (
              <th key={b.key} className="pcl-n">
                {b.label}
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
