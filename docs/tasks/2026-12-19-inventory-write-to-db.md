# IT 재고 ③단계 — 쓰기를 앱 DB 로 (2026-12-19 · 지금 기준으로 다시 쓴 설계)

2026-12-19 기획실(도면우) 설계안 — **조사·설계만. 코드 변경 0.**

> **이 문서는 `docs/tasks/2026-12-16-inventory-leave-sheets.md` 를 대체하지 않습니다.**
> 그 문서의 **§6-③ 과 §7-③(③단계 부분)만** 지금 코드 기준으로 다시 씁니다.
> §1·§3(시트에만 있는 계산)·§4(바깥 연결)·§5(표)·§10(바꾸지 말 것)은 **그대로 살아 있습니다.**
> ②단계의 결정(R1~R15)은 `docs/tasks/2026-12-17-inventory-read-from-db.md`, 실제로 한 일은 CLAUDE.md
> `### ②단계 M0` ~ `### ②단계 M3-A` 다섯 소절이 기준입니다.

사용자: **"③ 시작"**(2026-12-19).
바탕이 되는 사용자 결정(2026-12-18): **"구글시트는 연동을 끊을거야"** · **"시트에 있는 업체명·종료일은 … 필요없어"** · **"영업쪽 시트가 연결되어있으면 그건 우선 놔두고 it재고 시트부터 끊어"**.

> **작은 일 아님.** 쓰기 입구 8개 · 그 입구를 부르는 곳 20곳 남짓 · 영업웹 창구 3개 · 운영 재고 약 2,900줄.
> **여덟 조각(W-A ~ W-H)** 으로 나눕니다. 조각마다 **그것만 해도 쓸모가 있고**, **한 줄로 되돌릴 수 있게** 설계했습니다.

---

## 0. 결정 표 — 본문보다 **이 표가 우선**

| # | 결정 | 까닭 |
|---|---|---|
| **W1** | **③은 "양쪽에 쓰기"를 새로 만드는 일이 아니라 `방향을 뒤집는` 일이다.** 지금은 `시트 쓰기 → write-through → 앱 DB`. ③은 `앱 DB 쓰기 → (시트 안 씀)`. | 2026-12-18 M3-A 로 `lib/inventory/writeThrough.ts` 가 이미 있습니다. 12-16 설계 §6-③ 에는 이 전제가 없었습니다 |
| **W2** | **쪼갤 수 있다. 다만 쪼개는 단위는 "쓰기 입구 하나"가 아니라 「담기 칸 주인(ownership) → 영업웹 창구 → 입구 하나씩」이다.** 담기 주인 규칙 없이 입구부터 뒤집으면 **10분 뒤 담기가 조용히 되돌립니다**(§3-1 ①) | 조용히 틀어지는 것이 가장 위험 |
| **W3** | **칸 주인은 줄마다 칸 이름으로 적는다** — `it_stock_assets.app_fields text[]`. 담기는 **그 칸만 빼고** 시트 값으로 덮는다. | 전환기에는 한 줄 안에서 「예약은 앱 원본 · 위치는 아직 시트 원본」이 섞입니다. 줄 단위 주인으로는 못 가릅니다 |
| **W4** | **시트 거울(앱 DB → 시트)은 만들지 않는다.** 대신 ⓐ 칸 주인 ⓑ 영업웹 창구를 ③ 맨 앞에서 앱 DB 로 ⓒ 입구마다 스위치. | §3-3. 거울은 ④에서 바로 버릴 코드이고, "반쯤 간 상태"라는 새 실패 모드와 `mirror_state` 6가지·🔁 다시 적기·"못 적은 기록 n" 띠를 통째로 데려옵니다(오버홀에서 겪음) |
| **W5** | **영업웹 창구 셋은 ③ 범위 밖이 아니다 — 맨 앞 조각(W-B)이다.** 거울을 안 만들면 시트가 낡는 순간 `it-stock/1`·`it-device/1` 숫자가 틀어지고, 예약은 **두 원본**이 됩니다. | §6. 창구 **응답 칸·약속(schema)은 한 글자도 안 바뀝니다** — 읽는 곳만 바뀝니다 |
| **W6** | 앱이 계산해야 하는 시트 수식 칸은 **넷뿐** — 구분(A) · 품목(G·sub_item) · 모니터 사양(B) · 화면크기(인치). | §3-2. 구분은 `writeThrough.mirrorGubun` 이 이미 절반 하고 있습니다 |
| **W7** | **VGA(C)는 채우지 않는다** — `Asset` 에 칸이 없고 `dbAsset.ts`·`STOCK_READ_SETS` 어디서도 안 읽습니다(시트 A 수식 사본 `gubunFromLabel` 은 사양 글자에서 바로 계산). | 안 읽는 값을 계산해 두면 "맞는지 아무도 모르는 값"이 됩니다 |
| **W8** | **업체명(K)·종료일(L)은 버린다**(사용자 2026-12-18). 화면 두 곳만 고침 — `components/AssetDetailModal.tsx` 두 줄 · `components/pcLifecycle/DeviceTable.tsx` 거래처 칸. | 그 두 칸을 보여 주는 곳은 이 둘뿐이고, 같은 상세 창 아래 `임대·청구` 칸이 **works 실시간**으로 업체·상태·기간을 이미 보여 줍니다 |
| **W9** | **용도구분(Z)은 사람이 적는 칸**으로 옮긴다(수식 규칙을 모름). 지금 값은 이미 담겨 있어 앱이 안 쓰면 안 변합니다 — **앱이 만든 새 모니터 줄만 빔.** | — |
| **W10** | **오버홀 상세(O~Y)는 앱 DB `it_overhaul_specs` 에서 덧입힌다** — 다만 **쓰기와 분리된 읽기 작업**(W-B2)이고, **기기 상세 창 한 대만**. ★ `store.oursOnly()` 불변식 F 를 반드시 거칠 것. | 2026-12-16 거울을 끈 뒤로 시트 O~Y 가 멈춰 있습니다. 영업웹 `it-device/1` 은 이미 앱 DB 를 보고 있어서 **우리 화면과 영업웹이 같아집니다** |
| **W11** | **새 SQL = 순서표 `67번`**(`supabase/README.md` 마지막이 66). 12-16 설계가 적은 "54번 블록 B"는 **폐기**(54는 `it_ai_outlooks` 가 씀). | — |
| **W12** | SQL 67번이 하는 일은 **셋뿐** — ⓐ `app_fields text[]`(칸 주인) ⓑ `sheet_row` 를 **null 허용**(앱이 만든 줄) ⓒ `app_deleted_at`(앱에서 지운 줄 — 담기가 되살리지 않게). **`asset_id` 유일 색인은 ③에서 걸지 않는다**(W13). | ⓑⓒ 가 없으면 §3-1 ④⑤ 사고가 납니다 |
| **W13** | **겹친 자산번호(12-17 실측 12건)는 ③ 첫 쓰기 조각 전에 0 으로.** 막는 것은 **③에서는 앱 쓰기 길에서만**(DB 유일 색인은 **④에서**). | 지금 DB 유일을 걸면 사람이 시트에 겹친 번호를 넣는 순간 담기가 그 줄에서 23505 로 걸립니다(담기는 ④까지 살아 있어야 함) |
| **W14** | **되돌리기는 두 겹** — ⓐ `INVENTORY_WRITE_SOURCE = 'sheets'` 한 줄(전부) ⓑ `INVENTORY_DB_WRITE_SCOPES` 에서 **그 입구 이름만** 빼기. ②의 읽기 스위치와 **같은 모양**. | 읽기와 같은 모양이라야 사람이 헷갈리지 않습니다 |
| **W15** | **쓰기 입구를 뒤집을 때는 그 입구가 「쓰기 판단에 쓰는 읽기」(②가 미룬 M4)를 같은 조각에서 같이 옮긴다.** | 읽기만 먼저 옮기면 **쓰기용 줄 번호 색인(`getCache`)이 안 갱신**되어 구글 읽기가 오히려 늘어납니다(②설계 2-1 ③). 쓰기까지 같이 옮기면 색인 자체가 필요 없어집니다 |
| **W16** | 입구 차례는 **터져도 피해가 작은 것부터** — 예약 → 사양 → 줄 수정(위치·비고) → 새 줄·품목 바꾸기·지우기 → 자산번호 바꾸기. | §4 |
| **W17** | **진짜 삭제 없음은 그대로** — 앱에서 지우기 = `removed_at`(+ `app_deleted_at`). `service_role` 에 delete 권한을 주지 않습니다. | SQL 57번 머리 주석 그대로 |
| **W18** | **상태(status)는 계속 저장하지 않는다** — 위치 + 비고로 매번 계산(`lib/inventory/status.ts`). 사양등급·CPU 종류·새기기·악성·저장용량도 같음. | 저장하면 두 곳이 어긋납니다 |
| **W19** | **③에서 새 칸·새 기능을 만들지 않는다**(사양 6칸 구조화·일괄 수정·되돌리기 기록 …). 전부 ④ 뒤. | 앱에만 있는 칸이 생기면 **시트로 못 돌아갑니다**(§3-4) |
| **W20** | **integration-rules 는 "시트 쓰기가 사라지는" 조각마다 전·후 2회**(W-C·W-D·W-E·W-F·W-G). 영업웹 창구를 옮기는 W-B 도 전·후. W-A 는 쓰기 0 이라 불필요. | — |

---

## 0-2. 사용자에게 물을 것 — **쉬운 말, 추천안 먼저** (모아서 한 번에)

| # | 물음 | 추천안(이대로면 "추천대로"라고만 답해 주세요) | 왜 묻나 |
|---|---|---|---|
| **Q1** | **IT재고 구글시트 5탭을 사람이 직접 고치는 분이 IT 밖에도 있나요?** 있다면 누구인가요? | **IT팀만이면 ③ 첫 조각(예약) 배포하는 날부터 "시트에서 고치지 말고 앱에서"로 바꿉니다.** IT 밖에 있으면 그분들께 먼저 알리고, 그동안은 ③을 시작하지 않습니다 | ③ 첫 조각부터 **앱에서 바꾼 값이 시트에 안 적힙니다.** 시트를 보고 일하는 분이 있으면 낡은 값으로 일하게 됩니다 |
| **Q2** | **영업웹 담당자에게 미리 알려도 될까요?** | **예 — W-B 배포 전에 한 번.** 알릴 내용은 두 줄뿐입니다 ⓐ IT 재고 숫자가 **최대 10분 늦을 수 있음** ⓑ **칸 이름·약속(`it-stock/1`·`it-device/1`·`it-reserve/1`)은 그대로라 영업웹 코드는 안 고쳐도 됨** | 숫자가 달라 보이면 영업이 먼저 놀랍니다 |
| **Q3** | **자산번호가 겹친 12대를 먼저 고쳐 주실 수 있나요?** | **예 — ③ 첫 쓰기 조각 전에.** 목록은 제가 뽑아 드리고, 고치는 길은 기기 상세 창의 `🔢 자산번호 바꾸기` 입니다(한 대씩) | 겹친 번호가 남아 있으면 "앱에서 고쳤는데 다른 기기가 바뀌는" 사고의 씨앗입니다 |
| **Q4** | **앱에서 바꾼 값을 구글시트에도 계속 같이 적을까요?** | **아니요 — 안 적는 쪽을 추천합니다.** 같이 적게 만들면 코드가 한 벌 더 늘고(그리고 끝나면 바로 버립니다), "앱은 바뀌었는데 시트는 안 바뀐 줄"이라는 새 고장이 생깁니다. 대신 **입구를 하나씩** 뒤집어서, 문제가 생기면 그 입구만 한 줄로 되돌립니다 | 12-16 설계는 "거울을 만든다"였는데, 그 뒤 사용자께서 "시트 연동 끊어"라고 하셔서 다시 여쭙니다 |
| **Q5** | **모니터 '용도구분'(`2.사무용` 같은 글자)은 앞으로 누가 적나요?** | **앱 수정 창에 칸 하나를 만들어 사람이 고릅니다.** 지금 있는 값은 그대로 남고, **앞으로 새로 만드는 모니터 줄만** 비어 있게 됩니다 | 시트 수식 규칙이 저장소 어디에도 없습니다. 짐작으로 만들면 틀립니다 |
| **Q6** | **12-16 에 멈춘 「기기 상세 사양」(OS·CPU·메모리 …)을 되살릴까요?** | **예.** 앱 DB 의 오버홀 기록에서 바로 읽어 기기 상세 창에 보여 줍니다 — **영업웹 기기 상세와 값이 같아집니다**(지금은 영업웹에만 보입니다) | 지금 IT 화면 상세 창의 그 칸들은 12-16 부터 **새 기록이 안 붙습니다** |
| **Q7** | **앱에서 기기를 "지우면"** 어떻게 할까요? | **지금처럼 목록에서만 빼고 기록은 남깁니다**(진짜 삭제 없음). 잘못 지웠으면 되살릴 수 있게 | 시트에서는 줄이 통째로 사라져 되돌릴 수 없었습니다 |

보너스(답 없어도 진행 가능):
**Q8** 시트 `노트북 E 발매일`·`모니터 C 높이변경` 칸은 앱이 **읽지도 쓰지도 않습니다**. 추천: **옮기지 않고 버림**(12-15 실측 — 높이변경은 1,622줄 중 1,585줄이 빈칸이고 값도 `X`·`가능`·`O` 로 제각각).

---

## 1. 한 줄 목표 · 쓰는 사람

- **목표**: IT 재고의 **쓰기를 구글시트에서 앱 DB(Supabase 서울)로 옮긴다.** 읽기는 ②에서 이미 12곳이 앱 DB 입니다. ③이 끝나면 **IT재고 시트 5탭은 아무도 안 쓰는 얼어붙은 사본**이 되고, ④는 "보기 전용으로 바꾸고 안내 붙이기" 한 번으로 끝납니다.
- **쓰는 사람**: IT팀원 **PC**(수정 창·사양 바꾸기·예약·입고완료·자산번호 바꾸기) + 창고·현장 **핸드폰**(실재고 조사·반출 회수·출고 준비 재고 반영). **화면은 하나도 안 바뀝니다** — "어디에 쓰는지"만 바뀝니다.
- **③이 끝나면 생기는 것**(단계 그 자체의 쓸모):
  - ⓐ **구글시트 분당 60회 한도에서 풀림** — 실재고 조사·반출 회수(97대)·입고완료·오버홀이 서로 한도를 뺏던 일이 사라집니다.
  - ⓑ **쓰기가 거의 즉시** — 기기 한 대에 시트 읽기 1 + 쓰기 1~2(수백 ms~수 초) → DB 한 번(수십 ms). 반출 회수 97대에 "12대마다 3초 쉼"이 필요 없어집니다.
  - ⓒ **겹친 자산번호를 앱이 막음**(지금은 시트 색인으로 1분 창 안에서만 막힙니다).
  - ⓓ **"쓰기가 실패해서 일이 막히는" 일이 사라짐** — 429(한도)·수식 칸·줄 밀림 같은 시트 고유의 거절이 없어집니다.
  - ⓔ ④(시트 끄기)가 **스위치 한 줄**이 됩니다.

---

## 2. 12-16 설계와 지금이 다른 점 — **이것 때문에 다시 씁니다**

| # | 12-16 설계는 | 2026-12-19 지금은 |
|---|---|---|
| 1 | "③에서 앱 DB 쓰기 + 거울을 **새로** 만든다" | **`lib/inventory/writeThrough.ts` 가 이미 있음**(M3-A) — 시트에 쓴 뒤 앱 DB 에 같이 적습니다. 즉 ③은 **방향 뒤집기**(W1) |
| 2 | "읽기는 ②에서 네 함수 속을 바꾼다" | **읽기 입구 `lib/inventory/readSource.ts readInventoryAssets` 한 곳**으로 모였고, `INVENTORY_DB_SCOPES` 에 **12곳**이 들어 있습니다. `lib/inventory/sheets.ts` 는 읽기 쪽이 **한 글자도 안 바뀐 채** 그대로입니다 |
| 3 | "구분(A)은 ③에서 앱이 계산" | **이미 절반 돌고 있음** — `writeThrough.mirrorGubun` 이 사양(B)을 쓸 때 `gubunRule.gubunFromLabel` 로 구분만 계산해 앱 DB 에 적습니다(모니터 사양·인치·품목·업체명·종료일·오버홀 펼침은 아직 담기가 시트에서 가져옴) |
| 4 | "SQL 54번 블록 B" | **54는 이미 `it_ai_outlooks` 가 씀.** 새 번호는 **67**(README 마지막 66) |
| 5 | "업체명·종료일은 works 에서 읽는다(Q2 — 시트 수식을 받아야 함)" | **사용자가 2026-12-18 에 버리기로 함** — 막는 돌이 사라졌습니다(W8) |
| 6 | "영업웹 창구는 ②에서 읽는 곳만 바꾼다" | ②에서 **안 건드렸습니다**(`lib/stockExport/*` diff 0). 그래서 **③의 맨 앞 조각**이 됩니다(W5·§6) |
| 7 | "자산번호 겹침은 ③ 때 정한다" | **12-17 실측 12건**이 남아 있고, ②설계 Q4 가 "③ 전에 0" 으로 못 박았습니다(W13) |

---

## 3. 물으신 것에 대한 답

### 3-1. ③을 쪼갤 수 있나 — 두 방향이 **공존**하면 무엇이 깨지나

쪼갤 수 있습니다. **다만 아래 여섯 가지를 먼저 막아야** 입구를 하나씩 뒤집는 것이 안전해집니다.

| # | 공존하면 깨지는 것 | 왜 | 어느 조각에서 막나 |
|---|---|---|---|
| ① | **담기가 조용히 되돌림** — 입구 A 가 앱 DB 에만 썼는데, 10분 뒤 담기가 그 줄 지문이 다르다고 **시트 값으로 모든 값 칸을 덮음** | `importFromSheets` 는 지문이 다른 줄을 `upsertStockAssets` 로 **값 칸 전부** 다시 씁니다(`assetPayload`) | **W-A3 칸 주인**(`app_fields`) — 담기가 그 칸만 빼고 덮음 |
| ② | **영업웹 숫자가 낡음** — `it-stock/1`(위치·상태·새기기·예약자)·`it-device/1`(사양) 이 아직 구글시트를 읽음 | `lib/stockExport/serve.ts:87`·`deviceServe.ts:97` 이 `listAllAssets()` | **W-B** — 창구 둘을 앱 DB 읽기로(응답 모양 그대로) |
| ③ | **예약이 두 원본** — 영업웹은 `it-reserve/1` 로 **시트 예약 칸**에 쓰고, IT 는 앱 DB 에 씀 → 서로 못 보고 덮음 | 쓰기 길은 `lib/stockReserve/apply.ts applyReservation` 한 곳이지만, 그 안이 `readReservationRow`·`writeReservation`(시트) | **W-C** — 그 한 길을 **IT·영업웹 같이** 뒤집음 |
| ④ | **앱이 만든 줄이 다음 담기에 "사라진 줄"로 찍힘** | `assetStore.markRemovedStockAssets` 는 살아 있는 줄 중 **이번 시트에서 안 보인 줄**에 `removed_at` 을 찍습니다. 앱이 만든 줄은 시트에 없으니 **무조건 걸립니다** | **W-F** 전에 SQL 67 ⓑ + 담기가 `source='app'`·`sheet_row is null` 줄을 **쓸어내기 대상에서 뺌** |
| ⑤ | **앱에서 지운 줄이 다음 담기에 되살아남** | 시트에는 그 줄이 그대로 있으므로 담기가 `removed_at: null` 로 upsert 합니다 | **W-F** — SQL 67 ⓒ `app_deleted_at` + 담기가 건너뜀 |
| ⑥ | **쓰기용 줄 번호 색인이 안 갱신되어 구글 읽기가 오히려 늘어남** | `getCache`·`rowOf` 는 `listAllAssets` 를 부를 때 덤으로 갱신됩니다. 읽기를 앱 DB 로 옮기면 그 덤이 사라져 `updateAssetInSheet` 가 색인을 새로 만듭니다 | **W15** — 입구마다 **읽기와 쓰기를 같은 조각에서** 옮김(쓰기가 앱 DB 로 가면 색인 자체가 필요 없어짐) |

**그래서 최소 단위는 "쓰기 입구 하나"가 아니라 이렇게 됩니다:**

```
W-A (준비 — 쓰기 0, 화면 변화 0)      칸 주인 + 계산 한 곳 + 대조 근거
   ↓
W-B (영업웹 창구 — 읽기만)            it-stock/1 · it-device/1 을 앱 DB 로
   ↓
W-C ~ W-G (입구 하나씩 뒤집기)        예약 → 사양 → 줄 수정 → 새 줄·지우기 → 자산번호
   ↓
W-H (④ 시트 끄기)
```

**칸 주인(`app_fields`)이 왜 "줄 단위"가 아니라 "칸 단위"여야 하나** — 전환기에는 한 줄 안에서
`예약 두 칸은 앱이 원본 · 위치·비고는 아직 시트가 원본` 이 섞입니다.
줄 단위로 "이 줄은 앱 것"이라고 하면, 예약을 건 기기의 **위치 변경이 앱에 안 들어옵니다.**

---

### 3-2. 계산 칸 — 어디까지 앱이 채우나

| 시트 칸 | 지금 값이 어디서 | ③에서 | 메모 |
|---|---|---|---|
| **A 구분**(노트북·데스크탑) | 시트 수식 | ✅ **앱이 계산** | `lib/inventory/gubunRule.ts gubunFromLabel` — 2026-12-03 두 탭 **1,169줄 전부 같음** 실측. `writeThrough.mirrorGubun` 이 이미 쓰고 있음 |
| **C VGA** | 시트 수식 | ❌ **안 채움**(W7) | `Asset` 에 칸이 없고 `dbAsset.ts`·`STOCK_READ_SETS`·영업웹 어디서도 안 읽습니다. 칸(`it_stock_assets.vga`)은 비어 있는 채로 둡니다 |
| **G 품목** | 시트 수식 `=탭 이름` | ✅ **= `category`** | `sub_item` 은 **기타주변기기일 때만** 뜻이 있음(`dbAsset.ts SUB_ITEM_CATEGORIES`). 다른 탭은 품목 이름을 그대로 넣으면 지금과 같음 |
| **노트북 D · 모니터 A 화면크기** | 시트 수식 — 모델명으로 '품목항목' 탭에서 인치 찾기 | ✅ **앱이 계산** | 사본 `it_stock_model_screen` 이 **이미 담겨 있음**(SQL 57). 찾기 규칙은 `lib/inventory/itemCatalog.ts sheetMatchKey`(소문자) — **사본 금지, import 할 것**. 표에 없는 새 모델은 **지금도 빈칸** |
| **모니터 B 사양** | 시트 수식 `=제조사(I) & " " & 화면크기(A)` | ✅ **앱이 계산**(한 줄) | 커브드·높이조절 같은 부가기능 글자는 사람이 **제조사 칸**에 적어 둔 것이라 그대로 따라옵니다(`lib/inventory/assetWhat.ts MONITOR_FEATURES`) |
| **K 업체명 · L 종료일** | 시트 XLOOKUP(멈춘 '임대리스트' 탭) | ❌ **버림**(W8 · 사용자 2026-12-18) | 보여 주는 곳 둘만 고침 — `AssetDetailModal` 두 줄(바로 아래 `임대·청구` 칸이 works 실시간으로 이미 보여 줌) · `pcLifecycle/DeviceTable`(그 화면은 이미 works 를 직접 읽음). **앱 DB `client_name`·`end_date` 는 갱신이 멈춘 옛값이 되므로 화면에서 쓰지 말 것** |
| **O 오버홀날짜 + P~Y 상세** | 시트 IMPORTRANGE — **2026-12-16 부터 멈춤** | 🔁 **앱 DB 에서 덧입힘**(W10) | `lib/overhaulSpec/store.ts readOverhaulLatestForExport` 와 **같은 길**(영업웹 `it-device/1` 이 이미 그렇게 함). ★ **`oursOnly()` 불변식 F** 를 반드시 거칠 것 — 안 지키면 남의 기기 사양이 영업웹으로 나갑니다. **기기 상세 창 한 대만**(목록 2,900줄에 붙이면 전송량이 뜁니다) |
| **Z 용도구분**(모니터) | 시트 수식 — 규칙 모름 | 🙋 **사람이 적는 칸**(W9 · Q5) | 지금 값은 담겨 있고 앱이 안 쓰면 안 변합니다. **앱이 만든 새 모니터 줄만** 빔 |
| **D 구입처 · E 매입가** | 값 — 앱이 한 번도 안 씀 | ❌ 그대로 | 앱 DB 원본은 이미 `it_asset_purchase_info`(2026-12-15)가 화면에서 덧입힘 |
| **AA 예약자 · AB 예약일** | 값 — `writeReservation` 이 씀 | ✅ **앱 DB 칸으로**(W-C) | 표식(누가·어디서·업체명·출고예상일)은 이미 `it_stock_reserve_marks` |
| **상태** | 칸이 없음 — 위치로 판정 | ✅ **계속 계산**(W18) | — |
| **노트북 E 발매일 · 모니터 C 높이변경** | 값 — 앱이 안 읽고 안 씀 | ❌ 버림(Q8) | `extra` jsonb 자리가 있지만 ①에서도 비어 있음 |

**정리 — ③에서 앱이 새로 계산해야 하는 것은 네 개(구분·품목·모니터 사양·인치)뿐이고, 그중 구분은 절반 되어 있습니다.**
**중요**: 이 계산은 **앱이 새로 만들거나 값을 바꾼 줄에만** 필요합니다. 이미 있는 2,900줄은 시트가 계산한 값이 앱 DB 에 들어 있습니다.

> **계산 한 곳 = 새 순수 파일 `lib/inventory/derive.ts`**(import 0 — 순수 함수만 끌어옴, Node 로 바로 시험).
> `gubunRule`·`itemCatalog.sheetMatchKey`·`assetWhat` 을 **import** 합니다 — **사본 금지.**

---

### 3-3. 거울(앱 DB → 시트)을 꼭 만들어야 하나 — **아니요(W4)**

| | **(가) 거울을 만든다**(12-16 설계) | **(나) 안 만든다**(추천) |
|---|---|---|
| 하는 일 | 앱 DB 에 쓴 뒤 `after()` 로 시트에 따라 적음(오버홀 `sheetMirror.ts` 방식) | 앱 DB 에만 씀. 그 입구가 쓰던 시트 칸은 그날부터 낡음 |
| 새로 쓰는 코드 | 거울 1벌(~300줄) + `mirror_state` 6가지 + `mirror_written` + `🔁 시트에 다시 적기` + "못 적은 기록 n" 띠 + 5분 뒤 재확인 | **0** |
| 새 고장 모드 | **"앱은 바뀌었는데 시트는 안 바뀐 줄"** · 응답을 못 받아 `writing` 으로 굳은 줄 · 켜기 전에 만든 줄이 `off` 로 **영영 안 붙음**(오버홀에서 실제로 겪음) | 없음 |
| 영업웹 창구 | **손 안 댐**(시트가 계속 맞음) | **W-B 에서 앱 DB 로 옮겨야 함**(§6) |
| 사람이 시트를 열어 보면 | 맞는 값 | **낡은 값** → Q1(보기 전용 + 1행 안내)이 ③ 시작과 **같이** 와야 함 |
| 되돌리기(`'sheets'`) | 잃는 것 0 | **그 입구만 되돌림 → 그다음부터 다시 시트에 씀.** 앱 DB 값은 `app_fields` 때문에 담기가 안 덮으므로 **화면은 안 깨짐.** 다만 **되돌린 시점 이전에 앱에서만 바뀐 값은 시트에 없음**(시트를 다시 "원본"으로 쓸 수는 없음) |
| ④ 때 | 거울 코드를 버림 | 버릴 것 없음 |

**판단 — (나)가 더 단순하고 더 안전합니다.** 까닭 셋:

1. **거울은 ④에서 바로 버릴 코드**인데, 그동안 integration-rules 부담을 **두 배**로 만듭니다(지금 길 + 거울 길 둘 다 시트에 씀).
2. 거울이 데려오는 "반쯤 간 상태"는 **사람이 손으로 수습해야 하는 새 일거리**입니다. 오버홀에서 이미 겪었고, 지금도 `mirror_state='off'` 로 굳은 줄이 남아 있습니다.
3. **되돌리기의 실제 안전은 거울이 아니라 `app_fields`(칸 주인)가 줍니다** — 되돌려도 **화면 값이 조용히 바뀌지 않는 것**이 핵심이고, 그건 칸 주인이 보장합니다. 거울이 더 지켜 주는 것은 "시트를 다시 원본으로 삼을 수 있음" 하나뿐인데, 사용자는 이미 **"시트 연동 끊어"** 라고 결정했습니다.

**(나)의 대가 — 반드시 사용자 승인**: ③ 첫 조각부터 **시트가 낡기 시작**합니다 → **Q1**(시트 보기 전용·공지)을 ③ 시작과 같이. 그리고 **영업웹 창구 둘을 W-B 에서 먼저** 옮겨야 합니다(§6).

---

### 3-4. 되돌릴 수 없게 되는 지점은 어디인가

| 선 | 어느 조각 | 넘으면 | 그 전에 할 것 |
|---|---|---|---|
| 🟡 **시트가 낡기 시작** | **W-C**(첫 쓰기 입구) | 되돌리면 그다음부터는 다시 시트에 쓰지만, **그 사이 앱에서만 바뀐 값은 시트에 안 돌아감** → 시트를 다시 "원본"으로 삼을 수 없음. 화면은 안 깨짐 | Q1 공지 · W-B(영업웹) 완료 |
| 🟡 **담기가 그 칸을 더 이상 안 가져옴** | **W-A3 + 입구마다** | 사람이 시트에서 그 칸을 고쳐도 앱에 안 들어옴 | Q1 공지 |
| 🔴 **앱이 만든 기기가 시트에 없음** | **W-F**(새 줄 만들기) | `INVENTORY_WRITE_SOURCE='sheets'` 로 되돌려도 **그 기기는 시트에 영영 없음.** 시트를 원본으로 되돌리면 **그 기기가 통째로 사라짐** | 그래서 W-F 를 **늦게**. W-C~W-E 를 1~2주 써 보고 숫자를 견준 뒤 |
| 🔴 **앱에서 지운 기기가 시트에 남아 있음** | **W-F**(지우기) | 되돌리면 **지운 기기가 되살아남** | SQL 67 ⓒ(`app_deleted_at`) + 담기 건너뛰기 |
| 🔴 **앱 전용 새 칸을 만듦** | — | 시트로 못 돌아감 | **③에서 새 칸을 만들지 않음**(W19) |
| 🔴 **`asset_id` DB 유일 색인** | **W-H(④)** | 겹친 번호가 다시 생기면 담기가 그 줄에서 멈춤 | 겹침 0 확인 뒤, **④에서만**(W13) |
| 🟢 **시트 5탭 보기 전용** | W-H | 권한만 되돌리면 됨(사람 습관은 남음) | — |

**한 줄 요약**: **W-E 까지는 "시트가 며칠치 낡는 것"이 전부이고, W-F(새 줄·지우기)부터가 진짜 외길입니다.**

---

## 4. 조각 목록과 차례

### W-A — 준비 (쓰기 0 · 화면 변화 0 · integration-rules 불필요)

| 조각 | 하는 일 | 되돌리기 |
|---|---|---|
| **A1** | **겹친 자산번호 0 만들기**(12-17 실측 12건) — 목록은 `/inventory-migration` 점검, 고치는 길은 기기 상세 창 `🔢 자산번호 바꾸기`. **사람이 함**(Q3) | — |
| **A2** | **SQL 67번**(§5) — `app_fields` · `sheet_row` null 허용 · `app_deleted_at`. 코드는 **67번 전에도 돌게**(42703/PGRST204 + 칸 이름 판정) | 블록을 안 실행하면 됨 |
| **A3** | **담기 칸 주인** — `importFromSheets` 가 `app_fields` 에 든 칸을 안 덮음 + 앱이 만든 줄(`sheet_row is null`)·앱이 지운 줄(`app_deleted_at`)을 쓸어내기에서 뺌. **지금은 `app_fields` 가 전부 비어 있어 동작 변화 0** | 그 분기를 끄는 상수 한 줄 |
| **A4** | **순수 `lib/inventory/derive.ts`**(구분·품목·모니터 사양·인치) — **아무도 안 부름** | — |
| **A5** | **`/inventory-migration` 에 "앱 계산 ↔ 시트 값" 대조 한 줄** — 구분·모니터 사양·인치가 **몇 줄이나 다른가**. 쓰기 0. ★ ③을 켜도 되는지 판단하는 **유일한 근거** | — |

> A5 가 "다른 줄 0" 을 보여 주기 전에는 **W-C 로 넘어가지 않습니다.**

### W-B — 영업웹 창구 셋을 앱 DB 로 (읽기만 · **integration-rules 전·후 필수** · 영업웹에 먼저 알림)

| 조각 | 하는 일 | 메모 |
|---|---|---|
| **B1** | `lib/stockExport/serve.ts`(`it-stock/1`)가 `listAllAssets()` 대신 `readInventoryAssets('export-stock', { fields: 'list' })` | 쓰는 칸 전부가 `list` 묶음 안에 있음을 확인함(`assetId·brand·category·cpuType·gubunCode·isNew·malicious·model·reservedAt·reservedBy·screen·spec·specLabel·status·subItem`). **60초 사본·`waitLimit`·`Retry-After`·로그·`build.ts` 는 한 글자도 안 바꿈** |
| **B2** | `lib/stockExport/deviceServe.ts`(`it-device/1`) → `fields: 'detail'` + **오버홀 덧입힘**(W10 · Q6) | `deviceBuild.ts` 가 `os·cpu·motherboard·memory·gpu·ssd·hdd·caseName·power·overhaulDate·serialNo·history` 를 읽으므로 **`detail` 묶음이어야** 합니다. `deviceBuild.ts`·`deviceTypes.ts` diff 0 |
| **B3** | 같은 덧입힘을 **IT 기기 상세 창**에도(Q6) — `components/AssetDetailModal.tsx` 가 그 한 대만 따로 읽음 + **업체명·종료일 두 줄 지움**(W8) | 목록(`/`)에는 안 붙임(전송량) |

**되돌리기** = `INVENTORY_DB_SCOPES` 에서 `export-stock`·`export-device` 두 이름 빼기.
**영업웹에 알릴 것**(Q2): ⓐ 숫자가 최대 10분 늦을 수 있음 ⓑ 칸·약속은 그대로 ⓒ 기기 상세 사양의 `specStatus:'none'` 이 **줄어듦**.

### W-C — 예약을 앱 DB 로 (**첫 쓰기 조각** · integration-rules 전·후 필수 · **사용자 승인**)

- `lib/stockReserve/apply.ts applyReservation` **한 길 그대로** 두고, 그 안 `readReservationRow`(:475)·`writeReservation`(:518)만 앱 DB 길로.
- **잠금(`it_stock_reserve_log`)·표식(`it_stock_reserve_marks`)·`planReservation`·`rules.sameReserver`·`reserveHistoryMemo`·응답 `it-reserve/1` 은 한 줄도 안 바꿈.**
- ★ **C1(읽기~쓰기 사이 await 금지)은 앱 DB 에서 더 강해집니다** — "방금 읽은 예약자와 같을 때만" 을 **한 문장 조건부 update**(`.eq('reserved_by', 본 값)`)로 만들 수 있어, 틈 자체가 사라집니다. 다만 **그 뜻을 바꾸지 말 것**(걸기는 예약자가 비었을 때만 · 풀기는 `expectBy` 가 같을 때만).
- `app_fields` 에 `reserved_by`·`reserved_at` 추가.
- **왜 첫 입구인가**: 칸이 둘뿐 · 쓰기 길이 **한 곳** · 자산 이력에 안 남김 · 영업웹은 W-B 에서 이미 앱 DB 라 안 틀어짐 · 잘못돼도 "예약이 안 보임" 정도로 **기기 자체가 안 다침**.
- **시험**: 기기 1대로 걸기 → 영업웹에서 보임 확인 → 영업웹에서 풀기 → IT 화면에서 사라짐 확인 → `✎ 출고예상일 고치기` 그대로인지.

### ★ 2026-12-19 사용자 답 — W-E 착수 조건

W-E 착수 전 검사(연동희)가 **"지금 설계 그대로는 착수 금지"** 를 냈고(★1 줄 밀림 · ★2 자산번호 바꾸기가 앱 비고를 덮음 · ★3 롤백이 한 줄이 아님 · ★4 품목 바꾸기), 사용자에게 모아서 물어 받은 답입니다.

| 물은 것 | 사용자 답(2026-12-19) |
|---|---|
| W-E 를 어떻게 | **읽기(E1)부터 먼저** — 쓰기(E2)는 E1 숫자를 눈으로 견준 뒤 |
| 품목 바꾸기·자산번호 바꾸기를 잠시 막아도 되나 | **막아도 됨** — 둘 다 자주 쓰는 기능이 아님. **P1024 도 그동안은 못 고침**을 알고 고름 |
| IT재고 시트 5탭을 보기 전용으로 | **지금 보기 전용으로** — 사람이 하는 일(공유 설정). 서비스 계정은 편집자로 남길 것 |

**그래서 W-E 는 둘로 나눕니다.**
- **E1(읽기)** — 쓰기 직전 "지금 값"을 읽는 자리 ⓐ~ⓖ 를 `readInventoryAssets`·`findInventoryAssets` 입구로. **쓰기는 0줄** → 되돌리기가 쉬움(scope 하나 빼기). write-through 가 두 곳을 맞춰 두어 `before` 가 어긋나지 않음.
  **`getAssetSpec`(`readAssetSpecFromSheet`)은 E1 범위 밖** — 쓰기와 같이 옮겨야 함(안 옮기면 사양 창이 늘 충돌로 보임).
- **E2(쓰기)** — 아래 넷을 반드시 같이:
  ① **줄 지우기도 앱 DB 로**(★1 (가)) — 시트 줄을 지우면 아래 줄 번호가 밀려 **앱이 쓴 위치·비고가 남의 기기에 붙습니다**(담기는 `(category, sheet_row)` 로 찾고 `asset_id` 는 주인 칸이 아님). `removed_at`+`app_deleted_at` 를 찍으면 시트 줄이 안 밀림.
  ② **담기에 `asset_id` 불일치 방어**(★1 (나)) — 주인 칸이 있는 줄에서 시트 `asset_id` ≠ DB `asset_id` 면 **한 칸도 안 쓰고** `owner_conflict` 로 세어 `/inventory-migration` 에 보여 줌(사람이 시트에서 직접 지운 경우).
  ③ **자산번호 바꾸기 일시 끄기**(★2) — `assetIdChange` 가 시트 비고를 읽어 `noteAssetIdWritten` 으로 DB 에 되적는데 그 함수는 `app_fields` 를 **안 봅니다** → 앱이 쓴 비고가 조용히 사라짐. W-G 에서 품.
  ④ **품목 바꾸기 거절**(★4) — `moveRowToCategory` 는 시트에 새 줄을 만들고 옛 줄을 지움(★1 과 겹침). 거절 문구 + 대안 안내(새로 등록 후 옛 줄 지우기).
- **분기는 `sheets.ts` 가 아니라 새 파일 한 곳**(예: `lib/inventory/rowUpdate.ts`) — `updateInventoryAsset`·`updateInventoryAssetSpec`·`readInventoryAssetSpec` 을 내보내고 호출처 import 를 바꿈. 예약(`apply.ts` 한 곳)과 같은 방식.
- **E2 는 품목별로 켤 수 있음**(유일한 안전한 쪼갬): 기타주변기기(파생 칸 없음) → 모니터(파생 `screen`·`spec_label`) → 노트북·데스크탑(사양·구분). **호출처별로 쪼개면 안 됨** — 한 줄에 두 길이 섞이면 `noteSheetCellWrites` 가 DB 주인 칸을 시트의 낡은 값으로 덮음.
- **`app_fields` 는 첫 쓰기에서 8칸 묶음**: `spec_label`·`gubun_code`·`model`·`brand`·`location`·`serial_no`·`history`·`screen`. 위치·비고는 **둘이 합쳐 상태를 정하므로** 한쪽만 주인이면 담기가 다른 쪽을 되돌려 상태가 뒤바뀝니다.
- **★ 비고(`history`)는 `.trim()` 만** — 가운데 공백·줄바꿈 그대로. `tidySpace` 를 **절대 쓰지 말 것**(`stripNewTag`·`replaceTailInHistory`·`appendTail`·`historySegments`·`SEG_DATE_RE` 가 글자를 그대로 잘라 붙임). `model`·`spec_label` 은 `tidySpace` 를 거침(담기와 같게).
- **자동 `위치 수정` 이력**(`sheets.ts updateRowInPlace` 안)을 **같은 글자·같은 from/to 로** 남길 것 — `lib/assetOutbound.ts` 의 "나간 기기" 집계가 10분 안 짝짓기로 이 줄에 기댑니다. 빠지면 집계가 줄고, 짝이 안 맞으면 한 대를 두 번 셉니다.
- **롤백**(★3): 스위치를 내려도 시트 값은 W-E2 이후 안 바뀐 낡은 값. 쓰기만 되돌리면 `before`(DB 값) ≠ 시트 현재값이라 **늘 `conflict`**. 진짜 되돌리려면 "DB 값을 시트에 한 번 맞춰 쓰는 일회 스크립트"(주인 칸이 있는 줄만, 사용자 승인)가 필요 — **W-E2 부터는 사실상 한 방향**입니다.
### ★ 2026-12-19 범위 수정 — **W-D 는 따로 하지 않습니다. W-E 에 합칩니다**

착수 전 검사(연동희)에서 아래 설계가 **실제 코드와 다름**이 드러났습니다.
- 사양(B)을 시트에 쓰는 길은 `updateAssetSpecInSheet` **하나가 아니라 셋**입니다:
  ① `updateAssetSpecInSheet` ← `app/actions.ts updateAssetSpec`(`✎ 사양 바꾸기`·확인서·`GubunFixList`·오버홀 확인 창)
  ② `updateRowInPlace` 의 사양 갈래 ← `app/actions.ts updateAsset`(기기 **수정 창** 저장)
  ③ `lib/overhaulSpec/apply.ts applyOverhaulStock`(오버홀 사양 넣기 — `updateAssetSpecInSheet` 가 아니라 `updateAssetInSheet` 를 씁니다)
- **①만 옮기면 ②가 깨집니다** — 수정 창은 화면이 가진 값(앱 DB)을 `before` 로 넘기는데 시트는 옛 값이라 `planCellWrites` 가 늘 `conflict` 를 냅니다.
- **셋을 다 옮기되 사양만 떼면** ②③ 은 위치·비고·시리얼도 같이 쓰는 길이라 **한 번 저장이 두 곳(사양은 DB, 위치는 시트)으로 갈라집니다** — 부분 실패가 생깁니다.
→ **사양·위치·비고·모델·제조사·시리얼을 W-E 한 조각에서 같이 옮깁니다.** 아래 W-D 절은 기록으로 남기되 **따로 실행하지 않습니다.**

**W-E 를 켜기 전 전제(연동희 ⓑ — 2026-12-19 끝냄)**: 영업웹 기기 상세 창구 `'export-device'` 를 **먼저** 켤 것. 안 켜면 `deviceServe` 가 구글시트를 읽어 **영업웹 견적에 옛 사양**이 나갑니다(`specLabel`·`brand`·`model`·`status` 는 늘 IT재고 줄). 사양을 고치는 까닭이 대개 견적 정정이라 피해가 큽니다.

**W-E 브리프에 꼭 넣을 것**(착수 전 검사에서):
- 줄은 `id` 로 지정 · `removed_at`·`app_deleted_at` is null · 같은 `asset_id` 2줄 이상이면 거절.
- 한 문장 조건부 update 에 **방금 읽은 원문**(+ `updated_at`)을 걸기 · `app_fields` 를 **같은 문장**에서 · `sheet_fingerprint=''`·`updated_by`.
- `gubun_code` 를 `derive.deriveGubun` 로 **같은 문장에서** 씀 — `dbAsset` 은 `gubun_code` 칸을 **그대로 읽으므로**(계산 안 함) 안 쓰면 새 사양에 옛 구분이 남아 재고 현황판·출고 예정·영업웹 `bucket` 이 갈라집니다.
- **`getAssetSpec` 읽기도 같이 옮길 것** — 안 옮기면 사양 창이 시트의 낡은 값을 `before` 로 잡아 **늘 충돌**로 보입니다.
- `planSpecEdit`·`normalizeSlot` 서버 재검사는 **0줄** · 이력 `specChangeMemo` 글자 그대로(`from/to` 위치·상태 **전부 null**) · `forgetAssetBriefs()` · `revalidatePath('/')` 는 `source==="inventory"` 일 때만.
- 굳은 줄 판정(`rowIsFrozen`)과 경고는 **뺍니다** — 앱 DB 는 늘 계산하는 쪽(W-A 결정 + 사용자 "시트 검증하지 말 것").
- `SpecChangeDialog` 안내 문구("구분은 시트가 알아서…")가 **사실이 아니게 됩니다** — 설명서 `inventory`·`overhaul` 의 '시트' 문구도 같이.
### W-D — 사양(B) 바꾸기 (integration-rules 전·후 · 사용자 승인)

- `sheets.ts updateAssetSpecInSheet`(:1262) → 앱 DB. 구분(A)은 `derive` 가 같이 계산.
- 부르는 곳: `app/actions.ts updateAssetSpec`(✎ 사양 바꾸기 · 확인서 "IT재고도 바꾸기") · `components/inventory/SpecChangeDialog.tsx`.
- 동시 수정 검사 = 지금 `before`(연 때 label) → 앱 DB 에서는 **`updated_at` 조건부 + before 글자 비교 둘 다**.
- 자산 이력 `사양 변경 RAM 16→32`(`specChangeMemo`) **글자 그대로**.
- `app_fields` 에 `spec_label`·`gubun_code`.

### W-E — 이미 있는 줄 수정(위치·비고·모델·제조사·시리얼·화면크기) — **가장 큼**

`sheets.ts updateAssetInSheet`(:998)의 **같은 탭 수정**(`updateRowInPlace` :1016)만. 품목 바꾸기는 W-F.

이 입구 하나에 **여섯 갈래**가 매달려 있습니다 → **읽기(M4)와 쓰기를 같은 조각에서**(W15), 둘로 나눠 배포:

| | 부르는 곳 | 같이 옮길 읽기(②가 미룬 M4) |
|---|---|---|
| ⓐ | `app/actions.ts updateAsset`(수정 창·실재고 위치·🔧 수리요청) | `app/actions.ts:525 getAssetFromSheets` |
| ⓑ | `app/shipment-prep/reportActions.ts:666`(출고 → 위치 `임대중`·비고 꼬리·`새기기` 떼기) | `:380`·`:434`·`:645 getAssetFromSheets` |
| ⓒ | `lib/withdrawal/stock.ts:380`(반출 회수 → 위치·비고) | `:331`·`:522 listAllAssets` |
| ⓓ | `lib/overhaulSpec/apply.ts:360`(오버홀 → B 사양·J 위치·시리얼) | `lib/overhaulSpec/source.ts:135`·`collectRun` |
| ⓔ | `app/stocktake/actions.ts:473`·`:637`·`:756`(실재고 위치 옮기기) | `:38 listAllAssets`·`:222 findAssetsInSheets` |
| ⓕ | `app/receiving/actions.ts:544`(입고완료 — 귀환자산 위치) | `:467 getAssetFromSheets` |
| ⓖ | — | `lib/inventory/assetIndex.ts:28`(확인서·출고 준비 색인) |

- **E1(읽기)** → 배포 → 눈으로 숫자 견줌 → **E2(쓰기)**.
- **글자까지 그대로 지킬 것**: `prepStockMemo`(`출고 준비 완료 보고 — 업체 (YYYY-MM-DD 납품|교체)`) · 반출 회수 꼬리 `yy.mm.dd 업체명 회수` · `replaceTailInHistory` · `stripNewTag`(slice 두 번) · `OUTBOUND_NEW_TAG_MEMO` · 오버홀 `memoTail`.
- **자산 이력(`logAssetMovement`)은 그대로** — `asset_movements` 는 이미 앱 DB. `fromLocation`/`toLocation` null 규칙도 그대로.
- `app_fields` 에 `location`·`history`·`model`·`brand`·`serial_no`·`screen`.
- **여기부터 시트의 위치·비고가 낡습니다.**

### W-F — 새 줄 · 품목 바꾸기 · 줄 지우기 (**🔴 외길** · 사용자 승인 + 1~2주 지켜본 뒤)

- `createAssetInSheet`(:479) → 앱 DB insert(`source='app'`·`sheet_row = null`). **`fillAutoFormulas`·`fillNewRows` 호출이 사라짐**(앱이 계산하므로) — `app/receiving/actions.ts:300`·`:599`·`:706` · `lib/inventory/rentalGapRegister.ts:323`.
- 품목 바꾸기(`moveRowToCategory` :1105) → **`category` 한 칸 update**(지금은 "새 탭에 만들고 원래 줄 지우기" 두 단계 + `partial` 실패 모드).
- 지우기(`deleteAssetFromSheet` :1151 → `deleteRowAt` :873) → `removed_at` + `app_deleted_at`(W17 · Q7). **`noteSheetRowDeleted`(지운 뒤 담기 한 번)가 필요 없어짐** — 줄 번호가 안 밀리므로.
- 부르는 곳: `app/actions.ts createAsset`·`deleteAsset` · 입고완료 · 실재고 신규등록 · 임대리스트 등록(최대 20대 → **쉼 없이 한 번에** 가능) · `components/InventoryPage.tsx`.
- 겹친 자산번호 막기 = **앱 쓰기 길에서**(W13).

### W-G — 자산번호 바꾸기

- `lib/inventory/assetIdChange.ts` 를 앱 DB 로(`readAssetIdRow`·`writeAssetIdCells` 대신). 기록 표 `it_asset_id_changes`(SQL 61)·비고 꼬리 `구번호 A0001`·자산 이력 두 줄은 **그대로**.
- **잠금이 더 단순해짐** — 지금은 "시트 줄"을 차지하는데, 앱 DB 에서는 그 줄의 `updated_at` 조건부면 충분.

### W-H — ④ 시트 끄기

- `INVENTORY_IMPORT_ENABLED = false` · `INVENTORY_WRITE_THROUGH = false` · 시트 5탭 **보기 전용** + 1행 안내(`이 시트는 YYYY-MM-DD 부터 안 씁니다 — 앱에서 보세요`).
- **★ `isInventorySheetConfigured()` 가드 네 곳**(CLAUDE.md M2 에 적힌 것) 풀기 — `homeDashboard.loadInventoryCard` · `app/asset-history/page.tsx` · `app/receiving/statsActions.ts` · `lib/assetOutboundSource.ts`.
- `asset_id` 부분 유일 색인(W13) · 설명서(`lib/manual/docs/inventory.ts`·`stock.ts` `updated`) · `lib/releases.ts` · CLAUDE.md.

---

## 5. 데이터 설계 — **SQL 순서표 67번**(어림 · 실제 SQL 은 db-schema → sql-review)

`supabase/stock_assets_schema.sql` **맨 끝에 블록 A** 로 더합니다(새 파일 아님 — 기존 파일 이름·줄은 안 고침).
보안 모델 그대로: **RLS 켜고 정책 없음**, `service_role` 에 **delete 를 주지 않음**.

| | 하는 일 | 왜 |
|---|---|---|
| **ⓐ** | `alter table it_stock_assets add column if not exists app_fields text[] not null default '{}'` + 검사(칸 이름이 아는 값 안에 있을 것 · 길이 30 이하) | **칸 주인**(W3) — 담기가 이 칸만 빼고 덮습니다 |
| **ⓑ** | `sheet_row` **not null 풀기** + `it_stock_assets_row_range` 를 `sheet_row is null or between 2 and 1000000` 으로 | 앱이 만든 줄은 시트 줄이 없습니다. ★ 유일 열쇠 `unique (category, sheet_row)` 는 **그대로 둬도 됩니다** — Postgres 는 null 끼리 겹침으로 안 보므로 앱 줄이 여럿이어도 괜찮습니다 |
| **ⓒ** | `app_deleted_at timestamptz` + `app_deleted_by text` | 앱에서 지운 줄을 담기가 **되살리지 않게**(§3-1 ⑤). 진짜 삭제는 여전히 없음 |
| **ⓓ** | 부분 색인 `(category) where app_fields <> '{}'` 또는 `where sheet_row is null` | 담기가 "주인 있는 줄"을 한 줄씩 다룰 때 |

**67번을 안 해도 ①②와 W-A1·A4·A5·W-B 는 그대로 돕니다**(칸 없음 판정 = 42703/PGRST204 + 칸 이름 — 우리 관례).
**W-C 부터는 67번이 먼저입니다.**

**안 하는 것(③에서)**
- `asset_id` 유일 색인 — **④에서**(W13).
- `status`·구분·사양등급 저장 — 계속 계산(W18).
- 사양 6칸 구조화·일괄 수정 기록·되돌리기 표 — **④ 뒤**(W19).

**담기 쪽 변화(A3)** — `upsertStockAssets` 는 묶음 upsert 라 줄마다 칸을 달리 보낼 수 없습니다.
→ 담기가 줄을 **두 덩이**로 나눕니다: ⓐ `app_fields` 가 빈 줄 = **지금 그대로 묶음 upsert**(= 거의 전부) ⓑ 주인이 있는 줄만 **한 줄씩 update**(주인 칸을 뺀 채). 운영에서 ⓑ 는 하루 수십~수백 줄.
그리고 `markRemovedStockAssets` 의 쓸어내기에서 **`sheet_row is null`·`app_deleted_at is not null` 줄을 뺍니다.**

---

## 6. 영업웹 창구 셋 — **③이 그 숫자를 바꾸는가** (물으신 것)

**거울을 안 만들면(W4) — 예, 바뀝니다. 그래서 W-B 가 맨 앞입니다.**

| 창구 | 지금 어디서 읽나 | 거울 없이 입구를 뒤집으면 | W-B 뒤 |
|---|---|---|---|
| `GET /api/export/it-stock` (`it-stock/1`) | `serve.ts:87 listAllAssets()` = **구글시트** | 위치·상태·`isNew`·`reservedBy`·사양이 **그 입구를 뒤집은 날부터 낡음** | 앱 DB — **값이 다시 맞음**, 다만 **최대 10분 늦음** |
| `GET …/device` (`it-device/1`) | `deviceServe.ts:97 listAllAssets()` | 사양·상태가 낡음 | 앱 DB(`detail`) + 오버홀 덧입힘 → **`specStatus:'none'` 이 줄어듦**(좋아짐) |
| `POST …/reserve` (`it-reserve/1`) | `applyReservation` → 시트 예약 칸 | **두 원본** — 영업웹은 시트, IT 는 앱 DB. 서로 못 보고 덮음 ⚠ | W-C 에서 **같이** 뒤집음 → 한 원본 |

**바뀌지 않는 것**(영업웹 코드 변경 0):
- `schema` 글자 `it-stock/1`·`it-device/1`·`it-reserve/1` · 칸 이름 · `Cache-Control: no-store` · CORS 없음 · 405 · 로그 머리.
- 503 `sheet_unavailable` + `Retry-After` **코드 이름을 바꾸지 말 것**(영업웹이 그 code 일 때만 1번 다시 부름 — 2026-12-11 약속). 앱 DB 읽기가 실패해도 **같은 code 로** 내려줍니다.
- 영업웹 **월·수·금 09:10 공지**가 `it-stock/1` 을 1번 읽습니다.
- `build.ts`·`deviceBuild.ts` 의 **칸 이름을 적어 옮겨 담기(펼치기 금지)** 규칙 그대로.

**영업웹에 알릴 것은 Q2 두 줄뿐**입니다.

---

## 7. 작업 분해 (서로 겹치지 않게)

| 조각 | 누가 | 할 일 | 건드릴 파일 | 검사 | 승인 | SQL |
|---|---|---|---|---|---|---|
| **A1** | 팀장 | 겹친 12건 목록 뽑아 사용자에게 | (읽기만) | — | **사용자가 고침** | — |
| **A2** | **db-schema 🗄️ → sql-review 🔐** | SQL 67번 블록 A + 머리 주석(67 전에도 앱이 도는지·되돌리기 예시) | `supabase/stock_assets_schema.sql` 맨 끝 · `supabase/README.md` 한 줄 · `supabase/check_applied.sql` | sql-review | **사용자 실행** | **67** |
| **A3** | developer 🧑‍💻 | 담기 칸 주인 — `app_fields` 뺀 채 덮기 · 쓸어내기에서 앱 줄 빼기 · 칸 없음 판정 | `lib/inventory/importFromSheets.ts` · `lib/inventory/assetStore.ts` · `lib/inventory/config.ts` | qa-checker | — | — |
| **A4** | developer | 순수 `derive.ts`(구분·품목·모니터 사양·인치) — **부르는 곳 0** | `lib/inventory/derive.ts`(새) | qa-checker(Node 시험) | — | — |
| **A5** | developer + **ui-designer 🎨** | `/inventory-migration` 에 "앱 계산 ↔ 시트 값" 대조 한 줄 | `lib/inventory/compare.ts` · `app/inventory-migration/actions.ts` · `components/inventoryMigration/*` + `migration.css` | qa-checker · 1920·1280·390 | — | — |
| **B1·B2** | developer | 창구 둘을 `readInventoryAssets` 로(+`export-stock`·`export-device` scope) · 오버홀 덧입힘(**`oursOnly` 필수**) | `lib/stockExport/serve.ts`·`deviceServe.ts` · `lib/inventory/readSource.ts`·`config.ts` · 새 `lib/inventory/overhaulOverlay.ts` | **integration-rules 🔗 전·후** · qa-checker(같은 기기로 응답 전/후 비교) | **사용자 승인 + 영업웹 알림** | — |
| **B3** | developer + ui-designer | 기기 상세 창 — 오버홀 덧입힘 + 업체명·종료일 두 줄 지움 | `components/AssetDetailModal.tsx` · `app/inventoryDetailActions.ts`(새) · `components/pcLifecycle/DeviceTable.tsx` | qa-checker | — | — |
| **C** | developer | 예약을 앱 DB 로(`applyReservation` 안 두 함수만) | `lib/stockReserve/apply.ts` · `lib/inventory/assetStore.ts` · `lib/inventory/config.ts` | **integration-rules 전·후** · qa-checker · **기기 1대 실제 시험** | **사용자 "켜"** | 67 먼저 |
| **D** | developer | 사양(B) 바꾸기를 앱 DB 로 + 구분 계산 | `lib/inventory/sheets.ts`(그 함수만) · `app/actions.ts` · `assetStore.ts` | **integration-rules 전·후** · qa-checker | **사용자 "켜"** | — |
| **E1** | developer A | 쓰기 판단 읽기(M4) 일곱 갈래를 `readInventoryAssets`·`findInventoryAssets` 로 | `app/actions.ts` · `app/stocktake/actions.ts` · `app/receiving/actions.ts` · `app/shipment-prep/reportActions.ts` · `lib/withdrawal/stock.ts` · `lib/overhaulSpec/source.ts` · `lib/inventory/assetIndex.ts` | qa-checker(구글 호출 수 세기) | 사용자 승인 | — |
| **E2** | developer B | `updateRowInPlace` 를 앱 DB 로 | `lib/inventory/sheets.ts` · `lib/inventory/assetStore.ts` | **integration-rules 전·후** · qa-checker · **기기 1~2대 실제 시험** | **사용자 "켜"** | — |
| **F** | developer C | 새 줄·품목 바꾸기·지우기 + `fillAutoFormulas` 호출 지우기 | `lib/inventory/sheets.ts` · `app/actions.ts` · `app/receiving/actions.ts` · `lib/inventory/rentalGapRegister.ts` | **integration-rules 전·후** · qa-checker | **사용자 "켜"**(🔴 외길) | 67 ⓑⓒ |
| **G** | developer | 자산번호 바꾸기를 앱 DB 로 | `lib/inventory/assetIdChange.ts` · `assetIdPreview.ts` | **integration-rules 전·후** · qa-checker | 사용자 "켜" | — |
| **H** | 팀장 + qa-checker ✅ + deploy-check 🚀 | 스위치 두 줄 · 가드 네 곳 · 시트 보기 전용 안내 · 설명서 · releases · CLAUDE.md | `lib/inventory/config.ts` 외 | qa-checker · deploy-check | **사용자 "켜"** | ④용 유일 색인 |

**스위치**(`lib/inventory/config.ts` — 읽기 쪽과 **같은 모양**):

```
INVENTORY_WRITE_SOURCE   : 'sheets' | 'db'      // 전부 되돌리기 한 줄
INVENTORY_DB_WRITE_SCOPES: ['reserve', 'spec', 'row-update', 'create', 'delete', 'asset-id']
```

**쓰기 입구 갈래는 `lib/inventory/sheets.ts` 안쪽 한 곳에서만** 갈라집니다 — 화면·서버 액션이 `INVENTORY_WRITE_SOURCE` 를 직접 보고 갈라지게 만들지 마세요(읽기 쪽 R1 과 같은 규칙. 갈래가 20군데로 흩어집니다).

---

## 8. 위험 · 알고 가는 것

| 위험 | 어떻게 |
|---|---|
| **담기가 조용히 되돌림** | W-A3 칸 주인. **A3 전에는 어떤 입구도 뒤집지 않음** |
| **앱이 만든 줄이 "사라짐"으로 찍힘 / 지운 줄이 되살아남** | SQL 67 ⓑⓒ + 담기 쓸어내기 제외(§3-1 ④⑤) |
| **겹친 자산번호 12건** | W13·Q3 — **W-C 전에 0** |
| **쓰기용 줄 번호 색인 덤이 사라져 구글 읽기가 늘어남** | W15 — 읽기와 쓰기를 같은 조각에서. E1 뒤에 **구글 호출 수를 세어 보고** E2 로 |
| **`before` 를 안 넘기는 쓰기 길** | 앱 DB 에서는 `updated_at` 조건부가 대신 막아 주지만, **`before` 비교도 같이 둘 것**(두 겹). 넘기는지 호출부마다 확인(지금은 거의 다 넘김) |
| **시트가 낡는다** | Q1 — ③ 시작과 같이 공지 + 시트 1행 안내를 **W-C 날에 미리** 붙이기(보기 전용 전환은 ④) |
| **영업웹 숫자** | W-B 를 맨 앞. 알림은 Q2 두 줄. code 이름·`Retry-After` 를 바꾸지 말 것 |
| **오버홀 남의 기기 섞임** | ★ 불변식 F — `asset_key` 로 좁히는 읽기는 **반드시 `oursOnly()`**. 어기면 남의 사양이 영업웹으로 나감 |
| **구분(A) 수식의 주인이 바뀜** | ③부터 `gubunRule.ts` 가 **사본이 아니라 원본**입니다. 시트 수식을 고치는 사람이 없어야 함(Q1·④ 보기 전용) |
| **모니터 인치를 모르는 새 모델** | 지금도 빈칸. `/model-catalog`(0단계 보기만)의 1단계(앱에서 고치기)가 그 답 — **③ 범위 밖**이지만 같은 달에 하면 좋음 |
| **용도구분·발매일·높이변경** | Q5·Q8 — 앱이 만든 새 줄만 빔 |
| **Supabase 전송량** | 쓰기는 거의 안 보탬(줄 하나 update). 오히려 **담기(10분마다 2,900줄 지문)가 ④에서 사라져 줄어듦** |
| **두 PC 충돌** | §10 |
| **`2026-12-16-receiving-batch-and-spec-input.md`(입고 묶음·사양 입력)와 같은 파일** | `app/receiving/actions.ts`·`lib/inventory/sheets.ts` 가 겹침 — **같은 날 동시에 고치지 말 것** |

---

## 9. 안 하는 것 / 바꾸지 말 것

**이번에 안 하는 것**
- **시트 거울**(W4) · **DATA_SOURCE·`it_assets`·`asset_history` 정리**(④ 뒤) · **`resetToSeed` 단추**(건드리지 않음 — supabase 모드에서만 보임).
- **소모품 가격표(`소모품구매판매`) · 판매리스트 거울 · `IT확인서리스트` · `IT AS접수` · 오버홀 시트** — 전부 **범위 밖**(사용자 2026-12-18 "영업쪽 시트는 우선 놔두고").
- **'품목항목' 탭에 쓰기**(`lib/inventory/itemCatalogSheet.ts` — 인치 넣기) — ③에서는 **읽기(사본)만** 씁니다. 옮기는 일은 `/model-catalog` 설계로.
- **임대리스트(works)에서 업체명·종료일 읽기** — 버림(W8).
- 사양 6칸 구조화 · IT재고 일괄 수정 · 되돌리기 기록 · 로그인 권한 나누기(W19).

**바꾸지 말 것(바꾸면 다른 데가 조용히 깨집니다)**
- **영업웹 약속** `it-stock/1`·`it-device/1`·`it-reserve/1` — 칸을 **더하는 것**은 1 그대로, **빼거나 뜻을 바꾸면 2 + 영업웹에 먼저**. `build.ts`·`deviceBuild.ts` **펼치기 금지**. 503 `sheet_unavailable` code·`Retry-After` 그대로.
- **`prepStockMemo` 글자**(자산 이력 나간 기기 집계가 11-17 옛 줄까지 이 글자로 읽음) · **반출 회수 꼬리** `yy.mm.dd 업체명 회수` · `replaceTailInHistory` · **`새기기` 는 비고 첫 토막일 때만**(`deriveIsNew`) · 떼기는 `stripNewTag`(slice 두 번, 재조립·정규식 치환 금지).
- **I·K 선반 제외**(`status.ts isNonStockShelf` 한 곳) · 모니터 재고 선반 A~F·L·M·N — 정규식 사본 금지.
- **예약은 `applyReservation` 한 길** · `planReservation`·`sameReserver`·`reserveHistoryMemo` 글자.
- **오버홀 불변식 F** — `asset_key` 로 좁히는 읽기는 전부 `oursOnly()`.
- **상태·사양등급·새기기·악성은 저장하지 않고 계산**(W18).
- **읽기 입구는 `readSource.readInventoryAssets` 한 곳 · 쓰기 갈래는 `sheets.ts` 안쪽 한 곳** — 화면·액션이 스위치를 직접 보지 않게.
- 시트 쓰기 방어 셋(**쓰기 직전 자산번호 재확인 · 바뀐 칸만 · 수식 칸 금지**)의 **뜻**은 앱 DB 쪽으로도 그대로 옮길 것 — "열쇠를 다시 확인한다 · 바꾸려는 칸만 쓴다 · 계산 칸은 안 쓴다".

---

## 10. 이 공사 동안 다른 사람이 손대면 안 되는 파일

작업 시작 전·푸시 직전 `git pull --rebase`. **SQL 은 한 사람만**(새 번호 = pull 뒤 README 마지막 +1 — 지금 **67**).

**W-A ~ W-H 내내 (이 공사 담당만)**
`lib/inventory/sheets.ts` · `assetStore.ts` · `importFromSheets.ts` · `writeThrough.ts` · `readSource.ts` · `config.ts` · `dbAsset.ts` · `compare.ts` · `sheetCellPlan.ts` · `formulaFill.ts` · `gubunRule.ts` · `derive.ts`(새) · `app/actions.ts` · `app/inventory-migration/*`

**W-B 동안** `lib/stockExport/serve.ts`·`deviceServe.ts` · `components/AssetDetailModal.tsx`
**W-C 동안** `lib/stockReserve/apply.ts` · `app/inventoryReserveActions.ts`
**W-E 동안** `app/stocktake/actions.ts` · `app/receiving/actions.ts` · `app/shipment-prep/reportActions.ts` · `lib/withdrawal/stock.ts` · `lib/overhaulSpec/apply.ts`·`source.ts` · `lib/inventory/assetIndex.ts`
**W-F 동안** `lib/inventory/rentalGapRegister.ts`
**W-G 동안** `lib/inventory/assetIdChange.ts`·`assetIdPreview.ts`

**늘 겹치는 것(한 사람씩 차례로)**
`CLAUDE.md` · `lib/releases.ts` · `app/globals.css`(**그래서 이 공사 CSS 는 따로 파일**) · `supabase/README.md` · `supabase/check_applied.sql` · `lib/generated/commitLog.ts`(손으로 합치지 말고 `node scripts/gen-commit-log.mjs`)
