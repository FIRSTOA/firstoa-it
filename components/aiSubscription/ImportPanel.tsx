'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import { previewAiReceipts, saveAiReceipts } from '@/app/ai-subscription/actions';
import { AI_PARSE_FAIL_TEXT, AI_PASTE_MAX_BYTES, type AiPreview } from '@/lib/aiSubscription/types';
import { callAction, typedBy } from './aiSubShared';
import CollectStatusBar from './CollectStatusBar';
import ImportPreview from './ImportPreview';
import PromptCopyBox from './PromptCopyBox';
import type { AiSubData } from './useAiSubscription';

const FILE_MAX = 5 * 1024 * 1024;
const YMD = 'yyyy-mm-dd';

/** 고른 파일 → 글. 엑셀은 첫 시트만 CSV 로(날짜는 2026-12-03 꼴, 숫자는 통화 기호 없이) */
async function fileToText(file: File): Promise<string> {
  if (/\.xlsx$/i.test(file.name)) {
    const XLSX = await import('xlsx');
    // 날짜 글자는 읽을 때 정해짐 — 읽기에도 dateNF 를 줘야 2026-12-03 꼴이 됨
    const book = XLSX.read(await file.arrayBuffer(), { type: 'array', dateNF: YMD, cellNF: true });
    const sheet = book.Sheets[book.SheetNames[0]];
    if (!sheet) return '';
    for (const [ref, cell] of Object.entries(sheet)) {
      // `$20.00` 처럼 꾸며 보이는 숫자 칸은 숫자 그대로(날짜 칸은 빼고) — 안 그러면 금액을 못 읽음
      if (!ref.startsWith('!') && cell?.t === 'n' && !XLSX.SSF.is_date(String(cell.z ?? 'General'))) cell.w = String(cell.v);
    }
    return XLSX.utils.sheet_to_csv(sheet, { dateNF: YMD });
  }
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    // 엑셀이 저장한 한글 CSV
    return new TextDecoder('euc-kr').decode(buf);
  }
}

type Note = { tone: 'good' | 'warn' | 'bad'; text: string };
type Shown = { text: string; preview: AiPreview; picks: Set<string> };

/**
 * 영수증 넣기 — ① 어사이드에 시키기 → ② 답 붙여 넣기 → ③ 미리보기·저장.
 * 미리보기한 글과 지금 글이 다르면 저장을 막음(서버도 지문으로 한 번 더 확인). 저장에 실패하면 어디까지 들어갔는지 모르므로 미리보기부터 다시 —
 * 이미 들어간 영수증은 "같음"으로 나와 두 번 들어가지 않음.
 */
export default function ImportPanel({ data, onDash, onCheck }: { data: AiSubData; onDash: () => void; onCheck: () => void }) {
  const { batches, today, fx, reload } = data;
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState<'' | 'file' | 'preview' | 'save'>('');
  /** 두 번 눌림 막기 — state 는 다음 그리기에야 바뀌므로 ref 로 */
  const busyRef = useRef(false);
  const [shown, setShown] = useState<Shown | null>(null);
  const [again, setAgain] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [saved, setSaved] = useState<{ lines: string[]; check: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function exclusive(kind: 'file' | 'preview' | 'save', run: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(kind);
    try {
      await run();
    } finally {
      busyRef.current = false;
      setBusy('');
    }
  }

  function changeText(v: string) {
    setText(v);
    setFileName('');
    setNote(null);
    setSaved(null);
  }

  function pickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // 같은 파일을 다시 골라도 읽히게
    e.target.value = '';
    if (!file) return;
    if (!/\.(json|txt|csv|xlsx)$/i.test(file.name)) {
      setNote({ tone: 'bad', text: '.json · .txt · .csv · .xlsx 파일만 읽을 수 있어요.' });
      return;
    }
    if (file.size > FILE_MAX) {
      setNote({ tone: 'bad', text: '파일이 너무 커요(5MB까지) — 기간을 나눠서 넣어 주세요.' });
      return;
    }
    void exclusive('file', async () => {
      try {
        const t = await fileToText(file);
        changeText(t);
        if (t.trim()) setFileName(file.name);
        else setNote({ tone: 'bad', text: '파일이 비어 있어요.' });
      } catch {
        setNote({ tone: 'bad', text: '파일을 읽지 못했어요 — 파일을 열어 내용을 복사해 붙여 넣어 주세요.' });
      }
    });
  }

  function runPreview() {
    const t = text;
    setNote(null);
    setSaved(null);
    if (!t.trim()) {
      setNote({ tone: 'bad', text: AI_PARSE_FAIL_TEXT.empty });
      return;
    }
    if (new TextEncoder().encode(t).length > AI_PASTE_MAX_BYTES) {
      setNote({ tone: 'bad', text: AI_PARSE_FAIL_TEXT.too_large });
      return;
    }
    void exclusive('preview', async () => {
      const r = await callAction(() => previewAiReceipts(t), '미리보기를 하지 못했어요');
      if (!r.ok) {
        setShown(null);
        setNote({ tone: 'bad', text: r.error });
        return;
      }
      setAgain(false);
      setShown({ text: t, preview: r.preview, picks: new Set(r.preview.rows.filter((x) => x.pickable && x.defaultPick).map((x) => x.key)) });
    });
  }

  const stale = shown !== null && (again || shown.text !== text);
  const picked = shown ? shown.preview.rows.filter((r) => r.pickable && shown.picks.has(r.key)) : [];
  const pickableCount = shown ? shown.preview.rows.filter((r) => r.pickable).length : 0;
  // 같은 묶음을 또 올릴 까닭이 없으면 막음. 다만 지난번 저장이 중간에 멈춰 "모았음" 표시를 못 남긴 묶음이면 열어 둠(서버가 한 번 더 저장하라고 안내함)
  const sameBatches = shown ? batches.filter((b) => b.fingerprint === shown.preview.fingerprint) : [];
  const unfinished =
    sameBatches.length > 0 && sameBatches.every((b) => b.counts.incomplete === 1) && !shown?.preview.warnings.includes('outcome_not_completed');
  const nothingNew = shown !== null && shown.preview.alreadyUploaded !== null && picked.length === 0 && !unfinished;

  function save() {
    if (!shown || stale || nothingNew) return;
    const { text: t, preview } = shown;
    const picks = picked.map((r) => ({ key: r.key, expectedUpdatedAt: r.verdict === 'changed' ? (r.existing?.updatedAt ?? null) : null }));
    const check = picked.filter((r) => r.verdict === 'check').length;
    setNote(null);
    void exclusive('save', async () => {
      const r = await callAction(() => saveAiReceipts({ text: t, picks, fingerprint: preview.fingerprint, by: typedBy() }), '저장됐는지 알 수 없어요');
      if (!r.ok) {
        setAgain(true);
        setNote({
          tone: r.code === 'stale' ? 'warn' : 'bad',
          text: r.code === 'network' ? `${r.error} 붙여 넣은 글은 그대로 있어요 — [미리보기]를 다시 하면 이미 저장된 영수증은 "같음"으로 나와요.` : r.error,
        });
        // 일부만 들어갔을 수 있는 실패 — 목록·모은 상태를 맞춤
        if (r.code !== 'stale') void reload();
        return;
      }
      const lines = [
        r.inserted > 0 ? `새로 ${r.inserted}건` : '',
        r.updated > 0 ? `고침 ${r.updated}건` : '',
        r.alreadyThere > 0 ? `그 사이 다른 사람이 먼저 넣음 ${r.alreadyThere}건` : '',
        r.conflicted > 0 ? `그 사이 다른 사람이 고쳐서 안 건드림 ${r.conflicted}건` : '',
      ].filter(Boolean);
      setSaved({ lines, check });
      setShown(null);
      setAgain(false);
      setText('');
      setFileName('');
      void reload();
    });
  }

  const saveLabel =
    busy === 'save'
      ? '저장 중…'
      : picked.length > 0
        ? `${picked.length}건 저장`
        : pickableCount === 0
          ? '새 영수증 없음 — 모았다고 기록'
          : '고른 것 없이 — 모았다고만 기록';

  return (
    <>
      <CollectStatusBar batches={batches} today={today} />
      <p className="ais-only-m ais-phonehint">💻 영수증 넣기는 PC 에서 하는 걸 추천해요 — 긴 글을 복사해 붙여 넣어야 해요.</p>

      <section className="panel ais-panel" aria-labelledby="ais-step1">
        <h2 id="ais-step1" className="ais-step">
          <span aria-hidden="true">①</span> 어사이드에 시키기 <small className="ais-dim">(손으로 넣을 때 — 평소엔 매일 자동 받기가 해요)</small>
        </h2>
        <PromptCopyBox today={today} everCollected={batches.length > 0} />
      </section>

      <section className="panel ais-panel" aria-labelledby="ais-step2">
        <h2 id="ais-step2" className="ais-step">
          <span aria-hidden="true">②</span> 어사이드가 준 답 붙여 넣기
        </h2>
        <textarea
          className="nt-input ais-paste"
          value={text}
          onChange={(e) => changeText(e.target.value)}
          disabled={busy !== ''}
          rows={8}
          spellCheck={false}
          placeholder="어사이드가 준 답을 처음부터 끝까지 복사해서 여기에 붙여 넣어 주세요."
          aria-label="어사이드가 준 답"
        />
        <div className="ais-copyrow">
          <button type="button" className={`btn ${shown && !stale ? 'btn-ghost' : 'btn-primary'}`} disabled={busy !== '' || !text.trim()} onClick={runPreview}>
            {busy === 'preview' ? '읽는 중…' : stale ? '🔍 미리보기 다시' : '🔍 미리보기'}
          </button>
          <button type="button" className="btn btn-ghost" disabled={busy !== ''} onClick={() => fileRef.current?.click()}>
            {busy === 'file' ? '파일 여는 중…' : '📎 파일 고르기'}
          </button>
          <input ref={fileRef} type="file" accept=".json,.txt,.csv,.xlsx" hidden onChange={pickFile} />
          {text && busy === '' ? (
            <button type="button" className="btn btn-ghost" onClick={() => changeText('')}>
              비우기
            </button>
          ) : null}
          <span className="ais-copied">{fileName ? `📎 ${fileName} 을(를) 읽었어요` : ''}</span>
        </div>
        <p className="ais-help">미리보기는 아무것도 저장하지 않아요. 붙여 넣은 글 원문도 저장하지 않고, 정리한 영수증만 남겨요. 엑셀은 첫 시트만 읽어요.</p>
        {note ? (
          <p className={`nt-note tone-${note.tone}`} role="alert">
            {note.text}
          </p>
        ) : null}
        {saved ? (
          <div className="nt-note tone-good ais-saved" role="status">
            <b>✓ 저장했어요</b> — {saved.lines.length > 0 ? saved.lines.join(' · ') : '새로 넣은 영수증은 없고, 모았다고 기록했어요'}
            {saved.check > 0 ? <div>확인 필요한 영수증이 있어요(고른 것 중 {saved.check}건) — 숫자에는 들어갔으니 한 번 봐 주세요.</div> : null}
            <div className="ais-savedbtns">
              <button type="button" className="btn btn-primary" onClick={onDash}>
                📊 대시보드 보기
              </button>
              {saved.check > 0 ? (
                <button type="button" className="btn btn-ghost" onClick={onCheck}>
                  확인 필요 보기
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>

      {shown ? (
        <section className={`panel ais-panel${stale ? ' is-stale' : ''}`} aria-labelledby="ais-step3">
          <h2 id="ais-step3" className="ais-step">
            <span aria-hidden="true">③</span> 확인하고 저장
          </h2>
          {stale ? (
            <p className="nt-note tone-warn" role="status">
              {again ? '[미리보기]를 다시 해 주세요 — 아래는 지난 미리보기예요.' : '글이 바뀌었어요 — [미리보기]를 다시 해야 저장할 수 있어요.'}
            </p>
          ) : null}
          <ImportPreview preview={shown.preview} picks={shown.picks} locked={stale || busy !== ''} fx={fx} onPicks={(picks) => setShown({ ...shown, picks })} />
          <div className="ais-savebar">
            <button type="button" className="btn btn-primary" disabled={busy !== '' || stale || nothingNew} onClick={save}>
              {saveLabel}
            </button>
            <span className="ais-help">
              {nothingNew
                ? '이미 올린 묶음이고 고른 영수증이 없어요 — 저장할 것이 없어요.'
                : unfinished && picked.length === 0
                  ? '지난번 저장이 끝까지 못 가서 "모았음" 표시가 없어요 — 한 번 더 저장하면 표시돼요.'
                  : picked.length < pickableCount
                    ? `고르지 않은 ${pickableCount - picked.length}건은 저장하지 않아요.`
                    : ''}
            </span>
          </div>
        </section>
      ) : null}
    </>
  );
}
