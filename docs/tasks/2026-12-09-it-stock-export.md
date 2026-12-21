# 영업웹에 IT 재고 읽기 창구 열기 (`GET /api/export/it-stock`) — 설계안 (2026-12-09)

요청: 영업웹(firstoa-smart-sales-os, 별도 앱)이 IT 재고를 자기 화면에서 보고 싶어 함. **화면은 영업웹이 만들고**, IT 웹앱은 **읽기 전용 내보내기 창구(API) 하나**만 엶.
영업 확인서 가져오기(우리 → 영업 `GET …/api/export/it-confirms` + 헤더 `x-export-key`)와 **방향만 반대인 같은 모양**.

작성: 기획실 도면우 · 상태: **사용자 승인(2026-12-09 "응")** — §7 Q1 = **사용자가 추천안을 바꿈(2026-12-09 "예약자이름도 있어야해") — `reserved` boolean + 예약자 이름 `reservedBy` 도 보냄**(예약일은 안 보냄), S9 = B안(팀장 승인).
크기: **중간** — 새 파일 4개 + 작은 고침 3곳(문서 빼고), SQL 없음, 화면 없음. developer 1명 + qa-checker + deploy-check.

---

## 이미 정해진 것 (사용자 결정 — 다시 묻지 않음)

| Q | 결정 | 이 설계에서 |
|---|---|---|
| Q1 | 넘기는 범위 = **내부재고만**(`INTERNAL_STOCK_STATUSES` = 상품화준비중 + 상품화완료, `lib/filters.ts`) | 기기 줄·요약은 이 두 상태만. 임대중·수리중·판매·폐기·미정·기타는 줄로 안 나감(S2) |
| Q2 | **'출고 예정 빼고 남는 재고' 숫자도 같이** — IT 재고 리스트 상자와 **같은 숫자**(같은 함수, 영업웹이 다시 계산 안 함) | 서버가 `buildStockForecast` 를 그대로 불러 결과를 옮겨 담음(S4) |
| Q3 | 시트 한도 보호 = **60초 재사용**(이 창구 전용). IT 화면 읽기는 지금처럼 매번 바로 | 메모리 재사용은 `lib/stockExport/serve.ts` 한 곳, IT 화면 코드는 import 금지(S5) |
| 방식 | 영업웹이 우리 `GET https://firstoa-it.vercel.app/api/export/it-stock` 를 헤더 키로. 키 값은 사용자가 Vercel 에 직접(우리는 못 읽음), 코드·문서·채팅에 값 금지 | S1·§6 사용자 할 일 |

## 설계 결정 (S1~S11)

| # | 결정 | 이유 |
|---|---|---|
| S1 | 주소 **`GET /api/export/it-stock`**, 헤더 **`x-export-key`**, 우리 환경값 **`IT_STOCK_EXPORT_KEY`**(Production 만·Sensitive). 키는 **32자 이상**이어야 켜짐. `SALES_EXPORT_KEY` 와 **다른 값** | 영업 쪽 `/api/export/it-confirms` 와 짝이 맞는 이름. 방향마다 키를 따로 두면 한쪽을 바꿔도 다른 쪽이 안 끊김 |
| S2 | 기기 줄 = `listAllAssets()` 결과 중 `status` 가 내부재고인 것만. **상태는 다시 계산하지 않음**(이미 `parseLocationStatus_` 가 매긴 값 — 12-09 M·N 선반 포함) | 상태 기준을 한 곳(`lib/inventory/status.ts`)에만 둠 |
| S3 | 기기 칸은 **골라 담기(화이트리스트)** — 자산 객체를 통째로 펼치지 않음(§3-2). 안 보내는 칸은 §3-3 | 자산(Asset)에 칸이 늘어도 저절로 밖으로 안 나가게 |
| S4 | 출고 예정 = **`buildStockForecast({ assets: 전체 자산, failedCategories, data: loadStockForecastData() })`** — 상자와 같은 함수·같은 입력. 결과에서 **업체명·문서번호·자세히(details)·맞춤 검사**를 빼고 숫자만 옮겨 담음. 확인서는 **영업 id(salesId)** 만 | 전체 자산(임대중 포함)을 넣어야 "배정한 기기가 이미 임대중" 판정이 상자와 같음. 업체명은 영업웹이 자기 id 로 찾으면 됨 |
| S4b | 상자의 "오늘 n건 · 다음 영업일 n건 · 그 뒤 n건" 셈을 **새 순수 함수 `countConfirmBands`**(forecast.ts)로 빼서 상자와 창구가 같이 씀 | 지금은 상자 안 useMemo 에만 있음 — 두 벌이면 언젠가 다름 |
| S5 | **60초 재사용**: 이 창구만의 메모리(서버 인스턴스마다 하나). 60초 안 다시 오면 방금 만든 응답 그대로(`reused: true`), **동시에 여러 번 와도 시트는 한 번**(진행 중 Promise 를 같이 기다림). 결과가 무엇이든(일부·전부 못 읽음 포함) 60초 담음, **예외(500)는 안 담음** | 사용자 Q3. 429 뒤 바로 다시 읽으면 한도만 더 씀 |
| S6 | 응답 코드: **200**(일부 탭 못 읽음 포함 — `failed`로 알림) · **401**(키 없음·틀림 — 둘 다 같은 응답) · **503**(키 설정 없음·시트 설정 없음·다섯 탭 전부 못 읽음 + `Retry-After: 60`) · **500**(예상 못 한 오류). 전부 `Cache-Control: no-store`. **CORS 헤더 없음**(브라우저에서 못 부름) | 영업웹 서버끼리 부르는 창구. Vercel CDN 이 응답을 담지 않게 |
| S7 | 키 비교 = 받은 값·환경값을 각각 sha256 → `timingSafeEqual`(32바이트끼리). 앞뒤 공백은 잘라서 비교 | 길이·글자 어디서 틀렸는지 시간으로 안 샘. 붙여 넣다 들어간 줄바꿈 사고 방지 |
| S8 | 로그 = `[it-stock-export]` + 응답 코드·재사용 여부·기기 수·못 읽은 탭 이름·걸린 시간만. **키·값·IP·응답 본문 없음**, Supabase 오류는 code 만(기존 규칙) | CLAUDE.md 로그 규칙 |
| S9 | **영업 확인서 받기는 응답을 기다리게 하지 않음.** 응답 뒤 `after()` 에서, 마지막 받기가 **10분 넘었을 때만** 기존 `runSalesConfirmImport({ trigger: 'export' })` 한 번 — **홈 화면과 같은 조건·같은 함수**(⑤ 'main' 55초 겹침 막기도 그대로). 응답엔 `importedAt`·`importStale` 를 실음 | 아래 "S9 판단" 참고. **팀장 확인 지점** |
| S10 | 시트 모드만(`DATA_SOURCE === 'sheets'`). Supabase 모드면 503 `not_configured` | IT 재고 리스트도 시트 모드가 기본·현역. 예비 모드까지 맞추는 건 범위 밖 |
| S11 | 응답 맨 위 **`schema: 'it-stock/1'`**. 칸을 **더하는 것**은 1 그대로, 칸을 **빼거나 뜻을 바꾸면** 2 로 올리고 영업웹에 먼저 알림 | 영업웹이 모양 바뀜을 알아챌 수 있게 |

### S9 판단 — 영업 확인서 사본이 오래됐을 때 (팀장 확인 지점)

- IT 상자는 열 때 `importedAt` 이 10분 넘었으면 `/api/sales-confirms/import` 를 부르고 **기다렸다가** 다시 읽음. 창구가 똑같이 하면 영업웹 요청 안에서 우리가 영업웹 export 를 다시 불러 **최대 8~15초** 늦어짐(그날 첫 받기는 90일 창 15초) → 안 함.
- 그런데 **아예 안 부르면**(팀장이 처음 제안한 A안) IT 팀원이 앱을 안 켠 **저녁·주말엔 사본이 몇 시간 묵을 수 있음** — 영업이 저녁에 다음 날 납품을 잡을 때 다른 영업 사원이 오후에 만든 확인서가 숫자에서 빠짐. 이게 이 기능이 막으려는 바로 그 상황.
- 그래서 **B안(추천)** = 응답은 바로 주고, 응답 뒤 `after()` 로 받기만 깨움 → 1분 뒤 영업이 🔄 하면 반영. 홈(`app/home/page.tsx` 58~69줄)이 이미 똑같이 함.
  - 창구 자체는 여전히 시트·IT 값(③④)에 쓰지 않음. 깨우는 건 **기존 받기 코드**(영업 원본 사본 ①②⑤만 씀)이고 바뀌는 코드 0줄(trigger 이름 한 개만 더함).
  - 60초 재사용 때문에 깨우기도 최대 1분에 1번(인스턴스마다), 받기 쪽 55초 겹침 막기가 한 번 더 거름. 키가 새도 받기를 1분에 1번 넘게 못 돌림.
- 팀장이 "창구는 무엇도 깨우지 않는다"를 원하면 **A안**: after() 블록을 빼고 `importStale` 만 보냄(영업웹 화면에 "확인서 반영 n분 전" 표시). 바뀌는 곳은 route.ts 한 곳.

---

## 0. 조사 결과 — 코드로 확인한 것

### 0-1 재고 읽기
- `lib/inventory/sheets.ts listAllAssets()` → `{ assets, failed }` — 5탭 batchGet **1회**. 429 면 다섯 탭 모두 failed(탭별로 다시 안 읽음), 그 밖 실패는 탭별 읽기로 한 번. 못 읽은 탭을 빈 목록으로 숨기지 않음(`lib/inventory/tabRead.ts`).
  - 부수 효과: 읽은 김에 **쓰기용 행 번호 색인**(`cacheByCategory`)을 갈아 둠 — 창구가 불러도 해 없음(더 새 색인).
  - `TabReadFailure = { tab: 품목 이름, status: HTTP 숫자|null, message }` — message 에 구글 오류 글이 들어갈 수 있어 **밖으로 안 보냄**(tab·status·한도 여부만).
- 상태 = `mapRowToAsset` 안에서 `parseLocationStatus_(위치, 품목, 비고)` — 상품화완료 = PC 는 `영문1+숫자` 위치, 모니터·빔은 `A~F·I·L·M·N + 숫자`(K 는 기타), 상품화준비중 = 위치에 `오버홀`·`PM`.
  → **상품화준비중 기기의 위치 원문엔 사람이 쓴 글(이름 등)이 들어갈 수 있음** — 위치 칸을 안 보내는 이유(§3-3).
- `Asset`(`lib/types.ts`) 칸 중 시트 원문 그대로인 것: 비고(history — 회수 꼬리 `yy.mm.dd 업체명 회수`, 출고 꼬리 `yy.mm.dd 업체명`), 업체명·종료일(수식), 예약자·예약일, 구입처·구매단가(매입가), 담당자·OS·메인보드 등(오버홀 펼침 P~Y), 시리얼.
- IT 재고 리스트 page(`app/page.tsx loadItems`)는 시트 모드면 `listAllAssets` 그대로 + 구매단가 덧씌우기(창구는 안 씀 — 매입가는 안 보냄).

### 0-2 출고 예정 숫자
- 상자 `components/StockForecastBox.tsx`: 펼칠 때 `getStockForecastData()`(= `lib/stockForecast/load.ts loadStockForecastData` — Supabase 만, 연락처·payload 안 읽음, 쓰기 0) → `importedAt` 10분 넘으면 받기 부르고 다시 읽음 → `buildStockForecast({ assets: items(필터 전 전부), failedCategories, data })`(순수).
  - 상자는 결과를 sessionStorage 에 **3분** 기억(같은 탭에서 다시 열 때) — 창구 숫자와 잠깐 다를 수 있는 이유 중 하나.
  - 띠 숫자(오늘·다음 영업일·그 뒤 확인서 건수)는 상자 안 `band` useMemo 에서 셈 → S4b 로 빼냄.
- `buildStockForecast` 결과(`lib/stockForecast/types.ts StockForecast`)에 **업체명이 들어 있는 곳**: `rows[].confirms[]`·`unsure[].confirms[]`·`newPending[].confirms[]`(ForecastConfirmRef — company·docNo), `confirms[]`(brief), `excluded[].details`(자산번호 — 업체명, `위치 … ` 원문), `excluded[].confirms`. → 창구는 이걸 **안 옮김**(§3-4).
- 숫자 칸(`categories[]`·`rows[]` 의 stock·today·next·later·remaining·newPending, `unsure[].count·remaining`)엔 이름 없음. `label` 은 코드·이유로 만든 글(업체명 없음 — groupLabel·EX_LABEL 확인).
- 출고 예정은 **데스크탑·노트북·모니터만**(빔·기타주변기기는 기기 줄만).

### 0-3 비슷한 기존 것
- 밖에서 우리를 키로 부르는 창구는 **아직 없음**. 키 확인 선례: cron(`Authorization: Bearer` 단순 비교), 계약관리 잠금(`lib/contracts/crypto.ts` — timingSafeEqual).
- 같은 사이트 요청 확인(`lib/withdrawal/requestGuard.ts`)은 브라우저용 — 서버끼리 부르는 이 창구엔 안 맞음(Origin 이 없음).
- 영업 쪽으로 부르는 코드 `lib/salesConfirms/source.ts`: 키는 헤더로만, 로그·오류엔 HTTP 숫자만, `cache: 'no-store'`, 시간 제한 — 지침 글에 같은 규칙을 적음.
- 재고 문의(`lib/inventoryInquiry.ts`) = 카톡 붙여넣기 대조, 재고 현황판(`lib/zoneStatus.ts`) 가용재고 = 준비중+완료+**수리중** → 창구 숫자(내부재고)와 **다름**(지침에 적음).

---

## 1. 한 줄 목표 · 쓰는 사람

- **목표**: 영업웹 서버가 키를 들고 부르면, IT 내부재고 기기 목록 + 품목·구분별 대수 + "출고 예정 빼고 남는 재고"(IT 상자와 같은 숫자)를 JSON 으로 돌려줌. 읽기만.
- **쓰는 사람**: 영업웹 **서버**(사람이 직접 안 부름). 화면은 영업웹 몫 — 영업 사원 PC·핸드폰. IT 쪽 화면 변화 없음.

## 2. 재사용·확장 지점 (파일:함수)

| 무엇 | 어디 | 어떻게 |
|---|---|---|
| 재고 읽기 | `lib/inventory/sheets.ts` `listAllAssets`·`isInventorySheetConfigured` | 그대로 부름(안 고침) |
| 내부재고 기준 | `lib/filters.ts` `INTERNAL_STOCK_STATUSES` | 그대로 |
| 한도 실패 판정 | `lib/inventory/tabRead.ts` `isQuotaFailure`·`failedEveryTab` | 그대로 |
| 세부 구분(묶음 열쇠) | `lib/inventory/assetWhat.ts` `whatOf`·`bucketOf` | 그대로 — 출고 예정 `rows[].code` 와 같은 글자 |
| 사양 조각 | `lib/inventory/specLabel.ts` `splitSpecLabel` | 그대로(6조각일 때만) |
| 확인서 읽기 | `lib/stockForecast/load.ts` `loadStockForecastData` | 그대로 |
| 출고 예정 계산 | `lib/stockForecast/forecast.ts` `buildStockForecast` | 그대로 + **`countConfirmBands` 새로 export**(S4b) |
| 상자 띠 숫자 | `components/StockForecastBox.tsx` `band` useMemo | `countConfirmBands` 부르게(글자·숫자 그대로) |
| 영업 확인서 받기(S9) | `lib/salesConfirms/importer.ts` `runSalesConfirmImport` | 그대로 부름. `lib/salesConfirms/types.ts` `SalesImportTrigger` 에 `'export'` 하나 더함(로그 글자에만 쓰임 — DB check 없음 확인함) |

---

## 3. 데이터 설계 — 응답 모양 (SQL 없음, 시트 쓰기 없음)

새 표·새 칸 **없음**. 보안 모델: 키 하나(헤더) + 내부재고·숫자만 + 이름 칸 없음. 로그인과 무관(로그인을 붙여도 이 창구는 키로 그대로).

### 3-1 맨 위 (성공 200)

```ts
type StockExportOk = {
  ok: true;
  schema: 'it-stock/1';
  readAt: string;        // 시트를 실제로 읽은 시각(ISO, UTC) — 재사용이면 그 전 시각
  servedAt: string;      // 이 응답을 만든 시각(ISO)
  reused: boolean;       // 60초 안 재사용(또는 진행 중이던 읽기를 같이 기다림)이면 true
  ageSec: number;        // servedAt − readAt (초)
  nextFreshAt: string;   // 이 시각 뒤에 부르면 새로 읽음(readAt + 60초) — 인스턴스가 다르면 더 빨리 새로 읽을 수도
  complete: boolean;     // failed 가 비었으면 true
  failed: { tab: string; status: number | null; quota: boolean }[]; // 못 읽은 탭(품목 이름) — message 없음
  summary: StockExportSummary;
  devices: StockExportDevice[];
  forecast: StockExportForecast;
  incoming: StockExportIncoming;   // (더함 2026-12-10) 들어올 예정 — 아래 3-5b. 새 칸만 더함 → schema 'it-stock/1' 그대로
};
```

### 3-2 기기 줄 `devices[]` — 내부재고만, 보내는 칸

| 칸 | 종류 | 뜻 · 출처 |
|---|---|---|
| `assetId` | string | 자산번호(예 `A0001`) |
| `category` | string | `노트북`·`데스크탑`·`모니터`·`빔프로젝트`·`기타주변기기` |
| `status` | string | `상품화완료`(바로 나갈 수 있음) · `상품화준비중`(오버홀 대기 등 손볼 것 남음) — 우리 값 그대로 |
| `bucket` | string | 세부 구분 = `bucketOf(category, whatOf(asset))` — PC 는 구분코드(없으면 모델명), 모니터는 화면크기, 빔은 모델명, 기타는 세부 품목. **`forecast.rows[].code` 와 같은 열쇠** |
| `gubunCode` | string | 시트 A칸 구분 원문(PC 만, 그 밖 `''`) — 예 `I5고사데` |
| `cpuType` | string | `I5`·`U5`·`M2`… (PC 만, 그 밖 `''`) |
| `specTier` | string | `사무용`·`설계용`·`저사양`·`확인필요`(PC 만, 그 밖 `''`) — Asset.spec |
| `specLabel` | string | 시트 B칸 사양 글자 그대로 — PC `I5/11/8/256/X/내장`, 모니터 `삼성 24인치`, 기타 `4TB * 2` 등 |
| `specParts` | object \| null | PC 이고 6조각일 때만 `{ cpu, gen, ram, ssd, hdd, gpu }`(글자 그대로 — RAM·SSD 는 GB 숫자, SSD 10 미만은 TB, HDD 는 TB 숫자(100 미만), 없음 `X`) |
| `brand` | string | 제조사 |
| `model` | string | 모델명 |
| `screen` | string | 화면크기(노트북·모니터·빔, 없으면 `''` — 시트의 `-` 도 `''`) |
| `subItem` | string | 기타주변기기 세부 품목(그 밖 `''`) |
| `isNew` | boolean | 새기기(비고 첫 토막 '새기기') |
| `malicious` | boolean | IT 재고 리스트의 `악성` 표시(문제 이력 — 고르기 전 IT 에 확인) |
| `reserved` | boolean | 예약됨(예약자 칸이 비어 있지 않음 = `reservedBy !== ''`) |
| `reservedBy` | string | 예약한 사람 이름(시트 예약자 칸을 trim, 50자까지, 없으면 `''`) — 사람이 적은 글 그대로(사용자 결정 §7 Q1) |

순서 = 품목(CATEGORIES 순) → 시트 줄 순서(listAllAssets 순서 그대로).

### 3-3 안 보내는 칸 (명시)

| 칸 | 왜 |
|---|---|
| `history`(비고) | 회수·출고 꼬리에 **업체명**(`yy.mm.dd 업체명 회수`)이 섞임 — 내부재고여도 있음. 필요한 뜻(새기기·악성)은 boolean 으로만 |
| `clientName`(업체명)·`endDate`(종료일) | 임대 거래처 정보(내부재고에선 보통 비지만 수식 칸이라 남을 수 있음) |
| `reservedAt`(예약일) | 요청 없음(예약자 이름 `reservedBy` 는 사용자 결정으로 보냄) |
| `serialNo`(시리얼) | 영업이 고를 때 안 씀, 기기 식별값 — 필요해지면 따로 요청받아 판단 |
| `location`(위치 원문)·선반 코드 | 준비중 기기 위치엔 사람 글이 들어갈 수 있음. 선반 코드는 창고 안 일이라 영업에 필요 없음(필요해지면 `상품화완료`의 선반 코드만 더하기 쉬움) |
| `vendor`(구입처)·`purchasePrice`(구매단가) | 매입가 |
| `manager`·`os`·`motherboard`·`gpu`·`ssd`·`hdd`·`power`·`caseName`·`cpu`·`ram`·`storage`·`overhaulDate`·`usageClass` | 오버홀 상세 펼침(긴 글·담당자 이름) — 영업은 `specLabel`·`specParts` 로 충분. OS 가 필요하면 나중에 요청받아 더함 |
| 임대중·수리중·판매·폐기·미정·기타 기기 | Q1 |

### 3-4 요약 `summary`

```ts
type StockExportSummary = {
  total: number; ready: number; preparing: number; reserved: number;  // 내부재고 전체(ready = 상품화완료, preparing = 상품화준비중)
  byCategory: { category: string; total: number; ready: number; preparing: number; reserved: number; unreadable: boolean }[]; // 5품목 늘 다 나옴(CATEGORIES 순), 못 읽은 탭은 unreadable true·숫자 0
  byBucket: { category: string; bucket: string; total: number; ready: number; preparing: number; reserved: number }[];        // 품목 순 → total 많은 순 → bucket 글자 순
};
```
- 데스크탑·노트북·모니터의 `byCategory[].total` = `forecast.categories[].stock` (같아야 함 — 검사 항목).

### 3-5 출고 예정 `forecast` — buildStockForecast 결과에서 이름 뺀 것

```ts
type Ref = { salesId: string; deliveryDate: string | null; type: string; count: number; how: 'assigned' | 'guess' | 'new' };
// salesId = 영업웹 확인서 id(영업 export 의 id 와 같음). 업체명·문서번호 없음 — 영업웹이 자기 DB 에서 찾음

type StockExportForecast =
  | {
      ok: true;
      today: string;            // 'YYYY-MM-DD'(한국)
      nextBusinessDay: string;  // 주말만 건너뜀(공휴일 모름)
      importedAt: string | null;   // 우리가 영업 확인서를 마지막으로 받아 온 시각(ISO)
      importAgeMin: number | null; // 그때부터 몇 분
      importStale: boolean;        // 10분 넘음(또는 한 번도 못 받음) — S9 면 응답 뒤 받기를 깨움
      warnings: ('direct_ship_unknown' | 'units_unknown' | 'added_lines_unknown')[]; // modesFailed·!unitsReady·!addedLinesKnown
      bands: { total: number; today: number; next: number; later: number };          // countConfirmBands — 숫자에 넣은 확인서 건수
      categories: { category: '데스크탑' | '노트북' | '모니터'; stock: number; sure: number; remaining: number; reserved: number; free: number; newPending: number; unknown: number; unreadable: boolean }[];
      rows: { category: string; code: string; stock: number; today: number; next: number; later: number; remaining: number; reserved: number; free: number; newPending: number; confirms: Ref[] }[];
      unsure: { category: string; label: string; candidates: string[] | null; count: number; remaining: number; reserved: number; free: number; confirms: Ref[] }[];
      newPending: { category: string; code: string | null; label: string; count: number; confirms: Ref[] }[];
      excluded: { label: string; count: number; unit: '건' | '대' }[]; // details·confirms 안 보냄(자산번호·업체명·위치 원문이 들어 있음)
    }
  | { ok: false; code: 'no_table' | 'read_failed' };   // 영업 확인서를 못 읽음 — 기기 줄·요약은 그대로 나감
```
- 순서·숫자·label 은 `buildStockForecast` 그대로(다시 정렬·계산 안 함). `selfCheck`·`selfCheckStats`·`confirms`(brief 목록)는 안 보냄(`bands` 로 대신).
- **옮겨 담기는 칸 이름을 적어서**(`{ salesId: r.id, deliveryDate: r.deliveryDate, … }`) — `...r` 펼치기 금지. 그래야 ForecastConfirmRef 에 칸이 늘어도 company 같은 게 저절로 안 나감.

### 3-5b 들어올 예정 `incoming` (더함 2026-12-10 — 설계 `2026-12-10-incoming-forecast.md` IN22, 사용자 Q3 "예")

철수·교체 확인서로 회수하는데 아직 IT재고로 안 들어온 기기(데스크탑·노트북·모니터)를 **구분별 숫자**로. IT 재고 리스트 상자의 "들어오면 n"과 같은 계산(`buildIncoming`·`mergeIncoming`). **업체명·문서번호·자산번호·S/N·위치·비고·details 는 안 보냄**(`build.ts` 가 칸 이름을 적어 옮김 — 펼치기 금지).

```ts
type IncomingRef = { salesId: string; deliveryDate: string | null; type: '철수' | '교체'; count: number; when: 'dated' | 'late' | 'nextTime' };
// dated = 철수·교체 날짜가 오늘 이후 · late = 날짜가 지났는데(2주 안) 아직 안 들어옴 · nextTime = 반출 보고에 '다음에 회수'로 남김

type StockExportIncoming =
  | {
      ok: true;
      warnings: ('reports_unknown' | 'report_columns_missing' | 'modes_unknown')[]; // 반출 보고 못 읽음(분실·고객 보관이 섞였을 수 있음) · 반출 보고 칸 없음 · 위탁·직송 못 읽음
      categories: { category: '데스크탑' | '노트북' | '모니터'; incoming: number; unknown: number; afterIncoming: number; unreadable: boolean }[]; // incoming = 구분 모름 포함, afterIncoming = free + incoming
      rows: { category: string; code: string; free: number; incoming: number; afterIncoming: number; incomingOnly: boolean; confirms: IncomingRef[] }[]; // 들어올 예정이 있는 구분만. code = forecast.rows[].code 와 같은 글자
      unknown: { category: string; count: number; confirms: IncomingRef[] }[]; // 구분 모름(자산번호·S/N 없음)
    }
  | { ok: false; code: 'no_table' | 'read_failed' | 'forecast_unavailable' }; // forecast_unavailable = 출고 예정을 못 읽어 들어올 예정도 안 셈(안전하게 숨김)
```
- 들어온 PC 는 오버홀대기(상품화준비중 = 내부재고)로 잡히지만 **바로 나갈 수 있는 상태는 아님** — 영업 화면 문구에 "들어올 예정(오버홀 뒤 가능)" 정도로.
- `serve.ts` 가 `loadIncomingData()` 를 Promise.all 에 하나 더 넣음(60초 재사용 그대로). 못 읽어도 기기·출고 예정은 그대로 나감.

### 3-6 실패 응답

```ts
type StockExportFail = {
  ok: false;
  schema: 'it-stock/1';
  code: 'unauthorized' | 'not_configured' | 'sheet_unavailable' | 'internal';
  message: string;        // 쉬운 말 한 줄(값 없음)
  retryAfterSec?: number; // sheet_unavailable 면 60
  failed?: { tab: string; status: number | null; quota: boolean }[]; // sheet_unavailable 일 때
};
```

| HTTP | code | 언제 | 담아 두나(60초) |
|---|---|---|---|
| 401 | unauthorized | 헤더 없음·틀림(구분 안 함) | 아니오(시트 안 읽음) |
| 503 | not_configured | `IT_STOCK_EXPORT_KEY` 없음·32자 미만 / 시트 설정 없음 / Supabase 모드 | 아니오 |
| 503 + `Retry-After: 60` | sheet_unavailable | 다섯 탭 전부 못 읽음(한도 등) | **예**(바로 다시 와도 시트 안 읽음) |
| 503 + `Retry-After: 60` | sheet_unavailable | (2026-12-10 더함) 읽기가 **15초 안에 안 끝남** — message "…오래 걸리고 있어요…", failed = 다섯 탭 `status:null, quota:false` | 503 자체는 아니오 — 읽기는 계속 돌아 끝나면 그 결과를 60초 재사용 |
| 500 | internal | 예상 못 한 예외 | 아니오 |
| 405 | — | GET 말고 다른 방식(Next 기본) | — |

헤더: 모든 응답 `Cache-Control: no-store`, `Content-Type: application/json; charset=utf-8`. `Access-Control-Allow-*` 는 **안 붙임**(브라우저 fetch 는 `x-export-key` 때문에 사전 요청(OPTIONS)이 나가고, 허용 헤더가 없어 막힘 — 그게 의도).

### 3-7 60초 재사용 (`lib/stockExport/serve.ts`, server-only)

```
let last: { at: number; result: Built } | null = null;   // Built = 200 응답 본문 재료 또는 sheet_unavailable
let inflight: Promise<Built> | null = null;

getStockExport():
  if (last && now - last.at < 60_000) → { ...last, reused: true }
  if (inflight) → await inflight, reused: true     // 동시에 온 요청은 같은 읽기를 기다림
  inflight = build()                                // Promise.all([listAllAssets(), loadStockForecastData()]) → buildStockExport(순수)
             .then(r => last = { at: 읽기 끝난 시각, result: r })
             .finally(() => inflight = null)        // 예외면 last 안 바꿈(다음 요청이 다시 시도)
```
- **Vercel 인스턴스가 여러 개면 각자 따로 담음** → 드물게 1분에 몇 번 읽을 수 있음(그래도 분당 60회 한도에 비하면 작음). 인스턴스가 새로 뜨면 비어 있음.
- 이 파일은 **이 라우트만 import**(IT 화면·서버 액션·홈이 import 하면 안 됨 — CLAUDE.md "속도" 시트 결과 캐시 안 함 결정의 예외는 이 창구 하나). 파일 머리 주석에 적고 qa 가 grep.
- `listAllAssets` 를 감싸거나 고치지 않음(감싸면 IT 화면도 따라 바뀔 위험).

---

## 4. 흐름 (영업웹 화면 기준 — 화면 자체는 영업웹 자유)

1. 영업 사원이 영업웹의 "IT 재고" 화면을 엶 → 영업웹 **서버**가 우리 창구를 부름(키는 영업웹 서버 환경값).
2. 우리: 키 확인 → 60초 안이면 담아 둔 것 / 아니면 시트 5탭 1회 + 영업 확인서 읽기(동시) → 내부재고만 골라 담고 출고 예정 계산 → 응답.
3. (S9) 확인서 사본이 10분 넘었으면 응답 뒤 받기를 깨움.
4. 영업웹 화면: `readAt`("IT재고 n분 전 읽음"), `failed`(일부 품목 못 읽음 띠), `forecast.importAgeMin`("확인서 반영 n분 전") 표시 + 기기 목록·구분별 대수·출고 예정 빼고 남는 수.
5. 영업 사원이 🔄 → 다시 부름(60초 안이면 같은 응답 — 화면은 `nextFreshAt` 로 "잠시 뒤 새로 읽혀요").
6. 401·503·500 이면 영업웹이 쉬운 말로(§9 지침).

PC·핸드폰 구분은 영업웹 화면 몫(우리 쪽 화면 없음).

---

## 5. 작업 분해

ui-designer·db-schema·sql-review **없음**(화면·SQL 없음). integration-rules **없음**(시트·네이버·카톡에 **쓰는** 코드 0 — 시트 읽기만, 받기는 기존 코드 그대로 부름).

### developer (1명, sonnet) — 파일

| 파일 | 할 일 |
|---|---|
| `lib/stockExport/types.ts` (새) | §3 응답 타입 + `STOCK_EXPORT_SCHEMA = 'it-stock/1'`. 실행 코드 없음 |
| `lib/stockExport/build.ts` (새, **순수** — server-only 아님, import 는 순수 파일만) | `buildStockExport({ assets, failed, forecast: ForecastLoadResult, readAt, now })` → 200 본문 또는 `sheet_unavailable`(다섯 탭 전부 실패). 기기 = 내부재고만 **칸 이름 적어 골라 담기**, summary, forecast = `buildStockForecast` + `countConfirmBands` 결과를 §3-5 로 옮겨 담기(펼치기 금지), failed = `{tab, status, quota: isQuotaFailure}` |
| `lib/stockExport/serve.ts` (새, server-only) | 설정 확인(`isInventorySheetConfigured`·`DATA_SOURCE`·키 32자), `keyMatches(header)`(sha256 + timingSafeEqual, trim), 60초 재사용 + inflight(§3-7), 읽기 = `Promise.all([listAllAssets(), loadStockForecastData()])`. 머리 주석: "이 창구 전용 — 다른 곳 import 금지" |
| `app/api/export/it-stock/route.ts` (새) | `GET` 만, `dynamic = 'force-dynamic'`, `maxDuration = 60`(S9 받기 15초 여유). 순서 = 설정(503) → 키(401) → getStockExport → 200/503/500, 헤더(no-store·Retry-After), 로그(S8). S9: `forecast.ok && importStale && process.env.SALES_EXPORT_KEY` 이고 **이번 응답이 새로 읽은 것(reused false)일 때만** `after(() => runSalesConfirmImport({ trigger: 'export' }))`(실패는 code 만 경고 — 홈 코드와 같은 모양) |
| `lib/stockForecast/forecast.ts` | `countConfirmBands(confirms: {deliveryDate}[], today, nextBusinessDay)` 순수 export — 상자 `band` 와 **같은 식**(`≤ today` → today, `≤ next` → next, 나머지(날짜 없음 포함) → later). 기존 함수 안 고침 |
| `components/StockForecastBox.tsx` | `band` useMemo 가 `countConfirmBands` 를 부르게(보이는 글자·숫자 그대로) |
| `lib/salesConfirms/types.ts` | `SalesImportTrigger` 에 `'export'` 더함(S9). `/api/sales-confirms/import` 의 TRIGGERS 목록엔 **안 넣음**(밖에서 HTTP 로 못 고르게) |
| `lib/releases.ts` | 맨 위: "영업웹에서도 IT 내부재고·출고 예정 빼고 남는 재고를 볼 수 있게 창구를 열었어요(읽기만, 최대 1분 늦을 수 있음, 거래처·비고·시리얼은 안 나감)" |
| `lib/manual/docs/inventory.ts` | "출고 예정 빼고 남는 재고" 절에 한 줄 "영업웹에서도 같은 숫자를 봐요(최대 1분 늦음 — 영업이 다른 숫자를 말하면 양쪽 시각을 비교)" + `updated` |
| `CLAUDE.md` | 새 절 "영업웹 IT 재고 창구 (/api/export/it-stock)" — S1~S11 요약, 안 보내는 칸, "serve.ts 는 이 라우트만", "forecast 결과를 옮길 때 펼치기 금지", "응답 칸을 빼거나 뜻을 바꾸면 schema 2 + 영업에 먼저", 키 바꾸는 법(§6-3) |

**검사(개발 중, 저장소 밖 스크래치)** — 예전처럼 tsc 로 옮겨 적어 Node 로:
1. **(2026-12-21 고침 — 예약 업체명이 창구로 나가게 되어 두 갈래로 나눔. 설계 `2026-12-21-reserve-fields-to-sales.md` SR9)**
   가짜 자산(내부재고·임대중·수리중 섞어, 비고 `25.12.01 OO상사 회수`, 시리얼 `SN-TEST-1`, 예약자 `홍길동`, **임대 업체명 `OO임대`**, 구매단가 `123456`)
   + 가짜 ForecastData(company `OO상사`, docNo `DOC-1`) + **가짜 예약 표식(byName `홍길동`, client `OO예약처`, due `2026-12-24`)** 로 `buildStockExport` → `JSON.stringify` 에서
   - ⓐ **여전히 하나도 없어야**: `OO임대`(임대 거래처 — 시트 K칸)·`OO상사`(확인서 업체명)·`SN-TEST-1`·`123456`·`DOC-1`,
     키 이름 `history`·`serialNo`·`clientName`·`location`·`reservedAt`(값은 `reservedAt` 칸에만 — 키는 있음)·`purchasePrice`·`company`·`docNo`·`details` 중 **`clientName`·`history`·`serialNo`·`location`·`purchasePrice`·`company`·`docNo`·`details` 없음**.
   - ⓑ **이제 나오는 것(맞음)**: `홍길동` 은 `reservedBy` 칸에만, **`OO예약처` 는 `reservedClient` 칸에만**, `2026-12-24` 는 `reservedDue` 칸에만. 그 밖 어느 칸에도 없어야 함.
   - ⓒ 표식 이름을 `다른사람` 으로 바꾸면 **`OO예약처`·`2026-12-24` 가 사라져야** 함(거짓말 방지 — `rules.reserveDueFromMarks`).
2. 기기 수 = 내부재고 수, `byCategory[].total`(3품목) = `forecast.categories[].stock`.
3. `forecast.categories`·`rows`(confirms 뺀 숫자)·`unsure`·`excluded`(label·count·unit) = 같은 입력의 `buildStockForecast` 결과와 값이 같음.
4. `countConfirmBands` = 예전 상자 식과 같은 결과(날짜 없음·오늘·다음 영업일·그 뒤 사례).
5. 다섯 탭 전부 failed → `sheet_unavailable`, 한 탭만 → 200 + `complete:false` + 그 품목 `unreadable`.
6. 키 비교: 같은 값 true, 한 글자 다름·길이 다름·빈 값·앞뒤 공백(trim 후 같음) 사례.

### qa-checker (sonnet)
- `npx tsc --noEmit`, `npm run build`(prebuild 포함) 통과.
- 범위: 바뀐 파일이 §5 목록뿐인지. `listAllAssets`·`load.ts`·`buildStockForecast` 본문·`importer.ts` **안 바뀜**.
- `grep -r "stockExport/serve"` → `app/api/export/it-stock/route.ts` 하나뿐.
- build.ts: 자산·forecast 객체 펼치기(`...a`, `...r`, `...row`) 없음, 화이트리스트만.
- 비밀: 코드·문서·주석에 키 값·실제 거래처·사람 이름·시트 ID 없음. 로그에 헤더 값·응답 본문 없음.
- 응답 헤더 no-store 가 모든 갈래(401·503·500 포함)에 있음.
- 상자 회귀: `band` 숫자·글자 그대로(같은 입력으로 예전 식과 비교).
- 핸드폰 화면: 해당 없음(화면 변화 없음).

### deploy-check (haiku) — 배포 전후
- 전: 위 qa 결과 + 커밋에 `.env*`·키 값 없음.
- 후(키 넣기 **전**): `curl -s -o /dev/null -w "%{http_code}"` 로 키 없이 → **503**(not_configured — 키 설정 전이라).
- 후(키 넣고 재배포 **뒤**): 키 없이 → **401**, 무작위 틀린 키 → **401**(이 키는 검사 스크립트가 그 자리에서 만든 일회용), `-I` 로 `cache-control: no-store`, `OPTIONS` 응답에 `access-control-allow-origin` **없음**.
- **맞는 키로 부르는 건 우리 쪽에서 안 함**(키를 우리가 모름·채팅에 안 띄움) → 영업웹 첫 호출 보고(§9 "우리에게 알려 줄 것")로 확인.

---

## 6. 사용자가 할 일 (순서)

### 6-1 처음 켜기
1. **이 설계안 확인** + §7 Q1 답(추천안이면 "그냥 해").
2. 팀장이 개발·검사·배포 — 이때 창구는 **503(키 없음)** 이라 아무것도 안 나감.
3. **키 만들기**: 팀장이 사용자 PC 바탕화면에 `it-stock-key.txt` 를 만들어 줌(무작위 43자, **화면·채팅에 값을 띄우지 않음**). (직접 만들려면 비밀번호 관리 프로그램의 "무작위 비밀번호 40자 이상"도 됨)
4. **우리 Vercel**: firstoa-it 프로젝트 → Settings → Environment Variables → 이름 `IT_STOCK_EXPORT_KEY`, 값 = 파일 내용 붙여 넣기, **Production 만**, Sensitive 켬 → Save.
5. 팀장에게 "넣었어" → 팀장이 **다시 배포**(환경값은 새 배포부터 먹음) → deploy-check 가 401 확인.
6. **영업웹 담당에게 전달**: ① 키 파일(카톡 **단체방 말고** 1:1 또는 직접) ② 이 문서 §9 지침 글.
7. 영업웹 담당이 영업웹 Vercel 에 키를 넣고 화면을 만들어 배포 → 첫 호출 결과(칸 이름·건수만)를 알려 줌 → 팀장이 확인.
8. 바탕화면 키 파일 **지우기**. IT 재고 리스트 "📦 출고 예정" 상자와 영업웹 화면 숫자를 같은 때에 한 번 비교(1분 안 차이는 정상).

### 6-2 끄기
- 우리 Vercel 에서 `IT_STOCK_EXPORT_KEY` 를 지우고 재배포 → 창구는 503. 코드는 그대로 둬도 됨.

### 6-3 키 바꾸기(샜다고 의심될 때 등)
- 새 키 파일 → 우리 Vercel 값 바꾸고 재배포 → 영업웹 값도 바꾸고 재배포. 그 사이 몇 분은 영업웹 화면이 "연결 키가 맞지 않아요"(401) — 정상.

---

## 7. 위험 · 열린 질문

### 열린 질문 (사용자에게 — 하나)

**Q1. 영업웹에 "예약됨"만 보여 줄까요, 예약한 사람 이름까지 보여 줄까요?**
- 처음 추천은 "예약됨"만이었으나 **사용자 결정(2026-12-09 "예약자이름도 있어야해")으로 이름도 보냄**(`reservedBy`). 예약자 칸은 사람이 적는 글이라 거래처 이름이 섞일 수 있음을 알고 보냄. 예약일은 안 보냄.
- 이름까지 보내도 되면 나중에 칸 하나만 더하면 됨(영업웹 화면은 안 깨짐).

### 팀장 확인 지점 (사용자에게 안 물음)
- **S9 B안**(응답 뒤 영업 확인서 받기 깨우기) — 처음 지시의 "라우트에서는 import 를 부르지 않고"와 다름. 이유는 S9 판단 절. A안으로 가면 route.ts 의 after() 블록만 뺌.

### 위험
| # | 위험 | 대응 |
|---|---|---|
| R1 | 키가 새면 누구나 내부재고 목록·출고 예정 숫자를 봄 | 거래처·비고·시리얼·매입가·사람 이름은 애초에 안 나감. §6-3 으로 바꾸기. 키 32자 미만이면 창구가 안 켜짐 |
| R2 | 시트 읽기 한도(분당 60회, 앱 전체 공유) | 60초 재사용 + 동시 요청 한 번 읽기. 인스턴스 여러 개면 드물게 분당 몇 회 — 감당 가능. 다섯 탭 전부 실패도 60초 담아 둠 |
| R3 | 영업웹 숫자와 IT 상자 숫자가 잠깐 다름 | 시각 차이(창구 60초 + IT 상자 3분 기억 + 확인서 받기 시각). 둘 다 같은 함수라 같은 때 같은 입력이면 같음. 영업웹이 `readAt`·`importAgeMin` 을 보여 주게 함 |
| R4 | 출고 예정 결과 타입에 칸이 늘면 이름이 밖으로 샐 수 있음 | build.ts 가 칸 이름을 적어 옮김(펼치기 금지) — CLAUDE.md 에 적고 qa 가 봄 |
| R5 | 상태 기준(선반 정규식)이 바뀌면 창구 숫자도 바뀜 | 의도대로(한 곳 기준). 영업웹은 다시 계산하지 않으니 저절로 맞음 |
| R6 | 기기 줄 수가 많아 응답이 큼 | 내부재고만 + 칸 16개 → 수백 줄·수백 KB 이하 예상(Vercel 이 압축). 넘치면 요약만 주는 `?devices=0` 을 나중에 |
| R7 | Supabase 전송량 | 확인서 읽기도 60초 재사용 안 — 영업웹이 화면 열 때·🔄 만 부르면 미미. 지침에 자동 새로 고침 금지 |
| R8 | 영업웹이 키를 브라우저로 보내거나(NEXT_PUBLIC_), 응답을 로그인 없는 화면에 그대로 노출 | 지침 글에 금지로 적음. CORS 가 없어 브라우저 직접 호출은 어차피 막힘 |
| R9 | S9 받기가 영업웹 export 장애와 맞물림 | 응답 뒤라 영업웹은 안 기다림. 실패는 서버 로그 code 만, 받기 쪽 기존 겹침 막기 그대로 |
| R10 | `model`·`specLabel`(특히 기타주변기기)은 사람이 적는 글 | 사양·모델 칸에 거래처를 적는 관례는 없음(받아들임). 이상하면 칸을 빼고 schema 2 |
| R11 | Supabase 모드(예비)로 바꾸면 창구가 503 | S10. 그때 같이 맞출 것(CLAUDE.md 에 적음) |
| R12 | 로그인을 붙일 때 | 이 창구는 키로만 — 로그인 미들웨어가 생기면 `/api/export/*` 를 **예외로** 둬야 영업웹이 안 끊김(CLAUDE.md 에 적음) |

---

## 8. 하지 않을 것 (범위 밖)

- 영업웹 화면·코드(영업웹 담당 몫 — 지침만 줌).
- 쓰기 창구(예약·출고 요청·자산번호 배정). 읽기만.
- IT 화면 쪽 시트 결과 캐시(그대로 매번 읽음 — 이 60초는 창구 전용).
- 임대중·수리중 등 다른 상태, 비고·업체명·시리얼·위치·예약일·매입가.
- 밀어 보내기(웹훅·카톡 알림)·자동 새로 고침·여러 키 교대 장치.
- 영업 확인서 가져오기 코드 변경(trigger 이름 하나 더함 빼고).
- 재고 현황판 가용재고(수리중 포함) 숫자 — 창구는 IT 재고 리스트 기준(내부재고).
- 출고 예정의 빔·기타주변기기(지금 상자도 안 셈).
- 로그인.

---

## 9. 영업웹 Claude 에게 붙여 넣을 지침 글

아래 "여기부터"~"여기까지"를 그대로 영업웹 담당(또는 영업웹 Claude)에게 붙여 넣으세요. 키 값은 이 글에 없어요 — 따로 전달합니다.

----- 여기부터 -----

# IT 웹앱 "IT 재고 읽기 창구" 연결 지침 (영업웹용, 2026-12-09, schema `it-stock/1`)

IT 웹앱(firstoa-it)이 영업웹에 **IT 내부재고**와 **출고 예정 빼고 남는 재고** 숫자를 읽기 전용으로 열어 줍니다. 지금 영업웹이 IT 웹앱에 영업 확인서를 내보내는 창구(`/api/export/it-confirms` + `x-export-key`)와 **방향만 반대인 같은 방식**입니다. 화면은 영업웹이 자유롭게 만드세요. 아래 "꼭 지킬 것"만 지켜 주세요.

## 1. 부르는 법
- 주소: `GET https://firstoa-it.vercel.app/api/export/it-stock` (쿼리 없음)
- 헤더: `x-export-key: <키>` , `accept: application/json`
- 키: IT 쪽에서 따로 받은 값. 영업웹 **서버 환경값**으로 넣으세요(이름 예: `IT_STOCK_EXPORT_KEY`, 주소도 바꿀 수 있게 `IT_STOCK_EXPORT_URL` 선택). **기존 `IT_EXPORT_KEY`(확인서 내보내기 키)와 다른 값**입니다 — 섞지 마세요.
- fetch 옵션: `cache: 'no-store'`, 시간 제한 20초(`AbortSignal.timeout(20_000)`).

## 2. 꼭 지킬 것
1. **서버에서만 부르기** — Route Handler·Server Action·서버 컴포넌트에서. 키를 `NEXT_PUBLIC_` 로 두거나 브라우저 코드에 넣지 마세요. (브라우저에서 직접 부르면 CORS 로 막힙니다 — 그게 의도입니다.)
2. **영업웹 로그인한 사람만** 그 화면·그 서버 경로를 볼 수 있게. 응답을 로그인 없는 페이지·공개 API 로 그대로 내보내지 마세요.
3. **부르는 때 = 화면을 열 때 + 사람이 🔄 를 누를 때만.** 자동 새로 고침(setInterval·폴링)은 하지 마세요. 꼭 필요하면 **최소 5분 간격 + 화면이 보일 때만**. IT 서버는 60초 안에 다시 오면 같은 결과를 돌려줍니다(시트 읽기 한도 보호).
4. **숫자를 다시 계산하지 마세요.** `status`·`bucket`·`remaining`·`sure` 등은 IT 값 그대로 보여 주세요. 영업웹이 자체 규칙으로 상태를 정하거나 남는 수를 다시 빼면 IT 화면과 숫자가 달라집니다. (목록을 거르고·정렬하고·묶어 보여 주는 건 자유)
5. **오래 저장하지 마세요.** DB 에 쌓아 두면 지난 숫자가 지금 숫자처럼 보입니다. 화면에 그때그때 보여 주고, 서버 메모리에 잠깐(60초 이하) 두는 것까지만.
6. **로그에 응답 본문·키를 남기지 마세요.** 남길 것은 HTTP 상태·`reused`·기기 수·`failed` 품목 이름 정도.
7. `schema` 가 `it-stock/1` 이 아니면 화면에 "IT 재고 창구 모양이 바뀌었어요 — IT 팀에 알려 주세요"를 띄우고 숫자는 그리지 마세요. 모르는 칸이 **더 생기는 건** 무시하면 됩니다(같은 1 판에서 칸이 늘 수 있음).

## 3. 응답 (200)
```json
{
  "ok": true,
  "schema": "it-stock/1",
  "readAt": "2026-12-09T01:00:00.000Z",
  "servedAt": "2026-12-09T01:00:20.000Z",
  "reused": true,
  "ageSec": 20,
  "nextFreshAt": "2026-12-09T01:01:00.000Z",
  "complete": true,
  "failed": [],
  "summary": {
    "total": 0, "ready": 0, "preparing": 0, "reserved": 0,
    "byCategory": [{ "category": "데스크탑", "total": 0, "ready": 0, "preparing": 0, "reserved": 0, "unreadable": false }],
    "byBucket": [{ "category": "데스크탑", "bucket": "I5고사데", "total": 0, "ready": 0, "preparing": 0, "reserved": 0 }]
  },
  "devices": [{
    "assetId": "A0001", "category": "데스크탑", "status": "상품화완료", "bucket": "I5고사데",
    "gubunCode": "I5고사데", "cpuType": "I5", "specTier": "사무용",
    "specLabel": "I5/11/8/256/X/내장",
    "specParts": { "cpu": "I5", "gen": "11", "ram": "8", "ssd": "256", "hdd": "X", "gpu": "내장" },
    "brand": "조립PC", "model": "예시모델", "screen": "", "subItem": "",
    "isNew": false, "malicious": false, "reserved": false, "reservedBy": ""
  }],
  "forecast": {
    "ok": true,
    "today": "2026-12-09", "nextBusinessDay": "2026-12-10",
    "importedAt": "2026-12-09T00:55:00.000Z", "importAgeMin": 5, "importStale": false,
    "warnings": [],
    "bands": { "total": 0, "today": 0, "next": 0, "later": 0 },
    "categories": [{ "category": "데스크탑", "stock": 0, "sure": 0, "remaining": 0, "reserved": 0, "free": 0, "newPending": 0, "unknown": 0, "unreadable": false }],
    "rows": [{ "category": "데스크탑", "code": "I5고사데", "stock": 0, "today": 0, "next": 0, "later": 0, "remaining": 0, "reserved": 0, "free": 0, "newPending": 0,
               "confirms": [{ "salesId": "abc123def456ghij", "deliveryDate": "2026-12-10", "type": "납품", "count": 1, "how": "guess" }] }],
    "unsure": [], "newPending": [], "excluded": [{ "label": "납품일 없음", "count": 1, "unit": "건" }]
  },
  "incoming": {
    "ok": true, "warnings": [],
    "categories": [{ "category": "데스크탑", "incoming": 0, "unknown": 0, "afterIncoming": 0, "unreadable": false }],
    "rows": [{ "category": "데스크탑", "code": "I5고사데", "free": 0, "incoming": 1, "afterIncoming": 1, "incomingOnly": false,
               "confirms": [{ "salesId": "abc123def456ghij", "deliveryDate": "2026-12-11", "type": "철수", "count": 1, "when": "dated" }] }],
    "unknown": []
  }
}
```
(숫자·값은 모양 예시입니다.)

### 칸 뜻
- **시각**: 전부 ISO(UTC) — 화면엔 한국 시각으로. `readAt` = IT 가 구글시트를 실제로 읽은 때. `reused: true` 면 60초 안 다시 부른 것(같은 결과). `nextFreshAt` 뒤에 부르면 새로 읽습니다.
- **`failed`**: 못 읽은 IT재고 탭(품목 이름 `노트북` 등). 비어 있지 않으면 "IT재고의 ○○ 탭을 못 읽어 대수가 모자랄 수 있어요 — 1분쯤 뒤 🔄" 띠를 보여 주세요. `quota: true` = 구글시트 읽기 한도(1분 뒤 풀림). 그 품목은 `summary.byCategory[].unreadable`·`forecast.categories[].unreadable` 이 true 이고 숫자는 0 입니다 — **0 을 "재고 없음"으로 보이지 마세요.**
- **`devices`**: IT **내부재고만**(상품화완료 + 상품화준비중). 임대중·수리중·판매·폐기 기기는 없습니다.
  - `status`: `상품화완료` = 손볼 것 없이 나갈 수 있음 / `상품화준비중` = 오버홀 대기 등 준비가 남음(시간이 걸림).
  - `bucket`: 세부 구분 — 데스크탑·노트북은 구분코드(예 `I5고사데` = I5 · 고급 · 사무용 · 데스크탑, `I7고설노` = I7 · 고급 · 설계용 · 노트북; 구분이 비면 모델명), 모니터는 화면크기(예 `24인치`), 빔은 모델명, 기타주변기기는 세부 품목. **출고 예정 `rows[].code` 와 같은 글자**라 둘을 이어 붙일 수 있어요.
  - `specLabel`: IT 사양 글자 그대로. 데스크탑·노트북은 `CPU/세대/RAM/SSD/HDD/그래픽`. `specParts` 는 그걸 여섯 조각으로 나눈 것(6조각일 때만, 아니면 null) — RAM·SSD 는 GB 숫자(SSD 가 10 미만이면 TB), HDD 는 TB 숫자, 없음은 `X`.
  - `isNew` 새기기 · `malicious` IT 재고 리스트의 "악성" 표시(문제 이력 — 고르기 전에 IT 에 확인) · `reserved` 누가 예약해 둠 · `reservedBy` 예약한 사람 이름(사람이 적은 글 그대로).
- **`summary`**: 내부재고 대수(품목별·세부 구분별). `ready` = 상품화완료, `preparing` = 상품화준비중.
  ※ IT 의 "재고 현황판" 가용재고는 **수리중까지** 셉니다 — 이 숫자(내부재고)와 다른 게 정상입니다. 이 창구 숫자는 IT 웹앱 **IT 재고 리스트**의 `내부재고`·`📦 출고 예정` 상자와 같은 기준입니다.
- **`forecast`** (데스크탑·노트북·모니터만): IT 재고 리스트 "출고 예정 빼고 남는 재고" 상자와 **같은 계산 결과**.
  - 대상 확인서: 납품·교체, 영업에서 안 지움, 직송 아님, 출고·취소·보류 아님, 출고 준비 완료 보고 전, 납품일 오늘 이후.
  - `categories[]`: `stock` 내부재고 · `sure` 출고 예정(배정 + 짐작 확실 + 구분 못 함) · `remaining` 남음(**음수 = 모자람**) · `newPending` 새기기 요청인데 아직 자산번호 없음(창고/구매 미정 — `remaining` 에 안 들어감, "새기기까지 창고에서 나가면 `remaining − newPending`") · `unknown` 구분 못 한 대수 · **(2026-12-10 더함)** `reserved` 예약 걸린 내부재고 대수(이미 확인서에 배정돼 `sure` 에 셌으면 제외) · `free` = `remaining − reserved`(예약까지 뺀 남음 — IT 화면 '남음'. `remaining` 뜻은 그대로).
  - `rows[]`: 세부 구분마다 `stock` · `today`(오늘 납품) · `next`(다음 영업일까지) · `later`(그 뒤) · `remaining` · `reserved` · `free` · `newPending`(`unsure[]` 도 `reserved`·`free` 가 더해짐 — 후보 구분의 예약 합). 예약자 이름은 forecast 쪽엔 없음(기기 줄 `reservedBy`). 순서는 IT 가 정한 그대로(예정 있는 줄 → 남음 적은 순).
  - `confirms[]`: 그 숫자에 들어간 **영업웹 확인서 id**(`salesId` = 영업웹 export 의 id) · 납품일 · 종류 · 대수 · `how`(`assigned` IT 가 자산번호 배정 / `guess` 영업 글로 짐작 / `new` 새기기 요청). 업체명은 안 보냅니다 — 영업웹이 자기 확인서에서 찾아 보여 주세요.
  - `unsure[]`: 구분을 하나로 못 정한 묶음(`label` 예 "I5고사데·I5일사데 중(세대를 몰라서)") — 품목 `sure` 에는 들어 있음. 영업 확인서에 CPU 세대·그래픽을 적어 주면 줄어듭니다.
  - `excluded[]`: 숫자에 안 넣은 것 안내(`label` 그대로 + `count` + `unit`).
  - `bands`: 숫자에 넣은 확인서 건수 — 오늘 / 다음 영업일까지 / 그 뒤.
  - `importedAt`·`importAgeMin`·`importStale`: IT 가 영업 확인서를 마지막으로 받아 온 때. **방금 저장한 확인서는 아직 안 들어 있을 수 있어요** — 화면에 "확인서 반영: n분 전"을 보여 주세요. `importStale: true`(10분 넘음)면 IT 가 응답 뒤에 새로 받아 오니 **1분 뒤 🔄** 하면 반영됩니다.
  - `warnings`: `direct_ship_unknown`(직송 여부를 못 읽어 직송도 섞였을 수 있음) · `units_unknown`(IT 배정 기기를 못 읽어 짐작으로 셈) · `added_lines_unknown` — 있으면 작은 주황 글로.
  - `forecast.ok: false`(`no_table`·`read_failed`)면 출고 예정만 못 읽은 것 — 기기 목록·요약은 그대로 보여 주고 "출고 예정을 지금 못 읽었어요"만.
- **`incoming`** (2026-12-10 더함 — 모르면 무시해도 되는 새 칸): 철수·교체로 **회수하는데 아직 IT재고로 안 들어온** 기기를 구분별 숫자로. 들어오면 남는 수 = `afterIncoming`(= `free` + `incoming`).
  - `when`: `dated` 날짜가 오늘 이후 · `late` 날짜가 지났는데(2주 안) 아직 안 들어옴 · `nextTime` 반출 보고에 "다음에 회수"로 남김. 날짜는 밀릴 수 있어요 — "확정"이 아니라 "예정".
  - 들어온 PC 는 오버홀대기(`상품화준비중`)로 잡혀 **바로 나갈 수 있는 상태는 아닙니다**(오버홀 뒤).
  - `rows[].code` 는 `forecast.rows[].code`·`devices[].bucket` 과 같은 글자 — `incomingOnly: true` 는 지금 내부재고·출고 예정이 없고 들어올 것만 있는 구분. `unknown[]` = 구분을 모르는 것(자산번호·S/N 없음).
  - `incoming.ok: false`(`no_table`·`read_failed`·`forecast_unavailable`)면 들어올 예정만 못 읽은 것 — 나머지는 그대로. `warnings` 가 있으면 작은 주황 글로.
  - 업체명·자산번호는 안 보냅니다 — `salesId` 로 영업웹이 자기 확인서에서 찾아 보여 주세요.

## 4. 실패 응답
| HTTP | `code` | 영업웹 화면 |
|---|---|---|
| 401 | `unauthorized` | "IT 재고 연결 키가 맞지 않아요 — 관리자에게 알려 주세요"(키를 바꾸는 몇 분 동안도 이렇게 나옴) |
| 503 | `not_configured` | "IT 재고 창구가 아직 꺼져 있어요" |
| 503 + `Retry-After: 60` | `sheet_unavailable` | "IT재고 시트를 지금 못 읽어요(읽기 한도) — 1분 뒤 🔄". 자동으로 다시 부르지 마세요 |
| 500 | `internal` | "IT 재고를 못 읽었어요 — 잠시 뒤 🔄" |
| 시간 초과·연결 끊김 | — | 위 500 과 같게 |

실패 본문: `{ "ok": false, "schema": "it-stock/1", "code": "…", "message": "…" }` — `message` 는 IT 쪽 쉬운 말(보여 줘도 됨).

## 5. 처음 연결하고 IT 쪽에 알려 줄 것 (값 말고 모양만)
- 영업웹 환경값 **이름**(값 X)과 배포한 시각.
- 첫 호출: HTTP 상태, `schema`, `reused`, `complete`, `failed` 의 품목 이름, `devices` 개수, `forecast.ok`.
- 칸 이름 목록: 맨 위·`devices[0]`·`summary`·`forecast` 의 `Object.keys` (값은 출력하지 마세요).
- 영업웹이 이 창구를 부르는 화면·버튼 이름.
- 더 필요한 칸이 있으면(예: 선반 위치, OS) **요청으로** 보내 주세요 — 지금 없는 칸을 다른 칸에서 짐작해 만들지 마세요. IT 쪽이 판단해 칸을 더하면 같은 `it-stock/1` 에 늘어납니다.
- 숫자가 IT 화면과 다르다는 신고가 오면 그때의 `readAt`·`servedAt`·`importedAt` 과 어느 칸이 달랐는지.

----- 여기까지 -----
