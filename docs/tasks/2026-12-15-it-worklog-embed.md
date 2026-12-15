# IT 업무일지를 IT 웹앱 안에서 — 그룹웨어 화면 그대로 띄우기 설계 (2026-12-15, 기획실 도면우)

사용자 요청(2026-12-15): "WORK(firstoa-works ERP)에 보면 우리 IT의 업무일지가 있거든 이거를 우리 IT웹앱에 그대로 하려고해 — 왜냐하면 브리핑 작성하려고 웹앱(works)에 들어가는게 아니기 때문이야."
works 왼쪽 메뉴 「업무일지 · IT」 = 아침 브리핑 · 퇴근일지 · 조회 · 내 통계.
**이 문서에는 works·그룹웨어·우리 배포 주소, 비밀값, 실제 사람 이름을 적지 않음**(공개 저장소) — "works 주소", "IT용 그룹웨어 배포 주소"로만.

> **사용자 답(2026-12-15 "추천대로 해줘") — 이 블록이 아래 본문보다 우선**
> - **오늘 = ①(방식 B 링크)**: 왼쪽 메뉴 '업무일지' 묶음 + 홈 맨 위 [업무일지 쓰기] 가 works 업무일지 · IT 화면을 **새 창**으로 엶(`lib/worklog/links.ts` · works 화면 주소는 `lib/works/appUrl.ts` 한 곳 — 예전부터 저장소에 있던 값). 스위치·환경값·문지기 변경 없음.
> - **Q1 = 추천**: §11 부탁 글을 그룹웨어 담당에게 보냄(사용자가 전달). **Q2 = 추천**(한 집 신뢰 받아들임). **Q3 = 추천**(왼쪽 '업무일지' 묶음 + 홈 단추, 위 메뉴엔 안 넣음 — ①에서 이미 이 자리). **Q4 = 추천**(다른 그룹웨어 링크는 works 처럼).
> - **②(이 문서 본문)**는 그룹웨어 IT용 /gw 배포 주소를 받은 뒤 시작 — 그때 ①의 메뉴 주소를 `/worklog?p=…` 로 바꿈.

---

## 0. 사용자에게 물을 것 (추천 먼저 — 답이 오면 이 표가 아래 결정보다 우선)

| # | 물을 것(쉬운 말) | 추천 | 다른 안 |
|---|---|---|---|
| **Q1** | 이 일은 **그룹웨어 쪽에서 "IT 웹앱용 업무일지 창구"를 하나 더 열어 줘야** 돼요. works 가 쓰는 창구를 그대로 빌리면 저장 단추가 막히고 화면이 works 로 튕겨 나가요(§2 F5). 그룹웨어 코드를 안 고치고 **설정만으로 하는 방법**이 있어요. §11 부탁 글을 그룹웨어를 고치는 분(직접 하신다면 그 PC 의 Claude)에게 전해도 될까요? | **§11 글 그대로 전달** — 그룹웨어 배포 하나 더(설정만, 코드 수정 0, 반 시간 일) | 지금 works 용 창구를 두 앱이 같이 쓰게 그룹웨어 코드를 고침(그쪽 일이 더 크고, works 쪽 시험도 다시 해야 함) |
| **Q2** | 업무일지 화면(그룹웨어 프로그램)이 **우리 앱과 한 집(같은 주소)**에서 돌게 돼요. 그래서 그룹웨어 프로그램이 잘못 만들어지거나 뚫리면, 우리 앱의 단추도 로그인한 사람 이름으로 눌릴 수 있어요(반대로 우리 앱도 그룹웨어 화면을 다룰 수 있음). **works 가 지금 똑같은 조건으로 쓰고 있고**, 우리 로그인도 이미 그룹웨어를 믿고 들어와요. 받아들일까요? | **받아들임**(회사 안 프로그램끼리, works 와 같은 조건) | 한 집에 안 붙이면 아이폰에서 그룹웨어 로그인이 안 실려 화면이 안 떠요 → 그땐 "새 창으로 ERP 업무일지 열기" 링크만 가능 |
| **Q3** | 메뉴를 어디에 둘까요? | **왼쪽 메뉴에 '업무일지' 묶음**(아침 브리핑 · 퇴근일지 · 일지 조회 · 내 통계) + **홈 맨 위 [업무일지 쓰기] 단추**(오후 2시 전이고 오늘 브리핑을 안 썼으면 아침 브리핑, 아니면 퇴근일지로 저절로 — 그룹웨어 규칙 그대로). **위 메뉴엔 안 넣음**(1280 화면에서 자리가 없음) | 위 메뉴에 '업무일지' 탭 추가(다른 탭 글자를 줄이거나 핸드폰처럼 밀어야 함) |
| **Q4** | 업무일지 안에서 다른 그룹웨어 화면(할 일 · 결재 등) 링크를 누르면? | **works 처럼 그대로 열림**(그 사람의 그룹웨어 권한대로 — 권한 없는 화면은 그룹웨어가 막음) | 업무일지 화면만 열리게(그룹웨어 쪽에 "IT용 창구는 업무일지만" 막아 달라고 §11 에 같이 부탁) |

정해 둔 것(묻지 않음 — 안전 때문): 우리 앱 **⏻ 로그아웃·새로 로그인할 때 업무일지 로그인도 같이 끊음**(공용 PC 에서 앞사람 업무일지가 보이지 않게 — works 도 이렇게 함). 핸드폰(홈 화면 앱)에서도 그대로 씀 — 그룹웨어 화면이 핸드폰에서 불편한 곳은 시험 뒤에 고침(§9 R9).

---

## 1. 한 줄 목표 · 쓰는 사람 · 크기

- **목표**: IT 웹앱 왼쪽 메뉴에서 바로 아침 브리핑 · 퇴근일지 · 일지 조회 · 내 통계를 열어 쓰고, 다시 로그인하지 않음. **글은 그룹웨어 한 곳에만**(works 에서 본 것과 같은 글 — 사본 없음), 작성 현황 · 카톡 전송 · 통계 · 팀 일지가 갈라지지 않음.
- **쓰는 사람**: IT팀원 PC(1920 · 1280 — 아침·퇴근 때) · 핸드폰 홈 화면 앱(현장에서 퇴근일지).
- **크기**: 중간 — 우리 쪽 새 화면 1 · 새 라우트 1 · `next.config` 넘겨주기 · 문지기 규칙 몇 줄 · 로그아웃/로그인 쿠키 지우기 + **그룹웨어 쪽 설정 일(외부 의존)**. SQL 없음.
  그룹웨어 쪽이 준비되기 전에도 우리 코드는 **스위치 끈 채** 먼저 배포할 수 있음(메뉴 안 보임, 아무 데도 안 씀).

---

## 2. 조사 결과 (읽기만 — works·그룹웨어 저장소는 GitHub 에서 읽기만, 쓰기 0)

| # | 사실 | 근거 |
|---|---|---|
| F1 | 업무일지는 **그룹웨어 앱(FIRSTOA/firstoa-groupware)** 것. works 는 `vercel.json` rewrite 로 `/gw`·`/gw/:path*` → 그룹웨어 **「/gw 전용 2차 배포」**를 **같은 출처**로 붙이고, `GroupwareFrame.tsx` 가 `iframe src=/gw<p>` 로 띄움(sandbox 없음 — 같은 출처라야 로그인 쿠키가 실림) | works `vercel.json`, `artifacts/asset-manager/src/pages/GroupwareFrame.tsx` |
| F2 | IT 메뉴 4개의 그룹웨어 안쪽 주소: 아침 브리핑 `/worklog/f/it/morning` · 퇴근일지 `/worklog/f/it/log` · 조회 `/worklog/history` · 내 통계 `/worklog/stats`. 그룹웨어는 **다른 부서 직원이 it 주소로 오면 자기 부서 양식으로 넘기고**, 옛 주소 `/worklog` 는 "오후 2시 전 + 오늘 브리핑 안 씀 → 아침 브리핑, 아니면 퇴근일지"로 넘김 | works `lib/nav-tree.ts`, 그룹웨어 `app/worklog/page.tsx`·`app/worklog/f/[form]/[part]/page.tsx` |
| F3 | 그룹웨어 /gw 배포의 문지기(`proxy.ts`): 그룹웨어 세션(`worklog_session`)이 없으면 **GET 화면만** `<바깥 주소>/api/gw-handoff?next=/gw/…` 로 보냄(POST·`/api` 는 401 JSON "로그인이 만료… 새로고침"), 방금 만든 표시 `gw_auth=1` 이 있으면 무한 반복 막고 멈춤 | 그룹웨어 `proxy.ts` |
| F4 | **확인증 모양**: `base64url(JSON {e: 사번(emp_no), n: nonce, exp: 만료 유닉스 초, (v: 보기용 — 우리는 안 씀)})` + `.` + `base64url(HMAC-SHA256(앞부분, GW_EMBED_SECRET 원문 글자))`, 패딩 없음. 받는 쪽(`/gw/sso/consume`): 서명 비교 → exp 지났거나 **5분 넘게 남으면 거절** → 쿠키 `gw_nonce` 와 n 이 같을 때만 → 재직·승인 계정을 emp_no 로 찾아 세션 → 쿠키 지움(Path=/gw/sso) → `next` 가 `/gw` 안쪽일 때만 그리로(아니면 `/gw/`) + `gw_auth=1`. **그룹웨어 DB 에 안 씀** | 그룹웨어 `lib/worklog/embed-token.ts`, `app/sso/consume/route.ts`, works `routes/gw-handoff.ts`(2분 발급, nonce 16바이트 hex, 쿠키 httpOnly·Lax·Path=/gw/sso·2분) |
| **F5** | **works 용 /gw 배포를 그대로 빌릴 수 없음**: ① 돌려보내기 주소가 환경값 `GW_ERP_ORIGIN` 하나(works 주소)로 고정(`abs()`) → 우리 주소에서 열어도 handoff · consume 뒤에 **works 주소로 튕김**(iframe 이 works 로 넘어가면 아이폰은 쿠키가 안 실리고, `frame-ancestors 'self'` 로 막힘) ② 서버 액션 허용 주소(`allowedOrigins`)도 그 하나 → **우리 주소에서 [등록]·[카톡 전송] 이 막힘** ③ 확인증 열쇠 주석 "ERP 와 /gw 배포 **두 곳에만**" | 그룹웨어 `lib/base-path.ts`, `next.config.ts`, `proxy.ts go()` |
| F6 | **IT용 /gw 배포를 하나 더** 만들면(같은 저장소·같은 DB, 환경값 셋만 다름: `GW_BASE_PATH=/gw` · `GW_ERP_ORIGIN=<우리 주소>` · `GW_EMBED_SECRET=<새 값>`) 그룹웨어 **코드 수정 없이** 될 것으로 보임 — 바깥 주소를 쓰는 곳은 이 환경값을 읽는 `base-path.ts`·`proxy.ts`·`next.config.ts`·`sso/consume`·`sso/authorize` 뿐. 업무일지 **카톡 전송은 서버끼리 `ERP_API_BASE`(works 알림봇)** 로 가는 다른 환경값이라 그대로 works → IT 단톡방(우리 코드 아님) | 그룹웨어 `lib/worklog/kakao-report.ts`, grep `ERP_ORIGIN·IS_EMBED` |
| F7 | 그룹웨어가 우리 주소에 만들 쿠키: `worklog_session`(httpOnly·Lax·Path=/·**1시간**, 화면 이동마다 연장) · `worklog_view_as`(Path=/) · `active_space`(httpOnly·Path=/·1년) · `gw_nonce`(Path=/gw/sso·2분). 우리 쿠키(`__Host-it_session`·`it_who`·`__Secure-it_sso_state`·`it_ct_unlock`)와 **이름 안 겹침**. works 는 ERP 로그인·로그아웃 때 이 넷을 지움(`clearGwCookies`) | 그룹웨어 `lib/worklog/auth.ts`·`space-actions.ts`, works `gw-handoff.ts` |
| F8 | /gw 배포 응답 머리 `Content-Security-Policy: frame-ancestors 'self'` — 우리 주소 아래로 붙이면 'self' = 우리 주소라 **우리 화면 안에서만** 뜸(다른 사이트가 못 끼움) | 그룹웨어 `next.config.ts` |
| F9 | /gw 화면은 그룹웨어 자기 위 메뉴·왼쪽 메뉴를 숨기고 본문만(`data-embed`), 화면이 바뀌면 부모 창에 `postMessage({type:'gw:nav', path}, 같은 출처)` | 그룹웨어 `app/layout.tsx`, `EmbedNavReporter.tsx` |
| F10 | 업무일지 화면은 쓰던 글을 브라우저 localStorage 에 임시 저장(저장 실패 대비). **출처마다 따로**라 works 에서 쓰다 만 임시 글은 우리 화면에 안 보임(저장된 글은 같음) | 그룹웨어 `components/worklog/WorkLogPage.tsx` |
| F11 | 그룹웨어 세션 1시간(화면 이동만 연장) — 한 화면에서 1시간 넘게 쓰다 [등록]하면 401 "새로고침" (works 도 같음, F10 임시 저장이 글을 지킴) | 그룹웨어 `proxy.ts` SESSION_IDLE_SEC |
| F12 | **그룹웨어 GitHub main 마지막 커밋 = 12-10** — IT 양식 조각(`it`)이 코드에 아직 없음(`FORM_SLUGS` = mgmt·sales·basic). works 12-15 커밋은 "IT 양식 카톡"을 받으므로 **실제 배포된 그룹웨어는 더 새것** → 우리가 읽은 코드와 실제가 다를 수 있음(§11 질문 ①) | `git log` 두 저장소 |
| F13 | 우리 쪽 사번: 그룹웨어 SSO userinfo 의 `empNo` = 그룹웨어 `worklog_users.emp_no`(consume 이 찾는 열쇠와 같은 값). 우리 쿠키엔 없고 **`it_auth_sessions.emp_no`(SQL 42 — 됨)에만**, 쿠키의 `sid` = 그 표 `id`. 이 표를 읽고 쓰는 파일은 `lib/auth/sessionStore.ts` 한 곳. 사번 없는 계정은 `''` | `lib/auth/groupware.ts`, `sessionStore.ts`, `supabase/README.md` 42 |
| F14 | 우리 문지기: 기본 잠금, `Next-Action` 머리면 어느 주소든 로그인 필요(G7), matcher 는 **맨 앞** `_next/static/` 만 뺌 → `/gw/_next/static/*` 도 문지기를 지남. 막을 때 화면은 307 `/login` — 그런데 **`/login` 은 `X-Frame-Options: DENY`** → iframe 안에서 로그인 화면으로 보내면 빈 칸 | `middleware.ts`, `lib/auth/rules.ts` |
| F15 | 위 메뉴 8개 — 1280 에서 로그인 이름 칸까지 넣고 **71px 남음** → 탭 하나 더는 넘칠 우려 | CLAUDE.md 공지 절 "위 메뉴 8개" |
| F16 | 우리 `next.config.mjs` 에 rewrites 없음, `vercel.json` 엔 regions·crons 만. Next 15 rewrites 는 **빌드 때** 계산 → 목적지를 환경값으로 두면 저장소에 주소가 안 남음(배포 결과물에만). 환경값이 비면 넘겨주기 없음(= 기능 꺼짐), 키 파일 없는 PC 빌드도 그대로 통과 | `next.config.mjs` |
| F17 | 조사 중에 다른 작업(PC 세대·교체 검토)이 `components/Shell.tsx`·`app/globals.css`·`lib/manual/index.ts`·`CLAUDE.md` 를 고쳐 커밋함(c2f02a7) → 작업 시작 전 `git pull --rebase` 하고 같은 날 같은 파일을 겹쳐 고치지 않게 | `git log` |

---

## 3. 방식 비교

| 안 | 어떻게 | 좋은 점 | 나쁜 점 | 판단 |
|---|---|---|---|---|
| **A. 같은 화면 띄우기** | 그룹웨어 업무일지 화면을 우리 화면 안(iframe)에, 우리 주소 `/gw` 아래로 넘겨 붙임(works 와 같은 길) + 우리가 사번 확인증을 줘서 다시 로그인 안 함 | **사본 없음**(글·작성 현황·카톡·통계·팀 일지 그대로), 그룹웨어가 양식을 고치면 바로 반영, 우리 쪽 저장 0 | 그룹웨어 쪽 설정 일 필요(F5·F6), 한 집 신뢰(Q2), 화면 모양은 그룹웨어 것 | **추천** |
| B. 링크만 | "업무일지 ↗" 단추 → 새 창으로 ERP 업무일지 | 오늘 바로, 그룹웨어 일 0 | works 로 넘어감(요청과 반대), 핸드폰은 앱 밖 브라우저로 나가고 ERP 로그인 따로, works 주소를 환경값으로 또 둬야 함 | 그룹웨어 쪽 준비가 늦으면 임시로만 |
| C. 우리가 새로 만들기 | 우리 DB 에 업무일지 표·화면 | 화면을 우리 마음대로 | **글이 두 곳**(사용자가 싫어함), 작성 현황·카톡·통계·팀 일지·평가가 갈라짐, 양식이 바뀌면 두 번 고침 | 비추천 |
| D. 그룹웨어 API 로 우리 화면 | 그룹웨어가 읽기·쓰기 창구를 열고 우리가 화면을 다시 만듦 | 우리 화면 모양 | 그룹웨어 쪽 큰 일 + 화면 두 벌(양식 바뀔 때마다 둘 다) | 비추천 |
| E. 그룹웨어 원래 주소를 iframe 에 | 다른 사이트를 그대로 끼움 | 일 0 | 다른 사이트 iframe 은 로그인 쿠키가 안 실림(아이폰·사파리), `frame-ancestors` 막힘, 옛 주소가 ERP 로 튕김 | **안 됨** |

---

## 4. 결정 표 (추천 — 사용자 답이 오면 바뀜)

| # | 결정 |
|---|---|
| **WL1** | 방식 A. 데이터는 그룹웨어 DB 한 곳 — **우리 앱은 업무일지 글을 읽지도 저장하지도 않음**(화면만 띄움). |
| **WL2** | 그룹웨어 쪽 = **IT용 /gw 배포 하나 더**(F6, 코드 0). 그 배포의 `GW_EMBED_SECRET` 은 **새 값**(IT 웹앱과 그 배포에만) — works 값과 같게 하지 않음(새도 works 쪽은 안전, 바꿀 때 서로 안 엮임). |
| **WL3** | 넘겨주기 = `next.config.mjs` `rewrites()` — 목적지 = 환경값 `GW_EMBED_URL`(IT용 그룹웨어 배포 주소). 검사: `https` · 사용자/비밀번호/포트/`?`/`#` 없음 · 경로 `''`/`/` 만(규칙은 `lib/auth/groupware.ts checkGroupwareUrl` 과 같게 — `.mjs` 라 TS 를 import 못 해 몇 줄 직접). 통과하면 `/gw` → `<주소>/gw`, `/gw/:path*` → `<주소>/gw/:path*` 두 줄, 아니면 빈 목록(기능 꺼짐 + 빌드 로그에 주소 없이 한 줄). **`/gw` 는 그룹웨어 자리 — 우리 화면 주소로 쓰지 말 것.** |
| **WL4** | 확인증 창구 = **`GET /api/gw-handoff`**(그룹웨어가 이 주소를 고정으로 부름 — 이름 못 바꿈). 순서: ① 스위치 `WORKLOG_EMBED_ENABLED` + `GW_EMBED_SECRET` 32자 이상 → 아니면 503 ② `Sec-Fetch-Site` 가 있으면 `same-origin`·`none` 만(다른 사이트에서 끌어온 요청 거절) ③ **`getSessionUser()` 가 진짜 사람일 때만 — `AUTH_MODE` 와 상관없이**('test' 에서도 사람 없으면 거절 — `requireUser`/`requireApiUser` 는 'test' 에서 null 을 통과시키므로 쓰지 말 것) ④ `sessionStore` 새 함수로 그 `sid` 줄을 읽어 `sub` 같음 · 끊김(revoked_at) 없음 · 기간 안 · `emp_no` 비지 않음 ⑤ `next` 검사(`/gw` 또는 `/gw/…`, `//`·`\`·`..`·제어문자 없음, 512자 — 아니면 `/gw/`) ⑥ nonce 16바이트 hex ⑦ 확인증 `{e, n, exp: 지금+120초(정수)}` — **`v` 는 절대 안 넣음**, 서명은 **비밀 원문으로 HMAC-SHA256**(우리 `token.ts` 의 HKDF 열쇠를 쓰면 그룹웨어가 못 읽음 — base64url 인코딩만 재사용) ⑧ `gw_nonce` 쿠키(httpOnly · Secure · Lax · **Path=/gw/sso** · 120초) + 303 `Location: /gw/sso/consume?token=…&next=…`(상대 주소). 응답 전부 `Cache-Control: no-store` · `Referrer-Policy: no-referrer`. 로그 `[worklog] handoff code=… ms=…` 만(사번·이름·확인증·nonce 금지). |
| **WL5** | handoff 실패 화면 = iframe 안에 뜨는 **짧은 HTML**(글은 고정 글자만 — 사람 값 안 넣음). 로그인 필요 글엔 `<a target="_top" href="/login?next=/worklog">`. 글: 꺼짐 "업무일지 연결을 준비 중이에요" · 다른 사이트 "IT 웹앱 화면 안에서만 열 수 있어요" · 사람 없음 "IT 웹앱에 로그인해 주세요 [로그인]" · 기록 줄 없음/끊김 "위 오른쪽 ⏻ 로 로그아웃한 뒤 다시 로그인해 주세요"(로그인된 채로는 `/login` 이 바로 돌려보내서 — G26) · 사번 빈칸 "그룹웨어 계정에 사번이 연결돼 있지 않아요. 그룹웨어 관리자에게 알려 주세요" · DB 실패 "잠시 뒤 다시 해 주세요(코드 …)". |
| **WL6** | 문지기(§7 표): `GET /api/gw-handoff` 는 **공개 목록에 넣음**(라우트가 스스로 사람 확인 — 로그인 안 된 사람에게 401 JSON 대신 iframe 안 안내 글을 보여 주려고). `/gw/*` 는 **로그인 필요 그대로**('on' 에서). 다만 막을 때: `/gw/api/*` → API 와 같은 401 JSON, 그 밖 `/gw/*` 화면 → 307 `/login` 대신 **401 짧은 HTML("로그인이 끝났어요 [다시 로그인]" target=_top)**(F14 — iframe 안 `/login` 은 빈 칸). matcher 에서 `gw/_next/static/` 빼기(그룹웨어 공개 파일 — 속도). `safeNext` 는 `/gw…` 를 받으면 `/worklog` 로(로그인 뒤 우리 틀 없이 그룹웨어 맨 화면이 뜨지 않게). |
| **WL7** | 그룹웨어 쿠키 지우기 = 이름 목록 한 곳(`lib/auth/rules.ts` — `worklog_session`·`worklog_view_as`·`active_space` Path=/ · `gw_nonce` Path=/gw/sso). 지우는 때: **`/auth/logout`** · **`/auth/callback` 성공(새 사람)** · 문지기가 'on' 에서 막을 때(`clearLoginCookies` 옆, 있을 때만). 우리 서버 코드는 이 쿠키 값을 **읽지도 로그에 남기지도 않음**(Path=/ 라 우리 요청에도 실려 옴). |
| **WL8** | 화면 `/worklog?p=<그룹웨어 안쪽 주소>` — `p` 는 `/worklog` 로 시작 · `//`·`\`·`..`·제어문자 없음 · 300자 · `/worklog/login`·`/worklog/logout` 아님, 아니면 `/worklog`(그룹웨어가 알아서 아침 브리핑/퇴근일지 고름 — 홈 단추 기본값). iframe `src = '/gw' + p`. |
| **WL9** | iframe: **sandbox 없음**(같은 출처라야 쿠키 — sandbox 에 allow-same-origin+allow-scripts 를 같이 주면 어차피 막는 힘이 없음), `title="업무일지"`, `allow="clipboard-write"`. 메뉴를 다시 눌러도 **안쪽이 같은 화면이면 새로 그리지 않음**(쓰던 글 보호 — works E-12 규칙과 같음), 다른 화면에 가 있을 때만 다시. `gw:nav` 는 `e.origin === location.origin && e.source === iframe.contentWindow` 이고 path 가 `/worklog` 로 시작할 때만 → `history.replaceState` 로 `?p=` 만 맞춤(서버 안 부름, 새로 고침해도 같은 화면). |
| **WL10** | 메뉴(Q3 추천): `SIDEBAR_SECTIONS` 에 '업무일지' 묶음(ITAS 다음) — 아침 브리핑 `/worklog?p=/worklog/f/it/morning` · 퇴근일지 `/worklog?p=/worklog/f/it/log` · 일지 조회 `/worklog?p=/worklog/history` · 내 통계 `/worklog?p=/worklog/stats`. `tabForPath('/worklog')` → **'홈'**(안 넣으면 '재고관리'로 칠해짐). 홈 맨 위 `[업무일지 쓰기]` → `/worklog`. 위 메뉴엔 안 넣음. 스위치가 꺼져 있으면 메뉴·단추 안 보임. |
| **WL11** | 스위치 `lib/worklog/config.ts WORKLOG_EMBED_ENABLED` — **처음 커밋 = false**. 켜는 커밋 = 그룹웨어 IT용 배포 + 우리 환경값 둘 + 사용자 승인 뒤. 비상 끄기 = false 한 줄(메뉴·handoff 멈춤 — 이미 열린 그룹웨어 세션은 최대 1시간 남음, 완전히 끊으려면 `GW_EMBED_URL` 을 지우고 재배포). |
| **WL12** | 핸드폰(≤640): 우리 제목 줄·여백을 빼고 위 막대 아래를 iframe 이 꽉 채움(높이 `100%` 계열 — `100vh` 금지, CLAUDE.md 홈 화면 앱 절), 아래 safe-area. 그룹웨어 안쪽만 스크롤(이중 스크롤 없음). "전체 화면으로" 같은 맨 위 창 이동은 **만들지 않음**(아이폰 홈 화면 앱엔 뒤로 가기가 없어 갇힘). |
| **WL13** | 우리 쪽 저장 0 · SQL 0 · 외부 쓰기 0(시트·네이버·카톡 코드 변경 없음). `/worklog` 화면은 폴링 없음. |

---

## 5. 데이터 설계

- **새 표·SQL 없음.** 업무일지 글 · 작성 현황 · 통계 · 카톡 보낸 기록은 전부 그룹웨어 DB 한 곳(우리 보안 모델·RLS 해당 없음).
- **읽는 것 하나**: `it_auth_sessions` 의 한 줄(`id = 쿠키 sid`) — 칸 `sub, emp_no, expires_at, revoked_at` 만. 새 함수는 `lib/auth/sessionStore.ts`(이 표를 읽는 유일한 파일) 안에 `readEmbedIdentity(sid, sub)` → `{ ok, empNo } | { ok:false, code: 'no_row'|'revoked'|'expired'|'no_emp'|'no_table'|'error' }`. 표 없음 판정은 지금처럼 42P01/PGRST205 만. 사번 값은 돌려주기만, 로그엔 code 만.
  - 사번은 쿠키에 안 넣음(로그인 설계 G10 그대로 — 쿠키 모양을 바꾸면 모두 다시 로그인).
  - 로그인 직후 `after()` 로 쓰는 기록 줄이 아직 없을 수 있음(1초 안) → `no_row` 면 0.5초 뒤 **한 번만** 다시 읽음.
- **쿠키** (우리 주소에 생기는 것 — 우리가 만드는 건 `gw_nonce` 하나):

| 이름 | 누가 | 경로 | 수명 | 우리가 지우는 때 |
|---|---|---|---|---|
| `gw_nonce` | 우리 `/api/gw-handoff` | `/gw/sso` | 120초 | 그룹웨어 consume 이 씀·지움 / 로그아웃·로그인 |
| `worklog_session` | 그룹웨어 consume·문지기 | `/` | 1시간(연장) | 로그아웃 · 새 로그인 · 'on' 문지기 막을 때 |
| `worklog_view_as` | 그룹웨어 | `/` | 8시간 | 같음 |
| `active_space` | 그룹웨어 | `/` | 1년 | 같음 |

- **환경값(이름만 — 값·주소는 화면·대화·커밋에 쓰지 말 것, 두 분 합의 뒤 한 사람이 넣음)**:
  - 우리 Vercel: `GW_EMBED_URL`(IT용 그룹웨어 /gw 배포 주소 — https 출처만, **빌드 때 읽힘 → 넣거나 바꾸면 재배포**, 읽는 곳 `next.config.mjs` 한 곳) · `GW_EMBED_SECRET`(확인증 열쇠, 32자 이상 무작위, IT용 그룹웨어 배포와 **같은 값**, 읽는 곳 `lib/worklog/handoff.ts` 한 곳).
  - 그룹웨어 IT용 배포(그룹웨어 쪽이 넣음): `GW_BASE_PATH=/gw` · `GW_ERP_ORIGIN=<우리 운영 주소>` · `GW_EMBED_SECRET=<위와 같은 새 값>` + 나머지는 지금 works 용 /gw 배포와 같게.
  - 열쇠 값 만들기: 한 사람이 자기 PC 에서 무작위 48자를 만들어 **클립보드로만** 옮겨 두 곳에 넣음(팀장이 화면에 안 찍히는 한 줄 명령을 줌). 그룹웨어 담당에게는 메신저 비밀 대화 등으로 따로.

---

## 6. 화면 흐름

**PC**
1. 왼쪽 메뉴 `업무일지 › 아침 브리핑`(또는 홈 맨 위 `[업무일지 쓰기]`).
2. 오른쪽 본문 전체에 그룹웨어 아침 브리핑 — 그날 처음이면 1~2초 "연결 중"(뒤에서 확인증 → 그룹웨어 로그인), 로그인 화면은 안 뜸.
3. 그룹웨어 단추 그대로 [등록] · [카톡 전송](→ works 알림봇 → IT 단톡방 — 예전과 같은 길).
4. `퇴근일지` · `일지 조회` · `내 통계` 메뉴로 옮김(쓰던 화면을 다시 누르면 그대로 — 글 안 날아감).
5. 위 오른쪽 ⏻ → 우리 로그아웃 + 업무일지 로그인도 끊김.

**핸드폰(홈 화면 앱)**
1. 홈 `[업무일지 쓰기]` 또는 ☰ 서랍 → `업무일지`.
2. 위 막대 아래 전부가 업무일지(우리 제목 줄 숨김) — 그룹웨어 화면 안에서 위아래로 밀어 씀.
3. 다른 메뉴는 ☰ 서랍으로.

**뒤에서 일어나는 일(처음 한 번)**
`/worklog` → iframe `/gw/worklog/f/it/morning` → (우리 문지기 통과) → IT용 그룹웨어 배포: 그룹웨어 세션 없음 → 307 `<우리 주소>/api/gw-handoff?next=…` → 우리: 로그인 사람 확인 · 사번 읽기 · 확인증 + `gw_nonce` → 303 `/gw/sso/consume?token=…` → 그룹웨어: 확인 · `worklog_session` → 307 `/gw/worklog/f/it/morning?gw_auth=1` → 화면. 그 뒤 1시간은 바로.

---

## 7. 문지기 예외 표에 더할 줄 (로그인 설계 `docs/tasks/2026-12-11-groupware-login.md` §4 · §15 에도 같이)

| 주소 | 방법 | 로그인 없이 | 이유 | 자체 보호 |
|---|---|---|---|---|
| `/api/gw-handoff` | GET | ○(문지기는 통과) | iframe 안에서 401 JSON 대신 안내 글 | **라우트가 스스로 진짜 사람 확인(시험 모드에서도)** · Sec-Fetch-Site · 스위치 · 열쇠 |
| `/gw/_next/static/*` | — | ○(matcher 제외) | 그룹웨어 공개 파일 | 그룹웨어 자기 주소에서도 공개 |
| `/gw/*` 그 밖 | 모두 | ✕('on') | 업무일지 | 막을 때 `/gw/api/*` = 401 JSON, 화면 = 401 짧은 HTML(맨 위 창 로그인 링크). 그룹웨어 자기 문지기도 따로 막음 |

- `Next-Action` 머리는 `/gw` 에서도 G7 그대로(그룹웨어 저장 단추 = 서버 액션 → 'on' 에선 우리 로그인 필요 — 맞음).
- 지금 'test' 에서도 안전: `/gw/*` 가 열려 있어도 그룹웨어 세션은 handoff(진짜 사람만)를 거쳐야만 생김.

---

## 8. 작업 분해 (파일 주인 한 명씩 — 겹치지 않게)

**⓪ 그룹웨어 쪽(사용자 → 그룹웨어 담당, §11 글)** — 우리 코드보다 먼저 보내 둠. 우리 ① 은 기다리지 않고 스위치 끈 채 진행 가능.

**①-a developer (어려운 부분 — model: opus)** — 문지기·확인증
- `lib/worklog/config.ts`(새) — `WORKLOG_EMBED_ENABLED = false`, 환경값 이름 상수, 시간 숫자(120초·512자). import 없음.
- `lib/worklog/rules.ts`(새, **import 없는 순수**) — `safeGwNext`(WL4 ⑤) · `safeWorklogPath`(WL8) · `isWorklogNavMessage`(WL9 검사) · 확인증 본문 만들기(JSON → base64url — 서명 빼고). 화면·서버 공용.
- `lib/worklog/handoff.ts`(새, server-only) — `GW_EMBED_SECRET` 읽는 **유일한 곳**, Web Crypto HMAC(원문 열쇠), nonce.
- `app/api/gw-handoff/route.ts`(새) — WL4·WL5 순서 그대로, `dynamic='force-dynamic'`, nodejs.
- `lib/auth/sessionStore.ts` — `readEmbedIdentity` 추가(§5).
- `lib/auth/rules.ts` — `isPublicRequest` 에 GET `/api/gw-handoff`, `requestKind` 에 `/gw/api` → api, `isEmbedPath`, `safeNext` 의 `/gw` → `/worklog`, 그룹웨어 쿠키 목록 + 지우기용 모양(WL7).
- `middleware.ts` — matcher `gw/_next/static/` 제외, `/gw` 화면 막기 = 401 HTML, 막을 때 그룹웨어 쿠키도 지움.
- `app/auth/logout/route.ts` · `app/auth/callback/route.ts` — 그룹웨어 쿠키 지우기(WL7).
- `next.config.mjs` — `rewrites()`(WL3).
- `docs/tasks/2026-12-11-groupware-login.md` §4·§15 — 줄 추가(§7 표).

**①-b ui-designer** — 화면(①-a 와 파일 안 겹침, ①-a 의 `lib/worklog/rules.ts`·`config.ts` 는 import 만)
- `app/worklog/page.tsx`(새 — Shell, activeMenu 는 `p` 로 고름) · `components/worklog/WorklogFrame.tsx`(새, 'use client' — WL8·WL9·WL12, "연결 중" · "안 열리면 🔄 다시" 띠 · 스위치 꺼짐이면 "준비 중" 안내).
- `components/Shell.tsx` — `SIDEBAR_SECTIONS` '업무일지' 묶음 · `tabForPath('/worklog')` → '홈' · activeMenu 타입(**F17 — 시작 전 pull, 같은 날 다른 사람이 Shell 을 고치면 기다림**).
- `app/home/page.tsx` — 맨 위 `[업무일지 쓰기]`(스위치 켜졌을 때만).
- `app/globals.css` — `.wl-*`(PC 규칙은 핸드폰 블록 **앞**, 핸드폰은 블록 끝 — CLAUDE.md 핸드폰 화면 절).
- `lib/manual/docs/worklog.ts`(새) + `lib/manual/index.ts` ORDER — 글은 그룹웨어에 저장(works 와 같은 글) · 카톡은 그룹웨어 [카톡 전송] 단추(우리 앱 아님) · 한 화면 1시간 넘게 쓰면 [등록] 전에 글 복사 · 공용 PC 는 ⏻.

**①-c qa-checker**
- `tsc` · **키 파일 없이** `npm run build`(rewrites 빈 목록으로 통과) · `lib/worklog/rules.ts` 순수 함수 Node 시험(저장소 밖 스크래치) — 특히 `safeGwNext`(`//x`, `/gw/../`, `/gwx`, `%2F%2F`, 긴 글).
- **확인증 맞물림 시험**: 우리 함수로 만든 확인증을 그룹웨어 `verifyEmbedToken` 과 **같은 계산**(스크래치에 그 알고리즘을 옮겨 적음)으로 풀어 e·n·exp 가 나오는지, 틀린 열쇠·만료·5분 넘음이 거절되는지.
- 문지기 표(§7) — 'test' 머리 `x-it-auth`, `gateDecision` 단위 시험.
- 비밀값·주소 grep(커밋할 파일에 vercel.app 주소·열쇠 글자 0), 로그 문구에 사번·확인증 없음, `/api/gw-handoff` 응답에 사람 값 없음.
- 화면(스위치 켠 뒤 배포에서): 1920 · 1280 · 390 — 위 메뉴 넘침 없음(탭 안 늘었는지), 왼쪽 메뉴 묶음, iframe 꽉 참·이중 스크롤 없음, 핸드폰 서랍에 '업무일지'.

**② 켜기(팀장)** — 그룹웨어 IT용 배포 주소를 받고 우리 환경값 둘이 들어간 뒤: 재배포 → `/gw/` 가 그룹웨어로 넘어가는지(로그인 없이 빈 응답 아님) 확인 → `WORKLOG_EMBED_ENABLED = true` 커밋(**사용자 승인 뒤**) → §10 시험을 사용자와 같이.
- 끝에 `lib/releases.ts` 맨 위 · CLAUDE.md 새 절(§13 초안).

**안 부르는 직원**: db-schema·sql-review(SQL 없음) · integration-rules(우리 코드는 시트·네이버·카톡에 안 씀 — 업무일지 카톡은 그룹웨어 → works 알림봇 길, 우리 변경 0). 대신 **팀장이 ①-a diff 를 직접**(로그인 경계 코드).

---

## 9. 위험 · 예외

| # | 위험 | 대응 |
|---|---|---|
| R1 | 그룹웨어 쪽이 준비 안 되면 못 씀(외부 의존) | 우리 코드는 스위치 끈 채 먼저 배포, 메뉴 안 보임. 오래 걸리면 임시로 방식 B(링크) — 사용자에게 다시 물음 |
| R2 | **한 집 신뢰**(Q2): 그룹웨어 화면 JS 가 우리 주소에서 돌아 로그인한 사람 이름으로 우리 서버 액션·API 를 부를 수 있고 `it_who`·localStorage·부모 창을 볼 수 있음(반대도) | works 와 같은 조건 · 우리 세션 쿠키는 httpOnly(값은 못 훔침) · 우리 localStorage 엔 비밀 없음(이름 기억 정도) · **그룹웨어 화면은 이 메뉴에서만 띄움**. 같은 출처 안에서 막는 확실한 방법은 없음(sandbox 를 걸면 그룹웨어 로그인이 안 실림) — 그래서 사용자 동의 |
| R3 | `GW_EMBED_SECRET` 이 새면 누구 사번으로든 IT용 그룹웨어 배포에 들어갈 수 있음 | Vercel 에만 · 읽는 파일 한 곳 · 로그·화면 0. 바꾸는 법 = 새 값을 우리·그룹웨어 IT용 배포 **둘 다** 넣고 둘 다 재배포(그 사이 업무일지만 "준비 중"). works 값과 달라서 works 는 영향 없음 |
| R4 | 공용 PC 에서 사람 바뀜 → 앞사람 업무일지 | WL7(로그아웃·새 로그인·막을 때 지움). works 와 같은 방식 |
| R5 | 한 화면에서 1시간 넘게 쓰다 [등록] → 그룹웨어 401(F11) | 그룹웨어 동작(works 도 같음) — 그룹웨어 임시 저장(F10)이 글을 지킴, 설명서에 안내. 필요하면 그룹웨어에 "쓰는 중 연장" 부탁(§11 ⑥, 선택) |
| R6 | 사번을 못 찾음(기록 줄 없음·DB 실패·사번 빈칸·그룹웨어 계정 퇴사/미승인) | WL5 안내 글 + 0.5초 한 번 다시. 그룹웨어 쪽 거절(403)은 그룹웨어 글이 iframe 에 뜸 |
| R7 | 그룹웨어가 `/api/gw-handoff` 주소·확인증 모양·`gw_nonce` 경로를 바꾸면 깨짐 | §11 에 "바꿀 때 미리 알려 달라", §10 시험 줄. 깨지면 증상 = 로그인 반복·"확인 만료" |
| R8 | 그룹웨어 GitHub 이 실제 배포보다 옛것(F12) — 우리가 읽은 handoff·consume 이 실제와 다를 수 있음 | §11 ①: 최신을 올려 달라 또는 "12-10 판과 handoff·consume·embed-token 이 같은가" 확인. 켜기 전 시험에서 확인 |
| R9 | 핸드폰: 그룹웨어 입력칸 글자가 16px 미만이면 아이폰이 화면을 확대 · 그룹웨어 화면이 좁은 폭에 안 맞을 수 있음 | 390 시험 뒤 판단 — ① 같은 출처라 iframe 안에 우리 CSS 를 덧입힐 수 있음(입력칸 16px 정도만 — 넘치게 고치면 그룹웨어가 바꿀 때 깨짐) ② 그룹웨어에 부탁 |
| R10 | `GW_EMBED_URL` 은 빌드 때 읽힘 | 넣거나 바꾸면 재배포. 비면 넘겨주기 없음 = 꺼짐(빌드는 통과) |
| R11 | 'on' 에서 세션이 끝나면 iframe 안 `/login` 이 X-Frame-Options 로 빈 칸 | WL6(401 짧은 HTML + 맨 위 창 로그인 링크), 로그인 뒤 `/worklog` 로 |
| R12 | 그룹웨어 화면이 우리 주소를 지나가 Vercel 전송량·문지기 호출이 늘어남 | IT팀 몇 명 · 정적 파일은 matcher 제외 · 브라우저 캐시 — 작음. Supabase 전송량은 그룹웨어 쪽 몫(같은 일을 works 대신 우리로 할 뿐) |
| R13 | 그룹웨어 다른 메뉴(결재·메일 등)도 우리 주소 `/gw/…` 로 열릴 수 있음(Q4) | 그룹웨어 권한이 막음. 원하면 IT용 배포에서 업무일지만 열게(그룹웨어 쪽 설정) |
| R14 | 카톡 두 번? | 업무일지 [카톡 전송]은 그룹웨어 → works 알림봇 한 길(F6), 우리 outbox 코드와 무관 — 중복 없음. works 알림봇 끄기가 그대로 먹힘 |
| R15 | 그룹웨어 IT용 배포가 멈추면 iframe 에 Vercel 오류 화면 | `WorklogFrame` 위 작은 띠 "안 열리면 🔄 다시 · 계속 안 되면 ERP 에서" (자동 재시도 없음) |
| R16 | IT용 그룹웨어 배포에 cron(`vercel.json`)이 두 번 돌 수 있음(같은 저장소 새 프로젝트) | §11 ③ — 지금 works 용 /gw 배포와 같은 상태인지(basePath 때문에 404 로 안 도는지) 확인 부탁 |
| R17 | IT용 그룹웨어 배포에 Vercel 배포 보호(Deployment Protection)가 켜져 있으면 넘겨주기가 막힘 | §11 ② |
| R18 | 우리 운영 주소가 바뀌면 그룹웨어 `GW_ERP_ORIGIN` 도 다시 | 그룹웨어 로그인 허용목록과 같은 주의(CLAUDE.md 🔐) |
| R19 | 그룹웨어 쿠키(Path=/)가 우리 모든 요청에 실려 옴 | 우리 코드는 읽지 않음·로그 금지(WL7). 이름이 안 겹침(F7) — 우리 쿠키를 새로 만들 때 `worklog_`·`gw_`·`active_space` 피할 것 |
| R20 | 그룹웨어 사람 = 우리 로그인 사람인지 | 그룹웨어 세션은 우리 handoff(그 사람 사번)로만 생기고, 사람이 바뀌는 길(로그아웃·새 로그인)에서 지움 → 늘 같은 사람 |

---

## 10. 시험 방법

**스위치 끈 채(①-a·①-b 배포 직후)** — 메뉴·홈 단추 안 보임 · `/worklog` = "준비 중" · `/api/gw-handoff` = 503 안내 · 환경값 없으면 `/gw/x` = 우리 404 · 다른 화면·로그인 그대로(회귀).
**켠 뒤(사용자와 같이 — 쓰는 단추는 사용자가)**
1. PC 크롬(로그인된 창): `업무일지 › 아침 브리핑` → 그룹웨어 로그인 화면 없이 뜸 · works 에서 본 오늘 브리핑과 같은 글.
2. 퇴근일지 [등록] → works ERP 에서 열어도 같은 글(사본 아님 확인) · [카톡 전송] 1건 → IT 단톡방에 한 번만.
3. 일지 조회·내 통계 열림 · 같은 메뉴 다시 눌러도 쓰던 글 그대로 · 새로 고침 → 같은 화면(`?p=`).
4. ⏻ → 다른 사람으로 로그인 → 업무일지가 새 사람 것.
5. 비공개 창(우리 로그인 없음)에서 `/api/gw-handoff?next=/gw/` → "로그인해 주세요"('test' 에서도) · `/gw/sso/consume?token=아무거나` → 그룹웨어 401.
6. 다른 사이트에서 handoff 링크로 이동 → "IT 웹앱 화면 안에서만"(Sec-Fetch-Site).
7. 1920 · 1280 · 390 화면(넘침·겹침·이중 스크롤·서랍 메뉴), 안드로이드·아이폰 홈 화면 앱에서 입력칸 눌러 확대되는지.
8. ('on' 뒤) 점검용 크롬 창에서 세션이 끝난 상태로 업무일지 → iframe 안 "다시 로그인"(맨 위 창으로).
9. Vercel 로그에 `[worklog]` 줄만 — 사번·확인증·이름 없음.

---

## 11. 그룹웨어 담당에게 부탁 글 (초안 — 그대로 보내도 됨. 주소·열쇠는 따로 비밀 대화로)

> 안녕하세요, IT팀입니다. works ERP 의 「업무일지 · IT」 화면을 **IT 웹앱 안에서도 똑같이** 쓰고 싶어요(글은 그룹웨어 한 곳에 그대로 — 사본 안 만듭니다). works 가 쓰는 방식(/gw 를 같은 주소로 넘겨 붙이고, 사번 확인증으로 자동 로그인)을 그대로 따라 하려고 해요.
>
> works 용 /gw 배포는 돌려보내기 주소와 저장 허용 주소가 works 하나로 정해져 있어서, IT 웹앱에서 열면 works 로 튕기고 저장이 막혀요. 그래서 부탁드립니다.
>
> **① IT 웹앱용 /gw 배포를 하나 더** 만들어 주실 수 있을까요? 같은 저장소 · 같은 DB, 지금 works 용 /gw 배포와 환경값을 똑같이 하되 세 개만 다르게:
> - `GW_BASE_PATH` = `/gw`
> - `GW_ERP_ORIGIN` = IT 웹앱 운영 주소(따로 알려 드릴게요)
> - `GW_EMBED_SECRET` = **새 값**(works 값과 다르게 — IT 웹앱과 이 배포에만. 값은 비밀 대화로 맞춰요)
> - 업무일지 카톡이 지금처럼 works 알림봇으로 가도록 `ERP_API_BASE` 등은 works 용 /gw 배포와 같게 두시면 돼요.
>
> **② 그 배포의 주소**를 알려 주세요(IT 웹앱 Vercel 환경값에만 넣어요 — 저장소엔 안 적어요). 그 배포에 Vercel 배포 보호(Deployment Protection)가 켜져 있으면 꺼 주셔야 넘겨 붙일 수 있어요.
>
> **③ 확인 부탁**:
> - GitHub `firstoa-groupware` main 이 12-10 판이라 IT 양식(`/worklog/f/it/…`)이 안 보여요. 최신을 올려 주시거나, `/api/gw-handoff` 로 보내는 것 · `/gw/sso/consume` · 확인증 모양(`{e, n, exp}` + HMAC-SHA256, `gw_nonce` 쿠키 Path=/gw/sso, 5분 한도)이 12-10 판과 같은지 알려 주세요.
> - 같은 저장소로 새 프로젝트를 만들면 `vercel.json` cron 이 거기서도 도는지(works 용 /gw 배포와 같은 상태인지) 봐 주세요.
> - 이 주소 · 확인증 모양을 바꾸실 땐 미리 알려 주세요(IT 웹앱 쪽도 같이 고쳐야 해서요).
>
> **④ 알고 계셔 주셨으면 하는 것**: works 와 마찬가지로 IT 웹앱과 그룹웨어 화면이 **같은 주소(같은 출처)**에서 돌아요. IT 웹앱은 로그인한 직원 본인 사번으로만 확인증을 만들고(직원 화면으로 보기 `v` 는 안 씁니다), 로그아웃 · 새 로그인 때 그룹웨어 쿠키(`worklog_session` · `worklog_view_as` · `active_space` · `gw_nonce`)를 지워요.
>
> **⑤ (선택)** IT용 배포는 업무일지 화면만 열리게 막고 싶으시면 그렇게 해 주셔도 돼요. **⑥ (선택)** 한 화면에서 1시간 넘게 쓰면 저장 때 세션이 끝나 있는데, 쓰는 중에도 늘어나게 할 수 있으면 좋겠어요(works 도 같은 증상).

---

## 12. 하지 않을 것 (범위 밖)

- 업무일지를 우리 DB 에 따로 만들기·사본·거울(방식 C) · 업무일지 글을 우리 서버가 읽어 홈 카드에 띄우기("오늘 브리핑 썼나?" — 필요하면 그룹웨어 읽기 창구를 따로 부탁·설계).
- works 용 /gw 배포 · works 코드 · 그룹웨어 코드 고치기(이 저장소에서 다른 저장소에 쓰지 않음).
- 팀 일지 · 부서 대시보드 · 업무 브리핑(`/worklog/briefing`) 등 다른 그룹웨어 메뉴를 우리 메뉴에 넣기(Q4 에 따라 링크로 열리는 건 그대로).
- 그룹웨어 로그아웃 연동(그룹웨어 자체 세션·SSO 세션 끊기) — 우리 주소 쿠키만 지움.
- 위 메뉴 탭 추가 · 그룹웨어 화면 모양 바꾸기(R9 의 입력칸 글자 크기 덧입힘은 시험 뒤 필요할 때만).

---

## 13. CLAUDE.md 새 절 초안 (팀장이 다듬어 넣음 — 켠 뒤)

## IT 업무일지 (/worklog — 그룹웨어 업무일지 화면을 그대로) — 2026-12-15

설계 `docs/tasks/2026-12-15-it-worklog-embed.md`(맨 위 사용자 답 → WL1~WL13 → §7 문지기 표). 사용자 요청: works 「업무일지 · IT」(아침 브리핑·퇴근일지·조회·내 통계)를 works 에 안 들어가고 IT 웹앱에서. **글은 그룹웨어 DB 한 곳 — 우리 앱은 읽지도 저장하지도 않음**(사본 금지).
- 길 = works 와 같음: `next.config.mjs` rewrites `/gw`·`/gw/:path*` → **IT용 그룹웨어 /gw 배포**(환경값 `GW_EMBED_URL` — 빌드 때 읽힘, 비면 꺼짐) → `components/worklog/WorklogFrame.tsx` iframe(sandbox 없음 — 같은 출처라야 쿠키). **`/gw` 는 그룹웨어 자리 — 우리 화면 주소로 쓰지 말 것.** works 용 /gw 배포는 돌려보내기·저장 허용 주소가 works 하나라 못 빌림.
- 자동 로그인 = `GET /api/gw-handoff`(그룹웨어가 이 주소를 고정으로 부름): 진짜 로그인 사람만(**AUTH_MODE 와 상관없이** — requireUser 쓰지 말 것) → `sessionStore.readEmbedIdentity` 로 사번 → 확인증 `{e,n,exp+120}` HMAC-SHA256(**`GW_EMBED_SECRET` 원문 열쇠 — HKDF 아님**, 읽는 곳 `lib/worklog/handoff.ts` 한 곳, works 값과 다른 새 값) + `gw_nonce`(Path=/gw/sso) → `/gw/sso/consume`. `v`(보기) 안 넣음. 로그 code 만.
- 그룹웨어 쿠키(`worklog_session`·`worklog_view_as`·`active_space` Path=/, `gw_nonce` Path=/gw/sso)는 ⏻ 로그아웃 · 새 로그인 · 'on' 문지기가 막을 때 지움(목록 `lib/auth/rules.ts` 한 곳). 우리 코드가 그 값을 읽거나 로그에 남기지 말 것, 우리 새 쿠키 이름은 `worklog_`·`gw_` 피할 것.
- 문지기: `/api/gw-handoff` GET 공개(라우트가 스스로 확인), `/gw/*` 는 로그인 필요 — 막을 때 iframe 이라 `/login`(X-Frame-Options DENY) 대신 401 짧은 HTML + 맨 위 창 링크, `/gw/api/*` 는 401 JSON. matcher 에서 `gw/_next/static/` 뺌.
- 한 집 신뢰(사용자 동의 Q2): 그룹웨어 화면 JS 가 우리 출처에서 돎 — works 와 같은 조건. 그룹웨어 쪽이 handoff 주소·확인증 모양을 바꾸면 같이 고칠 것.
- 스위치 `lib/worklog/config.ts WORKLOG_EMBED_ENABLED`(메뉴·홈 단추·handoff). 비상 끄기 = false 한 줄(열린 그룹웨어 세션은 최대 1시간 — 완전히는 `GW_EMBED_URL` 지우고 재배포). 열쇠 바꾸기 = 우리·그룹웨어 IT용 배포 둘 다 같은 새 값 + 둘 다 재배포.
- 업무일지 카톡은 그룹웨어 [카톡 전송] → works 알림봇 → IT 단톡방(우리 outbox 목록과 무관).
- 화면 `/worklog?p=<그룹웨어 안쪽 /worklog…>`, 왼쪽 메뉴 '업무일지' 묶음, 홈 맨 위 단추, `tabForPath` → '홈', CSS `.wl-*`, 설명서 `worklog`.
