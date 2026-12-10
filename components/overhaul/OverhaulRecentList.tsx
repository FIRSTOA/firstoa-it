'use client';

import { useState } from 'react';
import type { OverhaulRecordView, OverhaulVoidInput } from '@/lib/overhaulSpec/types';
import { OVERHAUL_FIELD_MAX } from '@/lib/overhaulSpec/config';
import { OhBadge } from './OverhaulRowsTable';
import { shortDate, type Tone } from './ohTypes';

const MIRROR_BADGE: Partial<Record<OverhaulRecordView['mirrorState'], { text: string; tone: Tone }>> = {
  done: { text: '시트 적음', tone: 'good' },
  pending: { text: '시트 못 적음', tone: 'warn' },
  writing: { text: '시트 쓰는 중', tone: 'warn' },
  conflict: { text: '시트 칸 다름', tone: 'bad' },
  error: { text: '시트 못 적음', tone: 'bad' },
};
const RETRY_STATES = new Set(['pending', 'writing', 'conflict', 'error']);
const VOID_REASONS = ['잘못 붙여 넣음', '자산번호 잘못', '중복', '시험'];

function summaryOf(r: OverhaulRecordView): string {
  const spec = r.specLabel || (r.specUnknown.length ? `사양 미정(${r.specUnknown.join('·')} ?)` : '사양 없음');
  return [r.category, r.gubun, spec].filter(Boolean).join(' · ');
}

/**
 * 최근 기록(60일·100건) — 접힌 목록. 날짜·자산번호·요약·작업자 + [취소](이유·이름 필수, 진짜 삭제 없음) + 거울 못 적은 것 🔁.
 * 원문은 응답에 없음. 취소·🔁 뒤에는 위(OverhaulPage)가 판을 다시 읽음(onChanged).
 */
export default function OverhaulRecentList({
  records,
  mirrorOn,
  defaultName,
  onVoid,
  onRetry,
  onChanged,
}: {
  records: OverhaulRecordView[];
  mirrorOn: boolean;
  defaultName: string;
  onVoid: (input: OverhaulVoidInput) => Promise<{ ok: true; sheetRowLeft: boolean } | { ok: false; error: string; conflict?: boolean }>;
  onRetry: (id: string) => Promise<string>;
  onChanged: () => void;
}) {
  const [target, setTarget] = useState<OverhaulRecordView | null>(null);
  const [reason, setReason] = useState('');
  const [by, setBy] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState('');
  const [retrying, setRetrying] = useState('');

  const open = (r: OverhaulRecordView) => {
    setTarget(r);
    setReason('');
    setBy(defaultName);
    setError('');
    setConflict(false);
  };

  const submit = async () => {
    if (!target || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await onVoid({ id: target.id, updatedAt: target.updatedAt, reason: reason.trim(), by: by.trim() });
      if (res.ok) {
        setNotice(`${target.assetId} 기록을 취소했어요${res.sheetRowLeft ? ' — 오버홀 시트에 적힌 줄은 사람이 직접 지워 주세요(앱은 시트 줄을 안 지워요).' : '.'}`);
        setTarget(null);
        onChanged();
      } else {
        setError(res.error);
        setConflict(!!res.conflict);
      }
    } catch {
      setError('취소 중에 끊겼어요. 🔄 다시 읽기로 취소됐는지 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const retry = async (r: OverhaulRecordView) => {
    if (retrying) return;
    setRetrying(r.id);
    try {
      setNotice(`${r.assetId}: ${await onRetry(r.id)}`);
    } finally {
      setRetrying('');
    }
  };

  const canSubmit = !!reason.trim() && !!by.trim() && !busy;

  return (
    <details className="oh-recent">
      <summary>최근 기록 {records.length}건 (60일 · 최대 100건)</summary>
      {notice ? <div className="oh-band">{notice}</div> : null}
      {records.length === 0 ? (
        <div className="empty-state">
          <div>🗂️</div>
          최근 60일 안에 저장된 오버홀 기록이 없어요.
        </div>
      ) : (
        <table className="m-cards oh-table oh-recent-table">
          <thead>
            <tr>
              <th data-m="badge" data-label="날짜">
                날짜
              </th>
              <th data-m="title">자산번호</th>
              <th data-m="sub">요약</th>
              <th data-m="inline" data-label="작업자">
                작업자
              </th>
              <th data-m="inline" data-label="상태">
                상태
              </th>
              <th data-m="actions" data-label="취소">
                취소
              </th>
            </tr>
          </thead>
          <tbody>
            {records.map((r) => {
              const mb = MIRROR_BADGE[r.mirrorState];
              return (
                <tr key={r.id} className="oh-row">
                  <td>{r.overhaulDate ? shortDate(r.overhaulDate) : '-'}</td>
                  <td>
                    <b>{r.assetId}</b>
                  </td>
                  <td>{summaryOf(r)}</td>
                  <td>{r.worker || '-'}</td>
                  <td>
                    {r.source === 'sheet' ? <OhBadge tone="muted">시트에서 옴</OhBadge> : null}
                    {r.serialCheck === 'different' ? <OhBadge tone="bad">시리얼 다름</OhBadge> : null}
                    {r.placedLocation ? <OhBadge tone="cyan">위치 {r.placedLocation}</OhBadge> : null}
                    {r.stockSpecAt ? <OhBadge tone="cyan">IT재고 사양 반영</OhBadge> : null}
                    {mb ? (
                      <OhBadge tone={mb.tone} title={r.mirrorNote}>
                        {mb.text}
                      </OhBadge>
                    ) : null}
                  </td>
                  <td>
                    {mirrorOn && RETRY_STATES.has(r.mirrorState) ? (
                      <button type="button" className="btn btn-ghost oh-btn" disabled={!!retrying} onClick={() => retry(r)}>
                        {retrying === r.id ? '적는 중…' : '🔁 시트에 다시'}
                      </button>
                    ) : null}
                    <button type="button" className="btn btn-ghost oh-btn" onClick={() => open(r)}>
                      취소
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {!mirrorOn ? <p className="oh-hint">시트 거울이 꺼져 있어서 🔁 다시 적기는 숨겼어요.</p> : null}

      {target ? (
        <div className="modal-overlay open" role="dialog" aria-modal="true" aria-label="기록 취소" onClick={busy ? undefined : () => setTarget(null)}>
          <div className="modal oh-dialog" onClick={(e) => e.stopPropagation()}>
            <h2>{target.assetId} 기록을 취소할까요?</h2>
            <p className="sub">
              {target.overhaulDate ? `${shortDate(target.overhaulDate)} ` : ''}
              {summaryOf(target)} — 기록은 지워지지 않고 "취소됨"으로만 남아요. IT재고·시트에 이미 쓴 값은 되돌리지 않아요.
            </p>
            <div className="oh-field oh-wide">
              <label htmlFor="oh-void-reason">
                취소 이유 <span className="oh-req">필수</span>
              </label>
              <input id="oh-void-reason" type="text" value={reason} maxLength={OVERHAUL_FIELD_MAX.void_reason} onChange={(e) => setReason(e.target.value)} placeholder="이유" autoComplete="off" />
              <div className="oh-chips">
                {VOID_REASONS.map((t) => (
                  <button key={t} type="button" className={`chip oh-chip${reason === t ? ' active' : ''}`} onClick={() => setReason(t)}>
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <div className="oh-field oh-wide">
              <label htmlFor="oh-void-by">
                이름 <span className="oh-req">필수</span>
              </label>
              <input id="oh-void-by" type="text" value={by} maxLength={OVERHAUL_FIELD_MAX.voided_by} onChange={(e) => setBy(e.target.value)} placeholder="이름" autoComplete="off" />
            </div>
            {error ? <div className="oh-band is-bad">{error}</div> : null}
            <div className="modal-footer oh-dlg-foot">
              {conflict ? (
                <button
                  type="button"
                  className="btn oh-btn"
                  onClick={() => {
                    setTarget(null);
                    onChanged();
                  }}
                >
                  🔄 다시 읽기
                </button>
              ) : null}
              <button type="button" className="btn btn-ghost oh-btn" onClick={() => setTarget(null)} disabled={busy}>
                닫기
              </button>
              <button type="button" className="btn btn-primary oh-btn" onClick={submit} disabled={!canSubmit}>
                {busy ? '취소하는 중…' : '기록 취소'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </details>
  );
}
