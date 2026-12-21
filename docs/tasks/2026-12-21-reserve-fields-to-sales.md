# 예약 업체명·출고예상일을 영업웹에서도 (읽기 창구에 싣기 + 쓰기 창구에서 받기) — 2026-12-21, 설계안

설계: 기획실 도면우 · 요청: 사용자(2026-12-21) **"영업에서도 똑같이 예약하고 보이게해"**

> **이 요청은 2026-12-18 결정 D11·D12 를 뒤집습니다.** 그때는 "영업웹 창구엔 **안 보냄**"(`it-stock/1`·`it-reserve/1` 글자까지 그대로)으로 정했고 코드가 그렇게 되어 있습니다.
> 오늘 사용자가 바꾸라고 했으므로 **이 문서가 `2026-12-18-reserve-fields.md` 의 D11·D12·§10·§11(stockExport 손대지 않기)을 대체**합니다. 그 설계의 나머지(D1 저장 자리 = 앱 DB · C1 불변식 · `dueAttach` 거짓말 방지 · R1~R14)는 **그대로 살아 있습니다.**

관련 설계: `2026-12-10-it-stock-reserve.md`(쓰기 창구 · **검사실 조건 C1~C16**) · `2026-12-09-it-stock-export.md`(읽기 창구 S1~S11 · §3-3 안 보내는 칸) · `2026-12-18-reserve-fields.md`(업체명·출고일 · §12 R1~R14) · `2026-12-19-inventory-write-to-db.md`(③ W-C — 예약이 앱 DB 로 옮겨감).

조사: **코드 읽기만**. 구글시트·Supabase·네이버·카톡·works·영업웹 호출 0, 코드 수정 0.

---

## ★ 결정 표 — 이 문서에서 본문보다 우선 (S1~S16)

| # | 정한 것 | 왜 |
|---|---|---|
| **S1** | **SQL 0 · 새 표 0 · 새 칸 0 · 새 환경값 0** | 담을 칸은 이미 있음(`it_stock_reserve_marks.client_name`·`due_date` — **SQL 순서표 64번, 2026-12-18 실행함**) |
| **S2** | **`it-stock/1`·`it-reserve/1` schema 를 안 올림** | 칸을 **더하기만** 함(빼거나 뜻을 바꿀 때만 /2) — CLAUDE.md 규칙 그대로 |
| **S3** | **`it-device/1`(기기 상세 창구)는 한 글자도 안 건드림** | 그 창구는 예약을 **아예 안 보냄**(`deviceBuild`·`deviceTypes`·`deviceServe` 에 `reserv` 글자 0 — 실측) |
| **S4** | 읽기 창구에 싣는 길 = **지금 쓰는 `readMarks()` 의 select 에 두 칸을 더함**(`client_name`·`due_date`) | **Supabase 질의가 한 번도 안 늘어남**(지금도 한 번 읽어 60초 재사용). `readDueMarks()` 를 창구에서 부르지 **않음** — 그 함수는 `due_by`(사람 이름)·`due_at`·`updated_at` 까지 읽음 |
| **S5** | **`readDueMarks()`(IT 화면용)와 `readMarks()`(창구용)는 계속 따로** | 창구에 사람 이름(`due_by`)·`updated_at` 이 흘러갈 길을 아예 안 만듦 |
| **S6** | 내보낼 칸 이름 = **`reservedClient`(글자, '' = 없음) · `reservedDue`(`'YYYY-MM-DD'` 또는 `null`)** | 기존 `reservedBy`(글자)·`reservedAt`(날짜 또는 null)과 결이 같음 |
| **S7** | **`reservedDueBy`(고친 사람)·`reservedDueAt`(고친 때)는 안 보냄** | 사람 이름 — 영업웹이 쓸 데가 없음 |
| **S8** | **"지남" 같은 계산값은 안 보냄** | 날짜만 주면 영업웹이 셈. 보내면 "오늘 = 한국 날짜"라는 약속이 하나 더 생김 |
| **S9** | ★ **거짓말 방지 규칙은 창구에도 똑같이** — 지금 예약자가 비었거나 표식 이름과 다르면 `reservedClient=''`·`reservedDue=null` | 남의 예약 업체명이 새면 안 됨. 규칙은 **`rules.ts` 한 곳**(`markNameMatches`)으로 모아 `dueAttach`·`deviceOf`·`reservedViaOf` 가 같이 씀 — 사본 금지 |
| **S10** | 쓰기 창구 — **영업웹은 `client`·`due` 를 보내도 되고 안 보내도 됨(선택)**. IT 화면만 업체명 필수(지금 그대로) | 영업웹은 **아직 안 보냅니다.** 필수로 하면 그 순간 영업웹 예약이 전부 400 으로 막힘 |
| **S11** | 값을 **안 보내면 빈 값으로 들어감**(= 지금과 같음). 영업웹이 새로 걸면 옛 업체명·출고일은 `''` 로 덮임 | 2026-12-18 D13·§7-3 "새 예약은 옛 값을 안 물려받음" 그대로 — 새 예약이 남의 옛 업체명을 달고 있으면 더 위험 |
| **S12** | **풀기(`release`)에서는 두 칸을 계속 버림** | 예약이 없어지는데 업체명을 받을 까닭이 없음. 풀린 값은 지금처럼 자산 이력 메모 꼬리 `· 예정: OO상사 2026-12-24` 에만 남음 |
| **S13** | **영업웹의 "출고일만 고치기"(IT 화면 `✎`)는 이번에 안 엶** — 바꾸려면 **풀고 다시 걸기** | 까닭은 §C. 영업웹은 이미 IT 예약도 풀 수 있음(`SALES_CAN_RELEASE='all'`) |
| **S14** | **스위치 한 줄** `lib/stockReserve/types.ts` `SALES_RESERVE_FIELDS: 'off' \| 'read' \| 'on'` | `'read'` = 창구에 보여 주기만(영업웹이 아무것도 안 고쳐도 **위험 0**) → 영업웹 확인 뒤 `'on'` = 보낸 값도 받음. **비상 끄기 = `'off'` 한 줄** |
| **S15** | **구글시트 호출 0 증가 · C1 불변식 그대로 · `sheets.ts`·`assetStore.ts` diff 0** | 업체명·출고일은 지금도 `readMark`(줄 읽기 **앞**)에서 같이 읽고 `upsertMark`(쓰기 **뒤**)에 묻어감 — 그 구조를 안 건드림 |
| **S16** | 로그·오류 글에 업체명 **금지**(code 만) | 거래처 이름. Supabase 오류의 `details` 에 줄 값이 통째로 들어옴 |

### 한 줄 목표 · 쓰는 사람 · 크기
- **목표**: IT 화면에서만 받던 **업체명·출고예상일**을 ⓐ 영업웹이 **보고**(읽기 창구) ⓑ 영업웹이 예약할 때 **적을 수 있게**(쓰기 창구) 한다.
- **쓰는 사람**: 영업팀(영업웹 — 그쪽 화면은 영업웹 몫) · IT 팀원 PC(바뀌는 것 없음) · 핸드폰(바뀌는 것 없음).
- **크기: 작은~중간** — 고칠 파일 **8개**, 전부 **칸 더하기**. 새 파일 0 · 화면 파일 0 · CSS 0 · SQL 0.

---

## A. 읽기 창구에 어떻게 실을까 (`GET /api/export/it-stock` — `it-stock/1`)

### A-1. 지금 어떻게 읽고 있나 (조사 결과 — 사실만)
- `lib/stockExport/serve.ts readAndBuild()` 가 **`Promise.all` 로 네 가지**를 같이 읽음: 재고(`readExportInventory('export-stock')` — **앱 DB**, 2026-12-19 부터) · 출고 예정 · 들어올 예정 · **예약 표식 `readMarks()`**.
- `readMarks()`(`lib/stockReserve/store.ts:277`)는 `it_stock_reserve_marks` 에서 **`asset_key,source,by_name,reserved_on` 네 칸**을 1000줄씩 읽어 `Map<asset_key, {source, byName}>` 을 만듦. **쓰임은 `reservedVia`(어디서 걸었나) 하나뿐.**
- 결과는 **60초 재사용**(`REUSE_MS`), 재사용 전에 `lastChangedAt()`(기록 표 `it_stock_reserve_log` 의 `finished_at` 최댓값)이 읽기 시작보다 새로우면 다시 읽음.

### A-2. 세 가지 길 비교

| | **ⓐ `readMarks()` select 에 두 칸 더하기** ★추천 | ⓑ 창구에서 `readDueMarks()` 를 따로 부르기 | ⓒ 두 함수를 하나로 합치기 |
|---|---|---|---|
| Supabase 질의 수 | **0 증가**(같은 한 번의 select 에 칸 2개) | **+1**(요청마다, 60초 재사용 안에서는 1번) | 0 증가 |
| 전송량 | 표식 줄 수 × 두 칸(업체명 60자·날짜 10자). 2026-12-19 실측 **예약 27대** → 사람 눈에 안 보이는 수준 | 같음 + `due_by`·`due_at`·`updated_at` 까지 | 늘 7칸 |
| 사람 이름(`due_by`) 노출 위험 | **없음**(안 읽음) | 있음(읽어 놓고 안 보내기 = 사고 나기 쉬움) | 있음 |
| IT 화면 영향 | **0** | 0 | `readDueMarks` 를 창구가 같이 쓰게 되어 한쪽을 고치면 다른 쪽이 깨짐 |
| 되돌리기 | select 두 칸 빼기 | 호출 한 줄 빼기 | 어려움 |

→ **ⓐ**. `readDueMarks()` 는 IT 화면(`dueSource.loadDueMarkMap`) 전용으로 **그대로 둡니다**(R13 의 뜻 = "창구는 쓰지도 않을 칸을 늘리지 않는다" — 이번엔 **쓰는 칸**이라 늘리는 게 맞음).

### A-3. 구체적으로 바뀌는 것

```
store.ts  MARK_SELECT     = 'asset_key,source,by_name,reserved_on,client_name,due_date'   (지금 4칸 → 6칸)
store.ts  MARK_SELECT_OLD = 'asset_key,source,by_name,reserved_on'                        (칸 없음일 때 한 번 다시)
store.ts  markOf(row)     → { source, byName, client, due }    ← 두 칸을 '' 로 기본값
types.ts  ReserveMarkRow  = ReserveMarkView & { client: string; due: string }
types.ts  ReserveMarkMap  = ReadonlyMap<string, ReserveMarkRow>   (값 타입만 넓힘)
```

- **`ReserveMarkView`(= `{source, byName}`)는 그대로 둡니다** — `planReservation`·`reservedViaOf` 가 쓰는 "출처 판정용" 최소 타입. `ReserveMarkRow` 가 그것을 품으므로 기존 호출은 **한 글자도 안 고쳐도 타입이 맞습니다**(`ReadonlyMap` 은 값이 공변).
- **칸 없음(SQL 64 전) 대비**: `isMissingDueColumns(error)`(이미 있음 — `42703`/`PGRST204` + 칸 이름 낱말 경계)이면 옛 4칸으로 **한 번 다시** 읽고 `client`·`due` 를 `''` 로. 운영에는 64번이 실행돼 있지만, 다른 DB 사본에서 창구가 통째로 503 이 되지 않게 하는 안전띠입니다(`readMark`·`readDueMarks` 와 같은 방식).
- **`serve.ts` 는 diff 0** — `readMarks()` 가 주는 것을 그대로 `buildStockExport({ marks })` 에 넘길 뿐입니다.

### A-4. 60초 재사용 · `lastChangedAt` 에 미치는 영향 (★ 알고 갈 것)

| 무엇을 했을 때 | 영업웹이 새 값을 보기까지 |
|---|---|
| 예약을 **걸거나 풀면** | 기록 표에 `changed=true` 줄이 생김 → `lastChangedAt` 이 새로워짐 → **담아 둔 60초를 버리고 다시 읽음**(지금 그대로) |
| IT 가 **`✎ 고치기`로 업체명·출고일만 바꾸면** | `setReserveDue` 는 **기록 표에 줄을 안 만듦**(잠금도 안 씀 — 시트를 안 건드리므로) → `lastChangedAt` 이 안 바뀜 → **최대 60초 옛 값**이 나갈 수 있음 |

- **추천 = 그대로 둠(최대 60초 늦음).** 예약 그 자체(잠금 성격)가 아니라 업체명·날짜라 60초 늦어도 사고가 없고, 고치려면 재사용을 확인할 때마다 질의가 한 번 더 듭니다.
- 굳이 없애려면: `lastDueChangedAt()`(표식 표 `max(due_at)`)을 `changedSince` 에서 같이 보기 → **요청마다 Supabase +1**. 비추천.
- 영업웹 안내 글에 "방금 IT 가 고친 값은 1분쯤 뒤에 보일 수 있어요" 한 줄을 넣습니다.

### A-5. 쓰기 창구 응답의 `device` 도 같이 (추가 읽기 0)
`app/api/export/it-stock/reserve/route.ts` 의 성공 본문 `device` 는 **읽기 창구와 같은 `build.ts deviceOf`** 로 만듭니다(C15) → **고칠 것이 없습니다.** 재료는 이미 손에 있습니다:

| 경우 | `reservedClient`·`reservedDue` 의 출처 | 추가 읽기 |
|---|---|---|
| 걸기 성공 | **방금 받은 요청 값**(`req.client`·`req.due`) | 0 |
| 같은 사람이 또 걺(`noop`) | 단계 ⑤ `readMark` 가 이미 읽어 둔 값(`ctx.releaseDue`) | **0**(지금도 읽고 있음) |
| 풀기 성공 | 예약이 없어짐 → `device.reserved=false`, 두 칸은 `''`·`null` | 0 |

→ `apply.ts` 는 "이미 들고 있는 값을 `markAfter`·`mark` 에 같이 싣기"만 하면 됩니다(아래 §F-5).

---

## B. 쓰기 창구가 받는 모양 (`POST /api/export/it-stock/reserve` — `it-reserve/1`)

### B-1. 지금 (조사 결과)
`lib/stockReserve/rules.ts parseReserveRequest` 116~127줄:
```
if (!sales && action === 'reserve') {   // ← 영업웹(sales)이면 통째로 건너뜀 = client·due 를 조용히 버림
  const c = cleanClientName(r.client);  // 업체명 필수(1~60자)
  const d = parseDueDate(r.due, 오늘, { allowPast: false });   // 비워도 됨, 오늘~+365일
}
```

### B-2. 바꿀 것 — **조건 한 줄 + 필수 여부만**

| 칸 | 영업웹(sales) | IT 화면(it) |
|---|---|---|
| `client`(업체명) | **선택** — 없거나 `''` 면 `''`. 값이 있으면 1~60자·제어문자 없음(아니면 400 `field:'client'`) | **필수**(지금 그대로) |
| `due`(출고예상일) | **선택** — 없거나 `''` 면 `''`. 값이 있으면 `YYYY-MM-DD` 이고 **오늘 ~ +365일**(아니면 400 `field:'due'`) | 같음(지금 그대로) |
| `release`(풀기) | **두 칸 다 버림**(S12) | 같음 |

- 코드로는 `due.ts cleanClientName(raw, opts?: { required?: boolean })` 로 선택 칸을 받게 넓힙니다(**기본 `required: true` → 기존 호출 세 곳 변경 0**).
- **첫 글자 `= + - @ '` 검사(formulaLead)는 업체명에 안 겁니다** — 업체명은 **구글시트에 안 써지고** 앱 DB 에만 들어갑니다(예약자 `by` 는 시트에 써서 지금도 검사함).
- 글자 한도는 IT·영업웹 **둘 다 60자**(DB 검사와 같은 숫자 — 한쪽만 좁히면 영업웹에서만 되던 값이 IT 에서 막히는 혼란이 생김).

### B-3. 빈 값이면 어떻게 되나 — **지우는 게 아니라 "새 예약이라 비어 있는 것"**
`upsertMark` 는 `onConflict:'asset_key'` 로 **줄 전체를 덮어씁니다**. 예약을 걸 때 표식 줄은 사실상 늘 새로 만들어지므로(풀면 `deleteMark` 로 지워짐) "빈 값이 옛 값을 지운다"는 상황은 거의 없습니다.
남는 좁은 경우 = 끊긴 쓰기로 표식만 남아 있던 줄 → 새로 걸면 새 값(또는 빈 값)으로 덮임. **2026-12-18 규칙 그대로 유지**(S11).

### B-4. 영업웹이 IT 예약을 풀면 (지금 그대로)
`SALES_CAN_RELEASE='all'` → 풀 수 있고, `deleteMark` 로 업체명·출고일도 **같이 사라집니다**. 남는 것 = 기록 표 + 자산 이력 메모 꼬리 `· 예정: OO상사 2026-12-24`(`rules.reserveHistoryMemo` — **예정 값이 없으면 예전과 글자까지 같음**, 안 바꿈).
→ 영업웹에 "IT 가 적어 둔 업체명·출고일도 같이 없어집니다"를 안내 글에 넣습니다(그래서 **확인 창·일괄 풀기 금지** 부탁은 그대로 유효).

---

## C. 영업웹이 "출고예상일만 고치기"(IT 화면 `✎`)도 열까 — **아니요(이번엔 안 엶)**

**판단: 안 엽니다.** 까닭 넷:
1. `setReserveDue` 는 **서버 액션**(첫 줄 `requireUser()`)이라 영업웹이 못 부릅니다. 열려면 **새 API 라우트**(또는 `it-reserve/1` 에 새 `action` 값)가 필요합니다.
2. `action` 에 세 번째 값(`'update'`)을 더하면 성공 본문의 `action` 칸에도 새 값이 나가므로, 영업웹이 `'reserve' | 'release'` 로 좁게 읽고 있으면 **깨질 수 있습니다** — "칸 더하기"가 아니라 **"값의 뜻이 넓어지는 변화"**라 `it-reserve/2` 를 따져야 합니다(S2 와 부딪힘).
3. 영업웹은 **이미 풀 수 있습니다**(`SALES_CAN_RELEASE='all'`) → **풀고 다시 걸기**로 같은 일을 할 수 있고, 그 길에는 잠금·기록·`expectBy` 확인이 이미 붙어 있습니다.
4. 고치기에는 "그 사이 바뀌었나"를 보는 `seenUpdatedAt`(표식 줄의 `updated_at`)이 필요한데, 그 값은 지금 **읽기 창구에 안 나갑니다**(S7 — 내부 값). 열려면 그것까지 내보내야 해서 창구가 커집니다.

나중에 열기로 하면: 새 액션 값 대신 **별도 라우트** `POST /api/export/it-stock/reserve/due`(`it-reserve-due/1`)로 만들고, `seenUpdatedAt` 대신 **`expectBy`(화면에 보였던 예약자)로만** 조건을 거는 쪽을 추천합니다(창구에 내부 값을 안 내보내도 됨).

---

## D. 내보낼 칸 이름

### D-1. `it-stock/1` `devices[]` (= 쓰기 창구 성공 본문의 `device` 와 같은 모양)

```ts
// lib/stockExport/types.ts — StockExportDevice 에 두 칸 더함(기존 칸·차례 그대로, 맨 뒤에)
  /** 예약 업체명(IT·영업이 예약 창에 적은 어디로 나갈 기기인가, 60자) — '' = 안 적었거나 보여 줄 수 없음. 2026-12-21 */
  reservedClient: string;
  /** 출고예상일 'YYYY-MM-DD'(예약을 건 날 reservedAt 과 **다른 값**) — null = 안 적음. 2026-12-21 */
  reservedDue: string | null;
```

- **`reservedAt`(예약을 건 날)과 `reservedDue`(나갈 예정 날)를 섞지 말 것** — 안내 글에 굵게 적습니다.
- `reserved === false` 면 두 칸은 늘 `''`·`null`.
- **`deviceOf` 는 칸 이름을 적어 옮겨 담는 함수**라 `...a` 펼치기가 없습니다 — 이번에도 **두 줄을 손으로 적습니다**(펼치기 금지 규칙 그대로. 파일 머리 주석에 이미 적혀 있음).

### D-2. `build.ts deviceOf` 안에서 (★ S9 거짓말 방지)
```ts
const dueMark = reserveDueFromMarks(a.assetId, reservedFull, marks);  // rules.ts(순수) — 한 곳
...
reservedClient: dueMark.client,
reservedDue: dueMark.due,
```
`rules.ts` 에 새로 두는 순수 함수 둘(사본 금지 — 세 곳이 같이 씀):
```ts
/** 표식 이름 = 지금 예약자인가(nameKey 비교) — reservedViaOf · reserveDueFromMarks · dueAttach 가 같이 씀 */
export function markNameMatches(reservedBy: string, byName: string): boolean;
/** 지금 예약자가 비었거나 표식 이름이 다르면 '' · null (남의 예약 업체명이 새지 않게) */
export function reserveDueFromMarks(assetId, reservedBy, marks): { client: string; due: string | null };
```
- `reservedViaOf` 의 `nameKey(mark.byName) === nameKey(reservedBy)` 자리도 `markNameMatches` 로 바꿉니다 — **동작은 글자까지 같고**, 규칙이 한 곳이 됩니다.
- `dueAttach.reserveExtraOf` 의 `sameName` 도 같은 함수를 쓰게 합니다(**동작 변화 0**).

### D-3. 요청 본문(영업웹 → IT)에 더할 칸
```jsonc
{ "assetId": "A0001", "category": "노트북", "action": "reserve", "by": "홍길동",
  "client": "OO상사",          // (더함, 선택) 업체명 60자까지
  "due": "2026-12-24",         // (더함, 선택) 출고예상일 YYYY-MM-DD, 오늘~+365일
  "note": "", "salesId": "", "requestId": "" }
```
**이름을 `client`·`due` 로 두는 까닭**: 우리 파서가 이미 그 이름으로 읽고 있고(지금은 영업웹 값만 버림), IT 화면 서버 액션도 같은 이름으로 보냅니다 → 코드 한 줄 차이. **다만 영업웹이 그 두 이름을 이미 다른 뜻으로 보내고 있지 않은지 먼저 확인해야 합니다**(§G-2).

### D-4. `dueAttach` 를 다시 따져 본 결과 (요청하신 재검토)
> "예약이 앱 DB 로 옮겨졌으니 **무엇과 무엇을 비교해야 맞는지**"

**지금 코드가 이미 맞습니다 — 고칠 것은 이름과 주석뿐입니다.**
- `attachReserveDue` 는 `it.reservedBy` 를 넘기고, 그 값은 `Asset.reservedBy` 입니다. IT 재고 리스트는 읽기 scope `'inventory'` 가 켜져 있어 그 값이 **앱 DB `it_stock_assets.reserved_by`**(= 지금 예약의 원본)에서 옵니다. 영업웹 창구도 `'export-stock'` 이 켜져 있어 같은 원본입니다.
- 즉 비교는 늘 **"그 요청에서 읽은 지금 예약자" ↔ "표식 줄의 `by_name`"** 이고, 그게 맞는 비교입니다.
- **고칠 것**: `reserveExtraOf(sheetBy, …)` 의 인자 이름 `sheetBy` → `reservedBy`, 파일 머리 주석의 "시트 예약자" → "**지금 예약자(앱 DB 가 원본, 옛 줄은 시트에서 담긴 값)**". 로직 변화 0.
- **왜 이 규칙이 아직도 필요한가**(세 갈래가 남아 있음):
  ① `writeReserveRow`(앱 DB) 는 성공했는데 **`upsertMark` 가 실패**(그때 `log_failed` 경고) → 표식이 옛 이름이거나 없음.
  ② **W-C(2026-12-19) 전에 걸린 옛 예약 줄**은 `app_fields` 에 `reserved_by` 가 없어, 사람이 구글시트에서 예약자를 고치면 **다음 담기가 앱 DB 를 그 값으로 덮습니다** → 이름이 달라짐.
  ③ 영업웹이 풀 때 `deleteMark` 가 실패 → 표식만 남음(이때는 예약자가 `''` 라 어차피 가려짐).

---

## E. 영업웹에 보낼 안내 글 (그대로 복사해 전달)

> **IT 재고 예약에 '업체명'과 '출고예상일'이 생겼습니다 (2026-12-21).**
> **① 읽기 창구 `GET /api/export/it-stock`(`schema: "it-stock/1"`)** — `devices[]` 한 줄에 칸 **두 개가 더해집니다**: `reservedClient`(예약 업체명, 글자. `""` = 안 적었거나 보여 줄 수 없음)·`reservedDue`(출고예상일 `"YYYY-MM-DD"` 또는 `null`). **`schema` 값은 `it-stock/1` 그대로이고 기존 칸은 이름·뜻·차례가 하나도 안 바뀝니다** — 지금 코드를 안 고쳐도 깨지지 않습니다. `reservedDue`(나갈 예정 날)와 기존 `reservedAt`(예약을 건 날)은 **다른 값**이니 섞지 말아 주세요. 기기 상세 창구 `it-device/1` 은 바뀌는 것이 없습니다.
> **② 쓰기 창구 `POST /api/export/it-stock/reserve`(`schema: "it-reserve/1"`)** — 예약을 걸 때(`action: "reserve"`) 본문에 **`client`**(업체명, 60자까지)와 **`due`**(출고예상일 `"YYYY-MM-DD"`, 오늘부터 1년 안)를 **같이 보내실 수 있습니다. 둘 다 선택이라 안 보내도 지금과 똑같이 예약됩니다.** 값을 보냈는데 글자 수나 날짜 꼴이 안 맞으면 `400`(`field: "client"` 또는 `"due"`)로 돌려드립니다. 예약을 풀 때(`action: "release"`)는 두 칸을 보내도 쓰지 않습니다. 성공 응답의 `device` 에도 위 두 칸이 같이 들어갑니다.
> **③ 먼저 알려 주실 것** — 지금 이 창구로 보내시는 본문에 `client` 또는 `due` 라는 **이름을 이미 다른 뜻으로 쓰고 계신지**만 확인 부탁드립니다. 쓰고 계시면 저희가 다른 이름으로 바꾸겠습니다(지금은 모르는 칸이라 조용히 버려지고 있어 문제가 없었습니다).
> **④ 알고 계실 것** — 영업웹에서 **IT 가 건 예약을 푸시면 IT 가 적어 둔 업체명·출고예상일도 같이 없어집니다**(그래서 IT 예약을 풀 때는 확인 창을 띄워 주시고 자동·일괄 풀기는 피해 주세요 — 2026-12-10 부탁 그대로). 같은 기기에 **새로 예약을 거시면** 그 전 업체명·출고예상일은 빈 값으로 덮입니다. 그리고 IT 화면에서 출고예상일만 고친 경우, 창구 응답에는 **최대 1분 뒤**에 반영됩니다(응답을 1분 동안 재사용합니다).

---

## F. 작업 분해 (파일별 · 순서 · 되돌리는 법)

> 두 조각으로 나눠 배포합니다. **조각 1(보여 주기)은 영업웹이 아무것도 안 고쳐도 위험이 0** 이고, **조각 2(받기)만 영업웹 확인이 필요**합니다.

### 조각 1 — 읽기 창구에 싣기 (`SALES_RESERVE_FIELDS = 'read'`)

| # | 파일 | 무엇 | 대략 |
|---|---|---|---|
| F-1 | `lib/stockReserve/types.ts` | 스위치 상수 `SALES_RESERVE_FIELDS`(`SALES_CAN_RELEASE` 바로 아래) · 타입 `ReserveMarkRow = ReserveMarkView & { client: string; due: string }` · `ReserveMarkMap` 값 타입을 `ReserveMarkRow` 로 | +15줄 |
| F-2 | `lib/stockReserve/rules.ts` | 순수 `markNameMatches` · `reserveDueFromMarks` 추가 · `reservedViaOf` 가 `markNameMatches` 를 쓰게(**동작 같음**) | +25줄 |
| F-3 | `lib/stockReserve/store.ts` | `readMarks()` select 4칸 → 6칸 + 칸 없음이면 옛 칸으로 한 번 다시 · `markOf` 가 `client`·`due` 같이(없으면 `''`) | +25줄 |
| F-4 | `lib/stockExport/types.ts` | `StockExportDevice` 에 `reservedClient`·`reservedDue` 두 칸(맨 뒤) + 주석 | +6줄 |
| F-5 | `lib/stockExport/build.ts` | `deviceOf` 가 `reserveDueFromMarks` 로 두 칸 채움 + 머리 주석에 **"임대 업체명(`clientName`)은 계속 안 보냄 / 예약 업체명(`reservedClient`)만 보냄"** 한 줄 | +10줄 |
| F-6 | `lib/stockReserve/apply.ts` | 단계 ⑤ 에서 `mark` 에 `readMark` 가 이미 읽은 업체명·출고일 싣기(3줄) · `completeWrite` 의 `markAfter` 에 `ctx.req.client`·`ctx.req.due`(2줄) · 타입 `ReserveMarkView` → `ReserveMarkRow`(이름만, 6곳). **읽기~쓰기 사이 `await` 추가 0** | +15줄 |
| F-7 | `lib/stockReserve/dueAttach.ts` | `sameName` → `markNameMatches` import(동작 같음) · 인자 이름 `sheetBy` → `reservedBy` · 머리 주석 고치기 | ~5줄 |
| F-8 | 문서 | `CLAUDE.md` 「예약에 업체명·출고예상일 더하기 — 2026-12-18」 절의 **"영업웹 창구에는 안 보냄"·"`it-reserve/1` 그대로" 줄을 고침** + 이 문서 가리키기 · `lib/releases.ts` 맨 위 한 줄 · 설명서 `lib/manual/docs/inventory.ts` 예약 꼭지 한 줄 + `updated` | — |

**diff 0 으로 지킬 파일**: `lib/inventory/sheets.ts` · `lib/inventory/assetStore.ts` · `lib/inventory/config.ts` · `lib/stockExport/serve.ts` · `lib/stockExport/{deviceTypes,deviceBuild,deviceServe}.ts` · `app/api/export/it-stock/route.ts` · `app/api/export/it-stock/reserve/route.ts` · `app/inventoryReserveActions.ts` · `lib/stockReserve/{due,dueSource}.ts` · `components/inventory/*` · `components/InventoryTable.tsx` · `app/globals.css` · `supabase/*`.

**되돌리기**: `SALES_RESERVE_FIELDS = 'off'` 한 줄(두 칸이 늘 `''`·`null` 로 나감 — 칸 자체는 남음. 영업웹이 이미 읽고 있어도 안 깨짐).

### 조각 2 — 쓰기 창구에서 받기 (`SALES_RESERVE_FIELDS = 'on'`)

| # | 파일 | 무엇 | 대략 |
|---|---|---|---|
| F-9 | `lib/stockReserve/due.ts` | `cleanClientName(raw, opts?: { required?: boolean })` — **기본 `true` 라 기존 호출 세 곳 변경 0** | +5줄 |
| F-10 | `lib/stockReserve/rules.ts` | `parseReserveRequest` 의 `if (!sales && action === 'reserve')` → `if (action === 'reserve' && (!sales \|\| SALES_RESERVE_FIELDS === 'on'))`, 업체명 `required: !sales` | ~6줄 |

**되돌리기**: `SALES_RESERVE_FIELDS = 'read'` 한 줄(영업웹이 보낸 두 칸을 다시 조용히 버림 — 예약 자체는 그대로 됨).

### 순서 · 누가

1. **integration-rules '전'** — §검사실 조건(아래) 로 지금 상태 확인(코드 읽기만, 실측 금지).
2. **developer** 조각 1(F-1~F-7) → **qa-checker** → **integration-rules '후'** → 배포 → 영업웹에 §E 안내 글 전달(사용자가).
3. 영업웹 담당이 "③ `client`·`due` 를 다른 뜻으로 안 씁니다" 회신 → **사용자 승인** → **integration-rules '전'** → 조각 2(F-9·F-10) → **qa-checker** → **integration-rules '후'** → 배포.
4. 영업웹이 화면에 칸을 만들어 배포하면 끝(그쪽 몫).

> **sql-review 는 필요 없습니다**(SQL 0). **integration-rules 는 조각마다 전·후 2회** — 영업웹 창구 응답·요청 모양이 바뀌는 작업입니다(2026-12-18 R6 가 "응답 글자까지 그대로"를 요구했는데 이번에 그것을 **일부러 바꾸는 것**이라 조건을 다시 씁니다).

### §검사실 조건 (integration-rules 가 볼 것 — SR1~SR12)

- **SR1** 구글시트 호출 수가 **한 번도 안 늘어남**(예약 걸기 쓰기 2·풀기 1~2 그대로, 창구 읽기 0). `sheets.ts`·`assetStore.ts` **diff 0**.
- **SR2** ★ **C1 불변식** — `readReserveRow`/`readReservationRow` ~ `writeReserveRow`/`writeReservation` 사이에 **새 `await` 0**. 업체명·출고일은 **그 앞**(`readMark`, 단계 ⑤)에서 읽고 **그 뒤**(`upsertMark`)에 묻어감.
- **SR3** Supabase 질의 수 — 읽기 창구 요청당 질의 수가 **안 늘어남**(`readMarks` 한 번의 select 에 칸만 2개). `readDueMarks` 를 `lib/stockExport/**` 에서 **import 하지 않음**(grep 으로 확인).
- **SR4** `it-device/1` 응답 JSON **글자까지 그대로**(`deviceBuild`·`deviceTypes`·`deviceServe` diff 0).
- **SR5** `it-stock/1`·`it-reserve/1` 의 **`schema` 값이 안 바뀌고**, 기존 칸은 **이름·차례·뜻·값이 그대로**. 같은 입력으로 전·후 응답을 떠서 두 칸 말고는 다름 0.
- **SR6** ★ **거짓말 방지** — 표식 이름 ≠ 지금 예약자, 또는 예약자 빈 값, 또는 표식을 못 읽음(`marks === null`)이면 `reservedClient=''`·`reservedDue=null`. 가짜 자료로 Node 시험(네 경우).
- **SR7** `due_by`(사람 이름)·`due_at`·`updated_at`·`note`·`sales_id`·`log_id` 가 **어느 창구에도 안 나감**(응답 JSON 에 그 이름·그 값 없음).
- **SR8** 로그에 업체명·예약자·자산번호·Supabase `message`/`details` **없음**(code·건수·ms 만).
- **SR9** **민감값 시험 고치기** — `2026-12-09-it-stock-export.md` §3-5(문서 292줄)의 "가짜 자산으로 `buildStockExport` → `OO상사` 가 하나도 없음" 시험은 **예약 표식에 업체명을 넣으면 이제 나오는 것이 맞습니다.** 시험을 ⓐ 임대 업체명(`clientName`, 시트 K칸)용 값은 **여전히 없음** ⓑ 예약 업체명은 `reservedClient` 칸에**만** 있음 — 두 갈래로 나눠 다시 적을 것. 키 이름 `clientName` 은 여전히 없어야 함.
- **SR10** 칸 없음(SQL 64 전) 흉내 — `readMarks` 가 옛 4칸으로 한 번 다시 읽고 창구가 **200 으로 정상 응답**(503 이 되면 안 됨).
- **SR11** 영업웹이 `client`·`due` 를 **안 보낼 때** 예약 걸기·풀기 응답이 **예전과 글자까지 같음**(조각 2 뒤에도).
- **SR12** `reserveHistoryMemo` 가 **예정 값이 없으면 예전과 글자까지 같음**(안 건드리지만 회귀로 확인) · works·네이버·카톡·outbox 에 **한 글자도 안 씀**.

### qa-checker 가 볼 것
- `npx tsc --noEmit` · `npm run build`.
- Node 순수 시험: `reserveDueFromMarks`(네 경우) · `markNameMatches`(공백·대소문자) · `parseReserveRequest`(영업웹 걸기에 ⓐ 두 칸 없음 ⓑ 바른 값 ⓒ 61자 ⓓ 어제 날짜 ⓔ `release` 에 값 → 버림 / IT 걸기는 예전 그대로).
- 회귀: IT 재고 리스트 예약 표시·`✎ 고치기`·일괄 예약·`🔒 예약된 것`·`⏰ 출고일 지남` 칩 **변화 0**(화면 파일 diff 0이라 코드로도 확인) · 출고 예정 상자 숫자 변화 0.
- **화면 변화 0 이라 ui-designer 불필요**(PC·핸드폰 폭 재기 생략 — 보고에 "화면 파일 diff 0" 으로 적을 것).

---

## G. 위험 · 알고 갈 것

1. **영업웹이 아직 안 고쳤을 때** — 읽기는 **칸만 늘어** `JSON.parse` 가 그대로 돌아갑니다(안 깨짐). 쓰기는 두 칸을 안 보내니 `''` 로 들어가 **지금과 똑같이** 동작합니다. → **조각 1 은 영업웹 일정과 상관없이 배포해도 됩니다.**
2. ★ **가장 큰 위험 — 영업웹이 `client`·`due` 라는 이름을 이미 다른 뜻으로 보내고 있으면** 조각 2 배포 순간 그 요청이 **400** 이 됩니다(지금은 모르는 칸이라 조용히 버려져 아무 일도 없었음). → **조각 2 는 영업웹 회신 뒤에만.** 회신이 늦으면 `'read'` 로 두고 기다립니다. 만약 쓰고 있다고 하면 이름을 `reserveClient`·`reserveDue` 로 바꾸고 IT 쪽 `app/inventoryReserveActions.ts` 도 같이 고칩니다(+4줄).
3. **IT 와 영업웹이 같은 기기를 동시에** — 바뀌는 것이 **없습니다**(잠금 `it_stock_reserve_log` · 앱 DB 조건부 update 한 문장 · `expectBy` 확인 그대로). 다만 영업웹이 **풀고 바로 다시 걸면** IT 가 적어 둔 업체명·출고일이 `''` 로 덮입니다(S11 — 일부러). 남는 것은 자산 이력 메모 꼬리뿐.
4. **담기(import)가 덮을 가능성** — 표식 표 `it_stock_reserve_marks` 는 **담기가 아예 안 건드립니다**(담기는 `it_stock_assets` 만). 업체명·출고일이 담기 때문에 사라지는 길은 **없습니다.**
   다만 **W-C(2026-12-19) 전에 걸린 옛 예약**은 `app_fields` 에 `reserved_by` 가 없어, 사람이 구글시트 예약자 칸을 고치면 다음 담기가 앱 DB `reserved_by` 를 그 값으로 덮습니다 → 표식 이름과 달라져 **업체명·출고일이 화면·창구에서 가려집니다**(지워지는 건 아님). 고치는 길 = 그 예약을 풀고 다시 걸기. **사람도 그 품목은 시트에서 예약을 고치지 말 것**(이미 CLAUDE.md 에 적힌 규칙).
5. **최대 1분 늦음** — IT 가 `✎` 로 출고일만 고치면 창구의 60초 재사용이 안 깨집니다(§A-4). 영업웹 안내 글에 넣었습니다.
6. **거래처 이름이 영업웹으로 나갑니다** — 2026-12-09 설계 §3-3 "업체명 안 보냄" 규칙에 **예외를 하나 만드는 것**입니다. 다만 그 규칙이 막던 것은 **임대 거래처(`clientName`, 시트 K칸 — 그 기기를 지금 쓰는 고객)** 이고, 이번 것은 **IT·영업이 예약 창에 직접 적은 "어디로 나갈지"** 입니다. 영업웹은 자기 확인서로 이미 아는 이름이라 새로 알게 되는 정보는 거의 없습니다. 로그·오류 글에는 여전히 안 남깁니다(SR8).
7. **영업웹이 `due` 에 지난 날짜·1년 넘는 날짜를 보내면 400** — 안내 글에 적었습니다. 영업웹 화면에서 날짜 고르개의 범위를 오늘~+365일로 막아 달라고 부탁하면 더 깔끔합니다.
8. **기타주변기기** — 2026-12-21 에 앱 DB 길에서 예약 거절이 풀려 영업웹도 걸 수 있습니다. `INVENTORY_DB_WRITE_SCOPES` 에서 `'reserve'` 를 빼면 **다시 409 `not_available`(`reason:'category'`)** 로 돌아갑니다 — 그때 영업웹 화면에 거절이 생기는 것을 기억할 것.
9. **적은 이름은 본인 확인이 아닙니다**(로그인 시험 모드) — 영업웹 쪽은 키로 막히지만, IT 화면은 주소를 알면 누구나 업체명을 적을 수 있습니다(기존 위험 그대로).
10. **`markNameMatches` 를 한 곳으로 모으는 리팩터링** — `reservedViaOf` 가 쓰던 비교를 함수로 뽑는 것뿐이라 동작은 같지만, **`reservedVia` 는 영업웹이 보는 값**이라 Node 로 전·후 결과를 꼭 견줄 것(SR5).

---

## H. 사용자에게 물을 것 (3개 — 추천안 먼저, 쉬운 말)

**Q1. 영업웹에서 예약할 때 업체명을 "꼭 적어야" 하게 할까요?**
- **추천 — 아니요, 비워도 되게 합니다.** 지금 영업웹은 업체명을 보내지 않아요. 우리가 "꼭 적어야 함"으로 만들면 **영업웹이 화면을 고치기 전까지 영업웹 예약이 전부 막힙니다.** 영업웹이 칸을 만든 다음, 꼭 적게 할지는 **영업웹 쪽에서** 정하면 됩니다.
- IT 화면은 지금처럼 **업체명을 꼭 적어야** 합니다(바뀌는 것 없음).
- 다른 안: 영업웹도 꼭 적게 하기 — 영업웹이 화면을 고치고 배포한 **그날에 맞춰** 우리도 같이 켜야 해서 타이밍을 맞추기 어렵습니다.

**Q2. 두 번에 나눠 켜도 될까요?**
- **추천 — 예.** ① 먼저 **"영업웹이 보기만" 하는 것**을 바로 배포합니다(영업웹이 아무것도 안 고쳐도 안 깨지고, IT 가 적어 둔 업체명·출고일이 영업웹에 바로 보입니다). ② 그다음 영업웹 담당자에게 "`client`·`due` 라는 이름을 이미 다른 뜻으로 쓰고 계신가요?"만 확인받고, **"영업웹도 적을 수 있게"** 를 한 줄 커밋으로 켭니다.
- 왜 확인이 필요한가: 지금은 영업웹이 그 이름으로 뭘 보내도 **조용히 버려지고** 있어서 문제가 없었습니다. 우리가 받기 시작하면 값이 이상할 때 거절(오류)이 생깁니다.
- 다른 안: 한 번에 다 켜기 — 거의 괜찮지만, 위 확인을 못 받으면 영업웹 예약이 갑자기 안 될 수 있습니다.

**Q3. 영업웹에서 "출고예상일만 고치기"도 되게 할까요?**(IT 화면의 `✎` 같은 것)
- **추천 — 이번엔 안 합니다.** 영업웹은 이미 예약을 **풀 수 있으니**, 날짜가 바뀌면 **풀고 다시 걸면** 됩니다. "고치기"를 열려면 창구에 길을 하나 더 만들어야 하고, 영업웹이 지금 읽는 응답 모양도 손봐야 해서 깨질 자리가 늘어납니다.
- 다른 안: 나중에 따로 만들기(그때는 `POST …/reserve/due` 라는 **별도 주소**로 — 지금 쓰는 예약 주소에 새 동작을 끼워 넣지 않는 쪽을 추천).

---

## 하지 않을 것 (범위 밖)

- 기기 상세 창구 `it-device/1` 에 예약 칸 더하기(**더하지 말 것** — 그 창구는 예약을 아예 안 보냄).
- 영업웹이 **출고예상일만 고치기**(§C · Q3) · 영업웹이 예약 기록을 보는 창구.
- `reservedDueBy`·`reservedDueAt`(누가·언제 고쳤나) 내보내기 — 사람 이름.
- "출고일 지남" 같은 **계산한 값** 내보내기(날짜만 보내고 영업웹이 셈).
- 구글시트에 업체명·출고일 칸 만들기(2026-12-18 D1 그대로 — 그리고 2026-12-20 에 IT재고 시트 쓰기 길이 사실상 0 이 됐습니다).
- 예약 기한·자동 풀기·알림(카톡) · `OUTBOUND_CLEAR_RESERVATION` 켜기(**false 그대로**).
- IT 화면 고치기(**화면 파일 diff 0** — 영업웹이 보낸 업체명·출고일은 지금 화면이 **이미** 그대로 보여 줍니다).
- 영업웹 화면 만들기(영업웹 몫).
