'use client';

import { useEffect, useState } from 'react';
import { lookupInternetPrice } from '@/app/consumables/actions';
import { BLANK_CONSUMABLE, consumableInputOf, type ConsumableInput, type ConsumableItem } from '@/lib/consumables';
import { formatWon, parseWon } from '@/lib/consumablesFormat';
import { marginText, parseMargin, sellFromMargin } from '@/lib/consumablesMargin';
import './consumables.css';
import { useOverlayClose } from '@/lib/useOverlayClose';

type Props = {
  open: boolean;
  editing: ConsumableItem | null;
  pending: boolean;
  onClose: () => void;
  onSave: (entry: ConsumableInput) => void;
};

function marginOfForm(f: ConsumableInput): string {
  const buy = parseWon(f.purchasePrice);
  const sell = parseWon(f.salePrice);
  return buy.ok && sell.ok ? marginText(buy.value, sell.value) : '';
}

export default function ConsumableModal({ open, editing, pending, onClose, onSave }: Props) {
  const [form, setForm] = useState<ConsumableInput>(BLANK_CONSUMABLE);
  const [priceSearching, setPriceSearching] = useState(false);
  const [priceSearchError, setPriceSearchError] = useState('');
  const [marginInput, setMarginInput] = useState('');
  const [marginDirty, setMarginDirty] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(editing ? consumableInputOf(editing) : BLANK_CONSUMABLE);
      setMarginInput(editing ? editing.marginShown : '');
      setMarginDirty(false);
      setPriceSearchError('');
    }
  }, [open, editing]);

  const set = <K extends keyof ConsumableInput>(key: K, value: ConsumableInput[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  async function handleLookupPrice() {
    setPriceSearching(true);
    setPriceSearchError('');
    try {
      const result = await lookupInternetPrice(form.item, form.model, form.manufacturer);
      if (!result.ok) {
        setPriceSearchError(result.error);
        return;
      }
      set('internetPrice', result.source ? `${result.price} (${result.source})` : result.price);
    } finally {
      setPriceSearching(false);
    }
  }

  const buyParsed = parseWon(form.purchasePrice);
  const buyUsable = buyParsed.ok && buyParsed.value !== null && buyParsed.value > 0;

  /** 단가를 고치면 마진율은 두 단가로 다시 계산해 보여 줌 */
  function setPrice(key: 'purchasePrice' | 'salePrice', value: string) {
    const next = { ...form, [key]: value };
    setForm(next);
    setMarginDirty(false);
    setMarginInput(marginOfForm(next));
  }

  /** 마진율을 고치면 구매단가로 판매단가를 되계산해 바로 보여 줌(저장 때 서버가 같은 식으로 다시 계산) */
  function setMargin(value: string) {
    setMarginInput(value);
    setMarginDirty(true);
    const m = parseMargin(value);
    if (buyParsed.ok && buyParsed.value && m !== null) {
      const sell = sellFromMargin(buyParsed.value, m);
      if (sell !== null) set('salePrice', formatWon(sell));
    }
  }

  function handleSave() {
    onSave({
      gubun: form.gubun.trim(),
      spec: form.spec.trim(),
      vendor: form.vendor.trim(),
      purchasePrice: form.purchasePrice.trim(),
      item: form.item.trim(),
      model: form.model.trim(),
      manufacturer: form.manufacturer.trim(),
      salePrice: form.salePrice.trim(),
      // 마진율을 직접 고쳤을 때만 보냄(서버가 그 값으로 판매단가를 다시 계산)
      margin: marginDirty ? marginInput.trim() : '',
      internetPrice: form.internetPrice.trim(),
      note: form.note.trim(),
    });
  }

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!pending) {
      onClose();
    }
  });

  return (
    <div
      className={`modal-overlay${open ? ' open' : ''}`}
      {...overlay}
    >
      <div className="modal" style={{ width: '560px' }}>
        <h2>{editing ? '소모품 수정' : '소모품 등록'}</h2>
        <div className="sub">저장하면 앱 DB 에 바로 반영돼요. 마진율과 판매단가는 하나를 고치면 다른 쪽이 따라 바뀌어요.</div>
        <div className="form-grid">
          <div className="form-field">
            <label>
              품목 <span className="required">*</span>
            </label>
            <input value={form.item} onChange={(e) => set('item', e.target.value)} placeholder="예: 공유기" />
          </div>
          <div className="form-field">
            <label>구분</label>
            <input value={form.gubun} onChange={(e) => set('gubun', e.target.value)} placeholder="예: 공유기" />
          </div>
          <div className="form-field">
            <label>사양</label>
            <input value={form.spec} onChange={(e) => set('spec', e.target.value)} placeholder="예: 무선 300M" />
          </div>
          <div className="form-field">
            <label>모델명</label>
            <input value={form.model} onChange={(e) => set('model', e.target.value)} placeholder="예: N604SR" />
          </div>
          <div className="form-field">
            <label>제조사</label>
            <input value={form.manufacturer} onChange={(e) => set('manufacturer', e.target.value)} placeholder="예: IPtime" />
          </div>
          <div className="form-field">
            <label>매입처</label>
            <input value={form.vendor} onChange={(e) => set('vendor', e.target.value)} placeholder="예: OO상사" />
          </div>
          <div className="form-field">
            <label>구매단가</label>
            <input value={form.purchasePrice} onChange={(e) => setPrice('purchasePrice', e.target.value)} placeholder="예: ₩ 18,480" />
          </div>
          <div className="form-field">
            <label>판매단가</label>
            <input value={form.salePrice} onChange={(e) => setPrice('salePrice', e.target.value)} placeholder="예: ₩ 25,000" />
          </div>
          <div className="form-field">
            <label>마진율 (%)</label>
            <input
              inputMode="decimal"
              value={marginInput}
              onChange={(e) => setMargin(e.target.value)}
              placeholder="예: 30"
              aria-label="마진율"
            />
            <div className="cs-hint-modal">
              {buyUsable
                ? '고치면 판매단가가 따라 바뀌어요 (구매단가 × (1 + 마진율), 원 단위 반올림).'
                : '구매단가를 적으면 마진율이 나와요. 지금은 판매단가만 적으면 돼요.'}
            </div>
          </div>
          <div className="form-field">
            <label>인터넷가격</label>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                value={form.internetPrice}
                onChange={(e) => set('internetPrice', e.target.value)}
                placeholder="예: 22,000원 (OO몰)"
                style={{ flex: 1 }}
              />
              <button type="button" className="btn btn-ghost" disabled={priceSearching} onClick={handleLookupPrice}>
                {priceSearching ? '조회 중…' : '🔍 품목조회'}
              </button>
            </div>
            {priceSearchError && <div style={{ fontSize: '11px', color: 'var(--red-600)', marginTop: '4px' }}>{priceSearchError}</div>}
          </div>
          <div className="form-field full">
            <label>비고</label>
            <input
              value={form.note}
              onChange={(e) => set('note', e.target.value)}
              placeholder="예: 12/5 대표님 측정 · 가격 근거"
            />
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={pending}>
            취소
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={pending}>
            {pending ? '저장 중…' : '저장'}
          </button>
        </div>
      </div>
    </div>
  );
}
