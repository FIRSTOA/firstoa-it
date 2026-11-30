'use client';

import { WITHDRAWAL_KAKAO_ROOM } from '@/lib/withdrawal/config';
import type { WithdrawalReport } from '@/lib/withdrawal/types';
import { KAKAO_BADGE, kstStamp } from '../wdFormat';

/**
 * 카톡 상태 상자 — 상태 글 + 📋 글 복사 · 🔁 카톡 다시 보내기(failed/pending 만) · [확인함](uncertain, 또는 직접 보냈을 때).
 * 단추를 누르면 부모(WithdrawalDetail)가 서버 액션을 부름. 보낼 글(report.message)은 아래에 그대로.
 */
export default function KakaoBox({
  report,
  busy,
  onCopy,
  onRetry,
  onConfirm,
}: {
  report: WithdrawalReport;
  busy: boolean;
  onCopy: () => void;
  onRetry: () => void;
  onConfirm: () => void;
}) {
  const k = report.kakao;
  const badge = KAKAO_BADGE[k];
  const room = `"${WITHDRAWAL_KAKAO_ROOM}"`;
  let text: string;
  switch (k) {
    case 'test':
      text = '시험 보고예요 — 카톡은 안 보냈어요. 아래 글이 카톡으로 갈 뻔한 글이에요.';
      break;
    case 'sent':
      text = `카톡방 ${room} 에 보냈어요${report.sentAt ? ` (${kstStamp(report.sentAt)})` : ''}.`;
      break;
    case 'uncertain':
      text = `카톡이 갔는지 확인이 필요해요. 카톡방 ${room} 을 보고, 글이 왔으면 [확인함], 안 왔으면 📋 글 복사로 직접 보낸 뒤 [확인함]을 눌러 주세요.`;
      break;
    case 'failed':
      text = `카톡을 못 보냈어요 — 보고는 저장돼 있어요. 🔁 카톡 다시 보내기나 📋 글 복사로 보내 주세요.`;
      break;
    default:
      text = '아직 카톡을 안 보냈어요 — 🔁 카톡 다시 보내기를 눌러 주세요.';
  }
  const canRetry = k === 'failed' || k === 'pending';
  const canConfirm = k === 'uncertain' || k === 'failed' || k === 'pending';

  return (
    <section className={`wd-kakao tone-${badge.tone}`} aria-label="카톡 상태">
      <div className="wd-kakao-head">
        <span className={`wd-badge tone-${badge.tone}`}>{badge.label}</span>
        <span className="wd-kakao-text">{text}</span>
      </div>
      {report.kakaoError && k !== 'test' && k !== 'sent' && <div className="wd-kakao-err">이유: {report.kakaoError}</div>}
      <div className="wd-kakao-btns">
        <button type="button" className="btn btn-ghost wd-btn" onClick={onCopy} disabled={!report.message}>
          📋 글 복사
        </button>
        {canRetry && (
          <button type="button" className="btn btn-primary wd-btn" onClick={onRetry} disabled={busy}>
            🔁 카톡 다시 보내기
          </button>
        )}
        {canConfirm && (
          <button type="button" className="btn btn-ghost wd-btn" onClick={onConfirm} disabled={busy}>
            {k === 'uncertain' ? '확인함' : '직접 보냈어요(확인함)'}
          </button>
        )}
      </div>
      <pre className="wd-msg">{report.message || '(저장된 글이 없어요)'}</pre>
    </section>
  );
}
