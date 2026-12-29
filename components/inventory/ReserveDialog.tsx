'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Asset } from '@/lib/types';
import './reserveDialog.css';
import { useOverlayClose } from '@/lib/useOverlayClose';

/**
 * 예약 팝업 창 하나 — 목록 줄 `예약`·상세 창 `예약`·`일괄 예약 n대`·예약된 줄의 `✎`(고치기)가 **같은 창**을 씀
 * (설계 docs/tasks/2026-12-18-reserve-fields.md U1·D10 — 창이 하나라야 글자·검사·기억이 안 갈라짐).
 *
 *  · reserve / bulk : 업체명(필수) · 예약자(필수) · 출고예상일(비워도 됨). 일괄은 한 번만 적어 같이 넣음.
 *  · edit           : 업체명 · 출고예상일 · 바꾸는 분 이름. 예약자는 못 고침(시트 칸 — 취소하고 다시 걸기). 구글시트는 안 건드림.
 * 보내기는 부모가 함 — onSubmit 이 끝나야(성공이면 done) 닫힘. 보내는 동안엔 못 닫음(두 번 보내기 방지).
 * 상세 창(.modal 안)에 또 창을 넣으면 position:fixed 가 갇히므로 늘 document.body 로 빼서 그림(createPortal).
 */
export type ReserveDialogState =
  | { mode: 'reserve' | 'bulk'; items: Asset[] }
  // edit 는 한 대(`✎`)나 같은 업체·출고일 묶음 여러 대 — 설계 2026-12-23-reserve-batch §4-5
  | { mode: 'edit'; items: Asset[] };

export type ReserveDialogValues = { by: string; client: string; due: string };
export type ReserveDialogResult = { done: boolean; note?: string };

type Props = {
  state: ReserveDialogState;
  onSubmit: (values: ReserveDialogValues) => Promise<ReserveDialogResult>;
  onClose: () => void;
};

const LS_BY = 'it_reserve_by';
const LS_CLIENTS = 'it_reserve_clients';
const RECENT_MAX = 10;

function readLs(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}
function readRecentClients(): string[] {
  try {
    const v = JSON.parse(readLs(LS_CLIENTS) || '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}
function rememberClient(name: string) {
  const next = [name, ...readRecentClients().filter((c) => c !== name)].slice(0, RECENT_MAX);
  try {
    window.localStorage.setItem(LS_CLIENTS, JSON.stringify(next));
  } catch {
    /* 저장 못 해도 예약은 계속 */
  }
}

function itemsLabel(items: Asset[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0].assetId;
  return `${items[0].assetId} 외 ${items.length - 1}대`;
}

export default function ReserveDialog({ state, onSubmit, onClose }: Props) {
  const isEdit = state.mode === 'edit';
  const editFirst = state.mode === 'edit' ? (state.items[0] ?? null) : null;
  const [mounted, setMounted] = useState(false);
  const [client, setClient] = useState(editFirst?.reserveDue?.client ?? '');
  const [by, setBy] = useState('');
  const [due, setDue] = useState(editFirst?.reserveDue?.due ?? '');
  const [recent, setRecent] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const clientRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setMounted(true);
    // 예약자 = 지난번 이름(이 브라우저). 업체명·출고일은 매번 빈 칸(지난 업체가 딸려 들어가면 큰 실수 — D19)
    setBy(readLs(LS_BY));
    setRecent(readRecentClients());
  }, []);

  useEffect(() => {
    if (mounted) clientRef.current?.focus();
  }, [mounted]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!busy) {
      onClose();
    }
  });

  if (!mounted) return null;

  const items = state.items;
  const multiEdit = isEdit && items.length > 1;
  const title = isEdit
    ? multiEdit
      ? `✎ ${items.length}대 예약 고치기`
      : '✎ 예약 고치기'
    : state.mode === 'bulk'
      ? `${items.length}대 예약`
      : '기기 예약';
  // 예약자(읽기 전용) — 여럿이면 `예약자 2명 (홍길동 · 김철수)`
  const reserverNames: string[] = [];
  if (isEdit) {
    const seenNames = new Set<string>();
    for (const it of items) {
      const n = (it.reservedBy ?? '').trim();
      const k = n.replace(/\s+/g, '').toLowerCase();
      if (!n || seenNames.has(k)) continue;
      seenNames.add(k);
      reserverNames.push(n);
    }
  }
  const reserverText =
    reserverNames.length > 1 ? `예약자 ${reserverNames.length}명 (${reserverNames.join(' · ')})` : (reserverNames[0] ?? '');
  // 묶음 안에 글자가 조금 다른 업체명·출고일이 섞였나(띄어쓰기 등) — 저장하면 위 칸 글자로 통일됨
  const mixedValues =
    multiEdit &&
    (new Set(items.map((it) => (it.reserveDue?.client ?? '').trim())).size > 1 ||
      new Set(items.map((it) => (it.reserveDue?.due ?? '').trim())).size > 1);

  async function submit() {
    if (busy) return;
    const c = client.trim();
    const b = by.trim();
    if (!c) return setError('업체명을 입력해 주세요.');
    if (!b) return setError(isEdit ? '바꾸는 분 이름을 입력해 주세요.' : '예약자 이름을 입력해 주세요.');
    setError('');
    setBusy(true);
    try {
      const r = await onSubmit({ by: b, client: c, due: due.trim() });
      if (r.done) {
        try {
          window.localStorage.setItem(LS_BY, b);
        } catch {
          /* 기억 못 해도 됨 */
        }
        rememberClient(c);
        onClose();
        return;
      }
      if (r.note) setError(r.note);
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div
      className="modal-overlay open rsv-overlay"
      {...overlay}
    >
      <form
        className="modal rsv-modal"
        role="dialog"
        aria-label={title}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h2>{title}</h2>
        <div className="sub rsv-sub">
          {itemsLabel(items)}
          {!isEdit && items.length > 1 && ' — 같은 업체·같은 출고일로 한 번에 예약해요.'}
        </div>

        <label className="rsv-field">
          <span>업체명</span>
          <input
            ref={clientRef}
            type="text"
            value={client}
            maxLength={60}
            list="rsv-recent-clients"
            autoComplete="off"
            placeholder="예) OO상사"
            disabled={busy}
            onChange={(e) => setClient(e.target.value)}
          />
          <datalist id="rsv-recent-clients">
            {recent.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>

        {isEdit ? (
          <div className="rsv-field rsv-fixed">
            <span>예약자</span>
            <b>{reserverText}</b>
            <small>예약자는 여기서 못 고쳐요 — 바꾸려면 예약을 취소하고 다시 걸어 주세요.</small>
          </div>
        ) : (
          <label className="rsv-field">
            <span>예약자</span>
            <input
              type="text"
              value={by}
              maxLength={50}
              autoComplete="off"
              placeholder="이름"
              disabled={busy}
              onChange={(e) => setBy(e.target.value)}
            />
          </label>
        )}

        <label className="rsv-field">
          <span>출고예상일</span>
          <input type="date" value={due} disabled={busy} onChange={(e) => setDue(e.target.value)} />
          <small>모르면 비워 두세요 — 나중에 ✎ 로 적을 수 있어요.</small>
        </label>

        {isEdit && (
          <label className="rsv-field">
            <span>바꾸는 분</span>
            <input
              type="text"
              value={by}
              maxLength={50}
              autoComplete="off"
              placeholder="이름"
              disabled={busy}
              onChange={(e) => setBy(e.target.value)}
            />
            {!multiEdit && editFirst?.reserveDue?.by && (
              <small>
                마지막으로 적은 사람: {editFirst.reserveDue.by}
                {editFirst.reserveDue.at ? ` · ${editFirst.reserveDue.at.slice(0, 16).replace('T', ' ')}` : ''}
              </small>
            )}
          </label>
        )}

        {mixedValues && (
          <div className="rsv-note">
            묶음 안에 글자가 조금 다른 업체명·출고일이 있어요 — 저장하면 위에 적힌 글자로 모두 똑같이 바뀌어요.
          </div>
        )}

        <div className="rsv-note">
          {multiEdit
            ? `업체명을 바꾸면 이 ${items.length}대가 모두 바뀌어요. 일부만 저장되면 그 줄만 옛 업체명으로 남아 묶음이 둘로 갈라져요. 이 앱에만 저장해요.`
            : isEdit
              ? '구글시트는 안 건드리고 이 앱에만 저장해요.'
              : '업체명·출고일은 이 앱에만 저장돼요(구글시트에는 예약자·예약일만 적혀요).'}
        </div>

        {error && (
          <div className="rsv-error" role="alert">
            {error}
          </div>
        )}

        <div className="rsv-actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
            닫기
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? '저장 중…' : isEdit ? '저장' : '예약'}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
