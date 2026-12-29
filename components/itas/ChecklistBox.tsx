'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  confirmItasChecklist,
  getItasChecklist,
  listItasChecklists,
  updateItasChecklistHead,
  voidItasChecklist,
} from '@/app/itas/checklistActions';
import type { ChecklistFail } from '@/lib/itas/checklist';
import type { ChecklistFull, ChecklistHead, ChecklistListRow } from '@/lib/itas/checklists/types';
import ChecklistPaper from './ChecklistPaper';
import ChecklistPickDialog from './ChecklistPickDialog';
import { useOverlayClose } from '@/lib/useOverlayClose';

/**
 * ITAS ⑥-a 상세 오른쪽 "📋 점검표" 상자 — 목록은 열 때 1번 + 🔄 + 쓰기 뒤에만 읽음(폴링·setInterval·revalidatePath 0).
 * 확정한 것만 인쇄·링크·공유. 인쇄 = 공개 주소(/checklist?id=…&print=1)를 새 탭으로 열기(PrintOnOpen 이 한 장 맞춤 + window.print).
 * ④⑤ 이관이 생기면 제목을 "🚚 이관·점검표" 로 바꿈. 로그에는 [itas-checklist] + code 만(업체·이름·글 0).
 */
const ACTOR_KEY = 'firstoa-it.itas-actor'; // 처리 폼과 같은 이름 기억 칸

function stateLabel(r: ChecklistListRow): { text: string; cls: string } {
  if (r.state === 'confirmed') return { text: '확정', cls: ' is-ok' };
  if (r.state === 'void') return { text: '지움', cls: '' };
  return r.source === 'ai' ? { text: 'AI 초안', cls: ' is-ai' } : { text: '만드는 중', cls: '' };
}

function kstDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric' });
}

function toRow(c: ChecklistFull): ChecklistListRow {
  const { ticketId: _t, body: _b, ...row } = c;
  void _t;
  void _b;
  return row;
}

function publicUrl(id: string, print: boolean): string {
  return `${window.location.origin}/checklist?id=${encodeURIComponent(id)}${print ? '&print=1' : ''}`;
}

/** 미리 보기·머리 고치기 창 — 한 장 읽어서 종이로 보여 줌 */
function ViewDialog({
  row,
  by,
  onClose,
  onSaved,
  onFail,
}: {
  row: ChecklistListRow;
  by: string;
  onClose: () => void;
  onSaved: (c: ChecklistFull) => void;
  onFail: (f: ChecklistFail) => void;
}) {
  const [full, setFull] = useState<ChecklistFull | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [head, setHead] = useState<ChecklistHead>(row.head);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const r = await getItasChecklist(row.id);
        if (!alive) return;
        if (r.ok) {
          setFull(r.checklist);
          setHead(r.checklist.head);
        } else setLoadErr(r.error);
      } catch {
        if (alive) setLoadErr('점검표를 못 읽었어요 — 닫고 다시 열어 주세요.');
        console.warn('[itas-checklist] view_read_failed');
      }
    })();
    return () => {
      alive = false;
    };
  }, [row.id]);

  const cur = full ?? null;
  const editable = (cur?.state ?? row.state) !== 'void';
  const changed = cur ? head.vendor !== cur.head.vendor || head.date !== cur.head.date || head.person !== cur.head.person : false;

  async function saveHead() {
    if (!cur || saving) return;
    if (!by.trim()) {
      setMsg('이름을 먼저 적어 주세요(점검표 상자의 "내 이름" 칸).');
      return;
    }
    setSaving(true);
    setMsg('');
    try {
      const r = await updateItasChecklistHead({ id: cur.id, expectedUpdatedAt: cur.updatedAt, by: by.trim(), head });
      if (r.ok) {
        setFull(r.checklist);
        setHead(r.checklist.head);
        onSaved(r.checklist);
        setMsg('머리 칸을 저장했어요');
      } else {
        onFail(r);
        setMsg(r.error);
      }
    } catch {
      setMsg('저장하지 못했어요 — 잠시 뒤 다시 해 주세요.');
      console.warn('[itas-checklist] head_save_failed');
    } finally {
      setSaving(false);
    }
  }

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!saving) {
      onClose();
    }
  });

  if (!mounted) return null;
  const upd = (k: keyof ChecklistHead, v: string) => setHead((h) => ({ ...h, [k]: v }));
  return createPortal(
    <div
      className="modal-overlay open"
      {...overlay}
    >
      <div className="modal itas-ck-dialog" role="dialog" aria-label="점검표 미리 보기">
        <h2>📋 {row.title}</h2>
        <div className="itas-ck-dialog-grid">
          <div className="itas-ck-side">
            <div className="itas-ck-heads">
              <label>
                업체명
                <input value={head.vendor} maxLength={60} onChange={(e) => upd('vendor', e.target.value)} disabled={!editable} />
              </label>
              <label>
                점검일
                <input value={head.date} maxLength={20} onChange={(e) => upd('date', e.target.value)} disabled={!editable} />
              </label>
              <label>
                담당자
                <input value={head.person} maxLength={20} onChange={(e) => upd('person', e.target.value)} disabled={!editable} />
              </label>
              <small>비워 두면 종이에 빈 줄이 나와요. 본문은 고칠 수 없어요(새로 만들어 주세요).</small>
            </div>
            {msg && <div className="itas-ck-note">{msg}</div>}
          </div>
          <div className="itas-ck-preview">
            {cur ? (
              <ChecklistPaper body={cur.body} head={head} aiDraft={cur.source === 'ai' && cur.state !== 'confirmed'} />
            ) : (
              <div className="itas-ck-preview-empty">{loadErr || '불러오는 중이에요…'}</div>
            )}
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
            닫기
          </button>
          {editable && (
            <button type="button" className="btn" onClick={() => void saveHead()} disabled={!changed || saving}>
              {saving ? '저장 중…' : '머리 칸 저장'}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default function ChecklistBox({ ticketId }: { ticketId: string }) {
  const [rows, setRows] = useState<ChecklistListRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [noTable, setNoTable] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [busyId, setBusyId] = useState('');
  const [showVoid, setShowVoid] = useState(false);
  const [by, setBy] = useState('');
  const [picking, setPicking] = useState(false);
  const [viewing, setViewing] = useState<ChecklistListRow | null>(null);
  const startedRef = useRef('');

  useEffect(() => {
    try {
      setBy(window.localStorage.getItem(ACTOR_KEY) ?? '');
    } catch {
      /* 저장소를 못 쓰는 브라우저 — 매번 적기 */
    }
  }, []);
  function changeBy(v: string) {
    setBy(v);
    try {
      window.localStorage.setItem(ACTOR_KEY, v);
    } catch {
      /* 무시 */
    }
  }

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const r = await listItasChecklists(ticketId);
      if (r.ok) {
        setRows(r.rows);
        setNoTable(false);
      } else {
        setNoTable(r.code === 'no_table');
        setErr(r.code === 'no_table' ? '' : r.error);
      }
    } catch {
      setErr('점검표 목록을 못 읽었어요 — 🔄 로 다시 해 보세요.');
      console.warn('[itas-checklist] list_failed');
    } finally {
      setLoading(false);
    }
  }, [ticketId]);

  // 열 때 한 번(같은 접수로 다시 그려져도 안 다시 읽음)
  useEffect(() => {
    if (startedRef.current === ticketId) return;
    startedRef.current = ticketId;
    void reload();
  }, [ticketId, reload]);

  const swapRow = useCallback((c: ChecklistFull) => {
    const next = toRow(c);
    setRows((list) => (list ? list.map((r) => (r.id === next.id ? next : r)) : list));
  }, []);

  const onFail = useCallback(
    (f: ChecklistFail) => {
      if (f.code === 'no_table') {
        setNoTable(true);
        return;
      }
      setErr(f.error);
      if (f.code === 'conflict' || f.code === 'bad_state' || f.code === 'not_found') void reload();
    },
    [reload],
  );

  async function act(kind: 'confirm' | 'void', r: ChecklistListRow) {
    if (busyId) return;
    if (!by.trim()) {
      setErr('이름을 먼저 적어 주세요 — 위 "내 이름" 칸이에요.');
      return;
    }
    if (kind === 'void' && !window.confirm('이 점검표를 지울까요? (기록은 남고 목록에서 흐리게 접혀요)')) return;
    setBusyId(r.id);
    setErr('');
    setNote('');
    try {
      const input = { id: r.id, expectedUpdatedAt: r.updatedAt, by: by.trim() };
      const res = kind === 'confirm' ? await confirmItasChecklist(input) : await voidItasChecklist(input);
      if (res.ok) swapRow(res.checklist);
      else onFail(res);
    } catch {
      setErr('저장하지 못했어요 — 잠시 뒤 다시 해 주세요.');
      console.warn('[itas-checklist] write_failed');
    } finally {
      setBusyId('');
    }
  }

  function print(r: ChecklistListRow) {
    // 새 탭 = 공개 점검표 + ?print=1 (글꼴 로드·한 장 맞춤 뒤 저절로 인쇄 창)
    // 'noopener' 를 셋째 인자로 주면 열려도 늘 null 이 와서 "막혔어요"가 잘못 뜸 → 연 뒤 opener 를 끊음(같은 사이트 주소)
    const w = window.open(publicUrl(r.id, true), '_blank');
    if (!w) {
      setErr('새 탭이 막혔어요 — 팝업을 허용하거나 [링크 복사] 로 열어 주세요.');
      return;
    }
    try {
      w.opener = null;
    } catch {
      /* 끊지 못해도 같은 사이트 주소라 괜찮음 */
    }
  }
  async function copyLink(r: ChecklistListRow) {
    try {
      await navigator.clipboard.writeText(publicUrl(r.id, false));
      setNote('링크를 복사했어요 — 로그인 없이 열리고 업체명·점검 단계만 보여요.');
      setErr('');
    } catch {
      setErr('복사하지 못했어요 — [🖨 인쇄]로 연 탭의 주소를 복사해 주세요.');
    }
  }
  async function share(r: ChecklistListRow) {
    const url = publicUrl(r.id, false);
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: r.title, url });
        return;
      }
      await copyLink(r);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      await copyLink(r);
    }
  }

  const live = (rows ?? []).filter((r) => r.state !== 'void');
  const voided = (rows ?? []).filter((r) => r.state === 'void');

  return (
    <div className="panel itas-ck">
      <div className="itas-ck-title">
        <h3>📋 점검표</h3>
        <div className="itas-ck-actions">
          <button type="button" className="btn btn-ghost" onClick={() => void reload()} disabled={loading} aria-label="다시 읽기">
            🔄
          </button>
          <button type="button" className="btn" onClick={() => setPicking(true)} disabled={noTable}>
            📋 점검표 만들기
          </button>
        </div>
      </div>

      {noTable && <div className="itas-ck-err">SQL B1 을 먼저 실행해야 점검표를 쓸 수 있어요.</div>}
      {err && (
        <div className="itas-ck-err" role="alert">
          {err}
        </div>
      )}
      {note && <div className="itas-ck-note">{note}</div>}

      <label className="itas-ck-note">
        내 이름(확정·지우기에 남아요){' '}
        <input
          value={by}
          maxLength={20}
          onChange={(e) => changeBy(e.target.value)}
          placeholder="예: 홍길동"
          style={{ font: 'inherit', padding: '3px 8px', border: '1px solid var(--ink-300)', borderRadius: 6, width: 120 }}
        />
      </label>

      {loading && !rows && <div className="itas-ck-loading">점검표를 읽는 중이에요…</div>}
      {rows && live.length === 0 && !noTable && <div className="itas-ck-empty">아직 만든 점검표가 없어요.</div>}

      {live.length > 0 && (
        <ul className="itas-ck-list">
          {live.map((r) => (
            <Item
              key={r.id}
              r={r}
              busy={busyId === r.id}
              onConfirm={() => void act('confirm', r)}
              onVoid={() => void act('void', r)}
              onView={() => setViewing(r)}
              onPrint={() => print(r)}
              onCopy={() => void copyLink(r)}
              onShare={() => void share(r)}
            />
          ))}
        </ul>
      )}

      {voided.length > 0 && (
        <>
          <button type="button" className="btn btn-ghost" onClick={() => setShowVoid((v) => !v)}>
            {showVoid ? '지운 것 접기' : `지운 것 ${voided.length}개 보기`}
          </button>
          {showVoid && (
            <ul className="itas-ck-list">
              {voided.map((r) => (
                <Item key={r.id} r={r} busy={false} onView={() => setViewing(r)} />
              ))}
            </ul>
          )}
        </>
      )}

      {picking && (
        <ChecklistPickDialog
          ticketId={ticketId}
          by={by}
          onClose={() => setPicking(false)}
          onCreated={() => {
            setPicking(false);
            void reload();
          }}
          onFail={onFail}
        />
      )}
      {viewing && (
        <ViewDialog
          key={viewing.id}
          row={rows?.find((r) => r.id === viewing.id) ?? viewing}
          by={by}
          onClose={() => setViewing(null)}
          onSaved={swapRow}
          onFail={onFail}
        />
      )}
    </div>
  );
}

function Item({
  r,
  busy,
  onConfirm,
  onVoid,
  onView,
  onPrint,
  onCopy,
  onShare,
}: {
  r: ChecklistListRow;
  busy: boolean;
  onConfirm?: () => void;
  onVoid?: () => void;
  onView: () => void;
  onPrint?: () => void;
  onCopy?: () => void;
  onShare?: () => void;
}) {
  const st = stateLabel(r);
  const headText = [r.head.vendor, r.head.date, r.head.person].filter(Boolean).join(' · ');
  const who = r.state === 'confirmed' ? `${r.confirmedBy} 확정` : `${r.createdBy} 만듦`;
  return (
    <li className={`itas-ck-item${r.state === 'void' ? ' is-void' : ''}`}>
      <span className="itas-ck-name">{r.title}</span>
      <span className={`itas-ck-state${st.cls}`}>{st.text}</span>
      <span className="itas-ck-meta">{[headText, `${who} ${kstDate(r.state === 'confirmed' && r.confirmedAt ? r.confirmedAt : r.createdAt)}`].filter(Boolean).join(' — ')}</span>
      <div className="itas-ck-actions">
        {r.state === 'draft' && (
          <>
            <button type="button" className="btn btn-ghost" onClick={onConfirm} disabled={busy}>
              확정
            </button>
            <button type="button" className="btn btn-ghost" onClick={onView} disabled={busy}>
              미리 보기
            </button>
            <button type="button" className="btn btn-ghost" onClick={onVoid} disabled={busy}>
              지우기
            </button>
          </>
        )}
        {r.state === 'confirmed' && (
          <>
            <button type="button" className="btn btn-ghost" onClick={onPrint} disabled={busy}>
              🖨 인쇄
            </button>
            <button type="button" className="btn btn-ghost" onClick={onCopy} disabled={busy}>
              🔗 링크 복사
            </button>
            <button type="button" className="btn btn-ghost" onClick={onShare} disabled={busy}>
              📱 공유
            </button>
            <button type="button" className="btn btn-ghost" onClick={onView} disabled={busy}>
              머리 고치기
            </button>
            <button type="button" className="btn btn-ghost" onClick={onVoid} disabled={busy}>
              지우기
            </button>
          </>
        )}
        {r.state === 'void' && (
          <button type="button" className="btn btn-ghost" onClick={onView}>
            보기
          </button>
        )}
      </div>
    </li>
  );
}
