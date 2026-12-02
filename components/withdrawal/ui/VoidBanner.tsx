'use client';

import Link from 'next/link';
import { kstStamp } from '../wdFormat';

/**
 * 상세 맨 위 "취소된 보고" 띠(설계 §5-1 3·4) — 보여 주기만. 단추를 누르면 부모(WithdrawalDetail)가 서버 액션을 부름.
 *
 * props
 * - voidedAt     : 취소한 때(ISO, 없으면 시각 생략)
 * - voidedBy     : 취소한 사람
 * - reason       : 이유 글('칩 — 글' 그대로)
 * - replacement  : 대신 쓴 보고(취소 안 된 것) — { href: 그 보고 상세 주소, label: '12/2 △△상사' } 또는 null
 *                  있으면 "대신 쓴 보고 →" 링크만, ✍·↩ 단추는 숨김
 * - busy         : 요청 중(단추 잠금)
 * - rewriting    : ✍ 누른 뒤 사진 옮기는 중 문구(예 "사진 5장 옮기는 중…") — 없으면 null
 * - restoreBlock : ↩ 를 못 하는 이유(다른 보고가 확인서 줄을 가져감 등) — 있으면 ↩ 대신 이 글. 없으면 null
 * - onRewrite    : ✍ 같은 사진으로 다시 쓰기
 * - onRestore    : ↩ 취소 되돌리기
 * - onCopyNotice : 📋 취소 안내 글 복사(카톡 안 보냄 — 사람이 붙여 넣음)
 */
export default function VoidBanner({
  voidedAt,
  voidedBy,
  reason,
  replacement,
  busy,
  rewriting,
  restoreBlock,
  onRewrite,
  onRestore,
  onCopyNotice,
}: {
  voidedAt: string | null;
  voidedBy: string;
  reason: string;
  replacement: { href: string; label: string } | null;
  busy: boolean;
  rewriting: string | null;
  restoreBlock: string | null;
  onRewrite: () => void;
  onRestore: () => void;
  onCopyNotice: () => void;
}) {
  const when = kstStamp(voidedAt);
  return (
    <section className="wd-void-banner" aria-label="취소된 보고">
      <div className="wd-void-banner-head">
        <span className="wd-badge tone-muted">취소됨</span>
        <span className="wd-void-banner-title">
          🚫 취소된 보고{when ? ` · ${when}` : ''}
          {voidedBy ? ` ${voidedBy}` : ''}
        </span>
      </div>
      {reason && <div className="wd-void-banner-reason">{reason}</div>}
      <p className="wd-void-banner-note">카톡방에 안내 글을 붙여 넣었나요? 다시 쓰면 카톡 맨 위에 &apos;정정&apos; 한 줄이 붙어요. 다시 안 쓸 때는 📋 취소 안내 글 복사를 써 주세요.</p>
      {rewriting && <div className="wd-void-banner-run" role="status">{rewriting}</div>}
      {replacement && (
        <div className="wd-void-banner-next">
          <Link className="wd-void-link" href={replacement.href}>
            대신 쓴 보고 → {replacement.label}
          </Link>
        </div>
      )}
      <div className="wd-void-banner-btns">
        {!replacement && (
          <button type="button" className="btn btn-primary wd-btn" onClick={onRewrite} disabled={busy}>
            ✍ 같은 사진으로 다시 쓰기
          </button>
        )}
        <button type="button" className="btn btn-ghost wd-btn" onClick={onCopyNotice} disabled={busy}>
          📋 취소 안내 글 복사
        </button>
        {!replacement && !restoreBlock && (
          <button type="button" className="btn btn-ghost wd-btn wd-void-restore" onClick={onRestore} disabled={busy}>
            ↩ 취소 되돌리기
          </button>
        )}
      </div>
      {!replacement && restoreBlock && <div className="wd-void-banner-block">↩ 되돌릴 수 없어요 — {restoreBlock}</div>}
    </section>
  );
}
