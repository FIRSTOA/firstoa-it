'use client';

import { useEffect, useState } from 'react';
import type { ConsumableInput } from '@/lib/consumables';
import { useOverlayClose } from '@/lib/useOverlayClose';

/** 일괄로 바꿀 수 있는 칸 — 마진율을 고르면 줄마다 자기 구매단가로 판매단가를 다시 계산(구매단가 없는 줄은 판매단가 그대로) */
type BulkField = keyof ConsumableInput;

const FIELD_LABELS: Record<BulkField, string> = {
  gubun: '구분',
  spec: '사양',
  vendor: '매입처',
  purchasePrice: '구매단가',
  item: '품목',
  model: '모델명',
  manufacturer: '제조사',
  salePrice: '판매단가',
  margin: '마진율(%)',
  internetPrice: '인터넷가격',
  note: '비고',
};

const BASE_ORDER: BulkField[] = [
  'gubun',
  'spec',
  'vendor',
  'purchasePrice',
  'item',
  'model',
  'manufacturer',
  'salePrice',
  'margin',
  'internetPrice',
];

type FormState = Record<BulkField, string>;

function blank<T>(value: T): Record<BulkField, T> {
  return [...BASE_ORDER, 'note' as const].reduce(
    (acc, key) => {
      acc[key] = value;
      return acc;
    },
    {} as Record<BulkField, T>,
  );
}

type Props = {
  open: boolean;
  pending: boolean;
  count: number;
  onClose: () => void;
  onSave: (patch: Partial<ConsumableInput>) => void;
};

/** 체크된 필드만 선택된 건들에 한꺼번에 적용합니다(체크 안 한 필드는 각 건 값 그대로 유지). */
export default function ConsumablesBulkEditModal({ open, pending, count, onClose, onSave }: Props) {
  const [enabled, setEnabled] = useState<Record<BulkField, boolean>>(() => blank(false));
  const [form, setForm] = useState<FormState>(() => blank(''));

  useEffect(() => {
    if (open) {
      setEnabled(blank(false));
      setForm(blank(''));
    }
  }, [open]);

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!pending) {
      onClose();
    }
  });

  if (!open) return null;

  const order: BulkField[] = [...BASE_ORDER, 'note'];
  const anyEnabled = order.some((key) => enabled[key]);

  function toggle(key: BulkField) {
    setEnabled((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function set(key: BulkField, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function handleSave() {
    const patch: Partial<ConsumableInput> = {};
    for (const key of order) {
      if (enabled[key]) patch[key] = form[key].trim();
    }
    onSave(patch);
  }

  return (
    <div className="modal-overlay open" {...overlay}>
      <div className="modal" style={{ width: '480px' }}>
        <h2>일괄 수정</h2>
        <div className="sub">
          선택한 {count}건에 체크한 항목만 같은 값으로 적용돼요. 나머지 값은 그대로 유지돼요. 판매단가나 구매단가를 바꾸면 마진율은 줄마다 다시 계산돼요. 마진율을 고르면 줄마다 자기 구매단가로 판매단가가 계산돼요(마진율과 판매단가를 같이 고르면 마진율이 우선).
        </div>

        <div style={{ display: 'grid', gap: '8px', marginTop: '14px', maxHeight: '55vh', overflowY: 'auto' }}>
          {order.map((key) => (
            <div key={key} style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', width: '100px', flexShrink: 0 }}>
                <input type="checkbox" checked={enabled[key]} onChange={() => toggle(key)} />
                <span style={{ fontSize: '12.5px', fontWeight: 700 }}>{FIELD_LABELS[key]}</span>
              </label>
              <div style={{ flex: 1 }}>
                <input
                  value={form[key]}
                  onChange={(e) => set(key, e.target.value)}
                  disabled={!enabled[key]}
                  placeholder={key === 'note' ? '예: 12/5 대표님 측정' : key === 'margin' ? '예: 30' : undefined}
                />
              </div>
            </div>
          ))}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={pending}>
            취소
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={pending || !anyEnabled}>
            {pending ? '적용 중…' : `${count}건에 적용`}
          </button>
        </div>
      </div>
    </div>
  );
}
