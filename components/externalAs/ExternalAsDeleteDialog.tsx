'use client';

import type { ExternalAsFormNotice } from './ExternalAsForm';
import { useOverlayClose } from '@/lib/useOverlayClose';

export type ExternalAsDeleteDialogProps = {
  /** 지울 건 요약 */
  row: { transferNo: number | null; customerName: string | null; requestDate: string | null };
  confirmText: string;
  onConfirmTextChange: (v: string) => void;
  by: string;
  onByChange: (v: string) => void;
  busy: boolean;
  notice?: ExternalAsFormNotice | null;
  onDelete: () => void;
  onClose: () => void;
};

export const EXTERNAL_AS_DELETE_CONFIRM_WORD = '삭제';

export default function ExternalAsDeleteDialog({
  row, confirmText, onConfirmTextChange, by, onByChange, busy, notice, onDelete, onClose,
}: ExternalAsDeleteDialogProps) {
  const byOk = by.trim().length >= 1 && by.trim().length <= 20;
  const ready = confirmText === EXTERNAL_AS_DELETE_CONFIRM_WORD && byOk && !busy;
  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!busy) {
      onClose();
    }
  });

  return (
    <div
      className="modal-overlay open xa-form-overlay"
      {...overlay}
    >
      <div className="modal xa-del-modal" role="dialog" aria-modal="true" aria-label="외부AS 건 지우기">
        <h2>이 건을 지울까요?</h2>
        <div className="xa-del-summary">
          <span className="xa-no">{row.transferNo !== null ? `X-${row.transferNo}` : '번호 없음'}</span>
          <span>{row.customerName?.trim() || '거래처 없음'}</span>
          <span className="xa-sub">요청일 {row.requestDate?.trim().slice(0, 10) || '-'}</span>
        </div>
        <div className="xa-del-help">
          IT 가 만든 접수대기 건만 지울 수 있어요. 지우면 복합기 쪽에도 기록이 남지 않아요 — 업체에 넘긴 뒤라면 상태를 &apos;취소&apos;로 바꿔 주세요.
        </div>

        {notice && (
          <div className={`xa-form-notice tone-${notice.tone}`} role="alert">
            <div>{notice.text}</div>
            {notice.fieldsLabel && notice.fieldsLabel.length > 0 && (
              <div className="xa-form-notice-fields">바뀐 칸 : {notice.fieldsLabel.join(' · ')}</div>
            )}
          </div>
        )}

        <div className="form-field xa-form-field">
          <label htmlFor="xa-del-confirm">
            확인 칸에 <b>{EXTERNAL_AS_DELETE_CONFIRM_WORD}</b> 라고 적어 주세요
          </label>
          <input
            id="xa-del-confirm"
            type="text"
            value={confirmText}
            disabled={busy}
            autoComplete="off"
            placeholder={EXTERNAL_AS_DELETE_CONFIRM_WORD}
            onChange={(e) => onConfirmTextChange(e.target.value)}
          />
        </div>
        <div className="xa-form-by">
          <label htmlFor="xa-del-by">지우는 사람</label>
          <input
            id="xa-del-by"
            type="text"
            value={by}
            maxLength={20}
            disabled={busy}
            autoComplete="off"
            placeholder="내 이름 (1~20자)"
            onChange={(e) => onByChange(e.target.value)}
          />
        </div>

        <div className="modal-footer xa-form-footer">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
            닫기
          </button>
          <button type="button" className="btn xa-del-btn" disabled={!ready} onClick={onDelete}>
            {busy ? '지우는 중…' : '🗑 지우기'}
          </button>
        </div>
      </div>
    </div>
  );
}
