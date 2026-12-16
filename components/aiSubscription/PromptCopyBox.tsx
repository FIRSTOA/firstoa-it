'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { firstPeriods, firstPrompt, monthlyPrompt } from '@/lib/aiSubscription/prompt';
import { AI_MAILBOXES, AI_MAILBOX_LABEL, type AiMailbox } from '@/lib/aiSubscription/types';
import { AI_VENDOR_GROUPS, type AiVendorGroupKey } from '@/lib/aiSubscription/vendors';
import { copyText } from './aiSubShared';

type Mode = 'first' | 'monthly';

/**
 * ① 어사이드에 시키기 — 지시문 만들어 복사(글은 lib/aiSubscription/prompt.ts 한 곳).
 * 처음 모으기 = 메일함 하나 · 석 달 · 서비스 묶음 / 매달 루틴용 = 날짜가 글로 들어 있는 한 가지.
 */
export default function PromptCopyBox({ today, everCollected }: { today: string; everCollected: boolean }) {
  // 고르기 전에는 모은 적이 있으면 매달용, 없으면 처음용
  const [picked, setPicked] = useState<Mode | null>(null);
  const mode: Mode = picked ?? (everCollected ? 'monthly' : 'first');
  const [mailbox, setMailbox] = useState<AiMailbox>('gmail');
  const periods = useMemo(() => firstPeriods(today), [today]);
  const [periodIdx, setPeriodIdx] = useState(0);
  const [group, setGroup] = useState<AiVendorGroupKey>('all');
  /** 마지막에 복사한 글 — 고른 것을 바꾸면 "복사했어요"가 저절로 사라지게 글로 견줌 */
  const [copied, setCopied] = useState('');
  const [failed, setFailed] = useState('');
  const fallbackRef = useRef<HTMLTextAreaElement>(null);

  const period = periods[periodIdx] ?? periods[0];
  const prompt = useMemo(
    () => (mode === 'monthly' ? monthlyPrompt() : firstPrompt({ mailbox, from: period.from, to: period.to, group })),
    [mode, mailbox, period, group],
  );
  const showFallback = failed === prompt;

  // 복사가 안 되는 기기 — 글을 골라 둔 칸을 보여 주고 사람이 복사
  useEffect(() => {
    if (!showFallback) return;
    fallbackRef.current?.focus();
    fallbackRef.current?.select();
  }, [showFallback]);

  async function copy() {
    const ok = await copyText(prompt);
    setCopied(ok ? prompt : '');
    setFailed(ok ? '' : prompt);
  }

  return (
    <div className="ais-prompt">
      <div className="chip-group ais-modes" role="group" aria-label="지시문 고르기">
        <button type="button" className={`chip${mode === 'first' ? ' active' : ''}`} aria-pressed={mode === 'first'} onClick={() => setPicked('first')}>
          처음 모으기(지난 12개월)
        </button>
        <button type="button" className={`chip${mode === 'monthly' ? ' active' : ''}`} aria-pressed={mode === 'monthly'} onClick={() => setPicked('monthly')}>
          매달 루틴용
        </button>
      </div>

      {mode === 'first' ? (
        <>
          <div className="ais-optrow">
            <span className="filter-label">메일함</span>
            <div className="chip-group">
              {AI_MAILBOXES.map((m) => (
                <button key={m} type="button" className={`chip${mailbox === m ? ' active' : ''}`} aria-pressed={mailbox === m} onClick={() => setMailbox(m)}>
                  {AI_MAILBOX_LABEL[m]}
                </button>
              ))}
            </div>
          </div>
          <div className="ais-optrow">
            <span className="filter-label">기간</span>
            <div className="chip-group">
              {periods.map((p, i) => (
                <button key={p.label} type="button" className={`chip${periodIdx === i ? ' active' : ''}`} aria-pressed={periodIdx === i} onClick={() => setPeriodIdx(i)}>
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <div className="ais-optrow">
            <span className="filter-label">서비스</span>
            <div className="chip-group">
              {AI_VENDOR_GROUPS.map((g) => (
                <button key={g.key} type="button" className={`chip${group === g.key ? ' active' : ''}`} aria-pressed={group === g.key} onClick={() => setGroup(g.key)}>
                  {g.label}
                </button>
              ))}
            </div>
          </div>
          <p className="ais-help">
            한 번에 하나씩 — <b>메일함 2개 × 기간 4개 = 여덟 번</b> 돌리면 끝나요. 어사이드가 중간에 멈추면 서비스를 나눠서 시켜 주세요. 겹쳐 모아도 같은 영수증은 한 번만
            들어가요.
            {group !== 'all' ? ' 서비스를 나눠 모으면 일부만 넣어도 "모음"으로 보이니, 나머지 묶음도 꼭 이어서 넣어 주세요.' : ''}
          </p>
        </>
      ) : (
        <p className="ais-help">
          어사이드의 <b>루틴(자동 예약)</b>에 한 번만 넣어 두면 매달 같은 글을 써요. 두 메일함에서 지난달 1일부터 오늘까지를 모으고, 영수증 메일이 안 오는 ChatGPT 구독료는
          ChatGPT 결제 화면에서 읽어요(어사이드 브라우저에 ChatGPT 로그인을 해 두세요). 루틴이 끝나면 나온 답을 복사해서 아래 ②에 붙여
          넣어 주세요 — 넣고 저장하는 것은 사람이 해요.
        </p>
      )}

      <div className="ais-copyrow">
        <button type="button" className="btn btn-primary" onClick={() => void copy()}>
          📋 지시문 복사
        </button>
        <span className="ais-copied" role="status">
          {copied === prompt
            ? mode === 'monthly'
              ? '✓ 복사했어요 — 어사이드 루틴에 붙여 넣어 주세요.'
              : '✓ 복사했어요 — 어사이드 왼쪽 아래 새 대화에 붙여 넣고 실행해 주세요.'
            : ''}
        </span>
      </div>

      {showFallback ? (
        <div className="ais-fallback">
          <p className="nt-note tone-warn">저절로 복사가 안 됐어요 — 아래 글을 전부 골라 직접 복사해 주세요(PC 는 Ctrl+C).</p>
          <textarea ref={fallbackRef} className="nt-input" readOnly value={prompt} rows={8} aria-label="지시문" />
        </div>
      ) : (
        <details className="ct-details">
          <summary>지시문 미리 보기</summary>
          <pre className="ais-pre">{prompt}</pre>
        </details>
      )}
    </div>
  );
}
