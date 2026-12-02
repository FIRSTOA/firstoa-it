'use client';

import { useEffect, useState } from 'react';
import { normalizeWonInput } from '@/lib/currency';
import { RECEIVING_KINDS, type ReceivingEntry, type ReceivingInput } from '@/lib/receiving';
import { CATEGORIES } from '@/lib/types';

const STATUS_BADGE_CLASS: Record<string, string> = {
  입고완료: 'badge-상품화완료',
  입고대기: 'badge-상품화준비중',
  취소: 'badge-악성',
};

/** 오늘 날짜(YYYY-MM-DD, 로컬 기준) — ISO 형식 문자열끼리는 사전식 비교가 날짜 비교와 같습니다. */
function todayStr(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toInput(entry: ReceivingEntry): ReceivingInput {
  const { id, seq, completedAt, createdAt, ...input } = entry;
  void id;
  void seq;
  void completedAt;
  void createdAt;
  return input;
}

/** KST 고정 수동 포맷 — toLocaleString은 서버/클라이언트 환경 차이로 하이드레이션 불일치를
 * 일으킬 수 있어서(이 세션에서 실측) 타임존에 의존하지 않는 수동 포맷을 씁니다. */
function formatKstDate(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 9 * 60 * 60 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isSame(a: ReceivingInput, b: ReceivingInput): boolean {
  return (Object.keys(a) as (keyof ReceivingInput)[]).every((key) => a[key] === b[key]);
}

type RowProps = {
  entry: ReceivingEntry;
  today: string;
  disabled: boolean;
  selected: boolean;
  onToggleSelect: (id: string) => void;
  onInlineSave: (id: string, entry: ReceivingInput) => void;
  onEdit: (entry: ReceivingEntry) => void;
  onDelete: (id: string) => void;
  onComplete: (entry: ReceivingEntry) => void;
  /** 입고 보고(카톡)에 든 줄 — 상태 옆 📨 표시 */
  reported?: boolean;
};

function ReceivingRow({
  entry,
  today,
  disabled,
  selected,
  reported,
  onToggleSelect,
  onInlineSave,
  onEdit,
  onDelete,
  onComplete,
}: RowProps) {
  const [form, setForm] = useState<ReceivingInput>(() => toInput(entry));

  useEffect(() => {
    setForm(toInput(entry));
  }, [entry]);

  function set<K extends keyof ReceivingInput>(key: K, value: ReceivingInput[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function commit(next: ReceivingInput) {
    if (isSame(next, toInput(entry))) return;
    onInlineSave(entry.id, next);
  }

  function handleBlur() {
    commit(form);
  }

  function handleSelectChange<K extends keyof ReceivingInput>(key: K, value: ReceivingInput[K]) {
    const next = { ...form, [key]: value };
    setForm(next);
    commit(next); // select는 blur를 안 거치므로 바로 반영
  }

  const overdue = entry.status === '입고대기' && !!entry.expectedDate && entry.expectedDate < today;

  return (
    <tr>
      <td>
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggleSelect(entry.id)}
          aria-label={`${entry.assetId || entry.seq} 선택`}
        />
      </td>
      <td>{entry.seq}</td>
      <td style={{ fontSize: '12px', color: 'var(--ink-500)' }}>{formatKstDate(entry.createdAt)}</td>
      <td>
        <select
          className="inline-cell-input"
          value={form.kind}
          onChange={(e) => handleSelectChange('kind', e.target.value)}
          disabled={disabled}
        >
          {RECEIVING_KINDS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      </td>
      <td>
        <span className={`badge ${STATUS_BADGE_CLASS[entry.status] ?? 'badge-기타'}`} style={{ whiteSpace: 'nowrap' }}>{entry.status}</span>
        {reported && (
          <span className="rr-mark" title="입고 보고(카톡)에 들어간 줄이에요">
            📨
          </span>
        )}
      </td>
      <td>
        <select
          className="inline-cell-input"
          value={form.category}
          onChange={(e) => handleSelectChange('category', e.target.value)}
          disabled={disabled}
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </td>
      <td>
        <input
          className="inline-cell-input"
          value={form.brand}
          onChange={(e) => set('brand', e.target.value)}
          onBlur={handleBlur}
          disabled={disabled}
          placeholder="브랜드"
        />
      </td>
      <td>
        <input
          className="inline-cell-input"
          value={form.model}
          onChange={(e) => set('model', e.target.value)}
          onBlur={handleBlur}
          disabled={disabled}
          placeholder="모델명"
        />
      </td>
      <td>
        <input
          className="inline-cell-input"
          value={form.assetId}
          onChange={(e) => set('assetId', e.target.value)}
          onBlur={handleBlur}
          disabled={disabled}
          placeholder="자산번호"
        />
      </td>
      <td>
        <input
          className="inline-cell-input"
          value={form.serialNumber}
          onChange={(e) => set('serialNumber', e.target.value)}
          onBlur={handleBlur}
          disabled={disabled}
          placeholder="시리얼번호"
        />
      </td>
      <td>
        <input
          className="inline-cell-input"
          value={form.vendor}
          onChange={(e) => set('vendor', e.target.value)}
          onBlur={handleBlur}
          disabled={disabled}
          placeholder="발주처"
        />
      </td>
      <td>
        <input
          className="inline-cell-input"
          value={form.purchasePrice}
          onChange={(e) => set('purchasePrice', e.target.value)}
          onBlur={() => {
            const normalized = normalizeWonInput(form.purchasePrice);
            setForm((prev) => ({ ...prev, purchasePrice: normalized }));
            commit({ ...form, purchasePrice: normalized });
          }}
          disabled={disabled}
          placeholder="매입가"
        />
      </td>
      <td style={{ width: '36px', textAlign: 'center' }}>
        {entry.purchaseUrl ? (
          <a href={entry.purchaseUrl} target="_blank" rel="noreferrer" title="구매 링크 열기">
            🔗
          </a>
        ) : (
          '-'
        )}
      </td>
      <td style={{ width: '70px' }}>
        {entry.category === '기타주변기기' ? (
          <input
            className="inline-cell-input"
            type="number"
            min={1}
            value={form.quantity}
            onChange={(e) => set('quantity', Number(e.target.value) || 1)}
            onBlur={handleBlur}
            disabled={disabled}
          />
        ) : (
          <span style={{ color: 'var(--ink-400)' }}>{entry.quantity}</span>
        )}
      </td>
      <td style={{ fontSize: '12px', color: 'var(--ink-500)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <input
            className="inline-cell-input"
            type="date"
            value={form.expectedDate}
            onChange={(e) => handleSelectChange('expectedDate', e.target.value)}
            disabled={disabled}
          />
          {overdue && (
            <span className="badge badge-악성" style={{ flexShrink: 0 }}>
              지연
            </span>
          )}
        </div>
      </td>
      <td>
        <input
          className="inline-cell-input"
          value={form.manager}
          onChange={(e) => set('manager', e.target.value)}
          onBlur={handleBlur}
          disabled={disabled}
          placeholder="담당자"
        />
      </td>
      <td>
        <input
          className="inline-cell-input"
          value={form.notes}
          onChange={(e) => set('notes', e.target.value)}
          onBlur={handleBlur}
          disabled={disabled}
          placeholder="예: 거래처로 직송"
        />
      </td>
      <td>
        <div className="row-actions">
          {entry.status === '입고대기' && (
            <button type="button" className="chip" disabled={disabled} onClick={() => onComplete(entry)}>
              입고완료 처리
            </button>
          )}
          <button type="button" className="icon-btn" title="수정" disabled={disabled} onClick={() => onEdit(entry)}>
            ✎
          </button>
          <button
            type="button"
            className="icon-btn danger"
            title="삭제"
            disabled={disabled}
            onClick={() => onDelete(entry.id)}
          >
            🗑
          </button>
        </div>
      </td>
    </tr>
  );
}

type Props = {
  entries: ReceivingEntry[];
  disabled: boolean;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: () => void;
  onInlineSave: (id: string, entry: ReceivingInput) => void;
  onEdit: (entry: ReceivingEntry) => void;
  onDelete: (id: string) => void;
  onComplete: (entry: ReceivingEntry) => void;
  reportedIds?: ReadonlySet<string>;
};

export default function ReceivingTable({
  entries,
  disabled,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  onInlineSave,
  onEdit,
  onDelete,
  onComplete,
  reportedIds,
}: Props) {
  const today = todayStr();
  const allSelected = entries.length > 0 && entries.every((e) => selectedIds.has(e.id));
  return (
    <div className="panel" style={{ paddingTop: '6px', overflowX: 'auto' }}>
      {/* 핸드폰에선 카드(m-cards) — 자주 보는 칸만 남기고 나머지(발주처·매입가·담당자·비고 등)는 ✎ 수정 창에서 */}
      <table className="receiving-table m-cards">
        <thead>
          <tr>
            <th style={{ width: '32px' }} data-m="check">
              <input type="checkbox" checked={allSelected} onChange={onToggleSelectAll} aria-label="전체 선택" />
            </th>
            <th style={{ width: '50px' }} data-m="hide">순번</th>
            <th style={{ width: '85px' }} data-m="hide">등록일</th>
            <th style={{ width: '150px' }}>유형</th>
            <th style={{ width: '86px' }} data-m="badge">상태</th>
            <th style={{ width: '145px' }}>품목</th>
            <th style={{ width: '110px' }}>브랜드</th>
            <th style={{ width: '160px' }} data-m="title">모델명</th>
            <th style={{ width: '100px' }}>자산번호</th>
            <th style={{ width: '160px' }}>시리얼번호</th>
            <th style={{ width: '140px' }} data-m="hide">발주처</th>
            <th style={{ width: '180px' }} data-m="hide">매입가</th>
            <th style={{ width: '36px' }} data-m="hide">🔗</th>
            <th style={{ width: '70px' }} data-m="hide">수량</th>
            <th style={{ width: '145px' }} data-m="full">예상입고일</th>
            <th style={{ width: '95px' }} data-m="hide">담당자</th>
            <th style={{ width: '220px' }} data-m="hide">비고</th>
            <th style={{ width: '150px' }} data-m="actions" />
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <ReceivingRow
              key={entry.id}
              entry={entry}
              today={today}
              disabled={disabled}
              selected={selectedIds.has(entry.id)}
              reported={reportedIds?.has(entry.id) ?? false}
              onToggleSelect={onToggleSelect}
              onInlineSave={onInlineSave}
              onEdit={onEdit}
              onDelete={onDelete}
              onComplete={onComplete}
            />
          ))}
        </tbody>
      </table>
      {entries.length === 0 && (
        <div className="empty-state">
          <div>📥</div>
          <div>조건에 맞는 입고 건이 없어요. 필터를 조정하거나 새로 등록해 보세요.</div>
        </div>
      )}
    </div>
  );
}
