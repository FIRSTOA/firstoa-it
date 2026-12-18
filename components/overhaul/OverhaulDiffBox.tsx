'use client';

/**
 * 🔍 "바뀐 것" 상자 — **공용 한 곳**(설계 docs/tasks/2026-12-18-overhaul-serial-mismatch.md §3-2).
 * 두 묶음만 그립니다 — ① IT재고와 다른 것 ② 지난 오버홀과 달라진 것. 다른 것이 없으면 그 말도 글로(D16).
 *
 * 값·판정은 **서버가 순수 lib/overhaulSpec/diff.ts 로 만든 것**(여기서 다시 계산하지 않음 — 사본 금지).
 * 2차에서 미리보기 줄·`사양 다름`·`확인 필요` 목록에 그대로 붙입니다 — 그래서 props 는 OverhaulDiffView 하나뿐.
 */
import type { OverhaulDiffLine, OverhaulDiffView } from '@/lib/overhaulSpec/types';
import { OVERHAUL_DIFF_NONE_TEXT } from '@/lib/overhaulSpec/diff';
import './overhaulDiff.css';

type Props = {
  diff: OverhaulDiffView;
  /** 아무것도 다르지 않을 때 상자를 아예 숨길지(기본은 "다른 것이 없어요" 한 줄) */
  hideWhenSame?: boolean;
};

function Row({ line }: { line: OverhaulDiffLine }) {
  return (
    <div className={`oh-df-row is-${line.tone}`}>
      <span className="oh-df-name">{line.label}</span>
      <span className="oh-df-before">{line.before || '(빈칸)'}</span>
      <span className="oh-df-arrow" aria-hidden="true">
        →
      </span>
      <span className="oh-df-after">{line.after || '(빈칸)'}</span>
    </div>
  );
}

export default function OverhaulDiffBox({ diff, hideWhenSame }: Props) {
  const n = diff.stock.length + diff.prev.length;
  if (n === 0 && hideWhenSame) return null;
  if (n === 0) {
    return (
      <div className="oh-df">
        <div className="oh-df-none">{OVERHAUL_DIFF_NONE_TEXT}</div>
      </div>
    );
  }
  return (
    <div className="oh-df">
      {diff.stock.length ? (
        <>
          <div className="oh-df-title">IT재고와 다른 것</div>
          <div className="oh-df-list">
            {diff.stock.map((l) => (
              <Row key={l.key} line={l} />
            ))}
          </div>
        </>
      ) : null}
      {diff.prev.length ? (
        <>
          <div className="oh-df-title">
            지난 오버홀과 달라진 것
            {diff.prevDate ? <span className="oh-df-when">{diff.prevDate}</span> : null}
          </div>
          <div className="oh-df-list">
            {diff.prev.map((l) => (
              <Row key={l.key} line={l} />
            ))}
          </div>
        </>
      ) : null}
      {diff.hints.length ? (
        <ul className="oh-df-hints">
          {diff.hints.map((h) => (
            <li key={h}>{h}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
