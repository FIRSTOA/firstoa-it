'use client';

import { useEffect, useId, useState } from 'react';

/** 취소 이유 칩(설계 V4) — 서버 voidRules 와 같은 글자여야 함(화면 개발자가 voidRules 가 생기면 그쪽 상수로 바꿔도 됨) */
export const VOID_REASON_CHIPS = ['다른 현장·업체를 잘못 고름', '기기를 잘못 적음', '두 번 올림', '기타'] as const;
export type VoidReasonChip = (typeof VOID_REASON_CHIPS)[number];
export const VOID_TEXT_MAX = 100;
export const VOID_BY_MAX = 20;

/** 확인 칸에 적을 글 — 늘 '취소'(긴 현장 이름을 핸드폰에서 똑같이 치기 힘들어서 — 서버 voidRules 와 같음). company 는 호환용 */
export function voidConfirmWord(_company?: string): string {
  return '취소';
}
const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();

/** 순수 판정 — 확인 단추가 켜지는 조건. 서버가 다시 검사하므로 화면용. */
export function checkVoidForm(v: { company: string; chip: VoidReasonChip | null; text: string; by: string; confirm: string }): { ok: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!v.chip) missing.push('이유');
  else if (v.chip === '기타' && !v.text.trim()) missing.push('기타 이유 글');
  if (!v.by.trim()) missing.push('취소하는 사람');
  if (!v.confirm.trim() || norm(v.confirm) !== norm(voidConfirmWord(v.company))) missing.push("확인 칸 '취소'");
  return { ok: missing.length === 0, missing };
}

/**
 * 취소 창(설계 §5-1) — 보여 주기만. PC 는 가운데 모달, 핸드폰은 아래에서 올라오는 시트(.modal-overlay/.modal 공용 규칙).
 *
 * props
 * - open     : 열림 여부(false 면 아무것도 안 그림)
 * - company  : 이 보고의 업체명(어떤 보고인지 보여 주기만 — 확인 칸엔 '취소' 를 적음)
 * - people   : 취소하는 사람 후보 이름들(담당자 명단 — 칩으로 보여 줌, 직접 적기도 됨). 없으면 []
 * - busy     : 취소 요청 중(모든 칸·단추 잠금, 단추 글 "취소하는 중…")
 * - error    : 서버가 돌려준 실패 문구(빨간 줄, 없으면 null)
 * - onClose  : 닫기(바깥 누르기·[닫기])
 * - onSubmit : ({ reason: '칩 — 글'(기타면 글만 붙음), chip, text, by, confirm }) — 조건이 맞을 때만 불림. 화면 개발자가 서버 액션에 넘김
 *              confirm = 사람이 친 업체명 확인 글 그대로(서버가 DB 업체명과 다시 비교)
 */
export default function VoidSheet({
  open,
  company,
  people,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  open: boolean;
  company: string;
  people: string[];
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (v: { reason: string; chip: VoidReasonChip; text: string; by: string; confirm: string }) => void;
}) {
  const uid = useId();
  const [chip, setChip] = useState<VoidReasonChip | null>(null);
  const [text, setText] = useState('');
  const [by, setBy] = useState('');
  const [confirm, setConfirm] = useState('');

  // 열 때마다 처음 상태(전에 적던 값이 남아 실수로 취소되지 않게)
  useEffect(() => {
    if (open) {
      setChip(null);
      setText('');
      setConfirm('');
    }
  }, [open]);

  if (!open) return null;
  const word = voidConfirmWord(company);
  const check = checkVoidForm({ company, chip, text, by, confirm });

  const submit = () => {
    if (!check.ok || busy || !chip) return;
    const t = text.trim();
    onSubmit({ reason: chip === '기타' ? t : t ? `${chip} — ${t}` : chip, chip, text: t, by: by.trim(), confirm: confirm.trim() });
  };

  return (
    <div className="modal-overlay open" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal wd-void-sheet" role="dialog" aria-modal="true" aria-labelledby={`${uid}-t`}>
        <h2 id={`${uid}-t`}>🚫 이 보고 취소하기</h2>
        <ul className="wd-void-notes">
          <li>카톡 글은 지워지지 않아요 — 다시 쓰면 &apos;정정&apos;으로 올라가요.</li>
          <li>고른 영업 확인서가 풀려요.</li>
          <li>IT재고는 다시 쓴 보고가 비고를 고치고, 안 들어온 기기는 직접 고쳐야 해요.</li>
        </ul>

        <div className="wd-void-block">
          <span className="wd-void-label">이유 <b className="required">*</b></span>
          <div className="wd-void-chips" role="radiogroup" aria-label="취소 이유">
            {VOID_REASON_CHIPS.map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={chip === r}
                disabled={busy}
                className={`chip wd-void-chip${chip === r ? ' active' : ''}`}
                onClick={() => setChip(chip === r ? null : r)}
              >
                {r}
              </button>
            ))}
          </div>
          {chip && (
            <input
              className="wd-void-input"
              value={text}
              maxLength={VOID_TEXT_MAX}
              placeholder={chip === '기타' ? '이유를 적어 주세요(꼭)' : '덧붙일 말이 있으면(선택)'}
              autoComplete="off"
              disabled={busy}
              onChange={(e) => setText(e.target.value)}
              aria-label="이유 글"
            />
          )}
        </div>

        <label className="wd-void-block">
          <span className="wd-void-label">취소하는 사람 <b className="required">*</b></span>
          {people.length > 0 && (
            <div className="wd-void-chips">
              {people.map((p) => (
                <button key={p} type="button" disabled={busy} className={`chip wd-void-chip${by === p ? ' active' : ''}`} onClick={() => setBy(p)}>
                  {p}
                </button>
              ))}
            </div>
          )}
          <input
            className="wd-void-input"
            value={by}
            maxLength={VOID_BY_MAX}
            placeholder="이름을 골라 주세요 · 직접 적어도 돼요"
            autoComplete="off"
            disabled={busy}
            onChange={(e) => setBy(e.target.value)}
          />
        </label>

        <label className="wd-void-block">
          <span className="wd-void-label">
            {company.trim() ? (
              <>
                <b className="wd-void-word">{company.trim()}</b> 보고를 취소하려면 <b className="wd-void-word">{word}</b> 라고 적어 주세요
              </>
            ) : (
              <>
                이 보고를 취소하려면 <b className="wd-void-word">{word}</b> 라고 적어 주세요
              </>
            )}
          </span>
          <input
            className={`wd-void-input${confirm.trim() && norm(confirm) !== norm(word) ? ' invalid' : ''}`}
            value={confirm}
            autoComplete="off"
            disabled={busy}
            placeholder={word}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </label>

        {error && <div className="wd-void-err" role="alert">{error}</div>}
        {!check.ok && !busy && <div className="wd-void-need">아직 필요해요: {check.missing.join(' · ')}</div>}

        <div className="modal-footer wd-void-foot">
          <button type="button" className="btn btn-ghost wd-btn" onClick={onClose} disabled={busy}>
            닫기
          </button>
          <button type="button" className="btn wd-btn wd-void-go" onClick={submit} disabled={!check.ok || busy}>
            {busy ? '취소하는 중…' : '취소하기'}
          </button>
        </div>
      </div>
    </div>
  );
}
