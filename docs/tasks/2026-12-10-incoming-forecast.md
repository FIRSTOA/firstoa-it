# 들어올 예정(회수) 기기 — IT 재고 상자 "들어오면 n" + 확인서 목록·상세의 회수 기기 구분·사양 (2026-12-10, 설계안)

설계: 기획실 도면우 · 요청: 사용자 2026-12-10 ("확인서 출고및반출준비에서 품목 사양이 안 나와. 그래야지 몇 대가 들어올지 예상하지 … '나 3대 필요한데 예약 걸린 거까지 빼면 2대밖에 없네? 더 들어올 거 없어?'")
전제: IT 재고 상자 `예약` 칸(남음 = 내부재고 − 나갈 예정 − 예약 = `free`)은 developer C 가 만드는 중 — 이 설계는 그 `free` 위에 얹음.
관련 설계: `2026-12-02-asset-history-spec-forecast.md`(C — 출고 예정 상자 Y1~Y16), `2026-12-01-withdrawal-pull-confirm.md`(P — 확인서 줄·lineKey), `2026-12-01-withdrawal-confirm-image.md`(R — 반출 끝·미회수), `2026-12-09-it-stock-export.md`(S — 영업웹 창구), `2026-12-10-delivery-mode-badges.md`(DM — 누가 가는지).
조사: 코드 읽기 + IT재고 시트 **읽기 전용(readonly scope)** 숫자 세기(아래 §5-4). DB 는 로컬 키가 없어 못 읽음.

**사용자 답(2026-12-10) — 세 질문 모두 추천안**: Q1 남음 옆 "들어오면 n"(날짜 칸 안 나눔) · Q2 추천 범위(오늘 이후 + 늦음 2주 + 다음에 회수) · Q3 영업웹 창구에도 `incoming` 같이 보냄(구분별 숫자만). → 이 설계 그대로 진행(지금 택배·위탁·예약 작업 배포 뒤).

---

## 0. 사용자에게 물을 것 (3개 — 추천안 먼저) — 답 받음(위)

**Q1. 들어올 기기를 IT 재고 상자에 어떻게 보여 줄까요?**
- **추천 — "남음 옆에 '들어오면 몇 대'"**: 품목 카드에 `📥 들어올 예정 +3 → 들어오면 8` 한 줄, 구분 줄마다 `들어옴 +2` 칸. 언제 들어오는지(날짜·"늦음"·"다음에 회수")는 그 숫자를 누르면 나오는 확인서 목록에서 봄.
  이유: 영업이 묻는 건 "더 들어올 게 있냐(몇 대냐)"이고, 철수 날짜는 자주 밀리고 "다음에 회수"는 날짜가 없어서 날짜 칸으로 나누면 숫자가 틀려 보여요. 핸드폰에서도 칸이 하나만 늘어요.
- 다른 안: 나갈 예정처럼 "오늘 · 다음 영업일 · 그 뒤"로 나눠 들어올 대수를 칸마다 보여 주기(표가 넓어지고 날짜 없는 기기는 따로 칸이 하나 더 필요).

**Q2. 어떤 기기를 "들어올 예정"에 셀까요?**
- **추천 — 아래 세 가지만 셈**
  1. 철수·교체 날짜가 오늘 이후이고 아직 반출 보고가 없는 기기
  2. 날짜가 지났는데(2주 안) 아직 안 들어온 기기 — `늦음` 표시
  3. 반출 보고에 `다음에 회수`로 남긴 기기(확인서 날짜 한 달 안) — `다음에 회수` 표시
- **안 셈(따로 "안 넣은 것"에만 보임)**: 반출 보고에 `고객 보관`·`분실`·`확인서 잘못`·`기타`로 적은 기기, **고장 교체**로 돌아오는 기기(수리대기로 들어와 바로 재고가 아님), IT재고에 없는 자산번호(위탁사 장비거나 번호 오타일 수 있음), 상대방(위탁사)이 회수하는 건.
- 다른 안: 날짜가 오늘 이후인 것(1번)만 셈 — 가장 보수적이지만 "늦어진 철수"가 빠져요.

**Q3. 영업웹(영업팀 앱)이 가져가는 IT 재고 창구에도 "들어올 예정"을 같이 내보낼까요?**
- **추천 — 같이 내보냄**: 구분별 숫자(+영업 확인서 번호·날짜)만, 업체 이름·자산번호는 안 보냄. 지금 내보내는 칸은 하나도 안 바꾸고 새 칸만 더해서 영업웹이 아무것도 안 고쳐도 안 깨져요. 영업웹 화면에 보이게 하는 건 영업 담당 몫(알려만 주면 됨).
  주의: 영업웹이 자주 부르면 우리 데이터베이스 읽는 양이 조금 늘어요(60초 재사용은 그대로).
- 다른 안: 이번엔 안 내보냄 — IT 웹앱 IT 재고 리스트에서만 봄(영업은 지금처럼 이 앱 화면을 봄).

> 단추 글자·색·칸 모양은 디자인실이 정하고 팀장이 확인. 답이 없으면 추천안으로 진행.

---

## 1. 한 줄 목표 · 쓰는 사람 · 크기

**철수·교체로 회수되어 아직 안 들어온 IT 기기(데스크탑·노트북·모니터)를 구분(세부 구분코드·모니터 인치)별로 세어 IT 재고 상자에 "들어오면 n"으로 보이고, 확인서 목록·상세에서도 회수 기기의 구분·사양을 보이게 한다.**
- IT 재고 상자: 영업·IT팀원 PC(1920·1280) 주로, 핸드폰(390)도. 확인서 목록·상세: IT팀원 PC + 창고·현장 핸드폰.
- 크기: **중간~큼**(새 파일 4개 + 고칠 파일 10여 개, 약 1,100~1,400줄). 작은 일 아님. SQL 없음 · 외부 쓰기 없음.

---

## 2. 결정 표 (IN1~IN24)

| # | 결정 | 근거 |
|---|---|---|
| **IN1** | **대상 확인서** = ① `type` 철수·교체만(이전 = 현장끼리 옮김, 판매 = 나감 → 안 셈). 줄 읽기는 **`confirmLines.parseReturnConfirmRow` 그대로**(철수 = payload.items → doc.units, 교체 = replace_info.before → doc.before) — 반출 보고와 같은 줄·같은 `lineKey` | 반출 보고 미회수와 숫자가 맞아야 |
| **IN2** | IT 줄 = `confirmCategoryOf`(데스크탑·노트북·모니터). 복합기 등은 안 셈 | W3·P3 |
| **IN3** | **안 보는 확인서**: 영업에서 지움 · ③ `취소` · 날짜가 오늘−30일보다 이전. **숫자에 안 넣고 목록만**: ③ `보류` · 날짜 없음 · 직송/상대방이 감(DM 의 `who.notOurs` — 교체 = developer A 의 `listQuery.readDeliveryHints`, **철수는 그 함수가 따로 보는 종류라 건너뜀** → `readDeliveryModes` 칸 + `salesDeliveryHints` + `whoGoes(h, '')`(철수는 출고 준비 일정과 안 이어져 저장값 없음 = 영업 제목 ★ 기본값)) · 교체 사유 `기기고장`(수리대기로 들어옴) | 보수적으로 — 약속 못 할 기기를 안 셈 |
| **IN4** | **반출 보고로 들어온 것 빼기** = 시험 아님 보고의 `confirm_ids`·`missing_units`·`report_date` **세 칸만**(units jsonb 안 읽음). 확인서가 든 **가장 늦은 보고의 안 들어옴 줄** = 아직 안 들어옴(이유 포함), 그 밖 줄 = 들어옴. 취소된 보고는 confirm_ids 가 비어 저절로 빠짐 | `pendingConfirmIds` 와 같은 근거(보낼 때 남은 줄 검사 — 모든 IT 줄은 들어옴 ∪ 이미 들어옴 ∪ 안 들어옴+이유) |
| **IN5** | **언제(when)** — 보고 없음 & 날짜 ≥ 오늘 → `dated` / 보고 없음 & 오늘−14 ≤ 날짜 < 오늘 → `late`(늦음) / 보고에 `다음에 회수` & 날짜 ≥ 오늘−30 → `nextTime`. 그 밖 이유 → 안 셈 | **Q2** |
| **IN6** | **기기 확인 = IT재고 지금 값**(IT 재고 화면이 이미 가진 assets — **시트 추가 읽기 0**): 자산번호 → 없으면 S/N 이 정확히 같은 기기가 딱 1대(`sameSerialExact`). **지금 상태가 `임대중`일 때만 셈** — 이미 들어온 기기(오버홀대기 = 상품화준비중 = 이미 내부재고)를 두 번 안 셈 | 반출 보고 없이 들어온 기기도 잡힘 |
| **IN7** | **회수 뒤 다시 나간 기기**: 비고 토막 `yy.mm.dd … 회수` 날짜 ≥ 확인서 날짜−7일 → 안 셈("회수 기록 있음") | 실측 임대중인데 회수 토막 있는 기기 13대(§5-4) |
| **IN8** | **다른 출고에 이미 배정**: 출고 예정 자료(ForecastData)의 납품·교체 칸 자산번호와 같으면 안 셈 | 출고 쪽은 "배정했는데 임대중 = 이미 빠짐"이라 안 빼므로, 들어옴만 더하면 +1 틀림 |
| **IN9** | 같은 기기가 회수 확인서 두 장 → 빠른 날짜 한 번 | Y4 와 같은 규칙 |
| **IN10** | **구분 = IT재고 값 `bucketOf(category, whatOf(asset))`** — 상자 구분 줄·재고 현황판과 같은 글자. 모니터 = 화면크기(`24인치` 꼴) | 실측 임대중 PC 구분 99.9%, 모니터 화면크기 100%(§5-4) |
| **IN11** | **구분 모름**: 자산번호·S/N 둘 다 없거나 S/N 이 여러 대에 맞음 → 그 품목 `구분 모름`(품목 카드 합계엔 넣고 구분 줄엔 안 넣음 — 출고 쪽 "구분 못 함"과 같은 자리). 모니터는 모델 글 인치(`requestCode.inchOf`) → 같은 모델 IT재고 대표 인치(`receivingDetail.buildReceivingLive().inchByModel`) 순으로 정해지면 그 인치 줄 | 출고 쪽과 같은 모양 |
| **IN12** | IT재고에 없는 자산번호 → 안 셈 + 목록("위탁사 장비·번호 오타일 수 있음"). 그 품목 탭을 못 읽었으면 "모름"(Y8 — 빈 재고를 없음으로 안 봄) | 보수적 |
| **IN13** | **표시(Q1 추천)**: 카드 둘째 줄 `📥 들어올 예정 +n → 들어오면 m`(m = `free` + n, n 엔 구분 모름 포함·"그중 구분 모름 k"), 구분 줄 `들어옴` 칸(+n, 누르면 확인서 목록 — 날짜·`늦음`·`다음에 회수` 꼬리표), 모자라는 구분 칩에 `들어오면 m`. 날짜별 칸은 안 나눔. **들어옴만 있는 구분(내부재고 0·출고 0)도 줄로 보임**(지금 "예정 없는 구분"은 `stock > 0` 만 그림 — 조건에 incoming 더할 것) | Q1 |
| **IN14** | **계산 한 곳 = 새 순수 파일 `lib/stockForecast/incoming.ts`**(줄 판정·묶기·합치기). `forecast.ts`·`buildStockForecast` 는 **안 고침** — `mergeIncoming(forecast, incoming)` 이 결과에 칸을 더함(출고 숫자 글자까지 그대로) | 출고 쪽 회귀 0, developer C 파일과 안 겹침 |
| **IN15** | **읽기 한 곳 = 새 `lib/stockForecast/incomingLoad.ts`**(server-only, 쓰기 0, 시트 0). 액션 `app/forecastActions.ts getIncomingForecastData()`(revalidatePath 없음). 상자가 **펼쳐질 때** 출고 예정과 나란히(Promise.all) 1번, sessionStorage 3분(키 `sf-forecast-v2` — 모양이 바뀜), 🔄 다시 받기 때 — 자동 새로 고침 없음 | Y14·전송량 규칙 |
| **IN16** | 들어올 예정을 못 읽어도 출고 예정은 그대로(띠 "들어올 예정을 못 읽었어요"). 반출 보고만 못 읽으면 IT재고 상태만으로 셈 + 주황 띠("미회수 이유를 못 읽어 분실·고객 보관도 섞였을 수 있어요"). 블록 C 칸 없음(42703/PGRST204 + 칸 이름)이면 보고 없음으로 봄 | 최선노력 반영 규칙 |
| **IN17** | **확인서 목록**: 철수 줄 '품목 · 사양' 칸 = `회수 데스크탑 2 · 모니터 1` + 둘째 줄 `I5고사데 1 · 24인치 1`(사양 못 읽으면 "사양 못 읽음 🔄"). 교체 줄 = 기존 교체 후 품목 아래 `회수 I5일사노 1` 한 줄. 이전·판매는 그대로 | 사용자 신고("품목 사양이 안 나와") — 지금 철수 줄은 `-` |
| **IN18** | **목록이 읽는 때**: 화면 열 때 1번(철수·교체 줄이 있을 때 — 날짜 오늘−30 이후 또는 없음, 영업에서 안 지움, 최대 200건) + **새 확인서 id 가 생겼거나 ver 가 오른 줄만** 0.45초 뒤 1번 + `🔄 회수 기기 다시 읽기`. **60초 가져오기·`useAttentivePolling`·필터 바꾸기에 안 붙임**. 서버 = ① 줄(Supabase) + IT재고 `findAssetsInSheets`(batchGet **1회**). 결과는 화면 안에서만 기억(서버 캐시 없음) | 속도 절 "시트 읽기를 목록 새로 고침에 붙이지 말 것", specView `idsToLookup` 방식 |
| **IN19** | **상세**: 철수 = `OtherItemsPanel` 아래 새 상자 `회수할 기기`, 교체 = `SwapBeforeBox` 안 한 줄. 줄마다 품목·모델·자산번호·S/N·**구분·사양**·지금 IT재고(`임대중`/`이미 재고 — 위치`)·반출(`들어옴 12/3` · `미회수: 다음에 회수` · `아직`). **상세 열 때 1번 + 🔄**, 한 건 받기 60초·탭 복귀에 안 붙임 — 영업 ver 가 올라 화면이 새로 읽을 때만 1번 더 | 상세는 사람이 연 때만 |
| **IN20** | 시트 한도(429)·끊김: **자동 재시도 없음**, "사양 못 읽음 — 🔄"(반출 사양 보기와 같은 문구). 탭 일부 실패 = 못 찾은 번호는 "못 읽음"(`specView.entriesFromResponse` 규칙 — "재고에 없음" 아님) | 반출 사양 보기와 같게 |
| **IN21** | 화면으로 보내는 칸: 확인서 id·번호·업체·날짜·종류·품목·모델·자산번호·S/N·구분·사양(PC라벨)·IT재고 상태 — **연락처·주소·임대료·비고 원문 안 보냄**(비고는 서버/화면 판정에만, IN7 결과만 보냄 — 상자는 이미 assets 를 가짐). 로그엔 code·개수만 | P4·전송량 |
| **IN22** | **영업웹 창구(Q3 예)**: `StockExportCore` 에 **새 칸 `incoming`**(기존 `forecast` 칸은 안 바꿈 → `it-stock/1` 그대로). 구분별 숫자·`salesId`·날짜·when 만(업체명·자산번호 없음). `serve.ts` Promise.all 에 `loadIncomingData()` 하나 더(60초 재사용 그대로). `build.ts` 는 칸 이름을 적어 옮김(펼치기 금지 — S 규칙) | S 절 |
| **IN23** | SQL 없음 · 쓰기 0 · 카톡·네이버·시트 쓰기 0 → **integration-rules·sql-review 안 끼움**(시트는 읽기만 — `findAssetsInSheets`). 커밋 전후 deploy-check | 검사실 기준 |
| **IN24** | 반출 보고 쪽 파일(`confirmLines`·`confirmSource`·`returnProgress`·`returnProgressSource`)은 **함수·상수 더하기만** — 기존 함수 결과 글자까지 그대로(반출 화면·배지 회귀 0) | 운영 중 기능 |

---

## 3. 작업 분해 (파일 단위 — 겹치지 않게)

**순서**: 지금 하는 일(developer A·B·C, 디자인실) 끝 → **developer 1 ∥ ui-designer** → **developer 2** → qa-checker → deploy-check(전후).
"그 뒤에" = 그 파일을 지금 다른 사람이 만지는 중 → 그 작업이 커밋된 뒤에 시작.

| 누구 | 할 일 | 파일 |
|---|---|---|
| **db-schema** | 없음(SQL 없음). 읽기 쿼리 모양만 developer 1 이 §5-2 대로 | — |
| **ui-designer** | ① 새 상자 `회수할 기기`(표시만 — props 는 `incoming.ts` 의 `ReturnDeviceView[]`, PC 표 / 핸드폰 `m-cards`: 모델 title · 구분 badge · 사양 sub · 자산번호·S/N inline · IT재고·반출 full) ② 목록 '품목 · 사양' 칸의 회수 줄 그리기(새 선택 prop `returnSummary` — 없으면 지금과 같음) ③ 상자 모양: 카드 둘째 줄·구분 줄 `들어옴` 칸·칩 `들어오면 m`·확인서 목록 꼬리표(`늦음`·`다음에 회수`) — **클래스 이름과 마크업 예시를 developer 2 에게 넘김**(StockForecastBox.tsx 는 developer 2 가 고침) ④ CSS(PC 는 핸드폰 블록 앞, 핸드폰은 블록 안) ⑤ 1920·1280·390 캡처 | 새 `components/salesConfirms/ReturnDevicesPanel.tsx` · `components/salesConfirms/SalesConfirmTable.tsx` **(그 뒤에 — 디자인실 지금 작업)** · `app/globals.css` `.sf-in-*`·`.sc-ret-*` **(그 뒤에)** |
| **developer 1** (계산·읽기) | ① 순수 `incoming.ts`: 타입 + `classifyIncomingConfirm`·`resolveReturnDevice`(자산번호/S/N → 구분·상태·IN6~IN12) + `buildIncoming` + `mergeIncoming(forecast, incoming)` + 목록 요약 `summarizeReturnDevices` ② `incomingLoad.ts`(§5-2) ③ 액션 `getIncomingForecastData` ④ 반출 쪽 더하기: 상수 `RETURN_CONFIRM_LINES_SELECT`, 읽기 `readReturnLinesByRange`·`readReturnLinesByIds`(철수·교체 따로 — 교체는 p_items 안 읽음), 순수 `latestMissingByConfirm`, 읽기 `returnStateForConfirms(ids)`(세 칸만) ⑤ `who.notOurs` 잇기(교체 = `readDeliveryHints`, 철수 = `readDeliveryModes` + `salesDeliveryHints` + `whoGoes(h,'')` — IN3) — **developer A 작업이 커밋된 뒤에**(함수는 이미 작업 트리에 있음) ⑥ 저장소 밖 Node 시험(§10 표) | 새 `lib/stockForecast/incoming.ts` · 새 `lib/stockForecast/incomingLoad.ts` · `app/forecastActions.ts` · `lib/withdrawal/confirmLines.ts` · `lib/withdrawal/confirmSource.ts` · `lib/withdrawal/returnProgress.ts` · `lib/withdrawal/returnProgressSource.ts` (전부 지금 아무도 안 만짐 — ⑤만 그 뒤에) |
| **developer 2** (화면 잇기) | ① 새 액션 `listReturnDeviceSummaries(ids)`(목록)·`getReturnDevices(id)`(상세 — `earlierReportsByConfirm` 로 줄마다 들어옴/미회수) ② 상자: 두 액션 나란히·캐시 v2·`mergeIncoming`·ui-designer 마크업대로 그리기·"안 넣은 것"에 들어올 예정 절 ③ 목록: IN18 읽는 때(새 id·ver 만, 0.45초, AbortController/순번), `returnSummary` 넘기기, 실패 띠 ④ 상세: 패널 붙이기·IN19 읽는 때 ⑤ (Q3 예) 창구 `incoming` 칸 ⑥ 설명서 두 개(`updated` 날짜) | 새 `app/confirm-form/returnDeviceActions.ts` · `components/StockForecastBox.tsx` **(그 뒤에 — developer C)** · `components/salesConfirms/SalesConfirmListPage.tsx` **(그 뒤에 — developer B)** · `components/salesConfirms/SalesConfirmDetail.tsx` **(그 뒤에 — 디자인실)** · `lib/stockExport/{types,build,serve}.ts` **(그 뒤에 — developer C, Q3 예일 때만)** · `lib/manual/docs/inventory.ts` · `lib/manual/docs/shipping.ts` |
| **qa-checker** | §10 검사 전부 | (읽기만) |
| **팀장** | 설계 승인·diff 보기, `lib/releases.ts` 맨 위, CLAUDE.md 새 절(§11 초안), 커밋 `투입:` 줄 | `lib/releases.ts` · `CLAUDE.md` |

- 외부 쓰기·SQL 없음 → integration-rules·sql-review 안 부름. `findAssetsInSheets` 는 읽기라 연동 검사 대상 아님.
- developer 1 의 `incoming.ts` 가 먼저 타입을 내야 ui-designer·developer 2 가 맞춤 → **developer 1 이 첫날 타입만 먼저 커밋**(실행 코드는 뒤).

---

## 4. 계산 규칙 (incoming.ts — 순수, 위에서부터 첫 해당)

### 4-1. 확인서마다
| 순서 | 조건 | 결과 |
|---|---|---|
| C1 | type 철수·교체 아님 / 영업에서 지움 / ③ `취소` / 날짜 < 오늘−30 | 안 봄 |
| C2 | ③ `보류` | 안 셈 · `보류` n건 |
| C3 | 날짜 없음 | 안 셈 · `날짜 없음` n건 |
| C4 | 직송 또는 `who.notOurs` | 안 셈 · `상대방(위탁사)이 회수` n건 |
| C5 | 교체이고 사유(payload `reason`·doc `reason`)에 `기기고장` | 안 셈 · `고장 교체(수리대기로 들어옴)` n대 |
| C6 | 그 밖 | 줄마다 4-2 |

### 4-2. IT 줄마다(데스크탑·노트북·모니터)
| 순서 | 조건 | 결과 |
|---|---|---|
| L1 | 확인서가 반출 보고(시험 아님)에 있고, 가장 늦은 보고의 안 들어옴 줄에 이 줄(`findLineByKey`) | 이유 `다음에 회수` → **후보 `nextTime`** / 그 밖 이유 → 안 셈 · `반출 보고: 고객 보관` 등 n대 |
| L2 | 확인서가 반출 보고에 있고 안 들어옴에 없음 | 들어옴 → 안 셈. 기기가 IT재고에서 아직 `임대중`이면 `반출 보고엔 들어옴인데 IT재고 위치가 임대중` n대(반출 보고 재고 넣기 확인 안내) |
| L3 | 보고 없음, 날짜 ≥ 오늘 | **후보 `dated`**(오늘 / 다음 영업일까지 / 그 뒤 — 목록 꼬리표에만) |
| L4 | 보고 없음, 오늘−14 ≤ 날짜 < 오늘 | **후보 `late`** |
| L5 | 보고 없음, 더 지남 | 안 봄 |

### 4-3. 후보 기기 확인(IT재고 — 화면이 가진 assets / 목록·상세는 findAssetsInSheets 결과)
| 순서 | 조건 | 결과 |
|---|---|---|
| D1 | 자산번호로 찾음(없으면 S/N 정확히 같은 기기 딱 1대) | D2 로 |
| D1' | 자산번호가 있는데 못 찾음 | 그 품목 탭 못 읽음 → `모름` / 아니면 안 셈 · `IT재고에 없음` |
| D1'' | 번호 없음(또는 S/N 여러 대) | **셈 · 구분 모름**(모니터는 IN11 인치) |
| D2 | IT재고 품목이 데스크탑·노트북·모니터 아님 | 안 셈 · `다른 품목` |
| D3 | 지금 상태 ≠ `임대중` | 안 셈 · `이미 들어옴(재고·수리 등)` |
| D4 | 비고에 `yy.mm.dd … 회수` 토막, 날짜 ≥ 확인서 날짜−7일 | 안 셈 · `회수 기록 있음(다시 나감)` |
| D5 | 출고 예정 자료의 납품·교체 칸에 같은 자산번호 | 안 셈 · `다른 출고에 이미 배정` |
| D6 | 같은 기기가 다른 회수 확인서에 이미 셈 | 안 셈 · `같은 기기가 확인서 두 장` |
| D7 | 그 밖 | **셈 · 구분 = bucketOf(IT재고 값)** |

### 4-4. 합치기(mergeIncoming)
- 구분 줄: `incoming`(그 구분 셈 합) · `afterIncoming` = `free + incoming` · `incomingRefs`(확인서 id·업체·날짜·종류·대수·when). 들어옴만 있는 구분은 stock 0 줄로 더함.
- 품목 카드: `incoming`(구분 앎 + 구분 모름) · `incomingUnknown` · `afterIncoming` = `free + incoming`.
- `incomingExcluded`: 위 "안 셈" 이유별 대수(출고 쪽 `excluded` 와 따로 — 섞지 않음).
- 못 읽은 탭 품목은 incoming 0 + `unreadable`(Y8).
- 같은 함수가 상자·영업웹 창구 둘 다(숫자가 같아야).

---

## 5. 찾은 사실 · 재사용 지점

### 5-1. 지금 화면
- **목록 철수 줄 품목·사양 = `-`**: `lib/salesConfirms/listQuery.ts buildRow` 가 따로 보는 종류면 `items = []` → `itemSummary` 빈 글 → `SalesConfirmTable` 이 `<Dash/>`. (교체 줄은 교체 **후** 품목만.)
- **상세 철수** = `SalesConfirmDetail.tsx OtherItemsPanel`(① items — normalize 가 자산번호·S/N 을 버린 영업 값) → 구분·사양 없음. **교체** = `SwapBeforeBox`(영업 before 값: 품목·제조사·모델·자산번호·S/N·하드웨어 글) → IT재고 구분 없음.
- **IT 재고 상자** `components/StockForecastBox.tsx` + `lib/stockForecast/forecast.ts buildStockForecast` = 나갈 예정만. 교체는 교체 후(after)만 셈(`load.ts linesOf` — `replace_info->after`). 화면이 IT재고 전체(`items` — 임대중 포함, 비고 history 포함)를 이미 가짐.
- developer C 진행 중: `ForecastRow/Category/Unsure` 에 `reserved`·`free`(= remaining − reserved), 창구 build·types 에도 같은 두 칸. 이 설계의 "들어오면" = `free + incoming`.

### 5-2. 재사용(파일:함수)
| 쓸 곳 | 재사용 |
|---|---|
| 줄 읽기 | `lib/withdrawal/confirmLines.ts` `parseReturnConfirmRow`·`needsDocLines`·`RETURN_CONFIRM_DOC_SELECT`·`findLineByKey`·`itLines` / `confirmSource.ts` `confirmCategoryOf`(server), `readReturnConfirmsByIds`(목록·상세 — 기간 제한 없음) |
| 반출 들어옴 | `returnProgress.ts pendingConfirmIds`(같은 근거 — 새 `latestMissingByConfirm` 은 이유까지 돌려줌), `confirmSource.ts earlierReportsByConfirm`(상세 한 건 — 줄마다 들어옴), `readStoredMissing` |
| 구분·사양 | `lib/inventory/assetWhat.ts bucketOf`·`whatOf`, `lib/withdrawal/specView.ts simpleSpecOf`·`cleanSpecIds`·`entriesFromResponse`, `lib/withdrawal/serialKey.ts sameSerialExact`, `lib/stockForecast/requestCode.ts inchOf`·`inchLabel`, `lib/receivingDetail.ts buildReceivingLive`(inchByModel)·`modelKey` |
| 시트(목록·상세만) | `lib/inventory/sheets.ts findAssetsInSheets`(listAllAssets batchGet 1회), `lib/inventory/tabRead.ts failedEveryTab`·`isQuotaFailure` — `lookupWithdrawalSpecs`(반출) 는 안 고치고 같은 방식으로 새 액션 |
| 비고 토막 | `lib/withdrawal/stockRules.ts shortYmd`(+ `reshippedAfterRecovery` 와 같은 토막 나누기 — 회수 토막 찾는 작은 함수는 incoming.ts 에 사본 + "같이 고칠 것" 주석, 또는 stockRules 에 순수 함수 하나 더함) |
| 누가 가는지 | developer A 의 `listQuery.readDeliveryModes`·`readDeliveryHints`·`salesDeliveryHints`, `deliveryMode.whoGoes`(그 뒤에 — readDeliveryHints 는 철수를 건너뜀) |
| 날짜 띠 | `lib/businessDay.ts nextBusinessDay`, `listQuery.kstTodayYmd` |

### 5-3. 읽기 모양(incomingLoad.ts — 쓰기 0, 시트 0)
1. ① `it_sales_confirms` 철수: `type=철수`, `delivery_date >= 오늘−30` → 새 상수 `RETURN_CONFIRM_LINES_SELECT` = `id,doc_no,ver,type,company,delivery_date,sales_state,p_lease,d_lease,p_reason,d_reason,p_items,r_before`(lineKey 가 쓰는 `type·p_items·r_before·p_lease·d_lease` 는 **꼭**; region·saved_at·sales_rep·requester 는 안 읽음). 교체는 같은 조건으로 **p_items 빼고**(교체 후 품목이라 안 씀). 1000줄 페이지 끝까지. `needsDocLines` 인 것만 id 로 doc 2차.
2. ③ `confirm_id,status` (200개씩).
3. 반출 보고: `.overlaps('confirm_ids', 100개씩)` · `is_test=false` · select `id,report_date,confirm_ids,missing_units` · `created_at, id` 순 · 페이지 끝까지. 블록 C 칸 없음 판정은 기존 `isMissingConfirmColumns`.
4. 누가 가는지: `readDeliveryModes(ids)`(payload 칸 몇 개) 한 번 → 교체는 `readDeliveryHints(…, pre)`(일정 제목·consign_prep), 철수는 `salesDeliveryHints` + `whoGoes(h, '')`(IN3).
→ `IncomingData` { today, nextBusinessDay, confirms[{id, docNo, company, type, date, status, salesDeleted, notOurs, direct, broken, lines[{lineKey, category, item, model, assetId, serial}], report: {reported, missing[{lineKey, reason}]}}], reportsFailed, reportsColumnsMissing }.
- **전송량 어림**: 철수·교체 30일 창 수십 건 × 1~2KB + 작은 칸들 ≈ 상자 열 때 50~150KB(3분 캐시). 지금 출고 예정 읽기와 비슷한 크기. units jsonb·payload 통째·연락처 안 읽음.
- 목록 액션: ① 은 `readReturnLinesByIds`(같은 select, ≤200건) + `findAssetsInSheets` 1회 → 확인서마다 `{ver, groups[{category, label, count}], itCount, sheet: 'ok'|'partial'|'failed'}` 만 돌려줌(자산번호 목록 안 보냄).
- 상세 액션: 한 건 + `earlierReportsByConfirm([id])` + `findAssetsInSheets` 1회 → 줄마다 `ReturnDeviceView`.

### 5-4. 실측(2026-12-10, IT재고 시트 readonly — 숫자만)
| 탭 | 전체 | 임대중 | 임대중 중 구분코드 꼴 | 사양(B) 있음 | 화면크기 | 임대중인데 비고에 회수 토막 |
|---|---|---|---|---|---|---|
| 데스크탑 | 734 | 552 | 552 | 552 | — | 7 |
| 노트북 | 437 | 384 | 383 | 383 | — | 0 |
| 모니터 | 1619 | 956 | — | 956 | 956(전부 `NN인치` 꼴, 6가지) | 6 |
→ 자산번호만 맞으면 회수 기기 구분은 거의 다 알 수 있음. 다시 나간 기기 13대가 있어 IN7 이 필요.

---

## 6. 화면 흐름

### 6-1. IT 재고 리스트 상자(PC·핸드폰 같음, 핸드폰은 줄바꿈)
1. 상자가 펼쳐 있으면 출고 예정 + 들어올 예정을 같이 읽음(3분 안이면 기억해 둔 것).
2. 품목 카드: `내부재고 12 → 출고 예정 −5 → 예약 −2 → 남음 5` 아래 `📥 들어올 예정 +3(그중 구분 모름 1) → 들어오면 8`.
3. 구분 줄: `I5고사데 · 6 · −3 · −1 · 2 · 들어옴 +2`(남음 아래 작게 `들어오면 4`). 들어옴만 있는 구분도 줄로.
4. `+2` 누르면 확인서 목록: `12/12 OO상사 철수 · 2대` / `12/08 OO상사 교체 · 1대 [늦음]` / `— OO상사 철수 · 1대 [다음에 회수]` → 누르면 확인서 상세.
5. 모자라는 구분 칩: `I5고사데 −1 · 들어오면 +1`.
6. 아래 `숫자에 안 넣은 것` 접기에 `들어올 예정에 안 넣은 것` 절(IN3·4-2·4-3 이유별 대수) + 한 줄 안내 "들어온 PC 는 오버홀대기(내부재고)로 잡히지만 바로 나갈 수 있는 상태는 아니에요".

### 6-2. 확인서 목록(`/confirm-form`)
1. 목록이 뜨면 철수·교체 줄이 있을 때 회수 기기 1번 읽음(줄 '품목 · 사양' 칸에 "회수 기기 읽는 중…").
2. 철수 줄: `회수 데스크탑 2 · 모니터 1` / `I5고사데 1 · I7고사데 1 · 24인치 1`. 교체 줄: 교체 후 품목 아래 `회수 I5일사노 1`.
3. 60초마다 받기가 돌아도 다시 안 읽음 — 새 철수·교체 확인서가 오거나 영업이 고친 줄만 그 줄만 읽음.
4. 시트를 못 읽으면 품목 수만 보이고 "사양 못 읽음 · 🔄"(띠 하나). 핸드폰 카드는 '품목' 줄 아래 sub 한 줄.

### 6-3. 확인서 상세
1. 철수: 영업 품목 상자 아래 `회수할 기기` 상자 — PC 표 / 핸드폰 카드.
2. 줄마다 `노트북 · NT000 · A0001 · S/N … · I5고사노 · I5/12/16/512/X/내장 · 지금 임대중 · 반출 아직` / `… · 이미 재고(오버홀대기) · 들어옴 12/3` / `… · 미회수: 다음에 회수`.
3. 교체: `교체 전 기기` 상자 아래 같은 한 줄.
4. `🔄 다시 읽기` — 한 건 받기 60초에는 안 붙음.

---

## 7. 위험 · 열린 질문

- **Q1~Q3**(맨 위) — 답 없으면 추천안.
- **"들어오면"을 약속으로 오해**: 들어온 PC 는 오버홀대기(상품화준비중)로 내부재고에 잡히지만 오버홀 전이라 바로 못 나감, 철수 날짜도 밀림 → 상자 안내 한 줄 + 꼬리표(`늦음`·`다음에 회수`).
- **반출 보고 뒤 영업이 줄을 더하거나 고친 확인서**: IN4 는 units 를 안 읽어(전송량) 그 줄을 "들어옴"으로 봄 → 들어올 예정이 덜 셈(보수적인 쪽). 배지(`returnProgressSource` — units 로 셈)와 그 확인서만 숫자가 다를 수 있음.
- **반출 보고 없이 들어왔는데 IT재고 위치를 안 바꾼 기기**: 2주 동안 `늦음`으로 셈 → 그 뒤 빠짐. 줄이 눈에 띄면 사람이 위치를 고침.
- **철수 ① items 품목 이름**: 목록은 ① items 를 안 쓰고 원문 줄(parseReturnConfirmRow)을 씀 — normalize 가 철수 items 의 `cat`/`item` 어느 쪽을 쓰는지 DB 로 확인 못 함(배포 diag 로 칸 이름만 확인 가능).
- **목록 열 때 시트 1회**: 목록을 여러 PC 가 자주 열면 그만큼 batchGet — 분당 60회 한도에 비해 작지만, 신고가 오면 "철수·이전·판매 항목을 누를 때만"으로 좁힐 것.
- **`who.notOurs` 를 철수에 쓰는 것**: DM 설계는 출고(납품) 기준 — 위탁 철수에서 기기가 누구 창고로 가는지는 데이터로 확인 못 함 → 보수적으로 안 셈(목록엔 보임).
- 영업웹 창구(Q3 예): 영업웹이 새 칸을 쓰기 전까진 영업 화면엔 안 보임 — 팀장이 영업 담당에게 칸 설명(§3-3 같은 표) 전달.

---

## 8. 하지 않을 것(범위 밖)

- 들어올 기기를 IT재고·반출 보고·확인서(③④)에 **쓰기**(예약·위치 미리 잡기 등) — 전부 읽기만.
- 회수 기기 입력 칸(교체 전 자산번호를 IT 가 고치기 등 — E19 그대로).
- 이전·판매 확인서, 복합기 등 IT 밖 품목.
- 들어온 뒤 오버홀 걸리는 날짜 예측, 고장 기기의 수리 완료 예측.
- 업체 이름으로 "그 기기가 지금 그 업체에 있는지" 맞춰 보기(IT재고 업체명 칸 대조) — 이름 표기 차이가 커서 이번엔 안 함.
- 홈 화면 숫자, 재고 현황판, 출고 준비 리스트.
- `lookupWithdrawalSpecs`·반출 화면·배지 계산 바꾸기.
- 서버 캐시(구글시트 읽은 결과 보관) — 창구 60초 재사용 외에는 만들지 않음.

---

## 9. 시험 표(developer 1 — 저장소 밖 Node, 가짜 자료 A0001~·OO상사)

| # | 상황 | 기대 |
|---|---|---|
| 1 | 철수 12/12, 보고 없음, A0001 임대중 I5고사데 | I5고사데 +1 dated |
| 2 | 같은데 A0001 위치 오버홀대기 | 안 셈 `이미 들어옴` |
| 3 | 철수 12/03(7일 전), 보고 없음, 임대중 | +1 late |
| 4 | 철수 11/20(20일 전), 보고 없음 | 안 봄 |
| 5 | 보고 있음, 가장 늦은 보고 안 들어옴 `다음에 회수` | +1 nextTime |
| 6 | 같은데 이유 `분실` | 안 셈 `반출 보고: 분실` |
| 7 | 보고 있음, 안 들어옴에 없음, IT재고 아직 임대중 | 안 셈 + `반출 보고엔 들어옴인데 IT재고 임대중` |
| 8 | 교체 사유 기기고장 | 안 셈 `고장 교체` |
| 9 | 임대중, 비고 `25.12.08 OO상사 회수 / 25.12.09 OO상사`, 확인서 12/10 | 안 셈 `회수 기록 있음` |
| 10 | A0001 이 납품 확인서 칸에도 배정 | 안 셈 `다른 출고에 이미 배정` |
| 11 | 자산번호 없음, S/N 이 IT재고 1대와 같음 | 그 기기 구분 |
| 12 | 번호 없음 모니터, 모델 글 `24MK000` | 24인치 줄(정해지면) / 아니면 모니터 구분 모름 |
| 13 | 자산번호 A9999 IT재고에 없음 | 안 셈 `IT재고에 없음` |
| 14 | 모니터 탭 못 읽음 | 모니터 incoming 0·unreadable |
| 15 | 같은 A0001 이 철수 두 장 | 한 번(빠른 날짜) |
| 16 | 들어올 예정 자료 없음(null) | `mergeIncoming` 결과의 출고 칸이 `buildStockForecast` 결과와 **글자까지 같음** |

---

## 10. 검사 기준(qa-checker)

- `npm run build`(타입·prebuild) 통과, `forecast.ts`·`buildStockForecast` diff 0(이 작업에서).
- 시험 표 §9 전부 + 16번(출고 숫자 그대로).
- **목록**: 60초 가져오기가 3번 도는 동안 `listReturnDeviceSummaries` 호출 0(새 확인서 없을 때), 필터·항목 바꾸기에도 0. 새 철수 확인서가 오면 그 id 만 1번.
- **상세**: 한 건 받기 60초·탭 복귀에 `getReturnDevices` 호출 0.
- 상자: 접어 두면 들어올 예정도 안 읽음, 3분 안 다시 열면 안 읽음, 🔄 때만.
- 응답·로그에 연락처·주소·임대료·비고 원문 없음(목록 액션 응답엔 자산번호 목록도 없음).
- 반출 보고 화면·확인서 목록 📥 배지·미회수 목록이 전과 같음.
- (Q3 예) 창구 응답 `schema` 그대로 `it-stock/1`, 기존 `forecast` 칸 글자까지 같음, `incoming` 에 업체명·자산번호 없음.
- 1920·1280·390 캡처(상자 카드·구분 줄·목록 철수 줄·상세 상자).

---

## 11. CLAUDE.md 에 넣을 것(초안 — 팀장)

> **들어올 예정(회수) 기기**(2026-12-10, 설계 `docs/tasks/2026-12-10-incoming-forecast.md` IN1~IN24): 계산 한 곳 `lib/stockForecast/incoming.ts`(순수 — 상자·영업웹 창구·확인서 목록·상세 공용), 읽기 `incomingLoad.ts`(쓰기 0·시트 0). 셈 = 철수·교체 IT 줄 중 반출 보고로 안 들어왔고 **IT재고 지금 상태 임대중**인 기기(회수 토막·다른 출고 배정 빼고), 구분 = IT재고 `bucketOf`. `forecast.ts` 는 안 고침(`mergeIncoming` 이 칸을 더함 — 출고 숫자 그대로).
> 반출 쪽은 `confirm_ids·missing_units·report_date` 세 칸만 읽음(units jsonb 금지). 확인서 목록의 회수 기기 사양(시트 batchGet 1회)은 **열 때·새 id·ver 오름·🔄 만 — 60초 가져오기·필터에 붙이지 말 것**, 상세도 한 건 받기 60초에 안 붙임. 로그인 붙일 때 `app/confirm-form/returnDeviceActions.ts`·`getIncomingForecastData` 같이 막을 것.
