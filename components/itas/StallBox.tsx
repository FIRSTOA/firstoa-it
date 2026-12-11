'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getItasStall, saveItasTicketStall } from '@/app/itas/stallActions';
import { ageDays, promiseState, STALL_NOTE_MAX, STALL_REASONS, checkStallInput, type ItasStall, type StallReason } from '@/lib/itas/stall';

/** SQL 순서표 번호(supabase/README.md 맨 아래 줄 다음 번호) — 바뀌면 여기 한 곳만 */
const STALL_SQL_NO = 41;

type Loaded = { today: string; receiptDate: string; stall: ItasStall | null };
type Phase = 'idle' | 'loading' | 'ready' | 'no_table' | 'error';

type Props = {
  ticketId: string;
  /** 이 접수에 처리 줄이 열려 있나(없으면 읽지도 않음) */
  hasWork: boolean;
  /** 아직 안 끝난 접수인가(isOpenForIt) — 끝났으면 흐리게 */
  open: boolean;
  /** 저장하는 사람 이름(상세가 기억해 둔 값 — 처리 폼과 같은 값) */
  by: string;
  onByChange: (v: string) => void;
  onRedirect: (path: string) => void;
};

/** '2026-12-08T…Z' → 한국 날짜 '12/08' (브라우저 시간대와 무관) */
function sinceMd(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const m = parts.find((p) => p.type === 'month')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  return m && day ? `${m}/${day}` : '';
}

/**
 * ⏸ 멈춘 이유 상자 — 접수마다 이유 칩 하나(부품 대기·고객 연락 대기·업체 대기·방문 약속·교체기 준비·그 밖).
 * 열 때 1번 읽고, 저장·지우기 뒤에만 다시 그려요(폴링 없음). 이 앱에만 남고 CS·시트·카톡으로는 안 가요 —
 * 처리 폼의 [저장]·CS 보내기와 단추도 호출도 따로예요.
 */
export default function StallBox({ ticketId, hasWork, open, by, onByChange, onRedirect }: Props) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [reason, setReason] = useState<StallReason | ''>('');
  const [promiseDate, setPromiseDate] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [conflict, setConflict] = useState(false);
  const startedRef = useRef(false);

  const applyStall = useCallback((s: ItasStall | null) => {
    setReason(s?.reason ?? '');
    setPromiseDate(s?.promiseDate ?? '');
    setNote(s?.note ?? '');
  }, []);

  const load = useCallback(async () => {
    setPhase('loading');
    setErr('');
    try {
      const res = await getItasStall(ticketId);
      if (res.ok) {
        setLoaded({ today: res.today, receiptDate: res.receiptDate, stall: res.stall });
        applyStall(res.stall);
        setConflict(false);
        setPhase('ready');
      } else if (res.code === 'merged' && res.redirectTo) {
        onRedirect(res.redirectTo);
      } else if (res.code === 'no_table') {
        setPhase('no_table');
      } else {
        setErr(res.error);
        setPhase('error');
      }
    } catch {
      setErr('멈춘 이유를 읽지 못했어요 — 인터넷 연결을 확인하고 다시 눌러 주세요.');
      setPhase('error');
    }
  }, [ticketId, applyStall, onRedirect]);

  // 처리 줄이 열린 뒤 한 번만 읽음
  useEffect(() => {
    if (!hasWork || startedRef.current) return;
    startedRef.current = true;
    void load();
  }, [hasWork, load]);

  const saved = loaded?.stall ?? null;
  const dirty =
    phase === 'ready' &&
    (reason !== (saved?.reason ?? '') ||
      (reason === 'visit' && promiseDate !== (saved?.promiseDate ?? '')) ||
      (reason !== '' && note.trim() !== (saved?.note ?? '').trim()));

  function pickReason(k: StallReason) {
    setMsg('');
    setErr('');
    setReason((cur) => (cur === k ? '' : k));
  }

  async function submit(clear: boolean) {
    if (busy || !loaded) return;
    const input = {
      ticketId,
      reason: clear ? ('' as const) : reason,
      promiseDate: clear || reason !== 'visit' ? '' : promiseDate,
      note: clear ? '' : note,
      by: by.trim(),
    };
    const bad = checkStallInput(input, loaded.today);
    if (bad) {
      setErr(bad);
      return;
    }
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const res = await saveItasTicketStall(input, saved?.updatedAt ?? '');
      if (res.ok) {
        setLoaded({ ...loaded, stall: res.stall });
        applyStall(res.stall);
        setConflict(false);
        setMsg(res.stall ? '저장됨 ✓ — CS 로는 안 가요(이 앱에만 남아요)' : '이유를 지웠어요 ✓');
      } else if (res.code === 'conflict') {
        setConflict(true);
      } else if (res.code === 'merged' && res.redirectTo) {
        onRedirect(res.redirectTo);
      } else if (res.code === 'no_table') {
        setPhase('no_table');
      } else {
        setErr(res.error);
      }
    } catch {
      setErr('저장하지 못했어요 — 인터넷 연결을 확인하고 다시 눌러 주세요. (적은 내용은 그대로 있어요)');
    } finally {
      setBusy(false);
    }
  }

  const age = loaded ? ageDays(loaded.receiptDate, loaded.today) : null;
  const pState = reason === 'visit' ? promiseState(promiseDate || null, loaded?.today ?? '') : '';
  const needName = by.trim() === '';

  return (
    <div className={`panel itas-stallbox${open ? '' : ' is-closed'}`}>
      <div className="itas-stallbox-head">
        <h3>⏸ 멈춘 이유{age !== null && open ? ` · 접수 D+${age}` : ''}</h3>
        {phase === 'ready' && (
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void load()}>
            🔄
          </button>
        )}
      </div>

      {!hasWork ? (
        <div className="itas-note">처리 줄이 열리면 쓸 수 있어요(화면을 연 뒤 잠깐 기다려 주세요).</div>
      ) : phase === 'idle' || phase === 'loading' ? (
        <div className="itas-note">불러오는 중이에요…</div>
      ) : phase === 'no_table' ? (
        <div className="itas-band is-warn" role="alert">
          <span>멈춘 이유 표가 아직 없어요 — SQL 순서표 {STALL_SQL_NO}번을 먼저 실행해 주세요. (그 전에도 접수 며칠째(D+n)는 보여요)</span>
        </div>
      ) : phase === 'error' ? (
        <div className="itas-band is-warn" role="alert">
          <span>{err || '멈춘 이유를 읽지 못했어요'}</span>
          <button type="button" className="btn btn-ghost" onClick={() => void load()}>
            다시 읽기
          </button>
        </div>
      ) : (
        <div className="itas-stallbox-body">
          {!open && <div className="itas-note">끝난 접수라 목록엔 안 보여요(다시 열리면 보여요). 바꾸는 건 가능해요.</div>}
          {saved && (
            <div className="itas-note">
              지금 저장된 이유: <b>{STALL_REASONS.find((r) => r.key === saved.reason)?.label}</b>
              {sinceMd(saved.since) ? ` · ${sinceMd(saved.since)}부터` : ''}
              {saved.updatedBy ? ` · ${saved.updatedBy}` : ''}
            </div>
          )}

          <div className="itas-stall-chips" role="group" aria-label="멈춘 이유 고르기">
            {STALL_REASONS.map((r) => (
              <button
                key={r.key}
                type="button"
                className={`chip itas-stall-pick${reason === r.key ? ' active' : ''}`}
                aria-pressed={reason === r.key}
                disabled={busy}
                onClick={() => pickReason(r.key)}
              >
                {r.icon} {r.label}
              </button>
            ))}
          </div>

          {reason === 'visit' && (
            <label className="itas-stall-field">
              <span>방문 날짜 (꼭 적어 주세요)</span>
              <input type="date" value={promiseDate} disabled={busy} onChange={(e) => setPromiseDate(e.target.value)} />
              {pState === 'past' && <small className="is-red">이미 지난 날짜예요</small>}
              {pState === 'today' && <small className="is-warn">오늘이에요</small>}
            </label>
          )}
          {reason !== '' && (
            <label className="itas-stall-field">
              <span>{reason === 'other' ? '메모 (꼭 적어 주세요)' : '메모 (선택)'}</span>
              <input
                type="text"
                value={note}
                maxLength={STALL_NOTE_MAX}
                disabled={busy}
                placeholder={reason === 'parts' ? '예: SSD 주문함, 목요일 도착' : reason === 'other' ? '예: 고객 사정으로 보류' : '예: OO상사 담당자 회신 기다림'}
                onChange={(e) => setNote(e.target.value)}
              />
              <small>{note.length}/{STALL_NOTE_MAX}자 · 이름·전화번호는 적지 마세요</small>
            </label>
          )}

          <label className="itas-stall-field">
            <span>저장하는 사람</span>
            <input type="text" value={by} maxLength={20} disabled={busy} placeholder="이름 (예: 홍길동)" onChange={(e) => onByChange(e.target.value)} />
          </label>

          {conflict && (
            <div className="itas-band is-warn" role="alert">
              <span>그 사이 바뀌었어요 — 다시 읽은 뒤 저장해 주세요.</span>
              <button type="button" className="btn btn-ghost" onClick={() => void load()}>
                다시 읽기
              </button>
            </div>
          )}
          {err && (
            <div className="itas-band is-warn" role="alert">
              <span>{err}</span>
            </div>
          )}

          <div className="itas-stall-actions">
            <button type="button" className="btn btn-primary" disabled={busy || !dirty || needName} onClick={() => void submit(false)}>
              {busy ? '저장 중…' : '이유 저장'}
            </button>
            {saved && (
              <button type="button" className="btn btn-ghost" disabled={busy || needName} onClick={() => void submit(true)}>
                이유 지우기
              </button>
            )}
            <span className="itas-stall-hint" aria-live="polite">
              {needName ? '저장하는 사람 이름을 먼저 적어 주세요' : msg || (dirty ? '바꾼 내용을 [이유 저장]으로 남겨 주세요' : 'CS 로는 안 가요(이 앱에만)')}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
