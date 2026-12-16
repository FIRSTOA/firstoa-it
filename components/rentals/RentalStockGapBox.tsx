'use client';

import { useMemo, useState } from 'react';
import { checkRentalStockGap } from '@/app/rentals/stockGapActions';
import type { RentalGapRead } from '@/lib/inventory/rentalGapSource';
import {
  GAP_CATEGORIES,
  GAP_ISSUE_LABEL,
  GAP_LIST_MAX,
  type GapCategory,
  type GapElsewhere,
  type GapReceivingRow,
  type GapRentalLine,
  type RentalGapResult,
} from '@/lib/inventory/rentalGapRules';
import './rentalGap.css';

const n = (v: number) => v.toLocaleString('ko-KR');

function readAtText(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
  return `${parts} 기준`;
}

function LineTable({ lines, filter }: { lines: GapRentalLine[]; filter: GapCategory | '' }) {
  const shown = filter ? lines.filter((l) => l.category === filter) : lines;
  if (shown.length === 0) return <div className="rg-none">해당하는 기기가 없어요.</div>;
  return (
    <div className="rg-table-wrap">
      <table className="rg-table m-cards">
        <thead>
          <tr>
            <th data-m="title">자산번호</th>
            <th data-m="badge">품목</th>
            <th data-m="inline">거래처</th>
            <th data-m="inline">순번</th>
            <th data-m="sub">모델</th>
            <th data-m="sub">S/N</th>
            <th data-m="sub">납품일</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((l, i) => (
            <tr key={`${l.assetId}-${l.seq}-${i}`}>
              <td>{l.assetId || '-'}</td>
              <td>{l.category || '-'}</td>
              <td>{l.name || '-'}</td>
              <td>{l.seq || '-'}</td>
              <td>{l.model || '-'}</td>
              <td>{l.serial || '-'}</td>
              <td>{l.delivery || '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ElsewhereTable({ rows, filter }: { rows: GapElsewhere[]; filter: GapCategory | '' }) {
  const shown = filter ? rows.filter((r) => r.line.category === filter) : rows;
  if (shown.length === 0) return <div className="rg-none">해당하는 기기가 없어요.</div>;
  return (
    <div className="rg-table-wrap">
      <table className="rg-table m-cards">
        <thead>
          <tr>
            <th data-m="title">자산번호</th>
            <th data-m="badge">품목</th>
            <th data-m="inline">거래처</th>
            <th data-m="inline">순번</th>
            <th data-m="sub">모델</th>
            <th data-m="full">IT재고 위치</th>
            <th data-m="sub">IT재고 상태</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r, i) => (
            <tr key={`${r.line.assetId}-${i}`}>
              <td>{r.line.assetId || '-'}</td>
              <td>{r.line.category || '-'}</td>
              <td>{r.line.name || '-'}</td>
              <td>{r.line.seq || '-'}</td>
              <td>{r.line.model || '-'}</td>
              <td>{r.location || '-'}</td>
              <td>{r.status || '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ReceivingTable({ rows }: { rows: GapReceivingRow[] }) {
  return (
    <div className="rg-table-wrap">
      <table className="rg-table m-cards">
        <thead>
          <tr>
            <th data-m="inline">순번</th>
            <th data-m="title">자산번호</th>
            <th data-m="badge">품목</th>
            <th data-m="sub">모델</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.seq}</td>
              <td>{r.assetId || '-'}</td>
              <td>{r.category || '-'}</td>
              <td>{r.model || '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function RentalStockGapBox() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [read, setRead] = useState<RentalGapRead | null>(null);
  const [filter, setFilter] = useState<GapCategory | ''>('');

  async function run() {
    if (busy) return;
    setBusy(true);
    try {
      setRead(await checkRentalStockGap());
    } catch {
      setRead({ ok: false, code: 'client', message: '점검을 못 했어요. 잠시 뒤 다시 눌러 주세요.' });
    } finally {
      setBusy(false);
    }
  }

  const result: RentalGapResult | null = read && read.ok ? read.result : null;
  const issueTotal = useMemo(() => (result ? result.issues.reduce((s, g) => s + g.lines.length, 0) : 0), [result]);
  const unsureTotal = result ? result.unsureByCategory.reduce((s, g) => s + g.n, 0) : 0;
  const missingTotal = result ? GAP_CATEGORIES.reduce((s, c) => s + result.missingByCategory[c], 0) : 0;

  return (
    <div className="panel rg-box">
      <button type="button" className="rg-head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="rg-caret">{open ? '▾' : '▸'}</span>
        <span className="rg-head-text">
          <strong>📦 IT재고에 없는 임대중 기기</strong>
          <small>
            임대리스트에 임대 중인데 IT재고 시트에 줄이 없는 기기를 세어 봐요 — 보기만 하고 아무것도 바꾸지 않아요
          </small>
        </span>
      </button>

      {open && (
        <div className="rg-body">
          <div className="rg-actions">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={run}>
              {result || (read && !read.ok) ? '🔄 다시 점검' : '점검하기'}
            </button>
            {busy && <span className="rg-busy">임대리스트와 IT재고를 읽고 있어요 — 20초쯤 걸려요</span>}
            {result && !busy && <span className="rg-time">{readAtText(result.readAt)}</span>}
          </div>

          {read && !read.ok && !busy && <div className="rg-band rg-band-red">{read.message}</div>}

          {result && (
            <>
              {result.failedTabs.length > 0 && (
                <div className="rg-band rg-band-amber">
                  IT재고 {result.failedTabs.join('·')} 탭을 못 읽었어요 — 그 품목은 &apos;없음&apos;인지 알 수 없어서 숫자에서
                  뺐어요({n(unsureTotal)}대). 1분쯤 뒤 다시 점검해 주세요.
                </div>
              )}

              <div className="rg-cards">
                {GAP_CATEGORIES.map((c) => (
                  <div key={c} className={`rg-card${result.missingByCategory[c] > 0 ? ' is-hot' : ''}`}>
                    <div className="rg-card-l">{c}</div>
                    <div className="rg-card-n">{n(result.missingByCategory[c])}</div>
                  </div>
                ))}
                <div className={`rg-card${issueTotal > 0 ? ' is-warn' : ''}`}>
                  <div className="rg-card-l">확인 필요</div>
                  <div className="rg-card-n">{n(issueTotal)}</div>
                </div>
              </div>
              <div className="rg-sub">임대 중인 IT 기기 {n(result.rentedTotal)}대 가운데</div>

              <div className="chip-group rg-chips">
                {(['', ...GAP_CATEGORIES] as const).map((c) => (
                  <button
                    type="button"
                    key={c || 'all'}
                    className={`chip${filter === c ? ' active' : ''}`}
                    onClick={() => setFilter(c)}
                  >
                    {c || '전체'}
                  </button>
                ))}
              </div>

              {result.missing.length === 0 ? (
                <div className="rg-none">IT재고에 줄이 없는 임대중 기기는 없어요.</div>
              ) : (
                <LineTable lines={result.missing} filter={filter} />
              )}
              {missingTotal > result.missing.length && (
                <div className="rg-note">목록은 {n(GAP_LIST_MAX)}줄까지만 보여 줘요</div>
              )}

              {result.elsewhere.length > 0 && (
                <details className="rg-details">
                  <summary>IT재고에는 있는데 위치가 임대중이 아닌 기기 {n(result.elsewhere.length)}대</summary>
                  <div className="rg-note">
                    {result.elsewhereByLocation.map((g) => `${g.location} ${n(g.n)}`).join(' · ')}
                  </div>
                  <div className="rg-note">
                    <strong>이번에는 바꾸지 않아요</strong> — 진짜 창고에 있는 기기일 수 있어서 한 대씩 사람이 봐야 해요.
                  </div>
                  <ElsewhereTable rows={result.elsewhere} filter={filter} />
                </details>
              )}

              {result.issues.length > 0 && (
                <details className="rg-details">
                  <summary>등록 대상이 못 되는 줄 {n(issueTotal)}줄</summary>
                  <div className="rg-note">임대리스트(works) 쪽을 사람이 고쳐야 해요.</div>
                  {result.issues.map((g) => (
                    <div key={g.kind} className="rg-issue">
                      <div className="rg-issue-t">
                        {GAP_ISSUE_LABEL[g.kind]} <span>{n(g.lines.length)}줄</span>
                      </div>
                      <LineTable lines={g.lines} filter={filter} />
                    </div>
                  ))}
                </details>
              )}

              {result.receiving.failed && <div className="rg-gray">입고 대장은 못 읽었어요.</div>}
              {result.receiving.n > 0 && (
                <>
                  <div className="rg-band rg-band-amber">
                    입고 대장에 &apos;입고완료&apos; 인데 IT재고에 줄이 없는 건이 {n(result.receiving.n)}건 있어요 — 그 줄을 &apos;입고대기&apos; 로
                    되돌린 뒤 [입고완료 처리] 를 다시 눌러 주세요.
                  </div>
                  <details className="rg-details">
                    <summary>입고 대장 건 목록 {n(result.receiving.rows.length)}건</summary>
                    <ReceivingTable rows={result.receiving.rows} />
                  </details>
                </>
              )}

              {result.statusCounts.length > 0 && (
                <details className="rg-details">
                  <summary>임대여부 글자별 줄 수</summary>
                  <div className="chip-group rg-status">
                    {result.statusCounts.map((s) => (
                      <span key={s.text} className="rg-pill">
                        {s.text} {n(s.n)}
                      </span>
                    ))}
                  </div>
                </details>
              )}
            </>
          )}

          <div className="rg-foot">
            지금은 <strong>세어 보기만</strong> 합니다. IT재고에 줄을 만드는 일(등록)은 아직 없어요 — 숫자를 보고 정할 거예요.
          </div>
        </div>
      )}
    </div>
  );
}
