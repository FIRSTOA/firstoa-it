# 재고 리스트 '구분' 칸 · 품목항목 PC 모델 사양 · 확인서 출고 사양 = 그 자산번호의 사양 + 모델명 (구분)

2026-12-23 기획실(도면우) 설계안 — **설계만. 코드 변경 0 · SQL 0 · 구글시트·Supabase 호출 0**(정적 읽기·grep 만).

사용자 요청(2026-12-23, 붙여 넣은 글 그대로 세 덩이로 나눔):

| # | 요청 | 이 문서의 조각 |
|---|---|---|
| ① | "재고리스트의 구분열 추가(I5일사노인지 이런구분값)" | **조각 A** — IT 재고 리스트(`/`)에 '구분' 칸 |
| ② | "품목항목에서는 스펙까지 표시 · 재고리스트에 있는 장비의 데스크탑이랑 노트북의 모델에서 CPU, RAM, SSD, HDD / 인치 · 조립PC일 경우에는 너무 많아서 표시안해도됨" | **조각 B** — `/model-catalog` 에 'PC 모델 사양' 보기 |
| ③ | "확인서에 나갈때는 요청과같음이 아니라 그 자산번호의 출고사양기재되게 · 모델명 옆에는 가로()하고 구분값이 표시될수있도록" | **조각 C** — 영업 확인서 출력 종이 |

> **크기**: 전체는 중간(세 조각, 따로 커밋 가능). **조각 A 는 작은 일**(팀장 직접 + qa-checker 로 충분).
> **바깥에 쓰는 것 0** — 구글시트·네이버·카톡·works·영업웹 어디에도 안 씀. **SQL 0 · 새 칸 0 · 새 환경값 0.** → integration-rules·sql-review·db-schema 불필요.

---

> **사용자 답(2026-12-23): "추천대로 해줘" — Q1~Q4 전부 추천안.** (Q1 종이에 `(구분)` 넣음·모니터 `(27인치)` · Q2 못 찾으면 빈칸 + 주황 알림 · Q3 판매·폐기만 빼고 임대중까지 · Q4 모니터 화면크기·기타 세부 품목·빔 빈칸, 엑셀 내려받기에도)
> 공용 함수 `lib/inventory/gubunLabel.ts` 는 팀장이 먼저 만듦 — `gubunLabelOf(asset) → {text, kind}` · `gubunSuffix(model, gubun) → ' (I5일사노)' | ''`(설계의 withGubunSuffix).

## 0. 사용자에게 물을 것 (추천안을 먼저 적었습니다 — "추천대로"라고만 답해 주셔도 됩니다)

| # | 물음 | **추천안** | 왜 묻나 |
|---|---|---|---|
| **Q1** | 확인서 **종이**의 출고 모델명 뒤에 `(I5일사노)` 를 붙이면 **고객도 그 글자를 봅니다**(고객이 서명하는 종이). 구분 글자에는 등급(고·일)·용도(사무·설계)가 들어 있어요. 그대로 넣을까요? | **네, 요청하신 대로 넣습니다** — 납품 확인서 '출고시 기재사항' 모델명 칸 · 교체 확인서 '교체 후' 모델 칸 · 뒤에 붙는 '추가 출고 기기' 장. **모니터는 `(27인치)`·`(27인치 높이조절)`** 처럼 화면크기를 붙입니다. 영업이 적은 **왼쪽 요청 칸은 안 건드립니다.** (괄호는 **종이에만** — 재고 리스트는 따로 '구분' 칸으로 이해했습니다) | 한 번 나간 종이는 못 되돌립니다. 영업이 이미 조립PC 모델에 `A5고사데` 처럼 적어 보내는 경우가 있어 처음 보는 글자는 아닐 수 있지만, 고객 눈에 "일반 사무"·"고급 설계" 같은 뜻이 보이는 건 확인받고 싶습니다. 대안 = ② PC 만(모니터는 안 붙임) / ③ 우리 상세 화면에만 보이고 종이엔 안 넣음 |
| **Q2** | 적은 자산번호가 **IT재고에 없거나**, 있어도 **사양 글자를 못 읽으면**(사양 칸이 빈 조립PC 등) 출고 사양 칸에 무엇을 찍을까요? | **빈칸으로 두고**(손으로 적기) 출력 창 위에 주황 알림 "**n대는 IT재고에서 사양을 못 찾았어요 — 상세에서 사양을 적어 주세요**" | "요청과 같음"은 **확인하지 않은 값을 '같다'고 적는 글**이라 요청하신 취지와 맞지 않습니다. 대안 = 예전처럼 '요청과 같음' 그대로(그 경우만) |
| **Q3** | 품목항목 'PC 모델 사양'에 **어떤 기기까지** 셀까요? | **판매·폐기만 빼고 임대 나간 기기까지 전부** — 대수는 "창고 n · 임대중 m" 으로 나눠 보여 줍니다(그 모델로 우리가 가진 사양 종류가 다 보이게) | 창고 재고만 세면 지금 창고에 없는 모델·사양은 안 보입니다. 대안 = 창고 재고(상품화완료·상품화준비중)만 |
| **Q4** | 재고 리스트 '구분' 칸에 **노트북·데스크탑 말고** 다른 품목은 무엇을 적을까요? | **모니터 = 화면크기(+부가기능)** `27인치 높이조절`(재고 현황판 세부 구분과 같은 글자) · **기타주변기기 = 세부 품목**(나스·마우스 …) · **빔프로젝트 = 빈칸**. 엑셀 **내려받기**에도 '구분' 칸을 하나 더 넣습니다 | 모니터에는 `I5일사노` 같은 코드가 없습니다. 대안 = 노트북·데스크탑만 채우고 나머지는 빈칸 |

---

## 0-1. 결정 표 — **본문보다 이 표가 우선입니다**

### 공통

| # | 정한 것 | 왜 |
|---|---|---|
| **G1** | 구분 글자를 만드는 곳은 **새 순수 파일 `lib/inventory/gubunLabel.ts` 한 곳**. 재고 리스트 칸 · 자산 상세 창 · 엑셀 · 품목항목 PC 사양 · 확인서 괄호가 **모두 이 함수**를 부릅니다(사본 금지) | 같은 기기가 화면마다 다른 구분으로 보이면 안 됩니다 |
| **G2** | 구분을 **다시 계산하지 않습니다** — 노트북·데스크탑은 앱 DB 에 **저장된 `gubun_code`** 를 그대로(쓰기 때 `derive.deriveGubun` 이 채운 값 · 그 전 줄은 담기가 시트 A 에서 옮긴 값), 모니터는 `assetWhat.whatOf().detailCode`(= `bucketOf` 와 같은 글자), 기타주변기기는 `subItem`, 빔은 `''` | 구분 규칙 원본은 `gubunRule.ts` 하나. 화면에서 따로 계산하면 저장값과 갈라집니다 |
| **G3** | PC 인데 구분이 **코드 꼴이 아니면**(빈칸·`확인필요`·`I5 확인필요`·`#VALUE!`) 판정은 `gubunRule.isGubunCode` 한 곳 → 화면엔 흐린 `구분 없음`, 종이엔 **괄호를 안 붙임** | 틀린 글자가 고객 종이에 나가지 않게 |
| **G4** | **SQL 0 · 새 칸 0 · 새 표 0 · 새 환경값 0 · 구글시트 읽기/쓰기 0 · 카톡·네이버·works 0 · 영업웹 창구 diff 0**. 앱 DB 는 **읽기만** | "SQL 실행 요청 최대한 줄이기"·"시트 끊기" 결정 그대로 |

### 조각 A — IT 재고 리스트 '구분' 칸

| # | 정한 것 | 왜 |
|---|---|---|
| **G5** | '구분' 칸 = **모델명 바로 뒤**(초안 — ui-designer 가 1280 폭 실측 뒤 옮길 수 있음), 줄바꿈 없음, 핸드폰 카드는 `data-m="inline"`(제목 아래 "브랜드 · 모델명 · I5일사노" 한 줄) | 확인서 종이 "모델명 (구분)" 과 같은 차례로 읽힘 |
| **G6** | **추가 읽기 0** — `Asset.gubunCode`·`specLabel`·`screen`·`subItem` 은 이미 목록 칸 묶음(`lib/inventory/config.ts STOCK_READ_SETS.list` 의 `gubun_code`·`spec_label`·`screen`·`sub_item`)에 들어 있습니다 | 전송량·Supabase 질의 늘지 않음 |
| **G7** | 자산 상세 창(`AssetDetailModal`)에 `구분` 한 줄 · 엑셀 **내려받기**에만 `구분` 칸(**템플릿·올리기는 그대로** — 구분은 사람이 적는 값이 아님, 2026-12-03 사용자 결정 "구분코드를 사람이 적는 칸은 만들지 말 것") | 지금 상세 창·엑셀 어디에도 구분이 없습니다 |
| **G8** | 사양 칸의 `사무용`·`설계용` 꼬리표는 **그대로 둡니다**(구분 칸과 겹쳐 보여도 이번엔 안 지움) | 범위를 넓히지 않음 |

### 조각 B — 품목항목 'PC 모델 사양'

| # | 정한 것 | 왜 |
|---|---|---|
| **G9** | 근거 = **앱 DB `it_stock_assets` 의 노트북·데스크탑 줄 사양(B) 글자**. 구글시트 '품목항목' 탭의 G~K 칸(CPU·세대·RAM·SSD·HDD)은 **안 읽습니다** | 그 칸들은 담기가 안 옮기고(사본 `it_stock_model_screen` 에 칸이 없음), 시트는 2026-12-20 부터 낡습니다. 기기에서 모으면 늘 "지금 우리 기기" 기준 |
| **G10** | **조립PC 빼기** = 제조사가 조립(`specCompare.makerKey(제조사) === '조립'` — 조립·조립PC·조립형) **또는** 모델명이 종류 이름뿐(`specCompare.isGenericModel` — 데스크탑·조립PC·본체 …) **또는** 모델명 빔. 표에서 빼고 "뺀 기기 n대" 한 줄 | 요청 "조립PC 는 표시 안 해도 됨". 기존 판정 둘을 **import**(사본 금지) |
| **G11** | 모델 묶기 열쇠 = **(품목, `itemCatalog.catalogModelKey(모델명)`)** | 품목항목 화면의 다른 열쇠와 같은 규칙 |
| **G12** | 사양 한 가지 = `salesConfirms/stockSpec.specFromStockLabel` 로 읽은 **CPU(세대 붙음 `I5-11`)·RAM·SSD·HDD 넷이 같은 것**. 모델 줄엔 **가장 많은 사양 + "외 n가지"**, 펼치면 가짓수마다 대수·구분·그래픽. 못 읽는 사양 글자는 `사양 못 읽음 n대`(원문 짧게) | 같은 모델도 램 증설 등으로 사양이 여럿입니다. 확인서 출고 사양과 **같은 함수**로 읽어야 두 화면 글자가 같습니다 |
| **G13** | 인치 = **노트북만**, 그 모델 기기들의 화면크기 중 가장 많은 것(이미 모델 사전으로 계산돼 저장된 값). 노트북 모델이 사전에 없으면 `사전에 없음` 꼬리표(데스크탑은 원래 인치를 안 써서 꼬리표 없음) | 인치 근거는 지금처럼 모델 사전 하나 |
| **G14** | **탭을 누를 때 1번 + `🔄 다시 읽기`** 만 — 폴링 0, 화면 열 때 자동으로 안 읽음. 브라우저로는 **모아 낸 글자·숫자만**(자산번호·시리얼·위치·비고 안 감) | 노트북·데스크탑 약 1,200줄을 서버에서 모아 작은 결과만 보냄 |
| **G15** | 세는 기기 범위 = **Q3**(추천: 판매·폐기만 뺌). 상태는 `status.parseLocationStatus_(위치, 품목, '')`(PC 는 비고를 안 봄 — 그 함수가 원래 그럼) | 상태 판정 사본 금지 |

### 조각 C — 확인서 출력 종이

| # | 정한 것 | 왜 |
|---|---|---|
| **G16** | (사양 칸이 있는 **장비 줄 — 노트북·데스크탑** 만. 모니터·기타 줄의 사양 칸은 지금처럼 사람이 적은 글만이고, 모니터는 G20 의 `(27인치)` 만 더함) 출고 사양 **칸마다 차례**: ① ④ 사람이 적은 칸별 값(`specOverride`) → ② ④ '사양' 칸 글(`extra.specText` — 있으면 통째로, 지금 규칙 그대로) → ③ **IT재고 그 자산번호의 지금 사양** → ④ 못 찾으면 **Q2**. OS 는 IT재고에 없어 영업 요청 값 그대로(강조 없음) | 사람이 출고 때 고친 값(램 증설 등)이 이깁니다. 사람이 안 적은 칸만 IT재고로 |
| **G17** | **'요청과 같음' 글자를 IT재고에서 찾은 기기에는 안 찍습니다** — 요청과 같아도 값 그대로(`15.6인치/윈11/I5-11/8GB/256GB/X/내장`), **다른 토막만 굵게+밑줄**(E14 그대로). ④ 사람 값이 요청과 전부 같을 때도 '요청과 같음' 대신 값 그대로 | 요청 "요청과같음이 아니라 그 자산번호의 출고사양" |
| **G18** | IT재고 사양 → 칸 = **`stockSpec.specFromStockLabel`**(상세 표의 "자산번호 넣으면 빈 사양 채우기"와 **같은 함수**), 노트북 인치 = IT재고 화면크기 → '인치' 칸 | 같은 기기가 상세 화면과 종이에서 다르게 읽히지 않게 |
| **G19** | 제조사·모델명도 같은 차례: ④ → IT재고(**종류 이름뿐인 모델·요청과 같은 제조사는 안 씀** — `SlotTableRows.fillFromStock` 와 같은 조건) → 영업 요청(E15) | 모델명 칸도 "그 자산번호의 값". 조립PC 는 영업 요청 모델 그대로 |
| **G20** | `(구분)` = 출고 **모델명 칸 글자 뒤** `NT751XHD (I5일사노)` — 괄호 토막은 **굵게 아님**(모델명이 요청과 달라 굵게여도 괄호는 보통). **안 붙이는 경우**: 구분 없음(G3) · 모델명에 이미 그 코드가 들어 있음(조립PC 요청 모델 `A5고사데` → `A5고사데 (A5고사데)` 방지) · **사람이 ④ 에 CPU 나 그래픽을 IT재고와 다르게 적음**(구분이 바뀌었을 수 있음) · 기기 품목이 확인서 줄과 안 맞음(G21) | 틀린 구분이 고객 종이에 나가지 않게. 구분은 CPU·세대·그래픽으로만 정해지므로 램·SSD 를 바꾼 건 괜찮음(`gubunRule.ts` — 램·저장장치는 구분에 안 씀) |
| **G21** | **품목이 안 맞으면 IT재고 값을 안 씁니다** — 장비 줄 ↔ IT재고 노트북·데스크탑 / 모니터 줄 ↔ IT재고 모니터. 안 맞으면 출력 창 주황 알림 "n대는 자산번호가 다른 품목이에요" | 자산번호 잘못 적음·겹친 자산번호(P1024 류) 방어 |
| **G22** | 출력 창을 **열 때 IT재고를 한 번 읽습니다**(새 서버 액션 — **서버가 ④ 에서 자산번호를 다시 읽음**, 화면이 보낸 번호를 안 믿음). 읽기 입구 `readSource.findInventoryAssets('sales-print', 번호들, { fields: 'list' })` — 새 읽기 scope 하나. **저장 0**. 다 읽기 전엔 종이를 안 그림(최대 8초 — 넘으면 "IT재고를 못 읽었어요" + Q2 경로). 비상 끄기 상수 `printStock.ts PRINT_STOCK_ENABLED`(false 면 IT재고를 안 읽고 예전 종이 그대로 — G26) | "못 읽음"을 "없음"으로 보지 않음. 그리다가 글자가 바뀌어 보이지 않게 |
| **G23** | IT재고 값이 요청과 다른 칸도 **[인쇄] 확인 창에 같이** 나옵니다(꼬리표 `IT재고 값`). 다만 **확인 기록(`diff_ack`)은 ④ 칸만** 남습니다 — IT재고 값은 ④ 에 저장된 값이 아니라서(알고 감) | "요청과 다른 칸은 인쇄 때 한 번에 확인"(2026-11-27 결정)을 지키되 저장(쓰기)은 늘리지 않음 |
| **G24** | 교체 확인서: '교체 후' 사양 줄 `출고: …` 를 ④ 가 비었으면 **IT재고 값으로**, 모델 칸에 `(구분)`(칸에 쓸 때는 글자 뒤, 영업 값과 같아 칸을 안 쓸 때는 아래 작은 줄). **유지보수·소프트웨어 'IT 기재 명세' 장 · 복합기 확인서 · 영업 원본 보기 · 판매 확인서(따로 보기)는 안 바뀝니다** | 고객 PC(유지보수)는 IT재고에 없고, 판매 종이는 조각 3(대기) 몫 |
| **G25** | **영업 양식 사본 14개(`lib/salesConfirms/salesForm/*`)·`itFill.ts` 는 0줄** — 값은 `plan.cells` 의 글자 토막으로만 들어감(괄호도 토막 하나) | 사본은 영업 커밋과 글자까지 같아야 함(CLAUDE.md 출력 1차 절) |
| **G26** | `buildFillPlan` 에 IT재고를 **안 넘기면**(`input.stock` 없음) **예전과 글자까지 같게**. 출력 창만 넘김 | 회귀 시험 기준선 |

### D — 영업웹 창구

| # | 정한 것 | 왜 |
|---|---|---|
| **G27** | `lib/stockExport/*`(it-stock/1 · it-device/1 · it-reserve/1) **0줄**. `Asset` 에 새 칸을 더하지 않음. 구분은 이미 `stockExport/build.ts:67` 이 PC 일 때 `gubunCode` 로 보내고 있음 | 칸 이름을 적어 옮겨 담는 규칙 그대로 — 영업웹에 알릴 것 없음 |

---

## 1. 한 줄 목표 · 쓰는 사람

- **A**: IT 재고 리스트에서 기기마다 구분(`I5일사노` · `27인치 높이조절`)을 칸으로 바로 본다. — **PC**(IT팀원) 주로, **핸드폰**(창고)에서도 카드 한 줄로.
- **B**: 품목항목 화면에서 우리 노트북·데스크탑 **모델마다 어떤 사양(CPU·RAM·SSD·HDD, 노트북은 인치)으로 몇 대** 갖고 있는지 본다(조립PC 제외). — **PC** 주로, 핸드폰은 보기만.
- **C**: 영업 확인서를 뽑으면 출고 칸에 **그 자산번호 기기의 실제 사양**이 찍히고, 모델명 뒤에 `(구분)` 이 붙는다. — **PC·핸드폰 둘 다**(출력 창은 핸드폰에서도 인쇄 — 2026-11-27 결정).

---

## 2. 조사 결과

### 2-A. IT 재고 리스트 — 구분이 지금 어디에 보이나

| 자리 | 구분이 보이나 | 근거 |
|---|---|---|
| 목록 표(`components/InventoryTable.tsx` 머리줄 279~296) | **안 보임**. 칸 = 선택·예약·사양(30%)·자산번호·브랜드·모델명·위치·상태·이력·예약 정보·단추 — 11칸 | 사양 칸(`SpecCell` 26~44)은 사양 글자 + `사무용/설계용` 꼬리표(`Asset.spec` = 구분에서 뽑은 용도) + 화면크기 꼬리표 |
| 세부 구분코드 칩 | 보임(묶음 숫자) | `components/SpecBreakdownPanels.tsx:71·87` — 거르기 `gubunCode`(`lib/filters.ts:7`) |
| 자산 상세 창 | **안 보임** | `components/AssetDetailModal.tsx` 에 구분 줄 없음(`용도구분`만 358) |
| 엑셀 내려받기 | **안 보임** | `lib/excel.ts` `EXCEL_HEADERS`(4~20) — 내려받기·템플릿·올리기가 같은 머리줄을 씀(`components/ExcelActions.tsx:26·42·66`) |
| 영업웹 창구 | 보냄 | `lib/stockExport/build.ts:67` `gubunCode: isPc ? … : ''` |

**구분 값이 채워지는 길**(앱 DB 가 원본이 된 뒤):
- 담기(시트 → 앱 DB): 시트 A칸 값 그대로 `gubun_code`(`importFromSheets.ts:198`). 2026-12-20 뒤로는 사람이 앱에서 고친 줄은 칸 주인(`app_fields`)이 지킴.
- 새 기기 등록: `createRow.ts:137` `deriveGubun(품목, 사양, 자산번호)`.
- 사양 고치기: `rowUpdate.ts:244·395` — 사양(B)이 바뀌면 `deriveGubun` 으로 다시.
- 품목 바꾸기: `derive.deriveMovedCells`.
- 읽을 때: `dbAsset.ts:99~107` — **노트북·데스크탑만** `gubunCode` 를 채우고 모니터·빔·기타는 `''`.
- 그래서 **모니터의 "구분"은 코드가 아니라 화면크기+부가기능**(`assetWhat.whatOf` 56~77 → `bucketOf` 85) — 재고 현황판 세부 구분·출고 예정·영업웹 `bucket` 이 이 글자를 씀.

**표 폭**: 표는 `table{width:100%}`(`app/globals.css:274`) 자동 폭이고 PC 에서는 가로 스크롤이 없습니다(`.panel{overflow-x:auto}` 는 핸드폰 쪽 규칙 532). 칸 하나가 늘면 1280 폭(표 약 938px)에서 모델명·이력이 두 줄로 접힐 수 있어 **ui-designer 실측이 필요**합니다(사양 30% → 26% 등).

### 2-B. 품목항목 — 사양의 근거

| 확인한 것 | 결과 | 근거 |
|---|---|---|
| 지금 화면 | 사본 `it_stock_model_screen`(287줄) 보기 + 인치 견주기 상자. **쓰기 0** | `app/model-catalog/actions.ts`·`dictActions.ts` · `components/modelCatalog/ModelCatalogPage.tsx` |
| 이 화면이 이미 `it_stock_assets` 를 읽나 | **읽음**(인치 견주기 — `readStockAssetsFields([...], { categories: ['모니터','노트북'] })`, `dictActions.ts`) | 같은 방식으로 노트북·데스크탑을 읽으면 됨(선례 있음) |
| 시트 '품목항목' 에 사양 칸이 있나 | **있음** — F 별칭·G CPU·H 세대·I RAM·J SSD·K HDD·L VGA·M OS … | `docs/tasks/2026-12-16-screen-inch-register.md:57` |
| 그 칸이 앱 DB 사본에 있나 | **없음** — 사본 칸은 A·B·C·D·E·Q·R 뿐 | `supabase/stock_assets_schema.sql:273~294` · `itemCatalog.ts ITEM_CATALOG_COLS` |
| 노트북 모델이 사전에 다 있나 | 2026-12-19 실측 "IT재고 노트북 449·모니터 1,624줄 모델 중 품목항목에 없는 것 0가지" | CLAUDE.md 「사용자 결정 — 시트 연동 끊어」 절 |
| 데스크탑 모델이 사전에 있나 | **셀 수 없었음**(사본 읽기 금지 규칙). 데스크탑은 인치를 안 써서 사전에 없어도 **문제 아님** | 그래서 `사전에 없음` 꼬리표는 노트북만(G13) |
| 조립PC 판정 함수 | `specCompare.isGenericModel`(122~126 — 데스크탑·조립pc·조립·본체 …) · `makerKey`('조립PC' → '조립', 93~119) | 둘 다 순수, import 가능 |
| 사양 글자 읽기 | `stockSpec.specFromStockLabel`(5·6조각 + CPU 꼴일 때만, 모호하면 `{}`) | 확인서와 같은 함수(G12·G18) |

→ **품목항목 사본에 사양을 저장하는 길(새 칸·SQL)은 필요 없습니다** — 기기에서 모아 계산해 보여 주면 됩니다(쓰기 0).

### 2-C. 확인서 출력 — '요청과 같음'은 언제 찍히나

`lib/salesConfirms/printFill.ts`:

| 함수 | 지금 하는 일 |
|---|---|
| `E15_SAME_SPEC = '요청과 같음'`(70) | 출고 사양 대신 찍는 글자 |
| `specCell`(152~175) | ④ 칸별 값이 하나도 없고 `specText` 가 있으면 그 글. 칸별 값이 있으면 요청 순서(`인치·OS·CPU·RAM·SSD·HDD·그래픽`)로 합친 줄 — **단, 요청과 다른 토막이 하나도 없으면(`changed=false`) '요청과 같음'** |
| `confirmUnitCells`(177~) | 자산번호·시리얼이 있으면(`has`) E15 켬 — 제조사·모델명 빈칸 = 영업 요청 값 |
| `nameCell`(139~146) | ④ 값(요청과 다르면 굵게) → 없으면 E15 요청 값 |
| `extraRow`·`extraSpecCell`(229~273) | '추가 출고 기기' 장 — '요청과 같음' 대신 값 그대로(이미) |
| `swapCells`(275~) | 교체 후 칸 — `출고: …` 는 ④ 칸별 값이 있을 때만 |

즉 '요청과 같음'은 **두 경우**에 찍힙니다:
1. ④ 출고 사양이 **비어 있음** — 자산번호를 상세 표 말고 다른 길로 넣었거나(완료 보고에서 가져오기 `importReportUnitsToConfirm` 는 자산번호·시리얼만), IT재고 사양 글자를 못 읽었거나(`specFromStockLabel` 가 `{}`), 표에 이미 사양 글이 있어 자동 채우기를 건너뛴 경우.
2. ④ 출고 사양이 있는데 **요청과 전부 같음** — 상세 표에서 자산번호를 넣으면 `SlotTableRows.fillFromStock`(384~440)이 **IT재고 사양으로 빈 칸을 채워 ④ 에 저장**하는데, 그 값이 요청과 같으면 종이엔 '요청과 같음'.

**지금 IT재고를 읽는 길**: 상세 표 자산번호 칸을 나갈 때 `lookupSalesUnitAsset`(`app/confirm-form/salesDetailActions.ts:919`) → `lookupUnitByAsset`(`app/shipment-prep/reportActions.ts:398` — 자산 색인 → `findInventoryAssets('prep-stock')`) 한 대씩. 결과에 `gubun` 도 이미 들어 있음(421). **출력 창은 IT재고를 안 읽습니다.**

**출력 창 흐름**(`components/salesConfirms/SalesPrintDialog.tsx`): 열 때 ⓐ 영업 한 건 받기 ⓑ `printFill`·`itFill` 불러오기 ⓒ 영업 양식 HTML(425~) → `buildPrint`(223) 가 `buildFillPlan` 부름 → [인쇄] 때 `pendingPrintDiffs`(304 — 서버가 계산한 `unackedDiffs`) 확인 창 → `ackDiffsForPrint`(서버가 ④ 를 다시 읽어 검사, `salesDetailActions.ts:529`).

**종이 칸**: 납품 '출고시 기재사항' = 대마다 제조사·모델명·자산번호·시리얼·출고 사양 5칸(`confirmDoc.ts:279`). 칸 값은 `SalesFillCell.parts`(글자 토막 + 굵게 여부)라 **괄호 토막을 하나 더 붙이면 끝** — 영업 사본·`itFill` 은 안 고침.

### 2-D. 영업웹 창구

- `lib/stockExport/build.ts` 는 칸 이름을 적어 옮겨 담음(펼치기 금지). 이번 변경은 **`Asset` 에 칸을 안 더하고**, 새 서버 액션 둘도 창구와 상관없음 → **창구 셋 diff 0**.

---

## 3. 데이터 설계

| 무엇 | 어디 | 쓰기 |
|---|---|---|
| 구분 글자 | 이미 있는 `it_stock_assets.gubun_code` · `spec_label` · `screen` · `sub_item` · `model` · `brand` | **0** |
| PC 모델 사양 | `it_stock_assets` 노트북·데스크탑 줄을 **읽어 서버에서 모음**(칸: category·model·brand·spec_label·gubun_code·screen·location) + 사전 `it_stock_model_screen` 287줄(사전에 있나) | **0** |
| 출력 때 IT재고 | ④ `it_sales_confirm_units` 에서 그 확인서 자산번호(서버가 읽음) → `findInventoryAssets('sales-print', …, 'list')` | **0** |

- **SQL 0**, 보안 모델(RLS 켜고 정책 없음 · service_role 만)은 그대로 — 새 표 없음.
- 새 읽기 scope `'sales-print'` 하나: `lib/inventory/config.ts` 의 `InventoryReadScope` 타입 + `INVENTORY_DB_SCOPES` 목록에 한 줄씩(2줄). 목록에 없으면 늘 구글시트로 가므로 **반드시 둘 다**.
- 출력 창으로 가는 IT재고 칸(이름을 적어 옮겨 담음 — 펼치기 금지): `assetId`·`category`·`brand`·`model`·`specLabel`·`gubunCode`·`screen`. **시리얼·위치·비고·예약·금액·오버홀 칸 안 보냄.**
- PC 모델 사양 응답(줄마다): 품목·대표 제조사·대표 모델명·대수(창고/임대중/그 밖)·사양 가짓수(CPU·RAM·SSD·HDD·그래픽·구분·대수, 많은 순 최대 20)·사양 못 읽음 대수·인치(노트북)·사전에 있나. **자산번호 없음**(IT 재고 리스트로 가는 링크는 `/?q=<모델명>`).

---

## 4. 화면 흐름

### 4-A. IT 재고 리스트

| 단계 | PC(1920·1280) | 핸드폰(390) |
|---|---|---|
| 1 | 목록을 열면 모델명 옆 '구분' 칸에 `I5일사노` · `27인치 높이조절` · `나스` | 카드 제목(자산번호) 아래 "브랜드 · 모델명 · I5일사노" 한 줄 |
| 2 | 구분이 없는 PC 는 흐린 `구분 없음`(마우스 올리면 "사양을 적으면 저절로 정해져요") | 같음 |
| 3 | 자산번호를 누르면 상세 창에 `구분` 한 줄 | 같음 |
| 4 | `⬇ 엑셀 다운로드` 에 '구분' 칸 | (엑셀 단추는 원래대로) |

### 4-B. 품목항목 'PC 모델 사양'

| 단계 | PC | 핸드폰 |
|---|---|---|
| 1 | 품목항목 화면 맨 위 탭 `[모델 사전(인치)] [PC 모델 사양]`(처음은 모델 사전 — 지금 화면 그대로) | 같음 |
| 2 | `PC 모델 사양` 을 누르면 그때 한 번 읽음("읽는 중…") | 같음 |
| 3 | 숫자 카드: 노트북 모델 n · 데스크탑 모델 n · 뺀 조립PC n대 · 사양 못 읽음 n대 | 2칸씩 |
| 4 | 칩 `전체 · 노트북 · 데스크탑 · 사양 여러 가지 · 사전에 없음` + 검색(모델명·제조사) | 칩은 접기(`MobileFilterRows`) |
| 5 | 표: 품목 · 제조사 · 모델명 · 구분 · CPU · RAM · SSD · HDD · 인치 · 대수(창고 n · 임대중 m) · `외 n가지 ▸` | 카드(`m-cards`): 제목 = 모델명, 배지 = 품목, 한 줄 = "I5-11 · 8GB · 256GB · X · 15.6인치", 흐린 줄 = 대수 |
| 6 | `▸` 를 누르면 그 모델의 사양 가짓수 목록(사양마다 구분·그래픽·대수) + `IT 재고 리스트에서 보기 →`(`/?q=모델명`) | 같음 |
| 7 | 맨 아래 흐린 한 줄 "조립PC·모델명 없는 기기 n대는 사양이 너무 여러 가지라 뺐어요" | 같음 |

### 4-C. 확인서 출력

| 단계 | PC·핸드폰 같음 |
|---|---|
| 1 | 상세에서 자산번호를 적음(**지금과 같음** — 자산번호를 넣으면 빈 사양 칸을 IT재고로 채워 두는 것도 그대로) |
| 2 | `출력` → 출력 창이 영업 한 건 받기 · 양식 HTML · **IT재고 사양 읽기**를 같이 함("종이 준비 중…") |
| 3 | 종이 출고 칸: 모델 `NT751XHD (I5일사노)` · 출고 사양 `15.6인치/윈11/I5-11/8GB/256GB/X/내장`(요청과 다른 토막만 굵게 밑줄) |
| 4 | 출력 창 위 알림(파랑) "IT재고 사양으로 적은 기기 n대" · (주황) "IT재고에서 사양을 못 찾은 기기 m대 — 빈칸으로 나가요"(Q2) · (주황) "다른 품목 자산번호 k대" |
| 5 | `[인쇄]` → 요청과 다른 칸 확인 창(④ 칸 + `IT재고 값` 꼬리표 붙은 칸) → `[맞아요, 인쇄]` → 인쇄 창 |

---

## 5. 작업 분해 — 조각 셋(따로 커밋 · A 먼저, B·C 는 A 뒤 병렬 가능)

### 조각 A — 재고 리스트 '구분' 칸 (작은 일 — 팀장 직접 또는 ui-designer + qa-checker)

| 누가 | 할 일 | 파일 |
|---|---|---|
| **developer** | 새 순수 파일: `gubunLabelOf(a: Pick<Asset,'category'\|'gubunCode'\|'specLabel'\|'model'\|'screen'\|'subItem'>) → { text, kind: 'code'\|'none'\|'size'\|'sub'\|'' }` (G2·G3·Q4) + 종이용 `withGubunSuffix(model, gubun)` → 괄호를 붙일지(모델명에 이미 들어 있으면 `''`, 대소문자·공백 무시). import 는 `gubunRule`·`assetWhat`(둘 다 순수)만 | `lib/inventory/gubunLabel.ts`(새) |
| **developer** | 엑셀 내려받기 머리줄에만 `구분`(새 상수 `EXCEL_DOWNLOAD_HEADERS` — 템플릿·올리기는 `EXCEL_HEADERS` 그대로) | `lib/excel.ts` · `components/ExcelActions.tsx`(한 줄) |
| **ui-designer** | '구분' 칸(머리·셀·`data-m="inline"`·`구분 없음` 흐린 글씨) — 1920·1280·390 실측, 필요하면 사양 칸 폭 조정 · 자산 상세 창 `구분` 한 줄 | `components/InventoryTable.tsx` · `components/inventory/gubunCol.css`(새, 접두 `.gbc-` — `app/globals.css` 안 건드림) · `components/AssetDetailModal.tsx` |
| **developer** | 설명서 `inventory` 목록 꼭지에 '구분' 칸 한 줄 + `updated` | `lib/manual/docs/inventory.ts` |
| **qa-checker** | tsc·build · `gubunLabelOf` Node 시험(노트북·데스크탑 코드 / `확인필요`·`#VALUE!`·빈칸 → none / 모니터 `27인치 높이조절` / 기타 `나스` / 빔 '') · 화면 1920·1280·390(넘침·겹침·카드 빠짐) · `lib/stockExport/*` diff 0 | — |

### 조각 B — 품목항목 'PC 모델 사양'

| 누가 | 할 일 | 파일 |
|---|---|---|
| **developer** | 순수 모음 함수 `buildPcModelSpec(rows, dictKeys, opts)` — G10~G13·G15(조립PC 빼기 · 모델 묶기 · 사양 가짓수 · 인치 · 상태 나누기 · 사전 꼬리표). import = `stockSpec.specFromStockLabel` · `specCompare.isGenericModel/makerKey` · `itemCatalog.catalogModelKey` · `status.parseLocationStatus_` · `gubunLabel`(조각 A) | `lib/inventory/pcModelSpec.ts`(새) |
| **developer** | 읽기 액션 `loadPcModelSpec()` — 첫 줄 `requireUser` + 같은 사이트 확인(`model-catalog/actions.ts` 와 같은 모양), `readStockAssetsFields(['category','model','brand','spec_label','gubun_code','screen','location'], { categories: ['노트북','데스크탑'] })` + `readModelScreenRows()`, throw 대신 `{ ok:false, code }`, Supabase 오류 글 안 내보냄, 로그 `[model-catalog-pc]` code·건수·ms 만, `revalidatePath` 0 | `app/model-catalog/pcSpecActions.ts`(새) |
| **ui-designer** | 탭 두 개(기본 = 모델 사전 — 지금 화면 그대로) + PC 탭 내용(숫자 카드·칩·검색·표·펼치기·뺀 기기 줄) · 핸드폰 `m-cards` | `components/modelCatalog/ModelCatalogPage.tsx`(탭만) · `components/modelCatalog/PcModelSpecBox.tsx`(새) · `components/modelCatalog/modelCatalog.css`(접두 `.mc-pc-`) |
| **developer** | 설명서 `inventory` 의 `model-catalog` 꼭지에 'PC 모델 사양' 탭 설명 + `updated` · Shell 제목 줄 note "지금은 보기만" 그대로 맞는지 | `lib/manual/docs/inventory.ts` · (필요하면) `app/model-catalog/page.tsx` |
| **qa-checker** | `buildPcModelSpec` Node 시험(같은 모델 사양 두 가지 → 많은 것 먼저 · 조립PC·`데스크탑` 모델·빈 모델 빼기 · 사양 못 읽음 · 판매·폐기 빼기 · 노트북 인치 가장 많은 것 · 사전 꼬리표 노트북만) · 응답에 자산번호·시리얼·위치·비고 없음 · 화면 1920·1280·390 · 탭 누르기 전엔 읽기 0 | — |

### 조각 C — 확인서 출고 사양 + (구분)

| 누가 | 할 일 | 파일 |
|---|---|---|
| **developer** | 새 순수 파일: 타입 `SalesPrintStock = { state: 'ok'\|'failed'; byAsset: Record<자산번호, StockBrief> }` · `stockFitsLine(kind, category)`(G21) · `effectiveUnit(line, slot, stock)` → 칸마다 ④ > IT재고(G16·G19 — IT재고 값은 **빈 칸에만**) · `paperGubun(line, slot, stock)`(G20 — `gubunLabel`·`withGubunSuffix` 사용, ④ CPU·그래픽이 IT재고와 다르면 `''`) · `stockOnlyDiffs(detail, stock)` → `unitDiffs(effective)` 에서 이미 ④ 확인 안 된 차이·`isAcked` 를 뺀 것(G23) | `lib/salesConfirms/printStock.ts`(새) |
| **developer** | `buildFillPlan` 이 `input.stock` 을 받으면: `specCell`·`nameCell`(모델 칸 뒤 괄호 토막 `{ text: ' (I5일사노)', emph:false }`)·`extraRow`·`swapCells` 가 effective 값으로 · `changed=false` 여도 값 그대로(G17) · 못 찾음 = Q2 · 알림(IT재고로 적은 n대 / 못 찾음 m대 / 다른 품목 k대 / IT재고 못 읽음) · **`input.stock` 이 없으면 예전과 글자까지 같게**(G26). `SalesPrintInput` 에 `stock?: SalesPrintStock` | `lib/salesConfirms/printFill.ts` · `lib/salesConfirms/types.ts` |
| **developer** | 읽기 액션 `getSalesPrintStock({ confirmId })` — 첫 줄 `requireUser` + 같은 사이트 확인, 서버가 `readUnitsFor` 로 ④ 자산번호를 다시 읽음(최대 300개, 대문자), `findInventoryAssets('sales-print', ids, { fields: 'list' })`, `failed` 가 있으면 `state:'failed'`(없음으로 안 봄), 칸 이름을 적어 옮겨 담음, 로그 code·건수·ms 만, 쓰기·`revalidatePath` 0 | `app/confirm-form/salesPrintStockActions.ts`(새) · `lib/inventory/config.ts`(scope 2줄) |
| **developer** | 출력 창: 열 때 위 액션을 ⓐⓑⓒ 와 **같이** 부름(최대 8초 → 넘으면 failed) · 다 올 때까지 `built` 는 loading · `buildFillPlan` 에 `stock` · `pendingPrintDiffs` 에 `stockOnlyDiffs` 를 붙임(`PrintDiffGroup.source:'stock'`) · `ackThenPrint` 는 **④ 묶음만** 서버로 보내고 IT재고 묶음만 있으면 바로 인쇄 · 확인 창 글 한 줄("IT재고 값은 확인만 하고 기록은 안 남아요") | `components/salesConfirms/SalesPrintDialog.tsx` · `components/salesConfirms/PrintDiffConfirmDialog.tsx`(꼬리표·글 한 줄) |
| **developer**(선택) | 상세 표 자산번호 칸 아래 안내 `IT재고: I5/11/8/256/X/내장` 뒤에 ` · I5일사노` — `lookupSalesUnitAsset` 응답에 `gubun` 한 칸(이미 `lookupUnitByAsset` 가 줌) | `app/confirm-form/salesDetailActions.ts` · `components/salesConfirms/SlotTableRows.tsx` |
| **developer** | 설명서 `shipping` 의 '요청과 같음' 글 두 곳(659·685)을 새 규칙으로 + `updated` | `lib/manual/docs/shipping.ts` |
| **qa-checker** | `printStock`·`buildFillPlan` Node 시험 — ① 노트북 자산번호만·IT재고 = 요청 → 값 그대로·괄호·'요청과 같음' 없음 ② RAM 다름 → RAM 토막만 굵게 + 확인 창 `IT재고 값` ③ ④ RAM 사람 값 → 사람 값 ④ `specText` → 통째로 ⑤ IT재고에 없음 → Q2 ⑥ 모니터 줄인데 IT재고 노트북 → 안 씀·알림 ⑦ 조립PC 요청 모델 `A5고사데` → 괄호 안 붙음 ⑧ ④ 그래픽이 IT재고와 다름 → 괄호 안 붙음 ⑨ 교체 → `출고: …` ⑩ 원본 모드 → cells 비어 있음 ⑪ `stock` 없음 → 예전과 글자까지 같음 · 실제 출력 창으로 9대 품목 납품 확인서(넘침·줄이기 알림) · `salesForm/*`·`itFill.ts`·`lib/stockExport/*`·`app/globals.css` diff 0 | — |

**팀장**: `lib/releases.ts` 맨 위 글(쉬운 말) · CLAUDE.md 해당 절 세 곳(재고 리스트 · 품목항목 · 확인서 출력 1차 — E15 줄이 거짓이 됨) · 커밋 본문 `투입:`.

---

## 6. 위험 · 알고 갈 것

1. **고객 종이에 내부 구분 글자**(Q1) — 뜻("일반 사무"·"고급 설계")이 고객에게 보입니다. 사용자 답을 받기 전에는 조각 C 의 괄호를 만들지 말 것.
2. **종이가 길어짐** — 출고 사양이 '요청과 같음'(6자)에서 실제 값(25자 안팎)으로, 모델명에 괄호가 붙음 → 줄이 접히고 `글자를 조금 줄여(96%) 한 장에 맞췄어요`·`n쪽 아래가 넘쳐요` 알림이 늘 수 있습니다(줄이기 장치 `itFill fillJs` 는 그대로). 9대 넘는 품목으로 꼭 실측.
3. **④ 값이 IT재고보다 앞섬**(G16) — 자산번호를 넣을 때 그때의 IT재고 값이 ④ 에 저장되므로, 그 뒤 IT재고 사양을 고쳐도 종이는 ④ 값입니다. 바꾸려면 상세 그 줄 `×` 로 지우고 자산번호를 다시 넣거나 사양 칸을 고침(지금도 같은 동작).
4. **IT재고 값 차이는 확인 기록이 안 남음**(G23) — 화면 확인은 하되 `diff_ack` 에는 ④ 차이만. 기록까지 남기려면 상세에서 그 줄 사양을 ④ 에 저장(자산번호 다시 넣기)해야 합니다.
5. **겹친 자산번호**(P1024 류 — 노트북·모니터에 같은 번호) — `findInventoryAssets` 가 한 줄만 골라 줌(앞 탭 먼저). 품목이 안 맞으면 안 쓰고 알림(G21), 맞는 품목인데 다른 기기일 가능성은 남습니다(겹침 경고 띠가 따로 알림).
6. **구분은 IT재고 저장값** — 출고 때 그래픽 카드·CPU 를 바꿔 ④ 에 적으면 괄호를 안 붙입니다(G20). 램·SSD 만 바꾼 건 구분이 안 바뀌므로 붙입니다.
7. **출력 창이 열 때마다 앱 DB 를 한 번 더 읽음**(그 확인서 자산번호만 `.in()`) — 폴링 0, 전송량 무시할 만함. 구글시트는 안 읽음.
8. **다른 작업과 파일이 겹침** — 판매 확인서 조각 3(`docs/tasks/2026-12-22-sales-confirm-to-it-list.md`, 대기)이 `SalesPrintDialog.tsx` 를 고칠 예정입니다. **같은 날 같이 하지 말 것**(두 PC 규칙). `lib/inventory/config.ts` 는 이사 작업 파일이라 scope 두 줄만.
9. **1280 표 폭** — 칸 하나가 늘면 모델명·이력·예약 정보가 두 줄로 접힐 수 있습니다(ui-designer 실측 · 사양 칸 폭 조정).
10. **PC 모델 사양은 우리 기록 기준** — 임대 나간 기기의 사양은 IT재고에 적힌 그대로(고객 쪽에서 램을 바꿨어도 모름). "지금 임대중" 숫자도 IT재고 위치 글자 기준.
11. **사양(B)이 빈 조립PC**(2026-12-07 실측 오버홀대기 데스크탑 35대 등) — 이 기기가 확인서에 나가면 Q2 경로(빈칸 + 알림). `구분 없음` 으로 재고 리스트에서도 보입니다(`✎ 사양 적기` 로 고침 — `GubunFixList`).
12. **스위치 없이 켜지는 변화**: 조각 A·B 는 화면 덧붙임이라 되돌리기 = 커밋 되돌리기. 조각 C 는 출력 종이가 바뀌므로 **비상 끄기 상수 하나**를 권합니다(`printStock.ts` 의 `PRINT_STOCK_ENABLED` — false 면 출력 창이 IT재고를 안 읽고 예전 종이 그대로, G26 덕분에 글자까지 같음).
13. **설명서가 거짓이 됨** — `shipping` 의 "비워 두면 '요청과 같음'으로 나가요"(659·685), 출력 창 E15 알림 글(`printFill.ts:487`). 같은 커밋에서 고칠 것(CLAUDE.md "스위치를 켜는 커밋도 작업 끝").

---

## 7. 하지 않을 것 (범위 밖)

- 품목항목 사전에 **사양을 저장**(새 칸·새 표·SQL) — 기기에서 모아 보여 주기만.
- 구글시트 '품목항목' G~K 칸 읽기·쓰기 · 시트 어디에든 쓰기.
- **구분을 사람이 적는 칸** · 구분 다시 계산·고치기(사양(B)을 고치면 저절로 — 2026-12-03 결정 그대로).
- 상세 화면 출고 사양을 IT재고로 **저장**(쓰기) — 출력 때 읽어서 종이에만.
- 영업이 적은 **왼쪽 요청 칸**·영업 양식 사본(`salesForm/*`)·`itFill.ts` 고치기.
- 완료 보고·카톡 글(`! IT 출고`)에 구분·사양 넣기.
- 영업웹 창구(`it-stock/1`·`it-device/1`·`it-reserve/1`)에 칸 더하기.
- 판매 확인서 종이(조각 3) · 유지보수·소프트웨어 'IT 기재 명세' 장.
- 조립PC 의 사양 목록(요청대로 뺌) · 엑셀 **올리기**(업로드)에 구분.
- 재고 리스트 사양 칸의 `사무용/설계용` 꼬리표 지우기 · 구분 칸 눌러 거르기(세부 구분코드 칩이 이미 있음).

---

## 8. 바깥에 쓰는지

| 곳 | 읽기 | 쓰기 |
|---|---|---|
| 구글시트 | 0 | 0 |
| Supabase(앱 DB) | `it_stock_assets`(조각 B: 탭 누를 때 1번 · 조각 C: 출력 창 열 때 1번) · `it_stock_model_screen`(조각 B) · `it_sales_confirm_units`(조각 C) | **0** |
| 네이버 · 카톡 · works · 영업웹 | 0 | 0 |

→ integration-rules·sql-review·db-schema **불필요**.

---

## 9. 크기 어림

| 조각 | 파일 | 어림 |
|---|---|---|
| A | 새 1 + 고침 4(+CSS 1) | 1~2시간(작은 일) |
| B | 새 3 + 고침 2(+CSS) | 반나절 |
| C | 새 2 + 고침 6(선택 2) | 반나절~하루(Node 시험·출력 실측 포함) |
| 합계 | | 1~1.5일 · 커밋 셋(A → B·C) |
