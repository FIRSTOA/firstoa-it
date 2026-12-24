'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { getOpsCompany, registerOpsManualCompanyAction, saveOpsManualCompanyAction } from '@/app/ops-report/actions';
import { checkProfileInput, manualNameOf, PROFILE_LABEL } from '@/lib/opsReport/manualCompany';
import { OPS_PROFILE_MAX, type OpsCandidatesResult, type OpsCompanyReg, type OpsProfileInput } from '@/lib/opsReport/types';

/**
 * 업체 등록 창의 [+ 신규 업체 수동 등록] 입력 — ITAS 접수 이력이 없는 신규 유지보수 고객(2026-12-24 사용자 작업서). 화면 상태와 그리기만, 확인·저장은 서버(query.registerOpsManualCompany · saveOpsManualCompany).
 * - 업체명(필수) · 지점명 · 담당자 · 연락처 · 계약 시작일 · 비고. 보고서에 보이는 이름 = '업체명 지점명'.
 * - 같은 이름의 등록 업체·ITAS 업체가 있거나, 이 이름으로 등록하면 다른 업체의 ITAS 접수가 옮겨 오면 서버가 거절(까닭을 그대로 보임).
 *   비슷한 이름만 있으면 [그래도 등록]으로 한 번 더 확인.
 * - editKey 가 있으면 그 업체 고치기(업체명·지점명은 보고서가 없을 때만 바뀜 — 서버가 봄).
 * - SQL 71(profile 칸) 전에는 칸은 보이되 [등록]을 막고 무엇을 해야 하는지 띠로 알림(저장되는 것처럼 보이지 않게).
 * OpsRegisterDrawer 가 body·footer 를 OpsDrawer 에 끼움.
 */

const EMPTY: OpsProfileInput = { base: '', branch: '', contact: '', phone: '', since: '', note: '' };
const FIELDS: { k: keyof OpsProfileInput; ph: string; type?: string; mode?: 'tel' }[] = [
  { k: 'base', ph: '예: OO상사' },
  { k: 'branch', ph: '예: 본사 · 강남점(없으면 비움)' },
  { k: 'contact', ph: '예: 홍길동 과장' },
  { k: 'phone', ph: '예: 02-000-0000', mode: 'tel' },
  { k: 'since', ph: '', type: 'date' },
];
const fieldId = (k: string): string => `opr-mc-${k}`;

export function useManualForm({
  res,
  editKey,
  by,
  busy,
  setBusy,
  onDone,
}: {
  res: OpsCandidatesResult | null;
  /** 고칠 업체 열쇠(없으면 새로 등록) */
  editKey: string | null;
  by: string;
  busy: boolean;
  setBusy: (v: boolean) => void;
  onDone: (text: string) => void;
}): { body: ReactNode; footer: ReactNode; dirty: boolean; note: { kind: 'err'; text: string } | null } {
  const ok = res?.ok ? res : null;
  const sqlReady = !!ok && ok.profileReady;
  /** 지금 저장할 수 없는 까닭(없으면 '') — [등록]은 늘 눌리고 누르면 이 까닭을 단추 바로 위에 보임 */
  const notReady = !ok
    ? '업체 목록을 읽는 중이에요 — 잠시 뒤 다시 눌러 주세요'
    : !sqlReady
      ? 'SQL 순서표 71번(ops_report_schema.sql 블록 G)을 먼저 실행해 주세요 — 실행 전에는 저장하지 않아요'
      : ok.companiesTable !== 'ok'
        ? '등록 업체 표를 읽지 못해 저장하지 않았어요 — 위 안내를 확인해 주세요'
        : ok.worksNames !== 'ok' || ok.truncated
          ? '같은 업체가 있는지 다 확인하지 못해 저장하지 않았어요 — 잠시 뒤 창을 다시 열어 주세요'
          : '';
  const [form, setForm] = useState<OpsProfileInput>(EMPTY);
  const [cur, setCur] = useState<OpsCompanyReg | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [err, setErr] = useState('');
  /** 서버가 비슷한 이름이 있다고 되물음 — 칸을 고치면 다시 물음 */
  const [similar, setSimilar] = useState<string[] | null>(null);
  const [tried, setTried] = useState(false);

  // 고치기 — 지금 저장된 정보(담당자·연락처 포함)를 서버에서 읽음
  useEffect(() => {
    setForm(EMPTY);
    setCur(null);
    setErr('');
    setLoadErr('');
    setSimilar(null);
    setTried(false);
    if (!editKey) return;
    let alive = true;
    getOpsCompany({ key: editKey }).then(
      (r) => {
        if (!alive) return;
        if (!r.ok) return setLoadErr(r.error);
        if (!r.company.profile) return setLoadErr('ITAS 업체 목록에서 등록한 업체라 여기서 고치지 않아요 — 목록의 [설정]을 써 주세요');
        const p = r.company.profile;
        setCur(r.company);
        setForm({ base: p.base, branch: p.branch, contact: p.contact, phone: p.phone, since: p.since, note: p.note });
      },
      () => alive && setLoadErr('서버에 닿지 못했어요 — 창을 닫았다가 다시 열어 주세요'),
    );
    return () => {
      alive = false;
    };
  }, [editKey]);

  const base: OpsProfileInput = useMemo(
    () => (cur?.profile ? { base: cur.profile.base, branch: cur.profile.branch, contact: cur.profile.contact, phone: cur.profile.phone, since: cur.profile.since, note: cur.profile.note } : EMPTY),
    [cur],
  );
  const dirty = JSON.stringify(form) !== JSON.stringify(base);
  const check = checkProfileInput(form);
  const shown = check.ok ? check.name : manualNameOf({ base: form.base.trim(), branch: form.branch.trim() });
  const put = (k: keyof OpsProfileInput, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setSimilar(null);
    setErr('');
  };

  const submit = async (confirmSimilar: boolean) => {
    setTried(true);
    if (notReady) {
      setErr(notReady);
      return;
    }
    if (!check.ok) {
      setErr(check.error);
      document.getElementById(fieldId(check.field))?.focus();
      return;
    }
    if (editKey && !cur) {
      setErr(loadErr || '업체 정보를 읽는 중이에요 — 잠시 뒤 다시 눌러 주세요');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const r =
        editKey && cur
          ? await saveOpsManualCompanyAction({ key: cur.key, rev: cur.rev, profile: form, confirmSimilar, by })
          : await registerOpsManualCompanyAction({ profile: form, confirmSimilar, by });
      if (r.ok) {
        onDone(r.text);
        return;
      }
      // 겹친 저장 — 새 번호만 받고 적은 칸은 그대로
      if ('company' in r && r.company) setCur(r.company);
      if (r.code === 'similar') setSimilar(r.similar ?? []);
      setErr(r.error);
    } catch {
      setErr('서버에 닿지 못했어요 — 목록을 다시 열어 등록됐는지 확인해 주세요');
    } finally {
      setBusy(false);
    }
  };

  const bad = (k: keyof OpsProfileInput): boolean => tried && !check.ok && check.field === k;
  const body = (
    <div className="opr-mc">
      {!ok ? null : !sqlReady ? (
        <div className="opr-band warn">
          신규 업체를 손으로 등록할 칸이 아직 없어요 — Supabase SQL Editor 에서 SQL 순서표 71번(ops_report_schema.sql 블록 G)을 먼저 실행해 주세요. 실행 전에는 [등록]을 막아 두었어요(ITAS 에서 고르는
          [개별 업체 등록]·[통합 보고서 등록]은 그대로 돼요).
        </div>
      ) : ok.companiesTable !== 'ok' ? (
        <div className="opr-band warn">
          {ok.companiesTable === 'no_table' ? '등록 업체 표가 아직 없어요 — SQL 순서표 55번을 먼저 실행해 주세요.' : '등록 업체를 못 읽어 지금은 저장할 수 없어요 — 잠시 뒤 창을 다시 열어 주세요.'}
        </div>
      ) : ok.worksNames !== 'ok' || ok.truncated ? (
        <div className="opr-band warn">
          임대리스트 거래처명이나 ITAS 업체 목록을 다 읽지 못해 같은 업체가 있는지 확인할 수 없어요 — 잘못 등록하지 않게 잠시 막았어요. 잠시 뒤 창을 다시 열어 주세요.
        </div>
      ) : null}
      <div className="opr-band info">
        {editKey
          ? '담당자·연락처·계약 시작일·비고는 언제든 고칠 수 있어요. 업체명·지점명은 이 업체로 저장된 보고서가 없을 때만 바뀌어요.'
          : 'ITAS 에 접수 이력이 없는 신규 유지보수 고객을 등록해요. 같은 이름의 업체가 이미 있으면 등록하지 않아요. ITAS·임대리스트 원본은 바뀌지 않아요.'}
      </div>
      {loadErr ? <div className="opr-band bad">{loadErr}</div> : null}
      <div className="opr-mc-grid">
        {FIELDS.map((f) => (
          <label key={f.k} className={`opr-field${f.k === 'base' ? ' need' : ''}`}>
            <span>
              {PROFILE_LABEL[f.k]}
              {f.k === 'base' ? <em> (필수)</em> : <small> (선택)</small>}
            </span>
            <input
              className="opr-input"
              id={fieldId(f.k)}
              type={f.type ?? 'text'}
              inputMode={f.mode}
              aria-label={PROFILE_LABEL[f.k]}
              aria-invalid={bad(f.k) || undefined}
              disabled={busy || (!!editKey && !cur)}
              maxLength={f.k === 'since' ? undefined : OPS_PROFILE_MAX[f.k as Exclude<keyof OpsProfileInput, 'since'>]}
              placeholder={f.ph}
              autoComplete="off"
              value={form[f.k]}
              onChange={(e) => put(f.k, e.target.value)}
            />
          </label>
        ))}
        <label className="opr-field w">
          <span>
            {PROFILE_LABEL.note}
            <small> (선택)</small>
          </span>
          <textarea
            className="opr-textarea"
            id={fieldId('note')}
            rows={3}
            aria-label={PROFILE_LABEL.note}
            aria-invalid={bad('note') || undefined}
            disabled={busy || (!!editKey && !cur)}
            maxLength={OPS_PROFILE_MAX.note}
            placeholder="예: 2027년 1월부터 PC 20대 유지보수 계약"
            value={form.note}
            onChange={(e) => put('note', e.target.value)}
          />
        </label>
      </div>
      <p className="opr-mc-name">
        보고서에 보일 업체명: <b>{shown || '—'}</b>
      </p>
      <p className="opr-hint">※ 담당자·연락처는 고객사 쪽 연락 정보예요 — 업체 설정·이 창에서만 보이고, 고객 보고서(PDF)·목록에는 나가지 않아요.</p>
    </div>
  );
  const footer = (
    <>
      {similar ? (
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void submit(true)}>
          그래도 {editKey ? '저장' : '등록'}
        </button>
      ) : null}
      <button type="button" className="btn btn-primary" disabled={busy || (!!editKey && !cur && !loadErr)} onClick={() => void submit(false)}>
        {busy ? '저장 중…' : editKey ? '저장' : '등록'}
      </button>
    </>
  );
  return { body, footer, dirty, note: err ? { kind: 'err', text: err } : null };
}
