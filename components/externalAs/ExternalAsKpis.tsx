'use client';

import type { ExternalAsFilter } from '@/lib/externalAs/rules';
import type { ExternalAsKpis } from '@/lib/externalAs/types';

type Card = ExternalAsFilter['card'];

type Item = {
  card: Card;
  label: string;
  num: number;
  sub?: string;
  tone: '' | 'bad' | 'warn';
};

/** 숫자 카드 5개 — 누르면 그 거름(진행중 카드는 거름 풀기). 보여 주기만, 계산은 부르는 쪽(computeKpis) */
export default function ExternalAsKpiCards({ kpis, active, onPick }: { kpis: ExternalAsKpis; active: Card; onPick: (card: Card) => void }) {
  const items: Item[] = [
    { card: '', label: '진행중', num: kpis.open, sub: `업체 접수 전 ${kpis.openBeforeSent}`, tone: '' },
    { card: 'late', label: '7일 이상 지연', num: kpis.late, tone: kpis.late > 0 ? 'bad' : '' },
    { card: 'happy', label: '해피콜 대기', num: kpis.happyCallWait, tone: kpis.happyCallWait > 0 ? 'warn' : '' },
    { card: 'billing', label: '청구 대기', num: kpis.billingWait, tone: kpis.billingWait > 0 ? 'warn' : '' },
    { card: 'month', label: '이번 달 요청', num: kpis.thisMonth, sub: `전체 ${kpis.total}`, tone: '' },
  ];
  return (
    <div className="xa-kpis" role="group" aria-label="숫자 카드">
      {items.map((it) => {
        const on = active === it.card;
        return (
          <button
            key={it.label}
            type="button"
            className={`stat-card xa-kpi${on ? ' active' : ''}${it.tone ? ` tone-${it.tone}` : ''}`}
            aria-pressed={on}
            onClick={() => onPick(it.card)}
          >
            <div className="stat-num">{it.num}</div>
            <div className="stat-label">{it.label}</div>
            {it.sub ? <div className="xa-kpi-sub">{it.sub}</div> : null}
          </button>
        );
      })}
    </div>
  );
}
