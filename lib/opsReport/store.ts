import 'server-only';

/**
 * IT 운영 보고서 — 우리 표 읽고 쓰기 한 곳(it_ops_reports · it_ops_report_runs — SQL 순서표 49).
 * - 표 없음 판정은 42P01/PGRST205 만(→ "SQL 49번 먼저"). 그 밖 오류는 db_error. 로그·응답엔 code 만(오류 details 엔 줄 값이 통째로 있음).
 * - 사람 수정(manual·상태)은 rev 조건(사람만 올림) — 자동 집계(auto·auto_at·company_name)는 rev 를 안 건드리고 **초안(draft)일 때만** 씀.
 *   두 쪽이 다른 칸을 쓰므로 서로의 내용을 지우지 않음. 확정(final)은 자동 집계·사람 수정 둘 다 거절(확정 풀기만).
 * - 진짜 삭제 없음.
 */
import { createAdminClient, isSupabaseConfigured, OPS_REPORT_RUNS_TABLE, OPS_REPORTS_TABLE } from '@/lib/supabase/server';
import {
  OPS_AREA_KEYS,
  OPS_AREA_STATUSES,
  OPS_COUNT_MAX,
  OPS_MINUTES_MAX,
  OPS_NAME_MAX,
  OPS_NOTE_MAX,
  OPS_PROPOSAL_PRICE_MAX,
  OPS_PROPOSAL_REASON_MAX,
  OPS_PROPOSAL_TITLE_MAX,
  OPS_PROPOSALS_MAX,
  OPS_TEXT_MAX,
  OPS_WAGE_MAX,
  type OpsAreaKey,
  type OpsAreaStatus,
  type OpsAuto,
  type OpsManual,
  type OpsProposal,
  type OpsReportRecord,
  type OpsReportStatus,
  type OpsRunBrief,
} from './types';

type Supa = ReturnType<typeof createAdminClient>;
type DbError = { code?: string | null; message?: string | null } | null | undefined;

export class OpsStoreError extends Error {
  constructor(readonly pgCode: string) {
    super('ops-report-store');
  }
}

export function isMissingTable(code: string): boolean {
  return code === '42P01' || code === 'PGRST205';
}

function check(error: DbError): void {
  if (error) throw new OpsStoreError(String(error.code ?? '?').slice(0, 12));
}

export function codeOfError(err: unknown): string {
  return err instanceof OpsStoreError ? err.pgCode : 'exception';
}

function db(): Supa {
  return createAdminClient();
}

export function storeReady(): boolean {
  return isSupabaseConfigured();
}

// ───────── 글 다듬기(서버가 화면 값을 안 믿음) ─────────

function clip(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  return Array.from(s).slice(0, max).join('');
}

/** 사람 이름(20자) — 메일·전화 꼴이면 버림(AI 구독 결제 "쓰는 분 이름"과 같은 생각 — 이름 칸에 연락처가 남지 않게) */
export function cleanName(v: unknown): string {
  const s = clip(typeof v === 'string' ? v.replace(/\s+/g, ' ') : '', OPS_NAME_MAX);
  return /@|\d{3,4}[-\s.]?\d{4}/.test(s) ? '' : s;
}

/**
 * 화면이 보낸 manual 을 정해 둔 칸만 다시 만듦(모르는 칸 버림, 글자 수 자름).
 * 요약·관리 필요·다음 달 조치·영역 글은 **빈 글자도 남김** — 칸이 없으면 점검 내용이 나오고, 빈 글자면 '일부러 비움'(types.ts OpsManual).
 */
export function cleanManual(v: unknown): OpsManual {
  const src = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const out: OpsManual = {};
  for (const k of ['conclusion', 'issues', 'plan'] as const) if (typeof src[k] === 'string') out[k] = clip(src[k], OPS_TEXT_MAX);
  const assetNote = clip(src.assetNote, OPS_TEXT_MAX);
  if (assetNote) out.assetNote = assetNote;
  for (const [k, max] of [
    ['assetTotal', OPS_COUNT_MAX],
    ['assetNew', OPS_COUNT_MAX],
    ['assetOut', OPS_COUNT_MAX],
    ['saveCases', OPS_COUNT_MAX],
    ['saveMinutes', OPS_MINUTES_MAX],
    ['hourlyWage', OPS_WAGE_MAX],
    ['remoteCount', OPS_COUNT_MAX],
    ['visitCount', OPS_COUNT_MAX],
  ] as const) {
    const n = src[k];
    if (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max) out[k] = n;
  }
  const rd = typeof src.reportDate === 'string' ? src.reportDate : '';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(rd) ? new Date(`${rd}T00:00:00Z`) : null;
  if (day && !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === rd) out.reportDate = rd;
  const areasIn = src.areas && typeof src.areas === 'object' && !Array.isArray(src.areas) ? (src.areas as Record<string, unknown>) : {};
  const areas: NonNullable<OpsManual['areas']> = {};
  for (const key of OPS_AREA_KEYS) {
    const a = areasIn[key];
    if (!a || typeof a !== 'object' || Array.isArray(a)) continue;
    const aa = a as Record<string, unknown>;
    const one: NonNullable<(typeof areas)[OpsAreaKey]> = {};
    if (OPS_AREA_STATUSES.includes(aa.status as OpsAreaStatus)) one.status = aa.status as OpsAreaStatus;
    if (typeof aa.note === 'string') one.note = clip(aa.note, OPS_NOTE_MAX);
    if (typeof aa.next === 'string') one.next = clip(aa.next, OPS_NOTE_MAX);
    if (Object.keys(one).length) areas[key] = one;
  }
  if (Object.keys(areas).length) out.areas = areas;
  if (Array.isArray(src.proposals)) {
    const list: OpsProposal[] = [];
    for (const x of src.proposals.slice(0, OPS_PROPOSALS_MAX)) {
      const p = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
      const one = { title: clip(p.title, OPS_PROPOSAL_TITLE_MAX), reason: clip(p.reason, OPS_PROPOSAL_REASON_MAX), price: clip(p.price, OPS_PROPOSAL_PRICE_MAX) };
      if (one.title || one.reason) list.push(one);
    }
    out.proposals = list;
    // 승인은 담당자가 본 제안이 저장될 때만(목록 없이 승인만 오면 버림 — 나중에 바뀐 점검 내용이 승인된 것처럼 나가지 않게)
    if (src.proposalsOk === true && list.length) out.proposalsOk = true;
  }
  return out;
}

/** DB 에서 읽은 auto 를 확인(모양이 다르면 null — 화면이 "다시 집계" 안내). 자산번호 목록은 떼고 돌려줌(화면으로 안 보냄) */
function parseAuto(v: unknown): OpsAuto | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const a = v as Partial<OpsAuto>;
  if (a.v !== 2 || !a.counts || !Array.isArray(a.areas) || !Array.isArray(a.tickets) || !a.assets || !a.company || !a.env) return null;
  return withoutCodes(a as OpsAuto);
}

export function withoutCodes(a: OpsAuto): OpsAuto {
  const out = { ...a };
  delete out.assetCodes;
  return out;
}
// ───────── 보고서 ─────────

type ReportRow = {
  id: string;
  company_key: string;
  company_name: string;
  period: string;
  status: string;
  auto: unknown;
  auto_at: string | null;
  manual: unknown;
  rev: number;
  created_via: string;
  created_by: string;
  updated_by: string;
  reviewed_by: string;
  reviewed_at: string | null;
  finalized_by: string;
  finalized_at: string | null;
  created_at: string;
  updated_at: string;
};
const REPORT_COLS =
  'id, company_key, company_name, period, status, auto, auto_at, manual, rev, created_via, created_by, updated_by, reviewed_by, reviewed_at, finalized_by, finalized_at, created_at, updated_at';

function statusOf(v: string): OpsReportStatus {
  return v === 'reviewed' || v === 'final' ? v : 'draft';
}

function toRecord(r: ReportRow): OpsReportRecord {
  return {
    id: r.id,
    companyKey: r.company_key,
    companyName: r.company_name ?? '',
    period: r.period,
    status: statusOf(r.status),
    auto: parseAuto(r.auto),
    autoAt: r.auto_at,
    manual: cleanManual(r.manual),
    rev: Number(r.rev) || 0,
    createdVia: r.created_via === 'cron' ? 'cron' : 'manual',
    createdBy: r.created_by ?? '',
    updatedBy: r.updated_by ?? '',
    reviewedBy: r.reviewed_by ?? '',
    reviewedAt: r.reviewed_at,
    finalizedBy: r.finalized_by ?? '',
    finalizedAt: r.finalized_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export type ReportBrief = { id: string; companyKey: string; companyName: string; status: OpsReportStatus; updatedAt: string };

/** 기간 안 보고서 짧게(목록·초안 만들기용 — auto·manual 안 읽음) */
export async function listReportBriefs(period: string): Promise<ReportBrief[]> {
  const out: ReportBrief[] = [];
  for (let start = 0; start < 10_000; start += 1000) {
    const { data, error } = await db()
      .from(OPS_REPORTS_TABLE)
      .select('id, company_key, company_name, status, updated_at')
      .eq('period', period)
      .order('company_key')
      .range(start, start + 999);
    check(error);
    const rows = (data ?? []) as unknown as { id: string; company_key: string; company_name: string; status: string; updated_at: string }[];
    for (const r of rows) out.push({ id: r.id, companyKey: r.company_key, companyName: r.company_name ?? '', status: statusOf(r.status), updatedAt: r.updated_at });
    if (rows.length < 1000) break;
  }
  return out;
}

export type PrevAssets = { totalOnly: boolean; total: number; desktop: number; laptop: number; monitor: number; codes: string[] | null };

/**
 * 앞 기간 보고서들의 관리 자산(auto->assets · auto->assetCodes · manual->assetTotal 세 칸만 — 변동 비교).
 * 담당자가 적은 수(manual)가 있으면 그것이 우선(합계만 — totalOnly), 없으면 임대리스트로 센 수.
 */
export async function readPrevAssets(period: string, keys: readonly string[]): Promise<Map<string, PrevAssets>> {
  const out = new Map<string, PrevAssets>();
  for (let i = 0; i < keys.length; i += 150) {
    const part = keys.slice(i, i + 150);
    if (!part.length) continue;
    const { data, error } = await db()
      .from(OPS_REPORTS_TABLE)
      .select('company_key, assets:auto->assets, codes:auto->assetCodes, manual_total:manual->assetTotal')
      .eq('period', period)
      .in('company_key', part);
    check(error);
    for (const r of (data ?? []) as unknown as { company_key: string; assets: unknown; codes: unknown; manual_total: unknown }[]) {
      const mt = r.manual_total;
      if (typeof mt === 'number' && Number.isInteger(mt) && mt >= 0) {
        out.set(r.company_key, { totalOnly: true, total: mt, desktop: 0, laptop: 0, monitor: 0, codes: null });
        continue;
      }
      const a = r.assets as OpsAuto['assets'] | null;
      if (a && typeof a === 'object' && a.state === 'ok') {
        out.set(r.company_key, { totalOnly: false, total: a.total, desktop: a.desktop, laptop: a.laptop, monitor: a.monitor, codes: Array.isArray(r.codes) ? r.codes.filter((x): x is string => typeof x === 'string') : null });
      }
    }
  }
  return out;
}

export async function readReport(companyKey: string, period: string): Promise<OpsReportRecord | null> {
  const { data, error } = await db().from(OPS_REPORTS_TABLE).select(REPORT_COLS).eq('company_key', companyKey).eq('period', period).maybeSingle();
  check(error);
  return data ? toRecord(data as unknown as ReportRow) : null;
}

export async function readReportById(id: string): Promise<OpsReportRecord | null> {
  const { data, error } = await db().from(OPS_REPORTS_TABLE).select(REPORT_COLS).eq('id', id).maybeSingle();
  check(error);
  return data ? toRecord(data as unknown as ReportRow) : null;
}

/** 새 초안 — 같은 업체·같은 기간이 이미 있으면 null(겹침 막기 유일 열쇠 23505) */
export async function insertReport(input: {
  companyKey: string;
  companyName: string;
  period: string;
  auto: OpsAuto;
  via: 'manual' | 'cron';
  by: string;
}): Promise<OpsReportRecord | null> {
  const { data, error } = await db()
    .from(OPS_REPORTS_TABLE)
    .insert({
      company_key: input.companyKey,
      company_name: Array.from(input.companyName).slice(0, 120).join(''),
      period: input.period,
      status: 'draft',
      auto: input.auto,
      auto_at: input.auto.computedAt,
      manual: {},
      created_via: input.via,
      created_by: input.by,
      updated_by: input.by,
    })
    .select(REPORT_COLS)
    .maybeSingle();
  if (error && String(error.code) === '23505') return null;
  check(error);
  return data ? toRecord(data as unknown as ReportRow) : null;
}

/**
 * 자동 집계만 새로(auto·auto_at·company_name) — 초안(draft)일 때만(조건부). allowReviewed = 사람이 상세에서 누른 [자동 집계 다시 하기]만 true.
 * 확정은 절대 안 씀. 바뀐 줄이 없으면 null.
 */
export async function updateReportAuto(id: string, auto: OpsAuto, companyName: string, opts: { allowReviewed: boolean }): Promise<OpsReportRecord | null> {
  const q = db()
    .from(OPS_REPORTS_TABLE)
    .update({ auto, auto_at: auto.computedAt, company_name: Array.from(companyName).slice(0, 120).join('') })
    .eq('id', id);
  const { data, error } = await (opts.allowReviewed ? q.in('status', ['draft', 'reviewed']) : q.eq('status', 'draft')).select(REPORT_COLS).maybeSingle();
  check(error);
  return data ? toRecord(data as unknown as ReportRow) : null;
}

/** 사람 수정(manual) — rev 같고 확정 아님일 때만. 바뀐 줄이 없으면 null */
export async function updateReportManual(id: string, expectedRev: number, manual: OpsManual, by: string): Promise<OpsReportRecord | null> {
  const { data, error } = await db()
    .from(OPS_REPORTS_TABLE)
    .update({ manual, rev: expectedRev + 1, updated_by: by })
    .eq('id', id)
    .eq('rev', expectedRev)
    .neq('status', 'final')
    .select(REPORT_COLS)
    .maybeSingle();
  check(error);
  return data ? toRecord(data as unknown as ReportRow) : null;
}

/** 상태 바꾸기 — rev 같을 때만. 확정은 finalized_*, 검토 완료는 reviewed_* 를 같이(확정 풀기는 finalized_* 비움) */
export async function updateReportStatus(
  cur: OpsReportRecord,
  to: OpsReportStatus,
  by: string,
): Promise<OpsReportRecord | null> {
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status: to, rev: cur.rev + 1, updated_by: by };
  if (to === 'final') {
    patch.finalized_by = by;
    patch.finalized_at = now;
    if (!cur.reviewedAt) {
      patch.reviewed_by = by;
      patch.reviewed_at = now;
    }
  } else {
    patch.finalized_by = '';
    patch.finalized_at = null;
    if (to === 'reviewed') {
      patch.reviewed_by = by;
      patch.reviewed_at = now;
    } else {
      patch.reviewed_by = '';
      patch.reviewed_at = null;
    }
  }
  const { data, error } = await db()
    .from(OPS_REPORTS_TABLE)
    .update(patch)
    .eq('id', cur.id)
    .eq('rev', cur.rev)
    .eq('status', cur.status)
    .select(REPORT_COLS)
    .maybeSingle();
  check(error);
  return data ? toRecord(data as unknown as ReportRow) : null;
}

// ───────── 초안 만들기 기록(runs) ─────────

const RUN_STALE_MS = 15 * 60_000;

/** 한 번에 하나만 — 15분 넘은 running 은 failed('stale')로 바꾼 뒤 새 줄. 이미 도는 게 있으면 null(23505) */
export async function startRun(period: string, trigger: 'cron' | 'manual', by: string, state: 'running' | 'switch_off' = 'running'): Promise<string | null> {
  const sb = db();
  if (state === 'running') {
    const stale = await sb
      .from(OPS_REPORT_RUNS_TABLE)
      .update({ state: 'failed', error_code: 'stale', finished_at: new Date().toISOString() })
      .eq('state', 'running')
      .lt('started_at', new Date(Date.now() - RUN_STALE_MS).toISOString());
    check(stale.error);
  }
  const { data, error } = await sb
    .from(OPS_REPORT_RUNS_TABLE)
    .insert({ period, trigger_kind: trigger, state, by_name: by, ...(state === 'running' ? {} : { finished_at: new Date().toISOString() }) })
    .select('id')
    .maybeSingle();
  if (error && String(error.code) === '23505') return null;
  check(error);
  return (data as { id: string } | null)?.id ?? null;
}

export async function finishRun(id: string, state: 'ok' | 'partial' | 'failed', counts: Record<string, number>, errorCodes: string[]): Promise<void> {
  const codes = [...new Set(errorCodes.map((c) => c.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 40)).filter(Boolean))].slice(0, 10);
  const { error } = await db()
    .from(OPS_REPORT_RUNS_TABLE)
    .update({ state, counts, error_code: codes[0] ?? '', error_codes: codes, finished_at: new Date().toISOString() })
    .eq('id', id)
    .eq('state', 'running');
  check(error);
}

export async function readLastRun(): Promise<OpsRunBrief | null> {
  const { data, error } = await db()
    .from(OPS_REPORT_RUNS_TABLE)
    .select('period, trigger_kind, state, started_at, finished_at, counts, error_code, by_name')
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  check(error);
  if (!data) return null;
  const r = data as unknown as {
    period: string;
    trigger_kind: string;
    state: string;
    started_at: string;
    finished_at: string | null;
    counts: unknown;
    error_code: string;
    by_name: string;
  };
  const counts: Record<string, number> = {};
  if (r.counts && typeof r.counts === 'object' && !Array.isArray(r.counts)) {
    for (const [k, v] of Object.entries(r.counts as Record<string, unknown>)) if (typeof v === 'number') counts[k] = v;
  }
  const states = ['running', 'ok', 'partial', 'failed', 'switch_off'] as const;
  return {
    period: r.period,
    trigger: r.trigger_kind === 'cron' ? 'cron' : 'manual',
    state: (states as readonly string[]).includes(r.state) ? (r.state as OpsRunBrief['state']) : 'failed',
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    counts,
    errorCode: r.error_code ?? '',
    by: r.by_name ?? '',
  };
}
