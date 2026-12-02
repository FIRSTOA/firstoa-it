'use client';

import { WITHDRAWAL_CATEGORIES, WITHDRAWAL_FIELD_MAX } from '@/lib/withdrawal/config';
import type { RentalCandidate, WithdrawalCategory } from '@/lib/withdrawal/types';
import type { ReactNode } from 'react';
import ManualFields, { type ManualValue } from './ManualFields';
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
 *
 * 확인서 먼저(2026-12-01) 선택 props — 안 주면 예전 모양 그대로:
 * - manual      : 주면 ☐ 고장 칸 대신 수기 칸(상태·부속품·메모, ManualFields)이 나옴. { value, onChange(patch) }
 * - aboveSlot   : 칸들 위에 끼울 것(예: <ConfirmMatchBox/> "이 기기가 든 확인서")
 * - staleNotice : 임대리스트 찾기 결과 아래 P22 노란 안내(staleRentalNotice 결과)
 * - confirmNote : 확인서 밖 기기 꼬리표 글(예: "확인서에 없는 기기") — 헤드 오른쪽에 작게
 * - locationListId : 모니터 재고 위치 칸의 <datalist> id(ManualFields 로 그대로 넘김)
 *
 * 사진으로 기기 채우기(2026-12-02) 선택 props:
 * - photoNos     : 이 기기를 읽은 사진 번호들(1부터) → 머리에 `📷 3번 사진` 칩(누르면 onZoomPhoto(번호))
 * - photoNotes   : 사진 값이 적은 값과 다를 때 노란 줄들(예: "사진의 S/N: XYZ (적은 값과 다름)")
 * - vendorBadge  : 다른 업체 딱지 글(예: "△△물산")
 * - autoHead / skipReason / fix / onFix : RentalMatchBox 로 그대로 넘김(저절로 이음 머리·건너뛴 이유·오타 고치기)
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
  manual,
  aboveSlot,
  staleNotice,
  confirmNote,
  locationListId,
  photoNos,
  onZoomPhoto,
  photoNotes,
  vendorBadge,
  autoHead,
  skipReason,
  fix,
  onFix,
}: {
  /** 사진 읽기 선택 props — 안 주면 예전 모양 그대로 */
  photoNos?: number[];
  onZoomPhoto?: (photoNo: number) => void;
  photoNotes?: string[];
  vendorBadge?: string;
  autoHead?: string | null;
  skipReason?: string | null;
  fix?: { from: string; to: string } | null;
  onFix?: () => void;
  manual?: { value: ManualValue; onChange: (patch: Partial<ManualValue>) => void };
  aboveSlot?: ReactNode;
  staleNotice?: string | null;
  confirmNote?: string;
  locationListId?: string;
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
        {confirmNote && <span className="wd-badge tone-muted">{confirmNote}</span>}
        {vendorBadge && <span className="wd-badge tone-warn wd-unit-vendor">{vendorBadge}</span>}
        {photoNos?.map((no) => (
          <button
            key={no}
            type="button"
            className="wd-unit-photo"
            onClick={() => onZoomPhoto?.(no)}
            disabled={!onZoomPhoto}
            aria-label={`${no}번 사진 크게 보기`}
          >
            📷 {no}번 사진
          </button>
        ))}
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

      {aboveSlot}

      {photoNotes && photoNotes.length > 0 && (
        <div className="wd-match-warn wd-unit-photonote">
          {photoNotes.map((t) => (
            <div key={t}>📷 {t}</div>
          ))}
        </div>
      )}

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
        {!manual && (
          <label className={`wd-check wd-broken${unit.broken ? ' on' : ''}`}>
            <input type="checkbox" checked={unit.broken} disabled={disabled} onChange={(e) => onChange({ broken: e.target.checked })} />
            <span>고장난 기기예요</span>
          </label>
        )}
      </div>

      {manual && (
        <div className="wd-field-block">
          <ManualFields category={unit.category} value={manual.value} disabled={disabled} onChange={manual.onChange} locationListId={locationListId} />
        </div>
      )}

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
        staleNotice={staleNotice}
        autoHead={autoHead}
        skipReason={skipReason}
        fix={fix}
        onFix={onFix}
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
