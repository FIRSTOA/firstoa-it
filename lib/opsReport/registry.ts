import 'server-only';

/**
 * IT 운영 보고서 관리 — 등록 업체 표(it_ops_companies, SQL 순서표 55) 읽고 쓰기 + 등록창의 업체 목록.
 * - 등록 목록 = ITAS 에 접수 이력이 있는 업체 전부(읽기만 — source.readAllVendors) → 보고서와 **같은 묶기**(company.ts) → 등록 여부 표시.
 *   업체명을 사람이 치지 않음. 화면이 보낸 열쇠는 서버가 목록을 다시 만들어 그 안에 있는 것만 등록.
 * - 임대리스트(works) 거래처명을 못 읽으면 등록하지 않음(글자로만 묶은 열쇠로 등록하면 나중에 다른 업체로 갈라짐 — 초안 만들기와 같은 규칙).
 * - 중지 = active false(줄·설정·지난 보고서·전송 기록 그대로). ITAS·works 에 쓰지 않음.
 * - 삭제 = 잘못 등록한 업체의 이 표 한 줄만(deleteCompany — 이어진 AS 이력·보고서가 없고 관리자일 때만, 판단은 query.deleteOpsCompany).
 * - recipient(고객 수신처)는 로그·목록에 넣지 않음.
 * - 통합 보고서(SQL 69 — branches·branch_log 칸): 대표 열쇠의 등록 줄에 묶은 지점들을 적음(writeGroup). 지점들의 따로 등록 줄은 안 건드림.
 *   칸이 아직 없으면(SQL 69 전) 칸 없이 다시 읽고 branchesReady false — 화면은 통합 등록을 막고 SQL 을 안내.
 * - 신규 업체 수동 등록(SQL 71 — profile 칸, 2026-12-24): ITAS 접수 이력 없이 손으로 등록한 업체의 정보(insertManualCompany·updateManualCompany).
 *   칸이 아직 없으면 profileReady false — 화면은 수동 등록을 막고 SQL 을 안내. 자동 생성은 꺼 둔 채 넣음(빈 양식 보고서를 덮지 않게).
 */
import { createAdminClient, OPS_COMPANIES_TABLE } from '@/lib/supabase/server';
import { groupByCompany, type OpsTicket } from './aggregate';
import { loadOpsAssetIndex } from './assets';
import { branchKnown, cleanBranches, cleanBranchLog, groupDefsOf, ownersOf } from './branches';
import { companyFlagOf, NO_NAME_KEY } from './company';
import { cleanProfile } from './manualCompany';
import { readAllVendors } from './source';
import { causeOf, cleanName, clip, codeOfError, isMissingTable, methodOf, OpsStoreError } from './store';
import { OPS_RECIPIENT_MAX, type OpsBranch, type OpsBranchLog, type OpsCandidate, type OpsCompanyPatch, type OpsCompanyProfile, type OpsCompanyReg, type OpsGroupView, type OpsTableState } from './types';

const BASE_COLS =
  'company_key, company_name, active, auto_generate, send_enabled, manager, send_method, recipient, send_day, rev, created_by, created_at, updated_by, updated_at, stopped_by, stopped_at';
/** SQL 로 나중에 더한 칸 — branches(69 — 통합 보고서) · profile(71 — 신규 업체 수동 등록). 서로 상관없어 하나만 있어도 됨 */
const EXTRA_COLS = ['branches', 'profile'] as const;
type ExtraCol = (typeof EXTRA_COLS)[number];
const colsOf = (have: readonly ExtraCol[]): string => [BASE_COLS, ...have].join(', ');

/** 칸이 아직 없음(SQL 69·71 전) — 읽기 42703 · 쓰기 PGRST204 */
export function isMissingColumn(code: string): boolean {
  return code === '42703' || code === 'PGRST204';
}

type Res<T> = { data: T; error: { code?: string | null; message?: string } | null };

/** 더한 칸까지 읽어 보고, 없는 칸이 있으면 그 칸(오류 글에 든 이름 — 모르면 더한 칸 모두)을 빼고 다시 — have = 있는 칸. 오류는 그대로 돌려줌 */
async function tryCols<T>(run: (cols: string) => PromiseLike<Res<T>>): Promise<Res<T> & { have: ExtraCol[] }> {
  let have: ExtraCol[] = [...EXTRA_COLS];
  for (;;) {
    const res = await run(colsOf(have));
    if (!res.error || !isMissingColumn(String(res.error.code ?? '')) || !have.length) return { ...res, have };
    const msg = String(res.error.message ?? '');
    const named = have.filter((c) => msg.includes(c));
    have = named.length ? have.filter((c) => !named.includes(c)) : [];
  }
}

/** tryCols + 오류면 던짐 */
async function withCols<T>(run: (cols: string) => PromiseLike<Res<T>>): Promise<{ data: T; have: ExtraCol[] }> {
  const res = await tryCols(run);
  check(res.error);
  return { data: res.data, have: res.have };
}

type Row = {
  company_key: string;
  company_name: string;
  active: boolean;
  auto_generate: boolean;
  send_enabled: boolean;
  manager: string;
  send_method: string;
  recipient: string;
  send_day: number | null;
  rev: number;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
  stopped_by: string;
  stopped_at: string | null;
  branches?: unknown;
  profile?: unknown;
};

function check(error: { code?: string | null } | null | undefined): void {
  if (error) throw new OpsStoreError(String(error.code || '?').slice(0, 12), causeOf(error));
}

function toReg(r: Row): OpsCompanyReg {
  return {
    key: r.company_key,
    name: r.company_name || r.company_key,
    active: r.active === true,
    autoGenerate: r.auto_generate === true,
    sendEnabled: r.send_enabled === true,
    manager: r.manager ?? '',
    sendMethod: methodOf(r.send_method),
    recipient: r.recipient ?? '',
    sendDay: typeof r.send_day === 'number' ? r.send_day : null,
    rev: Number(r.rev) || 0,
    createdBy: r.created_by ?? '',
    createdAt: r.created_at,
    updatedBy: r.updated_by ?? '',
    updatedAt: r.updated_at,
    stoppedBy: r.stopped_by ?? '',
    stoppedAt: r.stopped_at,
    branches: cleanBranches(r.branches, r.company_key, r.company_name || r.company_key),
    profile: cleanProfile(r.profile),
  };
}

/** 등록 업체 전부(중지 포함) + 더한 칸(branches 69 · profile 71)이 있나 — 표가 없으면 던짐(OpsStoreError) */
async function readAll(): Promise<{ list: OpsCompanyReg[]; branches: boolean; profile: boolean }> {
  const out: OpsCompanyReg[] = [];
  let branches = true;
  let profile = true;
  for (let start = 0; start < 10_000; start += 1000) {
    const { data, have } = await withCols((cols) => createAdminClient().from(OPS_COMPANIES_TABLE).select(cols).order('company_key').range(start, start + 999));
    branches &&= have.includes('branches');
    profile &&= have.includes('profile');
    const rows = (data ?? []) as unknown as Row[];
    for (const x of rows) out.push(toReg(x));
    if (rows.length < 1000) break;
  }
  return { list: out, branches, profile };
}

/** 등록 업체 전부(중지 포함) — 표가 없으면 던짐(OpsStoreError) */
export async function listCompanies(): Promise<OpsCompanyReg[]> {
  return (await readAll()).list;
}

/** 등록 업체(표가 없거나 못 읽으면 빈 목록 + 상태) — 목록·상세가 이것 때문에 멈추지 않게. branchesReady = SQL 69 · profileReady = SQL 71 을 실행함 */
export async function companiesOrNone(): Promise<{ list: OpsCompanyReg[]; state: OpsTableState; branchesReady: boolean; profileReady: boolean }> {
  try {
    const { list, branches, profile } = await readAll();
    return { list, state: 'ok', branchesReady: branches, profileReady: profile };
  } catch (err) {
    const missing = isMissingTable(codeOfError(err));
    if (!missing) console.warn(`[ops-report] companies ${codeOfError(err)}`);
    return { list: [], state: missing ? 'no_table' : 'error', branchesReady: false, profileReady: false };
  }
}

export async function readCompany(key: string): Promise<OpsCompanyReg | null> {
  const { data } = await withCols((cols) => createAdminClient().from(OPS_COMPANIES_TABLE).select(cols).eq('company_key', key).maybeSingle());
  return data ? toReg(data as unknown as Row) : null;
}

/** 통합 보고서 변경 이력(최근 것부터) — 대표 열쇠마다. 칸이 없거나 못 읽으면 빈 이력(목록은 멈추지 않음) */
export async function readBranchLogs(keys: readonly string[], max = 100): Promise<Map<string, OpsBranchLog[]>> {
  const out = new Map<string, OpsBranchLog[]>();
  if (!keys.length) return out;
  const { data, error } = await createAdminClient().from(OPS_COMPANIES_TABLE).select('company_key, branch_log').in('company_key', [...keys]);
  if (error) {
    console.warn(`[ops-report] branch log ${String(error.code ?? '?').slice(0, 12)}`);
    return out;
  }
  for (const r of (data ?? []) as { company_key: string; branch_log: unknown }[]) out.set(r.company_key, cleanBranchLog(r.branch_log, max));
  return out;
}

/** 한 줄의 변경 이력 전부(오래된 것부터 — 덧붙여 쓸 때). 칸이 없으면 던짐 */
async function readLogRaw(key: string): Promise<unknown[]> {
  const { data, error } = await createAdminClient().from(OPS_COMPANIES_TABLE).select('branch_log').eq('company_key', key).maybeSingle();
  check(error);
  const raw = (data as { branch_log?: unknown } | null)?.branch_log;
  return Array.isArray(raw) ? raw : [];
}

/** 변경 이력 칸 한도(SQL 69 검사 200,000자 · 약 1,000건) — 이력은 지우지 않으므로 넘치면 저장을 멈추고 까닭을 보임(오래된 것을 빼지 않음) */
const LOG_CHARS_MAX = 150_000;
function fitLog(list: readonly unknown[]): unknown[] {
  if (JSON.stringify(list).length > LOG_CHARS_MAX) throw new OpsStoreError('log_full', '지점 변경 이력이 가득 찼어요(약 1,000건). 이력을 지우지 않으려고 저장을 멈췄어요 — 팀장에게 알려 주세요');
  return [...list];
}

/**
 * 통합 보고서 저장 — cur = 대표 열쇠의 지금 등록 줄(없으면 새 줄), rev 가 같을 때만. 지점이 대표만 남으면 branches [] = 통합 풂.
 * 이력(add)은 지금 이력 뒤에 덧붙임(지우지 않음). 바뀐 줄이 없으면 null(그 사이 다른 곳에서 고침 · 같은 열쇠를 누가 먼저 등록).
 */
export async function writeGroup(
  cur: OpsCompanyReg | null,
  repKey: string,
  next: { name: string; branches: readonly OpsBranch[] },
  add: readonly OpsBranchLog[],
  by: string,
): Promise<OpsCompanyReg | null> {
  const sb = createAdminClient();
  const name = Array.from(next.name).slice(0, 120).join('');
  const branches = next.branches.map((b) => ({ key: b.key, name: b.name, at: b.at, by: b.by }));
  if (!cur) {
    const log = fitLog(add);
    const { data, error } = await tryCols((cols) =>
      sb.from(OPS_COMPANIES_TABLE).insert({ company_key: repKey, company_name: name, branches, branch_log: log, created_by: by, updated_by: by }).select(cols).maybeSingle(),
    );
    if (error && String(error.code) === '23505') return null;
    check(error);
    return data ? toReg(data as unknown as Row) : null;
  }
  const log = fitLog([...(await readLogRaw(cur.key)), ...add]);
  const row: Record<string, unknown> = { company_name: name, branches, branch_log: log, rev: cur.rev + 1, updated_by: by };
  // 새로 묶을 때 중지돼 있던 줄이면 다시 사용(업체 등록의 '다시 사용'과 같음) — 바꾸기·풀기는 사용 여부를 안 건드림
  if (!cur.branches.length && branches.length && !cur.active) Object.assign(row, { active: true, stopped_by: '', stopped_at: null });
  const { data } = await withCols((cols) => sb.from(OPS_COMPANIES_TABLE).update(row).eq('company_key', cur.key).eq('rev', cur.rev).select(cols).maybeSingle());
  return data ? toReg(data as unknown as Row) : null;
}

export type Candidates = {
  rows: OpsCandidate[];
  truncated: boolean;
  companiesTable: OpsTableState;
  worksNames: 'ok' | 'error';
  groups: OpsGroupView[];
  branchesReady: boolean;
  profileReady: boolean;
  /** 이번 묶기 결과(수동 등록 검사 — 새 열쇠를 넣었을 때 접수가 다른 업체로 옮겨지나 견줌) */
  ticketKeys: Map<string, string>;
  /** 묶기에 쓴 재료(같은 것으로 다시 묶어 견줌) */
  known: { saved: { key: string; name: string }[]; works: { key: string; name: string }[] };
  tickets: readonly OpsTicket[];
};

/** 등록창 목록 — 미등록(접수 많은 순) → 중지 → 등록됨 */
export async function loadCandidates(): Promise<({ ok: true } & Candidates) | { ok: false; code: 'no_table' | 'db_error'; error: string }> {
  const [src, regs, idx] = await Promise.all([readAllVendors(), companiesOrNone(), loadOpsAssetIndex()]);
  if (!src.ok) return src;
  const regOf = new Map(regs.list.map((r) => [r.key, r]));
  // 지점은 합치지 않고 따로(지점별 접수 건수를 보여 줌) — 묶은 지점 열쇠는 저장된 열쇠로 넣어 같은 열쇠로 잡히게
  const defs = groupDefsOf(regs.list);
  const known = { saved: [...regs.list, ...branchKnown(defs)].map((x) => ({ key: x.key, name: x.name })), works: idx.ok ? [...idx.index.companies] : [] };
  const groups = groupByCompany(src.tickets, known);
  const ticketKeys = new Map<string, string>();
  for (const g of groups) for (const t of g.tickets) ticketKeys.set(t.id, g.key);
  const stateOf = (key: string): OpsCandidate['state'] => {
    const r = regOf.get(key);
    return !r ? 'new' : r.active ? 'active' : 'stopped';
  };
  const owners = ownersOf(defs);
  const groupOf = (key: string): OpsCandidate['group'] => {
    const o = owners.get(key);
    return o ? { key: o, name: regOf.get(o)?.name ?? o, rep: o === key } : undefined;
  };
  const lastOf = (g: (typeof groups)[number]) => g.tickets.reduce((m, t) => (t.receiptDate > m ? t.receiptDate : m), '');
  const rows: OpsCandidate[] = groups.map((g) => {
    const grp = groupOf(g.key);
    return {
      key: g.key,
      name: regOf.get(g.key)?.name ?? g.name,
      names: g.names,
      flag: g.flag,
      similar: g.similar,
      received: g.received,
      lastDate: lastOf(g),
      state: stateOf(g.key),
      ...(regOf.get(g.key)?.profile ? { manual: true as const } : {}),
      ...(grp ? { group: grp } : {}),
    };
  });
  const seen = new Set(rows.map((r) => r.key));
  for (const r of regs.list) {
    const grp = groupOf(r.key);
    if (!seen.has(r.key))
      rows.push({
        key: r.key,
        name: r.name,
        names: [],
        flag: companyFlagOf(r.key),
        similar: [],
        received: 0,
        lastDate: '',
        state: r.active ? 'active' : 'stopped',
        ...(r.profile ? { manual: true as const } : {}),
        ...(grp ? { group: grp } : {}),
      });
  }
  const order = { new: 0, stopped: 1, active: 2 };
  rows.sort((a, b) => order[a.state] - order[b.state] || b.received - a.received || a.name.localeCompare(b.name, 'ko'));
  // 통합 보고서마다 — 지점별 ITAS 전체 기간 접수 건수 · 변경 이력
  const byKey = new Map(groups.map((g) => [g.key, g]));
  const logs = regs.branchesReady ? await readBranchLogs(defs.map((d) => d.key)) : new Map<string, OpsBranchLog[]>();
  const views: OpsGroupView[] = defs.map((d) => {
    const reg = regOf.get(d.key)!;
    return {
      key: d.key,
      name: d.name,
      active: reg.active,
      rev: reg.rev,
      branches: d.branches.map((b) => {
        const g = byKey.get(b.key);
        // 대표의 등록 줄 = 이 통합 보고서 줄 → 대표는 통합 줄의 상태
        const st: 'new' | 'active' | 'stopped' = b.key === d.key ? (reg.active ? 'active' : 'stopped') : stateOf(b.key);
        return { ...b, names: g?.names ?? [], received: g?.received ?? 0, lastDate: g ? lastOf(g) : '', reg: st };
      }),
      log: logs.get(d.key) ?? [],
    };
  });
  return {
    ok: true,
    rows,
    truncated: src.truncated,
    companiesTable: regs.state,
    worksNames: idx.ok ? 'ok' : 'error',
    groups: views,
    branchesReady: regs.branchesReady,
    profileReady: regs.profileReady,
    ticketKeys,
    known,
    tickets: src.tickets,
  };
}

/**
 * 손으로 등록한 업체 새 줄 — 같은 열쇠가 이미 있으면 null(그 사이 누가 먼저 — 유일 열쇠 23505).
 * 자동 생성은 끈 채 넣음: [월간 보고서 생성] 자동 취합이 ITAS 0건 사본을 먼저 만들어 빈 양식을 못 쓰게 되지 않게(설정에서 켤 수 있음).
 */
export async function insertManualCompany(key: string, name: string, profile: OpsCompanyProfile, by: string): Promise<OpsCompanyReg | null> {
  const { data, error } = await tryCols((cols) =>
    createAdminClient()
      .from(OPS_COMPANIES_TABLE)
      .insert({ company_key: key, company_name: Array.from(name).slice(0, 120).join(''), auto_generate: false, profile, created_by: by, updated_by: by })
      .select(cols)
      .maybeSingle(),
  );
  if (error && String(error.code) === '23505') return null;
  check(error);
  return data ? toReg(data as unknown as Row) : null;
}

/**
 * 손으로 등록한 업체 고치기 — rev 가 같을 때만. next.key 가 다르면 열쇠도 바꿈(보고서가 없을 때만 — 부르는 곳이 봄).
 * 바뀐 줄이 없으면 null(그 사이 다른 곳에서 고침), 바꿀 열쇠를 누가 먼저 쓰면 'dup'.
 */
export async function updateManualCompany(cur: OpsCompanyReg, next: { key: string; name: string; profile: OpsCompanyProfile }, by: string): Promise<OpsCompanyReg | null | 'dup'> {
  const row: Record<string, unknown> = { company_name: Array.from(next.name).slice(0, 120).join(''), profile: next.profile, rev: cur.rev + 1, updated_by: by };
  if (next.key !== cur.key) row.company_key = next.key;
  const { data, error } = await tryCols((cols) => createAdminClient().from(OPS_COMPANIES_TABLE).update(row).eq('company_key', cur.key).eq('rev', cur.rev).select(cols).maybeSingle());
  if (error && String(error.code) === '23505') return 'dup';
  check(error);
  return data ? toReg(data as unknown as Row) : null;
}

/** 고른 업체 등록 — 없으면 새 줄(업체 열쇠 유일 — 두 번 눌러도 하나), 중지된 줄이면 다시 사용(설정 그대로) */
export async function registerCompanies(picked: readonly OpsCandidate[], by: string): Promise<{ added: number; resumed: number; already: number }> {
  const sb = createAdminClient();
  const fresh = picked.filter((p) => p.state === 'new');
  let added = 0;
  for (let i = 0; i < fresh.length; i += 200) {
    const part = fresh.slice(i, i + 200);
    const { data, error } = await sb
      .from(OPS_COMPANIES_TABLE)
      .upsert(
        part.map((p) => ({ company_key: p.key, company_name: Array.from(p.name).slice(0, 120).join(''), created_by: by, updated_by: by })),
        { onConflict: 'company_key', ignoreDuplicates: true },
      )
      .select('company_key');
    check(error);
    added += (data ?? []).length;
  }
  let resumed = 0;
  for (const p of picked.filter((x) => x.state === 'stopped')) {
    const cur = await readCompany(p.key);
    if (cur && !cur.active && (await updateCompany(cur, { active: true }, by))) resumed += 1;
  }
  return { added, resumed, already: picked.length - added - resumed };
}

/** 화면이 보낸 설정을 정해 둔 칸만 다시 만듦 — 꼴이 틀린 칸이 있으면 null */
export function cleanPatch(v: unknown): OpsCompanyPatch | null {
  const s = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const out: OpsCompanyPatch = {};
  for (const k of ['active', 'autoGenerate', 'sendEnabled'] as const) if (typeof s[k] === 'boolean') out[k] = s[k] as boolean;
  if (typeof s.manager === 'string') out.manager = cleanName(s.manager);
  if (typeof s.sendMethod === 'string') {
    out.sendMethod = methodOf(s.sendMethod);
    if (s.sendMethod && !out.sendMethod) return null;
  }
  if (typeof s.recipient === 'string') out.recipient = clip(s.recipient.replace(/\s+/g, ' '), OPS_RECIPIENT_MAX);
  if (s.sendDay === null) out.sendDay = null;
  else if (s.sendDay !== undefined) {
    if (typeof s.sendDay !== 'number' || !Number.isInteger(s.sendDay) || s.sendDay < 1 || s.sendDay > 31) return null;
    out.sendDay = s.sendDay;
  }
  return out;
}

/** 설정·중지·다시 사용 — rev 가 같을 때만. 바뀐 줄이 없으면 null(그 사이 다른 곳에서 고침) */
export async function updateCompany(cur: OpsCompanyReg, patch: OpsCompanyPatch, by: string): Promise<OpsCompanyReg | null> {
  const row: Record<string, unknown> = { rev: cur.rev + 1, updated_by: by };
  if (patch.autoGenerate !== undefined) row.auto_generate = patch.autoGenerate;
  if (patch.sendEnabled !== undefined) row.send_enabled = patch.sendEnabled;
  if (patch.manager !== undefined) row.manager = patch.manager;
  if (patch.sendMethod !== undefined) row.send_method = patch.sendMethod;
  if (patch.recipient !== undefined) row.recipient = patch.recipient;
  if (patch.sendDay !== undefined) row.send_day = patch.sendDay;
  if (patch.active !== undefined && patch.active !== cur.active) {
    row.active = patch.active;
    row.stopped_by = patch.active ? '' : by;
    row.stopped_at = patch.active ? null : new Date().toISOString();
  }
  const { data } = await withCols((cols) => createAdminClient().from(OPS_COMPANIES_TABLE).update(row).eq('company_key', cur.key).eq('rev', cur.rev).select(cols).maybeSingle());
  return data ? toReg(data as unknown as Row) : null;
}

/** 등록 줄 하나 지우기 — rev 가 같을 때만. 지운 줄이 없으면 false(그 사이 바뀌었거나 이미 지움). 이 표만 지움(다른 표와 묶인 곳 없음) */
export async function deleteCompany(key: string, rev: number): Promise<boolean> {
  const { data, error } = await createAdminClient().from(OPS_COMPANIES_TABLE).delete().eq('company_key', key).eq('rev', rev).select('company_key');
  check(error);
  return (data ?? []).length === 1;
}

/** 등록할 수 있는 업체인가 — 업체명 없는 접수 묶음은 안 됨(이름이 불확실한 것은 사람이 골랐으면 됨) */
export function canRegister(c: OpsCandidate): boolean {
  return c.key !== NO_NAME_KEY && c.flag !== 'no_name';
}
