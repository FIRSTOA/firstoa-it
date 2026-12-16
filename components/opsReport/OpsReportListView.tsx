'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createOpsReportDrafts, getOpsReportList } from '@/app/ops-report/actions';
import { isMonthPeriod, periodLabel, periodPresets, yearOptions } from '@/lib/opsReport/period';
import { OPS_FLAG_LABEL, OPS_NAME_MAX, OPS_STATUS_LABEL, type OpsCompanyRow, type OpsListResult, type OpsRunBrief } from '@/lib/opsReport/types';
import './opsReport.css';

/**
 * IT 운영 보고서 목록(/ops-report?p=&c=) — 업체 고르기 · 기간(이번 달·지난달·올해·연/월 직접) · [조회] · [보고서 초안 생성] ·
 * 현황 카드 4개 · 업체별 표(열기·수정·PDF) · 업체 확인 필요(업체명 없음·이름이 불확실) 따로.
 * 데이터는 ITAS 접수(읽기만) — 같은 업체의 여러 접수는 한 줄(저장된 보고서 · works 거래처명 · 상호 글자 순 — lib/opsReport/company.ts). 새 접수는 [조회]할 때마다 반영.
 * 주소(?p=&c=)를 바꿔 두어 새로 고쳐도 같은 조회.
 */

const BY_KEY = 'it_ops_report_by';

type OkList = Extract<OpsListResult, { ok: true }>;

const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));

function kstWhen(iso: string | null | undefined): string {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + 9 * 3600_000).toISOString();
  return `${d.slice(0, 10)} ${d.slice(11, 16)}`;
}

/** 상호 글자(현장·메모가 붙어 길 수 있음) — 목록에선 40자까지 */
function short(s: string): string {
  const a = Array.from(s);
  return a.length > 40 ? `${a.slice(0, 40).join('')}…` : s;
}

const RUN_STATE: Record<OpsRunBrief['state'], string> = {
  running: '도는 중',
  ok: '끝남',
  partial: '일부만 됨',
  failed: '실패',
  switch_off: '자동 꺼짐(기록만)',
};

function runLine(r: OpsRunBrief): string {
  const c = r.counts;
  const bits: string[] = [];
  if (c.created) bits.push(`새로 ${c.created}`);
  if (c.refreshed) bits.push(`숫자 새로 ${c.refreshed}`);
  if (c.keptReviewed || c.keptFinal) bits.push(`그대로 둠 ${(c.keptReviewed ?? 0) + (c.keptFinal ?? 0)}`);
  if (c.skippedUnclear) bits.push(`확인 필요로 뺌 ${c.skippedUnclear}`);
  if (c.failed) bits.push(`실패 ${c.failed}`);
  return bits.join(' · ');
}

export default function OpsReportListView({ initial, initialPeriod, initialCompany, today }: { initial: OpsListResult; initialPeriod: string; initialCompany: string; today: string }) {
  const [data, setData] = useState<OkList | null>(initial.ok ? initial : null);
  const [error, setError] = useState(initial.ok ? '' : initial.error);
  const [period, setPeriod] = useState(initialPeriod);
  const [company, setCompany] = useState(initialCompany);
  const [loaded, setLoaded] = useState({ period: initialPeriod, company: initialCompany });
  const [busy, setBusy] = useState<'' | 'load' | 'gen'>('');
  const [note, setNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [by, setBy] = useState('');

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

  const presets = useMemo(() => periodPresets(today), [today]);
  const years = useMemo(() => {
    const ys = yearOptions(today, 4);
    const y = period.slice(0, 4);
    return ys.includes(y) ? ys : [...ys, y].sort().reverse();
  }, [today, period]);
  const pickYear = period.slice(0, 4);
  const pickMonth = isMonthPeriod(period) ? period.slice(5, 7) : 'year';

  const load = useCallback(async (p: string, c: string) => {
    setBusy('load');
    setNote(null);
    try {
      const r = await getOpsReportList({ period: p, companyKey: c });
      if (r.ok) {
        setData(r);
        setError('');
        setLoaded({ period: p, company: c });
        const qs = new URLSearchParams({ p, ...(c ? { c } : {}) });
        window.history.replaceState(null, '', `/ops-report?${qs.toString()}`);
      } else {
        setError(r.error);
      }
    } catch {
      setError('서버에 닿지 못했어요 — 잠시 뒤 다시 해 보세요');
    } finally {
      setBusy('');
    }
  }, []);

  const onGenerate = async () => {
    const target = company ? (data?.companies.find((x) => x.key === company)?.name ?? '고른 업체') : '이 기간 접수가 있는 모든 업체';
    if (
      !window.confirm(
        `${periodLabel(period)} — ${target}의 보고서 초안을 만들까요?\n\n· 없는 업체는 새 초안을 만들어요.\n· 이미 있는 초안은 숫자(자동 집계)만 새로 고쳐요 — 담당자가 쓴 글은 그대로.\n· 검토 완료·확정된 보고서는 건드리지 않아요.`,
      )
    )
      return;
    setBusy('gen');
    setNote(null);
    try {
      const r = await createOpsReportDrafts({ period, companyKey: company, by });
      if (!r.ok) {
        setNote({ kind: 'err', text: r.error });
        return;
      }
      const c = r.counts;
      const parts = [`새로 ${c.created}`, `숫자 새로 ${c.refreshed}`];
      if (c.keptReviewed + c.keptFinal) parts.push(`검토 완료·확정이라 그대로 ${c.keptReviewed + c.keptFinal}`);
      if (c.skippedUnclear) parts.push(`업체 확인 필요라 뺌 ${c.skippedUnclear}`);
      if (c.failed) parts.push(`실패 ${c.failed}`);
      const tail = r.assetsState === 'error' ? ' — 임대리스트를 못 읽어 관리 자산 수는 "미확인"으로 두었어요' : '';
      setNote({ kind: r.state === 'ok' ? 'ok' : 'err', text: `초안 만들기 ${r.state === 'ok' ? '끝' : '일부만 됨'}: ${parts.join(' · ')}${tail}` });
      await load(period, company);
    } catch {
      setNote({ kind: 'err', text: '서버에 닿지 못했어요 — 만든 것은 남아 있어요. 잠시 뒤 다시 눌러 주세요' });
    } finally {
      setBusy('');
    }
  };

  const rows = data?.rows ?? [];
  const sure = rows.filter((r) => r.flag === '');
  const unsure = rows.filter((r) => r.flag !== '');
  const stale = loaded.period !== period || loaded.company !== company;
  const tableReady = data?.reportsTable === 'ok';

  const rowView = (r: OpsCompanyRow) => {
    const q = `c=${encodeURIComponent(r.key)}&p=${encodeURIComponent(loaded.period)}`;
    const canOpen = r.received > 0 || !!r.report;
    return (
      <tr key={r.key}>
        <td>
          <span className="opr-co">{r.name}</span>
          {r.names.length > 1 ? (
            <span className="opr-co-sub opr-co-names" title={r.names.join('\n')}>
              같은 업체로 묶은 상호: {r.names.slice(0, 3).map(short).join(' · ')}
              {r.names.length > 3 ? ' …' : ''}
            </span>
          ) : null}
          {r.link === 'text' && r.flag === '' && r.received > 0 ? <span className="opr-co-sub">임대리스트 거래처명과 못 이음 — 상호 글자로 묶음</span> : null}
          {r.similar.length ? <span className="opr-co-sub warn">비슷한 이름(따로 셈): {r.similar.join(' · ')}</span> : null}
          {r.flag ? <span className="opr-co-sub warn">{OPS_FLAG_LABEL[r.flag]}</span> : null}
          {r.received === 0 && r.report ? <span className="opr-co-sub warn">이 기간 접수가 없어진 보고서</span> : null}
        </td>
        <td>{periodLabel(loaded.period)}</td>
        <td className="n">{r.received}건</td>
        <td className="n">
          {r.done}건{r.open > 0 ? <span className="opr-co-sub">진행 {r.open}</span> : null}
        </td>
        <td>
          {r.report ? <span className={`opr-pill ${r.report.status}`}>{OPS_STATUS_LABEL[r.report.status]}</span> : <span className="opr-pill none">미작성</span>}
        </td>
        <td>
          <div className="opr-row-actions">
            {canOpen && r.flag !== 'no_name' ? (
              <>
                <Link className="btn btn-ghost" href={`/ops-report/view?${q}`}>
                  열기
                </Link>
                {r.report?.status !== 'final' ? (
                  <Link className="btn btn-ghost" href={`/ops-report/view?${q}&edit=1`} title={tableReady ? '' : '보고서 표(SQL 순서표 49)가 생기면 저장돼요 — 지금은 칸만 써 볼 수 있어요'}>
                    수정
                  </Link>
                ) : null}
                <a className="btn btn-ghost" href={`/ops-report/print?${q}&print=1`} target="_blank" rel="noopener noreferrer">
                  PDF 출력
                </a>
              </>
            ) : (
              <span className="opr-dimtext">ITAS 에서 업체명 확인</span>
            )}
          </div>
        </td>
      </tr>
    );
  };

  const table = (list: OpsCompanyRow[], empty: string) => (
    <table className="m-cards opr-table">
      <colgroup>
        <col />
        <col className="opr-w-period" />
        <col className="opr-w-n" />
        <col className="opr-w-n" />
        <col className="opr-w-status" />
        <col className="opr-w-act" />
      </colgroup>
      <thead>
        <tr>
          <th data-m="title">업체명</th>
          <th data-m="hide">보고 기간</th>
          <th className="n">AS 접수</th>
          <th className="n">처리 완료</th>
          <th data-m="badge">보고서 상태</th>
          <th data-m="actions">작업</th>
        </tr>
      </thead>
      <tbody>
        {list.length ? (
          list.map(rowView)
        ) : (
          <tr className="opr-empty-row">
            <td colSpan={6}>{empty}</td>
          </tr>
        )}
      </tbody>
    </table>
  );

  return (
    <div className="opr-page">
      <div className="panel opr-filter">
        <div className="filter-row">
          <span className="filter-label">업체</span>
          <select className="opr-select company" aria-label="업체" value={company} onChange={(e) => setCompany(e.target.value)}>
            <option value="">전체 업체</option>
            {(data?.companies ?? []).map((c) => (
              <option key={c.key} value={c.key}>
                {c.name}
                {c.flag ? ` (${OPS_FLAG_LABEL[c.flag]})` : ''} · {c.received}건
              </option>
            ))}
            {company && !(data?.companies ?? []).some((c) => c.key === company) ? <option value={company}>고른 업체(이 기간 접수 없음)</option> : null}
          </select>
        </div>
        <div className="filter-row">
          <span className="filter-label">조회 기간</span>
          <div className="chip-group">
            <button type="button" className={`chip${period === presets.thisMonth ? ' active' : ''}`} onClick={() => setPeriod(presets.thisMonth)}>
              이번 달
            </button>
            <button type="button" className={`chip${period === presets.lastMonth ? ' active' : ''}`} onClick={() => setPeriod(presets.lastMonth)}>
              지난달
            </button>
            <button type="button" className={`chip${period === presets.thisYear ? ' active' : ''}`} onClick={() => setPeriod(presets.thisYear)}>
              올해
            </button>
          </div>
          <span className="opr-custom">
            <select
              className="opr-select"
              aria-label="연도"
              value={pickYear}
              onChange={(e) => setPeriod(pickMonth === 'year' ? e.target.value : `${e.target.value}-${pickMonth}`)}
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}년
                </option>
              ))}
            </select>
            <select className="opr-select" aria-label="월" value={pickMonth} onChange={(e) => setPeriod(e.target.value === 'year' ? pickYear : `${pickYear}-${e.target.value}`)}>
              <option value="year">연간(1~12월)</option>
              {MONTHS.map((m) => (
                <option key={m} value={m}>
                  {Number(m)}월
                </option>
              ))}
            </select>
          </span>
          <div className="opr-actions">
            <button type="button" className="btn btn-primary" disabled={busy !== ''} onClick={() => void load(period, company)}>
              {busy === 'load' ? '조회 중…' : '조회'}
            </button>
            {tableReady ? (
              <>
                <label className="opr-name">
                  쓰는 분
                  <input className="opr-input" maxLength={OPS_NAME_MAX} placeholder="이름" value={by} onChange={(e) => rememberBy(e.target.value)} />
                </label>
                <button type="button" className="btn btn-ghost" disabled={busy !== '' || stale} onClick={() => void onGenerate()} title={stale ? '먼저 [조회]를 눌러 주세요' : ''}>
                  {busy === 'gen' ? '만드는 중…' : '보고서 초안 생성'}
                </button>
              </>
            ) : null}
          </div>
        </div>
        {stale ? <div className="opr-run">기간이나 업체를 바꿨어요 — [조회]를 누르면 아래 숫자가 바뀌어요.</div> : null}
      </div>

      {note ? (
        <div className={`opr-msg ${note.kind}`} role="status">
          {note.text}
        </div>
      ) : null}
      {error ? <div className="opr-band bad">{error}</div> : null}
      {data?.reportsTable === 'no_table' ? (
        <div className="opr-band warn">보고서 표가 아직 없어요 — SQL 순서표 49번을 실행하면 초안 저장·수정·상태를 쓸 수 있어요. 지금은 ITAS 데이터로 센 숫자와 미리보기만 보여요.</div>
      ) : null}
      {data?.reportsTable === 'error' ? <div className="opr-band bad">저장된 보고서 목록을 읽지 못했어요 — 보고서 상태가 비어 보일 수 있어요. 잠시 뒤 [조회].</div> : null}
      {data?.truncated ? <div className="opr-band warn">접수가 너무 많아 앞부분만 셌어요 — 기간을 좁혀 주세요.</div> : null}
      {data?.worksNames === 'error' ? (
        <div className="opr-band warn">
          임대리스트(works) 거래처명을 못 읽어 상호 글자로만 묶었어요 — 같은 업체가 여러 줄로 보일 수 있어요. 잠시 뒤 [조회]. (보고서 초안 생성은 works 를 읽을 수 있을 때만 돼요)
        </div>
      ) : null}

      {data ? (
        <>
          <div className="xg-kpis four opr-kpis">
            <div className="stat-card xg-kpi">
              <div className="stat-num">{data.totals.companies}곳</div>
              <div className="stat-label">대상 업체 수</div>
              <div className="opr-kpi-sub">{periodLabel(data.period)} ITAS 접수가 있는 업체</div>
            </div>
            <div className="stat-card xg-kpi">
              <div className="stat-num">{data.totals.received}건</div>
              <div className="stat-label">AS 접수</div>
              <div className="opr-kpi-sub">
                {data.from} ~ {data.to}
                {data.totals.cancel ? ` · 취소·중복 ${data.totals.cancel}건 포함` : ''}
              </div>
            </div>
            <div className="stat-card xg-kpi">
              <div className="stat-num">{data.totals.done}건</div>
              <div className="stat-label">처리 완료</div>
              <div className="opr-kpi-sub">이관·교체로 끝난 것 포함</div>
            </div>
            <div className={`stat-card xg-kpi${data.totals.open > 0 ? ' tone-warn' : ''}`}>
              <div className="stat-num">{data.totals.open}건</div>
              <div className="stat-label">진행 중</div>
              <div className="opr-kpi-sub">지금 기준 아직 안 끝난 접수</div>
            </div>
          </div>

          <div className="panel opr-list-panel">
            <h3 className="opr-sec-title">
              업체별 보고서 <small>{sure.length}곳 · 같은 업체의 여러 접수는 한 줄로 묶었어요(임대리스트 거래처명 기준, 현장·메모·마감구분은 뗌)</small>
            </h3>
            {table(sure, '이 기간 ITAS 접수가 있는 업체가 없어요')}
          </div>

          {unsure.length ? (
            <div className="panel opr-list-panel">
              <h3 className="opr-sec-title">
                업체 확인 필요 <small>{unsure.length}줄 · 업체명이 없거나 이름만으로 정하기 어려워 자동 초안에서 빠져요</small>
              </h3>
              {table(unsure, '')}
            </div>
          ) : null}

          {data.lastRun ? (
            <div className="opr-run">
              마지막 초안 만들기: <b>{kstWhen(data.lastRun.startedAt)}</b> · {data.lastRun.trigger === 'cron' ? '매월 자동' : data.lastRun.by || '사람'} · {periodLabel(data.lastRun.period)} ·{' '}
              {RUN_STATE[data.lastRun.state]}
              {runLine(data.lastRun) ? ` · ${runLine(data.lastRun)}` : ''}
              {data.lastRun.errorCode ? ` · 오류 ${data.lastRun.errorCode}` : ''}
            </div>
          ) : null}
          <div className="opr-run">매월 1일 자동 초안 만들기는 준비만 해 두고 아직 켜지 않았어요(지금은 [보고서 초안 생성] 단추로).</div>
        </>
      ) : null}
    </div>
  );
}
