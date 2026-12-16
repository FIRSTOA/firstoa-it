# 재고 일괄 다루기 · 사양 빗금 입력 · 대문자 · 중복 자산번호 · (시트 끊기 밑그림)

2026-12-16 기획실(도면우) 설계안 — **코드 변경 없음(조사·설계만)**

사용자 요청(두 번에 걸쳐, 글자 그대로)

> ① 임고할때 여러개 체크 하고 한번에 사진으로 입고 처리할수 있게 해주고 여러개 선택하고 일괄수정하면 각 재고 시트에도 변경되게 해줘 그리고 사양을 수정할때 i5/12/32/500/2/1660 처럼 / 로 구분해서 한번에 변경할수도 있게 해주고 상양은 소문자로 입력해도 대문자로 들어갈수 있게 해줘 그리고 구매 입고 등록하면 재고에서는 새기기로 표현되게 하는것 잊지말고

> ② 중복 자산번호는 새기에 입력 안되게 막아주고 / 임대중기기와 보유중인 재고들도 중복 자산번호 있으면 경고 표시 나오게 해줘 검증해줘 / **그리고 구글시트 연동은 이제 끊을거야** / 재고들 사양이나 기타 위치등 변경 쉽게 할수있게 해줘 예를들어 일괄적으로 새기기로 변경해야 한다면 체크쭉 해서 일괄 수정할수있게 한다던지 / 사양을 아까 말했듯이 i5/12/16/256/x/내장 이런식으로 간단하게 적어도 각 항목에 한번에 들어갈수있게 해주고 / 선택도 전체 선택하는 버튼 다 만들어주고

갈래: **A** 입고 여러 줄+사진 · **B** 일괄수정(입고 대장·**IT 재고 리스트**) · **C** 사양 빗금 한 줄 · **D** 소문자→대문자 · **E** 중복 자산번호 · **F** 전체 선택 단추 · **G** 구글시트 끊기(밑그림만) · **⑤ 새기기**(이미 있음 — 확인만)

---

## 0. 사용자에게 물을 것 (답을 받고 진행 — 추천안 먼저)

| # | 물음 | 추천안(이대로면 "추천대로"라고만 답해 주세요) | 왜 묻나 |
|---|---|---|---|
| **Q1** | **"구글시트 연동 끊기"를 언제 할까요?** ⓐ 지금은 시트가 원본인 채로 두고, 일괄수정이 **시트에도 같이 쓰게**(2~3일) ⓑ 시트를 바로 끊고 **앱이 원본**으로(큰 공사 — §6) | **ⓐ 를 먼저, ⓑ 는 날을 따로 잡기.** 지금 시트를 끊으면 **사양 바꾸기·기기 예약(영업웹 포함)·영업웹 기기 상세·오버홀 재고 반영·입고 새 줄 자동계산이 전부 그 자리에서 멈춥니다**(§6-2). 끊는 건 "스위치 하나"가 아니라 **28개 화면·7개 쓰기 길**을 옮기는 일이에요 | 잘못 끊으면 영업웹까지 같이 멈춥니다 |
| **Q2** | **IT 재고 리스트(`/`)에서 일괄수정**으로 바꿀 수 있게 할 칸은? | **① 사양(PC라벨) ② 위치 ③ 비고에 `새기기` 붙이기/떼기 ④ 제조사 ⑤ 모델명** 다섯 가지. **품목(탭 옮기기)은 빼기** — 줄을 지웠다 다시 만드는 일이라 위험합니다 | 시트는 되돌리기가 없습니다 |
| **Q3** | 한 번에 **몇 대까지** 일괄수정할까요? | **10대**(지금 [일괄 예약]과 같은 숫자). 구글시트 1분 한도(60회)를 앱 전체가 같이 써요. **시트를 끊은 뒤(ⓑ)에는 100대도 가능** | 많이 하면 중간에 멈춥니다 |
| **Q4** | **중간에 실패하면** 어떻게 할까요? | **줄별로 ✅/⏭/⚠ 결과를 보여 주고 [🔁 못 한 것만 다시]**. 자동 재시도 없음, 이미 바뀐 줄은 되돌리지 않음 | 반출 보고·출고 준비와 같은 방식 |
| **Q5** | **소문자→대문자**를 여섯 칸 전부에 할까요? (`i5`→`I5`, `x`→`X`, `arc`→`ARC`, `1660s`→`1660S`) | **예, 여섯 칸 모두 영문만 대문자**(한글 `내장`·숫자는 그대로). **이미 시트에 들어 있는 값은 안 건드립니다** — 앞으로 적는 값만 | 지금은 `i5…` 로 적으면 구분이 `i5고사데` 가 되어 `I5고사데` 와 **다른 줄로 갈라집니다**(§2-D 실측) |
| **Q6** | **중복 자산번호 경고**를 어디에 보여 드릴까요? | **IT 재고 리스트(`/`) 맨 위 빨간 띠** `⚠ 자산번호가 겹치는 기기 n건 — 보기` → 누르면 **겹치는 것만** 거름 + 그 줄에 `🔁 겹침` 배지(임대중·재고 가리지 않고 전부). **고치거나 지우는 건 사람이** — 앱이 자동으로 안 함 | 어디에 있는지부터 보여야 고칠 수 있습니다 |
| **Q7**(보너스) | 입고 대장 **일괄수정에서 상태를 '입고완료'로** 고르는 것은 지금 **IT재고에 아무것도 안 들어가는 반쪽짜리**입니다(§2-B). | **그 선택을 막고 "입고완료는 [입고완료 처리] 단추로"** 라고 안내 | 12-11 실측 "브랜드 빈 입고완료 21줄 전부 완료 시각 없음" 이 이것 |

---

## 1. 한 줄 목표 · 쓰는 사람

- **A** 입고 대장에서 여러 줄 체크 → **사진 한 번에** 입고완료 — 창고/현장 **핸드폰**이 주.
- **B** 여러 줄 **일괄수정** — **입고 대장(`/receiving`)** 과 **IT 재고 리스트(`/`)** 둘 다. 주로 **PC**.
- **C** 사양을 `i5/12/16/256/x/내장` 처럼 **빗금 한 줄**로 붙여넣어 여섯 칸을 한 번에 — **PC·핸드폰**.
- **D** 사양을 **소문자로 쳐도 대문자로** — 모든 화면 공통.
- **E** **중복 자산번호** — ① 새로 만들 때 막기 ② 이미 있는 겹침을 **보여 주기만**.
- **F** **전체 선택 단추** — 지금 핸드폰에서 전체 선택이 **아예 안 보입니다**(§2-F).
- **G** 구글시트 끊기 — 이번엔 **밑그림·순서만**(§6).
- **⑤ 새기기 = 이미 있음**(2026-12-15 배포). §5 에서 확인만.

---

## 2. 지금 어떻게 되어 있나 (코드 근거)

### 2-A. 여러 줄 → 사진 → 입고완료 — **거의 다 있음**

| 단계 | 파일:줄 | 지금 하는 일 |
|---|---|---|
| 줄 체크 | `components/receiving/ReceivingTable.tsx:437` `<th className="rcv-w-check" data-m="check">` | 표에 체크 칸 |
| 전체 체크 | `components/receiving/ReceivingPage.tsx:425` `toggleSelectAll` | **보이는(거른) 줄 전부**. 다만 **머리줄 체크박스 하나뿐** → 핸드폰에서 안 보임(§2-F) |
| 고른 줄 막대 | `ReceivingPage.tsx:561~579` | `n건 선택됨` + **[입고완료 처리]** · [📨 입고 보고 보내기] · [일괄 수정] · [선택 삭제] · [선택 해제] |
| 여러 줄 입고완료 | `ReceivingPage.tsx:441` `handleBulkComplete` | 고른 줄 중 **`status === '입고대기'`** 만 모아 창으로 |
| 창 | `components/receiving/ReceivingCompleteModal.tsx` | 줄 여럿을 한 창에서: 위치 한 번 · 줄마다 자산번호/시리얼 · 빈 필수값 채우기(`rcv-fix`) · **이 창 PC 사양** 한 번 |
| **사진 스캔** | `ReceivingCompleteModal.tsx:183 handleScanFiles` + `:433~445` `<input type="file" multiple>` | 사진 여러 장 → 한 장씩 OCR(`lib/ocrClient.ts scanLabelImage`) → `lib/receivingScan.ts applyPhotoScans` 가 **처음부터 다시** 자리 계산 → 못 넣은 사진은 번호·이유 |
| 보내기 | `ReceivingPage.tsx:305 handleCompleteSubmit` | 줄마다 `completeReceivingWithDetails` **동시 3개씩**(`:60 runWithConcurrency`) → 끝에 `fillReceivedFormulas` 한 번 → 📨 카톡 |

→ **"없는 기능"이 아니라 "안 보이거나, 많이 하면 흔들리는 기능"**. 정말 없는 것:

1. **상한이 없음.** 한 줄이 쓰는 시트 호출 = `findExistingAsset` → `getAssetFromSheets`(`lib/inventory/sheets.ts:844`)가 **번호 하나에 최대 11회 읽기**(`sheets.ts:841~842` 주석) + append 1회. 30줄이면 분당 60회 한도를 혼자 다 씁니다. `/receiving` page `maxDuration = 60`(`app/receiving/page.tsx:11`)도 걸림.
2. **'입고완료' 줄을 섞어 고르면 조용히 빠짐** — 몇 건이 빠졌는지 안 알려 줌.
3. **실패한 줄만 다시 하기가 없음** — 토스트에 앞 2건만, 창은 닫히고 체크도 전부 풀림(`:376 clearSelection()`).
4. 사진은 **한 장에 기기 하나**가 전제.

#### `사진으로 일괄 등록`(`PhotoBatchImportModal`)과 다른 점 — 섞지 말 것

| | 여러 줄 체크 → [입고완료 처리] → 📷 | ＋ 사진으로 일괄 등록 |
|---|---|---|
| 출발점 | **이미 입고 대장에 있는 줄** | 줄이 **없음** |
| 하는 일 | 자산번호·시리얼만 사진으로 채우고 입고완료 | 머리 정보 한 벌 적고 **새 줄을 만들며 바로 입고완료**(`createAndCompleteReceivingBatch`, `app/receiving/actions.ts:216`) |
| 품목·모델 | 줄마다 달라도 됨 | **전부 같아야 함** |
| 못 읽은 사진 | 번호·이유로 알려 줌 | **조용히 빈 줄로**(`PhotoBatchImportModal.tsx:100~103` — 알려진 구멍, 이번에도 안 고침) |

### 2-B. 일괄수정 — 두 화면 모두 **IT재고 시트에 아무것도 안 씀**

**ⓐ 입고 대장(`/receiving`)**
- 창 `components/receiving/BulkEditModal.tsx` — 체크한 칸만 같은 값으로(대상 17개 `:36~54`, 자산번호·시리얼·수량은 일부러 뺌 `:13`).
- 저장 `ReceivingPage.tsx:470 handleBulkEditSave` → 줄마다 `updateReceiving`(`app/receiving/actions.ts:278`) = **Supabase `it_receiving` 한 줄 update + `revalidatePath`**. 구글시트 호출 **0**.
- → CLAUDE.md 의 "일괄 수정으로 상태만 '입고완료'로 바꾼 줄은 IT재고 반영 없음"이 이것. `status:'입고완료'` 는 **글자만** 바뀌고 `completeReceivingCore`(`actions.ts:460`)를 안 거쳐 **IT재고 줄도 없고 `completed_at` 도 없음**.
- 곁다리 낭비: 20줄 고치면 `revalidatePath('/receiving')` 가 **20번** → page 가 20번 `select('*', {count:'exact'})`(최대 1000줄). 묶음 액션 하나면 **1번**.

**ⓑ IT 재고 리스트(`/`) — 일괄수정 자체가 없음**
- 체크칸·전체선택은 **이미 있음**: `components/InventoryTable.tsx:116`(머리줄 전체선택) · `:136`(줄마다).
- 고른 줄 막대 `components/InventoryPage.tsx:454~466` = **[일괄 예약] · [🖨 선택 인쇄] · [선택 해제]** 셋뿐.
- **[일괄 예약]은 이미 "여러 대를 차례로 시트에 쓰는" 본보기**(`app/inventoryReserveActions.ts:51~57`, 한 번에 `RESERVE_IT_BATCH_MAX = 10`대 — `lib/stockReserve/types.ts:49`). B 도 **같은 모양**으로 만들면 됩니다.
- 한 대씩 고치는 길은 이미 있음: 수정 창 `AssetModal`(→ `updateAsset`) · 자산 상세 `✎ 사양 바꾸기`(`SpecChangeDialog` → `updateAssetSpec`).
- **숨은 구멍**: `AssetModal` 의 `☑ 새기기` 체크박스(`AssetModal.tsx:368`)는 **시트 모드에서 아무 효과가 없습니다** — 시트 쓰기(`buildRowArray`)가 `isNew` 를 안 쓰고, 읽을 때만 비고에서 유도(`sheets.ts:275 isNew: deriveIsNew(remark)`). 즉 **지금 "새기기로 바꾸기"는 비고 글을 손으로 고치는 수밖에 없습니다.** 사용자가 "일괄적으로 새기기로 변경"이라고 한 이유로 보입니다.

### 2-C. 사양 입력 — 두 갈래

| | `lib/inventory/specLabel.ts` (IT재고 B칸) | `lib/salesConfirms/specLine.ts` (확인서 표) |
|---|---|---|
| 꼴 | **`CPU/세대/RAM/SSD/HDD/그래픽` 여섯 조각**, 단위 없는 숫자(`U5/225/16/512/X/내장`) | `CPU / RAM / SSD / HDD / 그래픽` 다섯 자리, 단위 붙은 글자 |
| 화면 | `components/inventory/SpecSlotsEditor.tsx` — **여섯 칸**(6조각이 아니면 글자 한 칸) | 표 안 한 줄 |

→ **C 는 `specLabel.ts` 쪽**. 확인서 쪽은 자릿수·단위가 달라 **섞지 않습니다**(범위 밖).

**빗금 한 줄 입력은 지금 `BulkEditModal` 에만 있습니다**(`BulkEditModal.tsx:187~201`, placeholder `… 예: U5/225/16/512/X/내장`). 정작 많이 쓰는 **IT재고 수정 창·자산 상세·입고 등록·입고완료 창에는 없음**(여섯 칸만).

### 2-D. 대소문자 — 지금은 **친 그대로**. 그게 숫자를 갈라놓습니다

`lib/inventory/specLabel.ts normalizeSlot`(`:70~110`)

- RAM·SSD·HDD = 숫자 정리, `x`·`없음`·`무`·`none`·`-` → **`X`**(없음 표시는 **이미** 대문자로 바뀜 — 사용자 예시의 `x` 는 지금도 `X` 가 됩니다)
- **CPU·세대·그래픽 = 띄어쓰기만 빼고 글자 그대로** — 머리 주석 `:8` 에 "**"Arc" 를 "ARC" 로 바꾸지 않음**" 이라고 **일부러** 적혀 있음

이 PC 에서 `node` 로 `specLabel.ts`·`gubunRule.ts` 를 바로 불러 실측:

```
"i5/12/32/500/2/1660"  → checkSpecLabel: null         ← 막지 않음. 소문자 i5 가 시트로 그대로
"i5/12/32/500"         → checkSpecLabel: null         ← 4조각도 "글자 통째"로 통과(!)
"u5/225/16/512/x/내장" → 조각: u5|225|16|512|X|내장   ← x 는 X 로 되는데 u5 는 그대로
데스크탑 "i5/12/32/500/2/1660" → 구분 "i5고설데"
데스크탑 "I5/12/32/500/2/1660" → 구분 "I5고설데"
노트북  "u5/225/16/512/X/내장" → 구분 "u5고사노"
```

- 구분(시트 A칸 = `lib/inventory/gubunRule.ts gubunFromLabel`)은 **라벨 앞 두 글자를 그대로** 돌려줌(`:114` `const l2 = B.slice(0, 2);` — 시트 수식 `LEFT(B,2)` 와 같음).
- 그 글자가 그대로 묶음 열쇠: `lib/inventory/assetWhat.ts:85 bucketOf` 가 `w.detailCode.trim()` 을 그대로 씀.
- → **`i5고설데` 와 `I5고설데` 가 다른 줄로 갈라짐**: 재고 현황판 세부구분 · 출고 예정 상자 · 자산 이력 나간 기기 집계 · **영업웹 창구 `it-stock/1` 의 `bucket`**(`lib/stockExport/build.ts:62`).
- 이미 대소문자를 무시하는 곳: `splitGubunCode`(`gubunRule.ts:145`) · `lib/pcLifecycle/cpuGen.ts:48~49`(`toUpperCase()`) · `lib/salesConfirms/specCompare.ts:31 normText`(`toLowerCase()`). 그래픽은 구분 계산에 **숫자만** 쓰임(`gubunRule.ts:38 vgaCellFromLabel`).

→ **D 는 "보기 좋게"가 아니라 숫자가 갈라지는 버그를 막는 일**. 단 **`normalizeSlot` 자체를 고치면 안 됩니다**(§9).

### 2-E. 중복 자산번호 — **지금은 거의 안 막고, 아무 데도 안 보여 줍니다**

| 새 줄을 만드는 길 | 중복을 보나? | 근거 |
|---|---|---|
| **＋ 재고입력**(`AssetModal` → `createAsset` → `createAssetInSheet`) | **그 탭 하나만**(`sheets.ts:477~480` `cache.rowByAssetId.has(…)`), 색인은 **60초**까지 묵은 것(`CREATE_INDEX_MAX_AGE_MS`). **다른 탭에 같은 번호가 있으면 못 막음**. `validate`(`app/actions.ts:43`)는 빈칸·모델명만 봄 | `sheets.ts:455~457` 주석에 "1분 안에 사람이 넣은 같은 번호는 못 거름(남은 위험)" |
| **입고완료**(`completeReceivingCore` → `findExistingAsset`) | 5탭을 찾되(`getAssetFromSheets` → `findAssetAnywhere` `sheets.ts:824`), 찾으면 **막지 않고 "귀환자산"으로 보고 위치만 바꿈**. **못 읽은 탭이 있어도 "없음"으로 보고 새 줄을 만들 수 있음**(이 함수는 `failed` 를 안 돌려줌) | `app/receiving/actions.ts:419~426` |
| **실재고 조사 신규등록** | ✅ **모범** — `findAssetsInSheets`(batchGet 1회)로 **5탭 전부** 확인 + **못 읽은 탭이 있으면 '모름'(error) → 안 만듦** | `app/stocktake/actions.ts:604~617` 주석 · `:655~662` |
| **품목 바꾸기**(`moveRowToCategory`) | 새 탭에 만들고 원래 줄을 지움 — 지우기가 실패하면 **두 탭에 같은 번호가 남음**(`sheets.ts:1049~1056` `partial`) | 그대로 |

**중복이 실제로 있다는 증거(코드 주석)**: `components/InventoryTable.tsx:131~133`
> *"자산번호가 시트에 중복 입력돼 있거나(**"A0001"가 두 카테고리에 걸쳐 있는 등**) 비어있는 경우("없음" 같은 오입력 포함)가 실제로 있어서, index까지 합쳐 항상 고유한 key로 만듭니다."*

**중복이 지금 일으키는 사고**:
- `selectionKey = \`${item.category}-${item.assetId}\``(`InventoryPage.tsx:235`·`InventoryTable.tsx:82`) → **같은 탭 안에 같은 번호가 둘이면 한 줄을 체크해도 둘 다 체크**되고, `selectedItems` 에 둘 다 담깁니다. **일괄수정(B)을 붙이면 엉뚱한 줄에 씁니다.** → **E 를 B 보다 먼저 해야 합니다.**
- `findAssetAnywhere`(`sheets.ts:824`)는 **먼저 걸린 탭 하나**만 돌려줌 → 수정·예약·출고 반영이 "둘 중 아무 줄"에 씁니다.
- `findAssetsInSheets`(`:874`)는 "앞 탭이 이김, 같은 탭이면 뒤 줄이 이김"으로 **조용히 하나만** 고릅니다.

**셀 재료는 이미 다 있음**: `/` page 가 `listAllAssets()` **1회**로 5탭 전부(임대중·재고 가리지 않고)를 읽어 `items` 로 넘기고, 못 읽은 탭은 `failed` → `failedCategories` 로 화면까지 옵니다(`app/page.tsx:43~109`). **시트를 더 읽지 않고** 중복을 셀 수 있습니다.

### 2-F. 전체 선택 — **핸드폰에서는 아예 안 보임**

- 두 화면 모두 전체선택이 **표 머리줄 체크박스 하나**뿐: `InventoryTable.tsx:116` · `ReceivingTable.tsx:437`.
- 핸드폰(≤640px)은 `table.m-cards > thead { display:none }`(`app/globals.css:3176`) → **머리줄이 통째로 숨겨져 전체선택 체크박스가 사라집니다.** 사용자가 "선택도 전체 선택하는 버튼 다 만들어주고" 라고 한 이유.
- 고르는 범위: 두 화면 다 **거른 결과 전부**(`visibleItems`/`visible`) — 화면에 먼저 그려지는 앞 120줄만이 아님(`InventoryTable.tsx:108 rows = renderAll ? items : items.slice(0, FIRST_PAINT_ROWS)` 는 **그리기만** 자름). 이 규칙은 그대로 둡니다.

### 2-G. IT재고 시트 쓰기 규칙 (B 가 지켜야 할 것)

`lib/inventory/sheets.ts updateAssetInSheet`(`:926`) → `updateRowInPlace`(`:944`)

1. 자산번호로 줄 찾기 → 없으면 `SheetWriteRefused('not_found')` **throw**
2. 사양은 `before` 가 있고 사람이 바꿨을 때만 `planSpecEdit` 로 **서버가 다시 만들어** 검사(`:952~957`)
3. **쓰기 직전 그 줄을 다시 읽음**(`readVerifiedRow` — 1회, 자산번호 확인)
4. `sheetCellPlan.planCellWrites` 로 **허용 칸(`WRITABLE_ROLES` = 사양·비고·모델명·제조사·위치·시리얼·화면크기) 중 바뀐 칸만**
5. **수식 칸은 절대 안 씀**(화면크기만 빼고 경고, 그 밖은 throw)
6. 동시 수정 → `conflict` **throw**
7. `values.batchUpdate` **RAW, 한 칸씩**
8. 읽기~쓰기 사이에 다른 `await` 안 둠(`:965` 주석)

본보기 둘(그대로 따라갈 것):
- `lib/withdrawal/stock.ts:380` — `updateAssetInSheet(row.assetId, { ...row, location, history }, row)` (**before = 방금 읽은 줄**), 앞에서 `listAllAssets` **1회**
- `lib/overhaulSpec/apply.ts:217` — 같은 모양

---

## 3. 데이터 설계

**SQL 없음.** A~F 모두 새 표·새 칸이 필요 없습니다(순서표 마지막 번호는 51 — 새 번호를 쓰지 않습니다). **G(시트 끊기)는 SQL 이 필요하지만 이번 범위가 아닙니다**(§6).

| 무엇 | 어디 | 비고 |
|---|---|---|
| 입고 줄 | Supabase `it_receiving`(`spec_label` 은 SQL 32번으로 이미 있음) | B-ⓐ 가 쓰는 칸 |
| IT재고 | 구글시트 IT재고 워크북(탭 = 품목 5개) | B 가 쓰는 칸 = 머리줄 역할 **`spec`(사양) · `location`(위치) · `remark`(비고) · `brand`(제조사) · `model`(모델명)**. **열 글자로 찍지 않고 머리줄 역할로만** 찾음 |
| 금지 칸 | 자산번호·구분(A)·VGA(C)·품목(G)·업체명(K)·종료일(L)·오버홀 펼침(O~Y)·용도구분·예약자·예약일 | `assertWritable`·`findForbiddenWrite` 가 이미 막음 — **건드리지 않음** |
| B 의 결과 기록 | **DB 에 안 남김** — 액션 응답으로만 | SQL 을 안 만들기 위한 선택. 새로 고치면 사라짐(사람이 보고 있는 작업이라 괜찮음) |
| E 중복 셈 | **화면에서 계산**(`/` 가 이미 가진 `items` + `failedCategories`) | 시트 추가 읽기 0 · DB 0 |

---

## 4. 화면 흐름

### A — 여러 줄 → 사진 → 입고완료 (다듬기)

**PC·핸드폰 같음**

1. 줄 체크(또는 **[전체 선택]** — F) → 위에 `n건 선택됨` 막대
2. **[📷 사진으로 입고완료]**(지금 [입고완료 처리] 이름만 바꿔 뜻이 보이게)
3. 창이 열리기 전 화면에서:
   - 20줄 넘으면 "한 번에 20줄까지 골라 주세요(지금 n줄)" → 안 열림
   - 입고대기가 아닌 줄은 빼고 "입고완료·취소인 n건은 뺐어요" 를 창 맨 위 한 줄
4. 창: 위치 고르기 → **[📷 사진으로 스캔해서 채우기]**(자리만 위로) → 진행 `(3/20)` → 자동으로 들어가고 못 넣은 사진은 번호·이유
5. 빈 자산번호가 있으면 ⚠ 띠(지금 그대로), 직접 칠 수 있음
6. [확인] → **결과 상자**(토스트 말고): `✅ 17건` / `⚠ 3건 — 순번 12 A0001: 이유` + **[🔁 못 한 줄만 다시]**
7. **성공한 줄만** 체크 해제

### B-ⓐ — 입고 대장 일괄수정 → IT재고에도 (Q1 이 ⓐ 일 때)

1. 줄 체크 → [일괄 수정]
2. 창 맨 아래 새 체크: **`☐ IT재고 시트에도 같은 값 적기(제조사·모델명·사양만)`** (기본 꺼짐)
   - 켜면 회색 글: *"IT재고에 이미 있는 기기(자산번호가 있고 입고완료된 줄)만 바뀌어요. 위치·품목·비고는 안 바뀌어요. 시트는 되돌릴 수 없어요."*
   - 머리에 `IT재고에 반영될 줄: n건 / 안 될 줄: m건` 미리 셈(화면에서 — 서버 안 부름)
   - 고른 줄이 상한을 넘으면 이 체크를 못 켬
3. [n건에 적용] → 새 액션 `bulkUpdateReceiving` (§4-B-서버)
4. 결과 상자: `입고 대장 20건 수정` + `IT재고 ✅ 14 · ⏭ 4(아직 IT재고에 없음) · ⚠ 2` + 줄별 이유 + [🔁 못 쓴 줄만 다시] + [📋 결과 복사]. **창은 안 닫힘**

### B-ⓑ — **IT 재고 리스트(`/`) 일괄수정** (사용자가 말한 "재고들 사양이나 기타 위치등")

**PC 가 주. 핸드폰도 됨(창이 세로로 접힘)**

1. `/` 에서 거르기(품목·상태·구분 등) → **[전체 선택]**(F) 또는 줄 체크
2. 막대에 새 단추 **[✎ 일괄 수정]**(지금 [일괄 예약] 옆)
3. 창 `InventoryBulkEditModal` — 체크한 칸만 적용(입고 대장 창과 같은 모양):

   | 칸 | 입력 | 시트 칸 |
   |---|---|---|
   | **사양(PC라벨)** | `SpecSlotsEditor`(여섯 칸 + **빗금 붙여넣기** — C) | `spec` — **노트북·데스크탑 줄만**, 다른 품목은 ⏭ |
   | **위치** | 지금 재고에 있는 위치 목록에서 고르기 + 직접 입력 | `location` |
   | **비고 `새기기`** | `[새기기 붙이기] / [새기기 떼기] / [안 바꿈]` 세 칩 | `remark` — 첫 토막만 |
   | **제조사** | 글자(지금 재고 브랜드 추천) | `brand` |
   | **모델명** | 글자 | `model` |

   - 창 머리: `고른 n대 중 바꿀 수 있는 것 m대`(사양은 노트북·데스크탑만, 자산번호 빈 줄·중복 줄은 뺌)
   - **상한 넘으면** `[적용]` 이 안 눌림 + 안내
   - **빨간 확인 줄**: `IT재고 시트에 바로 씁니다 — 되돌릴 수 없어요` + 체크 하나
4. [적용] → 새 액션 `bulkUpdateAssets`
5. 결과 상자 + [🔁 못 한 것만 다시] (B-ⓐ 와 같은 모양·같은 CSS)

#### `새기기` 붙이기/떼기 규칙 (꼭 지킬 것)

- **떼기** = 이미 있는 순수 함수 `lib/inventory/history.ts stripNewTag`(`:27`) **그대로**. `/` 로 나눈 첫 토막이 **정확히 `새기기`** 일 때만, **slice 두 번만**(재조립·정규식 치환 금지), 다음 토막이 `*` 로 시작하면 **안 뗌**(악성 표시 `/*` 보호).
- **붙이기** = **같은 파일에 새 순수 함수 `addNewTag(history)`** — 같은 방식(slice 만):
  - 첫 토막이 이미 `새기기` 면 **그대로**(`added:false`)
  - 비고가 비어 있으면 `새기기`
  - 아니면 **맨 앞에** `새기기 / ` 를 붙임 → `새기기 / 구매입고` 꼴(= 입고완료가 만드는 글자와 **같은 순서**, `app/receiving/actions.ts:520`)
  - `deriveIsNew`(`lib/inventory/status.ts:98`)가 참이 되는지 **그 함수로 되읽어 확인**한 뒤에만 `added:true`
  - **`NEW_DEVICE_TAG`(`history.ts:14`) 글자를 다른 파일에 베끼지 말 것**
- `AssetModal` 의 `☑ 새기기` 체크박스(지금 시트에 안 들어감 — §2-B)는 **이번에 건드리지 않음**. 고치려면 별도 건(사용자에게 따로 보고).

#### 4-B-서버 — 두 화면 공통 순서 (고정)

```
1) 화면 값을 믿지 않음 — ids(상한 이하)로 원본을 다시 읽음
     · 입고 대장: it_receiving 에서 필요한 칸만
     · IT 재고:   findAssetsInSheets(자산번호들)  ← 구글시트 읽기 **1회**(batchGet 5탭) + 쓰기 색인 갱신
2) 못 읽은 탭(failed)이 있으면 → 그 탭에 있을 수 있는 번호는 '모름'으로 skipped (절대 새 줄 안 만듦)
3) **중복 자산번호는 건너뜀** — findAssetsInSheets 가 하나만 고르므로 엉뚱한 줄에 쓸 수 있음
     → skipped '자산번호가 겹쳐요 — 먼저 시트에서 정리해 주세요'  (E 와 짝)
4) 반영 대상 고르기(순수 함수): 사양은 노트북·데스크탑만 · 자산번호 있음 · patch 에 바꿀 칸 있음
5) 기기마다 **차례로**(동시 금지):
     updateAssetInSheet(자산번호, { ...방금 읽은 asset, 바꿀 칸만 }, 방금 읽은 asset)
     · before = 방금 읽은 asset → 바뀐 칸만 써짐, 사람이 시트에서 고친 다른 칸은 안 건드림
     · throw(SheetWriteRefused) 는 그 줄만 failed — 다음 줄 계속
     · 429/quota 면 **남은 줄 멈춤** + "1분쯤 뒤 🔁"
     · 읽기~쓰기 사이에 Supabase 호출을 끼우지 않음
6) revalidatePath **한 번** → 줄별 결과 돌려줌
```

시트 호출 수: `1(batchGet) + 대마다 읽기1·쓰기1` → **10대 = 읽기 11 · 쓰기 10**(분당 60 안). 20대 넘기게 되면 반출처럼 `12대 넘으면 3초 쉼`(`lib/withdrawal/stock.ts:61~62`)을 같이 넣을 것.

### C — 사양 빗금(/) 한 번에 넣기

**`SpecSlotsEditor` 안에 넣습니다 — 한 번 넣으면 다섯 곳에 동시에 생김**

지금 `SpecSlotsEditor` 를 부르는 곳: `components/AssetModal.tsx:242`(IT재고 ✎ 수정) · `components/inventory/SpecChangeDialog.tsx:145`(자산 상세) · `components/receiving/ReceivingModal.tsx:387`(입고 등록·수정) · `components/receiving/ReceivingCompleteModal.tsx:437`(입고완료 창) · **(새로) `/` 일괄수정 창**

1. 여섯 칸 **위**에 한 줄: `📋 빗금으로 한 번에` + 입력칸 `i5/12/16/256/x/내장` + [넣기]
2. 붙여넣거나 치고 [넣기](또는 Enter) → **저장하지 않고 여섯 칸에 값만** 채움(대문자·`X` 로 정리된 값)
3. 아래 기존 미리보기(`전 → 후`)·구분 미리보기에 반영 → 사람이 확인 후 평소 [저장]
4. **틀리면 아무 칸도 안 채우고** 빨간 한 줄:
   - 조각이 6개가 아님 → `빗금으로 나눈 칸이 4개예요 — CPU/세대/RAM/SSD/HDD/그래픽 여섯 칸으로 적어 주세요(없으면 X)`
   - 칸 하나가 규칙에 안 맞음 → `normalizeSlot` 이 주는 쉬운 말 그대로
5. 핸드폰: 한 줄 입력칸 하나 — 여섯 칸을 따로 치는 것보다 훨씬 편함(`.spec-slots` 는 ≤640px 에서 3칸×2줄, `globals.css:4605`). 글자 16px 유지
6. **6조각이 아닌 기존 라벨(맥 등)** 은 `SpecSlotsEditor` 가 "글자 한 칸" 모드라 이 줄을 **안 보여 줌**

### D — 소문자 → 대문자

1. 여섯 칸 중 아무 칸에 `i5` → 칸에 **`I5`** 로 보임
2. 빗금 한 줄 `i5/12/16/256/x/내장` [넣기] → `I5 | 12 | 16 | 256 | X | 내장`
3. 일괄수정 창의 사양 한 줄도 같은 규칙
4. **이미 시트에 든 소문자 값은 안 건드림** — `SpecSlotsEditor` 는 사람이 **안 건드린 칸**은 `beforeParts[i]` 그대로(`SpecSlotsEditor.tsx:108~111`), `replaceSlots` 도 **바뀐 자리만**(`specLabel.ts:116~128`) → "앞으로 넣는 값만 대문자"가 **저절로** 지켜짐

### E — 중복 자산번호

#### E-① 새로 만들 때 막기

| 길 | 바꿀 것 |
|---|---|
| **＋ 재고입력**(`createAsset`) | `createAssetInSheet` 를 부르기 **전에** 서버가 `findAssetsInSheets([번호])` **1회** → ⓐ 이미 있음 → 거절 `이미 IT재고(노트북 · 위치 A1)에 있는 자산번호예요` ⓑ **못 읽은 탭 있음 → 거절**(`새 줄을 만들지 않았어요 — IT재고를 다 못 읽었어요(1분쯤 뒤 다시)`) ⓒ 없음 → 지금처럼 진행. **실재고 조사(`app/stocktake/actions.ts:604~617`)와 글자까지 같은 규칙** |
| **입고완료**(`completeReceivingCore`) | `findExistingAsset` 을 `findAssetsInSheets` 쪽으로 바꿔 **못 읽은 탭이 있으면 새 줄을 만들지 않음**(그 줄만 실패 — 입고완료 안 됨). 이미 있으면 **지금처럼 귀환자산 처리**(막지 않음 — 이건 정상 흐름) |
| **실재고 신규등록** | **그대로**(이미 맞음) |
| **품목 바꾸기 반쯤 됨** | 그대로(이미 `partial` 로 사람에게 알림) — E-② 띠에 걸림 |

#### E-② 겹치는 번호 보여 주기 (**보여 주기만 — 자동으로 고치거나 지우지 않음**)

- 계산 = 새 순수 함수 `lib/inventory/duplicateAssets.ts findDuplicateAssetIds(items, failedCategories)`
  - 열쇠 = 자산번호를 **앞뒤 공백만 떼고 대문자로**(`findAssetAnywhere`(`sheets.ts:670`)가 이미 대문자 비교를 하므로 같은 기준)
  - 빈 자산번호·`AUTO-` 로 시작하는 자동 번호는 **빼지 않고 따로 셈**(빈칸은 `빈 자산번호 n건` 으로만)
  - 결과 = `[{ assetId, count, rows: [{category, location, status}] }]` — **임대중·재고를 가리지 않고 전부**
  - **`failedCategories` 가 비어 있지 않으면** 띠 글에 `(못 읽은 탭 n개가 있어 더 있을 수 있어요)` 를 붙이고 **"겹침 0" 을 '없음'이라고 쓰지 않음**(`lib/inventory/tabRead.ts` 규칙과 같게 — `inventoryReadWarning` 문구를 그대로 재사용)
- 화면 `/`:
  - 맨 위(기존 `InventoryReadWarning` 바로 아래) 빨간 띠 `⚠ 자산번호가 겹치는 기기 n건 (번호 m개) — 보기`
  - [보기] = 겹치는 줄만 거름(주소에 안 남기고 화면 상태로만 — 필터 열쇠를 새로 만들지 않음)
  - 줄에 `🔁 겹침` 배지(`m-cards` 에서는 `data-m="badge"` 자리)
  - 띠에 [📋 목록 복사] — `자산번호 / 품목 / 위치 / 상태` 만(사람이 시트에서 찾기 좋게)
- **일괄수정(B)·일괄 예약은 겹치는 번호를 건너뜀**(§4-B-서버 3)
- 홈 카드·영업웹 창구에는 **안 넣음**(이번 범위 밖)

### F — 전체 선택 단추

**두 화면(`/`·`/receiving`) 같은 모양**

- 표 **위**(막대 자리)에 늘 보이는 단추 두 개:
  - **[☑ 전체 선택]** — 지금 **거른 결과 전부**(`visibleItems`/`visible`, 앞 120줄이 아님). 숫자를 같이: `☑ 전체 선택 (n건)`
  - 하나라도 골랐으면 **[선택 해제]**(이미 있음)
- 전부 골라져 있으면 단추 글이 **[☐ 전체 해제]** 로 바뀜(머리줄 체크박스와 같은 토글 — `toggleSelectAll` **그대로 재사용**, 새 함수 없음)
- 머리줄 체크박스는 **그대로 둠**(PC 습관)
- 핸드폰(≤640px)에서 이 단추가 **반드시 보여야 함** — 지금 `thead` 가 숨겨져 전체선택이 사라짐(`globals.css:3176`)
- `n건 선택됨` 막대는 390px 에서 단추 5개가 넘치므로 `flex-wrap` 로 접기

---

## 5. ⑤ 새기기 — 이미 있음(확인만)

- `app/receiving/actions.ts:520` — 입고완료가 새 자산을 만들 때
  `history: entry.kind === '렌탈입고예정' ? '렌탈입고' : '새기기 / 구매입고'`
- 판정 `lib/inventory/status.ts:98 deriveIsNew` = 비고를 `/` 로 나눈 **첫 토막이 정확히 `새기기`**
- 떼기 `lib/inventory/history.ts stripNewTag` + 스위치 `lib/inventory/outboundClear.ts:22 OUTBOUND_CLEAR_NEW_TAG = false`(출고 때 떼기는 아직 꺼짐)
- → **이번에 손대지 않습니다.** 다만 §2-B 의 **`AssetModal` ☑ 새기기 체크박스가 시트에 안 들어가는 것**은 따로 알려 드릴 것(B-ⓑ 의 `새기기 붙이기` 칩이 그 자리를 대신함).

---

## 6. B 의 두 갈래 — (가) 시트에도 쓰기 vs (나) 시트 끊기

### 6-1. 한눈에

| | **(가) 시트가 원본인 채로 일괄수정이 시트에도 씀** | **(나) 시트를 끊고 앱 DB 가 원본** |
|---|---|---|
| 하는 일 | 새 서버 액션 2개(`bulkUpdateReceiving`·`bulkUpdateAssets`) + 창 2개 + 결과 상자 | 읽기 **28개 파일**·쓰기 **7개 길**을 Supabase 로 옮기고, 시트 수식이 하던 계산을 앱이 함 |
| 크기(어림) | **2~3일**(구현 1~1.5일 + integration-rules + 시험) | **2~4주**, 여러 번에 나눠 배포. 중간에 되돌릴 지점을 만들어야 함 |
| 새 SQL | **없음** | 있음 — `it_assets` 를 지금 시트 칸에 맞게 손보고, 색인·유일 제약(자산번호)·RLS. sql-review 필요 |
| 한 번에 몇 대 | **10~20대**(시트 분당 60회) | **제한 사실상 없음**(수백 대) |
| 속도 | 대당 ~1초 | 대당 ~0.01초 |
| 되돌리기 | **시트는 못 되돌림**(줄별 결과만 보여 줌) | DB 라 되돌리기·이력 남기기가 쉬움 |
| 사람이 시트에서 직접 고치기 | **계속 됨**(지금 습관 그대로) | **안 됨**(앱에서만) — 이게 가장 큰 생활 변화 |
| 위험 | 분당 한도·동시 수정·중복 번호(§2-E) | **끊는 순간 멈추는 기능이 많음**(아래) |
| 사용자가 말한 "끊을거야" | 못 이룸(미룸) | 이룸 |

### 6-2. (나) 를 지금 하면 **그 자리에서 멈추는 것** — `DATA_SOURCE !== 'sheets'` 면 꺼지는 코드

스위치 `lib/dataSource.ts DATA_SOURCE`(환경값 `INVENTORY_DATA_SOURCE=supabase`)는 **옛날에 만든 되돌리기 스위치**라, 2026-11 이후 만든 기능은 거의 **시트 전용**입니다. 값만 바꾸면 **조용히** 이렇게 됩니다:

| 멈추는 것 | 코드 |
|---|---|
| **사양 바꾸기**(자산 상세·수정 창·확인서 ⇄) | `app/actions.ts:297`·`:331` → `'사양 바꾸기는 구글시트 모드에서만 돼요.'` |
| **기기 예약 걸기·풀기**(IT 화면) | `app/inventoryReserveActions.ts:54`·`:93` |
| **영업웹 예약 창구** `POST /api/export/it-stock/reserve` | `app/api/export/it-stock/reserve/route.ts:57` → 503 |
| **영업웹 재고 창구** `it-stock/1` | `lib/stockExport/serve.ts`(시트 모드만) |
| **영업웹 기기 상세 창구** `it-device/1` | `lib/stockExport/deviceServe.ts:44` |
| **오버홀 → IT재고 사양·위치 반영** | `lib/overhaulSpec/source.ts:129` |
| **입고 새 줄 자동 계산 칸 채우기** | `app/receiving/actions.ts:588` |
| **엑셀 일괄 업로드** | `app/actions.ts:193`(지금은 반대로 시트 모드에서 꺼져 있음) |
| 그 밖 | 실재고 조사(`app/stocktake/actions.ts:215`)·입고 통계(`statsActions.ts:108`) 갈래 |

그리고 **시트 수식이 계산해 주던 값**을 앱이 대신 계산해야 합니다:

| 시트 수식 칸 | 앱에 사본이 있나 |
|---|---|
| A 구분 | ✅ `lib/inventory/gubunRule.ts`(이미 수식 사본, 1169/1169 일치 확인됨) |
| C VGA | ✅ `gubunRule.ts vgaCellFromLabel` |
| G 품목 | ✅ 탭 = 품목이라 그대로 |
| K 업체명 · L 종료일 | ⚠ 지금은 시트 IMPORTRANGE — **그 '임대리스트' 탭이 12-03쯤부터 멈춰 있어 이미 낡았음**(CLAUDE.md). works 실시간 읽기(`fetchWorksAssetsForGap`)로 대신해야 함 |
| 화면크기(노트북·모니터) | ⚠ 품목항목 탭 수식 — 앱에 사본 없음 |
| 모니터 B 사양 `=I2 & " " & A2` | ⚠ 사본 없음. **모니터 부가기능(커브드·높이조절…)이 여기서 나옴** — 끊으면 그 분류가 사라짐 |
| O~Y 오버홀 펼침 | ✅ **이미 앱 DB 가 원본**(`it_overhaul_specs`, 시트는 거울). 끊는 순서가 `docs/tasks/2026-12-10-spec-paste-overhaul.md §12` 에 적혀 있음 |

### 6-3. (나) 로 간다면 추천 순서 (큰 덩어리만 — 이번 설계 범위 밖)

1. **읽기부터 둘로** — `it_assets` 를 시트의 **거울**로 채우는 동기화를 먼저 만들고(앱은 계속 시트를 원본으로 봄), 두 값이 며칠 같은지 비교.
2. **시트 수식이 하던 계산을 앱 함수로** — 화면크기·모니터 사양·업체명/종료일(works 실시간). 끊기 전에 값이 같은지 줄마다 비교(읽기 전용 스크립트, `verify-gubun.cjs` 방식).
3. **쓰기 길 7개를 앱 DB 로** — `app/actions.ts` · `app/receiving/actions.ts` · `app/stocktake/actions.ts` · `app/shipment-prep/reportActions.ts` · `lib/withdrawal/stock.ts` · `lib/overhaulSpec/apply.ts` · `lib/stockReserve/apply.ts`. **하나씩, integration-rules 를 매번.**
4. **읽기 28개 파일을 앱 DB 로** — 화면마다 숫자가 같은지 확인하며.
5. **영업웹 창구 3개**(it-stock/1·it-device/1·reserve) — 응답 모양은 그대로, 안쪽만 교체. 영업웹에 **미리 알림**.
6. **마지막에 시트를 읽기 전용으로** — 사람이 시트에서 고치지 못하게(공유 설정). 한동안 거울은 계속 써서 비상 복구용으로 둠.

→ **이번 설계는 (가) 로 적습니다.** Q1 에서 ⓑ 를 고르시면 A·C·D·E·F 는 그대로 하고 **B 만 (나) 의 1~2단계로 바꿔** 다시 설계하겠습니다.

---

## 7. 작업 분해 (서로 겹치지 않게 · 단계별로 따로 배포)

순서는 **안전하고 바로 쓸모 있는 것부터**. E 는 B 의 전제라 **B 보다 먼저**입니다.

### 1단계 — D(대문자) + C(빗금 붙여넣기)

| 누가 | 할 일 | 건드릴 파일 |
|---|---|---|
| **developer** | `lib/inventory/specLabel.ts` 에 **순수 함수 세 개 추가**(기존 함수는 **한 글자도 안 고침**): `upperSpecInput(text)`(ASCII `a-z`→`A-Z` 만) · `upperSpecLabel(label)`(빗금 유지) · `parseSpecPaste(text)`(전각 빗금`／`·공백 정리 → `upperSpecInput` → `split('/')` → **딱 6조각 아니면 error** → 조각마다 `normalizeSlot`). **4·7조각을 "글자 통째"로 흘려보내지 말 것**(지금 `checkSpecLabel` 이 null 을 주는 구멍 — §2-D) | `lib/inventory/specLabel.ts` |
| **ui-designer** | `SpecSlotsEditor` 여섯 칸 **위**에 `📋 빗금으로 한 번에` 줄(입력칸 + [넣기] + 오류 한 줄). CSS 는 `.spec-paste*` 접두로 `app/globals.css` `.spec-*` 구역(4546~4580), 핸드폰은 **핸드폰 블록(3100~) 안**. 글자 16px | `components/inventory/SpecSlotsEditor.tsx` · `app/globals.css` |
| **developer** | 화면에서 부르기: `SpecSlotsEditor` 의 `setSlot`(`:152`)에 `upperSpecInput`, [넣기] 는 `parseSpecPaste` → `setRaw` 만(저장 안 함) · `BulkEditModal` 사양 `set('specLabel',…)`(`:192`)에 `upperSpecLabel` | `components/inventory/SpecSlotsEditor.tsx` · `components/receiving/BulkEditModal.tsx` |
| **developer** | 서버 2차: `app/receiving/actions.ts specLabelFor`(`:45`)가 `checkSpecLabel` **앞에** `upperSpecLabel`(입고 대장은 before 개념이 없어 안전) | `app/receiving/actions.ts` |
| **qa-checker** | ① `normalizeSlot`·`checkSpecLabel`·`planSpecEdit`·`replaceSlots` **본문 diff 0** ② Node 로 `i5/12/16/256/x/내장`→`I5/12/16/256/X/내장` ③ **before 가 소문자인 줄에서 다른 칸만 고치면 CPU 칸은 안 써지는지** ④ 오버홀 `specLabelOf`·`applySlotEdits` 결과 글자 변화 0 ⑤ 네 화면에서 저장되는지 ⑥ tsc·build ⑦ 390/1280/1920 | — |
| **integration-rules** | **필요(가벼움)** — 시트에 들어가는 **값**이 달라짐(길은 그대로). 확인: 쓰기 호출 수 변화 0 · 기존 줄 되쓰기 0 · `assertWritable` 금지 칸 변화 0 | — |

### 2단계 — F(전체 선택) + A(입고 여러 줄 다듬기) · 시트 쓰기 코드 변경 0

| 누가 | 할 일 | 건드릴 파일 |
|---|---|---|
| **ui-designer** | ① 두 화면 막대에 **[☑ 전체 선택 (n건)]**(핸드폰에서도 보이게) + `flex-wrap` → `.bulkbar*` 로 globals.css ② `/receiving` 단추 이름 `입고완료 처리` → **`📷 사진으로 입고완료`** ③ 입고완료 창 📷 단추를 위치 고르기 바로 아래로 ④ 결과 상자 `.bulkresult*` | `components/InventoryPage.tsx` · `components/receiving/ReceivingPage.tsx`(마크업만) · `components/receiving/ReceivingCompleteModal.tsx`(자리만) · `app/globals.css` |
| **developer** | ① `handleBulkComplete`(`ReceivingPage.tsx:441`)에 **상한 20줄** + 빠진 건수 안내 ② 결과를 토스트 말고 **state** 로 → 결과 상자 ③ **성공한 줄만** 체크 해제 ④ [🔁 못 한 줄만 다시] = 실패 id 로 `completeTargets` 다시(새 액션 없음) ⑤ 상한 숫자는 `lib/receiving.ts COMPLETE_BATCH_MAX = 20` **한 곳** | `components/receiving/ReceivingPage.tsx` · `lib/receiving.ts` |
| **qa-checker** | 20·21줄 · 입고완료 섞어 고르기 · 사진 5장 중 1장 실패 · **핸드폰 390 에서 [전체 선택]이 보이는지** · 막대 넘침 0 · build | — |
| **integration-rules** | 불필요(시트 호출을 **줄이는** 쪽, 길 변경 0). `completeReceivingCore`·`fillReceivedFormulas` 본문은 손대지 말 것 | — |

### 3단계 — E(중복 자산번호) · **B 보다 먼저**

| 누가 | 할 일 | 건드릴 파일 |
|---|---|---|
| **developer** | 새 순수 파일 `lib/inventory/duplicateAssets.ts` — `findDuplicateAssetIds(items, failedCategories)`(§4-E-②). **import 없는 순수**(Node 로 바로 시험) | `lib/inventory/duplicateAssets.ts`(새) |
| **ui-designer** | `/` 맨 위 빨간 띠 + [보기] + [📋 목록 복사], 줄 `🔁 겹침` 배지(핸드폰 `data-m="badge"`). CSS `.dup-*` | `components/InventoryPage.tsx` · `components/InventoryTable.tsx` · `app/globals.css` |
| **developer** | E-① 막기: `createAsset`(`app/actions.ts:87`)가 `createAssetInSheet` **전에** `findAssetsInSheets([번호])` 1회 — 이미 있음/못 읽은 탭이면 **거절**. 문구는 실재고 조사(`app/stocktake/actions.ts:257 alreadyInInventoryMessage`)와 **같은 글자** | `app/actions.ts` |
| **developer** | E-① 입고완료: `findExistingAsset`(`app/receiving/actions.ts:419`)을 `findAssetsInSheets` 쪽으로 — **못 읽은 탭이 있으면 새 줄을 안 만들고 그 줄만 실패**. 이미 있으면 지금처럼 귀환자산 | `app/receiving/actions.ts` |
| **qa-checker** | 같은 번호를 두 탭에 둔 가짜 목록으로 `findDuplicateAssetIds` 시험 · `failedCategories` 가 있으면 "없음"이라 안 쓰는지 · `＋ 재고입력`이 다른 탭 중복을 막는지 · **시트 읽기 횟수가 늘지 않았는지**(`/` 는 추가 읽기 0, `＋ 재고입력`만 +1) · build | — |
| **integration-rules** | **필요** — 새 줄 만들기 길이 바뀜. 확인: ① 못 읽은 탭을 "없음"으로 보지 않음 ② 거절일 때 시트 쓰기 0 ③ `createAssetInSheet` 본문 변경 0 ④ 로그에 자산번호만(값 없음) | — |
| **사용자에게 보고** | 겹치는 번호가 몇 개인지 **처음 화면에서 본 숫자**를 알려 드릴 것(자동으로 안 고침) | — |

### 4단계 — B(일괄수정 → IT재고 시트) · **가장 조심 · integration-rules 전후 필수**

| 누가 | 할 일 | 건드릴 파일 |
|---|---|---|
| **db-schema** | **SQL 없음** 확인만. `it_receiving` select 목록(`id,seq,status,category,asset_id,brand,model,spec_label`)만 정해 줌 | —(검토만) |
| **developer** | 순수 새 파일 `lib/inventory/bulkAssetPatch.ts` — `pickBulkTargets(assets, patch, dupIds, failedCategories)` → `{ targets, skipped:[{assetId, reason}] }`, `applyPatchToAsset(asset, patch)` → 바꿀 칸만 덮은 사본. **import 없는 순수.** **품목은 절대 넣지 않음** | `lib/inventory/bulkAssetPatch.ts`(새) |
| **developer** | `lib/inventory/history.ts` 에 **`addNewTag(history)`** 추가(slice 만, §4-B `새기기` 규칙). `stripNewTag`·`NEW_DEVICE_TAG`·`deriveIsNew` 는 **안 고침** | `lib/inventory/history.ts` |
| **developer** | 새 서버 액션 `bulkUpdateAssets(items, patch)` — §4-B-서버 그대로, 상한 `BULK_ASSET_MAX`(Q3), `revalidatePath('/')` **한 번** | `app/inventoryBulkActions.ts`(새 — `inventoryReserveActions.ts` 와 같은 모양) |
| **developer** | 새 서버 액션 `bulkUpdateReceiving(ids, patch, { applyToStock })` — 같은 순서. `updateReceiving` 은 **그대로 남김** | `app/receiving/actions.ts` |
| **ui-designer** | `/` 새 창 `InventoryBulkEditModal`(§4-B-ⓑ 표) + `BulkEditModal` 맨 아래 체크 한 줄 + 결과 상자(2단계 CSS 재사용) | `components/inventory/InventoryBulkEditModal.tsx`(새) · `components/receiving/BulkEditModal.tsx` · `app/globals.css` |
| **developer** | `handleBulkEditSave`(`ReceivingPage.tsx:470`)를 새 액션 **한 번** 호출로(revalidate 20번 → 1번) · `/` 막대에 [✎ 일괄 수정] 연결 | `components/receiving/ReceivingPage.tsx` · `components/InventoryPage.tsx` |
| **integration-rules** | **구현 전** 기준 확인 · **구현 후** 검사: ① `updateAssetInSheet` 본문 변경 0 ② `before` 를 **반드시** 넘김 ③ 쓰는 칸이 `spec·location·remark·brand·model` 뿐(품목·화면크기·예약 없음) ④ 못 읽은 탭을 "없음"으로 안 봄 ⑤ **중복 번호는 건너뜀** ⑥ **새 줄을 만들지 않음**(`createAssetInSheet` 호출 0) ⑦ throw 를 '성공'으로 적지 않음 ⑧ 상한 ⑨ 429 면 남은 줄 멈춤 ⑩ 읽기~쓰기 사이 Supabase 호출 없음 ⑪ `addNewTag`·`stripNewTag` 가 slice 만 쓰는지, `/*` 악성 표시를 안 지우는지 ⑫ 로그에 값(모델·사양·비고) 없음 | — |
| **qa-checker** | 자산번호 없는 줄·중복 줄·모니터에 사양 적용·`새기기` 가 이미 있는 줄 — 전부 **skipped 로만** · 실패 줄만 🔁 · tsc·build · 1920/1280/390 | — |
| **deploy-check** | 커밋 직전·직후 | — |
| **사용자와 같이** | 켠 직후 **1대로 먼저 시험**(모델명 한 글자 → 시트 확인 → 되돌리기) | — |

### 5단계(따로 날 잡아서) — G 시트 끊기

§6-3 순서. **이번 설계에 포함하지 않음** — Q1 답을 받고 따로 설계안을 씁니다.

---

## 8. 구현 전에 해 두면 좋은 읽기 전용 점검 (사용자 허락 뒤)

- IT재고 5탭에서 **① 겹치는 자산번호가 몇 개인지 ② 사양(B)칸 첫 조각이 소문자인 줄이 몇 줄인지** — 서비스계정 **읽기 전용** scope 로 세기만(값 출력 금지, 저장소 밖 일회 스크립트, `verify-gubun.cjs` 방식).
- 숫자가 크면 사용자에게 먼저 보여 드리고, 고치는 방법(수작업/별도 승인)을 따로 정할 것. **이 설계에서는 안 고칩니다.**

---

## 9. 위험 · 알고 가는 것

| 위험 | 어떻게 막나 |
|---|---|
| **중복 자산번호가 일괄수정을 엉뚱한 줄에 씀** — `selectionKey = 품목-자산번호`(`InventoryPage.tsx:235`)라 같은 탭 중복이면 한 줄 체크에 둘 다 담김 | **E 를 B 보다 먼저.** B 는 중복 번호를 **건너뜀**(§4-B-서버 3) |
| **구글시트 분당 60회 한도** — 여러 대 × 대당 호출. 특히 `getAssetFromSheets` 는 번호 하나에 **최대 11회** | A: 20줄 상한. B: `findAssetsInSheets` **batchGet 1회** + 대마다 읽기1·쓰기1, 상한 10~20. 넘기면 `12대 넘으면 3초 쉼` 추가 |
| **중간 실패 — 시트는 되돌릴 수 없음** | 줄 단위로 끝까지, 결과를 줄별로 + [🔁 못 한 것만]. **자동 재시도 없음** |
| **입고 대장은 바뀌고 시트는 안 바뀜** | 일부러 — 결과 상자에 **닫히지 않는 주황**. CLAUDE.md 「최선노력 반영도 실패는 삼키지 말고 경고로」 |
| **`revalidatePath` 로 page 가 시트를 또 읽음** | `/receiving` page 는 **시트를 안 읽음**(`app/receiving/page.tsx:22~25`) — **다시 넣지 말 것**. `/` 는 원래 읽으므로 B-ⓑ 는 revalidate **한 번**만 |
| **위치·품목을 일괄로 바꾸면 위험** — 품목은 탭 이동(줄을 지웠다 만듦), 위치는 재고 상태(상품화완료/임대중)가 통째로 바뀜 | **품목은 뺌.** 위치는 Q2 로 확인 — 넣더라도 `임대중`·`수리`·`판매`·`폐기` 같은 글자는 **거절**(반출 `stockRules.checkStockLocation` 과 같은 발상) |
| **`새기기` 를 글자로 조립하다 악성 표시가 사라짐** | `addNewTag`·`stripNewTag` 는 **slice 만**(정규식 치환 금지), 다음 토막이 `*` 면 안 건드림. `deriveIsNew` 로 되읽어 확인 |
| **대문자 바꾸기의 번짐** — `normalizeSlot` 을 고치면 오버홀(`summary.ts specLabelOf`·`applySlotEdits`)·확인서(`stockLabelPatchFromSpec`)·시트 되읽기(`planSpecEdit` 의 `label !== a`)까지 | **`normalizeSlot` 은 안 고침.** 새 함수를 **입력 지점에서만**. 서버 `updateAssetSpec`(`app/actions.ts:323`)의 `after` 도 **안 고침**(before 와 비교가 틀어져 안 건드린 칸이 써질 수 있음) |
| **구분 글자가 섞여 보임** — 오버홀이 자동으로 적는 그래픽 `Arc`(`summary.ts:272`)는 그대로, 사람이 치면 `ARC` | 그래픽은 구분 계산에 **숫자만** 쓰여 숫자·집계엔 영향 없음. Q5 로 확인 |
| **영업웹 창구 `it-stock/1` 의 `bucket` 글자**가 바뀜(`i5고사데` 가 줄고 `I5고사데` 로) | `schema` 는 `it-stock/1` 그대로(칸 변화 0). 영업웹이 bucket 글자로 묶고 있으면 **알릴 것** |
| **이미 시트에 든 소문자·중복** | **일괄로 안 바꿈**(시트 대량 쓰기 금지). 읽기 전용으로 세어 보기만(§8) |
| **(나) 시트 끊기를 스위치 하나로 하면** 사양 바꾸기·예약·영업웹 창구 세 개·오버홀 반영이 **조용히 멈춤** | §6-2 표. 반드시 순서대로(§6-3), 단계마다 integration-rules |
| 사진 한 장에 스티커 여러 장 / `PhotoBatchImportModal` OCR 실패 사진이 조용히 사라짐 | 알려진 구멍 — 이번에 안 고침 |
| `AssetModal` 의 `☑ 새기기` 가 시트에 안 들어감 | 이번에 안 고침(B-ⓑ `새기기 붙이기` 칩이 대신). 사용자에게 알릴 것 |

---

## 10. 바꾸지 말아야 할 것 (손대면 다른 기능이 깨짐)

1. **`/receiving` page 에 구글시트 읽기를 다시 넣지 말 것** — `app/receiving/page.tsx:22~25`. 위치 목록·구분은 `app/receiving/inventoryActions.ts loadReceivingInventory` 로 화면이 열 때 1번.
2. **`blankFillFields` / `missingRequiredFields` 의 필수값**(품목·브랜드·모델명 + 자산번호·위치) — `lib/receiving.ts:177·203`. **브랜드를 필수에서 빼지 말 것**(IT재고 제조사 칸이 빔). 둘은 같은 기준이라 한쪽만 고치면 안 됨.
3. **`새기기 / 구매입고` 비고 순서** — `app/receiving/actions.ts:520`. `deriveIsNew`(`lib/inventory/status.ts:98`)가 **첫 토막이 정확히 `새기기`** 일 때만 참 → **순서를 뒤집지 말 것**. 자산 이력 메모 `buildPurchaseMemo`(`구매입고 / 발주처 … / 매입가 …`)와는 **다른 글자** — 섞지 말 것.
4. **`stripNewTag`·`NEW_DEVICE_TAG`**(`lib/inventory/history.ts`) — `addNewTag` 는 **같은 파일에** 같은 방식(slice)으로. 글자 사본을 다른 파일에 만들지 말 것.
5. **`updateAssetInSheet` · `createAssetInSheet` · `assertWritable` · `sheetCellPlan.ts` 본문** — 새 기능은 **부르기만**.
6. **`normalizeSlot` · `checkSpecLabel` · `planSpecEdit` · `replaceSlots` · `splitSpecLabel` 본문** — 대문자는 **새 함수**로. 이 다섯은 오버홀·확인서·시트 되읽기·PC 세대가 같이 씀.
7. **`lib/inventory/gubunRule.ts`** — 시트 A칸 수식 사본. 대소문자를 여기서 "너그럽게" 고치지 말 것(시트와 값이 달라짐).
8. **`lib/salesConfirms/specLine.ts`**(확인서 표 사양) — 자릿수·단위가 다름. 안 건드림.
9. **`completeReceivingCore` · `completeReceivingWithDetails` · `fillReceivedFormulas` 본문** — A 는 화면(상한·결과·되돌림)만.
10. **`toggleSelectAll` 의 범위** — **거른 결과 전부**(앞 120줄이 아님). F 는 이 함수를 **그대로 재사용**.
11. **`PhotoBatchImportModal`(＋ 사진으로 일괄 등록)** · **`updateReceiving`**(한 줄 수정이 계속 씀) — 남겨 둘 것.
12. **`DATA_SOURCE` 를 `supabase` 로 바꾸는 커밋** — §6-2 를 읽고 사용자 승인 뒤에만.

---

## 11. 하지 않을 것 (범위 밖)

- **이미 있는 중복 자산번호를 자동으로 고치거나 지우기** — **보여 주기만**.
- 이미 시트에 든 소문자 사양 **일괄 교체**(시트 대량 쓰기).
- 일괄수정으로 **품목(탭 옮기기)·예약·화면크기** 바꾸기.
- 일괄수정의 **상태 '입고완료'** 를 실제 입고완료로 바꾸기(Q7 — 추천은 "막고 안내").
- 사진 **한 장에 기기 여러 대** 읽기 · `PhotoBatchImportModal` 의 OCR 실패 사진 문제.
- 확인서 표 '사양' 칸(`specLine.ts`) 규칙 손대기.
- `AssetModal` 의 `☑ 새기기` 체크박스 고치기(따로 보고).
- **구글시트 끊기(G) 자체** — 이번엔 밑그림·순서만(§6). Q1 답 뒤 따로 설계.
- 새 SQL(표·칸) — A~F 는 필요 없음.
