'use client';

import { Fragment, type KeyboardEvent } from 'react';
import type { GapCityRow, GapRegionRow } from '@/lib/externalAs/gap';
import { UNKNOWN_PROVINCE, type ProvinceOrUnknown } from '@/lib/externalAs/region';

/** 줄을 키보드(Enter·Space)로도 누르게 */
function pressKeys(fn: () => void) {
  return (e: KeyboardEvent<HTMLTableRowElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fn();
    }
  };
}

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

/**
 * 시·도 표(17개 − 서울·경기·인천 + 지역 모름). 줄을 누르면 그 시·도 거래처를 아래에 보이고, 그 줄 바로 아래에 시·군별 줄을 펼침
 * (사용자 2026-12-15 "도는 지역이 크니깐 세부 주소가 중요"). 시·군 줄을 누르면 거래처 목록이 그 시·군만. 값은 부르는 쪽이 들고 있음.
 */
export default function GapRegionTable({
  rows,
  selected,
  onSelect,
  cityRows,
  selectedCity,
  onSelectCity,
}: {
  rows: GapRegionRow[];
  selected: ProvinceOrUnknown | null;
  onSelect: (p: ProvinceOrUnknown) => void;
  /** 고른 시·도의 시·군별 줄(buildCityRows) — 고른 시·도가 없으면 빈 배열 */
  cityRows: GapCityRow[];
  selectedCity: string | null;
  onSelectCity: (city: string) => void;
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
            // 지역 모름은 시·군을 나눌 수 없음
            const canOpen = r.customers > 0 && r.province !== UNKNOWN_PROVINCE;
            return (
              <Fragment key={r.province}>
              <tr
                className={`xg-row${on ? ' is-selected' : ''}${r.customers === 0 ? ' is-empty' : ''}${noPc ? ' no-pc' : ''}`}
                tabIndex={0}
                aria-selected={on}
                aria-expanded={canOpen ? on : undefined}
                onClick={() => onSelect(r.province)}
                onKeyDown={pressKeys(() => onSelect(r.province))}
              >
                <td>
                  {canOpen ? (
                    <span className="xg-caret" aria-hidden>
                      {on ? '▾' : '▸'}
                    </span>
                  ) : null}
                  <span className="xg-prov">{r.province}</span>
                  {r.home ? <span className="xg-home">충청</span> : null}
                  {canOpen && !on ? <span className="xg-city-hint">시·군 보기</span> : null}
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
              {on && canOpen
                ? cityRows.map((c) => {
                    const cityOn = selectedCity === c.city;
                    return (
                      <tr
                        key={`${r.province}|${c.city}`}
                        className={`xg-row xg-cityrow${cityOn ? ' is-selected' : ''}`}
                        tabIndex={0}
                        aria-selected={cityOn}
                        onClick={() => onSelectCity(c.city)}
                        onKeyDown={pressKeys(() => onSelectCity(c.city))}
                      >
                        <td>
                          <span className="xg-city">
                            <span className="xg-m-only">{r.province} </span>
                            {c.city}
                          </span>
                        </td>
                        <td>
                          <span className="xg-m-only">거래처 </span>
                          <b>{c.customers}</b>
                          <span className="xg-m-only">곳</span>
                        </td>
                        <td>
                          <span className="xg-m-only">기기 </span>
                          <b>{c.devices}</b>
                          <span className="xg-m-only">대</span>
                        </td>
                        <td className="xg-sub">
                          데 {c.desktop} · 노 {c.laptop} · 모 {c.monitor}
                        </td>
                        <td>-</td>
                      </tr>
                    );
                  })
                : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
