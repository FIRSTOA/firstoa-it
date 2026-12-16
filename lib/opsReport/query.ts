import 'server-only';

/**
 * IT 운영 보고서 — 목록·상세 읽기 + 사람이 하는 쓰기(초안 하나 만들기·담당자 칸 저장·상태 바꾸기·자동 집계 다시 하기).
 * 읽기는 ITAS(읽기만)·works(읽기만)·우리 표. 쓰기는 우리 표만(store.ts). 화면 액션은 app/ops-report/actions.ts.
 */
import { groupByCompany } from './aggregate';
import { loadOpsAssetIndex } from './assets';
import { autoFor } from './generate';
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
  type ReportBrief,
} from './store';
import type { OpsCompanyRow, OpsDetailResult, OpsListResult, OpsReportStatus, OpsWriteResult } from './types';

function dbFail(err: unknown, what: string): { ok: false; code: 'no_table' | 'db_error'; error: string } {
  const code = codeOfError(err);
  if (isMissingTable(code)) return { ok: false, code: 'no_table', error: '보고서 표가 아직 없어요 — SQL 순서표 49번을 먼저 실행해 주세요' };
  console.warn(`[ops-report] ${what} ${code}`);
  return { ok: false, code: 'db_error', error: `보고서를 못 읽거나 못 썼어요(오류 ${code}) — 잠시 뒤 다시 해 보세요` };
}

/** 목록 — 그 기간 접수가 있는 업체 + 저장된 보고서(접수가 없어진 업체도 줄로) */
export async function loadOpsList(period: string, companyKey: string): Promise<OpsListResult> {
  if (!isValidPeriod(period)) return { ok: false, code: 'bad_period', error: '기간이 맞지 않아요' };
  const src = await readOpsTickets(period);
  if (!src.ok) return src;
  const groups = groupByCompany(src.tickets);

  let briefs: ReportBrief[] = [];
  let reportsTable: 'ok' | 'no_table' | 'error' = 'ok';
  let lastRun = null;
  try {
    [briefs, lastRun] = await Promise.all([listReportBriefs(period), readLastRun()]);
  } catch (err) {
    reportsTable = isMissingTable(codeOfError(err)) ? 'no_table' : 'error';
    if (reportsTable === 'error') console.warn(`[ops-report] list briefs ${codeOfError(err)}`);
  }
  const byKey = new Map(briefs.map((b) => [b.companyKey, b]));

  const rows: OpsCompanyRow[] = groups.map((g) => {
    const b = byKey.get(g.key);
    return {
      key: g.key,
      name: g.name,
      names: g.names,
      flag: g.flag,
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
  return { ok: true, period, from, to, today: src.today, rows: picked, companies, totals, truncated: src.truncated, reportsTable, lastRun };
}

/** 지금 데이터로 자동 집계(저장 안 함) — works 도 읽음 */
async function computeLive(period: string, companyKey: string) {
  const src = await readOpsTickets(period);
  if (!src.ok) return src;
  const group = groupByCompany(src.tickets).find((g) => g.key === companyKey);
  const g = group ?? {
    key: companyKey,
    name: companyKey === NO_NAME_KEY ? '(업체명 없음)' : companyKey,
    names: [],
    flag: companyFlagOf(companyKey),
    similar: [],
    tickets: [],
    received: 0,
    done: 0,
    open: 0,
    cancel: 0,
  };
  const idx = g.tickets.length ? await loadOpsAssetIndex() : { ok: false as const, code: 'no_tickets' };
  let prev;
  try {
    prev = (await readPrevAssets(prevPeriod(period), [companyKey])).get(companyKey);
  } catch {
    prev = undefined; // 표 없음 등 — 비교 없이
  }
  return { ok: true as const, group: g, found: !!group, auto: autoFor(period, g, idx.ok ? idx.index : null, idx.ok ? '' : idx.code, prev) };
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
  if (report?.auto) return { ok: true, period, companyKey: key, report, auto: report.auto, live: false, reportsTable };
  const live = await computeLive(period, key);
  if (!live.ok) return { ok: false, code: live.code === 'no_table' ? 'no_table' : 'db_error', error: live.error };
  if (!live.found && !report) return { ok: false, code: 'not_found', error: '이 기간에 이 업체의 ITAS 접수가 없어요' };
  return { ok: true, period, companyKey: key, report, auto: live.auto, live: true, reportsTable };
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
    if (!live.found) return { ok: false, code: 'not_found', error: '이 기간에 이 업체의 ITAS 접수가 없어요' };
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
