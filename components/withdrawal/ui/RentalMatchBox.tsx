'use client';

import type { RentalCandidate, RentalLookupResult, RentalRecord } from '@/lib/withdrawal/types';
import { MATCHED_BY_LABEL } from '../wdFormat';

/** 기기 하나의 임대리스트 찾기 상태(화면) — error 를 none 으로 보지 않음(설계 §5-2 5번) */
export type LookupView = { status: 'idle' } | { status: 'loading' } | { status: 'done'; result: RentalLookupResult };

const isRenting = (s: string) => /임대\s*중/.test(s);

/** 임대리스트 기록 한 건 — 업체·현장·상태·계약일·순번·품목/모델·자산번호/S/N(W30 칸만) */
export function RentalRecordLines({ rec }: { rec: RentalRecord }) {
  const product = [rec.item, [rec.maker, rec.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  return (
    <div className="wd-rec">
      <div className="wd-rec-top">
        <b className="wd-rec-vendor">{rec.vendor || '(업체 없음)'}</b>
        {rec.site && <span className="wd-rec-site">{rec.site}</span>}
        {rec.status && <span className={`wd-st${isRenting(rec.status) ? ' on' : ''}`}>{rec.status}</span>}
      </div>
      <div className="wd-rec-meta">
        {rec.contractDate && <span>계약 {rec.contractDate}</span>}
        {rec.endDate && <span>종료 {rec.endDate}</span>}
        {rec.seq && <span>순번 {rec.seq}</span>}
        {rec.region && <span>{rec.region}</span>}
      </div>
      {product && <div className="wd-rec-meta">{product}</div>}
      <div className="wd-rec-ids">
        <span>자산번호 {rec.assetCode || '없음'}</span>
        <span>S/N {rec.serial || '없음'}</span>
      </div>
    </div>
  );
}

/**
 * 임대리스트 찾기 결과 — 후보는 `이 기록이 맞아요` 를 눌러야 붙음(W6, 자동 없음), 고를 수 없는 품목은 흐리게(W3),
 * 못 찾으면 빨간 상자 + ☐ 임대리스트에 없는 기기예요(W7), 찾기 실패는 "다시 찾기"(보내기 막음).
 */
export default function RentalMatchBox({
  lookup,
  chosen,
  chosenProblem,
  notInList,
  showNoMatch,
  disabled = false,
  onChoose,
  onUnchoose,
  onRetry,
  onNotInList,
  onShowNoMatch,
}: {
  lookup: LookupView;
  chosen: RentalCandidate | null;
  /** 고른 뒤 자산번호·S/N 을 고쳐 기록과 안 맞을 때 이유 */
  chosenProblem: string | null;
  notInList: boolean;
  /** "맞는 기록이 없어요"를 눌러 체크 칸을 펼쳤는지 */
  showNoMatch: boolean;
  disabled?: boolean;
  onChoose: (c: RentalCandidate) => void;
  onUnchoose: () => void;
  onRetry: () => void;
  onNotInList: (v: boolean) => void;
  onShowNoMatch: () => void;
}) {
  // 고른 기록이 지금 칸과 맞으면 그것만 보여 줌
  if (chosen && !chosenProblem) {
    return (
      <div className="wd-match ok">
        <div className="wd-match-head">
          <span>✅ 임대리스트 기록과 이었어요</span>
          <button type="button" className="wd-link" onClick={onUnchoose} disabled={disabled}>
            다시 고르기
          </button>
        </div>
        <RentalRecordLines rec={chosen} />
      </div>
    );
  }

  const r = lookup.status === 'done' ? lookup.result : null;
  const selectable = r?.state === 'found' ? r.candidates.filter((c) => c.selectable).length : 0;
  // 체크 칸: 정말 없음 / 고를 수 있는 기록이 없음 / "맞는 기록이 없어요"를 펼침 / 이미 체크해 둠
  const canCheck = notInList || r?.state === 'none' || (r?.state === 'found' && (selectable === 0 || showNoMatch));
  const warning = r && (r.state === 'found' || r.state === 'none') ? r.warning : undefined;

  return (
    <div className="wd-match-wrap">
      {chosen && chosenProblem && (
        <div className="wd-match bad" role="alert">
          <div className="wd-match-head">
            <span>⚠ {chosenProblem}</span>
            <button type="button" className="wd-link" onClick={onUnchoose} disabled={disabled}>
              고른 기록 빼기
            </button>
          </div>
          <RentalRecordLines rec={chosen} />
        </div>
      )}

      {lookup.status === 'loading' && <div className="wd-match-note">🔎 임대리스트에서 찾는 중…</div>}
      {r?.state === 'input' && <div className="wd-match-note">{r.message}</div>}
      {warning && <div className="wd-match-warn">⚠ {warning}</div>}

      {r?.state === 'error' && (
        <div className="wd-match bad" role="alert">
          <div>❌ {r.error}</div>
          <div className="wd-match-sub">찾지 못한 건지 알 수 없어서 이 기기는 아직 보낼 수 없어요.</div>
          <button type="button" className="btn btn-ghost wd-btn" onClick={onRetry} disabled={disabled}>
            🔁 다시 찾기
          </button>
        </div>
      )}

      {r?.state === 'none' && (
        <div className="wd-match bad">
          <div>
            <b>임대리스트에서 못 찾았어요.</b> 자산번호·S/N 을 다시 확인해 주세요.
          </div>
          {r.note && <div className="wd-match-sub">{r.note}</div>}
        </div>
      )}

      {r?.state === 'found' && (
        <div className="wd-cands">
          <div className="wd-match-sub">
            임대리스트 기록 {r.candidates.length}건 — 맞는 기록의 <b>이 기록이 맞아요</b> 를 눌러 주세요.
          </div>
          {r.candidates.map((c) => (
            <div key={`${c.rentalRow}`} className={`wd-cand${c.selectable ? '' : ' off'}`}>
              <RentalRecordLines rec={c} />
              <div className="wd-cand-foot">
                <span className="wd-cand-by">{MATCHED_BY_LABEL[c.matchedBy]}</span>
                {c.selectable ? (
                  <button type="button" className="btn btn-primary wd-btn" onClick={() => onChoose(c)} disabled={disabled}>
                    이 기록이 맞아요
                  </button>
                ) : (
                  <span className="wd-cand-off">데스크탑·노트북·모니터가 아니라 고를 수 없어요</span>
                )}
              </div>
            </div>
          ))}
          {selectable > 0 && !showNoMatch && !notInList && (
            <button type="button" className="wd-link" onClick={onShowNoMatch} disabled={disabled}>
              여기에 맞는 기록이 없어요
            </button>
          )}
        </div>
      )}

      {canCheck && (
        <label className={`wd-check wd-notinlist${notInList ? ' on' : ''}`}>
          <input type="checkbox" checked={notInList} disabled={disabled} onChange={(e) => onNotInList(e.target.checked)} />
          <span>
            임대리스트에 없는 기기예요
            <small>체크하면 기록 없이 보내고, 카톡 글 끝에 &lsquo;(임대리스트 없음)&rsquo;이 붙어요.</small>
          </span>
        </label>
      )}
    </div>
  );
}
