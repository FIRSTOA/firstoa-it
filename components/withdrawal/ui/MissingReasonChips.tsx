'use client';

import { WITHDRAWAL_MISSING_REASONS, WITHDRAWAL_MISSING_TEXT_MAX } from '@/lib/withdrawal/config';
import type { MissingReason } from '@/lib/withdrawal/types';

/**
 * 안 들어온 이유 칩(설계 P16) — 고객 보관·분실·다음에 회수·확인서 잘못·기타(+글). 보여 주기만.
 *
 * props
 * - reason   : 지금 고른 이유(없으면 null — 같은 칩을 다시 누르면 onChange(null, '') 로 풀림)
 * - text     : 덧붙이는 글('기타'일 때만 입력칸이 나옴, 100자)
 * - disabled : 보내는 중 등
 * - invalid  : true 면 빨간 테두리(보내기 전 "이유를 골라 주세요" — 줄 문제)
 * - onChange : (reason, text)
 */
export default function MissingReasonChips({
  reason,
  text,
  disabled = false,
  invalid = false,
  onChange,
}: {
  reason: MissingReason | null;
  text: string;
  disabled?: boolean;
  invalid?: boolean;
  onChange: (reason: MissingReason | null, text: string) => void;
}) {
  return (
    <div className={`wd-cf-missing${invalid ? ' invalid' : ''}`}>
      <span className="wd-cf-mlabel">안 들어왔으면 이유</span>
      <div className="wd-cf-chips" role="radiogroup" aria-label="안 들어온 이유">
        {WITHDRAWAL_MISSING_REASONS.map((r) => (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={reason === r}
            disabled={disabled}
            className={`chip wd-cf-chip${reason === r ? ' active tone-warn' : ''}`}
            onClick={() => (reason === r ? onChange(null, '') : onChange(r, r === '기타' ? text : ''))}
          >
            {r}
          </button>
        ))}
      </div>
      {reason === '기타' && (
        <input
          className="wd-cf-missing-text"
          value={text}
          maxLength={WITHDRAWAL_MISSING_TEXT_MAX}
          placeholder="이유를 적어 주세요"
          autoComplete="off"
          disabled={disabled}
          onChange={(e) => onChange('기타', e.target.value)}
        />
      )}
    </div>
  );
}
