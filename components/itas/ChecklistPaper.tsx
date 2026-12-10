import type { CSSProperties, ReactNode } from 'react';
import { lineRich, parseRich, type RichPiece } from '@/lib/itas/checklistBody';
import type { ChecklistBody, ChecklistHead, CkCell } from '@/lib/itas/checklists/types';

/**
 * ITAS ⑥-a 점검표 종이 — 상세 미리 보기·고르기 창·공개 페이지(/checklist)·인쇄가 같이 쓰는 그리기 전용 컴포넌트.
 * hook 없음(서버·클라이언트 둘 다). 글은 꾸밈 조각 배열로만 그림(dangerouslySetInnerHTML 0 — 글 안 HTML 은 글자로 보임).
 * 연락처·주소·증상·자산 칸이 올 길이 없음: 받는 값은 양식 본문(body)과 머리 세 칸(head)뿐.
 */
type Props = {
  body: ChecklistBody;
  head: ChecklistHead;
  /** AI 초안이고 아직 확정 전이면 위에 "AI 초안 — IT 확인 전" 띠 */
  aiDraft?: boolean;
  /** 한 장 맞추기 시작 배율(기본 1 — 공개 페이지는 PrintOnOpen 이 줄임) */
  zoom?: number;
};

function Rich({ pieces }: { pieces: RichPiece[] }) {
  return (
    <>
      {pieces.map((p, i) => {
        let node: ReactNode = p.t;
        if (p.red) node = <span className="ck-r">{node}</span>;
        if (p.bold) node = <b className="ck-b">{node}</b>;
        return <span key={i}>{node}</span>;
      })}
    </>
  );
}

function CellValue({ cell, colSpan }: { cell: CkCell; colSpan?: number }) {
  return (
    <td className="ck-rec-val" colSpan={colSpan}>
      {cell.kind === 'check' ? (
        <>
          {cell.options.map((o, i) => (
            <span key={i} className="ck-opt">
              <i className="ck-box" aria-hidden="true">
                ☐
              </i>{' '}
              {o}
            </span>
          ))}
          {cell.other && (
            <span className="ck-opt">
              <i className="ck-box" aria-hidden="true">
                ☐
              </i>{' '}
              기타: <span className="ck-blank" />
            </span>
          )}
        </>
      ) : (
        <span className="ck-blank is-full" />
      )}
    </td>
  );
}

export default function ChecklistPaper({ body, head, aiDraft = false, zoom = 1 }: Props) {
  const style = { '--ck-zoom': zoom } as CSSProperties;
  const meta: [string, string][] = [
    ['업체명', head.vendor],
    ['점검일', head.date],
    ['담당자', head.person],
  ];
  return (
    <article className={`ck-paper${aiDraft ? ' is-ai-draft' : ''}`} style={style}>
      <div className="ck-ai-band">AI 초안 — IT 확인 전</div>
      <header className="ck-paper-head">
        <div className="ck-paper-head-main">
          <h1 className="ck-paper-title">{body.title}</h1>
          {body.subtitle && <p className="ck-paper-sub">{body.subtitle}</p>}
        </div>
        <dl className="ck-paper-meta">
          {meta.map(([label, v]) => (
            <div key={label} className="ck-meta-item">
              <dt>{label}</dt>
              <dd className={`ck-fill${v ? '' : ' is-blank'}`}>{v}</dd>
            </div>
          ))}
        </dl>
      </header>

      {body.warning && (
        <p className="ck-paper-warn">
          <Rich pieces={parseRich(body.warning)} />
        </p>
      )}

      <div className="ck-paper-grid">
        {body.boxes.map((box, bi) => (
          <section key={bi} className="ck-paper-box">
            <h3 className="ck-paper-box-head">
              <span className="ck-paper-num">{bi + 1}</span>
              <span className="ck-paper-box-title">{box.title}</span>
            </h3>
            <div className="ck-paper-box-body">
              <div className="ck-paper-lines">
                {box.lines.map((line, li) => (
                  <p key={li} className={`ck-l ck-l-${line.k}`}>
                    <Rich pieces={lineRich(line)} />
                  </p>
                ))}
              </div>
              {box.outcomes.length > 0 && (
                <div className="ck-paper-out">
                  {box.outcomes.map((o, oi) => (
                    <p key={oi} className={`ck-out is-${o.tone}`}>
                      <b className="ck-out-when">{o.when}</b>
                      <span className="ck-out-arrow">→</span>
                      <span className="ck-out-then">
                        <Rich pieces={parseRich(o.then)} />
                      </span>
                    </p>
                  ))}
                </div>
              )}
              {box.foot && (
                <p className={`ck-paper-foot is-${box.foot.tone}`}>
                  <Rich pieces={parseRich(box.foot.t)} />
                </p>
              )}
            </div>
          </section>
        ))}
      </div>

      {body.flow.length > 0 && (
        <section className="ck-paper-flow">
          <h2 className="ck-paper-sect">한 줄 작업 순서</h2>
          <ol className="ck-flow-list">
            {body.flow.map((f, i) => (
              <li key={i}>
                <span className="ck-flow-chip">{f}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {body.record.length > 0 && (
        <section className="ck-paper-rec">
          <table className="ck-rec-table">
            <thead>
              <tr>
                <th className="ck-rec-head" colSpan={4}>
                  현장 결과 기록
                </th>
              </tr>
            </thead>
            <tbody>
              {body.record.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <FragmentCell key={ci} cell={cell} single={row.length === 1} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <footer className="ck-paper-end">
        <span className="ck-end-principle">
          <Rich pieces={parseRich(body.principle)} />
        </span>
        <span className="ck-end-name">{body.shortName}</span>
      </footer>
    </article>
  );
}

function FragmentCell({ cell, single }: { cell: CkCell; single: boolean }) {
  return (
    <>
      <th className="ck-rec-label">{cell.label}</th>
      <CellValue cell={cell} colSpan={single ? 3 : undefined} />
    </>
  );
}
