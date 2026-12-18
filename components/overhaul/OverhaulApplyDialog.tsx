'use client';

import { OhBadge } from './OverhaulRowsTable';
import { mirrorInfo, stockInfo, type SaveRow, type Tone } from './ohTypes';

export type ApplyPhase = 'confirm' | 'saving' | 'done';

const SAVED_TEXT: Record<SaveRow['saved'], { text: string; tone: Tone }> = {
  new: { text: '새로 저장', tone: 'good' },
  updated: { text: '나중 것으로 바꿈', tone: 'good' },
  already: { text: '이미 저장돼 있었어요', tone: 'cyan' },
  skipped: { text: '저장 안 함', tone: 'muted' },
  failed: { text: '저장 못 함', tone: 'bad' },
};

/**
 * [저장] 확인 창 → 결과 표. 위(OverhaulPage)가 서버 액션을 부르고 phase·results 를 내려줌.
 * 시트 거울·IT재고 쓰기가 꺼져 있으면 "앱에만 저장" 안내를 확인 창과 결과 둘 다에 띄움(실패를 성공처럼 보이지 않게 — 안 쓴 것은 "안 함").
 */
export default function OverhaulApplyDialog({
  open,
  phase,
  rows,
  replaceCount,
  specCount,
  placeCount,
  mirrorOn,
  stockWriteOn,
  results,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  phase: ApplyPhase;
  /** 저장하려는 기기(조각 순서 + 자산번호) */
  rows: { index: number; assetId: string }[];
  replaceCount: number;
  specCount: number;
  /** 📍 선반 위치를 적은 기기 수(저장할 때 IT재고 J 도 바뀜) */
  placeCount: number;
  mirrorOn: boolean;
  stockWriteOn: boolean;
  results: SaveRow[] | null;
  error: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  if (!open) return null;
  const idOf = (index: number) => rows.find((r) => r.index === index)?.assetId || `${index + 1}번째`;
  const count = (k: SaveRow['saved']) => (results ?? []).filter((r) => r.saved === k).length;
  const saved = count('new') + count('updated');
  const failed = count('failed');
  const offBoth = !mirrorOn && !stockWriteOn;

  return (
    <div className="modal-overlay open" role="dialog" aria-modal="true" aria-label="저장 확인" onClick={phase === 'saving' ? undefined : onClose}>
      <div className="modal oh-dialog" onClick={(e) => e.stopPropagation()}>
        {phase === 'confirm' ? (
          <>
            <h2>{rows.length}대를 앱에 저장할까요?</h2>
            <p className="sub">저장하면 오버홀 기록이 앱에 남아요.</p>
            <ul className="oh-dlg-list">
              <li>
                저장할 기기 <b>{rows.length}대</b>
              </li>
              {replaceCount ? (
                <li>
                  같은 날 기록을 나중 것으로 바꿈 <b>{replaceCount}대</b>
                </li>
              ) : null}
              <li>
                시트 '오버홀사양' 거울: <b>{mirrorOn ? '같이 적어요' : '안 적어요(꺼짐)'}</b>
              </li>
              <li>
                IT재고 사양 바꾸기: <b>{stockWriteOn ? `${specCount}대` : '안 바꿔요(꺼짐)'}</b>
              </li>
              <li>
                IT재고 위치(선반) 적기: <b>{stockWriteOn ? (placeCount ? `${placeCount}대` : '안 적어요(빈 칸)') : '안 적어요(꺼짐)'}</b>
              </li>
            </ul>
            {offBoth ? <div className="oh-band is-warn">미리보기 단계 — 시트·IT재고엔 아직 안 써요. 앱에만 저장돼요.</div> : null}
            {error ? <div className="oh-band is-bad">{error}</div> : null}
            <div className="modal-footer oh-dlg-foot">
              <button type="button" className="btn btn-ghost oh-btn" onClick={onClose}>
                취소
              </button>
              <button type="button" className="btn btn-primary oh-btn" onClick={onConfirm} disabled={rows.length === 0}>
                저장 ({rows.length}대)
              </button>
            </div>
          </>
        ) : null}

        {phase === 'saving' ? (
          <>
            <h2>저장하는 중이에요…</h2>
            <p className="sub">창을 닫지 말고 기다려 주세요. 기기가 많으면 1분 넘게 걸릴 수 있어요.</p>
            <div className="oh-progress" aria-busy="true">
              <span />
            </div>
          </>
        ) : null}

        {phase === 'done' ? (
          <>
            <h2>{error && !results ? '저장하지 못했어요' : '저장 결과'}</h2>
            {error ? <div className="oh-band is-bad">{error}</div> : null}
            {results ? (
              <>
                <p className="oh-total">
                  저장 <b>{saved}</b> · 이미 있음 <b>{count('already')}</b> · 못 함 <b className={failed ? 'oh-bad' : undefined}>{failed}</b>
                </p>
                {results.some((r) => r.mirror && ['pending', 'conflict', 'error'].includes(r.mirror.state)) ? (
                  <div className="oh-band is-warn">앱에는 저장됐지만 오버홀 시트에 못 적은 기록이 있어요 — 화면 위 [🔁 다시 적기]로 다시 시도할 수 있어요.</div>
                ) : null}
                {offBoth ? <div className="oh-band is-warn">앱에만 저장했어요 — 시트·IT재고는 아직 안 썼어요(꺼져 있음).</div> : null}
                <table className="m-cards oh-table oh-result">
                  <thead>
                    <tr>
                      <th data-m="title">자산번호</th>
                      <th data-m="badge" data-label="앱 저장">
                        앱 저장
                      </th>
                      <th data-m="inline" data-label="시트">
                        시트
                      </th>
                      <th data-m="inline" data-label="IT재고">
                        IT재고
                      </th>
                      <th data-m="sub">이유</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((r) => {
                      const s = SAVED_TEXT[r.saved] ?? SAVED_TEXT.skipped;
                      const m = mirrorInfo(r.mirror, mirrorOn ? '안 함' : '꺼짐');
                      const st = stockInfo(r.stockSpec, stockWriteOn ? '안 함' : '꺼짐');
                      const pl = r.stockPlace ? stockInfo(r.stockPlace, stockWriteOn ? '안 함' : '꺼짐') : null;
                      // 시리얼은 `왜 다른지 보기` 창에서 켠 줄에만 결과가 옴(2026-12-18 2차)
                      const sr = r.stockSerial ? stockInfo(r.stockSerial, stockWriteOn ? '안 함' : '꺼짐') : null;
                      // 앱 저장 이유 + 안 된 시트·IT재고 쪽 이유(쉬운 말, 값 없음)
                      const notes = [
                        r.reason,
                        r.workTime ? r.workTime.text : '',
                        r.mirror && ['pending', 'conflict', 'error'].includes(r.mirror.state) ? `시트: ${r.mirror.text}` : '',
                        r.stockSpec && ['refused', 'error', 'stopped', 'skipped'].includes(r.stockSpec.state) ? `IT재고 사양: ${r.stockSpec.text}` : '',
                        r.stockPlace && ['refused', 'error', 'stopped', 'skipped'].includes(r.stockPlace.state) ? `IT재고 위치: ${r.stockPlace.text}` : '',
                        r.stockSerial && ['refused', 'error', 'stopped', 'skipped'].includes(r.stockSerial.state) ? `IT재고 시리얼: ${r.stockSerial.text}` : '',
                      ].filter(Boolean);
                      return (
                        <tr key={r.index}>
                          <td>{idOf(r.index)}</td>
                          <td>
                            <OhBadge tone={s.tone}>{s.text}</OhBadge>
                          </td>
                          <td>
                            <OhBadge tone={m.tone}>{m.text}</OhBadge>
                          </td>
                          <td>
                            <div className="oh-line">
                              <span className="oh-dim">사양</span> <OhBadge tone={st.tone}>{st.text}</OhBadge>
                            </div>
                            {pl ? (
                              <div className="oh-line">
                                <span className="oh-dim">위치</span> <OhBadge tone={pl.tone}>{pl.text}</OhBadge>
                              </div>
                            ) : null}
                            {sr ? (
                              <div className="oh-line">
                                <span className="oh-dim">시리얼</span> <OhBadge tone={sr.tone}>{sr.text}</OhBadge>
                              </div>
                            ) : null}
                          </td>
                          <td>{notes.join(' / ')}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            ) : null}
            <div className="modal-footer oh-dlg-foot">
              <button type="button" className="btn btn-primary oh-btn" onClick={onClose}>
                닫기
              </button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
