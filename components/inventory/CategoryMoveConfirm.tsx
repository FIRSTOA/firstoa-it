'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import './categoryMove.css';
import { useOverlayClose } from '@/lib/useOverlayClose';

/**
 * 품목 바꾸기 확인 창(설계 F2-e) — 기기 수정 창에서 품목 칸을 바꿔 저장할 때, 저장 직전에 한 번.
 * 새 서버 호출 0. `createPortal(document.body)` — `.modal` 열림 transform 안에서는 fixed 가 갇힘.
 * 폭: 창 520px · max-width 100%(핸드폰 390px 은 100%). 핸드폰에선 품목 칸이 잠겨 이 창이 안 뜸.
 */
type Props = {
  assetId: string;
  from: string;
  to: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export default function CategoryMoveConfirm({ assetId, from, to, busy, onCancel, onConfirm }: Props) {
  const [mounted, setMounted] = useState(false);
  const [agree, setAgree] = useState(false);
  useEffect(() => setMounted(true), []);
  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!busy) {
      onCancel();
    }
  });

  if (!mounted) return null;

  return createPortal(
    <div
      className="modal-overlay open spec-dialog-overlay cmv-overlay"
      {...overlay}
    >
      <div className="modal cmv-modal" role="dialog" aria-label="품목 바꾸기 확인">
        <h2>품목을 바꿀까요?</h2>
        <div className="cmv-route">
          <span className="cmv-id">{assetId}</span>
          <span className="cmv-arrow">
            {from} → {to}
          </span>
        </div>
        <ul className="cmv-list">
          <li>
            <b>한 번 바꾸면 되돌릴 수 없어요.</b> 다시 옮기려면 한 번 더 품목을 바꿔야 해요.
          </li>
          <li>위치·비고·시리얼·구입처·예약 같은 값은 그대로 따라가요. 자산번호도 그대로예요.</li>
          <li>구분·화면크기·모니터 사양은 새 품목 기준으로 다시 계산돼요. 사양이 없으면 구분이 &apos;확인필요&apos;가 될 수 있어요.</li>
          <li>구글시트의 옛 품목 줄은 그대로 남아요. 시트에서 직접 지우지 마세요(아래 줄이 다 밀려요).</li>
        </ul>
        <label className="cmv-agree">
          <input type="checkbox" checked={agree} disabled={busy} onChange={(e) => setAgree(e.target.checked)} />
          <span>되돌릴 수 없다는 것을 알았어요</span>
        </label>
        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            취소
          </button>
          <button type="button" className="btn btn-primary" onClick={onConfirm} disabled={busy || !agree}>
            {busy ? '저장 중…' : `${to}(으)로 바꾸고 저장`}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
