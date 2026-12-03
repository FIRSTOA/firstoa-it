'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getOutboundSummary } from '@/app/asset-history/outboundActions';
import InventoryReadWarning from '@/components/InventoryReadWarning';
import type { OutboundEvent, OutboundSummary as Summary } from '@/lib/assetOutbound';
import type { TabReadFailure } from '@/lib/stocktake';

// 한국 날짜 계산 — 로컬 Date 로 날짜를 만들지 않음(Intl Asia/Seoul + UTC 산수)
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
  const first = Date.UTC(y, m - 1 - back, 1);
  const last = Date.UTC(y, m - back, 0);
  return { from: fromUtcMs(first), to: fromUtcMs(last) };
}
function validYmd(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && fromUtcMs(toUtcMs(s)) === s;
}

type Preset = 'yesterday' | 'today' | 'month' | 'lastMonth' | 'custom';
const MAX_DAYS = 92;

function rangeOf(preset: Exclude<Preset, 'custom'>): { from: string; to: string } {
  const t = todayKst();
  if (preset === 'yesterday') return { from: addDays(t, -1), to: addDays(t, -1) };
  if (preset === 'today') return { from: t, to: t };
  if (preset === 'month') return { from: monthRange(t, 0).from, to: t }; // 이번 달은 오늘까지
  return monthRange(t, 1);
}

type Loaded = { summary: Summary; failed: TabReadFailure[] };
type View = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ok'; data: Loaded };

export default function OutboundSummary() {
  const [preset, setPreset] = useState<Preset>('month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [customNote, setCustomNote] = useState('');
  const [view, setView] = useState<View>({ state: 'loading' });
  const [shownRange, setShownRange] = useState<{ from: string; to: string } | null>(null);
  const [detail, setDetail] = useState<{ category: string; bucket: string; events: OutboundEvent[] } | null>(null);
  const cache = useRef(new Map<string, Loaded>());
  const seq = useRef(0);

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
      const r = await getOutboundSummary(range);
      if (my !== seq.current) return;
      if (r.ok) {
        const data = { summary: r.summary, failed: r.failed };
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

  // 열릴 때 이번 달 1번(자동 새로 고침 없음)
  useEffect(() => {
    void load(rangeOf('month'), false);
  }, [load]);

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

  return (
    <div className="panel ah-out">
      <div className="ah-out-head">
        <h2 className="ah-out-title">📦 나간 기기 집계</h2>
        <button type="button" className="btn btn-ghost" onClick={refresh} disabled={loading || !shownRange}>
          {loading ? '읽는 중…' : '🔄 다시 읽기'}
        </button>
      </div>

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
        <div className="ah-range">
          {shownRange.from === shownRange.to ? shownRange.from : `${shownRange.from} ~ ${shownRange.to}`}
        </div>
      )}

      {data && data.failed.length > 0 && (
        <InventoryReadWarning failed={data.failed} consequence="구분·사양이 비어 보이는 기기가 있을 수 있어요." />
      )}

      {view.state === 'error' && (
        <div className="ct-band bad" role="alert">
          <span>⚠️ 집계를 못 읽었어요. {view.message}</span>
          <button type="button" className="btn" onClick={refresh}>
            다시 시도
          </button>
        </div>
      )}

      {loading && <div className="ah-loading">나간 기기를 세는 중이에요…</div>}

      {data && data.summary.total === 0 && (
        <div className="empty-state">
          <div>📦</div>
          <div>이 기간에 나간 기기가 없어요.</div>
        </div>
      )}

      {data && data.summary.total > 0 && (
        <>
          <div className="ah-total">
            <strong>{data.summary.total}대</strong>
            <span className="ah-dim">
              {' '}
              (완료 보고 {data.summary.report} · 손으로 {data.summary.manual})
            </span>
          </div>
          <div className="ah-groups">
            {data.summary.groups.map((g) => (
              <section key={g.category} className="ah-group">
                <div className="ah-group-head">
                  <span>{g.category}</span>
                  <span>{g.total}대</span>
                </div>
                <ul className="ah-buckets">
                  {g.rows.map((r) => (
                    <li key={r.bucket}>
                      <span className="ah-bucket">{r.bucket || '구분 없음'}</span>
                      <button
                        type="button"
                        className="ah-count"
                        onClick={() => setDetail({ category: g.category, bucket: r.bucket, events: r.events })}
                        aria-label={`${g.category} ${r.bucket || '구분 없음'} ${r.count}대 목록 보기`}
                      >
                        {r.count}대
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}

      <div className="ah-foot">
        구글시트에서 직접 바꾼 것, IT재고에 없는 번호로 보낸 완료 보고 기기는 안 세요 — 출고 준비 리스트의 &lsquo;재고 반영 안 됨&rsquo;을 보세요.
      </div>

      {detail && (
        <div className="modal-overlay open" onClick={() => setDetail(null)}>
          <div
            className="modal ah-modal"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <h2>
              {detail.category} · {detail.bucket || '구분 없음'} ({detail.events.length}대)
            </h2>
            <div className="sub">자산번호를 누르면 그 기기의 이력으로 가요.</div>
            <table className="m-cards ah-detail">
              <thead>
                <tr>
                  <th data-m="title">자산번호</th>
                  <th data-m="badge">출처</th>
                  <th data-m="inline">날짜</th>
                  <th data-m="inline">업체</th>
                  <th data-m="full">사양</th>
                </tr>
              </thead>
              <tbody>
                {detail.events.map((ev, i) => (
                  <tr key={`${ev.assetNumber}-${ev.date}-${i}`}>
                    <td>
                      <Link className="asset-id" href={`/asset-history?q=${encodeURIComponent(ev.assetNumber)}`}>
                        {ev.assetNumber}
                      </Link>
                    </td>
                    <td>
                      <span className={`ah-src ${ev.source === 'report' ? 'rep' : 'man'}`}>
                        {ev.source === 'report' ? '보고' : '손'}
                      </span>
                    </td>
                    <td>{ev.date}</td>
                    <td>{ev.company || '-'}</td>
                    <td className="ah-spec">
                      {ev.what.specLabel ? (
                        ev.whatFrom === 'live' ? (
                          <span className="ah-dim" title="기록 당시 값이 없어 IT재고의 지금 값을 보여 줘요">
                            {ev.what.specLabel}
                            <span className="ah-live">지금 값</span>
                          </span>
                        ) : (
                          ev.what.specLabel
                        )
                      ) : (
                        '-'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
