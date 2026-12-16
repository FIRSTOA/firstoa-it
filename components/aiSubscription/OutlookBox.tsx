'use client';

import { useMemo, useRef, useState } from 'react';
import { rewriteAiOutlook } from '@/app/ai-subscription/outlookActions';
import { buildForecast, dataThroughOf } from '@/lib/aiSubscription/forecast';
import { formatWon } from '@/lib/aiSubscription/money';
import { AI_OUTLOOK_MAX_TRIES, AI_OUTLOOK_NEXT_FROM_DAY } from '@/lib/aiSubscription/outlookConfig';
import { aboutWon, buildOutlookFacts, rangeWon, ruleOutlookText } from '@/lib/aiSubscription/outlookText';
import { AI_EXPECTED_STATUS_TEXT, AI_LEAN_TEXT, type AiDirection, type AiForecast, type AiOutlookRow } from '@/lib/aiSubscription/outlookTypes';
import { callAction, kstFull, mdText, monthText, noWonText } from './aiSubShared';
import OutlookMoves from './OutlookMoves';
import type { AiAutoData } from './useAiAuto';
import type { AiSubData } from './useAiSubscription';

const DIR_MARK: Record<AiDirection, { mark: string; text: string; cls: string }> = {
  up: { mark: '▲', text: '늘어요', cls: 'is-up' },
  down: { mark: '▼', text: '줄어요', cls: 'is-down' },
  same: { mark: '＝', text: '비슷해요', cls: 'is-same' },
};

/** 'YYYY-MM-DD HH:MM' → '12월 16일 10시' */
function basisText(iso: string): string {
  const full = kstFull(iso);
  return full === '-' ? '' : `${mdText(full.slice(0, 10))} ${Number(full.slice(11, 13))}시`;
}

function Fig({ title, month, mid, range, paid, few, big }: { title: string; month: string; mid: number; range: string; paid?: number; few: boolean; big: boolean }) {
  return (
    <div className={`ais-fig${big ? ' is-big' : ''}`}>
      <div className="ais-fig-title">
        {title} <small>{monthText(month)}</small>
      </div>
      <div className="ais-fig-mid ais-num">{aboutWon(mid)}</div>
      <div className="ais-fig-range">
        {range} 사이{few ? <span className="ais-lost"> · 자료가 적어요</span> : null}
      </div>
      {paid !== undefined ? <div className="ais-fig-paid">이미 낸 돈 {paid === 0 ? '0원' : aboutWon(paid)}</div> : null}
    </div>
  );
}

/**
 * 대시보드 맨 위 — 이번 달 예상(+범위)·지난달과 차이·설명·AI 의견. 숫자는 영수증으로 **화면에서 바로 계산**(forecast.buildForecast 순수 함수, 서버 호출 없음).
 * 설명 글만 저장된 것(이번 달 것)을 쓰고, 없거나 못 읽으면 틀 문장. 25일부터 다음 달 예상을 같은 크기로.
 */
export default function OutlookBox({ data, auto }: { data: AiSubData; auto: AiAutoData }) {
  const { rows, fx, today, batches } = data;
  const forecast: AiForecast = useMemo(
    () => buildForecast({ rows, fx, today, dataThrough: dataThroughOf(batches, today) }),
    [rows, fx, today, batches],
  );
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [note, setNote] = useState<{ tone: 'good' | 'warn' | 'bad'; text: string } | null>(null);

  const saved: AiOutlookRow | null = auto.latest && auto.latest.month === forecast.month ? auto.latest : null;
  const facts = useMemo(() => buildOutlookFacts(forecast), [forecast]);
  const text = saved ? saved.text : ruleOutlookText(facts);
  const stale = saved !== null && Math.abs(saved.mid - forecast.mid) > Math.max(saved.mid, 1) * 0.05;
  const nextBig = Number(forecast.today.slice(8, 10)) >= AI_OUTLOOK_NEXT_FROM_DAY;
  const lean = saved && saved.textSource === 'ai' ? saved.lean : null;

  async function rewrite() {
    if (busyRef.current || !auto.canRewrite) return;
    if (!window.confirm('AI 에게 설명을 다시 쓰게 할까요?\n40초쯤 걸려요. 하루에 2번까지만 할 수 있어요.')) return;
    busyRef.current = true;
    setBusy(true);
    setNote(null);
    const r = await callAction(() => rewriteAiOutlook(), '다시 썼는지 알 수 없어요');
    busyRef.current = false;
    setBusy(false);
    if (!r.ok) {
      setNote({ tone: 'bad', text: r.error });
      return;
    }
    auto.setLatest(r.row, r.row.tries < AI_OUTLOOK_MAX_TRIES);
    setNote(r.fellBack ? { tone: 'warn', text: '이번엔 AI 글을 못 써서 정해진 문장이에요.' } : { tone: 'good', text: '✓ 설명을 새로 썼어요.' });
  }

  // ── 숫자를 낼 수 없을 때 ──
  if (forecast.blocked) {
    return (
      <section className="panel ais-panel ais-outlook" aria-labelledby="ais-outlook-h">
        <div className="pcl-head">
          <h2 id="ais-outlook-h">이번 달 예상</h2>
        </div>
        <p className="ais-help">
          {forecast.blocked === 'no_fx'
            ? '달러 환율을 못 읽어서 예상 금액을 만들지 못했어요 — [다시 읽기]를 누르거나 설정에서 환율을 정해 주세요.'
            : '아직 결제 기록이 없어서 예상을 만들지 못했어요.'}
        </p>
      </section>
    );
  }

  const dir = forecast.hasPrev ? DIR_MARK[forecast.direction] : null;
  const noWon = noWonText({ noWonCount: forecast.noWonCount });
  const expected = forecast.expected;

  return (
    <section className="panel ais-panel ais-outlook" aria-labelledby="ais-outlook-h">
      <div className="pcl-head">
        <h2 id="ais-outlook-h">이번 달 예상</h2>
        <span className="pcl-hint">영수증으로 계산한 어림값이에요. 새 결제가 들어오면 바뀌어요.</span>
      </div>

      <div className={`ais-figs${nextBig ? ' has-next' : ''}`}>
        <Fig title="이번 달 예상" month={forecast.month} mid={forecast.mid} range={rangeWon(forecast.low, forecast.high)} paid={forecast.paid} few={forecast.few} big />
        {nextBig ? <Fig title="다음 달 예상" month={forecast.nextMonth} mid={forecast.nextMid} range={rangeWon(forecast.nextLow, forecast.nextHigh)} few={forecast.nextFew} big /> : null}
      </div>

      {dir ? (
        <p className={`ais-outdir ${dir.cls}`} role="status">
          <b>
            <span aria-hidden="true">{dir.mark}</span> 지난달보다 {dir.text}
          </b>
          <span>
            {' '}
            · 지난달 실제 {aboutWon(forecast.prevActual)}
            {forecast.direction === 'same' ? '' : ` · 차이 ${aboutWon(Math.abs(forecast.diff))}`}
          </span>
        </p>
      ) : (
        <p className="ais-help">지난달 결제 기록이 없어서 지난달과 견주지 않아요.</p>
      )}
      {forecast.dataThrough < today ? <p className="ais-help ais-lost">{mdText(forecast.dataThrough)}까지 모은 자료예요 — 그 뒤 결제는 아직 안 들어와 있어요.</p> : null}
      {noWon ? <p className="ais-help ais-lost">{noWon}</p> : null}

      <div className="ais-outtext">
        {auto.loading && !saved ? (
          <p className="ais-dim" role="status">
            설명을 읽는 중이에요…
          </p>
        ) : (
          <>
            <p className="ais-out-head">{text.headline}</p>
            {text.why.length > 0 ? (
              <ul>
                {text.why.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            ) : null}
            {!nextBig && text.next ? <p className="ais-out-next">{text.next}</p> : null}
            {lean ? (
              <p className="ais-out-ai">
                <span className="badge ais-badge tone-info">AI 의견</span> {AI_LEAN_TEXT[lean]}
                {saved?.text.leanWhy ? ` — ${saved.text.leanWhy}` : ''}
              </p>
            ) : null}
          </>
        )}
      </div>

      <div className="ais-outmeta">
        {saved ? (
          <span className={stale ? 'ais-stale' : 'ais-dim'}>
            {stale ? `⚠ 글은 ${basisText(saved.updatedAt)} 기준이에요 — 그 뒤 숫자가 달라졌어요` : `글은 ${basisText(saved.updatedAt)} 기준이에요`}
            {saved.textSource === 'rule' ? ' · 정해진 문장' : ' · AI 가 쓴 글'}
          </span>
        ) : auto.outlookNoTable ? (
          <span className="ais-dim">설명을 저장하는 표가 아직 없어서 정해진 문장으로 보여 줘요(순서표 54번).</span>
        ) : (
          <span className="ais-dim">오늘 쓴 설명이 아직 없어서 정해진 문장으로 보여 줘요.</span>
        )}
        <button type="button" className="btn btn-ghost" disabled={busy || !auto.canRewrite} onClick={() => void rewrite()} title="AI 에게 설명을 다시 쓰게 해요(하루 2번까지)">
          {busy ? '쓰는 중… (40초쯤 걸려요)' : '✍️ 설명 다시 쓰기'}
        </button>
      </div>
      {note ? (
        <p className={note.tone === 'bad' ? 'ais-bad' : note.tone === 'warn' ? 'ais-lost' : 'ais-ok'} role={note.tone === 'bad' ? 'alert' : 'status'}>
          {note.text}
        </p>
      ) : null}
      {!auto.canRewrite && !busy && saved ? <p className="ais-help">오늘은 설명을 더 다시 쓸 수 없어요(하루 2번까지).</p> : null}

      <OutlookMoves moves={auto.moves} month={forecast.month} />

      {expected.length > 0 ? (
        <details className="ct-details ais-expected">
          <summary>아직 안 온 결제 {expected.length}건</summary>
          <table className="m-cards ais-table ais-exp">
            <thead>
              <tr>
                <th data-m="title">서비스</th>
                <th data-m="inline" className="ais-w-day">
                  예정일
                </th>
                <th data-m="badge" className="ais-w-batchstate">
                  상태
                </th>
                <th data-m="inline" className="ais-n ais-w-money">
                  예상 금액
                </th>
              </tr>
            </thead>
            <tbody>
              {expected.map((e) => (
                <tr key={e.id} className={e.status === 'missing' ? 'is-warn' : undefined}>
                  <td>
                    <b className="ais-svcname">{e.label}</b>
                    {e.yearly ? <span className="ais-sub">1년에 한 번 내요</span> : null}
                  </td>
                  <td className="ais-num">{mdText(e.on)}</td>
                  <td>
                    <span className={`badge ais-badge ${e.status === 'missing' ? 'tone-warn' : 'tone-muted'}`}>{AI_EXPECTED_STATUS_TEXT[e.status]}</span>
                  </td>
                  <td className="ais-n ais-num">{e.won === null ? '원화 모름' : `약 ${formatWon(e.won)}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ) : null}
    </section>
  );
}
