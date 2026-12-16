[기획실 도면우]

# 공지 메뉴 — 글·사진을 카톡방에 바로, 또는 매일·매주 예약으로 — 설계안 (2026-12-11)

작성: 기획실 도면우 · 상태: **사용자 답 받음(2026-12-14 "추천대로 해줘") — 구현 중**
크기: **큰 일**(새 표 3개 + 깨우는 장치 SQL 1블록 · 새 화면 2 · 새 파일 약 20 · 카톡 쓰기 새 길 1). "작은 일" 아님 — 직원 여럿이 파일을 나눠 동시에.
사용자 요청(2026-12-11 원문): "공지메뉴 하나 만들어줘 / 사진 올리고 카톡방에 올리거나 / 예약을 매일이나 매주 주기를 설정해서 가게할꺼야"

> **사용자 답(받으면 여기에 — 이 블록이 아래 본문보다 우선)**
> 2026-12-14 사용자 "추천대로 해줘" — Q1~Q4 전부 추천안.
> - Q1 카톡방: **공지마다 방을 고르되 코드 목록(`NOTICE_ROOMS`)만**. 새 방 이름은 아직 안 받음 → 처음 목록 = **카톡봇이 이미 들어가 있는 IT 방 넷**('! IT 출고' · '! IT 반출' · '! IT 입고' · '신)it접수 as' — 글자는 각 기능 상수와 같게). 다른 방은 사용자가 이름(글자 그대로)을 주고 봇을 초대하면 목록에 한 줄씩 더함(카톡 켜기 전에 다시 물음).
> - Q2 사진: **"📷 사진 n장 보기" 링크**(봇은 글만). 링크 공개·사진을 바꾸면 예전 링크도 바뀜 — 알고 고름.
> - Q3 반복·공휴일: **[매일] [평일] [요일 고르기] [한 번]** + 시각 하나, 공휴일 자동 건너뛰기 없음 → [다음 한 번 건너뛰기].
> - Q4 깨우는 장치·켜는 순서: **Supabase pg_cron + pg_net + Vault**(순서표 43·44). 켜는 순서 = 화면 배포(카톡 끔) → 로그인 값·그룹웨어 허용목록 → '지금 보내기' 켬 + 시험 1건 → 44번·Vault·CRON_SECRET → '예약' 켬 + 5분 뒤 시험 1건. 켜는 커밋은 그때마다 사용자 승인 + integration-rules.

---

## 맨 위 — 쉬운 말 요약

- 왼쪽·위 메뉴에 **'공지'** 가 생깁니다. 공지 하나 = **제목 + 글 + 사진(선택) + 보낼 카톡방**.
- 두 가지로 보냅니다.
  1. **지금 보내기** — 미리 보기를 보고 [📨 지금 보내기] 한 번.
  2. **예약** — [매일] [평일] [요일 고르기] [한 번(날짜)] 중 하나 + 시각(예: 09:00). 켜 두면 그 시각마다 저절로 갑니다. 끄기·다음 한 번 건너뛰기·끝나는 날 정하기 가능. 화면에 **"다음 보낼 때: 12/15(월) 09:00"** 이 늘 보입니다.
- **사진은 카톡 글 맨 아래 "📷 사진 n장 보기" 링크**로 갑니다(지금 출고·반출·입고·ITAS 보고와 같은 방식). 지금 카톡봇은 글만 보낼 수 있어서 사진 자체를 카톡방에 올리려면 봇 쪽을 고쳐야 합니다(Q2).
- 정해진 시각에 저절로 보내려면 **앱을 깨워 줄 장치**가 필요합니다. Vercel 무료 예약은 하루 1번뿐이라 못 씁니다. **추천 = Supabase 안의 예약 기능(무료)** — 1분마다 "지금 보낼 공지가 있나"만 보고, 있을 때만 앱을 깨웁니다(시각 오차 1분 안). 설정은 한 사람이 SQL 실행 + 값 2개 넣기(Q4).
- 같은 회차는 **딱 한 번만** 갑니다(두 번 깨워도). 늦게 깨면 30분 안이면 보내고, 그보다 늦으면 안 보내고 "놓침"으로 남깁니다(밤새 멈췄다가 아침에 몰아서 가지 않게).
- 실패하면 저절로 다시 보내지 않습니다 — [🔁 다시 보내기]. 갔는지 모를 때(시간 초과 등)는 카톡방을 보고 [확인함] — 반출·입고·ITAS 보고와 똑같은 규칙.
- **(2026-12-16 사용자 요청으로 바뀜 — 로그인 보류라 로그인 없이 `쓰는 분 이름`만 적고 씀. AUTH_MODE 'on' 이면 저절로 다시 로그인한 사람만. 아래 NT3·§16 N1 도 같이 바뀜)** 처음 안: 공지는 **로그인한 사람만** 쓰고 보냅니다(주소만 알면 누구나 회사 카톡방에 글을 올리는 걸 막으려고). 보낸 사람 이름 = 로그인 이름.
- 처음 배포는 **카톡 끔** — 화면·사진·예약 저장·미리 보기·[📋 글 복사]만. 사용자 승인 뒤 '지금 보내기'를 켜고, 그다음 깨우는 장치를 설치하고 '예약'을 켭니다.

## 사용자에게 물을 것 (추천안 먼저 — 네 개)

**Q1. 어느 카톡방에 보낼까요?**
- 추천: 공지마다 **방을 고르게** 하되, 고를 수 있는 방은 **미리 정한 목록만**(방 이름이 한 글자만 틀려도 안 가고, 아무 방에나 보내는 걸 막으려고). 처음 목록에 넣을 방 이름을 **글자 그대로**(띄어쓰기·괄호·느낌표까지) 알려 주시고, 카톡봇을 그 방에 초대해 주세요.
- 첫 시험은 그 방에 "[시험]" 글 1번(시험용 방이 따로 있으면 그 방도 목록에 넣어 두고 거기서 먼저).
- 참고 — 지금 쓰는 방: '! IT 출고' · '! IT 반출' · '! IT 입고' · ITAS 처리 보고 방. 이 방들도 목록에 넣을 수 있어요.

**Q2. 사진은 "📷 사진 n장 보기" 링크로 보내도 될까요?**
- 추천: **링크**. 지금 카톡봇은 글만 보냅니다(우리 코드 `lib/kakaoBot.ts` 머리에도 "이미지 첨부는 지원하지 않음 — 봇은 텍스트만"). 사진 자체를 올리려면 봇을 관리하는 쪽이 봇을 고쳐야 해서 이번엔 안 합니다.
- 알아 두실 것: 링크는 **주소를 아는 사람은 로그인 없이** 볼 수 있어요(다른 보고 사진과 같음). 고객 정보·비밀번호가 보이는 사진은 올리지 마세요. 사진을 나중에 바꾸면 **예전에 보낸 카톡의 링크에서도 바뀐 사진**이 보여요.

**Q3. 반복은 어떻게 고를까요? 공휴일엔?**
- 추천: **[매일(주말 포함)] [평일(월~금)] [요일 고르기] [한 번(날짜)]** 넷 + 시각 하나.
- 공휴일은 **저절로 건너뛰지 않음**(공휴일 목록을 해마다 손으로 넣어야 해서) — 대신 [다음 한 번 건너뛰기] 단추(공휴일 전날 누르면 됨). 공휴일 자동 건너뛰기가 꼭 필요하면 2단계로.

**Q4. 정해진 시각에 저절로 보내는 '깨우는 장치'를 Supabase 예약 기능으로 해도 될까요? (켜는 순서 포함)**
- 추천: **Supabase 예약 기능(pg_cron — 무료, 이미 쓰는 Supabase 안)**. 비교는 아래 §3.
- 하실 일(한 사람이): ① SQL 두 개(순서표 43·44번) 실행 ② Supabase 'Vault'(비밀값 보관함)에 값 2개 넣기 — 우리 앱 주소, 비밀값 ③ Vercel 에 `CRON_SECRET` 이 없거나 값을 아는 사람이 없으면 새로 하나(두 분 합의 뒤 한 사람 — 넣으면 기존 네이버 동기화 예약도 같이 잠겨 더 안전해짐).
- 켜는 순서: 화면 배포(카톡 끔) → 공지 써 보기 → **'지금 보내기' 켬 + 시험 1건 같이** → 깨우는 장치 설치(43·44번 + 값) → **'예약' 켬 + 5분 뒤 예약으로 시험 1건 같이**.
- 유료(Vercel Pro 월 20달러)는 필요 없어요. GitHub 예약 실행은 무료지만 10~30분씩 늦는 일이 잦아 비추천.

## 정해 둔 것 (바꾸고 싶으면 말해 주세요)

| 무엇 | 정한 값 | 이유 |
|---|---|---|
| 공지 하나 | 방 하나 · 예약 하나 | 두 방·두 시각이면 [📄 복사해서 새 공지](글·방만 복사, 사진은 다시) |
| 예약 때 나가는 글 | **보낼 그 순간의 글** | 고치면 다음 회차부터 바뀐 글. 화면에 "예약은 보낼 때의 글이 나가요" |
| 글 길이 | 제목 40자 · 본문 1,000자 · 카톡 한 번 전체 1,500자 | 카톡은 500자쯤부터 '전체보기'로 접힘. ITAS 보고와 같은 상한 |
| 사진 | 공지 하나에 10장 · 장당 2MB | 화면이 긴 변 1600px 로 줄여 올림(다른 사진과 같음) |
| 시각 | 06:00~22:00, 1분 단위 | 한밤 카톡 막기 |
| 늦게 깨면 | 30분 안 = 보냄 · 넘으면 안 보냄 + "놓침" 기록 | 아침 9시 공지가 오후에 가면 헷갈림 |
| 하루 한도 | 전체 30건(바로+예약) · 공지 하나 '지금 보내기' 하루 5번 · 같은 공지 10분 안 다시 보내기 = 한 번 더 확인 | 실수·고장으로 카톡방이 도배되지 않게 |
| 켜진 예약 | 최대 20개 | 같은 이유 |
| 지우기 | 없음 — **보관**(예약도 꺼짐). 보낸 카톡의 사진 링크는 계속 열림 | 다른 보고와 같음 |
| 이름 | 로그인 이름(서버 세션) — 적는 칸 없음 | 공지는 로그인한 사람만 |
| '보냄'의 뜻 | 카톡봇 대기열에 넣음 | 봇이 꺼져 있으면 늦게 감 → 홈 '카톡 발송 대기' 칸에 보임 |

---

## 1. 한 줄 목표 · 쓰는 사람

- **목표**: IT팀이 공지(글 + 사진)를 정해 둔 카톡방에 **지금 바로** 또는 **매일·평일·요일·한 번 예약**으로 보내고, 보낸 기록·실패·모름을 한 화면에서 본다.
- **쓰는 사람**: PC(공지 쓰기·예약 짜기·기록 보기) + 핸드폰 홈 화면 앱(현장에서 사진 찍어 바로 보내기, 예약 끄기·건너뛰기).

## 2. 조사 결과 — 이미 있는 것과 재사용·확장 지점

비슷한 기능: **없음**(grep '공지'·notice — 확인서·외부AS 문구뿐. 홈 피드백 게시판 `it_feedback` 은 내부 글이라 다름). 그래서 새 메뉴 — 단, **카톡·사진·앨범·로그인·폴링은 전부 기존 길을 그대로** 따름.

| 무엇 | 이미 있는 곳(파일:함수) | 이번에 |
|---|---|---|
| 카톡 넣기 | `lib/messengerOutbox.ts enqueueOutbox` — INSERT 1줄·8초·재시도 0·`outboxMaybeQueued` 판정 | **그대로 부름**(새 부르는 곳 1개 → 머리 주석 목록·CLAUDE.md 'outbox 를 부르는 파일' 줄 같이) |
| 보내는 규칙 | `lib/itas/reportStore.ts deliverItasReportKakao`·`sendClaimed`·`confirmItasReportKakaoManually` (입고 `lib/receivingReport/store.ts`·반출 `lib/withdrawal/store.ts` 도 같은 규칙) | **같은 규칙으로 새로 씀**(공유·일반화 없음 — ITAS 때 결정과 같음). 상태 코드·쉬운 말도 같은 모양(`itasKakaoState`·kakaoErrorText 참고) |
| 옛 카톡 길 | `lib/kakaoBot.ts queueKakaoBotMessage`(구매 승인방 — 다른 환경값, 거절·모름 구분 없음) | **안 씀**. ※ 팀장 참고: CLAUDE.md 'outbox 를 부르는 파일' 줄·`messengerOutbox.ts` 머리 목록에 이 길이 빠져 있음(§13 R10) |
| 사진 올리기 | `app/api/itas/photo/route.ts`(JSON base64·JPEG 머리 FF D8 FF·128B~2MB·앨범 id 는 서버가 찾음)·`lib/itas/photoStore.ts`·화면 `components/itas/useItasPhotos.ts`·`lib/imageResize.ts resizeImageFile` | 같은 모양으로 `app/api/notice/photo`·`lib/notice/photoStore.ts`·`useNoticePhotos` |
| 공개 앨범 | `app/album/page.tsx`(출고 → 반출 → 입고 → ITAS 순서) · `lib/itas/album.ts getItasAlbum`(앨범 id ≠ 글 id, uuid 꼴 먼저) · `components/shipmentPrep/AlbumGallery` | **다섯째 갈래** `lib/notice/album.ts getNoticeAlbum` — 제목·사진만 |
| 앨범 링크 앞부분 | `lib/auth/groupware.ts requestOriginOf(headers)` + `siteOrigin(requestOrigin)` (NEXT_PUBLIC_SITE_URL → VERCEL_PROJECT_PRODUCTION_URL → 요청 주소) | import 해서 씀(그 파일은 안 고침). 깨움 요청에서도 운영 주소가 나옴 |
| 로그인 2차 확인 | `lib/auth/session.ts requireUser()`(서버 액션)·`requireApiUser()`(API) | 공지는 **사람이 없으면(null) 거절** — 시험 모드여도(NT3) |
| 같은 사이트 확인 | `lib/withdrawal/requestGuard.ts isSameSiteRequest`·`parseWithdrawalId`(uuid 꼴) | 그대로 |
| 문지기 예외 | `lib/auth/rules.ts isPublicRequest` — `/api/cron/*` GET·`/album` 이미 예외 | **안 고침**(새 공개 주소 없음) |
| cron 라우트 | `app/api/cron/naver-calendar-sync/route.ts` — `CRON_SECRET` 이 **있을 때만** 확인 | 새 라우트는 **없으면 503**(잠긴 채로 시작 — NT20) |
| 자동 새로 고침 | `lib/useAttentivePolling.ts` | 목록 5분·상세 2분, 그 밖 setInterval 금지 |
| 핸드폰 표 | `<table className="m-cards">` + `data-m`, `MobileFilterRows` | 목록·기록 표 |
| 홈 | `lib/homeDashboard.ts` 업무 카드·운영 칸 | 공지 카드 한 장(실패·모름·밀림만 빨강) |
| 메뉴·설명서 | `components/Shell.tsx SIDEBAR_SECTIONS·TOP_TABS·tabForPath` · `lib/manual/index.ts ORDER` + `lib/manual/docs/*` | 메뉴 '공지' + 설명서 `notice` |
| 회차 계산 | 없음(`lib/businessDay.ts nextBusinessDay` 는 주말만·공휴일 모름) | 새 순수 함수 `lib/notice/schedule.ts` |
| 예약 실행 | `vercel.json` cron 1개(하루 1번 — Hobby) | **pg_cron + pg_net**(§3) — 참고 선례: 원본 백오피스의 `pg_cron 1분 + net.http_post`(값은 SQL Editor 에서만 치환) |

CLAUDE.md 출고 준비 절의 "Edge Function / pg_cron 따로 안 만듦"은 **네이버 동기화를 두 벌 만들지 않으려던 결정**(이미 있는 통합 캘린더 동기화를 씀)이지 pg_cron 금지가 아님. 이번엔 깨우는 장치가 아예 없고, pg_cron 은 **우리 라우트를 깨우기만** 하며 판정·보내기는 전부 우리 코드에 남음.

## 3. 예약 실행 수단 비교 → 추천

| | (a) GitHub Actions 예약 | **(b) Supabase pg_cron + pg_net (추천)** | (c) Vercel Pro | (d) 화면을 켜 둔 PC 가 보냄 | (e) 메신저 outbox 에 '보낼 시각' 칸 | (f) 바깥 무료 cron 서비스 |
|---|---|---|---|---|---|---|
| 시각 정확도 | 5분 간격이 최소, **10~30분 늦음·가끔 빠짐**(GitHub 이 바쁠 때) | **1분 안**(pg_cron 은 분 단위, 깨운 뒤 수 초) | 1분 안 | 그 PC 가 켜져 있고 화면이 열려 있을 때만 | 모름 | 1분 안 |
| 비용 | 0(공개 저장소) | **0**(이미 쓰는 Supabase) | 월 20달러~ | 0 | 0 | 0 |
| 하실 일 | GitHub 비밀값 2개(주소·키) + 워크플로 파일 | SQL 2개 실행 + Vault 값 2개 + (없으면) Vercel `CRON_SECRET` | 요금제 변경(인프라) | 없음 | 봇 관리하는 쪽이 봇·표를 고쳐야 | 바깥 업체 계정 + 비밀값을 남에게 맡김 |
| Vercel 호출 수 | 5분마다 무조건(월 8,600번) | **보낼 게 있을 때만**(하루 몇 번) — DB 안에서 먼저 봄 | 1분마다 무조건(월 43,000번) | — | 0 | 1분마다 무조건 |
| 중복 막기 | 우리 코드(회차 열쇠) | 우리 코드(회차 열쇠) | 우리 코드 | 여러 PC 가 동시에 → 우리 코드 | 봇에 달림 | 우리 코드 |
| 놓침 | 잦음 | 드묾(Supabase·Vercel 장애 때만 → 30분 넘으면 "놓침" 기록) | 드묾 | 잦음 | 모름 | 드묾 |
| 걸리는 점 | 늦음, 공개 저장소에 워크플로가 보임 | 비밀값을 Vault 에 넣는 손일 한 번, 실행 기록 표 정리 일 1개 같이 | 돈·인프라("나중에") | 믿을 수 없음 | 우리 손을 떠남 | 비밀값이 회사 밖 |
| 판단 | 비추천 | **추천** | 대안(돈 들여도 되면) | 안 됨 | 안 됨 | 비추천 |

**추천 (b) 모양 — "깨울 일이 있을 때만 깨움"**:
- pg_cron 일 `it-notice-dispatch` = **1분마다**, 하는 일 = `it_notice_rules` 에 `enabled 이고 next_run_at <= now()` 인 줄이 **있을 때만** `net.http_get(우리 주소 + '/api/cron/notice-dispatch', Authorization: Bearer <비밀값>)`. 없으면 아무것도 안 부름(DB 안 색인 하나 보는 일 — 전송량 0).
- 주소·비밀값은 **Supabase Vault** 에서 꺼내 씀(이름 `it_notice_cron_base`·`it_notice_cron_secret`) → SQL 파일·저장소·pg_cron 일 글자에 값이 없음. 값은 Supabase 화면(Project Settings → Vault)에서 사람이 넣음.
- 같이 넣는 정리 일 `it-cron-history-cleanup`(하루 1번): pg_cron 실행 기록 표(`cron.job_run_details`)가 1분마다 한 줄씩 쌓이므로 7일 넘은 줄을 지움(1년이면 50만 줄 — DB 용량).
- 끄는 법 세 가지: 코드 스위치 `NOTICE_SCHEDULE_ENABLED=false`(깨워도 안 보내고 "꺼짐" 기록만 — 아래 NT13) · 화면에서 예약 끄기 · `cron.unschedule('it-notice-dispatch')`(SQL 파일 머리 예시 — 실행 금지 예시).
- `CRON_SECRET` 주의: Vercel 에 '민감'으로 넣은 값은 다시 볼 수 없음 → 이미 있어도 값을 아는 사람이 없으면 **새 값으로 바꿔** Vercel(재배포)·Vault 둘 다에. Vercel 의 기존 하루 1번 네이버 예약은 새 값을 저절로 실어 보내므로 안 끊김.

## 4. 데이터 설계 (Supabase — 새 파일 `supabase/notice_schema.sql`)

보안 모델: 세 표 모두 **RLS 켜고 정책 없음 + anon·authenticated revoke**(서버 service_role 만). `set_updated_at()` 트리거(기존 함수 — 파일 안에 `create or replace` 사본, 입고 보고 SQL 과 같은 방식). 표 이름 상수 `lib/supabase/server.ts` 에 `NOTICES_TABLE`·`NOTICE_RULES_TABLE`·`NOTICE_SENDS_TABLE`.
SQL 번호: **순서표 43 = 본문(표 3개)**, **44 = 블록 W(깨우는 장치)**. 둘 다 pull 뒤 마지막 번호 +1 을 다시 확인(다른 PC 가 먼저 43을 쓰면 밀림). 43과 44는 따로 실행(44는 Vault 값을 먼저 넣어야 해서).

### 4-1. `it_notices` — 공지(글·방·사진 앨범)

| 칸 | 모양 | 검사·뜻 |
|---|---|---|
| id | uuid pk default gen_random_uuid() | 화면 주소 `/notice/<id>` |
| title | text not null | 1~40자 |
| body | text not null default '' | 0~1000자(글이나 사진 중 하나는 있어야 보냄 — 앱이 막음) |
| room_key | text not null | `^[a-z0-9_]{1,20}$` — 방 **열쇠**(방 글자는 코드 상수 한 곳 — NT9) |
| album_id | uuid not null unique default gen_random_uuid() | 공개 앨범 열쇠(≠ id) |
| created_by · updated_by | text not null default '' | ≤20자(로그인 이름) |
| archived_at · archived_by | timestamptz null · text default '' | 보관(진짜 삭제 없음) |
| created_at · updated_at | timestamptz | updated_at = 글 고치기 동시 수정 검사(**사람만 바꿈** — 깨움은 이 표를 안 씀) |

색인: `(archived_at, updated_at desc)`(목록), album_id 유일 색인(앨범 찾기 겸).

### 4-2. `it_notice_rules` — 예약 규칙(공지당 하나)

| 칸 | 모양 | 검사·뜻 |
|---|---|---|
| id | uuid pk | |
| notice_id | uuid not null **unique** references it_notices on delete restrict | 공지당 하나(나중에 풀 수 있게 표는 따로) |
| enabled | boolean not null default false | 켬/끔 |
| days | smallint not null | 1~127 비트(월=1·화=2·수=4·목=8·금=16·토=32·일=64). 매일=127, 평일=31 |
| at_time | text not null | `^([01][0-9]|2[0-3]):[0-5][0-9]$`(한국 시각). 06:00~22:00 은 앱이 막음 |
| starts_on · ends_on | date not null · date null | ends_on ≥ starts_on, ends_on ≤ starts_on + 366. '한 번' = 같은 날 + 그 요일 비트 하나 |
| next_run_at | timestamptz null | **계산값**(서버만 씀). enabled 이고 안 끝났으면 있음 / 끝났거나 끔이면 null |
| skip_at | timestamptz null | [다음 한 번 건너뛰기] 한 회차 |
| rev | integer not null default 1 | **사람이 저장할 때만 +1** — 동시 수정 검사는 이 칸으로(NT8) |
| updated_by | text ≤20 | |
| created_at · updated_at | | updated_at 은 깨움도 바꾸므로 동시 수정 검사에 **쓰지 않음** |

색인: **부분 색인 `(next_run_at) where enabled`** — pg_cron 의 "있나?"·깨움 라우트·홈이 이것만 봄.
검사: `skip_at is null or enabled`, `(enabled and ...) or next_run_at is null` 같은 모양은 sql-review 가 정함.

### 4-3. `it_notice_sends` — 보낸 기록(회차 하나 = 한 줄)

| 칸 | 모양 | 검사·뜻 |
|---|---|---|
| id | uuid pk | |
| notice_id | uuid not null references it_notices on delete restrict | |
| rule_id | uuid null references it_notice_rules on delete restrict | 예약 회차만 |
| kind | text not null | 'now' · 'schedule' |
| occ_key | text not null **unique** | **회차 열쇠** — 예약 `<rule id>@YYYY-MM-DDTHH:MM`(한국 분) / 바로 `now:<화면이 만든 uuid>` (두 번 누름·두 번 깨움 = 23505) |
| scheduled_for | timestamptz null | 예약 회차 시각(kind='schedule' 이면 필수) |
| outcome | text not null default '' | '' = 보내는 줄 · 'skipped' · 'missed' |
| skip_reason | text not null default '' | `^[a-z0-9_]{0,24}$` — skip_once·switch_off·daily_cap·late·archived·empty·room_unknown·too_long·bad_rule |
| missed_count | smallint default 0 | 늦어서 건너뛴 회차 수(0~400) |
| room | text not null default '' | 그때 방 글자(보내는 줄은 1~60) |
| message | text not null default '' | **보낸 글 그대로**(보내는 줄은 1~2000, 건너뜀·놓침은 '') |
| photo_count | smallint default 0 | 0~20 |
| sent_at · kakao_tried_at | timestamptz null | sent_at = **차지 표시**(아래 NT11) |
| kakao_error | text not null default '' | `^[a-z0-9_]{0,40}$`(in_flight·uncertain_*·rejected_*·revert_failed) |
| kakao_confirmed_at · kakao_confirmed_by | | [확인함] — sent_at 있어야(검사) |
| sent_by | text ≤20 | 바로 = 누른 사람(로그인 이름), 예약 = '예약' (`by` 는 SQL 낱말이라 피함) |
| created_at · updated_at | | |

색인: `(notice_id, created_at desc)`(상세 기록) · `(created_at desc)`(하루 한도 셈·홈) · 부분 `(sent_at) where outcome = '' and kakao_error <> ''`(홈 '실패·모름').
검사: outcome='' 이면 message·room 길이 1 이상 / outcome<>'' 이면 sent_at null.

### 4-4. 깨우는 장치(블록 W — 순서표 44, 모양만 — 실제 SQL 은 데이터실)

- `create extension if not exists pg_cron` · `pg_net`(Supabase 화면 Database → Extensions 에서 켜도 같음). Vault(`supabase_vault`)는 기본으로 켜져 있음 — 점검으로 확인.
- `cron.schedule('it-notice-dispatch', '* * * * *', $$ select net.http_get(url := <Vault base> || '/api/cron/notice-dispatch', headers := jsonb_build_object('Authorization', 'Bearer ' || <Vault secret>), timeout_milliseconds := 60000) where exists (select 1 from public.it_notice_rules where enabled and next_run_at <= now()); $$)` — **값은 Vault 에서 꺼냄, 파일에 없음**. 같은 이름으로 다시 실행 = 고쳐 씀.
- `cron.schedule('it-cron-history-cleanup', '17 3 * * *', $$ delete from cron.job_run_details where end_time < now() - interval '7 days' and jobid in (select jobid from cron.job where jobname like 'it-%') $$)` — 우리 일 기록만(다른 일이 있으면 그 기록은 안 건드림).
- 블록 끝 확인(읽기만, 사람이 실행): `select jobname, schedule, active from cron.job where jobname like 'it-%'` · Vault 는 **이름만** `select name from vault.secrets where name like 'it_notice_cron_%'`(값 안 읽음).
- `check_applied.sql` 44번 want = 확장 pg_cron·pg_net·supabase_vault(카탈로그 `pg_extension`)만 — cron.job 은 표 줄이라 넣지 않음(순서표 규칙).

## 5. 순수 함수 (import 없음 — 화면·서버 공용, 저장소 밖 Node 시험)

### 5-1. `lib/notice/schedule.ts` — 회차 계산(한국 시각 = UTC+9 고정, 서머타임 없음 → `Intl` 안 씀, `Date.UTC(…, hh-9, mm)`)

```ts
export type NoticeRuleSpec = { days: number; at: string; startsOn: string; endsOn: string /* '' = 끝 없음 */ };
export function validateRuleSpec(spec: unknown, todayYmd: string): { ok: true; spec: NoticeRuleSpec } | { ok: false; code: 'days' | 'at' | 'at_range' | 'starts' | 'ends' | 'once_day' };
export function nextOccurrence(spec: NoticeRuleSpec, afterMs: number): number | null; // afterMs 보다 '뒤'(같으면 다음) 첫 회차의 UTC ms, 끝났으면 null
export function occurrencesBetween(spec: NoticeRuleSpec, fromMs: number, toMs: number, cap?: number): number; // (from, to] 회차 수 — 놓침 셈
export function upcoming(spec: NoticeRuleSpec, fromMs: number, n: number): number[]; // 화면 "다음 3번"
export function occKey(ruleId: string, atMs: number): string; // `${ruleId}@YYYY-MM-DDTHH:MM`(한국)
export function describeRule(spec: NoticeRuleSpec): string; // '매일 09:00' · '평일 09:00' · '매주 월·수·금 09:00' · '12/15(월) 09:00 한 번' (+ ' · ~12/31')
export function planTick(spec: NoticeRuleSpec, at: number, now: number, skipAt: number | null, graceMs: number):
  | { kind: 'send'; next: number | null }
  | { kind: 'skip_once'; next: number | null }
  | { kind: 'late'; missed: number; next: number | null }
  | { kind: 'not_due' };
```
- 회차의 한국 날짜 요일 = `new Date(Date.UTC(y, m-1, d)).getUTCDay()` → 비트. 찾기는 시작일(starts_on 과 afterMs 의 한국 날짜 중 늦은 쪽)부터 최대 8일.
- `planTick`: at > now → not_due · skipAt === at → skip_once · now − at > grace → late(missed = at 부터 now 사이 회차 수) · 그 밖 send. **next 는 늘 `nextOccurrence(spec, now)`**(지난 회차를 다시 잡지 않음).
- 시험(Node, 저장소 밖 스크래치): 한국 자정 앞뒤(UTC 14:59/15:00), 일요일 비트, 시작일 미래, 끝나는 날 당일·다음 날, '한 번', afterMs 가 회차와 딱 같을 때, 놓침 3일 셈, 22:00·06:00 경계, 잘못된 값(days 0·128, '24:00', '9:00').

### 5-2. `lib/notice/message.ts` — 카톡 글 만들기·상태

```ts
export function buildNoticeMessage(input: { title: string; body: string; photoCount: number; albumUrl: string }):
  { ok: true; message: string } | { ok: false; code: 'empty' | 'too_long' };
export function noticeSendState(row: { outcome: string; sentAt: string | null; kakaoError: string; createdAt: string }, nowMs: number):
  'sent' | 'pending' | 'failed' | 'uncertain' | 'skipped' | 'missed';
export function kakaoErrorText(code: string): string; // 쉬운 말(ITAS 와 같은 낱말)
export function skipReasonText(code: string): string;
```
글 모양(미리 보기 = 실제와 글자까지 같음):
```
📢 {제목}
{본문 — 있으면}

📷 사진 {n}장 보기
{앨범 주소}
```
- 줄바꿈 `\r\n`→`\n`, 제어 문자 제거(탭은 띄어쓰기), 줄 끝 공백 제거, 빈 줄 3개 이상 → 2개, 앞뒤 trim. 사진 0장이면 사진 두 줄 없음. 본문·사진 둘 다 없으면 empty. 1,500자(코드포인트) 넘으면 too_long.
- **연락처 가리기 없음**(공지는 사람이 일부러 쓰는 글 — 문의 전화 등). 화면에 "카톡방 사람 모두가 봐요" 한 줄.
- `noticeSendState`: outcome skipped/missed 그대로 · sent_at 없음 + kakao_error `rejected_*` = failed · 없음 + 빈 = pending · sent_at 있음 + `in_flight` 가 2분 넘음 또는 `uncertain_*`·`revert_failed` = uncertain · sent_at 있음 + 빈 = sent.

### 5-3. `lib/notice/config.ts` — 스위치·방 목록·한도(값 import 없음, 화면도 읽음 — 비밀 없음)

```ts
export const NOTICE_ROOMS: readonly { key: string; label: string; room: string }[] = [ /* Q1 답 — 방 글자는 이 파일 한 곳 */ ];
export const NOTICE_KAKAO_ENABLED: boolean = false;     // '지금 보내기'·다시 보내기·예약 보내기 모두의 바깥 스위치
export const NOTICE_SCHEDULE_ENABLED: boolean = false;  // 깨움 라우트가 실제로 보낼지(끄면 '꺼짐' 기록만 — NT13)
export const NOTICE_TITLE_MAX = 40, NOTICE_BODY_MAX = 1000, NOTICE_MESSAGE_MAX = 1500;
export const NOTICE_PHOTO_MAX = 10, NOTICE_PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export const NOTICE_PHOTO_BUCKET = 'prep-photos', NOTICE_PHOTO_FOLDER = 'notice';
export const NOTICE_DAILY_MAX = 30, NOTICE_NOW_PER_NOTICE_DAY = 5, NOTICE_AGAIN_MINUTES = 10, NOTICE_RULES_ACTIVE_MAX = 20;
export const NOTICE_TIME_MIN = '06:00', NOTICE_TIME_MAX = '22:00', NOTICE_GRACE_MINUTES = 30;
export const NOTICE_TICK_MAX = 6, NOTICE_TICK_PARALLEL = 3, NOTICE_BY_MAX = 20;
```

## 6. 서버 흐름

### 6-1. 지금 보내기 `sendNoticeNow({ noticeId, seenMessage, nonce, again? })` (`app/notice/sendActions.ts` — 요청 안에서, after() 아님)
1. `requireUser()` → **null 이면 거절**(login_needed) · 같은 사이트 · 스위치 꺼짐 → off(줄 0).
2. 공지 다시 읽기(보관됨 → archived) → 방 열쇠가 목록에 있나(room_unknown) → 사진 수(폴더 list 1번) → `buildNoticeMessage`(서버가 DB 값으로) → **seenMessage 와 다르면 changed**(화면이 다시 미리 보기).
3. 막기(전부 줄 넣기 **전**): 오늘 전체 ≥30 → daily_cap · 이 공지 오늘 바로 ≥5 → too_many · 같은 공지·같은 방이 10분 안에 보냄이고 again 아님 → too_soon(화면 "10분 전에 보냈어요 — 또 보낼까요?") · 이 공지에 모름 줄이 남음 → uncertain_open.
4. 줄 insert(occ_key `now:<nonce>`, message·room·photo_count·sent_by) → 23505 = already(두 번 누름).
5. `deliverNoticeKakao(sendId)` → 결과(sent·failed·uncertain·not_started) + 줄 상태.

### 6-2. 카톡 한 길 `deliverNoticeKakao(sendId, claim?)` (`lib/notice/sendStore.ts` — 공지에서 `enqueueOutbox` 를 import 하는 **유일한** 파일)
ITAS `deliverItasReportKakao` 와 같은 순서: 첫 줄 스위치 → 줄 읽기(outcome '' 아님·이미 sent_at → already) → **`sent_at is null` 조건부 차지**(kakao_error 'in_flight', room = 지금 상수 — 줄의 room 과 다르면 room_changed 로 안 보냄) → 차지 update 가 돌려준 message 로 outbox 1번 → 확실한 거절(408 뺀 4xx·키 없음)만 **내가 차지한 sent_at 문자열일 때** 되돌림 → 시간 초과·끊김·5xx = 모름 코드(안 되돌림) → 성공이면 kakao_error 비움. 자동 재시도 0.

### 6-3. 깨움 `GET /api/cron/notice-dispatch` (`app/api/cron/notice-dispatch/route.ts` + `lib/notice/dispatch.ts`, maxDuration 60, no-store)
1. `CRON_SECRET` 없음 → 503 not_configured / `Authorization` 다름 → 401 — **DB 를 읽기 전에**. requireApiUser 안 부름(사람 없음).
2. 지금 시각 now. 규칙 읽기: `enabled and next_run_at <= now` 오름차순 최대 6줄(칸: id·notice_id·days·at_time·starts_on·ends_on·next_run_at·skip_at — 필요한 칸만).
3. 3개씩 동시에, 규칙마다:
   - a. `validateRuleSpec` 실패 → 기록 skipped/bad_rule + 규칙 enabled=false·next null(사람이 SQL 로 이상하게 넣은 경우에도 1분마다 깨지 않게).
   - b. `planTick` → 결과 정하기(차례): 공지 보관됨 → archived(+ 예약 끔) · skip_once · late(missed_count) · 스위치 `NOTICE_SCHEDULE_ENABLED`/`NOTICE_KAKAO_ENABLED` 꺼짐 → switch_off · 방 열쇠 목록 밖 → room_unknown · 글·사진 없음 → empty · 너무 김 → too_long · 오늘 전체 ≥30 → daily_cap · 그 밖 → 보내는 줄(message 를 지금 글로 만듦, sent_by '예약').
   - c. **기록 줄 insert(occ_key = 규칙@회차)** → 23505 = 다른 깨움이 이미 맡음 → d 만.
   - d. 규칙 옮기기: `update set next_run_at = plan.next, skip_at = (쓴 경우 null) where id = … and next_run_at = <읽은 값>`(조건부 — 0줄이면 다른 깨움이 옮김, 괜찮음). **깨운 뒤 next_run_at 은 반드시 앞으로 가거나 비워짐**(안 그러면 pg_cron 이 1분마다 다시 깨움 — NT14).
   - e. 보내는 줄이면 `deliverNoticeKakao(sendId)`.
4. 응답 `{ ok, due, sent, skipped, missed, failed, uncertain, ms }` — 글·방·제목 없음. 로그 `[notice-dispatch]` 같은 숫자만. 6줄 넘게 밀렸으면 다음 1분에 pg_cron 이 또 깨움(아직 남았으니까).

### 6-4. 그 밖 액션 (`app/notice/actions.ts` — 전부 첫 줄 requireUser(null 거절) + 같은 사이트, revalidatePath 없음)
| 액션 | 하는 일 |
|---|---|
| `listNotices({ archived })` | 공지 + 규칙 요약(describe·next·skip·켜짐·밀림 여부) + 마지막 기록 상태 — 본문·글 안 읽음 |
| `getNotice(id)` | 공지 한 개(본문 포함) + 규칙 + 최근 기록 30줄(message 칸 빼고) |
| `getNoticeSendMessage(sendId)` | 기록 한 줄의 보낸 글(펼쳐 볼 때만) |
| `createNotice({ title, body, roomKey })` | 새 공지 → id |
| `updateNotice({ id, expectedUpdatedAt, title, body, roomKey })` | 글 고치기(updated_at 문자열 조건부) |
| `copyNotice(id)` | 글·방만 복사(사진·예약 안 옮김) |
| `archiveNotice(id)` · `restoreNotice(id)` | 보관(예약 enabled=false·next null 같이) · 되살리기(예약은 꺼진 채) |
| `saveNoticeRule({ noticeId, expectedRev, enabled, spec })` | 검사(`validateRuleSpec`·06~22시·켜진 예약 ≤20·스위치 꺼짐이면 enabled 거절) → next_run_at = `nextOccurrence(spec, now)`(끔이면 null), skip_at 비움, rev+1. rev 조건부(없으면 insert — notice_id 유일 23505 = busy) |
| `setNoticeRuleEnabled({ noticeId, expectedRev, enabled })` | 켬/끔만(켤 때 next 다시 계산) |
| `skipNextNotice({ noticeId, expectedNext })` · `unskipNotice(noticeId)` | skip_at = 지금 next(같을 때만) · 비움 |
| `previewNotice(id)` | 서버가 만든 글 + 사진 수(지금 보내기 확인 창용) |
| `retryNoticeSend({ sendId })` (sendActions) | sent_at 없는 보내는 줄(실패·멈춤)만 → `deliverNoticeKakao` — 저장된 글 그대로(차지가 조건부라 동시에 눌러도 1번), 하루 한도 안에서 |
| `confirmNoticeSend({ sendId, expectedSentAt })` (sendActions) | [확인함] — ITAS `confirmItasReportKakaoManually` 와 같은 두 갈래(모름 지움 / 복사해서 직접 보냄 → sent_at 지금) |

### 6-5. 사진·앨범
- `app/api/notice/photo/route.ts`(첫 줄 `requireApiUser` + 사람 null 거절, 같은 사이트): GET `?noticeId` → `{ albumId, photos }` · POST `{ noticeId, base64 }` 한 장(JPEG 머리·128B~2MB·10장 — 올리기 직전 폴더 다시 셈) · DELETE `{ noticeId, paths }`. **앨범 id 는 늘 서버가 noticeId 로 찾음**(화면 값 안 받음). 보관된 공지는 올리기·지우기 거절. 경로 `notice/<album id>/<한국 시각 14자리>-<hex8>.jpg`. 카톡 스위치와 상관없이 됨(복사한 글의 링크가 열려야).
- 보낸 적 있는 공지의 사진 지우기 = 막지 않음, 화면이 "예전에 보낸 카톡 링크에서도 사라져요" 확인 한 번.
- 공개 앨범: `lib/notice/album.ts getNoticeAlbum(albumId)` — uuid 꼴 먼저 → `it_notices` 에서 album_id 로 **title 한 칸만** → 폴더 사진. 본문·방·이름 없음. 표 없음·실패 = null("앨범을 찾을 수 없어요"). `app/album/page.tsx` 는 ITAS 다음 다섯째로 부르고 제목 `📢 {title}` + "사진 n장" + AlbumGallery.

## 7. 화면 흐름

### PC (1920·1280)
1. 메뉴 **'공지'** → `/notice` 목록: 위 숫자 카드(예약 켜짐 n · 오늘 보냄 n · 실패·모름 n(빨강)) + [+ 새 공지] + 칩 [진행 중] [보관함]. 표 = 제목 · 방 · 예약("매주 월·수·금 09:00" / 끔) · **다음 보낼 때**("12/15(월) 09:00", 건너뛰기면 줄 긋고 그다음) · 마지막 보냄(상태 칩·시각) · [열기]. 예약 시각이 10분 넘게 지났는데 안 간 줄이 있으면 맨 위 빨간 띠 "예약 장치가 안 깨운 것 같아요(순서표 44번·CRON_SECRET 확인)".
2. [+ 새 공지] → 작은 창(제목·방) → 만들고 `/notice/<id>` 로.
3. 상세 왼쪽 **글쓰기**: 제목 · 방 고르기 · 본문(글자 수 n/1000) · [저장] — 사진 상자(올리기·여러 장 고르기·지우기, 장 수 n/10, "링크는 누구나 볼 수 있어요" 안내).
4. 상세 오른쪽 **미리 보기**(카톡 말풍선 모양 — 저장 안 된 글은 "저장하면 이렇게" 흐리게) + [📨 지금 보내기](확인 창: 방 이름 크게 + 글 + "보낼까요?") · [📋 글 복사]. 카톡 꺼짐이면 보내기 단추 대신 "카톡 보내기는 아직 꺼져 있어요" + 복사만.
5. **예약 상자**: [끔|켬] · 반복 칩 [매일] [평일] [요일 고르기] [한 번] · 요일 칩 7개 · 시각 · 시작일 · 끝나는 날(선택) → [예약 저장] → "다음 보낼 때 12/15(월) 09:00 · 그다음 12/17(수) · 12/19(금)" + [다음 한 번 건너뛰기]/[건너뛰기 취소] + "예약은 보낼 때의 글이 나가요".
6. **보낸 기록**(이 공지): 때 · 바로/예약 · 상태 칩(보냄·실패·모름·건너뜀(이유)·놓침(n번)) · 누가 · [🔁 다시 보내기](실패만) · [확인함](모름·실패) · [글 보기](펼침 — 그때 글을 읽어 옴).
7. ⋯ 메뉴: [📄 복사해서 새 공지] · [보관하기]/[되살리기].

### 핸드폰 (390)
1. 목록 = m-cards 카드(제목 굵게 · 방 · 예약 한 줄 · 다음 보낼 때 · 상태 칩 오른쪽) + 위 [+ 새 공지], 칩 줄은 `MobileFilterRows`.
2. 상세 = 한 줄 흐름: 제목·방·본문 → **사진(📷 찍기 = 카메라 바로 / 앨범에서 고르기)** → 미리 보기 → 바닥 고정 [📨 지금 보내기].
3. 예약 상자·보낸 기록은 접힌 상자(열면 위와 같음). 요일 칩은 한 줄 7개(터치 44px).
4. 입력칸 16px(아이폰 확대 막기), 확인 창은 아래 시트.

자동 새로 고침: 목록 `useAttentivePolling` 5분, 상세 기록만 2분(작은 select — message 안 읽음). 그 밖은 열 때 1번 + 🔄 + 내가 한 뒤.

## 8. 한도·남용 막기 (서버가 막음 — 화면 값 안 믿음)

| 막는 것 | 어떻게 |
|---|---|
| 아무나 카톡방에 글 올리기 | 공지 액션·사진 API 는 **로그인 사람 없으면 거절**(시험 모드여도) · 방은 코드 목록만 · 깨움은 CRON_SECRET |
| 두 번 누름·두 번 깨움 | occ_key 유일(23505) + sent_at 조건부 차지 + 규칙 next_run_at 조건부 옮기기 |
| 도배 | 하루 전체 30(오늘 한국 날짜에 만든 '보내는 줄' 수 — 건너뜀·놓침은 안 셈, `count head`) · 공지 하나 바로 5/일 · 같은 공지 10분 안 다시 = 확인 · 켜진 예약 20 · 한 번 깨움에 6건 |
| 한밤 카톡 | 시각 06:00~22:00 |
| 밀렸다 몰아서 | 30분 넘게 늦으면 놓침(안 보냄) · 스위치 다시 켜도 지난 회차는 놓침 |
| 깨움이 계속 도는 것 | 깨운 뒤 next_run_at 은 늘 앞으로/비움 · 이상한 규칙은 꺼 버림(bad_rule) |
| 큰 글·큰 사진 | 1,000/1,500자 · 2MB·10장 · API 본문 상한 |
| 전송량 | 목록·기록 select 는 필요한 칸만(본문·글은 상세·펼침 때만), 세기는 `count head`, 깨움은 보낼 게 있을 때만 |

## 9. 실패·모름 처리

| 경우 | 줄 상태 | 화면 | 사람이 할 일 |
|---|---|---|---|
| 카톡 키 없음·4xx 거절 | sent_at 되돌림 + rejected_* | 실패(빨강) | [🔁 다시 보내기] |
| 시간 초과·끊김·5xx | sent_at 그대로 + uncertain_* | 모름(주황) | 카톡방을 보고 [확인함] → 안 갔으면 그 뒤 [지금 보내기](모름 줄이 남아 있는 동안은 지금 보내기가 막힘 — uncertain_open, ITAS 와 같음) |
| 되돌리기도 실패 | revert_failed | 모름 | [확인함] |
| 차지 뒤 함수가 죽음 | in_flight 가 2분 넘음 | 모름 | [확인함] |
| 표 없음(SQL 43 전) | — | "순서표 43번 SQL 먼저" 띠(42P01/PGRST205 만) | SQL |
| 깨우는 장치 없음·비밀값 틀림 | 규칙이 지난 시각에 멈춤 | 빨간 띠 "예약 장치 확인" + 홈 빨강 | 44번·Vault·CRON_SECRET |
| 카톡봇이 꺼짐 | 우리 쪽은 '보냄'(대기열) | 홈 '카톡 발송 대기 n' | 봇 쪽 확인(우리 밖) |
| 늦게 깸 30분 넘음 | missed + missed_count | 놓침(회색) | 필요하면 [지금 보내기] |

자동 재시도는 어디에도 없음(다른 카톡 보고와 같음).

## 10. 연동 기준 — integration-rules 가 구현 전·후에 볼 것 (NT1~NT22)

- NT1 공지에서 `enqueueOutbox` import 는 `lib/notice/sendStore.ts` 하나. `lib/messengerOutbox.ts` 머리 주석 "지금 부르는 곳" 목록에 넷째로 더하고, CLAUDE.md 'outbox 를 부르는 파일' 줄도 같이(팀장).
- NT2 `lib/kakaoBot.ts` 는 안 씀.
- NT3 사람 확인: 액션·사진 API 첫 줄 `requireUser`/`requireApiUser` + **사람 null 이면 거절**(시험 모드 포함). 깨움·after() 안에서는 안 부름.
- NT4 보내는 글은 **서버가 DB 값으로** 만듦. 화면 seenMessage 는 비교만(다르면 changed).
- NT5 보내기 전 막기(한도·too_soon·모름 남음·보관·방 목록 밖)는 전부 줄 insert·차지 **전**.
- NT6 occ_key 유일 insert 가 회차 하나 = 줄 하나를 보장. 23505 는 "이미 맡음"(보내지 않음).
- NT7 차지 = `sent_at is null` 조건부 update, 돌려받은 sent_at·message 그대로 outbox. 차지 뒤 sent_at 다시 안 씀(되돌림만 예외).
- NT8 규칙 동시 수정은 `rev`(사람만 올림) — updated_at 쓰지 않음(깨움이 바꿔 가짜 충돌).
- NT9 방 글자는 `lib/notice/config.ts NOTICE_ROOMS` 한 곳. 표엔 열쇠(room_key)와 보낸 순간 글자(sends.room)만. 차지 때 상수와 줄 room 이 다르면 안 보냄.
- NT10 확실한 거절(408 뺀 4xx·키 없음)만 되돌림 — `.eq('sent_at', 내가 차지한 값)`. 모름은 되돌리지 않음.
- NT11 자동 재시도 0 — 깨움도 실패 줄을 다시 보내지 않음(다음 회차만).
- NT12 `deliverNoticeKakao` 첫 줄 스위치 확인(꺼짐이면 차지·outbox 0, 이미 차지한 claim 은 내 값일 때 되돌림).
- NT13 `NOTICE_SCHEDULE_ENABLED=false` 면 깨움이 보내지 않고 switch_off 기록 + 규칙 옮기기만 → 다시 켜도 지난 회차는 놓침(몰아서 안 감).
- NT14 깨운 뒤 그 규칙의 next_run_at 은 반드시 앞으로 가거나 null.
- NT15 늦음 판정 = now − at > 30분 → 보내지 않음.
- NT16 깨움 응답·로그엔 숫자·code 만(제목·글·방·이름 없음). 오류 로그는 Supabase code 만(`details` 금지).
- NT17 사진 경로·앨범 id 는 서버가 정함, 공개 앨범은 title 한 칸 + 사진만.
- NT18 한 번 깨움 최대 6건·3개씩 동시 — 최악 (8초×2)+DB ≈ 20초 < 60초.
- NT19 `after()` 안에서 outbox 부르지 않음(지금 보내기·깨움 둘 다 요청 안에서 끝냄).
- NT20 깨움 라우트는 `CRON_SECRET` 이 **없으면 503**(있을 때만 확인하는 옛 라우트 방식 아님), DB 읽기 전에 확인.
- NT21 스위치 둘(`NOTICE_KAKAO_ENABLED`·`NOTICE_SCHEDULE_ENABLED`) 첫 배포 false, **켜는 커밋은 사용자 승인 뒤 + integration-rules 뒤**, 첫 1건은 사용자와 같이.
- NT22 공지는 IT재고 시트·네이버·영업웹·CS 어디에도 쓰지 않음(카톡 outbox 하나뿐).

## 11. 작업 분해 (파일이 안 겹치게 — 개발은 넷이 동시에)

순서: **①** 데이터실 + 개발 A + 디자인실 동시 → sql-review(43·44) + integration-rules(구현 전 — §10 읽기) **②** 개발 B·C·D 동시(A 의 함수 모양은 §5 그대로 — A 가 늦어도 모양만 보고 시작) → **③** qa-checker → integration-rules(구현 후 — C 의 diff) → deploy-check → 배포(스위치 둘 다 false) **④** 사용자 SQL 43 → 화면 확인 → 승인 뒤 카톡 켬(팀장 한 줄) **⑤** SQL 44 + Vault + CRON_SECRET → 예약 켬(팀장 한 줄).

| 누구 | 할 일 | 건드리는 파일(이 사람만) |
|---|---|---|
| **db-schema** 정규화 | §4 표 3개 SQL(검사·색인·RLS·revoke·트리거, 머리 주석에 되돌리기 예시 — 실행 금지 표시) + 블록 W(pg_cron·pg_net·Vault 이름·정리 일·확인 SELECT — 값 없음) · 순서표 43·44 줄 + "지금 실행할 것" · 점검 steps·want · 표 이름 상수 | `supabase/notice_schema.sql`(새) · `supabase/README.md` · `supabase/check_applied.sql` · `lib/supabase/server.ts`(상수 3줄만) |
| **sql-review** 방화벽 | 43·44 검사(특히 44 — 값이 파일에 없나, 다시 실행해도 되나, 정리 일이 다른 일 기록을 안 지우나, `select … where exists` 모양) | 읽기만 |
| **ui-designer** 고화질 | §7 화면 틀 지시서(컴포넌트별 마크업·클래스 이름 표 — 개발 D 가 따름) + CSS `.nt-*`(PC 는 핸드폰 블록 앞, 핸드폰은 블록 끝) + 메뉴(위 메뉴 '공지' — 통합 캘린더 다음, 왼쪽 새 묶음 '공지' 항목 '공지·카톡 예약', `tabForPath`·`activeMenu` 타입) · 끝나면 1920·1280·390 실제 확인(위 메뉴 8개가 1280 에서 넘치는지) | `app/globals.css`(.nt-* 만) · `components/Shell.tsx` |
| **developer A** 구동민(순수) | §5 세 파일 + 타입 + 저장소 밖 Node 시험 스크립트(스크래치) | `lib/notice/config.ts` · `lib/notice/types.ts` · `lib/notice/schedule.ts` · `lib/notice/message.ts` |
| **developer B**(저장·사진·앨범·화면 액션) | 공지·규칙 읽고 쓰기 한 곳 · 사진 저장소 · 사진 API · 공개 앨범 다섯째 갈래 · §6-4 액션(보내기 둘 빼고) | `lib/notice/store.ts` · `lib/notice/photoStore.ts` · `lib/notice/album.ts` · `app/api/notice/photo/route.ts` · `app/notice/actions.ts` · `app/album/page.tsx`(다섯째 갈래만) |
| **developer C**(보내기·깨움 — 연동, model opus 권장) | 기록 줄·카톡 한 길 · 깨움 실행 · cron 라우트 · 지금 보내기·다시 보내기·확인함 액션 · outbox 머리 주석 · 홈 공지 카드(실패·모름·밀림 = bad, 표 없음 = muted) | `lib/notice/sendStore.ts` · `lib/notice/dispatch.ts` · `app/api/cron/notice-dispatch/route.ts` · `app/notice/sendActions.ts` · `lib/messengerOutbox.ts`(머리 주석만) · `lib/homeDashboard.ts`(공지 카드만) |
| **developer D**(화면) | 목록·상세 page + 컴포넌트(디자인실 지시서대로) · 사진 훅 · 설명서 `notice`(기본 묶음, 캘린더 다음 — 카톡에 쓰는 단추·링크 공개·예약 글 규칙 적기) | `app/notice/page.tsx` · `app/notice/[id]/page.tsx` · `components/notice/NoticeListView.tsx`·`NoticeDetailView.tsx`·`NoticeEditor.tsx`·`NoticePhotoBox.tsx`·`NoticePreview.tsx`·`NoticeSchedulePanel.tsx`·`NoticeSendHistory.tsx`·`useNoticePhotos.ts` · `lib/manual/docs/notice.ts` · `lib/manual/index.ts` |
| **qa-checker** 이상무 | tsc·build · 범위(위 표 밖 파일 변경 0) · 'use client' 파일이 store·sendStore·dispatch·messengerOutbox 를 import 안 함 · 공지 outbox 부르는 곳 1곳 · 방 글자 1곳 · 비밀값·배포 주소·실제 이름 0 · m-cards·16px · Node 시험 통과 | 읽기만 |
| **integration-rules** 연동희 | 구현 전 §10 · 구현 후 C·B diff(NT1~NT22) · 켜는 커밋 두 번 때마다 | 읽기만 |
| **deploy-check** 안정빈 | 배포 전후(스위치 false 확인 · `/api/health` commit · `/api/cron/notice-dispatch` 키 없이 401/503) | 읽기만 |
| **팀장** | 직원 diff 직접 보기 · CLAUDE.md 새 절 "공지 (/notice)" + outbox 줄 + cron 줄 · `lib/releases.ts` · 스위치 켜는 한 줄 커밋(승인 뒤) | `CLAUDE.md` · `lib/releases.ts` · `lib/notice/config.ts`(켜는 커밋 때만) |

함수 모양 약속(B·C·D 가 서로 기다리지 않게):
- B `lib/notice/store.ts`: `readNotice(id)`·`readNoticeForSend(id)`(title·body·room_key·album_id·archived_at)·`listNoticeRows(opts)`·`writeNotice…`·`readRule(noticeId)`·`saveRule(…)`·`readDueRules(nowIso, limit)`·`advanceRule(ruleId, expectedNextIso, next, clearSkip)`. 오류는 `noticeStoreError(what, err)`(code 만) + `isNoticeMissingTable(err)`.
- B `lib/notice/photoStore.ts`: `listNoticePhotos(albumId)`·`countNoticePhotos(albumId)`(C 가 씀).
- C `lib/notice/sendStore.ts`: `insertNoticeSend(row) → { ok, id } | { ok:false, code:'already' }`·`deliverNoticeKakao(sendId, claim?)`·`readNoticeSends(noticeId, limit)`·`countSendsToday(scope)`·`confirmNoticeSendManually(…)`.
- D 는 B·C 의 액션 반환 모양 `{ ok: true, … } | { ok: false, code, error }`(쉬운 말 error) 만 봄.

## 12. 켜는 순서 · 시험

1. 배포(스위치 둘 다 false). 사용자 SQL 43 → 화면 열기·공지 쓰기·사진·미리 보기·예약 저장(켜기 단추는 막힘)·[📋 글 복사].
2. 사용자 "켜" → integration-rules → `NOTICE_KAKAO_ENABLED = true` 한 줄 커밋 → 사용자와 같이 [시험] 공지 1건 지금 보내기 → 카톡방 확인.
3. 깨우는 장치: (Vercel `CRON_SECRET` — 합의 뒤 한 사람, 재배포) → Supabase Vault 에 `it_notice_cron_base`(배포 주소)·`it_notice_cron_secret`(같은 비밀값) → SQL 44 → 확인 SELECT(일 2개 active).
4. 사용자 승인 → `NOTICE_SCHEDULE_ENABLED = true` 한 줄 커밋 → 5분 뒤 '한 번' 예약 1건 → 그 시각 ±1분 안에 카톡 · 기록 '보냄' · 규칙 next 가 null(한 번이라 끝남) 확인 → 홈 카드.
5. 화면 확인 1920·1280·390(목록·상세·예약 상자·기록·확인 창) — 고객 값 스크린숏은 확인 뒤 지움.

시험 목록(개발·QA): §5-1 Node 시험 · 두 깨움 동시(같은 회차 줄 1개 — 코드 읽기로) · 스위치 꺼짐 = outbox 0 · 하루 30 · too_soon · 같은 nonce 두 번 · 거절 되돌림·모름 안 되돌림(코드 읽기) · CRON_SECRET 없을 때 503/틀릴 때 401(배포 뒤 curl, 키 없이) · 보관하면 예약 꺼짐 · 앨범 링크 로그인 없이 열림·본문 안 보임.

## 13. 위험·남은 것

- R1 **카톡봇은 글만** — 사진은 링크(Q2). 그림 자체는 봇 쪽 변경이 필요(우리 저장소 밖).
- R2 **'보냄' = 대기열** — 봇이 꺼져 있으면 실제 카톡은 늦게(몰아서) 감. 우리는 모름. 홈 '카톡 발송 대기' 숫자로만 짐작.
- R3 Supabase·Vercel 장애 때 회차가 놓침 — 30분 안이면 따라잡음, 넘으면 놓침 기록(화면·홈 빨강).
- R4 `CRON_SECRET` 값을 바꾸면 Vault 값도 같이 바꿔야(안 그러면 401 → 예약이 멈춤 → 빨간 띠로 드러남).
- R5 사진 링크는 공개 + 사진을 바꾸면 예전 카톡 링크도 바뀜(Q2 에서 알림).
- R6 예약은 보낼 때의 글 — 누가 글을 고친 뒤 깜빡하면 그 글이 나감(화면 문구로만 막음).
- R7 하루 30건 한도에 걸리면 그날 남은 예약은 건너뜀(빨강) — 숫자는 쓰면서 조정.
- R8 pg_cron 실행 기록 표는 정리 일이 하루 1번 지움 — 정리 일이 멈추면 쌓임(점검 SELECT 로 볼 수 있음).
- R9 로그인 세션이 7일이라 예약을 만든 사람이 나가도 예약은 계속 감(의도). 권한 나누기(누가 예약을 끄나)는 로그인 ②.
- R10 (이번 범위 밖, 팀장 참고) `app/receiving/actions.ts sendPurchaseApprovalToKakaoBot(text)` 는 **아무 글이나 받아** '구매 승인방'에 넣는 서버 액션이고 requireUser 가 없음 — 문 잠금('on') 전엔 액션 번호만 알면 누구나 그 방에 글을 넣을 수 있음. 또 이 길(`lib/kakaoBot.ts`)이 CLAUDE.md 'outbox 를 부르는 파일' 줄·`messengerOutbox.ts` 머리 목록에 빠져 있음. 로그인 ② 목록에 넣을지 판단 필요.
- R11 SQL 번호 43·44 는 다른 PC 가 먼저 쓰면 밀림 — 데이터실이 pull 직후 다시 확인.
- R12 공지 화면은 로그인 사람이 없으면 거절 → 로그인을 비상으로 끄면(`AUTH_MODE='off'`) 그동안 **공지 쓰기·지금 보내기도 멈춤**(켜 둔 예약은 계속 감 — 깨움은 로그인과 무관). 로컬 개발 서버에서도 화면 쓰기는 안 됨(원래 DB 열쇠도 없음).
- R13 예약 시각을 회차가 간 뒤 같은 날 더 늦은 시각으로 바꾸면 그날 한 번 더 감(다른 회차 열쇠) — 의도된 동작, 설명서에 한 줄.

## 14. 하지 않을 것 (범위 밖)

- 사진 자체를 카톡으로 보내기(봇 변경 필요) · 카톡 말고 다른 곳(문자·메일·그룹웨어 게시판)
- 공지 하나를 여러 방에 한 번에 · 공지 하나에 예약 여러 개(복사로 대신)
- 매월·격주·N일마다·하루 여러 시각 · 공휴일 자동 건너뛰기(Q3 — 2단계 후보)
- 보낼 때 날짜 머리말 자동으로 붙이기(쉬운 2단계 후보)
- 읽음 확인·답장 받기·카톡방 글 지우기(봇이 못 함)
- 권한 나누기(누가 공지를 보낼 수 있나 — 로그인 ②)
- 예약 실패 자동 재시도 · 놓친 회차 몰아 보내기
- 진짜 삭제(보관만 — 지우려면 사람이 Supabase 에서)
- 기존 카톡 보고(출고·반출·입고·ITAS)·`lib/kakaoBot.ts` 고치기

## 15. 화면 틀 지시서 (디자인실 · 2026-12-14)

작성: 디자인실 고화질. 개발 D 가 이 절대로 컴포넌트를 만든다. CSS 는 `app/globals.css` 의 "공지(/notice)" 구역(PC)과 "공지(.nt-*) 핸드폰" 구역에 **이미 들어 있음** — 클래스 이름만 맞추면 됨(새 CSS 가 필요하면 디자인실에 말할 것). 메뉴는 `components/Shell.tsx` 에 이미 들어감(위 메뉴 '공지' = ITAS 다음, 왼쪽 묶음 '공지' → '공지·카톡 예약', `tabForPath` `/notice`).
틀: 두 page 모두 `<Shell activeMenu="공지·카톡 예약" title="…" note="…">`. 첫 화면 본문은 `<div className="app">`. 자리 표시: 서버 page 에서 로그인 사람 확인은 개발 몫, 화면은 아래 상태 세 가지(빈 상태·로딩·에러)를 **늘** 만든다.

### 15-1. 그대로 쓰는 공통 클래스
| 쓰는 곳 | 클래스 |
|---|---|
| 띠(안내·실패·성공) | `.ct-band` + `.good` / `.warn` / `.bad` / `.muted` (안에 `<span>` + 단추 `.btn`), 단추는 자동으로 오른쪽 |
| 단추 | `.btn` + `.btn-primary`(주 단추) / `.btn-ghost`(보조) |
| 칩 | `.chip-group` > `.chip`(`.active` = 고른 것), 필터 줄 `.filter-row` + `.filter-label` — `MobileFilterRows` 로 감쌈 |
| 숫자 카드 | `.stat-card` + `.stat-num` + `.stat-label` (위에 `.nt-kpis`·`.nt-kpi` 를 더함) |
| 상자 | `.panel` |
| 빈 상태 | `.empty-state` > `<div>📭</div><div>문구</div>` |
| 로딩 | `.page-loading` > `<span className="nav-spinner"/>` + 글, 상세 안 작은 로딩은 `.loading-note` |
| ⋯ 메뉴 | `.ct-menu-wrap` > 단추 + `.ct-menu-backdrop` + `.ct-menu`(안에 `<button>`) — 외부AS 화면과 같음 |
| 창 | `.modal-overlay.open` > `.modal` (+ `.nt-confirm` / `.nt-new`), 제목 `<h2>`, 단추줄 `.modal-footer` (+ `.nt-foot`). 핸드폰은 공용 규칙이 아래 시트로 바꿈. ITAS 처럼 `createPortal(document.body)` 로 그릴 것 |
| 사진 칸 안쪽 | `.itas-photo-line`·`.itas-photo-lhead`·`.itas-photo-count`·`.itas-photo-add`(+ `.is-off`)·`.itas-photo-grid`·`.itas-photo-cell`(+`.is-up`)·`.itas-photo-img`·`.itas-photo-x`·`.itas-photo-prog`·`.itas-photo-limit`·`.itas-photo-hint`·`.itas-photo-warn`·`.itas-photo-empty` — 모양은 `components/itas/ItasPhotoBox.tsx` 와 같게(올리기 단추 = `<label className="itas-photo-add"><input type="file" accept="image/*" multiple/></label>`, 핸드폰 찍기용 두 번째 `<input capture="environment">` 도 같은 라벨 모양) |
| 글자 | 쉬운 한국어, 영어 머리말 없음, 사람 이름·실제 방 이름은 예시에 OO상사·홍길동만 |

### 15-2. 새로 만든 `.nt-*` 클래스
- 목록: `.nt-kpis` `.nt-kpi`(+`.tone-bad`/`.tone-warn`) `.nt-kpi-sub` · `.nt-listbar` `.nt-grow` · `.nt-filters` · `.nt-panel` `.nt-table` · `.nt-title`(공지 링크) `.nt-sub` `.nt-nw` `.nt-next`(+`.is-late`, 안에 `.is-skip`) `.nt-off`
- 상태 칩: `.nt-st` + `.is-sent` 보냄(초록) / `.is-pending` 대기(파랑) / `.is-fail` 실패(빨강) / `.is-unsure` 모름(주황) / `.is-skip` 건너뜀(회색 점선) / `.is-miss` 놓침(회색 진하게)
- 상세 틀: `.nt-head` `.nt-back` `.nt-head-actions` · `.nt-detail`(두 칸 격자) `.nt-col` · `.nt-box` `.nt-box-title`
- 글쓰기: `.nt-field` `.nt-input`(input·select·textarea 모두) `.nt-count`(+`.is-over`) `.nt-hint` `.nt-savebar`(`.nt-dirty` `.nt-saved`) · `.nt-photo`(사진 상자 바깥) · `.nt-note`(+`.tone-good/warn/bad`)
- 미리 보기: `.nt-chat`(말풍선 배경) `.nt-chat-room` `.nt-bubble`(+`.is-draft`) `.nt-bubble-photo` `.nt-bubble-meta` `.nt-preview-note` · `.nt-sendbar`(+`.is-static`) `.nt-why`
- 예약: `.nt-sched-head` `.nt-chip-on`(켬 칩 초록) `.nt-label` `.nt-days` `.nt-day` `.nt-sched-grid` `.nt-next-box`(+`.is-none`) `.nt-next-list` `.nt-sched-actions` `.nt-sched-rule` · 접는 상자 `.nt-fold`
- 기록: `.nt-hist` `.nt-hist-why` `.nt-hist-acts` `.nt-hist-more` `.nt-hist-pre`
- 확인 창: `.nt-confirm` `.nt-confirm-room` `.nt-confirm-ask` `.nt-confirm-sub` `.nt-new` `.nt-foot`

### 15-3. 컴포넌트별 마크업 뼈대

**① `app/notice/page.tsx`** — `<Shell activeMenu="공지·카톡 예약" title="공지" note="글·사진을 카톡방에 지금 보내거나 매일·매주 예약으로 보내요">` + `<Suspense fallback={<PageLoading/>}>` 없이 클라이언트 `NoticeListView` 가 열 때 1번 읽음(시트 아님, 폴링 5분 `useAttentivePolling`). `app/notice/[id]/page.tsx` 는 `title="공지 상세"`.

**② `NoticeListView`**
```
<div className="app">
  <AutoRefreshPausedNote …/>
  [표 없음]  <div className="ct-band warn"><span>공지 표가 아직 없어요 — 순서표 43번 SQL 먼저</span></div>   ← 이때 아래 숫자·표는 그리지 않음
  [예약 밀림] <div className="ct-band bad" role="alert"><span>예약 장치가 안 깨운 것 같아요 — 보낼 시각이 10분 넘게 지났는데 안 갔어요(순서표 44번·CRON_SECRET 확인)</span></div>
  [읽기 실패] <div className="ct-band bad" role="alert"><span>목록을 못 읽었어요 …</span><button className="btn btn-ghost">다시 시도</button></div>
  <div className="nt-kpis" role="group" aria-label="숫자 카드">
    <div className="stat-card nt-kpi">  <div className="stat-num">3</div><div className="stat-label">예약 켜짐</div></div>
    <div className="stat-card nt-kpi">  오늘 보냄  </div>
    <div className="stat-card nt-kpi tone-bad"> 실패·모름 (0이면 tone 없음) </div>
  </div>
  <div className="nt-listbar">
    <span className="count-row nt-grow"><b>n</b>건</span>   (count-row 가 flex 라 span 하나로)
    <button className="btn btn-ghost">🔄 다시 읽기</button>
    <button className="btn btn-primary">+ 새 공지</button>
  </div>
  <div className="panel nt-filters">
    <MobileFilterRows><div className="filter-row"><span className="filter-label">보기</span>
      <div className="chip-group"><button className="chip active">진행 중</button><button className="chip">보관함</button></div></div></MobileFilterRows>
  </div>
  [목록 있음]
  <div className="panel nt-panel">
    <table className="m-cards nt-table">
      <colgroup> 24% · 13% · 17% · 17% · 17% · 12% (표 폭 합 100%) </colgroup>
      <thead><tr>
        <th data-m="title">제목</th> <th data-m="inline" data-label="방">방</th> <th data-m="inline">예약</th>
        <th data-m="full" data-label="다음 보낼 때">다음 보낼 때</th> <th data-m="badge">마지막 보냄</th> <th data-m="actions">관리</th>
      </tr></thead>
      <tbody>
        <tr className={보관함이면 'is-archived'}>
          <td><Link className="nt-title" href={`/notice/${id}`}>제목</Link></td>
          <td>방 이름</td>
          <td>매주 월·수·금 09:00 / <span className="nt-off">끔</span></td>
          <td><span className="nt-next [is-late]"><span className="is-skip">12/15(월) 09:00</span>12/17(수) 09:00</span> (건너뛰기면 앞 날짜를 .is-skip 으로 줄 긋고 그다음)</td>
          <td><span className="nt-st is-sent">보냄</span><div className="nt-sub">12/14 09:00</div></td>
          <td><Link className="btn btn-ghost" href=…>열기</Link></td>
        </tr>
  [비었음] <div className="panel nt-panel"><div className="empty-state"><div>📢</div><div>아직 공지가 없어요. [+ 새 공지]로 시작해 보세요.</div></div></div>   (보관함이면 "보관한 공지가 없어요")
  [로딩] <div className="page-loading"><span className="nav-spinner"/>공지를 불러오는 중이에요…</div>
</div>
```
- 마지막 보냄이 없으면 `<td>` 에 `-` 만(카드에서 저절로 숨음). 다음 보낼 때가 없으면 끔이면 `-`.
- [+ 새 공지] → `.modal-overlay.open > .modal.nt-new`: `<h2>새 공지</h2>` + `.nt-field`(제목 `.nt-input`, 40자 `.nt-count`) + `.nt-field`(보낼 방 `<select className="nt-input">`) + `.modal-footer.nt-foot`( [취소] `.btn-ghost` · [만들기] `.btn-primary` ). 만들면 `/notice/<id>` 로 이동.

**③ `NoticeDetailView`** — 뼈대 전체(아래 ④~⑨ 를 이 틀에 끼움)
```
<div className="app">
  [표 없음 / 못 읽음 / 로그인 필요] 위와 같은 .ct-band (로그인 필요 = warn "로그인한 뒤 쓸 수 있어요")
  [보관됨]    <div className="ct-band muted"><span>보관한 공지예요 — 예약은 꺼져 있어요. 되살리면 다시 쓸 수 있어요.</span><button className="btn btn-ghost">되살리기</button></div>
  [예약 밀림] <div className="ct-band bad" role="alert"><span>예약 시각이 지났는데 안 갔어요 …(순서표 44번·CRON_SECRET)</span></div>
  [결과 알림] <div className="ct-band good|warn|bad" role="status"><span>…</span></div>   (보냄 ✓ = good, 모름·실패 = warn/bad. 저절로 안 닫힘, 5초 뒤 good 만 닫아도 됨)
  <div className="nt-head">
    <Link className="nt-back" href="/notice">← 공지 목록</Link>
    <h2>제목</h2>
    <div className="nt-head-actions">
      <button className="btn btn-ghost">🔄</button>
      <div className="ct-menu-wrap"><button className="btn btn-ghost" aria-label="더보기">⋯</button> … .ct-menu: 📄 복사해서 새 공지 · 보관하기 / 되살리기</div>
    </div>
  </div>
  <div className="nt-detail">
    <div className="nt-col">  <NoticeEditor/> <NoticePhotoBox/> </div>
    <div className="nt-col">  <NoticePreview/> <NoticeSchedulePanel/> </div>
  </div>
  <div className="panel nt-box nt-fold-wrap"> <NoticeSendHistory/> </div>   ← 두 칸 아래 한 줄 전체
</div>
```
- 핸드폰 순서는 DOM 순서 그대로 한 줄(글쓰기 → 사진 → 미리 보기 → 예약 → 기록). 바닥 고정 보내기 줄은 ⑥ 미리 보기 안에 있음.
- 로딩 `.page-loading`, 읽기 실패 `.ct-band.bad` + [다시 시도], 없는/보관 이외 id = `.empty-state`("없는 공지예요") + [← 목록].

**④ `NoticeEditor`** (왼쪽 위 상자)
```
<div className="panel nt-box">
  <div className="nt-box-title"><h3>✍️ 글쓰기</h3><span className="nt-sub">카톡방 사람 모두가 봐요</span></div>
  [저장 충돌] <div className="nt-note tone-warn">다른 사람이 먼저 고쳤어요 — <button className="btn btn-ghost">새로 읽기</button></div>
  [오류]     <div className="nt-note tone-bad" role="alert">…</div>
  <div className="nt-field"><label htmlFor>제목</label><input className="nt-input" maxLength={40}/><span className="nt-count">12/40</span></div>
  <div className="nt-field"><label>보낼 카톡방</label><select className="nt-input">…NOTICE_ROOMS 의 label…</select><span className="nt-hint">정해 둔 방만 고를 수 있어요</span></div>
  <div className="nt-field"><label>본문</label><textarea className="nt-input" rows={9}/><span className="nt-count [is-over]">0/1000</span></div>
  <div className="nt-savebar">
    <button className="btn btn-primary">💾 저장</button>
    <span className="nt-dirty">저장 안 한 내용이 있어요</span>  또는  <span className="nt-saved">저장됨 ✓</span>
  </div>
</div>
```
- 보관된 공지는 모든 칸 `disabled`, 저장 단추 없음. 저장 중 단추 글자 "저장하는 중…" + disabled.

**⑤ `NoticePhotoBox`** (왼쪽 아래 상자) — 바깥만 새 것, 안쪽은 ITAS 사진 상자 부품
```
<div className="panel nt-box">
  <div className="nt-photo">
    <div className="itas-photo-title"><h3>📷 사진</h3><span className="itas-photo-count">3/10장</span></div>
    <div className="itas-photo-hint">사진은 카톡 글 맨 아래 "📷 사진 n장 보기" 링크로 가요. 링크를 아는 사람은 로그인 없이 볼 수 있으니 고객 정보·비밀번호가 보이는 사진은 올리지 마세요.</div>
    <div className="itas-photo-lhead"> <label className="itas-photo-add">📷 사진 찍기<input type="file" accept="image/*" capture="environment"/></label> <label className="itas-photo-add">🖼 앨범에서 고르기<input type="file" accept="image/*" multiple/></label> </div>
    [10장 찼음] 두 label 에 `.is-off` + input disabled + <div className="itas-photo-limit">사진은 10장까지예요.</div>
    <ul className="itas-photo-grid"> <li className="itas-photo-cell"><button className="itas-photo-img"><img/></button><button className="itas-photo-x" aria-label="사진 지우기">×</button></li> 올리는 중 <li className="itas-photo-cell is-up"><div className="itas-photo-img"><span className="itas-photo-prog">…</span></div></li> </ul>
    [없음] <div className="itas-photo-empty">아직 올린 사진이 없어요(사진은 없어도 돼요).</div>
    [오류] <div className="itas-photo-warn">올리지 못한 사진 n장 …</div>
  </div>
</div>
```
- 보낸 적 있는 공지의 사진 지우기는 `window.confirm("예전에 보낸 카톡의 링크에서도 사라져요. 지울까요?")`.

**⑥ `NoticePreview`** (오른쪽 위 상자) — 글은 **서버가 만든 글**(저장된 값), 화면 입력만으론 안 바뀜
```
<div className="panel nt-box">
  <div className="nt-box-title"><h3>💬 카톡 미리 보기</h3><button className="btn btn-ghost" …>🔄</button></div>
  [저장 안 한 글] <div className="nt-note tone-warn">저장하면 이렇게 가요 — 아래는 저장된 글이에요</div> + 말풍선에 .is-draft(저장된 글이 아직 없을 때만)
  <div className="nt-chat">
    <div className="nt-chat-room">방 이름</div>
    <div className="nt-bubble">📢 제목{'\n'}본문…{'\n\n'}📷 사진 3장 보기{'\n'}https://…</div>      ← 글 그대로 한 덩어리(white-space:pre-wrap), 사진 두 줄을 따로 칠하려면 .nt-bubble-photo 로 나눔(선택)
    <div className="nt-bubble-meta">저장된 글 기준 · 1,234자</div>
  </div>
  <div className="nt-preview-note">예약은 <b>보낼 때의 글</b>이 나가요. 글을 고친 뒤 저장하는 걸 잊지 마세요.</div>
  [글·사진 없음/너무 김] <div className="nt-note tone-bad">글이나 사진이 있어야 보내요 / 글이 1,500자를 넘었어요</div>
  <div className="nt-sendbar">                                  ← 핸드폰: 화면 바닥에 고정
    <button className="btn btn-primary">📨 지금 보내기</button>
    <button className="btn btn-ghost">📋 글 복사</button>
    [막는 이유가 있을 때] <span className="nt-why">먼저 저장해 주세요 / 앞 보낸 글이 갔는지 몰라요 — 카톡방을 보고 [확인함]을 먼저</span>
  </div>
</div>
```
- **카톡 꺼짐**(`NOTICE_KAKAO_ENABLED=false`): `.nt-sendbar` 대신 `<div className="nt-note">카톡 보내기는 아직 꺼져 있어요 — [📋 글 복사]로 카톡방에 붙여 주세요.</div>` + `<div className="nt-sendbar is-static"><button className="btn btn-ghost">📋 글 복사</button></div>` (**보내기 단추 없음**, 바닥 고정 안 함 = `.is-static`). 복사가 막히는 기기는 ITAS 처럼 읽기전용 textarea 를 보여 줌.
- 바닥 고정 줄의 `.nt-why` 는 핸드폰에서 줄 위로 뜸(주황 작은 띠) — 막는 이유가 있으면 단추는 `disabled`.
- **확인 창**(눌렀을 때만, 서버가 만든 글을 `previewNotice` 로 받아 보여 줌 — 키는 `.nt-confirm`):
```
<div className="modal-overlay open" onClick={바깥 누르면 닫기(보내는 중 제외)}>
  <div className="modal nt-confirm" role="dialog" aria-modal="true" aria-label="공지 보내기 확인">
    <h2>이 글을 카톡방에 보낼까요?</h2>
    <div className="nt-confirm-room"><small>보낼 방</small><b>방 이름 그대로</b></div>
    [안내] <div className="itas-rpt-resend" role="alert">10분 전에 같은 방에 보냈어요 — 또 보낼까요? / 그 사이 글이 바뀌었어요 — 아래 글을 확인하세요</div>   (주황 띠 — 기존 클래스)
    <div className="nt-chat"><div className="nt-chat-room">방 이름</div><div className="nt-bubble">보낼 글 그대로</div></div>
    <p className="nt-confirm-ask">보낼까요?</p>
    <p className="nt-confirm-sub">카톡방 사람 모두가 봐요 · 보내면 되돌릴 수 없어요</p>
    [오류] <div className="nt-note tone-bad" role="alert">…</div>
    <div className="modal-footer nt-foot"><button className="btn btn-ghost">취소</button><button className="btn btn-primary">📨 보내기</button></div>
  </div>
</div>
```
  단추 글자: 보내는 중 "보내는 중…"(disabled). 10분 안 다시 = 단추 글자를 "그래도 또 보내기"로.

**⑦ `NoticeSchedulePanel`** (오른쪽 아래 상자)
```
<div className="panel nt-box">
  <div className="nt-sched-head">
    <h3>⏰ 예약</h3>
    <div className="chip-group" role="group" aria-label="예약 켜기">
      <button className="chip [active]">끔</button><button className="chip [nt-chip-on]">켬</button>     ← 켬을 고르면 `chip nt-chip-on`(초록), 끔은 `chip active`(남색)
    </div>
  </div>
  [카톡/예약 스위치 꺼짐] <div className="nt-note tone-warn">예약 보내기는 아직 꺼져 있어요 — 저장은 되지만 켤 수 없어요.</div>
  <span className="nt-label">반복</span>
  <div className="chip-group nt-repeat"><button className="chip [active]">매일</button><button className="chip">평일</button><button className="chip">요일 고르기</button><button className="chip">한 번</button></div>
  [요일 고르기일 때만] <span className="nt-label">요일</span>
  <div className="nt-days" role="group">  월 화 수 목 금 토 일 → <button className="chip nt-day [active]">월</button> ×7 </div>
  <div className="nt-sched-grid" style={{marginTop:12}}>
    <div className="nt-field"><label>시각</label><input className="nt-input" type="time" min="06:00" max="22:00"/></div>
    <div className="nt-field"><label>시작일</label><input className="nt-input" type="date"/></div>
    [한 번이면 시작일 대신 "날짜" 한 칸만, 끝나는 날 칸 없음]
    <div className="nt-field"><label>끝나는 날 (비우면 계속)</label><input className="nt-input" type="date"/></div>
  </div>
  <div className="nt-hint">시각은 06:00~22:00, 한국 시각이에요. 공휴일은 저절로 쉬지 않아요 — 쉬려면 [다음 한 번 건너뛰기].</div>
  [검사 오류] <div className="nt-note tone-bad" role="alert">…</div>
  <div className="nt-next-box">   ← 켬이고 다음이 있을 때. 끔·끝남 = 같은 상자에 .is-none "예약이 꺼져 있어요 / 끝났어요"
    다음 보낼 때 <b>12/15(월) 09:00</b>
    <ul className="nt-next-list"><li>그다음 12/17(수) 09:00</li><li>12/19(금) 09:00</li></ul>     ← 건너뛰기 걸려 있으면 첫 줄을 <li className="is-skip"> 로 줄 긋고 "건너뜀" 글자 옆에
  </div>
  <div className="nt-sched-actions">
    <button className="btn btn-primary">💾 예약 저장</button>
    <button className="btn btn-ghost">다음 한 번 건너뛰기</button>   ← 걸려 있으면 [건너뛰기 취소]
  </div>
  <div className="nt-sched-rule">예약은 보낼 때의 글이 나가요. 글·사진을 고친 뒤엔 꼭 저장하세요.</div>
  [밀림] <div className="nt-note tone-bad" role="alert">보낼 시각이 지났는데 안 갔어요 …</div>   (상자 위)
</div>
```
- 이 상자는 `<details className="nt-fold" open>` 로 감싸 `<summary>⏰ 예약</summary>` 를 머리로 쓰고(위 `.nt-sched-head` 는 summary 아래로), **핸드폰(≤640)에서는 기본 접힘**(`useState(() => !window.matchMedia('(max-width:640px)').matches)` — SSR 은 true). PC 는 기본 펼침. 켬/끔 칩은 접힌 summary 옆에도 상태가 보이게 summary 글자에 "· 켜짐 평일 09:00" 를 붙임.
- 반복이 [한 번]이면 요일 칩 없음. 저장 안 한 변경이 있으면 [예약 저장] 옆 `<span className="nt-dirty">저장 안 함</span>`.

**⑧ `NoticeSendHistory`** (맨 아래 전체 폭 상자) — `<details className="nt-fold" open>` + `<summary>📜 보낸 기록 n건</summary>` (핸드폰 기본 접힘, ⑦과 같은 방식)
```
[읽기 실패] <div className="nt-note tone-bad">… <button className="btn btn-ghost">다시 읽기</button></div>
[없음]     <div className="empty-state"><div>📭</div><div>아직 보낸 기록이 없어요</div></div>
<table className="m-cards nt-hist">
  <colgroup> 15% · 9% · 10% · 14% · 10% · 24% · 18% </colgroup>
  <thead><tr>
    <th data-m="title">때</th> <th data-m="inline">종류</th> <th data-m="badge">상태</th> <th data-m="sub" data-label="방">방</th>
    <th data-m="inline" data-label="누가">누가</th> <th data-m="full" data-label="안내">안내</th> <th data-m="actions">관리</th>
  </tr></thead>
  <tbody>
    <tr>
      <td>12/14 09:00</td> <td>바로 / 예약</td> <td><span className="nt-st is-sent">보냄</span></td> <td>방 이름</td> <td>홍길동 / 예약</td>
      <td><div className="nt-hist-why">건너뜀 이유 · 놓침 n번 · 실패 쉬운 말(kakaoErrorText) — 없으면 빈 칸</div></td>
      <td><div className="nt-hist-acts"><button className="btn btn-ghost">🔁 다시 보내기</button>(실패만, 카톡 꺼짐이면 없음) <button className="btn btn-ghost">확인함</button>(모름·실패) <button className="btn btn-ghost">글 보기</button>(보낸 글이 있는 줄만)</div></td>
    </tr>
    [글 보기를 눌렀을 때만 바로 아래에 한 줄 더] <tr className="nt-hist-more"><td colSpan={7}><pre className="nt-hist-pre">보낸 글 그대로</pre></td></tr>    ← 글 읽는 중엔 "글을 읽는 중이에요…", 실패는 .nt-hist-why
  </tbody>
</table>
```
- 상태 칩 글자 = 보냄 / 대기 / 실패 / 모름 / 건너뜀 / 놓침(+ `· n번`) — 색은 위 `.nt-st` 6가지.
- 실패·모름 줄의 안내 아래 한 줄: 모름 = "카톡방을 보고 [확인함]을 눌러 주세요", 실패 = 쉬운 말 + "[🔁 다시 보내기]나 [📋 글 복사]". 확인함은 `window.confirm` 한 번(ITAS 와 같은 두 갈래 문구).
- 기록 표 안 단추는 `.btn.btn-ghost` 만(핸드폰 44px 는 CSS).

**⑨ `NoticePreview` 의 쌍둥이 — 말풍선은 확인 창과 같은 `.nt-chat` 한 부품**으로 `components/notice/` 안에 작은 함수 컴포넌트(`ChatBubble`)를 두고 두 곳이 같이 씀(글자 같음 보장).

### 15-4. 상태별 모양 한눈에
| 상태 | 어디 | 모양 |
|---|---|---|
| 카톡 꺼짐 | 미리 보기 | 보내기 단추 없음 · `.nt-note` "카톡 보내기는 아직 꺼져 있어요" · [📋 글 복사]만(`.nt-sendbar.is-static`) |
| 예약 스위치 꺼짐 | 예약 상자 | `.nt-note.tone-warn`, [켬] 칩 disabled, 저장은 가능 |
| 표 없음(SQL 43 전) | 목록·상세 맨 위 | `.ct-band.warn` "공지 표가 아직 없어요 — 순서표 43번 SQL 먼저" + 아래 본문 안 그림 |
| 예약 밀림 | 목록·상세 맨 위 | `.ct-band.bad role="alert"` "예약 장치가 안 깨운 것 같아요(순서표 44번·CRON_SECRET)". 목록 해당 줄의 다음 보낼 때는 `.nt-next.is-late` |
| 로그인 필요 | 맨 위 | `.ct-band.warn` "로그인한 뒤 쓸 수 있어요" |
| 보냄·대기·실패·모름·건너뜀·놓침 | 칩 | `.nt-st` 6색(15-2) |
| 보관됨 | 상세 | `.ct-band.muted` + 칸 disabled |
| 저장 안 한 변경 | 글쓰기·예약 | `.nt-dirty`(주황 글씨) · 보내기 단추는 `.nt-why` "먼저 저장해 주세요" 로 막음 |
| 빈 상태·로딩·에러 | 모든 화면 | `.empty-state` / `.page-loading` / `.ct-band.bad` + 다시 시도 — **실패를 성공처럼 보이게 하지 않음**(보냄 띠는 서버가 sent 라고 한 때만 good) |

### 15-5. D 가 꼭 지킬 것
1. **클래스 이름은 위 표 그대로**, 새 모양이 필요하면 `.nt-*` 를 임의로 만들지 말고 디자인실에 요청(globals.css 는 D 가 안 건드림). 사진 칸은 `.itas-photo-*`, 띠는 `.ct-band`.
2. **핸드폰 필수 4가지**: 목록·기록 표는 `<table className="m-cards …">` + 머리줄 `data-m` 역할 그대로(안 하면 옆으로 밂) · 칩 줄은 `MobileFilterRows` · 입력칸은 `.nt-input`(16px·44px 는 CSS) · [📨 지금 보내기]는 `.nt-sendbar` 안(바닥 고정은 CSS) — 그 줄을 다른 곳으로 옮기거나 `position` 을 인라인으로 주지 말 것.
3. **JSX 삼항 `? (` 바로 안에 `{/* */}` 주석 금지**(`//` 로), 100vh·인라인 `fontSize<16` 금지, 말풍선·확인 창의 글은 **서버가 만든 글**을 그대로(화면에서 다시 조립하지 말 것).

## 16. 연동 검사(구현 전) 추가 조건 N1~N14 — 검사실 연동희 · 2026-12-14 (조건부 통과)

설계 §10 NT1~NT22 에 더해 개발 B·C 가 지킬 것. 근거 파일:줄은 검사 보고 기준.

- **N1 사람 확인 모양** — 액션: `const u = await requireUser(); if (!u) return { ok:false, code:'login_needed', error }`('on' 의 throw 는 잡지 말고 그대로 — `app/itas/reportActions.ts` 방식). 사진 API: `const g = await requireApiUser(); if (!g.ok) return g.response; if (!g.user) return loginRequiredResponse();`(GET·POST·DELETE 셋 다). `sendActions.ts` 의 retry·confirm 도 같음. 이름 칸 = `user.name` 을 NOTICE_BY_MAX(20)로 자른 값.
- **N2 깨움 경로에서 로그인·쿠키 함수 금지** — `lib/notice/store.ts`·`sendStore.ts`·`dispatch.ts` 는 `lib/auth/session` 을 import 하지 않음(깨움 요청엔 사람이 없음). 이름은 액션이 인자로 넘김, 예약은 sent_by '예약'.
- **N3 room 확인** — `deliverNoticeKakao` 는 줄의 room(보낸 순간 글자)을 지금 방 상수와 비교, 다르면 안 보냄(이미 차지했으면 내 sent_at 일 때만 되돌림). 방 열쇠가 목록에서 사라지면 room_unknown.
- **N4 수동 확인** — ITAS `confirmItasReportKakaoManually`(`lib/itas/reportStore.ts:350-363`) 두 갈래 그대로: 모름 줄은 expectedSentAt `.eq` 로 kakao_error 만 비움 / 실패·대기 줄은 `.is('sent_at', null)` 조건으로 지금 시각. outbox 안 부름. confirmed_by 20자.
- **N5 깨움 중간에 죽은 줄** — insert 성공 뒤 옮기기·deliver 전에 죽으면 pending 줄이 남음. 다음 깨움은 같은 회차 23505 → 규칙 옮기기만, **deliver 절대 안 부름**. 그 줄은 화면 [🔁 다시 보내기]로만. 하루 한도 셈에 pending 줄도 포함.
- **N6 옮기기 실패** — advanceRule 오류를 삼키지 말고 응답 `failed` 로 세고 로그(code 만). 반복되면 목록 빨간 띠(10분 넘게 지난 next_run_at)로 드러남.
- **N7 시각 기준** — 깨움의 기준 시각은 앱 now 하나(readDueRules·planTick 같은 값), 회차 at = 읽은 next_run_at 그대로. DB·앱 시계가 몇 초 어긋나 not_due 면 아무것도 안 씀(줄·규칙 둘 다).
- **N8 하루 한도 날짜** — 한국 날짜 경계(`created_at >= 오늘 한국 00:00` = UTC 전날 15:00). 셈 대상 = outcome '' 줄만(kind 무관). insert 전에 셈 — 동시에 겹치면 최대 2건 넘을 수 있음(허용).
- **N9 모름 남은 공지의 예약** — 깨움 b단계에도 `uncertain_open`(skip_reason) 판정: 같은 공지에 모름 줄이 남아 있으면 그 회차 skipped(insert 전 판정, 차지 없음). 홈·목록에 모름이 보이게.
- **N10 방 글자는 기존 상수 import** — `NOTICE_ROOMS` 는 KAKAO_ROOM·WITHDRAWAL_KAKAO_ROOM·RECEIVING_KAKAO_ROOM·ITAS_REPORT_KAKAO_ROOM 을 값으로 가져옴(네 파일 모두 값 import 없는 순수 상수 파일). 사본 글자 금지. (반영됨 — `lib/notice/config.ts`)
- **N11 스위치와 늦은 회차** — 스위치 꺼짐 판정은 planTick 이 `send` 일 때만 switch_off 로 바꿈(late·skip_once 는 그대로). 시험: SCHEDULE 꺼짐이면 saveNoticeRule 이 enabled 를 거절해 깨울 규칙이 없음.
- **N12 같은 방 섞임** — 글 머리 `📢 {제목}` 고정. 설명서에 "이 방에는 다른 보고도 가요". 시험 공지는 `[시험]`, 시험 방은 사용자와 정함('! IT 출고' 피함). 예약이 켜진 공지의 방을 바꾸면 화면 확인 문구.
- **N13 라우트 보안** — `app/api/cron/notice-dispatch/route.ts` GET 만 export. 비교 = `lib/stockExport/keyCheck.ts` 처럼 trim + sha256 + timingSafeEqual, `CRON_SECRET` 32자 미만·없음이면 503(기존 naver 라우트의 `!==` 복사 금지). `dynamic='force-dynamic'`·`maxDuration=60`·`Cache-Control: no-store`. 오류 로그는 Supabase code 만.
- **N14 전송량** — 홈 공지 카드는 count head·부분 색인만, 폴링은 useAttentivePolling 만. readNoticeForSend 는 title·body·room_key·album_id·archived_at 다섯 칸만.

## 17. 개발 B·C·D 약속 (팀장 · 2026-12-14 — §11 "함수 모양 약속"을 이 절이 대체)

개발 A 파일(`lib/notice/config.ts`·`types.ts`·`schedule.ts`·`message.ts`)은 이미 있음 — **고치지 말고 가져다 씀**(새 타입이 필요하면 자기 파일 안에 두고 보고). 표 이름 상수는 `lib/supabase/server.ts` 의 `NOTICES_TABLE`·`NOTICE_RULES_TABLE`·`NOTICE_SENDS_TABLE`. 표 칸·검사·앱 약속은 `supabase/notice_schema.sql` 머리 주석(47~70줄)이 기준.

**바뀐 몫(§11 대비)**: 카톡 글을 서버가 만드는 곳을 하나로 — `previewNotice` 는 C(`sendActions.ts`)로 옮김. 글 만들기(사진 수 세기 + 앨범 주소 + `buildNoticeMessage`)는 C 의 `lib/notice/compose.ts` 한 곳(server-only) — 지금 보내기·깨움·미리 보기가 같이 씀. 보낸 기록 읽기는 C 의 `listNoticeSends` 액션(상세 기록 상자·2분 폴링이 따로 부름) — B 의 `getNotice` 는 기록을 안 실음.

### B — `lib/notice/store.ts`(server-only, lib/auth/session import 금지 — N2)
- `readNotice(id)` → 상세 줄 | null · `readNoticeForSend(id)` → `{ id, title, body, roomKey, albumId, archivedAt } | null`(다섯 칸 + id — N14)
- `readRule(noticeId)` → 규칙 줄 | null · `readDueRules(nowIso, limit)` → `{ id, noticeId, spec, nextRunAt, skipAt }[]`(enabled·next_run_at ≤ now 오름차순)
- `advanceRule(ruleId, expectedNextIso, nextIso | null, clearSkip)` → `{ ok: true, moved: boolean } | { ok: false, code }`(조건부 — 0줄이면 moved false)
- `disableRule(ruleId)` → enabled=false·next_run_at·skip_at null 같은 update(bad_rule·보관 — SQL 약속)
- `noticeStoreError(what, err)`(로그 code 만) · `isNoticeMissingTable(err)`(42P01/PGRST205 만)
- `lib/notice/photoStore.ts`: `listNoticePhotos(albumId)` → `NoticePhoto[]` · `countNoticePhotos(albumId)` → number(C 가 씀)

### B — 화면 액션 `app/notice/actions.ts`(전부 첫 줄 `requireUser()` null → `login_needed`(N1) + `isSameSiteRequest`, revalidatePath 없음)
| 액션 | 성공 반환 | 실패 code(공통: login_needed·denied·no_table·error) |
|---|---|---|
| `listNotices({ archived })` | `{ rows: NoticeListRow[], counts: { rulesOn, sentToday, problems } }` — sentToday·problems 는 C 의 `countSendsToday()`·`countProblemSends()` | |
| `getNotice(id)` | `{ notice: NoticeDetail }` | not_found |
| `createNotice({ title, body, roomKey })` | `{ id }` | title·body·room_unknown |
| `updateNotice({ id, expectedUpdatedAt, title, body, roomKey })` | `{ notice: NoticeDetail }` | conflict(+ notice 최신)·archived·room_unknown |
| `copyNotice(id)` | `{ id }` | |
| `archiveNotice(id)` · `restoreNotice(id)` | `{ notice }` | |
| `saveNoticeRule({ noticeId, expectedRev, enabled, spec })` | `{ rule: NoticeRuleView }` | conflict·switch_off(스위치 꺼짐에 enabled true)·too_many_rules·at_range·days·starts·ends·once_day·archived |
| `setNoticeRuleEnabled({ noticeId, expectedRev, enabled })` | `{ rule }` | 같음 |
| `skipNextNotice({ noticeId, expectedNext })` · `unskipNotice(noticeId)` | `{ rule }` | conflict |

### B — 사진 API `app/api/notice/photo/route.ts`(N1 모양) · 공개 앨범 `lib/notice/album.ts getNoticeAlbum(albumId)` + `app/album/page.tsx` 다섯째 갈래
- GET `?noticeId=` → `{ ok, albumId, photos: NoticePhoto[] }` · POST `{ noticeId, base64 }` → `{ ok, photo }` · DELETE `{ noticeId, paths }` → `{ ok, removed }`. 실패 `{ ok:false, code, error }`.

### C — `lib/notice/sendStore.ts`(공지에서 enqueueOutbox import 유일, session import 금지)
- `insertNoticeSend(row)` → `{ ok: true, id } | { ok: false, code: 'already' | 'error' }` · `deliverNoticeKakao(sendId, claim?)` · `readNoticeSends(noticeId, limit)` → `NoticeSendRow[]`(message 칸 없음) · `readLastSendByNotice(ids)` → `Map<string, NoticeLastSend>` · `countSendsToday(opts?)`(N8) · `countProblemSends()`(실패·모름 — 홈·목록) · `hasUncertainOpen(noticeId)` · `confirmNoticeSendManually(…)`(N4)
- `lib/notice/compose.ts`(server-only): `composeNoticeMessage(notice /* readNoticeForSend 결과 */, origin)` → `{ ok: true, message, photoCount } | { ok: false, code: 'empty' | 'too_long' | 'room_unknown' }`. 앨범 주소 = `${origin}/album?id=${albumId}`(ITAS `reportDraft.ts:91` 모양), origin = `siteOrigin(requestOriginOf(headers))`(lib/auth/groupware.ts).

### C — 액션 `app/notice/sendActions.ts`(N1)
| 액션 | 성공 반환 | 실패 code |
|---|---|---|
| `previewNotice(id)` | `{ message, photoCount, roomLabel, room, kakaoEnabled }` | empty·too_long·room_unknown·archived·not_found |
| `sendNoticeNow({ noticeId, seenMessage, nonce, again? })` | `{ state: NoticeSendState, sendId }` | off·changed(+ message)·too_soon(again 로 다시)·daily_cap·too_many·uncertain_open·archived·room_unknown·empty·too_long·already |
| `listNoticeSends(noticeId)` | `{ rows: NoticeSendRow[] }`(최근 30) | |
| `getNoticeSendMessage(sendId)` | `{ message }` | |
| `retryNoticeSend({ sendId })` | `{ state }` | off·not_retryable·daily_cap |
| `confirmNoticeSend({ sendId, expectedSentAt })` | `{ state }` | conflict |

### D — 화면은 위 반환 모양만 봄. 오류 글은 `error`(쉬운 말) 그대로, `no_table` 이면 "순서표 43번 SQL 먼저" 띠.
