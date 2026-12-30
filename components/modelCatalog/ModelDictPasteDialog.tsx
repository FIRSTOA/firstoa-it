'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { saveModelDictBatch } from '@/app/model-catalog/dictActions';
import {
  MODEL_DICT_PASTE_MAX,
  PASTE_PROBLEM_TEXT,
  parseModelDictPaste,
} from '@/lib/inventory/modelDictPaste';
import { useOverlayClose } from '@/lib/useOverlayClose';
import './modelDictPaste.css';

/**
 * 모델 사전 여러 줄 붙여넣기 창 — `모델명, 품목, 인치` 를 줄마다 붙여 넣어 한 번에 앱 사전(it_model_dict)에 넣습니다.
 * 구글시트 호출 0 · 값 검사는 순수 파서(lib/inventory/modelDictPaste.ts)가 미리 보여 주고, 서버가 줄마다 다시 검사합니다.
 * 저장하고 남은(실패·시간 모자람) 줄은 입력칸에 그대로 남겨 다시 눌러 볼 수 있게 합니다.
 * 바깥 클릭 닫기는 useOverlayClose + 적던 글이 있으면(dirty) 무시. 폴링 0.
 */

const BY_KEY = 'it_model_dict_by';

type Props = { onClose: () => void; onSaved: () => void };

export default function ModelDictPasteDialog({ onClose, onSaved }: Props) {
  const [mounted, setMounted] = useState(false);
  const [text, setText] = useState('');
  const [by, setBy] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [report, setReport] = useState<string[]>([]);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    try {
      setBy(window.localStorage.getItem(BY_KEY) ?? '');
    } catch {
      /* 저장소를 못 쓰는 브라우저 — 빈 칸 */
    }
  }, []);

  const parsed = useMemo(() => parseModelDictPaste(text), [text]);
  const good = parsed.rows.filter((r) => r.problem === '');
  const bad = parsed.rows.length - good.length;
  const byClean = by.trim().slice(0, 50);
  const dirty = text.trim() !== '';

  const overlay = useOverlayClose(() => {
    if (!busy && !dirty) onClose();
  });

  async function submit() {
    if (busy) return;
    if (good.length === 0) {
      setMsg('저장할 수 있는 줄이 없어요.');
      return;
    }
    if (byClean === '') {
      setMsg('쓰는 분 이름을 적어 주세요(누가 정했는지 남겨요).');
      return;
    }
    setBusy(true);
    setMsg('');
    setReport([]);
    try {
      window.localStorage.setItem(BY_KEY, byClean);
    } catch {
      /* 기억 못 해도 저장은 진행 */
    }
    try {
      const r = await saveModelDictBatch({
        lines: good.map((g) => ({ model: g.model, item: g.item, inch: g.inch })),
        by: byClean,
      });
      if (!r.ok) {
        setMsg(r.message);
        return;
      }
      const keep: string[] = [];
      const lines: string[] = [];
      let ok = 0;
      let exists = 0;
      r.outcomes.forEach((o, i) => {
        const g = good[i];
        if (o.status === 'ok') ok += 1;
        else if (o.status === 'exists') {
          exists += 1;
          lines.push(`이미 앱에 있어요(안 바꿈): ${g.model}`);
        } else if (o.status === 'failed') {
          lines.push(`못 넣음: ${g.model} — ${o.message}`);
          keep.push(`${g.model}\t${g.item}\t${g.inch}`);
        } else {
          lines.push(`시간이 모자라 못 함: ${g.model}`);
          keep.push(`${g.model}\t${g.item}\t${g.inch}`);
        }
      });
      // 문제 있는 줄(미리보기에서 빨갛던 것)도 지우지 않고 남깁니다 — 고쳐서 다시 넣을 수 있게
      for (const p of parsed.rows) if (p.problem !== '') keep.push(`${p.model}\t${p.item}\t${p.inch}`);
      setReport([`✅ ${ok}줄 넣었어요${exists ? ` · 이미 있어서 건너뜀 ${exists}줄` : ''}`, ...lines]);
      setText(keep.join('\n'));
      if (ok > 0) onSaved();
    } catch {
      setMsg('서버에 닿지 못했어요 — 적은 글은 그대로 두었어요. 다시 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  }

  if (!mounted) return null;

  return createPortal(
    <div className="modal-overlay open spec-dialog-overlay mdp-overlay" {...overlay}>
      <div className="modal mdp-modal" role="dialog" aria-label="여러 줄 붙여넣기">
        <h2>📋 인치 여러 줄 붙여넣기</h2>
        <div className="mdp-lead">
          한 줄에 <b>모델명, 품목, 인치</b> — 칸 사이는 <b>탭 또는 쉼표</b>(공백은 안 돼요). 품목은 모니터·노트북.
          <br />
          예: <code>OO-24F390, 모니터, 24</code> · 앱에만 저장돼요(구글시트에는 안 써요). 이미 있는 모델은 안 덮어써요.
        </div>
        <textarea
          className="mdp-text"
          value={text}
          disabled={busy}
          spellCheck={false}
          placeholder={'모델명, 품목, 인치\n한 줄에 한 모델'}
          onChange={(e) => setText(e.target.value)}
        />
        {parsed.tooMany ? (
          <div className="mdp-note mdp-warn">한 번에 {MODEL_DICT_PASTE_MAX}줄까지만 받아요 — 앞 {MODEL_DICT_PASTE_MAX}줄만 보여요. 나머지는 이번 저장 뒤 다시 붙여 넣어 주세요.</div>
        ) : null}

        {parsed.rows.length > 0 ? (
          <div className="mdp-tablewrap">
            <table className="mdp-table">
              <thead>
                <tr>
                  <th>모델명</th>
                  <th>품목</th>
                  <th>인치</th>
                  <th>상태</th>
                </tr>
              </thead>
              <tbody>
                {parsed.rows.map((r) => (
                  <tr key={r.line} className={r.problem ? 'mdp-bad' : ''}>
                    <td>{r.model || '(없음)'}</td>
                    <td>{r.item}</td>
                    <td>{r.inch}</td>
                    <td>{r.problem ? `저장에서 빠져요 — ${PASTE_PROBLEM_TEXT[r.problem]}` : '넣을 수 있어요'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {report.length > 0 ? (
          <div className="mdp-note mdp-report">
            {report.map((l, i) => (
              <div key={i}>{l}</div>
            ))}
          </div>
        ) : null}
        {msg ? <div className="mdp-note mdp-warn" role="alert">{msg}</div> : null}

        <label className="mdp-label" htmlFor="mdp-by">
          쓰는 분 이름
        </label>
        <input
          id="mdp-by"
          className="mdp-input"
          value={by}
          disabled={busy}
          maxLength={50}
          placeholder="이름 (꼭 적어 주세요)"
          autoComplete="off"
          onChange={(e) => setBy(e.target.value)}
        />

        <div className="mdp-count">
          넣을 수 있는 줄 {good.length}
          {bad > 0 ? ` · 빠지는 줄 ${bad}` : ''}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            닫기
          </button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={busy}>
            {busy ? '저장하는 중…' : `저장 (${good.length}줄)`}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
