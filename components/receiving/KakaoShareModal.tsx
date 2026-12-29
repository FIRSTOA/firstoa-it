'use client';

import { useEffect, useState } from 'react';
import { sendPurchaseApprovalToKakaoBot } from '@/app/receiving/actions';
import {
  buildApprovalRequestTextMulti,
  buildOrderRequestTextMulti,
  type PurchaseMessageLine,
} from '@/lib/kakaoTemplates';
import type { PurchaseLineItem } from './PurchaseEntryModal';
import { useOverlayClose } from '@/lib/useOverlayClose';

type Template = 'approval' | 'order';

const KAKAO_ROOM_LABEL = '신)매입 승인방';

type Props = {
  open: boolean;
  onClose: () => void;
  vendor: string;
  department: string;
  manager: string;
  expectedDate: string;
  priceCompared: string;
  deliveryPlace: string;
  lines: PurchaseLineItem[];
};

/**
 * 구매입력 내용을 정해진 양식으로 카톡에 보낼 수 있게 해줍니다. 웹사이트가 카카오톡 특정
 * 대화방에 자동으로 메시지를 꽂아넣는 API는 없어서(카카오 개발자 앱+키 등록이 필요한
 * "공유 API"뿐), 완성된 문구를 복사하거나 Web Share API(`navigator.share`)로 시스템
 * 공유창(모바일에서 카톡이 그 안에 하나로 뜸)을 여는 방식으로 만들었습니다. 이미지도
 * 첨부하면 같이 공유됩니다(지원하는 브라우저에서만).
 */
export default function KakaoShareModal({
  open,
  onClose,
  vendor,
  department,
  manager,
  expectedDate,
  priceCompared,
  deliveryPlace,
  lines,
}: Props) {
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [template, setTemplate] = useState<Template>('approval');
  const [text, setText] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [notice, setNotice] = useState('');
  const [botSending, setBotSending] = useState(false);

  useEffect(() => {
    if (open) {
      setSelected(new Set(lines.map((_, i) => i))); // 기본은 전체 선택 — 한 번에 다 보내는 게 보통이라
      setTemplate('approval');
      setImageFile(null);
      setNotice('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const selectedLines = lines.filter((_, i) => selected.has(i));

  useEffect(() => {
    if (!open) return;
    if (selectedLines.length === 0) {
      setText('');
      return;
    }
    const header = { vendor, department, manager, expectedDate, priceCompared, deliveryPlace };
    const items: PurchaseMessageLine[] = selectedLines.map((l) => ({
      category: l.category,
      model: l.model,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      currentStock: l.currentStock,
      safetyStock: l.safetyStock,
      reason: l.reason,
    }));
    setText(
      template === 'approval' ? buildApprovalRequestTextMulti(header, items) : buildOrderRequestTextMulti(header, items),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, template, selected, vendor, department, manager, expectedDate, priceCompared, deliveryPlace]);

  function toggleLine(i: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  }

  // 글자를 끌어 선택하다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(onClose);

  if (!open) return null;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setNotice('복사했어요 — 카톡에 붙여넣어 주세요.');
    } catch {
      setNotice('복사에 실패했어요. 직접 선택해서 복사해주세요.');
    }
  }

  async function handleShare() {
    type NavigatorShare = Navigator & {
      share?: (data: ShareData) => Promise<void>;
      canShare?: (data: ShareData) => boolean;
    };
    const nav = navigator as NavigatorShare;

    if (!nav.share) {
      await handleCopy();
      setNotice('이 브라우저는 공유하기를 지원하지 않아 텍스트를 복사했어요. 카톡에 붙여넣어 주세요.');
      return;
    }

    const shareData: ShareData = {
      title: template === 'approval' ? '매입승인요청' : '발주요청',
      text,
    };
    if (imageFile && nav.canShare?.({ files: [imageFile] })) {
      shareData.files = [imageFile];
    }

    try {
      await nav.share(shareData);
      setNotice('');
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setNotice('공유에 실패했어요 — 복사해서 보내주세요.');
      }
    }
  }

  function handlePasteImage(e: React.ClipboardEvent<HTMLDivElement>) {
    const item = Array.from(e.clipboardData.items).find((it) => it.type.startsWith('image/'));
    if (!item) return;
    const file = item.getAsFile();
    if (!file) return;
    e.preventDefault();
    setImageFile(file);
    setNotice('붙여넣은 이미지를 첨부했어요.');
  }

  async function handleBotSend() {
    setBotSending(true);
    const result = await sendPurchaseApprovalToKakaoBot(text);
    setBotSending(false);
    setNotice(result.ok ? `"${KAKAO_ROOM_LABEL}" 방으로 보냈어요.` : result.error);
  }

  return (
    <div className="modal-overlay open" {...overlay}>
      <div className="modal" style={{ width: '520px' }} onPaste={handlePasteImage}>
        <h2>📤 카톡으로 보내기</h2>
        <div className="sub">양식을 골라 내용을 확인하고 복사하거나 공유해요. 이미지는 Ctrl+V로 붙여넣을 수도 있어요.</div>

        <div style={{ display: 'flex', gap: '8px', margin: '12px 0' }}>
          <button
            type="button"
            className={`chip${template === 'approval' ? ' active' : ''}`}
            onClick={() => setTemplate('approval')}
          >
            매입승인요청
          </button>
          <button
            type="button"
            className={`chip${template === 'order' ? ' active' : ''}`}
            onClick={() => setTemplate('order')}
          >
            발주서(매입처용)
          </button>
        </div>

        {lines.length > 1 && (
          <div className="form-field" style={{ marginBottom: '10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label>보낼 품목 선택 ({selected.size}/{lines.length})</label>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button type="button" className="chip" onClick={() => setSelected(new Set(lines.map((_, i) => i)))}>
                  전체선택
                </button>
                <button type="button" className="chip" onClick={() => setSelected(new Set())}>
                  전체해제
                </button>
              </div>
            </div>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
                border: '1px solid var(--ink-200)',
                borderRadius: '8px',
                padding: '8px',
                marginTop: '6px',
                maxHeight: '140px',
                overflowY: 'auto',
              }}
            >
              {lines.map((l, i) => (
                <label key={i} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                  <input type="checkbox" checked={selected.has(i)} onChange={() => toggleLine(i)} />
                  {i + 1}. {l.model || '(품목명 없음)'} — {l.quantity}개
                </label>
              ))}
            </div>
          </div>
        )}

        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={12}
          style={{
            width: '100%',
            fontFamily: 'inherit',
            fontSize: '13px',
            padding: '10px',
            border: '1px solid var(--ink-200)',
            borderRadius: '8px',
            resize: 'vertical',
          }}
        />

        <div className="form-field" style={{ marginTop: '10px' }}>
          <label>이미지 첨부(선택 — 파일 선택 또는 이 창 안에서 Ctrl+V)</label>
          <input type="file" accept="image/*" onChange={(e) => setImageFile(e.target.files?.[0] ?? null)} />
          {imageFile && (
            <div style={{ fontSize: '11px', color: 'var(--ink-400)', marginTop: '4px' }}>
              {imageFile.name}{' '}
              <button type="button" className="chip" style={{ fontSize: '10.5px', padding: '1px 6px' }} onClick={() => setImageFile(null)}>
                제거
              </button>
            </div>
          )}
        </div>

        {notice && (
          <div style={{ fontSize: '12px', color: 'var(--indigo-600)', marginTop: '10px' }}>{notice}</div>
        )}

        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            닫기
          </button>
          <button type="button" className="btn btn-ghost" onClick={handleCopy} disabled={!text}>
            복사하기
          </button>
          <button type="button" className="btn btn-ghost" onClick={handleShare} disabled={!text}>
            공유하기
          </button>
          <button type="button" className="btn btn-primary" onClick={handleBotSend} disabled={!text || botSending}>
            {botSending ? '전송 중…' : `🤖 "${KAKAO_ROOM_LABEL}"로 전송`}
          </button>
        </div>
      </div>
    </div>
  );
}
