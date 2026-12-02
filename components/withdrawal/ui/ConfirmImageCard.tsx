'use client';

import { useCallback, useState } from 'react';
import PhotoLightbox from '@/components/PhotoLightbox';
import type { ConfirmImageState } from '../useConfirmImages';

/**
 * 확인서 그림 카드(설계 docs/tasks/2026-12-01-withdrawal-confirm-image.md I15·I18) — 확인서 블록 맨 위.
 * 만드는 중(축소 미리보기 iframe 이 **보이는 자리**에 있어야 크롬이 그리기를 안 멈춤) · 준비됨(누르면 크게) · 못 만듦(+ 다시 만들기).
 *
 * props
 * - confirmId / docNo : 확인서
 * - state             : useConfirmImages().states[confirmId] (없으면 곧 시작 — 미리보기 자리만 먼저 그림)
 * - registerFrame     : useConfirmImages().registerFrame — iframe ref 로 넘김
 * - onRemake          : 🔄 다시 만들기
 * - disabled?         : 보내는 중
 * - title?            : 크게 볼 때 위 제목(기본 'R-… 확인서 그림')
 *
 * iframe 은 sandbox="allow-scripts" 뿐(속성·크기·내용은 캡처 모듈이 정함). 여기서 HTML 을 만지지 않음.
 */
export default function ConfirmImageCard({
  confirmId,
  docNo,
  state,
  registerFrame,
  onRemake,
  disabled = false,
  title,
  mode = 'form',
}: {
  confirmId: string;
  docNo: string;
  state: ConfirmImageState | undefined;
  registerFrame: (confirmId: string, el: HTMLIFrameElement | null) => void;
  onRemake: () => void;
  disabled?: boolean;
  title?: string;
  /** form = 새 보고 쓰는 중 / attach = 보낸 보고 상세에서 나중에 붙이는 중(문구만 다름) */
  mode?: 'form' | 'attach';
}) {
  const [zoom, setZoom] = useState<number | null>(null);
  const frameRef = useCallback((el: HTMLIFrameElement | null) => registerFrame(confirmId, el), [registerFrame, confirmId]);

  const phase = state?.phase ?? 'queued';
  const busy = phase === 'queued' || phase === 'making' || phase === 'uploading';
  const urls = state ? (state.localUrls.length ? state.localUrls : state.savedUrls) : [];
  const label = docNo || '확인서';

  return (
    <div className={`wd-cfimg ${busy ? 'busy' : phase}`} data-phase={phase}>
      <div className="wd-cfimg-head">
        <b>📄 확인서 그림</b>
        {phase === 'queued' && <span className="wd-cfimg-st">순서를 기다리는 중…</span>}
        {phase === 'making' && (
          <span className="wd-cfimg-st">
            만드는 중{state && state.total > 0 ? ` ${state.page}/${state.total}` : ''}
          </span>
        )}
        {phase === 'uploading' && (
          <span className="wd-cfimg-st">
            올리는 중 {state?.page ?? 0}/{state?.total ?? 0}
          </span>
        )}
        {phase === 'ready' && <span className="wd-cfimg-st ok">✅ 준비됨 {urls.length || state?.total || 0}장</span>}
        {phase === 'failed' && <span className="wd-cfimg-st bad">⚠ 못 만듦</span>}
      </div>

      {busy && (
        <div className="wd-cfimg-body">
          {/* 화면 밖·display:none 이면 크롬이 멈추므로 보이는 자리에 작게(transform 축소) */}
          <div className="wd-cfimg-prev" aria-hidden="true">
            <iframe ref={frameRef} title={`${label} 그림 만드는 중`} sandbox="allow-scripts" tabIndex={-1} />
          </div>
          <div className="wd-cfimg-note">영업 확인서를 그림으로 만들고 있어요 — 몇 초 걸려요. 이 화면을 그대로 두세요.</div>
        </div>
      )}

      {phase === 'ready' && (
        <div className="wd-cfimg-body">
          <div className="wd-cfimg-note">{mode === 'attach' ? '그림이 다 올라갔어요 — 앨범에 붙이는 중이에요…' : '앨범(사진 모아보기) 맨 위에 같이 들어가요.'}</div>
          <div className="wd-cfimg-acts">
            {urls.length > 0 && (
              <button type="button" className="btn btn-ghost wd-btn" onClick={() => setZoom(0)}>
                🔍 크게 보기
              </button>
            )}
            <button type="button" className="btn btn-ghost wd-btn" onClick={onRemake} disabled={disabled}>
              🔄 다시 만들기
            </button>
          </div>
          {state && state.notes.length > 0 && (
            <ul className="wd-cfimg-notes">
              {state.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {phase === 'failed' && (
        <div className="wd-cfimg-body">
          <div className="wd-cfimg-fail" role="status">
            {state?.reason || '그림을 만들지 못했어요.'}
          </div>
          <div className="wd-cfimg-note">
            {mode === 'attach' ? '아직 붙이지 못했어요 — 🔄 다시 만들기로 한 번 더 해 보세요.' : '그림 없이 보내져요 — 나중에 상세에서 붙일 수 있어요.'}
          </div>
          <div className="wd-cfimg-acts">
            <button type="button" className="btn btn-ghost wd-btn" onClick={onRemake} disabled={disabled}>
              🔄 다시 만들기
            </button>
          </div>
        </div>
      )}

      {zoom !== null && urls.length > 0 && (
        <PhotoLightbox photos={urls.map((u) => ({ url: u }))} startIndex={Math.min(zoom, urls.length - 1)} title={title ?? `${label} 확인서 그림`} onClose={() => setZoom(null)} />
      )}
    </div>
  );
}
