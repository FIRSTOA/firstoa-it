'use client';

import { useMemo, useState } from 'react';
import { formatOriginal, wonText } from '@/lib/aiSubscription/money';
import {
  AI_CHECK_REASON_TEXT,
  AI_FIELD_LABEL,
  AI_MAILBOX_LABEL,
  AI_PARSE_WARNING_TEXT,
  AI_SKIP_REASON_TEXT,
  AI_UNREADABLE_TEXT,
  AI_VERDICT_LABEL,
  type AiFieldChange,
  type AiFx,
  type AiPreview,
  type AiPreviewRow,
  type AiSimilar,
  type AiVerdict,
} from '@/lib/aiSubscription/types';
import { vendorName } from '@/lib/aiSubscription/vendors';
import { kstMd } from './aiSubShared';

/** 손볼 것부터 — 같음은 맨 아래(처음엔 접음) */
const ORDER: readonly AiVerdict[] = ['check', 'changed', 'new', 'unreadable', 'same'];
const TONE: Record<AiVerdict, string> = { new: 'good', same: 'muted', changed: 'info', check: 'warn', unreadable: 'bad' };

function changeValue(c: AiFieldChange, v: string | number | null, currency: string): string {
  if (v === null || v === '') return '(비어 있음)';
  if (typeof v === 'number' && (c.field === 'total' || c.field === 'subtotal' || c.field === 'tax')) return formatOriginal(v, currency);
  return String(v);
}

function similarText(s: AiSimilar): string {
  const where = s.id === null ? `이 글의 ${s.index}번째 줄` : '이미 있는 영수증';
  return `${s.paidOn.slice(5)} ${formatOriginal(s.total, s.currency)} · ${vendorName(s.vendorKey, s.vendorText)} (${where}${s.by === 'receipt_no' ? ', 영수증 번호가 같아요' : ''})`;
}

function Reasons({ row }: { row: AiPreviewRow }) {
  const currency = row.receipt?.currency ?? '';
  // 통화 자체가 바뀐 줄이면 앞 금액은 앞 통화로 적음
  const was = row.changes.find((c) => c.field === 'currency')?.before;
  const currencyBefore = typeof was === 'string' ? was : currency;
  return (
    <div className="ais-reasons">
      {row.unreadable ? <div>{AI_UNREADABLE_TEXT[row.unreadable]} — 저장할 수 없어요. 필요하면 영수증 탭의 [+ 직접 넣기]로 넣어 주세요.</div> : null}
      {row.reasons.map((x) => (
        <div key={x}>{AI_CHECK_REASON_TEXT[x]}</div>
      ))}
      {row.similar.map((s, i) => (
        <div key={i} className="ais-similar">
          같은 건일 수 있어요 — {similarText(s)}
        </div>
      ))}
      {row.verdict === 'same' ? (
        <div className="ais-sub">
          {row.sameIn === 'batch' ? '이 글 안에 같은 영수증이 또 있어요' : row.existing?.state === 'void' ? '숫자에서 뺀 영수증이에요(되살리지 않아요)' : '이미 저장돼 있어요'}
        </div>
      ) : null}
      {row.changes.map((c) => (
        <div key={c.field} className={`ais-change${c.locked ? ' is-locked' : ''}`}>
          <b>{AI_FIELD_LABEL[c.field]}</b> {changeValue(c, c.before, currencyBefore)} → {changeValue(c, c.after, currency)}
          {c.locked ? <span className="ais-sub">사람이 고친 칸이라 그대로 둬요</span> : null}
        </div>
      ))}
    </div>
  );
}

/**
 * ③ 미리보기 — 서버가 판정한 것을 보여 주기만. 고른 것(picks)은 부모가 들고 있음.
 * locked = 저장 중이거나 글이 바뀌어 낡은 미리보기(고르지 못하게).
 */
export default function ImportPreview({
  preview,
  picks,
  locked,
  fx,
  onPicks,
}: {
  preview: AiPreview;
  picks: ReadonlySet<string>;
  locked: boolean;
  fx: AiFx;
  onPicks: (next: Set<string>) => void;
}) {
  const [showSame, setShowSame] = useState(false);
  const rows = useMemo(() => [...preview.rows].sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict) || a.index - b.index), [preview.rows]);
  const c = preview.counts;
  const shown = showSame ? rows : rows.filter((r) => r.verdict !== 'same');
  const pickable = rows.filter((r) => r.pickable);

  const toggle = (key: string) => {
    const next = new Set(picks);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onPicks(next);
  };

  return (
    <>
      <p className="ais-importinfo">
        {preview.mailboxes.length > 0 ? preview.mailboxes.map((m) => AI_MAILBOX_LABEL[m]).join(' · ') : '메일함 모름'}
        {preview.period.from || preview.period.to ? ` · ${preview.period.from ?? '?'} ~ ${preview.period.to ?? '?'}` : ' · 기간 모름'}
      </p>
      <div className="ais-counts">
        {(['new', 'changed', 'check', 'same', 'unreadable'] as const).map((v) => (
          <span key={v} className={`ais-count tone-${c[v] > 0 ? TONE[v] : 'zero'}`}>
            {AI_VERDICT_LABEL[v]} <b>{c[v]}</b>
          </span>
        ))}
        <span
          className={`ais-count tone-${c.skipped > 0 ? 'muted' : 'zero'}`}
          title={preview.skipped.map((s) => `${AI_SKIP_REASON_TEXT[s.reason]} ${s.count}`).join(' · ') || undefined}
        >
          영수증 아님 <b>{c.skipped}</b>
        </span>
      </div>
      {preview.skipped.length > 0 ? (
        <p className="ais-help">영수증이 아니라서 넘긴 메일: {preview.skipped.map((s) => `${AI_SKIP_REASON_TEXT[s.reason]} ${s.count}건`).join(' · ')}</p>
      ) : null}

      {preview.warnings.map((w) => (
        <p key={w} className="nt-note tone-warn">
          {AI_PARSE_WARNING_TEXT[w]}
        </p>
      ))}
      {preview.alreadyUploaded ? (
        <p className="nt-note">
          전에 올린 묶음과 내용이 같아요 — {[kstMd(preview.alreadyUploaded.at), preview.alreadyUploaded.by].filter(Boolean).join(' ')}. 같은 영수증은 두 번 들어가지 않아요.
        </p>
      ) : null}

      {pickable.length > 0 ? (
        <div className="ais-pickbar">
          <span>
            <b>{picks.size}</b> / {pickable.length}건 고름
          </span>
          <button type="button" className="btn btn-ghost" disabled={locked} onClick={() => onPicks(new Set(pickable.map((r) => r.key)))}>
            전부 고르기
          </button>
          <button type="button" className="btn btn-ghost" disabled={locked || picks.size === 0} onClick={() => onPicks(new Set())}>
            풀기
          </button>
          <button type="button" className="btn btn-ghost" disabled={locked} onClick={() => onPicks(new Set(pickable.filter((r) => r.defaultPick).map((r) => r.key)))}>
            처음대로
          </button>
        </div>
      ) : (
        <p className="ais-help">새로 넣거나 고칠 영수증이 없어요.</p>
      )}

      {shown.length > 0 ? (
        <div className="ais-tablewrap">
          <table className="m-cards ais-table ais-preview">
            <thead>
              <tr>
                <th data-m="check" data-label="고르기" className="ais-w-pick">
                  <span className="ais-sr">고르기</span>
                </th>
                <th data-m="title" className="ais-w-vendor">
                  서비스
                </th>
                <th data-m="inline" className="ais-w-product">
                  상품
                </th>
                <th data-m="inline" className="ais-w-day">
                  결제일
                </th>
                <th className="ais-n ais-w-money">금액</th>
                <th className="ais-n ais-w-seat">좌석</th>
                <th className="ais-w-mailbox">메일함</th>
                <th data-m="badge" className="ais-w-state">
                  판정
                </th>
                <th data-m="full nolabel">이유 · 바뀐 칸</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const x = r.receipt;
                const on = picks.has(r.key);
                return (
                  <tr key={r.index} className={r.pickable && !on ? 'is-unpicked' : undefined}>
                    <td>
                      {r.pickable ? (
                        <label className="ais-pick">
                          <input
                            type="checkbox"
                            checked={on}
                            disabled={locked}
                            onChange={() => toggle(r.key)}
                            aria-label={`${r.index}번째 줄 ${x ? `${vendorName(x.vendorKey, x.vendorText)} ${x.paidOn}` : ''} 저장하기`}
                          />
                        </label>
                      ) : null}
                    </td>
                    <td title={x?.subject || undefined}>{x ? vendorName(x.vendorKey, x.vendorText) : r.hint || `${r.index}번째 줄`}</td>
                    <td>
                      {x?.product ? (
                        <span className="ais-subject" title={x.product}>
                          {x.product}
                        </span>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="ais-num">{x?.paidOn ?? '-'}</td>
                    <td className="ais-n">
                      {x ? (
                        <>
                          <span className="ais-num">{formatOriginal(x.total, x.currency)}</span>
                          {x.currency === 'KRW' ? null : (
                            <span className="ais-sub">{wonText({ paidOn: x.paidOn, currency: x.currency, total: x.total, krwActual: null }, fx)}</span>
                          )}
                        </>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="ais-n">{x && x.seats !== null ? `${x.seats}명` : '-'}</td>
                    <td>{x?.mailbox ? AI_MAILBOX_LABEL[x.mailbox] : '-'}</td>
                    <td>
                      <span className={`badge ais-badge tone-${TONE[r.verdict]}`}>{AI_VERDICT_LABEL[r.verdict]}</span>
                    </td>
                    <td>
                      <Reasons row={r} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      {c.same > 0 ? (
        <button type="button" className="btn btn-ghost ais-more" aria-expanded={showSame} onClick={() => setShowSame((v) => !v)}>
          {showSame ? '같은 영수증 접기 ▴' : `이미 있는 같은 영수증 ${c.same}건 보기 ▾`}
        </button>
      ) : null}
    </>
  );
}
