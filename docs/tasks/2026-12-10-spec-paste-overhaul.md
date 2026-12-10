# 오버홀 사양 붙여넣기 → 앱 DB 원본 · 부품·사양 요약·시리얼 대조·오버홀 끝 판정·위치 적기 (시트는 거울) — 설계안 (2026-12-10)

> 기획실 도면우. 상태: **사용자 답 받음(2026-12-10)** → **2차 고침(같은 날 — "앱 DB 가 원본, 시트는 거울")** 반영. 코드 0줄, 시트·DB 쓰기 0(조사는 서비스계정 **읽기 전용**).
> 오버홀 시트 ID 는 이 저장소 어디에도 적지 않음 — 환경값 이름 **`GOOGLE_OVERHAUL_SPEC_SHEET_ID`** 로만 부름(공개 저장소).
> 아래 예시의 자산번호·이름은 전부 가짜(A0000·OO상사·홍길동).
> **읽는 순서**: 맨 위 "사용자 답" → §A 2차 결정 표(M) → §4 결정 표(V — M 과 다르면 M 이 우선) → 나머지.

---

## 사용자 답 (2026-12-10 — 아래 모든 결정보다 우선)
- **Q1 = 추천**: 앱이 비어 있는 칸만 채움(사람이 적은 칸은 안 고침).
- **Q2 = 추천**: 화면을 열면 읽어서 보여 주고, 시트·IT재고에 쓰는 건 버튼을 누를 때만.
- **Q3 = 추천**: 반출 보고가 없는 기기는 비고의 마지막 출고 날짜·앱 입고·이동 기록 중 가장 늦은 날로 판정, 모르면 "확인 필요", 같은 날은 노란 표시.
- **Q4 = 추천 (가)**: 사람이 선반을 고름(추천 선반 칩).
- **2차(사용자 말)**: "구글 오버홀도 결국엔 우리가 임시방편인 거고, 추후에는 구글시트를 안 하고 웹앱에만 하려고 하는 건 알고 있지?" → **앱 DB 가 원본, 시트는 거울**(추천안 선택).
  - 앱 화면에 원본을 바로 붙여 넣음(여러 대 한 번에), 시트에 붙인 것도 당분간 같이 읽음, 결과는 Supabase 새 표에 원본으로 저장,
    시트 '오버홀사양'에는 IT재고 O~Y 가 끊기기 전까지 거울로 적음(스위치로 끔), IT재고 B·J 쓰기는 그대로.

## 새로 물을 것 (쉬운 말 · 추천 먼저)

**Q5. 시트에 이미 있는 옛 기록(약 1,050줄, 2025년 9월부터)도 앱으로 전부 옮겨 둘까요?**
- **추천: 전부 한 번 옮겨요.** 나중에 시트를 끊어도 기기마다 "언제 오버홀했고 부품이 뭐였는지"가 앱에 남아요. 옮기기만 하고 시트는 안 바뀌어요.
- 다른 답: 앞으로 들어오는 것만(옛 기록은 시트에서만 봄).

**Q6. 직원들은 언제부터 시트 대신 앱 화면에 붙여 넣을까요?**
- **추천: 앱이 시트에도 같이 적어 주기 시작하는 날(②단계 켜는 날)부터 앱에만.** 그 전·그 뒤에도 시트에 직접 붙인 것은 앱이 계속 읽어서 빠지지 않아요(전환기).
- 다른 답: 한동안 둘 다 아무 데나(앱이 겹치는 건 하나로 합침 — 되긴 하지만 같은 기기가 시트에 두 줄 생길 수 있어요).

**미리 알려 드릴 것(질문 아님)**
- **시리얼이 다르면** 그 기기는 IT재고에 아무것도 안 써요(빨간 표시). 조립 PC 는 "Default string" 같은 기본값이라 "확인 불가" 회색만.
- 시트 **탭 이름 '오버홀사양'과 A~S 칸 순서는 바꾸지 말아 주세요** — IT재고가 그 자리에서 상세 사양을 가져가요(시트를 끊기 전까지).
- 서비스계정 공유는 **이미 되어 있어요**(보기·편집).
- 작업자 이름은 앱에서 한 번 적으면 그 컴퓨터가 기억해요(로그인 전이라).

---

## §A. 2차 결정 표 (M — "앱 DB 원본, 시트 거울". 아래 V 와 다르면 이것이 우선)

| # | 결정 |
|---|---|
| M1 | **원본 = Supabase 새 표 `it_overhaul_specs`**(+ 원문만 따로 `it_overhaul_spec_raw`). 오버홀 기록 한 줄 = 기기 하나·하루 한 번의 측정. 시트 '오버홀사양'은 **들여오기(전환기)·거울(IT재고 O~Y 가 끊기기 전까지)** 두 역할만. 기존 `asset_overhaul_records`(부품 칸 없음·쓰는 곳 0)는 안 건드림 |
| M2 | **앱 붙여넣기 칸**: 화면 맨 위 큰 입력칸 + 오버홀 날짜(기본 오늘·한국 날짜, 30일 전~오늘만) + 작업자 이름(필수, 브라우저 기억). [읽기] → 미리보기(쓰기 0) → [저장]. **여러 대 한 번에**: 원문 조각 나누기(M3), 한 번에 40조각·전체 400KB·조각 하나 20,000자까지 |
| M3 | **조각 나누기**(순수 `paste.ts`): 줄바꿈 정리(CRLF→LF) 뒤, 줄 하나가 `[자산번호]`·`[호스트네임…]` 머리말이거나 `--- PC 정보 보고서 ---` 이면 새 조각 시작. 첫 머리말 앞 글은 "머리 없는 글"(못 읽음 — 버리지 않고 보여 줌). 한 번에 붙인 조각끼리 자산번호가 겹치면 뒤 것에 "같은 번호 두 번" 빨강(저장 안 함) |
| M4 | **미리보기에서 사람이 고칠 수 있는 칸**: 자산번호·오버홀 날짜(묶음 전체)·작업자(묶음)·POWER/배터리·케이스(기기마다, 선택)·사양 6조각(`?` 조각은 꼭 채워야 사양 저장 — 비우면 사양 '' 로 저장하고 IT재고 B 안 씀). 부품 글(OS~HDD)은 `✎ 고치기`로 펼칠 때만. **서버는 화면이 보낸 읽기 결과를 믿지 않음** — [저장] 때 원문을 다시 나누고·다시 읽은 뒤 사람이 고친 칸만 덮음 |
| M5 | **열쇠**: 논리 열쇠 = **(asset_key, overhaul_date) — 기기 하나 하루 한 기록**(취소 안 된 것 중 유일). `raw_hash`(원문 정리 뒤 sha256) = "같은 측정인가" 확인용, `sheet_fingerprint`(sha256(asset_key·A 날짜 글자·raw_hash)) = 시트 줄과의 연결. 원문 지문만으로 열쇠를 삼지 않는 이유: 데스크탑은 다른 날 다시 재도 원문이 글자까지 같을 수 있음(재오버홀이 한 줄로 합쳐져 버림) |
| M6 | **중복 처리**: 같은 기기·같은 날이 이미 있으면 — 원문 지문이 같으면 "이미 저장됨"(새로 안 만듦) / 다르면 미리보기에 "오늘 이미 있음(다른 원문)" + `☐ 나중 것으로 바꾸기`(☑ 하면 그 기록을 새 값으로 고침, 시트 거울은 M11 규칙대로만). 날짜가 다르면 새 기록(재오버홀) |
| M7 | **시트 들여오기(전환기)**: 화면 열 때·🔄 때 시트를 읽은 김에(요청당 1번) **모르는 줄**만 앱 DB 로. 모르는 줄 = sheet_fingerprint 가 DB 에 없는 줄. 같은 기기·같은 날 기록이 이미 있고 원문 지문이 같으면 새로 안 만들고 지문만 이어 붙임(앱에서 먼저 붙인 것을 사람이 시트에도 붙인 경우). 원문이 다르면 들여오지 않고 "확인 필요 — 시트와 앱에 같은 날 다른 원문". 줄 50개 넘게 모르면 저절로 안 하고 `📥 시트 기록 들여오기 (n줄)` 버튼(처음 옛 기록 옮기기 = Q5) |
| M8 | **들여온 줄의 값**: 시트에 사람이 적은 칸(D~M·P·Q)이 있으면 **그 값**, 빈 칸만 원문을 읽은 값. 날짜 = A 글자, 자산번호 = B(비면 원문 번호). 옛 판·못 읽는 원문도 들여옴(부품은 시트 값 그대로, raw_format 'old'/'other') |
| M9 | **시트 → 앱 빈 칸 되받기(전환기)**: 이미 아는 줄에서 앱 DB 칸이 비었고 시트 칸에 글자가 있으면 앱으로 가져옴(사람이 나중에 시트에 작업자·케이스를 적은 경우). 둘 다 있고 다르면 **앱 값이 이김** + "시트와 다름" 표시만(자동 고침 없음) |
| M10 | **시트 거울 — 새 줄**: 앱에서 저장한 기록이 시트에 줄이 없으면 **맨 아래 빈 줄**에 새 줄(A 날짜 `yyyy. m. d` 글자 · B · C · D~J · K · L · M · **N 원문** · P · Q, O·R·S 는 비움). 붙이기 직전 같은 요청의 새 읽기에서 같은 기기·날짜·원문 지문 줄을 먼저 찾아 있으면 새 줄 대신 연결(중복 줄 방지). `values.append` 대신 **마지막 값 있는 줄 바로 아래 칸을 지정해 values.batchUpdate RAW**, 그 줄들이 A~S 전부 빈 것을 같은 읽기로 확인, 격자 줄이 모자라면 `appendDimension`(끝에 줄 더하기)만 |
| M11 | **시트 거울 — 이미 있는 줄 칸 채우기**: 칸마다 **지금 빈 칸이거나, 앱이 지난번에 쓴 값(`mirror_written`)과 글자까지 같을 때만** 새 값으로. 사람이 다른 글자를 적은 칸은 안 건드리고 `conflict`(칸 이름만 기록). 이미 있는 줄의 **N(원문)·O·R·S 는 절대 안 씀**, 줄 넣기·지우기·정렬·서식·탭 조작 없음 |
| M12 | **XLOOKUP 과 맞는지(확인)**: IT재고 O 수식은 `오버홀상세사양`(= 이 탭 A2:M·P2:P IMPORTRANGE, 줄 순서 그대로)에서 **아래 줄부터** 찾음 → 맨 아래에 붙인 새 줄이 그 기기의 옛 줄보다 먼저 잡힘 = **가장 최근 측정이 IT재고 O~Y 에 뜸**(맞음). 열린 범위(`A2:M`·`P2:P`)라 새 줄도 저절로 들어감. 어긋나는 경우: 나중에 사람이 시트 아래에 **더 옛 날짜** 줄을 붙이면 그 줄이 잡힘(지금도 같은 동작) → 화면에 "IT재고 상세 사양은 다른 줄을 보여 줘요" 노랑(V11) |
| M13 | **거울 차지**(두 창이 동시에 [저장]해도 새 줄 한 번): 기록마다 `mirror_state` 'pending' → 조건부 update 로 'writing'(+`mirror_claimed_at`) 한 쪽만, 시트에 쓴 뒤 'done' + `sheet_fingerprint`·`mirror_written`·`mirrored_at`. 쓰기 응답을 못 받으면(시간 초과) 'writing' 으로 남고 5분 뒤 다음 실행이 **시트를 다시 읽어 그 지문 줄이 있으면 'done', 없을 때만 다시 붙임**(두 줄 방지) |
| M14 | **스위치** `lib/overhaulSpec/config.ts`: `OVERHAUL_SHEET_IMPORT`(시트 읽어 앱으로) · `OVERHAUL_SHEET_MIRROR`(앱 → 시트 거울) · `OVERHAUL_STOCK_WRITE`(IT재고 B·J). 환경값 `GOOGLE_OVERHAUL_SPEC_SHEET_ID` 가 없으면 앞의 둘은 저절로 꺼짐. 거울이 꺼져 있으면 새 기록 `mirror_state = 'off'`(나중에 켜도 그 기록은 안 붙임 — 켤 때 'off' 를 'pending' 으로 바꾸는 버튼은 따로 안 만듦) |
| M15 | **원문 보호**: 원문(직원 이름·호스트네임이 섞일 수 있음)은 `it_overhaul_spec_raw` 에만, **읽고 쓰는 파일 `lib/overhaulSpec/rawStore.ts` 한 곳**. 브라우저로 안 보냄(미리보기 응답도 읽은 결과만 — 화면은 자기가 붙인 글을 들고 있다가 [저장] 때 다시 보냄), 로그·오류 문구·결과 표에 원문·자산번호·시리얼 없음(code·건수만). 시트 거울의 N 칸에는 원문을 씀(지금도 사람이 붙이는 자리 — 시트를 끊으면 끝) |
| M16 | **판정·계산은 시트와 무관한 순수 함수**(`paste.ts`·`parse.ts`·`summary.ts`·`judge.ts`·`mirrorPlan.ts`) — 입력은 앱 DB 기록·IT재고 줄·반출 보고. 시트 모양(칸 글자·줄 번호)은 `sheetSource.ts`·`sheetMirror.ts` 두 파일에서만 앱 기록 ↔ 시트 줄로 바꿈 |
| M17 | **IT재고 B·J 쓰기는 그대로**(V15·V16·V17). 오버홀 기록 중 그 기기의 **가장 최근 것**(오버홀 날짜 → 같으면 나중에 만든 것) 하나로만 판정·사양 비교 |
| M18 | **IT재고 O~Y(상세 사양)는 계속 시트 거울로**: 앱이 IT재고 O~Y 에 직접 쓰는 일 없음. 앱 화면(자산 상세)이 앱 DB 에서 오버홀 기록을 읽어 보여 주는 건 **시트 끊기 단계**(§12) — 이번 범위 밖 |
| M19 | **기록 고치기·취소**: 이번엔 미리보기에서 고쳐 저장 + 저장된 기록 `취소`(voided_at·사유, 진짜 삭제 없음)만. 취소해도 시트에 이미 쓴 줄은 안 지움("시트 줄은 사람이 지워 주세요" 안내). 저장 뒤 자산번호 고치기 = 취소 후 다시 붙여넣기 |
| M20 | **단계**: ① SQL(사용자 실행) + 붙여넣기·저장·들여오기·판정·위치 목록 — 앱 DB 만 씀, 거울·IT재고 쓰기 스위치 끔 → 사용자 확인 → ② 거울·IT재고 쓰기 켬(integration-rules 전후). ① 에서도 시트·IT재고는 읽기만 |

---

## 0. 실측 (2026-12-10, 서비스계정 읽기 전용 — 칸 이름·줄 수·모양만 봄, 값은 출력하지 않음)

### 0-1. 접근
- 시트 읽기 OK. Drive 메타데이터(읽기 전용)로 본 권한: **canEdit = true** → 쓰기에 공유 추가 필요 없음. 마지막 수정 오늘.
- 탭 8개: `오버홀사양`(gid 0 — 사용자가 준 주소, 1,047줄, 2025-09 ~ 오늘, 격자 1,546줄 — 빈 줄 약 500) · `반출기기사양`(74줄, 2026-03~08 — 지금 안 씀) · `유지보수업체`(177) · `디쉐어수거 장비`(25) · `직원PC`(47) · `시트10`·`케이스 파워 견본`·`복구파티션`(참고용).
  **이번 범위 = `오버홀사양` 탭만**(IT재고가 가져가는 탭이 이것뿐).

### 0-2. `오버홀사양` 탭 칸(머리줄 1행, 19칸 A~S)
| 칸 | 머리줄 | 채움 | 비고 |
|---|---|---|---|
| A | 날자 | 1,047 | **글자** `2026. 12. 10` 꼴(날짜 값 아님). 줄은 대체로 날짜순(뒤로 갈수록 최근), 옛 자리에 새 날짜 줄이 7개 섞임 |
| B | 자산번호 | 1,046 | 원본 속 번호와 813/814 같음 |
| C | 구분 | 1,047 | `I5고설데` 꼴. IT재고 A칸과 775 같음·207 다름 |
| D~J | OS·CPU·메인보드·메모리·그래픽카드·SSD·HDD | D~I ≈1,044 · J 698 | 한글 설명 꼴(예: CPU `인텔 코어 iN-… (코드명) n코어 n스레드`, 메모리 `삼성 DDRn-… nGB × n (총 nGB)`) |
| K·L·M | POWER/배터리·케이스·작업자 | 765·848·944 | 원본에 없음 — 사람이 적음 |
| N | 사양원본 붙여넣기 | 1,047 | 원문 600~950자 |
| O | 소요시간 | 0 | 안 씀 |
| P | 사양 | 1,045 | 6조각 `CPU/세대/RAM/SSD/HDD/그래픽` — 6조각 아닌 줄 0 |
| Q | 시리얼번호 | 778 | 원본 S/N 줄 그대로 324 · **첫 낱말만** 264(`Default`·`System`) |
| R·S | 작업내역·난이도 | 48·1 | |

- **수식 0·데이터 확인 규칙 0·보호 범위 0** — 전부 값. D~J·P·Q 는 사람(또는 AI)이 채우는 것으로 보임.
- 오늘 날짜 줄 4개: D~I·N·P·Q 채워짐, K·L·M 은 비거나 일부.

### 0-3. 원본(N) = 사내 PC 정보 수집 스크립트(PowerShell/WMI) 출력
- **새 판**(최근 60줄 중 59줄): `[자산번호]` `[제조사 및 모델]` `[운영체제]` `[OS 빌드 버전]` `[CPU]` `[메모리(RAM)]` `[그래픽카드]` `[저장장치(SSD/HDD)]` `[배터리 상태]` `[시리얼 번호 (S/N)]` 블록.
  블록 안 키: `Manufacturer`/`Model`, `Caption`/`OSArchitecture`, CPU `Name`·`NumberOfCores`·`NumberOfLogicalProcessors`,
  메모리 표(4칸 — 슬롯·용량(GB)·제조사·속도 꼴), 그래픽 `Name`(**가상 화면 어댑터도 섞임** — 원격·가상 모니터), 디스크마다 `Model`·`Size(GB)`(GiB 소수), S/N 한 줄.
- 첫 블록이 `[호스트네임]`인 판 225줄(나머지 같음), 옛 판 `--- PC 정보 보고서 ---`(wmic `키=값`, S/N 없음) 116줄, 그 밖 26줄(맥·손으로 친 글).
- **조각 나누기(M3)의 근거**: 모든 판이 머리말(`[자산번호]`·`[호스트네임]`·`--- PC 정보 보고서 ---`)로 시작 — 여러 대 출력을 이어 붙여도 머리말에서 나눌 수 있음.

### 0-4. IT재고와의 관계 — **IMPORTRANGE 확인**
- IT재고 노트북·데스크탑 **O칸 '오버홀날짜'** 399줄 전부 같은 수식:
  `=IF(M="", "", XLOOKUP(M, '오버홀상세사양'!B:B, ARRAYFORMULA({'오버홀상세사양'!A:A, '오버홀상세사양'!M:M, '오버홀상세사양'!D:L}), "", 0, -1))`
  → 수식 안에 파일 ID 없음(IT재고 **같은 파일의 탭** `오버홀상세사양`을 봄), 찾는 방향 −1 = **아래 줄부터**(같은 자산번호면 맨 아래 줄).
  펼치는 11칸 = 날짜(A)·작업자(M)·OS~케이스(D~L) → IT재고 O~Y(오버홀날짜·담당자·OS·CPU·메인보드·메모리·그래픽카드·SSD·HDD·POWER·케이스).
- IT재고 파일의 `오버홀상세사양` 탭: A2 = `IMPORTRANGE(<이 시트>, "오버홀사양!A2:M")`, N1 = `{"사양"; IMPORTRANGE(<이 시트>, "오버홀사양!P2:P")}`.
  **대상 파일 = 사용자가 준 이 시트(같음 — ID 대조로 확인, 값은 출력 안 함).**
- ⇒ 이 탭 D~M 이 채워지면 IT재고 O~Y 가 저절로 따라옴 → **시트를 끊기 전까지 거울이 필요한 이유**. 앱이 IT재고 P~Y 에 쓸 일 없음(쓰면 펼침이 깨짐 — 원래 금지 칸).
- ⇒ 이 탭에서 **줄 넣기(중간)·지우기·정렬·탭 이름 바꾸기·칸 자리 바꾸기**는 IT재고 상세 사양을 어긋나게 함 → 앱은 안 함(끝에 줄 더하기만 M10).
- 수치(오버홀사양 1,047줄 ↔ IT재고 노트북·데스크탑):
  - IT재고에 있음 983(노트북·데스크탑 982) · 없음 64(번호 꼴 아닌 글·폐기된 번호 등)
  - 사양 P ↔ IT재고 B: 같음 922 · 다름 58(HDD 22·그래픽 9·SSD 9·CPU+세대 6 …) · IT재고 B 빔 1
  - 시리얼 Q ↔ IT재고 시리얼: **노트북** 같음 247·한쪽이 다른 쪽을 품음 20·끝 6자만 같음 3·다름 34 / **데스크탑** 같음 77·Q 가 조립PC 기본값 267·IT재고 시리얼 빔 56·다름 13
  - 같은 자산번호가 두 줄 이상인 경우 2개뿐(다시 오버홀하면 옛 줄을 고쳐 쓰는 경우가 있는 듯 — 앱 DB 는 옛 기록도 남김, R4)

### 0-5. 지금 재고 쪽 기기(노트북·데스크탑)와 오버홀 날짜
- 위치: 오버홀대기·PM·G3 오버홀 류 97(노트북 10·데스크탑 87) · 선반 94 · 빈칸 4 · 임대중 935.
- 앱 반출 꼬리(`yy.mm.dd 업체 회수`) 있는 재고 쪽 기기: **오버홀 > 회수 2대(= 지금 "위치 적기" 대상)** · 오버홀 < 회수 20대(오버홀 기다림).
- 꼬리 없는 오버홀대기 류: 마지막 출고 날짜보다 오버홀이 뒤 9 · 같은 날 3 · 앞 8 / 비고에 날짜 없음 18 / 오버홀 줄 없음 37.
- 노트북·데스크탑 위치 글자: 선반 `C2·J3·C3·B3·C1·G4·B2…`(영문+숫자), 대기 `오버홀대기·오버홀대기중·PM·G3 오버홀`.

### 0-6. 규칙으로 원본 → 사양 6조각이 되나 (저장소 밖 시제품 30분, 새 판 840줄을 P 와 비교)
| 조각 | 맞음 | 다름 | 못 읽음 | 다른 이유 |
|---|---|---|---|---|
| CPU | 809 | 0 | 31 | |
| 세대 | 726 | 83 | 31 | 노트북 4자리(`1135G7`→11) 규칙 한 줄 빠짐 — 고치면 맞음 |
| RAM | 770 | 11 | 59 | 메모리 표 줄 모양 몇 가지 |
| SSD | 529 | 310 | 1 | 500↔512 경계(GiB→표기 용량 표), **두 번째 디스크는 SSD 여도 HDD 칸에 GB 로 적는 관례** |
| HDD | 746 | 94 | 0 | 위 관례 + HDD 모델 이름 판별 |
| 그래픽 | 821 | 6 | 13 | |

→ **다듬으면 칸마다 95% 이상 기대**. 시트 관례(실측): 세대 두 자리(`08`·`12`), 울트라 세 자리(`225`), AMD 모델 앞 두 자리(5600→`56`), 인텔 Arc 내장 = `Arc`, 외장 = 숫자(+`TI`·`S`), 없음 `X`, 1TB 이상 HDD = TB 숫자.
예전 사람 값끼리도 어긋남(SSD `119`/`128` 등) — 앱은 한 가지 관례로 씀(R6). 관례 확정 실측은 데이터실이 진행 중(V6).

---

## 1. 한 줄 목표와 쓰는 사람
원본을 **앱에 붙여 넣으면**(여러 대 한 번에) → 앱이 기기마다 **부품·사양 요약을 읽어 앱 DB 에 원본으로 저장**하고, 시리얼이 맞는지 보고, 반출 뒤 측정이면 "오버홀 끝"으로 판정해 **선반 위치를 적게** 한다.
시트를 끊기 전까지는 앱이 시트 '오버홀사양'에 **거울**로 적어 IT재고 상세 사양(O~Y)이 계속 따라오게 한다.
- PC(작업대): 원본 붙여 넣기 → 미리보기 → [저장].
- 핸드폰(창고): 기기를 선반에 올린 뒤 "위치 적기" 목록에서 선반 적고 저장.

## 2. 재사용·확장 지점 (고치지 않고 부르기만 — ★ 표시만 작게 고침)
| 무엇 | 파일:함수 | 쓰는 법 |
|---|---|---|
| IT재고 5탭 읽기 | `lib/inventory/sheets.ts` `listAllAssets` | batchGet 1회, `{assets, failed}` — 못 읽은 탭을 빈 목록으로 보지 않음 |
| IT재고 쓰기(사양 B·위치 J) | `lib/inventory/sheets.ts` `updateAssetInSheet(번호, {...줄, specLabel?, location?}, 줄)` | before = 방금 읽은 줄 → 바뀐 칸만·RAW·수식 칸 안 씀·쓰기 직전 줄 다시 읽어 자산번호 확인(함수가 함). **sheets.ts·sheetCellPlan.ts 안 고침** |
| 사양 글자 규칙 | `lib/inventory/specLabel.ts` `normalizeSlot`·`planSpecEdit`·`checkSpecLabel`·`describeSpecChange` | 조각마다 normalizeSlot 결과로 after 를 만듦(서버 거절 방지) |
| 구분 계산 | `lib/inventory/gubunRule.ts` `gubunFromLabel(품목, 라벨)` | 기록 `gubun`·시트 C |
| 위치 → 상태 | `lib/inventory/status.ts` `parseLocationStatus_` | 노트북·데스크탑 위치가 '상품화완료'(선반 꼴)인지 — **선반 정규식 새로 만들지 말 것** |
| S/N 열쇠 | `lib/withdrawal/serialKey.ts` `serialKey`·`sameSerialKey` | 반출과 같은 비교 |
| 반출 보고 읽기 | `it_withdrawal_reports` select `id,report_date,is_test,sent_at,voided_at,units`(store.ts 와 같은 칸 묶음) | 보냄·시험 아님·취소 아님만 |
| 자산 이력 | `lib/inventory/movements.ts` `logAssetMovement` · `lib/inventory/assetWhat.ts` `whatOf` | what 은 이미 손에 있는 값으로(시트 더 읽기 금지) |
| 사양 변경 메모 ★ | `app/actions.ts` 의 비공개 `specChangeMemo` | `lib/inventory/specMemo.ts` 로 옮기고 app/actions.ts 는 import 만(글자 그대로) |
| 시트 클라이언트 | `lib/googleAuth.ts` `getSheetsClient` | 같은 서비스계정(이미 편집 권한) |
| 표 없음 판정 | 42P01/PGRST205 만(다른 화면과 같음) | "SQL 먼저" 띠 — 저장 막고 미리보기만 |
| 조건부 차지 | 반출 카톡 `sent_at` 차지와 같은 꼴 | 거울 `mirror_state` 차지(M13) |

비슷한 기능 확인: 앱에 오버홀 화면 없음. `asset_overhaul_records`(만들어만 둔 표)는 부품 칸이 없고 쓰는 곳 0 — 손대지 않음(M1).

## 3. 데이터 설계

### 3-1. 새 표 — **SQL 초안**(데이터실이 다듬고 sql-review 통과 뒤 사용자에게. 파일 `supabase/overhaul_specs_schema.sql`)
```sql
-- 오버홀 사양 기록 — 앱이 원본(설계 docs/tasks/2026-12-10-spec-paste-overhaul.md §A M1~M20)
-- 한 줄 = 기기 하나·하루 한 번의 측정. 원문은 아래 it_overhaul_spec_raw 에만(서버 전용 파일 한 곳).
create table if not exists public.it_overhaul_specs (
  id                uuid primary key default gen_random_uuid(),
  asset_id          text not null default '',            -- 적힌 그대로(앞뒤 공백만 뗌)
  asset_key         text not null default '',            -- 찾기용: 대문자·공백 없앰('' = 번호 없음)
  overhaul_date     date,                                -- 한국 날짜(null = 시트 날짜를 못 읽음)
  category          text not null default '',            -- '' | 노트북 | 데스크탑 (저장 때 IT재고에서)
  gubun             text not null default '',            -- 시트 C
  os                text not null default '',            -- 시트 D
  cpu               text not null default '',            -- E
  board             text not null default '',            -- F 메인보드(제조사 및 모델)
  memory            text not null default '',            -- G
  gpu               text not null default '',            -- H
  ssd               text not null default '',            -- I
  hdd               text not null default '',            -- J
  power             text not null default '',            -- K POWER/배터리(사람)
  case_name         text not null default '',            -- L 케이스(사람)
  worker            text not null default '',            -- M 작업자 = IT재고 P 담당자
  spec_label        text not null default '',            -- P 6조각('' = 못 정함 — IT재고 B 안 씀)
  spec_unknown      text[] not null default '{}',        -- 자신 없던 조각 이름(CPU·세대·RAM·SSD·HDD·그래픽)
  serial_raw        text not null default '',            -- Q 원문 S/N 줄
  serial_check      text not null default '',            -- 저장할 때 판정(화면은 늘 지금 IT재고로 다시 계산)
  raw_format        text not null default 'other',       -- new | hostname | old | other | none
  raw_hash          text not null default '',            -- 원문 정리 뒤 sha256(hex 64)
  parse_version     int  not null default 1,
  source            text not null,                       -- app | sheet (처음 들어온 곳)
  -- 시트 거울(전환기 — 시트를 끊으면 안 씀)
  sheet_fingerprint text,                                -- sha256(asset_key|A 날짜 글자|raw_hash)
  sheet_row_hint    int,                                 -- 마지막으로 본 줄 번호(참고만)
  mirror_state      text not null default 'pending',     -- pending | writing | done | conflict | error | off
  mirror_claimed_at timestamptz,
  mirror_written    jsonb not null default '{}'::jsonb,  -- 앱이 시트에 마지막으로 쓴 값 {칸 글자: 값}
  mirror_note       text not null default '',            -- code·칸 이름만(값 금지)
  mirrored_at       timestamptz,
  -- IT재고 쓰기 결과(참고 — 판정은 늘 IT재고 지금 값으로)
  stock_spec_at     timestamptz,
  placed_location   text not null default '',
  placed_at         timestamptz,
  created_by        text not null default '',
  voided_at         timestamptz,
  voided_by         text not null default '',
  void_reason       text not null default '',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint it_overhaul_specs_category_check     check (category in ('', '노트북', '데스크탑')),
  constraint it_overhaul_specs_source_check       check (source in ('app', 'sheet')),
  constraint it_overhaul_specs_raw_format_check   check (raw_format in ('new', 'hostname', 'old', 'other', 'none')),
  constraint it_overhaul_specs_mirror_state_check check (mirror_state in ('pending', 'writing', 'done', 'conflict', 'error', 'off')),
  constraint it_overhaul_specs_serial_check_check check (serial_check in ('', 'same', 'close', 'generic', 'stock_empty', 'paste_empty', 'different', 'not_found')),
  constraint it_overhaul_specs_written_is_object  check (jsonb_typeof(mirror_written) = 'object'),
  constraint it_overhaul_specs_lengths check (
    char_length(asset_id) <= 40 and char_length(asset_key) <= 40 and char_length(spec_label) <= 60
    and char_length(os) <= 200 and char_length(cpu) <= 200 and char_length(board) <= 200 and char_length(memory) <= 300
    and char_length(gpu) <= 300 and char_length(ssd) <= 300 and char_length(hdd) <= 300
    and char_length(power) <= 200 and char_length(case_name) <= 200 and char_length(worker) <= 40
    and char_length(serial_raw) <= 100 and char_length(placed_location) <= 30 and char_length(void_reason) <= 200),
  constraint it_overhaul_specs_void_check check (voided_at is null or void_reason <> '')
);

-- 논리 열쇠: 기기 하나 하루 한 기록(취소 안 된 것만) — M5
create unique index if not exists it_overhaul_specs_asset_day_uq
  on public.it_overhaul_specs (asset_key, overhaul_date)
  where asset_key <> '' and overhaul_date is not null and voided_at is null;
-- 시트 줄 연결: 같은 시트 줄을 두 번 들여오지 않음(취소한 기록도 그 줄을 계속 가짐 → 다시 안 들여옴)
create unique index if not exists it_overhaul_specs_sheet_fp_uq
  on public.it_overhaul_specs (sheet_fingerprint) where sheet_fingerprint is not null;
create index if not exists it_overhaul_specs_asset_idx on public.it_overhaul_specs (asset_key, overhaul_date desc);
create index if not exists it_overhaul_specs_date_idx  on public.it_overhaul_specs (overhaul_date desc);
create index if not exists it_overhaul_specs_mirror_idx on public.it_overhaul_specs (mirror_state)
  where mirror_state in ('pending', 'writing', 'conflict', 'error');

-- 원문(직원 이름·호스트네임이 섞일 수 있음) — 따로 둬서 목록 select 에 실수로 딸려 오지 않게
create table if not exists public.it_overhaul_spec_raw (
  spec_id    uuid primary key references public.it_overhaul_specs(id) on delete cascade,
  raw_text   text not null,
  created_at timestamptz not null default now(),
  constraint it_overhaul_spec_raw_len check (char_length(raw_text) between 1 and 20000)
);

-- updated_at 트리거(public.set_updated_at() — 다른 표와 같은 함수)
drop trigger if exists it_overhaul_specs_set_updated_at on public.it_overhaul_specs;
create trigger it_overhaul_specs_set_updated_at before update on public.it_overhaul_specs
  for each row execute function public.set_updated_at();

-- 보안 모델: RLS 켜고 정책 없음 + anon·authenticated 권한 회수(서버 service_role 만)
alter table public.it_overhaul_specs    enable row level security;
alter table public.it_overhaul_spec_raw enable row level security;
revoke all on table public.it_overhaul_specs    from anon, authenticated;
revoke all on table public.it_overhaul_spec_raw from anon, authenticated;
```
데이터실·sql-review 에 넘길 것: ① `set_updated_at()` 이 없을 때 이 파일이 만들지(receiving_report_schema.sql 방식) ② 열쇠 부분 인덱스가 `on conflict` 에 안 맞으므로 **넣기는 insert 후 23505 를 "이미 있음"으로 처리**(upsert 안 씀) ③ 되돌리기 주석(drop — 실행 금지 예시) ④ 길이 숫자 ⑤ "가장 최근 기록" 을 자주 읽으면 뷰(`distinct on (asset_key)`)가 나은지.

### 3-2. 앱이 읽고 쓰는 길 (파일 한 곳씩)
| 대상 | 읽기 | 쓰기 | 파일 |
|---|---|---|---|
| `it_overhaul_specs` | 목록·판정용 칸만(원문·mirror_written 은 필요할 때만) | 저장·들여오기·되받기·거울 결과·위치 결과·취소 | `lib/overhaulSpec/store.ts` 만 |
| `it_overhaul_spec_raw` | 거울 새 줄 쓸 때·다시 읽기 때만 | 기록 만들 때 한 번 | `lib/overhaulSpec/rawStore.ts` 만 |
| 시트 '오버홀사양' | A:S 요청당 1번 | 거울(M10·M11) | `sheetSource.ts`(읽기·들여오기 계획) · `sheetMirror.ts`(쓰기) |
| IT재고 | `listAllAssets` 1번 | B·J(`updateAssetInSheet`) | `apply.ts` |
| `it_withdrawal_reports`·`asset_movements` | 필요한 칸만·후보 번호만 | `asset_movements`(logAssetMovement)만 | `source.ts` · `apply.ts` |

- 표 이름 상수는 `lib/supabase/server.ts` 맨 끝에 `OVERHAUL_SPECS_TABLE`·`OVERHAUL_SPEC_RAW_TABLE` 두 줄만(지금 ITAS 작업이 그 파일을 고치는 중 — 두 줄만 더함, 팀장이 커밋 나눌 때 확인).
- 시트 칸 ↔ 기록 칸: A↔overhaul_date(`yyyy. m. d` 글자) · B↔asset_id · C↔gubun · D↔os · E↔cpu · F↔board · G↔memory · H↔gpu · I↔ssd · J↔hdd · K↔power · L↔case_name · M↔worker · N↔원문 · P↔spec_label · Q↔serial_raw (O·R·S 는 앱과 무관). 이 표는 `config.ts` 한 곳.

### 3-3. 서버 액션 모양 (`app/overhaul/actions.ts` — 화면·서버 개발자가 이것만 보고 따로 일함, 전부 revalidatePath 없음)
```ts
// ① 붙여넣기 미리보기 — 쓰기 0. 원문은 응답에 없음
previewOverhaulPaste(input: { text: string; date: string; worker: string }): Promise<
  | { ok: true; blocks: PasteBlockView[]; inventoryFailed: string[] }
  | { ok: false; error: string }>
type PasteBlockView = {
  index: number;                         // 조각 순서(0~)
  format: 'new' | 'hostname' | 'old' | 'other' | 'headless';
  assetId: string;                       // 원문 속 번호(사람이 고칠 수 있음)
  parts: { os: string; cpu: string; board: string; memory: string; gpu: string; ssd: string; hdd: string };
  slots: string[];                       // 6조각('?' = 자신 없음)
  serialRaw: string;                     // 원문 S/N 줄(시리얼은 화면에 보여도 됨 — 사람이 대조)
  device: 'found' | 'not_found' | 'not_pc' | 'read_failed';
  stock?: { category: '노트북' | '데스크탑'; model: string; gubun: string; location: string; specLabel: string };
  serial: SerialCheck;
  existing: 'none' | 'same' | 'different_raw';   // 같은 기기·같은 날 기록(M6)
  duplicateInPaste: boolean;             // 한 번에 붙인 것끼리 번호 겹침(M3)
  verdict: Verdict; base: BaseDate | null;
};

// ② 저장 — 앱 DB(+ 스위치가 켜 있으면 시트 거울·IT재고 B). 서버가 원문을 다시 나누고 다시 읽음
saveOverhaulPaste(input: {
  text: string; date: string; worker: string;
  edits: { index: number; assetId?: string; slots?: string[]; parts?: Partial<Parts>;
           power?: string; caseName?: string; replaceSameDay?: boolean; specToStock?: boolean }[];
  skip: number[];                        // 저장 안 할 조각
}): Promise<{ ok: true; results: { index: number; saved: 'new' | 'updated' | 'already' | 'skipped' | 'failed'; reason?: string;
                                    mirror?: MirrorResult; stockSpec?: StockResult }[] } | { ok: false; error: string }>

// ③ 판 읽기 — 시트 들여오기(M7 — 앱 DB 만 씀, 50줄 넘으면 안 함) + 위치 적기·사양 다름·확인 필요 목록
loadOverhaulBoard(): Promise<{ ok: true; readAt: string; sheet: SheetStatus; inventoryFailed: string[];
  devices: OverhaulDeviceView[]; recent: OverhaulRecordView[]; mirrorPending: number;
  counts: { place: number; specDiff: number; check: number; waiting: number; importable: number } } | { ok: false; error: string }>
importOverhaulSheet(): Promise<…>         // 📥 버튼(처음 옛 기록 옮기기 — 한 번에 300줄씩 이어서)

// ④ 위치 적기 — IT재고 J(+ B)
placeOverhaulDevices(input: { devices: { assetId: string; location: string; spec?: boolean }[] }): Promise<…>

// ⑤ 거울 다시 / 기록 취소
retryOverhaulMirror(input: { ids?: string[] }): Promise<…>
voidOverhaulRecord(input: { id: string; updatedAt: string; reason: string; by: string }): Promise<…>
```
`OverhaulDeviceView`·`SerialCheck`·`Verdict`·`BaseDate` 는 1차와 같음(§4 V10~V14), 다만 `overhaulDate`·`overhaulRow` 대신 `overhaulDate`·`recordId`·`sheetBottomDiffers`.

## 4. 결정 표 (V — 1차. **§A M 과 다르면 M 이 우선**, ★ = 2차에서 바뀜)
| # | 결정 |
|---|---|
| V1 | 새 화면 `/overhaul` **'오버홀 사양'** — 왼쪽 재고관리 묶음 '반출 보고' 다음(`Shell.tsx` `SIDEBAR_SECTIONS` 한 줄, `tabForPath` 는 기본이 재고관리라 그대로). `maxDuration = 300` |
| V2 | 시트 = `오버홀사양` 탭만, ID = 환경값(코드·문서·로그·응답·화면에 없음 — 화면엔 "오버홀 시트" 글자만) |
| V3 ★ | 읽기 = 화면 열 때 1번 + `🔄`. 요청당 시트 `values.get` 1번(A:S) + `listAllAssets` 1번 + Supabase(기록·반출 보고·자산 이력). **캐시·자동 새로 고침·revalidatePath 없음, page 에서 시트·DB 안 읽음.** 앱 DB 기록 목록은 필요한 칸만(원문·mirror_written 제외) |
| V4 ★ | 머리줄 확인: A1~S1 이 `날자·자산번호·구분·OS·CPU·메인보드·메모리·그래픽카드·SSD·HDD·POWER/배터리·케이스·작업자·사양원본 붙여넣기·소요시간·사양·시리얼번호·작업내역·난이도` 와 같아야(앞뒤 공백 무시) 들여오기·거울 허용. 다르면 둘 다 멈추고 빨간 띠(앱 붙여넣기·저장·IT재고 쓰기는 됨) |
| V5 | 원본 읽기 = **규칙(AI 안 씀)**, 순수 함수. 새 판·`[호스트네임]` 판만 읽음. 옛 판·그 밖 = 부품 못 읽음(앱 붙여넣기면 "칸을 직접 적어 주세요", 시트 줄이면 시트 값 그대로). 조각마다 자신 없으면 `?` |
| V6 | 사양 6조각 규칙 = 시트 관례(§0-6) + `normalizeSlot` 통과. 맞는지 = 저장소 밖 읽기 전용 스크립트로 새 판 줄 전부를 P 와 칸별 비교, 칸마다 95% 이상 + 다른 것은 팀장이 보고 관례 확정(데이터실 진행 중). `parse_version` 을 올리면 다시 비교 |
| V7 ★ | 부품 글자 모양: D `Windows 11 Pro` 꼴 · E `인텔 코어 i5-10400 6코어 12스레드`(코드명은 틀릴 수 있어 안 넣음) · F 제조사+모델 · G `<제조사> nGB × n (총 nGB)` · H 실제 그래픽(가상 어댑터 뺌, 여럿이면 ` / `) · I 첫 디스크 `모델 (표기 용량)` · J 둘째 디스크부터(없으면 빈 글자 — 실측 다수와 같게 개발자가 확정) · P 6조각(`?` 없을 때만) · Q 원본 S/N 줄 그대로 · C `gubunFromLabel`(품목 알 때만). 시트 "새 줄만 채움" 규칙은 **M10·M11 로 바뀜** |
| V8 ★ | 시트 줄이 원본과 옆 칸이 다르면(사람이 옛 줄에 원본만 바꿔 붙인 경우) → 들여올 때 시트 값을 씀(M8) + "원본과 옆 칸 다름" 표시. 앱 붙여넣기 기록은 앱 값이 원본 |
| V9 | 기기 찾기: 자산번호 → IT재고 **노트북·데스크탑 탭**(앞뒤 공백·대소문자 무시). 다른 탭에만 = "노트북·데스크탑 아님", 없음 = "IT재고에 없음"(앱 DB 저장은 됨, IT재고 쓰기 없음). 원문 번호와 사람이 고친 번호가 다르면 노랑(저장은 됨) |
| V10 | 시리얼: 원본 `[시리얼 번호 (S/N)]` 줄 ↔ IT재고 시리얼, `serialKey`. 기본값 목록(`Default string`·`System Serial Number`·`To be filled by O.E.M.`·`Default`·`System`·`None`·`0` 등 — config 한 곳) = generic 회색·막지 않음 / 같음 ✓ / 한쪽이 다른 쪽을 품음(열쇠 5자 이상) = close 노랑 / IT재고 빔 = 회색 / **다름 = 빨강, 그 기기 IT재고 쓰기 전부 막음**(앱 DB 저장은 됨 — 기록은 남김) |
| V11 ★ | 오버홀 날짜 = 기록의 `overhaul_date`. 그 기기의 **가장 최근 기록**(날짜 → 같으면 나중에 만든 것)으로 판정. 시트 거울 전환기엔 그 기록이 시트 맨 아래 줄과 다르면 "IT재고 상세 사양은 다른 줄을 보여 줘요" 노랑(M12). 오늘보다 뒤 = "날짜 이상" |
| V12 | 들어온 날(기준일) = 가장 늦은 날: ① 반출 보고 회수일(자산번호 같음 또는 S/N 열쇠 같음) ② IT재고 비고 `yy.mm.dd … 회수` 토막 ③ 비고 마지막 출고 토막 `yy.mm.dd 업체`(회수 아님) ④ 자산 이력: 임대중 → 다른 곳 이동·'신규 등록'의 한국 날짜. 근거 이름도 보여 줌 |
| V13 | 판정: 오버홀일 **>** 기준일 = `done` · 같은 날 = `same_day`(노랑, 목록에 넣음) · **<** = `before`(목록에서 빼고 숫자만) · 기준일 모름 = `unknown_base`(확인 필요) · 날짜 없음 = `no_date` |
| V14 | **위치 적기 대상** = 노트북·데스크탑 중 지금 위치가 상품화준비중(오버홀대기·PM·G3 오버홀 …)·수리 류·빈칸이고 V13 이 done·same_day·unknown_base. **임대중·판매·폐기·이미 선반 = 대상 아님**. 임대중인데 done 이면 "확인 필요 — 재고는 임대중"에만. 비고에 오버홀일 **이상** 날짜의 회수 아닌 토막 = `reshipped`, 대상 아님(새 순수 함수 — stockRules 안 고침) |
| V15 | 위치는 사람이 적음. 저장 조건: `parseLocationStatus_(값, 품목, 비고).status === '상품화완료'`, 30자. 추천 칩 = 지금 IT재고에서 같은 구분·같은 품목 기기가 놓인 선반 많은 순 3개(시트 추가 읽기 0) |
| V16 | IT재고 쓰기 = 기기마다 `updateAssetInSheet(번호, {...방금 읽은 줄, specLabel?, location?}, 방금 읽은 줄)` **한 번**(B·J 만). 사양 ☑ 기본: done 기기이고 기록 사양이 IT재고 B 와 다를 때만. after = 기록 spec_label 을 조각마다 normalizeSlot → `planSpecEdit(B, after)` 통과값 |
| V17 | 이력: 위치 = '위치 수정'(함수가 남김) + `오버홀 사양 — 오버홀 끝 (오버홀 yy.mm.dd · 기준 회수 yy.mm.dd)`. 사양 = `specChangeMemo(…, '오버홀 사양')`. 앱 DB 기록에 `stock_spec_at`·`placed_location`·`placed_at`(참고) |
| V18 ★ | 스위치 = **M14**(셋). 처음: 들여오기 켬(앱 DB 만 씀), 거울·IT재고 쓰기 끔 → 사용자 확인 → 켜는 커밋은 사용자 승인 + integration-rules 후 검사 통과 뒤 |
| V19 ★ | 저장 흐름: 미리보기(쓰기 0) → [저장] → 서버가 원문 다시 나누기·읽기 + IT재고·시트 다시 읽기(각 1번) → 앱 DB 넣기(23505 = 이미 있음) → (거울 켬) 시트 쓰기 한 요청(새 줄 + 칸 채우기, M10·M11·M13) → (IT재고 켬·☑) 기기마다 B → 결과 표 → 다시 읽어 대조("저장 n · 시트 n · 빠진 것 0") |
| V20 | IT재고는 한 번에 30대까지, 12대 넘으면 기기 사이 3초, 429 면 남은 기기 멈추고 "1분 뒤 다시". 남은 시간 30초 미만이면 멈춤 |
| V21 | 로그 `[overhaul-spec]` + 단계·건수·code 만(자산번호·시리얼·원문·작업자 이름 없음) |
| V22 | 로그인 붙일 때 같이 막을 곳: `/overhaul`·`app/overhaul/actions.ts` |

## 5. 화면 흐름

### PC (작업대)
1. 기기에서 수집 스크립트 → 출력을 복사(여러 대면 이어서).
2. 앱 `오버홀 사양` → 맨 위 **붙여넣기 칸** + 날짜(오늘) + 작업자(기억된 이름) → [읽기].
3. 미리보기 카드(조각마다): 자산번호(고칠 수 있음)·IT재고 찾기·시리얼 결과·사양 6조각(`?` 빨강 — 칸에 적기)·부품 요약(✎ 펼치기)·POWER/케이스(선택)·판정("반출 12-02 보고 → 오늘 = 오버홀 끝")·`☑ IT재고 사양도 바꾸기`(done 이고 다를 때 기본 ☑)·같은 날 기록 있음 표시.
4. [저장 (n대)] → 결과 표(앱 저장·시트 거울·IT재고 사양 — 됨/안 함·이유). 거울·재고 스위치가 꺼져 있으면 "앱에만 저장했어요(시트·IT재고는 아직 안 씀)" 띠.
5. 아래 칩 `위치 적기 n` `사양 다름 n` `확인 필요 n` `최근 기록` + 회색 "오버홀 기다림 n" · 시트 상태 줄("오버홀 시트: 들여올 줄 n · 시트에 아직 못 적은 기록 n [🔁 다시 적기]").
6. **위치 적기**: 기기마다 선반 입력칸 + 추천 칩 → `[선택한 것 저장]`.
7. 처음 한 번: `📥 시트 기록 들여오기 (약 1,050줄)`(Q5) — 300줄씩 이어서, 진행 숫자.

### 핸드폰 (창고, ≤640px)
1. 메뉴 `오버홀 사양` → 기본 칩 `위치 적기`(붙여넣기 칸은 접힘 — `＋ 원본 붙여넣기` 눌러야 펼침).
2. 카드(`m-cards`): 제목 자산번호 · 배지 판정 · 모델·구분 · 흐린 줄 "오버홀 12-09 · 반출 12-02" · 시리얼 표시.
3. 선반 입력칸(16px) + 추천 칩 3개 → `[저장]`(그 기기만).
4. 저장되면 카드가 "C2 에 넣음 ✓"로 바뀌고 목록에서 빠짐(다시 읽기 없이 결과로만).

## 6. 작업 분해 (파일이 겹치지 않게)
| 누가 | 할 일 | 파일 |
|---|---|---|
| **db-schema** (정규화) — **진행 중인 일과 이어서** | 지금 하는 `config.ts`(칸 지도·머리줄·기본값 시리얼 목록)에 **M14 스위치 셋·시트 칸 ↔ 기록 칸 표(§3-2)·쓸 수 있는 칸 목록(M10·M11)** 더함 + 6조각 관례 실측(계속). **새로**: §3-1 초안 → `supabase/overhaul_specs_schema.sql` 다듬기 + 표 이름 상수 두 줄 | `lib/overhaulSpec/config.ts` · `supabase/overhaul_specs_schema.sql` · `lib/supabase/server.ts`(끝에 두 줄만) |
| **sql-review** (방화벽) | 위 SQL — 사용자에게 건네기 전 | — |
| **developer A** (순수, Node 시험 저장소 밖) | 조각 나누기(M3), 원본 → 부품, 부품 → 6조각·글자, 시리얼·기준일·판정·위치 검사·다시 나감, **거울 계획**(기록 + 시트 줄 지금 값 + mirror_written → 쓸 칸·새 줄 배열·충돌, 지문 계산 입력 정리) | `lib/overhaulSpec/paste.ts` · `parse.ts` · `summary.ts` · `judge.ts` · `mirrorPlan.ts` · `types.ts` |
| **developer B** (서버, server-only) | 앱 DB 읽기·쓰기(`store.ts` 한 곳)·원문(`rawStore.ts` 한 곳), 시트 읽기·들여오기·되받기(`sheetSource.ts`), 시트 거울 쓰기(`sheetMirror.ts` — M10·M11·M13), IT재고 쓰기(`apply.ts`), 판 조립(`source.ts` — 반출 보고·자산 이력·IT재고), 액션·page, 사양 메모 옮기기 | `lib/overhaulSpec/store.ts` · `rawStore.ts` · `sheetSource.ts` · `sheetMirror.ts` · `apply.ts` · `source.ts` · `app/overhaul/actions.ts` · `app/overhaul/page.tsx` · `lib/inventory/specMemo.ts`(새) · `app/actions.ts`(import 2줄만) |
| **ui-designer** (고화질) | 붙여넣기 칸·미리보기 카드·결과 표·위치 적기(PC 표·핸드폰 카드)·최근 기록·시트 상태 줄·들여오기 진행·취소 창, CSS `.oh-*`(PC 는 핸드폰 블록 **앞**, 핸드폰은 블록 끝), 메뉴 한 줄 | `components/overhaul/OverhaulPage.tsx` · `OverhaulPasteBox.tsx` · `OverhaulPreviewList.tsx` · `OverhaulPlaceList.tsx` · `OverhaulRecords.tsx` · `OverhaulSheetStatus.tsx` · `app/globals.css` · `components/Shell.tsx` |
| **팀장** | 설명서 `overhaul` + ORDER, 업데이트 기록, CLAUDE.md 새 절, Vercel 환경값 `GOOGLE_OVERHAUL_SPEC_SHEET_ID`(Production) + `.env.local`, SQL 을 사용자에게 건넴 | `lib/manual/docs/overhaul.ts` · `lib/manual/index.ts` · `lib/releases.ts` · `CLAUDE.md` |
| **integration-rules** (연동희) | **구현 전**: §8 / **구현 후**: diff(특히 `sheetMirror.ts`·`apply.ts`) — 실패면 거울·재고 스위치 켜는 커밋 안 함 | — |
| **qa-checker** (이상무) | tsc·build·범위·핸드폰 390 / PC 1920·1280·비밀값(시트 ID·키 grep)·스위치 기본값·원문이 응답·로그에 없는지(`raw_text` 를 select 하는 곳이 rawStore.ts 뿐인지) | — |
| **deploy-check** (안정빈) | 배포 전후 — 커밋 diff 에 시트 ID·실제 자산번호·시리얼·직원 이름 없는지 | — |

- **안 고칠 파일**: `lib/inventory/sheets.ts`·`sheetCellPlan.ts`·`formulaFill.ts`·`status.ts`·`specLabel.ts`·`gubunRule.ts`·`lib/withdrawal/*`·ITAS(`lib/itas/*`·`app/itas/*`·`components/itas/*`)·다른 작업이 고치는 파일.
- 주의: `app/globals.css`·`lib/supabase/server.ts` 는 지금 ITAS 작업이 커밋 안 한 변경이 있음 → 덩어리만 더하고 다른 줄 안 건드림(팀장이 커밋 나눌 때 확인).
- 순서: config + SQL(db-schema → sql-review → 사용자 실행) → A·B·ui 동시(§3-3 모양 기준) → integration-rules 후 검사 → qa → ① 배포(거울·재고 끔) → 사용자 확인·옛 기록 들여오기 → ② 켜는 커밋(integration-rules 한 번 더) → deploy-check.

## 7. 위험 · 팀장이 알 것
- R1 **전환기 이중 입력**: 같은 측정을 앱과 시트 둘 다에 붙이면 → 앱 DB 는 하나로 합침(M7), 시트에는 줄이 둘 생길 수 있음(앱 거울 새 줄 + 사람 줄 — 거울 직전 같은 기기·날짜·지문 줄이 이미 있으면 안 붙이지만, 사람이 나중에 붙이면 막을 수 없음). IT재고 O~Y 값은 둘 다 같아서 해는 작음 → Q6 로 "앱에만" 안내.
- R2 IMPORTRANGE 반영 지연(보통 몇 분) → 거울 직후 IT재고 O~Y 는 아직 옛 값일 수 있음 — 화면 안내. 대조는 오버홀 시트 칸으로만.
- R3 조립PC 는 시리얼로 기기를 확인 못 함 → 자산번호를 잘못 적어도 못 잡음. 보완: 원문 번호(컴퓨터 이름)와 사람이 고친 번호가 다르면 노랑(V9).
- R4 사람이 시트의 옛 줄에 새 원본을 덮어 붙이면 그 줄 지문이 바뀌어 **새 기록으로 들어오고, 옛 기록도 앱에 남음**(오히려 이력이 보존됨). 그 줄의 옆 칸이 옛 값이면 거울은 안 고침(M11 — 앱이 쓴 값이 아니라서) → "시트 옆 칸이 옛 값" 표시.
- R5 시트 날짜가 글자라 연도 오타 가능 → 오늘 뒤 날짜는 "날짜 이상", 그 밖 오타는 그대로 들어옴(같은 기기 판정이 틀어질 수 있음 — 위치는 사람이 적음).
- R6 사양 관례가 예전 사람 값끼리도 달랐음 → 앱 값이 같은 기기 예전 값과 달라 "사양 다름"이 뜰 수 있음. 사양 ☑ 기본은 done 기기만.
- R7 시트 약 1MB(원문 포함)를 판을 열 때마다 읽음 — 서버에서만. 처음 들여오기 뒤에는 모르는 줄만 앱 DB 에 씀. 3,000줄 넘으면 "최근 n줄만" 후보. Supabase 전송량: 판 읽기는 필요한 칸·후보 번호만, 지문 목록(약 1,050 × 64자)은 들여오기 때만.
- R8 두 사람이 동시에 [저장] → 앱 DB 는 열쇠 유일(23505 = 이미 있음), 시트 새 줄은 차지(M13), IT재고는 before 검사.
- R9 거울 응답을 못 받은 채 끝나면 'writing' 으로 남음 → 5분 뒤 다시 읽어 지문 줄이 있으면 done(두 줄 방지). 시트를 사람이 그 사이 정렬하면 줄 번호가 틀어지지만 지문으로 다시 찾음.
- R10 IT재고 B 가 6조각이 아닌 기기(맥 등) → 사양 ☑ 기본 ☐.
- R11 원문 표가 따로라 원문을 화면에서 볼 길이 없음(이번엔 일부러) — 시트를 끊은 뒤 원문이 필요하면 SQL Editor 또는 나중에 "원문 보기"(잠금 화면) 따로.
- R12 SQL 전에 배포되면 표 없음 → "SQL 먼저" 띠, 미리보기만(저장·들여오기 막음).

## 8. 연동 규칙 기준 — integration-rules '전' 검사 요약 (구현 전에 이것으로 보고, 구현 후 diff 를 이것과 대조)

**A. 오버홀 시트 거울 쓰기 (`lib/overhaulSpec/sheetMirror.ts` 한 곳 — 계획은 순수 `mirrorPlan.ts`)**
1. 시트 ID 는 `process.env.GOOGLE_OVERHAUL_SPEC_SHEET_ID` 만 — 상수·로그·응답·에러 문구에 없음. 없거나 `OVERHAUL_SHEET_MIRROR=false` 면 **시트 쓰기 호출 0**(서버가 확인).
2. 쓰기 직전 같은 요청에서 탭을 다시 읽고(1회) **머리줄 A1~S1 확인**(V4) — 다르면 아무것도 안 씀.
3. **새 줄**(M10): 마지막 값 있는 줄 바로 아래부터, 같은 읽기에서 그 줄들이 A~S 전부 빈 것을 확인한 자리에만. 쓰는 칸 = A·B·C·D~J·K·L·M·N·P·Q(O·R·S 는 비움). 격자가 모자라면 `appendDimension` 만(끝에 줄 더하기). **`values.append`·`insertDimension`(중간 넣기)·`deleteDimension`·정렬·서식·탭 조작 금지.**
4. 새 줄 전에 같은 읽기에서 **같은 기기·같은 날·같은 원문 지문 줄**을 찾아 있으면 새 줄 대신 연결(두 줄 방지). 차지(M13): `mirror_state` pending/오래된 writing → writing 조건부 update 를 이긴 실행만 씀.
5. **이미 있는 줄**(M11): 칸마다 지금 빈 칸이거나 `mirror_written` 의 그 칸 값과 글자까지 같을 때만. 그 줄의 N·O·R·S 는 절대 안 씀. 사람이 다른 글자를 적은 칸 = conflict(칸 이름만 기록, 값 안 남김).
6. `values.batchUpdate` **RAW**(원문이 `=` 로 시작해도 수식이 안 됨), 칸마다 또는 새 줄 하나를 범위로 지정, 요청 1번. A 날짜 = `yyyy. m. d` 글자(한국 날짜 — `Intl` Asia/Seoul).
7. 쓴 뒤에만 `sheet_fingerprint`·`mirror_written`·`mirror_state='done'`(내 차지 값일 때만). 실패 = 'error'(code), 응답 모름 = 'writing' 유지 → 다음 실행이 다시 읽어 판단(R9). **응답을 못 받았다고 바로 다시 붙이지 않음.**
8. 들여오기·되받기(시트 → 앱 DB)는 시트에 쓰지 않음. 되받기는 앱 칸이 빈 것만(M9).

**B. IT재고 쓰기 (`lib/overhaulSpec/apply.ts` 한 곳 — 1차와 같음)**
1. `updateAssetInSheet(번호, {...row, specLabel?, location?}, row)` 만 — row = 같은 요청에서 방금 `listAllAssets` 로 읽은 줄. `sheets.ts`·`sheetCellPlan.ts`·`formulaFill.ts` 수정 0.
2. 노트북·데스크탑만. 지금 위치 임대중·판매·폐기면 안 씀. 위치는 서버가 V15 로 다시 검사(임대중 금지).
3. 시리얼 `different`·`reshipped`·그 품목 탭 읽기 실패 기기는 안 씀.
4. 사양 after 는 서버가 앱 DB 기록에서 다시 만듦(조각마다 normalizeSlot) → `planSpecEdit` ok 일 때만, `spec_label` '' 이면 안 씀.
5. `SheetWriteRefused` = 그 기기 "안 함 + 이유"(됨으로 안 적음), 429 면 남은 기기 멈춤, 12대 넘으면 3초씩.
6. `OVERHAUL_STOCK_WRITE=false` 면 IT재고 쓰기 호출 0.

**C. 읽기·한도·전송량**
1. page 에서 시트·DB 안 읽음, revalidatePath 없음, 자동 새로 고침 없음, 시트 읽은 결과 캐시 없음.
2. 요청당 시트 1회 + IT재고 batchGet 1회(+ 기기마다 updateAssetInSheet 의 줄 읽기 1회). 반복문 안 시트 읽기 추가 금지(`getAssetFromSheets` 금지).
3. IT재고 못 읽은 탭을 빈 목록으로 보지 않음.
4. Supabase select 는 필요한 칸만. `raw_text` 는 `rawStore.ts` 에서만, `mirror_written` 은 거울 실행 때만. asset_movements 는 후보 번호 `.in` 만.

**D. 비밀·개인정보**
1. 원문은 브라우저로 안 감(미리보기·판·결과 응답 전부), 로그·오류 문구·`mirror_note` 에 원문·자산번호·시리얼·작업자 이름 없음(code·칸 이름·건수만).
2. 설명서·주석·시험 자료 예시는 가짜(A0000·OO상사·홍길동·S/N `ABC0000000`).

**E. 구현 후 검사 순서**: diff 에서 A1~A8·B1~B6·C·D 줄마다 → 스위치 끈 배포 화면에서 미리보기·앱 저장·들여오기만 확인(시트·IT재고 쓰기 0 — 시트 수정 시각이 안 바뀌는지) → 사용자 승인 → 켜는 커밋 diff → 첫 거울은 **기록 1건**(새 줄 1줄)·첫 위치 적기 **1대**로 시험(팀장이 시트·IT재고 칸을 눈으로 확인, 몇 분 뒤 IT재고 O~Y 가 새 줄을 보는지).

## 9. 하지 않을 것 (범위 밖)
- IT재고 O~Y(상세 사양) 직접 쓰기·수식 고치기, IT재고 `오버홀상세사양` 탭 건드리기.
- 시트 줄 중간 넣기·지우기·정렬·탭 이름, 이미 있는 줄의 N·O·R·S, 사람이 적은 칸 고치기.
- `반출기기사양`·`유지보수업체`·`직원PC`·`디쉐어수거 장비` 탭.
- AI 판독, 원문 보기 화면, 저장된 기록 자산번호 고치기(취소 후 다시).
- 시트에 프로그램 심기·정해진 위치로 자동 이동.
- IT재고 시리얼 채우기·고치기, 비고 꼬리 쓰기, 품목 바꾸기, 모니터·빔·주변기기, 임대중 기기 사양 바꾸기.
- 시리얼 다른 기기 "그래도 반영" 체크.
- 자산 상세·IT 재고 리스트가 앱 DB 오버홀 기록을 보여 주기(= 시트 끊기 단계 §12).
- 홈 카드·카톡 알림·오버홀 통계·`asset_overhaul_records`.
- 로그인.

## 10. 크기
**큰 일**. 1차보다 커짐(앱 DB·붙여넣기·들여오기·거울).
- ① SQL + 붙여넣기·앱 저장·들여오기·판정·위치 목록(거울·재고 끔): 개발 2명·디자인 1명 동시로 약 1.5~2일. 불확실 = 6조각 관례(V6)·조각 나누기 실제 출력.
- ② 거울·IT재고 쓰기 켬 + integration-rules 전후: 약 반나절.

## 11. 사용자가 할 일
1. Q5·Q6 답(추천대로면 "추천대로").
2. SQL 한 번 실행(검사 통과한 것을 팀장이 건넴 — Supabase SQL Editor).
3. Vercel 환경값 `GOOGLE_OVERHAUL_SPEC_SHEET_ID` 를 팀장이 넣어도 되는지 허락.
4. 시트 탭 이름·칸 순서 바꾸지 않기(끊기 전까지).
5. ① 배포 뒤 몇 대를 앱에 붙여 넣어 부품·사양·판정이 맞는지 보기 → 맞으면 "켜 줘"(②).

## 12. 나중에 "시트 끊기" 순서 (이번엔 하지 않음 — 적어 두기만)
전제: 앱 DB 에 옛 기록까지 다 있고(Q5), 거울 못 적은 기록 0, 직원들이 앱에만 붙임(Q6).
1. **IT재고 상세 사양을 앱에서 보게 하기**(따로 작업): 자산 상세(`components/AssetDetailModal.tsx`)·`getAssetSpec` 등이 지금 IT재고 시트 O~Y(오버홀날짜·담당자·OS…케이스)를 읽는 자리를 → 앱 DB 그 기기 **가장 최근 기록**(`it_overhaul_specs`, 날짜 → 만든 순)으로 바꿈. 읽기 함수 하나(`lib/overhaulSpec/latest.ts` 같은)를 만들어 여러 화면이 같이 씀. 영업웹 재고 창구는 원래 오버홀 상세를 안 보내므로 영향 없음.
2. 직원 안내: 시트 '오버홀사양'에 붙이지 말 것(앱만).
3. `OVERHAUL_SHEET_IMPORT=false`·`OVERHAUL_SHEET_MIRROR=false` 커밋·배포 → 앱은 시트를 읽지도 쓰지도 않음. 환경값 `GOOGLE_OVERHAUL_SPEC_SHEET_ID` 는 그 뒤 지워도 됨(없으면 둘 다 저절로 꺼짐).
4. 이때부터 IT재고 시트 O~Y 는 **마지막 거울 값에서 멈춤**(IMPORTRANGE 는 그대로 남아 옛 값을 보여 줌) → 시트를 보는 다른 사람에게 "상세 사양은 앱에서"라고 알림. IT재고 시트의 O 수식·`오버홀상세사양` 탭을 지울지는 IT재고 시트 담당이 정함(앱은 안 건드림).
   **IT재고 자체가 앱으로 오기 전까지 시트에서도 상세 사양을 계속 봐야 하면 3·4를 미루고 거울을 켜 둔 채로 둘 것**(1·2만 먼저).
5. 코드 정리(선택): `sheetSource.ts`·`sheetMirror.ts`·`mirrorPlan.ts` 와 스위치 지우기. 표 칸 `sheet_fingerprint`·`mirror_*` 는 남겨도 됨(지울 때는 db-schema → sql-review).
6. IT재고 B·J 쓰기(사양·위치)는 **IT재고가 앱으로 올 때** 그쪽 설계에서 바뀜(이 기능의 `apply.ts` 한 곳만 바꾸면 되게 둠).
