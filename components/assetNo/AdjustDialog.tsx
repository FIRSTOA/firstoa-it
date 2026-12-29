'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ASSET_NO_BY_MAX } from '@/lib/assetNo/config';
import { checkSeries, nextNo, remainingCount, type AssetNoSeries } from '@/lib/assetNo/ranges';
import { formatAssetNo } from '@/lib/assetNo/rules';
import { parseNoText, seriesCalc } from './helpers';
import type { AssetNoAdjustInput, AssetNoAdjustResult, AssetNoSeriesRow } from './types';
import { useOverlayClose } from '@/lib/useOverlayClose';

const REASON_MAX = 60;
const REASON_CHIPS = ['처음 입력이 틀렸어요', '다른 곳에서 쓴 번호를 맞춰요', '새 구간을 받았어요'];

type Props = {
  series: AssetNoSeriesRow;
  defaultBy: string;
  onAdjust: (input: AssetNoAdjustInput) => Promise<AssetNoAdjustResult>;
  onDone: (series: AssetNoSeriesRow, by: string) => void;
  onReload: () => void;
  onClose: () => void;
};

/**
 * ✎ 마지막 번호 고치기(PC 만).
 * 올리기 = 이유만 적으면 됨. 내리기(또는 비우기) = 그 줄에서 앱으로 한 번도 안 뽑았을 때만(첫날 오타 고치기용 — 되돌리기와 같아서 D13·D14).
 * 고친 것은 기록으로 남음(옛 값 → 새 값 + 이유 + 이름).
 */
export default function AdjustDialog({ series, defaultBy, onAdjust, onDone, onReload, onClose }: Props) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const [value, setValue] = useState(series.lastNo === null ? '' : String(series.lastNo));
  const [reason, setReason] = useState('');
  const [by, setBy] = useState(defaultBy);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<{ message: string; conflict: boolean } | null>(null);

  const p = parseNoText(value);
  const cur = series.lastNo;
  const newLast = p.bad ? null : p.value;
  const same = !p.bad && newLast === cur;
  const goingDown = !p.bad && (newLast === null ? cur !== null : cur !== null && newLast < cur);
  const downBlocked = goingDown && series.everIssued;

  const candidate: AssetNoSeries = { ...seriesCalc(series), lastNo: p.bad ? Number.NaN : newLast };
  const seriesProblem = p.bad ? '마지막 번호는 숫자로 적어 주세요(비우면 아직 하나도 안 뽑은 줄).' : checkSeries(candidate);

  const curNext = nextNo(seriesCalc(series));
  const newNext = seriesProblem ? null : nextNo(candidate);
  const newRemain = seriesProblem ? 0 : remainingCount(candidate);

  let block = '';
  if (seriesProblem) block = seriesProblem;
  else if (same) block = '지금 값과 같아요.';
  else if (downBlocked) block = '이 줄에서 앱으로 이미 번호를 뽑았어요. 마지막 번호를 내리면 같은 번호가 또 나가서 못 내려요. 올리는 것만 돼요.';
  else if (!reason.trim()) block = '이유를 적어 주세요.';
  else if (!by.trim()) block = '쓰는 분 이름을 적어 주세요.';

  const canSave = !block && !busy;

  async function save() {
    if (!canSave) return;
    setBusy(true);
    setFail(null);
    try {
      const r = await onAdjust({
        seriesId: series.id,
        rev: series.rev,
        newLastNo: newLast,
        reason: reason.trim(),
        by: by.trim(),
      });
      if (r.ok) onDone(r.series, by.trim());
      else setFail({ message: r.message, conflict: r.code === 'conflict' });
    } catch {
      setFail({ message: '연결이 끊겼어요. 줄을 🔄 로 다시 읽어 바뀌었는지 확인해 주세요.', conflict: false });
    } finally {
      setBusy(false);
    }
  }

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!busy) {
      onClose();
    }
  });

  if (!mounted) return null;

  const fmt = (n: number | null) => (n === null ? '없음' : formatAssetNo(series.prefix, series.digits, n));

  return createPortal(
    <div
      className="modal-overlay open ano-overlay"
      {...overlay}
    >
      <div className="modal ano-modal" role="dialog" aria-label="마지막 번호 고치기">
        <h2>✎ {series.slotNo}번 줄 마지막 번호 고치기</h2>
        <div className="ano-lead">
          지금 마지막 번호는 <b>{fmt(cur)}</b>, 다음 번호는 <b>{curNext === null ? '없음' : formatAssetNo(series.prefix, series.digits, curNext)}</b> 예요.
          {series.everIssued ? ' 이 줄은 앱으로 뽑은 적이 있어서 올리는 것만 돼요.' : ' 앱으로 뽑은 적이 없는 줄이라 첫 입력 오타는 내릴 수도 있어요.'}
        </div>

        <label className="ano-field">
          <span>새 마지막 번호(숫자만)</span>
          <input
            className="ano-input ano-num"
            inputMode="numeric"
            value={value}
            disabled={busy}
            onChange={(e) => {
              setValue(e.target.value);
              setFail(null);
            }}
          />
        </label>

        {!seriesProblem && !same ? (
          <div className="ano-live">
            이렇게 바뀌어요: 다음 번호 <b>{curNext === null ? '없음' : formatAssetNo(series.prefix, series.digits, curNext)}</b> →{' '}
            <b className="ano-live-next">{newNext === null ? '없음(다 썼어요)' : formatAssetNo(series.prefix, series.digits, newNext)}</b> · 남은 {newRemain}개
          </div>
        ) : null}

        <div className="ano-label">이유</div>
        <div className="ano-chips">
          {REASON_CHIPS.map((c) => (
            <button key={c} type="button" className={`ano-chip${reason === c ? ' on' : ''}`} disabled={busy} onClick={() => setReason(c)}>
              {c}
            </button>
          ))}
        </div>
        <input
          className="ano-input ano-gap"
          value={reason}
          maxLength={REASON_MAX}
          disabled={busy}
          placeholder="이유를 한 줄로 (꼭 적어 주세요)"
          onChange={(e) => setReason(e.target.value)}
        />
        <label className="ano-field ano-gap">
          <span>쓰는 분 이름 (꼭 적어 주세요)</span>
          <input className="ano-input" value={by} maxLength={ASSET_NO_BY_MAX} disabled={busy} onChange={(e) => setBy(e.target.value)} />
        </label>

        {block ? <div className={`ano-hint ${downBlocked || seriesProblem ? 'ano-hint-bad' : ''}`}>{block}</div> : null}
        {fail ? (
          <div className="ano-note ano-bad" role="alert">
            {fail.message}
            {fail.conflict ? (
              <div>
                <button type="button" className="btn btn-ghost ano-small" onClick={onReload}>
                  🔄 줄을 다시 읽기
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
            닫기
          </button>
          <button type="button" className="btn btn-primary" disabled={!canSave} onClick={() => void save()}>
            {busy ? '고치는 중…' : '고치기'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
