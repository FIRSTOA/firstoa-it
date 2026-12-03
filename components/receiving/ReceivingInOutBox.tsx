'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getReceivingInOutStats } from '@/app/receiving/statsActions';
import type { OutboundEvent } from '@/lib/assetOutbound';
import { failedEveryTab, inventoryReadWarning } from '@/lib/inventory/tabRead';
import type { InOutRow, InOutStats } from '@/lib/receivingStats';
import type { TabReadFailure } from '@/lib/stocktake';

// 한국 날짜 계산 — 로컬 Date 로 날짜를 만들지 않음(Intl Asia/Seoul + UTC 산수). 나간 기기 집계(OutboundSummary)와 같은 셈.
function todayKst(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}
function toUtcMs(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}
function fromUtcMs(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}
function addDays(ymd: string, n: number): string {
  return fromUtcMs(toUtcMs(ymd) + n * 86400000);
}
function monthRange(today: string, back: number): { from: string; to: string } {
  const [y, m] = today.split('-').map(Number);
  return { from: fromUtcMs(Date.UTC(y, m - 1 - back, 1)), to: fromUtcMs(Date.UTC(y, m - back, 0)) };
}
function validYmd(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && fromUtcMs(toUtcMs(s)) === s;
}

type Preset = 'yesterday' | 'today' | 'month' | 'lastMonth' | 'custom';
const MAX_DAYS = 92;
const OPEN_KEY = 'rcv-inout-open';

function rangeOf(preset: Exclude<Preset, 'custom'>): { from: string; to: string } {
  const t = todayKst();
  if (preset === 'yesterday') return { from: addDays(t, -1), to: addDays(t, -1) };
  if (preset === 'today') return { from: t, to: t };
  if (preset === 'month') return { from: monthRange(t, 0).from, to: t };
  return monthRange(t, 1);
}

type Loaded = { stats: InOutStats; failed: TabReadFailure[] };
type View = { state: 'idle' } | { state: 'loading' } | { state: 'error'; message: string } | { state: 'ok'; data: Loaded };
type Detail =
  | { kind: 'purchase' | 'rental'; category: string; bucket: string; row: InOutRow }
  | { kind: 'out'; category: string; bucket: string; row: InOutRow };

function AssetLink({ id }: { id: string }) {
  if (!id) return <>-</>;
  return (
    <Link className="asset-id" href={`/asset-history?q=${encodeURIComponent(id)}`}>
      {id}
    </Link>
  );
}

/** 숫자 칸 — 0 이면 흐린 글자, 아니면 누르면 목록 창 */
function Num({ n, label, onOpen }: { n: number; label: string; onOpen: () => void }) {
  if (n <= 0) return <span className="rio-zero">0</span>;
  return (
    <button type="button" className="rio-n" onClick={onOpen} aria-label={`${label} ${n}대 목록 보기`}>
      {n}
    </button>
  );
}

export default function ReceivingInOutBox() {
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState<Preset>('month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [customNote, setCustomNote] = useState('');
  const [view, setView] = useState<View>({ state: 'idle' });
  const [shownRange, setShownRange] = useState<{ from: string; to: string } | null>(null);
  const [tab, setTab] = useState('');
  const [detail, setDetail] = useState<Detail | null>(null);
  const cache = useRef(new Map<string, Loaded>());
  const seq = useRef(0);
  const started = useRef(false);

  // 펼침 기억(기기에) — 처음 그릴 땐 접힘(서버·브라우저 모양을 맞추려고), 그 뒤 읽음
  useEffect(() => {
    try {
      if (window.localStorage.getItem(OPEN_KEY) === '1') setOpen(true);
    } catch {
      // 저장소를 못 쓰는 브라우저 — 접힘으로 시작
    }
  }, []);

  function toggleOpen() {
    const next = !open;
    setOpen(next);
    try {
      window.localStorage.setItem(OPEN_KEY, next ? '1' : '0');
    } catch {
      // 기억 못 해도 화면은 동작
    }
  }

  const load = useCallback(async (range: { from: string; to: string }, force: boolean) => {
    const key = `${range.from}_${range.to}`;
    const my = ++seq.current; // 마지막 요청만 반영
    setShownRange(range);
    const hit = force ? undefined : cache.current.get(key);
    if (hit) {
      setView({ state: 'ok', data: hit });
      return;
    }
    setView({ state: 'loading' });
    try {
      const r = await getReceivingInOutStats(range);
      if (my !== seq.current) return;
      if (r.ok) {
        const data = { stats: r.stats, failed: r.failed };
        cache.current.set(key, data);
        setView({ state: 'ok', data });
      } else {
        setView({ state: 'error', message: r.error });
      }
    } catch {
      if (my !== seq.current) return;
      setView({ state: 'error', message: '서버에 연결하지 못했어요. 잠시 뒤 다시 눌러 주세요.' });
    }
  }, []);

  // 펼쳐 있을 때만, 처음 한 번 읽음(자동 새로 고침 없음)
  useEffect(() => {
    if (!open || started.current) return;
    started.current = true;
    void load(rangeOf('month'), false);
  }, [open, load]);

  function pick(p: Exclude<Preset, 'custom'>) {
    setPreset(p);
    setCustomNote('');
    void load(rangeOf(p), false);
  }

  function runCustom() {
    if (!validYmd(customFrom) || !validYmd(customTo)) {
      setCustomNote('시작일과 끝나는 날을 모두 골라 주세요.');
      return;
    }
    if (customFrom > customTo) {
      setCustomNote('시작일이 끝나는 날보다 늦어요.');
      return;
    }
    const days = (toUtcMs(customTo) - toUtcMs(customFrom)) / 86400000 + 1;
    if (days > MAX_DAYS) {
      setCustomNote(`한 번에 ${MAX_DAYS}일까지만 볼 수 있어요. 기간을 줄여 주세요. (지금 ${days}일)`);
      return;
    }
    setCustomNote('');
    void load({ from: customFrom, to: customTo }, false);
  }

  function refresh() {
    if (shownRange) void load(shownRange, true);
  }

  useEffect(() => {
    if (!detail) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetail(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detail]);

  const chips: { id: Preset; label: string }[] = [
    { id: 'yesterday', label: '어제' },
    { id: 'today', label: '오늘' },
    { id: 'month', label: '이번 달' },
    { id: 'lastMonth', label: '지난 달' },
    { id: 'custom', label: '날짜 고르기' },
  ];

  const loading = view.state === 'loading';
  const data = view.state === 'ok' ? view.data : null;
  const stats = data?.stats ?? null;
  const group = stats ? (stats.groups.find((g) => g.category === tab) ?? stats.groups[0] ?? null) : null;
  const groupSum = group
    ? group.rows.reduce(
        (a, r) => ({ purchase: a.purchase + r.purchase, rental: a.rental + r.rental, out: a.out + r.out }),
        { purchase: 0, rental: 0, out: 0 },
      )
    : null;
  const anyActivity = !!stats && (stats.totals.purchase > 0 || stats.totals.rental > 0 || stats.totals.out > 0);

  return (
    <div className="panel rio">
      <div className="rio-head">
        <button type="button" className="rio-toggle" onClick={toggleOpen} aria-expanded={open}>
          <span className="rio-caret" aria-hidden="true">
            {open ? '▾' : '▸'}
          </span>
          📊 구매·나감 (세부구분별)
        </button>
        {open && (
          <button type="button" className="btn btn-ghost" onClick={refresh} disabled={loading || !shownRange}>
            {loading ? '읽는 중…' : '🔄 다시 읽기'}
          </button>
        )}
      </div>

      {open && (
        <div className="rio-body">
          <div className="ah-chips">
            {chips.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`chip${preset === c.id ? ' active' : ''}`}
                onClick={() => (c.id === 'custom' ? setPreset('custom') : pick(c.id))}
              >
                {c.label}
              </button>
            ))}
          </div>

          {preset === 'custom' && (
            <div className="ah-custom">
              <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} aria-label="시작일" />
              <span>~</span>
              <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} aria-label="끝나는 날" />
              <button type="button" className="btn btn-primary" onClick={runCustom} disabled={loading}>
                보기
              </button>
              {customNote && <div className="ah-note-bad">{customNote}</div>}
            </div>
          )}

          {shownRange && (
            <div className="rio-range">
              {shownRange.from === shownRange.to ? shownRange.from : `${shownRange.from} ~ ${shownRange.to}`}
            </div>
          )}

          {data && data.failed.length > 0 && (
            <div className={`ct-band ${failedEveryTab(data.failed) ? 'bad' : 'warn'}`} role="alert">
              <span>
                ⚠️{' '}
                {inventoryReadWarning(
                  data.failed,
                  '지금 내부재고는 모름으로 보이고, 구분을 못 채운 구매 줄은 모델명으로 묶여요.',
                )}
              </span>
              <button type="button" className="btn" onClick={refresh} disabled={loading}>
                🔄 다시 읽기
              </button>
            </div>
          )}

          {view.state === 'error' && (
            <div className="ct-band bad" role="alert">
              <span>⚠️ 통계를 못 읽었어요. {view.message}</span>
              <button type="button" className="btn" onClick={refresh}>
                다시 시도
              </button>
            </div>
          )}

          {loading && <div className="rio-loading">구매·나간 기기를 세는 중이에요…</div>}

          {stats && !anyActivity && (
            <div className="empty-state">
              <div>📊</div>
              <div>이 기간에 구매한 기기도, 나간 기기도 없어요.</div>
            </div>
          )}

          {stats && anyActivity && (
            <>
              <div className="rio-total">
                구매 <strong>{stats.totals.purchase}대</strong> · 나감 <strong>{stats.totals.out}대</strong>
                {stats.totals.rental > 0 && <span className="ah-dim"> (렌탈입고 {stats.totals.rental}대는 따로)</span>}
              </div>

              <div className="rio-tabs" role="tablist">
                {stats.groups.map((g) => (
                  <button
                    key={g.category}
                    type="button"
                    role="tab"
                    aria-selected={group?.category === g.category}
                    className={`chip${group?.category === g.category ? ' active' : ''}`}
                    onClick={() => setTab(g.category)}
                  >
                    {g.category}
                  </button>
                ))}
              </div>

              {group && groupSum && (
                <table className="m-cards rio-table">
                  <thead>
                    <tr>
                      <th data-m="title">세부 구분</th>
                      <th data-m="badge">구매</th>
                      <th data-m="inline">나감</th>
                      <th data-m="inline">지금 내부재고</th>
                      <th data-m="inline">렌탈입고</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="rio-sum-row">
                      <td>{group.category} 합계</td>
                      <td>
                        <span className="rio-ml">구매 </span>
                        {groupSum.purchase}
                      </td>
                      <td>
                        <span className="rio-ml">나감 </span>
                        {groupSum.out}
                      </td>
                      <td>
                        <span className="rio-ml">지금 </span>
                        {group.rows.some((r) => r.internal === null) ? (
                          <span className="rio-unknown">모름</span>
                        ) : (
                          group.rows.reduce((s, r) => s + (r.internal ?? 0), 0)
                        )}
                      </td>
                      <td>
                        <span className="rio-ml">렌탈입고 </span>
                        {groupSum.rental}
                      </td>
                    </tr>
                    {group.rows.map((r) => {
                      const name = r.bucket || '구분 모름';
                      return (
                        <tr key={r.bucket}>
                          <td>{name}</td>
                          <td>
                            <span className="rio-ml">구매 </span>
                            <Num
                              n={r.purchase}
                              label={`${name} 구매`}
                              onOpen={() => setDetail({ kind: 'purchase', category: group.category, bucket: name, row: r })}
                            />
                          </td>
                          <td>
                            <span className="rio-ml">나감 </span>
                            <Num
                              n={r.out}
                              label={`${name} 나감`}
                              onOpen={() => setDetail({ kind: 'out', category: group.category, bucket: name, row: r })}
                            />
                          </td>
                          <td>
                            <span className="rio-ml">지금 </span>
                            {r.internal === null ? (
                              <span className="rio-unknown" title="이 품목 IT재고 탭을 못 읽었어요">
                                모름
                              </span>
                            ) : (
                              r.internal
                            )}
                          </td>
                          <td className={r.rental <= 0 ? 'rio-z' : undefined}>
                            <span className="rio-ml">렌탈입고 </span>
                            <Num
                              n={r.rental}
                              label={`${name} 렌탈입고`}
                              onOpen={() => setDetail({ kind: 'rental', category: group.category, bucket: name, row: r })}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </>
          )}

          <div className="rio-foot">
            구매 = 입고 대장에서 입고완료한 날 기준(시트에 직접 넣은 기기는 안 세요). 나감 = 자산 이력의 &lsquo;나간 기기 집계&rsquo;와 같아요.
            지금 내부재고 = 상품화준비중·상품화완료 기기(기간과 상관없이 지금). 홈의 &lsquo;이번 달 입고완료&rsquo;는 렌탈·수리도 세서 다를 수 있어요.
          </div>
        </div>
      )}

      {detail && (
        <div className="modal-overlay open" onClick={() => setDetail(null)}>
          <div className="modal rio-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h2>
              {detail.category} · {detail.bucket} ·{' '}
              {detail.kind === 'purchase' ? '구매' : detail.kind === 'rental' ? '렌탈입고' : '나감'}
            </h2>
            <div className="sub">자산번호를 누르면 그 기기의 이력으로 가요.</div>
            {detail.kind === 'out' ? (
              <table className="m-cards rio-detail">
                <thead>
                  <tr>
                    <th data-m="title">자산번호</th>
                    <th data-m="badge">출처</th>
                    <th data-m="inline">나간 날</th>
                    <th data-m="inline">업체</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.row.outEvents.map((ev: OutboundEvent, i: number) => (
                    <tr key={`${ev.assetNumber}-${ev.date}-${i}`}>
                      <td>
                        <AssetLink id={ev.assetNumber} />
                      </td>
                      <td>
                        <span className={`ah-src ${ev.source === 'report' ? 'rep' : 'man'}`}>
                          {ev.source === 'report' ? '보고' : '손'}
                        </span>
                      </td>
                      <td>{ev.date}</td>
                      <td>{ev.company || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="m-cards rio-detail">
                <thead>
                  <tr>
                    <th data-m="title">모델</th>
                    <th data-m="badge">입고완료 날</th>
                    <th data-m="inline">자산번호</th>
                    <th data-m="inline">발주처</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.row.purchaseItems
                    .filter((it) => it.kind === detail.kind)
                    .map((it, i) => (
                      <tr key={`${it.assetId}-${it.date}-${i}`}>
                        <td>{it.model || '-'}</td>
                        <td>{it.date}</td>
                        <td>
                          <AssetLink id={it.assetId} />
                        </td>
                        <td>{it.vendor || '-'}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            )}
            <div className="ah-modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setDetail(null)}>
                닫기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
