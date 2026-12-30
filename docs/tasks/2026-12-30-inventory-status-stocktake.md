# 재고 현황판 — 실재고 조사 기준 · 구분코드 대시보드 (2026-12-30)

> 사용자 요청(2026-12-30, 글자 그대로): "재고현황판 실재고 체크한 기준으로 보일수있게 해주고 대시보드 형식이 큰 틀이 아니라 구분코드로된 대시보드가 나와야하는거야"
>
> **2026-12-30 사용자 답: "추천대로 해줘" — Q1 30일 · Q2 상품화완료+준비중+창고 수리중(업체 수리 따로) · Q3 못 찾음은 실재고에서 뺌.**
>
> 크기: **중간** — 파일 10개 안팎(새 파일 4), 반나절~하루. SQL 0 · 구글시트 읽기 추가 0 · 바깥 쓰기 0 · 폴링 0.
> 사용자 답을 받으면 §0 표의 「답」 칸을 채우고 그 칸이 본문보다 우선.

---

## §0 결정 표 (본문보다 우선)

| # | 정할 것 | 추천(이 설계의 기본값) | 답 |
|---|---|---|---|
| D1 | "실재고 체크한 기준" 의 뜻 | 구분코드마다 **큰 숫자 = 실재고 조사로 실물을 본 대수**(지금도 재고이고, 조사 뒤 나가지 않은 기기). 옆에 작게 `전산 n · 미확인 m` | |
| D2 | 며칠 안의 조사를 '확인'으로 셀까 (**Q1**) | **30일** — 그보다 오래된 조사는 '미확인(오래됨)' | **추천대로**(사용자 12-30) |
| D3 | 큰 숫자에 넣는 재고 (**Q2**) | 지금 '가용재고'와 **같은 셋** = 상품화완료 + 상품화준비중 + 수리중. **업체에 보낸 수리**(위치 `수리발주(…)` · 임대 기기의 수리 보냄)는 조사할 수 없어 따로 `🔧 업체 수리 n` | **추천대로**(사용자 12-30) |
| D4 | 마지막 조사에서 못 찾은 기기 (**Q3**) | **실재고에서 뺌**(그 전에 봤어도) — 빨간 `못 찾음 n` 으로 따로. 기준 = 장비마다 **가장 최근 조사 결과 하나** | **추천대로**(사용자 12-30) |
| D5 | 임대중·폐기·기타·미정·판매 | 대시보드(타일)에서 **뺌**. 아래 접힌 「상태별 상세 표」에는 지금처럼 남김 | **추천대로**(사용자 12-30) |
| D6 | '목록외발견'(다른 자리에서 찾음) | **본 것으로 셈**(실물이 있음). 목록에 `위치 다름` 표시 | 팀장 결정 |
| D7 | 조사 중(진행중) 세션에서 아직 안 찍은 기기 | 미확인(`조사 중`) — 찍으면 바로 확인 | 팀장 결정 |
| D8 | 조사 뒤 나갔다 돌아온 기기 | 미확인(`조사 뒤 나갔다 들어옴`) — **`outboundClear.showStocktakeCheck` 를 그대로 부름**(사본 금지) | 팀장 결정 |
| D9 | 타일 모양·차례 | 품목마다 구분코드 타일, **실재고 많은 순**, `구분 없음` 은 맨 끝. 재고가 0인 구분은 타일에서 숨기고 "재고 0인 구분 n개는 아래 상세 표에" 한 줄 | 팀장 결정 |
| D10 | 구분 없음 | 노트북·데스크탑 중 구분코드 꼴(`isGubunCode`)이 아닌 것(확인필요·모델명 등) + 모니터 `(미상)` 을 **타일 하나 `구분 없음`** 으로 묶음 | 팀장 결정 |
| D11 | 맨 위 "회사 총 재고 + 품목 도넛" (사용자가 말한 "큰 틀") | 맨 위에서 **내림** → 접힌 「상태별 상세 표」 안으로(지우지 않음) | 팀장 결정 |
| D12 | 기존 품목별 표(상태별 칸·안전재고 입력·부족재고) | 지우지 않고 **접어서** 아래에(`<details>`, 처음엔 닫힘). 안전재고 입력칸은 그 안에 그대로 — 표 `it_safety_stock` 열쇠(품목 + detailCode = `bucketOf`) **안 바뀜** | 팀장 결정 |
| D13 | 2차 검증(위치별 비교) | 접어서 아래에 남김. **'확인' 세는 법을 타일과 같은 함수로**(한 화면에서 두 기준이 갈리지 않게) | 팀장 결정 |
| D14 | 타일의 안전재고·부족 | 안전재고가 적힌 구분만 `부족 n`(= 안전재고 − **실재고**). 접힌 상세 표의 부족재고는 지금처럼 **가용재고** 기준(글자로 구분) | 팀장 결정 |
| D15 | 카톡 보고용 이미지 | 품목마다 `📋 이미지 복사` + 맨 위 `📋 전체 복사`. 접힌 두 영역의 단추도 그대로 | 팀장 결정 |
| D16 | 숫자 누르면 목록 | 유지 — 실재고·미확인·업체 수리 각각. 미확인 목록엔 **까닭**(못 찾음 12-30 B1 · 오래됨 11-20 · 조사 안 함 …) | 팀장 결정 |

---

## §1 목표 · 쓰는 사람

- **한 줄 목표**: 실재고 조사로 실물을 본 대수를 **구분코드마다 큰 숫자로** — "27인치 실재고 27대(전산 31 · 미확인 4)".
- 쓰는 사람: IT팀원 PC(매입·출고 판단), 창고 핸드폰(조사 뒤 "어디가 빠졌나" 확인), 카톡 보고 그림.
- 오늘(12-30) 10:12~10:57 선반 대부분을 조사했으니 **배포 바로 다음부터 숫자가 의미 있음**.

## §2 재사용 · 확장 지점 (새로 만들지 않음)

| 쓸 것 | 파일:함수 | 어떻게 |
|---|---|---|
| 재고 읽기 | `app/inventory-status/page.tsx` → `readInventoryAssets('inventory-status', list)` + `withRepairPending` | **그대로** |
| 조사 기록 읽기 | `lib/inventory/stocktakeConfirmations.ts` | 옆에 `loadStocktakeVerdicts()` 하나 더(칸 2개 더: `status`·`started_at`). **`loadStocktakeConfirmations` 는 안 고침**(IT 재고 리스트 `✅` 배지가 씀) |
| 페이지로 끝까지 | `lib/stocktake.ts readAllStocktakePages` | 그대로 |
| 선반 열쇠 | `lib/stocktake.ts shelfKeyOf` | 그대로(조사 위치 표시) |
| 구분 글자 | `lib/inventory/assetWhat.ts bucketOf`·`whatOf` · `gubunRule.isGubunCode` | 그대로 — 사본 금지 |
| 재고 셋 | `lib/zoneStatus.ts AVAILABLE_BREAKDOWN_STATUSES` + `lib/filters.ts assetHasStatus` | 그대로(접힌 표 가용재고와 같은 기준) |
| 조사 뒤 나감 | `lib/inventory/outboundClear.ts showStocktakeCheck` | **그대로 부름 — 고치지 않음** |
| 한국 날짜 | `lib/overhaulSpec/judge.ts kstDateOf`·`addDays`·`kstTodayOf` | import |
| 자산번호 맞추기 | `lib/inventory/assetIdRules.ts assetIdKey` | 조사 기록 ↔ 재고 열쇠를 공백·대소문자 무시로 |
| 그림 복사 | `lib/captureImage.ts copyElementAsImage` | 그대로(`no-capture` 로 단추 뺌) |
| 핸드폰 표 | `m-cards` | 접힌 표는 지금 그대로 |

## §3 화면 틀 (그림처럼)

### PC (1920 · 1280)

```
📦 n분 전 재고 기준 …(지금 띠 그대로)
┌──────────────────────────────────────────────────────────────────────────┐
│ 실재고 1,034대   전산 1,180 · 미확인 140(못 찾음 12) · 🔧 업체 수리 6     │
│ 기준: 최근 30일 실재고 조사 · 마지막 조사 12-30 10:57      [📋 전체 복사] │
│ [전체][노트북][데스크탑][모니터][빔프로젝트][기타주변기기]  [⚠ 미확인 있는 것만] │
└──────────────────────────────────────────────────────────────────────────┘

데스크탑 · 실재고 412 / 전산 455 · 미확인 40(못 찾음 5) · 업체 수리 3   [📋 이미지 복사]
┌─────────────┐┌─────────────┐┌─────────────┐┌─────────────┐┌ ─ ─ ─ ─ ─ ─ ┐
│ I5고설데     ││ I5고사데     ││ I7고설데  ✓  ││ I3일사데     │  구분 없음
│   25        ││   18        ││    9        ││    7        │    34
│ 전산 27      ││ 전산 21      ││ 전산 9      ││ 전산 8 부족2 │  전산 40
│ 미확인 2     ││ 미확인 3 ●1  ││ 모두 확인    ││ 미확인 1     │  사양을 적어 주세요
│ ████████▒░  ││ ███████▒░░  ││ ██████████  ││ ████████▒░  │
│ 완료20 준비4 수리1 ││ …        ││             ││             │
└─────────────┘└─────────────┘└─────────────┘└─────────────┘└ ─ ─ ─ ─ ─ ─ ┘
재고 0인 구분 6개는 아래 「상태별 상세 표」에 있어요.

노트북 · …  (같은 모양)
모니터 · …  (27인치 · 24인치 · 27인치 높이조절 …)
빔프로젝트 · … · 기타주변기기 · …

▸ 📋 상태별 상세 표 (임대중·폐기 포함 · 안전재고 입력)      ← 처음엔 닫힘. 열면 지금 화면 그대로(도넛 + 품목별 표)
▸ 📍 위치별 비교 (2차 검증)                                ← 처음엔 닫힘. 지금 표 그대로 + '확인' 세는 법만 타일과 같게
```

- 타일 큰 숫자 = 실재고(누르면 본 기기 목록) · `미확인 m`(누르면 까닭 목록) · `●n` 빨강 = 그중 못 찾음 · `🔧 n`(있을 때만) · `부족 n`(안전재고 적힌 구분만).
- 막대 = 전산 중 확인 비율(초록) / 미확인(주황) / 못 찾음(빨강). 모두 확인이면 초록 테두리 + `✓`.
- 한 줄 작은 글 `완료20 준비4 수리1` = 실재고의 상태 나눔(바로 출고 가능한 건 '완료').
- 타일 폭: `grid-template-columns: repeat(auto-fill, minmax(176px,1fr))` → 1920(1578px) 약 8칸 · 1280(938px) 약 5칸.

### 핸드폰 (390)

- 맨 위 요약은 세 줄로 접힘, 품목 칩은 두 줄로 감김(가로 넘침 0).
- 타일 **2칸**(minmax 150px), 큰 숫자 26px, 막대·상태 작은 글은 숨김(`완료/준비/수리` 줄만 숨김 — 미확인·못 찾음은 남김).
- 숫자를 누르면 목록이 아래 시트로(지금 `.modal` 그대로).
- 접힌 두 영역은 지금처럼 m-cards.

### 목록 창(드릴다운)

```
데스크탑 · I5고사데 · 미확인 3대
A0001  OptiPlex 7060  I5/8/16/256/X/내장   B2   못 찾음 12-30 B2 (12-29 C3 에서 봄)
A0002  …                                   오버홀대기  오래됨 11-20 오버홀대기
A0003  …                                   B2   조사 안 함
```
- 칸: 자산번호(→ `/?asset=` 링크) · 모델 · 사양 · 지금 위치 · 까닭/조사(날짜·위치·담당자).
- 미확인 목록 차례: 못 찾음 → 조사 중 → 오래됨 → 조사 뒤 나갔다 들어옴 → 조사 안 함.
- 실재고 목록엔 `12-30 B2 · 홍길동`(조사 날짜·선반·담당자), 다른 자리에서 찾았으면 `위치 다름`.

## §4 계산 규칙 (순수 함수 두 곳)

### 4-1 장비마다 "가장 최근 조사 결과" — `lib/stocktake.ts buildStocktakeVerdictMap` (새, 순수)

읽는 칸 `STOCKTAKE_VERDICT_COLUMNS = 'id,location,status,started_by,started_at,results'`(지금 칸 + `status`·`started_at`).
조사 세션마다 `results` 를 훑어 장비마다 사건 하나씩 만들고 **가장 늦은 것 하나**만 남김:

| results 상태 | 사건 | 시각 |
|---|---|---|
| `확인됨` · `목록외발견` (scannedAt 있음) | **봄**(seen) | scannedAt |
| `미확인` | **못 봄**(missed) — 세션이 진행중이면 `inProgress:true` | 세션 started_at |

- 같은 시각이면 '봄'이 이김. 진짜 삭제된 세션은 저절로 빠짐.
- '못 봄'이 이기면 그 전 **마지막 '봄'**(시각·선반)을 `seenBefore` 로 같이 담음(목록 까닭 글 "12-29 C3 에서 봄" 용).
- `relocateMissingAsset`(미확인 자산 ✎ 고치기)는 세션 줄을 `확인됨 + 지금 시각` 으로 바꾸므로 저절로 '봄'이 됨.
- 열쇠는 results 의 자산번호 원문. 맞출 때 `assetIdKey` 로 접음(두 원문이 한 열쇠로 오면 늦은 것).

```ts
export type StocktakeVerdict = {
  kind: 'seen' | 'missed';
  at: string;          // ISO
  shelf: string;       // shelfKeyOf(세션 위치)
  sessionId: string;
  by: string;          // 담당자
  inProgress: boolean; // missed 이고 세션이 진행중
  seenBefore: { at: string; shelf: string } | null;
};
export function buildStocktakeVerdictMap(rows: readonly StocktakeVerdictSourceRow[]): Record<string, StocktakeVerdict>;
```

### 4-2 기기 한 대의 판정 + 타일 만들기 — `lib/inventory/stockCheckBoard.ts` (새, 순수 · import 는 순수 파일만)

```ts
export const STOCK_CHECK_VALID_DAYS = 30;               // D2 — 숫자는 여기 한 곳
export type CheckReason = 'missed' | 'in_progress' | 'old' | 'shipped_after' | 'never';
export type StockCheckState =
  | { kind: 'out' }                                      // 재고 셋 밖(임대중·폐기·기타·미정·판매) → 타일에 안 들어감
  | { kind: 'offsite' }                                  // 업체 수리 — 조사 불가
  | { kind: 'checked'; at: string; shelf: string; by: string; elsewhere: boolean }
  | { kind: 'unchecked'; reason: CheckReason; text: string };
export function stockCheckStateOf(asset: Asset, verdict: StocktakeVerdict | undefined, todayKst: string): StockCheckState;
/** 판정 3~7단계만(재고 셋·업체 수리는 안 봄) — 위치 표와 stockCheckStateOf 가 같이 부름 */
export function checkOfVerdict(asset: Asset, verdict: StocktakeVerdict | undefined, todayKst: string): Extract<StockCheckState, { kind: 'checked' | 'unchecked' }>;
```

판정 차례(위에서 먼저 걸린 것):
1. 재고 셋 밖 → `out`. 재고 셋 = `AVAILABLE_BREAKDOWN_STATUSES.some(s => assetHasStatus(asset, s))`(접힌 표 '가용재고'와 **같은 식**). 자산번호 빈 줄도 `out`.
2. **업체 수리** → `offsite`: 위치가 `수리발주` 로 시작 **또는** 재고 셋에 `repairPending` 때문에만 들어옴(상태 자체는 셋 밖 — 예: 임대중 기기에 🔧).
3. 조사 기록 없음 → `unchecked/never`.
4. 마지막 사건이 '못 봄' → `in_progress`(세션 진행중) 또는 `missed`.
5. '봄'인데 `kstDateOf(at) < addDays(todayKst, -STOCK_CHECK_VALID_DAYS)` → `old`.
6. '봄'인데 `!showStocktakeCheck({ location, history, scannedAt: at })` → `shipped_after`.
7. 그 밖 → `checked`(`elsewhere` = 조사 선반 ≠ 지금 위치의 shelfKeyOf).

타일 묶음 `buildStockCheckBoard(assets, verdicts, todayKst, safety)`:
- 타일 열쇠: 노트북·데스크탑이면 `isGubunCode(bucketOf(...))` 아니면 `구분 없음`, 모니터 `(미상)` 도 `구분 없음`, 그 밖 `bucketOf` 그대로.
- **같은 기기는 한 칸에 한 번** — `checked`·`unchecked`·`offsite` 셋 중 하나. `전산 = checked + unchecked + offsite` = 접힌 표 가용재고(품목 합계로 같아야 함 — 시험 항목).
- 재고 0인 구분(전산 0, 안전재고 0)은 타일 없음 → `hiddenZero` 수만.
- 안전재고: 타일 열쇠 = `bucketOf` 그대로일 때만 `it_safety_stock` 값을 붙임(`구분 없음` 은 안 붙임).
- 차례: 실재고 ↓ → 전산 ↓ → 이름. `구분 없음` 맨 끝. 품목 차례 = `CATEGORIES`(노트북·데스크탑·모니터·빔프로젝트·기타주변기기).
- `lastCheckedAt` = verdicts 중 가장 늦은 '봄' 시각(맨 위 "마지막 조사").

```ts
export type BoardAssetRef = {
  assetId: string; model: string; specLabel: string; status: string; location: string;
  state: Exclude<StockCheckState, { kind: 'out' }>;
};
export type BoardTile = {
  key: string; noCode: boolean;
  system: number; checked: BoardAssetRef[]; unchecked: BoardAssetRef[]; offsite: BoardAssetRef[];
  missed: number;                                   // unchecked 중 missed
  checkedByStatus: { 상품화완료: number; 상품화준비중: number; 수리중: number };
  safety: number | null;                            // 안전재고(적힌 경우만)
};
export type BoardGroup = { category: string; tiles: BoardTile[]; hiddenZero: number;
  totals: { checked: number; system: number; unchecked: number; missed: number; offsite: number } };
export type StockCheckBoard = { groups: BoardGroup[]; totals: BoardGroup['totals']; lastCheckedAt: string | null; validDays: number };
```

### 4-3 위치별 비교(2차 검증) — `lib/zoneStatus.ts buildLocationCheckTables`

- 줄 모양·줄 고르는 법(임대중 아닌 기기·위치별)은 그대로. **'실재고체크' 수 = 위 판정 3~7단계만 떼어 낸 `checkOfVerdict(asset, verdict, todayKst)` 가 `checked` 인 기기**(인자를 confirmations → 이 함수로). `stockCheckStateOf` 는 1~2단계 뒤에 **같은 `checkOfVerdict`** 를 부름 — 위치 표는 상태와 무관하게(K 선반 '기타'도) 3~7단계만 씀. 판정 글자는 이 한 함수에만.
- 업데이트 시각 = 그 위치 기기들의 가장 늦은 사건(봄·못 봄), 30일 넘으면 `오래됨` 표시.
- "조사한 적 없는 위치는 안 보임" 규칙 그대로(사건이 하나도 없는 위치).

### 4-4 오늘 날짜

`page.tsx` 가 서버에서 `kstTodayOf(Date.now())` 를 한 번 만들어 prop 으로 넘김(브라우저가 따로 세면 자정에 어긋남).

## §5 화면 흐름

1. 메뉴 `재고 현황판` → 띠 + 맨 위 요약(실재고 합계 · 기준 30일 · 마지막 조사).
2. 품목 칩으로 하나만 보거나, `⚠ 미확인 있는 것만` 으로 손볼 구분만 남김(화면 안 상태 — 주소·저장 없음).
3. 타일 `미확인 3` 누름 → 까닭 목록 → 자산번호 눌러 IT 재고 리스트에서 기기 확인 / 창고 가서 찾음 → 실재고 조사에서 찍으면 다음에 열 때 확인으로.
4. 품목 `📋 이미지 복사` → 카톡에 붙임.
5. 안전재고를 적으려면 `▸ 상태별 상세 표` 를 열어 지금처럼.
6. 선반별로 보려면 `▸ 위치별 비교` 를 열어 지금처럼.

## §6 작업 분해 (겹치지 않게)

**순서**: developer ①(순수 두 곳 + 타입) → ui-designer ② ∥ developer ③ → qa-checker ④. db-schema·sql-review·integration-rules **안 씀**(SQL 0 · 바깥 쓰기 0).

| 누가 | 할 일 | 건드릴 파일 |
|---|---|---|
| **developer ①** | `buildStocktakeVerdictMap`·`STOCKTAKE_VERDICT_COLUMNS`·타입 추가(기존 함수 diff 0) · 새 `lib/inventory/stockCheckBoard.ts`(§4-2 타입·`stockCheckStateOf`·`buildStockCheckBoard`) · Node 시험(아래 ④ 1~12) | `lib/stocktake.ts`(추가만) · `lib/inventory/stockCheckBoard.ts`(새) |
| **ui-designer ②** | 타일 판 화면(요약 줄·품목 칩·토글·품목 묶음·타일·막대·구분 없음 점선) — 값은 전부 props(`StockCheckBoard`), 숫자 누르면 `onOpen(title, refs, mode)` 만 부름 · CSS **따로 파일**(접두 `.scb-`) · 1920/1280/390 | `components/inventoryStatus/StockCheckBoard.tsx`(새) · `components/inventoryStatus/stockCheckBoard.css`(새) |
| **developer ③** | `loadStocktakeVerdicts()` 추가 · page 에서 그것 + `todayKst` 넘기기 · `InventoryStatusPage` 재배치(타일 판 맨 위, 기존 두 영역을 `<details>` 로 감쌈 — **안쪽 표 코드는 그대로**) · 목록 창에 위치·까닭 칸(`.scb-dd-*` 클래스는 ②의 CSS) · `buildLocationCheckTables` 인자 바꾸기 · 설명서 `inventory-status` 다시 쓰기(+ `stocktake` 첫 글의 "2차 검증에 쓰여요" 한 줄, `updated` 날짜, 낡은 "2026-12-18 담아 둔 재고" 문구) · `lib/releases.ts` 맨 위 | `lib/inventory/stocktakeConfirmations.ts`(추가만) · `app/inventory-status/page.tsx` · `components/inventoryStatus/InventoryStatusPage.tsx` · `lib/zoneStatus.ts`(그 함수 하나) · `lib/manual/docs/stock.ts` · `lib/releases.ts` |
| **qa-checker ④** | tsc·build · Node 시험(아래) · 범위(금지 파일 diff 0: `lib/inventory/outboundClear.ts`·`loadStocktakeConfirmations`·`app/page.tsx`·`components/InventoryTable.tsx`·`app/globals.css`·`supabase/*`·시트 파일) · 화면 1920/1280/390(로그인 켜짐 — **사람이 로그인해 둔 점검용 크롬 창**에 붙어 보기만, 고객 값 스크린숏은 확인 뒤 지움) · 안전재고 저장이 그대로 되나 · 이미지 복사 · 비밀값·실명 | — |
| 팀장 | diff 직접 보기 · CLAUDE.md 에 짧은 절(아래 "CLAUDE.md 에 적을 것") | `CLAUDE.md` |

**Node 시험(④ — 예시는 A0001·홍길동·OO상사)**
1. 12-30 B1 봄 · 지금 B1 상품화완료 → 확인.
2. 12-20 B1 봄 → 12-30 B1 세션 미확인(완료) → 못 찾음.
3. 12-29 C3 목록외발견 → 12-30 10:12 B1 세션 미확인 → 못 찾음(seenBefore C3).
4. 12-30 10:12 B1 미확인 → 10:20 C3 목록외발견 → 확인(위치 다름).
5. 30일 경계: 오늘 12-30, 11-30 봄 → 확인 / 11-29 봄 → 오래됨.
6. 12-10 봄 · 비고 `25.12.15 OO상사` 출고 후 `25.12.20 OO상사 회수` · 지금 B1 → 조사 뒤 나갔다 들어옴.
7. 위치 `수리발주(OO수리)` → 업체 수리 · 8. 임대중 + 수리 보냄 → 업체 수리 · 9. 임대중 → 타일에 없음.
10. 데스크탑 구분 `확인필요` · 모델명만 있는 줄 → `구분 없음` 한 타일.
11. 진행중 세션 미확인 → 조사 중.
12. **품목마다 `확인 + 미확인 + 업체 수리 = buildCategoryBreakdown 가용재고 합계`**(숫자가 갈라지지 않음).

**CLAUDE.md 에 적을 것(팀장)**: 판정 한 곳 = `stockCheckBoard.stockCheckStateOf`(재고 셋·업체 수리·30일·조사 뒤 나감) · 조사 결과 = `buildStocktakeVerdictMap`(가장 최근 사건 하나, 못 봄 = 세션 시작 시각) · `STOCK_CHECK_VALID_DAYS` 한 곳 · `loadStocktakeConfirmations`(IT 재고 리스트 배지)는 기간 제한 없는 옛 기준 그대로라 두 화면 기준이 다른 것이 정상.

## §7 위험 · 알고 갈 것

1. **숫자가 지금 '가용재고'보다 작게 보임** — 오버홀대기(11-30 조사)처럼 오래 안 본 자리는 미확인으로 빠짐. 정상이고, 사용자에게 "조사하면 올라가요"로 알림(릴리스 글).
2. **조사 중엔 그 선반이 잠깐 미확인**(D7) — 세션을 열면 목록의 기기가 찍을 때까지 미확인. 끝난 뒤 `완료` 를 안 눌러도 숫자는 맞음(찍은 것만 확인).
3. **목록외발견인데 위치를 안 고친 기기** — 다음에 원래 선반을 조사하면 `못 찾음`으로 바뀜(D4·4-1). 목록 까닭에 "C3 에서 봄"이 나오니 위치를 고치라는 신호로 씀.
4. **자산번호를 바꾼 기기**(`🔢 자산번호 바꾸기`) — 옛 번호로 남은 조사 기록과 안 이어져 다음 조사 전까지 미확인. 겹친 번호(P1024 류)는 두 줄이 같은 조사 결과를 씀.
5. **전송량** — 조사 표 전체를 페이지로 읽는 것은 지금과 같음(칸 2개만 더함). 화면이 재고 목록(비고 포함)을 통째로 브라우저로 보내는 것도 지금 그대로 — 이번엔 안 줄임.
6. **로그인 켜짐** — 화면 확인은 점검용 크롬 창으로만. 로컬은 Supabase 열쇠가 비어 화면이 안 뜸.
7. **두 '부족' 숫자**(D14) — 타일은 실재고 기준, 접힌 표는 가용재고 기준. 지금 안전재고가 전부 0 이라 당장은 안 보이지만 글자로 구분할 것.
8. 위치 표의 '확인' 수가 바뀜(D13) — 30일 넘은 확인·조사 뒤 나간 기기가 빠짐. 오버홀대기 `68 vs 5`(11-30) 같은 줄은 내일부터 `오래됨`.
9. 같은 날 `app/globals.css` 를 안 건드리므로 다른 PC 와 겹칠 파일 = `lib/releases.ts`·`CLAUDE.md` 뿐(pull 먼저).

## §8 사용자에게 물을 것 (추천안 먼저)

- **Q1. 며칠 안에 조사한 것까지 "확인됨"으로 셀까요?**
  추천: **30일** — 한 달에 한 번 전체를 돌면 늘 맞아요. 더 엄격하게 하려면 14일(그보다 오래된 건 "미확인 · 오래됨"으로 보여요).
- **Q2. 큰 숫자에 어떤 기기를 넣을까요?**
  추천: 지금 '가용재고'와 같이 **상품화완료 + 상품화준비중 + 창고에 있는 수리중**. 업체에 수리 보낸 기기는 조사를 못 하니 따로 `🔧 업체 수리 n` 으로, **임대중·폐기·기타는 대시보드에서 빼고** 아래 접힌 상세 표에만 남겨요.
  다른 안: ㄱ) 바로 내보낼 수 있는 **상품화완료만** ㄴ) 상품화완료 + 상품화준비중(수리중 뺌).
- **Q3. 가장 최근 조사 때 못 찾은 기기는 어떻게 셀까요?**
  추천: **실재고에서 빼고** 빨간 `못 찾음 n` 으로 따로 보여 줘요(전에 봤던 기기라도요 — 지금 없을 수 있으니까요).
  다른 안: 30일 안에 한 번이라도 봤으면 실재고로 셈(지금 IT 재고 리스트 `✅` 배지와 같은 방식 — 숫자가 덜 깎이지만 잃어버린 기기가 숨어요).

## §9 하지 않을 것

- 조사 기록·재고 값 고치기(이 화면은 계속 **보기 전용**, 바꾸는 값은 안전재고 하나).
- 새 표·새 칸(SQL)·구글시트·네이버·카톡·works·영업웹 창구 변경.
- IT 재고 리스트 `✅ 실재고체크완료` 배지 기준 바꾸기(`loadStocktakeConfirmations`·`showStocktakeCheck` diff 0).
- "조사에서 봤는데 전산은 임대중"인 기기 경고(다음에 — 비고 출고 기록이 없는 손 수정 줄 때문에 잘못 걸리기 쉬움).
- 재고 목록을 서버에서 줄여 보내기(전송량 개선 — 따로).
- 기준 날짜·차례를 주소나 브라우저에 기억하기.
- 접힌 상세 표·위치 표의 모양 바꾸기(감싸기만).
