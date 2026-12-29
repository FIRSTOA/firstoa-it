'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  listPrepEvents,
  listPrepPeople,
  setPrepStage,
  type PrepEventRow,
  type PrepPerson,
  type TitleTagResult,
} from '@/app/shipment-prep/actions';
import { linkConfirmPrepEvent, listEventConfirmBadges } from '@/app/confirm-form/prepLinkActions';
import AutoRefreshPausedNote from '@/components/AutoRefreshPausedNote';
import ConsignPrepButtons from '@/components/ConsignPrepButtons';
import DeliveryBadges from '@/components/DeliveryBadges';
import { whoGoes, type ConsignPrepState, type WhoGoes } from '@/lib/salesConfirms/deliveryMode';
import { useSalesToast } from '@/components/salesConfirms/salesUi';
import { SALES_CONFIRM_ACTOR_KEY, type PrepConfirmBadge as PrepConfirmBadgeData, type PrepConfirmBadgeItem } from '@/lib/salesConfirms/types';
import { applyPrepStage, isPrepDone, isPrepInProgress, isPrepOverhaul, shortDateLabel, type PrepStage } from '@/lib/shipmentPrep';
import { useAttentivePolling } from '@/lib/useAttentivePolling';
import { useOverlayClose } from '@/lib/useOverlayClose';

async function postJson<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  return (await res.json()) as T;
}
const requestTitleTag = (eventId: string) => postJson<TitleTagResult>('/api/shipment-prep/title-tag', { eventId }).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
import PrepConfirmBadge from './PrepConfirmBadge';
import PrepPeopleModal from './PrepPeopleModal';
import PrepReportModal from './PrepReportModal';

/** 확인서 배지(4-1): 한 번에 읽는 일정 수(서버 MAX_EVENT_BADGES 와 같음) · 다시 읽는 간격(목록 60초 고리와 따로 — §9-11) */
const BADGE_MAX_EVENTS = 300;
const BADGE_REFRESH_MS = 5 * 60_000;
/** 네이버 동기화 + 목록 다시 읽기 간격 */
const SYNC_INTERVAL_MS = 60_000;
type BadgeLoad = 'idle' | 'loading' | 'ok' | 'error' | 'missing';

/** 연결한 사람 이름 = 확인서 화면에서 브라우저에 기억해 둔 이름(없으면 빈 이름 — 이 화면엔 이름 칸이 없고, 이름 창은 고르기 팝업 아래에 깔림) */
function savedActor(): string {
  try {
    return (localStorage.getItem(SALES_CONFIRM_ACTOR_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function nextBusinessDayOf(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  do dt.setDate(dt.getDate() + 1);
  while (dt.getDay() === 0 || dt.getDay() === 6);
  return ymd(dt);
}
/** 바로 전 평일(월 → 금) — ?event= 로 온 일정을 "출고분"으로 보는 준비하는 날 */
function prevBusinessDayOf(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  do dt.setDate(dt.getDate() - 1);
  while (dt.getDay() === 0 || dt.getDay() === 6);
  return ymd(dt);
}
const isPreparedRow = (r: PrepEventRow) => Object.values(r.prepChecks).some(isPrepDone);
function fmtDuration(s?: string | null, e?: string | null): string {
  if (!s || !e) return '';
  const min = Math.max(1, Math.round((new Date(e).getTime() - new Date(s).getTime()) / 60000));
  if (!Number.isFinite(min) || min <= 0) return '';
  return min < 60 ? `${min}분` : `${Math.floor(min / 60)}시간${min % 60 ? ` ${min % 60}분` : ''}`;
}

const KIND_STYLE: Record<string, { bg: string; fg: string }> = {
  납품: { bg: '#dbeafe', fg: '#1e40af' },
  교체: { bg: '#ede9fe', fg: '#6d28d9' },
  철수: { bg: '#ffedd5', fg: '#c2410c' },
};

type Banner = { state: 'busy' | 'ok' | 'error'; eventId: string; text: string } | null;

export default function ShipmentPrepPage({ focusEventId = null }: { focusEventId?: string | null } = {}) {
  const [events, setEvents] = useState<PrepEventRow[]>([]);
  const [people, setPeople] = useState<PrepPerson[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [prepDate, setPrepDate] = useState<string>(() => ymd(new Date())); // 준비하는 날('' = 전체)
  const [showCompleted, setShowCompleted] = useState(false);
  /**
   * 방금 [완료]를 누른 줄 — 자산번호가 아니라 일정 id → 누른 사람 이름(2026-12-15 사용자 "실수로 완료 표시한거 되돌릴수 있게").
   * 완료를 누르면 그 줄이 목록에서 바로 사라져 되돌릴 수가 없었음 → 여기 든 줄은 '완료 포함'이 꺼져 있어도 남기고 ↩ 단추를 붙임.
   * 날짜를 바꾸거나 되돌리거나 [확인]을 누르면 빠짐(저장되는 값이 아니라 이 화면이 열려 있는 동안만).
   */
  const [justDone, setJustDone] = useState<Record<string, string>>({});
  const forgetJustDone = useCallback((eventId: string) => {
    setJustDone((prev) => {
      if (!(eventId in prev)) return prev;
      const next = { ...prev };
      delete next[eventId];
      return next;
    });
  }, []);
  const [banner, setBanner] = useState<Banner>(null);
  const [busyKey, setBusyKey] = useState('');
  const [showPeople, setShowPeople] = useState(false);
  const [reportEvent, setReportEvent] = useState<PrepEventRow | null>(null);
  const [detailEvent, setDetailEvent] = useState<PrepEventRow | null>(null);
  const tagSeq = useRef(0);
  const [isMobile, setIsMobile] = useState(false);
  // 확인서 배지(4-1) — 보이는 일정만 한 번에 읽음. listPrepEvents 모양은 그대로(H14 — 홈도 씀)
  const [badges, setBadges] = useState<Record<string, PrepConfirmBadgeData>>({});
  const [badgeLoad, setBadgeLoad] = useState<BadgeLoad>('idle');
  const [badgeError, setBadgeError] = useState('');
  const badgeSeq = useRef(0);
  const badgeIdsRef = useRef<string[]>([]);
  const lastBadgeAtRef = useRef(0);
  const { show: showToast, node: toastNode } = useSalesToast();
  // ?event=<id>(확인서 상세에서 넘어옴) — 그 일정으로 스크롤·강조
  const [focusId, setFocusId] = useState<string | null>(null);
  const [focusNote, setFocusNote] = useState('');
  const [firstSyncDone, setFirstSyncDone] = useState(false);
  const focusDoneFor = useRef<string | null>(null);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 900);
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const reload = useCallback(async () => {
    const [res, ppl] = await Promise.all([listPrepEvents(), listPrepPeople().catch(() => [])]);
    if (res.ok) {
      setEvents(res.events);
      setError('');
    } else setError(res.error);
    setPeople(ppl);
    setLoading(false);
  }, []);

  // 네이버 동기화 후 재조회 — 진입 시 1회 + 60초마다(탭이 보이고 15분 안에 사람이 손댔을 때만 — useAttentivePolling).
  // 예전엔 보이는지도 안 보고 돌아서, 켜 둔 PC 가 밤·주말에도 1분마다 동기화·목록 읽기를 했음(2026-12-01 Supabase 전송량).
  const aliveRef = useRef(true);
  const syncAndReload = useCallback(async () => {
    setSyncing(true);
    await postJson('/api/shipment-prep/sync').catch(() => null);
    if (aliveRef.current) {
      setSyncing(false);
      await reload();
      setFirstSyncDone(true);
    }
  }, [reload]);
  useEffect(() => {
    aliveRef.current = true;
    void reload();
    void syncAndReload();
    return () => {
      aliveRef.current = false;
    };
  }, [reload, syncAndReload]);
  const { paused: autoPaused } = useAttentivePolling(() => void syncAndReload(), SYNC_INTERVAL_MS);

  // 준비하는 날을 바꾸면 '방금 완료' 기억을 비움(다른 날 목록에 남지 않게)
  useEffect(() => {
    setJustDone({});
  }, [prepDate]);

  const activePeople = useMemo(() => people.filter((p) => p.isActive).map((p) => p.name), [people]);
  const target = prepDate ? nextBusinessDayOf(prepDate) : null;
  const isPrepared = (r: PrepEventRow) => Object.values(r.prepChecks).some(isPrepDone);

  const scoped = useMemo(() => (target ? events.filter((e) => e.date === target) : events), [events, target]);
  // 누가 가는지(DM3) — 상대방이 가는 건은 숫자에서 빼고 맨 아래 회색 묶음으로(DM10). 저장값 > 제목 ★ 기본값
  const whoOf = (e: PrepEventRow): WhoGoes | null => (e.delivery && e.consignPrep ? whoGoes(e.delivery, e.consignPrep.value) : null);
  const oursScoped = useMemo(() => scoped.filter((e) => !(e.delivery && e.consignPrep && whoGoes(e.delivery, e.consignPrep.value).notOurs)), [scoped]);
  const awayScoped = useMemo(() => scoped.filter((e) => e.delivery && e.consignPrep && whoGoes(e.delivery, e.consignPrep.value).notOurs), [scoped]);
  // 방금 완료로 표시한 줄은 '완료 포함'이 꺼져 있어도 남김 — 되돌릴 수 있게(2026-12-15)
  const visibleMain = useMemo(
    () => (showCompleted ? oursScoped : oursScoped.filter((e) => !isPrepared(e) || justDone[e.id])),
    [oursScoped, showCompleted, justDone],
  );
  const visibleAway = awayScoped; // 상대방이 가는 건은 완료 여부와 상관없이 늘 맨 아래에(바로잡을 수 있게)
  const visible = useMemo(() => [...visibleMain, ...visibleAway], [visibleMain, visibleAway]);
  const doneCnt = oursScoped.filter(isPrepared).length;

  /** 단추 결과 — 그 줄의 consignPrep 만 바꿈(목록 다시 읽기 없음). 60초 동기화로 새 목록이 오면 서버 값이 기준 */
  const patchConsign = useCallback((id: string, st: ConsignPrepState) => {
    setEvents((prev) => prev.map((e) => (e.id === id ? { ...e, consignPrep: st } : e)));
    setDetailEvent((d) => (d && d.id === id ? { ...d, consignPrep: st } : d));
  }, []);

  // ── 확인서 배지(4-1) ──
  // 보이는 일정 id 묶음이 바뀔 때만 다시 읽음(60초 동기화로 events 가 새로 와도 같은 묶음이면 안 읽음) + 5분마다 + 연결 뒤.
  const badgeKey = useMemo(
    () =>
      visible
        .map((e) => e.id)
        .slice(0, BADGE_MAX_EVENTS)
        .sort()
        .join(','),
    [visible],
  );

  const loadBadges = useCallback(async (ids: string[]) => {
    lastBadgeAtRef.current = Date.now();
    const seq = ++badgeSeq.current;
    if (!ids.length) {
      setBadgeLoad((s) => (s === 'missing' ? s : 'ok'));
      return;
    }
    setBadgeLoad((s) => (s === 'missing' ? s : 'loading'));
    let res: Awaited<ReturnType<typeof listEventConfirmBadges>>;
    try {
      res = await listEventConfirmBadges({ eventIds: ids });
    } catch {
      res = { ok: false, error: '확인서 정보를 못 읽었어요 — 인터넷 연결을 확인하고 다시 해 주세요.' };
    }
    if (seq !== badgeSeq.current) return; // 그 사이 다시 읽기 시작함 — 마지막 결과만
    if (res.ok) {
      const data = res.data;
      setBadges((prev) => {
        const next = { ...prev };
        for (const id of ids) {
          if (data[id]) next[id] = data[id];
          else delete next[id]; // 일정이 지워짐
        }
        return next;
      });
      setBadgeLoad('ok');
      setBadgeError('');
    } else if (res.missingTable) {
      setBadgeLoad('missing'); // 확인서 표 없음 — 배지 없이 예전 그대로(§4-G, 안내 없음)
    } else {
      setBadgeLoad('error');
      setBadgeError(res.error);
    }
  }, []);

  useEffect(() => {
    if (loading) return;
    const ids = badgeKey ? badgeKey.split(',') : [];
    badgeIdsRef.current = ids;
    void loadBadges(ids);
  }, [badgeKey, loading, loadBadges]);

  // 5분마다 — 목록 고리와 같은 규칙(보이고 사람이 쓰는 동안만). 일정 묶음이 바뀌어 방금 읽었으면 다시 깨어날 때 또 안 읽음
  useAttentivePolling(() => void loadBadges(badgeIdsRef.current), BADGE_REFRESH_MS, { lastRunAt: () => lastBadgeAtRef.current });

  /** 배지 고르기 팝업의 [연결] — 결과를 팝업에 돌려줌(실패면 팝업이 빨간 띠로 보여 줌), 성공·충돌이면 배지를 다시 읽음 */
  const linkFromBadge = useCallback(
    async (eventId: string, item: PrepConfirmBadgeItem): Promise<{ ok: true } | { ok: false; error: string }> => {
      let res: Awaited<ReturnType<typeof linkConfirmPrepEvent>>;
      try {
        res = await linkConfirmPrepEvent({ confirmId: item.confirmId, eventId, expectedUpdatedAt: item.workUpdatedAt, actor: savedActor() });
      } catch {
        return { ok: false, error: '연결하지 못했어요 — 인터넷 연결을 확인하고 다시 해 주세요.' };
      }
      if (res.ok) {
        showToast(`확인서 ${item.docNo || ''}를 이 일정에 연결했어요`);
        void loadBadges(badgeIdsRef.current);
        return { ok: true };
      }
      if (res.conflict) void loadBadges(badgeIdsRef.current); // 그 사이 바뀐 값으로 팝업 목록을 새로
      return { ok: false, error: res.error };
    },
    [loadBadges, showToast],
  );

  const badgeFor = (ev: PrepEventRow) =>
    badgeLoad === 'missing' ? null : (
      <PrepConfirmBadge
        badge={badges[ev.id]}
        loading={badgeLoad === 'loading' || badgeLoad === 'idle'}
        onLink={(item) => linkFromBadge(ev.id, item)}
        eventStar={ev.delivery?.leadStar}
      />
    );

  // ── ?event=<id> 로 들어오면 그 일정이 보이게(날짜·완료 포함을 맞춤) → 스크롤·강조 ──
  useEffect(() => {
    if (!focusEventId || focusDoneFor.current === focusEventId || loading) return;
    const ev = events.find((e) => e.id === focusEventId);
    if (!ev) {
      if (!firstSyncDone) return; // 네이버 동기화 뒤 한 번 더 찾아봄
      focusDoneFor.current = focusEventId;
      setFocusId(null);
      setFocusNote(
        '찾는 출고 일정이 지금 출고 준비 리스트에 없어요 — 네이버 일정에 ★(별표)가 없거나, 기간(지난 14일 ~ 앞으로 60일) 밖이거나, 지워졌을 수 있어요.',
      );
      return;
    }
    focusDoneFor.current = focusEventId;
    setFocusNote('');
    const today = ymd(new Date());
    const shown = !prepDate || nextBusinessDayOf(prepDate) === ev.date;
    if (!shown) {
      // 그 날짜를 "출고분"으로 보는 준비하는 날: 오늘 → 바로 전 평일(월 일정이면 금) → 없으면(토·일 출고) 전체 일정
      const prev = prevBusinessDayOf(ev.date);
      setPrepDate(nextBusinessDayOf(today) === ev.date ? today : nextBusinessDayOf(prev) === ev.date ? prev : '');
    }
    if (isPreparedRow(ev)) setShowCompleted(true);
    setFocusId(ev.id);
  }, [focusEventId, loading, events, firstSyncDone, prepDate]);

  useEffect(() => {
    if (!focusId) return;
    const t = window.setTimeout(() => {
      document.getElementById(`prep-ev-${focusId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 80);
    return () => window.clearTimeout(t);
  }, [focusId, isMobile]);

  function showTag(eventId: string, tag: TitleTagResult) {
    if (tag.ok) {
      setBanner({
        state: 'ok',
        eventId,
        text: tag.skipped ? `네이버 제목은 그대로예요 (${tag.skipped})` : tag.title ? `네이버 제목 반영: ${tag.title}` : '네이버 제목은 이미 맞게 되어 있어요',
      });
    } else setBanner({ state: 'error', eventId, text: tag.error });
  }

  async function toggle(ev: PrepEventRow, person: string, stage: PrepStage, on: boolean) {
    const key = `${ev.id}|${person}|${stage}`;
    const before = ev.prepChecks;
    // 누르는 즉시 화면에 반영(낙관적) → DB 저장 → 네이버 제목 태그는 따로.
    setEvents((prev) =>
      prev.map((e) => (e.id === ev.id ? { ...e, prepChecks: applyPrepStage(e.prepChecks, person, stage, on, new Date().toISOString()) } : e)),
    );
    // 되돌리기 안내도 같이 낙관적으로 — 안 그러면 저장을 기다리는 동안 줄이 잠깐 사라짐
    const hadJustDone = justDone[ev.id];
    if (stage === 'complete') {
      if (on) setJustDone((prev) => ({ ...prev, [ev.id]: person }));
      else forgetJustDone(ev.id);
    }
    setBusyKey(key);
    const res = await setPrepStage(ev.id, person, stage, on);
    setBusyKey('');
    if (!res.ok) {
      setEvents((prev) => prev.map((e) => (e.id === ev.id ? { ...e, prepChecks: before } : e)));
      // 저장이 실패하면 되돌리기 안내도 원래대로 — 안 그러면 ↩ 를 눌렀다 실패했을 때 줄이 목록에서 사라짐
      if (stage === 'complete') {
        if (on) forgetJustDone(ev.id);
        else if (hadJustDone) setJustDone((prev) => ({ ...prev, [ev.id]: hadJustDone }));
      }
      setBanner({ state: 'error', eventId: ev.id, text: res.error });
      return;
    }
    setEvents((prev) => prev.map((e) => (e.id === ev.id ? { ...e, prepChecks: res.checks } : e)));
    setBanner({ state: 'busy', eventId: ev.id, text: '네이버 일정 제목 바꾸는 중…' });
    const seq = ++tagSeq.current;
    const tag = await requestTitleTag(ev.id);
    if (seq === tagSeq.current) showTag(ev.id, tag); // 연달아 누르면 마지막 결과만 표시
  }

  async function retryTag(eventId: string) {
    setBanner({ state: 'busy', eventId, text: '네이버 일정 제목 바꾸는 중…' });
    showTag(eventId, await requestTitleTag(eventId));
  }

  function personButtons(ev: PrepEventRow, p: string, big: boolean) {
    const e = ev.prepChecks[p];
    const done = isPrepDone(e);
    const doing = isPrepInProgress(e) || done;
    const oh = isPrepOverhaul(e);
    const btn = (label: string, on: boolean, stage: PrepStage, color: { b: string; bg: string; fg: string }) => (
      <button
        type="button"
        disabled={busyKey === `${ev.id}|${p}|${stage}`}
        onClick={() => toggle(ev, p, stage, !on)}
        style={{
          flex: big ? 1 : undefined,
          padding: big ? '9px 0' : '3px 7px',
          fontSize: big ? 13 : 11.5,
          fontWeight: 700,
          borderRadius: 6,
          cursor: 'pointer',
          whiteSpace: 'nowrap',
          border: `1px solid ${on ? color.b : 'var(--ink-200, #cbd5e1)'}`,
          background: on ? color.bg : '#fff',
          color: on ? color.fg : 'var(--ink-500, #64748b)',
        }}
      >
        {on ? '● ' : ''}
        {label}
      </button>
    );
    return (
      <>
        {btn('오버홀', oh, 'overhaul', { b: '#7c3aed', bg: '#f5f3ff', fg: '#6d28d9' })}
        {btn('준비중', doing, 'start', { b: '#f59e0b', bg: '#fffbeb', fg: '#b45309' })}
        {btn(done ? `완료${fmtDuration(e?.started_at, e?.completed_at) ? ' ' + fmtDuration(e?.started_at, e?.completed_at) : ''}` : '완료', done, 'complete', {
          b: '#16a34a',
          bg: '#f0fdf4',
          fg: '#166534',
        })}
      </>
    );
  }

  /** 방금 완료로 표시한 줄에만 붙는 되돌리기 안내(2026-12-15). 저장은 평소 [완료] 끄기와 같은 길(setPrepStage) */
  function undoDoneNote(ev: PrepEventRow) {
    const person = justDone[ev.id];
    if (!person) return null;
    const busy = busyKey === `${ev.id}|${person}|complete`;
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          flexWrap: 'wrap',
          marginTop: 6,
          padding: '5px 8px',
          borderRadius: 6,
          background: '#f0fdf4',
          border: '1px solid #bbf7d0',
          color: '#166534',
          fontSize: 12,
          fontWeight: 700,
        }}
      >
        <span style={{ flex: 1, minWidth: 120 }}>✅ {person} 완료로 표시했어요</span>
        <button
          type="button"
          className="btn btn-ghost"
          style={{ fontSize: 12, padding: '3px 8px', whiteSpace: 'nowrap' }}
          disabled={busy}
          onClick={() => void toggle(ev, person, 'complete', false)}
        >
          ↩ 완료 취소
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          style={{ fontSize: 12, padding: '3px 8px', whiteSpace: 'nowrap' }}
          onClick={() => forgetJustDone(ev.id)}
        >
          ✓ 확인
        </button>
      </div>
    );
  }

  function reportButton(ev: PrepEventRow, full: boolean) {
    return (
      <button
        type="button"
        className={ev.reportSent ? 'btn btn-ghost' : 'btn btn-primary'}
        style={{ width: full ? '100%' : undefined, whiteSpace: 'nowrap', fontSize: full ? 14 : 12 }}
        onClick={() => setReportEvent(ev)}
      >
        {ev.reportSent ? `✅ 카톡 발송됨 · 사진 ${ev.photoCount}장` : ev.photoCount ? `📷 완료 보고 (미발송) · 사진 ${ev.photoCount}장` : `📷 완료 보고`}
        {ev.stockProblem > 0 && (
          // 창을 열면 어떤 기기가 왜 안 됐는지와 [재고 다시 반영] 버튼이 보임
          <span style={{ marginLeft: 6, color: '#b45309', fontWeight: 700 }}>⚠️ 재고 반영 안 됨 {ev.stockProblem}대</span>
        )}
      </button>
    );
  }

  const kindBadge = (k: string) => {
    const s = KIND_STYLE[k] ?? KIND_STYLE['납품'];
    return (
      <span style={{ padding: '2px 7px', borderRadius: 4, fontSize: 12, fontWeight: 700, background: s.bg, color: s.fg, whiteSpace: 'nowrap' }}>
        {k}
      </span>
    );
  };

  /** 위탁·★ 건의 누가 가는지 단추(askable 일 때만) — 결과는 그 줄의 consignPrep 만 바꿈(목록 다시 읽기 없음) */
  const consignButtons = (ev: PrepEventRow, cls: string) => {
    const who = whoOf(ev);
    if (!who?.askable) return null;
    return (
      <ConsignPrepButtons
        eventId={ev.id}
        state={ev.consignPrep}
        who={who}
        people={activePeople}
        onChange={(st) => patchConsign(ev.id, st)}
        className={cls}
      />
    );
  };

  const mobileCard = (ev: PrepEventRow, away: boolean) => (
    <div
      key={ev.id}
      id={`prep-ev-${ev.id}`}
      className={away ? 'dlv-away' : undefined}
      style={{
        padding: 12,
        borderTop: '1px solid var(--ink-100)',
        background: focusId === ev.id ? '#eef2ff' : away ? undefined : isPrepared(ev) ? '#f0fdf4' : '#fff',
        boxShadow: focusId === ev.id ? 'inset 4px 0 0 var(--indigo-600, #4f46e5)' : undefined,
      }}
    >
      <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        {kindBadge(ev.kind)}
        <span style={{ flex: '1 1 140px', minWidth: 0, fontSize: 15, fontWeight: 700, wordBreak: 'keep-all', color: 'var(--indigo-600)' }} onClick={() => setDetailEvent(ev)}>
          {ev.company} ›
        </span>
        <span style={{ fontSize: 12, color: 'var(--ink-500)', whiteSpace: 'nowrap' }}>
          {shortDateLabel(ev.date)} {ev.time || '종일'}
        </span>
      </div>
      <DeliveryBadges hints={ev.delivery} who={whoOf(ev)} />
      <div style={{ fontSize: 12, color: 'var(--ink-400)', marginTop: 3, wordBreak: 'break-all' }}>{ev.title}</div>
      {consignButtons(ev, 'dlv-in-card')}
      {badgeFor(ev)}
      {ev.items.length > 0 && (
        <div style={{ marginTop: 6, fontSize: 13, lineHeight: 1.5 }}>
          {ev.items.map((it, i) => (
            <div key={i}>· {it}</div>
          ))}
        </div>
      )}
      <div style={{ display: 'grid', gap: 6, marginTop: 10 }}>
        {activePeople.map((p) => (
          <div key={p} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 52, flexShrink: 0, fontSize: 13, fontWeight: 600 }}>{p}</span>
            {personButtons(ev, p, true)}
          </div>
        ))}
      </div>
      {undoDoneNote(ev)}
      <div style={{ marginTop: 10 }}>{reportButton(ev, true)}</div>
    </div>
  );

  const tableRow = (ev: PrepEventRow, away: boolean) => (
    <tr
      key={ev.id}
      id={`prep-ev-${ev.id}`}
      className={away ? 'dlv-away' : undefined}
      style={{
        background: focusId === ev.id ? '#eef2ff' : away ? undefined : isPrepared(ev) ? '#f0fdf4' : undefined,
        outline: focusId === ev.id ? '2px solid var(--indigo-600, #4f46e5)' : undefined,
        outlineOffset: -2,
      }}
    >
      <td style={{ whiteSpace: 'nowrap' }}>
        <div style={{ fontWeight: 700 }}>{shortDateLabel(ev.date)}</div>
        <div style={{ fontSize: 11.5, color: 'var(--ink-400)' }}>{ev.time || '종일'}</div>
      </td>
      <td>{kindBadge(ev.kind)}</td>
      <td style={{ wordBreak: 'break-all' }}>
        <div style={{ cursor: 'pointer' }} onClick={() => setDetailEvent(ev)} title="캘린더 내용 보기">
          <div style={{ fontWeight: 700, color: 'var(--indigo-600)' }}>{ev.company} ›</div>
          <DeliveryBadges hints={ev.delivery} who={whoOf(ev)} />
          <div style={{ fontSize: 11.5, color: 'var(--ink-400)' }}>{ev.title}</div>
        </div>
        {consignButtons(ev, 'dlv-in-row')}
        {/* 배지 안을 눌러도 캘린더 내용 창이 안 열림(배지가 클릭 전파를 막음) */}
        {badgeFor(ev)}
      </td>
      <td style={{ wordBreak: 'break-all', fontSize: 12.5 }}>
        {ev.items.length ? ev.items.map((it, i) => <div key={i}>· {it}</div>) : <span style={{ color: 'var(--ink-400)' }}>-</span>}
      </td>
      <td>
        <div style={{ display: 'grid', gap: 4 }}>
          {activePeople.map((p) => (
            <div key={p} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{ width: 44, flexShrink: 0, fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{p}</span>
              {personButtons(ev, p, false)}
            </div>
          ))}
          {undoDoneNote(ev)}
        </div>
      </td>
      <td>{reportButton(ev, false)}</td>
    </tr>
  );

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    setDetailEvent(null);
  });

  return (
    <div className="prep-page">
      {banner && (
        <div
          style={{
            position: 'sticky',
            top: 0,
            zIndex: 30,
            marginBottom: 10,
            padding: '9px 12px',
            borderRadius: 8,
            fontSize: 13,
            display: 'flex',
            gap: 8,
            alignItems: 'center',
            background: banner.state === 'error' ? '#fef2f2' : banner.state === 'ok' ? '#f0fdf4' : '#eff6ff',
            border: `1px solid ${banner.state === 'error' ? '#fecaca' : banner.state === 'ok' ? '#bbf7d0' : '#bfdbfe'}`,
            color: banner.state === 'error' ? '#991b1b' : banner.state === 'ok' ? '#166534' : '#1e40af',
          }}
        >
          <span style={{ flex: 1, wordBreak: 'break-all' }}>{banner.text}</span>
          {banner.state === 'error' && (
            <button type="button" className="btn btn-ghost" onClick={() => retryTag(banner.eventId)}>
              다시 시도
            </button>
          )}
          {banner.state !== 'busy' && (
            <button type="button" className="icon-btn" onClick={() => setBanner(null)}>
              ×
            </button>
          )}
        </div>
      )}

      <AutoRefreshPausedNote paused={autoPaused} />

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        {[
          { label: '🚨 잔여 (준비 필요)', v: oursScoped.length - doneCnt, c: '#dc2626', bg: '#fef2f2' },
          { label: '✅ 준비 완료', v: doneCnt, c: '#16a34a', bg: '#f0fdf4' },
          { label: '전체', v: oursScoped.length, c: 'var(--ink-700, #334155)', bg: '#fff' },
        ].map((k) => (
          <div key={k.label} className="panel" style={{ flex: '1 1 140px', padding: '10px 14px', background: k.bg, marginBottom: 0 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: k.c }}>{k.label}</div>
            <div style={{ fontSize: 26, fontWeight: 800, color: k.c }}>
              {k.v}
              <span style={{ fontSize: 13, marginLeft: 3 }}>건</span>
            </div>
          </div>
        ))}
      </div>

      {awayScoped.length > 0 && (
        <div style={{ margin: '-4px 0 10px', fontSize: 12.5, color: 'var(--ink-500)' }}>
          상대방이 감 <b>{awayScoped.length}</b>건은 위 숫자에서 뺐어요 (목록 맨 아래 회색).
        </div>
      )}

      <div className="panel" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
        <span style={{ fontSize: 13, fontWeight: 700 }}>준비하는 날</span>
        <input type="date" value={prepDate} onChange={(e) => setPrepDate(e.target.value)} />
        <button type="button" className={`chip${prepDate === ymd(new Date()) ? ' active' : ''}`} onClick={() => setPrepDate(ymd(new Date()))}>
          오늘
        </button>
        <button type="button" className={`chip${!prepDate ? ' active' : ''}`} onClick={() => setPrepDate('')}>
          전체 일정
        </button>
        {target && <span style={{ fontSize: 12.5, color: 'var(--ink-500)' }}>→ {shortDateLabel(target)} 출고분</span>}
        <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 13, marginLeft: 'auto' }}>
          <input type="checkbox" checked={showCompleted} onChange={(e) => setShowCompleted(e.target.checked)} />
          완료 포함
        </label>
        <span style={{ fontSize: 11.5, color: 'var(--ink-400)' }}>{syncing ? '네이버 동기화 중…' : '60초마다 자동 동기화'}</span>
        <button type="button" className="btn btn-ghost" onClick={() => setShowPeople(true)}>
          👥 담당자 관리
        </button>
      </div>

      {error && <div style={{ color: 'var(--red-600)', marginBottom: 10 }}>{error}</div>}
      {focusNote && (
        <div className="panel" style={{ marginBottom: 12, fontSize: 13, display: 'flex', gap: 8, alignItems: 'center', background: '#fff7ed', border: '1px solid #fed7aa', color: '#9a3412' }}>
          <span style={{ flex: 1 }}>{focusNote}</span>
          <button type="button" className="icon-btn" onClick={() => setFocusNote('')} aria-label="닫기">
            ×
          </button>
        </div>
      )}
      {badgeLoad === 'error' && (
        // 확인서 쪽 문제여도 출고 준비는 그대로 쓸 수 있게(F23) — 배지 자리 대신 한 줄
        <div className="panel" style={{ marginBottom: 12, fontSize: 13, display: 'flex', gap: 8, alignItems: 'center', background: '#fff7ed', border: '1px solid #fed7aa', color: '#9a3412' }}>
          <span style={{ flex: 1 }}>📋 {badgeError || '확인서 정보를 못 읽었어요 — 잠시 뒤 다시 해 주세요.'} (출고 준비는 그대로 쓸 수 있어요)</span>
          <button type="button" className="btn btn-ghost" onClick={() => void loadBadges(badgeIdsRef.current)}>
            다시 읽기
          </button>
        </div>
      )}
      {activePeople.length === 0 && !loading && (
        <div className="panel" style={{ marginBottom: 12, fontSize: 13 }}>
          준비 담당자가 아직 없어요 — <b>👥 담당자 관리</b>에서 이름을 추가해주세요.
        </div>
      )}

      {loading ? (
        <div className="empty-state">불러오는 중…</div>
      ) : visible.length === 0 ? (
        <div className="empty-state">
          {target ? `${shortDateLabel(target)} 출고 준비할 IT 별표 일정이 없어요.` : '출고 준비할 IT 별표 일정이 없어요.'}
        </div>
      ) : isMobile ? (
        <div className="panel" style={{ padding: 0 }}>
          {visibleMain.length === 0 && (
            <div style={{ padding: 12, fontSize: 13, color: 'var(--ink-500)' }}>우리가 준비할 일정이 없어요.</div>
          )}
          {visibleMain.map((ev) => mobileCard(ev, false))}
          {visibleAway.length > 0 && (
            <div className="dlv-away-title" style={{ margin: 0, padding: '12px 12px 6px', borderTop: '1px solid var(--ink-100)' }}>
              상대방이 가는 건 {visibleAway.length}건
            </div>
          )}
          {visibleAway.map((ev) => mobileCard(ev, true))}
        </div>
      ) : (
        <div className="panel" style={{ paddingTop: 6 }}>
          <table style={{ tableLayout: 'fixed', width: '100%' }}>
            <colgroup>
              <col style={{ width: 92 }} />
              <col style={{ width: 56 }} />
              <col style={{ width: '18%' }} />
              <col />
              <col style={{ width: Math.max(200, 230) }} />
              <col style={{ width: 150 }} />
            </colgroup>
            <thead>
              <tr>
                <th>출고일</th>
                <th>구분</th>
                <th>업체 · 일정</th>
                <th>품목</th>
                <th>준비 담당</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {visibleMain.map((ev) => tableRow(ev, false))}
              {visibleAway.length > 0 && (
                <tr>
                  <td colSpan={6} className="dlv-away-title" style={{ margin: 0, padding: '14px 8px 6px' }}>
                    상대방이 가는 건 {visibleAway.length}건
                  </td>
                </tr>
              )}
              {visibleAway.map((ev) => tableRow(ev, true))}
            </tbody>
          </table>
        </div>
      )}

      <PrepPeopleModal
        open={showPeople}
        people={people}
        onClose={() => setShowPeople(false)}
        onSaved={() => {
          setShowPeople(false);
          void reload();
        }}
      />
      {detailEvent && (
        <div className="modal-overlay open" {...overlay}>
          <div className="modal" style={{ width: 640, maxWidth: '96vw', maxHeight: '90vh', overflowY: 'auto' }}>
            <h2>{detailEvent.company}</h2>
            <div className="sub">
              {shortDateLabel(detailEvent.date)} {detailEvent.time || '종일'} · {detailEvent.kind}
            </div>
            <DeliveryBadges hints={detailEvent.delivery} who={whoOf(detailEvent)} />
            {consignButtons(detailEvent, 'dlv-in-modal')}
            <div className="detail-section-title">일정 제목</div>
            <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontSize: 13.5 }}>{detailEvent.title}</div>
            {detailEvent.location && (
              <>
                <div className="detail-section-title">장소</div>
                <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontSize: 13.5 }}>{detailEvent.location}</div>
              </>
            )}
            <div className="detail-section-title">캘린더 메모</div>
            <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontSize: 13.5, lineHeight: 1.6 }}>
              {detailEvent.description || '메모가 없어요.'}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-ghost" onClick={() => setDetailEvent(null)}>
                닫기
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setReportEvent(detailEvent);
                  setDetailEvent(null);
                }}
              >
                📷 완료 보고
              </button>
            </div>
          </div>
        </div>
      )}
      {reportEvent && (
        <PrepReportModal
          event={reportEvent}
          people={activePeople}
          onClose={() => {
            setReportEvent(null);
            void reload();
          }}
        />
      )}
      {toastNode}
    </div>
  );
}
