'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getItasSimilar } from '@/app/itas/actions';
import type { SimilarHit } from '@/lib/itas/similar';
import type { ItasSimilarResult } from '@/lib/itas/similarQuery';

/**
 * ITAS ③-a "비슷한 지난 접수" 상자 — 우리 DB 읽기만(AI 없음). 열 때 1번 + 🔄 만 읽음(자동 새로 고침·폴링 없음).
 * [처리내용에 넣기]는 폼 칸에 글만 더함(저장은 사람이 — 저장하면 ② 로 CS 에도 감). 전화 꼴은 서버가 이미 가렸어요.
 * 카드는 3건 먼저 + [나머지 n건 더 보기](서버가 최대 8건 — 설계 2026-12-11 N18).
 */
type Props = { ticketId: string; onUseHandled: (text: string) => void };

/** 처음 보이는 카드 수(사용자 "3가지만 우선 나오고 펼쳐서") */
const FIRST_SHOW = 3;

function resultTone(r: string): string {
  if (!r) return '';
  if (r.includes('이관') || r.includes('접수')) return 'is-warn';
  return 'is-ok';
}

function Card({ hit, onUse }: { hit: SimilarHit; onUse: (t: string) => void }) {
  const [more, setMore] = useState(false);
  const what = [hit.item, hit.model].filter(Boolean).join(' · ');
  return (
    <li className="itas-sim-card">
      <div className="itas-sim-head">
        <span className="itas-sim-date">{hit.date}</span>
        <b className="itas-sim-vendor">{hit.vendor || '(업체 없음)'}</b>
        {hit.result && <span className={`itas-badge ${resultTone(hit.result)}`.trim()}>{hit.result}</span>}
      </div>
      {what && <div className="itas-sim-sub">{what}</div>}
      {hit.summary && <div className="itas-sim-sum">{hit.summary}</div>}
      {hit.matched.length > 0 && (
        <div className="itas-sim-why" aria-label="맞은 낱말">
          {hit.matched.map((m) => (
            <span key={m} className="itas-sim-tag">
              {m}
            </span>
          ))}
        </div>
      )}
      {hit.handled ? (
        <div className={`itas-sim-handled${more ? ' is-open' : ''}`}>{hit.handled}</div>
      ) : (
        <div className="itas-sim-sub">처리내용이 적혀 있지 않아요</div>
      )}
      <div className="itas-sim-actions">
        {hit.handled && hit.handled.length > 60 && (
          <button type="button" className="btn btn-ghost" onClick={() => setMore((v) => !v)}>
            {more ? '접기' : '더 보기'}
          </button>
        )}
        {hit.handled && (
          <button type="button" className="btn btn-ghost" onClick={() => onUse(hit.handled)}>
            처리내용에 넣기
          </button>
        )}
        <Link href={`/itas/${hit.id}`} className="btn btn-ghost">
          그 접수 열기 ↗
        </Link>
      </div>
    </li>
  );
}

export default function SimilarPanel({ ticketId, onUseHandled }: Props) {
  const [res, setRes] = useState<ItasSimilarResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const startedRef = useRef('');

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    setShowAll(false);
    try {
      setRes(await getItasSimilar(ticketId));
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [ticketId]);

  // 열 때 한 번(같은 접수 id 로 다시 그려져도 안 다시 읽음)
  useEffect(() => {
    if (startedRef.current === ticketId) return;
    startedRef.current = ticketId;
    void load();
  }, [ticketId, load]);

  const ok = res && res.ok ? res : null;
  const s = ok?.summary;
  return (
    <div className="panel itas-sim">
      <div className="itas-sim-title">
        <h3>💡 비슷한 지난 접수</h3>
        <button type="button" className="btn btn-ghost" onClick={() => void load()} disabled={loading}>
          🔄
        </button>
      </div>
      {loading && !ok && <div className="itas-note">지난 접수를 찾는 중이에요…</div>}
      {failed && <div className="itas-note">못 읽었어요 — 🔄 로 다시 해 보세요.</div>}
      {res && !res.ok && <div className="itas-note">{res.error}</div>}
      {ok && s && (
        <>
          {s.total > 0 ? (
            <div className="itas-sim-summary">
              <b>비슷한 지난 접수 {s.total}건</b>
              {s.resultCounts.length > 0 && <span> — {s.resultCounts.slice(0, 4).map((r) => `${r.result} ${r.n}`).join(' · ')}</span>}
            </div>
          ) : (
            <div className="itas-note">비슷한 지난 접수를 못 찾았어요(지난 1년 ITAS 접수 {ok.scanned}건에서 찾음).</div>
          )}
          {s.actions.length > 0 && (
            <div className="itas-sim-why" aria-label="자주 한 조치">
              <span className="itas-sim-lbl">자주 한 조치</span>
              {s.actions.map((a) => (
                <span key={a.tag} className="itas-sim-tag is-act">
                  {a.label} {a.n}
                </span>
              ))}
            </div>
          )}
          {s.total >= 3 && s.transferRate > 0.4 && (
            <div className="itas-band is-warn">
              <span>원격으로 안 풀려 이관한 적이 많아요 — 방문이 필요할 수 있어요.</span>
            </div>
          )}
          {ok.symptom.length > 0 && (
            <ul className="itas-sim-list">
              {(showAll ? ok.symptom : ok.symptom.slice(0, FIRST_SHOW)).map((h) => (
                <Card key={h.id} hit={h} onUse={onUseHandled} />
              ))}
            </ul>
          )}
          {ok.symptom.length > FIRST_SHOW && (
            <button type="button" className="itas-sim-more" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
              {showAll ? '접기' : `나머지 ${ok.symptom.length - FIRST_SHOW}건 더 보기`}
            </button>
          )}
          {ok.device.length > 0 && (
            <details className="itas-sim-dev">
              <summary>이 기기 지난 접수 {ok.device.length}건</summary>
              <ul className="itas-sim-list">
                {ok.device.map((h) => (
                  <Card key={h.id} hit={h} onUse={onUseHandled} />
                ))}
              </ul>
              <div className="itas-note">기기 전체 이력은 자산 이력 화면에서 볼 수 있어요.</div>
            </details>
          )}
        </>
      )}
    </div>
  );
}
