import 'server-only';

/**
 * 고객 환경 파악 — 우리 표 읽고 쓰기 한 곳(it_customer_env 업체 × 영역 한 줄 · it_customer_env_history 수정 이력 — SQL 순서표 52).
 * - 표 없음 판정은 42P01/PGRST205 만(→ "SQL 52번 먼저"). 로그·응답엔 code 만(오류 details 엔 줄 값이 통째로 있음).
 * - 저장은 rev 조건(같은 영역을 둘이 고치면 늦은 쪽은 conflict — 최신 내용을 같이 돌려줌). 영역마다 줄이 따로라 다른 영역끼리는 안 부딪힘.
 * - 순서 = 줄 저장 → 이력 한 줄 → 빠진 사진 파일 지우기. 뒤의 둘이 실패해도 저장은 된 것이라 warn 만.
 * - 진짜 삭제 없음. works·소프트웨어 계약·ITAS 표에는 쓰지 않음.
 */
import { createAdminClient, CUSTOMER_ENV_HISTORY_TABLE, CUSTOMER_ENV_TABLE } from '@/lib/supabase/server';
import { isPhotoOf, photoTime, removePhotos } from './photos';
import { autoStatusOf, cleanAreaInput, diffLines, isChecked, parseAnswers, parseDevices, statusOf } from './rules';
import { isCeArea, type CeAreaKey, type CeAreaRecord, type CeDevice, type CeHistoryItem, type CeOverride, type CeSaveResult } from './types';

type DbError = { code?: string | null } | null | undefined;

export class CeStoreError extends Error {
  constructor(readonly pgCode: string) {
    super('customer-env-store');
  }
}

export function isMissingTable(err: unknown): boolean {
  return err instanceof CeStoreError && (err.pgCode === '42P01' || err.pgCode === 'PGRST205');
}

export function codeOf(err: unknown): string {
  const c = (err as { pgCode?: unknown; code?: unknown } | null)?.pgCode ?? (err as { code?: unknown } | null)?.code;
  return typeof c === 'string' && c ? c.slice(0, 20) : 'exception';
}

function check(error: DbError): void {
  if (error) throw new CeStoreError(String(error.code ?? '?').slice(0, 12));
}

type Row = {
  company_key: string;
  company_name: string;
  area: string;
  rev: number;
  answers: unknown;
  content: string;
  checked_on: string | null;
  checker: string;
  devices: unknown;
  auto_status: string;
  override_status: string | null;
  override_reason: string;
  override_by: string;
  override_at: string | null;
  status: string;
  checked: boolean;
  updated_by: string;
  updated_at: string;
};
const COLS =
  'company_key, company_name, area, rev, answers, content, checked_on, checker, devices, auto_status, override_status, override_reason, override_by, override_at, status, checked, updated_by, updated_at';

function toRecord(r: Row): CeAreaRecord | null {
  if (!isCeArea(r.area)) return null;
  const answers = parseAnswers(r.area, r.answers);
  const o = statusOf(r.override_status);
  return {
    area: r.area,
    rev: Number(r.rev) || 0,
    answers,
    content: r.content ?? '',
    checkedOn: r.checked_on ?? '',
    checker: r.checker ?? '',
    devices: parseDevices(r.devices),
    autoStatus: statusOf(r.auto_status) ?? 'none',
    override: o ? { status: o, reason: r.override_reason ?? '', by: r.override_by ?? '', at: r.override_at ?? '' } : null,
    status: statusOf(r.status) ?? 'none',
    checked: r.checked === true,
    updatedBy: r.updated_by ?? '',
    updatedAt: r.updated_at,
  };
}

/** 한 업체의 저장된 영역들 */
export async function readCompany(companyKey: string): Promise<CeAreaRecord[]> {
  const { data, error } = await createAdminClient().from(CUSTOMER_ENV_TABLE).select(COLS).eq('company_key', companyKey);
  check(error);
  return ((data ?? []) as unknown as Row[]).map(toRecord).filter((x): x is CeAreaRecord => x !== null);
}

/** IT 운영 보고서용 — 여러 업체의 판정·답·확인 내용·날짜만(장비·사진·사유는 안 읽음) */
export type CeAreaBrief = Pick<CeAreaRecord, 'area' | 'answers' | 'content' | 'checkedOn' | 'status' | 'checked' | 'updatedAt'> & { companyName: string };
export async function readBriefs(companyKeys: readonly string[]): Promise<Map<string, CeAreaBrief[]>> {
  const out = new Map<string, CeAreaBrief[]>();
  // 한 업체 = 최대 6줄 → 150곳씩이면 한 번 한도(1000줄) 안
  for (let i = 0; i < companyKeys.length; i += 150) {
    const { data, error } = await createAdminClient()
      .from(CUSTOMER_ENV_TABLE)
      .select('company_key, company_name, area, answers, content, checked_on, status, checked, updated_at')
      .in('company_key', companyKeys.slice(i, i + 150));
    check(error);
    for (const r of (data ?? []) as unknown as Pick<Row, 'company_key' | 'company_name' | 'area' | 'answers' | 'content' | 'checked_on' | 'status' | 'checked' | 'updated_at'>[]) {
      if (!isCeArea(r.area)) continue;
      const list = out.get(r.company_key) ?? [];
      list.push({
        companyName: r.company_name ?? '',
        area: r.area,
        answers: parseAnswers(r.area, r.answers),
        content: r.content ?? '',
        checkedOn: r.checked_on ?? '',
        status: statusOf(r.status) ?? 'none',
        checked: r.checked === true,
        updatedAt: r.updated_at,
      });
      out.set(r.company_key, list);
    }
  }
  return out;
}

async function readArea(companyKey: string, area: CeAreaKey): Promise<CeAreaRecord | null> {
  const { data, error } = await createAdminClient().from(CUSTOMER_ENV_TABLE).select(COLS).eq('company_key', companyKey).eq('area', area).maybeSingle();
  check(error);
  return data ? toRecord(data as unknown as Row) : null;
}

/** 표가 있나(사진을 올리기 전에 — 표 없이 사진만 남지 않게). 없으면 throw */
export async function assertTable(): Promise<void> {
  const { error } = await createAdminClient().from(CUSTOMER_ENV_TABLE).select('id').limit(1);
  check(error);
}

export type SavedCompany = { key: string; name: string; checked: number; updatedAt: string };

/** 저장한 적 있는 업체들(업체 고르기 목록용 — 점검 내용은 안 읽음) */
export async function listSavedCompanies(): Promise<SavedCompany[]> {
  const byKey = new Map<string, SavedCompany>();
  for (let start = 0; start < 20_000; start += 1000) {
    const { data, error } = await createAdminClient()
      .from(CUSTOMER_ENV_TABLE)
      .select('company_key, company_name, checked, updated_at')
      .order('company_key')
      .order('area')
      .range(start, start + 999);
    check(error);
    const rows = (data ?? []) as unknown as Pick<Row, 'company_key' | 'company_name' | 'checked' | 'updated_at'>[];
    for (const r of rows) {
      const c = byKey.get(r.company_key) ?? { key: r.company_key, name: r.company_name, checked: 0, updatedAt: '' };
      if (r.checked) c.checked += 1;
      if (r.updated_at > c.updatedAt) {
        c.updatedAt = r.updated_at;
        c.name = r.company_name || c.name;
      }
      byKey.set(r.company_key, c);
    }
    if (rows.length < 1000) break;
  }
  return [...byKey.values()];
}

const CONFLICT = '그사이 다른 사람이 이 영역을 고쳤어요 — 최신 내용을 불러온 뒤 다시 적어 주세요';

/** 영역 하나 저장. rev = 화면이 읽은 번호(처음 저장이면 0) */
export async function saveArea(input: { companyKey: string; companyName: string; area: CeAreaKey; rev: number; raw: unknown; by: string }): Promise<CeSaveResult> {
  const { companyKey, companyName, area, by } = input;
  const cur = await readArea(companyKey, area);
  if ((cur?.rev ?? 0) !== input.rev) return { ok: false, code: 'conflict', error: CONFLICT, ...(cur ? { latest: cur } : {}) };

  const clean = cleanAreaInput(area, input.raw, (p) => isPhotoOf(companyKey, area, p));
  if (!clean.ok) return clean;
  const v = clean.value;

  const now = new Date().toISOString();
  // 사진을 올린 사람·때는 저장된 것 그대로, 새 사진은 지금 저장하는 사람
  const oldPhotos = new Map((cur?.devices ?? []).flatMap((d) => d.photos).map((p) => [p.path, p]));
  const devices: CeDevice[] = v.devices.map((d) => ({
    ...d,
    photos: d.photos.map((p) => ({ ...p, at: oldPhotos.get(p.path)?.at || photoTime(p.path), by: oldPhotos.get(p.path)?.by || by })),
  }));

  const autoStatus = autoStatusOf(area, v.answers);
  let override: CeOverride | null = null;
  if (v.override) {
    const same = cur?.override && cur.override.status === v.override.status && cur.override.reason === v.override.reason;
    override = same && cur?.override ? cur.override : { ...v.override, by, at: now };
  }
  const status = override?.status ?? autoStatus;
  const after = { answers: v.answers, content: v.content, checkedOn: v.checkedOn, checker: v.checker, devices, status };
  const changes = diffLines(area, cur, after);
  const overrideChanged = JSON.stringify(cur?.override ?? null) !== JSON.stringify(override);
  if (overrideChanged) {
    if (override) changes.unshift(`담당자가 상태를 정함${cur?.override ? '(다시)' : ''}`);
    else changes.unshift('자동 판정으로 되돌림');
  }
  if (!changes.length) return cur ? { ok: true, record: cur } : { ok: false, code: 'invalid', error: '적은 것이 없어요 — 질문에 답하거나 장비를 적은 뒤 저장해 주세요' };

  const patch = {
    company_name: Array.from(companyName).slice(0, 120).join(''),
    answers: v.answers,
    content: v.content,
    checked_on: v.checkedOn || null,
    checker: v.checker,
    devices,
    auto_status: autoStatus,
    override_status: override?.status ?? null,
    override_reason: override?.reason ?? '',
    override_by: override?.by ?? '',
    override_at: override?.at || null,
    status,
    checked: isChecked(area, v.answers, status),
    rev: input.rev + 1,
    updated_by: by,
  };
  const table = createAdminClient().from(CUSTOMER_ENV_TABLE);
  const { data, error } = cur
    ? await table.update(patch).eq('company_key', companyKey).eq('area', area).eq('rev', input.rev).select(COLS).maybeSingle()
    : await table.insert({ ...patch, company_key: companyKey, area, created_by: by }).select(COLS).maybeSingle();
  if (error && String(error.code) !== '23505') check(error);
  const saved = data ? toRecord(data as unknown as Row) : null;
  if (!saved) {
    const latest = await readArea(companyKey, area);
    return { ok: false, code: 'conflict', error: CONFLICT, ...(latest ? { latest } : {}) };
  }

  const warns: string[] = [];
  const h = await createAdminClient()
    .from(CUSTOMER_ENV_HISTORY_TABLE)
    .insert({ company_key: companyKey, area, rev: saved.rev, by_name: by, changes: changes.slice(0, 50), reason: overrideChanged ? (override?.reason ?? '') : '' });
  if (h.error) {
    console.warn('[customer-env] 이력 남기기 실패', String(h.error.code ?? '?').slice(0, 12));
    warns.push('저장은 됐는데 수정 이력을 못 남겼어요');
  }
  const kept = new Set(devices.flatMap((d) => d.photos.map((p) => p.path)));
  const gone = [...oldPhotos.keys()].filter((p) => !kept.has(p) && isPhotoOf(companyKey, area, p));
  if (gone.length) {
    try {
      await removePhotos(gone);
    } catch (err) {
      console.warn('[customer-env] 뺀 사진 파일 지우기 실패', codeOf(err));
      warns.push('저장은 됐는데 뺀 사진의 파일이 저장소에 남았어요');
    }
  }
  return { ok: true, record: saved, ...(warns.length ? { warn: warns.join(' · ') } : {}) };
}

/** 수정 이력(새것부터 30개) */
export async function readHistory(companyKey: string, area: CeAreaKey): Promise<CeHistoryItem[]> {
  const { data, error } = await createAdminClient()
    .from(CUSTOMER_ENV_HISTORY_TABLE)
    .select('id, at, by_name, changes, reason')
    .eq('company_key', companyKey)
    .eq('area', area)
    .order('at', { ascending: false })
    .limit(30);
  check(error);
  return ((data ?? []) as unknown as { id: string; at: string; by_name: string; changes: unknown; reason: string }[]).map((r) => ({
    id: r.id,
    at: r.at,
    by: r.by_name ?? '',
    changes: Array.isArray(r.changes) ? r.changes.filter((x): x is string => typeof x === 'string') : [],
    reason: r.reason ?? '',
  }));
}
