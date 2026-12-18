# 오버홀 사양 — "시리얼이 다름"을 보여 주고 · 고치고 · 물어보고 넣기

2026-12-18 · 기획실 도면우 · **설계안(코드 0줄)**

사용자 요청(그대로)

1. "오버홀 사양은 이상있는 부분은 직접수정할수있게 해줘 수정못하게 해놓고 등록도 못하게 하고 보여주지도 않으면 어쩌란거야"
2. "시리얼이 다르면 어떻게 다른지 보여주고 수정할수있게 해주고 저장할지 물어봐야지"
3. "시리얼 뿐만아니라 변경된게 있으면 변경된걸 보여줘"
4. "보니까 시리얼에 자산기번이 들어갔던데 시리얼은 스크립트 젤아래쪽에서 추출하는거야 / **msi의 경우 겉에쓰인 시리얼과 내부에서 추출하는 시리얼이 서로다르던데** 해결방법있어?"

→ 4번이 **근본 원인**입니다. `확인 필요`·`보류` 가 쏟아지는 것 중 상당수는 "정말 다른 기기"가 아니라 **읽어 온 시리얼이 스티커와 다른 것**입니다. §11 에서 따로 다룹니다.

---

## 0. 결정 표 — **이 표가 본문보다 우선**

| # | 무엇 | 결정 | 까닭 |
|---|---|---|---|
| **D1** | 무엇과 무엇을 견주나 | **두 묶음을 한 상자에**. ① `IT재고와 다른 것`(시리얼 · 사양 6조각 · 구분) ② `지난 오버홀과 달라진 것`(OS·CPU·메인보드·메모리·그래픽·SSD·HDD·시리얼·MAC) | ①이 "IT재고에 써도 되나"의 판단 재료, ②가 **시리얼이 왜 달라졌는지**(메인보드 교체)를 설명함 |
| **D2** | 어느 축을 1차로 | **①을 1차**, ②는 같은 상자 아래 접어서 같이 | 추가 DB 읽기 0이라 미루는 게 더 손해(§3-3) |
| **D3** | 새 비교 함수를 또 만드나 | **기존을 넓힘**. `autoRules.diffOverhaulValues` 의 숨은 목록 `DIFF_FIELDS` 를 꺼내 **값까지 담는 함수**를 같은 파일에 더하고, 지금 함수는 그 위에 다시 얹음(**CMD 취소 이유 글자가 한 글자도 안 바뀜** — Node 대조) | CLAUDE.md "사본 금지" |
| **D4** | ① 축 비교 규칙 | **새 규칙 0** — 시리얼 = `judge.checkSerial`, 사양 = `apply.stockSpecFromRecord` + `specLabel.planSpecEdit`(= 지금 `specDiffers` 기준), 조각 = `specLabel.splitSpecLabel` | 숫자가 지금 화면과 갈라지면 안 됨 |
| **D5** | 모델명·제조사도 견주나 | **안 함**(보여 주기만) | 오버홀 원문에 기기 모델명이 없음(메인보드 모델뿐) — 억지로 견주면 거짓 경고가 쏟아짐 |
| **D6** | IT재고 시리얼을 브라우저로 | **보냄 — 전체 글자 그대로** | §4 — 원문 시리얼·MAC 은 **이미** 나가고 있음. 가리면 "어디서 갈리는지"를 못 봄 = 목적이 사라짐 |
| **D7** | 막이 뚫는 모양 | **`overrides: string[]`**(뚫은 막이 코드 목록) 한 칸. `confirmMac`(이미 있음) 과 **따로** | 한 플래그로 합치면 MAC 확인이 시리얼까지 통과시킴 |
| **D8** | 서버가 화면 말을 믿나 | **안 믿음** — 화면이 `overrides` 와 **그때 본 값**(두 시리얼·위치)을 같이 보내고, 서버가 방금 읽은 값과 **글자가 같을 때만** 통과 | `checkFillValue`·`decideOwner` 관례 |
| **D9** ✅답 | 판매·폐기·`reshipped` 막이 | **전부 뚫음 — 보여 주고 물어본 뒤**(사용자 2026-12-18 "전부 뚫기"). **막이마다 확인 글이 다르고 체크도 따로**, 이력 꼬리에 **어떤 막이를 뚫었는지** 남김 | 사용자가 위험을 듣고 고름(§7) |
| **D10** | 확인을 어떻게 받나 | **막이마다 체크 하나 + [맞아요, 넣어요]**(확인 글자 치기 없음) | 창고 핸드폰 화면 · 사양 한 칸은 되돌릴 수 있음(§7-4) |
| **D11** | 한 번에 몇 대 | **막이를 뚫는 저장은 한 대씩만**. 묶음 단추는 그 줄을 건너뛰고 "n대는 한 대씩 확인해 주세요" | 묶음 확인은 눈으로 안 보고 누르게 됨 |
| **D12** | 기록 | **새 SQL 0** — ⓐ 자산 이력 메모 꼬리 `오버홀 사양(확인: 시리얼 다름 · 다시 나감 · 홍길동)`(`apply.ts` 의 **이미 있는** `memoTail?`) ⓑ 로그 code 만 ⓒ 화면 결과 줄 | §6 |
| **D13** | "다음부터 안 묻기" | **이번엔 안 만듦**(매번 물음). 목록에서 치우는 길은 **이미 있음**(`list_hidden`, SQL 56번) | 기기를 바꿔 끼우는 일이 있음 |
| **D14** | `사양 다름` 칩 숫자 | 시리얼 다른 기기가 들어오면서 **숫자가 늘어남** — 정상 | 배포 전에 알릴 것 |
| **D15** | `확인 필요` ↔ `사양 다름` 겹침 | 두 목록에 **같이 보임** | `확인 필요` = "봐 주세요", `사양 다름` = "넣을 수 있어요" — 뜻이 다름 |
| **D16** | 바뀐 게 없을 때 | 회색 한 줄 `다른 것이 없어요 — IT재고·지난 기록과 같아요`. 넣을 칸이 0이면 **확인 창을 안 띄움** | §5-5 |
| **D17** | 단계 | **1차 = CMD 보류 + 공용 다름 상자/확인 창** → **2차 = 미리보기 줄 · `사양 다름` · `확인 필요` · IT재고 시리얼 고치기** → 3차 = 지난 기록 비교 넓히기. **§11(스크립트 고치기)는 1차와 나란히 — 서로 안 기다림** | §8 |
| **D18** ✅답 | 뚫을 수 있는 막이 목록 | `serial`(시리얼 다름) · `sold`(판매) · `disposed`(폐기) · `reshipped`(오버홀 뒤 다시 나감) **넷**. **`foreign`(남의 기기)과 위치(J)는 안 뚫음** | 불변식 F · 위치는 CMD 자동 길이 "절대 안 씀"으로 못 박은 칸 |
| **D19** ✅답 | IT재고 시리얼도 여기서 고치기 | **합니다**(사용자 2026-12-18 "네, 여기서 같이 고치게"). **`sheets.ts` 0줄 수정** — `WRITABLE_ROLES` 에 `'serial'` 이 **이미 있음**(`sheetCellPlan.ts:19·67`) → 기존 `updateAssetInSheet(번호, {...방금 읽은 줄, serialNo: 새 값}, 방금 읽은 줄)` **한 번**이면 그 칸만 바뀜 | §9 — 새 시트 쓰기 길 0 |
| **D20** | 그 단추에 직접 입력? | **없음** — 오버홀이 읽은 값 **그대로만**(서버가 기록에서 값을 다시 가져옴). 아무 글자나 치는 것은 기존 기기 수정 창에서 | 화면 값을 안 믿는 관례 · 오타가 시트에 바로 감 |
| **D21** ✅ | 시리얼을 몇 군데서 읽나 | **네 군데**(BIOS · 메인보드 · 제품 · 자산태그). **하나라도 IT재고와 같으면 `same`** | §11 — MSI·조립PC 는 BIOS 값이 스티커와 다름 |
| **D22** | 스크립트가 지켜야 할 두 줄 | ⓐ **BIOS 값이 반드시 첫 줄** ⓑ **값만 적음 — 라벨(`BIOS:` 같은) 금지** | `serialRaw = firstValueLine`(parse.ts:349) 이라, 라벨을 붙이거나 순서를 바꾸면 **저장되는 시리얼 글자가 바뀌어** 열쇠·판정이 통째로 흔들림 |
| **D23** | 여러 값을 DB 에 남기나 | **1차는 안 남김(SQL 0)** — 저장 시점(CMD 창구·붙여넣기)에서만 여러 값으로 판정. 저장된 기록 목록은 화면 흐름(보여 주고 물어보기)으로 메움. 목록까지 저절로 조용해지길 원하면 **2차 SQL 65번 `serial_alts` 한 칸** | §11-4 — 틈을 §11-5 에 솔직히 적음 |
| **D24** | 스크립트 교체 | 오버홀 PC 의 `.bat` 는 저장소에 없음 → **설계에 바꿀 줄을 글자 그대로** 적어 사용자가 붙여넣음. 머리말 줄 `[시리얼 번호 (S/N)]` 은 **한 글자도 바꾸지 말 것** | §11-6 |
| **D25** | 바꾼 뒤 같은 기기를 다시 올리면 | `raw_hash` 가 달라져 **"다른 원문"으로 보임**(그날 기록이면 앞 기록 취소 + 새 기록 — 지금도 그렇게 도는 길). 치웠던(`void`) 줄도 **다시 받음** | 알고 감(§11-5) |

---

## 1. 한 줄 목표와 쓰는 사람

> **"시리얼이 달라요" 한 줄만 보여 주고 아무것도 못 하게 막던 자리를 ① 무엇이 어떻게 다른지 나란히 보여 주고 ② 번호든 IT재고 시리얼이든 그 자리에서 고치고 ③ 무엇이 덮어써지는지 보여 준 뒤 물어보고 넣는 자리로 바꾼다. 그리고 ④ 애초에 시리얼을 네 군데서 읽어 헛경고를 줄인다.**

| 누가 | 어디서 | 무엇을 |
|---|---|---|
| IT팀원 | **PC**(`/overhaul`) | 붙여넣기 미리보기 · 기기 목록(`사양 다름`·`확인 필요`) · CMD 보류 |
| IT팀원 | **핸드폰**(창고) | CMD 보류 · `위치 적기` — 다름 상자는 세로로 접힘, 확인 창은 아래 시트 |
| IT팀원 | **오버홀 PC**(검은 창) | `.bat` 한 번 교체(§11-6) |

### 지금 무엇이 막혀 있나 (코드로 확인함)

| 자리 | 지금 | 파일:줄 |
|---|---|---|
| 판정 | `serial.blocksStock = true` | `lib/overhaulSpec/judge.ts:126` |
| `사양 다름` 목록 | `lists.specDiff = specDiffers && !serial.blocksStock` → **목록에서 통째로 빠짐** | `judge.ts:394` |
| `확인 필요` 목록 | `checkReasons.push('시리얼이 IT재고와 달라요')` → 글 한 줄뿐 | `judge.ts:379` |
| 위치 적기 | `checkPlace` → `reason:'serial_different'` | `judge.ts:262` |
| ☑ 기본값 | `specToStockDefault` 에 `!serial.blocksStock` | `judge.ts:372` |
| 미리보기 ☑ | `showSpecToStock = !!b.stock && !b.serial.blocksStock && …` → **칸 자체가 안 보임** | `components/overhaul/OverhaulRowsTable.tsx:272` |
| 서버 쓰기 | `refused` / 판매·폐기 `skipped` / reshipped `skipped` | `apply.ts:153·155·156` |
| CMD 자동 | `decideAuto` → `hold 'serial_different'` | `autoRules.ts:64` |
| 목록 화면 | `mode:'check'` 는 `isPlace`·`isSpecDiff` 둘 다 false → **치우기 단추 하나뿐** | `OverhaulPlaceList.tsx` |
| **두 값** | 화면은 `SerialCheck.text` 한 줄만 봄. **IT재고 시리얼은 브라우저로 아예 안 감** | `app/overhaul/actions.ts:212 stockView` |
| **읽어 온 값** | 원문 시리얼 **한 값**만 봄(`firstValueLine`) | `parse.ts:349` · `judge.ts:111` |

---

## 2. 기존 코드 재사용·확장 지점 (새로 만들지 말 것)

| 쓸 것 | 어디 | 어떻게 |
|---|---|---|
| 시리얼 판정 | `judge.ts checkSerial`(:111) | 값을 **여럿 받도록 넓힘**(§11-3) — 한 값 호출자는 **글자까지 같게** |
| 번호 바뀜 | `judge.ts checkAssetId` | 그대로 |
| 사양 비교 | `apply.ts stockSpecFromRecord` + `specLabel.planSpecEdit` | `specDiffers` 와 같은 기준 |
| 6조각 쪼개기 | `specLabel.ts splitSpecLabel`(:45) | 조각마다 한 줄 |
| **지난 기록 비교** | `autoRules.ts diffOverhaulValues`(:127) + 그 안 `DIFF_FIELDS`(9칸) | D3 — 값까지 담는 짝 함수 추가 |
| 최근 기록 둘 고르기 | `judge.ts pickLatestRecord`(:325) 옆 | **`pickTwoLatest`** 추가(DB 정렬에 안 기댐) |
| 활성 기록 읽기 | `store.ts readOverhaulActiveByKeys`(**oursOnly**) | **이미 전부 읽고 있음**(§3-3) |
| 확인 플래그 선례 | `autoRules.decideAuto` 의 `confirmMac`(:46·60) | 같은 모양으로 `overrides` |
| 이력 메모 꼬리 | `apply.ts OverhaulStockTask.memoTail?`(:108) | **이미 선택 칸**(CMD 가 `오버홀 사양(CMD)` 로 씀) |
| **IT재고 시리얼 쓰기** | `sheetCellPlan.ts WRITABLE_ROLES`(:19 `'serial'`, :67 `serial: asset.serialNo`) + `sheets.ts updateAssetInSheet`(:998) | **이미 허용 칸** → `{...row, serialNo: 새 값}` + `before = row` → **그 한 칸만** 씀. **`sheets.ts` 0줄 수정** |
| 쓰기 길 | `apply.ts applyOverhaulStock` | **한 길 그대로** |
| 사양만 쓰기 | `actions.ts placeOverhaulDevices`(위치 `''` + `spec:true`) | 2026-12-17 길 그대로 |
| 줄 치우기 | `hide.ts` + `list_hidden`(SQL 56번) | "자꾸 뜨는 줄" 치우기는 이미 있음 |
| 기본값 시리얼 거르기 | `config.ts isGenericSerial`·`OVERHAUL_GENERIC_SERIALS`(:404) | `No Asset Tag` 같은 말 **몇 개 추가**(§11-3) |
| 글자 비교 | `lib/withdrawal/serialKey.ts sameSerialExact`·`sameSerialKey` | import — 새 비교 규칙 금지 |

**손대지 않을 파일**: `lib/inventory/sheets.ts` · `sheetCellPlan.ts` · `lib/overhaulSpec/sheetMirror.ts` · `lib/stockExport/*`(영업웹 창구 셋) · `app/globals.css` · `supabase/*.sql`(1차).

---

## 3. 데이터 설계

### 3-1 새 표·새 칸 — 1차는 **없음(SQL 0)**

- 막이 뚫기는 **한 번 누르고 끝나는 일**이라 저장할 상태가 없음. 보류 줄은 누르는 순간 `done`.
- `it_overhaul_specs.serial_check` 는 DB 검사가 값 8개를 묶어 놓음(`overhaul_specs_schema.sql:357`) → **새 값을 넣지 말 것**(23514).
- `it_overhaul_inbox` 에 자유 칸(jsonb)이 없고 `problem` 은 코드 꼴 검사가 있음 → 거기에도 넣지 말 것.
- 2차에서 **SQL 65번 한 칸**(`serial_alts`)을 쓸지 정합니다(§11-4·D23). 번호 65 = `supabase/README.md` 마지막 **64** + 1, 파일 = `overhaul_specs_schema.sql` **맨 끝 블록 G**. **지금은 만들지 않음.**

### 3-2 브라우저로 새로 나가는 값 (칸 이름을 적어 옮겨 담음 — **펼치기 금지**)

| 타입 | 더할 칸 | 값 |
|---|---|---|
| `OverhaulStockView` | **`serialNo: string`** | IT재고 시리얼 전체(D6). 채우는 곳은 `actions.ts stockView`(:212) **한 곳** |
| `PasteBlockView` | `serialAlts?: string[]` · `diff?: OverhaulDiffView` | 네 값 중 나머지(§11) |
| `OverhaulDeviceView` | `stockSerial?: string` · `diff?: OverhaulDiffView` · `blockers?: BlockerView[]` | 서버가 이미 `a`(Asset)·`rec`(기록) 둘 다 들고 있음 |
| `OverhaulInboxRowView` | **더하지 않음** | 목록은 가볍게 — 다름은 **누를 때만** 따로 읽음(§3-4) |

```
OverhaulDiffView = {
  stock:    DiffLine[];   // ① IT재고와 다른 것
  prev:     DiffLine[];   // ② 지난 오버홀과 달라진 것(없으면 빈 배열)
  prevDate: string;       // '' = 지난 기록 없음
}
DiffLine   = { key: string; label: string; before: string; after: string; tone: OverhaulTone }
BlockerView = { code: 'serial' | 'sold' | 'disposed' | 'reshipped'; title: string; warn: string; check: string }
```

- `before` = 비교 대상(IT재고 값 / 지난 기록 값), `after` = 이번 오버홀 값. 각 **120자까지** 자름.
- **안 담는 것**: 원문(`raw_text`) · 호스트네임 · 업체명(남의 기기) · 구입처·매입가·담당자 · 시트 ID.

### 3-3 추가 DB·시트 읽기 — **0회**(한 자리만 예외)

| 자리 | 지금 읽는 것 | 더 읽을 것 |
|---|---|---|
| 붙여넣기 미리보기 | `readOverhaulInventory()` 1회 + `readOverhaulActiveByKeys(ourKeys)`(`actions.ts:247`) — **그 기기 활성 기록 전부** | **0** — 같은 날 기록만 쓰고 나머지를 버리는 중 |
| 기기 목록(판) | `readOverhaulInventory()` + `readOverhaulLatestByKeys`(`actions.ts:792`) | **0** — 그 함수가 `readOverhaulActiveByKeys` 를 불러 다 읽고 첫 줄만 남김. 호출을 바꿔 `pickTwoLatest` 로 둘을 뽑으면 질의 수 그대로 |
| 위치 적기 저장 | 같음 | 0 |
| **CMD 보류 줄** | 목록(`decorateRows`)은 IT재고를 **안 읽음**(시트 0회) — 지킬 약속 | **새 액션 1회**(§3-4) |
| **IT재고 시리얼 고치기** | — | `readOverhaulInventory()` 1회 + `updateAssetInSheet` 쓰기 **1번**(그 칸 하나) |

### 3-4 CMD 보류만 — 누를 때만 읽는 새 액션

`app/overhaul/inboxActions.ts` 에 `getOverhaulInboxDiff(id)` 하나.

- 사람이 **`왜 다른지 보기`** 를 누를 때만 → `readOverhaulInventory()` 1회 + 원문 1줄 → 두 시리얼 + `OverhaulDiffView` + `blockers` 를 돌려줌.
- 목록 여는 비용은 **지금과 똑같음**(시트 0회).
- 창에 보이는 값이 **방금 읽은 값**이라 D8 의 "본 값 재확인"이 뜻을 가짐.
- 첫 줄 `requireUser()` + 같은 사이트 확인, `revalidatePath` 0, 폴링 0.

### 3-5 ★ 불변식 F

- 다름 상자·막이 뚫기·시리얼 고치기는 **우리 기기만**. 남의 기기(`find:'foreign'`)는 IT재고와 대조 자체를 안 하므로 상자·단추를 **안 보임**(화면 `isForeignRow`, 서버도 다시 확인).
- ② 축 읽기는 **`readOverhaulActiveByKeys`(`oursOnly`) 결과를 그대로** — **`asset_key` 로 좁히는 새 읽기를 만들지 말 것**.
- 남의 기기 지난 기록(`foreign_key`)은 이번에 **안 함**.

---

## 4. 시리얼·MAC 을 화면에 보내도 되나 — 코드로 확인한 것

| 어디 | 지금 | 뜻 |
|---|---|---|
| `PasteBlockView.serialRaw` | **브라우저로 감** — 주석: *"시리얼은 화면에 보여도 됨 — 사람이 대조"* | 오버홀 화면은 원래 시리얼을 보여 주기로 한 화면 |
| `PasteBlockView.macAddress`·`OverhaulRecordView.macAddress` | 브라우저로 감(설명서에 `MAC AA:BB:…` 꼴로 보여 준다고 적힘) | MAC 전체도 이미 나감 |
| `OverhaulDeviceView.serialRaw` | 브라우저로 감 | 〃 |
| `OverhaulStockView` | **시리얼 칸이 없음** | ← **이것 하나 때문에** 대조가 안 되는 것 |
| 영업웹 창구 `it-device/1` | 시리얼 **안 보냄**(서버 안 확인에만) | **밖으로 나가는 길** — 뜻이 다름. 그대로 둘 것 |
| `/`·자산 상세·엑셀 | 시리얼 그대로 보여 줌 | 사내 화면 관례 |
| 로그·오류 글·Supabase `details` | 값 금지(code 만) | **그대로 지킴** |

→ **D6**: IT재고 시리얼 전체를 오버홀 화면에 보내는 것은 기존 관례와 어긋나지 않습니다. 가리면 어디서 갈리는지를 못 봐 목적이 사라집니다.

---

## 5. 화면 흐름

### 5-0 공용 — 📋 다름 상자 (한 컴포넌트, 네 자리가 같이 씀)

```
⚠ 다른 것 3개                                        [ 접기 ]
┌ IT재고와 다른 것 ───────────────────────────────┐
│ 시리얼   IT재고  ABC0000000                      │
│          이번    XYZ1111111          ← 빨강      │
│          ↳ 다른 자리에서 읽은 번호 2개도 안 맞아요 │
│ RAM      IT재고  16   →  이번  32                │
│ SSD      IT재고  256  →  이번  512               │
└──────────────────────────────────────────────────┘
▸ 지난 오버홀(11-02)과 달라진 것 2개
     메인보드  (예전)  →  (지금)
     시리얼    (예전)  →  (지금)
     ↳ 메인보드를 갈면 시리얼이 바뀔 수 있어요.
```

- ② 묶음은 **접힌 채** 시작, 다른 게 있을 때만 보임.
- ② 에 `메인보드` 가 있고 ① 에 `시리얼` 이 있으면 **"메인보드를 갈면 시리얼이 바뀔 수 있어요"** 한 줄을 저절로 붙임(순수 함수).
- 읽어 온 번호가 **자산번호와 같으면** `↳ 읽어 온 번호가 자산번호와 같아요 — BIOS 에 자산번호를 적어 둔 기기예요`(§11-3).
- 둘 다 0이면 `다른 것이 없어요 — IT재고·지난 기록과 같아요`(회색).

**핸드폰 390px**: PC 는 `칸 이름 | 예전 → 지금` 한 줄, 640px 아래에서는 **칸 이름 / 예전 / 지금** 세 줄로 접힘(CSS grid 1칸). 긴 글자 `word-break: break-all`, 120자에서 `…`.
**CSS 는 새 파일** `components/overhaul/overhaulDiff.css`(접두 `.oh-df-`) — `app/globals.css` 는 늘 겹치는 파일이라 안 건드림.

### 5-1 확인 창 — 막이마다 다른 글 (D9·D18)

```
이 기기가 맞나요?

[📋 다름 상자]

무엇이 덮어써지나
  IT재고 사양(B)   I5/10/16/256/X/내장  →  I7/12/32/512/X/내장
여기에는 안 써요
  선반 위치 · 구글시트 '오버홀사양'(12-16 부터 끊김) · 영업웹

확인할 것 2가지
  ☐ 시리얼이 달라도 이 기기가 맞아요
     읽어 온 번호 네 개가 모두 IT재고와 다릅니다. 라벨을 다시 보고 눌러 주세요.
  ☐ 오버홀 뒤 다시 나간 기록(12-05)이 있어도 넣을게요
     이 기록은 지금 창고에 있는 기기가 아닐 수 있어요 — 그때 그 기기 사양이 덮어써집니다.

  [ 번호가 틀렸어요 ]   [ IT재고 시리얼을 이 값으로 바꾸기 ]   [ 맞아요, 넣어요 ]
```

막이마다 글:

| 코드 | 제목 | 경고 글(그 자리에서 읽히게) |
|---|---|---|
| `serial` | 시리얼이 달라도 이 기기가 맞아요 | 읽어 온 번호가 모두 IT재고와 다릅니다. 라벨을 다시 보고 눌러 주세요. |
| `sold` | 판매된 기기인데 넣을게요 | **이미 판 기기**예요. 사양을 바꿔도 우리 재고에는 쓸모가 없고, 잘못 넣으면 되돌릴 근거가 없어요. |
| `disposed` | 폐기한 기기인데 넣을게요 | **폐기로 적힌 기기**예요. 번호를 잘못 친 건 아닌지 먼저 봐 주세요. |
| `reshipped` | 오버홀 뒤 다시 나간 기록이 있어도 넣을게요 | 이 기록은 **지금 그 자리에 있는 기기가 아닐 수** 있어요 — 그때 그 기기 사양이 덮어써집니다. |

- **체크를 하나라도 안 켜면 [맞아요, 넣어요] 가 흐림.** 확인 글자 치기는 없음(D10).
- `시리얼이 다른 까닭이 뭘까요?` 네 줄 안내: **메인보드를 갈았다 / IT재고 시리얼이 처음부터 틀렸다 / 번호를 잘못 쳤다 / 다른 기기다**.
- **[번호가 틀렸어요]** → 창을 닫고 자산번호 입력칸으로(기존 흐름).
- **[IT재고 시리얼을 이 값으로 바꾸기]** → §9(D19·D20). 누르면 IT재고 시리얼이 이번에 읽은 값이 되고 `시리얼` 막이가 **사라짐** → 체크가 하나 줄어듦.
- 넣을 칸이 0이면(사양이 이미 같음) 창이 `IT재고 사양이 이미 같아요 — 넣을 게 없어요` 로 바뀌고 단추는 `확인` 하나(D16).

### 5-2 CMD 보류 (1차 — 사용자가 본 화면)

1. `/overhaul` → `📥 CMD 로 받은 것` → `⏸ 보류` 줄
2. 줄 단추가 늘어남: **`왜 다른지 보기`** · (기존) `이 번호로 저장` · `🗑`
3. `왜 다른지 보기` → `getOverhaulInboxDiff(id)` 1회 → **확인 창**(5-1)
4. [맞아요, 넣어요] → `resolveOverhaulInbox({ id, assetId, overrides, seen })`
5. 넣었으면 줄이 `✅ 바로 들어감` 으로 내려가고 `시리얼이 달라도 넣었어요(확인: 홍길동)`

### 5-3 붙여넣기 미리보기 줄 (2차)

1. 시리얼이 다른 줄: 빨간 띠 대신 **`⚠ 다른 것 n개  [보기]`**
2. **`IT재고 사양도 바꾸기` ☑ 가 보임**(지금은 아예 안 보임) — **기본값은 꺼짐**(`specToStockDefault` 는 지금처럼 false)
3. ☑ 를 켜면 **그 자리에서 확인 창** → 확인해야 ☑ 가 켜진 채로 남음
4. `저장` → 앱 기록은 지금처럼, 확인한 줄만 IT재고 사양을 씀 → 결과 줄에 `IT재고 사양 바꿈(확인: 시리얼 다름)`

### 5-4 기기 목록 `사양 다름` · `확인 필요` (2차)

- `사양 다름`: `judge.ts:394` 의 `&& !serial.blocksStock` 를 **뗌** → 시리얼이 달라도 목록에 보임. 줄에 `⚠ 시리얼 다름` 배지 + `[보기]` + ☑. ☑ 를 켜면 확인 창.
  - 묶음 `선택한 것 사양 쓰기` 는 **막이가 있는 줄을 건너뜀** + "n대는 한 대씩 확인해 주세요"(D11)
- `확인 필요`: `확인할 것` 칸에 이유 + **`[왜 다른지 보기]`** → 같은 확인 창 → 사양만 씀.
- 두 목록에 같은 기기가 보임(D15). 각 줄의 `치우기` 는 그대로.

### 5-5 "바뀐 게 없을 때" 글 (D16)

| 상황 | 글 |
|---|---|
| ①② 모두 0 | `다른 것이 없어요 — IT재고·지난 기록과 같아요` |
| 같은 원문을 다시 올림 | 이미 `existing:'same'`·CMD `already` → `같은 글을 이미 저장했어요 — 바뀐 것 없음` |
| 시리얼만 다르고 사양은 같음 | `IT재고와 다른 것: 시리얼 1개` + `사양은 같아요 — 넣어도 바뀌는 게 없어요` → **확인 창 안 띄움** |
| 네 값 중 하나가 맞음 | `시리얼 같음 — 다른 자리에서 읽은 번호가 맞았어요`(초록, 막이 없음) |
| 지난 기록 없음 | ② 묶음을 아예 안 보임 |

---

## 6. 누가·언제 "맞다"고 했는지 — 기록 (SQL 0)

| 어디 | 무엇 |
|---|---|
| **자산 이력**(`asset_movements`) | 사양 변경 메모 꼬리를 `오버홀 사양` → **`오버홀 사양(확인: 시리얼 다름 · 다시 나감 · 홍길동)`** — **뚫은 막이 이름이 전부** 들어감. `apply.ts` 의 **이미 있는** `memoTail?` 로(CMD 가 `오버홀 사양(CMD)` 로 쓰는 그 칸) |
| 〃 | `fromLocation`·`toLocation` 은 **null 그대로** — 안 그러면 "나간 기기 집계"가 오늘 나간 것으로 셈(`lib/assetOutbound.ts`) |
| 〃 | IT재고 시리얼을 고쳤으면 줄 하나 더 — `시리얼 수정 — 오버홀 기록 값으로 (홍길동)` |
| 서버 로그 | `[overhaul-spec] override=serial,reshipped` — **code·건수만**(시리얼·번호·이름 금지) |
| 화면 | 결과 줄 `시리얼이 달라도 넣었어요(확인: 홍길동)` |

- `specChangeMemoText` 결과를 **읽는 코드는 없음**(화면 표시만) → 글자를 늘려도 깨질 데가 없음. 메모 글자 수 한도만 확인.
- 이름(`by`)은 로그인 이름 → 없으면 화면 작업자 이름(`WORKER_KEY`) → `''`. **본인 확인이 아님** — 권한 판단에 쓰지 말 것.
- 2차에서 "다음부터 안 묻기"가 필요해지면 SQL 65번(§3-1) — **지금은 안 함**(D13).

---

## 7. 서버 막이 — 뚫는 법과 안 뚫는 것

### 7-1 뚫는 자리

| 파일 | 지금 | 바꿀 것 |
|---|---|---|
| `apply.ts planTask`(:153·155·156) | 판매·폐기 `skipped` / 시리얼 `refused` / reshipped `skipped` | **`overrides` 에 그 코드가 있고 §7-3 본 값 확인을 통과했을 때만** 지나감 |
| `apply.ts` | `BLOCKED_STATUSES`(:42) 안전벽 | **목록은 그대로 둘 것** — 기본은 계속 막고, 명시적 `overrides` 만 지나가게 |
| `autoRules.ts decideAuto`(:64) | `if (i.serialBlocks) return hold` | `if (i.serialBlocks && !i.confirmSerial) …` — **`confirmMac` 과 따로**. CMD 자동 길은 **스스로 못 뚫음**(사람이 단추를 눌렀을 때만) |
| `judge.ts judgeDevice`(:394) | `specDiff: specDiffers && !serial.blocksStock` | `specDiff: specDiffers` — **판정 자체는 그대로**, 목록에 보이게만 |

`OverhaulStockTask` 에 선택 칸 둘: `overrides?: string[]` · `seen?: { serialRaw: string; stockSerial: string; location: string }`.
**안 넘기는 기존 호출자(위치 적기 묶음·CMD 자동)는 지금과 글자까지 같게** 동작해야 합니다(`memoTail?` 를 더했을 때와 같은 방식).

### 7-2 **안 뚫는 것 — 그대로 막음**

| 막이 | 왜 |
|---|---|
| **남의 기기**(`device_owner='foreign'`) | ★ 불변식 F — 남의 사양이 영업웹으로 샘. **뚫는 길을 만들지 말 것** |
| **위치(J)** | CMD 자동 길이 "위치는 절대 안 씀"으로 못 박은 칸. 선반은 `위치 적기` 목록에서 사람이 |
| 구글시트 `오버홀사양` 거울 | 2026-12-16 부터 꺼짐 — 그대로 |
| 임대중 | 2026-12-17 에 **이미** 사양만 쓰도록 열려 있음 — 그대로 |

### 7-3 서버가 화면 말을 안 믿는 방법 (D8)

```
화면이 보냄 : overrides: ['serial','reshipped']
              seen: { serialRaw, stockSerial, location }   ← 창에 보였던 값 그대로
서버가 확인 : 방금 읽은 기록 serial_raw == seen.serialRaw      (sameSerialExact)
              방금 읽은 IT재고 serialNo  == seen.stockSerial
              방금 읽은 IT재고 location  == seen.location     (앞뒤 공백만 무시)
              → 하나라도 다르면 전부 거절
                "그 사이 값이 바뀌었어요 — 다시 보고 확인해 주세요."
              → 실제로 걸리지 않은 막이 코드는 **조용히 무시**(모르는 코드도)
```

- `seen` 이 없으면(옛 화면) `overrides` 는 **통째로 무시** → 예전처럼 거절.
- 이 확인이 막는 사고: A 기기 창을 열어 둔 사이 목록이 바뀌어 **B 기기에 확인이 먹히는 것**.

### 7-4 되돌릴 수 있나

| 무엇 | 되돌림 |
|---|---|
| IT재고 사양(B) 한 칸 | **됨** — 자산 이력에 `사양 변경 (예전 → 지금)` 이 남아 **예전 글자를 그대로** 알 수 있음. 기기 수정 창에서 다시 넣으면 복구 |
| IT재고 시리얼 한 칸 | **됨** — 같은 방식으로 자산 이력에 예전 값이 남음 |
| 자산 이력 줄 | 안 지움(누가 확인했는지가 목적) |
| 앱 오버홀 기록 | 기존 `[취소]` |
| 구글시트 `오버홀사양` | 거울이 꺼져 있어 **처음부터 안 감** |
| **영업웹 `it-device/1`** | **가장 큰 바깥 피해** — 틀린 사양이 견적서에 나갈 수 있음. 사양을 되돌리면 같이 돌아오지만 **그 사이 나간 견적은 못 되돌림** |
| 위치(J) | 이번 길에서 **안 씀** |

---

## 8. 작업 분해

### 8-1 1차 — CMD 보류 + 공용 다름 상자 + 막이 뚫기

| 직원 | 할 일 | 파일 |
|---|---|---|
| **db-schema** | **없음**(SQL 0 — D12·D23 확인만) | — |
| **developer A**(순수) | ⓐ `autoRules.ts` — `DIFF_FIELDS` export + **값까지 담는 짝 함수** + `diffOverhaulValues` 를 그 위에 다시 얹음(**글자 결과 동일** Node 대조) + `AutoInput.confirmSerial?` ⓑ `judge.ts` — `pickTwoLatest` 추가 · `checkSerial` 을 **값 여러 개** 받도록 넓힘(§11-3, 한 값 호출은 글자까지 같게) · `:394` 한 줄 ⓒ **새 순수 파일 `lib/overhaulSpec/diff.ts`** — ① 축 줄 만들기(`checkSerial`·`planSpecEdit`·`splitSpecLabel` **import**) + "메인보드 갈았나"·"자산번호와 같다" 한 줄 + 120자 자르기 + **막이 목록 만들기**(`BlockerView` — 글자는 여기 한 곳) | `autoRules.ts` · `judge.ts` · **새** `lib/overhaulSpec/diff.ts` |
| **developer B**(서버) | ⓐ `apply.ts` — `overrides?`·`seen?` + `planTask` 의 §7-3 확인 + `memoTail` 꼬리 ⓑ `actions.ts stockView` 에 `serialNo` 한 줄 ⓒ `collectRun.ts` — `resolveOverhaulInboxRow` 가 `overrides`·`seen` 을 그대로 넘김 ⓓ `inboxActions.ts` — 인자 둘 + **새 액션 `getOverhaulInboxDiff(id)`**(첫 줄 `requireUser`) | `apply.ts` · `collectRun.ts` · `app/overhaul/actions.ts`(한 줄) · `app/overhaul/inboxActions.ts` · `types.ts` |
| **ui-designer** | ⓐ **새** `components/overhaul/OverhaulDiffBox.tsx`(5-0, 네 자리 공용) ⓑ **새** `components/overhaul/OverhaulConfirmDialog.tsx`(막이마다 체크 — `createPortal(document.body)`, `SpecChangeDialog` 선례) ⓒ **새 CSS** `components/overhaul/overhaulDiff.css`(`.oh-df-*`) ⓓ `OverhaulInboxBox.tsx` 에 `왜 다른지 보기` + 창 연결 | `components/overhaul/*` · `app/globals.css` **안 건드림** |
| **integration-rules** | 구현 **전후** — 구글시트 쓰기 요청 수가 안 늘었나 · 수식 칸 안 쓰나 · 새 시트 쓰기 길 0 · 로그에 시리얼·번호 없나 · **남의 기기·위치(J) 막이가 그대로인가** · `memoTail` 글자를 읽는 코드가 없나 | — |
| **qa-checker** | 타입·빌드 · `confirmMac` 과 안 섞이나 · `overrides` 없는 기존 호출자 **그대로** · `diffOverhaulValues` 글자 동일(Node) · 390·1280·1920 | — |

### 8-2 1차와 **나란히** — 시리얼 추출 고치기(§11)

| 직원 | 할 일 | 파일 |
|---|---|---|
| developer A | `parse.ts` — `[시리얼 번호 (S/N)]` 블록의 **값 줄 전부**를 `serialAlts` 로(첫 줄은 `serialRaw` 그대로) · `config.ts OVERHAUL_GENERIC_SERIALS` 에 몇 개 추가 | `lib/overhaulSpec/parse.ts` · `config.ts` · `types.ts` |
| developer B | `prepare.ts`·`collectRun.ts`·`actions.ts` 가 `serialAlts` 를 judge 에 넘김(저장 시점만) | 세 파일 각 한두 줄 |
| 팀장 | **사용자에게 `.bat` 교체 줄 전달**(§11-6) + 바꾸기 전에 MSI 한 대에서 §11-7 확인 명령 한 번 | — |
| qa-checker | 옛 원문 15가지로 `serialRaw`·`raw_hash`·`rawAssetId`·조각 수가 **HEAD 와 같은지**(2026-12-16 때 쓴 방법 그대로) | — |

### 8-3 2차 — 미리보기 · 두 목록 · IT재고 시리얼 고치기

| 직원 | 할 일 | 파일 |
|---|---|---|
| developer B | `actions.ts` — 미리보기·판에 `diff`·`stockSerial`·`blockers`(**추가 읽기 0**) · `placeOverhaulDevices` 가 `overrides`·`seen` 받기 · **새 액션 `setStockSerialFromOverhaul`**(§9) | `app/overhaul/actions.ts` |
| developer A | — | — |
| ui-designer | `OverhaulRowsTable.tsx`(☑ 조건·다름 상자) · `OverhaulPlaceList.tsx`(배지·`[보기]`·`check` 모드 단추) · `OverhaulPage.tsx`(창 연결·묶음 건너뛰기 안내) | `components/overhaul/*` |
| integration-rules | **다시**(시트에 쓰는 칸이 사양 하나 → 사양·시리얼 둘로 늘어남) | — |
| qa-checker | `사양 다름` 칩 숫자가 늘어난 게 맞는지(D14) · 묶음이 막이 있는 줄을 건너뛰는지 | — |
| 팀장 | 설명서 `lib/manual/docs/overhaul.ts` — "다르면 빨강 — 그 기기는 IT재고를 안 바꿔요" 를 **고칠 것** + 시리얼 네 군데 읽기 설명 + `updated` 날짜 | `lib/manual/docs/overhaul.ts` |

### 8-4 3차 — 지난 기록 비교를 전 화면으로 · `lib/releases.ts` 한 줄 · CLAUDE.md 오버홀 절에 규칙 추가

---

## 9. IT재고 시리얼을 여기서 고치기 (D19·D20)

**`lib/inventory/sheets.ts` 0줄 수정**으로 됩니다 — 시리얼은 **이미 쓰기 허용 칸**입니다.

```
sheetCellPlan.ts:19  WRITABLE_ROLES = ['spec','remark','model','brand','location','serial','screen']
sheetCellPlan.ts:67  serial: asset.serialNo
sheets.ts:998        updateAssetInSheet(originalAssetId, asset, before)   ← before 를 주면 **바뀐 칸만** RAW 로
```

새 서버 액션 `setStockSerialFromOverhaul({ assetId, recordId, seen })` (`app/overhaul/actions.ts`):

1. 첫 줄 `requireUser()` + 같은 사이트 확인
2. `readOverhaulInventory()` 1회 → 그 줄(`row`) · `readOverhaulLatestByKeys` 로 그 기기 최근 기록
3. **값은 화면에서 안 받음** — 서버가 **기록의 `serial_raw`** 를 씀(D20). 사람이 아무 글자나 못 침
4. 막는 것: 남의 기기 · 노트북·데스크탑 아님 · 기록 시리얼이 비었거나 `isGenericSerial` · `seen` 이 방금 읽은 값과 다름 · 이미 같은 값
5. `updateAssetInSheet(row.assetId, { ...row, serialNo: 기록 시리얼 }, row)` **한 번** → 그 칸 하나만 바뀜(수식 칸·비고 안 건드림)
6. 자산 이력 한 줄 — `시리얼 수정 — 오버홀 기록 값으로 (홍길동)`, `fromLocation`·`toLocation` **null**
7. 앱 DB 거울은 `updateAssetInSheet` 안의 write-through(2026-12-18 M3-A)가 **저절로** 함 — 따로 쓰지 말 것

화면: 확인 창의 **[IT재고 시리얼을 이 값으로 바꾸기]**. 누르기 전에 한 줄 경고 — `IT재고에 적힌 번호(ABC0000000)가 지워지고 이번에 읽은 번호(XYZ1111111)로 바뀌어요.` 성공하면 창이 다시 계산되어 `시리얼` 막이가 사라집니다.

> **왜 "값을 직접 못 치게" 하나** — 이 화면은 창고에서 핸드폰으로도 씁니다. 아무 글자나 칠 수 있게 하면 오타가 **바로 구글시트에** 들어가고, 그 번호로 반출·청구·영업웹이 기기를 찾습니다. 자유 입력은 지금처럼 기기 수정 창(사람이 라벨을 보고 치는 자리)에 둡니다.

---

## 10. 근본 ①: 지금 왜 시리얼이 어긋나나

| 보이는 것 | 진짜 까닭 |
|---|---|
| "시리얼에 자산번호가 들어가 있다" | 기업용 PC 는 BIOS 에 **자산 태그 칸**(`Win32_SystemEnclosure.SMBIOSAssetTag`)이 따로 있고, 납품처가 **BIOS 시리얼 칸에 자산번호를 써 넣기도** 합니다. 그 값을 읽으면 "시리얼 = 자산번호"로 보임 |
| **MSI 는 겉 스티커와 안 값이 다름** | 지금 스크립트는 BIOS 에 적힌 글자(`Win32_BIOS.SerialNumber`) 하나만 읽습니다. 제조사가 거기에 스티커와 다른 값(또는 `To Be Filled By O.E.M.`)을 넣는 경우가 있습니다. **진짜 번호는 메인보드(`Win32_BaseBoard.SerialNumber`)나 제품(`Win32_ComputerSystemProduct.IdentifyingNumber`) 쪽에 있는 때가 많습니다** |
| 조립PC | BIOS·메인보드 둘 다 기본 글자 → 이미 `isGenericSerial` 로 회색 처리(막지 않음) |

---

## 11. 근본 ②: 시리얼을 네 군데서 읽기 (D21~D25)

### 11-1 추천안 — "여러 군데서 다 적고, 하나라도 맞으면 같음"

스크립트가 `[시리얼 번호 (S/N)]` 블록에 **네 값을 한 줄씩** 적고, 앱은 그중 **하나라도** IT재고와 같으면 `same` 으로 봅니다.

```
[시리얼 번호 (S/N)]
ABC0000000          ← ① Win32_BIOS.SerialNumber          (반드시 첫 줄 — D22)
DEF1111111          ← ② Win32_BaseBoard.SerialNumber
ABC0000000          ← ③ Win32_ComputerSystemProduct.IdentifyingNumber
A0001               ← ④ Win32_SystemEnclosure.SMBIOSAssetTag
```

### 11-2 **무엇이 안 바뀌나** (코드로 확인함 — 가장 중요한 절)

| 걱정 | 확인한 것 | 결론 |
|---|---|---|
| 조각이 둘로 쪼개지나 | `splitOverhaulPaste` 는 **`[자산번호]` · `[호스트네임…]` · `--- PC 정보 보고서 ---`** 세 머리말에서만 쪼갬(`paste.ts headerFormatOfLine`:42) | **안 쪼개짐** — 값 줄만 늘어나므로 |
| 블록이 갈라지나 | `splitRawBlocks`(`parse.ts`:21) 는 `[이름]` 줄에서만 새 블록. 값 줄은 모두 그 블록 | **안 갈라짐** |
| 저장되는 시리얼이 바뀌나 | `serialRaw = firstValueLine(…)`(`parse.ts`:349) = **첫 값 줄 하나** | **BIOS 값을 첫 줄에 두면 그대로**(D22) |
| 남의 기기 열쇠(`S:시리얼`) | `owner.foreignKeyOf` 는 `serialRaw` 만 씀 | **그대로** |
| 기준일 찾기 | `judge.findBaseDate` 의 `serials` 는 `[IT재고 serialNo, record.serialRaw]` | **그대로**(2차에서 alts 를 넣을지는 따로) |
| `overhaulRawCanonical`·`splitOverhaulPaste`·`rawAssetIdOf` | **한 글자도 안 고침** | 2026-12-16 때의 약속 그대로 |
| 이미 저장된 ~1,000줄 | 그 줄들의 `raw_text` 가 안 바뀜 | **`raw_hash`·`sheet_fingerprint` 그대로** |

### 11-3 앱이 할 일 (1차 — SQL 0)

1. `parse.ts` — `serialRaw` 는 **그대로**, 그 블록의 **나머지 값 줄**을 `serialAlts: string[]`(겹침·공백 제거, 최대 5개, 각 60자) 로 더함.
2. `judge.checkSerial` 을 **값 여러 개**를 받도록 넓힘:
   - 지금 쓰임새(`checkSerial(한 값, 재고값)`)는 **글자까지 같게** 동작해야 함(qa-checker Node 대조).
   - 규칙: 쓸 만한 값(빈 값·`isGenericSerial` 아님) 중 **하나라도** `sameSerialKey` 면 `same`(글 `시리얼 같음 — 다른 자리에서 읽은 번호가 맞았어요`), 하나라도 `close` 면 `close`, 전부 다르면 `different`, 쓸 만한 값이 하나도 없으면 지금처럼 `generic`/`paste_empty`.
3. 읽어 온 값이 **자산번호와 같으면** 화면 한 줄 `BIOS 에 자산번호를 적어 둔 기기예요`(막지는 않음).
4. `config.ts OVERHAUL_GENERIC_SERIALS` 에 자산태그 기본 글자 몇 개 추가 — `No Asset Tag` · `Asset Tag` · `0123456789` 류. (이 목록에는 DB 검사가 없어 코드만 고치면 됨. `isGenericSerial` 은 `foreignKeyOf` 도 쓰므로 **진짜 번호일 리 없는 글자만** 넣을 것.)
5. 넘기는 곳 세 군데: `prepare.ts`(미리보기·저장) · `collectRun.ts`(CMD 창구) · `actions.ts`(저장).

### 11-4 저장된 기록에도 남길까 (D23)

| 안 | 좋은 점 | 나쁜 점 |
|---|---|---|
| **1차 — 안 남김(SQL 0, 추천)** | 지금 가장 아픈 곳(**CMD 보류 목록 · 미리보기 빨강**)이 바로 조용해짐. SQL·배포 순서 걱정 0 | 저장된 기록을 다시 보는 **기기 목록**은 값 하나만 보므로 `확인 필요` 에 다시 뜸 |
| 2차 — SQL 65번 `serial_alts` 한 칸 | 목록까지 저절로 조용해짐 | SQL 하나 늘어남(sql-review 필요). 1차 배포 뒤 실제로 몇 건 남는지 보고 정하는 게 맞음 |

### 11-5 알고 가는 것

- **저장 땐 `같음`, 목록엔 `다름`** — 1차에서는 저장 시점만 여러 값을 보므로 같은 기기가 목록에서는 다시 `확인 필요` 로 보일 수 있습니다. 그때 쓰는 길 = 확인 창(§5-1) 또는 **목록에서 치우기**(`list_hidden`, 이미 있음). 2차(D23)가 이 틈을 메웁니다.
- **BIOS 값이 비어 있는 기기**는 지금 `원문에 시리얼이 없어요`(회색·안 막음)인데, 바꾼 뒤에는 **둘째 값이 첫 줄이 되어** 비교가 생기고 `다름`(빨강)이 될 수 있습니다. 정보가 늘어난 것이라 나쁜 변화는 아니지만, **지금 회색이던 줄 몇 개가 빨강으로 바뀝니다** — 확인 창이 있으니 막히지는 않습니다.
- **같은 기기를 바꾸기 전·후에 올리면 `raw_hash` 가 달라집니다**(D25) → 같은 날이면 "다른 원문"으로 보여 앞 기록을 취소하고 새 기록을 만듭니다(지금도 그렇게 도는 길). 그리고 **치웠던(`void`) 줄도 글이 달라져 다시 받습니다**.
- 스크립트가 PowerShell 을 한 번 더 부르므로 수집이 **1~2초쯤 느려집니다**.
- `wmic` 은 새 윈도우에서 빠지는 중이라 **`Get-CimInstance` 로 적습니다**(지금 스크립트가 `wmic` 을 쓰고 있다면 이 줄만이라도 바꿔 두는 게 좋습니다).

### 11-6 사용자에게 줄 `.bat` 교체 줄 (D24)

> 스크립트는 저장소에 없습니다(오버홀 PC 의 `.bat`). **지금 `[시리얼 번호 (S/N)]` 머리말 바로 아래에서 값을 찍는 줄만** 아래 한 줄로 바꾸세요.
> **머리말 줄 `[시리얼 번호 (S/N)]` 은 한 글자도 바꾸지 마세요** — 앱이 그 이름으로 블록을 찾습니다(`parse.ts` 가 `/^시리얼/`).

```bat
powershell -NoProfile -Command "@((Get-CimInstance Win32_BIOS).SerialNumber,(Get-CimInstance Win32_BaseBoard).SerialNumber,(Get-CimInstance Win32_ComputerSystemProduct).IdentifyingNumber,((Get-CimInstance Win32_SystemEnclosure).SMBIOSAssetTag -join ' ')) | ForEach-Object { ($_ -replace '\s+',' ').Trim() } | Where-Object { $_ -ne '' }"
```

바꾸고 나서 **꼭 지킬 것**(CLAUDE.md `.bat` 주의사항):

| 지킬 것 | 왜 |
|---|---|
| `chcp 65001 > nul` 과 `if /i "%~1"=="COLLECT" goto :COLLECT` 는 **맨 위 두 줄**(`cls` 는 그 뒤) | 수집 쪽에서 돌면 파이프에 보이지 않는 글자가 섞임 |
| 메인 끝에 `goto :EOF` | 없으면 수집이 두 번 돎 |
| **UTF-8(BOM 없음)·CRLF** 로 저장 | CP949 면 머리말+값이 섞여 서버로도 못 고침 |
| `:COLLECT` 안에서 **변수 `echo` 금지** | 위 줄은 변수를 안 씀(그대로 쓰세요) |
| **BIOS 가 첫 값** · **라벨(`BIOS:`) 금지** | D22 — 라벨을 붙이면 저장되는 시리얼 글자가 바뀜 |
| `[자산번호]` 머리말을 글 맨 앞에 **새로 끼우지 말 것** | 조각이 둘로 쪼개짐 |
| 바꾼 뒤 **한 대만 먼저** 올려 `📥 CMD 로 받은 것` 에서 확인 | 조각 수·자산번호·사양이 예전과 같은지 |

### 11-7 MSI 한 대에서 먼저 눈으로 보기 (읽기만 — 아무것도 안 바꿈)

PowerShell 창에 그대로 붙여넣으세요. `Get-CimInstance` 는 **읽기만 하는 명령**이라 기기에 아무것도 쓰지 않습니다.

```powershell
'BIOS     : ' + (Get-CimInstance Win32_BIOS).SerialNumber
'메인보드 : ' + (Get-CimInstance Win32_BaseBoard).SerialNumber
'제품     : ' + (Get-CimInstance Win32_ComputerSystemProduct).IdentifyingNumber
'자산태그 : ' + ((Get-CimInstance Win32_SystemEnclosure).SMBIOSAssetTag -join ' ')
```

네 줄 중 **스티커에 적힌 번호와 같은 줄이 어느 것인지** 알려 주시면, 그 자리를 첫 줄로 올릴지(= 지금 스크립트를 그 값으로 바꿀지) 같이 정하겠습니다. 기기마다 다를 수 있어 **네 개를 다 적는 안(D21)** 을 추천드리는 것입니다.

---

## 12. 위험 · 사용자에게 물을 것

### 12-1 위험 (알고 가는 것)

| 위험 | 크기 | 줄이는 법 |
|---|---|---|
| 사람이 잘못 확인해 **남의 기기 사양을 덮어씀** | **큼** — 영업웹 견적에 틀린 사양이 나감 | 한 대씩만(D11) · 막이마다 체크 따로 + 경고 글이 다름 · 서버가 본 값 재확인(§7-3) · 자산 이력에 뚫은 막이·사람 이름 · 되돌리는 법(§7-4) |
| **판매·폐기·다시 나감까지 열림** | **중간~큼**(사용자가 알고 고름) | 기본은 계속 막힘 — `overrides` 에 그 코드가 있고 체크를 켰을 때만. 경고 글에 "지금 그 기기가 아닐 수 있다"를 그 자리에서 |
| IT재고 시리얼을 잘못 덮어씀 | 중간 | 값 **직접 입력 없음**(D20) · 덮어쓸 번호를 글자로 보여 주고 누름 · 자산 이력에 예전 값 |
| `사양 다름` 칩 숫자가 갑자기 늘어남 | 작음 | D14 — 배포 전에 알림 |
| 두 목록에 같은 기기 | 작음 | D15 — 일부러 |
| **스크립트 바꾼 날 같은 기기가 "다른 원문"으로 보임** | 작음 | D25 · §11-5 — 그날 하루 눈에 띔. 치웠던 줄이 다시 올라올 수 있음 |
| **회색이던 줄이 빨강으로** (BIOS 시리얼 빈 기기) | 작음 | §11-5 — 확인 창이 있어 막히지 않음 |
| CMD 보류에서 `왜 다른지 보기` 를 연달아 누르면 시트 읽기 증가 | 작음 | 누를 때만 1회 · 창이 열린 동안 다시 안 읽음 · 429 면 "잠시 뒤" |
| `diffOverhaulValues` 를 고치다 **CMD 취소 이유 글자가 바뀜** | 중간 | Node 전후 대조(qa-checker 필수) |
| 로그인이 아직 'test' | — | 기존과 같음. `inboxActions.ts`·`actions.ts` 는 이미 `requireUser` |

### 12-2 사용자에게 물을 것 — **한 가지만**

> **MSI 기기에서 §11-7 네 줄을 한 번 찍어 보내 주실 수 있을까요?**
> 네 값 중 **스티커(겉면)에 적힌 번호와 같은 줄이 어느 것인지**만 알면 됩니다(읽기만 하는 명령이라 기기는 아무것도 안 바뀝니다). 기기마다 다를 수 있어서 저희 추천은 **네 개를 다 적어 두고 하나라도 맞으면 같은 기기로 보는 것**인데, 실제 값을 한 번 보면 순서를 더 잘 정할 수 있습니다.

(❓Q1·Q2 는 2026-12-18 답 받음 — D9·D19 에 반영했습니다.)

---

## 13. 하지 않을 것 (범위 밖)

- 구글시트 `오버홀사양` 거울 다시 켜기 · IT재고 **위치(J)** 를 이 길로 쓰기 · **새 시트 쓰기 길** 만들기
- `lib/inventory/sheets.ts`·`sheetCellPlan.ts` 고치기 — **0줄 수정**(앱 DB 이사 write-through 가 막 끝난 파일)
- 영업웹 창구 `it-stock/1`·`it-device/1`·`it-reserve/1` 바꾸기 — **한 글자도**
- **남의 기기**(`foreign`) 막이 뚫기 · 남의 기기 다름 보기(★ 불변식 F)
- 1차 새 SQL·새 표·새 환경값 (2차에 65번을 쓸지 결정 — D23)
- "다음부터 안 묻기" 기억해 두기 (D13)
- IT재고 시리얼 **자유 입력**(D20) · 번호 자동 짐작
- `app/globals.css` 손대기 — 새 CSS 파일로
- 묶음(여러 대)에서 막이 확인 한 번에 받기 (D11)
- 오버홀 PC `.bat` 를 저장소에 들여놓기 — 교체 줄만 전달(D24)
- IP 읽기(지금도 안 읽음 — MAC 만)
