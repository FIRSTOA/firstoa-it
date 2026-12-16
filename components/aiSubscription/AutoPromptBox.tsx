'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AI_DAILY_PROMPT_VERSION } from '@/lib/aiSubscription/autoConfig';
import { dailyPrompt } from '@/lib/aiSubscription/prompt';
import { copyText } from './aiSubShared';

const GMAIL_MAX = 9;
const looksLikeMail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());

/**
 * 설정 › 매일 자동 받기 — 지메일 주소를 넣어 매일용 지시문을 복사하고, 어사이드 루틴 만드는 법을 알려 줌.
 * **주소는 서버로 안 보내고 브라우저에 저장도 안 함** — 이 화면이 열려 있는 동안 이 칸(state)에만 있음(새로 고치면 사라짐).
 * 그 주소를 지시문에 끼워 넣는 것은 dailyPrompt(lib/aiSubscription/prompt.ts) 한 곳.
 */
export default function AutoPromptBox() {
  const [gmails, setGmails] = useState<string[]>(['']);
  const [copied, setCopied] = useState('');
  const [failed, setFailed] = useState('');
  const [problem, setProblem] = useState('');
  const fallbackRef = useRef<HTMLTextAreaElement>(null);

  const trimmed = useMemo(() => gmails.map((g) => g.trim()), [gmails]);
  const prompt = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return dailyPrompt({ origin: window.location.origin, gmails: trimmed.filter(Boolean) });
  }, [trimmed]);
  const showFallback = failed !== '' && failed === prompt;

  useEffect(() => {
    if (!showFallback) return;
    fallbackRef.current?.focus();
    fallbackRef.current?.select();
  }, [showFallback]);

  const setAt = (i: number, v: string) => {
    setGmails((g) => g.map((x, k) => (k === i ? v : x)));
    setProblem('');
  };

  async function copy() {
    if (trimmed.some((g) => g === '')) {
      setProblem('비어 있는 칸이 있어요 — 주소를 적거나 ✕ 로 칸을 지워 주세요.');
      return;
    }
    const bad = trimmed.findIndex((g) => !looksLikeMail(g));
    if (bad >= 0) {
      setProblem(`지메일 ${bad + 1} 이 메일 주소 모양이 아니에요 — 예: name@gmail.com`);
      return;
    }
    if (new Set(trimmed.map((g) => g.toLowerCase())).size !== trimmed.length) {
      setProblem('같은 주소가 두 번 들어 있어요 — 하나만 남겨 주세요.');
      return;
    }
    setProblem('');
    const ok = await copyText(prompt);
    setCopied(ok ? prompt : '');
    setFailed(ok ? '' : prompt);
  }

  return (
    <>
      <p className="ais-only-m ais-phonehint">💻 매일 자동 받기 설정은 PC 에서 하세요 — 어사이드 루틴을 PC 에서 만들어야 해요.</p>
      <div className="ais-only-pc">
        <p className="ais-help">
          어사이드가 <b>매일 한 번</b> 지메일·다음메일·ChatGPT 결제 화면을 보고 새 결제를 저절로 넣어요(지금은 시험 중이면 저장 없이 맞춰 보기만 해요). 지시문 <b>{AI_DAILY_PROMPT_VERSION}판</b>.
        </p>

        <h3 className="ais-h3">
          ① 지메일 주소 <small>어사이드 브라우저에 로그인된 지메일 계정을 전부 적어 주세요. 이 화면에만 있고, 서버로 안 보내고, 저장도 안 해요(새로 고치면 지워져요).</small>
        </h3>
        <div className="ais-gmails">
          {gmails.map((g, i) => (
            <div key={i} className="ais-gmail">
              <label htmlFor={`ais-gmail-${i}`}>지메일 {i + 1}</label>
              <input
                id={`ais-gmail-${i}`}
                type="email"
                className="nt-input"
                value={g}
                onChange={(e) => setAt(i, e.target.value)}
                placeholder="예: name@gmail.com"
                autoComplete="off"
                spellCheck={false}
              />
              {gmails.length > 1 ? (
                <button type="button" className="btn btn-ghost" onClick={() => setGmails((a) => a.filter((_, k) => k !== i))} aria-label={`지메일 ${i + 1} 칸 지우기`}>
                  ✕
                </button>
              ) : null}
            </div>
          ))}
        </div>
        <div className="ais-copyrow">
          <button type="button" className="btn btn-ghost" disabled={gmails.length >= GMAIL_MAX} onClick={() => setGmails((a) => [...a, ''])}>
            ＋ 지메일 더하기
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void copy()}>
            📋 지시문 복사
          </button>
          <span className="ais-copied" role="status">
            {copied !== '' && copied === prompt ? '✓ 복사했어요 — 어사이드 루틴의 Prompt 에 붙여 넣어 주세요.' : ''}
          </span>
        </div>
        {problem ? (
          <p className="ais-bad" role="alert">
            {problem}
          </p>
        ) : null}

        {showFallback ? (
          <div className="ais-fallback">
            <p className="nt-note tone-warn">저절로 복사가 안 됐어요 — 아래 글을 전부 골라 직접 복사해 주세요(Ctrl+C).</p>
            <textarea ref={fallbackRef} className="nt-input" readOnly value={prompt} rows={8} aria-label="매일용 지시문" />
          </div>
        ) : (
          <details className="ct-details">
            <summary>지시문 미리 보기</summary>
            <pre className="ais-pre">{prompt}</pre>
          </details>
        )}

        <h3 className="ais-h3">② 어사이드에서 루틴 만들기</h3>
        <ol className="ais-steps">
          <li>
            어사이드에서 <b>Settings &gt; Routines &gt; Create</b> 를 눌러요.
          </li>
          <li>
            Title 에 <b>AI 결제 매일 받기</b> 를 적어요.
          </li>
          <li>
            Prompt 에 위에서 복사한 지시문을 붙여 넣어요.
          </li>
          <li>
            Repeat 은 <b>Daily</b>, 시각은 <b>10:00</b> 으로 해요.
          </li>
          <li>
            Permission 은 <b>Read only</b>, Notifications 는 <b>켜 주세요</b>.
          </li>
        </ol>
        <p className="ais-help">
          그 시각에 <b>PC 와 어사이드가 켜져 있어야 해요.</b> 꺼져 있던 날은 다음 실행이 빈 날을 메워요. 메일함에서 로그인이 풀리면 화면 맨 위 &lsquo;자동 받기&rsquo; 줄에 주황색으로 알려 줘요.
        </p>
      </div>
    </>
  );
}
