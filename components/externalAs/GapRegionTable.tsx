'use client';

import type { GapRegionRow } from '@/lib/externalAs/gap';
import type { ProvinceOrUnknown } from '@/lib/externalAs/region';

function PcCell({ pc }: { pc: GapRegionRow['pc'] }) {
  if (pc === null) return <>-</>;
  return (
    <span className="xg-pc">
      <span className={`xg-pc-ok${pc.ok === 0 ? ' zero' : ''}`}>셈 {pc.ok}</span>
      <span className="xg-pc-more">
        {' · '}모름 {pc.unknown}
        {' · '}검증 중 {pc.checking}
      </span>
    </span>
  );
}

/** 시·도 표(17개 + 지역 모름). 줄을 누르면 그 시·도 거래처를 아래에 보임(부르는 쪽이 처리) */
export default function GapRegionTable({
  rows,
  selected,
  onSelect,
}: {
  rows: GapRegionRow[];
  selected: ProvinceOrUnknown | null;
  onSelect: (p: ProvinceOrUnknown) => void;
}) {
  if (rows.length === 0) {
    return (
      <div className="panel xa-panel">
        <div className="empty-state">
          <div>📭</div>
          <div>보여 줄 시·도가 없어요</div>
        </div>
      </div>
    );
  }
  return (
    <div className="panel xa-panel xg-panel">
      <table className="m-cards xg-table xg-region">
        <colgroup>
          <col style={{ width: '17%' }} />
          <col style={{ width: '14%' }} />
          <col style={{ width: '14%' }} />
          <col style={{ width: '22%' }} />
          <col style={{ width: '33%' }} />
        </colgroup>
        <thead>
          <tr>
            <th data-m="title">시·도</th>
            <th data-m="inline">IT 거래처</th>
            <th data-m="inline">IT 기기</th>
            <th data-m="sub">데스크탑·노트북·모니터</th>
            <th data-m="badge" data-label="PC 업체">PC 업체</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const on = selected === r.province;
            const noPc = r.pc !== null && r.pc.ok === 0;
            return (
              <tr
                key={r.province}
                className={`xg-row${on ? ' is-selected' : ''}${r.customers === 0 ? ' is-empty' : ''}${noPc ? ' no-pc' : ''}`}
                tabIndex={0}
                aria-selected={on}
                onClick={() => onSelect(r.province)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(r.province);
                  }
                }}
              >
                <td>
                  <span className="xg-prov">{r.province}</span>
                  {r.home ? <span className="xg-home">충청</span> : null}
                </td>
                <td>
                  <span className="xg-m-only">거래처 </span>
                  <b>{r.customers}</b>
                  <span className="xg-m-only">곳</span>
                </td>
                <td>
                  <span className="xg-m-only">기기 </span>
                  <b>{r.devices}</b>
                  <span className="xg-m-only">대</span>
                </td>
                <td className="xg-sub">
                  데 {r.desktop} · 노 {r.laptop} · 모 {r.monitor}
                </td>
                <td>
                  <PcCell pc={r.pc} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
