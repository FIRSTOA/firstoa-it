'use client';

/** 유지보수업체 탭 — 복합기 쪽 업체 창구가 열리기 전 안내 + 이관 기록에 적힌 업체 이름별 건수(임시) */
export default function VendorPending({ names, onPick }: { names: { name: string; total: number; open: number }[]; onPick?: (name: string) => void }) {
  return (
    <>
      <div className="xv-pending" role="status">
        <div className="xv-pending-icon" aria-hidden="true">
          🛠️
        </div>
        <div>
          <div className="xv-pending-title">복합기 쪽 업체 창구 준비 중</div>
          <div className="xv-pending-text">백오피스가 업체 목록 창구를 열면 여기에 업체 표가 나와요. 그 전에는 이관 기록에 적힌 업체 이름만 보여 드려요.</div>
        </div>
      </div>
      {names.length === 0 ? (
        <div className="panel xa-panel">
          <div className="empty-state">
            <div>📭</div>
            <div>이관 기록에 적힌 업체가 아직 없어요</div>
          </div>
        </div>
      ) : (
        <>
          <div className="count-row xa-count">
            <span>이관 기록 업체 {names.length}곳</span>
          </div>
          <div className="panel xa-panel xg-panel">
            <table className="m-cards xg-table xv-pending-table">
              <colgroup>
                <col style={{ width: '60%' }} />
                <col style={{ width: '20%' }} />
                <col style={{ width: '20%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th data-m="title">업체 이름</th>
                  <th data-m="inline">이관 전체</th>
                  <th data-m="inline">진행중</th>
                </tr>
              </thead>
              <tbody>
                {names.map((n) => (
                  <tr key={n.name} className="xg-row">
                    <td>
                      {onPick ? (
                        <button type="button" className="btn btn-ghost xg-name" title="이관 목록에서 이 업체만 보기" onClick={() => onPick(n.name)}>
                          {n.name}
                        </button>
                      ) : (
                        <span className="xg-name">{n.name}</span>
                      )}
                    </td>
                    <td>
                      <span className="xg-m-only">전체 </span>
                      <b>{n.total}</b>
                      <span className="xg-m-only">건</span>
                    </td>
                    <td>
                      <span className="xg-m-only">진행중 </span>
                      <b className={n.open > 0 ? 'xg-open' : ''}>{n.open}</b>
                      <span className="xg-m-only">건</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
