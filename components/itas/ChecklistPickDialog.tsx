'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  createItasChecklist,
  getChecklistPicks,
  getChecklistTemplates,
  type ChecklistTemplateView,
} from '@/app/itas/checklistActions';
import type { ChecklistFail } from '@/lib/itas/checklist';
import type { ChecklistPickRow } from '@/lib/itas/checklistPick';
import type { ChecklistHead } from '@/lib/itas/checklists/types';
import ChecklistPaper from './ChecklistPaper';
import { useOverlayClose } from '@/lib/useOverlayClose';

/**
 * ITAS ⑥-a [📋 점검표 만들기] 창 — 왼쪽: 추천 3 + [전체 양식 보기] + 머리 칸 / 오른쪽: 고른 양식 종이 미리 보기 / 바닥 [만들기].
 * 추천은 열 때 1번(getChecklistPicks), 양식 본문(미리 보기용)은 카드를 처음 누르거나 [전체 양식 보기]를 열 때 1번(코드 기본 양식이라 DB 0).
 * 만들기 = draft 한 장(양식을 통째 복사). 기본 양식은 목록에서 바로 [확정] 가능. 핸드폰은 CSS 가 아래 시트로.
 */
type Props = {
  ticketId: string;
  by: string;
  onClose: () => void;
  onCreated: () => void;
  onFail: (f: ChecklistFail) => void;
};

export default function ChecklistPickDialog({ ticketId, by, onClose, onCreated, onFail }: Props) {
  const [mounted, setMounted] = useState(false);
  const [picks, setPicks] = useState<ChecklistPickRow[] | null>(null);
  const [templates, setTemplates] = useState<ChecklistTemplateView[] | null>(null);
  const [sel, setSel] = useState<{ key: string; rev: number } | null>(null);
  const [head, setHead] = useState<ChecklistHead>({ vendor: '', date: '', person: '' });
  const [msg, setMsg] = useState('');
  const [creating, setCreating] = useState(false);
  const startedRef = useRef(false);
  const tplLoadingRef = useRef(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void (async () => {
      try {
        const r = await getChecklistPicks(ticketId);
        if (r.ok) {
          setPicks(r.picks);
          setHead((h) => ({ ...h, vendor: r.ticket.vendor }));
        } else {
          setPicks([]);
          setMsg(r.error);
          onFail(r);
        }
      } catch {
        setPicks([]);
        setMsg('추천을 못 읽었어요 — 닫고 다시 열어 주세요.');
        console.warn('[itas-checklist] picks_failed');
      }
    })();
  }, [ticketId, onFail]);

  const ensureTemplates = useCallback(async () => {
    if (templates || tplLoadingRef.current) return;
    tplLoadingRef.current = true;
    try {
      const r = await getChecklistTemplates();
      if (Array.isArray(r)) setTemplates(r);
      else setMsg(r.error);
    } catch {
      setMsg('양식을 못 읽었어요 — 다시 눌러 주세요.');
      console.warn('[itas-checklist] templates_failed');
    } finally {
      tplLoadingRef.current = false;
    }
  }, [templates]);

  function choose(key: string, rev: number) {
    setSel({ key, rev });
    setMsg('');
    void ensureTemplates();
  }

  const chosen = sel && templates ? (templates.find((t) => t.key === sel.key && t.rev === sel.rev) ?? templates.find((t) => t.key === sel.key)) : null;

  async function create() {
    if (!sel || creating) return;
    setCreating(true);
    setMsg('');
    try {
      const r = await createItasChecklist({ ticketId, templateKey: sel.key, templateRev: sel.rev, head, by: by.trim() });
      if (r.ok) onCreated();
      else {
        setMsg(r.error);
        onFail(r);
      }
    } catch {
      setMsg('만들지 못했어요 — 잠시 뒤 다시 해 주세요.');
      console.warn('[itas-checklist] create_failed');
    } finally {
      setCreating(false);
    }
  }

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!creating) {
      onClose();
    }
  });

  if (!mounted) return null;
  const upd = (k: keyof ChecklistHead, v: string) => setHead((h) => ({ ...h, [k]: v }));
  const pickKeys = new Set((picks ?? []).map((p) => `${p.key}#${p.rev}`));

  return createPortal(
    <div
      className="modal-overlay open"
      {...overlay}
    >
      <div className="modal itas-ck-dialog" role="dialog" aria-label="점검표 만들기">
        <h2>📋 점검표 만들기</h2>
        <div className="itas-ck-dialog-grid">
          <div className="itas-ck-side">
            <h3>추천</h3>
            {picks === null && <div className="itas-ck-loading">접수 글로 양식을 고르는 중이에요…</div>}
            {picks && picks.length === 0 && <div className="itas-ck-note">추천할 양식이 없어요 — 아래 전체 양식에서 골라 주세요.</div>}
            {picks && picks.length > 0 && (
              <ul className="itas-ck-recs">
                {picks.map((p, i) => (
                  <li key={`${p.key}#${p.rev}`}>
                    <button
                      type="button"
                      className={`itas-ck-card${sel?.key === p.key && sel.rev === p.rev ? ' is-on' : ''}`}
                      onClick={() => choose(p.key, p.rev)}
                    >
                      <div className="itas-ck-card-head">
                        <span className="itas-ck-card-title">{p.title}</span>
                        <span className="itas-ck-card-rank">추천 {i + 1}</span>
                      </div>
                      {p.why.length > 0 && (
                        <div className="itas-ck-card-why">
                          {p.why.map((w) => (
                            <span key={w} className="itas-sim-tag">
                              {w}
                            </span>
                          ))}
                        </div>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <details
              className="itas-ck-all"
              onToggle={(e) => {
                if ((e.currentTarget as HTMLDetailsElement).open) void ensureTemplates();
              }}
            >
              <summary>전체 양식 보기</summary>
              {!templates && <div className="itas-ck-loading">불러오는 중이에요…</div>}
              {templates && (
                <ul className="itas-ck-recs">
                  {templates
                    .filter((t) => !pickKeys.has(`${t.key}#${t.rev}`))
                    .map((t) => (
                      <li key={`${t.key}#${t.rev}`}>
                        <button
                          type="button"
                          className={`itas-ck-card${sel?.key === t.key && sel.rev === t.rev ? ' is-on' : ''}`}
                          onClick={() => choose(t.key, t.rev)}
                        >
                          <div className="itas-ck-card-head">
                            <span className="itas-ck-card-title">{t.title}</span>
                          </div>
                        </button>
                      </li>
                    ))}
                </ul>
              )}
            </details>

            <div className="itas-ck-heads">
              <label>
                업체명
                <input value={head.vendor} maxLength={60} onChange={(e) => upd('vendor', e.target.value)} />
              </label>
              <label>
                점검일
                <input value={head.date} maxLength={20} onChange={(e) => upd('date', e.target.value)} />
              </label>
              <label>
                담당자
                <input value={head.person} maxLength={20} onChange={(e) => upd('person', e.target.value)} />
              </label>
              <small>비워 두면 종이에 빈 줄</small>
            </div>
            {msg && (
              <div className="itas-ck-err" role="alert">
                {msg}
              </div>
            )}
          </div>

          <div className="itas-ck-preview">
            {chosen ? (
              <ChecklistPaper body={chosen.body} head={head} />
            ) : (
              <div className="itas-ck-preview-empty">{sel ? '양식을 불러오는 중이에요…' : '왼쪽에서 양식을 고르면 종이가 여기에 보여요.'}</div>
            )}
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={creating}>
            닫기
          </button>
          <button type="button" className="btn" onClick={() => void create()} disabled={!sel || creating}>
            {creating ? '만드는 중…' : '만들기'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
