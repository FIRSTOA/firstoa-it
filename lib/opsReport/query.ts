import 'server-only';

/**
 * IT 운영 보고서 — 관리 목록·상세·기록 읽기 + 사람이 하는 쓰기(업체 등록·설정 · 초안 하나 만들기 · 담당자 칸 저장 · 상태·전송 상태 바꾸기 · 자동 집계 다시 하기).
 * 읽기는 ITAS(읽기만)·works(읽기만)·고객 환경 파악(읽기만)·우리 표. 쓰기는 우리 표만(store.ts · registry.ts). 화면 액션은 app/ops-report/actions.ts.
 * 이 앱은 카카오톡·이메일을 보내지 않음 — 전송 결과는 사람이 보낸 뒤 적음(recordOpsSend).
 * 신규 업체 수동 등록(registerOpsManualCompany·saveOpsManualCompany — SQL 71) · 빈 양식 보고서(createOpsBlankReport — ITAS 없이, 자동 취합이 절대 안 덮음): 2026-12-24.
 */
import { emptyGroup, groupByCompany } from './aggregate';
import { codesOfOthers, loadLinkRows, loadOpsAssetIndex, type OpsAssetIndex } from './assets';
import { branchKnown, branchStamp, groupDefsOf, mergeBranches, ownerOf, ownersOf } from './branches';
import { blankAuto, blankFixOps, blankReasons, blankWhy, dropTicketNums, isBlank } from './blank';
import { assetNoKey } from './detail';
import { latestOf } from './env';
import { autoFor, envFor, readEnvs } from './generate';
import { applyFixes, finalOf, isCurrent } from './lines';
import { canDeleteCompany, canUnlock, isoToKstLocal, kstLocalToIso, OPS_NEXT_SEND, OPS_NEXT_STATUS, sendTimeProblem } from './manageRules';
import { checkProfileInput, similarTo } from './manualCompany';
import { isMonthPeriod, isValidPeriod, periodLabel, prevPeriod } from './period';
import { loadPriceList } from './prices';
import {
  canRegister,
  cleanPatch,
  companiesOrNone,
  deleteCompany,
  insertManualCompany,
  isMissingColumn,
  loadCandidates,
  readCompany,
  registerCompanies,
  updateCompany,
  updateManualCompany,
  writeGroup,
  type Candidates,
} from './registry';
import { applySaving } from './saving';
import { applyAssets, applyProposals, keepSections, MANUAL_CHARS_BIG, manualTooBig, wonText, type SectionResult } from './sections';
import { readOpsTickets } from './source';
import { NO_NAME_KEY } from './company';
import {
  cleanManual,
  cleanProposal,
  clip,
  codeOfError,
  countReports,
  insertReport,
  isMissingTable,
  listEvents,
  listReportBriefs,
  listReportsOfKey,
  methodOf,
  readLastRun,
  readPrevAssets,
  readReport,
  readReportById,
  updateReportAuto,
  updateReportManual,
  updateReportSend,
  updateReportStatus,
  whyOfError,
  type ReportBrief,
} from './store';
import {
  OPS_BRANCH_NAME_MAX,
  OPS_BRANCHES_MAX,
  OPS_REASON_MAX,
  OPS_SEND_LABEL,
  OPS_STATUS_LABEL,
  type OpsAssetEdits,
  type OpsCompanyProfile,
  type OpsManualCompanyResult,
  type OpsSavingEdits,
  type OpsAuto,
  type OpsBranch,
  type OpsBranchLog,
  type OpsGroupResult,
  type OpsCandidatesResult,
  type OpsCompanyReg,
  type OpsCompanyResult,
  type OpsDeleteResult,
  type OpsDetailResult,
  type OpsFixOp,
  type OpsHistoryResult,
  type OpsListResult,
  type OpsManageRow,
  type OpsManual,
  type OpsProposalEdits,
  type OpsRegisterResult,
  type OpsReportRecord,
  type OpsReportStatus,
  type OpsSendInput,
  type OpsWriteResult,
} from './types';

const NEED_55 = '등록·전송 기록 표가 아직 없어요 — SQL 순서표 55번을 먼저 실행해 주세요';

const NEED_49 = '보고서 표가 아직 없어요 — SQL 순서표 49번을 먼저 실행해 주세요';

function dbFail(err: unknown, what: string, missing = NEED_49, head = '보고서를 못 읽거나 못 썼어요'): { ok: false; code: 'no_table' | 'db_error'; error: string } {
  const code = codeOfError(err);
  if (isMissingTable(code)) return { ok: false, code: 'no_table', error: missing };
  const why = whyOfError(err);
  console.warn(`[ops-report] ${what} ${code} ${why}`);
  return { ok: false, code: 'db_error', error: `${head} — ${why} (오류 ${code})` };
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

/** 업체 묶기에 쓰는 이미 아는 업체(company.ts resolveCompanies ①②) — 등록 업체 먼저(이름도 등록 이름), 통합 보고서에 묶은 지점 열쇠, 그다음 이 기간 보고서 */
function knownOf(regs: readonly OpsCompanyReg[], briefs: readonly ReportBrief[], index: OpsAssetIndex | null) {
  return { saved: [...regs, ...branchKnown(groupDefsOf(regs)), ...briefs.map((b) => ({ key: b.companyKey, name: b.companyName }))], works: index?.companies ?? [] };
}

/** 이 보고서의 사본이 지금 등록된 통합 보고서 구성(지점 열쇠·이름 · 대표 계약 업체명)과 다른가 — 통합이 아니었고 지금도 아니면 false */
function branchesMoved(report: OpsReportRecord, regs: readonly OpsCompanyReg[]): boolean {
  if (!report.auto) return false;
  const reg = regs.find((r) => r.key === report.companyKey);
  const want = reg?.branches.length ? `${branchStamp(reg.branches, true)}#${reg.name}` : '';
  const have = report.auto.branches?.length ? `${branchStamp(report.auto.branches, true)}#${report.companyName}` : '';
  return want !== have;
}

/**
 * 관리 목록 — 등록 업체(사용 중) + 이 기간 보고서가 저장된 업체(등록을 중지했거나 안 했어도 — 지난 보고서가 사라져 보이지 않게).
 * 등록 표(SQL 55)가 아직 없으면 이 기간 접수가 있는 업체(이름이 확실한 것)를 미리보기로 보여 줌(reg 'unknown').
 */
export async function loadOpsList(period: string): Promise<OpsListResult> {
  if (!isValidPeriod(period)) return { ok: false, code: 'bad_period', error: '기간이 맞지 않아요' };
  const [src, b, regs, idx, lastRun] = await Promise.all([
    readOpsTickets(period),
    briefsOf(period),
    companiesOrNone(),
    loadOpsAssetIndex(),
    readLastRun().catch(() => null),
  ]);
  if (!src.ok) return src;
  const { briefs, reportsTable } = b;
  const groups = groupByCompany(src.tickets, knownOf(regs.list, briefs, idx.ok ? idx.index : null));
  // 통합 보고서 — 대표 줄 = 지점들을 합친 숫자, 묶인 지점은 따로 줄을 안 냄(그 달에 따로 저장된 보고서가 있을 때만 '통합: X' 로)
  const defs = groupDefsOf(regs.list);
  const owners = ownersOf(defs);
  const merged = new Map(mergeBranches(groups, defs).map((g) => [g.key, g]));
  const groupOf = new Map(groups.map((g) => [g.key, g]));
  const regOf = new Map(regs.list.map((r) => [r.key, r]));
  const briefOf = new Map(briefs.map((x) => [x.companyKey, x]));
  const own = (r: OpsCompanyReg) => !ownerOf(owners, r.key);
  const active = regs.list.filter((r) => r.active && own(r));

  const keys = new Set([...active.map((r) => r.key), ...briefs.map((x) => x.companyKey), ...(regs.state === 'ok' ? [] : groups.filter((g) => g.flag === '').map((g) => g.key))]);
  const rows: OpsManageRow[] = [...keys].map((key) => {
    const under = ownerOf(owners, key);
    const g = (under ? undefined : merged.get(key)) ?? groupOf.get(key);
    const r = regOf.get(key);
    const rep = briefOf.get(key);
    return {
      key,
      name: r?.name || g?.name || rep?.companyName || key,
      names: g?.names ?? [],
      reg: regs.state !== 'ok' ? 'unknown' : !r ? 'none' : r.active ? 'active' : 'stopped',
      ...(r?.profile ? { manual: true as const } : {}),
      ...(r?.branches.length && !under ? { branches: r.branches.length } : {}),
      ...(under ? { memberOf: regOf.get(under)?.name ?? under } : {}),
      live: { received: g?.received ?? 0, done: g?.done ?? 0, open: g?.open ?? 0 },
      report: rep ? { id: rep.id, status: rep.status, rev: rep.rev, counts: rep.counts, autoCounts: rep.autoCounts, send: rep.send, ...(rep.blank ? { blank: rep.blank } : {}) } : null,
    };
  });
  rows.sort((x, y) => (y.report?.counts ?? y.live).received - (x.report?.counts ?? x.live).received || x.name.localeCompare(y.name, 'ko'));
  return {
    ok: true,
    period,
    rows,
    cs: src.cs,
    registered: active.length,
    stopped: regs.list.filter((r) => !r.active && own(r)).length,
    unregistered: regs.state === 'ok' ? groups.filter((g) => g.flag === '' && !regOf.has(g.key) && !owners.has(g.key)).length : 0,
    truncated: src.truncated,
    reportsTable,
    companiesTable: regs.state,
    worksNames: idx.ok ? 'ok' : 'error',
    lastRun: reportsTable === 'ok' ? lastRun : null,
  };
}

// ───────── 등록 업체 ─────────

/** 등록창 업체 목록(ITAS 접수 이력 전체 — 읽기만) */
export async function loadOpsCandidates(): Promise<OpsCandidatesResult> {
  const [c, reportsTable] = await Promise.all([
    loadCandidates(),
    readLastRun().then(
      () => 'ok' as const,
      (err) => (isMissingTable(codeOfError(err)) ? ('no_table' as const) : ('error' as const)),
    ),
  ]);
  if (!c.ok) return c;
  return {
    ok: true,
    rows: c.rows,
    truncated: c.truncated,
    reportsTable,
    companiesTable: c.companiesTable,
    worksNames: c.worksNames,
    groups: c.groups,
    branchesReady: c.branchesReady,
    profileReady: c.profileReady,
  };
}

/** 고른 업체 등록 — 목록을 서버가 다시 만들어 그 안에 있는 열쇠만(이름도 그 목록 것) */
export async function registerOpsCompanies(keys: readonly string[], by: string): Promise<OpsRegisterResult> {
  const want = new Set(keys);
  if (!want.size) return { ok: false, code: 'invalid', error: '등록할 업체를 골라 주세요' };
  const c = await loadCandidates();
  if (!c.ok) return { ok: false, code: 'db_error', error: c.error };
  if (c.companiesTable === 'no_table') return { ok: false, code: 'no_table', error: NEED_55 };
  if (c.companiesTable === 'error') return { ok: false, code: 'db_error', error: '등록 업체를 못 읽었어요 — 잠시 뒤 다시 해 보세요' };
  if (c.worksNames === 'error') return { ok: false, code: 'works', error: '임대리스트(works) 거래처명을 못 읽어 업체를 정확히 묶을 수 없어요 — 잠시 뒤 다시 해 보세요(등록한 것 없음)' };
  // 통합 보고서에 묶인 업체(대표·지점)는 개별 등록하지 않음 — [통합 보고서 등록]에서 관리
  const picked = c.rows.filter((r) => want.has(r.key) && canRegister(r) && !r.group);
  try {
    const r = await registerCompanies(picked, by);
    console.log(`[ops-report] register want=${want.size} added=${r.added} resumed=${r.resumed} already=${r.already}`);
    return { ok: true, ...r, skipped: want.size - picked.length };
  } catch (err) {
    return dbFail(err, 'register', NEED_55);
  }
}

export async function loadOpsCompany(key: string): Promise<OpsCompanyResult> {
  try {
    const r = await readCompany(key);
    return r ? { ok: true, company: r } : { ok: false, code: 'not_found', error: '등록한 업체가 아니에요 — [+ 업체 등록]에서 먼저 등록해 주세요' };
  } catch (err) {
    return dbFail(err, 'company read', NEED_55);
  }
}

// ───────── 신규 업체 수동 등록(SQL 71 — 2026-12-24 사용자 "ITAS 에 등록되지 않은 신규 유지보수 고객도 월간 보고서를") ─────────

const NEED_71 = '신규 업체를 손으로 등록할 칸이 아직 없어요 — Supabase SQL Editor 에서 SQL 순서표 71번(ops_report_schema.sql 블록 G)을 먼저 실행해 주세요(실행 전에는 수동 등록을 막아 두었어요)';
const MANUAL_CONFLICT = '그 사이 다른 곳에서 이 업체를 고쳤어요 — 저장하지 않았으니 새로 읽은 내용을 확인한 뒤 다시 저장해 주세요';

/** 수동 등록·수정 전 — 등록 표·SQL 71·임대리스트 거래처명·ITAS 업체 목록을 다 읽었을 때만(같은 업체가 있는지 확실히 볼 수 있을 때만) */
async function manualCandidates(): Promise<{ ok: true; c: Candidates } | { ok: false; code: 'no_table' | 'no_sql' | 'db_error' | 'works'; error: string }> {
  const c = await loadCandidates();
  if (!c.ok) return { ok: false, code: 'db_error', error: c.error };
  if (c.companiesTable === 'no_table') return { ok: false, code: 'no_table', error: NEED_55 };
  if (c.companiesTable === 'error') return { ok: false, code: 'db_error', error: '등록 업체를 못 읽었어요 — 잠시 뒤 다시 해 보세요(저장한 것 없음)' };
  if (!c.profileReady) return { ok: false, code: 'no_sql', error: NEED_71 };
  if (c.worksNames === 'error') return { ok: false, code: 'works', error: '임대리스트(works) 거래처명을 못 읽어 같은 업체가 있는지 정확히 확인할 수 없어요 — 잠시 뒤 다시 해 보세요(저장한 것 없음)' };
  if (c.truncated) return { ok: false, code: 'works', error: 'ITAS 업체 목록을 끝까지 읽지 못해 같은 업체가 있는지 확인할 수 없어요 — 팀장에게 알려 주세요(저장한 것 없음)' };
  return { ok: true, c };
}

/**
 * 이 열쇠·이름으로 등록해도 되나 — self = 고치는 업체의 지금 열쇠(새로 등록이면 null).
 * ① 같은 열쇠가 등록 업체에 있음(사용 중·중지) → 중복 ② ITAS 접수 이력이 있는 업체 → [개별 업체 등록]으로
 * ③ 이 열쇠를 넣고 다시 묶으면 ITAS 접수가 다른 업체에서 옮겨 옴(또는 이 업체에서 빠져나감) → 등록 안 함(이름이 비슷하다고 합치지 않음)
 * ④ 비슷한 이름 → confirmSimilar 없으면 되묻기
 */
function manualClash(c: Candidates, key: string, name: string, self: string | null, confirmSimilar: boolean): Extract<OpsManualCompanyResult, { ok: false }> | null {
  const same = c.rows.find((r) => r.key === key && r.key !== self);
  if (same?.state === 'new')
    return { ok: false, code: 'itas', error: `「${same.name}」은(는) ITAS 접수 이력이 있는 업체예요(접수 ${same.received}건) — 수동 등록 대신 [개별 업체 등록] 목록에서 골라 등록해 주세요(저장한 것 없음)` };
  if (same)
    return {
      ok: false,
      code: 'dup',
      error: `같은 이름의 업체가 이미 등록돼 있어요 — 「${same.name}」(${same.state === 'active' ? '사용 중' : '등록 중지'}${same.manual ? ' · 수동 등록' : ''}${same.group ? ` · 통합: ${same.group.name}` : ''}). 다른 지점이면 지점명을 적어 주세요(저장한 것 없음)`,
    };
  const saved = [...c.known.saved.filter((k) => k.key !== self), { key, name }];
  const again = groupByCompany(c.tickets, { saved, works: c.known.works });
  const from = new Map<string, number>();
  let into = 0;
  let out = 0;
  for (const g of again) {
    for (const t of g.tickets) {
      const was0 = c.ticketKeys.get(t.id) ?? '';
      const was = self && was0 === self ? key : was0;
      if (was === g.key) continue;
      if (g.key === key) {
        into += 1;
        from.set(was0, (from.get(was0) ?? 0) + 1);
      } else out += 1;
    }
  }
  if (into) {
    const nameOf = (k: string) => c.rows.find((r) => r.key === k)?.name || k;
    const list = [...from.entries()].slice(0, 3).map(([k, n]) => `${nameOf(k)} ${n}건`).join(', ');
    return { ok: false, code: 'moves', error: `이 이름으로 등록하면 지금 다른 업체로 묶인 ITAS 접수 ${into}건(${list})이 이 업체로 옮겨 와요 — 다른 업체의 접수가 섞이지 않게 저장하지 않았어요. 지점명을 붙이거나 정확한 상호로 적어 주세요` };
  }
  if (out) return { ok: false, code: 'moves', error: `이름을 바꾸면 지금 이 업체로 묶인 ITAS 접수 ${out}건이 다른 업체로 옮겨 가요 — 저장하지 않았어요` };
  if (!confirmSimilar) {
    const near = similarTo(
      key,
      c.rows.filter((r) => r.key !== self).map((r) => ({ key: r.key, name: r.name })),
    );
    if (near.length) return { ok: false, code: 'similar', similar: near, error: `비슷한 이름의 업체가 있어요 — ${near.join(', ')}. 같은 업체가 아니면 [그래도 등록]을 눌러 주세요` };
  }
  return null;
}

/** 손으로 등록 — ITAS 접수 이력이 없어도 됨. 자동 생성은 꺼 둔 채(빈 양식으로 씀). ITAS·임대리스트는 안 건드림 */
export async function registerOpsManualCompany(input: unknown, confirmSimilar: boolean, by: string): Promise<OpsManualCompanyResult> {
  const chk = checkProfileInput(input);
  if (!chk.ok) return { ok: false, code: 'invalid', error: chk.error };
  const g = await manualCandidates();
  if (!g.ok) return g;
  const clash = manualClash(g.c, chk.key, chk.name, null, confirmSimilar);
  if (clash) return clash;
  const profile: OpsCompanyProfile = { manual: true, ...chk.value, at: new Date().toISOString(), by };
  try {
    const saved = await insertManualCompany(chk.key, chk.name, profile, by);
    if (!saved) return { ok: false, code: 'dup', error: '그 사이 같은 이름의 업체가 먼저 등록됐어요 — 목록을 새로 읽어 확인해 주세요(저장한 것 없음)' };
    const seen = await readCompany(chk.key);
    if (!seen?.profile || seen.name !== chk.name || seen.profile.base !== chk.value.base || seen.profile.branch !== chk.value.branch)
      return { ok: false, code: 'db_error', error: '저장한 뒤 다시 읽었더니 다르게 저장돼 있어요 — 목록을 새로 읽어 확인해 주세요' };
    console.log('[ops-report] manual company add ok');
    return { ok: true, company: seen, text: `「${chk.name}」을(를) 신규 업체로 등록했어요 — 목록의 [월간 보고서 생성]에서 [빈 양식으로 작성]을 고르면 보고서를 직접 쓸 수 있어요` };
  } catch (err) {
    if (isMissingColumn(codeOfError(err))) return { ok: false, code: 'no_sql', error: NEED_71 };
    return dbFail(err, 'manual company add', NEED_55, '업체를 등록하지 못했어요');
  }
}

/**
 * 손으로 등록한 업체 고치기 — 담당자·연락처·계약 시작일·비고는 늘, 업체명·지점명은 이 업체로 저장된 보고서가 없고 통합 보고서에 안 묶였을 때만
 * (보고서와 이어진 이름을 바꾸면 지난 보고서가 다른 업체처럼 갈라짐). 이름을 바꾸면 등록할 때와 같은 검사를 다시 함.
 */
export async function saveOpsManualCompany(key: string, rev: number, input: unknown, confirmSimilar: boolean, by: string): Promise<OpsManualCompanyResult> {
  const chk = checkProfileInput(input);
  if (!chk.ok) return { ok: false, code: 'invalid', error: chk.error };
  const g = await manualCandidates();
  if (!g.ok) return g;
  try {
    const cur = await readCompany(key);
    if (!cur) return { ok: false, code: 'not_found', error: '등록한 업체가 아니에요 — 이미 지웠을 수 있어요. 목록을 새로 읽어 주세요' };
    if (!cur.profile) return { ok: false, code: 'invalid', error: 'ITAS 업체 목록에서 등록한 업체는 여기서 고치지 않아요 — 목록의 [설정]을 써 주세요', company: cur };
    if (cur.rev !== rev) return { ok: false, code: 'conflict', error: MANUAL_CONFLICT, company: cur };
    if (chk.name !== cur.name || chk.key !== cur.key) {
      const row = g.c.rows.find((r) => r.key === cur.key);
      if (cur.branches.length || row?.group) return { ok: false, code: 'locked', error: '통합 보고서에 묶인 업체라 업체명·지점명은 바꿀 수 없어요 — 담당자·연락처·계약 시작일·비고만 고칠 수 있어요', company: cur };
      const reports = await countReports(cur.key);
      if (reports) return { ok: false, code: 'locked', error: `이 업체로 저장된 보고서가 ${reports}건 있어 업체명·지점명은 바꿀 수 없어요(지난 보고서와 이어진 이름) — 담당자·연락처·계약 시작일·비고만 고칠 수 있어요`, company: cur };
      const clash = manualClash(g.c, chk.key, chk.name, cur.key, confirmSimilar);
      if (clash) return { ...clash, company: cur };
    }
    const profile: OpsCompanyProfile = { manual: true, ...chk.value, at: cur.profile.at, by: cur.profile.by };
    const r = await updateManualCompany(cur, { key: chk.key, name: chk.name, profile }, by);
    if (r === 'dup') return { ok: false, code: 'dup', error: '그 사이 같은 이름의 업체가 먼저 등록됐어요 — 저장하지 않았으니 목록을 새로 읽어 확인해 주세요', company: cur };
    if (!r) {
      const now = await readCompany(key);
      return { ok: false, code: 'conflict', error: MANUAL_CONFLICT, ...(now ? { company: now } : {}) };
    }
    const seen = await readCompany(chk.key);
    if (!seen?.profile || seen.name !== chk.name || JSON.stringify({ ...seen.profile }) !== JSON.stringify(profile))
      return { ok: false, code: 'db_error', error: '저장한 뒤 다시 읽었더니 다르게 저장돼 있어요 — 목록을 새로 읽어 확인해 주세요', ...(seen ? { company: seen } : {}) };
    console.log(`[ops-report] manual company save ok renamed=${chk.key !== cur.key}`);
    return { ok: true, company: seen, text: `「${chk.name}」 업체 정보를 저장했어요` };
  } catch (err) {
    if (isMissingColumn(codeOfError(err))) return { ok: false, code: 'no_sql', error: NEED_71 };
    return dbFail(err, 'manual company save', NEED_55, '업체 정보를 저장하지 못했어요');
  }
}

/** 설정 저장·등록 중지·다시 사용 */
export async function saveOpsCompany(key: string, rev: number, patch: unknown, by: string): Promise<OpsCompanyResult> {
  const clean = cleanPatch(patch);
  if (!clean) return { ok: false, code: 'invalid', error: '설정 값이 맞지 않아요 — 발송 방법과 발송 예정일(1~31일)을 확인해 주세요' };
  try {
    const cur = await readCompany(key);
    if (!cur) return { ok: false, code: 'not_found', error: '등록한 업체가 아니에요' };
    const r = cur.rev === rev ? await updateCompany(cur, clean, by) : null;
    if (r) return { ok: true, company: r };
    const now = await readCompany(key);
    return { ok: false, code: 'conflict', error: '그 사이 다른 곳에서 이 설정을 고쳤어요 — 새로 읽은 내용을 확인한 뒤 다시 저장해 주세요', ...(now ? { company: now } : {}) };
  } catch (err) {
    return dbFail(err, 'company save', NEED_55);
  }
}

/**
 * 등록 업체를 지워도 되나 — 지우지 않고 보기만. 화면이 확인 창을 띄우기 전과 서버가 지우기 직전에 같은 함수로 봄.
 * - AS 접수(전체 기간·처리완료 포함 — 등록창과 같은 묶기·세는 법)나 저장된 보고서가 하나라도 있으면 linked. AS 이력을 다 못 읽었으면 '없음'으로 보지 않고 unsure.
 * - 관리자(그룹웨어 로그인 ADMIN)가 아니면 denied.
 */
export async function checkOpsCompanyDelete(key: string, role: string): Promise<OpsDeleteResult> {
  try {
    const cur = await readCompany(key);
    if (!cur) return { ok: false, code: 'not_found', error: '등록한 업체가 아니에요 — 이미 지웠을 수 있어요. [조회]를 눌러 목록을 새로 읽어 주세요' };
    // 통합 보고서 줄을 지우면 지점 연결과 그 변경 이력이 같이 사라짐 — 먼저 풀게 함
    if (cur.branches.length) return { ok: false, code: 'linked', error: `${cur.name} — 지점 ${cur.branches.length}곳을 묶은 통합 보고서라 삭제할 수 없어요\n\n[+ 업체 등록] → [통합 보고서 등록]에서 지점을 모두 빼 통합을 푼 뒤 다시 해 주세요. 보고서를 더 만들지 않으려면 [설정]에서 [등록 중지]를 눌러 주세요.` };
    const [c, reports] = await Promise.all([loadCandidates(), countReports(key)]);
    if (!c.ok) return { ok: false, code: 'db_error', error: `AS 이력을 확인하지 못해 삭제하지 않았어요 — ${c.error}` };
    const as = c.rows.find((r) => r.key === key);
    if (as?.received || reports) {
      const why = [as?.received ? `· AS 접수·처리완료 이력 ${as.received}건${as.lastDate ? `(마지막 접수 ${as.lastDate})` : ''}` : '', reports ? `· 저장된 보고서 ${reports}건` : ''].filter(Boolean);
      return { ok: false, code: 'linked', error: `${cur.name} — 연결된 이력이 있어 삭제할 수 없어요\n\n${why.join('\n')}\n\n이력은 지우지 않았어요. 보고서를 더 만들지 않으려면 [설정]에서 [등록 중지]를 눌러 주세요.` };
    }
    if (!as || c.truncated || c.worksNames === 'error') return { ok: false, code: 'unsure', error: 'AS 이력을 끝까지 확인하지 못해 삭제하지 않았어요 — 잠시 뒤 다시 해 보세요' };
    if (!canDeleteCompany(role)) return { ok: false, code: 'denied', error: '업체 삭제는 관리자만 할 수 있어요 — 오른쪽 위 [로그인]에서 그룹웨어 관리자 계정으로 로그인한 뒤 다시 눌러 주세요' };
    return { ok: true, name: cur.name, rev: cur.rev };
  } catch (err) {
    return dbFail(err, 'company delete check', NEED_55, '삭제할 수 있는지 확인하지 못했어요');
  }
}

/** 잘못 등록한 업체 지우기 — 등록 줄 하나만. ITAS 접수·보고서는 건드리지 않음. rev = 확인 창을 띄울 때 본 설정 번호 */
export async function deleteOpsCompany(key: string, rev: number, role: string): Promise<OpsDeleteResult> {
  const can = await checkOpsCompanyDelete(key, role);
  if (!can.ok) return can;
  try {
    if (can.rev === rev && (await deleteCompany(key, rev))) {
      console.log('[ops-report] company delete ok');
      return can;
    }
    return { ok: false, code: 'conflict', error: '그 사이 다른 곳에서 이 업체를 고쳤어요 — 삭제하지 않았으니 확인한 뒤 다시 눌러 주세요' };
  } catch (err) {
    if (codeOfError(err) === '42501') return { ok: false, code: 'no_grant', error: 'DB 에서 업체 지우기 권한이 아직 꺼져 있어 삭제하지 못했어요 — Supabase SQL Editor 에서 SQL 순서표 60번을 먼저 실행해 주세요' };
    return dbFail(err, 'company delete', NEED_55, '삭제하지 못했어요');
  }
}

// ───────── 보고서 ─────────

const NO_DATA = '이 기간에 이 업체의 ITAS 접수도, 저장된 고객 환경 파악 점검도 없어요';
const WORKS_MISS = '임대리스트(works) 거래처명을 못 읽어 이 업체의 접수를 찾지 못했어요 — 잠시 뒤 다시 해 보세요';

/** 지금 데이터로 자동 집계(저장 안 함) — 목록과 같은 묶기로 업체를 찾음. 접수가 없어도 등록 업체이거나 고객 환경 파악 점검이 있으면 보고서를 만들 수 있음(found) */
async function computeLive(period: string, companyKey: string) {
  const [src, b, regs, idx, prevMap, envs] = await Promise.all([
    readOpsTickets(period, { detail: true }),
    briefsOf(period),
    companiesOrNone(),
    loadOpsAssetIndex(),
    readPrevAssets(prevPeriod(period), [companyKey]).catch(() => null), // 표 없음 등 — 비교 없이
    readEnvs([companyKey]),
  ]);
  if (!src.ok) return src;
  const index = idx.ok ? idx.index : null;
  // 통합 보고서(대표 열쇠)면 지점들을 합친 묶음 — 묶인 지점 열쇠로 열면 그 지점 접수만(합치지 않음)
  const defs = groupDefsOf(regs.list);
  const raw = groupByCompany(src.tickets, knownOf(regs.list, b.briefs, index));
  const under = ownerOf(ownersOf(defs), companyKey);
  const group = (under ? raw : mergeBranches(raw, defs)).find((g) => g.key === companyKey);
  const checks = envs.state === 'ok' ? (envs.byKey.get(companyKey) ?? []) : [];
  const reg = regs.list.find((r) => r.key === companyKey);
  const g =
    group ??
    emptyGroup(companyKey, companyKey === NO_NAME_KEY ? '(업체명 없음)' : (reg?.name ?? index?.companies.find((c) => c.key === companyKey)?.name ?? checks[0]?.companyName) || companyKey);
  const rows = index && g.tickets.length ? await loadLinkRows(g.tickets) : null;
  return {
    ok: true as const,
    group: g,
    regs: regs.list,
    memberOf: under ? { key: under, name: regs.list.find((r) => r.key === under)?.name ?? under } : null,
    found: !!group || !!reg || checks.length > 0,
    worksOk: idx.ok,
    csFailed: src.cs.state === 'failed',
    auto: autoFor(period, g, index, idx.ok ? '' : idx.code, prevMap?.get(companyKey), envFor(envs, companyKey), rows),
  };
}

/**
 * 확정 전 보고서를 새로 취합해 저장 — why form = 예전 부록 모양(2026-12-17 "수정이 실제 화면에 반영되지 않았어") · branches = 통합 보고서의 지점을 더하거나 뺌(2026-12-21).
 * [자동 집계 다시 하기]와 같은 일이라 담당자 글·보정은 그대로. 원본을 하나라도 못 읽었으면 **안 바꿈**(멀쩡한 사본을 빈 값으로 덮지 않게) → null. 확정은 절대 안 바꿈.
 */
async function renewAuto(cur: OpsReportRecord, why: 'form' | 'branches' = 'form'): Promise<{ report: OpsReportRecord; diff: string } | null> {
  if (!cur.auto || cur.status === 'final' || isBlank(cur.auto)) return null;
  try {
    const live = await computeLive(cur.period, cur.companyKey);
    if (!live.ok || !live.found || !live.worksOk || live.csFailed || live.auto.linkMiss || live.auto.env.state === 'error') return null;
    // 모양만 바꾸는데 접수가 0건이 되면 무언가 못 읽은 것 — 지점을 뺀 때는 0건이 맞을 수 있음
    if (why === 'form' && cur.auto.counts.received > 0 && live.auto.counts.received === 0) return null;
    const report = await updateReportAuto(cur.id, live.auto, live.group.name, { allowReviewed: true });
    if (!report?.auto) return null;
    const [was, now] = [cur.auto, report.auto].map((a) => finalOf(a, cur.manual).auto);
    const assets = (a: OpsAuto): number | null => (a.assets.state === 'ok' ? a.assets.total : null);
    const diff = ([['접수', was.counts.received, now.counts.received, '건'], ['완료', was.counts.done, now.counts.done, '건'], ['관리 자산', assets(was), assets(now), '대']] as const)
      .filter(([, a, b]) => a !== b)
      .map(([k, a, b, unit]) => `${k} ${a === null ? '확인 필요' : `${a}${unit}`} → ${b === null ? '확인 필요' : `${b}${unit}`}`)
      .join(' · ');
    console.log(`[ops-report] renew ok why=${why} status=${cur.status}`);
    return { report, diff };
  } catch (err) {
    console.warn(`[ops-report] renew ${codeOfError(err)}`);
    return null;
  }
}

/** 상세·인쇄 — 저장된 보고서가 있으면 그 사본(auto — 확정 전인데 예전 부록 모양이면 먼저 새로 취합), 없으면 지금 계산한 미리보기 */
export async function loadOpsDetail(companyKey: string, period: string): Promise<OpsDetailResult> {
  if (!isValidPeriod(period)) return { ok: false, code: 'bad_period', error: '기간이 맞지 않아요' };
  const key = String(companyKey ?? '').slice(0, 80);
  if (!key) return { ok: false, code: 'not_found', error: '업체를 고르지 않았어요' };
  let report: OpsReportRecord | null = null;
  let reportsTable: 'ok' | 'no_table' | 'error' = 'ok';
  try {
    report = await readReport(key, period);
  } catch (err) {
    reportsTable = isMissingTable(codeOfError(err)) ? 'no_table' : 'error';
    if (reportsTable === 'error') return dbFail(err, 'detail read');
  }
  const regs = await companiesOrNone();
  const defs = groupDefsOf(regs.list);
  const under = ownerOf(ownersOf(defs), key);
  const memberOf = under ? { key: under, name: regs.list.find((r) => r.key === under)?.name ?? under } : null;
  const def = under ? undefined : defs.find((d) => d.key === key);
  const regRow = regs.list.find((r) => r.key === key);
  const manualCompany = !!regRow?.profile;
  /** 등록·사용 중 — 빈 양식은 이런 업체만(createOpsBlankReport 와 같은 조건) */
  const activeReg = regRow?.active === true;
  let renewed: { why: 'form' | 'branches'; diff: string } | null = null;
  // 통합 보고서의 지점 구성이 사본과 다르면(확정 전만) 지금 구성으로 다시 취합 — 확정은 그때 구성 그대로
  const moved = !!report && regs.state === 'ok' && branchesMoved(report, regs.list);
  if (report?.auto && report.status !== 'final' && !isBlank(report.auto) && (!isCurrent(report.auto) || moved)) {
    const why = moved ? 'branches' : 'form';
    const r = await renewAuto(report, why);
    if (r) {
      report = r.report;
      renewed = { why, diff: r.diff };
    }
  }
  const groupOf = (shown: OpsAuto, rec: OpsReportRecord | null): { branches: { key: string; name: string }[]; stale: boolean } | null =>
    def || shown.branches?.length ? { branches: (def?.branches ?? []).map((b) => ({ key: b.key, name: b.name })), stale: !!rec && regs.state === 'ok' && branchesMoved(rec, regs.list) } : null;
  if (report?.auto) {
    // 확정 전이면 그 뒤에 고객 환경 파악을 고쳤는지만 봄(고쳤으면 화면이 [자동 집계 다시 하기]를 안내)
    let envNewer = false;
    if (report.status !== 'final' && !isBlank(report.auto)) {
      const envs = await readEnvs([key]);
      const now = envs.state === 'ok' ? latestOf(envs.byKey.get(key) ?? []) : '';
      envNewer = now > (report.auto.env.state === 'ok' ? report.auto.env.updatedAt : '');
    }
    return { ok: true, period, companyKey: key, report, auto: report.auto, live: false, envNewer, renewed, group: groupOf(report.auto, report), memberOf, reportsTable, manualCompany, activeReg };
  }
  const live = await computeLive(period, key);
  if (!live.ok) return { ok: false, code: live.code === 'no_table' ? 'no_table' : 'db_error', error: live.error };
  if (!live.found && !report) return { ok: false, code: 'not_found', error: live.worksOk ? NO_DATA : WORKS_MISS };
  return { ok: true, period, companyKey: key, report, auto: live.auto, live: true, envNewer: false, renewed: null, group: groupOf(live.auto, null), memberOf, reportsTable, manualCompany, activeReg };
}

/** 통합 보고서에 묶인 지점으로는 보고서를 따로 만들거나 다시 집계하지 않음 */
const memberNo = (m: { name: string }): string => `이 업체는 통합 보고서 「${m.name}」에 묶인 지점이에요 — 통합 보고서에서 만들어 주세요(이 지점 접수는 통합 보고서에 들어가요)`;

/** 초안 하나 만들기(상세 `초안 만들기`·`수정` 처음) — 이미 있으면 그 보고서 */
export async function createOpsReport(companyKey: string, period: string, by: string): Promise<OpsWriteResult> {
  if (!isValidPeriod(period)) return { ok: false, code: 'invalid', error: '기간이 맞지 않아요' };
  if (companyKey === NO_NAME_KEY) return { ok: false, code: 'no_company', error: '업체명이 없는 접수는 보고서를 만들 수 없어요 — ITAS 에서 업체명을 확인해 주세요' };
  try {
    const existing = await readReport(companyKey, period);
    if (existing) return { ok: true, report: existing };
    const live = await computeLive(period, companyKey);
    if (!live.ok) return { ok: false, code: 'db_error', error: live.error };
    if (live.memberOf) return { ok: false, code: 'invalid', error: memberNo(live.memberOf) };
    if (!live.found) return { ok: false, code: 'not_found', error: live.worksOk ? NO_DATA : WORKS_MISS };
    const made = await insertReport({ companyKey, companyName: live.group.name, period, auto: live.auto, via: 'manual', by });
    const r = made ?? (await readReport(companyKey, period));
    if (!r) return { ok: false, code: 'db_error', error: '보고서를 만들지 못했어요 — 다시 해 보세요' };
    return { ok: true, report: r };
  } catch (err) {
    return dbFail(err, 'create');
  }
}

/**
 * 빈 양식으로 보고서 만들기(2026-12-24) — ITAS·임대리스트·점검을 읽지 않고 같은 디자인의 빈 사본(blank.blankAuto). 월간·등록(사용 중) 업체만.
 * 같은 업체·같은 달 보고서가 이미 있으면(자동 취합이든 빈 양식이든) 만들지 않음(겹침 막기 — DB 유일 열쇠도 같음).
 * 통합 보고서(지점 ITAS 를 합치는 보고서)·묶인 지점은 안 됨.
 */
export async function createOpsBlankReport(companyKey: string, period: string, by: string): Promise<OpsWriteResult> {
  if (!isMonthPeriod(period)) return { ok: false, code: 'invalid', error: '빈 양식은 월간 보고서만 만들 수 있어요 — 기간을 월로 골라 주세요' };
  const key = String(companyKey ?? '').slice(0, 80);
  if (!key || key === NO_NAME_KEY) return { ok: false, code: 'no_company', error: '업체를 골라 주세요' };
  try {
    const regs = await companiesOrNone();
    if (regs.state === 'no_table') return { ok: false, code: 'no_table', error: NEED_55 };
    if (regs.state === 'error') return { ok: false, code: 'db_error', error: '등록 업체를 못 읽었어요 — 잠시 뒤 다시 해 보세요(만든 것 없음)' };
    const reg = regs.list.find((r) => r.key === key);
    if (!reg) return { ok: false, code: 'not_found', error: '등록한 업체만 빈 양식으로 만들 수 있어요 — [+ 업체 등록]에서 먼저 등록해 주세요' };
    if (!reg.active) return { ok: false, code: 'invalid', error: '등록을 중지한 업체예요 — 목록의 [설정]에서 [다시 사용]으로 바꾼 뒤 만들어 주세요' };
    const under = ownerOf(ownersOf(groupDefsOf(regs.list)), key);
    if (under) return { ok: false, code: 'invalid', error: memberNo({ name: regs.list.find((r) => r.key === under)?.name ?? under }) };
    if (reg.branches.length) return { ok: false, code: 'invalid', error: '통합 보고서는 지점들의 ITAS 접수를 합쳐 만드는 보고서라 빈 양식으로 만들지 않아요 — [자동 취합 보고서]로 만들어 주세요' };
    const existsNo = (r: OpsReportRecord): OpsWriteResult => ({
      ok: false,
      code: 'exists',
      error: `${reg.name}의 ${periodLabel(period)} 보고서가 이미 있어요(${r.auto && isBlank(r.auto) ? '빈 양식' : '자동 취합'} · ${OPS_STATUS_LABEL[r.status]}) — 같은 업체·같은 달에는 하나만 만들 수 있어요. 목록에서 [열기]로 이어서 써 주세요`,
      report: r,
    });
    const existing = await readReport(key, period);
    if (existing) return existsNo(existing);
    const made = await insertReport({ companyKey: key, companyName: reg.name, period, auto: blankAuto(period, { key, name: reg.name }, new Date().toISOString()), via: 'manual', by });
    if (!made) {
      const again = await readReport(key, period);
      return again ? existsNo(again) : { ok: false, code: 'db_error', error: '보고서를 만들지 못했어요 — 다시 해 보세요' };
    }
    const seen = (await readReportById(made.id).catch(() => null)) ?? made;
    if (!seen.auto || !isBlank(seen.auto)) return { ok: false, code: 'db_error', error: '만든 뒤 다시 읽었더니 빈 양식으로 저장돼 있지 않아요 — 목록을 새로 읽어 확인해 주세요', report: seen };
    console.log('[ops-report] blank create ok');
    return { ok: true, report: seen };
  } catch (err) {
    return dbFail(err, 'blank create');
  }
}

const FINAL_NO = '확정된 보고서는 고칠 수 없어요 — 먼저 `확정 풀기`를 눌러 주세요';
const CONFLICT = '그 사이 다른 곳에서 이 보고서를 고쳤어요 — 내가 쓴 글은 그대로 두었으니 확인 뒤 다시 저장해 주세요';

/** 쓴 뒤 DB 를 다시 읽어 정말 그 값인지 봄 — 다시 읽기만 안 되면 쓰면서 DB 가 돌려준 줄을 씀. 그 사이 다른 사람이 또 고쳤으면(rev 가 더 큼) 최신 줄 */
async function confirmSaved(r: OpsReportRecord, made: OpsManual): Promise<OpsWriteResult> {
  const seen = (await readReportById(r.id).catch(() => null)) ?? r;
  if (seen.rev === r.rev && JSON.stringify(seen.manual) !== JSON.stringify(cleanManual(made))) {
    console.warn('[ops-report] saved value mismatch');
    return { ok: false, code: 'db_error', error: '저장한 뒤 DB 에서 다시 읽은 값이 적은 값과 달라요 — 지금 보이는 값을 확인하고 다시 저장해 주세요', report: seen };
  }
  return { ok: true, report: seen };
}

/**
 * 담당자 칸을 고치는 한 길 — 지금 저장된 것을 읽어 make 로 새 manual 을 만들고, rev 가 같고 확정이 아닐 때만 쓴 뒤 다시 읽어 확인(DB 조건도 같음 — 읽은 뒤 바뀌면 conflict).
 * make 가 null 이면 바뀐 것이 없어 안 씀.
 */
async function writeManual(id: string, expectedRev: number, by: string, what: string, make: (cur: OpsManual, auto: OpsAuto | null, companyKey: string) => Promise<OpsManual | { error: string } | null>): Promise<OpsWriteResult> {
  try {
    const cur = await readReportById(id);
    if (!cur) return { ok: false, code: 'not_found', error: '보고서를 찾지 못했어요' };
    if (cur.status === 'final') return { ok: false, code: 'final', error: FINAL_NO, report: cur };
    if (cur.rev !== expectedRev) return { ok: false, code: 'conflict', error: CONFLICT, report: cur };
    const made = await make(cur.manual, cur.auto, cur.companyKey);
    if (!made) return { ok: true, report: cur };
    if ('error' in made) return { ok: false, code: 'invalid', error: made.error, report: cur };
    if (manualTooBig(made, MANUAL_CHARS_BIG)) return { ok: false, code: 'invalid', error: '이 보고서에 손으로 적은 글과 보정이 너무 많아 더 저장할 수 없어요 — 안 쓰는 보정이나 글을 줄인 뒤 다시 저장해 주세요(저장된 내용은 그대로예요)', report: cur };
    const r = await updateReportManual(id, expectedRev, made, by);
    if (r) return await confirmSaved(r.report, r.saved);
    const again = await readReportById(id);
    if (!again) return { ok: false, code: 'not_found', error: '보고서를 찾지 못했어요' };
    return again.status === 'final' ? { ok: false, code: 'final', error: FINAL_NO, report: again } : { ok: false, code: 'conflict', error: CONFLICT, report: again };
  } catch (err) {
    return dbFail(err, what, NEED_49, '저장하지 못했어요');
  }
}

/** 본문 [수정 저장] — 자산·제안·이력 칸은 저장된 것 그대로(그 칸은 아래 두 함수로만 바뀜) */
export async function saveOpsManual(id: string, expectedRev: number, manual: unknown, by: string): Promise<OpsWriteResult> {
  return writeManual(id, expectedRev, by, 'save', async (cur, auto) => {
    const made = keepSections(cleanManual(manual), cur);
    return auto && isBlank(auto) ? made : dropTicketNums(made);
  });
}

const NO_AUTO = { error: '저장된 자동 집계를 읽지 못했어요 — [자동 집계 다시 하기]를 먼저 눌러 주세요' };
const madeOf = (r: SectionResult): OpsManual | { error: string } | null => (!r.ok ? { error: r.error } : r.changed ? r.manual : null);

/** 관리 자산 변동 현황 고치기(편집 창) — 바뀐 칸만, 사유·이력은 sections.applyAssets */
export async function saveOpsAssets(id: string, expectedRev: number, edits: OpsAssetEdits, by: string): Promise<OpsWriteResult> {
  return writeManual(id, expectedRev, by, 'assets', async (cur, auto) =>
    auto ? madeOf(applyAssets(finalOf(auto, cur).auto, cur, isBlank(auto) ? blankReasons(edits) : edits, by, new Date().toISOString())) : NO_AUTO,
  );
}

/** 업무시간·비용 절감 추정 산정 고치기(편집 창) — 바뀐 칸만, 사유·이력은 saving.applySaving(자동값은 상세 이력 보정까지 반영한 줄로) */
export async function saveOpsSaving(id: string, expectedRev: number, edits: OpsSavingEdits, by: string): Promise<OpsWriteResult> {
  return writeManual(id, expectedRev, by, 'saving', async (cur, auto) => {
    if (!auto) return NO_AUTO;
    const fin = finalOf(auto, cur);
    return madeOf(applySaving(fin.auto, fin.lines, cur, isBlank(auto) ? blankReasons(edits) : edits, by, new Date().toISOString()));
  });
}

/**
 * 상세 이력(기술지원·자산 내역) 보정 — 추가·수정·제외·복원·원본 변경 확인(규칙·이력은 lines.applyFixes). 원본 줄은 **서버가 저장된 사본에서** 읽음.
 * seenAt = 화면이 보던 자동 취합의 때 — 그 사이 다시 취합됐으면 안 본 값을 확인한 것이 되므로 저장하지 않고 새 목록을 돌려줌.
 * 손으로 적은 자산번호가 이 업체 목록에 없으면 임대리스트에서 확인 — 지금 다른 업체가 쓰는 번호면 저장하지 않음(남의 자산이 고객 보고서에 섞이지 않게).
 */
export async function saveOpsLines(id: string, expectedRev: number, seenAt: string, ops: readonly OpsFixOp[], by: string): Promise<OpsWriteResult> {
  return writeManual(id, expectedRev, by, 'lines', async (cur, auto, companyKey) => {
    if (!auto) return NO_AUTO;
    if (auto.computedAt !== seenAt) return { error: '그 사이 자동 취합이 새로 됐어요 — 목록을 새로 읽었으니 확인한 뒤 다시 저장해 주세요(적은 내용은 그대로 있어요)' };
    const mine = new Set([...(auto.assetRows ?? []).map((r) => r[1]), ...auto.tickets.map((t) => t.no), ...(cur.fixes ?? []).map((f) => f.vals?.code)].map(assetNoKey));
    const typed = ops.flatMap((o) => ('vals' in o && typeof o.vals.code === 'string' ? [o.vals.code.trim()] : [])).filter((c) => assetNoKey(c) && !mine.has(assetNoKey(c)));
    if (typed.length) {
      const others = await codesOfOthers(companyKey, typed);
      if (!others) return { error: '적은 자산번호가 이 업체 것인지 임대리스트에서 확인하지 못했어요 — 잠시 뒤 다시 저장해 주세요(저장한 것 없음)' };
      if (others.length) return { error: `자산번호 ${others.join(', ')} 은(는) 임대리스트에 다른 업체가 쓰는 자산으로 올라가 있어요 — 번호를 확인해 주세요(저장한 것 없음)` };
    }
    return madeOf(applyFixes(auto, cur, isBlank(auto) ? blankFixOps(ops) : ops, by, new Date().toISOString()));
  });
}

/** 고객 맞춤 IT 개선 제안 고치기(편집 창) — 바뀐 상품만. 가격표에서 새로 고른 금액은 지금 가격표와 맞는지 서버가 다시 봄 */
export async function saveOpsProposals(id: string, expectedRev: number, input: { upserts: unknown[]; removed: string[]; reset: boolean }, by: string): Promise<OpsWriteResult> {
  return writeManual(id, expectedRev, by, 'proposals', async (cur, auto) => {
    if (!auto) return NO_AUTO;
    const edits: OpsProposalEdits = { upserts: [], removed: input.removed, reset: input.reset };
    for (const [i, x] of input.upserts.entries()) {
      const one = cleanProposal(x, `n${i + 1}`);
      if (!one) return { error: '추천 상품명을 적어 주세요' };
      const why = clip((x as { priceWhy?: unknown }).priceWhy, OPS_REASON_MAX);
      edits.upserts.push({ ...one, priceWhy: isBlank(auto) ? blankWhy(why) : why });
    }
    const picked = edits.upserts.filter((u) => {
      if (!u.priceRef) return false;
      const old = cur.proposals?.find((p) => p.id === u.id)?.priceRef;
      return u.price !== wonText(u.priceRef.price) || old?.name !== u.priceRef.name || old?.price !== u.priceRef.price;
    });
    if (picked.length) {
      const list = await loadPriceList();
      if (!list.ok) return { error: list.error };
      const bad = picked.find((u) => u.price !== wonText(u.priceRef!.price) || !list.items.some((x) => x.name === u.priceRef!.name && x.price === u.priceRef!.price));
      if (bad) return { error: `'${bad.title}'의 가격표 금액이 그 사이 바뀌었어요 — 가격표에서 다시 골라 주세요` };
    }
    return madeOf(applyProposals(finalOf(auto, cur).auto, cur, edits, by, new Date().toISOString()));
  });
}

export type OpsActor = { by: string; role: string };

/**
 * 작성 상태 바꾸기 — 초안 → 검토 완료 → 확정(건너뛰지 않음), 확정 → 검토 완료(확정 풀기).
 * - 확정: 등록 업체가 발송 대상이면 전송 상태도 같이 '전송 대기'로. 보정한 뒤 원본이 바뀐 상세 이력을 담당자가 확인하기 전에는 안 됨.
 * - 예전 부록 모양의 사본은 확정 안 됨(목록에서 바로 확정하면 안 본 부록이 나가므로) — 열면 새 부록으로 바뀜.
 * - 확정 풀기: 사유 필수 + 확정한 사람·담당자(또는 로그인 관리자)만(manageRules.canUnlock). 전송 상태는 '미전송'으로(지난 전송은 기록에 남음).
 */
export async function setOpsStatus(id: string, expectedRev: number, to: OpsReportStatus, actor: OpsActor, reason: string): Promise<OpsWriteResult> {
  try {
    const cur = await readReportById(id);
    if (!cur) return { ok: false, code: 'not_found', error: '보고서를 찾지 못했어요' };
    if (cur.rev !== expectedRev) return { ok: false, code: 'conflict', error: '그 사이 다른 곳에서 이 보고서를 고쳤어요 — 다시 읽은 내용을 확인해 주세요', report: cur };
    if (!OPS_NEXT_STATUS[cur.status].includes(to)) {
      return { ok: false, code: 'invalid', error: cur.status === 'draft' && to === 'final' ? '검토 완료를 먼저 눌러 주세요 — 초안 → 검토 완료 → 확정 순서예요' : '그 상태로는 바로 바꿀 수 없어요', report: cur };
    }
    if (to === 'final' && cur.auto && !isCurrent(cur.auto)) return { ok: false, code: 'invalid', error: '예전 부록으로 저장된 보고서예요 — 목록의 [열기]로 한 번 열면 새 부록으로 바뀌어요. 내용을 확인한 뒤 확정해 주세요', report: cur };
    const open = to === 'final' && cur.auto ? finalOf(cur.auto, cur.manual).issues : 0;
    if (open) return { ok: false, code: 'invalid', error: `보정한 뒤 자동 취합 원본이 바뀐 이력이 ${open}건 있어요 — 보고서의 [상세 이력 보정]에서 [내 보정 유지]나 [원본 따르기]를 고른 뒤 확정해 주세요`, report: cur };
    const regs = cur.status === 'final' || to === 'final' ? await companiesOrNone() : null;
    const reg = regs?.list.find((r) => r.key === cur.companyKey);
    if (to === 'final' && regs?.state === 'ok' && branchesMoved(cur, regs.list)) return { ok: false, code: 'invalid', error: '통합 보고서의 지점 구성이 바뀌었는데 이 보고서는 아직 예전 구성이에요 — 목록의 [열기]로 한 번 열어 다시 취합된 내용을 확인한 뒤 확정해 주세요', report: cur };
    let send: 'waiting' | 'none' | undefined;
    let note = '';
    if (cur.status === 'final') {
      // 확정을 푼 까닭을 남길 기록 표가 없으면 풀지 않음
      if (!cur.manageReady) return { ok: false, code: 'no_table', error: `확정을 푼 까닭을 남길 곳이 아직 없어요 — ${NEED_55.split(' — ')[1]}`, report: cur };
      note = clip(reason.replace(/\s+/g, ' '), OPS_REASON_MAX);
      if (Array.from(note).length < 2) return { ok: false, code: 'invalid', error: '확정을 푸는 까닭을 적어 주세요(기록에 남아요)', report: cur };
      if (!canUnlock({ by: actor.by, role: actor.role, finalizedBy: cur.finalizedBy, manager: reg?.manager ?? '' })) {
        const who = [cur.finalizedBy ? `확정한 사람(${cur.finalizedBy})` : '', reg?.manager ? `보고서 담당자(${reg.manager})` : ''].filter(Boolean).join('이나 ');
        return { ok: false, code: 'denied', error: `${who || '관리자'}만 확정을 풀 수 있어요 — 담당자가 바뀌었으면 목록의 [설정]에서 보고서 담당자를 먼저 고쳐 주세요`, report: cur };
      }
      send = 'none';
    } else if (to === 'final' && reg?.active && reg.sendEnabled) send = 'waiting';
    // 확정본은 확정할 때의 절감 산정 그대로 보이게 — 지금 방식이라는 표시(savingV)를 붙여 둠(없는 옛 확정본 = 예전 산정 모양 그대로, saving.isLegacySaving)
    const stamp = to === 'final' && cur.manual.savingV !== 2 ? { manual: { ...cur.manual, savingV: 2 as const } } : {};
    const r = await updateReportStatus(cur, to, actor.by, { send, reason: note, ...stamp });
    // 확정을 푼 예전 보고서도 바로 새 부록으로(못 바꿨으면 화면이 알림)
    if (r) {
      const moved = regs?.state === 'ok' && branchesMoved(r, regs.list);
      return { ok: true, report: (r.auto && r.status !== 'final' && (!isCurrent(r.auto) || moved) ? await renewAuto(r, moved ? 'branches' : 'form') : null)?.report ?? r };
    }
    const again = await readReportById(id);
    return { ok: false, code: 'conflict', error: '그 사이 다른 곳에서 이 보고서를 고쳤어요 — 다시 읽은 내용을 확인해 주세요', ...(again ? { report: again } : {}) };
  } catch (err) {
    return dbFail(err, 'status');
  }
}

/**
 * 전송 상태 바꾸기·전송 결과 적기 — **보내지 않음**(사람이 보낸 뒤 결과만 적음). 확정한 보고서만.
 * 전송 완료는 담당자가 발송 성공(또는 직접 전달)을 확인했다고 체크한 때만(confirmed).
 */
export async function recordOpsSend(id: string, expectedRev: number, input: OpsSendInput, by: string): Promise<OpsWriteResult> {
  try {
    const cur = await readReportById(id);
    if (!cur) return { ok: false, code: 'not_found', error: '보고서를 찾지 못했어요' };
    const no = (error: string): OpsWriteResult => ({ ok: false, code: 'invalid', error, report: cur });
    if (!cur.manageReady) return { ok: false, code: 'no_table', error: NEED_55 };
    if (cur.status !== 'final') return no('확정한 보고서만 전송할 수 있어요 — 먼저 검토 완료 → 확정을 해 주세요');
    if (cur.rev !== expectedRev) return { ok: false, code: 'conflict', error: '그 사이 다른 곳에서 이 보고서를 고쳤어요 — 다시 읽은 내용을 확인해 주세요', report: cur };
    const { to } = input;
    if (!OPS_NEXT_SEND[cur.send.status].includes(to)) return no(`${OPS_SEND_LABEL[cur.send.status]}에서 ${OPS_SEND_LABEL[to]}(으)로는 바로 바꿀 수 없어요`);

    let r;
    if (to === 'none' || to === 'waiting') {
      const reason = clip((input.reason ?? '').replace(/\s+/g, ' '), OPS_REASON_MAX);
      if (cur.send.status === 'sent' && Array.from(reason).length < 2) return no('전송 완료를 되돌리는 까닭을 적어 주세요(기록에 남아요)');
      if (to === 'waiting' && cur.send.status === 'none') {
        const reg = await readCompany(cur.companyKey);
        if (reg && !reg.sendEnabled) return no('발송 대상을 중지한 업체예요 — 목록의 [설정]에서 발송 대상을 켜 주세요');
      }
      r = await updateReportSend(cur, { to, reason }, by);
    } else {
      const method = methodOf(input.method);
      if (!method) return no('전송 방법을 골라 주세요');
      const at = kstLocalToIso(input.at);
      if (!at) return no('전송 시각을 적어 주세요');
      const t = sendTimeProblem(at, cur.finalizedAt, Date.now());
      if (t === 'future') return no('전송 시각이 지금보다 뒤예요 — 실제로 보낸 때를 적어 주세요');
      if (t === 'before_final') return no(`전송 시각이 확정한 날(${isoToKstLocal(cur.finalizedAt).slice(0, 10)})보다 앞이에요`);
      const fail = clip((input.fail ?? '').replace(/\s+/g, ' '), OPS_REASON_MAX);
      if (to === 'failed' && !fail) return no('실패 사유를 적어 주세요');
      if (to === 'sent' && input.confirmed !== true) return no('고객에게 실제로 전달된 것을 확인한 뒤 체크해 주세요');
      r = await updateReportSend(cur, { to, at, method, fail: to === 'failed' ? fail : '', note: clip((input.note ?? '').replace(/\s+/g, ' '), OPS_REASON_MAX) }, by);
    }
    if (r) return { ok: true, report: r };
    const again = await readReportById(id);
    return { ok: false, code: 'conflict', error: '그 사이 다른 곳에서 이 보고서를 고쳤어요 — 다시 읽은 내용을 확인해 주세요', ...(again ? { report: again } : {}) };
  } catch (err) {
    return dbFail(err, 'send', NEED_55);
  }
}

/** 전송 기록·변경 이력 창 — 보고서 + 기록 + 업체 설정(수신처는 여기서만) */
export async function loadOpsHistory(id: string): Promise<OpsHistoryResult> {
  try {
    const report = await readReportById(id);
    if (!report) return { ok: false, code: 'not_found', error: '보고서를 찾지 못했어요' };
    if (!report.manageReady) return { ok: false, code: 'no_table', error: NEED_55 };
    const [events, company] = await Promise.all([listEvents(id), readCompany(report.companyKey)]);
    return { ok: true, report, events, company };
  } catch (err) {
    return dbFail(err, 'history', NEED_55);
  }
}

/** 자동 집계 다시 하기(사람 단추) — 초안·검토 완료만, 확정은 거절. 담당자 칸은 그대로 */
export async function refreshOpsAuto(id: string): Promise<OpsWriteResult> {
  try {
    const cur = await readReportById(id);
    if (!cur) return { ok: false, code: 'not_found', error: '보고서를 찾지 못했어요' };
    if (cur.status === 'final') return { ok: false, code: 'final', error: '확정된 보고서는 자동 집계를 다시 하지 않아요 — 먼저 `확정 풀기`를 눌러 주세요', report: cur };
    if (cur.auto && isBlank(cur.auto)) return { ok: false, code: 'invalid', error: '빈 양식으로 작성한 보고서는 ITAS 자동 집계로 바꾸지 않아요(손으로 적은 값을 덮지 않게) — 숫자·내역은 직접 고쳐 주세요', report: cur };
    const live = await computeLive(cur.period, cur.companyKey);
    if (!live.ok) return { ok: false, code: 'db_error', error: live.error };
    if (live.memberOf) return { ok: false, code: 'invalid', error: memberNo(live.memberOf), report: cur };
    const r = await updateReportAuto(cur.id, live.auto, live.found ? live.group.name : cur.companyName, { allowReviewed: true });
    if (r) return { ok: true, report: r };
    const again = await readReportById(id);
    return { ok: false, code: 'final', error: '그 사이 확정되어 자동 집계를 다시 하지 않았어요', ...(again ? { report: again } : {}) };
  } catch (err) {
    return dbFail(err, 'refresh');
  }
}

// ───────── 통합 보고서(SQL 69 — 2026-12-21 사용자 작업서 "IT 운영 보고서 통합 계약 업체 기능") ─────────

const NEED_69 = '통합 보고서를 저장할 칸이 아직 없어요 — Supabase SQL Editor 에서 SQL 순서표 69번을 먼저 실행해 주세요(실행 전에는 통합 등록을 막아 두었어요)';
const GROUP_CONFLICT = '그 사이 다른 곳에서 이 통합 보고서(또는 대표 업체 등록)를 고쳤어요 — 저장하지 않았으니 목록을 새로 읽은 뒤 다시 해 주세요';

/** 화면이 보낸 지점 목록 → 열쇠·이름만(겹친 열쇠는 앞 것) */
function cleanPicks(v: unknown): { key: string; name: string }[] | null {
  if (!Array.isArray(v) || v.length > OPS_BRANCHES_MAX + 5) return null;
  const seen = new Set<string>();
  const out: { key: string; name: string }[] = [];
  for (const x of v) {
    const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const key = String(o.key ?? '').slice(0, 80);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, name: clip(String(o.name ?? '').replace(/\s+/g, ' '), OPS_BRANCH_NAME_MAX) });
  }
  return out;
}

/** 통합 등록·변경 전 공통 확인 — 등록창 목록을 서버가 다시 만듦(화면이 보낸 열쇠는 그 안에 있는 것만) */
async function groupCandidates(): Promise<{ ok: true; c: Candidates } | { ok: false; code: 'no_table' | 'no_sql' | 'db_error' | 'works'; error: string }> {
  const c = await loadCandidates();
  if (!c.ok) return { ok: false, code: 'db_error', error: c.error };
  if (c.companiesTable === 'no_table') return { ok: false, code: 'no_table', error: NEED_55 };
  if (c.companiesTable === 'error') return { ok: false, code: 'db_error', error: '등록 업체를 못 읽었어요 — 잠시 뒤 다시 해 보세요' };
  if (!c.branchesReady) return { ok: false, code: 'no_sql', error: NEED_69 };
  if (c.worksNames === 'error') return { ok: false, code: 'works', error: '임대리스트(works) 거래처명을 못 읽어 지점을 정확히 묶을 수 없어요 — 잠시 뒤 다시 해 보세요(저장한 것 없음)' };
  return { ok: true, c };
}

/** 저장 뒤 — 대표 열쇠의 확정 전 보고서를 지금 구성으로 다시 취합(최근 12개까지 — 나머지는 열 때). 확정은 그대로 */
async function renewGroupReports(key: string): Promise<{ renewed: number; failed: number; kept: number }> {
  const out = { renewed: 0, failed: 0, kept: 0 };
  let list: Awaited<ReturnType<typeof listReportsOfKey>>;
  try {
    list = await listReportsOfKey(key);
  } catch (err) {
    if (!isMissingTable(codeOfError(err))) console.warn(`[ops-report] group reports ${codeOfError(err)}`);
    return out;
  }
  out.kept = list.filter((r) => r.status === 'final').length;
  for (const b of list.filter((r) => r.status !== 'final').slice(0, 12)) {
    try {
      const cur = await readReportById(b.id);
      if (!cur?.auto || cur.status === 'final') continue;
      if (await renewAuto(cur, 'branches')) out.renewed += 1;
      else out.failed += 1;
    } catch {
      out.failed += 1;
    }
  }
  return out;
}

function groupText(head: string, r: { renewed: number; failed: number; kept: number }): string {
  return [
    head,
    r.renewed ? `확정 전 보고서 ${r.renewed}건을 바뀐 지점 구성으로 다시 취합했어요` : '',
    r.failed ? `확정 전 보고서 ${r.failed}건은 원본을 다 못 읽어 다시 취합하지 못했어요 — 보고서를 열면 다시 시도해요` : '',
    r.kept ? `확정된 보고서 ${r.kept}건은 확정 당시 그대로 두었어요` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/** 저장한 뒤 다시 읽어 실제로 그렇게 저장됐는지 */
async function savedAs(key: string, want: readonly OpsBranch[], name: string): Promise<boolean> {
  const now = await readCompany(key);
  return !!now && branchStamp(now.branches, true) === branchStamp(want, true) && (!want.length || now.name === name);
}

/**
 * 통합 보고서 만들기 — 담당자가 체크한 지점(2곳 이상)과 그중 대표 1곳 · 대표 계약 업체명. 업체명이 비슷하다고 저절로 묶지 않음.
 * 대표의 등록 줄이 통합 보고서 줄이 됨(없으면 새로, 중지돼 있으면 다시 사용). 지점들의 따로 등록 줄·ITAS·임대리스트는 안 건드림.
 */
export async function makeOpsGroup(input: { name: unknown; rep: unknown; branches: unknown }, by: string): Promise<OpsGroupResult> {
  const name = clip(String(input.name ?? '').replace(/\s+/g, ' '), OPS_BRANCH_NAME_MAX);
  if (!name) return { ok: false, code: 'invalid', error: '대표 계약 업체명을 적어 주세요' };
  const picks = cleanPicks(input.branches);
  const rep = String(input.rep ?? '').slice(0, 80);
  if (!picks || picks.length < 2) return { ok: false, code: 'invalid', error: '묶을 지점을 2곳 이상 체크해 주세요' };
  if (picks.length > OPS_BRANCHES_MAX) return { ok: false, code: 'invalid', error: `한 통합 보고서에는 지점을 ${OPS_BRANCHES_MAX}곳까지 묶을 수 있어요` };
  if (!picks.some((p) => p.key === rep)) return { ok: false, code: 'invalid', error: '체크한 지점 중에서 대표 계약 업체를 1곳 골라 주세요' };
  const g = await groupCandidates();
  if (!g.ok) return g;
  const rowOf = new Map(g.c.rows.map((r) => [r.key, r]));
  const bad = picks.filter((p) => !rowOf.get(p.key) || !canRegister(rowOf.get(p.key)!));
  if (bad.length) return { ok: false, code: 'invalid', error: `목록에 없거나 업체명이 없는 업체가 있어요(${bad.length}곳) — 목록을 새로 읽은 뒤 다시 골라 주세요` };
  const taken = picks.map((p) => rowOf.get(p.key)!).filter((r) => r.group);
  if (taken.length) return { ok: false, code: 'invalid', error: `이미 다른 통합 보고서에 묶인 업체가 있어요 — ${taken.map((r) => `${r.name}(통합: ${r.group!.name})`).join(', ')}` };
  const at = new Date().toISOString();
  const ordered = [...picks.filter((p) => p.key === rep), ...picks.filter((p) => p.key !== rep)];
  const branches: OpsBranch[] = ordered.map((p) => ({ key: p.key, name: p.name || rowOf.get(p.key)!.name, at, by }));
  try {
    const cur = await readCompany(rep);
    if (cur?.branches.length) return { ok: false, code: 'conflict', error: GROUP_CONFLICT };
    const log: OpsBranchLog[] = [{ at, by, act: 'make', key: rep, name, ...(cur ? { from: cur.name } : {}) }, ...branches.map((b): OpsBranchLog => ({ at, by, act: 'add', key: b.key, name: b.name }))];
    const saved = await writeGroup(cur, rep, { name, branches }, log, by);
    if (!saved) return { ok: false, code: 'conflict', error: GROUP_CONFLICT };
    if (!(await savedAs(rep, branches, name))) return { ok: false, code: 'db_error', error: '저장한 뒤 다시 읽었더니 다르게 저장돼 있어요 — 목록을 새로 읽어 확인해 주세요' };
    const r = await renewGroupReports(rep);
    console.log(`[ops-report] group make branches=${branches.length} renewed=${r.renewed} failed=${r.failed} kept=${r.kept}`);
    return { ok: true, group: null, text: groupText(`「${name}」 통합 보고서로 지점 ${branches.length}곳을 묶었어요 — 다음 월간 보고서부터 1개로 만들어요`, r) };
  } catch (err) {
    const code = codeOfError(err);
    if (code === '42703' || code === 'PGRST204') return { ok: false, code: 'no_sql', error: NEED_69 };
    return dbFail(err, 'group make', NEED_55, '통합 보고서를 저장하지 못했어요');
  }
}

/**
 * 통합 보고서 바꾸기 — 화면이 보낸 지점 목록 전체(대표 포함)와 대표 계약 업체명을 지금과 견줘 추가·제외·이름 변경을 이력에 남김.
 * 대표는 뺄 수 없음(대표를 바꾸려면 통합을 풀고 다시). 대표만 남기면 통합 풂(대표 줄은 대표 지점 이름의 개별 등록으로 돌아감). rev 가 같을 때만.
 */
export async function changeOpsGroup(input: { key: unknown; rev: unknown; name: unknown; branches: unknown }, by: string): Promise<OpsGroupResult> {
  const key = String(input.key ?? '').slice(0, 80);
  const name = clip(String(input.name ?? '').replace(/\s+/g, ' '), OPS_BRANCH_NAME_MAX);
  const picks = cleanPicks(input.branches);
  if (!key || !picks) return { ok: false, code: 'invalid', error: '바꿀 내용이 맞지 않아요 — 목록을 새로 읽은 뒤 다시 해 주세요' };
  if (!name) return { ok: false, code: 'invalid', error: '대표 계약 업체명을 적어 주세요' };
  if (picks.length > OPS_BRANCHES_MAX) return { ok: false, code: 'invalid', error: `한 통합 보고서에는 지점을 ${OPS_BRANCHES_MAX}곳까지 묶을 수 있어요` };
  if (!picks.some((p) => p.key === key)) return { ok: false, code: 'invalid', error: '대표 계약 업체는 뺄 수 없어요 — 대표를 바꾸려면 통합을 푼 뒤 다시 만들어 주세요' };
  const g = await groupCandidates();
  if (!g.ok) return g;
  try {
    const cur = await readCompany(key);
    if (!cur?.branches.length) return { ok: false, code: 'not_found', error: '통합 보고서를 찾지 못했어요 — 이미 풀었을 수 있어요. 목록을 새로 읽어 주세요' };
    if (cur.rev !== Number(input.rev)) return { ok: false, code: 'conflict', error: GROUP_CONFLICT };
    const rowOf = new Map(g.c.rows.map((r) => [r.key, r]));
    const had = new Map(cur.branches.map((b) => [b.key, b]));
    const added = picks.filter((p) => !had.has(p.key));
    const bad = added.filter((p) => !rowOf.get(p.key) || !canRegister(rowOf.get(p.key)!));
    if (bad.length) return { ok: false, code: 'invalid', error: `목록에 없거나 업체명이 없는 업체가 있어요(${bad.length}곳) — 목록을 새로 읽은 뒤 다시 골라 주세요` };
    const taken = added.map((p) => rowOf.get(p.key)!).filter((r) => r.group && r.group.key !== key);
    if (taken.length) return { ok: false, code: 'invalid', error: `이미 다른 통합 보고서에 묶인 업체가 있어요 — ${taken.map((r) => `${r.name}(통합: ${r.group!.name})`).join(', ')}` };
    const at = new Date().toISOString();
    const log: OpsBranchLog[] = [];
    const next: OpsBranch[] = [...picks.filter((p) => p.key === key), ...picks.filter((p) => p.key !== key)].map((p) => {
      const old = had.get(p.key);
      if (!old) {
        const b = { key: p.key, name: p.name || rowOf.get(p.key)!.name, at, by };
        log.push({ at, by, act: 'add', key: b.key, name: b.name });
        return b;
      }
      const nm = p.name || old.name;
      if (nm !== old.name) log.push({ at, by, act: 'rename', key: old.key, name: nm, from: old.name, to: nm });
      return { ...old, name: nm };
    });
    for (const b of cur.branches) if (!picks.some((p) => p.key === b.key)) log.push({ at, by, act: 'drop', key: b.key, name: b.name });
    const end = next.length < 2;
    if (!end && name !== cur.name) log.push({ at, by, act: 'title', key, name, from: cur.name, to: name });
    // 대표만 남음 = 통합 풂 → 대표 줄은 대표 지점 이름의 개별 등록으로
    const repName = next[0]?.name || cur.name;
    if (end) log.push({ at, by, act: 'end', key, name: cur.name, to: repName });
    if (!log.length) return { ok: true, group: null, text: '바뀐 것이 없어요' };
    const want = end ? [] : next;
    const saved = await writeGroup(cur, key, { name: end ? repName : name, branches: want }, log, by);
    if (!saved) return { ok: false, code: 'conflict', error: GROUP_CONFLICT };
    if (!(await savedAs(key, want, name))) return { ok: false, code: 'db_error', error: '저장한 뒤 다시 읽었더니 다르게 저장돼 있어요 — 목록을 새로 읽어 확인해 주세요' };
    const r = await renewGroupReports(key);
    const parts = [
      log.filter((x) => x.act === 'add').length ? `지점 ${log.filter((x) => x.act === 'add').length}곳 추가` : '',
      log.filter((x) => x.act === 'drop').length ? `지점 ${log.filter((x) => x.act === 'drop').length}곳 제외` : '',
      log.filter((x) => x.act === 'rename').length ? `지점 이름 ${log.filter((x) => x.act === 'rename').length}곳 변경` : '',
      log.some((x) => x.act === 'title') ? '대표 계약 업체명 변경' : '',
    ].filter(Boolean);
    console.log(`[ops-report] group change acts=${log.length} end=${end} renewed=${r.renewed} failed=${r.failed} kept=${r.kept}`);
    const head = end ? `「${cur.name}」 통합을 풀었어요 — 묶었던 지점은 다시 따로 보여요(따로 등록한 지점만 월간 보고서가 따로 만들어져요)` : `「${name}」 통합 보고서를 바꿨어요 — ${parts.join(' · ')}`;
    return { ok: true, group: null, text: groupText(head, r) };
  } catch (err) {
    const code = codeOfError(err);
    if (code === '42703' || code === 'PGRST204') return { ok: false, code: 'no_sql', error: NEED_69 };
    return dbFail(err, 'group change', NEED_55, '통합 보고서를 저장하지 못했어요');
  }
}
