'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createOneOpsReport, refreshOpsReport, saveOpsReport, setOpsReportStatus } from '@/app/ops-report/actions';
import { autoConclusion, autoIssues, autoPlan } from '@/lib/opsReport/aggregate';
import { NO_NAME_KEY } from '@/lib/opsReport/company';
import { areaAutoText, dateDot } from '@/lib/opsReport/paperText';
import { periodLabel } from '@/lib/opsReport/period';
import {
  OPS_AREA_STATUS_LABEL,
  OPS_AREA_STATUS_ORDER,
  OPS_AREAS,
  OPS_COST_MAX,
  OPS_COUNT_MAX,
  OPS_NAME_MAX,
  OPS_NOTE_MAX,
  OPS_STATUS_LABEL,
  OPS_TEXT_MAX,
  type OpsAreaKey,
  type OpsAreaStatus,
  type OpsAuto,
  type OpsManual,
  type OpsReportRecord,
  type OpsReportStatus,
  type OpsWriteResult,
} from '@/lib/opsReport/types';
import OpsReportPaper, { type OpsPaperSlots } from './OpsReportPaper';
import './opsReport.css';

/**
 * IT 운영 보고서 상세(/ops-report/view?c=&p=) — 종이 보기 · 수정(담당자 칸) · 상태(초안 → 검토 완료 → 확정) · 자동 집계 다시 하기 · PDF(새 탭 인쇄 페이지).
 * - 저장된 보고서가 없으면 지금 데이터로 계산한 미리보기 — [초안 만들기] 또는 [수정]을 누르면 그때 저장.
 * - 수정 = 종이(참고 이미지 모양)의 빈칸 자리에 입력칸. 자동 칸(ITAS·임대리스트 숫자)은 그대로 보임.
 * - 보고서 표(SQL 49)가 없으면 [수정]은 칸만 써 볼 수 있고 [저장]은 막힘(띠로 알림).
 * - 저장이 겹치면(rev 다름) 내가 쓴 글은 입력칸에 그대로 두고 새 번호만 받아 옴 → 확인 뒤 다시 저장.
 * - 이름: 로그인 이름이 있으면 서버가 그것을, 없으면 이 칸(브라우저에 기억 — it_ops_report_by).
 */

type NumKey = 'assetTotal' | 'savedHours' | 'savedCost' | 'remoteCount' | 'visitCount';
type TextKey = 'conclusion' | 'issues' | 'plan' | 'assetNote';

const BY_KEY = 'it_ops_report_by';

type Msg = { kind: 'ok' | 'err'; text: string } | null;

type Props = {
  companyKey: string;
  period: string;
  initialReport: OpsReportRecord | null;
  initialAuto: OpsAuto;
  initialLive: boolean;
  reportsTable: 'ok' | 'no_table' | 'error';
  startEdit: boolean;
  today: string;
};

function kstYmdOf(iso: string | null | undefined): string {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) ? new Date(ms + 9 * 3600_000).toISOString().slice(0, 10) : '';
}
function kstWhen(iso: string | null | undefined): string {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + 9 * 3600_000).toISOString();
  return `${d.slice(5, 10).replace('-', '/')} ${d.slice(11, 16)}`;
}

function sameManual(a: OpsManual, b: OpsManual): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** 입력칸 값 → 보낼 모양(빈 칸 빼기는 서버 cleanManual 이 함 — 여기선 그대로) */
function withArea(m: OpsManual, key: OpsAreaKey, patch: { status?: OpsAreaStatus; note?: string; next?: string }): OpsManual {
  const cur = m.areas?.[key] ?? {};
  return { ...m, areas: { ...(m.areas ?? {}), [key]: { ...cur, ...patch } } };
}

export default function OpsReportDetailView({ companyKey, period, initialReport, initialAuto, initialLive, reportsTable, startEdit, today }: Props) {
  const [report, setReport] = useState<OpsReportRecord | null>(initialReport);
  const [auto, setAuto] = useState<OpsAuto>(initialAuto);
  const [live, setLive] = useState(initialLive);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<OpsManual>(initialReport?.manual ?? {});
  const [by, setBy] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);

  useEffect(() => {
    try {
      setBy(window.localStorage.getItem(BY_KEY) ?? '');
    } catch {
      /* 저장소를 못 쓰는 브라우저 — 빈 칸 */
    }
  }, []);
  const rememberBy = useCallback((v: string) => {
    setBy(v);
    try {
      window.localStorage.setItem(BY_KEY, v);
    } catch {
      /* 무시 */
    }
  }, []);

  const tableReady = reportsTable === 'ok';
  const noName = companyKey === NO_NAME_KEY;
  const companyName = report?.companyName || auto.company.name;
  const status: OpsReportStatus | null = report?.status ?? null;
  const dirty = editing && !sameManual(draft, report?.manual ?? {});

  useEffect(() => {
    if (!dirty) return;
    const onBefore = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBefore);
    return () => window.removeEventListener('beforeunload', onBefore);
  }, [dirty]);

  const takeReport = useCallback((r: OpsReportRecord) => {
    setReport(r);
    if (r.auto) {
      setAuto(r.auto);
      setLive(false);
    }
  }, []);

  /** 실패 결과 처리 — 다시 읽은 보고서가 오면 번호(rev)·상태만 받음(쓰던 글은 그대로) */
  const failed = useCallback(
    (r: Extract<OpsWriteResult, { ok: false }>) => {
      if (r.report) takeReport(r.report);
      setMsg({ kind: 'err', text: r.error });
    },
    [takeReport],
  );

  const ensureReport = useCallback(async (): Promise<OpsReportRecord | null> => {
    if (report) return report;
    const r = await createOneOpsReport({ companyKey, period, by });
    if (!r.ok) {
      failed(r);
      return null;
    }
    takeReport(r.report);
    return r.report;
  }, [report, companyKey, period, by, failed, takeReport]);

  const run = useCallback(async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setMsg(null);
    try {
      await fn();
    } catch {
      setMsg({ kind: 'err', text: '서버에 닿지 못했어요 — 잠시 뒤 다시 해 보세요(쓴 글은 그대로 있어요)' });
    } finally {
      setBusy(null);
    }
  }, []);

  const onCreate = () =>
    run('create', async () => {
      const r = await ensureReport();
      if (r) setMsg({ kind: 'ok', text: '초안을 만들었어요' });
    });

  const onEdit = () => {
    // 보고서 표가 없으면 저장은 못 하지만 칸은 써 볼 수 있게(띠로 알림 — 저장 단추는 막힘)
    if (!tableReady) {
      setDraft(report?.manual ?? {});
      setEditing(true);
      setMsg(null);
      return;
    }
    void run('edit', async () => {
      const r = await ensureReport();
      if (!r) return;
      if (r.status === 'final') {
        setMsg({ kind: 'err', text: '확정된 보고서는 고칠 수 없어요 — 먼저 `확정 풀기`를 눌러 주세요' });
        return;
      }
      setDraft(r.manual ?? {});
      setEditing(true);
    });
  };

  // 목록의 [수정]으로 들어오면 한 번 수정 모드로
  useEffect(() => {
    if (startEdit && !noName && initialReport?.status !== 'final') onEdit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onSave = () =>
    run('save', async () => {
      if (!report || !tableReady) return;
      const r = await saveOpsReport({ id: report.id, rev: report.rev, manual: draft, by });
      if (!r.ok) {
        failed(r);
        return;
      }
      takeReport(r.report);
      setDraft(r.report.manual);
      setEditing(false);
      setMsg({ kind: 'ok', text: '저장했어요' });
    });

  const onCancel = () => {
    if (dirty && !window.confirm('고친 내용을 버리고 수정을 그만둘까요?')) return;
    setDraft(report?.manual ?? {});
    setEditing(false);
    setMsg(null);
  };

  const onStatus = (to: OpsReportStatus) => {
    if (!report) return;
    if (dirty) {
      setMsg({ kind: 'err', text: '고친 내용을 먼저 저장하거나 취소해 주세요' });
      return;
    }
    if (to === 'final' && !window.confirm('확정하면 자동 집계가 이 보고서를 더 이상 바꾸지 않고, 고치려면 `확정 풀기`를 눌러야 해요. 확정할까요?')) return;
    void run('status', async () => {
      const r = await setOpsReportStatus({ id: report.id, rev: report.rev, to, by });
      if (!r.ok) {
        failed(r);
        return;
      }
      takeReport(r.report);
      setDraft(r.report.manual);
      setEditing(false);
      setMsg({ kind: 'ok', text: `${OPS_STATUS_LABEL[r.report.status]}(으)로 바꿨어요` });
    });
  };

  const onRefresh = () =>
    run('refresh', async () => {
      if (!report) return;
      const r = await refreshOpsReport({ id: report.id });
      if (!r.ok) {
        failed(r);
        return;
      }
      takeReport(r.report);
      setMsg({ kind: 'ok', text: '지금 ITAS 데이터로 숫자를 다시 셌어요(담당자 글은 그대로)' });
    });

  const printHref = `/ops-report/print?c=${encodeURIComponent(companyKey)}&p=${encodeURIComponent(period)}&print=1`;
  const onPdf = () => {
    if (dirty && !window.confirm('저장하지 않은 내용은 PDF 에 안 나와요. 그래도 열까요?')) return;
    window.open(printHref, '_blank', 'noopener');
  };

  // ───────── 수정 칸(종이의 빈칸 자리에 끼움) ─────────
  const writtenOn = kstYmdOf(report?.updatedAt) || today;
  const slots: OpsPaperSlots | undefined = useMemo(() => {
    if (!editing) return undefined;
    const setText = (k: TextKey, v: string) => setDraft((d) => ({ ...d, [k]: v }));
    /** 자동 문장 넣기 — 비었으면 넣고, 글이 있으면 아래에 붙임 */
    const addText = (k: TextKey, v: string) => setDraft((d) => ({ ...d, [k]: d[k]?.trim() ? `${d[k]!.replace(/\s+$/, '')}\n${v}` : v }));
    const numInput = (k: NumKey, label: string, unit: string, max: number, pre = '') => (
      <span className="opr-num-wrap">
        {pre}
        <input
          className="opr-edit-num"
          type="number"
          inputMode="numeric"
          min={0}
          max={max}
          step={1}
          aria-label={label}
          value={typeof draft[k] === 'number' ? String(draft[k]) : ''}
          onChange={(e) => {
            const v = e.target.value.trim();
            const n = Number(v);
            setDraft((d) => ({ ...d, [k]: v === '' || !Number.isFinite(n) || n < 0 ? null : Math.min(Math.floor(n), max) }));
          }}
        />
        {unit}
      </span>
    );
    const listBox = (k: 'issues' | 'plan', suggest: string[], placeholder: string) => (
      <div className="opr-edit-list">
        <textarea className="opr-textarea" maxLength={OPS_TEXT_MAX} placeholder={placeholder} value={draft[k] ?? ''} onChange={(e) => setText(k, e.target.value)} />
        <div className="opr-ref-head">
          <span className="opr-count">한 줄 = 한 항목 · 설명은 다음 줄을 &apos;-&apos;로 시작</span>
          {suggest.length ? (
            <button type="button" onClick={() => addText(k, suggest.join('\n'))} title={suggest.join('\n')}>
              자동 문장 넣기
            </button>
          ) : null}
        </div>
      </div>
    );
    const area = (k: OpsAreaKey) => draft.areas?.[k] ?? {};
    const areaStatus: OpsPaperSlots['areaStatus'] = {};
    const areaNote: OpsPaperSlots['areaNote'] = {};
    const areaNext: OpsPaperSlots['areaNext'] = {};
    for (const a of OPS_AREAS) {
      const autoText = areaAutoText(auto, a.key, draft);
      areaStatus[a.key] = (
        <select
          className="opr-edit-select"
          aria-label={`${a.label} 상태`}
          value={area(a.key).status ?? '미확인'}
          onChange={(e) => setDraft((d) => withArea(d, a.key, { status: e.target.value as OpsAreaStatus }))}
        >
          {OPS_AREA_STATUS_ORDER.map((s) => (
            <option key={s} value={s}>
              {OPS_AREA_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
      );
      areaNote[a.key] = (
        <>
          {autoText ? <span className="opr-auto-line">자동: {autoText}</span> : null}
          <input
            className="opr-edit-input"
            aria-label={`${a.label} 확인 내용`}
            maxLength={OPS_NOTE_MAX}
            placeholder="확인 내용"
            value={area(a.key).note ?? ''}
            onChange={(e) => setDraft((d) => withArea(d, a.key, { note: e.target.value }))}
          />
        </>
      );
      areaNext[a.key] = (
        <input
          className="opr-edit-input"
          aria-label={`${a.label} 다음 조치`}
          maxLength={OPS_NOTE_MAX}
          placeholder="다음 조치"
          value={area(a.key).next ?? ''}
          onChange={(e) => setDraft((d) => withArea(d, a.key, { next: e.target.value }))}
        />
      );
    }
    return {
      reportDate: (
        <input
          className="opr-edit-input opr-edit-date"
          type="date"
          aria-label="보고일"
          value={draft.reportDate || writtenOn}
          onChange={(e) => setDraft((d) => ({ ...d, reportDate: e.target.value }))}
          title={`비우면 마지막 저장일(${dateDot(writtenOn)})`}
        />
      ),
      conclusion: (
        <div className="opr-edit-list">
          <textarea
            className="opr-textarea short"
            maxLength={OPS_TEXT_MAX}
            placeholder="예: IT 운영은 안정적이며, 긴급 조치사항은 없습니다."
            value={draft.conclusion ?? ''}
            onChange={(e) => setText('conclusion', e.target.value)}
          />
          <div className="opr-ref-head">
            <span className="opr-count">결론 옆 &lsquo;관리 필요 N건&rsquo;은 관리 필요 사항 항목 수(없으면 주의·조치필요 영역 수)</span>
            <button type="button" onClick={() => addText('conclusion', autoConclusion(auto))} title={autoConclusion(auto)}>
              자동 문장 넣기
            </button>
          </div>
        </div>
      ),
      assetTotal: auto.assets.state === 'ok' ? undefined : numInput('assetTotal', '관리 자산 수', '대', OPS_COUNT_MAX),
      savedHours: numInput('savedHours', '업무시간 절감(시간)', '시간', OPS_COUNT_MAX, '약'),
      savedCost: numInput('savedCost', '예상 비용 절감(만원)', '만원', OPS_COST_MAX, '약'),
      areaStatus,
      areaNote,
      areaNext,
      remoteCount: numInput('remoteCount', '원격처리 건수', '건', OPS_COUNT_MAX),
      visitCount: numInput('visitCount', '방문대체 건수', '건', OPS_COUNT_MAX),
      issues: listBox('issues', autoIssues(auto), '예:\nPC-05 SSD 상태 추적\n- 상태 재점검 후 교체 여부 판단'),
      plan: listBox('plan', autoPlan(auto), '예:\nSSD·백업 재점검\n필요 시 교체 시기·비용 제안'),
      assetNote: (
        <textarea
          className="opr-textarea short"
          maxLength={OPS_TEXT_MAX}
          placeholder="자산 변동 메모(예: 노트북 2대 신규 지급)"
          value={draft.assetNote ?? ''}
          onChange={(e) => setText('assetNote', e.target.value)}
        />
      ),
    };
  }, [editing, draft, auto, writtenOn]);

  const manualShown = editing ? draft : (report?.manual ?? {});
  const canWrite = tableReady && !noName;
  const canEdit = !noName && status !== 'final';
  const isBusy = busy !== null;

  return (
    <div className="opr-page">
      <div className="opr-detail-bar">
        <Link className="opr-back" href={`/ops-report?p=${encodeURIComponent(period)}`}>
          ← 목록
        </Link>
        <h2>
          {companyName} · {periodLabel(period)}
        </h2>
        <span className={`opr-pill ${status ?? 'none'}`}>{status ? OPS_STATUS_LABEL[status] : '저장 전'}</span>
        <div className="opr-detail-actions">
          {canWrite ? (
            <label className="opr-name">
              쓰는 분
              <input className="opr-input" maxLength={OPS_NAME_MAX} placeholder="이름" value={by} onChange={(e) => rememberBy(e.target.value)} />
            </label>
          ) : null}
          {editing ? (
            <>
              <button type="button" className="btn btn-primary" disabled={isBusy || !tableReady} onClick={onSave} title={tableReady ? '' : '보고서 표(SQL 순서표 49)가 생기면 저장돼요'}>
                {busy === 'save' ? '저장 중…' : '저장'}
              </button>
              <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={onCancel}>
                취소
              </button>
            </>
          ) : (
            <>
              {!report && canWrite ? (
                <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={onCreate}>
                  {busy === 'create' ? '만드는 중…' : '초안 만들기'}
                </button>
              ) : null}
              {canEdit ? (
                <button type="button" className="btn btn-primary" disabled={isBusy} onClick={onEdit}>
                  {busy === 'edit' ? '여는 중…' : '수정'}
                </button>
              ) : null}
              {report && status === 'draft' ? (
                <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={() => onStatus('reviewed')}>
                  검토 완료
                </button>
              ) : null}
              {report && status === 'reviewed' ? (
                <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={() => onStatus('draft')}>
                  초안으로
                </button>
              ) : null}
              {report && status !== 'final' ? (
                <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={() => onStatus('final')}>
                  확정
                </button>
              ) : null}
              {report && status === 'final' ? (
                <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={() => onStatus('reviewed')}>
                  확정 풀기
                </button>
              ) : null}
              {report && status !== 'final' ? (
                <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={onRefresh} title="지금 ITAS 데이터로 숫자만 다시 셈 — 담당자 글은 그대로">
                  {busy === 'refresh' ? '세는 중…' : '자동 집계 다시 하기'}
                </button>
              ) : null}
            </>
          )}
          <button type="button" className="btn btn-ghost" onClick={onPdf}>
            PDF 출력
          </button>
        </div>
      </div>

      {msg ? (
        <div className={`opr-msg ${msg.kind}`} role="status">
          {msg.text}
        </div>
      ) : null}
      {reportsTable === 'no_table' ? (
        <div className="opr-band warn">
          {editing
            ? '보고서 표가 아직 없어 지금 쓴 내용은 저장되지 않아요 — SQL 순서표 49번을 실행하면 [저장]이 켜져요. 칸 모양만 확인해 주세요.'
            : '보고서 표가 아직 없어요 — SQL 순서표 49번을 실행하면 저장·상태를 쓸 수 있어요. 지금은 ITAS 데이터로 계산한 미리보기예요([수정]으로 칸 모양은 볼 수 있어요).'}
        </div>
      ) : null}
      {reportsTable === 'error' && editing ? <div className="opr-band bad">보고서 표를 읽지 못해 지금은 저장할 수 없어요 — 잠시 뒤 새로 고쳐 주세요.</div> : null}
      {noName ? <div className="opr-band warn">업체명이 없는 접수 묶음이에요 — 보고서를 만들 수 없어요. ITAS 접수에서 업체명을 확인해 주세요.</div> : null}
      {auto.company.flag === 'unclear' && !noName ? (
        <div className="opr-band warn">업체 이름이 짧거나 일반적인 말이라 같은 업체인지 확인이 필요해요(자동 초안 만들기에서는 빠져요). 확인 뒤 이 화면에서 직접 만들 수 있어요.</div>
      ) : null}
      {live && report ? <div className="opr-band warn">저장된 자동 집계를 읽지 못해 지금 데이터로 다시 계산해 보여 줘요 — [자동 집계 다시 하기]를 누르면 저장돼요.</div> : null}
      {live && !report && tableReady && !noName ? <div className="opr-band info">아직 저장하지 않은 미리보기예요(지금 ITAS 데이터로 계산). [초안 만들기]나 [수정]을 누르면 저장돼요.</div> : null}
      {status === 'final' ? <div className="opr-band good">확정된 보고서예요 — 자동 집계가 바꾸지 않아요. 고치려면 [확정 풀기].</div> : null}
      {auto.company.names.length > 1 ? <div className="opr-detail-meta">같은 업체로 묶은 이름: {auto.company.names.join(' · ')}</div> : null}
      {report ? (
        <div className="opr-detail-meta">
          만든 사람 {report.createdBy || '—'}
          {report.createdVia === 'cron' ? '(매월 자동)' : ''} · 마지막 수정 {report.updatedBy || '—'} {kstWhen(report.updatedAt)}
          {report.reviewedBy ? ` · 검토 ${report.reviewedBy} ${kstWhen(report.reviewedAt)}` : ''}
          {report.finalizedBy ? ` · 확정 ${report.finalizedBy} ${kstWhen(report.finalizedAt)}` : ''} · 자동 집계 {kstWhen(auto.computedAt)}
        </div>
      ) : null}

      <div className="opr-paper-wrap">
        <OpsReportPaper auto={auto} manual={manualShown} companyName={companyName} period={period} writtenOn={writtenOn} slots={slots} />
      </div>
    </div>
  );
}
