'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { RenamePreview, RenamePreviewPair, RenameResult } from '@/app/model-catalog/renameActions';
import {
  MODEL_RENAME_DEVICE_MAX,
  MODEL_RENAME_PAIR_MAX,
  RENAME_WARN_TEXT,
  renamePairLines,
  type RenameGroup,
  type RenameLineInput,
} from '@/lib/inventory/modelRename';
import { useOverlayClose } from '@/lib/useOverlayClose';
import './modelRename.css';

/**
 * 모델명 통일 창 — "옛 이름 → 새 이름" 짝을 붙여 넣고, 미리 보기를 확인한 뒤 IT 재고 기기 모델명을 한꺼번에 바꿉니다.
 * 이 창은 값 검사를 하지 않습니다 — 부모가 서버에서 받아 온 미리 보기 결과를 그리기만 합니다(서버와 어긋나지 않게).
 * 비슷한 이름 후보는 부모가 화면이 가진 목록으로 계산해 `findGroups` 로 넘깁니다(서버 호출 0).
 * 바깥 클릭 닫기는 useOverlayClose + 적던 글이 있으면(dirty) 무시. 폴링 0.
 */

const BY_KEY = 'it_model_dict_by';

type DictLine = { model: string; item: string; inch: string };

export type ModelRenameDialogProps = {
  onClose: () => void;
  /** 하나라도 바뀌었을 때 부모가 품목 목록을 1번 다시 읽음 */
  onSaved: () => void;
  /** 비슷한 이름 묶음(서버 호출 0 — 화면이 가진 목록으로) */
  findGroups: (wide: boolean) => RenameGroup<RenameLineInput>[];
  /** 서버 미리 보기. 실패 시 error 글 */
  onPreview: (pairsText: string) => Promise<{ ok: true; preview: RenamePreview } | { ok: false; error: string }>;
  /** 서버 저장(ack = 인치가 비는 것을 알고 있다는 확인) */
  onSave: (args: {
    pairsText: string;
    ack: boolean;
    by: string;
  }) => Promise<{ ok: true; result: RenameResult } | { ok: false; error: string }>;
  /** 사전에 먼저 넣기 = 기존 saveModelDictBatch 를 부름 */
  onAddToDict: (args: { lines: DictLine[]; by: string }) => Promise<{ ok: boolean; message: string }>;
  /** 로그인 이름이 있으면 넘김(없으면 칸에 직접) */
  loginName?: string;
};

function sumCategories(p: RenamePreviewPair): string {
  return p.byCategory.map((c) => `${c.category} ${c.count}`).join(' · ');
}

export default function ModelRenameDialog({
  onClose,
  onSaved,
  findGroups,
  onPreview,
  onSave,
  onAddToDict,
  loginName,
}: ModelRenameDialogProps) {
  const [mounted, setMounted] = useState(false);
  const [text, setText] = useState('');
  const [wide, setWide] = useState(false);
  const [by, setBy] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [preview, setPreview] = useState<RenamePreview | null>(null);
  const [previewedText, setPreviewedText] = useState('');
  const [ack, setAck] = useState(false);
  const [result, setResult] = useState<RenameResult | null>(null);
  const [dictNote, setDictNote] = useState('');
  const [copied, setCopied] = useState(false);
  const [changedAny, setChangedAny] = useState(false);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (loginName) {
      setBy(loginName);
      return;
    }
    try {
      setBy(window.localStorage.getItem(BY_KEY) ?? '');
    } catch {
      /* 저장소를 못 쓰는 브라우저 — 빈 칸 */
    }
  }, [loginName]);

  const groups = useMemo(() => (mounted ? findGroups(wide) : []), [mounted, findGroups, wide]);
  const byClean = by.trim().slice(0, 50);
  const dirty = text.trim() !== '';
  const stale = preview !== null && previewedText !== text;
  const lossPairs = preview ? preview.pairs.filter((p) => p.inchLoss > 0) : [];
  const hasLoss = lossPairs.length > 0;
  // 사전에 넣을 줄은 서버가 짝 전체에서 모아 줍니다(같은 모델이 두 번 안 들어가게)
  const dictLines: DictLine[] = preview ? preview.dictLines : [];

  const overlay = useOverlayClose(() => {
    // close() 를 거쳐야 "저장됐으면 목록 다시 읽기"가 바깥 클릭에도 걸립니다(아래 close 주석)
    if (!busy && !dirty) close();
  });

  function close() {
    if (busy) return;
    // ★ onSaved() 를 **먼저** — 부모는 onClose() 안에서 "저장됐나" 표시를 보고 목록을 다시 읽습니다.
    //   순서를 뒤집으면 저장하고 닫아도 옛 모델명이 그대로 보입니다(2026-12-31 품질실).
    if (changedAny) onSaved();
    onClose();
  }

  function addPairs(lines: string[]) {
    const cur = text.replace(/\s+$/, '');
    setText((cur ? `${cur}\n` : '') + lines.join('\n'));
  }

  async function runPreview() {
    if (busy) return;
    if (text.trim() === '') {
      setMsg('짝 목록을 먼저 적어 주세요.');
      return;
    }
    setBusy(true);
    setMsg('');
    setResult(null);
    setCopied(false);
    try {
      const r = await onPreview(text);
      if (!r.ok) {
        setMsg(r.error);
        return;
      }
      setPreview(r.preview);
      setPreviewedText(text);
      setAck(false);
    } catch {
      setMsg('서버에 닿지 못했어요 — 적은 글은 그대로 두었어요. 다시 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  }

  async function addDict() {
    if (busy || dictLines.length === 0) return;
    if (byClean === '') {
      setMsg('쓰는 분 이름을 적어 주세요(누가 정했는지 남겨요).');
      return;
    }
    setBusy(true);
    setMsg('');
    try {
      const r = await onAddToDict({ lines: dictLines, by: byClean });
      setDictNote(r.message);
      if (!r.ok) setMsg(r.message);
    } catch {
      setMsg('서버에 닿지 못했어요. 다시 눌러 주세요.');
      setBusy(false);
      return;
    }
    setBusy(false);
    // 사전에 넣은 뒤 미리 보기를 다시 해서 인치 빨강이 풀렸는지 서버 값으로 확인
    try {
      setBusy(true);
      const r = await onPreview(text);
      if (r.ok) {
        setPreview(r.preview);
        setPreviewedText(text);
        setAck(false);
      }
    } catch {
      /* 미리 보기를 다시 눌러 확인하게 둠 */
    } finally {
      setBusy(false);
    }
  }

  /** 못 누르는 까닭 — 단추 위에 한 줄로 보여 줌(단추는 늘 눌림) */
  function whyNot(): string {
    if (!preview) return '먼저 [미리 보기]를 눌러 확인해 주세요.';
    if (stale) return '짝 목록이 바뀌었어요 — [미리 보기]를 다시 눌러 주세요.';
    if (preview.devices === 0) return '바꿀 기기가 없어요.';
    if (hasLoss && !ack) return '인치가 비는 것을 알고 있다는 칸을 체크해 주세요(또는 위의 [사전에 먼저 넣기]).';
    if (byClean === '') return '쓰는 분 이름을 적어 주세요.';
    return '';
  }

  async function submit() {
    if (busy) return;
    const why = whyNot();
    if (why) {
      setMsg(why);
      return;
    }
    setBusy(true);
    setMsg('');
    try {
      window.localStorage.setItem(BY_KEY, byClean);
    } catch {
      /* 기억 못 해도 저장은 진행 */
    }
    try {
      const r = await onSave({ pairsText: text, ack, by: byClean });
      if (!r.ok) {
        setMsg(r.error);
        return;
      }
      setResult(r.result);
      setPreview(null);
      setAck(false);
      if (r.result.done > 0) setChangedAny(true);
    } catch {
      setMsg('서버에 닿지 못했어요 — 적은 글은 그대로 두었어요. 결과가 확실하지 않으니 다시 [미리 보기]로 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  async function copyResult() {
    if (!result) return;
    // 되돌릴 근거라 바뀐 줄이 핵심 — 못 한 줄도 같이 담습니다(남은 줄 `left` 는 뺌)
    const rows: string[] = ['자산번호\t옛 이름\t새 이름\t결과'];
    const WORD: Record<string, string> = { done: '바뀜', unchanged: '이미 그 이름', failed: '못 함', skipped: '건너뜀' };
    for (const r of result.rows) {
      const word = WORD[r.status];
      if (!word) continue;
      rows.push(`${r.assetId}\t${r.old}\t${r.next}\t${word}${r.message ? ` — ${r.message}` : ''}`);
    }
    try {
      await navigator.clipboard.writeText(rows.join('\n'));
      setCopied(true);
    } catch {
      setMsg('복사하지 못했어요 — 아래 표를 직접 드래그해서 복사해 주세요.');
    }
  }

  if (!mounted) return null;

  const why = whyNot();

  return createPortal(
    <div className="modal-overlay open spec-dialog-overlay mrn-overlay" {...overlay}>
      <div className="modal mrn-modal" role="dialog" aria-label="모델명 통일">
        <h2>🔤 모델명 통일</h2>
        <div className="mrn-lead">
          같은 기기인데 점·띄어쓰기·대소문자만 다르게 적힌 모델명을 하나로 모아요. IT 재고 기기의 <b>모델명이 바뀌어요</b>(구글시트에는 안 써요).
        </div>

        <div className="mrn-sec">
          <div className="mrn-sec-head">
            <b>① 비슷한 이름 찾기</b>
            <label className="mrn-check">
              <input type="checkbox" checked={wide} onChange={(e) => setWide(e.target.checked)} disabled={busy} /> 더 넓게 찾기(하이픈·괄호도 무시)
            </label>
          </div>
          {groups.length === 0 ? (
            <div className="mrn-empty">지금 화면에서 비슷하게 갈라진 이름이 없어요.</div>
          ) : (
            <>
              <ul className="mrn-groups">
                {groups.map((g) => (
                  <li key={`${g.category}|${g.key}`}>
                    <span className="mrn-g-text">
                      <b>{g.category}</b> {g.target.model} <span className="mrn-dim">{g.target.total}대</span> ←{' '}
                      {g.others.map((o) => `${o.model} ${o.total}대`).join(', ')}
                    </span>
                    <button type="button" className="btn btn-ghost mrn-mini" disabled={busy} onClick={() => addPairs(renamePairLines(g))}>
                      넣기
                    </button>
                  </li>
                ))}
              </ul>
              <div className="mrn-allrow">
                <button
                  type="button"
                  className="btn btn-ghost mrn-mini"
                  disabled={busy}
                  onClick={() => addPairs(groups.flatMap((g) => renamePairLines(g)))}
                >
                  전부 아래에 넣기
                </button>
              </div>
            </>
          )}
          <div className="mrn-hint">이 목록은 지금 화면이 가진 값으로 만들어요 — 서버를 안 불러요. 모을 이름은 추천일 뿐이니 아래 칸에서 고쳐도 돼요.</div>
        </div>

        <div className="mrn-sec">
          <b>② 짝 목록</b> <span className="mrn-dim">(한 줄에 하나 · 최대 {MODEL_RENAME_PAIR_MAX}줄)</span>
          <textarea
            className="mrn-text"
            value={text}
            disabled={busy}
            spellCheck={false}
            placeholder={'15Z90S-GAP76ML → 15Z90S-G.AP76ML\n24mk430h-b → 24MK430H-B'}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="mrn-hint">탭·쉼표·→ 로 나눠요. 엑셀에서 두 칸을 복사해 붙여도 돼요. 공백으로는 안 나눠요(모델명에 공백이 있어서).</div>
          <div className="mrn-allrow">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={runPreview}>
              {busy ? '확인하는 중…' : '🔍 미리 보기'}
            </button>
          </div>
        </div>

        {preview ? (
          <div className="mrn-sec">
            <b>③ 미리 보기</b>
            {stale ? <div className="mrn-note mrn-warn">짝 목록이 바뀌었어요 — [미리 보기]를 다시 눌러 주세요.</div> : null}
            <div className="mrn-summary">
              모두 {preview.pairs.length}개 짝 · 바꿀 기기 <b>{preview.devices}대</b>
              {preview.tooManyDevices ? ` (한 번에 ${MODEL_RENAME_DEVICE_MAX}대까지라 앞 ${MODEL_RENAME_DEVICE_MAX}대만 먼저 바꿔요 — 끝나면 다시 미리 보기)` : ''}
            </div>
            <ul className="mrn-pairs">
              {preview.pairs.map((p, i) => {
                const loss = p.inchLoss > 0;
                return (
                  <li key={i} className={loss ? 'mrn-bad' : p.warns.length > 0 || p.inchChange > 0 ? 'mrn-yellow' : ''}>
                    <div className="mrn-p-main">
                      <span className="mrn-p-names">
                        {p.old} → {p.next}
                      </span>
                      <span className="mrn-dim">
                        {p.already > 0 ? `${p.hit}대 중 ${p.devices}대만 바뀜` : `${p.hit}대`}
                        {p.byCategory.length > 0 ? ` (${sumCategories(p)})` : ''}
                      </span>
                    </div>
                    {loss ? (
                      <div className="mrn-p-line">
                        🔴 {p.next} 은(는) 모델 사전에 없어요 — 바꾸면 {p.inchLoss}대의 인치가 빕니다(모니터면 사양도 제조사만 남아요).
                      </div>
                    ) : null}
                    {p.inchChange > 0 ? <div className="mrn-p-line">🟡 {p.inchChange}대는 인치가 지금과 다른 값이 돼요.</div> : null}
                    {p.newHit > 0 && p.already === 0 ? (
                      <div className="mrn-p-line">🟡 새 이름을 지금 쓰는 기기가 {p.newHit}대 있어요(합쳐져요).</div>
                    ) : null}
                    {p.warns.map((w) => (
                      <div key={w} className="mrn-p-line">
                        🟡 {RENAME_WARN_TEXT[w]}
                      </div>
                    ))}
                    {p.blockedDup > 0 ? (
                      <div className="mrn-p-line">⚠ 자산번호가 겹친 {p.blockedDup}대는 못 바꿔요 — 🔢 자산번호 바꾸기 로 먼저 고쳐 주세요.</div>
                    ) : null}
                    {p.blockedNoId > 0 ? <div className="mrn-p-line">⚠ 자산번호가 빈 {p.blockedNoId}대는 못 바꿔요.</div> : null}
                  </li>
                );
              })}
            </ul>
            {/* 서버가 거절한 줄 — 저장은 요청째 막히므로 고치거나 지워야 합니다 */}
            {preview.problems.length > 0 ? (
              <ul className="mrn-pairs">
                {preview.problems.map((q, i) => (
                  <li key={`q${i}`} className="mrn-bad">
                    <div className="mrn-p-main">
                      <span className="mrn-p-names">
                        {q.old || '(빈 칸)'} → {q.next || '(빈 칸)'}
                      </span>
                      <span className="mrn-dim">{q.line}번째 줄</span>
                    </div>
                    <div className="mrn-p-line">🔴 이 줄 때문에 저장이 안 돼요 — {q.message}</div>
                  </li>
                ))}
              </ul>
            ) : null}

            {preview.sample.length > 0 ? (
              <details className="mrn-sample">
                <summary>▸ 바뀔 기기 {preview.sample.length}대 보기</summary>
                <div className="mrn-tablewrap">
                  <table className="mrn-table">
                    <thead>
                      <tr>
                        <th>자산번호</th>
                        <th>품목</th>
                        <th>옛 이름</th>
                        <th>새 이름</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.sample.map((s, i) => (
                        <tr key={i}>
                          <td>{s.assetId}</td>
                          <td>{s.category}</td>
                          <td>{s.old}</td>
                          <td>{s.next}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            ) : null}

            {hasLoss ? (
              <div className="mrn-lossbox">
                <div>
                  🔴 인치가 비는 짝이 {lossPairs.length}개 있어요. 먼저 모델 사전에 새 이름을 넣으면 인치가 그대로 이어져요.
                </div>
                <button type="button" className="btn btn-ghost" disabled={busy || dictLines.length === 0} onClick={addDict}>
                  ① 사전에 먼저 넣기 ({dictLines.length}종)
                </button>
                {dictNote ? <div className="mrn-hint">{dictNote}</div> : null}
                <label className="mrn-check mrn-ack">
                  <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} disabled={busy} /> 인치가 비는 것을 알고 있어요
                </label>
              </div>
            ) : null}
          </div>
        ) : null}

        {result ? (
          <div className="mrn-note mrn-report">
            <div>
              ✅ {result.done}대 바꿨어요
              {result.unchanged > 0 ? ` · ${result.unchanged}대는 이미 그 이름` : ''}
              {result.failed > 0 ? ` · ${result.failed}대 못 함` : ''}
              {result.skipped > 0 ? ` · ${result.skipped}대 건너뜀` : ''}
              {result.left > 0 ? ` · ${result.left}대는 남았어요(다시 미리 보기 → 저장)` : ''}
            </div>
            {result.stopped ? (
              <div className="mrn-p-line">🔴 중간에 멈췄어요 — 남은 기기는 안 건드렸어요. 잠시 뒤 다시 [미리 보기]부터 해 주세요.</div>
            ) : null}
            {result.warnings.map((w, i) => (
              <div key={`w${i}`} className="mrn-p-line">
                🟡 {w}
              </div>
            ))}
            {result.rows
              .filter((r) => r.status === 'failed' || r.status === 'skipped')
              .slice(0, 20)
              .map((f, i) => (
                <div key={i}>
                  못 함: {f.assetId} — {f.message}
                </div>
              ))}
            {result.rows.length > 0 ? (
              <div className="mrn-allrow">
                <button type="button" className="btn btn-ghost mrn-mini" onClick={copyResult}>
                  📋 결과 복사
                </button>
                {copied ? <span className="mrn-dim"> 복사했어요 — 되돌릴 때 쓰는 종이예요. 어딘가에 붙여 두세요.</span> : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {msg ? (
          <div className="mrn-note mrn-warn" role="alert">
            {msg}
          </div>
        ) : null}

        <label className="mrn-label" htmlFor="mrn-by">
          쓰는 분 이름
        </label>
        <input
          id="mrn-by"
          className="mrn-input"
          value={by}
          disabled={busy || !!loginName}
          maxLength={50}
          placeholder="이름 (꼭 적어 주세요)"
          autoComplete="off"
          onChange={(e) => setBy(e.target.value)}
        />

        {why && preview ? <div className="mrn-why">{why}</div> : null}
        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>
            {result || changedAny ? '닫기' : '취소'}
          </button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={busy}>
            {busy ? '처리하는 중…' : '② 이름 통일하기'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
