# AI 구독 결제 — 매일 자동 받기가 멈추면 카톡으로 알리기 (2026-12-30 설계안)

**2026-12-30 사용자 답: "추천대로 해줘" — Q1 IT 공지방 · Q2 평일 10:40(공휴일 뺌, 놓치면 11:40) · Q3 로그인 풀리기 전날 미리 알림 예.** ※ 순서표 73번은 README 에 ⬜ 이지만 배포 화면에 `시트에서 옮김`(created_by `시트 옮기기`)이 보여 이미 실행된 것으로 판단 → 74번만 건넴.

사용자 요청(2026-12-30, 글자 그대로): **"멈추면 카톡으로 알려주는거 만들어줘"**
배경: 12-29·12-30 10시 어사이드 루틴이 IT 웹앱 로그인 풀림(7일마다 새벽 4시)으로 로그인 화면에서 멈췄고, 사람이 앱을 열기 전까지 아무도 몰랐음.
같은 날 지메일 두 계정 로그인도 풀려 '못 본 곳'이 생김. 사람이 다시 로그인하니 손 실행으로 다 메워짐.
어사이드가 스스로 로그인하는 길은 위험해서 막아 둠 → **멈추면(그리고 멈추기 전날) 사람에게 카톡**.

크기: **중간** — 새 파일 5 · 고칠 파일 7 · SQL 블록 1(순서표 74). 한 시간 일이 아님 → 정식 순서(db-schema → sql-review → developer → integration-rules 전후 → qa-checker).

---

## §0 결정 표 (본문보다 우선)

| # | 정한 것 | 까닭 |
|---|---|---|
| D1 | **무엇을 알리나** = ⓐ 오늘 받은 기록이 없음(멈춤) ⓒ 오늘 실행이 실패·중간에 멈춤 ⓑ 받기는 끝났는데 메일함·ChatGPT 결제 화면 **로그인 풀림**(또는 2영업일 넘게 못 봄) ⓔ **어사이드의 IT 웹앱 로그인이 다음 점검 전에 끝남(전날 예고)** — 한 통에 모아서 하루 한 번 | ⓐⓒ는 앱에 실행 줄이 아예 없거나 끝난 줄이 없음으로만 보임. ⓑ는 사람이 로그인해야만 풀림. ⓔ는 원인이 정해진 시각(7일)이라 **멈추기 전에 막을 수 있음** |
| D2 | ⓓ **다시 정상 알림은 안 보냄** | 고치는 사람이 이미 앱을 보고 있음. 카톡방 소음만 늘어남 |
| D3 | 같은 문제가 이어지면 **고칠 때까지 점검일마다 한 통** | 하루 한 통 상한(날짜 열쇠). 한 번 놓치면 끝나는 알림보다 안전 |
| D4 | **점검 시각 = 한국 10:40, 놓치면 11:40 한 번 더**(둘 다 같은 날 열쇠 — 카톡은 하루 최대 한 통). 점검일 = **평일, 공휴일 뺌**(앱이 판단 — SQL 은 매일 두 번 부르기만) | 루틴 10:00 시작·보통 3~7분, 밀린 날 메우기는 더 걸릴 수 있어 40분 여유. 10:40 에 '도는 중'이면 기록 없이 끝내고 11:40 이 다시 봄. 10:40 호출이 배포·순간 장애로 실패해도 11:40 이 메움 |
| D5 | **깨우는 장치 = 새 pg_cron 일 `it-ai-auto-watch`**(공지가 쓰는 pg_cron·pg_net·Vault 값 두 개 `it_notice_cron_base`·`it_notice_cron_secret` **그대로**) + 새 라우트 `GET /api/cron/ai-auto-watch`(CRON_SECRET 확인) | 정확한 시각·새 환경값 0·Vault 새 값 0. 이미 돌고 있는 장치(12-15부터 공지 예약) |
| D6 | **저장 자리 = 새 표 `it_ai_auto_watch`(하루 한 줄) + 실행 기록에 칸 하나 `it_ai_auto_runs.session_until`** → SQL 순서표 **74번 한 블록**(표·칸·pg_cron 일을 한 번에). **아직 안 한 73번과 같은 날 한 번에 건넴** | §4 — 이미 있는 jsonb·안 쓰는 칸으로는 "하루 한 통"·카톡 차지·[확인함]을 못 담음. 표 + 칸 + 깨움을 한 블록으로 묶어 **사람이 Editor 를 여는 횟수는 73번과 합쳐 1번** |
| D7 | 카톡 방 = **IT 공지방**(`lib/notice/config.ts NOTICE_IT_ROOM` import — 사본 금지) | 봇이 이미 들어가 있음 → 새 방·봇 초대 불필요(사용자 확인 Q1) |
| D8 | 카톡 한 길 = 새 파일 `lib/aiSubscription/watchStore.ts deliverAiWatchKakao` — **outbox 를 부르는 여섯째 파일**. 규칙은 반출·입고·ITAS·공지·자산기번과 같음(sent_at 조건부 차지 뒤 1번 · 확실한 거절만 내가 차지한 값일 때 되돌림 · 모름은 [확인함] · 자동 재시도 0 · 글은 저장된 것 그대로) | 공지의 `deliverNoticeKakao` 는 공지 줄(it_notices·it_notice_sends)이 있어야 해서 빌릴 수 없음 |
| D9 | **스위치 `AI_WATCH_MODE`** = `'off'`(라우트가 DB 도 안 읽음) · `'test'`(판정·기록만 — 카톡 안 감, **이 값으로 배포**) · `'on'`(카톡까지 — 사용자 "켜" + integration-rules 뒤). 예고만 따로 끄는 `AI_WATCH_LOGIN_SOON` | 첫날은 "보냈을 글"을 화면에서 보고 켬 |
| D10 | 카톡 글에 **메일 주소·금액·메일 제목·상품 이름 금지**. 메일함은 `지메일 3` + 별명(있으면 `(총무용)`), 할 일 한 줄, 앱 링크 하나. DB 검사도 글에 `@` 를 막음 | 카톡방은 여러 사람이 봄. 별명 칸은 이미 `@` 금지(블록 A) |
| D11 | 대시보드(자동 받기 상태 상자)에 두 줄: **"카톡 멈춤 알림: 오늘 10:40 점검 — 이상 없음 / 보냄 / 갔는지 모름 [확인함]"** · **"어사이드 로그인: 1월 6일(수) 새벽 4시까지"** + 점검 자체가 끊기면 주황 | 감시 장치가 멈춘 것을 카톡으로는 알릴 수 없음 → 화면으로라도 |

버린 안(한 줄씩):
- **공지 깨움(`notice-dispatch`) 안에 한 갈래** — pg_cron 은 "보낼 공지 예약이 있을 때만" 그 라우트를 부름(블록 W 의 `where exists`). 10:40 에 공지가 없으면 점검도 안 돎 ✗
- **공지 하나를 점검용으로(SQL 0)** — 시각·건너뛰기·카톡 한 길·기록을 다 빌릴 수 있지만, 사람이 고치는 공지에 "이 공지만 특별"이라는 숨은 표시가 필요하고, 이상 없는 날마다 '건너뜀' 줄이 쌓이고, 한 번 '갔는지 모름'이 남으면 `uncertain_open` 이 다음 날 알림까지 막음 ✗
- **Vercel cron 하나 더(SQL 0 으로 깨움)** — Hobby 는 그 시각 **한 시간 안 아무 때나** 부르고(10:00대로 잡으면 루틴보다 먼저 볼 수 있음) 드물게 두 번 부름 → 어차피 "보냈음" 표가 필요(= SQL). CLAUDE.md 도 vercel.json crons 는 네이버 동기화 하나로 둠 ✗
- **기록 없이 보내기** — 두 번 깨움·사람이 비밀값으로 부름 → 카톡 두 번, '모름'을 남길 곳 없음 ✗

---

## §1 한 줄 목표 · 쓰는 사람

**어사이드 매일 받기가 안 돌았거나 메일함 로그인이 풀렸으면 그날 10:40 에, 로그인이 곧 끝나면 그 전날 10:40 에 IT 공지방으로 카톡 한 통.**
- 받는 사람: IT 공지방에 있는 IT 팀원(핸드폰 카톡).
- 화면: AI 구독 결제 대시보드(PC·핸드폰) 자동 받기 상태 상자에 두 줄 + [확인함] — 새 화면 없음.

---

## §2 흐름

### 서버(사람 없음)
1. pg_cron `it-ai-auto-watch` 가 매일 UTC 01:40·02:40(= 한국 10:40·11:40)에 `GET /api/cron/ai-auto-watch` (Bearer = Vault `it_notice_cron_secret`).
2. 라우트: `CRON_SECRET` 없음·32자 미만 → 503 / 다름 → 401(DB 읽기 전, `keyMatches` — 공지 라우트와 같은 코드). `AI_WATCH_MODE='off'` → 200 `switch_off`(DB 안 읽음).
3. `runAiWatch`: 오늘(한국) 줄이 이미 있으면 끝(`already` — 11:40 은 대개 여기서 끝).
4. 점검일 아님(토·일·공휴일) → 줄 하나 `skipped/day_off`(감시가 살아 있다는 표시). `AI_AUTO_MODE !== 'on'` → `skipped/auto_off`.
5. 실행 기록(최근 14일 + 오래 멈췄으면 마지막 끝난 실행 — `autoStatus.runsSince` 와 같은 방식)·메일함·마지막 `session_until` 을 읽어 `planWatch`(순수, §3).
6. 결과 `wait`(오늘 실행이 아직 도는 중·10분 안) → **줄 안 남기고 끝**(11:40 이 다시 봄). `ok` → 줄 `ok`. `alert` → 글을 만들어 줄 `alert` insert(오늘 날짜 유일 — 23505 면 다른 깨움이 맡음 → 보내지 않음).
7. `'on'` 이고 insert 성공이면 `deliverAiWatchKakao(day)` → outbox 1번. `'test'` 면 여기서 끝(줄에 보냈을 글만).
8. 응답·로그 `[ai-watch]` 는 code·숫자·ms 만.

### 사람
- **PC·핸드폰 같음**: 카톡을 보고 → 어사이드 브라우저(이 PC)에서 IT 웹앱(또는 그 메일 계정)에 다시 로그인 → 원하면 루틴을 손으로 한 번(안 해도 다음 날 10시가 밀린 날을 저절로 메움) → 대시보드에서 "받았어요" 확인.
- 카톡이 '갔는지 모름'이면 대시보드 줄에 `[확인함]` — 카톡방을 보고 누름(outbox 안 부름).

---

## §3 판정 규칙 — `lib/aiSubscription/autoWatch.ts planWatch` (순수 · 시계 없음 · Node 로 바로 시험)

입력: `today`(한국) · `now` · `runs`(mode 'on' 만) · `boxes`(별명·이제 안 봄) · `sessionUntil`(ms | null) · 플래그.

차례(위에서 걸리면 그것):
1. `!isWatchDay(today)` → `skipped/day_off` — 평일이고 `lib/notice/duty.ts DUTY_HOLIDAYS`(import — **사본 금지**, 2027년 말까지라 해마다 같이 더함)에 없을 때만 점검일.
2. AI 자동 받기가 'on' 아님 → `skipped/auto_off`.
3. 오늘(run_day = today) 실행 중 가장 새 것:
   - 없음 → 이유 `no_run`(멈춤). 글에 "마지막으로 받은 날" = `lastFinished(runs,'on').day`.
   - `running` 이고 `now − createdAt ≤ AI_AUTO_STALE_MIN(10분)` → **`wait`**(줄 없음).
   - 끝난 실행(saved·held_all)이 오늘 하나도 없고 `failed` 또는 10분 넘은 `running` → 이유 `failed`.
4. 오늘 끝난 실행이 있으면 그 실행의 `boxes` 에서 (이제 안 봄 뺌):
   - `done=false && why='logged_out'` → `box_logged_out`(곳마다).
   - `done=false` 이고 `daysMissedOf(…) ≥ AI_WATCH_BOX_DAYS(2)` → `box_missed`(그 밖 까닭이어도 이틀째면 저절로 안 풀린다고 봄). `daysMissedOf` 는 `autoHealth.ts` 것을 import.
   - `새 지메일`(지시문에 번호 더하기)·남겨 둠·옛 지시문·결제 실패 메일은 **카톡 안 함**(화면 그대로 — §11).
5. 예고(플래그 켜짐 + `sessionUntil` 있음): `nextWatchDay(today)` 의 10:00(한국) > `sessionUntil` 이고 `sessionUntil > now` → `login_soon`. (금요일 점검에서 월요일 새벽 4시 끝남이면 금요일에 예고 — 주말을 건너뜀.)
   이미 끝났으면(`sessionUntil ≤ now`) 예고 안 함 — 내일은 `no_run` 이 알림.
6. 이유가 하나도 없으면 `ok`, 있으면 `alert`(이유 목록 + 글 재료). 글 머리 차례: `no_run`/`failed` > 메일함 > `login_soon`.

`session_until` 은 **어사이드가 전용 화면에서 넣을 때**(`submitAutoReceipts` 첫 줄 `requireUser()` 가 돌려주는 `exp`)를 실행 줄에 적은 값. 실행이 없으면 갱신 안 됨 — 그래서 "가장 최근에 적힌 값"을 씀.

---

## §4 저장 자리 (CLAUDE.md 차례 ① → ② → ③)

① 이미 있는 jsonb 칸 —
- `it_ai_auto_runs.counts`(숫자만 검사)·`code`(`^[A-Za-z0-9_.:-]{0,60}$`)·`boxes`/`signals`: 실행 기록 자리. 가짜 실행 줄을 넣으면 **멈춤 판정·"하루 6번" 한도·실패 알림이 흐트러짐** ✗
- `it_ai_outlooks.facts`: 하루 한 줄이지만 **AI 에게 가는 재료**이고 예상 계산이 upsert 로 통째 덮음(표시가 사라져 카톡 두 번) ✗
- 공지 표(`it_notice_sends.occ_key`): 공지 줄이 꼭 있어야 함(위 '버린 안') ✗

② 안 쓰는 칸 — 없음(it_ai_auto_boxes 는 이름 목록 검사, 별명 20자).

③ 새로 — **한 블록(순서표 74)**: `supabase/ai_subscription_schema.sql` 맨 끝 `-- 블록 C (2026-12-30) — 자동 받기 멈춤 카톡: 점검 기록 표 · 실행 기록 로그인 끝 칸 · 깨움 일`

**C-① 새 표 `it_ai_auto_watch`** (점검일 하루 = 한 줄, 진짜 삭제 없음)

| 칸 | 종류 | 뜻·검사 |
|---|---|---|
| `day` | date PK | 점검한 날(한국). 기본값 없음 — **하루 한 줄 = 카톡 하루 한 통의 열쇠** |
| `mode` | text | `test`·`on`(그때 스위치). 기본값 없음 |
| `outcome` | text | `ok`·`alert`·`skipped`. 기본값 없음 |
| `skip_reason` | text '' | `^[a-z_]{0,24}$`, `outcome='skipped'` ⇔ 비지 않음 |
| `reasons` | text[] '{}' | `no_run`·`failed`·`box_logged_out`·`box_missed`·`login_soon` 꼴 검사(it_ai_holds_reasons_form 과 같은 모양), `outcome='alert'` ⇔ 1개 이상 |
| `message` | text '' | 보낸(보낼) 글 그대로. `alert` 면 1~1,000자, 아니면 ''. **`strpos(message,'@')=0`** |
| `room` | text '' | 그때 방 글자(≤60) |
| `sent_at` | timestamptz | 카톡 차지 = 보냄. `mode='test'` 면 늘 null(검사), `alert` 만 |
| `kakao_tried_at` | timestamptz | |
| `kakao_error` | text '' | `^[a-z0-9_]{0,40}$`(in_flight · uncertain_* · rejected_* · revert_failed) |
| `kakao_confirmed_at` · `kakao_confirmed_by` | timestamptz · text ''(≤20) | [확인함] — `sent_at` 있어야(검사) |
| `created_at` · `updated_at` | timestamptz | updated_at 트리거(본문 48번 `set_updated_at` 재사용) |

보안 = 우리 모델 그대로: **RLS 켜고 정책 없음** + anon·authenticated 권한 회수 + service_role 에 select·insert·update 만(**delete 안 줌**). 색인은 PK 하나로 충분(최근 줄 = `order by day desc limit 1`).

**C-② 칸 하나** `alter table it_ai_auto_runs add column if not exists session_until timestamptz;` — null = 모름(예전 줄·로그인 꺼짐). 앱은 칸 없음(42703/PGRST204 + 칸 이름 `session_until`)이면 그 칸만 빼고 한 번 다시(insertRun) — **SQL 전에 배포해도 자동 받기는 그대로**.

**C-③ 깨움 일** `select cron.schedule('it-ai-auto-watch', '40 1,2 * * *', $job$ select net.http_get(url := (Vault it_notice_cron_base) || '/api/cron/ai-auto-watch', headers := Bearer (Vault it_notice_cron_secret), timeout_milliseconds := 60000) $job$);`
- 공지 블록 W 와 같은 모양 · 이름이 `it-` 로 시작 → 기존 `it-cron-history-cleanup` 이 7일 넘은 실행 기록을 저절로 지움 · 같은 이름이면 고쳐 씀(다시 실행 안전).
- 맨 앞 확인(쉬운 말로 멈춤): 블록 A 표가 있나 · pg_cron·pg_net 확장 · Vault **이름** 두 개(값은 안 읽음) · 새 표 이름이 다른 것으로 있나.
- 끄기 예시(**실행 금지**): `select cron.unschedule('it-ai-auto-watch');`

README 순서표 74 한 줄(먼저 = 53 · 44, 다시 실행 = 됨) + `check_applied.sql` steps/want(표 `it_ai_auto_watch`·칸 `it_ai_auto_runs.session_until`·확장 pg_cron — 예약 일은 표 안의 줄이라 안 봄, 44·50번과 같게).

**73번과 묶기**: 73번(모델 사전 거울, `⬜`)은 "두 번째 실행이면 맨 앞에서 멈춤"이라, 한 붙여넣기 안에서 73이 멈추면 74까지 같이 취소됨(SQL Editor 는 한 번에 한 트랜잭션). → 73이 **정말 아직이면** 한 붙여넣기(74 → 73 차례), 이미 했으면 74만. 판단은 팀장이 건네기 전에 `check_applied` 결과로.

---

## §5 카톡 글 예시 (가짜 값 — 날짜·별명·주소는 예시)

멈춤(ⓐ):
```
[AI 결제 자동 받기 · 멈춤]
12월 30일(수) 10:40 확인 — 오늘 받은 기록이 없어요
마지막으로 받은 날: 12월 28일(월)
까닭은 대개 어사이드 브라우저의 IT 웹앱 로그인이 풀린 거예요(7일마다).
할 일: 어사이드 브라우저에서 IT 웹앱에 다시 로그인 → 루틴을 손으로 한 번(안 해도 내일 10시에 밀린 날을 저절로 메워요)
확인: https://(배포 주소)/ai-subscription
```

실패(ⓒ): 둘째 줄만 `오늘 받기가 중간에 멈췄어요(실패)`, 셋째 줄 없음.

메일함(ⓑ):
```
[AI 결제 자동 받기 · 못 본 곳]
12월 30일(수) 10:40 확인 — 받기는 끝났지만 2곳을 못 봤어요
· 지메일 3 (총무용) — 로그인이 풀렸어요
· ChatGPT 결제 화면 — 로그인이 풀렸어요
할 일: 어사이드 브라우저에서 위 계정에 다시 로그인(내일 10시 받기가 밀린 날을 저절로 메워요)
확인: https://(배포 주소)/ai-subscription
```

예고(ⓔ — 그날 다른 문제가 있으면 맨 아래 한 덩이로 붙음):
```
[AI 결제 자동 받기 · 로그인 곧 끝남]
어사이드 브라우저의 IT 웹앱 로그인이 1월 6일(수) 새벽 4시에 끝나요.
오늘 안에 어사이드 브라우저에서 IT 웹앱에 다시 로그인해 두면 내일 받기가 안 멈춰요.
```

규칙: 글은 서버가 DB 값으로 `autoWatch.ts watchMessage` 한 곳에서(1,000자), 링크 앞부분 = `lib/auth/groupware siteOrigin(requestOriginOf(headers))`(공지 깨움과 같음). `·` 줄 = 메일함 이름 + 별명(있으면) + `AI_AUTO_WHY_TEXT` 글(사본 금지 — import). 금액·메일 제목·상품·메일 주소·사람 이름(로그인 이름 포함) 없음.

---

## §6 기존 코드 재사용 · 확장 지점

| 쓰는 것 | 파일:함수 | 어떻게 |
|---|---|---|
| 끝난 실행 고르기 | `lib/aiSubscription/autoPeriod.ts lastFinished` | import |
| 못 본 영업일 | `autoHealth.ts daysMissedOf` · `autoPeriod.ts businessDaysAfter` | import |
| 실행·메일함 읽기 | `autoStore.ts listRuns` · `readLastFinished` · `listBoxes` | import(새 읽기 하나만 더함 — `readLatestSessionUntil`) |
| 까닭 글 | `autoTypes.ts AI_AUTO_WHY_TEXT` | import |
| 오늘·날짜 더하기 | `lib/contracts/renewal kstTodayYmd · addDaysYmd` | import |
| 공휴일 | `lib/notice/duty.ts DUTY_HOLIDAYS` | import(사본 금지) |
| 방 글자 | `lib/notice/config.ts NOTICE_IT_ROOM` | import(사본 금지) — 그 줄 주석에 "AI 자동 받기 알림도 이 방" 한 줄 |
| 비밀값 비교 | `lib/stockExport/keyCheck.ts keyMatches · EXPORT_KEY_MIN_LENGTH` | 공지 라우트와 같은 코드 |
| outbox | `lib/messengerOutbox.ts enqueueOutbox` | **새로 부르는 여섯째** — 머리 주석 목록 + CLAUDE.md 목록 같이 |
| 로그인 끝 시각 | `lib/auth/session.ts requireUser()` 의 `exp` | `submitAutoReceipts` 에서만(사람 경로). **cron 경로 파일은 session import 금지** |
| 문지기 | `lib/auth/rules.ts gateDecision` 의 `/api/cron/*` GET 공개 | 변경 0 |

---

## §7 작업 분해 (서로 겹치지 않게)

### db-schema (정규화)
- `supabase/ai_subscription_schema.sql` 맨 끝 **블록 C** (§4 C-①·②·③ + 맨 앞 확인 + 되돌리기 예시 주석).
- `supabase/README.md` 순서표 74 한 줄 + "지금 실행할 것" 한 줄 · `supabase/check_applied.sql` steps/want.
- → **sql-review**(방화벽): `@` 검사·delete 권한 없음·Vault 이름만 확인·`it-` 이름·되돌리기 예시 실행 금지 표시·건네는 판(짧게, "이미 있으면 멈춤" 블록은 남김).

### ui-designer (고화질) — **이번엔 안 부름**
기존 자동 받기 상태 상자의 한 줄 모양(`.ais-*` 이미 있는 클래스)만 재사용, 새 CSS 0, `app/globals.css` 안 건드림. qa-checker 가 1920·1280·390 확인.

### developer (구동민)
| 파일 | 할 일 |
|---|---|
| `lib/aiSubscription/watchConfig.ts`(새, 순수 상수) | `AI_WATCH_MODE: 'off'\|'test'\|'on' = 'test'` · `AI_WATCH_LOGIN_SOON = true` · `AI_WATCH_BOX_DAYS = 2` · `AI_WATCH_ROOM = NOTICE_IT_ROOM`(import) · `AI_WATCH_CHECK_HOUR = 10`(예고 계산용 — 루틴 시각) |
| `lib/aiSubscription/autoWatch.ts`(새, 순수) | `isWatchDay` · `nextWatchDay` · `planWatch`(§3) · `watchMessage`(§5) · `watchView`(대시보드 줄 글·색 — 오늘 점검일인데 11:50 넘어 줄이 없으면 주황 "오늘 점검 기록이 없어요 — 깨움 확인", 마지막 점검이 2점검일 넘게 없으면 빨강) |
| `lib/aiSubscription/watchStore.ts`(새, server-only) | `it_ai_auto_watch` 읽고 쓰는 **유일한 곳**: `readWatch(day)` · `readLatestWatch()` · `insertWatch`(23505 → `already`) · **`deliverAiWatchKakao(day)`**(enqueueOutbox import 는 여기 한 곳) · `confirmAiWatch(day, expectedUpdatedAt, by)`. 오류는 code 만, 표 없음(42P01/PGRST205) 판정 |
| `lib/aiSubscription/watchRun.ts`(새, server-only) | `runAiWatch({ origin, now })` — §2 3~7. **`lib/auth/session` import 금지**, 예외 안 던지고 결과 code 로 |
| `app/api/cron/ai-auto-watch/route.ts`(새) | GET 만, `dynamic='force-dynamic'`·`maxDuration=60`, CRON_SECRET(공지 라우트 그대로) → `runAiWatch`, `Cache-Control: no-store`, 로그 `[ai-watch]` |
| `lib/aiSubscription/autoStore.ts` | `insertRun` 에 `sessionUntil?: string \| null` + 칸 없음이면 빼고 한 번 다시 · `readLatestSessionUntil()`(mode 'on', not null, 최신 1줄) |
| `lib/aiSubscription/autoRun.ts` | `runAuto` 입력에 `sessionUntil` 받아 `insertRun` 두 곳에 넘김 |
| `app/ai-subscription/autoActions.ts` | `submitAutoReceipts`: `const u = await requireUser()` → `u?.exp` 를 ISO 로 넘김 · 새 액션 `confirmAiWatchKakao`(첫 줄 requireUser + 같은 사이트, revalidatePath 0) |
| `lib/aiSubscription/autoTypes.ts` · `autoStatus.ts` | `AiAutoStatus` 에 `watch`(watchView 결과 + 확인용 day·updatedAt)·`sessionUntil` — `loadAutoStatus` 에서 읽기(못 읽으면 null, 화면은 줄 숨김). **홈 한 줄(`loadAutoSummary`)은 안 바꿈** |
| `components/aiSubscription/AutoStatusBar.tsx` | 두 줄 + 모름일 때 `[확인함]`(D11). 핸드폰도 같은 줄(줄바꿈 허용) |
| `lib/supabase/server.ts` | `AI_AUTO_WATCH_TABLE = 'it_ai_auto_watch'` 한 줄 |
| `lib/messengerOutbox.ts` | 머리 주석 "지금 부르는 곳" 에 여섯째 줄 |
| `lib/notice/config.ts` | `NOTICE_IT_ROOM` 주석 한 줄(값 변경 0) |
| 글 | `lib/manual/docs/aiSubscription.ts`(멈춤 알림 꼭지 + updated) · `lib/releases.ts`('on' 켜는 커밋 때) · `CLAUDE.md` AI 구독 결제 절 + ITAS 절의 outbox 목록 |

### integration-rules (연동희) — **구현 전·후 두 번**(새 카톡 한 길)
- 한 길·차지·되돌림(408 뺀 4xx 만)·모름·재시도 0·저장된 글 그대로 · 하루 한 줄 열쇠로 두 번 깨움이 한 통 · 방 글자 import · 글에 `@`·금액·제목 없음 · 로그 값 없음 · cron 경로 session import 없음.
- `'on'` 으로 올리는 커밋 때 한 번 더.

### qa-checker (이상무)
- tsc·build·범위(위 표 밖 파일 diff 0, 특히 `components/inventoryStatus/*`·`components/modelCatalog/*` 등 다른 작업 파일 0).
- `planWatch` Node 시험: 평일 기록 없음 → no_run · 오늘 완료 → ok · 지메일 3 로그인 풀림(별명 있음) → 글에 별명 · 도는 중 5분 → wait · 11:40 도는 중 70분 → failed · 실패만 → failed · 토요일·2027-02-08 → day_off · 자동 받기 test → auto_off · 금요일 + 월요일 04:00 끝 → login_soon / 목요일 → 없음 · 이제 안 봄 메일함 → 무시 · not_finished 1일 → 무시 / 2일 → box_missed · 모든 글 `@` 없음·1,000자 안.
- insertRun 칸 없음 갈래(가짜 42703) · 대시보드 1920·1280·390.

### deploy-check — 커밋 전후.

---

## §8 위험 · 알고 갈 것

1. **감시 장치 자체가 멈추면 카톡이 안 옴**(Vercel 장애 · pg_cron · Vault 비밀값 ≠ Vercel `CRON_SECRET` — 12-15 공지 예약에서 실제로 401 이 났었음). 대시보드 줄(D11)과 운영실 점검(`it_ai_auto_watch` 최근 줄·`net._http_response`)으로만 앎. `CRON_SECRET` 을 바꾸면 공지 예약과 **같이** 멈추고 같이 고쳐짐.
2. 카톡봇(폰)이 꺼져 있으면 outbox 에는 들어갔는데 방엔 안 감 — 앱은 '보냄'으로 봄(다른 카톡 기능도 같음).
3. 회사 휴무일·창립기념일처럼 목록에 없는 날 PC 가 꺼져 있으면 헛알림 한 통. `DUTY_HOLIDAYS` 는 2027년 말까지 — 해마다 공지 담당과 같이 더함.
4. `session_until` 은 전용 화면에서 넣은 브라우저의 로그인. 사람이 자기 브라우저로 전용 화면에서 넣으면 그 사람 로그인 끝 시각이 적혀 예고가 틀릴 수 있음(전용 화면은 어사이드만 여는 곳 — 드묾). `SESSION_NOT_BEFORE` 를 올리면 예고 없이 다음 날 멈춤 알림이 감.
5. 로그인을 끄면(`AUTH_MODE='off'` 비상) `exp` 가 없어 예고가 멈춤 — 멈춤 알림은 그대로.
6. 10:40 에 막 시작한 실행이 11:40 전에 죽으면 11:40 이 '실패'로 알림 — 그 뒤 실행은 안 봄(하루 한 번).
7. 별명 칸이 카톡에 나감 — 사람 이름을 별명으로 적으면 방에 보임(별명은 20자·`@` 금지라 메일 주소는 못 들어감).
8. IT 공지방이 "공지만 쓰는 방"에서 "공지 + 자동 알림 방"이 됨 — 방에 IT 밖 사람이 있으면 알림이 소음(Q1).
9. 73번과 한 붙여넣기로 묶을 때 73이 이미 실행됐으면 둘 다 취소됨(§4 끝) — 건네기 전 확인.
10. `insertRun` 은 매일 받기의 뜨거운 길 — 칸 없음 갈래를 틀리면 자동 받기 자체가 멈춤. qa 시험 필수, 배포 다음 날 대시보드 '받았어요' 확인.

---

## §9 켜는 순서

1. 코드 배포(`AI_WATCH_MODE='test'`) — 이때 SQL 전이라 라우트는 불려도 503 no_table(부르는 일도 아직 없음), 자동 받기는 그대로.
2. sql-review 통과 → 사용자가 **SQL 74번 한 번**(73번이 아직이면 같이) → 순서표 ✅.
3. 다음 점검일 10:40 뒤 대시보드: "카톡 멈춤 알림(시험) — 오늘 10:40 점검: 이상 없음 / 보냈을 글 …" 확인 + 운영실이 `net._http_response` 200 확인.
4. 사용자 **"켜"** → integration-rules → `AI_WATCH_MODE='on'` 한 줄 커밋 + `lib/releases.ts`·설명서·CLAUDE.md 글이 거짓이 안 됐는지 같이(★ 스위치 커밋도 작업 끝).
5. **첫 카톡은 사용자와 같이**: 오늘(12-30) 다시 로그인했으면 다음 예고는 **1월 5일(화) 10:40**(1월 6일 새벽 4시 끝남 예정) — 그날 방에 온 글을 같이 봄. 그 전에 멈추면 그 멈춤 알림이 첫 글.
- 비상 끄기 = `AI_WATCH_MODE='off'` 한 줄(라우트가 DB 도 안 읽음). 예고만 끄기 = `AI_WATCH_LOGIN_SOON=false`. 깨움까지 멈추려면 블록 C 끝 예시 `cron.unschedule`(팀장 확인 뒤).

---

## §10 사용자에게 물을 것 (추천안 먼저 · 최대 3개)

1. **알림 방** — 추천: **IT 공지방**(봇이 이미 있어 바로 됨). 그 방에 IT 팀 밖 사람이 있어 소음이 되면, IT 팀원만 있는 방 이름을 글자 그대로 알려 주시고 봇을 초대해 주세요.
2. **언제 볼지** — 추천: **평일 10:40 한 번(공휴일 뺌, 놓치면 11:40)**. 주말에 멈춘 것은 월요일 10:40 에 알려요. 주말·공휴일에도 루틴이 돌게 PC 를 켜 두시고 그날도 알림을 받고 싶으면 "매일"이라고 해 주세요.
3. **로그인이 풀리기 전날 미리 알림** — 추천: **예**. "내일 새벽 4시에 어사이드의 IT 웹앱 로그인이 풀려요 — 오늘 다시 로그인해 두세요" 한 통이 가요. 멈춘 뒤 알리는 것보다 아예 안 멈추게 막아요. (아니요면 SQL 이 칸 하나만큼 더 짧아질 뿐, 나머지는 같음.)

정해 둔 것(묻지 않음): 다시 정상 알림 안 보냄(D2) · 고칠 때까지 점검일마다 한 통(D3) · 메일함 로그인 풀림도 같은 한 통에(D1).

---

## §11 하지 않을 것 (범위 밖)

- 어사이드가 스스로 로그인하기·비밀번호 저장(사용자가 막아 둠).
- 결제 실패 메일·남겨 둔 영수증·옛 지시문·목록에 없는 지메일·다달이 결제 안 보임 → 카톡(화면 알림 그대로 — 원하면 다음에 같은 표에 이유만 더함).
- 다시 정상 알림 · 하루 두 통 이상 · 자동 다시 보내기 · `🔁 다시 보내기` 단추(다음 날 점검이 새 글을 보냄).
- 홈 카드 한 줄(`loadAutoSummary`) 바꾸기 · `autoHealth.ts` 글 바꾸기.
- vercel.json crons · Vercel 환경값 · Vault 새 값 · 새 카톡방 만들기(Q1 답이 "새 방"일 때만 방 글자 한 줄).
- 감시 장치가 멈춘 것을 카톡으로 알리기(카톡을 보낼 그 장치가 멈춘 것이라 불가 — 화면 줄로만).
