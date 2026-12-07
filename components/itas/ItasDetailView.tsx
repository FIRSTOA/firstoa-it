'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getItasDetail, openItasTicket, saveItasTicketWork } from '@/app/itas/actions';
import AutoRefreshPausedNote from '@/components/AutoRefreshPausedNote';
import PageLoading from '@/components/PageLoading';
import type { ItasImportResult, ItasStatus, ItasTicketDetail, ItasWork } from '@/lib/itas/types';
import { useAttentivePolling } from '@/lib/useAttentivePolling';
import CopyHelper from './CopyHelper';
import CsTicketPanel from './CsTicketPanel';
import HandlingForm, { draftDiffers, draftFromWork, type HandlingDraft } from './HandlingForm';

const INTERVAL_MS = 2 * 60_000;
const ACTOR_KEY = 'firstoa-it.itas-actor';
const SAVED_NOTE = 'ITAS 에 저장됨 · CS 앱·시트에는 아직 안 갔어요 — 아래 [붙일 값]으로 옮겨 주세요';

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

type Props = {
  initialTicket: ItasTicketDetail;
  initialWork: ItasWork | null;
  staffNames: string[];
};

/**
 * ITAS 상세 — 왼쪽 접수(읽기 전용) + CS·시트에 적힌 처리, 오른쪽 IT 처리 폼 + 붙일 값.
 * 열면 처리 줄이 없을 때 openItasTicket 으로 만듦(CS 쪽 처리값으로 시작). 열려 있는 동안 2분마다 이 접수 한 건만 받기 —
 * 바뀌면 왼쪽만 새로 그리고, 입력 중인 오른쪽 폼은 안 건드림. 저장은 ITAS 에만(CS 앱·시트 쓰기 없음).
 */
export default function ItasDetailView({ initialTicket, initialWork, staffNames }: Props) {
  const router = useRouter();
  const id = initialTicket.id;
  const [ticket, setTicket] = useState(initialTicket);
  const [work, setWork] = useState<ItasWork | null>(initialWork);
  const [draft, setDraft] = useState<HandlingDraft>(initialWork ? draftFromWork(initialWork) : EMPTY_DRAFT);
  const [by, setBy] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNote, setSavedNote] = useState('');
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(initialWork === null);

  const importingRef = useRef(false);
  const openedRef = useRef(false);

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

  // 왼쪽 접수만 새로 읽기(폼은 그대로)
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
    } catch {
      /* 다음 차례에 다시 */
    }
  }, [id, goTo]);

  // 처리 줄이 없으면 열기(한 번)
  useEffect(() => {
    if (work || openedRef.current) return;
    openedRef.current = true;
    void (async () => {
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
  }, [work, id, goTo, refreshTicket]);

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

  const mountedImport = useRef(false);
  useEffect(() => {
    if (mountedImport.current) return;
    mountedImport.current = true;
    void importOne();
  }, [importOne]);
  const { paused } = useAttentivePolling(() => void importOne(), INTERVAL_MS);

  const dirty = !!work && draftDiffers(draft, work);

  async function save() {
    if (!work || saving) return;
    if (!by.trim()) {
      setError('"내 이름"을 먼저 적어 주세요 — 저장한 사람으로 남아요.');
      return;
    }
    setSaving(true);
    setError('');
    setConflict(false);
    try {
      const res = await saveItasTicketWork({ ticketId: id, ...draft, by: by.trim() }, work.updatedAt);
      if (res.ok) {
        setWork(res.work);
        setDraft(draftFromWork(res.work));
        setSavedNote(SAVED_NOTE);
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

  return (
    <div className="app itas-page">
      <div className="itas-head">
        <Link href="/itas" className="btn btn-ghost">
          ← 목록
        </Link>
        <b>{ticket.vendor || '(업체 없음)'}</b>
        {work && <span className={`itas-badge ${statusTone(work.status)}`.trim()}>{work.status}</span>}
        <span className="itas-note">이 접수는 2분마다 CS 쪽 최신 값을 확인해요(읽기만).</span>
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
          <div className="panel itas-handle">
            <h3>🛠 IT 처리</h3>
            {work ? (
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
                onSave={() => void save()}
              />
            ) : opening ? (
              <PageLoading label="처리 줄을 여는 중이에요" />
            ) : (
              <div className="itas-note">처리 줄을 열지 못했어요 — 위 안내를 확인하고 화면을 새로 열어 주세요.</div>
            )}
          </div>
          {work && ticket.csHandling && <CopyHelper work={work} side="app" dirty={dirty} csSheetRow={ticket.csSheetRow} />}
          {work && ticket.sheetHandling && <CopyHelper work={work} side="sheet" dirty={dirty} sheetUrl={ticket.sheetUrl} />}
        </div>
      </div>
    </div>
  );
}
