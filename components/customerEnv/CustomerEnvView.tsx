'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getCustomerEnv, saveCustomerEnvArea } from '@/app/customer-env/actions';
import { autoContentOf, autoStatusOf, isChecked, isCompanyKey } from '@/lib/customerEnv/rules';
import { nameCore } from '@/lib/opsReport/company';
import { periodPresets } from '@/lib/opsReport/period';
import {
  CE_AREAS,
  CE_AREA_KEYS,
  CE_NAME_MAX,
  ceAreaLabel,
  type CeAreaKey,
  type CeAreaRecord,
  type CeCompanies,
  type CeCompany,
  type CeContract,
  type CePhotoUploadResult,
  type CeTableState,
} from '@/lib/customerEnv/types';
import AreaPanel, { StatusPill } from './AreaPanel';
import CeIcon from './CeIcon';
import CompanyPicker from './CompanyPicker';
import './customerEnv.css';
import { draftOf, draftsOf, isDirty, toInput, type AreaDraft, type Base, type Drafts } from './draft';

/**
 * 고객 환경 파악(/customer-env?c=<업체 열쇠>) — 업체 고르기 → 관리영역 표(확인 내용·상태) → 영역 상세 점검(질문·장비·사진) → 저장.
 * 사진은 [저장]을 누를 때 한 장씩 올림. 저장은 영역마다 따로(위 [저장] = 고친 영역 전부).
 */

const BY_KEY = 'it_customer_env_by';
/** customerEnv.css 의 '좁은 화면'과 같은 폭 — 상세가 화면 전체를 덮음 */
const NARROW = '(max-width: 1100px)';

type Loaded = { table: CeTableState; contracts: CeContract[]; contractsState: 'ok' | 'none' | 'error' };
type Msg = { kind: 'ok' | 'err'; text: string; conflict?: { area: CeAreaKey; latest: CeAreaRecord } };

async function uploadPhoto(companyKey: string, area: CeAreaKey, base64: string): Promise<CePhotoUploadResult> {
  try {
    const res = await fetch('/api/customer-env/photo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ companyKey, area, base64 }) });
    const r = (await res.json()) as CePhotoUploadResult;
    return r?.ok || r?.error ? r : { ok: false, code: 'error', error: '사진을 못 올렸어요' };
  } catch {
    return { ok: false, code: 'network', error: '서버에 닿지 못해 사진을 못 올렸어요' };
  }
}

export default function CustomerEnvView({ companies, initialCompany, initialName, today }: { companies: CeCompanies; initialCompany: string; initialName: string; today: string }) {
  const [company, setCompany] = useState<CeCompany | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [base, setBase] = useState<Base>({});
  const [drafts, setDrafts] = useState<Drafts | null>(null);
  const [open, setOpen] = useState<CeAreaKey | null>(null);
  const [busy, setBusy] = useState<'' | 'load' | 'save'>('');
  const [msg, setMsg] = useState<Msg | null>(null);
  const [by, setBy] = useState('');
  const [askName, setAskName] = useState(false);
  const loadNo = useRef(0);

  useEffect(() => {
    try {
      setBy(window.localStorage.getItem(BY_KEY) ?? '');
    } catch {
      /* 무시 */
    }
  }, []);
  const rememberBy = (v: string) => {
    setBy(v);
    try {
      window.localStorage.setItem(BY_KEY, v);
    } catch {
      /* 무시 */
    }
  };

  const dirtyAreas = useMemo(() => (drafts ? CE_AREA_KEYS.filter((k) => isDirty(drafts[k], base[k])) : []), [drafts, base]);
  const anyDirty = dirtyAreas.length > 0;

  const load = useCallback(async (c: CeCompany) => {
    const no = (loadNo.current += 1);
    setCompany(c);
    setLoaded(null);
    setDrafts(null);
    setBase({});
    setOpen(null);
    setMsg(null);
    setBusy('load');
    // 목록에 없는 업체는 이름도 주소에 남겨야 새로 고쳐도 이름이 그대로
    const listed = companies.list.some((x) => x.key === c.key);
    window.history.replaceState(null, '', `/customer-env?${new URLSearchParams({ c: c.key, ...(listed ? {} : { n: c.name }) }).toString()}`);
    try {
      const r = await getCustomerEnv({ companyKey: c.key, companyName: c.name });
      if (no !== loadNo.current) return;
      if (!r.ok) {
        setMsg({ kind: 'err', text: r.error });
        return;
      }
      const b: Base = Object.fromEntries(r.areas.map((a) => [a.area, a]));
      setBase(b);
      setDrafts(draftsOf(b));
      setLoaded({ table: r.table, contracts: r.contracts, contractsState: r.contractsState });
      // PC 는 첫 영역을 바로 열어 둠, 핸드폰은 표부터
      if (!window.matchMedia(NARROW).matches) setOpen('pc');
    } catch {
      if (no === loadNo.current) setMsg({ kind: 'err', text: '서버에 닿지 못했어요 — 업체를 다시 골라 주세요' });
    } finally {
      if (no === loadNo.current) setBusy('');
    }
  }, [companies]);

  // 주소에 업체가 있으면(새로 고침) 그 업체를 다시 엶
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !initialCompany) return;
    started.current = true;
    const c = companies.list.find((x) => x.key === initialCompany);
    if (c) void load(c);
    else if (isCompanyKey(initialCompany)) void load({ key: initialCompany, name: nameCore(initialName) === initialCompany ? initialName : initialCompany, pc: null, checked: null, updatedAt: '' });
  }, [companies, initialCompany, initialName, load]);

  // 저장 안 한 내용이 있을 때 화면을 떠나면 물어봄(새로 고침·닫기 + 메뉴 누르기)
  useEffect(() => {
    if (!anyDirty) return;
    const leave = (e: BeforeUnloadEvent) => e.preventDefault();
    const click = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]');
      if (!a || a.getAttribute('target') === '_blank' || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (window.confirm('저장하지 않은 내용이 있어요. 저장하지 않고 나갈까요?')) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('beforeunload', leave);
    document.addEventListener('click', click, true);
    return () => {
      window.removeEventListener('beforeunload', leave);
      document.removeEventListener('click', click, true);
    };
  }, [anyDirty]);

  // 핸드폰에선 상세가 화면 전체를 덮음 — 뒤 화면이 같이 움직이지 않게
  useEffect(() => {
    if (!open || !window.matchMedia(NARROW).matches) return;
    const was = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = was;
    };
  }, [open]);

  const changeArea = (area: CeAreaKey, fn: (d: AreaDraft) => AreaDraft) => {
    setMsg((m) => (m?.kind === 'ok' ? null : m));
    setDrafts((all) => (all ? { ...all, [area]: fn(all[area]) } : all));
  };

  const pickCompany = (c: CeCompany) => {
    if (c.key === company?.key && loaded) return;
    if (anyDirty && !window.confirm('저장하지 않은 내용이 있어요. 저장하지 않고 다른 업체로 바꿀까요?')) return;
    void load(c);
  };

  const cancel = (area: CeAreaKey) => {
    if (dirtyAreas.includes(area)) {
      if (!window.confirm(`${ceAreaLabel(area)}에서 바꾼 내용을 버릴까요?`)) return;
      setDrafts((all) => (all ? { ...all, [area]: draftOf(base[area]) } : all));
    }
    setMsg(null);
    setOpen(null);
  };

  const save = async (areas: readonly CeAreaKey[], closeAfter: boolean) => {
    if (!company || !drafts || !areas.length) return;
    if (!by.trim()) {
      setMsg(null);
      setAskName(true);
      return;
    }
    setAskName(false);
    setBusy('save');
    setMsg(null);
    const done: string[] = [];
    const warns: string[] = [];
    const stop = (area: CeAreaKey, text: string, latest?: CeAreaRecord) => {
      setOpen(area);
      setMsg({ kind: 'err', text: `${done.length ? `${done.join('·')}은(는) 저장했어요. ` : ''}${ceAreaLabel(area)}: ${text}`, ...(latest ? { conflict: { area, latest } } : {}) });
    };
    try {
      for (const area of areas) {
        let d = drafts[area];
        // 답은 있는데 점검자를 비웠으면 쓰는 분으로
        if (!d.checker.trim() && Object.keys(d.answers).length) d = { ...d, checker: by.trim() };
        // ① 새 사진 먼저 — 올린 것은 바로 경로를 적어 둬 다시 저장해도 두 번 올리지 않음
        for (const dev of d.devices) {
          for (const p of dev.photos) {
            if (p.path) continue;
            const up = await uploadPhoto(company.key, area, p.base64);
            if (!up.ok) return stop(area, up.error);
            const put = (x: AreaDraft): AreaDraft => ({
              ...x,
              devices: x.devices.map((y) => (y.id === dev.id ? { ...y, photos: y.photos.map((z) => (z.id === p.id ? { ...z, path: up.path } : z)) } : y)),
            });
            d = put(d);
            setDrafts((all) => (all ? { ...all, [area]: put(all[area]) } : all));
          }
        }
        // ② 영역 저장
        const r = await saveCustomerEnvArea({ companyKey: company.key, companyName: company.name, area, rev: base[area]?.rev ?? 0, data: toInput(d), by });
        if (!r.ok) return stop(area, r.error, r.latest);
        setBase((b) => ({ ...b, [area]: r.record }));
        setDrafts((all) => (all ? { ...all, [area]: draftOf(r.record) } : all));
        done.push(ceAreaLabel(area));
        if (r.warn) warns.push(r.warn);
      }
      setMsg(warns.length ? { kind: 'err', text: warns.join(' · ') } : { kind: 'ok', text: `저장했어요 — ${done.join(', ')}` });
      if (closeAfter && window.matchMedia(NARROW).matches) setOpen(null);
    } catch {
      setMsg({ kind: 'err', text: '서버에 닿지 못했어요 — 적은 내용은 화면에 그대로 있어요. 잠시 뒤 다시 저장해 주세요' });
    } finally {
      setBusy('');
    }
  };

  const tableReady = companies.table === 'ok' && (!loaded || loaded.table === 'ok');
  const rows = CE_AREAS.map(({ key, label }) => {
    const d = drafts?.[key];
    const status = d ? (d.override?.status ?? autoStatusOf(key, d.answers)) : 'none';
    return {
      key,
      label,
      status,
      checked: d ? isChecked(key, d.answers, status) : false,
      content: d ? d.content.trim() || autoContentOf(key, d.answers) : '',
      dirty: dirtyAreas.includes(key),
    };
  });
  const checkedCount = rows.filter((r) => r.checked).length;

  // 이름 없이 저장을 누르면 그 자리에서 물어봄(핸드폰 상세 화면에선 위 이름 칸이 안 보여서)
  const message = askName ? (
    <label className="ce-msg err ce-ask">
      쓰는 분 이름을 적고 다시 저장해 주세요(누가 고쳤는지 남겨요)
      <input className="ce-input" autoFocus maxLength={CE_NAME_MAX} placeholder="이름" value={by} onChange={(e) => rememberBy(e.target.value)} />
    </label>
  ) : msg ? (
    <div className={`ce-msg ${msg.kind}`} role={msg.kind === 'err' ? 'alert' : 'status'}>
      {msg.text}
      {msg.conflict ? (
        <button
          type="button"
          className="ce-btn small"
          onClick={() => {
            const c = msg.conflict;
            if (!c || !window.confirm('최신 내용을 불러올까요? 이 영역에 내가 적은 것은 지워져요.')) return;
            setBase((b) => ({ ...b, [c.area]: c.latest }));
            setDrafts((all) => (all ? { ...all, [c.area]: draftOf(c.latest) } : all));
            setMsg(null);
          }}
        >
          최신 내용 불러오기
        </button>
      ) : null}
    </div>
  ) : null;

  return (
    <div className="ce-page">
      <div className="ce-bar">
        <span className="ce-bar-label">업체 선택</span>
        <CompanyPicker list={companies.list} value={company} disabled={busy === 'save'} onPick={pickCompany} />
        <button type="button" className="ce-btn primary" disabled={busy !== '' || !anyDirty || !tableReady} onClick={() => void save(dirtyAreas, false)}>
          <CeIcon name="save" size={18} />
          {busy === 'save' ? '저장 중…' : '저장'}
        </button>
        <label className="ce-by">
          쓰는 분
          <input className="ce-input" maxLength={CE_NAME_MAX} placeholder="이름" value={by} onChange={(e) => rememberBy(e.target.value)} />
        </label>
        {company ? (
          <Link
            className="ce-btn"
            href={`/ops-report/view?${new URLSearchParams({ c: company.key, p: periodPresets(today).lastMonth }).toString()}`}
            title="저장한 점검 내용이 지난달 IT 운영 보고서의 관리영역 상태에 들어가요"
          >
            IT 운영 보고서
          </Link>
        ) : null}
      </div>

      {companies.table === 'no_table' || loaded?.table === 'no_table' ? (
        <div className="ce-band warn">점검 표가 아직 없어요 — SQL 순서표 52번을 실행하면 저장할 수 있어요. 지금은 화면에서 써 보기만 돼요.</div>
      ) : null}
      {companies.table === 'error' ? <div className="ce-band bad">저장된 업체 목록을 못 읽었어요 — 화면을 새로 고쳐 주세요.</div> : null}
      {companies.works === 'error' ? <div className="ce-band warn">임대리스트(works)를 못 읽어 업체 목록과 PC 대수가 비어 있을 수 있어요 — 잠시 뒤 새로 고치거나, 업체명을 직접 적어 주세요.</div> : null}

      <div className="ce-stats">
        <div className="ce-stat">
          <CeIcon name="pc" size={30} />
          <span>PC·노트북</span>
          {company && company.pc !== null ? <b>{company.pc}대</b> : <em>{company ? '확인 못함' : '—'}</em>}
        </div>
        <div className="ce-stat">
          <CeIcon name="check" size={28} />
          <span>점검</span>
          {drafts ? (
            <b>
              {checkedCount}/{CE_AREAS.length}
            </b>
          ) : (
            <em>—</em>
          )}
        </div>
      </div>

      {open ? null : message}

      {drafts && loaded && company ? (
        <div className="ce-body">
          <table className="ce-table">
            <thead>
              <tr>
                <th>관리영역</th>
                <th>확인 내용</th>
                <th>상태</th>
                <th>관리</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className={open === r.key ? 'on' : undefined} onClick={() => busy === '' && setOpen(r.key)}>
                  <th scope="row">
                    <div className="ce-area">
                      <span className={`ce-tick${r.checked ? ' on' : ''}`} role="img" aria-label={r.checked ? '점검 완료' : '점검 전'} />
                      <span>
                        {r.label}
                        {r.dirty ? <small>저장 전</small> : null}
                      </span>
                    </div>
                  </th>
                  <td>{r.content}</td>
                  <td>
                    <StatusPill status={r.status} />
                  </td>
                  <td>
                    <button
                      type="button"
                      className={`ce-btn small${open === r.key ? ' primary' : ''}`}
                      aria-label={`${r.label} 수정`}
                      disabled={busy !== ''}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpen(r.key);
                      }}
                    >
                      <CeIcon name="edit" size={14} />
                      수정
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {open ? (
            <AreaPanel
              key={`${company.key}-${open}`}
              companyKey={company.key}
              area={open}
              draft={drafts[open]}
              saved={base[open]}
              contracts={loaded.contracts}
              contractsState={loaded.contractsState}
              today={today}
              by={by}
              dirty={dirtyAreas.includes(open)}
              busy={busy !== ''}
              canSave={tableReady}
              message={message}
              onChange={(fn) => changeArea(open, fn)}
              onSave={() => void save([open], true)}
              onCancel={() => cancel(open)}
            />
          ) : (
            <div className="ce-empty ce-wide-only">왼쪽에서 관리영역을 고르면 상세 점검이 열려요.</div>
          )}
        </div>
      ) : (
        <div className="ce-empty">{busy === 'load' ? '점검 내용을 읽는 중이에요…' : '업체를 고르면 관리영역 6개의 점검표가 열려요.'}</div>
      )}
    </div>
  );
}
