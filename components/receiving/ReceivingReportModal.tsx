'use client';

import { useEffect, useState } from 'react';
import { sendReceivingReport } from '@/app/receiving/reportActions';
import type { ReceivingEntry } from '@/lib/receiving';
import { reportUnitFrom } from '@/lib/receivingReport/message';
import ReceivingReportBox from './ReceivingReportBox';
import { describeSendResult, useReceivingPhotos } from './useReceivingPhotos';
import { useOverlayClose } from '@/lib/useOverlayClose';

type Props = {
  open: boolean;
  /** 이미 입고완료이고 아직 어느 보고에도 안 든 줄(서버가 findUnreportedReceivingIds 로 골라 줌) */
  entries: ReceivingEntry[];
  /** 고른 줄 중 뺀 줄 안내(없으면 '') */
  skippedNote: string;
  onClose: () => void;
  /** 보낸 뒤(성공이든 아니든 결과 문구) — 부른 쪽이 알림·목록 새로 읽기 */
  onDone: (msg: string, warn: boolean) => void;
};

/** 뒤늦게 보내기(R4) — 창이 끊겼거나 체크를 끄고 처리한 입고완료 줄을 나중에 한 보고로. 재고는 안 건드림 */
export default function ReceivingReportModal({ open, entries, skippedNote, onClose, onDone }: Props) {
  const rr = useReceivingPhotos();
  const { begin, end } = rr;
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (open) void begin();
    else end();
  }, [open, begin, end]);

  // 글자를 끌어 선택하다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!sending) handleCancel();
  });

  if (!open || entries.length === 0) return null;

  const tooMany = entries.length > rr.maxUnits;
  const canSend = rr.phase === 'ready' && !sending && !tooMany && rr.author.trim() !== '' && rr.uploading === null;

  function handleCancel() {
    rr.cancel();
    onClose();
  }

  async function handleSend() {
    if (!rr.reportId) return;
    setSending(true);
    try {
      const res = await sendReceivingReport({
        id: rr.reportId,
        receivingIds: entries.map((e) => e.id),
        author: rr.author.trim(),
        note: rr.note.trim(),
      });
      const d = describeSendResult(res);
      if (res.ok) {
        onDone(`${entries.length}건 입고 보고를 저장했어요 — ${d.text}`, d.warn);
        rr.end(); // 보고가 저장됐으니 사진은 그대로 둠(앨범)
        onClose();
      } else {
        // 저장 안 됨 — 창을 열어 둠(고쳐서 다시 [보내기]). 사진 폴더도 그대로
        onDone(d.text, true);
      }
    } catch {
      onDone('연결이 끊겨 보고가 저장됐는지 모르겠어요 — 📨 입고 보고 목록을 새로 열어 확인해 주세요(같은 창에서 다시 눌러도 두 번 안 가요).', true);
    } finally {
      setSending(false);
    }
  }

  const previewUnits = () => entries.map((e) => reportUnitFrom(e));

  return (
    <div className="modal-overlay open" {...overlay}>
      <div className="modal" style={{ width: '620px' }}>
        <h2>📨 입고 보고 보내기</h2>
        <div className="sub">
          이미 입고완료된 {entries.length}건을 카톡 &apos;! IT 입고&apos; 방에 보고해요. 재고(IT재고)는 안 건드려요.
        </div>
        {skippedNote && (
          <div className="rr-warn" style={{ marginTop: '8px' }}>
            {skippedNote}
          </div>
        )}
        {tooMany && (
          <div className="rr-warn" style={{ marginTop: '8px' }}>
            한 번에 {rr.maxUnits}대까지예요 — 나눠서 골라 주세요(지금 {entries.length}대).
          </div>
        )}
        <ul className="rr-units">
          {entries.map((e) => (
            <li key={e.id}>
              {e.category} · {[e.brand, e.model].filter(Boolean).join(' ') || '(모델 미입력)'}
              {e.assetId ? ` · ${e.assetId}` : ''}
              {e.location ? ` → ${e.location}` : ''}
            </li>
          ))}
        </ul>

        <ReceivingReportBox rr={rr} disabled={sending} showToggle={false} unitCount={entries.length} getUnits={previewUnits} />

        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={handleCancel} disabled={sending}>
            닫기
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void handleSend()} disabled={!canSend}>
            {sending ? '보내는 중…' : '카톡 보고 보내기'}
          </button>
        </div>
      </div>
    </div>
  );
}
