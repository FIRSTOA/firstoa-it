'use client';

export type ExternalAsTab = 'list' | 'vendors' | 'gap';

const TABS: { v: ExternalAsTab; icon: string; long: string; short: string }[] = [
  { v: 'list', icon: '📋', long: '이관 목록', short: '목록' },
  { v: 'vendors', icon: '🏢', long: '유지보수업체', short: '업체' },
  { v: 'gap', icon: '🗺️', long: '업체 없는 지역', short: '업체 없음' },
];

/** 탭 줄 — 보여 주기만. 개수가 null 이면(아직 못 읽음) 숫자를 안 보임 */
export default function ExternalAsTabs({
  tab,
  counts,
  onTab,
}: {
  tab: ExternalAsTab;
  counts: { list: number | null; vendors: number | null };
  onTab: (t: ExternalAsTab) => void;
}) {
  return (
    <div className="xa-tabs" role="tablist" aria-label="외부AS이관 보기">
      {TABS.map((t) => {
        const on = tab === t.v;
        const n = t.v === 'list' ? counts.list : t.v === 'vendors' ? counts.vendors : null;
        return (
          <button
            key={t.v}
            type="button"
            role="tab"
            aria-selected={on}
            className={`xa-tab${on ? ' active' : ''}`}
            onClick={() => onTab(t.v)}
          >
            <span className="xa-tab-icon" aria-hidden="true">
              {t.icon}
            </span>
            <span className="xa-tab-long">{t.long}</span>
            <span className="xa-tab-short">{t.short}</span>
            {n !== null ? <span className="xa-tab-n">{n}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
