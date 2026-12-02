'use client';

import { useRef, useState } from 'react';
import type { ReceivingReportUnit } from '@/lib/receivingReport/types';
import type { ReceivingReportState } from './useReceivingPhotos';

type Props = {
  rr: ReceivingReportState;
  /** 처리 중이면 입력 잠금 */
  disabled: boolean;
  /** 체크 상자를 보일지 — 뒤늦게 보내기 창은 늘 보냄이라 false */
  showToggle: boolean;
  /** 이번에 보고에 들어갈 기기 수(50대 넘으면 체크 막힘 — R18) */
  unitCount: number;
  /** 미리보기용 기기 사본(창 값 기준) */
  getUnits: () => ReceivingReportUnit[];
};

/** 입고완료 창 안 "📨 카톡 '! IT 입고' 보고" 상자 — 사진 · 체크 · 작성자 · 특이사항 · 보낼 글 미리보기 */
export default function ReceivingReportBox({ rr, disabled, showToggle, unitCount, getUnits }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  if (rr.phase === 'idle' || rr.phase === 'disabled') return null;

  if (rr.phase === 'loading') {
    return (
      <div className="rr-box">
        <div className="rr-title">📨 카톡 &apos;! IT 입고&apos; 보고</div>
        <div className="rr-hint">준비 중…</div>
      </div>
    );
  }

  if (rr.phase === 'missingTable') {
    return (
      <div className="rr-box rr-box-off">
        <div className="rr-title">📨 카톡 &apos;! IT 입고&apos; 보고</div>
        <div className="rr-hint">
          SQL 먼저 — Supabase 에서 <code>supabase/receiving_report_schema.sql</code> 을 실행하면 켜져요. 입고완료는 지금처럼 그대로 돼요.
        </div>
      </div>
    );
  }

  if (rr.phase === 'error') {
    return (
      <div className="rr-box rr-box-off">
        <div className="rr-title">📨 카톡 &apos;! IT 입고&apos; 보고</div>
        <div className="rr-hint">{rr.errorText || '준비하지 못했어요 — 입고완료는 그대로 할 수 있어요.'}</div>
      </div>
    );
  }

  const tooMany = unitCount > rr.maxUnits;
  const on = rr.enabled && !tooMany;
  const uploading = rr.uploading !== null;
  const lock = disabled;

  return (
    <div className={`rr-box${on || !showToggle ? ' rr-box-on' : ''}`}>
      <div className="rr-title">📨 카톡 &apos;! IT 입고&apos; 보고</div>

      <div className="rr-photo-bar">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (fileRef.current) fileRef.current.value = '';
            if (files.length) void rr.addFiles(files);
          }}
        />
        <button
          type="button"
          className="btn btn-ghost rr-btn"
          disabled={lock || uploading || rr.photos.length >= rr.maxPhotos}
          onClick={() => fileRef.current?.click()}
        >
          {uploading && rr.uploading ? `올리는 중… (${rr.uploading.done}/${rr.uploading.total})` : '＋ 사진 더 (글자 안 읽고 보관만)'}
        </button>
        <span className="rr-hint">
          {rr.photos.length > 0 ? `보고 사진 ${rr.photos.length}장` : '스캔한 사진은 저절로 여기에 쌓여요'}
        </span>
      </div>

      {rr.photos.length > 0 && (
        <ul className="rr-photos">
          {rr.photos.map((p, i) => (
            <li key={p.path} className="rr-photo">
              <a href={p.url} target="_blank" rel="noreferrer" className="rr-photo-img" title="크게 보기">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={`보고 사진 ${i + 1}`} loading="lazy" />
              </a>
              <span className="rr-photo-no">{i + 1}</span>
              <button
                type="button"
                className="rr-photo-x"
                aria-label={`사진 ${i + 1} 지우기`}
                disabled={lock || uploading}
                onClick={() => void rr.removePhoto(p.path)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {rr.photoErrors.length > 0 && (
        <div className="rr-warn" role="alert">
          {rr.photoErrors.map((m, i) => (
            <div key={i}>{m}</div>
          ))}
        </div>
      )}

      {showToggle && (
        <label className={`rr-check${tooMany ? ' is-off' : ''}`}>
          <input
            type="checkbox"
            checked={on}
            disabled={lock || tooMany}
            onChange={(e) => rr.setEnabled(e.target.checked)}
          />
          <span>
            입고완료한 기기를 카톡 &apos;! IT 입고&apos;에 보고
            <span className="rr-hint"> {tooMany ? `— ${rr.maxUnits}대씩 나눠 주세요(지금 ${unitCount}대)` : '— 사진이 있으면 저절로 켜져요'}</span>
          </span>
        </label>
      )}

      {(on || !showToggle) && (
        <div className="rr-fields">
          <label className="rr-field">
            <span>작성자 <b className="required">*</b></span>
            <input
              className="rr-input"
              value={rr.author}
              onChange={(e) => rr.setAuthor(e.target.value)}
              placeholder="이름"
              maxLength={50}
              disabled={lock}
            />
          </label>
          {rr.people.length > 0 && (
            <div className="rr-chips">
              {rr.people.map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`chip${rr.author.trim() === n ? ' active' : ''}`}
                  disabled={lock}
                  onClick={() => rr.setAuthor(n)}
                >
                  {n}
                </button>
              ))}
            </div>
          )}
          <label className="rr-field">
            <span>특이사항 (선택)</span>
            <textarea
              className="rr-input"
              rows={2}
              value={rr.note}
              onChange={(e) => rr.setNote(e.target.value.slice(0, 300))}
              placeholder="예: 박스 찌그러짐"
              maxLength={300}
              disabled={lock}
            />
          </label>
          <details className="rr-preview" open={previewOpen} onToggle={(e) => setPreviewOpen((e.currentTarget as HTMLDetailsElement).open)}>
            <summary>보낼 글 미리보기 ▾</summary>
            {previewOpen && <pre className="rr-pre">{rr.previewMessage(getUnits())}</pre>}
            {previewOpen && (
              <div className="rr-hint">실제 글은 입고완료가 끝난 뒤 저장된 값으로 서버가 다시 만들어요. 매입가·구매 링크·비고는 안 가요.</div>
            )}
          </details>
        </div>
      )}
    </div>
  );
}
