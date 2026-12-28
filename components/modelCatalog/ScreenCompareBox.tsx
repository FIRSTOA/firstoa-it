'use client';

import { useState } from 'react';
import { loadScreenCompare, type CompareCounts, type ScreenCompareResult } from '@/app/model-catalog/dictActions';
import type { ScreenDiff, ScreenReason } from '@/lib/inventory/modelScreen';

const REASON_LABEL: Record<ScreenReason, string> = {
  sheet_exact: '시트와 같은 줄을 찾음',
  loose_gain: '글자만 달라 시트가 못 찾던 것을 찾음',
  conflict: '사전에 서로 다른 인치가 있어 비워 둠',
  not_in_dict: '사전에 없음',
  app: '앱에서 정한 값',
  item_text: '품목 글자라 지킴(모니터암 등)',
  no_model: '모델명이 없음',
  not_target: '대상 품목 아님',
};
const DIFF_LABEL: Record<ScreenDiff, string> = { same: '같음', gain: '좋아짐', loss: '사라짐', change: '바뀜' };

function Counts({ c }: { c: CompareCounts }) {
  return (
    <>
      <td>{c.total}</td>
      <td>{c.same}</td>
      <td>{c.gain}</td>
      <td className={c.loss > 0 ? 'mc-sc-bad' : undefined}>{c.loss}</td>
      <td className={c.change > 0 ? 'mc-sc-bad' : undefined}>{c.change}</td>
    </>
  );
}

function fmtTime(iso: string | null): string {
  if (!iso) return '알 수 없음';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '알 수 없음';
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

/** 앱이 계산한 화면크기와 지금 값을 나란히 — 누를 때만 읽음(자동 읽기·폴링 없음). 어디에도 쓰지 않습니다. */
export default function ScreenCompareBox() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ScreenCompareResult | null>(null);
  const [error, setError] = useState('');

  async function run() {
    setBusy(true);
    setError('');
    try {
      const r = await loadScreenCompare();
      if (r.ok) setRes(r);
      else setError(r.message);
    } catch {
      setError('견주지 못했어요 — 새로 고친 뒤 다시 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  }

  const ok = res && res.ok ? res : null;
  const sum = ok
    ? ok.byCategory.reduce<CompareCounts>(
        (s, x) => ({
          total: s.total + x.counts.total,
          same: s.same + x.counts.same,
          gain: s.gain + x.counts.gain,
          loss: s.loss + x.counts.loss,
          change: s.change + x.counts.change,
        }),
        { total: 0, same: 0, gain: 0, loss: 0, change: 0 },
      )
    : null;

  return (
    <section className="mc-sc">
      <button type="button" className="mc-sc-head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {open ? '▾' : '▸'} 기기 화면크기 — 지금 값과 앱 계산 견주기
      </button>
      {open ? (
        <div className="mc-sc-body">
          <p className="mc-muted">
            앱이 사전으로 계산한 화면크기를 지금 값과 나란히 보여 줘요. <b>보기만 해요</b> — 어디에도 쓰지 않고 구글시트도 안 읽어요.
            켜기 전 합격선은 <b>사라짐 0 · 바뀜 0</b> 이에요.
          </p>
          <div>
            <button type="button" className="mc-btn" onClick={() => void run()} disabled={busy}>
              {busy ? '견주는 중…' : ok ? '🔄 다시 견주기' : '견주어 보기'}
            </button>
          </div>
          {error ? <div className="mc-error">⚠ {error}</div> : null}
          {ok && sum ? (
            <>
              <div className={`mc-sc-verdict ${ok.pass ? 'good' : 'bad'}`}>
                {ok.pass ? '✅ 합격선 통과 — 사라짐 0 · 바뀜 0' : '⚠ 합격선 못 넘음 — 사라짐 또는 바뀜이 있어요(켜지 마세요)'}
              </div>
              <div className="mc-cards mc-sc-cards">
                <div className="mc-card"><span>같음</span><b>{sum.same}</b></div>
                <div className="mc-card"><span>좋아짐(빈칸→값)</span><b>{sum.gain}</b></div>
                <div className={`mc-card${sum.loss > 0 ? ' mc-warn' : ''}`}><span>사라짐</span><b>{sum.loss}</b></div>
                <div className={`mc-card${sum.change > 0 ? ' mc-warn' : ''}`}><span>바뀜</span><b>{sum.change}</b></div>
              </div>
              <p className="mc-muted">
                기기 {sum.total}대 ·{' '}
                {ok.mirrorOff ? '사전은 앱 표만 봐요(시트 사본은 이제 안 읽어요)' : `사전 ${ok.dictRows}줄(담은 때 ${fmtTime(ok.dictAt)})`} · 모니터
                사양(B) 글자가 다른 줄 {ok.specMismatch}
              </p>

              <div className="mc-sc-scroll">
                <table className="mc-table mc-sc-table">
                  <thead>
                    <tr><th>품목</th><th>기기</th><th>같음</th><th>좋아짐</th><th>사라짐</th><th>바뀜</th></tr>
                  </thead>
                  <tbody>
                    {ok.byCategory.map((x) => (
                      <tr key={x.category}><td>{x.category}</td><Counts c={x.counts} /></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mc-sc-scroll">
                <table className="mc-table mc-sc-table">
                  <thead>
                    <tr><th>까닭</th><th>기기</th><th>같음</th><th>좋아짐</th><th>사라짐</th><th>바뀜</th></tr>
                  </thead>
                  <tbody>
                    {ok.byReason.map((x) => (
                      <tr key={x.reason}><td>{REASON_LABEL[x.reason]}</td><Counts c={x.counts} /></tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mc-count">예시 {ok.examples.length}줄(바뀜·사라짐 먼저)</div>
              {ok.examples.length === 0 ? (
                <p className="mc-muted">같지 않은 줄이 없어요.</p>
              ) : (
                <table className="mc-table m-cards mc-sc-examples">
                  <thead>
                    <tr>
                      <th data-m="title">자산번호</th>
                      <th data-m="badge">견줌</th>
                      <th data-m="inline">품목</th>
                      <th data-m="sub">모델명</th>
                      <th data-m="inline">지금</th>
                      <th data-m="inline">앱 계산</th>
                      <th data-m="full">까닭</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ok.examples.map((e, i) => (
                      <tr key={`${e.assetId}-${i}`}>
                        <td>{e.assetId || '-'}</td>
                        <td><span className="mc-tag mc-tag-w">{DIFF_LABEL[e.diff]}</span></td>
                        <td>{e.category}</td>
                        <td className="mc-model">{e.model || '(모델명 없음)'}</td>
                        <td>{e.current}</td>
                        <td>{e.computed}</td>
                        <td>{REASON_LABEL[e.reason]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
