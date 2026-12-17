import 'server-only';

/**
 * IT 운영 보고서 관리 — 등록 업체 표(it_ops_companies, SQL 순서표 55) 읽고 쓰기 + 등록창의 업체 목록.
 * - 등록 목록 = ITAS 에 접수 이력이 있는 업체 전부(읽기만 — source.readAllVendors) → 보고서와 **같은 묶기**(company.ts) → 등록 여부 표시.
 *   업체명을 사람이 치지 않음. 화면이 보낸 열쇠는 서버가 목록을 다시 만들어 그 안에 있는 것만 등록.
 * - 임대리스트(works) 거래처명을 못 읽으면 등록하지 않음(글자로만 묶은 열쇠로 등록하면 나중에 다른 업체로 갈라짐 — 초안 만들기와 같은 규칙).
 * - 중지 = active false(줄·설정·지난 보고서·전송 기록 그대로). ITAS·works 에 쓰지 않음.
 * - 삭제 = 잘못 등록한 업체의 이 표 한 줄만(deleteCompany — 이어진 AS 이력·보고서가 없고 관리자일 때만, 판단은 query.deleteOpsCompany).
 * - recipient(고객 수신처)는 로그·목록에 넣지 않음.
 */
import { createAdminClient, OPS_COMPANIES_TABLE } from '@/lib/supabase/server';
import { groupByCompany } from './aggregate';
import { loadOpsAssetIndex } from './assets';
import { companyFlagOf, NO_NAME_KEY } from './company';
import { readAllVendors } from './source';
import { causeOf, cleanName, clip, codeOfError, isMissingTable, methodOf, OpsStoreError } from './store';
import { OPS_RECIPIENT_MAX, type OpsCandidate, type OpsCompanyPatch, type OpsCompanyReg, type OpsTableState } from './types';

const COLS =
  'company_key, company_name, active, auto_generate, send_enabled, manager, send_method, recipient, send_day, rev, created_by, created_at, updated_by, updated_at, stopped_by, stopped_at';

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
  };
}

/** 등록 업체 전부(중지 포함) — 표가 없으면 던짐(OpsStoreError) */
export async function listCompanies(): Promise<OpsCompanyReg[]> {
  const out: OpsCompanyReg[] = [];
  for (let start = 0; start < 10_000; start += 1000) {
    const { data, error } = await createAdminClient().from(OPS_COMPANIES_TABLE).select(COLS).order('company_key').range(start, start + 999);
    check(error);
    const rows = (data ?? []) as unknown as Row[];
    for (const r of rows) out.push(toReg(r));
    if (rows.length < 1000) break;
  }
  return out;
}

/** 등록 업체(표가 없거나 못 읽으면 빈 목록 + 상태) — 목록·상세가 이것 때문에 멈추지 않게 */
export async function companiesOrNone(): Promise<{ list: OpsCompanyReg[]; state: OpsTableState }> {
  try {
    return { list: await listCompanies(), state: 'ok' };
  } catch (err) {
    const missing = isMissingTable(codeOfError(err));
    if (!missing) console.warn(`[ops-report] companies ${codeOfError(err)}`);
    return { list: [], state: missing ? 'no_table' : 'error' };
  }
}

export async function readCompany(key: string): Promise<OpsCompanyReg | null> {
  const { data, error } = await createAdminClient().from(OPS_COMPANIES_TABLE).select(COLS).eq('company_key', key).maybeSingle();
  check(error);
  return data ? toReg(data as unknown as Row) : null;
}

export type Candidates = { rows: OpsCandidate[]; truncated: boolean; companiesTable: OpsTableState; worksNames: 'ok' | 'error' };

/** 등록창 목록 — 미등록(접수 많은 순) → 중지 → 등록됨 */
export async function loadCandidates(): Promise<({ ok: true } & Candidates) | { ok: false; code: 'no_table' | 'db_error'; error: string }> {
  const [src, regs, idx] = await Promise.all([readAllVendors(), companiesOrNone(), loadOpsAssetIndex()]);
  if (!src.ok) return src;
  const regOf = new Map(regs.list.map((r) => [r.key, r]));
  const groups = groupByCompany(src.tickets, { saved: regs.list, works: idx.ok ? idx.index.companies : [] });
  const stateOf = (key: string): OpsCandidate['state'] => {
    const r = regOf.get(key);
    return !r ? 'new' : r.active ? 'active' : 'stopped';
  };
  const rows: OpsCandidate[] = groups.map((g) => ({
    key: g.key,
    name: regOf.get(g.key)?.name ?? g.name,
    names: g.names,
    flag: g.flag,
    similar: g.similar,
    received: g.received,
    lastDate: g.tickets.reduce((m, t) => (t.receiptDate > m ? t.receiptDate : m), ''),
    state: stateOf(g.key),
  }));
  const seen = new Set(rows.map((r) => r.key));
  for (const r of regs.list) {
    if (!seen.has(r.key)) rows.push({ key: r.key, name: r.name, names: [], flag: companyFlagOf(r.key), similar: [], received: 0, lastDate: '', state: r.active ? 'active' : 'stopped' });
  }
  const order = { new: 0, stopped: 1, active: 2 };
  rows.sort((a, b) => order[a.state] - order[b.state] || b.received - a.received || a.name.localeCompare(b.name, 'ko'));
  return { ok: true, rows, truncated: src.truncated, companiesTable: regs.state, worksNames: idx.ok ? 'ok' : 'error' };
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
  const { data, error } = await createAdminClient().from(OPS_COMPANIES_TABLE).update(row).eq('company_key', cur.key).eq('rev', cur.rev).select(COLS).maybeSingle();
  check(error);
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
