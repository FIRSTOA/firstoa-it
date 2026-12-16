'use client';

import { useMemo, useRef, useState } from 'react';
import { restoreAiReceipt } from '@/app/ai-subscription/actions';
import { dashboardFrom, sumRows } from '@/lib/aiSubscription/aggregate';
import { AI_AUTO_BY } from '@/lib/aiSubscription/autoConfig';
import { formatOriginal, wonText } from '@/lib/aiSubscription/money';
import { AI_CHECK_REASON_TEXT, AI_MAILBOX_LABEL, type AiReceiptRow } from '@/lib/aiSubscription/types';
import { AI_KINDS, AI_VENDOR_OPTIONS, effectiveKind, vendorName } from '@/lib/aiSubscription/vendors';
import MobileFilterRows from '@/components/MobileFilterRows';
import { callAction, monthText, noWonText, STATE_LABEL, sumText, typedBy, type ReceiptFilter } from './aiSubShared';
import ReceiptEditDialog from './ReceiptEditDialog';
import ReceiptVoidDialog from './ReceiptVoidDialog';
import type { AiSubData } from './useAiSubscription';

const PAGE = 100;
/** 사전에 없는 서비스 묶음 칩 */
const UNKNOWN = '?';
const STATE_TONE = { ok: 'good', check: 'warn', void: 'muted' } as const;

const vendorOf = (r: AiReceiptRow) => r.vendorKey || UNKNOWN;

function searchText(r: AiReceiptRow): string {
  return [
    vendorName(r.vendorKey, r.vendorText), r.vendorText, r.product, r.subject, r.fromDomain, r.receiptNo, r.note, r.cardLast4, r.voidReason, r.paidOn,
    String(r.total), formatOriginal(r.total, r.currency),
  ]
    .join(' ')
    .toLowerCase();
}

type Dialog = { kind: 'add' } | { kind: 'edit' | 'void'; row: AiReceiptRow };

/** 영수증 목록(최근 24개월) — 고치기·숫자에서 빼기·되살리기·직접 넣기. 거르기는 화면에서만(서버를 다시 부르지 않음) */
export default function ReceiptList({ data, filter, onFilter }: { data: AiSubData; filter: ReceiptFilter; onFilter: (f: ReceiptFilter) => void }) {
  const { rows, fx, today, reload, refreshing, replaceRow, addRow } = data;
  const [limit, setLimit] = useState(PAGE);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [note, setNote] = useState<{ tone: 'good' | 'bad'; text: string; reload?: boolean } | null>(null);
  const [restoring, setRestoring] = useState('');
  const restoringRef = useRef(false);

  const set = (patch: Partial<ReceiptFilter>) => {
    setLimit(PAGE);
    onFilter({ ...filter, ...patch });
  };

  const counts = useMemo(
    () => ({
      check: rows.filter((r) => r.state === 'check').length,
      void: rows.filter((r) => r.state === 'void').length,
      auto: rows.filter((r) => r.createdBy === AI_AUTO_BY).length,
    }),
    [rows],
  );
  const vendors = useMemo(() => {
    const have = new Set(rows.map(vendorOf));
    const known = AI_VENDOR_OPTIONS.filter((v) => have.has(v.key));
    return have.has(UNKNOWN) ? [...known, { key: UNKNOWN, name: '모르는 서비스' }] : known;
  }, [rows]);
  const months = useMemo(() => [...new Set(rows.map((r) => r.paidOn.slice(0, 7)))].sort().reverse(), [rows]);

  const list = useMemo(() => {
    const words = filter.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter((r) => {
      if (filter.view !== 'all' && r.state !== filter.view) return false;
      if (filter.vendor !== 'all' && vendorOf(r) !== filter.vendor) return false;
      if (filter.month !== 'all' && !r.paidOn.startsWith(filter.month)) return false;
      if (filter.auto && r.createdBy !== AI_AUTO_BY) return false;
      if (words.length === 0) return true;
      const t = searchText(r);
      return words.every((w) => t.includes(w));
    });
  }, [rows, filter]);
  const sum = useMemo(() => sumRows(list, fx), [list, fx]);

  async function restore(r: AiReceiptRow) {
    if (restoringRef.current) return;
    restoringRef.current = true;
    setRestoring(r.id);
    setNote(null);
    const res = await callAction(() => restoreAiReceipt({ id: r.id, expectedUpdatedAt: r.updatedAt, by: typedBy() }), '되살렸는지 알 수 없어요');
    restoringRef.current = false;
    setRestoring('');
    if (!res.ok) {
      setNote({ tone: 'bad', text: res.error, reload: true });
      return;
    }
    replaceRow(res.row);
    setNote({ tone: 'good', text: '되살렸어요 — 다시 숫자에 들어가요.' });
  }

  const filtered = filter.view !== 'all' || filter.vendor !== 'all' || filter.month !== 'all' || filter.query.trim() !== '' || filter.auto;

  return (
    <>
      <div className="panel ais-panel">
        <div className="ais-listtop">
          <input
            type="search"
            className="nt-input"
            value={filter.query}
            onChange={(e) => set({ query: e.target.value })}
            placeholder="서비스 · 상품 · 메일 제목 · 영수증 번호 · 금액으로 찾기"
            aria-label="영수증 찾기"
          />
          <select className="nt-input ais-monthpick" value={filter.month} onChange={(e) => set({ month: e.target.value })} aria-label="결제한 달">
            <option value="all">모든 달</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {monthText(m)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setNote(null);
              setDialog({ kind: 'add' });
            }}
          >
            + 직접 넣기
          </button>
        </div>
        <MobileFilterRows>
          <div className="filter-row">
            <span className="filter-label">상태</span>
            <div className="chip-group">
              <button type="button" className={`chip${filter.view === 'all' ? ' active' : ''}`} aria-pressed={filter.view === 'all'} onClick={() => set({ view: 'all' })}>
                전체
              </button>
              <button type="button" className={`chip${filter.view === 'check' ? ' active' : ''}`} aria-pressed={filter.view === 'check'} onClick={() => set({ view: 'check' })}>
                확인 필요 {counts.check}
              </button>
              <button type="button" className={`chip${filter.view === 'void' ? ' active' : ''}`} aria-pressed={filter.view === 'void'} onClick={() => set({ view: 'void' })}>
                뺀 것 {counts.void}
              </button>
              {counts.auto > 0 || filter.auto ? (
                <button type="button" className={`chip${filter.auto ? ' active' : ''}`} aria-pressed={filter.auto} onClick={() => set({ auto: !filter.auto })} title="어사이드가 매일 자동으로 넣은 영수증만 보기">
                  자동으로 들어온 것 {counts.auto}
                </button>
              ) : null}
            </div>
          </div>
          <div className="filter-row">
            <span className="filter-label">서비스</span>
            <div className="chip-group">
              <button type="button" className={`chip${filter.vendor === 'all' ? ' active' : ''}`} aria-pressed={filter.vendor === 'all'} onClick={() => set({ vendor: 'all' })}>
                전체
              </button>
              {vendors.map((v) => (
                <button key={v.key} type="button" className={`chip${filter.vendor === v.key ? ' active' : ''}`} aria-pressed={filter.vendor === v.key} onClick={() => set({ vendor: v.key })}>
                  {v.name}
                </button>
              ))}
            </div>
          </div>
        </MobileFilterRows>
      </div>

      {note ? (
        <div className={`ct-band ${note.tone}`} role={note.tone === 'bad' ? 'alert' : 'status'}>
          <span>{note.text}</span>
          {note.reload ? (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={refreshing}
              onClick={() => {
                setNote(null);
                void reload();
              }}
            >
              🔄 다시 읽기
            </button>
          ) : null}
        </div>
      ) : null}

      <p className="ais-listsum">
        <b>{list.length}건</b>
        {filter.view === 'void' ? (
          <span>숫자에서 뺀 영수증이에요 — 합계에 안 들어가요</span>
        ) : (
          <span>
            합계 <b className="ais-num">{sumText(sum)}</b>
            {noWonText(sum) ? <span className="ais-lost"> · {noWonText(sum)}</span> : null}
            {list.length > sum.count ? ` · 뺀 것 ${list.length - sum.count}건은 안 셈` : ''}
          </span>
        )}
        <span className="ais-dim">최근 24개월({monthText(dashboardFrom(today).slice(0, 7))}부터) 결제만 보여요</span>
      </p>

      {list.length === 0 ? (
        <div className="panel">
          <div className="empty-state">
            <div aria-hidden="true">🧾</div>
            <div>{!filtered ? '아직 넣은 영수증이 없어요 — 영수증 넣기 탭에서 시작해 주세요' : filter.view === 'check' && counts.check === 0 ? '확인할 영수증이 없어요' : '찾는 영수증이 없어요'}</div>
          </div>
        </div>
      ) : (
        <div className="panel ais-panel">
          <div className="ais-tablewrap">
          <table className="m-cards ais-table ais-list">
            <thead>
              <tr>
                <th data-m="inline" className="ais-w-day">
                  결제일
                </th>
                <th data-m="title">서비스 · 상품</th>
                <th data-m="badge" className="ais-n ais-w-money">
                  금액
                </th>
                <th className="ais-n ais-w-seat">좌석</th>
                <th data-m="full nolabel" className="ais-w-mail">
                  메일
                </th>
                <th data-m="inline" className="ais-w-state">
                  상태
                </th>
                <th data-m="actions" className="ais-w-act">
                  <span className="ais-sr">관리</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.slice(0, limit).map((r) => {
                const off = r.state === 'void';
                const name = vendorName(r.vendorKey, r.vendorText);
                return (
                  <tr key={r.id} className={off ? 'is-off' : undefined}>
                    <td className="ais-num">{r.paidOn}</td>
                    <td>
                      <span className="ais-svcname">{name}</span> <span className="ais-kind">{AI_KINDS[effectiveKind(r)].short}</span>
                      {r.product ? <span className="ais-sub">{r.product}</span> : null}
                      {r.state === 'check'
                        ? r.checkReasons.map((x) => (
                            <span key={x} className="ais-sub ais-lost">
                              ⚠ {AI_CHECK_REASON_TEXT[x] ?? x}
                            </span>
                          ))
                        : null}
                      {r.note ? <span className="ais-sub">메모: {r.note}</span> : null}
                    </td>
                    <td className="ais-n">
                      <span className="ais-num ais-total">{formatOriginal(r.total, r.currency)}</span>
                      {r.currency !== 'KRW' || (r.krwActual !== null && r.krwActual > 0) ? <span className="ais-sub">{wonText(r, fx)}</span> : null}
                    </td>
                    <td className="ais-n">{r.seats === null ? '-' : `${r.seats}명`}</td>
                    <td>
                      <span className="ais-sub">
                        {[
                          r.source === 'manual' ? `직접 넣음${r.createdBy ? `(${r.createdBy})` : ''}` : '',
                          r.mailbox ? AI_MAILBOX_LABEL[r.mailbox] : '',
                          r.mailDate ? `${r.mailDate.slice(5)} 메일` : '',
                          r.fromDomain,
                        ]
                          .filter(Boolean)
                          .join(' · ') || '메일 정보 없음'}
                      </span>
                      {r.subject ? (
                        <span className="ais-subject" title={r.subject}>
                          {r.subject}
                        </span>
                      ) : null}
                    </td>
                    <td>
                      <span className={`badge ais-badge tone-${STATE_TONE[r.state]}`}>{STATE_LABEL[r.state]}</span>
                      {off && r.voidReason ? <span className="ais-sub">{r.voidReason}</span> : null}
                    </td>
                    <td>
                      <div className="ais-rowacts">
                        {off ? (
                          <button type="button" className="btn btn-ghost" disabled={restoring !== ''} onClick={() => void restore(r)} aria-label={`${name} ${r.paidOn} 되살리기`}>
                            {restoring === r.id ? '되살리는 중…' : '↩ 되살리기'}
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              className={`btn ${r.state === 'check' ? 'btn-primary' : 'btn-ghost'}`}
                              onClick={() => {
                                setNote(null);
                                setDialog({ kind: 'edit', row: r });
                              }}
                              aria-label={`${name} ${r.paidOn} ${r.state === 'check' ? '확인하기' : '고치기'}`}
                            >
                              {r.state === 'check' ? '확인하기' : '고치기'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost"
                              onClick={() => {
                                setNote(null);
                                setDialog({ kind: 'void', row: r });
                              }}
                              aria-label={`${name} ${r.paidOn} 숫자에서 빼기`}
                            >
                              숫자에서 빼기
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          {list.length > limit ? (
            <button type="button" className="btn btn-ghost ais-more" onClick={() => setLimit((n) => n + PAGE)}>
              {Math.min(PAGE, list.length - limit)}건 더 보기 (남은 {list.length - limit}건)
            </button>
          ) : null}
        </div>
      )}

      {dialog?.kind === 'add' || dialog?.kind === 'edit' ? (
        <ReceiptEditDialog
          row={dialog.kind === 'edit' ? dialog.row : null}
          fx={fx}
          today={today}
          onClose={() => setDialog(null)}
          onReload={() => {
            setDialog(null);
            void reload();
          }}
          onSaved={(saved) => {
            const wasCheck = dialog.kind === 'edit' && dialog.row.state === 'check';
            if (dialog.kind === 'add') addRow(saved);
            else replaceRow(saved);
            setDialog(null);
            setNote({ tone: 'good', text: dialog.kind === 'add' ? '영수증을 넣었어요.' : wasCheck ? '확인했어요 — 이제 정상으로 표시돼요.' : '고쳤어요.' });
          }}
        />
      ) : null}
      {dialog?.kind === 'void' ? (
        <ReceiptVoidDialog
          row={dialog.row}
          fx={fx}
          onClose={() => setDialog(null)}
          onReload={() => {
            setDialog(null);
            void reload();
          }}
          onSaved={(saved) => {
            replaceRow(saved);
            setDialog(null);
            setNote({ tone: 'good', text: '숫자에서 뺐어요 — 지운 것은 아니라서 [뺀 것]에서 언제든 되살릴 수 있어요.' });
          }}
        />
      ) : null}
    </>
  );
}
