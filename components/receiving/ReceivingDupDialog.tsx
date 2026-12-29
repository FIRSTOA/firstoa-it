'use client';

/**
 * 입고 등록 전 "입고대기에 같은 기기가 있어요" 확인 창 — 설계 docs/tasks/2026-12-17-receiving-duplicate-check.md(§0-답 우선).
 *
 *  mode 'single'(＋ 입고 등록 한 묶음) = [이 줄을 입고완료 처리] · [그래도 새로 등록] · [취소]
 *  mode 'batch'(붙여넣기·구매입력·사진 일괄, 여러 줄)  = [그래도 전부 등록] · [취소]
 *    └ 사용자 답 A4 — **한 줄이라도 걸리면 아무것도 등록하지 않고 멈춤**("걸리는 줄만 빼고 등록"은 만들지 않음)
 *
 * 이 창은 **아무것도 쓰지 않습니다** — 부른 쪽에 고른 결과만 돌려줍니다(S1·S2).
 * `confirm()` 을 쓰지 않고 `.modal-overlay` 로(카톡 인앱 브라우저가 confirm 을 무시함, S7).
 */
import { useMemo, useState } from 'react';
import {
  DUP_SHOW_MAX,
  DUP_WHY_LABEL,
  dupCandidateLabel,
  dupInputCount,
  dupRowCount,
  hasAssetHit,
  type DupGroup,
  type DupHit,
} from '@/lib/receivingDuplicate';
import { formatKstDateTime } from '@/lib/stocktake';
import './receivingDup.css';

/**
 * 창이 돌려주는 답. `warn` 은 창이 아니라 **조회가 실패했을 때** 부른 쪽이 붙이는 안내 —
 * 등록을 막지 않고(S6) 등록이 끝난 뒤 알림 글 뒤에 덧붙입니다.
 */
export type DupAnswer = { action: 'proceed'; warn?: string } | { action: 'complete'; ids: string[] } | { action: 'cancel' };

type Props = {
  mode: 'single' | 'batch';
  groups: DupGroup[];
  /** 지금 등록하려는 전체 줄 수(여러 줄일 때 "20줄 중 3줄") */
  totalInputs: number;
  /** 입고대기 줄이나 넣는 기기가 아주 많아 일부만 비교했을 때 */
  truncated: boolean;
  onDone: (answer: DupAnswer) => void;
};

/** 등록일 — 한국 날짜(YYYY.MM.DD). 시각 포맷은 lib/stocktake.ts 한 곳 */
function dayOf(iso: string): string {
  return iso ? formatKstDateTime(iso).slice(0, 10) : '-';
}

function HitRow({ hit, checked, onToggle }: { hit: DupHit; checked?: boolean; onToggle?: () => void }) {
  const { row, why, kindDiffers } = hit;
  return (
    <tr>
      {onToggle && (
        <td className="rdup-check">
          <input type="checkbox" checked={checked} onChange={onToggle} aria-label={`순번 ${row.seq} 고르기`} />
        </td>
      )}
      <td className="rdup-nw">순번 {row.seq}</td>
      <td>
        <span className={`rdup-tag rdup-tag-${why}`}>{DUP_WHY_LABEL[why]}</span>
      </td>
      <td className="rdup-nw">{row.category || '-'}</td>
      <td className="rdup-model">{row.model || '-'}</td>
      <td>{row.assetId || '-'}</td>
      <td className="rdup-nw">{row.quantity > 1 ? `${row.quantity}개` : '1'}</td>
      <td className="rdup-nw">
        {row.kind || '-'}
        {kindDiffers && <span className="rdup-tag rdup-tag-kind">유형이 달라요</span>}
      </td>
      <td className="rdup-nw">{dayOf(row.createdAt)}</td>
    </tr>
  );
}

export default function ReceivingDupDialog({ mode, groups, totalInputs, truncated, onDone }: Props) {
  const single = mode === 'single';
  const shown = useMemo(() => groups.map((g) => ({ group: g, hits: g.hits.slice(0, DUP_SHOW_MAX) })), [groups]);
  // 2건 이상이면 처음엔 아무것도 안 고른 상태(잘못 고른 줄을 입고완료하면 IT재고에 잘못된 줄이 생김)
  const [picked, setPicked] = useState<Set<string>>(() => {
    const all = groups.flatMap((g) => g.hits);
    return single && all.length === 1 ? new Set([all[0].row.id]) : new Set();
  });

  const rowCount = dupRowCount(groups);
  const inputCount = dupInputCount(groups);

  function toggle(id: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // 저장을 누른 뒤 한가운데 뜨는 확인 창이라 바깥 클릭으로 닫지 않음(2026-12-29) —
  // 밖에서 손을 떼거나 창을 다시 누르는 클릭에 저장이 통째로 취소되던 신고. 닫으려면 아래 단추로.
  return (
    <div className="modal-overlay rdup-overlay open">
      <div className="modal rdup-modal" role="dialog" aria-modal="true" aria-label="입고대기에 같은 기기가 있어요">
        <h2>입고대기에 같은 기기가 있어요</h2>
        <div className="sub">
          {single
            ? `아직 입고완료되지 않은 같은 기기가 ${rowCount}건 있어요.`
            : `넣으려는 ${totalInputs}줄 가운데 ${inputCount}줄이 입고대기 ${rowCount}건과 겹쳐요.`}
        </div>

        {hasAssetHit(groups) && (
          <p className="rdup-band">같은 자산번호가 입고대기에 있어요 — 새로 등록하면 같은 기기가 두 줄이 됩니다.</p>
        )}

        <p className="rdup-lead">
          기기가 실제로 들어온 거라면 <strong>새로 등록하지 말고</strong>,{' '}
          {single ? '아래에서 그 줄을 골라 입고완료 처리해 주세요.' : '입고 대장 목록에서 아래 줄을 골라 [입고완료 처리] 해 주세요.'} 새로
          등록하면 입고대기 줄이 그대로 남아 두 번 산 것처럼 보여요.
        </p>

        {shown.map(({ group, hits }) => (
          <div className="rdup-group" key={group.candidate.key}>
            <div className="rdup-group-head">
              <span>
                {dupCandidateLabel(group.candidate)}
                {group.candidate.count > 1 ? ` · 넣으려는 ${group.candidate.count}줄` : ''}
              </span>
              <span className="rdup-group-count">입고대기 {group.hits.length}건</span>
            </div>
            <table className="m-cards rdup-table">
              <thead>
                <tr>
                  {single && <th data-m="check" data-label="고르기" />}
                  <th data-m="title">순번</th>
                  <th data-m="badge">까닭</th>
                  <th data-m="inline">품목</th>
                  <th data-m="inline">모델명</th>
                  <th>자산번호</th>
                  <th>수량</th>
                  <th>유형</th>
                  <th data-m="sub">등록일</th>
                </tr>
              </thead>
              <tbody>
                {hits.map((hit) => (
                  <HitRow
                    key={hit.row.id}
                    hit={hit}
                    checked={single ? picked.has(hit.row.id) : undefined}
                    onToggle={single ? () => toggle(hit.row.id) : undefined}
                  />
                ))}
              </tbody>
            </table>
            {group.hits.length > hits.length && <p className="rdup-more">외 {group.hits.length - hits.length}건</p>}
          </div>
        ))}

        {truncated && (
          <p className="rdup-note">줄이 아주 많아 일부만 비교했어요 — 여기 없는 줄에도 같은 기기가 있을 수 있어요.</p>
        )}

        {single ? (
          <p className="rdup-note">[이 줄을 입고완료 처리]를 고르면 지금 등록 창에 적던 내용은 저장되지 않아요.</p>
        ) : (
          <p className="rdup-foot-note">걸린 줄이 있어 아무것도 등록하지 않았어요. 고친 뒤 다시 해 주세요.</p>
        )}

        <div className="modal-footer rdup-actions">
          <button type="button" className="btn btn-ghost" onClick={() => onDone({ action: 'cancel' })}>
            취소
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => onDone({ action: 'proceed' })}>
            {single ? '그래도 새로 등록' : '그래도 전부 등록'}
          </button>
          {single && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={picked.size === 0}
              title={picked.size === 0 ? '입고완료 처리할 줄을 먼저 골라 주세요.' : undefined}
              onClick={() => onDone({ action: 'complete', ids: Array.from(picked) })}
            >
              이 줄을 입고완료 처리
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
