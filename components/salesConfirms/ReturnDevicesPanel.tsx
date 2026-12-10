import type { ReturnDeviceReturn, ReturnDeviceStock, ReturnDeviceView } from '@/lib/stockForecast/incoming';

/**
 * 확인서 상세 '회수할 기기' 상자 — 표시만(읽기·계산은 부모). 설계 docs/tasks/2026-12-10-incoming-forecast.md IN19.
 * PC = 표, 핸드폰 = m-cards(모델 title · 구분 badge · 사양 sub · 자산번호·S/N inline · 두 상태 full).
 */
export interface ReturnDevicesPanelProps {
  devices: ReturnDeviceView[];
  /** 읽는 중(처음·🔄) */
  loading: boolean;
  /** IT재고 시트를 못 읽음 → 줄마다 "사양 못 읽음" */
  sheet: 'ok' | 'partial' | 'failed';
  /** 반출 보고를 못 읽음 → 반출 칸 "못 읽음" */
  reports: 'ok' | 'failed';
  /** 읽기 자체가 실패했을 때 쉬운 말(없으면 null) */
  error?: string | null;
  /** 🔄 다시 읽기 */
  onReload: () => void;
  /** 제목 바꾸기(교체 확인서 안에 넣을 땐 '교체 전 기기') — 기본 '회수할 기기' */
  title?: string;
}

/** 'YYYY-MM-DD' → 'M/D' */
function md(date: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(date);
  return m ? `${Number(m[1])}/${Number(m[2])}` : date;
}

function stockView(s: ReturnDeviceStock, sheet: 'ok' | 'partial' | 'failed'): { text: string; cls: string; note: string } {
  if (sheet === 'failed') return { text: '사양 못 읽음', cls: 'gray', note: '' };
  switch (s.state) {
    case 'found':
      if (s.rented) return { text: '임대중', cls: 'green', note: s.recoveredOn ? `비고에 회수 기록 ${s.recoveredOn}` : '' };
      return { text: `이미 재고 — ${s.location || s.status}`, cls: 'amber', note: s.recoveredOn ? `비고에 회수 기록 ${s.recoveredOn}` : '' };
    case 'noNumber':
      return { text: '번호 없음', cls: 'gray', note: s.serialMany ? 'S/N이 여러 대에 있어 하나로 못 정해요' : '' };
    case 'none':
      return { text: 'IT재고에 없음', cls: 'amber', note: '' };
    default:
      return { text: '사양 못 읽음', cls: 'gray', note: '' };
  }
}

function retView(r: ReturnDeviceReturn, reports: 'ok' | 'failed'): { text: string; cls: string } {
  if (reports === 'failed') return { text: '반출 보고 못 읽음', cls: 'gray' };
  switch (r.state) {
    case 'in':
      return { text: `들어옴 ${md(r.reportDate)}`, cls: 'green' };
    case 'missing':
      return { text: `미회수: ${r.reason}`, cls: 'amber' };
    case 'none':
      return { text: '아직', cls: 'gray' };
    default:
      return { text: '반출 보고 못 읽음', cls: 'gray' };
  }
}

export default function ReturnDevicesPanel({ devices, loading, sheet, reports, error, onReload, title = '회수할 기기' }: ReturnDevicesPanelProps) {
  return (
    <section className="panel sc-ret-box" aria-label={title}>
      <div className="sc-ret-head">
        <h3 className="sc-ret-title">📥 {title}{devices.length > 0 ? ` ${devices.length}대` : ''}</h3>
        <button type="button" className="btn btn-ghost sc-ret-reload" disabled={loading} onClick={onReload}>
          {loading ? '읽는 중…' : '🔄 다시 읽기'}
        </button>
      </div>

      {error ? (
        <div className="ct-band bad sc-ret-band">
          <span>{error}</span>
        </div>
      ) : (
        <>
          {sheet !== 'ok' && !loading && (
            <div className="ct-band warn sc-ret-band">
              <span>{sheet === 'failed' ? 'IT재고 시트를 못 읽어서 사양·지금 상태를 몰라요. [다시 읽기]를 눌러 보세요.' : 'IT재고 시트 일부를 못 읽어서 몇 대는 사양을 몰라요.'}</span>
            </div>
          )}
          {reports === 'failed' && !loading && (
            <div className="ct-band warn sc-ret-band">
              <span>반출 보고를 못 읽어서 들어왔는지 몰라요. [다시 읽기]를 눌러 보세요.</span>
            </div>
          )}
        </>
      )}

      {loading && devices.length === 0 && !error ? (
        <div className="sc-ret-skeleton" aria-hidden />
      ) : devices.length === 0 && !error ? (
        <div className="sc-ret-empty">회수할 IT 기기(데스크탑·노트북·모니터)가 없어요.</div>
      ) : devices.length > 0 ? (
        <div className="sc-ret-scroll">
          <table className="m-cards sc-ret-table">
            <thead>
              <tr>
                <th data-m="title">모델</th>
                <th data-m="badge">구분</th>
                <th data-m="sub">사양</th>
                <th data-m="inline" data-label="자산번호">자산번호</th>
                <th data-m="inline" data-label="S/N">S/N</th>
                <th data-m="full" data-label="IT재고">IT재고 지금</th>
                <th data-m="full" data-label="반출">반출 보고</th>
              </tr>
            </thead>
            <tbody>
              {devices.map((d) => {
                const sv = stockView(d.stock, sheet);
                const rv = retView(d.ret, reports);
                const model = [d.maker, d.model].filter(Boolean).join(' ') || d.item || '(모델 없음)';
                return (
                  <tr key={d.lineKey} className="sc-ret-row">
                    <td>
                      <span className="sc-ret-model">{model}</span>
                      <div className="sc-subline">{d.category}</div>
                    </td>
                    <td>{d.code || <span className="sc-dash">-</span>}</td>
                    <td className="sc-ret-spec">{d.spec || <span className="sc-dash">-</span>}</td>
                    <td className="sc-mono">{d.assetId || <span className="sc-dash">-</span>}</td>
                    <td className="sc-mono sc-ret-sn">{d.serial || <span className="sc-dash">-</span>}</td>
                    <td>
                      <span className={`sc-ret-st ${sv.cls}`}>{sv.text}</span>
                      {sv.note && <div className="sc-subline">{sv.note}</div>}
                    </td>
                    <td>
                      <span className={`sc-ret-st ${rv.cls}`}>{rv.text}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      <p className="sc-ret-note">영업이 적은 번호를 IT재고 시트에서 찾아 보여 줘요. 이 상자는 보기만 하고 아무것도 바꾸지 않아요.</p>
    </section>
  );
}
