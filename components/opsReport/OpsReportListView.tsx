'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';
import { checkOpsCompanyDeletable, createOpsReportDrafts, deleteOpsCompanyReg, getOpsReportList, setOpsReportStatus } from '@/app/ops-report/actions';
import { finalOf } from '@/lib/opsReport/lines';
import { isMonthPeriod, periodLabel, periodPresets, yearOptions } from '@/lib/opsReport/period';
import {
  OPS_SEND_LABEL,
  OPS_SEND_STATUSES,
  OPS_STATUS_LABEL,
  type OpsCsInfo,
  type OpsListResult,
  type OpsManageRow,
  type OpsReportRecord,
  type OpsReportStatus,
  type OpsRunBrief,
  type OpsSendStatus,
} from '@/lib/opsReport/types';
import OpsCompanyDrawer from './OpsCompanyDrawer';
import OpsGenerateDrawer from './OpsGenerateDrawer';
import { kstWhen, NameField, useRememberedBy } from './OpsDrawer';
import OpsManageHead from './OpsManageHead';
import OpsRegisterDrawer from './OpsRegisterDrawer';
import OpsSendDrawer from './OpsSendDrawer';
import './opsReport.css';

/**
 * IT 운영 보고서 관리(/ops-report?p=&c=&s=) — 사용자 견본(2026-12-16) 모양: 제목 + [업체 등록] · 카드 4개 · 조회 줄 · 월별 보고서 목록 · 운영 절차.
 * - 줄 = 등록 업체(사용 중) + 이 기간 보고서가 저장된 업체(등록 중지·미등록이어도). 숫자는 저장된 보고서 것, 없으면 지금 CS 에서 센 것(2026년 9월까지는 ITAS 표).
 * - 연도·월은 [조회]를 눌러야 바뀌고, 업체·전송 상태는 고르면 바로 걸러짐. 카드는 거르기와 상관없이 그 기간 전체.
 * - 작성 상태와 전송 상태는 따로. 전송은 사람이 하고 [전송 기록]에 결과만 적음(이 앱은 안 보냄).
 * - SQL 49·55 실행 전에는 등록·생성·기록 단추를 막고 무엇을 해야 하는지 띠로 알림.
 * - [월간 보고서 생성] → 자동 취합 보고서(예전 그대로) / 빈 양식으로 작성(업체 하나 — 2026-12-24, OpsGenerateDrawer). 빈 양식 보고서는 '빈 양식' 표시와 담당자가 적은 건수('미입력' 그대로).
 */

type OkList = Extract<OpsListResult, { ok: true }>;
type Panel = { kind: 'register' } | { kind: 'generate' } | { kind: 'company'; key: string; name: string } | { kind: 'send'; id: string } | null;

const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
const RUN_STATE: Record<OpsRunBrief['state'], string> = { running: '도는 중', ok: '끝남', partial: '일부만 됨', failed: '실패', switch_off: '자동 꺼짐(기록만)' };

/** AS 접수·처리 완료를 어디서 셌는지 한 줄 — CS 접수리스트 숫자와 견줄 수 있게 전체 건수도 */
function csLine(cs: OpsCsInfo, period: string): string {
  if (cs.state === 'none') return 'AS 접수·처리 완료: 2026년 9월까지는 CS 에 IT 접수 기록이 없어 누적 IT AS접수 시트 기록으로 셌어요.';
  const c = cs.count;
  const how = cs.state === 'live' ? 'CS 에서 방금 읽음' : 'CS 에서 받아 둔 값';
  return (
    `AS 접수·처리 완료: FIRSTOA CS 접수리스트(IT) 기준 · ${how} — ${periodLabel(period)} 전체 업체 ${c.접수 + c.진행중 + c.완료}건(접수 ${c.접수} · 진행중 ${c.진행중} · 완료 ${c.완료}).` +
    (cs.ledgerOnly ? ` CS 에 없는 시트 기록 ${cs.ledgerOnly}건은 세지 않았어요.` : '') +
    ' 이미 만든 보고서의 숫자는 그 보고서에서 자동 집계를 다시 해야 바뀌어요.'
  );
}

function runLine(r: OpsRunBrief): string {
  const c = r.counts;
  const bits: string[] = [];
  if (c.created) bits.push(`새로 ${c.created}`);
  if (c.refreshed) bits.push(`숫자 새로 ${c.refreshed}`);
  if (c.keptReviewed || c.keptFinal) bits.push(`그대로 둠 ${(c.keptReviewed ?? 0) + (c.keptFinal ?? 0)}`);
  if (c.keptBlank) bits.push(`빈 양식이라 그대로 ${c.keptBlank}`);
  if (c.skippedOff) bits.push(`자동 생성 꺼짐 ${c.skippedOff}`);
  if (c.failed) bits.push(`실패 ${c.failed}`);
  return bits.join(' · ');
}

const sendOf = (r: OpsManageRow): OpsSendStatus => r.report?.send.status ?? 'none';

export default function OpsReportListView({
  initial,
  initialPeriod,
  initialCompany,
  initialSend,
  today,
}: {
  initial: OpsListResult;
  initialPeriod: string;
  initialCompany: string;
  initialSend: OpsSendStatus | '';
  today: string;
}) {
  const [data, setData] = useState<OkList | null>(initial.ok ? initial : null);
  const [error, setError] = useState(initial.ok ? '' : initial.error);
  const [period, setPeriod] = useState(initialPeriod);
  const [loaded, setLoaded] = useState(initialPeriod);
  const [company, setCompany] = useState(initialCompany);
  const [send, setSend] = useState<OpsSendStatus | ''>(initialSend);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const router = useRouter();
  const [by, setBy] = useRememberedBy();

  const thisMonth = useMemo(() => periodPresets(today).thisMonth, [today]);
  const years = useMemo(() => {
    const ys = yearOptions(today, 4);
    const y = period.slice(0, 4);
    return ys.includes(y) ? ys : [...ys, y].sort().reverse();
  }, [today, period]);
  const pickYear = period.slice(0, 4);
  const pickMonth = isMonthPeriod(period) ? period.slice(5, 7) : 'year';
  const stale = loaded !== period;

  const keepUrl = (p: string, c: string, s: string) => {
    const qs = new URLSearchParams({ p, ...(c ? { c } : {}), ...(s ? { s } : {}) });
    window.history.replaceState(null, '', `/ops-report?${qs.toString()}`);
  };
  const load = useCallback(async (p: string, c: string, s: string) => {
    setBusy((b) => b || 'load');
    try {
      const r = await getOpsReportList({ period: p });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setData(r);
      setError('');
      setLoaded(p);
      keepUrl(p, c, s);
    } catch {
      setError('서버에 닿지 못했어요 — 잠시 뒤 다시 해 보세요');
    } finally {
      setBusy((b) => (b === 'load' ? '' : b));
    }
  }, []);

  /** 상태·전송이 바뀐 보고서 한 줄만 갈아 끼움 */
  const takeReport = (r: OpsReportRecord) =>
    setData((d) =>
      d
        ? {
            ...d,
            rows: d.rows.map((x) =>
              x.report?.id === r.id
                ? {
                    ...x,
                    report: {
                      id: r.id,
                      status: r.status,
                      rev: r.rev,
                      ...(r.auto ? { counts: finalOf(r.auto, r.manual).auto.counts, autoCounts: r.auto.counts } : { counts: x.report.counts, autoCounts: x.report.autoCounts }),
                      send: { status: r.send.status, at: r.send.at, tries: r.send.tries },
                    },
                  }
                : x,
            ),
          }
        : d,
    );

  const onStatus = async (row: OpsManageRow, to: OpsReportStatus) => {
    if (!row.report) return;
    const ask =
      to === 'final'
        ? `${row.name} ${periodLabel(loaded)} 보고서를 확정할까요?\n\n· 확정하면 글과 숫자를 더 고칠 수 없어요(고치려면 사유를 적고 확정 풀기).\n· 발송 대상 업체면 전송 상태가 '전송 대기'로 바뀌어요. 고객에게 저절로 보내지는 않아요.`
        : `${row.name} ${periodLabel(loaded)} 보고서를 검토 완료로 바꿀까요?`;
    if (!window.confirm(ask)) return;
    setBusy(`st:${row.key}`);
    setNote(null);
    try {
      const r = await setOpsReportStatus({ id: row.report.id, rev: row.report.rev, to, by });
      if (r.report) takeReport(r.report);
      setNote(r.ok ? { kind: 'ok', text: `${row.name} — ${OPS_STATUS_LABEL[r.report.status]}(으)로 바꿨어요${r.report.send.status === 'waiting' ? '(전송 대기)' : ''}` } : { kind: 'err', text: r.error });
    } catch {
      setNote({ kind: 'err', text: '서버에 닿지 못했어요 — [조회]로 상태를 확인해 주세요' });
    } finally {
      setBusy('');
    }
  };

  /** 잘못 등록한 업체 삭제 — 이어진 이력·권한을 서버가 먼저 보고, 지워도 될 때만 확인 창. 표 아래쪽에서 눌러도 보이게 안 되는 까닭은 알림 창으로도 */
  const onDelete = async (row: OpsManageRow) => {
    const stop = (text: string) => {
      setNote({ kind: 'err', text });
      window.alert(text);
    };
    setBusy(`del:${row.key}`);
    setNote(null);
    try {
      const can = await checkOpsCompanyDeletable({ key: row.key });
      if (!can.ok) return stop(can.error);
      if (!window.confirm(`해당 업체를 삭제하시겠습니까?\n\n${can.name}\n· 업체 등록과 발송 설정이 지워지고 되돌릴 수 없어요.\n· ITAS AS 이력은 바뀌지 않아요.`)) return;
      const r = await deleteOpsCompanyReg({ key: row.key, rev: can.rev });
      if (!r.ok) return stop(r.error);
      const c = company === row.key ? '' : company;
      setCompany(c);
      await load(loaded, c, send);
      setNote({ kind: 'ok', text: `${r.name} 업체를 삭제했어요` });
    } catch {
      stop('서버에 닿지 못했어요 — [조회]를 눌러 삭제됐는지 확인해 주세요');
    } finally {
      setBusy('');
    }
  };

  const onGenerate = async () => {
    const target = company ? (data?.rows.find((x) => x.key === company)?.name ?? '고른 업체') : '자동 생성을 켠 등록 업체 전부';
    if (
      !window.confirm(
        `${periodLabel(period)} 보고서를 자동 취합으로 만들까요?\n대상: ${target}\n\n· 아직 없는 업체만 새 초안을 만들어요(같은 업체·같은 달은 하나).\n· 이미 있는 초안은 ITAS 숫자만 새로 세요 — 담당자가 쓴 글은 그대로예요.\n· 검토 완료·확정한 보고서와 빈 양식으로 작성한 보고서는 건드리지 않아요.`,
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
      if (c.keptBlank) parts.push(`빈 양식이라 그대로 ${c.keptBlank}`);
      if (c.skippedOff) parts.push(`자동 생성 꺼짐 ${c.skippedOff}`);
      if (c.failed) parts.push(`실패 ${c.failed}`);
      await load(period, company, send);
      setNote({ kind: r.state === 'ok' ? 'ok' : 'err', text: `월간 보고서 생성 ${r.state === 'ok' ? '끝' : '일부만 됨'}: ${parts.join(' · ')}` });
    } catch {
      setNote({ kind: 'err', text: '서버에 닿지 못했어요 — 만든 것은 남아 있어요. 잠시 뒤 다시 눌러 주세요' });
    } finally {
      setBusy('');
    }
  };

  const rows = data?.rows ?? [];
  const shown = rows.filter((r) => (!company || r.key === company) && (!send || sendOf(r) === send));
  const reportsReady = data?.reportsTable === 'ok';
  const manageReady = reportsReady && data?.companiesTable === 'ok';
  const count = (f: (r: OpsManageRow) => boolean) => rows.filter(f).length;
  const monthName = !isMonthPeriod(loaded) ? `${loaded}년 연간 보고서` : loaded === thisMonth ? '이번 달 보고서' : `${Number(loaded.slice(5, 7))}월 보고서`;
  const cards: { label: string; value: string; tone: string }[] = [
    { label: '등록 업체', value: manageReady && data ? `${data.registered}곳` : '–', tone: '' },
    { label: monthName, value: reportsReady ? `${count((r) => !!r.report)}건` : '–', tone: '' },
    { label: '전송 대기', value: manageReady ? `${count((r) => sendOf(r) === 'waiting')}건` : '–', tone: ' wait' },
    { label: '전송 완료', value: manageReady ? `${count((r) => sendOf(r) === 'sent')}건` : '–', tone: ' sent' },
  ];
  const genBlock = !manageReady ? 'SQL 순서표 49·55번을 실행하면 켜져요' : stale ? '먼저 [조회]를 눌러 주세요' : '';

  const rowView = (r: OpsManageRow) => {
    const q = `c=${encodeURIComponent(r.key)}&p=${encodeURIComponent(loaded)}`;
    const rep = r.report;
    const status = rep?.status;
    const n = rep?.counts ?? r.live;
    /** 빈 양식 — 담당자가 적은 수(미입력 그대로) */
    const bk = rep?.blank;
    const bn = (v: number | null): string => (v === null ? '미입력' : `${v}건`);
    const nowFrom = data?.cs.state === 'none' ? 'ITAS' : 'CS';
    /** 저장된 숫자와 지금 센 숫자가 다르면(확정 전) 알림 */
    const was = rep?.autoCounts;
    const now = was && status !== 'final' && (was.received !== r.live.received || was.done !== r.live.done);
    const fixed = was && rep.counts && (was.received !== rep.counts.received || was.done !== rep.counts.done);
    const st = sendOf(r);
    return (
      <tr key={r.key}>
        <td>
          <span className="opr-co" title={r.names.length > 1 ? `ITAS 에 적힌 이름:\n${r.names.join('\n')}` : undefined}>
            {r.name}
          </span>
          {r.reg === 'stopped' || (r.reg === 'none' && manageReady) ? <span className="opr-co-sub">{r.reg === 'stopped' ? '등록 중지' : '등록 안 한 업체'}</span> : null}
          {r.manual ? <span className="opr-co-sub">수동 등록</span> : null}
          {bk ? <span className="opr-co-sub blank">빈 양식</span> : null}
          {r.branches ? <span className="opr-co-sub grp">통합 보고서 · 지점 {r.branches}곳</span> : null}
          {r.memberOf ? <span className="opr-co-sub warn">통합 「{r.memberOf}」에 묶인 지점 — 따로 저장된 보고서</span> : null}
        </td>
        <td>{periodLabel(loaded)}</td>
        <td>
          {bk ? bn(bk.received) : `${n.received}건`}
          {fixed ? <span className="opr-co-sub">보정 반영</span> : null}
          {now ? <span className="opr-co-sub warn">지금 {nowFrom} {r.live.received}건</span> : null}
        </td>
        <td>
          {bk ? bn(bk.done) : `${n.done}건`}
          {now ? <span className="opr-co-sub warn">지금 {nowFrom} {r.live.done}건</span> : null}
        </td>
        <td>
          <span className={`opr-pill ${status ?? 'none'}`}>{status ? OPS_STATUS_LABEL[status] : '미작성'}</span>
        </td>
        <td>
          <span className={`opr-pill send-${st}`}>{OPS_SEND_LABEL[st]}</span>
        </td>
        <td>{st === 'sent' && rep?.send.at ? kstWhen(rep.send.at).slice(0, 10) : '-'}</td>
        <td>
          <div className="opr-row-actions">
            <Link className="btn btn-ghost" href={`/ops-report/view?${q}`}>
              열기
            </Link>
            {status === 'draft' ? (
              <button type="button" className="btn btn-ghost" disabled={busy !== ''} onClick={() => void onStatus(r, 'reviewed')}>
                검토 완료
              </button>
            ) : null}
            {status === 'reviewed' ? (
              <button type="button" className="btn btn-ghost" disabled={busy !== ''} onClick={() => void onStatus(r, 'final')}>
                확정
              </button>
            ) : null}
            <a className="btn btn-ghost" href={`/ops-report/print?${q}&print=1`} target="_blank" rel="noopener noreferrer">
              PDF
            </a>
            {rep && manageReady && (status === 'final' || rep.send.tries > 0) ? (
              <button type="button" className="btn btn-ghost" onClick={() => setPanel({ kind: 'send', id: rep.id })}>
                전송 기록
              </button>
            ) : null}
            {r.reg === 'active' || r.reg === 'stopped' ? (
              <button type="button" className="opr-set" onClick={() => setPanel({ kind: 'company', key: r.key, name: r.name })} aria-label={`${r.name} 설정`}>
                설정
              </button>
            ) : null}
            {r.reg === 'active' || r.reg === 'stopped' ? (
              <button type="button" className="opr-set opr-del" disabled={busy !== ''} onClick={() => void onDelete(r)} aria-label={`${r.name} 삭제`}>
                {busy === `del:${r.key}` ? '확인 중…' : '삭제'}
              </button>
            ) : null}
          </div>
        </td>
      </tr>
    );
  };

  const empty = rows.length
    ? '고른 조건에 맞는 업체가 없어요'
    : manageReady
      ? '등록한 업체가 없어요 — 오른쪽 위 [+ 업체 등록]에서 보고서를 만들 업체를 골라 주세요'
      : '이 기간 ITAS 접수가 있는 업체가 없어요';

  return (
    <div className="opr-page opr-manage">
      <OpsManageHead
        action={
          <button type="button" className="btn btn-primary" onClick={() => setPanel({ kind: 'register' })}>
            + 업체 등록
          </button>
        }
      />

      {data?.reportsTable === 'no_table' ? (
        <div className="opr-band warn">
          아직 저장할 표가 없어요 — Supabase SQL Editor 에서 SQL 순서표 49번과 55번을 차례로 실행하면 업체 등록·월간 보고서 생성·상태·전송 기록이 켜져요. 지금은 이 기간 ITAS 접수가 있는 업체를 미리 보여 드려요.
        </div>
      ) : data?.reportsTable === 'ok' && data.companiesTable === 'no_table' ? (
        <div className="opr-band warn">업체 등록·월간 보고서 생성·전송 기록은 SQL 순서표 55번을 실행해야 켜져요. 지금은 이 기간 ITAS 접수가 있는 업체를 미리 보여 드려요.</div>
      ) : null}
      {data?.reportsTable === 'error' || data?.companiesTable === 'error' ? <div className="opr-band bad">저장된 보고서나 등록 업체를 읽지 못했어요 — 목록이 비어 보일 수 있어요. 잠시 뒤 [조회]를 눌러 주세요.</div> : null}

      <div className="opr-cards">
        {cards.map((c) => (
          <div key={c.label} className={`opr-card${c.tone}`}>
            <span>{c.label}</span>
            <b>{c.value}</b>
          </div>
        ))}
      </div>

      <div className="opr-box-w opr-find">
        <label>
          조회 연도
          <select className="opr-select" value={pickYear} onChange={(e) => setPeriod(pickMonth === 'year' ? e.target.value : `${e.target.value}-${pickMonth}`)}>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        <label>
          조회 월
          <select className="opr-select" value={pickMonth} onChange={(e) => setPeriod(e.target.value === 'year' ? pickYear : `${pickYear}-${e.target.value}`)}>
            {MONTHS.map((m) => (
              <option key={m} value={m}>
                {Number(m)}월
              </option>
            ))}
            <option value="year">연간</option>
          </select>
        </label>
        <label className="co">
          업체
          <select
            className="opr-select"
            value={company}
            onChange={(e) => {
              setCompany(e.target.value);
              keepUrl(loaded, e.target.value, send);
            }}
          >
            <option value="">전체 업체</option>
            {[...rows]
              .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
              .map((r) => (
                <option key={r.key} value={r.key}>
                  {r.name}
                </option>
              ))}
            {company && !rows.some((r) => r.key === company) ? <option value={company}>고른 업체(이 기간 목록에 없음)</option> : null}
          </select>
        </label>
        <label>
          전송 상태
          <select
            className="opr-select"
            value={send}
            onChange={(e) => {
              const v = e.target.value as OpsSendStatus | '';
              setSend(v);
              keepUrl(loaded, company, v);
            }}
          >
            <option value="">전체</option>
            {OPS_SEND_STATUSES.map((s) => (
              <option key={s} value={s}>
                {OPS_SEND_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy !== ''}
          onClick={() => {
            setNote(null);
            void load(period, company, send);
          }}
        >
          {busy === 'load' ? '조회 중…' : '조회'}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy !== '' || !!genBlock}
          title={genBlock || '자동 취합 보고서 또는 빈 양식으로 작성'}
          onClick={() => {
            setNote(null);
            setPanel({ kind: 'generate' });
          }}
        >
          {busy === 'gen' ? '만드는 중…' : '월간 보고서 생성'}
        </button>
        <NameField by={by} onBy={setBy} />
        {stale ? <p className="opr-find-hint">기간을 바꿨어요 — [조회]를 누르면 아래 목록이 바뀌어요.</p> : null}
      </div>

      {note ? (
        <div className={`opr-msg ${note.kind}`} role={note.kind === 'err' ? 'alert' : 'status'}>
          {note.text}
        </div>
      ) : null}
      {error ? <div className="opr-band bad">{error}</div> : null}
      {data?.truncated ? <div className="opr-band warn">접수가 너무 많아 앞부분만 셌어요 — 기간을 좁혀 주세요.</div> : null}
      {data?.cs.state === 'failed' ? <div className="opr-band warn">FIRSTOA CS 를 지금 못 읽어 AS 건수를 마지막으로 받아 둔 값으로 셌어요 — 잠시 뒤 [조회]를 눌러 주세요.</div> : null}
      {data?.worksNames === 'error' ? <div className="opr-band warn">임대리스트 거래처명을 못 읽어 AS 건수가 적게 보일 수 있어요 — 잠시 뒤 [조회]를 눌러 주세요. 그동안 업체 등록과 보고서 생성은 막혀요.</div> : null}

      {data ? (
        <section className="opr-box-w">
          <div className="opr-box-h">
            <h2>월별 보고서 목록</h2>
            <p>보고서 작성 상태와 고객 전송 상태를 구분합니다.</p>
          </div>
          <table className="m-cards opr-table opr-mtable">
            <colgroup>
              <col className="c-name" />
              <col className="c-period" />
              <col className="c-n" />
              <col className="c-n" />
              <col className="c-st" />
              <col className="c-st" />
              <col className="c-date" />
              <col className="c-act" />
            </colgroup>
            <thead>
              <tr>
                <th data-m="title">업체명</th>
                <th data-m="hide">보고 기간</th>
                <th>AS 접수</th>
                <th>처리 완료</th>
                <th>작성 상태</th>
                <th>전송 상태</th>
                <th>전송일</th>
                <th data-m="actions">관리</th>
              </tr>
            </thead>
            <tbody>
              {shown.length ? (
                shown.map(rowView)
              ) : (
                <tr className="opr-empty-row">
                  <td colSpan={8}>{empty}</td>
                </tr>
              )}
            </tbody>
          </table>
          <p className="opr-run">{csLine(data.cs, loaded)}</p>
          {data.unregistered > 0 ? (
            <p className="opr-run">
              {periodLabel(loaded)} IT 접수가 있는데 등록 안 한 업체가 {data.unregistered}곳 있어요 — 보고서를 만들려면 [+ 업체 등록]에서 골라 주세요.
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="opr-box-w">
        <div className="opr-box-h">
          <h2>월간 보고서 운영 절차</h2>
        </div>
        <p className="opr-steps">매월 1일 전월 보고서 초안 생성 → 담당자 검토 → 확정 → PDF 생성 → 고객 발송 → 전송 결과 기록</p>
        <p className="opr-run">보고서 확정 전에는 고객 발송을 진행하지 않습니다. 전송 완료는 실제 발송 성공이 확인된 경우에만 기록합니다.</p>
        <p className="opr-run">매월 1일 자동 예약은 아직 켜지 않았어요 — 지금은 [월간 보고서 생성]을 눌러 만들어요. 카카오톡·이메일도 이 앱이 보내지 않아요.</p>
        {data?.lastRun ? (
          <p className="opr-run">
            마지막 생성: {kstWhen(data.lastRun.startedAt)} · {data.lastRun.trigger === 'cron' ? '매월 자동' : data.lastRun.by || '사람'} · {periodLabel(data.lastRun.period)} · {RUN_STATE[data.lastRun.state]}
            {runLine(data.lastRun) ? ` · ${runLine(data.lastRun)}` : ''}
            {data.lastRun.errorCode ? ` · 오류 ${data.lastRun.errorCode}` : ''}
          </p>
        ) : null}
      </section>

      {panel?.kind === 'register' ? (
        <OpsRegisterDrawer
          by={by}
          onBy={setBy}
          onClose={() => setPanel(null)}
          onDone={(text) => {
            setPanel(null);
            setNote({ kind: 'ok', text });
            void load(loaded, company, send);
          }}
        />
      ) : null}
      {panel?.kind === 'generate' ? (
        <OpsGenerateDrawer
          period={period}
          rows={rows}
          company={company}
          autoTarget={company ? (rows.find((x) => x.key === company)?.name ?? '고른 업체') : '자동 생성을 켠 등록 업체 전부'}
          autoBlock={genBlock}
          by={by}
          onBy={setBy}
          onAuto={() => {
            setPanel(null);
            void onGenerate();
          }}
          onClose={() => setPanel(null)}
          onBlank={(key) => {
            setPanel(null);
            router.push(`/ops-report/view?c=${encodeURIComponent(key)}&p=${encodeURIComponent(period)}&edit=1`);
          }}
        />
      ) : null}
      {panel?.kind === 'company' ? (
        <OpsCompanyDrawer
          companyKey={panel.key}
          name={panel.name}
          by={by}
          onBy={setBy}
          onClose={() => setPanel(null)}
          onDone={(text) => {
            setPanel(null);
            setNote({ kind: 'ok', text });
            void load(loaded, company, send);
          }}
        />
      ) : null}
      {panel?.kind === 'send' ? <OpsSendDrawer reportId={panel.id} by={by} onBy={setBy} onClose={() => setPanel(null)} onChanged={takeReport} /> : null}
    </div>
  );
}
