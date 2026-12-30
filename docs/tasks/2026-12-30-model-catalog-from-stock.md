# 품목항목 목록을 IT 재고에서 만들기 (/model-catalog 「모델 사전(인치)」 탭)

2026-12-30 기획실(도면우) 설계안 — **설계만. 코드 변경 0 · SQL 0 · 구글시트 호출 0 · Supabase 읽기/쓰기 0**(정적 읽기·grep 만).

**2026-12-30 사용자 답: "추천대로 해줘" — Q1 다섯 품목 전부(인치는 모니터·노트북만) · Q2 재고에 없는 사전 줄은 지우지 않고 기본 숨김(칩으로 보기).**

사용자 요청(2026-12-30, 글자 그대로): "그리고 품목항목에 있는거 시트로 가져온거는 알겠는데 시트가 아니라 it 재고리스트에 갖춰와야하는거야"

**해석(팀장 해석이 맞음 + 한 가지 보탬)**: 지금 「모델 사전(인치)」 탭의 **줄 목록**은 구글시트 '품목항목' 사본(`it_stock_model_screen`, 실측 287줄 — 재고에 없는 모델·겹친 모델 포함) 그대로입니다. 사용자는 **목록 자체를 IT 재고에 실제로 있는 모델들로** 만들기를 원합니다. 다만 **인치 값은 지금처럼 "모델 사전"에서 붙입니다**(사전은 앱 줄 `it_model_dict` 먼저 → 시트 사본). 바뀌는 것은 "어떤 줄을 보여 주나"이지 "인치를 어디서 계산하나"가 아닙니다 — 그래서 IT 재고 리스트·영업웹·재고 현황판에 보이는 인치는 **한 글자도 안 바뀝니다**.

> 이 문서는 앞 설계 셋을 **깨지 않습니다** — `docs/tasks/2026-12-17-item-catalog-to-app.md`(0단계 보기) · `2026-12-18-item-catalog-app-source.md`(③ 앱 사전, 결정 K1~K10) · CLAUDE.md 「품목항목」 절 ④(거울 끊기 준비, SQL 73번). 그쪽 결정(앱 줄 먼저 · 진짜 삭제 없음 · `state='off'` = 인치 없음 · 핸드폰은 고치기 숨김 · `itemCatalogSheet.ts` import 금지)은 전부 그대로입니다.

---

## 0. 맨 위 결정 표 — **본문보다 이 표가 우선**

| # | 정한 것 | 왜 |
|---|---|---|
| **M1** | 「모델 사전(인치)」 탭 맨 위 표 = **IT 재고(`it_stock_assets`, 살아 있는 줄)에 있는 모델**을 (품목, 모델 열쇠)로 묶은 것. 탭 이름은 **`품목 목록`** 으로 바꿈 | 사용자 요청 그대로. 열쇠 = `catalogModelKey(모델)` — `pcModelSpec.ts` 와 같은 묶기(사본 금지) |
| **M2** | 넣는 품목 = **다섯 품목 전부**(모니터·노트북·데스크탑·빔프로젝트·기타주변기기). **인치 칸은 모니터·노트북만**, 나머지는 `-` (← **Q1** 추천안) | 옛 시트 '품목항목'도 데스크탑·빔·나스 줄을 같이 들고 있었음 = 사용자가 말하는 "품목항목"은 모델 목록 전체 |
| **M3** | 센 기기 = **판매·폐기 빼고, 임대중 포함**. 대수 = `창고 n · 임대중 m`(+ `그 밖 k`) — **PC 모델 사양 탭과 같은 규칙·같은 함수** | 두 탭 숫자가 갈라지면 안 됨. 규칙을 `pcModelSpec.ts` 에서 꺼내(export) 같이 씀 |
| **M4** | **조립PC**(제조사 조립·모델이 종류 이름뿐)·**모델명 없는 기기**는 표에서 빼고 맨 아래에 대수만 | PC 모델 사양 탭과 같음(사용자 12-23 "조립PC일 경우에는 표시안해도됨") |
| **M5** | 인치 = **IT 재고 리스트가 실제로 쓰는 계산기 그대로**: `readModelScreenEntries()`(앱 줄 맨 앞) + `derive.deriveScreenInch` · 보이는 인치는 `derive.fillBlankScreen`. **`modelScreen.screenOf`(느슨한 맞추기)는 쓰지 않음** | `derive.ts` 머리 주석의 금지 — screenOf 로 보여 주면 "여기선 24인치인데 기기 저장하면 빈칸"이 생김 |
| **M6** | 인치 옆에 **어디서 왔나** 배지: `앱에서 정함` · `시트에서 옮김`(73번이 넣은 줄) · `인치 없음(앱)` · `시트 사본` · `사전에 없음` · `사전 못 읽음` | 사용자가 ✎ 로 정한 값과 옛 값을 구분해야 고칠지 판단 가능 |
| **M7** | 깃발 셋: ⚠ **새 모델(사전에 인치 없음)** — 모니터·노트북만 · **기기에 다른 인치 n대** — 사전과 다른 인치가 이미 적힌 기기 · **글자가 달라 갈림** — 같은 모델인데 기기마다 사전 인치가 다르게 나옴 | ✎ 를 눌러야 할 줄을 바로 찾게. 둘째 깃발은 "✎ 로 바꿔도 이미 적힌 기기는 안 바뀜"(§8 R2)을 눈에 보이게 |
| **M8** | **모니터암처럼 화면크기 칸에 품목 글자가 든 기기**만 있는 묶음은 '새 모델' 깃발을 안 붙임(`인치 안 씀` 표시). 판정은 `modelScreen.ts` 의 2번 갈래를 **export 해서** 같이 씀 | 안 하면 모니터암 묶음이 "인치 넣어 주세요"로 거짓 경고 |
| **M9** | **재고에 없는 사전 줄**(옛 모델·판매·폐기만 남은 모델)은 **지우지 않고 기본 숨김** → 칩 `재고에 없는 사전 줄 n` 을 누르면 보임 (← **Q2** 추천안) | 반출·회수로 그 모델이 다시 들어오면 인치가 바로 붙어야 함 + "진짜 삭제 없음" 규칙 |
| **M10** | **사전을 못 읽으면 '사전에 없음'으로 보이지 않게** — 인치 칸 `사전 못 읽음` + 빨간 띠, '새 모델' 깃발·숫자 카드는 `-` | "못 읽음 ≠ 없음"(저장소 전체 규칙) |
| **M11** | 지금 탭 내용(옛 시트 사본 표 · `🖊 앱에서 정한 줄` 표 · 겹침/글자 인치/공백 칩)은 **지우지 않고 맨 아래 접기** `📄 옛 시트 사본 그대로 보기` 로 옮김 — **처음 펼칠 때 1번 읽음**. 거울을 끊은(`MODEL_DICT_USE_MIRROR=false`) 뒤 다음 정리 때 없앰 | 73번 전에는 겹친 모델 고르기 도구가 아직 쓸모 있음. 다른 PC 가 만든 기능을 한 번에 없애지 않음 |
| **M12** | `PC 모델 사양` 탭은 **그대로 둠**(합치지 않음). 다만 그 탭의 노트북 `인치`·`사전에 없음` 을 **M5 와 같은 계산기**로 바꿈(작은 일) | 같은 화면 두 탭이 같은 모델에 다른 인치를 보이면 안 됨. 합치면 표가 12칸↑이라 핸드폰에서 못 읽음 |
| **M13** | **SQL 0 · 새 표 0 · 새 환경값 0 · 구글시트 호출 0 · `revalidatePath` 0 · 폴링 0**(열 때 1번 + 🔄 + ✎ 저장 뒤 1번) | CLAUDE.md "SQL 실행 요청 최소화"·전송량 규칙 |
| **M14** | **SQL 73번은 그대로**(고치지 않음 — sql-review 통과본). 새 목록이 73번의 **합격 확인 도구**가 됨: 카드 `시트 사본에서만 오는 인치 n` 이 73번 뒤 **0** 이어야 `MODEL_DICT_USE_MIRROR=false` | §6 |

---

## 0-1. 사용자에게 물을 것 (추천안 먼저 — "추천대로"라고만 답해 주셔도 됩니다)

| # | 물음 | **추천안** | 다른 안 |
|---|---|---|---|
| **Q1** | 품목항목 목록에 **어떤 품목**을 넣을까요? | **다섯 품목 전부**(모니터·노트북·데스크탑·빔프로젝트·기타주변기기). 인치는 모니터·노트북에만 붙고, 조립PC는 지금 PC 탭처럼 빼고 대수만 적어요. CPU·램 같은 PC 사양은 지금처럼 옆 탭 `PC 모델 사양` 에서 봐요 | 인치를 쓰는 **모니터·노트북만**(목록이 짧아지지만 데스크탑·빔 모델은 이 화면에서 안 보여요) |
| **Q2** | IT 재고에는 **없는데 사전에만 남은 모델**(판매·폐기됐거나 예전 모델)은 어떻게 할까요? | **지우지 않고 기본으로 숨겨 둡니다.** 칩 `재고에 없는 사전 줄` 을 누르면 보여요 — 나중에 반출·회수로 그 모델이 다시 들어오면 인치가 바로 붙게 하려고요 | 목록 맨 아래에 회색으로 **늘 보이기** |

---

## 1. 한 줄 목표와 쓰는 사람

- **목표**: 품목항목 화면을 열면 **지금 우리 재고에 있는 모델**이 품목별로 나오고, 모델마다 인치(어디서 왔는지)·대수·구분이 보이며, 인치가 비어 있는 새 모델은 그 자리에서 `✎` 로 넣는다.
- **쓰는 사람**: IT팀원 **PC**(고치기는 PC 만). 핸드폰은 보기·검색만(지금 규칙 그대로).

---

## 2. 기존 코드 재사용·확장 지점

| 쓰는 것 | 파일:함수 | 어떻게 |
|---|---|---|
| 재고 줄 읽기 | `lib/inventory/assetStore.ts readStockAssetsFields(cols, {categories})` | 그대로 부름(`pcSpecActions.ts` 와 같은 방식). 사라진 줄·앱에서 지운 줄(묘비 = `removed_at` 도 찍힘)은 이미 빠짐 |
| 사전(쓰기 길과 같은 모양) | `assetStore.readModelScreenEntries()` | 그대로 — **앱 줄 맨 앞**·앱 표 못 읽으면 `failed`(M10) |
| 앱 줄 목록(배지·✎ 창) | `assetStore.readModelDictRows()` | 그대로 |
| 시트 사본 줄(사전에만 있는 줄 표시용) | `assetStore.readModelScreenRows()` | `MODEL_DICT_USE_MIRROR` 일 때만 |
| 인치 계산 | `derive.deriveScreenInch` · `derive.fillBlankScreen` · `derive.isScreenDerived` | 그대로(0줄 수정) |
| 사전 열쇠 | `derive.ts` 에 **`screenEntryKey(model)` export 추가**(= `sheetMatchKey(tidySpace(model))`) → `deriveScreenInch` 도 이걸 부름 | 출처 배지(앱 줄 `matchKey` 와 견줌)에 같은 열쇠가 필요 — 사본 금지. **동작 변화 0**(Node 대조) |
| 품목 글자 판정(모니터암) | `modelScreen.ts screenOf` 2번 갈래 → **`isItemTextScreen(category, screen)` export** 로 꺼내고 screenOf 가 그걸 부름 | M8. **동작 변화 0** |
| 상태·대수 규칙 | `pcModelSpec.ts` 안의 `parseLocationStatus_` + `INTERNAL_STOCK_STATUSES` 분류 → **`modelCountBucket(category, location, history)` export** · 조립PC 판정 → **`isAssembledPc(model, brand)` export** | M3·M4. `buildPcModelSpec` 이 두 함수를 부르게만 — **결과 글자까지 같음**(Node 대조). PC 탭은 비고를 `''` 로 넘김(지금과 같음 — 비고는 모니터 갈래에서만 쓰이므로 PC 숫자는 안 바뀜) |
| 구분 글자 | `gubunLabel.ts gubunLabelOf` | 그대로(IT 재고 리스트 `구분` 칸과 같은 함수) |
| 묶음 열쇠·검색 | `itemCatalog.catalogModelKey` · `modelCatalogView.searchText` | 그대로 |
| 품목 차례 | `lib/types.ts CATEGORIES` | 그대로 |
| 고치기 창 | `components/modelCatalog/ModelDictDialog.tsx` · `app/model-catalog/dictActions.ts saveModelDict` | **그대로**(창 안내 글 한 줄만 고침 — §8 R2) |
| 견주기 상자 | `ScreenCompareBox.tsx` | 그대로(목록 아래로 자리만) |

**새로 만드는 것**(겹치지 않게 셋만):
- `lib/inventory/modelStockList.ts` — 순수 계산 `buildStockModelList(...)`(import 는 순수 함수뿐 → `node --experimental-strip-types` 로 바로 시험).
- `app/model-catalog/stockListActions.ts` — 서버 액션 `loadStockModelList()`(첫 줄 `requireUser` + 같은 사이트).
- `components/modelCatalog/StockModelList.tsx` — 새 탭 본문.

---

## 3. 화면 틀

### 3-1. PC (1920·1280)

```
[ 품목 목록 ]  [ PC 모델 사양 ]
┌ 안내(보라 상자) ──────────────────────────────────────────────┐
│ 지금 IT 재고에 있는 기기를 모델마다 모았어요(판매·폐기 빼고, 임대중 포함).     │
│ 인치는 모델 사전에서 붙여요 — ✎ 로 고치면 앱에만 저장돼요(구글시트 안 씀).    │
└────────────────────────────────────────────────────────────────┘
[재고 모델 412] [⚠ 인치 없는 새 모델 3] [기기에 다른 인치 2모델] [🖊 앱에서 정함 9] [재고에 없는 사전 줄 118] [시트 사본에서만 오는 인치 180]
[ 품목·모델명·제조사 검색      ] [🔄 다시 읽기] [＋ 새 모델]
품목: (전체 412) (모니터 160) (노트북 95) (데스크탑 120) (빔프로젝트 12) (기타주변기기 25)
보기: (전부) (⚠ 새 모델 3) (다른 인치 2) (🖊 앱에서 정함 9) (시트 사본 180 — 거울 켜진 동안만) (📕 재고에 없는 사전 줄 118)
412줄
┌품목──┬모델명─────────┬제조사┬구분──────┬인치───────────────┬대수──────────────┬표시────────────┬✎┐
│모니터│24MK430H      │LG    │24인치    │24인치 [앱에서 정함]│창고 12 · 임대중 40│                │✎│
│모니터│S24A336       │삼성  │          │-  [사전에 없음]    │창고 3 · 임대중 0  │⚠ 새 모델       │✎│
│노트북│NT551XDA      │삼성  │I5일사노  │15.6인치 [시트 사본]│창고 2 · 임대중 7  │기기에 다른 인치 1│✎│
│데스크탑│ProDesk 400 G6│HP   │I5구사데  │-                  │창고 5 · 임대중 22 │                │  │
└──────┴──────────────┴──────┴──────────┴───────────────────┴──────────────────┴────────────────┴──┘
[더 보기 (n줄 남음)]
조립PC·모델명 없는 기기 n대 · 판매·폐기 n대는 세지 않았어요.
▸ 앱이 계산한 인치와 지금 값 견주기   (ScreenCompareBox — 그대로)
▸ 📄 옛 시트 사본 그대로 보기 (287줄 · 하루 한 번 담는 사본 / 거울 끊으면 "멈춘 사본")
     └ 펼치면 지금 화면(🖊 앱에서 정한 줄 표 · 숫자 카드 · 겹침/글자 인치/공백 칩 · 시트 사본 표) 그대로
```

- 숫자는 그림 설명용 어림 — 실제 수는 배포 뒤.
- 마지막 카드는 **거울이 켜져 있을 때만** `시트 사본에서만 오는 인치 n`, 꺼지면 `뺀 기기 n대`(조립PC·모델명 없음·판매·폐기 합).
- `재고에 없는 사전 줄` 칩을 누르면 표가 **다른 칸**으로 바뀜: `출처 | 품목 | 모델명 | 제조사 | 인치 | 시트 줄 수 | ✎`(대수 칸 없음). 다른 칩을 누르면 원래 표로.
- `✎` 는 **모니터·노트북 줄에만**(사전이 그 둘만 씀 — 지금 규칙). 누르면 지금 `ModelDictDialog` 가 그대로 열림(§4-5 미리 채움).
- 정렬: 품목(`CATEGORIES` 차례) → 제조사 → 모델명(PC 탭과 같음). 한 번에 200줄 + `더 보기`.

### 3-2. 핸드폰 (390)

- 표는 `m-cards`: 모델명 `title` · 품목 `badge` · 인치·제조사·구분 `inline` · 대수 `sub` · 표시 `sub` · ✎ `hide`.
- 칩 두 줄(품목·보기)은 `MobileFilterRows` 로 감쌈 → "⚙︎ 필터 · n개 적용".
- `＋ 새 모델`·`✎` 는 `.mc-pc-only` + `data-m="hide"` 두 겹(지금과 같음). 숫자 카드 2칸.

### 3-3. 화면 흐름 (5단계)

1. 왼쪽 메뉴 `재고관리 › 품목항목` → `품목 목록` 탭이 열리며 1번 읽음(앱 DB 만).
2. 품목 칩(예: 모니터)·검색으로 좁힘.
3. 보기 칩 `⚠ 새 모델` → 인치가 없는 재고 모델만.
4. 줄 `✎` → 창에 모델명·품목·제조사가 미리 채워짐 → 인치 적고 `저장`(앱 사전에만).
5. 창을 닫으면 목록을 **1번만** 다시 읽어 그 줄이 `24인치 [앱에서 정함]` 으로 바뀜. (IT 재고 리스트에서는 그 화면 🔄 뒤 빈 칸 기기만 채워짐 — 창 안내 글에 적음.)

---

## 4. 계산 규칙 (`lib/inventory/modelStockList.ts` — 순수)

### 4-1. 입력

```ts
type StockModelInputRow = {
  category: string; model: string; brand: string; location: string;
  screen: string; specLabel: string; gubunCode: string; subItem: string;
  history: string;          // 모니터만 채워 옴(나머지는 '')
};
buildStockModelList(
  rows: StockModelInputRow[],
  entries: ModelScreenEntry[] | null,   // null = 사전 못 읽음(M10)
  appRows: ModelDictRow[],              // 출처 배지·사전에만 있는 줄
  mirrorRows: {modelRaw,item,maker,screen,sheetRow}[], // 거울 꺼짐이면 []
  opts: { mirrorOn: boolean },
): StockModelListResult
```

### 4-2. 기기 한 대 (위에서부터)

1. 품목이 `CATEGORIES` 밖이면 건너뜀.
2. `modelCountBucket(category, location, history)` → `판매|폐기` 면 `excludedSoldOut += 1`, 건너뜀. 그 밖은 `stock`(내부재고 = `INTERNAL_STOCK_STATUSES`) / `rented`(임대중) / `other`.
3. 노트북·데스크탑이고 `isAssembledPc(model, brand)` 면 `excludedAssembled += 1`, 건너뜀. 그 밖 품목은 모델이 비었거나 `isGenericModel`(예: 모델 칸이 `모니터`)이면 `excludedNoModel += 1`, 건너뜀.
4. 묶음 열쇠 `${category}|${catalogModelKey(model)}`.
5. 모니터·노트북(`isScreenDerived`)만:
   - `dictInch = entries ? deriveScreenInch(model, entries) : ''`
   - 보이는 인치 `shown = (entries && fillBlankScreen(기기, entries)?.screen) || 저장된 screen`(`'-'`·빈 칸은 `''`) — IT 재고 리스트가 보여 주는 글자와 같음.
   - `itemText = isItemTextScreen(category, 저장된 screen)`.
6. 구분 `gubunLabelOf({category, gubunCode, specLabel, model, screen: shown, subItem}).text`.

### 4-3. 묶음 → 한 줄 (`StockModelLine` — 브라우저로 가는 칸, **칸 이름을 적어 옮겨 담음, 펼치기 금지**)

| 칸 | 값 |
|---|---|
| `id` | 묶음 열쇠 |
| `category` · `model` · `brand` · `gubun` | 가장 많은 글자(동률이면 가나다 앞) — `pcModelSpec.mode` 와 같은 규칙(그 함수도 export 해서 씀) |
| `inch` | 모니터·노트북: `dictInch` 중 가장 많은 것(`''` = 없음). 그 밖 품목: `''` |
| `inchFrom` | 모니터·노트북만, 위에서부터: 사전 못 읽음 → `unknown` · 앱 줄 중 `matchKey === screenEntryKey(대표 모델)` 이 있고 `state='off'` → `app_off` · 있고 `use` → `created_by === '시트 옮기기'` 면 `app_moved` 아니면 `app` · `inch !== ''` → `sheet` · 그 밖 → `none`. 다른 품목은 `na` |
| `inchSplit` | 묶음 안 기기들의 `dictInch` 가 두 가지 이상(글자 변형 — NFKC·전각 등) |
| `inchDiff` | `inch !== ''` 일 때, `shown` 이 비지 않고 `itemText` 아니고 `shown !== inch` 인 기기 수 |
| `itemText` | 품목 글자 기기 수 |
| `stock`·`rented`·`other`·`total` | 대수 |
| `flags.newModel` | 모니터·노트북 · `inchFrom === 'none'` · `itemText < total` |
| `flags.diff` | `inchDiff > 0` |
| `flags.app` | `inchFrom` 이 `app`·`app_off` |

**브라우저로 안 가는 것**: 자산번호·시리얼·위치·비고·업체명·구입처·금액 — 모은 글자·숫자뿐(PC 탭과 같은 약속).

### 4-4. 사전에만 있는 줄 (`DictOnlyLine`)

- 후보 = 앱 줄(`appRows`) + 거울 줄(`mirrorRows`, 거울 켜짐일 때만).
- **재고 모델 열쇠 집합**(4-2 에서 센 기기의 `catalogModelKey`, 품목 무관)에 `catalogModelKey(modelRaw)` 가 없으면 이 목록.
- 같은 열쇠는 한 줄로: 앱 줄이 있으면 출처 `app`/`app_moved`/`app_off`, 없으면 `sheet`(+ `sheetRows` = 거울 줄 수).
- 인치 = 모니터·노트북이면 `deriveScreenInch(modelRaw, entries)`(쓰기 길과 같은 답), 그 밖 `''`.
- ✎ 미리 채움: 앱 줄이 있으면 그 줄, 거울 줄이면 `decidedFrom = 가장 위 sheetRow`(지금 `openEditLine` 과 같음).

### 4-5. ✎ 미리 채움(재고 줄)

`seed = { model: 줄.model, item: 줄.category, maker: 줄.brand, inch: 줄.inch 에서 '인치' 뗀 숫자(없으면 ''), decidedFrom: null }`, `appRow = appRows.find(r => r.modelKey === catalogModelKey(줄.model)) ?? null`. 서버(`saveModelDictRow`)가 열쇠·인치·품목을 다시 만들고 검사하므로 화면 값을 믿지 않음(지금 그대로).

### 4-6. 숫자

`lines.length` · `newModel` 줄 수 · `diff` 줄 수 · `app` 줄 수 · `dictOnly.length` · 거울 켜짐이면 `inchFrom==='sheet'` 줄 수 · `excludedAssembled`·`excludedNoModel`·`excludedSoldOut`. 품목 칩 숫자는 화면이 `lines` 로 셈(서버 질의 0).

---

## 5. 데이터 설계

- **새 표·새 칸·SQL 0.** 보안 모델 변화 없음(읽는 표는 모두 RLS 켜고 정책 없음 · service_role 서버 전용).
- 서버 액션 `loadStockModelList()` 한 번에(전부 `Promise.all`):
  1. `readStockAssetsFields(['category','model','brand','location','screen','spec_label','gubun_code','sub_item'], {categories:['노트북','데스크탑','빔프로젝트','기타주변기기']})`
  2. `readStockAssetsFields([...같은 칸, 'history'], {categories:['모니터']})` — 비고는 **모니터만**(파손 메모가 상태를 `기타` 로 바꾸는 갈래가 모니터에만 있음 — IT 재고 리스트 상태와 같게)
  3. `readModelScreenEntries()` · 4. `readModelDictRows()` · 5. 거울 켜짐이면 `readModelScreenRows()`
- 돌려주는 값: `lines` · `dictOnly` · 숫자 · `dictFailed` · `mirrorOn` · `appRows`·`appNoTable`·`appOff`(✎ 창이 씀 — `loadModelDictRows` 와 같은 모양).
- 오류: Supabase 오류 글(message·details)은 화면에 안 냄 — code 로 갈라 고정 문구. 사전 읽기만 실패하면 목록은 보여 주고 `dictFailed`(M10).
- 로그 `[model-catalog-stock] code=ok assets=n models=m dictOnly=k ms=` — 모델명·사람 이름 금지.
- **전송량 어림**: 재고 약 2,900줄 × 짧은 8칸 + 모니터 비고 → Supabase 에서 한 번 열 때 약 0.5~0.7MB(IT 재고 리스트 한 번 여는 것보다 작음). 브라우저로는 모델 400여 줄 + 사전에만 있는 줄 100~200줄 ≈ 100KB. 열 때 1번 + 🔄 + ✎ 저장 뒤 1번 — **폴링 없음**.
- 옛 시트 사본 접기(M11)는 **펼칠 때만** 지금 액션(`loadModelCatalog`·`loadModelDictRows`)을 부름 → 처음 열 때 읽기는 지금보다 늘지 않음(지금은 그 둘을 늘 부름).

---

## 6. SQL 73번·스위치와의 관계

- **73번은 여전히 필요합니다.** 새 목록은 "어떤 줄을 보여 주나"만 바꾸고, 기존 모델의 **인치 값은 아직 거울(시트 사본)에 들어 있습니다.** 73번 없이 `MODEL_DICT_USE_MIRROR=false` 로 끄면 인치·모니터 사양·구분이 대량으로 사라지는 것은 그대로(CLAUDE.md ④ 경고).
- **73번은 고치지 않습니다**(재고 모델만 옮기게 좁히지 않음). 재고에 없는 모니터·노트북 줄을 옮겨 두는 것은 해가 없고, 반출·회수로 그 모델이 다시 들어올 때 인치가 바로 붙습니다. 고치면 sql-review 를 다시 받아야 함.
- **새 목록이 73번의 합격 확인 도구가 됩니다**: 카드 `시트 사본에서만 오는 인치 n`(재고 모니터·노트북 중 인치가 앱 줄이 아닌 거울에서만 오는 모델 수).
  - 73번 **전**: 대부분의 모델이 여기 셈(정상).
  - 73번 **뒤**: **0** 이어야 함(73번이 건너뛰는 글자 인치·범위 밖 줄은 원래부터 `deriveScreenInch` 가 `''` 를 돌려 `사전에 없음` 이므로 이 카드에 안 셈). **0 이 아니면** 그 모델들은 73번이 못 옮긴 것(예: 시트 품목 칸이 모니터·노트북이 아닌 줄) — 보기 칩 `시트 사본` 으로 그 줄만 추려 `✎` 로 넣은 뒤 끔.
  - 덤: 위 줄 인치가 글자이고 아래 줄만 숫자인 모델은 73번 뒤 `사전에 없음` → `시트에서 옮김` 으로 **좋아짐**(사라지는 쪽이 아님).
- 차례(추천):
  1. 이 목록 배포(SQL 0 — 73번 전에도 그대로 돎)
  2. 팀장이 사용자에게 73번 블록 건넴(이미 준비·검사 끝 — 새로 만들 SQL 없음)
  3. 목록 카드 `시트 사본에서만 오는 인치` **0** + `앱 계산 대조` 사라짐 0·바뀜 0 확인
  4. `MODEL_DICT_USE_MIRROR=false` 한 줄 커밋(④ "끄는 커밋에서 같이 할 일" 목록 그대로) — 그때 카드가 `뺀 기기 n대` 로 바뀌고, 옛 시트 사본 접기는 "멈춘 사본"이 됨
  5. 다음 정리 때 옛 시트 사본 접기 삭제
- 스위치 영향: `MODEL_DICT_APP_ROWS=false`(비상 끄기)면 앱 줄 0 → 출처 배지는 `sheet`/`none` 만, ✎·＋ 는 지금처럼 "꺼져 있어요" 안내. 새 스위치는 **안 만듦**(되돌리기 = 탭 본문을 옛 내용으로 돌리는 커밋 하나 — 쓰기가 없어 데이터 영향 0).

---

## 7. 작업 분해 (서로 겹치지 않게)

**중간~큰 일 — 하루~이틀**(새 파일 3 + 작은 수정 8). 바깥(구글시트·네이버·카톡)에 쓰는 코드 변화 0 → **integration-rules 불필요**. 새 SQL 0 → **db-schema·sql-review 불필요**.

| 담당 | 할 일 | 건드릴 파일 |
|---|---|---|
| **ui-designer** | §3 틀을 CSS 로: 출처 배지 색 5가지(`.mc-src-app`·`-moved`·`-off`·`-sheet`·`-none`/`-unknown`), 깃발 태그(기존 `.mc-tag-w` 재사용), 보기 칩 두 줄 간격, 접기 상자(`.mc-fold` — `.mc-sc` 와 같은 결), 1280 에서 8칸 표 폭(모델명·표시 칸만 줄바꿈), 핸드폰 `m-cards` 역할표(§3-2)를 developer 에게 넘김 | `components/modelCatalog/modelCatalog.css` **만**(접두 `.mc-` — `app/globals.css` 금지) |
| **developer** | ① 순수 `modelStockList.ts`(§4) ② 액션 `stockListActions.ts`(§5) ③ 화면 `StockModelList.tsx`(§3 — 클래스·역할은 ui-designer 표대로) ④ `ModelCatalogPage.tsx`: 첫 탭 이름 `품목 목록` · 본문 = `StockModelList` · 지금 본문(안내·카드·앱 줄 표·칩·시트 사본 표)은 `<details>` 접기로 옮기고 **처음 펼칠 때** `load()`(M11) · `ScreenCompareBox` 는 목록 아래 ⑤ export 셋: `derive.screenEntryKey`, `modelScreen.isItemTextScreen`, `pcModelSpec.modelCountBucket`·`isAssembledPc`·`mode` — **부르던 곳이 새 함수를 부르게만, 동작 변화 0** ⑥ `pcSpecActions.ts`: 노트북 `inch`·`inDict` 를 M5 계산기로(`readModelScreenEntries` + `fillBlankScreen`/`deriveScreenInch` — `pcModelSpec.ts` 입력 모양은 안 바꾸고 액션에서 `screen` 을 보이는 값으로, `dictKeys` 대신 "사전 인치가 나오는 모델" 집합) ⑦ `ModelDictDialog.tsx` 안내 글 한 줄(§8 R2) ⑧ 설명서 `lib/manual/docs/inventory.ts` `model-catalog` 꼭지 다시 쓰기 + `updated` · `lib/releases.ts` 맨 위 한 줄 | `lib/inventory/modelStockList.ts`(새) · `app/model-catalog/stockListActions.ts`(새) · `components/modelCatalog/StockModelList.tsx`(새) · `components/modelCatalog/ModelCatalogPage.tsx` · `lib/inventory/derive.ts`(export 1) · `lib/inventory/modelScreen.ts`(export 1) · `lib/inventory/pcModelSpec.ts`(export 3) · `app/model-catalog/pcSpecActions.ts` · `components/modelCatalog/ModelDictDialog.tsx`(글 한 줄) · `lib/manual/docs/inventory.ts` · `lib/releases.ts` |
| **qa-checker** | tsc·`npm run build` · **Node 대조 넷**: ⓐ `deriveScreenInch` 가 export 전·후 같은 답(가짜 사전 30가지) ⓑ `screenOf` 전·후 같은 답 ⓒ `buildPcModelSpec` 전·후 결과 글자까지 같음 ⓓ `buildStockModelList` 가짜 줄 시험(판매·폐기 빠짐 · 조립PC 빠짐 · 모니터 파손 메모 → `other` · 모니터암 → 새 모델 아님 · 사전 못 읽음 → `unknown`·새 모델 0 · 앱 off → `app_off` · 73번 줄 → `app_moved` · 글자 변형 → `inchSplit` · 재고에 없는 사전 줄) · **금지 검사**: `itemCatalogSheet` import 0 · `revalidatePath`·`setInterval` 0 · 새 select 에 `history` 는 모니터 질의에만 · 브라우저 타입에 자산번호·시리얼·위치·비고 칸 0 · 오류 글 그대로 내보내기 0 · **화면**: 1920·1280·390(로그인 켜짐 → 사람이 로그인해 둔 점검용 크롬 창에 붙어 보기만, 쓰는 단추 안 누름) — 넘침·잘림·핸드폰 카드 빠짐 · 설명서·릴리스 글이 화면과 맞는지 | (읽기·검사만) |
| 팀장 | diff 직접 보기 · CLAUDE.md 「품목항목」 절에 이 단계 한 문단 · 커밋 본문 `투입:` · 배포 뒤 숫자 보고 | `CLAUDE.md` |

순서: ui-designer(§3 표·CSS) → developer(①~⑧) → qa-checker → 배포 → (사용자) 73번 → 카드 0 확인 → 거울 끄기 커밋(별도).

---

## 8. 위험·알고 감

| # | 위험 | 막는 것 |
|---|---|---|
| R1 | 두 탭·IT 재고 리스트와 **숫자가 갈라짐** | 대수 규칙·조립PC·구분·인치 계산을 **같은 함수**로(§2 export). 모니터는 비고까지 읽어 상태가 IT 재고 리스트와 같음. PC 탭 인치도 같은 계산기로(M12) |
| R2 | ✎ 로 인치를 **바꿔도 이미 인치가 적힌 기기는 안 바뀜**(읽을 때 보정은 빈 칸만 채움 — `derive.ts` 규칙). 지금 창 안내 "기기의 화면크기가 같이 바뀌어요"가 반만 맞음 | 목록 깃발 `기기에 다른 인치 n대`로 보이게 + 창 안내를 "인치가 **비어 있는** 기기는 바로 채워지고, 이미 인치가 적힌 기기는 그대로예요"로. 이미 적힌 값을 맞추는 단추는 **이번에 안 만듦**(§9) |
| R3 | 사전 읽기 실패를 "새 모델"로 오해 | M10 — `unknown` 배지·빨간 띠·깃발·카드 숫자 끔 |
| R4 | 모니터암 같은 기기가 "인치 넣어 주세요"로 뜸 | M8 `isItemTextScreen`. 그래도 뜨면 ✎ → `이 모델은 인치 없음` 체크(지금 있는 길) |
| R5 | 같은 모델인데 글자가 조금 달라(전각·NFKC) **일부 기기만 인치가 붙음**(묶기는 느슨한 열쇠, 쓰기 길은 소문자만 무시) | `inchSplit` 깃발. 고치는 길 = 그 기기 모델명을 기기 수정 창에서 맞추기(앞 설계 ⓔ 와 같은 방향) |
| R6 | 거울을 73번 **전에** 끄면 목록이 "새 모델"로 뒤덮임 | 카드 `시트 사본에서만 오는 인치` 0 확인을 끄는 커밋의 조건으로(§6) |
| R7 | 옛 시트 사본 표가 접힌 채 남아 "아직 시트를 쓰나?" 오해 | 접기 제목에 "옛 사본 — 인치 계산은 위 목록과 같아요" · 거울 끈 뒤 다음 정리 때 삭제 |
| R8 | 다른 PC 의 결정 깨짐 | 앱 줄 먼저(`readModelScreenEntries` 그대로) · 진짜 삭제 없음(쓰기 코드 0 — ✎ 는 지금 창 그대로) · `state='off'` 를 `인치 없음(앱)` 으로 표시 · 핸드폰 고치기 숨김 두 겹 · `itemCatalogSheet` import 0 |
| R9 | 전송량 | 필요한 칸만·비고는 모니터만·열 때 1번(폴링 0) — 0.5~0.7MB/회 |
| R10 | 다른 기획(재고 현황판 다시 짜기)과 파일 겹침 | 이 작업은 `components/inventoryStatus/*`·`docs/tasks/2026-12-30-inventory-status-stocktake.md` **안 건드림**. `derive.ts`·`pcModelSpec.ts`·`modelScreen.ts` 는 export 추가뿐이라 겹쳐도 합치기 쉬움 — 그래도 **같은 날 같은 파일을 다른 PC 가 고치는지** pull 로 먼저 확인 |

---

## 9. 하지 않을 것 (범위 밖)

- **이미 인치가 적힌 기기 값을 사전에 맞춰 고쳐 쓰는 단추**(앱 DB 쓰기·사용자 승인이 필요 — 원하면 다음에 "이 모델 기기 인치 맞추기").
- 두 탭 합치기(PC 사양을 품목 목록 한 표에) · `품목 목록` 줄에서 `PC 모델 사양` 탭으로 바로 가는 링크.
- 73번 SQL 고치기 · 거울 끄기 커밋(별도 — §6 차례).
- 데스크탑·빔·기타주변기기에 인치 넣기(사전은 모니터·노트북만 — `isItemCatalogCategory` 그대로).
- 사전 줄 진짜 지우기 · 품목항목 구글시트에 쓰기 · 엑셀 내려받기 · 모델별 사진·주사율(시트 S·T 칸 — 앞 설계 Q2 "시트에 그대로").
- 재고 현황판·IT 재고 리스트 화면 변경.
