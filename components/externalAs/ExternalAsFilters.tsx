'use client';

import MobileFilterRows from '@/components/MobileFilterRows';
import type { ExternalAsFilter } from '@/lib/externalAs/rules';
import { EXTERNAL_AS_STATUSES } from '@/lib/externalAs/types';

const TEAMS: { v: ExternalAsFilter['team']; label: string }[] = [
  { v: 'all', label: '전체' },
  { v: 'it', label: 'IT' },
  { v: 'mfp', label: '복합기' },
];

const STATUS_CHIPS: { v: ExternalAsFilter['status']; label: string }[] = [
  { v: 'open', label: '진행중' },
  { v: 'all', label: '전체' },
  ...EXTERNAL_AS_STATUSES.map((s) => ({ v: s as ExternalAsFilter['status'], label: s })),
];

/** 팀·상태 칩, 업체 고르기, 검색칸 — 값은 부르는 쪽이 들고 있고 여기선 바뀐 값만 알림 */
export default function ExternalAsFilters({
  filter,
  vendors,
  onChange,
  disabled,
}: {
  filter: ExternalAsFilter;
  vendors: string[];
  onChange: (next: ExternalAsFilter) => void;
  disabled?: boolean;
}) {
  // 고른 업체가 목록에서 사라져도 고르기 칸이 거짓말하지 않게
  const vendorList = filter.vendor && !vendors.includes(filter.vendor) ? [filter.vendor, ...vendors] : vendors;
  return (
    <div className="panel xa-filters">
      <div className="search-row xa-search">
        <input
          type="search"
          value={filter.search}
          disabled={disabled}
          placeholder="번호(X-12)·고객사·담당자·모델·자산번호·증상 검색"
          aria-label="검색"
          onChange={(e) => onChange({ ...filter, search: e.target.value })}
        />
      </div>
      <MobileFilterRows>
        <div className="filter-row">
          <span className="filter-label">팀</span>
          <div className="chip-group">
            {TEAMS.map((t) => (
              <button
                key={t.v}
                type="button"
                className={`chip${filter.team === t.v ? ' active' : ''}`}
                disabled={disabled}
                aria-pressed={filter.team === t.v}
                onClick={() => onChange({ ...filter, team: t.v })}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <div className="filter-row">
          <span className="filter-label">상태</span>
          <div className="chip-group">
            {STATUS_CHIPS.map((s) => (
              <button
                key={s.v}
                type="button"
                className={`chip${filter.status === s.v ? ' active' : ''}`}
                disabled={disabled}
                aria-pressed={filter.status === s.v}
                onClick={() => onChange({ ...filter, status: s.v })}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <div className="filter-row">
          <span className="filter-label">업체</span>
          <select
            className="xa-select"
            value={filter.vendor}
            disabled={disabled}
            aria-label="유지보수업체"
            onChange={(e) => onChange({ ...filter, vendor: e.target.value })}
          >
            <option value="">전체 업체</option>
            {vendorList.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>
      </MobileFilterRows>
    </div>
  );
}
