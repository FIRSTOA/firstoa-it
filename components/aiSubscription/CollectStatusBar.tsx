'use client';

import { collectStatus } from '@/lib/aiSubscription/aggregate';
import { AI_MAILBOX_LABEL, type AiBatchRow, type AiCollectStatus } from '@/lib/aiSubscription/types';
import { kstMd, mdText } from './aiSubShared';

function longText(s: AiCollectStatus): string {
  const by = [kstMd(s.lastUploadedAt), s.lastUploadedBy].filter(Boolean).join(' ');
  const upto = s.collectedTo ? `${mdText(s.collectedTo)}까지 모음${by ? `(${by})` : ''}` : '';
  if (s.overdue) return `⚠ 지난달 아직 안 모음${upto ? ` · ${upto}` : ''}`;
  return upto || '아직 안 모음';
}

/**
 * 메일함마다 어디까지 모았나(대시보드·영수증 넣기 맨 위). 계산은 aggregate.collectStatus — 홈 카드와 같은 함수.
 * 핸드폰은 한 줄("지메일 ✓ · 다음메일 ⚠").
 */
export default function CollectStatusBar({ batches, today, onImport }: { batches: readonly AiBatchRow[]; today: string; onImport?: () => void }) {
  const list = collectStatus(batches, today);
  const none = batches.length === 0;
  const late = !none && list.some((s) => s.overdue);
  return (
    <div className={`ais-collect${late ? ' is-late' : ''}`} role="status">
      {none ? (
        <span className="ais-collect-none">아직 모은 것이 없어요 — 영수증 넣기부터 시작해 주세요.</span>
      ) : (
        <ul>
          {list.map((s) => {
            const tone = s.overdue ? 'warn' : s.lastMonthDone ? 'good' : 'muted';
            return (
              <li key={s.mailbox} className={`tone-${tone}`}>
                <b>{AI_MAILBOX_LABEL[s.mailbox]}</b>
                <span className="ais-collect-long"> — {longText(s)}</span>
                <span className="ais-collect-short" aria-hidden="true">
                  {' '}
                  {s.overdue ? '⚠' : s.lastMonthDone ? '✓' : '…'}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {onImport ? (
        <button type="button" className={`btn ${none || late ? 'btn-primary' : 'btn-ghost'}`} onClick={onImport}>
          📥 영수증 넣기
        </button>
      ) : null}
    </div>
  );
}
