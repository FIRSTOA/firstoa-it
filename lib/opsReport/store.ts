import 'server-only';

/**
 * IT 운영 보고서 — 우리 표 읽고 쓰기 한 곳(it_ops_reports · it_ops_report_runs — SQL 순서표 49, 전송 칸·it_ops_report_events — 55).
 *   등록 업체 표(it_ops_companies)는 registry.ts.
 * - 전송 칸(send_* · change_note)이 아직 없는 DB(49만 실행)에서는 그 칸을 빼고 다시 읽고 씀(withSend) — 보고서 저장·상태는 그대로 됨(manageReady false).
 * - 상태·전송·담당자 글 기록(it_ops_report_events)은 **DB 트리거**가 같은 트랜잭션에 남김 — 여기서 따로 안 씀(읽기만).
 * - 표 없음 판정은 42P01/PGRST205 만(→ "SQL 49번 먼저"). 그 밖 오류는 db_error. 로그·응답엔 code 와 까닭(causeOf)만 — 오류 details 엔 줄 값이 통째로 있어 안 씀.
 * - 사람 수정(manual·상태)은 rev 조건(사람만 올림) — 자동 집계(auto·auto_at·company_name)는 rev 를 안 건드리고 **초안(draft)일 때만** 씀.
 *   두 쪽이 다른 칸을 쓰므로 서로의 내용을 지우지 않음. 확정(final)은 자동 집계·사람 수정 둘 다 거절(확정 풀기만 — 전송 칸은 미전송으로 되돌아감).
 * - 진짜 삭제 없음.
 */
import { createAdminClient, isSupabaseConfigured, OPS_REPORT_EVENTS_TABLE, OPS_REPORT_RUNS_TABLE, OPS_REPORTS_TABLE } from '@/lib/supabase/server';
import { assetKey, type OwnedAsset } from './aggregate';
import { blankTickets, isBlank, type BlankTickets } from './blank';
import { branchStamp } from './branches';
import { cleanFix, finalOf, OPS_LOG_TEXT_MAX } from './lines';
import { hours2, savingValueOk } from './saving';
import { fitChanges, manualTooBig, MANUAL_CHARS_BIG } from './sections';
import {
  OPS_AREA_KEYS,
  OPS_AREA_STATUSES,
  OPS_ASSET_KEYS,
  OPS_CHANGE_VALUE_MAX,
  OPS_COUNT_MAX,
  OPS_FIXES_MAX,
  OPS_MINUTES_MAX,
  OPS_NAME_MAX,
  OPS_NOTE_MAX,
  OPS_PROPOSAL_PRICE_MAX,
  OPS_PROPOSAL_REASON_MAX,
  OPS_PROPOSAL_TEXT_MAX,
  OPS_PROPOSAL_TITLE_MAX,
  OPS_PROPOSALS_MAX,
  OPS_REASON_MAX,
  OPS_SAVING_KEYS,
  OPS_SEND_METHODS,
  OPS_SEND_STATUSES,
  OPS_TEXT_MAX,
  OPS_WAGE_MAX,
  type OpsAreaKey,
  type OpsAreaStatus,
  type OpsAssetMeta,
  type OpsAssetRow,
  type OpsAuto,
  type OpsChange,
  type OpsEvent,
  type OpsFix,
  type OpsManual,
  type OpsProposal,
  type OpsReportRecord,
  type OpsReportStatus,
  type OpsRunBrief,
  type OpsSendMethod,
  type OpsSendStatus,
} from './types';

type Supa = ReturnType<typeof createAdminClient>;
type DbError = { code?: string | null; message?: string | null; details?: string | null; hint?: string | null } | null | undefined;

export class OpsStoreError extends Error {
  constructor(
    readonly pgCode: string,
    readonly why = '',
  ) {
    super('ops-report-store');
  }
}

/** DB 오류의 까닭을 화면에 보일 말로 — 줄 값이 섞일 수 있는 details 와 따옴표 속 값은 안 씀(칸·검사 이름만) */
export function causeOf(error: DbError): string {
  const code = String(error?.code ?? '');
  const m = String(error?.message ?? '');
  if (code === '23514') return `DB 칸 검사에 걸렸어요(${/constraint "(\w+)"/.exec(m)?.[1] ?? '이름 모름'})`;
  if (code === '42501') return 'DB 에 쓸 권한이 없어요';
  if (code === '42703' || code === 'PGRST204') return 'DB 에 필요한 칸이 없어요 — SQL 순서표 49·55번을 확인해 주세요';
  if (code === '57014') return 'DB 응답이 너무 오래 걸려 멈췄어요';
  if (code === '40001' || code === '40P01' || code === '55P03') return '다른 저장과 겹쳤어요';
  if (/^PGRST30\d$/.test(code) || /invalid api key|jwt/i.test(m)) return 'DB 접속 열쇠(환경값)가 맞지 않아요';
  if (/fetch failed|ECONN|ETIMEDOUT|ENOTFOUND|network|timeout/i.test(m)) return 'DB 서버에 닿지 못했어요';
  return clip(m.replace(/\s+/g, ' ').replace(/"(?![\w.]+")[^"]*"/g, '"…"'), 120);
}

export function isMissingTable(code: string): boolean {
  return code === '42P01' || code === 'PGRST205';
}

function check(error: DbError): void {
  if (error) throw new OpsStoreError(String(error.code || '?').slice(0, 12), causeOf(error));
}

export function codeOfError(err: unknown): string {
  return err instanceof OpsStoreError ? err.pgCode : 'exception';
}

export function whyOfError(err: unknown): string {
  return (err instanceof OpsStoreError && err.why) || '서버 안에서 오류가 났어요';
}

function db(): Supa {
  return createAdminClient();
}

export function storeReady(): boolean {
  return isSupabaseConfigured();
}

// ───────── 글 다듬기(서버가 화면 값을 안 믿음) ─────────

export function clip(v: unknown, max: number): string {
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

const isoOf = (v: unknown): string => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v.slice(0, 40) : '');

/** 제안 한 줄 다듬기 — 상품명·이유가 둘 다 비면 null. fallbackId = 이름표 없던 옛 저장에 붙일 것 */
export function cleanProposal(v: unknown, fallbackId: string): OpsProposal | null {
  const p = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const one: OpsProposal = {
    id: typeof p.id === 'string' && /^[a-z][a-z0-9]{0,23}$/i.test(p.id) ? p.id : fallbackId,
    title: clip(p.title, OPS_PROPOSAL_TITLE_MAX),
    reason: clip(p.reason, OPS_PROPOSAL_REASON_MAX),
    price: clip(p.price, OPS_PROPOSAL_PRICE_MAX),
  };
  if (!one.title && !one.reason) return null;
  for (const k of ['problem', 'offer', 'effect'] as const) {
    const s = clip(p[k], OPS_PROPOSAL_TEXT_MAX);
    if (s) one[k] = s;
  }
  const ref = (p.priceRef && typeof p.priceRef === 'object' ? p.priceRef : {}) as Record<string, unknown>;
  const name = clip(ref.name, 120);
  if (name && typeof ref.price === 'number' && Number.isInteger(ref.price) && ref.price > 0) one.priceRef = { name, price: ref.price };
  if (p.ok === true) {
    one.ok = true;
    const by = cleanName(p.okBy);
    const at = isoOf(p.okAt);
    if (by) one.okBy = by;
    if (at) one.okAt = at;
  }
  return one;
}

/** 변경 이력 한 줄(저장된 것만 — 화면이 보낸 이력은 saveOpsManual 이 버림) */
function cleanChange(v: unknown): OpsChange | null {
  const c = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const at = isoOf(c.at);
  if (!at || (c.part !== 'asset' && c.part !== 'proposal' && c.part !== 'line' && c.part !== 'saving')) return null;
  const why = clip(c.why, OPS_REASON_MAX);
  const max = c.part === 'line' ? OPS_LOG_TEXT_MAX : OPS_CHANGE_VALUE_MAX;
  return { at, by: cleanName(c.by), part: c.part, on: clip(c.on, OPS_PROPOSAL_TITLE_MAX), field: clip(c.field, 20), from: clip(c.from, max), to: clip(c.to, max), ...(why ? { why } : {}) };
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
    // 빈 양식 보고서만 씀(query.saveOpsManual 이 다른 보고서에서는 뗌)
    ['ticketTotal', OPS_COUNT_MAX],
    ['ticketDone', OPS_COUNT_MAX],
    ['ticketOpen', OPS_COUNT_MAX],
  ] as const) {
    const n = src[k];
    if (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max) out[k] = n;
  }
  const diff = src.assetDiff;
  if (typeof diff === 'number' && Number.isInteger(diff) && Math.abs(diff) <= OPS_COUNT_MAX) out.assetDiff = diff;
  const metaIn = (src.assetMeta && typeof src.assetMeta === 'object' && !Array.isArray(src.assetMeta) ? src.assetMeta : {}) as Record<string, unknown>;
  const meta: NonNullable<OpsManual['assetMeta']> = {};
  for (const k of OPS_ASSET_KEYS) {
    const x = (metaIn[k] && typeof metaIn[k] === 'object' ? metaIn[k] : {}) as Record<string, unknown>;
    const at = isoOf(x.at);
    if (!at || typeof out[k] !== 'number') continue;
    const one: OpsAssetMeta = { by: cleanName(x.by), at, reason: clip(x.reason, OPS_REASON_MAX), auto: typeof x.auto === 'number' && Number.isInteger(x.auto) ? x.auto : null };
    meta[k] = one;
  }
  if (Object.keys(meta).length) out.assetMeta = meta;
  // 절감 산정 — 시간 칸은 0 이상 소수 둘째 자리까지(0 = 실제 0시간, 칸 없음 = 자동·미기록)
  for (const k of ['siteHours', 'saveHours'] as const) if (savingValueOk(k, src[k])) out[k] = hours2(src[k] as number);
  const svIn = (src.savingMeta && typeof src.savingMeta === 'object' && !Array.isArray(src.savingMeta) ? src.savingMeta : {}) as Record<string, unknown>;
  const sv: NonNullable<OpsManual['savingMeta']> = {};
  for (const k of OPS_SAVING_KEYS) {
    const x = (svIn[k] && typeof svIn[k] === 'object' ? svIn[k] : {}) as Record<string, unknown>;
    const at = isoOf(x.at);
    if (!at || typeof out[k] !== 'number') continue;
    sv[k] = { by: cleanName(x.by), at, reason: clip(x.reason, OPS_REASON_MAX), auto: typeof x.auto === 'number' && Number.isFinite(x.auto) ? x.auto : null };
  }
  if (Object.keys(sv).length) out.savingMeta = sv;
  if (src.savingV === 2) out.savingV = 2;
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
    // 승인은 상품마다 — 목록 없이 승인만 오면 버림(나중에 바뀐 점검 내용이 승인된 것처럼 나가지 않게). 옛 '전체 승인'은 상품마다로 바꿈
    const all = src.proposalsOk === true;
    src.proposals.slice(0, OPS_PROPOSALS_MAX).forEach((x, i) => {
      const one = cleanProposal(x, `old${i + 1}`);
      if (!one) return;
      if (all) one.ok = true;
      if (list.some((y) => y.id === one.id)) one.id = `old${i + 1}`;
      list.push(one);
    });
    out.proposals = list;
  }
  if (Array.isArray(src.fixes)) {
    const list: OpsFix[] = [];
    for (const x of src.fixes.slice(0, OPS_FIXES_MAX)) {
      const one = cleanFix(x, cleanName);
      if (one && !list.some((y) => y.id === one.id)) list.push(one);
    }
    if (list.length) out.fixes = list;
  }
  if (Array.isArray(src.changes)) {
    const list = src.changes.map(cleanChange).filter((x): x is OpsChange => !!x);
    if (list.length) out.changes = list;
  }
  if (typeof src.changesCut === 'number' && Number.isInteger(src.changesCut) && src.changesCut > 0) out.changesCut = src.changesCut;
  return out;
}

/** DB 에서 읽은 auto 를 확인(모양이 다르면 null — 화면이 "다시 집계" 안내). 예전 사본의 비교용 번호 목록은 화면이 안 쓰므로 뗌 */
function parseAuto(v: unknown): OpsAuto | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const a = v as Partial<OpsAuto>;
  if (a.v !== 2 || !a.counts || !Array.isArray(a.areas) || !Array.isArray(a.tickets) || !a.assets || !a.company || !a.env) return null;
  const { assetCodes: _codes, assetOf: _of, ...out } = a as OpsAuto;
  return out;
}

/** 고른 보고서들의 최종 값(상세 이력 보정 반영) — 보정이 있는 보고서·빈 양식 보고서만 통째로 읽음. blank = 빈 양식이면 담당자가 적은 기술지원 건수(blank.ts) */
async function finalsOf(ids: readonly string[]): Promise<Map<string, { auto: OpsAuto; blank: BlankTickets | null }>> {
  const out = new Map<string, { auto: OpsAuto; blank: BlankTickets | null }>();
  for (let i = 0; i < ids.length; i += 20) {
    const { data, error } = await db().from(OPS_REPORTS_TABLE).select('id, auto, manual').in('id', ids.slice(i, i + 20));
    check(error);
    for (const r of (data ?? []) as unknown as Pick<ReportRow, 'id' | 'auto' | 'manual'>[]) {
      const auto = parseAuto(r.auto);
      if (!auto) continue;
      const m = cleanManual(r.manual);
      const fin = finalOf(auto, m);
      out.set(r.id, { auto: fin.auto, blank: isBlank(auto) ? blankTickets(fin.auto, m) : null });
    }
  }
  return out;
}
const hasFixes = (v: unknown): boolean => Array.isArray(v) && v.length > 0;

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
  send_status?: string | null;
  send_at?: string | null;
  send_method?: string | null;
  send_by?: string | null;
  send_fail?: string | null;
  send_note?: string | null;
  send_tries?: number | null;
};
const SEND_COLS = ', send_status, send_at, send_method, send_by, send_fail, send_note, send_tries';

/** SQL 55 전 DB(전송 칸 없음) 판정 — select 42703 · 쓰기 PGRST204 + 오류 글에 그 칸 이름이 있을 때만 */
function isMissingSendCols(error: DbError): boolean {
  const code = String(error?.code ?? '');
  if (code !== '42703' && code !== 'PGRST204') return false;
  return /\b(send_(status|at|method|by|fail|note|tries)|change_note)\b/.test(`${error?.message ?? ''} ${error?.details ?? ''} ${error?.hint ?? ''}`);
}

/** 전송 칸까지 → 그 칸이 없으면 한 번 더 빼고(실패한 문장은 아무것도 안 바꿈) */
async function withSend<R extends { error: DbError }>(run: (send: boolean) => PromiseLike<R>): Promise<R> {
  const r = await run(true);
  return r.error && isMissingSendCols(r.error) ? run(false) : r;
}

const REPORT_COLS =
  'id, company_key, company_name, period, status, auto, auto_at, manual, rev, created_via, created_by, updated_by, reviewed_by, reviewed_at, finalized_by, finalized_at, created_at, updated_at';

const cols = (send: boolean): string => (send ? REPORT_COLS + SEND_COLS : REPORT_COLS);

function statusOf(v: string): OpsReportStatus {
  return v === 'reviewed' || v === 'final' ? v : 'draft';
}
function sendStatusOf(v: unknown): OpsSendStatus {
  return OPS_SEND_STATUSES.includes(v as OpsSendStatus) ? (v as OpsSendStatus) : 'none';
}
export function methodOf(v: unknown): OpsSendMethod | '' {
  return OPS_SEND_METHODS.includes(v as OpsSendMethod) ? (v as OpsSendMethod) : '';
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
    send: {
      status: sendStatusOf(r.send_status),
      at: r.send_at ?? null,
      method: methodOf(r.send_method),
      by: r.send_by ?? '',
      fail: r.send_fail ?? '',
      note: r.send_note ?? '',
      tries: Number(r.send_tries) || 0,
    },
    manageReady: r.send_status !== undefined,
  };
}

export type ReportBrief = {
  id: string;
  companyKey: string;
  companyName: string;
  status: OpsReportStatus;
  rev: number;
  /** 그 보고서에 나가는 접수·완료 수(상세 이력 보정 반영, 없으면 null) · 보정 전 자동 취합 수 */
  counts: { received: number; done: number } | null;
  autoCounts: { received: number; done: number } | null;
  send: { status: OpsSendStatus; at: string | null; tries: number };
  /** 빈 양식 보고서면 담당자가 적은 접수·완료 수(null = 미입력). 이때 counts 는 정렬용(미입력 = 0), autoCounts null */
  blank?: { received: number | null; done: number | null };
};

type BriefRow = Pick<ReportRow, 'id' | 'company_key' | 'company_name' | 'status' | 'rev' | 'send_status' | 'send_at' | 'send_tries'> & { received: unknown; done: unknown; fixes: unknown; blank: unknown };

/** 기간 안 보고서 짧게(목록·초안 만들기용 — auto 는 접수·완료 수 두 칸, manual 은 보정 칸만). 보정이 있는 보고서만 한 번 더 읽어 최종 수를 셈 */
export async function listReportBriefs(period: string): Promise<ReportBrief[]> {
  const out: ReportBrief[] = [];
  for (let start = 0; start < 10_000; start += 1000) {
    const { data, error } = await withSend((send) =>
      db()
        .from(OPS_REPORTS_TABLE)
        .select(`id, company_key, company_name, status, rev, received:auto->counts->received, done:auto->counts->done, fixes:manual->fixes, blank:auto->blank${send ? ', send_status, send_at, send_tries' : ''}`)
        .eq('period', period)
        .order('company_key')
        .range(start, start + 999),
    );
    check(error);
    const rows = (data ?? []) as unknown as BriefRow[];
    const finals = await finalsOf(rows.filter((r) => hasFixes(r.fixes) || r.blank === true).map((r) => r.id));
    for (const r of rows) {
      const got = finals.get(r.id);
      const blank = got?.blank ? { received: got.blank.received, done: got.blank.done } : null;
      const autoCounts = !blank && typeof r.received === 'number' && typeof r.done === 'number' ? { received: r.received, done: r.done } : null;
      const fin = blank ? { received: blank.received ?? 0, done: blank.done ?? 0 } : got?.auto.counts;
      out.push({
        id: r.id,
        companyKey: r.company_key,
        companyName: r.company_name ?? '',
        status: statusOf(r.status),
        rev: Number(r.rev) || 0,
        counts: fin ? { received: fin.received, done: fin.done } : autoCounts,
        autoCounts,
        send: { status: sendStatusOf(r.send_status), at: r.send_at ?? null, tries: Number(r.send_tries) || 0 },
        ...(blank ? { blank } : {}),
      });
    }
    if (rows.length < 1000) break;
  }
  return out;
}

/** sig = 그 달 사본의 지점 구성 도장(branches.branchStamp — 보통 업체 '') — 지금과 다르면 앞 달 비교를 안 함(지점을 더하거나 뺀 달) */
export type PrevAssets = { totalOnly: boolean; total: number; desktop: number; laptop: number; monitor: number; list: OwnedAsset[] | null; sig: string };

/**
 * 앞 기간 보고서들의 관리 자산(변동 비교에 쓰는 칸만). 대수 = 담당자가 적은 수(합계만 — totalOnly) → 상세 이력을 보정한 수 → 임대리스트로 센 수.
 * 자산 목록(자산번호 + 품목·모델)은 어느 쪽이든 같이 — 신규·회수는 번호로 견줌. 한 대씩 담은 사본(assetRows) → 번호 목록만 있던 예전 사본(assetCodes — 품목은 묶음 줄에서).
 * 목록을 다 못 담았거나(assetsMore) 못 읽은 달이면 null — 못 견줌.
 */
export async function readPrevAssets(period: string, keys: readonly string[]): Promise<Map<string, PrevAssets>> {
  const out = new Map<string, PrevAssets>();
  for (let i = 0; i < keys.length; i += 150) {
    const part = keys.slice(i, i + 150);
    if (!part.length) continue;
    const { data, error } = await db()
      .from(OPS_REPORTS_TABLE)
      .select('id, company_key, assets:auto->assets, rows:auto->assetRows, codes:auto->assetCodes, of:auto->assetOf, lines:auto->assetLines, branches:auto->branches, manual_total:manual->assetTotal, fixes:manual->fixes')
      .eq('period', period)
      .in('company_key', part);
    check(error);
    const rows = (data ?? []) as unknown as { id: string; company_key: string; assets: unknown; rows: unknown; codes: unknown; of: unknown; lines: unknown; branches: unknown; manual_total: unknown; fixes: unknown }[];
    const finals = await finalsOf(rows.filter((r) => hasFixes(r.fixes)).map((r) => r.id));
    for (const r of rows) {
      const brs = (Array.isArray(r.branches) ? r.branches : []).map((b) => ({ key: String((b as { key?: unknown })?.key ?? '') })).filter((b) => b.key);
      const sig = branchStamp(brs);
      const mt = r.manual_total;
      const now = (Array.isArray(r.lines) ? (r.lines as NonNullable<OpsAuto['assetLines']>) : []).filter((x) => x?.kind === 'now');
      const of = Array.isArray(r.of) ? r.of : [];
      const counted = r.assets as OpsAuto['assets'] | null;
      const each = (Array.isArray(r.rows) ? (r.rows as OpsAssetRow[]) : [])
        .filter((x) => x?.[0]?.[0] === 'x')
        .map(([id, no, item, maker, model, place, state, sn, br]): OwnedAsset => ({ code: assetKey(no) || `#${id.slice(1)}`, id: id.slice(1), no, item, maker, model, place, state, sn, ...(br && brs[Number(br)] ? { br: brs[Number(br)].key } : {}) }));
      // 센 대수와 담은 줄 수가 다르면(다 못 담음·업체명이 달라 목록을 안 담음) 못 견줌
      const list = Array.isArray(r.rows) ? (counted?.state === 'ok' && counted.total === each.length ? each : null) : Array.isArray(r.codes) ? r.codes.map((c, j): OwnedAsset => ({ code: String(c), item: now[of[j]]?.item ?? '', model: now[of[j]]?.model ?? '' })) : null;
      if (typeof mt === 'number' && Number.isInteger(mt) && mt >= 0) {
        out.set(r.company_key, { totalOnly: true, total: mt, desktop: 0, laptop: 0, monitor: 0, list, sig });
        continue;
      }
      const a = finals.get(r.id)?.auto.assets ?? (r.assets as OpsAuto['assets'] | null);
      if (a && typeof a === 'object' && a.state === 'ok') {
        out.set(r.company_key, { totalOnly: false, total: a.total, desktop: a.desktop, laptop: a.laptop, monitor: a.monitor, list, sig });
      }
    }
  }
  return out;
}

export async function readReport(companyKey: string, period: string): Promise<OpsReportRecord | null> {
  const { data, error } = await withSend((send) => db().from(OPS_REPORTS_TABLE).select(cols(send)).eq('company_key', companyKey).eq('period', period).maybeSingle());
  check(error);
  return data ? toRecord(data as unknown as ReportRow) : null;
}

/** 이 업체의 저장된 보고서 수(모든 기간) — 업체 삭제 전 확인 */
export async function countReports(companyKey: string): Promise<number> {
  const { data, error } = await db().from(OPS_REPORTS_TABLE).select('id').eq('company_key', companyKey).limit(1000);
  check(error);
  return (data ?? []).length;
}

/** 이 업체의 보고서들(모든 기간 · id·기간·상태만) — 통합 보고서 지점을 바꾼 뒤 확정 전 보고서를 다시 취합할 때 */
export async function listReportsOfKey(companyKey: string): Promise<{ id: string; period: string; status: OpsReportStatus }[]> {
  const { data, error } = await db().from(OPS_REPORTS_TABLE).select('id, period, status').eq('company_key', companyKey).order('period', { ascending: false }).limit(240);
  check(error);
  return ((data ?? []) as { id: string; period: string; status: unknown }[]).map((r) => ({ id: r.id, period: r.period, status: statusOf(String(r.status)) }));
}

export async function readReportById(id: string): Promise<OpsReportRecord | null> {
  const { data, error } = await withSend((send) => db().from(OPS_REPORTS_TABLE).select(cols(send)).eq('id', id).maybeSingle());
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
  const { data, error } = await withSend((send) =>
    db()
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
      .select(cols(send))
      .maybeSingle(),
  );
  if (error && String(error.code) === '23505') return null;
  check(error);
  return data ? toRecord(data as unknown as ReportRow) : null;
}

/**
 * 자동 집계만 새로(auto·auto_at·company_name) — 초안(draft)일 때만(조건부). allowReviewed = 사람이 상세에서 누른 [자동 집계 다시 하기]와 예전 부록 사본을 열 때의 새로 취합(query.renewAuto)만 true.
 * 확정은 절대 안 씀. **빈 양식 보고서(auto.blank)도 절대 안 씀**(DB 조건 — 부르는 곳이 놓쳐도). 바뀐 줄이 없으면 null.
 */
export async function updateReportAuto(id: string, auto: OpsAuto, companyName: string, opts: { allowReviewed: boolean }): Promise<OpsReportRecord | null> {
  const { data, error } = await withSend((send) => {
    const q = db()
      .from(OPS_REPORTS_TABLE)
      .update({ auto, auto_at: auto.computedAt, company_name: Array.from(companyName).slice(0, 120).join('') })
      .eq('id', id)
      .is('auto->>blank', null);
    return (opts.allowReviewed ? q.in('status', ['draft', 'reviewed']) : q.eq('status', 'draft')).select(cols(send)).maybeSingle();
  });
  check(error);
  return data ? toRecord(data as unknown as ReportRow) : null;
}

/**
 * 사람 수정(manual) — rev 같고 확정 아님일 때만. 바뀐 줄이 없으면 null. saved = 실제로 쓴 값(자리가 모자라 옛 이력을 뺐을 수 있음).
 * 이력이 길면 늘린 칸(SQL 순서표 63)에 먼저 써 보고, 아직 안 늘린 DB(23514)면 예전 한도에 맞춰 옛 이력을 빼고 다시 씀.
 */
export async function updateReportManual(id: string, expectedRev: number, manual: OpsManual, by: string): Promise<{ report: OpsReportRecord; saved: OpsManual } | null> {
  const write = (m: OpsManual) =>
    withSend((send) =>
      db()
        .from(OPS_REPORTS_TABLE)
        .update({ manual: m, rev: expectedRev + 1, updated_by: by })
        .eq('id', id)
        .eq('rev', expectedRev)
        .neq('status', 'final')
        .select(cols(send))
        .maybeSingle(),
    );
  const small = fitChanges(manual);
  let saved = small === manual ? manual : fitChanges(manual, MANUAL_CHARS_BIG);
  let { data, error } = await write(saved);
  if (error && String(error.code) === '23514' && small !== manual) {
    if (manualTooBig(manual)) throw new OpsStoreError('23514', '손으로 적은 글과 보정이 많아 지금 DB 칸에 다 안 들어가요 — SQL 순서표 63번을 실행하면 더 저장할 수 있어요');
    saved = small;
    ({ data, error } = await write(saved));
  }
  check(error);
  return data ? { report: toRecord(data as unknown as ReportRow), saved } : null;
}

/** 전송 칸 비우기(미전송·전송 대기로 갈 때) — 지난 전송은 기록 표에 남아 있음. send_tries 는 안 줄임 */
const SEND_EMPTY = { send_at: null, send_method: '', send_by: '', send_fail: '', send_note: '' } as const;

/**
 * 상태 바꾸기 — rev 같을 때만. 확정은 finalized_*, 검토 완료는 reviewed_* 를 같이(확정 풀기는 finalized_* 비움).
 * send = 같이 바꿀 전송 상태(확정하면서 '전송 대기' · 확정을 풀면 '미전송'), reason = 기록에 남길 사유.
 */
export async function updateReportStatus(
  cur: OpsReportRecord,
  to: OpsReportStatus,
  by: string,
  extra: { send?: 'waiting' | 'none'; reason?: string; manual?: OpsManual } = {},
): Promise<OpsReportRecord | null> {
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status: to, rev: cur.rev + 1, updated_by: by };
  // 확정할 때 절감 산정 표시(savingV)만 붙임 — 그 밖의 담당자 칸은 그대로
  if (extra.manual) patch.manual = cleanManual(extra.manual);
  if (cur.manageReady) {
    patch.change_note = extra.reason ?? '';
    if (extra.send) Object.assign(patch, SEND_EMPTY, { send_status: extra.send });
  }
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
  const { data, error } = await withSend((send) =>
    db().from(OPS_REPORTS_TABLE).update(patch).eq('id', cur.id).eq('rev', cur.rev).eq('status', cur.status).select(cols(send)).maybeSingle(),
  );
  check(error);
  return data ? toRecord(data as unknown as ReportRow) : null;
}

/** 전송 상태 바꾸기 — 확정이고 rev·전송 상태가 그대로일 때만. 완료·실패는 send_tries +1(트리거가 전송 기록 한 줄) */
export async function updateReportSend(
  cur: OpsReportRecord,
  next: { to: 'none' | 'waiting'; reason: string } | { to: 'sent' | 'failed'; at: string; method: OpsSendMethod; fail: string; note: string },
  by: string,
): Promise<OpsReportRecord | null> {
  const patch: Record<string, unknown> = { send_status: next.to, rev: cur.rev + 1, updated_by: by };
  if ('reason' in next) Object.assign(patch, SEND_EMPTY, { change_note: next.reason });
  else Object.assign(patch, { send_at: next.at, send_method: next.method, send_by: by, send_fail: next.fail, send_note: next.note, send_tries: cur.send.tries + 1, change_note: '' });
  const { data, error } = await db()
    .from(OPS_REPORTS_TABLE)
    .update(patch)
    .eq('id', cur.id)
    .eq('rev', cur.rev)
    .eq('status', 'final')
    .eq('send_status', cur.send.status)
    .select(cols(true))
    .maybeSingle();
  check(error);
  return data ? toRecord(data as unknown as ReportRow) : null;
}

/** 그 보고서의 변경·전송 기록(최근 것부터 200줄) */
export async function listEvents(reportId: string): Promise<OpsEvent[]> {
  const { data, error } = await db()
    .from(OPS_REPORT_EVENTS_TABLE)
    .select('id, kind, from_state, to_state, by_name, note, method, fail_reason, happened_at, fields, created_at')
    .eq('report_id', reportId)
    .order('created_at', { ascending: false })
    .limit(200);
  check(error);
  type Row = { id: string; kind: string; from_state: string; to_state: string; by_name: string; note: string; method: string; fail_reason: string; happened_at: string | null; fields: unknown; created_at: string };
  return ((data ?? []) as unknown as Row[]).map((r) => ({
    id: r.id,
    kind: r.kind === 'send' || r.kind === 'send_state' || r.kind === 'edit' ? r.kind : 'status',
    from: r.from_state ?? '',
    to: r.to_state ?? '',
    by: r.by_name ?? '',
    note: r.note ?? '',
    method: methodOf(r.method),
    fail: r.fail_reason ?? '',
    happenedAt: r.happened_at,
    fields: Array.isArray(r.fields) ? r.fields.filter((x): x is string => typeof x === 'string') : [],
    at: r.created_at,
  }));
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
