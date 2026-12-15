'use client';

import { useMemo } from 'react';
import { REPLACE_GEN_CHOICES, REPLACE_YEAR_CHOICES } from '@/lib/pcLifecycle/config';
import type { PcRow } from '@/lib/pcLifecycle/types';
import { criteriaDecided, replaceWhy, sortRows, undecidedCounts, type ReplaceCriteria } from '@/lib/pcLifecycle/view';
import DeviceTable from './DeviceTable';

/**
 * ③ 교체 검토 — 기준(연수·인텔 세대)을 골라 보기만(저장 안 함 — 부르는 쪽이 주소 ?years=&gen= 만 바꿈).
 * 대상 = 세대 확실 + (사용 기간 ≥ 기준 연수 또는 인텔 i 세대 ≤ 기준 세대). 판매·폐기·세대 모름은 빠짐 → 판단 못 한 대수는 따로 한 줄.
 */
export default function ReplaceBox({
  rows,
  criteria,
  onCriteria,
}: {
  rows: readonly PcRow[];
  criteria: ReplaceCriteria;
  onCriteria: (c: ReplaceCriteria) => void;
}) {
  const decided = criteriaDecided(criteria);
  const list = useMemo(() => sortRows(rows.filter((r) => replaceWhy(r, criteria) !== '')), [rows, criteria]);
  const undecided = useMemo(() => undecidedCounts(rows, criteria), [rows, criteria]);

  return (
    <section className="panel pcl-panel pcl-replace" aria-label="교체 검토">
      <div className="pcl-head">
        <h2>③ 교체 검토</h2>
        {decided ? <span className="pcl-count">대상 {list.length}대</span> : null}
      </div>
      <div className="pcl-crit">
        <label className="pcl-crit-field">
          <span>사용 기간</span>
          <select
            value={criteria.years === null ? 'none' : String(criteria.years)}
            onChange={(e) => onCriteria({ ...criteria, years: e.target.value === 'none' ? null : Number(e.target.value) })}
          >
            <option value="none">미확정</option>
            {REPLACE_YEAR_CHOICES.map((y) => (
              <option key={y} value={y}>
                {y}년 이상
              </option>
            ))}
          </select>
        </label>
        <label className="pcl-crit-field">
          <span>인텔 세대</span>
          <select
            value={criteria.gen === null ? 'none' : String(criteria.gen)}
            onChange={(e) => onCriteria({ ...criteria, gen: e.target.value === 'none' ? null : Number(e.target.value) })}
          >
            <option value="none">미확정</option>
            {REPLACE_GEN_CHOICES.map((g) => (
              <option key={g} value={g}>
                {g}세대 이하
              </option>
            ))}
          </select>
        </label>
        <span className="pcl-hint">
          골라 본 기준은 저장되지 않아요(주소에만 남아 링크로 같이 볼 수 있어요). 둘 중 하나라도 걸리면 대상이에요. 세대 기준은 인텔 Core i 세대끼리만 — 울트라·Core 1xx·2xx·라이젠·애플은 사용 기간으로만 봐요.
        </span>
      </div>
      {!decided ? (
        <div className="pcl-empty pcl-undecided">
          교체 기준이 아직 정해지지 않았어요. 위에서 사용 기간이나 세대를 골라 보면 대상 기기가 나와요. 기준이 정해지면 개발 담당에게 말해 주세요(코드에 고정).
        </div>
      ) : (
        <>
          {undecided.noGen + undecided.noDate > 0 ? (
            <p className="pcl-note">
              정보가 모자라 판단하지 못한 기기:
              {undecided.noGen > 0 ? ` 세대 모름 ${undecided.noGen}대` : ''}
              {undecided.noGen > 0 && undecided.noDate > 0 ? ' ·' : ''}
              {undecided.noDate > 0 ? ` 사용 기간 날짜 없음 ${undecided.noDate}대` : ''} — 아래 &lsquo;정보 확인 필요&rsquo;에서 볼 수 있어요(정보를 채우면 대상일 수 있어요).
            </p>
          ) : null}
          <DeviceTable
            key={`${criteria.years ?? 'n'}-${criteria.gen ?? 'n'}`}
            rows={list}
            showClient
            extraLabel="왜 대상인지"
            extraOf={(r) => replaceWhy(r, criteria)}
            empty="고른 기준에 걸리는 기기가 없어요."
          />
        </>
      )}
    </section>
  );
}
