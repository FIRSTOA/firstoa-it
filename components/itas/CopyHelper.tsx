'use client';

import { useEffect, useRef, useState } from 'react';
import { copyFields } from '@/lib/itas/rules';
import type { ItasWork } from '@/lib/itas/types';

type Props = {
  /** 저장된 처리 값(폼에 적는 중인 값이 아님) */
  work: ItasWork;
  side: 'app' | 'sheet';
  /** 폼에 저장 안 한 변경이 있음 — 복사 값은 저장된 값이라 안내 */
  dirty: boolean;
  /** 시트 [그 줄 열기] 주소(시트 줄이 있을 때) */
  sheetUrl?: string | null;
  /** 앱 접수에 적힌 원격 시트 줄 번호(표시용) */
  csSheetRow?: number | null;
  /** 이 상자를 펼친 이유(CS 로 저절로 못 간 경우 — 설계 M34). 앱 쪽 상자에만 */
  why?: string;
};

/**
 * [CS 앱에 붙일 값]·[시트에 붙일 값] — 칸마다 값 + [복사]. 글 모양은 rules.ts copyFields 한 곳.
 * 복사는 navigator.clipboard.writeText, 안 되면(아이폰 홈 화면 앱 등) 글을 골라 둔 칸을 보여 줌.
 */
export default function CopyHelper({ work, side, dirty, sheetUrl, csSheetRow, why }: Props) {
  const { fields, all } = copyFields(work, side);
  const [done, setDone] = useState('');
  const [manual, setManual] = useState<{ label: string; text: string } | null>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (manual) {
      areaRef.current?.focus();
      areaRef.current?.select();
    }
  }, [manual]);
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );

  async function copy(label: string, text: string) {
    setManual(null);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no-clipboard');
      await navigator.clipboard.writeText(text);
      setDone(label);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setDone(''), 1800);
    } catch {
      setManual({ label, text });
    }
  }

  const title = side === 'app' ? 'CS 앱에 붙일 값' : '시트에 붙일 값';
  return (
    <div className="panel">
      <h3 style={{ margin: '0 0 6px', fontSize: 14 }}>📋 {title}</h3>
      {why && (
        <div className="itas-note" style={{ fontWeight: 700 }}>
          {why}
        </div>
      )}
      <div className="itas-note">
        {side === 'app'
          ? 'CS 앱 접수의 IT 처리 칸에 순서대로 붙여 넣어 주세요. 처리여부는 CS 앱에서 고르는 칸이라 복사 대신 값만 알려 드려요.'
          : '\'IT AS접수\' 시트 그 줄의 처리여부·처리자·처리내용 칸에 붙여 넣어 주세요. 칸이 서로 붙어 있지 않아 한 번에 붙이기는 만들지 않았어요(옆 칸을 덮을 수 있어서).'}
        {dirty ? ' — 아래 값은 저장된 값이에요. 방금 적은 변경은 [저장] 뒤에 반영돼요.' : ' 붙여 넣은 값이 다음 받기 때 같아지면 목록 \'CS 반영\'이 "✓ 들어감"으로 바뀌어요.'}
      </div>
      <div className="itas-copy">
        {fields.map((f) => (
          <div key={f.label} className="itas-copy-row">
            <b>{f.label}</b>
            <span>{f.value || '(비어 있음)'}</span>
            {f.copy ? (
              <button type="button" className="btn btn-ghost" disabled={!f.value} onClick={() => void copy(f.label, f.value)}>
                {done === f.label ? '✓ 복사됨' : '복사'}
              </button>
            ) : (
              <span className="itas-note">{f.value ? `"${f.value}" 를 고르세요` : '비워 두세요'}</span>
            )}
          </div>
        ))}
      </div>
      <div className="itas-form-row" style={{ marginTop: 8 }}>
        <button type="button" className="btn btn-primary" disabled={!all} onClick={() => void copy('__all', all)}>
          {done === '__all' ? '✓ 복사됨' : '한 번에 복사'}
        </button>
        {side === 'sheet' && sheetUrl && (
          <a className="btn btn-ghost" href={sheetUrl} target="_blank" rel="noopener noreferrer">
            그 줄 열기 ↗
          </a>
        )}
      </div>
      {side === 'sheet' && sheetUrl && <div className="itas-note">줄이 움직였을 수 있어요 — 업체·접수 시각을 확인하고 붙여 넣으세요.</div>}
      {side === 'app' && csSheetRow ? <div className="itas-note">CS 앱 접수에 적힌 원격 시트 줄: {csSheetRow}행(참고)</div> : null}
      {manual && (
        <label className="itas-form" style={{ marginTop: 8 }}>
          <span>복사가 안 돼요 — 아래 글을 직접 골라 복사해 주세요({manual.label === '__all' ? '한 번에' : manual.label})</span>
          <textarea ref={areaRef} readOnly value={manual.text} rows={4} onFocus={(e) => e.currentTarget.select()} />
        </label>
      )}
    </div>
  );
}
