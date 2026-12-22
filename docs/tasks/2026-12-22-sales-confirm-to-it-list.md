# 판매 확인서도 IT 확인서 리스트에 — 조사·설계안 (2026-12-22)

사용자 요청(원문): **"확인서에서 판매 확인서도 퍼스트 라고 되어있으면 IT쪽 확인서 리스트에 있어야돼"**

보여 준 확인서(값 가림):

```
판매납품/퍼스트/운영팀/증설/OO상사 (현장명)/I5고급사무데스크탑 (사양: I5-10/16/256/730) 2대, 24인치 모니터 2대/확인서명필수
```

= 우리(퍼스트)가 직접 가서 납품하는 **판매** 건인데 품목이 IT 기기(데스크탑·모니터) → IT 가 기기를 준비해야 함.
지금은 `/confirm-form` 목록의 **`철수·이전·판매`(따로 보기) 칩**에만 들어가고 `출고 준비 확인서` 칩·준비하는 날·홈 숫자·기기 칸·출력에서 전부 빠져 있음.

---

## 0-답. 사용자 답 (2026-12-22) — **이 표가 설계 본문·§6 보다 우선**

| # | 물은 것 | 사용자 답 | 설계와 다른가 |
|---|---|---|---|
| **A1** | 판매만? 철수·이전도? | **판매만** | 같음(S5·S6 그대로) |
| **A2** | IT 건 가르기 | **품목 이름으로 어림**(영업에 표시 부탁은 이번에 안 함) | S3 에서 "+ 영업에 부탁" 을 **뺌** — 부탁 글을 쓰지 말 것 |
| **A3** | 옛 판매 확인서 | **켜는 날부터만**(그날 이후 납품일) | 같음 |
| **A4** | 종이(출력) | **IT 기재 칸 넣은 종이까지** | **S9 와 다름.** 다만 우리에게 판매 사본 양식(`saleDoc.ts`)이 없고 영업 저장소를 받아오는 절차(주석 속 실제 이름 가리기)가 따로 필요 → **조각 3 으로 미루고 목록·기기 칸(조각 1·2)을 먼저.** 종이를 할 때 사용자와 다시 상의(영업 양식 받아오기 vs 영업이 `data-it` 붙이기) |

팀장 메모: `gh` 가 이 PC 에 없어 영업 저장소를 바로 못 읽음(2026-12-22 확인).

---

## 0. 결정 표 (본문보다 이 표가 우선)

| # | 무엇 | 결정 | 까닭 |
|---|---|---|---|
| **S1** | **"퍼스트"를 가르는 새 규칙** | **안 만듦.** 이미 있는 `lib/salesConfirms/deliveryMode.ts` 의 `consignOf()`·`whoGoes()` 를 그대로 씀 | 영업 사본 `confTitle.ts titleSale` 의 `who(consign)` = `consign.trim() ? [consign] : ['퍼스트','운영팀']` → **제목 둘째 칸이 '퍼스트' = 위탁사 칸(`consign`)이 비어 있음**. 제목 글자를 파싱할 필요가 전혀 없고, `readDeliveryModes` 가 이미 그 칸을 읽는 질의를 가지고 있음 |
| **S2** | 범위를 가르는 함수 | `isOtherSalesType(type)` 은 **그대로 두고**(= "종류가 출고 준비 종류인가"), **새 순수 함수 하나**를 `types.ts` 에 더해 10개 호출처를 그것으로 바꿈 | `SALES_SHIP_TYPES` 에 `'판매'` 를 그냥 넣으면 **복합기 판매까지 전부** 출고 준비로 들어옴. type 만으로는 못 가름 |
| **S3** | IT 건인지 가르기 | **품목 글자로 어림**(기존 `itemKind()` 정규식 재사용) + 영업에 "판매 확인서에도 IT 표시" 부탁 | **`SaleDoc` 에는 `kind:'it'\|'mfp'` 칸이 아예 없음**(`lib/salesConfirms/salesForm/sale.ts` 실측) → `titleSale` 도 `IT/` 를 안 붙임. 사용자 예시 제목에도 `IT/` 없음. 근거가 품목 이름뿐 |
| **S4** | 상대방이 가는 판매·직송 | **새 코드 0** — 이미 있는 `directShip`·`who.notOurs` 거르기에 맡김 | 목록은 `groupOf()` 가 `directShip` 이면 '직송' 항목으로 보내고, 준비하는 날 숫자·홈 `준비 안 끝남` 은 `who.notOurs` 를 이미 뺌. **`other` 에서 빼기만 하면 그 장치들이 비로소 돌기 시작함** |
| **S5** | 철수 | **건드리지 않음** | 반출 보고(`/withdrawal`)가 철수 확인서를 **원본**으로 씀(`confirmSource`·`confirm_ids` 잠금·`returnProgress` 배지). 출고 준비 ④ units 로도 쓰면 같은 확인서를 두 흐름이 서로 다르게 다룸 |
| **S6** | 이전 | **건드리지 않음**(범위 밖) | 기기가 재고에서 나가지도 들어오지도 않음(고객 현장 A→B). 사용자도 판매만 말함 |
| **S7** | 품목 종류(`cat`) | 판매 품목의 `cat` 을 **품목 이름에서 뽑음** | 지금 `normalize.otherItemsFromDoc` 가 `cat: '판매'` 하나로 뭉갬 → `itemKind('판매')` = `other` → 사양 칸 없음·체크리스트 없음·진행 n/m 에 **안 셈**. `itemKind` 정규식이 이미 '데스크탑'·'모니터' 를 알아보므로 **이름을 넘기면 맞게 나옴** |
| **S8** | 매입가(`items[].cost`) | `formDoc` 을 만들되 **`cost` 를 뺀 사본**으로 — `normalize.formDocOf` 의 `svc` 방식 그대로 | 지금 판매는 `formDoc = null`(= 매입가가 브라우저로 안 가게 통째로 막음). 같은 함수에 갈래 하나만 더하면 안전하게 열 수 있음 |
| **S9** | 종이(출력) | **1차에서는 영업 원본 그대로만**(IT 칸 없음) | **우리에게 판매 사본 렌더러가 없음** — `renderCopy` 는 `confirm`·`swap`·`svc` 셋뿐이고 `salesForm/` 에 `saleDoc.ts` 가 없음(`sale.ts` 는 타입·카톡 파서뿐). `itFill.readFormMarks` 의 `form` 도 셋만 받음 |
| **S10** | SQL | **0** | ③ `it_sales_confirm_work`·④ `it_sales_confirm_units` 는 종류를 안 가림. 새 칸·새 표 없음 |
| **S11** | 가져오기(import) | **변경 0** | 판매 확인서는 **이미 ①② 에 저장되고 있음**(목록 질의가 종류를 안 가림, 최근 120일 + 안 끝난 옛 건) |
| **S12** | 재고 출고 예정 | **1차에서는 변경 0** | `lib/stockForecast/load.ts` 가 `isOtherSalesType` 이 아니라 **하드코딩 `type in ('납품','교체','')`** 로 따로 거름 → 그 줄을 안 건드리면 숫자가 안 움직임 |
| **S13** | 반출(`/withdrawal`) | **변경 0** | `WITHDRAWAL_CONFIRM_TYPES` = 철수·교체만. `returnProgress`·확인서 목록 반출 배지도 그 둘뿐 |
| **S14** | 완료 보고 → IT재고 위치 `임대중` | **지금 동작을 그대로 둠**(바꾸려면 따로 물음) | `eventKindOf('판매납품/…')` 는 **이미 '납품'** 이고, 2026-12-10 에 "판매납품 일정이 철수로 읽혀 재고 반영이 빠질 뻔한" 것을 **일부러 고쳤음**(CLAUDE.md 출고 준비 절). 즉 팀은 판매 기기도 `임대중` 으로 바꾸는 것을 이미 받아들였음 |
| **S15** | 스위치 | 새 파일 `lib/salesConfirms/config.ts`(순수 상수, import 0줄) | 저장소 관례(`overhaulSpec/config.ts`·`withdrawal/config.ts`). 비상 끄기 = 한 줄 |

---

## 1. 한 줄 목표와 쓰는 사람

**퍼스트가 직접 가는 IT 판매 확인서를 `철수·이전·판매`(따로 보기)에서 꺼내 `출고 준비 확인서` 로 옮겨, 납품 확인서와 똑같이 기기 칸을 적고 준비하게 한다.**

- **PC**(IT팀원) — 목록 `출고 준비 확인서` · 준비하는 날 · 상세 기기 칸 입력 · 출력
- **핸드폰**(창고·현장) — 상세에서 자산번호·시리얼 적기(지금 납품 확인서와 같은 화면, 새 화면 없음)

---

## 2. 조사 결과

### 2-1. '퍼스트'는 어디서 알 수 있나 — **payload `consign` 칸 하나**

영업 사본 `lib/salesConfirms/salesForm/confTitle.ts`:

```
const who = (consign, withOps = true) => (consign.trim() ? [consign.trim()] : withOps ? ['퍼스트','운영팀'] : ['퍼스트']);
export function titleSale(d: SaleDoc) {
  return join(d.consign ?? '', d.head ?? '', ['판매납품', ...who(d.consign ?? ''), route, d.company, items, contractWord(d.contract)]);
}
```

→ 제목 둘째 칸 `퍼스트` = **`consign` 이 빈 값**. 위탁이면 그 자리에 위탁사 이름이 들어가고 맨 앞에 `★` 가 붙음.

그래서 **새 정규식·새 파일이 필요 없음**:

| 쓸 것(이미 있음) | 파일:함수 | 판매에 그대로 되는가 |
|---|---|---|
| 위탁사 이름 | `deliveryMode.ts consignOf(d)` | ✅ `SaleDoc.consign` 있음 |
| 직송 | `deliveryMode.ts isDirectShip(d)` | ✅ `SaleDoc.shipType`·`head` 있음 |
| ★ · 택배·퀵 · 앞머리글 | `deliveryMode.ts confirmDeliveryHints(input)` | ✅ `SaleDoc.title`·`head`·`special`·`address` 있음 |
| 누가 가는지 | `deliveryMode.ts whoGoes(hints, saved)` | ✅ |
| payload 에서 네 칸만 읽기 | `listQuery.ts readDeliveryModes()` | ✅ 질의가 `payload->>consign` 등 top·doc 둘 다 읽음 |

**지금 막고 있는 것은 단 한 줄씩** — `readDeliveryModes` 의 호출자(`rowsFor` `modeIds`)와 `readDeliveryHints` 의 `list` 가 `filter((c) => !isOtherSalesType(c.type))` 로 판매를 **미리 빼고 있음**.

`parseEventTitle`(`lib/shipmentPrep.ts`)은 **네이버 일정 제목용**이고 확인서용이 아님. 다만 같은 규칙을 이미 알고 있음 — 주석 "1) k+1 '퍼스트' · k+2 '운영팀'(납품·교체·**판매**)". 확인서 쪽에서 쓸 일은 없음(payload 칸이 더 정확).

### 2-2. 판매 확인서엔 **IT 표시 칸이 없음** (가장 중요한 빈틈)

`lib/salesConfirms/salesForm/sale.ts` 의 `SaleDoc` 실측:

```
items: SaleItem[];   // { name, maker, spec, price, qty, cost? }
… consign? shipType? head? title? …
```

- **`kind` 칸 없음** — `ConfDoc`·`SwapDoc`·`SvcDoc` 에는 있어서 제목에 `IT/` 가 붙는데 판매엔 그 갈래가 아예 없음.
- `SaleItem` 에 **`cat`(품목 종류) 칸도 없음** — 이름 한 글자(`name`)에 "I5고급사무데스크탑" 처럼 다 들어 있음.

→ "이 판매가 IT 것인가"를 알 수 있는 근거는 **품목 이름뿐**. 다행히 `lib/salesConfirms/itemKind.ts itemKind()` 가 이미 `데스크탑|데스크톱|노트북|맥북|태블릿|아이패드|본체|올인원|워크스테이션|PC`·`모니터` 를 알아봄 → **이름을 그대로 넘기면 올바른 종류가 나옴**(`itemKind('I5고급사무데스크탑')` = `device`, `itemKind('24인치 모니터')` = `monitor`).

### 2-3. 지금 판매가 빠지는 자리 — `isOtherSalesType` 호출처 10개

| 파일:함수 | 지금 하는 일 | 판매를 넣으면 |
|---|---|---|
| `lib/salesConfirms/listQuery.ts buildRow` (215) | `other` → `items=[]`·`units=[]`·진행·사양 요약 안 만듦 | 기기 칸·진행 n/m·사양 요약이 생김 |
| `lib/salesConfirms/listQuery.ts readDeliveryHints` (554) | 판매를 목록에서 뺌 | ★·택배·누가 가는지 배지가 생김 |
| `lib/salesConfirms/listQuery.ts rowsFor` (611) | 직송 판정 대상에서 뺌 | `directShip` 이 붙어 '직송' 항목으로 자동 분리 |
| `components/salesConfirms/SalesConfirmListPage.tsx groupOf` (101) | `other` 칩으로 | `ship`(또는 `direct`) 칩으로 — **사용자가 원한 것** |
| `components/salesConfirms/SalesConfirmListPage.tsx loadBadges` (331) | 📋 출고 준비 배지 안 읽음 | 배지가 생김(서버 질의 대상 +n) |
| `components/salesConfirms/SalesConfirmDetail.tsx` (159) | 기기 칸·체크리스트·🖨 출력 숨김 | 전부 생김 |
| `components/salesConfirms/SalesPrintDialog.tsx` (375) | 영업 원본 보기만 | 🖨 확인서 출력 칩이 생김 — **사본이 없어 `blocked`**(§2-5) |
| `lib/salesConfirms/work.ts loadSalesConfirmDetail` (531) | ④ units·명단·체크리스트 안 읽음 | 읽음 |
| `lib/salesConfirms/prepLink.ts` (312·403·430) | 짝짓기·배지 대상에서 뺌 | 출고 준비 일정과 짝지어짐 |
| `app/confirm-form/prepLinkActions.ts` (294) | "보고 기기를 확인서로 옮기기" 거절 | 허용됨 |
| `lib/homeDashboard.ts` (460·465) | 홈 숫자에서 뺌 | 홈 숫자 ↑(§2-4) |

### 2-4. **숫자가 어떻게 바뀌는가** (배포 직후 사용자가 놀랄 곳)

| 어디 | 지금 | 판매를 넣으면 |
|---|---|---|
| 목록 칩 `출고 준비 확인서 n` | 판매 0 | **↑** (판매 중 퍼스트·IT 건 수만큼) |
| 목록 칩 `철수·이전·판매 n` | 판매 포함 | **↓** 같은 수만큼 |
| 목록 칩 `직송 n` | 판매 0 | **↑** (위탁 직송 판매가 있으면) |
| 준비하는 날 숫자 카드(준비 남음·완료) | 판매 0 | **↑** 그날 납품분 판매만큼 |
| 준비하는 날 맨 아래 회색(상대방이 감) | 판매 0 | **↑** ★ 위탁 판매 |
| 목록 `자산 n/m` 진행 | 판매는 '-' | 숫자가 생김(처음엔 전부 `0/m`) |
| 홈 `영업 확인서 › 새로 들어옴` | 판매 0 | **↑ 가장 크게 튐** — 최근 30일 판매 중 **아무도 상세를 안 연 건 전부** |
| 홈 `…까지 준비 안 끝남` | 판매 0 | **↑** (오늘~다음 영업일 납품 판매) |
| 홈 `영업에서 수정됨` | 판매 0 | **↑** |
| 홈 `… 출고 일정 없음` | 판매 0 | **↑** — 판매 제목엔 `IT/` 가 없어 일정이 리스트에 안 떠 있을 수 있음 |
| 홈 `영업에서 지웠는데 준비 중` | 판매 0 | **↑** |
| 재고 출고 예정(`StockForecastBox`) | 판매 0 | **변화 0**(S12 — `load.ts` 의 하드코딩 거르기를 안 건드림) |
| 재고 들어올 예정 | — | **변화 0**(철수·교체만) |
| 반출 보고·반출 끝 배지 | — | **변화 0**(철수·교체만) |

> **홈 `새로 들어옴` 이 갑자기 수십 건이 되는 것**이 이 작업에서 사람이 가장 먼저 느낄 변화 → §6 Q3(기준일) 로 물음.

### 2-5. 출력(종이)은 왜 지금 안 되나

```
normalize.ts:389-397   otherRenderer('sale') → formDoc = null      // 판매 doc 의 items[].cost(대당 매입가)가 브라우저로 안 가게
printFill.ts:563       renderCopy(doc, renderer: 'confirm'|'swap'|'svc', …)   // 'sale' 갈래 없음
salesForm/               confirmDoc.ts·swapDoc.ts·svcDoc.ts 만 있음 — saleDoc.ts 없음
itFill.ts readFormMarks  form = 'confirm'|'swap'|'svc' 만 받음(그 밖은 null → checkFormMarks 'form' 오류)
SalesPrintDialog buildOtherPrint   영업 실시간 HTML 만, 못 받으면 OTHER_NO_LIVE("받아 둔 양식이 없어요")
```

**세 갈래**

| 안 | 할 일 | 비용 | 위험 |
|---|---|---|---|
| **A(추천, 1차)** | **출력은 지금처럼 영업 원본 그대로.** `formDoc` 만 `cost` 빼고 만들어 둠(§3-3) | 작음 | 영업 서버가 안 되면 못 뽑음(지금과 같음). IT 자산번호는 종이에 안 나감 → **사람이 손으로 적거나 완료 보고·카톡으로 전달** |
| B | 영업에 "판매 양식에도 `data-it` 표시를 붙여 달라" 부탁 → 우리는 `readFormMarks`·`checkFormMarks`·`SalesRenderer` 에 `'sale'` 만 더함 | 작음(우리 쪽) | 영업 일정에 달림. 영업이 안 붙이면 영영 안 됨 |
| C | 영업 `lib/saleDoc.ts` 사본을 받아 `renderCopy` 에 'sale' 갈래 | 큼 — CLAUDE.md "영업 새 판 받는 법"(blob 비교 → import 따라가기 → 주석 속 실제 상호·이름·번호 가리기 → 토큰 열 대조) 절차 전부 | 영업 코드 주석에 실제 고객명·전화가 있음(가리기 작업 필수) |

→ **1차 = A**, B 는 영업에 부탁만 해 두고 답이 오면 작은 조각으로.

### 2-6. 짝짓기(`prepLink`)는 이미 판매를 알고 있음

- `prepLinkRules.eventKindOfTitle` 의 `KIND_SEG` 에 **`판매납품` 이 이미 있고** → `'판매'` 로 읽음.
- `prepLinkRules.kindMatches`: `if (/이전|판매/.test(t)) return true;` — **판매는 구분을 안 봄**(= 날짜·상호만 맞으면 후보).
  → ⚠ 같은 날 같은 업체에 납품 일정과 판매 확인서가 둘 다 있으면 **판매 확인서가 납품 일정에 붙을 수 있음**. 조각 4에서 `'판매' ↔ 판매 일정` 으로 좁힐 것(아래 §5).
- `prepLinkRules.salesTitleOf` 는 `confirm`·`swap`·`svc` 만 → 판매는 `''`(확실 짝짓기 `sure` 없음, 상호+날짜 후보로만). `titleSale` 이 **우리 사본에 이미 있으므로** 한 줄 더하면 확실 짝짓기도 됨.

### 2-7. 완료 보고·IT재고 (가장 조심할 곳)

`prepLink.linkedReportSource` 가 **`b.other` 를 `excluded` 로 빼고 있음** → 판매를 넣으면 그 확인서 ④ 기기가 **완료 보고 units 로 자동으로 들어가고**, 보고를 보내면

1. 카톡 `! IT 출고` 에 기기 목록이 나가고
2. `applyStockUnit` 이 IT재고 위치를 **`임대중`** 으로, 비고에 `yy.mm.dd 업체명` 을 붙임

**이건 새 위험이 아님** — `eventKindOf('판매납품/…')` 는 이미 `'납품'` 이고, 2026-12-10 에 "판매납품 일정이 철수로 읽혀 재고 반영이 빠질 뻔한" 것을 **일부러 고쳤음**(CLAUDE.md). 지금은 사람이 기기 칸을 손으로 적어야 해서 빈도가 낮을 뿐, 규칙은 같음.
→ **그대로 두되**(S14) §6 Q5 로 "판매 기기도 `임대중` 이 맞는지" 한 번 확인받음.

---

## 3. 데이터 설계

### 3-1. SQL — **0건**

- ③ `it_sales_confirm_work`·④ `it_sales_confirm_units` 는 확인서 종류를 안 가림 → 판매도 그대로 씀.
- 새 칸·새 표·새 색인 **없음**. 가져오기(①②)도 변경 0 — 판매 확인서는 **이미 저장돼 있음**.

### 3-2. 새 순수 판정 — `lib/salesConfirms/types.ts` 에 **한 곳만**

```
isSalePrepTarget(input): boolean      // '판매' 중 출고 준비로 볼 것
isPrepTargetConfirm(input): boolean   // = !isOtherSalesType(type) || isSalePrepTarget(input)
```

- 입력 = `{ type, consignName, directShip, itemNames }` — **payload·연락처 안 받음**.
- `isSalePrepTarget` 의 세 조건(전부 참일 때만):
  1. `type` 이 `'판매'`
  2. **퍼스트가 감** = `consignName === ''`(= 제목 둘째 칸 '퍼스트') — `consignOf()` 결과를 그대로 받음
  3. **IT 품목이 하나라도 있음** = `items[].model`(판매는 영업 `name`)을 `itemKind()` 에 넣어 `device`·`monitor` 가 하나라도 나옴
- `isOtherSalesType`·`SALES_SHIP_TYPES` **본문은 한 글자도 안 바꿈**(지금 뜻 = "출고 준비 **종류**인가" 그대로).
- **정규식 사본 금지** — 품목 판정은 `itemKind()` 를 `import`.

### 3-3. `normalize.ts` 두 줄

| 지금 | 바꿀 것 | 까닭 |
|---|---|---|
| `formDoc = otherRenderer ? null : formDocOf(raw.doc, renderer)` | `sale` 이면 `formDocOf(raw.doc, 'sale')` | 출력·짝짓기 제목·직송 판정이 `doc` 을 봄 |
| `formDocOf(doc, renderer)` 의 `svc` 갈래 | `renderer === 'svc' \|\| renderer === 'sale'` 이면 `items[].cost` 뺀 새 배열 | **매입가가 브라우저로 안 가게**(svc 와 똑같은 방식) |
| `otherItemsFromDoc` 의 `cat: typeText \|\| '판매'` | `cat = itemCatOf(name) \|\| '판매'`(이름에서 뽑음) | `itemKind` 가 종류를 맞게 읽어야 사양 칸·체크리스트·진행이 생김 |

> ⚠ `formDoc`·`items[].cat` 은 **원문 hash 와 무관**(hash 는 `payload` 원문 기준) → 가짜 "영업에서 수정됨" 이 안 생김. 저장된 payload 를 **지금 normalize 로 다시 읽는** 구조라 **배포만 하면 옛 판매 확인서에도 바로 반영됨**(CLAUDE.md 「영업 확인서 가져오기」 절).

### 3-4. 스위치 — 새 파일 `lib/salesConfirms/config.ts` (순수 상수, import 0줄)

```
SALES_PREP_INCLUDE_SALE  = false   // 조각 1~3 — 목록·상세·기기 칸
SALES_PREP_SALE_FROM     = ''      // 'YYYY-MM-DD' — 이 날짜 이후 납품분만(빈 값이면 전부)
SALES_PREP_SALE_LINK     = false   // 조각 4 — 출고 준비 일정 짝짓기·완료 보고(가장 위험)
```

- 비상 끄기 = **한 줄 `false`**(그 뒤로 판매는 예전처럼 `철수·이전·판매` 칩으로 돌아감 — 이미 적은 ④ 기기 칸은 표에 남지만 화면에서 안 보임).
- 구글시트·네이버·카톡·works·영업웹에 **쓰는 코드는 한 줄도 안 바뀜**(조각 4를 켜면 완료 보고를 통해 **기존** 카톡·IT재고 길로 기기가 더 흘러갈 뿐 — 그때 integration-rules).

---

## 4. 화면 흐름

### PC (IT팀원)

1. `/confirm-form` → 위 항목 칩 **`출고 준비 확인서`** 에 판매 건이 같이 보임(줄 앞 `판매` 칩으로 구분).
2. 준비하는 날을 고르면 그날 납품분 판매도 지역 순으로 섞여 나옴 — 직송·상대방이 가는 판매는 예전처럼 '직송' 항목/맨 아래 회색.
3. 줄을 누름 → 상세. 품목이 `데스크탑 2 · 모니터 2` 로 나뉘고 기기 칸(제조사·모델명·자산번호·시리얼·출고사양)이 **납품 확인서와 똑같이** 생김.
4. 자산번호를 적음 → 진행 `2/4` → `4/4`.
5. `🖨` 를 누르면 **영업 원본 보기**만(1차 — "이 종류는 받아 둔 양식이 없어요"가 아니라 "판매 확인서는 영업 양식 그대로만 나와요 — IT 자산번호는 완료 보고로 전달돼요" 로 글만 고침).
6. (조각 4) 출고 준비 일정과 짝지어지면 📋 배지 → 완료 보고에 기기가 자동으로 들어감.

### 핸드폰 (창고·현장)

1. 홈 → `확인서` → `출고 준비 확인서` (오늘 준비할 것).
2. 판매 줄을 눌러 상세 → 기기 칸에 자산번호·시리얼 (지금 납품과 같은 `m-cards` 화면, **새 CSS 0**).
3. 출력 칩은 PC 와 같게 보이되 영업 원본만 — 창고에서는 쓸 일이 적음.

> 화면 틀은 **하나도 새로 안 만듦** — 지금 납품 확인서가 쓰는 화면이 `isOther` 분기만 풀리면 그대로 보임. 그래서 390px 확인은 "판매 줄 칩이 한 줄에 들어가나" 정도만.

---

## 5. 작업 분해 (조각별 — 서로 안 겹침)

### 조각 0 — (선택) 당장 찾기 쉽게 · 스위치 없음
| 누가 | 할 일 | 파일 |
|---|---|---|
| ui-designer | `철수·이전·판매` 칩 안에서 판매 줄에 `퍼스트` 배지, 칩 숫자 옆 `(퍼스트 n)` | `components/salesConfirms/SalesConfirmListPage.tsx` |

→ 설계안 승인까지 걸리는 동안의 임시방편. 안 해도 됨.

### 조각 1 — 판정 + 목록 (스위치 `SALES_PREP_INCLUDE_SALE`)
| 누가 | 할 일 | 파일 |
|---|---|---|
| developer | 새 순수 함수 `isSalePrepTarget`·`isPrepTargetConfirm`(§3-2) | `lib/salesConfirms/types.ts` · 새 `lib/salesConfirms/config.ts` |
| developer | `normalize` 두 줄 — `formDoc`(cost 뺀 사본)·`cat` 뽑기 | `lib/salesConfirms/normalize.ts` |
| developer | `buildRow`·`rowsFor`·`readDeliveryHints` 의 `isOtherSalesType` → 새 함수 | `lib/salesConfirms/listQuery.ts` |
| ui-designer | `groupOf`·`isOtherRow`·`loadBadges` 를 새 함수로, 판매 줄 `판매` 칩 | `components/salesConfirms/SalesConfirmListPage.tsx` |
| qa-checker | tsc·build · 10개 호출처 중 **안 바꾼 것이 어디인지** 목록 · 1920·1280·390 폭 |  |

### 조각 2 — 상세·기기 칸 (같은 스위치)
| 누가 | 할 일 | 파일 |
|---|---|---|
| developer | `loadSalesConfirmDetail` 의 `other` 를 새 함수로 | `lib/salesConfirms/work.ts` |
| ui-designer | `isOther` 를 새 함수로 — 기기 칸·체크리스트·소모품·날짜 라벨(`판매일`) | `components/salesConfirms/SalesConfirmDetail.tsx` |
| qa-checker | 판매 상세에서 ④ 저장 → 목록 진행 n/m 이 맞게 오르나 |  |

### 조각 3 — 출력 글 (같은 스위치)
| 누가 | 할 일 | 파일 |
|---|---|---|
| ui-designer | `isOther` 를 새 함수로 하되 **판매는 `mode='original'` 로 고정**(칩 숨김), 안내 글을 "판매 확인서는 영업 양식 그대로만 나와요"로 | `components/salesConfirms/SalesPrintDialog.tsx` |
| qa-checker | **매입가가 화면·HTML 어디에도 없는지**(`cost` 글자 검색) — `formDoc` 을 연 것이라 꼭 |  |

### 조각 4 — 출고 준비 짝짓기·완료 보고 (**따로 스위치 `SALES_PREP_SALE_LINK`**)
| 누가 | 할 일 | 파일 |
|---|---|---|
| developer | `otherIds`·`readPrepLinkForConfirm`·`readConfirmPrepBadges` 를 새 함수로 | `lib/salesConfirms/prepLink.ts` |
| developer | `salesTitleOf` 에 `'sale' → titleSale` 한 줄(확실 짝짓기) · **`kindMatches` 의 `/이전\|판매/ → true` 를 `판매 ↔ '판매'` 로 좁힘** | `lib/salesConfirms/prepLinkRules.ts` |
| developer | `MSG_MOVE_OTHER` 거절을 새 함수로 | `app/confirm-form/prepLinkActions.ts` |
| **integration-rules** | **구현 전·후 2회** — 완료 보고 ④ 가 카톡 `! IT 출고` 와 IT재고 위치 `임대중` 으로 흘러감. 「시트 쓰기 요청 수 0 증가」·「`applyStockUnit`·`buildPrepMessage`·`enqueueOutbox` diff 0」 확인 | |
| qa-checker | 같은 날 같은 업체 납품 일정에 판매 확인서가 안 붙는지 |  |

### 조각 5 — 홈 숫자 (같은 스위치 1)
| 누가 | 할 일 | 파일 |
|---|---|---|
| developer | `isOtherSalesType` 두 곳을 새 함수로 | `lib/homeDashboard.ts` |
| qa-checker | 켠 직후 홈 `새로 들어옴` 이 몇으로 뛰는지 **숫자를 보고에 적을 것** |  |

### 공통 마무리
| 누가 | 할 일 | 파일 |
|---|---|---|
| 팀장 | 사람이 알아야 할 변화 한 줄 | `lib/releases.ts` |
| 팀장 | 설명서 `confirm-form` 꼭지 + `updated` 날짜 | `lib/manual/docs/shipping.ts` (key `confirm-form`) |
| 팀장 | 이 절을 CLAUDE.md 「영업 확인서 가져오기」 아래에 | `CLAUDE.md` |

**sql-review 불필요**(SQL 0). **integration-rules 는 조각 4에서만**(조각 1~3·5 는 바깥에 쓰는 코드 0 — 읽기·화면뿐).

---

## 6. 사용자에게 물어볼 것 (모아서 한 번에 — 추천안 먼저)

> 전부 **추천안대로** 하셔도 됩니다. 다르게 하고 싶은 것만 말씀해 주세요.

**Q1. 판매만 할까요, 철수·이전도 같이 할까요?**
- **추천 — 판매만.** 철수 확인서는 이미 `반출 보고` 화면이 원본으로 쓰고 있어서(어떤 기기를 회수했는지·미회수가 그 확인서에 달려 있음) 출고 준비로 같이 옮기면 같은 확인서를 두 화면이 서로 다르게 다루게 됩니다. 이전은 기기가 창고에서 나가지도 들어오지도 않아 준비할 게 없습니다.

**Q2. "이게 IT 판매인지"를 어떻게 가를까요?**
- 판매 확인서에는 **IT/복합기 표시 칸이 아예 없습니다**(납품·교체·유지보수 확인서에는 있습니다). 그래서 제목에도 `IT/` 가 안 붙습니다.
- **추천 — 품목 이름으로 어림**: 품목에 데스크탑·노트북·모니터·NAS 같은 글자가 하나라도 있으면 IT 판매로 봄. 지금 납품 확인서 품목을 가르는 것과 **같은 규칙**을 씁니다.
- 같이: 영업에 "판매 확인서에도 IT 표시를 넣어 주세요"를 부탁드리면 어림이 아니라 정확해집니다(§7).
- 대안 — 퍼스트가 가는 판매는 **품목을 안 가리고 전부** 넣고 사람이 보기(복합기 판매도 섞여 보임).

**Q3. 지금까지 쌓인 옛 판매 확인서가 갑자기 쏟아집니다. 어떻게 할까요?**
- 켜는 순간 목록 `출고 준비 확인서` 와 **홈 카드 `새로 들어옴`** 이 확 뜁니다(최근 120일치 판매 중 아무도 안 연 건 전부).
- **추천 — 켜는 날짜부터**: "납품일이 ○월 ○일 이후인 판매만" (스위치 한 줄, 나중에 지우면 전부 보임). 옛 건은 지금처럼 `철수·이전·판매` 칩에 그대로 있습니다.
- 대안 — 전부 한 번에(한 번 훑어 정리할 생각이면).

**Q4. 종이(출력)는 어떻게 할까요?**
- **추천 — 이번엔 영업 양식 그대로**(IT 자산번호는 종이에 안 나감). 우리에겐 판매 확인서를 **직접 그릴 양식 사본이 없어서**(납품·교체·유지보수만 있음) 지금 만들면 일이 꽤 커집니다.
- 자산번호는 화면·완료 보고·카톡으로 전달됩니다.
- 대안 — 영업에 "판매 양식에도 IT 칸을 넣어 주세요"를 부탁하고, 되면 그때 작은 작업으로 붙임(권함).

**Q5. 판매로 나간 기기의 IT재고 위치를 무엇으로 할까요?**
- 지금은 완료 보고를 보내면 **`임대중`** 으로 바뀝니다(판매 일정도 그렇게 되도록 2026-12-10 에 일부러 고쳐 둔 상태입니다).
- **추천 — 그대로 `임대중`**(지금과 같게 — 바꾸면 그날부터 숫자가 달라지고 영업웹 창구에도 영향).
- 다르게 하고 싶으면(`판매` 로 바꾸기 등) 말씀해 주세요 — 따로 조각으로, 연동 검사와 같이 하겠습니다.

**Q6. 출고 준비 일정과 자동으로 이어 붙일까요?**
- **추천 — 조각 1~3(목록·기기 칸)을 먼저 켜 보고, 며칠 써 본 뒤 조각 4(일정 연결·완료 보고)를 따로 켬.** 조각 4는 카톡과 IT재고까지 닿아서 한 번에 켜면 잘못됐을 때 되돌리기가 어렵습니다.

---

## 7. 영업에 부탁할 것 (사용자가 전달)

1. **판매 확인서에도 "IT" 표시를 넣어 주세요** — 다른 확인서(`납품`·`교체`·`유지보수`)에는 IT/복합기 칸이 있는데 판매에는 없어서, IT 쪽에서 "이게 우리 건인지"를 품목 글자로 어림해야 합니다. (칸 이름 예: `kind: 'it' | 'mfp'`, 제목에 `IT/` 가 붙으면 더 좋음)
2. **판매 양식에도 IT 기재 칸(`data-it` 표시)을 붙여 주세요** — 납품·교체·유지보수 양식에 붙여 주시기로 한 것과 같은 방식. 붙여 주시면 IT 자산번호가 영업 종이 그대로에 찍힙니다.

> 둘 다 **안 해 주셔도 이 작업은 됩니다**(어림 + 영업 원본 출력). 해 주시면 더 정확해집니다.

---

## 8. 위험

| # | 위험 | 얼마나 | 막는 법 |
|---|---|---|---|
| R1 | **홈·목록 숫자가 갑자기 튐** — `새로 들어옴` 이 수십 건 | 큼(놀람) | Q3 기준일 · 켠 날 사용자와 같이 숫자 확인 · `lib/releases.ts` 에 "판매 확인서가 들어와 숫자가 늘었어요" 한 줄 |
| R2 | **매입가 유출** — 판매 `doc.items[].cost`(대당 매입가)가 브라우저로 감 | 큼 | `formDocOf` 에서 `svc` 와 **똑같이** `cost` 를 빼고 복사. ①② payload 원문에는 남으니 **payload 를 화면으로 보내는 코드를 새로 만들지 말 것**. qa-checker 가 출력 HTML·상세 응답에서 `cost` 글자 검색 |
| R3 | **복합기 판매가 IT 목록에 섞임** | 중간 | Q2 품목 어림. 어림이 틀리면 사람이 `철수·이전·판매` 칩에서 찾을 수 있음(사라지지 않음) |
| R4 | **엉뚱한 일정에 붙음** — `kindMatches` 가 판매면 구분을 안 봄 | 중간 | 조각 4에서 `판매 ↔ '판매'` 로 좁힘 + `salesTitleOf` 에 `titleSale` 을 더해 확실 짝짓기 |
| R5 | **완료 보고 → 카톡 `! IT 출고` · IT재고 `임대중`** 으로 기기가 더 흘러감 | 중간(지금도 같은 규칙) | 조각 4를 **따로 스위치**로 · integration-rules 전후 2회 · 첫 1건은 사용자와 같이 |
| R6 | `출고 일정 없음` 알림이 늘어남 — 판매 제목엔 `IT/` 가 없어 일정이 출고 준비 리스트에 안 떠 있을 수 있음 | 작음 | 제목에 `데스크탑`·`모니터` 가 있으면 `IT_KEYWORDS` 로 이미 뜸(사용자 예시는 뜸). 안 뜨는 건은 영업에 일정 부탁(지금과 같은 안내) |
| R7 | 판매 품목 종류 어림이 틀려 사양 칸이 안 나옴 | 작음 | `itemKind` 의 같은 정규식을 쓰므로 납품과 똑같이 틀림(새 위험 아님). 틀리면 `기타` 로 보이고 자산번호·시리얼은 그대로 적을 수 있음 |
| R8 | 영업웹에 알려야 하나 | — | **아니요.** 우리가 영업웹에 보내는 창구(`it-stock/1`·`it-device/1`·`it-reserve/1`)는 한 글자도 안 바뀜. 영업 export 에서 **읽기만** 더 함 |
| R9 | 되돌리기 | — | 스위치 한 줄 `false`. ④ 에 적어 둔 자산번호는 표에 남고 화면에서만 안 보임(다시 켜면 그대로 나옴) |

---

## 9. 하지 않을 것 (범위 밖)

- **철수·이전 확인서**를 출고 준비로 옮기는 것 (S5·S6)
- 판매 확인서 **사본 양식 만들기**(`saleDoc.ts` 받아 오기) — 영업이 `data-it` 를 붙이면 그때 작은 조각으로 (§2-5 C안)
- **재고 출고 예정**(`lib/stockForecast/load.ts`)에 판매 더하기 — 숫자가 또 움직이므로 따로
- **IT재고 위치를 `판매` 로 바꾸기** — Q5 답이 "바꾸자"면 따로 조각 + integration-rules
- **반출 보고**·반출 끝 배지·들어올 예정 — 철수·교체 그대로
- 가져오기(import)·①② 표·⑤ 상태·`payload_hash` 규칙 — 변경 0
- **새 SQL·새 표·새 칸·새 환경값** — 0
- 구글시트·네이버·카톡·works·영업웹 창구에 **쓰는 코드** — 0 (조각 4는 기존 길로 기기가 더 흐를 뿐)
- 로그인·권한 나누기 (`/confirm-form`·`app/confirm-form/*` 는 이미 로그인 뒤 — `AUTH_MODE='on'`)
