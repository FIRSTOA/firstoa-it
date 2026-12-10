'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getItasList } from '@/app/itas/actions';
import AutoRefreshPausedNote from '@/components/AutoRefreshPausedNote';
import MobileFilterRows from '@/components/MobileFilterRows';
import { fmtDateTime } from '@/components/salesConfirms/format';
import { csReflectOf, type ItasListRowFull } from '@/lib/itas/pushPlan';
import { isOpenForIt } from '@/lib/itas/rules';
import type { ItasImportResult, ItasImportState, ItasImportStateRow, ItasListFilter, ItasPartResult } from '@/lib/itas/types';
import { useAttentivePolling } from '@/lib/useAttentivePolling';
import CsLinkBand, { type ItasLiveRun } from './CsLinkBand';
import { CsReflectMark } from './PushPanel';

type ItasListRow = ItasListRowFull;

const INTERVAL_MS = 2 * 60_000;
const ACTOR_KEY = 'firstoa-it.itas-actor';
const HANDLER_KEY = 'firstoa-it.itas-handler-filter';
const PAGE_SIZE = 200;

type ListOk = {
  ok: true;
  rows: ItasListRow[];
  counts: { new: number; doing: number; ours: number; theirs: number };
  truncated: boolean;
  state: ItasImportState | null;
};
type ListResult = ListOk | { ok: false; code: 'no_table' | 'db_error'; error: string };

type ViewF = ItasListFilter['view'];
type DaysF = ItasListFilter['days'];
type CardF = 'new' | 'doing' | 'ours' | 'theirs' | null;

const VIEWS: Array<{ key: ViewF; label: string }> = [
  { key: 'open', label: '미처리' },
  { key: 'done', label: '완료' },
  { key: 'all', label: '전체' },
];
const DAYS: Array<{ key: DaysF; label: string }> = [
  { key: 30, label: '30일' },
  { key: 90, label: '90일' },
  { key: 365, label: '1년' },
];

const EMPTY_STATE_ROW: ItasImportStateRow = { lastAttemptAt: null, lastSuccessAt: null, lastDeepAt: null, lastErrorCode: '', lastError: '' };

/** 방금 받은 결과를 연결 띠가 보는 상태에 반영(서버에서 다시 안 읽고) */
function patchState(prev: ItasImportState | null, res: ItasImportResult): ItasImportState | null {
  if (!res.ok) return prev;
  const patchPart = (row: ItasImportStateRow | null, part: ItasPartResult, ok: string | null): ItasImportStateRow | null => {
    if (part.state === 'skipped') return row;
    const base = row ?? EMPTY_STATE_ROW;
    if (part.state === 'done') return { ...base, lastSuccessAt: ok ?? base.lastSuccessAt, lastErrorCode: '', lastError: '' };
    return { ...base, lastErrorCode: part.code, lastError: part.error };
  };
  return {
    app: patchPart(prev?.app ?? null, res.app, res.lastSuccessAt.app),
    sheet: patchPart(prev?.sheet ?? null, res.sheet, res.lastSuccessAt.sheet),
  };
}

/** 새·바뀜·지움·종류 바뀜·열쇠 바뀜·합침이 있으면 목록을 다시 읽음 */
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

function statusLabel(r: ItasListRow): { text: string; tone: string } {
  if (r.work) {
    const s = r.work.status;
    return { text: s, tone: s === '완료' ? 'is-ok' : s === '대기' ? '' : s === '보류' ? 'is-red' : 'is-warn' };
  }
  return r.csDone ? { text: 'CS 완료', tone: 'is-ok' } : { text: '접수', tone: '' };
}

/** 출처 배지 — 앱 / 원격 시트 / 누적 시트 / 묶음(둘 이상이 한 줄로 합쳐짐) */
function srcBadge(r: ItasListRow): { label: string; cls: string } {
  const { app, remote, ledger } = r.srcKeys;
  const n = [app, remote, ledger].filter(Boolean).length;
  if (n > 1) return { label: '묶음', cls: 'is-both' };
  if (app) return { label: '앱', cls: 'is-app' };
  if (remote) return { label: '원격 시트', cls: 'is-sheet' };
  return { label: '누적 시트', cls: 'is-sheet' };
}
const FLAG_LABEL: Record<Exclude<ItasListRow['flag'], ''>, string> = {
  cs_deleted: 'CS 앱에서 지움',
  cs_not_it: 'IT 아님으로 바뀜',
  sheet_gone: '시트에서 사라짐',
};

type Props = {
  initial: ListResult;
  staffNames: string[];
};

/**
 * ITAS 목록 — 맨 위 연결 띠(앱·시트 받기 상태) · 숫자 카드 4 · 칩(미처리/완료/전체 · 기간 · 처리자) · 검색 · 표(핸드폰은 카드).
 * 열 때 1번 + 보이는 동안 2분마다(useAttentivePolling) 받기 — 새·바뀜·합침이 있을 때만 목록을 다시 읽음. 받기는 읽기만(CS 앱·시트에 안 씀).
 * 검색(Enter)만 서버에 물어요(시리얼 포함) — 칩은 이미 읽은 목록을 거르기만 해서 서버를 안 불러요.
 */
export default function ItasListView({ initial, staffNames }: Props) {
  const [rows, setRows] = useState<ItasListRow[]>(initial.ok ? initial.rows : []);
  const [counts, setCounts] = useState(initial.ok ? initial.counts : { new: 0, doing: 0, ours: 0, theirs: 0 });
  const [truncated, setTruncated] = useState(initial.ok ? initial.truncated : false);
  const [state, setState] = useState<ItasImportState | null>(initial.ok ? initial.state : null);
  const [loadError, setLoadError] = useState(initial.ok ? '' : initial.error);
  const [reloading, setReloading] = useState(false);

  const [view, setView] = useState<ViewF>('open');
  const [days, setDays] = useState<DaysF>(30);
  const [handler, setHandler] = useState('');
  const [cardF, setCardF] = useState<CardF>(null);
  const [qDraft, setQDraft] = useState('');
  const [qApplied, setQApplied] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [actor, setActor] = useState('');

  const [importing, setImporting] = useState(false);
  const [live, setLive] = useState<ItasLiveRun>(null);
  const [netError, setNetError] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const importingRef = useRef(false);
  const reloadingRef = useRef(false);
  const lastRunRef = useRef(0);
  const daysRef = useRef<DaysF>(30);
  const qRef = useRef('');
  daysRef.current = days;
  qRef.current = qApplied;

  useEffect(() => {
    try {
      setActor(window.localStorage.getItem(ACTOR_KEY) ?? '');
      setHandler(window.localStorage.getItem(HANDLER_KEY) ?? '');
    } catch {
      /* 저장소를 못 쓰는 브라우저 */
    }
  }, []);

  // 목록 다시 읽기(겹쳐 부르지 않음) — view·처리자는 화면에서 거르므로 서버엔 기간·검색만
  const reload = useCallback(async (over?: { days?: DaysF; q?: string }): Promise<boolean> => {
    if (reloadingRef.current) return false;
    reloadingRef.current = true;
    setReloading(true);
    try {
      const res = (await getItasList({ view: 'all', days: over?.days ?? daysRef.current, q: over?.q ?? qRef.current, handler: '' })) as ListResult;
      if (res.ok) {
        setRows(res.rows);
        setCounts(res.counts);
        setTruncated(res.truncated);
        setState((prev) => res.state ?? prev);
        setLoadError('');
        return true;
      }
      setLoadError(res.error);
      return false;
    } catch {
      setLoadError('목록을 읽지 못했어요 — 인터넷 연결을 확인하고 다시 눌러 주세요.');
      return false;
    } finally {
      reloadingRef.current = false;
      setReloading(false);
    }
  }, []);

  // 받기(CS 앱 + 시트, 읽기만) — 진행 중이면 건너뜀
  const runImport = useCallback(
    async (trigger: 'page' | 'interval' | 'manual', force: boolean) => {
      if (importingRef.current) return;
      importingRef.current = true;
      setImporting(true);
      lastRunRef.current = Date.now();
      try {
        const res = await fetch('/api/itas/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ trigger, force }),
        });
        let json: ItasImportResult | null = null;
        try {
          json = (await res.json()) as ItasImportResult;
        } catch {
          json = null;
        }
        if (!json || typeof json.ok !== 'boolean') {
          setNetError(`CS 앱·시트에서 받지 못했어요(응답 ${res.status}). 잠시 뒤 다시 해 보세요.`);
          return;
        }
        if (!json.ok) {
          setNetError(json.error);
          return;
        }
        setNetError('');
        setLive({ app: json.app, sheet: json.sheet });
        setState((prev) => patchState(prev, json as ItasImportResult));
        if (changedBy(json)) await reload();
      } catch {
        setNetError('CS 앱·시트에서 받지 못했어요 — 인터넷 연결을 확인해 주세요.');
      } finally {
        importingRef.current = false;
        setImporting(false);
      }
    },
    [reload],
  );

  // 화면 열 때 1번
  const firstRun = useRef(false);
  useEffect(() => {
    if (firstRun.current) return;
    firstRun.current = true;
    void runImport('page', false);
  }, [runImport]);

  const { paused } = useAttentivePolling(() => void runImport('interval', false), INTERVAL_MS, { lastRunAt: () => lastRunRef.current });
  // "n분 전" 표시용 시계(서버를 부르지 않음 — 화면이 보이고 사람이 쓰는 동안만)
  useAttentivePolling(() => setNowMs(Date.now()), 30_000);

  function pickHandler(v: string) {
    setHandler(v);
    setLimit(PAGE_SIZE);
    try {
      window.localStorage.setItem(HANDLER_KEY, v);
    } catch {
      /* 무시 */
    }
  }
  function pickDays(d: DaysF) {
    setDays(d);
    setLimit(PAGE_SIZE);
    void reload({ days: d });
  }
  function applySearch() {
    const q = qDraft.trim();
    setQApplied(q);
    setLimit(PAGE_SIZE);
    void reload({ q });
  }
  function clearSearch() {
    setQDraft('');
    if (qApplied) {
      setQApplied('');
      void reload({ q: '' });
    }
  }

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      if (cardF === 'new') return r.isNew;
      if (cardF === 'doing') return r.work?.status === '처리중';
      // 숫자 카드 뜻 = 'CS 반영' 칸(M33 — 서버 counts 와 같은 csReflectOf)
      if (cardF === 'ours') return csReflectOf(r.compare.state, r.push) === 'unsent';
      if (cardF === 'theirs') {
        const x = csReflectOf(r.compare.state, r.push);
        return x === 'changed' || x === 'failed';
      }
      const open = isOpenForIt(r, r.work);
      if (view === 'open' && !open) return false;
      if (view === 'done' && open) return false;
      return true;
    }).filter((r) => !handler || r.work?.handler === handler);
  }, [rows, view, handler, cardF]);
  const shown = filtered.slice(0, limit);

  function toggleCard(k: Exclude<CardF, null>) {
    setCardF((cur) => (cur === k ? null : k));
    setLimit(PAGE_SIZE);
  }

  const cards: Array<{ key: Exclude<CardF, null>; label: string; n: number; hint: string }> = [
    { key: 'new', label: '새 접수', n: counts.new, hint: '아직 처리 줄을 연 적 없는 접수' },
    { key: 'doing', label: '처리 중', n: counts.doing, hint: '처리 상태가 "처리중"인 접수' },
    { key: 'ours', label: 'CS 에 안 보냄', n: counts.ours, hint: 'ITAS 에 적었지만 CS 로는 저절로 못 간 것(꺼짐·못 보냄 대상 등)' },
    { key: 'theirs', label: 'CS 에서 바뀜·못 보냄', n: counts.theirs, hint: 'CS 에서 먼저 바뀌었거나, 보내다 실패해서 확인이 필요한 것' },
  ];

  return (
    <div className="app itas-page">
      <CsLinkBand state={state} live={live} netError={netError} importing={importing} nowMs={nowMs} onRefresh={() => void runImport('manual', true)} />
      <AutoRefreshPausedNote paused={paused} />

      {loadError && (
        <div className="itas-band is-warn" role="alert">
          <span>목록을 읽지 못했어요 — {loadError}</span>
          <button type="button" className="btn btn-ghost" disabled={reloading} onClick={() => void reload()}>
            다시 시도
          </button>
        </div>
      )}

      <div className="itas-stats">
        {cards.map((c) => (
          <button key={c.key} type="button" className={`stat-card${cardF === c.key ? ' active' : ''}`} title={c.hint} aria-pressed={cardF === c.key} onClick={() => toggleCard(c.key)}>
            <div className="stat-num">{c.n}</div>
            <div className="stat-label">{c.label}</div>
          </button>
        ))}
      </div>

      <div className="panel">
        <div className="search-row">
          <input
            type="search"
            value={qDraft}
            onChange={(e) => setQDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') applySearch();
            }}
            placeholder="업체·자산번호·시리얼·제목으로 찾기 (Enter)"
            aria-label="접수 찾기"
          />
          <button type="button" className="btn btn-ghost" onClick={applySearch}>
            찾기
          </button>
          {(qApplied || qDraft) && (
            <button type="button" className="btn btn-ghost" onClick={clearSearch}>
              지우기
            </button>
          )}
        </div>
        <MobileFilterRows>
          <div className="filter-row">
            <span className="filter-label">보기</span>
            <div className="chip-group">
              {VIEWS.map((v) => (
                <button
                  key={v.key}
                  type="button"
                  className={`chip${view === v.key && !cardF ? ' active' : ''}`}
                  onClick={() => {
                    setView(v.key);
                    setCardF(null);
                    setLimit(PAGE_SIZE);
                  }}
                >
                  {v.label}
                </button>
              ))}
            </div>
          </div>
          <div className="filter-row">
            <span className="filter-label">기간</span>
            <div className="chip-group">
              {DAYS.map((d) => (
                <button key={d.key} type="button" className={`chip${days === d.key ? ' active' : ''}`} onClick={() => pickDays(d.key)}>
                  {d.label}
                </button>
              ))}
            </div>
          </div>
          <div className="filter-row">
            <span className="filter-label">처리자</span>
            <div className="chip-group">
              <button type="button" className={`chip${handler === '' ? ' active' : ''}`} onClick={() => pickHandler('')}>
                전체
              </button>
              {actor && staffNames.includes(actor) && (
                <button type="button" className={`chip${handler === actor ? ' active' : ''}`} onClick={() => pickHandler(actor)}>
                  내 것 · {actor}
                </button>
              )}
              <select value={handler} onChange={(e) => pickHandler(e.target.value)} aria-label="처리자 고르기" className={`itas-pick${handler !== '' && handler !== actor ? ' is-on' : ''}`}>
                <option value="">다른 사람…</option>
                {staffNames.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </MobileFilterRows>
        <div className="itas-note" style={{ paddingBottom: 8 }}>
          <b>{filtered.length}</b>건 보임
          {qApplied ? ` · "${qApplied}" 찾는 중` : ''}
          {cardF ? ' · 위 숫자 카드로 거르는 중(다시 누르면 풀려요)' : ''}
          {reloading ? ' · 새로 읽는 중…' : ''}
          {truncated ? ' · 접수가 너무 많아 일부만 읽었어요(기간을 줄여 보세요)' : ''}
        </div>
      </div>

      <div className={`panel${reloading ? ' ct-refreshing' : ''}`}>
        {shown.length === 0 ? (
          <div className="empty-state">
            <div>📭</div>
            <div>{rows.length === 0 ? '아직 받은 접수가 없어요 — 위 연결 띠에서 받기 상태를 확인해 주세요.' : '조건에 맞는 접수가 없어요.'}</div>
          </div>
        ) : (
          <table className="m-cards itas-table">
            <thead>
              <tr>
                <th data-m="inline" data-label="접수">
                  접수
                </th>
                <th data-m="title">업체</th>
                <th data-m="inline" data-label="출처">
                  출처
                </th>
                <th data-m="sub">요약</th>
                <th data-m="inline" data-label="지역">
                  지역
                </th>
                <th data-m="inline" data-label="접수자">
                  접수자
                </th>
                <th data-m="inline" data-label="처리자">
                  처리자
                </th>
                <th data-m="badge">상태</th>
                <th data-m="inline" data-label="CS 반영">
                  CS 반영
                </th>
                <th data-m="actions">열기</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const st = statusLabel(r);
                return (
                  <tr key={r.id} className={r.isNew ? 'is-new' : undefined}>
                    <td className="itas-nw">{fmtDateTime(r.receivedAt)}</td>
                    <td className="itas-vendor">
                      <Link href={`/itas/${r.id}`} prefetch={false}>
                        {r.vendor || '(업체 없음)'}
                      </Link>{' '}
                      {r.isNew && <span className="itas-badge is-new">새</span>}{' '}
                      {r.flag !== '' && <span className="itas-badge is-red">{FLAG_LABEL[r.flag]}</span>}{' '}
                      {r.maybeSame.length > 0 && <span className="itas-maybe">같은 건일 수 있어요</span>}
                    </td>
                    <td className="itas-nw">
                      <span className={`itas-src ${srcBadge(r).cls}`}>{srcBadge(r).label}</span>
                    </td>
                    <td className="itas-sum">{r.summary || '-'}</td>
                    <td className="itas-nw">{r.region || '-'}</td>
                    <td className="itas-nw">
                      {r.csAuthor && <span className="itas-mlabel">접수자 </span>}
                      {r.csAuthor || '-'}
                    </td>
                    <td className="itas-nw">
                      {r.work?.handler && <span className="itas-mlabel">처리자 </span>}
                      {r.work?.handler || '-'}
                    </td>
                    <td className="itas-nw">
                      <span className={`itas-badge ${st.tone}`.trim()}>{st.text}</span>
                    </td>
                    <td className="itas-nw">
                      <CsReflectMark reflect={csReflectOf(r.compare.state, r.push)} />
                    </td>
                    <td className="itas-nw">
                      <Link href={`/itas/${r.id}`} prefetch={false} className="btn btn-ghost">
                        열기
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {filtered.length > shown.length && (
          <div style={{ textAlign: 'center', padding: '10px 0' }}>
            <button type="button" className="btn btn-ghost" onClick={() => setLimit((n) => n + PAGE_SIZE)}>
              더 보기 ({filtered.length - shown.length}건 남음)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
