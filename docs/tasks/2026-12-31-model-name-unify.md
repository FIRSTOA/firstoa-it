# IT 재고 모델명 통일 (/model-catalog › 품목 목록) — 설계 2026-12-31

> **읽는 차례**: 맨 위 **§0 결정 표**가 본문보다 우선합니다. 본문과 어긋나면 §0 이 맞습니다.
> 조사 기준 = 2026-12-31 `main` 의 코드(**읽기만** — 구글시트·Supabase·네이버·카톡·works·영업웹을 실제로 부르지 않았습니다).
> 이 문서는 **설계안**입니다. 코드는 아직 한 줄도 안 바꿨습니다.

---

## §0 사용자 요청과 결정 표

사용자 요청(2026-12-31, 원문):

> IT 재고에 모델명 풀네임으로 안되있는것들 다 수정해서 통일 시켜줘

**사용자 답(2026-12-31) — 바꾸지 말 것**

| # | 물은 것 | 받은 답 |
|---|---|---|
| **A1** | "풀네임으로 통일"이 어느 쪽인가요? | **다르게 적힌 것만 하나로** — 점·띄어쓰기·대소문자만 다른 변형을 **이미 있는 이름 중 하나**로 모음(보기 `15Z90S-GAP76ML` 9대 → `15Z90S-G.AP76ML`). **제조사 공식 전체 이름으로 늘리기(`HP 840 G7` → `HP EliteBook 840 G7`)는 범위 밖** |
| **A2** | 수십 종을 어떤 방법으로 바꿀까요? | **"옛 이름 → 새 이름" 짝 목록을 한 번 붙여넣기.** 그 모델명을 가진 기기를 **전부** 바꿈. 저장 전에 몇 대가 바뀌는지 **미리 보기** |

**팀장·기획실이 정한 것(R 표)**

| # | 정한 것 | 까닭 |
|---|---|---|
| **R1** | **SQL 0 · 새 표 0 · 새 칸 0 · 새 환경값 0 · 새 스위치 0** | 쓰는 칸 `model` 은 이미 `assetStore.ROW_UPDATE_VALUE_FIELDS` 여덟 칸 안. 자산 이력 칸도 이미 있음 |
| **R2** | **구글시트·네이버·카톡·works·영업웹·CS 창구에 한 글자도 안 씀** · 구글 호출 **0** | ③ W-E2(2026-12-20)로 다섯 품목 전부 앱 DB 가 원본 |
| **R3** | **쓰기는 `lib/inventory/rowUpdate.ts updateInventoryAsset` 한 길뿐** — `assetStore`·`sheets.ts` 의 쓰기 함수를 새로 부르지 않음 | 두 번째 길이 생기면 `writeThrough` 가 앱이 원본인 칸을 시트 낡은 값으로 덮음(③ 설계 §3). 묶음 길 `app/inventoryBulkEditActions.ts` 와 **같은 약속** |
| **R4** | 그 함수에 **인자를 하나도 안 더함** — 이미 있는 `opts { noMove, noSheet }` 를 그대로 씀 | 묶음(`✎ 한 번에 바꾸기`)이 2026-12-30 에 넣어 둔 선택 칸이 그대로 맞음 |
| **R5** | 옛 이름으로 기기를 찾는 열쇠 = **`itemCatalog.catalogModelKey`**(NFKC + 겹친 공백 하나 + 앞뒤 떼기 + 소문자). **점은 안 뗌** | 품목 목록 표가 **이미 이 열쇠로 묶어** 보여 주고 있음 → 사람이 화면에서 보는 묶음과 바뀌는 범위가 **글자 그대로 같음**. 점을 떼면 `…GAP76ML` 과 `…G.AP76ML` 이 한 열쇠가 되어 "어느 쪽으로 모을지"를 못 가름 |
| **R6** | **품목을 안 받음**(짝은 `옛 이름 → 새 이름` 두 칸) — 그 이름을 가진 기기는 **품목을 가리지 않고 전부** | 사용자 답 A2 "전부". 미리 보기에서 **품목별 대수를 쪼개 보여 주고** 두 품목 이상이면 노란 알림(막지는 않음) |
| **R7** | ★ **인치가 비는 짝은 빨간 경고 + 확인 ☑ 없이는 저장 거절** | §4-1 — 새 이름이 모델 사전에 없으면 `rowUpdate` 가 `screen` 을 `''` 로 다시 계산해 **그 기기 인치가 빕니다**(모니터는 사양(B)도 제조사만 남음) |
| **R8** | 사전에 먼저 넣는 길은 **기존 `saveModelDictBatch`(여러 줄 붙여넣기 액션)를 그대로 부름** — 새 쓰기 길 0 | 같은 창 안에서 `① 사전에 먼저 넣기` → `② 이름 통일` 두 단추. 액션·검사·열쇠 만들기는 전부 `modelDict.saveModelDictRow` 가 이미 함 |
| **R9** | **되돌리기 = 자산 이력 한 줄**(`asset_movements`) + 저장 뒤 **`📋 결과 복사`**(자산번호·옛 이름·새 이름). **비고(`history`)에는 안 적음** | §4-3 — 비고는 `/` 가 토막 구분자이고 `historySegments`·`SEG_DATE_RE`·`stripNewTag` 가 글자 그대로 잘라 읽음. 모델명에 `/` 가 들어가면 토막이 갈라짐 |
| **R10** | 그 이력 줄은 **`fromLocation`·`toLocation`·`fromStatus`·`toStatus` 를 모두 `null`** 로 | 자산번호 바꾸기(`assetIdChange.ts` ⑧)와 **같은 모양**. 안 그러면 `lib/assetOutbound.ts` 가 "오늘 나감"·"돌아옴"으로 셈 |
| **R11** | 한 요청 **짝 30줄 · 기기 60대 · 시간 벽 45초**. 남은 것은 `left` 로 돌려주고 사람이 다시 [저장] | 기기당 Supabase 왕복 최대 **5번**(줄 읽기 1 + 모델 사전 2 + 쓰기 1 + 이력 1) → 60대면 300 왕복 ≈ 15~25초. 구글 호출은 0 |
| **R12** | ~~`app/model-catalog/page.tsx` 에 `maxDuration` 을 넣음~~ → **2026-12-31 팀장이 먼저 넣음(끝남)** | 설계 때 그 page 에 `maxDuration` 이 **없었습니다**. 같은 page 의 기존 `saveModelDictBatch` 가 이미 50초 벽을 두고 있어 **그때도 끊길 수 있는 상태**였음 → 팀장이 `export const maxDuration = 60;` + 거짓이 된 안내 글(`지금은 보기만 돼요` → `인치를 적고 고칠 수 있어요`)을 같이 고침. **구현자는 이 파일을 건드리지 말 것.** (구현 전 검사가 "원래 있었다"고 본 것은 팀장 변경을 본 것 — 원래는 없었음) |
| **R13** | 저장 뒤 **`forgetAssetBriefs()`**(done > 0 일 때만). **`revalidatePath` 는 0** | `app/actions.ts BRIEF_ROLES` 에 `'model'` 이 들어 있음 — 안 버리면 확인서 빈 칸 채우기·출고 준비 기기 조회가 최대 5분 옛 모델명을 씀 |
| **R14** | 화면 자리 = **`/model-catalog` › `품목 목록` 탭**(IT 재고 리스트 아님) | §3-1 |
| **R15** | CSS 는 **따로 파일** `components/modelCatalog/modelRename.css`(접두 `.mrn-`) | `app/globals.css` 는 두 PC 가 자주 겹치는 파일 |
| **R16** | **핸드폰(≤640)은 단추를 숨김**(`mc-pc-only`) | 같은 탭의 `✎`·`＋ 새 모델`·`📋 여러 줄 붙여넣기` 와 같은 규칙. 한 번에 수십 대가 바뀌는 일 |
| **R17** | 액션 두 개 다 첫 줄 `requireUser()` + `isSameSiteRequest(headers())`, **throw 대신 `{ ok:false, code }`**, 폴링 0, 로그는 `[model-rename]` + 건수·ms 만(**모델명·자산번호 금지**) | 같은 폴더 액션들과 같은 결 |
| **R18** | **integration-rules 를 끼움**(구현 전·후) | 바깥에 **쓰는** 코드는 안 바뀌지만, 모델명·화면크기·사양은 영업웹 창구 `it-stock/1`·`it-device/1` 로 **나가는 값**이고(그쪽 `build.ts:73·74`·`deviceBuild`), 한 번에 수십 대를 바꾸는 **새 입구**가 생김 |
| **R19** | **SQL 0 → sql-review·db-schema 할 일 없음** | |

---

## §1 지금 상태 — 조사해 보니

### 1-1 모델명은 어디에 있고 누가 쓰나

| 곳 | 값 | 바꾸면 |
|---|---|---|
| 앱 DB `it_stock_assets.model`(최대 300자) | **원본**(2026-12-20 ③ W-E2 부터) | 이것만 바꾸면 됨 |
| 구글시트 IT재고 5탭 | 2026-12-20 부터 **낡음** — 앱이 더는 안 씀 | 안 건드림(R2) |
| `/`(IT 재고 리스트)·기기 상세·엑셀 내려받기 | 앱 DB 를 읽어 그림 | 저절로 따라옴 |
| `/model-catalog` 품목 목록·PC 모델 사양 탭 | 앱 DB 를 읽어 **모델마다 묶음** | 저절로 따라옴(🔄 뒤) |
| 모델 사전 짝짓기 `derive.deriveScreenInch` | 모델명으로 인치를 찾음 | ★ **인치가 바뀌거나 빔** — §4-1 |
| 영업웹 창구 `it-stock/1`·`it-device/1` | `model`·`screen`·`specLabel` 을 보냄 | 값이 바뀜(칸·`schema` 는 그대로) |
| 입고 대장 `it_receiving_log.model` | **다른 표** | **안 바뀜**(알고 감 — §4-6) |
| `/inventory-migration` `dup_model_key` | **'품목항목' 사전 사본** 줄을 셈(재고 기기가 아님) | 안 바뀜 |

### 1-2 쓰는 길은 이미 다 있음

`lib/inventory/rowUpdate.ts updateInventoryAsset(옛 자산번호, 새 Asset, before, opts)` 하나면 됩니다.

- `model` 은 `ROW_UPDATE_VALUE_FIELDS` 여덟 칸(`spec_label`·`gubun_code`·`model`·`brand`·`location`·`serial_no`·`history`·`screen`) 안 → **칸 주인(`app_fields`) 잡기가 공짜로 따라옴**(`writeRowUpdateCells(claimFields: ROW_UPDATE_VALUE_FIELDS)` 가 값 update 와 **같은 문장**에서 여덟 칸을 잡음).
- 줄은 **`id` 로만** 지정하고, **조건부 update 한 문장**(`.eq('updated_at')` + 바꾸는 칸마다 `.eq(칸, 방금 읽은 원문)`). 영향 0 줄이면 `conflict` = **확실히 안 씀**.
- `sheetCellPlan.compareText` 는 **`trim()` 만** 합니다(소문자로 접지 않음) → **대소문자만 다른 이름도 실제로 써집니다**. ✔ 중요
- `rowCells.dbText('model', v)` = **`tidySpace(v)`** → 저장될 때 앞뒤·겹친 공백이 정리됩니다.

### 1-3 ★ 모델명을 바꾸면 앱이 **같이** 다시 계산하는 칸 (`rowUpdate.updateRowInDb`)

```
① wroteModel && isScreenDerived(category)   → screen 다시 계산 (노트북·모니터)
     사전을 못 읽으면 → throw "모델 사전(품목항목)을 못 읽어 …" = 한 칸도 안 씀   ← 안전
② isMonitorSpecDerived && screen 이 바뀜     → spec_label = 제조사 + 화면크기 (모니터)
③ wroteSpec && pc                            → gubun_code  ← 사양(B)을 바꿀 때만. 이번엔 안 걸림
```

→ **노트북·모니터는 모델명 한 칸을 바꾸면 인치(그리고 모니터는 사양 B)가 같이 바뀝니다.** 이것이 이 작업의 가장 큰 위험입니다(§4-1).
데스크탑·빔프로젝트·기타주변기기는 `isScreenDerived` 가 아니라 **모델명만** 바뀝니다.

### 1-4 ★ 지금은 모델명을 바꿔도 **자산 이력이 한 줄도 안 남습니다**

`rowUpdate.ts:298` —

```
if (plan.writes.some((w) => w.role === 'location')) {  … logAssetMovement({ memo: '위치 수정', … })  }
```

**위치가 바뀐 경우에만** 이력을 남깁니다. 기기 수정 창에서 모델명만 고쳐도 흔적이 없습니다.
그래서 이번 작업은 **자산 이력 한 줄을 새로 남깁니다**(R9·R10) — 되돌릴 근거가 됩니다.

### 1-5 쓰기가 **거절**되는 경우(이미 있는 장치)

| 어디 | 언제 | 결과 |
|---|---|---|
| `updateInventoryAsset` 첫 줄 | 자산번호가 빈 줄 | `SheetWriteRefused('invalid','자산번호가 비었어요.')` |
| `readRowUpdateRow` | 같은 자산번호가 **두 줄 이상** | `duplicate` → `SheetWriteRefused('invalid', DUP_TEXT)` |
| `readRowUpdateRow` | 앱에서 이미 지운 줄 | `app_deleted` → `SheetWriteRefused('not_found', …)` |
| `writeRowUpdateCells` | 그 사이 누가 바꿈 | `conflict` → `SheetWriteRefused('conflict')` **확실히 안 씀** |
| `writeRowUpdateCells` | 답을 못 받음 | `uncertain` → **보통 `Error`** → 루프를 **멈춤**(§2-4) |
| 품목이 아직 시트 원본 | `inventoryRowUpdateToDb(품목)` false | 그 줄만 거절(지금은 다섯 품목 전부 앱 DB 라 안 걸림) |

### 1-6 실측으로 쓸 수 있는 숫자(코드만 보고 적음 — 실제 숫자는 화면에서)

- 품목 목록 표는 `(품목, catalogModelKey)` 로 묶음 → **묶음 하나 = 표 한 줄**.
- 사용자가 든 보기: `15Z90S-GAP76ML` 9대(CLAUDE.md 에 적힌 비슷한 사례 `15Z90R-G.AP56ML` 은 34대) → **한 짝에 수십 대**가 걸릴 수 있음(R11 의 60대 상한 근거).

---

## §2 바꾸는 길 (서버)

### 2-1 파일 셋 (새 파일 둘 + 기존 파일 두 줄)

| 파일 | 하는 일 |
|---|---|
| **새** `lib/inventory/modelRename.ts` | **순수**(import 0 줄에 가깝게 — 실행 import 는 `itemCatalog`·`derive` 의 순수 함수만). 짝 목록 파서 · 짝 검사 · 비슷한 이름 묶기 · 추천 대상 고르기 · 결과 글 |
| **새** `app/model-catalog/renameActions.ts` | `previewModelRename` · `renameModels` 두 액션 |
| 고침 `components/modelCatalog/StockModelList.tsx` | 단추 한 개 + 창 열기(≈ 10줄) |
| 고침 `app/model-catalog/page.tsx` | `export const maxDuration = 60;` **한 줄**(R12) |

`lib/inventory/rowUpdate.ts`·`assetStore.ts`·`sheets.ts`·`writeThrough.ts`·`derive.ts`·`modelDict.ts`·`app/globals.css`·`supabase/*` **diff 0**.

### 2-2 순수 규칙 `lib/inventory/modelRename.ts`

```
상수
  MODEL_RENAME_PAIR_MAX   = 30   // 한 번에 받는 짝 줄
  MODEL_RENAME_DEVICE_MAX = 60   // 한 번에 바꾸는 기기(서버 상한)
  MODEL_RENAME_WALL_MS    = 45_000

열쇠 둘 (★ 뜻이 다릅니다 — 섞지 말 것)
  ① 바꿀 기기를 찾는 열쇠 = itemCatalog.catalogModelKey  (import — 사본 금지)
       NFKC + 겹친 공백 하나 + 앞뒤 떼기 + 소문자.  점·하이픈은 **그대로**.
  ② 비슷한 이름을 찾는 열쇠 = unifyModelKey(새 함수)
       catalogModelKey 에서 **공백과 점(.)을 더 뗌**.  하이픈·괄호는 그대로.
       = 사용자 답 A1 의 "점·띄어쓰기·대소문자만 다른 변형" 그대로.
       ★ lib/receivingDetail.ts modelKey(기호를 전부 뗌)를 쓰지 말 것 —
         그쪽은 입고 중복 판정용이라 더 느슨해서 `840 G7` 과 `840-G7` 까지 한 묶음이 됩니다.
       ★ ②는 **보여 주기(제안) 전용** — 실제로 바꿀 기기를 고를 때는 ①만 씁니다.
```

**짝 목록 파서 `parseRenamePairs(text)`** — `lib/inventory/modelDictPaste.ts` 와 같은 결:

- 줄마다: 탭이 있으면 **탭**, 없고 `→`(또는 `->`)가 있으면 **그것**, 없으면 **쉼표**로 나눔. 칸이 2개가 아니면 `cols`.
- 두 칸 다 `tidySpace`.
- 거절(줄마다 하나):

| 코드 | 언제 | 글 |
|---|---|---|
| `cols` | 칸이 2개가 아님 | `칸이 2개가 아니에요 (옛 이름 → 새 이름)` |
| `no_old` | 옛 이름이 비었거나 `catalogModelKey` 가 '' | `옛 이름이 없어요` |
| `no_new` | 새 이름이 비었거나 `catalogModelKey` 가 '' | `새 이름이 없어요` |
| `control` | 새 이름에 제어문자·줄바꿈 | `새 이름에 줄바꿈·보이지 않는 글자가 있어요` |
| `too_long` | 새 이름 300자 초과(= DB `STOCK_FIELD_MAX.model`) | `새 이름은 300자까지예요` |
| `same` | `catalogModelKey(옛) === catalogModelKey(새)` | `옛 이름과 새 이름이 같아요` |
| `dup` | 같은 옛 이름이 위에 또 있음 | `같은 옛 이름이 위에 또 있어요` |
| **`chain`** | ★ **새 이름이 다른 줄의 옛 이름**(또는 옛 이름이 다른 줄의 새 이름) | `A→B, B→C 처럼 이어지는 짝은 안 돼요 — 한 번에 하나씩 해 주세요` |

> **`chain` 을 빼면 안 됩니다** — 돌리는 차례에 따라 결과가 달라져 두 번 누르면 값이 달라집니다.

**경고(막지 않음, 미리 보기에서 보여 줌)**

| 코드 | 언제 |
|---|---|
| `long_for_dict` | 새 이름이 **60자 초과**(`itemCatalog.MODEL_MAX`) → 모델 사전에 못 넣음 → 그 모델 인치는 영영 빔 |
| `new_unused` | 새 이름을 **지금 아무 기기도 안 씀**(0대) — 오타일 수 있음 |
| `cross_category` | 옛 이름이 **두 품목 이상**에 걸침 |

**비슷한 이름 찾기 `findRenameGroups(lines, opts)`** — 화면이 **이미 가진** 품목 목록 `StockModelLine[]` 을 받아 `unifyModelKey` 로 묶고, 철자가 2가지 이상인 묶음만 돌려줌. **서버 호출 0**.

추천 대상(= 모을 이름) 고르는 차례 — `pickRenameTarget(members)`:

```
① 모델 사전에 인치가 있는 이름 (line.inchFrom 이 'none'·'unknown' 이 아님)
② 대수(total)가 많은 이름
③ 글자가 긴 이름            ← 점이 든 정식 이름이 보통 깁니다
④ 가나다
```

> 사용자 보기 `15Z90S-GAP76ML`(9대) → `15Z90S-G.AP76ML` 은 ①(사전에 있음) 또는 ③(더 김)으로 맞습니다.
> **추천일 뿐** — 짝 목록 칸에 글자로 들어가므로 사람이 고치거나 지울 수 있습니다.

### 2-3 미리 보기 `previewModelRename({ pairs })`

1. `requireUser()` → `isSameSiteRequest` → `isSupabaseConfigured` → `DATA_SOURCE === 'sheets'`.
2. 짝 목록을 **서버가 다시** `parseRenamePairs` 로 검사(화면 값을 안 믿음). 30줄 초과는 자르고 `tooMany`.
3. **앱 DB 읽기 2번**(구글 0):
   - `readStockAssetsFields(['category','asset_id','model','screen','spec_label'], {})` — 다섯 품목 전부(≈ 3,000줄, 좁은 칸).
   - `readModelScreenEntries()` — 모델 사전(약 290줄).
4. 짝마다 계산:

| 돌려주는 것 | 뜻 |
|---|---|
| `hit` | `catalogModelKey(옛)` 이 같은 **살아 있는** 기기 수 |
| `byCategory[]` | 품목별 대수 |
| `newHit` | 새 이름을 지금 쓰는 기기 수(0 이면 `new_unused` 경고) |
| `inchBefore` / `inchAfter` | `deriveScreenInch(옛/새, entries)` — 노트북·모니터만 |
| **`inchLoss`** | ★ `inchBefore !== '' && inchAfter === ''` 인 기기 수 — **빨강** |
| `inchChange` | 둘 다 있는데 다른 경우 기기 수 — **노랑** |
| `blockedDup` | 자산번호가 겹쳐 서버가 거절할 기기 수(`assetIdDup.dupAssetKeySet` + `skipAssetIdCheck` — `DupAssetWarn` 과 **같은 함수**) |
| `blockedNoId` | 자산번호가 빈 기기 수 |
| `sample[]` | 보여 줄 20대(자산번호·품목·옛 이름 → 새 이름) |
| `dictLines[]` | 사전에 없는 새 이름 → `{ 모델명, 품목, 인치 }`(인치는 **옛 이름의 사전 인치**를 물려받아 미리 채움) |

5. 합계 `devices`(바꿀 기기 수 — `blocked` 뺀 것). `devices > 60` 이면 `tooManyDevices: true` + "앞 60대만 먼저" 안내.
6. 사전을 못 읽으면(`kind !== 'ok'`) **미리 보기를 멈춤**(`code: 'dict'`) — 인치 위험을 못 재는데 저장을 열어 주면 안 됩니다.

### 2-4 저장 `renameModels({ pairs, ack, by })`

> **서버가 화면 말을 안 믿음** — 화면은 **짝 목록과 ☑ 확인**만 보내고, 서버가 기기를 **다시 찾습니다**
> (반출 `rentalGapRegister` 가 자산번호 열쇠와 확인 글자만 받는 것과 같은 결).

```
① requireUser + 같은 사이트 + DATA_SOURCE==='sheets'
② parseRenamePairs 다시 → 거절 줄이 하나라도 있으면 요청째 거절
③ 앱 DB 읽기 ①: 좁은 칸으로 전체를 읽어 바꿀 자산번호를 고름 (previewModelRename 과 같은 질의)
④ 인치가 비는 짝이 하나라도 있는데 ack 가 false → 요청째 거절 (code 'need_ack')   ★ R7
⑤ 기기 60대 넘으면 앞 60대만, 나머지는 left
⑥ 앱 DB 읽기 ②: readStockAssetsFields(STOCK_READ_SETS.list, { assetIds: 고른 번호 })
      → dbAssetToAsset 으로 Asset 을 만듦  (before)
⑦ 기기마다 차례로 (동시 실행 금지):
      시간 벽 45초를 넘으면 남은 기기는 left
      next = { ...before, model: 새 이름 }
      await updateInventoryAsset(before.assetId, next, before, { noMove: true, noSheet: true })
        · written.length > 0 → done  + 이력 한 줄(아래)
        · written.length === 0 → unchanged (이미 그 이름)
      catch:
        · isSheetWriteRefused → 그 줄만 failed (충돌·겹친 번호·빈 번호)
        · 그 밖 Error(표 없음·연결·"썼는지 모름") → 루프를 **멈춤**(stopped) — 남은 기기 notTried
⑧ done > 0 이면 forgetAssetBriefs()      ★ R13
⑨ console.info('[model-rename] pairs= devices= done= same= fail= ms=')   ← 모델명·자산번호 금지
```

**⑦의 자산 이력 한 줄**(R9·R10) — `logAssetMovement` 를 **이 액션에서 직접** 부릅니다
(`assetIdChange.ts` ⑧·`moveCategory.ts` 와 같은 선례):

```
assetNumber : 그 기기 자산번호
category    : 그 기기 품목
fromLocation: null   toLocation: null      ★ 둘 다 null — 안 그러면 나간 기기 집계가 "오늘 나감"으로 셈
fromStatus  : null   toStatus  : null
actor       : by(로그인 이름 → 없으면 화면 '쓰는 분 이름')
memo        : `모델명 통일 — 15Z90S-GAP76ML → 15Z90S-G.AP76ML · 홍길동`
what        : 안 넘김(구분·사양은 안 바뀜)
```

- 글은 순수 `modelRename.renameMemo(old, next, by)` 한 곳. **날짜로 시작하지 않게** 쓸 것(비고가 아니라 이력 메모라 토막 규칙엔 안 걸리지만, 자산 이력 화면 글과 결을 맞춤).
- 이력 남기기가 실패해도 **이름 바꾸기는 성공 그대로** — 경고 한 줄만(`logAssetMovement` 는 예외를 안 던지고 `false` 를 줌).

### 2-5 사전에 먼저 넣기 (R8)

창 안 `① 사전에 먼저 넣기` 단추 → **기존 `saveModelDictBatch({ lines, by })`**(`app/model-catalog/dictActions.ts`)를 그대로 부릅니다.
`lines` 는 미리 보기가 만든 `dictLines`(모델명·품목·인치). **새 쓰기 길 0** — 열쇠 만들기·검사·`updated_at` 조건은 전부 `modelDict.saveModelDictRow` 가 합니다.
이미 있는 모델은 그쪽이 `exists` 로 건너뜁니다(덮어쓰지 않음).

---

## §3 화면

### 3-1 어디에 둘까 — **`/model-catalog` › `품목 목록` 탭** (추천)

| 후보 | 장점 | 단점 | 판단 |
|---|---|---|---|
| **ⓐ `/model-catalog` 품목 목록 탭** | **모델마다 묶여 보이는 유일한 화면** — `15Z90S-GAP76ML 9대` 와 `15Z90S-G.AP76ML 34대` 가 나란히 보임 · 같은 탭에 `📋 여러 줄 붙여넣기`(사전)가 이미 있어 **결이 같음** · 인치 사전과 바로 이어짐(R8) · 화면이 이미 가진 목록으로 **서버 호출 0 으로 후보를 찾음** | 재고 리스트에서 한 대를 보다가 바로 못 감 | **추천** |
| ⓑ IT 재고 리스트(`/`) | 기기를 보다 바로 고칠 수 있음 | **기기 단위**라 "같은 모델 34대"가 안 보임 · 선택 막대가 이미 단추 6개로 꽉 참 · `/` 는 가장 자주 겹치는 화면 | 안 함 |

> 한 대만 고치는 길은 **지금도 있습니다**(기기 수정 창의 모델명 칸). 이번 도구는 "여러 대를 이름으로" 전용입니다.

### 3-2 단추

`StockModelList` 의 단추 줄(`🔄 다시 읽기` · `＋ 새 모델` · `📋 여러 줄 붙여넣기`) 끝에 한 개:

```
🔤 모델명 통일      className="mc-btn mc-pc-only"
```

### 3-3 창 `components/modelCatalog/ModelRenameDialog.tsx`

`createPortal(document.body)` + **`lib/useOverlayClose.ts`** + 적던 글이 있으면(`dirty`) 바깥 클릭 무시
(= `ModelDictPasteDialog` 와 같은 모양. CLAUDE.md "팝업 바깥 클릭" 절).

```
┌ 🔤 모델명 통일 ───────────────────────────────────────────────┐
│ 같은 기기인데 점·띄어쓰기·대소문자만 다르게 적힌 모델명을 하나로 모아요.  │
│                                                                │
│ ① 비슷한 이름 찾기                [☐ 더 넓게 찾기(하이픈·괄호도 무시)] │
│    · 노트북  15Z90S-G.AP76ML 34대 ← 15Z90S-GAP76ML 9대   [넣기]  │
│    · 모니터  24MK430H-B 12대      ← 24mk430h-b 2대        [넣기]  │
│                                            [전부 아래에 넣기]     │
│      (이 목록은 지금 화면이 가진 값으로 만들어요 — 서버를 안 불러요)  │
│                                                                │
│ ② 짝 목록  (한 줄에 하나 · 최대 30줄)                            │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │ 15Z90S-GAP76ML → 15Z90S-G.AP76ML                         │  │
│  │ 24mk430h-b → 24MK430H-B                                   │  │
│  └──────────────────────────────────────────────────────────┘  │
│   탭·쉼표·→ 로 나눠요. 엑셀에서 두 칸을 복사해 붙여도 돼요.        │
│                                   [🔍 미리 보기]                 │
│                                                                │
│ ③ 미리 보기                                                     │
│   · 모두 2개 짝 · 바꿀 기기 11대 (노트북 9 · 모니터 2)            │
│   🔴 15Z90S-G.AP76ML 은 모델 사전에 없어요 —                     │
│       바꾸면 9대의 인치가 빕니다(모니터면 사양도 제조사만 남아요).   │
│       [① 사전에 먼저 넣기 (9종)]   ← 기존 여러 줄 붙여넣기 액션     │
│   🟡 24MK430H-B 를 지금 쓰는 기기가 12대 있어요(합쳐져요).          │
│   ⚠ 자산번호가 겹친 1대는 못 바꿔요 — 🔢 자산번호 바꾸기 로 먼저.   │
│   ▸ 바뀔 기기 20대 보기                                          │
│                                                                │
│   ☑ 인치가 비는 것을 알고 있어요      ← 🔴 가 있을 때만 보이고 필수  │
│   쓰는 분 이름 [            ]                                    │
│                              [취소]  [② 이름 통일하기]           │
└────────────────────────────────────────────────────────────────┘
```

저장 뒤:

```
11대 바꿨어요 · 2대는 이미 그 이름 · 1대 못 함(자산번호 겹침)
[📋 결과 복사]   ← 자산번호 · 옛 이름 · 새 이름 (되돌릴 때 쓰는 종이)
남은 짝 0개
```

### 3-4 화면이 지키는 것

- **창은 값 검사를 안 함** — 부모가 순수 `parseRenamePairs`·`previewView` 로 계산한 `problem`·`notes` 를 **그대로 보여 주기만**. 서버가 요청째 거절한 글도 **창 안에** 보여 줌(알림 띠 z-index 60 < 창 80 이라 뒤에 가려 안 보임).
- **[저장]을 까닭 없이 꺼 두지 않음** — 늘 눌리고, 못 하는 까닭은 **단추 바로 위**에(2026-12-17 운영 보고서 저장 사고 ②의 교훈).
- 저장하고 **남은 줄(실패·시간 모자람)은 입력칸에 그대로** 남겨 다시 눌러 볼 수 있게(`ModelDictPasteDialog` 와 같음).
- 저장이 하나라도 됐으면 창을 닫을 때 **품목 목록을 1번 다시 읽음**(`refreshToken`).
- `쓰는 분 이름` = 로그인 이름 → 없으면 localStorage `it_model_dict_by`(**같은 열쇠 재사용** — 같은 화면에서 이미 쓰는 이름).
- 폴링 0. `setInterval` 0.

### 3-5 CSS

따로 파일 `components/modelCatalog/modelRename.css`, 접두 `.mrn-`. 기존 `mc-btn`·`mc-table`·`mc-pc-only` 는 그대로 씀.
핸드폰(≤640)은 단추 자체가 숨겨지므로 창 안 폭 규칙은 PC(1280·1920)만 잼.

---

## §4 위험

### 4-1 ★ 가장 큰 위험 — 인치가 비어 버림

```
rowUpdate.updateRowInDb:261
  if (wroteModel && isScreenDerived(category)) {
    const dict = await readModelScreenEntries();
    const next = dbText('screen', deriveScreenInch(values.model, dict.entries));
    if (next !== screenNow) values.screen = next;      // ← '' 면 '-' 로 저장
  }
```

**새 이름이 모델 사전(앱 `it_model_dict` + 시트 사본)에 없으면 그 기기 인치가 빕니다.**
모니터는 `spec_label`(= 제조사 + 화면크기)까지 다시 계산되어 **제조사만** 남습니다.

| 어디에 보이나 | 어떻게 보이나 |
|---|---|
| IT 재고 리스트 인치 칸·구분(`gubunLabel` 모니터 갈래) | 빈 칸 |
| 재고 현황판 세부구분 | `(미상)` 쪽으로 흘러감 |
| 영업웹 `it-stock/1 devices[].screen`·`it-device/1` | 빈 글자 |
| 품목 목록 표 | `⚠ 새 모델` |

**막는 법(설계에 꼭 넣을 것)**

1. 미리 보기가 **짝마다** `deriveScreenInch(새 이름)` 을 미리 재서 **빨간 경고 + 기기 수**.
2. 그런 짝이 있으면 **`☑ 인치가 비는 것을 알고 있어요` 없이는 서버가 요청째 거절**(`need_ack`).
3. 같은 자리에서 **`① 사전에 먼저 넣기`** — 미리 보기가 만든 `{새 이름, 품목, 옛 이름의 인치}` 를 기존 `saveModelDictBatch` 로. 넣고 나면 경고가 사라집니다.
4. **권하는 차례**: ① 사전에 먼저 넣기 → 🔍 미리 보기 다시 → 🔴 0 → ② 이름 통일하기.

**덜 아픈 점 하나**: 2026-12-24 부터 **읽을 때 빈 인치를 사전으로 채웁니다**(`derive.fillBlankScreen`, `readSource`). 그래서 **나중에 사전에 넣기만 해도 화면 인치는 돌아옵니다**(저장된 칸은 `-` 로 남지만 보여 주는 값은 맞음). 다만 그 사이에 나간 영업웹 견적·엑셀은 못 되돌립니다.

**새 이름이 60자를 넘으면**(`itemCatalog.MODEL_MAX`) 사전에 **못 넣습니다** → 인치가 영영 빔. 경고 `long_for_dict`.

### 4-2 ★ 연쇄 짝(`A→B`, `B→C`)

차례에 따라 결과가 달라지고 두 번 누르면 값이 또 달라집니다. → **파서가 `chain` 으로 거절**(§2-2).

### 4-3 되돌리기 — 세 가지를 비교했습니다

| 안 | 좋은 점 | 안 쓰는 까닭 |
|---|---|---|
| **ⓐ 자산 이력 한 줄** ✔ 채택 | 기기마다 남음 · 표·칸이 이미 있음(SQL 0) · 자산번호 바꾸기와 같은 선례 | — |
| ⓑ 비고(`history`)에 꼬리 | 화면에서 바로 보임 | ★ **안 함** — 비고는 `/` 가 토막 구분자이고 `judge.historySegments`·`stockRules.SEG_DATE_RE`·`stripNewTag`·`replaceTailInHistory` 가 글자를 **그대로 잘라** 읽습니다. 모델명에 `/` 가 들어가면 토막이 갈라지고, 8,000자 한도에 걸리면 그 기기는 아예 못 바꿉니다. `bulkEdit.checkHistoryAppend` 가 이미 같은 까닭으로 `/`·날짜·`*`·`새기기` 를 막고 있습니다 |
| ⓒ 아무 데도 안 남김 | 가장 단순 | 지금 상태(§1-4)와 같음 — "누가 언제 왜 바꿨나"를 못 찾음 |

**★ 이름 단위 되돌리기는 위험합니다** — `새 이름 → 옛 이름` 으로 되돌리면 **원래부터 새 이름이던 기기까지** 같이 돌아갑니다.
그래서 되돌리기는 **기기 단위**로만:

- 저장 뒤 **`📋 결과 복사`**(자산번호·옛 이름·새 이름) — 사람이 바탕화면 `작업폴더` 에 붙여 둠.
- 자산 이력에 `모델명 통일 — 옛 → 새 · 이름` 한 줄.
- 되돌릴 때는 **기기 수정 창에서 한 대씩**(또는 그 목록으로 반대 짝을 만들되, 그 이름을 원래 쓰던 기기가 없는지 미리 보기로 확인).

창 안에 이 문장을 **그대로** 적을 것: *"되돌리려면 📋 결과 복사 를 눌러 목록을 받아 두세요. 이름으로 한꺼번에 되돌리면 원래부터 새 이름이던 기기까지 같이 돌아가요."*

### 4-4 자산번호가 겹친 기기·빈 기기는 못 바꿈

`readRowUpdateRow` 가 `duplicate` 로 **아무것도 안 씁니다**. 미리 보기에서 `assetIdDup.dupAssetKeySet`(+ `skipAssetIdCheck`)으로 **미리** 알려 주고, 고치는 길(`🔢 자산번호 바꾸기`)을 글자로 안내.
자산번호가 **빈** 줄도 못 바꿉니다(`'자산번호가 비었어요.'`) — 미리 보기 `blockedNoId`.

### 4-5 "썼는지 모름"

`writeRowUpdateCells` 가 `uncertain` 을 주면 보통 `Error` 로 올라옵니다 → **루프를 멈추고** 남은 기기는 `notTried`.
다시 누르면 그 줄은 `updated_at` 이 달라 **충돌로 멈추거나**(= 이미 써진 것) `unchanged`(= 이미 그 이름)가 되므로 **두 번 써지지 않습니다**.

### 4-6 따라 움직이는 것 / 안 움직이는 것

| | 어떻게 되나 |
|---|---|
| `/model-catalog` 품목 목록·PC 모델 사양 | 앱 DB 를 다시 읽음 → **저절로**(🔄 또는 창을 닫을 때) |
| IT 재고 리스트·기기 상세·엑셀 | 앱 DB 를 읽음 → **저절로**. `revalidatePath` 0 이라 열어 둔 탭은 🔄 |
| 확인서 빈 칸 채우기·출고 준비 기기 조회(`assetIndex`) | **`forgetAssetBriefs()` 를 안 부르면 최대 5분 옛 이름**(R13) |
| 모델 사전 짝짓기 | 새 이름으로 다시 찾음 → §4-1 |
| 영업웹 `it-stock/1`·`it-device/1` | 값이 바뀌어 나감(칸·`schema` 그대로). 창구 60초 재사용 때문에 **최대 1분 옛 값** |
| **입고 대장 `it_receiving_log.model`** | ❌ **안 바뀜**(다른 표). 다만 입고 중복 판정 `receivingDuplicate` 는 `receivingDetail.modelKey`(기호를 전부 뗌)를 써서 `…GAP76ML` 과 `…G.AP76ML` 을 **이미 같은 모델로 봅니다** → 판정은 안 흔들립니다 |
| `/inventory-migration` `dup_model_key` | ❌ 안 바뀜 — 그 숫자는 **'품목항목' 사전 사본** 줄을 셈 |
| `/inventory-migration` 시트↔앱 대조 「다른 칸」 | **늘어납니다** — 앱에서 고친 값은 전부 시트와 다름(2026-12-20 부터 이미 그런 상태) |
| `/inventory-migration` **앱 계산 대조** 「다른 칸」 | **안 늘어남** — `rowUpdate` 가 모델명과 함께 `screen`·`spec_label` 을 같은 계산기로 다시 적어 둠 |
| 오버홀 기록(`it_overhaul_specs`)·실재고 조사·반출 보고의 모델 글 | ❌ **그때 그 이름 그대로**(일부러 — 그때의 기록) |

### 4-7 한 요청 비용

```
미리 보기 : Supabase 읽기 2번(전체 좁은 칸 + 모델 사전). 구글 0.
저장      : 전체 좁은 칸 1 + 고른 기기 'list' 1
            + 기기마다 { 줄 읽기 1 · 모델 사전 2 · 쓰기 1 · 이력 1 } = 최대 5
            → 60대면 약 300 왕복 ≈ 15~25초. 구글 0.
```

**모델 사전을 기기마다 다시 읽는 것**(`rowUpdate.ts:262`)이 가장 큰 비용입니다. 60대면 120번.
지금은 상한 60대로 견딥니다. 더 늘려야 하면 **2차에서** `updateInventoryAsset` 에 선택 인자 `dict` 를 더해 미리 읽은 사전을 넘기는 길이 있지만, **③ 핵심 파일을 건드리므로 이번엔 안 합니다**(R4).

### 4-8 그 밖 알고 감

- 두 사람이 **동시에 같은 모델**을 바꾸면 뒤 사람의 기기들은 `conflict` 로 거절(안 겹쳐 씀).
- 새 이름을 `tidySpace` 로 다듬으므로, 사람이 가운데 공백을 두 칸 적어도 결과는 한 칸입니다(그 줄은 `done` 으로 보이지만 저장값은 바뀐 게 없을 수 있음 — 파서가 먼저 다듬어 `same` 으로 걸러지게 할 것).
- `catalogModelKey` 는 **NFKC** 를 거치므로 전각 글자(`ＬＧ`)도 같은 열쇠로 묶입니다.
- 로그인 전이라 주소를 아는 사람이 쓸 수 있음 — 막는 것은 같은 사이트 확인 · 확인 ☑ · 30짝/60대 상한 · 자산 이력에 이름이 남는 것.

---

## §5 작업 분해 (파일 단위 — 서로 안 겹치게)

| 직원 | 할 일 | 건드릴 파일 |
|---|---|---|
| **db-schema 🗄️** | **할 일 없음**(SQL 0 · 새 표 0 · 새 칸 0) | — |
| **sql-review 🔐** | **할 일 없음** | — |
| **integration-rules 🔗 (①구현 전)** | §0 R2·R18 확인 — 구글시트·네이버·카톡·works 쓰기 0 인지, 영업웹으로 나가는 값(`model`·`screen`·`specLabel`)이 바뀌는 것을 어떻게 알릴지 | 읽기만 |
| **ui-designer 🎨** | 창 `ModelRenameDialog.tsx`(§3-3 모양 · `createPortal` + `useOverlayClose` + `dirty` 가드 · **값 검사 0** — 부모가 준 `problem`·`notes` 만 그림) + CSS 따로 파일 | **새** `components/modelCatalog/ModelRenameDialog.tsx` · **새** `components/modelCatalog/modelRename.css` |
| **developer 🧑‍💻 (A)** | 순수 규칙 — `MODEL_RENAME_*` 상수 · `unifyModelKey` · `parseRenamePairs`(거절 8 · 경고 3) · `findRenameGroups` · `pickRenameTarget` · `renameMemo` · 결과 글. **`node --experimental-strip-types` 로 돌아가야 함** | **새** `lib/inventory/modelRename.ts` |
| **developer 🧑‍💻 (B)** | 액션 둘 — `previewModelRename` · `renameModels`(§2-3·§2-4 그대로. **쓰기는 `updateInventoryAsset` 한 길** · `logAssetMovement` 는 null 넷 · `forgetAssetBriefs` · `revalidatePath` 0) | **새** `app/model-catalog/renameActions.ts` |
| **developer 🧑‍💻 (C)** | 붙이기 — 단추 한 개 + 창 열기 + `refreshToken` 올리기 / `maxDuration = 60` 한 줄 | `components/modelCatalog/StockModelList.tsx`(≈10줄) · `app/model-catalog/page.tsx`(1줄) |
| **developer 🧑‍💻 (D)** | 설명서 꼭지 `model-rename` 추가 + `updated` 날짜 · 업데이트 기록 한 줄 | `lib/manual/docs/inventory.ts` · `lib/releases.ts` |
| **integration-rules 🔗 (②구현 후)** | diff 로 확인 — `lib/inventory/{rowUpdate,assetStore,sheets,writeThrough,derive,modelDict}.ts` **diff 0** · `lib/stockExport/*` diff 0 · 구글 호출 0 · 새 outbox 호출 0 | 읽기만 |
| **qa-checker ✅** | `npx tsc --noEmit` · 순수 함수 Node 시험(짝 파서 거절 8가지 · `chain` · `unifyModelKey` 로 묶기 · 추천 대상 고르기) · 1920/1280/390 폭 · 핸드폰에서 단추가 **안 보이는지** · 로그에 모델명·자산번호가 **없는지** · 비밀값 0 | 전부 |

**팀장이 직접 볼 것**

- `renameModels` 가 `assetStore`·`sheets.ts` 의 **쓰기 함수를 하나도 import 하지 않는지**(R3).
- 자산 이력 네 칸이 **전부 `null`** 인지(R10) — 하나라도 값이 들어가면 그달 "나간 기기" 숫자가 틀어집니다.
- 파서가 `chain` 을 **정말 막는지**.
- 첫 1건은 **기기 한 대짜리 짝**으로 사용자와 같이(바뀐 이름 · 인치 그대로인지 · 자산 이력 한 줄 · 품목 목록 숫자).

---

## §6 사용자에게 물을 것 (쉬운 말 · 추천안 먼저)

> **Q1. "비슷한 이름 찾기"를 어디까지 넓힐까요?**
> - **(추천) 점·띄어쓰기·대소문자만** — `15Z90S-GAP76ML` 과 `15Z90S-G.AP76ML` 을 같은 것으로 봐요. 안전해요.
> - 더 넓게(하이픈 `-`·괄호도 무시) — `840 G7` 과 `840-G7` 도 같은 것으로 봐요. 더 많이 찾지만 **다른 모델을 같다고 할 수 있어요**.
>   → 추천안으로 만들고, 창에 `☐ 더 넓게 찾기` 체크를 하나 둬서 그때그때 켜 보실 수 있게 하겠습니다.

> **Q2. 모을 이름을 앱이 고를 때, 이 차례가 맞을까요?**
> **(추천) ① 인치 사전에 있는 이름 → ② 기기가 많은 이름 → ③ 글자가 긴 이름.**
> 보기로 드신 `15Z90S-G.AP76ML` 은 ①·③ 둘 다로 골라집니다. 앱은 **추천만** 하고, 칸에 글자로 들어가니 다르게 고치실 수 있어요.

> **Q3. 인치가 비게 되는 이름이 있으면 어떻게 할까요?**
> 새 이름이 **인치 사전에 없으면 그 기기들 인치가 빕니다**(모니터는 사양도 제조사만 남아요).
> - **(추천) 창 안에서 "사전에 먼저 넣기"를 한 번 누르면** 옛 이름의 인치를 그대로 새 이름에 넣고 나서 통일해요. 두 단추를 한 창에서 누르면 됩니다.
> - 아니면 빨간 경고만 보고 그냥 진행(인치는 나중에 `품목항목` 에서 채움).

> **Q4. 한 번에 몇 대까지 바꿀까요?**
> **(추천) 짝 30개 · 기기 60대.** 60대가 넘으면 "앞 60대만 먼저" 하고, 남은 것은 [저장]을 한 번 더 누르시면 돼요(한 번에 20~25초쯤 걸려요).

> **Q5. 잘못 바꿨을 때 되돌리는 길은 이 정도면 될까요?**
> - 저장 뒤 **`📋 결과 복사`**(자산번호 · 옛 이름 · 새 이름)를 눌러 두시면 그대로 되돌릴 수 있어요.
> - 기기마다 **자산 이력**에 `모델명 통일 — 옛 → 새 · 이름` 한 줄이 남아요.
> - **이름으로 한꺼번에 되돌리기는 안 만듭니다** — 원래부터 새 이름이던 기기까지 같이 돌아가 버려요.
>   (지금은 모델명만 고치면 **아무 기록도 안 남습니다** — 이번에 처음 남기는 거예요.)

> **Q6. 자산번호가 겹친 기기는 이 도구로 못 바꿉니다.**
> 어느 줄인지 앱이 못 골라서 그래요. 미리 보기에 "겹친 n대는 못 바꿔요"라고 알려 드리고, `🔢 자산번호 바꾸기` 로 먼저 정리하시면 됩니다. 그대로 두고 나머지만 바꿔도 될까요? **(추천: 예)**

---

## §7 하지 않을 것 (범위 밖)

1. **제조사 공식 전체 이름으로 늘리기**(`HP 840 G7` → `HP EliteBook 840 G7`) — 사용자 답 A1 로 범위 밖. 하려면 모델마다 웹에서 정식 이름을 찾아야 하고, 그건 "다르게 적힌 것을 모으기"와 **다른 일**입니다.
2. **앱이 알아서 모아 주기(자동 통일)** — 짝은 늘 사람이 보고 넣습니다. 찾기는 **제안**까지만.
3. **구글시트 IT재고·품목항목 탭에 쓰기** — 2026-12-20·2026-12-24 부터 앱이 원본. `ITEM_CATALOG_WRITE_ENABLED` 는 꺼진 그대로.
4. **입고 대장·오버홀 기록·실재고 조사·반출 보고의 모델 글자 바꾸기** — 그때 그 기록이라 안 건드립니다.
5. **이름으로 한꺼번에 되돌리기 단추** — §4-3.
6. **`updateInventoryAsset` 에 새 인자 더하기(모델 사전 미리 넘기기)** — 2차 후보(§4-7).
7. **IT 재고 리스트(`/`)에 같은 단추 달기** — §3-1 ⓑ.
8. **새 SQL·새 표·새 칸·새 환경값·새 스위치** — 하나도 안 만듭니다.
9. **영업웹에 먼저 알리기** — 칸·`schema`·`Retry-After` 가 안 바뀌어 화면이 깨지지 않습니다. 다만 integration-rules 가 "알리는 게 나은지" 한 번 봐 줍니다(R18).
