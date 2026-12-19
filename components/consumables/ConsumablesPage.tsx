'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import {
  createConsumable,
  deleteConsumable,
  deleteConsumables,
  saveConsumablesNoticeAction,
  updateConsumable,
  updateConsumablesBulk,
} from '@/app/consumables/actions';
import { consumableInputOf, filterConsumables, type ConsumableInput, type ConsumableItem } from '@/lib/consumables';
import type { ConsumablesNotice } from '@/lib/consumablesStore';
import ConsumableModal from './ConsumableModal';
import ConsumablesBulkEditModal from './ConsumablesBulkEditModal';
import ConsumablesTable from './ConsumablesTable';
import './consumables.css';

type Props = {
  items: ConsumableItem[];
  /** 머리 안내 글(예: 책정날짜) — 화면에서 고칠 수 있음 */
  notice: ConsumablesNotice;
};

export default function ConsumablesPage({ items, notice }: Props) {
  const router = useRouter();
  const [noticeEditing, setNoticeEditing] = useState(false);
  const [noticeDraft, setNoticeDraft] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ConsumableItem | null>(null);
  const [selectedRows, setSelectedRows] = useState<Set<string>>(new Set());
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [toast, setToast] = useState({ msg: '', show: false });
  const [pending, startTransition] = useTransition();

  function showToast(msg: string) {
    setToast({ msg, show: true });
  }

  function closeToast() {
    setToast((t) => ({ ...t, show: false }));
  }

  const visible = useMemo(() => filterConsumables(items, searchTerm), [items, searchTerm]);

  function handleSave(entry: ConsumableInput) {
    const target = editing;
    startTransition(async () => {
      const result = target
        ? await updateConsumable(target.id, target.updatedAt, entry)
        : await createConsumable(entry);
      if (!result.ok) {
        showToast(result.error);
        return;
      }
      setModalOpen(false);
      setEditing(null);
      showToast(result.message);
      router.refresh();
    });
  }

  function handleInlineSave(item: ConsumableItem, entry: ConsumableInput) {
    startTransition(async () => {
      const result = await updateConsumable(item.id, item.updatedAt, entry);
      showToast(result.ok ? result.message : result.error);
      router.refresh(); // 저장이 막혀도 화면을 DB 값으로 맞춤(칸에 적던 값이 남아 있지 않게)
    });
  }

  function handleDelete(item: ConsumableItem) {
    if (!confirm(`"${item.item || item.model}" 항목을 삭제할까요?`)) return;
    startTransition(async () => {
      const result = await deleteConsumable(item.id, item.updatedAt);
      showToast(result.ok ? result.message : result.error);
      router.refresh();
    });
  }

  function toggleSelect(id: string) {
    setSelectedRows((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelectedRows((prev) => {
      const allSelected = visible.length > 0 && visible.every((c) => prev.has(c.id));
      if (allSelected) return new Set();
      return new Set(visible.map((c) => c.id));
    });
  }

  function clearSelection() {
    setSelectedRows(new Set());
  }

  const selectedItems = items.filter((c) => selectedRows.has(c.id));

  function handleBulkDelete() {
    if (selectedItems.length === 0) return;
    if (!confirm(`선택한 ${selectedItems.length}건을 삭제할까요?`)) return;
    const targets = selectedItems.map((item) => ({ id: item.id, updatedAt: item.updatedAt }));
    startTransition(async () => {
      const result = await deleteConsumables(targets);
      clearSelection();
      showToast(result.ok ? result.message : result.error);
      router.refresh();
    });
  }

  function handleBulkEditSave(patch: Partial<ConsumableInput>) {
    if (selectedItems.length === 0) return;
    startTransition(async () => {
      const updates = selectedItems.map((item) => {
        const before = consumableInputOf(item);
        return { id: item.id, updatedAt: item.updatedAt, entry: { ...before, ...patch } };
      });
      const result = await updateConsumablesBulk(updates);
      if (!result.ok) {
        showToast(result.error);
        router.refresh();
        return;
      }
      setBulkEditOpen(false);
      clearSelection();
      showToast(result.message);
      router.refresh();
    });
  }

  function handleNoticeSave() {
    startTransition(async () => {
      const result = await saveConsumablesNoticeAction(noticeDraft, notice.updatedAt);
      showToast(result.ok ? result.message : result.error);
      if (result.ok) setNoticeEditing(false);
      router.refresh();
    });
  }

  return (
    <div className="app">
      <div className="topbar" style={{ marginBottom: '14px' }}>
        <div className="meta" style={{ fontSize: '12.5px', color: 'var(--ink-500)' }}>
          총 {items.length}건
        </div>
        <div className="actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={pending}
            onClick={() => {
              setEditing(null);
              setModalOpen(true);
            }}
          >
            ＋ 소모품 등록
          </button>
        </div>
      </div>

      <div className="panel cs-notice">
        {noticeEditing ? (
          <div className="cs-notice-edit">
            <textarea
              value={noticeDraft}
              onChange={(e) => setNoticeDraft(e.target.value)}
              maxLength={300}
              placeholder="예: 책정날짜 : 2026-12-19 (가격 기준일 등 머리에 보일 안내)"
            />
            <div className="cs-btnrow">
              <button type="button" className="btn btn-primary" disabled={pending} onClick={handleNoticeSave}>
                안내 글 저장
              </button>
              <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => setNoticeEditing(false)}>
                취소
              </button>
              <span style={{ fontSize: '11px', color: 'var(--ink-500)' }}>{noticeDraft.length}/300자</span>
            </div>
          </div>
        ) : (
          <>
            <div className={`cs-notice-text${notice.text ? '' : ' cs-notice-empty'}`}>
              {notice.text || '안내 글이 없어요 (예: 책정날짜 같은 가격 기준 안내를 적어 둘 수 있어요).'}
            </div>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={pending}
              onClick={() => {
                setNoticeDraft(notice.text);
                setNoticeEditing(true);
              }}
            >
              ✎ 안내 글 고치기
            </button>
          </>
        )}
      </div>

      <div className="panel">
        <div className="search-row">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="구분 / 품목 / 모델명 / 제조사 / 매입처 / 비고 검색"
          />
        </div>
      </div>

      {selectedRows.size > 0 && (
        <div className="panel" style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
          <span style={{ fontSize: '13px', fontWeight: 700 }}>{selectedRows.size}건 선택됨</span>
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => setBulkEditOpen(true)}>
            일괄 수정
          </button>
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={handleBulkDelete}>
            선택 삭제
          </button>
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={clearSelection}>
            선택 해제
          </button>
        </div>
      )}

      <ConsumablesTable
        items={visible}
        disabled={pending}
        selectedRows={selectedRows}
        onToggleSelect={toggleSelect}
        onToggleSelectAll={toggleSelectAll}
        onInlineSave={handleInlineSave}
        onEdit={(item) => {
          setEditing(item);
          setModalOpen(true);
        }}
        onDelete={handleDelete}
      />

      <ConsumableModal
        open={modalOpen}
        editing={editing}
        pending={pending}
        onClose={() => {
          setModalOpen(false);
          setEditing(null);
        }}
        onSave={handleSave}
      />

      <ConsumablesBulkEditModal
        open={bulkEditOpen}
        pending={pending}
        count={selectedRows.size}
        onClose={() => setBulkEditOpen(false)}
        onSave={handleBulkEditSave}
      />

      <div className={`toast${toast.show ? ' show' : ''}`}>
        <span>{toast.msg}</span>
        <button type="button" className="toast-close" onClick={closeToast} aria-label="닫기">
          ×
        </button>
      </div>
    </div>
  );
}
