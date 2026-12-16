'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { gubunFromLabel } from '@/lib/inventory/gubunRule';
import {
  SPEC_SLOTS,
  SPEC_TEXT_MAX,
  normalizeSlot,
  parseSpecPaste,
  planSpecEdit,
  splitSpecLabel,
  type SpecPatch,
  type SpecSlot,
  upperSpecInput,
} from '@/lib/inventory/specLabel';

/**
 * 사양(PC라벨) 편집기 — 여섯 칸(CPU·세대·RAM·SSD·HDD·그래픽) 또는 6조각이 아니면 글자 한 칸.
 * 부모는 onChange 로 결과만 받음: label = 시트에 쓸 글자(칸마다 normalizeSlot 결과로 만든 것 — 서버 planSpecEdit 과 같은 규칙),
 * error = 쉬운 말 오류(있으면 저장 막기). before 가 바뀌면 부모가 key 를 바꿔 다시 만들 것.
 */
export type SpecEditorResult = {
  label: string;
  error: string | null;
  changed: boolean;
  change: string;
  touchesGrade: boolean;
};

type Props = {
  /** 시트의 지금 사양 글자(B칸) — '' 면 새로 적기 */
  before: string;
  /** 처음부터 넣어 둘 제안 값(확인서 출고 값 등) — before 와 다른 칸만 "제안"으로 표시 */
  initialPatch?: SpecPatch;
  disabled?: boolean;
  /**
   * 품목(노트북·데스크탑)을 넘기면 여섯 칸 아래에 "구분: U5고사노 (사양으로 자동 계산)"을 보여 줌 — 보여 주기만, 구분을 적는 칸은 없음.
   * 안 넘기면(확인서 쪽 등) 지금과 같음.
   */
  category?: string;
  /** 시트가 지금 가진 구분(A칸). 지금 사양으로 계산한 값과 다르면 흐린 안내 */
  sheetGubun?: string;
  /** true 면 여섯 칸을 하나도 안 적은 것은 오류가 아님(label '' · changed false) — 입고 창처럼 사양 없이도 저장되는 곳 */
  allowBlank?: boolean;
  onChange: (r: SpecEditorResult) => void;
};

const SLOT_LABEL: Record<SpecSlot, string> = {
  CPU: 'CPU',
  세대: '세대',
  RAM: 'RAM(GB)',
  SSD: 'SSD(GB)',
  HDD: 'HDD',
  그래픽: '그래픽',
};
const SLOT_PLACEHOLDER: Record<SpecSlot, string> = {
  CPU: 'U5',
  세대: '225',
  RAM: '16',
  SSD: '512',
  HDD: 'X',
  그래픽: '내장',
};
const GPU_CHOICES = ['내장', 'ARC', '3060', '1660S', '4060'];

export default function SpecSlotsEditor({ before, initialPatch, disabled, category, sheetGubun, allowBlank, onChange }: Props) {
  const listId = useId();
  const beforeParts = useMemo(() => splitSpecLabel(before), [before]);
  const slotMode = beforeParts !== null;

  // 칸마다 사람이 친 글자(정리 전). 제안 값은 before 와 다를 때만 미리 넣음
  const [raw, setRaw] = useState<string[]>(() => {
    const base = beforeParts ? [...beforeParts] : [];
    if (beforeParts && initialPatch) {
      SPEC_SLOTS.forEach((slot, i) => {
        const v = initialPatch[slot];
        if (v === undefined) return;
        const n = normalizeSlot(slot, v);
        const cleaned = 'value' in n ? n.value : v;
        if (cleaned !== beforeParts[i]) base[i] = cleaned;
      });
    }
    return base;
  });
  const [text, setText] = useState(before);

  const suggested = useMemo(() => {
    const set = new Set<number>();
    if (beforeParts && initialPatch) {
      SPEC_SLOTS.forEach((slot, i) => {
        const v = initialPatch[slot];
        if (v === undefined) return;
        const n = normalizeSlot(slot, v);
        const cleaned = 'value' in n ? n.value : v;
        if (cleaned !== beforeParts[i]) set.add(i);
      });
    }
    return set;
    // 처음 한 번만 — 이후 사람이 고쳐도 "제안" 표시는 유지
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 칸마다: 안 건드린 칸(처음 글자와 똑같음)은 그대로, 고친 칸만 normalizeSlot
  const computed = useMemo(() => {
    if (slotMode && beforeParts) {
      const parts: string[] = [];
      const changedIdx = new Set<number>();
      let slotError: string | null = null;
      SPEC_SLOTS.forEach((slot, i) => {
        if (raw[i] === beforeParts[i]) {
          parts.push(beforeParts[i]);
          return;
        }
        const r = normalizeSlot(slot, raw[i] ?? '');
        if ('error' in r) {
          if (!slotError) slotError = r.error;
          parts.push(raw[i] ?? '');
          return;
        }
        parts.push(r.value);
        if (r.value !== beforeParts[i]) changedIdx.add(i);
      });
      return { label: parts.join('/'), parts, changedIdx, slotError: slotError as string | null };
    }
    return { label: text, parts: null as string[] | null, changedIdx: new Set<number>(), slotError: null as string | null };
  }, [slotMode, beforeParts, raw, text]);

  const result = useMemo<SpecEditorResult>(() => {
    if (allowBlank && slotMode && !before.trim() && (computed.parts ?? []).every((p) => p.trim() === '')) {
      return { label: '', error: null, changed: false, change: '', touchesGrade: false };
    }
    if (computed.slotError) {
      return { label: computed.label, error: computed.slotError, changed: true, change: '', touchesGrade: false };
    }
    const plan = planSpecEdit(before, computed.label);
    if (!plan.ok) {
      return { label: computed.label, error: plan.error, changed: true, change: '', touchesGrade: false };
    }
    return {
      label: plan.label,
      error: null,
      changed: !plan.same,
      change: plan.change,
      touchesGrade: plan.touchesGrade,
    };
  }, [computed, before, allowBlank, slotMode]);

  useEffect(() => {
    onChange(result);
    // onChange 는 부모가 매번 새로 만들 수 있어 deps 에서 뺌 — 결과가 바뀔 때만 알림
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result.label, result.error, result.changed]);

  const setSlot = (i: number, v: string) => setRaw((prev) => prev.map((p, k) => (k === i ? upperSpecInput(v) : p)));

  // 빗금 한 줄 붙여넣기 — 미리 보여 주고 [넣기] 를 눌러야 여섯 칸에 값만 채움(저장 아님)
  const [pasteText, setPasteText] = useState('');
  const paste = useMemo(() => (pasteText.trim() ? parseSpecPaste(pasteText) : null), [pasteText]);
  const pastePreview = useMemo(() => {
    if (!paste || !paste.ok) return null;
    const pieces = upperSpecInput(pasteText.replace(/[／⁄]/g, '/')).trim().split('/');
    return SPEC_SLOTS.map((slot, i) => {
      const part = paste.parts[i];
      if (part === '') return `${slot} (안 건드림)`;
      const typed = (pieces[i] ?? '').replace(/\s+/g, '');
      return typed !== part ? `${slot} ${typed}→${part}` : `${slot} ${part}`;
    }).join(' · ');
  }, [paste, pasteText]);
  const applyPaste = () => {
    if (!paste || !paste.ok) return;
    setRaw((prev) => prev.map((p, i) => (paste.parts[i] === '' ? p : paste.parts[i])));
    setPasteText('');
  };

  const previewAfter = (() => {
    if (!result.changed) return null;
    if (computed.parts && beforeParts) {
      return computed.parts.map((p, i) => (
        <span key={i}>
          {i > 0 ? '/' : ''}
          {computed.changedIdx.has(i) || p !== beforeParts[i] ? <b>{p || '빈칸'}</b> : p}
        </span>
      ));
    }
    return <b>{computed.label}</b>;
  })();

  // 구분 미리보기 — gubunFromLabel(시트 A 수식 사본)로 계산만 함
  const gubunCat = category === '노트북' || category === '데스크탑' ? category : null;
  const gubunAfter = gubunCat && !result.error ? gubunFromLabel(gubunCat, result.label) : null;
  const gubunBefore = gubunCat ? gubunFromLabel(gubunCat, before) : '';
  const sheetGubunText = String(sheetGubun ?? '').trim();
  const sheetDiffers = gubunCat !== null && sheetGubun !== undefined && sheetGubunText !== gubunBefore;

  return (
    <div className="spec-editor">
      {slotMode && (
        <div className="spec-paste">
          <label className="spec-paste-label" htmlFor={`${listId}-paste`}>
            📋 빗금으로 한 번에
          </label>
          <div className="spec-paste-row">
            <input
              id={`${listId}-paste`}
              value={pasteText}
              disabled={disabled}
              placeholder="i5/12/16/256/x/내장"
              autoComplete="off"
              autoCapitalize="off"
              onChange={(e) => setPasteText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyPaste();
                }
              }}
            />
            <button type="button" className="chip" disabled={disabled || !paste || !paste.ok} onClick={applyPaste}>
              넣기
            </button>
          </div>
          {paste && !paste.ok && (
            <div className="spec-paste-error" style={{ color: 'var(--red-600)' }}>
              {paste.error}
            </div>
          )}
          {pastePreview && <div className="spec-paste-preview">{pastePreview}</div>}
        </div>
      )}
      {slotMode ? (
        <div className="spec-slots">
          {SPEC_SLOTS.map((slot, i) => {
            const changed = (raw[i] ?? '') !== (beforeParts?.[i] ?? '');
            return (
              <div key={slot} className={`spec-slot${changed ? ' changed' : ''}`}>
                <label>
                  {SLOT_LABEL[slot]}
                  {suggested.has(i) ? ' (제안)' : ''}
                </label>
                <input
                  value={raw[i] ?? ''}
                  disabled={disabled}
                  inputMode={slot === 'RAM' || slot === 'SSD' ? 'numeric' : 'text'}
                  list={slot === '그래픽' ? listId : undefined}
                  placeholder={SLOT_PLACEHOLDER[slot]}
                  autoComplete="off"
                  onChange={(e) => setSlot(i, e.target.value)}
                />
                {slot === 'HDD' && (
                  <button
                    type="button"
                    className="chip"
                    disabled={disabled}
                    onClick={() => setSlot(i, 'X')}
                    title="HDD 없음은 X 로 적어요"
                  >
                    X(없음)
                  </button>
                )}
              </div>
            );
          })}
          <datalist id={listId}>
            {GPU_CHOICES.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </div>
      ) : (
        <div className="spec-text">
          <label>사양(PC라벨) 글자</label>
          <input
            value={text}
            disabled={disabled}
            maxLength={SPEC_TEXT_MAX}
            autoComplete="off"
            onChange={(e) => setText(e.target.value)}
          />
          <div className="sub">칸 수가 달라 통째로 고쳐요 — 시트에 적힌 글자 그대로 저장돼요.</div>
        </div>
      )}

      <div className="spec-preview" aria-live="polite">
        {before.trim() ? before : '(비어 있음)'} → {previewAfter ?? <span>바뀐 곳 없음</span>}
      </div>
      {gubunCat && (
        <div className="rcv-gubun" aria-live="polite" style={{ fontSize: '12.5px', color: 'var(--ink-700, #334155)' }}>
          구분:{' '}
          {gubunAfter === null ? (
            <span style={{ color: 'var(--ink-400)' }}>(사양 칸을 확인해 주세요)</span>
          ) : result.changed && gubunBefore !== gubunAfter ? (
            <>
              {gubunBefore || '(비어 있음)'} → <b>{gubunAfter || '(비어 있음)'}</b>
            </>
          ) : (
            <b>{gubunAfter || '(비어 있음)'}</b>
          )}{' '}
          <span style={{ color: 'var(--ink-400)' }}>(사양으로 자동 계산)</span>
        </div>
      )}
      {sheetDiffers && (
        <div className="rcv-gubun-note" style={{ fontSize: '11.5px', color: 'var(--ink-400)' }}>
          시트 지금 구분 {sheetGubunText || '(비어 있음)'} — 계산이 멈춘 줄일 수 있어요
        </div>
      )}
      {result.error && <div className="spec-error" style={{ color: 'var(--red-600)', fontSize: '12px', marginTop: '4px' }}>{result.error}</div>}
      {slotMode && !before.trim() && (
        <div className="sub">비워 두면 사양 칸은 시트에 안 써요. 적을 때는 여섯 칸을 모두(없으면 X) 적어 주세요.</div>
      )}
    </div>
  );
}
