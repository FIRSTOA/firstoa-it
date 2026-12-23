'use client';

import type { ReactNode } from 'react';

/** 막대 색 — app/globals.css 변수만. 같은 뜻에는 늘 같은 색 (AS=indigo · 원격=amber · 나머지=회색+글자 라벨) */
export const C_MAIN = 'var(--indigo-600)';
export const C_SECOND = 'var(--amber-600)';
export const C_REST = 'var(--ink-400)';

export type Seg = { value: number; color: string; name: string };

export type BarRow = {
  key: string;
  label: string;
  segs: Seg[];
  /** 막대 길이 기준이 되는 숫자(보통 segs 합) */
  total: number;
  /** 이름 옆 작은 글씨 */
  note?: string;
  href?: string;
  tip?: string;
};

export function Legend({ items }: { items: { name: string; color: string }[] }) {
  return (
    <ul className="ist-legend" aria-label="색이 뜻하는 것">
      {items.map((x) => (
        <li key={x.name}>
          <i className="ist-dot" style={{ background: x.color }} aria-hidden="true" />
          {x.name}
        </li>
      ))}
    </ul>
  );
}

function Track({ segs, pct }: { segs: Seg[]; pct: number }) {
  const drawn = segs.filter((s) => s.value > 0);
  if (drawn.length === 0) return null;
  return (
    <span className="ist-hfill" style={{ width: `${Math.max(1.5, pct)}%` }}>
      {drawn.map((s) => (
        <i key={s.name} style={{ flexGrow: s.value, background: s.color }} />
      ))}
    </span>
  );
}

/** 가로 막대 목록 — 이름(왼쪽) · 막대 · 숫자(오른쪽, 늘 글자로 보임) */
export function HBars({ rows, emptyText, unit = '건' }: { rows: BarRow[]; emptyText: string; unit?: string }) {
  const max = Math.max(0, ...rows.map((r) => r.total));
  if (rows.length === 0 || (max === 0 && !rows.some((r) => r.note))) {
    return <p className="ist-empty">{emptyText}</p>;
  }
  return (
    <ul className="ist-hbars">
      {rows.map((r) => (
        <li key={r.key} title={r.tip}>
          <span className="ist-hname">
            {r.href ? <a href={r.href}>{r.label}</a> : r.label}
            {r.note ? <small>{r.note}</small> : null}
          </span>
          <span className="ist-htrack">
            <Track segs={r.segs} pct={max > 0 ? (r.total / max) * 100 : 0} />
          </span>
          <span className="ist-hnum">
            {r.total}
            <small>{unit}</small>
          </span>
        </li>
      ))}
    </ul>
  );
}

const PLOT_H = 160;

export function niceTop(max: number): number {
  if (max <= 4) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(max)));
  for (const m of [1, 2, 4, 5, 10]) if (m * p >= max) return m * p;
  return 10 * p;
}

/**
 * 세로 막대(PC) — 칸마다 쌓인 조각 + 마우스 올림 상자.
 * 핸드폰(≤640px)에서는 같은 값이 가로 막대 목록(숫자 글자 포함)으로 바뀜(CSS 로 둘 중 하나만 보임).
 */
export function VBars({
  rows,
  emptyText,
  mobileFirstNewest = true,
  names = false,
  axisTop,
}: {
  rows: BarRow[];
  emptyText: string;
  mobileFirstNewest?: boolean;
  /** 사람 이름 막대 — 라벨은 칸 폭에서 줄임표, 막대 위에 숫자 */
  names?: boolean;
  /** 두 그래프를 같은 눈금으로 맞출 때 넘기는 세로 축 최댓값 */
  axisTop?: number;
}) {
  const max = Math.max(0, ...rows.map((r) => r.total));
  if (rows.length === 0 || max === 0) return <p className="ist-empty">{emptyText}</p>;
  const top = axisTop && axisTop >= max ? axisTop : niceTop(max);
  const ticks = [0, top / 2, top];
  const step = !names && rows.length > 14 ? 5 : 1;
  const short = (l: string) => (names ? l : l.replace(/^\d{4}[-./]/, ''));
  const mobileRows = mobileFirstNewest ? [...rows].reverse() : rows;

  return (
    <>
      <div className={`ist-vplot ist-pc-only${names ? ' is-names' : ''}`}>
        <div className="ist-vaxis" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} style={{ bottom: `${(t / top) * PLOT_H}px` }}>
              {t}
            </span>
          ))}
        </div>
        <div className="ist-vcols">
          <div className="ist-vlines" aria-hidden="true">
            {ticks.map((t) => (
              <i key={t} style={{ bottom: `${(t / top) * PLOT_H}px` }} />
            ))}
          </div>
          {rows.map((r, i) => {
            const h = r.total > 0 ? Math.max(2, (r.total / top) * PLOT_H) : 0;
            const drawn = r.segs.filter((s) => s.value > 0);
            const gap = h >= drawn.length * 4 ? 2 : 0;
            return (
              <div key={r.key} className={`ist-vcol${i >= rows.length / 2 ? ' is-right' : ''}`} tabIndex={0} aria-label={r.tip ?? `${r.label} ${r.total}건`}>
                <span className="ist-varea">
                  {names ? <span className="ist-vval">{r.total}</span> : null}
                  {h > 0 ? (
                    <span className="ist-vbar" style={{ height: `${h}px`, gap: `${gap}px` }}>
                      {drawn.map((s) => (
                        <i key={s.name} style={{ flexGrow: s.value, background: s.color }} />
                      ))}
                    </span>
                  ) : null}
                </span>
                <span className="ist-vname">{i % step === 0 || i === rows.length - 1 ? short(r.label) : ''}</span>
                <span className="ist-vtip">
                  <b>{r.label}</b>
                  {r.segs.map((s) => (
                    <span key={s.name} className="ist-vtip-line">
                      <i className="ist-dot" style={{ background: s.color }} aria-hidden="true" />
                      {s.name} <b>{s.value}</b>
                    </span>
                  ))}
                  {r.note ? <span className="ist-vtip-note">{r.note}</span> : null}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="ist-mobile-only">
        <HBars rows={mobileRows} emptyText={emptyText} />
      </div>
    </>
  );
}

/** 사람 한 칸 = 막대 둘(원격 · IT). 각 막대는 S급(아래) + 그 밖(위) */
export type PairBar = { name: string; icon: string; done: number; top: number; topColor: string };
export type PairRow = {
  key: string;
  label: string;
  href?: string;
  note?: string;
  tip?: string;
  bars: PairBar[];
};

function pairSegs(b: PairBar): Seg[] {
  const t = Math.min(Math.max(b.top, 0), b.done);
  return [
    { value: t, color: b.topColor, name: 'S급 이상' },
    { value: Math.max(b.done - t, 0), color: C_REST, name: '그 밖' },
  ];
}

/**
 * 사람 한 칸에 막대 둘을 나란히(PC 세로) — 핸드폰은 사람마다 두 줄 가로 막대(숫자 글자 포함).
 * 세로 축은 모든 막대가 같은 눈금.
 */
export function PairBars({ rows, emptyText }: { rows: PairRow[]; emptyText: string }) {
  const max = Math.max(0, ...rows.flatMap((r) => r.bars.map((b) => b.done)));
  if (rows.length === 0 || max === 0) return <p className="ist-empty">{emptyText}</p>;
  const top = niceTop(max);
  const ticks = [0, top / 2, top];
  return (
    <>
      <div className="ist-vplot ist-pc-only is-names">
        <div className="ist-vaxis" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} style={{ bottom: `${(t / top) * PLOT_H}px` }}>
              {t}
            </span>
          ))}
        </div>
        <div className="ist-vcols">
          <div className="ist-vlines" aria-hidden="true">
            {ticks.map((t) => (
              <i key={t} style={{ bottom: `${(t / top) * PLOT_H}px` }} />
            ))}
          </div>
          {rows.map((r, i) => (
            <div key={r.key} className={`ist-vcol${i >= rows.length / 2 ? ' is-right' : ''}`} tabIndex={0} aria-label={r.tip ?? r.label}>
              <span className="ist-varea ist-pair">
                {r.bars.map((b) => {
                  const h = b.done > 0 ? Math.max(2, (b.done / top) * PLOT_H) : 0;
                  const drawn = pairSegs(b).filter((s) => s.value > 0);
                  const gap = h >= drawn.length * 4 ? 2 : 0;
                  return (
                    <span key={b.name} className="ist-pb">
                      <span className="ist-vval">{b.done}</span>
                      {h > 0 ? (
                        <span className="ist-vbar" style={{ height: `${h}px`, gap: `${gap}px` }}>
                          {drawn.map((s) => (
                            <i key={s.name} style={{ flexGrow: s.value, background: s.color }} />
                          ))}
                        </span>
                      ) : null}
                    </span>
                  );
                })}
              </span>
              <span className="ist-vname">{r.href ? <a href={r.href}>{r.label}</a> : r.label}</span>
              <span className="ist-vtip">
                <b>{r.label}</b>
                {r.bars.map((b) => {
                  const s = pairSegs(b);
                  return (
                    <span key={b.name} className="ist-vtip-line">
                      <i className="ist-dot" style={{ background: b.topColor }} aria-hidden="true" />
                      {b.icon} {b.name} <b>{b.done}</b> (S급 이상 <b>{s[0].value}</b>)
                    </span>
                  );
                })}
                {r.note ? <span className="ist-vtip-note">{r.note}</span> : null}
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="ist-mobile-only">
        <ul className="ist-pm">
          {rows.map((r) => (
            <li key={r.key} title={r.tip}>
              <span className="ist-hname">
                {r.href ? <a href={r.href}>{r.label}</a> : r.label}
                {r.note ? <small>{r.note}</small> : null}
              </span>
              {r.bars.map((b) => (
                <span key={b.name} className="ist-pm-line">
                  <span className="ist-pm-k">
                    {b.icon} {b.name}
                  </span>
                  <span className="ist-htrack">
                    <Track segs={pairSegs(b)} pct={(b.done / max) * 100} />
                  </span>
                  <span className="ist-hnum">
                    {b.done}
                    <small>건</small>
                  </span>
                </span>
              ))}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="ist-sub">
      <h4>{title}</h4>
      {children}
    </div>
  );
}
