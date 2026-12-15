'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import AutoRefreshPausedNote from '@/components/AutoRefreshPausedNote';
import MobileFilterRows from '@/components/MobileFilterRows';
import { NOTICE_ROOMS, NOTICE_TITLE_MAX } from '@/lib/notice/config';
import { noticeDeletable } from '@/lib/notice/message';
import { kstDateWithWeekday, nextOccurrence } from '@/lib/notice/schedule';
import type { NoticeListRow } from '@/lib/notice/types';
import { useAttentivePolling } from '@/lib/useAttentivePolling';
import { charLen, failKind, fmtKst, kstHm, LOGIN_TEXT, NO_TABLE_TEXT, noticeApi, STATE_CLASS, STATE_LABEL } from './noticeShared';

type Counts = { rulesOn: number; sentToday: number; problems: number };
type Phase = 'loading' | 'ready' | 'no_table' | 'login' | 'error';
const POLL_MS = 5 * 60_000;

function fullTime(ms: number): string {
  return `${kstDateWithWeekday(ms)} ${kstHm(ms)}`;
}

/** 다음 보낼 때 칸 — 건너뛰기 걸린 회차는 줄을 긋고 그다음을 보여 줌 */
function NextCell({ row }: { row: NoticeListRow }) {
  const rule = row.rule;
  if (!rule || !rule.enabled || !rule.nextRunAt) return <>-</>;
  const next = Date.parse(rule.nextRunAt);
  if (!Number.isFinite(next)) return <>-</>;
  const skipped = !!rule.skipAt && rule.skipAt === rule.nextRunAt;
  const after = skipped ? nextOccurrence(rule.spec, next) : null;
  return (
    <span className={`nt-next${rule.overdue ? ' is-late' : ''}`}>
      {skipped ? (
        <>
          <span className="is-skip">{fullTime(next)}</span>
          {after !== null ? fullTime(after) : '이번이 마지막이에요'}
        </>
      ) : (
        fullTime(next)
      )}
    </span>
  );
}

/**
 * 갤러리 카드 하나(2026-12-15 사용자 "리스트 형식보다는 사진 갤러리형식") — 첫 사진(없으면 📢) · 제목 · 방 · 예약 · 마지막 보냄 + 단추.
 * 단추: 진행 중 = 지울 수 있으면 [🗑 지우기], 카톡에 보낸 공지는 [📦 보관](사용자 12-14 "시험 공지와 안 보낸 공지만" 그대로) ·
 * 보관함 = [되살리기] + 지울 수 있으면 [🗑 지우기].
 */
function NoticeCard(props: {
  row: NoticeListRow;
  busy: boolean;
  locked: boolean;
  onDelete: () => void;
  onArchive: () => void;
  onRestore: () => void;
}) {
  const { row, busy, locked } = props;
  const archived = !!row.archivedAt;
  const deletable = noticeDeletable(row.title, row.everSent);
  const rule = row.rule;
  const href = `/notice/${row.id}`;
  return (
    <li className={`nt-card${archived ? ' is-archived' : ''}${busy ? ' is-busy' : ''}`}>
      <Link className="nt-card-cover" href={href} aria-label={`${row.title} 열기`}>
        {row.cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={row.cover} alt="" loading="lazy" decoding="async" />
        ) : (
          <span className="nt-card-noimg">
            <span aria-hidden="true">📢</span>
            {row.photoCount === null ? '사진을 못 읽었어요' : '사진 없음'}
          </span>
        )}
        {row.photoCount !== null && row.photoCount > 0 && <span className="nt-card-pcount">📷 {row.photoCount}</span>}
        {rule?.enabled && <span className={`nt-card-on${rule.overdue ? ' is-late' : ''}`}>{rule.overdue ? '⏰ 예약 늦음' : '⏰ 예약 켬'}</span>}
      </Link>
      <div className="nt-card-body">
        <Link className="nt-title nt-card-title" href={href}>
          {row.title}
        </Link>
        <dl className="nt-card-meta">
          <div>
            <dt>방</dt>
            <dd>{row.roomLabel || '-'}</dd>
          </div>
          <div>
            <dt>예약</dt>
            <dd>{rule ? rule.enabled ? rule.describe : <span className="nt-off">끔</span> : '-'}</dd>
          </div>
          {rule?.enabled && rule.nextRunAt && (
            <div>
              <dt>다음</dt>
              <dd>
                <NextCell row={row} />
              </dd>
            </div>
          )}
          <div>
            <dt>보냄</dt>
            <dd>
              {row.lastSend ? (
                <>
                  <span className={`nt-st ${STATE_CLASS[row.lastSend.state]}`}>{STATE_LABEL[row.lastSend.state]}</span> {fmtKst(row.lastSend.at)}
                </>
              ) : (
                <span className="nt-off">아직 안 보냄</span>
              )}
            </dd>
          </div>
        </dl>
      </div>
      <div className="nt-card-acts">
        <Link className="btn btn-ghost" href={href}>
          열기
        </Link>
        {archived && (
          <button type="button" className="btn btn-ghost" disabled={locked} onClick={props.onRestore}>
            {busy ? '…' : '되살리기'}
          </button>
        )}
        {deletable ? (
          <button type="button" className="btn btn-ghost nt-del" disabled={locked} onClick={props.onDelete}>
            {busy ? '지우는 중…' : '🗑 지우기'}
          </button>
        ) : (
          !archived && (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={locked}
              title="카톡에 보낸 공지는 시험 공지(제목에 시험·테스트)만 지울 수 있어요 — 목록에서 빼려면 보관"
              onClick={props.onArchive}
            >
              {busy ? '…' : '📦 보관'}
            </button>
          )
        )}
      </div>
    </li>
  );
}

export default function NoticeListView() {
  const router = useRouter();
  const [archived, setArchived] = useState(false);
  const [phase, setPhase] = useState<Phase>('loading');
  const [rows, setRows] = useState<NoticeListRow[] | null>(null);
  const [counts, setCounts] = useState<Counts>({ rulesOn: 0, sentToday: 0, problems: 0 });
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [note, setNote] = useState<{ tone: 'good' | 'warn' | 'bad'; text: string } | null>(null);
  const lastRunAt = useRef(0);
  const seq = useRef(0);

  const load = useCallback(async (arch: boolean, silent: boolean) => {
    const my = ++seq.current;
    lastRunAt.current = Date.now();
    if (!silent) setReading(true);
    const r = await noticeApi.list(arch);
    if (my !== seq.current) return;
    setReading(false);
    if (r.ok) {
      setRows(r.rows);
      setCounts(r.counts);
      setPhase('ready');
      setError('');
      return;
    }
    const k = failKind(r.code);
    if (k === 'no_table') setPhase('no_table');
    else if (k === 'login') setPhase('login');
    else {
      setError(r.error);
      setPhase((p) => (p === 'ready' ? p : 'error'));
    }
  }, []);

  useEffect(() => {
    setRows(null);
    setPhase('loading');
    setNote(null);
    void load(archived, false);
  }, [archived, load]);

  const { paused } = useAttentivePolling(() => void load(archived, true), POLL_MS, { lastRunAt: () => lastRunAt.current });

  // 카드 단추(2026-12-15) — 지우기 판정은 상세와 같은 noticeDeletable(화면은 단추만, 서버가 방금 읽은 값으로 다시 판정)
  async function doDelete(r: NoticeListRow) {
    if (busyId) return;
    const ask = [`「${r.title}」 공지를 지울까요? 되돌릴 수 없어요.`, '공지·예약·보낸 기록·사진이 모두 사라져요.'];
    if (r.everSent) ask.push('카톡방에 이미 올라간 글은 그대로 남고, 그 글의 사진 링크는 더 안 열려요.');
    if (!window.confirm(ask.join('\n'))) return;
    setBusyId(r.id);
    const res = await noticeApi.remove({ id: r.id, expectedUpdatedAt: r.updatedAt });
    setBusyId('');
    if (res.ok) {
      setRows((prev) => (prev ? prev.filter((x) => x.id !== r.id) : prev));
      setNote(res.photoWarning ? { tone: 'warn', text: `지웠어요. ${res.photoWarning}` } : { tone: 'good', text: `「${r.title}」 공지를 지웠어요.` });
    } else {
      setNote({ tone: 'bad', text: res.error });
    }
    void load(archived, true); // 숫자 카드·다른 사람이 고친 줄까지 다시
  }

  async function doArchive(r: NoticeListRow) {
    if (busyId) return;
    if (!window.confirm(`「${r.title}」 공지를 보관할까요? 예약도 같이 꺼져요. 보낸 카톡의 사진 링크는 계속 열려요.`)) return;
    setBusyId(r.id);
    const res = await noticeApi.archive(r.id);
    setBusyId('');
    if (res.ok) {
      setRows((prev) => (prev ? prev.filter((x) => x.id !== r.id) : prev));
      setNote({ tone: 'good', text: `보관했어요 — 예약도 꺼졌어요. [보관함]에서 다시 볼 수 있어요.` });
    } else {
      setNote({ tone: 'bad', text: res.error });
    }
    void load(archived, true);
  }

  async function doRestore(r: NoticeListRow) {
    if (busyId) return;
    setBusyId(r.id);
    const res = await noticeApi.restore(r.id);
    setBusyId('');
    if (res.ok) {
      setRows((prev) => (prev ? prev.filter((x) => x.id !== r.id) : prev));
      setNote({ tone: 'good', text: '되살렸어요 — [진행 중]에 있어요. 예약은 꺼진 채라 필요하면 다시 켜세요.' });
    } else {
      setNote({ tone: 'bad', text: res.error });
    }
    void load(archived, true);
  }

  const overdue = !!rows?.some((r) => r.rule?.overdue);

  return (
    <div className="app">
      <AutoRefreshPausedNote paused={paused} />

      {phase === 'no_table' && (
        <div className="ct-band warn">
          <span>{NO_TABLE_TEXT}</span>
        </div>
      )}
      {phase === 'login' && (
        <div className="ct-band warn">
          <span>{LOGIN_TEXT}</span>
        </div>
      )}
      {phase === 'error' && (
        <div className="ct-band bad" role="alert">
          <span>목록을 못 읽었어요{error ? ` — ${error}` : ''}</span>
          <button type="button" className="btn btn-ghost" onClick={() => void load(archived, false)}>
            다시 시도
          </button>
        </div>
      )}
      {phase === 'ready' && error && (
        <div className="ct-band bad" role="alert">
          <span>최신으로 못 읽었어요 — {error} (아래는 마지막으로 읽은 목록이에요)</span>
        </div>
      )}
      {phase === 'ready' && overdue && (
        <div className="ct-band bad" role="alert">
          <span>예약 장치가 안 깨운 것 같아요 — 보낼 시각이 10분 넘게 지났는데 안 갔어요(순서표 44번·CRON_SECRET 확인)</span>
        </div>
      )}

      {phase === 'loading' && (
        <div className="page-loading">
          <span className="nav-spinner" />
          공지를 불러오는 중이에요…
        </div>
      )}

      {phase === 'ready' && (
        <>
          <div className="nt-kpis" role="group" aria-label="숫자 카드">
            <div className="stat-card nt-kpi">
              <div className="stat-num">{counts.rulesOn}</div>
              <div className="stat-label">예약 켜짐</div>
            </div>
            <div className="stat-card nt-kpi">
              <div className="stat-num">{counts.sentToday}</div>
              <div className="stat-label">오늘 보냄</div>
            </div>
            <div className={`stat-card nt-kpi${counts.problems > 0 ? ' tone-bad' : ''}`}>
              <div className="stat-num">{counts.problems}</div>
              <div className="stat-label">실패·모름</div>
            </div>
          </div>

          <div className="nt-listbar">
            <span className="count-row nt-grow">
              <b>{rows?.length ?? 0}</b>건
            </span>
            <button type="button" className="btn btn-ghost" disabled={reading} onClick={() => void load(archived, false)}>
              {reading ? '읽는 중…' : '🔄 다시 읽기'}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
              + 새 공지
            </button>
          </div>

          <div className="panel nt-filters">
            <MobileFilterRows>
              <div className="filter-row">
                <span className="filter-label">보기</span>
                <div className="chip-group">
                  <button type="button" className={`chip${!archived ? ' active' : ''}`} onClick={() => setArchived(false)}>
                    진행 중
                  </button>
                  <button type="button" className={`chip${archived ? ' active' : ''}`} onClick={() => setArchived(true)}>
                    보관함
                  </button>
                </div>
              </div>
            </MobileFilterRows>
          </div>

          {note && (
            <div className={`ct-band ${note.tone}`} role="status">
              <span>{note.text}</span>
              <button type="button" className="btn btn-ghost" onClick={() => setNote(null)}>
                닫기
              </button>
            </div>
          )}

          {rows && rows.length > 0 ? (
            <ul className="nt-gallery" aria-label="공지 목록">
              {rows.map((r) => (
                <NoticeCard
                  key={r.id}
                  row={r}
                  busy={busyId === r.id}
                  locked={!!busyId}
                  onDelete={() => void doDelete(r)}
                  onArchive={() => void doArchive(r)}
                  onRestore={() => void doRestore(r)}
                />
              ))}
            </ul>
          ) : (
            <div className="panel nt-panel">
              <div className="empty-state">
                <div>📢</div>
                <div>{archived ? '보관한 공지가 없어요' : '아직 공지가 없어요. [+ 새 공지]로 시작해 보세요.'}</div>
              </div>
            </div>
          )}
        </>
      )}

      {creating && <NewNoticeDialog onClose={() => setCreating(false)} onCreated={(id) => router.push(`/notice/${id}`)} />}
    </div>
  );
}

function NewNoticeDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [title, setTitle] = useState('');
  const [roomKey, setRoomKey] = useState(NOTICE_ROOMS[0]?.key ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const len = charLen(title);

  async function create() {
    if (busy) return;
    if (!title.trim()) {
      setError('제목을 적어 주세요.');
      return;
    }
    if (len > NOTICE_TITLE_MAX) {
      setError(`제목은 ${NOTICE_TITLE_MAX}자까지예요.`);
      return;
    }
    setBusy(true);
    setError('');
    const r = await noticeApi.create({ title, body: '', roomKey });
    setBusy(false);
    if (r.ok) onCreated(r.id);
    else setError(r.error);
  }

  return createPortal(
    <div className="modal-overlay open" onClick={() => !busy && onClose()}>
      <div className="modal nt-new" role="dialog" aria-modal="true" aria-label="새 공지" onClick={(e) => e.stopPropagation()}>
        <h2>새 공지</h2>
        <div className="nt-field">
          <label htmlFor="nt-new-title">제목</label>
          <input id="nt-new-title" className="nt-input" value={title} maxLength={NOTICE_TITLE_MAX} autoFocus onChange={(e) => setTitle(e.target.value)} />
          <span className="nt-count">
            {len}/{NOTICE_TITLE_MAX}
          </span>
        </div>
        <div className="nt-field">
          <label htmlFor="nt-new-room">보낼 카톡방</label>
          <select id="nt-new-room" className="nt-input" value={roomKey} onChange={(e) => setRoomKey(e.target.value)}>
            {NOTICE_ROOMS.map((r) => (
              <option key={r.key} value={r.key}>
                {r.label}
              </option>
            ))}
          </select>
          <span className="nt-hint">정해 둔 방만 고를 수 있어요. 본문·사진은 만든 뒤에 적어요.</span>
        </div>
        {error && (
          <div className="nt-note tone-bad" role="alert">
            {error}
          </div>
        )}
        <div className="modal-footer nt-foot">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
            취소
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void create()}>
            {busy ? '만드는 중…' : '만들기'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
