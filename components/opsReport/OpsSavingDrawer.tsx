'use client';

import { useEffect, useState } from 'react';
import { saveOpsReportSaving } from '@/app/ops-report/actions';
import type { OpsLine } from '@/lib/opsReport/lines';
import { periodLabel } from '@/lib/opsReport/period';
import {
  applySaving,
  isHourKey,
  RATE_TEXT,
  SAVING_LABEL,
  SAVING_NOTICE,
  savingAutoWhy,
  savingOf,
  savingText,
  savingValueError,
  savingValueOk,
  unitOf,
  wonOf,
  type Saving,
} from '@/lib/opsReport/saving';
import {
  OPS_REASON_MAX,
  OPS_SAVING_KEYS,
  OPS_SAVING_RATE,
  type OpsAuto,
  type OpsManual,
  type OpsReportRecord,
  type OpsSavingEdits,
  type OpsSavingKey,
  type OpsWriteResult,
} from '@/lib/opsReport/types';
import OpsChangeList, { ChangesButton } from './OpsChangeList';
import OpsDrawer, { kstWhen, NameField, reachFail, type DrawerMsg } from './OpsDrawer';

/**
 * 업무시간·비용 절감 추정 산정 편집 창(2026-12-22 사용자 요청) — 관리 자산 편집 창(OpsAssetDrawer)과 같은 모양.
 * 칸: 원격지원 건수 · 방문지원 횟수 · 현장 작업시간(시간) → 예상 비용 절감 / 건당 절감시간 기준(분) → 업무시간 절감(자동 또는 담당자 확정).
 * - 자동값(처리 기록에서 센 수)과 손으로 적은 값을 나란히 보이고 [자동값으로]로 되돌림. **바꾼 칸만** 저장, 손으로 적으면 사유 필수.
 * - 위 '계산' 상자는 적는 즉시 다시 계산(저장 전 미리 보기 — 서버가 같은 함수 saving.applySaving·savingOf 로 저장).
 * - 현장 작업시간은 비우면 미기록, 0 을 적으면 실제 0시간(서로 다름). ITAS 처리 기록은 안 바뀜(보고서에 나가는 값만).
 * - 예전 산정으로 확정한 보고서는 그때 값이 그대로 나감 — 이력만 보임.
 */

type Edit = { text?: string; reason: string; toAuto?: boolean };

/** '3' · '1.5' · '4시간' · '1,200원' → 수. 아니면 null(음수·소수 셋째 자리·글자) */
function numOf(key: OpsSavingKey, s: string): number | null {
  const t = s.replace(/[,\s]/g, '').replace(/(건|회|시간|분)$/, '');
  if (!(isHourKey(key) ? /^\d{1,5}(\.\d{1,2})?$/ : /^\d{1,6}$/).test(t)) return null;
  const n = Number(t);
  return savingValueOk(key, n) ? n : null;
}
const inputText = (v: number | null): string => (v == null ? '' : String(v));
const fieldId = (key: OpsSavingKey, part: 'n' | 'why'): string => `opr-sv-${key}-${part}`;

const PLACEHOLDER: Record<OpsSavingKey, string> = { remoteCount: '예: 3', visitCount: '예: 2', siteHours: '예: 1.5', saveMinutes: '예: 20', saveHours: '예: 2.5' };
const WHY_HINT: Record<OpsSavingKey, string> = {
  remoteCount: '예: 처리 기록에 방식이 빠진 원격 2건 확인',
  visitCount: '예: 현장 방문 일지로 1회 추가 확인',
  siteHours: '예: 방문 작업 일지 기준 합계',
  saveMinutes: '예: 고객사와 협의한 건당 기준',
  saveHours: '예: 고객사 담당자와 확인한 절감시간',
};

type Props = {
  report: OpsReportRecord | null;
  company: string;
  period: string;
  /** 상세 이력 보정까지 반영한 값(lines.finalOf) — 서버도 같은 값으로 저장 */
  auto: OpsAuto;
  lines: readonly OpsLine[];
  /** 먼저 갈 칸(본문의 숫자를 눌러 열었을 때) */
  at?: OpsSavingKey;
  by: string;
  onBy: (v: string) => void;
  prepare: () => Promise<OpsWriteResult>;
  onClose: () => void;
  onChanged: (r: OpsReportRecord) => void;
};

export default function OpsSavingDrawer({ report, company, period, auto, lines, at, by, onBy, prepare, onClose, onChanged }: Props) {
  const [edits, setEdits] = useState<Partial<Record<OpsSavingKey, Edit>>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<DrawerMsg>(null);
  const [tried, setTried] = useState(false);
  const [needName, setNeedName] = useState(0);

  const manual: OpsManual = report?.manual ?? {};
  const final = report?.status === 'final';
  const readOnly = final;
  /** 빈 양식 — 견줄 자동값이 없어 사유 선택(비운 칸은 '미입력') */
  const blank = auto.blank === true;

  useEffect(() => {
    if (at && !readOnly) document.getElementById(fieldId(at, 'n'))?.focus();
  }, [at, readOnly]);

  const saved = savingOf(auto, lines, manual, final);
  const changed = (key: OpsSavingKey, now: number | null): boolean => {
    const e = edits[key];
    if (!e) return false;
    if (e.toAuto || e.reason.trim()) return true;
    if (e.text === undefined) return false;
    const n = numOf(key, e.text);
    return n === null ? e.text.trim() !== '' || now != null : n !== now;
  };
  const valueOf = (key: OpsSavingKey, now: number | null): number | null => (edits[key]?.toAuto ? null : numOf(key, edits[key]?.text ?? inputText(now)));
  /** 다 적은 칸만 넣어 본 결과(미리 보기 — 사유 검사는 저장 때) */
  const previewOf = (keys: OpsSavingKey[], now: (k: OpsSavingKey) => number | null): OpsManual => {
    const ok: OpsSavingEdits = {};
    for (const k of keys) if (edits[k]!.toAuto || valueOf(k, now(k)) !== null) ok[k] = { value: valueOf(k, now(k)), reason: '미리 봄' };
    const r = applySaving(auto, lines, manual, ok, '', '');
    return r.ok ? r.manual : manual;
  };
  // 업무시간 절감의 자동값은 원격·방문·기준을 따라 바뀜 → 먼저 넷을 넣어 본 뒤의 값과 견줌
  const savedNow = (k: OpsSavingKey): number | null => saved.rows[k].shown;
  const four = OPS_SAVING_KEYS.filter((k) => k !== 'saveHours' && changed(k, savedNow(k)));
  const hoursNow = savingOf(auto, lines, previewOf(four, savedNow), false).rows.saveHours.shown;
  const nowOf = (k: OpsSavingKey): number | null => (k === 'saveHours' ? hoursNow : savedNow(k));
  const keys = OPS_SAVING_KEYS.filter((k) => changed(k, nowOf(k)));
  const dirty = keys.length > 0;
  const sv: Saving = savingOf(auto, lines, previewOf(keys, nowOf), false);

  const problemOf = (key: OpsSavingKey): { part: 'n' | 'why'; text: string } | null => {
    const e = edits[key];
    if (!e || e.toAuto || !keys.includes(key)) return null;
    if (valueOf(key, nowOf(key)) === null) {
      if (!(e.text ?? '').trim()) return { part: 'n', text: key === 'siteHours' ? '값을 적어 주세요(미기록이면 [자동값으로], 실제로 0시간이면 0)' : '값을 적어 주세요' };
      return { part: 'n', text: savingValueError(key) };
    }
    if (!blank && Array.from(e.reason.trim()).length < 2) return { part: 'why', text: '수정 사유를 2자 이상 적어 주세요' };
    return null;
  };

  const put = (key: OpsSavingKey, patch: Partial<Edit> | null) => {
    setMsg(null);
    setEdits((cur) => {
      const next = { ...cur };
      if (patch) next[key] = { ...(cur[key] ?? { reason: '' }), ...patch };
      else delete next[key];
      return next;
    });
  };

  const close = () => {
    if (dirty && !window.confirm('고친 내용을 저장하지 않고 닫을까요?')) return;
    onClose();
  };

  const save = async () => {
    if (!dirty) {
      setMsg({ kind: 'err', text: '바꾼 값이 없어요 — 고칠 칸의 값과 사유를 적은 뒤 저장해 주세요' });
      return;
    }
    // 틀린 값(음수 등)을 사유보다 먼저 알림
    const bad = keys.find((k) => problemOf(k)?.part === 'n') ?? keys.find((k) => problemOf(k));
    if (bad) {
      const p = problemOf(bad)!;
      setTried(true);
      setMsg({ kind: 'err', text: `${SAVING_LABEL[bad]} — ${p.text}` });
      document.getElementById(fieldId(bad, p.part))?.focus();
      return;
    }
    const payload: OpsSavingEdits = {};
    for (const k of keys) payload[k] = { value: valueOf(k, nowOf(k)), reason: edits[k]!.reason };
    setBusy(true);
    setMsg(null);
    try {
      const ready = await prepare();
      const r = ready.ok ? await saveOpsReportSaving({ id: ready.report.id, rev: ready.report.rev, edits: payload, by }) : ready;
      if (r.ok) {
        onChanged(r.report);
        setEdits({});
        setTried(false);
        const same = ready.ok && r.report.rev === ready.report.rev;
        setMsg({ kind: 'ok', text: same ? '이미 저장된 값과 같아요' : `저장했어요 — ${keys.map((k) => SAVING_LABEL[k]).join(', ')}. 보고서·요약 카드·PDF 에 같은 값이 나가요` });
        return;
      }
      if (r.report) onChanged(r.report);
      setMsg({ kind: 'err', text: r.error });
      if (r.code === 'no_name') setNeedName((n) => n + 1);
    } catch (err) {
      setMsg({ kind: 'err', text: reachFail(err, '적은 값은 그대로 있어요') });
    } finally {
      setBusy(false);
    }
  };

  const old = !saved.legacy && (typeof manual.saveCases === 'number' || typeof manual.hourlyWage === 'number');
  const row = (key: OpsSavingKey) => {
    const r = sv.rows[key];
    const was = saved.rows[key];
    const e = edits[key];
    const label = SAVING_LABEL[key];
    const mine = keys.includes(key);
    const p = problemOf(key);
    const no = p && (tried || (p.part === 'n' && (e?.text ?? '').trim() !== '')) ? p : null;
    const pill = was.own != null ? (key === 'saveMinutes' ? '설정' : '수동') : was.auto != null ? '자동' : savingText(key, null);
    return (
      <li key={key}>
        <div className="opr-sec-top">
          <div className="opr-sec-nm">
            <b>{key === 'siteHours' ? '현장 작업시간(시간)' : key === 'saveMinutes' ? '건당 절감시간 기준(분)' : label}</b>
            <span className={`opr-src ${was.own != null ? 'own' : was.auto != null ? 'auto' : 'none'}`}>{pill}</span>
            {mine ? <small>저장 전</small> : null}
          </div>
          <strong>{savingText(key, r.shown)}</strong>
        </div>
        <dl className="opr-sec-src">
          <dt>{key === 'saveMinutes' ? '기준' : '자동 산정'}</dt>
          <dd>
            {key === 'saveMinutes' ? null : <>{savingText(key, r.auto)} </>}
            <small>{savingAutoWhy(key, sv)}</small>
          </dd>
          {was.own != null ? (
            <>
              <dt>손으로 적음</dt>
              <dd>
                {savingText(key, was.own)}{' '}
                <small>
                  {was.meta ? `${was.meta.by || '이름 없음'} · ${kstWhen(was.meta.at)} · 사유: ${was.meta.reason}` : '사유를 받기 전에 저장한 값'}
                  {was.meta && key !== 'saveMinutes' && was.meta.auto !== was.auto ? ` · 적을 때 자동 산정은 ${savingText(key, was.meta.auto)}였어요` : ''}
                </small>
              </dd>
            </>
          ) : null}
        </dl>
        {readOnly ? null : (
          <div className="opr-sec-edit">
            {e?.toAuto ? (
              <p>
                {key === 'saveMinutes'
                  ? '저장하면 기준을 지워요(업무시간 절감은 담당자가 적은 값이 없으면 산정 전).'
                  : `저장하면 손으로 적은 값을 지우고 자동 산정(${savingText(key, r.auto)})을 따라요.`}
              </p>
            ) : (
              <>
                <label className="opr-field n">
                  <span>값({unitOf(key)})</span>
                  <input
                    className="opr-input"
                    id={fieldId(key, 'n')}
                    inputMode={isHourKey(key) ? 'decimal' : 'numeric'}
                    aria-label={`${label} 값`}
                    aria-invalid={no?.part === 'n'}
                    disabled={busy}
                    maxLength={9}
                    placeholder={key === 'siteHours' && r.auto === null ? '미기록 · 0도 됨' : PLACEHOLDER[key]}
                    value={e?.text ?? inputText(nowOf(key))}
                    onChange={(x) => put(key, { text: x.target.value })}
                  />
                </label>
                <label className="opr-field">
                  <span>수정 사유{mine ? (blank ? '(선택)' : '(필수)') : ''}</span>
                  <input
                    className="opr-input"
                    id={fieldId(key, 'why')}
                    aria-label={`${label} 사유`}
                    aria-invalid={no?.part === 'why'}
                    disabled={busy}
                    maxLength={OPS_REASON_MAX}
                    placeholder={WHY_HINT[key]}
                    value={e?.reason ?? ''}
                    onChange={(x) => put(key, { reason: x.target.value })}
                  />
                </label>
              </>
            )}
            {mine ? (
              <button type="button" className="btn btn-ghost" disabled={busy} aria-label={`${label} 고치기 취소`} onClick={() => put(key, null)}>
                수정 취소
              </button>
            ) : was.own != null ? (
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busy}
                aria-label={`${label} ${key === 'saveMinutes' ? '기준 지우기' : '자동값으로'}`}
                onClick={() => put(key, { text: undefined, reason: '', toAuto: true })}
              >
                {key === 'saveMinutes' ? '기준 지우기' : '자동값으로'}
              </button>
            ) : null}
            {no ? <p className="bad">{no.text}</p> : null}
            {key === 'saveHours' && !no ? <p className="opr-sv-tip">손으로 적은 값은 원격·방문 건수가 바뀌어도 그대로 나가요(자동 산정으로 덮어쓰지 않음).</p> : null}
          </div>
        )}
      </li>
    );
  };

  const parts = sv.parts;
  const line = (label: string, qty: string, rate: number, sum: number | undefined) => (
    <li>
      <span>{label}</span>
      <span>
        {qty} × {wonOf(rate)}
      </span>
      <b>{sum === undefined ? '—' : wonOf(sum)}</b>
    </li>
  );

  return (
    <OpsDrawer
      title={readOnly ? '업무시간·비용 절감 — 변경 이력' : '업무시간·비용 절감 추정 산정 수정'}
      sub={`${company} · ${periodLabel(period)}`}
      busy={busy}
      onClose={close}
      note={msg}
      footer={
        readOnly ? undefined : (
          <>
            <NameField by={by} onBy={onBy} need={needName} />
            <span className="opr-dw-btns">
              <ChangesButton manual={manual} part="saving" />
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={close}>
                {dirty ? '취소' : '닫기'}
              </button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
                {busy ? '저장 중…' : '저장'}
              </button>
            </span>
          </>
        )
      }
    >
      {saved.legacy ? (
        <div className="opr-band info">
          예전 산정 방식(절감 근거 건수 × 건당 절감시간 × 시간당 인건비)으로 확정한 보고서예요 — 보고서에는 그때 값이 그대로 나가요. 새 방식으로 바꾸려면 [확정 풀기] 뒤 다시 적어 주세요.
        </div>
      ) : readOnly ? (
        <div className="opr-band good">확정한 보고서라 고칠 수 없어요 — 고치려면 먼저 [확정 풀기].</div>
      ) : blank ? (
        <div className="opr-band info">빈 양식 보고서예요 — 원격지원 건수·방문지원 횟수·현장 작업시간·업무시간 절감을 직접 적어요(사유는 선택). 실제로 0이면 0을 적어 주세요 — 비워 두면 '미입력'으로 나가요. 예상 비용 절감은 적은 값으로 바로 계산돼요.</div>
      ) : (
        <div className="opr-band info">고칠 칸만 값과 사유를 적고 저장하세요. 손으로 적은 값은 이 보고서에만 나가고, ITAS 처리 기록은 바뀌지 않아요.</div>
      )}
      {old ? (
        <div className="opr-band warn">
          예전 방식으로 적은 값(
          {[typeof manual.saveCases === 'number' ? `절감 근거 건수 ${manual.saveCases}건` : '', typeof manual.hourlyWage === 'number' ? `시간당 인건비 ${wonOf(manual.hourlyWage)}` : '']
            .filter(Boolean)
            .join(' · ')}
          )은 이제 계산에 쓰지 않아요.
          {typeof manual.saveMinutes === 'number' ? ` 건당 절감시간 ${manual.saveMinutes}분은 업무시간 절감 기준으로 그대로 써요.` : ''}
        </div>
      ) : null}

      {saved.legacy ? null : (
        <>
          <div className="opr-sv-calc" aria-live="polite">
            <h4>계산 {dirty ? <small>저장 전 미리 보기</small> : null}</h4>
            <ul>
              {line('원격지원', savingText('remoteCount', sv.rows.remoteCount.shown), OPS_SAVING_RATE.remote, parts?.remote)}
              {line('방문지원', savingText('visitCount', sv.rows.visitCount.shown), OPS_SAVING_RATE.visit, parts?.visit)}
              {line('현장 작업시간', savingText('siteHours', sv.rows.siteHours.shown), OPS_SAVING_RATE.siteHour, parts?.site)}
            </ul>
            <p className="sum">
              <span>예상 비용 절감</span>
              <b>{sv.cost === null ? `산정 전 — ${sv.missing.map((k) => SAVING_LABEL[k]).join('·')} 비어 있음` : wonOf(sv.cost)}</b>
            </p>
            <p className="sum">
              <span>업무시간 절감{sv.rows.saveHours.own !== null ? ' (담당자 확정)' : ' (자동)'}</span>
              <b>{savingText('saveHours', sv.hours)}</b>
            </p>
            <p className="note">단가: {RATE_TEXT} · 현장 작업시간은 업무시간 절감에 넣지 않아요.</p>
          </div>

          <h3 className="opr-dw-sec">예상 비용 절감에 쓰는 값</h3>
          <ul className="opr-sec-list">{(['remoteCount', 'visitCount', 'siteHours'] as const).map(row)}</ul>
          <h3 className="opr-dw-sec">업무시간 절감</h3>
          <ul className="opr-sec-list">{(['saveMinutes', 'saveHours'] as const).map(row)}</ul>
          <p className="opr-sv-tip">고객 PDF 안내: {SAVING_NOTICE}</p>
        </>
      )}

      <OpsChangeList manual={manual} part="saving" company={company} period={period} />
    </OpsDrawer>
  );
}
