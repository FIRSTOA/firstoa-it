'use client';

import { useEffect, useState } from 'react';
import { lookupInternetPrice } from '@/app/consumables/actions';
import {
  computeMarginPercent,
  consumableInputOf,
  type ConsumableField,
  type ConsumableInput,
  type ConsumableItem,
} from '@/lib/consumables';

function isSame(a: ConsumableInput, b: ConsumableInput): boolean {
  return (Object.keys(a) as (keyof ConsumableInput)[]).every((key) => a[key] === b[key]);
}

type RowProps = {
  item: ConsumableItem;
  fields: ConsumableField[];
  disabled: boolean;
  selected: boolean;
  onToggleSelect: (rowNumber: number) => void;
  onInlineSave: (item: ConsumableItem, entry: ConsumableInput) => void;
  onEdit: (item: ConsumableItem) => void;
  onDelete: (item: ConsumableItem) => void;
};

const BASE_FIELDS: ConsumableField[] = [
  'gubun',
  'spec',
  'item',
  'model',
  'manufacturer',
  'vendor',
  'purchasePrice',
  'salePrice',
  'margin',
  'internetPrice',
];

/**
 * 마진은 입력칸이 아님 — 구매·판매단가를 바꾸면 서버가 다시 계산해 씀(시트 수식 줄은 시트가 계산).
 * 화면엔 단가를 고친 줄만 미리 계산값을 보여 줌(수식 줄은 저장 뒤 시트 값).
 */
function marginShown(item: ConsumableItem, form: ConsumableInput): string {
  if (item.formulaFields.includes('margin')) return item.margin;
  const priceChanged = form.purchasePrice !== item.purchasePrice || form.salePrice !== item.salePrice;
  return priceChanged ? computeMarginPercent(form.purchasePrice, form.salePrice) : item.margin;
}

function ConsumableRow({ item, fields, disabled, selected, onToggleSelect, onInlineSave, onEdit, onDelete }: RowProps) {
  const [form, setForm] = useState<ConsumableInput>(() => consumableInputOf(item));
  const [priceSearching, setPriceSearching] = useState(false);
  const [priceSearchError, setPriceSearchError] = useState('');

  useEffect(() => {
    setForm(consumableInputOf(item));
  }, [item]);

  async function handleLookupPrice() {
    setPriceSearching(true);
    setPriceSearchError('');
    try {
      const result = await lookupInternetPrice(form.item, form.model, form.manufacturer);
      if (!result.ok) {
        setPriceSearchError(result.error);
        return;
      }
      const next = { ...form, internetPrice: result.source ? `${result.price} (${result.source})` : result.price };
      setForm(next);
      onInlineSave(item, next);
    } finally {
      setPriceSearching(false);
    }
  }

  function set(key: keyof ConsumableInput, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function handleBlur() {
    // 마진은 보내는 값에 안 넣음(열 때 값 그대로) — 단가가 바뀌면 서버가 다시 계산해 씀
    const next = { ...form, margin: item.margin };
    if (isSame(next, consumableInputOf(item))) return;
    onInlineSave(item, next);
  }

  return (
    <tr>
      <td>
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggleSelect(item.rowNumber)}
          aria-label={`${item.item || item.rowNumber} 선택`}
        />
      </td>
      {fields.map((key) => {
        const locked = item.formulaFields.includes(key);
        if (key === 'margin') {
          return (
            <td key={key}>
              <span
                style={{ display: 'inline-block', padding: '4px 6px', color: 'var(--ink-500)' }}
                title={locked ? '시트 자동 계산(수식) — 단가를 바꾸면 시트가 다시 계산해요' : '구매·판매단가로 자동 계산돼요'}
              >
                {marginShown(item, form)}
                {locked && marginShown(item, form) ? ' ƒ' : ''}
              </span>
            </td>
          );
        }
        if (key === 'internetPrice') {
          return (
            <td key={key}>
              <div>
                <div style={{ display: 'flex', gap: '4px' }}>
                  <input
                    className="inline-cell-input"
                    value={form[key]}
                    onChange={(e) => set(key, e.target.value)}
                    onBlur={handleBlur}
                    disabled={disabled || locked}
                    title={locked ? '시트 자동 계산(수식) 칸이라 앱에서 못 바꿔요' : undefined}
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    title="품목조회"
                    disabled={disabled || locked || priceSearching}
                    onClick={handleLookupPrice}
                  >
                    {priceSearching ? '…' : '🔍'}
                  </button>
                </div>
                {priceSearchError && (
                  <div style={{ fontSize: '10.5px', color: 'var(--red-600)' }}>{priceSearchError}</div>
                )}
              </div>
            </td>
          );
        }
        return (
          <td key={key}>
            <input
              className="inline-cell-input"
              value={form[key]}
              onChange={(e) => set(key, e.target.value)}
              onBlur={handleBlur}
              disabled={disabled || locked}
              title={locked ? '시트 자동 계산(수식) 칸이라 앱에서 못 바꿔요' : undefined}
              placeholder={key === 'note' ? '예: 12/5 대표님 측정' : undefined}
            />
          </td>
        );
      })}
      <td>
        <div className="row-actions">
          <button type="button" className="icon-btn" title="수정" disabled={disabled} onClick={() => onEdit(item)}>
            ✎
          </button>
          <button
            type="button"
            className="icon-btn danger"
            title="삭제"
            disabled={disabled}
            onClick={() => onDelete(item)}
          >
            🗑
          </button>
        </div>
      </td>
    </tr>
  );
}

type Props = {
  items: ConsumableItem[];
  disabled: boolean;
  /** 시트에 '비고' 머리칸이 있을 때만 비고 칸을 보여 줌 */
  noteColumn: boolean;
  selectedRows: Set<number>;
  onToggleSelect: (rowNumber: number) => void;
  onToggleSelectAll: () => void;
  onInlineSave: (item: ConsumableItem, entry: ConsumableInput) => void;
  onEdit: (item: ConsumableItem) => void;
  onDelete: (item: ConsumableItem) => void;
};

export default function ConsumablesTable({
  items,
  disabled,
  noteColumn,
  selectedRows,
  onToggleSelect,
  onToggleSelectAll,
  onInlineSave,
  onEdit,
  onDelete,
}: Props) {
  const allSelected = items.length > 0 && items.every((c) => selectedRows.has(c.rowNumber));
  const fields: ConsumableField[] = noteColumn ? [...BASE_FIELDS, 'note'] : BASE_FIELDS;

  return (
    <div className="panel" style={{ paddingTop: '6px' }}>
      {/* 핸드폰에선 카드(m-cards) — data-m 은 components/MobileTableCards.tsx 참고 */}
      <table className="m-cards">
        <thead>
          <tr>
            <th style={{ width: '32px' }} data-m="check">
              <input type="checkbox" checked={allSelected} onChange={onToggleSelectAll} aria-label="전체 선택" />
            </th>
            <th>구분</th>
            <th data-m="sub">사양</th>
            <th>품목</th>
            <th data-m="title">모델명</th>
            <th>제조사</th>
            <th>매입처</th>
            <th>구매단가</th>
            <th>판매단가</th>
            <th>마진</th>
            <th>인터넷가격</th>
            {noteColumn && (
              <th data-m="full" style={{ minWidth: '160px' }}>
                비고
              </th>
            )}
            <th style={{ width: '70px' }} data-m="actions" />
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <ConsumableRow
              key={item.rowNumber}
              item={item}
              fields={fields}
              disabled={disabled}
              selected={selectedRows.has(item.rowNumber)}
              onToggleSelect={onToggleSelect}
              onInlineSave={onInlineSave}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          ))}
        </tbody>
      </table>
      {items.length === 0 && (
        <div className="empty-state">
          <div>🧰</div>
          <div>조건에 맞는 소모품이 없어요. 검색어를 조정하거나 새로 등록해 보세요.</div>
        </div>
      )}
    </div>
  );
}
