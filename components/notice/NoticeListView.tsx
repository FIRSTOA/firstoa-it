'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import AutoRefreshPausedNote from '@/components/AutoRefreshPausedNote';
import MobileFilterRows from '@/components/MobileFilterRows';
import { NOTICE_ROOMS, NOTICE_TITLE_MAX } from '@/lib/notice/config';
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

export default function NoticeListView() {
  const router = useRouter();
  const [archived, setArchived] = useState(false);
  const [phase, setPhase] = useState<Phase>('loading');
  const [rows, setRows] = useState<NoticeListRow[] | null>(null);
  const [counts, setCounts] = useState<Counts>({ rulesOn: 0, sentToday: 0, problems: 0 });
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [creating, setCreating] = useState(false);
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
    void load(archived, false);
  }, [archived, load]);

  const { paused } = useAttentivePolling(() => void load(archived, true), POLL_MS, { lastRunAt: () => lastRunAt.current });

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

          {rows && rows.length > 0 ? (
            <div className="panel nt-panel">
              <table className="m-cards nt-table">
                <colgroup>
                  <col style={{ width: '24%' }} />
                  <col style={{ width: '13%' }} />
                  <col style={{ width: '17%' }} />
                  <col style={{ width: '17%' }} />
                  <col style={{ width: '17%' }} />
                  <col style={{ width: '12%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th data-m="title">제목</th>
                    <th data-m="inline" data-label="방">
                      방
                    </th>
                    <th data-m="inline">예약</th>
                    <th data-m="full" data-label="다음 보낼 때">
                      다음 보낼 때
                    </th>
                    <th data-m="badge">마지막 보냄</th>
                    <th data-m="actions">관리</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className={r.archivedAt ? 'is-archived' : undefined}>
                      <td>
                        <Link className="nt-title" href={`/notice/${r.id}`}>
                          {r.title}
                        </Link>
                      </td>
                      <td>{r.roomLabel || '-'}</td>
                      <td>{r.rule ? r.rule.enabled ? r.rule.describe : <span className="nt-off">끔</span> : '-'}</td>
                      <td>
                        <NextCell row={r} />
                      </td>
                      <td>
                        {r.lastSend ? (
                          <>
                            <span className={`nt-st ${STATE_CLASS[r.lastSend.state]}`}>{STATE_LABEL[r.lastSend.state]}</span>
                            <div className="nt-sub">{fmtKst(r.lastSend.at)}</div>
                          </>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td>
                        <Link className="btn btn-ghost" href={`/notice/${r.id}`}>
                          열기
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
