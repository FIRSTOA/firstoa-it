# 반출 보고 — 빔프로젝트·기타주변기기(스크린·NAS 등)도 고를 수 있게

2026-12-24 기획실(도면우) 설계안 — **코드 변경 없음(조사·설계만)**

> 사용자 요청(2026-12-24)
> **"반출할때 확인서에 없는 기기중에 빔프로젝트 스크린 나스등 우리재고에 있는거 다 쓸수있게 해줘야해"**
>
> 2026-11-30 설계 때 사용자가 고른 **Q1 "기기 = PC·노트북·모니터만"**(W3)을 **오늘 사용자가 뒤집은 것**입니다.
> 요청의 핵심 낱말은 **"확인서에 없는 기기 중에"** — 영업 확인서 줄 쪽은 그대로 두고 **확인서 없이 손으로 적는 기기**만 넓히면 된다는 뜻입니다.
> 이 범위 해석이 설계 전체를 바꾸므로 §0-Q1 에서 먼저 확인받습니다.

**크기: 작은 일 아님**(반나절~하루). 파일 10~13개, 타입 한 곳을 넓히면 컴파일러가 영향 받는 자리를 줄줄이 알려 줍니다.
**SQL 0 · 새 표 0 · 새 칸 0 · 새 환경값 0 · 구글시트 쓰기 0 · 네이버 0 · works 쓰기 0 · 영업웹 창구 변화 0.**
다만 ③ IT재고 회수 입고(재고에 쓰는 길)의 규칙을 건드리므로 **integration-rules 를 구현 전·후 2회** 끼웁니다.

---

## 0. 사용자에게 물을 것 — 추천안 먼저

> 아래 **Q1·Q2 는 답이 꼭 필요합니다**(특히 Q2 — 재고 위치). Q3~Q5 는 답이 없으면 추천안으로 진행해도 됩니다.

### ★ 답이 꼭 필요한 것

| # | 쉬운 말로 묻는 것 | **추천안** | 왜 물어보나 |
|---|---|---|---|
| **Q1** | 영업 **철수·교체 확인서에 적힌 줄**에서도 빔·스크린·NAS 를 고를 수 있어야 하나요, 아니면 **확인서 없이 손으로 적을 때만** 되면 되나요? | **확인서 없이 손으로 적을 때만**(요청 글자 그대로) | 확인서 쪽을 넓히면 **복합기·프린터가 섞여 들어올 위험**이 있습니다(2026-12-18 에 같은 자리에서 실제로 날 뻔했던 사고 — §6-A). 확인서 밖만 넓히면 그 위험이 **0** 입니다. |
| **Q2** | 회수한 **빔프로젝트·스크린·NAS** 를 IT재고에서 **어디로** 보낼까요? ⓐ 지금 PC 처럼 `오버홀대기`/`수리대기` 단추 둘 ⓑ 지금 모니터처럼 **선반 위치**(예 `A1`)를 적기 ⓒ 둘 다 | **ⓑ 모니터와 같게** — 정상이면 선반 위치를 적고, 고장·파손이면 `수리대기` 가 저절로 채워짐. 급하면 `재고 안 바꿈` 한 번이면 그냥 보내짐 | 빔·NAS 는 **"오버홀"(PC 를 다시 까는 일)을 하지 않는 기기**라 `오버홀대기` 는 뜻이 안 맞습니다. 그리고 ⓑ 는 **코드 로직을 한 줄도 안 바꿔도 이미 그렇게 돌아갑니다**(§3-2) — 안내 글자만 고치면 됩니다. |

### 답이 없어도 진행할 수 있는 것(추천안으로)

| # | 묻는 것 | **추천안** |
|---|---|---|
| **Q3** | 기기마다 체크하는 **`같이 온 것`(부속품)** 목록에 빔·기타는 무엇을 넣을까요 | 빔프로젝트 = `전원선` `신호선` `리모컨` / **기타주변기기 = 없음**(품목이 너무 여러 가지 — NAS·스크린·모니터암이 섞임). 없으면 그 줄을 **아예 안 보여 줌**(지금은 "품목을 먼저 골라 주세요" 라는 **틀린 안내**가 뜸 — §6-F) |
| **Q4** | 라벨 **사진으로 기기 채우기**(🔢)가 빔·기타도 알아보게 할까요 | **빔프로젝트만** 알아보게(낱말 `빔`·`프로젝터`·`projector`). **기타주변기기는 안 넣음** — 낱말이 너무 넓어 노트북·모니터를 기타로 잘못 넣을 수 있음 |
| **Q5** | 한 번에 넓힐까요, 나눠서 할까요 | **한 번에 둘 다**(빔프로젝트 + 기타주변기기). 품목 단추 하나 늘리는 일이라 나눌 이득이 없음 |

---

## 1. 한 줄 목표 · 쓰는 사람

**목표** — 고객사에서 회수한 **빔프로젝트·기타주변기기(스크린·NAS·스피커·모니터암 등)** 도 반출 보고에 적어, 임대리스트 기록과 잇고 카톡방 `! IT 반출` 에 알리고 IT재고에 회수 입고한다.

**쓰는 사람**
- **핸드폰(주로)** — 창고·현장에서 IT팀원이 홈 화면 앱으로. 품목 단추가 3개 → 5개가 되므로 **390px 에서 단추 줄이 깨지지 않는지** 꼭 볼 것(§4-3).
- **PC** — 사무실에서 보고를 보고 고칠 때.

---

## 2. 지금 어떻게 되어 있나 (조사 결과)

### 2-1. IT재고 다섯 탭 = 품목 다섯

`lib/types.ts:2`
```ts
export const CATEGORIES = ['노트북', '데스크탑', '모니터', '빔프로젝트', '기타주변기기'] as const;
```
반출 보고가 지금 쓰는 것은 **앞 셋뿐**입니다(`lib/withdrawal/types.ts:13`).

> **사용자가 말한 "스크린·나스"는 `기타주변기기` 탭 안의 세부 품목**입니다.
> `Asset.subItem` = 기타주변기기 시트의 '품목' 칸(나스/마우스/키보드/스크린 …) — `lib/types.ts` 주석이 그렇게 적고 있고,
> 영업웹 창구 설계(`2026-12-09-it-stock-export.md:136`)도 `subItem` 을 "기타주변기기 세부 품목"으로 내보냅니다.
> → **새 품목을 만들 필요가 없습니다.** `빔프로젝트`·`기타주변기기` 둘만 더하면 사용자가 말한 셋이 다 들어옵니다.

### 2-2. 품목이 묶여 있는 자리 — 팀장이 준 목록 + 더 찾은 것

| 파일:줄 | 무엇 | 넓혀야 하나 |
|---|---|---|
| `lib/withdrawal/types.ts:13` | `type WithdrawalCategory = '데스크탑'｜'노트북'｜'모니터'` | **예 — 여기 하나가 출발점** |
| `lib/withdrawal/matchRules.ts:8,11` | `CATEGORY_SET` · `isWithdrawalCategory()` | **예**(품목 검사의 중심) |
| `lib/withdrawal/config.ts:26` | `WITHDRAWAL_CATEGORIES` (화면 품목 단추) | **예** |
| `lib/withdrawal/config.ts:94~98` | `WITHDRAWAL_ACCESSORIES: Record<WithdrawalCategory, …>` | **예 — 타입이 강제**(안 더하면 빌드가 멈춤 ✅ 안전장치) |
| `lib/withdrawal/rentalLookup.ts:428~433` `withCategory` | 임대리스트 기록을 고를 수 있나 | **예**(확인서 밖 기기의 핵심) |
| `lib/withdrawal/stockRules.ts:26 `isPcCategory`·:37 `defaultStockLocation`·:55 메시지 | ③ 재고 위치 규칙·안내 글 | **글자만**(Q2 ⓑ면 로직 0줄 — §3-2) |
| `lib/withdrawal/confirmSource.ts:62 `confirmCategoryOf` | **확인서 줄** 품목 판정 | **아니오 — 그대로 셋**(Q1 추천안. ★ §3-3 이 설계의 제일 중요한 줄) |
| `lib/withdrawal/confirmLines.ts:485 `CATEGORIES` | 저장된 확인서 **사본**을 다시 읽을 때 | **아니오**(확인서 사본 줄은 늘 셋) |
| `lib/ocr.ts:247 `CATEGORY_WORDS` | 사진 판독 품목 짐작 | Q4 — 빔만 |
| `lib/withdrawal/photoPlace.ts:654·806` | 사진 자동 잇기 `selectable` | 저절로 따라옴(§6-D) |
| `lib/withdrawal/stock.ts:592` | 입고 대장 넘기기 품목 검사 | 저절로 따라옴 |
| `lib/withdrawal/store.ts:200` | 저장된 보고 읽기 | 저절로 따라옴(옛 보고 그대로) |
| `lib/withdrawal/voidRules.ts:159` | 다시 쓰기에 옮길 기기 | 저절로 따라옴 |
| **`lib/stockForecast/incoming.ts:46`** | `IncomingLine.category: WithdrawalCategory` | **★ 타입만 고쳐야 빌드가 통과**(§6-C) — 팀장 목록에 없던 자리 |
| 안내 글 "데스크탑·노트북·모니터" 가 박힌 곳 **8군데** | 아래 표 | **글자** |

**"데스크탑·노트북·모니터" 글자가 박힌 곳**(사람 눈에 보이는 것만)
```
app/withdrawal/actions.ts:448, :561, :1288
app/withdrawal/page.tsx:11                       (화면 머리 설명)
components/withdrawal/WithdrawalForm.tsx:2255
components/withdrawal/ui/RentalMatchBox.tsx:184
lib/withdrawal/stockRules.ts:55                  ("모니터 재고 위치를 적어 주세요")
components/withdrawal/ui/StockBox.tsx:292        ("위치 필요(모니터)")
lib/manual/docs/withdrawal.ts:19,22,38,76,126,127,229,231,304~309,316,322,460,506
```
> `components/withdrawal/ui/ConfirmChecklist.tsx:135` 과 `components/salesConfirms/ReturnDevicesPanel.tsx:90` 의 같은 글자는 **확인서 줄 이야기라 그대로 둡니다**(Q1 추천안이면 확인서는 여전히 셋).

### 2-3. 임대리스트(works)에 빔·기타 줄이 있나 — **코드로 확인한 것**

`lib/rentals/spec.ts:23`
```ts
export function rentalItemToCategory(item: string, model = ''): string {
  if (/노트북|맥북|NOTEBOOK|LAPTOP/.test(t)) return '노트북';
  if (/데스크|DESKTOP|본체|조립PC|미니PC/.test(t)) return '데스크탑';
  if (/모니터|MONITOR/.test(t)) return '모니터';
  if (/빔|프로젝터|PROJECTOR|스크린/.test(t)) return '빔프로젝트';   // ← 이미 있음!
  const exact = CATEGORIES.find((c) => item.trim() === c);           // ← '기타주변기기' 는 이 줄로만
  return exact ?? '';
}
```

- **빔프로젝트는 이미 판정이 됩니다** — 함수를 한 글자도 안 고쳐도 `withCategory` 의 거르개(`isWithdrawalCategory`)만 넓히면 바로 고를 수 있게 됩니다.
- **`스크린` 은 지금 `빔프로젝트` 로 읽힙니다**(빔 스크린을 뜻하는 낱말이라 그렇게 짜 놓은 것). 사용자가 말한 "스크린"이 **빔 스크린**이면 이대로 맞고, **기타주변기기 탭의 스크린**이면 품목이 어긋납니다 → §6-E 에 적어 둠.
- **`기타주변기기` 는 works 품목 이름이 글자 그대로 `기타주변기기` 일 때만** 판정됩니다. works 에 그런 줄이 실제로 있는지는 **실제 데이터를 읽지 않아 모릅니다**(이번 조사 금지 사항). 없으면 "임대리스트에서 못 찾았어요" 가 뜨고 사람이 ☐ `임대리스트에 없는 기기예요` 를 체크해 보내면 됩니다 — **막히지 않습니다**.
  → 배포 뒤 사람이 NAS 한 대로 한 번 찾아 보면 바로 압니다(§5 QA).

### 2-4. 기타주변기기 탭엔 자산번호 없는 줄이 많음 — 반출에 영향이 있나

- CLAUDE.md(2026-12-19) 실측: 기타주변기기 시트에 **자산번호 없는 소모품 줄 442줄**, 자산번호를 붙여 관리하는 것은 **NAS·스피커·모니터암뿐**(앱 재고 26대).
- `lib/inventory/sheets.ts:320` `if (!id) continue;` — **자산번호가 빈 줄은 앱이 아예 안 읽습니다.**
- 반출 보고는 자산번호·S/N 으로만 기기를 찾으므로(`stockRules.findStockRow`), **소모품 줄은 구조적으로 안 걸립니다.**
- → **"NAS·스피커·모니터암은 되고, 소모품(랜선 등)은 IT재고에 없는 기기로 나와 입고 대장으로 넘기게 됨"** 이 정상 동작입니다. 사용자 2026-12-19 결정("소모품은 앱 재고로 안 셈")과도 어긋나지 않습니다.

### 2-5. ③ IT재고 회수 입고는 **이제 구글시트에 안 씁니다**

`lib/withdrawal/stock.ts:18~19`
```ts
import { readInventoryAssets } from '@/lib/inventory/readSource';
import { updateInventoryAsset } from '@/lib/inventory/rowUpdate';
```
- 읽기 scope `'withdrawal-stock'` 은 `INVENTORY_DB_SCOPES` 에 **켜져 있음** → 앱 DB `it_stock_assets` 에서 읽음.
- 쓰기 `'row-update'` 와 **다섯 품목 전부**가 `INVENTORY_DB_WRITE_CATEGORIES` 에 **켜져 있음**(2026-12-20) → 앱 DB 에 씀.
- → **이 작업은 구글시트에 한 글자도 안 씁니다.** 빔·기타 탭에는 수식도 없습니다(`2026-12-03-receiving-gubun-stats.md:64` — "빔프로젝트·기타주변기기 탭은 수식 0").

---

## 3. 데이터 설계

### 3-1. SQL — **필요 없음(0)**

`supabase/withdrawal_schema.sql:81~82`
```sql
units  jsonb not null default '[]'::jsonb
       constraint it_withdrawal_reports_units_is_array check (jsonb_typeof(units) = 'array'),
```
- `units` 는 **배열인지만** 봅니다. 그 안 `category` 값에 **DB 검사가 없습니다**(파일 전체 grep 으로 확인 — 75·226줄 주석에만 품목 이름이 적혀 있음).
- CLAUDE.md 의 SQL 줄이기 차례 ①(“이미 있는 jsonb 칸에 묻어갈 수 있나”)에 **그대로 해당** → **SQL 0**.
- 주석 두 줄(`75`·`226`)은 다음에 그 파일을 손댈 때 같이 고치면 됩니다. **지금 SQL 을 실행시킬 까닭은 없습니다.**

### 3-2. ③ 재고 위치 — Q2 ⓑ면 **로직 0줄**(이게 추천하는 큰 이유)

`lib/withdrawal/stockRules.ts:37`
```ts
export function defaultStockLocation(category, condition): string {
  const broken = condition !== '정상';
  if (isPcCategory(category)) return broken ? '수리대기' : '오버홀대기';
  return broken ? '수리대기' : '';        // ← PC 가 아니면 이미 "정상은 빈 칸(= 선반 적기)"
}
```
`checkStockLocation`(:66)도 PC 가 아니면 **선반 글자를 자유롭게 받습니다**. 화면 `WithdrawalForm.tsx:2258` 도 `!isPcCategory(…) && !loc` 이면 "위치를 적어 주세요".
→ **빔·기타를 품목에 더하기만 하면 "모니터와 같은 규칙"으로 저절로 돌아갑니다.** 고칠 것은 **안내 글자 두 줄**뿐:

| 지금 글자 | 고칠 글자 |
|---|---|
| `stockRules.ts:55` `"모니터 재고 위치를 적어 주세요(예: A1) — …"` | `"재고 위치(선반)를 적어 주세요(예: A1) — …"` |
| `StockBox.tsx:292` `위치 필요(모니터)` | `위치 필요` (또는 품목 글자를 그 기기에서 가져와 `위치 필요(빔프로젝트)`) |

**IT재고가 그 위치를 어떻게 읽나 — 코드로 확인(`lib/inventory/status.ts`)**

| 품목 | 어느 갈래 | `오버홀대기` | `수리대기` | 선반 |
|---|---|---|---|---|
| 데스크탑·노트북 | 비모니터 | 상품화준비중 ✅ | 수리중 ✅ | `A1`~`Z9` 아무 글자 ✅ (I·K 뺌) |
| 모니터 | `isMonitorLike_` ✅ | 상품화준비중 ✅ | 수리중 ✅ | **`A~F·L·M·N` 만** ✅ |
| **빔프로젝트** | **`isMonitorLike_` ✅**(`status.ts:12` 가 모니터와 **같이 묶고 있음**) | 상품화준비중 ✅ | 수리중 ✅ | **`A~F·L·M·N` 만** ✅ |
| **기타주변기기** | 비모니터 | 상품화준비중 ✅ | 수리중 ✅ | 아무 글자 ✅ (I·K 뺌) |

→ **네 가지 위치 값이 빔·기타에서도 전부 제대로 읽힙니다.** 어느 안을 골라도 "재고에서 조용히 사라지는" 일은 없습니다.
→ 다만 **빔프로젝트는 모니터와 같은 좁은 선반 규칙**(A~F·L·M·N)이라, `G1`·`J2` 에 두면 `기타` 로 빠집니다. 안내 칸의 제안 목록(`readZoneLocationNames`)이 I·K 를 이미 빼 주므로 큰 위험은 아니지만 **§6-G 에 적어 둠**.
→ `stockRules.isShelfLikeLocation`(:48, `/^[A-FLMN]\d+$/`)은 **안내용 사본**이라 기타주변기기에는 조금 좁습니다. 지금 화면에서 그 함수로 경고를 띄우는 곳이 없어 **이번엔 안 건드립니다**(`status.ts` 머리 주석이 "같이 볼 것"이라고 적어 둔 그 자리).

### 3-3. ★ 확인서 쪽을 지키는 방법 — **이 설계에서 제일 중요한 한 줄**

`lib/withdrawal/confirmSource.ts:62`
```ts
export function confirmCategoryOf(item, model): WithdrawalCategory | '' {
  const c = rentalItemToCategory(item, model);
  return isWithdrawalCategory(c) ? c : '';     // ★ isWithdrawalCategory 를 넓히면 여기도 같이 넓어짐
}
```
`isWithdrawalCategory` 를 그냥 넓히면 **확인서 줄에도 빔·스크린이 들어옵니다** — Q1 추천안(확인서는 그대로)을 어기게 되고, §6-A 의 복합기 위험이 열립니다.

> **반드시 할 것** — `matchRules.ts` 에 **좁은 함수 하나를 따로** 둡니다.
> ```ts
> /** 확인서 줄에서 고를 수 있는 품목 — 넓히지 말 것(§6-A) */
> const CONFIRM_LINE_CATEGORIES = new Set(['데스크탑','노트북','모니터']);
> export function isConfirmLineCategory(v: unknown): v is WithdrawalCategory { … }
> ```
> 그리고 `confirmCategoryOf` 가 **`isConfirmLineCategory`** 를 부르게 바꿉니다(한 줄).
> 이렇게 하면 `confirmPickable`·`itLines`·`otherLineCount`·`returnProgress`·`incoming`·영업웹 창구가 **전부 변화 0** 입니다.

### 3-4. 구글시트 · 카톡 · 네이버 · works · 영업웹 — 바뀌는 것

| 바깥 | 바뀌나 | 근거 |
|---|---|---|
| 구글시트 IT재고 | **안 바뀜(호출 0 증가)** | ③ 가 앱 DB 로 옮겨짐(§2-5). 빔·기타 탭은 수식도 없음 |
| 구글시트 그 밖(품목항목·소모품·AS) | **안 건드림** | 반출이 안 부름 |
| **카톡** `! IT 반출` | **글 모양 0줄 변경** | `message.ts` 는 `u.category` 를 **글자 그대로** 찍음(`:231`). `unitTags`(:140)는 품목을 안 봄. 새 보고에 `빔프로젝트` 라는 낱말이 더 보일 뿐 |
| 카톡 `🔁 다시 보내기` | **옛 글 그대로** | 다시 보내기는 **DB 에 저장된 `message` 글자**를 그대로 보냄(`store.deliverWithdrawalKakao`) — 코드가 글을 다시 만들지 않음 |
| 네이버 | 안 건드림 | 반출이 안 부름 |
| works(임대리스트) | **읽기만**(지금과 같음) | `rentalLookup` 은 읽기 전용 |
| 영업웹 `it-stock/1`·`it-device/1`·`it-reserve/1` | **변화 0** | `devices[].category` 는 원래 다섯 품목 전부. `incoming` 은 확인서 줄에서 오는데 §3-3 으로 셋 그대로 |

---

## 4. 화면 흐름

### 4-1. PC·핸드폰 공통 — 확인서 없이 쓰기(이번에 넓어지는 길)

1. 홈 `📥 반출 보고 쓰기` → `확인서 없이 쓰기`
2. 위 칸(업체·지역·순번·요청자·회수사유) 적기 — **안 바뀜**
3. 기기 카드에서 품목 단추 **`데스크탑` `노트북` `모니터` `빔프로젝트` `기타주변기기`** 중 하나(3개 → **5개**)
4. 자산번호나 S/N → 0.45초 뒤 임대리스트에서 찾아 기록 카드 → `이 기록이 맞아요`
   - 빔은 works 품목에 `빔`·`프로젝터`·`스크린` 이 들어 있으면 **고를 수 있게 됨**(지금은 "고를 수 없어요" 회색)
   - 기타주변기기 기록이 안 잡히면 ☐ `임대리스트에 없는 기기예요` — **지금과 같음**
5. `상태`(정상·고장·파손) → `같이 온 것`(Q3) → **`재고 위치`**
   - 빔·기타 **정상** = 선반 칸(예 `A1`) — 비우면 `보내기` 전 "고칠 것"에 뜸
   - 빔·기타 **고장·파손** = `수리대기` 가 저절로
   - 급하면 `재고 안 바꿈` 한 번
6. `📦 IT재고 미리 보기`(선택) → `보내기` → 카톡 + 몇 초 뒤 앱 DB 재고 반영

### 4-2. 확인서를 고른 보고 — **한 글자도 안 바뀜**(Q1 추천안)

체크표에는 여전히 데스크탑·노트북·모니터 줄만 뜨고, 복합기 줄은 지금처럼 회색 "반출 보고 대상 아님" 입니다.
확인서에 빔이 적혀 있어도 **확인서 밖 기기로 손으로 적어** 같은 보고에 넣을 수 있습니다(지금도 되는 길).

### 4-3. ★ 핸드폰(390px) — 꼭 볼 것

품목 단추가 `[데스크탑][노트북][모니터][빔프로젝트][기타주변기기]` **다섯**이 됩니다.
`기타주변기기` 는 **여섯 글자**라 지금 가장 긴 `데스크탑`(네 글자)보다 깁니다 → `.wd-cat-chips`(UnitCard.tsx:114) 가
390px 에서 **두 줄로 접히는지, × 지우기 단추를 밀어내지 않는지** 디자인실이 실제 폭으로 확인해야 합니다.
1920·1280 도 같이. (짧게 쓰고 싶으면 단추 글자만 `기타` 로 줄이고 **저장 값은 `기타주변기기` 그대로** 두는 방법도 있습니다 — 디자인실 판단.)

---

## 5. 작업 분해 — 서로 안 겹치게

> 차례: **integration-rules(전)** → db-schema(10분) → ui-designer + developer 동시 → qa-checker → **integration-rules(후)**

### ⓪ integration-rules(연동희) — 구현 **전**
- 볼 것: ③ 재고 쓰기 길(`stock.ts`·`stockRules.ts`)을 건드려도 되는지 · 구글시트 호출 수가 **0 증가**인지 · 카톡 글 모양이 안 바뀌는지 · 영업웹 창구 세 개에 칸·뜻 변화가 없는지.
- **실패면 그 코드는 푸시하지 않음.**

### ① db-schema(정규화) — **파일 0개**
- `supabase/withdrawal_schema.sql` 을 읽고 **"SQL 필요 없음"을 한 줄로 확인만**(units jsonb 에 category 검사 없음 — §3-1).
- 주석 75·226줄의 품목 글자는 **이번에 안 고침**(SQL 실행을 안 시키려고). 다음에 그 파일을 손댈 때 같이.
- **sql-review 불필요**(새 SQL 0).

### ② developer A — 품목 넓히기(핵심, 혼자)
| 파일 | 할 일 |
|---|---|
| `lib/withdrawal/types.ts` | `WithdrawalCategory` 에 `'빔프로젝트'｜'기타주변기기'` 추가 + 주석 |
| `lib/withdrawal/matchRules.ts` | `CATEGORY_SET` 다섯으로 · **새 `isConfirmLineCategory`(셋) 추가**(§3-3) |
| `lib/withdrawal/confirmSource.ts` | `confirmCategoryOf` 가 **새 좁은 함수**를 부르게(한 줄) + 주석 "확인서 줄은 셋 그대로 — 넓히지 말 것" |
| `lib/withdrawal/config.ts` | `WITHDRAWAL_CATEGORIES` 다섯 · `WITHDRAWAL_ACCESSORIES` 에 두 줄(Q3) |
| `lib/withdrawal/rentalLookup.ts` | 주석만(동작은 저절로 넓어짐) |
| **`lib/stockForecast/incoming.ts`** | `IncomingLine.category` 를 `WithdrawalCategory` → **`ForecastCategory`** 로(§6-C). `ReturnSummary.categories[].category`·`summaryPlace` 도 같이. **값은 안 바뀜** |
| `lib/ocr.ts` | Q4 — `CATEGORY_WORDS` 에 빔 한 줄 |
- **건드리지 말 것**: `lib/rentals/spec.ts`(여섯 군데가 같이 씀 — §6-B) · `confirmLines.ts:485` · `lib/stockExport/**` · `supabase/**`.

### ③ developer B — ③ 재고 규칙 글자 + 서버 안내 글(혼자)
| 파일 | 할 일 |
|---|---|
| `lib/withdrawal/stockRules.ts` | `STOCK_LOCATION_REQUIRED_MESSAGE` 글자(§3-2) + 함수 머리 주석. **`isPcCategory`·`defaultStockLocation`·`checkStockLocation` 본문은 0줄** |
| `app/withdrawal/actions.ts` | `:448`·`:561`·`:1288` 안내 글 "데스크탑·노트북·모니터" → "품목" |
| `app/withdrawal/page.tsx:11` | 화면 머리 설명 글 |

### ④ ui-designer(고화질) — 화면만(혼자)
| 파일 | 할 일 |
|---|---|
| `components/withdrawal/ui/UnitCard.tsx` | 품목 단추 다섯 — **390·1280·1920 실제 폭 확인**(§4-3) |
| `components/withdrawal/ui/ManualFields.tsx` | 부속품 목록이 **빈 품목**일 때 "품목을 먼저 골라 주세요" 가 안 뜨게(§6-F) · 위치 칸 `aria-label`·`placeholder` 를 품목에 맞게 |
| `components/withdrawal/ui/StockBox.tsx:292` | `위치 필요(모니터)` → `위치 필요` |
| `components/withdrawal/WithdrawalForm.tsx` | `:2255` 안내 글 · `:184`·`:218` 주석. **`relocate`/`syncLoc`/`applyStockPatch` 본문은 안 건드림** |
| `components/withdrawal/ui/RentalMatchBox.tsx:184` | "데스크탑·노트북·모니터가 아니라 고를 수 없어요" → "반출 보고 대상 품목이 아니라…" |
- **건드리지 말 것**: `ConfirmChecklist.tsx`(확인서 쪽 — 그대로) · `app/globals.css` 의 다른 구역.

### ⑤ 설명서 + 업데이트 글(팀장 또는 developer B)
- `lib/manual/docs/withdrawal.ts` — §2-2 에 적은 **14군데** + `updated` 날짜. 특히 `:38`("데스크탑·노트북·모니터만")·`:126`(부속품 표)·`:304~309`(재고 위치 표)·`:316`.
- `lib/releases.ts` 맨 위에 쉬운 말 한 줄.

### ⑥ qa-checker(이상무)
- `npx tsc --noEmit` · `npm run build`
- **Node 로 카톡 글 대조**: 지금 코드와 바뀐 코드로 `buildWithdrawalMessage` 를 **옛 보고 모양 10건**(확인서 있음/없음·1대/여러 대·정정) 돌려 **글자까지 같은지**(`message.ts` 약속).
- **Node 로 확인서 줄 대조**: 복합기·프린터·터치스크린 모델이 든 가짜 확인서로 `confirmCategoryOf` → **셋 밖 값이 안 나오는지**.
- 화면: 390·1280·1920 에서 품목 단추 넘침·겹침·잘림 0.
- 비밀값·고객 이름이 새 글자에 안 들어갔는지.

### ⑦ integration-rules(연동희) — 구현 **후**
- 구글시트 호출 **0 증가** · 카톡 outbox 부르는 횟수 그대로 · `lib/stockExport/**` diff **0** · `supabase/**` diff **0** · 로그에 값 없음.

### 스위치는 필요한가 — **아니오(추천)**
바깥에 새로 쓰는 것이 **하나도 없고**(§3-4), 되돌리기가 **`WITHDRAWAL_CATEGORIES` 에서 이름 두 개 빼기** 한 줄이면 됩니다.
이미 빔·기타로 저장된 보고가 있으면 그 보고는 그대로 보이고 `isWithdrawalCategory` 만 좁아져 **목록에서 품목 칸이 비어 보일 수** 있으니, 되돌릴 때는 `WITHDRAWAL_CATEGORIES`(화면 단추)만 줄이고 `WithdrawalCategory` 타입은 그대로 두는 것을 권합니다.

---

## 6. 위험 · 알고 가는 것

### A. ★ 확인서 쪽을 넓히면 복합기가 쏟아짐 — 2026-12-18 선례
`confirmLines.ts:443`
```ts
export function confirmPickable(c) { return confirmNoLines(c) || itLines(c).length > 0; }
```
설계 `2026-12-18-withdrawal-confirm-pick.md` 가 **"`itLines > 0` 를 그냥 빼면 복합기만 있는 철수 확인서까지 쏟아짐 — 좁은 규칙을 넓히지 말 것"** 이라고 적어 둔 바로 그 자리입니다.
이번 요청은 `itLines` 가 아니라 **그 안의 `selectable` 판정**(= `confirmCategoryOf`)을 넓히는 쪽이라 **같은 위험이 더 조용히** 옵니다. 거르는 자리가 다섯 곳(`confirmSource` day·find·open · route ids · `actions` 보내기 재확인)이라 한 곳만 어긋나도 "없어진 확인서"로 보고가 거절됩니다.
→ **§3-3 대로 확인서 판정 함수를 따로 두면 이 위험이 0.** Q1 에서 "확인서도 넓혀 달라"는 답이 오면 **그때 설계를 따로** 할 것(다섯 자리 + 카톡 글 `total` 전제 + `returnProgress` + `incoming` + 영업웹까지).

**복합기가 섞일 구체적인 길 하나** — `rentalItemToCategory` 가 `/스크린/` 으로 빔을 잡는데, 복합기 모델명에 **`터치스크린`** 이 들어 있으면 그 줄이 `빔프로젝트` 가 됩니다. 확인서를 안 넓히면 이 길이 아예 막힙니다.

### B. `lib/rentals/spec.ts` 는 **고치지 말 것**
`rentalItemToCategory` 를 쓰는 곳이 여섯입니다 — `externalAs/gapSource`(업체 없는 지역)·`inventory/rentalGapRules`(임대중인데 재고에 없는 기기)·`opsReport/assets`(고객 운영 보고서 관리 자산)·`pcLifecycle/load`(PC 세대)·`withdrawal/confirmSource`·`withdrawal/rentalLookup`.
앞 넷은 자기 목록으로 다시 거르고 있어 지금은 안전하지만, 이 함수를 건드리면 **고객에게 나가는 운영 보고서 자산 수**까지 흔들립니다. **이번 작업은 이 파일 diff 0.**

### C. ★ 타입을 넓히면 `lib/stockForecast/incoming.ts` 가 빌드에서 멈춤 (팀장 목록에 없던 자리)
`incoming.ts:540`
```ts
return { kind: 'noNumber', category: cat, … };   // cat: WithdrawalCategory → ForecastCategory 자리
```
`ForecastCategory`(`stockForecast/types.ts:67`)는 **따로 선언된 셋**입니다. `WithdrawalCategory` 가 다섯이 되면 여기서 타입 오류가 납니다.
→ **고치는 법 = `IncomingLine.category` 를 `ForecastCategory` 로 좁히기**(값은 `confirmCategoryOf` 에서 오고 §3-3 으로 셋 그대로라 **동작 변화 0**).
→ **좋은 점**: 나중에 누가 확인서를 넓히면 **컴파일러가 다시 여기서 멈춰** 영업웹 `incoming` 숫자가 조용히 바뀌는 것을 막아 줍니다. 그대로 둘 것.

### D. 사진 자동 채움(`photoPlace.ts`) — 저절로 넓어짐, 괜찮음
`:654` `result.candidates.filter((c) => c.selectable)` → `withCategory` 가 넓어지면 빔 기록도 "고를 수 있는 기록"이 됩니다.
6조건(살아 있는 기록 딱 1건·번호 같음·업체 같음 …)은 그대로라 **더 느슨해지지 않습니다**. `:806` 의 안내 글 "데스크탑·노트북·모니터 기록이 없어요" 만 글자를 고칩니다.
`'category'` skip 이유(사람이 고른 품목 ≠ 기록 품목)도 그대로 — 사진에서 빔을 못 읽으면(Q4 를 안 하면) 그 카드는 품목이 비어 사람이 직접 고르게 됩니다. **안전한 쪽.**

### E. "스크린"이 두 가지 뜻일 수 있음
`rentalItemToCategory` 는 `스크린` → **`빔프로젝트`**. 사용자가 말한 스크린이 **빔 스크린**이면 맞고, **기타주변기기 탭에 스크린으로 올라간 기기**면 임대리스트는 빔으로, IT재고는 기타로 읽어 `findStockRow` 가 "그 품목 탭에 없음"이 됩니다(→ `not_found` → 입고 대장 넘기기).
막히지는 않지만 헷갈릴 수 있어 **배포 뒤 스크린 한 대로 실제 흐름을 한 번 해 볼 것**(§5 QA). 어긋나면 그때 `spec.ts` 가 아니라 **반출 쪽에서만** 보정할 방법을 다시 설계.

### F. 부속품 목록이 비면 지금 **틀린 안내**가 뜸
`ManualFields.tsx:80`
```tsx
{list.length === 0 && <span className="wd-cf-hint">품목을 먼저 골라 주세요</span>}
```
기타주변기기를 `[]` 로 두면 **품목을 골랐는데도** 이 글이 뜹니다. → `category === ''` 일 때만 그 글을 띄우고, 품목은 골랐는데 목록이 비면 **그 줄을 아예 안 그리게**.

### G. 빔프로젝트 선반은 모니터와 같은 좁은 규칙
`status.ts:12` `isMonitorLike_` 가 **모니터와 빔프로젝트를 같이** 묶습니다 → 빔은 선반이 **`A~F·L·M·N`** 일 때만 재고(상품화완료)로 셉니다. `G1`·`J2` 에 두면 `기타` 로 빠져 **재고 숫자에서 조용히 사라집니다**.
위치 제안 목록이 실제 선반 코드를 주므로 크지 않지만, 사람이 직접 `J2` 를 치면 막지 않습니다(모니터도 지금 같은 성질 — 2026-12-16 메모).

### H. 그 밖
- **옛 보고는 그대로**(`store.ts:200` 이 다섯 품목을 다 통과시킴 — 셋은 부분집합).
- **목록 품목별 대수**(`WithdrawalListItem.categoryCounts`)에 품목 두 개가 늘어남 — 목록 칩·상세가 글자로 그려 저절로 따라옴.
- **`✍ 다시 쓰기`** 가 옮기는 기기(`voidRules.carryDraft`)도 저절로 따라옴.
- `pickSeqRecord`(확인서 순번으로 임대 기록 붙이기)의 `r.category === actual.category` 도 넓어지지만, 확인서 기기의 품목은 §3-3 으로 셋이라 **변화 0**.
- **works 에 기타주변기기 줄이 정말 있는지는 실제 데이터를 못 봤습니다**(조사 금지) — 배포 뒤 확인.

---

## 7. 하지 않을 것(범위 밖)

- **영업 철수·교체 확인서 줄에 빔·기타를 넣기**(Q1 에서 "넓혀 달라" 답이 오면 **따로 설계**). 확인서 사본 읽기(`confirmLines.ts:485`)·`confirmPickable`·`returnProgress`·`incoming`·영업웹 `it-stock/1` 까지 번지는 일입니다.
- **`lib/rentals/spec.ts rentalItemToCategory` 고치기**(§6-B) — 운영 보고서·외부AS·PC 세대가 같이 씁니다.
- **복합기** — 지금처럼 복합기 백오피스에서(2026-11-30 Q1 그대로).
- **소모품(랜선 등) 반출** — 자산번호가 없어 구조적으로 안 됨. 2026-12-19 사용자 결정("소모품은 앱 재고로 안 셈") 그대로.
- **IT재고에 새 줄 만들기** — 지금처럼 `📦 입고 대장으로 넘기기`(W24).
- **`isShelfLikeLocation`·`parseLocationStatus_` 의 선반 글자 규칙 고치기**(§6-G) — 재고 숫자 전체가 흔들립니다.
- **SQL 실행 요청** — 필요 없음(§3-1).
- **새 스위치** — 바깥에 새로 쓰는 것이 없어 안 만듦(§5).
- 품목이 늘어난 것을 **영업웹에 알리기** — 창구 응답이 한 글자도 안 바뀌므로 알릴 것 없음.
