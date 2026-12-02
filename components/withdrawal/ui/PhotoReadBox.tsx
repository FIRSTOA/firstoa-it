'use client';

import { useRef } from 'react';

/**
 * `🔢 사진으로 기기 채우기` 단추 + 읽기 결과 상자 — 보여 주기만(서버 호출 없음). 화면(WithdrawalForm)이 props 로 연결.
 * 확인서 없이 쓰기(flow 'none')에서만 쓰세요.
 *
 * props 모양(전부 아래 그대로):
 * - onPick(files: File[])   : 단추로 고른 사진들(비어 있으면 안 부름). 고른 뒤 input 값은 비워 같은 사진을 또 고를 수 있음.
 * - disabled?: boolean      : 단추 잠금(올리는 중 등 — 부모 정함)
 * - progress?: { done: number; total: number } | null
 *                           : 올리고 읽는 중이면 "사진 올리고 읽는 중 7/20"(없거나 null 이면 안 보임)
 * - summary?: { photos: number; devices: number; auto: number; confirm: number; notFound: number } | null
 *                           : 읽으려고 올린 사진이 있을 때만 넘김(없으면 요약 줄 안 보임).
 *                             photos=읽으려고 올린 사진 수 · devices=기기 수 · auto=저절로 이음 · confirm=눌러서 확인 · notFound=못 찾음
 * - failed?: { no: number; path: string; reason: string }[]
 *                           : 못 읽은 사진(no = 사진 목록의 몇 번째, 1부터). 줄마다 `다시 읽기`
 * - onReread?(path: string) : `다시 읽기` 누름. 안 넘기면 단추 없음
 * - limitNote?: string | null : 한도 안내 글(예: "오늘 사진 읽기 한도를 다 썼어요 — 손으로 적어 주세요"). 있으면 노란 줄
 * - lookupFailed?: boolean  : 임대리스트 묶음 찾기가 실패했을 때 true → `🔁 다시 찾기` 줄(빨강)
 * - onRetryLookup?()        : `🔁 다시 찾기` 누름
 * - lookupBusy?: boolean    : 묶음 찾는 중이면 "임대리스트에서 n대 한 번에 찾는 중…" 줄용 true
 */
export type PhotoReadSummaryView = { photos: number; devices: number; auto: number; confirm: number; notFound: number };
export type PhotoReadFailedView = { no: number; path: string; reason: string };

export default function PhotoReadBox({
  onPick,
  disabled = false,
  progress,
  summary,
  failed,
  onReread,
  limitNote,
  lookupFailed = false,
  onRetryLookup,
  lookupBusy = false,
}: {
  onPick: (files: File[]) => void;
  disabled?: boolean;
  progress?: { done: number; total: number } | null;
  summary?: PhotoReadSummaryView | null;
  failed?: PhotoReadFailedView[];
  onReread?: (path: string) => void;
  limitNote?: string | null;
  lookupFailed?: boolean;
  onRetryLookup?: () => void;
  lookupBusy?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = !!progress && progress.total > 0;

  return (
    <div className="wd-read">
      <button type="button" className="btn btn-primary wd-btn wd-read-btn" disabled={disabled} onClick={() => inputRef.current?.click()}>
        🔢 사진으로 기기 채우기
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) onPick(files);
        }}
      />
      <p className="wd-read-help">라벨(자산번호 스티커·S/N)이 또렷하게 — 한 대씩 찍으면 가장 정확해요. 이 사진도 보고 사진에 들어가요.</p>

      {busy && (
        <div className="wd-read-line live" role="status">
          ⏳ 사진 올리고 읽는 중 {progress!.done}/{progress!.total}
        </div>
      )}
      {lookupBusy && !busy && (
        <div className="wd-read-line live" role="status">
          🔎 임대리스트에서 한 번에 찾는 중…
        </div>
      )}

      {summary && (
        <div className="wd-read-sum">
          사진 <b>{summary.photos}</b>장 → 기기 <b>{summary.devices}</b>대
          <span className="wd-read-sum-part good">저절로 이음 {summary.auto}</span>
          <span className="wd-read-sum-part warn">눌러서 확인 {summary.confirm}</span>
          <span className={`wd-read-sum-part${summary.notFound ? ' bad' : ''}`}>못 찾음 {summary.notFound}</span>
        </div>
      )}

      {failed && failed.length > 0 && (
        <ul className="wd-read-fails">
          {failed.map((f) => (
            <li key={f.path} className="wd-read-fail">
              <span className="wd-read-fail-text">
                <b>{f.no}번 사진</b> · ⚠ {f.reason}
              </span>
              {onReread && (
                <button type="button" className="btn btn-ghost wd-btn wd-read-again" disabled={disabled || busy} onClick={() => onReread(f.path)}>
                  다시 읽기
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {limitNote && <div className="wd-read-limit">⚠ {limitNote}</div>}

      {lookupFailed && (
        <div className="wd-read-lookupfail" role="alert">
          <span>❌ 임대리스트를 묶어서 찾지 못했어요. 찾지 못한 건지 알 수 없어서 아직 보낼 수 없어요.</span>
          {onRetryLookup && (
            <button type="button" className="btn btn-ghost wd-btn" disabled={disabled} onClick={onRetryLookup}>
              🔁 다시 찾기
            </button>
          )}
        </div>
      )}
    </div>
  );
}
