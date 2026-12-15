'use client';

import type { GapKpis as GapKpisData } from '@/lib/externalAs/gap';

function Card({ num, label, sub, tone }: { num: number; label: string; sub?: string; tone?: 'bad' | 'warn' }) {
  return (
    <div className={`stat-card xg-kpi${tone ? ` tone-${tone}` : ''}`}>
      <div className="stat-num">{num}</div>
      <div className="stat-label">{label}</div>
      {sub ? <div className="xa-kpi-sub">{sub}</div> : null}
    </div>
  );
}

/** 업체 없는 지역 숫자 카드 — 업체 목록 전(①)은 2개, 후(②)는 4개. 계산은 부르는 쪽(gapKpis) */
export default function GapKpis({ kpis, vendorsReady }: { kpis: GapKpisData; vendorsReady: boolean }) {
  return (
    <div className={`xg-kpis ${vendorsReady ? 'four' : 'two'}`} role="group" aria-label="숫자 카드">
      <Card num={kpis.customersOutside} label="충청·수도권 밖 IT 거래처" sub={`기기 ${kpis.devicesOutside}대`} />
      {vendorsReady ? (
        <>
          <Card
            num={kpis.regionsWithoutPc ?? 0}
            label="PC 업체 없는 시·도"
            sub="곳"
            tone={(kpis.regionsWithoutPc ?? 0) > 0 ? 'bad' : undefined}
          />
          <Card
            num={kpis.customersWithoutPc ?? 0}
            label="그 지역 거래처"
            sub={`기기 ${kpis.devicesWithoutPc ?? 0}대`}
            tone={(kpis.customersWithoutPc ?? 0) > 0 ? 'bad' : undefined}
          />
        </>
      ) : null}
      <Card num={kpis.unknownRegion} label="지역 모름" sub="시·도를 못 읽은 거래처" tone={kpis.unknownRegion > 0 ? 'warn' : undefined} />
    </div>
  );
}
