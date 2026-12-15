'use client';

import MobileFilterRows from '@/components/MobileFilterRows';
import { HOME_REGIONS, PROVINCES, isSkipRegion, type ProvinceOrUnknown } from '@/lib/externalAs/region';

/** 업체 목록이 있을 때만 쓰는 보기: 업체 없는 시·도(기본) / 시·군까지 업체 없음 / 전체 */
export type GapView = 'province' | 'city' | 'all';

const VIEWS: { v: GapView; label: string }[] = [
  { v: 'province', label: '업체 없는 시·도' },
  { v: 'city', label: '시·군까지 업체 없음' },
  { v: 'all', label: '전체' },
];

/** 충청 같이 보기·시·도 칩·검색·(업체 목록이 있을 때) 보기 칩 — 값은 부르는 쪽이 들고 있음 */
export default function GapFilters({
  includeHome,
  onIncludeHome,
  query,
  onQuery,
  province,
  onProvince,
  vendorsReady,
  view,
  onView,
  available,
}: {
  includeHome: boolean;
  onIncludeHome: (v: boolean) => void;
  query: string;
  onQuery: (v: string) => void;
  province: ProvinceOrUnknown | null;
  onProvince: (p: ProvinceOrUnknown | null) => void;
  vendorsReady: boolean;
  view?: GapView;
  onView?: (v: GapView) => void;
  /** 칩으로 보일 시·도(거래처가 있는 것만 — 부르는 쪽이 표와 같은 목록을 넘김). 없으면 아래 기본 목록 */
  available?: ProvinceOrUnknown[];
}) {
  const shown: ProvinceOrUnknown[] = available ?? [
    // 서울·경기·인천은 칩도 없음(사용자 2026-12-15)
    ...PROVINCES.filter((p) => !isSkipRegion(p) && (includeHome || !(HOME_REGIONS as readonly string[]).includes(p))),
    '지역 모름',
  ];
  return (
    <div className="panel xa-filters xg-filters">
      <div className="search-row xa-search">
        <input
          type="search"
          value={query}
          placeholder="거래처 이름·시·군 검색"
          aria-label="검색"
          onChange={(e) => onQuery(e.target.value)}
        />
      </div>
      <MobileFilterRows>
        <div className="filter-row">
          <span className="filter-label">충청</span>
          <div className="chip-group">
            <button
              type="button"
              className={`chip${includeHome ? ' active' : ''}`}
              aria-pressed={includeHome}
              onClick={() => onIncludeHome(!includeHome)}
            >
              충청도 같이 보기
            </button>
          </div>
        </div>
        {vendorsReady && view && onView ? (
          <div className="filter-row">
            <span className="filter-label">보기</span>
            <div className="chip-group">
              {VIEWS.map((o) => (
                <button
                  key={o.v}
                  type="button"
                  className={`chip${view === o.v ? ' active' : ''}`}
                  aria-pressed={view === o.v}
                  onClick={() => onView(o.v)}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div className="filter-row">
          <span className="filter-label">시·도</span>
          <div className="chip-group">
            <button type="button" className={`chip${province === null ? ' active' : ''}`} aria-pressed={province === null} onClick={() => onProvince(null)}>
              전체
            </button>
            {shown.map((p) => (
              <button
                key={p}
                type="button"
                className={`chip${province === p ? ' active' : ''}`}
                aria-pressed={province === p}
                onClick={() => onProvince(province === p ? null : p)}
              >
                {p}
              </button>
            ))}
          </div>
        </div>
      </MobileFilterRows>
    </div>
  );
}
