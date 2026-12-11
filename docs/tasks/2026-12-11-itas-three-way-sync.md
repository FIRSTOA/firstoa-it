[기획실 도면우]

# ITAS 세 곳 맞추기 — ITAS ↔ CS 필드앱 ↔ 'IT AS접수' 누적 시트 — 설계안 (2026-12-11)

작성: 기획실 도면우 · 상태: **사용자 답 QS1~QS4 받음 · 남은 질문 3개(§19) · 코드 0줄**
앞 설계: `docs/tasks/2026-12-10-itas-window.md`(② — 맨 위 사용자 답 → §12-4 C1~C13 → M1~M47) · `docs/tasks/2026-12-03-itas.md`(「①' 읽기만」 K1~K18) · 시트 쓰기 본보기 = CLAUDE.md 「IT재고 시트 쓰기」(`lib/inventory/sheetCellPlan.ts`) · 시트 = 거울 본보기 = 「오버홀 사양」(`lib/overhaulSpec/*` 스위치).
**구현 순서**: `docs/tasks/2026-12-11-itas-ai-guide-photos.md`(AI 안내·처리 사진·카톡, SQL 순서표 40) 가 **끝난 뒤** pull 하고 시작(QS4). 그 문서와 겹치는 파일: `ItasDetailView.tsx`·`app/globals.css`·`supabase/itas_schema.sql`·`supabase/README.md`·`supabase/check_applied.sql`·`lib/manual/docs/itas.ts`·`lib/releases.ts`.
**이 문서가 ② 설계의 C7(시작점 둘)·M26(cs_changed 보류 표시)·M29(처리 표 안 건드림)·M34·M47·Q4·§19("누적 시트 쓰기" 범위 밖)보다 우선.** 결정 표(§1 SY1~SY40)가 본문보다 우선.
크기: **큼** — 새 외부 쓰기 1곳(누적 시트 처리 세 칸), CS 로 보내는 시작점 1곳 더함, 처리 표를 받기 쪽이 고치게 됨(저장 합치기 필요), SQL 블록 1(순서표 41 → **구현 때 42** — 2026-12-11 「멈춘 이유」 블록 B3 이 41 을 먼저 씀, 이 문서의 "41"·"SQL 41번"은 모두 42 로 읽을 것, 블록 이름 A3 은 그대로), 배포 4번(스위치마다).

---

## 0. 사용자 말 · 답 (2026-12-11 — 본문보다 우선)

> "it as는 시트에 적어도 필드에서 해도 it 웹앱에서도 하고 다 동기화가 되고 싶어"

| QS | 답 | 반영 |
|---|---|---|
| QS1 "시트" | **'IT AS접수' 누적 시트**(CS 원격 시트 아님 — 그건 CS 창구 R2 가 씀) | 시트 거울 = 누적 시트 처리 세 칸(SY2·SY14~SY23) |
| QS2 같은 칸을 두 곳에서 다르게 | **저절로 덮지 않고 ⚠ → 사람이 하나 고르면 세 곳에 맞춤** | SY5·SY11·SY12 |
| QS3 누적 시트에 줄이 없는 접수 | **있는 줄만 먼저**(1단계). 새 줄 만들기는 원격팀과 "옮겨 적지 않기"를 정한 뒤 2단계 | SY3 · §17 방향만 |
| QS4 순서 | AI 안내·전후 사진 먼저, 이 동기화는 그 뒤 | 위 "구현 순서" |

### 0-1. 앞 설계(②)에서 바뀌는 점

| ② 에서 | 이번 |
|---|---|
| CS 에서 바뀐 칸 = "↔ CS 에서 바뀜" + [CS 값으로 채우기](사람이) | **저절로 ITAS 처리 줄에 받아들임**(받을 수 있는 값일 때만 — SY5·SY6). 남는 것 = 둘 다 바뀜(⚠)·못 받음(✋) |
| 누적 시트 값 = 상세 "시트에 적힌 처리" 상자에 보여 주기만, 숫자에 안 셈(Q4) | 저절로 받아들임 + ITAS 값을 시트에 씀(거울). **⚠ 고를 것·시트 못 씀은 셈**, 시트가 늦은 것(줄 없음·쓰는 중·꺼짐)은 여전히 안 셈 |
| C7 CS 로 보내는 시작점 둘(저장 뒤 after()·사람 단추) | **넷**: + 고르기 뒤 · **받기 라우트 after() 의 이어 보내기**(그 요청에서 시트 값을 받아들인 접수만, 한 차례 2건, 잠금 안 기다림 — SY26). 실패 뒤 자동 재시도 0 은 그대로 |
| M29 보내기는 처리 표를 안 건드림(열린 입력 창 가짜 충돌 막기) | 보내기·거울은 여전히 안 건드림. 단 **받아들이기는 처리 표를 고침**(work.ts 한 곳) → 열린 입력 창은 **저장 합치기**(SY28)로 |
| M26 'cs_changed' 보류 줄 = 보내기 상자 [그래도 보내기]·[CS 값으로 채우기] | 그 줄은 **세 곳 맞추기 상자의 ⚠**로 옮김([이 값으로 맞추기] = 그래도 보내기 + 시트까지). 보내기 상자엔 지우기·막힘 보류만 남김 |
| M34 [IT AS접수 시트에 붙일 값] 늘 펼침 | 거울이 못 쓸 때만(꺼짐·줄 없음·못 씀·밀린 줄 처리내용) |
| M47 처음 열기 기준값 = 창구 값, 누적 값으로 채운 칸은 기준 '' | 그대로 + **CS·시트 값이 둘 다 있고 다른 칸은 시트 기준도 ''** → ⚠ 로 시작(열기만으로 시트를 덮지 않게 — SY30) |
| ②·①'' "'IT AS접수' 누적 시트 쓰기" 범위 밖, `sheetSource.ts`·`sheetRow.ts` 쓰기 0 | 쓰기는 **새 파일 `lib/itas/ledgerWrite.ts` 한 곳**. `sheetSource.ts`·`sheetRow.ts` 는 그대로(쓰기 함수 0 검사 유지) |
| I6 가져오기(importer)는 처리 표 import 금지 | **그대로**. 받아들이기는 새 `accept.ts` 가 계산하고 처리 표 쓰기는 `work.ts` 함수로만 |

---

## 1. 결정 표 (SY1~SY40 — 본문보다 우선)

### 공통
| # | 결정 | 이유 |
|---|---|---|
| SY1 | **가운데 = ITAS 처리 줄(`it_itas_work`)**. 세 곳 = ITAS · CS(필드앱 DB + 원격 시트 — 창구 R1/R2 로만) · 'IT AS접수' 누적 시트(처리 세 칸만). CS 원격 시트는 우리가 직접 안 씀 | CLAUDE.md "앱 DB 가 원본, 시트는 끌 수 있는 거울" |
| SY2 | 맞추는 칸: CS 다섯(처리자·처리여부·처리내용·시작·종료 — Q3 그대로), 시트 셋(**처리여부·처리자·처리내용** — 머리 이름으로 찾음, 지금 E·H·U). 시작·종료는 시트에 칸이 없음 | 시트 실측(§2-2) |
| SY3 | **대상 접수 = 처리 줄이 있는(ITAS 에서 한 번이라도 연) 접수**, 흡수 안 됨. 시트 쪽은 누적 열쇠(`sheet_key`) 있음 · `sheet_gone` 아님 · 접수일 **120일 안**(누적 읽기 deep 4달과 맞춤). CS 쪽은 창구 열쇠(`app_key`·`cs_sheet_key`) 있음 · 지움·IT 아님 아님. **처리 줄 없는 접수는 지금처럼 보여 주기만**(§19 Q1 추천) | 처리 줄 없이 맞추면 옛 접수 수백 건에 ⚠ 가 한꺼번에 생기고, 처리 줄을 저절로 만들면 합치기(K13 "둘 다 기록이면 안 합침")가 막힘 |
| SY4 | 칸마다·쪽마다 비교 = 지금 `compareHandling` 규칙 그대로(same / ours / theirs / both). 기준값: CS = `baseFor(cs_base.app, push ack)` 그대로, **시트 = 새 `ledgerBaseFor(cs_base.sheet, 거울 ack)`**(같은 "더 나중" 규칙) | 규칙 한 곳 — ② 에서 검증된 것 재사용 |
| SY11 | ⚠·✋ 는 **저장하지 않고 읽을 때 계산**(순수 `syncPlan.ts syncViewOf` 한 곳 — 상세·목록 공용) | 기준값·사본이 바뀌면 저절로 따라감, 표 칸 늘지 않음 |
| SY32 | 스위치 `lib/itas/config.ts`: `ITAS_SYNC_ACCEPT: 'off'\|'cs'\|'all'` · `ITAS_LEDGER_MIRROR: 'off'\|'test'\|'on'` · `ITAS_SYNC_RELAY: 'off'\|'on'`. **첫 커밋 전부 'off'**. 값을 올리는 커밋은 사용자 승인 뒤, MIRROR·RELAY 는 integration-rules 전후 | ② 스위치와 같은 방식 · 한 줄로 끔 |
| SY37 | 로그·응답·상태 code: **code·건수·줄 번호만**(시트 값·업체·처리내용·열쇠 글자·시트 ID 금지). 거울 ack·`synced.prev`(처리내용 글)는 상세 응답에만 | ② C10 |
| SY40 | SQL = `supabase/itas_schema.sql` 맨 끝 **블록 A3**(순서표 **41**) — §9 | AI 문서가 40 |

### 받아들이기 (CS·시트 → ITAS)
| # | 결정 | 이유 |
|---|---|---|
| SY5 | 칸 하나에서 **한 쪽만 'theirs'(그쪽이 바뀜, ITAS 는 기준 그대로)** 이고 받을 수 있는 값이면 ITAS 처리 줄에 저절로 넣음. 두 쪽 다 theirs 면 **두 값이 같을 때만**. 어느 쪽이 'both' 이거나 두 theirs 값이 다르면 **⚠(아무 데도 안 씀)** | QS2 |
| SY6 | **못 받는 값(✋ — 표시만)**: ① 지우기(값 → 빈칸 — Q2 추천) ② 처리여부가 9개 꼴이 아님(시트 자유 글 — `matchResultOption` 빈 값) ③ 가린 번호 꼴(`hasMaskedPhone`) ④ 처리내용 2000자 이상(시트 읽기가 2000 에서 자름 — 잘린 글을 받으면 되돌려 쓸 때 시트를 자름) ⑤ 처리자 20자 넘음 ⑥ **CS 원격 탭 목록 값**(보관 표 1시간 늦음 — 원격 탭만 접수는 키 조회로 바로 읽은 값(`_freshAt` 70분 안·`_stale` 아님)만) ⑦ **시트 사본이 우리 마지막 시트 쓰기보다 먼저 읽힌 것**(`sheet_handling._readAt ≤ 거울 ack_at` — SY24, 되돌림 막기) ⑧ 그 접수 CS 보내기가 'sending' / 거울이 'writing' 중 | 잘못 받은 값이 나머지 두 곳으로 퍼지는 것을 막음 |
| SY7 | 받아들이기 쓰기 = **`work.ts acceptItasWork` 한 곳**(처리 표 쓰는 파일은 여전히 work.ts 하나). `updated_at` 조건부(다르면 이번엔 건너뜀), `updated_by = 'ITAS 자동맞춤'`(상수 `ITAS_SYNC_ACTOR`), 새 칸 `synced` 에 칸마다 `{from:'cs'\|'ledger', at, prev}`. status 는 `workStatusOf` 로 다시(보류 유지), `cs_unsent_at` 다시 계산 | 처리 표 쓰는 길 하나 · "누가 바꿨나"가 보임 · prev 로 되돌릴 길 |
| SY8 | 받아들인 칸의 기준값: **받은 쪽 기준만 그 값으로, 다른 쪽은 옛 기준 유지**(= 저장과 같은 `nextBaseOnSave` 를 두 쪽에, 옛 기준은 각 쪽 실효 기준 `baseFor`·`ledgerBaseFor`) → 다른 쪽이 'ours' 가 되어 거울·이어 보내기로 감 | 핑퐁 없음(SY27) |
| SY9 | 받아들이기가 도는 곳 = **받기 라우트 `/api/itas/import` 안**(받기 끝난 뒤 같은 요청, DB 만 몇 초). 홈의 `after()` 받기는 받아들이기 안 함 — 다음 ITAS 화면 차례가 SY10 표시점으로 몰아서 | 홈(`lib/homeDashboard.ts`) 안 고침 · 외부 쓰기는 ITAS 화면이 열린 동안만 |
| SY10 | 고를 접수 = 가져오기 상태 새 줄 **'sync'** 의 표시점(`last_success_at`) 뒤 `changed_at` 이 바뀐 처리 줄 있는 접수(부분 색인), **한 차례 최대 20**(넘으면 표시점을 21번째 앞에서 멈춤 → 다음 차례). 경합으로 못 넣은 접수가 있으면 표시점을 그 `changed_at` 앞으로. 'sync' 줄 **20초 차지**(두 화면이 같이 안 돎). 상세 한 건 받기는 **그 접수 하나만**(차지 없이) | 전송량 — 바뀐 접수만 jsonb 를 읽음 |

### 고르기 (⚠ → 세 곳)
| # | 결정 | 이유 |
|---|---|---|
| SY12 | [이 값으로 맞추기] = 그 칸 ITAS 값을 고른 값으로 + **CS 기준 = 지금 CS 값, 시트 기준 = 지금 시트 값** → 다른 쪽은 'ours' 가 되어 보내기·거울로 같은 값. 화면이 본 세 값(`seen`)이 서버가 다시 읽은 값과 하나라도 다르면 안 씀("그 사이 또 바뀌었어요 — 다시 보세요"). 처리여부는 9개 꼴만 고를 수 있음(시트 자유 글 칸은 단추 없음 + "ITAS 처리여부를 골라 저장하면 시트에도 그 값이 써져요") | QS2 · 사람의 결정만 덮어씀 |
| SY13 | **지우기(빈 값 고르기)는 사람이 고를 때만 세 곳에서 지움** — CS 는 기존 [그래도 보내기] 길(`include`), 시트는 `allow_clear` 로 그 칸만. 둘 다 그 요청 안에서(상세 page maxDuration 120). 빈 값이 아니면 저장처럼 `after()` | C1 의 뜻("지우기는 저절로 안 보냄")을 세 곳으로 |

### 시트 거울 (ITAS → 'IT AS접수')
| # | 결정 | 이유 |
|---|---|---|
| SY14 | 구글 쓰기 = **새 `lib/itas/ledgerWrite.ts` 하나**(`spreadsheets.values.batchUpdate` RAW), import 하는 곳 = `lib/itas/mirror.ts` 하나. 쓰기 직전 같은 실행에서 그 줄들을 **다시 읽음**(`spreadsheets.get` 1번 — 머리 줄 + 대상 줄의 필요한 칸 묶음만, 보이는 값 + 수식 여부). `sheetSource.ts`·`sheetRow.ts` 는 그대로(순수 함수만 import) | 재고 시트 쓰기와 같은 방식 · 읽기 길 보존 |
| SY15 | **줄 찾기** = 마지막으로 읽은 줄 번호(`sheet_row_no`) → 다시 읽은 줄을 `sheetRowFromCells` 로 풀어 **지문(`sheetFp` — 월·접수일·접수 시각·접수자·상호 앞 6자)이 접수 `sheet_fp` 와 같고**, 순번 열쇠(`sheet:<월>:<순>`)면 **I열 '순'도 같아야**(지문 열쇠 `h…` 면 지문 앞 12자). 다르면 `row_moved` — 안 씀(다음 시트 받기가 줄 번호를 고친 뒤 🔁·다음 저장·받아들이기에) | 줄 번호만 믿지 않음 — 사람이 정렬·끼워 넣기 함 |
| SY16 | **칸 찾기** = 머리 글자(공백 뺌)가 정확히 `처리여부`·`처리자`·`처리내용` 인 칸이 **각각 딱 하나**. 아니면 `header_changed` 로 그 차례 전부 안 씀. **그 밖 칸은 절대 안 씀**(줄 통째·`values.update`·`append`·줄 넣기·지우기 금지) | 재고 시트 `assertWritable` 와 같은 뜻 |
| SY17 | 칸마다 쓰는 조건 — 지금 시트 값(다시 읽은 원문)이 ① 우리 값과 같음 → 안 씀(맞음, ack) ② **빈칸** ③ **시트 기준값과 같음** ④ **거울 ack(우리가 마지막으로 확인한 값)과 같음** — ②③④ 일 때만 씀. 그 밖(사람이 그 사이 새로 고침) = `sheet_changed` → 안 씀(다음 받아들이기가 받거나 ⚠). 수식 칸 = `formula` 안 씀 | 사람이 고친 칸 안 덮음 |
| SY18 | 저절로 안 쓰는 값: 우리 값이 **빈칸**이면 held `clear`(SY13 사람 고르기만). 처리여부 **'중복접수'**는 held `dup_review` — 상자 [시트에도 중복접수로 적기] 한 번 더(ITAS 안 "같은 건일 수 있어요" 정리용으로 고른 값이 대장의 하나뿐인 줄을 망치지 않게). 가린 번호 꼴 = `blocked` | 대장 보호 |
| SY19 | **한 칸 밀린 줄**(지역 열부터 왼쪽으로 — 다시 읽은 줄로 `isShiftedRow`) = **처리내용은 안 씀**(held `shifted` — 그 줄은 처리내용이 '증상' 머리 칸에 있음), 처리여부·처리자는 지역 앞이라 씀 | 밀림 판정이 틀리면 증상을 덮을 수 있음 |
| SY20 | 쓰는 값 = 우리 값 정리(`pushPlan.sendValue` 와 같은 정리 — 처리자·처리여부 공백 하나, 처리내용 줄바꿈 `\n`·앞뒤 공백), **RAW 한 칸씩**(한 요청 안 여러 칸). 처리여부는 ITAS 목록 글자 그대로(시트 'AS이관' ↔ 'A/S이관' 처럼 같은 뜻이면 ①에서 "맞음"이라 안 고침) | 수식 실행 막기(RAW) · 쓸데없는 고침 없음 |
| SY21 | 쓰는 때(시작점) 넷: ⓐ 저장 성공 뒤 `after()` ⓑ 고르기 뒤 ⓒ **받기 라우트 `after()` — 그 요청에서 CS 값을 받아들인 접수만(≤20)** ⓓ 사람 단추 [📒 시트에 다시 쓰기]. 받기·홈·cron·읽기 액션은 안 부름. **실패 뒤 자동 재시도 0**(🔁 은 사람). 한 실행 = **읽기 1 + 쓰기 1**(여러 접수 묶음) | 하우스 규칙(반출·출고 재고 🔁 과 같음) |
| SY22 | 잠금 = 새 표 `it_itas_ledger_mirror.started_at` 조건부(**60초**) — 접수마다. 결과는 **그 표에만**(처리 표 안 바꿈). 끝낼 때 처리 줄 `updated_at` 이 그새 바뀌었으면 `queued`. `queued`·`writing` 이 60초 넘으면 "썼는지 모름 — 🔁(다시 써도 안전: 같으면 안 씀)" | push 잠금(M42·C4)과 같은 꼴 |
| SY23 | 쓴 뒤 `ack` = 쓴 칸·같다고 본 칸의 값, `ack_at` = 지금. **시트 사본(`sheet_handling`)은 거울이 안 고침** — 다음 시트 받기(≤5분)가 읽음. 그 사이엔 SY6⑦ 로 받아들이기가 시트 쪽을 건너뜀 | 접수 표 쓰는 곳은 importer 하나(I6) |
| SY24 | 시트 읽기 시각 = 누적 갈래가 사본을 쓸 때 `sheet_handling._readAt`(그 차례 **batchGet 전** 시각). SQL 없음 — jsonb 약속(`types.ts` 맨 위 주석) | 읽고 나서 우리가 쓴 경우 옛 값을 "시트에서 바뀜"으로 오해하지 않게 |
| SY25 | 시트 한도: 시트 받기(5분·≤3번) + 거울(실행마다 읽기 1·쓰기 1) → 평소 분당 읽기 1~3·쓰기 0~2(한도 60, IT재고·확인서와 같이 씀). 429 = `quota`(같은 실행에서 다시 안 함), 그 접수는 queued → 화면 🔁 | CLAUDE.md 「속도」 |
| SY33 | MIRROR `'test'` = 업체명에 `ITAS_PUSH_TEST_WORDS`('시험'·'테스트')가 든 접수만(서버가 읽은 접수 업체명 **과** 다시 읽은 시트 상호 둘 다) | ② 시험 방식 |

### CS 로 이어 보내기 (시트 → ITAS → CS)
| # | 결정 | 이유 |
|---|---|---|
| SY26 | 받아들이기가 **시트 값**을 넣은 접수는 CS 쪽이 'ours' → **받기 라우트 `after()`** 에서 기존 보내기 한 길(`push.ts pushOnce` — 키 조회·칸 계획·보류·멱등 그대로)로. **한 차례 최대 2건**(받아들이기가 3번째부터는 다음 차례로 미룸 — SY10), **잠금을 못 잡으면 기다리지 않고 건너뜀**(queued 로 남음 → 상자 🔁), `by = 'ITAS 자동맞춤'`, history trigger `'relay'`. 시간 예산은 라우트 시작 기준으로 넘겨받음(모자라면 queued 로 두고 끝) | "다 동기화" + C7 정신(자동 재시도 0·시작점 명시) |
| SY27 | **핑퐁 없음**: CS 에서 받은 칸은 CS 기준이 그 값 → CS 로 다시 안 감, 시트에서 받은 칸은 시트 기준이 그 값 → 시트에 다시 안 씀. 보낸·쓴 뒤 ack 로 기준이 따라감. 되돌림 경로 셋(시트 늦은 사본 SY6⑦ · CS 원격 탭 목록 값 SY6⑥ · CS 보내는 중 SY6⑧)을 막음 | Node 시험 열 가지 순서(§13 L12) |

### 저장·화면
| # | 결정 | 이유 |
|---|---|---|
| SY28 | **저장 합치기**: 저장할 때 화면이 열 때 본 처리 값(`seen` — 7칸: 처리자·시작·종료·처리여부·처리내용·이관 메모·보류)을 같이 보냄. 처리 줄이 그 사이 바뀌었으면(받아들이기·다른 사람) 칸마다 3-방향: 내가 안 고친 칸 = 새 값 / 내가 고친 칸이고 서버는 그대로 = 내 값 / 둘 다 같게 = 그 값 / **둘 다 다르게 = 그 칸만 충돌**. 충돌 칸이 없으면 새 `updated_at` 으로 다시 조건부 저장(한 번), 있으면 지금처럼 "다른 사람이 먼저 저장" + 겹친 칸 이름. 결과에 `merged`(서버 값을 받은 칸) | 받아들이기가 처리 표를 고쳐도 열린 입력 창이 헛수고가 안 되게 |
| SY29 | 상세: 한 건 받기 응답에 `sync.thisTicket = true` 면 — 입력 안 했으면 처리 줄·폼 새로 + 작은 글 "CS·시트에서 바뀐 값을 받았어요", 입력 중이면 띠 "다른 곳에서 바뀐 값이 들어왔어요 — 저장하면 칸끼리 합쳐요" | 폼을 몰래 바꾸지 않음 |
| SY30 | 처음 열기(`openItasWork`) 기준값: **CS 값과 시트 값이 둘 다 있고 다른 칸은 시트 기준 = ''** → 시트 쪽 'both' = ⚠ 로 시작. 한쪽만 빈 칸은 지금처럼(빈 쪽으로 채워짐 — 다음 쓰기 때) | 열기만으로 시트 자유 글을 CS 값으로 덮지 않게(QS2) |
| SY31 | **열기만으로는 밖에 안 씀**(지금 그대로). 밖에 쓰는 것은 저장·고르기·받아들이기·단추 뒤만 | 읽는 동작이 쓰지 않게 |
| SY34 | 목록: 'CS 반영' 칸 → **'맞춤'**(✓ 맞음 / ⏳ 보내는·쓰는 중 / ⚠ 고를 것 / ✎ 못 보냄·못 씀). 숫자 카드 "CS 에서 바뀜·못 보냄" → **"⚠ 고를 것·못 씀"**. 시트가 늦은 것(줄 없음·쓰는 중·꺼짐)은 안 셈 | Q4 뜻 유지 + 할 일만 셈 |
| SY35 | 상세 오른쪽: IT 처리 폼(·처리 사진 상자) 바로 아래 **'세 곳 맞추기' 상자(`SyncPanel`)** — ⚠ 칸 = 세 값 나란히 + [이 값으로 맞추기], ✋ 칸 = 이유 한 줄, ↓ 받아들인 칸(24시간 안) = "CS 에서 받음 14:03 · [전 값 보기] [전 값으로 채우기]", 끝에 쓰기 상태 두 줄(CS · IT AS접수 시트). PushPanel 의 `cs_changed` 보류 줄은 이 상자로(지우기·막힘 보류와 [그래도 보내기]는 PushPanel 에 남김) | 한 칸 한 자리 |
| SY36 | [IT AS접수 시트에 붙일 값](CopyHelper)은 거울이 못 쓸 때만 펼침: 꺼짐·시트 줄 없음·`row_moved`·`header_changed`·`forbidden`·실패·밀린 줄 처리내용 | M34 방식 |
| SY38 | 진단 `{diag:true}` 에 ledger 갈래(값 0·쓰기 0): 쓰기 머리 세 칸의 열 글자·하나씩인지 · 최근 300줄 대상 칸 수식 수 · 밀린 줄 수 · **누적 A열 '순'이 CS 원격 탭 열쇠와 맞는 수**(`sheet:<YYYY-MM>:<A>` 가 우리 `cs_sheet_key` 에 있는 수 — 숫자만). 열쇠 잇기 개선은 이 숫자를 보고 **따로**(§2-2 가설) | 세 곳이 이어지는 접수가 늘면 맞춤 범위가 늘어남 |
| SY39 | 같은 접수가 ITAS 에 두 줄(CS 줄·시트 줄 따로 — "같은 건일 수 있어요")이면 그 둘은 서로 안 맞춰짐(각자 ITAS↔CS, ITAS↔시트). 정리용 '중복접수'는 SY18 로 시트에 저절로 안 감 | 손으로 합치기 화면은 범위 밖(K16) |

---

## 2. 찾은 사실

### 2-1. 지금 코드 (팀장 확인 내용 — 맞음)
| 무엇 | 지금 | 이번에 쓰는 법 |
|---|---|---|
| ITAS → CS | `saveItasTicketWork` → `saveItasWork` → `queueItasPush` → `after(runItasAutoPush)`. 칸 계획 `pushPlan.planPush`(C1~C6·P4), 갈 곳 `pushTargetOf`(P6), 잠금 `it_itas_push.started_at` 120초, 결과·ack 는 `it_itas_push` 만 | 그대로 + 이어 보내기 시작점(SY26) |
| CS → ITAS | 창구 받기가 `cs_handling` 에(null = 모름, `_freshAt` 70분 키 우선, `_stale`). 상세 `compareHandling` 'theirs' + [CS 값으로 채우기] | 받아들이기(SY5) |
| 누적 시트 → ITAS | `runSheet`(280초 차지·5분, 보통 2달·deep 4달, batchGet ≤3번) → `sheet_handling`(처리자·처리여부·처리내용, 처리내용 2000 자름). 상세 "시트에 적힌 처리" 상자, 숫자 안 셈 | `_readAt` 더함(SY24) + 받아들이기 |
| ITAS → 누적 시트 | 없음([시트에 붙일 값] 복사만) | 거울(SY14~SY23) |
| 기준값 | CS = `baseFor(cs_base.app, ack)`, 시트 = `cs_base.sheet`(저장 때 `nextBaseOnSave` 세 칸 — 실효 기준 없음) | 시트도 `ledgerBaseFor`(거울 ack 포함) |
| 처리 표 쓰는 곳 | `work.ts`(열기·저장) 하나. push 는 읽기만 | + `acceptItasWork`·`resolveItasField`(같은 파일) |
| 열린 입력 창 | 저장 = `updated_at` 조건부, 다르면 "다른 사람이 먼저 저장" → [새로 보기](적은 것 사라짐) | 저장 합치기(SY28) |
| 받기 라우트 | `/api/itas/import` maxDuration 60, 보내기 안 부름 | 받아들이기(같은 요청) + `after()` 거울·이어 보내기, maxDuration **120** |
| 누적 열쇠 | `sheet:<YYYY-MM>:<순2>`(두 번째 '순' = I열), 같은 달 겹치거나 빈칸이면 `h<지문 12자>`. 같은 지문 두 줄 = 두 번 옮겨 적은 줄 → 첫 줄만 | 거울 줄 확인 재료(SY15). CS 원격 탭 열쇠 꼴 `순번~지문6`·`h:` 은 CS 쪽 이야기 — 누적엔 없음 |

### 2-2. 'IT AS접수' 누적 시트 실측 (2026-12-11, 이 PC 서비스계정 **읽기 전용 scope**, 머리 글자·수식 여부·건수만 — 값·시트 ID 출력 없음, 스크립트는 저장소 밖 스크래치)
- 파일 안 탭 19개, 대상은 **탭 하나 'IT AS접수'**(월별 탭 없음 — 월은 C열 값). 격자 2,910줄 × 55칸, 값은 2,653줄까지. 고정 1줄 · 15칸, **기본 필터 켜짐**, 조건부 서식 34, **보호 범위 0**, 병합 0.
- 머리 42칸(A~AP): A `순` · B `접수일` · C `월` · D `접수` · **E `처리여부`** · F `유입경로` · G `접수자` · **H `처리자`** · I `순` · J~M 등급·미수·임대여부·남은개월 · N `지역` · O `상호` · P `연락처` · Q `사양` · R `기종` · S `시리얼번호` · T `증상` · **U `처리내용`** · V 비고 · W 특이사항 · … · AP. **쓸 칸 셋은 머리 이름이 하나씩**(겹침 없음). '순'은 두 번(A·I — 설계대로).
- **수식 0**(최근 300줄, 42칸 전부 값). 처리여부·처리자에 **데이터 확인(고르기 목록) 없음** — 자유 글. U 는 표시 형식 TEXT.
- 월 덩어리는 아래로 이어 붙음(최근 4달 사이 다른 달 줄 0, 탭 전체에서 월 순서가 거꾸로인 곳 3).
- 최근 4달(2609~2612) 761줄의 **처리여부 글 43가지**: 9개 목록 꼴(띄어쓰기·'/'·대소문자 차이 포함 — 'AS이관'·'처리 완료' 등) **약 90%** · 빈칸 약 4% · 그 밖 자유 글 약 6%("…중"·"부재중"·"미처리"·업체 이름이 섞인 이관 메모 등 — 글은 문서에 안 옮김).
- 빈 처리 칸(2612, 65줄): 처리여부 3 · 처리자 11 · **처리내용 32(약 절반)** → "빈칸 채우기"가 흔함.
- **I열 '순'(지금 열쇠 재료)**: 달마다 빈칸 5~18, 같은 값 겹침 7~72 → 달마다 줄의 **약 30~58%(적게 잡아)가 지문 열쇠 `h…`**. 거울은 줄 번호 + 지문으로 찾으므로 쓰기엔 문제없음(열쇠 안정성은 별개).
- **A열 '순'**: 빈칸 0, 달마다 거의 다 다른 값(2609 만 11개 겹침), 1부터 이어지지 않고 줄 순서와도 안 맞음(최소~최대 3~1663) → **CS 원격 탭(모든 접수 종류) 순번을 옮겨 적은 것으로 보임 — 가설**. 맞으면 `sheet:<YYYY-MM>:<A>` = CS `cs_sheet_key` 라서 누적 줄 ↔ CS 줄을 시각 추측 없이 정확히 이을 수 있음 → SY38 진단 숫자로 확인 후 따로 결정.
- 다른 탭 18개 중 1개가 이 탭의 B·H·O·T·U(접수일·처리자·상호·증상·처리내용)를 수식으로 가리킴(앞 60줄·40칸만 봄) — 우리가 H·U 값을 바꾸면 그 탭도 따라 바뀜(원하는 결과). E(처리여부)를 세는 통계 수식은 못 찾음.
- 이 시트를 읽는 곳: 우리 `lib/as/sheet.ts`(자산 이력 — 칸 **위치**로 읽음: E·H·U), `lib/itas/sheetSource.ts`(머리 이름), CS 저장소 `src/itAsSheet.ts`(읽기). **구조(칸 위치·머리)는 안 바꾸고 값만** 바꾸므로 셋 다 영향 없음.
- 모름(사람 확인 — §16): 서비스계정이 이 파일의 **편집자**인지(지금은 읽기만 해 왔음) · Apps Script 같은 자동 복사가 붙어 있는지 · A열 '순'의 뜻.

### 2-3. CS 쪽에서 우리가 못 보는 것 (② 위험 2 그대로)
CS 창구 handling 은 앱 값이 있으면 앱 값만 줌 → 원격 시트에서 사람이 따로 고친 처리자·처리내용은 안 보임. 세 곳 맞추기는 "CS = 창구가 주는 값" 기준이라 이 차이는 계속 못 봄 → §16 CS 부탁 3.

---

## 3. 흐름 — 어디서 고치면 몇 분 안에 어디까지

(ITAS 목록이나 상세가 어느 PC·핸드폰에서든 **열려 있을 때** 기준 — 받기와 같음. 15분 손 안 대면 멈춤. 아무도 안 열면 멈췄다가 처음 열 때 몰아서 — §19 Q3)

```
[ITAS 에서 저장] ──(몇 초 · 저장 뒤 after)──▶ CS 필드앱 + CS 원격 시트 (② 그대로)
                 └─(몇 초 · 같은 after)───▶ IT AS접수 시트 처리 세 칸            (새)

[CS 필드앱에서 고침]
   앱 접수        ──(다음 창구 받기: 목록 ≤2분 · 상세 ≤5분)──▶ ITAS 처리 줄(받아들이기)
   원격 탭만 줄    ──(상세를 열 때 키 조회 — 목록 값은 1시간 늦어 안 받음)──▶ ITAS
                                    └─(같은 받기 요청 뒤 after · 몇 초)──▶ IT AS접수 시트

[IT AS접수 시트에서 고침] ──(다음 시트 받기 ≤5분)──▶ ITAS 처리 줄
                                    └─(같은 요청 뒤 after · ≤1분, 한 차례 2건)──▶ CS 필드앱 + 원격 시트

[같은 칸을 두 곳에서 다르게] ──▶ ⚠ (아무 데도 안 씀) ──▶ 사람이 하나 고름 ──(몇 초)──▶ 세 곳
[한 곳에서 지움] ──▶ ✋ "○○ 에서 지웠어요" ──▶ 사람이 빈 값을 고를 때만 세 곳에서 지움
```

| 고친 곳 | ITAS | CS | 누적 시트 |
|---|---|---|---|
| ITAS 저장 | 즉시 | 몇 초 | 몇 초 |
| CS 앱 접수 | ≤2분(목록)·≤5분(상세만) | — | 같은 차례 + 몇 초 |
| CS 원격 시트(앱 접수 아닌 줄) | 상세 열 때 | — | 그때 + 몇 초 |
| 누적 시트 | ≤5분(+목록 차례 2분) | 같은 차례 + ≤1분 | — |

### 3-1. 칸 하나의 판정 (순수 `syncPlan.fieldSync` — 상세·목록·받아들이기 공용)
입력: ITAS 값 o · CS 값 c(null = 모름·없음) · CS 기준 bc · 시트 값 l(없음) · 시트 기준 bl · 받을 수 있나(SY6). 쪽마다 `sCS = cmp(o, c, bc)`, `sL = cmp(o, l, bl)`(같은 `handlingKey`).
1. 어느 쪽이든 'both' → **⚠ conflict**
2. sCS·sL 둘 다 'theirs' → 두 값 같고 받을 수 있으면 **↓ in**(둘 다에서), 다르면 **⚠**
3. 한 쪽만 'theirs' → 받을 수 있으면 **↓ in**, 없으면 **✋ blocked_in(이유)**
4. 'ours' 인 쪽이 있으면 **⏳ out**(그쪽으로 보내기·거울 대기 — 보내기/거울 상태가 실패면 ✎)
5. 그 밖 **✓ same**(쪽이 없거나 모름이면 그 쪽 빼고)

### 3-2. ⚠ 화면 (상세 오른쪽 '세 곳 맞추기' 상자)
**PC**
```
세 곳 맞추기                                             [🔄]
⚠ 처리여부 — 세 곳이 달라요
   ITAS          처리완료                    [이 값으로 맞추기]
   CS 필드앱     재접수                      [이 값으로 맞추기]
   IT AS접수     (목록 밖 글)                 — 고를 수 없어요(아래 안내)
⚠ 처리내용 — ITAS 와 시트에서 다르게 고쳤어요
   ITAS          모니터 케이블 교체 후 정상… [펼치기]   [이 값으로 맞추기]
   CS 필드앱     (ITAS 와 같음)
   IT AS접수     원격 점검, 케이블 재연결…   [펼치기]   [이 값으로 맞추기]
✋ 처리자 — 시트에서 지웠어요. 저절로 지우지 않아요   [빈 값으로 맞추기] [ITAS 값 그대로 두기]
↓ 시작 — CS 에서 받아 바꿨어요 14:03   [전 값 보기] [전 값으로 채우기]
─────────────────────────────────────────
CS 필드앱      ✓ 14:03 들어감 · 원격 시트 23행
IT AS접수 시트  ✓ 2612행 14:05 맞음        (실패면: ⚠ 줄을 못 찾았어요 — 5분 뒤 🔁 시트에 다시 쓰기)
```
- 세 값이 같은 쪽은 "(ITAS 와 같음)"으로 줄임, 없는 쪽은 "-"(단추 없음). 처리내용은 3줄까지 + [펼치기].
- [이 값으로 맞추기] → 확인 창 없이 바로(값 세 개를 나란히 보고 고른 것이 확인). 저장 칸 '저장하는 사람' 이름이 필요(비면 그 칸을 가리킴).
- 입력 중(dirty)이면 단추를 막고 "먼저 저장하거나 되돌린 뒤 골라 주세요".
**핸드폰(≤640)**: 칸마다 카드 한 장 — 머리 줄(칸 이름 · ⚠/✋/↓), 아래 세 줄(이름 작게 · 값 · 단추는 줄 폭 전체 44px). 한 번에 한 카드만 펼침. 상태 두 줄은 카드 아래. 입력칸 16px.

---

## 4. 받아들이기 (`lib/itas/accept.ts` — server-only)

`runItasAccept({ nowMs, ticketId? })` — 받기 라우트가 `runItasImport` 바로 뒤 같은 요청에서 부름.
1. 스위치 `ITAS_SYNC_ACCEPT === 'off'` → 아무것도 안 함. `'cs'` = CS 쪽 theirs 만, `'all'` = 둘 다.
2. ticketId 없음 → 'sync' 줄 20초 차지(못 잡으면 끝). 고를 접수 = `has_work and merged_into is null and changed_at > 표시점 − 60초` 순서대로 21개 읽음(접수 칸: 열쇠·cs_handling·sheet_handling·cs_deleted·cs_not_it·sheet_gone·receipt_date·vendor). ticketId 있음 → 그 접수 하나(차지·표시점 안 씀).
3. 처리 줄(`work.ts readWorkForSync` — 다섯 칸·cs_base·updated_at·status·synced), 보내기 ack(`push.readItasPushAck`), 거울 ack·상태(`mirror.readLedgerMirrorAck`).
4. 접수마다 `syncPlan.acceptPlan` → `{ patch | null, synced, needMirror, needRelay }`.
5. patch 있으면 `work.acceptItasWork(sb, tid, plan, updatedAt)`(SY7·SY8 — 조건부). 0줄 = 경합 → 그 접수 `changed_at` 을 표시점 후보로.
6. CS 에서 받은 칸이 있고 시트 쪽이 있음 → `mirror.queueLedgerMirror(tid, newWorkAt, 'round')` → mirrorIds. 시트에서 받은 칸이 있고 CS 열쇠 있음 → `push.queueItasPush(tid, newWorkAt, ITAS_SYNC_ACTOR)` → relayIds(**앞 2개만**, 3번째부터는 받아들이기 자체를 미룸 — 표시점).
7. 'sync' 줄 성공 기록(표시점 = 이번 차례 시작 또는 미룬·경합 접수의 가장 이른 `changed_at`, counts = 건수만).
8. 돌려줌 `{ accepted, conflicts, blocked, deferred, mirrorIds, relayIds, thisTicket }`(ID 목록은 라우트 안에서만 — 응답엔 건수·thisTicket 만).

받아들이기는 CS·구글 호출 0, `ITAS_WORK_TABLE` 직접 쓰기 0(work.ts 함수로만).

---

## 5. 시트 거울 (`lib/itas/mirror.ts` + `ledgerWrite.ts` + 순수 `ledgerCellPlan.ts`)

### 5-1. 한 번 쓰기 (`runLedgerMirror(ids, o)` — 최대 20 접수)
1. 스위치(off → 끝, test → SY33), 접수마다 잠금(SY22 — 못 잡으면 그 접수 건너뜀, state 그대로).
2. 접수·처리 줄 읽기: SY3 대상 아님 → `skipped`(code `no_row`·`gone`·`too_old`·`off`·`test_only`).
3. `ledgerWrite.readLedgerRows(rowNos)` — `spreadsheets.get` 1번: 머리 `1:1` + 줄마다 필요한 칸 묶음(접수일·월·접수·처리여부·접수자·처리자·I순·남은개월·지역·상호·사양·기종·증상·처리내용 — 밀린 줄 대비 지역 뒤는 한 칸 앞도. 기본금액·키맨·특이사항·비고·주소 칸은 범위에 안 넣음), `formattedValue` + `userEnteredValue.formulaValue` 여부.
4. `ledgerCellPlan.ledgerWriteHeaderIndex(header)`(SY16) → `verifyLedgerRow`(SY15) → `planLedgerCells`(SY17~SY20): `{ write: [{field, a1, value}], same: [...], held: {field: code} }`.
5. 쓸 칸 전부 → `ledgerWrite.writeLedgerCells` 1번(`values.batchUpdate`, `valueInputOption: 'RAW'`, 칸마다 범위 하나). 8초 시간 제한, `retry: false`.
6. 결과(접수마다 — 내 잠금일 때만): `ok`(다 씀·맞음) / `partial`(일부 held) / `held`(쓸 칸 없고 held 만) / `skipped` / `failed`(code). ack = 쓴 칸 + same 칸 값, `mirrored_work_at` = 읽은 처리 줄 updated_at(실패·모름이면 안 바꿈), history 한 줄(값 없음).
7. 쓰기 응답 없음(시간 초과·끊김) = `failed` `uncertain` — "썼는지 모름, 🔁 다시 써도 안전"(다음 실행의 ① 판정이 "맞음"으로 끝냄).

### 5-2. 결과 code (`ledgerMessage(code)` 한 곳 — 쉬운 말)
`ok` · `same`(이미 같음) · `off` · `test_only` · `no_row`(시트에 아직 줄이 없어요 — 원격팀이 옮겨 적으면 이어져요) · `gone`(시트에서 사라짐) · `too_old`(120일 지난 접수) · `row_moved`(줄이 옮겨졌어요 — 5분 뒤 🔁) · `header_changed`(머리 칸이 바뀌었어요 — 개발 담당) · `formula` · `sheet_changed`(시트에서 사람이 고친 칸이라 안 덮었어요 — 위 ⚠) · `clear`(지우기는 골라야 해요) · `dup_review`([시트에도 중복접수로 적기]) · `shifted`(이 줄은 칸이 한 칸 밀려 처리내용은 직접) · `blocked`(가린 번호) · `quota`(구글 한도 — 1분 뒤 🔁) · `forbidden`(시트 편집 권한 없음 — 개발 담당) · `unreachable` · `uncertain` · `error`.

### 5-3. 시트 사본·받아들이기와의 관계
- 거울은 `sheet_handling` 을 안 고침(SY23). 다음 시트 받기가 우리 값을 읽으면 사본 = ITAS → ✓.
- 그 전 받기 차례가 **우리 쓰기 전에 읽은 사본**을 늦게 써도 `_readAt ≤ ack_at` 이라 받아들이기가 시트 쪽을 건너뜀(SY6⑦) → 되돌림 없음.

---

## 6. CS 로 이어 보내기 (`push.ts runItasRelayPush` — SY26)
- `runItasRelayPush(ids, { deadlineMs })`: 접수마다 `tryLock`(기다림 없음 — 못 잡으면 건너뜀) → `pushOnce(..., { trigger: 'relay', by: ITAS_SYNC_ACTOR, deadlineMs })`. `pushOnce` 의 시간 확인(`RUN_BUDGET_MS`)을 옵션 `deadlineMs` 로 받게(저장 after()·단추는 지금 값 그대로).
- 칸 계획·보류(C1~C6·P4)·키 조회 before·멱등·결과 기록은 **그대로** — CS 에서 그 사이 바뀐 칸은 보류(⚠ 로 보임).
- 받기 라우트 `after()` 안 순서: **거울 먼저**(빠름 — 읽기 1·쓰기 1) → 이어 보내기(≤2건, 건당 키 25초 + R2 30초). 라우트 maxDuration 120.

---

## 7. 고르기 (`app/itas/syncActions.ts resolveItasSyncField` → `work.ts resolveItasField`)
입력 `{ ticketId, field, pick: 'itas'|'cs'|'ledger', seen: { itas, cs, ledger }, expectedUpdatedAt, by }`.
1. 다시 읽기(처리 줄·접수 사본·두 실효 기준). `seen` 세 값이 지금 값과 다르면 `moved`.
2. 고른 값 P 검사(처리여부 9개 꼴·가린 번호·길이·시각 꼴) — 시트 자유 글이면 `not_option`.
3. 처리 줄: 그 칸 = P, `cs_base.app[f]` = 지금 CS 값(창구 열쇠 있고 null 아님), `cs_base.sheet[f]` = 지금 시트 값(누적 열쇠 있음), 다른 칸 기준은 실효 기준을 접어 넣음, `updated_by = by`, `synced[f] = {from:'pick', at, prev}` — `updated_at` 조건부.
4. P 가 빈 값이 아니면: `queueItasPush` + `queueLedgerMirror('pick')` + `after()` 둘(서로 안 기다림).
   P 가 빈 값이면(SY13): 그 요청 안에서 `pushItasNow({ include:[f], seen:{[f]: CS 지금 값} })` + `runLedgerMirror([id], { allowClear: {[id]: [f]} })`.
5. 응답 = 새 처리 줄 + 상자(화면이 폼·상자를 새로).

---

## 8. 저장 합치기 (`work.ts saveItasWork(input, expectedUpdatedAt, seen?)` — SY28)
- `seen` 없으면 지금 그대로(옛 화면 호환). 있으면 `updated_at` 이 다를 때만 칸마다 3-방향(처리자·시작·종료·처리여부·처리내용·이관 메모·보류).
- 합친 값으로 칸 검사(`checkWorkInput` — 처리자 keep = 서버 지금 처리자) → 서버 지금 `updated_at` 으로 조건부 저장 1번(또 0줄이면 conflict).
- 결과에 `merged: HandlingField[]`(서버 값을 받은 칸) → 화면 "CS·시트에서 들어온 ○○ 과 합쳐 저장했어요".
- 저장 뒤 `queueItasPush` + **`queueLedgerMirror('save')`** + `after()` 둘(`saveItasTicketWork`).
- 기준값: 시트 쪽도 실효 기준(`ledgerBaseFor`)에서 `nextBaseOnSave`(지금은 `cs_base.sheet` 만 봄 — 거울 ack 를 접어 넣게 고침).

---

## 9. 데이터 — `supabase/itas_schema.sql` 맨 끝 **블록 A3**(순서표 **41**, 먼저 = 33·35) — 초안, 데이터실이 다듬고 sql-review
보안 모델 그대로(RLS 켬·정책 없음·anon/authenticated revoke all·service_role 만). 두 번 실행 안전. **IT 웹앱 Supabase** 에서. 맨 앞 확인(블록 A·A2 있음, updated_at 함수 같음)에서 멈추면 아무것도 안 바꿈.
```sql
-- 블록 A3 (2026-12-1x) — ITAS 세 곳 맞추기: ① 처리 표에 "어디서 받아 바꿨나" 칸 ② 가져오기 상태 줄 'sync'
--                         ③ IT AS접수 시트 거울 결과 표 ④ 받아들이기 고르기 색인

-- ① 처리 표 — 받아들이기·고르기가 칸마다 { from: 'cs'|'ledger'|'pick', at: ISO, prev: 그 전 ITAS 값 } (다섯 칸까지)
alter table public.it_itas_work add column if not exists synced jsonb not null default '{}'::jsonb;
--   검사 it_itas_work_synced_is_object: jsonb_typeof(synced) = 'object'

-- ② 가져오기 상태 — 'sync' 줄(받아들이기 차지·표시점). 검사 it_itas_import_state_id_values → ('main','one','sheet','sync')
--   insert ('sync') on conflict do nothing
--   !! 블록 A 의 검사 DO 블록이 id 검사를 ('main','one','sheet') 로 다시 만듦 → 'sync' 줄이 있으면(= A3 실행한 DB) 넓은 모양으로 만들게
--      블록 A 를 고칠 것(A2 가 cs_sheet_key 로 한 것과 같은 방식) — 파일 전체를 다시 실행해도 멈추지 않게.

-- ③ 시트 거울 결과 — 접수 하나 한 줄(lib/itas/mirror.ts 만 씀)
create table if not exists public.it_itas_ledger_mirror (
  ticket_id        uuid not null constraint it_itas_ledger_mirror_pkey primary key
                   constraint it_itas_ledger_mirror_ticket_id_fkey references public.it_itas_work(ticket_id) on delete restrict,
  state            text not null default '',            -- '' | queued | writing | ok | partial | held | skipped | failed
  code             text not null default '',            -- §5-2 우리 code(값 아님)
  row_no           int,                                 -- 마지막으로 확인·쓴 시트 줄
  held             jsonb not null default '{}'::jsonb,  -- { 칸: code } — 값 없음
  ack              jsonb not null default '{}'::jsonb,  -- { 칸: 시트에 있다고 확인한 값 } — 처리내용 글 포함(서버 전용·상세만)
  ack_at           timestamptz,
  allow_clear      jsonb not null default '[]'::jsonb,  -- 사람이 고른 지우기 칸(그 실행에서 쓰고 비움)
  queued_at        timestamptz,
  queued_work_at   text not null default '',
  mirrored_work_at text not null default '',
  started_at       timestamptz,                         -- 잠금 60초
  attempted_at     timestamptz,
  ok_at            timestamptz,
  attempts         int not null default 0,
  written_by       text not null default '',            -- 그 실행을 시작한 이름(사람 또는 'ITAS 자동맞춤')
  history          jsonb not null default '[]'::jsonb,  -- 최근 20 {at, trigger:'save'|'pick'|'round'|'manual', fields[], held[], code, row} — 값 없음
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
-- 검사(DO 블록 — 같은 이름 지우고 다시): state 목록 · code ~ '^[a-z0-9_]{0,40}$' · held/ack object · allow_clear array
--   · char_length(queued_work_at|mirrored_work_at) <= 64 · char_length(written_by) <= 20 · attempts >= 0
--   · case when jsonb_typeof(history) = 'array' then jsonb_array_length(history) <= 20 else false end
-- 트리거: updated_at = public.set_updated_at()
-- 색인: it_itas_ledger_mirror_attention_idx on (state) where state in ('queued','writing','partial','held','failed')

-- ④ 받아들이기 고르기(SY10): it_itas_tickets_sync_pick_idx on public.it_itas_tickets (changed_at) where has_work and merged_into is null

-- 보안: alter table … enable row level security; revoke all on public.it_itas_ledger_mirror from anon, authenticated;
-- notify pgrst, 'reload schema';
-- 되돌리기(실행 금지 예시): 스위치 전부 'off' 배포 → drop table if exists public.it_itas_ledger_mirror;
--   → delete from it_itas_import_state where id = 'sync'; → id 검사 셋으로 → (synced 칸은 남겨도 해 없음)
```
- 표·칸 없음 판정: `it_itas_ledger_mirror` 없음(42P01/PGRST205) → 시트 상자만 "SQL 41번 먼저", 저장·받기·CS 보내기는 그대로(거울 큐 실패가 저장을 실패로 안 돌림). `synced` 칸 없음(42703/PGRST204 + 칸 이름) → 받아들이기 스위치를 켜도 안 돎(로그 code). 'sync' 줄 없음 → 받아들이기 안 돎.
- jsonb 약속(SQL 없음, `types.ts` 맨 위 주석): `sheet_handling._readAt`(ISO — SY24).
- 상수 `ITAS_LEDGER_MIRROR_TABLE`(`lib/supabase/server.ts`). 순서표 41 한 줄 + `check_applied.sql` steps 41·want(표·칸 synced·검사 이름들·색인 둘·트리거·id 검사는 `con_has` 로 'sync').

---

## 10. 계약 — 파일·함수·타입 (구현 전에 이대로 맞춤 — 바꿀 일이면 팀장에게 먼저)
```ts
// lib/itas/config.ts — 더함(값을 올리는 커밋은 사용자 승인 뒤)
export const ITAS_SYNC_ACCEPT: 'off' | 'cs' | 'all' = 'off';
export const ITAS_LEDGER_MIRROR: 'off' | 'test' | 'on' = 'off';
export const ITAS_SYNC_RELAY: 'off' | 'on' = 'off';
export const ITAS_SYNC_ACTOR = 'ITAS 자동맞춤';        // ≤20 — 받아들이기 updated_by · 이어 보내기 R2 by
export const ITAS_SYNC_ACCEPT_MAX = 20;                // SY10 · = 거울 한 실행 최대
export const ITAS_SYNC_RELAY_MAX = 2;                  // SY26
export const ITAS_SYNC_CLAIM_MS = 20_000;              // 'sync' 줄 차지
export const ITAS_LEDGER_LOCK_MS = 60_000;             // SY22
export const ITAS_LEDGER_MAX_AGE_DAYS = 120;           // SY3
export const ITAS_LEDGER_HEADERS = { result: '처리여부', handler: '처리자', handled: '처리내용' } as const; // SY16

// lib/itas/types.ts — 더함
export type LedgerField = 'result' | 'handler' | 'handled';
export type SyncSide = 'itas' | 'cs' | 'ledger';
export type SyncBlockIn = 'clear' | 'not_option' | 'masked' | 'too_long' | 'remote_list' | 'wait_read' | 'in_flight';
export type SyncFieldView = {
  field: HandlingField;
  state: 'same' | 'out' | 'in_done' | 'conflict' | 'blocked_in';
  itas: string; cs: string | null; ledger: string | null;   // null = 그 쪽 없음·모름
  why?: SyncBlockIn; blockedFrom?: 'cs' | 'ledger';
  pickable: { itas: boolean; cs: boolean; ledger: boolean }; // SY12(시트 자유 글이면 false)
  synced?: { from: 'cs' | 'ledger' | 'pick'; at: string; prev: string }; // 24시간 안만
};
export type LedgerMirrorState = '' | 'queued' | 'writing' | 'ok' | 'partial' | 'held' | 'skipped' | 'failed';
export type LedgerMirrorView = { state: LedgerMirrorState; code: string; message: string; rowNo: number | null; okAt: string | null;
  held: Partial<Record<LedgerField, string>>; stuck: boolean; mode: 'off' | 'test' | 'on' } | null;
export type ItasSyncView = { fields: SyncFieldView[]; conflicts: number; blockedIn: number; pendingOut: number; ledger: LedgerMirrorView };
export type ItasWorkSeen = Pick<ItasWorkInput, 'handler' | 'startHm' | 'endHm' | 'result' | 'handled' | 'transferNote' | 'hold'>;
// ItasTicketDetail 에 더함: sync: ItasSyncView · ItasListRow 에 더함: sync: { state: 'same'|'out'|'conflict'|'fail'; stuck: boolean } | null
// ItasImportResult(ok) 에 더함: sync?: { accepted: number; conflicts: number; thisTicket: boolean }
```
| 파일 | 내보내는 것 |
|---|---|
| `lib/itas/syncPlan.ts`(새, 순수 — types·rules·pushPlan·config 만 import) | `fieldSync(input)`(§3-1) · `acceptPlan(input): { patch; synced; needMirror; needRelay } \| null` · `syncViewOf(input): ItasSyncView`(상세·목록 한 곳) · `ledgerBaseFor(work, mirrorAck)` · `pickPlan(input)` · `mergeSeen(seen, draft, current)`(SY28) · `sheetReadAtOf(sheetHandling)` · `acceptableFrom(side, field, value, meta)` |
| `lib/itas/ledgerCellPlan.ts`(새, 순수 — sheetRow·config·pushPlan(sendValue·hasMaskedPhone) 만) | `ledgerWriteHeaderIndex(header)` · `verifyLedgerRow(cells, idx, rowNo, expect: { sheetKey; sheetFp })` · `planLedgerCells({ cur, isFormula, shifted, ours, base, ack, allowClear, rowNo, cols })` · `ledgerMessage(code)` |
| `lib/itas/ledgerWrite.ts`(새, server-only — **ITAS 유일 구글 쓰기**) | `readLedgerRows(rowNos: number[])` · `writeLedgerCells(cells: Array<{ a1: string; value: string }>)` → `{ok:true} \| {ok:false; code:'quota'\|'forbidden'\|'unreachable'\|'uncertain'\|'no_key'}` |
| `lib/itas/mirror.ts`(새, server-only) | `queueLedgerMirror(ticketId, workUpdatedAt, trigger)` · `runLedgerMirror(ids, { trigger; by; allowClear?; deadlineMs })` · `retryLedgerMirrorNow({ ticketId; by })` · `readLedgerMirror(ids, { withHeld })` · `readLedgerMirrorAck(sb, ids)` |
| `lib/itas/accept.ts`(새, server-only) | `runItasAccept({ nowMs; ticketId? })` |
| `lib/itas/syncRound.ts`(새, server-only) | `runItasSyncOut({ mirrorIds; relayIds; startMs; budgetMs })` — 받기 라우트 after() 전용(거울 → 이어 보내기) |
| `lib/itas/push.ts`(고침) | + `runItasRelayPush(ids, { deadlineMs })` · `pushOnce` 옵션에 trigger `'relay'`·`deadlineMs` |
| `lib/itas/work.ts`(고침) | `saveItasWork(input, expectedUpdatedAt, seen?)`(SY28) · + `acceptItasWork` · `resolveItasField` · `readWorkForSync` · `loadItasDetail` 에 `sync` · `openItasWork` 시트 기준(SY30) |
| `lib/itas/importer.ts`(고침) | `runSheet` 의 sheet_handling 에 `_readAt` · `runItasDiag` 에 ledger 갈래(SY38) — 처리 표·거울 표 import 0 그대로 |
| `lib/itas/listQuery.ts`(고침) | 목록 `sync` 칸(syncViewOf brief)·숫자 카드(SY34) — 거울 표 brief 읽기 |
| `app/api/itas/import/route.ts`(고침) | maxDuration 120 · `runItasImport` → `runItasAccept` → 응답(`sync` 건수) → `after(runItasSyncOut)` |
| `app/itas/actions.ts`(고침) | `saveItasTicketWork(input, expectedUpdatedAt, seen?)` — 저장 뒤 거울 큐 + after() |
| `app/itas/syncActions.ts`(새, 'use server', 같은 사이트 확인) | `resolveItasSyncField(input)` · `retryItasLedgerMirror({ ticketId, by })` · `writeDupToLedger({ ticketId, by })`(SY18) — revalidatePath 0 |
CSS 이름(디자인실 ↔ 화면): `.itas-sync`(+`.is-ok` `.is-warn` `.is-busy` `.is-off`) · `.itas-sync-field`(+`.is-conflict` `.is-blocked` `.is-in`) · `.itas-sync-vals` · `.itas-sync-val`(+`.is-itas` `.is-cs` `.is-ledger`) · `.itas-sync-pick` · `.itas-sync-status` · `.itas-cmp.is-conflict` · `.itas-merge-band`.

---

## 11. 화면 흐름
**PC** (상세)
1. 열면 한 건 받기 → (받아들임이 있으면 처리 줄 새로) → 처리 줄 열기 — 지금 순서 그대로.
2. 오른쪽: IT 처리 폼 → (처리 사진) → **세 곳 맞추기 상자**(⚠·✋·↓·상태 두 줄 — 없으면 "✓ ITAS · CS · IT AS접수 시트가 같아요" 한 줄로 접힘) → CS 로 보내기 상자 → AI·비슷한 접수·점검표 → 붙일 값(SY36).
3. [저장] → "저장됨 ✓" → 상자 두 줄 "CS ⏳ · 시트 ⏳" → 3초×최대 120초 상태만 다시 읽기(지금 보내기 상자 방식, 우리 표만) → ✓.
4. ⚠ 칸 [이 값으로 맞추기] → 세 값 다시 확인 → 상자 새로.
5. 받아들임이 들어오면 SY29(입력 안 했으면 새로, 입력 중이면 띠).
**PC** (목록) — '맞춤' 칸, 숫자 카드 "⚠ 고를 것·못 씀", 칩 "⚠ 고를 것"(누르면 그것만).
**핸드폰(≤640)** — 같은 흐름 한 열. 세 곳 맞추기 = 칸마다 카드(§3-2), 상태 두 줄은 저장 막대 위 한 줄로 줄임("CS ✓ · 시트 ⏳"). 목록 m-cards inline 에 '맞춤'.

---

## 12. 스위치 · 켜는 순서 (값을 올리는 커밋은 사용자 승인 뒤)
| 단계 | 무엇 | 바깥 쓰기 | 검사 | 되돌리기 |
|---|---|---|---|---|
| 0 | 사용자: 원격팀 알림 · 서비스계정이 시트 편집자인지 확인 · SQL 41 | — | sql-review | — |
| ①-a 배포 | 코드 전부, **스위치 전부 off**. 저장 합치기(SY28)·⚠ 계산 표시·진단은 켜짐 | 없음 | integration-rules 후 · qa · deploy-check | git revert |
| 진단 | 팀장 diag(SY38): 쓰기 머리 E·H·U 하나씩·수식 0·밀린 줄 수·A열 맞는 수 | 없음 | — | — |
| ①-b | `ITAS_SYNC_ACCEPT = 'all'` — CS·시트 → ITAS 처리 줄(DB 만). 1~2일 "받아들임 n·⚠ n" 숫자가 말이 되는지 봄 | 없음(저장하면 지금처럼 CS 로) | qa | 'off'(또는 시트만 이상하면 'cs') |
| ①-c | `ITAS_LEDGER_MIRROR = 'test'` → 시험 접수 1~2건(§12-1) | 시트 세 칸(시험 업체만) | **integration-rules 전후** | 'off' |
| ①-d | `ITAS_LEDGER_MIRROR = 'on'` | 시트 세 칸 | integration-rules · deploy-check | 'off'(쓴 값은 시트에 남음 — 사람이 고침, history 에 줄·칸) |
| ①-e | `ITAS_SYNC_RELAY = 'on'` — 시트에서 받은 값 → CS | CS(R2) | **integration-rules 전후**(C7 고침) | 'off' |
비상 끄기 = 해당 스위치 한 줄 'off'. CS 로 보내기 전체 끄기는 지금처럼 `ITAS_PUSH_MODE = 'off'`.

### 12-1. 시험 (①-c, 업무 시간, 원격팀과)
1. CS 에 시험 IT 접수 1건(업체 이름에 '시험' — ② 때와 같은 문구) → 원격팀이 누적 시트에 그 줄을 옮겨 적음(업체 이름 그대로) → ITAS 에서 한 접수로 이어졌는지(묶음 배지).
2. ITAS 에서 열고 처리자만 적어 저장 → 몇 초 뒤 시트 H 칸에 그 이름, 상자 "✓ n행".
3. 시트에서 원격팀이 처리내용을 적음 → 5분 안에 ITAS 처리내용에 들어옴(↓ 시트에서 받음) → (①-e 뒤라면 CS 에도).
4. CS 에서 처리여부를, 시트에서 같은 칸을 다르게 → ⚠ 세 값 → 하나 골라 세 곳 같아지는지.
5. 시트에서 처리자 칸을 지움 → ✋ "시트에서 지웠어요" → [ITAS 값 그대로 두기] → 시트에 다시 적힘.
6. 원격팀이 시험 줄 위에 줄 하나를 끼워 넣은 뒤 ITAS 저장 → `row_moved`(안 씀) → 5분 뒤 🔁 → 씀.
7. 정리: 시험 접수·시트 줄은 사람이 지움(ITAS 처리 기록은 남음).

---

## 13. 검사실

### 13-1. integration-rules '전' 기준 (= '후' 검사 잣대) — 누적 시트 쓰기·CS 시작점
- **L1 한 길**: ITAS 파일 중 구글 쓰기(`values.batchUpdate|values.update|values.append|values.clear|batchUpdate|copyPaste|insertDimension|appendDimension`)는 `lib/itas/ledgerWrite.ts` 에만, 그 파일 import 는 `lib/itas/mirror.ts` 하나. `sheetSource.ts`·`sheetRow.ts` diff 0. `lib/inventory/*`·`lib/as/sheet.ts` 쓰기 함수 import 0. `getSheetsClient` 는 sheetSource.ts·ledgerWrite.ts 둘.
- **L2 칸**: 머리 정확히 세 칸·각각 하나(SY16), 그 밖 칸 쓰기 0, 줄 통째·append·줄 넣기·지우기 0, `valueInputOption: 'RAW'` 만.
- **L3 줄 확인**: 쓰기 직전 같은 실행에서 다시 읽고 지문(+I순)(SY15) — 실패면 그 접수 0칸.
- **L4 칸 조건**: SY17 ②③④ 만 · 수식 칸 0 · 빈 값은 `allow_clear` 칸만 · 가린 번호 막음 · 밀린 줄 처리내용 0 · '중복접수' held.
- **L5 시작점**: 거울 = SY21 넷, CS 보내기 = 저장 after()·고르기·사람 단추·**받기 라우트 after() 이어 보내기**(SY26). 받기 본체(importer)·홈·cron·읽기 액션(`getItas*`)은 둘 다 안 부름. 실패 뒤 자동 재시도 0(after() 는 한 번).
- **L6 잠금·결과**: 접수마다 조건부 잠금, 결과는 거울 표·보내기 표에만, 끝낼 때 처리 줄 바뀌었으면 queued, 화면 다시 읽기 120초에서 멈춤.
- **L7 스위치**: off 면 서버가 큐·after()·단추·이어 보내기 모두 거절, test 는 서버가 읽은 업체명(접수 + 시트 상호). RELAY 는 `effectivePushMode() !== 'off'` 일 때만.
- **L8 한도**: 거울 한 실행 = 읽기 1 + 쓰기 1, 대상 ≤20, 429 다시 안 함, 시간 제한 8초. 이어 보내기 ≤2·잠금 안 기다림·deadline.
- **L9 값 금지**: 로그·history·code·응답(목록·홈)에 시트 값·처리내용·업체·열쇠 글자 0. ack·prev 는 상세 응답만.
- **L10 받아들이기**: 처리 표 쓰기는 work.ts 만(`.from(ITAS_WORK_TABLE).update|insert|upsert` grep = work.ts), updated_at 조건부, SY6 ①~⑧ 거르기, 받은 쪽 기준만 옮김(SY8). accept.ts 는 구글·CS 호출 0.
- **L11 사람 결정만 덮음**: 고르기는 seen 세 값 확인 뒤만, 시트 자유 글은 고를 수 없음, 지우기는 고를 때만.
- **L12 핑퐁 시험(Node, 저장소 밖)**: ① CS 바꿈→받음→거울→다음 시트 받기→같음 ② 시트 바꿈→받음→이어 보내기→CS ack→같음 ③ 거울 쓴 뒤 늦은 시트 사본 도착(_readAt ≤ ack_at) → 안 받음 ④ 보낸 뒤 CS 원격 탭 목록 옛 값 → 안 받음 ⑤ 두 쪽 같은 값으로 바꿈 → 받음·쓰기 0 ⑥ 두 쪽 다른 값 → ⚠·쓰기 0 ⑦ 시트 지움 → ✋·쓰기 0 ⑧ 받아들이기 중 사람 저장(경합) → 한쪽만 반영·다음 차례 ⑨ 시트 자유 글 → ✋ ⑩ 고르기 뒤 세 곳 같음.
- **L13 되돌릴 길**: 스위치 한 줄씩, 끄면 0쓰기.
- **L14 사람 쪽**: 원격팀 알림·서비스계정 편집자 확인 전엔 MIRROR 'test' 도 안 켬.

### 13-2. sql-review
§9 블록 A3 — 두 번 실행 안전 · 블록 A 검사 DO 가 'sync' 줄과 부딪치지 않음(파일 전체 다시 실행) · FK restrict · RLS·revoke · 검사 이름 겹침 없음 · 되돌리기 · "IT 웹앱 Supabase 에서" 경고.

### 13-3. qa-checker 검사표
1. `npx tsc --noEmit` · `npm run build`.
2. grep(하나라도 걸리면 실패): L1 쓰기 함수 위치 · `ledgerWrite` import = mirror.ts · `runLedgerMirror` 부르는 곳 = actions.ts(저장 after)·syncActions.ts·syncRound.ts · `runItasRelayPush` = syncRound.ts 만 · `runItasAccept` = 받기 라우트 만 · `ITAS_WORK_TABLE` 쓰기 = work.ts 만 · importer·sheetSource·sheetRow·normalize·link 가 `ITAS_WORK_TABLE|ITAS_LEDGER_MIRROR_TABLE` import 0 · ITAS `console.*` 에 값 없음 · `setInterval` 0 · `revalidatePath` 0 · config.ts 스위치 값 = 커밋 의도.
3. Node 시험(저장소 밖): `fieldSync` 표(§3-1 다섯 가지 × 쪽 있음/없음/모름) · `acceptPlan`(SY6 ①~⑧ 각각) · `ledgerCellPlan`(머리 겹침·없음 / 지문 다름 / 순번 다름 / 밀린 줄 / 수식 / ①②③④ / 사람이 고침 / 빈 값 / allowClear / 중복접수 / 가린 번호 / 'AS이관'↔'A/S이관' 같음) · `mergeSeen`(칸 겹침·안 겹침·보류) · L12 열 가지.
4. 응답·목록·홈에 연락처·처리내용 원문 없음(②·①'' 그대로) + 거울 ack 는 상세에만.
5. 390 폭: 세 곳 맞추기 카드·단추 44px·입력칸 16px·저장 막대 한 줄 / 1920·1280: 세 값 나란히가 오른쪽 열 안에서 안 넘침.
6. SQL 41 전: 시트 상자만 "SQL 41번 먼저", 저장·받기·CS 보내기 정상.
7. 받기 라우트 응답이 받아들이기 때문에 느려지지 않음(받아들이기 몇 초 — 로그 ms).

---

## 14. 작업 분해 (파일 단위 — 서로 안 겹침)
**순서**: (AI·사진 작업 끝 → pull) → integration-rules(전 — §13-1 로 이 설계 검토) → [db-schema → sql-review] ∥ developer A ∥ developer B1(순수 먼저) → developer B2(A·B1 계약 뒤) → ui-designer → developer C → **integration-rules(후)** → qa-checker → deploy-check → 사용자 SQL 41 → ①-a 배포 → 팀장 diag → (①-b~e 는 사용자 승인마다).

| 누구 | 할 일 | 건드릴 파일(이것만) |
|---|---|---|
| **db-schema** | §9 블록 A3(칸·'sync' 줄·거울 표·검사·트리거·RLS·revoke·색인·되돌리기·맨 앞 확인), 블록 A 검사 DO 의 id 검사가 'sync' 와 부딪치지 않게, 파일 머리 "다음 블록" 고침, 순서표 41, 점검 want | `supabase/itas_schema.sql` · `supabase/README.md` · `supabase/check_applied.sql` |
| **sql-review** | §13-2 | — |
| **developer A**(시트 거울, model opus) | 스위치·상수 · 순수 줄 확인·칸 계획 · 구글 읽기/쓰기 한 곳 · 거울 큐·잠금·결과 · `_readAt` · 진단 ledger 갈래 · 상수 1줄. Node 시험(§13-3 의 ledgerCellPlan 줄) | `lib/itas/config.ts` · `lib/itas/ledgerCellPlan.ts`(새) · `lib/itas/ledgerWrite.ts`(새) · `lib/itas/mirror.ts`(새) · `lib/itas/importer.ts`(runSheet `_readAt`·runItasDiag 만) · `lib/supabase/server.ts`(상수 1줄) |
| **developer B1**(받아들이기·고르기·저장 합치기, model opus) | 타입 · 순수 판정(§3-1·SY5~SY8·SY12·SY28) · 받아들이기 · work.ts(accept·resolve·readWorkForSync·저장 합치기·시트 실효 기준·열기 기준 SY30·상세 sync). Node 시험(fieldSync·acceptPlan·mergeSeen·L12) | `lib/itas/types.ts` · `lib/itas/syncPlan.ts`(새) · `lib/itas/accept.ts`(새) · `lib/itas/work.ts` |
| **developer B2**(이어 보내기·라우트·액션·목록) | push.ts relay·deadline · after() 순서 · 받기 라우트(maxDuration 120·응답 sync) · 저장 액션(seen·거울 큐) · 고르기·다시 쓰기·중복접수 적기 액션 · 목록 맞춤 칸·숫자 | `lib/itas/push.ts` · `lib/itas/syncRound.ts`(새) · `app/api/itas/import/route.ts` · `app/itas/actions.ts` · `app/itas/syncActions.ts`(새) · `lib/itas/listQuery.ts` |
| **ui-designer** | §3-2·§11 CSS(PC 는 globals.css 핸드폰 블록 **앞**, 핸드폰은 블록 **끝**) — 세 곳 상자·칸 카드·세 값 나란히(PC 넓으면 가로, 좁으면 세로 — 컨테이너 쿼리)·상태 두 줄·합치기 띠·목록 '맞춤' 표시. 1920·1280·390 실제 화면 확인 | `app/globals.css`(`.itas-sync*`·`.itas-merge-band`·`.itas-cmp.is-conflict`) |
| **developer C**(화면·글) | `SyncPanel.tsx`(새 — ⚠·✋·↓·상태·단추·펼치기·전 값 채우기) · 상세(상자 자리·seen 저장·SY29·3초 다시 읽기에 거울 상태 포함) · PushPanel(cs_changed 줄 빼기) · CsTicketPanel(누적 상자에 "시트에 쓰는 중/✓ n행" 한 줄) · CopyHelper(SY36 보여 주는 때) · 목록(맞춤 칸·카드·칩·m-cards) · CsLinkBand(세 곳 맞추기 켜짐/꺼짐 글자) · 설명서(꼭지 "세 곳 맞추기 — 어디서 고쳐도, ⚠ 고르기, 지우기는 고를 때만, 시트엔 세 칸만", updated) · 업데이트 기록 | `components/itas/SyncPanel.tsx`(새) · `ItasDetailView.tsx` · `PushPanel.tsx` · `CsTicketPanel.tsx` · `CopyHelper.tsx` · `ItasListView.tsx` · `CsLinkBand.tsx` · `lib/manual/docs/itas.ts` · `lib/releases.ts` |
| **integration-rules** | 전 = §13-1 로 설계 검토 / 후 = ledgerWrite·ledgerCellPlan·mirror·push(relay)·syncRound·route·actions·syncActions·accept·work diff(실패면 그 코드 푸시 안 함). ①-c·①-e 스위치 커밋 때마다 다시 | — |
| **qa-checker** | §13-3 | — |
| **deploy-check** | 배포 전후(커밋 기록 파일·빌드·라이브 `/itas` 200·스위치 값이 의도와 같은지·`.next/static` 에 비밀 값 0) | — |
건드리지 않음: `lib/itas/sheetSource.ts`·`sheetRow.ts`·`window.ts`·`feedRow.ts`·`normalize.ts`·`link.ts`·`rules.ts`·`pushPlan.ts`(sendValue·hasMaskedPhone 는 import 만)·`lib/as/sheet.ts`·`lib/homeDashboard.ts`·`HandlingForm.tsx`·AI·사진·카톡 파일.

---

## 15. 위험 · 줄이는 법
| 위험 | 줄이는 법 |
|---|---|
| 1. 사람이 시트 칸을 고치는 순간과 우리 쓰기가 1초 안에 겹침 → 덮을 수 있음 | 재고 시트와 같은 한계(구글시트는 조건부 쓰기가 없음). 쓰기 직전 다시 읽기로 창을 1초 안으로. 다음 받기에 'theirs'/⚠ 로 드러남, history 에 줄·칸 |
| 2. 원격팀이 원격 탭의 옛 내용을 통째로 다시 붙여 넣음 → 옛 값이 "시트에서 바뀜"으로 세 곳에 퍼짐 | ITAS 도 그 사이 바꿨으면 ⚠. 아니면 퍼짐 → `synced.prev` [전 값으로 채우기] + CS cell_edit 기록. 원격팀 알림에 한 줄 |
| 3. 시트 줄 정렬·끼워 넣기 | `row_moved` 로 안 씀 → 5분 뒤 🔁. 줄 번호 고치기는 시트 받기가 한 차례 300줄씩 |
| 4. 같은 접수가 ITAS 에 두 줄(누적 ↔ CS 가 안 이어짐) | 그 둘은 안 맞춰짐(SY39). A열 '순' 진단(SY38)으로 잇기 개선을 따로 |
| 5. 시트 처리여부 자유 글(약 6%) | 받지 않음(✋) · 고를 수 없음 · 사람이 ITAS 목록에서 골라 저장 → 그때 시트도 그 값(사람 결정) |
| 6. 받아들이기가 열린 입력 창과 겹침 | 저장 합치기(SY28) + 띠(SY29) |
| 7. CS 원격 시트에서 사람이 고친 값은 창구가 안 보여 줌(② 위험 2) | CS 부탁 3. 그때까지 알고 감 |
| 8. 아무도 ITAS 를 안 열면 멈춤 | §19 Q3. 열면 표시점으로 몰아서 |
| 9. after() 가 시간에 걸려 죽음 | queued/writing 끊김 → 상자 🔁(다시 해도 안전) |
| 10. 서비스계정이 시트 편집자가 아님 | `forbidden` — 아무것도 안 씀, 상자에 "편집 권한 없음". 켜기 전 사용자 확인 |
| 11. 핑퐁(서로 되돌려 쓰기) | 받은 쪽 기준만 옮김·ack·`_readAt`·70분 키 우선·원격 탭 목록 값 안 받음 + L12 시험 |
| 12. 전송량(CS 와 같은 조직 한도) | 받아들이기는 표시점 뒤 바뀐 접수만(한 차례 20), 거울 표는 작은 줄, 목록은 이미 읽는 칸만 |
| 13. 처리내용 2000자 이상 | 받지 않음(시트 읽기가 자름) — ✋ "시트에서 직접 확인" |
| 14. ITAS 안 '같은 건' 정리용 '중복접수'가 대장의 하나뿐인 줄을 망침 | SY18 — 시트엔 한 번 더 눌러야. (CS 쪽은 ② 부터 그대로 감 — 알고 감, 손으로 합치기 화면이 생기면 같이 고침) |
| 15. 자산 이력(`lib/as/sheet.ts` — 칸 위치로 읽음)·CS 읽기·다른 탭 조회 수식 | 값만 바뀌고 칸 구조 안 바꿈 — 영향 없음. 머리 칸이 옮겨지면 우리는 `header_changed` 로 멈춤(자산 이력은 원래부터 위치 의존 — 범위 밖) |
| 16. 로그인 전 — 누구나 저장·고르기(= 세 곳 쓰기)를 부를 수 있음 | 같은 사이트 확인·스위치·칸 검사·사람 고친 칸 안 덮음. 로그인 때 막을 곳 §16 |

---

## 16. 로그인 붙일 때 막을 곳 · CS 부탁 · 원격팀 · 하실 일
- **로그인 붙일 때 같이 막을 곳(추가)**: `app/itas/syncActions.ts` 전부 · `saveItasTicketWork`(이제 시트에도 씀) · `/api/itas/import`(이제 받아들이기 + after() 로 시트·CS 에 씀).
- **CS 에 부탁(사용자가 전달 — 급하지 않음)**: 부탁 3 — 키 조회(`?key=app:…`) 줄에 **이어진 원격 시트 줄의 처리 칸 원문**(처리자·처리여부, 가린 값이어도)을 따로 주기(원격 시트에서 사람이 고친 것을 우리가 볼 수 있게). 확인 — R2 `by` 에 사람 아닌 이름 'ITAS 자동맞춤' 이 와도 되는지(CS 화면에 보임). (② 부탁 1·2 그대로)
- **원격팀(IT)에 알릴 것(사용자가)**: "○월 ○일부터 ITAS 가 'IT AS접수' 시트의 **처리여부·처리자·처리내용 세 칸에만** 직접 적어요. 사람이 고친 칸은 덮지 않고 ITAS 에 ⚠ 로 떠요. 시트에서 고친 처리도 5분 안에 ITAS·CS 로 가요. 줄을 정렬·끼워 넣으면 잠깐(5분) 못 적어요. 시험 날짜는 따로." + 확인 두 가지: 시트에 자동 복사(Apps Script 등)가 붙어 있는지 · A열 '순'이 원격 시트 순번을 옮겨 적은 것인지.
- **하실 일**: ① 'IT AS접수' 시트 공유에서 우리 서비스계정(이메일은 팀장이 알려 드림 — Vercel 환경값 `GOOGLE_SERVICE_ACCOUNT_EMAIL`)이 **편집자**인지 확인(아니면 편집자로) ② 원격팀 알림 ③ SQL 41번 실행(팀장이 그 블록만 드림). 새 환경값 없음.

---

## 17. 2단계 방향 (QS3 — 이 문서에선 방향만)
원격팀과 "옮겨 적지 않기"를 정한 뒤: CS 창구 접수 중 누적 시트에 줄이 없는 것을 ITAS 가 **맨 아래에 새 줄로**(`appendDimension` 후 그 줄만 RAW — 탭에 수식 없음, 격자 끝까지 약 250줄 여유) 만들고, 열쇠는 A열 '순'(원격 탭 순번 가설이 맞으면) — 그때 누적 열쇠를 A 기반으로 바꾸는 것도 같이 정함. 같은 줄 두 번 만들기 막기(잠금 + 만들기 직전 월 덩어리 다시 읽기). 원격팀이 줄을 안 옮겨 적게 되는 날짜를 맞춰 켬. 별도 설계안.

---

## 18. 하지 않을 것 (범위 밖)
- 처리 줄 없는(ITAS 에서 안 연) 접수 맞추기(Q1 답에 따라 2단계와 같이) · 누적 시트 새 줄 만들기(2단계) · CS 원격 시트 직접 쓰기 · 누적 열쇠 재료 바꾸기(A열) — 진단 숫자만.
- 누적 시트의 처리 세 칸 밖 칸(접수 내용·연락처·비고 등) 쓰기, 탭·머리·서식·필터 바꾸기.
- 추가대수·연동완료(Q3), itasTransfer(③).
- 실패한 거울·보내기의 자동 재시도, cron·홈에서 바깥 쓰기, 자동 새로 고침 새로 만들기(받기 주기 안에서만).
- 손으로 같은 건 합치기·잘못 합친 것 되돌리기 화면(K16).
- 지난 ⚠ 를 한꺼번에 고르는 일괄 단추(처음엔 칸마다 — 숫자를 보고 필요하면 다음에).
- 로그인(막을 곳만 적음), 홈 카드 숫자 바꾸기.

### 작업 끝(①-a 배포 때, 그리고 스위치마다)
`lib/releases.ts` 맨 위 쉬운 말 · CLAUDE.md 「ITAS」 절에 "세 곳 맞추기" 묶음(가운데 = 처리 줄, 받아들이기 work.ts 한 곳·SY6 거르기, 시트 쓰기 = ledgerWrite.ts 한 곳·세 칸·SY15~SY19, 시작점 넷·자동 재시도 0, 저장 합치기, `_readAt`, 스위치 셋, 로그인 막을 곳) · 설명서 `itas` updated · 순서표 41 상태 · 커밋 `투입:` 실제로 부른 직원만.
이제 지워도 되는 것: 조사용 스크래치 스크립트(저장소 밖) — 지워도 됨. 아직 안 되는 것: 시트에 줄이 없는 접수(2단계 — 원격팀과 정한 뒤).

---

## 19. 사용자에게 보여 줄 요약 · 물을 것

**요약(쉬운 말)**
1. ITAS 를 가운데 두고 ITAS · CS 필드앱 · 'IT AS접수' 시트의 처리(처리여부·처리자·처리내용, CS 는 시작·종료까지)를 서로 맞춰요.
2. ITAS 에 저장하면 CS 와 시트에 몇 초 안에 적혀요.
3. CS 필드앱에서 고치면 2~5분 안에 ITAS 에 들어오고, 곧바로 시트에도 적혀요.
4. 시트에서 고치면 5분 안에 ITAS 에 들어오고, 곧바로 CS 에도 가요.
5. 같은 칸을 두 곳에서 다르게 고치면 아무 데도 덮지 않고 ⚠ 로 세 값을 나란히 보여 드려요 — 하나 누르면 세 곳이 그 값으로 맞춰져요.
6. 시트에는 처리여부·처리자·처리내용 세 칸만 적고, 그사이 사람이 고친 칸은 절대 덮지 않아요.
7. 시트에 줄이 아직 없는 접수는 시트엔 안 적어요 — 원격팀과 "옮겨 적지 않기"를 정한 뒤 2단계에서 줄을 만들어요.
8. ITAS 화면이 열려 있는 동안 돌아요(지금 받기와 같음).
9. 켜는 순서: ITAS 로 받아들이기 → 시트 쓰기 시험 1~2건 → 시트 쓰기 전부 → 시트에서 CS 로 이어 보내기. 켤 때마다 여쭤봐요.
10. 하실 일: 시트 공유에서 서비스계정이 '편집자'인지 확인, 원격팀에 미리 알리기, SQL 41번 한 번.

**물을 것(3개 — 답이 없으면 추천안으로 진행)**
- **Q1. ITAS 에서 아무도 안 연 접수도 맞출까요?**
  **추천: 1단계는 ITAS 에서 한 번이라도 연 접수만.** 안 연 옛 접수까지 하면 CS 와 시트 값이 조금씩 다른 수백 건에 ⚠ 가 한꺼번에 떠서 진짜 고를 것이 묻혀요. 새 접수는 IT 가 ITAS 로 열어 처리하니 대부분 들어가요. 안 연 접수는 2단계(시트 새 줄 만들기) 때 같이 정해요.
- **Q2. 한 곳에서 지운 칸(예: 처리내용을 비움)도 나머지 두 곳에서 저절로 지울까요?**
  **추천: 아니요 — ✋ 로 알려 드리고 고를 때만 세 곳에서 지워요.** 실수로 지운 처리 기록이 세 곳에서 한꺼번에 사라지는 걸 막아요(지금 CS 로 보내기도 같은 규칙이에요).
- **Q3. 맞추기는 ITAS 화면(목록·상세)이 열려 있는 동안만 돌아요. 밤·주말에 바뀐 건 다음에 ITAS 를 열 때 몰아서 맞춰요. 괜찮을까요?**
  **추천: 네(지금 받기와 같아요).** 늘 돌게 하려면 Vercel 유료 요금(정해진 시각 자동 실행)이 필요해요.
