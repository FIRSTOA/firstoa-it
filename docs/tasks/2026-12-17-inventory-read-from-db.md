# IT 재고 ②단계 — 화면이 앱 DB 를 읽게 (구글시트는 계속 원본)

2026-12-17 기획실(도면우 📐) 설계안 — **조사·설계만. 코드 변경 0.**

앞 설계 `docs/tasks/2026-12-16-inventory-leave-sheets.md` 의 **§6 ② · §7 ②단계 표 · §9 · §10 이 이 문서보다 우선**입니다.
이 문서는 거기 두 문단으로만 적혀 있던 ②단계를 **"어느 화면부터, 어떤 순서로, 어떻게 되돌리나"** 까지 풀어 쓴 것입니다.

> **작은 일 아님.** 재고를 읽는 곳이 **29개 파일 · 45군데**(2026-12-17 실측, `lib/inventory/sheets.ts` 자신과 커밋 기록 제외)입니다.
> **한 번에 다 바꾸지 않습니다** — 다섯 묶음(M0~M4)으로 나누고, 묶음마다 **스위치 한 줄로 되돌릴 수 있게** 설계했습니다.
> 이번 ②에서 실제로 옮기는 것은 **M0~M2(읽기만 하는 화면 7곳)** 이고, **IT 재고 리스트(M3)는 전송량을 실측한 뒤 따로 판단**,
> **쓰기 판단에 쓰이는 읽기(M4)는 ②에서 안 옮깁니다**(③과 같이).

---

## 0. 사용자에게 물을 것 (열린 질문 — 추천안을 먼저 적었습니다)

> 다섯 개뿐입니다. **"추천대로 해줘"** 한마디면 전부 추천안으로 갑니다.

| # | 물음 | 추천안 | 왜 묻나 |
|---|---|---|---|
| **Q1** | 화면이 **"몇 분 전 재고"** 를 보여 줘도 될까요? | **10분.** 목록 위에 **"10분 전 기준 · 🔄 지금 다시 읽기"** 를 크게 답니다. **앱에서 고친 것은 바로 보입니다**(고친 그 줄만 같이 적어 두니까요). 늦게 보이는 것은 **누군가 구글시트를 직접 열어 고쳤을 때**뿐이에요 | 이게 ②단계의 유일한 "생활 변화"입니다. 1분으로 당길 수도 있지만 DB 전송량이 그만큼 늘어요 |
| **Q2** | 아직도 **구글시트를 직접 열어 고치는 분**이 있나요? 있다면 누구인가요? | **②를 켜는 날 IT재고 5탭을 "보기 전용"으로 바꾸기**(편집 권한을 IT 두세 명만). 그리고 1행 옆에 "**앱에서 고쳐 주세요**" 안내. 시트에서만 되던 것(모니터 `용도구분`, 새 모델 인치)은 이미 앱에 길이 있습니다(`/model-catalog`·인치 넣기) | 앞서 **"앞으로는 앱에서만 고치기"** 로 정하셨는데, **IT 밖에 고치는 분이 있으면 먼저 알려야** 해요. 모르고 시트에서 고치면 **그 값이 앱 화면에 안 보이다가 다음 담기에 덮어써집니다** |
| **Q3** | 기기 상세 창의 **업체명·종료일** 두 줄은 지금처럼 둘까요? | **그대로 두기.** ②로 바꿔도 **지금과 똑같은 값**입니다(시트 값을 그대로 담아 오니까요). 이 두 줄은 12-03쯤부터 이미 조금 낡았는데 — **②가 더 낡게 만들지는 않습니다.** 맞는 값(임대리스트에서 바로 읽기)으로 바꾸는 일은 ③에서 하고, 그때 **시트 K2·L2 칸을 눌러 수식 글자 그대로** 복사해 주세요 | 저장소 어디에도 "종료일이 임대리스트의 어느 칸인지" 기록이 없습니다. 짐작으로 고르면 **모든 기기의 종료일이 틀어집니다** |
| **Q4** | **자산번호가 겹친 12대**를 지금 정리할까요? | **지금 안 하셔도 됩니다.** 화면은 지금(구글시트)과 **똑같이 두 줄**로 보입니다 — ②가 새로 만드는 문제가 아니에요. 다만 **12대 목록을 뽑아 드릴 테니** 시간 날 때 기기 상세 창의 `🔢 자산번호 바꾸기`로 하나씩 고쳐 주세요(③에서 쓰기를 앱 DB 로 옮기면 그때는 **겹친 번호를 DB 가 막습니다**) | 겹친 번호는 "앱에서 고쳤는데 다른 기기가 바뀌는" 사고의 씨앗입니다. 지금 당장은 위험하지 않지만 ③ 전에는 꼭 0이 되어야 해요 |
| **Q5** | **IT 재고 리스트(가장 많이 쓰는 화면)** 까지 옮길지는 **숫자를 보고** 정해도 될까요? | **예.** 먼저 작은 화면 몇 개만 옮겨 일주일 쓰고, 그 사이에 **"한 번 열 때 DB 에서 몇 MB 를 읽나"를 실측**해 알려 드립니다. 월 예상 전송량이 괜찮으면 옮기고, 많으면 **③(쓰기까지 앱 DB)로 바로 건너뜁니다**. ③까지 가면 전송량이 오히려 줄어요 | Supabase 전송량은 **영업웹·택배 앱과 같은 통(한 달 250GB)**을 씁니다. 2026-12-01 에 87% 까지 찼던 적이 있어요 |

---

## 1. 한 줄 목표 · 쓰는 사람

- **목표**: 재고 화면이 **구글시트 대신 앱 DB(Supabase 서울)를 읽게** 한다. **쓰기는 그대로 구글시트**(③ 전).
- **쓰는 사람**: IT팀원 **PC**(재고 리스트·현황판·통계·PC 세대) + 창고·현장 **핸드폰**(실재고·반출 — **이번 범위 밖**).
- **그 자체로 생기는 쓸모**
  - ⓐ 화면이 **빨라짐**(시트 0.5~2초 → DB 수십 ms). `/pc-lifecycle` 처럼 시트 + works 를 같이 읽던 화면은 체감이 큼.
  - ⓑ **구글 분당 60회 한도에서 풀림** — 실재고 조사·입고·반출·오버홀이 서로 한도를 뺏던 문제가 줄어듦.
  - ⓒ 못 읽은 탭(429) 때문에 **대수가 조용히 모자라는 일**이 없어짐(DB 는 읽기 한도가 없음).
  - ⓓ ③(쓰기까지 앱 DB)로 가기 전에 **"앱 DB 값이 정말 맞나"를 사람 눈으로 확인**하는 단계가 됨.

---

## 2. 지금 어디까지 되어 있나 (오늘 실측·코드 근거)

| 것 | 지금 | 근거 |
|---|---|---|
| ①단계 담기 | **켜져 있고 돕니다.** 앱 DB **2,908줄**, 마지막 담기 12-17 06:35 성공 | `lib/inventory/config.ts:25 INVENTORY_IMPORT_ENABLED = true` · 배포 화면 |
| 표 셋 | **운영 DB 에 있음**(SQL 순서표 57번, 사용자 실행함 12-17) | `supabase/stock_assets_schema.sql` |
| 색인 | `asset_id` · `(category, location)` · `updated_at desc` · 모델 `model_key` | 같은 파일 428~440줄 |
| ② 스위치 | `INVENTORY_READ_SOURCE: 'sheets' | 'db'` — **자리만 있고 아무 코드도 안 읽음** | `config.ts:31` |
| 겹친 자산번호 | **12건** | `/inventory-migration` 첫 화면 숫자(`countDupAssetIds`) |
| 담기를 부르는 곳 | **`app/inventory-migration/actions.ts` 한 곳**(사람이 [지금 담기]) — **저절로 도는 길 없음** | `runInventoryImport` 참조 1건 |
| 읽는 곳 | **29개 파일 · 45군데** (`listAllAssets` · `listAllAssetsUnified` · `findAssetsInSheets` · `getAssetFromSheets` · `listAssetsFromSheet`) | 2026-12-17 grep |
| `Asset.sheetRow` | **오늘 생김**(진짜 시트 줄 번호, `parseTabValues` 만 채움) | `lib/types.ts` · `sheets.ts:396` |
| 담기의 `sheet_row` | **진짜 줄 번호가 아님** — "품목 목록 안 차례"(`STOCK_SHEET_FIRST_DATA_ROW + 차례`) | `importFromSheets.ts` 머리 주석 |

### 2-1. ★ 이번 설계에서 새로 찾은 것 넷 (앞 설계에 없던 것)

**① `sheetRow` 가 오늘 생겨서 — 열쇠를 진짜 줄 번호로 바꿀 수 있게 됐습니다.**
담기는 `listAllAssets` 가 줄 번호를 안 줘서 "차례"로 번호를 매겼는데, 오늘 `Asset.sheetRow`(진짜 줄 번호)가 생겼습니다.
`importFromSheets` 가 `asset.sheetRow ?? (first + 차례)` 로 **한 줄만** 바꾸면 열쇠 `(품목, 줄 번호)`가 **시트 줄과 1:1** 이 됩니다.
얻는 것: ⓐ 시트 가운데 빈 줄 때문에 **대조가 통째로 "다름"으로 보이던 것**이 사라짐 ⓑ ③의 "고친 줄만 앱 DB 에 같이 적기"가 **자산번호 없이 줄로** 가능해짐(겹친 12건에 안전) ⓒ `/inventory-migration` 의 `sheetRow` 가 시트에서 바로 찾을 수 있는 번호가 됨.

**② 업체명·종료일은 화면 두 줄에만 쓰입니다 → ②에서 works 를 안 읽어도 됩니다.**
`clientName`·`endDate` 를 쓰는 곳 = **`components/AssetDetailModal.tsx:282·283` 두 줄뿐**.
영업웹 창구(`stockExport/build.ts` — "안 보내는 칸")·엑셀 내려받기(`lib/excel.ts` 에 없음)는 **안 씁니다.**
→ **앞 설계 Q2(K2·L2 수식)는 ②의 막는 돌이 아닙니다.** 담긴 값을 그대로 보여 주면 **지금과 글자까지 같습니다.** ③으로 미룹니다(위 Q3).

**③ ★ 읽기를 DB 로 옮기면 "쓰기용 줄 번호 색인"이 같이 안 갱신됩니다.**
`parseTabValues` 는 목록을 만들면서 **쓰기용 색인**(`cacheByCategory` 의 `rowByAssetId`)도 같이 갈아 둡니다.
`updateAssetInSheet`·`createAssetInSheet`·`writeReservation`·`readAssetIdRow` 가 그 색인으로 "몇 번째 줄인가"를 찾습니다(`getCache` → `rowOf`).
지금은 **화면이 `listAllAssets` 를 부르는 덤으로** 색인이 늘 새것이라, 바로 뒤 쓰기가 시트를 다시 안 읽습니다.
읽기를 DB 로 옮기면 그 덤이 사라져 **쓰기 때 `buildCache`(시트 읽기)가 새로 돕니다** — 즉 **구글 읽기가 오히려 늘 수 있습니다.**
→ 그래서 **첫 묶음은 "쓰기가 아예 없는 화면"** 으로 고릅니다(아래 M1). 쓰기가 있는 화면(M3·M4)은 **옮기기 전에 구글 호출 수를 세어 보고** 판단합니다.
→ **②에서는 `getCache`·`buildCache`·`rowOf` 를 한 글자도 안 건드립니다.**

**④ 시트 쓰기 길은 이미 "낡은 값으로 덮어쓰기"를 막고 있습니다 — 덜 위험합니다.**
`updateAssetInSheet` 는 쓰기 직전 그 줄을 **다시 읽어 자산번호를 확인**하고, `before`(화면이 열 때 본 값)와 **다른 칸만** 쓰며,
지금 값이 `before` 도 새 값도 아니면 **아무것도 안 쓰고 거절**(`SheetWriteRefused`)합니다. 예약(`applyReservation`)도 `expectBy` 로 같은 일을 합니다.
→ 화면이 10분 낡은 값을 보여 준 상태에서 저장을 눌러도 **시트가 조용히 망가지지 않고 "거절"** 됩니다(사람이 🔄 한 번).
→ **딱 하나 위험**: `before` 를 **안 넘기는** 길. 그때는 동시 수정 검사가 없습니다(`app/actions.ts:124` 주석). M3·M4 작업 때 `before` 를 넘기는지 하나씩 확인해야 합니다.

---

## 3. 팀장 결정 표 (사용자에게 안 물어도 되는 것)

| # | 결정 | 까닭 |
|---|---|---|
| **R1** | **읽기 입구를 새로 만든다** — `lib/inventory/readSource.ts`(server-only) `readInventoryAssets(scope)`. **`listAllAssets`·`listAllAssetsUnified` 본문은 ②에서 한 글자도 안 고침** — **부르는 쪽만** 한 줄씩 바꾼다 | 앞 설계는 "입구 네 함수의 속만 바꾸면 29곳이 저절로"였지만, 그러면 **45군데가 한꺼번에 바뀌어** 되돌릴 단위가 "전부 아니면 전무"가 됨. 호출부를 한 줄씩 옮기면 **화면 하나씩** 켜고 끌 수 있음 |
| **R2** | **되돌리기는 두 겹** — ⓐ `INVENTORY_READ_SOURCE='sheets'` 한 줄(전부 시트로) ⓑ `INVENTORY_DB_SCOPES` 목록에서 **그 화면 이름 하나만** 빼기. 스위치가 `'db'` 라도 **목록에 없는 scope 는 늘 시트** | 사고가 난 화면 하나만 되돌리는 길이 필요. 오버홀·ITAS 스위치와 같은 생각 |
| **R3** | **첫 묶음(M1) = `/pc-lifecycle`(PC 세대·교체 검토) + `/sales`(판매리스트)** | §4-1 에 까닭 |
| **R4** | **앱 DB 읽기가 실패해도 시트로 되돌아가지 않는다**(ITAS `ITAS_FEED_SOURCE` M7 과 같은 생각). **예외는 하나** — 표가 아예 없을 때(42P01/PGRST205)만 시트로 한 번 되돌아가고 로그 `fallback_no_table` | §4-4 에 까닭 |
| **R5** | **신선도 문제 = 쓰기 성공 직후 그 줄만 앱 DB 에 같이 적기(write-through).** 다만 **M3(IT 재고 리스트)부터 필요**하고, M1·M2 에서는 **문제 자체가 안 생긴다**(그 화면들에 쓰기가 없음) | §4-3 |
| **R6** | **저절로 담기 = 화면이 열릴 때 `after()` 로 깨우기**(마지막 성공이 10분 넘었으면 1번). **새 cron·새 SQL·새 환경값 0** | §4-5 |
| **R7** | **영업웹 창구 둘**(`/api/export/it-stock`·`…/device`)은 **②에서 한 글자도 안 건드린다** | §5 |
| **R8** | **쓰기 판단에 쓰이는 읽기는 ②에서 안 옮긴다** — 실재고 조사 · 입고 귀환자산 · 반출 회수 입고 · 출고 준비 재고 반영 · 오버홀 대조 · 자산번호 바꾸기 · 임대리스트 등록 · 인치 넣기 · `assetIndex`. **③과 같이** | §4-2 의 M4. 읽은 값으로 **바로 시트에 쓰는** 길이라, 낡은 값이면 "거절"로 일이 막히거나(안전) `before` 가 없는 길에서는 덮어쓸 수 있음. 게다가 2-1 ③(색인 덤) 때문에 구글 읽기가 오히려 늘 수 있음 |
| **R9** | **M0 에서 `sheet_row` 를 진짜 시트 줄 번호로 바꾼다** | 2-1 ① |
| **R10** | **새 SQL 없음**(순서표에 번호를 더하지 않음) | 칸(`vga`·`extra` 포함)·색인이 57번에 다 있음. ② 때문에 바뀌는 표 모양이 없음 |
| **R11** | **앱 DB 줄 → `Asset` 만들기는 순수 파일 `lib/inventory/dbAsset.ts` 한 곳.** `mapRowToAsset`(시트 쪽)의 **거울**이어야 하고, 둘이 같은지 **기계로 견준다** | 파생 칸(상태·구분·사양 등급·새기기·악성·storage)을 두 곳에서 다르게 계산하면 숫자가 조용히 갈라짐 |
| **R12** | **화면마다 "읽을 칸 묶음"을 정한다.** `readStockAssets()`(모든 칸)를 화면에서 바로 쓰지 않는다 | §4-6 전송량 |
| **R13** | **`getCache`·`buildCache`·`rowOf`(쓰기용 색인)는 ②에서 안 건드린다** | 2-1 ③ |
| **R14** | **폴링 금지** — 바뀐 화면은 **열 때 1번 + 🔄** 만(`useAttentivePolling` 도 안 붙임) | CLAUDE.md "Supabase 전송량" 절 |
| **R15** | 이 공사 동안 **`lib/inventory/sheets.ts`·`lib/inventory/config.ts`·`lib/inventory/importFromSheets.ts`·`lib/inventory/assetStore.ts`·`lib/inventory/compare.ts` 는 이 공사 담당만** 고친다 | 앞 설계 §9 |

---

## 4. 설계 본문

### 4-1. 묶음 쪼개기 — 다섯 묶음, 묶음마다 되돌리기 한 줄

스위치는 `lib/inventory/config.ts` 에 **한 줄 + 목록 하나**를 더합니다(자리는 이미 있음).

```
INVENTORY_READ_SOURCE: 'sheets' | 'db'      // 이미 있는 줄 — ②를 켤 때 'db'
INVENTORY_DB_SCOPES: readonly string[]      // 새로 더함 — 앱 DB 로 읽는 화면 이름 목록
```

| 묶음 | 무엇 | 바뀌는 화면 | 되돌리기 |
|---|---|---|---|
| **M0** | 준비 — **화면 변화 0** | 없음(`/inventory-migration` 에 검사 한 가지만 늘어남) | 되돌릴 것 없음 |
| **M1** | **첫 묶음 — 읽기만 하는 작은 화면 둘** | `/pc-lifecycle` · `/sales` | 목록에서 이름 두 개 빼기 |
| **M2** | 읽기만 하는 **큰 화면·카드** | `/inventory-status`(재고 현황판) · 홈 IT재고 카드 · 입고 📊 통계 · 입고 화면 IT재고 칸 · 자산 이력 빈 칸 채우기 · 청구 "시리얼로 찾기" | 이름 하나씩 |
| **M3** | **IT 재고 리스트 `/`** — 가장 많이 쓰는 화면 | `/` 목록·필터·출고 예정 상자·기기 상세 창 | 이름 하나 |
| **M4** | **쓰기 판단에 쓰이는 읽기** | 실재고·입고 귀환자산·반출 회수·출고 준비·오버홀·자산번호 바꾸기·임대리스트 등록·인치 넣기·`assetIndex` | — |

**이번 ②의 범위 = M0 · M1 · M2.**
**M3 은 §4-6 전송량 실측 뒤 따로 판단**(사용자 Q5). **M4 는 ②에서 안 함**(R8) — ③ 설계에 넘깁니다.
영업웹 창구 둘은 **어느 묶음에도 안 들어갑니다**(R7).

#### 왜 `/pc-lifecycle` + `/sales` 가 첫 묶음인가

| 고르는 잣대 | `/pc-lifecycle` | `/sales` |
|---|---|---|
| 그 화면 값으로 **무언가를 쓰나** | **아니요** — 시트·DB·works·카톡 쓰기 0(설계 1차 "읽기만") | **아니요** — 쓰는 것은 판매 기록(Supabase)뿐, IT재고는 "판매로 표시된 자산" 칸 하나만 |
| 숫자가 **밖으로 나가나**(영업웹·카톡·보고서·종이) | 아니요 | 아니요 |
| **전용 읽기 함수**가 있나(한 줄 교체) | **예** — `lib/pcLifecycle/load.ts readInventory()` 한 함수 | **예** — `app/sales/page.tsx:25` 한 줄 |
| 틀리면 **바로 눈에 띄나** | 예 — "세대별 대수"가 평소와 다르면 보임 | 예 — 판매 표시 기기 목록 |
| **지금 중요한 결정에 쓰이나** | **아니요** — 교체 기준(`REPLACE_YEARS`·`REPLACE_GEN_AT_OR_BELOW`)이 아직 `null`(미확정)이라 아무도 이 숫자로 결정하지 않음 | 아니요 — 보조 칸 |
| **얻는 것** | 시트 + works 를 같이 읽어 느렸는데 **눈에 띄게 빨라짐** | 판매 목록이 시트를 기다리지 않음 |

→ **잘못돼도 손해가 거의 없고, 좋아진 것은 바로 느껴지는 화면**입니다. 일주일 써 보고 M2 로 갑니다.

### 4-2. 읽기 입구 — `readInventoryAssets(scope)`

```
lib/inventory/readSource.ts   (새, server-only)
  readInventoryAssets(scope, opts?) → { assets: Asset[]; failed: TabReadFailure[]; from: 'sheet'|'db'; readAt: string }
```

- 안에서 `INVENTORY_READ_SOURCE` 와 `INVENTORY_DB_SCOPES` 를 보고 **시트** 또는 **앱 DB** 를 읽습니다.
- **돌려주는 모양은 지금과 똑같은 `InventoryRead`**(+ `from`·`readAt` 두 칸) — 부르는 쪽 코드가 거의 안 바뀝니다.
- DB 로 읽을 때 `failed` 는 **늘 빈 목록**(탭이라는 게 없음). 대신 **"담은 지 n분 전"** 을 `readAt` 으로 줘서 화면이 띠에 씁니다.
- `opts.fields` = **칸 묶음**(R12) · `opts.categories` = 품목 좁히기(예 PC 세대는 노트북·데스크탑만).
- **`listAllAssets` 를 부르는 갈래는 지금 코드를 그대로 부릅니다**(감싸지 않고).

```
lib/inventory/dbAsset.ts      (새, 순수 — import 는 타입만)
  dbRowToAsset(row) → Asset
```

- `mapRowToAsset`(시트 쪽)의 **거울**. 다시 계산해야 하는 것:
  `status` = `parseLocationStatus_(location, category, history)` · `spec`·`cpuType` = `parseGubunAndSpec_(gubun_code, spec_label)`(노트북·데스크탑만, 아니면 `spec=''`) ·
  `isNew` = `deriveIsNew(history)` · `malicious` = `deriveMalicious(history)` · `storage` = `[ssd, hdd].filter(Boolean).join(' / ')` ·
  `subItem` = **기타주변기기일 때만** · `screen` = DB 값 그대로(담기가 이미 `'-'` 로 담음) ·
  `reservedBy`/`reservedAt` = **빈 글자면 `undefined`**(`|| undefined` — 예약 판정이 이것을 봅니다) · `ram` = `memory` 칸 · `sheetRow` = `sheet_row`.
- **`vga` 는 Asset 에 칸이 없어 안 씁니다**(담기도 늘 `''`).
- **`...row` 펼치기 금지** — 칸 이름을 하나씩 적습니다(영업웹 `build.ts` 와 같은 규칙).

### 4-3. ★ 핵심 — "앱에서 고쳤는데 화면에 늦게 보임" 을 어떻게 푸나

**문제**: ③ 전에는 쓰기가 그대로 구글시트로 갑니다. 그런데 화면은 앱 DB 를 읽습니다.
→ 저장 → `revalidatePath('/')` → 화면이 **앱 DB(아직 안 바뀜)** 를 읽어 **옛 값**을 보여 줍니다. 사람 눈에는 "저장이 안 됐다".

**후보 넷**

| 안 | 어떻게 | 구글 호출 | 좋은 점 | 나쁜 점 |
|---|---|---|---|---|
| **(가) 쓰기 직후 그 줄만 앱 DB 에 같이 적기 (write-through)** | 시트 쓰기가 **확실히 성공한 뒤**, 우리가 쓴 값으로 그 한 줄만 `update` | **0회** | 가장 쌈(DB 쓰기 1회, 몇 ms) · 바로 보임 · 실패해도 손해 없음 | 그 줄을 **정확히 가리킬 열쇠**가 필요 → M0(진짜 줄 번호)가 선행 |
| (나) 담기를 즉시 한 번 돌리기 | 쓰기 뒤 `runInventoryImport` 1회 | **쓰기마다 +1~2회** | 간단 | 실재고 [확인]마다 돌면 **2026-11-27 한도 사고 재현**. ②의 목적(한도에서 풀기)이 반쯤 사라짐 |
| (다) 그 기기 한 대만 시트에서 다시 읽기 | `findAssetsInSheets([번호])` 1회 | 쓰기마다 +1회 | 시트가 진실 | (나)보다 낫지만 여전히 호출이 늚. 겹친 번호 12건에 약함 |
| (라) 그 화면만 계속 시트를 읽기 | — | 지금과 같음 | 안전 | **②를 하는 뜻이 없음** |

**→ 추천 = (가) write-through.**

까닭:
1. **구글 호출이 0회** — ②의 목적(분당 60회 한도에서 풀기)을 깎지 않습니다. (나)는 그 목적을 정면으로 거스릅니다.
2. **우리가 무엇을 썼는지 이미 압니다** — `updateAssetInSheet` 가 `written`(쓴 칸 역할 목록)을 돌려주고, 보낸 `asset` 에 값이 있습니다. 새로 읽을 것이 없습니다.
3. **실패해도 해롭지 않습니다** — 시트가 여전히 원본이라, write-through 가 실패하면 **다음 담기(10분 안)가 시트 값으로 덮습니다.** 그래서 **실패는 경고도 안 띄우고 로그만**.
4. **③으로 가는 다리**가 됩니다 — ③은 이 길을 뒤집어(앱 DB 가 원본, 시트가 거울) 쓰므로 여기서 만든 함수를 그대로 씁니다.

**지킬 것(write-through 규칙)**

- **시트 쓰기가 확실히 성공한 뒤에만.** `SheetWriteRefused`·시간 초과·"모름"이면 **안 함**.
- 열쇠 = **`(category, sheet_row)`** — **자산번호로 찾지 말 것**(겹친 12건이 있으면 남의 기기를 고침).
- **쓴 칸만** 고치고 나머지는 그대로. 같이 적는 것: `sheet_fingerprint = ''`(→ **다음 담기가 반드시 그 줄을 다시 씀**) · `updated_by = '앱쓰기'` · `source` 는 `'sheet'` 그대로.
- **읽을 때 계산하는 칸(상태·구분 등)은 적지 않음.**
- 쓰는 곳은 **`lib/inventory/assetStore.ts` 의 새 함수 하나**(`applyWrittenCells`) — 다른 파일에서 `it_stock_assets` 에 직접 쓰지 말 것.
- **M3 이 올 때 같이 만듭니다.** M1·M2 화면에는 쓰기가 없어 **이번 묶음에는 필요 없습니다.**

**그래도 못 고치는 것 하나**: 다른 사람이 **구글시트를 직접 열어** 고친 값. 최대 10분 뒤에 보입니다.
→ 그건 Q1·Q2 로 이미 정한 길(시트는 보기 전용 + "10분 전 기준 · 🔄" 띠)로 다룹니다.

### 4-4. 앱 DB 읽기가 실패하면 — **시트로 되돌아가지 않습니다**

ITAS 는 창구(`feed`)가 실패해도 **일부러** 옛 길(`direct`)로 안 돌아갑니다(CLAUDE.md ITAS ② M7). 같은 생각을 따릅니다.

**되돌아가면 생기는 일**
- ⓐ **구글 한도가 한꺼번에 터집니다.** 화면 여럿이 동시에 시트로 돌아가면 분당 60회를 금방 넘고, 그 순간 **출고 준비·반출 회수·오버홀 쓰기가 429 로 막힙니다**(읽기보다 훨씬 아픈 쪽이 막힘).
- ⓑ **문제가 숨습니다.** "왜 이 화면만 최신이고 저 화면은 아닌가"를 아무도 모르게 됩니다.
- ⓒ ③으로 갈 수 있는지 판단할 근거(앱 DB 가 믿을 만한가)가 사라집니다.

**그래서**: DB 읽기가 실패하면 **그 화면에 빨간 띠 + 🔄** 를 보이고 끝냅니다(빈 목록을 "기기 0대"로 보여 주지 않음 — 못 읽은 탭 규칙과 같은 생각).
되돌리기는 **사람이 스위치 한 줄**(R2).

**예외 하나 — 표가 아예 없을 때**(42P01/PGRST205)만 시트로 한 번 되돌아갑니다.
까닭: 배포 사고(SQL 이 빠진 환경)에서 화면이 통째로 비는 것을 막는 **안전핀**입니다. 57번은 이미 실행됐으니 실제로는 안 일어납니다.
로그 `[inventory-read] code=fallback_no_table scope=…` 를 남겨 **조용히 넘어가지 않게** 합니다.

### 4-5. 저절로 담기 — **화면이 열릴 때 깨우기**

지금은 사람이 `/inventory-migration` 에서 [지금 담기]를 눌러야만 돕니다. ②부터는 **저절로** 돌아야 합니다.

| 안 | 어떻게 | 새로 필요한 것 | 판단 |
|---|---|---|---|
| **(가) 화면이 열릴 때 `after()`** | 바뀐 화면·홈이 열릴 때, 마지막 성공이 **10분** 넘었으면 응답 뒤에 1번 | **없음** | **추천.** 영업 확인서·ITAS 가 이미 쓰는 길(`app/home/page.tsx:66·78`). 사람이 화면을 볼 때만 신선하면 되므로 딱 맞음 |
| (나) `vercel.json` cron 에 얹기 | 하루 1번 | — | **하루 1번뿐**(Hobby 제한 — CLAUDE.md). ②에는 너무 드묾. 네이버 동기화 라우트에 다른 일을 얹으면 둘이 엉킴 |
| (다) 공지 pg_cron 방식 | Supabase 가 1~5분마다 우리 라우트를 깨움 | **새 SQL 1 + Vault 값 + cron 라우트** | 가장 촘촘하지만 ②에 과함. 밤에도 10분마다 2,908줄 지문을 읽어 **전송량만 늘어남**(아래 계산). **③에서 거울과 같이** |

**→ 추천 = (가).** `runInventoryImport({ trigger: 'auto' })` 를 더하고 간격 상수 `INVENTORY_IMPORT_AUTO_GAP_MS = 10분`.
겹침 막기는 이미 있는 `claimStockImportRun(gapMs)` 이 그대로 합니다(상태 줄 `last_attempt_at` 조건부 차지).

**깨우는 곳**: 묶음에 든 화면(M1 은 `/pc-lifecycle`·`/sales`) + **홈**. 그 밖 화면은 안 깨웁니다.
**`after()` 안에서는 `requireUser` 를 부르지 않습니다**(사람이 없음 — 우리 관례).

**한도·전송량에 주는 영향(어림)**

| 것 | 한 번 | 하루 | 판단 |
|---|---|---|---|
| 구글시트 읽기 | `listAllAssets` 1회 + '품목항목' 1회 = **2회** | 업무시간 10시간 ÷ 10분 = **최대 60번 × 2 = 120회/일** | 분당으로는 **0.2회** — 60회 한도에 무해 |
| Supabase **읽기**(담기 전 지문 대조) | 2,908줄 × 가벼운 칸 ≈ **0.4~0.6MB** | 60번 ≈ **30MB/일 ≈ 0.9GB/월** | 받아들일 만함. **더 줄이는 일 = M0-D**(아래) |
| Supabase **쓰기** | 지문이 같으면 **0줄**(바뀐 줄만) | 평소 몇 줄 | 거의 없음 |

**M0-D(전송량 줄이기)**: 담기의 지문 대조(`readExistingDigests` → `readStockAssetKeys`)가 지금은 `asset_id`·`import_run`·`imported_at`·`updated_at` 까지 읽습니다.
지문 대조에 **필요한 것은 `category`·`sheet_row`·`sheet_fingerprint`·`removed_at` 넷뿐** → 가벼운 전용 읽기를 하나 더 만들어 **절반 아래로** 줄입니다.
(`readStockAssetKeys` 자체는 `/inventory-migration` 이 쓰므로 **안 바꿉니다.**)

**밤·주말엔 안 돕니다 — 그게 맞습니다**(아무도 화면을 안 보는 시간에 전송량을 쓰지 않음).
아침 첫 사람이 화면을 열면 그때 한 번 돌고, **"10분 전 기준"** 대신 **"어제 18:40 기준"** 이 잠깐 보였다가 몇 초 뒤 새 숫자가 됩니다 → 화면 띠에 그 말을 그대로 적습니다.

### 4-6. 전송량(egress) — 화면마다 "읽을 칸 묶음"

**Supabase 전송량은 영업웹·택배와 **한 통(월 250GB)**을 씁니다**(2026-12-01 87% 신고). ②는 **구글 한도를 풀고 Supabase 전송량을 쓰는 맞바꿈**입니다.

`readStockAssets()`(모든 칸)로 2,908줄을 읽으면 **한 번에 2~3MB** 로 보입니다(비고 길이에 달림 — **실측 필요**).
`/`(IT 재고 리스트)를 하루 200번 열면 **400~600MB/일 ≈ 12~18GB/월**. 이건 **그냥 두면 안 되는 크기**입니다.

**칸 묶음(`STOCK_READ_SETS`)** — `readSource.ts` 한 곳에서 고릅니다.

| 묶음 | 칸 | 쓰는 곳 |
|---|---|---|
| `count` | `category`·`location`·`history` | 홈 IT재고 카드(상태별 대수) |
| `list` | 위 + `asset_id`·`model`·`brand`·`serial_no`·`spec_label`·`gubun_code`·`screen`·`sub_item`·`reserved_by`·`reserved_at`·`sheet_row` | 목록·필터·현황판·통계·PC 세대 |
| `detail` | `list` + `os`·`cpu`·`motherboard`·`memory`·`gpu`·`ssd`·`hdd`·`power`·`case_name`·`manager`·`vendor`·`purchase_price`·`client_name`·`end_date`·`overhaul_date`·`usage_class` | **기기 상세 창을 열 때 그 한 대만** |

- **`history`(비고)는 뺄 수 없습니다** — 상태·`새기기`·악성·회수 토막·실재고 배지 판정이 전부 이 글자를 봅니다. 대신 **`os`~`case_name` 같은 긴 상세 칸을 목록에서 빼는 것**이 가장 크게 줍니다.
- 상세 칸을 목록에서 빼면 **기기 상세 창이 빈 칸으로 보이는 회귀**가 생깁니다 → **M3 에서 상세 창이 그 한 대를 따로 읽게** 같이 바꿉니다(`AssetDetailModal` 이 이미 서버 액션 `getAssetOverhaulMac` 을 부르고 있어 같은 모양으로 하나 더).
- **M1·M2 는 `list`·`count` 만 쓰므로 상세 창 문제가 없습니다**(그 화면들에는 IT재고 상세 창이 없음).

**M3 전에 반드시**: `list` 묶음으로 2,908줄을 읽을 때의 **실제 바이트**를 한 번 재고(서버 로그에 길이만), **월 예상치를 사용자에게 보고**(Q5).

### 4-7. 겹친 자산번호 12건 — ②에서 어떻게 보이나

- **지금과 똑같이 두 줄로 보입니다.** 구글시트에도 두 줄이고 앱 DB 에도 두 줄입니다(열쇠가 `(품목, 줄 번호)`라 둘 다 담김). **②가 새로 만드는 문제가 아닙니다.**
- ★ **그런데 "번호 하나로 찾기"는 규칙을 글자까지 맞춰야 합니다.** `findAssetsInSheets` 는 같은 번호가 여럿이면
  **앞 탭이 이기고, 같은 탭이면 뒤 줄이 이깁니다.** 앱 DB 읽기도 **그 차례 그대로**(`CATEGORIES` 순 → `sheet_row` 큰 쪽) 골라야 합니다.
  안 맞추면 **조용히 다른 기기가 잡힙니다.** → `dbAsset.ts` 가 아니라 `readSource.ts` 의 "번호로 찾기" 갈래에 그 규칙을 둡니다(M4 에서 쓰므로 **②에서는 만들지만 아무도 안 부름**).
- **먼저 정리할 필요는 없습니다**(Q4). 다만 **③ 전에는 0이 되어야 합니다** — ③에서 앱 DB 가 원본이 되면 겹친 번호는 "어느 줄을 고칠지 모름"이 되기 때문입니다.
- 12건 목록은 `/inventory-migration` 의 점검 목록(`dup_asset_id`)에 이미 나옵니다 → 거기에 **`🔢 자산번호 바꾸기` 로 가는 링크 한 줄**만 더합니다(M0-E).

---

## 5. 영업웹 창구 둘 — 이번에 안 건드립니다 (나중에 알릴 것)

| 창구 | 지금 | ②에서 |
|---|---|---|
| `GET /api/export/it-stock` (`it-stock/1`) | `lib/stockExport/serve.ts:87` 가 `listAllAssets` + 60초 재사용 + `waitLimit` 15초 | **한 글자도 안 바꿈** |
| `GET /api/export/it-stock/device` (`it-device/1`) | `deviceServe.ts:97` 같음 | **한 글자도 안 바꿈** |
| `POST /api/export/it-stock/reserve` (`it-reserve/1`) | 시트 예약 칸 두 개 | **안 바꿈**(쓰기라 ③) |

**나중에(③이나 ②-후속) 옮길 때 영업웹에 먼저 알려야 하는 것 — 그때 그대로 쓸 수 있게 적어 둡니다.**

1. **숫자가 몇 분 늦을 수 있음.** 지금은 "시트 실시간(+60초 재사용)"인데, 앱 DB 로 바꾸면 **담기 주기만큼(추천 10분) 더 늦습니다.** 영업웹 **월·수·금 09:10 "우선 출고 재고" 공지**가 이 창구를 읽으므로, 담기가 그 전에 한 번 돌아야 합니다(그 시각엔 아직 아무도 화면을 안 열었을 수 있음 → **그때는 cron 이 필요해집니다**).
2. **칸 이름·약속(schema)은 그대로** `it-stock/1`·`it-device/1`. 칸을 **더하는 것**은 1 그대로, **빼거나 뜻을 바꾸면 2 로 올리고 먼저 알립니다.**
3. **503 `sheet_unavailable` 의 뜻이 바뀝니다.** 지금은 "구글시트를 못 읽음"인데, 앱 DB 로 바꾸면 그 code 가 안 나올 수 있습니다. 영업웹은 **이 code 일 때만 1번 다시 부르게** 되어 있으므로(2026-12-11 약속), **code 이름을 그대로 쓰든지 새 code 를 먼저 알리든지** 둘 중 하나.
4. **기기 상세 사양이 다시 채워질 수 있음** — 12-16 에 오버홀 시트 연결을 끊어 `specStatus:'none'` 이 늘었는데, 앱 DB 에서 바로 읽으면 다시 채워집니다(좋아지는 쪽이지만 **갑자기 달라 보임**).
5. `build.ts`·`deviceBuild.ts` 는 **칸 이름을 적어 옮겨 담습니다 — 펼치기 금지**(새 칸이 저절로 새어 나가지 않게).

→ **옮기는 커밋에는 `integration-rules` 를 전후로 끼웁니다.**

---

## 6. 화면 흐름

### PC (M1 기준 — `/pc-lifecycle`)

1. 메뉴를 누르면 **지금처럼** 화면이 뜬다(틀 먼저).
2. 본문이 **앱 DB 에서** 기기 목록을 읽는다(수십 ms — 지금은 시트 0.5~2초).
3. 목록 위에 **회색 띠 한 줄** — `📦 10분 전 재고 기준(12-17 14:30 담음) · 🔄 지금 다시 읽기`. (시트에서 읽던 때와 숫자가 같아야 정상)
4. 화면이 열리면서 **뒤에서 조용히** — 마지막 담기가 10분 넘었으면 담기를 한 번 깨운다(사람은 아무것도 안 느낌). 다음에 🔄 를 누르면 새 숫자.
5. **읽기가 실패하면** 빨간 띠 — `재고를 못 읽었어요 — 🔄 를 눌러 보시고, 계속 그러면 IT팀에 알려 주세요`(**빈 목록을 "0대"로 보여 주지 않음**).

### 핸드폰 (≤640)

- **M1·M2 화면은 핸드폰에서 거의 안 씁니다**(PC 세대·판매리스트·현황판·통계). 바뀌는 것은 **띠 한 줄뿐** — 기존 `m-cards` 는 그대로.
- 띠는 **두 줄까지** 접히게(390px). `🔄` 는 44px 이상 누를 수 있게.
- **M3(IT 재고 리스트)은 창고에서 핸드폰으로 봅니다** → 그때 "10분 전 기준" 띠가 **목록 맨 위에 붙어 가려지지 않게** 다시 잴 것.

---

## 7. 작업 분해 (ID · 파일 · 하는 일 · 위험 · 검사)

> 서로 겹치지 않게 나눴습니다. **M0 → M1 → (일주일) → M2** 차례로, 묶음마다 배포하고 눈으로 확인한 뒤 다음.

### M0 — 준비 (화면 변화 0)

| ID | 누가 | 파일 | 하는 일 | 위험 | 검사 |
|---|---|---|---|---|---|
| **M0-A** | developer | `lib/inventory/importFromSheets.ts` | `sheet_row` 를 **진짜 시트 줄 번호**로(`asset.sheetRow ?? 지금 방식`). 머리 주석의 "품목 안 차례" 설명도 같이 고침 | 열쇠가 바뀌어 **한 번은** 줄이 어긋남 — 자산번호 빈 줄 뒤쪽이 "사라짐 + 새로 담김"으로 보임(**진짜 삭제는 없음**) | 담기 두 번 돌리고 `/inventory-migration` 대조에서 **`다른 줄` 이 0 에 가까워지는지**. `sheet_row` 몇 개를 시트에서 직접 열어 **그 줄이 맞는지** |
| **M0-B** | developer | `lib/inventory/dbAsset.ts`(새, 순수) | 앱 DB 줄 → `Asset`. `mapRowToAsset` 의 거울(§4-2). **펼치기 금지** | 파생 칸을 하나라도 다르게 계산하면 **숫자가 조용히 갈라짐** | M0-E 의 "만들어진 Asset 끼리 견주기"가 **0건**이어야 |
| **M0-C** | developer | `lib/inventory/readSource.ts`(새, server-only) · `lib/inventory/config.ts` | `readInventoryAssets(scope, opts)` + `INVENTORY_DB_SCOPES` 목록 + 칸 묶음 `STOCK_READ_SETS` + `fallback_no_table` 안전핀 + 로그 `[inventory-read] code=·scope=·rows=·ms=` | 스위치가 꺼졌는데 DB 를 읽거나 그 반대 | Node 로 scope 판정만 따로 시험(순수 부분). `'sheets'` 일 때 **DB 호출 0**, 목록에 없는 scope 는 **늘 시트** |
| **M0-D** | developer | `lib/inventory/assetStore.ts` | 담기 전용 **가벼운 지문 읽기** 함수 하나(네 칸만). **`readStockAssetKeys` 는 안 바꿈** | 칸을 잘못 빼면 "사라짐" 판정이 틀어짐 | 담기 전후 줄 수가 같은지. 전송 바이트를 로그로 한 번 재서 **절반 아래**인지 |
| **M0-E** | developer | `app/inventory-migration/actions.ts` · `lib/inventory/compare.ts` · `components/inventoryMigration/MigrationPage.tsx` | ⓐ **"만들어진 Asset 끼리 견주기"** 한 가지 추가 — 시트에서 만든 `Asset` 과 DB 에서 만든 `Asset` 을 **파생 칸(상태·구분·사양 등급·새기기·악성·storage)까지** 견주고 다른 건수·보기 몇 줄 ⓑ 겹친 번호 줄에 `🔢 자산번호 바꾸기` 링크 | 견주기가 **구글시트 1회**를 더 씀(사람이 누를 때만) | 지금 운영 데이터로 눌러 **다른 건수 0**. 일부러 한 칸을 바꿔 보고 **잡히는지** |
| **M0-F** | developer | `lib/inventory/importFromSheets.ts` · `app/home/page.tsx` + M1 화면 | `trigger: 'auto'`(10분 간격) + **화면이 열릴 때 `after()` 로 깨우기** | 깨우기가 응답을 느리게 하면 안 됨(`after()` 라 안 그럼) · 겹쳐 돌면 안 됨 | 10분 안에 두 번 열어 **두 번째는 `skipped`** 인지. 홈 응답 시간이 안 늘었는지 |
| **M0-G** | qa-checker | — | 타입·빌드 · **`lib/inventory/sheets.ts` diff 0** · **쓰기 길 diff 0** · 비밀값 · `/inventory-migration` 1920·1280·390 | — | `git diff --stat` 로 `sheets.ts` 가 목록에 없는지 눈으로 |

### M1 — 첫 묶음 (`/pc-lifecycle` · `/sales`)

| ID | 누가 | 파일 | 하는 일 | 위험 | 검사 |
|---|---|---|---|---|---|
| **M1-A** | developer | `lib/pcLifecycle/load.ts` | `readInventory()` 안의 `listAllAssets()` → `readInventoryAssets('pc-lifecycle', { categories: ['노트북','데스크탑'], fields: 'list' })`. **그 함수 밖은 한 줄도 안 고침** | 품목을 좁혀 읽어 **빠진 기기**가 생김 | 스위치 켜기 전/후 **세대별 대수·확인 필요 건수**를 캡처해 견줌(똑같아야) |
| **M1-B** | developer | `app/sales/page.tsx` | `listAllAssetsUnified()` → `readInventoryAssets('sales', { fields:'list' })`. **`listAllAssetsUnified` 본문은 안 고침**(다른 세 곳이 같이 씀) | 다른 세 곳이 같이 바뀌면 안 됨 | `grep listAllAssetsUnified` 로 **나머지 세 곳이 그대로**인지 |
| **M1-C** | ui-designer | `components/InventoryReadWarning.tsx` 또는 **새 작은 컴포넌트** · CSS 는 **따로 파일**(`globals.css` 금지) | "📦 n분 전 재고 기준(…에 담음) · 🔄" 회색 띠 + 실패 빨간 띠. 시트에서 읽을 때는 **지금 글자 그대로** | 띠가 목록을 가림 · 핸드폰에서 두 줄 넘침 | 1920·1280·390 실제로 열어 보기 |
| **M1-D** | developer | `lib/inventory/config.ts` | `INVENTORY_READ_SOURCE = 'db'` + `INVENTORY_DB_SCOPES = ['pc-lifecycle','sales']` — **이 커밋만 사용자 승인 뒤** | 켜는 순간 두 화면이 바뀜 | 배포 직후 두 화면을 열어 숫자 견주기 |
| **M1-E** | qa-checker | — | 두 화면 **스위치 전/후 숫자 같음** · 응답 시간 · 다른 화면이 안 바뀌었는지(회귀) · 로그에 자산번호·업체명이 안 찍히는지 | — | 같은 시각에 `?`(시트) / `?`(DB) 를 번갈아 열어 비교 |

### M2 — 읽기만 하는 큰 화면 (M1 을 일주일 쓴 뒤)

| ID | 파일 | 하는 일 | 위험 | 검사 |
|---|---|---|---|---|
| **M2-A** | `app/inventory-status/page.tsx` | `readInventoryAssets('inventory-status', { fields:'list' })` | 현황판 숫자는 **실재고 조사 2차 검증**에 쓰임(사람 판단) — 틀리면 조사 결과를 오해 | 위치·세부구분 표를 전/후로 캡처해 **칸마다** 견줌 |
| **M2-B** | `lib/homeDashboard.ts loadInventoryCard` | `fields:'count'` 로 | 홈 숫자가 틀리면 바로 눈에 띔(좋은 쪽) | 상품화완료·준비중·수리중·악성 네 숫자 견주기 |
| **M2-C** | `app/receiving/statsActions.ts` · `app/receiving/inventoryActions.ts` | 둘 다 scope 따로 | 입고 📊 "나감"은 `asset_movements` 라 안 바뀜 — **내부재고 줄만** 바뀜 | 📊 숫자 전/후 |
| **M2-D** | `app/asset-history/page.tsx` · `app/asset-history/actions.ts` | 빈 '무엇' 칸 채우기용 읽기 | 옛 줄의 빈 칸이 **다르게 채워짐** | 같은 기간 목록 전/후 |
| **M2-E** | `app/billing/actions.ts:396` | "IT재고에서 시리얼로 찾기" 단추 | 시리얼이 `list` 묶음에 **있어야 함** | 아는 시리얼 세 개로 눌러 보기 |
| **M2-F** | qa-checker | 위 다섯 전/후 숫자 · 전송량 로그 · 핸드폰 | — | — |

### M3 — IT 재고 리스트 `/` (**이번에 바로 안 함 — Q5 답과 실측 뒤**)

| ID | 파일 | 하는 일 | 위험 |
|---|---|---|---|
| M3-A | `lib/inventory/assetStore.ts` · `app/actions.ts` · `app/inventoryReserveActions.ts` | **write-through**(§4-3) — 시트 쓰기 성공 뒤 그 줄만 | 열쇠를 잘못 잡으면 **남의 줄**을 고침 → `(category, sheet_row)` 로만 |
| M3-B | `components/AssetDetailModal.tsx` + 새 서버 액션 | 상세 창이 **그 한 대만** `detail` 묶음으로 읽기 | 상세 칸이 빈 채로 보이는 회귀 |
| M3-C | `app/page.tsx` | `readInventoryAssets('inventory', { fields:'list' })` | 출고 예정 상자·필터·엑셀 내려받기 회귀 |
| M3-D | — | **전송량 실측 보고** | 월 250GB 통 |

### M4 — 쓰기 판단에 쓰이는 읽기 — **②에서 안 함**(③ 설계로 넘김)

`app/stocktake/actions.ts` · `app/receiving/actions.ts`(귀환자산) · `lib/withdrawal/stock.ts` · `app/shipment-prep/reportActions.ts` ·
`lib/overhaulSpec/source.ts`·`apply.ts`·`collectRun.ts` · `lib/inventory/assetIdChange.ts`·`assetIdPreview.ts` ·
`lib/inventory/rentalGapSource.ts`·`rentalGapRegister.ts` · `app/inventoryScreenActions.ts` · `app/external-as/actions.ts` ·
`lib/inventory/assetIndex.ts` · `lib/stockForecast/returnDeviceLoad.ts` · `app/withdrawal/actions.ts`
→ **전부 지금처럼 구글시트를 읽습니다.** 까닭은 R8·2-1 ③.

### 끼워야 할 검사

- **integration-rules 🔗**: M1·M2 는 **바깥에 쓰는 코드가 한 줄도 안 바뀌므로 필수는 아닙니다.**
  다만 **M0-A(열쇠 바꾸기)와 M3-A(write-through)** 는 "쓰기 성공 뒤에 무엇을 하는가"를 건드리므로 **전후로 받습니다.**
  영업웹 창구를 옮길 때(②-후속·③)는 **필수**.
- **sql-review 🔐**: **새 SQL 이 없어 필요 없습니다**(R10).
- **deploy-check 🚀**: 묶음마다 배포 전후.

---

## 8. 위험 · 알고 가는 것

| 위험 | 어떻게 |
|---|---|
| **쓰기용 줄 번호 색인 덤이 사라짐**(2-1 ③) | ②에서 **쓰기가 있는 화면을 안 옮김**(M1·M2). M3·M4 때 **구글 호출 수를 세어 보고** 늘면 미룸 |
| **Supabase 전송량**(§4-6) | 화면마다 칸 묶음 · 폴링 0 · M3 전에 실측 · 상세 칸은 상세 창에서만 |
| **시트에서 직접 고친 값이 10분 늦게 보임** | Q1·Q2 — 띠 + 시트 보기 전용 |
| **파생 칸이 두 곳에서 갈라짐** | `dbAsset.ts` 한 곳 + M0-E 기계 견주기 0건 |
| **겹친 자산번호 12건** | ②에서는 지금과 같음. ③ 전에 0으로(Q4) |
| **담기가 멈춘 줄 모름** | 화면 띠에 **"n분 전"** 을 늘 보여 주고, 1시간 넘으면 **주황**·하루 넘으면 **빨강**. `/inventory-migration` 과 홈에도 |
| **앱 DB 읽기 실패** | 되돌아가지 않음(§4-4) — 빨간 띠 + 사람이 스위치 |
| **`before` 없이 쓰는 길** | M3·M4 때 호출부마다 `before` 를 넘기는지 하나씩 확인(`app/actions.ts updateAsset` 주석) |
| **두 PC 충돌** | 앞 설계 §9 그대로 — `lib/inventory/sheets.ts`·`config.ts`·`importFromSheets.ts`·`assetStore.ts`·`compare.ts` 는 이 공사 담당만. `app/globals.css` 는 **안 건드림**(CSS 따로 파일) |
| **`/inventory-migration` 이 한 번 이상해 보임** | M0-A 직후 한 번. 화면에 "열쇠를 바꿔 한 번만 일어나는 일" 안내 한 줄 |

---

## 9. 안 하는 것 (이번 범위 밖)

- **영업웹 창구 셋**(`it-stock/1`·`it-device/1`·`it-reserve/1`) — 한 글자도 안 건드림(R7).
- **쓰기**(수정·등록·지우기·사양·예약·위치) — 전부 그대로 구글시트. ③.
- **M4 의 읽기**(실재고·입고·반출·출고 준비·오버홀·자산번호 바꾸기·임대리스트 등록·인치 넣기·`assetIndex`) — ③과 같이.
- **업체명·종료일을 works 에서 바로 읽기** — ③(Q3).
- **시트 거울**(앱 DB → 시트) · **시트 끄기** — ③·④.
- **`DATA_SOURCE` 갈래 코드 정리 · 옛 표 `it_assets`·`asset_history` 정리 · `resetToSeed` 단추** — ④ 뒤에 따로.
- **같은 시트 파일의 다른 탭**(`소모품구매판매`·`판매리스트`·`임대리스트`·`오버홀상세사양`) — 그대로.
- **`품목항목`(모델 사전)** — 담기만 계속. 앱에서 고치기는 `docs/tasks/2026-12-17-item-catalog-to-app.md` 쪽.
- 새 SQL · 새 환경값 · 새 cron.

## 10. 바꾸지 말 것

- **`lib/inventory/sheets.ts` 의 쓰기 길**(`updateAssetInSheet`·`createAssetInSheet`·`writeReservation`·`writeAssetIdCells`·`fillAutoFormulas`)과 **방어 세 가지**(쓰기 직전 자산번호 재확인 · 바뀐 칸만 · 수식 칸 금지).
- **`getCache`·`buildCache`·`rowOf`**(쓰기용 색인) — R13.
- **`listAllAssets`·`listAllAssetsUnified`·`findAssetsInSheets`·`getAssetFromSheets` 본문** — R1(부르는 쪽만 바꿈).
- **못 읽은 탭을 빈 목록으로 보지 않기**(`lib/inventory/tabRead.ts`) — 앱 DB 쪽에도 같은 생각으로(읽기 실패 ≠ 0대).
- **`parseLocationStatus_`·`isNonStockShelf`(I·K 선반)·`gubunFromLabel`·`bucketOf`·`deriveIsNew`·`stripNewTag`·`prepStockMemo`·회수 꼬리** — 정규식·글자 사본을 새로 만들지 말고 **import**.
- **오버홀 불변식 F** — `asset_key` 로 좁히는 읽기는 전부 `oursOnly()`.
- **영업웹 약속** `it-stock/1`·`it-device/1`·`it-reserve/1` + `build.ts`·`deviceBuild.ts` **펼치기 금지**.
- **로그·응답에 자산번호·업체명·비고 값 금지** — code·건수·ms 만.
