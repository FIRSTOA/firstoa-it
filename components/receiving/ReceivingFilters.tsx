'use client';

import MobileFilterRows from '@/components/MobileFilterRows';
import { RECEIVING_KINDS, type ReceivingFilters as Filters } from '@/lib/receiving';

type Props = {
  filters: Filters;
  searchTerm: string;
  onSearchChange: (value: string) => void;
  onKindChange: (value: string | null) => void;
  /** 예전 품목 칩 줄용 — 이제 안 씀(품목 카드로 대체). 연결하는 쪽이 넘겨도 되고 안 넘겨도 됨 */
  onCategoryChange?: (value: string | null) => void;
  onOpenPurchaseEntry: () => void;
};

export default function ReceivingFilters({
  filters,
  searchTerm,
  onSearchChange,
  onKindChange,
  onOpenPurchaseEntry,
}: Props) {
  return (
    <div className="panel">
      <div className="search-row">
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="자산번호 / 모델명 / 브랜드 / 발주처 검색"
        />
      </div>
      <MobileFilterRows>
      <div className="filter-row" style={{ borderTop: 'none' }}>
        <div className="filter-label">유형</div>
        <div className="chip-group">
          <button
            type="button"
            className={`chip${!filters.kind ? ' active' : ''}`}
            onClick={() => onKindChange(null)}
          >
            전체
          </button>
          <button
            type="button"
            className="chip"
            onClick={onOpenPurchaseEntry}
            title="실제 매입 확정 전표를 입력하면 구매입고예정 건이 자동으로 생겨요."
          >
            📝 구매입력
          </button>
          {RECEIVING_KINDS.map((kind) => (
            <button
              type="button"
              key={kind}
              className={`chip${filters.kind === kind ? ' active' : ''}`}
              onClick={() => onKindChange(filters.kind === kind ? null : kind)}
            >
              {kind}
            </button>
          ))}
        </div>
      </div>
      {/* 품목은 위 품목 카드(ReceivingCategoryCards)로 고름 */}
      </MobileFilterRows>
    </div>
  );
}
