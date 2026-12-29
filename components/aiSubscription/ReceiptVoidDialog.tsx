'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { voidAiReceipt } from '@/app/ai-subscription/actions';
import { moneyText } from '@/lib/aiSubscription/money';
import { AI_VOID_REASONS, type AiFx, type AiReceiptRow } from '@/lib/aiSubscription/types';
import { vendorName } from '@/lib/aiSubscription/vendors';
import { callAction, typedBy } from './aiSubShared';
import { useOverlayClose } from '@/lib/useOverlayClose';

const OTHER = '그 밖';
/** 칩 글자 + 적은 글을 합쳐 이유 한도(200자)를 안 넘게 */
const TEXT_MAX = 150;

/** 숫자에서 빼기 — 지우지 않음(되살릴 수 있음). 이유는 꼭 하나 */
export default function ReceiptVoidDialog({
  row,
  fx,
  onSaved,
  onClose,
  onReload,
}: {
  row: AiReceiptRow;
  fx: AiFx;
  onSaved: (row: AiReceiptRow) => void;
  onClose: () => void;
  onReload: () => void;
}) {
  const [reason, setReason] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [fail, setFail] = useState<{ text: string; reload: boolean } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyRef.current) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const typed = text.trim();
  const full = reason === OTHER ? typed : reason && typed ? `${reason} — ${typed}` : reason;

  async function save() {
    if (busyRef.current || !full) return;
    busyRef.current = true;
    setBusy(true);
    setFail(null);
    const r = await callAction(() => voidAiReceipt({ id: row.id, expectedUpdatedAt: row.updatedAt, reason: full, by: typedBy() }), '뺐는지 알 수 없어요');
    busyRef.current = false;
    setBusy(false);
    if (r.ok) onSaved(r.row);
    else setFail({ text: r.error, reload: r.code !== 'invalid' });
  }

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!busy) {
      onClose();
    }
  });

  return createPortal(
    <div
      className="modal-overlay open"
      {...overlay}
    >
      <div className="modal xa-del-modal" role="dialog" aria-modal="true" aria-label="숫자에서 빼기">
        <h2>숫자에서 빼기</h2>
        <div className="xa-del-summary">
          <b>{vendorName(row.vendorKey, row.vendorText)}</b>
          <span>{row.paidOn}</span>
          <span>{moneyText(row, fx)}</span>
        </div>
        <div className="xa-del-help">합계에서만 빠지고 지워지지는 않아요. 같은 영수증을 다시 넣어도 뺀 채로 있고, 나중에 되살릴 수 있어요.</div>
        <div className="chip-group ais-reasonchips" role="group" aria-label="빼는 이유">
          {AI_VOID_REASONS.map((x) => (
            <button key={x} type="button" className={`chip${reason === x ? ' active' : ''}`} aria-pressed={reason === x} disabled={busy} onClick={() => setReason(x)}>
              {x}
            </button>
          ))}
        </div>
        <input
          type="text"
          className="nt-input"
          value={text}
          maxLength={TEXT_MAX}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          placeholder={reason === OTHER ? '이유를 적어 주세요' : '덧붙일 말(안 적어도 돼요)'}
          aria-label="빼는 이유 글"
        />
        {fail ? (
          <div className="xa-form-notice tone-bad" role="alert">
            <div>{fail.text}</div>
            {fail.reload ? (
              <div className="xa-form-notice-btns">
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={onReload}>
                  🔄 닫고 다시 읽기
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="modal-footer xa-form-footer">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
            닫기
          </button>
          <button type="button" className="btn xa-del-btn" disabled={busy || !full} onClick={() => void save()}>
            {busy ? '빼는 중…' : '숫자에서 빼기'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
