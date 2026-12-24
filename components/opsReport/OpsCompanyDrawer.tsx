'use client';

import { useEffect, useState } from 'react';
import { getOpsCompany, saveOpsCompanySettings } from '@/app/ops-report/actions';
import { OPS_METHOD_LABEL, OPS_NAME_MAX, OPS_RECIPIENT_MAX, OPS_SEND_METHODS, type OpsCompanyPatch, type OpsCompanyReg, type OpsSendMethod } from '@/lib/opsReport/types';
import OpsDrawer, { kstWhen, NameField } from './OpsDrawer';

/** 등록 업체 설정 — 담당자·자동 생성·발송 대상·방법·수신처·예정일 + 등록 중지/다시 사용(지난 보고서·전송 기록은 그대로). 손으로 등록한 업체(SQL 71)는 그 정보를 읽기로만 보임(고치기는 업체 등록 창) */

type Form = Required<Pick<OpsCompanyReg, 'manager' | 'autoGenerate' | 'sendEnabled' | 'sendMethod' | 'recipient' | 'sendDay'>>;
const formOf = (c: OpsCompanyReg): Form => ({ manager: c.manager, autoGenerate: c.autoGenerate, sendEnabled: c.sendEnabled, sendMethod: c.sendMethod, recipient: c.recipient, sendDay: c.sendDay });
const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

export default function OpsCompanyDrawer({ companyKey, name, by, onBy, onClose, onDone }: { companyKey: string; name: string; by: string; onBy: (v: string) => void; onClose: () => void; onDone: (text: string) => void }) {
  const [cur, setCur] = useState<OpsCompanyReg | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    getOpsCompany({ key: companyKey }).then(
      (r) => {
        if (!alive) return;
        if (r.ok) {
          setCur(r.company);
          setForm(formOf(r.company));
        } else setErr(r.error);
      },
      () => alive && setErr('서버에 닿지 못했어요 — 창을 닫았다가 다시 열어 주세요'),
    );
    return () => {
      alive = false;
    };
  }, [companyKey]);

  const dirty = !!cur && !!form && JSON.stringify(form) !== JSON.stringify(formOf(cur));
  const close = () => {
    if (dirty && !window.confirm('고친 설정을 버리고 닫을까요?')) return;
    onClose();
  };
  const put = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));

  const save = async (patch: OpsCompanyPatch, done: string) => {
    if (!cur) return;
    setBusy(true);
    setErr('');
    try {
      const r = await saveOpsCompanySettings({ key: cur.key, rev: cur.rev, patch, by });
      if (r.ok) {
        onDone(done);
        return;
      }
      // 겹친 저장 — 새 번호만 받고 내가 고친 칸은 그대로 둠
      if (r.company) setCur(r.company);
      setErr(r.error);
    } catch {
      setErr('서버에 닿지 못했어요 — 잠시 뒤 다시 해 보세요');
    } finally {
      setBusy(false);
    }
  };
  const onActive = () => {
    if (!cur) return;
    if (cur.active) {
      if (!window.confirm(`${cur.name} — 등록을 중지할까요?\n\n· 앞으로 월간 보고서를 새로 만들지 않아요.\n· 지난 보고서와 전송 기록은 지워지지 않아요.\n· 언제든 다시 사용할 수 있어요.`)) return;
      void save({ active: false }, `${cur.name} 등록을 중지했어요 — 지난 보고서와 전송 기록은 그대로예요`);
    } else void save({ active: true }, `${cur.name}을(를) 다시 사용해요`);
  };

  return (
    <OpsDrawer
      title="업체 설정"
      sub={name}
      busy={busy}
      onClose={close}
      footer={
        <>
          <NameField by={by} onBy={onBy} />
          <span className="opr-dw-btns">
            <button type="button" className="btn btn-primary" disabled={busy || !form || !dirty} onClick={() => form && void save(form, `${name} 설정을 저장했어요`)}>
              {busy ? '저장 중…' : '저장'}
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={close}>
              닫기
            </button>
          </span>
        </>
      }
    >
      {err ? (
        <div className="opr-msg err" role="alert">
          {err}
        </div>
      ) : null}
      {!form || !cur ? (
        err ? null : (
          <p className="opr-dw-wait">설정을 읽는 중…</p>
        )
      ) : (
        <>
          {!cur.active ? <div className="opr-band warn">등록을 중지한 업체예요({kstWhen(cur.stoppedAt)} {cur.stoppedBy}) — 월간 보고서를 새로 만들지 않아요.</div> : null}
          {cur.profile ? (
            <div className="opr-band info opr-mc-info">
              <b>손으로 등록한 신규 업체</b> — 업체명 {cur.profile.base}
              {cur.profile.branch ? ` · 지점 ${cur.profile.branch}` : ''}
              {cur.profile.contact ? ` · 담당자 ${cur.profile.contact}` : ''}
              {cur.profile.phone ? ` · 연락처 ${cur.profile.phone}` : ''}
              {cur.profile.since ? ` · 계약 시작 ${cur.profile.since}` : ''}
              {cur.profile.note ? ` · 비고 ${cur.profile.note}` : ''}. 고치려면 [+ 업체 등록] → 이 업체 줄의 [수정].
            </div>
          ) : null}
          <div className="opr-form">
            <label className="opr-field">
              <span>보고서 담당자</span>
              <input className="opr-input" maxLength={OPS_NAME_MAX} placeholder="이름" value={form.manager} onChange={(e) => put({ manager: e.target.value })} />
              <small>확정한 보고서는 확정한 사람이나 이 담당자가 풀 수 있어요.</small>
            </label>
            <label className="opr-check">
              <input type="checkbox" checked={form.autoGenerate} onChange={(e) => put({ autoGenerate: e.target.checked })} />
              <span>
                <b>보고서 자동 생성 사용</b>
                <small>
                  [월간 보고서 생성]을 누를 때 이 업체도 만들어요. 매월 자동 예약은 아직 켜지 않았어요.
                  {cur.profile ? ' 손으로 등록한 업체는 꺼 둔 채 등록해요 — 켜면 자동 취합 때 ITAS 0건 초안이 먼저 생겨 그 달은 빈 양식으로 못 만들어요.' : ''}
                </small>
              </span>
            </label>
            <label className="opr-check">
              <input type="checkbox" checked={form.sendEnabled} onChange={(e) => put({ sendEnabled: e.target.checked })} />
              <span>
                <b>보고서 발송 대상</b>
                <small>켜 두면 확정할 때 전송 대기로 바뀌어요. 끄면 확정해도 미전송 그대로예요.</small>
              </span>
            </label>
            <label className="opr-field">
              <span>보고서 발송 방법</span>
              <select className="opr-select" value={form.sendMethod} onChange={(e) => put({ sendMethod: e.target.value as OpsSendMethod | '' })}>
                <option value="">정하지 않음</option>
                {OPS_SEND_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {OPS_METHOD_LABEL[m]}
                  </option>
                ))}
              </select>
              <small>이 앱은 카카오톡·이메일을 보내지 않아요 — 사람이 보낸 뒤 [전송 기록]에 결과를 적어요.</small>
            </label>
            <label className="opr-field">
              <span>고객 수신처</span>
              <input className="opr-input" maxLength={OPS_RECIPIENT_MAX} placeholder="받는 분·카톡방 이름·메일 주소" value={form.recipient} onChange={(e) => put({ recipient: e.target.value })} />
              <small>로그인한 사람은 누구나 볼 수 있어요 — 꼭 필요한 만큼만 적어 주세요.</small>
            </label>
            <label className="opr-field">
              <span>매월 발송 예정일</span>
              <select className="opr-select" value={form.sendDay ?? ''} onChange={(e) => put({ sendDay: e.target.value ? Number(e.target.value) : null })}>
                <option value="">정하지 않음</option>
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    매월 {d}일
                  </option>
                ))}
              </select>
              <small>전송 기록 창에 보이는 안내예요 — 그날 저절로 보내지 않아요.</small>
            </label>
          </div>
          <div className="opr-dw-stop">
            <span>
              등록 {kstWhen(cur.createdAt)} {cur.createdBy}
              {cur.updatedAt !== cur.createdAt ? ` · 마지막 수정 ${kstWhen(cur.updatedAt)} ${cur.updatedBy}` : ''}
            </span>
            <button type="button" className="btn btn-ghost" disabled={busy || dirty} onClick={onActive} title={dirty ? '고친 설정을 먼저 저장해 주세요' : ''}>
              {cur.active ? '등록 중지' : '다시 사용'}
            </button>
          </div>
        </>
      )}
    </OpsDrawer>
  );
}