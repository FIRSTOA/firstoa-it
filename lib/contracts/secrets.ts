import 'server-only';
import { headers } from 'next/headers';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CONTRACT_CLIENTS_TABLE,
  CONTRACT_SECRET_LOG_TABLE,
  CONTRACT_SECRETS_TABLE,
  CONTRACT_SETTINGS_TABLE,
  SW_CONTRACTS_TABLE,
  SW_SEATS_TABLE,
  createAdminClient,
} from '@/lib/supabase/server';
import { SECRET_FIELDS, type SecretField, type SecretLogRow, type UnlockState } from '@/lib/contracts/types';
import { deriveUnlockKeys, ipHashWith, newCookieSecret, parseCookieSecret } from '@/lib/contracts/crypto';
import { getSessionUser } from '@/lib/auth/session';

/**
 * 계약 관리 소프트웨어 탭 비밀 칸 — 비밀 칸 표(it_contract_secrets)와 설정 표(it_contract_settings)를 읽고 쓰는 **유일한** 파일.
 * 설계 docs/tasks/2026-11-20-contract-management.md §3-4·§3-7, D13(비밀 칸은 암호화 없이 value_text 그대로).
 * - **비밀번호 잠금 없앰(2026-12-15 사용자 결정 "완전히 없애기")**: requireUnlock 은 늘 통과(이름 = 그룹웨어 로그인 이름, 없으면 ''),
 *   readUnlockState 는 늘 열림. 그룹웨어 로그인 'on' 전까지는 주소를 아는 누구나 비밀 칸을 볼 수 있음(사용자에게 설명하고 고름).
 *   설정 표의 'sw_password_hash'·잠금 쿠키 it_ct_unlock 은 이제 안 씀. 'cookie_secret' 은 기록의 IP 지문용으로 계속 씀.
 * - 비밀 값은 console·오류 문구·기록 표 어디에도 싣지 않는다.
 * - insertSecretsIfMissing·verifySecrets 는 시트 옮기기용(값은 돌려주지 않음).
 */

const COOKIE_SECRET_SETTING = 'cookie_secret';
const ID_CHUNK = 200;
const PAGE = 1000;
const MAX_SECRET_LENGTH = 4000;
const MISSING_TABLE_MSG = '계약 관리 표가 아직 없어요. supabase/contracts_schema.sql 을 Supabase SQL Editor 에서 먼저 실행해 주세요.';
/** 예전 기록 종류(unlock_ok·unlock_fail·lock)도 기록 화면이 읽으므로 그대로 둠 */
const LOG_ACTIONS = ['unlock_ok', 'unlock_fail', 'lock', 'view', 'view_bulk', 'edit', 'delete', 'import'] as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 예전 "잠금 해제 필요" 오류 — 2026-12-15 비밀번호를 없앤 뒤로는 던지는 곳이 없음.
 * 부르는 쪽(catch·needUnlock 처리)이 많아 이름은 남겨 둠.
 */
export class UnlockRequired extends Error {
  constructor(message = '화면을 새로 고쳐 다시 해 주세요.') {
    super(message);
    this.name = 'UnlockRequired';
  }
}

type ErrLike = { code?: string; message?: string } | null | undefined;

function isMissingTable(error: ErrLike): boolean {
  if (!error) return false;
  if (error.code === '42P01' || error.code === 'PGRST205') return true;
  const message = String(error.message ?? '');
  return /it_contract_|it_sw_/.test(message) && /does not exist|could not find|schema cache/i.test(message);
}

/** DB 오류 → 사람이 읽을 문구(details 는 행 내용이 들어갈 수 있어 안 씀) */
function dbError(what: string, error: ErrLike): Error {
  if (isMissingTable(error)) return new Error(MISSING_TABLE_MSG);
  const code = error?.code ? ` [${error.code}]` : '';
  return new Error(`${what}${code}: ${String(error?.message ?? '알 수 없는 오류').slice(0, 120)}`);
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function uniqueUuids(ids: readonly string[]): string[] {
  const out = new Set<string>();
  for (const id of ids) if (typeof id === 'string' && UUID_RE.test(id)) out.add(id.toLowerCase());
  return [...out];
}

function isSecretField(field: unknown): field is SecretField {
  return typeof field === 'string' && (SECRET_FIELDS as readonly string[]).includes(field);
}

// ── 설정(기록의 IP 지문용 값) ─────────────────────────────────────────

type Auth = {
  supabase: SupabaseClient;
  ipKey: Buffer;
};

async function readSettings(supabase: SupabaseClient): Promise<Map<string, string>> {
  const { data, error } = await supabase.from(CONTRACT_SETTINGS_TABLE).select('key, value').in('key', [COOKIE_SECRET_SETTING]);
  if (error) throw dbError('계약관리 설정을 못 읽었어요', error);
  return new Map(((data ?? []) as { key: string; value: string }[]).map((r) => [r.key, r.value]));
}

/** 설정 한 번 읽기 — 기록의 IP 지문용 값(cookie_secret). 없으면 처음 한 번 만듦 */
async function loadAuth(): Promise<Auth> {
  const supabase = createAdminClient();
  let settings = await readSettings(supabase);
  if (!settings.has(COOKIE_SECRET_SETTING)) {
    // 여러 요청이 동시에 와도 하나만 들어가게(on conflict do nothing) → 다시 읽어 들어간 값을 씀
    const { error } = await supabase
      .from(CONTRACT_SETTINGS_TABLE)
      .upsert({ key: COOKIE_SECRET_SETTING, value: newCookieSecret(), updated_by: 'app' }, { onConflict: 'key', ignoreDuplicates: true });
    if (error) throw dbError('계약관리 설정 값을 만들지 못했어요', error);
    settings = await readSettings(supabase);
  }
  const secret = parseCookieSecret(settings.get(COOKIE_SECRET_SETTING));
  if (!secret) {
    throw new Error('기록용 설정 값(cookie_secret)이 손상됐어요. Supabase 의 it_contract_settings 에서 cookie_secret 줄을 지우면 새로 만들어요.');
  }
  const { ipKey } = deriveUnlockKeys(secret);
  return { supabase, ipKey };
}

// ── 소유자(계약 상품 / 좌석) ──────────────────────────────────────────

export type ParsedOwner = { kind: 'seat' | 'contract'; id: string; column: 'contract_id' | 'seat_id' };

/** 화면에서 온 값은 믿지 않음 — 둘 중 정확히 하나, uuid 모양일 때만 */
export function parseSecretOwner(owner: unknown): ParsedOwner | null {
  if (!owner || typeof owner !== 'object') return null;
  const o = owner as { contractId?: unknown; seatId?: unknown };
  const hasContract = o.contractId !== undefined;
  const hasSeat = o.seatId !== undefined;
  if (hasContract === hasSeat) return null;
  const id = hasContract ? o.contractId : o.seatId;
  if (typeof id !== 'string' || !UUID_RE.test(id)) return null;
  return hasContract
    ? { kind: 'contract', id: id.toLowerCase(), column: 'contract_id' }
    : { kind: 'seat', id: id.toLowerCase(), column: 'seat_id' };
}

export function parseSecretField(field: unknown): SecretField | null {
  return isSecretField(field) ? field : null;
}

/** 기록용 — 그 칸이 어느 상품·거래처 것인지. 못 읽으면 아는 데까지만(기록이 일을 막지 않게) */
export async function secretOwnerContext(
  owner: ParsedOwner,
): Promise<{ exists: boolean; seatId?: string; contractId?: string; clientId?: string; clientName?: string }> {
  const supabase = createAdminClient();
  const out: { exists: boolean; seatId?: string; contractId?: string; clientId?: string; clientName?: string } = { exists: false };
  try {
    let contractId: string | undefined;
    if (owner.kind === 'seat') {
      out.seatId = owner.id;
      const { data, error } = await supabase.from(SW_SEATS_TABLE).select('id, contract_id').eq('id', owner.id).maybeSingle();
      if (error || !data) return out;
      contractId = String((data as { contract_id: string }).contract_id);
    } else {
      contractId = owner.id;
    }
    out.contractId = contractId;
    const { data: c, error: cErr } = await supabase.from(SW_CONTRACTS_TABLE).select('id, client_id').eq('id', contractId).maybeSingle();
    if (cErr || !c) return out;
    out.exists = true;
    out.clientId = String((c as { client_id: string }).client_id);
    const { data: cl } = await supabase.from(CONTRACT_CLIENTS_TABLE).select('id, name').eq('id', out.clientId).maybeSingle();
    if (cl) out.clientName = String((cl as { name: string }).name ?? '');
  } catch (err) {
    console.error('[contracts/secrets] 기록용 거래처 확인 실패:', (err as Error)?.message);
  }
  return out;
}

// ── 요청 정보(IP·기기) ───────────────────────────────────────────────

function shortDevice(ua: string): string {
  if (!ua) return '';
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Macintosh|Mac OS X/.test(ua)
            ? 'Mac'
            : /Linux/.test(ua)
              ? 'Linux'
              : '기타';
  const browser = /KAKAOTALK/i.test(ua)
    ? '카카오톡'
    : /SamsungBrowser/.test(ua)
      ? '삼성 인터넷'
      : /Edg(A|iOS)?\//.test(ua)
        ? 'Edge'
        : /Whale\//.test(ua)
          ? '웨일'
          : /CriOS|Chrome\//.test(ua)
            ? 'Chrome'
            : /FxiOS|Firefox\//.test(ua)
              ? 'Firefox'
              : /Safari\//.test(ua)
                ? 'Safari'
                : '';
  return (browser ? `${os} · ${browser}` : os).slice(0, 60);
}

async function requestMeta(ipKey: Buffer | null): Promise<{ ipHash: string; ua: string }> {
  let ip = '';
  let ua = '';
  try {
    const h = await headers();
    ip = (h.get('x-forwarded-for') ?? '').split(',')[0]?.trim() ?? '';
    ua = h.get('user-agent') ?? '';
  } catch {
    // 요청 밖(빌드 등) — IP·기기 없이
  }
  return { ipHash: ipKey ? ipHashWith(ipKey, ip) : '', ua: shortDevice(ua) };
}

// ── 잠금(2026-12-15 사용자 결정으로 없앰 — 늘 열림) ─────────────────────

/**
 * 예전엔 비밀번호 잠금 해제를 확인했음. 이제 늘 통과 — 이름 = 그룹웨어 로그인 이름.
 * 로그인 안 했으면(로그인 'test' 기간) 화면이 넘긴 "쓰는 분 이름"(fallbackName, 브라우저에 기억한 값), 그것도 없으면 ''.
 * 기록·수정한 사람 칸에 씀.
 */
export async function requireUnlock(fallbackName?: unknown): Promise<{ name: string }> {
  const user = await getSessionUser();
  const typed = typeof fallbackName === 'string' ? fallbackName.trim().slice(0, 40) : '';
  return { name: user?.name || typed };
}

/** 화면 첫 표시용 잠금 상태 — 이제 늘 열림(남은 시간 없음) */
export async function readUnlockState(): Promise<UnlockState> {
  return { passwordSet: true, unlocked: true, expiresAt: null, lockedUntil: null };
}

// ── 기록 ─────────────────────────────────────────────────────────────

type LogEvent = {
  action: string;
  actor: string;
  clientId?: string;
  contractId?: string;
  seatId?: string;
  clientName?: string;
  field?: string;
  count?: number;
  note?: string;
};

async function insertLog(supabase: SupabaseClient, ipHash: string, ua: string, e: LogEvent): Promise<void> {
  if (!(LOG_ACTIONS as readonly string[]).includes(e.action)) {
    console.error('[contracts/secrets] 모르는 기록 종류:', e.action);
    return;
  }
  const uuidOrNull = (v?: string) => (v && UUID_RE.test(v) ? v.toLowerCase() : null);
  const { error } = await supabase.from(CONTRACT_SECRET_LOG_TABLE).insert({
    action: e.action,
    actor: (e.actor ?? '').slice(0, 40),
    client_id: uuidOrNull(e.clientId),
    contract_id: uuidOrNull(e.contractId),
    seat_id: uuidOrNull(e.seatId),
    client_name: (e.clientName ?? '').slice(0, 120),
    field: (e.field ?? '').slice(0, 40),
    // DB 칸 이름은 event_count(PostgREST count() 집계와 헷갈리지 않게) — 인자 이름은 §3-7 대로 count
    event_count: Number.isSafeInteger(e.count) && (e.count as number) >= 0 ? e.count : 1,
    ip_hash: ipHash,
    ua,
    note: (e.note ?? '').slice(0, 300),
  });
  if (error) console.error('[contracts/secrets] 기록 실패:', error.code, error.message);
}

/** 비밀 칸 보기·수정·삭제 기록 — 값은 절대 안 적음. 실패해도 던지지 않음(서버 로그에만) */
export async function logSecretEvent(e: LogEvent): Promise<void> {
  try {
    let ipKey: Buffer | null = null;
    try {
      ipKey = (await loadAuth()).ipKey;
    } catch {
      // 설정을 못 읽어도 기록은 남김(IP 해시만 빈 값)
    }
    const { ipHash, ua } = await requestMeta(ipKey);
    await insertLog(createAdminClient(), ipHash, ua, e);
  } catch (err) {
    console.error('[contracts/secrets] 기록 실패:', (err as Error)?.message);
  }
}

/** 기록 화면 — 최근 limit 건(최대 500) */
export async function readSecretLog(limit: number): Promise<{ rows: SecretLogRow[] }> {
  const n = Math.min(500, Math.max(1, Math.floor(Number.isFinite(limit) ? limit : 200)));
  const list = await createAdminClient()
    .from(CONTRACT_SECRET_LOG_TABLE)
    .select('at, action, actor, client_name, field, event_count, ua, note')
    .order('at', { ascending: false })
    .limit(n);
  if (list.error) throw dbError('기록을 못 읽었어요', list.error);
  const rows = ((list.data ?? []) as {
    at: string;
    action: string;
    actor: string;
    client_name: string;
    field: string;
    event_count: number;
    ua: string;
    note: string;
  }[]).map((r) => ({
    at: r.at,
    action: r.action,
    actor: r.actor ?? '',
    clientName: r.client_name ?? '',
    field: r.field ?? '',
    count: r.event_count ?? 1,
    ua: r.ua ?? '',
    note: r.note ?? '',
  }));
  return { rows };
}

// ── 비밀 칸 읽기 ─────────────────────────────────────────────────────

type SecretRow = { owner: string; field: SecretField; value: string };

/** 주인 id 들(200개씩) × 각 묶음 1000줄씩 끝까지(1000줄 한도). withValue=false 면 값 칸은 아예 안 읽음 */
async function readSecretRows(
  supabase: SupabaseClient,
  column: 'contract_id' | 'seat_id',
  ids: string[],
  withValue: boolean,
): Promise<SecretRow[]> {
  const out: SecretRow[] = [];
  const parts = chunk(uniqueUuids(ids), ID_CHUNK);
  const cols = withValue ? `id, ${column}, field, value_text` : `id, ${column}, field`;
  // 한 번에 4묶음씩
  for (const batch of chunk(parts, 4)) {
    const results = await Promise.all(
      batch.map(async (part) => {
        const rows: SecretRow[] = [];
        for (let from = 0; ; from += PAGE) {
          const { data, error } = await supabase
            .from(CONTRACT_SECRETS_TABLE)
            .select(cols)
            .in(column, part)
            .order('id', { ascending: true })
            .range(from, from + PAGE - 1);
          if (error) throw dbError('비밀 칸을 못 읽었어요', error);
          const page = (data ?? []) as unknown as Record<string, string>[];
          for (const r of page) {
            if (!isSecretField(r.field)) continue;
            rows.push({ owner: String(r[column]).toLowerCase(), field: r.field, value: withValue ? String(r.value_text ?? '') : '' });
          }
          if (page.length < PAGE) break;
        }
        return rows;
      }),
    );
    for (const rows of results) out.push(...rows);
  }
  return out;
}

/** 어느 칸에 비밀이 있는지만(값 없음) — 주인 id → 칸 목록 */
export async function secretFlags(ids: { contractIds: string[]; seatIds: string[] }): Promise<Map<string, SecretField[]>> {
  const supabase = createAdminClient();
  const [contractRows, seatRows] = await Promise.all([
    readSecretRows(supabase, 'contract_id', ids.contractIds ?? [], false),
    readSecretRows(supabase, 'seat_id', ids.seatIds ?? [], false),
  ]);
  const found = new Map<string, Set<SecretField>>();
  for (const { owner, field } of [...contractRows, ...seatRows]) {
    const set = found.get(owner) ?? new Set<SecretField>();
    set.add(field);
    found.set(owner, set);
  }
  const out = new Map<string, SecretField[]>();
  for (const [owner, set] of found) out.set(owner, SECRET_FIELDS.filter((f) => set.has(f)));
  return out;
}

/**
 * 비밀 값까지 — 상세 화면(getClientDetail)용. 먼저 requireUnlock(2026-12-15 부터 늘 통과).
 * 빈 칸은 키 없음. 주인 id 는 소문자.
 */
export async function readSecretsForOwners(ids: {
  contractIds: string[];
  seatIds: string[];
}): Promise<{ contract: Map<string, Partial<Record<SecretField, string>>>; seat: Map<string, Partial<Record<SecretField, string>>> }> {
  await requireUnlock();
  const supabase = createAdminClient();
  const [contractRows, seatRows] = await Promise.all([
    readSecretRows(supabase, 'contract_id', ids.contractIds ?? [], true),
    readSecretRows(supabase, 'seat_id', ids.seatIds ?? [], true),
  ]);
  const toMap = (rows: SecretRow[]) => {
    const m = new Map<string, Partial<Record<SecretField, string>>>();
    for (const r of rows) {
      if (r.value === '') continue;
      const rec = m.get(r.owner) ?? {};
      rec[r.field] = r.value;
      m.set(r.owner, rec);
    }
    return m;
  };
  return { contract: toMap(contractRows), seat: toMap(seatRows) };
}

// ── 시트 옮기기용 (값은 돌려주지 않음) ─────────────────────────────────

/**
 * 칸마다 그대로 넣되, 이미 있는 칸((좌석|상품), field)은 건드리지 않음(ON CONFLICT DO NOTHING).
 * 빈 문자열은 넣지 않고 셈에서도 빠짐. 같은 칸이 두 번 오면 처음 것만 넣고 나머지는 existing 으로 셈.
 * 부르는 액션이 requireUnlock 을 먼저 할 것. 모양이 틀린 입력·DB 오류는 던짐.
 */
export async function insertSecretsIfMissing(
  rows: { contractId?: string; seatId?: string; field: SecretField; plain: string }[],
  actor: string,
): Promise<{ inserted: number; existing: number }> {
  const supabase = createAdminClient();
  const by: Record<'contract_id' | 'seat_id', Map<string, { owner: ParsedOwner; field: SecretField; plain: string }>> = {
    contract_id: new Map(),
    seat_id: new Map(),
  };
  let existing = 0;
  for (const r of rows) {
    const owner = parseSecretOwner(r.contractId !== undefined ? { contractId: r.contractId } : { seatId: r.seatId });
    if (!owner) throw new Error('비밀 칸의 주인(상품·좌석) id 모양이 틀렸어요.');
    if (!isSecretField(r.field)) throw new Error('알 수 없는 비밀 칸 종류예요.');
    if (typeof r.plain !== 'string') throw new Error('비밀 값이 글자가 아니에요.');
    if (r.plain === '') continue;
    if (r.plain.length > MAX_SECRET_LENGTH) throw new Error(`비밀 값이 너무 길어요(${MAX_SECRET_LENGTH}자까지).`);
    const k = `${owner.id}:${r.field}`;
    if (by[owner.column].has(k)) {
      existing++;
      continue;
    }
    by[owner.column].set(k, { owner, field: r.field, plain: r.plain });
  }
  const who = (actor ?? '').slice(0, 40);
  let inserted = 0;
  // 좌석 비밀과 계약 비밀은 onConflict 대상이 달라 한 요청에 섞지 않음
  for (const column of ['contract_id', 'seat_id'] as const) {
    const items = [...by[column].values()];
    for (const part of chunk(items, ID_CHUNK)) {
      const payload = part.map((i) => ({ [column]: i.owner.id, field: i.field, value_text: i.plain, updated_by: who }));
      const { data, error } = await supabase
        .from(CONTRACT_SECRETS_TABLE)
        .upsert(payload, { onConflict: `${column},field`, ignoreDuplicates: true })
        .select('id');
      if (error) throw dbError('비밀 칸을 저장하지 못했어요', error);
      const n = (data ?? []).length;
      inserted += n;
      existing += part.length - n;
    }
  }
  return { inserted, existing };
}

/** DB 에서 다시 읽어 저장값이 시트 값과 같은지(서버 메모리 안에서만 비교 — 값은 안 돌려줌) */
export async function verifySecrets(
  rows: { seatId: string; field: SecretField; plain: string }[],
): Promise<{ verified: number; mismatched: { seatId: string; field: SecretField }[] }> {
  const supabase = createAdminClient();
  const stored = new Map<string, string>();
  for (const r of await readSecretRows(supabase, 'seat_id', rows.map((x) => x.seatId), true)) {
    stored.set(`${r.owner}:${r.field}`, r.value);
  }
  let verified = 0;
  const mismatched: { seatId: string; field: SecretField }[] = [];
  for (const r of rows) {
    const id = typeof r.seatId === 'string' ? r.seatId.toLowerCase() : '';
    const value = UUID_RE.test(id) && isSecretField(r.field) ? stored.get(`${id}:${r.field}`) : undefined;
    if (value !== undefined && typeof r.plain === 'string' && value === r.plain) verified++;
    else mismatched.push({ seatId: r.seatId, field: r.field });
  }
  return { verified, mismatched };
}

// ── 쓰기 (안에서 requireUnlock 으로 사람 이름을 받음 — 2026-12-15 부터 늘 통과) ──────

/**
 * 비밀 한 칸 저장(빈 값·공백뿐 = 삭제). 'saved' / 'deleted' / 'nothing'(지울 게 없었음).
 * 주인(상품·좌석)이 없으면 FK 오류로 실패.
 */
export async function writeSecret(owner: ParsedOwner, field: SecretField, value: string, actor: string): Promise<'saved' | 'deleted' | 'nothing'> {
  await requireUnlock();
  if (typeof value !== 'string') throw new Error('비밀 값이 글자가 아니에요.');
  if (value.length > MAX_SECRET_LENGTH) throw new Error(`비밀 값이 너무 길어요(${MAX_SECRET_LENGTH}자까지).`);
  const supabase = createAdminClient();
  if (value.trim() === '') {
    const { data, error } = await supabase
      .from(CONTRACT_SECRETS_TABLE)
      .delete()
      .eq(owner.column, owner.id)
      .eq('field', field)
      .select('id');
    if (error) throw dbError('비밀 칸을 지우지 못했어요', error);
    return (data ?? []).length > 0 ? 'deleted' : 'nothing';
  }
  const { error } = await supabase
    .from(CONTRACT_SECRETS_TABLE)
    .upsert({ [owner.column]: owner.id, field, value_text: value, updated_by: (actor ?? '').slice(0, 40) }, { onConflict: `${owner.column},field` });
  if (error) {
    if (error.code === '23503') throw new Error('그 계약 상품·좌석이 없어요(지워졌을 수 있어요). 화면을 새로 고쳐 주세요.');
    throw dbError('비밀 칸을 저장하지 못했어요', error);
  }
  return 'saved';
}

/** 좌석에 든 비밀 칸 수(count head) */
export async function countSeatSecrets(seatId: string): Promise<number> {
  const owner = parseSecretOwner({ seatId });
  if (!owner) throw new Error('좌석 id 모양이 틀렸어요.');
  const { count, error } = await createAdminClient()
    .from(CONTRACT_SECRETS_TABLE)
    .select('id', { count: 'exact', head: true })
    .eq('seat_id', owner.id);
  if (error) throw dbError('좌석의 비밀 칸을 못 셌어요', error);
  return count ?? 0;
}

/** 여러 좌석 한꺼번에 지울 때 한 번에 받는 최대 개수 */
export const SEAT_DELETE_MAX = 500;

/** 화면에서 온 좌석 id 목록 정리 — uuid 모양만, 소문자, 중복 제거. 1~max 개가 아니면 문구 */
export function cleanSeatIds(ids: unknown, max: number = SEAT_DELETE_MAX): { ok: true; ids: string[] } | { ok: false; error: string } {
  if (!Array.isArray(ids)) return { ok: false, error: '지울 좌석 목록이 올바르지 않아요. 화면을 새로 고쳐 주세요.' };
  const out = uniqueUuids(ids.filter((x): x is string => typeof x === 'string'));
  if (out.length === 0) return { ok: false, error: '지울 좌석을 골라 주세요.' };
  if (out.length > max) return { ok: false, error: `한 번에 ${max}개까지 지울 수 있어요(고른 좌석 ${out.length}개).` };
  return { ok: true, ids: out };
}

/**
 * 여러 좌석 삭제(비밀 칸은 FK cascade 로 같이) — 200개씩 .in('id', …). 없는 id 는 무시.
 * 지우기 전에 좌석별 비밀 칸 수만 셈(값은 안 읽음). 지운 좌석의 계약 상품 id 들도 돌려줌(기록용).
 * 첫 묶음에서 실패하면 던지고, 중간에 멈추면 그때까지 지운 수 + error 로 돌려줌(부르는 쪽이 지운 만큼 기록).
 */
export async function deleteSeatRows(
  ids: string[],
): Promise<{ deleted: number; secretCount: number; contractIds: string[]; error: string | null }> {
  const seatIds = uniqueUuids(ids);
  const supabase = createAdminClient();

  // 지울 좌석이 어느 상품 것인지(기록용) — 200개씩이라 1000줄 한도 안
  const contractOf = new Map<string, string>();
  for (const part of chunk(seatIds, ID_CHUNK)) {
    const { data, error } = await supabase.from(SW_SEATS_TABLE).select('id, contract_id').in('id', part);
    if (error) throw dbError('지울 좌석을 못 읽었어요', error);
    for (const r of (data ?? []) as { id: string; contract_id: string }[]) contractOf.set(String(r.id).toLowerCase(), String(r.contract_id));
  }
  const existing = seatIds.filter((id) => contractOf.has(id));
  if (existing.length === 0) return { deleted: 0, secretCount: 0, contractIds: [], error: null };

  // 좌석별 비밀 칸 수(값 칸은 안 읽음)
  const secretsPerSeat = new Map<string, number>();
  for (const r of await readSecretRows(supabase, 'seat_id', existing, false)) {
    secretsPerSeat.set(r.owner, (secretsPerSeat.get(r.owner) ?? 0) + 1);
  }

  const deletedIds: string[] = [];
  let stopped: string | null = null;
  for (const part of chunk(existing, ID_CHUNK)) {
    const { data, error } = await supabase.from(SW_SEATS_TABLE).delete().in('id', part).select('id');
    if (error) {
      // restrict FK 는 23001, 일반 FK 는 23503 — 다른 기록이 좌석을 가리킴
      const why =
        error.code === '23001' || error.code === '23503'
          ? '다른 기록이 이 좌석들을 쓰고 있어 지울 수 없어요.'
          : dbError('좌석을 지우지 못했어요', error).message;
      if (deletedIds.length === 0) throw new Error(why);
      stopped = `좌석 ${deletedIds.length}개를 지운 뒤 멈췄어요 — ${why}`;
      break;
    }
    for (const r of (data ?? []) as { id: string }[]) deletedIds.push(String(r.id).toLowerCase());
  }
  const contractIds = [...new Set(deletedIds.map((id) => contractOf.get(id)).filter((v): v is string => Boolean(v)))];
  const secretCount = deletedIds.reduce((n, id) => n + (secretsPerSeat.get(id) ?? 0), 0);
  return { deleted: deletedIds.length, secretCount, contractIds, error: stopped };
}

/** 좌석 한 줄 삭제(비밀 칸은 FK cascade 로 같이). 지운 줄이 있으면 true */
export async function deleteSeatRow(seatId: string): Promise<boolean> {
  const owner = parseSecretOwner({ seatId });
  if (!owner) throw new Error('좌석 id 모양이 틀렸어요.');
  const { data, error } = await createAdminClient().from(SW_SEATS_TABLE).delete().eq('id', owner.id).select('id');
  if (error) {
    // restrict FK 는 23001, 일반 FK 는 23503 — 다른 기록이 이 좌석을 가리킴
    if (error.code === '23001' || error.code === '23503') throw new Error('다른 기록이 이 좌석을 쓰고 있어 지울 수 없어요.');
    throw dbError('좌석을 지우지 못했어요', error);
  }
  return (data ?? []).length > 0;
}
