[기획실 도면우]

# ITAS ② — CS 쪽 IT 창구로 받기(R1)·돌려쓰기(R2) — 설계안 (2026-12-10, 사용자 답 반영판)

작성: 기획실 도면우 · 상태: **사용자 답 받음(Q1~Q4, 12-10 — Q4 = 추천안 "숫자엔 안 세고 상세에만") → 구현 진행** · 코드 0줄 · CS 창구 호출 0번(토큰 없음)
앞 설계: `docs/tasks/2026-12-03-itas.md`(「①' 읽기만」 J1~J24·K1~K18, §8 R1~R5). 이 문서가 ②에 관해서는 그 문서의 §3-4·§4 블록 A2·§7 ② 보다 우선.
근거: CS 담당자 답장(12-10, 사용자 전달) + **CS 저장소 코드 직접 읽음**(FIRSTOA-field-webapp-MG origin/main — 커밋 307ce72 "ITAS 전용 창구 1차", 52b9f4c 코덱스 고침, 34c60d5·a9ba056 배포·토큰 기록,
지시서 `docs/tasks/itas-bridge-2026-12-09.md`, 순수 규칙 `supabase/functions/_shared/itas-bridge.ts`, 실행부 `it-as-handling/run.ts`). 응답 모양은 코드로 확인했고, 첫 연결 때 값 없는 진단(M30)으로 한 번 더 봄.
크기: **큼** — 다른 팀 원본(CS DB·원격 시트)에 **저절로** 쓰는 코드 + 받는 길 두 갈래(창구 + 누적 시트) 맞추기 + SQL 1블록 + 배포 4~5번(스위치마다).

> **2026-12-10 고침(개발실 원인규 — 운영 뒤 실측, 아래 본문 M16·M19 보다 우선, 본문은 남김)**
> - **M16 전제 틀림**: 누적 `sheet_key` 의 순번(두 번째 '순' = I열 — 임대 순번)과 창구 원격 탭 열쇠의 순번은 재료가 달라 글자가 안 맞음(진단 `sameAsLedgerKey` 0/36). 두 칸을 나눈 것은 그대로 맞고, "보통 글자가 같음"만 틀림. 누적 열쇠는 CS 열쇠로 쓰지 않음(179dabc — push.ts `pushKeyOf`).
> - **M19 바뀜**: 'feed' 에서도 열쇠로 안 이어진 줄은 ①'' 합치기 규칙(K12 — 같은 날 + 시각 ±2분 + 상호 앞 5자 또는 자산, 1:1, 둘 다 처리 기록이면 안 합침)으로 합침 — `importer.ts runFeedLink`(① 앱 접수 ↔ 누적만 줄 ② 창구 열쇠 없는 앱 접수 ↔ 앱 열쇠 없는 원격 탭 줄), 순수 판정 `link.ts feedLinkPairs`. 까닭: 원격팀이 옮겨 적은 누적 사본·CS 가 안 이은 원격 탭 줄이 앱 접수와 영영 안 이어져 같은 접수가 두 줄('접수'로 남는 사본 + 거기서 처리하면 CS 로 못 감)이 됐음(사용자 신고 "왜 접수에서 완료로 안 넘어가").
> - 목록: 창구 열쇠 없는 누적만 줄·열기만 한 '대기' 줄은 'CS 반영' 비교 없음(Q4 와 맞춤), "같은 건일 수 있어요"는 묶음 줄도 짝으로 봄.
> - 보내기(검사실 조건): P4 = 처리여부만, 앱 열쇠 + CS 가 이은 시트 줄 순번 없음 + 기준 빈칸 + CS 값이 9개 목록 밖이면 보냄(M26 좁힘) · P6 = 앱 줄의 시트 순번이 비면 갈 곳 '앱만'.

## 0. 사용자 답 (2026-12-10 — 아래 본문보다 우선)
| Q | 답 | 반영 |
|---|---|---|
| Q1 CS 로 보내는 때 | **"저장할 때 저절로 같이"**(추천 '누를 때만'이 아님) | 저장 성공 → 저장 응답은 바로 → 서버가 응답 뒤 `after()` 로 이어서 보냄(M41~M44). 보내기 직전마다 키 조회로 before. **CS 에서 바뀐 칸·빈칸으로 지우는 칸은 저절로 안 보내고** "CS 에서 바뀌어 안 보냈어요 — [그래도 보내기]"로 남김(M26). 수동 [CS 로 다시 보내기]는 실패·건너뛴 칸용으로 남김 |
| Q2 'IT AS접수' 누적 시트 | **"계속 같이 읽기"**(추천 '그만 읽기'가 아님) | 창구(앱 줄 + 원격 탭 줄)와 누적 시트 batchGet 을 둘 다 읽음. 시트 열쇠 칸을 둘로 나눔(누적 `sheet_key` / 창구 `cs_sheet_key` — M16~M18), 값 믿는 순서 M46. 누적 시트 연락처 원문은 지금처럼 상세에만. "공개 키 읽기 멈춤"은 그대로(누적 시트는 구글시트라 별개) |
| Q3 추가대수·연동완료 | 추천대로 **이번엔 안 함** | 보내는 칸 = 처리자·시작·종료·처리여부·처리내용 |
| 시험 날짜 | 사용자가 CS 와 정함 | §15 에 CS 부탁 문구만 |

## 1. 사용자에게 물을 것 (1개 — 답이 없으면 추천안으로 진행)

**Q4. 'IT AS접수' 시트 값이 CS 앱·원격 시트 값과 다를 때, 목록 숫자 카드("CS 에서 바뀜")에도 셀까요?**
- **추천: 숫자엔 안 세고, 상세의 "IT AS접수 시트에 적힌 처리" 상자에만 보여 줘요.**
  - 이유: 누적 시트는 원격팀이 원격 시트에서 며칠 뒤 옮겨 적는 대장이에요. ITAS 가 CS 에 보낸 직후에는 거의 늘 달라요. 숫자에 세면 늘 빨간 숫자가 떠서, 진짜로 CS 에서 바뀐 건이 묻힙니다.
- 대안: 숫자 카드를 하나 더 두기 — "누적 시트와 다름 n".

> 시험 접수 부탁 문구(사용자가 CS 에 전달): "시험 접수는 업체 이름에 '시험'을 넣어 주세요(예: OO상사 시험). ITAS 는 시험 기간에 이름에 '시험'이 든 접수만 CS 로 보냅니다."

---

## 2. 결정 표 (M1~M47 — 아래 본문보다 이 표가 우선)

| # | 결정 | 이유 |
|---|---|---|
| M1 | CS 창구를 부르는 파일 = **`lib/itas/window.ts` 하나**(server-only). GET it-as-feed·POST it-as-handling 둘 다 여기만 | 영업 export·카톡 outbox 와 같은 "한 길" — 검사실이 한 파일만 보면 됨 |
| M2 | 주소 = 새 환경값 **`FIELD_ITAS_BASE_URL`**(Production, CS 프로젝트 주소 `https://….supabase.co` 까지). 코드가 `/functions/v1/it-as-feed`·`/it-as-handling` 을 붙임. **새 코드엔 주소 글자를 안 둠**(옛 파일 기본값은 그대로) | 저장소 공개. 카톡 주소 환경값은 Vercel 에 없을 수도 있어(코드 기본값으로 돌던 것) 기대지 않음 |
| M3 | 주소 검사: `https://` + 호스트가 `.supabase.co` 로 끝남 + 경로 없음이 아니면 `no_key`(호출 안 함). fetch 는 `redirect: 'error'`·`cache: 'no-store'` | 토큰이 다른 곳으로 새지 않게 |
| M4 | 토큰 = `FIELD_ITAS_TOKEN`(Production·Sensitive) → 헤더 `x-itas-token`. 읽는 곳 window.ts 하나. 값은 로그·응답·오류 글·브라우저 어디에도 없음 | CS 와 약속(R5) |
| M5 | **확인한 사실**: 창구 주소의 프로젝트 = 우리 카톡 outbox·①'' 읽기와 **같은 CS 프로젝트**. 우리 코드 기본값과 CS 문서 배포 명령의 프로젝트 이름이 같음을 글자 비교로 확인함. 값은 출력하지 않았음 | M2 값을 넣을 때 헷갈리지 않게 |
| M6 | 받는 길 스위치 `lib/itas/config.ts` **`ITAS_FEED_SOURCE: 'direct' \| 'feed'`** — ②-a 는 'direct'(지금 그대로), ②-b 에서 'feed'. **'feed' 면 CS DB 공개 키 읽기 0번** | CS 요청 "창구로 옮기면 공개 키 읽기 멈춤" + 되돌릴 길 한 줄 |
| M7 | 'feed' 에서 창구가 실패해도 **공개 키 읽기로 저절로 되돌아가지 않음**. 연결 띠만 주황, 아무것도 안 씀 | 두 갈래가 번갈아 쓰면 값이 출렁임 + CS 는 공개 키 읽기 정책을 거둘 수 있음 |
| M8 | **(Q2 답)** 누적 시트 받기('sheet' 갈래 — `sheetSource.ts` batchGet)는 **그대로 돎**. `ITAS_LEDGER_SHEET_ENABLED = true` 는 비상 끄기 스위치로만 둠. 주기·한도 = ①'' 그대로(5분, 🔄 30초, 한 차례 구글 호출 ≤3번 → 평균 분당 0.4회, 🔄 마구 눌러도 분당 6회) | 사용자 결정. 창구 호출은 CS 쪽 한도라 우리 구글 한도(분당 60회)와 무관 |
| M9 | 'feed' 받기 = 창구 한 번에 앱 줄 + 원격 탭 줄. 갈래 차지는 지금 'main' 줄 하나(100초 / 🔄 10초), 화면 2분 그대로 | 상태 표·띠·홈 구조 재사용(상태 표 SQL 없음) |
| M10 | 보통 = `?since=오늘−2&open=1`, 그날 첫 성공 전(deep) = `?since=오늘−90`(open 없이). 창구 상한 92일 안 → **2026-12-23 보통을 `오늘−7` 로 넓힘**(그 창보다 옛 접수가 오늘 완료로 바뀌면 목록에서 빠져 확인 읽기 5개/회에만 기댔음 — 호출 수는 그대로, 값은 `importer.WINDOW_NORMAL_DAYS`). **`open=1` 은 거르기가 아니라 확장**(since 범위 + 그 앞 90일 안 안 끝난 줄도) — 빼지 말 것 | ①'' J5 와 같은 뜻. 보통 응답은 작게(전송량) |
| M11 | CS 쪽 끝남 `cs_done` = (창구 열쇠가 있으면 `!open`) **또는** (누적 시트 처리여부가 끝난 꼴 — 지금 `sheetStatusKind`) | 창구 = CS IT 탭과 같은 숫자, 누적 시트 = ①'' K15 그대로 |
| M12 | **null = 모름**: 목록의 원격 탭 줄은 처리내용·추가대수·연동완료가 null → **저장된 값 유지**. `cs_handling` jsonb 에 null 로 둠(모름 표시) | CS 안내 — null 을 빈칸으로 덮으면 처리내용이 사라졌다 생겼다 함 |
| M13 | **키로 받은 값이 이김**: `?key=`(상세·보내기)로 받은 처리 칸은 **70분 동안** 목록 받기가 안 덮음(`cs_handling._freshAt`). hash 는 합친 뒤 값으로 계산 | 목록 시트 값은 보관 표라 최대 1시간 늦음 → 보낸 직후 옛 값으로 되돌아 "CS 에서 바뀜" 가짜 표시가 나는 것을 막음 |
| M14 | `stale:true`(키 조회인데 시트를 바로 못 읽음) = 목록 값과 같은 대접(70분 대상 아님) + 상세에 "원격 시트를 바로 못 읽어 1시간 안쪽 옛 값" 한 줄 | CS 정의 그대로 |
| M15 | `sheet.state`(원격 탭 처리여부 원문)는 `cs_handling.sheetState` 로 보관. 앱 처리여부와 다르면 상세에 "원격 시트 처리여부: ○○" | CS 의 처리 칸은 앱 값이 있으면 앱 값만 보여 줌 — 시트 쪽 차이를 처리여부만이라도 보이게 |
| M16 | **(Q2 답) 시트 열쇠 칸 둘**: `sheet_key` = **누적 시트** 열쇠(①'' 그대로 — 누적 받기만 씀), 새 칸 **`cs_sheet_key`** = **창구 원격 탭** 열쇠(창구 받기만 씀). 재료가 같아(월 + 원격 탭 순번) 보통은 **글자가 같음** → 같은 접수 | 한 칸을 같이 쓰면 순번 겹침(`~`)·빈 순번(`h:` ↔ 우리 `h<지문>`) 줄에서 두 받기가 열쇠를 서로 바꿔 쓰며 출렁임 |
| M17 | 창구 원격 탭 줄 찾는 순서: ① `cs_sheet_key` 같음 ② 시트만 접수 중 **`sheet_key` 가 같은 글자**(누적에서 먼저 온 것) ③ 같은 지문(`sheet_fp` — 월·접수일·시각·접수자·상호 앞 6자, 시각 '00:00'=빈칸)인 접수가 **딱 하나**이고 그 접수에 `cs_sheet_key` 가 없음 ④ 새 줄. ②③ 이면 그 접수에 **`cs_sheet_key` 만 채움**(누적 `sheet_key` 는 안 건드림) | 처리 기록·주소(/itas/<id>) 유지, 열쇠 출렁임 없음 |
| M18 | **CS 잇기 'cs'**: 창구 앱 줄의 `sheet{month,seq}` = CS 가 이은 원격 탭 줄 L. `cs_sheet_key = L` 또는 (시트만 접수의) `sheet_key = L` 인 접수가 앱 접수와 따로 있으면 — ⓐ 앱 접수가 처음이면 그 접수에 앱 열쇠·`cs_sheet_key` 를 붙임 ⓑ 앱 접수가 이미 있으면 K13 규칙으로 합침(처리 기록 있는 쪽이 남음, 둘 다 있으면 안 합침 + "같은 건일 수 있어요"). `link_rule='cs'`. 합칠 때 열쇠 세 칸(app·sheet·cs_sheet) 다 옮김 | CS IT 탭과 같은 잇기 — 우리 추측(시각·자산)보다 확실 |
| M19 | 'feed' 모드에선 **우리 추측 합치기(runLink — 시각·자산) 새로 안 함**. 이미 합친 줄·"같은 건일 수 있어요" 표시는 그대로 | 열쇠가 같아 대부분 저절로 이어짐 + CS 가 일부러 따로 둔 둘째 줄을 우리가 붙이면 보내는 곳이 꼬임 |
| M20 | 우리가 합친 줄인데 CS 는 따로 보는 경우(앱 열쇠 접수에 다른 원격 탭 줄이 따로 옴) → 그 줄은 내용 빈 칸만 채우고 처리 칸은 안 씀(`counts.linkMismatch`), 보내기는 앱 열쇠로만 + "이 원격 시트 줄은 CS 가 다른 접수로 봐서 시트엔 안 가요" | 드묾. 보내는 길 하나 |
| M21 | 확인 읽기(sweep — ①'' J5 대신): 우리 쪽 안 끝난 접수(창구 열쇠, 90일 안)가 보통 응답에 없으면 → `?key=` 로 **한 차례 최대 5개·동시 3개·25초 안**, 본 지 10분 안 된 건 건너뜀. 404 + mergedInto = 앱 열쇠로 이음(M18), 404 = `cs_not_it`, `deleted:true` = `cs_deleted`(+ 우리 사본의 **앱** 연락처·주소·사진 비움 — CS 와 같게, 누적 시트 연락처는 그대로) | 끝난 접수는 open 창에서 빠지므로. 넓은 목록을 2분마다 읽으면 전송량이 커짐 |
| M22 | (없앰 — 처음 판의 "옛 누적 열쇠 정리"는 Q2 답으로 필요 없음. 누적 받기가 지금처럼 K9 사라짐을 맡음) | |
| M23 | **(Q1 답) 저장하면 저절로 보냄.** 시작하는 곳은 둘뿐: ⓐ 처리 저장 성공 뒤 서버 `after()`(M41) ⓑ 사람 단추 [CS 로 다시 보내기]·[그래도 보내기](M26). 받기·홈·라우트·cron 은 부르지 않음. **실패 뒤 자동 재시도 없음**(🔁 은 사람) | 다른 팀 원본 — 언제 쓰는지 두 길로만 |
| M24 | 보내기 스위치 `ITAS_PUSH_MODE: 'off' \| 'test' \| 'on'`(config.ts). off = 저장해도 안 보냄(상자 "CS 로 보내기 꺼짐" + [붙일 값]). test = 저절로·단추 모두 **업체 이름에 '시험'·'테스트'가 든 접수만**(서버가 확인 — 아니면 "시험 중이라 이 접수는 CS 로 안 보내요"). on = 보낼 수 있는 접수 전부. 'feed' 모드일 때만 켜짐. **'test'·'on' 으로 바꾸는 커밋은 사용자 승인 뒤** | 반출 카톡 스위치와 같은 방식 |
| M25 | 한 번 보내기(저절로든 단추든) = **같은 서버 실행 안에서** ① `?key=` 로 CS 지금 값(25초) ② 계획(M26·M27) ③ R2(30초) — **before = ① 에서 받은 값**. 미리보기 단계 없음 | CS 안내 "직전에 ?key= → before". 그 사이 CS 가 바뀌면 R2 가 409 로 막음 |
| M26 | 보내는 칸 = 처리자·시작·종료·처리여부·처리내용(Q3). 칸마다 (우리 값, CS 지금 값, 기준값 base — M31): **우리가 바꿈**(우리 ≠ base, CS = base) → 저절로 보냄 · **CS 값 모름**(null)이고 우리가 바꿈 → 보냄(R2 가 다시 확인) · **CS 에서 바뀜**(CS ≠ base — 우리도 바꿨든 안 바꿨든) → **저절로 안 보냄**, 상자에 "CS 에서 바뀌어 안 보냈어요 — CS: ○ / ITAS: ○ — [그래도 보내기] [CS 값으로 채우기]" · **빈칸으로 지우기**(우리 '' , CS 값 있음, 우리가 바꿈) → **저절로 안 보냄**, "[그래도 보내기](CS 앱에서만 지워져요 — 원격 시트는 직접)" · 같음 → 안 보냄 | 사용자 답 그대로. "저절로"가 CS 사람의 손 고침을 덮지 않게 |
| M27 | 보내기 전 막음(그 칸 또는 전체): 가린 번호 꼴(`0xx-****-1234`·별표 4개) 든 값, 본문 8,000바이트 넘음(set+before — 처리내용 한글 약 1,300자), 처리여부가 9개 목록 밖, 시각 꼴 틀림, 보내는 사람 이름 없음(1~20자). 막히면 "왜 안 보냈는지"를 상자에 | CS cell_edit 가 가린 번호를 409 로 거절. CS 본문 한도 8KB |
| M28 | 갈 곳: 앱 + 원격 시트 n행 / 앱만(원격 시트 줄 없음) / 앱만(지난달 시트) / 원격 시트만 / **못 씀**(지난달 시트만 접수·순번 겹침 `~`·빈 순번 `h:`·창구 열쇠 없는 누적만 접수에서 키 조회 404) — 못 쓰면 저절로 보내기 안 함(state skipped) + [CS 에 붙일 값] | CS 규칙: 지난달·안 이어진 줄은 DB 만 |
| M29 | 결과는 **새 표 `it_itas_push`** 에만(접수 하나 한 줄 + 최근 20번 기록, 값 없음). **`it_itas_work` 는 보내기가 안 건드림** → 처리 줄 updated_at 이 안 바뀜 | 열려 있는 입력 창이 가짜 "다른 사람이 먼저 저장" 충돌을 안 냄 |
| M30 | 첫 연결 진단 `{diag:true}` 에 창구 갈래를 더함 — **칸 이름·종류·건수만**(값 0, 쓰기 0). R2 는 **빈 본문**으로 불러 400 이 오면 "열쇠·주소 맞음"(CS 는 본문 검사가 먼저라 아무것도 안 씀). 누적 시트 열쇠와 창구 열쇠가 글자로 몇 개 맞는지도 셈 | 영업 export diag 방식 |
| M31 | **기준값 base = "마지막으로 CS 와 맞춘 값"**(칸마다): 처음 열 때 CS 값 → 저장할 때는 **우리 = CS 사본인 칸만** 그 값으로 바꾸고 **다른 칸은 옛 기준 유지**(지금 `saveItasWork` 는 저장마다 기준을 CS 사본으로 통째로 옮김 — 이걸 고침) → 보내기 뒤엔 `it_itas_push.ack`(보낸 뒤 CS = 우리인 칸). 칸마다 더 나중 것(`ack_at` vs 처리 줄 저장 시각) | 저장 때 기준이 CS 사본으로 옮겨지면 CS 사람이 고친 값을 "우리가 바꾼 것"으로 보고 저절로 덮어 버림 |
| M32 | 비교 정리 더함: 처리내용은 양쪽 다 전화 꼴을 가린 뒤 비교, 시각은 `9:30`=`09:30`, 처리여부는 지금처럼 공백·'/' 무시. null(모름) 칸은 비교에서 뺌 | CS 원격 시트 값은 전화가 가려져 옴 |
| M33 | 숫자·글자: "아직 안 적음" → **"CS 에 안 보냄"**(저절로 못 간 것), "CS·시트에서 바뀜" → **"CS 에서 바뀜·못 보냄"**. 목록 칸 'CS 반영' ✓ / ⏳ 보내는 중 / ✎ 안 보냄 / ↔ CS 에서 바뀜 / ⚠ 못 보냄. 누적 시트 차이는 **숫자에 안 셈(Q4 추천)** | ② 뜻에 맞춤 |
| M34 | [붙일 값 복사] 남김: [CS 에 붙일 값]은 보내기가 못 한 경우에만 펼침(off·시험 대상 아님·못 씀(M28)·실패). [IT AS접수 시트에 붙일 값]은 ①'' 그대로(누적 대장은 원격팀이 계속 적음) | 지난달 시트 줄·창구 고장 때 사람 길 |
| M35 | 상세 한 건 받기(`?key=`)는 CS 가 원격 시트를 바로 읽음(60초 캐시) → 상세 자동 받기 **2분 → 5분**, 처음 열 때는 **한 건 받기 먼저 → 처리 줄 열기** | CS 시트 읽기 한도 배려 + 처리 줄 시작값이 "모름"으로 비지 않게 |
| M36 | 상세 page `maxDuration = 120`(저장 뒤 after() = 잠금 기다림 ≤50초 + 키 25초 + R2 30초, 단추 보내기 = 키 + R2) | 서버 액션·after() 는 그 page 의 시간 한도를 씀(확인서 상세가 이미 300 으로 씀) |
| M37 | `via` = 마지막으로 그 접수를 고친 창구 길('direct'·'feed'). **CS 쪽 처리 칸 = `cs_handling`**(창구가 준 값 — 앱이든 원격 탭만이든 다섯 칸). `sheet_handling` = **누적 시트** 값(①'' 그대로) | 보내기·비교 기준은 창구 값 하나, 누적은 보조 상자 |
| M38 | `cs_unsent_at` 은 지금처럼 저장 때만 씀(보내기는 안 비움). 화면 표시는 늘 계산값 | M29 — work 를 안 건드리려고 |
| M39 | 정리 단계(②-e, feed 1~2주 문제없을 때): `source.ts`·`csRow.ts`(CS DB 공개 키 읽기) 지움 + 사용자가 CS 에 "ITAS 공개 키 읽기 멈춤·코드도 지움" 알림. 누적 시트 읽기(`sheetSource.ts`)는 남음. `MESSENGER_SUPABASE_*` 는 카톡이 계속 씀(안 건드림) | CS 요청 |
| M40 | 2차(③ 때): itasTransfer(이관 요청)·R3·R4 — 이번엔 안 보냄 | 범위 |
| M41 | **저장 → 보내기 순서**: `saveItasTicketWork` 액션 = ① `saveItasWork`(지금처럼 조건부 update) ② 성공이고 보낼 대상이면 `queueItasPush`(우리 표에 state 'queued') ③ **저장 응답 바로**(CS 를 안 기다림) ④ `after()` 로 `runItasAutoPush`. 화면은 저장 결과를 먼저 그리고, 상자가 'queued'·'sending' 이면 `getItasTicketPush`(우리 표만 읽음)를 **3초마다 최대 120초** | 저장 버튼이 CS 30초에 붙잡히지 않음 + 화면을 닫아도 서버가 끝까지 보냄 |
| M42 | **겹침·순서**: 접수마다 잠금(`it_itas_push.started_at` 조건부 — 비었거나 120초 지남). 잠금을 못 잡은 after() 는 2초마다 최대 50초 기다렸다 잡음(못 잡으면 'queued' 그대로 두고 끝 — 화면 M44). 잠금을 잡으면 **그 순간의 처리 줄 최신 값**을 보내고, 보낸 처리 줄 updated_at 을 `pushed_work_at` 에 적음. 잡았는데 `pushed_work_at` = 지금 처리 줄 updated_at 이면 안 보내고 끝 | 빨리 두 번 저장해도 ① 동시에 두 번 안 보냄 ② 옛 값이 새 값 뒤에 가는 일 없음 ③ 마지막 저장 값이 꼭 감 |
| M43 | **저장 실패 ≠ 보내기 실패**: 저장 실패 = 지금처럼 빨간 알림·값 그대로·보내기 안 함. 보내기 실패 = 저장 칸 옆 "저장됨 ✓" 그대로 + 상자 주황 "저장은 됐어요 · CS 로는 못 보냈어요(이유) — 🔁 CS 로 다시 보내기"(저절로 안 닫힘 — `lib/syncFailure.ts` 방식) | CLAUDE.md "최선노력 반영도 실패는 경고로" |
| M44 | **끊김**: state 'queued'·'sending' 인데 120초 넘음(after() 가 시간에 걸려 죽음 등) → "보냈는지 모름 — 🔁 CS 로 다시 보내기(다시 보내도 안전)" | 반출·출고 재고 "끊김" 표시와 같은 방식 |
| M45 | 보낼 대상 접수면 저장 때 **'저장하는 사람' 이름 필수**(화면 + 서버). 없으면 저장은 하고 보내기는 skipped `no_name` | R2 `by` 1~20자 필수 |
| M46 | **값 믿는 순서(Q2 답)** — 아래 §5-2 표. 요약: 처리 칸은 **창구 키 조회(바로 읽음) > 창구 목록(앱 값·보관 표) > 누적 시트**(누적은 CS 쪽 값으로 안 씀 — 따로 상자), 접수 내용은 **앱 > 창구 원격 탭 > 누적 시트**(빈 칸만 아래 것), 연락처·주소는 **앱 > 누적 시트 원문**(창구 원격 탭의 가린 연락처는 안 씀) | CS 에 쓰는 기준은 CS 가 비교하는 값과 같아야 함. 누적은 사람이 며칠 뒤 옮겨 적는 사본 |
| M47 | 처음 열 때 처리 줄 시작값(J19) = 창구 값(`cs_handling`) 먼저, 빈 칸만 누적 시트 값. 기준값(base)은 **창구 값만**(누적 값으로 채운 칸의 base 는 '') | 누적 값으로 채운 칸은 "우리가 바꿈"으로 보여 첫 저장 때 CS 로 감 — 누적에 이미 적힌 처리를 CS 에도 맞춰 주는 뜻(CS 가 그 칸을 이미 갖고 있으면 '같음') |

---

## 3. 한 줄 목표 · 쓰는 사람
- **목표**: ITAS 가 CS 앱 DB 를 공개 키로 직접 읽던 것을 **CS 가 열어 준 IT 전용 창구**로 바꾸고(누적 시트 읽기는 그대로), ITAS 에 적은 처리(처리자·시작·종료·처리여부·처리내용)를 **저장할 때 저절로** 창구로 CS 앱 DB·원격 시트에 돌려씀 — CS 사람이 고친 칸은 덮지 않음.
- **쓰는 사람**: IT팀원 PC(주로 — 원격 처리 뒤 저장), IT팀원 핸드폰(상세 확인·저장 — 같은 흐름).

---

## 4. 찾은 사실

### 4-1. CS 창구 실제 모양 (CS 코드에서 확인 — `_shared/itas-bridge.ts`·`it-as-feed/index.ts`·`it-as-handling/run.ts`)
| 무엇 | 실제 |
|---|---|
| 공통 | 헤더 `x-itas-token`, 시크릿 비면 503, 다르면 401, GET/POST 아니면 405. 응답 `Cache-Control: no-store`. CS 서버 로그엔 건수·열쇠·결과 코드만 |
| R1 목록 | `GET …/it-as-feed?since=YYYY-MM-DD&open=1` → `{ ok, since, openOnly, clipped, truncated, count, rows }`. since 기본 30일·최대 92일(넘으면 자르고 clipped), 미래·틀린 날짜 400. open=1 = since 앞 90일 안의 안 끝난 줄도. 한 번 최대 2,000줄(truncated) |
| R1 한 건 | `?key=app:<uuid>` 또는 `sheet:<YYYY-MM>:<순번>` → `{ ok, key, count:1, rows:[한 줄] }`. 없음 404 `{error}`, **IT 아님도 404(글로만 구분)**, **시트 열쇠인데 앱 접수에 이어진 줄 = 404 + `mergedInto: 'app:<id>'`**(R2 에선 409 use_app_key) |
| R1 줄 칸 | key·kind('app'\|'sheet')·type(앱 = CS 종류 원문)·deleted·receivedAt(+09:00)·author·route·vendor·leaseNo·assetNo·serial·model·item(앱 줄은 '')·grade·region(A~E)·title·symptom·address·receiverName·receiverPhone·paid·notes·photos·hanjo·state·handling·sheet{month,seq,row,state}·**receiptDate·open·stale** |
| R1 handling | handler·result·handled·start·end·extraCount·linked(**null = 모름**)·csTransferAt·csTransferBy·itasTransfer. **앱 줄 = 앱 값이 있으면 앱 값, 비면 이어진 원격 시트 값**(CS `effectiveHandling` — R2 의 "지금 값"도 같은 함수) |
| R1 시트 줄 | 원천 = CS 표 `reception_sheet_rows`(원격 탭 매시 :17 보관, IT 줄만, 시트에서 사라진 줄 제외). 목록은 **최대 1시간 늦고** 처리내용·추가대수·연동완료 null, 주소·성함·연락처 ''. 키 조회는 원격 탭(이번 달)을 바로 읽어 처리 칸 전부를 채움(연락처는 **가린 값**), 못 찾으면 보관 값 + `stale:true` |
| R1 지운 앱 접수 | since 안이면 `deleted:true` 로 옴(연락처·주소·사진 빈 값) |
| R1 순번 꼴 | 같은 달 같은 순번 둘째 줄 = `순번~지문6`, 빈 순번 = `h:` + 12자(우리 누적 열쇠는 `h<지문12>` — 글자가 다름) |
| R2 | `POST …/it-as-handling` 본문 `{key, set, before, by}` **8,192바이트까지**. set = handler(≤20)·result(''·9개)·handled(≤2000)·start/end(''·H:MM)·extraCount(≤10)·linked(≤20)·itasTransfer(앱 열쇠만). before 는 set 과 같은 칸만, 없으면 '' |
| R2 비교 | 칸마다 지금 == before 또는 지금 == 새 값(공백 접어 비교)이어야 함 → 아니면 409 `{reason:'conflict', fields, current}` 아무것도 안 씀. 지금 값 = 앱 값 우선·없으면 원격 시트(이번 달이면 바로 읽음) |
| R2 DB | CS 새 SQL 함수(행 잠금·비교 후 병합, service role 만). 상태는 result·start·end 가 set 에 있을 때만 CS 규칙으로 다시(처리완료·종료 → 완료, 시작 → 진행중). meta 에 itasBy·itasAt |
| R2 시트 | cell_edit 칸 단위만. 순서 처리자 → 시작 → 종료 → 처리내용 → 추가대수 → 연동완료 → 처리여부(마지막). 하나 실패하면 그 뒤 멈춤, DB 는 이미 반영. 빈 값은 시트에 안 씀(`empty-skipped`). 지난달·안 이어진 앱 줄 → skipped. 순번 `~`·`h:`·못 찾음 → failed. 원격 시트 편집 스위치가 꺼지면 failed |
| R2 응답 | 200 `{ok, key, db:'applied'\|'same', sheet:'queued'\|'skipped'\|'failed', current, sheetRow?, sheetError?{code,message}}` — **앱 열쇠는 시트 failed 여도 200**(ok:false), 시트 열쇠 지난달은 200 ok:false skipped. 409 conflict/deleted/not_it/use_app_key(+mergedInto), 404 not_found, 400 본문, 503 SQL·설정, 502 |
| 같은 요청 두 번 | 두 번째는 DB same·시트 unchanged(멱등) |
| 시트 값 가림 | 원격 시트 칸 값은 전화 꼴이 가려져 옴(연락처 칸은 가운데 4자리). cell_edit 는 **가린 번호 꼴이 든 새 값을 409(masked-content)로 거절** |
| CS 비상 정지 | 시크릿 지우면 두 창구 503 / 원격 시트 편집 스위치에서 원격이관 빼면 시트만 failed / SQL 함수 권한 회수하면 R2 503 |

### 4-2. 우리 지금 코드
- `lib/itas/source.ts`(공개 키로 `service_receptions` select 만) + `csRow.ts` → `ItasFeedRow`(handling 은 앱 값 그대로, null 없음). `sheetSource.ts`(누적 시트 batchGet). `importer.ts`(갈래 'main'·'one'·'sheet' + 우리 추측 합치기 runLink).
- 처리 표 `it_itas_work` 칸 = 처리자·시작·종료·처리여부·처리내용·이관 메모·cs_base·cs_unsent_at — 추가대수·연동완료 칸 없음(Q3 = 안 함).
- 처리여부 목록 `ITAS_RESULT_OPTIONS` = CS R2 `RESULT_OPTIONS` 9개와 **글자까지 같음**(확인).
- `saveItasWork` 는 저장마다 `cs_base` 를 그 순간 CS·시트 사본으로 **통째로** 바꿈 → 저절로 보내기에선 위험(M31 로 고침).
- `via`·`cs_base`·`cs_unsent_at` 은 ①'' 에서 ② 를 보고 만들어 둠. `link_rule` 검사는 ('', 'time', 'asset') — 'cs' 더해야 함. 시트 열쇠 칸은 `sheet_key` 하나 — `cs_sheet_key` 더해야 함(M16).
- 상세·목록 자동 받기 2분, ITAS page 에 maxDuration 없음.

### 4-3. 앞 설계와 다른 점
- J1 "R1 이 생기면 source.ts 만 바꾸고 csRow 지움" → **importer 도 바뀜**(창구가 원격 탭 줄까지 주고, null·open·stale 이 있음).
- §8 R1 의 시트 줄 = **원격 탭**(CS 보관 표)이지 누적 시트가 아님 → 시트 열쇠 칸 둘(M16).
- §4 블록 A2(work 에 push_* 칸) → **새 표 `it_itas_push`**(M29).
- §3-4 I7 "[저장] = 우리 저장 → 그 뒤 CS 쓰기" 는 살아남음(Q1 답) — 다만 응답 뒤(after())·칸별 보류(M26)·잠금(M42)이 더해짐.

---

## 5. 받기 — 창구(R1) + 누적 시트 두 갈래

### 5-1. 갈래·주기 (feed 모드)
| 갈래 | 차지(보통/🔄) | 부르는 때 | 호출 |
|---|---|---|---|
| 'main'(창구) | 100초 / 10초 | 목록·홈(10분 넘었으면 after())·🔄 — 화면은 2분 `useAttentivePolling` | 창구 목록 1번 + 확인 읽기 키 ≤5(M21) |
| 'one'(창구 한 건) | 3초 | 상세 열 때·**5분**·🔄(M35) | 창구 키 1번 |
| 'sheet'(누적 시트) | 280초 / 30초 | 지금 그대로 | 구글 batchGet 보통 2번(≤3) — 우리 분당 60회 한도에서 평균 0.4회 |
| 보내기 | 접수마다 잠금(M42) | 저장 뒤 after()·사람 단추 | 창구 키 1번 + R2 1번 |

전송량: 창구 보통 응답은 2일치 + 안 끝난 것(수십 줄)이라 한 번 수십 KB, deep 하루 1번(90일, 수백 줄). ①'' 추정(월 0.3~0.5GB)과 비슷 — CS 와 같은 조직 한도. 보내기는 저장 횟수만큼(하루 수십 번).

### 5-2. 값 믿는 순서 (M46 — 같은 접수를 두 길로 받을 때)
| 칸 | 1순위 | 2순위 | 3순위 | 규칙 |
|---|---|---|---|---|
| CS 쪽 처리 칸(`cs_handling` — 비교·보내기 기준) | 창구 **키 조회**(stale 아님, 70분 동안 우선) | 창구 **목록**(앱 값 또는 원격 탭 보관 값) | — | null = 모름, 저장 값 유지(M12). **누적 시트 값은 여기 안 씀** |
| 누적 시트 처리 칸(`sheet_handling`) | 누적 시트 | — | — | 상세 "IT AS접수 시트에 적힌 처리" 상자 + [시트에 붙일 값]. 숫자엔 안 셈(Q4 추천) |
| 접수 내용(업체·자산·시리얼·지역·품목·기종·접수자·유입·증상 등) | 창구 **앱 줄** | 창구 원격 탭 줄 | 누적 시트 | 위가 비었을 때만 아래 값(①'' K15 와 같은 방식, 칸마다) |
| 연락처·주소 | 창구 앱 줄 | 누적 시트 **원문** | — | 창구 원격 탭 줄의 가린 연락처는 **안 씀**. 지금처럼 **상세에만**(J16) |
| 접수 시각·접수일 | 창구 | 누적 시트 | — | 창구 앱 줄 = created_at, 원격 탭 = 접수일+시각 |
| 끝남(`cs_done`) | 창구 `open` | 누적 처리여부 꼴 | — | 둘 중 하나라도 끝 → 끝(M11) |
| 지움·IT 아님 | 창구(앱 deleted·키 404) | — | — | 누적 사라짐(K9 `sheet_gone`)은 시트만 접수(창구 열쇠도 없는 것)에서만 숨김 |

### 5-3. 창구 줄 → 우리 접수 줄
- 앱 줄: 지금 `ticketFromApp` 칸 + `receipt_date = receiptDate` + `cs_done`(M11) + `cs_sheet_row = sheet.row` + `cs_handling = handling`(null 유지, `sheetState`, `_freshAt`) + `via='feed'`. `sheet` 가 있으면 M18.
- 원격 탭 줄: M17 순서로 찾고, 새 줄이면 `cs_sheet_key = key`(+ `sheet_fp` 계산 — 누적이 나중에 와도 K8 처럼 이어지게: 누적 받기는 같은 글자 `sheet_key` → 없으면 같은 지문이고 `sheet_key` 없는 접수 딱 하나 → 그 접수에 `sheet_key` 채움). **`notes`(원격 탭 특이사항)는 저장 안 함** — ①'' K2 와 같은 이유. 가린 연락처는 안 씀.
- 앱 줄 `deleted:true` 면 `cs_deleted=true` + 앱에서 온 연락처·주소·사진 비움(누적 시트 연락처는 그대로 — 누적 쪽 원본이 남아 있음).
- `type` 은 안 씀(창구는 IT 줄만 줌). IT 에서 빠짐은 확인 읽기 404 로만(M21).
- 바뀐 것만 씀: 합친 뒤 값(M12·M13 적용)으로 hash → 같으면 안 씀.
- 누적 받기(`runSheet`)는 지금 그대로 + 두 가지만: ① 열쇠 찾기에 "`sheet_key` 없고 `cs_sheet_key` 가 같은 글자인 접수" 추가 ② 'feed' 모드에선 끝의 우리 추측 합치기(runLink)를 안 부름(M19).

### 5-4. 실패 (아무것도 안 씀 — 상태 표에 code·쉬운 말만)
| 창구 응답 | code | 띠 글(쉬운 말) |
|---|---|---|
| 토큰·주소 없음, 주소 꼴 틀림 | `no_key` | CS 창구 열쇠·주소가 아직 없어요 — 개발 담당에게 |
| 401 | `forbidden` | CS 창구 열쇠가 맞지 않아요 — 개발 담당에게 |
| 503 | `cs_off` | CS 창구가 꺼져 있어요(CS 쪽) — CS 담당에게 |
| 400 | `bad_request` | 받는 요청이 잘못됐어요 — 개발 담당에게(우리 실수) |
| 5xx·시간 초과(목록 15초·키 25초)·끊김 | `unreachable` | CS 창구가 응답하지 않아요 — 잠시 뒤 저절로 다시 |
| JSON 아님·`rows` 없음·필수 칸 빠진 줄 | `bad_shape`(줄 단위면 그 줄만 건너뜀) | CS 창구가 보낸 모양이 달라요 |
| truncated | (성공으로 반영하되) 확인 읽기·지움 표시 안 함 + 주황 한 줄 | |
| deep 이 0줄인데 우리 쪽 90일 안 창구 접수가 있음 | `bad_shape` | J7 그대로 |
창구 실패는 누적 시트 받기를 막지 않음(반대도 — ①'' 와 같음). 로그 = `[itas-window] list 200 rows=n ms=…` 처럼 상태·code·건수만. CS 의 `error` 글·열쇠 값·업체·본문은 로그·응답·상태 표에 안 넣음.

### 5-5. 진단(diag) — 첫 연결 때 팀장이 배포 화면에서 (M30)
`POST /api/itas/import {diag:true}` 응답에 `window` 를 더함 — **값 없음, 쓰기 0**.
```
window: {
  configured: { token: boolean, base: boolean, baseLooksSupabase: boolean, sameProjectAsMessenger: boolean | null },
  list:  { http, ms, top: { [칸]: 종류 }, count, rows, truncated, clipped,
           kinds: { app, sheet }, rowKeys: { [칸]: 종류[] }, missingKeys: string[], extraKeys: string[],
           handling: { [칸]: { string, null, empty } }, sheetKeys: { [칸]: 종류[] },
           open, stale, deleted, keyForms: { app, sheetPlain, sheetTilde, sheetH } },
  match: { appKnown, csSheetKnown, sameAsLedgerKey, sheetByFp, csLinkToSeparate, wouldCreate },  // 우리 표와 몇 개 맞는지 — 건수만
  key:   { probed: boolean, http, ms, stale: boolean | null, nullFields: string[] },          // 원격 탭 이어진 앱 줄 하나로 키 조회
  handlingAuth: { http }                                                                   // R2 빈 본문 — 400 이면 열쇠·주소 맞음
}
```
- 목록은 `?since=오늘−7&open=1`. 칸 종류는 `string|null|boolean|number|array|object` 글자만. `sameAsLedgerKey` = 창구 원격 탭 열쇠가 누적 `sheet_key` 와 글자로 같은 수(M16 이 맞는지 보는 숫자).
- `sameProjectAsMessenger` = 두 주소의 호스트가 같은지 참·거짓만(주소는 안 돌려줌).
- 진단도 'one' 줄 10초 차지(마구 눌러 CS 를 두드리지 않게).

---

## 6. 돌려쓰기(R2) — 저장할 때 저절로 (Q1 답)

### 6-1. 흐름
1. 상세 오른쪽 처리 입력 → [저장](보낼 대상이면 '저장하는 사람' 이름 필수 — M45).
2. 저장 성공 → 화면에 "저장됨 ✓" + 아래 **"CS 로 보내기" 상자**가 "CS 로 보내는 중…"(저장 응답은 CS 를 안 기다림). 저장 실패면 지금처럼 빨간 알림, 보내기 없음(M43).
3. 서버(after()): 잠금(M42) → 처리 줄 최신 값 읽기 → `?key=` → 칸마다 계획(M26) → 막힘 검사(M27) → 보낼 칸이 있으면 R2(30초) → 결과를 `it_itas_push` 에 → 받은 `current` 를 우리 사본에(importer `applyPushedHandling`, `_freshAt`).
4. 화면은 3초마다 최대 120초 상자 상태만 다시 읽음(M41). 결과:
   - "✓ CS 에 보냄 14:03 · CS 앱 + 원격 시트 23행"
   - "✓ CS 앱에 보냄 · 원격 시트 줄 없음(또는 지난달) — 필요하면 [붙일 값]"
   - "⚠ 저장은 됐어요 · CS 앱엔 들어감 · 원격 시트는 못 씀(이유) — 🔁 CS 로 다시 보내기"
   - "⚠ 저장은 됐어요 · CS 로 못 보냈어요(이유) — 🔁 CS 로 다시 보내기"
   - "CS 에 보낼 것 없음(모두 같음)"
5. **보류 칸**(저절로 안 보낸 칸)은 상자 안 칸마다 한 줄:
   - CS 에서 바뀜 → "처리여부 — CS: 처리완료 / ITAS: 재접수 — CS 에서 바뀌어 안 보냈어요 [그래도 보내기] [CS 값으로 채우기]"
   - 지우기 → "처리내용 — ITAS 에서 비웠어요 — 저절로는 안 지워요 [그래도 보내기](CS 앱에서만 지워지고 원격 시트는 직접)"
   - 막힘 → "처리내용 — 가려진 전화번호(****)가 있어 못 보내요 — 번호를 다시 적거나 지운 뒤 저장"
6. 단추:
   - [CS 로 다시 보내기] = 실패·끊김·부분 성공·skipped(no_name 등 고친 뒤) — 저절로 보내기와 같은 계획(보류 칸은 그대로 보류).
   - [그래도 보내기] = 그 칸 하나를 포함해 보냄. 화면이 본 CS 값(`seen`)을 같이 보내고, 서버가 키 조회로 받은 지금 CS 값이 `seen` 과 다르면 안 보내고 "그 사이 CS 가 또 바뀌었어요 — 다시 확인해 주세요".
   - [CS 값으로 채우기] = 입력 창만 CS 값으로(저장은 사람이 — 저장하면 그 칸은 "같음"이라 안 감, 기준도 CS 값으로 — M31).
   - 단추 보내기는 그 요청 안에서 끝까지(키 + R2 ≤55초) — 화면이 결과를 바로 그림.

### 6-2. 서버 규칙 (`lib/itas/push.ts` — 한 길)
- **`queueItasPush(ticketId, workUpdatedAt)`**(저장 액션이 부름): 스위치·시험 대상·feed 모드 확인 → 대상 아니면 state 그대로 두고 이유만(off·test_only) → 대상이면 `it_itas_push` upsert state 'queued'·`queued_at`·`queued_work_at`(보내는 중인 줄은 state 를 안 바꿈 — 잠금 주인이 끝에 최신 값을 봄).
- **`runItasAutoPush(ticketId, by)`**(after()): 잠금 시도 → 못 잡으면 2초마다 최대 50초 → 그래도 못 잡으면 끝(M44 가 화면에서 처리) → 잡으면 `pushOnce({mode:'auto'})` → 잠금 풂(내 잠금일 때만).
- **`pushItasNow({ticketId, include, seen, by})`**(단추 — 액션 `pushItasTicketNow`): 잠금(못 잡으면 바로 "보내는 중이에요 — 잠시 뒤") → `pushOnce({mode:'manual', include, seen})`.
- **`pushOnce`**:
  1. 처리 줄 읽기(없음 → skipped `no_work`). 그 updated_at = `pushed_work_at` 이고 auto 면 끝(이미 보냄 — M42).
  2. 보낼 열쇠 = `app_key ?? cs_sheet_key ?? sheet_key`(누적 열쇠는 순번 꼴일 때만 — 키 조회 404 면 못 씀).
  3. `fetchWindowKey` — 404+mergedInto 면 그 앱 열쇠로 한 번 더(받은 줄은 importer `refreshFromWindowRow` 로 반영 — 이음은 다음 받기의 M18). 실패면 state failed(code §6-3).
  4. 받은 줄을 importer `refreshFromWindowRow` 로 우리 사본에(`_freshAt`).
  5. `planPush`(순수): 갈 곳(M28) — 못 씀이면 skipped. 칸마다 M26 → 보낼 칸 / 보류 칸 / 막힘(M27). manual+include 면 그 칸도 보낼 칸에(단 `seen` ≠ 지금 CS 면 그 칸은 `cs_moved` 로 보류).
  6. 보낼 칸 없음 → state ok(code `nothing`)·`pushed_work_at` 기록·보류 칸 기록.
  7. 본문 `{key, set: 보낼 칸의 우리 값, before: 3 에서 받은 CS 값(null 은 ''), by}` → 8,000바이트 검사 → `postWindowHandling`(30초).
  8. `pushOutcome`(순수) → `it_itas_push` 갱신(잠금 값 조건): state·db·sheet·code·sheet_row·conflict_fields·held·`ack`(보낸 뒤 CS = 우리인 칸)·`ack_at`·`pushed_work_at`·history 앞에 한 줄(값 없음).
  9. ok·partial 이면 R2 `current` 를 importer `applyPushedHandling(ticketId, current)` 로 우리 사본에.
- **우리 사본(접수 줄)에 쓰는 곳은 여전히 importer 하나**(push.ts 는 importer 의 두 함수만 부름 — I6 유지). push.ts 는 처리 표를 읽기만, `it_itas_push` 만 씀.
- `getItasTicketPush(ticketId)`(액션 — 화면 3초 다시 읽기): `it_itas_push` 한 줄만 읽음(CS 호출 0).

### 6-3. 결과 해석 (`pushOutcome` — CS 의 `error`·`message` 글은 안 씀·안 남김, 우리 글만)
| 창구 응답 | state | 우리 code | 상자 |
|---|---|---|---|
| (보낼 칸 없음) | ok | `nothing` | CS 에 보낼 것 없음(모두 같음) — 보류 칸은 따로 |
| 200, sheet queued(sheetError 없음) | ok | `ok` | ✓ CS 앱 + 원격 시트 n행 |
| 200, queued + sheetError empty-skipped | ok | `empty_skipped` | ✓ + "빈칸으로 바꾼 칸은 원격 시트에서 직접 지워 주세요" |
| 200 앱 열쇠, sheet skipped(no-sheet-row / skipped) | ok | `no_sheet_row` / `past_month` | ✓ CS 앱만 · 원격 시트 줄 없음/지난달 — 필요하면 [붙일 값] |
| 200 앱 열쇠, sheet failed | partial | `sheet_<CS 코드 정리>`(edit_off·locate·grid_read·conflict·masked_content·network·그 밖 `sheet_other`) | ⚠ CS 앱엔 들어감 · 원격 시트 못 씀 — 🔁 |
| 200 시트 열쇠, skipped | skipped | `past_month` | 아무 데도 안 바뀜 — [붙일 값](계획에서 미리 걸러 드묾) |
| 200 시트 열쇠, failed | failed | `sheet_…` | ⚠ 못 보냄 — 🔁 / [붙일 값] |
| 409 conflict | conflict | `conflict` | "CS 에서 바뀜" 보류 칸으로 바꿔 보여 줌(current — 상세에만) |
| 409 use_app_key | refused | `use_app_key` | 다음 [CS 로 다시 보내기]가 그 앱 열쇠로(자동으로 또 보내지 않음) |
| 409 not_it / deleted, 404 | refused | `not_it` / `deleted` / `not_found` | 안 보냄 — CS 에서 IT 접수가 아니거나 지워짐 |
| 400 | failed | `bad_request` | 개발 담당에게(우리 검사와 CS 검사가 다름) |
| 401 | failed | `forbidden` | 열쇠가 맞지 않아요 |
| 413 | failed | `too_big` | 처리내용이 너무 길어요(우리 검사를 빠져나간 경우) |
| 503 | failed | `cs_off` | CS 창구가 꺼짐 |
| 502·5xx·JSON 아님 | failed | `cs_error` | 잠시 뒤 🔁 |
| 시간 초과(30초)·끊김 | failed | `timeout` | "CS 가 30초 안에 답을 안 줬어요 — 들어갔을 수도 있어요. 🔁 다시 보내도 안전해요"(멱등) |
| (우리 쪽) off·시험 대상 아님·이름 없음·못 씀·막힘 | skipped | `off`·`test_only`·`no_name`·`nowhere`·`blocked` | 이유 + [붙일 값] |
| (우리 쪽) 120초 넘게 queued·sending | (화면 계산) | — | 보냈는지 모름 — 🔁(M44) |

### 6-4. [붙일 값 복사]
- [CS 에 붙일 값]: 보내기가 못 한 경우에만 펼침(off·시험 대상 아님·못 씀·실패·지우기 보류).
- [IT AS접수 시트에 붙일 값]: ①'' 그대로(누적 시트 상자 아래). 글 모양은 `copyFields` 그대로.

---

## 7. 비교(`compareHandling`)·붙일 값(`copyFields`)과의 관계
- 비교 함수는 **하나 그대로**(rules.ts). 바뀌는 것: ① CS 쪽 = `cs_handling` 다섯 칸(창구 열쇠가 있으면 앱이든 원격 탭만이든), 창구 열쇠가 없는 누적만 접수는 지금처럼 `sheet_handling` 세 칸 ② null 칸은 빼고 ③ 처리내용은 양쪽 가린 뒤·시각은 0 채워 비교(M32) ④ base = `baseFor`(M31).
- 상태 뜻: same = ✓ 같음 · ours = **CS 에 안 보냄**(저절로 못 감 — 실패·skipped) · theirs = **CS 에서 바뀜** · both = 둘 다 바뀜. 보내기 계획(`planPush`)은 칸마다 이 결과를 씀 — ours → 보냄, theirs·both → 보류, 우리 빈칸 → 지우기 보류, null → 우리가 바꿨으면 보냄.
- 누적 시트 비교 상자는 지금처럼(세 칸) — 목록 숫자엔 안 셈(Q4 추천).
- `copyFields` 는 안 바뀜(글 모양 한 곳). 보여 주는 때만 M34.

---

## 8. 데이터 — `supabase/itas_schema.sql` 맨 끝 **블록 A2**(초안 — 데이터실이 다듬고 sql-review)
보안 모델 그대로(RLS 켬·정책 없음·anon/authenticated revoke all·service_role 만). 두 번 실행 안전. **IT 웹앱 Supabase** 에서 실행(CS 쪽 아님).
```sql
-- 블록 A2(② CS 창구 — 2026-12-10): ① 접수 표에 창구 원격 탭 열쇠 칸 ② 보내기 결과 표 ③ 합친 근거 'cs'. 처리 표(it_itas_work)는 안 바꿈(M29).

-- ① 창구 원격 탭 열쇠(M16) — 누적 시트 열쇠 sheet_key 와 따로
alter table public.it_itas_tickets add column if not exists cs_sheet_key text;
--   unique(it_itas_tickets_cs_sheet_key_key) · 꼴 검사 it_itas_tickets_cs_sheet_key_form: null 또는 ('sheet:%', ≤200, 뒤가 빈칸 아님)
--   it_itas_tickets_has_key        → check (app_key is not null or sheet_key is not null or cs_sheet_key is not null or merged_into is not null)
--   it_itas_tickets_merged_no_keys → check (merged_into is null or (app_key is null and sheet_key is null and cs_sheet_key is null))
--   it_itas_tickets_link_rule_values → check (link_rule in ('', 'time', 'asset', 'cs'))   -- M18

-- ② 보내기 결과(M29) — 접수 하나 한 줄
create table if not exists public.it_itas_push (
  ticket_id        uuid not null constraint it_itas_push_pkey primary key
                   constraint it_itas_push_ticket_id_fkey references public.it_itas_work(ticket_id) on delete restrict,
  push_key         text not null default '',            -- 보낸 창구 열쇠 'app:…' | 'sheet:…'
  state            text not null default '',            -- '' | queued | sending | ok | partial | skipped | conflict | refused | failed
  db_result        text not null default '',            -- '' | applied | same
  sheet_result     text not null default '',            -- '' | queued | skipped | failed
  code             text not null default '',            -- 우리 이유 코드(§6-3) — CS 글 아님
  sheet_row        int,
  conflict_fields  jsonb not null default '[]'::jsonb,  -- 칸 이름만
  held             jsonb not null default '{}'::jsonb,  -- 보류 칸 { 칸: { reason: 'cs_changed'|'clear'|'blocked'|'cs_moved', cs: 값|null } } — 화면 [그래도 보내기]
  ack              jsonb not null default '{}'::jsonb,  -- 보낸 뒤 CS = 우리인 칸의 값(다섯 칸 중) — 기준값(M31)
  ack_at           timestamptz,
  queued_at        timestamptz,
  queued_work_at   text not null default '',            -- 저장 때 처리 줄 updated_at 문자열(그대로 비교)
  pushed_work_at   text not null default '',            -- 마지막으로 보낸(또는 보낼 것 없다고 본) 처리 줄 updated_at 문자열(M42)
  started_at       timestamptz,                         -- 잠금(120초)
  attempted_at     timestamptz,
  ok_at            timestamptz,                         -- 마지막으로 CS 에 들어간 때(ok·partial)
  attempts         int not null default 0,
  pushed_by        text not null default '',
  history          jsonb not null default '[]'::jsonb,  -- 최근 20번 {at,by,trigger:'auto'|'manual',key,fields[],held[],db,sheet,code} — 값 없음
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
-- 검사(DO 블록 하나 — 블록 A 와 같은 방식, 같은 이름 지우고 다시):
--   state in ('', 'queued','sending','ok','partial','skipped','conflict','refused','failed') · db_result in ('', 'applied','same')
--   sheet_result in ('', 'queued','skipped','failed') · char_length(code) <= 40 · char_length(push_key) <= 200
--   char_length(queued_work_at) <= 64 · char_length(pushed_work_at) <= 64 · char_length(pushed_by) <= 20 · attempts >= 0
--   jsonb_typeof(conflict_fields) = 'array' · jsonb_typeof(held) = 'object' · jsonb_typeof(ack) = 'object'
--   case when jsonb_typeof(history) = 'array' then jsonb_array_length(history) <= 20 else false end
-- 트리거: updated_at = public.set_updated_at() (블록 A 와 같은 함수)
-- 색인: it_itas_push_attention_idx on (state) where state in ('queued','sending','partial','conflict','refused','failed')
-- 보안: enable row level security; revoke all on public.it_itas_push from anon, authenticated;
-- notify pgrst, 'reload schema';
-- 되돌리기: 앱을 ② 전으로 → drop table if exists public.it_itas_push; → cs_sheet_key 가 찬 줄이 없을 때만 칸·검사 되돌림
--           (link_rule='cs' 줄이 없을 때만 검사를 ('', 'time', 'asset') 로). 칸을 지우기 전 그 칸만 있는 접수(누적 열쇠·앱 열쇠 없음)를 먼저 세어 볼 것.
```
- 표·칸 없음 판정: `it_itas_push` 없음(42P01/PGRST205) → 보내기 상자만 "SQL A2 먼저", 저장·받기는 그대로(저장 액션은 큐에 못 넣어도 저장 성공). `cs_sheet_key` 없음(42703/PGRST204 + 칸 이름) → 'feed' 스위치를 켜도 창구 원격 탭 줄은 건너뛰고 앱 줄만(띠 "SQL A2 먼저"). 'cs' 검사 전(23514 + 검사 이름) → CS 잇기만 건너뜀.
- `held`·`ack` 에 처리내용 글이 들어감 — `it_itas_work.handled` 와 같은 급(서버 전용·상세만·로그 금지).
- jsonb 안 약속(SQL 없음, `types.ts` 맨 위 주석에 적음): `cs_handling` 값 null = 모름 · `_freshAt`(ISO) · `sheetState`.
- 상수 `ITAS_PUSH_TABLE`(lib/supabase/server.ts).

---

## 9. 화면 흐름

**PC**
1. 목록 위 연결 띠 두 칸: "CS 창구(앱 + 원격 시트) · n분 전 ✓" / "IT AS접수 시트 · n분 전 ✓". 회색 안내 "ITAS 에 저장하면 CS 앱·원격 시트에도 들어가요(CS 에서 바뀐 칸은 빼고)".
2. 숫자 카드: 새 접수 · 처리 중 · **CS 에 안 보냄** · **CS 에서 바뀜·못 보냄**. 표 칸 'CS 반영': ✓ / ⏳ / ✎ / ↔ / ⚠. 출처 배지: 앱 / 원격 시트 / 누적 시트 / 묶음(앱+시트).
3. 상세 왼쪽: "CS 에 적힌 처리"(창구 — 모름 칸은 "(모름 — 잠시 뒤 채워져요)", stale 한 줄, 원격 시트 처리여부 다르면 한 줄) + "IT AS접수 시트에 적힌 처리"(누적 — 있을 때).
4. 상세 오른쪽: 처리 입력(저장하는 사람 이름 칸 — 보낼 대상이면 필수) → [저장] → "저장됨 ✓" → **CS 로 보내기 상자**(보내는 중 → 결과 → 보류 칸 줄마다 단추) → 붙일 값 상자(M34).
5. 저장 실패는 입력 창 위 빨간 알림(지금 그대로), 보내기 실패는 상자 안 주황(저절로 안 닫힘) — 둘이 섞이지 않게 자리도 다름.

**핸드폰(≤640)**: 같은 흐름, 한 열. 저장 막대(아래 고정)에 "저장됨 ✓ · CS 로 보내는 중…" 한 줄, 상자는 저장 막대 위. 보류 칸은 카드 한 장씩(칸 이름 · CS 값 / ITAS 값 · 단추 두 개 가로 꽉 차게). 입력칸 16px. 목록 카드 inline 에 'CS 반영' 표시.

---

## 10. 계약 — 타입·함수 (구현 전에 이대로 맞춤 — 바꿀 일이면 팀장에게 먼저)
```ts
// lib/itas/config.ts — 순수 상수. 값을 바꾸는 커밋은 사용자 승인 뒤(M6·M8·M24)
export const ITAS_FEED_SOURCE: 'direct' | 'feed' = 'direct';
export const ITAS_LEDGER_SHEET_ENABLED = true;     // Q2 답 — 비상 끄기용
export const ITAS_PUSH_MODE: 'off' | 'test' | 'on' = 'off';
export const ITAS_PUSH_TEST_WORDS = ['시험', '테스트'] as const;
export const ITAS_KEY_FRESH_MS = 70 * 60_000;      // M13
export const ITAS_PUSH_LOCK_MS = 120_000;          // M42·M44
export const ITAS_PUSH_WAIT_MS = 50_000;           // M42
export const ITAS_HANDLING_BODY_MAX = 8000;        // M27(CS 8192)

// lib/itas/types.ts 에 더함
export type PushField = 'handler' | 'result' | 'handled' | 'start' | 'end';
export type WindowHandling = Record<PushField | 'extraCount' | 'linked', string | null> & { csTransferAt: string; csTransferBy: string };
export type ItasWindowRow = {            // R1 rows[] 한 줄 중 우리가 쓰는 칸(이름 그대로)
  key: string; kind: 'app' | 'sheet'; deleted: boolean; receivedAt: string; receiptDate: string; open: boolean; stale: boolean;
  author: string; route: string; vendor: string; leaseNo: string; assetNo: string; serial: string; model: string; item: string;
  grade: string; region: string; title: string; symptom: string; address: string; receiverName: string; receiverPhone: string;
  paid: string; notes: string; photos: string[]; hanjo: string; state: string; handling: WindowHandling;
  sheet: { month: string; seq: string; row: number | null; state: string } | null };
export type ItasWindowErrorCode = 'no_key' | 'forbidden' | 'cs_off' | 'bad_request' | 'unreachable' | 'bad_shape' | 'too_many';
export type PushTarget = 'app_and_sheet' | 'app_only_no_sheet' | 'app_only_past_month' | 'sheet_only' | 'nowhere';
export type PushHoldReason = 'cs_changed' | 'clear' | 'blocked' | 'cs_moved';
export type PushHeld = Partial<Record<PushField, { reason: PushHoldReason; cs: string | null; note: string }>>;
export type PushState = '' | 'queued' | 'sending' | 'ok' | 'partial' | 'skipped' | 'conflict' | 'refused' | 'failed';
export type ItasPushView = { state: PushState; code: string; message: string; queuedAt: string | null; startedAt: string | null;
  okAt: string | null; attemptedAt: string | null; pushedBy: string; dbResult: '' | 'applied' | 'same';
  sheetResult: '' | 'queued' | 'skipped' | 'failed'; sheetRow: number | null; target: PushTarget | '';
  held: PushHeld; conflictFields: PushField[]; stuck: boolean /* M44 — 화면 계산 */ } | null;
export type PushNowInput = { ticketId: string; include: PushField[]; seen: Partial<Record<PushField, string | null>>; by: string };
export type PushNowResult =
  | { ok: true; push: NonNullable<ItasPushView>; ticket: ItasTicketDetail }
  | { ok: false; code: 'busy' | 'off' | 'test_only' | 'no_name' | 'invalid' | 'no_table' | 'db_error'; error: string };
// saveItasTicketWork 결과에 더함: push: ItasPushView (큐에 넣은 직후 상태 — 'queued' 또는 skipped 이유)
// ItasTicketDetail 에 더함: push: ItasPushView; csFreshAt: string | null; csStale: boolean; sheetState: string; csSheetKey: string | null
// ItasListRow 에 더함: push: { state: PushState; stuck: boolean } | null
```
| 파일 | 내보내는 것 |
|---|---|
| `lib/itas/feedRow.ts`(순수) | `parseWindowList(json): { ok: true; rows: ItasWindowRow[]; truncated: boolean; clipped: boolean; badShape: number } \| { ok: false }` · `parseWindowKey(status, json)` → `{row} \| {mergedInto} \| {gone}` · `parseHandlingReply(status, json)` → `{status, ok, db, sheet, sheetRow, sheetErrorCode, reason, fields, current}`(글 칸은 버림) · `describeShape(json)`(진단 — 이름·종류·건수만) · `normHm(s)` |
| `lib/itas/window.ts`(server-only) | `itasWindowReady(): { token: boolean; base: boolean }` · `fetchWindowList(q: { since: string; open: boolean })` · `fetchWindowKey(key: string)` · `postWindowHandling(body: { key: string; set: Partial<Record<PushField, string>>; before: Partial<Record<PushField, string>>; by: string })` · `diagWindow(probeKey: string \| null)` |
| `lib/itas/pushPlan.ts`(순수) | `planPush({ ours, cs, base, target, include, seen }): { send: PushField[]; held: PushHeld; blocked: string }`(M26·M27) · `pushTargetOf(row: ItasWindowRow, todayMonth: string): PushTarget` · `buildHandlingBody({ key, send, ours, cs, by }): { body; bytes } \| { error: string }` · `pushOutcome(reply): { state: PushState; code: string; message: string }` · `baseFor(work, push)`(M31) · `nextBaseOnSave(oldBase, ours, csCopy)`(M31) · `pushAllowed(mode, feedSource, vendor): 'ok' \| 'off' \| 'test_only'` · `MASKED_PHONE_SHAPE` |
| `lib/itas/push.ts`(server-only) | `queueItasPush(ticketId: string, workUpdatedAt: string): Promise<ItasPushView>` · `runItasAutoPush(ticketId: string, by: string): Promise<void>`(after() 전용) · `pushItasNow(input: PushNowInput): Promise<PushNowResult>` · `readItasPush(ticketIds: string[]): Promise<Map<string, ItasPushView>>` |
| `lib/itas/importer.ts`(server-only) | 그대로 `runItasImport`·`readItasImportState`·`runItasDiag` + 새 `refreshFromWindowRow(row: ItasWindowRow): Promise<{ ticketId: string \| null }>` · `applyPushedHandling(ticketId: string, current: WindowHandling): Promise<void>` |
| `lib/itas/normalize.ts`(순수) | 새 `ticketFromWindow(row)` · `mergeKnownHandling(stored, incoming, { fromKey, nowIso, freshMs })`(M12·M13) · `mergeContent(app, windowSheet, ledger)`(M46) · `windowHashInput(merged)` |
| `lib/itas/link.ts`(순수) | 새 `csLinkPlan(appRows: Array<{ appKey; linkedSheetKey }>, tickets): Array<{ kind: 'attach' \| 'merge' \| 'mismatch'; … }>`(M18·M20) · `windowSheetMatch(row, tickets)`(M17 순서) |
| `lib/itas/rules.ts`(순수) | `compareHandling`(M32 — 모양 그대로, null 칸 빼기) · `csSideOf(ticket)`(M37) · `copyFields` 그대로 |
| `lib/itas/work.ts`(server-only) | `saveItasWork` — 기준값을 `nextBaseOnSave` 로(M31, `it_itas_push.ack` 읽기만), 보낼 대상이면 이름 필수(M45) · `openItasWork` — 시작값 창구 먼저·빈 칸만 누적, base 는 창구 값만(M47) · `loadItasDetail` — push·csFreshAt·sheetState |
| `app/itas/actions.ts` | `saveItasTicketWork`(고침 — 저장 → `queueItasPush` → `after(() => runItasAutoPush(...))`, 결과에 push) · 새 `pushItasTicketNow(input: PushNowInput)` · 새 `getItasTicketPush(id: string)` — revalidatePath 없음 |
CSS 이름(디자인실 ↔ 화면 개발): `.itas-push`(+`.is-ok` `.is-busy` `.is-warn` `.is-off`) · `.itas-push-line` · `.itas-push-held`(+`.is-cs` `.is-clear` `.is-blocked`) · `.itas-push-actions` · `.itas-savebar-push`(핸드폰 저장 막대 한 줄) · `.itas-cmp.is-fail` · `.itas-src.is-ledger`.

---

## 11. 작업 분해 (파일 단위 — 서로 안 겹침)

**배포 묶음**: ②-a(코드 전부 + SQL A2 + 진단, 스위치 direct / ledger true / push off) → ②-b(`feed`) → ②-c(push `test` — CS 시험) → ②-d(push `on` — 사용자 승인) → ②-e(1~2주 뒤 공개 키 읽기 코드 지움).
**순서**: integration-rules(전 — §12-1 로 설계 검토) → [db-schema → sql-review] ∥ [developer A] ∥ [developer B(순수 먼저)] ∥ [ui-designer 1차] → developer C(화면 — A·B 의 types 뒤) → ui-designer 2차 → **integration-rules(후)** → qa-checker → deploy-check → 사용자 SQL → 배포 → 팀장 diag(§5-5) → deploy-check(뒤).

| 누구 | 할 일 | 건드릴 파일(이것만) |
|---|---|---|
| **db-schema** | §8 블록 A2 완성(① cs_sheet_key 칸·unique·꼴·has_key·merged_no_keys·link_rule 검사 다시 ② it_itas_push 표·검사·트리거·RLS·revoke·색인 ③ 되돌리기·"어느 Supabase" 경고), 맨 위 머리 주석의 "다음 블록 자리"를 A2 실제 내용으로, K16 되돌리기 예시에 cs_sheet_key 더함 | `supabase/itas_schema.sql`(맨 끝에 덧붙임 + 머리 주석) |
| **sql-review** | A2 검사(사용자에게 건네기 전) | — |
| **developer A (받기)** | config.ts·window.ts·feedRow.ts·importer 의 창구 길(§5, M9~M21·M46, `refreshFromWindowRow`·`applyPushedHandling`)·누적 받기에 열쇠 찾기 한 줄(5-3)·feed 모드 runLink 끔·K13 합치기에 cs_sheet_key·normalize(mergeKnownHandling·mergeContent)·link(csLinkPlan·windowSheetMatch)·진단(5-5)·types 의 받기 쪽. Node 시험(저장소 밖): 칸 빠진 줄·extra 칸·null 유지·70분 키 우선·hash 출렁임 없음·**두 길 열쇠 맞추기**(같은 글자·지문·`~`·`h:` — 누적 받기와 창구 받기를 번갈아 돌려도 열쇠가 안 바뀜)·CS 잇기(붙이기/합치기/둘 다 기록)·신뢰 순서(연락처는 앱 > 누적, 가린 연락처 안 씀)·sweep 404/mergedInto/deleted·truncated | `lib/itas/config.ts`(새) · `lib/itas/window.ts`(새) · `lib/itas/feedRow.ts`(새) · `lib/itas/types.ts` · `lib/itas/importer.ts` · `lib/itas/normalize.ts` · `lib/itas/link.ts` · `app/api/itas/import/route.ts` · `lib/supabase/server.ts`(상수 1줄 `ITAS_PUSH_TABLE`) |
| **developer B (보내기·비교·저장)** | pushPlan.ts(순수)·push.ts(큐·자동·단추·잠금 M41~M45)·rules.ts(M31·M32·M37)·work.ts(기준값 규칙·이름 필수·시작값·상세 push)·listQuery(push 상태·숫자 M33)·actions(저장 고침 + 두 개 새로)·상세 page maxDuration 120. Node 시험: 계획 표(ours/theirs/both/clear/null/include+seen)·`nextBaseOnSave`(CS 가 저장 전에 고친 칸은 기준이 안 옮겨져 보류되는지)·가린 번호·8KB·시각 0 채움·처리여부 정리·갈 곳 5가지·결과 해석 표 §6-3 전 줄·**겹침**(잠금 못 잡음 → 기다림 → 최신 값 / 이미 보낸 updated_at → 안 보냄 / 잠금 120초 지남) | `lib/itas/pushPlan.ts`(새) · `lib/itas/push.ts`(새) · `lib/itas/rules.ts` · `lib/itas/work.ts` · `lib/itas/listQuery.ts` · `app/itas/actions.ts` · `app/itas/[id]/page.tsx` |
| **ui-designer 1차** | §9 의 CSS(PC 는 globals.css 핸드폰 블록 **앞**, 핸드폰은 블록 **끝**) — 보내기 상자 상태 4가지·보류 칸 줄·저장 막대 한 줄·'CS 반영' 표시·누적 시트 배지 | `app/globals.css`(`.itas-push*`, `.itas-savebar-push`, `.itas-cmp.is-fail`, `.itas-src.is-ledger`) |
| **developer C (화면)** | 새 `PushPanel.tsx`(상태·3초×120초 다시 읽기(`useAttentivePolling` 아님 — 저장 뒤 한정, 무기한 금지)·보류 칸 단추·🔁·끊김), HandlingForm(이름 필수 표시·저장 결과의 push 를 넘김), ItasDetailView(한 건 받기 먼저 → 처리 줄 열기, 5분, 저장 실패/보내기 실패 자리 나눔, 붙일 값 M34), CsTicketPanel(창구 상자·모름·stale·원격 시트 처리여부 + 누적 상자 그대로), CopyHelper(보여 주는 때 prop), CsLinkBand(창구·누적 두 칸 글자), ItasListView(숫자 카드 글자·'CS 반영' 칸·출처 배지·m-cards inline), 홈 카드 글자 한 줄, 설명서·업데이트 기록 | `components/itas/PushPanel.tsx`(새) · `HandlingForm.tsx` · `ItasDetailView.tsx` · `CsTicketPanel.tsx` · `CopyHelper.tsx` · `CsLinkBand.tsx` · `ItasListView.tsx` · `lib/homeDashboard.ts`(ITAS 카드·운영 타일 글자만 — 다른 작업과 겹치면 뒤로) · `lib/manual/docs/itas.ts`(updated 날짜) · `lib/releases.ts` |
| **ui-designer 2차** | 1920·1280·390 실제로 열어 CSS 만 손봄 | `app/globals.css` 만 |
| **integration-rules** | 전 = §12-1 로 설계 검토 / 후 = window.ts·push.ts·pushPlan.ts·feedRow.ts·actions 의 저장 액션·importer 창구 길 diff(실패면 그 코드 푸시 안 함) | — |
| **qa-checker** | §12-3 | — |
| **deploy-check** | ②-a~e 배포 전후(커밋 기록 파일·빌드·라이브 `/itas` 200·띠 두 칸·스위치 값이 커밋 의도와 같은지) | — |

건드리지 않음: `lib/shipmentPrep.ts`·`lib/salesConfirms/prepLinkRules.ts`(다른 작업 중) · `lib/messengerOutbox.ts`·카톡 코드 · `lib/as/sheet.ts` · `lib/itas/sheetSource.ts`·`sheetRow.ts`(누적 읽기 그대로) · `lib/itas/source.ts`·`csRow.ts`(②-e 에서 지울 때까지 그대로).

---

## 12. 검사실

### 12-1. integration-rules '전' 검사 기준 (자동 보내기판 — 이것이 '후' 검사의 잣대)
1. **한 길**: CS 창구 fetch 는 `lib/itas/window.ts` 에만. POST 는 it-as-handling 한 곳, `postWindowHandling` 을 import 하는 곳은 `lib/itas/push.ts` 하나. CS Supabase REST·RPC·supabase-js 클라이언트로 쓰기 0. 원격 시트·누적 시트에 직접 쓰기 0(구글 API 쓰기 함수 0 — 누적 시트는 batchGet 만).
2. **열쇠**: `FIELD_ITAS_TOKEN`·`FIELD_ITAS_BASE_URL`·`x-itas-token` 글자는 window.ts 에만. 주소 검사(M3)를 통과해야만 호출. `redirect: 'error'`. `NEXT_PUBLIC_` 0. 토큰·주소가 로그·응답·오류 글·상태 표·브라우저에 0.
3. **시작하는 곳 둘뿐**: ⓐ `saveItasTicketWork` 의 저장 **성공** 뒤 `after()` 의 `runItasAutoPush` ⓑ 사람 단추 `pushItasTicketNow`. 받기(importer·route)·홈·cron·`getItasTicketPush` 는 보내기를 부르지 않음. 저장 실패면 큐·after() 0. **실패 뒤 자동 재시도 0**(after() 는 한 번 보내고 끝, 🔁 은 사람).
4. **직전 확인**: 모든 보내기는 **같은 서버 실행 안에서** 키 조회 → 계획 → R2. before = 그 키 조회 값(null 은 ''). 화면이 준 값을 before 로 쓰지 않음([그래도 보내기]의 `seen` 은 "그 사이 또 바뀌었나" 확인에만).
5. **덮지 않음(저절로)**: 저절로 보내는 칸 = "우리가 바꿈(우리 ≠ 기준, CS = 기준)" + "CS 모름이고 우리가 바꿈"만. CS 에서 바뀐 칸·빈칸으로 지우기·막힌 칸은 **저절로 0** — 보류로 기록하고 사람 단추로만. 기준값은 저장 때 우리 = CS 인 칸만 옮김(M31 — `saveItasWork` 가 기준을 CS 사본으로 통째로 옮기지 않음). 409 conflict 면 아무것도 고치지 않고 보류로 바꿔 보여 줌. use_app_key 는 다음 사람 보내기 때 그 열쇠(저절로 다시 보내지 않음).
6. **값 검사**(CS 와 같은 기준 + 더): 처리여부 9개·처리자 ≤20·처리내용 ≤2000·시각 꼴·by 1~20(이름 필수 — M45)·**가린 번호 꼴 거절**·본문 8,000바이트 이하. 시작값이 가린 값이어도 그 칸을 바꾸지 않으면 안 보냄.
7. **겹침·순서**: 접수마다 잠금(조건부, 120초). 잠금 못 잡으면 기다림(≤50초) 뒤 **그 순간 최신 처리 줄**만 보냄. 보낸 처리 줄 updated_at 을 기록하고 같으면 다시 안 보냄. 결과 update 는 내 잠금일 때만. 화면의 3초 다시 읽기는 120초에서 멈춤(무기한 금지).
8. **결과 기록**: 결과는 `it_itas_push` 에만(처리 표 안 바꿈). history 에 값 없음(칸 이름·코드만). 시간 초과 = failed `timeout` + "들어갔을 수도·다시 보내도 안전". 저장 결과와 보내기 결과를 섞지 않음(저장 성공 + 보내기 실패 = "저장은 됐어요").
9. **받기(R1)**: GET 만. null·빈 연락처·가린 연락처 = 모름(안 지움, 안 씀). 키 값 70분 우선. 실패면 0 씀. truncated 면 지움 표시 안 함. feed 모드에서 CS DB 공개 키 읽기 호출 0(`fetchItasWindow`·`fetchItasByKeys` 를 부르는 경로가 direct 분기 안에만). 누적 시트 받기와 창구 받기가 열쇠를 서로 바꿔 쓰지 않음(M16·M17).
10. **스위치**: config.ts 값이 커밋 의도와 같음. off 면 큐·after()·단추 모두 서버가 거절. test 면 서버가 업체 이름 '시험'·'테스트' 확인(화면만 막는 것 아님). feed 가 아니면 보내기 0.
11. **값 금지**: CS 응답의 error·message·sheetError.message·본문은 로그·상태 표·history 에 안 남김. 화면엔 우리 글만. CS 처리 값(current·held 의 cs)은 상세 응답에만.
12. **되돌릴 길**: ITAS_FEED_SOURCE·ITAS_PUSH_MODE 한 줄. CS 비상 정지(시크릿 지움 → 503)가 우리 화면에서 `cs_off` 로 보이고 아무것도 안 씀, 저장은 계속 됨.

### 12-2. sql-review
§8 블록 A2 — 두 번 실행 안전·되돌리기·RLS/revoke·FK restrict·검사 이름 충돌 없음·**기존 검사(has_key·merged_no_keys·link_rule) 다시 만들 때 지금 줄이 다 통과하는지**·"IT 웹앱 Supabase 에서" 경고.

### 12-3. qa-checker 검사표
1. `npx tsc --noEmit`·`npm run build`.
2. grep(하나라도 걸리면 실패): ① `FIELD_ITAS_TOKEN|FIELD_ITAS_BASE_URL|x-itas-token|it-as-feed|it-as-handling` → `lib/itas/window.ts` 에만 ② `postWindowHandling` import → `lib/itas/push.ts` 만 ③ window.ts 의 fetch 마다 `redirect: 'error'` ④ `runItasAutoPush` 를 부르는 곳 = `app/itas/actions.ts` 의 `saveItasTicketWork` 안 `after(` 한 곳, `pushItasNow` = 같은 파일 `pushItasTicketNow` 한 곳 ⑤ importer·window·feedRow·normalize·link·route 가 `ITAS_WORK_TABLE|ITAS_PUSH_TABLE` import 0(I6) ⑥ push.ts 가 `ITAS_TICKETS_TABLE` 에 `.update(`·`.insert(`·`.upsert(` 0(importer 함수만), work.ts 가 `ITAS_PUSH_TABLE` 에 쓰기 0(읽기만) ⑦ lib/itas·app/itas·app/api/itas 의 `console.*` 에 본문·열쇠 값·업체·처리내용 없음 ⑧ `messengerOutbox|enqueueOutbox` ITAS 파일 0 ⑨ config.ts 값 = 이번 커밋 의도 ⑩ `sheetSource.ts`·`sheetRow.ts` diff 0 ⑪ ①'' J12 ①~⑧ 은 source.ts·csRow.ts 가 남아 있는 동안 그대로.
3. `npm run build` 뒤 `.next/static` 전체에 `FIELD_ITAS` 글자·`x-itas-token` 0(값 출력 말고 있음/없음).
4. Node 시험(저장소 밖): developer A·B 시험 목록 + §6-3 표 전 줄.
5. 자동 새로 고침은 `useAttentivePolling` 만(상세 5분, 목록 2분) + 보내기 상자의 저장 뒤 3초×최대 120초(그 뒤 멈춤). `setInterval` 0.
6. 응답·로그에 연락처 없음(①'' 4번 그대로) + 보내기 응답에 CS 글(error·message) 0.
7. 390 폭: 저장 막대 한 줄·보내기 상자·보류 칸 카드·단추·입력칸 16px. 1920·1280 상자가 오른쪽 열 안.
8. 표 없음 띠: A2 전 보내기 상자만 "SQL A2 먼저", 저장·받기 정상(저장 액션이 큐 실패로 저장을 실패로 돌려주지 않음).

### 12-4. 검사실 '전' 검사 결과 — 조건부 통과(2026-12-10, 연동희) · **개발실 필수 조건 C1~C13** (이 절이 위 M 결정보다 우선)
- **C1** CS 값을 모르는(null) 칸이라도 우리 값이 빈칸이면 보류(clear) — 지우기를 저절로 보내지 않음. R2 `before` 의 null→'' 는 그 칸에 한해서만.
- **C2** 칸 판정은 **`우리 == CS` → 같음을 맨 먼저**(같으면 기준값 ack 를 CS 값으로 따라감). 시간 초과 뒤 이미 들어간 칸이 "CS 에서 바뀜"으로 잘못 보류되지 않게(멱등).
- **C3** M32 전화 꼴 가림 비교는 **CS 값이 원격 시트에서 온 가린 값일 때만**(키 조회 stale·목록 원격 탭 줄). 앱 값 칸은 원문 그대로 비교. `before` 는 늘 받은 원문.
- **C4** 잠금 주인은 끝낼 때 처리 줄 `updated_at` 이 자기가 보낸 값과 다르면 state 를 `queued` 로 되돌림(또는 화면이 `queued_work_at ≠ pushed_work_at` 이면 "마지막 저장이 아직 안 갔어요 — 🔁"). `pushed_work_at` = 잠금을 잡은 뒤 처리 줄을 **읽은** updated_at(저장 액션이 넘긴 값 아님). 실패·시간 초과면 `pushed_work_at` 안 바꿈.
- **C5** `lib/itas/work.ts saveItasWork` 의 `cs_base` 통째 교체를 없애고 **칸마다 "우리 값 == 저장 직전 CS 사본"인 칸만** 기준을 옮김(바꾼 칸·보류 칸은 옛 기준 유지). ack 와 저장 시각 "더 나중" 비교는 칸 단위·한 함수(`baseFor`)에만. Node 시험: CS 가 저장 전에 A 칸을 고쳤는데 우리가 B 칸만 저장 → A 칸 보류로 남음.
- **C6** 가린 번호 검사 두 곳 — 보내는 칸(`set`)에 가린 꼴(`****`·`0xx-****-1234`)이면 그 칸 막음 + M47 시작값(누적 시트·창구 값으로 채운 칸)도 같은 검사. 8,000바이트 = `set`+`before` 직렬화 본문 UTF-8 바이트.
- **C7** `runItasAutoPush` 는 `saveItasTicketWork` 저장 성공 뒤 `after()` 에서만, `pushItasNow` 는 `pushItasTicketNow` 에서만(openItasWork·getItasTicketPush·importer·route·홈 금지). after() 예외 뒤 다시 부르기·루프 금지(2초 대기는 잠금 기다림에만). 기다림 + 키 25초 + R2 30초 ≤ maxDuration 120.
- **C8** 스위치는 서버 세 곳(`queueItasPush`·`runItasAutoPush`/`pushOnce`·`pushItasNow`) 모두 확인. test 의 '시험'·'테스트' 판정은 **보내기 직전 서버가 읽은 업체명**(+가능하면 키 조회 CS `vendor`). `ITAS_FEED_SOURCE !== 'feed'` 면 보내기 0, off 면 큐·after·단추 모두 서버 거절.
- **C9** 주소 검사: `new URL()` → `protocol === 'https:'`, username·password·port·search·hash 빈 것, 경로 '' 또는 '/', hostname `.supabase.co` 로 끝남, 환경값 trim. 실패면 토큰을 헤더에 올리기 전에 `no_key`. fetch 는 모두 `redirect: 'error'`·`cache: 'no-store'`.
- **C10** CS 응답 `error`·`message`·`sheetError.message` 는 파싱 때 버리고 code 만. fetch 오류 로그에 `err.message` 금지(URL 섞임) — 이름·상태만. console 에 본문·열쇠(`app:<uuid>`)·업체·처리내용 금지. `held`·`ack`(처리내용 글)는 상세 응답에만(목록·홈 금지). `history` 는 칸 이름·코드만.
- **C11** feed 모드에서 공개 키 읽기 0: `importer.ts runItasDiag`(~962줄)의 `diagItasSource` 직접 읽기 막고 창구 diag 만, `fetchItasWindow`/`fetchItasByKeys` 부르는 곳(importer 376·413·470줄 부근 — 'one'·확인 읽기 포함) 전부 `direct` 분기 안으로. 창구 실패 → direct 로 되돌아가는 catch/else 0(M7). (홈 637줄·카톡 outbox 는 같은 프로젝트 공개 키지만 outbox 표 — CS 에 알릴 때 구분)
- **C12** ②-a 커밋 = `feed` 아님 `direct` · ledger true · push **off**. test·on 커밋은 사용자 승인 뒤. 비상 끄기 한 줄(`ITAS_PUSH_MODE='off'`).
- **C13** `push.ts` 는 `ITAS_TICKETS_TABLE` 직접 쓰기 0(importer 의 `refreshFromWindowRow`·`applyPushedHandling` 만), `work.ts` 는 `ITAS_PUSH_TABLE` 쓰기 0, 보내기는 `it_itas_work` 안 건드림(M29), 새 액션·라우트 revalidatePath 0, 저장 뒤 3초 다시 읽기는 최대 120초, 목록 2분·상세 5분은 `useAttentivePolling` 만. 로그인 막을 곳 = `saveItasTicketWork`·`pushItasTicketNow`·`getItasTicketPush`·`/api/itas/import`(CLAUDE.md ITAS 절에). `sheetSource.ts`·`sheetRow.ts` diff 0, ITAS 어디에도 구글 API 쓰기 함수 없음.
- 알림(조건 아님): 원격 시트 처리자 칸을 사람이 따로 고쳐도 CS 가 앱 값만 보여 줘 못 봄 → 보내면 덮을 수 있음(§18 위험 2).
- '후' 검사: `window.ts`·`push.ts`·`pushPlan.ts`·`feedRow.ts`·`app/itas/actions.ts`·importer 창구 길 diff — 실패면 푸시 금지.

---

## 13. 로그인 붙일 때 같이 막을 곳 · 값 규칙
- 막을 곳(늘어남): `/itas`·`/itas/[id]`·`app/itas/actions.ts`(**`saveItasTicketWork` — 이제 저장이 CS 에 씀**, `pushItasTicketNow`, `getItasTicketPush`)·`/api/itas/import`(진단이 CS 창구를 부름). 지금은 같은 사이트 확인 + 보내기 스위치·시험 모드·칸 검사·CS 쪽 비교가 막음.
- 값 규칙 그대로: 로그·응답·상태 표에 code·건수만, Supabase 오류는 code 만. 연락처·주소(앱·누적 시트 원문)는 상세만. CS 처리 값(처리내용 포함)은 상세 응답에만.

---

## 14. 켜는 순서 · 되돌릴 길 ("공개 키 읽기 멈춤")
"공개 키 읽기" = CS DB(`service_receptions`)를 공개 키로 직접 읽는 것. 누적 시트 읽기(구글시트)는 별개라 계속 돎.
| 단계 | 무엇 | CS DB 공개 키 읽기 | 되돌리기 |
|---|---|---|---|
| 0 | 사용자: Vercel 환경값 2개(§16) | 계속 | — |
| ②-a 배포 | 코드 전부(스위치 direct / ledger true / push off) + SQL A2 | 계속 | 코드 되돌리기 |
| 진단 | 팀장 diag(§5-5) — 모양·건수·열쇠 맞춤 수(`sameAsLedgerKey`)·R2 400 | 계속 | — |
| ②-b 배포 | `ITAS_FEED_SOURCE='feed'` — 사용자 승인 | **멈춤** → 사용자가 CS 에 "멈췄음(1~2주는 되돌릴 코드만 남김)" | 한 줄 'direct' 로 + 배포(창구가 만든 `cs_sheet_key` 만 있는 접수는 그대로 남음 — 누적 시트가 같은 접수를 주면 이어짐, 해 없음) |
| ②-c 배포 | `ITAS_PUSH_MODE='test'` → CS 와 시험(§15) | 멈춤 | 'off' |
| ②-d 배포 | `'on'` — 사용자 승인 | 멈춤 | 'off'(이미 보낸 값은 CS 에 남음 — CS 화면에서 사람이 고침, cell_edit 기록이 CS 에 있음) |
| ②-e 배포 | 1~2주 문제없으면 source.ts·csRow.ts·direct 분기 지움 → CS 에 "코드도 지움" | 코드 없음 | git revert(CS 가 공개 키 읽기를 거두지 않았을 때만, CS 동의) |
- **창구가 죽으면**(feed 뒤): 띠 "CS 창구" 칸만 주황 + 쉬운 이유, **누적 시트 받기는 그대로**, 받은 접수·처리 기록·저장은 그대로, 저장 뒤 보내기는 "저장은 됐어요 · CS 로 못 보냈어요 — 🔁"(+ [붙일 값]). 공개 키로 저절로 안 돌아감(M7). 오래가면 ②-e 전이면 스위치 한 줄, 뒤면 CS 와 상의.

---

## 15. CS 와 같이 하는 시험 접수 1건 (업무 시간 — 날짜는 사용자가 CS 와 정함, 원격팀에 미리 한 줄 알림)
CS 부탁 문구: **"시험 접수는 업체 이름에 '시험'을 넣어 주세요(예: OO상사 시험). ITAS 는 시험 기간에 이름에 '시험'이 든 접수만 CS 로 보냅니다."**
0. 전날까지: 환경값 2개(§16) → ②-a 배포·SQL A2·팀장 diag 통과(R1 200·칸 이름이 §4-1 과 같음·열쇠 맞춤 수·R2 빈 본문 400).
1. ②-b('feed') 배포 → 팀장이 목록 건수가 전과 비슷한지, 연결 띠 두 칸 ✓, 30분 동안 '바뀜' 수가 0 근처로 가라앉는지(두 받기가 열쇠·값을 번갈아 바꾸지 않는지) 봄. **여기까지 읽기만.**
2. CS 가 시험 IT 접수 1건(앱) — ITAS 목록에 2분 안에 뜸(원격 탭 줄은 CS 보관이 매시 17분이라 그 뒤 묶임, 누적 시트는 원격팀이 옮긴 뒤).
3. ②-c('test') 배포 → 시험 접수 열기 → **처리자만** 적고(저장하는 사람 이름 적음) [저장] → "저장됨 ✓ · CS 로 보내는 중…" → "✓ CS 앱 + 원격 시트 n행".
4. CS 담당자가 CS 앱 IT 탭 처리자·원격 시트 처리자 칸 확인 → ITAS 새로 보기 "✓ 같음".
5. 처리여부 '처리완료' + 처리내용 한 줄 → [저장] → CS 상태 '완료'·시트 처리여부(마지막에 써짐)·처리내용 확인.
6. 아무 칸도 안 바꾸고 [저장] → "CS 에 보낼 것 없음" / [CS 로 다시 보내기] → db same(멱등).
7. **빨리 두 번 저장**: 처리내용을 고쳐 저장 → 곧바로 한 번 더 고쳐 저장 → 끝에 CS 에 **두 번째 값**이 있는지.
8. **CS 에서 바뀜**: CS 담당자가 CS 앱에서 처리내용을 고침 → ITAS 에서 처리자만 바꿔 저장 → 처리자는 가고 처리내용은 "CS 에서 바뀌어 안 보냈어요" 보류로 남는지 → [그래도 보내기]는 누르지 않고 [CS 값으로 채우기] → 저장 → "✓ 같음".
9. 정리: CS 가 시험 줄(시트 줄은 사람이)·접수를 지움 → ITAS 에서 다음 받기·확인 읽기 뒤 "지움"으로 숨는지(우리 처리 기록은 남음 — 빨간 표시).
10. 사용자 승인 → ②-d('on') 배포 → deploy-check.

---

## 16. 사용자가 Vercel 에서 할 일 (값은 채팅·코드·문서에 쓰지 않음)
1. **`FIELD_ITAS_TOKEN`** — 환경 **Production 만**, **Sensitive** 켬. 값 = CS 담당자가 따로 준 토큰(앞뒤 빈칸 없이).
2. **`FIELD_ITAS_BASE_URL`** — Production. 값 = CS 가 보낸 글의 주소에서 `/functions/v1/…` **앞까지**(`https://` 로 시작해 `.supabase.co` 로 끝나는 부분). 비밀은 아니지만 저장소엔 안 적음.
3. 넣은 뒤엔 다음 배포부터 적용돼요. ②-a 배포 전에 넣으면 따로 다시 배포할 필요 없어요.
4. (토큰이 샌 것 같으면) CS 담당자에게 새 토큰 → 우리 값 바꿈 → 다시 배포. 그 사이 ITAS 띠는 "열쇠가 맞지 않아요"(아무것도 안 씀, 저장은 됨).

---

## 17. CS 에 알릴 것·2차로 부탁할 것 (사용자가 전달 — 급하지 않음)
- 알림(②-b 때): "ITAS 가 창구로 옮겨 CS DB 공개 키 읽기를 멈췄습니다. 1~2주 되돌릴 코드만 남기고 그 뒤 지웁니다. 'IT AS접수' 누적 시트(IT 쪽 구글시트)는 계속 읽습니다."
- 알림(②-d 때): "ITAS 는 처리를 저장할 때 저절로 창구로 보냅니다(CS 에서 바뀐 칸·빈칸 지우기는 안 보냄). 저장 횟수만큼 R2 가 불립니다(하루 수십 번 안쪽)."
- 부탁 1: R1 404 본문에 `reason: 'not_found' \| 'not_it'`(R2 처럼) — 지금은 글로만 구분돼 우리는 둘 다 "IT 탭에서 빠짐"으로 봄.
- 부탁 2: R2 본문 한도 8KB → 16KB — 처리내용(한글 약 1,300자 넘으면) set·before 를 같이 실어 넘침.
- 확인: 원격 시트 처리내용 칸에 전화번호가 있으면 grid 가 가려 주고 cell_edit 는 가린 꼴 새 값을 거절 — 우리는 가린 꼴 든 값은 아예 안 보냄(M27). 앱 값이 있으면 원격 시트 값이 안 보이는 것(아래 위험 2)은 CS 설계대로 둠.

---

## 18. 위험 · 알려진 한계
| 위험 | 줄이는 법 |
|---|---|
| 1. **저절로** 다른 팀 원본에 잘못 씀 | 시작하는 곳 둘·우리가 바꾼 칸만·CS 에서 바뀐 칸·지우기는 사람 단추만·기준값을 저장 때 함부로 안 옮김(M31)·시험 모드·CS 쪽 칸마다 비교·cell_edit 기록(CS) |
| 2. CS 처리 칸은 앱 값이 있으면 앱 값만 보여 줌 → 원격 시트에서 사람이 따로 고친 처리자는 우리 눈에 안 보이고, 보내면 그 시트 칸을 덮을 수 있음(cell_edit 는 expected 가 맞으면 씀) | 처리여부만 `sheet.state` 로 따로 보여 줌(M15). CS 설계(effectiveHandling) 그대로 — 알림만 |
| 3. CS 가 옛 화면에서 저장해 ITAS 값을 되돌림(CS 문서 위험 1) | 다음 받기에서 "CS 에서 바뀜"으로 보이고 다음 저장 때 저절로 덮지 않음 — 사람이 고름. R4(CS 안내 문구)는 2차 |
| 4. 목록의 원격 시트 값 1시간 늦음·처리내용 모름 | 상세·보내기는 키 조회(바로 읽음), 70분 키 우선(M13), 모름은 안 지움(M12) |
| 5. 누적 시트 열쇠와 창구 열쇠가 어긋나 같은 접수가 두 줄 | 칸 둘(M16)·같은 글자·지문(M17)·CS 잇기(M18) — 진단에서 `sameAsLedgerKey` 를 먼저 봄. 남는 두 줄은 "같은 건일 수 있어요" |
| 6. 시간 초과 뒤 들어갔는지 모름 | R2 멱등 — 🔁 안전. 다음 키 조회가 진짜 값을 보여 줌 |
| 7. after() 가 시간 한도에 걸려 중간에 죽음 | 상자 "보냈는지 모름 — 🔁"(M44), 잠금 120초 뒤 풀림 |
| 8. 빨리 여러 번 저장 | 잠금·기다림·최신 값만·같은 updated_at 은 안 보냄(M42) |
| 9. 원격 시트 1,500행 넘는 달 월초 줄·같은 순번 두 줄 | CS 가 failed 로 안 씀 → 우리 partial/못 씀 + [붙일 값] |
| 10. CS 시트 읽기 한도(키 조회마다 CS 가 원격 시트를 읽음, 60초 캐시) | 상세 5분·확인 읽기 한 차례 5개·보내기는 저장할 때만 |
| 11. 우리 구글 시트 한도(분당 60회 — IT재고·확인서 등과 같이 씀) | 누적 시트 읽기는 ①'' 그대로(5분·≤3번). 창구·보내기는 우리 구글 한도를 안 씀 |
| 12. 토큰 유출 | 서버 한 파일·Sensitive·주소 검사·redirect 금지·`.next/static` 검사. 새면 CS 가 시크릿 지움 → 503 |
| 13. 로그인 전 — 누구나 저장(= CS 쓰기) 액션을 부를 수 있음 | 같은 사이트 확인·스위치·칸 검사·CS 쪽 비교. 로그인 때 막을 곳 §13 |
| 14. 전송량(CS 와 같은 조직 한도) | 보통 2일치+안 끝난 것만, deep 하루 1번, 사람 있을 때만 — ①'' 추정과 비슷 |

---

## 19. 하지 않을 것 (범위 밖)
- itasTransfer(이관 요청) 보내기·점검표·R3·R4(③).
- 실패한 보내기의 자동 재시도, cron·받기에서 보내기.
- 추가대수·연동완료 칸(Q3 — 이번엔 안 함).
- 'IT AS접수' 누적 시트 쓰기, CS DB·원격 시트 직접 쓰기, CS service_role 키 받기.
- feed 모드에서 우리 추측 합치기(시각·자산) 새로 하기, 잘못 합친 것 되돌리기 화면.
- 창구가 죽었을 때 CS DB 공개 키 읽기로 저절로 되돌아가기.
- CS 저장소 코드 고치기(부탁 목록만), `lib/shipmentPrep.ts`·`prepLinkRules.ts`·카톡 코드.
- 로그인(막을 곳만 적어 둠).

### 작업 끝(②-d 뒤)
`lib/releases.ts` 맨 위 쉬운 말("ITAS 에 처리를 저장하면 CS 앱과 원격 시트에도 들어가요 — CS 에서 바뀐 칸은 빼고 알려 드려요") · CLAUDE.md 「ITAS」 절 고침(① 읽기만 → ② 창구: 한 길 window.ts·push.ts, 저장 뒤 after() + 사람 단추 둘, 보류 규칙·기준값 규칙(M31), 잠금(M42), 스위치 셋, 70분 키 우선, null = 모름, 시트 열쇠 칸 둘, it_itas_push, 로그인 때 막을 곳에 저장 액션, ②-e 뒤 CS DB 공개 키 읽기 없음) · 설명서 `itas`(updated) · 커밋 `투입:`.
