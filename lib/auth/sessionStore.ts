import 'server-only';
import { AUTH_SESSIONS_TABLE, createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { ipHashOf } from './token';

/**
 * 로그인 기록 표 it_auth_sessions(SQL 42 — supabase/auth_schema.sql) 를 읽고 쓰는 **유일한 파일**(설계 G16·§7).
 * - ①단계 = 기록용(문지기는 이 표를 읽지 않음 — 읽는 곳은 업무일지 확인증 /api/gw-handoff 의 readEmbedIdentity 한 줄뿐).
 *   표가 없거나(42P01/PGRST205) DB 가 실패해도 **로그인·로그아웃은 됨** —
 *   부르는 쪽은 응답 뒤(after())에 부르고, 여기는 결과를 code 로 돌려주며 로그엔 code 만('[auth]').
 * - IP 원문·이메일·token 은 안 씀. 사번(emp_no)은 이 표에만(쿠키엔 안 넣음).
 */

export type SessionRecord = {
  sid: string;
  sub: string;
  username: string;
  name: string;
  empNo: string;
  department: string;
  position: string;
  role: 'ADMIN' | 'MANAGER' | 'STAFF';
  expiresAt: number;
  userAgent: string | null;
  ip: string | null;
  secret: string;
};

export type StoreOutcome = 'ok' | 'no_table' | 'no_config' | 'error';

/** 표가 아직 없음 — 42P01(undefined_table)·PGRST205(스키마에 표 없음) 만. 권한 오류 등은 error */
function isMissingTable(err: { code?: string } | null | undefined): boolean {
  return err?.code === '42P01' || err?.code === 'PGRST205';
}

/** 'iPhone · Safari' 꼴(계약 잠금 shortDevice 와 같은 모양, 60자까지) */
export function deviceLabel(ua: string | null | undefined): string {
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

/** 요청 IP(Vercel 이 붙이는 x-real-ip → x-forwarded-for 첫 값). 없으면 null — 원문은 해시에만 씀 */
export function clientIpOf(headers: { get(name: string): string | null }): string | null {
  const real = (headers.get('x-real-ip') ?? '').trim();
  if (real) return real.slice(0, 100);
  const fwd = (headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
  return fwd ? fwd.slice(0, 100) : null;
}

/** 로그인 한 줄 쓰기(로그인 성공 뒤 — 응답 뒤에 부를 것). 실패해도 throw 안 함 */
export async function recordLogin(r: SessionRecord): Promise<StoreOutcome> {
  if (!isSupabaseConfigured()) {
    console.warn('[auth] session_log code=no_config');
    return 'no_config';
  }
  let ipHash = '';
  if (r.ip) {
    try {
      ipHash = await ipHashOf(r.secret, r.ip);
    } catch {
      ipHash = ''; // 해시를 못 만들면 빈칸으로 기록(로그인과 무관)
      console.warn('[auth] session_log code=ip_hash_failed');
    }
  }
  try {
    const { error } = await createAdminClient()
      .from(AUTH_SESSIONS_TABLE)
      .insert({
        id: r.sid,
        sub: r.sub,
        username: r.username,
        name: r.name,
        emp_no: r.empNo,
        department: r.department,
        position: r.position,
        role: r.role,
        // created_at 은 보내지 않음(DB now() — SQL 42 약속)
        expires_at: new Date(r.expiresAt).toISOString(),
        device: deviceLabel(r.userAgent),
        ip_hash: ipHash,
      });
    if (error) {
      const outcome: StoreOutcome = isMissingTable(error) ? 'no_table' : 'error';
      console.warn(`[auth] session_log code=${outcome === 'no_table' ? 'no_table' : error.code || 'error'}`);
      return outcome;
    }
    return 'ok';
  } catch {
    console.warn('[auth] session_log code=exception');
    return 'error';
  }
}

// ───────── 업무일지 확인증용 사번 읽기(설계 docs/tasks/2026-12-15-it-worklog-embed.md §5 · WL4 ④) ─────────

export type EmbedIdentity =
  | { ok: true; empNo: string }
  /**
   * no_row = 그 sid 줄이 없음(0.5초 뒤 한 번 더 읽고도) 또는 sub 가 다름 · revoked = 로그아웃으로 끊긴 줄 · expired = 기간 지남 ·
   * no_emp = 사번 빈칸 · no_table = SQL 42 전(42P01/PGRST205) · no_config = Supabase 설정 없음 · error = 그 밖 DB 실패
   */
  | { ok: false; code: 'no_row' | 'revoked' | 'expired' | 'no_emp' | 'no_table' | 'no_config' | 'error' };

/** 로그인 직후 after() 로 쓰는 기록 줄이 아직 없을 수 있어 한 번만 다시 읽기 전에 기다리는 시간 */
const EMBED_ROW_RETRY_MS = 500;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type EmbedRow = { sub: unknown; emp_no: unknown; expires_at: unknown; revoked_at: unknown };
type EmbedRead = { kind: 'row'; row: EmbedRow } | { kind: 'none' } | { kind: 'fail'; code: 'no_table' | 'error' };

/** 그 sid 줄 하나 — 칸 sub·emp_no·expires_at·revoked_at 만 */
async function readEmbedRow(sid: string): Promise<EmbedRead> {
  try {
    const { data, error } = await createAdminClient()
      .from(AUTH_SESSIONS_TABLE)
      .select('sub, emp_no, expires_at, revoked_at')
      .eq('id', sid)
      .maybeSingle();
    if (error) {
      if (isMissingTable(error)) {
        console.warn('[auth] embed_identity code=no_table');
        return { kind: 'fail', code: 'no_table' };
      }
      console.warn(`[auth] embed_identity code=${error.code || 'error'}`);
      return { kind: 'fail', code: 'error' };
    }
    return data ? { kind: 'row', row: data as EmbedRow } : { kind: 'none' };
  } catch {
    console.warn('[auth] embed_identity code=exception');
    return { kind: 'fail', code: 'error' };
  }
}

/**
 * 로그인 기록 표에서 그 sid 줄의 사번(emp_no) — 업무일지 확인증(/api/gw-handoff)만 부름. 쿠키를 이미 서버가 다시 검사한 뒤(sid·sub 는 서명된 값).
 * 줄이 없으면 0.5초 뒤 **한 번만** 다시. sub 같음 · 끊김(revoked_at) 없음 · 기간 안 · 사번 비지 않음일 때만 ok.
 * 사번 값은 돌려주기만 — 로그엔 code 만. throw 안 함.
 */
export async function readEmbedIdentity(sid: string, sub: string): Promise<EmbedIdentity> {
  if (!isSupabaseConfigured()) return { ok: false, code: 'no_config' };
  if (typeof sid !== 'string' || !UUID_RE.test(sid) || typeof sub !== 'string' || sub === '') return { ok: false, code: 'no_row' };
  let read = await readEmbedRow(sid);
  if (read.kind === 'none') {
    await new Promise((r) => setTimeout(r, EMBED_ROW_RETRY_MS));
    read = await readEmbedRow(sid);
  }
  if (read.kind === 'fail') return { ok: false, code: read.code };
  if (read.kind === 'none') return { ok: false, code: 'no_row' };
  const row = read.row;
  if (row.sub !== sub) return { ok: false, code: 'no_row' };
  if (row.revoked_at !== null && row.revoked_at !== undefined && row.revoked_at !== '') return { ok: false, code: 'revoked' };
  const exp = typeof row.expires_at === 'string' ? Date.parse(row.expires_at) : NaN;
  if (!Number.isFinite(exp) || exp <= Date.now()) return { ok: false, code: 'expired' };
  const empNo = typeof row.emp_no === 'string' ? row.emp_no.trim() : '';
  if (!empNo) return { ok: false, code: 'no_emp' };
  return { ok: true, empNo };
}

/** 로그아웃 — 그 줄 revoked_at·revoked_reason 'logout'(이미 끊긴 줄은 안 건드림). 실패해도 throw 안 함 */
export async function revokeSession(sid: string): Promise<StoreOutcome> {
  if (!isSupabaseConfigured()) {
    console.warn('[auth] session_revoke code=no_config');
    return 'no_config';
  }
  try {
    const { error } = await createAdminClient()
      .from(AUTH_SESSIONS_TABLE)
      .update({ revoked_at: new Date().toISOString(), revoked_reason: 'logout' })
      .eq('id', sid)
      .is('revoked_at', null);
    if (error) {
      const outcome: StoreOutcome = isMissingTable(error) ? 'no_table' : 'error';
      console.warn(`[auth] session_revoke code=${outcome === 'no_table' ? 'no_table' : error.code || 'error'}`);
      return outcome;
    }
    return 'ok';
  } catch {
    console.warn('[auth] session_revoke code=exception');
    return 'error';
  }
}
