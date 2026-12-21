# 그룹웨어 로그인(SSO) — ①단계 "문 잠그기" 설계 (2026-12-11, 기획실 도면우)

> **2026-12-21 입구 바꿈(사용자 "다른웹앱과 똑같이 바꿔")** — 이 문서의 그룹웨어로 보냈다 돌려받는 입구(authorize → `/auth/callback`)는 쓰지 않음. 다른 회사 웹앱처럼 `/login` 에 사번·이름·비밀번호 → `POST /auth/work` → 서버가 WORK 로그인 주소에 한 번 확인(`lib/auth/work.ts`) → 같은 서명 쿠키. 쿠키·문지기·7일·⏻·기록 표·시험 모드 → "켜" 순서는 이 문서 그대로. 허용목록 등록이 필요 없음. 자세한 것은 CLAUDE.md 🔐 절 맨 위.

> **사용자 답** (2026-12-11 — 아래 결정 표 G1~G26 보다 우선)
> - Q1 누가 들어올 수 있나: **그룹웨어 직원 누구나**(추천안 — 기록은 남김, 권한 나누기는 ②)
> - Q2 로그인 유지 기간: **7일**(추천안 — 새벽 4시 한국에 끝남)
> - Q3 그룹웨어 주소를 둘 곳: **Vercel 환경값 `GROUPWARE_SSO_URL`**(공개 저장소 규칙 "내부 주소 금지"라 묻지 않고 추천안으로 정함 — 사용자에게 알림)
> - Q4 잠근 뒤 Claude 가 화면을 확인하는 방법: **점검용 크롬 창**(추천안)
> - 켜는 순서: **시험 모드로 먼저 배포 → 두 분이 PC·안드로이드·아이폰 앱에서 시험 → "켜" 한마디로 잠금**(추천안)
> - 그룹웨어 허용목록 콜백 주소는 대화로 전달(이 문서엔 안 적음). 그룹웨어 담당자 답(§12 ②~⑥)은 받으면 여기에.

사용자 요청(2026-12-11): "이제 우리 로그인 기능도 하자 · 아예 첫페이지가 로그인화면으로 가야해" — CLAUDE.md "로그인·인증·인프라는 '이제 할 때'까지 맨 뒤"의 그때가 됨.
그룹웨어 SSO 안내(사용자가 붙여 줌)의 규칙을 그대로 따름: 리다이렉트 방식, 우리는 비밀번호를 받지도 저장하지도 않음, 프로젝트별 비밀 키 없음,
state 쿠키 대조, userinfo 로 확인(토큰 5분), role ADMIN 은 막지 않음, mustChangePassword 면 그룹웨어로 안내, redirect_uri 는 https + 그룹웨어 허용목록.
**이 문서에는 그룹웨어 주소·우리 배포 주소를 적지 않음**(공개 저장소) — "그룹웨어", "배포 주소"로만.

---

## 1. 한 줄 목표 · 쓰는 사람 · 크기

- **목표**: 로그인 안 한 사람이 어떤 주소로 들어와도 첫 화면은 로그인 화면이고, [그룹웨어로 로그인] 한 번으로 들어오며, 주소만 아는 바깥 사람은 화면도 버튼(서버 액션·API)도 못 쓰게.
  카톡으로 보낸 사진 앨범·점검표·설명서 링크, 영업웹이 부르는 창구는 지금처럼 열려 있게.
- **쓰는 사람**: IT팀 PC(1920·1280) · 창고·현장 핸드폰(홈 화면 앱 — 아이폰·안드로이드) · (Q1 에 따라) 영업 등 다른 부서 직원.
- **크기**: 큰 일 — 새 문지기(middleware) + 새 주소 4개 + 화면 1 + 표 1 + 기존 API 14개·서버 액션 파일 21개에 한 줄씩. 팀 흐름대로(설계 승인 → db-schema·ui-designer 병렬 → developer 여러 명 → qa-checker → deploy-check).

---

## 2. 조사 결과 (지금 상태)

| # | 사실 | 근거 |
|---|---|---|
| F1 | **문지기(middleware) 없음** — 모든 화면·API·서버 액션이 주소만 알면 열림. 지금 막는 장치는 일부 액션의 "같은 사이트 요청 확인"(`lib/withdrawal/requestGuard.ts isSameSiteRequest`)뿐 | 저장소 맨 위에 middleware.ts 없음 |
| F2 | Next **15.5.23**(package-lock). 미들웨어 우회 취약점 CVE-2025-29927 은 15.2.3 에서 고쳐짐 → 해당 없음. 15.5 는 Node 미들웨어도 정식이지만 edge 로 충분(G3) | `node_modules/next/package.json`, `package-lock.json` |
| F3 | 서버 액션 = **39파일 270개**. 서버 액션은 "지금 화면 주소로 POST + `Next-Action` 헤더" → 미들웨어를 거침. 단 **액션 번호만 알면 아무 화면 주소로나 POST 해도 실행됨**(Next 가 그 액션을 가진 화면으로 넘겨 줌 — `action-handler.js createForwardedActionResponse`). 게다가 공개해야 할 `/album` 화면이 `'use server'` 파일(`app/shipment-prep/reportActions.ts` 의 `getAlbum`)을 직접 import → `/album` 을 통째로 열면 그 주소로 카톡 보내기 같은 액션을 부를 수 있음 → **G7** | `app/album/page.tsx:2`, Next 소스 |
| F4 | API 라우트 18개. 밖에서 부르는 것 = `/api/export/*` 3개(영업웹 서버, 자체 키) + `/api/cron/naver-calendar-sync`(Vercel cron — `CRON_SECRET` 이 있으면 확인, **없으면 지금도 누구나** 부를 수 있음). 나머지 **14개는 우리 화면만 부름**(같은 출처 fetch — 쿠키 자동). 서버가 우리 API 를 HTTP 로 다시 부르는 곳 없음(홈 `after()` 는 함수 직접) | `app/api/**/route.ts`, grep `fetch('/api` |
| F5 | 로그인 없이 열려야 하는 화면: `/album`(카톡 사진 모아보기 — 출고·반출·입고·ITAS), `/checklist`(공개 점검표·인쇄 새 탭), `/manual/*`(카톡으로 보내는 설명서 링크 — 본문은 이미 공개 저장소 `lib/manual/docs`) | CLAUDE.md, `components/manual/ManualDocActions.tsx` |
| F6 | 로그인 없이 받아야 하는 파일: `/manifest.webmanifest`(**크롬은 manifest 를 쿠키 없이 받음** — 막히면 홈 화면 앱 설치가 깨짐), `/icons/*`, `/confirm/rabbit.png`(확인서 출력 iframe 은 `sandbox` 라 출처가 없음 → 쿠키가 안 붙음), `/vendor/html-to-image-1.11.13.min.js`(반출 확인서 그림), `/_next/static`·`/_next/image`, `/favicon.ico` | `public/`, `lib/withdrawal/confirmImage.ts`, `lib/salesConfirms/salesForm/itFill.ts` |
| F7 | ⏻ 자리 = `components/Shell.tsx` 위 오른쪽 `.logout-btn`(지금은 눌러도 아무 일 없음). Shell 은 클라이언트 컴포넌트, 화면마다 Shell 로 감쌈. `/manual` 은 빌드 때 미리 만드는 정적 화면 → 서버에서 이름을 내려 주기 어려움 → G13 | `components/Shell.tsx:207` |
| F8 | 선례 — 계약 잠금 쿠키 `it_ct_unlock`(httpOnly·strict·HMAC, 비밀은 DB `it_contract_settings` 'cookie_secret' + `node:crypto` HKDF). 계약 화면에서만 확인하니 DB 를 읽어도 됨. **문지기는 모든 요청마다 돌아서** 같은 방식이면 모든 화면이 DB 한 번을 기다림 → G9 | `lib/contracts/crypto.ts`, `secrets.ts loadAuth` |
| F9 | 화면마다 "적는 사람 이름"을 브라우저에 기억(localStorage): 확인서·ITAS 처리자·실재고 시작한 사람·청구 지정한 사람·계약·피드백·오버홀 작업자 등 → **②에서** 로그인 이름으로 | `SALES_CONFIRM_ACTOR_KEY`, `firstoa-it.itas-actor` 등 |
| F10 | 우리 검사가 배포 사이트를 **로그인 없이** 읽음: deploy-check 7·8(`/home` 200 + 새 문구 grep, `/` 의 manifest 위치), ops-monitor 1·2·3·5(`/home` HTML 의 운영 칸), debugger 1, CLAUDE.md "배포 화면을 Playwright 로", 영업 확인서 `diag`(배포 라우트에 POST) → §9 | `.claude/agents/*.md` |
| F11 | Vercel 시스템 환경값 `VERCEL_GIT_COMMIT_SHA` 를 이미 씀(홈 "배포 버전") → 공개 상태 창구로 배포 확인 가능(G21) | `lib/homeDashboard.ts loadSystemStatus` |
| F12 | 앨범 링크 앞부분은 `NEXT_PUBLIC_SITE_URL` → 요청 주소 순으로 정함(세 곳) → redirect_uri 도 같은 순서 + Vercel 운영 주소(G19) | `app/*/reportActions.ts siteOrigin` |
| F13 | 사진은 Supabase Storage 공개 주소, 확인서 글꼴은 jsdelivr → 문지기와 무관 | |
| F14 | SQL 순서표 마지막 = 40(커밋됨), **41 은 지금 다른 작업(ITAS 멈춘 이유)이 쓰는 중** → 이 작업 = **42**(pull 뒤 마지막 +1 다시 확인) | `supabase/README.md`(작업 중 사본) |
| F15 | 지금 다른 개발자가 `components/externalAs/*`·`lib/externalAs/*`·`app/external-as/*`·`lib/releases.ts`·`CLAUDE.md`·`lib/manual/docs/externalAs.ts`·`app/globals.css` 를 고치는 중 → 그 파일들은 그쪽 커밋 뒤에(§10 순서) | `git status` |

---

## 3. 결정 표 (추천 — 사용자 답이 오면 바뀜)

| # | 결정 | 이유 |
|---|---|---|
| **G1** | 그룹웨어 안내 흐름 그대로: ① [그룹웨어로 로그인] → `<그룹웨어>/sso/authorize?redirect_uri=<배포 주소>/auth/callback&state=<무작위>` ② 그룹웨어가 `…/auth/callback?token=&state=` 로 돌려보냄 → state 다르면 거부 ③ **서버가** `GET <그룹웨어>/sso/userinfo`(헤더 `Authorization: Bearer <token>`) ④ ok 면 **우리** 세션. token 은 userinfo 한 번에만 쓰고 저장·기록·화면 어디에도 안 남김. 비밀번호 칸은 우리 화면에 없음 | 안내 원문 |
| **G2** | 새 주소 4개: `/login`(화면) · `/auth/login`(GET — state 만들고 그룹웨어로) · `/auth/callback`(GET — 허용목록에 등록할 주소 = **배포 주소 + `/auth/callback`**) · `/auth/logout`(POST) | |
| **G3** | 문지기 = 저장소 맨 위 `middleware.ts`(edge). **기본은 전부 잠금, 예외만 엶**(§4 표). 판단은 순수 함수 `lib/auth/rules.ts gateDecision({method, path, hasNextAction, devLocal})` 한 곳 — 문지기는 그 결과대로만 응답. edge 라 `node:crypto`·supabase·server-only 를 import 하지 않음 | 예외를 빠뜨리면 막히는 쪽(안전한 쪽)으로 틀림 |
| **G4** | 스위치 `lib/auth/config.ts AUTH_MODE`: `'off'`(지금과 똑같음 — 문지기 바로 통과) / `'test'`(**아무것도 안 막고**, 응답 머리 `x-it-auth: pass\|public\|would-block` 만 붙임 — 실제 사이트에서 예외 목록을 시험) / `'on'`. 처음 커밋 = `'test'`, **`'on'` 커밋은 사용자 승인 뒤**. 비상 끄기 = `'off'` 한 줄 커밋(또는 Vercel 화면 "이전 배포로 되돌리기") | 잠근 첫날 영업웹·카톡 링크가 끊기는 사고를 미리 봄 |
| **G5** | 로컬: `NODE_ENV==='development'` **이고** 요청 주소가 `localhost`·`127.0.0.1` 이면 통과(로컬엔 세션 비밀이 없음 — qa 의 로컬 390 확인 유지). 배포(production)에서 비밀이 없으면 **잠금 쪽** — `/login` 에 "설정 없음" | Vercel 은 늘 production → 로컬 통과가 배포에 새지 않음 |
| **G6** | 예외 = §4 표만. 주소는 **정확히 같거나 `접두/` 로 시작**할 때만(대소문자·%인코딩이 다르면 잠금 쪽). 정적 파일은 matcher 에서 빼서 문지기가 아예 안 돎 | |
| **G7** | **`Next-Action` 헤더가 있는 요청은 주소와 상관없이 로그인 필요**(예외 주소 포함). 예외 화면(`/login`·`/album`·`/checklist`·`/manual`)은 GET·HEAD 만 | F3 — 액션 번호로 공개 주소를 통해 부르는 길을 막음 |
| **G8** | 막을 때 응답(전부 `Cache-Control: no-store`, 남은 `it_who` 쿠키는 지움): 화면·RSC 이동 = **307 `/login?next=<경로+?뒤, _rsc 뺌>`**(쿠키가 있었는데 만료면 `&why=ended`) / API = **401 JSON** `{ok:false, code:'login_required', error:'로그인이 끊겼어요 — 화면을 새로 고쳐 다시 로그인해 주세요'}`(지금 API 들의 `{ok,error}` 모양과 같음) / 서버 액션 = **401 `text/plain`** 같은 글(Next 클라이언트가 그 글로 오류를 냄 — 화면을 끌고 가지 않아 **적던 내용이 안 날아감**) | `server-action-reducer.js` — 400 이상 + text/plain 이면 그 글이 오류 메시지 |
| **G9** | 세션 = **서명 쿠키**(문지기는 DB 를 안 읽음). 서명 비밀 = **새 환경값 `IT_SESSION_SECRET`**(32자 이상 무작위, HKDF 로 용도별 열쇠: 세션 서명·IP 해시). 계약 잠금처럼 DB 에 두지 않는 이유: 문지기는 모든 요청마다 돌아 DB 를 읽으면 시트 화면까지 Supabase 를 기다리고, Supabase 가 흔들리면 아무 화면도 안 열림. Web Crypto(HMAC-SHA256 `crypto.subtle.verify`)로 edge·Node 같은 코드(`lib/auth/token.ts` — import 없는 순수) | |
| **G10** | 쿠키 셋: **`__Host-it_session`** = `v1.<내용 base64url>.<HMAC base64url>`, httpOnly·Secure·**SameSite=Lax**·Path=/·Max-Age=끝나는 시각까지. 내용 = sid·sub·username·name·department·position·role·iat·exp(이메일·사번은 안 넣음, 1KB 넘으면 거절). / **`it_who`** = 이름·부서·끝나는 시각(화면 표시용, JS 가 읽음 — **권한 판단에 절대 안 씀**). / **`__Secure-it_sso_state`** = state + 돌아갈 주소, httpOnly·Secure·Lax·**Path=/auth**·10분, 콜백에서 바로 지움. **Lax 인 이유**: 그룹웨어에서 돌아오는 길·카톡 링크로 여는 길은 "다른 사이트에서 온 이동"이라 Strict 면 쿠키가 안 붙어 로그인한 사람도 로그인 화면이 뜸(무한 왕복). 다른 사이트에서 보내는 POST 엔 Lax 도 안 붙음 + 서버 액션은 Next 가 Origin 확인 | |
| **G11** | 기간 = **Q2**. 추천 **7일, 끝나는 시각은 그날 새벽 4시(한국)** — 일하는 중에 끊기지 않게(`token.ts sessionExpiry(now, days)` = 한국 날짜 + days 일의 04:00). 연장 없음(그룹웨어 토큰이 5분짜리라 우리가 다시 확인할 길이 없음 → 정해진 날 다시 로그인) | |
| **G12** | **모두 다시 로그인** = `config.SESSION_NOT_BEFORE` 시각을 올리는 커밋(그 전에 받은 쿠키 전부 무효 — 환경값 안 건드림) / 비밀 환경값 바꾸기(두 분 합의). **한 사람만 끊기**는 ②(문지기가 10분마다 DB 확인) | 휴대폰 분실·퇴사 같은 드문 일은 ①에선 "모두 한 번 다시" |
| **G13** | 이름 표시: Shell 의 ⏻ 자리를 새 클라이언트 컴포넌트 `components/auth/WhoAmI.tsx` 로 — `it_who` 를 읽어 PC "홍길동 ⏻" / 핸드폰 "⏻"(이름은 확인 창에). ⏻ → "홍길동 님, 로그아웃할까요?" → `<form method="post" action="/auth/logout">`. 로그인 안 한 공개 화면(`/manual`)에선 [로그인]. 마우스를 올리면 "12-18(목) 새벽 4시까지" | 정적 `/manual` 도 그대로, 서버 읽기 0 |
| **G14** | 들어올 수 있는 사람 = **Q1**. 추천 = 그룹웨어 직원 누구나 + 로그인 기록. `config.AUTH_ENTRY`: `'all'` / `'departments'`(`IT_DEPARTMENTS` 글자 목록과 department 가 정확히 같을 때 + **role ADMIN 은 늘 통과** — 그룹웨어 규칙). 판정 `rules.canEnter(user, policy)` 한 곳. `'departments'` 를 고르면 시험 날 기록 표에서 IT 부서 글자를 확인한 뒤 켬 | 부서 이름 글자를 모르는 채 좁히면 첫날 IT팀이 막힐 수 있음 |
| **G15** | `mustChangePassword: true` → 세션 안 만듦 → `/login?err=must_change`: "그룹웨어에서 비밀번호를 먼저 설정해 주세요" + [그룹웨어 열기 ↗](새 탭) | 안내 원문 |
| **G16** | 로그인 기록 표 `it_auth_sessions`(SQL 42 — 새 파일 `supabase/auth_schema.sql`, §7): 로그인마다 한 줄, 로그아웃 때 `revoked_at`. **①에선 기록용**(문지기·서버가 읽지 않음). 표가 없거나 DB 가 실패해도 **로그인은 됨**(로그에 code) | SQL 실행 순서에 로그인이 묶이지 않게 |
| **G17** | 그룹웨어 주소 = **Q3**. 추천 = 새 환경값 **`GROUPWARE_SSO_URL`**(공개 저장소에 안 남김 — CS 창구·복합기 창구와 같은 방식). 읽는 곳 = `lib/auth/groupware.ts` **한 곳**. 주소 검사(https·사용자/포트/?/# 없음·경로 `''`/`/`) 실패면 그룹웨어로 안 보냄(`err=config`). userinfo = `Authorization: Bearer`·`redirect:'error'`·`cache:'no-store'`·**8초**·**재시도 0**(토큰이 한 번짜리일 수 있음)·응답 16KB 까지·JSON 만 | `lib/externalAs/window.ts`·`lib/itas/window.ts` 방식 |
| **G18** | 돌아갈 주소(next) = **우리 경로만**: `/` 로 시작, `//`·`\`·제어문자 금지, 512자까지, `/login`·`/auth/` 아님, `new URL(next, 기준)` 으로 풀어 출처가 같을 때 경로+?뒤만. state 쿠키에 넣고 콜백에서 **다시 검사**(그룹웨어를 거쳐 오지 않음). 아니면 `/home` | open redirect 막기 |
| **G19** | redirect_uri 앞부분 = `NEXT_PUBLIC_SITE_URL` → Vercel 운영 주소(`VERCEL_PROJECT_PRODUCTION_URL`) → 요청 주소. 미리보기·다른 별칭 주소로 들어오면 `/auth/login` 이 **운영 주소의 `/login`** 으로 돌림(쿠키가 엉뚱한 주소에 생기지 않게, 허용목록 밖 오류 방지) | F12 |
| **G20** | **2차 확인(서버 안)** `lib/auth/session.ts`(server-only): `requireUser()`·`requireApiUser()` — 쿠키를 **서버가 다시** 검사(문지기를 믿지 않음, 문지기가 붙인 머리도 안 읽음). ①에서 = API 14개 전부 + CLAUDE.md "로그인 붙일 때 같이 막을 곳" 액션 파일(§10 C 표). 나머지 액션은 ②(이름 자동 채움 때 어차피 손댐) — 그 사이엔 문지기 + G7 이 막음 | 매처 실수·Next 버그 대비 |
| **G21** | 공개 상태 창구 **`GET /api/health`**(로그인 없이): `{ok, commit(7자), checkedAt, tiles:[{key, tone, value}]}` — 배포 해시·DB 응답 ms·네이버 반영·카톡 대기·영업/ITAS 받기 경과·마지막 완료 보고. **오류 글·이름·업체 없음, 시트는 안 읽음**(분당 60회 한도 보호), 서버마다 60초 재사용. `loadSystemStatus({ sheet:false })` 를 씀(홈은 그대로) | F10·F11 — ops-monitor·deploy-check 용 |
| **G22** | `/manual` **공개 유지** + 검색 안 잡히게(noindex) | 본문이 이미 공개 저장소, 카톡 설명서 링크, 화면 확인용 CSS 덧입히기 틀(§9) |
| **G23** | `/login`·`/auth/*` 응답: `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `no-store`. 로그 = `[auth]` + code·ms·role 만 — **token·state·이름·부서·IP 는 안 찍음** | 토큰이 주소창에 잠깐 실려 옴 |
| **G24** | 아이폰 홈 화면 앱: [그룹웨어로 로그인]은 **같은 창 이동**(`<a href>` — `target`·`window.open` 금지 — 새 창은 Safari 로 빠져 쿠키 상자가 달라짐). 실기기 시험 필수(§8-3). 안 되면 ①-b "숫자로 넘기기"(§11 R5) | |
| **G25** | 로그아웃 = POST `/auth/logout`(같은 사이트 요청만 — `isSameSiteRequest`) → 기록 줄 `revoked_at`(실패해도 진행) → 쿠키 둘 지움 → 303 `/login?bye=1`. **그룹웨어 로그아웃은 안 함**(안내에 주소 없음 — 담당자에게 물음 §12) | |
| **G26** | `/login` 에 로그인돼 있는 사람이 오면 문지기가 next(검사 통과한 것)·`/home` 으로 보냄 | |

---

## 4. 문지기 예외 표 (이것 말고는 전부 로그인 필요)

| 주소 | 방법 | 로그인 없이 | 이유 | 자체 보호 |
|---|---|---|---|---|
| `/_next/static/*` · `/_next/image*` · `/icons/*` · `/vendor/*` · **`/confirm/*`(슬래시까지 — `/confirm-form` 은 잠금!)** · `/favicon.ico` · `/manifest.webmanifest` | 모두 | matcher 에서 뺌(문지기 안 돎) | F6 | 정적 파일 |
| `/login` | GET·HEAD | ○ | 첫 화면 | G26 |
| `/auth/login` · `/auth/callback` | GET | ○ | G2 | state·G18 |
| `/auth/logout` | POST | ○(쿠키 지우기만) | 만료된 사람도 누를 수 있게 | 같은 사이트 요청 |
| `/album` | GET·HEAD | ○ | 카톡 사진 링크 | 앨범 id = 링크 열쇠, noindex |
| `/checklist` | GET·HEAD | ○ | 공개 점검표·인쇄 새 탭 | 점검표 id, noindex |
| `/manual` · `/manual/<key>` | GET·HEAD | ○ | G22 | 정적, noindex |
| `/api/export/*` | 모두 | ○ | 영업웹 서버(읽기·예약·기기 상세) | `x-export-key` |
| `/api/cron/*` | GET | ○ | Vercel cron | `CRON_SECRET`(있으면) — **새 cron 라우트는 스스로 확인할 것** |
| `/api/health` | GET | ○ | G21 | 값만·60초 재사용 |
| `/api/gw-handoff`(2026-12-15 업무일지 — `docs/tasks/2026-12-15-it-worklog-embed.md` §7) | GET | ○(문지기는 통과) | iframe 안에서 401 JSON 대신 안내 글 | **라우트가 스스로 진짜 사람 확인(시험 모드에서도)** · Sec-Fetch-Site · 스위치 `WORKLOG_EMBED_ENABLED` · 열쇠 `GW_EMBED_SECRET` |
| `/gw/_next/static/*`(같은 설계) | — | ○(matcher 제외) | 그룹웨어 공개 파일 | 그룹웨어 자기 주소에서도 공개 |
| `/gw/*` 그 밖(같은 설계) | 모두 | ✕('on') | 업무일지 | 막을 때 `/gw/api/*` = 401 JSON, 화면 = 401 짧은 HTML(맨 위 창 로그인 링크 — iframe 안 `/login` 은 DENY 라 빈 칸) + 그룹웨어 쿠키 지움. 그룹웨어 자기 문지기도 따로 막음 |
| 그 밖 전부(화면·RSC·API·서버 액션) | 모두 | ✕ | | |

- **`Next-Action` 헤더가 붙으면 위 표와 상관없이 ✕**(G7).
- 매처(정적 파일 빼기)는 정규식 한 줄 — `confirm` 을 슬래시 없이 쓰면 `/confirm-form` 이 통째로 열림 → §15 시험 표에 그 줄이 있음.

---

## 5. 화면 흐름

**PC (IT팀)**
1. 아무 주소(`/`, `/home`, 북마크, 다른 화면 링크) → 로그인 안 됨 → `/login?next=…` — 토끼 · "퍼스트전산 IT ERP" · [그룹웨어로 로그인] 하나.
2. 단추 → `/auth/login` → 그룹웨어 로그인 화면(그룹웨어에 이미 로그인돼 있으면 바로 넘어갈 수 있음 — 담당자 확인 §12).
3. 그룹웨어가 `/auth/callback?token&state` 로 → 서버 확인 → **원래 가려던 화면**(없으면 홈).
4. 위 오른쪽 "홍길동 ⏻" — ⏻ → 확인 → `/login` "로그아웃했어요".
5. 기간이 끝나면(새벽 4시) 다음에 열 때 `/login` "로그인 기간이 끝났어요" → 단추 한 번.

**핸드폰 (홈 화면 앱 — 창고·현장)**
1. 아이콘 → `/home` → `/login`(단추 크게, 위아래 safe-area).
2. 단추 → 앱 안에서 그룹웨어 화면(위에 주소 막대가 잠깐 보일 수 있음) → 돌아와 홈.
3. 위 오른쪽은 ⏻ 만(이름은 확인 창에).
4. 카톡에서 링크를 누르면 카톡 안 브라우저라 로그인이 따로 — 단 앨범·설명서·점검표 링크는 로그인 없이 그대로 열림.

**열어 둔 화면에서 기간이 끝났을 때**: 버튼(서버 액션) → "로그인이 끊겼어요 — 화면을 새로 고쳐 다시 로그인해 주세요"(적던 내용은 그대로 — 복사해 두고 새로 고침), 메뉴 이동 → 로그인 화면, 자동 새로 고침(`useAttentivePolling`) → 401 이라 다음 사람 손길에 새로 고침 안내.

---

## 6. 화면

### 6-1 `/login` (ui-designer)
- Shell **없음**(메뉴 안 보임). 가운데 카드: 토끼 그림(`/icons/icon-192.png`), "퍼스트전산 IT ERP", [그룹웨어로 로그인](`<a href="/auth/login?next=…">` — G24), 작은 글 "비밀번호는 그룹웨어에서만 넣어요. 이 앱은 비밀번호를 받지 않아요.", 아래 `📖 사용설명서` 링크.
- 안내·오류 상자 하나(아래 6-2 code → 글, 모르는 code 는 상자 없음). 서버 컴포넌트, `searchParams` 의 `err`·`why`·`bye`·`next` 만 읽음.
- PC 1920·1280 = 가운데 카드 폭 420px 안팎, 390 = 화면 폭 꽉·단추 높이 48px 이상. 입력칸 없음. 루트 layout 의 홈 화면 앱 head(manifest 등)는 그대로 붙음 → 로그인 화면에서도 앱 설치 가능.
- 머리: `metadata.robots` noindex, 제목 "로그인 · FIRSTOA ERP".

### 6-2 안내 글 (`lib/auth/rules.ts loginMessage(code)` 한 곳)
| code | 글 |
|---|---|
| `state` | 로그인 시간이 지났거나 다른 창에서 시작했어요. 다시 눌러 주세요. |
| `expired` | 그룹웨어 확인 시간이 지났어요(5분). 다시 눌러 주세요. |
| `gw_down` | 그룹웨어가 응답하지 않아요. 잠시 뒤 다시 해 주세요. |
| `gw_shape` | 그룹웨어 응답이 예상과 달라요. IT 담당에게 알려 주세요(코드 gw_shape). |
| `must_change` | 그룹웨어에서 비밀번호를 먼저 설정해 주세요. + [그룹웨어 열기 ↗] |
| `not_allowed` | 이 앱은 IT팀이 쓰는 앱이에요. 필요하면 IT팀에 말해 주세요. (Q1 '부서만'일 때만 생김) |
| `config` | 로그인 설정이 아직 안 됐어요. 관리자에게 알려 주세요. |
| `ended`(why) | 로그인 기간이 끝났어요. 다시 로그인해 주세요. |
| `bye` | 로그아웃했어요. |

### 6-3 위 오른쪽 (ui-designer)
`components/Shell.tsx` 는 `.logout-btn` div 를 `<WhoAmI />` 로 바꾸는 것만. `WhoAmI` = `it_who` 를 `useEffect` 에서 읽음(첫 그림과 어긋나지 않게), 로그아웃 폼·확인 창·[로그인] 링크. CSS `.who-*`(PC 는 핸드폰 블록 앞, 핸드폰은 블록 안 — 이름 숨김, ⏻ 30px 그대로).

---

## 7. 데이터 설계 — SQL 42 `supabase/auth_schema.sql`(새 파일, db-schema → sql-review)

```sql
-- 표 it_auth_sessions — 그룹웨어 로그인 기록(①: 기록용 — 문지기·서버는 읽지 않음)
create table if not exists it_auth_sessions (
  id             uuid primary key,                       -- 쿠키 안 sid(앱이 randomUUID)
  sub            text not null check (char_length(sub) between 1 and 100),
  username       text not null default '' check (char_length(username) <= 100),
  name           text not null default '' check (char_length(name) <= 50),
  emp_no         text not null default '' check (char_length(emp_no) <= 30),   -- ② 인사DB 잇기용(쿠키엔 안 넣음)
  department     text not null default '' check (char_length(department) <= 50),
  position       text not null default '' check (char_length(position) <= 50),
  role           text not null check (role in ('ADMIN','MANAGER','STAFF')),
  created_at     timestamptz not null default now(),
  expires_at     timestamptz not null,
  revoked_at     timestamptz,
  revoked_reason text not null default '' check (revoked_reason in ('', 'logout', 'admin')),
  device         text not null default '' check (char_length(device) <= 60),   -- 'iPhone · Safari' 꼴(계약 잠금 shortDevice 와 같은 모양)
  ip_hash        text not null default '' check (char_length(ip_hash) <= 64),  -- HMAC(세션 비밀에서 뽑은 열쇠), IP 원문 없음
  check (expires_at > created_at),
  check ((revoked_at is null) = (revoked_reason = ''))
);
create index if not exists it_auth_sessions_sub_created_idx on it_auth_sessions (sub, created_at desc);
create index if not exists it_auth_sessions_created_idx on it_auth_sessions (created_at desc);
alter table it_auth_sessions enable row level security;   -- 정책 없음(서버 service_role 만)
revoke all on it_auth_sessions from anon, authenticated;
```
- 이메일은 안 저장(쓸 곳 없음). 그룹웨어 role 이 세 값 밖이면 앱이 `'STAFF'`(가장 좁게)로 보고 로그에 `role_unknown`.
- 표 상수 `lib/supabase/server.ts AUTH_SESSIONS_TABLE`, 읽고 쓰는 곳 `lib/auth/sessionStore.ts` **한 곳**. 표 없음 판정 42P01/PGRST205.
- 순서표 `supabase/README.md` 42번 한 줄(먼저 없음·다시 실행 됨·상태 ❔) + `check_applied.sql` steps·want 42(표 1 + 색인 2).
- 줄 수: 5명 × 주 1번 ≈ 1년 260줄 — 정리 안 함(①).

구글시트·네이버·카톡: **쓰기 0, 읽기 0** → integration-rules 해당 없음.

---

## 8. 켜는 순서 · 비상 끄기

0. **하실 일** — 그룹웨어 담당자에게 허용목록 등록 요청(§12 글).
1. **하실 일** — Vercel 환경값 2개(Production, 두 분 합의 뒤 한 사람): `IT_SESSION_SECRET`(Claude 가 무작위 64자를 바탕화면 파일로 만들어 드림 → 넣고 파일 지움), `GROUPWARE_SSO_URL`(Q3 추천일 때).
2. 첫 배포 = **`AUTH_MODE='test'`** — 아무것도 안 막힘, `/login` 과 ⏻ 는 진짜로 동작.
3. **두 분 시험**(같은 날): PC 크롬 · 안드로이드 홈 화면 앱 · **아이폰 홈 화면 앱** · 아이폰 Safari · 카톡 링크(앨범). 로그인 → 원래 화면 → 이름 → 로그아웃 → 다시 로그인. SQL 42 실행(언제든 — 실행 전에도 로그인은 됨).
4. qa-checker 가 배포 사이트에 §15 표를 `curl` 로(머리 `x-it-auth` 로 "막았을 것" 확인 — 실제로는 안 막힘).
5. 사용자 "켜" → **`AUTH_MODE='on'`** 한 줄 커밋 → deploy-check(§9 새 방식).
6. 1주 뒤 Vercel Usage 의 미들웨어 호출 수 확인(무료 한도 안인지 — 어림 5명 × 하루 1,500 요청 × 30일 ≈ 23만).

**비상 끄기**: 로그인 때문에 일을 못 하면 `AUTH_MODE='off'` 한 줄 커밋(배포 1~2분) 또는 Vercel 화면에서 이전 배포로 되돌리기 — 둘 다 "주소만 알면 누구나"인 예전 상태로 돌아감을 알고.

---

## 9. 잠근 뒤 우리 검사 방법

| 지금 | 잠근 뒤 |
|---|---|
| deploy-check 7 `/home` 200 + 새 문구 grep | `/login` 200 + **`/api/health` 의 commit = 푸시한 해시 7자**(배포 확인), 새 문구는 `/manual/<key>`·`/login` 에 있을 때만 grep(설명서는 화면을 바꿀 때 같이 고치는 규칙이라 대개 있음), 화면은 Q4 방식 |
| deploy-check 8·ops-monitor 5 아이폰 UA 로 `/` 의 manifest 위치 | 같은 검사를 **`/login`** 으로(루트 layout 의 head 가 같음) + `/manifest.webmanifest`·`/icons/icon-192.png` 200 |
| ops-monitor 1·2 `/home` 응답·운영 칸 | `/login` 응답 시간 + `/api/health`(DB·네이버·카톡·받기·배포). **구글시트 상태는 health 에 없음 → "로그인 화면에서만 — 미확인"** |
| ops-monitor 3 업무 카드 "못 읽었어요" | Q4 점검 창이 있으면 `/home`, 없으면 "미확인(로그인 필요)" |
| CLAUDE.md "배포 화면을 Playwright 로 열고 새 CSS 덧입혀 확인" | **Q4 추천 = 점검용 크롬 창**: 사람이 따로 만든 크롬 프로필 창(원격 조정 켬)에 **직접** 그룹웨어 로그인 → Playwright 가 그 창에 붙어(`connectOverCDP`) 화면만 봄. Claude 는 비밀번호를 모름. 규칙: 쿠키 읽기·저장(`context.cookies()`·`storageState`) 금지, 쓰는 버튼 누르기 금지(보기만), `/auth/logout` 안 누름, 고객 값 스크린숏은 확인 뒤 지움, 다 보면 창 닫기(원격 조정 포트가 열린 동안 PC 의 다른 프로그램도 그 창을 조정할 수 있음). 7일마다 사람이 다시 로그인. CSS 만 볼 땐 지금처럼 공개 `/manual` 틀에 덧입혀 봄 |
| qa-checker 로컬 Playwright 390 | 그대로(G5 — 로컬 개발 서버는 통과) |
| 영업 확인서 `diag`(배포 라우트에 POST) | 401 → 로그인한 브라우저에서만. 필요해지면 ② 화면 단추로 |
| debugger "배포 사이트를 읽기 전용으로" | 공개 주소·`/api/health`·Q4 점검 창 |

`.claude/agents/{deploy-check,ops-monitor,qa-checker,debugger}.md` 본문을 위대로 고침(팀장 — 명단·모델은 안 바뀜).

---

## 10. 작업 분해 (겹치지 않게 — 파일 주인 한 명)

**순서**: (외부AS 작업 커밋·push 뒤 `git pull --rebase`) → A·D 먼저 시작, ui·B·C 는 A 의 `lib/auth/session.ts` 모양(아래)만 믿고 병렬 → 한 커밋 묶음(`AUTH_MODE='test'`) → qa-checker → deploy-check → 시험 → `'on'` 커밋.

`lib/auth/session.ts` 약속(B·C 가 이것만 씀):
```ts
export type SessionUser = { sid: string; sub: string; username: string; name: string; department: string; position: string; role: 'ADMIN' | 'MANAGER' | 'STAFF'; exp: number };
export async function getSessionUser(): Promise<SessionUser | null>;      // 쿠키 다시 검사(서명·exp·SESSION_NOT_BEFORE)
export async function requireUser(): Promise<SessionUser | null>;         // 'on': 없으면 throw LoginRequired / 'off'·'test': 있으면 사람, 없으면 null
export async function requireApiUser(): Promise<{ ok: true; user: SessionUser | null } | { ok: false; response: Response }>; // 'on' 에서 없으면 G8 의 401 JSON
```

| 누가 | 할 일 | 파일(이 사람만 고침) |
|---|---|---|
| **db-schema** | §7 표 SQL, 순서표 42, 점검 SQL 42 → **sql-review** | `supabase/auth_schema.sql`(새), `supabase/README.md`, `supabase/check_applied.sql` |
| **developer A**(model opus — 보안 핵심) | 설정·순수 규칙·서명(Web Crypto, edge·Node 공용)·문지기·세션 읽기·그룹웨어 부르기·기록 쓰기·새 주소 3개, 서버 액션 401 글을 화면이 알아보게(`actionFailureMessage` 가 "로그인이 끊겼어요" 글이면 그대로 보여 줌) | `lib/auth/config.ts`·`rules.ts`·`token.ts`·`session.ts`·`groupware.ts`·`sessionStore.ts`(전부 새), `middleware.ts`(새), `app/auth/login/route.ts`·`app/auth/callback/route.ts`·`app/auth/logout/route.ts`(새), `lib/supabase/server.ts`(상수 한 줄), `components/stocktake/useStocktakeLocations.ts`(actionFailureMessage 만) |
| **ui-designer** | `/login` 화면, 위 오른쪽 WhoAmI, CSS — **globals.css 는 외부AS 작업 커밋 뒤 pull 하고**. 공개 `/manual` noindex | `app/login/page.tsx`(새), `components/auth/WhoAmI.tsx`(새), `components/Shell.tsx`(⏻ 자리만), `app/globals.css`(`.login-*`·`.who-*`), `app/manual/layout.tsx`(metadata robots 만) |
| **developer B** | API 14개 첫 줄에 `requireApiUser()`(`/api/export/*`·`/api/cron/*` 는 **안 건드림**), 공개 `/api/health`(G21), 홈 운영 칸 함수에 `{ sheet?: boolean }`(기본 true — 홈 그대로) | `app/api/{itas/ai,itas/import,itas/photo,ocr-image,receiving/photo,sales-confirms/form-html,sales-confirms/import,shipment-prep/photo,shipment-prep/sync,shipment-prep/title-tag,withdrawal/confirms,withdrawal/lookup,withdrawal/ocr,withdrawal/photo}/route.ts`, `app/api/health/route.ts`(새), `lib/homeDashboard.ts`(loadSystemStatus 인자만) |
| **developer C1·C2·C3**(sonnet, 동시) | "로그인 붙일 때 같이 막을 곳" 액션 파일의 **export 함수마다 첫 줄 `await requireUser();`**. 넣기 전 함수 이름을 저장소 전체 grep — `'use client'` 화면·form 말고 **서버에서 부르는 곳**(page·route·lib·다른 액션·`after()`)이 있으면 표로 보고, `after()` 안·공개 화면에서 부르는 함수는 **넣지 말 것**(예: `getAlbum` — `/album` 이 부름) | C1: `app/withdrawal/actions.ts`, `app/receiving/reportActions.ts`, `app/overhaul/actions.ts`, `app/forecastActions.ts`, `app/inventoryReserveActions.ts` · C2: `app/confirm-form/{withdrawalBadgeActions,returnDeviceActions,salesActions,salesDetailActions,salesLicenseActions,prepLinkActions}.ts`, `app/dispatch/actions.ts` · C3: `app/itas/{actions,aiActions,checklistActions,reportActions}.ts`, `app/shipment-prep/actions.ts`, `app/shipment-prep/reportActions.ts`(**getAlbum 빼고**), `app/contracts/{actions,secretActions,importActions}.ts` · **나중(외부AS 작업 커밋 뒤)**: `app/external-as/actions.ts` |
| **팀장** | diff 직접 보기(특히 middleware·token·callback), CLAUDE.md 새 절(§16 초안) + "일하는 방식"의 "로그인은 맨 뒤" 줄 고침 + 각 절 "로그인 붙일 때 같이 막을 곳"에 "①에서 막음(날짜)" 표시, `.claude/agents/` 4개 본문(§9), 설명서 `lib/manual/docs/basic.ts` 'start' 에 "로그인·로그아웃" 꼭지(updated 날짜), `lib/releases.ts` 맨 위, 커밋 `투입:` | 왼쪽 파일들 |
| **qa-checker** | tsc·build, 범위(위 표 밖 파일 0), 비밀값 grep(`IT_SESSION_SECRET` 값·그룹웨어 주소·배포 주소가 새 코드·문서에 없는지), §15 표를 배포 사이트에 `curl`('test' 모드 머리), `/login` 1920·1280·390 넘침, `'on'` 뒤 같은 표 다시 | — |
| **deploy-check** | 커밋 전후(§9 새 방식) | — |

integration-rules: 해당 없음(시트·네이버·카톡 쓰기 변경 0). sql-review: SQL 42.

---

## 11. 위험 · 되돌리기

| # | 위험 | 막는 법 |
|---|---|---|
| R1 | 잠근 날 예외가 빠져 영업웹 재고 화면(`/api/export`)·카톡 앨범·점검표·설명서 링크가 끊김 | `'test'` 모드로 먼저 배포해 §15 표 확인 → `'on'` |
| R2 | 정적 파일이 막혀 홈 화면 앱 설치·아이콘·확인서 로고·반출 확인서 그림이 깨짐 | matcher 에서 뺌 + §15 표 |
| R3 | 매처에 `confirm` 을 슬래시 없이 써서 `/confirm-form`(고객 연락처)이 통째로 열림 | §15 표에 그 줄 |
| R4 | 서버 액션을 공개 주소로 부르는 길(F3) | G7 + 2차 확인 |
| R5 | **아이폰 홈 화면 앱**에서 그룹웨어 왕복이 앱 밖(Safari)으로 빠지거나, 돌아왔는데 쿠키가 다른 상자에 생겨 계속 로그인 화면 | 같은 창 이동(G24) + 실기기 시험. 안 되면 **①-b "숫자로 넘기기"**: 앱이 "Safari 에서 로그인 → 화면의 6자리 숫자를 앱에 넣기"(5분·한 번짜리, DB 한 줄) — 그때 따로 설계 |
| R6 | 카톡 안 브라우저는 쿠키가 따로 → 거기서 로그인 화면 | 앨범·설명서·점검표는 공개라 대부분 영향 없음. 그 밖 링크는 "오른쪽 위 ⋯ → 다른 브라우저로 열기" 안내(설명서) |
| R7 | 작업 중 기간이 끝나 저장이 안 됨 | 새벽 4시에 끝남(G11) + 401 글(적던 내용 안 날아감) |
| R8 | 환경값이 없거나 틀린 채 `'on'` → 아무도 못 들어옴(`config` 안내) | 순서 §8 — 시험에서 로그인이 된 뒤에만 `'on'` |
| R9 | 그룹웨어 장애 → 새로 로그인 못 함(이미 로그인한 사람은 기간 동안 됨) | 비상 끄기 `'off'` |
| R10 | Vercel 무료 요금제의 미들웨어 호출 한도 | 정적 파일 뺌, 1주 뒤 Usage 확인(§8-6) |
| R11 | 우리 검사 방법이 깨짐 | §9(health·점검 창·`/manual`) |
| R12 | 토큰이 주소창·Vercel 요청 기록에 잠깐 남음(5분짜리) | 콜백이 바로 다른 주소로 303, no-referrer, 우리 로그에 안 찍음 |
| R13 | 우리 로그아웃 뒤에도 그룹웨어는 로그인 상태 → 공용 PC 에서 다음 사람이 단추 한 번으로 들어올 수 있음 | 담당자에게 그룹웨어 로그아웃 주소 문의(§12), 공용 PC 는 그룹웨어에서도 로그아웃(설명서) |
| R14 | 퇴사·분실 → 그 사람 쿠키가 최대 7일 살아 있음(①엔 한 사람만 끊기 없음) | G12 "모두 다시 로그인" 커밋 → ②에서 사람별 끊기 |
| R15 | 2차 확인을 넣은 함수가 `after()`·공개 화면에서 불려 오류(쿠키 못 읽음) | developer C 의 grep 규칙, `getAlbum` 제외 |
| R16 | 서명 쿠키라 로그아웃한 쿠키를 누가 훔쳐 두면 기간 안엔 통함 | httpOnly·Secure·`__Host-`, ②에서 DB 재확인 |
| R17 | Next 16 으로 올리면 `middleware.ts` → `proxy.ts` 로 이름이 바뀜, 미들웨어가 보안 경계가 됐으니 Next 보안 패치를 챙겨야 함 | CLAUDE.md 새 절에 적음 |
| R18 | 여러 창에서 동시에 로그인을 누르면 앞 창은 `state` 오류 | 다시 누르면 됨(글 6-2) |
| R19 | 그룹웨어 `sub` 가 바뀌면 같은 사람이 다른 사람으로 기록 | 담당자에게 확인(§12) — ①은 기록만이라 영향 작음 |
| R20 | `CRON_SECRET` 이 Vercel 에 없으면 cron 주소는 지금처럼 누구나 동기화를 돌릴 수 있음(예외로 둬도 지금과 같음) | 이름만 확인(하실 일 — 선택) |

---

## 12. 그룹웨어 담당자에게 요청 · 하실 일

**그룹웨어 담당자에게(글 그대로 보내도 됨)**
1. IT 웹앱 로그인 연동 허용목록에 **"배포 주소 + `/auth/callback`"** 등록 부탁드려요(https). (실제 주소는 대화에서 따로 알려 드림 — 이 문서엔 안 적음)
2. 그룹웨어에 이미 로그인돼 있으면 authorize 가 비밀번호 없이 바로 돌려보내나요?
3. 그룹웨어 로그아웃 주소(예: `/sso/logout`)가 있나요? 공용 PC 에서 우리 앱 로그아웃 때 같이 쓰고 싶어요.
4. 퇴사자·잠긴 계정은 authorize·userinfo 에서 바로 막히나요?
5. `sub` 는 사람마다 바뀌지 않는 값인가요? token 은 userinfo 한 번만 쓸 수 있나요(우리는 한 번만 부름)?
6. (Q1 을 '부서만'으로 고르면) IT 부서의 `department` 글자가 정확히 무엇인가요?

**하실 일**
- 위 요청 보내기 · Vercel 환경값 2개(이름: `IT_SESSION_SECRET`, `GROUPWARE_SSO_URL`) — 두 분 합의 뒤 한 사람, 값은 화면·대화에 안 씀 · SQL 42 실행(순서표) · 시험 로그인(§8-3) · "켜" 한마디.
- (선택) Vercel 에 `CRON_SECRET` 이름이 있는지만 확인(R20).
- (Q4 추천일 때) 점검용 크롬 창 만들기 — 바로가기 하나를 만들어 드림, 7일마다 그 창에서 그룹웨어 로그인.

---

## 13. 열린 질문 (사용자에게 — 쉬운 말, 추천 먼저)

**Q1. 누가 이 앱에 들어올 수 있게 할까요?**
- **추천: 그룹웨어 직원이면 누구나**(누가 언제 들어왔는지는 기록해요). 영업도 이 앱의 IT 재고 리스트를 보고 있고, 부서 이름 글자를 하나라도 틀리면 첫날 IT팀이 막힐 수 있어서요. "IT팀이 아니면 보기만" 같은 나누기는 다음 단계(②)에서 해요.
- 다른 안: IT 부서와 그룹웨어 관리자(ADMIN)만 — 영업은 영업웹의 IT 재고 화면으로만 보게 돼요.

**Q2. 한 번 로그인하면 얼마나 유지할까요?**
- **추천: 7일**(일주일에 한 번 단추를 누름). 끝나는 시각은 새벽 4시라 일하는 중에 끊기지 않아요.
- 다른 안: 매일(아침마다 한 번) · 30일(편하지만 핸드폰을 잃어버리면 오래 열려 있음).

**Q3. 그룹웨어 주소를 어디에 둘까요?**
- **추천: Vercel 환경값**(우리 저장소가 공개라 주소를 코드에 안 남기려고요 — CS·복합기 창구와 같은 방식). 로그인 서명용 값도 어차피 하나 넣어야 해서 한 번에 두 개 넣으시면 돼요.
- 다른 안: 코드에 적기(환경값 하나가 줄지만 공개 저장소에 주소가 남아요).

**Q4. 잠근 뒤 Claude 가 화면(PC·핸드폰 폭)을 확인하는 방법**
- **추천: "점검용 크롬 창"** — 한 분이 따로 만든 크롬 창에 직접 그룹웨어 로그인을 해 두면, Claude 가 그 창을 빌려 화면만 봐요. 비밀번호는 Claude 가 모르고, 버튼은 누르지 않고, 다 보면 창을 닫아요. 7일마다 다시 로그인해 주셔야 해요.
- 다른 안: 화면 확인은 사람이 직접 하고, Claude 는 로그인 없는 화면(설명서 틀)으로 모양만 확인.

---

## 14. 하지 않을 것 (①의 범위 밖) · ② 미리 보기

하지 않음: 권한 나누기(role·부서) · 화면 이름 칸 자동 채움 · 로그인 기록 보는 화면 · 사람 한 명만 끊기 · 그룹웨어 로그아웃 연동(주소 받은 뒤) · 우리 쪽 비밀번호 화면(영원히 없음) · 영업웹·CS·복합기 창구 변경(그대로) · 로컬 PC 로그인 · 나머지 서버 액션(~130개) 2차 확인 · 숫자로 넘기기(R5 — 필요해지면).

**②단계 후보**(따로 설계):
- 서버 액션 전부 `requireUser`(아래 이름 채움과 같이).
- 이름 자동 채움: 확인서 처리자(`SALES_CONFIRM_ACTOR_KEY`)·ITAS 처리자(`autoHandlerOf` "저장하는 사람")·실재고 시작한 사람·청구 지정한 사람·계약 잠금 이름·피드백 이름·오버홀 작업자·반출 취소한 사람·입고 보고 author·출고 준비 누가 가는지(`consign_prep_by`)·캘린더 지우기 기록·외부AS 쓴 사람 → 서버가 세션 이름을 씀(화면 값 안 믿음).
- 권한: 피드백 상태·답변(CLAUDE.md "로그인 붙일 때 권한 나눌 것"), 외부AS 복합기 건 고치기(설계 Q2 "로그인 붙일 때 다시 정함"), 계약관리, 지우기·취소류 — ADMIN·IT팀만.
- 사람별 끊기: 문지기가 10분마다 기록 표 확인(서명 쿠키 하나 더) + 홈 운영 칸 "지금 로그인한 사람".
- 로그인 기록 보기(ADMIN), 1년 지난 줄 정리.

---

## 15. 시험 표 (qa-checker — `'test'` 에선 머리 `x-it-auth`, `'on'` 에선 실제 응답)

| 요청(로그인 없이) | 기대 |
|---|---|
| GET `/`, `/home`, `/itas`, `/confirm-form`, `/confirm-form/<아무 id>`, `/dispatch`, `/external-as` | would-block / 307 → `/login?next=…` |
| GET `/confirm/rabbit.png`, `/icons/icon-192.png`, `/vendor/html-to-image-1.11.13.min.js`, `/manifest.webmanifest`, `/_next/static/…`(아무 청크) | 머리 없음(문지기 안 돎) · 200 |
| GET `/confirm-formx`, `/confirm`, `/iconsx`, `/manualx`, `/albums`, `/Album`, `/%61lbum` | would-block / 307 |
| GET `/album?id=<없는 uuid>`, `/checklist?id=<없는 uuid>`, `/manual`, `/manual/start`, `/login` | public / 200 |
| POST `/album`·`/manual`·`/login` + 헤더 `Next-Action: 0000` | would-block / 401 text/plain |
| POST `/itas` + `Next-Action` | would-block / 401 text/plain(글 "로그인이 끊겼어요") |
| POST `/api/itas/import`, GET `/api/withdrawal/photo?id=…` | would-block / 401 JSON `code:'login_required'` |
| GET `/api/export/it-stock`(키 없음) | public / 401 `unauthorized`(그 창구 자체 응답 — 문지기 아님) |
| GET `/api/cron/naver-calendar-sync` | public(자체 확인) |
| GET `/api/health` | 200 JSON, commit 7자, 이름·업체·오류 글 없음 |
| GET `/auth/callback?token=x&state=y`(state 쿠키 없음) | 303 `/login?err=state`, 그룹웨어 안 부름 |
| GET `/auth/login?next=//evil.example`·`next=/\evil`·`next=https://evil.example` | state 쿠키 안의 next = `/home` |
| 가짜 쿠키 `__Host-it_session=v1.x.y`·서명 한 글자 바꿈·exp 지난 것·`SESSION_NOT_BEFORE` 전 iat | would-block(만료면 `why=ended`) |
| 아이폰 UA 로 GET `/login` | `rel="manifest"` 가 `</head>` 앞 |
| GET `/api/gw-handoff?next=/gw/`(로그인 없이 — 업무일지, 2026-12-15) | public · 스위치 꺼짐이면 503 "준비 중", 켜짐이면 **'test' 에서도** 401 HTML "로그인해 주세요"(target=_top 링크) — 확인증·`gw_nonce` 쿠키 없음 |
| GET `/api/gw-handoff` + `Sec-Fetch-Site: cross-site` · POST `/api/gw-handoff` | 403 "IT 웹앱 화면 안에서만"(스위치 켜짐) · POST 는 would-block / 401 JSON |
| GET `/gw/_next/static/…`(아무 청크) | 머리 없음(문지기 안 돎) |
| GET `/gw/worklog`·`/GW/worklog` · POST `/gw/api/x` · POST `/gw/worklog` + `Next-Action` | would-block / 화면 401 HTML "로그인이 끝났어요"(그룹웨어 쿠키 지움) · API 401 JSON · 액션 401 text/plain |
| `/login?next=/gw/worklog` 로 로그인 | 돌아갈 곳 = `/worklog`(그룹웨어 맨 화면 아님) |
| 사람이(시험 날) | PC·안드로이드 앱·아이폰 앱·아이폰 Safari 로그인 → 원래 화면 → 이름 → 로그아웃, 기록 표 줄·revoked_at, `/login` 1920·1280·390 |

---

## 16. CLAUDE.md 새 절 초안 (팀장이 다듬어 넣음)

```
## 🔐 퍼스트전산 그룹웨어 로그인(SSO) — 2026-12-11, ①단계(문 잠그기)

설계 docs/tasks/2026-12-11-groupware-login.md(맨 위 사용자 답 → G1~G26). 우리는 비밀번호를 받지도 저장하지도 않음 — 그룹웨어 authorize → /auth/callback(state 쿠키 대조) → 서버가 userinfo(Bearer, 8초, 재시도 0) → 우리 서명 쿠키.
- 문지기 = middleware.ts(edge) — 기본 잠금, 예외는 lib/auth/rules.ts gateDecision 한 곳(설계 §4 표). Next-Action 헤더는 어느 주소든 로그인 필요.
  새 공개 주소를 만들면 그 표에 넣고 §15 시험 줄 추가. 정적 public 폴더를 새로 만들면 matcher 에 '이름/' (슬래시까지).
- 스위치 lib/auth/config.ts AUTH_MODE 'off'|'test'|'on' — 비상 끄기 = 'off' 한 줄. 모두 다시 로그인 = SESSION_NOT_BEFORE 올림.
- 쿠키 __Host-it_session(Lax — Strict 로 바꾸지 말 것: 그룹웨어·카톡에서 오는 이동에 안 붙음) · it_who(표시만, 권한 판단 금지) · __Secure-it_sso_state(Path=/auth, 10분).
- 환경값(이름만): IT_SESSION_SECRET(서명) · GROUPWARE_SSO_URL(그룹웨어 주소 — 읽는 곳 lib/auth/groupware.ts 한 곳). 주소·값을 저장소·로그에 쓰지 말 것.
- 서버 2차 확인 lib/auth/session.ts requireUser/requireApiUser — API(export·cron·health 빼고) 전부, 액션은 ①목록 + ②에서 나머지. after() 안·공개 화면에서 부르는 함수엔 넣지 말 것(getAlbum).
- 로그인 기록 표 it_auth_sessions(SQL 42) — lib/auth/sessionStore.ts 한 곳. 표가 없거나 DB 가 실패해도 로그인은 됨.
- 검사: 배포 확인 = /api/health commit, PWA 검사 = /login, 화면 확인 = 점검용 크롬 창(쿠키 읽기·저장 금지, 보기만) 또는 /manual 틀.
- Next 16 으로 올리면 middleware → proxy 이름 변경 확인. 미들웨어가 보안 경계 — Next 보안 패치 챙길 것.
```
