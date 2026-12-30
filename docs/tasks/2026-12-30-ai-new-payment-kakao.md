# AI 구독 결제 — 새 결제가 들어오면 TFT 방에 카톡 (2026-12-30 팀장 설계)

사용자 요청(2026-12-30, 글자 그대로): "ai구독결제 카톡으로 이미지 보낼수있게 해줘 복사해서 카톡에 붙여넣을수있게 그 다음에는 내가 하지 않아도 새로운 데이터가 들어오면 자동으로 카톡으로 보내지게 해주고 카톡방은 "퍼스트전산 ERP 구축 TFT" 방이야"
→ 이미지 복사 단추는 따로 배포함(4c25872). 이 문서는 **자동 카톡** 부분.

사용자 답(2026-12-30): **금액 보여도 됨** · **멈춤 알림은 IT 공지방 그대로**(새 결제 보고만 TFT 방). 봇 초대·방 글자 확인은 아직 → `'on'` 은 그 확인 + 사용자 "켜" + integration-rules 뒤.

앞 설계 `docs/tasks/2026-12-30-ai-auto-stop-kakao.md`(멈춤 알림)와 **같은 깨움·같은 규칙**을 씀. 다른 점만 적음.

## §0 결정 표 (본문보다 우선)

| # | 정한 것 | 까닭 |
|---|---|---|
| N1 | **언제** = 멈춤 점검과 같은 깨움(평일 10:40, 놓치면 11:40 — pg_cron `it-ai-auto-watch` 그대로, 새 cron 0). 주말·공휴일엔 안 보내고 **다음 평일에 그동안 들어온 것을 모아** 한 통 | 자동 받기는 10:00 에 돌고 보통 10분 안에 끝남. 깨움을 하나 더 만들면 SQL·Vault 일이 늘어남 |
| N2 | **무엇을** = 지난 보고 뒤로 **새로 들어온 영수증**(`it_ai_receipts.created_at` > 지난 보고의 `until_at`, state ≠ void). 자동 받기·붙여넣기·직접 넣기 가리지 않음. 첫 보고는 그날 한국 00:00 부터 | "새로운 데이터가 들어오면" = 새 영수증. 결제일이 아니라 **들어온 때** 기준이어야 늦게 온 영수증도 한 번 보고됨 |
| N3 | 새 영수증이 0건이면 **안 보냄**(줄도 안 만듦 — until_at 은 안 움직임) | 소음 방지 |
| N4 | **하루 한 통**(day 열쇠) — 같은 날 10:40·11:40 둘 다 돌아도 한 통. 11:40 은 10:40 에 차지 안 된 줄만 이어받음(멈춤 알림 C2 와 같은 결) | 중복 방지 |
| N5 | **방** = `퍼스트전산 ERP 구축 TFT`(사용자가 준 글자 그대로) — `lib/aiSubscription/watchConfig.ts AI_REPORT_ROOM` **한 줄이 원본**(사본 금지). 멈춤 알림 방(`AI_WATCH_ROOM` = IT 공지방)과 따로 | 사용자 답 |
| N6 | **글**(1,000자, 서버가 DB 값으로 한 곳에서): 머리 `[AI 결제 · 새 결제 n건]` · 영수증마다 한 줄 `· 서비스 이름(종류) — MM-DD · 금액`(원화 = 약 n만 원 / 달러 = $x(약 n만 원) — 환율은 화면과 같은 `wonOf`) · 10줄 넘으면 `외 n건` · `확인 필요` 줄은 끝에 `(확인 필요)` · 이번 달 합계(지난달 대비) 한 줄 · 앱 링크 | 사용자 "금액 보여도 돼" |
| N7 | 글에 **안 넣는 것**: 메일 주소·메일 제목·보낸 곳 도메인·카드 끝 4자리·영수증 번호·메모·사람 이름. 서비스 이름은 서비스 사전 이름(`vendors.ts`) — 어사이드가 적은 원문(`vendor_text`·`product`) 금지. DB 검사로 `@` 금지 | 금액 말고는 멈춤 알림과 같은 기준 |
| N8 | **스위치 `AI_REPORT_MODE`**(`watchConfig.ts`): `'off'` · **`'test'`(배포 값 — 판정과 "보냈을 글"만 기록, 대시보드에 보임)** · `'on'`(카톡 — 봇 초대·방 글자 확인 + 사용자 "켜" + integration-rules 뒤) | 멈춤 알림과 같은 결 |
| N9 | **저장** = 새 표 `it_ai_report_sends`(SQL 순서표 **75**) — 하루 한 줄: day PK · mode · receipt_count · since_at · until_at · message · room · sent_at · kakao_tried_at · kakao_error · kakao_confirmed_at/by · created/updated. `it_ai_auto_watch` 에 칸을 더하지 않는 까닭: 그 표는 "멈춤 점검 결과" 한 통의 열쇠이고, 방·글·차지가 다른 두 번째 카톡을 같은 줄에 넣으면 제약(`kakao_only_on_alert` 등)이 뒤엉킴 | CLAUDE.md 저장 차례 ①②③ — 이미 있는 jsonb·칸으로는 "하루 한 통 차지"를 못 함 |
| N10 | 카톡 한 길 = `watchStore.ts` 안 새 함수 `deliverAiReportKakao`(**outbox 를 부르는 파일은 여섯 그대로** — 같은 파일에 둠). 규칙은 `deliverAiWatchKakao` 와 같음(sent_at 조건부 차지 뒤 1번 · 확실한 거절만 되돌림 · 모름은 [확인함] · 재시도 0 · 저장된 글 그대로) | 파일 수를 안 늘림 |
| N11 | 순서 = 깨움 한 번에 ① 멈춤 점검(지금 그대로) ② 새 결제 보고. ②가 실패해도 ①의 결과는 그대로, ①이 실패해도 ②는 돎(서로 예외를 안 넘김) | 서로 막지 않게 |
| N13 | **구간 끝 `until_at` = 깨운 시각 − 5분**(가장 늦은 영수증 시각이 아님) — 영수증 넣기는 트랜잭션 시작 시각이 `created_at` 이라, 늦게 커밋된 묶음이 이미 지나간 구간에 떨어져 **영영 빠지는** 일을 막음(Vercel 함수 60초라 5분이면 넉넉). 그 5분 안에 들어온 것은 다음 보고 | 빠짐 0 |
| N14 | 10:40 깨움 때 **오늘 자동 받기가 아직 돌고 있으면**(멈춤 점검 `planWatch` 가 `wait` 를 낸 경우와 같은 근거) 보고도 기다림(줄 안 만듦) → 11:40 깨움은 끝났든 말든 보냄 | 그날 자동 받기분이 하루 늦게 가지 않게 |
| N15 | **시험(`test`) 줄도 구간을 씀** — since = mode 와 상관없이 가장 늦은 줄의 until_at. 그래서 `'on'` 첫날은 전날 시험 보고 뒤부터만 보냄(켜는 날 시험 기간 결제가 한꺼번에 몰려 나가지 않게) | 검사실 질문(구간 기준)에 대한 팀장 답 |
| N12 | 대시보드 자동 받기 상자에 한 줄 더: `새 결제 카톡 보고(시험 — 카톡 안 감): 12-31 10:40 — 2건 · 보냈을 글 보기` / 보냄 / 갔는지 모름 [확인함] | 멈춤 알림 줄과 같은 모양(기존 클래스만) |

## 사람이 할 일
1. SQL 순서표 75번 한 번(새 표 하나).
2. 카톡 봇을 `퍼스트전산 ERP 구축 TFT` 방에 초대 + 방 이름 글자 확인(띄어쓰기까지).
3. 시험 기록 확인 뒤 "켜".

## 작업 분해
- db-schema: `ai_subscription_schema.sql` 맨 끝 블록 D(새 표 하나 — 74번 블록 C 의 `it_ai_auto_watch` 와 같은 권한·검사 결, `@` 금지, 카톡 칸은 on 줄에만) · README 75 · check_applied.
- developer: `watchConfig.ts`(AI_REPORT_MODE·AI_REPORT_ROOM·줄 수 상한) · 순수 `lib/aiSubscription/reportKakao.ts`(새 — 고르기·글 만들기, 시계 없음) · `watchStore.ts`(표 읽고 쓰기 + `deliverAiReportKakao`) · `watchRun.ts`(②단계) · `autoStatus.ts`·`autoTypes.ts`·`AutoStatusBar.tsx`(한 줄 + [확인함] — `confirmAiWatchKakao` 와 같은 결의 액션) · `lib/supabase/server.ts`(표 이름 상수) · 설명서.
- integration-rules 전·후 · qa-checker · deploy-check.

## 하지 않을 것
- 카톡으로 그림 보내기(봇은 글만 — 그림은 대시보드 `📋 이미지 복사` 단추로 사람이 붙여 넣음).
- 월간 보고(따로 요청 오면).

## 검사실 조건 R1~R22 (2026-12-30 연동희 — 구현 전, 하나라도 빠지면 푸시 금지)
- R1 하루 열쇠 = day PK, insert 후 23505 면 "이미 있음"으로 다시 읽기(upsert 금지) · R2 차지 = mode='on'·room=AI_REPORT_ROOM·kakao_error=''·sent_at is null 조건부 update 한 문장 + .select() 영향 줄, 0줄 = already · R3 11:40 은 차지 안 된 줄만 이어받음(sent_at 있으면 already, kakao_error 있으면 그날 다시 안 보냄) · R4 두 깨움 동시여도 줄 1·카톡 1(R1·R2 로만 — 메모리·시각 비교 금지)
- R5 since = 지난 줄 until_at(첫 보고는 그날 한국 00:00), until_at 은 줄 만들 때 한 번 정하고 안 바꿈, 한국 날짜 Intl Asia/Seoul · R6 (since, until] 를 한 함수에서만, created_at == until_at 경계 Node 시험 · R7 until_at = now − 여유(상수 한 곳 — N13 5분) · R8 건수·글 목록·구간이 같은 목록에서 · R9 기준은 created_at 하나, void 제외, 보고한 뒤 고치거나 void 해도 다시 안 보냄 · R10 0건이면 줄 안 만듦, 주말·공휴일은 DUTY_HOLIDAYS(멈춤 점검과 같은 판정)
- R11 deliverAiReportKakao 첫 줄 AI_REPORT_MODE !== 'on' 이면 즉시 반환(DB·outbox·클라이언트 0) · R12 test 줄은 차지 안 함 + DB 검사 이중 · R13 AI_REPORT_MODE 와 AI_WATCH_MODE 별개 · R14 'on' 은 사용자 "켜" + 봇 초대·방 글자 확인 + integration-rules 뒤, 설명서·릴리스 "시험 중" 글도 같이
- R15 방 글자 원본 = watchConfig.ts AI_REPORT_ROOM 한 줄, 줄에 room 저장·차지 때 다르면 room_changed, AI_WATCH_ROOM 과 같은 값이면 시험이 잡음 · R16 enqueueOutbox import 는 watchStore.ts 한 곳(여섯 유지)
- R17 글은 순수 reportKakao.ts 한 곳, 1,000자, 넘으면 "외 n건"(줄 중간 자르기 금지), 10줄 상한, 합계는 전체 기준 · R18 금지 글자(메일·제목·도메인·카드 끝자리·영수증 번호·메모·사람 이름·vendor_text·product), 서비스 이름은 vendors.ts 사전 이름(없으면 '기타'), 앱에서도 @ 거름 · R19 원화는 wonOf, 환율 없으면 "환율 없음"(0원 섞지 않음), 합계·지난달 대비도 같은 함수
- R20 ① 멈춤 점검 ② 보고 각각 try/catch, 새 표 없음이면 보고만 no_table, 'off' 면 DB 도 안 읽음, CRON_SECRET 순서·lib/auth/session import 금지 유지 · R21 로그 = 접두 + code·건수·ms·mode 만(금액·서비스 이름·글·id·구간 날짜 금지), Supabase 오류 code 만, 전용 화면(/ai-subscription/auto) 답엔 이 글 금지 · R22 [확인함] = requireUser + 같은 사이트 + updated_at 조건부
