'use client';

import { useEffect, useRef, useState } from 'react';
import { NOTICE_BODY_MAX, NOTICE_ROOMS, NOTICE_TITLE_MAX } from '@/lib/notice/config';
import type { NoticeDetail } from '@/lib/notice/types';
import { charLen, noticeApi } from './noticeShared';

export type NoticeDraft = { title: string; body: string; roomKey: string };

/** ✍️ 글쓰기 — 설계 §15-3 ④. 저장은 사람이 [저장]을 눌러야(예약은 저장된 글이 나감). */
type Props = {
  notice: NoticeDetail;
  /** 예약이 켜져 있나(방을 바꿀 때 확인 문구 — N12) */
  ruleEnabled: boolean;
  onSaved: (n: NoticeDetail) => void;
  onReload: () => void;
  onDraftChange: (d: NoticeDraft, dirty: boolean) => void;
};

export default function NoticeEditor({ notice, ruleEnabled, onSaved, onReload, onDraftChange }: Props) {
  const [title, setTitle] = useState(notice.title);
  const [body, setBody] = useState(notice.body);
  const [roomKey, setRoomKey] = useState(notice.roomKey);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const baseRef = useRef(notice.updatedAt);

  // 서버 쪽 값이 바뀌었을 때(저장·새로 읽기) 입력 칸을 맞춤
  useEffect(() => {
    if (baseRef.current === notice.updatedAt && title === notice.title) return;
    baseRef.current = notice.updatedAt;
    setTitle(notice.title);
    setBody(notice.body);
    setRoomKey(notice.roomKey);
    setConflict(false);
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notice.updatedAt]);

  const dirty = title !== notice.title || body !== notice.body || roomKey !== notice.roomKey;
  useEffect(() => {
    onDraftChange({ title, body, roomKey }, dirty);
    if (dirty) setJustSaved(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, body, roomKey, dirty]);

  const archived = !!notice.archivedAt;
  const titleLen = charLen(title);
  const bodyLen = charLen(body);
  const over = titleLen > NOTICE_TITLE_MAX || bodyLen > NOTICE_BODY_MAX;
  const roomKnown = NOTICE_ROOMS.some((r) => r.key === roomKey);

  async function save() {
    if (saving || archived || !dirty) return;
    if (!title.trim()) {
      setError('제목을 적어 주세요.');
      return;
    }
    if (over) {
      setError('글자 수가 넘었어요 — 줄여 주세요.');
      return;
    }
    if (roomKey !== notice.roomKey && ruleEnabled) {
      const ok = window.confirm(
        '이 공지는 예약이 켜져 있어요. 방을 바꾸면 다음 예약부터 새 방으로 가요. 그 방에는 다른 보고(출고·반출·입고·ITAS)도 같이 가요. 바꿀까요?',
      );
      if (!ok) return;
    }
    setSaving(true);
    setError('');
    setConflict(false);
    const r = await noticeApi.update({ id: notice.id, expectedUpdatedAt: notice.updatedAt, title, body, roomKey });
    setSaving(false);
    if (r.ok) {
      setJustSaved(true);
      onSaved(r.notice);
      return;
    }
    if (r.code === 'conflict') {
      setConflict(true);
      return;
    }
    setError(r.error);
  }

  return (
    <div className="panel nt-box">
      <div className="nt-box-title">
        <h3>✍️ 글쓰기</h3>
        <span className="nt-sub">카톡방 사람 모두가 봐요</span>
      </div>
      {conflict && (
        <div className="nt-note tone-warn" role="alert">
          다른 사람이 먼저 고쳤어요 —{' '}
          <button type="button" className="btn btn-ghost" onClick={onReload}>
            새로 읽기
          </button>
        </div>
      )}
      {error && (
        <div className="nt-note tone-bad" role="alert">
          {error}
        </div>
      )}
      <div className="nt-field">
        <label htmlFor="nt-title">제목</label>
        <input id="nt-title" className="nt-input" value={title} maxLength={NOTICE_TITLE_MAX} disabled={archived} onChange={(e) => setTitle(e.target.value)} />
        <span className={`nt-count${titleLen > NOTICE_TITLE_MAX ? ' is-over' : ''}`}>
          {titleLen}/{NOTICE_TITLE_MAX}
        </span>
      </div>
      <div className="nt-field">
        <label htmlFor="nt-room">보낼 카톡방</label>
        <select id="nt-room" className="nt-input" value={roomKey} disabled={archived} onChange={(e) => setRoomKey(e.target.value)}>
          {!roomKnown && <option value={roomKey}>목록에 없는 방({roomKey})</option>}
          {NOTICE_ROOMS.map((r) => (
            <option key={r.key} value={r.key}>
              {r.label}
            </option>
          ))}
        </select>
        <span className="nt-hint">정해 둔 방만 고를 수 있어요. 이 방에는 다른 보고도 같이 가요.</span>
      </div>
      <div className="nt-field">
        <label htmlFor="nt-body">본문</label>
        <textarea id="nt-body" className="nt-input" rows={9} value={body} disabled={archived} onChange={(e) => setBody(e.target.value)} />
        <span className={`nt-count${bodyLen > NOTICE_BODY_MAX ? ' is-over' : ''}`}>
          {bodyLen}/{NOTICE_BODY_MAX}
        </span>
      </div>
      {!archived && (
        <div className="nt-savebar">
          <button type="button" className="btn btn-primary" disabled={saving || !dirty} onClick={() => void save()}>
            {saving ? '저장하는 중…' : '💾 저장'}
          </button>
          {dirty ? <span className="nt-dirty">저장 안 한 내용이 있어요</span> : justSaved ? <span className="nt-saved">저장됨 ✓</span> : null}
        </div>
      )}
    </div>
  );
}
