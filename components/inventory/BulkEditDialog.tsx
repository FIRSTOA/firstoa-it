'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import './bulkEdit.css';
import { useOverlayClose } from '@/lib/useOverlayClose';

/**
 * IT 재고 리스트 — 고른 기기를 한 번에 같은 값으로 바꾸는 창(위치 · 제조사 · 비고 덧붙이기).
 * 값 검사는 이 창이 안 함 — 부모가 순수 함수로 계산한 problem 을 그대로 보여 주기만.
 * .modal 안에서 fixed 가 갇히지 않게 document.body 로 그림(createPortal).
 */
export type BulkEditValues = {
  /** 빈 글자 = 그 칸은 안 바꿈 */
  location: string;
  brand: string;
  /** 비고 **맨 뒤에 덧붙일** 한 줄(덮어쓰기 아님) */
  historyAppend: string;
};

export type BulkEditDialogProps = {
  open: boolean;
  /** 고른 기기 수 */
  count: number;
  /** 한 번에 가능한 대수(PC 20 · 핸드폰 10) */
  max: number;
  values: BulkEditValues;
  /** 저장을 막는 까닭('' 이면 저장 가능) */
  problem: string;
  /** 미리 알리는 말(빨강 아님) */
  notes: string[];
  busy: boolean;
  onChange: (v: BulkEditValues) => void;
  onSave: () => void;
  onClose: () => void;
};

type FieldKey = keyof BulkEditValues;

const FIELDS: { key: FieldKey; label: string; hint: string; placeholder: string; maxLength: number }[] = [
  { key: 'location', label: '위치', hint: '예: A1 · B3 · 오버홀대기', placeholder: '새 위치', maxLength: 30 },
  { key: 'brand', label: '제조사', hint: '', placeholder: '새 제조사', maxLength: 60 },
  {
    key: 'historyAppend',
    label: '비고 뒤에 덧붙이기',
    hint: "지금 비고는 지우지 않고 맨 뒤에 ' / 적은 글' 로 붙여요",
    placeholder: '덧붙일 글',
    maxLength: 200,
  },
];

export default function BulkEditDialog({
  count,
  max,
  open,
  values,
  problem,
  notes,
  busy,
  onChange,
  onSave,
  onClose,
}: BulkEditDialogProps) {
  // 칸을 켜 두었는지(값이 비어도 켜 둘 수 있음)
  const [on, setOn] = useState<Record<FieldKey, boolean>>(() => ({
    location: values.location !== '',
    brand: values.brand !== '',
    historyAppend: values.historyAppend !== '',
  }));

  const dirty = values.location !== '' || values.brand !== '' || values.historyAppend !== '';
  const overlay = useOverlayClose(() => {
    if (!busy && !dirty) onClose();
  });

  if (!open || typeof document === 'undefined') return null;

  function toggle(key: FieldKey, next: boolean) {
    setOn((o) => ({ ...o, [key]: next }));
    if (!next && values[key] !== '') onChange({ ...values, [key]: '' });
  }

  return createPortal(
    <div className="modal-overlay open bed-overlay" {...overlay}>
      <form
        className="modal bed-modal"
        role="dialog"
        aria-label={`한 번에 바꾸기 ${count}대`}
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) onSave();
        }}
      >
        <h2>✎ 한 번에 바꾸기 — {count}대</h2>
        <div className="sub bed-sub">바꿀 칸만 체크해 값을 적어 주세요. 한 번에 {max}대까지 돼요.</div>

        {FIELDS.map((f) => (
          <div className="bed-field" key={f.key}>
            <label className="bed-check">
              <input
                type="checkbox"
                checked={on[f.key]}
                disabled={busy}
                onChange={(e) => toggle(f.key, e.target.checked)}
              />
              <span>{f.label}</span>
            </label>
            {on[f.key] && (
              <input
                className="bed-input"
                type="text"
                value={values[f.key]}
                maxLength={f.maxLength}
                placeholder={f.placeholder}
                disabled={busy}
                onChange={(e) => onChange({ ...values, [f.key]: e.target.value })}
              />
            )}
            {on[f.key] && f.hint && <small>{f.hint}</small>}
          </div>
        ))}

        {notes.map((n, i) => (
          <div className="bed-note" key={i}>
            {n}
          </div>
        ))}

        <div className="bed-warn">되돌리기 단추는 없어요. 잘못 바꾸면 기기마다 수정 창에서 되돌려야 해요.</div>

        {problem && (
          <div className="bed-problem" role="alert">
            {problem}
          </div>
        )}

        <div className="bed-actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
            취소
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? '바꾸는 중…' : `${count}대 바꾸기`}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
