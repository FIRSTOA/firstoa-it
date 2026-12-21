/**
 * 로그인 규칙 — **import 없는 순수 함수**(문지기 edge · 서버 · 'use client' 화면이 같이 씀).
 * 설계 docs/tasks/2026-12-11-groupware-login.md — §4 예외 표(isPublicRequest) · G7·G8(gateDecision) · G18(safeNext) · §6-2(loginMessage) · G14(canEnter).
 * 2026-12-21 부터 입구는 **WORK(ERP) 로그인 방식**(사번·이름·비밀번호 → POST /auth/work → WORK 로그인 주소에 확인 — lib/auth/work.ts).
 * 예전 그룹웨어로 보냈다 돌려받는 길(/auth/callback)은 없앰 — /auth/login GET 은 /login 으로 돌려보내기만.
 *
 * **새 공개 주소를 만들면 isPublicRequest 와 설계 §4 표·§15 시험 줄을 같이 고칠 것.** 기본은 전부 로그인 필요(빠뜨리면 막히는 쪽으로 틀림).
 * 주소는 정확히 같거나 '접두/' 로 시작할 때만 — 대소문자·%인코딩이 다르면 잠금 쪽(G6).
 */

// ───────── 쿠키 이름(G10) ─────────

/** 화면 표시용 쿠키(이름·부서·끝나는 시각) — JS 가 읽음. **권한 판단에 절대 쓰지 말 것** */
export const WHO_COOKIE = 'it_who';
/** 세션 쿠키 — httpOnly·Secure·SameSite=Lax·Path=/ (Strict 로 바꾸지 말 것: 그룹웨어·카톡에서 오는 이동에 안 붙음) */
export const SESSION_COOKIE = '__Host-it_session';
/** 로그인 시작 ~ 콜백 사이 state + 돌아갈 주소 — httpOnly·Secure·Lax·Path=/auth·10분, 콜백에서 바로 지움 */
export const STATE_COOKIE = '__Secure-it_sso_state';
export const STATE_COOKIE_PATH = '/auth';

/** res.cookies.set(…) 에 그대로 넣는 모양(Next ResponseCookie 와 맞음) */
export type AuthCookie = {
  name: string;
  value: string;
  maxAge: number;
  path: string;
  secure: true;
  httpOnly: boolean;
  sameSite: 'lax';
};

/** 세션 쿠키(__Host- — Secure·Path=/·Domain 없음이어야 브라우저가 받음). maxAge 0 = 지우기 */
export function sessionCookie(value: string, maxAgeSec: number): AuthCookie {
  return { name: SESSION_COOKIE, value, maxAge: maxAgeSec, path: '/', secure: true, httpOnly: true, sameSite: 'lax' };
}

/** 화면 표시용 it_who(JS 가 읽음 — httpOnly 아님). maxAge 0 = 지우기 */
export function whoCookie(value: string, maxAgeSec: number): AuthCookie {
  return { name: WHO_COOKIE, value, maxAge: maxAgeSec, path: '/', secure: true, httpOnly: false, sameSite: 'lax' };
}

/** state 쿠키(Path=/auth — /auth/login 이 만들고 /auth/callback 만 받음). maxAge 0 = 지우기 */
export function stateCookie(value: string, maxAgeSec: number): AuthCookie {
  return { name: STATE_COOKIE, value, maxAge: maxAgeSec, path: STATE_COOKIE_PATH, secure: true, httpOnly: true, sameSite: 'lax' };
}

/** /login·/auth/* 응답 머리(G23) — 토큰이 주소창에 잠깐 실려 오므로 Referer 로 새지 않게 */
export const AUTH_RESPONSE_HEADERS: Readonly<Record<string, string>> = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};

// ───────── 업무일지(/gw — 그룹웨어 화면 끼워 넣기) 쿠키 · 안내 글(설계 docs/tasks/2026-12-15-it-worklog-embed.md WL6·WL7) ─────────

/** 확인증 한 번짜리 표시 — 그룹웨어 /gw/sso/consume 이 **이 이름·경로를 고정으로** 읽고 지움(바꾸지 말 것). 우리 /api/gw-handoff 만 만듦 */
export const GW_NONCE_COOKIE = 'gw_nonce';
export const GW_NONCE_PATH = '/gw/sso';

/**
 * 그룹웨어가 우리 주소에 만드는 쿠키(이름·경로는 그룹웨어가 정함) — **목록은 여기 한 곳**.
 * ⏻ 로그아웃 · 새 로그인(콜백 성공) · 'on' 문지기가 막을 때 지움(공용 PC 에서 앞사람 업무일지가 남지 않게 — works 도 같음).
 * 우리 서버 코드는 이 쿠키 **값을 읽지도 로그에 남기지도 않음**(Path=/ 라 우리 요청에도 실려 옴).
 * 우리 새 쿠키 이름에 `worklog_`·`gw_`·`active_space` 를 쓰지 말 것(겹치면 서로 지움).
 */
export const GW_COOKIES: readonly { name: string; path: string }[] = [
  { name: 'worklog_session', path: '/' },
  { name: 'worklog_view_as', path: '/' },
  { name: 'active_space', path: '/' },
  { name: GW_NONCE_COOKIE, path: GW_NONCE_PATH },
];

/** 그룹웨어 쿠키 지우기 모양(이름·경로가 그룹웨어가 만든 것과 같아야 지워짐) — res.cookies.set(…) 에 하나씩 */
export function gwCookieClears(): AuthCookie[] {
  return GW_COOKIES.map((c) => ({ name: c.name, value: '', maxAge: 0, path: c.path, secure: true, httpOnly: true, sameSite: 'lax' }));
}

/** gw_nonce 쿠키(httpOnly·Secure·Lax·Path=/gw/sso) — 값 = 확인증 안 n 과 같은 16바이트 hex */
export function gwNonceCookie(value: string, maxAgeSec: number): AuthCookie {
  return { name: GW_NONCE_COOKIE, value, maxAge: maxAgeSec, path: GW_NONCE_PATH, secure: true, httpOnly: true, sameSite: 'lax' };
}

/**
 * /gw 아래(그룹웨어 업무일지 화면이 우리 주소로 넘어오는 자리)인지 — '/gw' 또는 '/gw/…'.
 * 대소문자는 안 가림(Next rewrites 가 대소문자를 안 가려 '/GW/x' 도 그룹웨어로 넘어감 — 이 판단은 막는 응답 모양만 바꿈, 잠금 여부는 그대로).
 */
export function isEmbedPath(path: string): boolean {
  const p = path.toLowerCase();
  return p === '/gw' || p.startsWith('/gw/');
}

/** iframe 안 안내 글에서 맨 위 창으로 로그인하러 가는 주소(로그인 뒤 우리 업무일지 화면으로 — WL5·WL6) */
export const EMBED_LOGIN_HREF = '/login?next=/worklog';

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * iframe(업무일지) 안에 뜨는 짧은 안내 HTML — 문지기 401 · /api/gw-handoff 실패 공용.
 * text 는 **고정 글자·code 만**(이름·사번 등 사람 값 금지). loginLabel 을 주면 맨 위 창(target=_top)으로 /login?next=/worklog 링크
 * (iframe 안 /login 은 X-Frame-Options DENY 라 빈 칸 — 그래서 맨 위 창).
 */
export function frameNoticeHtml(text: string, loginLabel?: string): string {
  const link = loginLabel
    ? `<p style="margin:14px 0 0"><a href="${EMBED_LOGIN_HREF}" target="_top" style="display:inline-block;padding:8px 16px;border-radius:8px;background:#4f46e5;color:#fff;text-decoration:none;font-size:14px;font-weight:600">${escapeHtml(loginLabel)}</a></p>`
    : '';
  return (
    '<!doctype html><html lang="ko"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">' +
    '<title>업무일지</title></head>' +
    '<body style="margin:0;padding:24px 20px;background:#fff;color:#0f172a;font-family:system-ui,-apple-system,\'Segoe UI\',\'Malgun Gothic\',sans-serif">' +
    `<p style="margin:0;font-size:15px;line-height:1.6">${escapeHtml(text)}</p>${link}</body></html>`
  );
}

// ───────── 로그인 끊김 글(G8) ─────────

export const LOGIN_REQUIRED_CODE = 'login_required';
const LOGIN_REQUIRED_HEAD = '로그인이 끊겼어요';
/** API 401 JSON 의 error · 서버 액션 401 text/plain 본문 · requireUser 가 던지는 글 — 한 곳 */
export const LOGIN_REQUIRED_TEXT = `${LOGIN_REQUIRED_HEAD} — 화면을 새로 고쳐 다시 로그인해 주세요`;

/** 오류 글이 "로그인이 끊겼어요" 글인지(서버 액션 401 → Next 가 그 글로 Error 를 냄) */
export function isLoginRequiredMessage(message: unknown): boolean {
  return typeof message === 'string' && message.startsWith(LOGIN_REQUIRED_HEAD);
}

// ───────── 돌아갈 주소(G18) ─────────

export const DEFAULT_NEXT = '/home';
/** 돌아갈 주소가 /gw…(그룹웨어 업무일지 자리)면 대신 갈 우리 업무일지 화면 */
const WORKLOG_NEXT = '/worklog';
const NEXT_MAX = 512;
const NEXT_BASE = 'https://next.invalid';

/** /login·/auth 아래 — 로그인이 끝나고 돌아갈 곳이 될 수 없는 주소 */
function isAuthPath(path: string): boolean {
  return path === '/login' || path.startsWith('/login/') || path === '/auth' || path.startsWith('/auth/');
}

/**
 * 로그인 뒤 돌아갈 주소 — **우리 경로만**(G18). 아니면 '/home'.
 * `/` 로 시작 · `//`·`\`·제어문자 없음 · 512자까지 · /login·/auth/ 아님 · `new URL` 로 풀어 출처가 같을 때 경로+?뒤만(# 버림, `_rsc` 뺌).
 */
export function safeNext(next: unknown): string {
  if (typeof next !== 'string') return DEFAULT_NEXT;
  if (next.length === 0 || next.length > NEXT_MAX) return DEFAULT_NEXT;
  if (next[0] !== '/' || next.startsWith('//')) return DEFAULT_NEXT;
  if (next.includes('\\')) return DEFAULT_NEXT;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(next)) return DEFAULT_NEXT;
  let u: URL;
  try {
    u = new URL(next, NEXT_BASE);
  } catch {
    return DEFAULT_NEXT;
  }
  if (u.origin !== NEXT_BASE) return DEFAULT_NEXT;
  if (isAuthPath(u.pathname)) return DEFAULT_NEXT;
  // 그룹웨어 업무일지 자리(/gw…) — 로그인 뒤 우리 틀 없이 그룹웨어 맨 화면이 뜨지 않게 우리 업무일지 화면으로(WL6)
  if (isEmbedPath(u.pathname)) return WORKLOG_NEXT;
  if (u.searchParams.has('_rsc')) u.searchParams.delete('_rsc');
  const out = u.pathname + u.search;
  if (out.length > NEXT_MAX || !out.startsWith('/') || out.startsWith('//')) return DEFAULT_NEXT;
  return out;
}

// ───────── 로그인 화면 안내 글(§6-2) ─────────

export type LoginMessage = { text: string; tone: 'info' | 'warn' | 'bad' };

/** code → 글(§6-2 표 글자 그대로). 모르는 code 는 null(상자 없음). 'ended'(why)·'bye' 도 이 함수로 */
export function loginMessage(code: string | null | undefined): LoginMessage | null {
  switch (code) {
    case 'state':
      return { text: '로그인 시간이 지났거나 다른 창에서 시작했어요. 다시 눌러 주세요.', tone: 'warn' };
    case 'expired':
      return { text: '그룹웨어 확인 시간이 지났어요(5분). 다시 눌러 주세요.', tone: 'warn' };
    case 'gw_down':
      return { text: '그룹웨어가 응답하지 않아요. 잠시 뒤 다시 해 주세요.', tone: 'bad' };
    case 'gw_shape':
      return { text: '그룹웨어 응답이 예상과 달라요. IT 담당에게 알려 주세요(코드 gw_shape).', tone: 'bad' };
    case 'must_change':
      return { text: '임시 비밀번호예요. WORK 로그인 화면에서 새 비밀번호를 정한 뒤 다시 로그인해 주세요.', tone: 'warn' };
    case 'input':
      return { text: '사번·이름·비밀번호를 모두 넣어 주세요.', tone: 'warn' };
    case 'bad':
      return { text: '사번·이름·비밀번호가 맞지 않아요. WORK 에 로그인할 때와 같은 값으로 넣어 주세요.', tone: 'bad' };
    case 'no_erp':
      return { text: 'WORK 「ERP 접속」 권한이 없어 들어올 수 없어요. 필요하면 경영지원에 권한을 부탁해 주세요.', tone: 'bad' };
    case 'locked':
      return { text: '비밀번호를 여러 번 틀려 WORK 가 15분 동안 막았어요. 잠시 뒤 다시 해 주세요.', tone: 'warn' };
    case 'too_many':
      return { text: '여러 번 틀려 10분 동안 막았어요. 잠시 뒤 다시 해 주세요.', tone: 'warn' };
    case 'work_down':
      return { text: 'WORK 로그인 서버가 응답하지 않아요. 잠시 뒤 다시 해 주세요.', tone: 'bad' };
    case 'work_shape':
      return { text: 'WORK 응답이 예상과 달라요. IT 담당에게 알려 주세요(코드 work_shape).', tone: 'bad' };
    case 'origin':
      return { text: '이 화면에서만 로그인할 수 있어요. 새로 고친 뒤 다시 해 주세요.', tone: 'warn' };
    case 'not_allowed':
      return { text: '이 앱은 IT팀이 쓰는 앱이에요. 필요하면 IT팀에 말해 주세요.', tone: 'bad' };
    case 'config':
      return { text: '로그인 설정이 아직 안 됐어요. 관리자에게 알려 주세요.', tone: 'bad' };
    case 'ended':
      return { text: '로그인 기간이 끝났어요. 다시 로그인해 주세요.', tone: 'info' };
    case 'bye':
      return { text: '로그아웃했어요.', tone: 'info' };
    default:
      return null;
  }
}

// ───────── 화면 표시용 쿠키 it_who ─────────

export type WhoCookie = { name: string; department: string; exp: number };

/** it_who 에 넣을 글(JSON — 쿠키에 실을 때 encodeURIComponent 는 Next 가 함). exp = 끝나는 시각 ms */
export function whoCookieValue(who: WhoCookie): string {
  return JSON.stringify({ name: who.name.slice(0, 50), department: who.department.slice(0, 50), exp: who.exp });
}

/**
 * it_who 값 해석 — **화면 표시만**(권한 판단에 쓰지 않음 — 누구나 바꿀 수 있는 쿠키). exp = 끝나는 시각(ms, Date.now() 와 같은 단위).
 * 이미 풀린 JSON 이든 %인코딩된 글이든 받음. 꼴이 틀리거나 이름이 비면 null. now 를 주면 지난 것도 null.
 */
export function parseWhoCookie(raw: string | undefined, now?: number): WhoCookie | null {
  if (typeof raw !== 'string' || raw === '' || raw.length > 2048) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    try {
      v = JSON.parse(decodeURIComponent(raw));
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const name = typeof o.name === 'string' ? o.name.trim().slice(0, 50) : '';
  const department = typeof o.department === 'string' ? o.department.trim().slice(0, 50) : '';
  const exp = typeof o.exp === 'number' && Number.isFinite(o.exp) ? o.exp : NaN;
  if (!name || !Number.isFinite(exp)) return null;
  if (typeof now === 'number' && exp <= now) return null;
  return { name, department, exp };
}

// ───────── 들어올 수 있는 사람(G14) ─────────

export type EntryPolicy = { entry: 'all' | 'departments'; departments: readonly string[] };

/** 'all' = 그룹웨어 직원 누구나 / 'departments' = 부서 글자가 정확히 같을 때 + role ADMIN 은 늘(그룹웨어 규칙) */
export function canEnter(user: { role: string; department: string }, policy: EntryPolicy): boolean {
  if (policy.entry === 'all') return true;
  if (user.role === 'ADMIN') return true;
  return policy.departments.includes(user.department);
}

/** 그룹웨어 role → 세 값. 밖이면 'STAFF'(가장 좁게) + unknown(로그 code role_unknown) */
export function normalizeRole(raw: unknown): { role: 'ADMIN' | 'MANAGER' | 'STAFF'; unknown: boolean } {
  if (raw === 'ADMIN' || raw === 'MANAGER' || raw === 'STAFF') return { role: raw, unknown: false };
  return { role: 'STAFF', unknown: true };
}

// ───────── 로컬 개발(G5) ─────────

/** Host 머리가 localhost·127.0.0.1(포트 있어도) 인지. NODE_ENV==='development' 와 **같이** 볼 것(부르는 쪽) */
export function isLocalDevHost(host: string | null | undefined): boolean {
  if (typeof host !== 'string') return false;
  const h = host.trim().toLowerCase().replace(/:\d{1,5}$/, '');
  return h === 'localhost' || h === '127.0.0.1';
}

// ───────── 문지기 판단(G3·G6·G7·G8·G26) ─────────

function under(path: string, base: string): boolean {
  return path === base || path.startsWith(base + '/');
}

/**
 * 로그인 없이 되는 요청인지(설계 §4 표). Next-Action 머리는 여기 오기 전에 걸러짐(G7).
 * 정적 파일(/_next/static·/_next/image·/icons/·/vendor/·/confirm/·/favicon.ico·/manifest.webmanifest)은 middleware matcher 에서 빠져 여기까지 안 옴.
 */
export function isPublicRequest(method: string, path: string): boolean {
  const m = method.toUpperCase();
  const read = m === 'GET' || m === 'HEAD';
  if (under(path, '/api/export')) return true; // 영업웹 서버 — 자체 키(x-export-key), 모든 방법
  if (under(path, '/api/cron')) return m === 'GET'; // Vercel cron — 자체 CRON_SECRET 확인(새 cron 라우트는 스스로 확인할 것)
  if (path === '/api/health') return m === 'GET'; // 공개 상태 창구(G21)
  // 업무일지 확인증 창구(그룹웨어가 이 주소를 고정으로 부름) — 문지기는 통과, **라우트가 스스로 진짜 사람 확인**(시험 모드에서도 — WL4·WL6).
  // 로그인 안 된 사람에게 401 JSON 대신 iframe 안 안내 글을 보여 주려고 여기 둠. 정확히 이 주소·GET 만
  if (path === '/api/gw-handoff') return m === 'GET';
  if (path === '/auth/login') return m === 'GET'; // 예전 링크 — /login 으로 돌려보내기만
  if (path === '/auth/work') return m === 'POST'; // 로그인 단추(사번·이름·비밀번호 → WORK 에 확인). 라우트가 같은 사이트·틀림 제한을 스스로 봄
  if (path === '/auth/logout') return m === 'POST'; // 만료된 사람도 누를 수 있게(쿠키 지우기만, 같은 사이트 요청만)
  if (!read) return false; // 공개 화면은 GET·HEAD 만(POST = 서버 액션 길 — G7, 폼 제출형 액션도)
  return path === '/login' || under(path, '/album') || under(path, '/checklist') || under(path, '/manual');
}

export type GateKind = 'page' | 'api' | 'action';

/** 요청 종류 — Next-Action 머리면 서버 액션(주소 상관없이), /api/ 면 API(그룹웨어 /gw/api/ 도 — 막을 때 401 JSON), 그 밖 화면·RSC */
export function requestKind(path: string, hasNextAction: boolean): GateKind {
  if (hasNextAction) return 'action';
  if (under(path, '/api')) return 'api';
  if (isEmbedPath(path) && under(path.toLowerCase(), '/gw/api')) return 'api';
  return 'page';
}

export type GateInput = {
  mode: 'off' | 'test' | 'on';
  method: string;
  /** 요청 경로 원문(nextUrl.pathname — 대소문자·%인코딩 그대로) */
  path: string;
  hasNextAction: boolean;
  /** NODE_ENV==='development' 이고 Host 가 localhost·127.0.0.1 */
  devLocal: boolean;
  /** valid = 서명·기간 맞음 / ended = 서명은 맞는데 기간 끝남·모두 다시 로그인 전 / none = 없음·틀림 */
  session: 'valid' | 'none' | 'ended';
  /** 세션 비밀이 있음(없으면 배포에선 잠금 쪽 + err=config) */
  configured: boolean;
};

export type GateResult =
  /** 통과 — tag 는 응답 머리 x-it-auth 값('off' 는 머리 안 붙임) */
  | { act: 'next'; tag: 'off' | 'pass' | 'public' | 'would-block' }
  /** 'on' 에서 막음(G8) */
  | { act: 'block'; kind: GateKind; why: 'login' | 'ended' | 'config' }
  /** 로그인돼 있는데 /login 에 옴(G26) → next·/home 으로 */
  | { act: 'leave-login' };

/**
 * 문지기 판단 한 곳(G3). 문지기는 이 결과대로만 응답함.
 * - 'off' → 통과. 'test' → 막을 자리에서도 통과(tag 'would-block'). 'on' → 막음.
 * - Next-Action 머리는 주소와 상관없이 로그인 필요(G7). 공개 화면은 GET·HEAD 만.
 * - 로컬 개발(devLocal)은 통과(G5). 비밀 없음(configured=false)은 잠금 쪽.
 */
export function gateDecision(input: GateInput): GateResult {
  if (input.mode === 'off') return { act: 'next', tag: 'off' };
  const method = input.method.toUpperCase();
  const kind = requestKind(input.path, input.hasNextAction);
  if (!input.hasNextAction && isPublicRequest(method, input.path)) {
    if (input.path === '/login' && input.session === 'valid' && (method === 'GET' || method === 'HEAD')) return { act: 'leave-login' };
    return { act: 'next', tag: 'public' };
  }
  if (input.devLocal) return { act: 'next', tag: 'pass' };
  if (input.configured && input.session === 'valid') return { act: 'next', tag: 'pass' };
  if (input.mode !== 'on') return { act: 'next', tag: 'would-block' };
  const why = !input.configured ? 'config' : input.session === 'ended' ? 'ended' : 'login';
  return { act: 'block', kind, why };
}

/**
 * 화면을 막을 때 갈 주소(G8) — '/login?next=<경로+?뒤>'(+ why=ended / err=config). next 는 safeNext 를 거친 것만, '/home' 이면 뺌.
 * pathAndSearch 에 `_rsc` 가 있어도 safeNext 가 뺌.
 */
export function loginRedirectTarget(pathAndSearch: string, why: 'login' | 'ended' | 'config'): string {
  const q = new URLSearchParams();
  if (why === 'config') q.set('err', 'config');
  const n = safeNext(pathAndSearch);
  if (n !== DEFAULT_NEXT) q.set('next', n);
  if (why === 'ended') q.set('why', 'ended');
  const s = q.toString();
  return s ? `/login?${s}` : '/login';
}

/** 화면 막기 응답 상태 — GET·HEAD 는 307(G8), 그 밖(폼 POST 등)은 303(307 이면 POST 가 /login 으로 되풀이돼 왕복) */
export function pageBlockStatus(method: string): 303 | 307 {
  const m = method.toUpperCase();
  return m === 'GET' || m === 'HEAD' ? 307 : 303;
}
