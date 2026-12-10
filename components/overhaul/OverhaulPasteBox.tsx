'use client';

import { OVERHAUL_FIELD_MAX, OVERHAUL_PASTE_MAX_BYTES } from '@/lib/overhaulSpec/config';

/**
 * 오버홀 원문 붙여넣기 칸(여러 대를 이어서 한 번에) + 오버홀 날짜 + 작업자. 값은 위(OverhaulPage)가 들고 있음.
 * 쓰기 0 — [미리보기]만 누름. 원문은 이 칸 안에서만 보임(서버가 응답에 원문을 안 돌려줌).
 */
export default function OverhaulPasteBox({
  text,
  onText,
  date,
  onDate,
  minDate,
  maxDate,
  worker,
  onWorker,
  busy,
  onPreview,
  onClear,
}: {
  text: string;
  onText: (v: string) => void;
  date: string;
  onDate: (v: string) => void;
  minDate: string;
  maxDate: string;
  worker: string;
  onWorker: (v: string) => void;
  busy: boolean;
  onPreview: () => void;
  onClear: () => void;
}) {
  const bytes = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(text).length : text.length;
  const tooBig = bytes > OVERHAUL_PASTE_MAX_BYTES;
  const dateBad = !date || date < minDate || date > maxDate;
  const missing = !text.trim() ? '원문을 붙여 넣어 주세요' : !worker.trim() ? '작업자 이름을 적어 주세요' : dateBad ? '날짜가 범위 밖이에요' : tooBig ? '글이 너무 길어요' : '';

  return (
    <div className="oh-paste">
      <label className="oh-label" htmlFor="oh-paste-text">
        PC 정보 원문 <span className="oh-sub">— 여러 대를 이어서 붙여도 돼요(기기마다 자동으로 나눠요)</span>
      </label>
      <textarea
        id="oh-paste-text"
        className="oh-textarea"
        value={text}
        onChange={(e) => onText(e.target.value)}
        placeholder={'[자산번호] 로 시작하는 수집 결과를 여기에 붙여 넣으세요.\n여러 대면 이어서 계속 붙이면 돼요.'}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        rows={10}
      />
      <div className="oh-paste-meta">
        <span className={tooBig ? 'oh-bad' : 'oh-sub'}>
          {text ? `${Math.max(1, Math.round(bytes / 1024))}KB / ${Math.round(OVERHAUL_PASTE_MAX_BYTES / 1024)}KB` : `한 번에 ${Math.round(OVERHAUL_PASTE_MAX_BYTES / 1024)}KB까지`}
        </span>
        {text ? (
          <button type="button" className="oh-link" onClick={onClear} disabled={busy}>
            지우기
          </button>
        ) : null}
      </div>
      <div className="oh-paste-fields">
        <div className="oh-field">
          <label htmlFor="oh-date">오버홀 날짜</label>
          <input id="oh-date" type="date" value={date} min={minDate} max={maxDate} onChange={(e) => onDate(e.target.value)} />
        </div>
        <div className="oh-field">
          <label htmlFor="oh-worker">
            작업자 <span className="oh-req">필수</span>
          </label>
          <input
            id="oh-worker"
            type="text"
            value={worker}
            maxLength={OVERHAUL_FIELD_MAX.worker}
            onChange={(e) => onWorker(e.target.value)}
            placeholder="이름"
            autoComplete="off"
          />
        </div>
        <div className="oh-paste-go">
          <button type="button" className="btn btn-primary oh-btn" disabled={busy || !!missing} onClick={onPreview}>
            {busy ? '읽는 중…' : '🔍 미리보기'}
          </button>
        </div>
      </div>
      {missing && text.trim() ? <p className="oh-hint is-warn">{missing}</p> : null}
      <p className="oh-hint">미리보기는 아무것도 저장하지 않아요. 확인한 뒤 [저장]을 눌러야 앱에 기록돼요.</p>
    </div>
  );
}
