# 자산번호 겹침 띠 넓히기 — 임대리스트 임대중 표시 · 미확인·0 포함 (/ IT 재고 리스트) — 설계 2026-12-30

> **읽는 차례**: 맨 위 **§0 결정 표**가 본문보다 우선합니다. 본문과 어긋나면 §0 이 맞습니다.
> 조사 기준 = 2026-12-30 `main` 의 코드. **읽기만 했습니다** — 구글시트·Supabase·네이버·카톡·works·영업웹을 실제로 부르지 않았고,
> `npm run dev`·`build`·Playwright 도 돌리지 않았습니다. 숫자는 코드를 읽어 센 것과 CLAUDE.md 에 적힌 실측값입니다.
> 이 문서는 **설계안**입니다. 코드는 한 줄도 안 바꿨습니다.

---

## §0 사용자 요청과 결정 표

사용자 요청(2026-12-30, 원문):

> 이부분도 임대리스트에 임대중인거 표시해줘 자산번호 겹치는거 미확인 , 0 포함해서

지금 화면의 그 띠: `⚠ 자산번호가 겹친 기기 2대 (번호 1개)` `🔴 둘 이상 임대 중 1개` `어느 기기인가요`

**읽은 뜻(두 가지)**
1. 띠에 **임대리스트(works) 기준 "임대중"** 을 표시 — 지금 `🔴 둘 이상 임대 중` 은 **IT재고 위치**(시트에서 넘어온 `임대중` 글자) 기준입니다.
2. 겹침 목록의 범위를 **`미확인`·`0` 까지** 넓히기 — `0` 은 지금도 목록에 있고(접힌 ③), `미확인`·`없음`·`미부착` 은 아예 빠져 있습니다.

**사용자 답** — 아직 못 받음. §10 의 **Q1~Q5** 를 먼저 받고 시작합니다. 아래 D 표는 기획실이 정한 기본값이고,
Q1~Q5 의 답으로 **D4·D6·D9·D13·D19** 가 바뀔 수 있습니다.

| # | 정한 것 | 까닭 |
|---|---|---|
| **D1** | **SQL 0 · 새 표 0 · 새 칸 0 · 새 환경값 0 · 새 스위치 0** | 쓰는 것이 없고, 읽을 값(works `rental_status`)은 이미 읽고 있는 칸입니다 |
| **D2** | **어디에도 한 글자도 안 씀** — 구글시트·네이버·카톡·works·영업웹·Supabase 전부 **읽기만** | 띠는 "알려 주기"만 하는 자리입니다. `revalidatePath` 0 · 캐시 0 · 폴링 0 |
| **D3** | 영업웹 창구 세 곳(`lib/stockExport/*`)·`lib/inventory/sheets.ts` **diff 0** | 겹침 판정은 밖으로 나가는 값이 아닙니다 |
| **D4** | ★ **works 는 띠를 펼칠 때(`어느 기기인가요`) 딱 1번** 읽습니다. 화면을 열 때는 지금처럼 **서버 질의 0** | `/`(IT 재고 리스트)는 가장 자주 여는 화면입니다. 열 때마다 works 를 부르면 모두가 느려집니다(Q1) |
| **D5** | 읽는 길 = **works 실시간 먼저 → 실패하면 사본 `it_rental_list` + 주황 한 줄 → 둘 다 실패면 "못 읽었어요"**. 못 읽음을 **0 으로 보지 않음** | 반출 찾기(`lookupRental`)가 쓰는 **이미 있는 규칙** 그대로. CLAUDE.md "새 화면은 사본을 새로 만들지 말고 works 를 바로 읽을 것" |
| **D6** | ★ 새 works 코드를 **안 만듦** — `lib/withdrawal/rentalLookup.ts lookupRentalMany` 를 **그대로 부릅니다**(번호만 넘김) | 그 함수가 works→사본 되돌리기·창구/옛길 스위치·같은 판정을 이미 다 갖고 있습니다. 두 번째 길을 만들면 두 화면 숫자가 갈라집니다 |
| **D7** | `WORKS_SOURCE` 에 **새 묶음을 안 만듦** — `lookup`(지금 `'open'`)을 그대로 씁니다 | 같은 호출자·같은 읽기 권한. 되돌리기도 그 한 줄로 같이 됨 |
| **D8** | **한 번에 물어보는 번호 상한 `DUP_RENTAL_LOOKUP_MAX = 10`**. 넘으면 works 를 **안 읽고** "겹친 번호가 너무 많아요" 한 줄 | 번호 하나 = works 호출 1~2번. 지금 겹친 번호는 **1개**(CLAUDE.md 실측 P1024)라 사실상 1번입니다 |
| **D9** | ★ **works 로 물어보는 묶음 = "진짜 번호 꼴" 만**(`looksLikeAssetId` 통과 + `isOddAssetId` 아님 + `isNoAssetIdText` 아님) | `미확인`·`0` 으로 임대리스트를 찾으면 **같은 기기인지 가릴 수가 없습니다**(서로 다른 기기가 같은 글자를 쓰는 것). §3-5(Q2) |
| **D10** | 번호 꼴이 아닌 묶음(`0`·`미확인`)도 **임대중 수는 보여 줌** — 다만 **IT재고 위치 기준**이라고 글자에 적음 | 사용자가 바라는 "미확인·0 포함해서 임대중 표시"를 **거짓말 없이** 채우는 길. 번호가 없으니 임대리스트로는 가릴 수가 없습니다 |
| **D11** | ★ **`skipAssetIdCheck`·`isNoAssetIdText`·`isOddAssetId`·`dupAssetKeySet` 본문을 한 글자도 안 바꿈** | 이 넷을 쓰는 곳이 **일곱 군데**(§4-2). 하나라도 바꾸면 `/inventory-migration` 점검 숫자·오버홀 판·PC 유지보수 창이 같이 움직입니다 |
| **D12** | 넷째 덩이는 **새 순수 함수 `noIdDupKeySet`**(같은 파일에 **더하기만**)로 따로 셈 | D11 을 지키면서 목록만 넓히는 길 |
| **D13** | ★ 띠 **제목 숫자**(`겹친 기기 n대 (번호 m개)`)는 **지금 뜻 그대로** — 넷째 덩이를 더하지 않음. 넷째는 **따로 칩**(`번호 대신 글자 k개`) | CLAUDE.md: 이 숫자는 `/inventory-migration` 의 `겹친 자산번호` 와 **같아야 합니다**. 더하면 두 화면이 어긋남(Q3) |
| **D14** | 🔴 **`둘 이상 임대 중` 승격은 ①(진짜 번호 꼴) 묶음만** — `0`·`미확인` 묶음은 승격 안 함 | 공유기 20대가 전부 `없음` 이고 전부 나가 있으면 **매일 빨간 불**이 켜집니다(2026-12-19 에 뺐던 바로 그 시끄러움) |
| **D15** | works 를 못 읽었을 때 🔴 기준은 **지금처럼 IT재고 위치** — 칩 글자에 `(IT재고 위치 기준)` 을 붙임 | 모름을 0 으로 만들지 않기. 지금 보던 경고가 사라지지도 않음 |
| **D16** | 덩이 수는 **셋 → 넷**. ① 둘 이상 임대 중 · ② 보통 겹침 · ③ 번호 꼴이 아닌 값(접힘) · **④ 번호 대신 글자가 적힌 값(접힘, 새로)** | ③ 과 ④ 는 뜻이 다릅니다 — ③ 은 `0`·`1234`(숫자만), ④ 는 `없음`·`미확인`·`미부착`·`위탁`(영문·숫자가 **하나도** 없음) |
| **D17** | 브라우저로 가는 works 칸은 **셋뿐** — `순번`·`거래처명`·`임대중 여부`. **펼치기(`...r`) 금지** | 연락처·주소·금액·계약일은 `rentalLookup` 이 **읽지도 않습니다**. 더 보내지 않게 서버가 칸 이름을 적어 옮겨 담음 |
| **D18** | CSS 는 **있는 파일** `components/inventory/dupAsset.css` 에 더함(접두 `.dup-`). `app/globals.css` **diff 0** | 두 PC 가 자주 겹치는 파일 |
| **D19** | **핸드폰(≤640)에서도 보임**(지금과 같음). 펼치기 단추도 그대로 | 띠는 읽기만 하는 자리라 잘못 눌러도 되돌릴 것이 없습니다(Q5) |
| **D20** | **integration-rules 안 끼움**(바깥에 **쓰는** 코드가 0 줄). 다만 works 를 **부르는 새 자리**가 생기므로 구현 뒤 한 번 보게 하는 것을 권함 | CLAUDE.md 규칙은 "시트 쓰기·네이버·카톡 **쓰는** 코드 수정" |
| **D21** | **sql-review·db-schema 할 일 없음**(D1) | |
| **D22** | 되돌리기 = **화면 파일 한 줄**(`DUP_RENTAL_LOOKUP_ENABLED = false`) → 띠가 works 를 안 부르고 **2026-12-24 판과 글자까지 같아짐** | 조각 B 만 끄는 비상 스위치. 조각 A(넷째 덩이)는 서버를 안 부르므로 따로 끌 것 없음 |

---

## 1. 한 줄 목표 · 쓰는 사람

**자산번호가 겹친 기기 띠에서 "임대리스트(works)에 임대중 줄이 몇 개인지"를 같이 보여 주고,
`미확인`·`없음` 처럼 번호 대신 글자가 적힌 줄도 목록에 넣습니다.**

- **쓰는 사람 = IT 팀원 PC**(어느 쪽 번호가 틀렸는지 판단하고 `🔢 자산번호 바꾸기` 로 고치는 사람).
- **핸드폰에서도 보임** — 창고·현장에서 "이 기기 번호가 겹쳤네"를 확인만 합니다(고치는 단추는 원래 PC 만).
- 지금은 띠가 **IT재고 위치**만 보고 `둘 이상 임대 중` 이라고 말하는데, 그 값은 구글시트에서 넘어온 값이라
  **임대리스트가 진짜로 어떻게 되어 있는지**는 `/pc-lifecycle` 이나 임대리스트 화면을 따로 열어야 알 수 있었습니다.

---

## 2. 지금 어떻게 되어 있나(조사 결과)

### 2-1 띠가 어떻게 세고 있나

| 자리 | 지금 |
|---|---|
| 세는 규칙 | 순수 `lib/inventory/assetIdDup.ts` — `dupAssetKey`(NFKC·공백 뗌·대문자) · `dupAssetKeySet`(2줄 이상인 열쇠) |
| 빼는 줄 | `skipAssetIdCheck`(= `isNoAssetIdText` — 영문·숫자가 **하나도** 없는 글자: `없음`·`미부착`·`위탁`·`-`·`미확인`) |
| 따로 묶는 줄 | `isOddAssetId`(영문이 **하나도** 없음: `0`·`1234`) → 접힌 ③ 덩이. **빼지는 않음** |
| 🔴 임대중 | `components/inventory/DupAssetWarn.tsx:81` — `rows.filter((r) => r.status === RENTED_STATUS).length` = **IT재고 위치가 `임대중`** |
| 서버 질의 | **0** — `components/InventoryPage.tsx:191` 가 이미 들고 있는 `items` 로만 셈 |
| 띠 자리 | `InventoryPage.tsx:863` — 출고 예정 상자 **아래**, 세부 구분 패널 **위** |

### 2-2 ★ 발견 A — `미확인`·`없음` 기기는 **이미 앱에서 못 고칩니다**(띠가 안 알림)

`lib/inventory/assetStore.ts readRowUpdateRow`(줄 수정·사양·지우기가 전부 지나는 길)는
**`skipAssetIdCheck` 를 보지 않습니다.** 같은 글자가 살아 있는 줄이 2개 이상이면 그대로 `duplicate` 로 거절합니다
(`assetIdKey` = `overhaulAssetKey` = NFKC·공백 뗌·대문자 → `미확인` 끼리 전부 한 열쇠).

> 그래서 지금은 **"경고는 안 뜨는데 수정은 막히는"** 상태입니다 — 2026-12-19 에 걱정했던 것의 **정반대**.
> 공유기 20대(`없음`)도 위치·비고·사양을 못 고치고, 사람은 까닭을 화면 어디에서도 못 봅니다.

이것이 ②(미확인 포함)를 하는 **기능상의 근거**입니다. 사용자 취향 문제가 아닙니다.

### 2-3 ★ 발견 B — works 기준 "임대중 줄이 N개"는 **이미 다른 화면이 셉니다**

`lib/pcLifecycle/rules.ts:184`

```
if (active >= 2) return [{ code: 'status_mismatch', text: `임대리스트에 이 번호의 임대중 줄이 ${active}개예요` }];
```

`/pc-lifecycle`(PC 세대·교체 검토)은 works 를 **통째로**(≈24,000줄) 읽어 번호마다 셉니다.
그 화면은 가끔 여는 화면이라 괜찮지만, **IT 재고 리스트에 그 방식을 그대로 붙이면 안 됩니다**(§3-2).

판정 글자는 **세 곳에 사본**이 있습니다(전부 같은 정규식 `/임대\s*중/`):
`lib/pcLifecycle/rules.ts isRentingStatus` · `lib/inventory/rentalGapRules.ts isRenting` · `lib/pcLifecycle/load.ts:54`.
→ **새 사본을 또 만들지 말 것.** 이 설계는 `rentalLookup` 이 돌려주는 `RentalRecord.status` 를 `isRentingStatus` 로만 봅니다.

### 2-4 ★ 발견 C — 띠에 **안 나오는** 진짜 위험이 있음(범위 밖, §9)

이 띠는 **IT재고에 줄이 2개인 번호**만 보여 줍니다. **IT재고엔 한 줄인데 works 에 임대중 줄이 2개**인 번호는
이 띠에 아예 안 뜹니다. 그건 `/pc-lifecycle` 의 `status_mismatch` 가 잡습니다 — 띠 아래 한 줄로 안내만 합니다.

---

## 3. 데이터 설계

### 3-1 임대리스트를 어떻게 읽을까 — 세 안

| 안 | 어떻게 | works 호출 | Supabase | 좋은 점 | 나쁜 점 |
|---|---|---|---|---|---|
| **ⓐ 겹친 번호만 물어보기 (추천)** | `lookupRentalMany([{assetId:'P1024'}, …])` — 번호 ≤10개 | **번호당 1~2회**(지금 1개 → 1~2회) | 0(works 성공 시) | 정확(실시간) · 쌈 · **새 코드 거의 0** | works 가 느리면 띠 펼치기가 1~3초 |
| ⓑ 사본 `it_rental_list` 만 | `.or(asset_code.ilike."X")` 한 번 | 0 | **1번**(가장 쌈) | 제일 빠름 · 실패 거의 없음 | **낡음** — 사람이 `firstoa-works 대조 → 반영` 을 눌러야 갱신. 끝난 임대를 임대중으로 볼 수 있음 |
| ⓒ works 전체 읽기 | `fetchWorksAssetsForGap`(IT 품목·활성) ≈3,700줄 | 4~5쪽 | 0 | 번호 수와 무관 · 발견 C 까지 잡힘 | **5~10초 · 수 MB** — 자주 여는 화면엔 과함 |

**추천 = ⓐ**, 실패하면 ⓑ 로 떨어지고 주황 한 줄(`lookupRentalMany` 가 이미 그렇게 합니다 — `source: 'rental_copy'` + `warning`).
사본일 때는 **언제 것인지**도 같이 적습니다 — `lib/rentals/server.ts readRentalSyncedAt` + 순수 `lib/rentals/syncedView.ts rentalSyncWhen`(둘 다 이미 있음, Supabase **한 줄·한 칸** 읽기).

> ⓐ 를 고른 까닭 하나 더: `lookupRentalMany` 는 `prepareInput` 이 **`/^[A-Z0-9._-]{1,30}$/` 를 통과하지 않는 글자를 먼저 거릅니다**
> → `미확인` 같은 한글은 works 를 **부르기도 전에** 막힙니다(공짜 안전장치).

### 3-2 서버 호출 수 — 늘어나는 양

| 무엇 | 지금 | 뒤 |
|---|---|---|
| 화면을 **열 때** (구글시트) | 0 | **0**(변화 없음 — `/` 는 2026-12 부터 앱 DB 만 읽음) |
| 화면을 **열 때** (Supabase) | 그대로 | **0 증가** |
| 화면을 **열 때** (works) | 0 | **0** ← D4 |
| 띠를 **펼칠 때** (works) | 0 | **번호당 1~2회**, 상한 10번호 → **최대 20회** · 보통 **1~2회** |
| 띠를 **펼칠 때** (Supabase) | 0 | **0**(works 성공) / **1~2**(사본으로 떨어졌을 때: 사본 조회 1 + `synced_at` 1) |
| 구글시트 | 0 | **0** |

**전송량**: works 창구 한 쪽은 최대 1,000줄·13칸입니다. 보통 자산번호는 찾아지는 줄이 한둘이라 **수 KB**.
`✎` 같은 다른 단추와 달리 **사람이 펼칠 때만** 도는 1회성이라 Supabase 월 250GB 통에 보이는 영향은 없습니다.

> **알고 갈 비용 하나**: 창구 찾기(`q`)는 다섯 칸에서 "글자가 들어 있으면" 다 줍니다. 아주 짧은 번호는
> 2쪽(2,000줄, 수백 KB)을 받고 `works_too_many` 로 버린 뒤 사본으로 떨어집니다(`openAssetCode` 에 이미 있는 길).
> **D9 로 `0` 류를 애초에 안 물어보는 것**이 이 비용을 피하는 길이기도 합니다.

### 3-3 브라우저로 가는 칸 (펼치기 금지)

서버가 **칸 이름을 적어** 옮겨 담습니다. `RentalCandidate` 를 통째로 보내지 말 것.

```
DupRentalGroup = {
  no: string;              // 물어본 자산번호(원문)
  renting: number;         // 임대리스트에서 '임대중' 인 줄 수
  lines: 2~5줄까지만 [{ seq: string; vendor: string; renting: boolean }]
  state: 'found' | 'none' | 'skipped' | 'error';
}
DupRentalRead = {
  source: 'works' | 'rental_copy';
  syncedWhen: string;      // 사본일 때만 '12-29 14:30', 아니면 ''
  warning: string;         // 사본 기준 주황 한 줄('' 이면 없음)
  groups: DupRentalGroup[];
}
```

**안 보내는 것**: 연락처·주소·금액·계약일·종료일·S/N·담당지역·works 줄 번호(`id`)·품목 판정.
(연락처·금액은 `rentalLookup` 이 **읽지도 않습니다** — `WORKS_COLS` 에 `contact_person`·`contact_phone`·`base_amount` 없음.)

**거래처명(`vendor`)은 보냅니다** — "어느 쪽 번호가 틀렸나"를 사람이 판단하려면 꼭 필요하고,
이 화면은 이미 기기 상세 창에서 업체명을 보여 줍니다. 로그·오류 글에는 **code 만**(거래처명 금지).

### 3-4 SQL — **0**

새 표·새 칸·새 색인·새 환경값·새 스위치가 **하나도 없습니다**. 읽는 값은 전부 이미 있는 칸입니다.
(CLAUDE.md "SQL 실행 요청을 최대한 줄일 것" — 이번 건은 ① jsonb 에 묻어가기도 필요 없는 **순수 읽기**입니다.)

### 3-5 `미확인`·`0` 묶음은 왜 임대리스트로 못 가리나

`미확인` 이 적힌 IT재고 줄이 5개 있고, works 에도 `asset_code` 가 `미확인` 인 줄이 30개 있다고 합시다.
**둘을 짝지을 방법이 없습니다** — 같은 글자일 뿐 같은 기기라는 근거가 0 입니다.
그래서 "임대리스트에 임대중 2줄" 이라고 말하면 **거짓말**이 됩니다.

→ 이 묶음은 **IT재고 위치 기준**으로 `IT재고에서 임대중 n대` 라고 적고, 한 줄로 까닭을 씁니다.
그게 사용자가 보고 싶어 하는 것(= 번호 없는 기기 중 몇 대가 나가 있나)을 **정직하게** 채웁니다.

> **S/N 으로 짝지을 수는 있습니다**(기기마다 works 한 번) — 미확인 20대면 works 20회. §9 로 미룹니다.

---

## 4. 규칙은 어디에

### 4-1 `lib/inventory/assetIdDup.ts` — **더하기만**(기존 함수 본문 diff 0)

```
/** 번호 대신 글자가 적힌 줄끼리 2줄 이상 묶인 열쇠(`없음`·`미확인`·`미부착`…) */
export function noIdDupKeySet(rows): Set<string>
```

`dupAssetKeySet` 과 **거울**입니다 — `skipAssetIdCheck(raw)` 가 **참인 줄만** 모아 2줄 이상인 열쇠를 돌려줍니다.
`dupAssetKeySet` 과 **결과가 절대 안 겹칩니다**(한쪽은 걸러낸 줄, 다른 쪽은 남긴 줄).
import 0 파일이라 `node --experimental-strip-types` 로 바로 시험할 수 있습니다.

> 한 줄짜리 `없음` 은 넣지 않습니다 — 살아 있는 줄이 하나면 `readRowUpdateRow` 가 막지 않습니다(= 고칠 수 있음).

### 4-2 ★ `skipAssetIdCheck`·`isNoAssetIdText`·`isOddAssetId`·`dupAssetKeySet` 을 쓰는 **모든 곳**

| # | 파일:줄 | 무엇에 | 이번에 바뀌나 |
|---|---|---|---|
| 1 | `components/inventory/DupAssetWarn.tsx:26,65,89` | 띠 — 덩이 나누기 | **바뀜**(덩이 넷 · `noIdDupKeySet` 더함). 기존 함수는 그대로 부름 |
| 2 | `components/InventoryPage.tsx:191` `dupAssetKeySet(items)` | 표의 `번호 겹침` 배지 열쇠 | **안 바뀜**(표 배지 범위 그대로 — Q4) |
| 3 | `components/InventoryTable.tsx:9,364` `dupKeys.has(dupAssetKey(…))` | 줄 배지 | **안 바뀜** |
| 4 | `lib/inventory/compare.ts:31,382,423,463` | `/inventory-migration` 점검 `dup_asset_id`·`blank_asset_id`·숫자 카드 | **안 바뀜** ← D11·D13 |
| 5 | `lib/inventory/bulkEdit.ts:24,185` | `한 번에 바꾸기` 창의 `n대는 자산번호가 겹쳐 바꿀 수 없어요` 안내 | **안 바뀜**(지금도 `미확인` 묶음을 **적게 셉니다** — 서버는 거절하는데 창은 안 알림. §8 위험 6) |
| 6 | `lib/inventory/createGuard.ts:26,53` `createGuardKey = dupAssetKey` | 새 기기 등록 중복 막이 | **안 바뀜** |
| 7 | `lib/inventory/assetStore.ts:28,1580,1810` `dupAssetKey` | 등록 뒤 겹침 다시 세기 | **안 바뀜** |
| 8 | `lib/overhaulSpec/judge.ts:15,408` · `app/overhaul/actions.ts:20,1291` `isNoAssetIdText` + `DUP_MIN_ROWS` | 오버홀 판 — 겹친 번호 기기 잠그기(W-A) | **안 바뀜** |
| 9 | `lib/contracts/pcmRules.ts:14,194` `isNoAssetIdText` | PC 유지보수 창 — 자산번호 글자 비우기 | **안 바뀜** |
| 10 | `lib/inventory/rentalGapRules.ts:15,227` · `rentalGapRegister.ts:34,242` `isOddAssetId` | 임대중 점검·등록에서 `0` 류 빼기 | **안 바뀜** |

→ **열 군데 중 바뀌는 것은 ①(띠) 하나**입니다. 이것이 D11 을 지키는 까닭이고,
"경고는 뜨는데 목록엔 없다"(= 띠와 `/inventory-migration` 숫자가 갈라짐)가 안 생기는 이유입니다.

### 4-3 "임대리스트로 물어볼 수 있는 번호인가" — 서버에서만

```
worksLookupable(no) = looksLikeAssetId(dupAssetKey(no))   // lib/inventory/rentalGapRules.ts (이미 export)
                   && !isOddAssetId(no) && !isNoAssetIdText(no)
```

**새 서버 파일 안에만 둡니다.** 화면(`DupAssetWarn.tsx`)에 넣으면 `rentalGapRules` 가 끌고 오는
`pcLifecycle/rules`·`rentals/spec`·`overhaulSpec/config`·`inventory/config` 가 `/` 묶음에 얹혀 **First Load 가 커집니다**
(`RentalStockGapBox` 가 `config.ts` 하나로 +1kB 였던 선례). 화면은 이미 import 한 `isOddAssetId`·`isNoAssetIdText` 로만 덩이를 나눕니다.

---

## 5. 화면 흐름

### PC (1920 · 1280)

1. IT 재고 리스트를 엽니다 → 띠는 **지금과 똑같이** 보임(`⚠ 자산번호가 겹친 기기 2대 (번호 1개)` · `🔴 둘 이상 임대 중 1개 (IT재고 위치 기준)`).
   **서버를 안 부릅니다.** 넷째가 있으면 제목 옆에 흐린 칩 `번호 대신 글자 2개`.
2. `어느 기기인가요` 를 누릅니다 → 덩이가 펼쳐지고, **그때 서버 액션 1번**이 돕니다(`임대리스트 확인 중…`).
3. 2~3초 뒤 ①② 줄마다 뒤에 붙습니다 — `임대리스트 임대중 2곳 · OO상사 / XX산업` (works 기준).
   제목 칩이 `🔴 둘 이상 임대 중 1개` 로 바뀝니다(works 기준이면 `(IT재고 위치 기준)` 꼬리가 **사라짐**).
4. ③ `번호 꼴이 아닌 값` · ④ `번호 대신 글자가 적힌 값` 은 접힌 채. 펴면 줄마다 `IT재고에서 임대중 3대` + 한 줄 안내.
5. `이 번호만 보기` → 지금처럼 거르기를 비우고 그 번호로 찾기.
6. works 를 못 읽었으면 띠 안에 **주황 한 줄** — `임대리스트(works)를 못 읽어 사본으로 봤어요(12-29 14:30 반영) — 대조를 누르면 새로 들어와요`
   또는 `임대리스트를 못 읽었어요 — 아래 임대중 수는 IT재고 위치 기준이에요` + `🔄 다시 확인`.
7. 한 번 읽은 결과는 **그 화면이 열려 있는 동안 기억**합니다(접었다 펴도 다시 안 부름). 폴링 0.

### 핸드폰 (390)

- 같은 흐름. 줄이 좁으니 `임대리스트 임대중 2곳` 은 **거래처명 없이** 줄바꿈해서 아래에(`.dup-rental` 한 줄, `flex-wrap`).
- 펼치기·`이 번호만 보기` 단추는 지금처럼 `min-height:44px`.
- `어느 기기인가요` 를 안 누르면 works 를 안 부르므로 **창고에서 열어도 느려지지 않습니다**.

---

## 6. 바뀌는 파일 / 안 바뀌는 파일

### 바뀜 (5개)

| 파일 | 무엇 |
|---|---|
| `lib/inventory/assetIdDup.ts` | `noIdDupKeySet` **더하기만**(기존 함수 본문 diff 0) |
| `lib/inventory/dupRentalSource.ts` **(새 파일, server-only)** | 번호 목록 → `lookupRentalMany` → 칸 이름을 적어 옮겨 담기 · 상한 10 · `worksLookupable` 거르기 · 사본일 때 `readRentalSyncedAt` · 로그 `[dup-rental]` code·건수·ms 만 |
| `app/inventoryDupRentalActions.ts` **(새 파일)** | 서버 액션 1개 `readDupAssetRental(nos: string[])` — 첫 줄 `requireUser()` + `isSameSiteRequest` · `revalidatePath` 0 · `after()` 0 |
| `components/inventory/DupAssetWarn.tsx` | 덩이 넷 · 펼칠 때 1번 읽기 · 임대중 표시 · 주황 한 줄 · `DUP_RENTAL_LOOKUP_ENABLED` 한 줄 |
| `components/inventory/dupAsset.css` | `.dup-rental`·`.dup-sec-noid`·`.dup-note` 세 묶음 더함 |

### 안 바뀜 (diff 0 — 꼭 지킬 것)

`lib/stockExport/*`(영업웹 창구 셋) · `lib/inventory/sheets.ts` · `sheetCellPlan.ts` · `writeThrough.ts` ·
`lib/inventory/compare.ts` · `bulkEdit.ts` · `createGuard.ts` · `assetStore.ts` ·
`lib/overhaulSpec/judge.ts` · `app/overhaul/actions.ts` · `lib/contracts/pcmRules.ts` ·
`lib/inventory/rentalGapRules.ts` · `rentalGapRegister.ts` · `rentalGapSource.ts` ·
**`lib/withdrawal/rentalLookup.ts`**(부르기만 — 한 글자도 안 고침) · `lib/works/*` · `lib/works/config.ts` ·
`components/InventoryTable.tsx` · `components/InventoryPage.tsx`(※ 지금 넘기는 `items` 그대로면 **0줄**) ·
`app/globals.css` · `supabase/*` · `vercel.json`

---

## 7. 작업 분해 (조각마다 되돌리기)

| 조각 | 누가 | 무엇 | 되돌리기 |
|---|---|---|---|
| **A. 넷째 덩이**(서버 0) | db-schema **아님** · developer | `assetIdDup.noIdDupKeySet` 더하기 · `DupAssetWarn` 을 덩이 넷으로 · 제목 칩 `번호 대신 글자 k개` · CSS | 그 커밋 되돌리기(서버를 안 불러서 위험 0) |
| **B. 임대리스트 읽기** | developer | `lib/inventory/dupRentalSource.ts` · `app/inventoryDupRentalActions.ts` · 띠가 펼칠 때 1번 호출 | `DupAssetWarn.tsx` 의 **`DUP_RENTAL_LOOKUP_ENABLED = false`** 한 줄 → 2026-12-24 판과 글자까지 같아짐 |
| **C. 글 다듬기** | ui-designer | 덩이 네 개 제목·안내문·주황 한 줄 · 1920/1280/390 폭 넘침 확인 | 글자만 |
| **D. 검사** | qa-checker | `tsc`·`npm run build` · `/` First Load 변화 · 덩이 합이 예전 목록과 같은지 · `/inventory-migration` `겹친 자산번호` 숫자가 **안 바뀌는지** · 390 에서 줄 넘침 | — |
| **E. 설명서·기록** | 팀장 | `lib/manual/docs/inventory.ts`(겹침 꼭지) · `lib/releases.ts` 한 줄 · CLAUDE.md "자산번호가 겹친 기기 경고" 절 | 글자만 |

**서로 안 겹칩니다**: A 는 순수 함수 + 화면 덩이 나누기, B 는 서버 두 파일 + 화면의 읽기 한 자리, C 는 글자·CSS.

- **sql-review · db-schema — 할 일 없음**(SQL 0).
- **integration-rules — 필수 아님**(바깥에 **쓰는** 코드 0줄). 다만 **works 를 부르는 새 자리**가 생기므로
  조각 B 를 푸시하기 전에 한 번 보게 하는 것을 권합니다(볼 것: `rentalLookup.ts` diff 0 · 쓰기 0 · 로그에 거래처명·번호 없음 · 상한 10).
- **deploy-check** — 커밋·푸시 직전·직후.

---

## 8. 위험 · 알고 갈 것

1. **띠를 펼치면 1~3초 기다립니다**(works 창구). 그동안 `임대리스트 확인 중…` 만 보이고 목록은 바로 보입니다 —
   **임대중 표시만 나중에 붙습니다**(목록을 가리지 않게).
2. **works 가 느리거나 죽으면** 사본으로 떨어지고 주황 한 줄이 뜹니다. 사본은 `firstoa-works 대조 → 반영` 을 눌러야 갱신되므로
   **끝난 임대를 임대중으로 볼 수 있습니다** → 그래서 "언제 것인지"를 같이 적습니다(`12-29 14:30 반영`).
3. **`미확인`·`0` 묶음의 임대중 수는 IT재고 위치 기준**이라 임대리스트와 다를 수 있습니다 — 글자에 그대로 적습니다.
4. **아주 짧은 번호**(`A1` 같은)는 창구 찾기가 2,000줄을 받고 버린 뒤 사본으로 떨어져 느릴 수 있습니다
   (`openAssetCode` 에 이미 있는 길). 상한 10 과 D9 로 영향을 줄였습니다.
5. **발견 C** — IT재고엔 한 줄인데 works 에 임대중 2줄인 번호는 **이 띠에 안 뜹니다**. 띠 맨 아래 한 줄로
   `임대리스트 쪽만 겹친 것은 PC 세대·교체 검토(/pc-lifecycle)에서 보여요` 라고 안내합니다.
6. **`한 번에 바꾸기` 창의 안내는 여전히 적게 셉니다**(§4-2 #5) — `미확인` 기기를 골라 한 번에 바꾸면
   창은 아무 말 없이 보냈다가 서버가 줄마다 `겹침` 으로 거절합니다. 이번에 **안 고칩니다**(`bulkEdit` 를 건드리면
   `/inventory-migration` 과 규칙이 갈라질 수 있어 따로 봐야 함 — §9).
7. **첫 배포 뒤 띠가 길어 보입니다** — 넷째 덩이에 `없음` 공유기 묶음 등이 들어옵니다(접힌 채). 제목 숫자는 안 바뀝니다.
8. **로그인 붙일 때 같이 막을 곳**: `app/inventoryDupRentalActions.ts`(거래처명이 나감). 첫 줄 `requireUser` 를 처음부터 넣습니다.
9. `/`(IT 재고 리스트)의 `maxDuration = 60` 안에서 돕니다(서버 액션은 그 라우트에서 돎). 상한 10 번호 × 최대 2회 = 넉넉합니다.

---

## 9. 안 하는 것(범위 밖)

- **works 전체 읽기**(ⓒ 안) · `/pc-lifecycle` 처럼 모든 번호를 검사하기.
- **S/N 으로 `미확인` 기기를 임대리스트와 짝짓기**(기기마다 works 1회 — 20대면 20회). 필요하면 묶음마다 단추로 2차.
- `lib/inventory/compare.ts`·`/inventory-migration` 점검에 **넷째 덩이 더하기**(D13 — 두 화면 숫자 규칙을 먼저 정해야 함).
- `lib/inventory/bulkEdit.ts` 의 겹침 셈 고치기(§8-6).
- 표 줄 배지(`번호 겹침`)의 범위 넓히기(Q4 에서 "예"면 따로).
- **자동으로 고치기** — 어느 쪽 번호가 틀렸는지는 실물 라벨을 봐야 압니다. 띠는 끝까지 **알려 주기만** 합니다.
- works·사본에 쓰기(임대리스트 번호 바로잡기) — 다른 팀 ERP 입니다. 지금처럼 "임대 담당에게 알려 주세요".
- 자동 새로 고침·폴링.

---

## 10. 사용자에게 물어볼 것 (쉬운 말 · 추천안 먼저)

**Q1. 임대리스트는 언제 읽을까요?**
- **추천 ①** `어느 기기인가요` 를 **누를 때만** 1번 — 재고 리스트를 여는 속도가 그대로입니다.
- ② 화면을 열 때마다 저절로 — 늘 최신이지만 **모든 사람이 재고 리스트를 열 때마다 1~3초 느려집니다**.

**Q2. `0`·`1234` 처럼 숫자만 적힌 번호도 임대리스트에서 찾아볼까요?**
- **추천 ①** 아니요 — `0` 으로 임대리스트를 뒤지면 수천 줄이 와서 느리고, 와도 **같은 기기인지 가릴 수가 없습니다**.
  대신 `IT재고에서 임대중 3대` 라고 적습니다.
- ② 예 — 느려질 수 있지만 그래도 찾아 보기.

**Q3. 띠 맨 위 숫자(`겹친 기기 2대 (번호 1개)`)에 `미확인`·`없음` 묶음도 더할까요?**
- **추천 ①** 아니요 — 그 숫자는 `재고 DB 옮기기` 화면의 `겹친 자산번호` 와 **같아야** 해서,
  더하면 두 화면이 달라 보입니다. 대신 제목 옆에 **따로 칩**(`번호 대신 글자 2개`)으로 보여 줍니다.
- ② 예(그러면 `재고 DB 옮기기` 쪽도 같이 고쳐야 합니다 — 일이 커집니다).

**Q4. 목록 표의 자산번호 옆 `번호 겹침` 빨간 표시도 `미확인`·`없음` 기기에 붙일까요?**
- **추천 ①** 예 — 그 기기들은 **지금도 앱에서 위치·사양을 못 고칩니다**(서버가 거절).
  표시가 없으면 "왜 저장이 안 되지?" 하게 됩니다.
- ② 아니요(띠에만) — 표가 빨간 표시로 지저분해지는 것이 싫다면.

**Q5. 핸드폰에서도 이 띠를 그대로 보여 드릴까요?**
- **추천 ①** 예(지금과 같음) — 읽기만 하는 자리라 잘못 눌러도 되돌릴 것이 없습니다.
- ② 아니요 — 핸드폰에선 숫자만 보이고 목록은 접어 두기.

**(추가로 알려 드릴 것 — 답이 필요하진 않습니다)**
지금 **`미확인`·`없음` 이 적힌 기기는 이미 앱에서 위치·비고·사양을 못 고치고 있습니다**(같은 글자가 여러 줄이라
앱이 어느 줄인지 못 고름). 그런데 화면 어디에도 그 까닭이 안 나와 있습니다 — 이번에 넷째 덩이를 만들면 그게 보입니다.
