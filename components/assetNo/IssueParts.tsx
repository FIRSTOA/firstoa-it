'use client';

import { useState, type ReactNode } from 'react';
import { assetNoCopyNumbers, assetNoCopyRanges } from '@/lib/assetNo/message';
import { pieceLine } from '@/lib/assetNo/rules';
import { copyText } from './helpers';
import type { AssetNoIssueRow, AssetNoKakaoResult } from './types';

/** 토막마다 한 줄 + (두 토막 이상이면) 합계 — 결과 카드·최근 기록 공용 */
export function PieceLines({ issue, big }: { issue: AssetNoIssueRow; big?: boolean }) {
  const total = issue.pieces.reduce((n, p) => n + (p.to - p.from + 1), 0);
  return (
    <div className={big ? 'ano-pieces ano-pieces-big' : 'ano-pieces'}>
      {issue.pieces.map((p, i) => (
        <div key={`${p.from}-${i}`} className="ano-piece">
          {pieceLine(issue.prefix, issue.digits, p)}
        </div>
      ))}
      {issue.pieces.length > 1 ? <div className="ano-piece-sum">합 {total}개</div> : null}
    </div>
  );
}

/** [📋 번호 전체 복사] [📋 범위만 복사] */
export function CopyButtons({ issue }: { issue: AssetNoIssueRow }) {
  const [msg, setMsg] = useState('');
  async function run(kind: 'numbers' | 'ranges') {
    const text =
      kind === 'numbers'
        ? assetNoCopyNumbers(issue.prefix, issue.digits, issue.pieces)
        : assetNoCopyRanges(issue.prefix, issue.digits, issue.pieces);
    const ok = await copyText(text);
    setMsg(ok ? (kind === 'numbers' ? '번호를 복사했어요' : '범위를 복사했어요') : '복사가 안 됐어요 — 직접 드래그해서 복사해 주세요');
    window.setTimeout(() => setMsg(''), 3000);
  }
  return (
    <div className="ano-copy">
      <button type="button" className="btn btn-primary ano-btn" onClick={() => void run('numbers')}>
        📋 번호 전체 복사
      </button>
      <button type="button" className="btn btn-ghost ano-btn" onClick={() => void run('ranges')}>
        📋 범위만 복사
      </button>
      {msg ? (
        <span className="ano-copy-msg" role="status">
          {msg}
        </span>
      ) : null}
    </div>
  );
}

/** 카톡 상태 칸 — 번호는 이미 나간 것이고 카톡은 기록용(실패해도 번호는 그대로) */
export function KakaoStatus({
  issue,
  kakaoEnabled,
  by,
  onChange,
  onResend,
  onConfirm,
}: {
  issue: AssetNoIssueRow;
  kakaoEnabled: boolean;
  /** [확인함] 을 누르는 사람 이름 */
  by: string;
  onChange: (issue: AssetNoIssueRow) => void;
  onResend: (issueId: string) => Promise<AssetNoKakaoResult>;
  onConfirm: (issueId: string, by: string) => Promise<AssetNoKakaoResult>;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function run(kind: 'resend' | 'confirm') {
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      const r = kind === 'resend' ? await onResend(issue.id) : await onConfirm(issue.id, by);
      if (r.ok) onChange(r.issue);
      else setErr(r.message);
    } catch {
      setErr('연결이 끊겼어요. 잠시 뒤 다시 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  }

  const k = issue.kakao;
  let body: ReactNode;
  if (k === 'confirmed') {
    body = <span className="ano-k ano-k-ok">✓ 카톡방에 간 것을 확인했어요</span>;
  } else if (k === 'sent') {
    body = <span className="ano-k ano-k-ok">✓ 카톡 보냄</span>;
  } else if (k === 'uncertain') {
    body = (
      <>
        <span className="ano-k ano-k-warn">카톡에 갔는지 몰라요 — 카톡방을 보고 눌러 주세요</span>
        <button type="button" className="btn btn-ghost ano-small" disabled={busy || !by} onClick={() => void run('confirm')} title={by ? '' : '쓰는 분 이름을 먼저 적어 주세요'}>
          {busy ? '처리 중…' : '확인함'}
        </button>
      </>
    );
  } else if (!kakaoEnabled && k === 'none') {
    body = <span className="ano-k ano-k-off">카톡 자동 보내기는 꺼져 있어요 — 복사해서 붙여 주세요</span>;
  } else {
    body = (
      <>
        <span className={`ano-k ${k === 'failed' ? 'ano-k-bad' : 'ano-k-warn'}`}>카톡 안 감 (번호는 정상이에요)</span>
        {kakaoEnabled ? (
          <button type="button" className="btn btn-ghost ano-small" disabled={busy} onClick={() => void run('resend')}>
            {busy ? '보내는 중…' : '🔁 다시 보내기'}
          </button>
        ) : null}
      </>
    );
  }
  return (
    <div className="ano-kakao">
      {body}
      {err ? (
        <div className="ano-k-err" role="alert">
          {err}
        </div>
      ) : null}
    </div>
  );
}
