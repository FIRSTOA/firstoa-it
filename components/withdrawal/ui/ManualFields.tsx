'use client';

import { WITHDRAWAL_CONDITIONS, WITHDRAWAL_STOCK_LOCATION_CHIPS, WITHDRAWAL_STOCK_LOCATION_MAX, WITHDRAWAL_UNIT_NOTE_MAX } from '@/lib/withdrawal/config';
import { accessoriesFor } from '@/lib/withdrawal/confirmMatch';
import { isPcCategory } from '@/lib/withdrawal/stockRules';
import type { WithdrawalCategory, WithdrawalCondition } from '@/lib/withdrawal/types';

export type ManualValue = {
  condition: WithdrawalCondition;
  accessories: string[];
  note: string;
  /** ③ IT재고 위치 — 주면 "재고 위치" 줄이 나옴(안 주면 그 줄 없음). stockWant false = `재고 안 바꿈` */
  stockWant?: boolean;
  stockLocation?: string;
};

/**
 * 수기 칸 한 묶음(설계 P14) — 상태 [정상·고장·파손] · 부속품 칩(품목별) · 재고 위치 · 메모(100자).
 * 확인서 체크표(ConfirmChecklist)와 확인서 밖 기기 카드(UnitCard)가 같이 씀. 보여 주기만 — 값·저장은 부모.
 *
 * props
 * - category : 품목('' 이면 부속품 자리에 "품목을 먼저 골라 주세요")
 * - value    : { condition, accessories, note, stockWant?, stockLocation? }
 * - disabled : 보내는 중 등
 * - onChange : (patch) — 바뀐 칸만. accessories 는 목록 순서대로 정리된 새 배열.
 *              재고 위치를 사람이 바꾸면 { stockWant, stockLocation } 이 옴(부모가 "직접 고침" 표시 — 상태를 바꿔도 안 따라가게)
 * - locationListId : 모니터 위치 칸의 <datalist> id(부모가 한 번만 그림 — 기기마다 목록을 또 그리지 않으려고)
 *
 * 재고 위치(사용자 답 2026-12-01): 데스크탑·노트북 = 칩만(오버홀대기·수리대기·재고 안 바꿈, 직접 적기 없음),
 * 모니터 = 선반 위치 글 칸(예 A1, 비우면 보낼 수 없음) + 재고 안 바꿈.
 */
export default function ManualFields({
  category,
  value,
  disabled = false,
  onChange,
  locationListId,
}: {
  category: WithdrawalCategory | '';
  value: ManualValue;
  disabled?: boolean;
  onChange: (patch: Partial<ManualValue>) => void;
  locationListId?: string;
}) {
  const list = accessoriesFor(category);
  const toggle = (name: string) => {
    const has = value.accessories.includes(name);
    const next = has ? value.accessories.filter((a) => a !== name) : [...value.accessories, name];
    onChange({ accessories: list.filter((a) => next.includes(a)) });
  };
  const showStock = value.stockWant !== undefined;
  const want = value.stockWant !== false;
  const location = value.stockLocation ?? '';
  const pc = category !== '' && isPcCategory(category);
  return (
    <div className="wd-cf-manual">
      <div className="wd-cf-mrow">
        <span className="wd-cf-mlabel">상태</span>
        <div className="wd-cf-chips" role="radiogroup" aria-label="기기 상태">
          {WITHDRAWAL_CONDITIONS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={value.condition === c}
              disabled={disabled}
              className={`chip wd-cf-chip${value.condition === c ? ` active tone-${c === '정상' ? 'good' : c === '고장' ? 'warn' : 'bad'}` : ''}`}
              onClick={() => onChange({ condition: c })}
            >
              {c}
            </button>
          ))}
        </div>
      </div>
      {(category === '' || list.length > 0) && (
      <div className="wd-cf-mrow">
        <span className="wd-cf-mlabel">같이 온 것</span>
        <div className="wd-cf-chips">
          {list.length === 0 && <span className="wd-cf-hint">품목을 먼저 골라 주세요</span>}
          {list.map((a) => {
            const on = value.accessories.includes(a);
            return (
              <button key={a} type="button" aria-pressed={on} disabled={disabled} className={`chip wd-cf-chip${on ? ' active' : ''}`} onClick={() => toggle(a)}>
                {on ? '✓ ' : ''}
                {a}
              </button>
            );
          })}
        </div>
      </div>
      )}
      {showStock && (
        <div className="wd-cf-mrow wd-stock-row">
          <span className="wd-cf-mlabel">재고 위치</span>
          {category === '' ? (
            <span className="wd-cf-hint">품목을 먼저 골라 주세요</span>
          ) : (
            <div className="wd-stock-ctl">
              <div className="wd-cf-chips" role="radiogroup" aria-label="IT재고 위치">
                {pc &&
                  WITHDRAWAL_STOCK_LOCATION_CHIPS.map((c) => {
                    const on = want && location === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        disabled={disabled}
                        className={`chip wd-cf-chip${on ? ` active tone-${c === '수리대기' ? 'warn' : 'good'}` : ''}`}
                        onClick={() => onChange({ stockWant: true, stockLocation: c })}
                      >
                        {c}
                      </button>
                    );
                  })}
                <button
                  type="button"
                  role="radio"
                  aria-checked={!want}
                  disabled={disabled}
                  className={`chip wd-cf-chip${!want ? ' active' : ''}`}
                  onClick={() => onChange({ stockWant: !want })}
                >
                  재고 안 바꿈
                </button>
              </div>
              {!pc && want && (
                <input
                  className="wd-stock-loc"
                  value={location}
                  list={locationListId}
                  maxLength={WITHDRAWAL_STOCK_LOCATION_MAX}
                  placeholder="선반 위치 — 예: A1"
                  aria-label="모니터 IT재고 위치"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={disabled}
                  onChange={(e) => onChange({ stockWant: true, stockLocation: e.target.value })}
                />
              )}
              {!want && <span className="wd-cf-hint">IT재고 위치·비고를 안 건드려요</span>}
            </div>
          )}
        </div>
      )}
      <label className="wd-cf-mrow wd-cf-note">
        <span className="wd-cf-mlabel">메모</span>
        <input
          value={value.note}
          maxLength={WITHDRAWAL_UNIT_NOTE_MAX}
          placeholder="예: 액정 깨짐, 어댑터 1개 없음"
          autoComplete="off"
          disabled={disabled}
          onChange={(e) => onChange({ note: e.target.value })}
        />
        <span className="wd-cf-count-note">
          {value.note.length}/{WITHDRAWAL_UNIT_NOTE_MAX}
        </span>
      </label>
    </div>
  );
}
