'use client';

import { useEffect, useState } from 'react';
import { lookupInternetPrice } from '@/app/consumables/actions';
import {
  BLANK_CONSUMABLE,
  computeMarginPercent,
  consumableInputOf,
  type ConsumableInput,
  type ConsumableItem,
} from '@/lib/consumables';

type Props = {
  open: boolean;
  editing: ConsumableItem | null;
  pending: boolean;
  /** 시트 머리줄에 '비고' 칸이 있는지 — 없으면 비고 입력칸 대신 안내 */
  noteColumn: boolean;
  headerRow: number;
  onClose: () => void;
  onSave: (entry: ConsumableInput) => void;
};

export default function ConsumableModal({ open, editing, pending, noteColumn, headerRow, onClose, onSave }: Props) {
  const [form, setForm] = useState<ConsumableInput>(BLANK_CONSUMABLE);
  const [priceSearching, setPriceSearching] = useState(false);
  const [priceSearchError, setPriceSearchError] = useState('');

  useEffect(() => {
    if (open) {
      setForm(editing ? consumableInputOf(editing) : BLANK_CONSUMABLE);
      setPriceSearchError('');
    }
  }, [open, editing]);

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

  const set = <K extends keyof ConsumableInput>(key: K, value: ConsumableInput[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  // 마진은 직접 안 적음 — 구매·판매단가로 서버가 다시 계산해 씀(그 줄 마진이 시트 수식이면 시트가 계산).
  const marginFormula = Boolean(editing?.formulaFields.includes('margin'));
  const priceChanged = !editing || form.purchasePrice !== editing.purchasePrice || form.salePrice !== editing.salePrice;
  const marginShown = marginFormula
    ? (editing?.margin ?? '')
    : priceChanged
      ? computeMarginPercent(form.purchasePrice, form.salePrice)
      : (editing?.margin ?? '');
  const locked = (key: keyof ConsumableInput) => Boolean(editing?.formulaFields.includes(key));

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
      // 열 때 값 그대로 보냄(서버가 단가가 바뀌었을 때만 다시 계산)
      margin: editing ? editing.margin : '',
      internetPrice: form.internetPrice.trim(),
      note: noteColumn ? form.note.trim() : editing ? editing.note : '',
    });
  }

  const lockedTitle = '시트 자동 계산(수식) 칸이라 앱에서 못 바꿔요';

  return (
    <div
      className={`modal-overlay${open ? ' open' : ''}`}
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending) onClose();
      }}
    >
      <div className="modal" style={{ width: '560px' }}>
        <h2>{editing ? '소모품 수정' : '소모품 등록'}</h2>
        <div className="sub">구글시트 소모품구매판매 탭에 바로 반영돼요(바뀐 칸만 써요).</div>
        <div className="form-grid">
          <div className="form-field">
            <label>
              품목 <span className="required">*</span>
            </label>
            <input value={form.item} onChange={(e) => set('item', e.target.value)} placeholder="예: 공유기" disabled={locked('item')} title={locked('item') ? lockedTitle : undefined} />
          </div>
          <div className="form-field">
            <label>구분</label>
            <input value={form.gubun} onChange={(e) => set('gubun', e.target.value)} placeholder="예: 공유기" disabled={locked('gubun')} title={locked('gubun') ? lockedTitle : undefined} />
          </div>
          <div className="form-field">
            <label>사양</label>
            <input value={form.spec} onChange={(e) => set('spec', e.target.value)} placeholder="예: 무선 300M" disabled={locked('spec')} title={locked('spec') ? lockedTitle : undefined} />
          </div>
          <div className="form-field">
            <label>모델명</label>
            <input value={form.model} onChange={(e) => set('model', e.target.value)} placeholder="예: N604SR" disabled={locked('model')} title={locked('model') ? lockedTitle : undefined} />
          </div>
          <div className="form-field">
            <label>제조사</label>
            <input value={form.manufacturer} onChange={(e) => set('manufacturer', e.target.value)} placeholder="예: IPtime" disabled={locked('manufacturer')} title={locked('manufacturer') ? lockedTitle : undefined} />
          </div>
          <div className="form-field">
            <label>매입처</label>
            <input value={form.vendor} onChange={(e) => set('vendor', e.target.value)} placeholder="예: OO상사" disabled={locked('vendor')} title={locked('vendor') ? lockedTitle : undefined} />
          </div>
          <div className="form-field">
            <label>구매단가</label>
            <input
              value={form.purchasePrice}
              onChange={(e) => set('purchasePrice', e.target.value)}
              placeholder="예: ₩ 18,480"
              disabled={locked('purchasePrice')}
              title={locked('purchasePrice') ? lockedTitle : undefined}
            />
          </div>
          <div className="form-field">
            <label>판매단가</label>
            <input
              value={form.salePrice}
              onChange={(e) => set('salePrice', e.target.value)}
              placeholder="예: ₩ 25,000"
              disabled={locked('salePrice')}
              title={locked('salePrice') ? lockedTitle : undefined}
            />
          </div>
          <div className="form-field">
            <label>마진</label>
            <input value={marginShown} readOnly disabled placeholder="단가를 적으면 자동 계산" />
            <div style={{ fontSize: '11px', color: 'var(--ink-500)', marginTop: '4px' }}>
              {marginFormula ? '이 줄은 시트가 자동 계산(수식)해요.' : '구매·판매단가로 자동 계산돼요.'}
            </div>
          </div>
          <div className="form-field">
            <label>인터넷가격</label>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                value={form.internetPrice}
                onChange={(e) => set('internetPrice', e.target.value)}
                placeholder="예: ₩ 22,000"
                style={{ flex: 1 }}
                disabled={locked('internetPrice')}
                title={locked('internetPrice') ? lockedTitle : undefined}
              />
              <button
                type="button"
                className="btn btn-ghost"
                disabled={priceSearching || locked('internetPrice')}
                onClick={handleLookupPrice}
              >
                {priceSearching ? '조회 중…' : '🔍 품목조회'}
              </button>
            </div>
            {priceSearchError && (
              <div style={{ fontSize: '11px', color: 'var(--red-600)', marginTop: '4px' }}>{priceSearchError}</div>
            )}
          </div>
          <div className="form-field full">
            <label>비고</label>
            {noteColumn ? (
              <input
                value={form.note}
                onChange={(e) => set('note', e.target.value)}
                placeholder="예: 12/5 대표님 측정 · 가격 근거"
                disabled={locked('note')}
                title={locked('note') ? lockedTitle : undefined}
              />
            ) : (
              <div style={{ fontSize: '12px', color: 'var(--ink-500)' }}>
                시트 &apos;소모품구매판매&apos; 머리줄({headerRow}행) 오른쪽 빈 칸에 &apos;비고&apos; 라고 적으면 이 칸이 생겨요.
              </div>
            )}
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
