# 입고 보고 카톡('! IT 입고') — 설계안 (2026-12-02)

요청 원문: "입고대장에서 사진 올리고 자산번호 올리면 ! IT 입고 카톡방에 들어가게 해줘"
작성: 기획실 도면우 · 상태: **사용자 답 받음(2026-12-02)** — 바로 아래 "사용자 답"·T1~T8 이 R1~R20 보다 우선.
참고(같은 방식이 이미 있음): 출고 준비 완료 보고('! IT 출고' — `app/shipment-prep/reportActions.ts`), 반출 보고('! IT 반출' — `lib/withdrawal/store.ts deliverWithdrawalKakao`, 설계 `2026-11-30-it-withdrawal-report.md` §8 A).

---

## 사용자 답 (2026-12-02 — R1~R20 보다 우선)

| Q | 답 | 반영 |
|---|---|---|
| Q1 | 입고완료 한 번에 카톡 한 번(추천안) | R1·R4·R5 그대로 |
| Q2 | 사진 있을 때만 저절로 켜짐(추천안) | R2 그대로 |
| Q3 | 봇을 `! IT 입고` 방에 "초대했어요" → 시험 모드 없이 바로 켬 | R11: `RECEIVING_KAKAO_ENABLED = true` 로 시작, 배포 전 조건(봇 초대) 충족. 첫 실제 입고완료 글을 팀장이 방에서 확인 |
| Q4 | **"누가 언제 구매요청한 거까지는 보이게 해줘"** — 매입가·링크는 빼고 **구매 요청자·요청일**은 넣음 | 아래 T1~T8. R17 이 바뀜 |

### Q4 반영 — 구매 요청자·요청일 (T1~T8)

**조사(코드로 확인)**
- 구매 요청 전용 표·칸이 **없음**(`requested_by`·`purchase_request`·"구매요청" grep 0). 구매입력 전표(`PurchaseEntryModal`)는 전표를 따로 저장하지 않고, 저장하면 품목 줄마다 `it_receiving_log` 구매입고예정 행으로 펼침. 전표의 주문요청부서·납품처·단가비교는 어디에도 저장 안 됨(카톡 양식 채우기용).
- **요청자 = `it_receiving_log.manager`**(화면 이름 "담당자"). 넣는 곳:
  - 구매입력 전표 `담당자`(매입승인·발주 양식의 "주문담당자") → manager
  - 붙여넣기 등록: 카톡 문구의 `@이름` 줄 → manager(`lib/receivingParser.ts`)
  - ＋ 입고 등록 창·사진으로 일괄 등록·일괄 수정·표 칸의 `담당자` 입력
  - (구매 아님) 예전 확인서 붙여넣기 렌탈입고 = 확인서 OCR '요청자', 반출 넘기기·수리 요청 = ''
- **요청일 칸은 없음.** 후보:
  - `created_at`(대장에 올린 때 — 늘 있음, timestamptz) ← **추천**
  - 구매입력 전표 '일자' — 칸이 아니라 `notes` 글 안("구매입력 전표 (일자: YYYY-MM-DD / 사유: …)")에만 있고, 붙여넣기·직접 등록 줄엔 없음. 기본값이 `new Date().toISOString()` 이라 한국 아침 9시 전엔 어제 날짜. `notes` 는 붙여넣기 원문(아무 글)도 들어가는 칸 → **읽지 않음**
  - `expected_date` = 입고예정일(요청일 아님) → 안 씀
- **섞임 확인**: `manager` 는 따로 있는 글 칸 — 금액(`purchase_price`)·링크(`purchase_url`)·비고(`notes`)와 칸이 다르고, 코드가 넣는 값은 모두 사람 이름. 다만 손으로 적는 칸이라 번호를 적을 수는 있음 → T4 로 거름.

| # | 결정 |
|---|---|
| **T1** | 요청자 = `manager`, 요청일 = `created_at` 의 **한국 날짜**. 다른 칸·`notes` 는 안 읽음 |
| T2 | **구매입고(구매입고예정) 줄에만** 붙임. 렌탈·수리 줄은 예전 글 그대로(그쪽 manager 는 구매 요청자가 아님) |
| T3 | 요청자가 비었고 요청일 = 보고일이면(같은 날 만들고 바로 입고완료 — 사진으로 일괄 등록 등) 그 줄은 요청 정보 없음. 요청자만 비면 `(미입력)`, 날짜는 늘 있음 |
| T4 | 요청자 글 정리(순수 함수 한 곳, `message.ts`): 줄바꿈·연속 공백 → 한 칸, **전화 모양(숫자가 하이픈·공백·점을 끼고 9자리 이상 이어진 것) 지움**, 20자에서 자름. 지우고 비면 `(미입력)` |
| **T5** | **모양 = 머리 한 줄이 기본(추천)**: 보고의 구매입고 줄들의 (요청자, 요청일) 쌍이 **하나**면 `구매요청 : 홍길동 · 11/28(금)` 한 줄(업체 줄 아래 — 1대 글도 같음). **둘 이상**이면 머리 줄 없이 구매입고 기기 줄 끝마다 `(요청 홍길동 11/28)`. 묶음 머리줄(■) 모양이면 묶음마다 같은 규칙(`■ 구매입고 · OO상사 (2대) · 요청 홍길동 11/28` 또는 줄 끝마다). 이유: 구매입력 전표 하나 = 요청자·날짜 하나라 보통 한 줄로 끝나고, 여러 요청이 섞인 날만 줄마다 |
| T6 | units 사본에 `requester`(T4 정리 뒤)·`requestDate`('YYYY-MM-DD' 한국) 두 칸 더함 — 구매입고 줄만 값, 아니면 ''. **SQL 변화 없음**(jsonb 안) |
| T7 | 공개 앨범에는 요청자 안 보임(제목·날짜·사진 그대로) |
| T8 | 글에 여전히 없음: 매입가·구매 링크·비고(notes)·주문요청부서·납품처·연락처 |

T5 글 예(요청자·요청일 하나):
```
[IT 입고 보고] 12/2(화)
구분 : 구매입고
업체 : OO상사
구매요청 : 홍길동 · 11/28(금)
기기 : 3대 (품목 / 모델명 / 시리얼 / 자산번호 → 위치)
1) 노트북 / 삼성 NT950XXX / ABC12345 / P0001 → B1
2) 모니터 / LG 24MK430H / XYZ98765 / M0002 → A1
3) 기타주변기기 / 랜선 10M ×50
작성자 : 홍길동
```
요청이 섞이면:
```
구분 : 구매입고
업체 : OO상사
기기 : 2대 (품목 / 모델명 / 시리얼 / 자산번호 → 위치)
1) 노트북 / 삼성 NT950XXX / ABC12345 / P0001 → B1 (요청 홍길동 11/28)
2) 모니터 / LG 24MK430H / XYZ98765 / M0002 → A1 (요청 김철수 12/1)
```

---

## 0. 지금 모습(조사)

| 무엇 | 지금 |
|---|---|
| 화면 | `/receiving` — `app/receiving/page.tsx`(서버: `it_receiving_log` select * 전부 + IT재고 5탭 batchGet 1회 → 위치 목록) → `components/receiving/ReceivingPage.tsx`(클라이언트) |
| **사진 올리는 곳** | 두 곳 다 **글자 읽기(OCR)만 하고 사진은 어디에도 저장하지 않음**(저장소·공개 버킷 0) |
| ① 입고완료 창 | `ReceivingCompleteModal.tsx` `📷 사진으로 스캔해서 채우기`(`handleScanFiles` — `resizeImageFile` 1600 → `scanLabelImage` → `isLikelyAssetId` → 빈 자산번호 줄을 순서대로 채움) |
| ② 사진으로 일괄 등록 | `PhotoBatchImportModal.tsx`(`scanFiles` → 줄 만들기 → `createAndCompleteReceivingBatch` = 만들고 바로 입고완료. 성공 수·실패 목록만 돌려줌, 성공한 줄 id 없음) |
| 자산번호 넣는 곳 | 입고완료 창 줄마다(직접·스캔), 일괄 등록 표, ＋입고 등록 창, 표 칸 직접 수정, 붙여넣기 |
| 입고완료 → IT재고 | 화면이 3개씩 동시에 `completeReceivingWithDetails(id, {location, assetId, serialNumber})` → 줄 update → `completeReceiving`: 필수값 확인 → `findExistingAsset`(`getAssetFromSheets`) → 있으면 `updateAsset`(위치만, before 넘김) / 없으면 `createAsset`(상품화준비중) → 줄 `입고완료`·`completed_at` → 수리 일정 완료 → `revalidatePath('/receiving')`. **줄마다 따로 성공/실패** |
| 카톡 | 이미 한 곳: 구매입력 전표 `KakaoShareModal` `🤖 "신)매입 승인방"으로 전송` → `sendPurchaseApprovalToKakaoBot` → `lib/kakaoBot.ts`(**다른 환경값 `KAKAO_BOT_SUPABASE_*`**, 시간 제한·중복 막기 없음). 이번 일은 이 길을 안 쓰고 안 바꿈 |
| 줄을 만드는 다른 곳 | 예전 확인서 붙여넣기(렌탈입고예정), 자산 수리 요청(수리입고예정), 반출 보고 "입고 대장으로 넘기기"(렌탈입고예정, `lib/withdrawal/stock.ts`) — 모두 입고대기로 들어옴. **입고완료는 이 화면에서만** |
| 방 이름 모양 | `'! IT 출고'`(lib/shipmentPrep.ts KAKAO_ROOM)·`'! IT 반출'`(lib/withdrawal/config.ts) 둘 다 `!`·보통 공백·`IT`·보통 공백·한글 2자(바이트로 확인). `'! IT 입고'`도 같은 모양으로 |

**디버깅실과 겹치는 파일**(사진 스캔 채우기 버그를 같은 시간에 고치는 중): `components/receiving/ReceivingCompleteModal.tsx`(handleScanFiles), `components/receiving/PhotoBatchImportModal.tsx`(scanFiles), 아마 `lib/ocrClient.ts`·`app/api/ocr-image/route.ts`. → 이 설계의 화면 작업은 **디버깅실 커밋이 들어간 뒤** 시작. 서버 쪽 새 파일은 먼저 해도 됨.

**이미 있던 위험(이번 범위 밖, 따로 보고)**
- page.tsx 가 IT재고 시트를 읽는데 같은 화면 액션들이 `revalidatePath('/receiving')` 를 부름 → CLAUDE.md "속도" 절에서 금지한 모양. 입고완료 20줄 = page 다시 그리기 20번 = 5탭 batchGet 20번 + 줄마다 `getAssetFromSheets`(색인이 식었으면 번호 하나에 최대 11회). 분당 60회 한도에 걸릴 수 있음.
- page.tsx 의 `select('*')` 가 페이지 나눔 없음 → 1000줄 넘으면 오래된 줄이 말없이 빠짐(지금 줄 수는 확인 못 함 — 로컬에 키 없음).

---

## 1. 한 줄 목표 · 쓰는 사람

입고완료할 때 올린 **사진·자산번호를 한 묶음으로** 카톡방 `'! IT 입고'`에 글 하나 + 사진 모아보기 주소로 알린다.
쓰는 사람: 창고 **핸드폰**(스티커 찍고 바로 입고완료)이 주, **PC**(여러 줄 골라 입고완료)도.

---

## 2. 결정(추천안) R1~R20

| # | 결정 | 이유 |
|---|---|---|
| **R1** | **입고완료 창 [확인] 한 번 = 보고 하나 = 카톡 한 번.** 그 창에서 입고완료에 **성공한 줄만** 한 글에 담음. 줄마다 따로 보내지 않음 | 카톡방 도배 방지. 줄마다 성공/실패가 갈리므로 성공한 것만 |
| R2 | 창 안 `📨 카톡 '! IT 입고'에 보고` 체크 — **사진 1장 이상이면 저절로 켜짐**, 0장이면 꺼짐(눌러서 켤 수 있음). 끄면 지금과 똑같음(보고 줄·카톡 없음) | 요청 "사진 올리고 자산번호 올리면". 소모품(랜선 등) 입고완료가 카톡을 안 채움 |
| R3 | `📷 사진으로 일괄 등록` 창에도 같은 상자. `createAndCompleteReceivingBatch` 가 성공한 줄 id(`successIds`)도 돌려줌(나머지 동작 그대로) | 사진으로 하는 두 길 모두 |
| R4 | **뒤늦게 보내기**: 선택 막대에 `📨 입고 보고 보내기` — 고른 줄 중 `입고완료`이고 아직 어느 보고에도 안 들어간 줄만. 같은 상자 + 미리보기 + [보내기] | 창이 끊기거나 체크를 끄고 처리한 경우의 길. 재고는 안 건드림 |
| R5 | 실패한 줄은 입고대기로 남음 → 고쳐서 다시 입고완료하면 그때 **새 보고**(그 줄만) | R1 그대로 |
| **R6** | **두 번 눌러도 카톡 1번**(반출과 같은 규칙): 보고 줄 INSERT → `sent_at is null` 조건부 update 로 차지(DB 가 준 문자열 기억) → outbox 1줄 → 확실한 거절(408 뺀 4xx·키 없음)만 내가 차지한 값일 때 되돌림 / 시간 초과·끊김·5xx 는 되돌리지 않고 "발송 여부 확인"(uncertain) → 사람이 방을 보고 [확인함]. 🔁 다시 보내기 = 저장된 message 그대로. 차지 뒤 sent_at 다시 안 씀 | 반출에서 검사실 통과한 방식 |
| R7 | 같은 입고 줄이 두 보고에 들어가지 않게: 보고 줄을 만들기 전 서버가 `receiving_ids && 이번 ids` 인 보고를 찾아 **겹친 줄은 빼고** 알림("2건은 이미 보고에 있어 뺐어요"). 다 빠지면 거절 | 아주 짧은 동시 클릭 틈은 남음(같은 기기가 두 글에 — 카톡 중복 아님) |
| R8 | outbox 는 **`lib/messengerOutbox.ts` `enqueueOutbox`**(server-only·8초·재시도 없음·본문 안 읽음)만. import 는 새 `lib/receivingReport/store.ts` 한 곳. `lib/kakaoBot.ts`(매입 승인방) 안 씀 | 환경값 `MESSENGER_SUPABASE_*`는 이미 Production 에 있음 |
| R9 | 반출 `deliverWithdrawalKakao` 를 **일반화하지 않음** — 같은 규칙으로 입고용 함수를 새로 씀. 반출·출고 준비 파일 diff 0(messengerOutbox.ts 는 머리 주석의 "부르는 곳" 한 줄만) | 살아 있는 반출·출고 카톡 회귀 0 |
| R10 | 방 이름 상수 하나 `RECEIVING_KAKAO_ROOM = '! IT 입고'`(`lib/receivingReport/config.ts`). 다른 방 상수와 섞지 않음 | |
| **R11** | **시험 모드 없음**(is_test 칸 없음). 대신 끄는 스위치 `RECEIVING_KAKAO_ENABLED`(처음부터 true) — false 면 체크 상자 숨김 + 서버 거절(보고 줄 안 만듦). **배포는 봇 초대 확인 뒤**(→ Q3 답: 초대함). 첫 실제 입고완료가 첫 글 — 팀장이 사용자와 방을 같이 봄 | 사용자가 반출 때 "시험모드로 하지마". 봇이 방에 없으면 outbox 는 받아도 카톡에 안 뜨는데 우리 화면은 '보냄'으로 보임 → 초대 확인이 핵심 |
| R12 | 사진 저장: 공개 버킷 `prep-photos` 의 **`receiving/<보고 id>/`**(출고 준비 `<일정 uuid>/`·반출 `withdrawal/<id>/` 와 안 겹침). 경로·이름은 서버가 정함(`<13자리 시각>-<16진 12>.jpg`), JPEG(머리 FF D8 FF)·한 장 2MB·보고당 40장 | 반출과 같은 버킷·같은 규칙 |
| R13 | **스캔한 사진이 그대로 보고 사진**(한 번 줄인 그림을 OCR·저장 둘 다 — 다시 찍지 않음) + `＋ 사진 더`(글자 안 읽고 저장만 — 상자·외관). 올리기는 고르는 즉시 3장씩 | 요청 "사진 올리고" = 스캔 사진 |
| R14 | 보고 줄이 생긴 뒤(보낸 뒤)엔 그 폴더에 올리기·지우기 거절. 창 [취소]·체크 끄고 [확인]이면 폴더 지움(최선 — 실패해도 주소를 모르면 안 보임) | 반출 W15 와 같음 |
| R15 | 보고 id: 창을 열 때 서버 액션이 uuid 를 줌(반출과 같음). 공개 앨범 **`/album?id=`** — 출고 준비 → 반출 → **입고 보고** 순서로 찾음(셋 다 uuid). 앨범에는 제목(업체·대수)·날짜·사진만 | 기존 앨범 그대로 |
| R16 | **글은 서버가 DB 값으로 만듦**(입고완료 뒤 저장된 자산번호·위치·AUTO- 번호 기준). 화면 미리보기는 같은 순수 함수에 창 값을 넣음 | 창 값과 실제 저장 값이 다를 수 있음 |
| R17 | 글에 **넣지 않음**: 매입가·구매 링크·비고(notes)·연락처. ~~담당자(manager)~~ → **Q4 답으로 바뀜: 구매입고 줄의 manager 는 "구매요청" 요청자로 넣음(T1~T5)**. 기타주변기기의 AUTO- 번호는 안 보임(모델 ×수량) | notes 에 붙여넣기 원문·확인서 사유가 들어 있음 |
| R18 | 보고 하나 최대 **50대**(넘으면 체크 상자 자리에 "50대씩 나눠 주세요"). 작성자 필수(출고 준비 담당자 명단 칩 + 직접 적기, 브라우저 기억), 특이사항 300자 선택 | 반출과 같은 한도 |
| R19 | 새 액션은 **revalidatePath 안 부름**. 보고 목록·📨 표시는 page 가 읽지 않고 화면이 열릴 때 한 번 + 보낸 뒤에만 액션으로(최근 14일, 칸 좁게 — message·units·photos 안 읽음). 자동 새로 고침 없음 | 이 page 는 시트를 읽음(위 "이미 있던 위험") + Supabase 전송량 |
| R20 | 표 없음(SQL 전) = 42P01/PGRST205 만 → 체크 상자 자리에 "SQL 먼저" 한 줄, **입고완료는 예전처럼 됨** | 기능이 입고를 막지 않게 |

### 카톡 글 모양(R16·R17 — 구매입고면 `구매요청` 줄이 더해짐: 위 T5 가 우선)

1대:
```
[IT 입고 보고] 12/2(화)
구분 : 구매입고
업체 : OO상사
구매요청 : 홍길동 · 11/28(금)   ← 구매입고만(T2·T5)
품목 : 노트북
모델명 : 삼성 NT950XXX
시리얼 : ABC12345
자산번호 : P0001
위치 : B1
작성자 : 홍길동
특이사항 : 박스 찌그러짐          ← 있을 때만

📷 사진 3장 모아보기:
https://<앱 주소>/album?id=<보고 id>   ← 사진 0장이면 이 두 줄 없음
```
여러 대(구분·업체가 하나):
```
[IT 입고 보고] 12/2(화)
구분 : 구매입고
업체 : OO상사
기기 : 3대 (품목 / 모델명 / 시리얼 / 자산번호 → 위치)
1) 노트북 / 삼성 NT950XXX / ABC12345 / P0001 → B1
2) 모니터 / LG 24MK430H / XYZ98765 / M0002 → A1
3) 기타주변기기 / 랜선 10M ×50
작성자 : 홍길동
```
구분·업체가 둘 이상이면 `구분`·`업체` 줄 대신 묶음 머리줄 `■ 구매입고 · OO상사 (2대)` / `■ 렌탈입고 · △△물산 (1대)` 아래에 번호 줄(번호는 이어서).
- 구분 이름: 구매입고예정→`구매입고`, 렌탈입고예정→`렌탈입고`, 수리입고예정→`수리입고`. 업체 = 줄의 `vendor`(구매 = 발주처, 렌탈 = 회수 업체, 수리 = 수리처). 빈 칸은 `(미입력)`, 업체가 비면 업체 줄 없음.
- 한 줄 값은 줄바꿈·연속 공백을 한 칸으로(글 모양 안 깨지게). 모델명 앞에 브랜드가 이미 있으면 겹쳐 쓰지 않음.
- 앨범 제목: 업체가 하나면 `OO상사 · 입고 보고(3대)`, 아니면 `입고 보고(4대)`.

---

## 3. 데이터 설계

### 새 표 `it_receiving_reports`(새 파일 `supabase/receiving_report_schema.sql`) — 보고 하나 = 한 줄

| 칸 | 모양 | 뜻 |
|---|---|---|
| id | uuid primary key, **기본값 없음** | 서버가 창 열 때 준 값 = 사진 폴더·앨범 키. 같은 id 두 번 INSERT = 23505 → 앱은 그 줄을 읽어 "이미 저장됨" |
| report_date | date not null default 한국 날짜 | 보고한 날 |
| receiving_ids | uuid[] not null default '{}' (1~50개 — check) | 이 보고에 든 입고 대장 줄(R7 겹침 확인·📨 표시) |
| units | jsonb not null default '[]' (array check) | 보낼 때 사본 `[{receivingId, kind, category, brand, model, assetId, serial, location, vendor, quantity, requester, requestDate}]` — requester·requestDate 는 구매입고 줄만(T6, 아니면 ''). 매입가·링크·비고 **없음**. 입고 줄을 지워도 글·앨범 유지 |
| photos | jsonb not null default '[]' (array check) | `[{path, url, at}]` — 보낼 때 서버가 폴더를 다시 읽은 목록 |
| author | text not null default '' | 작성자 |
| note | text not null default '' | 특이사항 |
| message | text not null default '' | 카톡 글 전문(서버가 만듦) |
| sent_at | timestamptz | 카톡 차지(R6) |
| kakao_error | text not null default '' | 쉬운 말 이유(키·원문 없음), 처리 중 표시 |
| kakao_tried_at | timestamptz | 마지막 시도 |
| created_at · updated_at | timestamptz not null default now() | updated_at 은 `set_updated_at()` 트리거 |

- 색인: `created_at desc`, `receiving_ids` GIN(겹침 찾기).
- 보안(우리 모델): RLS 켜고 정책 없음 + anon·authenticated 권한 회수(표). 서버(service_role)만.
- **`it_receiving_log` 는 안 바꿈**(칸 추가 없음). FK 없음(배열이라 못 걸고, 입고 줄을 지워도 보고·앨범은 남아야 함). 반출의 `receiving_links` 와 같은 "기록 쪽에 연결" 방식.
  - 칸을 `it_receiving_log.report_id` 로 붙이는 안도 봄 → 조건부 update 로 줄 단위 차지가 깔끔하지만, 그 표에 INSERT 하는 곳이 5군데라 이번엔 기존 표를 안 건드리는 쪽 추천. 데이터실이 다르게 판단하면 근거와 함께.
- 롤백 주석: drop table — 보낸 보고가 있으면 카톡의 앨범 주소가 "없는 앨범"이 됨(CSV 먼저). 사진 파일은 남음.
- 표 이름 상수 `RECEIVING_REPORTS_TABLE` → `lib/supabase/server.ts`.

### 시트
**시트 쓰기·읽기 변화 0.** 입고완료의 IT재고 쓰기(`createAsset`/`updateAsset`)는 지금 그대로, 보고는 입고완료가 끝난 **뒤** 앱 표만 읽음.

---

## 4. 화면 흐름

**PC**
1. 표에서 입고대기 줄을 체크 → 선택 막대 `입고완료 처리`(또는 줄의 `입고완료 처리` 칩).
2. 창: 위치 고르기 → `📷 사진으로 스캔해서 채우기` → 자산번호가 채워지고 **그 사진이 아래 "📨 카톡 보고" 상자에 작은 그림으로 쌓임**. 필요하면 `＋ 사진 더`.
3. 상자: `📨 카톡 '! IT 입고'에 보고` ☑(사진 있으면 켜짐) · 작성자 칩 · 특이사항 · `글 미리보기 ▾`(접힘).
4. [확인 · 재고 반영 + 카톡] → 줄마다 입고완료(지금 그대로) → 성공한 줄로 보고 하나 → 카톡.
5. 알림: 초록 "3건 입고완료 · 카톡 보냄" / 주황(저절로 안 닫힘) "입고완료는 됐어요 — 카톡은 확인이 필요해요/못 보냈어요. 위 📨 입고 보고에서 확인해 주세요".
6. 표 위 `📨 입고 보고 (최근 14일)` 접기 상자: 날짜·대수·작성자·카톡 상태 배지·[📋 글 복사][🔁 다시 보내기](실패·아직)·[확인함](확인 필요)·[앨범]. 보고에 들어간 줄은 표에 📨 표시. 선택 막대에 `📨 입고 보고 보내기`(R4).

**핸드폰(≤640px)**
1. 카드의 `입고완료 처리` → 아래 시트 창.
2. `📷 사진으로 스캔해서 채우기` = 카메라·앨범 → 같은 흐름. 사진 줄은 가로로 넘김, 그림 누르면 크게.
3. 작성자는 기억된 이름이 자동, 칩은 줄바꿈. [확인] 버튼은 시트 아래 고정. 입력칸 16px.
4. 알림 같음. `📨 입고 보고` 상자는 카드 목록(`m-cards`).
- 창의 자산번호·시리얼 3칸 가로 배치(인라인 `1fr 1fr 1fr`)는 390px 에서 좁음 → 핸드폰에선 두 줄(디자인실, 디버깅실 커밋 뒤).

---

## 5. 작업 분해(파일 단위 — 겹치지 않게)

순서: **디버깅실 커밋** → 데이터실 SQL → 방화벽(sql-review) → 사용자 SQL 실행 → 연동희(integration-rules 구현 전) → 개발 A(서버) ∥ 디자인실 → 개발 B(화면) → 이상무(qa) → 연동희(구현 후) → 안정빈(deploy-check) → **봇 초대 확인** → 배포.

| 누구 | 할 일 | 파일 |
|---|---|---|
| **db-schema** 정규화 | §3 표 SQL(여러 번 실행 안전, 데이터 바꾸는 문장 없음, 롤백 주석), 표 이름 상수 | 새 `supabase/receiving_report_schema.sql`, `lib/supabase/server.ts`(상수 한 줄) |
| **sql-review** 방화벽 | 사용자에게 건네기 전 검사 | (읽기만) |
| **integration-rules** 연동희 | 구현 전: §8 기준 확정 / 구현 후: 카톡 경로 검사(실패면 그 코드 푸시 안 함) | (읽기만) |
| **developer A** 구동민(서버) | 설정·순수 글 함수·저장소·보고 저장·카톡 차지·앨범·사진 API·액션 | 새 `lib/receivingReport/config.ts`(방 이름·스위치·한도·폴더 — 값 import 없음), 새 `lib/receivingReport/message.ts`(순수: `buildReceivingMessage`·카톡 상태·날짜 — 브라우저도 씀), 새 `lib/receivingReport/storage.ts`(server-only), 새 `lib/receivingReport/store.ts`(server-only: 겹침 확인·INSERT·`deliverReceivingKakao`·`confirmReceivingKakao`·목록 — **enqueueOutbox import 여기 한 곳**), 새 `lib/receivingReport/album.ts`(server-only), 새 `app/api/receiving/photo/route.ts`(POST·DELETE, 같은 사이트 요청만 — `lib/withdrawal/requestGuard.ts` 의 순수 함수 import 만), 새 `app/receiving/reportActions.ts`('use server': `newReceivingReportId`·`sendReceivingReport({id, receivingIds, author, note})`·`retryReceivingKakao`·`confirmReceivingKakao`·`listReceivingReports`·`getReceivingReportMessage` — revalidatePath 없음), `app/receiving/actions.ts`(`createAndCompleteReceivingBatch` 반환에 `successIds` 만 — 디버깅실 커밋 뒤), `app/album/page.tsx`(세 번째 찾기), `lib/messengerOutbox.ts`(머리 주석 "부르는 곳"만) |
| **ui-designer** 고화질 | 상자·목록 모양(PC 620px 창 / 핸드폰 아래 시트), 배지 색(반출 KakaoBox 톤과 같게), 📨 표시 | `app/globals.css` 새 `.rr-*`(PC 는 핸드폰 블록 **앞**, 핸드폰은 블록 **끝**), 새 `components/receiving/ReceivingReportBox.tsx`·`ReceivingReportsPanel.tsx`(**props 만 받는 모양 컴포넌트** — 서버 호출 없음) |
| **developer B** 구동민(화면) | 사진 올리기 훅·연결·흐름 | 새 `components/receiving/useReceivingPhotos.ts`(3장씩 올리기·지우기·취소 때 폴더 지우기), 새 `components/receiving/ReceivingReportModal.tsx`(R4 뒤늦게 보내기), `ReceivingCompleteModal.tsx`(상자 넣기 + 스캔 사진을 상자로 — **채우기 로직은 안 바꿈**, 디버깅실 커밋 뒤), `PhotoBatchImportModal.tsx`(같음), `ReceivingPage.tsx`(완료 뒤 `sendReceivingReport`, 선택 막대 단추, 목록 상자, 알림), `ReceivingTable.tsx`(📨 표시 — 칸 추가 아님) |
| 팀장(또는 developer B 끝에) | 설명서·업데이트·메모 | `lib/manual/docs/inventory.ts` RECEIVING(입고완료 창·일괄 등록 창이 **카톡에 씀**, 뒤늦게 보내기, 입고 보고 상자, `updated` 날짜), `lib/releases.ts` 맨 위, `CLAUDE.md` 새 절("입고 보고 카톡") + "로그인 붙일 때 같이 막을 곳"에 `/api/receiving/photo`·`app/receiving/reportActions.ts` |
| **qa-checker** 이상무 | tsc·build, 범위(반출·출고 준비·kakaoBot.ts diff 0, messengerOutbox 주석만), 글 함수 Node 시험(1대·여러 대·섞임·소모품·사진 0장·빈 칸·줄바꿈 값), 두 번 눌러 outbox 1번, 매입가·링크·notes 가 글·앨범·응답에 없음, 구매요청 줄 T3·T5(쌍 하나/여럿·요청자 빈 칸·같은 날 일괄 등록·렌탈/수리엔 없음)·T4(전화 모양 지움) Node 시험, 요청일이 한국 날짜(아침 9시 전 created_at), 표 없음일 때 입고완료 그대로, 기존 출고·반출 앨범 그대로, PC 1920·1280 + 핸드폰 390 | (읽기·실행만) |
| **deploy-check** 안정빈 | 배포 전후 | (읽기만) |

---

## 6. 위험 · 열린 질문

### 사용자에게 물을 것(한 번에) — **2026-12-02 답 받음, 맨 위 "사용자 답" 참고**
**Q1. 언제 보낼까요?**
추천: **입고완료 창에서 [확인]을 한 번 누를 때 카톡 한 번** — 그 창에서 처리한 기기를 한 글로 묶어서(10대를 한 번에 처리하면 글 하나). 줄마다 따로 보내면 방이 도배돼서 추천하지 않아요. 구매·렌탈·수리 입고 모두 같은 방으로 가요. 이미 입고완료한 줄도 골라서 `📨 입고 보고 보내기`로 나중에 보낼 수 있어요.

**Q2. 사진 없이 입고완료할 때도 카톡을 보낼까요?**
추천: **사진을 1장 이상 올렸을 때만 저절로 '카톡 보내기'가 켜져요.** 사진이 없으면 꺼져 있고, 필요하면 눌러서 켤 수 있어요(랜선 같은 소모품 입고가 방을 채우지 않게).

**Q3. 카톡봇이 `! IT 입고` 방에 들어가 있나요?**
방 이름은 느낌표 뒤 띄어쓰기 있는 `! IT 입고`(다른 방 `! IT 출고`·`! IT 반출`과 같은 모양)로 맞출게요. 글자가 하나라도 다르면 글이 안 가요.
추천: **봇 초대가 확인되면 시험 모드 없이 바로 켜요**(반출 때 "시험모드로 하지마" 하셨던 대로). 첫 실제 입고완료 때 방에 글이 잘 왔는지 같이 봐요.

**Q4. 글에 들어갈 내용, 이대로 괜찮을까요?**
추천: 날짜 · 구분(구매/렌탈/수리) · 업체(발주처 또는 회수 업체) · 품목 · 모델명 · 시리얼 · 자산번호 · 들어간 위치 · 작성자 · 특이사항 · 사진 모아보기 주소(§2 글 모양).
**매입가·구매 링크·담당자·비고는 넣지 않아요**(매입 승인방이 아니라 IT 방이라). 사진 모아보기 주소는 로그인 없이 열려서 업체 이름과 사진(스티커의 시리얼)이 보여요 — 반출 보고와 같아요.

### 위험(만드는 쪽이 지킬 것)
1. **디버깅실과 같은 파일**(ReceivingCompleteModal·PhotoBatchImportModal): 화면 작업은 그 커밋 뒤. 스캔으로 칸 채우는 순서·`isLikelyAssetId` 판정은 이번에 안 바꿈 — 스캔 함수 안에 "줄인 그림을 사진 상자에도 넘김" 한 줄만.
2. **봇이 방에 없으면** outbox 는 받아도 카톡에 안 뜨고 우리 화면은 '보냄' — Q3 확인 전 배포 금지.
3. **입고완료와 보고는 따로 움직임**: 완료는 됐는데 보고 단계에서 창이 끊기면 카톡 없음 → R4 로 보냄. 그때 올린 사진은 그 폴더에 남음(주소 없음, 다시 올림).
4. 동시 클릭 틈(R7) — 같은 줄이 두 보고에 들어갈 수 있는 아주 짧은 틈. 카톡 자체는 보고마다 1번.
5. 반출 보고의 "입고 대장으로 넘기기" 줄을 입고완료하면 `'! IT 반출'`(회수)에 이어 `'! IT 입고'`(입고)에도 같은 기기가 한 번 더 나옴 — 단계가 달라 정상으로 봄.
6. 이 page 의 시트 읽기 + revalidatePath(§0 이미 있던 위험) — 새 액션이 더 키우지 않게 R19. 고치는 건 따로(실재고 조사처럼 위치 목록을 필요할 때만 읽기).
7. 공개 버킷 — 사진은 주소를 아는 사람에게 보임(출고·반출과 같음). 앨범은 이미 검색 제외(noindex).
8. 사진 40장 넘게 스캔(모니터 60대 일괄 등록 등) — 41장부터는 사진 상자에 안 들어감(스캔·채우기는 계속), 50대 넘으면 카톡 체크 막힘(R18).

---

## 7. 하지 않을 것(범위 밖)

- 입고 줄마다 자동 카톡, 입고대기 **등록**할 때 카톡(완료 때만).
- 카톡에 그림 직접 붙이기(봇은 글만 — 앨범 주소로).
- 매입 승인방(`lib/kakaoBot.ts`·KakaoShareModal) 경로 변경·합치기.
- 반출·출고 준비 카톡 함수 일반화·합치기(나중에 따로).
- 보낸 보고 고치기·지우기·`[수정]` 다시 보내기, 사진 원본 크기 보관.
- 홈 카드에 "입고 보고 카톡 확인 필요 n"(필요하면 2단계).
- 입고 page 의 시트 읽기 구조·1000줄 페이지 읽기 고치기(이미 있던 위험 — 따로 보고).
- OCR 하루 한도·글자 읽기 규칙 변경(디버깅실 범위).
- 로그인.

---

## 8. 연동 기준(integration-rules 구현 전·후 — 반출 §8 A 와 같은 틀)

A 카톡
- 방 이름 상수 하나 `'! IT 입고'`(사용자 Q3 확인 글자 그대로). 다른 방 상수 재사용·섞기 없음.
- 보고당 outbox INSERT 최대 1번 — `sent_at is null` 조건부 차지 뒤에만. 반복문 안 INSERT 없음(여러 줄 = 글 하나).
- 실패 처리: 확실한 거절만 + 내가 차지한 sent_at 일 때만 되돌림. 시간 초과·끊김·5xx = uncertain(되돌리지 않음). [확인함]은 outbox 안 부름.
- 🔁 다시 보내기 = 저장된 message 그대로(다시 만들지 않음), 이미 보낸 보고는 'already'.
- 스위치 false 면 outbox 안 부르고 보고 줄도 안 만듦.
- 키는 환경값 `MESSENGER_SUPABASE_ANON_KEY`. 로그·오류 문구·응답에 키·outbox 응답 본문·Supabase `details` 없음(code 만).
- `enqueueOutbox` import 는 `lib/receivingReport/store.ts` 한 곳. 반출 `store.ts`·출고 `reportActions.ts`·`lib/kakaoBot.ts` diff 0.
- 글·앨범·액션 응답에 매입가·구매 링크·notes·연락처 없음. manager 는 **구매입고 줄의 글에만**, T4 정리(전화 모양 지움·20자) 뒤에만. 앨범엔 없음.

B 시트·네이버: 이번 일은 **쓰지 않음**(diff 0 확인만 — `completeReceiving`·`createAsset`·`updateAsset` 안 바뀜).
