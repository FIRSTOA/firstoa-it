'use client';

import { useId, useMemo, useState, type ReactNode } from 'react';
import { changeOpsReportGroup, makeOpsReportGroup } from '@/app/ops-report/actions';
import { OPS_BRANCH_LOG_LABEL, OPS_BRANCH_NAME_MAX, OPS_BRANCHES_MAX, OPS_FLAG_LABEL, type OpsCandidate, type OpsCandidatesResult, type OpsGroupView } from '@/lib/opsReport/types';

/**
 * 업체 등록 창의 [통합 보고서 등록] 탭(2026-12-21 사용자 작업서 "IT 운영 보고서 통합 계약 업체 기능") — 화면 상태와 그리기만, 확인·저장은 서버(query.makeOpsGroup · changeOpsGroup).
 * - 새로: 대표 계약 업체명 + ITAS 업체 목록에서 지점 체크(2곳 이상) + 체크한 지점 중 대표 1곳 → [선택 지점 묶기]. 업체명이 비슷해도 저절로 체크하지 않음.
 * - 기존: 연결된 지점(지점별 AS 접수 건수 — ITAS 전체 기간) 이름 고치기·제외 · 지점 추가 · 대표 계약 업체명 고치기 · 변경 이력 · 통합 풀기 → [변경 저장].
 * - SQL 69(branches 칸) 전에는 목록만 보이고 모두 막힘 — 저장되는 것처럼 보이지 않게.
 * 창 아래 단추가 탭마다 달라 body·footer 를 따로 돌려줌(OpsRegisterDrawer 가 OpsDrawer 에 끼움).
 */

const STATE_LABEL: Record<OpsCandidate['state'], string> = {
  new: '미등록',
  active: '등록됨',
  stopped: '등록 중지',
};
const norm = (s: string): string => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
function when(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + 9 * 3600_000).toISOString();
  return `${d.slice(0, 10)} ${d.slice(11, 16)}`;
}
const flip = (set: ReadonlySet<string>, key: string): Set<string> => {
  const n = new Set(set);
  if (!n.delete(key)) n.add(key);
  return n;
};

export function useGroupForm({ res, by, busy, setBusy, onDone }: { res: OpsCandidatesResult | null; by: string; busy: boolean; setBusy: (v: boolean) => void; onDone: (text: string) => void }): {
  body: ReactNode;
  footer: ReactNode;
} {
  const uid = useId();
  const ok = res?.ok ? res : null;
  const groups: OpsGroupView[] = useMemo(() => ok?.groups ?? [], [ok]);
  const ready = !!ok && ok.companiesTable === 'ok' && ok.worksNames === 'ok' && ok.branchesReady;
  const [target, setTarget] = useState('');
  const group = groups.find((g) => g.key === target) ?? null;
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  // 새 통합 보고서
  const [title, setTitle] = useState('');
  const [titleTouched, setTitleTouched] = useState(false);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [rep, setRep] = useState('');
  // 기존 통합 보고서
  const [eName, setEName] = useState('');
  const [names, setNames] = useState<Record<string, string>>({});
  const [drops, setDrops] = useState<ReadonlySet<string>>(new Set());
  const [adds, setAdds] = useState<ReadonlySet<string>>(new Set());
  const [showLog, setShowLog] = useState(false);
  const [ending, setEnding] = useState(false);

  const rows = useMemo(() => ok?.rows ?? [], [ok]);
  const rowOf = useMemo(() => new Map(rows.map((r) => [r.key, r])), [rows]);
  const visible = useMemo(() => {
    const k = norm(q);
    const base = group ? rows.filter((r) => !r.group) : rows;
    return k ? base.filter((r) => norm(r.name).includes(k) || r.names.some((n) => norm(n).includes(k))) : base;
  }, [rows, q, group]);

  const choose = (key: string) => {
    const g = groups.find((x) => x.key === key);
    setTarget(key);
    setErr('');
    setQ('');
    setDrops(new Set());
    setAdds(new Set());
    setShowLog(false);
    setEnding(false);
    setEName(g?.name ?? '');
    setNames(g ? Object.fromEntries(g.branches.map((b) => [b.key, b.name])) : {});
  };

  const onCheck = (key: string) => {
    const next = flip(checked, key);
    setChecked(next);
    let r = rep;
    if (!next.has(r)) r = '';
    if (!r && next.size) r = [...next][0];
    if (r !== rep) {
      setRep(r);
      if (!titleTouched) setTitle(r ? (rowOf.get(r)?.name ?? '') : '');
    }
  };
  const onRep = (key: string) => {
    setRep(key);
    if (!titleTouched) setTitle(rowOf.get(key)?.name ?? '');
  };

  const sumOf = (keys: Iterable<string>) => [...keys].reduce((n, k) => n + (rowOf.get(k)?.received ?? 0), 0);
  const kept = group ? group.branches.filter((b) => !drops.has(b.key)) : [];
  const total = group ? kept.reduce((n, b) => n + b.received, 0) + sumOf(adds) : sumOf(checked);
  const count = group ? kept.length + adds.size : checked.size;
  const renamed = group ? group.branches.filter((b) => (names[b.key] ?? b.name).trim() !== b.name).length : 0;
  const changed = !!group && (ending || drops.size > 0 || adds.size > 0 || renamed > 0 || eName.trim() !== group.name);

  const run = async (fn: () => Promise<{ ok: true; text: string } | { ok: false; error: string }>) => {
    setBusy(true);
    setErr('');
    try {
      const r = await fn();
      if (!r.ok) {
        setErr(r.error);
        return;
      }
      onDone(r.text);
    } catch {
      setErr('서버에 닿지 못했어요 — 창을 닫았다가 다시 열어 저장됐는지 확인해 주세요');
    } finally {
      setBusy(false);
    }
  };
  const onMake = () =>
    run(() =>
      makeOpsReportGroup({
        name: title,
        rep,
        branches: [...checked].map((key) => ({ key, name: '' })),
        by,
      }),
    );
  const onChange = () => {
    if (!group) return;
    const repB = group.branches.find((b) => b.key === group.key);
    const list = ending
      ? [
          {
            key: group.key,
            name: (names[group.key] ?? repB?.name ?? '').trim(),
          },
        ]
      : [
          ...kept.map((b) => ({
            key: b.key,
            name: (names[b.key] ?? b.name).trim(),
          })),
          ...[...adds].map((key) => ({ key, name: '' })),
        ];
    return run(() =>
      changeOpsReportGroup({
        key: group.key,
        rev: group.rev,
        name: eName,
        branches: list,
        by,
      }),
    );
  };

  const head = (mode: 'new' | 'add') => (
    <div className="opr-cand grp head" aria-hidden="true">
      <span />
      <span>업체명(ITAS)</span>
      <span className="n">AS 접수</span>
      <span>{mode === 'new' ? '대표' : ''}</span>
      <span>등록 여부</span>
    </div>
  );
  const candRow = (r: OpsCandidate, i: number, mode: 'new' | 'add') => {
    const taken = !!r.group;
    const can = ready && !busy && !taken && r.flag !== 'no_name';
    const on = mode === 'new' ? checked.has(r.key) : adds.has(r.key);
    const id = `${uid}-${mode}-${i}`;
    return (
      <div key={r.key} className={`opr-cand grp${can ? '' : ' off'}${on ? ' on' : ''}`}>
        <input id={id} type="checkbox" checked={on} disabled={!can} onChange={() => (mode === 'new' ? onCheck(r.key) : setAdds((s) => flip(s, r.key)))} />
        <label className="nm" htmlFor={id}>
          <b>{r.name}</b>
          {r.names.length > 1 ? <small title={r.names.join('\n')}>ITAS 에 적힌 이름: {r.names.join(' · ')}</small> : null}
          {taken ? (
            <small className="warn">
              통합 「{r.group!.name}」에 묶여 있어요
              {r.group!.rep ? '(대표)' : ''}
            </small>
          ) : null}
          {!taken && r.state === 'active' ? <small>따로 등록된 업체 — 묶여 있는 동안은 통합 보고서가 대신 만들어져요</small> : null}
          {r.flag ? <small className="warn">{OPS_FLAG_LABEL[r.flag]}</small> : null}
        </label>
        <span className="n">{r.received}건</span>
        {mode === 'new' ? (
          <label className="rep">
            <input type="radio" name={`${uid}-rep`} checked={rep === r.key} disabled={!on || !can} onChange={() => onRep(r.key)} aria-label={`${r.name} 대표 계약 업체로`} />
            대표
          </label>
        ) : (
          <span />
        )}
        <span className={`opr-pill reg-${taken ? 'group' : r.state}`}>{taken ? '통합' : STATE_LABEL[r.state]}</span>
      </div>
    );
  };
  const list = (mode: 'new' | 'add') => (
    <div className="opr-cand-list">
      {head(mode)}
      {visible.length ? visible.map((r, i) => candRow(r, i, mode)) : <p className="opr-dw-wait">{q ? '찾는 업체가 없어요' : '고를 수 있는 업체가 없어요'}</p>}
    </div>
  );
  const search = <input className="opr-input" type="search" aria-label="업체 검색" placeholder="업체명 검색 — 지점을 직접 체크해요" value={q} onChange={(e) => setQ(e.target.value)} />;

  const body = (
    <>
      {err ? (
        <div className="opr-msg err" role="alert">
          {err}
        </div>
      ) : null}
      {ok && !ok.branchesReady ? (
        <div className="opr-band warn">
          통합 보고서를 저장할 칸이 아직 없어요 — Supabase SQL Editor 에서 SQL 순서표 69번을 실행하면 켜져요. 지금은 지점별 AS 접수 건수만 볼 수 있고 묶기·저장은 막아 두었어요.
        </div>
      ) : null}
      {ok && ok.worksNames === 'error' ? (
        <div className="opr-band warn">임대리스트 거래처명을 못 읽어 지점을 정확히 가를 수 없어요 — 잘못 묶지 않게 잠시 막았어요. 잠시 뒤 창을 다시 열어 주세요.</div>
      ) : null}

      <div className="opr-grp-top">
        <label>
          통합 보고서
          <select className="opr-select" value={target} disabled={busy} onChange={(e) => choose(e.target.value)}>
            <option value="">새 통합 보고서 만들기</option>
            {groups.map((g) => (
              <option key={g.key} value={g.key}>
                {g.name} (지점 {g.branches.length}곳{g.active ? '' : ' · 등록 중지'})
              </option>
            ))}
          </select>
        </label>
        <label>
          대표 계약 업체명
          {group ? (
            <input className="opr-input" maxLength={OPS_BRANCH_NAME_MAX} disabled={!ready || busy || ending} value={eName} onChange={(e) => setEName(e.target.value)} placeholder="예: OO상사" />
          ) : (
            <input
              className="opr-input"
              maxLength={OPS_BRANCH_NAME_MAX}
              disabled={!ready || busy}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setTitleTouched(true);
              }}
              placeholder="예: OO상사 — 보고서 고객사 이름으로 나가요"
            />
          )}
        </label>
        <p className="opr-hint">
          계약 주체 1곳 기준으로 월간 보고서를 1개 만들어요. 담당자가 체크한 지점만 묶어요 — 업체명이 비슷해도 저절로 묶지 않아요. ITAS·FIRSTOA CS·임대리스트의 원본 업체명은 바뀌지 않아요.
        </p>
      </div>

      {group ? (
        <>
          <h3 className="opr-dw-sec">
            연결된 지점 <small>AS 접수 = ITAS 전체 기간 · 대표는 뺄 수 없어요</small>
          </h3>
          <div className="opr-br-list">
            {group.branches.map((b) => {
              const drop = drops.has(b.key) || (ending && b.key !== group.key);
              const isRep = b.key === group.key;
              return (
                <div key={b.key} className={`opr-br${drop ? ' drop' : ''}`}>
                  <input
                    className="opr-input"
                    aria-label={`${b.name} 지점 이름`}
                    maxLength={OPS_BRANCH_NAME_MAX}
                    disabled={!ready || busy || drop || ending}
                    value={names[b.key] ?? b.name}
                    onChange={(e) => setNames((n) => ({ ...n, [b.key]: e.target.value }))}
                  />
                  <span className="n">{b.received}건</span>
                  {isRep ? (
                    <span className="tag">대표</span>
                  ) : (
                    <button type="button" className="btn btn-ghost" disabled={!ready || busy || ending} onClick={() => setDrops((s) => flip(s, b.key))}>
                      {drops.has(b.key) ? '되돌리기' : '제외'}
                    </button>
                  )}
                  <small>
                    {b.names.length ? `ITAS 이름: ${b.names.join(' · ')} · ` : ''}
                    {b.lastDate ? `마지막 접수 ${b.lastDate} · ` : ''}묶은 때 {when(b.at) || '—'} {b.by}
                    {!isRep && b.reg !== 'new' ? ` · 따로 등록된 업체(${b.reg === 'active' ? '등록됨' : '등록 중지'} — 묶여 있는 동안 쉼)` : ''}
                  </small>
                </div>
              );
            })}
          </div>
          {!ending ? (
            <>
              <h3 className="opr-dw-sec">
                지점 추가 <small>다른 통합 보고서에 묶인 업체는 안 보여요</small>
              </h3>
              <div className="opr-cand-tools">{search}</div>
              {list('add')}
            </>
          ) : (
            <div className="opr-band warn">
              통합을 풀면 묶었던 지점이 다시 따로 보여요(따로 등록한 지점만 월간 보고서가 따로 만들어져요). 확정 전 보고서는 대표 업체 접수만으로 다시 취합되고, 확정한 보고서는 그대로예요. 변경 이력은
              남아요.
            </div>
          )}
          <div className="opr-grp-more">
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setShowLog((v) => !v)} aria-expanded={showLog}>
              변경 이력 {group.log.length ? `${group.log.length}건` : ''}
            </button>
            <button type="button" className={`btn ${ending ? 'btn-primary' : 'btn-ghost'}`} disabled={!ready || busy} onClick={() => setEnding((v) => !v)}>
              {ending ? '통합 풀기 취소' : '통합 풀기'}
            </button>
          </div>
          {showLog ? (
            group.log.length ? (
              <ul className="opr-grp-log">
                {group.log.map((x, i) => (
                  <li key={i}>
                    <b>{OPS_BRANCH_LOG_LABEL[x.act]}</b>
                    {x.act === 'rename' || x.act === 'title' ? `${x.from ?? ''} → ${x.to ?? x.name}` : x.name}
                    <small>
                      {when(x.at)} · {x.by || '—'}
                    </small>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="opr-dw-wait">변경 이력이 없어요</p>
            )
          ) : null}
        </>
      ) : (
        <>
          <div className="opr-cand-tools">
            {search}
            <button type="button" className="btn btn-ghost" disabled={busy || !checked.size} onClick={() => (setChecked(new Set()), setRep(''))}>
              선택 해제
            </button>
          </div>
          {list('new')}
        </>
      )}
    </>
  );

  const sum = (
    <span className="opr-cand-count opr-grp-sum" role="status">
      {group ? '묶일 지점' : '선택 지점'} <b>{count}</b>곳 · AS 접수 합계 <b>{total}</b>건{!group && rep ? ` · 대표 ${rowOf.get(rep)?.name ?? ''}` : ''}
    </span>
  );
  const footer = group ? (
    <>
      {sum}
      <button type="button" className="btn btn-primary" disabled={busy || !ready || !changed || !eName.trim() || count > OPS_BRANCHES_MAX} onClick={() => void onChange()}>
        {busy ? '저장 중…' : ending ? '통합 풀기 저장' : '변경 저장'}
      </button>
    </>
  ) : (
    <>
      {sum}
      <button
        type="button"
        className="btn btn-primary"
        disabled={busy || !ready || checked.size < 2 || checked.size > OPS_BRANCHES_MAX || !rep || !checked.has(rep) || !title.trim()}
        onClick={() => void onMake()}
        title={checked.size < 2 ? '지점을 2곳 이상 체크해 주세요' : !title.trim() ? '대표 계약 업체명을 적어 주세요' : ''}
      >
        {busy ? '묶는 중…' : '선택 지점 묶기'}
      </button>
    </>
  );
  return { body, footer };
}
