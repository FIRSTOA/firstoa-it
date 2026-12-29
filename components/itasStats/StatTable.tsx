'use client';

import { useState, type ReactNode } from 'react';

/**
 * 원격 IT 통계 — 표 한 장(설계 `docs/tasks/2026-12-29-itas-stats-redesign.md` §4-3 ③④ 공용).
 *
 * CS 통계 시트에서 배운 것 둘만 담았습니다.
 *  ① **맨 윗줄이 `총합`** — 표를 보자마자 전체가 보이게(굵게 + 옅은 바탕).
 *  ② **가로 칸이 많으면 뒤쪽을 접음** — `▸ 자세히` 는 `<details>` 가 아니라 **칸을 보이기/숨기기**
 *     (줄이 아래로 늘어나지 않고, 1280px 에서도 가로 스크롤이 안 생기게).
 *
 * 핸드폰(≤640)은 `table.m-cards` + `<th data-m>` 로 카드가 됩니다(CLAUDE.md "핸드폰 화면").
 * 역할 글자는 `components/MobileTableCards.tsx` 머리 주석 그대로 — title·badge·inline·sub·full·hide·nolabel.
 *
 * ★ 이 파일은 **숫자를 만들지 않습니다** — 받은 값을 그리기만 합니다(세는 규칙은 `lib/itas/stats.ts` 한 곳).
 */

export type StatTableCol = {
  /** 머리줄 글자 */
  label: string;
  /** 핸드폰 카드에서의 자리 — 'title' | 'badge' | 'inline' | 'sub' | 'full' | 'hide' …(안 적으면 "이름 / 값" 반 칸) */
  m?: string;
  /** 숫자 칸 — PC 에서 오른쪽 맞춤(핸드폰 카드에서는 왼쪽 그대로) */
  num?: boolean;
  /** `▸ 자세히` 를 펴야 보이는 칸 — **첫 칸에는 쓰지 말 것**(이름 칸이 사라짐) */
  more?: boolean;
  /** 머리줄에 마우스를 올리면 보이는 설명 */
  hint?: string;
};

export type StatTableRow = {
  key: string;
  /** 칸 값 — `cols` 와 **같은 차례**. 모자란 칸은 빈 칸으로 그림 */
  cells: ReactNode[];
  /** 첫 칸을 누르면 갈 곳(없으면 글자만) */
  href?: string;
  /** 굵게 — `total` 로 넘긴 줄은 저절로 붙음 */
  strong?: boolean;
};

export type StatTableProps = {
  cols: readonly StatTableCol[];
  /** 몸통 줄 — 0 이면 표 대신 `empty` 글만 */
  rows: readonly StatTableRow[];
  /** 맨 윗줄(시트와 같게) — 굵게 그림. 없으면 안 그림 */
  total?: StatTableRow | null;
  /** 줄이 0 일 때 보일 쉬운 말 */
  empty: string;
  /** 표 아래 한 줄(예: `그 밖 3명`) */
  more?: string;
  /** 표 위 작은 제목 */
  title?: ReactNode;
  /** 제목 아래 한 줄(왜 비었는지·무엇을 센 건지) */
  note?: ReactNode;
  /** `▸ 자세히` 단추 글자(기본 '자세히') */
  moreLabel?: string;
};

/** 접힌 칸이 있을 때만 뜨는 단추 — 칸을 보이기/숨기기(줄은 안 늘어남) */
export default function StatTable({
  cols,
  rows,
  total = null,
  empty,
  more,
  title,
  note,
  moreLabel = '자세히',
}: StatTableProps) {
  const [openMore, setOpenMore] = useState(false);
  const hasMore = cols.some((c) => c.more);
  // 보이는 칸의 **자리 번호**만 추림 — 값은 cols 차례 그대로 찾아 씀(칸을 접어도 값이 안 밀리게)
  const shown: number[] = [];
  for (let i = 0; i < cols.length; i++) if (!cols[i].more || openMore) shown.push(i);

  const body: StatTableRow[] = total ? [{ ...total, strong: true }, ...rows] : [...rows];

  return (
    <div className="ist-stable">
      {title || note || hasMore ? (
        <div className="ist-stable-head">
          {title ? <h5 className="ist-stable-title">{title}</h5> : null}
          {hasMore ? (
            <button
              type="button"
              className="ist-stable-more"
              aria-expanded={openMore}
              onClick={() => setOpenMore((o) => !o)}
            >
              {openMore ? `▴ ${moreLabel} 접기` : `▸ ${moreLabel}`}
            </button>
          ) : null}
          {note ? <p className="ist-stable-note">{note}</p> : null}
        </div>
      ) : null}

      {rows.length === 0 ? (
        <p className="ist-empty">{empty}</p>
      ) : (
        <table className="ist-table m-cards">
          <thead>
            <tr>
              {shown.map((i) => (
                <th
                  key={`${cols[i].label}-${i}`}
                  data-m={cols[i].m}
                  className={cols[i].num ? 'ist-num' : undefined}
                  title={cols[i].hint}
                  scope="col"
                >
                  {cols[i].label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((r) => (
              <tr key={r.key} className={r.strong ? 'ist-strong' : undefined}>
                {shown.map((i) => (
                  <td key={`${r.key}-${i}`} className={cols[i].num ? 'ist-num' : undefined}>
                    {i === 0 && r.href ? <a href={r.href}>{r.cells[i] ?? ''}</a> : (r.cells[i] ?? '')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {more ? <p className="ist-muted">{more}</p> : null}
    </div>
  );
}
