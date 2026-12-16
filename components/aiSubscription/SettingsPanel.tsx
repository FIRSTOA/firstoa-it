'use client';

import { useMemo, useRef, useState } from 'react';
import { setAiFx } from '@/app/ai-subscription/actions';
import { monthsEndingAt } from '@/lib/aiSubscription/aggregate';
import { formatOriginal, isValidRate } from '@/lib/aiSubscription/money';
import { AI_FX_MAX, AI_FX_MIN, AI_MAILBOX_LABEL } from '@/lib/aiSubscription/types';
import { callAction, kstFull, kstMd, monthText, typedBy } from './aiSubShared';
import type { AiSubData } from './useAiSubscription';

const BATCH_PAGE = 20;
const rateText = (n: number | null | undefined) => (n ? String(n) : '');

/** 설정 — 환율(기본 하나 + 달마다) · 올린 묶음 목록. 환율은 저장만 하고 원화는 볼 때마다 다시 계산 → 고치면 지난 달 숫자도 바로 바뀜 */
export default function SettingsPanel({ data }: { data: AiSubData }) {
  const { fx, fxRows, rows, batches, today, setFxResult } = data;
  /** 적는 중인 글 — 없으면 저장된 값을 보임 */
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState('');
  const savingRef = useRef(false);
  const [note, setNote] = useState<{ key: string; tone: 'good' | 'bad'; text: string } | null>(null);
  const [batchLimit, setBatchLimit] = useState(BATCH_PAGE);

  const months = useMemo(() => monthsEndingAt(today.slice(0, 7), 12).reverse(), [today]);
  const usdByMonth = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of rows) if (r.state !== 'void' && r.currency === 'USD') m[r.paidOn.slice(0, 7)] = (m[r.paidOn.slice(0, 7)] ?? 0) + r.total;
    return m;
  }, [rows]);

  const savedOf = (key: string) => rateText(key === 'base' ? fx.base : fx.months[key]);
  const valueOf = (key: string) => typed[key] ?? savedOf(key);
  const changed = (key: string) => valueOf(key).replace(/[,\s원]/g, '') !== savedOf(key);
  const nameOf = (key: string) => (key === 'base' ? '기본 환율' : `${monthText(key)} 환율`);

  async function save(key: string) {
    if (savingRef.current || !changed(key)) return;
    const raw = valueOf(key).replace(/[,\s원]/g, '');
    if (raw === '' && key === 'base') {
      setNote({ key, tone: 'bad', text: '기본 환율은 비울 수 없어요 — 다른 숫자로 바꿔 주세요.' });
      return;
    }
    const rate = raw === '' ? null : Number(raw);
    if (rate !== null && !isValidRate(rate)) {
      setNote({ key, tone: 'bad', text: `${AI_FX_MIN.toLocaleString('ko-KR')}~${AI_FX_MAX.toLocaleString('ko-KR')} 사이 숫자로 적어 주세요(1달러가 몇 원인지).` });
      return;
    }
    savingRef.current = true;
    setSaving(key);
    setNote(null);
    const r = await callAction(() => setAiFx({ key, rate, by: typedBy() }), '환율이 저장됐는지 알 수 없어요');
    savingRef.current = false;
    setSaving('');
    if (!r.ok) {
      setNote({ key, tone: 'bad', text: r.error });
      return;
    }
    setFxResult({ fx: r.fx, fxRows: r.fxRows });
    setTyped((t) => {
      const next = { ...t };
      delete next[key];
      return next;
    });
    setNote({ key, tone: 'good', text: rate === null ? '✓ 지웠어요 — 이 달은 기본 환율로 계산해요.' : '✓ 저장했어요 — 원화 숫자가 바로 다시 계산돼요.' });
  }

  const rateBox = (key: string, placeholder: string) => {
    const row = fxRows.find((x) => x.key === key);
    const isMonth = key !== 'base';
    return (
      <form
        key={key}
        className="ais-rate"
        onSubmit={(e) => {
          e.preventDefault();
          void save(key);
        }}
      >
        <label htmlFor={`ais-fx-${key}`}>{isMonth ? monthText(key) : '1달러 ='}</label>
        <input
          id={`ais-fx-${key}`}
          type="text"
          inputMode="decimal"
          className="nt-input"
          value={valueOf(key)}
          maxLength={10}
          disabled={saving === key}
          autoComplete="off"
          placeholder={placeholder}
          aria-label={`${nameOf(key)}(1달러가 몇 원)`}
          onChange={(e) => {
            const v = e.target.value;
            setTyped((t) => ({ ...t, [key]: v }));
            if (note?.key === key) setNote(null);
          }}
        />
        <span className="ais-won">원</span>
        <button type="submit" className={`btn ${changed(key) ? 'btn-primary' : 'btn-ghost'}`} disabled={saving !== '' || !changed(key)}>
          {saving === key ? '저장 중…' : '저장'}
        </button>
        <span className="ais-rate-info">
          {note?.key === key ? (
            <b className={note.tone === 'bad' ? 'ais-bad' : 'ais-ok'} role={note.tone === 'bad' ? 'alert' : 'status'}>
              {note.text}
            </b>
          ) : (
            [isMonth ? (usdByMonth[key] ? `달러 결제 ${formatOriginal(usdByMonth[key], 'USD')}` : '달러 결제 없음') : '', row ? `${kstMd(row.updatedAt)} ${row.setBy}`.trim() : '']
              .filter(Boolean)
              .join(' · ')
          )}
        </span>
      </form>
    );
  };

  return (
    <>
      <div className="panel ais-panel">
        <div className="pcl-head">
          <h2>환율</h2>
          <span className="pcl-hint">달러 결제를 원화로 어림잡을 때 써요. 카드 실제 원화를 적은 영수증은 환율을 안 써요.</span>
        </div>
        {fx.base === null ? <p className="nt-note tone-warn">기본 환율이 아직 없어요 — 넣기 전에는 달러 결제가 원화 합계에서 빠져요.</p> : null}
        <h3 className="ais-h3">기본 환율</h3>
        <div className="ais-rates one">{rateBox('base', '예: 1450')}</div>
        <h3 className="ais-h3">
          달마다 환율 <small>비워 두면 기본 환율로 계산해요. 카드 명세서가 나온 달만 넣어도 돼요.</small>
        </h3>
        <div className="ais-rates">{months.map((m) => rateBox(m, fx.base === null ? '비어 있음' : `기본 ${fx.base}`))}</div>
      </div>

      <div className="panel ais-panel">
        <div className="pcl-head">
          <h2>올린 묶음</h2>
          <span className="pcl-hint">언제 누가 어디까지 모았는지예요. 붙여 넣은 글 원문은 남기지 않아요.</span>
        </div>
        {batches.length === 0 ? (
          <p className="pcl-empty">아직 올린 묶음이 없어요.</p>
        ) : (
          <>
            <table className="m-cards ais-table ais-batches">
              <thead>
                <tr>
                  <th data-m="title">올린 때</th>
                  <th data-m="inline">올린 사람</th>
                  <th data-m="inline">메일함</th>
                  <th data-m="full" className="ais-w-period">
                    기간
                  </th>
                  <th className="ais-n ais-w-cnt">새로</th>
                  <th className="ais-n ais-w-cnt">고침</th>
                  <th data-m="badge" className="ais-w-batchstate">
                    상태
                  </th>
                </tr>
              </thead>
              <tbody>
                {batches.slice(0, batchLimit).map((b) => (
                  <tr key={b.id}>
                    <td className="ais-num">{kstFull(b.uploadedAt)}</td>
                    <td>{b.uploadedBy || '-'}</td>
                    <td>{b.mailboxes.length > 0 ? b.mailboxes.map((m) => AI_MAILBOX_LABEL[m]).join(' · ') : '모름'}</td>
                    <td className="ais-num">{b.periodFrom || b.periodTo ? `${b.periodFrom ?? '?'} ~ ${b.periodTo ?? '?'}` : '적혀 있지 않음'}</td>
                    <td className="ais-n">{b.counts.inserted}건</td>
                    <td className="ais-n">{b.counts.updated}건</td>
                    <td>
                      {b.counts.incomplete === 1 ? (
                        <span className="badge ais-badge tone-warn" title="어사이드가 끝까지 못 했거나 저장이 중간에 멈춘 묶음 — 모은 것으로 안 세요">
                          ⚠ 끝까지 못 함
                        </span>
                      ) : (
                        <span className="badge ais-badge tone-good">모음</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {batches.some((b) => b.counts.incomplete === 1) ? (
              <p className="ais-help">&lsquo;끝까지 못 함&rsquo;은 어사이드가 일을 다 못 했거나 저장이 중간에 멈춘 묶음이에요. 모은 것으로 세지 않으니 같은 기간을 한 번 더 넣어 주세요.</p>
            ) : null}
            {batches.length > batchLimit ? (
              <button type="button" className="btn btn-ghost ais-more" onClick={() => setBatchLimit((n) => n + BATCH_PAGE)}>
                더 보기 (남은 {batches.length - batchLimit}건)
              </button>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}
