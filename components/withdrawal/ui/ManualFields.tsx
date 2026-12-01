'use client';

import { WITHDRAWAL_CONDITIONS, WITHDRAWAL_UNIT_NOTE_MAX } from '@/lib/withdrawal/config';
import { accessoriesFor } from '@/lib/withdrawal/confirmMatch';
import type { WithdrawalCategory, WithdrawalCondition } from '@/lib/withdrawal/types';

export type ManualValue = {
  condition: WithdrawalCondition;
  accessories: string[];
  note: string;
};

/**
 * 수기 칸 한 묶음(설계 P14) — 상태 [정상·고장·파손] · 부속품 칩(품목별) · 메모(100자).
 * 확인서 체크표(ConfirmChecklist)와 확인서 밖 기기 카드(UnitCard)가 같이 씀. 보여 주기만 — 값·저장은 부모.
 *
 * props
 * - category : 품목('' 이면 부속품 자리에 "품목을 먼저 골라 주세요")
 * - value    : { condition, accessories(고른 이름들), note }
 * - disabled : 보내는 중 등
 * - onChange : (patch) — 바뀐 칸만. accessories 는 목록 순서대로 정리된 새 배열
 */
export default function ManualFields({
  category,
  value,
  disabled = false,
  onChange,
}: {
  category: WithdrawalCategory | '';
  value: ManualValue;
  disabled?: boolean;
  onChange: (patch: Partial<ManualValue>) => void;
}) {
  const list = accessoriesFor(category);
  const toggle = (name: string) => {
    const has = value.accessories.includes(name);
    const next = has ? value.accessories.filter((a) => a !== name) : [...value.accessories, name];
    onChange({ accessories: list.filter((a) => next.includes(a)) });
  };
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
