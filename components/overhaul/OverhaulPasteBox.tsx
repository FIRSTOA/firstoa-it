'use client';

import { useState } from 'react';
import { OVERHAUL_FIELD_MAX, OVERHAUL_PASTE_MAX_BYTES, OVERHAUL_WORKERS } from '@/lib/overhaulSpec/config';
import './overhaulWorker.css';

/** 고르개의 「직접 입력」 값. 이니셜로는 쓸 수 없는 글자라 사람이 적은 값과 안 겹침. */
const WORKER_CUSTOM = '__custom__';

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
  // 작업자 = 목록에서 고르기 또는 직접 입력. 목록에 없는 값(옛 기억·직접 입력)이면 저절로 입력칸으로.
  const [custom, setCustom] = useState(false);
  const inList = OVERHAUL_WORKERS.includes(worker);
  const showCustom = custom || (worker !== '' && !inList);
  const bytes = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(text).length : text.length;
  const tooBig = bytes > OVERHAUL_PASTE_MAX_BYTES;
  const dateBad = !date || date < minDate || date > maxDate;
  const missing = !text.trim() ? '원문을 붙여 넣어 주세요' : !worker.trim() ? '작업자를 골라 주세요' : dateBad ? '날짜가 범위 밖이에요' : tooBig ? '글이 너무 길어요' : '';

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
          {showCustom ? (
            <>
              <input
                id="oh-worker"
                type="text"
                value={worker}
                maxLength={OVERHAUL_FIELD_MAX.worker}
                onChange={(e) => onWorker(e.target.value)}
                placeholder="이니셜(예: ABC)"
                autoComplete="off"
              />
              <button
                type="button"
                className="ohw-back"
                onClick={() => {
                  setCustom(false);
                  onWorker('');
                }}
              >
                목록에서 고르기
              </button>
            </>
          ) : (
            <select
              id="oh-worker"
              className="ohw-select"
              value={inList ? worker : ''}
              onChange={(e) => {
                if (e.target.value === WORKER_CUSTOM) {
                  setCustom(true);
                  onWorker('');
                } else {
                  onWorker(e.target.value);
                }
              }}
            >
              <option value="">고르기</option>
              {OVERHAUL_WORKERS.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
              <option value={WORKER_CUSTOM}>➕ 직접 입력</option>
            </select>
          )}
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
