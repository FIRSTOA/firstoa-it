'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ISSUE_PIECES_MAX } from '@/lib/assetNo/config';
import { takeNumbers } from '@/lib/assetNo/ranges';
import { pieceLine, piecesTotal } from '@/lib/assetNo/rules';
import { seriesCalc } from './helpers';
import { CopyButtons, KakaoStatus, PieceLines } from './IssueParts';
import type {
  AssetNoIssueInput,
  AssetNoIssueResult,
  AssetNoIssueRow,
  AssetNoKakaoResult,
  AssetNoSeriesRow,
} from './types';
import { useOverlayClose } from '@/lib/useOverlayClose';

/** 이 개수를 넘으면 글자 `뽑기` 를 직접 쳐야 누를 수 있음(손가락 실수 울타리) */
export const CONFIRM_TYPED_OVER = 200;
const CONFIRM_WORD = '뽑기';

type Props = {
  series: AssetNoSeriesRow;
  count: number;
  by: string;
  purpose: string;
  kakaoEnabled: boolean;
  onIssue: (input: AssetNoIssueInput) => Promise<AssetNoIssueResult>;
  onResendKakao: (issueId: string) => Promise<AssetNoKakaoResult>;
  onConfirmKakao: (issueId: string, by: string) => Promise<AssetNoKakaoResult>;
  /** 번호가 나간 직후(줄·기록을 화면에 바로 반영) */
  onIssued: (issue: AssetNoIssueRow, series: AssetNoSeriesRow) => void;
  /** 카톡 상태가 바뀜 */
  onIssueChanged: (issue: AssetNoIssueRow) => void;
  /** 다른 분이 먼저 뽑았을 때 — 줄을 다시 읽어야 */
  onReload: () => void;
  onClose: () => void;
};

function newRequestId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  }
}

/**
 * 확인 창 → (뽑는 중) → 결과 카드. 한 창에서 이어짐.
 * 확인 창은 takeNumbers 결과를 **미리** 보여 줌 — 토막이 나뉘면 눈에 띄게, 못 채우면 단추를 끔.
 * 취소·되돌리기 단추는 없음(한 번 뽑은 번호는 되돌리지 않아요).
 */
export default function IssueConfirmDialog(props: Props) {
  const { series, count, by, purpose, kakaoEnabled } = props;
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const requestId = useRef('');
  if (!requestId.current) requestId.current = newRequestId();

  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<{ message: string; conflict: boolean } | null>(null);
  const [issue, setIssue] = useState<AssetNoIssueRow | null>(null);

  const take = useMemo(
    () => takeNumbers(seriesCalc(series), count, { maxPieces: ISSUE_PIECES_MAX }),
    [series, count],
  );
  const needTyped = count > CONFIRM_TYPED_OVER;
  const typedOk = !needTyped || typed.trim() === CONFIRM_WORD;
  const canGo = take.ok && typedOk && !busy && !issue;

  async function go() {
    if (!canGo) return;
    setBusy(true);
    setFail(null);
    try {
      const r = await props.onIssue({
        seriesId: series.id,
        slotNo: series.slotNo,
        count,
        by,
        purpose,
        requestId: requestId.current,
      });
      if (r.ok) {
        setIssue(r.issue);
        props.onIssued(r.issue, r.series);
      } else {
        setFail({ message: r.message, conflict: r.code === 'conflict' });
      }
    } catch {
      setFail({
        message: '연결이 끊겼어요. 번호가 나갔는지 아래 「최근 기록」을 먼저 확인해 주세요. 같은 창에서 다시 누르면 번호가 두 번 나가지 않아요.',
        conflict: false,
      });
    } finally {
      setBusy(false);
    }
  }

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (closeOk) {
      props.onClose();
    }
  });

  if (!mounted) return null;

  const closeOk = !busy;
  const failText = take.ok
    ? ''
    : take.code === 'short'
      ? `이 줄은 ${take.short}개 남았어요. 개수를 줄이거나 새 구간을 받아 주세요.`
      : take.code === 'pieces'
        ? '토막이 너무 많이 나뉘어요 — 개수를 줄여 주세요.'
        : take.code === 'series'
          ? '줄 값이 이상해서 뽑을 수 없어요. 줄을 확인해 주세요.'
          : '개수를 다시 확인해 주세요.';

  return createPortal(
    <div
      className="modal-overlay open ano-overlay ano-overlay-top"
      {...overlay}
    >
      <div className="modal ano-modal" role="dialog" aria-label={issue ? '뽑은 번호' : '번호 뽑기 확인'}>
        {issue ? (
          <>
            <h2>✅ {issue.slotNo}번 줄에서 {issue.count}개 나갔어요</h2>
            <div className="ano-result">
              <PieceLines issue={issue} big />
              {issue.pieces.length > 1 ? (
                <div className="ano-note ano-warn">토막으로 나뉘어 나갔어요 — 번호가 이어지지 않으니 토막마다 확인해 주세요.</div>
              ) : null}
              <div className="ano-result-meta">
                요청 {issue.byName}
                {issue.purpose ? ` · ${issue.purpose}` : ''}
              </div>
              <CopyButtons issue={issue} />
              <KakaoStatus
                issue={issue}
                kakaoEnabled={kakaoEnabled}
                by={by}
                onResend={props.onResendKakao}
                onConfirm={props.onConfirmKakao}
                onChange={(next) => {
                  setIssue(next);
                  props.onIssueChanged(next);
                }}
              />
              <div className="ano-hint">한 번 뽑은 번호는 되돌리지 않아요. 안 쓰게 된 번호는 각 부서에서 관리해 주세요.</div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-primary" onClick={props.onClose}>
                닫기
              </button>
            </div>
          </>
        ) : (
          <>
            <h2>번호 뽑기 확인</h2>
            <div className="ano-confirm-head">
              <b>{series.slotNo}번 줄</b>
              {series.label ? ` (${series.label})` : ''}에서 <b className="ano-big">{count}개</b>
            </div>

            {take.ok ? (
              take.pieces.length === 1 ? (
                <div className="ano-preview">
                  <div className="ano-preview-label">예상 번호</div>
                  <div className="ano-piece ano-piece-big">{pieceLine(series.prefix, series.digits, take.pieces[0])}</div>
                </div>
              ) : (
                <div className="ano-preview ano-preview-split">
                  <div className="ano-split-title">
                    이번 {count}개는 <b>{take.pieces.length === 2 ? '두' : take.pieces.length === 3 ? '세' : take.pieces.length === 4 ? '네' : '다섯'} 토막</b>으로 나뉩니다
                  </div>
                  {take.pieces.map((p, i) => (
                    <div key={`${p.from}-${i}`} className="ano-piece ano-piece-big">
                      {pieceLine(series.prefix, series.digits, p)}
                    </div>
                  ))}
                  <div className="ano-piece-sum">합 {piecesTotal(take.pieces)}개</div>
                  <div className="ano-hint">쓰면 안 되는 번호대를 건너뛰어서 이어 줘요. 번호가 이어지지 않으니 토막마다 확인해 주세요.</div>
                </div>
              )
            ) : (
              <div className="ano-note ano-bad" role="alert">
                {failText}
                {take.code === 'pieces' && take.pieces.length ? (
                  <div className="ano-hint">지금 계산으로는 {take.pieces.length}토막이에요(최대 {ISSUE_PIECES_MAX}토막).</div>
                ) : null}
              </div>
            )}

            <div className="ano-confirm-meta">
              요청 <b>{by || '(이름 없음)'}</b>
              {purpose ? ` · ${purpose}` : ''}
            </div>

            {needTyped && take.ok ? (
              <div className="ano-typed">
                <label className="ano-label" htmlFor="ano-typed-input">
                  {CONFIRM_TYPED_OVER}개가 넘어요 — 아래 칸에 「{CONFIRM_WORD}」 라고 적어 주세요
                </label>
                <input
                  id="ano-typed-input"
                  className="ano-input"
                  value={typed}
                  disabled={busy}
                  placeholder={CONFIRM_WORD}
                  autoComplete="off"
                  onChange={(e) => setTyped(e.target.value)}
                />
              </div>
            ) : null}

            {fail ? (
              <div className="ano-note ano-bad" role="alert">
                {fail.message}
                {fail.conflict ? (
                  <div>
                    <button type="button" className="btn btn-ghost ano-small" onClick={props.onReload}>
                      🔄 줄을 다시 읽기
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="modal-footer">
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={props.onClose}>
                닫기
              </button>
              <button type="button" className="btn btn-primary" disabled={!canGo} onClick={() => void go()}>
                {busy ? '뽑는 중… 창을 닫지 마세요' : '번호 뽑기'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
