'use client';

import { useEffect, useRef, useState } from 'react';
import { loginMessage } from '@/lib/auth/rules';
import { WORKS_APP_ORIGIN } from '@/lib/works/appUrl';
import './loginForm.css';

/**
 * 로그인 칸 — WORK(ERP)와 같은 사번·이름·비밀번호(사용자 결정 2026-12-21 "다른웹앱과 똑같이 바꿔").
 * [로그인] → POST /auth/work(JSON) → 맞으면 돌아갈 화면으로, 아니면 글을 보여 주고 비밀번호 칸만 비움.
 *  - 비밀번호는 어디에도 저장하지 않음. 사번·이름만 이 기기에 기억(localStorage it_login_who — 다음에 다시 안 치게, 비밀 아님).
 *  - 브라우저 비밀번호 저장은 autocomplete 로 그대로 됨(username · current-password).
 */

const SAVED_KEY = 'it_login_who';

type Props = {
  /** 로그인 뒤 돌아갈 주소(서버가 safeNext 로 고른 값) */
  next: string;
  /** 처음 보일 글 code(주소의 err·why·bye) */
  initialCode: string | null;
  /** 세션 비밀이 없어 로그인 못 함 */
  disabled: boolean;
};

export default function LoginForm({ next, initialCode, disabled }: Props) {
  const [empNo, setEmpNo] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<string | null>(disabled ? 'config' : initialCode);
  const pwRef = useRef<HTMLInputElement>(null);
  const empRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let savedEmp = '';
    try {
      const v: unknown = JSON.parse(localStorage.getItem(SAVED_KEY) ?? 'null');
      if (v && typeof v === 'object') {
        const o = v as { empNo?: unknown; name?: unknown };
        if (typeof o.empNo === 'string') savedEmp = o.empNo.slice(0, 40);
        if (typeof o.name === 'string') setName(o.name.slice(0, 40));
      }
    } catch {
      // 기억한 값이 깨졌으면 무시
    }
    if (savedEmp) {
      setEmpNo(savedEmp);
      pwRef.current?.focus();
    } else empRef.current?.focus();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || disabled) return;
    if (!empNo.trim() || !name.trim() || !password) {
      setCode('input');
      return;
    }
    setBusy(true);
    setCode(null);
    try {
      const res = await fetch('/auth/work', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ empNo: empNo.trim(), name: name.trim(), password, next }),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const j: unknown = await res.json().catch(() => null);
      const r = j && typeof j === 'object' ? (j as { ok?: unknown; next?: unknown; code?: unknown }) : null;
      if (r && r.ok === true && typeof r.next === 'string' && r.next.startsWith('/') && !r.next.startsWith('//')) {
        try {
          localStorage.setItem(SAVED_KEY, JSON.stringify({ empNo: empNo.trim(), name: name.trim() }));
        } catch {
          // 저장 못 해도 로그인은 됨
        }
        setPassword('');
        window.location.assign(r.next); // 넘어가는 동안 단추는 '확인하는 중…' 그대로
        return;
      }
      setCode(r && typeof r.code === 'string' ? r.code : 'work_down');
    } catch {
      setCode('work_down');
    }
    setPassword('');
    setBusy(false);
    pwRef.current?.focus();
  }

  const msg = code ? (loginMessage(code) ?? { text: `로그인하지 못했어요(코드 ${code}).`, tone: 'bad' as const }) : null;

  return (
    <form className="lf-form" onSubmit={submit} noValidate>
      {msg && (
        <div className={`login-msg login-msg-${msg.tone}`} role="status">
          {msg.text}
          {code === 'must_change' && (
            <a className="login-msg-link" href={WORKS_APP_ORIGIN} target="_blank" rel="noopener noreferrer">
              WORK 열기 ↗
            </a>
          )}
        </div>
      )}
      <label className="lf-label">
        사번
        <input
          ref={empRef}
          className="lf-input"
          name="username"
          autoComplete="username"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={40}
          value={empNo}
          onChange={(e) => setEmpNo(e.target.value)}
          disabled={disabled || busy}
        />
      </label>
      <label className="lf-label">
        이름
        <input
          className="lf-input"
          name="name"
          autoComplete="name"
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={disabled || busy}
        />
      </label>
      <label className="lf-label">
        비밀번호
        <input
          ref={pwRef}
          className="lf-input"
          name="password"
          type="password"
          autoComplete="current-password"
          maxLength={200}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={disabled || busy}
        />
      </label>
      <button type="submit" className="btn btn-primary login-btn" disabled={disabled || busy}>
        {busy ? '확인하는 중…' : '로그인'}
      </button>
    </form>
  );
}
