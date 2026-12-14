'use client';

import { useState } from 'react';
import { NOTICE_KAKAO_ENABLED } from '@/lib/notice/config';
import { kakaoErrorText, skipReasonText } from '@/lib/notice/message';
import type { NoticeSendRow } from '@/lib/notice/types';
import { fmtKst, noticeApi, STATE_CLASS, STATE_LABEL } from './noticeShared';
import { sendResultText, type NoticeResultTone } from './NoticePreview';

/** 📜 보낸 기록 — 설계 §15-3 ⑧. 목록은 상세가 읽어 내려 줌(2분 폴링 = 상세). 다시 보내기·확인함·글 보기. */
type Props = {
  rows: NoticeSendRow[] | null;
  error: string;
  onReload: () => void;
  onResult: (tone: NoticeResultTone, text: string) => void;
};

function statusLabel(r: NoticeSendRow): string {
  if (r.state === 'missed') return `놓침${r.missedCount > 1 ? ` · ${r.missedCount}번` : ''}`;
  return STATE_LABEL[r.state];
}

function whyText(r: NoticeSendRow): string {
  if (r.state === 'skipped') return skipReasonText(r.skipReason);
  if (r.state === 'missed') return skipReasonText(r.skipReason || 'late');
  if (r.state === 'failed') return `${kakaoErrorText(r.kakaoError)} — [🔁 다시 보내기]나 [📋 글 복사]로 붙여 주세요`;
  if (r.state === 'uncertain') return `${kakaoErrorText(r.kakaoError)} — 카톡방을 보고 [확인함]을 눌러 주세요`;
  if (r.state === 'pending') return '보내는 중이에요';
  if (r.confirmedAt) return `확인함 ${fmtKst(r.confirmedAt)}`;
  return '';
}

export default function NoticeSendHistory({ rows, error, onReload, onResult }: Props) {
  const [open, setOpen] = useState(() => (typeof window === 'undefined' ? true : !window.matchMedia('(max-width:640px)').matches));
  const [busyId, setBusyId] = useState('');
  const [msgs, setMsgs] = useState<Record<string, { phase: 'loading' | 'ready' | 'error'; text: string }>>({});
  const [shown, setShown] = useState<Record<string, boolean>>({});

  async function toggleMessage(id: string) {
    const nowShown = !shown[id];
    setShown((s) => ({ ...s, [id]: nowShown }));
    if (!nowShown || msgs[id]?.phase === 'ready') return;
    setMsgs((m) => ({ ...m, [id]: { phase: 'loading', text: '' } }));
    const r = await noticeApi.sendMessage(id);
    setMsgs((m) => ({ ...m, [id]: r.ok ? { phase: 'ready', text: r.message } : { phase: 'error', text: r.error } }));
  }

  async function retry(r: NoticeSendRow) {
    if (busyId) return;
    if (!window.confirm('저장된 그 글 그대로 다시 카톡방에 보낼까요?')) return;
    setBusyId(r.id);
    const res = await noticeApi.retry(r.id);
    setBusyId('');
    if (res.ok) {
      const t = sendResultText(res.state);
      onResult(t.tone, t.text);
    } else onResult('bad', res.error);
    onReload();
  }

  async function confirmRow(r: NoticeSendRow) {
    if (busyId) return;
    const ask =
      r.state === 'uncertain'
        ? '카톡방을 확인하셨나요?\n글이 카톡방에 와 있으면 그대로 [확인]을 누르세요.\n안 왔으면 [확인]을 누른 뒤 [📨 지금 보내기]로 다시 보내세요.'
        : '카톡방에 직접 글을 붙여 보내셨다면 [확인]을 누르세요(보낸 것으로 표시돼요).';
    if (!window.confirm(ask)) return;
    setBusyId(r.id);
    const res = await noticeApi.confirm({ sendId: r.id, expectedSentAt: r.sentAt });
    setBusyId('');
    if (res.ok) onResult('good', '확인함으로 표시했어요.');
    else onResult('bad', res.error);
    onReload();
  }

  const count = rows?.length ?? 0;

  return (
    <details className="nt-fold" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>📜 보낸 기록{rows ? ` ${count}건` : ''}</summary>
      {error && (
        <div className="nt-note tone-bad" role="alert">
          {error}{' '}
          <button type="button" className="btn btn-ghost" onClick={onReload}>
            다시 읽기
          </button>
        </div>
      )}
      {rows && rows.length === 0 && !error && (
        <div className="empty-state">
          <div>📭</div>
          <div>아직 보낸 기록이 없어요</div>
        </div>
      )}
      {rows && rows.length > 0 && (
        <table className="m-cards nt-hist">
          <colgroup>
            <col style={{ width: '15%' }} />
            <col style={{ width: '9%' }} />
            <col style={{ width: '10%' }} />
            <col style={{ width: '14%' }} />
            <col style={{ width: '10%' }} />
            <col style={{ width: '24%' }} />
            <col style={{ width: '18%' }} />
          </colgroup>
          <thead>
            <tr>
              <th data-m="title">때</th>
              <th data-m="inline">종류</th>
              <th data-m="badge">상태</th>
              <th data-m="sub" data-label="방">
                방
              </th>
              <th data-m="inline" data-label="누가">
                누가
              </th>
              <th data-m="full" data-label="안내">
                안내
              </th>
              <th data-m="actions">관리</th>
            </tr>
          </thead>
          <tbody>
            {rows.flatMap((r) => {
              const canRetry = NOTICE_KAKAO_ENABLED && (r.state === 'failed' || (r.state === 'pending' && !r.sentAt && Date.now() - Date.parse(r.createdAt) > 120_000));
              const canConfirm = r.state === 'uncertain' || r.state === 'failed';
              const hasText = r.outcome === '';
              const m = msgs[r.id];
              const lines = [
                <tr key={r.id}>
                  <td>{fmtKst(r.scheduledFor ?? r.sentAt ?? r.createdAt)}</td>
                  <td>{r.kind === 'schedule' ? '예약' : '바로'}</td>
                  <td>
                    <span className={`nt-st ${STATE_CLASS[r.state]}`}>{statusLabel(r)}</span>
                  </td>
                  <td>{r.room || '-'}</td>
                  <td>{r.sentBy || '-'}</td>
                  <td>
                    <div className="nt-hist-why">{whyText(r)}</div>
                  </td>
                  <td>
                    <div className="nt-hist-acts">
                      {canRetry && (
                        <button type="button" className="btn btn-ghost" disabled={!!busyId} onClick={() => void retry(r)}>
                          {busyId === r.id ? '보내는 중…' : '🔁 다시 보내기'}
                        </button>
                      )}
                      {canConfirm && (
                        <button type="button" className="btn btn-ghost" disabled={!!busyId} onClick={() => void confirmRow(r)}>
                          확인함
                        </button>
                      )}
                      {hasText && (
                        <button type="button" className="btn btn-ghost" onClick={() => void toggleMessage(r.id)}>
                          {shown[r.id] ? '글 닫기' : '글 보기'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>,
              ];
              if (shown[r.id]) {
                lines.push(
                  <tr key={`${r.id}-more`} className="nt-hist-more">
                    <td colSpan={7}>
                      {!m || m.phase === 'loading' ? (
                        <div className="nt-hist-why">글을 읽는 중이에요…</div>
                      ) : m.phase === 'error' ? (
                        <div className="nt-hist-why">{m.text}</div>
                      ) : (
                        <pre className="nt-hist-pre">{m.text}</pre>
                      )}
                    </td>
                  </tr>,
                );
              }
              return lines;
            })}
          </tbody>
        </table>
      )}
      {!rows && !error && <div className="loading-note">기록을 읽는 중이에요…</div>}
    </details>
  );
}
