'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createBlankOpsReport, createOneOpsReport, refreshOpsReport, saveOpsReport, setOpsReportStatus } from '@/app/ops-report/actions';
import { autoConclusion } from '@/lib/opsReport/aggregate';
import { BLANK_NONE, blankTickets, isBlank } from '@/lib/opsReport/blank';
import { isCompanyKey } from '@/lib/customerEnv/rules';
import { NO_NAME_KEY } from '@/lib/opsReport/company';
import { canFix, finalOf, GAP_LABEL, hasGap, isCurrent, LINE_STATE_LABEL, type OpsGap } from '@/lib/opsReport/lines';
import { areaAutoText, areaNextOf, areaNoteOf, autoTextOf, dateDot, envAreaOf, NO_CHECK_TEXT, textOf, type TextKey } from '@/lib/opsReport/paperText';
import { isMonthPeriod, periodLabel } from '@/lib/opsReport/period';
import { keepSections } from '@/lib/opsReport/sections';
import {
  OPS_AREA_STATUS_LABEL,
  OPS_AREA_STATUS_ORDER,
  OPS_AREAS,
  OPS_COUNT_MAX,
  OPS_NOTE_MAX,
  OPS_REASON_MAX,
  OPS_SEND_LABEL,
  OPS_STATUS_LABEL,
  OPS_TEXT_MAX,
  type OpsAreaKey,
  type OpsAreaStatus,
  type OpsAssetKey,
  type OpsAuto,
  type OpsManual,
  type OpsReportRecord,
  type OpsReportStatus,
  type OpsSavingKey,
  type OpsWriteResult,
} from '@/lib/opsReport/types';
import { SAVING_LABEL } from '@/lib/opsReport/saving';
import OpsAssetDrawer from './OpsAssetDrawer';
import { assetLabel } from './OpsChangeList';
import { NameField, reachFail, useRememberedBy } from './OpsDrawer';
import OpsLinesDrawer, { type LinesTab } from './OpsLinesDrawer';
import OpsProposalDrawer from './OpsProposalDrawer';
import OpsSavingDrawer from './OpsSavingDrawer';
import OpsReportPaper, { type OpsPaperSlots, type OpsPaperTools } from './OpsReportPaper';
import OpsSendDrawer from './OpsSendDrawer';
import './opsReport.css';

/**
 * IT 운영 보고서 상세(/ops-report/view?c=&p=) — 종이 보기 · 수정(담당자 칸) · 상태(초안 → 검토 완료 → 확정, 확정 풀기는 사유와 함께) · 전송 기록·변경 이력 창 · 자동 집계 다시 하기 · PDF(새 탭 인쇄 페이지).
 * - 단추 줄 = 견본(2026-12-16 5차) "고객 제출용 월간 보고서" [수정][수정 저장][검토 완료][확정][PDF 출력] — 늘 다섯 개가 보이고 지금 못 누르는 것은 흐리게(까닭은 title). 나머지는 그 아래 줄.
 * - 저장된 보고서가 없으면 지금 데이터로 계산한 미리보기 — [초안 만들기] 또는 [수정]을 누르면 그때 저장.
 * - 수정 = 종이의 칸 자리에 입력칸. 저절로 채운 글(점검·접수)은 입력칸에 미리 들어 있고, 고치면 담당자 글로 저장([자동 글로]·[점검 내용으로]로 되돌림).
 *   자동 숫자(ITAS·임대리스트)는 그대로 보임.
 * - 관리 자산 변동 현황·고객 맞춤 IT 개선 제안은 그 상자의 [수정] → 오른쪽 편집 창에서만 고침(사유·변경 이력 — 2026-12-17). 본문을 수정하는 중에도 열 수 있고 쓰던 글은 그대로(그때는 자산 숫자를 눌러도 열림).
 *   창은 누르면 바로 열리고, 저장된 보고서가 없으면 [저장]할 때 초안부터 만듦(여는 것만으로는 아무것도 안 씀).
 * - 상세 이력 보정(2026-12-17): 자동으로 취합한 접수·자산 줄에 추가·수정·제외·복원하는 창. 화면의 숫자와 글은 모두 보정을 반영한 값(auto = finalOf(rawAuto, 보정)) —
 *   보정한 뒤 원본이 바뀐 줄이 있으면 띠로 알리고, 확인하기 전에는 확정이 안 됨(서버도 막음).
 * - 통합 보고서(2026-12-21): 지점 구성이 바뀌었으면 확정 전 보고서는 서버가 여는 김에 다시 취합(initialRenewed why 'branches'), 못 했거나 확정본이면 띠로 밝힘.
 *   묶인 지점으로 열면(memberOf) 그 지점 접수만 보여 주고 초안 만들기를 막고 통합 보고서로 가는 길을 줌.
 * - 예전 부록 모양으로 저장된 보고서: 확정 전이면 서버가 여는 김에 새 부록으로 취합해 저장하고(initialRenewed) 띠로 알림. 못 바꿨거나 확정본이면 예전 부록이라고 띠로 밝힘(2026-12-17 — 아무 말 없이 예전 부록이 나와 '반영 안 됨'으로 보였음).
 * - 보고서가 바뀌면 router.refresh() — 목록에 갔다가 '뒤로' 왔을 때 브라우저가 기억한 옛 값이 나오지 않게.
 * - 보고서 표(SQL 49)가 없으면 [수정]은 칸만 써 볼 수 있고 [수정 저장]은 막힘(띠로 알림).
 * - 저장이 겹치면(rev 다름) 내가 쓴 글은 입력칸에 그대로 두고 새 번호만 받아 옴 → 확인 뒤 다시 저장.
 * - 이름: 로그인 이름이 있으면 서버가 그것을, 없으면 이 칸(브라우저에 기억 — it_ops_report_by).
 * - 빈 양식(2026-12-24): 보고서가 없으면 [빈 양식으로 작성](월간 · ITAS 없이 같은 디자인). 빈 양식 보고서는 [자동 집계 다시 하기]가 없고,
 *   [수정] 때 기술지원·완료·진행 건수 입력칸(비우면 '미입력', 0 = 0건)이 생기며, 부록은 [상세 내역 입력]에서 한 줄씩 적음.
 *   손으로 등록한 업체(manualCompany)에 보고서가 없으면 [수정]이 자동 취합 초안을 몰래 만들지 않고 둘 중 고르라고 알림.
 */

type Msg = { kind: 'ok' | 'err'; text: string } | null;

type Props = {
  companyKey: string;
  period: string;
  initialReport: OpsReportRecord | null;
  initialAuto: OpsAuto;
  initialLive: boolean;
  initialEnvNewer: boolean;
  initialRenewed: { why: 'form' | 'branches'; diff: string } | null;
  /** 통합 보고서면 지금 묶인 지점 · 사본이 예전 구성인가 */
  group: { branches: { key: string; name: string }[]; stale: boolean } | null;
  /** 통합 보고서에 묶인 지점이면 그 통합 보고서 */
  memberOf: { key: string; name: string } | null;
  reportsTable: 'ok' | 'no_table' | 'error';
  /** ITAS 이력 없이 손으로 등록한 업체 */
  manualCompany: boolean;
  /** 등록·사용 중 — [빈 양식으로 작성]은 이때만(서버도 같은 조건) */
  activeReg: boolean;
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

/** 비교용 글자 — 칸 순서와 안 적은 칸(null·없음·빈 영역)은 무시, 빈 글자('')는 '일부러 비움'이라 다름으로 봄 */
function plain(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(plain);
  if (!v || typeof v !== 'object') return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const y = plain(x);
    if (y === null || y === undefined || (typeof y === 'object' && !Array.isArray(y) && !Object.keys(y as object).length)) continue;
    out[k] = y;
  }
  return out;
}
function sameManual(a: OpsManual, b: OpsManual): boolean {
  return JSON.stringify(plain(a)) === JSON.stringify(plain(b));
}

/** 빈 양식 숫자 칸 — 숫자만 받음, 비우면 undefined(미입력) */
const countOf = (s: string): number | undefined => {
  const d = s.replace(/[^\d]/g, '').slice(0, 6);
  return d === '' ? undefined : Math.min(OPS_COUNT_MAX, Number(d));
};

/** 영역 칸 하나 고치기 — undefined 를 주면 그 칸을 빼서 점검 내용을 따름 */
function withArea(m: OpsManual, key: OpsAreaKey, patch: { status?: OpsAreaStatus; note?: string; next?: string }): OpsManual {
  return { ...m, areas: { ...(m.areas ?? {}), [key]: { ...(m.areas?.[key] ?? {}), ...patch } } };
}

export default function OpsReportDetailView({ companyKey, period, initialReport, initialAuto, initialLive, initialEnvNewer, initialRenewed, group, memberOf, reportsTable, manualCompany, activeReg, startEdit, today }: Props) {
  const [report, setReport] = useState<OpsReportRecord | null>(initialReport);
  /** 자동 취합 사본 그대로(보정 전) — 화면에는 아래 auto(보정 반영)를 씀 */
  const [rawAuto, setAuto] = useState<OpsAuto>(initialAuto);
  const [live, setLive] = useState(initialLive);
  const [envNewer, setEnvNewer] = useState(initialEnvNewer);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<OpsManual>(initialReport?.manual ?? {});
  const [by, rememberBy] = useRememberedBy();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  /** 확정 풀기 사유 칸(null = 닫힘) · 전송 기록 창 */
  const [unlock, setUnlock] = useState<string | null>(null);
  const [history, setHistory] = useState(false);
  /** 열린 편집 창(자산 변동 · 개선 제안)과 자산 창에서 먼저 갈 칸 */
  const [section, setSection] = useState<'assets' | 'proposals' | 'saving' | null>(null);
  const [assetAt, setAssetAt] = useState<OpsAssetKey | undefined>(undefined);
  const [savingAt, setSavingAt] = useState<OpsSavingKey | undefined>(undefined);
  /** 열린 상세 이력 보정 창의 갈래 */
  const [lines, setLines] = useState<LinesTab | null>(null);
  /** 이름이 없어 거절된 횟수(이름 칸으로 옮김) */
  const [needName, setNeedName] = useState(0);
  const msgBox = useRef<HTMLDivElement>(null);
  const router = useRouter();

  const fin = useMemo(() => finalOf(rawAuto, report?.manual ?? {}), [rawAuto, report]);
  const { auto } = fin;

  const tableReady = reportsTable === 'ok';
  const noName = companyKey === NO_NAME_KEY;
  /** 빈 양식으로 작성한 보고서(ITAS 자동 취합 안 함) */
  const blank = !live && isBlank(rawAuto);
  /** 빈 양식으로 새로 만들 수 있나 — 월간 · 보고서 없음 · 통합 보고서·묶인 지점 아님 */
  const canBlank = !report && activeReg && isMonthPeriod(period) && !noName && !memberOf && !group;
  const companyName = report?.companyName || auto.company.name;
  const status: OpsReportStatus | null = report?.status ?? null;
  const dirty = editing && !sameManual(draft, report?.manual ?? {});
  const oldForm = !!report && !live && !isCurrent(rawAuto);
  /** 검토 완료한 뒤에 자동 집계가 새로 됐나 — 확정 전에 다시 보라고 알림 */
  const afterReview = status === 'reviewed' && !!report?.reviewedAt && Date.parse(rawAuto.computedAt) > Date.parse(report.reviewedAt);

  useEffect(() => {
    if (!dirty) return;
    const onBefore = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBefore);
    return () => window.removeEventListener('beforeunload', onBefore);
  }, [dirty]);

  // 알림이 화면 밖에 있으면(아래로 내려 둔 채 누름) 보이는 데로 옮김
  useEffect(() => {
    const at = msg ? msgBox.current?.getBoundingClientRect() : undefined;
    if (at && (at.top < 120 || at.bottom > window.innerHeight)) msgBox.current?.scrollIntoView({ block: 'center' });
  }, [msg]);

  const takeReport = useCallback((r: OpsReportRecord) => {
    setReport(r);
    router.refresh();
    // 편집 창이 맡은 칸은 저장된 값으로 맞춤 — 본문에 쓰던 글은 그대로
    setDraft((d) => keepSections(d, r.manual));
    if (r.auto) {
      setAuto(r.auto);
      setLive(false);
    }
  }, [router]);

  /** 실패 결과 처리 — 다시 읽은 보고서가 오면 번호(rev)·상태만 받음(쓰던 글은 그대로) */
  const failed = useCallback(
    (r: Extract<OpsWriteResult, { ok: false }>) => {
      if (r.report) takeReport(r.report);
      setMsg({ kind: 'err', text: r.error });
      if (r.code === 'no_name') setNeedName((n) => n + 1);
    },
    [takeReport],
  );

  /** 저장할 보고서 — 없으면 지금 데이터로 초안을 만듦(편집 창은 [저장]할 때 부름) */
  const prepare = useCallback(async (): Promise<OpsWriteResult> => {
    if (report) return { ok: true, report };
    const r = await createOneOpsReport({ companyKey, period, by });
    if (r.ok) takeReport(r.report);
    return r;
  }, [report, companyKey, period, by, takeReport]);
  const ensureReport = useCallback(async (): Promise<OpsReportRecord | null> => {
    const r = await prepare();
    if (r.ok) return r.report;
    failed(r);
    return null;
  }, [prepare, failed]);

  const run = useCallback(async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setMsg(null);
    try {
      await fn();
    } catch (err) {
      setMsg({ kind: 'err', text: reachFail(err, '쓴 글은 그대로 있어요') });
    } finally {
      setBusy(null);
    }
  }, []);

  const onCreate = () =>
    run('create', async () => {
      const r = await ensureReport();
      if (r) setMsg({ kind: 'ok', text: '초안을 만들었어요' });
    });

  const onCreateBlank = () =>
    run('blank', async () => {
      if (!window.confirm(`${companyName} · ${periodLabel(period)} 보고서를 빈 양식으로 만들까요?\n\nITAS 접수·임대리스트·고객 환경 점검을 읽지 않고, 숫자·글·상세 내역을 모두 직접 적어요(안 적은 칸은 '미입력'). 같은 달에는 보고서를 하나만 만들 수 있어요.`)) return;
      const r = await createBlankOpsReport({ companyKey, period, by });
      if (!r.ok) {
        failed(r);
        return;
      }
      takeReport(r.report);
      setDraft(r.report.manual);
      setMsg({ kind: 'ok', text: '빈 양식으로 만들었어요 — [수정]으로 숫자·글을, [상세 내역 입력]으로 기술지원·관리 자산 줄을 적어 주세요' });
    });

  const onEdit = () => {
    // 손으로 등록한 업체에 보고서가 없으면 자동 취합 초안을 몰래 만들지 않음 — 둘 중 고르게
    if (!report && manualCompany && tableReady) {
      setMsg({ kind: 'err', text: 'ITAS 이력 없이 등록한 업체예요 — 먼저 [빈 양식으로 작성]이나 [초안 만들기](ITAS 자동 취합)를 골라 주세요' });
      return;
    }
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

  const openSection = (k: 'assets' | 'proposals' | 'saving', at?: OpsAssetKey) => {
    setMsg(null);
    setAssetAt(at);
    setSavingAt(undefined);
    setSection(k);
  };
  /** 업무시간·비용 절감 편집 창 — at = 먼저 갈 칸(본문 숫자를 눌러 열었을 때) */
  const openSaving = (at?: OpsSavingKey) => {
    setMsg(null);
    setSavingAt(at);
    setSection('saving');
  };

  const openLines = (t: LinesTab) => {
    setMsg(null);
    setLines(t);
  };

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

  const onStatus = (to: OpsReportStatus, reason = '') => {
    if (!report) return;
    if (dirty) {
      setMsg({ kind: 'err', text: '고친 내용을 먼저 저장하거나 취소해 주세요' });
      return;
    }
    if (to === 'final' && fin.issues) {
      setMsg({ kind: 'err', text: `보정한 뒤 자동 취합 원본이 바뀐 이력이 ${fin.issues}건 있어요 — [상세 이력 보정]에서 확인한 뒤 확정해 주세요` });
      return;
    }
    const gaps = (Object.keys(GAP_LABEL) as OpsGap[]).map((g) => ({ g, n: fin.lines.filter((x) => hasGap(x, g)).length })).filter((x) => x.n);
    const left = canFix(rawAuto) && gaps.length ? `부록 1에 아직 비어 있는 칸이 있어요 — ${gaps.map((x) => `${GAP_LABEL[x.g]} ${x.n}건`).join(' · ')}. 고객 PDF 에도 '확인 필요'·'미기록'으로 나가요.\n\n` : '';
    if (to === 'final' && !window.confirm(`${left}확정하면 글과 숫자를 더 고칠 수 없어요(고치려면 사유를 적고 확정 풀기).\n발송 대상 업체면 전송 상태가 '전송 대기'로 바뀌어요. 고객에게 저절로 보내지는 않아요.\n\n확정할까요?`)) return;
    void run('status', async () => {
      const r = await setOpsReportStatus({ id: report.id, rev: report.rev, to, by, reason });
      if (!r.ok) {
        failed(r);
        return;
      }
      takeReport(r.report);
      setDraft(r.report.manual);
      setEditing(false);
      setUnlock(null);
      setMsg({ kind: 'ok', text: `${OPS_STATUS_LABEL[r.report.status]}(으)로 바꿨어요${r.report.send.status === 'waiting' ? ' — 전송 대기예요' : ''}` });
    });
  };

  const refresh = async (id: string): Promise<OpsWriteResult> => {
    const r = await refreshOpsReport({ id });
    if (r.report) takeReport(r.report);
    if (r.ok) setEnvNewer(false);
    return r;
  };
  const onRefresh = () =>
    run('refresh', async () => {
      if (!report) return;
      const r = await refresh(report.id);
      if (!r.ok) {
        failed(r);
        return;
      }
      setMsg({ kind: 'ok', text: `지금 ITAS 접수·임대리스트·고객 환경 점검으로 다시 채웠어요(담당자 글${r.report.manual.fixes ? '과 상세 이력 보정' : ''}은 그대로)` });
    });

  const printHref = `/ops-report/print?c=${encodeURIComponent(companyKey)}&p=${encodeURIComponent(period)}&print=1`;
  const onPdf = () => {
    if (dirty && !window.confirm('저장하지 않은 내용은 PDF 에 안 나와요. 그래도 열까요?')) return;
    window.open(printHref, '_blank', 'noopener');
  };

  // ───────── 수정 칸(종이의 칸 자리에 끼움) ─────────
  const writtenOn = kstYmdOf(report?.updatedAt) || today;
  const slots: OpsPaperSlots | undefined = useMemo(() => {
    if (!editing) return undefined;
    const put = (patch: Partial<OpsManual>) => setDraft((d) => ({ ...d, ...patch }));
    /** ITAS 접수로 만든 문장 넣기 — 비었으면 넣고, 글이 있으면 아래에 붙임 */
    const addText = (k: TextKey, v: string) =>
      setDraft((d) => {
        const cur = textOf(k, auto, d).replace(/\s+$/, '');
        return { ...d, [k]: cur ? `${cur}\n${v}` : v };
      });
    /** 글 칸 — 담당자가 안 썼으면 저절로 만든 글(점검·접수)이 들어 있음 */
    const textBox = (k: TextKey, opts: { label: string; placeholder: string; hint: string; suggest?: string }): ReactNode => {
      const own = draft[k] !== undefined;
      const made = autoTextOf(k, auto, draft);
      const shown = textOf(k, auto, draft);
      const suggest = opts.suggest && !shown.includes(opts.suggest) ? opts.suggest : '';
      return (
        <div className="opr-edit-list">
          <textarea
            className="opr-textarea"
            aria-label={opts.label}
            maxLength={OPS_TEXT_MAX}
            placeholder={opts.placeholder}
            rows={Math.min(14, Math.max(2, shown.split('\n').length))}
            value={shown}
            onChange={(e) => put({ [k]: e.target.value })}
          />
          <div className="opr-ref-head">
            <span className="opr-count">{!own && made ? '저절로 채운 글 — 고치면 담당자 글로 저장돼요' : opts.hint}</span>
            <span className="opr-ref-btns">
              {own && made ? (
                <button type="button" onClick={() => put({ [k]: undefined })} title={made}>
                  자동 글로
                </button>
              ) : null}
              {suggest ? (
                <button type="button" onClick={() => addText(k, suggest)} title={suggest}>
                  접수 문장 넣기
                </button>
              ) : null}
            </span>
          </div>
        </div>
      );
    };
    const areaStatus: OpsPaperSlots['areaStatus'] = {};
    const areaNote: OpsPaperSlots['areaNote'] = {};
    const areaNext: OpsPaperSlots['areaNext'] = {};
    for (const a of OPS_AREAS) {
      const own = draft.areas?.[a.key] ?? {};
      const env = envAreaOf(auto, a.key);
      const checked = env && env.status !== '미확인';
      const autoText = areaAutoText(auto, a.key, draft);
      areaStatus[a.key] = (
        <select
          className="opr-edit-select"
          aria-label={`${a.label} 상태`}
          value={own.status ?? ''}
          onChange={(e) => setDraft((d) => withArea(d, a.key, { status: (e.target.value || undefined) as OpsAreaStatus | undefined }))}
        >
          <option value="">{checked ? `${OPS_AREA_STATUS_LABEL[env.status]}(점검)` : OPS_AREA_STATUS_LABEL.미확인}</option>
          {OPS_AREA_STATUS_ORDER.filter((s) => checked || s !== '미확인' || own.status === s).map((s) => (
            <option key={s} value={s}>
              {OPS_AREA_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
      );
      areaNote[a.key] = (
        <>
          {autoText || own.note !== undefined || own.next !== undefined ? (
            <span className="opr-auto-line">
              {autoText ? `자동: ${autoText}` : ''}
              {env && (own.note !== undefined || own.next !== undefined) ? (
                <button type="button" onClick={() => setDraft((d) => withArea(d, a.key, { note: undefined, next: undefined }))}>
                  점검 내용으로
                </button>
              ) : null}
            </span>
          ) : null}
          <input
            className="opr-edit-input"
            aria-label={`${a.label} 확인 내용`}
            maxLength={OPS_NOTE_MAX}
            placeholder={blank ? BLANK_NONE : NO_CHECK_TEXT}
            value={areaNoteOf(auto, draft, a.key)}
            // 점검 글이 있는 칸을 지우면 '일부러 비움', 점검 글이 없으면 안 적은 것으로
            onChange={(e) => setDraft((d) => withArea(d, a.key, { note: e.target.value || (env?.content ? '' : undefined) }))}
          />
        </>
      );
      areaNext[a.key] = (
        <input
          className="opr-edit-input"
          aria-label={`${a.label} 다음 조치`}
          maxLength={OPS_NOTE_MAX}
          placeholder="다음 조치"
          value={areaNextOf(auto, draft, a.key)}
          onChange={(e) => setDraft((d) => withArea(d, a.key, { next: e.target.value }))}
        />
      );
    }

    const oneItem = "한 줄 = 한 항목 · 설명은 다음 줄을 '-'로 시작";
    // 빈 양식 — 기술지원 접수·완료·진행 건수(비우면 '미입력' → 부록 1 에 적은 줄이 있으면 그 줄로 셈)
    const counted = blank ? blankTickets(auto, {}) : null;
    const numBox = (k: 'ticketTotal' | 'ticketDone' | 'ticketOpen', label: string, from: number | null) => (
      <input
        className="opr-edit-input opr-edit-num"
        inputMode="numeric"
        aria-label={label}
        maxLength={6}
        placeholder={from === null ? BLANK_NONE : String(from)}
        title={from === null ? `비우면 '${BLANK_NONE}' — 실제로 0건이면 0을 적어 주세요` : `비우면 부록 1 에 적은 줄로 센 ${from}건`}
        value={draft[k] ?? ''}
        onChange={(e) => put({ [k]: countOf(e.target.value) })}
      />
    );
    const tickets = counted
      ? {
          ticketTotal: <span className="opr-num-wrap">{numBox('ticketTotal', '기술지원 건수', counted.received)}건</span>,
          ticketDoneOpen: (
            <span className="opr-num-wrap">
              {numBox('ticketDone', '완료 건수', counted.done)} / {numBox('ticketOpen', '진행 건수', counted.open)}
            </span>
          ),
        }
      : {};
    return {
      ...tickets,
      reportDate: (
        <input
          className="opr-edit-input opr-edit-date"
          type="date"
          aria-label="보고일"
          value={draft.reportDate || writtenOn}
          onChange={(e) => put({ reportDate: e.target.value })}
          title={`비우면 마지막 저장일(${dateDot(writtenOn)})`}
        />
      ),
      conclusion: textBox('conclusion', {
        label: '운영 결론',
        placeholder: '예: IT 운영은 전반적으로 안정적입니다. SSD 상태와 백업 복구 시험에 추가 확인이 필요합니다.',
        hint: '고객이 가장 먼저 읽는 한두 문장',
        suggest: blank ? undefined : autoConclusion(auto),
      }),
      areaStatus,
      areaNote,
      areaNext,
      issues: textBox('issues', { label: '관리 필요사항', placeholder: '예:\nPC-05 SSD 상태 추가 점검 필요\nNAS 복구 시험 결과 확인 필요', hint: oneItem }),
      plan: textBox('plan', { label: '조치 계획', placeholder: '예:\nSSD 상태 재점검\n백업 복원 시험 일정 협의', hint: oneItem }),
      assetNote: (
        <textarea
          className="opr-textarea short"
          aria-label="자산 변동 메모"
          maxLength={OPS_TEXT_MAX}
          placeholder="자산 변동 메모(예: 노트북 2대 신규 지급)"
          value={draft.assetNote ?? ''}
          onChange={(e) => put({ assetNote: e.target.value || undefined })}
        />
      ),
    };
  }, [editing, draft, auto, writtenOn, blank]);

  const env = auto.env;
  const envHref = isCompanyKey(companyKey) ? `/customer-env?${new URLSearchParams({ c: companyKey, n: companyName }).toString()}` : '';
  const envLink = envHref ? (
    <a href={envHref} target="_blank" rel="noopener">
      고객 환경 파악 열기
    </a>
  ) : null;
  const manualShown = editing ? draft : (report?.manual ?? {});
  const canWrite = tableReady && !noName;
  // 통합 보고서에 묶인 지점은 따로 보고서를 만들지 않음 — 예전에 따로 저장된 보고서는 고칠 수 있음
  const canEdit = !noName && status !== 'final' && !(memberOf && !report);
  /** 저장된 사본의 지점 구성이 지금 등록과 다른가(지점 열쇠·이름 — 다시 취합하면 맞춰짐) */
  const stampOf = (list: readonly { key: string; name: string }[] | undefined) => (list ?? []).map((b) => `${b.key}=${b.name}`).sort().join('|');
  const groupStale = !live && !!report && !!group && stampOf(group.branches) !== stampOf(rawAuto.branches);
  const isBusy = busy !== null;
  const tool = (k: 'assets' | 'proposals' | 'saving', label: string) => (
    <button type="button" className="opr-mini opr-noprint" aria-label={`${label} ${status === 'final' ? '변경 이력' : '수정'}`} disabled={isBusy || !canWrite} onClick={() => openSection(k)} title={!tableReady ? '보고서 표(SQL 순서표 49)가 생기면 고칠 수 있어요' : status === 'final' ? '확정한 보고서는 이력만 볼 수 있어요' : ''}>
      {status === 'final' ? '변경 이력' : '수정'}
    </button>
  );
  const linesTool = (t: LinesTab, label: string) =>
    blank ? (
      <button type="button" className="opr-mini opr-noprint" aria-label={`${label} 상세 내역 ${status === 'final' ? '보기' : '입력'}`} disabled={isBusy || !canWrite} onClick={() => openLines(t)} title="행을 추가·수정·삭제해요(이 보고서에만 저장)">
        {status === 'final' ? '상세 내역' : '상세 내역 입력'}
      </button>
    ) : (
      <button type="button" className="opr-mini opr-noprint" aria-label={`${label} 상세 이력 ${status === 'final' ? '보정 내역' : '보정'}`} disabled={isBusy || !canWrite} onClick={() => openLines(t)} title={!tableReady ? '보고서 표(SQL 순서표 49)가 생기면 고칠 수 있어요' : '빠진 이력은 추가하고 틀린 것은 수정·제외해요(원본은 그대로)'}>
        {status === 'final' ? '보정 내역' : '상세 이력 보정'}
      </button>
    );
  const editOpen = (label: string, text: string, onClick: () => void, title: string) => (
    <button type="button" className="opr-edit-open" aria-label={`${label} ${text} — 고치기`} disabled={isBusy} onClick={onClick} title={title}>
      {text}
      <small>수정</small>
    </button>
  );
  const tools: OpsPaperTools = {
    tickets: linesTool('ticket', '기술지원'),
    assetList: linesTool('asset', '관리 자산 목록'),
    editTickets: editing && canWrite && canEdit && !blank ? (text) => editOpen('기술지원', text, () => openLines('ticket'), '눌러서 접수 이력을 추가·수정·제외해요') : undefined,
    assets: (
      <span className="opr-box-btns">
        {linesTool('asset', '관리 자산')}
        {tool('assets', '관리 자산 변동 현황')}
      </span>
    ),
    proposals: tool('proposals', '고객 맞춤 IT 개선 제안'),
    saving: tool('saving', '업무시간·비용 절감 추정 산정'),
    editSaving: editing && canWrite && canEdit ? (key, text) => editOpen(SAVING_LABEL[key], text, () => openSaving(key), '눌러서 값과 사유를 적어요 — 바로 다시 계산돼요') : undefined,
    edit:
      editing && canWrite && canEdit
        ? (key, text) => editOpen(assetLabel(key, period), text, () => openSection('assets', key), '눌러서 수량과 사유를 적어요')
        : undefined,
  };

  const fixText = (['add', 'edit', 'drop'] as const)
    .map((s) => [LINE_STATE_LABEL[s], fin.lines.filter((x) => x.state === s).length] as const)
    .filter(([, n]) => n)
    .map(([label, n]) => `${label} ${n}`)
    .join(' · ');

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
        {report?.manageReady && (status === 'final' || report.send.tries > 0) ? <span className={`opr-pill send-${report.send.status}`}>{OPS_SEND_LABEL[report.send.status]}</span> : null}
        {canWrite ? <NameField by={by} onBy={rememberBy} need={section || lines ? 0 : needName} /> : null}
      </div>

      <section className="opr-view-box">
        <div className={`opr-view-h${editing ? ' editing' : ''}`}>
          <h3>고객 제출용 {isMonthPeriod(period) ? '월간' : '연간'} 보고서</h3>
          <div className="opr-detail-actions">
            <button type="button" className="btn btn-ghost rest" disabled={isBusy || editing || !canEdit} onClick={onEdit} title={status === 'final' ? '확정한 보고서예요 — 먼저 확정 풀기' : ''}>
              {busy === 'edit' ? '여는 중…' : '수정'}
            </button>
            <button
              type="button"
              className={`btn ${editing ? 'btn-primary' : 'btn-ghost'}`}
              disabled={isBusy || !editing || !tableReady}
              onClick={onSave}
              title={!tableReady ? '보고서 표(SQL 순서표 49)가 생기면 저장돼요' : editing ? '' : '수정을 누른 뒤 저장할 수 있어요'}
            >
              {busy === 'save' ? '저장 중…' : '수정 저장'}
            </button>
            {editing ? (
              <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={onCancel}>
                취소
              </button>
            ) : null}
            <button type="button" className="btn btn-ghost rest" disabled={isBusy || editing || !canWrite || status !== 'draft'} onClick={() => onStatus('reviewed')} title={editing ? '먼저 저장하거나 취소해 주세요' : !report ? '초안을 만든 뒤 할 수 있어요' : ''}>
              검토 완료
            </button>
            <button type="button" className="btn btn-primary rest" disabled={isBusy || editing || !canWrite || status !== 'reviewed'} onClick={() => onStatus('final')} title={status === 'final' ? '확정한 보고서예요' : editing ? '먼저 저장하거나 취소해 주세요' : status === 'reviewed' ? '' : '검토 완료한 뒤 확정할 수 있어요'}>
              확정
            </button>
            <button type="button" className="btn btn-ghost" onClick={onPdf}>
              PDF 출력
            </button>
          </div>
        </div>
        {!editing && (report || canWrite) ? (
          <div className="opr-view-more">
            {!report ? (
              <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={onCreate} title="지금 ITAS 접수·임대리스트·고객 환경 점검으로 채운 초안">
                {busy === 'create' ? '만드는 중…' : canBlank ? '초안 만들기(자동 취합)' : '초안 만들기'}
              </button>
            ) : null}
            {canBlank && canWrite ? (
              <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={onCreateBlank} title="ITAS 없이 같은 디자인의 빈 보고서 — 숫자·글·상세 내역을 직접 적어요">
                {busy === 'blank' ? '만드는 중…' : '빈 양식으로 작성'}
              </button>
            ) : null}
            {status === 'reviewed' ? (
              <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={() => onStatus('draft')}>
                초안으로
              </button>
            ) : null}
            {status === 'final' ? (
              <button type="button" className="btn btn-ghost" disabled={isBusy || unlock !== null} onClick={() => setUnlock('')}>
                확정 풀기
              </button>
            ) : null}
            {canWrite && blank ? (
              <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={() => openLines('ticket')} title="부록 1·2 의 줄을 추가·수정·삭제">
                {status === 'final' ? '상세 내역' : '상세 내역 입력'}
              </button>
            ) : null}
            {canWrite && !blank ? (
              <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={() => openLines('ticket')} title="자동으로 취합한 접수·자산 이력에 추가·수정·제외·복원 — 원본은 그대로">
                {status === 'final' ? '상세 이력 보정 내역' : '상세 이력 보정'}
                {fin.issues && status !== 'final' ? `(확인 ${fin.issues})` : ''}
              </button>
            ) : null}
            {report && status !== 'final' && !blank ? (
              <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={onRefresh} title="지금 ITAS 접수·임대리스트·고객 환경 점검으로 다시 채움 — 담당자 글은 그대로">
                {busy === 'refresh' ? '세는 중…' : '자동 집계 다시 하기'}
              </button>
            ) : null}
            {report?.manageReady ? (
              <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={() => setHistory(true)}>
                전송·변경 이력
              </button>
            ) : null}
          </div>
        ) : null}

        {msg ? (
          <div className={`opr-msg ${msg.kind}`} role="status" ref={msgBox}>
            {msg.text}
          </div>
        ) : null}
        {reportsTable === 'no_table' ? (
          <div className="opr-band warn">
            {editing
              ? '보고서 표가 아직 없어 지금 쓴 내용은 저장되지 않아요 — SQL 순서표 49번을 실행하면 [수정 저장]이 켜져요. 칸 모양만 확인해 주세요.'
              : '보고서 표가 아직 없어요 — SQL 순서표 49번을 실행하면 저장·상태를 쓸 수 있어요. 지금은 ITAS 접수와 고객 환경 점검으로 채운 미리보기예요([수정]으로 칸 모양은 볼 수 있어요).'}
          </div>
        ) : null}
        {reportsTable === 'error' && editing ? <div className="opr-band bad">보고서 표를 읽지 못해 지금은 저장할 수 없어요 — 잠시 뒤 새로 고쳐 주세요.</div> : null}
        {noName ? <div className="opr-band warn">업체명이 없는 접수 묶음이에요 — 보고서를 만들 수 없어요. ITAS 접수에서 업체명을 확인해 주세요.</div> : null}
        {auto.company.flag === 'unclear' && !noName ? (
          <div className="opr-band warn">업체 이름이 짧거나 일반적인 말이라 같은 업체인지 확인이 필요해요. 맞는 업체인지 ITAS 접수를 확인한 뒤 쓰세요.</div>
        ) : null}
        {live && report ? <div className="opr-band warn">저장된 자동 집계를 읽지 못해 지금 데이터로 다시 계산해 보여 줘요 — [자동 집계 다시 하기]를 누르면 저장돼요.</div> : null}
        {live && !report && tableReady && !noName ? (
          <div className="opr-band info">
            {manualCompany
              ? 'ITAS 이력 없이 등록한 업체예요 — 아직 보고서가 없어요. [빈 양식으로 작성]을 누르면 같은 디자인의 빈 보고서에 직접 적을 수 있어요([초안 만들기]는 ITAS 자동 취합).'
              : `아직 저장하지 않은 미리보기예요(지금 ITAS 데이터로 계산). [초안 만들기]나 [수정]을 누르면 저장돼요.${canBlank ? ' ITAS 데이터 없이 직접 쓰려면 [빈 양식으로 작성].' : ''}`}
          </div>
        ) : null}
        {blank ? (
          <div className="opr-band info">
            빈 양식으로 작성한 보고서예요 — ITAS 자동 취합을 하지 않고 담당자가 적은 값만 나가요. 안 적은 칸은 &apos;{BLANK_NONE}&apos;으로 나가고, 실제로 0건·0대면 0을 적어 주세요. 나중에 ITAS 접수가 생겨도 적은 값을 자동으로 덮어쓰지 않아요.
          </div>
        ) : null}
        {initialRenewed !== null && !oldForm ? (
          <div className="opr-band good">
            {initialRenewed.why === 'branches' ? '통합 보고서의 지점 구성이 바뀌어 지금 구성으로 다시 취합했어요' : '예전 부록으로 저장돼 있던 보고서라 새 부록으로 다시 취합했어요'}(담당자 글과 보정은 그대로)
            {initialRenewed.diff ? ` — 숫자가 바뀌었어요: ${initialRenewed.diff}` : ' — 카드 숫자는 그대로예요'}.
          </div>
        ) : null}
        {memberOf ? (
          <div className="opr-band warn">
            이 업체는 통합 보고서 「{memberOf.name}」에 묶인 지점이에요 — 이 화면은 이 지점 접수만 보여 줘요. 월간 보고서는 통합 보고서로 1개만 만들어요{report ? '(이 보고서는 묶기 전에 따로 저장된 것이라 그대로 두었어요)' : ''}.{' '}
            <Link href={`/ops-report/view?c=${encodeURIComponent(memberOf.key)}&p=${encodeURIComponent(period)}`}>통합 보고서 열기</Link>
          </div>
        ) : null}
        {groupStale && report && status !== 'final' ? (
          <div className="opr-band warn">통합 보고서의 지점 구성이 바뀌었는데 ITAS 나 임대리스트를 지금 다 읽지 못해 다시 취합하지 못했어요 — 잠시 뒤 새로 고치거나 [자동 집계 다시 하기]를 눌러 주세요. 지금 구성으로 다시 취합하기 전에는 확정할 수 없어요.</div>
        ) : null}
        {groupStale && status === 'final' ? <div className="opr-band info">확정할 때의 지점 구성이에요(PDF 도 같아요) — 지금 등록된 지점 구성과 달라요. 바꾸려면 [확정 풀기]를 해 주세요 — 풀면 지금 구성으로 다시 취합돼요.</div> : null}
        {oldForm && status !== 'final' ? <div className="opr-band warn">예전 부록으로 저장된 보고서예요 — ITAS 나 임대리스트를 지금 다 읽지 못해 새 부록으로 바꾸지 못했어요. 잠시 뒤 새로 고치거나 [자동 집계 다시 하기]를 눌러 주세요.</div> : null}
        {oldForm && status === 'final' ? <div className="opr-band info">확정할 때의 예전 부록 모양이에요(PDF 도 같아요). 새 부록으로 바꾸려면 [확정 풀기]를 해 주세요 — 풀면 바로 새 부록으로 바뀌어요.</div> : null}
        {afterReview ? <div className="opr-band warn">검토 완료한 뒤에 자동 집계가 새로 됐어요({kstWhen(rawAuto.computedAt)}) — 확정하기 전에 숫자와 부록을 한 번 더 확인해 주세요.</div> : null}
        {status === 'final' && unlock === null ? <div className="opr-band good">확정된 보고서예요 — 자동 집계가 바꾸지 않아요. 고치려면 [확정 풀기].</div> : null}
        {status === 'final' && unlock !== null ? (
          <div className="opr-band warn opr-unlock">
            <span>
              확정을 풀면 검토 완료로 돌아가고 전송 상태는 미전송이 돼요(지난 전송 기록은 남아요). 확정한 사람{report?.finalizedBy ? `(${report.finalizedBy})` : ''}이나 보고서 담당자만 풀 수 있어요.
            </span>
            <input className="opr-input" aria-label="확정을 푸는 사유" autoFocus maxLength={OPS_REASON_MAX} placeholder="사유(기록에 남아요) — 예: AS 건수 다시 확인" value={unlock} onChange={(e) => setUnlock(e.target.value)} />
            <button type="button" className="btn btn-primary" disabled={isBusy || Array.from(unlock.trim()).length < 2} onClick={() => onStatus('reviewed', unlock)}>
              확정 풀기
            </button>
            <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={() => setUnlock(null)}>
              취소
            </button>
          </div>
        ) : null}
        {fin.issues && status !== 'final' ? (
          <div className="opr-band warn">
            보정한 뒤 자동 취합 원본이 바뀐 이력이 {fin.issues}건 있어요 — 내 보정을 유지할지 원본을 따를지 고르기 전에는 확정할 수 없어요.{' '}
            <button type="button" className="opr-mini" disabled={isBusy} onClick={() => openLines(fin.lines.find((x) => x.issue)?.kind === 'ticket' ? 'ticket' : 'asset')}>
              확인하기
            </button>
          </div>
        ) : null}
        {envNewer && status !== 'final' ? (
          <div className="opr-band info">
            이 보고서를 채운 뒤 고객 환경 파악이 바뀌었어요 — {editing ? '저장한 뒤 ' : ''}[자동 집계 다시 하기]를 누르면 새 점검 내용이 들어와요(담당자 글은 그대로).
          </div>
        ) : null}
        {blank ? <div className="opr-detail-meta">빈 양식 — ITAS 접수·임대리스트·고객 환경 점검을 읽지 않았어요. 관리영역 상태·확인 내용·다음 조치는 [수정]에서 직접 적어요.</div> : null}
        {!noName && !blank ? (
          <div className="opr-detail-meta">
            {env.state === 'ok'
              ? `고객 환경 점검에서 가져옴: ${OPS_AREA_STATUS_ORDER.map((s) => `${OPS_AREA_STATUS_LABEL[s]} ${s === '미확인' ? 6 - env.areas.filter((x) => x.status !== s).length : env.areas.filter((x) => x.status === s).length}`).join(' · ')} (마지막 저장 ${kstWhen(env.updatedAt)})`
              : env.state === 'none'
                ? '고객 환경 파악에 저장한 점검이 없어 관리영역이 미점검이에요 — 점검을 저장하면 상태·확인 내용·다음 조치가 여기에 들어와요'
                : env.state === 'no_table'
                  ? '고객 환경 파악 표가 아직 없어요(SQL 순서표 52번) — 실행하고 점검을 저장하면 관리영역 상태가 여기에 들어와요'
                  : '고객 환경 파악을 못 읽어 관리영역이 비어 있어요 — 잠시 뒤 새로 고쳐 주세요'}{' '}
            {envLink}
          </div>
        ) : null}
        {rawAuto.branches?.length ? (
          <div className="opr-detail-meta">
            통합 보고서 · 지점 {rawAuto.branches.length}곳: {rawAuto.branches.map((b, i) => `${b.name}${i === 0 ? '(대표)' : ''} ${b.received}건`).join(' · ')} — 지점 추가·제외는 목록의 [+ 업체 등록] → [통합 보고서 등록]
          </div>
        ) : null}
        {auto.company.names.length > 1 ? <div className="opr-detail-meta">같은 업체로 묶은 이름: {auto.company.names.join(' · ')}</div> : null}
        {fixText ? <div className="opr-detail-meta">상세 이력 보정: {fixText} — 카드 숫자와 부록에 반영돼 있어요</div> : null}
        {report ? (
          <div className="opr-detail-meta">
            만든 사람 {report.createdBy || '—'}
            {report.createdVia === 'cron' ? '(매월 자동)' : ''} · 마지막 수정 {report.updatedBy || '—'} {kstWhen(report.updatedAt)}
            {report.reviewedBy ? ` · 검토 ${report.reviewedBy} ${kstWhen(report.reviewedAt)}` : ''}
            {report.finalizedBy ? ` · 확정 ${report.finalizedBy} ${kstWhen(report.finalizedAt)}` : ''} · {blank ? '빈 양식으로 만든 때' : '자동 집계'} {kstWhen(auto.computedAt)}
          </div>
        ) : null}

        <div className="opr-paper-wrap">
          <OpsReportPaper auto={auto} lines={fin.lines} manual={manualShown} companyName={companyName} period={period} writtenOn={writtenOn} slots={slots} tools={tools} final={status === 'final'} />
        </div>
      </section>
      {section === 'assets' ? <OpsAssetDrawer report={report} company={companyName} period={period} auto={auto} at={assetAt} by={by} onBy={rememberBy} prepare={prepare} onClose={() => setSection(null)} onChanged={takeReport} /> : null}
      {section === 'saving' ? <OpsSavingDrawer report={report} company={companyName} period={period} auto={auto} lines={fin.lines} at={savingAt} by={by} onBy={rememberBy} prepare={prepare} onClose={() => setSection(null)} onChanged={takeReport} /> : null}
      {section === 'proposals' ? <OpsProposalDrawer report={report} company={companyName} period={period} auto={auto} by={by} onBy={rememberBy} prepare={prepare} onClose={() => setSection(null)} onChanged={takeReport} /> : null}
      {lines ? (
        <OpsLinesDrawer
          report={report}
          company={companyName}
          period={period}
          auto={rawAuto}
          tab={lines}
          by={by}
          onBy={rememberBy}
          prepare={prepare}
          onRefresh={() => refresh(report!.id)}
          onClose={() => setLines(null)}
          onChanged={takeReport}
        />
      ) : null}
      {history && report ? <OpsSendDrawer reportId={report.id} by={by} onBy={rememberBy} onClose={() => setHistory(false)} onChanged={takeReport} /> : null}
    </div>
  );
}
