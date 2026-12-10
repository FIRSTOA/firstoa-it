# 영업웹에서 IT 기기 예약 걸기·풀기 — 쓰기 창구 `POST /api/export/it-stock/reserve` (2026-12-10, 설계안)

설계: 기획실 도면우 · 요청: 영업웹 쪽 요청 글(사용자가 붙여 넣음, 2026-12-10 — "영업웹 IT 재고 화면에서 기기를 골라 예약 걸기/풀기 → IT 재고 리스트 예약(reserved·reservedBy)에 바로")
관련 설계: `2026-12-09-it-stock-export.md`(S1~S11 — 읽기 창구, 이 설계는 그 짝), `2026-11-27-pc-spec-edit.md`(IT재고 시트 쓰기 규칙 A~E·G1~G16), `2026-12-10-incoming-forecast.md`(예약 `free`).
조사: 코드 읽기만(시트·DB·창구 호출 0). 시트 실측은 integration-rules '전' 검사 때 **읽기 전용**으로(§9-2).
**이건 IT재고 시트(다른 팀과 같이 쓰는 원본)에 쓰는 기능** → integration-rules 구현 전·후 검사, 새 SQL → sql-review.
상태: **사용자 답 받음(2026-12-10)** — **Q1 = "요청대로 전부 풀기"(추천안 아님 — 영업웹이 IT 가 건 예약도 풀 수 있음, 기록은 남김, 풀기엔 expectBy 필수 그대로)** · Q2 = 상품화완료 + 상품화준비중(추천) · Q3 = 예약일·출처 둘 다 보냄(추천) · Q4 = 기한 없음(추천). → 구현 진행. 아래 결정 표에서 Q1 관련 줄은 이 답이 우선.

---

## 0. 사용자에게 물을 것 (4개 — 추천안 먼저)

**Q1. 영업웹에서 IT가 건 예약도 풀 수 있게 할까요?** (영업 요청 1번은 "전부 풀 수 있게")
- **추천 — "영업웹으로 건 예약"과 "내 이름으로 걸린 예약"만 풀 수 있게.** 다른 사람 이름으로 IT 화면·시트에서 건 예약은 영업웹이 "IT가 건 예약이에요 — IT에 말해 주세요"로 막혀요.
  이유: IT가 출고 준비하려고 잡아 둔 기기가 확인 없이 풀리면, 같은 기기를 두 군데 약속하게 돼요. 지금까지 IT 화면에서 영업 사원 이름으로 대신 걸어 준 예약은 그 사람이 영업웹에서 직접 풀 수 있어요.
- 다른 안 ①: 요청대로 전부 풀기(누가 풀었는지는 기록에 남음). ②: 영업웹으로 건 것만 풀기(가장 엄격 — 예전 예약은 영업웹에서 못 풂).
- ※ 영업웹이 보내는 "이름"은 우리가 진짜인지 확인할 수 없어요(영업웹 로그인을 믿음). 그래서 이 규칙은 "실수 막기"이지 "속임 막기"는 아니에요.

**Q2. 어떤 상태의 기기를 영업웹에서 예약할 수 있게 할까요?**
- **추천 — 내부재고 전부(상품화완료 + 상품화준비중).** 영업웹 목록에 보이는 기기가 바로 이 둘이라, 보이는데 예약이 안 되면 헷갈려요. 준비중 기기를 예약하면 IT가 그 기기 오버홀을 먼저 하면 돼요.
- 다른 안: 상품화완료만(손볼 게 남은 기기는 영업이 못 잡음).
- 어느 쪽이든 임대중·수리중·판매·폐기·미정·기타는 예약 안 됨. **이미 다른 영업 확인서 출고에 배정된 기기도 안 됨**(같은 확인서면 됨).

**Q3. 영업웹에 "예약한 날짜"와 "어디서 걸었는지(영업웹/IT)"를 같이 보낼까요?** (어제는 예약일을 안 보내기로 했었어요)
- **추천 — 예, 같이 보냄.** 이름은 이미 보내고 있고, 날짜·출처에는 거래처 같은 정보가 없어요. 영업이 "오래 묵은 예약"을 알아보고 정리할 수 있어요. 지금 칸은 하나도 안 바뀌고 새 칸만 더해져서 영업웹이 안 고쳐도 안 깨져요.
- 다른 안: 안 보냄(영업웹은 "예약됨 + 이름"만).

**Q4. 예약에 기한(며칠 지나면 저절로 풀림)을 둘까요?**
- **추천 — 지금처럼 기한 없음.** 날짜만 보여 주고 오래된 예약은 사람이 정리해요. 저절로 풀리게 하려면 앱이 사람 없이 혼자 IT재고 시트에 써야 하는데, 시트는 다른 팀과 같이 쓰는 원본이라 위험하고, 매일 도는 장치(Vercel 무료판은 하루 1번)도 새로 필요해요.
- 다른 안: n일(예 14일) 지나면 저절로 풀기 — 2단계로 따로 설계.

> 답이 다르면 바뀌는 곳: Q1 → RS8·§7 답장 2-4, Q2 → RS4, Q3 → RS17·§3-4·답장 3, Q4 → RS21. 나머지는 그대로.

### 팀장 확인 지점 (사용자에게 안 물음)
- **IT 화면 예약도 같은 길로 바꿈(RS18)** — IT 동작이 조금 바뀜: 이미 다른 이름으로 예약된 기기를 덮어쓰지 않고 거절, 취소는 화면에서 본 이름 그대로일 때만, 예약일이 한국 날짜, 일괄 예약은 서버 한 번(20개까지). 지금 IT 코드의 숨은 위험(§1-2 ①·④)을 같이 고치는 것이라 추천.
- **확인서에 배정된 기기 막기(RS5)** — 영업 요청엔 없지만 같은 기기 이중 약속을 막는 장치. 빼려면 apply.ts 한 곳.
- **`not_reserved` 대신 "성공, 바뀐 것 없음"(RS6)** — 영업 요청의 실패 코드를 하나 뺌(같은 요청 다시 보내기를 안전하게). 답장에 이유를 적음.
- 창구 주소를 요청대로 `/api/export/` 아래에 둠 — 로그인을 붙일 때 `/api/export/*` 예외 하나로 같이 빠지게(이름은 "export"지만 쓰기 창구).

---

## 1. 조사 결과 — 코드로 확인한 것

### 1-1 지금 IT 앱의 예약
| 무엇 | 어디 | 사실 |
|---|---|---|
| 화면 | `components/InventoryPage.tsx` `handleReserve`(이름 prompt) · `handleCancelReservation`(confirm) · `handleBulkReserve`(선택 중 미예약만, **건마다 서버 액션 한 번씩**) | 버튼은 `InventoryTable.tsx` 예약 칸(예약 / 이름(날짜) + 취소), `AssetDetailModal.tsx` 칩. **상태와 상관없이 모든 줄에 예약 버튼**(임대중도 됨) |
| 서버 액션 | `app/actions.ts` `reserveAsset(assetId, category, name)` · `cancelReservation(assetId, category)` | 시트 모드만. 끝에 `revalidatePath('/')` → IT 재고 리스트 page 가 **5탭을 다시 읽음** |
| 시트 쓰기 | `lib/inventory/sheets.ts` `reserveAssetInSheet` · `cancelReservationInSheet` → `writeReservationCells` | `findAssetAnywhere`(10분 기억한 줄 번호) → **다시 읽지 않고** `values.batchUpdate` **USER_ENTERED** 로 예약자·예약일 두 칸. 예약일 = `new Date().toISOString().slice(0,10)` |
| 칸 | 머리줄 이름 `예약자`·`예약일`(`findIncludes`) — 노트북·데스크탑은 **AA·AB**(28칸 A~AB, 11-27 실측 "값 칸, 예약 함수만") | 모니터·빔·기타 탭에 두 칸이 있는지·위치는 **미실측**(없으면 지금도 "헤더를 찾지 못했어요" 오류) |
| 막는 장치 | `forbiddenCols` 가 예약 두 칸을 넣어 `writeCells`(일반 수정)로는 못 씀 · `formulaFill` 이 예약 칸을 값 칸으로 보고 수식 안 붙임 | 예약 칸은 전용 함수만 쓰는 구조 — 그대로 유지 |
| 읽기 | `mapRowToAsset` → `Asset.reservedBy`·`reservedAt`(보이는 글자 그대로) | 출고 예정 상자 `buildStockForecast` 가 내부재고 중 예약자 있는 기기를 `reserved` 로 셈(확인서 배정과 겹치면 한 번) |
| 자산 이력 | `logAssetMovement` 부르지 않음 | **예약·취소는 이력에 안 남음** |
| 누가 걸었나 | 시트엔 예약자·예약일 두 칸뿐, Supabase 에 예약 표 없음 | 영업/IT 를 구분할 자리 **없음** |
| 출고·회수 | 출고 준비 재고 반영(위치 → 임대중)·반출 회수 입고는 위치·비고만 씀 | **예약 칸을 안 지움** → 예약된 채 나간 기기가 돌아오면 옛 예약자가 남아 있을 수 있음(범위 밖, R9) |

### 1-2 지금 코드의 숨은 위험 (이번에 같이 고치는 것 ①~⑤)
1. **남의 줄에 이름이 써질 수 있음** — 예약·취소가 10분 기억한 줄 번호를 다시 확인하지 않고 씀. 그 사이 누가 시트에서 줄을 넣거나 지우면(다른 인스턴스·사람) 다른 기기 줄에 예약자가 들어감. 일반 수정은 11-30 부터 `readVerifiedRow` 로 막는데 예약만 빠져 있음.
2. **예약일이 하루 전으로 찍힘** — `toISOString()` 은 세계 표준시 날짜라 한국 오전 9시 전 예약은 어제 날짜.
3. **이력 없음** — 누가 언제 걸고 풀었는지 남지 않음.
4. **낡은 화면이 남의 예약을 덮어씀** — 서버가 지금 예약자를 안 보고 씀(화면엔 미예약으로 보였던 기기를 그 사이 다른 사람이 예약했어도 덮음).
5. **일괄 예약이 건마다 5탭을 다시 읽음** — 건마다 서버 액션 + `revalidatePath('/')` → 20건이면 시트 읽기 20회(분당 60회 한도를 앱 전체가 같이 씀).
6. (영업웹 창구가 생기면 커지는 것) 예약자를 **USER_ENTERED** 로 씀 → `=` 로 시작하는 이름은 시트에서 **수식으로 실행**됨, `12/15`·`TRUE` 같은 글은 날짜·참거짓으로 바뀜. 지금은 IT 직원만 써서 작았던 위험 → 예약자는 RAW 로(RS10).

### 1-3 읽기 창구(어제 만든 것)
- `app/api/export/it-stock/route.ts`(GET) · `lib/stockExport/serve.ts`(키·60초 재사용·**이 라우트만 import**) · `build.ts`(순수, 칸 이름 적어 옮겨 담기) · `types.ts`.
- `devices[]` = 내부재고만, `reserved`·`reservedBy`(50자) 보냄, **예약일 안 보냄**(§3-3). 칸을 더하면 `it-stock/1` 그대로.
- 60초 재사용 = `serve.ts` 모듈 변수 `last`·`inflight` → **Vercel 인스턴스마다 따로**. 쓰기 라우트는 다른 함수(인스턴스)에서 돌 수 있어 "비우기"가 읽기 쪽 메모리에 **안 닿음** → RS16 에서 다른 방법.

### 1-4 다른 진행 중 작업과 겹침
- ITAS(지금 작업 트리에 고친 파일들): `lib/supabase/server.ts` 에 상수 1줄(`ITAS_PUSH_TABLE`)을 더하는 중 → 우리 상수 2줄은 **ITAS 커밋 뒤에** 붙임.
- 오버홀 사양(`2026-12-10-spec-paste-overhaul.md`): `app/actions.ts` 에서 `specChangeMemo` import 로 바꾸는 2줄 → 우리 `app/actions.ts` 고침(옛 예약 액션 지우기)은 **오버홀 커밋 뒤에**. 오버홀은 `sheets.ts` 를 안 고침(우리만 고침) — 겹침 없음.
- `lib/itas/*`·`lib/overhaulSpec/*`·`app/overhaul/*`·`app/itas/*` 는 이 설계에서 안 건드림.

---

## 2. 한 줄 목표 · 쓰는 사람 · 크기

- **목표**: 영업웹 서버가 쓰기 키를 들고 기기 한 대의 예약을 걸거나 풀면, 우리가 IT재고 시트의 예약자·예약일 두 칸에 안전하게 쓰고(줄 확인·동시 쓰기 막기·기록) 바뀐 기기 한 줄을 돌려준다. IT 화면 예약도 같은 길로 바꿔 둘이 부딪히지 않게 한다.
- **쓰는 사람**: 영업웹 **서버**(화면은 영업웹 몫 — 영업 사원 PC·핸드폰). IT 쪽은 IT 재고 리스트(PC 주로, 핸드폰도) — 화면 모양 변화 없음, 알림 문구만.
- **크기: 중간~큼** — 새 파일 8개(SQL 포함) + 고칠 파일 9개 + 문서 3개, 약 900~1,200줄. 작은 일 아님.

## 3. 재사용·확장 지점 (파일:함수)

| 무엇 | 어디 | 어떻게 |
|---|---|---|
| 줄 다시 읽기·자산번호 확인 | `lib/inventory/sheets.ts` `readVerifiedRow`(→ `readRowSnapshot`, 머리줄+그 줄 1회, 수식 여부 포함) | 그대로 씀(예약 길이 처음으로 씀) |
| 줄 번호 색인 | `getCache`·`rowOf` | 그대로(차가우면 탭당 읽기 2) |
| 줄 → 자산 | `mapRowToAsset`(비공개) | snapshot 칸 글자로 부르는 작은 export 함수 하나 더함(상태·구분·사양을 같은 규칙으로) |
| 거절 오류 | `SheetWriteRefused`(kind: not_found·row_moved·formula·conflict…)·`isSheetWriteRefused` | 그대로 |
| 시트 실패 이유 | `lib/syncFailure.ts` `sheetFailReason` | IT 화면 문구에 그대로 |
| 기기 한 줄 모양 | `lib/stockExport/build.ts` `deviceOf`(비공개) | export 만 해서 쓰기 응답 `device` 에 그대로(읽기 창구와 글자까지 같은 모양) |
| 키 비교 | `serve.ts` `keyMatches`(sha256 + timingSafeEqual) | `lib/stockExport/keyCheck.ts` 로 옮겨 두 라우트가 같이 씀(serve.ts 는 import 로) |
| 확인서 배정 | `lib/stockForecast/load.ts` `loadStockForecastData` · `forecast.ts` `classifyConfirm`(export 됨) | **forecast.ts 안 고침** — 새 순수 파일이 classifyConfirm 으로 "아직 안 나간 확인서의 배정 자산번호" 지도만 만듦 |
| 자산 이력 | `lib/inventory/movements.ts` `logAssetMovement({memo, actor, what})` | 바뀐 때만 한 줄(위치 칸 null — 나간 기기 집계에 안 섞임) |
| 한국 날짜 | `lib/contracts/renewal.ts` `kstTodayYmd` | 그대로 import |
| 표 없음 판정 | 42P01/PGRST205 (다른 대장과 같은 규칙) | 그대로 |

---

## 4. 결정 표 (RS1~RS22)

| # | 결정 | 이유 |
|---|---|---|
| RS1 | 주소 **`POST /api/export/it-stock/reserve`**, JSON 본문, 헤더 **`x-export-key`** = 우리 환경값 **`IT_STOCK_RESERVE_KEY`**(Production 만·Sensitive·**32자 이상**). **`IT_STOCK_EXPORT_KEY`·`SALES_EXPORT_KEY` 와 같은 값이면 창구가 안 켜짐**(503). 읽기 키로 쓰기 못 함·쓰기 키로 읽기 못 함. 모든 응답 `Cache-Control: no-store`, **CORS 헤더 없음**, POST 말고는 405 | 요청 모양 그대로 + 키를 1:1 로 따로(한쪽이 새도 다른 쪽 안전) |
| RS2 | 본문(4KB 이하): `assetId`(1~30자) · **`category`(필수 — 5품목 이름 중 하나, 읽기 창구 `devices[].category` 그대로)** · `action`(`reserve`·`release`) · `by`(1~20자) · `expectBy`(풀 때 **필수** — 영업 화면에 보였던 예약자 이름) · `note`(0~100자) · `salesId`(0~64자, 영문·숫자·`_`·`-`) · `requestId`(0~64자, 추적용). `by`·`expectBy` 는 앞뒤 공백 자르고 공백 하나로, 제어 문자 금지, **첫 글자가 `= + - @ '` 면 거절**. 모르는 칸은 무시 | `category` 를 받으면 탭 하나만 찾음(안 받으면 5탭을 뒤져 읽기 최대 10회). `expectBy` 는 RS6 |
| RS3 | **한 요청 = 기기 한 대.** 여러 대는 영업웹이 한 대씩 **차례로**(동시에 여러 개 보내지 않기) | 시트 읽기 예산·잠금이 단순. 묶음 요청은 필요해지면 2단계 |
| RS4 | 예약할 수 있는 상태 = **상품화완료·상품화준비중**(Q2 추천). 상태는 **쓰기 직전 다시 읽은 그 줄**로 `parseLocationStatus_` 가 매긴 값(화면 값 안 믿음). 그 밖 → `not_available`(`reason:'status'`, `status` 같이). **풀기는 상태 상관없음**(나간 뒤 남은 예약 정리 가능) | 읽기 창구 목록과 같은 기준 |
| RS5 | **아직 안 나간 영업 확인서에 IT가 배정한 기기**(④ 기기 칸 자산번호, 확인서 상태 = 출고 예정에 셈·납품일 지남 14일 안·납품일 없음·보류·지웠는데 준비 중)는 영업웹 예약 거절 → `not_available`(`reason:'assigned'`, `assignedSalesId`). **요청 `salesId` 가 그 확인서면 허용.** 확인서를 못 읽으면 막지 않고 `warnings:['assignment_unknown']`. IT 화면 예약엔 이 검사 없음 | 영업웹 목록엔 배정 여부가 안 보여 같은 기기를 두 군데 약속할 수 있음(출고 예정 숫자는 이미 맞게 셈 — 기기 한 대 단위의 구멍) |
| RS6 | **같은 요청을 다시 보내도 안전**(상태 기준): 걸기 — 이미 **같은 사람**(RS7) 이름이면 `ok`·`changed:false`. 풀기 — 이미 비었으면 `ok`·`changed:false`(요청의 `not_reserved` 대신). 풀기는 **지금 예약자 = `expectBy`(RS7 같은 사람) 일 때만** — 아니면 `cannot_release`(`reason:'changed'`, 지금 `reservedBy`) | 시간 초과 뒤 다시 보낸 "풀기"가 그 사이 **다른 사람이 새로 건 예약**을 푸는 사고를 막음. `not_reserved` 를 실패로 주면 다시 보내기가 늘 실패처럼 보임 |
| RS7 | **같은 사람 판단**: 이름 열쇠 = NFC → 공백 모두 제거 → 소문자. 같으면 같은 사람. IT 예약 글이 `홍길동(OO상사)`·`홍길동/12월` 꼴일 수 있어 **예약자 글을 괄호·빗금·쉼표·가운뎃점·공백·하이픈으로 나눈 조각 중 하나**가 같아도 같은 사람(2글자 이상일 때만) | IT 직원이 이름 뒤에 메모를 붙여 쓰는 경우를 살림. 한 글자 성만 같은 경우는 안 맞음 |
| RS8 | **영업웹 풀기 권한(Q1 추천)**: ① 우리 표식(RS11 marks)이 "영업웹이 건 예약"이고 그 이름이 지금 예약자와 같음 → 풀기 됨(영업웹 안 누가 풀지는 영업웹이 정함) ② 그 밖(IT 화면·시트·예전 예약)은 **`by` 가 지금 예약자와 같은 사람(RS7)일 때만** ③ 아니면 `cannot_release`(`reason:'it_reservation'`). 다른 안이면 상수 하나(`SALES_CAN_RELEASE`: 'all'·'own'·'sales_only') | 위 Q1 |
| RS9 | **동시성 — 같은 기기 쓰기는 한 번에 하나**: 쓰기 전 Supabase `it_stock_reserve_log` 에 그 자산번호 `pending` 줄을 넣음(**자산번호마다 pending 한 줄만** — 부분 고유 색인). 이미 있으면(23505) 1.5초 쉬고 한 번 더 → 그래도 있으면 `busy`(409, `Retry-After: 2`). 90초 넘은 pending 은 넣기 전에 `abandoned` 로 버림(함수가 죽어도 기기가 영영 안 잠기게). **영업웹과 IT 화면이 같은 길** → 먼저 잡은 쪽이 이기고, 나중 쪽은 그 결과(이미 예약됨)를 다시 읽어 판단 | 구글시트엔 "이 값일 때만 쓰기"가 없어 두 쪽이 거의 동시에 빈 칸을 보고 둘 다 "성공"이 될 수 있음(뒤에 쓴 이름만 남음). **시트를 손으로 고치는 사람은 못 막음**(남은 위험 R2) |
| RS10 | **시트 쓰기**: 줄 찾기(색인) → `readVerifiedRow`(머리줄+그 줄 읽기 1, 자산번호 확인 — 다르면 색인 새로 1번, 그래도 다르면 `busy`) → 예약자·예약일 칸이 머리줄에 없으면 거절, **둘 중 하나라도 수식이면 거절** → 판단(RS4~RS8, 순수 함수) → 쓰기. **걸기** = ① 예약일(USER_ENTERED, 우리가 만든 한국 날짜 `YYYY-MM-DD` 글자만) → ② 예약자(**RAW**). **풀기** = ① 예약자 `''`(RAW) → ② 예약일 `''`. **읽기~쓰기 사이에 다른 await 없음**(확인서 배정 읽기는 줄 읽기 **전에**). 두 칸 말고는 어떤 칸도 안 씀(쓰기 직전 칸 위치 = 머리줄 `예약자`·`예약일` 인지 한 번 더 확인) | 예약일은 지금처럼 날짜 값이어야 해서(11-27 결정 "RAW 대상 아님") USER_ENTERED, 예약자는 수식·날짜로 바뀌면 안 돼서 RAW. 순서 덕분에 **중간에 끊겨도 해가 없음**(걸기: 날짜만 들어가고 이름 없음 = 예약 아님 / 풀기: 이름만 지워짐 = 예약 아님) |
| RS11 | **기록**: ① `it_stock_reserve_log` — 키 통과한 모든 시도(성공·거절·실패) 한 줄: 출처(sales/it)·걸기/풀기·자산번호·품목·이름·expectBy·메모·salesId·requestId·**쓰기 전 예약자·예약일**·바뀜 여부·결과 코드·시각. ② `it_stock_reserve_marks` — 지금 걸린 예약 중 **앱이 건 것의 표식**(자산번호마다 한 줄: 출처·이름·날짜·메모·salesId) — 걸면 upsert, 풀면 delete. ③ **바뀐 때만** 자산 이력(`logAssetMovement`) 한 줄: memo `예약 · 홍길동 · 영업웹 · 메모: …`(메모 40자) / `예약 풂 · 홍길동(풂: 김철수) · 영업웹`, actor = by, what = 방금 읽은 줄에서(시트 추가 읽기 0) | 누가 걸었나를 시트 칸에 넣으면(새 칸·이름 꼴) 다른 팀 원본 모양이 바뀌거나 이름 글자가 더러워짐 → **우리 표가 맞음**(아래 §5-1). 자산 이력엔 IT가 `/asset-history` 에서 바로 봄(메모 포함) |
| RS12 | **`by` 는 영업웹이 주장하는 값** — 우리는 확인 못 함. 기록엔 "영업웹이 보낸 이름"으로만 남기고 출처는 늘 `sales`. 영업웹에 "로그인한 사람 이름을 넣고, 대신 거는 거면 메모에" 부탁 | 신뢰 경계 = 쓰기 키를 가진 영업웹 서버 |
| RS13 | **폭주 막기**: 영업웹 출처 시도가 **최근 60초에 10번 이상**이면 `rate_limited`(429, `Retry-After: 60`) — log 표 개수로 세서 **인스턴스와 상관없이** 공통. 구글 429·연결 실패 → `sheet_unavailable`(503, `Retry-After: 60`), **우리가 다시 시도하지 않음**. 401 은 표·시트를 안 건드림 | 한 번 쓰기 = 읽기 1(색인 차가우면 3) + 쓰기 2. 분당 10번이면 읽기 최대 ~14회(한도 60을 앱 전체가 같이 씀) |
| RS14 | 응답 `schema: 'it-reserve/1'`. 성공 200 `{ ok, schema, action, changed, device, warnings }` — `device` = 읽기 창구 `devices[]` 한 줄과 **같은 함수**(`deviceOf`)로 만든 모양, 내부재고가 아니면 `null`. 실패 `{ ok:false, schema, code, message, reason?, reservedBy?, reservedVia?, status?, assignedSalesId?, retryAfterSec? }`(§6-3 표) | 영업웹이 다시 안 읽고 화면을 고칠 수 있게 |
| RS15 | **결과를 모를 때**(구글 쓰기가 시간 초과·끊김 — 썼는지 모름) → 503 `uncertain`. log 는 `failed`·`uncertain`. 영업웹은 **같은 본문을 한 번 다시** 보내면 됨(RS6 로 안전) 또는 읽기 창구로 확인. 함수가 통째로 시간 초과(504)여도 같음 | 반출 카톡의 "발송 여부 확인"과 같은 생각 — 모름을 성공·실패로 꾸미지 않음 |
| RS16 | **읽기 창구 60초 재사용 "비우기"**: 메모리는 인스턴스마다라 쓰기 라우트에서 못 비움 → 읽기 쪽 `serve.ts` 가 재사용하기 전에 **"마지막으로 예약이 바뀐 시각"**(log 의 `changed` 줄 `finished_at` 최댓값 — 한 줄 읽기)을 보고, 담아 둔 결과의 **읽기 시작 시각**보다 새로우면 재사용하지 않고 새로 읽음(단 **10초에 한 번까지**). 그 시각을 못 읽으면 예전처럼 재사용. 영업웹은 쓰기 응답 `device` 로 화면을 먼저 고치고, 다시 읽는 건 🔄 때만 | 모든 인스턴스에 통함. 쓰기 직후 한 번만 새로 읽어 한도 보호는 유지. "읽기 시작 시각" 기준이라 쓰기 도중 시작된 읽기 결과를 믿지 않음 |
| RS17 | 읽기 창구 `devices[]` 에 칸 2개 더함(Q3 추천) — `reservedAt`: 시트 예약일을 `YYYY-MM-DD` 로(못 읽는 꼴이면 `null`, 예약 없으면 `null`), `reservedVia`: `'sales'`(표식이 영업웹이고 그 이름 = 지금 예약자) · `'it'`(그 밖 — IT 화면·시트 직접·예전 예약) · `'unknown'`(표식을 못 읽음) · `null`(예약 없음). **`it-stock/1` 그대로**(칸 더하기). 표식 읽기 = serve.ts `Promise.all` 에 한 줄(작은 표, 칸 4개) | 시트 이름을 손으로 바꾸면 표식과 안 맞아 저절로 `'it'` — 표식이 낡아도 거짓말 안 함 |
| RS18 | **IT 화면 예약도 같은 길**(출처 `it`): 줄 확인·잠금·기록·한국 날짜·예약자 RAW. 바뀌는 것 — 이미 **다른 이름**이면 거절("이미 홍길동 이름으로 예약돼 있어요 — 먼저 취소"), 취소는 **화면에서 본 이름 = 지금 시트 이름**일 때만(아니면 "그 사이 바뀌었어요 — 새로 고침"), 비어 있으면 성공. 상태·배정 검사 없음(지금처럼 아무 기기나). **일괄 예약 = 서버 액션 한 번**(20개까지, 차례로, 구글 429 면 남은 건 멈추고 알림, `revalidatePath('/')` 끝에 한 번) | 같은 길이어야 RS9 가 IT·영업웹 사이에서 통함. §1-2 ①~⑤ 고침 |
| RS19 | 로그 = `[it-stock-reserve]` + HTTP·code·action·changed·ms 만. **키·자산번호·이름·메모·본문 없음**. Supabase 오류는 code 만 | 읽기 창구 S8 과 같은 규칙 + 팀장 지시(자산번호도 빼기) |
| RS20 | **SQL 전**(표 없음 42P01/PGRST205): 영업웹 창구 = 503 `not_configured`(`reason:'no_table'`) — 기록·잠금 없이 남의 원본에 쓰지 않음. IT 화면 = 잠금·기록 없이 **줄 확인 쓰기만**(그래서 배포·SQL 순서 상관없음), 주황 경고 없음(조용히 — 서버 로그 code 만) | 배포를 SQL 에 묶지 않음 |
| RS21 | **기한·자동 해제 없음**(Q4 추천). 영업웹엔 `reservedAt` 으로 오래된 예약을 보여 달라고 부탁 | 위 Q4 |
| RS22 | 시트 모드만(`DATA_SOURCE==='sheets'`) — 아니면 503 `not_configured`. 로그인 붙일 때 `/api/export/*` 는 **예외 그대로**(키로만), IT 서버 액션 새 파일은 "같이 막을 곳"에 더함 | 읽기 창구 S10·R12 와 같음 |

---

## 5. 데이터 설계

### 5-1 "누가 걸었나"를 어디에 — 세 안 비교 (추천 = Supabase 표)
| 안 | 좋은 점 | 나쁜 점 | 판단 |
|---|---|---|---|
| 시트에 새 칸(예약출처) | 시트만 봐도 앎 | 다른 팀과 같이 쓰는 원본의 칸 구조를 바꿈(머리줄·필터·다른 탭 수식이 칸 위치에 기대면 깨짐), 사람이 손으로 쓸 때 안 채움 | ✗ |
| 이름 꼴 규칙(`홍길동(영업)`) | 표가 필요 없음 | IT 화면·출고 예정 상자·영업웹에 꼬리가 그대로 보임, 사람이 꼬리를 지우면 틀림, 이름 비교가 복잡해짐 | ✗ |
| **Supabase 표(log + marks)** | 시트는 지금 모양 그대로, 메모·salesId·기록까지 담음, 시트 이름과 대조해 낡으면 저절로 `it` | 표 2개·SQL 한 번 | **✓ 추천** |

### 5-2 SQL 초안 — `supabase/stock_reserve_schema.sql` (db-schema 가 다듬고 sql-review 통과 뒤 사용자에게)
IT 웹앱 Supabase(서울)에서 실행. 보안 = **RLS 켜고 정책 없음 + anon·authenticated 권한 회수**(다른 `it_*` 대장과 같음, 서버 service_role 만). 데이터 바꾸는 문장 없음, 여러 번 실행해도 안전, 같은 이름 표가 다른 모양이면 멈추는 확인 블록(receiving_report_schema.sql 방식)은 db-schema 가 붙임.

```sql
-- 예약 걸기·풀기 시도 한 번 = 한 줄 (키를 통과한 것만). state='pending' 줄은 같은 기기 동시 쓰기 막는 잠금
create table if not exists public.it_stock_reserve_log (
  id           uuid        primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  finished_at  timestamptz,
  state        text        not null default 'pending'
               check (state in ('pending', 'done', 'refused', 'failed', 'abandoned')),
  source       text        not null check (source in ('sales', 'it')),
  action       text        not null check (action in ('reserve', 'release')),
  asset_key    text        not null check (asset_key = upper(btrim(asset_key)) and char_length(asset_key) between 1 and 40),
  asset_id     text        not null check (char_length(asset_id) between 1 and 40),
  category     text        not null default '' check (char_length(category) <= 20),
  by_name      text        not null default '' check (char_length(by_name) <= 50),
  expect_by    text        not null default '' check (char_length(expect_by) <= 50),
  note         text        not null default '' check (char_length(note) <= 100),
  sales_id     text        not null default '' check (char_length(sales_id) <= 64),
  request_id   text        not null default '' check (char_length(request_id) <= 64),
  prev_by      text        not null default '' check (char_length(prev_by) <= 200),  -- 쓰기 전 시트 예약자(앞 200자)
  prev_date    text        not null default '' check (char_length(prev_date) <= 40),  -- 쓰기 전 예약일(보이는 글자)
  changed      boolean     not null default false,                                    -- 시트를 실제로 바꿈
  code         text        not null default '' check (char_length(code) <= 40)        -- ok·already_reserved·busy… 결과 코드만
);
-- 자산번호마다 진행 중(pending) 한 줄만 = 잠금
create unique index if not exists it_stock_reserve_log_one_pending
  on public.it_stock_reserve_log (asset_key) where state = 'pending';
-- 폭주 막기(출처별 최근 60초 개수)
create index if not exists it_stock_reserve_log_source_created
  on public.it_stock_reserve_log (source, created_at desc);
-- 읽기 창구 "마지막으로 바뀐 시각"(RS16)
create index if not exists it_stock_reserve_log_changed_finished
  on public.it_stock_reserve_log (finished_at desc) where changed;
-- 기기별 기록 보기
create index if not exists it_stock_reserve_log_asset
  on public.it_stock_reserve_log (asset_key, created_at desc);

-- 지금 걸린 예약 중 앱이 건 것의 표식(자산번호마다 한 줄). 시트 예약자와 이름이 다르면 무시(= 'it')
create table if not exists public.it_stock_reserve_marks (
  asset_key    text        primary key check (asset_key = upper(btrim(asset_key)) and char_length(asset_key) between 1 and 40),
  asset_id     text        not null check (char_length(asset_id) between 1 and 40),
  category     text        not null default '' check (char_length(category) <= 20),
  source       text        not null check (source in ('sales', 'it')),
  by_name      text        not null check (char_length(by_name) between 1 and 50),
  reserved_on  date        not null,                                                   -- 한국 날짜
  note         text        not null default '' check (char_length(note) <= 100),
  sales_id     text        not null default '' check (char_length(sales_id) <= 64),
  log_id       uuid        references public.it_stock_reserve_log(id) on delete set null,
  updated_at   timestamptz not null default now()
);

alter table public.it_stock_reserve_log   enable row level security;
alter table public.it_stock_reserve_marks enable row level security;
revoke all on table public.it_stock_reserve_log, public.it_stock_reserve_marks from anon, authenticated;
notify pgrst, 'reload schema';

-- 되돌리기(롤백 — 실행 금지 예시): 기록이 영구히 사라짐(누가 언제 걸고 풀었는지·영업웹 표식). 시트 예약 칸은 그대로 남음.
--   drop table if exists public.it_stock_reserve_marks;
--   drop table if exists public.it_stock_reserve_log;
--   notify pgrst, 'reload schema';
```
- 크기: 하루 수십 줄 예상 — 지우는 장치 없음(1년 수만 줄 이하). `marks` 는 걸린 예약 수만큼(수십~수백).
- 1000줄 한도: 화면이 log 를 통째로 읽는 곳 없음(개수는 `count: 'exact', head: true`, 최근 한 줄은 `limit 1`). `marks` 읽기는 1000 넘으면 `readAllPages`(지금은 넘을 일 없음 — 그래도 페이지로).
- 상수(`lib/supabase/server.ts`, ITAS 커밋 뒤): `STOCK_RESERVE_LOG_TABLE = 'it_stock_reserve_log'`, `STOCK_RESERVE_MARKS_TABLE = 'it_stock_reserve_marks'`.

### 5-3 시트 — 쓰는 칸 (IT재고 워크북 5탭, 머리줄 이름으로 찾음)
| 탭 | 칸 | 쓰는 값 | 방식 |
|---|---|---|---|
| 노트북·데스크탑 | AA `예약자`(11-27 실측) | 걸기: `by`(RAW) / 풀기: `''`(RAW) | `values.batchUpdate` 한 칸 |
| 노트북·데스크탑 | AB `예약일`(11-27 실측) | 걸기: `kstTodayYmd()` 글자(USER_ENTERED → 날짜 값) / 풀기: `''` | `values.batchUpdate` 한 칸 |
| 모니터·빔·기타 | 머리줄 `예약자`·`예약일` | 같음 | **'전' 검사 실측으로 칸 위치·있음 확인**(없으면 그 품목은 "예약 칸이 없어요" 거절 — 지금과 같음) |
그 밖의 칸(위치·비고 포함)은 **안 씀**. 수식 칸이면 거절.

### 5-4 응답 모양 (`lib/stockReserve/types.ts`)
```ts
export const STOCK_RESERVE_SCHEMA = 'it-reserve/1' as const;

type ReserveRequest = {
  assetId: string; category: '노트북' | '데스크탑' | '모니터' | '빔프로젝트' | '기타주변기기';
  action: 'reserve' | 'release'; by: string; expectBy?: string; note?: string; salesId?: string; requestId?: string;
};

type ReserveOk = {
  ok: true; schema: 'it-reserve/1'; action: 'reserve' | 'release';
  changed: boolean;                       // false = 이미 그 상태(같은 사람 예약 / 이미 비어 있음)
  device: StockExportDevice | null;       // 읽기 창구 devices[] 한 줄(같은 함수) — 내부재고가 아니면 null
  warnings: ('assignment_unknown' | 'log_failed')[];
};

type ReserveFail = {
  ok: false; schema: 'it-reserve/1';
  code: 'bad_request' | 'unauthorized' | 'not_found' | 'not_available' | 'already_reserved' | 'cannot_release'
      | 'busy' | 'rate_limited' | 'not_configured' | 'sheet_unavailable' | 'uncertain' | 'internal';
  message: string;                        // 쉬운 말 한 줄(값 없음 — reservedBy 는 따로 칸)
  reason?: string;                        // 아래 표
  reservedBy?: string;                    // already_reserved·cannot_release 때 지금 예약자(50자)
  reservedVia?: 'sales' | 'it' | 'unknown';
  status?: string;                        // not_available(status) 때 지금 상태
  assignedSalesId?: string;               // not_available(assigned) 때 배정된 확인서 영업 id
  field?: string;                         // bad_request 때 칸 이름
  retryAfterSec?: number;
};
```

| HTTP | code | reason | 언제 |
|---|---|---|---|
| 400 | bad_request | — (`field`) | 본문 모양·길이·첫 글자 규칙 틀림, 풀기에 expectBy 없음 |
| 401 | unauthorized | — | 키 없음·틀림 |
| 404 | not_found | — | 그 품목 탭에 그 자산번호 없음 |
| 409 | not_available | `status` / `assigned` | 걸기: 내부재고 아님 / 다른 확인서에 배정됨 |
| 409 | already_reserved | — | 걸기: 다른 사람 이름으로 걸림(`reservedBy`·`reservedVia`) |
| 409 | cannot_release | `changed` / `it_reservation` | 풀기: 지금 예약자 ≠ expectBy / 영업웹이 풀 수 없는 IT 예약(RS8) |
| 409 | busy | `locked` / `row_moved` | 같은 기기를 다른 쪽이 지금 쓰는 중 / 시트 줄 위치가 방금 바뀜 — `Retry-After: 2` |
| 429 | rate_limited | — | 60초에 10번 넘음 — `Retry-After: 60` |
| 503 | not_configured | `off` / `no_table` / `no_reserve_columns` | 키 없음·짧음·읽기 키와 같음·시트 모드 아님 / SQL 전 / 그 탭에 예약 칸 없음 |
| 503 | sheet_unavailable | `quota` / `network` / `formula` | 구글 한도·연결 / 예약 칸이 수식 — `Retry-After: 60`(quota·network) |
| 503 | uncertain | — | 썼는지 모름 — 같은 본문 다시 보내도 안전 |
| 500 | internal | — | 예상 못 한 오류 |

---

## 6. 흐름

### 6-1 영업웹 (서버끼리)
1. 영업 사원이 영업웹 IT 재고 화면에서 기기 `예약` → 영업웹 **서버**가 `POST …/reserve` `{assetId, category, action:'reserve', by: 로그인한 사람, note, salesId?}`.
2. 우리: 설정·키 → 본문 검사 → 폭주 검사(log 개수) → 잠금 줄 넣기 → (걸기면) 확인서 배정 읽기 → 시트 그 줄 다시 읽기 → 판단 → 예약일 → 예약자 쓰기 → log 마침·marks·자산 이력 → 응답 `device`.
3. 영업웹 화면: 응답 `device` 로 그 줄을 바로 고침(다시 읽기 안 함). 409·429·503 은 쉬운 말(§7 답장 4).
4. 풀기도 같음 — 본문에 `expectBy`(화면에 보였던 예약자).
5. 영업 사원이 🔄 → 읽기 창구가 "예약이 바뀐 뒤"면 새로 읽음(RS16).

### 6-2 IT 재고 리스트 (PC·핸드폰 같음 — 모양 변화 없음)
1. 줄 `예약` → 이름 묻기(지금 그대로) → 새 액션 `reserveAssets([{assetId, category}], name)`(한 대도 같은 함수).
2. 서버: RS18 → 성공이면 "예약했어요", 이미 다른 이름이면 "이미 ○○ 이름으로 예약돼 있어요 — 먼저 취소해 주세요", 시트 실패면 `sheetFailReason`.
3. `취소` → 확인 → `cancelReservation({assetId, category, expectBy: 화면의 예약자})` → 바뀌었으면 "그 사이 예약이 바뀌었어요(지금: ○○) — 🔄 뒤 다시".
4. `일괄 예약`(선택 중 미예약, 20개까지) → 서버 한 번 → "n건 예약 · n건 못 함 — 이유" (429 면 "남은 n건은 1분 뒤 다시").
5. 끝에 `revalidatePath('/')` 한 번 → 목록 새로 읽음(지금과 같음).

---

## 7. 작업 분해 (서로 안 겹치게 — 파일 단위)

순서: **integration-rules '전'(§9) → db-schema → sql-review →(사용자 SQL 실행은 배포 전후 아무 때나 — RS20) → developer A → developer B → integration-rules '후' → qa-checker → deploy-check**.
ui-designer **없음**(화면 모양 변화 없음 — 알림 문구만, developer B).

### db-schema (opus)
| 파일 | 할 일 |
|---|---|
| `supabase/stock_reserve_schema.sql`(새) | §5-2 초안 다듬기 — 머리 주석(목적·실행 방법·보안·없을 때 앱 동작·되돌리기 경고), 같은 이름 다른 모양 확인 DO 블록, 끝에 확인 select(칸·색인 이름만). → **sql-review** |

### developer A — 쓰기 핵심 (sheets.ts 를 고치므로 **model: opus** 권장)
| 파일 | 할 일 |
|---|---|
| `lib/stockReserve/types.ts`(새) | §5-4 타입·상수(`STOCK_RESERVE_SCHEMA`, 코드·reason 목록, `RESERVE_MAX_BY=20`, `RESERVE_RATE_PER_MIN=10`, `SALES_CAN_RELEASE='own'`, 잠금 90초·다시 1.5초). 실행 코드 없음 |
| `lib/stockReserve/rules.ts`(새, **순수**) | 본문 검사(`parseReserveRequest` → 값 또는 `{field}`), `nameKey`·`sameReserver`(RS7), `normalizeReservedDate`(보이는 글자 → `YYYY-MM-DD`/null — `2026-12-10`·`2026. 12. 10`·`2026/12/10`·`26.12.10` 꼴), **`planReservation`**(입력: action·source·요청·지금 예약자/예약일·칸 수식 여부·상태·표식·배정 → write/noop/refuse + HTTP·code·reason). RS4~RS8 순서는 아래 |
| `lib/stockReserve/assigned.ts`(새, **순수**) | `openAssignments(data: ForecastData, today)` → `Map<자산번호 열쇠, {salesId, deliveryDate}>` — `classifyConfirm` 이 count 이거나 ex 의 past·noDate·hold·deletedTouched 인 확인서의 `lines[].slots[].assetId`. forecast.ts 는 import 만 |
| `lib/stockReserve/store.ts`(새, server-only) | Supabase 만: `countRecentSales()`(head count), `claimLock(row)`(90초 넘은 pending → abandoned → insert, 23505 → 1.5초 뒤 1번 → busy), `finishLog(id, {...})`, `upsertMark`/`deleteMark`, `readMarks()`(readAllPages, 칸 4개), `lastChangedAt()`(limit 1). 표 없음 판정 42P01/PGRST205 만. 오류 로그 code 만 |
| `lib/stockReserve/apply.ts`(새, server-only) | **한 길** `applyReservation({source, request})` — §6-1 2번 순서. 영업웹·IT 둘 다 이것만. 자산 이력 = `logAssetMovement`(바뀐 때만, what = 방금 읽은 줄). 끝난 뒤 log 마침 실패면 `warnings:['log_failed']`(시트는 이미 씀 — 성공으로). 구글 오류 → quota/network/uncertain 나누기(쓰기 도중 시간 초과·끊김 = uncertain) |
| `lib/inventory/sheets.ts` | **새 export 두 개만**: `readReservationRow(category, assetId)` → `{snap 기반 asset(mapRowToAsset), 예약자·예약일 칸 위치·글자·수식 여부, rowNumber, tab}`(색인 → `readVerifiedRow`) · `writeReservation(target, {kind:'set', by, date} \| {kind:'clear'})`(RS10 순서·RAW/USER_ENTERED, 칸 위치가 머리줄 예약자·예약일인지 재확인, 실패는 `plainSheetError`). 옛 `reserveAssetInSheet`·`cancelReservationInSheet`·`writeReservationCells` 는 **지움**(부르는 곳 app/actions.ts 하나 — developer B 가 그 import 를 지운 뒤). `forbiddenCols`·`writeCells`·`formulaFill` 쪽은 **안 고침** |
| `lib/stockExport/keyCheck.ts`(새, server-only) | `keyMatches(header, envName)` — serve.ts 의 것을 옮김(동작 같음) |
| `app/api/export/it-stock/reserve/route.ts`(새) | `POST` 만, `dynamic='force-dynamic'`, `maxDuration=30`. 순서 = 설정(503 — `IT_STOCK_RESERVE_KEY` 32자↑·다른 두 키와 다름·시트 모드·시트 설정) → 키(401) → 본문(4KB, 400) → 폭주(429) → `applyReservation` → 응답. 헤더 no-store·Retry-After, CORS 없음, 로그 RS19. `serve.ts` import **금지**(keyCheck·build 의 deviceOf 만) |
| `lib/supabase/server.ts` | 상수 2줄(**ITAS 커밋 뒤**) |

`planReservation` 판단 순서(걸기): 예약 칸 수식 → sheet_unavailable(formula) / (영업웹) 상태가 내부재고 아님 → not_available(status) / 지금 예약자 있음: 같은 사람 → noop, 다른 사람 → already_reserved / (영업웹) 배정 + salesId 다름 → not_available(assigned) / → write.
(풀기): 수식 → sheet_unavailable / 비었음 → noop / expectBy 와 다른 사람 → cannot_release(changed) / (영업웹) RS8 아님 → cannot_release(it_reservation) / → clear.
IT 출처: 상태·배정·RS8 검사 없음, 나머지 같음(IT 취소의 expectBy = 화면 값).

### developer B — IT 화면 길 + 읽기 창구 칸 (A 의 export 를 씀 — A 다음에)
| 파일 | 할 일 |
|---|---|
| `app/inventoryReserveActions.ts`(새, 'use server') | `reserveAssets(items: {assetId, category}[] (1~20), name)` · `cancelReservation({assetId, category, expectBy})` → `applyReservation({source:'it'})` 차례로, 429 면 멈춤, 끝에 `revalidatePath('/')` 한 번. 결과 `{ok, done, failed:[{assetId, message}], stoppedForQuota}`. 시트 모드 아니면 지금 문구 |
| `app/actions.ts` | `reserveAsset`·`cancelReservation` 과 그 import 2개 **지우기만**(**오버홀 커밋 뒤**) |
| `components/InventoryPage.tsx` | 세 handler 가 새 액션을 부름(일괄 = 한 번), 취소에 `expectBy: item.reservedBy`, 결과 문구(§6-2). 표·모달 파일은 안 고침(props 그대로) |
| `lib/stockExport/build.ts` | `deviceOf` export + `reservedAt`(rules `normalizeReservedDate`)·`reservedVia`(입력에 표식 지도 `marks: Map \| null` — null 이면 예약된 기기는 'unknown') 칸 이름 적어 더함(Q3 예일 때). 펼치기 금지 그대로 |
| `lib/stockExport/types.ts` | `StockExportDevice` 에 `reservedAt: string \| null`·`reservedVia: 'sales' \| 'it' \| 'unknown' \| null` + 머리 주석의 "예약일 안 보냄" 고침(Q3 예일 때) |
| `lib/stockExport/serve.ts` | `keyMatches` 를 keyCheck 에서 import · `readAndBuild` 의 Promise.all 에 `readMarks()`(실패 → null) · 담는 값에 **읽기 시작 시각** · 재사용 전 `lastChangedAt()` 비교(RS16, 10초 바닥, 실패면 재사용). "이 라우트만 import" 규칙 그대로 |

### integration-rules (sonnet) — **전**(§9, 구현 전)·**후**(diff) 두 번. 실패면 그 코드 푸시 금지
### sql-review (sonnet) — `stock_reserve_schema.sql` 건네기 전

### qa-checker (sonnet)
- `npx tsc --noEmit`, `npm run build`(prebuild 포함) 통과.
- 범위: 바뀐 파일이 §7 목록뿐. **안 바뀜**: `lib/itas/*`·`lib/overhaulSpec/*`·`app/overhaul/*`·`lib/stockForecast/*`(import 만)·`sheetCellPlan.ts`·`formulaFill.ts`·`status.ts`·`components/InventoryTable.tsx`·`AssetDetailModal.tsx`·읽기 라우트 `route.ts`.
- grep: `stockExport/serve` import 는 읽기 route 하나 · `writeReservation` 부르는 곳은 `lib/stockReserve/apply.ts` 하나 · `reserveAssetInSheet|cancelReservationInSheet|writeReservationCells` 0건 · 예약 길에 `toISOString().slice(0, 10)` 0건 · build.ts 펼치기(`...a`·`...r`) 0건.
- 로그: `[it-stock-reserve]` 줄에 자산번호·이름·메모·키 변수가 안 들어감(템플릿 글자 확인).
- 모든 응답 갈래(400·401·404·409·429·503·500)에 no-store, `Access-Control-` 0건.
- **Node 시험(저장소 밖, tsc 로 옮겨 적어)**: ① `planReservation` 표 — 걸기·풀기 × 출처 sales/it × 지금 예약자(빈칸·같은 사람·`홍길동(OO상사)`·다른 사람) × 상태 8개 × 배정(없음·다른 id·같은 id·모름) × 표식(영업·IT·없음·이름 다름) × 칸 수식 → 기대 code·reason ② `sameReserver`(공백·대소문자·괄호 꼬리·한 글자 조각 안 맞음) ③ `parseReserveRequest`(길이·첫 글자 `=+-@'`·제어 문자·category 밖·풀기 expectBy 없음) ④ `normalizeReservedDate` 꼴 5개 + 이상한 글 → null ⑤ `openAssignments`(확인서 종류·상태별 포함/제외 — forecast 의 classifyConfirm 결과와 맞는지) ⑥ build: 가짜 표식으로 reservedVia 4가지, 실제 상호·시리얼이 JSON 에 안 나옴(어제 검사 1번 그대로 다시).
- 핸드폰: 화면 모양 변화 없음 — 390 에서 예약·취소 알림 문구가 잘리지 않는지만.

### deploy-check (haiku) — 전후
- 전: 위 qa 결과 + 커밋에 키 값·`.env*` 없음.
- 후(쓰기 키 넣기 **전**): `curl -X POST` 키 없이 → **503 not_configured**, GET → 405.
- 후(키 넣고 재배포 뒤): 키 없이 → 401, 일회용 무작위 틀린 키 → 401, **읽기 키 자리에 아무 값**도 401, 응답 `cache-control: no-store`·`access-control-allow-origin` 없음. **맞는 키로 부르기·실제 예약은 우리가 안 함**(영업웹 첫 호출 보고로 확인 — 답장 6).

### 팀장
- `CLAUDE.md` 「영업웹 IT 재고 창구」 절 아래 새 소절 "쓰기 창구(예약)" — RS1·RS6~RS10·RS13·RS16·RS18, "예약 쓰기는 `lib/stockReserve/apply.ts` 한 길", "예약자 RAW·예약일 USER_ENTERED 순서", 키 끄기·바꾸기, 로그인 예외.
- `lib/releases.ts` 맨 위 — "영업웹에서도 예약을 걸고 풀 수 있어요(누가 걸었는지 기록) · IT 화면 예약: 이미 다른 이름이면 덮어쓰지 않아요 · 오전 9시 전 예약이 어제 날짜로 찍히던 것 고침 · 예약·취소가 자산 이력에 남아요".
- `lib/manual/docs/inventory.ts` 예약 버튼·일괄 예약 설명 + "영업웹에서 건 예약" 한 줄 + `updated`.
- 키 파일 만들기 안내(어제 §6 과 같은 방식, 값은 화면·채팅에 안 띄움), 영업웹에 §8 답장 전달(사용자).

---

## 8. 영업웹에 보낼 답장 초안 (붙여 넣기용 — Q1~Q4 추천안 기준. 답이 다르면 팀장이 2-4·3 만 고쳐 보냄)

----- 여기부터 -----

# IT 웹앱 "IT 기기 예약 쓰기 창구" 답장 (2026-12-10, schema `it-reserve/1`)

요청 주신 "영업웹에서 IT 기기 예약 걸기·풀기"를 아래 모양으로 엽니다. 읽기 창구(`GET /api/export/it-stock`, `it-stock/1`)는 그대로이고, 쓰기 창구만 따로입니다. 요청 모양에서 IT 쪽 기준으로 바꾼 곳은 **[바뀜]** 으로 표시했습니다.

## 1. 부르는 법
- 주소: `POST https://firstoa-it.vercel.app/api/export/it-stock/reserve`
- 헤더: `x-export-key: <쓰기 키>`, `content-type: application/json`, `accept: application/json`
- 쓰기 키: IT 쪽에서 **1:1 로 따로** 드립니다. 영업웹 **서버 환경값**(이름 예 `IT_STOCK_RESERVE_KEY`)에. **읽기 키(`IT_STOCK_EXPORT_KEY`)·확인서 내보내기 키(`IT_EXPORT_KEY`)와 다른 값**이고, 섞어 쓰면 401 입니다.
- fetch: `cache: 'no-store'`, 시간 제한 20초. **서버에서만**(브라우저 직접 호출은 CORS 로 막힘 — 의도), 영업웹 로그인한 사람만 그 버튼을 쓸 수 있게.

## 2. 본문과 규칙
```json
{ "assetId": "A0001", "category": "데스크탑", "action": "reserve", "by": "홍길동", "note": "OO상사 12/15 납품용", "salesId": "abc123def456ghij", "requestId": "영업웹이 만든 고유값(선택)" }
{ "assetId": "A0001", "category": "데스크탑", "action": "release", "by": "홍길동", "expectBy": "홍길동" }
```
- `category` **[바뀜 — 필수]**: 읽기 창구 `devices[].category` 그대로(노트북·데스크탑·모니터·빔프로젝트·기타주변기기). 그래야 IT 시트를 한 탭만 찾습니다.
- `by`: 1~20자, **영업웹에 로그인한 사람 이름**을 넣어 주세요(자유 입력칸 말고). 대신 거는 경우는 `note` 에. 첫 글자가 `= + - @ '` 이면 거절됩니다. IT 는 이 이름이 진짜인지 확인할 수 없어 "영업웹이 보낸 이름"으로 기록합니다.
- `expectBy` **[바뀜 — 풀 때 필수]**: 화면에 보였던 예약자 이름. 지금 예약자가 그 사람이 아니면 풀지 않습니다(그 사이 다른 사람이 새로 건 예약을 실수로 푸는 것을 막음).
- `note`(0~100자): IT 기록과 IT 자산 이력에만 남고 **IT재고 시트에는 안 써요**(시트 예약자 칸엔 `by` 만).
- `salesId`(선택): 그 예약이 어느 영업웹 확인서용인지. 아래 2-3 에 쓰입니다.
- **한 번에 기기 한 대.** 여러 대면 한 대씩 **차례로**(동시에 여러 개 보내지 마세요).

### 2-1 걸 수 있는 기기
- 상태가 `상품화완료` 또는 `상품화준비중`(읽기 창구 목록에 보이는 기기)일 때만. 임대중·수리중·판매·폐기 등은 `not_available`(reason `status`).
- **기타주변기기는 예약할 수 없어요**(IT재고 시트 그 탭에 예약 칸이 없음) → `not_available`(reason `category`). 기타주변기기 줄엔 예약 버튼을 보이지 말아 주세요.
- 상태는 IT 가 **쓰기 직전 시트를 다시 읽어** 정합니다(화면에 보였던 상태가 아니라 지금 상태).

### 2-2 이미 예약된 기기
- 다른 사람 이름으로 걸려 있으면 `already_reserved`(지금 `reservedBy`·`reservedVia` 같이).
- **같은 사람**(이름 공백·대소문자 무시, IT 가 `홍길동(OO상사)` 처럼 적은 것도 같은 사람)이면 성공·`changed:false`.

### 2-3 다른 확인서 출고에 배정된 기기 **[새 규칙]**
- IT 가 이미 다른 영업 확인서 출고 기기로 자산번호를 적어 둔 기기는 `not_available`(reason `assigned`, `assignedSalesId` 같이) — 같은 기기를 두 군데 약속하지 않게. **그 확인서의 `salesId` 를 보내면 됩니다.**

### 2-4 풀 수 있는 예약 **[요청 1에 대한 답 — 요청대로 전부 풀 수 있음]**
- **영업웹으로 건 예약**·**IT 화면·시트에서 건 예약** 둘 다 영업웹에서 풀 수 있어요(영업웹 안에서 누가 풀 수 있게 할지는 영업웹이 정해 주세요 — 본인·팀장만 권장).
- 다만 IT 가 건 예약(읽기 창구 `reservedVia` 가 `it` 또는 `unknown`)은 IT 가 출고 준비로 잡아 둔 기기일 수 있어요 → **풀기 전에 확인 창을 꼭 띄워 주세요**(예: "IT 가 건 예약이에요(예약자 ○○). 정말 풀까요?"). 영업웹이 IT 예약을 풀면 IT 기록·자산 이력에 "영업웹이 IT 예약을 풂"으로 따로 남아요(누가 풀었는지·원래 예약자·예약일).
- **자동으로 풀거나 여러 개를 한 번에 푸는 장치는 만들지 마세요**(사람이 한 대씩 눌러서만).
- 지금 예약자가 `expectBy` 와 다르면 `cannot_release`(reason `changed`, 지금 `reservedBy`) → 화면을 새로 읽게 해 주세요.
- 이미 비어 있으면 성공·`changed:false` **[바뀜 — `not_reserved` 실패 대신]**: 응답을 못 받아 같은 풀기를 다시 보내도 성공으로 끝나게.
- (`cannot_release` reason `it_reservation` 은 지금 설정에선 나오지 않아요 — IT 가 나중에 "영업웹은 본인 예약만"으로 바꿀 때를 위해 코드만 남겨 둠. 오면 "IT 가 건 예약이에요 — IT 팀에 말해 주세요".)

### 2-5 기한
- 예약에 **기한·자동 해제는 없습니다**(IT 화면 예약도 같음). `reservedAt`(읽기 창구)을 보여 주시고 오래된 예약은 사람이 정리해 주세요.

## 3. 응답
성공(200):
```json
{ "ok": true, "schema": "it-reserve/1", "action": "reserve", "changed": true,
  "device": { "assetId": "A0001", "category": "데스크탑", "status": "상품화완료", "bucket": "I5고사데", "…": "읽기 창구 devices[] 한 줄과 같은 칸",
              "reserved": true, "reservedBy": "홍길동", "reservedAt": "2026-12-10", "reservedVia": "sales" },
  "warnings": [] }
```
- `device` 는 읽기 창구 `devices[]` 한 줄과 **같은 모양**입니다 — 화면의 그 줄을 이걸로 바꾸고 **다시 읽지 않아도** 됩니다. 내부재고가 아니면 `null`.
- `changed:false` = 이미 그 상태였음(실패 아님).
- `warnings`: `assignment_unknown`(배정 여부를 못 읽고 걸었음 — 드묾) · `log_failed`(시트엔 썼고 IT 기록만 못 남김). 보여 주지 않아도 됩니다.

읽기 창구 `devices[]` 에 칸 두 개가 **더해집니다**(`it-stock/1` 그대로 — 모르면 무시해도 안 깨짐):
- `reservedAt`: 예약한 날 `YYYY-MM-DD`(한국 날짜, 예약 없거나 시트 글이 날짜 꼴이 아니면 `null`)
- `reservedVia`: `sales`(영업웹으로 건 예약) · `it`(IT 화면·시트에서 건 예약, 예전 예약 포함) · `unknown`(IT 기록을 잠깐 못 읽음) · `null`(예약 없음)
- 예약을 걸거나 푼 뒤 읽기 창구는 **다음 호출 때 새로 읽습니다**(60초 재사용을 건너뜀 — 단 10초에 한 번까지). 그래도 화면은 쓰기 응답 `device` 로 먼저 고쳐 주세요.

## 4. 실패 응답
본문 `{ "ok": false, "schema": "it-reserve/1", "code": "…", "message": "…", "reason"?: "…", "reservedBy"?, "reservedVia"?, "status"?, "assignedSalesId"?, "field"?, "retryAfterSec"? }` — `message` 는 보여 줘도 되는 쉬운 말.

| HTTP | code | 영업웹 화면 |
|---|---|---|
| 400 | `bad_request`(`field`) | "입력이 맞지 않아요(○○)" — 개발 중에만 보일 것 |
| 401 | `unauthorized` | "IT 예약 연결 키가 맞지 않아요 — 관리자에게" |
| 404 | `not_found` | "IT재고에서 이 기기를 못 찾았어요 — 🔄 뒤 다시" |
| 409 | `not_available`(`status`·`assigned`·`category`) | "지금 예약할 수 없는 기기예요(상태: ○○ / 다른 확인서 출고에 배정됨 / 기타주변기기는 예약 불가)" |
| 409 | `already_reserved` | "이미 ○○ 님이 예약했어요" |
| 409 | `cannot_release`(`changed`·`it_reservation`) | "그 사이 예약이 바뀌었어요 — 🔄" / (지금은 안 나옴) "IT 가 건 예약이에요 — IT 팀에 말해 주세요" |
| 409 | `busy` + `Retry-After: 2` | 2초 뒤 **한 번만** 저절로 다시 보내도 됨, 그래도 busy 면 "잠시 뒤 다시" |
| 429 | `rate_limited` + `Retry-After: 60` | "예약 요청이 너무 많아요 — 1분 뒤". 저절로 다시 보내지 마세요 |
| 503 | `not_configured` | "IT 예약 창구가 꺼져 있어요" |
| 503 | `sheet_unavailable` + `Retry-After: 60` | "IT재고 시트를 지금 못 써요 — 1분 뒤". 저절로 다시 보내지 마세요 |
| 503 | `uncertain` | "결과를 확인 못 했어요" → **같은 본문을 한 번 다시** 보내 주세요(안전) — 또는 읽기 창구로 확인 |
| 500 / 시간 초과·끊김 | `internal` | `uncertain` 과 같게 |

## 5. 꼭 지킬 것
1. 서버에서만, 로그인한 사람만, `by` = 로그인한 사람 이름.
2. 한 번에 한 대·차례로. 1분에 10번이 넘으면 막힙니다(영업웹 전체 합계).
3. 자동으로 예약을 걸거나 푸는 장치(정해진 시각에 일괄 풀기 등)는 만들지 마세요 — IT재고 시트는 IT·다른 팀이 같이 쓰는 원본입니다. 필요하면 IT 에 요청해 주세요.
4. 로그에 키·본문·이름을 남기지 마세요(HTTP 상태·code 정도).
5. `schema` 가 `it-reserve/1` 이 아니면 예약 버튼을 끄고 "IT 예약 창구 모양이 바뀌었어요 — IT 팀에 알려 주세요". 모르는 칸이 **더 생기는 건** 무시하면 됩니다.

## 6. 처음 연결하고 IT 쪽에 알려 줄 것 (값 말고 모양만)
- 영업웹 환경값 **이름**(값 X)과 배포 시각.
- 시험 예약 1건 걸고 → 같은 기기 풀기 1건의 HTTP 상태·`code`·`changed`·`device` 의 칸 이름 목록(값은 말고). 시험은 **IT 와 정한 기기 한 대**로 해 주세요(IT재고 시트에 실제로 써짐).
- 예약 버튼·풀기 버튼이 있는 화면 이름.

----- 여기까지 -----

---

## 9. '전' 검사 요약 (integration-rules 구현 전 — 이 설계 기준)

### 9-1 이 설계가 지키는 것 (검사 항목 번호 = integration-rules 체크리스트)
| 항목 | 이 설계 | 근거 |
|---|---|---|
| 1 쓰기 전 줄 다시 읽기 | ✓ `readVerifiedRow`(자산번호 확인, 다르면 색인 새로 1번, 그래도 다르면 안 씀 → busy). **지금 IT 예약 길엔 없음 → 이번에 생김** | RS10, §1-2 ① |
| 4 캐시 안 함·한도 | ✓ 새 시트 읽기 캐시 없음(읽기 창구 60초는 그대로 + "예약 바뀜이면 건너뜀"만). 반복문 안 시트 호출 = IT 일괄 예약(20개 한도·차례·429 멈춤 — 예전 건마다 5탭 다시 읽기보다 적음). 영업웹 분당 10번·구글 429 자동 재시도 없음 | RS3·RS13·RS16·RS18 |
| 5 재고 위치 → 임대중 | 해당 없음(위치·비고 안 씀) | — |
| (IT재고 쓰기 규칙 A~E, CLAUDE.md "IT재고 시트 쓰기") | ✓ 쓰는 칸 = 머리줄 `예약자`·`예약일` 두 칸만(쓰기 직전 위치 재확인), 수식이면 거절, `forbiddenCols`·`writeCells` 우회는 **이 전용 함수 하나**(지금과 같은 구조), 예약자 **RAW**(수식·날짜 변환 막음), 예약일만 USER_ENTERED(우리가 만든 날짜 글자만 — 11-27 결정 유지), 읽기~쓰기 사이 다른 await 없음, 중간 끊김에도 해 없는 순서 | RS10 |
| 결과 모름 | ✓ 성공·실패로 꾸미지 않고 `uncertain`, 같은 본문 재시도 안전 | RS6·RS15 |
| 로그·비밀 | ✓ 키·자산번호·이름·메모·본문·Supabase details 없음 | RS19 |
| 네이버·카톡 | 해당 없음(6~9) | — |

### 9-2 구현 전에 실측할 것 (서비스계정 **읽기 전용 scope**, 값은 출력하지 않고 위치·개수·꼴만)
1. 5탭 머리줄에서 `예약자`·`예약일` 칸 **위치**(노트북·데스크탑 AA·AB 가 그대로인지, 모니터·빔·기타에 있는지). `findIncludes` 가 다른 머리줄(예 `예약자메모`)과 겹치지 않는지.
2. 두 칸에 **수식이 있는 줄 수**(0 이어야 정상 — 있으면 그 줄은 거절되는 게 맞는지 판단).
3. 예약일 칸 **보이는 글자 꼴 종류와 개수**(예 `YYYY-MM-DD` n · `YYYY. M. D` n · 그 밖 n) — `normalizeReservedDate` 꼴 목록 확정용. 값 자체는 출력 금지.
4. 예약자 칸이 차 있는 줄 수(품목별)와 글자 꼴(괄호·빗금 꼬리 있는 줄 수만) — RS7 조각 규칙이 맞는지. 이름 출력 금지.
5. 다른 탭 수식이 예약 칸을 참조하는지(수식 글자에서 그 열 문자 참조 개수만) — 있으면 같은 값 꼴을 지켜야 하는 이유가 하나 더 생김(지금 설계는 예전과 같은 값 꼴이라 영향 없음 예상).
6. 보호 범위가 예약 칸에 걸려 있는지(11-27 엔 1행만).
→ 결과가 설계와 다르면(예: 모니터에 예약 칸 없음, 예약일이 글자) 팀장에게 보고 후 RS10 조정.

### 9-3 '후' 검사에서 볼 것
- `git diff` 에서 시트 쓰기 함수가 `writeReservation` 하나뿐이고 범위 글자가 예약 두 칸만 만드는지, 예약자 RAW·예약일 USER_ENTERED·순서, 읽기~쓰기 사이 await, `kstTodayYmd` 사용, 429 재시도 없음, IT 일괄 20개·429 멈춤, 로그 글자.

---

## 10. 위험 · 열린 질문

열린 질문 = 맨 위 Q1~Q4(사용자) + 팀장 확인 지점 4개.

| # | 위험 | 대응 |
|---|---|---|
| R1 | 쓰기 키가 새면 누구나 예약을 걸고 풀 수 있음(기기 이동·삭제는 못 함 — 예약 두 칸만) | 내부재고·두 칸만, 분당 10번, 모든 시도 기록(출처·이름·시각), 키 끄기·바꾸기(읽기 창구 §6-2·6-3 과 같음). 풀기 expectBy·RS8 로 "아무 예약이나 풀기"는 어려움 |
| R2 | 시트를 **손으로** 고치는 사람과 동시에 쓰면 뒤에 쓴 값만 남음 | 우리 쪽 두 길(영업웹·IT 화면)은 잠금으로 막음. 손 수정은 못 막음(1초 안 겹침 — 드묾). 기록에 쓰기 전 값이 남아 따져 볼 수 있음 |
| R3 | 한도(분당 60회 읽기, 앱 전체 공유) | 한 번 = 읽기 1(차가우면 3)+쓰기 2, 영업웹 분당 10번, IT 일괄은 오히려 줄어듦(§1-2 ⑤), 429 재시도 없음 |
| R4 | `by` 는 확인 못 하는 값 | 기록에 출처 sales 로만, 영업웹이 로그인 이름을 넣게 부탁. RS8 은 실수 막기 |
| R5 | 잠금 줄이 함수 죽음으로 남음 | 90초 지나면 다음 요청이 abandoned 로 치움(그동안 그 기기만 busy) |
| R6 | 시트엔 썼는데 기록·표식을 못 남김 | 성공 + `log_failed`. 표식 없으면 reservedVia = `it` 로 보이고, 본인 이름이면 영업웹이 여전히 풀 수 있음(RS8 ②) |
| R7 | 예약일 꼴이 시트마다 달라 `reservedAt` 이 null | 9-2 실측으로 꼴 목록 확정, 못 읽으면 null(거짓 날짜 안 만듦) |
| R8 | IT 직원이 "덮어쓰기" 습관(예약된 기기에 바로 다른 이름) | 거절 + "먼저 취소" 안내, 설명서·업데이트 기록에 적음 |
| R9 | 예약된 채 출고(임대중)된 기기가 돌아오면 옛 예약자가 남음(지금도 그럼) | **범위 밖** — 출고 준비 재고 반영에서 예약 칸을 같이 지우는 건 출고 쪽 시트 쓰기라 따로 설계(integration-rules 대상). 지금은 영업웹·IT 가 풀 수 있음 |
| R10 | 읽기 창구 "바뀜이면 새로 읽기"가 한도를 갉음 | 10초 바닥 + 바뀐 뒤 한 번만. 영업웹에 쓰기 뒤 바로 다시 읽지 말라고 부탁 |
| R11 | 확인서 배정 읽기(Supabase 여러 번)가 영업웹 예약을 느리게 | 영업웹 걸기만, 줄 읽기 전(잠금 안) — 1초 안팎. 못 읽으면 막지 않음 |
| R12 | 오버홀·ITAS 작업과 같은 파일 | `app/actions.ts`(오버홀 뒤), `lib/supabase/server.ts`(ITAS 뒤) 순서만 지키면 겹침 없음(§1-4) |
| R13 | 로그인을 붙일 때 | `/api/export/*` 예외 유지(키로만), `app/inventoryReserveActions.ts` 는 막을 곳에 더함 |

---

## 11. 하지 않을 것 (범위 밖)

- 영업웹 화면·코드(답장만 줌).
- 여러 대 한 번에 걸기(묶음 요청) — 필요해지면 2단계(한 번 읽기로 여러 줄).
- 기한·자동 해제·오래된 예약 알림·카톡 알림.
- IT 재고 리스트에 "영업웹에서 건 예약" 표시·메모 보기(2단계 — 지금은 자산 이력에서 봄).
- 시트에 새 칸 만들기, 예약 메모를 시트에 쓰기.
- 출고·회수 때 예약 칸 지우기(R9 — 따로).
- 읽기 창구 `devices[]` 에 "배정된 확인서" 칸(영업웹이 원하면 다음에 — 지금은 쓰기 때 거절로만).
- IT 화면 예약의 상태 제한(지금처럼 아무 기기나).
- 로그인.

---

## 12. 검사실 '전' 검사 결과 — 조건부 통과(2026-12-10, 연동희) · **개발실 필수 조건 C1~C16** (이 절이 위 RS 결정보다 우선)

실측(읽기 전용, 값 출력 없음): 노트북·데스크탑·모니터·빔프로젝트 = 머리줄 1행 `예약자`·`예약일`(AA·AB), 수식 0·참조 0·보호 없음, 예약일은 진짜 날짜 값(보이는 꼴 `YYYY-MM-DD` · `YYYY. MM. DD`). **기타주변기기 탭엔 예약 칸이 없음**. 예약자 꼴에 슬래시·하이픈·공백 섞인 것 있음, 한 글자 이름 1건, 반쪽(이름만·날짜만) 0.

- **C1** `readReservationRow`·`writeReservation` 은 `readVerifiedRow` 스냅샷 하나에서 칸 위치·값·수식 여부를 얻고, 읽기~쓰기 사이 다른 await 없음. 줄이 안 맞으면 안 씀(busy).
- **C2** 쓰기 직전: 예약자·예약일 칸이 서로 다르고 둘 다 ≥0 · 머리줄 글자가 trim 후 **정확히** `예약자`·`예약일`(includes 금지 — RowSnapshot 에 머리줄 글자도 보관) · 금지 칸과 안 겹침. 하나라도 어긋나면 아무것도 안 씀.
- **C3** 기타주변기기는 쓰기 전에 거절 — **503 not_configured 말고 409 not_available(reason 'category')**. 영업웹 답장에 "기타주변기기는 예약 불가".
- **C4** 걸기 = ① 예약일 USER_ENTERED(`kstTodayYmd()` 값만, `^\d{4}-\d{2}-\d{2}$` 재확인, 요청 값 안 씀) ② 예약자 RAW. 풀기 = ① 예약자 '' RAW ② 예약일 '' RAW. 한 칸 범위씩, 429 재시도 0, 쓰는 중 끊김 = uncertain. sheets.ts 386 주석·CLAUDE.md 「IT재고 시트 쓰기」의 "예약 칸만 USER_ENTERED" → "예약자 RAW, 예약일만 USER_ENTERED".
- **C5** log pending 줄(잠금)은 **줄 읽기 전에** 만들고 쓰기·finishLog 까지 유지. finishLog 실패면 1번 다시. 잠금 90초 ≫ 라우트 maxDuration 30초.
- **C6** 폭주 막기 = **자기 로그 줄을 먼저 넣고 센 뒤**(자기 포함 > 10 → 거절) 거절 줄로 마감. 시트 읽는 거절(404 등)도 로그에 남아 셈에 들어감.
- **C7** 같은 사람: 전체 문자열 열쇠 같으면 늘 같음(한 글자 이름 포함). 조각 일치(2글자 이상)는 영업웹↔IT 교차 비교에만. 조각 일치로 noop 이면 시트·marks·자산 이력 모두 안 씀.
- **C8** (Q1 = 전부 풀기) `SALES_CAN_RELEASE='all'` 상수, 분기 코드는 남김. expectBy 비교는 **잠금 안에서 방금 읽은 시트 값**으로만, expectBy 없으면 400.
- **C9** 영업웹이 IT 예약(reservedVia it/unknown)을 풀면 log code 를 구분(예 `released_it`) + 자산 이력 메모 "IT 예약 풂 · 영업웹 · 풂: … · 예약자: …", prev_by·prev_date 저장.
- **C10** 영업웹이 푼 IT 예약은 최소 `/asset-history` 에서 바로 보임(필수). IT 재고 리스트 표시는 권장(팀장 판단 — 이번엔 자산 이력까지).
- **C11** §8 답장 초안의 "IT 예약은 본인만 풂" 고침 + 영업웹에 요청: reservedVia 가 it 일 때 풀기 전 확인 창, 자동·일괄 풀기 장치 금지. 선택: 영업웹 출처 IT 예약 풀기 별도 상한(10분 5건 → rate_limited).
- **C12** IT 화면 일괄 예약 = 서버 액션 한 번 **최대 10~15개**(20 은 쓰기 분당 한도에 닿음), 차례로, 429 면 남은 건 멈춤, 21개 이상이면 "나눠 주세요" 안내. `app/page.tsx` 에 maxDuration 정하거나 건수로 맞춤.
- **C13** SQL 전(42P01·PGRST205)만 잠금·기록 없이 줄 확인 쓰기. 그 밖 Supabase 오류는 쓰지 않고 거절.
- **C14** 풀기에서 예약자 비고 날짜만 남은 줄(끊긴 쓰기)은 날짜 칸만 '' 정리, reservedAt 은 예약자가 비면 null.
- **C15** 쓰기 응답 device 와 읽기 창구 devices[] 의 reservedAt·reservedVia 는 같은 함수로. 상태는 쓰기 직전 읽은 줄 → mapRowToAsset. 모든 응답 no-store·CORS 없음, 본문 4KB 는 실제 읽은 바이트로. 키 IT_STOCK_RESERVE_KEY ≥32자·읽기 키·SALES_EXPORT_KEY 와 다를 때만, sha256 + timingSafeEqual. deviceOf 펼치기 금지. IT 출처 예약자는 50자까지(RAW 라 첫 글자 `=+-@'` 거절은 IT 엔 필요 없음 — 막으면 안내 문구 따로).
- **C16** `lib/supabase/server.ts` 상수는 ITAS 커밋(d48d265) 뒤라 지금 가능. `app/actions.ts` 옛 예약 액션 정리 시 오버홀 작업과 겹치지 않게(팀장이 순서 지정). 옛 reserveAssetInSheet·cancelReservationInSheet·writeReservationCells 를 지울 때 forbiddenCols·formulaFill·writeCells 안 건드림. 시트 ID·이름·키 금지. readVerifiedRow 의 기존 console 자산번호 로그는 허용(새 `[it-stock-reserve]` 로그엔 0).
