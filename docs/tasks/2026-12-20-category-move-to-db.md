# ③단계 W-F2 — 품목 바꾸기를 앱 DB 로 (2026-12-20)

2026-12-20 기획실(도면우) 설계안 — **조사·설계만. 코드 변경 0.**

> 앞 설계 `docs/tasks/2026-12-19-inventory-write-to-db.md` 의 **§4 W-F 중 "품목 바꾸기" 한 줄만** 지금 코드 기준으로 다시 씁니다.
> 그 문서의 결정 표 W1~W20 · §3(두 방향 공존) · §9(바꾸지 말 것) · §10(겹치는 파일)은 **그대로 살아 있습니다.**
> 그 문서 §4 의 **"`category` 한 칸만 update" 안은 폐기**(아래 M2 — 검사실 사전 검사).

**지금 이것은 기능 회귀를 푸는 일입니다.** 2026-12-20 에 다섯 품목이 전부 앱 DB 로 켜지면서
`lib/inventory/rowUpdate.ts` 의 `MOVE_PAUSED_TEXT` 가 품목 바꾸기를 통째로 막고 있습니다
(`lib/releases.ts` 에 "다음에 풀어 드릴게요"로 사용자에게 약속해 둔 상태).

---

## 0. 결정 표 — 본문보다 **이 표가 우선**

| # | 결정 | 까닭 |
|---|---|---|
| **M1** | **SQL 0 · 새 표 0 · 새 칸 0 · 새 환경값 0.** SQL 순서표는 68 그대로. | 67번이 이미 `app_fields`·`sheet_row` null·`app_deleted_at` 을 깔아 뒀습니다. 쓸 재료가 다 있습니다 |
| **M2** | **「같은 줄의 `category` 한 칸만 바꾸기」는 안 됩니다**(앞 설계 §4 폐기). 차례는 **① 새 품목에 새 줄 insert → ② 옛 줄에 묘비(`app_deleted_at`)**. | 두 가지가 동시에 깨집니다. ⓐ 열쇠가 `unique (category, sheet_row)` 라 **옮긴 품목의 같은 줄 번호와 부딪칩니다**(모니터 100행 → 노트북 100행: 노트북에도 100행이 있음 → 23505) ⓑ 옛 탭 **시트 줄이 그대로 남아** 다음 담기가 그 자리를 "새 줄"로 보고 **유령 기기**를 만듭니다 |
| **M3** | **갈래를 가르는 곳은 `lib/inventory/rowUpdate.ts updateInventoryAsset` 한 곳**(지금 `MOVE_PAUSED_TEXT` 를 던지는 그 자리). 실제 일은 **새 파일 `lib/inventory/moveCategory.ts`**(server-only). | 화면·서버 액션은 스위치를 안 봅니다(읽기 R1·쓰기 W-E2 와 같은 규칙). `rowUpdate.ts` 는 이미 500줄이라 더 키우지 않습니다 |
| **M4** | **새 스위치 scope `'move'` 를 하나 더 둡니다.** `inventoryMoveToDb(옛 품목, 새 품목)` = `inventoryWritesToDb('move')` **그리고** `inventoryRowUpdateToDb(옛)` **그리고** `inventoryCreateToDb(새)`. | 품목 바꾸기만 따로 끌 수 있어야 합니다. 끄면 **지금처럼 막힘**(= 지금 화면과 글자까지 같음)이라 되돌리기가 공짜입니다. `'row-update'`·`'create'` 를 끄면 수정·등록까지 같이 멈춰 버립니다 |
| **M5** | **먼저 꺼진 채로 배포**하고, 사용자 "켜" + integration-rules 뒤에 한 줄로 켭니다. | 집 규칙(W20) 그대로. 꺼져 있으면 **지금과 동작이 한 글자도 안 바뀝니다** |
| **M6** | **`createGuard`(새 기기 등록 중복 막이)를 품목 바꾸기에 붙이지 않습니다.** 대신 `insertAppStockAsset` 에 **`ignoreIds` 선택 칸**을 더해 "옮기려는 그 줄"을 중복에서 뺍니다. | 품목 바꾸기는 **자기 자신이 이미 있는 번호**입니다. 붙이면 늘 거절되고, 빼기만 하면 `insertAppStockAsset` 의 **넣은 뒤 다시 세기**가 자기 줄을 보고 스스로 되돌립니다(= 영원히 실패). W-F0 가 이 함정을 미리 주석으로 적어 뒀습니다 |
| **M7** | **중간에 끊기면 "없어짐"이 아니라 "두 줄"이 되게** — insert 가 먼저, 묘비가 나중. ②가 실패하면 **방금 만든 새 줄에 묘비를 찍어 되돌립니다**(자동). 되돌리기까지 실패하면 `partial` 로 사람에게 알립니다. | 기기가 통째로 사라지는 것이 가장 나쁩니다(지금 시트 길도 "새 줄 먼저, 지우기 나중"인 까닭) |
| **M8** | **②(묘비)는 `updated_at` 조건부** — 처음 읽은 그 값일 때만. 어긋나면 ①을 되돌리고 `conflict`. | 읽기~쓰기 사이에 예약·위치가 바뀌면 **옮겨 담은 값이 옛 값**입니다. `updated_at` 한 줄이 **29칸 전부**를 한꺼번에 지켜 줍니다 |
| **M9** | **자산 이력은 한 줄만** — 지금 시트 길과 **같은 글자·같은 값**(`품목 변경(다른 시트로 이동)`). 묘비에는 이력을 **안 남깁니다**. | 묘비에 `앱에서 삭제됨`(to `삭제됨`)을 남기면 `lib/assetOutbound.ts` 가 그 줄을 **"임대중에서 돌아옴"** 으로 읽어 같은 날 나감 한 대를 깎습니다 |
| **M10** | 이력의 `fromLocation`·`toLocation` 은 **null 이 아니라 지금 시트 길 그대로**(from = 옛 위치, to = 새 위치). | `assetOutbound` 는 `toLocation === '임대중' && fromLocation !== '임대중'` 일 때만 셉니다. 품목만 바꾸면 from = to 라 **안 셉니다.** null 로 바꾸면 "품목을 바꾸면서 임대중으로 내보낸" 진짜 출고가 빠집니다 |
| **M11** | **값은 버리지 않고 옮깁니다** — 옛 줄의 값 칸 **29개를 바탕으로** 깔고, 화면이 보낸 일곱 칸(위치·비고·모델·제조사·시리얼·사양·화면크기)을 덮고, 계산 칸 넷(구분·화면크기·모니터 사양·sub_item)을 **새 품목 기준으로 다시 계산**합니다. | 지금 시트 길은 **구입처·매입가·담당자·예약·오버홀 펼침을 조용히 잃습니다**(새 탭에 여섯 칸만 append). 앱 DB 에는 그 값이 있는데 일부러 버릴 까닭이 없습니다 → **Q1** |
| **M12** | **옛 시트 줄은 그대로 둡니다**(줄 지우기와 **같은 방침**). | 시트 줄을 지우면 그 탭 **아래 줄 번호가 전부 밀려** 앱이 고쳐 둔 값이 남의 기기에 붙습니다(★1). 그래서 기기는 **옛 탭 시트에 영영 남아 보입니다** — 앱 목록이 맞는 값입니다 |
| **M13** | **옮긴 기기는 "앱이 만든 줄"(`sheet_row` 비움·`source='app'`)이 됩니다** — 🔴 외길. 되돌려도 그 기기는 시트에 없습니다. | 새 품목 탭에 그 기기의 시트 줄이 없으니 다른 길이 없습니다(어느 안을 골라도 같음) |
| **M14** | **M13 의 곁가지를 같이 풉니다** — 지금은 앱이 만든 줄에서 `🔢 자산번호 바꾸기`가 `app_made` 로 **막힙니다**. 품목을 잘못 등록한 기기는 번호도 잘못 적힌 경우가 많아 같이 막히면 손쓸 길이 없어집니다 → 기록 표 `it_asset_id_changes.row_number`(not null·2~1000000)에 **앱 줄 id 해시로 만든 가짜 줄 번호 900000~999999** 를 넣어 **SQL 없이** 풉니다(W-F1 사전 검사가 적어 둔 방법). | 빼면 "고칠 수 없는 기기"가 생깁니다. 넣는 비용은 15줄 남짓 |
| **M15** | **구멍 하나를 같이 막습니다**(지금도 있는 위험) — 앱 DB 에 아직 안 담긴 줄은 `updateInventoryAsset` 이 시트 길로 넘기는데, 그때 품목이 바뀌어 있으면 **`moveRowToCategory` 가 시트 줄을 진짜로 지웁니다**(줄 밀림). `updateAssetInSheet` 에 **`opts.allowMove`** 선택 칸을 더해, 한 품목이라도 앱 DB 로 켜져 있으면(`inventoryRowUpdateToDbAny()`) **시트 길의 품목 바꾸기를 아예 거절**합니다. | 지금 열려 있는 유일한 "시트 줄 지우기" 통로입니다. `sheets.ts` diff 는 **4~6줄**(쓰기 규칙 변경 0) |
| **M16** | **섞인 상태(한쪽만 DB)에서는 품목 바꾸기를 막습니다** — 지금과 같은 안내 글(새로 등록한 뒤 원래 줄을 지우기). | 옛쪽이 시트면 시트 줄을 지워야 하고(★1 금지), 새쪽이 시트면 시트에 append 해 놓고 앱 DB 묘비를 찍는 **두 집 살림**이 됩니다. 다섯 품목이 전부 켜진 지금은 **한 번도 안 걸립니다** |
| **M17** | **integration-rules 전·후 2회 필수**(켜는 커밋). 꺼진 채 배포하는 커밋은 1회(사전). | 켜면 `moveRowToCategory`(시트 append + 시트 줄 지우기)가 **죽은 길**이 됩니다 = "시트 쓰기가 사라지는 조각"(W20) |
| **M18** | **`app/actions.ts` diff 0 · `components/InventoryPage.tsx` diff 0** 을 목표로. DB 길도 `moved: true` 와 `SheetWriteRefused('partial')` 을 **같은 모양**으로 돌려줍니다. | 그 둘이 이미 `moved`·`partial` 을 제대로 다루고 있습니다(색인 비우기·`revalidatePath`) |
| **M19** | 쓰기 전 **동시 수정 검사는 기존 순수 함수 `sheetCellPlan.findMoveConflict` 그대로** — 사본 금지. | 시트 길과 **같은 규칙**이라야 사람이 겪는 거절이 같습니다 |
| **M20** | 로그는 `[inventory-write]` + code·품목·ms 만. **자산번호·모델·업체명·비고 값 금지**, Supabase 오류는 **code 만**(`details` 에 줄 값이 통째로 들어옴). | 집 규칙 |

---

## 1. 한 줄 목표 · 쓰는 사람

- **목표**: 2026-12-20 부터 막혀 있는 **품목 바꾸기**(예: 모니터로 잘못 등록한 걸 노트북으로)를, 구글시트를 한 글자도 안 건드리고 **앱 DB 안에서** 되살린다.
- **쓰는 사람**: **PC** — IT팀원이 기기 수정 창(`components/AssetModal.tsx`)에서 `품목` 칸을 바꿔 저장할 때. 자주 쓰는 기능이 아니고(잘못 등록 바로잡기), 한 번에 한 대입니다.
  **핸드폰**: 지금은 수정 창이 핸드폰에서도 열려 품목 칸이 보입니다 → **Q2**(잠글지).
- **이 조각만 해도 생기는 쓸모**: 사용자에게 한 약속(`lib/releases.ts` "다음에 풀어 드릴게요")을 지키고, **구글시트에 남은 마지막 쓰기 길 하나가 사라집니다** → ④(시트 끄기)가 스위치 두 줄이 됩니다.

---

## 2. 지금 품목 바꾸기가 하는 일 전부

### 2-1. 누가 부르나

| | 길 |
|---|---|
| 화면 | `components/InventoryPage.tsx handleSave`(수정 창 `AssetModal` 의 `품목` 셀렉트를 바꿔 [저장]) — **이 길 하나뿐**입니다 |
| 서버 액션 | `app/actions.ts updateAsset(originalAssetId, asset, before)` |
| 입구 | `lib/inventory/rowUpdate.ts updateInventoryAsset` → (지금) **`MOVE_PAUSED_TEXT` 던짐** / (스위치 꺼짐이면) `lib/inventory/sheets.ts updateAssetInSheet` → `moveRowToCategory` |

`app/receiving/actions.ts`·`app/stocktake/actions.ts` 도 `updateAsset` 을 부르지만 **위치만** 바꾸므로 품목이 바뀌는 일이 없습니다.

### 2-2. 시트 길 `moveRowToCategory`(`lib/inventory/sheets.ts:1105`)가 하는 일

1. `carrySpec` 판정 — 옛·새 품목이 **둘 다 노트북·데스크탑일 때만** 사양(B)을 가져감(모니터 `삼성 24인치` 가 노트북 B칸으로 가지 않게).
2. `readVerifiedRow(옛 품목, 자산번호, 줄 번호)` — 그 줄을 다시 읽어 **자산번호 확인**.
3. `before` 가 있으면 `findMoveConflict` — 옮길 칸 중 **지금 시트 값이 `before` 도 새 값도 아닌 칸**이 있으면 거절(`conflict`).
4. `createAssetInSheet(새 품목 줄, { fromLocation: 옛 위치, fromStatus: 옛 상태 })` — **새 탭에 먼저** append.
   → 그 안에서 **자산 이력 한 줄**을 남김: memo `품목 변경(다른 시트로 이동)`.
   → 새 줄 수식 붙이기(`fillNewRows`)는 실패해도 안 던지고 `warnings`.
5. `readVerifiedRow` 로 **옛 줄을 한 번 더 확인** → `deleteRowAt` 으로 **시트 줄을 진짜 지움**.
6. 돌려주는 값 `{ written: [], warnings: created.warnings, moved: true }`.

### 2-3. 실패하면

| 어디서 | 무엇이 남나 | 사람에게 |
|---|---|---|
| 1~3 | 아무것도 안 바뀜 | `conflict`(화면이 수정 창을 닫고 "다시 열어 주세요") |
| 4 | 아무것도 안 바뀜 | `SheetWriteRefused`·오류 글 |
| 5 | **새 탭에 줄이 생기고 옛 탭 줄도 남음 = 자산번호 두 줄** | `SheetWriteRefused('partial')` — "`<새 품목>` 탭에 새 줄은 만들었는데 원래 `<옛 품목>` 탭 줄은 못 지웠어요(…) — 자산번호 …가 두 탭에 있어요. 시트에서 원래 … 탭 줄을 확인해 지워 주세요." → `app/actions.ts` 가 `forgetAssetBriefs()` + `revalidatePath('/')` 하고 실패로 돌려줌 |

### 2-4. 지금 조용히 잃는 값(시트 길)

새 탭 줄은 `createAssetInSheet` 가 쓰는 **여섯 칸**(자산번호·모델명·제조사·시리얼·위치·비고 + PC 면 사양 B)뿐이고 나머지는 수식·빈칸입니다.
→ **구입처(D)·매입가(E)·담당자·용도구분(Z)·예약자/예약일·오버홀 펼침(O~Y)이 사라집니다.** 아무도 알려 주지 않습니다.

---

## 3. 새 차례 — 정확한 단계와 실패 모드

### 3-0. 왜 "한 칸만 update" 가 안 되나(M2 — 근거)

- 표의 유일 열쇠는 `unique (category, sheet_row)` 입니다. `category` 만 바꾸면 열쇠가 **(새 품목, 같은 줄 번호)** 가 되는데, 그 자리에는 **새 품목 탭의 진짜 다른 기기**가 거의 항상 있습니다(실측 노트북 449줄 · 모니터 1,624줄) → **23505**.
- 설령 안 부딪쳐도, 옛 탭 시트 줄(예: 모니터 1234행)은 그대로 있으므로 **다음 담기가 그 자리에 줄이 없다고 보고 새로 만듭니다** = 같은 자산번호의 **유령 모니터**.

### 3-1. 단계

> 모두 `lib/inventory/moveCategory.ts` 안. 바깥(구글시트·네이버·카톡·works) 호출 **0**.

| 단계 | 하는 일 | 실패하면 |
|---|---|---|
| **0-a** | `rowUpdate.updateInventoryAsset` 이 이미 읽어 둔 줄(`readRowUpdateRow`)을 그대로 넘겨받음 — `id`·`category`·`sheetRow`·`updatedAt`·`appFields`·값 칸(목록 묶음 + 오버홀 넷) | 이미 처리됨(`not_found`·`app_deleted`·`duplicate`·`no_table`) |
| **0-b** | **스위치**: `inventoryMoveToDb(옛, 새)` 가 아니면 → **M16** 안내 글로 거절(지금 `MOVE_PAUSED_TEXT` 와 같은 뜻, 글만 다듬음) | — |
| **0-c** | **나머지 값 칸 읽기** — `readStockAssetCarryValues(id)`(새 함수): 0-a 가 안 읽은 12칸(`vga`·`client_name`·`end_date`·`overhaul_date`·`vendor`·`purchase_price`·`usage_class`·`manager`·`os`·`motherboard`·`power`·`case_name`) + `updated_at`. **0-a 의 `updated_at` 과 다르면 거절**(`conflict`) | 읽기 실패 = 거절(아무것도 안 함). **Q1 이 "안 옮김"이면 이 단계 자체를 뺍니다** |
| **0-d** | **동시 수정 검사** — `findMoveConflict({ cols: colsOf(옛 품목), current: cellsOf(줄), desired: assetRoleValues(asset, carrySpec), before: assetRoleValues(before, carrySpec) })`. `before` 가 없으면 건너뜀(시트 길과 같음) | `conflict` — 아무것도 안 함 |
| **0-e** | **새 줄 값 만들기**(§6) + **사양 형식 검사** `checkSpecLabel`(PC 면) | `invalid` — 아무것도 안 함 |
| **①** | `insertAppStockAsset({ category: 새 품목, values: 새 줄 값, by: '품목 바꾸기', ignoreIds: [옛 줄 id] })` | `duplicate`·`failed`·`no_table` → **아무것도 안 바뀜**(그 함수가 스스로 되돌림) · `uncertain` → "만들었는지 모름" 안내(§3-3) |
| **②** | `markStockAssetAppDeleted({ id: 옛 줄 id, updatedAt: 0-a 의 값, by: '품목 바꾸기' })` | 아래 ③ |
| **③** | ②가 `written` 이 아니면 → **되돌리기**: `markStockAssetAppDeleted({ id: 새 줄 id, updatedAt: ①이 준 값, by: '품목 바꾸기 되돌림' })` | 되돌리기 성공 → `conflict`/`failed`(아무것도 안 바뀜) · 되돌리기 실패 → **`partial`** |
| **④** | **자산 이력 한 줄**(§4). 실패해도 안 던지고 `warnings` | — |
| **⑤** | `{ written: [], warnings, moved: true }` 로 돌려줌 → `app/actions.ts` 가 `forgetAssetBriefs()` + `revalidatePath('/')`(**diff 0**) | — |

### 3-2. 중복 자산번호가 안 생기게 — **자기 자신이 이미 있음** 함정

이 조각에서 가장 조심할 자리입니다. 지금 중복을 막는 장치가 **둘 다 품목 바꾸기를 잡아먹습니다.**

| 장치 | 무엇을 하나 | 품목 바꾸기에서는 |
|---|---|---|
| `createGuard.newAssetIdProblem`(`app/actions.ts createAsset` 첫 줄) | 앱 DB 에 **살아 있는** 같은 번호가 있으면 `이미 존재하는 자산번호예요.` | **애초에 안 지남** — 품목 바꾸기는 `createAsset` 이 아니라 `updateAsset` 길입니다. `moveCategory.ts` 에서도 **부르지 않습니다**(W-F0 주석에 "붙이면 안 됨"이라고 적혀 있음) |
| `insertAppStockAsset` 의 **넣은 뒤 다시 세기** | 넣고 나서 같은 번호의 살아 있는 줄을 다시 세어, **나 말고 또 있으면 내 줄에 묘비를 찍고** `duplicate` | **옛 줄이 아직 살아 있으므로 늘 걸립니다** → 그대로 쓰면 품목 바꾸기는 **100% 실패**합니다 |

**푸는 법(M6)** — `insertAppStockAsset` 에 선택 칸 하나:

```
insertAppStockAsset({ category, values, by, ignoreIds?: readonly string[] })
```

- 기본값 `[]` → **기존 두 호출자(`createRow.ts`)는 한 글자도 안 바뀜.**
- 품목 바꾸기만 `ignoreIds: [옛 줄 id]` 를 넘겨, 다시 세기에서 **그 id 한 줄만** 뺍니다.
- `ignoreIds` 를 빼고도 또 있으면 → 진짜 중복이므로 **스스로 되돌리고 거절**(있는 그대로 유지).
  실제로는 `readRowUpdateRow` 가 앞에서 이미 `duplicate` 로 막아 여기까지 안 옵니다 — **두 겹**.

**"묘비를 먼저 찍고 insert" 는 왜 안 쓰나**(겉보기엔 더 단순) — 묘비가 성공하고 insert 가 실패하면 **살아 있는 줄이 한 줄도 없어 기기가 통째로 사라집니다.** 지금 시트 길이 "새 줄 먼저"인 것과 같은 까닭입니다(M7).

### 3-3. 중간에 끊기면 무엇이 남나 — 전부 적음

| 끊긴 자리 | 앱 DB 에 남는 것 | 사람이 보는 것 | 어떻게 고치나 |
|---|---|---|---|
| 0-a~0-e | 아무것도 안 바뀜 | 거절 글(충돌·형식·스위치) | 다시 열고 다시 |
| ① 실패(`failed`·`duplicate`·`no_table`) | 아무것도 안 바뀜 | 거절 글 | 다시 |
| ① **응답 못 받음**(`uncertain`) | 새 줄이 **생겼을 수도 있음**(= 두 줄) | "앱에 만들었는지 확인이 안 됐어요 — 목록을 새로 고쳐 보고, 두 줄이면 재고 DB 옮기기 › 점검에서 정리해 주세요." | 목록 새로 고침 → 두 줄이면 하나 지우기(`🗑`) |
| ② 실패 + ③ 되돌리기 성공 | **아무것도 안 바뀜**(새 줄은 묘비) | `conflict` — "그 사이 IT재고가 바뀌어 아무것도 안 바꿨어요" | 다시 열고 다시 |
| ② 실패 + ③ 실패 | **같은 번호 두 줄**(옛 품목·새 품목에 하나씩) | **`partial`** — "새 품목에 줄은 만들었는데 원래 `<옛 품목>` 줄을 못 지웠어요 — 같은 자산번호가 두 줄이에요. 원래 `<옛 품목>` 줄을 지워 주세요." | 목록에서 옛 품목 줄 `🗑` 지우기 |
| ④(이력)만 실패 | 옮기기는 **끝남** | 주황 경고 한 줄 "자산 이력(품목 변경)에 못 남겼어요" | 그대로 둬도 됨 |

**두 줄이 되면 바로 눈에 띕니다** — IT 재고 리스트 맨 위 **빨간 띠 `자산번호가 겹친 기기`** + `/inventory-migration` 점검 `dup_asset_id`(같은 `dupAssetKey` 규칙 한 곳).
그리고 두 줄인 동안 그 기기는 **줄 수정이 `duplicate` 로 거절**되므로(안전), 사람이 반드시 정리하게 됩니다.

> 끊김 창은 ①과 ② 사이 **수십 ms** 입니다. Supabase REST 에는 여러 문장을 묶는 거래(transaction)가 없고, **SQL 0**(M1) 이라 저장 프로시저도 안 만듭니다 — 그래서 "원자적"이 아니라 "**되돌릴 수 있게**" 를 택했습니다.

---

## 4. 자산 이력 — 몇 줄, 어떤 값

**한 줄만 남깁니다.** 지금 시트 길이 남기는 그 줄과 **글자·값이 같아야 합니다.**

```
logAssetMovement({
  assetNumber: asset.assetId,                  // 안 바뀜(수정에서 자산번호 변경은 이미 거절)
  category:    asset.category,                 // 새 품목
  fromLocation: 옛 위치 || null,
  toLocation:   asset.location || null,        // ★ null 로 바꾸지 말 것(아래)
  fromStatus:  parseLocationStatus_(옛 위치, 옛 품목, 옛 비고).status,
  toStatus:    parseLocationStatus_(asset.location, 새 품목, asset.history).status,
  memo: '품목 변경(다른 시트로 이동)',           // ★ 글자 그대로
  what: whatOf({ 새 품목 기준 계산값 — §6 })
})
```

- **`toLocation` 을 null 로 하지 않는 까닭(M10)**: `lib/assetOutbound.ts` 는
  `toLocation === '임대중' && fromLocation !== '임대중'` 일 때만 "나감"으로 셉니다.
  품목만 바꾸면 **from = to** 라 애초에 안 셉니다. null 로 바꾸면 "품목을 바로잡으면서 같이 임대중으로 내보낸" 진짜 출고가 **집계에서 빠집니다.**
  (`fromLocation`·`toLocation` 을 null 로 두는 규칙은 **자산번호 바꾸기·사양 변경**처럼 위치와 상관없는 기록에만 해당합니다.)
- **묘비에는 이력을 안 남깁니다(M9)** — `deleteInventoryAsset` 을 재사용하면 `앱에서 삭제됨`(to `삭제됨`) 줄이 하나 더 생기는데,
  `assetOutbound` 가 그것을 **"임대중에서 돌아옴"(N2)** 으로 읽어 **같은 날 나감 한 대를 지워 버립니다.**
  → 반드시 `markStockAssetAppDeleted` 를 **직접** 부를 것.
- memo 글자 `품목 변경(다른 시트로 이동)` 는 이제 "시트"가 아니지만 **그대로 둡니다** — 옛 줄과 같이 보이고, 글자를 바꿀 쓸모가 없습니다(아무 코드도 이 글자를 되읽지 않음).

---

## 5. 담기와의 관계 — 유령 기기가 안 생기는 근거

| 줄 | 담기가 어떻게 보나 | 코드 근거 |
|---|---|---|
| **새 줄**(새 품목 · `sheet_row = null` · `source='app'` · `app_fields` 29칸) | **아예 안 만납니다.** 지문 비교 사전(`readExistingDigests`)이 `if (r.sheet_row == null) continue` 로 건너뛰고, 쓸어내기(`markRemovedStockAssets`)도 `ownerAware` 일 때 `sheet_row == null` 줄을 뺍니다 | `importFromSheets.ts readExistingDigests` · `assetStore.markRemovedStockAssets` |
| **옛 줄**(옛 품목 · 시트 줄 번호 그대로 · `removed_at`+`app_deleted_at` 찍힘) | 시트 그 줄을 읽어도 `prev.appDeleted` 면 **`continue`**(건드리지 않음, `tab.same += 1`). 쓸어내기에서도 `app_deleted_at` 줄은 뺍니다 | `importFromSheets.ts` 4) 루프 · `markRemovedStockAssets` |
| **옛 탭 시트 줄** | 영원히 남아 있지만, 위 두 줄 때문에 **DB 에 아무 영향이 없습니다** | — |

**그래서 유령이 안 생깁니다.** "품목만 바꾸기"(M2 ⓑ)가 유령을 만드는 까닭은 **옛 (품목, 줄 번호) 자리에 줄이 없어지기 때문**인데, 묘비는 그 자리를 **계속 차지**합니다.

곁가지 둘(알고 감):
- 담기 루프에서 **`ownerConflict` 검사가 `appDeleted` 검사보다 먼저**입니다. 묘비 줄은 자산번호를 안 바꿨으므로 `ownerConflict` 에 안 걸립니다 — 다만 **사람이 나중에 그 시트 줄을 지워 줄이 밀리면** 묘비가 `ownerConflict` 로 세어집니다(숫자만 조금 이상할 뿐, 쓰기는 어차피 안 함). 고치려면 두 검사 순서를 바꾸는 한 줄이면 되지만 **이번에는 안 합니다**.
- `markStockAssetAppDeleted` 는 `removed_at` 도 같이 찍으므로, 목록을 읽는 모든 길(`readStockAssetsFields` 등 `removed_at is null`)에서 **묘비는 바로 사라집니다.** 따로 거를 필요 없음.

---

## 6. 보전해야 하는 값 · 계산 칸

### 6-1. 새 줄의 값 29칸 — 세 겹으로 덮기

```
①(바탕) 옛 줄의 값 칸 그대로          ← 0-a 가 읽은 17칸 + 0-c 가 읽은 12칸
②(덮기) 화면이 보낸 일곱 칸            ← assetRoleValues(asset, carrySpec)
③(계산) 새 품목 기준으로 다시 계산한 넷  ← lib/inventory/derive.ts
```

| 칸 | 어떻게 | 메모 |
|---|---|---|
| `asset_id` | **안 바뀜** | 수정에서 자산번호 변경은 이미 거절 |
| `location`·`history`·`model`·`brand`·`serial_no` | ② 화면 값 | 비고(`history`)는 **`.trim()` 만** — `tidySpace` 절대 금지(`stripNewTag`·`replaceTailInHistory`·`historySegments`·`SEG_DATE_RE` 가 토막을 글자 그대로 자름). `model` 만 `tidySpace` |
| `spec_label`(사양 B) | 옛·새가 **둘 다 노트북·데스크탑일 때만** 화면 값(`carrySpec`) · 새 품목이 모니터면 ③ `deriveMonitorSpec(brand, screen)` · 그 밖이면 **빈 칸** | 지금 시트 길과 **같은 규칙**. PC 면 `checkSpecLabel` 로 형식 검사 |
| `screen`(화면크기) | 노트북·모니터면 ③ `deriveScreenInch(model, 모델 사전)` · 그 밖이면 화면 값 | 모델 사전(`readModelScreenEntries`)을 **못 읽으면 빈 칸 + 경고**(옮기기는 그대로 — `createRow.ts` 와 같은 판단). 담기·줄 수정과 같게 빈 칸은 `'-'` 로 저장 |
| `gubun_code`(구분 A) | ③ `deriveGubun(새 품목, 새 사양, 자산번호)` | 안 다시 계산하면 **모니터였던 기기에 옛 구분이 남아** 재고 현황판·출고 예정·영업웹 `bucket` 이 갈라집니다 |
| `sub_item`(품목 G) | ③ `deriveSubItem(새 품목, 옛 sub_item)` | 기타주변기기만 뜻이 있음. 다른 품목으로 가면 `''` |
| `vendor`(구입처)·`purchase_price`(매입가)·`manager`(담당자) | ① 그대로 | **지금 시트 길은 잃습니다** → **Q1** |
| `reserved_by`·`reserved_at`(예약) | ① 그대로 | 표식 `it_stock_reserve_marks` 는 **자산번호 열쇠**라 그대로 따라옵니다(그 줄의 `category` 칸만 낡지만 **아무 데서도 안 읽음**) |
| `usage_class`(용도구분 Z) | ① 그대로 | 모니터만 쓰는 칸 — 다른 품목에서는 안 읽힘(해롭지 않음) |
| `os`·`cpu`·`motherboard`·`memory`·`gpu`·`ssd`·`hdd`·`power`·`case_name`(오버홀 펼침) | ① 그대로 | 노트북↔데스크탑은 그대로 맞고, 모니터→PC 는 애초에 비어 있음 |
| `client_name`·`end_date`(업체명·종료일) | ① 그대로 | 이미 버리기로 한 칸(W8) — 옮기든 비우든 같음. 옮기는 쪽이 코드가 단순 |
| `vga` | ① 그대로 | 아무 데서도 안 읽음(W7) |

### 6-2. 다른 표는 **옮길 것이 없습니다**

자산번호가 그대로라 `assetIdFollow` 가 다루는 여섯(구입처 정보·실재고 조사·청구 지정·예약 표식·오버홀 기록·SW 좌석)은 **저절로 따라옵니다.**
`asset_movements`(자산 이력)·`it_receiving_log`(입고 대장)도 자산번호 기준입니다.
`it_stock_assets.id` 를 가리키는 외래 열쇠는 **어디에도 없습니다**(확인함) — 그래서 줄 id 가 바뀌어도 끊기는 곳이 없습니다.

---

## 7. 섞인 상태(한 품목만 DB) — 어떻게 하나

판정은 `lib/inventory/config.ts` 에 함수 하나:

```
inventoryMoveToDb(from, to) =
  inventoryWritesToDb('move') && inventoryRowUpdateToDb(from) && inventoryCreateToDb(to)
```

| 옛 품목 | 새 품목 | 어떻게 | 왜 |
|---|---|---|---|
| DB | DB | **앱 DB 길**(§3) | 지금 다섯 품목이 전부 여기 |
| DB | 시트 | **거절**(M16) | 새 줄을 시트에 append 하고 앱 DB 에 묘비를 찍는 **두 집 살림** — 끊기면 어느 쪽이 맞는지 알 수 없음 |
| 시트 | DB | **거절**(M16) | 옛 시트 줄을 지워야 하는데 **줄 번호가 밀립니다**(★1 금지) |
| 시트 | 시트 · **그런데 다른 품목이 하나라도 DB** | **거절**(M15) | 옛 탭 시트 줄을 지우면 그 탭 줄 번호가 밀리는데, 예약(`reserve` scope)은 **품목을 안 가리므로** 시트쪽 품목 줄에도 `app_fields` 가 붙어 있을 수 있습니다 → `owner_conflict` |
| 시트 | 시트 · **모든 품목이 시트**(`inventoryRowUpdateToDbAny()` 가 false) | **지금 시트 길 그대로**(`moveRowToCategory`) | 완전히 되돌린 상태 = 2026-12-19 이전과 같음 |

거절 글(지금 `MOVE_PAUSED_TEXT` 를 다듬음):

> `모니터` → `노트북` 품목 바꾸기는 지금 할 수 없어요 — 두 품목이 서로 다른 곳(앱/구글시트)에 적히는 중이에요.
> 새 품목으로 **새로 등록**한 뒤 원래 줄을 **지워** 주세요.

---

## 8. 옛 시트 줄은 어떻게 되나

**줄 지우기(W-E2)와 똑같은 방침 — 시트 줄은 그대로 둡니다**(M12).

- 그 기기는 **옛 탭 구글시트에 영영 남아** 보입니다(예: 노트북이 된 기기가 모니터 탭에도 있음).
- 앱 목록·숫자·영업웹 창구에는 **새 품목으로만** 나옵니다(앱 DB 가 원본).
- 시트에서 품목별 대수를 세면 **앞으로 더 안 맞습니다** — 이미 `lib/releases.ts` 2026-12-20 글에 "앱 목록이 맞는 숫자"라고 적어 두었습니다. 거기에 **품목 바꾸기 한 줄만 더하면** 됩니다.
- 사람이 그 시트 줄을 **직접 지우면** 그 탭 아래 줄 번호가 밀려 `owner_conflict` 가 늘어납니다(`/inventory-migration` 주황 안내). **지우지 말라고** 설명서에 적습니다.

---

## 9. 스위치 · 되돌리기

```ts
// lib/inventory/config.ts
export type InventoryWriteScope = … | 'move';      // ③ W-F2 — 품목 바꾸기

export const INVENTORY_DB_WRITE_SCOPES = [
  'reserve', 'row-update', 'asset-id', 'create',
  // 'move',   ← ③ W-F2 : 꺼진 채 배포 → 사용자 "켜" + integration-rules 뒤에 이 줄 주석을 풂
];

export function inventoryMoveToDb(from: string, to: string): boolean {
  return inventoryWritesToDb('move') && inventoryRowUpdateToDb(from) && inventoryCreateToDb(to);
}
```

| | 꺼짐(배포 직후) | 켜짐 |
|---|---|---|
| 사람이 보는 것 | **지금과 글자까지 같음** — "품목 바꾸기는 지금 잠시 막혀 있어요…" | 품목 바꾸기가 됨 |
| 구글시트 | 안 부름 | 안 부름 |
| 되돌리기 | — | **그 한 줄 주석 처리**(= 다시 "막힘"). 이미 옮긴 기기는 **그대로 새 품목**(되돌아가지 않음) |

**되돌려도 안 돌아오는 것(🔴)**: 옮긴 기기는 `sheet_row` 가 빈 **앱이 만든 줄**이 됩니다(M13). 시트에는 새 품목 줄이 없고 옛 품목 줄만 남아 있습니다.
즉 **W-F1(새 줄 만들기)과 같은 외길** 위에 있습니다 — 새로 넘는 선은 아닙니다.

---

## 10. 작업 분해 (서로 안 겹치게)

| 조각 | 누가 | 할 일 | 건드릴 파일 | 검사 |
|---|---|---|---|---|
| **F2-a** | **developer** | `assetStore.ts` — `insertAppStockAsset` 에 **`ignoreIds?`** 선택 칸(기본 `[]`, 기존 호출자 diff 0) · **`readStockAssetCarryValues(id)`** 새 읽기(12칸 + `updated_at`, 예외 안 던짐) | `lib/inventory/assetStore.ts`(**추가만**) | qa-checker — 기존 두 호출자 결과가 글자까지 같은지 |
| **F2-b** | **developer** | **구멍 막기(M15)** — `updateAssetInSheet(…, opts?: { allowMove?: boolean })`: `allowMove === false` 인데 찾은 품목이 다르면 `moveRowToCategory` 를 **안 부르고** 거절. `rowUpdate.ts` 의 시트 되돌림 세 곳에서 `allowMove: !inventoryRowUpdateToDbAny()` 를 넘김 | `lib/inventory/sheets.ts`(4~6줄 — **쓰기 규칙 변경 0**) · `lib/inventory/rowUpdate.ts` | **integration-rules**(시트 쓰기가 **줄어듦**) · qa-checker |
| **F2-c** | **developer** | **새 파일 `lib/inventory/moveCategory.ts`**(§3 전부) + `rowUpdate.ts updateInventoryAsset` 의 `MOVE_PAUSED_TEXT` 자리를 갈래 하나로 + `config.ts` 에 `'move'`·`inventoryMoveToDb`(**꺼진 채**) | `lib/inventory/moveCategory.ts`(새) · `rowUpdate.ts` · `config.ts` | qa-checker · **integration-rules 사전** |
| **F2-d**(추천: 같이) | **developer** | **M14** — 앱이 만든 줄에서 `🔢 자산번호 바꾸기`가 막히는 것 풀기: `it_asset_id_changes.row_number` 에 **앱 줄 id 해시 900000~999999**. `blocked:'app_made'` 분기 제거 | `lib/inventory/assetIdChange.ts` · `assetIdPreview.ts` | qa-checker · 1대 실제 시험 |
| **F2-e**(Q2 가 "예"일 때) | **ui-designer** | 품목을 바꿔 저장할 때 **확인 창** 한 번("…로 바꿀까요? 되돌리려면 다시 바꿔야 해요") · 핸드폰(≤640)에서는 **수정 창의 품목 칸 잠금**(신규 등록은 그대로) | `components/AssetModal.tsx` 또는 `components/InventoryPage.tsx` · **CSS 는 기존 파일만**(`app/globals.css` 안 건드림) | qa-checker · 1920·1280·390 |
| **F2-f** | **팀장** | 켜는 커밋(한 줄) + `lib/manual/docs/inventory.ts`(품목 바꾸기 꼭지 · `updated`) + `lib/releases.ts` + CLAUDE.md 이 절 | `config.ts` 한 줄 외 | **integration-rules 사후** · deploy-check |

**차례**: F2-a → F2-b(배포·확인) → F2-c(꺼진 채 배포) → **사용자 "켜"** → F2-f(켜는 커밋 + integration-rules 전·후) → 기기 1대 실제 시험 → F2-d → F2-e.

### integration-rules(연동희)가 볼 것

1. `lib/inventory/moveCategory.ts` 가 **구글시트 쓰기 함수를 한 번도 안 부름** — `updateAssetInSheet`·`createAssetInSheet`·`deleteRowAt`·`writeCells`·`moveRowToCategory`·`fillAutoFormulas`·`fillNewRows` import 0. 네이버·카톡·works·영업웹 호출 0.
2. 켜기 전·후로 **구글 API 호출 수가 늘지 않음**(품목 바꾸기 1회: 지금 읽기 2 + 쓰기 2 → **0**).
3. `sheets.ts` diff 가 **F2-b 의 `allowMove` 분기뿐** — `assertWritable`·`planCellWrites`·`writeCells`·금지 칸 목록·`createAssetInSheet` 본문 **diff 0**.
4. 자산 이력 글자 `품목 변경(다른 시트로 이동)` 와 `fromLocation/toLocation/fromStatus/toStatus` 가 **시트 길과 같음**(Node 로 옛·새 인자 대조).
5. 묘비에 **이력을 안 남김**(`deleteInventoryAsset` 재사용 금지).
6. 로그에 자산번호·모델·업체명·비고 값 없음, Supabase 오류는 code 만.
7. 영업웹 약속 **변경 0** — `lib/stockExport/*` diff 0, `it-stock/1`·`it-device/1`·`it-reserve/1` 칸·`schema`·`Retry-After` 그대로.
8. 예약 길 `lib/stockReserve/apply.ts` diff 0(C1 유지).

### qa-checker 가 볼 것

- `tsc` 0 · `npm run build` 0 · 금지 파일 diff 0.
- **꺼진 채**에서 품목 바꾸기 결과가 **지금과 글자까지 같은지**.
- 순수 함수 Node 시험: 새 줄 값 만들기(§6-1) — 품목 20가지 조합(모니터↔노트북↔데스크탑↔빔프로젝트↔기타주변기기)에서 `spec_label`·`screen`·`gubun_code`·`sub_item` 이 기대값인지.
- `insertAppStockAsset` 의 **기존 두 호출자**(새 기기 등록·임대리스트 등록) 결과가 바뀌지 않았는지.
- 실제 시험 1대: 옮긴 뒤 ⓐ IT 재고 리스트에 새 품목으로 한 번만 보임 ⓑ 옛 품목 칩에서 사라짐 ⓒ 겹친 자산번호 띠 0 ⓓ `/inventory-migration` 의 **`앱이 만든 줄` +1 · `앱에서 지운 줄` +1** ⓔ 자산 이력에 `품목 변경` 한 줄 ⓕ 10분 뒤 담기 한 번 돌린 뒤에도 그대로(유령 0) ⓖ 나간 기기 집계가 안 늘어남.

---

## 11. 위험 · 알고 가는 것

| 위험 | 어떻게 |
|---|---|
| **①과 ② 사이에 끊기면 같은 번호가 두 줄** | ③ 자동 되돌리기 + `partial` 안내 + 빨간 띠·점검 목록. 두 줄인 동안 그 기기는 줄 수정이 거절돼 **더 나빠지지는 않음** |
| **옮긴 기기는 영영 "앱이 만든 줄"** | 🔴 외길(M13) — W-F1 과 같은 선. 사용자에게 설명서·업데이트 글로 알림 |
| **옮긴 기기의 `🔢 자산번호 바꾸기`가 막힘** | **F2-d 로 같이 품**(M14). 안 하면 "품목도 번호도 잘못 적은 기기"를 못 고침 |
| **옛 시트 줄이 영영 남음** | M12 — 지우면 줄 번호가 밀림. 설명서에 "시트에서 지우지 마세요" |
| **사람이 옛 시트 줄을 지워 버림** | 그 탭 아래 줄이 밀려 `owner_conflict` 가 늘어남 → `/inventory-migration` 주황 안내로 보임(쓰기는 안 됨 — 조용히 틀리지는 않음) |
| **모델 사전을 못 읽어 인치가 빔** | 옮기기는 **막지 않고** 경고(새 기기 등록과 같은 판단). 기기 수정에서 모델명을 다시 저장하면 채워짐 |
| **핸드폰에서 실수로 품목을 바꿈** | **Q2** — 확인 창 + 핸드폰 잠금 추천 |
| **되돌리기 어려움** | 다시 바꾸면 됨(또 한 번 옮기기) — 다만 줄이 또 새로 생기고 묘비가 하나 더 쌓임(해롭지 않음) |
| **담기 `ownerConflict` 숫자에 묘비가 섞일 수 있음** | §5 곁가지 — 숫자만 이상, 쓰기는 안 함. 이번에는 안 고침 |
| **같은 파일을 다른 사람이 건드림** | `lib/inventory/sheets.ts`·`assetStore.ts`·`rowUpdate.ts`·`config.ts` 는 이 공사 담당만(앞 설계 §10) |

---

## 12. 사용자에게 물을 것 — 쉬운 말, 추천안 먼저(모아서 한 번에)

| # | 물음 | 추천안(이대로면 "추천대로"라고만 답해 주세요) | 왜 묻나 |
|---|---|---|---|
| **Q1** | **품목을 바꿀 때 그 기기에 적혀 있던 다른 값**(구입처·매입가·담당자·예약·오버홀 사양)**도 그대로 따라가게 할까요?** | **예, 따라가게.** 지금 방식(구글시트)에서는 품목을 바꾸면 그 값들이 **조용히 사라집니다.** 앱에는 값이 남아 있으니 그대로 옮기는 쪽이 자연스럽습니다 | "아니요"면 지금처럼 사라집니다(= 옛 방식과 같음). 나중에 바꾸려면 코드를 또 고쳐야 해서 지금 정하는 게 낫습니다 |
| **Q2** | **품목을 바꿀 때 "정말 바꿀까요?" 창을 한 번 띄울까요?** 그리고 **핸드폰에서는 품목 칸을 잠글까요?**(새 기기 등록은 그대로) | **둘 다 예.** 품목 바꾸기는 되돌리기가 번거롭고(다시 바꿔야 함), 창고에서 핸드폰으로 잘못 누르기 쉬운 자리입니다. `🔢 자산번호 바꾸기`도 같은 까닭으로 핸드폰에서는 안 보이게 해 두었습니다 | 안 하면 수정 창에서 품목 칸을 실수로 건드린 줄 모르고 저장될 수 있습니다 |
| **Q3** | **품목을 바꾼 기기는 지금 `🔢 자산번호 바꾸기`가 막힙니다. 이번에 같이 풀까요?** | **예.** 품목을 잘못 등록한 기기는 자산번호도 잘못 적힌 경우가 많은데, 둘 다 막히면 고칠 길이 없습니다. 코드는 조금만 고치면 되고 **SQL 은 필요 없습니다** | 안 풀면 "품목은 고쳤는데 번호는 영영 못 고치는 기기"가 생깁니다 |
| **Q4** | **켜는 날, 기기 한 대로 저와 같이 시험해 주실 수 있나요?**(실제로 쓰지 않는 기기 한 대) | **예 — 켠 직후 1대.** 바꾼 뒤 목록·자산 이력·10분 뒤 담기까지 같이 보고, 이상하면 그 자리에서 한 줄로 끕니다 | 켜는 커밋은 집 규칙상 사용자 승인이 필요합니다 |

보너스(답 없어도 진행 가능):
**Q5** 품목을 바꾼 기기는 **구글시트 옛 탭에 줄이 그대로 남습니다**(지운 기기와 같은 방침 — 시트 줄을 지우면 아래 줄 번호가 전부 밀려서요). **시트에서 그 줄을 손으로 지우지 말아 주세요.** 설명서·업데이트 글에 적어 두겠습니다.

---

## 13. 하지 않을 것 (범위 밖)

- **SQL · 새 표 · 새 칸 · 새 환경값**(M1). 순서표는 68 그대로.
- **구글시트에 쓰기 되살리기** — 옛 시트 줄 지우기·새 탭 append·거울(W4) 전부 안 함.
- **`lib/stockExport/*`(영업웹 창구 셋)** — 한 글자도 안 건드림. 응답 칸·`schema`·`Retry-After` 약속 그대로.
- **예약 길 `lib/stockReserve/apply.ts`** — diff 0(C1 유지).
- **한 번에 여러 대 품목 바꾸기**(일괄) — 지금도 없고 이번에도 안 만듦(한 요청 한 대).
- **"앱이 만든 줄이면 같은 줄의 `category` 만 한 문장으로 바꾸기"** 라는 더 짧은 길 — 됩니다(그 줄은 시트 줄이 없어 유령이 안 생김)만, **갈래가 둘로 늘어나** 시험할 것이 두 배가 됩니다. 2차에.
- **담기 루프의 `ownerConflict`·`appDeleted` 검사 순서 바꾸기**(§5 곁가지).
- **품목 바꾸기 기록 표**(누가·언제·무엇을 옮겼나) — 자산 이력 한 줄로 충분. 필요해지면 따로.
- **W-H(④ 시트 끄기)** — 이 조각이 끝나면 **구글시트에 쓰는 길이 0** 이 되지만, 끄는 일은 따로.
