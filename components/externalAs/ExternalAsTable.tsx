'use client';

import { canDelete, canEdit, daysOf, isKnownStatus, isLate, isOpen } from '@/lib/externalAs/rules';
import type { ExternalAsRow } from '@/lib/externalAs/types';

function t(v: string | null | undefined): string {
  return typeof v === 'string' ? v.trim() : '';
}

/** 날짜는 글자 그대로 앞 10자만(Date 로 바꾸지 않음) */
function ymd(v: string | null): string {
  return t(v).slice(0, 10);
}

const STATUS_TONE: Record<string, string> = {
  접수대기: 'warn',
  접수완료: 'blue',
  처리중: 'indigo',
  완료: 'good',
  취소: 'muted',
};

function Mark({ done, label }: { done: boolean; label: string }) {
  return (
    <span className={`xa-mark ${done ? 'on' : 'off'}`}>
      {label} {done ? '✓' : '대기'}
    </span>
  );
}

function Row({
  r,
  today,
  withActions,
  onEdit,
  onDelete,
}: {
  r: ExternalAsRow;
  today: string;
  withActions: boolean;
  onEdit?: (row: ExternalAsRow) => void;
  onDelete?: (row: ExternalAsRow) => void;
}) {
  const showEdit = !!onEdit && canEdit(r);
  const showDelete = !!onDelete && canDelete(r);
  const known = isKnownStatus(r.status);
  const open = isOpen(r);
  const late = isLate(r, today);
  const days = daysOf(r, today);
  const redRow = open && late;
  const closed = known && !open;
  const sent = ymd(r.sentDate);
  const done = ymd(r.doneDate);
  const phone = t(r.contactPhone);
  const cname = t(r.contactName);
  const model = t(r.modelName);
  const asset = t(r.assetNumber);

  return (
    <tr className={`xa-row${redRow ? ' xa-late' : ''}${closed ? ' xa-closed' : ''}`}>
      <td>
        <div className="xa-no">{r.transferNo !== null ? `X-${r.transferNo}` : '-'}</div>
        <span className={`xa-team ${r.team === 'it' ? 'it' : 'mfp'}`}>{r.team === 'it' ? 'IT' : '복합기'}</span>
        <div className="xa-sub">{ymd(r.requestDate) || '-'}</div>
      </td>
      <td>{t(r.vendorName) || '-'}</td>
      <td>
        <div className="xa-cust">{t(r.customerName) || '-'}</div>
        {(model || asset) && (
          <div className="xa-sub">
            {model}
            {model && asset ? ' · ' : ''}
            {asset}
          </div>
        )}
        {(cname || phone) && (
          <div className="xa-sub xa-contact">
            ☎ {cname}
            {cname && phone ? ' ' : ''}
            {phone}
          </div>
        )}
      </td>
      <td>
        {t(r.requestType) && <span className="xa-type">{t(r.requestType)}</span>}
        <div className="xa-clamp">{t(r.symptom) || '-'}</div>
      </td>
      <td>
        {t(r.requesterName) || t(r.receiverName) || t(r.requestDept) ? (
          <>
            {t(r.requesterName) && <div>요청 {t(r.requesterName)}</div>}
            {t(r.receiverName) && <div>접수 {t(r.receiverName)}</div>}
            {t(r.requestDept) && <div className="xa-sub">{t(r.requestDept)}</div>}
          </>
        ) : (
          '-'
        )}
      </td>
      <td>
        {known ? (
          <span className={`xa-status tone-${STATUS_TONE[r.status as string]}`}>{r.status}</span>
        ) : (
          <span className="xa-status tone-unknown" title="이 화면이 모르는 상태예요(원문 그대로)">
            {t(r.status) || '상태 없음'}
          </span>
        )}
      </td>
      <td>
        {sent || done || t(r.checkerName) || t(r.resultNote) ? (
          <>
            {sent && (
              <div className="xa-sub">
                업체 접수 <span className="xa-nw">{sent}</span>
              </div>
            )}
            {done && (
              <div className="xa-sub">
                처리 <span className="xa-nw">{done}</span>
              </div>
            )}
            {t(r.checkerName) && <div className="xa-sub">체크 {t(r.checkerName)}</div>}
            {t(r.resultNote) && <div className="xa-clamp">{t(r.resultNote)}</div>}
          </>
        ) : (
          '-'
        )}
      </td>
      <td>{days === null ? '-' : <span className={`xa-days${late ? ' late' : ''}`}>{`D+${days}`}</span>}</td>
      <td>
        {r.status === '완료' ? (
          <div className="xa-marks">
            <Mark done={r.happyCallDone} label="해피콜" />
            <Mark done={r.ecountEntered} label="이카운트" />
            <Mark done={r.taxInvoiceDone} label="세금계산서" />
          </div>
        ) : (
          '-'
        )}
      </td>
      {withActions && (
        <td className="xa-actions">
          {showEdit && (
            <button type="button" className="btn btn-ghost xa-act" onClick={() => onEdit?.(r)}>
              ✏️ 고치기
            </button>
          )}
          {showDelete && (
            <button type="button" className="btn btn-ghost xa-act xa-act-del" onClick={() => onDelete?.(r)}>
              🗑 지우기
            </button>
          )}
        </td>
      )}
    </tr>
  );
}

/** 외부AS이관 목록 표(보기만). 핸드폰은 m-cards 카드 */
export default function ExternalAsTable({
  rows,
  today,
  emptyText,
  onEdit,
  onDelete,
}: {
  rows: ExternalAsRow[];
  today: string;
  emptyText: string;
  /** 있으면 IT 건(canEdit)인 줄에 [고치기] */
  onEdit?: (row: ExternalAsRow) => void;
  /** 있으면 지울 수 있는 줄(canDelete)에 [지우기] */
  onDelete?: (row: ExternalAsRow) => void;
}) {
  const withActions = !!onEdit || !!onDelete;
  const widths = withActions
    ? ['8%', '10%', '15%', '17%', '7%', '7%', '12%', '6%', '10%', '8%']
    : ['9%', '11%', '17%', '18%', '8%', '7%', '13%', '6%', '11%'];
  if (rows.length === 0) {
    return (
      <div className="panel xa-panel">
        <div className="empty-state">
          <div>📭</div>
          <div>{emptyText}</div>
        </div>
      </div>
    );
  }
  return (
    <>
      <div className="count-row xa-count">
        <span>{rows.length}건</span>
      </div>
      <div className="panel xa-panel">
        <table className="m-cards xa-table">
          <colgroup>
            {widths.map((w, i) => (
              <col key={i} style={{ width: w }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th data-m="inline">요청</th>
              <th data-m="inline" data-label="업체">유지보수업체</th>
              <th data-m="title">거래처·기기</th>
              <th data-m="full">증상</th>
              <th data-m="inline">요청·접수</th>
              <th data-m="badge">상태</th>
              <th data-m="full">처리</th>
              <th data-m="inline">경과</th>
              <th data-m="full">해피콜·청구</th>
              {withActions && <th data-m="actions">관리</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <Row key={r.id} r={r} today={today} withActions={withActions} onEdit={onEdit} onDelete={onDelete} />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
