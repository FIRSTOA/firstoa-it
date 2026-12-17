# 반출 보고 — 확인서 고르기 화면 두 가지 개선

2026-12-18 기획실(도면우) 설계안 — **코드 변경 없음(조사·설계만)**

사용자 요청 두 가지(2026-12-18)

> **(B)** 확인서 고를때 어제 오늘만 넣지 말고 지난 확인서 중에 아직 처리안된건 다른날로 눌렀을때 다나오게 해줘
>
> **(C)** (회수 기기가 안 적힌 교체 확인서) 목록에 보여 주고 손으로 적기

크기: **작은 일 아님.** 두 가지 다 "읽기만" 이지만 ⓐ 확인서를 거르는 규칙이 **다섯 군데**에 흩어져 있고 ⓑ 보내기(서버 재확인)·카톡 글·반출 끝 배지까지 영향이 갑니다.
C 는 반나절, B 는 반나절~하루. **새 표·새 칸·SQL 없음**, 구글시트·네이버·works·영업웹 **변경 0**, 카톡 보내는 길 **변경 0**(글 한 줄만 — §4-5).

---

## 0-답. 사용자 결정 (2026-12-18) — **이 표가 아래 본문보다 우선**

| # | 물음 | **사용자 결정** |
|---|---|---|
| **D1** | 회수 기기가 안 적힌 교체 확인서를 어떻게 할까 | **목록에 보여 주고 손으로 적기** — 고르기 목록에 `회수 기기 안 적힘` 표시와 같이 보여 주고, 고르면 체크표가 비어 있으니 **기기를 손으로 적어** 보고를 쓴다 |
| **D2** | 확인서 번호 | **보고에 남아야 함** — 나중에 어느 건이었는지 알 수 있게(`confirm_ids` + 확인서 사본) |
| **D3** | 지난 확인서 | 아직 **처리 안 된 것**은 날짜와 상관없이 다 볼 수 있어야 함 |

### 2026-12-18 사용자 추가 답 — **본문의 "90일"·"두 번 나눠 읽기"·Q4 추천보다 우선**

| # | 결정 |
|---|---|
| **D4** | 기간 = **지난 10일**(설계 추천 90일 → 10일). 상수 `WITHDRAWAL_TODO_PAST_DAYS = 10`(`config.ts`) 한 곳. 창 = 오늘 −10일 ~ 오늘(`todoWindow`). 본문 §3 의 90일·300~500장·150~300KB 추정은 **10일 기준으로 읽을 것**(10일 ≈ 확인서 30~70장, 한 번 150KB 안팎 → 날짜 목록(±1일)의 3배쯤) |
| **D5** | 읽는 법 = **한 번에 읽기**(§3-3 "id 만 → 보고 상태 → 앞 100장" 두 번 나눠 읽기는 안 함). 이유: 10일이면 확인서 수십 장이라 id 만 먼저 읽는 단계가 전송량을 거의 못 줄이고 코드만 복잡해짐. 순서 = 기간 읽기(`listReturnConfirmsInRange`) → `returnStateForConfirms`(보고 있음 판정) → 처리여부 '취소' 뺌 → 오래된 날짜 먼저 → 100장 자름(`omitted`) |
| **D6** | **치우는 단추 안 만듦**(Q4 확정, 새 칸·SQL 없음) — 10일이 지나면 저절로 빠짐 |
| **D7** | Q1·Q3·Q5·Q6 은 추천대로: "처리 안 된" = 보고를 한 번도 안 쓴 것 · 칩 `📝 보고 안 쓴 것`(내일 ↔ 다른 날 사이) · 영업 확인서 목록 배지 안 띄움 · 누를 때만 읽음 |
| **D8** | 구현 메모: `noLineReports` 카드 문구는 단추(카드) 안에 링크를 못 넣어 글만(`보고 보기` 링크 없음). 줄 0 확인서 판정은 `progressReports` 의 confirmIds 로 직접(computeReturnProgress 가 줄 0 을 안 담으므로) |

> D1·D2 는 **바꾸지 말 것**. 아직 답을 못 받은 것은 **§10 열린 질문**에 모아 두었습니다(추천안 먼저).

---

## 1. 한 줄 목표 · 쓰는 사람

**목표**
- **B** — 반출 보고를 쓸 때, 어제·오늘·내일 말고도 **지난 철수·교체 확인서 중 아직 반출 보고를 안 쓴 것**을 한 화면에서 보고 바로 고른다.
- **C** — 영업이 **회수할 기기를 안 적은** 교체(·철수) 확인서도 고를 수 있게 하고, 기기는 **손으로 적어** 보고를 쓴다.

**쓰는 사람** — 창고·현장에서 **핸드폰**(홈 화면 앱)이 주. 사무실 **PC** 에서도 같은 화면.
B 의 목록은 "밀린 것 훑어보기"라 **PC 에서 주로** 쓰겠지만, 핸드폰(390px)에서도 카드가 깨지면 안 됩니다.

---

## 2. 지금 어떻게 되어 있나 (조사 결과)

### 2-1. 고르기 화면(`components/withdrawal/ui/ConfirmPicker.tsx`)

```
[어제 12/17] [오늘 12/18] [내일 12/19] [다른 날 ▾ (날짜칸)]      ← 날짜 칩
[지역 전체] [대전] [충남] …                                      ← 지역 칩(결과에서 뽑음)
[ 업체 · 순번 · 자산번호 · S/N 으로 찾기            ]            ← 검색칸
📌 아직 다 안 들어온 확인서 2장   (…날짜와 상관없이 다 들어올 때까지 보여요)
12/18(목) 앞뒤 하루 · 5장
 [확인서 카드] [확인서 카드] …
 ✅ 반출 보고 끝 3장 ▸(접힘)
[확인서 없이 쓰기]
```

- 처음 날짜 = `kstToday()`(`WithdrawalForm.tsx:590`).
- 날짜를 고르면 `mode:'day'` + `dayRange(date)` = **그 날 ±1일**(`confirmMatch.ts:549`, 상수 `WITHDRAWAL_CONFIRM_PICK_SPAN_DAYS = 1`).
- `다른 날` 은 **날짜 하나를 고르는 칸**일 뿐 — 역시 ±1일만 봅니다. 그래서 "지난 것 전부"를 볼 길이 지금은 **없습니다**(검색칸으로 업체명을 알 때만).
- 고를 수 있는 창 = `confirmWindow(today)` = 오늘 **−60일 ~ +30일**(`WITHDRAWAL_CONFIRM_PAST_DAYS/FUTURE_DAYS`). 날짜칸 `min`·`max` 와 서버 검사가 같은 값을 씁니다.

### 2-2. 확인서를 읽는 길은 네 가지

| mode | 부르는 때 | 서버 함수 | 기간 | IT 줄 0 이면 |
|---|---|---|---|---|
| `day` | 날짜 칩·날짜칸 | `listReturnConfirms(range, today)` | 고른 날 ±1일 | **뺌** (`confirmSource.ts:190`) |
| `find` | 검색칸(0.45초 멈춘 뒤) | `findReturnConfirms(q, range, today)` | 창 전체(−60~+30) | **뺌** (`confirmSource.ts:267`) |
| `ids` | `?confirm=`·다시 불러오기·**상세 화면** | `readReturnConfirmsByIds(ids)` | 없음 | 서버는 돌려줌 → **route 가 뺌**(`route.ts:80`) |
| `open` | 고르기 단계를 **처음 열 때 1번** | `listPendingReturnConfirms()` | **없음** | **뺌** (`confirmSource.ts:352`) |

`mode:'open'`(📌 상자)은 이미 있습니다 — 다만 뜻이 좁습니다:
**"이미 보낸 반출 보고에서 `안 들어옴`으로 남은 줄이 있는 확인서"**(`returnProgress.pendingConfirmIds`).
보고를 **한 번도 안 쓴** 확인서는 이 후보에 **구조적으로 들어갈 수 없습니다**(후보가 되려면 어느 보고의 `missing_units` 에 그 확인서 줄이 있어야 함).

### 2-3. `IT 줄 0` 을 거르는 곳 — **다섯 군데**(C 에서 손댈 곳)

| # | 파일:줄 | 코드 | 안 고치면 |
|---|---|---|---|
| ① | `lib/withdrawal/confirmSource.ts:190` | `listReturnConfirms` 의 `.filter(… itLines(c).length > 0)` | 날짜 목록에 안 보임 |
| ② | `lib/withdrawal/confirmSource.ts:267` | `findReturnConfirms` 의 `if (!itLines(c).length) continue;` | 업체명으로 찾아도 안 나옴 |
| ③ | `lib/withdrawal/confirmSource.ts:352` | `listPendingReturnConfirms` 의 `.filter(…)` | (영향 없음 — 후보가 될 수 없음) **그대로 둠** |
| ④ | `app/api/withdrawal/confirms/route.ts:80~81` | `usable` + `missingIds` | `?confirm=`·`다시 불러오기`·**보고 상세**가 "없어진 확인서"로 봄 |
| ⑤ | `app/withdrawal/actions.ts:629` | `if (!c || !itLines(c).length)` → `gone` | **보내기가 거절됨**(P19 서버 재확인) |

### 2-4. 12/17 교체 확인서가 왜 안 보였나 (사용자가 이미 확인한 사실)

교체 확인서의 "회수할 기기"는 `replace_info.before` → 없으면 `payload.doc.before` 에서 읽습니다(`confirmLines.ts swapRawLines`).
그 건은 **교체 후 기기 한 줄만** 있고 `before` 가 비어 있어서 → 줄 0 → ①② 에서 걸러졌습니다.
**교체 자체는 예전부터 지원됩니다**(`WITHDRAWAL_CONFIRM_TYPES = ['철수','교체']`, 주황 `교체` 배지도 있음) — 이 한 건만 **영업 원문에 회수 기기가 없어서** 빠진 것입니다.

---

## 3. 요청 B — "아직 처리 안 된 지난 확인서 다 보기"

### 3-1. "아직 처리 안 된"의 뜻 — 후보 셋

| | 뜻 | 무엇으로 판정하나 | 지금 되나 |
|---|---|---|---|
| **ⓐ** | 반출 보고를 **한 번도 안 쓴** 확인서 | 그 확인서 id 가 든 반출 보고(시험 아님·취소 아님)가 **하나도 없음** → `returnProgressSource.returnStateForConfirms(ids)` 결과에 **줄이 없음** | **안 됨** ← 이번에 만들 것 |
| **ⓑ** | 보고는 썼지만 **미회수가 남음** | 가장 늦게 저장된 보고의 `missing_units` 에 그 확인서 줄이 있음 → `returnProgress.pendingConfirmIds` | **이미 됨** = 📌 상자(`mode:'open'`, 날짜 제한 없음) |
| **ⓒ** | 둘 다 | ⓐ ∪ ⓑ | — |

> **추천 = ⓒ(둘 다 보여야 함)** 이지만, **ⓑ 는 이미 📌 상자가 날짜 제한 없이 보여 주고 있으므로** 새로 만들 것은 **ⓐ 하나**입니다.
> 화면에서는 📌(ⓑ) 바로 아래에 새 상자(ⓐ)를 두어 **위아래로 둘 다** 보이게 합니다 = 사용자가 말한 "다 나오게".
> ⓐ 와 ⓑ 는 **정의상 겹치지 않습니다**(ⓑ 는 보고가 있어야 하고 ⓐ 는 보고가 없어야 함) → 같은 확인서가 두 번 보이지 않습니다.

사용자가 말한 "처리"는 **"반출 보고를 썼나"** 로 읽었습니다. 영업 쪽 ③ 처리여부(`it_sales_confirm_work.status`)가 아닙니다 — 그건 영업이 손으로 바꾸는 칸이라 비어 있는 게 보통입니다(흐린 `취소` 표시에만 씀).

### 3-2. 화면 — 글자까지

날짜 칩 줄에 **칩 하나**를 더합니다(`내일` 다음, `다른 날` 앞):

```
[어제 12/17] [오늘 12/18] [내일 12/19] [📝 보고 안 쓴 것] [다른 날 ▾]
```

칩을 누르면 날짜 목록 자리에 상자 하나(📌 상자와 같은 주황 상자 `.wd-cf-open` 재사용 — **CSS 새로 만들지 않음**):

```
📝 아직 반출 보고를 안 쓴 확인서 7장
   지난 10일 철수·교체 확인서 중 반출 보고를 한 번도 안 쓴 것이에요.
   상대방(위탁사)이 가져갔거나 직송이면 안 써도 돼요.

 [R-000000-01  교체  대전]           ← 기존 확인서 카드 그대로(renderCard)
  OO상사
  11/28 · IT 2대 · 📅 7일 지남
 [R-000000-02  철수  충남]
  △△산업
  12/02 · 회수 기기 안 적힘 · 📅 5일 지남
 …
많아서 12장은 안 보여요 — 검색칸에 업체·순번으로 찾아 주세요.
```

- 비었을 때: `지난 10일 안에 반출 보고를 안 쓴 철수·교체 확인서가 없어요.`
- 읽는 중: `🔎 보고 안 쓴 확인서를 읽는 중…`
- 실패: `⚠ 보고 안 쓴 확인서를 못 읽었어요(날짜 목록·찾기는 그대로 돼요)  🔁 다시 읽기`
- `📅 n일 지남` = 오늘 − 확인서 날짜(순수 계산, 화면에서). 0 이하면 안 보임.
- 차례 = **오래된 날짜 먼저**(가장 오래 밀린 것이 맨 위). 날짜 목록(`sortReturnConfirms` = 오늘에 가까운 것 먼저)과 **다릅니다**.
- 검색칸에 글을 치면(`searching`) 이 상자도 📌 와 같이 숨깁니다(지금 `showOpen` 과 같은 조건).
- 칩을 다시 누르거나 날짜 칩을 누르면 평소 날짜 목록으로 돌아옵니다.

**언제 읽나** — 칩을 **누를 때 1번**. 화면이 열려 있는 동안은 **기억**(`todoCache` — 📌·날짜 목록과 같은 방식), `🔄 영업 확인서 다시 받기`로 새로 받았을 때만 비움. **폴링 없음.**

### 3-3. 읽는 양 · 상한 · `omitted`

**왜 조심하나** — Supabase 전송량(조직 250GB/월)을 영업웹·택배와 같이 씁니다(CLAUDE.md "Supabase 전송량" 절). 90일치를 통째로 읽는 요청을 함부로 만들면 안 됩니다.

그래서 **두 번 나눠 읽습니다**(한 번에 다 읽지 않음):

| 단계 | 무엇을 | select | 추정 줄 수 | 추정 크기 |
|---|---|---|---|---|
| ① | 창 안 철수·교체 확인서 **id 만** | `id, delivery_date, sales_state` (3칸) | 90일 × 하루 3~7장 ≈ **300~500** | **20~40KB** |
| ② | 그 id 들의 반출 보고 상태 | `returnStateForConfirms` = `id, report_date, confirm_ids, missing_units`(4칸, id 100개씩) | 보고 100~400 | **40~120KB** |
| ③ | 남은 후보(= 보고 없음) **앞 100장만** 제대로 읽기 | `readReturnConfirmsByIds`(= `RETURN_CONFIRM_HEAD_SELECT` + 필요한 것만 `doc` 2차) | ≤ 100 | **80~150KB** |
| ④ | (route 가 늘 하던) 이전 보고 겹침 확인 | `earlierReportsByConfirm(≤100)` — ⓐ 는 보고가 없어 보통 0줄 | 0~몇 | **0~20KB** |

**한 번 누를 때 대략 150~300KB.** 날짜 목록 한 번(±1일, 5~15장)이 보통 **10~30KB** 인 것과 견주면 10배쯤이라 **칩을 누를 때만 + 화면당 1번 기억**이 꼭 필요합니다.

- **①을 "id 만"으로 읽는 것이 핵심** — 처음부터 `RETURN_CONFIRM_HEAD_SELECT`(payload.items 통째)로 300~500장을 읽으면 **400KB~1MB** 가 됩니다. 그러면 하루 20번만 눌러도 수십 MB.
- 상한 = 기존 `WITHDRAWAL_CONFIRM_LIST_MAX`(100) 그대로. 넘으면 `omitted` 로 "많아서 n장은 안 보여요".
- ③ 뒤에 "복합기만 있는 확인서"를 걸러내므로(§4-1) **보이는 수가 100보다 적을 수 있습니다**(알고 가는 것).
- 로그는 지금 형식 그대로 — `[withdrawal] 확인서 unreported — ① n장(+기기 표 m) xKB → 응답 k장 yKB`.
  **배포 뒤 이 줄의 KB 를 실제로 보고**(§7 검사실 조건) 300KB 를 크게 넘으면 창(90일)을 줄입니다.

### 3-4. 지금 `mode:'open'` 을 그대로 쓸 수 있나 — **아니요. 새 mode 필요**

- `listPendingReturnConfirms` 는 **보고의 `missing_units` 에서 출발**합니다 → 보고를 안 쓴 확인서는 영영 후보가 안 됩니다(§2-2).
- `open` 의 뜻을 넓히면 **고르기 단계를 열 때마다** 90일치를 읽게 됩니다(지금은 열 때 저절로 1번 부름) → 전송량이 매번 10배.
- 그래서 **`mode:'unreported'` 를 새로 만들고**, `open`(📌 상자)은 **한 글자도 안 바꿉니다.**

**느는 것**

| 파일 | 무엇이 느나 |
|---|---|
| `lib/withdrawal/types.ts` | `ConfirmLookupRequest` 에 `\| { mode: 'unreported' }` 한 줄 |
| `lib/withdrawal/confirmMatch.ts` | `cleanConfirmLookupRequest` 에 분기 한 줄(검사할 입력이 없음 — `{ ok:true, req:{mode:'unreported'}, range: todoWindow(today) }`) + 순수 함수 `todoWindow(today)` |
| `lib/withdrawal/config.ts` | `WITHDRAWAL_TODO_PAST_DAYS = 90` (아래 3-5) |
| `lib/withdrawal/confirmSource.ts` | `listReturnConfirmIdsByRange(range)` — ① "id 만" 읽기 하나 추가(기존 함수 **변경 0**) |
| **새 파일** `lib/withdrawal/confirmTodo.ts` | ①②③ 을 엮는 server-only 함수 `listUnreportedReturnConfirms(range, today)` |
| `app/api/withdrawal/confirms/route.ts` | 분기 하나 + "그 사이 보고가 생긴 것 빼기" 한 줄 + 없을 때 글 한 줄 |
| `components/withdrawal/ui/ConfirmPicker.tsx` | 칩 하나 + 상자 하나(기존 `renderCard` 재사용) |
| `components/withdrawal/WithdrawalForm.tsx` | 상태 3개(`todoOn`·`todoResult`·`todoLoading`) + 읽기 함수 하나 + 캐시 |

> **왜 새 파일인가(중요)** — `returnProgressSource.ts` 가 이미 `confirmSource.ts` 를 import 합니다(`confirmCategoryOf`).
> `confirmSource.ts` 에서 `returnStateForConfirms` 를 import 하면 **import 가 서로를 물어 고리(cycle)가 됩니다.**
> 그래서 둘 다 import 하는 **새 파일 `confirmTodo.ts`** 를 만들고, 그 파일은 route 만 import 합니다.

**route 의 거르기 한 줄** — 지금 `open` 은 `progress[c.id]?.state === 'partial'` 만 남깁니다. 새 mode 는 **반대**로
`confirms = confirms.filter((c) => !progress[c.id])` (= 그 사이에 보고가 생긴 것은 빼기).
이 한 줄이 없으면 ①②③ 을 읽는 몇 초 사이에 다른 사람이 보고를 써도 목록에 남습니다(흔치 않지만 헷갈림).

### 3-5. 날짜 창(`WITHDRAWAL_CONFIRM_PAST_DAYS`)을 늘려야 하나 — **아니요, 따로 둡니다**

`WITHDRAWAL_CONFIRM_PAST_DAYS = 60` 을 바꾸면 **세 곳이 같이** 바뀝니다:

1. 날짜칸 `min`(핸드폰 날짜 고르기 범위)
2. `cleanConfirmLookupRequest` 의 날짜 검사와 안내 글(`오늘 60일 전부터 …`)
3. **`find`(검색) 가 읽는 기간** — 검색 한 번의 읽는 양이 그대로 1.5배

→ **새 상수 `WITHDRAWAL_TODO_PAST_DAYS = 90` 을 더해 새 mode 에서만** 씁니다. `confirmWindow` 는 그대로.
새 mode 의 창 = `{ from: today − 90일, to: today }` — **앞날은 안 봄**(내일 철수 예정은 "밀린 것"이 아님. 그건 `내일` 칩).

> 90일을 넘기지 않는 이유: ⓐ 에는 **영영 보고를 쓸 일이 없는 건**(상대방이 가져감·직송·고객이 보관)이 섞입니다.
> 창이 없으면 그런 줄이 **영원히** 쌓여 목록을 믿지 않게 됩니다. 90일이면 저절로 사라집니다.
> (지우는 단추를 만들면 새 칸·새 표가 필요합니다 → **이번에는 안 함**, §10 Q4.)

### 3-6. 목록에서 빼는 것

| 뺌 | 왜 |
|---|---|
| 영업에서 지운 확인서(`sales_state = '지움'`) | 할 일이 아님. ① 단계에서 `sales_state` 를 같이 읽어 **읽기 전에** 뺌 |
| 반출 보고가 하나라도 있는 확인서 | ⓐ 의 정의. 미회수가 남았으면 **📌 상자**가 보여 줌 |
| 복합기 등 IT 대상 아닌 줄만 있는 확인서 | 우리 일이 아님(§4-1 규칙) |
| ③ 처리여부가 `취소` 인 확인서 | 할 일이 아님. `readReturnConfirmsByIds` 가 이미 `workStatus` 를 같이 읽으므로 ③ 뒤에 거름 |

---

## 4. 요청 C — "회수 기기가 안 적힌 확인서도 고를 수 있게"

### 4-1. 허용 규칙 — **"줄이 통째로 없을 때만"** (넓히지 말 것)

`itLines(c).length > 0` 을 그냥 없애면 **복합기만 있는 철수 확인서**까지 목록에 쏟아집니다(우리 일이 아닌 건).
그래서 **순수 함수 한 곳**으로 좁게 정합니다 — `lib/withdrawal/confirmLines.ts` 에 두 줄짜리 함수 둘:

```
confirmNoLines(c)  = c.lines.length === 0          // 회수 기기가 아예 안 적힘
confirmPickable(c) = confirmNoLines(c) || itLines(c).length > 0
```

| 확인서 | `lines` | `itLines` | `otherLineCount` | 지금 | **바뀐 뒤** |
|---|---|---|---|---|---|
| 철수 — 노트북 2대 | 2 | 2 | 0 | 보임 | 보임(그대로) |
| 철수 — 복합기 1대만 | 1 | 0 | 1 | **안 보임** | **안 보임**(그대로) |
| 교체 — 교체 후 기기만, `before` 빔 ← 12/17 건 | 0 | 0 | 0 | **안 보임** | **보임 + `회수 기기 안 적힘`** |
| 철수 — 기기 줄이 통째로 없음 | 0 | 0 | 0 | 안 보임 | 보임(같은 취급) |

**정규식·조건 사본을 다른 파일에 만들지 말 것** — 네 곳(§2-3 ①②④⑤)이 모두 `confirmPickable` 을 import 해서 씁니다.

### 4-2. 손댈 네 곳

| # | 파일 | 바뀌는 것 |
|---|---|---|
| ① | `confirmSource.ts:190` | `itLines(c).length > 0` → `confirmPickable(c)` |
| ② | `confirmSource.ts:267` | `if (!itLines(c).length) continue;` → `if (!confirmPickable(c)) continue;` |
| ④ | `route.ts:80~81` | `usable`·`missingIds` 를 `confirmPickable` 로 |
| ⑤ | `actions.ts:629` | `if (!c \|\| !itLines(c).length)` → `if (!c \|\| !confirmPickable(c))` |

③(`listPendingReturnConfirms`)은 **그대로** — 줄 0 확인서는 `missing_units` 가 생길 수 없어 후보가 되지 않습니다.

> ②(찾기)에서 줄 0 확인서는 **자산번호·S/N 으로는 절대 안 잡힙니다**(줄이 없으니 비교할 게 없음).
> 업체명·순번·확인서 번호 글로만 잡힙니다(`findInConfirm` 의 `headMatch`).
> 그래서 기기 카드 위 `📋 이 기기가 든 확인서`(`ConfirmMatchBox` — 자산번호·S/N 으로만 찾음)에는 **절대 안 뜹니다.** 바뀌는 것 없음.

### 4-3. **줄 0 을 허용하면 깨지는 곳** — 전수 점검

| 곳 | 줄 0 일 때 지금 어떻게 되나 | 해야 할 일 |
|---|---|---|
| **체크표** `ConfirmChecklist` | 이미 빈 목록 안내가 있음 — `이 확인서에는 반출 보고 대상(데스크탑·노트북·모니터) 기기가 없어요.` + `들어옴 0 / 0` 진행 바 + `남은 것 없음` | 글을 이 경우에 맞게 **고치고**(§4-4), `progress.total === 0` 이면 진행 바·`남은 것 전부: 다음에 회수` 단추 숨김 |
| **남은 줄 검사** `confirmMatch.remainingLineProblems` | 줄이 없어 문제 0건 → 보내기를 **안 막음** | 그대로(맞는 동작) |
| **기기 ↔ 줄 검사** `checkUnitLines` | 기기가 `confirmLine: null` 이라 `lines[i] = null` → 문제 없음 | 그대로 |
| **보내기 서버 재확인(W7·P19)** `actions.ts checkConfirms` | **`gone` 으로 거절** ← 깨짐 | §4-2 ⑤ |
| **`confirm_ids` 잠금** `earlierReportsByConfirm` | `overlaps` 로 잘 찾음(줄과 무관) | 그대로 |
| **`missing_units`** | 빈 배열 | 그대로 |
| **확인서 사본** `confirmSnapshot` | `lines: []` 로 저장 — DB 검사(`confirms_is_array`)만 있고 **"줄 1개 이상" 제약 없음** | 그대로(**SQL 없음**) |
| **초안 되살리기** `draftStorage.readStoredConfirms` | `lines: []` 그대로 읽음 | 그대로 |
| **반출 끝 배지** `computeReturnProgress` | `if (!lines.length) continue;` → **결과에 아예 안 들어감** = `끝`으로도 `일부`로도 안 셈 | **그대로 둘 것**(§4-6) — 주석만 보강 |
| **목록 미회수** `unreturnedLines` | 줄이 없어 아무것도 안 더함 | 그대로 |
| **목록 요약** `confirmSummaryOf` | `{total:0, inCount:0, missingCount:0}` → 목록 줄에 `0대 중 0대` | 글 한 줄(`회수 기기 안 적힘`)만 — **선택**(§9) |
| **상세 상자** `ConfirmSummaryBox` | `0대 중 0대 들어옴`, 테두리 색 없음 | 한 줄 안내(선택) |
| **상세 `나머지 보고 쓰기`** | 줄이 없어 `remainHref` 없음 | 그대로(맞는 동작) |
| **보고 상세의 확인서 다시 읽기** `WithdrawalDetail`(mode `ids`) | **"없어진 확인서"로 봄** ← 깨짐 | §4-2 ④ |
| **`?confirm=<id>` 로 바로 열기** | `그 확인서를 찾지 못했어요(… IT 기기 줄이 없어요)` ← 깨짐 | §4-2 ④ |
| **확인서 그림**(`useConfirmImages`) | 영업 양식 HTML 을 그대로 캡처 — **줄과 무관하게 잘 만들어짐** | 그대로(이것이 D2 "어느 건이었는지"의 근거가 됨) |
| **카톡 글** `message.ts` | `확인서 : R-… 교체 (IT 0대 중 0대 들어옴)` + 기기마다 `(확인서 없음)` | §4-5 |

### 4-4. 기기를 **손으로 적는 길** — 이미 있습니다

`flow === 'confirm'` 화면에는 체크표 아래에 **`확인서에 없는 기기`** 칸이 이미 있고 `＋ 확인서에 없는 기기` 단추로 카드를 더합니다
(`WithdrawalForm.tsx` 2961~2985 줄 근처). 그 카드는 자산번호·S/N 으로 **임대리스트를 찾고** `이 기록이 맞아요` 로 이어 붙이는 평소 카드 그대로입니다.
보내기 전 검사도 이미 있습니다 — `들어온 기기가 없어요 — 체크표에서 들어온 줄을 체크하거나 '＋ 확인서에 없는 기기'를 넣어 주세요.`

**그래서 새로 만들 것은 두 가지뿐**입니다.

1. **빈 기기 카드 한 장 자동**(`addConfirm`) — 줄 0 확인서를 골랐는데 손으로 적을 카드가 하나도 없으면 빈 카드 1장을 넣어 줍니다.
   (지금은 확인서로 갈 때 `isBlankUnit` 카드를 지우므로, 줄 0 확인서를 고르면 **빈 화면**이 됩니다.)
2. **안내 글** — 체크표 자리에 주황 한 줄:

```
⚠ 이 확인서에는 회수할 기기가 안 적혀 있어요(영업이 교체 전 기기를 안 적었어요).
  아래 ‘확인서에 없는 기기’에 가져온 기기를 직접 적어 주세요 — 확인서 번호는 보고에 남아요.
```

> 섹션 제목은 바꾸지 않습니다("확인서에 없는 기기" 그대로) — 확인서가 여러 장(한 장은 줄 있음, 한 장은 줄 0)일 수 있어 제목을 바꾸면 더 헷갈립니다.

### 4-5. 카톡 글 — **두 줄만**, 글자까지 같아야 하는 경우는 안 깨짐

지금 글(`lib/withdrawal/message.ts`)에서 줄 0 확인서는 이렇게 나갑니다:

```
확인서 : R-000000-01 교체 (IT 0대 중 0대 들어옴)      ← 보기 이상함
기기 : 2대 (품목 / 모델명 / 시리얼 / 자산번호)
1) 데스크탑 / … (확인서 없음)                          ← 전부 '확인서 없음' 이라 틀린 느낌
2) 모니터 / … (확인서 없음)
```

**고칠 두 곳**(둘 다 `buildWithdrawalMessage` 안, 보내는 길·`enqueueOutbox`·차지 규칙은 **0줄 변경**):

| 고칠 것 | 지금 | 바뀐 뒤 |
|---|---|---|
| 확인서 줄 | `확인서 : {번호} {종류} (IT {total}대 중 {inNow}대 들어옴)` | `total === 0` 이면 → `확인서 : {번호} {종류} (회수 기기 안 적힘 — 손으로 적음)` |
| 기기 꼬리표 | `withConfirm = confirms.length > 0` | `withConfirm = confirms.some((c) => c.total > 0)` |

**왜 안 깨지나(꼭 확인할 것)**

- "확인서 없는 보고의 글은 예전과 글자까지 같아야 함"(`message.ts` 머리 주석) → `confirms` 가 비면 두 곳 다 안 걸림. **같음.**
- 확인서가 **있는** 보고도 글자까지 같아야 합니다 → **지금까지 저장된 모든 보고의 확인서 사본은 `total ≥ 1`** 입니다.
  근거: 사본(`confirmSnapshot`)의 `lines` = `itLines(c)`(전부 `selectable`) → `confirmProgress.total` = 그 줄 수 ≥ 1.
  줄 0 확인서는 **지금은 고를 수가 없으므로** 저장된 보고 중 `total === 0` 인 것은 **하나도 없습니다**.
  → `confirms.some(c => c.total > 0)` 은 옛 보고 전부에서 `confirms.length > 0` 과 **같은 값**. **글자 변화 0.**
- 두 확인서(줄 있음 + 줄 0)를 같이 고른 보고는 `some(...)` 이 참 → 꼬리표가 지금과 같게 나옵니다(손으로 더한 기기 = `(확인서 없음)`). 맞는 동작.

> 이 변경은 **카톡으로 나가는 글**을 바꿉니다 → **integration-rules 전후 검사 필요**(보내는 길은 안 바뀌지만 규칙상).
> 그리고 **Node 로 옛 보고 글 비교**(§7 K1·K2)를 꼭 할 것.

### 4-6. 줄 0 확인서를 **'다 회수함'으로 잘못 세지 않게**

`computeReturnProgress` 는 `if (!lines.length) continue;` 라서 줄 0 확인서는 **결과에 안 들어갑니다**
→ `/confirm-form` 의 `📥 반출 끝` 배지도, 반출 고르기 카드의 `📥 반출 끝` 도 **안 뜹니다**. = 잘못 "끝"으로 세는 일은 **지금도 없습니다.**

**지키는 방법 세 가지**

1. `returnProgress.ts` 를 **안 고칩니다.** 그 `continue` 줄 위에 주석을 더합니다 —
   `// 줄 0 확인서(영업이 회수 기기를 안 적음)는 결과에 넣지 않음. '끝(done)'으로 만들면 영업 목록에 '반출 끝'이 떠 미회수를 못 봄 — 2026-12-18`
2. `ReturnDone.state` 에 새 값(`'noline'` 같은)을 **이번에 넣지 않습니다.** 넣으면 `returnBadgeLabel`·`SalesConfirmTable`(배지·접기)·`ConfirmPicker`(`isDone`·`finished`) 네 곳이 같이 바뀝니다(§10 Q5).
3. 대신 **"이미 보고를 썼는지"만** 고르기 카드에 보여 줍니다 — route 가 이미 읽는 `earlierReportsByConfirm` 결과(`progressReports`)에서,
   **줄 0 확인서에 한해** `{ reportId, reportDate, reports }` 를 응답 새 칸 `noLineReports` 로 실어 줍니다(추가 읽기 **0**).
   카드 글: `이미 반출 보고 1건에 들어 있어요 (12/17) · 보고 보기`
   → 줄 0 확인서는 🔒 잠금이 구조적으로 불가능하므로(줄이 없음) **같은 건을 두 번 보고하는 것을 막아 주는 유일한 표시**입니다.

### 4-7. 근본은 영업 쪽 — 그와 별개로 우리는 안 막힘

- **근본 해결** = 영업 확인서(교체)에 **교체 전 기기**(`replace_info.before`)를 적는 것. 다른 교체 건들은 `회수 데스크탑 1` 이 적혀 있어 정상으로 나옵니다.
  → 사용자가 영업 담당에게 "교체 확인서에 회수할 기기(교체 전)를 적어 달라"고 전달. **우리가 영업 표에 쓰는 코드는 만들지 않습니다**(영업 되돌려 쓰기 없음 — D4, 2026-11-26 결정).
- **우리 쪽 범위** = "안 적혀 있어도 IT 일이 멈추지 않게" 까지. 즉 ⓐ 목록에 보이고 ⓑ 고를 수 있고 ⓒ 손으로 적어 보내지고 ⓓ 확인서 번호·그림이 보고에 남는 것.
  **안 하는 것**: 우리가 영업 확인서의 빈 줄을 채워 주기, 교체 전 기기를 짐작해서 만들어 주기, 영업에 알림 보내기.
- 영업이 **나중에** 회수 줄을 채우면: 우리가 손으로 적은 기기는 그 줄과 **안 이어집니다**(보고의 기기에 `confirmLine` 이 없음)
  → 그 확인서는 `📥 반출 0/1 · 미회수 1` 로 보이고 📌 상자에도 안 뜹니다(보고의 `missing_units` 가 비어 있어서).
  **알고 가는 것**(§8-5) — 그래서 영업이 적는 게 먼저입니다.

---

## 5. SQL — **없음**

- 새 표·새 칸 **없음**. `it_withdrawal_reports.confirms`(jsonb) 에 `lines: []` 가 들어가는데 DB 검사는 `jsonb_typeof(confirms)='array'` 뿐이라 통과합니다.
- `confirm_ids` 는 그대로(최대 5개 검사 통과).
- 읽기만 늘어나므로 색인도 그대로(`it_withdrawal_reports_confirm_ids_idx` GIN 을 `overlaps` 가 씀).
- **만약** 나중에 "이 확인서는 안 할 거예요"(목록에서 치우기)를 만들면 그때 칸이 필요합니다 → 그때 `supabase/README.md` 순서표 **pull 뒤 마지막 번호 +1**(지금 다른 PC 가 번호를 쓰고 있으므로 번호를 미리 적지 않음) + sql-review.

---

## 6. 작업 분해

> 차례 = **C 먼저 → B 나중**. C 가 작고(12/17 건이 지금 아예 못 다루는 상태), B 의 목록에 C 로 살아난 확인서가 들어가기 때문입니다.
> B 를 먼저 하면 ⓐ 목록에서도 줄 0 확인서를 걸러 둬야 해서 일이 두 번 됩니다.

### 6-A. C — 회수 기기 안 적힌 확인서 (반나절)

| # | 맡는 이 | 파일 | 할 일 | 끝났는지 어떻게 보나 |
|---|---|---|---|---|
| C-1 | **developer**(순수) | `lib/withdrawal/confirmLines.ts` | `confirmNoLines`·`confirmPickable` 두 함수 추가(import 0 추가) | `node --experimental-strip-types` 로 네 가지 경우 표(§4-1) 그대로 나오는지 |
| C-2 | **developer**(서버) | `lib/withdrawal/confirmSource.ts` 190·267 | 두 줄 교체 | tsc |
| C-3 | **developer**(서버) | `app/api/withdrawal/confirms/route.ts` 80~81 | `usable`·`missingIds` 교체 | tsc |
| C-4 | **developer**(서버) | `app/withdrawal/actions.ts` 629 | `gone` 판정 교체 + 글 손질 | tsc |
| C-5 | **developer**(순수) | `lib/withdrawal/message.ts` | 확인서 줄 `total===0` 분기 + `withConfirm` 계산(§4-5) | **K1·K2 Node 비교** |
| C-6 | **ui-designer** | `components/withdrawal/ui/ConfirmPicker.tsx` | 카드에 `회수 기기 안 적힘` 배지(`wd-badge tone-warn`)·안내 한 줄(`wd-cf-card-flag`)·`noLineReports` 줄 | 배포 화면 1920·1280·390 |
| C-7 | **ui-designer** | `components/withdrawal/ui/ConfirmChecklist.tsx` | `total===0` 이면 주황 안내(§4-4) · 진행 바·일괄 이유 단추 숨김 | 같음 |
| C-8 | **developer**(화면) | `components/withdrawal/WithdrawalForm.tsx` | `addConfirm` — 줄 0 이고 손으로 적을 카드가 0장이면 빈 카드 1장 | 손으로 흐름 따라가기 |
| C-9 | **developer** | `app/api/withdrawal/confirms/route.ts` + `lib/withdrawal/types.ts` | 응답 새 칸 `noLineReports?`(§4-6-3) — **추가 읽기 0** | tsc |
| C-10 | **integration-rules** | — | **카톡 글이 바뀜**(C-5) → 전후 검사 | 보내는 길 diff 0 확인 |
| C-11 | **qa-checker** | — | §7 검사실 조건 | |

**CSS 변경 0 목표** — `app/globals.css` 는 두 PC 가 잘 겹치는 파일입니다. 기존 `.wd-badge.tone-warn`·`.wd-cf-card-flag`·`.wd-cf-open` 만 씁니다.

### 6-B. B — 보고 안 쓴 확인서 목록 (반나절~하루)

| # | 맡는 이 | 파일 | 할 일 | 끝났는지 |
|---|---|---|---|---|
| B-1 | **developer**(순수) | `lib/withdrawal/config.ts` | `WITHDRAWAL_TODO_PAST_DAYS = 90` 한 줄(`WITHDRAWAL_FIELD_MAX` 에 **넣지 말 것**) | tsc |
| B-2 | **developer**(순수) | `lib/withdrawal/confirmMatch.ts` | `todoWindow(today)` + `cleanConfirmLookupRequest` 분기 | Node 로 창 계산 |
| B-3 | **developer**(타입) | `lib/withdrawal/types.ts` | `ConfirmLookupRequest` 한 줄 | tsc |
| B-4 | **developer**(서버) | `lib/withdrawal/confirmSource.ts` | `listReturnConfirmIdsByRange(range)` 추가 — **기존 함수 변경 0** | tsc |
| B-5 | **developer**(서버) | **새 파일** `lib/withdrawal/confirmTodo.ts` | ①②③ 엮기(§3-3). `import 'server-only'`, 로그는 code·건수·KB 만 | 고리(cycle) 없는지 `madge`/빌드 |
| B-6 | **developer**(서버) | `app/api/withdrawal/confirms/route.ts` | 분기 + `!progress[c.id]` 거르기 + 없을 때 글 | tsc |
| B-7 | **ui-designer** | `components/withdrawal/ui/ConfirmPicker.tsx` | 칩 `📝 보고 안 쓴 것` + 상자(§3-2, `.wd-cf-open` 재사용) | 1920·1280·390 |
| B-8 | **developer**(화면) | `components/withdrawal/WithdrawalForm.tsx` | 상태·읽기·캐시·🔄 때 비우기 | 손으로 |
| B-9 | **qa-checker** | — | §7 | |

**integration-rules 는 B 에는 필요 없음** — 구글시트·네이버·카톡·영업웹에 **아무것도 안 씁니다**(읽기만, 우리 DB).

### 6-C. 설명서·업데이트(둘 다 끝난 뒤)

- `lib/manual/docs/withdrawal.ts` — "확인서 고르기" 꼭지에 칩 하나 + "회수 기기 안 적힌 확인서" 설명, `updated` 날짜.
- `lib/releases.ts` 맨 위 한 줄(쉬운 말).
- `CLAUDE.md` "반출(회수) 기기 보고" 절에 두 줄(규칙·주의).

---

## 7. §검사실 조건 (배포 전에 꼭)

| # | 조건 |
|---|---|
| **K1** | **확인서 없는 보고의 카톡 글이 글자까지 예전과 같음** — Node 로 옛 입력 몇 개를 `buildWithdrawalMessage` 에 넣어 전·후 문자열 비교(`===`) |
| **K2** | **확인서가 있는 옛 보고의 글도 글자까지 같음** — `confirms[].total ≥ 1` 인 입력(1장·2장·`inEarlier > 0`·`missing` 1개/여러 개)으로 같은 비교 |
| **K3** | **복합기만 있는 철수 확인서가 목록에 안 나옴** — `confirmPickable` 단위 시험(§4-1 네 줄 표 그대로) |
| **K4** | **`computeReturnProgress` 가 줄 0 확인서를 결과에 안 넣음**(= `📥 반출 끝` 배지가 안 뜸) — 단위 시험으로 고정 |
| **K5** | **보내기 거절은 살아 있음** — 줄이 **있었는데** 영업이 지워 기기가 가리키던 줄을 못 찾으면 여전히 `needRecheck confirm_changed` 로 거절(`checkUnitLines.gone`) |
| **K6** | **`mode:'ids'` 가 줄 0 확인서를 돌려줌** — `?confirm=<id>`·`다시 불러오기`·**보고 상세**가 "없어진 확인서"로 보지 않음 |
| **K7** | **쓰기 0** — 바뀐 파일 전체에 `enqueueOutbox`·`updateAssetInSheet`·`syncPrepTitleTag`·`.insert(`·`.update(`·`.upsert(` 가 **없음**(grep). `revalidatePath` 도 없음 |
| **K8** | **새 mode 가 읽는 양** — 배포 뒤 `[withdrawal] 확인서 unreported — …KB` 로그를 실제로 보고 **응답 포함 300KB 이하**인지. 넘으면 `WITHDRAWAL_TODO_PAST_DAYS` 를 60 으로 |
| **K9** | **폴링 0** — 새 상자는 칩을 누를 때 1번 + `🔄` 뒤 1번만. `setInterval`·`useAttentivePolling` 안 붙임 |
| **K10** | **📌 상자(`mode:'open'`)가 한 글자도 안 바뀜** — `listPendingReturnConfirms` diff 0 |
| **K11** | **보고가 있는 확인서는 새 목록에 안 나옴** — 줄 0 확인서로 보고를 하나 쓴 뒤 칩을 다시 눌러 사라지는지(§3-4 ①②③ 의 "보고 있음" 판정이 줄 0 에도 먹히는지) |
| **K12** | **핸드폰 390px** — 칩 다섯 개가 두 줄로 접히고 넘치지 않음, 카드 글자 안 잘림. 1920·1280 도 |
| **K13** | **Supabase 오류 글이 화면·로그에 안 나감** — 새 읽기도 `code` 만(`details` 에 줄 값이 통째로 들어옴) |
| **K14** | **SQL 0** — `supabase/` 폴더 diff 0 |
| **K15** | `npx tsc --noEmit` · `npm run build` 통과 |

---

## 8. 위험 · 알고 가는 것

1. **줄 0 확인서는 중복 보고를 막는 🔒 잠금이 없습니다.** 줄이 없으니 "이미 들어옴"을 걸 자리가 없습니다 → 막는 것은 카드의 `이미 반출 보고 1건에 들어 있어요` 표시 하나뿐(§4-6-3). 같은 건을 두 번 보고하면 카톡이 두 번 갑니다.
2. **줄 0 확인서는 `/confirm-form`(영업 확인서 목록)에 반출 배지가 안 뜹니다.** 영업 쪽에서는 "IT 가 처리했는지" 안 보입니다. 띄우려면 `ReturnDone` 에 새 state 가 필요합니다(§10 Q5).
3. **날짜가 없는 철수·교체 확인서는 어디에도 안 보입니다**(지금도 그렇습니다). `day`·`find`·새 mode 가 모두 `delivery_date` 범위로 읽습니다. 영업이 날짜를 안 넣은 건은 검색으로도 못 찾습니다 — 고치려면 `readReturnLinesByRange` 처럼 `delivery_date is null + first_seen_at` 갈래를 더해야 합니다(**이번 범위 밖**).
4. **새 목록에는 "영영 보고를 안 쓸 건"이 섞입니다** — 상대방(위탁사)이 가져간 건, 직송, 고객이 그냥 보관하기로 한 건. 90일이 지나면 저절로 빠집니다. 치우는 단추는 없습니다(§10 Q4).
5. **영업이 나중에 회수 줄을 채우면 우리 보고와 안 이어집니다**(§4-7) — 그 확인서는 `📥 반출 0/1 · 미회수 1` 로 남고 📌 에도 안 뜹니다. **근본은 영업이 먼저 적는 것.**
6. **상한 100 뒤에 거르기** — ③ 처리여부 `취소`·복합기만 있는 확인서는 100장을 읽은 **뒤** 빠지므로 보이는 수가 100보다 적을 수 있습니다(숫자가 줄어 보임). 일부러 그렇게 합니다(먼저 거르려면 읽는 양이 늘어남).
7. **전송량** — 새 목록은 날짜 목록의 10배쯤 읽습니다. **칩을 누를 때만 + 화면당 1번 기억**이 지켜져야 합니다. 나중에 누가 "열 때 저절로"로 바꾸면 전송량이 바로 늘어납니다 → 코드 주석에 못 박을 것.
8. **import 고리** — `confirmSource` ↔ `returnProgressSource` 는 이미 한 방향 import 가 있습니다. 새 코드를 `confirmSource` 에 넣으면 고리가 됩니다 → **반드시 새 파일 `confirmTodo.ts`**.
9. **`WITHDRAWAL_CONFIRM_PAST_DAYS`(60)를 늘리지 말 것** — 늘리면 날짜칸 범위·검사 글·**검색(find)이 읽는 양**이 같이 바뀝니다.
10. **같은 날 다른 작업과 겹침** — `lib/withdrawal/*` 를 들고 있는 다른 작업(반출 재고·확인서 그림)과 **같은 날 하지 말 것**. `app/globals.css` 는 아예 안 건드리는 쪽으로 설계했습니다.

---

## 9. 하지 않을 것 (범위 밖)

- 영업 확인서에 **우리가 쓰기**(교체 전 기기 채워 주기·알림 보내기) — 영업 되돌려 쓰기는 없음(2026-11-26 D4).
- **"이 확인서는 안 할 거예요" 치우기** — 새 칸·새 표가 필요. 목록이 시끄러우면 그때 따로(§10 Q4).
- `ReturnDone` 에 새 state 넣기 / `/confirm-form` 배지 바꾸기(§10 Q5).
- 날짜 없는 확인서 살리기(§8-3).
- `mode:'open'`(📌) 의 뜻·읽는 법 바꾸기 — **한 글자도 안 바꿈**.
- 날짜 ±1일(`WITHDRAWAL_CONFIRM_PICK_SPAN_DAYS`) 넓히기 · `WITHDRAWAL_CONFIRM_PAST_DAYS` 늘리기.
- 보고를 **자동으로** 만들어 주기(줄 0 확인서라도 사람이 기기를 적어야 함).
- 반출 보고 목록·상세 화면 새로 만들기(요약 글 한 줄은 선택 작업).
- 구글시트·네이버·카톡·works·영업웹 창구 — **전부 변경 0**.

---

## 10. 사용자에게 물을 것 (추천안 먼저 — 「추천대로」라고만 답해 주셔도 됩니다)

| # | 물음 | **추천안** | 왜 묻나 |
|---|---|---|---|
| **Q1** | "아직 처리 안 된"은 **반출 보고를 한 번도 안 쓴 확인서**로 보면 될까요? (미회수가 남은 것은 이미 맨 위 📌 상자가 날짜와 상관없이 보여 주고 있어요) | **예** — 새 목록은 "보고를 안 쓴 것", 📌 는 "다 안 들어온 것". 둘이 위아래로 같이 보이니 결과는 "지난 것 중 처리 안 된 게 다 나옴" 입니다 | 둘을 한 목록에 섞으면 같은 줄이 두 번 보이거나 숫자가 헷갈립니다 |
| **Q2** | **얼마나 지난 것까지** 보여 드릴까요? | ~~90일(석 달)~~ → **사용자 답: 10일**(2026-12-18). 원래 추천 근거: 그보다 오래된 것은 사실상 "안 하기로 한 건"이고, 기간을 늘릴수록 화면을 열 때 읽는 양이 늘어 다른 팀과 같이 쓰는 한도를 씁니다 | 무제한이면 "영영 안 할 건"이 쌓여 목록을 안 믿게 됩니다 |
| **Q3** | 단추 이름과 자리 — **`📝 보고 안 쓴 것`** 을 `내일` 과 `다른 날` 사이에 둘까요? | **예.** `다른 날`(날짜 하나 고르기)은 지금 그대로 둡니다 | 말씀하신 "다른 날 눌렀을 때"를 날짜 고르기와 섞으면 특정 날짜를 볼 길이 없어집니다 |
| **Q4** | 목록에 **"이건 안 할 거예요"로 치우는 단추**가 필요할까요? | **이번엔 안 만듦(사용자 확정)** — 90일이 지나면 저절로 빠집니다. 써 보시고 시끄러우면 그때(그때는 DB 칸이 하나 늘어 SQL 이 필요합니다) | 지금 만들면 새 칸·SQL·동시 수정 규칙까지 붙습니다 |
| **Q5** | **회수 기기가 안 적힌 확인서**도 영업 확인서 목록(`/confirm-form`)에 `반출 보고 씀` 표시를 띄울까요? | **이번엔 안 띄움** — 띄우려면 배지 계산을 네 곳에서 같이 고쳐야 하고, 잘못하면 **"반출 끝"으로 잘못 보일** 위험이 있습니다. 반출 화면에서는 `이미 반출 보고 1건에 들어 있어요` 로 보입니다 | 영업 쪽 숫자가 틀리면 미회수를 놓칩니다 |
| **Q6** | 새 목록을 **고르기 화면을 열 때 저절로** 보여 드릴까요, **누를 때만**? | **누를 때만**(화면당 1번 기억). 저절로 읽으면 반출 보고를 쓸 때마다 10배를 읽어 다른 팀과 같이 쓰는 전송량을 씁니다 | 한 번 읽는 양이 날짜 목록의 10배쯤입니다 |
| **Q7** | (알려 드리는 것) 영업에 **"교체 확인서에 회수할 기기(교체 전)를 적어 달라"** 고 전해 주시겠어요? | 적혀 있으면 체크표로 바로 되고, 안 적혀 있어도 이제 손으로 적어 보낼 수 있습니다. 다만 **나중에 적어도 우리 보고와는 안 이어집니다** | 근본 해결은 영업 쪽입니다 |

---

### 덧 — 이번에 **안 바뀌는 것** (사용자에게 안심시킬 말)

- IT재고 구글시트·네이버 캘린더·카톡방·영업웹 창구 — **아무것도 안 바뀝니다**(카톡은 글 한 줄만, 그것도 "회수 기기가 안 적힌 확인서"를 고른 보고에서만).
- 지금 쓰는 `어제·오늘·내일` 목록, 📌 상자, 검색칸, `확인서 없이 쓰기` — **그대로**.
- 이미 보낸 보고·저장된 확인서 사본·반출 끝 표시 — **그대로**.
- Supabase 표·칸 — **하나도 안 늘어납니다(SQL 없음)**.
