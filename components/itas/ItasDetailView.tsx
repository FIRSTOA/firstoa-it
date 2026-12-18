'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getItasDetail, getItasTicketPush, openItasTicket, pushItasTicketNow, saveItasTicketWork } from '@/app/itas/actions';
import AutoRefreshPausedNote from '@/components/AutoRefreshPausedNote';
import PageLoading from '@/components/PageLoading';
import { isOpenForIt, matchResultOption } from '@/lib/itas/rules';
import type { ItasPushViewFull, ItasTicketDetailFull } from '@/lib/itas/pushPlan';
import type { ItasImportResult, ItasStatus, ItasWork, PushField } from '@/lib/itas/types';
import { useAttentivePolling } from '@/lib/useAttentivePolling';
import AiGuidePanel from './AiGuidePanel';
import CopyHelper from './CopyHelper';
import CsTicketPanel from './CsTicketPanel';
import HandlingForm, { draftDiffers, draftFromWork, type HandlingDraft } from './HandlingForm';
import ItasCalendarBox from './ItasCalendarBox';
import ItasPhotoBox from './ItasPhotoBox';
import ItasReportBox from './ItasReportBox';
import PushPanel from './PushPanel';
import ChecklistBox from './ChecklistBox';
import SimilarPanel from './SimilarPanel';
import StallBox from './StallBox';
import { useItasPhotos } from './useItasPhotos';

/** 상세 자동 받기 5분(M35 — CS 가 원격 시트를 바로 읽어 주므로 목록보다 느리게) */
const INTERVAL_MS = 5 * 60_000;
const ACTOR_KEY = 'firstoa-it.itas-actor';
/** 저장 뒤 보내기 상자 다시 읽기(M41·C13): 3초마다 최대 120초 — setTimeout 사슬, 그 뒤 멈춤 */
const PUSH_POLL_MS = 3_000;
const PUSH_POLL_MAX_MS = 120_000;
const STUCK_TEXT = '보냈는지 모름 — 🔁 CS 로 다시 보내기(다시 보내도 안전해요)';
const HM_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

const EMPTY_DRAFT: HandlingDraft = { handler: '', startHm: '', endHm: '', result: '', handled: '', transferNote: '', hold: false };

function statusTone(s: ItasStatus): string {
  return s === '완료' ? 'is-ok' : s === '대기' ? '' : s === '보류' ? 'is-red' : 'is-warn';
}

/** 가져오기 결과에서 화면이 바뀔 만한 것이 있나(새·바뀜·지움·종류 바뀜·열쇠 바뀜·합침) */
function changedBy(res: ItasImportResult): boolean {
  if (!res.ok) return false;
  if (res.linked > 0) return true;
  for (const p of [res.app, res.sheet]) {
    if (p.state === 'done') {
      const c = p.counts;
      if (c.created + c.changed + c.deleted + c.notIt + c.rekeyed > 0) return true;
    }
  }
  return false;
}

function isWaiting(p: ItasPushViewFull | null): boolean {
  return !!p && (p.state === 'queued' || p.state === 'sending') && !p.stuck;
}

type Props = {
  initialTicket: ItasTicketDetailFull;
  initialWork: ItasWork | null;
  staffNames: string[];
};

/**
 * ITAS 상세 — 왼쪽 접수(읽기 전용) + CS·시트에 적힌 처리, 오른쪽 IT 처리 폼 + CS 로 보내기 상자.
 * 처음 열 때는 이 접수 한 건 받기 먼저 → 처리 줄 열기(CS 값으로 시작). 열려 있는 동안 5분마다 한 건 받기(useAttentivePolling) —
 * 바뀌면 왼쪽만 새로 그리고, 입력 중인 오른쪽 폼은 안 건드림.
 * 저장하면 서버가 CS 앱·원격 시트로도 저절로 보내요(응답 뒤) — 저장 결과가 먼저 오고, 상자가 "보내는 중"이면 3초마다 최대 120초 상태만 다시 읽어요.
 * 저장 실패(위 빨간 알림)와 보내기 실패(상자 안 주황)는 자리를 나눔.
 */
export default function ItasDetailView({ initialTicket, initialWork, staffNames }: Props) {
  const router = useRouter();
  const id = initialTicket.id;
  const [ticket, setTicket] = useState(initialTicket);
  const [push, setPush] = useState<ItasPushViewFull | null>(initialTicket.push);
  const [work, setWork] = useState<ItasWork | null>(initialWork);
  const [draft, setDraft] = useState<HandlingDraft>(initialWork ? draftFromWork(initialWork) : EMPTY_DRAFT);
  const [by, setBy] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNote, setSavedNote] = useState('');
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState('');
  const [pushing, setPushing] = useState(false);
  const [pushError, setPushError] = useState('');
  const [opening, setOpening] = useState(initialWork === null);
  const [pollTick, setPollTick] = useState(0);
  const [pollExpired, setPollExpired] = useState(false);
  // 📅 네이버 일정 상자 — 저장이 성공할 때마다 1씩 올려 상자가 우리 표만 잠깐(최대 60초) 다시 읽게
  const [calTick, setCalTick] = useState(0);

  const importingRef = useRef(false);
  const startedRef = useRef(false);
  const pollStartRef = useRef(0);

  useEffect(() => {
    try {
      setBy(window.localStorage.getItem(ACTOR_KEY) ?? '');
    } catch {
      /* 저장소를 못 쓰는 브라우저 — 매번 적기 */
    }
  }, []);
  function changeBy(v: string) {
    setBy(v);
    try {
      window.localStorage.setItem(ACTOR_KEY, v);
    } catch {
      /* 무시 */
    }
  }

  const goTo = useCallback((path: string) => router.replace(path), [router]);

  // 왼쪽 접수·보내기 상자만 새로 읽기(폼은 그대로)
  const refreshTicket = useCallback(async () => {
    try {
      const res = await getItasDetail(id);
      if (!res) return;
      if ('redirectTo' in res) {
        goTo(res.redirectTo);
        return;
      }
      if ('failed' in res) return;
      setTicket(res.ticket);
      setPush(res.ticket.push);
    } catch {
      /* 다음 차례에 다시 */
    }
  }, [id, goTo]);

  // 이 접수 한 건 받기(앱 한 건 + 시트는 차례일 때만) — 바뀐 게 있을 때만 왼쪽 새로 읽기
  const importOne = useCallback(async () => {
    if (importingRef.current) return;
    importingRef.current = true;
    try {
      const res = await fetch('/api/itas/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, trigger: 'detail' }),
      });
      const json = (await res.json()) as ItasImportResult;
      if (changedBy(json)) await refreshTicket();
    } catch {
      /* 받기 실패는 조용히 — 목록 화면에 띠로 보여요 */
    } finally {
      importingRef.current = false;
    }
  }, [id, refreshTicket]);

  // 화면 열 때 한 번: 한 건 받기 먼저 → (처리 줄이 없으면) 처리 줄 열기(M35 — 시작값이 "모름"으로 비지 않게)
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void (async () => {
      await importOne();
      if (initialWork) return;
      try {
        const res = await openItasTicket(id);
        if (res.ok) {
          setWork(res.work);
          setDraft(draftFromWork(res.work));
          void refreshTicket();
        } else if (res.redirectTo) {
          goTo(res.redirectTo);
        } else {
          setError(res.error);
        }
      } catch {
        setError('처리 줄을 열지 못했어요 — 화면을 새로 열어 주세요.');
      } finally {
        setOpening(false);
      }
    })();
  }, [initialWork, id, importOne, refreshTicket, goTo]);

  const { paused } = useAttentivePolling(() => void importOne(), INTERVAL_MS);

  // 저장 뒤 "보내는 중"이면 우리 표만 3초마다 다시 읽기 — 최대 120초에서 멈춤(무기한 금지). CS 호출 0
  const waiting = isWaiting(push);
  useEffect(() => {
    if (!waiting) {
      pollStartRef.current = 0;
      setPollExpired(false);
      return;
    }
    if (pollStartRef.current === 0) pollStartRef.current = Date.now();
    if (Date.now() - pollStartRef.current >= PUSH_POLL_MAX_MS) {
      setPollExpired(true);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(() => {
      void (async () => {
        try {
          const p = await getItasTicketPush(id);
          if (cancelled) return;
          if (p) {
            setPush(p);
            if (p.state !== 'queued' && p.state !== 'sending') void refreshTicket(); // 끝났으면 CS 쪽 처리 상자도 새로
          }
        } catch {
          /* 다음 차례에 다시 */
        }
        if (!cancelled) setPollTick((n) => n + 1);
      })();
    }, PUSH_POLL_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [waiting, pollTick, id, refreshTicket]);

  // 120초가 지나도 안 끝나면 "보냈는지 모름 — 🔁"로(서버가 끊김으로 보기 전이라도 화면은 더 안 기다림)
  const viewPush: ItasPushViewFull | null = push && pollExpired && waiting ? { ...push, stuck: true, message: STUCK_TEXT } : push;

  const dirty = !!work && draftDiffers(draft, work);
  const autoPush = !!viewPush && viewPush.mode !== 'off';
  // 📷 처리 사진 — 사진 상자·카톡 상자가 같이 씀(처리 줄이 열린 뒤 목록 1번, 폴링 없음)
  const photos = useItasPhotos(id, !!work, by);

  async function save() {
    if (!work || saving) return;
    if (!by.trim()) {
      setError('"저장하는 사람" 이름을 먼저 적어 주세요 — 저장한 사람으로 남아요.');
      return;
    }
    setSaving(true);
    setError('');
    setPushError('');
    setConflict(false);
    try {
      const res = await saveItasTicketWork({ ticketId: id, ...draft, by: by.trim() }, work.updatedAt);
      if (res.ok) {
        setWork(res.work);
        setDraft(draftFromWork(res.work));
        // 처리자를 비워 '완료'로 저장했으면 서버가 저장하는 사람으로 채움(X11·X12) — 폼은 위 res.work 로 이미 맞춤
        setSavedNote(res.filledHandler ? `저장됨 ✓ — 처리자를 비워서 저장한 사람(${res.filledHandler})으로 채웠어요` : '저장됨 ✓');
        pollStartRef.current = 0; // 새 저장이면 120초를 처음부터
        setPollExpired(false);
        setPush(res.push);
        setCalTick((n) => n + 1);
        void refreshTicket();
      } else if (res.code === 'conflict') {
        setConflict(true);
      } else if (res.code === 'merged' && res.redirectTo) {
        goTo(res.redirectTo);
      } else {
        setError(res.error);
      }
    } catch {
      setError('저장하지 못했어요 — 인터넷 연결을 확인하고 다시 눌러 주세요. (적은 내용은 화면에 그대로 있어요)');
    } finally {
      setSaving(false);
    }
  }

  // [CS 로 다시 보내기]·[그래도 보내기] — 저장된 값을 서버가 직전 CS 값과 맞춰 보냄(화면 값은 "그 사이 또 바뀌었나" 확인에만)
  async function pushNow(include: PushField[], seen: Partial<Record<PushField, string | null>>) {
    if (pushing) return;
    if (!by.trim()) {
      setPushError('보내는 사람 이름이 필요해요 — 저장 칸 옆 "저장하는 사람"을 먼저 적어 주세요.');
      return;
    }
    setPushing(true);
    setPushError('');
    try {
      const res = await pushItasTicketNow({ ticketId: id, include, seen, by: by.trim() });
      if (res.ok) {
        setPush(res.push);
        if (res.ticket) setTicket(res.ticket);
        else void refreshTicket();
      } else {
        setPushError(res.error);
      }
    } catch {
      setPushError('보내지 못했어요 — 인터넷 연결을 확인하고 다시 눌러 주세요. (CS 로 갔는지는 상자에서 다시 확인돼요)');
      void refreshTicket();
    } finally {
      setPushing(false);
    }
  }

  // [CS 값으로 채우기](칸 하나) — 우리 입력칸에 CS 값을 넣음(저장은 사람이)
  function fillFromCs(f: PushField, value: string) {
    setDraft((p) => {
      const v = value.trim();
      if (f === 'handler') return { ...p, handler: v };
      if (f === 'result') return { ...p, result: matchResultOption(v) || p.result };
      if (f === 'handled') return { ...p, handled: v };
      if (f === 'start') return { ...p, startHm: HM_RE.test(v) ? v : p.startHm };
      return { ...p, endHm: HM_RE.test(v) ? v : p.endHm };
    });
  }

  // 충돌 — 최신 처리 줄을 불러와 화면 값을 바꿈(적던 내용은 사라지므로 확인 뒤)
  async function reloadFromServer() {
    if (dirty && !window.confirm('새로 보면 지금 적은 변경이 사라져요. 계속할까요?')) return;
    try {
      const res = await getItasDetail(id);
      if (!res) return;
      if ('redirectTo' in res) {
        goTo(res.redirectTo);
        return;
      }
      if ('failed' in res) {
        setError(res.failed.error);
        return;
      }
      setTicket(res.ticket);
      setPush(res.ticket.push);
      if (res.work) {
        setWork(res.work);
        setDraft(draftFromWork(res.work));
      }
      setConflict(false);
      setError('');
    } catch {
      setError('새로 읽지 못했어요 — 잠시 뒤 다시 눌러 주세요.');
    }
  }

  // ③-a [처리내용에 넣기] — 폼 칸에 글만 더함(저장은 사람이)
  function addHandledText(text: string) {
    setDraft((p) => ({ ...p, handled: p.handled.trim() ? `${p.handled.replace(/\s+$/, '')}\n${text}` : text }));
  }

  // [CS 에 붙일 값] 상자는 저절로 보내기가 못 한 경우에만(꺼짐·못 씀·실패·지난달 시트 줄) — 설계 M34
  const csCopyWhy = ((): string => {
    if (!work || !ticket.csHandling) return '';
    if (!viewPush || viewPush.mode === 'off') return '지금은 CS 로 저절로 보내지 않아요(꺼짐) — 아래 값을 CS 앱에 직접 붙여 넣어 주세요.';
    if (viewPush.code === 'test_only') return '시험 중이라 이 접수는 CS 로 안 보내요 — 아래 값을 CS 앱에 직접 붙여 넣어 주세요.';
    if (viewPush.code === 'no_table') return 'CS 로 보내기 준비(SQL)가 아직이에요 — 아래 값을 CS 앱에 직접 붙여 넣어 주세요.';
    if (viewPush.target === 'nowhere') return '이 접수는 CS 로 보낼 곳이 없어요(지난달 시트 줄 등) — 아래 값을 직접 붙여 넣어 주세요.';
    if (viewPush.stuck) return '보냈는지 몰라요 — 🔁 로 다시 보내거나 아래 값을 직접 붙여 넣어 주세요.';
    if (viewPush.state === 'skipped' || viewPush.state === 'failed' || viewPush.state === 'refused' || viewPush.state === 'conflict') {
      return 'CS 로 못 보냈어요 — 🔁 로 다시 보내거나 아래 값을 직접 붙여 넣어 주세요.';
    }
    if (viewPush.state === 'partial') return 'CS 앱엔 들어갔지만 원격 시트는 못 썼어요 — 필요하면 아래 값을 직접 옮겨 주세요.';
    return '';
  })();

  return (
    <div className="app itas-page">
      <div className="itas-head">
        <Link href="/itas" className="btn btn-ghost">
          ← 목록
        </Link>
        <b>{ticket.vendor || '(업체 없음)'}</b>
        {work && <span className={`itas-badge ${statusTone(work.status)}`.trim()}>{work.status}</span>}
        <span className="itas-note">이 접수는 5분마다 CS 쪽 최신 값을 확인해요(받기는 읽기만).</span>
      </div>
      <AutoRefreshPausedNote paused={paused} />
      {conflict && (
        <div className="itas-band is-warn" role="alert">
          <span>다른 사람이 먼저 저장했어요 — [새로 보기]로 최신 값을 확인한 뒤 다시 저장해 주세요.</span>
          <button type="button" className="btn btn-ghost" onClick={() => void reloadFromServer()}>
            새로 보기
          </button>
        </div>
      )}
      {error && (
        <div className="itas-band is-warn" role="alert">
          <span>{error}</span>
        </div>
      )}

      <div className="itas-detail">
        <CsTicketPanel ticket={ticket} hasWork={!!work} />
        <div className="itas-side">
          {/* 멈춘 이유 — 처리 폼·CS 보내기와 따로(이 앱에만 저장) */}
          <StallBox
            ticketId={id}
            hasWork={!!work}
            open={isOpenForIt({ csDone: ticket.csDone }, work ? { status: work.status, humanSaved: work.updatedBy !== '' } : null)}
            by={by}
            onByChange={changeBy}
            onRedirect={goTo}
          />
          <div className="panel itas-handle">
            <h3>🛠 IT 처리</h3>
            {work ? (
              <>
                <HandlingForm
                  draft={draft}
                  onChange={setDraft}
                  staffNames={staffNames}
                  by={by}
                  onByChange={changeBy}
                  csApp={ticket.csHandling}
                  csSheet={ticket.sheetHandling}
                  saving={saving}
                  dirty={dirty}
                  savedNote={savedNote}
                  autoPush={autoPush}
                  csUnknown={ticket.csUnknown}
                  onSave={() => void save()}
                />
                {/* 폼 밖 형제 — 핸드폰 sticky 저장 막대가 가리지 않게(설계 §5-1) */}
                <ItasPhotoBox state={photos} />
                <ItasReportBox
                  ticketId={id}
                  by={by}
                  dirty={dirty}
                  photoBusy={photos.busy}
                  saved={!!savedNote && !dirty}
                  onReported={() => void photos.reload()}
                  onRedirect={goTo}
                />
              </>
            ) : opening ? (
              <PageLoading label="처리 줄을 여는 중이에요" />
            ) : (
              <div className="itas-note">처리 줄을 열지 못했어요 — 위 안내를 확인하고 화면을 새로 열어 주세요.</div>
            )}
          </div>
          {work && (
            <>
              {pushError && (
                <div className="itas-band is-warn" role="alert">
                  <span>{pushError}</span>
                </div>
              )}
              <PushPanel
                view={viewPush}
                busy={pushing}
                onRetry={() => void pushNow([], {})}
                onSendAnyway={(f) => void pushNow([f], { [f]: viewPush?.held[f]?.cs ?? null })}
                onFillFromCs={fillFromCs}
              />
              <ItasCalendarBox ticketId={id} by={by} saveTick={calTick} />
            </>
          )}
          <AiGuidePanel ticketId={id} by={by} onUseHandled={addHandledText} onRedirect={goTo} />
          <SimilarPanel ticketId={id} onUseHandled={addHandledText} />
          <ChecklistBox ticketId={id} />
          {csCopyWhy && work && ticket.csHandling && <CopyHelper work={work} side="app" dirty={dirty} csSheetRow={ticket.csSheetRow} why={csCopyWhy} />}
          {work && ticket.sheetHandling && <CopyHelper work={work} side="sheet" dirty={dirty} sheetUrl={ticket.sheetUrl} />}
        </div>
      </div>
    </div>
  );
}
