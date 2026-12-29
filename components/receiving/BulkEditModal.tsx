'use client';

import { useEffect, useState } from 'react';

import { useOverlayClose } from '@/lib/useOverlayClose';
import { checkSpecLabel, upperSpecLabel } from '@/lib/inventory/specLabel';
import { RECEIVING_KINDS, RECEIVING_STATUSES, type ReceivingInput } from '@/lib/receiving';
import { CATEGORIES, SPECS } from '@/lib/types';

/**
 * 일괄 수정 대상 필드 — 자산번호/시리얼번호는 건마다 달라야 해서 뺐고, 수량은 숫자 필드라
 * (기타주변기기만 의미 있음) 이 일괄 텍스트 편집 폼과 안 맞아서 뺐습니다.
 * 사양(PC라벨, specLabel)은 글 한 칸(U5/225/16/512/X/내장) — 노트북·데스크탑 줄에만 들어가고 서버가 같은 검사를 한 번 더 합니다.
 */
type BulkField = Exclude<keyof ReceivingInput, 'assetId' | 'serialNumber' | 'quantity'>;

const FIELD_LABELS: Record<BulkField, string> = {
  kind: '유형',
  status: '상태',
  category: '품목',
  brand: '브랜드',
  model: '모델명',
  cpu: 'CPU종류',
  spec: '사양분류',
  ram: 'RAM(GB)',
  storage: '저장용량(GB)',
  specLabel: '사양(PC라벨)',
  screen: '화면크기',
  vendor: '발주처',
  purchasePrice: '매입가',
  purchaseUrl: '구매URL',
  expectedDate: '예상입고일',
  manager: '담당자',
  location: '위치',
  notes: '비고',
};

const FIELD_ORDER: BulkField[] = [
  'kind',
  'status',
  'category',
  'brand',
  'model',
  'cpu',
  'spec',
  'ram',
  'storage',
  'specLabel',
  'screen',
  'vendor',
  'purchasePrice',
  'expectedDate',
  'manager',
  'location',
  'notes',
];

/**
 * 일괄 수정으로 고를 수 있는 상태 — **'입고완료'는 뺍니다**(2026-12-16 신고).
 * 이 창은 입고 대장 줄만 고치고 IT재고 시트에는 안 씁니다. 여기서 '입고완료'로 바꾸면 재고에 줄이 없는 채로
 * 완료 표시만 되어 조용히 빠집니다 → 재고에 넣으려면 줄을 고른 뒤 [입고완료 처리] 단추를 써야 합니다(서버도 거절).
 */
const BULK_STATUSES = RECEIVING_STATUSES.filter((s) => s !== '입고완료');

type FormState = Record<BulkField, string>;

const BLANK_FORM: FormState = FIELD_ORDER.reduce((acc, key) => {
  acc[key] = '';
  return acc;
}, {} as FormState);

type Props = {
  open: boolean;
  pending: boolean;
  count: number;
  locations: string[];
  onClose: () => void;
  onSave: (patch: Partial<ReceivingInput>) => void;
};

/**
 * 체크된 필드만 선택된 건들에 한꺼번에 적용합니다(체크 안 한 필드는 각 건 값 그대로 유지).
 * 자산번호/시리얼번호처럼 건마다 달라야 하는 값은 대상에서 뺐습니다.
 */
export default function BulkEditModal({ open, pending, count, locations, onClose, onSave }: Props) {
  const [enabled, setEnabled] = useState<Record<BulkField, boolean>>(
    () => FIELD_ORDER.reduce((acc, key) => ({ ...acc, [key]: false }), {} as Record<BulkField, boolean>),
  );
  const [form, setForm] = useState<FormState>(BLANK_FORM);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setError('');
      setEnabled(FIELD_ORDER.reduce((acc, key) => ({ ...acc, [key]: false }), {} as Record<BulkField, boolean>));
      setForm(BLANK_FORM);
    }
  }, [open]);

  // 체크한 칸이 있으면 바깥을 눌러도 안 닫음(2026-12-29) — 닫으려면 창 아래 `취소`(또는 `닫기`)
  const overlay = useOverlayClose(() => {
    if (!pending && !FIELD_ORDER.some((key) => enabled[key])) onClose();
  });

  if (!open) return null;

  const anyEnabled = FIELD_ORDER.some((key) => enabled[key]);

  function toggle(key: BulkField) {
    setEnabled((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function set(key: BulkField, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function handleSave() {
    // 상태를 켜 놓고 안 고르면 빈 글자가 저장됐었음(예전부터) — 고르게 함
    if (enabled.status && form.status === '') {
      setError('상태를 골라 주세요.');
      return;
    }
    if (enabled.specLabel && form.specLabel.trim() !== '') {
      const problem = checkSpecLabel(form.specLabel.trim());
      if (problem) {
        setError(problem);
        return;
      }
    }
    setError('');
    const patch: Partial<ReceivingInput> = {};
    for (const key of FIELD_ORDER) {
      if (enabled[key]) (patch as Record<string, string>)[key] = key === 'specLabel' ? form[key].trim() : form[key];
    }
    onSave(patch);
  }

  function renderInput(key: BulkField) {
    if (key === 'kind') {
      return (
        <select value={form.kind} onChange={(e) => set('kind', e.target.value)} disabled={!enabled.kind}>
          {RECEIVING_KINDS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      );
    }
    if (key === 'status') {
      return (
        <select value={form.status} onChange={(e) => set('status', e.target.value)} disabled={!enabled.status}>
          <option value="">(고르세요)</option>
          {BULK_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      );
    }
    if (key === 'category') {
      return (
        <select value={form.category} onChange={(e) => set('category', e.target.value)} disabled={!enabled.category}>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      );
    }
    if (key === 'spec') {
      return (
        <select value={form.spec} onChange={(e) => set('spec', e.target.value)} disabled={!enabled.spec}>
          <option value="">(미정)</option>
          {SPECS.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      );
    }
    if (key === 'expectedDate') {
      return (
        <input
          type="date"
          value={form.expectedDate}
          onChange={(e) => set('expectedDate', e.target.value)}
          disabled={!enabled.expectedDate}
        />
      );
    }
    if (key === 'location') {
      return (
        <select value={form.location} onChange={(e) => set('location', e.target.value)} disabled={!enabled.location}>
          <option value="">위치 선택</option>
          {locations.map((loc) => (
            <option key={loc} value={loc}>
              {loc}
            </option>
          ))}
        </select>
      );
    }
    if (key === 'specLabel') {
      return (
        <>
          <input
            value={form.specLabel}
            onChange={(e) => set('specLabel', upperSpecLabel(e.target.value))}
            disabled={!enabled.specLabel}
            placeholder="CPU/세대/RAM/SSD/HDD/그래픽 예: U5/225/16/512/X/내장"
            autoComplete="off"
          />
          <div style={{ fontSize: '11px', color: 'var(--ink-400)', marginTop: '3px' }}>
            노트북·데스크탑 줄에만 들어가요(다른 품목은 무시). 비워서 적용하면 사양이 지워져요.
          </div>
        </>
      );
    }
    return <input value={form[key]} onChange={(e) => set(key, e.target.value)} disabled={!enabled[key]} />;
  }

  return (
    <div className="modal-overlay open" {...overlay}>
      <div className="modal" style={{ width: '560px' }}>
        <h2>일괄 수정</h2>
        <div className="sub">선택한 {count}건에 체크한 항목만 같은 값으로 적용돼요. 나머지 값은 그대로 유지돼요.</div>

        <div style={{ display: 'grid', gap: '8px', marginTop: '14px', maxHeight: '55vh', overflowY: 'auto' }}>
          {FIELD_ORDER.map((key) => (
            <div key={key} style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', width: '110px', flexShrink: 0 }}>
                <input type="checkbox" checked={enabled[key]} onChange={() => toggle(key)} />
                <span style={{ fontSize: '12.5px', fontWeight: 700 }}>{FIELD_LABELS[key]}</span>
              </label>
              <div style={{ flex: 1 }}>{renderInput(key)}</div>
            </div>
          ))}
        </div>

        {error && (
          <div style={{ color: 'var(--red-600)', fontSize: '12.5px', marginTop: '8px' }} role="alert">
            {error}
          </div>
        )}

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
