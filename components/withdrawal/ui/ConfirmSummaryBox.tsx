import Link from 'next/link';
import type { ReactNode } from 'react';
import type { ConfirmLineView, ConfirmProgress, ReturnConfirm } from '@/lib/withdrawal/types';
import { lineLabel } from '@/lib/withdrawal/confirmMatch';
import { kstStamp } from '../wdFormat';
import { ymdShort } from './cfFormat';

/** 상세 상자의 줄 하나 = 확인서 줄 상태 + 실제로 들어온 값(들어옴일 때만) */
export type SummaryRow = {
  view: ConfirmLineView;
  /** 들어온 기기의 실제 값(저장된 units — 없으면 확인서 값으로 보여 줌) */
  actualAssetId?: string;
  actualSerial?: string;
};

/**
 * 상세 화면 "확인서 R-… — 3대 중 2대 들어옴" 상자(설계 §8-2). 보여 주기만(서버·상태 없음).
 *
 * props
 * - confirm  : 저장된 확인서 사본(ReturnConfirm — docNo·type·company·date·region)
 * - rows     : 줄마다 {view, actualAssetId?, actualSerial?} — view = confirmLineStatuses(사본, units, missing_units, earlier) 의 한 줄
 * - progress : confirmProgress(...)
 * - note?    : 보고 특이사항(있을 때만 아래에 보임)
 * - remainHref? : 있으면 `같은 확인서로 나머지 보고 쓰기` 링크(부모가 남은 줄이 있을 때만 `/withdrawal/new?confirm=<id>` 로)
 * (note 를 안 주면 특이사항 칸은 안 보임 — 확인서가 여러 장이면 마지막 상자에만 주세요)
 */
export default function ConfirmSummaryBox({
  confirm,
  rows,
  progress,
  note,
  remainHref,
  image,
  onViewImage,
  attachSlot,
}: {
  confirm: Pick<ReturnConfirm, 'docNo' | 'type' | 'company' | 'date' | 'region'>;
  rows: SummaryRow[];
  progress: ConfirmProgress;
  note?: string;
  remainHref?: string;
  /** 이 확인서의 그림(저장된 보고의 confirmImages 한 칸) — 없으면 "그림 없음" + attachSlot */
  image?: { pageCount: number; capturedAt: string } | null;
  /** `보기` — 누를 때만 그림을 내려받음(부모가 PhotoLightbox) */
  onViewImage?: () => void;
  /** 그림 없을 때 `📄 확인서 그림 붙이기` 단추·진행 카드(부모가 정함 — 시험 보고엔 안 줌) */
  attachSlot?: ReactNode;
}) {
  const gotten = progress.inNow + progress.inEarlier;
  const allIn = progress.total > 0 && gotten === progress.total;
  return (
    <section className={`wd-cf-sum${allIn ? ' all' : progress.missing || progress.open ? ' part' : ''}`}>
      <div className="wd-cf-sum-head">
        <b className="wd-cf-doc">확인서 {confirm.docNo}</b>
        <span className={`wd-badge ${confirm.type === '교체' ? 'tone-warn' : 'tone-cat'}`}>{confirm.type}</span>
        <span className="wd-cf-co">{confirm.company}</span>
        {confirm.date && <span className="wd-cf-date">{ymdShort(confirm.date)}</span>}
      </div>
      <div className="wd-cf-sum-title">
        {progress.total}대 중 {progress.inNow}대 들어옴
        {progress.inEarlier > 0 && <span className="wd-cf-sub"> · 이미 보고된 {progress.inEarlier}대</span>}
        {progress.missing > 0 && <span className="wd-cf-note-warn"> · 안 들어옴 {progress.missing}대</span>}
        {progress.open > 0 && <span className="wd-cf-note-warn"> · 이유 없이 남은 {progress.open}대</span>}
      </div>

      <div className="wd-cf-sum-img">
        {image ? (
          <>
            <span>
              📄 확인서 그림 {image.pageCount}장{kstStamp(image.capturedAt) ? ` · ${kstStamp(image.capturedAt)} 영업 양식` : ''}
            </span>
            {onViewImage && (
              <button type="button" className="btn btn-ghost wd-btn" onClick={onViewImage}>
                보기
              </button>
            )}
          </>
        ) : (
          <>
            <span className="wd-cf-sub">📄 확인서 그림 없음</span>
            {attachSlot}
          </>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="wd-cf-empty">확인서 줄 기록이 없어요.</div>
      ) : (
        <ul className="wd-cf-sum-list">
          {rows.map((r) => {
            const { line, status } = r.view;
            if (status.state === 'not_target') return null;
            const ids =
              status.state === 'in'
                ? [r.actualAssetId || line.assetId, r.actualSerial || line.serial].filter(Boolean).join(' / ')
                : [line.assetId, line.serial].filter(Boolean).join(' / ');
            return (
              <li key={line.lineKey} className={`wd-cf-sum-row ${status.state}`}>
                <span className="wd-cf-sum-mark">
                  {status.state === 'in' && <span className="wd-badge tone-good">✅ 들어옴</span>}
                  {status.state === 'locked' && <span className="wd-badge tone-muted">🔒 {ymdShort(status.earlier.reportDate)} 보고</span>}
                  {status.state === 'missing' && <span className="wd-badge tone-warn">⏸ 안 들어옴</span>}
                  {status.state === 'open' && <span className="wd-badge tone-bad">이유 없음</span>}
                </span>
                <span className="wd-cf-sum-what">
                  <b>{lineLabel(line)}</b>
                  {ids && <span className="wd-cf-ids"> {ids}</span>}
                  {status.state === 'missing' && (
                    <span className="wd-cf-sub">
                      {' '}
                      — {status.reason}
                      {status.text ? `: ${status.text}` : ''}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {note && (
        <div className="wd-cf-sum-note">
          <b>특이사항</b>
          <span>{note}</span>
        </div>
      )}
      {remainHref && (
        <Link className="btn btn-ghost wd-btn wd-cf-remain" href={remainHref}>
          같은 확인서로 나머지 보고 쓰기
        </Link>
      )}
    </section>
  );
}
