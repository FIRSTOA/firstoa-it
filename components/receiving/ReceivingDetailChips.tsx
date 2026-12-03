'use client';

type Props = {
  category: string;
  /** 대수 많은 순, (구분 모름) 은 맨 끝 — 정렬은 넘기는 쪽에서 */
  chips: { bucket: string; units: number }[];
  selected: string[];
  onToggle: (bucket: string) => void;
  onClear: () => void;
};

/** 품목 하나를 골랐을 때 나오는 세부 구분 칩 — "27인치 12대" (여러 개 OR, '전체' 로 풀기) */
export default function ReceivingDetailChips({ category, chips, selected, onToggle, onClear }: Props) {
  return (
    <div className="panel rcv-detail-chips">
      <div className="filter-row" style={{ borderTop: 'none' }}>
        <div className="filter-label">{category} 세부</div>
        <div className="chip-group">
          <button type="button" className={`chip${selected.length === 0 ? ' active' : ''}`} onClick={onClear}>
            전체
          </button>
          {chips.map(({ bucket, units }) => (
            <button
              key={bucket}
              type="button"
              className={`chip${selected.includes(bucket) ? ' active' : ''}`}
              aria-pressed={selected.includes(bucket)}
              onClick={() => onToggle(bucket)}
            >
              {bucket}
              <span className="rcv-chip-n">{units}대</span>
            </button>
          ))}
          {chips.length === 0 && <span className="rcv-chip-empty">나눌 세부 구분이 아직 없어요.</span>}
        </div>
      </div>
    </div>
  );
}
