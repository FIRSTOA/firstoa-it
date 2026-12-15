'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { DeliveryState, PcRow } from '@/lib/pcLifecycle/types';
import { CHECK_GROUPS, checkTextOf, rowsOfCheckGroup, sortRows, type CheckGroupKey } from '@/lib/pcLifecycle/view';
import DeviceTable from './DeviceTable';

function guide(key: CheckGroupKey, delivery: DeliveryState) {
  switch (key) {
    case 'gen':
      return (
        <>
          IT재고 사양(B칸)이 비었거나 글자를 못 읽은 기기예요. 사양이 빈 재고 PC 는 <Link href="/">IT 재고 리스트</Link> → 📦 출고 예정 상자의{' '}
          <span className="pcl-pill">✎ 사양 적기</span>에서 기기를 보고 채워 주세요. 오버홀 CPU 만 있는 기기도 그 값을 세대로 쓰지 않아요.
        </>
      );
    case 'gen_mismatch':
      return <>IT재고 사양 라벨과 오버홀 기록의 CPU 가 서로 다른 세대예요. 이 화면은 어느 쪽이 맞는지 고르지 않아요 — 기기를 보고 틀린 쪽을 고쳐 주세요.</>;
    case 'date_bad':
      return <>구매일이 두 줄 이상이거나, 처음 나간 날이 구매일보다 앞서거나, 날짜가 오늘보다 뒤인 기기예요. 사용 기간을 세지 않았어요.</>;
    case 'not_in_rental':
    case 'status':
      return <>숫자는 IT재고(위치) 기준 그대로예요. 임대리스트와 IT재고 위치 중 틀린 쪽을 사람이 고쳐 주세요(이 화면은 아무것도 바꾸지 않아요).</>;
    case 'asset':
      return <>자산번호 칸에 번호가 여러 개거나 IT재고에 같은 번호가 두 줄 이상이라 임대리스트·입고 대장과 잇지 않았어요.</>;
    case 'date_none':
      return delivery === 'off' ? (
        <>임대리스트(works)의 납품/교체일 칸 이름을 아직 확인하지 않아, 지금은 입고 대장에 구매일이 있는 기기만 사용 기간이 나와요. 맨 아래 칸 점검으로 이름을 확인하면 처음 나간 날로 채워져요.</>
      ) : (
        <>구매일(입고 대장)도 처음 나간 날(임대리스트 납품/교체일)도 없는 기기예요. 계약일로 대신 세지 않아요.</>
      );
  }
}

/** 정보 확인 필요(접힌 상자) — 이유별 묶음 칩 → 그 묶음 기기 목록(이유 칸). 날짜 없음은 맨 뒤 따로 */
export default function CheckBox({ rows, delivery, criteriaSet }: { rows: readonly PcRow[]; delivery: DeliveryState; criteriaSet: boolean }) {
  const groups = useMemo(
    () => CHECK_GROUPS.map((g) => ({ ...g, rows: rowsOfCheckGroup(rows, g.key) })).filter((g) => g.rows.length > 0),
    [rows],
  );
  const [sel, setSel] = useState<CheckGroupKey | null>(null);
  const active = groups.find((g) => g.key === sel) ?? groups[0] ?? null;
  const devices = useMemo(() => (active ? sortRows(active.rows) : []), [active]);
  const total = rows.filter((r) => r.checks.some((c) => c.code !== 'date_none')).length;
  const dateNone = groups.find((g) => g.key === 'date_none')?.rows.length ?? 0;

  return (
    <details className="panel pcl-panel pcl-checks">
      <summary>
        <span className="pcl-sum-title">⚠️ 정보 확인 필요 {total}대</span>
        {dateNone > 0 ? <span className="pcl-sub"> · 날짜 없음 {dateNone}대는 따로</span> : null}
      </summary>
      {groups.length === 0 ? (
        <div className="pcl-empty">확인할 기기가 없어요.</div>
      ) : (
        <>
          <div className="chip-group pcl-check-chips" role="group" aria-label="이유 묶음">
            {groups.map((g) => (
              <button
                key={g.key}
                type="button"
                className={`chip${active?.key === g.key ? ' active' : ''}`}
                aria-pressed={active?.key === g.key}
                onClick={() => setSel(g.key)}
              >
                {g.label} {g.rows.length}
              </button>
            ))}
          </div>
          {active ? (
            <>
              <p className="pcl-note">{guide(active.key, delivery)}</p>
              {criteriaSet ? <p className="pcl-note pcl-dim">이 기기들은 교체 검토 대상에서 빠져 있어요 — 정보를 채우면 대상일 수 있어요.</p> : null}
              <DeviceTable key={active.key} rows={devices} extraLabel="확인할 것" extraOf={(r) => checkTextOf(r, active.key)} />
            </>
          ) : null}
        </>
      )}
    </details>
  );
}
