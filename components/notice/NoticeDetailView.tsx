'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import AutoRefreshPausedNote from '@/components/AutoRefreshPausedNote';
import { useAttentivePolling } from '@/lib/useAttentivePolling';
import { NOTICE_DUTY_ENABLED } from '@/lib/notice/config';
import { dutyTextNow } from '@/lib/notice/duty';
import { noticeDeletable } from '@/lib/notice/message';
import type { NoticeDetail, NoticeDutyView, NoticeRuleView, NoticeSendRow } from '@/lib/notice/types';
import NoticeByField from './NoticeByField';
import NoticeDutyPanel from './NoticeDutyPanel';
import NoticeEditor, { type NoticeDraft } from './NoticeEditor';
import NoticePhotoBox from './NoticePhotoBox';
import NoticePreview, { type NoticeResultTone } from './NoticePreview';
import NoticeSchedulePanel from './NoticeSchedulePanel';
import NoticeSendHistory from './NoticeSendHistory';
import { refreshDutyToday } from './dutyToday';
import { failKind, NO_TABLE_TEXT, noticeApi } from './noticeShared';
import { useNoticePhotos } from './useNoticePhotos';

type Phase = 'loading' | 'ready' | 'notfound' | 'no_table' | 'error';
const SENDS_POLL_MS = 2 * 60_000;

export default function NoticeDetailView({ id }: { id: string }) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>('loading');
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState<NoticeDetail | null>(null);
  const [draft, setDraft] = useState<NoticeDraft>({ title: '', body: '', roomKey: '' });
  const [dirty, setDirty] = useState(false);
  const [sends, setSends] = useState<NoticeSendRow[] | null>(null);
  const [sendsError, setSendsError] = useState('');
  const [result, setResult] = useState<{ tone: NoticeResultTone; text: string } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bump, setBump] = useState(0);
  /** 저장된 담당(담당 상자가 알려 줌) — 카톡 미리 보기가 다시 읽게·저장 전 글에 붙이게 */
  const [duty, setDuty] = useState<NoticeDutyView | null>(null);
  const lastSendsAt = useRef(0);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const photos = useNoticePhotos(id, phase === 'ready');

  const loadNotice = useCallback(async () => {
    const r = await noticeApi.get(id);
    if (!alive.current) return;
    if (r.ok) {
      setNotice(r.notice);
      setPhase('ready');
      setLoadError('');
      return;
    }
    if (failKind(r.code) === 'no_table') setPhase('no_table');
    else if (r.code === 'not_found') setPhase('notfound');
    else {
      setLoadError(r.error);
      setPhase((p) => (p === 'ready' ? p : 'error'));
    }
  }, [id]);

  const loadSends = useCallback(async () => {
    lastSendsAt.current = Date.now();
    const r = await noticeApi.sends(id);
    if (!alive.current) return;
    if (r.ok) {
      setSends(r.rows);
      setSendsError('');
    } else if (r.code === 'no_table') {
      setSends([]);
    } else setSendsError(r.error);
  }, [id]);

  useEffect(() => {
    void loadNotice();
    void loadSends();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // 기록만 2분마다(글·예약은 안 읽음 — 입력 중인 칸을 덮지 않게)
  const { paused } = useAttentivePolling(() => void loadSends(), SENDS_POLL_MS, { lastRunAt: () => lastSendsAt.current });

  const onDraft = useCallback((d: NoticeDraft, isDirty: boolean) => {
    setDraft(d);
    setDirty(isDirty);
  }, []);

  function show(tone: NoticeResultTone, text: string) {
    setResult({ tone, text });
  }

  // 결과 띠: 보냄(good)만 8초 뒤 닫음 — 모름·실패는 저절로 안 닫힘
  useEffect(() => {
    if (!result || result.tone !== 'good') return;
    const t = window.setTimeout(() => setResult(null), 8000);
    return () => window.clearTimeout(t);
  }, [result]);

  function onRule(rule: NoticeRuleView) {
    setNotice((n) => (n ? { ...n, rule } : n));
    refreshDutyToday(); // 오늘 팝업·홈 띠도 바뀐 예약으로(건너뛰기 등)
  }

  async function reloadAll() {
    setBump((b) => b + 1);
    await Promise.all([loadNotice(), loadSends(), photos.reload()]);
  }

  async function doCopy() {
    if (!notice || busy) return;
    setMenuOpen(false);
    setBusy(true);
    const r = await noticeApi.copy(notice.id);
    setBusy(false);
    if (r.ok) router.push(`/notice/${r.id}`);
    else show('bad', r.error);
  }

  async function doArchive() {
    if (!notice || busy) return;
    setMenuOpen(false);
    if (!window.confirm('이 공지를 보관할까요? 예약도 같이 꺼져요. 보낸 카톡의 사진 링크는 계속 열려요.')) return;
    setBusy(true);
    const r = await noticeApi.archive(notice.id);
    setBusy(false);
    if (r.ok) {
      setNotice(r.notice);
      show('good', '보관했어요. 예약은 꺼졌어요.');
    } else show('bad', r.error);
  }

  async function doRestore() {
    if (!notice || busy) return;
    setMenuOpen(false);
    setBusy(true);
    const r = await noticeApi.restore(notice.id);
    setBusy(false);
    if (r.ok) {
      setNotice(r.notice);
      show('good', '되살렸어요. 예약은 꺼진 채라 필요하면 다시 켜세요.');
    } else show('bad', r.error);
  }

  // 지우기(사용자 12-14 "시험 공지와 안 보낸 공지만") — 화면은 단추만 가림, 서버가 다시 판정
  async function doDelete(everSent: boolean) {
    if (!notice || busy) return;
    setMenuOpen(false);
    const ask = ['이 공지를 지울까요? 되돌릴 수 없어요.', '공지·예약·보낸 기록·사진이 모두 사라져요.'];
    if (everSent) ask.push('카톡방에 이미 올라간 글은 그대로 남고, 그 글의 사진 링크는 더 안 열려요.');
    if (!window.confirm(ask.join('\n'))) return;
    setBusy(true);
    const r = await noticeApi.remove({ id: notice.id, expectedUpdatedAt: notice.updatedAt });
    setBusy(false);
    if (r.ok) {
      if (r.photoWarning) window.alert(r.photoWarning);
      router.push('/notice');
    } else show('bad', r.error);
  }

  if (phase === 'loading') {
    return (
      <div className="app">
        <div className="page-loading">
          <span className="nav-spinner" />
          공지를 불러오는 중이에요…
        </div>
      </div>
    );
  }
  if (phase === 'no_table') {
    return (
      <div className="app">
        <div className="ct-band warn">
          <span>{NO_TABLE_TEXT}</span>
        </div>
      </div>
    );
  }
  if (phase === 'notfound') {
    return (
      <div className="app">
        <div className="empty-state">
          <div>📭</div>
          <div>없는 공지예요</div>
        </div>
        <p>
          <Link className="btn btn-ghost" href="/notice">
            ← 공지 목록
          </Link>
        </p>
      </div>
    );
  }
  if (phase === 'error' || !notice) {
    return (
      <div className="app">
        <div className="ct-band bad" role="alert">
          <span>공지를 못 읽었어요{loadError ? ` — ${loadError}` : ''}</span>
          <button type="button" className="btn btn-ghost" onClick={() => void loadNotice()}>
            다시 시도
          </button>
        </div>
      </div>
    );
  }

  const archived = !!notice.archivedAt;
  const hasSent = !!sends?.some((s) => s.state === 'sent' || s.state === 'uncertain');
  const uncertainOpen = !!sends?.some((s) => s.state === 'uncertain');
  const everSent = !!sends?.some((s) => !!s.sentAt);
  const canDelete = sends !== null && noticeDeletable(notice.title, everSent);
  // 저장 전 글 미리 보기에만 붙이는 담당표(설계 C4 — 보내기 확인 글로는 안 씀, 서버가 다시 만듦)
  const rule = notice.rule;
  const draftDutyText =
    NOTICE_DUTY_ENABLED && duty?.enabled && !duty.invalid && rule ? (dutyTextNow(duty.spec, rule.spec, rule.skipAt ? Date.parse(rule.skipAt) : null, Date.now()) ?? '') : '';
  const refreshKey = `${notice.updatedAt}|${photos.photos.length}|${bump}|${duty?.rev ?? 0}|${duty?.enabled ? 1 : 0}`;

  return (
    <div className="app">
      <AutoRefreshPausedNote paused={paused} />
      {archived && (
        <div className="ct-band muted">
          <span>보관한 공지예요 — 예약은 꺼져 있어요. 되살리면 다시 쓸 수 있어요.</span>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void doRestore()}>
            되살리기
          </button>
        </div>
      )}
      {notice.rule?.overdue && (
        <div className="ct-band bad" role="alert">
          <span>예약 시각이 지났는데 안 갔어요 — 예약 장치가 안 깨운 것 같아요(순서표 44번·CRON_SECRET 확인)</span>
        </div>
      )}
      {result && (
        <div className={`ct-band ${result.tone}`} role="status">
          <span>{result.text}</span>
          <button type="button" className="btn btn-ghost" onClick={() => setResult(null)}>
            닫기
          </button>
        </div>
      )}

      <div className="nt-head">
        <Link className="nt-back" href="/notice">
          ← 공지 목록
        </Link>
        <h2>{notice.title}</h2>
        <div className="nt-head-actions">
          <button type="button" className="btn btn-ghost" aria-label="다시 읽기" disabled={busy} onClick={() => void reloadAll()}>
            🔄
          </button>
          {/* 2026-12-15 사용자 "삭제하는게 안보이고" — ⋯ 메뉴 안에만 있던 지우기를 위로 꺼냄(판정·확인 창은 그대로) */}
          {canDelete && (
            <button type="button" className="btn btn-ghost nt-del" disabled={busy} onClick={() => void doDelete(everSent)}>
              🗑 지우기
            </button>
          )}
          <div className="ct-menu-wrap">
            <button type="button" className="btn btn-ghost" aria-label="더보기" onClick={() => setMenuOpen((v) => !v)}>
              ⋯
            </button>
            {menuOpen && (
              <>
                <div className="ct-menu-backdrop" onClick={() => setMenuOpen(false)} />
                <div className="ct-menu">
                  <button type="button" onClick={() => void doCopy()}>
                    📄 복사해서 새 공지
                  </button>
                  {archived ? (
                    <button type="button" onClick={() => void doRestore()}>
                      되살리기
                    </button>
                  ) : (
                    <button type="button" onClick={() => void doArchive()}>
                      보관하기
                    </button>
                  )}
                  {!canDelete && sends !== null && (
                    <button type="button" disabled title="카톡에 보낸 공지는 시험 공지(제목에 시험·테스트)만 지울 수 있어요">
                      🗑 지우기 — 보낸 공지는 보관만
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <NoticeByField />

      <div className="nt-detail">
        <div className="nt-col">
          <NoticeEditor notice={notice} ruleEnabled={!!notice.rule?.enabled} onSaved={setNotice} onReload={() => void reloadAll()} onDraftChange={onDraft} />
          <NoticePhotoBox state={photos} archived={archived} hasSent={hasSent} />
          <NoticeDutyPanel noticeId={notice.id} title={notice.title} archived={archived} rule={notice.rule} reloadKey={bump} onDuty={setDuty} />
        </div>
        <div className="nt-col">
          <NoticePreview
            noticeId={notice.id}
            albumId={notice.albumId}
            archived={archived}
            dirty={dirty}
            draft={draft}
            photoCount={photos.photos.length}
            photoBusy={photos.busy}
            refreshKey={refreshKey}
            uncertainOpen={uncertainOpen}
            dutyText={draftDutyText}
            onResult={show}
            onSent={() => void loadSends()}
          />
          <NoticeSchedulePanel noticeId={notice.id} archived={archived} rule={notice.rule} onRule={onRule} onReload={() => void reloadAll()} />
        </div>
      </div>

      <div className="panel nt-box nt-fold-wrap">
        <NoticeSendHistory rows={sends} error={sendsError} onReload={() => void loadSends()} onResult={show} />
      </div>
    </div>
  );
}
