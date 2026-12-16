'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { OPS_NAME_MAX } from '@/lib/opsReport/types';
import './opsReport.css';

/**
 * IT 운영 보고서 — 오른쪽에서 열리는 창 틀(업체 등록 · 설정 · 전송 기록) + 세 화면이 같이 쓰는 '쓰는 분' 칸.
 * Esc·바깥 누르기·닫기 단추로 닫힘(저장 중이면 안 닫힘 — busy). 닫으면 누르던 단추로 돌아감.
 */

const BY_KEY = 'it_ops_report_by';

/** 쓰는 분 이름(브라우저에 기억) — 로그인 이름이 있으면 서버가 그것을 씀 */
export function useRememberedBy(): [string, (v: string) => void] {
  const [by, setBy] = useState('');
  useEffect(() => {
    try {
      setBy(window.localStorage.getItem(BY_KEY) ?? '');
    } catch {
      /* 저장소를 못 쓰는 브라우저 — 빈 칸 */
    }
  }, []);
  const remember = useCallback((v: string) => {
    setBy(v);
    try {
      window.localStorage.setItem(BY_KEY, v);
    } catch {
      /* 무시 */
    }
  }, []);
  return [by, remember];
}

export function NameField({ by, onBy }: { by: string; onBy: (v: string) => void }) {
  return (
    <label className="opr-name">
      쓰는 분
      <input className="opr-input" maxLength={OPS_NAME_MAX} placeholder="이름" value={by} onChange={(e) => onBy(e.target.value)} />
    </label>
  );
}

/** ISO → 한국 시각 'YYYY-MM-DD HH:mm'(없으면 '') */
export function kstWhen(iso: string | null | undefined): string {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + 9 * 3600_000).toISOString();
  return `${d.slice(0, 10)} ${d.slice(11, 16)}`;
}

export default function OpsDrawer({ title, sub, busy = false, onClose, footer, children }: { title: string; sub?: ReactNode; busy?: boolean; onClose: () => void; footer?: ReactNode; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = busy ? () => {} : onClose;

  useEffect(() => {
    const from = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close.current();
        return;
      }
      if (e.key !== 'Tab' || !box.current) return;
      const els = [...box.current.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href]')].filter((x) => !x.hasAttribute('disabled') && x.offsetParent !== null);
      if (!els.length) return;
      const first = els[0];
      const last = els[els.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === box.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      from?.focus();
    };
  }, []);

  return createPortal(
    <div
      className="opr-dw-back"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close.current();
      }}
    >
      <div className="opr-dw" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={box}>
        <div className="opr-dw-head">
          <div>
            <h2>{title}</h2>
            {sub ? <p>{sub}</p> : null}
          </div>
          <button type="button" className="opr-dw-x" aria-label="닫기" disabled={busy} onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="opr-dw-body">{children}</div>
        {footer ? <div className="opr-dw-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}