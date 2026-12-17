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

/** need = 이름이 없어 거절된 횟수 — 늘 때마다 이 칸으로 옮기고 빨갛게(어디를 채울지 바로 보이게) */
export function NameField({ by, onBy, need = 0 }: { by: string; onBy: (v: string) => void; need?: number }) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (need) box.current?.focus();
  }, [need]);
  const miss = need > 0 && !by.trim();
  return (
    <label className={`opr-name${miss ? ' need' : ''}`}>
      쓰는 분
      <input className="opr-input" ref={box} aria-invalid={miss || undefined} maxLength={OPS_NAME_MAX} placeholder={miss ? '이름 적기' : '이름'} value={by} onChange={(e) => onBy(e.target.value)} />
    </label>
  );
}

export type DrawerMsg = { kind: 'ok' | 'err'; text: string } | null;

/** 서버에 닿지 못했을 때의 까닭 — 인터넷 끊김 · 배포 전 화면 · 그 밖(오류 글 그대로) */
export function reachFail(err: unknown, keep: string): string {
  const m = err instanceof Error ? err.message : String(err ?? '');
  const digest = typeof (err as { digest?: unknown } | null)?.digest === 'string' ? ` · 번호 ${(err as { digest: string }).digest}` : '';
  if (/server action|deployment/i.test(m)) return `저장하지 못했어요 — 배포 전에 열어 둔 화면이에요. 적은 값을 옮겨 적어 두고 F5 로 새로 고쳐 주세요`;
  if (/failed to fetch|networkerror|load failed/i.test(m)) return `서버에 닿지 못했어요 — 인터넷 연결을 확인하고 다시 해 주세요(${keep})`;
  return `서버에서 오류가 났어요 — ${m.replace(/\s+/g, ' ').slice(0, 140) || '까닭을 받지 못함'}${digest}(${keep})`;
}

/** ISO → 한국 시각 'YYYY-MM-DD HH:mm'(없으면 '') */
export function kstWhen(iso: string | null | undefined): string {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + 9 * 3600_000).toISOString();
  return `${d.slice(0, 10)} ${d.slice(11, 16)}`;
}

/** note = 저장 단추 바로 위에 늘 보이는 알림(본문을 내려도 안 가려짐) */
export default function OpsDrawer({ title, sub, busy = false, onClose, footer, note = null, children }: { title: string; sub?: ReactNode; busy?: boolean; onClose: () => void; footer?: ReactNode; note?: DrawerMsg; children: ReactNode }) {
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
        {note ? (
          <div className={`opr-msg opr-dw-note ${note.kind}`} role={note.kind === 'err' ? 'alert' : 'status'}>
            {note.text}
          </div>
        ) : null}
        {footer ? <div className="opr-dw-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}