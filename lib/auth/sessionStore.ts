import 'server-only';
import { AUTH_SESSIONS_TABLE, createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { ipHashOf } from './token';

/**
 * 로그인 기록 표 it_auth_sessions(SQL 42 — supabase/auth_schema.sql) 를 읽고 쓰는 **유일한 파일**(설계 G16·§7).
 * - ①단계 = 기록용(문지기·서버가 이 표를 읽지 않음). 표가 없거나(42P01/PGRST205) DB 가 실패해도 **로그인·로그아웃은 됨** —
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
