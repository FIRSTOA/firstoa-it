import 'server-only';

/**
 * IT 운영 보고서 — 목록·상세 읽기 + 사람이 하는 쓰기(초안 하나 만들기·담당자 칸 저장·상태 바꾸기·자동 집계 다시 하기).
 * 읽기는 ITAS(읽기만)·works(읽기만)·고객 환경 파악(읽기만)·우리 표. 쓰기는 우리 표만(store.ts). 화면 액션은 app/ops-report/actions.ts.
 */
import { groupByCompany } from './aggregate';
import { loadOpsAssetIndex, type OpsAssetIndex } from './assets';
import { latestOf } from './env';
import { autoFor, envFor, readEnvs } from './generate';
import { isValidPeriod, periodRange, prevPeriod } from './period';
import { readOpsTickets } from './source';
import { companyFlagOf, NO_NAME_KEY } from './company';
import {
  cleanManual,
  codeOfError,
  insertReport,
  isMissingTable,
  listReportBriefs,
  readLastRun,
  readPrevAssets,
  readReport,
  readReportById,
  updateReportAuto,
  updateReportManual,
  updateReportStatus,
  withoutCodes,
  type ReportBrief,
} from './store';
import type { OpsCompanyRow, OpsDetailResult, OpsListResult, OpsReportStatus, OpsWriteResult } from './types';

function dbFail(err: unknown, what: string): { ok: false; code: 'no_table' | 'db_error'; error: string } {
  const code = codeOfError(err);
  if (isMissingTable(code)) return { ok: false, code: 'no_table', error: '보고서 표가 아직 없어요 — SQL 순서표 49번을 먼저 실행해 주세요' };
  console.warn(`[ops-report] ${what} ${code}`);
  return { ok: false, code: 'db_error', error: `보고서를 못 읽거나 못 썼어요(오류 ${code}) — 잠시 뒤 다시 해 보세요` };
}

type Briefs = { briefs: ReportBrief[]; reportsTable: 'ok' | 'no_table' | 'error' };

/** 그 기간 저장된 보고서 목록(표가 없거나 못 읽으면 빈 목록 + 상태) */
async function briefsOf(period: string): Promise<Briefs> {
  try {
    return { briefs: await listReportBriefs(period), reportsTable: 'ok' };
  } catch (err) {
    const missing = isMissingTable(codeOfError(err));
    if (!missing) console.warn(`[ops-report] briefs ${codeOfError(err)}`);
    return { briefs: [], reportsTable: missing ? 'no_table' : 'error' };
  }
}

/** 업체 묶기에 쓰는 이미 아는 업체(company.ts resolveCompanies ①②) */
function knownOf(briefs: readonly ReportBrief[], index: OpsAssetIndex | null) {
  return { saved: briefs.map((b) => ({ key: b.companyKey, name: b.companyName })), works: index?.companies ?? [] };
}

/** 목록 — 그 기간 접수가 있는 업체 + 저장된 보고서(접수가 없어진 업체도 줄로) */
export async function loadOpsList(period: string, companyKey: string): Promise<OpsListResult> {
  if (!isValidPeriod(period)) return { ok: false, code: 'bad_period', error: '기간이 맞지 않아요' };
  const [src, b, idx, lastRun] = await Promise.all([
    readOpsTickets(period),
    briefsOf(period),
    loadOpsAssetIndex(),
    readLastRun().catch(() => null),
  ]);
  if (!src.ok) return src;
  const { briefs, reportsTable } = b;
  const groups = groupByCompany(src.tickets, knownOf(briefs, idx.ok ? idx.index : null));
  const byKey = new Map(briefs.map((x) => [x.companyKey, x]));

  const rows: OpsCompanyRow[] = groups.map((g) => {
    const b = byKey.get(g.key);
    return {
      key: g.key,
      name: g.name,
      names: g.names,
      flag: g.flag,
      link: g.link,
      similar: g.similar,
      received: g.received,
      done: g.done,
      open: g.open,
      cancel: g.cancel,
      report: b ? { id: b.id, status: b.status, updatedAt: b.updatedAt } : null,
    };
  });
  const seen = new Set(groups.map((g) => g.key));
  for (const b of briefs) {
    if (seen.has(b.companyKey)) continue;
    rows.push({
      key: b.companyKey,
      name: b.companyName || b.companyKey,
      names: [],
      flag: companyFlagOf(b.companyKey),
      link: 'saved',
      similar: [],
      received: 0,
      done: 0,
      open: 0,
      cancel: 0,
      report: { id: b.id, status: b.status, updatedAt: b.updatedAt },
    });
  }
  const companies = rows.map((r) => ({ key: r.key, name: r.name, flag: r.flag, received: r.received })).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const picked = companyKey ? rows.filter((r) => r.key === companyKey) : rows;
  const totals = { companies: 0, received: 0, done: 0, open: 0, cancel: 0 };
  for (const r of picked) {
    if (r.received > 0) totals.companies += 1;
    totals.received += r.received;
    totals.done += r.done;
    totals.open += r.open;
    totals.cancel += r.cancel;
  }
  const { from, to } = periodRange(period);
  return {
    ok: true,
    period,
    from,
    to,
    today: src.today,
    rows: picked,
    companies,
    totals,
    truncated: src.truncated,
    reportsTable,
    worksNames: idx.ok ? 'ok' : 'error',
    lastRun: reportsTable === 'ok' ? lastRun : null,
  };
}

const NO_DATA = '이 기간에 이 업체의 ITAS 접수도, 저장된 고객 환경 파악 점검도 없어요';
const WORKS_MISS = '임대리스트(works) 거래처명을 못 읽어 이 업체의 접수를 찾지 못했어요 — 잠시 뒤 다시 해 보세요';

/** 지금 데이터로 자동 집계(저장 안 함) — 목록과 같은 묶기(저장된 보고서 · works 거래처명)로 업체를 찾음. 접수가 없어도 고객 환경 파악 점검이 있으면 보고서를 만들 수 있음(found) */
async function computeLive(period: string, companyKey: string) {
  const [src, b, idx, prevMap, envs] = await Promise.all([
    readOpsTickets(period),
    briefsOf(period),
    loadOpsAssetIndex(),
    readPrevAssets(prevPeriod(period), [companyKey]).catch(() => null), // 표 없음 등 — 비교 없이
    readEnvs([companyKey]),
  ]);
  if (!src.ok) return src;
  const index = idx.ok ? idx.index : null;
  const group = groupByCompany(src.tickets, knownOf(b.briefs, index)).find((g) => g.key === companyKey);
  const checks = envs.state === 'ok' ? (envs.byKey.get(companyKey) ?? []) : [];
  const g = group ?? {
    key: companyKey,
    name: companyKey === NO_NAME_KEY ? '(업체명 없음)' : (index?.companies.find((c) => c.key === companyKey)?.name ?? checks[0]?.companyName) || companyKey,
    names: [],
    flag: companyFlagOf(companyKey),
    link: 'text' as const,
    similar: [],
    tickets: [],
    received: 0,
    done: 0,
    open: 0,
    cancel: 0,
  };
  const prev = prevMap?.get(companyKey);
  return {
    ok: true as const,
    group: g,
    found: !!group || checks.length > 0,
    worksOk: idx.ok,
    auto: autoFor(period, g, g.tickets.length || index?.byCore.has(companyKey) ? index : null, idx.ok ? 'no_tickets' : idx.code, prev, envFor(envs, companyKey)),
  };
}

/** 상세 — 저장된 보고서가 있으면 그 사본(auto), 없으면 지금 계산한 미리보기 */
export async function loadOpsDetail(companyKey: string, period: string): Promise<OpsDetailResult> {
  if (!isValidPeriod(period)) return { ok: false, code: 'bad_period', error: '기간이 맞지 않아요' };
  const key = String(companyKey ?? '').slice(0, 80);
  if (!key) return { ok: false, code: 'not_found', error: '업체를 고르지 않았어요' };
  let report = null;
  let reportsTable: 'ok' | 'no_table' | 'error' = 'ok';
  try {
    report = await readReport(key, period);
  } catch (err) {
    reportsTable = isMissingTable(codeOfError(err)) ? 'no_table' : 'error';
    if (reportsTable === 'error') return dbFail(err, 'detail read');
  }
  if (report?.auto) {
    // 확정 전이면 그 뒤에 고객 환경 파악을 고쳤는지만 봄(고쳤으면 화면이 [자동 집계 다시 하기]를 안내)
    let envNewer = false;
    if (report.status !== 'final') {
      const envs = await readEnvs([key]);
      const now = envs.state === 'ok' ? latestOf(envs.byKey.get(key) ?? []) : '';
      envNewer = now > (report.auto.env.state === 'ok' ? report.auto.env.updatedAt : '');
    }
    return { ok: true, period, companyKey: key, report, auto: report.auto, live: false, envNewer, reportsTable };
  }
  const live = await computeLive(period, key);
  if (!live.ok) return { ok: false, code: live.code === 'no_table' ? 'no_table' : 'db_error', error: live.error };
  if (!live.found && !report) return { ok: false, code: 'not_found', error: live.worksOk ? NO_DATA : WORKS_MISS };
  return { ok: true, period, companyKey: key, report, auto: withoutCodes(live.auto), live: true, envNewer: false, reportsTable };
}

/** 초안 하나 만들기(상세 `초안 만들기`·`수정` 처음) — 이미 있으면 그 보고서 */
export async function createOpsReport(companyKey: string, period: string, by: string): Promise<OpsWriteResult> {
  if (!isValidPeriod(period)) return { ok: false, code: 'invalid', error: '기간이 맞지 않아요' };
  if (companyKey === NO_NAME_KEY) return { ok: false, code: 'no_company', error: '업체명이 없는 접수는 보고서를 만들 수 없어요 — ITAS 에서 업체명을 확인해 주세요' };
  try {
    const existing = await readReport(companyKey, period);
    if (existing) return { ok: true, report: existing };
    const live = await computeLive(period, companyKey);
    if (!live.ok) return { ok: false, code: 'db_error', error: live.error };
    if (!live.found) return { ok: false, code: 'not_found', error: live.worksOk ? NO_DATA : WORKS_MISS };
    const made = await insertReport({ companyKey, companyName: live.group.name, period, auto: live.auto, via: 'manual', by });
    const r = made ?? (await readReport(companyKey, period));
    if (!r) return { ok: false, code: 'db_error', error: '보고서를 만들지 못했어요 — 다시 해 보세요' };
    return { ok: true, report: r };
  } catch (err) {
    return dbFail(err, 'create');
  }
}

/** 담당자 칸 저장 — rev 가 같고 확정이 아닐 때만 */
export async function saveOpsManual(id: string, expectedRev: number, manual: unknown, by: string): Promise<OpsWriteResult> {
  try {
    const r = await updateReportManual(id, expectedRev, cleanManual(manual), by);
    if (r) return { ok: true, report: r };
    const cur = await readReportById(id);
    if (!cur) return { ok: false, code: 'not_found', error: '보고서를 찾지 못했어요' };
    if (cur.status === 'final') return { ok: false, code: 'final', error: '확정된 보고서는 고칠 수 없어요 — 먼저 `확정 풀기`를 눌러 주세요', report: cur };
    return { ok: false, code: 'conflict', error: '그 사이 다른 곳에서 이 보고서를 고쳤어요 — 내가 쓴 글은 그대로 두었으니 확인 뒤 다시 저장해 주세요', report: cur };
  } catch (err) {
    return dbFail(err, 'save');
  }
}

const NEXT: Record<OpsReportStatus, OpsReportStatus[]> = {
  draft: ['reviewed', 'final'],
  reviewed: ['draft', 'final'],
  final: ['reviewed'],
};

/** 상태 바꾸기 — 초안 ↔ 검토 완료 → 확정, 확정 → 검토 완료(확정 풀기) */
export async function setOpsStatus(id: string, expectedRev: number, to: OpsReportStatus, by: string): Promise<OpsWriteResult> {
  try {
    const cur = await readReportById(id);
    if (!cur) return { ok: false, code: 'not_found', error: '보고서를 찾지 못했어요' };
    if (cur.rev !== expectedRev) return { ok: false, code: 'conflict', error: '그 사이 다른 곳에서 이 보고서를 고쳤어요 — 다시 읽은 내용을 확인해 주세요', report: cur };
    if (!NEXT[cur.status].includes(to)) return { ok: false, code: 'invalid', error: '그 상태로는 바로 바꿀 수 없어요', report: cur };
    const r = await updateReportStatus(cur, to, by);
    if (r) return { ok: true, report: r };
    const again = await readReportById(id);
    return { ok: false, code: 'conflict', error: '그 사이 다른 곳에서 이 보고서를 고쳤어요 — 다시 읽은 내용을 확인해 주세요', ...(again ? { report: again } : {}) };
  } catch (err) {
    return dbFail(err, 'status');
  }
}

/** 자동 집계 다시 하기(사람 단추) — 초안·검토 완료만, 확정은 거절. 담당자 칸은 그대로 */
export async function refreshOpsAuto(id: string): Promise<OpsWriteResult> {
  try {
    const cur = await readReportById(id);
    if (!cur) return { ok: false, code: 'not_found', error: '보고서를 찾지 못했어요' };
    if (cur.status === 'final') return { ok: false, code: 'final', error: '확정된 보고서는 자동 집계를 다시 하지 않아요 — 먼저 `확정 풀기`를 눌러 주세요', report: cur };
    const live = await computeLive(cur.period, cur.companyKey);
    if (!live.ok) return { ok: false, code: 'db_error', error: live.error };
    const r = await updateReportAuto(cur.id, live.auto, live.found ? live.group.name : cur.companyName, { allowReviewed: true });
    if (r) return { ok: true, report: r };
    const again = await readReportById(id);
    return { ok: false, code: 'final', error: '그 사이 확정되어 자동 집계를 다시 하지 않았어요', ...(again ? { report: again } : {}) };
  } catch (err) {
    return dbFail(err, 'refresh');
  }
}
