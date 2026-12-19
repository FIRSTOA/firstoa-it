'use client';

import { useEffect, useState } from 'react';
import { lookupInternetPrice } from '@/app/consumables/actions';
import {
  consumableInputOf,
  type ConsumableField,
  type ConsumableInput,
  type ConsumableItem,
} from '@/lib/consumables';
import { formatWon, parseWon } from '@/lib/consumablesFormat';
import { marginText, parseMargin, sellFromMargin } from '@/lib/consumablesMargin';
import './consumables.css';

function isSame(a: ConsumableInput, b: ConsumableInput): boolean {
  return (Object.keys(a) as (keyof ConsumableInput)[]).every((key) => a[key] === b[key]);
}

const FIELDS: ConsumableField[] = [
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
  'note',
];

/** 구매·판매단가 글자 → 마진율 글자(못 구하면 '') — 화면·서버가 같은 순수 함수(lib/consumablesMargin.ts)를 씀 */
function marginOfForm(form: ConsumableInput): string {
  const buy = parseWon(form.purchasePrice);
  const sell = parseWon(form.salePrice);
  return buy.ok && sell.ok ? marginText(buy.value, sell.value) : '';
}

function buyUsable(form: ConsumableInput): boolean {
  const buy = parseWon(form.purchasePrice);
  return buy.ok && buy.value !== null && buy.value > 0;
}

type RowProps = {
  item: ConsumableItem;
  disabled: boolean;
  selected: boolean;
  onToggleSelect: (id: string) => void;
  onInlineSave: (item: ConsumableItem, entry: ConsumableInput) => void;
  onEdit: (item: ConsumableItem) => void;
  onDelete: (item: ConsumableItem) => void;
};

function ConsumableRow({ item, disabled, selected, onToggleSelect, onInlineSave, onEdit, onDelete }: RowProps) {
  const [form, setForm] = useState<ConsumableInput>(() => consumableInputOf(item));
  const [marginInput, setMarginInput] = useState(item.marginShown);
  const [marginDirty, setMarginDirty] = useState(false);
  const [priceSearching, setPriceSearching] = useState(false);
  const [priceSearchError, setPriceSearchError] = useState('');

  useEffect(() => {
    setForm(consumableInputOf(item));
    setMarginInput(item.marginShown);
    setMarginDirty(false);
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
      onInlineSave(item, marginDirty ? { ...next, margin: marginInput } : next);
    } finally {
      setPriceSearching(false);
    }
  }

  function set(key: keyof ConsumableInput, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  /** 단가(구매·판매)를 고치면 마진율은 두 단가로 다시 계산해 보여 줌(직접 고친 마진율 표시는 버림) */
  function setPrice(key: 'purchasePrice' | 'salePrice', value: string) {
    const next = { ...form, [key]: value };
    setForm(next);
    setMarginDirty(false);
    setMarginInput(marginOfForm(next));
  }

  /** 마진율을 고치면 구매단가로 판매단가를 되계산해 바로 보여 줌(저장 때 서버가 같은 식으로 다시 계산). 구매단가가 없으면 판매단가는 그대로 */
  function setMargin(value: string) {
    setMarginInput(value);
    setMarginDirty(value.trim() !== item.marginShown && value.trim() !== marginOfForm(form));
    const buy = parseWon(form.purchasePrice);
    const m = parseMargin(value);
    if (buy.ok && buy.value && m !== null) {
      const sell = sellFromMargin(buy.value, m);
      if (sell !== null) set('salePrice', formatWon(sell));
    }
  }

  function handleBlur() {
    const entry: ConsumableInput = { ...form, margin: marginDirty ? marginInput.trim() : '' };
    if (isSame({ ...entry, margin: '' }, consumableInputOf(item))) return;
    onInlineSave(item, entry);
  }

  return (
    <tr>
      <td>
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggleSelect(item.id)}
          aria-label={`${item.item || item.model || '소모품'} 선택`}
        />
      </td>
      {FIELDS.map((key) => {
        if (key === 'margin') {
          return (
            <td key={key}>
              <div className="cs-margin">
                <input
                  className="inline-cell-input"
                  inputMode="decimal"
                  value={marginInput}
                  onChange={(e) => setMargin(e.target.value)}
                  onBlur={handleBlur}
                  disabled={disabled}
                  placeholder="—"
                  aria-label="마진율"
                  title="마진율(%) = (판매단가 − 구매단가) ÷ 구매단가. 고치면 판매단가가 따라 바뀌어요"
                />
              </div>
              {!buyUsable(form) && <div className="cs-hint">구매단가를 적으면 마진율이 나와요</div>}
            </td>
          );
        }
        if (key === 'purchasePrice' || key === 'salePrice') {
          return (
            <td key={key}>
              <input
                className="inline-cell-input"
                value={form[key]}
                onChange={(e) => setPrice(key, e.target.value)}
                onBlur={handleBlur}
                disabled={disabled}
              />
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
                    disabled={disabled}
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    title="품목조회"
                    disabled={disabled || priceSearching}
                    onClick={handleLookupPrice}
                  >
                    {priceSearching ? '…' : '🔍'}
                  </button>
                </div>
                {priceSearchError && <div style={{ fontSize: '10.5px', color: 'var(--red-600)' }}>{priceSearchError}</div>}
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
              disabled={disabled}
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
          <button type="button" className="icon-btn danger" title="삭제" disabled={disabled} onClick={() => onDelete(item)}>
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
  selectedRows: Set<string>;
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: () => void;
  onInlineSave: (item: ConsumableItem, entry: ConsumableInput) => void;
  onEdit: (item: ConsumableItem) => void;
  onDelete: (item: ConsumableItem) => void;
};

export default function ConsumablesTable({
  items,
  disabled,
  selectedRows,
  onToggleSelect,
  onToggleSelectAll,
  onInlineSave,
  onEdit,
  onDelete,
}: Props) {
  const allSelected = items.length > 0 && items.every((c) => selectedRows.has(c.id));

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
            <th>마진율</th>
            <th>인터넷가격</th>
            <th data-m="full" style={{ minWidth: '160px' }}>
              비고
            </th>
            <th style={{ width: '70px' }} data-m="actions" />
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <ConsumableRow
              key={item.id}
              item={item}
              disabled={disabled}
              selected={selectedRows.has(item.id)}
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
