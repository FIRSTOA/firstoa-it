# 자산 이력 구분·사양 + 나간 기기 집계 + 출고 예정 반영 재고 — 설계안 (2026-12-02)

요청 원문: "자산이력에 모니터 데스크탑 자산번호있는데 이게 뭐인지 쓰게 해줘 세부구분코드랑 사양나오게 I5/11/8/256/X/내장 U5고사노 이런식으로 그래서 이번달이나 어제 뭐가 몇대 나갔는지 알수있게
그리고 예측해서 확인서대로 출고되면 우리가 지금 재고가 부족한건지 영업팀에서는 자꾸 실시간 재고를 보고 있는주 알고 내일 납품요청하는데 금일 나가는 장비 아직 준비도 안되었는데 그거 생각 안하고 재고표만 보고 다음날 납품을 잡는일이 생겨"

작성: 기획실 도면우 · 상태: **사용자 답 받음(2026-12-02)** — 바로 아래 "사용자 답" 표가 §3 C 보다 우선. A·B(H·N)는 답 전 그대로(개발 시작).
크기: **큼** — 세 부분. **A** 자산 이력 줄마다 구분·사양 / **B** 나간 기기 집계(어제·이번 달) / **C** 출고 예정 반영 재고(예측).
A+B 와 C 는 파일이 안 겹쳐 **따로 만들고 따로 배포** 가능(A 는 SQL 3칸, C 는 SQL 없음).

---

## 사용자 답 (2026-12-02 — §3 C·§4 C·§5 가 이 표대로 바뀜, H·N 은 그대로)

| Q | 답 | 반영 |
|---|---|---|
| Q1 | "영업표는 IT 재고리스트를 보고있는 상황이야" → 이 앱의 **`IT 재고 리스트`(`/`) 화면**으로 해석 | 예측을 재고 현황판이 아니라 **IT 재고 리스트**에 붙임(**Y1·Y14·Y15·Y16**). 현황판 칸·이미지 복사 줄(옛 Y1·Y13)은 2단계 S5. 해석이 틀릴 수 있음(구글시트 'IT재고' 파일을 본다는 뜻일 수도) → **R15** |
| Q2 | 납품일(추천안) | N3 그대로 — 보고 줄 = 메모 안 일정 날짜, 손 줄 = 바꾼 날 |
| Q3 | "창고에있는 새기기일수도있고 구매한 새기기일수도있어" | **Y4b**: 자산번호를 아직 안 붙인 새기기 칸은 **확실 예정에서 빼고** "새기기 요청 n대(창고/구매 미정)"로 따로 + "새기기까지 창고에서 나가면 남는 수"를 작게. 자산번호를 붙이면 창고 기기 → 보통처럼 셈 |
| Q4 | 고르지 않음 + "스펙에따라 사무용데스크탑 고급일반이 없는데 10세대이상과 10세대이하로 구분되는거거든" | 구분 못 함은 **따로 세기(추천안) 유지**. 시트 A칸 `구분` 수식을 읽기 전용으로 읽어(§0-5) **Y5 를 시트 수식 그대로** 다시 씀(영업 CPU 글에서 세대·그래픽을 읽어 같은 계산). ⚠ **수식은 9세대부터 고사**(내장 그래픽 기준) — 사용자 말 "10세대"와 9세대 한 칸이 다름 → **Q5** |

**Q5(팀장 → 사용자 확인, 추천 먼저)**: 시트는 9세대 내장 데스크탑을 `고사데`로 매김(지금 27대). **추천: 예측도 시트 수식대로 셈**(재고 줄의 구분코드가 이 수식으로 정해져서, 다르게 세면 재고 줄과 안 맞음). 사용자가 "9세대는 일사가 맞다"고 하면 그건 **시트 수식을 고칠 일**(이번 범위 밖 — 고치면 `gubunRule.ts` 도 같이).

**2026-12-03 사용자 답**: Q5 = **"시트 수식대로"**(추천안 — `gubunRule.ts` = 시트 A칸 수식 사본, 9세대부터 고사). R15 = **"이 앱의 IT 재고 리스트"**(구글시트 아님 — Y1·Y15 대로 `/` 화면 상자). A·B 는 커밋 cd0e01d 로 배포함.

---

## 0. 조사 결과 — 코드로 확인한 것 / 모름

### 0-1 자산 이력 표(`asset_movements`)에 지금 쌓이는 것
- 칸: asset_number · category · moved_at · from/to_location · from/to_status · actor · memo(+ 안 쓰는 receiving_type·canceled_by_id). **구분·사양 칸이 없음** → 지금 화면은 "무엇인지"를 못 보여 줌.
- 줄을 만드는 곳(전부 `lib/inventory/movements.ts logAssetMovement` 또는 직접 insert):

| 줄 | 만드는 곳 | 시작 |
|---|---|---|
| `위치 수정` (from → to, 상태) | `lib/inventory/sheets.ts updateAssetInSheet` — **앱이 위치 칸을 바꾼 모든 경우**(IT 재고 리스트 수정·입고·실재고 조사·출고 준비 재고 반영·반출 재고 넣기) | 2026-09-16 |
| `신규 등록` / 품목 변경 | `createAssetInSheet` | 09-16 |
| `앱에서 삭제됨` | `deleteAssetFromSheet` | 09-16 |
| `출고 준비 완료 보고 — 업체 (YYYY-MM-DD 납품\|교체)` (위치·상태 빈 줄) | `app/shipment-prep/reportActions.ts applyStockUnit` — 납품·교체 보고의 재고 반영 때 기기마다(같은 꼬리가 이미 있으면 안 씀). 철수는 없음 | 11-17 |
| 반출 재고 메모 | `lib/withdrawal/stock.ts` | 12-02 |
| `사양 변경 …` | `app/actions.ts updateAsset·updateAssetSpec` | 11-30 |
| 손 메모 | `app/actions.ts logAssetNote`(직접 insert) | |

- **출고 준비 재고 반영은 기기 하나에 두 줄**: `updateAssetInSheet` 안의 `위치 수정(선반 → 임대중)` + 몇 초 뒤 `출고 준비 완료 보고 — …` 메모 줄. 위치가 이미 임대중이었으면 메모 줄만.
- **구글시트를 사람이 직접 고친 것은 아무 줄도 안 남음**(시트 → 이력 동기화 없음).
- 화면 `app/asset-history/page.tsx` = `select('*')` 최근 500줄, Supabase 만 읽음. 이 화면 액션(`getAssetLifecycle`)은 revalidatePath 를 안 부름.
- **모름**(로컬에 Supabase 키 없음): 한 달에 '임대중' 줄이 몇 개인지, 시트를 직접 고치는 비율, 메모 줄이 실제로 다 남았는지.

### 0-2 "세부 구분코드"·"사양"이 있는 곳
- IT재고 노트북·데스크탑 탭 A `구분`(예 `U5고사노`) = **시트 수식**(B·C·G 로 계산 — `2026-11-27-pc-spec-edit.md` 칸 표), B `사양(PC라벨)` = 사람이 적는 `CPU/세대/RAM/SSD/HDD/그래픽`(예 `I5/11/8/256/X/내장`). 코드 `Asset.gubunCode`·`specLabel`.
- 구분코드 모양 = `CPU 2글자 + 고|일 + 사|설 + 데|노`(`lib/inventory/specClassification.ts` 정규식). 고사·일사 = 사무용, 고설·일설 = 설계용.
  설명서·영업 카톡 파서 예문("I5 일반사무용 데스크탑", "I7 고급설계/디자인 데탑") → **고 = 고급, 일 = 일반, 사 = 사무, 설 = 설계/디자인**.
- **앱으로 새로 만든 줄(입고완료 등)은 A 수식이 없어 구분이 빔**(pc-spec-edit R8) → 재고 현황판은 그런 기기를 모델명 줄로 묶음. (12-03 실측: 지금은 A칸 굳은 값 0·빈칸 1 — §0-5)
- 모니터 = A `화면크기`(수식)·B `사양`(예 `삼성 24인치`). 빔 = 모델명, 기타주변기기 = 품목(`subItem`).
- 재고 현황판 `lib/zoneStatus.ts buildCategoryBreakdown`(416줄)이 이미 **품목 → 세부구분별 대수·상태·가용재고(상품화준비중+상품화완료+수리중)·안전재고·부족재고**를 셈. 세부구분 = PC `gubunCode || subItem || model`, 모니터 `screen`.
- 재고 문의 붙여넣기 `lib/inventoryInquiry.ts` 가 "I5 일설데 3대"류(약어)를 구분코드로 바꿔 내부재고와 대조함. "일반사무용" 같은 낱말은 사무용·설계용 묶음까지만.
- 출고 준비 완료 보고 `it_prep_reports.units[]` 에 gubun·spec·category 사본이 있음(11-17부터) — 참고만.

### 0-3 영업 확인서(예측 재료)
- ① `it_sales_confirms`: type(납품·교체·유지보수·소프트웨어, 그 밖 = 따로 보기 `isOtherSalesType`) · delivery_date · items[]{cat, model, maker, state `새기기|중고기`, qty, spec{CPU,RAM,SSD,HDD,그래픽,OS,인치}, specExtra} · replace_info{before, after} · sales_state(`지움`).
- ③ work: status(접수·준비중·준비완료·출고·보류·취소) · prep_event_id(출고 준비 일정 연결 — 완료 보고를 저장하면 'auto' 로 굳음).
- ④ units: 칸마다 IT가 붙인 asset_id·serial. 칸 계산 = `slots.ts slotItems → buildSlotLines`(교체는 교체 후 기기만 칸 — 완료 보고와 같은 규칙).
- 직송 = `listQuery.readDeliveryModes`(payload 세 칸만) / `deliveryMode.isDirectShip`.
- 연결된 출고 준비 완료 보고가 나가면(`sent_at`) 그 기기는 IT재고에서 **이미 '임대중'** → 가용재고에서 빠져 있음.
- **모름**: 영업 요청 사양이 구분코드로 얼마나 바뀌는지(실데이터 못 봄). 코드에 남은 실례: 영업 모델 칸에 `A5고사데` 같은 구분코드를 그대로 쓴 적 있음(`specCompare.ts` 주석), 카톡 글 "I5 고급설계/디자인 데스크탑"·"I5 일반사무용 데스크탑", 예전 입력칸 예시 `I5-I7일설데(리퍼)`(범위).
- **모름**: 영업이 '실시간 재고'로 무엇을 보는지(영업 웹앱 코드 없음 — 영업 Supabase 안 봄). 단서: 재고 현황판 `📋 이미지 복사 (카톡 보고용)`이 **맨 위 품목별 도넛 요약만** 찍음 → 카톡으로 받은 그 그림일 수 있음.

### 0-4 부수 발견(같이 고칠 것)
- `/inventory-status` page 가 IT재고 5탭을 읽는데, 그 화면의 `setSafetyStock`(안전재고 입력)이 `revalidatePath('/inventory-status')` 를 부름 → **안전재고 칸 하나 고칠 때마다 5탭을 다시 읽음**(CLAUDE.md 「속도」 금지 모양). 화면은 이미 낙관적 갱신이라 없어도 됨 → Y12.


### 0-5 시트 A칸 `구분` 수식 실측 (2026-12-03, 읽기 전용)
방법: `lib/inventory/sheets.ts` 와 같은 서비스계정, **읽기 전용 scope**, 스크래치패드 스크립트(저장소 밖), 시트 쓰기 0. 출력은 수식 모양·개수·구분코드만(자산번호·업체명·시트 ID·키 없음).
- 노트북·데스크탑 탭 A칸은 **각각 수식 한 가지**(줄 번호만 다름). **굳은 값 0**(노트북 빈칸 1) — 11-30 되살리기 뒤 지금은 구분이 빈 기기가 거의 없음.
- C칸 `VGA` = B 라벨 6번째 칸에서 **숫자만**(예 `3060`, `내장` → 빈칸 → 계산에선 0).
- "세대" = B 라벨 **4~5번째 글자 두 개**를 숫자로(`I5/09/…` → 9, `I5/12/…` → 12, 세 자리 `I5/210/…` → 21). 숫자가 아니면 데스크탑은 `I5 확인필요`.
- **JS 로 옮긴 규칙이 시트가 계산한 값과 데스크탑 733/733 · 노트북 436/436 같음**(값 비교).
- 라벨 `A#` = **AMD 라이젠**(데스크탑 A 라벨 26줄 중 CPU 긴 글에 AMD·라이젠 23, 빈칸 3 / 노트북 4/4).

**데스크탑**(라벨 앞 2글자 = CPU)
| CPU | 규칙 |
|---|---|
| `M…` | 맥미니 |
| A5 | 늘 `A5고사데` |
| A9 | 라벨에 `5080` → `A9고설데`, 아니면 `A9고사데` |
| U7 | 늘 `U7고사데`(그래픽 상관없음) |
| U9 | `5080` 또는 VGA ≥ 1660 → `U9고설데`, 아니면 `U9일사데` |
| I5·I7 | ① 세대 8~10 **이고** VGA ≥ 1000 → `일설데` ② 세대 ≥ 9: VGA ≥ 1660 → `고설데` / VGA ≤ 730 또는 ≥ 1000 → `고사데` / 731~999 → `일사데` ③ 세대 ≤ 8 → `일사데` |
| I9 | 세대 ≥ 9 → ②와 같음 / ≤ 8 → `일사데` |
| 그 밖(I3·U5·A3·A7·…) | 앞 2글자 + `일사데`(그래픽·세대 상관없음) |

**노트북**
| CPU | 규칙 |
|---|---|
| 라벨에 `/` 없음 | 라벨 글자 그대로 |
| `MINI…` / `M`+숫자 | 맥미니 / `M#맥북` |
| U(울트라 U5·U7·U9) | VGA ≥ 1050 → `고설노`, 아니면 `고사노`(세대 안 봄) |
| I5·I7·I9 | 세대 ≥ 9: VGA ≥ 1080 → `고설노` / ≤ 730 또는 = 1060 → `고사노` / 그 밖 → `일사노` · 세대 ≤ 8 → `일사노` |
| 그 밖(I3·A5·A7·…) | 앞 2글자 + `일사노` |
- `일설노` 는 수식에 있지만 앞 조건에 다 걸려 **나오지 않음**.

**실측 분포(대수만)**: 데스크탑 내장 9세대 → 고사데 27대(I5 10·I7 15·I9 2), 6~8세대 내장 → 일사데. 노트북엔 I 계열 9세대가 없음(10세대 이상 내장 → 고사노).

**사용자 설명("사무용 고급/일반 = 10세대 이상/이하")과 다른 점** — 예측은 **시트 수식대로**(Q5):
1. 경계 = **9세대**(9세대 이상 고사, 8세대 이하 일사 — 내장·VGA ≤ 730 일 때).
2. 같은 사무용이어도 VGA 731~999 면 일사.
3. 데스크탑 9~10세대 + VGA ≥ 1000 → `일설데`, 11세대 이상 + VGA 1000~1659 → `고사데`(설계 아님).
4. U5 데스크탑 → `U5일사데`(노트북 U5 → `고사노`), U7 데스크탑 → 늘 `U7고사데`.

---

## 1. 목표 · 쓰는 사람
- **A** 자산 이력 줄마다 그 기기가 무엇인지(세부 구분코드 + 사양) — IT PC(가끔 핸드폰).
- **B** "어제·이번 달 무엇이 몇 대 나갔나"를 구분코드별로 — IT PC·핸드폰.
- **C** "영업 확인서대로 다 나가면 구분코드별로 몇 대 남나/모자라나" — **영업(이 앱의 IT 재고 리스트를 봄 — Q1)**·IT, PC·핸드폰.

## 2. 재사용·확장 지점
| 무엇 | 파일:함수 | 어떻게 |
|---|---|---|
| 세부구분 규칙 | `lib/zoneStatus.ts buildCategoryBreakdown` | 식을 새 순수 파일 `lib/inventory/assetWhat.ts bucketOf` 로 꺼내 현황판·자산 이력·예측이 같이 씀(현황판 결과 **글자까지 같게**) |
| 이력 쓰기 | `lib/inventory/movements.ts logAssetMovement` | 입력에 `what`(구분·사양·모델) 하나 더 — 칸 없으면(SQL 전) 그 칸 없이 다시 넣음 |
| 이력 쓰는 곳 | `sheets.ts` 3곳 · `reportActions.ts applyStockUnit` · `app/actions.ts` 사양 변경 2곳 | **인자만 더함**(시트 쓰기 호출·순서 변화 0). 반출 `stock.ts`·`logAssetNote` 는 안 건드림 |
| 출고 준비 메모 글자 | `reportActions.ts applyStockUnit` 안 템플릿 | 새 `lib/assetOutbound.ts prepStockMemo()` 로 옮김(글자 그대로 — Node 비교) + `parsePrepStockMemo()` |
| IT재고 읽기 | `lib/inventory/sheets.ts listAllAssets`(batchGet 1회, `{assets, failed}`) | 자산 이력 "지금 값" 채우기 · 집계. IT 재고 리스트는 **이미 읽은 items 를 그대로**(예측 때문에 더 읽지 않음) |
| 못 읽은 탭 | `components/InventoryReadWarning.tsx` · `lib/inventory/tabRead.ts` | 그대로. 예측은 못 읽은 품목을 "모름"으로(Y8) |
| 스트리밍 | `lib/useStreamedValue.ts` | 자산 이력 "지금 값" 도착하면 채움 |
| **IT 재고 리스트 화면** | `app/page.tsx` → `components/InventoryPage.tsx` · `SpecBreakdownPanels.tsx`(세부 구분코드 칩) · `StatsRow.tsx`(`내부재고` 카드) | 예측 상자를 `SpecBreakdownPanels` 바로 위에(Y15). page 는 못 읽은 탭 품목만 더 넘김 |
| **내부재고** | `lib/filters.ts INTERNAL_STOCK_STATUSES`(상품화준비중·상품화완료) | 예측의 '가용' 기준(Y4) — `내부재고` 카드·`📋 재고 문의 countAvailable` 와 같음 |
| 목록 좁히기 | `InventoryPage handleApplyInquiryFilter` 방식(`setCategory`·`setFilter('status'·'gubunCode')`) | 빨간 "모자라는 구분" 칩을 누르면 그 구분 + 내부재고로 목록 좁힘 |
| **시트 구분 수식** | (새) `lib/inventory/gubunRule.ts` | §0-5 수식을 그대로 옮긴 순수 함수 — Y5 가 영업 사양으로 같은 계산 |
| 확인서 칸 | `lib/salesConfirms/slots.ts toSalesItems·slotItems·unitRowFromDb·buildSlotLines` · `itemKind.ts` | 예측의 칸 계산(완료 보고·목록과 같은 칸) |
| 확인서 읽기 조각 | `lib/salesConfirms/listQuery.ts readDeliveryModes·readImportStateRow·kstTodayYmd·isMissingSalesColumn` | 그대로 import(쓰기 0) |
| 영업 확인서 받기 | `POST /api/sales-confirms/import`(trigger `'page'`) | 예측 상자가 처음 읽을 때 10분 넘었으면 1번, `🔄` |
| 영업일 | `lib/businessDay.ts nextBusinessDay` | 오늘 / 다음 영업일 / 그 뒤 |
| 확인서 상세 주소 | `salesConfirmHref(id)` | 예측 목록에서 누르면 이동 |

---

## 3. 결정 · 데이터 설계

### A — 자산 이력 줄마다 구분·사양 (H)
| # | 결정 |
|---|---|
| **H1** | 한 줄의 "무엇" = 구분 + 사양 + 모델. 노트북·데스크탑: 구분 = A `구분`(비면 "구분 없음"), 사양 = B 사양(PC라벨). 모니터: 구분 = 화면크기, 사양 = B 사양(비면 모델명). 빔: 구분 = 모델명. 기타주변기기: 구분 = 품목. 순수 `assetWhat.ts whatOf(asset)` 한 곳 |
| **H2** | **기록할 때 그 순간 값을 이력 줄에 같이 저장**(새 칸 3개). 이유: 나중에 사양을 바꾸거나 시트에서 줄을 지워도 "그때 무엇이 나갔나"가 남고, 집계가 시트를 안 읽음. ↔ 대안 "화면 열 때마다 IT재고와 맞춰 보기만"은 SQL 이 없지만 지금 값만 보이고(바뀐 사양·지운 기기 틀림) 열 때마다 시트 1회 — **추천은 저장 + 옛 줄만 지금 값(H4)** |
| H3 | 값 출처: `위치 수정` 줄 = 쓰기 직전 다시 읽은 그 줄(snap)의 구분·사양·모델(같이 사양을 바꿨으면 새 사양) · 신규 등록 = 넣는 값 · 삭제 = 지우기 전 줄 · 출고 준비 메모 줄 = 방금 읽은 asset · 사양 변경 줄 = 바뀐 뒤 사양 + 그 줄 구분. 반출 메모·손 메모 = 비움(짝 줄/지금 값으로 보임) |
| **H4** | 옛 줄(칸이 빈 줄): ① 같은 기기 10분 안 짝 줄(`위치 수정`)에 값이 있으면 그 값 ② 없으면 화면에서 IT재고를 **한 번** 읽어 **지금 값**으로 채워 보여 줌(흐린 글씨 + "지금 값"). **DB 에 되써 넣지 않음**(그때 값인 척 안 하게) |
| H5 | 읽기: page 는 필요한 칸만 select(새 칸 포함). 보이는 줄 중 빈 줄이 있을 때만 `listAllAssets` 1회를 Promise 로 넘김 → 틀·표 먼저, 도착하면 채움(`useStreamedValue`). 못 읽은 탭 = `InventoryReadWarning`. 빈 줄이 없으면 시트 안 읽음 |
| H6 | SQL 전(칸 없음): `logAssetMovement` 는 새 칸 없이 다시 insert(오류 code 42703/PGRST204 **이면서** 문구에 그 칸 이름일 때만 — 권한 오류는 오류), page 는 새 칸 없이 다시 select → 전부 "지금 값". 기록이 빠지지 않음 |
| H7 | 표: 품목·자산번호 다음에 `구분`·`사양` 칸. 핸드폰: 제목 = 자산번호, 배지 = 품목, 구분·사양 = 한 줄(inline) |

**SQL(데이터실이 씀 — `supabase/asset_lifecycle_schema.sql` 맨 끝 블록, sql-review 뒤 사용자 실행)**
```sql
alter table public.asset_movements
  add column if not exists detail_code text not null default '',  -- 기록 때 세부 구분(노트북·데스크탑 A구분 / 모니터 화면크기 / 빔 모델 / 기타 품목)
  add column if not exists spec_label  text not null default '',  -- 기록 때 사양(B칸)
  add column if not exists model       text not null default '';  -- 기록 때 모델명
```
- 새 인덱스 없음(기간 읽기는 기존 `moved_at` 인덱스, '임대중' 거르기는 그 안에서). 보안 모델 그대로(RLS 켬·정책 없음 — 칸만 더함). 옛 줄 되채우기 SQL 없음(H4).

### B — 나간 기기 집계 (N)
| # | 결정 |
|---|---|
| **N1** | **"나감" = IT재고 위치가 '임대중'으로 바뀐 기기**(재고에서 빠진 것). 자산 이력의 두 줄: ① 출고 준비 메모 줄 → **보고** ② `to_location = '임대중'` 이고 `from_location ≠ '임대중'` 인 줄 → **손**(IT 재고 리스트에서 직접 등). ②가 같은 기기 ①의 앞뒤 10분 안이면 ①에 합침(같은 일). 판매·폐기는 안 셈(§7) |
| N2 | 한 번만 세기: 같은 기기 같은 날 = 1대. 같은 기기의 손 줄과 보고 줄이 3일 안이면 보고 하나로. 손 줄 뒤 **같은 날** 다시 임대중이 아닌 곳으로 옮겼으면(잘못 누름) 안 셈 |
| **N3** | 날짜 = **Q2**. 추천: 보고 줄은 메모 안의 **일정 날짜(납품일)**, 손 줄은 기록한 날(한국). 메모 글자는 `lib/assetOutbound.ts prepStockMemo()` 한 곳에서 만들고 `parsePrepStockMemo()` 로 읽음 → 옛 줄(11-17~)도 SQL 없이 같은 규칙 |
| N4 | 기간 칩 `어제` `오늘` `이번 달`(기본) `지난 달` `날짜 고르기`(최대 92일). 읽기: moved_at ∈ [시작−7일, 끝+1일) 를 두 번(① `memo like 머리글%` ② `to_location = '임대중'`), `readAllPages`(1000줄 잘림), 칸 = id·asset_number·category·moved_at·from/to_location·memo·새 칸 3개. jsonb 없음 |
| N5 | 결과: 품목 → 구분 → 대수(보고 a · 손 b). 숫자 누르면 기기 목록(자산번호·날짜·업체·사양·보고/손 — 자산번호 누르면 통합 조회 `?q=`). 빈 칸은 H4 순서(그 요청 안에서 `listAllAssets` 최대 1회). 화면은 같은 기간 결과를 이 화면 안에서만 기억(`🔄` 때만 다시) — 서버 캐시 없음 |
| N6 | 위치: 자산 이력 화면 통합 조회 아래 상자 `📦 나간 기기 집계`. 열릴 때 '이번 달' 1번 읽음, 자동 새로 고침 없음 |
| N7 | 상자 아래 안내 한 줄: "구글시트에서 직접 바꾼 것, IT재고에 없는 번호로 보낸 완료 보고 기기는 안 세요 — 출고 준비 리스트의 '재고 반영 안 됨'을 보세요" |


### C — 출고 예정 반영 재고 (Y) — 사용자 답(2026-12-02) 반영판
`(바뀜)`·`(새)` 표시가 답 전과 달라진 것. 표시 없는 줄은 답 전과 같음.

| # | 결정 |
|---|---|
| **Y1** (바뀜) | 보이는 곳 = **IT 재고 리스트(`/`)** 의 새 상자 `📦 출고 예정 빼고 남는 재고`(모양 Y15). 새 메뉴 없음. 재고 현황판 칸·이미지 복사 줄은 2단계 S5 |
| Y2 | 숫자에 넣는 확인서: type 납품·교체(비면 납품처럼) · 영업에서 안 지움 · 직송 아님 · ③ 출고·취소·보류 아님 · **연결된 출고 준비 완료 보고가 아직 안 나감**(③ prep_event_id → `it_prep_reports.sent_at` 없음 — 나갔으면 기기가 이미 임대중) · **납품일 ≥ 오늘(한국)** |
| Y2b | 숫자엔 안 넣고 목록만: 납품일 지남(14일 안)인데 출고·취소 표시 없음 · 납품일 없음 · 보류 · 영업에서 지웠는데 IT가 준비 중 · 직송 n건(건수만) |
| Y3 | 세는 칸: 칸 계산 결과 중 itemKind device 의 데스크탑·노트북과 monitor. 태블릿·기타·유지보수·소프트웨어 = "다른 품목 n대(안 셈)" |
| **Y4** (바뀜) | **'가용' = 내부재고(상품화준비중 + 상품화완료)** — IT 재고 리스트 `내부재고` 카드·`📋 재고 문의`(`INTERNAL_STOCK_STATUSES`)와 같음. 수리중은 안 셈(재고 현황판 '가용'은 수리중 포함 — R18). **칸마다(두 번 안 빼기)**: ④ 자산번호 있음 → IT재고에서 찾아 **내부재고면 그 기기의 실제 구분에서 1 뺌**(확실·배정) / 임대중 = 이미 빠짐(안 뺌) / 내부재고 밖(수리중·기타·미정·폐기) = 안 뺌 + "배정한 기기가 내부재고 밖(위치 ○○)" / IT재고에 없음 = 안 뺌 + 안내 / 그 탭 못 읽음 = 모름. 같은 자산번호가 두 확인서에 = 한 번(빠른 날짜). 자산번호 없음 → Y4b·Y5 |
| **Y4b** (새 — Q3) | 영업 품목 state = `새기기` 이고 **자산번호를 아직 안 붙인 칸**은 확실 예정에서 **빼고** 구분(또는 후보)별 "새기기 요청 n대(창고/구매 미정)"로 따로 셈. 자산번호를 붙이면 창고 기기 → Y4 보통 규칙. 교체 after 줄(state 빈칸)은 보통 칸 |
| **Y5** (다시 씀 — Q4) | 영업 요청 → 구분 짐작 = **시트 A칸 수식(§0-5) 그대로** 계산. 아래 표. **애매하면 맞추지 않음**(후보 묶음) |
| Y6 | 날짜 칸: 오늘 / 다음 영업일까지(`nextBusinessDay`, 주말 건너뜀·공휴일 모름) / 그 뒤 |
| **Y7** (바뀜) | 계산: 구분 줄 `남음 = 내부재고 − 확실 예정`(0 미만 빨강 "모자람"), 작게 `새기기까지 나가면 = 남음 − 새기기 미정`. 품목 합계 = 내부재고 합 − (확실 + 구분 못 함), 새기기 미정은 따로. '구분 못 함' 묶음마다 "후보 구분 내부재고 합 − (후보 안 확실 예정 + 이 묶음)". 안전재고는 이 화면에 없어 안 씀 |
| Y8 | 못 읽은 탭의 품목은 예측 안 함("노트북 탭을 못 읽어 예정 반영 못 함") — 빈 재고를 모자람으로 안 보이게 |
| **Y9** (바뀜) | 데이터: 새 서버 액션 파일 **`app/forecastActions.ts`**(`'use server'`, **revalidatePath 없음**, Supabase 만 — 시트 0) `getStockForecastData()`. ① `id,doc_no,type,company,delivery_date,items,replace_info,sales_state` — type 납품·교체·'' 이고 (납품일 ≥ 오늘−14 또는 (납품일 없음 · first_seen_at 60일 안)) · ③ `confirm_id,status,prep_event_id` · ④ 칸 계산 칸(listQuery UNIT_COLS 에서 diff_ack 뺌, 블록 A 전이면 extra 없이) · 직송 `readDeliveryModes` · 완료 보고 `event_id,sent_at` · ⑤ 'main' 마지막 성공. **쓰기 0**, 연락처·주소·payload 통째 안 읽음/안 보냄. 칸 계산(slots)은 서버, 짐작·빼기 계산은 화면(InventoryPage 가 이미 가진 items). `app/page.tsx` 는 못 읽은 탭 품목만 InventoryPage 로 더 넘김 |
| **Y10** (바뀜) | 상자가 **펼쳐져 있을 때만** 읽음. 처음 읽을 때 ⑤ 마지막 성공이 10분 넘었으면 기존 import 라우트(trigger 'page') 1번 → 끝나면 Y9. `🔄 영업 확인서 다시 받기` 도 같은 순서. 자동 새로 고침 없음(`useAttentivePolling` 도 안 씀) |
| Y11 | **맞춤 검사**(IT용 한 줄): 자산번호가 붙은 칸은 "영업 글로 짐작한 구분"과 "실제 기기 구분"을 비교 → "배정된 n대 중 짐작 확실 m대, 그중 맞음 k대". 낮으면 Y5(특히 가정 G1)를 좁힘 — 배포 뒤 실측 |
| Y12 | 그대로 — 작은 버그 고침(재고 현황판 `setSafetyStock` 의 revalidatePath 제거, 예측과 무관) |
| **Y13** (2단계로) | 재고 현황판 이미지 복사 줄 → S5 |
| **Y14** (새) | `/` 는 많은 액션(수정·예약·삭제 등 `app/actions.ts` 21곳)이 `revalidatePath('/')` 로 page 를 다시 그림(시트 5탭 다시 읽음 — 원래 그럼). 예측 자료는 **상자 state** 로만 들고, items 가 바뀌면 **화면에서 다시 계산만**(확인서 다시 안 읽음). 다른 화면에 갔다 **3분 안**에 돌아오면 sessionStorage 의 확인서 자료를 다시 씀(Supabase 자료만 — 시트 값은 안 둠), `🔄` 는 늘 새로 |
| **Y15** (새) | **모양**(영업이 보자마자 알아보게): 위치 = 노트북 CPU 줄 아래, `세부 구분코드` 패널(`SpecBreakdownPanels`) **바로 위**. 기본 펼침(접으면 그 기기에 기억). 제목 `📦 출고 예정 빼고 남는 재고 · 내부재고 기준`, 그 아래 한 줄 "영업 확인서 n건(오늘 a · 다음 영업일 b · 그 뒤 c)대로 다 나가면 · 마지막으로 받은 때 HH:MM `🔄`". 품목 카드 3개(데스크탑·노트북·모니터) `내부재고 x → 출고 예정 −y → 남음 z`(모자라면 빨강) + 작게 "새기기 미정 n · 새기기까지 나가면 w". 그 아래 **빨간 칩 "모자라는 구분: U5고사노 −3 · …"**(누르면 목록을 그 구분 + 내부재고로 좁힘). 품목 필터가 노트북·데스크탑·모니터 하나면 **구분별 표**(구분 · 내부재고 · 오늘 · 다음 영업일 · 그 뒤 · 남음 · 새기기 미정) — 숫자 누르면 확인서 목록 창 → 확인서 상세. 맨 아래 접힘: `구분 못 함 n대` · `숫자에 안 넣은 것` · 맞춤 검사 |
| **Y16** (새) | 상자 숫자는 **목록 필터와 상관없이 늘 내부재고 기준**(상태 칩을 '전체'로 둬도 같음 — 표 위 "표시 n건"과 섞이지 않게 제목에 "내부재고 기준"). `세부 구분코드` 칩 숫자는 안 바꿈(ui 판단: `내부재고` 칩이 켜져 있을 때만 칩 옆에 작은 "→ 남음 z") |

**Y5 짐작 규칙**(순수 — 시트 계산 `lib/inventory/gubunRule.ts`, 영업 글 읽기 `lib/stockForecast/requestCode.ts`)
| 단계 | 규칙 |
|---|---|
| 볼 글 | 사양 CPU → 모델명 → specExtra 글(교체 after 사양 글 포함). 그래픽은 사양 '그래픽' 칸 + 같은 글. **설치장소·요청사항(place)은 안 봄** |
| 품목 | device 중 cat 에 노트북·맥북·그램·갤럭시북 → 노트북 / 데스크·본체·PC·미니PC·올인원·워크스테이션 → 데스크탑 / 그 밖 → 안 셈. monitor → 모니터 |
| CPU(라벨 앞 2글자) | `i3·i5·i7·i9`(코어 i5, i5-12400 …) → I# · `울트라 5·7·9`·`Ultra 7`·`U5` → U# · `Core 5 210H`(울트라·i 없이 코어 + 숫자 + 세 자리) → I#(IT 라벨 `I5/210` 과 같게) · `라이젠 5`·`Ryzen 7`·`R5` → A#(§0-5 실측) · 맥북 `M1~M4` → M# · 셀러론·펜티엄·그 밖 → 모름. 서로 다른 CPU 가 둘 이상 → 후보 |
| 세대(I 계열만 — U·A 는 수식이 세대를 안 봄) | 모델 숫자 **다섯 자리 → 앞 두 자리**(12400 → 12, 10400 → 10) · **네 자리이고 1로 시작 → 앞 두 자리**(1235U → 12, 1135G7 → 11) · **네 자리 2~9로 시작 → 앞 한 자리**(8500 → 8, 9700 → 9) · `10세대`·`10th`·`10gen`·`I5-10` → 10 · Core 5 세 자리 → 앞 두 자리(210 → 21) · 없으면 모름 |
| VGA | 내장·없음·X·UHD·Iris → 0 · 모델 숫자(RTX 3060 → 3060, GTX1660 → 1660, GT1030 → 1030, T400 → 400 — `GB` 붙은 숫자는 메모리라 뺌) · `외장`(숫자 없음) → 0보다 큰 것 중 모름 · **빈칸** → 글에 설계·디자인·CAD·캐드·3D·렌더·영상 이 없으면 0(**가정 G1**: 영업이 그래픽을 안 적으면 내장 — Y11 로 확인), 있으면 모름 · 글에 `5080` → 5080 표시(A9·U9) |
| 계산 | 모르는 칸은 경계값을 다 넣어 봄(세대 7·8·9·10·11·12, VGA 0·730·731·999·1000·1050·1060·1080·1659·1660) → `gubunFromParts` 결과들 = **후보 구분 집합**. U5 데스크탑 → `U5일사데` 처럼 수식이 정하는 대로(§0-5 4) |
| 낱말로 좁힘 | 고급·고사양·고성능 → 고 / 일반·보급 → 일 / 사무 → 사 / 설계·디자인·CAD·캐드·3D → 설. 글에 구분코드가 그대로 있으면(`I5고사데`, 범위 `I5-I7일설데` → 둘) 그것으로 좁힘. **좁혔더니 비면**(영업 글과 사양이 서로 다름) → 둘을 합친 후보, 확실 아님("영업 글·사양 다름" 표시) |
| 확실 | 후보가 **딱 하나**이고 다름이 없을 때만. 예: `i5-12400` + 그래픽 빈칸 데스크탑 → `I5고사데` / `i3` 데스크탑 → `I3일사데` / `울트라 5` 노트북 + 내장 → `U5고사노` / `I7 고급설계` 데스크탑 → `I7고설데` / `i5-8500` 사무용 → `I5일사데` |
| 애매 예 | `I5 사무용 데스크탑`(세대 없음) → 후보 `I5고사데`(9세대 이상)·`I5일사데`(8세대 이하) / `i7 외장` 데스크탑(세대 없음) → 여러 개 / `i5-12400 일반사무` → 사양은 고사·글은 일 → 다름 → 후보 둘 |
| 모니터 | 인치 = 사양 '인치' 칸 숫자 하나, 없으면 모델 글의 `24인치`·`24"`·`24형` → IT재고 화면크기 **숫자가 같은**(±0.05) 구분. 그 인치가 재고에 없으면 새 줄 "24인치(재고 0)". 인치 모르면 모니터 품목만 |

- 새 SQL 없음. 시트는 읽기만(IT 재고 리스트가 이미 한 번 읽은 것). 영업 표 `it_sales_*` 는 읽기만. `gubunRule.ts` 맨 위 주석: "IT재고 시트 A칸 `구분` 수식을 옮김 — 시트 수식을 바꾸면 같이 + qa 값 비교(R17)".

---

## 4. 화면 흐름

**A·B 자산 이력 — PC**
1. 자산 이력 열기 → 틀·표 먼저. 표에 `구분`·`사양` 칸(옛 줄은 잠시 뒤 흐린 "지금 값"으로 채워짐, 시트 못 읽으면 위 띠).
2. 통합 조회 아래 `📦 나간 기기 집계` — 기본 '이번 달': 품목별 → 구분별 대수(보고 a · 손 b), 맨 위 합계.
3. `어제` 칩 → 어제 숫자(이미 본 기간은 다시 안 읽음, `🔄` 만 다시).
4. 구분 숫자 누름 → 기기 목록 창(자산번호·날짜·업체·사양·보고/손) → 자산번호 누르면 통합 조회.
5. 아래 변경 기록 표·검색은 지금처럼.

**A·B — 핸드폰**: 같은 순서. 칩은 가로 한 줄, 집계·표는 `m-cards`, 목록 창은 아래 시트.

**C IT 재고 리스트(`/`) — PC** (사용자 답 반영)
1. IT 재고 리스트 열기(지금처럼 시트 한 번 — 예측 때문에 더 안 읽음).
2. 세부 구분코드 패널 바로 위 `📦 출고 예정 빼고 남는 재고 · 내부재고 기준` 상자 — "불러오는 중" → (처음이고 10분 넘었으면 영업 확인서 받기 1번) → "영업 확인서 n건(오늘 a · 다음 영업일 b · 그 뒤 c)대로 다 나가면 · 마지막으로 받은 때 HH:MM `🔄`".
3. 품목 카드 3개 `내부재고 x → 출고 예정 −y → 남음 z`(모자라면 빨강) + 작게 "새기기 미정 n · 새기기까지 나가면 w", 그 아래 빨간 칩 "모자라는 구분: U5고사노 −3 · …".
4. 빨간 칩 → 목록이 그 구분 + 내부재고로 좁혀짐(재고 문의 `이 조건으로 보기`와 같은 방식). 위 품목 카드로 노트북 하나만 고르면 상자가 **구분별 표**로 바뀜.
5. 표의 숫자 → 확인서 목록 창(납품일 · 업체 · 납품/교체 · 대수 · 배정/짐작/새기기) → 확인서 상세(`/confirm-form/[id]`).
6. 맨 아래 접힘: `구분 못 함 n대`(묶음마다 후보·후보 합 남음) · `숫자에 안 넣은 것`(Y2b·Y4 안내) · 맞춤 검사 한 줄. 예약·수정 등으로 목록이 다시 그려져도 상자는 다시 안 읽고 다시 계산만.

**C — 핸드폰**: 상자는 품목 카드 세로 + 빨간 칩까지 펼침, 구분별 표는 `m-cards`(제목 = 구분, 배지 = 남음 — 모자라면 빨강), 목록 창 = 아래 시트. 접힘은 기기에 기억.

---

## 5. 작업 분해

### 5-계약(먼저 정함 — 이름은 developer 가 다듬어도 되나 모양은 유지)
```ts
// lib/inventory/assetWhat.ts (순수, 개발 A 가 맨 먼저 만듦 — 개발 B 가 import)
export type AssetWhat = { detailCode: string; specLabel: string; model: string };
export function whatOf(a: Pick<Asset, 'category'|'gubunCode'|'specLabel'|'model'|'screen'|'subItem'>): AssetWhat;
export function bucketOf(category: string, w: AssetWhat): string; // = 지금 buildCategoryBreakdown 의 detailCode 식(글자까지 같음)

// lib/assetOutbound.ts (순수)
export function prepStockMemo(ctx: { company: string; date: string; kind: string }): string; // 지금 글자 그대로
export function parsePrepStockMemo(memo: string): { company: string; date: string; kind: string } | null;
export type OutboundEvent = { assetNumber: string; category: string; date: string; source: 'report' | 'manual';
  company: string; kind: string; what: AssetWhat; whatFrom: 'record' | 'pair' | 'live' | 'none'; movementIds: string[] };
export type OutboundSummary = { from: string; to: string; total: number; report: number; manual: number;
  groups: { category: string; total: number; rows: { bucket: string; count: number; events: OutboundEvent[] }[] }[] };


// lib/inventory/gubunRule.ts (순수 — §0-5 시트 A칸 수식 그대로, 개발 B)
export type GubunInput = { category: '데스크탑' | '노트북'; cpu2: string; gen: number | null; vga: number; has5080: boolean };
export function gubunFromParts(i: GubunInput): string; // gen null = 세대 글자를 숫자로 못 읽음(수식처럼 'I5 확인필요' 등)
export function gubunFromLabel(category: '데스크탑' | '노트북', label: string): string; // IT 라벨로 — qa 가 시트 값과 맞춰 봄

// lib/stockForecast/types.ts
export type ForecastLine = { cat: string; kind: 'device' | 'monitor' | 'other'; model: string; maker: string; state: string;
  spec: SalesSpec; extraText: string; qty: number; slots: { unitNo: number; assetId: string }[] };
export type ForecastConfirm = { id: string; docNo: string; company: string; type: string; deliveryDate: string | null;
  status: string; directShip: boolean; reportSent: boolean; salesDeleted: boolean; lines: ForecastLine[] };
export type ForecastData = { today: string; nextBusinessDay: string; confirms: ForecastConfirm[];
  importedAt: string | null; modesFailed: boolean; unitsReady: boolean };
export type RequestGuess = { category: '데스크탑' | '노트북' | '모니터' | null; candidates: string[] | null; // null = 품목 전체
  sure: boolean; conflict: boolean; unknown: ('cpu' | 'gen' | 'vga' | 'inch')[]; label: string };
// buildStockForecast({ assets, failedCategories, data }) → { categories, rows, unsure, newPending, excluded, confirms, selfCheck }
//   (순수, '가용' = INTERNAL_STOCK_STATUSES, 새기기 미정은 확실 예정과 따로)

// app/forecastActions.ts ('use server', revalidatePath 없음)
export async function getStockForecastData(): Promise<{ ok: true; data: ForecastData } | { ok: false; error: string; missingTable?: true }>;
// components/InventoryPage.tsx Props += failedCategories?: string[]   (app/page.tsx 가 넘김)
```

| 직원 | 할 일 | 파일(서로 안 겹침) |
|---|---|---|
| **db-schema** | §3 A SQL 블록(3칸)만(구분 수식 읽기는 기획실이 끝냄 — §0-5) | `supabase/asset_lifecycle_schema.sql` |
| **sql-review** | 위 블록 검사 → 사용자에게 건넴 | — |
| **developer A**(sonnet) | ① `assetWhat.ts` 먼저 ② 현황판 식을 `bucketOf` 로(결과 같음) ③ logAssetMovement `what`·SQL 전 다시 넣기(H6) ④ 로그 부르는 곳 인자만(H3) ⑤ 메모 글자 함수(N3) ⑥ 자산 이력 page(H5)·집계 액션(N1~N5) | `lib/inventory/assetWhat.ts`(새) · `lib/zoneStatus.ts` · `lib/inventory/movements.ts` · `lib/assetMovements.ts` · `lib/assetOutbound.ts`(새) · `lib/inventory/sheets.ts`(로그 3곳) · `app/shipment-prep/reportActions.ts`(applyStockUnit 메모 줄만) · `app/actions.ts`(사양 변경 로그 2곳) · `app/asset-history/page.tsx` · `app/asset-history/outboundActions.ts`(새) |
| **developer B**(**opus** — 짐작 규칙이 판단) (바뀜) | Y2~Y11·Y4b·Y14 순수 계산 + 읽기 + 액션, `gubunRule` 을 시트 값과 맞춰 봄(읽기 전용, 저장소 밖 스크립트), Y12 한 줄, page 가 못 읽은 탭 품목을 넘김 | `lib/inventory/gubunRule.ts`(새, 순수) · `lib/stockForecast/types.ts`·`requestCode.ts`·`forecast.ts`(새, 순수) · `lib/stockForecast/load.ts`(새, server-only) · `app/forecastActions.ts`(새, revalidatePath 없음) · `app/page.tsx`(prop 하나) · `app/inventoryStatus/actions.ts`(Y12 한 줄) |
| **ui-designer** (바뀜) | H7 표 칸 · N5/N6 상자(그대로) · Y15/Y16 IT 재고 리스트 상자 · 1920·1280·390 | `components/AssetHistoryTable.tsx` · `components/assetHistory/OutboundSummary.tsx`(새) · `components/StockForecastBox.tsx`(새) · `components/InventoryPage.tsx`(상자 자리·`failedCategories` 받기·빨간 칩 → 목록 좁히기) · (선택) `components/SpecBreakdownPanels.tsx`(내부재고 칩 켜졌을 때만 "→ 남음") · `app/globals.css`(필요하면 — PC 규칙은 핸드폰 블록 앞) |
| **integration-rules** | 구현 **전·후**: `reportActions.ts applyStockUnit`·`sheets.ts` 바뀐 곳이 "시트 쓰기 호출·순서·인자 변화 0, 이력 insert 인자만"인지 · 메모 글자 같은지(Node). C 는 바깥 쓰기가 없어 안 끼움 | — |
| **qa-checker** (바뀜) | tsc·build · Node 시험: bucketOf = 옛 식 / prepStockMemo 글자 같음·parse 되돌림 / outboundEvents 합치기(10분 짝·하루 1대·3일·같은 날 되돌림) / **gubunFromLabel 을 IT재고 지금 값과 맞춰 봄**(읽기 전용 scope, 저장소 밖 — 두 탭 다 같아야, §0-5 방법) / guessRequest 표(Y5 예마다 + 세대 읽기 + VGA 빈칸 가정 G1 + 글·사양 다름 → 후보) / buildStockForecast(배정 기기 두 번 안 빠짐·임대중·수리중(내부재고 밖)·새기기 미정·직송·보고 나감·지움·납품일 지남·못 읽은 탭) · `/` 에서 예약·수정 뒤 확인서를 다시 안 읽는지(네트워크) · 3분 기억 · 쓰기 0(시트·it_sales_*·카톡) · select 칸 · revalidatePath · 1920·1280·390 · 설명서·releases | — |
| **팀장** | 설명서 `lib/manual/docs/inventory.ts`(`inventory` IT 재고 리스트 — 상자 + `asset-history`) + updated · `lib/releases.ts` · CLAUDE.md 새 절(메모 글자 주의, **gubunRule = 시트 수식 사본 주의**, `/` 상자는 Supabase 만) | |

순서: db-schema → sql-review → (사용자 SQL — 코드는 SQL 전에도 동작, H6) / 개발 A·B·ui 같이(계약 먼저) → integration-rules 후(A 만) → qa → deploy-check.
배포 두 번 가능: ① A+B(자산 이력) ② C(IT 재고 리스트 상자).

---

## 6. 위험 · 열린 질문

**위험**
- R1 (갱신) 영업이 CPU 모델명·세대·그래픽을 적었으면 시트 수식대로 구분이 바로 나옴. "I5 사무용"처럼 세대가 없으면 후보(9세대 경계) → 구분 줄 숫자는 약하고 **품목 합계는 정확**. 비율은 **모름** → Y11 맞춤 검사로 배포 뒤 실측.
- R2 (갱신) 실측(12-03) A칸 굳은 값 0·빈칸 1 → 지금은 구분이 빈 기기가 거의 없음. 앱이 새 줄을 만들면 A칸이 빌 수 있음(pc-spec-edit R8) → 그 기기는 구분 줄에 안 잡히고 품목 합계에만.
- R3 시트를 직접 고친 출고는 이력이 없어 집계에서 빠짐(N7 안내).
- R4 완료 보고를 납품 전날 보내면 기기가 전날 임대중 → 집계는 납품일(Q2 답). 예측은 보고가 나가면 안 셈(이미 내부재고에서 빠짐)이라 맞음.
- R5 연결도 없고 ③ 상태도 안 바꾼 채 오늘 아침 내보낸 건(자산번호 없음)은 오늘 하루 예정에 남음(내일이면 빠짐).
- R6 영업이 막 만든 확인서는 누가 확인서 화면·홈·이 상자를 열어 받아야 들어옴 → Y10(10분 넘으면 받기).
- R7 (답 받음) 새기기 → Y4b.
- R8 IT재고 모니터 화면크기 글자 모양 **모름** → 숫자로만 비교, 23.8 과 24 는 다름(애매하면 다름).
- R9 (풀림) 라벨 `A#` = AMD 라이젠 — §0-5 실측.
- R10 손으로 임대중 잘못 눌렀다 다음 날 되돌린 건 한 번 셈(같은 날만 걸러짐) — 목록에서 보임.
- R11 개인정보: 상자에 확인서 업체명이 보임 — 영업도 이미 `/` 를 봄. 앱엔 로그인이 없어 주소를 아는 사람은 앱 전체(확인서 연락처 포함)를 봄 — 지금도 그럼(로그인 붙일 때 같이).
- R12 메모 글자에 기대는 규칙 → `prepStockMemo` 한 곳 + CLAUDE.md 주의 + Node 시험.
- R13 시트 한도: 자산 이력은 빈 칸 줄이 있을 때만 열 때 +1회·기간마다 +1회(화면 안 기억), IT 재고 리스트 +0.
- R14 (갱신) 전송량: `/` 는 자주 열림 → 상자가 펼쳐진 채 열 때마다 ① items 읽음(대상 수십 건, 한 번 크기 **모름**) → 3분 기억(Y14)·접으면 안 읽음·자동 새로 고침 없음. 배포 뒤 한 번 크기를 잴 것.
- **R15 (새) Q1 해석**: "IT 재고리스트"가 구글시트 'IT재고' 파일이라는 뜻이면 영업은 상자를 못 봄 → 팀장이 사용자에게 "영업이 앱 주소로 보나요?" 한 번 확인. 시트에 쓰는 건 이번 범위 밖.
- **R16 (새)** 9세대 경계(시트 수식) vs 사용자 "10세대" → Q5.
- **R17 (새)** `gubunRule.ts` 는 시트 수식의 사본 → 시트 수식을 바꾸면 어긋남. CLAUDE.md 주의 + qa 값 비교 방법(§0-5) 남김.
- **R18 (새)** '가용' 기준이 화면마다 다름(IT 재고 리스트·재고 문의 = 내부재고, 재고 현황판 = 수리중 포함) → 상자 제목 "내부재고 기준".
- **R19 (새)** 상자 숫자는 필터와 무관(Y16) → 표 위 "표시 n건"과 다를 수 있음 → 제목·설명 한 줄.

**2단계 후보(이번엔 안 함)**: S2 구분 못 함 줄을 IT가 골라 저장 · S3 입고 예정(구매입고예정)·교체로 돌아올 기기 더하기 · S4 홈 카드 "다 나가면 모자라는 구분 n개" · **S5 재고 현황판에도 `출고 예정`·`예정 뒤 가용` 칸 + 이미지 복사 줄**(옛 Y1·Y13). (옛 S1 시트 수식 읽기 = 이번에 반영 §0-5)

**남은 확인(팀장 → 사용자)**: Q5(맨 위 — 9세대, 추천 = 시트 수식대로) · R15(영업이 앱 주소로 보는지). Q1~Q4 는 답 받음.

---

## 7. 하지 않을 것(범위 밖)
- 구글시트·영업 웹앱·카톡에 예정 숫자 쓰기/보내기, 영업 Supabase 접속, 영업 표(`it_sales_*`) 쓰기.
- 시트 A칸 구분 수식 고치기(9/10세대 경계 포함 — Q5 가 "고친다"여도 별도 일).
- 확인서 없이 출고 준비 일정만 있는 출고(대수 모름) · 판매·철수·이전 확인서 · 유지보수·소프트웨어.
- 교체로 돌아올 기기·입고 예정을 다시 더하기(S3). 판매·폐기로 빠진 것을 '나감'에 넣기.
- 재고 현황판 예정 칸·이미지 복사 줄(S5) · 홈 카드·자동 알림 · 로그인/영업용 읽기 전용 화면 · 엑셀 내보내기.
- 옛 이력 줄에 지금 값을 되써 넣기 · 시트 직접 수정을 이력으로 잡는 동기화.
- 구분 못 함 줄 손으로 고르기(S2).
- 반출 `lib/withdrawal/stock.ts`·`logAssetNote` 수정(그 줄은 짝 줄·지금 값으로 보임).
