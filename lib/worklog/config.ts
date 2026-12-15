/**
 * IT 업무일지 ②(우리 화면 안에 그룹웨어 업무일지 띄우기) 스위치·숫자 — import 없는 순수 상수(화면·서버·문지기 공용).
 * 설계 docs/tasks/2026-12-15-it-worklog-embed.md WL1~WL13. 사용자 2026-12-15 "탭으로 열리는거 말고 화면에서 보여주는 형식".
 *
 * WORKLOG_EMBED_ENABLED
 *  - false(지금): 왼쪽 메뉴·홈 단추는 ①처럼 works 업무일지를 새 창으로. /worklog 는 "준비 중", /api/gw-handoff 는 503.
 *  - true: 메뉴·단추가 우리 화면 /worklog?p=… 로(그룹웨어 화면을 iframe 으로), /api/gw-handoff 가 확인증을 줌.
 *  켜는 커밋 = 그룹웨어 IT용 /gw 배포 주소를 받고 Vercel 에 GW_EMBED_URL·GW_EMBED_SECRET 이 들어간 뒤 + 사용자 승인 뒤.
 *  비상 끄기 = false 한 줄(열린 그룹웨어 세션은 최대 1시간 남음 — 완전히 끊으려면 GW_EMBED_URL 을 지우고 재배포).
 */
export const WORKLOG_EMBED_ENABLED = false;

/** 환경값 이름(값은 저장소·로그·화면에 쓰지 말 것) */
export const GW_EMBED_URL_ENV = 'GW_EMBED_URL'; // IT용 그룹웨어 /gw 배포 주소(https 출처만) — next.config.mjs 가 빌드 때 읽음
export const GW_EMBED_SECRET_ENV = 'GW_EMBED_SECRET'; // 확인증 열쇠(32자 이상) — lib/worklog/handoff.ts 한 곳만 읽음

/** 확인증 수명(초) — 그룹웨어는 5분 넘게 남은 것을 거절(works 도 2분). gw_nonce 쿠키 수명도 같은 값 */
export const EMBED_TOKEN_TTL_SEC = 120;
// 그룹웨어 쿠키 이름·경로(gw_nonce Path=/gw/sso · worklog_session·worklog_view_as·active_space Path=/)는
// lib/auth/rules.ts GW_COOKIES 한 곳(edge 문지기가 씀 — WL7). 여기에 사본을 두지 말 것.

/** next(그룹웨어가 handoff 에 넘기는 돌아갈 주소) 최대 길이 · 우리 화면 ?p= 최대 길이 */
export const GW_NEXT_MAX = 512;
export const WORKLOG_P_MAX = 300;
