'use client';

import { useEffect, useRef, useState } from 'react';
import { getAutoIntake, submitAutoReceipts } from '@/app/ai-subscription/autoActions';
import type { AiAutoIntake, AiAutoPeriod } from '@/lib/aiSubscription/autoTypes';

/**
 * 어사이드 전용 화면 — 설계 §3-2 · AU5(가장 중요).
 * 이 화면에는 **고정 글·날짜·숫자·intake 의 값만** 나옴. 별명·메일 제목·상품 이름·메모·AI 글·서버 오류 원문을 띄우지 말 것
 * (어사이드가 이 화면을 글로 읽으므로, 남이 쓴 글이 지시가 되는 길을 막음). 장식·이모지 없음.
 * 결과 줄 = `결과: ` + 성공이면 서버의 line, 실패면 서버의 error(둘 다 서버가 만든 고정 글).
 */

const FAIL_UNKNOWN = '실패 — 저장했는지 모름(이 화면을 다시 열어 한 번만 다시 하기)';
const READ_FAIL = '이 화면을 읽지 못했어요(다시 열어 주세요)';

const span = (p: AiAutoPeriod) => `${p.from} ~ ${p.to}`;

export default function AutoIntake() {
  const [load, setLoad] = useState<'loading' | 'ready' | 'off' | 'error'>('loading');
  const [intake, setIntake] = useState<AiAutoIntake | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  /** 저장이 끝난(또는 모름) 글 — 같은 글이면 단추를 잠근 채 둠. null = 잠금 없음 */
  const [lockedText, setLockedText] = useState<string | null>(null);
  /** 모름 — 글을 바꿔도 풀지 않음(다시 열어서 한 번만 다시) */
  const [unsure, setUnsure] = useState(false);
  const [result, setResult] = useState('아직 저장 전');
  const busyRef = useRef(false);

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const r = await getAutoIntake();
        if (!r.ok) {
          setLoad('error');
          return;
        }
        setIntake(r.intake);
        setLoad(r.intake.mode === 'off' ? 'off' : 'ready');
      } catch {
        setLoad('error');
      }
    })();
  }, []);

  const locked = unsure || (lockedText !== null && lockedText === text);
  const canSave = load === 'ready' && intake !== null && text.trim() !== '' && !busy && !locked;

  async function save() {
    if (busyRef.current || !canSave || !intake) return;
    busyRef.current = true;
    setBusy(true);
    setResult('저장하는 중');
    const sent = text;
    try {
      const r = await submitAutoReceipts({ text: sent, plan: intake.plan });
      if (r.ok) {
        setResult(r.line);
        setLockedText(sent);
      } else {
        setResult(r.error);
      }
    } catch {
      setResult(FAIL_UNKNOWN);
      setUnsure(true);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="ais-auto">
      <h1>AI 결제 자동 넣기 (어사이드 전용)</h1>
      {load === 'loading' ? <p role="status">읽는 중</p> : null}
      {load === 'error' ? <p role="alert">{READ_FAIL}</p> : null}
      {load === 'off' ? <p role="status">꺼져 있음</p> : null}
      {load === 'ready' && intake ? (
        <>
          <p>
            지시문 {intake.promptVersion}판 · 오늘: {intake.today}
          </p>
          <h2>읽을 곳과 기간</h2>
          <table className="ais-auto-table">
            <thead>
              <tr>
                <th scope="col">읽을 곳</th>
                <th scope="col">기간</th>
                <th scope="col">밀린 날</th>
              </tr>
            </thead>
            <tbody>
              {intake.boxes.map((b) => (
                <tr key={b.box}>
                  <th scope="row">{b.box}</th>
                  <td>{span(b.recent)}</td>
                  <td>{b.late ? `밀린 날 ${span(b.late)}` : '없음'}</td>
                </tr>
              ))}
              <tr>
                <th scope="row">표에 없는 메일함</th>
                <td>{span(intake.otherPeriod)}</td>
                <td>없음</td>
              </tr>
            </tbody>
          </table>
          <h2>더 찾아볼 서비스</h2>
          <p>
            {intake.extra.length === 0
              ? '더 찾아볼 서비스: 없음'
              : `더 찾아볼 서비스: ${intake.extra.map((x) => `${x.name} ${x.from} ~ ${x.to}`).join(' / ')}`}
          </p>
          <label htmlFor="ais-auto-text" className="ais-auto-label">
            답 붙여넣는 칸
          </label>
          <textarea
            id="ais-auto-text"
            className="ais-auto-text"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (!unsure) setLockedText(null);
            }}
            disabled={busy}
            rows={10}
            spellCheck={false}
            autoComplete="off"
          />
          <p>
            <button type="button" className="btn btn-primary ais-auto-save" disabled={!canSave} onClick={() => void save()}>
              {busy ? '저장하는 중' : '저장'}
            </button>
          </p>
        </>
      ) : null}
      <p role="status" aria-live="polite" className="ais-auto-result">
        결과: {result}
      </p>
      <p className="ais-auto-foot">사람이 넣을 때는 AI 구독 결제 → 영수증 넣기</p>
    </main>
  );
}
