'use client';

import { useEffect, useMemo, useState } from 'react';
import { getOpsCandidates, registerOpsCompanyList } from '@/app/ops-report/actions';
import { OPS_FLAG_LABEL, type OpsCandidate, type OpsCandidatesResult } from '@/lib/opsReport/types';
import OpsDrawer, { NameField } from './OpsDrawer';
import { useGroupForm } from './OpsGroupForm';
import { useManualForm } from './OpsManualCompanyForm';

/**
 * 업체 등록 창 — ITAS 에 접수 이력이 있는 업체(전체 기간, 읽기만)에서 골라 보고서 관리 대상으로 등록. 업체명을 직접 치지 않음.
 * - 같은 업체는 한 줄(보고서와 같은 묶기). 이름이 불확실한 업체는 '확인 필요' 구역에 따로 — [전체 선택]에 안 들어감.
 * - [전체 선택] = 지금 검색 결과에 보이는 **미등록** 업체만. 검색을 바꿔도 고른 것은 남음(밖에 있는 수를 같이 보임).
 * - 등록을 중지한 업체는 골라서 다시 사용(설정·지난 보고서 그대로).
 * - 위 탭 [개별 업체 등록] · [통합 보고서 등록](2026-12-21 — 여러 지점을 대표 계약 업체 하나로, OpsGroupForm). 통합 보고서에 묶인 업체는 개별 탭에서 못 고름.
 * - [+ 신규 업체 수동 등록](2026-12-24 — ITAS 접수 이력이 없는 신규 유지보수 고객, OpsManualCompanyForm · SQL 71). 손으로 등록한 업체는 목록에 '수동 등록'과 [수정].
 */

const STATE_LABEL: Record<OpsCandidate['state'], string> = { new: '미등록', active: '등록됨', stopped: '등록 중지' };

const norm = (s: string): string => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const canPick = (r: OpsCandidate): boolean => r.state !== 'active' && r.flag !== 'no_name' && !r.group;

export default function OpsRegisterDrawer({ by, onBy, onClose, onDone }: { by: string; onBy: (v: string) => void; onClose: () => void; onDone: (text: string) => void }) {
  const [res, setRes] = useState<OpsCandidatesResult | null>(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [mode, setMode] = useState<'one' | 'group' | 'manual'>('one');
  /** 수동 등록 창에서 고칠 업체(없으면 새로 등록) */
  const [editKey, setEditKey] = useState<string | null>(null);
  const grp = useGroupForm({ res, by, busy, setBusy, onDone });
  const man = useManualForm({ res, editKey, by, busy, setBusy, onDone });
  const openManual = (key: string | null) => {
    if (mode === 'manual' && man.dirty && !window.confirm('적던 내용을 버릴까요?')) return;
    setEditKey(key);
    setMode('manual');
  };
  const close = () => {
    if (mode === 'manual' && man.dirty && !window.confirm('적던 내용을 저장하지 않고 닫을까요?')) return;
    onClose();
  };

  useEffect(() => {
    let alive = true;
    getOpsCandidates().then(
      (r) => alive && setRes(r),
      () => alive && setRes({ ok: false, code: 'db_error', error: '서버에 닿지 못했어요 — 창을 닫았다가 다시 열어 주세요' }),
    );
    return () => {
      alive = false;
    };
  }, []);

  const rows = useMemo(() => (res?.ok ? res.rows : []), [res]);
  const visible = useMemo(() => {
    const k = norm(q);
    return k ? rows.filter((r) => norm(r.name).includes(k) || r.names.some((n) => norm(n).includes(k))) : rows;
  }, [rows, q]);
  const sure = visible.filter((r) => r.flag === '');
  const unsure = visible.filter((r) => r.flag !== '');
  const fresh = sure.filter((r) => r.state === 'new');
  const outside = [...picked].filter((k) => !visible.some((r) => r.key === k)).length;

  const ready = !!res?.ok && res.companiesTable === 'ok' && res.worksNames === 'ok';

  const toggle = (key: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (!n.delete(key)) n.add(key);
      return n;
    });

  const onRegister = async () => {
    setBusy(true);
    setErr('');
    try {
      const r = await registerOpsCompanyList({ keys: [...picked], by });
      if (!r.ok) {
        setErr(r.error);
        return;
      }
      const bits = [r.added ? `새로 등록 ${r.added}곳` : '', r.resumed ? `다시 사용 ${r.resumed}곳` : '', r.already ? `이미 등록됨 ${r.already}곳` : '', r.skipped ? `목록에 없어 뺌 ${r.skipped}곳` : ''].filter(Boolean);
      onDone(`업체 등록: ${bits.join(' · ') || '바뀐 것 없음'} — 담당자·발송 방법은 목록의 [설정]에서 적어요`);
    } catch {
      setErr('서버에 닿지 못했어요 — 목록을 다시 열어 등록됐는지 확인해 주세요');
    } finally {
      setBusy(false);
    }
  };

  const row = (r: OpsCandidate) => (
    <label key={r.key} className={`opr-cand ${r.state}${canPick(r) ? '' : ' off'}`}>
      <input type="checkbox" checked={picked.has(r.key)} disabled={!canPick(r) || !ready || busy} onChange={() => toggle(r.key)} aria-label={`${r.name} 고르기`} />
      <span className="nm">
        <b>{r.name}</b>
        {r.names.length > 1 ? <small title={r.names.join('\n')}>ITAS 에 적힌 이름: {r.names.join(' · ')}</small> : null}
        {r.similar.length ? <small className="warn">확인: 비슷한 이름이 따로 있어요 — {r.similar.join(' · ')}</small> : null}
        {r.flag ? <small className="warn">{OPS_FLAG_LABEL[r.flag]}</small> : null}
        {r.group ? <small className="warn">통합 「{r.group.name}」{r.group.rep ? '의 대표' : '에 묶인 지점'} — [통합 보고서 등록]에서 관리해요</small> : null}
        {r.manual ? (
          <small className="opr-mc-tag">
            수동 등록 ·{' '}
            <button type="button" className="opr-mini" disabled={busy} onClick={(e) => (e.preventDefault(), openManual(r.key))} aria-label={`${r.name} 업체 정보 수정`}>
              수정
            </button>
          </small>
        ) : null}
      </span>
      <span className="n">{r.received}건</span>
      <span className={`opr-pill reg-${r.state}`}>{STATE_LABEL[r.state]}</span>
    </label>
  );
  const head = (
    <div className="opr-cand head" aria-hidden="true">
      <span />
      <span>업체명</span>
      <span className="n">AS 접수</span>
      <span>등록 여부</span>
    </div>
  );

  return (
    <OpsDrawer
      title="업체 등록"
      sub={
        mode === 'one'
          ? 'ITAS 접수 이력이 있는 업체에서 골라요. ITAS 데이터는 바뀌지 않아요.'
          : mode === 'group'
            ? '여러 지점을 대표 계약 업체 하나로 묶어 월간 보고서를 1개만 만들어요. ITAS 데이터는 바뀌지 않아요.'
            : editKey
              ? '손으로 등록한 업체의 정보를 고쳐요.'
              : 'ITAS 에 접수 이력이 없는 신규 유지보수 고객을 직접 적어 등록해요.'
      }
      busy={busy}
      onClose={close}
      note={mode === 'manual' ? man.note : null}
      footer={
        <>
          <NameField by={by} onBy={onBy} />
          <span className="opr-dw-btns">
            {mode === 'one' ? (
              <button type="button" className="btn btn-primary" disabled={busy || !ready || !picked.size} onClick={() => void onRegister()}>
                {busy ? '등록 중…' : '선택 업체 등록'}
              </button>
            ) : mode === 'group' ? (
              grp.footer
            ) : (
              man.footer
            )}
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={close}>
              취소
            </button>
          </span>
        </>
      }
    >
      <div className="opr-ln-tabs opr-reg-tabs" role="tablist" aria-label="등록 방식">
        <button type="button" role="tab" aria-selected={mode === 'one'} disabled={busy} onClick={() => setMode('one')}>
          개별 업체 등록
        </button>
        <button type="button" role="tab" aria-selected={mode === 'group'} disabled={busy} onClick={() => setMode('group')}>
          통합 보고서 등록
          {res?.ok && res.groups.length ? <em>{res.groups.length}</em> : null}
        </button>
        <button type="button" role="tab" aria-selected={mode === 'manual'} className="opr-reg-manual" disabled={busy} onClick={() => openManual(null)}>
          + 신규 업체 수동 등록
        </button>
      </div>
      {mode === 'manual' ? (
        <>
          {res && !res.ok ? <div className="opr-band bad">{res.error}</div> : null}
          {!res ? <p className="opr-dw-wait">업체 목록을 읽는 중…</p> : null}
          {editKey ? (
            <button type="button" className="opr-mini opr-mc-new" disabled={busy} onClick={() => openManual(null)}>
              새 업체 등록으로
            </button>
          ) : null}
          {man.body}
        </>
      ) : mode === 'group' ? (
        <>
          {res && !res.ok ? <div className="opr-band bad">{res.error}</div> : null}
          {res?.ok && res.companiesTable !== 'ok' ? <div className="opr-band warn">{res.companiesTable === 'no_table' ? '등록 업체 표가 아직 없어요 — SQL 순서표 55번을 먼저 실행해 주세요.' : '등록 업체를 못 읽어 지금은 저장할 수 없어요 — 잠시 뒤 창을 다시 열어 주세요.'}</div> : null}
          {!res ? <p className="opr-dw-wait">ITAS 업체 목록을 읽는 중…</p> : res.ok ? grp.body : null}
        </>
      ) : (
      <>
      <div className="opr-cand-tools">
        <input className="opr-input" type="search" aria-label="업체 검색" placeholder="업체명 검색" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="btn btn-ghost" disabled={!ready || busy || !fresh.length} onClick={() => setPicked((p) => new Set([...p, ...fresh.map((r) => r.key)]))} title="지금 보이는 미등록 업체만 골라요">
          전체 선택
        </button>
        <button type="button" className="btn btn-ghost" disabled={busy || !picked.size} onClick={() => setPicked(new Set())}>
          선택 해제
        </button>
        <span className="opr-cand-count" role="status">
          선택 <b>{picked.size}</b>곳{outside ? ` (검색 밖 ${outside}곳)` : ''}
        </span>
      </div>

      {err ? (
        <div className="opr-msg err" role="alert">
          {err}
        </div>
      ) : null}
      {res && !res.ok ? <div className="opr-band bad">{res.error}</div> : null}
      {res?.ok && res.companiesTable === 'no_table' ? (
        <div className="opr-band warn">
          지금은 업체 목록만 볼 수 있고 등록은 안 돼요 — Supabase SQL Editor 에서 SQL 순서표 {res.reportsTable === 'no_table' ? '49번과 55번을 차례로' : '55번을'} 실행하면 켜져요.
        </div>
      ) : null}
      {res?.ok && res.companiesTable === 'error' ? <div className="opr-band bad">등록 업체를 못 읽어 지금은 등록할 수 없어요 — 잠시 뒤 창을 다시 열어 주세요.</div> : null}
      {res?.ok && res.worksNames === 'error' ? <div className="opr-band warn">임대리스트 거래처명을 못 읽어 같은 업체가 여러 줄일 수 있어요 — 잘못 등록하지 않게 등록을 잠시 막았어요. 잠시 뒤 창을 다시 열어 주세요.</div> : null}
      {res?.ok && res.truncated ? <div className="opr-band warn">접수가 너무 많아 앞부분만 읽었어요 — 목록에 빠진 업체가 있을 수 있어요.</div> : null}

      {!res ? (
        <p className="opr-dw-wait">ITAS 업체 목록을 읽는 중…</p>
      ) : res.ok ? (
        <>
          <div className="opr-cand-list">
            {head}
            {sure.length ? sure.map(row) : <p className="opr-dw-wait">{q ? '찾는 업체가 없어요' : '접수 이력이 있는 업체가 없어요'}</p>}
          </div>
          {unsure.length ? (
            <>
              <h3 className="opr-dw-sec">
                확인 필요 <small>이름만으로 어느 업체인지 알기 어려워 합치지 않았어요 — [전체 선택]에 안 들어가요</small>
              </h3>
              <div className="opr-cand-list">{unsure.map(row)}</div>
            </>
          ) : null}
        </>
      ) : null}
      </>
      )}
    </OpsDrawer>
  );
}