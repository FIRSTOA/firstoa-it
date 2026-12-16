# 오버홀 사양 — CMD 스크립트가 로그인 없이 바로 올리는 창구(①단계)

**한 줄 목표** — 오버홀한 PC 에서 지금 쓰는 수집 스크립트에 줄 두세 개를 더하면, 사양 원문이 **우리 웹앱에 바로 기록**되고(날짜·부품·사양 6조각·시리얼·MAC),
**구글시트·IT재고에는 한 글자도 안 쓴다** — 시트 등록·IT재고 사양·선반 위치는 **나중에 사람이 `/overhaul` 화면에서**.
오버홀 PC(= 고객에게 나갈 기기)에는 **파일을 하나도 안 남긴다.**

**쓰는 사람**
- 오버홀 PC(윈도우, 로그인 없음) — 수집 스크립트 돌리면 끝. 화면에 사양이 그대로 보이고 맨 아래 `OK …` 한 줄.
- IT 팀원 **PC**(작업대 — 나중에 시트 등록·사양 반영) · **핸드폰**(창고에서 선반 위치 적기 — 지금 목록 그대로).

> 작은 일 아님 — 새 창구 + 새 표 + 화면 상자 + 코드 옮기기 1건 + 사용자 스크립트 구조 바꾸기.

---

## 0. 이 문서가 본문보다 우선하는 결정 (팀장·사용자, 2026-12-15)

| # | 결정 | 내용 |
|---|---|---|
| 1 | **라우트 자리** | `POST /api/export/overhaul/collect` — `lib/auth/rules.ts isPublicRequest` 가 `/api/export` 아래를 모든 방법에 열어 둠(확인함: `gateDecision` 은 `Next-Action` 머리가 없고 `under(path,'/api/export')` 면 `public` 통과). **`middleware.ts`·`lib/auth/rules.ts` 는 한 글자도 안 고침** |
| 2 | **키** | 새 Vercel 환경값 `IT_OVERHAUL_COLLECT_KEY`(32자 이상), 헤더 `x-export-key`. 검사는 **기존 `lib/stockExport/keyCheck.ts`**(`keyMatchesEnv`·`exportKeyConfigured`·`sameKeyValue`) 그대로 — 새 키 검사 코드 금지. 다른 창구 키와 같은 값이면 503. 환경값 지우고 재배포 = 끄기(503) |
| 3 | **웹앱에만 넣음**(사용자) | *"오버홀 시트랑 연결안하고 웹앱에만 넣고 나중에 다시 날짜와 상세 내용등을 볼수있게 해주고 데이터 처리는 나중에 웹앱에서 등록하는거랑 위치랑 수행하게 해줘"*<br>→ 올릴 때 **앱 DB 기록(`it_overhaul_specs`)까지 만든다.** 올리는 길에서 **구글시트·IT재고 쓰기 0**(`sheetMirror.ts`·`apply.ts` 를 **부르지 않음**) |
| 4 | **오버홀 PC 에 흔적 금지**(사용자) | *"파일로 담으면 새로 출고할기기에 흔적이 남잖아"* → **임시 파일을 만들지 않는다**(만들었다 지우는 것도 안 됨). 수집 결과는 **파이프로만** 흘려 보낸다 |
| 5 | **새 표 1개** | 받은 원문함(`it_overhaul_inbox`) — SQL 순서표 **47번**(46번은 내부 출고 예약). 칸은 여기까지, 실제 SQL 은 데이터실(db-schema) |
| 6 | **스위치 하나** | `lib/overhaulSpec/config.ts` `OVERHAUL_COLLECT_ENABLED` — 끄면 키를 읽기 전에 503 |
| 7 | **로그** | `[overhaul-collect]` + 상태·code·조각 수·바이트 수·ms 만. **원문·자산번호·키 금지** |
| 8 | **본문·응답** | 본문 = 원문 글자 그대로(text/plain, JSON 금지). **응답도 사람이 읽을 한국어 한 줄(text/plain)** — 읽는 쪽이 사람 눈이라서. 기계용 신호는 HTTP 상태 코드 + 응답 머리(§2-5) |

이 표와 다른 글이 본문에 있으면 **이 표가 맞음.**

---

## 1. 조사 — 코드를 읽고 확인한 것

### 1-1 지금 글이 들어와 저장되기까지
| 단계 | 파일 : 함수 | 하는 일 |
|---|---|---|
| 붙여넣기 칸 | `components/overhaul/OverhaulPasteBox.tsx` | `text`·`date`·`worker` 만 위로. 쓰기 0 |
| 화면 | `components/overhaul/OverhaulPage.tsx` | `runPreview()` → `doSave()`. 핸드폰은 붙여넣기 패널 접힘(`pasteOpen`) |
| 미리보기 | `app/overhaul/actions.ts previewOverhaulPaste` | `splitOverhaulPaste` → 조각마다 `prepareBlock` → 판정. 쓰기 0, 응답에 원문 없음 |
| 저장 | `app/overhaul/actions.ts saveOverhaulPaste` | 원문을 **다시 나눠** 읽고 → `createOverhaulRecords`(앱 DB) → **`runOverhaulMirror({ids})`(시트)** → `applyOverhaulStock`(IT재고) |
| 조각 나누기 | `lib/overhaulSpec/paste.ts splitOverhaulPaste` | 머리말 `[자산번호]`·`[호스트네임…]`·`--- PC 정보 보고서 ---`. 한도 400KB·40조각·조각 20,000자. 머리말 앞 글 = `headless`(저장 안 함), 잡음 줄(빈 줄·`ECHO is off.`·따옴표)은 조각을 안 만듦 |
| 조각 준비 | `app/overhaul/actions.ts prepareBlock`(**비공개**) | `parseOverhaulRaw` → `summarizeOverhaul`(category 필요 — IT재고에서 찾은 기기) → 부품·사양 6조각·시리얼·MAC·문제(`headless`/`too_long`/`no_asset_id`/`unreadable`) |
| 기록 만들기 | `app/overhaul/actions.ts newRecordOf`(**비공개**) → `store.createOverhaulRecords` | 기록 + 원문(`rawStore`) 같이, insert 만(23505 = 이미 있음) |
| 원문 정리·지문 | `config.overhaulRawCanonical` + `rawStore.overhaulRawHash` | BOM 뗌·CRLF→LF·줄 끝 공백 뗌·trim → sha256. **바꾸지 말 것** |

### 1-2 ★ 거울이 저절로 도는가 (팀장 질문 1의 답)
**`runOverhaulMirror` 를 부르는 곳은 저장소 전체에서 딱 두 곳**(확인함):
- `app/overhaul/actions.ts:590` — `saveOverhaulPaste` 안에서 **자기가 방금 저장한 ids 만**(`{ ids: savedIds }`)
- `app/overhaul/actions.ts:896` — `retryOverhaulMirror`(화면 `🔁 시트에 다시 적기`, **사람이 누를 때만**)

`loadOverhaulBoard`·`importOverhaulSheet`·`placeOverhaulDevices` 는 거울을 안 부르고, `after()` 로 도는 거울도 없다.

→ **결론: 창구가 만든 기록은 `mirror_state = 'pending'`(거울 스위치가 켜져 있을 때)으로 두면 된다.**
- 창구는 `runOverhaulMirror` 를 **안 부르므로** 올리는 순간 시트에 **아무것도 안 씀**(= "시트랑 연결 안 하고").
- 나중에 사람이 `🔁 시트에 다시 적기`(전부) 또는 **최근 기록 줄마다 `🔁`**(`OverhaulRecentList onRetry={(id)=>retryMirror([id])}`) 를 누르면 그때 붙음(= "나중에 웹앱에서 등록").
- **새 상태값이 필요 없음** → `OVERHAUL_MIRROR_STATES`·DB check·`cur.mirror_state === 'off' ? 'off' : 'pending'` 줄·`readOverhaulMirrorTodo` 상태 목록 **전부 그대로**. `sheetMirror.ts` **변경 0**, `saveOverhaulPaste` **변경 0**.
- `'off'` 는 안 됨 — CLAUDE.md 대로 `'off'` 는 **영영 시트에 안 붙고** `🔁` 도 안 봄.
- 덤: 거울 할 일 질의는 `.is('voided_at', null)` → **[취소]한 기록은 시트에 영영 안 감.**
- 거울 스위치가 꺼져 있으면(환경값 없음 포함) 화면 저장과 **같은 규칙**으로 `'off'`.

### 1-3 ★ 올린 기록이 "위치 적기·사양 반영" 목록에 저절로 뜨는가 (팀장 질문 2의 답)
`loadOverhaulBoard` 는 **IT재고 재고 쪽 PC + 최근 기록 기기**를 모아 `readOverhaulLatestByKeys`(기기별 가장 최근 기록) → `judgeDevice` → `lists.place / specDiff / check` 로 나눈다.
기록이 **어디서 왔는지는 안 본다** → 창구가 만든 기록도 그대로 `위치 적기`·`사양 다름` 탭에 뜬다.
반영도 기존 길 그대로: `OverhaulPlaceList`(선반 칸 + ☑ 사양도 바꾸기) → `placeOverhaulDevices({devices:[{assetId, location, spec}]})` → `applyOverhaulStock` → IT재고 B(사양)·J(위치).
→ **새 상자 필요 없음.** 창구 기록은 `placed_location` 이 비어 있어 `위치 적기` 탭에 자연스럽게 남는다(판정이 '오버홀 끝'일 때).

### 1-4 ★ 기록을 만들 때 꼭 필요한 바깥 읽기
`prepareBlock` 은 `category`(노트북·데스크탑)를 알아야 사양 6조각을 **화면과 똑같이** 만든다 → **IT재고 `listAllAssets` batchGet 1회(읽기만)** 가 필요하다.
반면 `newRecordOf` 가 쓰는 판정은 `serial_check` 하나뿐이고, `judgeDevice` 의 `serial` 은 `checkSerial(원문 시리얼, IT재고 시리얼)` 이라 **반출 기록·자산 이력과 무관**(코드 확인) →
창구는 `judgeDevice` 를 **빈 `withdrawals`·`movements`** 로 불러 `serial.state` 만 쓴다(= 그 두 Supabase 읽기 **안 함**).
`verdict`·`base`(오버홀 끝 판정)는 **기록에 저장되는 값이 아니고** 화면이 열 때 다시 계산하므로 창구가 계산할 필요가 없다.

### 1-5 ★ 코드를 나눠 써야 하는 곳(이번 작업의 유일한 구조 변경)
`prepareBlock`·`newRecordOf` 는 `app/overhaul/actions.ts`(`'use server'`) **안의 비공개 함수**다.
`'use server'` 파일은 **async 함수만 export** 할 수 있어 라우트가 못 가져다 쓰고, 억지로 export 하면 **새 서버 액션 창구**가 생겨 더 나쁘다.
→ `Prepared` 타입 · `prepareBlock` · `newRecordOf` · helper `str` 을 **`lib/overhaulSpec/prepare.ts`(server-only)로 옮기고** `actions.ts` 가 import 한다.
**글자 그대로 옮기기만**(로직 변경 0) — 그래야 창구와 화면이 **같은 결과**를 낸다(사본을 만들면 언젠가 갈라진다).
*이것 말고 `actions.ts`·`store.ts`·`paste.ts`·`parse.ts`·`sheetMirror.ts`·`apply.ts` 의 저장 길은 손대지 않는다.*

### 1-6 사용자의 지금 수집 스크립트(실물을 보고)
- 맨 위에 `@echo off` / `cls` / `setlocal` / **`chcp 65001 > nul`** → **콘솔이 이미 UTF-8 모드.**
- 머리말이 `echo [자산번호]` + 그 아래 `hostname` → `paste.ts` 의 **'new' 판**(`HEAD_NEW_RE`)으로 읽힌다. 그 밖 `[제조사 및 모델]`·`[운영체제]`·`[OS 빌드 버전]`·`[CPU]`·`[메모리(RAM)]`·`[그래픽카드]`·`[저장장치(SSD/HDD)]`·`[배터리 상태]`·`[시리얼 번호 (S/N)]`·`[MAC 주소]` — 값은 `powershell -NoProfile -Command "Get-CimInstance … | Format-List"` 출력.
- **출력이 화면으로만 간다**(사람이 긁어 복사). 맨 끝에 `powercfg /batteryreport`, 중간에 **지금 쓰던 시트 여는 줄**, 마지막에 `set /p dummy=…`.
- `Get-CimInstance` 가 10번쯤 도니 **수집은 한 번만** 돌려야 한다(두 번 돌리면 10~20초 더 걸림).

### 1-7 ★ 이 PC(윈도우 11)에서 **실제로 돌려 본** 결과
> 시험 파일은 저장소 밖(스크래치패드)에서만 만들었고, 받는 쪽은 로컬 시험 서버(127.0.0.1)였다. 바깥으로 아무것도 보내지 않았고, 시험 서버는 끝나고 껐다.

| 확인한 것 | 결과 |
|---|---|
| `"%~f0" COLLECT \| …` (자기 자신을 다시 부르는 파이프) | **됨** — 파이프 왼쪽이 새 cmd 라도 `%~f0` 은 **부르는 쪽에서 미리 펼쳐져** 파일 경로가 넘어가고, 새 인스턴스가 맨 위부터 돌며 `if /i "%~1"=="COLLECT" goto :COLLECT` 로 갈라짐 |
| `call :LABEL \| …` 꼴 | **쓰지 말 것** — 파이프 왼쪽은 새 cmd 라 레이블을 못 찾을 수 있음(그래서 위 꼴을 씀) |
| `.bat` 줄 끝 | **CRLF 여야 함** — LF 만 있으면 cmd 가 모든 줄을 깨뜨림(실측: `chcp 65001 > nul` 이 `'ul'` 로 읽힘). 메모장으로 저장하면 저절로 CRLF |
| `.bat` 저장 인코딩 | **UTF-8(BOM 없음)이어야 함** — CP949 로 저장하면 `echo [자산번호]` 가 **화면에서도** `[?????]` 로 보임(실측). 즉 **첫 1대 시험에서 바로 드러남** |
| 파이프로 간 바이트 | **UTF-8 그대로** — `[자산번호]` = `EC9E90 EC82B0 EBB288 ED98B8` (실측), PowerShell 값 줄도 UTF-8 |
| PowerShell 이 파이프를 받기 | `[Console]::In.ReadToEnd()` **됨**, `[Console]::InputEncoding` = **utf-8**(`chcp 65001` 덕분) |
| PowerShell → 네이티브 명령 파이프(`$t \| curl.exe …`) | **쓰지 말 것** — 실측에서 **첫 줄(`[자산번호]`)이 사라짐**. 우리가 가장 잃으면 안 되는 줄이라 이 길은 버림 |
| PowerShell 이 직접 HTTP | **됨**(A안). 단 **`catch` 에서 `$_.Exception.Response` 는 null** — `-Command` 로 부르면 예외가 한 겹 싸여서 `InnerException` 을 따라가야 서버가 준 글이 나옴(실측: 그 전엔 401 글이 안 보였음) |
| `curl.exe … --data-binary @-` (표준입력) | **됨**(B안) — 받은 바이트가 UTF-8 그대로 |
| `curl.exe` 판 | 윈도우 11 기본 **8.22**, Git 딸림 8.19. 윈도우 10 초기 판에는 7.55~7.74 가 들어 있어 **`--fail-with-body`(7.76+)는 쓰지 않음** |
| 파이프 뒤 `%ERRORLEVEL%` | **오른쪽 명령의 코드**(curl·powershell) |
| `cls` | **갈라지는 줄(`if … goto :COLLECT`) 뒤에** 둘 것 — 수집 쪽에서 돌면 파이프에 `0x0C` 한 글자가 섞임 |
| `chcp 65001` | 반드시 **`> nul`** (안 그러면 `Active code page: 65001` 이 원문 맨 앞에 섞임) |
| 메인 끝 `goto :EOF` | **빠뜨리면 `:COLLECT` 가 한 번 더 돈다**(가장 흔한 실수 — 수집이 두 번) |

---

## 2. 창구 설계 (`POST /api/export/overhaul/collect`)

### 2-1 요청
- **헤더** `x-export-key: <IT_OVERHAUL_COLLECT_KEY>`(필수) — 그 밖 헤더는 **안 봄**(`Content-Type` 도 안 봄).
- **본문** = 수집 결과 **글자 그대로**(파이프에서 바로). JSON 아님. 주소 `?뒤`·추가 헤더로 받는 값 **없음**(①에서는 작업자 이름도 안 받음 — §7-2 Q3).
- **여러 대 한 번에** 가능(조각 40개까지). 보통은 PC 한 대. 여러 대여도 **IT재고 읽기는 그 요청에서 1번**.
- POST 만(그 밖 405).

### 2-2 ★ 한글 인코딩
**무엇이 위험한가** — `echo [자산번호]` 는 **`.bat` 파일에 저장된 바이트를 그대로** 내보내고, `powershell …` 값은 **콘솔 출력 인코딩**(`chcp 65001` → UTF-8)을 따른다.
→ **`.bat` 를 CP949 로 저장해 두면 한 덩어리 안에 CP949 머리말 + UTF-8 값이 섞인다.** 이건 서버의 "UTF-8 → 안 되면 euc-kr" 되살리기로도 **못 고친다.**
지금까지 안 드러난 이유는 사람이 **클립보드를 거쳐** 붙여넣었기 때문이다(윈도우가 글자로 다뤄 줌).

**(1) 사람이 할 일** — `.bat` 를 **UTF-8(BOM 없음)·CRLF** 로 저장. 메모장: `다른 이름으로 저장 → 인코딩 UTF-8`.
  A안(§6-2)을 쓰면 **화면에 보이는 글 = 서버로 가는 글** 이라, 머리말이 `[?????]` 로 보이면 **그 자리에서** 알 수 있다(실측).

**(2) 서버가 할 일** — 바이트를 받아 알아서 고른다(`.bat` 는 아무것도 변환하지 않음):
1. 앞에 **BOM(`EF BB BF`)** 이 있으면 떼고(그리고 `overhaulRawCanonical` 이 글자 BOM 도 한 번 더 뗌).
2. `new TextDecoder('utf-8', { fatal: true })` 로 풀어 본다.
3. `new TextDecoder('euc-kr')` 로도 풀어 본다(만들기 실패 = 런타임에 euc-kr 이 없으면 그 후보는 버림 — `try/catch`).
4. **고르는 기준 = 머리말이 보이는 쪽**(`paste.rawFormatOf(글) !== 'other'`). 둘 다 보이면 **UTF-8 우선**, 둘 다 안 보이면 **400 `no_header`**("글자가 깨진 것 같아요 — 수집 스크립트(.bat)를 UTF-8 로 저장한 뒤 다시 해 주세요"), UTF-8 도 실패하고 euc-kr 도 없으면 **400 `bad_encoding`**.
5. **깨짐 의심 검사** — 고른 글에 `�`(U+FFFD)가 3개 이상이거나(섞인 파일을 UTF-8 로 읽으면 이렇게 됨), euc-kr 쪽을 골랐는데 서유럽 글자(U+00C0~U+00FF: `ì`·`ë`·`í`)가 20자 넘으면
   → **원문함에는 담고 기록은 만들지 않음**(손볼 것 `broken_text`) + 응답 `OK(주의) … 글자가 깨진 것 같아요`. *조용히 깨진 값이 기록되면 안 되고, 원문도 잃으면 안 되므로 "받되 사람에게 넘김".*
6. 고른 쪽은 `charset: 'utf-8' | 'euc-kr'` 로만 기록·로그(글자는 안 남김).

**왜 이 방법인가** — 판정 기준이 확실하다(우리가 원하는 건 "`paste.ts` 가 머리말을 알아보는 글"이고 그게 오라클이다).
CP949 한글 문서는 엄격한 UTF-8 로 거의 반드시 실패한다. **CMD 가 `charset=euc-kr` 를 실어 주고 서버가 믿는 방법은 버렸다** — 사람이 헤더를 빠뜨리면 **조용히** 깨진 글이 저장되고, `.bat` 에 고칠 자리가 하나 더 는다.

### 2-3 처리 순서(한 길 — 원문부터 담고, 그다음 기록)
1. `OVERHAUL_COLLECT_ENABLED` 꺼짐 → 503 `off`(키를 읽지 않음)
2. 키 설정 — `exportKeyConfigured` 아님 / 다른 창구 키(`IT_STOCK_EXPORT_KEY`·`IT_STOCK_RESERVE_KEY`·`SALES_EXPORT_KEY`)와 **같은 값** → 503 `not_configured`
3. Supabase 설정 없음 → 503 `not_configured`
4. `keyMatchesEnv(헤더, 'IT_OVERHAUL_COLLECT_KEY')` 아님 → 401 `unauthorized`
5. 본문 바이트 읽기(400KB 넘으면 거기서 끊고 400 `too_big`) → §2-2 로 글자 만들기 → 빈 글 400 `empty`
6. `splitOverhaulPaste` → `too_big`·`too_many`·`empty` 는 그대로 400. `headless` 조각은 **버림**(스크립트 앞머리 글이 여기 들어온다). 남은 조각 0 → 400 `no_header`
7. **폭주 막기** — 받은 원문함 `state='new'`(손볼 것)가 `OVERHAUL_COLLECT_INBOX_MAX`(200) 이상 → 429 `inbox_full` / 최근 10분에 받은 줄이 `OVERHAUL_COLLECT_RATE_PER_10MIN`(60) 이상 → 429 `rate_limited`(둘 다 `Retry-After: 600`)
8. **① 받은 원문함에 먼저 담음**(지문으로 이미 있는 줄은 빼고 insert) — 뒤 단계가 실패해도 **원문을 안 잃는다**(오버홀 PC 에는 파일이 없으니 더 중요)
   - 지문이 이미 있고 그 줄이 `void`(사람이 치움)면 **그대로 두고 안 받음**(2026-12-17 사용자 "받은 사양중 지운건 다시 표시안되게" — 되살리지 않음, 기록도 안 만듦, 응답 줄 `voided`), `done` 이면 그대로 두고 중복으로 셈
   - 받은 원문함 표가 없으면(42P01/PGRST205) **503 `no_table`** — 기록도 안 만듦(반쪽 상태 금지)
9. **② 기록 만들기** — IT재고 `listAllAssets` 1회(읽기만) → 조각마다 `prepareBlock` → `judgeDevice`(빈 반출·이력) → 같은 기기·같은 날 기록 확인(`readOverhaulActiveByKeys`) → `createOverhaulRecords`
   - **오버홀 날짜 = 한국 오늘**(`kstTodayOf`) · **작업자 `worker` = ''**(CMD 는 모름 — §7-2 Q3) · `created_by = 'CMD'` · `source = 'app'`(DB check 가 `app|sheet` 뿐 — **안 바꿈**) · `mirror_state = 거울 켜짐 ? 'pending' : 'off'` · 소요시간 없음
10. **③ 받은 원문함 줄 갱신** — 기록이 됐으면 `state='done'`·`spec_id`·`done_via='collect'`, 아니면 `state='new'` + `problem` 코드(§2-4)
11. 응답

### 2-4 기록을 못 만드는 경우 = 받은 원문함에 **손볼 것**으로 남김 (팀장 질문 3의 답)
| `problem` | 언제 | 사람이 할 일(화면) |
|---|---|---|
| `no_asset_id` | 원문에 `[자산번호]` 값이 없음(= `hostname` 이 빈 줄·자산번호 꼴이 아님) | [담기] → 자산번호 적고 [저장] |
| `unreadable` | 부품을 하나도 못 읽음(`parsed.readable === false`) | [담기] → ✎ 부품 칸 적고 [저장] |
| `broken_text` | 글자가 깨진 것 같음(§2-2 (2)5) | `.bat` 를 UTF-8 로 저장하고 다시 올리기 |
| `too_long` | 조각 20,000자 넘음 | **원문함에 담지 못함**(DB 가 20,000자까지 — 자르면 원문이 아니게 됨) → 응답에 `못 받았어요 - 원문이 너무 길어요` 로만 알림, 그 기기만 빠지고 나머지는 정상 저장. 사람은 원문을 줄여 다시 |
| `same_day` | 같은 기기·같은 날 기록이 **다른 원문**으로 이미 있음 | [담기] → ☑ 나중 것으로 바꾸기(덮어쓰기는 **사람만**) |
| `stock_read_failed` | IT재고 탭을 못 읽어(429 등) 사양을 화면과 같게 만들 수 없음 | [담기] → [미리보기](그때 다시 읽음) → [저장] |
| `db_error` | 앱 DB 넣기 실패 | [담기] → [저장] 다시 |

- **같은 원문이 이미 기록돼 있으면**(`raw_hash` 같은 기록) 새로 안 만들고 `done` + 그 기록에 연결(두 번 올려도 한 번).
- **표는 하나**(`it_overhaul_inbox`) — 성공·실패 모두 한 줄씩(무엇이 올라왔는지 기록). `it_overhaul_specs` 에는 **새 칸을 만들지 않는다**("사람이 아직 안 봤음" 표시는 받은 원문함 `state`·`done_via` 로 충분).

### 2-5 ★ 응답 — 사람이 읽는 한국어(JSON 아님)
영업웹 창구들은 JSON 이지만 **이 창구는 읽는 쪽이 사람 눈**(검은 창)이다.
- `Content-Type: text/plain; charset=utf-8` · `Cache-Control: no-store` · **CORS 헤더 없음**
- 기계용 신호 = **HTTP 상태 코드** + 응답 머리 `x-it-collect: <code>` · `x-it-collect-schema: it-overhaul-collect/1`(칸 **더하기**는 1 그대로, 빼거나 뜻 바꾸면 2)
- 본문 첫 낱말은 **ASCII `OK` / `FAIL`** — 콘솔 코드페이지가 어긋나 한글이 깨져도 성공·실패는 알아볼 수 있게.

```
OK  A0001 기록했어요 (1대)
```
```
OK  2대 받음 - 기록 1 · 손볼 것 1
    A0001  기록했어요
    (번호 없음)  웹앱에서 손봐 주세요 - 자산번호를 못 읽었어요
```
```
FAIL  열쇠가 맞지 않아요 (401)
```
- 기기 줄의 번호는 **원문에서 읽은 자산번호 힌트만**(원문·호스트네임·작업자 없음). **로그에는 안 넣음.**
- 글 전체 4KB 이내(기기 40대여도).

| HTTP | code | 언제 |
|---|---|---|
| 400 | `empty`·`too_big`·`too_many`·`no_header`·`bad_encoding` | 본문 문제 |
| 401 | `unauthorized` | 키 틀림·없음 |
| 405 | `method_not_allowed` | POST 아님 |
| 429 | `inbox_full`·`rate_limited` | 안 치운 글이 많음·너무 자주 |
| 503 | `off`·`not_configured`·`no_table`·`db_unavailable` | 스위치·환경값·SQL 47 전·DB |
| 500 | `internal` | 그 밖 |

`/api/export/*` 는 `requireApiUser` **안 붙이는 자리**(키로만 막음 — CLAUDE.md 예외 그대로).

### 2-6 다시 올려도 안전
지문(`raw_hash`)이 유일하므로 **같은 글을 두 번 올려도 기록은 하나**다. 끊겼을 때 **그냥 다시 돌려도 된다**(이미 만들었으면 "이미 받은 원문이에요"로 답함).

### 2-7 새 상수(`lib/overhaulSpec/config.ts`)
| 상수 | 값 | 왜 |
|---|---|---|
| `OVERHAUL_COLLECT_ENABLED` | `true` | 키 환경값이 없으면 어차피 503 이라 **진짜 문은 키**. 비상 끄기 = 이 줄만 `false` |
| `OVERHAUL_COLLECT_KEY_ENV` | `'IT_OVERHAUL_COLLECT_KEY'` | 이름만 코드에, 값은 Vercel 에만 |
| `OVERHAUL_COLLECT_OTHER_KEY_ENVS` | 읽기·예약·영업 확인서 키 셋 | 같은 값이면 안 켬(reserve 와 같은 규칙) |
| `OVERHAUL_COLLECT_MAX_BYTES` / `_MAX_BLOCKS` | `OVERHAUL_PASTE_MAX_BYTES`(400KB) / `OVERHAUL_PASTE_MAX_BLOCKS`(40) 그대로 | 붙여넣기 칸과 같은 한도 |
| `OVERHAUL_COLLECT_INBOX_MAX` | `200` | 손볼 것이 이만큼 쌓이면 그만 받음 |
| `OVERHAUL_COLLECT_RATE_PER_10MIN` | `60` | 키가 새도 표가 안 터지게 |
| `OVERHAUL_COLLECT_LIST_MAX` | `50` | 화면 목록 |
| `OVERHAUL_COLLECT_CREATED_BY` | `'CMD'` | 기록 `created_by` — 사람 이름 아님 |
| `OVERHAUL_COLLECT_BROKEN_FFFD_MAX` / `_LATIN_MAX` | `3` / `20` | §2-2 깨짐 의심 기준 |
| `OVERHAUL_COLLECT_SCHEMA` | `'it-overhaul-collect/1'` | 응답 머리에 실음 |
| `OVERHAUL_COLLECT_LOG_TAG` | `'[overhaul-collect]'` | |

### 2-8 로그(한 줄, `finally`)
`[overhaul-collect] 200 ok blocks=2 saved=1 pending=1 dup=0 charset=utf-8 bytes=10342 1180ms`
— 자산번호·원문·호스트네임·작업자·키 **없음**.

---

## 3. 데이터 설계 — 받은 원문함 (SQL 순서표 **47번**)

- **파일** = `supabase/overhaul_specs_schema.sql` **맨 끝 블록 D**(기존 파일 이름·앞 블록 안 고침). 같은 파일이라 `it_overhaul_specs` FK 가 한 파일에.
  **아직 ⬜ 인 45번(블록 C — MAC)과 상관없이** 돌아야 함. 순서표 '먼저' = **36**.
- **표** `it_overhaul_inbox` · 상수 `OVERHAUL_INBOX_TABLE`(`lib/supabase/server.ts`, 주석 "창구가 받은 원문 — `lib/overhaulSpec/collectStore.ts` 만 읽고 씀").
- **보안 모델**(우리 기본) — RLS **켜고 정책 없음** + `revoke`(anon·authenticated). 서버 service_role 로만.

### 칸
| 칸 | 꼴 | 왜 |
|---|---|---|
| `id` | uuid pk | |
| `batch_id` / `batch_index` | uuid not null / int not null | 한 번에 올린 묶음(여러 대) 구분 |
| `raw_text` | text not null, 1~20,000자 | 받은 원문(정리한 글자). **오버홀 PC 에 파일이 없으니 여기가 유일한 사본** |
| `raw_hash` | text not null **unique**, `^[0-9a-f]{64}$` | `overhaulRawHash` 그대로 — 두 번 막기 + 기록과 잇기 |
| `text_chars` | int not null | 목록이 `raw_text` 를 **안 읽고** "2,310자" 를 보여 주려고 |
| `raw_format` | text not null, `new`·`hostname`·`old` | `rawFormatOf`(headless·other 는 안 담음) |
| `asset_hint` | text not null default '', ≤60 | `rawAssetIdOf` — 목록에 "A0001" |
| `charset` | text not null, `utf-8`·`euc-kr` | 어느 쪽으로 읽었는지(깨짐 추적) |
| `via` | text not null default 'cmd' | 나중에 다른 길이 생길 때 |
| `received_at` | timestamptz not null default now() | |
| `state` | text not null default 'new', `new`·`done`·`void` | 손볼 것 / 기록됨 / 지움(진짜 삭제 없음) |
| `problem` | text not null default '' | `new` 인 이유 코드(§2-4) — 쉬운 말은 화면이 |
| `spec_id` | uuid null → `it_overhaul_specs(id)` **on delete set null** | **쓴 뒤 표시 — 어느 기록이 됐는지** |
| `done_via` | text not null default '', `collect`·`screen` | 창구가 바로 / 사람이 화면에서 |
| `done_at` / `done_by` | timestamptz null / text default '' ≤40 | |
| `voided_at` / `voided_by` | timestamptz null / text default '' ≤40 | |
| `updated_at` | timestamptz not null default now()(+touch) | 동시 수정은 **DB 가 준 글자 그대로** `.eq` |

**색인** — `unique(raw_hash)` · `(received_at desc) where state='new'` · `(state, received_at desc)`.
**FK 는 `set null`**(restrict 금지 — 기록 쪽이 막히면 안 됨).

### 원문이 새지 않게 하는 선
- **목록 응답에 `raw_text` 없음** — `listOverhaulInbox` select 에 **`raw_text` 를 적지 말 것**.
- **원문이 브라우저로 가는 곳은 `takeOverhaulInbox`([담기]) 하나** — 사람이 누를 때, 고른 줄만(지금 손 붙여넣기와 같은 수준).
- **로그·창구 응답·오류 문구에 원문·호스트네임 금지**(응답 기기 줄 = 자산번호 힌트만).
- 읽고 쓰는 파일은 **`lib/overhaulSpec/collectStore.ts` 한 곳**(`rawStore.ts` 와 같은 머리 주석).

---

## 4. 화면 흐름

### 오버홀 PC(사람 손 1번)
1. 수집 스크립트를 평소처럼 돌림 → 사양이 **화면에 그대로** 보이고(지금과 같음) 맨 아래 `OK  A0001 기록했어요 (1대)` 또는 `FAIL …`.

### IT 팀원 PC(작업대)
2. `/overhaul` 을 염 → **최근 기록**(4단계 상자)에 오늘 올라온 기기가 **날짜·사양 6조각·시리얼·MAC** 과 같이 이미 보임(= "나중에 다시 날짜와 상세 내용 보기"). 시트 상태 띠에 `시트에 아직 못 적은 기록 n` + `🔁 시트에 다시 적기`.
3. **시트 등록(나중에)** — `🔁 시트에 다시 적기`(전부) 또는 최근 기록 줄의 `🔁`(그 기록만). 누를 때만 시트에 붙음.
4. **IT재고 사양·선반 위치(나중에)** — 3단계 `기기 목록`의 `위치 적기`·`사양 다름` 탭에 그 기기가 떠 있음 → 선반 칸 적고 ☑ 사양도 바꾸기 → [저장]. **지금 있는 길 그대로.**
5. **손볼 것** — 1단계 상자 맨 위 `📥 CMD 로 받은 원문 — 손볼 것 n건`(열 때 1번, `🔄`): 줄마다 이유 + [담기] → 붙여넣기 칸에 글이 들어가고 **지금과 똑같이** [미리보기] → [저장]. 저장되면 그 줄이 `기록됨` 으로(서버가 **지문으로 확인한 것만**).
6. 쓸모 없는 글은 [🗑 지우기](보관 — 진짜 삭제 아님). 지운 글이 다시 올라오면 **안 받음**(2026-12-17 바뀜 — 검은 창에 "치운 글이라 안 받았어요" 한 줄, 목록 `받은 것 전부`에 `치움` 으로 남음).
7. 잘못 올라온 기록은 최근 기록의 **[취소]**(이유·이름 필수 — 기존 길). 취소하면 **시트에도 영영 안 감**.

### 핸드폰(창고)
- 붙여넣기 패널 기본 접힘 → 토글에 배지 `＋ 원본 붙여넣기 (손볼 것 2)`.
- 펴면 한 줄 카드(`m-cards`): 제목 = 자산번호(없으면 "번호 없음"), 흐린 줄 = 받은 시각·이유, 오른쪽 [담기].
- 핸드폰에서는 스크립트를 못 돌림 — 받는 일은 PC, 핸드폰은 위치 적기·담기만.

### 안 보일 때
- SQL 47 전 → `SQL 먼저 — 받은 원문함 표(47번)를 아직 안 만들었어요`(42P01/PGRST205 **만**).
- 손볼 것 0건 → 접어 두고 한 줄: `CMD 로 받은 원문 — 손볼 것 없음 · 🔄`.

---

## 5. 작업 분해 (서로 겹치지 않게 — 파일 이름까지)

> **아무도 안 건드림**: `middleware.ts` · `lib/auth/rules.ts` · `lib/overhaulSpec/{paste,parse,summary,judge,sheetMirror,sheetSource,mirrorPlan,apply,rawStore}.ts` · `app/overhaul/actions.ts` 의 **저장·거울·IT재고 길**(C3 옮기기만 예외).

### C1 — 데이터실(db-schema) : 표 + 순서표
- `supabase/overhaul_specs_schema.sql` **맨 끝 블록 D**(`-- 블록 D (2026-12-15) — CMD 창구로 받은 사양 원문함(기록이 된 것·손볼 것) …`): §3 칸·검사·색인 + RLS 켜고 정책 없음 + revoke + `comment on` + `notify pgrst, 'reload schema';`. 블록 C(45번, ⬜)와 **독립**, 여러 번 실행해도 안전.
- `supabase/README.md` 맨 아래 **47번 한 줄**(먼저 = 36) · `supabase/check_applied.sql` `steps`·`want` 에 같은 번호.
- 되돌리기 SQL 은 **머리 주석 예시(실행 금지)** 로만.

### C2 — 검사실(sql-review) : C1 검사 → 통과해야 사용자에게 블록만 건넴

### C3 — 개발실(developer) : 코드 옮기기(기능 변화 0)
- **새 파일** `lib/overhaulSpec/prepare.ts`(server-only) — `app/overhaul/actions.ts` 의 `type Prepared`(196~218)·`prepareBlock`(219~276)·`newRecordOf`(356~394)·`const str`(142)을 **글자 그대로** 옮김. 머리 주석에 "화면 액션과 창구가 **같은 결과**를 내려고 여기 둠 · `newRecordOf` 가 쓰는 판정은 `serial.state` 하나".
- `app/overhaul/actions.ts` — 그 네 덩어리를 지우고 import 한 줄. **그 밖 변경 0**(`git diff` 로 확인 가능해야 함).

### C4 — 개발실(developer) : 창구(서버만)
- `lib/overhaulSpec/config.ts` — §2-7 상수 추가(기존 값·주석 안 고침)
- **새 파일** `lib/overhaulSpec/collect.ts`(순수 — import 는 같은 폴더 `config`·`paste`·`types` 만): 바이트 → 글자(§2-2: BOM·UTF-8·euc-kr·머리말 오라클·깨짐 의심) · 조각 고르기 · 거절 code · **사람이 읽을 응답 글 만들기**(`OK`/`FAIL` + 한국어). 로그 없음, Node 로 바로 시험 가능
- **새 파일** `lib/overhaulSpec/collectStore.ts`(server-only) — `it_overhaul_inbox` 를 읽고 쓰는 **유일한 곳**: `insertInboxRows`(지문 먼저 → 새 것만 insert, 23505 중복, `void` 는 그대로 두고 안 받음 — 2026-12-17) · `countInboxNew` · `countInboxRecent` · `listInbox`(**`raw_text` 안 읽음**) · `readInboxTexts(ids)` · `finishInboxRows` · `markInboxDoneByScreen` · `voidInboxRows`. 표 없음 = 42P01/PGRST205 만
- **새 파일** `lib/overhaulSpec/collectRun.ts`(server-only) — 창구 "일": ①원문함 담기 → ②IT재고 1회 읽기 + `prepareBlock`/`judgeDevice`(빈 반출·이력)/`readOverhaulActiveByKeys`/`createOverhaulRecords` → ③원문함 줄 갱신. **`sheetMirror`·`apply`·`runOverhaulMirror` import 금지**
- **새 파일** `app/api/export/overhaul/collect/route.ts` — §2-3 순서, reserve 라우트의 본문 읽기·405·no-store·로그 모양 그대로, 응답은 §2-5(text/plain + `x-it-collect`). `maxDuration = 60`·`dynamic = 'force-dynamic'`. import 는 `keyCheck`·`collect`·`collectRun`·`config`·`supabase/server` 만. 머리 주석에 "**방향만 반대** — 받는 창구지만 키로 막는 바깥 창구라 `/api/export` 아래" + "`requireApiUser` 안 붙임(예외 자리)"
- `lib/supabase/server.ts` — `OVERHAUL_INBOX_TABLE` 한 줄 + 주석
- `lib/overhaulSpec/types.ts` — "액션 입출력" 절에 `OverhaulInboxRowView`·`OverhaulInboxListResult`·`OverhaulInboxTakeResult`·`OverhaulInboxMarkResult`(원문 칸은 take 에만)

### C5 — 개발실(developer) : 화면 액션 + 끼우기
- **새 파일** `app/overhaul/inboxActions.ts`(`'use server'`) — `listOverhaulInbox()` · `takeOverhaulInbox({ids})`(≤40) · `markOverhaulInboxDone({ids, by})`(**줄마다 지문으로 다시 확인** — 같은 `raw_hash` 기록이 있을 때만 `done`) · `voidOverhaulInbox({ids, by})`. 전부 `await requireUser()` + 같은 사이트 확인, `revalidatePath` 없음
- `lib/overhaulSpec/store.ts` — **읽기 함수 하나만 추가** `readOverhaulIdsByRawHash(hashes)`(칸: `id,raw_hash,asset_id,overhaul_date,voided_at`). *기존 함수·저장 길 안 고침* — `it_overhaul_specs` 는 이 파일만 읽는다는 규칙이 더 세다
- `components/overhaul/OverhaulPage.tsx` — 상자 끼우기(열 때 같이 읽기, [담기] = `setText(이어 붙임)`, 저장 성공 뒤 `markOverhaulInboxDone`, 핸드폰 토글 배지)
- `lib/manual/docs/overhaul.ts` — "CMD 로 올리기" 꼭지(**무엇이 자동이고 무엇이 사람 손인지**: 시트 등록·IT재고 사양·위치는 사람이) + `.bat` 쓰는 법 요약 + `updated` 날짜

### C6 — 디자인실(ui-designer) : 상자 틀
- **새 파일** `components/overhaul/OverhaulInboxBox.tsx`(값은 전부 props): 손볼 것 목록(이유 글)·접힌 `▸ 받은 것 전부`·[담기]/[전부 담기]/[🗑 지우기]·`🔄`·빈 상태·`SQL 먼저` 띠
- `app/globals.css` — `.oh-inbox*`(PC 규칙은 "핸드폰 화면(≤640px)" 블록 **앞**, 핸드폰 덮어쓰기는 그 블록 **끝**). 목록은 `m-cards` + `data-m`
- **`OverhaulPage.tsx` 는 안 건드림**(C5 담당)

### C7 — 품질실(qa-checker)
- `npx tsc --noEmit` · `npm run build` · `git diff` 로 **C3 가 옮기기뿐인지** · `middleware.ts`·`rules.ts`·`sheetMirror.ts`·`apply.ts` diff 0
- **기계 검사**: 창구 길(route·collectRun·collect·collectStore)이 `sheetMirror`·`apply`·`runOverhaulMirror` 를 import 하지 않는지 / `listInbox` select 에 `raw_text` 없는지 / 로그에 자산번호·원문 없는지 / 키 값·시트 ID·내부 주소가 코드·문서·커밋에 없는지
- 화면: 배포 화면 1920·1280·390 폭 넘침·겹침·잘림·핸드폰 카드 빠짐
- **창구 시험**(키 넣은 뒤): 키 없음 401 · 틀린 키 401 · GET 405 · 빈 본문 400 · 머리말 없는 글 400 `no_header` · **UTF-8 파일**·**CP949 파일**·**섞인 파일**(손볼 것 `broken_text`) 각 1개 · 같은 글 두 번 → 중복 · 2대 한 번에 → 2줄·2기록 · 자산번호 없는 원문 → 손볼 것 · **시트·IT재고 변화 0**(올린 직후 시트 줄 수·그 기기 줄 그대로) · 🔁 누르면 그때 붙음 · [취소]한 기록은 🔁 해도 안 붙음
- **오버홀 PC 에서 실제 스크립트 1대**(§6-5): 화면에 사양이 그대로 보이는지 · `OK` 가 보이는지 · 받은 원문함 글자가 안 깨졌는지 · **PC 에 파일이 안 생겼는지**(`%TEMP%` 확인)
- **integration-rules 는 안 끼움** — 올리는 길이 구글시트·네이버·카톡에 **쓰지 않음**(IT재고 시트는 **읽기만** 1회). 시트 쓰기는 사람이 누르는 기존 `🔁`·`위치 적기` 길 그대로라 바뀐 코드가 없음. *받자마자 거울·IT재고로 가게 바꾸면 반드시 끼울 것.*

### C8 — 검사실(deploy-check) : 커밋·푸시 직전과 직후

### C9 — 팀장
- `CLAUDE.md` 오버홀 절: 창구 한 줄(환경값 이름·스위치·"올릴 때 시트·IT재고 쓰기 0"·"창구 기록은 `mirror_state='pending'` → 사람이 🔁"·"오버홀 PC 에 파일 안 남김") + 로그인 붙일 때 같이 막을 곳에 `app/overhaul/inboxActions.ts`(창구는 **예외**)
- `lib/releases.ts` 맨 위 쉬운 말 한 줄
- 사용자에게: `IT_OVERHAUL_COLLECT_KEY`(32자 이상) **한 사람만** Vercel Production·Sensitive 에 + §6 글 전달

**순서** — C1 → C2 → (사용자 SQL 47) → C3 → C4·C6 동시 → C5 → C7 → C8 → C9.

---

## 6. CMD — 지금 쓰는 수집 스크립트 고치기 (**파일 안 만듦**)

**창구** `<배포 주소>/api/export/overhaul/collect` (실제 주소는 저장소에 적지 않음 — 사용자에게 대화로 전달)
**핵심** — 수집 부분을 `:COLLECT` 로 떼고, 스크립트가 **자기 자신을 다시 불러 파이프로 흘려 보낸다.** 디스크에 아무것도 안 쓴다.

### 6-1 뼈대(두 안 공통)
```bat
@echo off
chcp 65001 > nul
if /i "%~1"=="COLLECT" goto :COLLECT
cls
setlocal

set "ITURL=<배포 주소>/api/export/overhaul/collect"
set "ITKEY=여기에_열쇠_붙여넣기"

rem ── 여기에 A안 또는 B안 한 줄(6-2 / 6-3) ──

rem ── 아래는 지금 쓰던 그대로 ──
powercfg /batteryreport
rem (지금 쓰던 시트 여는 줄 - 6-4 참고)
set /p dummy=계속하려면 Enter...

goto :EOF
rem ↑↑ 메인 끝. 이 줄이 없으면 :COLLECT 가 한 번 더 돕니다(수집이 두 번 — 가장 흔한 실수)

:COLLECT
echo [자산번호]
hostname
echo.
echo [제조사 및 모델]
powershell -NoProfile -Command "..."
rem … 지금 쓰던 수집 줄을 여기 그대로 …
goto :EOF
rem ↑↑ :COLLECT 끝
```

**지킬 것**(§1-7 실측)
- `chcp 65001 > nul` 과 갈라지는 줄(`if /i …`)은 **맨 위 두 줄** — `cls`·`setlocal` 보다 **먼저**. `cls` 가 수집 쪽에서 돌면 파이프에 `0x0C` 한 글자가 섞입니다.
- `chcp` 뒤 `> nul` 을 빠뜨리면 `Active code page: 65001` 이 원문 맨 앞에 섞입니다.
- **`:COLLECT` 안에는 수집 줄만** — `cls`·구분선·안내 문구(`echo ====`)·`pause`·`set /p`·`start`·`powercfg` 금지(그 글자까지 원문에 담기고, `pause` 는 멈춘 것처럼 보입니다).
- `.bat` 는 **UTF-8(BOM 없음)·CRLF** 로 저장(메모장 `다른 이름으로 저장 → 인코딩 UTF-8`).

### 6-2 **A안(추천)** — 화면에도 그대로 보이고, 올리기까지 (한 줄)
> 수집 1회 · 파일 0 · **화면에 보이는 글 = 서버로 가는 글**(깨지면 그 자리에서 보임). ERP 가 안 될 때 화면에서 긁어 복사하는 지금 방법도 그대로 쓸 수 있습니다.
> **아래는 한 줄입니다 — 줄바꿈하지 마세요.**

```bat
"%~f0" COLLECT | powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol=[Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12; $t=[Console]::In.ReadToEnd(); [Console]::Out.Write($t); Write-Host ''; $b=[Text.Encoding]::UTF8.GetBytes($t); $q=[Net.WebRequest]::Create($env:ITURL); $q.Method='POST'; $q.ContentType='text/plain; charset=utf-8'; $q.Timeout=60000; $q.Headers.Add('x-export-key', $env:ITKEY); $p=$null; try { $w=$q.GetRequestStream(); $w.Write($b,0,$b.Length); $w.Close(); $p=$q.GetResponse() } catch { $e=$_.Exception; while ($e -and -not $e.Response) { $e=$e.InnerException }; if ($e) { $p=$e.Response } else { Write-Host ('FAIL  서버에 못 닿았어요 - ' + $_.Exception.Message) } }; if ($p) { $r=New-Object IO.StreamReader($p.GetResponseStream(), [Text.Encoding]::UTF8); Write-Host $r.ReadToEnd().Trim() }"
```

이 PC(윈도우 11)에서 **그대로 돌려 봤습니다**(받는 쪽은 로컬 시험 서버):
```
[자산번호]
TEST-0001

[제조사 및 모델]
삼성전자 · NT550XDA
…
OK  TEST-0001 기록했어요 (1대)
```
열쇠를 일부러 틀리게 하면:
```
FAIL  열쇠가 맞지 않아요 (401)
```

- 주소·열쇠는 `set` 으로 넣고 `$env:ITURL`·`$env:ITKEY` 로 받습니다 — **따옴표 지옥을 피하려고**(한 줄 안에 주소를 직접 쓰지 마세요).
- `[Console]::In.ReadToEnd()` 는 `chcp 65001` 덕분에 **UTF-8 로 읽습니다**(실측 `InputEncoding=utf-8`).
- **TLS 한 줄은 꼭 두세요** — 이 PC 는 `SystemDefault` 라 없어도 되지만, 윈도우 10 구형(.NET 4.6 이하)에서는 TLS 1.2 를 안 써서 붙지 못할 수 있습니다. `-bor` 라 다른 설정을 지우지 않습니다.
- `catch` 에서 **`InnerException` 을 따라가는 부분을 지우지 마세요** — `-Command` 로 부르면 예외가 한 겹 싸여서, 그게 없으면 서버가 준 `FAIL …` 글이 안 보입니다(실측).
- PowerShell 이 받은 글을 **다시 다른 명령으로 파이프하지 마세요** — 실측에서 **첫 줄(`[자산번호]`)이 사라졌습니다.**

### 6-3 B안(짧은 대신 화면에서 사양이 사라짐)
```bat
"%~f0" COLLECT | curl.exe -sS --max-time 60 -X POST "%ITURL%" -H "x-export-key: %ITKEY%" -H "Content-Type: text/plain; charset=utf-8" --data-binary @-
echo.
```
- 실측으로 **됨**(받은 바이트 UTF-8 그대로). 화면에는 서버가 준 `OK …` 한 줄만 보입니다.
- 올리기가 실패했을 때 복사할 글이 없으므로, 실패하면 한 번 더 뿌리는 줄을 같이 둡니다(수집이 한 번 더 도니 10~20초 더 걸립니다):
  ```bat
  if errorlevel 1 ( echo *** 못 올렸어요 - 아래 글을 복사해 웹앱에 붙여 넣으세요 & "%~f0" COLLECT & pause )
  ```
  ※ `curl` 은 HTTP 401·400 에도 종료 코드 0 을 줍니다(네트워크가 끊겼을 때만 0 이 아님) → **실패 판정이 반쪽**입니다. 그래서 **A안을 권합니다.**
- `--data-binary` 여야 합니다(`-d` 는 줄바꿈을 지워 조각 나누기가 깨집니다). **`--fail-with-body` 는 쓰지 않습니다** — curl **7.76+** 에만 있어 윈도우 10 초기 판(7.55~7.74)에서는 "unknown option" 으로 아예 안 돕니다(이 PC 는 8.22).

### 6-4 지금 쓰던 "시트 여는 줄"은 빼도 되나?
**빼도 되고, 당분간 둬도 됩니다. 추천은 "2주쯤 써 보고 빼기".**
- 그 줄은 **사람이 결과를 시트에 손으로 붙여넣던 때의 흔적**입니다. 이제 글은 웹앱에 들어가고, **시트 등록은 `/overhaul` 의 `🔁`** 가 합니다 → 역할이 없어집니다.
- 당장 빼지 않아도 해롭지 않습니다(브라우저 탭이 하나 열릴 뿐). 창구가 막히는 날(열쇠·배포 문제) 손으로 붙여넣는 길이 남아 있는 게 오히려 안전합니다.
- **다만 창구로 올린 뒤 같은 글을 시트에도 손으로 붙여넣지는 마세요** — 시트 들여오기가 켜져 있어서, 같은 기기·같은 날 줄이 **'확인 필요'** 로 잡힐 수 있습니다(글자가 똑같으면 앱이 알아서 이어 붙입니다).
- 그 줄에 든 **시트 주소(ID)는 저장소·설계 문서·설명서에 옮겨 적지 않습니다**(공개 저장소 규칙).

### 6-5 첫날 확인 순서(오버홀 PC 1대)
1. 스크립트 한 번 → 화면에 사양이 **지금처럼** 보이고 맨 아래 `OK` 가 뜨는지.
2. 화면의 머리말이 `[자산번호]` 로 똑바로 보이는지(`[?????]` 면 `.bat` 를 **UTF-8 로 저장**하고 다시 — §2-2).
3. `/overhaul` 최근 기록에 그 기기가 **날짜·사양·시리얼**과 같이 떴는지.
4. 그 PC `%TEMP%` 에 **새 파일이 안 생겼는지**(파이프만 썼으니 없어야 합니다).
5. 시트·IT재고가 **안 바뀐 것** 확인 → `🔁 시트에 다시 적기` 를 눌러 그때 붙는 것 확인.

### 6-6 열쇠 위험(사용자에게 꼭 설명할 것)
- **열쇠가 스크립트 안에 글자로 들어갑니다** — 그 PC 를 쓰는 사람은 열쇠를 볼 수 있어요.
  그래도 괜찮다고 보는 이유: 이 열쇠로 할 수 있는 일은 **"사양 원문을 올리는 것" 하나뿐**입니다. 읽기(재고·확인서·고객 자료)도, 구글시트·IT재고 쓰기도, 카톡도 **못 합니다.** 최악의 경우 = 쓸데없는 기록이 생김 → 사람이 [취소]·[지우기] 하면 끝.
- 대비: ① 다른 창구와 **다른 열쇠** ② 한 번 400KB·40대, 손볼 것 200줄·10분 60줄 넘으면 그만 받음 ③ 수상하면 Vercel 에서 **값만 바꾸고 재배포**(옛 스크립트는 그때부터 401) ④ 아예 끄기 = 환경값 지우고 재배포.
- 열쇠를 **`set "ITKEY=…"` 한 줄에만** 두세요. 열쇠가 든 스크립트를 메일·카톡으로 돌리지 마세요.
- 열쇠를 수집 스크립트에 쓰기 싫으면, 같은 폴더에 `오버홀-열쇠.bat`(내용은 `set "ITKEY=…"` 한 줄)만 두고 수집 스크립트에서 `call "%~dp0오버홀-열쇠.bat"` 로 불러도 됩니다(그 파일에는 `setlocal` 을 쓰지 마세요 — 값이 안 넘어옵니다).

### 6-7 저장소에 본보기 파일을 둘까?
**추천: 두지 않음** — 이 설계 문서(§6-1~6-3)에 본보기가 있고, 사용자에게는 대화로 드립니다.
이유: `.bat` 는 `.gitignore` 대상이 아니라 **누가 열쇠를 채워 커밋할 위험**이 있고, 공개 저장소에 내부 운영 스크립트를 둘 이유가 없습니다.
(굳이 둔다면 `scripts/overhaul-upload.example.bat` 로 **열쇠 자리를 비운 채** + deploy-check 에 "열쇠 글자 검사" 추가.)

---

## 7. 위험 · 사용자에게 물어야 할 것

### 7-1 위험(알고 가는 것)
| 위험 | 어떻게 하나 |
|---|---|
| **열쇠가 스크립트 안에 글자로** | §6-6 — 할 수 있는 일이 "원문 올리기" 하나, 한도 셋, 열쇠 바꾸기·끄기 쉬움 |
| **글자 인코딩**(UTF-8·CP949·섞임) | 서버가 둘 다 풀어 보고 **머리말이 보이는 쪽**, 깨짐이 의심되면 **기록은 안 만들고 손볼 것으로**(§2-2). A안이면 **화면에 보이는 글 = 보내는 글** 이라 첫 1대에서 드러남 |
| **올리기가 실패하면 그 PC 엔 글이 없음**(파일을 안 만드니까) | A안은 **화면에 사양이 그대로 남음** → 긁어 복사해 웹앱에 붙여넣으면 됨. B안은 실패 때 한 번 더 뿌림(수집 2회). 서버는 원문함에 **먼저** 담음(§2-3 8번) |
| **사람 확인 없이 기록이 생김** | 사용자 결정. 대신 **바깥(시트·IT재고)에는 안 씀**, 잘못된 기록은 [취소](취소하면 시트에 영영 안 감), 같은 기기·같은 날 **덮어쓰기는 사람만** |
| 창구가 **IT재고 시트를 읽음**(쓰기 0) | 올리기 1번 = `listAllAssets` batchGet 1번. 분당 60회 한도가 있으니 **한 대씩 30번 연속 올리기는 피할 것**(읽기 실패해도 손볼 것으로 남아 손해 없음) |
| **`mirror_state='pending'` 이 쌓임** | 그게 "아직 시트에 안 올린 것" 목록. `🔁 시트에 다시 적기`(전부)는 **한 번에 다 붙임**(한 번 40건) — 골라 붙이려면 최근 기록 줄의 `🔁` |
| 창구로 올린 뒤 **시트에도 손으로 붙여넣음** | 같은 날 두 줄·'확인 필요' 가 생길 수 있음. §6-4 처럼 **시트 손 붙여넣기는 그만두기** |
| `prepareBlock`·`newRecordOf` **옮기기** | 이번 작업의 유일한 구조 변경. 글자 그대로 옮기고 `git diff`·tsc·화면 시험으로 확인(C3·C7) |
| 원문에 **직원 이름·PC 이름** | 목록·로그·창구 응답에 원문 없음, [담기] 때만 브라우저로. 읽고 쓰는 파일 한 곳 |
| 받은 원문함이 **쌓이기만 함** | [🗑 지우기](보관) · 손볼 것 200줄 넘으면 그만 받음 · 오래된 줄 정리는 §7-2 Q4 |
| 창구 기록의 **작업자 칸이 빈칸** | CMD 는 사람을 모름 — §7-2 Q3 |
| **구형 윈도우 10** | TLS 1.2 줄을 넣어 뒀고(§6-2), `--fail-with-body` 는 안 씀. 그래도 구형 PC 에서 처음 한 번은 사람이 보고 확인할 것 |
| SQL 47 전·스위치 끔·열쇠 없음 | 창구 503 → 화면에 `FAIL …` 이 뜨고 사양은 화면에 남아 있음(A안) |
| 여러 PC 가 **같은 열쇠** | 누가 올렸는지 구분 못 함(`via` 칸만). 필요해지면 ②에서 PC 꼬리표 |
| 로그인 `'on'` 뒤에도 창구는 열림 | 전제 — 문은 열쇠 하나. `/overhaul` 화면·`inboxActions.ts` 는 로그인으로 막힘 |

### 7-2 사용자에게 물어야 할 것 (모아서 한 번에 — 추천안 먼저)

1. **화면에 사양이 그대로 보이게 둘까요?** — 추천: **예(A안, §6-2)**. 줄이 길지만 **수집은 한 번만** 돌고, 지금처럼 화면에서 긁어 복사하는 길이 그대로 남습니다(웹앱이 안 될 때 대비). 짧은 쪽(B안)은 화면에서 사양이 사라지고, 실패해도 curl 이 "성공"처럼 보일 때가 있습니다.
2. **열쇠를 스크립트 안에 적어도 괜찮을까요?** — 추천: **괜찮다**(그 열쇠로는 원문 올리기만 되고, 수상하면 값만 바꾸면 됩니다).
   같이: 환경값 `IT_OVERHAUL_COLLECT_KEY`(32자 이상)는 **두 분 중 한 분만** Vercel 에 넣어 주세요(두 PC 규칙).
3. **CMD 로 올린 기록의 "작업자" 칸을 어떻게 할까요?** — 추천: **비워 두고, 화면 최근 기록에 `✎ 작업자` 칸을 하나 더해 나중에 적기**(⏱ 소요시간과 같은 자리·같은 방식, 작은 일). 시트에 `🔁` 로 올리기 **전에** 적으면 시트 작업자 칸에도 그대로 들어갑니다.
4. **저장했거나 지운 '받은 원문'은 며칠 뒤에 치울까요?** — 추천: **90일 뒤 원문 글자만 비우기**(받은 기록·연결은 남김). 지금은 정리 장치를 안 만들고, 쌓이면 SQL 한 번으로.
5. **고친 수집 스크립트 전체를 저희가 적어 드릴까요?** — 추천: **예**. 받은 글로 `:COLLECT` 로 떼고 A안 줄을 넣은 **완성본**을 드릴 테니, 오버홀 PC 에서 바꿔치기만 하시면 됩니다(UTF-8 로 저장하는 것만 확인).

---

## 8. 하지 않을 것 (이번 ①단계 밖)
- **올릴 때 구글시트·IT재고에 쓰기**(거울·사양·위치) — 사용자 결정: 나중에 사람이 화면에서
- **오버홀 PC 에 파일 만들기**(임시 파일 포함) · 우리 프로그램 설치(상주 프로그램·에이전트)
- `middleware.ts`·`lib/auth/rules.ts` 손대기, 창구를 로그인 뒤로 옮기기
- `it_overhaul_specs` 에 **새 칸 만들기**, `source` 값 목록에 `'collect'` 더하기
- 기존 저장·거울·IT재고 **길 고치기**(C3 옮기기와 `store.ts` 읽기 함수 하나만 예외)
- 창구가 **원문 말고 다른 값**(작업자·PC 이름·날짜)을 JSON·헤더로 받기
- 홈 카드 "받은 원문 n건" · 카톡 알림 · 받은 원문함을 밖으로 내보내는 창구(②)
- 자산번호 없는 원문을 **짐작해서** 기록 만들기(사람이 적어야 함)
- 수집 스크립트가 **배터리 보고서·시트 열기**로 하던 일 바꾸기(§6-4 는 "빼도 된다"는 안내일 뿐)
