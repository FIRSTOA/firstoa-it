'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { addAiReceipt, updateAiReceipt } from '@/app/ai-subscription/actions';
import { wonText } from '@/lib/aiSubscription/money';
import {
  AI_CHECK_REASON_TEXT,
  AI_FIELD_LABEL,
  AI_MAILBOXES,
  AI_MAILBOX_LABEL,
  AI_TEXT_MAX,
  type AiEditPatch,
  type AiFx,
  type AiKind,
  type AiMailbox,
  type AiReceiptRow,
} from '@/lib/aiSubscription/types';
import { AI_KINDS, AI_KIND_KEYS, AI_VENDOR_OPTIONS, vendorName } from '@/lib/aiSubscription/vendors';
import { callAction, kstFull, typedBy } from './aiSubShared';
import { useOverlayClose } from '@/lib/useOverlayClose';

type Form = {
  vendorKey: string;
  kind: AiKind | '';
  product: string;
  paidOn: string;
  currency: string;
  subtotal: string;
  tax: string;
  total: string;
  seats: string;
  cardLast4: string;
  krwActual: string;
  note: string;
  // 직접 넣기에서만
  mailbox: AiMailbox | '';
  mailDate: string;
  receiptNo: string;
};

const numText = (n: number | null) => (n === null ? '' : String(n));
function formOf(r: AiReceiptRow | null): Form {
  return {
    vendorKey: r?.vendorKey ?? '',
    kind: r?.kindOverride ?? '',
    product: r?.product ?? '',
    paidOn: r?.paidOn ?? '',
    currency: r?.currency ?? 'USD',
    subtotal: numText(r?.subtotal ?? null),
    tax: numText(r?.tax ?? null),
    total: numText(r?.total ?? null),
    seats: numText(r?.seats ?? null),
    cardLast4: r?.cardLast4 ?? '',
    krwActual: numText(r?.krwActual ?? null),
    note: r?.note ?? '',
    mailbox: '',
    mailDate: '',
    receiptNo: '',
  };
}

/** 숫자 칸 — `$1,234.50`·`29,000원` 도 읽음. 빈칸 = null, 숫자가 아니면 NaN */
function readNum(s: string): number | null {
  const t = s.replace(/[,\s$₩원]/g, '');
  if (!t) return null;
  return /^\d+(?:\.\d+)?$/.test(t) ? Number(t) : NaN;
}

const CURRENCIES: readonly [string, string][] = [
  ['USD', '달러(USD)'],
  ['KRW', '원(KRW)'],
  ['EUR', '유로(EUR)'],
  ['JPY', '엔(JPY)'],
];
const NUMBER_FIELDS = ['subtotal', 'tax', 'total', 'seats', 'krwActual'] as const;

type Notice = { tone: 'bad' | 'warn'; text: string; action: '' | 'reload' | 'same_day' };

/**
 * 영수증 고치기(row 있음) / 직접 넣기(row null) — 한 창.
 * 고치기는 바뀐 칸만 보냄. 확인 필요 줄은 아무것도 안 바꿔도 [확인했어요](= 정상으로). 값 검사는 서버가 다시 함.
 */
export default function ReceiptEditDialog({
  row,
  fx,
  today,
  onSaved,
  onClose,
  onReload,
}: {
  row: AiReceiptRow | null;
  fx: AiFx;
  today: string;
  onSaved: (row: AiReceiptRow) => void;
  onClose: () => void;
  onReload: () => void;
}) {
  const [form, setForm] = useState<Form>(() => formOf(row));
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    // "따로 낸 돈이 맞아요"는 방금 본 값에만 — 값을 바꾸면 다시 물음
    setNotice(null);
  };

  const nums = { subtotal: readNum(form.subtotal), tax: readNum(form.tax), total: readNum(form.total), seats: readNum(form.seats), krwActual: readNum(form.krwActual) };
  const patch: AiEditPatch = {};
  if (row) {
    if (form.vendorKey !== row.vendorKey) patch.vendorKey = form.vendorKey;
    if ((form.kind || null) !== row.kindOverride) patch.kindOverride = form.kind || null;
    if (form.product.trim() !== row.product) patch.product = form.product.trim();
    if (form.paidOn !== row.paidOn) patch.paidOn = form.paidOn;
    if (form.currency !== row.currency) patch.currency = form.currency;
    if (nums.subtotal !== row.subtotal) patch.subtotal = nums.subtotal;
    if (nums.tax !== row.tax) patch.tax = nums.tax;
    if (nums.total !== null && nums.total !== row.total) patch.total = nums.total;
    if (nums.seats !== row.seats) patch.seats = nums.seats;
    if (form.cardLast4.trim() !== row.cardLast4) patch.cardLast4 = form.cardLast4.trim();
    if (nums.krwActual !== row.krwActual) patch.krwActual = nums.krwActual;
    if (form.note.trim() !== row.note) patch.note = form.note.trim();
  }
  const dirty = row ? Object.keys(patch).length > 0 || nums.total === null : JSON.stringify(form) !== JSON.stringify(formOf(null));
  const isCheck = row?.state === 'check';

  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(() => {
    // 적던 것이 있으면 Esc·바깥 누르기로는 안 닫힘(실수로 날아가지 않게) — [닫기]로만
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyRef.current && !dirtyRef.current) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  /** 서버에 보내기 전 — 빠진 것·숫자가 아닌 것만(나머지는 서버가 칸 이름과 함께 알려 줌) */
  function problem(): string {
    if (!row && !form.vendorKey) return '서비스를 골라 주세요.';
    if (!form.paidOn) return '결제일을 골라 주세요.';
    if (form.paidOn > today) return '결제일은 오늘이거나 지난 날이어야 해요.';
    const bad = NUMBER_FIELDS.filter((k) => Number.isNaN(nums[k]));
    if (bad.length > 0) return `${bad.map((k) => AI_FIELD_LABEL[k]).join(' · ')} 칸은 숫자만 적어 주세요.`;
    if (nums.total === null || nums.total <= 0) return '합계를 0보다 큰 숫자로 적어 주세요.';
    return '';
  }

  async function save(confirmSameDay = false) {
    if (busyRef.current) return;
    const p = problem();
    if (p) {
      setNotice({ tone: 'bad', text: p, action: '' });
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    const r = await callAction(
      () =>
        row
          ? updateAiReceipt({ id: row.id, expectedUpdatedAt: row.updatedAt, patch, by: typedBy() })
          : addAiReceipt({
              by: typedBy(),
              mailbox: form.mailbox,
              mailDate: form.mailDate || null,
              vendorKey: form.vendorKey,
              product: form.product.trim(),
              kindOverride: form.kind || null,
              receiptNo: form.receiptNo.trim(),
              paidOn: form.paidOn,
              currency: form.currency,
              subtotal: nums.subtotal,
              tax: nums.tax,
              total: nums.total ?? 0,
              seats: nums.seats,
              cardLast4: form.cardLast4.trim(),
              krwActual: nums.krwActual,
              note: form.note.trim(),
              confirmSameDay,
            }),
      '저장됐는지 알 수 없어요',
    );
    busyRef.current = false;
    setBusy(false);
    if (r.ok) {
      onSaved(r.row);
      return;
    }
    if (r.code === 'same_day') setNotice({ tone: 'warn', text: r.error, action: 'same_day' });
    else setNotice({ tone: 'bad', text: r.error, action: r.code === 'invalid' ? '' : 'reload' });
  }

  const field = (id: keyof Form, label: string, control: ReactNode, opts?: { required?: boolean; full?: boolean; hint?: string }) => (
    <div className={`form-field xa-form-field${opts?.full ? ' full' : ''}`}>
      <label htmlFor={`ais-f-${id}`}>
        {label}
        {opts?.required ? <span className="required"> *</span> : null}
      </label>
      {control}
      {opts?.hint ? <span className="xa-form-hint">{opts.hint}</span> : null}
    </div>
  );
  const numberInput = (k: (typeof NUMBER_FIELDS)[number], ph: string) => (
    <input
      id={`ais-f-${k}`}
      type="text"
      inputMode={k === 'seats' || k === 'krwActual' ? 'numeric' : 'decimal'}
      value={form[k]}
      maxLength={20}
      disabled={busy}
      autoComplete="off"
      placeholder={ph}
      aria-invalid={Number.isNaN(nums[k])}
      onChange={(e) => set(k, e.target.value)}
    />
  );

  const won =
    form.paidOn && nums.total !== null && nums.total > 0 && !Number.isNaN(nums.krwActual)
      ? wonText({ paidOn: form.paidOn, currency: form.currency, total: nums.total, krwActual: nums.krwActual }, fx)
      : '';
  const currencies = CURRENCIES.some(([c]) => c === form.currency) ? CURRENCIES : [...CURRENCIES, [form.currency, form.currency] as [string, string]];
  const title = row ? (isCheck ? '영수증 확인하기' : '영수증 고치기') : '영수증 직접 넣기';

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!busy && !dirty) {
      onClose();
    }
  });

  return createPortal(
    <div
      className="modal-overlay open"
      {...overlay}
    >
      <div className="modal xa-form-modal ais-edit" role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {row ? null : <div className="sub">어사이드가 놓친 영수증을 하나씩 넣어요. * 표시는 꼭 적어야 해요.</div>}

        {isCheck && row ? (
          <div className="xa-form-notice tone-warn">
            <b>확인이 필요해요</b>
            <ul className="ais-whylist">
              {row.checkReasons.map((x) => (
                <li key={x}>{AI_CHECK_REASON_TEXT[x] ?? x}</li>
              ))}
            </ul>
            맞으면 그대로 [확인했어요], 틀린 칸이 있으면 고친 뒤 저장해 주세요.
          </div>
        ) : null}

        {row ? (
          <dl className="ais-mailbox">
            <dt>{row.source === 'manual' ? '넣은 길' : '메일'}</dt>
            <dd>
              {[
                row.source === 'manual' ? `사람이 직접 넣음${row.createdBy ? `(${row.createdBy})` : ''}` : '',
                row.mailbox ? AI_MAILBOX_LABEL[row.mailbox] : '',
                row.mailDate ?? '',
                row.fromDomain,
              ]
                .filter(Boolean)
                .join(' · ') || '알 수 없음'}
            </dd>
            {row.subject ? (
              <>
                <dt>제목</dt>
                <dd>{row.subject}</dd>
              </>
            ) : null}
            {row.vendorText ? (
              <>
                <dt>적힌 서비스</dt>
                <dd>{row.vendorText}</dd>
              </>
            ) : null}
            {row.amountText ? (
              <>
                <dt>적힌 금액</dt>
                <dd>{row.amountText}</dd>
              </>
            ) : null}
            {row.receiptNo ? (
              <>
                <dt>영수증 번호</dt>
                <dd>{row.receiptNo}</dd>
              </>
            ) : null}
            {row.editedAt ? (
              <>
                <dt>마지막 손댐</dt>
                <dd>
                  {kstFull(row.editedAt)}
                  {row.editedBy ? ` ${row.editedBy}` : ''}
                  {row.editedFields.length > 0 ? ` — 고친 칸: ${row.editedFields.map((f) => AI_FIELD_LABEL[f] ?? f).join(' · ')}(다시 넣어도 안 바뀌어요)` : ''}
                </dd>
              </>
            ) : null}
          </dl>
        ) : null}

        <div className="form-grid xa-form-grid">
          {field(
            'vendorKey',
            AI_FIELD_LABEL.vendorKey,
            <select id="ais-f-vendorKey" value={form.vendorKey} disabled={busy} onChange={(e) => set('vendorKey', e.target.value)}>
              {!row ? <option value="">고르세요</option> : null}
              {row && row.vendorKey === '' ? <option value="">모르는 서비스{row.vendorText ? `(${vendorName('', row.vendorText)})` : ''}</option> : null}
              {AI_VENDOR_OPTIONS.map((v) => (
                <option key={v.key} value={v.key}>
                  {v.name}
                </option>
              ))}
            </select>,
            { required: true, hint: row?.vendorKey === '' ? '목록에 없는 서비스면 그대로 두고 확인해도 돼요.' : undefined },
          )}
          {field(
            'kind',
            AI_FIELD_LABEL.kindOverride,
            <select id="ais-f-kind" value={form.kind} disabled={busy} onChange={(e) => set('kind', e.target.value as AiKind | '')}>
              <option value="">{row ? `저절로 정함(${AI_KINDS[row.kind].name})` : '저절로 정함'}</option>
              {AI_KIND_KEYS.map((k) => (
                <option key={k} value={k}>
                  {AI_KINDS[k].name} — {AI_KINDS[k].desc}
                </option>
              ))}
            </select>,
          )}
          {field(
            'product',
            AI_FIELD_LABEL.product,
            <input
              id="ais-f-product"
              type="text"
              value={form.product}
              maxLength={AI_TEXT_MAX.product}
              disabled={busy}
              autoComplete="off"
              placeholder="예: Team plan"
              onChange={(e) => set('product', e.target.value)}
            />,
            { full: true },
          )}
          {field(
            'paidOn',
            AI_FIELD_LABEL.paidOn,
            <input id="ais-f-paidOn" type="date" value={form.paidOn} max={today} disabled={busy} onChange={(e) => set('paidOn', e.target.value)} />,
            { required: true },
          )}
          {field(
            'currency',
            AI_FIELD_LABEL.currency,
            <select id="ais-f-currency" value={form.currency} disabled={busy} onChange={(e) => set('currency', e.target.value)}>
              {currencies.map(([c, name]) => (
                <option key={c} value={c}>
                  {name}
                </option>
              ))}
            </select>,
            { required: true },
          )}
          {field('total', `${AI_FIELD_LABEL.total}(세금 포함)`, numberInput('total', '예: 22.00'), { required: true, hint: won ? `원화로 ${won}` : undefined })}
          {field('krwActual', AI_FIELD_LABEL.krwActual, numberInput('krwActual', '예: 29410'), { hint: '카드 명세서에 찍힌 원화를 알면 — 적으면 환율 대신 이 금액으로 세요.' })}
          {field('subtotal', AI_FIELD_LABEL.subtotal, numberInput('subtotal', '안 적어도 돼요'))}
          {field('tax', AI_FIELD_LABEL.tax, numberInput('tax', '안 적어도 돼요'))}
          {field('seats', AI_FIELD_LABEL.seats, numberInput('seats', '몇 명'))}
          {field(
            'cardLast4',
            AI_FIELD_LABEL.cardLast4,
            <input
              id="ais-f-cardLast4"
              type="text"
              inputMode="numeric"
              value={form.cardLast4}
              maxLength={4}
              disabled={busy}
              autoComplete="off"
              placeholder="0000"
              onChange={(e) => set('cardLast4', e.target.value)}
            />,
          )}
          {row ? null : (
            <>
              {field(
                'receiptNo',
                '영수증 번호',
                <input
                  id="ais-f-receiptNo"
                  type="text"
                  value={form.receiptNo}
                  maxLength={AI_TEXT_MAX.receiptNo}
                  disabled={busy}
                  autoComplete="off"
                  onChange={(e) => set('receiptNo', e.target.value)}
                />,
                { full: true, hint: '적어 두면 나중에 같은 영수증이 들어와도 두 번 세지 않아요.' },
              )}
              {field(
                'mailbox',
                '메일함',
                <select id="ais-f-mailbox" value={form.mailbox} disabled={busy} onChange={(e) => set('mailbox', e.target.value as AiMailbox | '')}>
                  <option value="">모름</option>
                  {AI_MAILBOXES.map((m) => (
                    <option key={m} value={m}>
                      {AI_MAILBOX_LABEL[m]}
                    </option>
                  ))}
                </select>,
              )}
              {field(
                'mailDate',
                '메일 날짜',
                <input id="ais-f-mailDate" type="date" value={form.mailDate} max={today} disabled={busy} onChange={(e) => set('mailDate', e.target.value)} />,
              )}
            </>
          )}
          {field(
            'note',
            AI_FIELD_LABEL.note,
            <textarea id="ais-f-note" className="nt-input ais-note" rows={2} value={form.note} maxLength={AI_TEXT_MAX.noteEdit} disabled={busy} onChange={(e) => set('note', e.target.value)} />,
            { full: true, hint: '메일 주소·카드 번호·전화번호는 적지 말아 주세요.' },
          )}
        </div>

        {notice ? (
          <div className={`xa-form-notice tone-${notice.tone}`} role="alert">
            <div>{notice.text}</div>
            {notice.action ? (
              <div className="xa-form-notice-btns">
                {notice.action === 'same_day' ? (
                  <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save(true)}>
                    따로 낸 돈이 맞아요 — 넣기
                  </button>
                ) : (
                  <button type="button" className="btn btn-ghost" disabled={busy} onClick={onReload}>
                    🔄 닫고 다시 읽기
                  </button>
                )}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="modal-footer xa-form-footer">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
            닫기
          </button>
          <button type="button" className="btn btn-primary" disabled={busy || (!dirty && !isCheck)} onClick={() => void save()}>
            {busy ? '저장 중…' : row ? (isCheck ? (dirty ? '고치고 확인 끝' : '확인했어요') : '저장하기') : '넣기'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
