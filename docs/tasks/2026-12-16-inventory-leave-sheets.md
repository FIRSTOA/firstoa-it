# IT 재고 — 구글시트에서 앱 DB(Supabase)로 옮기기

2026-12-16 기획실(도면우) 설계안 — **조사·설계만. 코드 변경 0.**

사용자 결정(2026-12-16): "구글시트 연동은 이제 끊을거야" → 범위를 되물어 **"지금부터 앱 DB 로 옮기기 시작"** 을 고름.
(고르지 않은 것: "나중에 · 지금은 시트가 원본" / "오버홀만 끊은 것")

> **작은 일 아님.** 시트 5탭 약 3,000대, 읽는 코드 29곳·쓰는 코드 8곳, 영업웹 창구 3개가 매달려 있습니다.
> 한 번에 하지 않고 **네 단계**로 나눕니다. 단계마다 **그것만 해도 쓸모가 있고**, **한 줄 커밋으로 되돌릴 수 있게** 설계했습니다.

같은 날 사용자가 함께 요청한 **입고 여러 줄 한 번에 · 일괄수정 · 사양 빗금 입력 · 소문자→대문자 · 중복 자산번호 막기** 는
별도 설계 **`docs/tasks/2026-12-16-receiving-batch-and-spec-input.md`** 로 넘깁니다(다른 기획자가 쓰는 중). 여기서는 다시 다루지 않고,
§7 에 **"그 설계가 이 공사 어디에 얹히는지"** 만 적습니다.

---

## 0. 사용자에게 물을 것 (답을 받고 진행 — 추천안을 먼저 적었습니다)

| # | 물음 | 추천안(이대로면 "추천대로"라고만 답해 주세요) | 왜 묻나 |
|---|---|---|---|
| **Q1** | 시트를 끊으면 **사람이 구글시트를 직접 열어 고치던 일**은 어떻게 할까요? | **②단계부터 "시트에서 고치지 말고 앱에서"** 로 바꾸고, IT재고 5탭은 **보기 전용**(편집 권한을 IT 몇 명만)으로 바꿉니다. 지금 시트에서만 되던 것(모니터 `용도구분`·`높이변경`, 새 모니터 모델 인치)은 **앱에 칸을 만들어 드립니다.** | 가장 큰 생활 변화입니다. 시트를 고치는 분이 IT 밖에도 있으면 미리 알려야 해요 |
| **Q2** | 기기 줄의 **업체명·종료일(K·L)** 을 임대리스트(works)에서 **바로 읽을까요?** | **예.** 지금 시트의 그 두 칸은 시트 안 '임대리스트' 탭이 **12-03쯤부터 멈춰** 낡았을 수 있어요 — works 를 바로 읽으면 **오히려 맞는 값**이 됩니다. **다만 '종료일'이 임대리스트의 어느 칸인지 저장소에 기록이 없습니다** → 시트 K2·L2 칸을 눌러 **수식 글자 그대로**(값 말고) 복사해 주세요 | 짐작으로 고르면 모든 기기의 종료일이 틀어집니다 |
| **Q3** | 시트에 이미 있는 **약 3,000대**를 언제 한 번에 옮길까요? | **①단계에서 하루 한 번(+ 단추) 통째로 읽어 담기.** 시트가 그대로 원본이라 **이사하는 날이 따로 없고**, 중간에 그만둬도 잃는 게 없습니다 | "어느 날 다 옮긴다"는 되돌리기가 어렵습니다 |
| **Q4** | 다 끝난 뒤 **IT재고 시트 5탭**은 어떻게 할까요? | **지우지 말고 보기 전용으로 남김.** 1행 옆에 "이 시트는 YYYY-MM-DD 부터 안 씁니다 — 앱에서 보세요" 를 크게. 수식·IMPORTRANGE 를 그냥 두면 **낡은 값을 계속 그럴듯하게** 보여 주니 그 안내가 꼭 필요해요. **소모품구매판매·판매리스트·품목항목 탭은 이번 범위 밖**(계속 씁니다) | 지우면 되돌릴 수 없고, 남기면 헷갈립니다 |
| **Q5** | **영업웹**(IT 재고 목록·기기 상세 창구)에 미리 알릴까요? | **예 — ②단계 배포 전에 한 번.** 칸 이름·약속(`it-stock/1`·`it-device/1`)은 **그대로 둘 거라 영업웹 코드는 안 고쳐도 됩니다.** 알릴 내용은 두 가지 — ⓐ 숫자가 **몇 분 늦을 수 있음**(지금은 시트 실시간) ⓑ 기기 상세 사양이 **다시 채워짐**(12-16 에 끊긴 오버홀 연결을 앱에서 직접 읽어서) | 숫자가 달라 보이면 영업이 먼저 놀랍니다 |

보너스(답 없어도 진행 가능):
**Q6** 모니터 탭 `높이변경` 칸은 1,622줄 중 1,585줄이 빈칸이고 값도 `X`·`가능`·`O` 로 제각각입니다(2026-12-15 실측). 추천: **그 칸은 옮기지 않고 버림** — 부가기능(커브드·높이조절)은 지금처럼 제조사 칸 글자로 판정합니다.

---

## 1. 한 줄 목표 · 쓰는 사람

- **목표**: IT 재고의 **원본을 구글시트에서 앱 DB(Supabase 서울)로 옮긴다.** 시트는 ③까지 거울로만 남기고 ④에서 끊는다.
- **쓰는 사람**: IT팀원 **PC**(목록·수정·일괄수정·통계) + 창고·현장 **핸드폰**(실재고 조사·반출·입고·위치 바꾸기). 화면은 지금 것을 그대로 쓰고 **"어디서 읽고 쓰는지"만 바뀝니다.**
- **왜 지금**: ⓐ 오버홀 시트 연결을 12-16 에 끊어서 **IT재고 O~Y(상세 사양)가 이미 멈춤** ⓑ 시트 안 '임대리스트' 탭이 12-03쯤부터 멈춰 **업체명·종료일이 낡음** ⓒ 구글시트 분당 60회 한도에 화면들이 계속 부딪힘 ⓓ 시트는 **되돌리기가 없고** 수식이 자꾸 굳음(2026-11-30 약 70줄 사고).

---

## 2. 지금 어디까지 되어 있나 (코드 근거)

### 2-1. 스위치 `DATA_SOURCE` — **쓸 수 없는 상태**

`lib/dataSource.ts:8` — 환경값 `INVENTORY_DATA_SOURCE==='supabase'` 면 `'supabase'`, 아니면 `'sheets'`.
**이 값을 'supabase' 로 바꾸면 지금 당장 무엇이 되고 안 되는지** 전부 찾았습니다.

| 곳 | 파일:줄 | `'supabase'` 일 때 |
|---|---|---|
| IT 재고 리스트 본문 | `app/page.tsx:44`·`:52` | `it_assets` 를 읽음 — **`.select('*')` 에 페이지 없음 → 1,000줄에서 잘림**(지금 기기 약 3,000대). 그리고 `rowToAsset`(`lib/types.ts:82`)이 **사양(PC라벨)·구분·예약·업체명·종료일·오버홀·기타 품목을 전부 빈 글자로** 채움 |
| 자산 등록 | `app/actions.ts:87`·`:112` | `it_assets.insert` — **됨**(단 칸이 모자람) |
| 자산 수정 | `app/actions.ts:124`·`:160` | `update` — **됨**(동시 수정 검사·바뀐 칸만 쓰기 **없음**) |
| 자산 지우기 | `app/actions.ts:170`·`:182` | `delete` — 됨. **주의: `asset_history` FK 가 cascade** 라 이력이 같이 사라짐 |
| 엑셀 일괄 업로드 | `app/actions.ts:190` | 시트 모드에선 막혀 있고 **supabase 모드에서만 켜짐**(`upsert`) |
| **사양(PC라벨) 바꾸기** | `app/actions.ts:297`·`:331` | **안 됨** — "사양 바꾸기는 구글시트 모드에서만 돼요" |
| **예약 걸기·풀기(IT 화면)** | `app/inventoryReserveActions.ts:54`·`:93` | **안 됨** — "지금은 구글시트 연동 중이 아니라 예약 기능이 꺼져 있어요" |
| **예약 창구(영업웹)** | `app/api/export/it-stock/reserve/route.ts:57` | **503 not_configured** |
| **재고 목록 창구(영업웹)** | `lib/stockExport/serve.ts:42` | **503** |
| **기기 상세 창구(영업웹)** | `lib/stockExport/deviceServe.ts:44` | **503** |
| 입고 — 기존자산 찾기 | `app/receiving/actions.ts:421`·`:424` | `it_assets` 한 줄 조회로 바뀜(귀환자산 판정) |
| 입고 — 새 줄 수식 채우기 | `app/receiving/actions.ts:588` | 아무것도 안 함(그게 맞음) |
| 입고 📊 통계 | `app/receiving/statsActions.ts:108` | IT재고 부분이 빠짐 |
| 실재고 조사 — 전체 읽기 | `app/stocktake/actions.ts:38`·`:41` | `it_assets.select('*')` — **여기도 1,000줄 잘림** |
| 실재고 조사 — 번호 찾기 | `app/stocktake/actions.ts:215` | **전부 "없음"** 으로 봄 → 멀쩡한 기기를 신규등록으로 만들 수 있음 |
| 오버홀 — IT재고 대조 | `lib/overhaulSpec/source.ts:129` | 다섯 탭 전부 "못 읽음" |
| 화면 단추 | `components/InventoryPage.tsx:371` | **"샘플 데이터로 초기화" 단추가 나타남** → `app/actions.ts:576 resetToSeed` = **`it_assets` 를 통째로 지우고 샘플 21줄로 바꿈**(SQL 순서표 2번 `seed.sql` 이 "실행 금지"인 것과 같은 지뢰) |
| 수정 창 | `components/AssetModal.tsx:313` | 위치 대신 **상태를 직접 고르는 칸**이 나옴(시트 모드는 위치에서 자동 판정) |

**판단 — `DATA_SOURCE` 는 이번에 쓰지 않습니다.**
이유: ⓐ **전부 아니면 전무**라 켜는 순간 영업웹 창구 3개가 같이 503 ⓑ 켜는 순간 사양·예약이 꺼짐 ⓒ 1,000줄 잘림·초기화 단추 같은 지뢰가 그대로.
대신 **단계마다 코드 안 스위치**(`lib/inventory/config.ts` 새 파일 — 오버홀 `lib/overhaulSpec/config.ts` 와 같은 방식)를 둡니다. `DATA_SOURCE` 와 그 갈래 코드는 ④가 끝난 뒤 한꺼번에 정리합니다.

### 2-2. Supabase 쪽 재고 표 — **옛 표가 있지만 쓸 수 없음**

`supabase/schema.sql` 의 `it_assets`(SQL 순서표 **1번**, 이미 실행됨). 지금 쓰는 곳은 위 표의 supabase 갈래뿐입니다.

**그대로 쓰면 안 되는 이유** (= 새 표를 권하는 근거):

| 문제 | 근거 |
|---|---|
| 칸이 **한참 모자람** | `AssetRow`(`lib/types.ts:63`)에 **사양(PC라벨)·구분·VGA·예약자·예약일·업체명·종료일·오버홀날짜·구입처·매입가·용도구분·기타 품목·OS~케이스**가 없음. `assetToRow` 가 저장할 때 **버림** |
| 상태 검사가 **두 개 모자람** | `schema.sql:30` check 가 `상품화준비중·상품화완료·임대중·수리중·미정·기타` 여섯 개뿐. `lib/types.ts:1 STATUSES` 는 **`판매`·`폐기`** 를 더해 여덟 개 → 판매·폐기 기기를 넣으면 **23514 오류** |
| **샘플 데이터 지뢰** | `supabase/seed.sql`(순서표 2번) = "⚠ 실행 금지", `resetToSeed` 단추도 이 표를 노림 |
| **이력이 같이 지워짐** | `asset_history.asset_id → it_assets(asset_id) on delete cascade` |
| 상태를 **저장**함 | 시트 모드는 위치에서 매번 판정(`lib/inventory/status.ts parseLocationStatus_`). 저장하면 두 곳이 어긋남 |

→ **추천: 새 표 `it_stock_assets`**(§5). `it_assets`·`asset_history` 는 **건드리지 않고 그대로 둡니다**(④ 뒤에 정리 후보).

### 2-3. 읽는 곳 — `listAllAssets` / `listAllAssetsUnified` / `findAssetsInSheets` (29곳)

전부 `lib/inventory/sheets.ts` 한 파일을 거칩니다. **읽는 입구가 하나**라 ②단계에서 **그 한 곳만 갈아 끼우면 됩니다.**

| 파일:줄 | 무엇을 하나 |
|---|---|
| `app/page.tsx:46` | IT 재고 리스트 본문(목록·필터·출고 예정 상자의 재료) |
| `app/asset-history/page.tsx:43` · `actions.ts:73` | 자산 이력 — 빈 '무엇' 칸 채우기, 자산번호 하나 조회 |
| `app/billing/actions.ts:396` | 청구 배분 — "IT재고에서 시리얼로 찾기" 단추 |
| `app/inventory-status/page.tsx:41` | 재고 현황판(위치·세부구분 표) |
| `app/receiving/inventoryActions.ts:32` | 입고 화면의 IT재고 칸(열 때 1번) |
| `app/receiving/statsActions.ts:46` | 입고 📊 통계(나감·내부재고) |
| `app/sales/page.tsx:25` | 판매리스트 화면 |
| `app/stocktake/actions.ts:38`·`:222` | 실재고 조사 — 전체 읽기 + 자산번호 묶음 찾기 |
| `app/withdrawal/actions.ts:1352`·`:1648` | 반출 — 확인서 줄 사양 읽기, 취소 보고의 "IT재고 지금 값 보기" |
| `app/external-as/actions.ts:374` | 외부AS — 기기 찾기 |
| `lib/assetOutboundSource.ts:139` | 나간 기기 집계의 빈 구분·사양 채우기 |
| `lib/homeDashboard.ts:366` | 홈 IT재고 카드 |
| `lib/inventory/assetIndex.ts:28` | 확인서·출고 준비가 쓰는 자산번호 색인 |
| `lib/overhaulSpec/source.ts:133` · `collectRun.ts` | 오버홀 화면·CMD 창구의 IT재고 대조 |
| `lib/pcLifecycle/load.ts:210` | PC 세대·교체 검토 |
| `lib/stockExport/serve.ts:87` | **영업웹 재고 목록 창구** |
| `lib/stockExport/deviceServe.ts:97` | **영업웹 기기 상세 창구** |
| `lib/stockForecast/returnDeviceLoad.ts:76` | 확인서 회수 기기 구분 요약 |
| `lib/withdrawal/stock.ts:331`·`:522` | 반출 회수 입고(실행·미리 보기) |
| `app/shipment-prep/reportActions.ts:380`·`:434`·`:645` | 출고 준비 재고 반영(기기마다 `getAssetFromSheets`) |
| `app/receiving/actions.ts:421` | 입고 — 귀환자산 판정 |

### 2-4. 쓰는 곳 — 8개 입구

| 함수(`lib/inventory/sheets.ts`) | 부르는 곳 | 무엇을 쓰나 |
|---|---|---|
| `updateAssetInSheet` (`:924`) | `app/actions.ts:131`(수정 창·실재고 위치·수리요청) · `app/shipment-prep/reportActions.ts:666`(출고 → 위치 `임대중`·비고 꼬리·`새기기` 떼기) · `lib/withdrawal/stock.ts:380`(반출 회수 → 위치·비고) · `lib/overhaulSpec/apply.ts:217`(오버홀 → B 사양·J 위치) | 허용 칸(사양·비고·모델명·제조사·위치·시리얼·화면크기) 중 **바뀐 칸만** RAW 한 칸씩 |
| `createAssetInSheet` (`:466`) | `app/actions.ts:98`(새 등록 / 입고완료 / 실재고 신규등록) · `sheets.ts:1046`(품목 바꾸기) | 새 줄 append + 자동 계산 칸 수식 복사 |
| `deleteAssetFromSheet` (`:1069`) → `deleteRowAt` (`:802`) | `app/actions.ts:173` | 줄 지우기 |
| `updateAssetSpecInSheet` (`:1180`) | `app/actions.ts:345`(✎ 사양 바꾸기 · 확인서 ⇄ IT재고 사양도 바꾸기) | B 사양 한 칸 |
| `writeReservation` (`:1400`) | `lib/stockReserve/apply.ts:499` **한 곳만** | 예약자·예약일 두 칸 |
| `fillAutoFormulas` (`:1702`) / `fillNewRows` (`:1582`) | `app/receiving/actions.ts fillReceivedFormulas` | 새 줄 수식 복사(`copyPaste` PASTE_FORMULA) |

**방어 장치**(옮길 때 앱 DB 로 그대로 가져가야 하는 규칙): 쓰기 직전 그 줄을 다시 읽어 **자산번호 확인** → `before` 와 다른 칸만 → **수식 칸은 절대 안 씀**(`assertWritable`, `sheets.ts:757`) → 충돌이면 **아무것도 안 씀**(`SheetWriteRefused`).

---

## 3. 시트에만 있는 것 — 옮기면 앱이 대신해야 하는 계산

근거: `docs/tasks/2026-11-27-pc-spec-edit.md` §0-1(실측 칸 구조) · `lib/inventory/formulaFill.ts AUTO_ROLES` · `lib/inventory/sheets.ts forbiddenCols`.

| 칸 | 지금 값이 어디서 오나 | **판정** | 메모 |
|---|---|---|---|
| **A 구분** (노트북·데스크탑) | 시트 수식 — 사양(B)·VGA(C)·품목(G)·자산번호(M) | ✅ **앱이 계산 가능** | `lib/inventory/gubunRule.ts gubunFromLabel` 이 **이미 그 수식의 사본**. 2026-12-03 두 탭 1,169줄 전부 같음을 실측함 |
| **C VGA** (노트북·데스크탑) | 시트 수식 — 사양 6번째 조각의 숫자 | ✅ **앱이 계산 가능** | 같은 파일 `vgaCellFromLabel` |
| **G 품목** | 시트 수식 `=IF(자산번호="","",<탭 이름>)` | ✅ **앱이 계산 가능** | = 품목(category). 기타주변기기 탭만 사람이 적는 세부 이름(`subItem`) |
| **D 화면크기**(노트북) · **A 화면크기**(모니터) | 시트 수식 — **모델명으로 '품목항목' 탭(D:E)에서 인치 찾기** | ⚠ **규칙은 알지만 자료가 시트에만 있음** | '품목항목' 탭(모델 → 인치)을 **작은 표 하나로 같이 옮겨야** 합니다. 안 옮기면 "사람이 적어야 함". 지금도 그 탭에 없는 새 모델은 인치가 빈칸(`2026-12-03-gubun-missing-fix.md` U4) |
| **B 사양**(모니터) | 시트 수식 `=제조사(I) & " " & 화면크기(A)` | ✅ **앱이 계산 가능** | 부가기능(커브드·높이조절 …)은 사람이 **제조사 칸**에 적어 둔 글자라 그대로 따라옴(`lib/inventory/assetWhat.ts MONITOR_FEATURES`) |
| **K 업체명** | 시트 수식 XLOOKUP — **같은 파일 '임대리스트' 탭**에서 자산번호로. 그 탭은 **12-03쯤부터 멈춤**(IMPORTRANGE 깨짐 → 값 붙여넣기) | 🔁 **works 를 읽어야 함 — 옮기면 오히려 최신이 됨** | works `assets.name`(거래처명). 읽는 길이 이미 있음: `lib/works/client.ts fetchWorksAssetsForGap`(1,000줄씩·필요한 칸만). 실패하면 사본 `it_rental_list` |
| **L 종료일** | 같은 XLOOKUP, 다른 칸 | ❓ **어느 칸인지 모름 → 사용자에게 수식을 받아야 함**(Q2) | works 에 `removal_date`(철수일)·`first_contract_date`·`entry_date` 가 있으나 **어느 것인지 짐작하지 않습니다** |
| **O 오버홀날짜 + P~Y 상세**(담당자·OS·CPU·메인보드·메모리·그래픽카드·SSD·HDD·POWER·케이스) | 시트 수식 XLOOKUP — 같은 파일 '오버홀상세사양' 탭(= 다른 파일 '오버홀사양' 을 IMPORTRANGE). **2026-12-16 거울을 꺼서 새 기록이 이제 안 감** | ✅ **앱이 이미 원본을 가짐 — 옮기면 되살아남** | `it_overhaul_specs` 최신 기록(`lib/overhaulSpec/store.ts readOverhaulLatestForExport` 와 같은 길). **남의 기기(`device_owner`)는 `oursOnly()` 를 반드시 거칠 것**(CLAUDE.md 불변식 F) |
| **Z 용도구분**(모니터) | 시트 수식(선택 — 본보기가 수식일 때만 붙임) | ❓ **규칙 모름 → 수식을 받아야 함** | 값이 `2.사무용` 꼴. 안 받으면 "사람이 적는 칸"으로 옮김 |
| **AA 예약자·AB 예약일** | 값 — 앱 `writeReservation` 이 씀 | ✅ 앱 DB 칸으로 그대로 | 표식(누가·어디서)은 이미 `it_stock_reserve_marks` 에 있음 |
| **상태** | **칸이 없음** — 위치 글자로 판정 | ✅ 이미 앱 계산 | `lib/inventory/status.ts parseLocationStatus_`(I·K 선반 제외 규칙 포함). **저장하지 말고 계속 읽을 때 계산** |
| **D 구입처(데스크탑)·E 매입가** | 값 — **앱이 한 번도 안 씀** | ✅ **이미 앱 DB 에 따로 있음** | `it_asset_purchase_info`(2026-12-15) 가 화면에서 덧입힘(`app/page.tsx:30`). 시트 칸은 이미 낡은 사본 |
| **E 발매일**(노트북) · **C 높이변경**(모니터) | 값 — 앱이 안 읽고 안 씀 | ❓ 쓰는 사람이 있는지 확인 | 높이변경은 1,622줄 중 1,585 빈칸·값 제각각(Q6) |

**정리**: 옮기는 데 **진짜 막히는 것은 두 개뿐** — ⓐ **종료일(L)이 어느 칸인지**(Q2) ⓑ **용도구분(Z) 규칙**(Q6과 같이). 나머지는 앱이 계산하거나 이미 앱에 있습니다.

---

## 4. 끊으면 깨지는 바깥 연결

| 연결 | 지금 | 단계마다 할 일 |
|---|---|---|
| **영업웹 재고 목록** `GET /api/export/it-stock` (`it-stock/1`) | `lib/stockExport/serve.ts:42` 가 `DATA_SOURCE!=='sheets'` 면 **503**, `:87` 이 `listAllAssets` | **약속(schema)은 1 그대로.** ②에서 읽는 곳만 앱 DB 로. `build.ts` 는 칸 이름을 적어 옮겨 담으므로 **펼치기 금지** 규칙 그대로. 503 조건의 `DATA_SOURCE` 검사는 새 스위치로 바꿈 |
| **영업웹 기기 상세** `…/device` (`it-device/1`) | `deviceServe.ts:44`·`:97` 같음 | 같음. **좋아지는 것**: 12-16 에 끊긴 오버홀 사양이 앱 DB 에서 직접 와서 `specStatus:'none'` 이 줄어듦 → Q5 로 알림 |
| **영업웹 예약 쓰기** `…/reserve` (`it-reserve/1`) | `route.ts:57` 503 조건 + `lib/stockReserve/apply.ts:499 writeReservation`(시트 `예약자`·`예약일` 두 칸) | **③에서 같이 옮김.** `applyReservation` **한 길**은 그대로 두고 그 안의 `writeReservation` 만 앱 DB 쓰기로. 잠금(`it_stock_reserve_log`)·표식(`it_stock_reserve_marks`)·`sameReserver` 규칙은 **한 줄도 안 바꿈** |
| **반출 회수 입고** `lib/withdrawal/stock.ts:380` | 위치·비고 두 칸 | ③. 비고 꼬리 `yy.mm.dd 업체명 회수`·`replaceTailInHistory`·재출고 막기 판정 **글자까지 그대로** |
| **출고 준비 재고 반영** `app/shipment-prep/reportActions.ts:666` | 위치 `임대중`·비고 꼬리·`새기기` 떼기 | ③. **`prepStockMemo` 글자는 절대 바꾸지 말 것**(자산 이력 나간 기기 집계가 11-17 옛 줄까지 그 글자로 읽음) |
| **실재고 조사** `app/stocktake/actions.ts` | 위치 수정·신규등록 | ③. "시트 읽기 실패를 없음으로 보지 말 것" 규칙은 앱 DB 에선 저절로 해결(읽기 한도가 없음) |
| **입고완료** `app/receiving/actions.ts` | `createAsset`/`updateAsset` + 새 줄 수식 채우기 | ③. **수식 채우기(`fillReceivedFormulas`)는 ③에서 통째로 사라짐**(앱이 계산하므로) |
| **오버홀 → IT재고** `lib/overhaulSpec/apply.ts:217` | B 사양·J 위치 | ③. 스위치 `OVERHAUL_STOCK_WRITE` 는 **true 그대로 두고** 가리키는 곳만 바뀜 |
| **같은 시트 파일의 다른 탭** | | **이번 범위 밖 — 손대지 않음**: `소모품구매판매`(소모품 가격표 — 앱이 읽고 씀, `lib/inventory/consumablesSheet.ts`) · `판매리스트`(앱이 거울로 씀, `lib/inventory/salesSheet.ts`) · `품목항목`(**읽기만 — ②에서 모델→인치 표로 한 번 담음**) · `임대리스트`(앱이 안 씀) · `오버홀상세사양`(앱이 안 씀) · `SW자산_갱신형/비갱신형`(2026-11-20 한 번 옮김, 끝) |
| **다른 파일 시트** | `IT확인서리스트`·`IT AS접수`·`오버홀사양` | **범위 밖** |

---

## 5. 데이터 설계 (어림 — 실제 SQL 은 db-schema·sql-review 가)

보안 모델은 우리 규칙 그대로: **RLS 켜고 정책 없음**(service_role 서버 코드만), 모든 쓰기는 `updated_at` 문자열 조건부.

### SQL 순서표 **53번** — 블록 A (①②용)

새 파일 `supabase/stock_assets_schema.sql`.

> **표는 이미 만들어졌습니다** — SQL 순서표 **57번**, 사용자 실행함 2026-12-17. 코드는 아직 아무것도 이 표를 읽거나 쓰지 않습니다(화면은 그대로 구글시트).

**`it_stock_assets`** — 기기 한 대 = 한 줄

| 칸 | 뜻 | 메모 |
|---|---|---|
| `id` uuid pk · `asset_id` text **unique** | 자산번호 | **중복 막기가 공짜로 생김**(지금은 시트 색인으로 1분 창 안에서만 막힘) |
| `category` text check | 품목 5개 | `lib/types.ts CATEGORIES` 와 같게 |
| `spec_label`·`history`·`model`·`brand`·`location`·`serial_no`·`sub_item` | **사람이 적는 값 칸** | 시트 허용 칸과 1:1 |
| `screen` | 화면크기 | 빔은 값, 노트북·모니터는 ②까지 시트 값 / ③부터 모델→인치 표 |
| `reserved_by`·`reserved_at` | 예약 | ③에서 `writeReservation` 이 여기로 |
| `usage_class` | 용도구분(모니터) | Q6 답 전까지 "사람이 적는 칸" |
| `source` text check(`sheet`/`app`) · `sheet_row` int | 어디서 왔나 · 시트 줄 번호 | 거울·대조용 |
| `sheet_fingerprint` text | 시트 줄 지문 | 들여오기가 **바뀐 줄만** 쓰게 |
| `mirror_state` text check(`off`/`pending`/`writing`/`done`/`error`/`conflict`) · `mirror_written` jsonb | 시트 거울 상태 | ③ 전엔 전부 `off` — **오버홀과 같은 방식** |
| `updated_at`·`updated_by`·`created_at` | | 동시 수정 검사 |

색인: `asset_id`(unique) · `(category, location)` · `updated_at desc`.
**저장하지 않는 것**(= 읽을 때 계산): 상태 · 구분(A) · VGA(C) · 품목(G) · 업체명(K) · 종료일(L) · 오버홀 O~Y. 저장하면 두 곳이 어긋납니다.

**`it_stock_model_screen`** — 모델명 → 인치 (시트 '품목항목' 탭 사본, 작은 표)
`model_key`(정규화) unique · `model_raw` · `screen` · `updated_at`. **①에서 한 번 담고, ③부터 앱이 여기서 인치를 찾음.**

**`it_stock_sync_state`** — 들여오기 상태 한 줄(`'main'`)
`started_at`·`finished_at`·`counts` jsonb·`failed_tabs` text[]·`code`. 겹침 막기 = 조건부 update(공지·ITAS 와 같은 방식).

### SQL 순서표 **54번** — 블록 B (③ 켤 때)

거울 기록 표 `it_stock_mirror_log`(언제 어느 칸을 시트에 썼나 — 값은 안 담고 칸 이름·code 만) + `it_stock_assets` 에 모자란 칸이 있으면 그때 추가.
**53번만 실행해도 ①②는 그대로 돌아가야 합니다**(칸 없음 판정 = 42703/PGRST204 + 칸 이름 — 우리 관례).

> 번호 근거: `supabase/README.md` 마지막이 **51**, **52** 는 오버홀 기기 목록 치우기(블록 F)가 잡아 둠 → **53 부터**.
> 새 번호를 더하면 `supabase/README.md` 맨 아래 한 줄 + `supabase/check_applied.sql` `steps`·`want` 에 같은 번호.

---

## 6. 단계 쪼개기 — 네 단계, 단계마다 비상 되돌리기 한 줄

스위치는 **새 파일 `lib/inventory/config.ts`**(순수 상수 — import 없음, 오버홀 `config.ts` 와 같은 방식).

```
INVENTORY_IMPORT_ENABLED   // ① 시트 → 앱 DB 담기
INVENTORY_READ_SOURCE      // ② 'sheets' | 'db'
INVENTORY_WRITE_SOURCE     // ③ 'sheets' | 'db'
INVENTORY_SHEET_MIRROR     // ③~④ 앱 DB → 시트 거울
```

### ① 앱 DB 에 담기만 (시트가 그대로 원본) — **integration-rules 불필요**(시트 쓰기 0)

- 하는 일: `listAllAssets` 로 5탭을 읽어 `it_stock_assets` 에 담음. **하루 한 번 + 화면의 [지금 담기] 단추**. 못 읽은 탭이 있으면 **그 탭은 통째로 건너뜀**(빈 목록으로 지우지 않음 — `tabRead.ts` 규칙 그대로). '품목항목' 탭도 같이 한 번.
- **그 자체로 쓸모**: ⓐ **대조 화면** — "시트 n줄 / 앱 DB n줄 / 다른 줄 n" 을 눈으로 보고 칸 대응이 맞는지 확인 ⓑ **중복 자산번호·빈 사양·빈 모델 점검 목록**(지금은 아무 데서도 못 봄) ⓒ 시트를 못 읽는 날에도 "마지막으로 읽은 값"이 남음.
- 사람이 보는 변화: **없음**(화면은 전부 시트 그대로). 새 화면 한 개만 늘어남.
- **비상 되돌리기**: `INVENTORY_IMPORT_ENABLED = false` 한 줄. (담긴 줄은 아무 데서도 안 읽으므로 그대로 둬도 무해)

### ② 화면이 앱 DB 를 읽게 (시트는 계속 원본 + 자동 담기) — **integration-rules 추천**(영업웹 창구 숫자가 바뀜)

- 하는 일: `listAllAssets`·`listAllAssetsUnified`·`findAssetsInSheets`·`getAssetFromSheets` **네 함수의 속만** 바꿔 앱 DB 를 읽게. **부르는 29곳은 한 줄도 안 고침**(`InventoryRead {assets, failed}` 모양 그대로 — 실패 탭 대신 "담은 지 오래됨" 을 같은 자리에 실음).
  담기 주기를 **2~5분**으로 올리고, 화면 위에 **"n분 전 시트 기준 · 🔄"**.
  업체명·종료일(K·L)은 이때부터 **works 에서**(Q2 답 뒤), 오버홀 O~Y 는 **`it_overhaul_specs` 에서**.
- **그 자체로 쓸모**: ⓐ 화면이 **빨라짐**(시트 0.5~2초 → DB 수십 ms) ⓑ **분당 60회 한도에서 풀림** — 실재고 조사·입고·반출이 서로 한도를 뺏던 문제가 사라짐 ⓒ **업체명·종료일·상세 사양이 다시 맞는 값**이 됨 ⓓ `.select('*')` 1,000줄 잘림을 처음부터 페이지로.
- 사람이 보는 변화: **시트에서 고친 것이 최대 n분 뒤에 보임.** → Q1 의 "시트에서 고치지 말고 앱에서" 안내를 이때 시작.
- **비상 되돌리기**: `INVENTORY_READ_SOURCE = 'sheets'` 한 줄 → 모든 화면이 즉시 시트를 다시 읽음(앱 DB 줄은 그대로 남음).

### ③ 쓰기를 앱 DB 로, 시트는 거울 — **integration-rules 필수**(시트 쓰기 코드 전부 바뀜)

- 하는 일: §2-4 의 여덟 입구를 **앱 DB 쓰기 + 거울 대기(`mirror_state='pending'`)** 로. 거울은 `after()` 에서 **오버홀 `sheetMirror.ts` 와 같은 규칙** — 조건부 차지 → 바뀐 칸만 → RAW 한 칸씩 → 수식 칸 안 씀 → 응답 모름이면 `writing` 5분 뒤 재확인.
  ③에서 **사라지는 것**: 새 줄 수식 채우기(`fillAutoFormulas`) — 앱이 구분·VGA·품목을 계산하므로 더 이상 필요 없음.
- **그 자체로 쓸모**: ⓐ **중복 자산번호를 DB 가 막음** ⓑ **여러 줄 일괄 수정이 가능해짐**(시트 분당 한도가 아니라 DB 한 번) ⓒ 사양 여섯 칸을 **구조로** 저장(지금은 빗금 한 줄 글자) ⓓ **되돌리기가 생김**(누가 언제 무엇을 바꿨는지).
- 켜는 순서: **`INVENTORY_WRITE_SOURCE='db'` + `INVENTORY_SHEET_MIRROR=true` 커밋은 사용자 승인 뒤**, 그날 **기기 1~2대로 먼저 시험**(오버홀 거울을 켤 때와 같은 검사실 조건).
- **비상 되돌리기**: `INVENTORY_WRITE_SOURCE = 'sheets'` 한 줄. 거울이 켜져 있던 동안엔 시트도 같이 맞춰져 있으므로 잃는 것 없음.

### ④ 시트 끄기

- `INVENTORY_SHEET_MIRROR = false` 한 줄 + 시트 5탭 **보기 전용**(Q4) + 1행 안내 + 설명서·`lib/releases.ts`.
- **비상 되돌리기**: 그 줄을 다시 `true` — 다만 **끈 동안 앱에서만 바뀐 것은 저절로 안 따라붙습니다**(오버홀과 같음: `mirror_state='off'` 로 만든 줄은 영영 안 붙음). 되살리려면 "시트에 다시 적기"를 사람이 한 번 돌려야 함.

---

## 7. 작업 분해 (서로 겹치지 않게)

### ①단계

| 누가 | 할 일 | 건드릴 파일 |
|---|---|---|
| **db-schema 🗄️** | SQL 53번 블록 A(`it_stock_assets`·`it_stock_model_screen`·`it_stock_sync_state`) + 머리 주석(실행 전에도 앱이 도는지·되돌리기 예시) | `supabase/stock_assets_schema.sql`(새 파일) · `supabase/README.md`(맨 아래 한 줄) · `supabase/check_applied.sql` |
| **sql-review 🔐** | 53번 검사 — 넘기기 전 | 위 파일 읽기만 |
| **developer 🧑‍💻 A** | 스위치 `lib/inventory/config.ts`(새) · 담기 `lib/inventory/importFromSheets.ts`(새, server-only — `listAllAssets` 를 **감싸지 않고 부르기만**) · 읽고 쓰기 `lib/inventory/assetStore.ts`(새, 앱 DB 한 곳) | 위 세 개 새 파일만 |
| **developer 🧑‍💻 B** | 대조·점검 액션 `app/inventory-migration/actions.ts`(새) — 읽기만, 순수 비교는 `lib/inventory/compare.ts`(새) | 위 두 새 파일만 |
| **ui-designer 🎨** | 대조 화면 `app/inventory-migration/page.tsx` + `components/inventoryMigration/*`(새) — PC 표 + 핸드폰 `m-cards`, CSS 는 **따로 파일** `components/inventoryMigration/migration.css`(`globals.css` 를 다른 PC 와 같이 고치지 않게) | 위 새 파일 + `components/Shell.tsx` `SIDEBAR_SECTIONS`·`tabForPath` 한 줄씩 |
| **qa-checker ✅** | 타입·빌드 · **시트 쓰기 diff 0 확인**(`lib/inventory/sheets.ts` 가 한 글자도 안 바뀌었는지) · 1920·1280·390 화면 · 비밀값 검사 | — |

### ②단계

| 누가 | 할 일 | 건드릴 파일 |
|---|---|---|
| **developer A** | `lib/inventory/sheets.ts` 의 **읽기 네 함수**가 스위치를 보고 `assetStore` 로 가게(쓰기 함수는 **한 줄도 안 건드림**) · 업체명·종료일 덧입힘 `lib/inventory/rentalOverlay.ts`(새 — works 읽기, 실패면 사본) · 오버홀 덧입힘 `lib/inventory/overhaulOverlay.ts`(새 — **`oursOnly` 를 거치는 길만**) | `lib/inventory/sheets.ts`(읽기 부분만) + 새 두 파일 |
| **developer B** | 담기 주기·🔄 · `app/page.tsx` 와 창구 3곳의 `DATA_SOURCE` 검사를 새 스위치로 | `app/page.tsx` · `lib/stockExport/serve.ts`·`deviceServe.ts` · `app/api/export/it-stock/reserve/route.ts` |
| **integration-rules 🔗** | 창구 세 개의 **응답 칸·약속(schema)이 글자까지 같은지**, `build.ts`·`deviceBuild.ts` 에 펼치기가 안 생겼는지. 전후 2회 | — |
| **ui-designer** | 목록 위 "n분 전 시트 기준 · 🔄" 띠(기존 `InventoryReadWarning` 자리) | `components/InventoryReadWarning.tsx` 등 |
| **qa-checker** | 창구 응답 **이전/이후 비교**(같은 기기로) · 1,000줄 잘림 없는지(총 대수) · 핸드폰 | — |

### ③단계

| 누가 | 할 일 | 건드릴 파일 |
|---|---|---|
| **db-schema → sql-review** | SQL 54번 블록 B | `supabase/stock_assets_schema.sql` 맨 끝 · README · check_applied |
| **developer A** | 쓰기 길 — `app/actions.ts`(create/update/delete/spec)·`assetStore` 쓰기 + 동시 수정 검사 | `app/actions.ts` · `lib/inventory/assetStore.ts` |
| **developer B** | 거울 `lib/inventory/sheetMirror.ts`(새 — 오버홀 것을 본뜨되 **사본이 아니라 새로**) · 계산 칸(`구분`·`VGA`·`품목`·모니터 `사양`·인치) 한 곳 `lib/inventory/derive.ts`(새, 순수) | 위 두 새 파일 |
| **developer C** | 바깥에서 쓰는 네 곳을 `assetStore` 로 — 출고 준비 · 반출 · 오버홀 · 실재고/입고 | `app/shipment-prep/reportActions.ts` · `lib/withdrawal/stock.ts` · `lib/overhaulSpec/apply.ts` · `app/stocktake/actions.ts` · `app/receiving/actions.ts` |
| **developer D** | 예약 — `writeReservation` 을 앱 DB 로(`applyReservation` 한 길·잠금·표식 그대로) | `lib/stockReserve/apply.ts` · `lib/inventory/assetStore.ts` |
| **integration-rules 🔗** | **전후 필수** — 거울이 쓰는 칸·RAW·수식 칸 금지·비고 꼬리 글자(`prepStockMemo`·회수 꼬리·`새기기`)가 **글자까지 같은지** | — |
| **qa-checker** | 기기 1~2대 실제 시험 · 거울 `mirror_state` 흐름 · 회귀(나간 기기 집계 숫자) | — |

### ④단계

팀장 직접 + **qa-checker** + **deploy-check**. 스위치 한 줄 + 설명서(`lib/manual/docs/inventory.ts`·`stock.ts` `updated`) + `lib/releases.ts` + CLAUDE.md 새 절.

### 같은 날 병행 중인 설계와의 관계

`docs/tasks/2026-12-16-receiving-batch-and-spec-input.md`(입고 여러 줄·일괄수정을 IT재고에도·사양 빗금 입력·소문자→대문자·`새기기`)는 **그 문서로 넘깁니다.**
다만 **파일이 겹칩니다** — `app/receiving/actions.ts` · `components/receiving/*` · `lib/inventory/specLabel.ts` · `lib/inventory/sheets.ts`.
**추천 순서**: 그 설계를 **먼저 끝내고**(지금 시트 구조 위에서 — 바로 쓸모가 생김), 이 공사 ③단계에서 **일괄수정이 저절로 쉬워집니다**(시트 분당 한도가 사라지므로 "한 번에 20줄" 상한도 풀 수 있음).
두 설계를 **같은 날 같은 파일에서 동시에 고치지 말 것.**

---

## 8. 위험 · 알고 가는 것

| 위험 | 어떻게 |
|---|---|
| **시트에서 고친 게 바로 안 보임**(②부터) | 가장 큰 생활 변화 — Q1. "n분 전 시트 기준 · 🔄" 를 목록 위에 크게 |
| **Supabase 1,000줄 한도** | 기기 약 3,000대 — 모든 읽기를 **처음부터 페이지로**(`readAllPages` 관례). 지금 supabase 갈래 두 곳(`app/page.tsx:52`·`app/stocktake/actions.ts:41`)이 이미 잘리는 상태 |
| **`resetToSeed` 지뢰** | `components/InventoryPage.tsx:371` 단추 + `app/actions.ts:576`. **①단계에서 단추부터 지울 것**(새 표를 노리진 않지만, supabase 모드를 켜는 순간 보임) |
| **works 읽기 실패** | 업체명·종료일만 못 채우고 **나머지는 그대로 보임** + 주황 띠. works 가 느리면(실측 상세 1.5초) 덧입힘을 **목록 열 때 1번**만 |
| **오버홀 남의 기기 섞임** | `asset_key` 로 좁히는 읽기는 **반드시 `oursOnly()`**(CLAUDE.md 불변식 F). 안 지키면 남의 사양이 영업웹으로 나감 |
| **거울이 반쯤 간 상태** | ③에서 앱 DB 는 바뀌었는데 시트가 안 바뀐 줄 — `mirror_state`·"못 적은 기록 n" 띠 + `🔁 시트에 다시 적기`(오버홀과 같은 모양) |
| **구분(A) 수식이 바뀌면** | `lib/inventory/gubunRule.ts` 는 **시트 수식의 사본**입니다. ③부터는 사본이 아니라 **원본**이 되므로, 시트 수식을 바꾸는 사람이 없어야 합니다(Q4 보기 전용) |
| **모니터 인치를 모르는 새 모델** | '품목항목' 탭에 없으면 지금도 빈칸. ③부터는 **앱에서 모델→인치를 한 줄 추가**할 수 있게(그게 더 낫습니다) |
| **두 PC 충돌** | §9 |

---

## 9. 이 공사 동안 다른 사람이 손대면 안 되는 파일

작업 시작 전·푸시 직전 `git pull --rebase`. 아래는 **이 공사가 계속 들고 있는 파일**이라, 같은 날 다른 사람이 고치면 충돌합니다.

**①~④ 내내 (이 공사 담당만)**
`lib/inventory/sheets.ts` · `lib/inventory/sheetCellPlan.ts` · `lib/inventory/formulaFill.ts` · `lib/inventory/tabRead.ts` · `lib/inventory/assetIndex.ts` · `lib/inventory/status.ts` · `lib/inventory/gubunRule.ts` · `lib/inventory/assetWhat.ts` · `lib/types.ts` · `app/actions.ts` · `app/page.tsx` · `components/InventoryPage.tsx` · `components/AssetModal.tsx` · `lib/dataSource.ts`

**②·③ 동안**
`lib/stockExport/serve.ts`·`deviceServe.ts`·`build.ts`·`deviceBuild.ts` · `app/api/export/it-stock/**` · `lib/stockReserve/apply.ts` · `lib/withdrawal/stock.ts` · `app/shipment-prep/reportActions.ts` · `lib/overhaulSpec/apply.ts` · `app/stocktake/actions.ts` · `app/receiving/actions.ts`

**늘 겹치는 것(한 사람씩 차례로)**
`CLAUDE.md` · `lib/releases.ts` · `app/globals.css`(그래서 이 공사 CSS 는 **따로 파일**) · `supabase/README.md` · `supabase/check_applied.sql` · `lib/generated/commitLog.ts`(손으로 합치지 말고 `node scripts/gen-commit-log.mjs`)

**SQL 은 한 사람만** 실행. 새 번호는 pull 뒤 README 마지막 번호 +1(지금 **53** 부터 — 52는 오버홀 블록 F 가 잡아 둠).

---

## 10. 안 하는 것 / 바꾸지 말 것

**이번에 안 하는 것**
- 소모품 가격표(`소모품구매판매` 탭) · 판매리스트 거울 · 확인서 시트(`IT확인서리스트`) · AS 시트(`IT AS접수`) · 오버홀 시트(이미 12-16 에 끊음) — **그대로 둡니다.**
- `품목항목`·`임대리스트`·`오버홀상세사양` 탭에 **쓰기**(읽기만).
- 옛 표 `it_assets`·`asset_history` 정리, `DATA_SOURCE` 갈래 코드 지우기 — **④가 끝난 뒤** 따로.
- 입고 여러 줄·일괄수정·사양 빗금 입력·소문자→대문자 — **`2026-12-16-receiving-batch-and-spec-input.md` 로 넘김.**
- 로그인·권한 나누기(별도 보류 중).

**바꾸지 말 것(바꾸면 다른 데가 조용히 깨짐)**
- **영업웹 창구 약속** `it-stock/1`·`it-device/1`·`it-reserve/1` — 칸을 **더하는 것**은 1 그대로, **빼거나 뜻을 바꾸면** 2 로 올리고 **영업웹에 먼저 알릴 것**. `build.ts`·`deviceBuild.ts` 의 **펼치기 금지**.
- **`lib/inventory/gubunRule.ts` 가 시트 A 수식의 사본**이라는 사실 — ③ 전까지는 시트가 기준입니다.
- **`prepStockMemo` 글자**(`출고 준비 완료 보고 — 업체 (YYYY-MM-DD 납품|교체)`) — 자산 이력 나간 기기 집계가 11-17 옛 줄까지 이 글자로 읽습니다.
- **`새기기` 는 비고 **첫 토막**일 때만** (`deriveIsNew`) · 떼기는 `stripNewTag`(slice 두 번, 재조립·정규식 치환 금지).
- **I·K 선반 제외**(`isNonStockShelf` 한 곳) · 모니터 재고 선반 A~F·L·M·N — 정규식 사본을 다른 파일에 만들지 말 것.
- **반출 회수 비고 꼬리**(`yy.mm.dd 업체명 회수`)·`replaceTailInHistory`.
- **예약은 `applyReservation` 한 길** — 다른 곳에서 쓰기 금지.
- **오버홀 불변식 F** — `asset_key` 로 좁히는 읽기는 전부 `oursOnly()`.
- 시트 쓰기 방어 세 가지(**쓰기 직전 자산번호 재확인 · 바뀐 칸만 · 수식 칸 금지**)는 거울에도 **그대로 옮길 것.**
