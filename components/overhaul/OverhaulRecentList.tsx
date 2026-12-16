'use client';

import { useEffect, useMemo, useState } from 'react';
import type { OverhaulRecordView, OverhaulVoidInput, OverhaulWorkTimeInput } from '@/lib/overhaulSpec/types';
import { OVERHAUL_FIELD_MAX } from '@/lib/overhaulSpec/config';
import { parseWorkTime, workTimeText } from '@/lib/overhaulSpec/workTime';
import { OhBadge, WorkTimeField } from './OverhaulRowsTable';
import { shortDate, type BoardView, type Tone } from './ohTypes';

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

type WorkTimeRes = { ok: true; minutes: number | null; updatedAt: string } | { ok: false; error: string; conflict?: boolean; noColumn?: boolean };

/**
 * 최근 기록(60일·100건) — 접힌 목록. 날짜·자산번호·요약·작업자·⏱ 소요시간 + [취소](이유·이름 필수, 진짜 삭제 없음) + 거울 못 적은 것 🔁.
 * 원문은 응답에 없음. 취소·🔁 뒤에는 위(OverhaulPage)가 판을 다시 읽음(onChanged).
 * 소요시간 적기·고치기는 판을 다시 읽지 않고(시트·IT재고 읽기 아낌) 이 목록에만 새 값·updated_at 을 덮어 둠 — 판을 다시 읽으면 비움.
 */
export default function OverhaulRecentList({
  records,
  mirrorOn,
  defaultName,
  workTimeColumn,
  onSetWorkTime,
  onVoid,
  onRetry,
  onChanged,
}: {
  records: OverhaulRecordView[];
  mirrorOn: boolean;
  defaultName: string;
  workTimeColumn: BoardView['workTimeColumn'];
  onSetWorkTime: (input: OverhaulWorkTimeInput) => Promise<WorkTimeRes>;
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

  // 소요시간 — 이 목록에서 고친 값(판을 다시 읽으면 비움)
  const [over, setOver] = useState<Record<string, { minutes: number | null; updatedAt: string }>>({});
  const [timeId, setTimeId] = useState('');
  const [timeText, setTimeText] = useState('');
  const [timeBusy, setTimeBusy] = useState(false);
  const [timeError, setTimeError] = useState('');
  const [timeConflict, setTimeConflict] = useState(false);
  useEffect(() => {
    setOver({});
    setTimeId('');
  }, [records]);
  const rows = useMemo(
    () => records.map((r) => (over[r.id] ? { ...r, workMinutes: over[r.id].minutes, updatedAt: over[r.id].updatedAt } : r)),
    [records, over],
  );
  const canTime = workTimeColumn === 'ready';

  const openTime = (r: OverhaulRecordView) => {
    setTimeId(r.id);
    setTimeText(workTimeText(r.workMinutes)); // "1시간 20분" 은 parseWorkTime 이 다시 읽음
    setTimeError('');
    setTimeConflict(false);
  };

  const saveTime = async (r: OverhaulRecordView) => {
    if (timeBusy) return;
    const p = parseWorkTime(timeText);
    if (!p.ok) {
      setTimeError(p.error);
      return;
    }
    if (p.minutes === r.workMinutes) {
      setTimeId('');
      return;
    }
    setTimeBusy(true);
    setTimeError('');
    try {
      const res = await onSetWorkTime({ id: r.id, updatedAt: r.updatedAt, text: timeText });
      if (res.ok) {
        setOver((o) => ({ ...o, [r.id]: { minutes: res.minutes, updatedAt: res.updatedAt } }));
        setTimeId('');
        setNotice(res.minutes ? `${r.assetId} 소요시간을 ${workTimeText(res.minutes)}으로 적었어요.` : `${r.assetId} 소요시간을 지웠어요.`);
      } else {
        setTimeError(res.error);
        setTimeConflict(!!res.conflict);
      }
    } catch {
      setTimeError('끊겼어요. 🔄 다시 읽기로 적혔는지 확인해 주세요.');
    } finally {
      setTimeBusy(false);
    }
  };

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
              <th data-m="inline" data-label="소요시간">
                소요시간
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
            {rows.map((r) => {
              const foreign = r.owner === 'foreign';
              const mb = foreign ? undefined : MIRROR_BADGE[r.mirrorState];
              return (
                <tr key={r.id} className="oh-row">
                  <td>{r.overhaulDate ? shortDate(r.overhaulDate) : '-'}</td>
                  <td>
                    <b>{foreign ? `🏢 ${r.vendorName ?? ''}${r.assetId ? ` · ${r.assetId}` : ''}` : r.assetId}</b>
                  </td>
                  <td>
                    {summaryOf(r)}
                    {/* MAC 주소 — 적힌 기록만(옛 기록·SQL 블록 C 전 기록은 빈 값이라 안 보임) */}
                    {r.macAddress ? (
                      <div className="oh-mac" title={`MAC 주소 — ${r.macAddress}`}>
                        <span className="oh-mac-label">MAC</span>
                        {r.macAddress}
                      </div>
                    ) : null}
                  </td>
                  <td>{r.worker || '-'}</td>
                  <td className="oh-wt-cell">
                    {timeId === r.id ? (
                      <div className="oh-wt-edit">
                        <WorkTimeField label="" value={timeText} onChange={setTimeText} onEnter={() => saveTime(r)} onEscape={() => setTimeId('')} autoFocus />
                        <div className="oh-wt-btns">
                          <button type="button" className="btn btn-primary oh-btn" disabled={timeBusy} onClick={() => saveTime(r)}>
                            {timeBusy ? '적는 중…' : '저장'}
                          </button>
                          <button type="button" className="btn btn-ghost oh-btn" disabled={timeBusy} onClick={() => setTimeId('')}>
                            닫기
                          </button>
                        </div>
                        {timeError ? (
                          <div className="oh-wt-hint oh-bad">
                            {timeError}
                            {timeConflict ? (
                              <button type="button" className="oh-link" onClick={onChanged}>
                                다시 읽기
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <>
                        {r.workMinutes ? <span className="oh-wt-val">{workTimeText(r.workMinutes)}</span> : canTime ? null : '-'}
                        {canTime ? (
                          <button type="button" className="oh-link oh-wt-open" onClick={() => openTime(r)} aria-label={`${r.assetId} 소요시간 ${r.workMinutes ? '고치기' : '적기'}`}>
                            {r.workMinutes ? '✎' : '⏱ 적기'}
                          </button>
                        ) : null}
                      </>
                    )}
                  </td>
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
                    {foreign ? <span className="oh-dim oh-foreign-note">남의 기기라 시트에는 안 적어요</span> : null}
                  </td>
                  <td>
                    {mirrorOn && !foreign && RETRY_STATES.has(r.mirrorState) ? (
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
      {workTimeColumn === 'no_column' ? <p className="oh-hint">⏱ 소요시간은 SQL(오버홀 블록 B)을 실행한 뒤에 적을 수 있어요.</p> : null}
      {workTimeColumn === 'read_failed' ? <p className="oh-hint">⏱ 소요시간을 이번엔 못 읽었어요 — 🔄 다시 읽기를 눌러 주세요.</p> : null}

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
