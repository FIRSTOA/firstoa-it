'use client';

import { useCallback, useEffect, useState } from 'react';
import { getOpsReportHistory, recordOpsReportSend } from '@/app/ops-report/actions';
import { isoToKstLocal } from '@/lib/opsReport/manageRules';
import { periodLabel } from '@/lib/opsReport/period';
import {
  OPS_METHOD_LABEL,
  OPS_REASON_MAX,
  OPS_SEND_LABEL,
  OPS_SEND_METHODS,
  OPS_STATUS_LABEL,
  type OpsCompanyReg,
  type OpsEvent,
  type OpsReportRecord,
  type OpsReportStatus,
  type OpsSendInput,
  type OpsSendMethod,
  type OpsSendStatus,
} from '@/lib/opsReport/types';
import OpsChangeList from './OpsChangeList';
import OpsDrawer, { kstWhen, NameField } from './OpsDrawer';

/**
 * 전송 기록·변경 이력 창 — 이 앱은 카카오톡·이메일을 **보내지 않음**. 담당자가 보낸 뒤 결과를 적는 곳.
 * 전송 완료는 실제 전달을 확인했다고 체크한 때만. 확정 전에는 적는 칸이 안 나옴(서버·DB 도 막음).
 */

const FIELD_LABEL: Record<string, string> = {
  conclusion: '운영 결론',
  areas: '관리영역',
  issues: '관리 필요사항',
  plan: '조치 계획',
  assetNote: '자산 변동 메모',
  assetTotal: '관리 자산 수',
  assetNew: '신규 등록',
  assetOut: '회수·폐기',
  assetDiff: '전월·전년 대비',
  reportDate: '보고일',
  saveCases: '절감 건수(예전)',
  saveMinutes: '건당 절감시간 기준',
  hourlyWage: '시간당 인건비(예전)',
  remoteCount: '원격지원 건수',
  visitCount: '방문지원 횟수',
  siteHours: '현장 작업시간',
  saveHours: '업무시간 절감',
  proposals: '개선 제안(승인)',
  proposalsOk: '개선 제안(승인)',
  fixes: '상세 이력 보정',
};
/** 값 옆에 같이 저장되는 칸(사유·이력) — 사람이 고친 칸이 아니라 안 보임. 앞뒤 값은 위쪽 '자산·제안·상세 이력 변경 이력'에 */
const HIDDEN_FIELDS = new Set(['assetMeta', 'savingMeta', 'savingV', 'changes', 'changesCut']);

const statusText = (s: string): string => OPS_STATUS_LABEL[s as OpsReportStatus] ?? '미작성';
const sendText = (s: string): string => OPS_SEND_LABEL[s as OpsSendStatus] ?? s;

/** 숨은 칸만 바뀐 저장(확정할 때 붙는 절감 산정 표시 savingV 등)은 사람이 고친 것이 아니라 목록에서 뺌 */
const isQuietEdit = (e: OpsEvent): boolean => e.kind === 'edit' && e.fields.length > 0 && e.fields.every((f) => HIDDEN_FIELDS.has(f));

function eventText(e: OpsEvent): { what: string; detail: string } {
  if (e.kind === 'status') return { what: e.from ? `작성 상태 ${statusText(e.from)} → ${statusText(e.to)}` : `보고서 만듦(${statusText(e.to)})`, detail: e.note ? `사유: ${e.note}` : '' };
  if (e.kind === 'send_state') return { what: `전송 상태 ${sendText(e.from)} → ${sendText(e.to)}`, detail: e.note ? `사유: ${e.note}` : '' };
  if (e.kind === 'edit') {
    const names = [...new Set(e.fields.filter((f) => !HIDDEN_FIELDS.has(f)).map((f) => FIELD_LABEL[f] ?? f))];
    return { what: '담당자 글 저장', detail: names.length ? `고친 칸: ${names.join(', ')}` : '' };
  }
  const bits = [e.method ? OPS_METHOD_LABEL[e.method] : '', `전송 시각 ${kstWhen(e.happenedAt)}`, e.fail ? `실패 사유: ${e.fail}` : '', e.note];
  return { what: sendText(e.to), detail: bits.filter(Boolean).join(' · ') };
}

type Draft = { to: 'sent' | 'failed'; method: OpsSendMethod | ''; at: string; fail: string; note: string; confirmed: boolean };

export default function OpsSendDrawer({ reportId, by, onBy, onClose, onChanged }: { reportId: string; by: string; onBy: (v: string) => void; onClose: () => void; onChanged: (r: OpsReportRecord) => void }) {
  const [report, setReport] = useState<OpsReportRecord | null>(null);
  const [events, setEvents] = useState<OpsEvent[]>([]);
  const shown = events.filter((e) => !isQuietEdit(e));
  const [company, setCompany] = useState<OpsCompanyReg | null>(null);
  const [form, setForm] = useState<Draft>({ to: 'sent', method: '', at: '', fail: '', note: '', confirmed: false });
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const r = await getOpsReportHistory({ id: reportId });
      if (!r.ok) {
        setMsg({ kind: 'err', text: r.error });
        return;
      }
      setReport(r.report);
      setEvents(r.events);
      setCompany(r.company);
      setForm({ to: 'sent', method: r.company?.sendMethod ?? '', at: isoToKstLocal(new Date().toISOString()), fail: '', note: '', confirmed: false });
      setReason('');
    } catch {
      setMsg({ kind: 'err', text: '서버에 닿지 못했어요 — 창을 닫았다가 다시 열어 주세요' });
    }
  }, [reportId]);
  useEffect(() => {
    void load();
  }, [load]);

  const put = (patch: Partial<Draft>) => setForm((f) => ({ ...f, ...patch }));

  const send = async (input: OpsSendInput, done: string) => {
    if (!report) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await recordOpsReportSend({ id: report.id, rev: report.rev, send: input, by });
      if (r.ok) {
        onChanged(r.report);
        await load();
        setMsg({ kind: 'ok', text: done });
        return;
      }
      if (r.report) {
        setReport(r.report);
        onChanged(r.report);
      }
      setMsg({ kind: 'err', text: r.error });
    } catch {
      setMsg({ kind: 'err', text: '서버에 닿지 못했어요 — 창을 다시 열어 기록됐는지 확인해 주세요' });
    } finally {
      setBusy(false);
    }
  };

  const st = report?.send.status ?? 'none';
  const final = report?.status === 'final';
  const confirmText = form.method === 'manual' ? '고객에게 직접 전달한 사실을 확인했어요' : form.method ? `${OPS_METHOD_LABEL[form.method]} 발송이 성공해 고객에게 전달된 것을 확인했어요` : '전송 방법을 먼저 골라 주세요';
  const canSave = !!form.method && !!form.at && (form.to === 'sent' ? form.confirmed : !!form.fail.trim());

  return (
    <OpsDrawer
      title="전송 기록"
      sub={report ? `${report.companyName} · ${periodLabel(report.period)}` : undefined}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <NameField by={by} onBy={onBy} />
          <span className="opr-dw-btns">
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
              닫기
            </button>
          </span>
        </>
      }
    >
      {msg ? (
        <div className={`opr-msg ${msg.kind}`} role={msg.kind === 'err' ? 'alert' : 'status'}>
          {msg.text}
        </div>
      ) : null}
      {!report ? (
        msg ? null : (
          <p className="opr-dw-wait">기록을 읽는 중…</p>
        )
      ) : (
        <>
          <div className="opr-sd-now">
            <span className={`opr-pill ${report.status}`}>{OPS_STATUS_LABEL[report.status]}</span>
            <span className={`opr-pill send-${st}`}>{OPS_SEND_LABEL[st]}</span>
            {st === 'sent' || st === 'failed' ? (
              <span>
                {kstWhen(report.send.at)} · {report.send.method ? OPS_METHOD_LABEL[report.send.method] : ''} · {report.send.by}
                {report.send.fail ? ` · ${report.send.fail}` : ''}
              </span>
            ) : null}
          </div>
          <div className="opr-band info">이 화면은 카카오톡·이메일을 보내지 않아요. 담당자가 직접 보낸 뒤 결과를 적는 곳이에요.</div>
          {company ? (
            <dl className="opr-sd-set">
              <dt>발송 방법</dt>
              <dd>{company.sendMethod ? OPS_METHOD_LABEL[company.sendMethod] : '정하지 않음'}</dd>
              <dt>고객 수신처</dt>
              <dd>{company.recipient || '적지 않음'}</dd>
              <dt>발송 예정일</dt>
              <dd>{company.sendDay ? `매월 ${company.sendDay}일` : '정하지 않음'}</dd>
              <dt>보고서 담당자</dt>
              <dd>{company.manager || '정하지 않음'}</dd>
            </dl>
          ) : null}

          {!final ? <div className="opr-band warn">확정한 보고서만 고객에게 전송할 수 있어요 — 검토 완료 → 확정을 먼저 해 주세요.</div> : null}

          {final && st === 'none' ? (
            <div className="opr-sd-act">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void send({ to: 'waiting' }, '전송 대기로 바꿨어요')}>
                전송 대기로 바꾸기
              </button>
            </div>
          ) : null}

          {final && (st === 'waiting' || st === 'failed') ? (
            <div className="opr-form boxed">
              <div className="opr-sd-radio" role="radiogroup" aria-label="전송 결과">
                {(['sent', 'failed'] as const).map((to) => (
                  <label key={to}>
                    <input type="radio" name="opr-send-to" checked={form.to === to} onChange={() => put({ to, confirmed: false })} /> {OPS_SEND_LABEL[to]}
                  </label>
                ))}
              </div>
              <div className="opr-form two">
                <label className="opr-field">
                  <span>전송 방법</span>
                  <select className="opr-select" value={form.method} onChange={(e) => put({ method: e.target.value as OpsSendMethod | '', confirmed: false })}>
                    <option value="">고르기</option>
                    {OPS_SEND_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {OPS_METHOD_LABEL[m]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="opr-field">
                  <span>전송 시각</span>
                  <input className="opr-input" type="datetime-local" value={form.at} onChange={(e) => put({ at: e.target.value.slice(0, 16) })} />
                </label>
              </div>
              {form.to === 'failed' ? (
                <label className="opr-field">
                  <span>실패 사유</span>
                  <input className="opr-input" maxLength={OPS_REASON_MAX} placeholder="예: 메일 주소가 바뀌어 되돌아옴" value={form.fail} onChange={(e) => put({ fail: e.target.value })} />
                </label>
              ) : null}
              <label className="opr-field">
                <span>메모(선택)</span>
                <input className="opr-input" maxLength={OPS_REASON_MAX} placeholder="예: 담당자가 받았다고 답장" value={form.note} onChange={(e) => put({ note: e.target.value })} />
              </label>
              {form.to === 'sent' ? (
                <label className="opr-check confirm">
                  <input type="checkbox" checked={form.confirmed} disabled={!form.method} onChange={(e) => put({ confirmed: e.target.checked })} />
                  <span>
                    <b>{confirmText}</b>
                    <small>확인하지 못했으면 전송 대기로 그냥 두세요.</small>
                  </span>
                </label>
              ) : null}
              <div className="opr-sd-act">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || !canSave}
                  onClick={() => void send({ to: form.to, method: form.method, at: form.at, fail: form.fail, note: form.note, confirmed: form.confirmed }, `${OPS_SEND_LABEL[form.to]}로 적었어요`)}
                >
                  {busy ? '적는 중…' : '결과 적기'}
                </button>
                {st === 'waiting' ? (
                  <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void send({ to: 'none' }, '미전송으로 바꿨어요')}>
                    미전송으로
                  </button>
                ) : (
                  <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void send({ to: 'waiting' }, '전송 대기로 바꿨어요')}>
                    전송 대기로
                  </button>
                )}
              </div>
            </div>
          ) : null}

          {final && st === 'sent' ? (
            <details className="opr-sd-undo">
              <summary>잘못 적었어요 — 전송 완료 되돌리기</summary>
              <div className="opr-sd-undo-in">
                <input className="opr-input" aria-label="되돌리는 사유" maxLength={OPS_REASON_MAX} placeholder="되돌리는 사유(기록에 남아요)" value={reason} onChange={(e) => setReason(e.target.value)} />
                <button type="button" className="btn btn-ghost" disabled={busy || Array.from(reason.trim()).length < 2} onClick={() => void send({ to: 'waiting', reason }, '전송 대기로 되돌렸어요')}>
                  전송 대기로 되돌리기
                </button>
              </div>
            </details>
          ) : null}

          <OpsChangeList manual={report.manual} company={report.companyName} period={report.period} />

          <h3 className="opr-dw-sec">
            변경·전송 이력 <small>최근 것부터 · 지울 수 없어요</small>
          </h3>
          {shown.length ? (
            <ol className="opr-ev">
              {shown.map((e) => {
                const t = eventText(e);
                return (
                  <li key={e.id} className={e.kind === 'send' ? `send ${e.to}` : e.kind}>
                    <b>{t.what}</b>
                    <span className="w">
                      {kstWhen(e.at)} · {e.by || '이름 없음'}
                    </span>
                    {t.detail ? <span className="d">{t.detail}</span> : null}
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="opr-dw-wait">아직 기록이 없어요</p>
          )}
        </>
      )}
    </OpsDrawer>
  );
}