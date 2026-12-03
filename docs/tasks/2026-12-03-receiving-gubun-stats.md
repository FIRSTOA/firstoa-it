[기획실 도면우]

# 입고 대장 세부구분 카드 · 구매/나감 통계 · 입고에서 사양(→ 구분) 적기 — 설계안 (2026-12-03)

요청 원문: "입고에서도 IT 재고리스트처럼 카드 형식처럼 보이게 해줘 예를들어 27인치 모니터 하면 그게 필터링 되게 해서 보여주고 그게 몇대 들어온건지 보이게 하는거지
그리고 추가로 통계도 필요한거 같아 몇대를 구매했고 몇대가 나갔고 이런것들 그래서 세분구분코드로 통계가 나오게 해주고 그리고 입고 자체에서 세부구분코드를 쓸수있게 해줘야할꺼 같아 자산수정이나 이런거에도 세부구분코드 수정하는 부분이 없네"

작성: 기획실 도면우 · 상태: **사용자 답 받음(2026-12-03) — Q1~Q4 전부 추천안**: Q1 구분 직접 고치기 칸 안 만듦(사양으로 자동) · Q2 새 줄 수식 넣기 + 빠진 약 19줄 되살리기(목록 승인 뒤) 둘 다 예 · Q3 구매·나감·지금 내부재고(렌탈입고 작게 따로) · Q4 사양 없이 입고완료 막지 않고 노란 안내.
크기: **큼** — 네 덩어리. **I** IT재고 읽기를 page 밖으로(선행 고침) · **K** 입고 대장 품목 카드·세부 칩 · **T** 구매·나감 통계 상자 · **G+F** 입고/자산 수정에서 사양 적기(→ 구분 자동) + 앱이 만든 새 줄에 시트 수식 넣기.
배포 두 번: **① I+K+T**(SQL 없음·시트 쓰기 없음 — 지금 바로 가능) · **② G+F**(SQL 한 칸 + 시트 쓰기 경로 추가 — `gubunRule.ts`(C, 다른 직원이 만드는 중) 배포 뒤, integration-rules 전후). ③ 이미 수식이 빠진 줄 되살리기는 팀장 일회 스크립트(승인 뒤).

---

## 사용자에게 보여 줄 요약 (한 쪽)

**무엇이 바뀌나요**
1. **입고 대장에 품목 카드·세부 칩** — IT 재고 리스트처럼 `데스크탑 n대 · 노트북 n대 · 모니터 n대 …` 카드가 생기고, `모니터`를 누르면 아래에 `27인치 12대 · 24인치 30대 …` 칩이 나와요. `27인치`를 누르면 목록이 27인치 모니터만 남고, 표 위에 "표시 15건 · 입고완료 12대 · 입고대기 3대"가 보여요. 노트북·데스크탑은 칩이 구분코드(`U5고사노`, `I5고사데` …)예요.
2. **📊 구매·나감 상자** — 입고 대장 위 상자를 펼치면 기간(이번 달·지난 달·어제·오늘·날짜 고르기)별로 세부구분마다 **구매 n대 · 나감 m대 · 지금 내부재고 k대**가 한 줄로 나와요. 숫자를 누르면 어떤 기기였는지 목록이 떠요.
   - 구매 = 입고 대장에서 '구매입고예정'을 **입고완료한 날** 기준 · 나감 = 자산 이력의 '나간 기기 집계'와 같은 셈(임대중으로 바뀐 기기).
3. **입고에서 사양 적기 → 구분 자동** — 입고 등록·입고완료 창에서 노트북·데스크탑은 사양 여섯 칸(CPU·세대·RAM·SSD·HDD·그래픽)을 적으면 옆에 "구분: U5고사노(자동 계산)"이 바로 보여요. 입고완료하면 IT재고 시트 사양 칸에 들어가고 시트가 같은 구분을 계산해요.
4. **자산 수정에서도 구분이 보임** — IT 재고 수정 창·`✎ 사양 바꾸기` 창에서 사양을 고치면 "구분: I5고사데 → I5고설데"처럼 바뀔 구분이 미리 보여요.

**왜 구분코드를 직접 고치는 칸이 아닌가요**
- 시트의 구분 칸은 **사람이 적는 칸이 아니라 사양 칸을 보고 계산하는 칸(수식)**이에요. 앱이 거기에 글자를 쓰면 그 줄은 계산이 멈춰서(11월 말에 되살렸던 '굳은 줄'과 같아짐) 나중에 사양을 바꿔도 구분이 안 바뀌어요. 그래서 "사양을 적으면 구분이 따라오게" 하는 쪽을 추천해요.

**함께 고치는 문제**
- 지금 입고완료로 앱이 IT재고에 **새로 만든 줄에는 시트 자동 계산(구분·업체명·종료일·오버홀, 모니터는 화면크기·사양)이 안 들어가요**. 오늘 확인: 노트북 1줄은 전부 비었고, 데스크탑 3줄·모니터 15줄은 업체명·종료일이 비어서 **임대가 나가도 시트에 업체명이 안 보여요**.
  → 앞으로 앱이 새 줄을 만들면 바로 옆 줄의 수식을 **그 칸에만** 복사해 넣어요(11월 30일 되살릴 때 쓴 방식). 이미 빠진 줄은 목록을 먼저 보여 드리고 한 번에 고쳐요.
- 모니터 화면크기는 시트가 **모델명으로 '품목항목' 탭에서 찾아** 넣어요. 새 모델이면 품목항목 탭에 한 줄 추가해 주셔야 IT재고에 인치가 보여요(입고 화면·통계는 입고 때 적은 인치를 써서 그대로 보여요).

**여쭤볼 것(추천을 먼저 적었어요)**
1. **구분코드 직접 고치기?** — **추천: 안 만들고, 사양을 적으면 구분이 자동으로 보이게.** 직접 고치는 칸을 원하시면 그 기기는 자동 계산이 멈추고(사양을 바꿔도 구분 그대로), 시트 규칙과 다른 구분이 섞여 통계가 어긋날 수 있어요.
2. **앱이 새로 만든 줄에 시트 수식 넣기 + 이미 빠진 약 19줄 되살리기?** — **추천: 둘 다 예.** 되살리기는 목록(줄 수·자산번호)을 먼저 보여 드리고 승인받아 한 번에. 아니오면 입고에서 사양을 적어도 시트의 구분 칸은 계속 비어요.
3. **통계 칸** — **추천: 구매 · 나감 · 지금 내부재고 세 칸, 렌탈입고(돌아온 렌탈 기기)는 구매와 안 섞고 옆에 작은 숫자.** 반출 보고로 돌아온 기기(회수)까지 칸으로 넣는 건 다음 단계로.
4. **노트북·데스크탑을 사양 없이 입고완료해도 될까요?** — **추천: 막지 않고 노란 안내만**("사양을 안 적으면 IT재고 구분이 비어요 — 나중에 IT 재고 수정에서 적어도 돼요"). 꼭 적어야 완료되게 하면 현장에서 사양을 모를 때 입고완료가 안 돼요.

---

## 0. 조사 결과 — 코드로 확인한 것 / 실측 / 모름

### 0-1 입고 대장 표 `it_receiving_log`(`supabase/receiving_schema.sql`, `lib/receiving.ts`)
- 칸: kind(구매입고예정·렌탈입고예정·수리입고예정) · status(입고대기·입고완료·취소) · category · brand · model · **cpu(글)** · **spec(사양분류 4가지 — 사무용·설계용·저사양·확인필요)** · ram · storage · **screen(글)** · vendor · purchase_price · expected_date · manager · notes · asset_id · serial_number · location · quantity(기타주변기기만 의미) · completed_at · created_at. **구분코드·사양(PC라벨) 칸 없음.** 1줄 = 1대(기타주변기기만 수량).
- 들어오는 길 6개 — 대부분 cpu·screen 이 빔:
  | 길 | 파일 | 채우는 칸 |
  |---|---|---|
  | `＋ 입고 등록` | `components/receiving/ReceivingModal.tsx` | CPU종류·사양분류·RAM·저장용량·화면크기 **글칸**(자산번호 blur 시 `lookupKnownAsset` 이 빈 칸 채움) |
  | `📋 붙여넣기` | `lib/receivingParser.ts` | 표 형식 줄의 `27인치`만 screen, 나머지는 모델명 글에 |
  | `📝 구매입력` | `PurchaseEntryModal.tsx` | 품목·모델명·수량만 |
  | `📷 사진 일괄` | `PhotoBatchImportModal.tsx` → `createAndCompleteReceivingBatch` | 모델·자산번호·시리얼만, **바로 입고완료** |
  | 확인서(철수) 붙여넣기 | `app/confirmForm/actions.ts` | 렌탈입고예정 |
  | 🔧 수리 발주 | `app/actions.ts requestRepair` | 수리입고예정(IT재고 값 복사) |

### 0-2 입고 대장 화면
- `app/receiving/page.tsx`: 입고 대장 `select('*')` **1000줄에서 잘림**(범위 없음) + 위치 목록용으로 **IT재고 5탭 `listAllAssetsUnified`** 를 Promise 로 넘김.
- 입고 액션 7곳이 `revalidatePath('/receiving')`(입고 등록·수정·삭제·입고완료·사진 일괄 …) + `createAsset` 의 `revalidatePath('/')` → **입고완료 한 줄마다 page 를 다시 그려 5탭을 또 읽음**(CLAUDE.md 「속도」 금지 모양 — 입고완료 창은 줄마다 액션을 동시 3개씩 부름 → 20줄 = 5탭 읽기 20번). CLAUDE.md "그대로 남은 위험"에 적힌 것.
- 화면: `ReceivingStats`(상태 카드 4) · `ReceivingFilters`(유형 칩·**품목 칩**·검색) · `ReceivingTable`(18칸, PC 폭 규칙 `.rcv-w-*`·`rcvtable` 컨테이너 쿼리). **세부(인치·구분) 집계 없음.**

### 0-3 입고완료 → IT재고(`app/receiving/actions.ts completeReceiving`)
- IT재고에 그 자산번호가 있으면(귀환자산) `updateAsset` 으로 **위치만**. 없으면 `createAsset({... specLabel: '', gubunCode: '' })` → `createAssetInSheet` → `values.append`(INSERT_ROWS, RAW, A~O 배열 — 수식 자리는 빈 글자, 화면크기는 **값**으로).
- 그래서 앱으로 만든 PC 줄은 **B 사양 빔 + A 구분 수식 없음**(pc-spec-edit R8).

### 0-4 시트 실측 (2026-12-03, 서비스계정 **읽기 전용 scope**, 저장소 밖 스크래치 스크립트, 출력은 개수·수식 모양·화면크기 글자만 — 자산번호·업체명·시트 ID 없음)
- **세 탭 모두 자료 아래에 "수식만 미리 든 빈 줄"이 있음**: 노트북 653줄 · 데스크탑 **13줄** · 모니터 624줄. 사람은 여기에 적어 넣음. 앱 append 는 자료 바로 아래(미리 든 줄 위)에 **새 줄을 끼워** 넣어 수식이 없음(앱 줄이 늘 자료 끝에 있는 것으로 본 추정 — R4).
- 미리 든 줄의 수식 칸(= 그 탭의 "자동 칸"): 노트북 **A 구분·C VGA·D 화면크기·G 품목·K 업체명·L 종료일·O 오버홀** / 데스크탑 **A·C·G·K·L·O** / 모니터 **A 화면크기·B 사양·G·K·L**. **빔프로젝트·기타주변기기 탭은 수식 0.**
- 비고에 `구매입고`/`렌탈입고`(앱 입고완료 표시)가 있는 줄:
  | 탭 | 줄 | 모양 |
  |---|---|---|
  | 노트북 | 3 | 맨 끝(가장 최근) 1줄 = 자동 칸 **전부 빔**. 2줄 = 수식 있음, **B 사양 빔** |
  | 데스크탑 | 4 | A·G·O 수식 있음, **K 업체명·L 종료일 빔 3줄**, B 빔 1줄 |
  | 모니터 | 20 | **15줄 = A 화면크기가 값 + K·L 빔**, 5줄 정상 |
  → 업체명·종료일이 빈 줄은 임대가 나가도 시트에 업체명이 안 보임. 합계 약 19줄 손볼 것(§3 F10).
- 수식 모양: 노트북 D·모니터 A 화면크기 = 모델명(H)으로 **`'품목항목'` 탭(D:E)에서 찾아 `NN인치`** — 모델이 없으면 빈칸. 모니터 B 사양 = `제조사 & " " & 화면크기`. G 품목 = `IF(M="","",품목명)`. K·L = '임대리스트' XLOOKUP. O = '오버홀상세사양' XLOOKUP(O~Y 펼침). A 구분 = 앞 설계 §0-5.
- 모니터 화면크기 값: `27인치` 766 · `24인치` 752 · `32인치` 49 · 38·39인치 각 2 · 23·50·65인치 각 1 · 빈칸 2 → **칩 글자는 `NN인치` 꼴로 맞춤**.

### 0-5 자산 수정 쪽
- `AssetModal`(시트 모드 노트북·데스크탑 = `SpecSlotsEditor` 여섯 칸) — **구분은 어디에도 안 보임**. `SpecChangeDialog` 는 `getAssetSpec` 의 지금 구분을 " · 구분 X"로만 보여 줌(바뀔 구분 없음).
- 시트 A 구분은 금지 칸(`assertWritable`), 화면크기(노트북 D·모니터 A)는 수식이라 `planCellWrites` 가 건너뛰고 주황 안내. → "구분 수정 칸이 없다"는 사용자 말은 맞고, **구조상 사양을 고치는 것이 구분을 고치는 길**.

### 0-6 재사용 후보
`CategoryCards`(품목 카드 모양·클래스) · `SpecBreakdownPanels`(세부 칩 모양 — **다른 직원이 고치는 중이라 이번엔 import·수정 안 함, 모양만 따름**) · `lib/filters.ts countExcluding` 방식 · `lib/inventory/assetWhat.ts whatOf·bucketOf`(세부구분 식 한 곳) · `lib/assetOutbound.ts buildOutboundEvents`(나감) · `app/asset-history/outboundActions.ts`(이력 읽기) · `lib/inventory/gubunRule.ts gubunFromLabel`(만드는 중 — 시트 A 수식 사본) · `lib/inventory/specLabel.ts checkSpecLabel·planSpecEdit` · `components/inventory/SpecSlotsEditor.tsx` · `lib/filters.ts INTERNAL_STOCK_STATUSES` · `app/stocktake/actions.ts loadStocktakeLocations`(시트 읽기를 page 밖 액션으로 옮긴 선례).

### 0-7 모름
- 입고 대장 줄 수(로컬에 Supabase 키 없음) — 이미 1000줄을 넘었는지. → 개발 전 팀장/ops-monitor 가 `select count(*) from it_receiving_log` 한 번.
- 품목항목 탭에 없는 모니터 모델 비율(F6 영향). 입고 등록 때 사양을 실제로 아는 비율(구매입력은 모델명만 받음).

---

## 1. 목표 · 쓰는 사람
- 한 줄 목표: **입고 대장에서 "무엇(세부구분)이 몇 대 들어왔나·나갔나"를 바로 보고, 입고할 때 적은 사양으로 IT재고 구분까지 자동으로 이어지게.**
- 쓰는 사람: IT팀 PC(입고 대장·통계) · 창고 핸드폰(홈 화면 앱 — 입고완료 창·사양 여섯 칸·카드/칩).

## 2. 재사용·확장 지점
| 무엇 | 파일:함수 | 어떻게 |
|---|---|---|
| 시트 읽기 위치 | `app/receiving/page.tsx` | IT재고 읽기를 빼고 새 액션 `loadReceivingInventory`(I1) — `loadStocktakeLocations` 와 같은 방식 |
| 품목 카드 | `components/CategoryCards.tsx` | 클래스(`.category-cards`/`.category-card`)만 재사용, 입고용 새 컴포넌트(Asset 타입이라 그대로 못 씀) |
| 세부 칩 | `SpecBreakdownPanels`(모양만) | 입고용 새 컴포넌트 — 그 파일은 안 건드림 |
| 세부구분 식 | `lib/inventory/assetWhat.ts bucketOf` | 입고 줄·IT재고·나감이 같은 열쇠(K3·T6) |
| 나감 | `lib/assetOutbound.ts buildOutboundEvents` · `outboundActions.getOutboundSummary` | 읽기 부분을 `lib/assetOutboundSource.ts` 로 꺼내 두 액션이 같이(결과 같음) |
| 구분 계산 | `lib/inventory/gubunRule.ts gubunFromLabel`(C) | 입고 줄 사양 → 구분, 사양 창 미리보기 |
| 사양 칸 | `components/inventory/SpecSlotsEditor.tsx` | `category` prop(선택) → 구분 미리보기 줄 추가(넘기지 않으면 지금과 같음) |
| 사양 검사 | `lib/inventory/specLabel.ts checkSpecLabel` | 입고 줄 spec_label 저장 전 서버 검사 |
| 새 줄 쓰기 | `lib/inventory/sheets.ts createAssetInSheet`·`buildRowArray` | 수식 채우기(F), 반환값에 줄 번호·경고 |
| IT재고 조회 | `app/actions.ts lookupKnownAsset` | 반환에 `specLabel` 추가(입고 창 자동 채우기) |
| 못 읽은 탭 띠 | `components/InventoryReadWarning.tsx` | `onRetry`(선택) — 없으면 지금처럼 `router.refresh` |

---

## 3. 결정 · 데이터 설계

### I — IT재고 읽기를 page 밖으로 (①, 선행 고침)
| # | 결정 |
|---|---|
| **I1** | `/receiving` page 는 Supabase(입고 대장)만 읽음. IT재고 5탭은 화면이 열릴 때 새 서버 액션 `loadReceivingInventory(assetIds)` 1번(`app/receiving/inventoryActions.ts`, `'use server'`, **revalidatePath 없음**) + 🔄·못 읽은 탭 띠의 `다시 읽기` 때만. 이유: 0-2 — 액션마다 5탭 다시 읽기를 없애야 F 의 시트 쓰기를 더해도 분당 한도가 안 나빠짐 |
| I2 | 돌려주는 것: `locations`(지금 page 와 같은 계산) · `byAsset`(요청한 자산번호만, `{category, gubunCode, specLabel, screen, model}`) · `inchByModel`(모니터 모델 정규화 → 화면크기, 같은 모델 3대 이상이고 한 값이 2/3 이상일 때만) · `failed`. 입력 자산번호 최대 2000개·각 30자(넘으면 자름) |
| I3 | 입고 대장이 바뀌어도(액션 뒤 page 다시 그림) **다시 안 부름**. 새 자산번호는 그 줄 자체 값(사양·인치)으로 정하고, 모르면 "(구분 모름)" — 🔄 로만 다시 |
| I4 | 못 읽은 탭 띠는 화면이 액션 결과로 그림(`InventoryReadWarning` 에 `failed` 배열 + `onRetry`). consequence = "위치 고르기 목록·구분 칩이 모자랄 수 있어요" |
| I5 | 1000줄: page 가 같은 질의에 `count: 'exact'` → 잘렸으면 표 위 "최근 1000건만 보여요 — 📊 통계는 전부 셈". 줄 전체 읽기는 이번엔 안 함(액션마다 RSC 로 다시 오는 크기 — R6) |

### K — 품목 카드 · 세부 칩 (①)
| # | 결정 |
|---|---|
| **K1** | 상태 카드 아래 **품목 카드 줄**(IT 재고 리스트와 같은 모양): 데스크탑·노트북·모니터·빔프로젝트·기타주변기기 "n대". 누르면 품목 필터(여러 개 OR). 숫자 = 다른 필터(상태·유형·세부·검색)는 그대로 두고 품목만 바꿨을 때 대수(`countExcluding` 방식). **기타주변기기는 수량 합**. 지금 `ReceivingFilters` 의 '품목' 칩 줄은 없앰(카드로 대체) |
| **K2** | 품목이 **하나**일 때 그 아래 `세부 구분` 칩 "27인치 12대" — 노트북·데스크탑 = 구분코드, 모니터 = 인치, 빔·기타 = 모델명. 누르면 좁힘(여러 개 OR), 숫자 = countExcluding. 정렬 = 대수 많은 순, `(구분 모름)` 은 맨 끝 |
| **K3** | 세부 정하기(순수 `lib/receivingDetail.ts receivingDetailOf` 한 곳): **PC** = ① 그 줄 사양(spec_label, ② 배포부터) → `gubunFromLabel` ② IT재고 같은 자산번호(같은 품목)의 구분 ③ 없으면 `bucketOf` 규칙(모델명). **모니터** = ① screen 칸 숫자 ② 모델명 글의 `27인치`·`27"`·`27형`·`27inch` ③ IT재고 같은 자산번호의 화면크기 ④ `inchByModel` ⑤ `(미상)`. 인치 글자 = `NN인치`(소수 한 자리 허용). 결과에 `from`(어디서 정했나 — 표 칸 title 로만) |
| K4 | 표 위 한 줄: "표시 n건 · 입고완료 a대 · 입고대기 b대 · 취소 c대"(기타 수량 합) — "27인치 모니터 몇 대 들어왔나"의 답 |
| K5 | 표에 `구분` 칸 하나(품목 다음, 글자만 — 고치기는 ✎). 핸드폰 카드에선 inline. **PC 폭 1920(표 1578px)·1280(938px) 다시 잼**(CLAUDE.md 입고 대장 표 규칙) |
| K6 | 필터는 화면 state 만(주소 안 남김 — 지금과 같음). 세부 칩은 품목을 바꾸면 비움 |

### T — 📊 구매·나감 상자 (①)
| # | 결정 |
|---|---|
| **T1** | 위치 = 입고 대장, 품목 카드 아래·표 위 접힘 상자 `📊 구매·나감 (세부구분별)`. 펼침 상태는 기기에 기억, **펼쳐 있을 때만** 읽음. 자동 새로 고침 없음(`useAttentivePolling` 도 안 씀) |
| T2 | 기간 칩 = 나간 기기 집계와 같음: 어제 · 오늘 · **이번 달(기본)** · 지난 달 · 날짜 고르기(최대 92일). 본 기간은 이 화면 안에서만 기억, `🔄` 만 다시 |
| **T3** | **구매** = 입고 대장 kind `구매입고예정` · status `입고완료` · completed_at 이 기간 안(한국 날짜). 대수 = 줄 수(기타 = 수량 합). **렌탈입고**(렌탈입고예정 완료)는 작은 숫자로 따로(Q3), 수리입고는 안 셈 |
| **T4** | **나감** = 자산 이력 '나간 기기 집계'와 **같은 셈**(`buildOutboundEvents` — 읽기 부분을 `lib/assetOutboundSource.ts loadOutboundSummary` 로 꺼내 `getOutboundSummary` 와 새 액션이 같이 씀 — 같은 기간이면 숫자가 글자까지 같아야) |
| T5 | **지금 내부재고** = IT재고 지금 값 중 `INTERNAL_STOCK_STATUSES`(상품화준비중·상품화완료), 세부 = `bucketOf(whatOf(asset))`. 기간과 무관 — 칸 이름 "지금 내부재고" |
| **T6** | 묶는 열쇠 = (품목, 세부구분) — 구매 줄은 K3 순서(IT재고 값은 같은 요청에서 읽은 것), 나감은 이력 그대로, 내부재고는 bucketOf. **세 숫자가 같은 열쇠로 한 줄** |
| T7 | 읽기(새 액션 `app/receiving/statsActions.ts getReceivingInOutStats(range)`, 쓰기 0, revalidatePath 없음): 입고 대장 = 필요한 칸만 `id,kind,category,brand,model,screen,spec_label,asset_id,quantity,completed_at,vendor`, **페이지로 끝까지**(spec_label 없으면 42703/PGRST204 + 칸 이름일 때만 빼고 다시) · 이력 = 나간 집계와 같은 두 번 · IT재고 = **요청당 `listAllAssets` 최대 1번**(구매 줄 구분·나감 빈 칸·내부재고가 같이 씀 — `loadOutboundSummary` 에 읽기 함수를 넘겨 한 번만) |
| T8 | 결과: 품목 탭(노트북·데스크탑·모니터·그 밖) → 표(세부 · 구매 · 나감 · 지금 내부재고 · 렌탈입고) + 맨 위 합계 한 줄. 숫자 누르면 목록 창(구매 = 입고완료 날·모델·자산번호·발주처 / 나감 = 나간 날·업체·자산번호·보고/손 — 나간 집계 목록과 같은 모양). 자산번호 누르면 자산 이력 `?q=` |
| T9 | 상자 아래 안내: "구매 = 입고 대장에서 입고완료한 날 기준(시트에 직접 넣은 기기는 안 셈) · 나감 = 자산 이력 '나간 기기 집계'와 같음 · 홈 '이번 달 입고완료'는 렌탈·수리도 세서 다를 수 있어요" |
| T10 | 못 읽은 탭: 그 품목 내부재고 칸 "모름", 구분 못 채운 구매 줄은 모델명 묶음 + 주황 띠 |

### G — 입고에서 사양 적기(→ 구분 자동) · 자산 수정에서 구분 보기 (②)
| # | 결정 |
|---|---|
| **G1** (Q1) | **구분코드는 직접 쓰지 않음** — 사양(PC라벨) 여섯 칸을 적으면 구분이 옆에 "자동 계산"으로 보임(`gubunFromLabel` = 시트 A 수식 사본). 시트 A 칸은 계속 금지 칸. 이유: §0-5, 사용자 요약 |
| **G2** | 입고 등록·수정 창(`ReceivingModal`): 품목 노트북·데스크탑이면 `CPU종류·사양분류·RAM·저장용량` 칸 대신 `SpecSlotsEditor`(빈 칸에서 시작, `category` 넘김 → 구분 미리보기). 예전 줄의 cpu·ram·storage 글은 흐린 한 줄 "예전에 적은 값"으로만(옮기지 않음). 모니터면 화면크기 칸 + 빠른 칩 `24인치 · 27인치 · 32인치` + 모델명에 인치가 있으면 제안 |
| G3 | 자산번호 blur(`lookupKnownAsset`)가 IT재고에서 찾으면 사양 라벨도 빈 칸일 때 채움(반환에 `specLabel` 추가) |
| **G4** | 새 칸 `spec_label` 저장 — 서버가 `checkSpecLabel`(노트북·데스크탑만, 그 밖 품목은 빈 글자로). **SQL 전이면**(42703/PGRST204 + `spec_label`) 그 칸 없이 저장 + 주황 "사양은 SQL 실행 뒤 저장돼요" |
| G5 | 일괄 수정(`BulkEditModal`)에 '사양(PC라벨)' 글칸(같은 검사). 붙여넣기·구매입력·사진 일괄은 빈칸 그대로(나중에 일괄 수정·입고완료 창에서) |
| **G6** (Q4) | 입고완료 창(`ReceivingCompleteModal`): 고른 줄 중 **사양이 빈 노트북·데스크탑**이 있으면 위에 `이 창 PC 사양(빈 줄에 같이 들어감)` 여섯 칸 하나 + 구분 미리보기. 이미 사양이 있는 줄은 줄에 흐리게. **비워도 입고완료는 됨** + 노란 안내 "사양이 없으면 IT재고 구분이 비어요(노트북) / '확인필요'(데스크탑)" |
| **G7** | `completeReceivingWithDetails(id, {…, specLabel?})` → 줄 spec_label 저장 → `completeReceiving` 이 **새 자산이면** `createAsset({...specLabel})` → `createAssetInSheet` 가 B 에 씀(이미 있는 검사 그대로). **귀환자산(IT재고에 이미 있음)은 사양 안 씀**(지금처럼 위치만 — 다르면 안내도 안 함, 범위 밖) |
| **G8** | 자산 수정 창·`✎ 사양 바꾸기` 창: `SpecSlotsEditor` 에 `category` → 미리보기 줄 아래 "구분: U5고사노 → U5고설노 (사양으로 자동 계산)". 시트 지금 구분(`asset.gubunCode` / `getAssetSpec.gubun`)과 지금 사양으로 계산한 값이 다르면 흐린 "시트 지금 구분 X — 계산이 멈춘 줄일 수 있어요". 노트북·모니터 화면크기 칸 아래 "화면크기는 시트가 모델명으로 '품목항목' 탭에서 찾아 넣어요(앱에서 직접 못 바꿈)" |
| G9 | Q1 에서 "직접 고치기"를 고르면 이 설계 밖 — 따로 설계(금지 칸 풀기 + 그 줄 '굳은 줄' 표시 + 이력) |

### F — 앱이 만든 새 줄에 시트 수식 넣기 (② · Q2) — **integration-rules 기준**
| # | 결정 |
|---|---|
| **F1** | 대상 = `createAssetInSheet` 로 **방금 만든 줄**(입고완료 새 자산 · `＋ 재고입력` · 실재고 신규등록 · 품목 바꾸기의 새 탭 줄). 탭 = 노트북·데스크탑·모니터만(빔·기타는 수식 0 → 안 함) |
| **F2** | 방법 = 11-30 되살리기와 같음: 같은 탭 **본보기 줄**의 자동 칸을 **칸마다** `copyPaste`(`PASTE_FORMULA`, 1칸 → 1칸, NORMAL) — `spreadsheets.batchUpdate` 한 요청. **수식 글자를 앱이 만들어 쓰지 않음**(행 번호 맞추기는 시트가 함). 줄 통째·여러 칸 범위 붙이기 금지(PASTE_FORMULA 는 빈 칸도 붙여 값이 지워짐) |
| **F3** | 자동 칸 = 머리줄 역할로: 노트북·데스크탑 = 구분·VGA·품목·업체명·종료일·오버홀날짜(+ 노트북 화면크기) / 모니터 = 화면크기·사양·품목·업체명·종료일(+ 용도구분 — 본보기가 수식일 때만). **그 밖 칸은 어떤 경우도 안 붙임**(값 칸 B 사양[PC]·F·H·I·J·M·N, 예약, P~Y) |
| **F4** | 본보기 고르기(순수 `lib/inventory/formulaFill.ts planFormulaFill`): 새 줄 r 주변을 **한 번** 읽음(머리줄 + `A{max(2,r−10)}:Z{r+5}`, formattedValue·formulaValue, 탭 gid) → **아래쪽 먼저**(자산번호 빈 미리 든 줄), 없으면 위쪽 — **필수 자동 칸이 전부 수식**인 가장 가까운 줄. 없으면 안 붙이고 경고 |
| **F5** | 새 줄 확인: 같은 읽기에서 r 줄 자산번호 = 대상(공백·대소문자 무시)이 아니면 **안 붙임**. 붙이는 칸은 **지금 빈 칸만**(값·수식이 있으면 그 칸 건너뜀 → 여러 번 불러도 같음). 오버홀날짜는 그 오른쪽 10칸(펼침 자리)이 다 빌 때만 |
| **F6** | 새 줄 만들 때 **노트북·모니터는 화면크기 값을 안 씀**(그 자리는 수식 칸 — 본보기 수식이 모델명으로 채움). 빔은 지금처럼 값. 모델이 품목항목에 없으면 IT재고 인치가 빈칸(R3) |
| **F7** | 실패(읽기·붙이기 429·권한·끊김)는 **던지지 않음** — 새 줄은 이미 생겼으니 성공 + `warnings` "IT재고에 줄은 만들었는데 자동 계산 칸(구분·업체명 등)을 못 채웠어요 — 시트에서 위 줄 수식을 끌어 내려 주세요". (던지면 입고 대장이 입고대기로 남고 다시 누르면 '이미 존재하는 자산번호'.) 429 면 다시 안 함 |
| **F8** | 횟수: 한 줄 = 읽기 1 + 쓰기 1 더함. **여러 줄은 모아서**: 사진 일괄(`createAndCompleteReceivingBatch`, 한 요청) = 줄마다 `defer` → 끝에 탭마다 읽기 1·쓰기 1. 입고완료 창(화면이 줄마다 액션, 동시 3) = 줄마다 `defer` → 화면이 다 끝난 뒤 `fillReceivedFormulas(입고 줄 id들)` 1번. 단건(재고입력·품목 바꾸기·실재고 신규등록) = 바로(inline) |
| F9 | `fillReceivedFormulas` 는 누구나 부를 수 있는 액션 → **입고 줄 id 만 받음**: 서버가 그 줄을 다시 읽어 status 입고완료 · completed_at 10분 안 · 자산번호 있음인 것만, 줄 번호는 액션이 돌려준 힌트(다르면 색인 1번). 임의 자산번호로 남의 줄을 못 채우게 |
| F10 | 로그 = 탭·칸 글자·자산번호·HTTP 상태만(값 없음). 이력 '신규 등록' 줄의 `what.detailCode` = 사양이 있으면 `gubunFromLabel` 결과(시트 읽기 0) |
| **F11** | 이미 수식이 빠진 앱 줄(실측 약 19줄)은 앱 기능 아님 — **팀장 일회 스크립트**(11-30 방식, 저장소 밖): 미리보기 목록 → 사용자 승인 → 한 번에 → 사후 탭 수식 칸 수 = 이전 + 쓴 칸. 모니터 15줄은 A 화면크기가 값 → 수식으로 바꾸면 인치가 품목항목 기준으로 바뀔 수 있어 미리보기에 "지금 값 / 품목항목 값" |

**연동 규칙 기준(integration-rules 전·후 대조 — 하나라도 어기면 그 코드 푸시 금지)**
1. `values.append` 호출 인자: 바뀌는 건 노트북·모니터 화면크기 자리가 빈 글자가 되는 것뿐(F6). RAW·INSERT_ROWS·A~O 크기·사양 B(검사 통과 값) 그대로. 색인 `rowByAssetId.set` 그대로.
2. 붙이기 요청은 `spreadsheets.batchUpdate` 의 `copyPaste` 만, `pasteType: 'PASTE_FORMULA'`, source·destination 모두 **1칸**, sheetId = 같은 읽기에서 받은 그 탭 gid, destination 행 = 확인한 새 줄. `values.update`·`values.batchUpdate` 로 수식 칸에 쓰는 코드 없음.
3. 붙이는 칸 ⊂ F3 자동 칸(머리줄 역할로 찾은 것, -1 이면 빼기) ∩ 본보기에서 수식 ∩ 새 줄에서 빈 칸. 금지 칸 목록(`forbiddenCols`)과 별개로 **자동 칸 목록**을 한 곳(`formulaFill.ts`)에 두고 `assertWritable` 과 섞지 않음(값 쓰기는 여전히 금지).
4. 새 줄 자산번호 확인(F5) 없이 붙이는 길 없음. 본보기 줄이 새 줄과 같으면 안 됨.
5. 실패는 warnings 만(F7) — `createAssetInSheet` 가 붙이기 실패로 던지지 않음. 반대로 append 실패는 지금처럼 던짐.
6. 읽기 횟수: 한 줄 inline = 읽기 +1(`spreadsheets.get` 1번)·쓰기 +1. defer 모음 = 탭마다 읽기 1·쓰기 1(+ 색인 다시 만들기 최대 1번). 반복문 안에서 탭 목록 다시 읽기 없음. 429 재시도 없음.
7. 출고 준비 재고 반영·반출 재고·실재고 위치 이동·사양 바꾸기(이미 있는 줄 쓰기 `writeCells`) 경로 diff 0.
8. 로그·warnings 에 줄 값(비고·업체명·모델) 없음.
9. 라이브 1건(사용자가 정한 실제 입고 한 대): 입고완료 전후 새 줄을 FORMULA 로 읽어 자동 칸이 본보기와 같은 모양(행 번호만 다름)·오류 표시 0·탭 전체 수식 칸 수 = 이전 + 붙인 칸 · B 사양 = 입고 창 값 · A 구분 = `gubunFromLabel` 값.

### SQL (데이터실 — `supabase/receiving_schema.sql` 맨 끝 블록, sql-review 뒤 사용자 실행)
```sql
-- 블록 S (2026-12-03): 입고 때 적는 사양(PC라벨) — 구분은 이 값으로 계산(저장 안 함)
alter table public.it_receiving_log
  add column if not exists spec_label text not null default '';  -- 노트북·데스크탑만: CPU/세대/RAM/SSD/HDD/그래픽 (예 U5/225/16/512/X/내장)
create index if not exists it_receiving_log_completed_idx
  on public.it_receiving_log (completed_at) where status = '입고완료';  -- 📊 기간 읽기
```
- 보안 모델 그대로(RLS 켬·정책 없음 — 칸만 더함). 구분코드 칸은 안 만듦(G1 — 계산값을 저장하면 시트 수식과 어긋날 때 둘 중 무엇이 맞는지 모름). 옛 줄 되채우기 없음.
- 코드는 SQL 전에도 동작(G4·T7 — 칸 없음 판정은 42703/PGRST204 + 칸 이름 `spec_label` 낱말일 때만, 권한 오류는 오류).

---

## 4. 화면 흐름

**PC — 입고 대장**
1. 열기 → 표·상태 카드 먼저(Supabase). 잠시 뒤 IT재고 도착(위치 목록·구분 채움, 못 읽으면 주황 띠 + 🔄).
2. 품목 카드 `모니터 42대` → 아래 `27인치 12대 · 24인치 30대` 칩 → `27인치` → 표가 좁혀지고 위에 "표시 15건 · 입고완료 12대 · 입고대기 3대". 상태 카드 `입고완료`를 같이 누르면 "27인치 입고완료 12대".
3. `📊 구매·나감` 펼침 → 이번 달: 모니터 탭 `27인치 · 구매 12 · 나감 9 · 지금 내부재고 40 · 렌탈입고 1`, 맨 위 "이번 달 구매 31대 · 나감 27대". `지난 달` 칩·날짜 고르기.
4. 숫자 누름 → 목록 창(입고완료 날·모델·자산번호·발주처 / 나간 날·업체·자산번호) → 자산번호 → 자산 이력.
5. (②) `＋ 입고 등록` → 노트북 → 사양 여섯 칸 → 옆 "구분: U5고사노(자동)" → 저장 → 표 `구분` 칸에 U5고사노.
6. (②) 줄 골라 `입고완료` → 위치·자산번호 + (사양 빈 PC 가 있으면) 사양 여섯 칸 하나 → 확인 → IT재고 새 줄: B 사양 + 자동 칸 수식(구분·업체명 …) — 못 채우면 주황 알림.
7. (②) IT 재고 리스트 `✎` 또는 자산 상세 `✎ 사양 바꾸기` → 여섯 칸 아래 "구분: I5고사데 → I5고설데 (자동)".

**핸드폰 — 창고**
1. 상태 카드 4칸 → 품목 카드(3열/2열 — 지금 `.category-cards` 핸드폰 규칙) → 세부 칩(줄바꿈) → 유형·검색은 `⚙︎ 필터` 안(MobileFilterRows 그대로).
2. 칩 누르면 카드 목록(m-cards — 제목 모델명, `구분` inline) + 위 합계 한 줄.
3. `📊` 상자: 기간 칩 가로 한 줄, 품목 탭, 표 = m-cards(제목 = 세부, 배지 = 구매, inline 나감·지금), 목록 창 = 아래 시트.
4. (②) 입고완료 창(아래 시트): 위치 → PC 사양 여섯 칸(3×2, 16px, 숫자 자판) + 구분 미리보기 → 줄별 자산번호(사진 스캔 그대로).

---

## 5. 작업 분해

### 5-계약(먼저 정함 — 이름은 다듬어도 모양은 유지)
```ts
// lib/receiving.ts (developer A, 가장 먼저 — 10분 일)
ReceivingEntry += specLabel: string;            // 없으면 ''
ReceivingRow   += spec_label?: string;
ReceivingInput += specLabel?: string;           // 선택 — undefined 면 insert/update 에 칸을 안 보냄(SQL 전 다른 길 안 깨짐)
export function isMissingSpecLabelColumn(err: { code?: string|null; message?: string|null } | null): boolean;

// lib/receivingDetail.ts (순수, developer B)
export type ReceivingLive = { byAsset: Record<string, { category: string; gubunCode: string; specLabel: string; screen: string; model: string }>;
  inchByModel: Record<string, string> };
export type ReceivingDetail = { bucket: string; from: 'spec' | 'screen' | 'modelText' | 'stock' | 'stockModel' | 'model' | 'none' };
export function inchLabel(text: string): string;                 // '27' '27인치' '27"' '23.8형' '27inch' → '27인치'|'23.8인치' / 못 읽으면 ''
export function receivingDetailOf(e: Pick<ReceivingEntry, 'category'|'model'|'screen'|'assetId'|'specLabel'>,
  live?: ReceivingLive, gubunOf?: (cat: '노트북'|'데스크탑', label: string) => string): ReceivingDetail;   // ① 배포는 gubunOf 없이
export function unitsOf(e: Pick<ReceivingEntry, 'category'|'quantity'>): number;   // 기타주변기기 = quantity, 그 밖 1
export type ReceivingView = { kind: string|null; status: string|null; categories: string[]; details: string[]; term: string };
export function filterReceiving(entries, view, detailOf): ReceivingEntry[];
export function countReceivingExcluding(entries, view, detailOf, dim: 'categories'|'details', value: string): number;   // 대수(unitsOf 합)

// lib/receivingStats.ts (순수, developer B)
export type InOutRow = { bucket: string; purchase: number; rental: number; out: number; internal: number | null;
  purchaseItems: { date: string; model: string; assetId: string; vendor: string; kind: 'purchase'|'rental' }[]; outEvents: OutboundEvent[] };
export type InOutStats = { from: string; to: string; totals: { purchase: number; rental: number; out: number };
  groups: { category: string; rows: InOutRow[] }[] };
export function buildInOutStats(input: { receiving: …; outboundEvents: OutboundEvent[]; inventory?: { assets: Asset[]; failedCategories: string[] };
  gubunOf?: … }): InOutStats;

// lib/assetOutboundSource.ts (server-only, developer B) — outboundActions 의 읽기 부분을 그대로 옮김
export async function loadOutboundSummary(range, opts?: { readInventory?: () => Promise<InventoryRead> }):
  Promise<{ ok: true; summary: OutboundSummary; events: OutboundEvent[]; failed: TabReadFailure[] } | { ok: false; error: string }>;

// app/receiving/inventoryActions.ts ('use server', revalidatePath 없음)
export async function loadReceivingInventory(assetIds: string[]):
  Promise<{ ok: true; locations: string[]; live: ReceivingLive; failed: TabReadFailure[] } | { ok: false; error: string }>;
// app/receiving/statsActions.ts ('use server', revalidatePath 없음)
export async function getReceivingInOutStats(range: { from: string; to: string }):
  Promise<{ ok: true; stats: InOutStats; failed: TabReadFailure[] } | { ok: false; error: string }>;

// lib/inventory/formulaFill.ts (순수, developer A)
export const AUTO_ROLES: Record<'노트북'|'데스크탑'|'모니터', { required: AutoRole[]; optional: AutoRole[] }>;
export function planFormulaFill(input: { category; header: HeaderRoles; rows: { rowNumber: number; cells: RowCell[] }[];
  targets: { assetId: string; rowNumber: number }[] }): { copies: { fromRow: number; toRow: number; col: number }[]; skipped: { assetId: string; reason: string }[] };

// lib/inventory/sheets.ts (developer A)
createAssetInSheet(asset, ctx?, opts?: { formulaFill?: 'inline' | 'defer' }): Promise<{ rowNumber: number | null; warnings: string[] }>;   // 기본 inline
export async function fillAutoFormulas(category: string, targets: { assetId: string; rowHint?: number }[]): Promise<{ filled: string[]; warnings: string[] }>;

// app/actions.ts (developer A): createAsset(asset, memo?, opts?) → ActionResult(warnings·created?: {category,rowNumber}) · lookupKnownAsset 반환 += specLabel
// app/receiving/actions.ts (developer A): completeReceivingWithDetails(id, { location, assetId, serialNumber, specLabel? }) →
//   { ok: true; warnings?: string[]; created?: { category: string; rowNumber: number | null } } | { ok: false; error }
//   export async function fillReceivedFormulas(receivingIds: string[]): Promise<{ ok: true; warnings: string[] } | { ok: false; error: string }>;  // revalidatePath 없음
```

### 5-직원 (파일이 안 겹치게)
| 직원 | 할 일 | 파일(이것만) | 배포 |
|---|---|---|---|
| **db-schema** | §3 SQL 블록 S | `supabase/receiving_schema.sql` | ② 전 |
| **sql-review** | 블록 S 검사 → 사용자에게 | — | ② 전 |
| **developer A** (**opus** — 시트 쓰기 핵심) | ① `lib/receiving.ts` 타입 먼저(B·C 에 넘김) ② F1~F10: `formulaFill.ts`(순수)·`createAssetInSheet`(defer/inline·화면크기 F6·반환값)·`fillAutoFormulas` ③ `createAsset` warnings·opts, `lookupKnownAsset` specLabel ④ G4·G7: 입고 액션 spec_label 저장·SQL 전 다시·`completeReceivingWithDetails` specLabel·defer·`fillReceivedFormulas`(F9)·사진 일괄 끝에 모아 채우기, warnings 돌려주기 | `lib/receiving.ts` · `lib/inventory/formulaFill.ts`(새) · `lib/inventory/sheets.ts` · `app/actions.ts` · `app/receiving/actions.ts` | ①은 ①타입만, 나머지 ② |
| **developer B** (sonnet) | I1·I2·I5 · K3 순수 · T3~T10 · 나감 읽기 꺼내기(결과 같음) | `app/receiving/page.tsx` · `app/receiving/inventoryActions.ts`(새) · `app/receiving/statsActions.ts`(새) · `lib/receivingDetail.ts`(새) · `lib/receivingStats.ts`(새) · `lib/assetOutboundSource.ts`(새) · `app/asset-history/outboundActions.ts`(읽기를 새 파일로 — 겉모양·결과 그대로) | ① (② 때 `gubunOf` 연결 한 줄씩) |
| **ui-designer** (sonnet) | K1·K2 카드·칩 모양, K4 합계 줄, K5 표 `구분` 칸(1920·1280 폭 다시 잼·`rcv-g*` 숨김 순서 판단), T1·T8 상자·표·목록 창 CSS(클래스 이름은 보고에), 핸드폰 m-cards·아래 시트, 1920·1280·390 확인 | `components/receiving/ReceivingCategoryCards.tsx`(새) · `components/receiving/ReceivingDetailChips.tsx`(새) · `components/receiving/ReceivingTable.tsx` · `components/receiving/ReceivingFilters.tsx`(품목 칩 줄 빼기) · `app/globals.css`(PC 규칙은 핸드폰 블록 앞) | ① |
| **developer C** (sonnet) | 화면 잇기: `ReceivingPage`(I3·I4 액션 부르기·띠, K 필터 state, T 상자 자리, ② 입고완료 뒤 `fillReceivedFormulas`·warnings 주황), `📊` 상자(데이터·기간 기억 — 모양은 디자인실 클래스), G2·G5·G6 창, G8 사양 칸 구분 미리보기·안내 | `components/receiving/ReceivingPage.tsx` · `components/receiving/ReceivingInOutBox.tsx`(새) · `ReceivingModal.tsx` · `BulkEditModal.tsx` · `ReceivingCompleteModal.tsx` · `components/inventory/SpecSlotsEditor.tsx` · `components/inventory/SpecChangeDialog.tsx` · `components/AssetModal.tsx` · `components/InventoryReadWarning.tsx`(`onRetry`) | ① 상자·카드 / ② 창들 |
| **integration-rules** | ② 구현 **전**(§3 연동 규칙 기준 1~8 확정 — 특히 copyPaste 1칸·자동 칸 목록·F7 던지지 않음) · **후**(diff 대조 + 라이브 9) | — | ② |
| **qa-checker** | §8 | — | ①·② |
| **팀장** | 사용자 답 반영 · 라이브 1건 · F11 일회 스크립트(승인 뒤) · 설명서 `receiving`·`inventory`(**C 의 설명서 고침 뒤** — 같은 파일 `lib/manual/docs/inventory.ts`) + `updated` · `lib/releases.ts` · CLAUDE.md 새 절(입고 세부·통계·새 줄 수식 채우기·화면크기 품목항목) | 위 파일 | 각 배포 |

**안 건드리는 파일(동시 개발 중 — C)**: `lib/inventory/gubunRule.ts`(import 만, ② 부터) · `lib/stockForecast/*` · `components/InventoryPage.tsx` · `components/SpecBreakdownPanels.tsx` · `components/StockForecastBox.tsx`. `AssetModal` 은 InventoryPage 가 그리지만 이번엔 AssetModal 파일 안만 고침(InventoryPage 의 prop 변화 없음).

**순서**
- ①: A 의 `lib/receiving.ts` 타입(spec_label 읽기만) → B ∥ ui-designer → C → qa → deploy-check → 배포. (SQL·시트 쓰기·gubunRule 없음)
- ②: C(예측 상자) 배포로 `gubunRule.ts` 들어온 뒤 → db-schema → sql-review → 사용자 SQL → integration-rules(전) → A ∥ C(창) → B `gubunOf` 연결 → integration-rules(후) → qa → deploy-check → 배포 → 팀장 라이브 1건.
- ③: 사용자 승인 뒤 F11 일회 스크립트(integration-rules 확인).

---

## 6. 위험 · 열린 질문

**위험**
- **R1 (가장 큼) 시트 쓰기 경로 추가** — 11-30 일회 스크립트에서만 쓰던 `copyPaste` 를 앱이 매번 씀. 잘못된 줄에 붙이면 남의 줄 빈 자동 칸이 수식으로 채워짐 → F5(자산번호 확인·빈 칸만)·F9(입고 줄 id 만)·integration-rules 전후·라이브.
- **R2 쓰기 한도(분당 60 — 서비스계정 하나)**: 줄마다 append + 붙이기 = 쓰기 2. 입고완료 30줄을 줄마다 붙이면 닿음 → F8(모아서 1번). 실재고 신규등록·재고입력은 줄마다(드묾). 붙이기 실패는 경고뿐이라 입고완료 자체는 안 막힘.
- **R3 모니터 화면크기가 품목항목 기준** — 품목항목에 없는 새 모델은 IT재고 인치가 빈칸(지금은 앱이 적은 값이 들어감). 입고 화면·통계는 입고 줄 인치를 먼저 써서 영향 적음, 재고 현황판·IT 재고 리스트는 '(미상)'. 사용자에게 "새 모델은 품목항목에 한 줄" 안내.
- R4 append 가 "자료 바로 아래·미리 든 줄 위"에 끼운다는 것은 실측 추정(앱 줄 위치 = 자료 끝) — 본보기는 위·아래 둘 다 보고 필수 칸이 전부 수식인 줄만(F4)이라 어긋나도 안전. 데스크탑은 미리 든 줄이 13줄뿐 → 다 쓰면 위쪽 사람 줄이 본보기.
- R5 `gubunRule.ts` 는 시트 수식 사본(앞 설계 R17) — 수식이 바뀌면 입고 화면 미리보기·입고 줄 구분이 시트와 다를 수 있음. 입고완료 뒤엔 IT재고(시트 계산)가 진짜.
- R6 입고 대장 1000줄 잘림 — 카드·칩 숫자는 불러온 줄 기준(I5 안내). 통계는 전부. 줄 수를 개발 전에 셀 것(0-7).
- R7 사양 없이 입고완료하면 구분이 빔(Q4). 예전 입고 줄의 cpu·ram·storage 글은 옮기지 않음 → 예전 PC 대기 줄은 모델명 묶음.
- R8 통계 구매는 앱 입고 대장만, 나감은 자산 이력만 — 시트를 직접 고친 입출고는 안 셈(T9 안내). 렌탈 반납은 이제 반출 보고(IT재고 오버홀대기)로 들어와 입고 대장 렌탈입고가 작을 수 있음.
- R9 전송량: 📊 를 열 때 이력 두 번 + 입고 대장 기간 줄(칸 좁게) + 시트 1번 — 접힘 기본·자동 새로 고침 없음·본 기간 기억. 입고 화면 열기는 시트 1번(지금과 같음), 액션 뒤 시트 0(지금보다 줄어듦).
- R10 `SpecSlotsEditor` 공용 — 확인서 쪽 사양 바꾸기 창에도 구분 줄이 보이게 됨(더하기만, category 안 넘기면 지금과 같음).
- R11 입고완료 창이 끝난 뒤 `fillReceivedFormulas` 를 화면이 못 부르면(창 닫힘·끊김) 그 줄은 수식 없음 = 지금과 같음 → 경고 + F11 같은 방식으로 나중에.
- R12 개인정보: 통계 목록에 발주처·업체명이 보임 — 이미 입고 대장·자산 이력에 보이는 값. 로그인 붙일 때 `/receiving` 액션(새 두 개 포함) 같이 막을 것.

**열린 질문 — 사용자에게(맨 위 요약과 같음, 추천 먼저)**
- **Q1** 구분코드 직접 고치기? → 추천: **안 만듦**, 사양을 적으면 자동(G1). 직접 고치면 그 줄 자동 계산이 멈춤.
- **Q2** 앱이 새로 만든 줄에 시트 수식 넣기(F) + 이미 빠진 약 19줄 되살리기(F11)? → 추천: **둘 다 예**(되살리기는 목록 승인 뒤). 아니오면 F 빠짐 → 입고 사양은 시트 B 에 들어가도 구분 칸은 계속 빔.
- **Q3** 통계 칸 → 추천: **구매 · 나감 · 지금 내부재고**, 렌탈입고는 작게 따로, 반출로 돌아온 기기는 다음 단계. 위치 = 입고 대장.
- **Q4** 사양 없이 입고완료 → 추천: **막지 않고 노란 안내**(G6).

**팀장이 개발 전에 할 것**: 입고 대장 줄 수 세기(0-7) · 라이브 시험에 쓸 실제 입고 한 대를 사용자와 정하기(F 라이브 9).

**2단계 후보(이번엔 안 함)**: S1 반출 보고로 돌아온 기기(회수)를 통계 칸으로(자산 이력 `임대중 → 다른 곳` 줄 — 나간 집계가 이미 같이 읽음) · S2 앱이 '품목항목' 탭에 새 모니터 모델 한 줄 넣기 · S3 시트 A 가 빈 줄(수식 없음)을 앱 읽기에서 `gubunRule` 로 채워 보이기(`mapRowToAsset` — IT 재고 리스트·예측 숫자가 바뀌므로 C 와 같이 판단) · S4 입고 대장 기간 필터 · S5 통계 엑셀 내보내기.

---

## 7. 하지 않을 것(범위 밖)
- 시트 A 구분·화면크기 등 **수식 칸에 값 쓰기**(Q1 B 를 고르면 따로 설계) · 금지 칸 목록 풀기.
- '품목항목'·'오버홀상세사양'·'임대리스트' 탭 쓰기, 빔·기타주변기기 탭 수식(수식 0).
- 이미 있는 줄(사람이 만든 줄 포함)의 빈 자동 칸을 앱이 알아서 채우기 — F 는 **방금 만든 줄만**, 옛 줄은 F11 일회.
- 귀환자산 입고완료 때 IT재고 사양 덮어쓰기 · 예전 입고 줄 cpu·ram·storage → 사양 라벨 옮기기.
- 입고 보고 카톡 글(`lib/receivingReport/message.ts`)에 사양·구분 넣기(글자 그대로).
- `IT 재고 리스트`(`InventoryPage`)·`SpecBreakdownPanels`·재고 현황판·예측 상자 변경, `gubunRule.ts` 수정.
- 입고 대장 전체 줄 읽기(1000줄 넘김) · 목록 기간 필터 · 홈 카드 · 자동 알림.

## 8. 검사 기준 (qa-checker)
1. `npx tsc --noEmit` · `npm run build`(prebuild 포함).
2. Node 시험(순수): `inchLabel` — `27`·`27인치`·`27"`·`23.8형`·`LS27…` 모델 글(→ '' — 모델 코드 숫자는 안 읽음)·`27inch` / `receivingDetailOf` — 순서 ①~⑤(모니터)·①~③(PC), 다른 품목 IT재고 값 안 씀 / `unitsOf` 기타 수량 / `countReceivingExcluding` = 실제 좁힌 결과 대수 / `buildInOutStats` — 같은 열쇠로 세 숫자 한 줄·렌탈 따로·수리 안 셈·못 읽은 탭 내부재고 null / `planFormulaFill` — 아래 본보기 우선·위로 대체·필수 칸 하나라도 수식 아니면 본보기 아님·새 줄 자산번호 다르면 skip·값 있는 칸 건너뜀·오버홀 펼침 자리 확인·빔/기타 copies 0.
3. **나감 숫자 같음**: 같은 기간 `getOutboundSummary`(꺼내기 전·후) 결과 JSON 같음, 📊 의 나감 합 = 나간 집계 total.
4. 시트 읽기 횟수(네트워크/로그): 입고 화면 열기 = `listAllAssets` 1번, 입고 등록·수정·삭제·입고완료 액션 뒤 5탭 읽기 **0**, 📊 열기 = 최대 1번, 같은 기간 다시 보기 0.
5. select 칸: 통계 입고 대장 읽기에 `*`·jsonb 없음, 페이지로 끝까지. 새 액션 두 개에 revalidatePath 없음.
6. ② 시트: integration-rules 기준 1~8 통과 보고 확인 · `copyPaste` 외 수식 칸 쓰기 없음 · 붙이기 실패가 입고완료를 실패로 만들지 않음 · `fillReceivedFormulas` 가 10분 넘은·입고완료 아닌 줄을 거절.
7. SQL 전(블록 S 없음)에도: 입고 화면 열림·등록·입고완료·📊 동작, 사양 넣으면 주황 안내.
8. 화면 1920·1280·390: 입고 표 가로 스크롤 없음(900px 이상), 카드·칩·📊 핸드폰 m-cards·아래 시트·입력 16px, `구분` 칸 폭 합계.
9. 설명서 `receiving`(카드·칩·📊·사양 칸·수식 채우기 안내)·`inventory`(사양 창 구분 미리보기) `updated` · `lib/releases.ts` · CLAUDE.md 절.
