'use client';

import { Fragment, useState } from 'react';
import type { ReceivingInput } from '@/lib/receiving';
import { CATEGORIES } from '@/lib/types';
import { useOverlayClose } from '@/lib/useOverlayClose';
import KakaoShareModal from './KakaoShareModal';

export type PurchaseLineItem = {
  category: string;
  model: string;
  quantity: number;
  unitPrice: number;
  currentStock: string;
  safetyStock: string;
  purchaseUrl: string;
  reason: string;
};

const BLANK_LINE: PurchaseLineItem = {
  category: CATEGORIES[0],
  model: '',
  quantity: 1,
  unitPrice: 0,
  currentStock: '',
  safetyStock: '',
  purchaseUrl: '',
  reason: '',
};

// 자주 쓰는 구매사유 — 눌러서 빠르게 채우고, 그대로 자유롭게 고쳐 쓸 수 있습니다.
const REASON_PRESETS = ['기존장비 불량', '재고 부족', '신규 배치', '교체용'] as const;

const PRICE_COMPARED_OPTIONS = ['해당사항없음', '2곳이상 체크'] as const;

type Props = {
  open: boolean;
  pending: boolean;
  onClose: () => void;
  onSave: (entries: ReceivingInput[]) => void;
};

/**
 * 실제 회사 ERP "구매입력" 화면(일자/거래처/담당자 + 품목/수량/단가/합계 줄)을 참고한
 * 간이 매입 전표 입력 폼입니다. 부가세 자동계산·결제주기/상태·거래명세서 첨부 같은 회계
 * 기능은 1차 구현 범위 밖이라 뺐습니다 — 저장하면 전표 자체를 따로 저장하지 않고, 줄마다
 * 수량만큼 펼쳐서 구매입고예정 건을 바로 만듭니다(createReceivingBatch 재사용).
 *
 * 주문요청부서/입고예정일/단가비교/납품처/현재고/안전재고는 재고 데이터로는 안 쓰고
 * "카톡으로 보내기"(KakaoShareModal) 양식을 채우는 데만 씁니다 — 입고예정일만 예외로
 * ReceivingInput.expectedDate에도 실제로 반영됩니다.
 */
export default function PurchaseEntryModal({ open, pending, onClose, onSave }: Props) {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [vendor, setVendor] = useState('');
  const [manager, setManager] = useState('');
  const [department, setDepartment] = useState('');
  const [expectedDate, setExpectedDate] = useState('');
  const [priceCompared, setPriceCompared] = useState<string>(PRICE_COMPARED_OPTIONS[0]);
  const [deliveryPlace, setDeliveryPlace] = useState('');
  const [lines, setLines] = useState<PurchaseLineItem[]>([{ ...BLANK_LINE }]);
  const [kakaoOpen, setKakaoOpen] = useState(false);

  function reset() {
    setDate(new Date().toISOString().slice(0, 10));
    setVendor('');
    setManager('');
    setDepartment('');
    setExpectedDate('');
    setPriceCompared(PRICE_COMPARED_OPTIONS[0]);
    setDeliveryPlace('');
    setLines([{ ...BLANK_LINE }]);
  }

  /**
   * 적던 값이 있으면 바깥을 눌러도 안 닫음 — 닫으면 reset() 으로 통째로 사라지던 신고(2026-12-29).
   * 닫으려면 창 아래 `취소`(또는 `닫기`).
   */
  const dirty =
    vendor.trim() !== '' ||
    manager.trim() !== '' ||
    department.trim() !== '' ||
    expectedDate.trim() !== '' ||
    deliveryPlace.trim() !== '' ||
    priceCompared !== PRICE_COMPARED_OPTIONS[0] ||
    JSON.stringify(lines) !== JSON.stringify([{ ...BLANK_LINE }]);
  const overlay = useOverlayClose(() => {
    if (!pending && !dirty) {
      reset();
      onClose();
    }
  });

  function updateLine(index: number, patch: Partial<PurchaseLineItem>) {
    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  }

  function addLine() {
    setLines((prev) => [...prev, { ...BLANK_LINE }]);
  }

  function removeLine(index: number) {
    setLines((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));
  }

  const total = lines.reduce((sum, l) => sum + Math.max(l.quantity, 0) * Math.max(l.unitPrice, 0), 0);

  function handleSave() {
    if (!vendor.trim()) return;
    const validLines = lines.filter((l) => l.model.trim());
    if (validLines.length === 0) return;

    const entries: ReceivingInput[] = validLines.flatMap((line) => {
      const quantity = Math.max(Math.trunc(line.quantity) || 1, 1);
      const lineTotal = quantity * Math.max(line.unitPrice, 0);
      const base: Omit<ReceivingInput, 'assetId' | 'quantity'> = {
        kind: '구매입고예정',
        status: '입고대기',
        category: line.category,
        brand: '',
        model: line.model.trim(),
        cpu: '',
        spec: '',
        ram: '',
        storage: '',
        screen: '',
        vendor: vendor.trim(),
        purchasePrice: `${line.unitPrice.toLocaleString()}원 x ${quantity} = ${lineTotal.toLocaleString()}원`,
        purchaseUrl: line.purchaseUrl.trim(),
        expectedDate,
        manager: manager.trim(),
        notes: `구매입력 전표 (일자: ${date}${line.reason.trim() ? ` / 사유: ${line.reason.trim()}` : ''})`,
        serialNumber: '',
        location: '',
      };
      // 기타주변기기(소모성)는 행을 늘리지 않고 수량만 담습니다.
      if (line.category === '기타주변기기') {
        return [{ ...base, assetId: '', quantity }];
      }
      return Array.from({ length: quantity }, () => ({ ...base, assetId: '', quantity: 1 }));
    });

    onSave(entries);
  }

  if (!open) return null;

  return (
    <Fragment>
    <div
      className="modal-overlay open"
      {...overlay}
    >
      <div className="modal" style={{ width: '820px', maxWidth: '95vw' }}>
        <h2>구매입력</h2>
        <div className="sub">
          실제 매입 확정 전표예요 — 저장하면 아래 품목들이 그대로 구매입고예정 건으로 만들어져요.
        </div>
        <div className="form-grid">
          <div className="form-field">
            <label>일자</label>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="form-field">
            <label>
              거래처 <span className="required">*</span>
            </label>
            <input value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="예: 다온디지털" />
          </div>
          <div className="form-field">
            <label>담당자</label>
            <input value={manager} onChange={(e) => setManager(e.target.value)} />
          </div>
          <div className="form-field">
            <label>주문요청부서</label>
            <input value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="예: IT팀" />
          </div>
          <div className="form-field">
            <label>입고예정일</label>
            <input type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />
          </div>
          <div className="form-field">
            <label>단가비교</label>
            <select value={priceCompared} onChange={(e) => setPriceCompared(e.target.value)}>
              {PRICE_COMPARED_OPTIONS.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label>납품처</label>
            <input
              value={deliveryPlace}
              onChange={(e) => setDeliveryPlace(e.target.value)}
              placeholder="예: 본사 창고 (매입처용 발주서에 씀)"
            />
          </div>
        </div>

        <div style={{ marginTop: '14px', overflowX: 'auto' }}>
          <table style={{ minWidth: '1240px' }}>
            <thead>
              <tr>
                <th style={{ width: '40px' }}>No</th>
                <th style={{ width: '120px' }}>품목</th>
                <th style={{ width: '200px' }}>품목명</th>
                <th style={{ width: '80px' }}>수량</th>
                <th style={{ width: '110px' }}>단가</th>
                <th style={{ width: '120px' }}>합계</th>
                <th style={{ width: '90px' }}>현재고</th>
                <th style={{ width: '90px' }}>안전재고</th>
                <th style={{ width: '160px' }}>구매사유</th>
                <th style={{ width: '160px' }}>구매URL</th>
                <th style={{ width: '40px' }} />
              </tr>
            </thead>
            <tbody>
              {lines.map((line, i) => (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td>
                    <select value={line.category} onChange={(e) => updateLine(i, { category: e.target.value })}>
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      value={line.model}
                      onChange={(e) => updateLine(i, { model: e.target.value })}
                      placeholder="예: LS24D304GAKXKR"
                      style={{ width: '100%' }}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      min={1}
                      value={line.quantity}
                      onChange={(e) => updateLine(i, { quantity: Number(e.target.value) || 1 })}
                      style={{ width: '100%' }}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      min={0}
                      value={line.unitPrice}
                      onChange={(e) => updateLine(i, { unitPrice: Number(e.target.value) || 0 })}
                      style={{ width: '100%' }}
                    />
                  </td>
                  <td style={{ fontSize: '13px', color: 'var(--ink-500)' }}>
                    {(Math.max(line.quantity, 0) * Math.max(line.unitPrice, 0)).toLocaleString()}원
                  </td>
                  <td>
                    <input
                      value={line.currentStock}
                      onChange={(e) => updateLine(i, { currentStock: e.target.value })}
                      style={{ width: '100%' }}
                    />
                  </td>
                  <td>
                    <input
                      value={line.safetyStock}
                      onChange={(e) => updateLine(i, { safetyStock: e.target.value })}
                      style={{ width: '100%' }}
                    />
                  </td>
                  <td>
                    <input
                      value={line.reason}
                      onChange={(e) => updateLine(i, { reason: e.target.value })}
                      placeholder="예: 기존장비 불량"
                      style={{ width: '100%', marginBottom: '3px' }}
                    />
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px' }}>
                      {REASON_PRESETS.map((r) => (
                        <button
                          key={r}
                          type="button"
                          className="chip"
                          style={{ fontSize: '10px', padding: '1px 5px' }}
                          onClick={() => updateLine(i, { reason: r })}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                  </td>
                  <td>
                    <input
                      type="url"
                      value={line.purchaseUrl}
                      onChange={(e) => updateLine(i, { purchaseUrl: e.target.value })}
                      placeholder="쿠팡 등 구매 링크"
                      style={{ width: '100%' }}
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="icon-btn danger"
                      title="줄 삭제"
                      disabled={lines.length <= 1}
                      onClick={() => removeLine(i)}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px' }}>
          <button type="button" className="btn btn-ghost" onClick={addLine}>
            + 행 추가
          </button>
          <div style={{ fontSize: '13px', fontWeight: 700 }}>합계 {total.toLocaleString()}원</div>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              reset();
              onClose();
            }}
            disabled={pending}
          >
            취소
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setKakaoOpen(true)} disabled={pending}>
            📤 카톡으로 보내기
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={pending}>
            {pending ? '저장 중…' : '전표 저장'}
          </button>
        </div>
      </div>
    </div>

      <KakaoShareModal
        open={kakaoOpen}
        onClose={() => setKakaoOpen(false)}
        vendor={vendor}
        department={department}
        manager={manager}
        expectedDate={expectedDate}
        priceCompared={priceCompared}
        deliveryPlace={deliveryPlace}
        lines={lines}
      />
    </Fragment>
  );
}
