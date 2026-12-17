'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { NOTICE_KAKAO_ENABLED, noticeRoomByKey } from '@/lib/notice/config';
import { buildNoticeMessage } from '@/lib/notice/message';
import type { NoticeSendState } from '@/lib/notice/types';
import NoticeByField from './NoticeByField';
import type { NoticeDraft } from './NoticeEditor';
import { charLen, copyText, noticeApi, type PreviewOk } from './noticeShared';

/** 카톡 말풍선 — 미리 보기·확인 창 공용(글자 그대로, 화면에서 다시 조립하지 않음) */
export function ChatBubble({ room, message, draft, meta }: { room: string; message: string; draft?: boolean; meta?: string }) {
  return (
    <div className="nt-chat">
      <div className="nt-chat-room">{room}</div>
      <div className={`nt-bubble${draft ? ' is-draft' : ''}`}>{message}</div>
      {meta && <div className="nt-bubble-meta">{meta}</div>}
    </div>
  );
}

export type NoticeResultTone = 'good' | 'warn' | 'bad';
export function sendResultText(state: NoticeSendState): { tone: NoticeResultTone; text: string } {
  switch (state) {
    case 'sent':
      return { tone: 'good', text: '카톡 보내기 대기열에 넣었어요 ✓ (카톡봇이 곧 방에 올려요)' };
    case 'pending':
      return { tone: 'warn', text: '보내는 중이에요 — 잠시 뒤 아래 보낸 기록에서 확인해 주세요.' };
    case 'uncertain':
      return { tone: 'warn', text: '갔는지 몰라요 — 카톡방을 보고 아래 보낸 기록에서 [확인함]을 눌러 주세요.' };
    case 'failed':
      return { tone: 'bad', text: '못 보냈어요 — 아래 보낸 기록에서 이유를 보고 [🔁 다시 보내기]나 [📋 글 복사]를 쓰세요.' };
    default:
      return { tone: 'warn', text: '보내기 결과를 아래 보낸 기록에서 확인해 주세요.' };
  }
}

type Props = {
  noticeId: string;
  albumId: string;
  archived: boolean;
  dirty: boolean;
  draft: NoticeDraft;
  photoCount: number;
  photoBusy: boolean;
  /** 저장·사진 바뀜 때 올라가는 값 — 바뀌면 서버 글을 다시 받음 */
  refreshKey: string;
  /** 갔는지 모르는 앞 보내기가 남아 있음(uncertain_open) */
  uncertainOpen: boolean;
  /** 담당표 글(저장 전 글 미리 보기에만 — 보내기 확인 글로 쓰지 않음, 설계 2026-12-17-duty-rotation C4) */
  dutyText?: string;
  onResult: (tone: NoticeResultTone, text: string) => void;
  onSent: () => void;
};

type PreviewState = { phase: 'loading' } | { phase: 'ready'; data: PreviewOk } | { phase: 'fail'; code: string; error: string };

type Dlg = {
  message: string;
  room: string;
  roomLabel: string;
  nonce: string;
  again: boolean;
  info: string;
};

export default function NoticePreview({ noticeId, albumId, archived, dirty, draft, photoCount, photoBusy, refreshKey, uncertainOpen, dutyText = '', onResult, onSent }: Props) {
  const [pv, setPv] = useState<PreviewState>({ phase: 'loading' });
  const [dlg, setDlg] = useState<Dlg | null>(null);
  const [dlgBusy, setDlgBusy] = useState(false);
  const [dlgError, setDlgError] = useState('');
  const [opening, setOpening] = useState(false);
  const [copyFail, setCopyFail] = useState(false);
  const [copied, setCopied] = useState(false);
  const seq = useRef(0);

  async function loadPreview() {
    const my = ++seq.current;
    const r = await noticeApi.preview(noticeId);
    if (my !== seq.current) return;
    setPv(r.ok ? { phase: 'ready', data: r } : { phase: 'fail', code: r.code, error: r.error });
  }

  // 저장·사진이 바뀌면 잠깐 기다렸다가 서버 글을 다시 받음(사진을 여러 장 올릴 때 연달아 부르지 않게)
  useEffect(() => {
    const t = window.setTimeout(() => void loadPreview(), 400);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey, noticeId]);

  const draftBuilt = useMemo(() => {
    if (!dirty) return null;
    const origin = typeof window === 'undefined' ? '' : window.location.origin;
    return buildNoticeMessage({ title: draft.title, body: draft.body, photoCount, albumUrl: `${origin}/album?id=${albumId}`, dutyText });
  }, [dirty, draft.title, draft.body, photoCount, albumId, dutyText]);

  const draftRoom = noticeRoomByKey(draft.roomKey)?.label ?? '';
  const savedMessage = pv.phase === 'ready' ? pv.data.message : '';
  const copyTarget = dirty ? (draftBuilt && draftBuilt.ok ? draftBuilt.message : '') : savedMessage;

  async function doCopy() {
    if (!copyTarget) return;
    setCopied(false);
    const ok = await copyText(copyTarget);
    setCopyFail(!ok);
    setCopied(ok);
  }

  async function openSend() {
    if (opening || archived) return;
    setOpening(true);
    const r = await noticeApi.preview(noticeId);
    setOpening(false);
    if (!r.ok) {
      onResult('bad', r.error);
      return;
    }
    setDlgError('');
    setDlg({
      message: r.message,
      room: r.room || r.roomLabel,
      roomLabel: r.roomLabel,
      nonce: crypto.randomUUID().toLowerCase(),
      again: false,
      info: '',
    });
  }

  async function doSend() {
    if (!dlg || dlgBusy) return;
    setDlgBusy(true);
    setDlgError('');
    const r = await noticeApi.sendNow({ noticeId, seenMessage: dlg.message, nonce: dlg.nonce, again: dlg.again });
    setDlgBusy(false);
    if (r.ok) {
      const res = sendResultText(r.state);
      setDlg(null);
      onResult(res.tone, res.text);
      onSent();
      return;
    }
    if (r.code === 'changed') {
      const msg = r.message;
      if (msg) setDlg({ ...dlg, message: msg, info: '그 사이 글이 바뀌었어요 — 아래 글을 확인하세요' });
      else {
        setDlg(null);
        onResult('warn', '그 사이 글이 바뀌었어요 — 미리 보기를 확인하고 다시 눌러 주세요.');
        void loadPreview();
      }
      return;
    }
    if (r.code === 'too_soon') {
      setDlg({ ...dlg, again: true, info: '10분 전에 같은 방에 보냈어요 — 또 보낼까요?' });
      return;
    }
    setDlgError(r.error);
    if (r.code === 'already') onSent();
  }

  const canShowRoom = pv.phase === 'ready' ? pv.data.roomLabel : draftRoom;
  const whyBlock = archived
    ? '보관한 공지라 보낼 수 없어요'
    : dirty
      ? '먼저 저장해 주세요'
      : photoBusy
        ? '사진을 올리는 중이에요'
        : uncertainOpen
          ? '앞 보낸 글이 갔는지 몰라요 — 카톡방을 보고 [확인함]을 먼저'
          : pv.phase !== 'ready'
            ? pv.phase === 'loading'
              ? '글을 읽는 중이에요'
              : ''
            : '';
  const sendDisabled = !!whyBlock || pv.phase !== 'ready' || opening;

  return (
    <div className="panel nt-box">
      <div className="nt-box-title">
        <h3>💬 카톡 미리 보기</h3>
        <button type="button" className="btn btn-ghost" aria-label="미리 보기 다시 읽기" onClick={() => void loadPreview()}>
          🔄
        </button>
      </div>

      {dirty ? (
        <>
          <div className="nt-note tone-warn">저장하면 이렇게 가요 — 아래는 아직 저장 안 한 글이에요. 저장해야 보내져요.</div>
          {draftBuilt && draftBuilt.ok ? (
            <ChatBubble room={draftRoom} message={draftBuilt.message} draft meta={`저장하면 이렇게 · ${charLen(draftBuilt.message)}자`} />
          ) : (
            <div className="nt-note tone-bad" role="alert">
              {draftBuilt && draftBuilt.code === 'too_long' ? '글이 1,500자를 넘었어요 — 줄여 주세요.' : '글이나 사진이 있어야 보내요.'}
            </div>
          )}
        </>
      ) : pv.phase === 'loading' ? (
        <div className="loading-note">미리 보기를 읽는 중이에요…</div>
      ) : pv.phase === 'ready' ? (
        <ChatBubble room={canShowRoom} message={pv.data.message} meta={`저장된 글 기준 · ${charLen(pv.data.message)}자`} />
      ) : (
        <div className="nt-note tone-bad" role="alert">
          {pv.code === 'empty'
            ? '글이나 사진이 있어야 보내요 — 본문을 적어 저장하거나 사진을 올려 주세요.'
            : pv.code === 'too_long'
              ? '글이 1,500자를 넘었어요 — 줄여서 저장해 주세요.'
              : pv.error}{' '}
          {pv.code !== 'empty' && pv.code !== 'too_long' && (
            <button type="button" className="btn btn-ghost" onClick={() => void loadPreview()}>
              다시 읽기
            </button>
          )}
        </div>
      )}

      <div className="nt-preview-note">
        예약은 <b>보낼 때의 글</b>이 나가요. 글을 고친 뒤 저장하는 걸 잊지 마세요.
      </div>

      {NOTICE_KAKAO_ENABLED && !archived ? (
        <div className="nt-sendbar">
          <button type="button" className="btn btn-primary" disabled={sendDisabled} onClick={() => void openSend()}>
            {opening ? '여는 중…' : '📨 지금 보내기'}
          </button>
          <button type="button" className="btn btn-ghost" disabled={!copyTarget} onClick={() => void doCopy()}>
            📋 글 복사
          </button>
          {whyBlock && <span className="nt-why">{whyBlock}</span>}
        </div>
      ) : (
        <>
          <div className="nt-note">
            {archived ? '보관한 공지예요 — 되살리면 다시 보낼 수 있어요.' : '카톡 보내기는 아직 꺼져 있어요 — [📋 글 복사]로 카톡방에 붙여 주세요.'}
          </div>
          <div className="nt-sendbar is-static">
            <button type="button" className="btn btn-ghost" disabled={!copyTarget} onClick={() => void doCopy()}>
              📋 글 복사
            </button>
            {copied && <span className="nt-saved">복사했어요 ✓</span>}
          </div>
        </>
      )}
      {copied && NOTICE_KAKAO_ENABLED && <div className="nt-saved">복사했어요 ✓</div>}
      {copyFail && copyTarget && (
        <div className="nt-field">
          <span className="nt-hint">이 기기는 자동 복사가 안 돼요 — 아래 글을 길게 눌러 복사하세요.</span>
          <textarea className="nt-input" readOnly rows={6} value={copyTarget} onFocus={(e) => e.currentTarget.select()} />
        </div>
      )}

      {dlg &&
        createPortal(
          <div className="modal-overlay open" onClick={() => !dlgBusy && setDlg(null)}>
            <div className="modal nt-confirm" role="dialog" aria-modal="true" aria-label="공지 보내기 확인" onClick={(e) => e.stopPropagation()}>
              <h2>이 글을 카톡방에 보낼까요?</h2>
              <div className="nt-confirm-room">
                <small>보낼 방</small>
                <b>{dlg.room}</b>
              </div>
              {dlg.info && (
                <div className="itas-rpt-resend" role="alert">
                  {dlg.info}
                </div>
              )}
              <ChatBubble room={dlg.room} message={dlg.message} />
              <NoticeByField hint="보낸 기록에 남아요(카톡 글에는 안 들어가요)" />
              <p className="nt-confirm-ask">보낼까요?</p>
              <p className="nt-confirm-sub">카톡방 사람 모두가 봐요 · 보내면 되돌릴 수 없어요</p>
              {dlgError && (
                <div className="nt-note tone-bad" role="alert">
                  {dlgError}
                </div>
              )}
              <div className="modal-footer nt-foot">
                <button type="button" className="btn btn-ghost" disabled={dlgBusy} onClick={() => setDlg(null)}>
                  취소
                </button>
                <button type="button" className="btn btn-primary" disabled={dlgBusy} onClick={() => void doSend()}>
                  {dlgBusy ? '보내는 중…' : dlg.again ? '그래도 또 보내기' : '📨 보내기'}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
