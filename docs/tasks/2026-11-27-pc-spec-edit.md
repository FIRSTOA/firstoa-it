[기획실 도면우]

# 데스크탑·노트북 사양(RAM·SSD 등) 앱에서 바꾸기 → 구글시트까지 — 설계안 (2026-11-27)

사용자 말(그대로): "데스크탑이나 노트북은 RAM이나 SSD를 교체하는 일이 빈번하기 때문에 수정할 수 있도록 해 주고 웹에서 수정하면 구글시트도 반영되게 해 줘.
예를 들어 P2274를 RAM을 바꾸면 저장 반영이 되어야 하고 사양표도 변경되어야 하는데 그 액션이 지금 안 되어서 구글시트를 수정하는 방식으로 하고 있어."

크기: **보통 일(작은 일 아님)** — 시트 쓰기 핵심 함수(`updateAssetInSheet`)를 고쳐야 하고 화면이 세 곳. **SQL 없음.** 외부 쓰기(구글시트)가 바뀌므로 integration-rules 구현 전후.
단계: **0단계 시트 쓰기 고침(먼저, 이미 매일 시트를 망가뜨리는 중)** → 1단계 IT 재고 화면에서 사양 바꾸기 → 2단계 확인서에서 "IT재고도 바꾸기" 단추(Q2) → 3단계(선택, Q3) 망가진 약 70줄 되살리기.
1·2단계는 한 번에 배포해도 됨. 0단계는 사양 기능과 상관없이 먼저 배포 권장.

---

## 사용자 답 (2026-11-30 — 아래 결정 표보다 우선)

| Q | 답 | 반영 |
|---|---|---|
| Q1 사양표 | **"PC에 붙이는 종이 사양표도"** | G1 그대로(시트 B칸 '사양(PC라벨)'만 씀) + **4단계 새로: 앱에서 종이 사양표(라벨) 인쇄** — 지금 쓰는 사양표 모양·크기·프린터를 사용자에게 받은 뒤 설계(0~3단계와 따로) |
| Q2 확인서 단추 | 네, 누를 때만 | G11 (B) 그대로 — 2단계 진행 |
| Q3 굳은 약 70줄 | 네, 목록 보고 한 번에 | 3단계 진행 — 0단계 배포 뒤 목록 미리보기 → 사용자 승인 → 한 번에. **11-30 끝**: 70줄(노트북 26·데스크탑 18·모니터 26) 416칸, 사후 확인 수식 70/70·오류 표시 0·탭 전체 수식 칸 수 = 이전 + 쓴 칸 |
| 라이브 확인 | 네(같은 값 다시 쓰기 허용) | 수식이 살아 있는 실제 장비 한 대의 위치 칸에 **같은 값**을 다시 쓰고 FORMULA 전후 비교(내용 변화 없음) |

## 결정 표 (맨 위가 우선)

| # | 결정 | 상태 | 이유(근거) |
|---|---|---|---|
| **G1** | "사양표" = IT재고 시트 노트북·데스크탑 탭 **B칸 '사양(PC라벨)'**(예 `U5/225/16/512/X/내장` — CPU/세대/RAM/SSD/HDD/그래픽). 앱은 사양을 바꿀 때 **이 칸 하나만** 씀 | 추천(**Q1**) | 실측: B칸은 손으로 적는 값(수식 0), IT 재고 표의 '사양'·자산 상세 맨 위·확인서 자동 채우기·출고 준비 기기 조회가 전부 이 칸을 읽음. 구분(A)·VGA(C)는 B에서 자동 계산되는 수식 |
| **G2** | 시트의 **긴 글 상세 칸(P~Y: 담당자·OS·CPU·메인보드·메모리·그래픽카드·SSD·HDD·POWER·케이스)은 절대 안 씀.** 화면엔 "오버홀 때 잰 값(참고)"으로 읽기만 | 확정(구조상) | 실측: O칸 '오버홀날짜' 수식이 `오버홀상세사양` 탭(다른 파일을 IMPORTRANGE)에서 11칸(O~Y)을 **펼쳐** 보여 줌. 그 칸에 값을 쓰면 O 수식이 펼치지 못해 오류가 나고 오버홀 정보 전체가 사라짐 |
| **G3** | 구분(A)·VGA(C)는 앱이 안 씀 — B를 바꾸면 시트가 알아서 다시 계산. 그 줄의 A·C가 수식이 아니면(굳은 줄) 저장은 하고 **주황 안내** "이 줄은 등급 자동 계산이 멈춰 있어요" (CPU·세대·그래픽을 바꿨을 때만) | 추천 | 실측 수식은 CPU·세대·VGA 를 봄 — RAM·SSD·HDD 만 바꾸면 등급은 보통 그대로(데스크탑 수식은 라벨의 숫자 개수도 보지만 RAM·SSD 교체로 바뀔 일은 드묾) |
| **G4** | **0단계(선행 고침)**: `updateAssetInSheet` 의 "A~O 한 줄 통째 다시 쓰기"를 없애고 **바뀐 칸만, 수식 칸은 안 쓰고, 쓰기 직전 그 줄 자산번호 확인**으로. 지우기(`deleteRowAt`)도 지우기 전 자산번호 확인 | **필수** | 실측: 지금 코드는 A~O를 화면 값으로 덮어써서 그 안의 **수식 7칸(A 구분·C VGA·D 화면크기·G 품목·K 업체명·L 종료일·O 오버홀)을 값으로 굳힘**. 굳은 흔적 약 70줄(P2274 포함). 이대로 사양 쓰기를 얹으면 사양을 바꾼 줄마다 업체명·종료일·오버홀 칸이 굳음 |
| **G5** | 사양 칸 형식: 빗금 `/` 6조각, 띄어쓰기 없음. **바꾼 자리만 갈아 끼우고 나머지 조각 글자는 그대로**(예 "Arc"를 "ARC"로 바꾸지 않음). RAM·SSD·HDD는 숫자만(GB — `32GB`→`32`, SSD `1TB`→`1024`, HDD `2TB`→`2`·`1TB`→`1`), 없음 = `X`, 그래픽은 적은 글자 그대로. 빈 조각·조각 안 `/` 금지 | 추천 | 실측 시트 관례: RAM `16`·`32`, SSD `256`·`512`·`1024`·`500`, HDD `X`·`2`·`1`(TB)·`512`, 그래픽 `내장`·`ARC`/`Arc`·`3060`·`1660S`. 앱의 읽기 규칙(`stockSpec.ts` — HDD 100 미만 = TB, SSD 10 미만 = TB)과 맞음 |
| **G6** | 6조각이 아닌 라벨(약 43줄 — 5·7·4조각, 맥)은 칸별 대신 **글자 통째 고치기** 한 칸 | 추천 | 칸 자리를 확신할 수 없음(예 `…/16//512/…` 빈 자리 섞임) |
| **G7** | 쓰기 값 모드 **RAW**(적은 글자 그대로) — 지금은 USER_ENTERED | 추천(integration-rules 확인) | USER_ENTERED는 `12/16` 같은 글을 날짜로, `0123`을 숫자로 바꿀 수 있음. 앱이 쓰는 칸은 전부 글자 |
| **G8** | **동시 수정 막기**: 화면이 연 때의 값(before) ≠ 지금 시트 값이면 **아무 칸도 안 씀** → "그 사이 시트에서 바뀌었어요(지금: …) — 다시 열어 주세요" | 추천 | 사람이 시트를 직접 고치는 일이 많음(사용자 말). 네이버 If-Match 와 같은 생각 |
| **G9** | 이력: `it_asset_movements` 에 메모 한 줄 — `사양 변경 RAM 16→32 (U5/225/16/512/X/내장 → U5/225/32/512/X/내장) · IT 재고 리스트`(또는 `· 확인서 #순번`). **시트 비고(F)엔 안 씀** | 추천(바꿀 수 있음) | 비고는 새기기·악성·상태 계산에 쓰이는 칸 — 글을 늘리지 않음. 자산 상세 "작업 이력(앱 기록)"·자산 이력 화면에 바로 보임 |
| **G10** | 실패 처리: 시트 쓰기 실패 = **저장 실패(빨강, 아무것도 안 바뀜)** — IT재고는 시트가 원본이라 "앱에만 저장"이 없음. 이력 기록 실패·굳은 줄 = 저장 성공 + 주황 경고(`.toast.toast-warn`) | 확정 | CLAUDE.md "최선노력 실패는 경고로" |
| **G11** | 어디서 바꾸나: **(A) IT 재고 리스트 `✎` 수정 창 + 자산 상세 창 `✎ 사양 바꾸기`** + **(B) 확인서 상세 줄 `⋯` → `⇄ IT재고 사양도 바꾸기`**(자동 아님, 눌러서 확인할 때만). 셋 다 **같은 서버 함수 하나** | 추천(**Q2**) | 교체는 출고 준비 중(확인서에 32GB 적음)에도, 수리·회수 때도 일어남. 확인서는 IT재고를 몰래 바꾸지 않음 |
| **G12** | 시트 한도(분당 읽기 60회): 저장 1번 = 읽기 1~3회(줄 다시 읽기 1 + 색인이 오래됐으면 2) + 쓰기 1회 (+ IT 재고 화면이면 목록 다시 읽기 1). 창 열 때 지금 값 읽기 1회 | 확정 | `listAllAssets` batchGet 원칙 그대로 |
| **G13** | 바꾼 뒤 **확인서·출고 준비의 자산번호 찾기 색인**(`assetIndex.ts`, 5분 보관)이 옛 사양을 안 보게: 색인에 tag 달고 쓰기 성공 뒤 `revalidateTag` + 같은 서버의 memo 비움. 다른 서버 인스턴스는 최대 5분 — 받아들임 | 추천 | 확인서 빈 칸 채우기가 새 사양을 바로 보게 |
| **G14** | 새 장비 등록(`＋ 재고입력`)도 노트북·데스크탑이면 같은 사양 칸을 B에 씀 | 추천 | 같은 창에 칸을 보여 주고 안 쓰면 지금과 똑같은 "칸은 있는데 저장 안 됨"이 됨 |
| **G15** | 모니터·빔·기타주변기기는 사양 편집 없음. 수정 창의 `CPU종류`·`사양분류`·`RAM(GB)`·`저장용량(GB)` 칸은 시트 모드에서 **저장 안 되는 칸** → 노트북·데스크탑은 사양 칸 편집기로 바꾸고, 다른 품목은 숨김 | 추천 | 실측: 이 네 칸은 지금 `buildRowArray` 가 버림(사용자가 "그 액션이 안 돼서"라고 한 것의 정체). 모니터 B칸은 수식 |
| **G16** | SQL 없음 · 새 표 없음 · 네이버·카톡 쓰기 없음 | 확정 | |

---

## 사용자에게 보여 줄 요약 (한 쪽)

**무엇이 바뀌나요**
- IT 재고 리스트에서 노트북·데스크탑의 `✎`(수정)이나 자산 상세의 `✎ 사양 바꾸기`를 누르면 **CPU · 세대 · RAM · SSD · HDD · 그래픽** 여섯 칸이 나와요.
  예: P2274 — RAM 칸 `16`을 `32`로 고치고 저장 → 구글시트 '사양(PC라벨)' 칸이 `U5/225/16/512/X/내장` → `U5/225/32/512/X/내장`으로 바로 바뀌어요.
- 바꾼 내용은 앱의 자산 이력에 "사양 변경 RAM 16→32"로 남아요(시트 비고 칸엔 안 써요).
- 확인서에 출고 사양(RAM 32GB 등)을 적었다면, 그 줄 `⋯` → `⇄ IT재고 사양도 바꾸기`로 IT재고도 같은 값으로 바꿀 수 있어요. **자동으로 바뀌지는 않아요** — 누르면 "지금 16 → 32" 확인 창이 떠요.

**왜 지금은 안 됐나요**
- 수정 창의 RAM·저장용량 칸은 화면에만 있고 **시트에 써지지 않는 칸**이었어요. 그래서 시트를 직접 고치셨던 거예요.

**함께 고치는 문제(중요)**
- 앱이 장비 줄을 고칠 때(위치 수정, 출고 완료 보고의 '임대중', 실재고 조사 위치 이동 등) 그 줄의 앞쪽 칸을 통째로 다시 써서,
  시트의 **자동 계산 칸(구분·업체명·종료일·오버홀 정보)이 고정 글자로 굳어 버리는** 일이 있었어요. 지금까지 약 70줄(P2274 포함).
  굳은 줄은 임대리스트가 바뀌어도 업체명·종료일이 안 따라오고, 오버홀 정보(CPU·메모리 긴 글)가 안 보여요.
  → 이번에 **앱이 바꾼 칸만 쓰고, 자동 계산 칸은 절대 건드리지 않게** 먼저 고쳐요.

**바꾸지 않는 것**
- 시트의 '메모리'·'SSD' 긴 글 칸("삼성 DDR4-3200 8GB × 2 (총 16GB)")은 **오버홀 기록 파일에서 자동으로 오는 칸**이라 앱이 못 바꿔요. 다음 오버홀 때 새로 기록돼요.
- 구분(등급: 고사·고설 등)은 시트가 사양을 보고 알아서 다시 계산해요. RAM·SSD만 바꾸면 등급은 보통 그대로예요.

**여쭤볼 것(추천을 먼저 적었어요)**
1. "사양표"를 시트의 '사양(PC라벨)' 칸(`U5/225/16/512/X/내장`)으로 이해했어요. 맞나요? — **추천: 예, 이 칸만.** PC에 붙이는 종이 사양표를 앱에서 인쇄하는 것까지 원하시면 따로 말씀해 주세요.
2. 확인서 줄에 `⇄ IT재고 사양도 바꾸기` 단추를 둘까요? — **추천: 예(누를 때만, 자동 아님).**
3. 이미 굳어 버린 약 70줄의 자동 계산 칸을 되살릴까요? — **추천: 예.** 고침을 배포한 뒤 한 번에, 미리 목록을 보여 드리고 해요.
   되살리면 그 줄의 업체명·종료일·구분이 **지금 임대리스트 기준으로 다시 계산**돼서 보이는 값이 바뀔 수 있어요(원래 그래야 맞는 값).

---

## 0. 실측 (2026-11-27, 서비스계정 **읽기 전용** 권한으로 머리줄·사양 칸·수식 여부만 읽음 — 위치·비고·업체명 값은 안 봄)

### 0-1. 노트북·데스크탑 탭 칸 구조 (두 탭 같음, 28칸 A~AB)
| 칸 | 머리줄 | 종류 | 앱이 쓰나(고친 뒤) |
|---|---|---|---|
| A | 구분 | **수식**(B·C·G로 등급 코드 — 노트북 407/433, 데스크탑 713/731) | 안 씀 |
| B | 사양(PC라벨) `CPU 세대 RAM SSD HDD VGA` | **값**(수식 0) | **씀(이번 기능)** |
| C | VGA | **수식**(B 마지막 조각의 숫자) | 안 씀 |
| D | 화면크기(노트북) / 구입처(데스크탑) | 노트북 = **수식**(품목항목 탭에서 모델명으로) / 데스크탑 = 값 | 노트북은 수식이면 거절 |
| E | 발매일(노트북) / 구매단가(데스크탑) | 값 | 안 씀(지금도 안 씀) |
| F | 비고 | 값 | 씀(기존) |
| G | 품목 | **수식**(`=IF(M="","","노트북")`) | 안 씀 |
| H·I·J | 모델명·제조사·위치 | 값 | 씀(기존) |
| K·L | 업체명·종료일 | **수식**(XLOOKUP — '임대리스트' 탭에서 자산번호로) | 안 씀 |
| M | 자산번호 | 값 | 새 줄 만들 때만 |
| N | 시리얼 | 값 | 씀(기존) |
| O | 오버홀날짜 | **수식**(XLOOKUP — '오버홀상세사양'에서 **O~Y 11칸을 펼침**) | 안 씀 |
| P~Y | 담당자·OS·CPU·메인보드·메모리·그래픽카드·SSD·HDD·POWER·케이스 | O 수식이 펼친 칸 | **절대 안 씀** |
| Z·AA·AB | 용도구분·예약자·예약일 | 값 | 예약 함수만(기존) |
- `오버홀상세사양` 탭 = `IMPORTRANGE`(다른 파일 '오버홀사양' 탭) 1037줄, 칸 = 날짜·자산번호·구분·OS·CPU·메인보드·메모리·그래픽카드·SSD·HDD·POWER·케이스·작업자. **P2274 는 없음**(새 기기).
- 보호 범위: 1행(머리줄)만. 같은 탭 안 자산번호 중복: 노트북 0 · 데스크탑 0.
- 모니터 탭: A 화면크기·**B 사양도 수식**, G·K·L·Z 수식 → 사양 편집 대상 아님(G15).

### 0-2. 굳은 줄(앱의 통째 쓰기 흔적)
"그 탭의 A~O 안 수식 칸이 **한 줄에서 전부 함께** 값으로 바뀐" 줄 = `buildRowArray`+`values.update A{r}:O{r}` 의 모양 그대로:
노트북 **26**(A·C·D·G·K·L·O, P2274=183행 포함) · 데스크탑 **14**(A·C·G·K·L·O) + 4(O만 남음) · 모니터 **26**(A·B·G·K·L) + 1 → **약 70줄**.
(일부 칸만 빠진 줄 — 모니터 K·L·Z 25줄, L 28줄 등 — 은 사람이 한 것으로 보고 셈에서 뺌.)
P2274: A `U5고사노`(수식 아님 — 굳음), B `U5/225/16/512/X/내장`, Q~W 빈칸.

### 0-3. B칸(사양 라벨) 모양
- 조각 수: 노트북 6조각 399 · 5조각 13 · 7조각 15 · 4조각 1 · 빈칸 5 / 데스크탑 6조각 679 · 5조각 14 · 빈칸 38. 빗금 옆 띄어쓰기 0.
- 자리별 흔한 값 — 세대: `12`·`10`·`14`(인텔), Ultra 는 모델 번호 `225`·`255`·`125`. RAM: `16`·`32`·`8`·`64`.
  SSD: 노트북 `256`·`512`·`1024` / 데스크탑 `500`·`256`·`512`·`250`·`1024`. HDD: 노트북 `X`·`256`(73줄 — 두 번째 SSD로 보임) / 데스크탑 `2`·`X`·`1`·`512`.
  그래픽: `내장`·`ARC`(108)·`Arc`(41)·`1660S`·`3060`·`3050`·`4060`.
- 결론: 숫자만 적는 관례, TB 는 HDD 에서만 작은 숫자(1·2), SSD 1TB 는 `1024`.

### 0-4. 앱 쪽 사실
- 수정 창(`components/AssetModal.tsx`)의 CPU종류·사양분류·RAM·저장용량·새기기·악성 칸은 시트 모드에서 **저장 안 됨**(`buildRowArray` 가 위치·모델·제조사·시리얼·비고·화면크기만 씀). RAM 칸에 보이는 값은 오버홀 긴 글(T칸).
- 앱에 "사양 라벨 인쇄" 기능은 없음 — `🖨 인쇄`(`PrintLabelsArea`)는 자산번호·모델·품목 70×35mm 라벨만.
- `updateAssetInSheet` 호출: 수정 창 저장(`InventoryPage` → `updateAsset`), `requestRepair`(🔧), 입고완료 귀환자산(`app/receiving/actions.ts:273`),
  실재고 조사 위치 옮김 3곳(`app/stocktake/actions.ts:298·441·560`), 출고 준비 재고 반영(`app/shipment-prep/reportActions.ts:605` — 위치 '임대중'+비고).
- 줄 찾기는 10분 색인(`findAssetAnywhere` → `getCache`) — **읽은 줄의 자산번호를 확인하지 않고 씀**(출고 준비 `applyStockUnit` 만 따로 확인). 줄이 밀리면 남의 줄 A~O를 덮을 수 있음. 지우기(`deleteRowAt`)도 확인 없음.
- 새 줄 만들기(`createAssetInSheet` append)는 A~O에 수식 칸을 빈 글자로 넣음 → 앱으로 등록한 줄은 처음부터 자동 계산 없음(이번 범위 밖, §6 R8).

---

## 1. 목표와 쓰는 사람
- 한 줄 목표: **노트북·데스크탑의 사양(특히 RAM·SSD)을 앱에서 바꾸면 IT재고 시트 '사양(PC라벨)' 칸이 바로 바뀌고 이력이 남는다. 그러면서 시트의 자동 계산 칸은 절대 망가뜨리지 않는다.**
- 쓰는 사람: IT팀원 PC(IT 재고 리스트 수정 창) · 창고·작업대에서 핸드폰(자산 상세 `✎ 사양 바꾸기` — 램 꽂고 바로) · 출고 준비 중 확인서 상세(PC·핸드폰).

## 2. 재사용·확장 지점
| 파일:함수 | 어떻게 |
|---|---|
| `lib/inventory/sheets.ts` `updateAssetInSheet` | **고침(0단계)** — 같은 품목이면 칸 단위 쓰기 `writeAssetCells`(새, 파일 안) 로. 품목 바꾸기(새 탭 추가 → 원래 줄 지움)는 그대로 + 지우기 전 확인 |
| `lib/inventory/sheets.ts` `buildRowArray`·`createAssetInSheet` | 새 줄에 B(사양) 씀(G14). 수식 칸 처리는 범위 밖 |
| `lib/inventory/sheets.ts` `getCache`·`findAssetAnywhere`·`mapRowToAsset`·`HeaderMap.specCodeCol/gubunCol` | 그대로 씀. 색인이 틀리면 한 번 새로 만들고 다시 |
| `lib/inventory/sheets.ts` 새 export `readAssetSpecFromSheet`·`updateAssetSpecInSheet` | 사양 창 열 때 지금 값 · 사양만 쓰기(둘 다 `writeAssetCells` 같은 줄 읽기 사용) |
| `lib/inventory/movements.ts` `logAssetMovement` | 반환을 `Promise<boolean>`(실패 false)로 — 기존 호출부는 무시하니 그대로 |
| `lib/inventory/assetIndex.ts` `cachedIndex`·`memo` | tag 추가 + `forgetAssetBriefs()` (G13) |
| `lib/salesConfirms/stockSpec.ts` `specFromStockLabel` | 읽기 규칙 그대로. 거꾸로(확인서 값 → 라벨 조각)는 새 순수 파일에 |
| `lib/salesConfirms/specCompare.ts` `sameSpecValue` | 확인서 값과 IT재고 라벨이 다른지 판단(16GB=16, 1TB=1024GB) |
| `lib/syncFailure.ts` `sheetFailReason` | 시트 실패 이유 문구 |
| `app/actions.ts` `updateAsset`·`requestRepair` | `before` 받기·넘기기, 경고 돌려주기. 새 액션 `getAssetSpec`·`updateAssetSpec` |
| `components/AssetModal.tsx`·`AssetDetailModal.tsx`·`InventoryPage.tsx` | 사양 칸 편집기, `✎ 사양 바꾸기`, before 넘기기·주황 경고 |
| `components/salesConfirms/SlotTableRows.tsx` `fillFromStock`·⋯ 펼침 | IT재고 라벨을 기억(지금은 hint 글자로만) → 다르면 `⇄ IT재고 사양도 바꾸기` |

## 3. 데이터 설계
**SQL 없음.** 시트 칸은 §0-1. 기록은 기존 `it_asset_movements`(RLS 켜고 정책 없음 — 그대로, service_role 서버에서만).

### 3-1. 새 순수 파일 `lib/inventory/specLabel.ts` (import 는 `import type` 만 — Node 로 바로 시험)
```ts
export const SPEC_SLOTS = ['CPU', '세대', 'RAM', 'SSD', 'HDD', '그래픽'] as const;
export type SpecSlot = (typeof SPEC_SLOTS)[number];
/** 6조각이면 조각 배열, 아니면 null(글자 통째 고치기) — 빈 라벨은 ['', …6개] */
export function splitSpecLabel(label: string): string[] | null;
/** 사람이 친 값 → 시트 관례 글자. 오류면 { error } — '/' 포함·빈 값(→ 'X' 쓰라고)·20자 넘음 */
export function normalizeSlot(slot: SpecSlot, input: string): { value: string } | { error: string };
/** before 라벨의 바뀐 자리만 갈아 끼움(나머지 조각 글자 그대로) */
export function replaceSlots(before: string, changes: Partial<Record<SpecSlot, string>>): string;
/** 이력·확인 창 문구 — "RAM 16→32, SSD 256→512" */
export function describeSpecChange(before: string, after: string): string;
/** 확인서 출고 값(SalesSpec: RAM '32GB'·SSD '1TB'·HDD 'X'·그래픽) → 라벨 조각 제안. CPU·세대는 제안 안 함, 자신 없으면 그 자리 빼기 */
export function stockLabelPatchFromSpec(spec: SalesSpec): Partial<Record<'RAM' | 'SSD' | 'HDD' | '그래픽', string>>;
```
변환 규칙(G5): RAM `32GB`/`32G`/`32` → `32`, 그 밖(`16GB+8GB` 등) → 제안 없음 · SSD `512GB`→`512`, `1TB`→`1024`, `2TB`→`2048` · HDD `X`/`없음`/`-`→`X`, `2TB`→`2`, `1TB`→`1`, `500GB`→`500` ·
그래픽 `내장`→`내장`, `RTX 3060`·`GTX 1660 SUPER`→ 앞말(RTX·GTX·GT·RX·NVIDIA·GeForce) 떼고 띄어쓰기 없는 한 낱말(`3060`·`1660SUPER` 는 자신 없음 → 제안 없음 · `1660S` 그대로) — 애매하면 제안 없음(사람이 창에서 적음).
되돌려 읽기 확인: `specFromStockLabel(replaceSlots(label, patch))` 의 RAM·SSD·HDD 가 확인서 값과 `sameSpecValue` 로 같아야 함(qa 시험).

### 3-2. 시트 쓰기 규칙 — **integration-rules 가 볼 기준**
1. **쓰는 칸 허용 목록**(같은 품목 수정): B 사양(노트북·데스크탑만), F 비고, H 모델명, I 제조사, J 위치, N 시리얼, D 화면크기(그 칸이 수식이면 거절). 새 줄 만들 때만 M. 예약은 기존 함수. **그 밖의 칸은 어떤 경로로도 안 씀.**
2. **쓰기 직전 그 줄을 다시 읽음** — `spreadsheets.get`(ranges `'<탭>'!A{r}:AB{r}`, includeGridData, fields `sheets(data(rowData(values(formattedValue,userEnteredValue))))`) 한 번으로 **보이는 값과 수식 여부를 같이**.
3. **자산번호 확인**: 읽은 줄 M칸(trim·대문자) = 대상이 아니면 그 품목 색인을 지우고(`cacheByCategory.delete`) 한 번 새로 만들어 다시(읽기 +2). 그래도 다르면 **안 씀** — "IT재고 시트 줄 위치가 바뀌어 못 찾았어요 — 잠시 뒤 다시".
4. **수식 칸은 안 씀**: 바꾸려는 칸의 `userEnteredValue.formulaValue` 가 있으면 그 칸은 쓰지 않고 경고(`화면크기 칸은 시트 자동 계산이라 앱에서 안 바꿔요`). 사양 B칸이 수식이면(모니터 등) 거절.
5. **바뀐 칸만**: 쓸 값(trim) = 지금 시트 보이는 값(trim)이면 안 씀. 바꿀 칸이 0개면 쓰기 API 호출 0.
6. **동시 수정(G8)**: `before` 가 있으면 바꿀 칸마다 지금 시트 값 = before 값이어야 함 — 하나라도 다르면 **전부 안 씀**, `conflict`(칸 이름·지금 값) 돌려줌.
   `before` 는 **모든 호출부가 넘김**: 수정 창 = 열 때의 Asset, `requestRepair` = 화면 Asset(지금은 화면의 옛 모델·비고까지 다시 써 버림), 입고·실재고·출고 준비 = 방금 읽은 Asset.
   `before` 가 없으면(혹시 남은 호출) 지금 시트 값과 비교만 — 동시 수정 검사 없음.
7. **한 번에 쓰기**: `spreadsheets.values.batchUpdate` 한 요청, 칸마다 단일 칸 범위(`'<탭>'!J183`), `valueInputOption: 'RAW'`(G7). A~O 같은 넓은 범위 `values.update` 는 **없어야 함**.
8. **사양 칸 값**: `replaceSlots` 결과만(서버가 다시 계산 — 화면이 보낸 after 글자를 그대로 믿지 않고 before 조각 + 바뀐 자리로 다시 만들어 같은지 확인). 6조각 아닌 라벨은 통째 글자(빗금 사이 빈 조각·앞뒤 공백 정리 없이 사람이 친 그대로, 60자 이내).
9. **지우기 전 확인**: `deleteRowAt` 앞에서 그 줄 M칸을 다시 읽어 대상인지(품목 바꾸기·🗑 둘 다). 다르면 안 지움.
10. **이력**: 시트 성공 뒤 `logAssetMovement`(memo G9). false 면 결과 `warnings` 에 "시트는 바뀌었는데 자산 이력에 못 남겼어요". 위치가 바뀐 기존 '위치 수정' 기록은 그대로.
11. **굳은 줄 안내(G3)**: 같은 줄 읽기에서 A 또는 C 가 수식이 아니고, CPU·세대·그래픽 자리가 바뀌었으면 `warnings` 에 "이 줄은 구분(등급) 자동 계산이 멈춰 있어요 — 등급이 안 바뀔 수 있어요".
12. **문구·로그**: 자산번호·칸 이름·HTTP 상태만. 비고·업체명 등 줄 값 통째를 로그·오류에 넣지 않음. 시트 실패 이유는 `sheetFailReason`.
13. **한도(G12)**: 429 면 다시 시도 안 함("1분 뒤 다시"). 사양 창 열기 = 읽기 1(+색인 2).
14. **출고 준비 재고 반영 경로**(`applyStockUnit`)는 결과가 **J(위치)·F(비고) 두 칸만 바뀌는지** — 그 밖 동작(같은 날 이력 두 번 안 씀·자산번호 다르면 안 씀)은 그대로.

### 3-3. 서버 액션 모양(B·C 개발자가 이것만 보고 화면을 만듦 — `app/actions.ts`)
```ts
export type ActionResult = { ok: true; warnings?: string[] } | { ok: false; error: string; conflict?: { field: string; current: string } };
export async function updateAsset(originalAssetId: string, asset: Asset, before?: Asset): Promise<ActionResult>;

export type AssetSpecRead =
  | { ok: true; assetId: string; category: '노트북' | '데스크탑'; label: string; slots: string[] | null;
      gubun: string; autoCalc: boolean; // A·C 가 수식인지
      overhaul: { cpu: string; ram: string; ssd: string; hdd: string; gpu: string } } // 읽기만(참고)
  | { ok: false; error: string };
export async function getAssetSpec(assetId: string, categoryHint?: string): Promise<AssetSpecRead>;

export type AssetSpecSave =
  | { ok: true; label: string; change: string; warnings: string[] }   // change = "RAM 16→32"
  | { ok: false; error: string; conflict?: { current: string } };
export async function updateAssetSpec(input: {
  assetId: string; category: string; before: string; after: string;
  source: 'inventory' | 'confirm'; sourceNote?: string; // '확인서 #순번' — 이력 메모 끝에만
}): Promise<AssetSpecSave>;
```
- `updateAssetSpec` 는 `source: 'inventory'` 일 때만 `revalidatePath('/')`. 둘 다 `forgetAssetBriefs()` + tag revalidate(G13).
- 시트 모드가 아니면(`DATA_SOURCE !== 'sheets'`) "구글시트 모드에서만 돼요".

## 4. 화면 흐름

### 4-A. IT 재고 리스트 — PC
1. 표에서 노트북·데스크탑 줄 `✎` → 수정 창. 기존 `CPU종류·사양분류·RAM·저장용량` 칸 자리에 **"사양(PC라벨)" 여섯 칸**(CPU · 세대 · RAM(GB) · SSD(GB) · HDD · 그래픽) — 시트 라벨을 나눠 채움.
   아래 흐린 글씨 미리보기 `U5/225/16/512/X/내장 → U5/225/32/512/X/내장`(바뀐 자리 굵게). 그 아래 접힌 "오버홀 때 잰 값(참고 · 앱에서 못 바꿈)" CPU·메모리·SSD·HDD 긴 글.
2. 6조각이 아닌 라벨이면 여섯 칸 대신 글자 한 칸 + "칸 수가 달라 통째로 고쳐요".
3. `저장` → `updateAsset(원래번호, 새값, 열 때 값)` 하나로 위치 등과 같이 씀. 결과 경고가 있으면 주황 알림(저절로 안 닫힘), 충돌이면 빨강 "그 사이 시트에서 바뀜 — 다시 열기".
4. 자산번호를 누른 상세 창 맨 위 라벨 옆 `✎ 사양 바꾸기` → 사양 창(아래 4-B와 같은 창). 저장 뒤 상세 맨 위·작업 이력에 바로 보임.
   상세의 CPU·메모리·SSD·HDD 칸 제목 옆에 "(오버홀 기록)" 표시.

### 4-B. 핸드폰(≤640px, 창고) — 자산 상세 → `✎ 사양 바꾸기`
1. 아래 시트 창: `getAssetSpec` 로 **지금 시트 값을 새로 읽어** 여섯 칸(3×2, 입력 16px). RAM·SSD 는 숫자 자판(`inputMode="numeric"`), HDD 는 글자 칸 + `X(없음)` 단추, 그래픽은 흔한 값 고르기(datalist: 내장·ARC·3060·1660S·4060).
2. 고친 자리 강조 + 한 줄 미리보기 → `IT재고에 저장`.
3. 결과: "저장했어요 — RAM 16→32" / 주황 경고 / 충돌이면 새 값을 보여 주고 다시.
- 수정 창(4-A)도 핸드폰에서 같은 여섯 칸 배치.

### 4-C. 확인서 상세(Q2 — 출고 준비 중 RAM 증설)
1. 장비 줄에 자산번호를 넣으면 지금처럼 IT재고에서 빈 칸을 채우고 `IT재고: U5/225/16/512/X/내장` 이 보임 — 이 라벨을 화면 상태로 기억.
2. 출고 사양을 `… / 32GB / …` 로 적으면(칸별 값 RAM·SSD·HDD·그래픽 중 IT재고와 다른 자리) 줄 아래 흐린 한 줄 "IT재고는 16GB — `IT재고도 바꾸기`", `⋯` 안에도 `⇄ IT재고 사양도 바꾸기`.
3. 누르면 4-B 와 같은 사양 창 — 지금 시트 값을 새로 읽고, **제안 값(`stockLabelPatchFromSpec`)을 미리 넣은 상태**. CPU·세대는 안 건드림. 사람이 확인·수정 → `IT재고에 저장`(`source:'confirm'`).
4. 확인서 값(④)·출력·차이 표시는 **안 바뀜**. 저장 뒤 줄의 `IT재고:` 글자만 새 라벨로.
- 노트북·데스크탑이 아닌 자산번호(모니터 등)·IT재고에 없는 번호면 단추 안 보임.

## 5. 작업 분해 (파일이 겹치지 않게)

**흐름**: 팀장이 이 설계의 §3-3 모양 확정 → integration-rules(구현 전 — §3-2 기준 확인) → **developer A(0단계 먼저, 따로 배포 가능)** ∥ ui-designer →
developer B(A 의 `specLabel.ts` 가 나온 뒤) → developer C(B 의 사양 창이 나온 뒤) → integration-rules(구현 뒤 diff) → qa-checker → deploy-check → 팀장 라이브 1건.

| 누구 | 할 일 | 파일(이것만) |
|---|---|---|
| **developer A** (model: opus 권장 — 시트 쓰기 핵심) | ① `lib/inventory/specLabel.ts` 새로(§3-1, 순수) — **가장 먼저** 끝내서 B·C에 넘김 ② `writeAssetCells`(§3-2 1~9) + `updateAssetInSheet` 같은 품목 경로를 그것으로, `deleteRowAt`·`deleteAssetFromSheet` 지우기 전 확인, `createAssetInSheet` B칸, `readAssetSpecFromSheet`·`updateAssetSpecInSheet` ③ `logAssetMovement` 반환 boolean ④ 색인 tag·`forgetAssetBriefs` ⑤ `updateAsset(…, before)`·`requestRepair` before·`getAssetSpec`·`updateAssetSpec` ⑥ 다른 호출부에 before 한 줄씩. 파일 머리 주석(:343 "O열까지만" 설명)을 실측 칸 구조로 바꿔 씀 | `lib/inventory/specLabel.ts`(새) · `lib/inventory/sheets.ts` · `lib/inventory/movements.ts` · `lib/inventory/assetIndex.ts` · `app/actions.ts` · `app/receiving/actions.ts`(273 한 줄) · `app/stocktake/actions.ts`(298·441·560) · `app/shipment-prep/reportActions.ts`(605 한 줄) |
| **ui-designer** | 사양 여섯 칸(PC 한 줄 6칸 / 핸드폰 3×2)·미리보기 강조·"오버홀 기록" 접힘·상세 `✎ 사양 바꾸기` 자리·확인서 줄 아래 안내 한 줄의 CSS. 마크업은 보고에 클래스 이름으로만 | `app/globals.css`(새 클래스 묶음 하나, 핸드폰 블록 덧붙임) |
| **developer B** | `SpecSlotsEditor`(여섯 칸·통째 글자 칸, 미리보기 — `specLabel.ts` 만 씀) · `SpecChangeDialog`(열 때 `getAssetSpec`, 저장 `updateAssetSpec`, 경고·충돌 — props `{assetId, categoryHint, initialPatch?, source, sourceNote?, onSaved(label)}`) · 수정 창 칸 바꾸기(G15)·before 넘기기 · 상세 창 링크·"(오버홀 기록)" · `InventoryPage` 주황 경고 · 설명서 `inventory` 꼭지 `register`·상세 창 (`updated` 날짜) | `components/inventory/SpecSlotsEditor.tsx`(새) · `components/inventory/SpecChangeDialog.tsx`(새) · `components/AssetModal.tsx` · `components/AssetDetailModal.tsx` · `components/InventoryPage.tsx` · `lib/manual/docs/inventory.ts` |
| **developer C** (Q2 가 예일 때) | 확인서 줄: `fillFromStock` 결과 라벨 기억, 출고 칸별 값과 다른 자리 판단(`stockLabelPatchFromSpec`+`sameSpecValue`), 줄 아래 안내·`⋯` 단추 → B 의 `SpecChangeDialog`(`source:'confirm'`, `initialPatch`). 확인서 저장·출력 코드는 안 건드림 · 설명서 `confirm-form` 상세 꼭지 | `components/salesConfirms/SlotTableRows.tsx` · `lib/manual/docs/shipping.ts` |
| **db-schema** | 없음(SQL 없음. 시트 칸 구조는 §0 실측) | — |
| **integration-rules** | 구현 전: §3-2 기준 확정(특히 G7 RAW 로 바꾸는 영향, `values.batchUpdate` 가 한꺼번에 적용되는지). 구현 뒤: `sheets.ts` diff + before 넘기는 호출부 전부 + 출고 준비 재고 반영이 J·F 두 칸만인지. 실패면 그 코드 푸시 안 함 | 읽기만 |
| **qa-checker** | §8 목록 | 읽기만 |
| **팀장** | `lib/releases.ts` 맨 위 · CLAUDE.md 새 절 "IT재고 시트 칸 구조 — 앱이 쓰는 칸·수식 칸"(§0-1 표 요약 + §3-2 규칙) · 라이브 1건 확인 | `lib/releases.ts` · `CLAUDE.md` |
| **3단계(Q3 가 예일 때, 따로)** | 굳은 줄 되살리기 한 번: 읽기(FORMULA) 1회로 "그 탭 대부분이 수식인 칸에서 수식이 빠진 줄" 목록 → 사용자에게 줄 수·자산번호 목록 → 승인 뒤 같은 칸 성한 줄에서 `copyPaste`(PASTE_FORMULA) 한 요청. 앱 화면 없이 팀장 일회 스크립트(저장소 밖), integration-rules 검사 | 스크래치 스크립트 |

## 6. 위험 · 열린 질문

### 열린 질문(사용자에게 — 위 요약과 같음)
- **Q1** "사양표" = 시트 '사양(PC라벨)' 칸? → 추천: 예, 이 칸만. 종이 사양표 인쇄는 원하면 따로.
- **Q2** 확인서 줄에 `⇄ IT재고 사양도 바꾸기` 단추? → 추천: 예(누를 때만). 아니오면 developer C 빠짐.
- **Q3** 굳은 약 70줄 되살리기? → 추천: 예, 0단계 배포 뒤 목록 보여 드리고 한 번에.

### 팀장이 알 것(위험)
- **R1(가장 큼)** 0단계는 출고 준비 재고 반영·실재고 조사·입고완료·수리요청이 같이 쓰는 시트 쓰기 함수를 바꿈 → integration-rules 전후 + 배포 뒤 1건을 "그 줄 FORMULA 전후 비교"로 확인(바뀐 칸만 달라야 함). 시험용 시트가 없으니 **사용자에게 한 대를 정해 받아**(예 P2274 RAM 실제 교체 건) 그 줄로.
- **R2** RAW 로 바꾸면 USER_ENTERED 가 하던 자동 변환이 사라짐 — 앱이 쓰는 칸은 전부 글자라 이득(시리얼 앞 0 보존). integration-rules 가 확인.
- **R3** 동시 수정 충돌은 아무것도 안 씀 → 사람이 다시 열어야 함(드묾). 출고 준비 재고 반영은 읽고 몇 초 안에 쓰므로 충돌이 나면 기존 "재고 다시 반영"으로.
- **R4** 굳은 줄은 사양을 바꿔도 구분·VGA·업체명이 안 따라옴 — 3단계 전까지 주황 안내로만.
- **R5** 색인(5분) — 다른 서버 인스턴스는 최대 5분 옛 사양으로 확인서 빈 칸을 채울 수 있음(받아들임).
- **R6** 노트북 HDD 자리에 `256`(두 번째 SSD) 73줄 — 칸 이름 "HDD(두 번째 저장장치)", 안내 "숫자만, GB 기준 · 1·2 는 TB".
- **R7** 로그인이 없어 이력의 "누가"는 빈칸(지금과 같음).
- **R8(범위 밖, 후속)** 앱으로 **새로 등록한 줄**(입고완료 등)은 처음부터 수식이 없음 → 구분·업체명·종료일·오버홀 칸이 안 채워짐. 3단계 도구로 같이 채울 수 있음 — 다음에 결정.
- **R9(범위 밖)** 수정 창의 `새기기`·`악성` 체크도 시트 모드에선 저장 안 됨(비고 글에서 계산). 데스크탑 제조사 `조립PC`는 제조사 고르기 목록에 없음(안 건드리면 그대로 유지됨). 다음에.

## 7. 하지 않을 것
- 시트 긴 글 상세 칸(P~Y)·`오버홀상세사양`·그 원본 파일 쓰기.
- 구분(A)·VGA(C)·품목·업체명·종료일·오버홀날짜 칸 쓰기(수식).
- 모니터·빔·기타주변기기 사양 편집.
- 사양 라벨(종이 스티커) 인쇄 — Q1 답에 따라 다음에.
- 확인서 출고 값 → IT재고 **자동** 반영(완료 보고 때 자동으로 바꾸기 포함). 단추로만.
- 시트 비고(F)에 사양 변경 글 남기기.
- 앱으로 새로 만든 줄에 수식 채우기(R8), 새기기·악성 저장(R9).
- Supabase 모드(`DATA_SOURCE='supabase'`)의 사양 칸.

## 8. 검사 기준 (qa-checker · integration-rules)
1. `npx tsc --noEmit` · `npm run build`(prebuild 포함).
2. Node 로 `lib/inventory/specLabel.ts` 바로 시험: `splitSpecLabel` — `I5/12/16/512/2/1660S`(6) · `U5/225/16/512/X/내장`(6) · `U5/225/16//512/X/내장`(7 → null) · `M2/8/256/X/내장`(5 → null) · ''(빈 6칸).
   `normalizeSlot` — RAM `32GB`→`32`, SSD `1TB`→`1024`, HDD `x`·`없음`→`X`, `2TB`→`2`, 조각에 `/` → 오류, 빈 값 → 오류.
   `replaceSlots` — `U5/225/16/512/X/Arc` 에 RAM 만 → `U5/225/32/512/X/Arc`(Arc 글자 그대로). `stockLabelPatchFromSpec` 되돌려 읽기(§3-1)가 `sameSpecValue` 로 같음.
3. grep: `lib/inventory/sheets.ts` 의 같은 품목 수정 경로에 `values.update` 와 `A${…}:` 넓은 범위가 없음 · 쓰기 칸 허용 목록 밖 열(A·C·G·K·L·O·P~Z)을 쓰는 코드 없음 · `valueInputOption: 'RAW'`.
4. `updateAssetInSheet`/`updateAsset` 호출부 7곳(`InventoryPage`·`requestRepair`·입고·실재고 3·출고 준비)이 모두 before 를 넘김.
5. 로그·오류 문구에 비고·업체명 값 통째 없음(자산번호·칸 이름·상태만).
6. 핸드폰 640px: 수정 창·사양 창 여섯 칸 3×2, 입력 16px, HDD `X` 단추, 아래 시트 창이 서랍(z 60) 위.
7. 확인서: 단추를 눌러도 ④ 값·출력·차이 표시 안 바뀜, 확인서 상세 화면에서 시트 5탭 읽기가 늘지 않음.
8. 설명서 `inventory`·`confirm-form` 고침 + `updated` 날짜, `lib/releases.ts`, CLAUDE.md 새 절.
9. 라이브(팀장, 사용자가 정한 한 대): 저장 전후 그 줄을 FORMULA 로 읽어 **B(와 고친 칸)만** 달라짐 · A·C 수식 그대로(굳은 줄이면 주황 안내가 떴는지) · 자산 이력 한 줄 · 출고 준비 재고 반영 한 건 뒤 J·F 만 달라짐.

## 연동 규칙 기준 (integration-rules 구현 전)

검사 2026-11-30, 연동희. 결과: **통과(조건부)** — 설계 방향(바뀐 칸만·수식 칸 안 씀·자산번호 재확인·RAW·한 번에 batchUpdate)은 규칙에 맞음. A(설계에 더할 것)를 구현에 반영하고, B~D(구현 후 대조 기준)를 diff 에서 하나씩 대조한다. 하나라도 어기면 "이 코드는 푸시 금지".
근거 코드(2026-11-30): `lib/inventory/sheets.ts` updateAssetInSheet(:504, values.get 한 줄 → buildRowArray → values.update A:O USER_ENTERED), createAssetInSheet(:394, append USER_ENTERED), deleteRowAt(:442, 확인 없음), `app/shipment-prep/reportActions.ts` applyStockUnit(:585~621).

### A. 설계 3-2 에 빠진 규칙 (구현 전 더할 것)
- **A1 (가장 중요) 충돌·자산번호 불일치·줄 못 찾음은 반드시 throw.** 지금 applyStockUnit(:605)은 updateAssetInSheet 가 안 던지면 "성공"으로 보고 result 'applied'(stock_applied 에 들어감)·이력 기록까지 한다. 설계 3-3 은 충돌을 ActionResult.conflict 로 "돌려주는" 모양이라, 시트 쓰기 함수가 값을 돌려주고 안 던지면 **안 쓴 줄이 '반영됨'으로 기록**된다(재고 반영 상자가 거짓 초록). 시트 쓰기 함수는 실패·충돌·불일치면 던지고(전용 오류 클래스), updateAsset 같은 화면 액션만 그것을 ok:false + conflict 로 바꿈. 값으로 돌려주는 warnings 는 "쓰기가 성공한 뒤"의 것(이력 실패·굳은 줄 안내)만.
- **A2 허용 칸은 열 글자가 아니라 머리줄 이름(역할)로.** 3-2-1 의 B·F·H·I·J·N·D 는 노트북·데스크탑 기준. 5탭의 머리줄이 다르므로(모니터 B 수식 등) 허용 목록 = HeaderMap 의 specCodeCol·remarkCol·modelCol·brandCol·locationCol·serialCol·screenCol 역할만, 못 찾음(-1)이면 그 칸 안 씀. 허용 역할 밖이면 던지는 방어 한 줄을 둘 것. 사양(B)은 카테고리가 노트북·데스크탑일 때만, 읽은 formulaValue 로도 한 번 더 막음.
- **A3 읽기 횟수는 지금보다 늘리지 않음.** 지금 updateAssetInSheet 는 values.get 1회. 새 판은 그것을 spreadsheets.get(grid) 1회로 **바꾸는** 것이어야 하고 그 위에 더하면 안 됨. 출고 준비 applyStockForReport 는 16대를 반복문으로 돌림 → 한 대당 지금 읽기 2(getAssetFromSheets 1 + updateAssetInSheet 1)·쓰기 1. 새 판도 한 대당 읽기 2·쓰기 1 이하(16대 = 읽기 32·쓰기 16, 분당 60 이내). 줄 어긋남 재색인(+읽기)은 한 호출에 한 번만, 반복문 안에서 탭을 연달아 다시 읽지 않음. 429 면 재시도 안 함(던짐 → sheetFailReason 문구).
- **A4 쓰기-읽기 틈**: 구글시트는 조건부 쓰기가 없어 읽기 → 비교 → 쓰기 사이 틈이 남음. 읽기 직후 같은 함수 안에서 바로 쓰기(중간에 이력 기록·색인 갱신 등 다른 await 두지 말 것). 완전히 막는 건 불가 — 구현 보고에 "남은 위험" 한 줄.
- **A5 비교는 양쪽 trim + 같은 뜻 정규화.** 화면 Asset 의 screen '-' 는 빈 칸으로(지금 buildRowArray 와 같음), 읽은 보이는 값(FORMATTED)과 trim 해서 같으면 "안 바뀜". 이게 빠지면 화면크기 칸이 매번 바뀜으로 잡혀 수식 칸(노트북 D)에 쓰려 들거나 거짓 충돌이 남.
- **A6 품목 바꾸기(다른 탭으로)**: 새 탭 createAssetInSheet → 성공 뒤 deleteRowAt 순서 유지, 지우기 직전 원래 줄 M칸 재확인(설계 9). 지우기가 거절·실패하면 오류로 알리되 새 줄은 지우지 않고 "자산번호가 두 탭에 있다" 안내. 원래 줄의 수식·P~Y·예약자·예약일이 줄과 함께 사라지는 건 지금도 그러함(범위 밖, 남은 위험으로 적음). 이 경로의 사양 B 이월은 원래·새 탭이 둘 다 노트북·데스크탑일 때만(모니터 "삼성 24인치" 같은 글을 노트북 B 로 옮기면 안 됨).
- **A7 deleteAssetFromSheet 도 같은 확인**: 이미 줄을 읽고 있으니(:567) 그 M칸 = 대상이 아니면 안 지움(그 읽기를 활용 — 읽기 추가 없음).
- **A8 로그·문구에 줄 값 통째 금지**: console.error 에 자산번호·칸 이름·HTTP 상태만. 충돌 안내의 "지금 값"은 화면 응답에만(해당 칸 한 개), 서버 로그엔 안 남김. applyStockUnit 의 message(→ stock_issues)에도 비고·업체명 글을 넣지 말 것.

### B. 구현 후 대조 기준 — 출고 준비 재고 반영(바뀌면 안 되는 것)
reportActions.ts 는 0단계에서 updateAssetInSheet 호출 줄(:605)에 before 인자 하나 외에 diff 가 없어야 한다(그 밖 줄이 바뀌면 이유 확인).
1. 위치 칸(J) 최종 글자 = `임대중` (앞뒤 공백 없음). RAW 여도 같음.
2. 비고 칸(F) 최종 글자 = `기존비고.trim()` + ` / ` + `yy.mm.dd 업체명`(기존이 비면 태그만). kstStamp() 형식 yy.mm.dd(한국 날짜, 두 자리 연·월·일), 업체명 비면 `출고`. kstStamp·tag·history 조립(:601~604) 글자 한 자도 안 바뀜.
3. 그 줄에서 바뀌는 칸은 J·F 둘뿐. applyStockUnit 은 asset 을 통째로 펼쳐 넘기므로 "같은 값이면 안 씀"(3-2-5)이 지켜져야 함 — batchUpdate data 의 범위가 J·F 두 개를 넘으면 실패. already 면 쓰기 호출 0.
4. "이미 반영됨" 판정 그대로: location.trim()==='임대중' && history.includes(tag) 면 시트 쓰기·이력 모두 건너뜀 → applied. getAssetFromSheets 가 돌려주는 location·history 가 trim 된 보이는 값(cell() trim)이라는 전제도 그대로.
5. 줄 재확인 그대로: asset.assetId.trim().toUpperCase() !== id → result 'error', 메시지 `IT재고 시트 줄 위치가 바뀌어 다른 줄(…)이 읽혀서 안 썼어요 — 10분쯤 뒤 다시 반영해 주세요`, 시트 안 씀. 못 찾음 → 'not_found', `IT재고에 없는 자산번호예요 — 번호가 맞는지 확인해 주세요`. (0단계의 새 확인은 두 번째 방어선일 뿐 대체가 아님.)
6. 결과 의미 불변: 쓰기 성공 → applied(stock_applied 에 번호 추가, stock_issues 에서 지움). 던짐(충돌·불일치·429·403·연결) → catch → 'error', `IT재고 시트에 못 썼어요(${sheetFailReason(err)})`(→ stock_issues). **A1 때문에 충돌·불일치는 반드시 던져서 이 error 로 가야 함** — 조용한 성공이면 실패. not_found/error 두 이유 값·PrepStockIssue['reason'] 타입 변경 없음.
7. 이력 두 줄 유지: (a) updateAssetInSheet 안의 "위치 수정"(위치가 실제로 바뀐 때만 it_asset_movements, from=옛 위치·to='임대중', memo `위치 수정`) (b) applyStockUnit 의 `출고 준비 완료 보고 — 업체명 (날짜 종류)`(from/to 모두 null). 한 줄로 합치거나 memo 를 바꾸면 실패. 사양 기능의 새 memo(G9)는 updateAssetSpec 경로에만.
8. retryPrepStock·stockTargetIds·6대 한도·recordStockOutcome·clearStockIssues, sendPrepReport 의 after() 연결, 카톡(buildPrepMessage·enqueueOutbox·KAKAO_ROOM '! IT 출고')·confirmLink — diff 0.
9. 분당 한도: 16대 완료 보고 한 번 = 시트 읽기 ≤ 32·쓰기 ≤ 16. 한 대당 spreadsheets.get(grid) 가 1회를 넘지 않음, 반복문 안에서 다른 탭 목록 재읽기 없음.
10. 쓰기 범위 grep: sheets.ts 같은 품목 수정 경로에 values.update 없음, `A${…}:`·columnLetter(newRow.length - 1) 같은 넓은 범위 없음, batchUpdate data[].range 가 모두 한 칸(탭!J183), valueInputOption 'RAW'. buildRowArray(…, base) 로 기존 줄을 깔아 통째로 쓰는 호출 없음.

### C. values.batchUpdate 와 RAW vs USER_ENTERED
- **부분 성공**: spreadsheets.values.batchUpdate 는 보통 한 요청으로 검증·적용돼 전부 되거나 전부 안 되지만, **공식적으로 all-or-nothing 을 보장하진 않음**(공식 원자성 보장은 spreadsheets.batchUpdate 쪽). 구현은 "일부만 써졌을 수 있다"고 가정: 실패하면 던지고(A1), 같은 저장을 다시 하면 "쓸 값 = 지금 값인 칸은 건너뜀"(3-2-5)으로 이어서 완성되게. 그러려면 **동시 수정 판정은 "바꿀 칸 중 지금 값이 before 도 새 값도 아닌 칸이 있을 때만 충돌"**(새 값과 이미 같은 칸은 충돌 아님) — 이 문장이 없으면 부분 성공 뒤 재시도가 거짓 충돌. 출고 재고는 J 만 '임대중'·F 미갱신으로 끊겨도 already 가 거짓(history 에 tag 없음)이라 F 를 이어 써 수렴함 — 구현 후 이 시나리오를 시험 1건으로 확인.
- **RAW 로 바뀔 때 달라지는 것**(바뀐 칸만 쓰므로 영향은 그 칸에만):
  - 위치(J)·모델명(H)·제조사(I)·비고(F)·사양(B): 글자는 그대로, 달라지는 건 날짜·숫자·수식 자동 변환이 없어지는 것뿐(예: `12/16` 이 날짜가 되던 것, `=`·`+` 로 시작하는 글이 수식이 되던 것이 막힘 — 이득). 비고 `26.11.27 업체명` 은 그대로.
  - 시리얼(N): 숫자만이거나 0 으로 시작하면 USER_ENTERED 는 숫자로 바꿔 앞 0 을 잃거나 1.23E+12 로 보였음 → RAW 는 글자로 보존(이득). 단 같은 글자를 다시 쓰지 않음(3-2-5)이 지켜져야 숫자형 칸이 글자로 안 바뀜.
  - 화면크기(D, 노트북은 수식이라 거절): 수식 아닌 줄에서 15.6 을 쓰면 USER_ENTERED 는 숫자, RAW 는 글자. 앱이 D 를 바꿀 때만 쓰므로 영향 드묾 — 구현 보고에 "D 는 RAW 글자로 저장" 명시.
  - 칸 서식이 날짜·숫자로 지정된 줄: RAW 는 서식을 안 바꾸고 글자만 넣음 → 보이는 모습이 서식에 따라 다를 수 있음(라이브 1건에서 위치·비고 전후 보이는 값 비교).
  - 예약 칸(writeReservationCells)은 이번에 안 바꿈 — 예약일이 USER_ENTERED 날짜 변환에 기대므로 RAW 대상 아님(건드리면 실패).
  - 쓸 때 글자: 위치·비고는 지금처럼 화면 값 그대로(trim 은 비교에만), 사양만 설계 규칙. 이 점 구현이 통일.

### D. 새 줄 만들기 createAssetInSheet — 이번 범위에서 지킬 것
1. 사양 B 는 노트북·데스크탑일 때만, 사양 편집기에서 검증된 값(3-1 normalizeSlot/replaceSlots 규칙, 6조각 또는 통째 60자 이내)만. 모니터·빔·기타는 B 안 씀(buildRowArray 에 카테고리 조건 + specCodeCol -1 이면 건너뜀). 품목 바꾸기에서 asset.specLabel 을 자동으로 그대로 옮기지 않음(A6).
2. 나머지는 지금과 같음: A·C·G·K·L·O(수식 자리)는 빈 글자, M 자산번호·H·I·J·F·N·(D) 만. 새로 쓰는 칸이 B 하나 더 늘어나는 것 외에 append 값 배열이 바뀌면 안 됨 — buildRowArray 추가 줄이 B 한 줄(+카테고리 조건)뿐인지 대조.
3. 중복 방어: 지금 cache.rowByAssetId.has(10분 색인)만 봄 → 색인이 오래돼 빠진 자산번호(사람이 시트에 방금 넣은 줄)는 못 걸러 중복 줄이 생길 수 있음. 범위 밖이지만 G14 로 이 경로를 만지니: append 전 색인을 한 번 새로 만들어(읽기 1) 확인하거나 "범위 밖·남은 위험"으로 보고에 명시(침묵 금지). 반복문 안 호출(입고 완료 등)이면 탭당 한 번만(A3).
4. append 직후 cache.rowByAssetId.set 유지, updatedRange 못 읽으면(null) 색인에 안 넣음(지금과 같음). 실패는 던짐.
5. 쓰기 모드: append 가 USER_ENTERED 로 남으면 시리얼 숫자 변환이 새 줄에만 남는 불일치 — 권고 RAW 통일(수식 칸이 빈 글자라 영향 없음). 바꾸면 새 줄 시리얼·모델명이 글자로 저장되는 점을 구현 보고에 명시. 안 바꾸면 이유와 함께 보고.
6. 이력(logAssetMovement 신규 등록·품목 변경) 그대로. 사양을 새 줄 이력에 덧붙이려면 설계에 한 줄 추가 필요(안 해도 됨).

### E. 구현 후 검사 순서
sheets.ts diff → A1~A8 → B1~B10 → C 구현 보고 문장 → D1~D6 → 호출부 before 7곳(설계 8-4)이 "읽은 직후의 Asset" 을 넘기는지(오래 들고 있던 화면 Asset 을 넘기는 requestRepair·실재고 조사는 충돌이 잦을 수 있으니 의도 확인) → 라이브 1건(같은 값 다시 쓰기 → FORMULA 전후 비교: 내용 변화 없음, 수식 칸 formulaValue 그대로). 하나라도 ✗ 이면 "이 코드는 푸시 금지".
