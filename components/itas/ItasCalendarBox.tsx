'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getItasCalendar, moveItasCalendarDate, retryItasCalendar } from '@/app/itas/calendarActions';
import type { CalLine, ItasCalendarEventView, ItasCalendarView, TitleKind } from '@/lib/itas/calendarPlan';
import './itasCalendar.css';
import { useOverlayClose } from '@/lib/useOverlayClose';

/** SQL 순서표 번호(supabase/README.md — 블록 C1 it_itas_calendar) — 바뀌면 여기 한 곳만 */
const CAL_SQL_NO = 65;
/** 저장 직후 우리 표만 다시 읽는 간격·횟수(3초 × 20 = 60초 — 네이버 호출 0, 무기한 금지) */
const FOLLOW_MS = 3000;
const FOLLOW_MAX = 20;

type Phase = 'loading' | 'ready' | 'error';

type Props = {
  ticketId: string;
  /** 저장하는 사람 이름(상세가 기억해 둔 값 — 처리 폼과 같은 값) */
  by: string;
  /** 처리 폼 [저장]이 성공할 때마다 1씩 오름 — 바뀌면 우리 표만 3초마다 최대 60초 다시 읽음 */
  saveTick: number;
};

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

/** 'YYYY-MM-DD' → '12월 20일(금)' (브라우저 시간대와 무관 — Date.UTC) */
function dayLabel(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const w = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  return `${mo}월 ${d}일(${WEEK[w] ?? ''})`;
}

function whenLabel(date: string, time: string, allDay: boolean): string {
  if (!date) return '-';
  return allDay || !time ? `${dayLabel(date)} 종일` : `${dayLabel(date)} ${time}`;
}

const TITLE_KIND_TEXT: Record<TitleKind, string> = {
  ours: '처리자 이름 붙음',
  cs_named: 'CS 담당자 이름',
  plain: '이름 없음',
  other: '그 밖 꼴',
};

/** 네이버 일정을 못 읽었을 때 한 줄 */
function eventProblem(ev: ItasCalendarEventView, calName: string): CalLine | null {
  if (ev.state === 'ok') return null;
  if (ev.state === 'none') return { tone: 'muted', text: '이 접수는 네이버 일정이 없어요(CS 에서 네이버 단계를 안 눌렀을 수 있어요).' };
  if (ev.state === 'no_calendar') return { tone: 'warn', text: `IT 캘린더(${calName})를 못 찾았어요 — 통합 캘린더의 캘린더 연결을 확인해 주세요.` };
  if (ev.state === 'no_key') return { tone: 'muted', text: '네이버 연결 설정이 없어 일정을 못 읽었어요.' };
  if (ev.state === 'refused') {
    if (ev.code === 'no_permission') return { tone: 'warn', text: 'IT 캘린더를 읽을 권한이 없어요 — 네이버 공유 설정을 확인해 주세요.' };
    return { tone: 'warn', text: '반복 일정이거나 꼴이 달라 앱에서 바꾸지 않아요 — 네이버에서 직접 해 주세요.' };
  }
  if (ev.code === 'quota') return { tone: 'warn', text: '네이버가 잠깐 막았어요(요청 많음) — 조금 뒤 🔄 를 눌러 주세요.' };
  return { tone: 'warn', text: '네이버 일정을 못 읽었어요 — 잠시 뒤 🔄 를 눌러 주세요.' };
}

function Line({ line }: { line: CalLine | null }) {
  if (!line) return null;
  return <div className={`itas-cal-line is-${line.tone}`}>{line.text}</div>;
}

/**
 * 📅 네이버 일정 상자 — ITAS 상세 오른쪽, CS 보내기 상자 아래(설계 docs/tasks/2026-12-18-itas-calendar-sheet.md §5).
 * 열 때 1번(우리 표 + 네이버 일정 한 번) + 🔄 만 — 폴링 없음. 저장 직후에만 우리 표를 3초마다 최대 60초(네이버 0).
 * 제목·설명·UID·캘린더 id 는 서버가 안 보냄 — 이 상자는 날짜·시각·완료 여부·제목 앞 종류·결과 글만 그림.
 * 스위치가 꺼져 있으면 [옮기기]·[다시 하기]를 숨김(서버 액션도 다시 확인 — C28).
 */
export default function ItasCalendarBox({ ticketId, by, saveTick }: Props) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [view, setView] = useState<ItasCalendarView | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [date, setDate] = useState('');
  const [acting, setActing] = useState<'' | 'move' | 'retry' | 'read'>('');
  const [msgs, setMsgs] = useState<CalLine[]>([]);
  const [err, setErr] = useState('');
  const [asking, setAsking] = useState(false);
  const [following, setFollowing] = useState(false);
  const [followTimedOut, setFollowTimedOut] = useState(false);
  /** 저장 뒤 우리 표가 바뀌었는데 네이버는 다시 안 읽었음 — 위 날짜·완료는 저장 전 값 */
  const [stale, setStale] = useState(false);
  const startedRef = useRef(false);
  const viewRef = useRef<ItasCalendarView | null>(null);
  viewRef.current = view;

  const takeView = useCallback((v: ItasCalendarView) => {
    setView(v);
    setStale(false);
    setDate((cur) => (cur && cur >= v.today && cur <= v.maxDate ? cur : v.defaultDate || v.today));
  }, []);

  const load = useCallback(async () => {
    setActing('read');
    setLoadErr('');
    try {
      const res = await getItasCalendar(ticketId);
      if (res.ok) {
        takeView(res.view);
        setPhase('ready');
      } else {
        setLoadErr(res.error);
        setPhase((p) => (p === 'ready' ? 'ready' : 'error'));
      }
    } catch {
      setLoadErr('네이버 일정 상자를 읽지 못했어요 — 인터넷 연결을 확인하고 다시 눌러 주세요.');
      setPhase((p) => (p === 'ready' ? 'ready' : 'error'));
    } finally {
      setActing('');
    }
  }, [ticketId, takeView]);

  // 상자를 열 때 한 번만
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void load();
  }, [load]);

  // 저장 직후 — 우리 표만 3초마다 최대 60초(네이버 0). 바뀌었거나 할 일이 없으면 멈춤
  useEffect(() => {
    if (!saveTick) return;
    const v0 = viewRef.current;
    if (!v0 || v0.mode === 'off' || v0.testSkip || v0.table !== 'ok' || !v0.hasUid) return;
    const base = v0.row?.updatedAt ?? '';
    let cancelled = false;
    let n = 0;
    let timer = 0;
    setFollowing(true);
    setFollowTimedOut(false);
    const step = async () => {
      n += 1;
      try {
        const res = await getItasCalendar(ticketId, { naver: false });
        if (cancelled) return;
        if (res.ok) {
          const nv = res.view;
          const changed = (nv.row?.updatedAt ?? '') !== base;
          // 네이버를 안 읽은 값이라 일정 칸·C22 알림은 앞에 읽은 것을 그대로 두고, 우리 표 결과만 바꿈
          setView((prev) => ({ ...nv, event: prev?.event ?? null, mismatch: changed ? '' : prev?.mismatch ?? '', defaultDate: prev?.defaultDate || nv.defaultDate }));
          if (changed) setStale(true);
          if (!nv.row?.busy && (changed || !nv.needsWork)) {
            setFollowing(false);
            return;
          }
        }
      } catch {
        // 다음 차례에 다시(최대 60초)
      }
      if (cancelled) return;
      if (n >= FOLLOW_MAX) {
        setFollowing(false);
        setFollowTimedOut(true);
        return;
      }
      timer = window.setTimeout(() => void step(), FOLLOW_MS);
    };
    timer = window.setTimeout(() => void step(), FOLLOW_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [saveTick, ticketId]);

  const needName = by.trim() === '';
  const busy = acting !== '';

  async function refresh() {
    if (busy) return;
    setMsgs([]);
    setErr('');
    setFollowTimedOut(false);
    await load();
  }

  async function doMove() {
    const v = view;
    const ev = v?.event;
    setAsking(false);
    if (!v || !ev || busy) return;
    if (needName) {
      setErr('"저장하는 사람" 이름을 먼저 적어 주세요 — 옮긴 사람으로 남아요.');
      return;
    }
    setActing('move');
    setErr('');
    setMsgs([]);
    try {
      const res = await moveItasCalendarDate(ticketId, date, ev.date, by.trim());
      if (res.ok) {
        if (res.line) setMsgs([res.line]);
        if (res.view) takeView(res.view);
      } else {
        setErr(res.error);
      }
    } catch {
      setErr('날짜를 옮기지 못했어요 — 인터넷 연결을 확인하고 🔄 로 새로 본 뒤 다시 해 주세요.');
    } finally {
      setActing('');
    }
  }

  async function doRetry() {
    if (!view || busy) return;
    if (needName) {
      setErr('"저장하는 사람" 이름을 먼저 적어 주세요 — 한 사람으로 남아요.');
      return;
    }
    setActing('retry');
    setErr('');
    setMsgs([]);
    try {
      const res = await retryItasCalendar(ticketId, by.trim());
      if (res.ok) {
        setMsgs([res.done, res.title].filter((l): l is CalLine => !!l));
        if (res.view) takeView(res.view);
      } else {
        setErr(res.error);
      }
    } catch {
      setErr('다시 하지 못했어요 — 인터넷 연결을 확인하고 🔄 로 새로 본 뒤 다시 해 주세요.');
    } finally {
      setActing('');
    }
  }

  const v = view;
  const ev = v?.event ?? null;
  const tableOk = !!v && v.table === 'ok';
  const saveOn = !!v && v.mode !== 'off' && !v.testSkip;
  const canRetry = !!v && saveOn && tableOk && v.hasUid;
  const canMove = !!v && v.moveOn && tableOk && v.hasUid && !!ev && ev.state === 'ok';
  const dateOk = !!v && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= v.today && date <= v.maxDate;
  const sameDay = !!ev && ev.date === date;
  const problem = ev ? eventProblem(ev, v?.calName ?? '') : null;

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    setAsking(false);
  });

  return (
    <div className="panel itas-cal">
      <div className="itas-cal-head">
        <h3>📅 네이버 일정</h3>
        {phase !== 'loading' && (
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void refresh()} aria-label="네이버 일정 새로 보기">
            {acting === 'read' ? '…' : '🔄'}
          </button>
        )}
      </div>

      {phase === 'loading' ? (
        <div className="itas-note">불러오는 중이에요…</div>
      ) : phase === 'error' || !v ? (
        <div className="itas-band is-warn" role="alert">
          <span>{loadErr || '네이버 일정 상자를 읽지 못했어요.'}</span>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void refresh()}>
            다시 읽기
          </button>
        </div>
      ) : (
        <div className="itas-cal-body">
          {loadErr && (
            <div className="itas-band is-warn" role="alert">
              <span>{loadErr}</span>
            </div>
          )}

          {/* 스위치·준비 안내 */}
          {v.mode === 'off' && !v.moveOn ? (
            <div className="itas-band is-off">
              <span>지금은 꺼져 있어요 — 저장해도 네이버 일정은 안 바뀌어요.</span>
            </div>
          ) : v.mode === 'off' ? (
            <div className="itas-note">저장할 때 완료 표시·이름 붙이기는 지금 꺼져 있어요(날짜 옮기기만 돼요).</div>
          ) : v.testSkip ? (
            <div className="itas-band is-off">
              <span>시험 중이라 업체명에 &apos;시험&apos;·&apos;테스트&apos;가 든 접수만 네이버에 써요 — 이 접수는 저장해도 안 바뀌어요.</span>
            </div>
          ) : null}
          {v.table === 'no_table' && (
            <div className="itas-band is-warn" role="alert">
              <span>네이버 일정 결과 표가 아직 없어요 — SQL 순서표 {CAL_SQL_NO}번을 먼저 실행해 주세요(그 전엔 네이버에 안 써요).</span>
            </div>
          )}
          {v.table === 'error' && (
            <div className="itas-band is-warn" role="alert">
              <span>기록 표를 읽지 못했어요 — 잠시 뒤 🔄 를 눌러 주세요(그동안 네이버에 안 써요).</span>
            </div>
          )}
          {!v.hasUid && <div className="itas-note">CS 앱 접수가 아니라 네이버 일정이 없어요.</div>}
          {v.transferred && (
            <div className="itas-band is-warn">
              <span>이관했어요 — 방문 날짜가 정해졌으면 아래에서 날짜를 옮겨 주세요(저절로 옮기지 않아요).</span>
            </div>
          )}

          {/* 네이버 일정 — 제목·설명은 안 보임 */}
          {ev && ev.state === 'ok' && (
            <dl className="itas-cal-facts">
              <div>
                <dt>캘린더</dt>
                <dd>{v.calName}</dd>
              </div>
              <div>
                <dt>날짜</dt>
                <dd>{whenLabel(ev.date, ev.time, ev.allDay)}</dd>
              </div>
              <div>
                <dt>완료</dt>
                <dd className={ev.completed ? 'is-ok' : ''}>{ev.completed ? '✓ 완료' : '아직'}</dd>
              </div>
              <div>
                <dt>제목 앞</dt>
                <dd>{TITLE_KIND_TEXT[ev.titleKind]}</dd>
              </div>
            </dl>
          )}
          <Line line={problem} />
          {ev && ev.state === 'ok' && ev.completed && v.workStatus !== '완료' && (
            <div className="itas-note">네이버 일정은 완료로 돼 있어요 — 완료를 풀려면 네이버(또는 CS 일정리스트)에서 직접 풀어 주세요. 앱은 안 풀어요.</div>
          )}
          {stale && <div className="itas-note">위 날짜·완료는 저장 전에 읽은 값이에요 — 🔄 로 새로 볼 수 있어요.</div>}
          {v.mismatch && (
            <div className="itas-band is-warn" role="alert">
              <span>{v.mismatch}</span>
            </div>
          )}

          {/* 지난 결과(우리 표) */}
          {v.row && (
            <div className="itas-cal-lines">
              <Line line={v.row.done} />
              <Line line={v.row.title} />
              <Line line={v.row.move} />
              {v.row.movedTo && (
                <div className="itas-note">
                  마지막으로 옮긴 날: {whenLabel(v.row.movedTo, v.row.movedTime, !v.row.movedTime)}
                  {v.row.movedBy ? ` · ${v.row.movedBy}` : ''}
                </div>
              )}
            </div>
          )}
          {(following || v.row?.busy) && <div className="itas-note">저장 뒤 네이버 일정을 고치는 중이에요 — 잠깐 기다려 주세요.</div>}
          {followTimedOut && !following && <div className="itas-note">60초 안에 결과가 안 왔어요 — 🔄 로 새로 봐 주세요.</div>}

          {/* 방금 누른 단추 결과 */}
          {msgs.map((l, i) => (
            <Line key={i} line={l} />
          ))}
          {err && (
            <div className="itas-band is-warn" role="alert">
              <span>{err}</span>
            </div>
          )}

          {/* 날짜 옮기기 */}
          {canMove && ev && (
            <div className="itas-cal-move">
              <label className="itas-cal-field">
                옮길 날짜
                <input
                  type="date"
                  value={date}
                  min={v.today}
                  max={v.maxDate}
                  disabled={busy || ev.completed || !ev.movable}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setMsgs([]);
                    setErr('');
                  }}
                />
                <small>
                  {ev.completed
                    ? '완료된 일정은 옮기지 않아요.'
                    : !ev.movable
                      ? '일정 시간 꼴이 달라 앱에서 못 옮겨요 — 네이버에서 옮겨 주세요.'
                      : `오늘부터 ${v.maxDays}일 안 · 시각·일정 길이는 그대로예요.`}
                </small>
              </label>
              <div className="itas-cal-actions">
                <button
                  type="button"
                  className="btn"
                  disabled={busy || ev.completed || !ev.movable || !dateOk || sameDay || needName}
                  onClick={() => setAsking(true)}
                >
                  {acting === 'move' ? '옮기는 중…' : '이 날짜로 옮기기'}
                </button>
                {sameDay && !ev.completed && ev.movable && <span className="itas-cal-hint">지금 일정과 같은 날이에요.</span>}
              </div>
            </div>
          )}

          {canRetry && (
            <div className="itas-cal-actions">
              <button type="button" className="btn btn-ghost" disabled={busy || needName || following || !!v.row?.busy} onClick={() => void doRetry()}>
                {acting === 'retry' ? '하는 중…' : '이름 붙이기·완료 표시 다시 하기'}
              </button>
            </div>
          )}
          {needName && (canMove || canRetry) && (
            <div className="itas-note">처리 칸의 &quot;저장하는 사람&quot; 이름을 먼저 적어 주세요 — 누가 했는지 남아요.</div>
          )}
        </div>
      )}

      {asking && v && ev && (
        <div
          className="modal-overlay open"
          {...overlay}
        >
          <div className="modal itas-cal-modal" role="dialog" aria-modal="true" aria-label="네이버 일정 날짜 옮기기">
            <h2>네이버 일정 날짜 옮기기</h2>
            <p className="itas-cal-ask">
              네이버 IT 캘린더 일정을 <b>{whenLabel(date, ev.time, ev.allDay)}</b>
              {ev.allDay || !ev.time ? '로' : '으로'} 옮겨요. CS 일정리스트도 따라 바뀔 수 있어요.
            </p>
            <p className="itas-cal-ask-sub">지금: {whenLabel(ev.date, ev.time, ev.allDay)}</p>
            <div className="modal-footer">
              <button type="button" className="btn btn-ghost" onClick={() => setAsking(false)}>
                취소
              </button>
              <button type="button" className="btn" onClick={() => void doMove()}>
                옮기기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
