'use client';

import { useEffect, useState } from 'react';
import { getCustomerEnvHistory } from '@/app/customer-env/actions';
import { autoContentOf, autoStatusOf } from '@/lib/customerEnv/rules';
import {
  CE_ANSWER_LABEL,
  CE_ANSWERS,
  CE_CONTENT_MAX,
  CE_DEVICES_MAX,
  CE_FIELDS,
  CE_NAME_MAX,
  CE_QUESTIONS,
  CE_REASON_MAX,
  CE_STATUS_LABEL,
  CE_STATUSES,
  ceAreaLabel,
  type CeAreaKey,
  type CeAreaRecord,
  type CeContract,
  type CeHistoryItem,
  type CeStatus,
} from '@/lib/customerEnv/types';
import CeIcon from './CeIcon';
import DeviceCard from './DeviceCard';
import { blankDevice, type AreaDraft, type DraftDevice } from './draft';

export function StatusPill({ status }: { status: CeStatus }) {
  return (
    <span className={`ce-pill ${status}`}>
      {status === 'watch' || status === 'action' ? <CeIcon name="warn" size={14} /> : <i aria-hidden />}
      {CE_STATUS_LABEL[status]}
    </span>
  );
}

export function kstWhen(iso: string): string {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + 9 * 3600_000).toISOString();
  return `${d.slice(0, 10)} ${d.slice(11, 16)}`;
}

type Props = {
  companyKey: string;
  area: CeAreaKey;
  draft: AreaDraft;
  saved: CeAreaRecord | undefined;
  contracts: readonly CeContract[];
  contractsState: 'ok' | 'none' | 'error';
  today: string;
  by: string;
  dirty: boolean;
  busy: boolean;
  canSave: boolean;
  message: React.ReactNode;
  onChange: (fn: (d: AreaDraft) => AreaDraft) => void;
  onSave: () => void;
  onCancel: () => void;
};

/** 영역 하나의 상세 점검 — PC 는 표 오른쪽, 핸드폰은 화면 전체 */
export default function AreaPanel({ companyKey, area, draft: d, saved, contracts, contractsState, today, by, dirty, busy, canSave, message, onChange, onSave, onCancel }: Props) {
  const f = CE_FIELDS[area];
  const label = ceAreaLabel(area);
  const auto = autoStatusOf(area, d.answers);
  const status = d.override?.status ?? auto;
  const [statusOpen, setStatusOpen] = useState(false);
  const showStatus = statusOpen || (d.override !== null && !d.override.reason.trim());
  const savedOverride = saved?.override && d.override && saved.override.status === d.override.status && saved.override.reason === d.override.reason.trim() ? saved.override : null;

  const setDevice = (id: string, fn: (x: DraftDevice) => DraftDevice) => onChange((x) => ({ ...x, devices: x.devices.map((y) => (y.id === id ? fn(y) : y)) }));
  const addDevice = (patch: Partial<DraftDevice> = {}) =>
    onChange((x) => {
      const isBlank = (y: DraftDevice) => !y.vendor && !y.model && !y.note && !y.license && !y.quantity && !y.expiresOn && !y.photos.length;
      const blank = Object.keys(patch).length ? x.devices.find(isBlank) : undefined;
      if (blank) return { ...x, devices: x.devices.map((y) => (y === blank ? { ...y, ...patch } : y)) };
      return { ...x, devices: [...x.devices, { ...blankDevice(), ...patch }] };
    });

  return (
    <div className="ce-panel" role="region" aria-label={`${label} 상세 점검`}>
      <header className="ce-panel-head">
        <span className="ce-panel-ico">
          <CeIcon name={area} size={26} />
        </span>
        <h2>{label}</h2>
        <StatusPill status={status} />
        <button type="button" className="ce-btn small ce-status-btn" aria-expanded={showStatus} disabled={busy} onClick={() => setStatusOpen((v) => !v)}>
          <CeIcon name="edit" size={15} />
          상태 수정
        </button>
        <button type="button" className="ce-x" aria-label="닫기" disabled={busy} onClick={onCancel}>
          <CeIcon name="close" size={20} />
        </button>
      </header>

      <fieldset className="ce-panel-body" disabled={busy}>
        {showStatus ? (
          <div className="ce-status-edit">
            <p>
              자동 판정은 <b>{CE_STATUS_LABEL[auto]}</b>이에요. 다르게 봐야 하면 상태를 고르고 까닭을 적어 주세요.
            </p>
            <div className="ce-chips">
              {CE_STATUSES.map((s) => (
                <button key={s} type="button" className={`ce-chip ${s}${d.override?.status === s ? ' on' : ''}`} aria-pressed={d.override?.status === s} onClick={() => onChange((x) => ({ ...x, override: { status: s, reason: x.override?.reason ?? '' } }))}>
                  {CE_STATUS_LABEL[s]}
                </button>
              ))}
              {d.override ? (
                <button type="button" className="ce-btn small" onClick={() => onChange((x) => ({ ...x, override: null }))}>
                  자동 판정으로 되돌리기
                </button>
              ) : null}
            </div>
            {d.override ? (
              <label className="ce-field">
                <span>변경 사유</span>
                <input className="ce-input" maxLength={CE_REASON_MAX} placeholder="예: 고객이 이미 부품을 주문함" value={d.override.reason} onChange={(e) => onChange((x) => (x.override ? { ...x, override: { ...x.override, reason: e.target.value } } : x))} />
              </label>
            ) : null}
          </div>
        ) : null}
        {d.override ? (
          <p className="ce-override">
            담당자가 정한 상태예요(자동 판정: {CE_STATUS_LABEL[auto]})
            {savedOverride ? ` — ${savedOverride.by} · ${kstWhen(savedOverride.at)} · ${savedOverride.reason}` : ' — 저장하면 수정자와 때가 남아요'}
          </p>
        ) : null}

        <div className="ce-qs">
          {CE_QUESTIONS[area].map((q) => (
            <div className="ce-q" key={q.id} role="radiogroup" aria-label={q.text}>
              <div className="ce-q-text">
                {q.text}
                {q.okWhen ? <small>{q.okWhen}</small> : null}
              </div>
              <div className="ce-q-opts">
                {CE_ANSWERS.map((a) => {
                  const on = d.answers[q.id] === a;
                  return (
                    <label key={a} className={`ce-opt ${a}${on ? ' on' : ''}`}>
                      <input
                        type="radio"
                        name={`${area}-${q.id}`}
                        checked={on}
                        onChange={() =>
                          onChange((x) => ({
                            ...x,
                            answers: { ...x.answers, [q.id]: a },
                            checkedOn: x.checkedOn || today,
                            checker: x.checker || by.trim(),
                          }))
                        }
                        onClick={() => {
                          // 고른 것을 다시 누르면 답을 지움(잘못 눌렀을 때)
                          if (on) onChange((x) => ({ ...x, answers: Object.fromEntries(Object.entries(x.answers).filter(([k]) => k !== q.id)) }));
                        }}
                      />
                      {CE_ANSWER_LABEL[a]}
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="ce-fields ce-common">
          <label className="ce-field wide">
            <span>확인 내용</span>
            <input className="ce-input" maxLength={CE_CONTENT_MAX} placeholder={`비워 두면 "${autoContentOf(area, d.answers)}"(으)로 보여요`} value={d.content} onChange={(e) => onChange((x) => ({ ...x, content: e.target.value }))} />
          </label>
          <div className="ce-field wide ce-when">
            <span>점검일·점검자</span>
            <div>
              <input className="ce-input" type="date" aria-label="점검일" max="2099-12-31" value={d.checkedOn} onChange={(e) => onChange((x) => ({ ...x, checkedOn: e.target.value }))} />
              {d.checkedOn !== today ? (
                <button type="button" className="ce-btn small" onClick={() => onChange((x) => ({ ...x, checkedOn: today }))}>
                  오늘
                </button>
              ) : null}
              <input className="ce-input" aria-label="점검자" maxLength={CE_NAME_MAX} placeholder={by.trim() ? `비우면 ${by.trim()}` : '점검자'} value={d.checker} onChange={(e) => onChange((x) => ({ ...x, checker: e.target.value }))} />
            </div>
          </div>
        </div>

        {f.warn ? (
          <p className="ce-warn">
            <CeIcon name="warn" size={17} />
            {f.warn}
          </p>
        ) : null}

        {area === 'software' && contractsState !== 'none' ? (
          <details className="ce-contracts">
            <summary>소프트웨어 계약 메뉴에 있는 정보{contractsState === 'ok' ? ` ${contracts.length}건` : ''} (읽기만)</summary>
            {contractsState === 'error' ? <p className="ce-err">계약 정보를 못 읽었어요 — 업체를 다시 고르면 또 읽어요.</p> : null}
            <ul>
              {contracts.map((c, i) => (
                <li key={i}>
                  <div>
                    <b>{c.product}</b>
                    <small>{[c.licenseLabel, c.quantity === null ? '' : `${c.quantity}개`, c.endsOn ? `만료 ${c.endsOn}` : c.renewsOn ? `갱신 ${c.renewsOn}` : '', c.status].filter(Boolean).join(' · ')}</small>
                  </div>
                  <button
                    type="button"
                    className="ce-btn small"
                    disabled={d.devices.length >= CE_DEVICES_MAX}
                    onClick={() => addDevice({ model: c.product, quantity: c.quantity === null ? '' : String(c.quantity), expiresOn: c.endsOn || c.renewsOn, license: c.subscription ? '구독' : '' })}
                  >
                    칸에 넣기
                  </button>
                </li>
              ))}
            </ul>
            {contractsState === 'ok' ? <p className="ce-hint">정품인지는 계약만으로 정하지 않아요 — 현장에서 확인한 뒤 라이선스 형태를 골라 주세요.</p> : null}
          </details>
        ) : null}

        {d.devices.map((x, i) => (
          <DeviceCard
            key={x.id}
            area={area}
            index={i}
            device={x}
            canRemove={d.devices.length > 1 || !!(x.vendor || x.model || x.note || x.license || x.quantity || x.expiresOn || x.photos.length)}
            onChange={(fn) => setDevice(x.id, fn)}
            onRemove={() => onChange((y) => ({ ...y, devices: y.devices.length > 1 ? y.devices.filter((z) => z.id !== x.id) : [blankDevice()] }))}
          />
        ))}

        <History key={`${companyKey}-${area}-${saved?.rev ?? 0}`} companyKey={companyKey} area={area} saved={saved} />
      </fieldset>

      <footer className="ce-panel-foot">
        {message}
        <div className="ce-foot-btns">
          <button type="button" className="ce-btn accent" disabled={busy || d.devices.length >= CE_DEVICES_MAX} onClick={() => addDevice()}>
            <CeIcon name="plus" size={17} />
            {f.unit} 추가
          </button>
          <span className="ce-foot-gap" />
          <button type="button" className="ce-btn" disabled={busy} onClick={onCancel}>
            취소
          </button>
          <button type="button" className="ce-btn primary big" disabled={busy || !dirty || !canSave} onClick={onSave}>
            <CeIcon name="save" size={18} />
            {busy ? '저장 중…' : '저장'}
          </button>
        </div>
      </footer>
    </div>
  );
}

/** 수정 이력 — 펼칠 때만 읽음 */
function History({ companyKey, area, saved }: { companyKey: string; area: CeAreaKey; saved: CeAreaRecord | undefined }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<CeHistoryItem[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || items) return;
    let off = false;
    getCustomerEnvHistory({ companyKey, area }).then(
      (r) => {
        if (off) return;
        if (r.ok) setItems(r.items);
        else setError(r.error);
      },
      () => !off && setError('서버에 닿지 못했어요 — 접었다 다시 펼쳐 주세요'),
    );
    return () => {
      off = true;
    };
  }, [open, items, companyKey, area]);

  if (!saved) return null;
  return (
    <details
      className="ce-history"
      onToggle={(e) => {
        setError('');
        setOpen(e.currentTarget.open);
      }}
    >
      <summary>
        수정 이력 — 마지막 {saved.updatedBy} · {kstWhen(saved.updatedAt)}
      </summary>
      {error ? <p className="ce-err">{error}</p> : null}
      {open && !items && !error ? <p className="ce-hint">읽는 중이에요…</p> : null}
      {items && !items.length ? <p className="ce-hint">남은 이력이 없어요.</p> : null}
      <ol>
        {(items ?? []).map((h) => (
          <li key={h.id}>
            <b>
              {kstWhen(h.at)} · {h.by}
            </b>
            {h.changes.map((c, i) => (
              <span key={i}>{c}</span>
            ))}
            {h.reason ? <span>사유: {h.reason}</span> : null}
          </li>
        ))}
      </ol>
    </details>
  );
}
