# 품목항목(모델 사전)을 앱 DB 원본으로 — IT재고 시트 끊기

2026-12-18 기획실(도면우) 설계안 — **설계만. 코드 변경 0 · SQL 실행 0 · 구글시트 호출 0 · Supabase 읽기/쓰기 0**(정적 읽기·grep 만).

> **앞 설계 둘은 "앱에서 고쳐서 구글시트 '품목항목' 탭에 쓰기"(①단계) 방향이라 버립니다.**
> - `docs/tasks/2026-12-17-item-catalog-to-app.md` — 0단계(보기만)는 **이미 배포됨**(`/model-catalog`). 그 뒤 "1단계 = 앱에서 고쳐 시트에 쓰기"는 **폐기**.
> - `docs/tasks/2026-12-18-item-catalog-stage1-hint.md` — ⓐ 인치 힌트·ⓑ 칩 거르기. **폐기**(ⓐ 가 하려던 "글자가 달라 시트가 못 찾는 기기 알려 주기"는 이 문서 §3 에서 **알려 주는 대신 앱이 그냥 찾아 줍니다**. ⓑ 칩 숫자 바로잡기만 §4-5 에 작은 일로 남김).
> - `docs/tasks/2026-12-16-screen-inch-register.md` 가 **시트 수식 실측의 근거**라 계속 인용합니다(그 문서가 만든 시트 쓰기 길은 ③에서 끕니다).
>
> 사용자 지시(2026-12-18): "구글시트는 연동을 끊을거야 더이상 연연하지말고 시트연동 끊어" → "영업쪽시트가 연결되어있으면 그건 우선 놔두고 **it재고 시트부터** 끊어".

---

## 0. 맨 위 결정 표 — **본문보다 이 표가 우선입니다**

| # | 정한 것 | 왜 |
|---|---|---|
| **K1** | **구글시트 '품목항목' 탭에 쓰는 단계는 이 설계에 없습니다.** 앱이 고친 값은 **앱 DB 에만** 들어갑니다 | 사용자 지시("시트 연동 끊어"). 그래서 **integration-rules 가 필요한 단계는 ③의 "시트 쓰기 끄기" 커밋 하나뿐**입니다 |
| **K2** | **`it_stock_model_screen` 은 지금 그대로 "시트 거울"로 둡니다** — 담기가 계속 덮어씁니다. 사람이 고친 값은 **새 표 `it_model_screen`** 에 따로 들어갑니다(덮어쓰기 문제를 "표를 나눠서" 품) | `lib/inventory/importFromSheets.ts` 는 지금 **다른 작업(이사 M2)이 들고 있는 파일**이라 한 글자도 안 고치는 길을 골랐습니다. 거울이 거울로 남아야 `/inventory-migration` 대조도 그대로 돕니다 |
| **K3** | 앱이 계산하는 값은 **모니터 화면크기 · 모니터 사양(B) · 노트북 화면크기 딱 셋**. 그 밖 칸은 한 글자도 안 바꿉니다 | 코드로 확인한 "품목항목을 보는 수식"이 이 셋뿐입니다(§1) |
| **K4** | **시트와 글자까지 같은 값이 나오는 길을 먼저 만듭니다.** 시트가 찾던 줄(대소문자만 무시 + 여러 줄이면 **첫 줄**)은 앱도 **똑같이** 찾습니다 → `바뀜`·`사라짐` 이 **0 이어야** 스위치를 켭니다 | 1,600여 대의 화면크기·구분 글자가 한꺼번에 바뀌는 일입니다. "좋아지는 것(gain)"만 남기고 "달라지는 것(change)"은 0 으로 |
| **K5** | 시트가 **못 찾던 줄**(앞뒤 공백·겹친 공백·전각)만 앱이 더 찾습니다(`catalogModelKey`). 그래도 **인치가 서로 다른 줄이 둘 이상이면 아무 값도 안 보여 줍니다** | 애매하면 안 보여 주는 쪽. 앞 설계 A2·A3 결정을 그대로 가져옴 |
| **K6** | **겹친 모델 16묶음은 사람이 정합니다** — 앱이 자동으로 고르지 않습니다. 정한 결과는 `it_model_screen` 한 줄 | 시트 `MATCH` 는 첫 줄만 보므로 지금도 "첫 줄이 이겨" 있습니다. 그게 맞는지는 사람만 압니다 |
| **K7** | **계산하는 자리는 `lib/inventory/readSource.ts readFromDb` 한 곳**(앱 DB 로 읽는 화면만). 구글시트로 읽는 화면·**영업웹 창구 셋은 한 글자도 안 바뀝니다** | 창구(`lib/stockExport/*`)는 `listAllAssets` 를 바로 부르므로 이 설계의 영향이 **구조적으로 0** 입니다(범위 밖) |
| **K8** | 되돌리기는 **스위치 한 줄**(`lib/inventory/itemCatalogConfig.ts`). 화면 하나만 되돌리려면 scope 목록에서 이름만 뺍니다 | 이사 작업(`INVENTORY_DB_SCOPES`)과 같은 두 겹 방식 |
| **K9** | **담기(`importFromSheets.ts`)·`lib/inventory/config.ts`·`readSource.ts` 는 ②단계 전까지 안 건드립니다** — 지금 이사 M2 가 들고 있습니다 | 두 PC 규칙 "같은 날 같은 파일은 한 사람만" |
| **K10** | `lib/inventory/sheets.ts` 는 ①②에서 **0줄**. ③에서 **두 줄**(모니터 품목 칸 읽기)만 — 그것도 §4-4 의 측정 결과가 "필요 없음"이면 안 합니다 | 시트 읽기·쓰기의 중심 파일이라 |

---

## 0-1. 사용자에게 물을 것 (추천안을 먼저 적었습니다 — "추천대로"라고만 답해 주셔도 됩니다)

| # | 물음 | **추천안** | 왜 묻나 |
|---|---|---|---|
| **Q1** | ③(앱에서 인치를 고치고 **시트 쓰기를 끄는** 단계)을 **언제** 할까요? | **IT 재고 리스트(`/`)가 앱 DB 를 읽게 된 뒤**(이사 작업 M3). 그 전에 끄면, 새로 등록한 모델의 인치가 **IT 재고 리스트에서는 빈칸**으로 보입니다(그 화면은 아직 시트를 읽으니까요). ①②는 지금 바로 해도 됩니다 | 시트 쓰기를 먼저 끄면 "앱에선 보이는데 재고 리스트에선 안 보이는" 기간이 생깁니다. 며칠이면 그냥 기다리는 쪽이 낫습니다 |
| **Q2** | 모델 사전을 **고칠 수 있는 사람**을 나눌까요? | **지금은 안 나눕니다** — 로그인한 사람이면 누구나(지금 다른 화면과 같음). 대신 **고친 사람·때·까닭**을 줄마다 남기고, 화면에 "이 모델을 쓰는 기기 n대가 같이 바뀌어요"를 **저장 전에** 보여 줍니다 | 로그인이 아직 시험 모드라 권한을 나눠도 본인 확인이 안 됩니다(그룹웨어 로그인 '켜' 뒤에 다시) |
| **Q3** | 사전 고치기를 **핸드폰에서도** 되게 할까요? | **아니요 — PC 에서만**(핸드폰은 보기·검색만). 자산번호 바꾸기와 같은 결입니다 | 한 줄을 고치면 수십~수백 대의 화면크기가 같이 바뀝니다. 창고에서 잘못 누르면 되돌리기가 번거롭습니다 |
| **Q4** | 사전에 **인치가 비어 있을 때** 지금 시트는 `인치` 라는 이상한 글자를 만듭니다(`""&"인치"`). 앱도 **똑같이** 보여 줄까요? | **네, 똑같이 보여 줍니다**(지금과 글자까지 같게). 대신 `/model-catalog` 에서 **"인치가 비었어요 n줄"** 로 모아 보여 주고, 사람이 채우면 그때 제대로 바뀝니다 | "조용히 다른 값으로 바꾸기"를 안 하는 게 이 설계의 핵심(K4)입니다. 실측상 모니터·노트북 줄에는 이 경우가 **0줄**이라 지금은 보이지도 않습니다 |
| **Q5** | 모델 사전에서 **줄을 지우는** 길을 만들까요? | **아니요 — "이 모델은 인치 없음"으로 끄기만**(`state='off'`). 진짜 삭제 없음(다른 대장과 같은 규칙) | 지웠다가 "왜 갑자기 빈칸이 됐지?"를 찾을 수 없게 됩니다 |

---

## 1. 지금 시트 수식이 만드는 값 — 코드로 확인한 것

### 1-1. '품목항목'을 보는 수식은 **셋뿐**입니다

| 탭 | 칸 | 수식이 하는 일 | 근거 |
|---|---|---|---|
| **모니터** | **A 화면크기** | 모델명이 비면 `""` · **품목(G)이 `PC모니터`가 아니면 품목 글자 그대로** · 맞으면 `'품목항목'!E` 에서 모델명을 찾아 같은 줄 **D + `"인치"`**, 못 찾으면 `""` | `docs/tasks/2026-12-16-screen-inch-register.md §2`(팀장 실측) |
| **모니터** | **B 사양** | A 가 비면 `""`, 아니면 **제조사(I) + `" "` + A** | 같은 곳 |
| **노트북** | **D 화면크기** | 모델명이 비면 `""`, 아니면 위와 같은 찾기, 못 찾으면 `""` | 같은 곳 |

**그 밖에 '품목항목'을 보는 곳은 없습니다**(코드로 확인):

| 확인한 것 | 결과 | 근거(파일:줄) |
|---|---|---|
| 새 줄에 붙이는 자동 수식 칸 목록 | 노트북 `구분·VGA·화면크기·품목·업체명·종료일·오버홀` / 데스크탑 `구분·VGA·품목·업체명·종료일·오버홀` / 모니터 `화면크기·사양·품목·업체명·종료일(+용도구분)` — 이 중 **품목항목을 보는 것은 모니터 A·B, 노트북 D 셋뿐** | `lib/inventory/formulaFill.ts` `AUTO_ROLES` |
| PC `구분`(A) 수식 | **품목항목을 안 봅니다** — 사양(B)·VGA(C)·품목(G)·자산번호(M)만 | `lib/inventory/gubunRule.ts` 머리 주석 |
| `업체명`(K)·`종료일`(L) | 임대리스트를 보는 수식 — **2026-12-18 사용자 결정으로 안 옮김**(CLAUDE.md) | — |
| 앱이 그 칸을 쓸 수 있나 | **못 씁니다.** 화면크기는 `SCREEN_FORMULA_CATEGORIES`(노트북·모니터)라 새 줄에도 값을 안 쓰고, 이미 있는 줄은 "수식 칸이라 그 칸만 빼고 저장했어요" | `sheets.ts:410`·`sheets.ts:437`·`sheets.ts:984` |

### 1-2. 앱이 그 값을 대신 만들려면 필요한 재료

| 만들 값 | 재료 | 지금 앱 DB 에 있나 |
|---|---|---|
| 모니터·노트북 **화면크기** | ① 모델명 ② 모델 사전(모델 → 인치) ③ (모니터만) **품목(G) 글자** | ①`it_stock_assets.model` ✅ ② `it_stock_model_screen` ✅ ③ **없음** — §4-4 참고 |
| 모니터 **사양(B)** | ① 제조사 ② 위에서 만든 화면크기 | ① `brand` ✅ |

> **③ 품목(G)은 지금 모니터 줄에서 버려집니다** — `sheets.ts:258` 이 `SUB_ITEM_CATEGORIES`(기타주변기기)일 때만 `subItem` 으로 읽기 때문입니다.
> **①②단계에서는 필요 없습니다**(§2-3 의 "지금 값 지키기" 규칙이 품목 글자를 그대로 둡니다). ③에서만 §4-4 대로 처리합니다.

### 1-3. 지금 값이 어디로 흘러가나(= 바꿨을 때 같이 움직이는 것)

| 쓰는 곳 | 무엇을 봄 | 근거 |
|---|---|---|
| IT 재고 리스트 표의 인치 꼬리표·`화면크기` 거르기 | `Asset.screen` / `screenFilterValue`(모니터는 `bucketOf`) | `components/InventoryTable.tsx:32`·`lib/filters.ts:211` |
| 재고 현황판 세부구분 · 출고 예정 상자 · 자산 이력 "무엇" · 입고 📊 | `assetWhat.whatOf`→`bucketOf`(모니터 = 화면크기 + 부가기능) | `lib/inventory/assetWhat.ts:61` |
| 모니터 **부가기능**(커브드·높이조절 …) | **사양(B) 글**(= 제조사 + 화면크기) → 화면크기가 비면 부가기능도 못 읽음 | `assetWhat.ts` `monitorFeaturesOf` |
| 엑셀 내려받기 `화면크기` | `Asset.screen` | `lib/excel.ts:85` |
| 반출 보고 사양 글 · 입고 세부구분 | `Asset.screen` | `lib/withdrawal/specView.ts:26`·`lib/receivingDetail.ts:210` |
| **영업웹 창구 `it-stock/1`·`it-device/1`** | `Asset.screen`·`specLabel`·`bucket` | `lib/stockExport/build.ts:55`·`deviceBuild.ts:87` |

> ★ **영업웹 창구는 이 설계의 영향을 구조적으로 안 받습니다.** 창구는 `listAllAssets`(구글시트)를 바로 부르고, 계산은 `readSource.readFromDb`(앱 DB 길)에만 붙기 때문입니다(K7). 창구가 앱 DB 를 읽게 되는 날은 **이사 작업 ④**의 몫입니다(범위 밖 — 그때 숫자가 바뀌므로 영업웹에 먼저 알릴 것).

---

## 2. 앱이 계산하는 순수 함수

### 2-1. 어디에 두나

| 새 파일 | 무엇 | 약속 |
|---|---|---|
| **`lib/inventory/modelScreen.ts`** (순수) | 사전 만들기(`buildModelDict`) · 기기 한 대의 화면크기·사양 계산(`screenOf`) · 지금 값과 견주기(`diffScreen`) | **실행 import 는 `./itemCatalog` 의 순수 함수뿐**(`catalogModelKey`·`sheetMatchKey`·`formatInch`·`checkInch`). `node --experimental-strip-types` 로 바로 시험 |
| `lib/inventory/modelDict.ts` (server-only) | 표 둘(`it_model_screen` + 거울 `it_stock_model_screen`)을 읽어 위 `buildModelDict` 에 넣기 · 사전 고치기(쓰기) | 표를 읽고 쓰는 **한 곳**. 구글시트 import 0줄 |

**사본 금지 — 다시 쓰지 말고 가져다 쓸 것**: `catalogModelKey`·`sheetMatchKey`(`lib/inventory/itemCatalog.ts:93,103`) · `checkInch`·`formatInch`(같은 파일) · `modelKeyOfRow`·`inchKindOf`(`lib/inventory/modelCatalogView.ts`) · `inchLabel`(`lib/receivingDetail.ts`).

### 2-2. 사전(dict) 모양

```
buildModelDict(rows: DictSourceRow[]): ModelDict
  DictSourceRow = { from:'app'|'sheet', key:string, loose:string, inchText:string, sheetRow:number|null, state:'use'|'off' }
      key      = sheetMatchKey(모델명)      // 소문자만 — 시트 MATCH 와 같은 눈
      loose    = catalogModelKey(모델명)    // NFKC · 겹친 공백 하나 · 앞뒤 공백 뗌 · 소문자
      inchText = 시트 D칸 **보이는 글자 그대로**('24' · '23.8' · '' · '-')
                 앱 줄은 formatInch(inch) 로 만든 글자
  ModelDict = { exact: Map<key, Hit>, loose: Map<loose, Hit>, app: Map<loose, AppHit> }
  Hit = { kind:'ok', inchText } | { kind:'conflict', inchTexts: string[], rows: number[] }
```

- **exact**: 같은 key 가 여럿이면 **시트 줄 번호가 가장 작은 줄**이 이깁니다(= `MATCH(…,0)` 이 첫 줄을 쓰는 것과 같음). 여기선 절대 `conflict` 를 만들지 않습니다 — 지금 시트가 조용히 첫 줄을 쓰고 있고, 그걸 바꾸면 **지금 값이 달라집니다**.
- **loose**: 같은 loose 열쇠 줄들의 `inchText` 가 **전부 같으면** ok, **하나라도 다르면 conflict**(값 없음 + 화면에 "사전에 서로 다른 인치가 있어요 — 줄 n·m").
- **app**: `it_model_screen` 의 `state='use'` 줄(열쇠는 loose 하나). `state='off'` 는 "이 모델은 인치 없음"으로 **확정**(거울로 안 내려감).

### 2-3. 기기 한 대 — `screenOf(a, dict)`

입력은 `{ category, model, brand, screen(지금 저장된 값), specLabel(지금 저장된 값) }` 뿐입니다(Asset 통째로 안 받음).

```
1) 품목이 모니터·노트북이 아니면        → 지금 값 그대로           reason 'not_target'
2) 모니터이고 지금 값이 "인치로 끝나지 않는 글자"(빈칸·'-' 아님)
                                      → 지금 값 그대로           reason 'item_text'   ← 품목(G) 글자 지키기(§1-2 ③)
3) 모델명이 비었으면                    → ''                      reason 'no_model'
4) dict.app[loose] 가 있으면            → use 면 '<인치>인치' / off 면 ''   reason 'app'
5) dict.exact[key] 가 있으면            → '<inchText>인치'        reason 'sheet_exact'   ← 지금 시트와 글자까지 같음
6) dict.loose[loose] 가 ok 면           → '<inchText>인치'        reason 'loose_gain'    ← 시트가 못 찾던 것
7) dict.loose[loose] 가 conflict 면     → ''                      reason 'conflict'
8) 그 밖                                → ''                      reason 'not_in_dict'
→ 모니터면 사양(B) = screen 이 '' 이면 '' , 아니면 `${brand} ${screen}`.trim()
→ 화면에 내보낼 때 '' 는 지금처럼 '-'(dbAsset.ts:125 가 이미 그렇게 함)
```

**왜 이 차례가 안전한가**
- 5번이 **시트와 같은 눈·같은 줄**이라, 지금 값이 있는 기기는 **글자까지 같은 값**이 나옵니다 → `바뀜 0`.
- 6번만 **새로 생기는 값**(gain)입니다. 7번은 "애매하면 안 보여 주기"(K5).
- `inchText` 를 **숫자로 바꾸지 않고 글자 그대로** 붙이므로 `-인치`·`인치`(빈 D) 같은 지금 모습도 그대로 재현됩니다(Q4).
- 2번이 모니터 탭에 섞인 **모니터암 같은 줄**을 지켜 줍니다(그 줄은 지금도 화면크기 칸에 품목 글자가 들어옵니다).

### 2-4. 견주기 — `diffScreen(지금, 앱계산)`

| 값 | 뜻 | 켜기 전 기대값 |
|---|---|---|
| `same` | 글자까지 같음 | 거의 전부 |
| `gain` | 지금 빈칸(`''`·`'-'`) → 앱이 값을 찾음 | **0보다 큼 = 좋아지는 것** |
| `loss` | 지금 값 있음 → 앱이 빈칸 | **0 이어야 함** |
| `change` | 둘 다 값 있는데 다름 | **0 이어야 함** |

---

## 3. 시트보다 한 걸음 나은 부분 · 겹친 모델 관리

### 3-1. 앱이 더 잘하는 것

| 시트 | 앱 |
|---|---|
| `MATCH(…,0)` 은 **앞뒤 공백 하나**에 못 찾음(사용자 실측: 사전 1줄 + 기기 쪽은 2026-12-17 실측 12줄) | `catalogModelKey` 로 찾음(6번 `loose_gain`) |
| 전각/반각(`ＡＢ‑１２` ↔ `AB-12`)·겹친 공백도 못 찾음 | NFKC·공백 정리로 찾음 |
| **겹친 모델**은 조용히 **첫 줄**이 이김(16묶음·42줄) | 어느 줄이 이기고 있는지 **보여 주고**, 사람이 정한 줄을 쓰게 함 |
| 사전 줄이 둘인데 인치가 다르면 **첫 줄 값이 그냥 나감** | 사람이 정하기 전엔 `conflict` 로 **아무 값도 안 보여 줌**(단, 지금 값이 있는 기기는 5번에서 먼저 걸려 그대로 — 조용히 빈칸이 되지 않음) |
| 사전에 `* ? ~` 가 들어가면 **엉뚱한 기기에 인치가 붙음** | 앱 열쇠는 와일드카드가 없음 → 그 글자가 든 모델도 안전하게 적을 수 있음 |

### 3-2. 겹친 모델(16묶음) 관리 — `/model-catalog` 안에서

지금 화면에 이미 `겹친 모델` 칩과 `groupSize` 가 있습니다(`lib/inventory/modelCatalogView.ts`). 여기에 **줄마다 단추 하나**만 더합니다.

```
[겹친 모델] 칩 → 같은 열쇠끼리 붙여 보여 줌
  ┌ 모델 AB-1234  (2줄)                                   이 모델 기기 7대
  │  시트 12줄   24     품목 모니터   제조사 OO    ← 지금 이 줄이 이기고 있어요(첫 줄)
  │  시트 48줄   27     품목 모니터   제조사 OO       [이 줄로 정하기]
  └  정하면: 앱 사전에 'AB-1234 → 27인치' 한 줄이 생기고, 기기 7대가 27인치로 보여요
```

- [이 줄로 정하기] = `it_model_screen` 에 `{ loose 열쇠, inch, item, maker, decided_from: 48, why }` 한 줄.
- 정한 뒤 그 묶음에는 `정함 ✅` 배지 + "시트 12줄·48줄은 그대로 있어요(앱이 안 봅니다)".
- **시트 줄은 한 글자도 안 건드립니다**(K1). 시트를 쓰는 사람이 나중에 줄을 지우면 거울에서도 빠지고, 앱 줄만 남아 그대로 돕니다.

### 3-3. "왜 빈칸인지" 는 한 화면에서

`/model-catalog` 칩에 두 개를 더합니다 — **앱이 고친 것** · **시트와 다름**(앱 줄과 거울 줄의 인치가 다른 모델). 기기 쪽 목록(`📐 인치를 모르는 기기`, `components/inventory/ScreenInchFix.tsx`)은 **그대로 두고**, ③에서 [등록] 단추가 가는 곳만 앱 표로 바꿉니다.

---

## 4. 품목항목을 앱에서 고치는 길 — 표 설계

### 4-1. 왜 새 표인가(K2)

`it_stock_model_screen` 은 **시트 줄 번호가 열쇠**(`unique (sheet_row)`)이고 담기가 지문이 다르면 덮어씁니다. 여기에 사람이 적으면 ⓐ 다음 담기에 덮이고 ⓑ 앱이 만든 줄에는 시트 줄 번호가 없어 열쇠가 안 맞고 ⓒ `/inventory-migration` 대조가 "시트와 다른 줄"로 셉니다.
→ **거울은 거울로 두고, 사람 손이 닿는 값은 새 표에.** 담기 코드는 **한 글자도 안 고칩니다**(지금 이사 M2 가 들고 있는 파일 — K9).

### 4-2. SQL 블록 (번호는 비워 둠 — 실행 전에 `supabase/README.md` 마지막 번호 +1. 지금 마지막 = **64**)

파일: **`supabase/model_screen_schema.sql`**(새 파일 — 기존 `stock_assets_schema.sql` 은 이사 작업이 쓰는 파일이라 블록을 더하지 않습니다)

```sql
-- ==================================================================
-- 품목항목(모델 사전) — **앱이 원본인 줄** 한 표
--   순서표 ??번 = 이 파일 전체.   (실행 전에 README 마지막 번호 +1 로 정합니다)
--
-- 목적(쉬운 말):
--   "모델 이름 → 화면 인치" 사전에서 **사람이 앱에서 정한 값**만 담습니다.
--   구글시트 '품목항목' 사본(it_stock_model_screen)은 그대로 두고(담기가 계속 덮어씀),
--   앱은 "앱 줄 먼저, 없으면 시트 사본" 차례로 찾습니다. 시트에는 한 글자도 쓰지 않습니다.
--
-- !! 어느 Supabase 에서: IT 웹앱(이 앱)의 Supabase(서울) SQL Editor. 한 번.
-- 먼저 있어야 하는 것: 없음(다른 표를 가리키는 연결 FK 없음). 57번과 상관없이 됩니다.
-- 실행 전에도 앱은 그대로 돕니다 — 이 표를 아는 코드는 /model-catalog 고치기뿐이고,
--   표가 없으면(42P01/PGRST205) 그 화면만 "SQL ??번 먼저" 띠 + 고치기 막힘(보기·계산은 그대로).
-- 여러 번 실행해도 안전: create … if not exists / 검사·트리거는 같은 이름으로 지우고 다시 만듦.
-- 데이터를 바꾸는 문장 없음.
-- 보안: 다른 it_* 대장과 같은 모델 — RLS 켜고 **정책 없음** + anon·authenticated 권한 회수 → 서버(service_role)로만.
--   들어가는 것: 모델명·인치·제조사·적은 사람 이름. 연락처·자산번호·금액·비밀값 없음.
--   service_role 에도 **delete 를 주지 않습니다** — 진짜 삭제 없음(안 쓰는 줄은 state='off').
-- 되돌리기 — **실행 금지: 예시입니다.**
--   drop table if exists public.it_model_screen;  notify pgrst, 'reload schema';
-- ==================================================================

create table if not exists public.it_model_screen (
  id           uuid not null default gen_random_uuid()
               constraint it_model_screen_pkey primary key,
  model_key    text        not null,                 -- 찾기 열쇠 = catalogModelKey(NFKC·겹친 공백 하나·앞뒤 공백 뗌·소문자)
  model_raw    text        not null default '',      -- 사람이 적은 모델명 원문(보여 주기용)
  item         text        not null default '모니터',-- 모니터 | 노트북
  inch         numeric(4,1),                         -- 10.0~110.0 · 소수 한 자리. state='off' 일 때만 null
  maker        text        not null default '',
  state        text        not null default 'use',   -- use = 이 인치를 씀 | off = 이 모델은 인치 없음
  why          text        not null default '',      -- 왜 이렇게 정했나(겹친 모델 고르기·오타 바로잡기 …)
  decided_from integer,                              -- 겹친 모델에서 고른 '품목항목' 시트 줄 번호(없으면 null)
  created_by   text        not null default '',
  updated_by   text        not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  constraint it_model_screen_key_uq    unique (model_key),
  constraint it_model_screen_key_len   check (char_length(model_key) between 1 and 200),
  constraint it_model_screen_raw_len   check (char_length(model_raw) <= 200),
  constraint it_model_screen_maker_len check (char_length(maker) <= 100),
  constraint it_model_screen_why_len   check (char_length(why) <= 300),
  constraint it_model_screen_by_len    check (char_length(created_by) <= 50 and char_length(updated_by) <= 50),
  constraint it_model_screen_item_ok   check (item in ('모니터', '노트북')),
  constraint it_model_screen_state_ok  check (state in ('use', 'off')),
  constraint it_model_screen_inch_ok   check (inch is null or (inch >= 10 and inch <= 110 and inch = round(inch, 1))),
  constraint it_model_screen_use_inch  check ((state = 'use') = (inch is not null)),   -- 쓰는 줄은 인치 필수, 끈 줄은 비어야 함
  constraint it_model_screen_from_ok   check (decided_from is null or decided_from between 1 and 1000000)
);

create index if not exists it_model_screen_item_idx on public.it_model_screen (item, model_key);

drop trigger if exists set_updated_at on public.it_model_screen;
create trigger set_updated_at before update on public.it_model_screen
  for each row execute function public.set_updated_at();

alter table public.it_model_screen enable row level security;      -- 정책 없음 = 서버(service_role)만
revoke all on public.it_model_screen from anon, authenticated;
grant select, insert, update on public.it_model_screen to service_role;   -- delete 없음

notify pgrst, 'reload schema';
```

점검 SQL(`supabase/check_applied.sql`)의 `steps`·`want` 에 같은 번호 한 줄 — 표 하나·색인 하나·트리거 하나.

### 4-3. 읽고 쓰는 규칙

| 무엇 | 규칙 |
|---|---|
| 읽기 | `modelDict.ts readModelDict()` — 두 표를 각각 한 번(앱 줄 수십, 거울 287줄 — 둘 다 작음). 칸 이름을 적어 읽기(`select('*')` 금지) |
| 쓰기 | `upsertModelDictRow` — `model_key` 로 upsert, **방금 읽은 `updated_at` 이 같을 때만**(동시 수정은 DB 가 준 글자 그대로 `.eq`) |
| 열쇠 | 서버가 `catalogModelKey(모델명)` 로 **다시 만듭니다**(화면이 보낸 열쇠를 안 믿음) |
| 인치 | 서버가 `checkInch` 로 다시 검사(10~110·소수 한 자리) |
| 품목 | `모니터`·`노트북` 둘만(`isItemCatalogCategory`) |
| 이름 | 로그인 이름 → 없으면 화면 '쓰는 분'(다른 화면과 같은 방식) |
| 로그 | `[model-dict] code=· rows=· ms=` 만. Supabase 오류 글(`details` 에 줄 값이 섞임)을 화면에 그대로 내보내지 않음 |

### 4-4. 모니터 품목(G) — ③에서만, 측정부터

②단계까지는 §2-3 의 2번(`item_text`)이 지금 값을 그대로 지켜 주므로 **아무것도 안 해도 됩니다.**
③에서 "시트가 아예 없어도 새 모니터 줄의 화면크기를 만들 수 있나"가 걸립니다. 그때 **먼저 재는 것**(앱 DB 만 읽음, 시트 호출 0):

> 모니터 줄 중 `screen` 이 비지 않고 `'-'` 도 아니고 **`인치` 로 끝나지 않는** 줄이 몇 줄인가 = 품목(G)이 `PC모니터` 가 아닌 줄 수

- **0~몇 줄이면**: 아무것도 안 합니다(그 줄들은 지금 값 그대로 얼어붙어도 괜찮습니다).
- **많으면**: `sheets.ts:31 SUB_ITEM_CATEGORIES` 에 `'모니터'` 를 더하고(**한 줄**) `dbAsset.ts:30` 의 거울도 같이(**한 줄**) → 모니터 품목이 `Asset.subItem` → `it_stock_assets.sub_item` 에 담깁니다(**SQL 없음** — 칸이 이미 있습니다).
  - 영향 확인 끝낸 것: `assetWhat.whatOf` 는 모니터를 **먼저 돌려보내** `subItem` 을 안 봅니다 · 거르기 줄 `세부항목`은 `showSubItem = 기타주변기기` 뿐이라 안 보입니다(`lib/filters.ts:115`) · 앱은 품목 칸에 **쓰지 않습니다**(`forbiddenCols` 에 들어 있고 `buildRowArray` 도 안 씀).
  - 알고 갈 것: 바꾼 뒤 **첫 담기에서 모니터 줄이 전부 "바뀜"** 으로 한 번 세어집니다(지문이 달라져서). `/inventory-migration` 대조는 다음 담기(10분)까지만 어긋나 보입니다.

### 4-5. 덤 — 칩 숫자 바로잡기(앞 설계 ⓑ, 작은 일)

`/model-catalog` 의 `인치 없음 11`·`글자 인치 36` 은 **인치를 아예 안 쓰는 품목**(데스크탑·나스·태블릿PC·빔)까지 셉니다. 실제 할 일은 모니터·노트북 기준 **0건**입니다.
→ 칩 이름을 `인치 비었음 (모니터·노트북)`·`인치가 숫자가 아님 (모니터·노트북)` 으로 바꾸고 그 둘만 품목으로 거릅니다. `겹친 모델`·`앞뒤 공백` 은 **전체 그대로**(시트 `MATCH` 는 품목을 안 가리므로). `lib/inventory/modelCatalogView.ts` 한 파일 — ①단계에 같이 넣습니다.

---

## 5. 화면 흐름

### 5-1. PC — 사전 고치기(`/model-catalog`, ③단계)

1. 왼쪽 메뉴 `재고관리 › 품목항목` → 목록(지금 그대로) + 칩에 `겹친 모델`·`앱에서 고침`·`시트와 다름` 추가
2. 줄 오른쪽 `✎` 또는 겹친 묶음의 `[이 줄로 정하기]`
3. 작은 창: 모델명(읽기 전용) · **인치** · 품목 · 제조사 · **까닭 한 줄** · `[이 모델은 인치 없음]`
   그 아래 회색 글: **"이 모델을 쓰는 기기 n대의 화면크기가 `24인치` → `27인치` 로 보이게 됩니다"**(저장 전에 보여 줌)
4. `[저장]` → 서버가 열쇠·인치를 다시 만들고 검사 → 한 줄 upsert → 목록 그 줄만 갱신 + `앱에서 고침` 배지
5. `+ 새 모델` → 모델명·품목·인치(겹친 열쇠가 이미 있으면 "그 줄을 고치세요"로 안내)
6. 되돌리기 = 같은 창에서 다시 고치기 / `[앱 줄 끄기]`(`state='off'` 가 아니라 줄을 **쓰지 않음** 으로 두는 것은 §7)

### 5-2. PC — 기기 쪽(IT 재고 리스트, 지금 화면 그대로)

`📐 인치를 모르는 기기` 띠 → 모델 묶음 → `[이 모델 인치 등록]` → ③부터는 **앱 표에 한 줄**(구글시트 호출 **1회 → 0회**) → 화면 `🔄 다시 읽기` 하면 바로 채워짐.

### 5-3. 핸드폰(≤640)

보기·검색만(Q3). `/model-catalog` 목록은 `m-cards` 로 접히고 `✎`·`+ 새 모델` 은 숨김. 기기 쪽 띠도 지금처럼 보기만.

---

## 6. 단계 쪼개기 — 끝날 때 무엇이 달라지나 · 되돌리기

| 단계 | 하는 일 | 끝나면 화면이 | 되돌리기 | SQL | 시트 호출 |
|---|---|---|---|---|---|
| **①** 견주기 | 순수 `modelScreen.ts` + `/model-catalog` 아래 **대조 상자**("기기 화면크기 — 지금 값과 앱 계산 견주기") + §4-5 칩 | **아무 화면도 안 바뀜.** 새 상자에 `같음 n · 좋아짐 n · 사라짐 0 · 바뀜 0` 과 예시 20줄 | 상자를 지우면 끝(아무 데도 안 씀) | **0** | **0**(앱 DB 두 표만) |
| **②** 앱이 계산 | `readSource.readFromDb` 에 **한 줄**(`screenOf` 적용) + 스위치 | 앱 DB 를 읽는 화면(`/pc-lifecycle`·`/sales`·현황판·홈 카드·입고·자산 이력 …)의 **인치가 몇 대 더 채워짐**. 그 밖은 그대로 | `SCREEN_FROM_APP = false` **한 줄**(또는 scope 목록에서 이름 하나) | **0** | **0** |
| **③** 앱 사전이 원본 | 새 표 + `/model-catalog` 고치기 + 기기 쪽 `[등록]` 이 앱 표로 + **`ITEM_CATALOG_WRITE_ENABLED = false`** | 사전을 **앱에서** 고칠 수 있게 됨. 시트 '품목항목' 에는 **더 이상 안 씀** | 스위치 둘(`MODEL_DICT_APP_ROWS = false` · 시트 쓰기 다시 `true`). 이미 앱 표에 적은 줄은 남음 | **1블록** | 등록 **1회 → 0회** |
| **④** 거울 끊기 | 담긴 거울을 앱 표로 **한 번 옮기고**(SQL) `MODEL_DICT_USE_MIRROR = false` | 아무 화면도 안 바뀜(값이 같으니까). 담기가 '품목항목' 탭을 안 읽어도 됨 | 스위치 `true` | **1블록**(옮기기 1회) | 담기 **1회 → 0회** |

**스위치는 `lib/inventory/itemCatalogConfig.ts` 한 곳**(지금 `ITEM_CATALOG_WRITE_ENABLED` 옆):

```ts
export const SCREEN_FROM_APP = false;                 // ② — 앱이 화면크기·사양을 계산할지
export const SCREEN_FROM_APP_SCOPES: readonly InventoryReadScope[] = [];  // 비면 어느 화면도 안 바뀜(두 겹)
export const MODEL_DICT_APP_ROWS = false;             // ③ — 앱 표(it_model_screen) 줄을 볼지
export const MODEL_DICT_USE_MIRROR = true;            // ④ — 시트 거울(it_stock_model_screen) 줄을 볼지
export const MODEL_DICT_TABLE = 'it_model_screen';
```

- `InventoryReadScope` 는 `lib/inventory/config.ts` 에서 **타입만** 가져옵니다(`import type` — 그 파일은 안 고칩니다).
- ②는 **이사 M2 가 `readSource.ts` 를 놓은 뒤**에 시작합니다(K9).
- ③은 **Q1 의 답**에 따라 이사 M3(`/` 가 앱 DB) 뒤로 미룹니다.

---

## 7. 위험 · 값이 달라지는 기기를 미리 세는 법

### 7-1. 미리 세는 법 — **구글시트를 한 번도 안 읽고** 됩니다 (①단계 대조 상자)

지금 앱 DB 에는 **① 기기 줄의 지금 화면크기·사양**(`it_stock_assets.screen`·`spec_label` — 시트 수식이 만든 값을 담기가 그대로 담아 둠)과 **② 모델 사전 사본**이 둘 다 있습니다. 그래서 **앱 안에서만** 견줄 수 있습니다.

```
읽기: readStockAssetsFields(['category','sheet_row','asset_id','model','brand','screen','spec_label'],
                            { categories: ['모니터','노트북'] })   // 약 2,000줄 × 좁은 칸
      + readModelDict()
계산: 줄마다 screenOf → diffScreen(지금, 앱계산)
보여 줌: 품목별 { same, gain, loss, change } + 까닭별(sheet_exact / loose_gain / conflict / not_in_dict / item_text)
         + 각 갈래 예시 20줄(자산번호 · 모델명 · 지금 → 앱)
```

**켜기 전 합격선**: `change = 0` · `loss = 0`. 하나라도 있으면 **스위치를 켜지 말고** 그 줄을 먼저 봅니다(거울이 낡았거나 규칙이 틀린 것).
`gain` 은 몇이든 좋습니다 — 그 수가 "이번에 좋아지는 기기 대수"입니다. 켜기 전에 **그중 3대**를 골라 사람이 시트에서 눈으로 확인합니다.

보조 그물 둘: ⓐ `/inventory-migration` 대조가 이미 **DB 사본 ↔ 시트**를 칸마다 견줍니다(거울이 낡으면 거기서 드러남) ⓑ 순수 함수라 Supabase 에서 CSV 로 뽑아 Node 로 같은 계산을 돌려 볼 수 있습니다(저장소 밖 일회 스크립트).

### 7-2. 위험 표

| 위험 | 어떻게 막나 |
|---|---|
| **1,600여 대의 구분 글자가 한꺼번에 바뀜**(현황판·출고 예정·자산 이력·엑셀) | §2-3 5번이 시트와 **같은 줄·같은 글자**를 재현 → `change 0`. 켜기 전에 §7-1 숫자로 확인. 스위치는 화면 하나씩 |
| 거울이 낡음(담기가 실패한 채 오래됨) → 사전이 옛날 값 | 화면 띠 `📦 n분 전 재고 기준`(`lib/inventory/freshness.ts`)이 이미 알려 줌. 대조 상자에도 "사전 담은 때" 한 줄 |
| `loose` 열쇠가 **서로 다른 모델을 하나로 묶음**(예: 모델명이 공백만 다른 두 제품이 진짜 다른 물건) | 인치가 다르면 `conflict` 로 **아무 값도 안 보여 줌**(K5). 같으면 어차피 같은 값 |
| 사전 한 줄을 잘못 고쳐 수백 대가 틀어짐 | 저장 전에 "**기기 n대가 같이 바뀝니다**" + 까닭 필수 + 고친 사람·때가 줄에 남음. 되돌리기 = 다시 고치기(한 줄) |
| 모니터 탭에 섞인 **모니터암 등**이 `(미상)` 이 됨 | §2-3 2번이 지금 글자를 그대로 둠. ③에서 §4-4 측정 뒤 결정 |
| 사전 D칸이 **빈칸**인 줄 → `인치` 라는 이상한 글자 | 지금과 **같게** 재현(Q4) + `/model-catalog` 가 "인치 비었음"으로 모아 보여 줌. 모니터·노트북에는 실측 0줄 |
| **영업웹 숫자가 달라짐** | ①②③에서는 **구조적으로 안 바뀜**(창구는 `listAllAssets` 를 바로 부름 — K7). 창구가 앱 DB 를 읽는 날은 이사 ④의 몫 |
| 전송량(사전을 화면마다 읽음) | 두 표 합쳐 **300줄 남짓·좁은 칸**. 그래도 ② 배포 뒤 `[inventory-read]` 로그로 한 번 보고, 커지면 그때 인스턴스 60초 재사용을 더함 |
| 다른 PC 와 파일이 겹침 | **안 건드리는 파일**: `importFromSheets.ts`·`config.ts`·`readSource.ts`(②까지)·`app/globals.css`·`sheets.ts`(③까지)·`lib/inventory/compare.ts` |

---

## 8. 작업 분해 (서로 겹치지 않게)

### ①단계 — 견주기(SQL 0 · 시트 0)

| 누구 | 할 일 | 건드릴 파일 |
|---|---|---|
| **developer** | 순수 `modelScreen.ts`(buildModelDict·screenOf·diffScreen) + server-only `modelDict.ts`(읽기만) + 액션 `loadScreenCompare` | **새** `lib/inventory/modelScreen.ts` · **새** `lib/inventory/modelDict.ts` · **새** `app/model-catalog/dictActions.ts` |
| **developer** | §4-5 칩 거르기·이름 | `lib/inventory/modelCatalogView.ts` |
| **ui-designer** | 대조 상자(숫자 4개 + 까닭별 + 예시 20줄, 접기), 핸드폰은 숫자만 | **새** `components/modelCatalog/ScreenCompareBox.tsx` · `components/modelCatalog/ModelCatalogPage.tsx` · `components/modelCatalog/modelCatalog.css`(`.mc-` 접두 — `app/globals.css` 안 건드림) |
| **qa-checker** | 타입·빌드 · 순수 파일 import 0 확인 · 구글시트 import 0 확인 · `change/loss` 가 0 인지(배포 화면) · 1920·1280·390 폭 |  |

### ②단계 — 앱이 계산

| 누구 | 할 일 | 건드릴 파일 |
|---|---|---|
| **developer** | `readFromDb` 에 한 줄(`screenOf` 적용 — `fields` 묶음에 `model`·`brand`·`screen`·`spec_label` 이 없으면 **건너뜀**) + 스위치 | `lib/inventory/readSource.ts`(**이사 M2 가 끝난 뒤**) · `lib/inventory/itemCatalogConfig.ts` |
| **qa-checker** | 화면별로 켜 보며 숫자 견주기(현황판 세부구분·출고 예정·입고 📊) · 끄면 예전과 **글자까지 같은지** |  |

### ③단계 — 앱 사전이 원본

| 누구 | 할 일 | 건드릴 파일 |
|---|---|---|
| **db-schema** | §4-2 블록(표 1·색인 1·트리거 1·권한) + `check_applied.sql` 줄 | **새** `supabase/model_screen_schema.sql` · `supabase/README.md` · `supabase/check_applied.sql` |
| **sql-review** | 그 블록 검사("실행 금지"면 사용자에게 안 건넴) | — |
| **developer** | 쓰기(`upsertModelDictRow`) · 액션 · 기기 쪽 `[등록]` 을 앱 표로 · `ITEM_CATALOG_WRITE_ENABLED = false` | `lib/inventory/modelDict.ts` · `app/model-catalog/dictActions.ts` · `components/inventory/ScreenInchFix.tsx` · `app/inventoryScreenActions.ts`(쓰기 액션은 **지우지 않고** 안 부르게) · `lib/inventory/itemCatalogConfig.ts` |
| **ui-designer** | 고치기 창 · 겹친 모델 묶음 · 배지 3종 | `components/modelCatalog/*` |
| **integration-rules** | **시트 쓰기를 끄는 커밋 하나만** 검사(끈 뒤 `itemCatalogSheet.ts` 쓰기 함수를 부르는 곳이 0인지, 읽기도 0회가 되는지) | — |
| **qa-checker** | 표 없을 때(42P01) 띠 · 동시 수정(updated_at) · 핸드폰 숨김 · 설명서 |  |

### ④단계 — 거울 끊기

| 누구 | 할 일 |
|---|---|
| **db-schema + sql-review** | 거울 → 앱 표 **한 번 옮기기** SQL(`insert … select … on conflict (model_key) do nothing`, 인치가 숫자로 읽히는 모니터·노트북 줄만) |
| **developer** | `MODEL_DICT_USE_MIRROR = false` 한 줄 |

설명서(`lib/manual/docs/inventory.ts` 의 `screen-inch` 꼭지)는 ③에서 **같이** 고칩니다 — "시트에 적어요" → "앱 사전에 적어요", `updated` 날짜도.

---

## 9. 하지 않을 것 (범위 밖)

- **구글시트 '품목항목' 탭에 쓰기** — 이 설계의 어느 단계도 쓰지 않습니다. 탭·줄을 **지우지도 않습니다**(T칸 `=IMAGE()` 182줄이 걸려 있고, 기존 1,600여 대가 그 표를 보고 있습니다).
- **영업 확인서 시트 · CS 'IT AS접수' 시트 · works · 영업웹 창구 셋**(`lib/stockExport/*`) — 한 글자도 안 건드립니다.
- **IT재고 기기 줄 쓰기**(`sheets.ts` 쓰기 길·`sheetCellPlan`) — 이사 ③의 몫.
- **업체명(K)·종료일(L) 수식 옮기기** — 2026-12-18 사용자 결정으로 **안 옮김**.
- **PC 구분(A)·VGA(C) 수식** — 이미 `gubunRule.ts` 에 옮겨져 있고 품목항목과 무관.
- **`it_stock_model_screen` 의 모양·담기 코드 바꾸기** — 거울은 거울로(K2).
- **사전 고치기 기록 표(로그)** — 지금은 줄의 `updated_by`·`updated_at`·`why` 로 충분. 필요해지면 그때 따로.
- **주사율(S)·사진(T) 칸** — 앱은 읽지도 쓰지도 않습니다.
- **모델명 자동 바로잡기**(기기 쪽 앞뒤 공백 12줄 지우기) — 사람이 기기 수정 창에서. 앱이 모델명을 몰래 고치지 않습니다.
