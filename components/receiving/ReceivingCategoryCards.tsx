'use client';

type Props = {
  /** 품목별 대수(기타주변기기는 수량 합) — 다른 필터는 그대로 두고 품목만 바꿨을 때 숫자 */
  cards: { category: string; units: number }[];
  selected: string[];
  onToggle: (category: string) => void;
  onClear: () => void;
};

/**
 * 입고 대장 품목 카드 — IT 재고 리스트(CategoryCards)와 같은 .category-card 모양.
 * 누르면 그 품목만 보기(여러 개 OR), 다시 누르면 풀림. 고른 게 있으면 아래에 '품목 전체 보기'.
 */
export default function ReceivingCategoryCards({ cards, selected, onToggle, onClear }: Props) {
  return (
    <div className="rcv-cards">
      <div className="category-cards">
        {cards.map(({ category, units }) => {
          const isActive = selected.includes(category);
          return (
            <button
              key={category}
              type="button"
              className={`category-card${isActive ? ' active' : ''}`}
              aria-pressed={isActive}
              onClick={() => onToggle(category)}
            >
              {isActive && (
                <span className="category-card-check" aria-hidden="true">
                  ✓
                </span>
              )}
              <div className="category-card-num">
                {units}
                <span className="rcv-cc-unit">대</span>
              </div>
              <div className="category-card-label">{category}</div>
            </button>
          );
        })}
      </div>
      {selected.length > 0 && (
        <button type="button" className="chip rcv-cards-clear" onClick={onClear}>
          ✕ 품목 전체 보기
        </button>
      )}
    </div>
  );
}
