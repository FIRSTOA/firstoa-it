'use client';

import type { ReactNode } from 'react';
import {
  EXTERNAL_AS_FIELD_LABEL,
  EXTERNAL_AS_FIELD_TO_ROW,
  EXTERNAL_AS_STATUSES,
  type ExternalAsRow,
  type ExternalAsStatus,
  type ExternalAsWriteField,
  type ExternalAsWriteValue,
} from '@/lib/externalAs/types';
import { useOverlayClose } from '@/lib/useOverlayClose';

/** 24칸 값(키 snake_case). 없는 키는 빈 글로 봄 */
export type ExternalAsFormValues = Partial<Record<ExternalAsWriteField, ExternalAsWriteValue>>;

export type ExternalAsFormNotice = {
  tone: 'bad' | 'warn' | 'muted';
  text: string;
  /** 안내에 붙일 칸 이름표(예: ['상태', '증상']) */
  fieldsLabel?: string[];
};

/** 수정일 때 보기만 하는 정보 */
export type ExternalAsFormReadOnlyInfo = {
  transferNo: number | null;
  createdBy?: string | null;
  updatedBy?: string | null;
  /** 'IT 웹앱' | '복합기 백오피스' 같은 쉬운 글 */
  updatedVia?: string | null;
};

export type ExternalAsFormProps = {
  mode: 'create' | 'edit';
  values: ExternalAsFormValues;
  onChange: (field: ExternalAsWriteField, value: ExternalAsWriteValue) => void;
  by: string;
  onByChange: (v: string) => void;
  busy: boolean;
  readOnlyInfo?: ExternalAsFormReadOnlyInfo;
  notice?: ExternalAsFormNotice | null;
  /** 409 때 복합기 지금 값 줄 — 지금 값과 내가 적은 값이 다른 칸만 위에 보여 줌 */
  conflictCurrent?: ExternalAsRow | null;
  vendorOptions?: string[];
  onSave: () => void;
  onClose: () => void;
  /** 저장됐는지 모를 때 */
  onRecheck?: () => void;
  onResendCreate?: () => void;
  /** 409 — 복합기 지금 값으로 창을 다시 열기 */
  onReopenWithCurrent?: () => void;
  onLookupDevice?: () => void;
  deviceNote?: string | null;
  /** 수정일 때만 보임 */
  onQuickStatus?: (status: '처리중' | '완료') => void;
};

const MAX_SHORT = 200;
const MAX_LONG = 2000;
const MAX_BY = 20;

function str(v: ExternalAsWriteValue | undefined): string {
  return typeof v === 'string' ? v : '';
}

function showValue(v: unknown): string {
  if (typeof v === 'boolean') return v ? '✓ 했음' : '아직';
  if (typeof v === 'string') return v.trim() === '' ? '(비어 있음)' : v;
  return '(비어 있음)';
}

function sameValue(a: unknown, b: ExternalAsWriteValue | undefined): boolean {
  if (typeof a === 'boolean' || typeof b === 'boolean') return !!a === !!b;
  return (typeof a === 'string' ? a.trim() : '') === str(b).trim();
}

export default function ExternalAsForm(props: ExternalAsFormProps) {
  const {
    mode, values, onChange, by, onByChange, busy, readOnlyInfo, notice, conflictCurrent, vendorOptions,
    onSave, onClose, onRecheck, onResendCreate, onReopenWithCurrent, onLookupDevice, deviceNote, onQuickStatus,
  } = props;
  const L = EXTERNAL_AS_FIELD_LABEL;
  const status = str(values.status);
  const statusKnown = (EXTERNAL_AS_STATUSES as readonly string[]).includes(status);

  const text = (f: ExternalAsWriteField, opts?: { required?: boolean; type?: 'text' | 'date' | 'tel'; list?: string; ph?: string }) => (
    <div className="form-field xa-form-field">
      <label htmlFor={`xa-f-${f}`}>
        {L[f]}
        {opts?.required && <span className="required"> *</span>}
      </label>
      <input
        id={`xa-f-${f}`}
        type={opts?.type ?? 'text'}
        value={str(values[f])}
        maxLength={opts?.type === 'date' ? undefined : MAX_SHORT}
        list={opts?.list}
        placeholder={opts?.ph}
        disabled={busy}
        autoComplete="off"
        onChange={(e) => onChange(f, e.target.value)}
      />
    </div>
  );

  const area = (f: ExternalAsWriteField, opts?: { required?: boolean; rows?: number; ph?: string }) => (
    <div className="form-field full xa-form-field">
      <label htmlFor={`xa-f-${f}`}>
        {L[f]}
        {opts?.required && <span className="required"> *</span>}
      </label>
      <textarea
        id={`xa-f-${f}`}
        rows={opts?.rows ?? 3}
        value={str(values[f])}
        maxLength={MAX_LONG}
        placeholder={opts?.ph}
        disabled={busy}
        onChange={(e) => onChange(f, e.target.value)}
      />
      <span className="xa-form-count">
        {str(values[f]).length} / {MAX_LONG}
      </span>
    </div>
  );

  const check = (f: ExternalAsWriteField) => (
    <label className="toggle xa-form-check">
      <input type="checkbox" checked={values[f] === true} disabled={busy} onChange={(e) => onChange(f, e.target.checked)} />
      {L[f]} 했음
    </label>
  );

  const group = (title: string, children: ReactNode) => (
    <section className="xa-form-group">
      <h3>{title}</h3>
      <div className="form-grid xa-form-grid">{children}</div>
    </section>
  );

  // 409 — 지금 값과 내가 적은 값이 다른 칸만
  const conflictRows: { f: ExternalAsWriteField; cur: unknown; mine: ExternalAsWriteValue | undefined }[] = [];
  if (conflictCurrent) {
    for (const f of Object.keys(EXTERNAL_AS_FIELD_TO_ROW) as ExternalAsWriteField[]) {
      const cur = conflictCurrent[EXTERNAL_AS_FIELD_TO_ROW[f]];
      if (!sameValue(cur, values[f])) conflictRows.push({ f, cur, mine: values[f] });
    }
  }

  const byOk = by.trim().length >= 1 && by.trim().length <= MAX_BY;
  const title = mode === 'create' ? 'IT 건 등록' : '외부AS 고치기';

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!busy) {
      onClose();
    }
  });

  return (
    <div
      className="modal-overlay open xa-form-overlay"
      {...overlay}
    >
      <div className="modal xa-form-modal" role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {mode === 'edit' && readOnlyInfo ? (
          <div className="xa-form-info">
            <span className="xa-no">{readOnlyInfo.transferNo !== null ? `X-${readOnlyInfo.transferNo}` : '번호 없음'}</span>
            {readOnlyInfo.createdBy ? <span>등록 {readOnlyInfo.createdBy}</span> : null}
            {readOnlyInfo.updatedBy ? (
              <span>
                마지막 수정 {readOnlyInfo.updatedBy}
                {readOnlyInfo.updatedVia ? ` (${readOnlyInfo.updatedVia})` : ''}
              </span>
            ) : null}
          </div>
        ) : (
          <div className="sub">유지보수업체에 넘긴 고객 AS를 적어요. * 표시는 꼭 적어야 해요.</div>
        )}

        {notice && (
          <div className={`xa-form-notice tone-${notice.tone}`} role="alert">
            <div>{notice.text}</div>
            {notice.fieldsLabel && notice.fieldsLabel.length > 0 && (
              <div className="xa-form-notice-fields">바뀐 칸 : {notice.fieldsLabel.join(' · ')}</div>
            )}
            {(onRecheck || onResendCreate || onReopenWithCurrent) && (
              <div className="xa-form-notice-btns">
                {onRecheck && (
                  <button type="button" className="btn btn-ghost" disabled={busy} onClick={onRecheck}>
                    🔄 다시 읽어 확인
                  </button>
                )}
                {onResendCreate && (
                  <button type="button" className="btn btn-ghost" disabled={busy} onClick={onResendCreate}>
                    📤 같은 내용 다시 보내기
                  </button>
                )}
                {onReopenWithCurrent && (
                  <button type="button" className="btn btn-ghost" disabled={busy} onClick={onReopenWithCurrent}>
                    ↻ 새 값으로 다시 열기
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {conflictCurrent && conflictRows.length > 0 && (
          <div className="xa-form-conflict">
            <div className="xa-form-conflict-title">그 사이 복합기 쪽에서 바뀐 칸이에요. 내가 적은 글은 아래에서 옮겨 적을 수 있어요.</div>
            <div className="xa-form-conflict-head">
              <span>칸</span>
              <span>지금 값</span>
              <span>내가 적은 값</span>
            </div>
            {conflictRows.map((c) => (
              <div className="xa-form-conflict-row" key={c.f}>
                <span className="xa-form-conflict-name">{L[c.f]}</span>
                <span className="xa-form-conflict-cur" data-ml="지금 값">{showValue(c.cur)}</span>
                <span className="xa-form-conflict-mine" data-ml="내가 적은 값">{showValue(c.mine)}</span>
              </div>
            ))}
          </div>
        )}

        {mode === 'edit' && onQuickStatus && (
          <div className="xa-form-quick">
            <span>바로가기</span>
            <button type="button" className="btn btn-ghost" disabled={busy || status === '처리중'} onClick={() => onQuickStatus('처리중')}>
              진행중으로
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy || status === '완료'} onClick={() => onQuickStatus('완료')}>
              완료로
            </button>
          </div>
        )}

        {group(
          '① 접수',
          <>
            {text('request_date', { type: 'date' })}
            {text('request_dept')}
            {text('request_type')}
            {text('requester_name')}
            {text('receiver_name')}
          </>,
        )}

        {group(
          '② 고객·기기',
          <>
            <div className="form-field full xa-form-field">
              <label htmlFor="xa-f-customer_name">
                {L.customer_name}
                <span className="required"> *</span>
              </label>
              <input
                id="xa-f-customer_name"
                type="text"
                value={str(values.customer_name)}
                maxLength={MAX_SHORT}
                disabled={busy}
                autoComplete="off"
                placeholder="예: OO상사"
                onChange={(e) => onChange('customer_name', e.target.value)}
              />
            </div>
            {text('model_name')}
            {text('serial_number')}
            <div className="form-field full xa-form-field">
              <label htmlFor="xa-f-asset_number">{L.asset_number}</label>
              <div className="xa-form-inline">
                <input
                  id="xa-f-asset_number"
                  type="text"
                  value={str(values.asset_number)}
                  maxLength={MAX_SHORT}
                  disabled={busy}
                  autoComplete="off"
                  placeholder="예: A0001"
                  onChange={(e) => onChange('asset_number', e.target.value)}
                />
                {onLookupDevice && (
                  <button type="button" className="btn btn-ghost" disabled={busy} onClick={onLookupDevice}>
                    🔎 자산번호로 찾기
                  </button>
                )}
              </div>
              {deviceNote ? <span className="xa-form-hint">{deviceNote}</span> : null}
            </div>
            {text('contact_name', { ph: '예: 홍길동' })}
            {text('contact_phone', { type: 'tel', ph: '010-0000-0000' })}
          </>,
        )}

        {group('③ 증상', area('symptom', { required: true, rows: 4, ph: '어떤 증상인지 적어 주세요' }))}

        {group(
          '④ 업체',
          <>
            {text('vendor_name', { list: 'xa-vendor-list' })}
            {vendorOptions && vendorOptions.length > 0 && (
              <datalist id="xa-vendor-list">
                {vendorOptions.map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            )}
            <div className="form-field xa-form-field">
              <label htmlFor="xa-f-status">
                {L.status}
                <span className="required"> *</span>
              </label>
              <select
                id="xa-f-status"
                value={status}
                disabled={busy}
                onChange={(e) => onChange('status', e.target.value as ExternalAsStatus)}
              >
                {!statusKnown && status !== '' && <option value={status}>{status} (이 화면이 모르는 상태)</option>}
                {status === '' && <option value="">고르세요</option>}
                {EXTERNAL_AS_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            {text('sent_date', { type: 'date' })}
            {text('done_date', { type: 'date' })}
          </>,
        )}

        {group(
          '⑤ 결과',
          <>
            {text('checker_name')}
            {text('checker_dept')}
            {area('result_note', { rows: 3 })}
          </>,
        )}

        {group(
          '⑥ 해피콜·청구',
          <>
            <div className="form-field full xa-form-field">
              <div className="xa-form-checks">
                {check('happy_call_done')}
                {check('ecount_entered')}
                {check('tax_invoice_done')}
              </div>
            </div>
            {text('happy_call_note')}
            {area('memo', { rows: 3 })}
          </>,
        )}

        <div className="xa-form-by">
          <label htmlFor="xa-f-by">저장하는 사람</label>
          <input
            id="xa-f-by"
            type="text"
            value={by}
            maxLength={MAX_BY}
            disabled={busy}
            autoComplete="off"
            placeholder="내 이름 (1~20자)"
            onChange={(e) => onByChange(e.target.value)}
          />
          <span className="xa-form-hint">복합기 쪽 기록에 이 이름이 남아요.</span>
        </div>

        <div className="modal-footer xa-form-footer">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
            닫기
          </button>
          <button type="button" className="btn btn-primary" disabled={busy || !byOk} onClick={onSave}>
            {busy ? '저장 중…' : mode === 'create' ? '등록하기' : '저장하기'}
          </button>
        </div>
      </div>
    </div>
  );
}
