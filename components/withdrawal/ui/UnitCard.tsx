'use client';

import { WITHDRAWAL_CATEGORIES, WITHDRAWAL_FIELD_MAX } from '@/lib/withdrawal/config';
import type { RentalCandidate, WithdrawalCategory } from '@/lib/withdrawal/types';
import RentalMatchBox, { type LookupView } from './RentalMatchBox';

export type UnitFields = {
  category: WithdrawalCategory | '';
  model: string;
  assetId: string;
  serial: string;
  broken: boolean;
  notInList: boolean;
};

/**
 * 기기 한 대 — 품목 칩 · 자산번호 · S/N · 모델명 · ☐ 고장 + 아래 임대리스트 찾기 결과(RentalMatchBox).
 * 값·찾기 상태는 부모(WithdrawalForm)가 가짐. problems = 보내기 전에 고칠 것(빨간 글).
 */
export default function UnitCard({
  index,
  unit,
  lookup,
  chosen,
  chosenProblem,
  showNoMatch,
  problems,
  canRemove,
  disabled = false,
  onChange,
  onRemove,
  onChoose,
  onUnchoose,
  onRetry,
  onShowNoMatch,
}: {
  index: number;
  unit: UnitFields;
  lookup: LookupView;
  chosen: RentalCandidate | null;
  chosenProblem: string | null;
  showNoMatch: boolean;
  problems: string[];
  canRemove: boolean;
  disabled?: boolean;
  onChange: (patch: Partial<UnitFields>) => void;
  onRemove: () => void;
  onChoose: (c: RentalCandidate) => void;
  onUnchoose: () => void;
  onRetry: () => void;
  onShowNoMatch: () => void;
}) {
  const n = index + 1;
  return (
    <div className={`wd-unit${problems.length ? ' has-problem' : ''}`} id={`wd-unit-${index}`}>
      <div className="wd-unit-head">
        <b className="wd-unit-no">{n}번 기기</b>
        <div className="wd-cat-chips" role="radiogroup" aria-label={`${n}번 기기 품목`}>
          {WITHDRAWAL_CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={unit.category === c}
              className={`chip${unit.category === c ? ' active' : ''}`}
              disabled={disabled}
              onClick={() => onChange({ category: c })}
            >
              {c}
            </button>
          ))}
        </div>
        {canRemove && (
          <button type="button" className="icon-btn danger wd-unit-x" onClick={onRemove} disabled={disabled} title="이 기기 빼기" aria-label={`${n}번 기기 빼기`}>
            ×
          </button>
        )}
      </div>

      <div className="wd-unit-fields">
        <label className="wd-field">
          <span>자산번호</span>
          <input
            value={unit.assetId}
            maxLength={WITHDRAWAL_FIELD_MAX.assetId}
            placeholder="예: A0001"
            autoCapitalize="characters"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            disabled={disabled}
            onChange={(e) => onChange({ assetId: e.target.value.toUpperCase() })}
          />
        </label>
        <label className="wd-field">
          <span>S/N</span>
          <input
            value={unit.serial}
            maxLength={WITHDRAWAL_FIELD_MAX.serial}
            placeholder="제조사 시리얼"
            autoCapitalize="characters"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            disabled={disabled}
            onChange={(e) => onChange({ serial: e.target.value })}
          />
        </label>
        <label className="wd-field wd-field-wide">
          <span>모델명</span>
          <input
            value={unit.model}
            maxLength={WITHDRAWAL_FIELD_MAX.model}
            placeholder="기록을 고르면 비어 있을 때 채워져요"
            autoComplete="off"
            disabled={disabled}
            onChange={(e) => onChange({ model: e.target.value })}
          />
        </label>
        <label className={`wd-check wd-broken${unit.broken ? ' on' : ''}`}>
          <input type="checkbox" checked={unit.broken} disabled={disabled} onChange={(e) => onChange({ broken: e.target.checked })} />
          <span>고장난 기기예요</span>
        </label>
      </div>

      <RentalMatchBox
        lookup={lookup}
        chosen={chosen}
        chosenProblem={chosenProblem}
        notInList={unit.notInList}
        showNoMatch={showNoMatch}
        disabled={disabled}
        onChoose={onChoose}
        onUnchoose={onUnchoose}
        onRetry={onRetry}
        onNotInList={(v) => onChange({ notInList: v })}
        onShowNoMatch={onShowNoMatch}
      />

      {problems.length > 0 && (
        <ul className="wd-unit-problems">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
