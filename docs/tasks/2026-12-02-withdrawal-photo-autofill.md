[기획실 도면우]

# 반출 보고 · 사진으로 기기 채우기 (확인서 없이 쓰기) — 설계안 (2026-12-02)

사용자 요청: "예전 확인서 없는것들에서 확인서 없이 쓰게 해야하는데 반출되는게 많아서 일일이 하나씩 쓰는게 힘들어서 이러건 사진 올리면 자산번호에 맞춰서 자동으로 들어갔으면 좋겠어"
= 영업 확인서가 없는 회수는 `확인서 없이 쓰기`로 쓰는데, 기기가 많아 한 대씩 자산번호 적고 임대리스트 기록 고르기가 힘듦 → 사진(라벨)을 올리면 자산번호를 읽어 기기 카드가 저절로 채워지고, 확실한 건 임대리스트 기록까지 저절로 이어졌으면.

크기: **큰 일**(중간에 가까움) — 새 API 1개 + 기존 API 2개 넓힘 + OCR 한도 + 순수 규칙 파일 + 2500줄 화면 연결. 개발 3명 동시(파일 안 겹침), 하루 안팎.
외부 쓰기: **없음**(시트·네이버·카톡 쓰는 코드 변경 0 — Claude 판독·works 는 읽기). 새 SQL: **없음**(`it_ocr_usage` 는 ①에서 이미 만듦 — 아직 아무도 안 씀).
→ integration-rules·sql-review 불필요. 대신 qa-checker 가 카톡·재고 길 diff 0 을 확인(§7-QA).
원래 계획 ②-가(OCR, 설계 `docs/tasks/2026-11-30-it-withdrawal-report.md` W16·W17·§5-6)의 일부를 사용자 흐름에 맞춰 당겨 옴. 다르게 정한 것은 §0-2 표.

---

## 쉬운 말 요약 (사용자에게 보여 줄 한 쪽)

**무엇이 바뀌나요** (`확인서 없이 쓰기`에서만)
- 사진 칸에 **`🔢 사진 글자 읽기 켬`** 칩이 생겨요(처음엔 켜져 있고, 이 핸드폰이 기억해요).
- 켜 둔 채 `📷 찍기`·`🖼 앨범에서 고르기`로 라벨 사진을 올리면, 앱이 사진마다 **자산번호·S/N·모델명**을 읽어 **기기 카드를 저절로** 만들어요.
  - 한 사진에 여러 대가 찍혀 있어도 읽어요(그래도 한 대씩 찍으면 가장 정확해요).
  - 같은 기기를 두 번 찍어도 카드는 하나예요. 이미 적어 둔 기기면 새 카드를 안 만들어요.
- 다 읽으면 임대리스트에서 **한 번에** 찾아요. **확실한 것만 저절로 이어요**(`✅ 사진으로 저절로 이었어요`) — 나머지는 지금처럼 `이 기록이 맞아요`를 눌러요.
- 이은 기록에서 업체·상호·지역이 비어 있으면 채워 둬요(고쳐도 돼요).
- 사진마다 결과 표시: `A0001` / `2대` / `번호 없음` / `종이` / `⚠ 못 읽음 → 다시 읽기`.

**지켜지는 것**
- 저절로 이은 것도 **보낼 때 서버가 임대리스트를 한 번 더 읽어 확인**해요(지금과 같아요).
- 사람이 적은 칸은 사진 값으로 **덮어쓰지 않아요**(빈 칸만 채우고, 다르면 알려만 줘요).
- 카톡 글·IT재고 반영은 **지금과 똑같아요.**
- 사진 읽기는 비용이 들어서 **하루 300장까지**(넘으면 그날은 손으로), 보고 하나에 60번까지 읽어요.
- 영업 확인서를 고른 회수(체크표)는 이번엔 그대로예요.

---

## 사용자 답 (받으면 여기 적음 — 아래 표보다 우선)

| Q | 답 | 반영 |
|---|---|---|
| Q1 저절로 잇기 기준 | **확실할 때만 저절로**(추천안) | L8~L11 그대로 |
| Q2 올리면 바로 읽기 vs 단추 | **단추로 올린 사진만 읽기**(추천안 아님) | **L2'**(아래) — L2 의 켬/끔 칩 없앰 |
| Q3 하루 한도 범위 | **반출 사진만 하루 300장**(추천안) | L13·L14 그대로 |
| Q4 확인서 체크표에도 | **이번엔 확인서 없이 쓰기만**(추천안) | L1·§10 그대로 |

**L2'(Q2 답 — L2·§6 의 칩·`🔎 안 읽은 사진 읽기`보다 우선)**
- 사진 칸에 **`🔢 사진으로 기기 채우기`** 단추를 따로 둠(flow `'none'` 일 때만 보임 — 확인서를 고르는 중·확인서 흐름엔 없음). 누르면 사진 고르기(여러 장, 핸드폰은 OS 가 찍기/앨범을 고르게 — `accept="image/*" multiple`, capture 안 붙임).
  그 단추로 고른 사진만 `read:true` 로 올림(L3 — 올리는 요청 안에서 읽음). 이 사진도 보고 사진(앨범)에 들어감(40장 한도 같이 셈) — 단추 옆 안내 한 줄.
- 기존 `📷 찍기`·`🖼 앨범에서 고르기`·붙여넣기·끌어다 놓기 = **지금처럼 올리기만**(판독 호출 0). 켬/끔 칩·localStorage `withdrawal-photo-read` 없음.
- 다시 읽기(L4 `/api/withdrawal/ocr`)는 **읽으려고 올린 사진**(photoReads 에 줄이 있는 사진) 중 못 읽음·한도·끊김(결과 못 받음)만. `🔎 안 읽은 사진 n장 읽기` 없음(보통 사진은 읽을 대상이 아님).
- 읽기 결과 상자(PhotoReadBox)는 읽으려고 올린 사진이 1장 이상일 때만 보임. 사진 딱지도 그 사진에만.

## 0-1. 결정 표 (위가 우선)

| # | 결정 | 상태 | 이유 |
|---|---|---|---|
| **L1** | 범위 = **flow `'none'`(확인서 없이 쓰기)의 기기 카드만**. 확인서 체크표(flow `'confirm'`)·확인서 밖 기기 카드는 이번에 안 바꿈 | 추천(**Q4**) | 사용자 요청이 "확인서 없는 것들". 체크표는 이미 줄에 번호가 있어 덜 힘듦. 2500줄 화면에서 확인서 흐름 회귀 위험을 0 으로 |
| **L2** | ~~폐기 — 사용자 Q2 답으로 L2' 가 대신함(칩 없음, 단추로 고른 사진만)~~ **올리면 바로 읽음**: 사진 칸 `🔢 사진 글자 읽기 켬/끔` 칩(기본 켬, localStorage `withdrawal-photo-read`). 켬이면 `📷 찍기`·`🖼 앨범`·붙여넣기 모두 올리면서 읽음. 끔이면 지금처럼 올리기만 | 추천(**Q2**) | 사용자 말 "사진 올리면 … 자동으로". 라벨 아닌 사진(전경·본체)은 "번호 없음"으로 조용히 끝남 — 장당 비용이 작아 따로 고르게 하는 수고가 더 큼 |
| **L3** | **올리는 요청 안에서 읽음**: `POST /api/withdrawal/photo {id, base64, read:true}` → 서버가 저장한 **바로 그 JPEG** 를 판독 → `{ok, photo, read}`. 사진을 핸드폰에서 한 번만 보냄, 저장소에서 다시 내려받지 않음 | 추천 | W16 은 "화면은 경로만, 서버가 저장소에서 읽음" — 그러면 장마다 저장소 내려받기(우리 Supabase 전송량, 장당 0.3~0.6MB) 또는 핸드폰이 두 번 보냄. 같은 바이트를 저장 직후 읽으니 "아무 그림이나 안 받음"(보고 폴더에 저장되는 사진만)은 그대로 |
| **L4** | **다시 읽기**만 경로로: 새 `POST /api/withdrawal/ocr {id, path}`(한 장) — 서버가 저장소에서 그 사진을 내려받아 판독. 못 읽은 사진·되살린 뒤 안 읽은 사진·칩을 늦게 켠 경우만(누를 때만) | 추천 | 드물게만 내려받음(전송량) |
| **L5** | 새 판독 함수 `lib/ocr.ts extractWithdrawalLabels(base64)` — **기존 함수·문구는 손대지 않고 추가만**. 한 사진에 기기 **최대 10대**, 기기마다 자산번호·S/N·모델·제조사·품목·`assetSure`·`serialSure`, 사진 종류 `label`/`paper`/`other` | 확정 | 기존 `extractSaleInfoFromImage` 는 기기 하나만 돌려줌. 판매·실재고·입고 OCR 회귀 0 |
| **L6** | 자산번호는 꼴 검사 통과만: `lib/receivingScan.ts normalizeScannedAssetId(raw, isLikelyAssetId)`(`a-0001`→`A0001`, 위치 라벨 `A3` 버림). S/N 은 원문 60자, 모델 100자 | 확정 | 입고 사진 스캔·실재고와 같은 기준(이미 실측된 규칙) |
| **L7** | **카드 넣기**(순수 `lib/withdrawal/photoPlace.ts`): 사진 기기마다 위에서부터 — ① 지금 카드 중 같은 자산번호 또는 같은 S/N 열쇠(serialKey) → **새 카드 안 만듦**, 그 카드의 **빈 칸만** 채움(다르면 "사진 값 다름" 알림) ② 빈 카드(isBlankUnit — 처음 한 장)가 있으면 거기 ③ 새 카드 ④ 50대(WITHDRAWAL_MAX_UNITS) 차면 `noRoom`. 사진 기기 하나는 **처음 볼 때 한 번만** 넣음 — 사람이 그 카드를 지웠거나 번호를 고쳤어도 다시 안 만듦 | 확정 | 입고 스캔의 "같은 번호 한 번·이미 적힌 줄"과 같은 생각. 사람이 OCR 오타를 고친 카드가 다시 생기면 안 됨 |
| **L8** | **저절로 잇기 = 확실할 때만**(아래 6가지 **전부**) — 아니면 지금처럼 후보 + `이 기록이 맞아요`, 카드에 이유 한 줄 | 추천(**Q1**) | W6("눌러야 붙음")을 사진 카드에만 좁게 바꿈 |
| | ① 사진에서 만든 카드이고 사람이 그 뒤 번호 칸을 안 고침, 아직 기록 없음·"임대리스트에 없는 기기" 체크 안 함 | | 손으로 친 카드는 W6 그대로(치는 중 앞 글자로 잘못 붙는 일 방지) |
| | ② 고를 수 있는(데스크탑·노트북·모니터) 기록 중 **"살아 있는" 기록이 딱 1건** — 살아 있음 = 임대중, 또는 종료일이 오늘 기준 30일 안 | | 계약 종료 회수는 works 가 먼저 '임대종료'로 바꿨을 수 있음. 30일 넘게 끝난 것만 있으면 교체로 가져온 옛 기기일 수 있음(P22 `staleRentalNotice` 와 같은 30일) |
| | ③ 그 기록을 **자산번호 같음**(사진 `assetSure`) 또는 **S/N 정확히 같음**(사진 `serialSure`)으로 찾음 — S/N 표기 차이(serialKey)로만 찾은 건 안 함 | | 흐리게 읽은 글자·느슨한 맞춤은 사람이 봄 |
| | ④ 카드의 다른 번호도 기록과 안 어긋남(`checkUnitAgainstRecord` = null) | | 사진에 자산번호·S/N 둘 다 있으면 둘 다 맞아야 |
| | ⑤ 같은 기록을 이 보고의 다른 카드가 안 씀 | | 중복 |
| | ⑥ **업체가 기준 업체와 같음** — 기준 = 업체 칸(상호 전체 → 업체명) → 이미 이은 기록들의 과반 업체 → 이번 묶음 확실한 후보의 과반 업체. 기준을 못 정하면(반반) 이번 묶음은 하나도 안 이음 | | 한 보고 = 한 업체 회수(W2). 오독이 우연히 다른 업체의 실제 번호가 되는 사고를 막는 가장 강한 장치 |
| **L9** | 저절로 이을 때 카드의 **빈** 자산번호·S/N·모델은 기록 값으로 채움(W6 의 "한 번 더 확인" 창 **없이** — 20대면 창 20번). 사진에서 짐작한 품목은 기록 품목으로 조용히 바꿈(사람이 칩으로 고른 품목이 기록과 다르면 안 이음 — 이유 `category`). 카드 머리 `✅ 사진으로 저절로 이었어요 · 자산번호 같음 · 임대중 1건` + `다시 고르기`(지금 단추) | 추천(**Q1**) | 확실 기준이 강해 기록 값이 맞을 가능성이 높음. 카톡에 S/N 이 빠지지 않게 |
| **L10** | 업체가 섞이면 기기 칸 위 노란 상자: "업체 2곳 — OO상사 18대 · △△물산 2대. 한 보고는 한 업체 회수예요" + 다른 업체 카드에 업체 딱지, 그 카드는 저절로 안 이음("업체가 달라서 저절로 안 이었어요 — 맞으면 눌러 주세요"). **보내기는 안 막음**(지점·본사 이름 차이 등) | 추천 | 확인서 흐름의 `companyMismatch` 노란 알림과 같은 정도 |
| **L11** | OCR 오타 고치기 제안: 사진 카드가 S/N 정확히 같음으로 기록을 찾았는데 자산번호만 다르고 그 차이가 헷갈리는 글자뿐(O↔0, I·L↔1, S↔5, B↔8, Z↔2)이면 후보 아래 `사진 글자 A0O01 → 기록 A0001 로 고치고 잇기`. 저절로는 안 함 | 추천 | 오독의 대부분. 지금은 고르면 ⚠ → 손으로 고침(2번) → 1번 |
| **L12** | **임대리스트 묶어서 찾기**: 사진 카드는 칸마다 0.45초 찾기를 **안 부르고**, 읽기 대기열이 비면(올리는 중·읽는 중 0) 0.45초 뒤 **아직 안 찾은 사진 카드만 묶어 1번** `POST /api/withdrawal/lookup {items:[…]}`(최대 50). **되살리기(새로 고침)도 기기마다 N번 → 묶어서 1번**. 손으로 친 카드·사진 카드를 사람이 고친 뒤는 지금처럼 하나씩 | 확정 | 「속도」·전송량. 지금 되살리기가 기기 수만큼 부름(20대 = 20번) |
| **L13** | **OCR 한도(반출 읽기만)**: 새 `lib/ocrGuard.ts` — 부르기 **전** `it_ocr_usage` 에 `{feature:'withdrawal', ref:<보고 id>}` 한 줄 → 오늘(한국 0시~) 줄 수 > `OCR_DAILY_LIMIT`(환경값, 기본 300) 또는 그 보고 줄 수 > 60 이면 안 읽음("오늘 사진 읽기 한도 — 손으로 적어 주세요"). 표 오류는 **읽기 안 함**(사진 올리기는 성공). 기존 `/api/ocr-image`·`ocrPrepPhoto`·글 붙여넣기 판독은 **안 건드림** | 추천(**Q3**) | W17 은 "모든 OCR 을 한 한도로" — 기존 4개 화면이 한도·표 오류에 걸리는 회귀 위험. 지금 열려 있는 `/api/ocr-image` 는 나빠지지 않음(그대로). 함수는 한 곳이라 나중에 기존 화면도 이 길로 묶기 쉬움 |
| **L14** | 보고당 60번 = 사진 40장 + 다시 읽기 20. 자동 다시 읽기 없음(비용 — 사람이 `다시 읽기`) | 확정 | W17 의 "보고당 12번"은 기기가 많은 이번 요청엔 너무 적음 |
| **L15** | 종이(확인서·서류) 사진 = `📄 종이` 표시만, **기기 카드 안 만듦**. 번호 없는 사진 = `번호 없음`(오류 아님) | 추천 | 종이는 "가져갈 것" 목록이지 "들어온 것"이 아님 + 손글씨 오독. 확인서 있는 회수는 체크표가 있음 |
| **L16** | 사진 지우기 → 그 사진 읽은 결과만 지움, **카드는 남김**(값은 이미 칸에). 카드 지우기 → 그 사진 기기는 다시 읽어도 다시 안 생김(L7) | 확정 | 사람이 한 일 우선 |
| **L17** | 보내기 막음: 사진 올리는/읽는 중, 묶어 찾는 중(지금 "찾는 중이에요" 문제와 같은 줄) | 확정 | 반쯤 채워진 채 보내지 않게 |
| **L18** | 저절로 이은 표시를 저장: 화면 draft 기기에 `autoLinked?: boolean` → 서버가 `match.via = 'photo_auto'`(jsonb, SQL 없음). 상세에 "사진으로 저절로 이은 임대리스트 기록". **서버 재확인(W7)은 그대로** — 표시는 믿지 않고 그냥 적음 | 추천 | 나중에 "왜 이 기록과 이어졌나"를 알 수 있게 |
| **L19** | 머리 칸 저절로 채우기: 저절로 이은 뒤 업체명·상호 전체·지역이 **비어 있으면** 기준 업체의 첫 기록 값으로(지금 `채우기` 단추와 같은 값), 순번은 이은 기록들의 순번이 **모두 같을 때만**. 칸 위 "사진으로 이은 기록에서 채웠어요" | 추천 | 사람이 적은 칸은 안 덮음(P15 와 같은 규칙) |
| **L20** | 사진 카드는 영업 확인서 찾기(ConfirmMatchBox, 칸마다 `/api/withdrawal/confirms`)를 **저절로 안 부름** — 사람이 그 카드 번호를 고치면 예전처럼 | 확정 | 확인서 없는 회수용 + 20대면 20번 |

## 0-2. 기존 결정과 다르게 정한 것 (왜)

| 기존 | 이번 | 왜 |
|---|---|---|
| W6 찾은 기록은 `이 기록이 맞아요`를 눌러야 붙음, 빈 칸 채울 때 한 번 더 확인 | **사진 카드만** L8 6조건을 다 맞으면 저절로 + 빈 칸은 확인 창 없이 채움(L9). 손으로 친 카드는 W6 그대로 | 대수가 많으면 누르기·확인 창이 가장 큰 수고. 조건을 아주 좁게 + 서버 재확인 유지 → **Q1 으로 사용자 확인** |
| W16 사진마다 `OCR` 체크, **기본 꺼짐** | 칩 하나, **기본 켬**(L2) | 사용자 말 그대로. 장당 비용 작음, 한도로 묶음 → **Q2** |
| W16 화면은 경로만, 서버가 저장소에서 읽음 / §5-6 `{id, paths[]}` 여러 장 | 올리는 요청 안에서 그 JPEG 를 바로 읽음(L3), 다시 읽기만 경로·**한 장씩**(L4) | 전송량(내려받기 0)·핸드폰 데이터(한 번만 보냄). 한 장씩이면 시간 초과·부분 실패가 단순 |
| W16 판독 문구에 IT 회수 확인서 포함 | 라벨만, 종이는 표시만(L15) | 이번 대상은 확인서 없는 회수 |
| W16 빈 칸만 채우고 다르면 "판독 제안" | 그대로(L7) + 오타 고치기 단추(L11) | |
| §5-6 `ocrMerge.ts`(칸마다 확신도 높은 값) | `photoPlace.ts` 가 기기 열쇠(자산번호·S/N 열쇠)로 묶음 | 여러 대·여러 장을 기기 단위로 다뤄야 해서 |
| W17 모든 OCR 하루 한도(300)·보고당 12번 | **반출 읽기만** 한도(L13), 보고당 60번(L14) | 기존 화면 회귀 0 → **Q3** |
| W5 찾기 = 기기마다 0.45초 뒤 1번 | 사진 카드·되살리기는 묶어서 1번(L12) | 20대 = 20번 → 1번 |

---

## 1. 목표와 쓰는 사람

- **한 줄 목표**: 확인서 없는 회수에서 라벨 사진을 올리면 기기 카드(자산번호·S/N·모델)가 저절로 만들어지고, 확실한 것은 임대리스트 기록까지 저절로 이어진다.
- **쓰는 사람**
  - 핸드폰(주로): 현장·창고에서 회수 기기를 한 대씩(또는 몇 대씩) 찍는 IT팀원. 카메라 앱으로 먼저 다 찍고 `🖼 앨범에서 고르기`로 한 번에 고르는 쓰임이 많을 것.
  - PC: 사무실에서 받은 라벨 사진을 끌어다 놓거나 붙여 넣어 예전 회수 건을 정리.

## 2. 다시 쓰는 것 · 넓히는 곳

| 무엇 | 파일:함수 | 어떻게 |
|---|---|---|
| 사진 올리기 | `app/api/withdrawal/photo/route.ts` POST(JSON 길) | **넓힘**: 본문 `read: true` 일 때만 저장 뒤 판독. 없으면 지금과 글자까지 같은 동작·응답. `maxDuration` 30 → 60 |
| 사진 올리기(화면) | `components/withdrawal/WithdrawalForm.tsx onFiles` | `read` 칸 하나 더 보내고 응답의 `read` 를 읽기 상태로 넘김(3장 동시는 그대로) |
| 판독 호출 | `lib/ocr.ts` 비공개 `callOcr`(모델·키 같음) | 새 export `extractWithdrawalLabels` 만 추가(기존 export 3개·문구 diff 0) |
| 자산번호 꼴 | `lib/receivingScan.ts normalizeScannedAssetId`, `lib/stocktake.ts isLikelyAssetId` | 그대로 import(둘 다 import 없는 순수) |
| 기록 찾기 | `lib/withdrawal/rentalLookup.ts search`·`Reader`·`withCategory`·`sortCandidates` | **새 `lookupRentalMany(items)`** — 같은 판정을 묶어서. 기존 `lookupRental`·`readRentalRecordsByIds/BySeq` 그대로 |
| works 조건 읽기 | `lib/works/client.ts fetchWorksAssetsWhere` | 새 조건 2개(`assetCodesAnyIlike`·`serialsAnyIlike` — 여러 값 `or`), 기존 4개 그대로 |
| 찾기 API | `app/api/withdrawal/lookup/route.ts` | 본문에 `items` 가 있으면 묶음, 없으면 지금 그대로. `maxDuration` 30 → 60 |
| 맞춤 판정 | `lib/withdrawal/matchRules.ts checkUnitAgainstRecord·sameAssetId`, `serialKey.ts` | 그대로 |
| 오래된 임대 | `components/withdrawal/ui/RentalMatchBox.tsx staleRentalNotice` 의 30일 | 같은 30일을 L8② 에(값은 photoPlace 상수로, 같은 숫자임을 주석) |
| 기록 고르기 | `WithdrawalForm.tsx chooseRecord` | 사진에서 짐작한 품목은 비어 있는 것처럼(확인 창에 안 넣음) — 한 줄 고침 |
| 머리 칸 채우기 | `WithdrawalForm.tsx fillFromRecord` 계산 | L19 저절로 채우기가 같은 값 사용 |
| 보내기·재확인 | `app/withdrawal/actions.ts submitWithdrawalReport` 4번 | `via: u.autoLinked ? 'photo_auto' : 'direct'` 한 곳만. 재확인·카톡·재고 길 그대로 |
| 쓰던 칸 기억 | `components/withdrawal/draftStorage.ts` v2 선택 칸 방식 | 선택 칸 추가(옛 기억 그대로 읽힘) |
| 입고 스캔 선례 | `lib/receivingScan.ts applyPhotoScans` | 생각만 빌림(처음 볼 때 한 번·같은 번호 한 번·실패 사진은 번호·이유로). 파일은 안 고침 |

## 3. 데이터 설계

**새 표·칸·SQL 없음.** 우리 보안 모델(RLS 켜고 정책 없음 + anon·authenticated revoke)은 `it_ocr_usage`·`it_withdrawal_reports` 그대로.

### 3-1 `it_ocr_usage`(이미 있음 — `supabase/withdrawal_schema.sql` ②, 인덱스 `at desc`·`ref where ref<>''`)
- 판독 한 번 = 한 줄 `{feature:'withdrawal', ref:<보고 id>}`(id 보내지 말 것 — 428C9), 끝나면 그 줄 `ok` true/false(실패해도 무시). 값·그림·읽은 번호는 안 적음.
- 하루 수 = `at >= <오늘 한국 0시>` 줄 수(`count:'exact', head:true` — 행을 안 가져옴), 보고 수 = `ref = <id>` 줄 수.
- 표 없음(42P01/PGRST205)·그 밖 오류 → 읽기 안 함(사진은 저장됨) + 로그 code 만.

### 3-2 보고 줄 `units[].match`(jsonb)
- `via` 값에 `'photo_auto'` 추가(`'direct'|'confirm_seq'|'photo_auto'`). DB check 없음(모양 검사는 배열/객체만). 옛 보고는 그대로.

### 3-3 타입·API 모양 (`lib/withdrawal/types.ts` — developer A)
```
PhotoLabelDevice = { assetId, serial, model, maker, category: WithdrawalCategory|'', assetSure: boolean, serialSure: boolean }
PhotoReadResult  = { state:'done', kind:'label'|'paper'|'other', devices: PhotoLabelDevice[] }   // devices ≤ 10
                 | { state:'limit', message }   // 하루·보고 한도
                 | { state:'error', message }   // 판독 실패(다시 읽기)
                 | { state:'off',   message }   // 키 없음·표 오류
RentalLookupManyResult = { state:'many', results: RentalLookupResult[] /* items 와 같은 순서·길이 */ } | { state:'error', error }
```
- `POST /api/withdrawal/photo` JSON `{id, base64, mediaType?, read?: true}` → `{ok:true, photo, read?: PhotoReadResult}` (read 없으면 응답에도 없음).
- `POST /api/withdrawal/ocr` `{id, path}` → `{ok:true, path, read: PhotoReadResult}` | `{ok:false, error, saved?, missingTable?}`.
- `POST /api/withdrawal/lookup` `{items: {assetId?, serial?}[]}`(1~50) → `RentalLookupManyResult`. `{assetId?, serial?}` 단건 본문은 지금 그대로.
- `WithdrawalUnitDraft.autoLinked?: boolean`.
- 응답·로그에 키맨·전화 없음(W30 그대로), OCR 로그엔 HTTP 상태·`stop_reason`·글자 수만(번호 값 금지).

### 3-4 브라우저 기억(`draftStorage.ts` v2 선택 칸 — 없으면 기본값)
- `photoReads?: Record<경로, {state, kind?, devices?, message?}>`(≤ 40) — 새로 고쳐도 다시 읽지 않게(비용).
- `units[]`: `fromPhotos?: string[]`(사진 경로) · `autoLinked?: boolean` · `photoTyped?: boolean`(사진 카드 번호를 사람이 고침 → 저절로 잇기·묶음 찾기 제외) · `categoryGuessed?: boolean`.
- 사진 기기 "처음 봄" 판정 = 지금까지 `photoReads` 에 든 기기 열쇠 전체(따로 저장 안 함).

## 4. 규칙 (순수 — `lib/withdrawal/photoPlace.ts`, import 는 같은 폴더 순수 파일·타입만, Node 24 로 바로 시험)

```
deviceKeyOf(d)            → 'A:'+자산번호(대문자) | 'S:'+serialKey(5자 이상) | ''(둘 다 없음 = 버림)
mergeReads(reads)         → PhotoDevice[]  — 사진 순서대로, 자산번호 같거나 serialKey 같으면 한 기기로 묶음(사진 경로 모음,
                             빈 칸은 뒤 사진 값으로 채움, 값이 다르면 먼저 본 값 + conflict 표시, sure 는 하나라도 true 면 true)
placePhotoDevices(units, devices, {maxUnits, seenKeys}) → {units, outcomes}  — L7 ①~④, seenKeys 안의 기기는 건너뜀.
                             카드 모양은 부르는 쪽이 주는 makeUnit·fillBlank 로(이 파일은 Unit 을 모름)
planAutoLinks(cards, results, ctx{headCompany, headCompanyFull, linkedVendors, today}) → {decisions, anchorVendor, vendorGroups}
                             L8 ①~⑥ — 카드마다 {action:'link', candidate, fills} | {action:'skip', reason, fix?}
                             reason: 'not_found'|'pick'(살아 있는 기록 0 또는 2 이상)|'stale'|'fuzzy'|'unsure'|'differs'|'taken'|'other_vendor'|'mixed'|'category'
vendorKey(s)              → 공백·(주)·㈜·주식회사·기호 뗀 소문자. 같음 = 둘 다 2자 이상이고 한쪽이 다른 쪽을 품음
ocrFixSuggestion(card, candidate) → {field:'assetId', from, to} | null   (L11 — 헷갈리는 글자 표 한 곳)
photoReadSummary(reads, units) → 사진 수·읽는 중·기기 수·저절로 이음·눌러서 확인·못 찾음·못 읽은 사진[번호, 이유]
```
- 사람이 친 값은 어떤 함수도 덮지 않음(빈 칸만). 같은 입력 = 같은 결과(setState 안에서 커서 쓰지 말 것 — CLAUDE.md 입고 스캔 교훈).
- 화면은 결과를 `setUnits(prev => …)` 안에서 이 순수 함수로만 계산(부르는 쪽 변수 바꾸기 금지). 저절로 잇기는 응답이 왔을 때 카드의 번호가 요청 때와 같을 때만(`lookupQ` 확인 — 지금 방식).

## 5. 서버 흐름

### 5-1 올리면서 읽기 — `POST /api/withdrawal/photo {…, read:true}`
1. 지금 검사 전부(같은 사이트·uuid·JPEG 머리·2MB·저장된 보고 거절·40장) → 저장.
2. `read` 가 true 면: `reserveOcr({feature:'withdrawal', ref:id, perRefMax:60})` → 안 되면 `read:{state:'limit'|'off'}` (사진은 이미 저장 — `ok:true`).
3. `extractWithdrawalLabels(그 JPEG base64)` → 파싱(L5·L6, 기기 10대·칸 길이 자름) → `finishOcr(row, ok)` → `read:{state:'done', …}`. 예외는 `read:{state:'error', message:'글자를 못 읽었어요 — 다시 읽기를 눌러 주세요'}`(Anthropic 응답 글은 응답·로그에 안 실음, 상태 코드만 로그).

### 5-2 다시 읽기 — `POST /api/withdrawal/ocr {id, path}`(새 파일)
같은 사이트·uuid·`isWithdrawalPhotoPath(id, path)`·저장된 보고 거절(409 saved) → 폴더 목록에 그 경로가 있는지 → 한도 → 저장소에서 그 한 장 내려받기(2MB 넘으면 거절) → 5-1 의 3번과 같은 함수. `maxDuration 60`.

### 5-3 묶어서 찾기 — `lookupRentalMany(items)`(rentalLookup.ts)
1. 칸마다 단건과 같은 정리·`input` 판정(같은 문구). 같은 (자산번호, serialKey) 는 한 번만 찾고 결과를 나눠 줌.
2. 자산번호 있는 것: works **한 번** `or=(asset_code.ilike."A0001",…)`(값 `^[A-Z0-9._-]{1,30}$` 만 — 큰따옴표로 감쌈), limit 1000 — 1000줄 차면 throw(일부만 쓰지 않음). 칸마다 `sameAssetId` 로 거름 → 있으면 found.
3. 못 찾았고 S/N 열쇠 ≥ 5 인 것: tight 패턴 **한 번** `or=(device_sn.ilike."%ABC_123%",…)` → 칸마다 `sameSerialKey` → 있으면 found.
4. 그래도 못 찾은 것: loose 는 칸마다(지금 단건 길 그대로, 동시 3) — 200줄 차면 그 칸만 error(단건과 같은 문구).
5. works 가 어디서든 실패하면 **묶음 전체를 사본으로 처음부터**(source·warning 이 칸마다 섞이지 않게). 둘 다 실패 → `{state:'error'}`(none 아님 — 화면은 칸마다 `🔁 다시 찾기`).
6. 정렬·`MAX_CANDIDATES 20`·`withCategory` 는 단건과 같은 함수. 시험이 되게 `searchMany(reader, items)` 로 Reader 를 받음(가짜 Reader 로 Node 시험).
- 결과는 단건을 N 번 부른 것과 **같거나 후보가 더 많을 수 있음**(묶음은 limit 1000 이라 단건 tight 50 줄 한도에 안 걸림) — 문서화.
- works·사본에 쓰는 코드 0. 응답 칸은 W30 그대로.

### 5-4 보내기
`submitWithdrawalReport` 는 4번에서 `via` 만 바뀜(L18). 사진 재확인·기록 재확인(W7)·카톡(`deliverWithdrawalKakao`)·글(`buildWithdrawalMessage`)·재고(`stock.ts`) **diff 0**.

## 6. 화면 흐름

### 핸드폰(≤640px — 한 화면 위에서 아래로)
1. 새 보고 → `확인서 없이 쓰기`.
2. **사진** 칸: `📷 찍기` `🖼 앨범에서 고르기` + 그 아래 칩 `🔢 사진 글자 읽기 켬`(끄면 `끔`). 안내 "라벨(자산번호 스티커·S/N)이 또렷하게 — 한 대씩 찍으면 가장 정확해요".
3. 사진을 고르면 "사진 올리고 읽는 중 7/20 — 기기 6대" → 작은 사진마다 딱지 `읽는 중…` → `A0001` / `2대` / `번호 없음` / `📄 종이` / `⚠ 못 읽음`. 아래 **읽기 결과 상자**: "사진 20장 → 기기 18대 · 못 읽은 사진 2장(3번·9번 `다시 읽기`)", 안 읽은 사진이 있으면 `🔎 안 읽은 사진 n장 읽기`.
4. **기기** 칸: 카드가 사진 순서대로 생김(맨 위 빈 카드부터 씀). 카드 머리에 `📷 3번 사진`(누르면 크게). 다 읽으면 잠깐 뒤 "임대리스트에서 18대 한 번에 찾는 중…" →
   - `✅ 사진으로 저절로 이었어요 · 자산번호 같음 · 임대중 1건` + `다시 고르기`
   - 후보 카드 + `이 기록이 맞아요` + 이유 한 줄("임대 기록이 2건이라 골라 주세요" / "S/N 표기가 조금 달라요" / "사진 글자가 흐려요" / "업체가 달라서")
   - `사진 글자 A0O01 → 기록 A0001 로 고치고 잇기`(L11)
   - 빨간 "못 찾았어요" + ☐ 임대리스트에 없는 기기(지금 그대로)
   - 사진 값이 적은 값과 다르면 노란 "📷 사진의 S/N: XYZ(적은 값과 다름)"
   - 업체가 섞이면 칸 맨 위 노란 상자(L10), 다른 업체 카드에 업체 딱지.
5. **업체·사람**: 비어 있던 업체·상호·지역(·순번)이 채워져 있고 "사진으로 이은 기록에서 채웠어요". 요청자·사유·작성자는 지금처럼.
6. **확인** → `📨 보내기`(읽는 중·찾는 중이면 흐림 + "고칠 것"에 그 줄). 결과·카톡·재고는 지금과 같음.

### PC(1280·1920)
- 같은 단계. 왼쪽 사진 칸(끌어다 놓기·Ctrl+V 도 같은 길 — 칩 켬이면 읽음), 오른쪽 기기 칸. 읽기 결과 상자는 사진 칸 안 사진 줄 아래. 업체 섞임 상자는 기기 칸 맨 위.

## 7. 작업 분해 (파일이 서로 안 겹침 — 동시 진행 가능)

| 누가 | 할 일 | 파일 |
|---|---|---|
| **ui-designer** | 보여 주기만(서버 호출 없음, props 만) + CSS. ① PhotoStrip 사진마다 딱지 prop(`marks?: Record<경로,{tone,text}>`) ② 읽기 결과 상자(켬/끔 칩·요약·못 읽은 사진 줄·`다시 읽기`·`🔎 안 읽은 사진 읽기`·묶음 찾기 실패 `🔁 다시 찾기`) ③ 업체 섞임 상자 ④ UnitCard 에 사진 칩·사진 값 알림 자리(선택 prop) ⑤ RentalMatchBox 에 저절로 이음 머리 글·건너뛴 이유 한 줄·오타 고치기 단추(선택 prop — 안 주면 지금 모양 그대로) | `components/withdrawal/ui/PhotoStrip.tsx`, `ui/PhotoReadBox.tsx`(새), `ui/VendorMixBox.tsx`(새), `ui/UnitCard.tsx`, `ui/RentalMatchBox.tsx`, `app/globals.css`(`.wd-read-*` — PC 규칙은 핸드폰 블록 앞, 핸드폰은 블록 끝) |
| **developer A**(서버, sonnet) | 판독 함수·한도·API 2개 넓힘 + 1개 새로·묶음 찾기·타입·상수·via | `lib/ocr.ts`(추가만), `lib/ocrGuard.ts`(새, server-only), `app/api/withdrawal/photo/route.ts`, `app/api/withdrawal/ocr/route.ts`(새), `app/api/withdrawal/lookup/route.ts`, `lib/withdrawal/rentalLookup.ts`, `lib/works/client.ts`(조건 2개 추가만), `lib/withdrawal/types.ts`, `lib/withdrawal/config.ts`(`WITHDRAWAL_OCR_PER_REPORT_MAX=60`·`WITHDRAWAL_OCR_DEVICES_MAX=10`·`WITHDRAWAL_LOOKUP_MANY_MAX=50`), `app/withdrawal/actions.ts`(cleanDraft `autoLinked` + via 한 줄) |
| **developer B**(순수 규칙, **opus**) | §4 함수 전부 + Node 시나리오 스크립트(스크래치패드, 저장소 밖) | `lib/withdrawal/photoPlace.ts`(새) — 타입은 이 파일 안에 두고 A 의 `types.ts` 는 import 만(먼저 §3-3 모양대로 임시 타입으로 시작) |
| **developer C**(화면, sonnet) | 읽기 대기열·다시 읽기·칩 기억 훅, onFiles 에 `read`, 결과 → `placePhotoDevices` → 대기열 빔 → 묶음 찾기 → `planAutoLinks` → 카드·머리 칸, 오타 고치기, chooseRecord 품목 짐작 한 줄, 되살리기 묶음 찾기, 사진 카드 번호 고침 → `photoTyped`, 보내기 막음(L17), draft 선택 칸, 상세 via 글, 설명서 | `components/withdrawal/usePhotoReads.ts`(새), `components/withdrawal/WithdrawalForm.tsx`, `components/withdrawal/draftStorage.ts`, `components/withdrawal/WithdrawalDetail.tsx`(via 글 한 곳), `lib/manual/docs/withdrawal.ts` |
| **qa-checker** | §7-QA | — |
| **팀장** | diff 직접 보기(특히 photo route·lookup·actions), `lib/releases.ts`, CLAUDE.md 반출 절에 한 단락 + "로그인 붙일 때 같이 막을 곳"에 `/api/withdrawal/ocr`, 커밋 `투입:` | — |
| integration-rules / sql-review / db-schema | **불필요** — 외부 쓰기·SQL 변경 0(qa 가 카톡·재고 길 diff 0 확인) | |

순서: ui-designer · A · B 동시 → C(A·B 의 모양은 §3-3·§4 대로 먼저 시작, 끝에 맞춤) → qa-checker → deploy-check 전·후 → 사용자에게 실제 라벨 사진 2~3장으로 시험 부탁.

### 설명서 고칠 곳(`lib/manual/docs/withdrawal.ts`, `updated` 바꿈)
- `summary`·`intro`·`tags`·`highlights`: "확인서 없이 쓰기는 라벨 사진으로 기기 카드가 저절로".
- `no-confirm` 꼭지: 사진 읽기 순서(칩·딱지·저절로 이음·눌러서 확인·업체 섞임·오타 고치기·한도).
- `steps` 꼭지 2·4번 문장(사진에서 읽음 / 사진 카드는 묶어서 찾고 확실하면 저절로).
- `buttons`: `🔢 사진 글자 읽기 켬/끔`, `다시 읽기`, `🔎 안 읽은 사진 읽기`, `… 로 고치고 잇기`, `다시 고르기`(저절로 이은 것 풀기).
- `faq` "사진에서 자산번호를 읽어 주나요?" → "확인서 없이 쓰기에서 읽어 줘요(하루 300장까지). 확인서 체크표에선 아직 손으로." + 새 문답 "저절로 이은 기록이 틀렸어요" → `다시 고르기`, 보낼 때 서버가 한 번 더 확인.
- `photos-rule`: 읽으려고 찍은 라벨 사진도 보고 사진(앨범)에 들어감, 40장까지.

### 7-QA
- **공통**: `npx tsc --noEmit`, `npm run build`, 바뀐 파일이 위 표 안인지, 'use server' 파일 async 만 export, 비밀값·실제 상호/이름/자산번호 없음(예시 OO상사·A0001), 오류 로그 code·상태만(읽은 번호·Anthropic 응답 글 없음).
- **diff 0**: `lib/withdrawal/store.ts`(deliverWithdrawalKakao)·`message.ts`·`stock.ts`·`lib/messengerOutbox.ts`, `app/api/ocr-image/route.ts`, `lib/ocrClient.ts`, `lib/ocr.ts` 의 기존 3개 함수·문구, `lib/receivingScan.ts`, 확인서 흐름 부품(ConfirmChecklist·ConfirmPicker·ConfirmMatchBox).
- **순수 시험(Node)** photoPlace: 같은 자산번호 두 사진 → 카드 1 / 한 사진 3대 → 카드 3 / 처음 빈 카드 먼저 / 이미 적은 카드 = 빈 칸만, 다른 값은 알림 / 50대 → noRoom / 지운 카드·고친 카드 다시 안 생김(seenKeys) / 자산번호만 + S/N 만 다른 사진 → 카드 2(중복 경고는 기존 duplicateUnitProblems) / 저절로 잇기: 6조건 하나씩 빼면 skip 이유가 맞는지(살아 있는 기록 0·2, 30일 지난 종료만, serialKey 만, assetSure false, 다른 번호 어긋남, 같은 기록 다른 카드, 다른 업체, 업체 반반 = 하나도 안 이음, 업체 칸이 기준) / 오타 제안(O↔0 만 제안, 다른 글자 차이는 null) / vendorKey((주)·공백·㈜).
- **묶음 찾기**: 가짜 Reader 로 단건 N 번과 같은 결과(후보 순서·matchedBy·input 문구), works 실패 → 전부 사본 + warning, 둘 다 실패 → error, 1000줄 → throw, `or` 값에 따옴표·쉼표·괄호가 못 섞임(꼴 검사), 51개 → 거절.
- **한도**: 가짜 개수로 하루 초과·보고 60 초과 → `limit` 이고 **사진은 저장됨**, 표 오류 → `off`, `read` 없는 올리기 = 예전 응답과 같은 모양, 저장된 보고에 다시 읽기 → 409.
- **화면**(배포 화면 Playwright — 로컬은 Supabase 키 없음): PC 1920·1280·핸드폰 390 — 칩·딱지·결과 상자·업체 상자·카드 머리 줄이 넘치지 않음, 입력 16px, 아래 단추 줄이 홈바에 안 가림. 확인서 흐름에서 사진을 올려도 판독 호출 0(네트워크 탭). 칩 끔 = 판독 호출 0. 새로 고침 → 읽은 결과·카드 그대로, 판독 다시 안 부름, 찾기 1번(묶음). 사진 20장 → 찾기 요청 1번. 옛 draft(선택 칸 없음)로 열림.
- **회귀**: 손으로 친 카드 = 예전처럼 0.45초 단건 찾기·확인 창·저절로 안 이음, 판매·실재고·입고 사진 스캔·간단 등록 OCR 그대로, 상세에서 옛 보고(via 없음·direct·confirm_seq) 글 그대로.

## 8. 위험

1. **오독이 다른 실제 번호가 됨** — 그 번호가 임대중이고 같은 업체일 때만 저절로 이어짐(L8 ②⑥), S/N 도 읽혔으면 맞아야(④). 남는 위험: S/N 없는 사진에서 같은 업체의 다른 기기 번호로 오독 → 카드에 `📷 n번 사진` 칩으로 대조, 상세·카톡엔 그 번호로 감. 보내기 전 "저절로 이은 n대 — 사진과 번호를 한 번 훑어 주세요" 한 줄.
2. **업체 섞임** — 경고만(L10). 실제로 다른 업체 기기를 한 보고에 보내면 IT재고 비고 꼬리 업체명이 하나로 붙음(지금도 같은 위험).
3. **비용·남용** — 로그인 없는 앱. 반출 읽기는 하루 300·보고 60 으로 묶임, `/api/ocr-image` 는 여전히 열려 있음(지금과 같음 — Q3 다른 안을 고르면 같이 묶음). 대략 한 장 10~20원(지금 모델 요금 어림) — 보고 하나 40장을 다 읽어도 몇백 원.
4. **사진 40장 < 기기 50대** — 한 장에 2~3대씩 찍으면 충분. 자주 걸리면 상수 하나(WITHDRAWAL_PHOTO_MAX_COUNT)만 올리면 됨(앨범·저장소 용량 조금 늘어남).
5. **앱이 읽는 중 닫힘** — 판독은 됐는데 결과를 못 받음 → 되살리면 그 사진은 "안 읽음" → `🔎 안 읽은 사진 읽기`(한 번 더 비용). 읽은 결과는 받는 즉시 브라우저에 기억(0.4초).
6. **판독 문구 품질은 실제 라벨로만 확인 가능** — 저장소에 실제 라벨 사진을 둘 수 없음. 배포 뒤 사용자에게 2~3장 시험 부탁(데스크탑·노트북·모니터 하나씩, 한 장에 여러 대 하나).
7. **2500줄 화면** — 사진 읽기 상태는 새 훅 파일에, 화면 변경은 flow `'none'` 일 때만 도는 곳에. 확인서 흐름 diff 는 qa 가 따로 봄.
8. 기록이 이은 뒤 보내기 전에 바뀌면 → 서버 재확인이 `needRecheck`(지금 그대로).

## 9. 열린 질문 — 사용자에게 한 번에 (추천안 먼저)

- **Q1 임대리스트 기록을 저절로 이을까요?**
  추천: **확실할 때만 저절로.** 사진에서 또렷하게 읽은 자산번호(또는 S/N 전체)가 임대리스트와 딱 맞고, 그 번호의 "임대중(또는 30일 안에 끝난)" 기록이 **딱 하나**이고, **다른 기기들과 같은 업체**일 때만요. 이때 비어 있는 S/N·모델도 기록 값으로 채워요. 나머지는 지금처럼 `이 기록이 맞아요`를 눌러요. 보낼 때 서버가 한 번 더 확인하는 건 그대로예요.
  다른 안: 사진은 번호만 채우고, 잇기는 늘 사람이 누름(지금처럼 — 20대면 20번).
- **Q2 사진을 올리면 바로 읽을까요?**
  추천: **바로 읽음**(확인서 없이 쓰기에서만). 사진 칸에 `🔢 사진 글자 읽기 켬/끔` 칩이 있고 처음엔 켜져 있어요. 라벨이 아닌 사진(전경·본체)은 "번호 없음"으로 끝나요. 비용은 한 장에 대략 10~20원이에요.
  다른 안: 입고 화면처럼 `📷 사진으로 기기 채우기` 단추를 따로 두고 그걸로 올린 사진만 읽음.
- **Q3 하루 읽기 한도를 어디까지 걸까요?**
  추천: **반출 보고 사진 읽기만 하루 300장**(넘으면 그날은 손으로 — 다음 날 다시 돼요). 판매·실재고·입고 화면의 사진 스캔은 이번에 안 건드려요(지금처럼 한도 없음).
  다른 안: 앱의 **모든** 사진 읽기를 같이 하루 300장으로 묶기(비용은 더 확실히 묶이지만, 바쁜 날 입고·실재고 스캔이 한도에 걸려 멈출 수 있어요).
- **Q4 영업 확인서를 고른 회수(체크표)에도 사진 읽기를 붙일까요?**
  추천: **이번엔 확인서 없이 쓰기만**, 써 보시고 좋으면 다음에 체크표에도 붙여요(사진에서 읽은 번호로 맞는 줄을 저절로 `✅ 들어옴` — 작은 일).
  다른 안: 이번에 같이.

## 10. 하지 않을 것 (범위 밖)

- 확인서 체크표·확인서 밖 기기 카드의 사진 읽기(Q4 — 추천은 다음 작은 일. 그때도 `autoMatchLine` 그대로 쓰면 됨).
- 종이 확인서(예전 반출 확인서 양식)에서 기기 목록 읽어 카드 만들기(L15).
- 손으로 친 카드 저절로 잇기(W6 그대로).
- 기존 OCR(`/api/ocr-image`·`ocrPrepPhoto`·글 붙여넣기 판독)·입고/실재고/판매 사진 스캔 변경, 전체 하루 한도(Q3 추천 기준).
- 읽은 결과를 서버에 저장(사진 옆 파일), 자동 다시 읽기.
- 사진 카드의 영업 확인서 찾기 자동 호출(L20), 카드에 IT재고 사양 보기.
- 카톡 글 모양 변경(저절로 이음 표시 안 넣음), IT재고 반영 변경.
- 사진 40장·기기 50대 한도 변경, 판독 모델 바꾸기.
- 요청자 인사DB 확인(②-나), 보낸 보고 고치기(④), 로그인.
