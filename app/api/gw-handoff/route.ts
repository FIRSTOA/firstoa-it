import { NextResponse, type NextRequest } from 'next/server';
import { frameNoticeHtml, gwNonceCookie } from '@/lib/auth/rules';
import { getSessionUser } from '@/lib/auth/session';
import { readEmbedIdentity } from '@/lib/auth/sessionStore';
import { issueEmbedToken, isEmbedSecretConfigured } from '@/lib/worklog/handoff';
import { EMBED_TOKEN_TTL_SEC, WORKLOG_EMBED_ENABLED } from '@/lib/worklog/config';
import { safeGwNext } from '@/lib/worklog/rules';

/**
 * GET /api/gw-handoff?next=/gw/… — 업무일지(그룹웨어 화면) 자동 로그인 확인증 창구(설계 docs/tasks/2026-12-15-it-worklog-embed.md WL4·WL5).
 * 우리 주소 /gw 아래로 넘겨 붙인 IT용 그룹웨어 배포가, 그룹웨어 세션이 없을 때 iframe 을 **이 주소로 고정해** 보냄(이름 못 바꿈).
 * 로그인한 본인 사번으로 2분짜리 확인증 + gw_nonce 쿠키 → 303 /gw/sso/consume?token=…&next=… → 그룹웨어가 세션을 만듦.
 *
 * 순서(WL4): ① 스위치·열쇠 ② Sec-Fetch-Site ③ 진짜 로그인 사람 ④ 기록 표의 사번 ⑤ next 검사 ⑥⑦ 확인증 ⑧ 쿠키 + 303.
 * - **CLAUDE.md "새 API 라우트 첫 줄 requireApiUser" 규칙의 예외**: requireApiUser/requireUser 는 AUTH_MODE 'test'·'off' 에서
 *   사람 없음(null)을 통과시킴 → 여기서 쓰면 시험 모드에서 아무나 확인증을 받을 수 있음. 그래서 getSessionUser() 로
 *   **AUTH_MODE 와 상관없이** 서명 쿠키가 맞는 진짜 사람일 때만 줌. 문지기 공개 목록(lib/auth/rules.ts isPublicRequest)에 넣은 것도
 *   로그인 안 된 사람에게 401 JSON 대신 iframe 안 안내 글을 보여 주려는 것 — 보호는 이 라우트가 스스로 함.
 * - 실패는 iframe 안에 뜨는 짧은 HTML(고정 글자 + code 만 — 이름·사번 등 사람 값 없음).
 * - 응답 머리: no-store · no-referrer · X-Frame-Options SAMEORIGIN(우리 화면 iframe 안에서만 보이게 — AUTH_RESPONSE_HEADERS 의 DENY 를 쓰면 안내 글이 빈 칸).
 * - 로그 = '[worklog] handoff code=… ms=…' 만(사번·이름·확인증·nonce·쿠키 금지).
 * - DB 쓰기 0(기록 표 한 줄 읽기만), 그룹웨어 쿠키 값은 안 읽음.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function withHeaders(res: NextResponse): NextResponse {
  res.headers.set('Cache-Control', 'no-store');
  res.headers.set('Referrer-Policy', 'no-referrer');
  res.headers.set('X-Frame-Options', 'SAMEORIGIN');
  return res;
}

function notice(status: number, code: string, t0: number, text: string, loginLabel?: string): NextResponse {
  console.warn(`[worklog] handoff code=${code} ms=${Date.now() - t0}`);
  const res = new NextResponse(frameNoticeHtml(text, loginLabel), {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
  return withHeaders(res);
}

const TEXT_OFF = '업무일지 연결을 준비 중이에요.';
const TEXT_CROSS_SITE = 'IT 웹앱 화면 안에서만 열 수 있어요.';
const TEXT_LOGIN = 'IT 웹앱에 로그인해 주세요.';
const TEXT_RELOGIN = '위 오른쪽 ⏻ 로 로그아웃한 뒤 다시 로그인해 주세요.';
const TEXT_NO_EMP = '그룹웨어 계정에 사번이 연결돼 있지 않아요. 그룹웨어 관리자에게 알려 주세요.';
const textRetry = (code: string) => `잠시 뒤 다시 해 주세요(코드 ${code}).`;

export async function GET(req: NextRequest): Promise<NextResponse> {
  const t0 = Date.now();
  // HEAD 등(Next 가 GET 처리기로 대신 부를 수 있음)은 확인증·쿠키를 만들지 않음
  if (req.method !== 'GET') {
    return withHeaders(new NextResponse(null, { status: 405, headers: { Allow: 'GET' } }));
  }

  // ① 스위치 · 열쇠
  if (!WORKLOG_EMBED_ENABLED) return notice(503, 'off', t0, TEXT_OFF);
  if (!isEmbedSecretConfigured()) return notice(503, 'no_key', t0, TEXT_OFF);

  // ② 다른 사이트에서 끌어온 요청 거절(머리가 없는 옛 브라우저는 통과 — ③ 이 막음)
  const site = req.headers.get('sec-fetch-site');
  if (site !== null) {
    const s = site.trim().toLowerCase();
    if (s !== 'same-origin' && s !== 'none') return notice(403, 'cross_site', t0, TEXT_CROSS_SITE);
  }

  // ③ 진짜 로그인 사람만 — AUTH_MODE 와 상관없이(위 머리 주석: requireApiUser 를 쓰지 않는 이유)
  const user = await getSessionUser();
  if (!user) return notice(401, 'login', t0, TEXT_LOGIN, '로그인');

  // ④ 기록 표의 그 sid 줄 → 사번(없으면 0.5초 뒤 한 번 더 — sessionStore 안에서)
  const id = await readEmbedIdentity(user.sid, user.sub);
  if (!id.ok) {
    switch (id.code) {
      case 'no_row':
      case 'revoked':
      case 'expired':
        return notice(403, id.code, t0, TEXT_RELOGIN);
      case 'no_emp':
        return notice(403, 'no_emp', t0, TEXT_NO_EMP);
      default:
        return notice(503, id.code, t0, textRetry(id.code));
    }
  }

  // ⑤ 돌아갈 곳 — /gw 안쪽만(아니면 /gw/)
  const next = safeGwNext(req.nextUrl.searchParams.get('next'));

  // ⑥⑦ 확인증(본인 사번만 — v 없음)
  const ticket = await issueEmbedToken(id.empNo);
  if (!ticket) return notice(503, 'token', t0, textRetry('token'));

  // ⑧ gw_nonce 쿠키 + 303(상대 주소 — 우리 출처의 /gw/sso/consume 로, 넘겨 붙임을 거쳐 그룹웨어가 받음)
  const location = `/gw/sso/consume?token=${encodeURIComponent(ticket.token)}&next=${encodeURIComponent(next)}`;
  const res = withHeaders(new NextResponse(null, { status: 303, headers: { Location: location } }));
  res.cookies.set(gwNonceCookie(ticket.nonce, EMBED_TOKEN_TTL_SEC));
  console.info(`[worklog] handoff code=ok ms=${Date.now() - t0}`);
  return res;
}
