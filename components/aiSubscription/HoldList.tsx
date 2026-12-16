'use client';

import { useMemo, useRef, useState } from 'react';
import { decideAutoHolds } from '@/app/ai-subscription/autoActions';
import { AI_HOLD_DECIDE_MAX, AI_HOLD_REASON_TEXT, type AiAutoHold, type AiAutoStatus } from '@/lib/aiSubscription/autoTypes';
import { formatOriginal } from '@/lib/aiSubscription/money';
import { AI_MAILBOX_LABEL } from '@/lib/aiSubscription/types';
import { AI_KINDS, vendorName } from '@/lib/aiSubscription/vendors';
import { callAction, kstMd, typedBy } from './aiSubShared';

function whereText(h: AiAutoHold): string {
  const r = h.receipt;
  return r.box || (r.mailbox ? AI_MAILBOX_LABEL[r.mailbox] : '-');
}

/**
 * 남겨 둠 — 자동 받기가 "사람이 봐 주세요" 하고 합계에 안 넣은 영수증. 있을 때만 보임.
 * [넣기]/[버리기]를 한 줄씩 또는 체크해 여러 개. 버린 줄은 다음에 또 와도 다시 안 물어봄.
 */
export default function HoldList({ status, onDecided }: { status: AiAutoStatus | null; onDecided: () => Promise<void> }) {
  const holds = status?.holds ?? [];
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [note, setNote] = useState<{ tone: 'good' | 'bad'; text: string; fails: string[] } | null>(null);

  const ids = useMemo(() => new Set(holds.map((h) => h.id)), [holds]);
  // 화면에서 사라진 줄의 체크는 세지 않음
  const pickedNow = useMemo(() => holds.filter((h) => picked.has(h.id)), [holds, picked]);

  if (!status || holds.length === 0) return null;

  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else if (n.size < AI_HOLD_DECIDE_MAX) n.add(id);
      return n;
    });
  const allPicked = pickedNow.length === Math.min(holds.length, AI_HOLD_DECIDE_MAX);
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(holds.slice(0, AI_HOLD_DECIDE_MAX).map((h) => h.id)));

  async function decide(list: AiAutoHold[], action: 'add' | 'drop') {
    if (busyRef.current || list.length === 0) return;
    if (action === 'drop' && !window.confirm(`${list.length}건을 버릴까요?\n버리면 다음에 또 와도 안 물어봐요.`)) return;
    busyRef.current = true;
    setBusy(true);
    setNote(null);
    const r = await callAction(
      () => decideAutoHolds({ items: list.map((h) => ({ id: h.id, expectedUpdatedAt: h.updatedAt })), action, by: typedBy() }),
      '처리됐는지 알 수 없어요',
    );
    if (!r.ok) {
      setNote({ tone: 'bad', text: r.error, fails: [] });
    } else {
      const failed = r.results.filter((x) => !x.ok);
      const okIds = new Set(r.results.filter((x) => x.ok).map((x) => x.id));
      setPicked((p) => new Set([...p].filter((id) => !okIds.has(id) && ids.has(id))));
      setNote({
        tone: failed.length > 0 ? 'bad' : 'good',
        text: `${r.done}건을 ${action === 'add' ? '넣었어요' : '버렸어요'}${failed.length > 0 ? ` — ${failed.length}건은 못 했어요` : ''}.`,
        fails: failed.map((x) => x.error).filter(Boolean),
      });
      // 못 한 줄이 있어도 다시 읽음 — 옛 시각을 그대로 두면 다음에 눌렀을 때 계속 "그 사이 바뀌었어요"가 됨
      await onDecided();
    }
    busyRef.current = false;
    setBusy(false);
  }

  return (
    <section className="panel ais-panel ais-holds" aria-labelledby="ais-holds-h">
      <div className="pcl-head">
        <h2 id="ais-holds-h">남겨 둔 영수증 {status.openHolds}건</h2>
        <span className="pcl-hint">조금이라도 이상해서 합계에 안 넣고 둔 것이에요. 보고 맞으면 [넣기], 아니면 [버리기]를 눌러 주세요.</span>
      </div>
      {status.openHolds > holds.length ? <p className="ais-help">새것부터 {holds.length}건만 보여요.</p> : null}

      <div className="ais-holdbar">
        <label className="ais-pick" title="전체 고르기">
          <input type="checkbox" checked={allPicked} onChange={toggleAll} disabled={busy} aria-label="남겨 둔 영수증 전체 고르기" />
        </label>
        <span className="ais-dim">{pickedNow.length > 0 ? `${pickedNow.length}건 골랐어요(한 번에 ${AI_HOLD_DECIDE_MAX}건까지)` : '체크해서 여러 개를 한 번에 처리할 수 있어요'}</span>
        <button type="button" className="btn btn-primary" disabled={busy || pickedNow.length === 0} onClick={() => void decide(pickedNow, 'add')}>
          고른 것 넣기
        </button>
        <button type="button" className="btn btn-ghost" disabled={busy || pickedNow.length === 0} onClick={() => void decide(pickedNow, 'drop')}>
          고른 것 버리기
        </button>
      </div>

      {note ? (
        <div className={`ais-holdnote ${note.tone === 'bad' ? 'ais-bad' : 'ais-ok'}`} role={note.tone === 'bad' ? 'alert' : 'status'}>
          <div>{note.text}</div>
          {note.fails.length > 0 ? (
            <ul>
              {[...new Set(note.fails)].map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="ais-tablewrap">
        <table className="m-cards ais-table ais-holdtable">
          <thead>
            <tr>
              <th data-m="check" className="ais-w-pick">
                <span className="ais-sr">고르기</span>
              </th>
              <th data-m="title">서비스</th>
              <th data-m="inline" className="ais-w-day">
                결제일
              </th>
              <th data-m="badge" className="ais-n ais-w-money">
                금액
              </th>
              <th data-m="sub">상품</th>
              <th data-m="inline" className="ais-w-no">
                번호
              </th>
              <th data-m="inline" className="ais-w-mailbox">
                메일함
              </th>
              <th data-m="full">까닭</th>
              <th data-m="actions" className="ais-w-act">
                처리
              </th>
            </tr>
          </thead>
          <tbody>
            {holds.map((h) => {
              const r = h.receipt;
              const changed = h.kind === 'changed';
              const cur = h.current;
              return (
                <tr key={h.id} className={picked.has(h.id) ? 'is-picked' : undefined}>
                  <td>
                    <label className="ais-pick">
                      <input type="checkbox" checked={picked.has(h.id)} disabled={busy} onChange={() => toggle(h.id)} aria-label={`${vendorName(r.vendorKey, r.vendorText)} ${r.paidOn} 고르기`} />
                    </label>
                  </td>
                  <td>
                    <b className="ais-svcname">{vendorName(r.vendorKey, r.vendorText)}</b> <span className="ais-kind">{AI_KINDS[r.kind].short}</span>
                    <span className="ais-sub">{kstMd(h.createdAt) ? `${kstMd(h.createdAt)} 남김` : ''}</span>
                  </td>
                  <td className="ais-num">
                    {changed && cur && cur.paidOn !== r.paidOn ? (
                      <>
                        <span className="ais-sub">지금 {cur.paidOn}</span>→ {r.paidOn}
                      </>
                    ) : (
                      r.paidOn
                    )}
                  </td>
                  <td className="ais-n">
                    {changed && cur ? (
                      <>
                        <span className="ais-sub">지금 {formatOriginal(cur.total, cur.currency)}</span>
                        <span className="ais-num">→ {formatOriginal(r.total, r.currency)}</span>
                      </>
                    ) : (
                      <span className="ais-num">{formatOriginal(r.total, r.currency)}</span>
                    )}
                  </td>
                  <td>{r.product || '-'}</td>
                  <td className="ais-no">{r.receiptNo || '-'}</td>
                  <td>{whereText(h)}</td>
                  <td>
                    <div className="ais-reasons">
                      {h.reasons.length === 0 ? <div>이유가 적혀 있지 않아요</div> : h.reasons.map((c) => <div key={c}>{AI_HOLD_REASON_TEXT[c] ?? '그 밖의 까닭'}</div>)}
                      {h.stuck ? <div className="ais-lost">저장하다 멈췄어요 — 다시 누르면 이어서 해요</div> : null}
                    </div>
                  </td>
                  <td>
                    <div className="ais-rowacts">
                      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void decide([h], 'add')}>
                        {changed ? '이 값으로 고치기' : '넣기'}
                      </button>
                      <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void decide([h], 'drop')}>
                        버리기
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
