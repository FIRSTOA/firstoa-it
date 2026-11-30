[기획실 도면우]

# 반출(회수) 기기 보고 — 설계안 (2026-11-30)

사용자 요청: 복합기 백오피스에서 이미 쓰는 "반출기기 기번 보고"를 IT에도 — 현장에서 고객사에서 회수한 기기를 사진 + 자산번호·S/N 으로 보고하고,
임대리스트 기록과 이어 붙이고, 카톡방에 알리고, IT재고에 회수 입고. (복합기 백오피스 반출 보고를 참고하되 IT 앱의 기존 코드·규칙에 맞춤)

크기: **큰 일** — 새 화면·새 표(SQL 1번)·카톡 outbox 쓰기·IT재고 시트 쓰기·OCR 비용 막기. 단계 ①~⑤, 단계마다 사용자 확인.
외부 쓰기: 카톡(①부터), IT재고 시트(③부터) → integration-rules 구현 전후. 새 SQL → sql-review.

---

## 쉬운 말 요약 (사용자에게 보여 줄 한 쪽)

**무엇이 생기나요**
- 왼쪽 메뉴 재고관리 묶음에 **`반출 보고`** 가 생기고, 홈 맨 위에 **`📥 반출 보고 쓰기`** 단추가 생겨요(핸드폰으로 앱을 켜면 홈이 먼저 나와서).
- 현장에서 핸드폰으로: ① 사진 찍기 → ② 기기마다 자산번호·S/N 넣기 → 앱이 **임대리스트에서 그 기기를 찾아** 보여 줌 → `이 기록이 맞아요` →
  ③ 업체·요청자·사유·작성자 → ④ 보낼 카톡 글을 미리 보고 `보내기`.
- 보내면 카톡방 **"! IT 반출"** 에 글 + 사진 모아보기 주소가 가요. (③단계부터) IT재고 위치도 바뀌어요 — 정상 = `오버홀대기`, 고장 = `수리대기`, 비고 끝에 `26.11.30 OO상사 회수`.

**지켜지는 것**
- **임대리스트에 기록이 있는 기기만** 보낼 수 있어요. 정말 없는 기기면 "임대리스트에 없는 기기예요"에 체크해야 보내져요.
- 카톡은 **한 번만** 가요(두 번 눌러도, 두 사람이 같이 눌러도). 카톡이 실패해도 보고는 남고 `📋 글 복사`·`🔁 카톡 다시 보내기`가 나와요.
- 보낸 보고의 사진은 지워지지 않아요(카톡 링크가 안 깨지게).
- 처음에는 **시험 모드**로 열어요 — 카톡·IT재고에 아무것도 안 쓰고 "이렇게 보낼 거예요"만 보여 줘요. 화면을 보시고 괜찮다고 하시면 켜요.

**한 번에 다 만들지 않고 나눠요**
- ① 보고 + 사진 앨범 + 임대리스트 찾기(필수) + 카톡 → ② 사진 글자 읽기(OCR) + 요청자 확인(인사DB) → ③ IT재고 회수 입고 → ④ 보낸 보고 고치기 → ⑤ 출고 준비 리스트 철수 줄과 연결.
- 표(SQL)는 ① 전에 **한 번만** 실행해 주시면 돼요.

---

## 사용자 답 (2026-11-30 — 아래 결정 표보다 우선)

| Q | 답 | 반영 |
|---|---|---|
| Q1 기기 종류 | **PC·노트북·모니터만**(주변기기 제외, 복합기는 복합기 백오피스에서 계속) | W3 |
| Q2 카톡방 | **새 방** (1차 답 "!IT 반출" → Q6 에서 **"! IT 반출"** 로 확정). 봇 초대 필요 | W9 · **글자 다시 확인 = Q6** |
| Q3 재고 위치 | **정상 = 위치 '오버홀대기', 고장 = 위치 '수리대기'** + 비고 끝 'yy.mm.dd 업체명 회수'. 바로 재출고 가능으로 안 넣음 | W19 |
| Q4 임대리스트 매칭 | **필수**, 예외는 "임대리스트에 없는 기기" 체크로만 | W6·W7 |
| Q5 고장 기기 구글시트 기록 | **1차엔 안 함** | §11 |
| **Q6 카톡방 글자** (2026-11-30 2차 답) | **`! IT 반출`** — 느낌표 뒤 띄어쓰기 **있음**(출고 방 `! IT 출고` 와 같은 모양). 봇 초대는 사용자가 함, 켜기 전 시험 글 1번 | W9 방 이름 = `'! IT 반출'` |
| Q7 여러 대 | 한 번 가져온 것 = 보고 하나(카톡 1번·앨범 1개), 카톡 글 '교체사유' → '회수사유' | W2 확정 |
| Q8 철수 일정 | **철수는 반출 보고 하나로** — 출고 준비 철수 줄에 `📥 반출 보고`, 철수 완료 보고는 안 씀 | W1·W27 확정 |
| Q9·Q11·Q12 | 셋 다 추천대로 — 위치가 임대중·빈 칸·오버홀대기·수리대기일 때만 바꿈 / IT재고에 없는 기기는 입고 대장 렌탈입고예정 / 작성자는 담당자 명단에서 | W21·W24·W31 확정 |
| Q10 인사DB 키 | 아직 — 받기 전엔 요청자 자유 입력(②에서 붙임) | W18 |
| W25 '회수' 제목 | **11-30 고쳐 배포함**(커밋 6f8e6af, integration-rules 통과) — ③ 전 필수 조건 끝 | — |

## 결정 표 (맨 위 사용자 답이 우선 · 이 표에서는 위가 우선)

| # | 결정 | 상태 | 이유(근거) |
|---|---|---|---|
| **W1** | **새 화면 `/withdrawal` "반출 보고"** 로 따로 만듦. 출고 준비의 철수 완료 보고는 안 넓힘. 대신 ⑤에서 출고 준비 철수·교체 줄에 `📥 반출 보고` 단추로 이어 붙임 | 추천(**Q8**) | §2 비교. 회수는 일정이 없을 때도 생김, 규칙이 반대(나가는 기기 ↔ 들어오는 기기), 출고 준비 표는 일정 하나에 보고 하나(event_id 필수·unique) |
| **W2** | 보고 하나 = **한 업체 한 번 회수, 기기 여러 대**(최대 50). 카톡 한 번·앨범 하나. 1대면 지침의 글 모양 그대로, 여러 대면 기기 줄을 번호로 | 추천(**Q7**) | IT 철수는 노트북·모니터 여러 대가 한 번에 옴. 1대 1보고면 카톡 10번 |
| **W3** | 기기 품목 = **데스크탑·노트북·모니터**(IT재고 탭 이름 그대로). 임대리스트 기록의 품목이 그 밖(복합기 등)이면 그 기록은 흐리게 보이고 고를 수 없음 | 확정(Q1) | `lib/rentals/spec.ts rentalItemToCategory` 로 판정 |
| **W4** | 임대리스트 = **firstoa-works assets 실시간 읽기**, 실패하면 `it_rental_list` 사본(주황 띠 "사본 기준"). 둘 다 실패면 보내기 막음. 앱은 works·사본에 **안 씀** | 추천 | 계약관리 거래처 목록과 같은 방식(`lib/contracts/worksSource.ts`). 사본은 사람이 "대조→반영"을 눌러야 갱신돼 늦을 수 있음 |
| **W5** | 찾기 순서: **자산번호(대소문자 무시, 같음) → S/N 같음 → S/N 표기 차이 무시(serialKey)**. 여러 건이면 **임대중 먼저 → 계약일 최근 먼저**. 입력 멈추고 0.45초 뒤 자동. 서버 액션이 아니라 **일반 API**(서버 액션은 한 화면에서 줄 서서 돌아 다른 단추를 붙잡음) + 앞 요청 취소 | 확정(지침) | serialKey = 대문자 · 괄호 안 지움 · 첫 낱말만 · 영문숫자만 · 영문 O→숫자 0 (순수 함수, 양쪽에 같이) |
| **W6** | 찾은 기록은 **`이 기록이 맞아요` 를 눌러야** 기기에 붙음(자동 덮어쓰기 없음). 기기의 자산번호·S/N 칸이 비어 있으면 기록 값으로 채우고 **한 번 더 확인**. 업체(상호 전체)·지역·순번은 첫 기록에서 `채우기` 단추. 사진 판독 값(②)과 기록이 다르면 ⚠ | 확정(지침) | 지역 = works `manager` 칸(값은 담당지역 수도권A 등), 순번 = `classification_number` |
| **W7** | 못 찾으면 그 기기는 보내기 막음 — **기기마다 "임대리스트에 없는 기기예요" 체크**해야 보냄. 보낼 때 **서버가 다시 확인**(화면이 보낸 기록 id 로 works 를 1번 읽어 자산번호·S/N 이 맞는지 — 화면 값을 그대로 믿지 않음) | 확정(Q4) | 로그인 없는 앱에서 서버 액션은 누구나 부를 수 있음 |
| **W8** | **보내기 = 서버 한 곳**(`submitWithdrawalReport`): 검사 → 매칭 다시 확인 → **보고 한 줄 INSERT**(기기·사진 목록·카톡 글이 한 줄 안 — 반쯤 저장이 없음) → 카톡 → (③) IT재고는 응답 뒤 `after()`. 보고 id 가 정해져 있어 두 번 눌러도 INSERT 충돌 = "이미 저장됨"(카톡은 W9 로 한 번) | 확정 | 지침 5 "IT 는 서버 한 곳에서 묶고" |
| **W9** | 카톡 = 출고 준비와 **같은 메신저 outbox**에 `{room, text}` 한 줄. 방 이름 `'! IT 반출'`(글자는 **Q6** 로 확정). **`sent_at` 이 비었을 때만 조건부 update 로 먼저 차지** → outbox 넣기 → 실패면 **내가 차지한 값일 때만 되돌림** + `kakao_error` 기록(출고 준비 4-2 방식). 보고는 남고 `📋 글 복사`·`🔁 카톡 다시 보내기`(아직 안 간 보고만). 편집(④)은 카톡 안 보냄, "[수정] 다시 보내기" 없음 | 확정(지침 8) | 두 창·두 사람이 같이 눌러도 카톡 1번 |
| **W10** | outbox 넣기는 **새 server-only 파일 `lib/messengerOutbox.ts`**(출고 준비 `enqueueOutbox` 와 같은 요청 — 같은 환경값 `MESSENGER_SUPABASE_URL`·`MESSENGER_SUPABASE_ANON_KEY`). `app/shipment-prep/reportActions.ts` 는 'use server' 파일이라 거기서 export 하면 **누구나 부르는 서버 액션**이 됨 → 꺼내 쓰지 않음. 출고 준비 코드는 1차에 안 바꿈(나중에 합침) | 추천 | 출고 준비 카톡 회귀 위험 0 |
| **W11** | **시험 모드**: `lib/withdrawal/config.ts` 의 스위치 둘(카톡·IT재고, 처음엔 꺼짐). 꺼져 있을 때 만든 보고는 **서버가** `is_test = true` 로 저장 — 카톡·IT재고에 안 쓰고 "보낼 글·바꿀 재고"만 보여 줌, 화면에 `시험` 딱지, 지울 수 있음. 사용자 승인 뒤 커밋으로 켬(카톡 = ① 확인 뒤, IT재고 = ③ 확인 뒤) | 추천 | 지침 9 "시험 중엔 카톡·재고·임대리스트 어디에도 쓰지 않기". 화면 체크박스로 두면 현장에서 실수로 켬 |
| **W12** | 사진: 기존 **`components/PasteDropZone.tsx`**(붙여넣기는 그 칸 안에서만 — 창 전체에 안 검) + 핸드폰 단추 두 개 `📷 찍기`(카메라) / `🖼 앨범에서 고르기`(여러 장). 브라우저에서 **긴 변 1800px · JPEG 82%**(`resizeImageFile(file, 1800, 0.82)` — 회전 정보는 요즘 브라우저가 그릴 때 반영). 한 장씩 일반 API 로 3장 동시. **사진 0장이면 보내기 막음**(서버도) | 확정(지침 1) | 출고 준비 완료 보고와 같은 올리기 방식(서버 액션 1MB 한도 피함) |
| **W13** | 사진 저장 = 기존 공개 버킷 **`prep-photos` 의 `withdrawal/<보고 id>/` 폴더**(새 버킷 없음). 보고 id 는 새 보고를 열 때 서버가 정해 주소에 둠(`/withdrawal/new?id=…`) → 새로 고침해도 올린 사진을 저장소에서 다시 찾아 이어 씀. 칸 내용은 그 기기 브라우저에 임시 기억(보내면 지움) | 추천 | 현장 핸드폰은 화면이 자주 끊김. 출고 준비와 같은 버킷이라 설정 0 |
| **W14** | 공개 앨범: 기존 **`/album?id=` 를 넓힘** — 출고 준비 보고에 없으면 반출 보고에서 찾음(둘 다 uuid 라 안 겹침). 제목 "OO상사 · 반출 보고(3대)", 날짜·사진만(요청자·작성자 이름 안 보임) | 추천 | 카톡 링크 모양이 같아 사람이 헷갈리지 않음. 새 공개 주소를 늘리지 않음 |
| **W15** | **보낸 보고의 사진은 지우지 않음**(서버가 거절). 안 보낸 보고·시험 보고만 사진·보고 지우기 | 확정(지침 9) | 출고 준비는 보낸 뒤에도 지워지는데(설명서 경고) 반출은 막음 |
| **W16** | OCR(②): 사진마다 `OCR` 체크(기본 꺼짐), 체크한 사진만 판독. 화면은 **사진 경로만** 보내고 서버가 우리 저장소에서 그 사진을 읽어 판독(아무 그림이나 받지 않음). 새 판독 문구 — IT 회수 확인서(영업 웹앱 철수 확인서 모양) + IT 기기 라벨(제조사 S/N·서비스태그·모델, 자산번호 스티커 영문1+숫자4). 인쇄된 칸만, 손글씨 무시, 모르면 null, 칸마다 확신도, 여러 장이면 확신도 높은 값. **빈 칸만 채우고** 다른 값은 "판독 제안"으로 | 확정(지침 2) + 추천 | 기존 `lib/ocr.ts` 반출 확인서 문구는 예전 공용 양식용이라 새로 씀 |
| **W17** | **OCR 비용 막기(②)**: 로그인 전이라 "아는 사람만"은 못 함 → **모든 OCR 호출을 `lib/ocr.ts` 한 곳으로 모아 하루 한도**(기본 300번, 환경값 `OCR_DAILY_LIMIT`) — 부를 때마다 표 `it_ocr_usage` 에 한 줄 넣고 오늘 줄 수를 셈. 넘으면 그날은 "손으로 적어 주세요". + 같은 사이트에서 온 요청만(브라우저가 붙이는 `Sec-Fetch-Site`/`Origin` 확인) + 그림 크기 상한 + 보고 하나에 12번까지. **기존 OCR(판매·실재고·입고 사진·간단 등록)도 같은 하루 한도에 묶임** | 추천 | 지금 `/api/ocr-image`·`ocrPrepPhoto` 는 확인 없이 열려 있음 → 새 기능만 막아도 그쪽으로 부르면 그만. 한 곳에서 하루 상한을 걸어야 비용이 묶임. 표가 아직 없으면(SQL 전) 기존 OCR 은 예전처럼 돌게 둠 |
| **W18** | 요청자(②): **인사DB 재직자 이름**만. 서버만 인사DB를 읽고 화면엔 "맞음 / 비슷한 이름 3개까지"만(**재직자 명단 전체를 브라우저로 안 보냄** — 로그인 없는 앱이라 누구나 받아 볼 수 있음). 빈칸 허용. 오타면 막고 추천(한/영 안 바꾼 글자 `QKRALS`→`박민`, 한 글자 차이, 이름+직함 `홍길동팀장`→`홍길동`). 인사DB를 못 읽으면 막지 않고 "확인 못 함" 표시. **키를 받기 전엔 자유 입력** | 추천(**Q10**) | IT 앱엔 인사DB 연결이 없음(§3-5) |
| **W19** | IT재고 회수 입고(③): 정상 → 위치 **`오버홀대기`**(상태 상품화준비중), 고장 → **`수리대기`**(상태 수리중), 비고 끝에 ` / yy.mm.dd 업체명 회수`. 시트 칸은 **위치·비고 둘만**, `updateAssetInSheet(번호, 새 값, 방금 읽은 값)` — **before 꼭** 넘김(동시 수정 검사·바뀐 칸만) | 확정(Q3) | 출고 준비 재고 반영과 같은 두 칸(J·F) |
| **W20** | 재고 찾기: **보고 하나에 `listAllAssets` 1번**(5탭 batchGet) → 자산번호 → S/N 같음 → serialKey. 쓰기는 기기마다 기존 함수가 그 줄을 다시 읽어 자산번호 확인 후 씀. **못 읽은 탭이 있으면 그 탭 기기는 "IT재고에 없음"이 아니라 "못 읽음"**. 시트 결과 보관(캐시) 없음 | 확정 | CLAUDE.md 속도 절·`tabRead.ts`. 기기 10대 = 읽기 1 + 10, 쓰기 10 |
| **W21** | IT재고 줄의 **지금 위치가 `임대중`·빈 칸·`오버홀대기`·`수리대기`일 때만** 바꿈. 다른 위치(선반 `J2`·판매·폐기 등)면 안 쓰고 "지금 위치 J2 라 안 바꿨어요" | 추천(**Q9**) | 이미 상품화해 선반에 올린 기기를 늦게 쓴 보고가 다시 오버홀대기로 되돌리지 않게 |
| **W22** | **자산번호 칸은 앱이 절대 안 씀**(시트 금지 칸). S/N 으로 찾은 줄의 자산번호가 비었거나 보고와 다르면 안 쓰고 알려 줌. 지침의 "기록 자산번호가 비었을 때만 채움"은 IT에선 안 함 | 확정(구조상) | `lib/inventory/sheets.ts assertWritable` · CLAUDE.md IT재고 시트 쓰기 절 |
| **W23** | 결과는 **기기마다 보고 줄에** — `stock_applied`(기기 열쇠 목록)·`stock_issues`(기기 열쇠 → 이유). 화면이 3초마다 읽고(90초), 5분 지나 결과 없으면 "끊김". `🔁 재고 다시 넣기`(카톡 안 보냄, 6대씩). 목록·홈에 "재고 안 넣음 n대" | 확정 | 출고 준비 `stock_applied/stock_issues`·`retryPrepStock` 과 같은 방식. 기기 열쇠로 적는 이유: 자산번호가 비었거나 ④에서 바뀔 수 있음 |
| **W24** | IT재고에 없는 기기: **1차엔 새 줄 안 만듦**. 대신 `📦 입고 대장으로 넘기기` = 입고 대장에 렌탈입고예정 한 줄(앱 표만 씀) → 시트 등록은 이미 있는 입고완료 흐름 | 추천(**Q11**) | 앱이 만든 새 줄엔 시트 자동 계산(구분·업체명·종료일·오버홀)이 없음(CLAUDE.md "범위 밖"), 1분 안 중복 줄 위험, 임대리스트에 있는 기기면 IT재고에도 있는 게 정상 → 없으면 사람이 볼 일 |
| **W25** | **출고 준비 '회수' 제목 고침(③ 전 필수)**: `lib/shipmentPrep.ts eventKindOf` 가 '철수'만 보고 '회수'는 납품으로 봄 → 제목이 `…/회수(…)/…` 인 일정의 완료 보고를 보내면 거기 적은 기기가 **IT재고 '임대중'으로 바뀜**(반출 보고가 넣은 '오버홀대기'를 되돌림). `prepLinkRules.eventKindOfTitle` 처럼 회수 = 철수로. 따로 작은 커밋 + integration-rules | 필수 | 이미 있는 버그(확인서 짝짓기 쪽은 회수 = 철수로 고쳐져 있음) |
| **W26** | 편집(④): 업체·상호 전체·지역·순번·요청자·작성자·사유, 기기마다 품목·모델·자산번호·S/N·고장. `🔍 다시 매칭`·요청자 다시 확인·`📥 재고에 넣기`(W19~W23 같은 함수). 동시 수정 = DB 가 준 `updated_at` 문자열 그대로 비교. 카톡 안 보냄. 고친 기록 `edits`. 자산번호 나중에 적기: 다른 IT재고 기기가 쓰는 번호면 막음, 매칭 기록과 다르면 확인 창 | 확정(지침 7) + 추천 | 영업 확인서 ③ 표 동시 수정과 같은 방식 |
| **W27** | 출고 준비 연결(⑤): 출고 준비 리스트 철수·교체 줄에 `📥 반출 보고` → 새 보고에 업체(`guessCompany`)·날짜·지역(`regionFromEventTime`)을 채우고 일정 id(`prep_event_id`)를 남김. 그 일정 줄에 "반출 보고 ✅" 표시. 철수 일정의 `📷 완료 보고` 는 Q8 답대로 | 추천(**Q8**) | 같은 회수를 카톡 두 방에 두 번 보고하지 않게 |
| **W28** | 표(SQL)는 **①에서 한 번**: `it_withdrawal_reports` + `it_ocr_usage`, RLS 켜고 정책 없음 + anon·authenticated revoke(다른 대장과 같음). 뒤 단계 칸도 처음부터 만들어 둠. 여러 번 실행 안전. **출고 준비 표에 칸을 붙이지 않음** | 확정 | `it_prep_reports.event_id` 는 not null·unique·일정 FK — 일정 없는 보고를 못 담고, 바꾸면 출고 준비 전체(`ensureReport` 등)가 흔들림 |
| **W29** | 메뉴: 재고관리 묶음 `출고 준비 리스트` 바로 아래 **`반출 보고`**(`/withdrawal` — `tabForPath` 는 기본값이 재고관리라 손댈 것 없음). 홈 맨 위 `📥 반출 보고 쓰기`. 사용설명서 하나(key `withdrawal`) + ORDER | 추천 | 현장 핸드폰은 홈 화면 앱으로 켜면 `/home` 부터 |
| **W30** | 로그·응답엔 오류 `code` 만, 키는 서버 환경값만. 임대리스트 찾기 응답엔 **키맨 이름·전화 없음**(업체·현장·상태·계약일·순번·품목·모델·자산번호·S/N 만) | 확정 | CLAUDE.md 영업 확인서 절과 같은 원칙 |
| **W31** | 작성자 = 출고 준비 `👥 담당자 관리` 명단에서 고르기 + 직접 입력, 그 기기 브라우저에 기억 | 추천(**Q12**) | 이미 있는 명단(`listPrepPeople`) 재사용 |

**데이터실 보충(2026-11-30, `supabase/withdrawal_schema.sql` — 아래 §4 보다 우선)**
- 칸 `receiving_links` jsonb `{}`(기기 열쇠 → {receivingId, at}) — 입고 대장 넘기기 두 번 눌러도 한 줄(W24).
- check `it_withdrawal_reports_test_not_sent`(`not is_test or sent_at is null`)·`_test_no_stock`(`not is_test or stock_started_at is null`) → **카톡 차지 `.eq('is_test', false).is('sent_at', null)`, 재고 시작 `stock_started_at` 을 `.eq('is_test', false)` 로 먼저 쓰고 1줄 바뀌었을 때만 시트**(§5-3 8번 재고 조건에 `is_test = false` 추가 — 설계 빈 곳).
- `requester_check` ∈ ('', 'ok', 'unavailable'). jsonb 6칸 모양 검사(배열 units·photos·stock_applied·edits / 객체 stock_issues·receiving_links). id 기본값 없음(서버가 정한 id 꼭 — 23505 = 이미 저장됨).
- 이름 상수 `lib/supabase/server.ts` 에 `WITHDRAWAL_REPORTS_TABLE`·`OCR_USAGE_TABLE`. `it_ocr_usage` id 는 보내지 말 것(428C9). 모든 update 가 updated_at 을 바꿈 → ④ 편집은 재고 상자 다시 읽을 때 updatedAt 도 갱신.

---

## 1. 목표와 쓰는 사람

- **한 줄 목표**: 회수한 IT 기기(데스크탑·노트북·모니터)를 사진·자산번호·S/N 으로 보고하면, 임대리스트 기록과 이어 붙여 카톡방에 알리고 IT재고에 회수 입고한다.
- **쓰는 사람**
  - 핸드폰(주로): 현장에서 회수하는 IT팀원(Q12 — 배송 기사도 쓰는지 확인). 홈 화면 앱. 사진·자산번호 입력·보내기.
  - PC: 사무실 IT팀. 목록 보기, 카톡 실패·재고 안 넣음 처리, 편집(④), 입고 대장으로 넘기기.

## 2. 출고 준비 리스트의 철수 완료 보고와의 관계 (조사 1)

**지금**: 제목에 IT 표시가 있는 철수 일정은 출고 준비 리스트에 나오고, `📷 완료 보고`(사진·기기·체크리스트)를 보내면 카톡 '! IT 출고'에 `[출고준비 완료] … 철수` 글 + `/album?id=` 가 감. 재고는 안 바꿈(`stockTargetIds('철수') = []`).

| | (A) 새 화면 따로 — **추천** | (B) 철수 완료 보고를 넓힘 |
|---|---|---|
| 일정 없는 회수(교체 때 가져온 옛 기기, 영업·복합기 기사가 가져온 기기, 택배 반납) | 됨 | **안 됨** — 보고가 네이버 ★IT 일정 하나에 하나(`it_prep_reports.event_id` not null·unique) |
| 재고 규칙 | 들어오는 기기 전용(오버홀대기·수리대기) | 같은 창에서 납품·교체는 임대중, 철수만 반대 — 4-2(확인서 기기로 다시 만들기)·예전 시트 채우기·체크리스트와 얽힘 |
| 임대리스트 매칭 필수·기기마다 고장 | 처음부터 그 모양 | 출고 준비 기기(units)에 칸을 더해야 하고 납품·교체 화면에도 영향 |
| 카톡 방 | '! IT 반출' | 같은 보고 창에서 종류마다 방이 달라짐 |
| 회귀 위험 | 출고 준비 코드 거의 안 건드림(W25 한 줄·⑤ 단추) | 매일 쓰는 출고 보고 흐름 전체 |

**같은 회수를 두 번 보고하지 않게**: ⑤에서 출고 준비 철수·교체 줄에 `📥 반출 보고` 를 붙이고, **철수 일정은 반출 보고 하나만**(추천 — Q8). 그 전(①~④)엔 설명서에 "철수 건은 반출 보고로 — 출고 준비 완료 보고는 안 보내도 돼요"를 적음(Q8 답에 따라).

**현장 직원 입장**: 고객사에서 핸드폰 → 홈 `📥 반출 보고 쓰기`(또는 ⑤ 뒤엔 출고 준비 철수 줄의 `📥 반출 보고`) → 사진 → 자산번호 → `이 기록이 맞아요` → 보내기. 한 곳.

## 3. 다시 쓸 것 (조사 2~5)

### 3-1 그대로 쓰는 것
| 무엇 | 파일:함수 | 어떻게 |
|---|---|---|
| 사진 칸 | `components/PasteDropZone.tsx` | 그대로(칸 안에서만 붙여넣기). 핸드폰 단추 두 개는 바깥에 |
| 사진 줄이기 | `lib/imageResize.ts resizeImageFile(file, 1800, 0.82)` | 그대로 |
| 사진 크게 보기 | `components/PhotoLightbox.tsx`, `components/shipmentPrep/AlbumGallery.tsx` | 그대로 |
| 공개 앨범 | `app/album/page.tsx` | **한 줄 넓힘**: `getAlbum(id) ?? getWithdrawalAlbum(id)`(새 `lib/withdrawal/album.ts`) |
| 사진 저장소 | 버킷 `prep-photos`(공개, 이미 있음) | 폴더 `withdrawal/<id>/`. 버킷 만들기 함수는 reportActions 안에 숨어 있어 새 파일에 같은 몇 줄(없으면 만듦) |
| works 읽기 | `lib/works/client.ts` | **새 함수 하나 추가**(기존 `fetchAllWorksRows`·`fetchWorksAssetsByItems` 그대로): 조건(자산번호 같음 / S/N 느슨한 패턴 / id 목록)으로 assets 몇 줄만, `cache:'no-store'`, 8초 |
| 사본 읽기 | `it_rental_list`(`RENTAL_TABLE`) | works 실패 때만, 같은 조건 |
| 품목 판정 | `lib/rentals/spec.ts rentalItemToCategory` | 그대로 |
| IT재고 읽기 | `lib/inventory/sheets.ts listAllAssets()` → `{assets, failed}` | 보고당 1번(③, 미리 보기 1번) |
| IT재고 쓰기 | `updateAssetInSheet(번호, {...읽은 줄, location, history}, 읽은 줄)` | **읽은 줄 그대로 넘김**(품목을 바꾸면 `moveRowToCategory` 로 줄을 옮겨 버리므로 category 를 바꾸지 말 것) |
| 실패 이유 문구 | `lib/syncFailure.ts sheetFailReason`, `isSheetWriteRefused` | 그대로 |
| 자산 이력 | `lib/inventory/movements.ts logAssetMovement` | 메모 "반출 보고 — OO상사 회수(고장)" |
| 날짜 꼬리 | reportActions `kstStamp` 와 같은 yy.mm.dd(KST) | 새 순수 파일에 같은 규칙 |
| 작성자 명단 | `app/shipment-prep/actions.ts listPrepPeople` | 읽기만 |
| 재고 결과 화면 방식 | `lib/shipmentPrep.ts prepStockView`·`STOCK_PENDING_STALE_MS` | 같은 생각으로 새 순수 함수(기기 열쇠 기준) |
| 입고 대장 넘기기(③, Q11) | `app/receiving/actions.ts createReceiving` | 렌탈입고예정 한 줄(앱 표만) |
| 지역 | `lib/salesConfirms/regionSlot.ts regionFromEventTime`(⑤), works `manager` 칸(①) | |
| 핸드폰 표 | `<table className="m-cards">` + `data-m`, `MobileFilterRows` | 목록 |

### 3-2 새로 만드는 것(이유)
- `lib/messengerOutbox.ts` — W10. 출고 준비 `enqueueOutbox` 는 'use server' 파일 안 비공개 함수.
- 새 OCR 판독 문구·하루 한도 — W16·W17. 지금 `lib/ocr.ts` 는 함수 두 개가 따로 fetch(`extractSaleInfoFromImage` 와 `callOcr`) → 한 곳으로 모음.
- 인사DB 읽기 — W18(연결 없음).

### 3-3 OCR 지금 상태 (조사 2·4)
- `app/api/ocr-image/route.ts`(사진 base64 → Claude, 판매·실재고·입고·간단 등록이 씀), `ocrPrepPhoto`(서버 액션), `app/confirmForm/actions.ts`(글 붙여넣기 판독) — **세 곳 다 부르는 사람 확인 없음.** 키는 `ANTHROPIC_API_KEY`(서버 환경값). 막는 것은 키가 없을 때뿐.
- 앱 전체에 로그인·미들웨어 없음. 지금 있는 막기 장치는 계약관리 소프트웨어 탭 비밀번호(`lib/contracts/secrets.ts` — 그 탭 전용)와 cron 의 `CRON_SECRET` 뿐.
- 그래서 W17: 하루 한도를 OCR 한 곳에 — 로그인을 붙이는 날(사용자 선호대로 맨 마지막) "로그인한 사람만"으로 바꾸면 됨.

### 3-4 공개 쓰기 최소 막기 (조사 4)
- 사진 올리기 API: 보고 id 는 uuid 꼴만, 경로는 서버가 정함(`withdrawal/<id>/<시각>-<난수>.jpg`), JPEG 머리 바이트 확인, 한 장 2MB·보고당 40장까지.
- 보내기·편집·지우기 서버 액션: 입력 길이·개수 상한, 보낸 보고 사진 지우기 거절, 시험 아닌 보낸 보고 지우기 거절.
- 임대리스트 찾기 API: 응답 칸을 좁힘(W30). 임대리스트는 지금도 `/rentals` 화면이 로그인 없이 보여 주므로 새로 드러나는 것은 없음.
- 인사DB: 명단 통째로 안 보냄(W18).
- 남는 위험(로그인 전이라 받아들임): 누가 주소를 알면 가짜 보고를 만들 수 있음 → 시험 모드가 꺼진 뒤엔 카톡이 감. 로그인 붙일 때 `/withdrawal`·사진 API 를 같이 막을 것(CLAUDE.md 에 적어 둠).

### 3-5 인사DB (조사 3)
- IT 앱엔 **연결 없음**(코드·환경값 0 — 위 메뉴의 `인사관리시스템 ↗` 는 새 창 링크일 뿐).
- 필요한 것: 인사DB(Supabase) **주소 + 읽기 키** 두 개 → Vercel 환경값 `HR_SUPABASE_URL`·`HR_SUPABASE_READ_KEY`(Production). 읽는 것은 `active_employees` 의 **이름 칸만**.
- 누구에게: 인사관리시스템(firstoa-hr) 관리자 — 복합기 백오피스를 인사DB에 붙여 둔 사람. 가능하면 "재직자 이름만 읽을 수 있는 키".
- 없으면: ①은 요청자 자유 입력(확인 안 함 표시), ②의 요청자 확인만 키를 받은 뒤(②-나).

## 4. 데이터 설계 (조사 6) — `supabase/withdrawal_schema.sql`

보안 모델: 다른 대장과 같음 — **RLS 켜고 정책 없음 + anon·authenticated 권한 회수**, 서버(service_role)만. 여러 번 실행 안전(`if not exists`). 롤백 주석 포함.
이름 상수는 `lib/supabase/server.ts` 에 `WITHDRAWAL_REPORTS_TABLE`·`OCR_USAGE_TABLE`.

```sql
-- 반출(회수) 보고 — 보고 하나 = 한 업체 한 번 회수(기기 여러 대). id = 사진 폴더·공개 앨범 키(새 보고를 열 때 서버가 정함)
create table if not exists public.it_withdrawal_reports (
  id               uuid primary key,
  report_date      date not null default ((now() at time zone 'Asia/Seoul')::date), -- 회수일
  company          text not null default '',   -- 업체명(짧게 — 카톡·비고)
  company_full     text not null default '',   -- 상호 전체(임대리스트 거래처명)
  region           text not null default '',   -- 지역(수도권A…)
  lease_no         text not null default '',   -- 순번
  requester        text not null default '',
  requester_check  text not null default '',   -- '' 확인 안 함 · 'ok' 인사DB 재직자 · 'unavailable' 인사DB 못 읽음
  reason           text not null default '',   -- 사유
  author           text not null default '',   -- 작성자
  units            jsonb not null default '[]'::jsonb,  -- 기기(아래 모양)
  photos           jsonb not null default '[]'::jsonb,  -- [{path,url,at}] 보낸 순서
  message          text not null default '',   -- 카톡 글 전문
  is_test          boolean not null default false,      -- 시험 모드 보고(카톡·IT재고 안 씀)
  sent_at          timestamptz,                -- 카톡 넣음(먼저 차지 — 조건부 update)
  kakao_error      text not null default '',
  kakao_tried_at   timestamptz,
  stock_applied    jsonb not null default '[]'::jsonb,  -- ③ IT재고에 넣은 기기 열쇠
  stock_issues     jsonb not null default '{}'::jsonb,  -- ③ 기기 열쇠 → {reason,message,at,currentLocation?,sheetAssetId?}
  stock_started_at timestamptz,                -- ③ 마지막으로 재고 넣기를 시작한 때("끊김" 판정)
  prep_event_id    uuid references public.it_calendar_events(id) on delete set null, -- ⑤ 출고 준비 일정
  edits            jsonb not null default '[]'::jsonb,  -- ④ [{at,by,fields}] 값 없음
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint it_withdrawal_reports_units_is_array  check (jsonb_typeof(units) = 'array'),
  constraint it_withdrawal_reports_photos_is_array check (jsonb_typeof(photos) = 'array')
);
create index if not exists it_withdrawal_reports_created_idx on public.it_withdrawal_reports (created_at desc);
create index if not exists it_withdrawal_reports_date_idx    on public.it_withdrawal_reports (report_date desc);
alter table public.it_withdrawal_reports enable row level security;
revoke all on public.it_withdrawal_reports from anon, authenticated;

-- OCR 하루 한도(②) — 부를 때마다 한 줄(값·그림 없음)
create table if not exists public.it_ocr_usage (
  id      bigint generated always as identity primary key,
  at      timestamptz not null default now(),
  feature text not null default '',  -- 'withdrawal' · 'label' · 'withdrawal-form' · 'prep' · 'text'
  ref     text not null default '',  -- 반출 보고 id 등(없으면 '')
  ok      boolean                    -- null = 부르는 중/모름
);
create index if not exists it_ocr_usage_at_idx on public.it_ocr_usage (at desc);
alter table public.it_ocr_usage enable row level security;
revoke all on public.it_ocr_usage from anon, authenticated;

notify pgrst, 'reload schema';
```

**기기(units) 한 개 모양** — 열쇠(`key`)는 서버가 만들고 안 바뀜(재고 결과·편집이 이것으로 가리킴):
```
{ key, category: '데스크탑'|'노트북'|'모니터', model, assetId, serial, broken: boolean,
  match: { state: 'matched'|'not_in_list', source: 'works'|'rental_copy', rentalRow /* works assets.id = it_rental_list.sheet_row */,
           seq, vendor, site, region, status, contractDate, endDate, item, model, assetCode, serial, checkedAt },
  stock: { want: boolean } }
```
- 키맨·전화는 안 담음. 보낼 때의 기록을 **사본으로** 담음(나중에 works 가 바뀌어도 "그때 무엇과 이었나"가 남음).
- 왜 기기를 따로 표로 안 나누나: 보내기를 **INSERT 한 줄**로 끝내야 반쯤 저장이 없음(Supabase JS 엔 여러 표 묶음 저장이 없음). 출고 준비도 기기·사진을 jsonb 로 둠. 보고는 하루 몇 건이라 목록·홈 숫자는 최근 것만 읽어도 됨(1000줄 넘으면 페이지로 끝까지 — `readAllPages` 방식).
- `it_ocr_usage` 는 오래 쌓여도 작음(하루 ≤ 한도). 지우기는 범위 밖.

**출고 준비 표에 칸을 더하지 않는 이유** — W28.

## 5. 서버 흐름

### 5-1 새 보고 열기
`/withdrawal/new` (서버) → 주소에 `id` 가 없으면 uuid 를 만들어 `/withdrawal/new?id=…` 로 보냄 → 화면이 저장소 `withdrawal/<id>/` 를 읽어 이미 올린 사진을 되살림(그 id 의 보고 줄이 이미 있으면 상세로 보냄).

### 5-2 임대리스트 찾기 — `POST /api/withdrawal/lookup {assetId?, serial?, category?}`
1. 자산번호가 있으면 works `asset_code` 같음(대소문자 무시) → 있으면 그것.
2. 없으면 S/N: works 에 **느슨한 패턴**으로 후보(서버 쪽, 최대 50줄) → 받은 줄을 `serialKey` 로 **정확 비교**. serialKey 가 5글자 미만이면 찾지 않음("S/N 을 더 적어 주세요").
3. works 실패 → 사본에서 같은 순서, 응답에 `source:'rental_copy'` + 이유.
4. 정렬: 임대중 먼저 → 계약일 최근. 품목이 데스크탑·노트북·모니터가 아니면 `selectable:false`.
5. 응답 = 후보 목록(W30 칸만) + `state: found|none|error`. **error 를 none 으로 보지 않음**(화면은 "다시 찾기", 보내기 막음).

### 5-3 보내기 — `submitWithdrawalReport(id, draft)` (app/withdrawal/actions.ts)
1. 입력 검사(uuid, 기기 1~50, 품목, 칸 길이). 기기마다 `matched`(기록 id 있음) 또는 `not_in_list`(체크) 아니면 거절.
2. 사진: 저장소 `withdrawal/<id>/` 목록을 서버가 다시 읽어 **그 안의 경로만** 받음. 0장이면 거절.
3. 매칭 다시 확인: matched 기기의 기록 id 들로 works 한 번(`id in (…)`) — 실패면 사본. 기록의 자산번호·S/N(serialKey)이 기기 값과 맞는지(한쪽이 비면 통과). 다르면 저장 안 하고 `needRecheck`(화면이 다시 고르게). 둘 다 못 읽으면 거절.
4. 카톡 글을 서버가 만듦(`lib/withdrawal/message.ts` — 순수).
5. `is_test` = 카톡 스위치가 꺼져 있으면 true(서버가 정함).
6. **INSERT 한 줄**. 같은 id 가 이미 있으면(23505) 그 줄을 읽어 "이미 저장됨"으로 돌려줌.
7. 시험이 아니면 카톡(5-4). 응답 = `{ok, saved:true, kakao:'sent'|'failed'|'test', message, stockPending}`.
8. (③) 재고 스위치가 켜져 있고 `stock.want` 기기가 있으면 `after()` 로 5-5.

### 5-4 카톡 — `lib/messengerOutbox.ts enqueueOutbox(room, text)` + 차지
- `update sent_at = now() where id = ? and sent_at is null returning sent_at` → 0줄이면 "이미 보냄". 받은 문자열을 기억.
- outbox 한 줄 INSERT → 실패면 `update sent_at = null, kakao_error = '…' where id = ? and sent_at = <기억한 값>`.
- `retryWithdrawalKakao(id)` = 같은 길(아직 안 간 보고만). 반복문 안 INSERT 없음(보고당 1).

**글 모양**(빈 칸 "(미입력)"):
```
[IT 반출 보고] 11/30(일)
업체명 : OO상사
모델명 : 삼성 NT950XXX
시리얼 : ABC12345
자산번호 : A0001
요청자 : 홍길동
교체사유 : 계약 종료
작성자 : 홍길동

📷 현장사진 3장 모아보기:
https://<앱 주소>/album?id=<보고 id>
```
여러 대면 `업체명` 아래가 `기기 : 3대 (품목 / 모델명 / 시리얼 / 자산번호)` + `1) 노트북 / NT950XXX / ABC12345 / A0001 (고장)` … 줄. 임대리스트에 없는 기기는 줄 끝에 `(임대리스트 없음)`. 줄 이름 '교체사유'는 Q7 답대로.

### 5-5 IT재고 회수 입고(③) — `lib/withdrawal/stock.ts`
1. `listAllAssets()` 1번. 기기마다(순수 `stockRules.ts`): 자산번호(같은 번호가 두 탭이면 기기 품목 탭) → S/N 같음 → serialKey. 그 기기 품목 탭을 못 읽었으면 `error`("노트북 탭을 못 읽었어요").
2. 판정: 못 찾음 `not_found` · 줄 자산번호 빔 `no_asset_id` · 줄 자산번호 ≠ 보고 자산번호 `conflict` · 지금 위치가 허용 밖 `skipped`(W21) · 이미 목표 위치이고 비고에 같은 꼬리 → `applied`(안 씀).
3. 쓰기: `updateAssetInSheet(줄 자산번호, {...줄, location: 목표, history: 비고 + ' / ' + 꼬리}, 줄)` — 바뀐 칸만·수식 안 씀·쓰기 직전 다시 읽기는 함수가 함. S/N 으로 찾은 기기는 함수가 다시 읽은 줄의 S/N 도 맞는지 확인할 방법이 없으므로 **쓰기 전 `getAssetFromSheets` 로 줄을 한 번 더 읽어 serialKey 비교**(다르면 `conflict`).
   꼬리 = `yy.mm.dd 업체명 회수`(업체명의 `/`·`*` 는 뺌 — 비고의 `/` 나눔·`/*` 악성 표시를 안 건드리게).
4. `SheetWriteRefused` → `error`(이유 문구) — **applied 로 적지 않음**. 성공 → `logAssetMovement`(메모 "반출 보고 — OO상사 회수(고장)").
5. 기기마다 결과를 보고 줄에 바로 기록(`stock_applied` / `stock_issues`). 시작할 때 `stock_started_at`.
6. `retryWithdrawalStock(id, skip)` 6대씩, `previewWithdrawalStock(units)` = 1~2를 쓰기 없이(확인 단계 미리 보기, 읽기 1).
- 시트 한도: 보고 하나 = 읽기 1 + 기기마다 2(다시 읽기·확인) + 쓰기 1. 50대 보고는 6대씩 나눠 이어 감.
- 페이지(`app/withdrawal/**/page.tsx`)에서 시트를 읽지 말 것(액션의 revalidatePath 가 page 를 다시 그려 5탭을 또 읽음 — CLAUDE.md 속도 절). 미리 보기는 액션으로 필요할 때만.
- `maxDuration = 300`(응답 뒤 재고 넣기 — 확인서 상세와 같음).

### 5-6 OCR(②) — `POST /api/withdrawal/ocr {id, paths[]}`
1. `Sec-Fetch-Site`/`Origin` 확인, 경로가 `withdrawal/<id>/` 안인지, 보고당 12번.
2. `lib/ocr.ts` 의 한 함수(`callClaudeVision`)가 **부르기 전** `it_ocr_usage` 에 한 줄 → 오늘(한국 날짜) 줄 수 > 한도면 거절. 표가 없으면(42P01/PGRST205 만) 예전처럼 부름 + 로그, 그 밖의 표 오류는 거절.
3. 사진마다 판독(동시 3) → 순수 `ocrMerge.ts` 로 합침(칸마다 확신도 높은 값, 기기는 자산번호·serialKey 로 묶음) → "판독 제안" 돌려줌(값을 저장하지 않음).

### 5-7 요청자(②) — `POST /api/withdrawal/requester {name}`
서버가 인사DB `active_employees` 이름만 읽어(요청마다 — 작음, 보관 안 함) 순수 `requesterRules.ts` 로: 같음 → ok / 직함 떼면 같음 → 그 이름 추천 / 한/영 바꾸면 같음 → 추천 / 한 글자 차이 → 추천(최대 3). 못 읽으면 `unavailable`.

## 6. 화면 흐름

### 핸드폰(현장 — 한 화면 위에서 아래로, 맨 아래 붙는 단추 줄 `다음`/`보내기`, 입력 16px, 아래 안전 여백)
1. 홈 `📥 반출 보고 쓰기`(또는 메뉴 `반출 보고` → `＋ 새 반출 보고`).
2. **사진**: `📷 찍기` / `🖼 앨범에서 고르기` → "올리는 중 2/5" → 작은 사진 줄(② 사진마다 `OCR` 체크 + `🔎 체크한 사진 읽기`).
3. **기기**: 품목 칩 [데스크탑][노트북][모니터] · 자산번호 · S/N → 0.45초 뒤 아래에 기록 카드(업체·현장·임대중/종료·계약일·순번) `이 기록이 맞아요` / 못 찾으면 빨간 상자 + ☐ 임대리스트에 없는 기기예요 · ☐ 고장 · `＋ 기기 더`.
4. **업체·사람**: 업체·상호 전체·지역·순번(첫 기록에서 `채우기`) · 요청자(② "인사DB 확인됨 ✓ / 이 이름인가요? 홍길동") · 사유 칩(계약종료·교체·추심·고장·기타)+글 · 작성자(담당자 명단).
5. **확인**: 보낼 카톡 글 그대로 · (③) `📥 재고에 넣기` 켬 + 기기마다 "A0001 노트북 — 지금 임대중 → 오버홀대기 · 비고 + 26.11.30 OO상사 회수" / "IT재고에서 못 찾음 — 보고만 가요" · 시험 모드면 주황 띠 "시험 — 카톡·재고 안 씀".
6. `보내기` → 결과 화면: ✅ 카톡 보냄 / ⚠ "보고는 저장, 카톡 실패" `📋 글 복사` `🔁 카톡 다시 보내기` / 📦 재고 넣기 상자(3초마다).
7. 목록으로.

### PC
- 목록 `/withdrawal`: 표(`m-cards` — 핸드폰에선 카드). 칸: 회수일 · 업체 · 기기(대수·자산번호 앞 2개) · 요청자 · 작성자 · 카톡(보냄/실패/시험) · 재고(넣음 n/n · 안 넣음 n) · 임대리스트 없음 n. 칩 [전체][카톡 실패][재고 안 넣음][임대리스트 없음][시험] — `MobileFilterRows`.
- 새 보고: 왼쪽 사진, 오른쪽 기기·업체 칸(같은 단계, 한 화면).
- 상세 `/withdrawal/<id>`: 보고 내용·사진·카톡 상태·재고 상자·`📋 글 복사`·`🔁 카톡 다시 보내기`·`🔁 재고 다시 넣기`·`📦 입고 대장으로 넘기기`(Q11)·(④) `✏️ 고치기`.

## 7. 단계와 작업 분해 (조사 8)

공통: 단계마다 화면을 시험 모드로 배포 → 사용자 확인 → 스위치 켜기 커밋. 커밋·푸시 전후 deploy-check. 끝에 팀장이 `lib/releases.ts`·CLAUDE.md 새 절("반출 보고")·커밋 본문 `투입:`.

### ① 보고 + 사진 앨범 + 임대리스트 찾기(필수) + 카톡 — (지침 ①에 ②의 매칭을 당겨 옴: 매칭 없는 보고가 쌓이면 나중에 다시 맞춰야 해서)
| 누가 | 할 일 | 파일 |
|---|---|---|
| db-schema | §4 SQL 전체(②~⑤ 칸 포함) + 이름 상수 → **sql-review** | `supabase/withdrawal_schema.sql`, `lib/supabase/server.ts`(상수 2줄) |
| ui-designer | 보여 주기만 하는 부품(서버 호출 없음, props 만) + CSS + 메뉴·홈 단추 | `components/withdrawal/ui/PhotoStrip.tsx`·`UnitCard.tsx`·`RentalMatchBox.tsx`·`SendPreview.tsx`·`ResultBox.tsx`, `app/globals.css`(`.wd-*` + 맨 끝 핸드폰 블록 안), `components/Shell.tsx`(메뉴 한 줄), `components/home/HomeSections.tsx`(단추 하나) |
| developer A (서버) | 순수 함수 + 서버 + API | `lib/withdrawal/{types,config,serialKey,matchRules,message}.ts`(순수), `lib/withdrawal/{rentalLookup,store,album,storage}.ts`(server-only), `lib/messengerOutbox.ts`, `lib/works/client.ts`(새 함수 추가만), `app/withdrawal/actions.ts`, `app/api/withdrawal/{photo,lookup}/route.ts`, `app/album/page.tsx`(한 줄) |
| developer B (화면) | 상태·연결 부품 + 페이지 + 설명서 | `components/withdrawal/{WithdrawalForm,WithdrawalListPage,WithdrawalDetail}.tsx`, `app/withdrawal/page.tsx`·`new/page.tsx`·`[id]/page.tsx`, `lib/manual/docs/withdrawal.ts`(새), `lib/manual/index.ts`(ALL·ORDER) |
| integration-rules | 구현 **전**(설계 §8 A·C) · **후**(diff) — 카톡 | — |
| qa-checker | §7-QA ① | — |

### ② 사진 글자 읽기(OCR) + 요청자 확인
| 누가 | 할 일 | 파일 |
|---|---|---|
| developer A | OCR 한 곳 + 하루 한도 + 새 판독 문구, 반출 OCR API, 합치기, 인사DB 읽기·오타 추천 | `lib/ocr.ts`(fetch 두 개 → 한 함수, 기존 함수 이름·결과 모양 그대로), `lib/ocrGuard.ts`, `lib/withdrawal/ocrMerge.ts`(순수), `app/api/withdrawal/ocr/route.ts`, `lib/hr/employees.ts`(server-only), `lib/withdrawal/requesterRules.ts`(순수), `app/api/withdrawal/requester/route.ts` |
| ui-designer | 판독 제안 상자·요청자 추천 칩 | `components/withdrawal/ui/OcrSuggestBox.tsx`·`RequesterField.tsx` |
| developer B | 사진마다 OCR 체크·읽기 단추·제안 채우기·요청자 확인 연결 | `components/withdrawal/WithdrawalForm.tsx`, 설명서 |
| integration-rules | 해당 없음(외부 쓰기 없음 — 인사DB·Claude 는 읽기·판독) | |
| qa-checker | §7-QA ② — **기존 OCR 화면 4곳 회귀** 포함 | |
- 인사DB 키가 없으면 ②-가(OCR)만 먼저, ②-나(요청자)는 키를 받은 뒤.

### ③ IT재고 회수 입고
| 누가 | 할 일 | 파일 |
|---|---|---|
| developer A | **먼저 W25 따로 커밋**(출고 준비 회수 = 철수) → 재고 순수 규칙·쓰기·결과 기록·다시 넣기·미리 보기·입고 대장 넘기기, 홈 숫자 | `lib/shipmentPrep.ts`(`eventKindOf` 한 곳), `lib/withdrawal/stockRules.ts`(순수), `lib/withdrawal/stock.ts`(server-only), `app/withdrawal/actions.ts`(액션 추가), `lib/homeDashboard.ts`(`loadWithdrawalCard`) |
| ui-designer | 재고 미리 보기·결과 상자, 홈 카드 줄 | `components/withdrawal/ui/StockBox.tsx`, `components/home/HomeSections.tsx`(카드) |
| developer B | 확인 단계 미리 보기·결과 3초 읽기·다시 넣기·넘기기 단추 연결 | `components/withdrawal/WithdrawalForm.tsx`·`WithdrawalDetail.tsx`, `app/home/page.tsx`(카드 한 줄), 설명서(withdrawal·shipping 의 철수/회수 문장) |
| integration-rules | 구현 **전·후**(§8 B — IT재고 시트 쓰기, W25 출고 준비 재고 반영) | |
| qa-checker | §7-QA ③ | |

### ④ 보낸 보고 고치기
| 누가 | 할 일 | 파일 |
|---|---|---|
| developer A | `editWithdrawalReport`(updated_at 비교·edits·카톡 안 보냄·바뀐 기기만 다시 매칭), 자산번호 나중에 적기 검사, 편집에서 재고 넣기 = ③ 함수 | `app/withdrawal/actions.ts`, `lib/withdrawal/store.ts` |
| ui-designer | 고치기 화면 틀(핸드폰 아래 시트) | `components/withdrawal/ui/EditSheet.tsx` |
| developer B | 상세 고치기 연결 | `components/withdrawal/WithdrawalDetail.tsx`, 설명서 |
| integration-rules | 후(편집 → 재고 넣기 경로가 ③ 함수만 쓰는지, 카톡 안 감) | |
| qa-checker | §7-QA ④ | |

### ⑤ 출고 준비 리스트와 연결 (Q8 답 뒤)
| 누가 | 할 일 | 파일 |
|---|---|---|
| developer B | 철수·교체 줄 `📥 반출 보고`, 새 보고 미리 채우기(`?event=`), "반출 보고 ✅" 표시, 철수 줄 완료 보고 단추(Q8) | `components/shipmentPrep/ShipmentPrepPage.tsx`, `components/withdrawal/WithdrawalForm.tsx`, `app/withdrawal/new/page.tsx`, 설명서 shipping |
| developer A | 일정 → 업체·날짜·지역 읽기, 일정별 반출 보고 있음 읽기 | `lib/withdrawal/store.ts`, `app/withdrawal/actions.ts` |
| integration-rules | 후(출고 준비 카톡·재고 반영 코드가 안 바뀌었는지) | |
| qa-checker | §7-QA ⑤ | |

### 7-QA 검사 목록
- **공통**: `npx tsc --noEmit`, `npm run build`(prebuild 커밋 기록·설명서 key/id 검사), 바뀐 파일이 그 단계 범위 안인지, 비밀값·실제 상호/이름/시트 ID 없음, 'use server' 파일에 async 함수만 export, 오류 로그 code 만, 핸드폰 640px(m-cards·16px 입력·아래 단추 줄이 홈바에 안 가림 — 배포 화면 Playwright).
- **①**: 순수 함수 Node 시험 — serialKey(괄호·첫 낱말·O/0·소문자·빈 값), 정렬(임대중·계약일), 글 모양(1대·여러 대·빈 칸 "(미입력)"·임대리스트 없음). 사진 0장 거절, 매칭 안 한 기기 거절, 체크한 기기 통과, 같은 id 두 번 보내기 = 한 줄, 서버 재확인이 다른 기록 id 거절, works 실패 → 사본 띠, 둘 다 실패 → 거절. 시험 모드에서 outbox 호출 0(코드로 확인 — 실제 발송 금지). 보낸 보고 사진 지우기 거절. `/album?id=` 가 출고 준비 앨범도 그대로 열림. 응답에 키맨·전화 없음.
- **②**: 하루 한도 넘으면 거절(가짜 개수로), 표 없을 때 기존 OCR 동작 그대로, 판매·실재고·입고 사진 일괄·간단 등록 OCR 결과 모양 그대로, 다른 사이트 요청 거절, 경로가 다른 보고 폴더면 거절. 요청자 규칙 시험(QKRALS→박민 꼴·한 글자·직함·빈칸), 응답에 명단 전체 없음.
- **③**: stockRules 시험(자산번호·S/N·serialKey 찾기, 두 탭 중복, 허용 위치 4가지·그 밖 skipped, 이미 반영 = 안 씀, 꼬리에서 `/`·`*` 빠짐), 못 읽은 탭 = error(not_found 아님), `SheetWriteRefused` → issue, 줄 자산번호 빔·다름 → 안 씀, `updateAssetInSheet` 에 before 넘김·category 그대로. W25: `eventKindOf('…/회수(현장)/…') === '철수'`, 납품·교체 제목 결과는 예전과 같음.
- **④**: updated_at 다르면 거절, 편집 저장에 outbox 호출 0, 자산번호 나중에 적기(다른 기기 번호 막음), edits 에 값 없음.
- **⑤**: 출고 준비 화면 납품·교체 흐름 그대로, `?event=` 미리 채우기, 출고 준비 카톡·재고 코드 diff 0.

## 8. 연동 규칙 기준 (integration-rules 가 이 기준으로 전후 검사)
- **A 카톡(①~)**: 방 이름 상수 하나(사용자가 Q6 에서 확인한 글자 그대로) · 보고당 outbox INSERT 최대 1번(반복문 안 INSERT 없음) · `sent_at is null` 조건부 차지 → 실패면 차지한 값일 때만 되돌림 · 편집·재고 다시 넣기는 outbox 안 부름 · 시험 모드에서 outbox 안 부름 · 키는 `MESSENGER_SUPABASE_ANON_KEY` 환경값 · 원본 백오피스 Supabase 안 건드림 · 출고 준비 `enqueueOutbox`·'! IT 출고' 경로 diff 0.
- **B IT재고 시트(③~)**: 위치·비고 두 칸만 · `updateAssetInSheet` 에 before(방금 읽은 줄) · category 안 바꿈 · 자산번호 칸 안 씀 · 쓰기 전 그 줄 다시 읽기(함수) + S/N 매칭은 serialKey 재확인 · 보고당 `listAllAssets` 1번(반복문 안 시트 읽기는 기기마다 줄 1개만) · 못 읽은 탭 ≠ 없음 · 거절·실패를 applied 로 안 적음 · `stock_applied` 로 다시 넣기 중복 없음 · 허용 위치 밖이면 안 씀 · 결과 보관(캐시) 없음 · W25 고친 뒤 출고 준비 납품·교체 재고 반영 대상이 예전과 같음.
- **A 보강(2026-11-30 integration-rules 구현 전 검사)**: 방 이름 상수 반출 쪽 한 곳 `'! IT 반출'` · 차지 전에 줄을 읽어 is_test 면 `kakao:'test'`(스위치는 INSERT 때만, retry 는 줄의 is_test 만 — 시험 보고 retry 거절) · retry 는 저장된 message 그대로 · 되돌림 실패 → `kakao_error` "되돌림 실패"(수동 확인) · outbox fetch `AbortSignal.timeout(8000)`, 재시도 없음 — 타임아웃·연결 끊김은 되돌리지 않고 "발송 여부 확인", 400·401·403 만 되돌림 · 차지 성공 뒤 sent_at 다시 안 씀(kakao_error·kakao_tried_at 만) · submit·retry 가 한 함수 길, `enqueueOutbox` import 는 이 둘뿐 · `kakao_error` 엔 HTTP 상태·PostgREST code 만 · `lib/messengerOutbox.ts` = server-only(‘use server’ 아님), 환경값 2개, 호출 1번 = INSERT 1줄, export 는 enqueueOutbox 하나 · 화면이 보낸 isTest 무시, 23514 는 code 로그만.
- **C 공통**: works·사본·인사DB 는 읽기만(쓰기 코드 0) · 로그·응답에 code 만 · 시험 중 실제 카톡·시트 쓰기 금지.

## 9. 위험

1. **카톡 방 이름 한 글자 차이** — '! IT 반출' 과 실제 방 이름이 다르면 봇이 못 보냄(outbox 에 조용히 쌓일 수 있음 — 봇 동작은 아직 확인 못 함). → Q6 로 글자 확정 + 봇 초대 확인 + 켜기 전 사용자 허락 받고 시험 글 한 번. 홈 "카톡 발송 대기" 숫자로 확인.
2. **IT재고 잘못된 줄·되돌림** — S/N 표기 차이 매칭이 다른 기기를 고름 / 이미 선반에 올린 기기를 늦은 보고가 오버홀대기로 / **출고 준비 '회수' 제목 일정이 납품으로 읽혀 회수 기기를 '임대중'으로 되돌림(지금 있는 버그)**. → serialKey 재확인, W21 허용 위치, W25 를 ③ 전에.
3. **로그인 없는 공개 앱** — OCR 비용(지금도 열려 있음), 가짜 보고(켜진 뒤엔 카톡이 감), 사진 저장소에 아무나 올리기, 인사DB 명단 노출. → W17 하루 한도·W18 명단 안 보냄·§3-4. 로그인 붙일 때 같이 막을 곳을 CLAUDE.md 에 적음.
4. 같은 회수를 두 번 보고(출고 준비 철수 완료 보고 '! IT 출고' + 반출 보고 '! IT 반출') — ⑤ 전까지는 설명서로, ⑤에서 단추로(Q8).
5. 카톡 넣기 요청이 실제로는 들어갔는데 응답만 실패하면 되돌린 뒤 다시 보내기로 두 번 갈 수 있음(출고 준비와 같은 남은 위험).
6. works 가 느리거나 막힘 → 사본(늦을 수 있음 — 띠로 알림). 사본도 막히면 보내기 막힘(우리 DB 가 막힌 것과 같음).
7. 입고 대장 렌탈입고예정(예전 방식 "철수 확인서 간단 등록")과 두 길 — 둘 다 하면 입고완료가 위치를 다시 바꿈. → 설명서에 "반출 보고를 쓰면 간단 등록의 철수는 안 해도 돼요". 같은 자산번호의 입고대기 줄이 있으면 상세에 알림(읽기만, ③).
8. 보내기 전에 올리고 버린 사진이 저장소에 남음(지우기는 범위 밖 — 용량 작음).
9. 응답 뒤 재고 넣기(`after()`)가 끊기면 결과 없음 → 5분 "끊김" + 다시 넣기.

## 10. 열린 질문 — 사용자에게 한 번에 (추천안 먼저)

- **Q6 카톡방 이름 글자** — 추천: **카톡에서 방 이름을 그대로 복사해 알려 주세요.** 적어 주신 건 `! IT 반출`(느낌표 바로 뒤 IT, 한 칸, 반출)인데, 출고 방은 `! IT 출고`(느낌표 뒤 한 칸)라 한 글자라도 다르면 봇이 못 보내요. 그 방에 봇을 초대해 주세요. 켜기 전에 시험 글 한 번 보내도 될까요?
- **Q7 한 보고에 기기 여러 대** — 추천: **한 업체에서 한 번 가져온 것 = 보고 하나(기기 여러 대), 카톡 한 번.** 1대면 받은 지침 글 모양 그대로예요. 카톡 글의 '교체사유' 줄 이름은 → 추천 **'회수사유'** (그대로 '교체사유'도 돼요).
- **Q8 출고 준비 리스트의 철수 일정** — 추천: **철수는 앞으로 반출 보고 하나로.** 출고 준비 리스트 철수 줄의 `📷 완료 보고` 자리에 `📥 반출 보고`를 두고(⑤), 교체 줄엔 둘 다(새 기기 = 완료 보고, 가져온 옛 기기 = 반출 보고). 지금 철수 일정의 완료 보고를 쓰고 계신지도 알려 주세요.
- **Q9 IT재고 위치가 '임대중'이 아닐 때** — 추천: **안 바꾸고 알려 줌.** 지금 위치가 임대중·빈 칸·오버홀대기·수리대기일 때만 바꿔요. 이미 선반(예: J2)이나 판매로 돼 있으면 "지금 위치 J2 라 안 바꿨어요"만 보여 줘요.
- **Q10 인사DB 키** — 추천: **인사관리시스템 관리자에게 "인사DB 주소 + 재직자 이름만 읽는 키"를 받아 주세요**(복합기 백오피스에 붙인 분). 받기 전엔 요청자를 그냥 적게 하고 "확인 안 함"으로 표시해요.
- **Q11 IT재고에 없는 기기** — 추천: **1차엔 IT재고에 새 줄을 안 만들고 `📦 입고 대장으로 넘기기`**(렌탈입고예정 한 줄 → 지금처럼 입고완료 때 시트에 등록). 앱이 만든 새 줄엔 시트 자동 계산 칸이 없어서예요. 바로 IT재고에 새로 넣는 건 나중에.
- **Q12 누가 보고하나요** — 추천: **IT팀원(출고 준비 담당자 명단에서 작성자 고르기 + 직접 입력).** 배송 기사님도 쓰시면 알려 주세요(그분들께 앱 주소·설치 안내가 필요해요).

## 11. 하지 않을 것 (범위 밖)

- 복합기·주변기기 반출(복합기는 복합기 백오피스 그대로).
- 고장 기기 구글시트 기록(Q5), 수리 접수·수리 캘린더 연결.
- 임대리스트(works)·사본에 쓰기(종료 처리 등), 영업 쪽 되돌려 쓰기.
- 1차 IT재고 새 줄 만들기(Q11 — 입고 대장으로 넘김), 자산번호 칸 쓰기.
- 출고 준비 완료 보고의 카톡·재고 반영 코드 바꾸기(W25 회수 판정 한 곳만), 출고 준비 `enqueueOutbox` 합치기(나중).
- 버린 사진 정리, 보낸 보고 지우기, "[수정] 다시 보내기".
- 영업 철수 확인서(영업 웹앱에서 들어온 "따로 보기")에서 기기 불러오기 — OCR 없이 채울 수 있는 좋은 다음 후보지만 이번엔 안 함.
- 로그인·권한(맨 마지막 — 붙일 때 `/withdrawal`·사진·OCR·인사DB 확인을 같이 막을 것).
- 자산 상세·자산 이력 화면에 반출 보고 카드(③의 자산 이력 한 줄로 대신).
