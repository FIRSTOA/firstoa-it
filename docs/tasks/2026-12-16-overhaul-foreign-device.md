# 오버홀 사양 — 자산번호 직접 넣기 · 남의 기기(업체명) 메모

> 2026-12-16 · 기획실(도면우) · 코드 변경 없음(설계안)
> 바로 앞 작업: `docs/tasks/2026-12-15-overhaul-collect.md`(CMD 창구 ①단계) — 이 문서는 그 위에 얹는 ②단계.

---

## §0 사용자 답 (2026-12-16) — **이 표가 본문보다 우선**

| # | 물어본 것 | 사용자 답 | 그래서 |
|---|---|---|---|
| **Q1** | 스크립트가 **언제** 물을까요 | *"마지막에 입력란을 띄우고 자산번호가 맞으면 그냥 엔터 치게 업체명도 표기필요하면 적게 하고 아니면 엔터"* | **사양을 다 보여 준 맨 마지막에**, **늘 두 줄**. 둘 다 Enter 면 그대로. (첫 추천 "이름이 자산번호 꼴이면 안 묻기"는 **버림**) |
| **Q2** | 번호가 **IT재고에 없으면** 손볼 것으로 둘까요 | **아니요 — 지금처럼 그냥 기록** | `not_in_stock` 안전장치는 **안 넣음**(물었고 거절함). 남는 위험은 §12-1 |
| **Q3** | SQL·스크립트 건네기 | **사용자가 직접 파일에서 실행** | 문서는 **순서표 번호 51**만 정확하면 됨 |
| **Q4** | 남의 기기에 자산번호가 있으면 | *"남의 기기여도 유지보수 계약을 맺어서 자산번호를 부여할수도있어 **입력이 있다면 버리지말아**"* | **자산번호를 절대 버리지 않는다.** 앞 판의 `foreign ⟹ asset_key=''` 규칙·"업체명이 있으면 번호를 버림"은 **취소.** 남의 기기 표시는 이제 **`device_owner` 칸 하나뿐** → §8 을 통째로 다시 폄 |

이 표와 다른 글이 본문에 있으면 **이 표가 맞음.**

---

## §1 한 줄 목표 · 쓰는 사람

**한 줄 목표** — 오버홀 수집 스크립트를 **오버홀대기 기기 말고 임대중 기기·고객 소유 PC 에서 돌려도** 사양이 제자리에 남게 한다.
사양을 다 보여 준 **맨 마지막에** 두 줄을 물어, 번호가 다르면 **번호를 쳐 넣고**, 우리 자산이 아니면 **업체명을 적는다**(번호가 있으면 **둘 다** 저장).
남의 기기 기록은 **우리 구글시트·IT재고·영업웹 창구·판(기기 목록)에 한 글자도 안 간다** — 번호가 우리 번호와 겹쳐도.

| 쓰는 사람 | 어디서 | 무엇 |
|---|---|---|
| IT 팀원 | **현장·고객사 PC**(검은 창) | 스크립트 한 번 → 사양을 보고 → 두 줄 답(보통 Enter·Enter) |
| IT 팀원 | **작업대 PC** `/overhaul` | 올라온 것 확인 · 손볼 것 [담기] · 시트 등록 🔁 · IT재고 사양·위치 |
| IT 팀원 | **핸드폰**(창고) | 지금 그대로(선반 위치 적기). **남의 기기는 핸드폰에서 할 일이 없음** |

---

## §2 조사 — 이미 되어 있는 것(출발점)

| 확인한 것 | 파일 : 함수 | 뜻 |
|---|---|---|
| 새 판 `[자산번호]` 값은 **꼴 검사 없이 그대로** 씀 | `paste.ts rawAssetIdOf`(`fmt === 'new'` 갈래) | 그 한 줄만 사람이 친 번호로 바꿔 올리면 **파싱 쪽은 이미 그대로 됨** |
| 조각을 쪼개는 머리말은 **셋뿐** | `paste.ts headerFormatOfLine` | **새 `[업체명]`·`[컴퓨터 이름]` 블록은 조각을 안 쪼갬**(확인함). 거꾸로 **`[자산번호]` 를 글 맨 앞에 새로 끼우면 조각이 둘로 쪼개짐**(§5-3) |
| 부품 읽기는 블록 **이름으로** 고름 | `parse.ts splitRawBlocks` + `BLOCK_NAMES` | `업체명`·`컴퓨터 이름`은 **어디에도 안 걸림**(확인함) |
| 번호가 비면 기록을 안 만듦 | `prepare.ts prepareBlock` → `problem='no_asset_id'` | 남의 기기를 막던 유일한 관문 — 업체명이 있으면 넘어가게 넓힘 |
| **`asset_key` 로 좁히는 select 는 store.ts 에 딱 두 곳** | `readOverhaulActiveByKeys`(`.in('asset_key', …)`) · `readOverhaulLatestForExport`(`.eq('asset_key', …)`) | **§8 의 핵심** — `readOverhaulLatestByKeys` 는 앞 함수를 추려 쓰므로 한 곳만 고치면 둘 다 좁혀짐(확인함) |
| 거울이 집어 가는 문도 **한 곳** | `store.ts readOverhaulMirrorTodo` — `runOverhaulMirror()` 와 `{ids}`(🔁) **둘 다** 여기를 지남(확인함) | **`sheetMirror.ts`·`mirrorPlan.ts` 를 안 고치고** 막을 수 있음 |
| 같은 날 하나 색인 | `it_overhaul_specs_asset_day_uq (asset_key, overhaul_date) where asset_key<>'' and overhaul_date is not null and voided_at is null` | **우리 A0001 과 남의 A0001 이 같은 열쇠 공간** → §7-1 에서 `device_owner` 로 가름 |
| 점검 SQL 은 색인을 **이름으로만** 봄 | `check_applied.sql` 36번 `('idx','it_overhaul_specs','it_overhaul_specs_asset_day_uq')` | **같은 이름으로 다시 만들면** 36번 점검 그대로 ✅(확인함) |
| 손볼 것 이유 코드는 **SQL 없이** 늘릴 수 있음 | 블록 D `check (problem ~ '^[a-z0-9_]{0,40}$')` | 새 이유에 SQL 불필요(확인함) |
| `[담기]` 는 **손볼 것 줄에만** 보임 | `OverhaulInboxBox.tsx`(`r.state === 'new' ? … : '-'`) | 되돌리는 길(§9-5)에서 이 한 줄을 넓혀야 함 |
| 임대중 기기는 이미 따로 봄 | `judge.ts specToStockDefault`(`st !== '임대중'`) · `PLACEABLE_STATUSES` · `lists.rentedLater` | **§10 — 안 바꿈** |

### 2-1 스크립트 구조는 **팀장이 이 PC 에서 실측해 정함**(다시 재지 말 것)

**파이프를 버리고 PowerShell 이 수집을 직접 돌린다** — 그래야 "맨 마지막에 묻기"가 된다.

```bat
@echo off
chcp 65001 > nul
if /i "%~1"=="COLLECT" goto :COLLECT
cls
setlocal
set "ITSELF=%~f0"
set "ITURL=<배포 주소>/api/export/overhaul/collect"
set "ITKEY=여기에_열쇠_붙여넣기"
powershell -NoProfile -ExecutionPolicy Bypass -Command "…(§4-2 한 줄)…"
rem …powercfg 등 지금 쓰던 줄…
goto :EOF
:COLLECT
rem …수집 블록 그대로(echo [자산번호] / hostname / …)…
goto :EOF
```

| 실측으로 **되는 것** | |
|---|---|
| `& $env:ComSpec /c ($q+$env:ITSELF+$q+' COLLECT')` 로 자기 자신 부르기 | 한글 그대로 · `OutputEncoding` utf-8 · **첫 줄 안 사라짐** · 빈 줄 보존 · 경로에 띄어쓰기·한글 OK(`$q=[char]34`) |
| `(?m)^\[자산번호\]\r?\n(.*)$` 로 수집된 번호 읽기 | 됨 |
| **진짜 콘솔 창** | `[Console]::IsInputRedirected = False` → **`Read-Host` 작동** |

| 사라진 옛 제약(파이프가 없어서) | 그대로 남는 제약 |
|---|---|
| ~~PowerShell → 네이티브 파이프 첫 줄 사라짐~~ · ~~`call :LABEL \|` 안 됨~~ | 임시 파일 금지 · `chcp`+`if` **맨 위 두 줄**(`cls` 는 그 뒤) · 메인 끝 `goto :EOF` 없으면 **수집 두 번** · `.bat` 는 **UTF-8(BOM 없음)·CRLF** · `catch` 에서 **`InnerException`** · **빈 변수 `echo` → `ECHO is off.`** |

---

## §3 상황 넷 + 서버가 어떻게 가르나

**판정은 순수 함수 한 곳** `lib/overhaulSpec/owner.ts decideOwner`. 화면·창구·저장이 같은 함수를 씀.

| # | 상황 | 올라간 `[자산번호]` | 올라간 `[업체명]` | 판정 | 기록 | 시트 거울 | IT재고 B·J |
|---|---|---|---|---|---|---|---|
| 1 | **오버홀대기**(사무실) | 컴퓨터 이름 = 번호(Enter) | 없음(Enter) | `ours` | 만듦 | `pending`(**지금과 똑같음**) | 사람이 ☑·📍 |
| 2 | **임대중**(우리 기기, 고객사) | **사람이 친 번호** | 없음 | `ours` | 만듦 | `pending` | 기본 꺼짐(§10) |
| 3 | **남의 기기**(고객 소유) | **있으면 그대로 저장**(없으면 빈칸) | `OO상사` | **`foreign`** | 만듦 | **`off` — 영영 안 붙음** | **안 씀** |
| 4 | 번호도 업체명도 없음 / 번호 자리에 번호가 아닌 글자(`ECHO is off.`·따옴표만) | 빈칸·잡음 | 없음 | — | **안 만듦** → 손볼 것 `no_asset_id` | — | — |

- **Q4 로 바뀐 것**: 3번에서 **자산번호를 버리지 않는다.** 남의 기기도 PC유지보수 계약으로 우리가 번호를 붙여 둘 수 있음.
- **그래서 "남의 기기" 표시는 `device_owner` 칸 하나뿐** → 막는 일은 전부 §8 의 **불변식 F** 가 한다.
- **Q2 로 거절된 것**: "번호가 **IT재고에 없을 때** 막기" — 안 막음. 남는 위험은 §12-1.
- 4번의 잡음 글자(`ECHO is off.`)는 **번호가 아니라 cmd 가 찍은 글자**라 창구에서만 "번호 없음"으로 본다(§5-4). 화면 [저장] 길은 사람이 보고 누르므로 지금 그대로.

---

## §4 스크립트가 묻는 방식 (Q1 · Q4)

### 4-1 사람이 보는 순서

```
(스크립트 두 번 누름)
 … 사양이 지금처럼 화면에 쭉 뜸 …

 자산번호 [A0001] - 맞으면 그냥 Enter, 다르면 번호를 치세요:
 업체명 - 우리 자산이 아니면 적어 주세요(우리 기기면 그냥 Enter):

 → OO상사 기기 A0001 로 올립니다
 OK  A0001 기록했어요 (1대)
 계속하려면 Enter...
```
- **묻는 글 두 줄은 위 글자 그대로**(검은 창 한국어, `-` 는 반각 하이픈).
  **"업체명을 적으면 번호가 버려진다"는 뜻이 되지 않게** 고쳤음(Q4) — 둘 다 그대로 저장된다.
- 자산번호 줄 `[ ]` 안 = 수집된 값(컴퓨터 이름). 못 읽었거나 번호가 아닌 글자면 **`[없음]`**.
- 확인 줄 한 줄: `→ A0001 로 올립니다` / `→ OO상사 기기 A0001 로 올립니다` / `→ OO상사 기기(번호 없음)로 올립니다` / `→ 번호 없이 올립니다 - 웹앱에서 적어 주세요`.

### 4-2 PowerShell 쪽이 하는 일(순서)

> `.bat` 안에서는 **한 줄**(줄바꿈 금지). 보기 좋게 나눠 적음.

```powershell
$q=[char]34; $nl=[char]10
$raw = & $env:ComSpec /c ($q+$env:ITSELF+$q+' COLLECT')     # ① 수집(한 번만)
$t = ($raw -join $nl)
[Console]::Out.Write($t); Write-Host ''                      # ② 화면에 그대로

$m = [Regex]::Match($t, '(?m)^\[자산번호\]\r?\n(.*)$')        # ③ 수집된 번호
$got = ''; if ($m.Success) { $got = $m.Groups[1].Value.Trim() }
if ($got -match '^(ECHO\b|[" ]+$)') { $got = '' }            #    잡음 줄은 번호로 안 봄

$typed=''; $vendor=''                                        # ④ 맨 마지막에 묻기
if (-not [Console]::IsInputRedirected) { try {
    $hint = $(if ($got) { $got } else { '없음' })
    $typed  = (Read-Host ('자산번호 [' + $hint + '] - 맞으면 그냥 Enter, 다르면 번호를 치세요')).Trim()
    $vendor = (Read-Host '업체명 - 우리 자산이 아니면 적어 주세요(우리 기기면 그냥 Enter)').Trim()
} catch { $typed=''; $vendor='' } }                          #    못 물으면 조용히 넘어감

$id = $(if ($typed) { $typed } else { $got })                # ⑤ 번호는 **안 버림**(Q4)
if ($m.Success -and ($typed -or $vendor)) {                  #    글 고치기(§5-2)
    $new = '[자산번호]' + $nl + $id
    if ($vendor)                    { $new += $nl + $nl + '[업체명]'     + $nl + $vendor }
    if ($got -and $got -ne $id)     { $new += $nl + $nl + '[컴퓨터 이름]' + $nl + $got }
    $t = $t.Substring(0, $m.Index) + $new + $t.Substring($m.Index + $m.Length)
}
Write-Host ('→ ' + …(§4-1 확인 줄)… )
# ⑥ 올리기 — 앞 설계 §6-2 A안 그대로(UTF8 바이트 · WebRequest · x-export-key · catch 에서 InnerException)
```

**지킬 것**
- **둘 다 Enter 면 `$t` 를 한 글자도 안 고친다** → 상황 1 의 글이 **지금과 글자까지 같음**(검사실 조건 **F10**).
- 고칠 때도 **통째로 다시 만들지 않는다** — `Substring` 두 번으로 **맞은 자리만**(`replaceTailInHistory`·`stripNewTag` 와 같은 방식, `-replace` 치환 금지).
- `[자산번호]` 블록을 **못 찾으면 아무것도 안 고침**(옛 판·호스트네임 판 — §5-3).
- `Read-Host` 를 못 할 때는 **묻지 않고 그냥 올림**(§4-3).
- `:COLLECT` 안에서는 **변수를 echo 하지 않음**(`hostname` 그대로) — `ECHO is off.` 가 생길 자리를 없앰.
- 수집은 **한 번만**(`Get-CimInstance` 10번 ≈ 10~20초).

### 4-3 묻기를 못 할 때의 안전판

| 때 | 어떻게 |
|---|---|
| 입력이 다른 데로 연결됨(`IsInputRedirected = True`) | **안 묻고 수집 글 그대로 올림** — ①단계와 같은 결과 |
| `Read-Host` 예외(창이 닫힘·서비스 계정) | `try/catch` 로 **그냥 올림**(사양을 잃는 쪽이 더 나쁨) |
| 사람이 창을 그냥 닫음 | 아무것도 안 올라감 → 다시 돌리면 됨(같은 글이면 "이미 받은 원문") |
| 올리기 실패 | 사양이 **화면에 그대로** → 긁어 복사해 웹앱 붙여넣기 |

---

## §5 올라가는 글의 모양

### 5-1 상황 1(둘 다 Enter) — **지금과 글자까지 같음**
```
[자산번호]
A0001
…(지금 그대로)
```

### 5-2 번호를 바꿨거나 업체명을 적었을 때 — 맞은 자리만 바뀜
```
[자산번호]            ← 번호는 늘 남음(Q4). 남의 기기여도 적었으면 그대로
A0001

[업체명]              ← 업체명을 적었을 때만
OO상사

[컴퓨터 이름]         ← 번호를 바꿨을 때만(원래 컴퓨터 이름을 잃지 않게)
DESKTOP-OOOO

…(아래는 그대로)
```
- `[자산번호]` 머리말 줄은 **늘 남는다**(값이 비어도) — 그 줄이 조각을 가르는 머리말이라, 지우면 그 기기 글이 통째로 버려짐(`headless`).
- **앱은 `[컴퓨터 이름]` 을 읽지 않음**(칸 안 만듦 — [담기]·미리보기에서 사람이 눈으로 봄).

### 5-3 왜 "맨 앞에 `[자산번호]` 를 새로 끼우기"는 안 되나(옛 판·호스트네임 판)

`headerFormatOfLine` 이 `[자산번호]` 를 **조각 시작**으로 보므로, 옛 판 글 앞에 끼우면 `splitOverhaulPaste` 가 **조각을 둘로 쪼갠다**(앞은 부품 없는 조각, 뒤는 번호 없는 조각 — 확인함).
→ **규칙: `[자산번호]` 블록이 이미 있을 때만 그 한 줄을 바꾼다. 없으면 글을 안 고친다.** 우리가 고치는 스크립트는 **늘 새 판**이라 이걸로 충분하고, 옛 스크립트는 **안 고친다**.

### 5-4 읽는 코드

| 값 | 어디서 | 비고 |
|---|---|---|
| 자산번호 | **지금 그대로** `paste.ts rawAssetIdOf` | **한 글자도 안 고침**(시트 줄 지문 재료 — F5) |
| 업체명 | **새 순수 함수** `paste.ts rawVendorOf(text)` — 지금 있는 `firstLineOfBlock` 으로 `[업체명]` 블록 첫 줄(60자) | 블록 이름으로 찾으므로 **세 판 모두에서 됨**(옛 판 글에 끼워 넣어도 `OLD_SECTION_HEAD_RE`·`kvRecords` 에 안 걸림 — 확인함). `PasteBlock.rawVendor` 로 조각이 들고 다님 |
| 잡음 번호 거르기 | **창구에서만** — `collect` 쪽 상수 `COLLECT_NOISE_ASSET_RE`(`^ECHO\b` · 따옴표·공백만) | `paste.ts NOISE_LINE_RE` 는 **안 고침** |

---

## §6 남의 기기 표시 · 중복 막기

### 6-1 칸 셋 + 판정 한 곳

```
device_owner = 'ours' | 'foreign'      (기본 'ours')   ← **남의 기기 표시는 이 칸 하나뿐**
vendor_name  = 업체명 글자(≤60)        (foreign 이면 반드시, ours 면 반드시 빈칸)
foreign_key  = 남의 기기 같은 날 열쇠(≤120, §6-2)
asset_id / asset_key                    ← **ours·foreign 둘 다 가질 수 있음**(Q4)
```

**`owner.ts decideOwner({ assetId, vendorName, editOwner })` — 자산번호는 어느 경우에도 안 버림**

| 들어온 것 | 결과 |
|---|---|
| `editOwner` 없음(= **창구·원문 그대로**) | `vendorName !== ''` → **`foreign`** / 아니면 `ours`(업체명 비움) |
| `editOwner === 'foreign'`(화면 칩) | `foreign` — 업체명 필수 |
| `editOwner === 'ours'`(화면 칩) | `ours` — **업체명은 비움**(DB 가 막음) |

→ DB 에서 **`업체명이 있다 ⟺ 남의 기기`** 가 참이 되게 못 박는다(§7-1). 사람 머릿속 규칙("우리 자산이 아니면 업체명을 적는다")과 글자 그대로 같다.

### 6-2 같은 날 중복

| 겹치는 길 | 어떻게 막나 |
|---|---|
| 똑같은 글을 두 번 올림 | `it_overhaul_inbox.raw_hash` 유일(창구) — 그대로 |
| **우리 기기** 같은 날 두 번 | `it_overhaul_specs_asset_day_uq` 에 **`and device_owner='ours'`** 를 더해 다시 만듦(§7-1) → 남의 A0001 과 안 부딪힘 |
| **남의 기기** 같은 날 두 번 | `foreign_key` 부분 유일 색인 |
| 같은 업체의 **다른 PC** | 열쇠가 달라 안 막힘 |

**`owner.ts foreignKeyOf({ vendorName, assetKey, serialRaw, macAddress })`**
```
foreign_key = 업체열쇠 + '|' + 종류 + ':' + 값
   업체열쇠 = overhaulAssetKey(vendor_name)       (NFKC·띄어쓰기 없앰·대문자 — 있는 함수 재사용)
   값 고르는 차례(Q4 반영) : 자산번호(A:) → 시리얼(S: — isGenericSerial 이면 버림) → 첫 MAC(M:) → 없으면 ''
   값이 '' 면 foreign_key 도 ''                   (= 중복 막기 없음 — 안전하게 통과)
```
- 종류 글자(`A:`·`S:`·`M:`)를 붙여 **번호와 시리얼이 우연히 같아도 안 섞이게.**
- 23505 가 나면 `duplicateIndexOf` 가 `'foreign_day'` 를 돌려주고 창구는 손볼 것 `same_day`, 화면은 지금의 `☑ 나중 것으로 바꾸기` 안내.
- **같은 날 확인을 `asset_key` 로 할 때는 ours 만 본다**(불변식 F) — 남의 기기는 `readOverhaulActiveByForeignKeys` 로 따로.

---

## §7 DB 변경 — `overhaul_specs_schema.sql` **블록 E**(SQL 순서표 **51번**)

> **번호 51** · **먼저 = 36**(본문). 권장 실행 순서는 번호대로 **45 → 46 → 47 → 51**.
> **47번 전에 51번만 먼저 실행돼도 괜찮음** — 블록 E 는 `it_overhaul_specs`(36번이 만든 표)만 건드리고 `it_overhaul_inbox` 는 **안 건드림**.
> 그때는 창구가 지금처럼 503 `no_table`, 화면 손볼 것 상자만 "SQL 47번 먼저" 띠, 붙여넣기 → [저장] 길은 **새 칸까지 정상**.

### 7-1 칸 · 검사 · 색인

| 칸 | 꼴 | 설명 |
|---|---|---|
| `device_owner` | `text not null default 'ours'` | `ours` / `foreign`. **남의 기기 표시는 이 칸 하나뿐** |
| `vendor_name` | `text not null default ''` | 업체명 글자(≤60). **업체명 한 칸만** — 사람 이름·연락처·주소 금지 |
| `foreign_key` | `text not null default ''` | §6-2(≤120). `ours` 면 늘 `''` |

```sql
check device_owner in ('ours','foreign')
-- 업체명이 있다 ⟺ 남의 기기 (한 줄로 양쪽을 다 못 박음 — asset_id/asset_key 검사와 같은 꼴)
check ((device_owner = 'foreign') = (vendor_name <> ''))
check (device_owner <> 'ours') or (foreign_key = '')
check char_length(vendor_name) <= 60 and char_length(foreign_key) <= 120
-- 자산번호에 대한 제약은 **없음** — ours·foreign 둘 다 번호를 가질 수 있음(Q4)

-- 우리 기기 같은 날 하나: 36번이 만든 색인을 **같은 이름으로** 다시 만듦(이름이 같아 36번 점검 그대로 ✅)
drop index if exists public.it_overhaul_specs_asset_day_uq;
create unique index it_overhaul_specs_asset_day_uq
  on public.it_overhaul_specs (asset_key, overhaul_date)
  where asset_key <> '' and overhaul_date is not null and voided_at is null
    and device_owner = 'ours';

-- 남의 기기 같은 날 하나
create unique index if not exists it_overhaul_specs_foreign_day_uq
  on public.it_overhaul_specs (foreign_key, overhaul_date)
  where foreign_key <> '' and overhaul_date is not null and voided_at is null;

+ comment on column 셋
```
- 지금 줄 1,000여 개는 전부 `ours`·`''` → **옮겨 적을 데이터 없음**, 색인 다시 만들기도 실패할 수 없음(한 DO 블록 = 한 트랜잭션이라 틈 없음).
- 36번 본문의 **모양 검사 DO 블록(41칸 목록)은 안 고침** — "적힌 칸이 있나"만 보므로 칸이 늘어도 36번 재실행 가능(블록 B·C 와 같음).
- `supabase/README.md` 맨 아래 51번 한 줄 + `check_applied.sql` **51번 want** = 새 칸 셋 · `it_overhaul_specs_foreign_day_uq` · 새 검사 넷. *36번 want 줄은 그대로*(색인 이름이 같음).

### 7-2 블록 E 전에도 돌아가게(42703 / PGRST204 + 칸 이름)

- `store.ts` 의 `withoutMacRetry`(블록 C 용)와 **같은 방식**으로, 한 문장이 `42703`·`PGRST204` + 낱말 경계 `device_owner|vendor_name|foreign_key` 로 거절되면 **그 칸만 빼고 한 번 더**. 두 겹(MAC × 새 칸)이 되므로 **"빠진 칸 목록" 하나로 일반화**(칸이 다 있는 DB 에서는 **첫 번에 성공**).
- **읽기의 `device_owner='ours'` 거르기도 같이 빠진다** — 괜찮다: 블록 E 전에는 **남의 기기 기록이 생길 수 없으므로**(아래) 거르나 안 거르나 결과가 같다.
- **블록 E 전에는 남의 기기를 기록으로 만들지 않는다** — 표시할 칸이 없는데 만들면 "우리 기기"로 섞인다.
  창구는 손볼 것 `no_vendor_column`, 화면 [저장]은 그 줄만 `failed`("SQL 51번을 먼저 실행해 주세요"). **상황 1·2 는 블록 E 전에도 그대로.**
- 새 이유 코드 `no_vendor_column` 은 **SQL 불필요**(블록 D `problem` 검사가 꼴만 봄 — 확인함).
- **받은 원문함에는 업체명 칸을 안 만든다**(51이 47과 독립).

---

## §8 ★ 새어 나가지 않게 막기 — **불변식 F 와 막는 지점 전부**

> **불변식 F — `asset_key`(자산번호)로 찾는 읽기는 전부 `device_owner='ours'` 로 좁힌다.**
> 남의 기기는 번호를 들고 있어도 **그 번호로는 우리 어느 화면·창구·시트에도 안 잡힌다.**
> 남의 기기에 닿는 길은 셋뿐: **① 최근 기록 목록 ② `foreign_key` 같은 날 확인 ③ 기록 id**.

### 8-1 판정은 순수 함수 한 곳 — `lib/overhaulSpec/owner.ts`

```ts
OVERHAUL_OWNER_COL = 'device_owner'     // 칸 이름 글자는 여기 한 곳
OWNER_OURS = 'ours' · OWNER_FOREIGN = 'foreign'
isForeignRecord(row)                    // 화면·서버 공용 판정
decideOwner(...) · foreignKeyOf(...) · cleanVendorName(...)
```
`store.ts` 안에는 **거르는 한 줄짜리 helper `oursOnly(q, withOwner)`** 를 두고(`withOwner` 가 false = 블록 E 전이면 그대로 돌려줌), **아래 목록의 읽기만** 그 helper 를 거친다. 다른 파일에서 `'ours'` 글자를 직접 쓰지 말 것.

### 8-2 `oursOnly` 를 거쳐야 하는 읽기 **전부**(이 목록이 기준)

| # | 함수(`lib/overhaulSpec/store.ts`) | 막지 않으면 생기는 일 | 그 함수를 쓰는 곳 |
|---|---|---|---|
| 1 | **`readOverhaulActiveByKeys`**(`.in('asset_key', …)`) | 남의 기기 기록이 **우리 기기의 "가장 최근 기록"**이 되어 판·IT재고 반영·MAC 표시가 **남의 사양으로 바뀜** | `readOverhaulLatestByKeys`(이 함수를 추려 씀 — 한 곳만 고치면 됨) → `loadOverhaulBoard`(판·`judge`·`sheetBottomDiffers`) · `saveOverhaulPaste`(같은 날·IT재고 반영 직전 재확인) · `placeOverhaulDevices` · `getAssetOverhaulMac`(자산 상세 MAC) · `readSameDay` |
| 2 | **`readOverhaulLatestForExport`**(`.eq('asset_key', key)`) | **영업웹 기기 상세 `it-device/1` 에 남의 사양이 나감** — 번호가 겹치면 엉뚱한 기기 견적에 실림 | `lib/stockExport/deviceServe.ts`(그 파일 **변경 0**) |
| 3 | **`readOverhaulMirrorTodo`**(`.in('mirror_state', …)`) | **오버홀사양 시트에 붙고**, IT재고 노트북·데스크탑 O~Y 가 **번호로 XLOOKUP** 하므로 우리 기기 화면에 남의 사양이 뜸 | `sheetMirror.ts runOverhaulMirror()` 와 `{ids}`(🔁) **둘 다** 여기를 지남 → **`sheetMirror.ts`·`mirrorPlan.ts` 변경 0** |
| 4 | **`readOverhaulIndex`**(들여오기 계획) | 남의 기록이 시트 줄과 "같은 기기·같은 날"로 잡혀 **가짜 '확인 필요'** 가 남 | `loadOverhaulBoard` → `planOverhaulImport`·`backfillFromSheet` |
| 5 | **`countOverhaulMirrorPending`** | "시트에 아직 못 적은 n" 숫자가 틀어짐(지금은 `off` 라 안 세지만 **두 겹**) | 판 머리 띠 |

**거르지 않는 읽기(일부러)** — `readOverhaulRecent`(최근 기록에 남의 기기도 보여야 함) · `readOverhaulByIds`·`readOverhaulWorkMinutes`·`voidOverhaulRecord`(전부 **id 로** 읽으므로 섞일 수 없음) · 새 `readOverhaulActiveByForeignKeys`(남의 기기 전용).

### 8-3 그 밖의 겹 자물쇠(번호와 상관없이)

| 어디 | 자물쇠 |
|---|---|
| 시트 거울 | ① `prepare.ts newRecordOf` 가 **foreign 이면 `mirror_state='off'`**(한 줄) ② 8-2 의 3번 ③ `retryOverhaulMirror` 는 화면에서도 **🔁 단추를 숨김**(§9-2) |
| IT재고 B·J | ① `saveOverhaulPaste` 가 foreign 을 **`stockWanted` 에 안 담음** ② 미리보기가 남의 기기 줄에 **☑·📍 를 안 보임** ③ `placeOverhaulDevices` 는 8-2 의 1번으로 "그 번호의 최근 기록"을 못 찾음 ④ `apply.ts` **변경 0** |
| 남의 기기는 **IT재고를 아예 안 봄** | `prepareBlock` 이 foreign 이면 `findOverhaulDevice` 를 **건너뜀** → `find='foreign'`(새 값) · `stock` 없음 · `category=''` · `serial_check=''`(judge 안 부름). **그래서 번호가 우리 번호와 겹쳐도 화면에 '우리 기기 정보'가 섞이지 않음** |
| 영업웹 | `EXPORT_COLS`(12칸)에 **새 칸을 넣지 말 것**. `deviceBuild.ts` 는 칸 이름을 적어 옮겨 담으므로 저절로 새지 않음 |
| 자산 이력·나간 기기 집계 | 오버홀 기록을 안 읽음 — **변경 0** |

> **`mirror_state` 는 `'off'` 를 쓰고 새 상태값을 만들지 말 것.** 저장 결과 안내 글만 갈라야 함 — 남의 기기는 **"남의 기기라 오버홀 시트에는 안 적어요."**(`actions.ts` 의 `offIds` 옆에 `foreignIds` 한 줄).

---

## §9 화면 (`/overhaul`) — PC 와 핸드폰

### 9-1 미리보기 줄
1. 줄 맨 앞 **칩 두 개** `🏷 우리 기기` / `🏢 남의 기기` — 처음 값은 서버 판정(`[업체명]` 이 있으면 남의 기기).
2. `우리 기기` — 지금 그대로(✎ 자산번호 칸 **이미 있음**) + `⏱ 소요시간` + `📍 위치` + `☑ IT재고 사양도 바꾸기`.
3. `남의 기기` — **자산번호 칸은 그대로 열려 있고**(Q4 — 계약 번호를 적을 수 있음) + **`🏢 업체명` 칸**(필수, 60자), 📍·☑ **숨김**, 회색 한 줄
   **`남의 기기예요 — IT재고와 대조하지 않고, 시트·IT재고에는 안 적어요`**(= `find='foreign'` 이라 "IT재고에 있음/없음" 표시 자체가 안 뜸).
4. 업체명이 비면 [저장]이 그 줄만 거절(`업체명을 적어 주세요`) — 서버도 같은 검사.
- `OverhaulSaveEdit` 에 `owner?: 'ours'|'foreign'` · `vendorName?: string` 두 칸만 추가. **서버는 화면 말을 안 믿고 `decideOwner` 로 다시 판정**.

### 9-2 최근 기록 목록(`OverhaulRecentList`)
- 제목 자리 = **`🏢 OO상사 · A0001`**(번호가 없으면 `🏢 OO상사`) — **번호를 숨기지 않음**(Q4).
- 시트 칸 = `시트 안 씀(남의 기기)` 회색, **`🔁` 단추 숨김**(눌러도 서버가 거절).
- `✎ 작업자`·`⏱ 소요시간`·`[취소]` 는 그대로. **m-cards 모양 변화 없음**.

### 9-3 번호가 우리 번호와 겹쳐도 되는 이유(화면이 어떻게 다루나)
- 남의 기기 줄은 **IT재고 대조·사양 다름·위치 적기·시리얼 대조·판(기기 목록)에서 아예 빠진다**(§8-2 1번 + §8-3).
- 판에는 **우리 기기만** 뜨고, 남의 기기는 **최근 기록 목록에서만** `🏢` 배지로 보인다.
- 그래서 `OO상사 A0001` 과 우리 `A0001` 이 같은 날 있어도 **색인도 화면도 안 부딪힌다**(§6-2).

### 9-4 검은 창 응답 글
- `OK  A0001 기록했어요 (1대)` / 번호가 없으면 **업체명**을 그 자리에. 원문·컴퓨터 이름은 **안 실음**.

### 9-5 잘못 올렸을 때 되돌리는 길

| 실수 | 바깥에 나간 것 | 되돌리기 |
|---|---|---|
| 우리 기기인데 업체명을 적음(→ foreign) | **없음** | 최근 기록 **[취소]** → 원문함에서 **[담기]** → 🏷 `우리 기기` 로 바꿔 **[저장]** |
| 남의 기기인데 업체명을 안 적음(→ ours) | 🔁 를 눌렀으면 **오버홀사양 시트 줄 하나**(IT재고 O~Y 에도 보임) | **[취소]**(화면이 `시트 줄이 남아 있어요` 로 알려 줌 — 기존 `sheetRowLeft`) → **사람이 시트 줄을 지움** → [담기] → 🏢 로 바꿔 [저장] |

- **지금 `[담기]` 는 손볼 것(`state='new'`) 줄에만 보임**(확인함) → **`▸ 받은 것 전부` 목록에서 `done` 줄에도 [담기]** 를 보이게 넓힌다(`readInboxTexts` 는 상태를 안 가림 — **서버 변경 0**). 다시 저장하면 `markOverhaulInboxDone` 이 **지문으로 확인한 뒤** `spec_id` 를 새 기록으로 바꿈.
- **저장된 기록의 `device_owner` 를 바로 고치는 단추는 만들지 않는다** — `ours → foreign` 은 이미 시트에 붙었을 수 있어 "앱만 바꾸고 시트는 그대로"인 어긋난 상태가 생김. **[취소] → 다시 저장**이 한 길.

---

## §10 임대중 기기 — **지금 규칙 그대로, 안 바꿈**

| 묻는 것 | 지금 | 판단 |
|---|---|---|
| `☑ IT재고 사양도 바꾸기` 기본값 | `specToStockDefault` 가 `st !== '임대중'` 일 때만 참 → **꺼짐** | **맞음 — 안 바꿈** |
| `📍 위치 적기` 대상 | `PLACEABLE_STATUSES` 에 임대중 없음 → `checkPlace` 가 `rented` | **맞음 — 안 바꿈** |
| 판에 어떻게 | `lists.rentedLater` = 참고만 | 그대로 |
| 시트 거울 | `pending` → 사람이 🔁 | **붙여도 됨** — 우리 자산이고 IT재고 O~Y 는 그 번호의 **맨 아래 줄**(가장 최근 사양)을 봄 |

> 사람에게 알릴 한 줄: **임대중 기기 기록은 "오버홀 끝"이 아니라 `임대중 · 참고` 로 보인다.**

---

## §11 작업 분해

> **아무도 안 건드림**: `middleware.ts` · `lib/auth/rules.ts` · `lib/overhaulSpec/{sheetMirror,mirrorPlan,apply,sheetSource,rawStore,summary,judge}.ts` · `lib/stockExport/*` · 창구 라우트 본문 순서.
> `paste.ts`·`parse.ts` 는 **더하기만** — `rawAssetIdOf`·`splitOverhaulPaste`·`overhaulRawCanonical`·`overhaulFingerprintInput`·`NOISE_LINE_RE` **한 글자도 안 고침**.

| # | 누가 | 할 일 | 건드리는 파일 |
|---|---|---|---|
| **C1** | 데이터실(db-schema) | §7-1 블록 E(칸 셋·검사 넷·**색인 두 개 — `asset_day_uq` 는 같은 이름으로 다시**) + 순서표 51 + 점검 SQL | `supabase/overhaul_specs_schema.sql`(맨 끝 블록 E) · `supabase/README.md` · `supabase/check_applied.sql` |
| **C2** | 검사실(sql-review) | C1 검사 — **특히 색인을 지우고 다시 만드는 부분**(한 DO 블록·같은 이름·기존 `overhaul_date is not null` 조건 유지) | — |
| **C3** | 개발실(developer) | **순수 규칙 한 곳** `owner.ts`(§8-1 — `decideOwner`·`foreignKeyOf`·`isForeignRecord`·`cleanVendorName`·칸 이름 상수) + 머리 주석에 **§8-2 목록** | **새 파일** `lib/overhaulSpec/owner.ts` · `config.ts`(`OVERHAUL_FIELD_MAX.vendor_name`·`foreign_key` · `OVERHAUL_INBOX_PROBLEMS` 에 **`no_vendor_column` 하나**) · `paste.ts`(**`rawVendorOf` 추가만** + `PasteBlock.rawVendor`) · `types.ts`(`OverhaulDeviceFind` 에 `'foreign'`, 편집·보기 칸) |
| **C4** | 개발실(developer) | **저장 길 + 불변식 F** — `prepareBlock`(업체명·owner·foreignKey, foreign 이면 **IT재고 안 봄**·judge 안 부름) · `newRecordOf`(새 칸 셋 · foreign 이면 `mirror_state:'off'`·`serial_check:''`) · `store.ts`(**`oursOnly` helper + §8-2 다섯 곳**, 빠진 칸 되돌이 일반화, `duplicateIndexOf` 에 `'foreign_day'`, **새 읽기** `readOverhaulActiveByForeignKeys`, `EXPORT_COLS` **그대로**) | `lib/overhaulSpec/prepare.ts` · `lib/overhaulSpec/store.ts` |
| **C5** | 개발실(developer) | **창구** — `rawVendorOf`·`decideOwner`·`COLLECT_NOISE_ASSET_RE`·`no_vendor_column`·응답 줄(번호 없으면 업체명). **`not_in_stock` 안 넣음(Q2)** · 남의 기기 같은 날 확인은 `foreign_key` 로 | `lib/overhaulSpec/collectRun.ts` · `lib/overhaulSpec/collect.ts` |
| **C6** | 개발실(developer) | **화면 액션** — 저장이 `owner`·`vendorName` 을 받고 **다시 판정** · foreign 은 `stockWanted` 에 안 담음 · 거울 안내 글(`foreignIds`) | `app/overhaul/actions.ts` |
| **C7** | 디자인실(ui-designer) | 칩·업체명 칸·`🏢 OO상사 · A0001` 배지·`시트 안 씀`·🔁 숨김 · `find='foreign'` 회색 한 줄 · **`받은 것 전부` 에서 `done` 줄에도 [담기]**(§9-5) · 이유 글 한 줄 | `components/overhaul/OverhaulRowsTable.tsx` · `OverhaulRecentList.tsx` · `OverhaulInboxBox.tsx` · `app/globals.css`(`.oh-*`) |
| **C8** | 검사실(**integration-rules**) | **구현 전후 둘 다** — F1~F11. 실패면 푸시 금지 | — |
| **C9** | 품질실(qa-checker) | `tsc`·`build`·`git diff`·기계 검사·화면 폭(1920·1280·390)·시험 목록 | — |
| **C10** | 검사실(deploy-check) → 팀장 | 커밋 전후 / `CLAUDE.md` 오버홀 절(불변식 F 한 줄 포함) · `lib/releases.ts` · `lib/manual/docs/overhaul.ts` · 사용자에게 고친 `.bat` | |

**순서** — C1 → C2 → (사용자 SQL 51) → C3 → C4·C5·C6 → C7 → C8 → C9 → C10. *(C3 전에 C4~C6 시작 금지 — 판정 사본이 생김.)*

### 검사실 조건(C8)

| # | 조건 |
|---|---|
| F1 | `sheetMirror.ts` · `mirrorPlan.ts` · `apply.ts` · `sheetSource.ts` **diff 0** |
| F2 | 창구 네 파일이 `sheetMirror`·`apply`·`runOverhaulMirror`·`enqueueOutbox` 를 **import 하지 않음** |
| F3 | `newRecordOf` 가 foreign 이면 **반드시** `mirror_state:'off'` — 분기 **한 곳** |
| F4 | foreign 이 `stockWanted`·`OverhaulStockTask` 에 **들어가는 길이 없음**(코드로 확인) |
| F5 | `paste.ts` 의 `rawAssetIdOf`·`splitOverhaulPaste`·`overhaulRawCanonical`·`overhaulFingerprintInput`·`NOISE_LINE_RE` **diff 0** |
| F6 | `store.ts EXPORT_COLS` **그대로** · `lib/stockExport/*` diff 0 |
| F7 | 배포 **전후**로 '오버홀사양' 시트 줄 수·맨 아래 줄 그대로(남의 기기 1건을 올린 뒤에도) · 그 기기 IT재고 줄 변화 0 |
| F8 | 로그·창구 응답·`mirror_note` 에 **원문·컴퓨터 이름·자산번호** 없음(업체명은 검은 창 응답 한 줄에만, **로그엔 금지**) |
| F9 | 블록 E 전(칸 없는 DB)에서도 **상황 1·2 저장이 되고**, 남의 기기만 손볼 것 |
| F10 | **둘 다 Enter 로 올린 글이 ①단계와 글자까지 같음**(`raw_hash` 비교) |
| **F11** | **불변식 F 기계 검사** — `store.ts` 에서 `asset_key` 로 좁히는 select(지금 **두 곳**)와 §8-2 의 다섯 함수가 **전부 `oursOnly` 를 거침**. `'ours'` 글자가 `owner.ts` 밖에 없음 |

### 시험 목록(C9)

1. **상황 1** — Enter·Enter → 글이 예전과 글자까지 같음(F10) + 기록 + `pending`.
2. **상황 2** — 번호를 쳐 넣음 → `[자산번호]` 한 줄만 바뀌고 `[컴퓨터 이름]` 이 붙음 → 기록 + 판에 `임대중 · 참고`.
3. **상황 3-a** — 업체명 + **번호 없음** → 기록(`off`), 최근 기록 `🏢 OO상사`, 시트·IT재고 변화 0.
4. **상황 3-b ★** — **우리 IT재고에 있는 번호와 똑같은 번호** + 업체명 → ① 기록은 남고 번호도 **보임** ② 판·사양 다름·위치 적기에 **안 뜸** ③ 🔁 를 눌러도 시트에 **안 붙음** ④ **영업웹 `it-device/1` 로 그 번호를 불러도 남의 사양이 안 나옴**(우리 기록이 있으면 우리 것만) ⑤ 자산 상세 MAC 이 안 바뀜 ⑥ 같은 날 우리 기록도 **따로** 저장됨(색인 안 부딪힘).
5. 같은 남의 기기를 같은 날 두 번(글자 다름) → `foreign_key` 가 있으면 두 번째는 손볼 것 `same_day`.
6. `[자산번호]` 값이 `ECHO is off.` 인 글 → 손볼 것 `no_asset_id`.
7. 묻기를 못 할 때(`IsInputRedirected` True) → 안 묻고 그대로 올라감.
8. 되돌리기(§9-5) 두 가지.
9. 블록 E 전 DB 에서 1·2 가 되고 3 만 `no_vendor_column`.
10. `.bat` UTF-8·CRLF / CP949(깨짐 → `broken_text`) 각 1건.
11. 화면 폭 1920·1280·390 — 칩·업체명 칸 넘침·잘림 0.

---

## §12 위험 · 남은 것

### 12-1 알고 가는 것

| 위험 | 어떻게 |
|---|---|
| **"남의 기기"를 막는 것이 이제 `device_owner` 칸 하나** | 빈 열쇠라는 구조적 방벽이 없어짐(Q4). 그래서 **불변식 F 와 §8-2 목록이 설계의 중심**이고, **F11 기계 검사**로 지킴. **새 읽기를 만들 때 `asset_key` 로 좁히면 반드시 `oursOnly`** — CLAUDE.md 에도 한 줄 |
| **오타·엉뚱한 번호가 그대로 기록됨**(Q2 — 물었고 거절함) | IT재고에 없는 번호라 재고 반영은 안 되지만, **🔁 를 누르면 오버홀사양 시트에 줄이 생김**([취소]해도 시트 줄은 사람이 지움). 줄이려면 올리기 전 확인 줄을 눈으로 |
| 업체명을 **안 적어서** 남의 기기가 우리 번호에 붙음 | §9-5(시트 줄은 사람이 지움) |
| 업체명을 **잘못 적어서** 우리 기기가 남의 기기가 됨 | 바깥에 아무것도 안 나감 → §9-5 로 깨끗하게 |
| 업체명을 **사람이 자유롭게** 침 | 같은 업체를 다르게 적으면 `foreign_key` 가 느슨해짐 — **덜 막는 쪽**이라 안전 |
| 남의 기기는 **구분(gubun)·시리얼 판정이 비어 있음** | IT재고를 아예 안 보므로(§8-3). 사양 6조각은 그대로 나옴 |
| 받은 원문함에 **업체명 힌트 없음** | 손볼 것이 된 남의 기기는 "(번호 없음)"으로만 → [담기]로 원문 확인. 필요하면 ②에서 `vendor_hint`(47 뒤 블록) |
| 묻는 두 줄로 **손이 한 번 늘어남** | 사용자가 고른 방식(Q1) |
| 열쇠가 `.bat` 안에 글자로 · `goto :EOF` 누락 | 앞 설계 §6-6 그대로 · 완성본을 팀장이 드림 |

### 12-2 사용자에게 더 물을 것 — **없음**

설계가 혼자 정한 것 둘만 알려 드립니다(싫으시면 바꿉니다):
- `ECHO is off.` 처럼 **번호가 아닌 글자**는 "번호 없음"으로 봅니다(Q2 와는 다른 이야기).
- **우리 기기에는 업체명을 못 적게** 했습니다(`업체명이 있다 = 남의 기기`가 되도록 — 화면에서 `우리 기기` 를 고르면 업체명이 비워집니다).

---

## §13 하지 않을 것 (이번 밖)

- **남의 기기 기록을 구글시트·IT재고·영업웹 창구·판에 보내기** — 어떤 스위치도 만들지 않음.
- **남의 기기 자산번호를 버리기**(Q4 — 반드시 저장).
- `rawAssetIdOf`·`splitOverhaulPaste`·`overhaulRawCanonical`·`NOISE_LINE_RE`·지문 규칙 **고치기**.
- **`[자산번호]` 블록을 글 맨 앞에 새로 끼우기**(조각이 쪼개짐 — §5-3).
- 받은 원문함에 칸 더하기(47번과 안 엮이게).
- 저장된 기록의 `device_owner` 를 **바로 고치는 단추**(§9-5 — [취소] → 다시 저장 한 길).
- **"IT재고에 없는 번호" 막기**(Q2 거절).
- `judge.ts` 임대중 규칙 바꾸기 · `apply.ts`·`sheetMirror.ts`·`mirrorPlan.ts` 손대기.
- 업체명으로 **거래처 맞추기**(works·임대리스트·계약관리 조회) — 이번엔 글자 메모만.
- 남의 기기에 **품목 고르기 칸** · 남의 기기 모아 보기 화면 · 업체별 통계.
- 옛 판·호스트네임 판 스크립트 고치기 · 오버홀 PC 에 파일 만들기.
- 컴퓨터 이름을 **앱 DB 칸으로** 저장하기(원문에만 남김).
