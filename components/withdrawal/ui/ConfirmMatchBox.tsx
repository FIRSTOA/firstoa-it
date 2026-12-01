'use client';

import type { ConfirmLookupResult, ReturnConfirmView } from '@/lib/withdrawal/types';
import { ymdShort } from './cfFormat';

/**
 * 기기 카드 위 "이 기기가 든 확인서: R-… OO상사 철수 12/1 [이 확인서 불러오기]"(설계 §8-1 끝 — 확인서 없이 시작했을 때). 보여 주기만.
 * 찾은 게 없으면(none·input·idle) 아무것도 안 그림. 찾기에 실패하면 작은 주황 글 + 다시 찾기.
 *
 * props
 * - result      : 이 기기의 자산번호·S/N 으로 찾은 ConfirmLookupResult | null
 * - loading     : 찾는 중이면 한 줄 "확인서에서 찾는 중…"
 * - selectedIds : 이미 고른 확인서(목록에서 뺌)
 * - disabled    : 불러오기 못 누름(SQL 블록 C 전·보내는 중)
 * - onLoad(c)   : `이 확인서 불러오기` — 부모가 확인서를 붙이고 이 기기를 그 줄로 옮김
 * - onRetry()   : 에러일 때 `다시 찾기`
 */
export default function ConfirmMatchBox({
  result,
  loading = false,
  selectedIds = [],
  disabled = false,
  onLoad,
  onRetry,
}: {
  result: ConfirmLookupResult | null;
  loading?: boolean;
  selectedIds?: string[];
  disabled?: boolean;
  onLoad: (c: ReturnConfirmView) => void;
  onRetry: () => void;
}) {
  if (loading) return <div className="wd-match-note">🔎 영업 확인서에서 찾는 중…</div>;
  if (!result) return null;
  if (result.state === 'error') {
    return (
      <div className="wd-match-warn wd-cf-matchbox-err" role="status">
        <span>⚠ 확인서를 못 읽었어요(없는 게 아니에요).</span>
        <button type="button" className="wd-link" onClick={onRetry}>
          다시 찾기
        </button>
      </div>
    );
  }
  if (result.state !== 'found') return null;
  const list = result.confirms.filter((c) => !selectedIds.includes(c.id)).slice(0, 3);
  if (!list.length) return null;
  return (
    <div className="wd-cf-matchbox">
      <div className="wd-cf-matchbox-title">📋 이 기기가 든 확인서</div>
      {list.map((c) => (
        <div key={c.id} className={`wd-cf-matchbox-row${c.salesDeleted ? ' dim' : ''}`}>
          <span className="wd-cf-matchbox-text">
            <b>{c.docNo || '확인서'}</b> {c.company} · {c.type}
            {c.date ? ` ${ymdShort(c.date)}` : ''}
            {c.salesDeleted && <em> (영업에서 지움)</em>}
          </span>
          <button type="button" className="btn btn-primary wd-btn" onClick={() => onLoad(c)} disabled={disabled || c.salesDeleted}>
            이 확인서 불러오기
          </button>
        </div>
      ))}
    </div>
  );
}
