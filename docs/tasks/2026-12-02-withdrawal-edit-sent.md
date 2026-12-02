[기획실 도면우]

# 보낸 반출 보고 — 취소·같은 사진으로 다시 쓰기 (+ 다음에 작은 고치기) — 설계안 (2026-12-02)

사용자 요청(2026-12-02):
① "현장 실무자가 영업 확인서가 **없는** 다른 현장 회수인데, 착각해서 다른 업체의 영업 철수 확인서를 골라 반출 보고를 **보내 버렸다** — 보낸 보고는 고칠 수가 없으니 고칠 수 있게 해 달라"
② "반출 보고도 실수할 수 있으니 **삭제하고 다시 올리게**도 해 달라"
(이 문서엔 실제 상호·현장·사람·자산번호를 쓰지 않음 — 잘못 고른 확인서의 업체 = **OO상사**, 실제로 회수한 현장 = **△△상사**, 번호 예시 A0001)

크기: **큰 일(중간)** — SQL 블록 D 한 번(칸 4개) + 서버 액션 3개 + 화면 세 곳(상세·목록·새 보고) + 카톡 글 한 줄(정정) + IT재고 비고 규칙 한 곳.
외부 쓰기가 바뀜(카톡 글·IT재고 비고) → **integration-rules 전후**, 새 SQL → **db-schema → sql-review**. 사용자 답이 빨리 오면 오늘 배포 가능(팀 전체 반나절).

---

## 사용자 답 (2026-12-02 — "추천안대로 진행해", 아래 표보다 우선)

| Q | 답 |
|---|---|
| Q1 지우기 vs 취소 | **취소(숨김)** — 기록·사진 링크 남김, `↩ 취소 되돌리기` |
| Q2 취소 알림 | **다시 쓴 보고 카톡 글 맨 위 정정 한 줄**(카톡 보고당 1번), 취소만 할 땐 `📋 취소 안내 글 복사` |
| Q3 IT재고 이미 바뀐 것 | **같은 기기는 앱이 비고 꼬리 바꿔 씀(위치 그대로), 안 들어온 기기는 목록만 → 사람이** |
| Q4 범위 | **오늘은 취소 + 같은 사진으로 다시 쓰기만**(작은 고치기는 다음에) |

---

## 맨 위 요약

1. 보낸 보고는 **그 자리에서 고치지 않고 "취소 → 같은 사진으로 다시 쓰기"** 로 바로잡는다(추천 B, §2 비교). 다시 쓴 보고는 지금 보내기 길을 그대로 탐 — 임대리스트 다시 확인(W7)·확인서 검사·카톡 한 길·재고 반영을 **새로 만들지 않음**.
2. "지우기" 대신 **취소** — 목록에서 숨기고 기록·사진 링크는 남김(카톡에 나간 사진 모아보기 링크가 안 깨지고, 누가·왜 취소했는지 남음). 쓰는 사람 눈엔 지우기와 같음.
3. 취소하는 순간 그 보고가 고른 **영업 확인서가 바로 풀림**(다음 보고의 🔒 잠금, `/confirm-form` 의 "📥 반출 끝" 표시가 사라짐) — 보고 줄의 `confirm_ids` 를 비워서. 어느 확인서였는지는 사본(`confirms`)에 남음.
4. `✍ 같은 사진으로 다시 쓰기` = 서버가 현장 사진을 새 보고 폴더로 **복사**(원본 그대로), 기기 칸(번호·상태·부속품·재고 위치)을 미리 채운 새 보고 화면. **확인서는 처음부터 다시 고름**(사고 원인), 임대리스트 기록도 다시 이음.
5. 다시 쓴 보고의 카톡 글 맨 위에 **`※ 정정 — 앞서 보낸 12/2(화) OO상사 반출 보고(3대)는 잘못 올려 취소했어요`** 한 줄. 카톡은 여전히 **보고당 1번**, 보내는 코드(`deliverWithdrawalKakao`) 변경 0.
6. IT재고: 다시 쓴 보고가 재고에 넣을 때 비고의 **잘못된 꼬리 `yy.mm.dd OO상사 회수` 를 맞는 꼬리로 바꿔 씀**(꼬리가 두 번 붙지 않게). 위치는 그대로(기기가 실제로 들어왔으니). 취소한 보고에만 있던 기기(= 실제로 안 들어온 기기)는 **목록만 보여 주고 사람이 IT 재고 화면에서 되돌림** — 예전 위치를 기록해 두지 않아서 앱이 모름.
7. 로그인 전이라 막는 장치: 이유 칩 필수 + 취소하는 사람 이름 + **보고의 업체명을 똑같이 입력**, 취소 기록(누가·언제·이유)은 안 지워짐, 잘못 취소했으면 `↩ 취소 되돌리기`.
8. 표: **SQL 블록 D** — `voided_at`·`voided_by`·`void_reason`·`replaces_id` 4칸 + DB 검사 "보낸 보고(시험 아님)만 취소". 데이터 바꾸는 문장 없음.
9. 업체·확인서·기기까지 **그 자리에서 고치기(A)는 안 함**(카톡·재고·잠금·기기 열쇠가 얽혀 보내기 검사를 하나 더 만들어야 함). 원하시면 다음에 **작은 고치기** = 요청자·사유·작성자·특이사항·부속품·메모처럼 카톡·재고와 상관없는 칸만(Q4).
10. 이 설계는 원 설계 ④(`2026-11-30-it-withdrawal-report.md` **W26** "보낸 보고 편집")를 **대체**(사용자 승인 시). W9 "편집은 카톡 안 보냄" 정신은 유지(취소·되돌림·작은 고치기는 카톡 0, 정정은 새 보고의 글로).

---

## 오늘 바로 — 최소 경로

**지금 당장(코드 0 · 5분 — 팀장이 사용자에게 안내)**
1. 카톡방 `! IT 반출` 에 사람이 직접 한 줄: "앞서 올린 OO상사 반출 보고는 다른 현장(△△상사) 것을 잘못 올렸어요 — 앱 고친 뒤 다시 올릴게요."
2. 그 보고는 그대로 둠(앱에서 지울 수도 없음 — W15). **사진이 다시 쓰기의 재료**.
3. IT재고 시트 비고는 아직 손대지 않아도 됨 — 다시 쓴 보고가 꼬리를 바꿔 씀(V14). 단, 보고의 기기 번호 중 **실제로 안 들어온 기기**(OO상사 확인서 줄 값이 그대로 들어간 것 — 사진의 라벨과 번호를 대 보면 앎)가 있으면 그 기기의 위치·비고는 지금 사람이 IT 재고 화면에서 되돌려도 됨(앱과 안 부딪힘).
4. `/confirm-form` 에서 OO상사 철수 확인서가 "반출 끝"으로 접혀 보이는데 **아직 안 끝난 것**. 배포 전에 OO상사 진짜 회수를 보고해야 하면 → (급할 때만) 팀장이 sql-review 를 거친 한 줄 SQL(그 보고 줄의 `confirm_ids` 만 `'{}'` 로)을 사용자에게 건넴 — 뒤에 배포될 취소 기능과 부딪히지 않음(V5 와 같은 값).

**오늘 배포(B1 — §5 작업 분해)**: SQL 블록 D → 🚫 취소·↩ 되돌리기 → ✍ 같은 사진으로 다시 쓰기 → 정정 줄 → 꼬리 바꿔 쓰기.
그 보고 처리 순서: 상세 `🚫 이 보고 취소하기`(이유 "다른 현장·업체를 잘못 고름") → `✍ 같은 사진으로 다시 쓰기` → `확인서 없이 쓰기` → 기기마다 임대리스트 기록 확인 → 보내기(카톡 정정 + IT재고 꼬리 교체) → 취소한 보고의 "직접 확인" 기기만 사람이 정리.
**줄일 수 있는 것**(시간이 모자라면): V14 꼬리 바꿔 쓰기를 빼면 비고에 꼬리가 두 개(`… / 26.12.02 OO상사 회수 / 26.12.02 △△상사 회수`) → 사람이 옛 꼬리를 지움. V15 의 `IT재고 지금 값 보기` 단추도 뺄 수 있음.

---

## 사용자에게 물을 것 (한 번에 — 쉬운 말, 추천이 첫 번째)

**Q1. 보낸 보고를 "진짜 지우기" 할까요, "취소(숨김)" 할까요?**
- **(추천) 취소** — 목록에서 숨기고, 카톡에 나간 사진 링크는 계속 열려요(맨 위에 "취소된 보고" 표시). 누가·언제·왜 취소했는지 남고, 잘못 취소하면 되돌릴 수 있어요. 쓰는 분 눈엔 지우기와 같아요.
- 진짜 지우기 — 카톡의 사진 링크가 "앨범을 찾을 수 없어요"가 되고, 어떤 기기의 IT재고를 바꿨는지 기록도 사라져요. 로그인이 없어 아무나 지울 수 있는 것도 걱정이에요.

**Q2. 취소를 카톡방에 어떻게 알릴까요?**
- **(추천) 다시 쓴 보고의 카톡 글 맨 위에 "※ 정정 — 앞서 보낸 OO상사 보고는 잘못 올려 취소했어요" 한 줄** — 카톡은 지금처럼 보고 한 번에 한 번이에요. 다시 안 쓰고 취소만 할 때(두 번 올림 등)는 `📋 취소 안내 글 복사`로 사람이 붙여 넣어요.
- 취소할 때마다 앱이 따로 "취소했어요" 카톡을 보냄 — 카톡이 두 번(취소 + 새 보고) 가고, 카톡 보내는 길이 하나 늘어 만들고 검사할 게 많아져요.

**Q3. IT재고 시트에 이미 바뀐 것은 누가 고칠까요?**
- **(추천) 같은 기기는 앱이, 안 들어온 기기는 사람이** — 다시 쓴 보고에 같은 기기가 있으면 앱이 비고의 `26.12.02 OO상사 회수` 를 `26.12.02 △△상사 회수` 로 바꿔 써요(위치는 그대로). 취소한 보고에만 있던 기기(실제로 안 들어온 기기)는 앱이 목록만 보여 드리고, 위치(대개 `임대중`)·비고는 IT 재고 화면에서 직접 되돌려요(예전 위치를 앱이 기록해 두지 않아서 짐작으로 쓰지 않아요).
- 전부 사람이 — 앱은 시트를 안 건드리고, 비고에 꼬리가 두 개 붙으면 사람이 옛 것을 지워요.

**Q4. 무엇부터 만들까요?**
- **(추천) 오늘은 "취소 + 같은 사진으로 다시 쓰기"만** → 쓰다 보니 필요하면 다음에 **"작은 고치기"**(요청자·사유·작성자·특이사항·부속품·메모 — 카톡·재고가 안 바뀌는 칸. 업체·확인서·기기 번호가 틀리면 지금처럼 취소하고 다시 쓰기).
- 둘 다 지금 — 하루쯤 더 걸려요.
- 업체·확인서·기기까지 그 자리에서 고치기 — 카톡 정정·재고 꼬리·확인서 잠금을 고칠 때마다 다시 맞춰야 해서 만들 게 가장 많고, 실수할 곳도 많아요.

---

## 결정 표 (V — 맨 위 사용자 답이 오면 그게 우선)

| # | 결정 | 상태 | 이유 |
|---|---|---|---|
| **V1** | 보낸 보고는 **취소 + 다시 쓰기(B)**. 그 자리 고치기(A)는 안 함 | 추천(**Q4**) | §2 비교. 보내기 검사 한 길 유지, 나간 카톡 글을 바꾸지 않음 |
| **V2** | 취소 = **표시**(`voided_at`), 진짜 지우기 아님. 취소한 보고는 지울 수 없음(W15 그대로) | 추천(**Q1**) | 감사·카톡 사진 링크·IT재고 흔적·되돌리기 |
| **V3** | 취소 조건(서버가 확인): 보고 있음 · 시험 아님 · `sent_at` 있음(카톡 '보냄'·'확인 필요') · 아직 취소 안 됨 · **재고 넣는 중 아님**(`stockRunInProgress`) · 카톡 처리 중 아님(`kakao_error` 가 처리 중 표시이고 `kakao_tried_at` 2분 안이면 거절) · 화면이 본 `updated_at` 과 같음. **안 보낸·시험 보고는 지금처럼 🗑 지우기**(취소 단추 안 보임) | 확정 | 카톡 되돌림 경로·재고 실행과 안 엇갈리게 |
| **V4** | 취소 입력: 이유 칩 [다른 현장·업체를 잘못 고름] [기기를 잘못 적음] [두 번 올림] [기타] + 글(기타면 필수, 100자) · **취소하는 사람**(담당자 명단 + 직접, 20자) · 확인 칸에 **보고의 업체명을 똑같이**(업체명이 비면 `취소`). 서버가 다시 검사(`voidRules.checkVoidInput`) | 추천 | 로그인 전 — 확인서리스트 탭 지우기(탭 이름 똑같이)와 같은 방식 |
| **V5** | 취소 = 조건부 update **한 번**: `voided_at=now`, `voided_by`, `void_reason='칩 — 글'`, **`confirm_ids='{}'`**, `edits += {at, by, fields:['취소']}` — `.eq('updated_at', 화면 값).is('voided_at', null).eq('is_test', false).not('sent_at','is',null)`. 0줄이면 "그 사이 바뀜 — 다시 읽어 주세요". 카톡·시트·저장소에 아무것도 안 씀 | 확정 | `confirm_ids` 를 비우는 이유 ↓ |
| | ↳ 잠금(`confirmSource.earlierReportsByConfirm`)과 반출 끝(`returnProgressSource.returnProgressForConfirms`)이 **둘 다 `confirm_ids` 겹침(overlaps)으로 보고를 찾음** → 비우면 두 파일·`/confirm-form` 코드 **diff 0** 으로 바로 풀림. `confirms` 사본(확인서 id·줄)·`missing_units`·`units[].confirmLine` 은 기록으로 그대로 | | |
| **V6** | 취소한 보고에서 막는 것: 🔁 재고 다시 넣기·위치 넣기·📦 입고 대장 넘기기 = 서버 거절 + `claimStock` 조건에 `voided_at is null`(DB 단에서 시작 불가) · 📄 확인서 그림 붙이기 = `confirm_ids` 가 비어 지금 코드가 저절로 거절 · 🔁 카톡 다시 보내기 = `sent_at` 이 있어 원래 안 감(화면에서 단추만 숨김) · 🗑 지우기 = 원래 거절. **카톡 함수(`deliverWithdrawalKakao`·`confirmWithdrawalKakaoManually`) diff 0** | 확정 | |
| **V7** | `↩ 취소 되돌리기`: 대신 쓴 보고(취소 안 된 것)가 없고, 이 보고 기기가 들어간 확인서 줄을 그 사이 **다른 보낸 보고가 가져가지 않았을 때만**(`earlierReportsByConfirm(사본 id들, {excludeReportId})` — 이미 있는 옵션). `confirm_ids` = 사본 id 로 되돌림, `voided_*` 비움, `edits += '취소 되돌림'`. 조건부 update | 추천 | 로그인 전 — 잘못 누른 취소의 출구 |
| **V8** | 보이기: **목록** 기본 숨김 + 칩 `취소 n`(누르면 회색·`취소` 딱지로 보임), "재고 안 넣음 n대" 셈에서 뺌. **상세** 맨 위 회색 띠(언제·누가·이유·`대신 쓴 보고 →`). **앨범**(`/album?id=`) 맨 위 "취소된 보고예요" 띠 + 대신 쓴 보고 앨범 링크, **확인서 그림은 숨김**(잘못 고른 확인서 — 파일은 저장소에 남김), 현장 사진은 그대로 | 추천 | 카톡 링크를 누른 사람이 헷갈리지 않게 |
| **V9** | `✍ 같은 사진으로 다시 쓰기`(서버 액션): ① 취소된 보고 · 대신 쓴 보고(취소 안 된 것) 없음 ② 새 id(`createWithdrawalId`) ③ 현장 사진(`photos` 칸 — cf- 확인서 그림 **제외**)을 `storage.copy` 로 `withdrawal/<새 id>/<원래 13자리 시각>-<새 16진 12자>.jpg`(3장씩 동시, 40장까지). 이름이 지금 규칙(`FILE_NAME`) 그대로라 사진 목록·보내기 검사 변경 0. 원본은 안 건드림. 못 옮긴 장이 있으면 "n장 못 옮김 — 직접 올려 주세요"(막지 않음) ④ 미리 채울 칸 돌려줌 | 추천 | 현장 카메라로 찍은 사진은 폰 앨범에 안 남는 경우가 많음(입력 capture) — 다시 찍기 어려움 |
| **V10** | 미리 채울 칸(순수 `voidRules.carryDraft`): 기기마다 품목·모델·자산번호·S/N·상태·부속품·메모·재고(want·location). **임대리스트 기록(chosen)·확인서 줄·사진 칩은 안 옮김**. 머리 = 회수일·요청자·사유·특이사항, 업체·상호 전체·지역·순번은 취소 이유가 "다른 현장·업체를 잘못 고름"이면 **비움**, 그 밖이면 옮김. 작성자 = 그 기기에 기억된 이름. flow = **`pick`(확인서 고르기부터)**. 화면은 지금의 **되살리기 길 그대로**(브라우저 기억에 넣고 `/withdrawal/new?id=<새>&replaces=<옛>` 로 → 묶어서 찾기 자동, 확인서를 고르면 번호 맞는 기기가 그 줄로 옮겨 감 — 지금 `addConfirm`) | 추천 | 사고 원인이 확인서를 잘못 고른 것 — 저절로 같은 확인서를 다시 붙이지 않음. W7 은 서버가 그대로 |
| **V11** | 보내기에 `draft.replacesId`: uuid 꼴 → 옛 보고 읽기 → 취소됨 · 시험 아님 · 대신 쓴 보고(취소 안 된 것, 자기 아님) 없음 → 아니면 **아무것도 안 쓰고 거절**. 통과하면 INSERT 에 `replaces_id`, 글에 정정 줄. 나머지 순서·검사·카톡 한 길 그대로. 두 화면이 동시에 대신 보고를 보내는 경쟁은 안 막음(드묾 — 둘째를 취소). **unique 색인 안 씀**(지금 `insertWithdrawalReport` 가 23505 를 "같은 id 이미 저장"으로 읽어서 부딪힘) | 확정 | |
| **V12** | 정정 줄: `buildWithdrawalMessage` 선택 입력 `replaces {date, company, count}`. 있으면 첫 줄 `[IT 반출 보고 · 정정] 12/2(화)` + 둘째 줄 `※ 정정 — 앞서 보낸 12/2(화) OO상사 반출 보고(3대)는 잘못 올려 취소했어요. 이 글이 맞는 보고예요.` **없으면 지금 글과 글자까지 같음**(Node 비교 — 기존 예시 3개 + 확인서 있는 글) | 추천(**Q2**) | 카톡 1번으로 정정 |
| **V13** | `📋 취소 안내 글 복사`(카톡 안 보냄): `[IT 반출 보고 취소] 12/2(화) OO상사 반출 보고(3대)는 잘못 올려 취소했어요(이유). 다시 올리면 '정정'으로 올라가요.` — 다시 안 쓰고 취소만 할 때 사람이 붙여 넣음 | 추천(**Q2**) | |
| **V14** | **IT재고 꼬리 바꿔 쓰기** — 대신 쓴 보고(`replaces_id` 있음)의 재고 실행만: `oldTail = stockTail(옛 회수일, 옛 업체명)`. 비고를 `/` 로 나눈 토막(앞뒤 공백 뗌) 중 oldTail 과 **똑같은 토막이 딱 하나**면 그 토막을 새 꼬리로(새 꼬리가 이미 다른 토막에 있으면 그 토막만 뺌), **0개면 지금처럼 끝에 붙임**, **2개 이상이면 그 기기는 안 쓰고** issue(`error` "비고에 같은 글자가 여러 번 — IT 재고 화면에서 직접"). oldTail = 새 꼬리(같은 날·같은 업체)면 지금 규칙 그대로. 위치 판정(허용 넷·이미 목표·S8 순서)·`updateAssetInSheet(번호, {...방금 읽은 줄, location, history}, 방금 읽은 줄)` 두 칸 쓰기 **그대로**. `replaceTail` 이 없으면 `judgeStockRow` 결과가 **지금과 같음**(Node 비교) | 추천(**Q3**) | 꼬리가 두 번 붙지 않게. 위치는 실제 들어온 기기라 맞음 |
| **V15** | 취소한 보고 상세 "📦 IT재고에서 바뀐 기기" 상자: `stock_applied` 기기마다 — 대신 쓴 보고에 같은 기기(자산번호 같음 또는 serialKey 같음)가 있으면 "새 보고가 이어받음", 없으면 **"직접 확인 — 실제로 안 들어온 기기면 IT 재고 화면에서 위치(대개 임대중)와 비고의 `yy.mm.dd OO상사 회수` 를 지워 주세요"**. `📦 IT재고 지금 값 보기`는 누를 때만 `listAllAssets` 1번(읽기만 — `previewWithdrawalStock` 과 같은 길, page 에서 시트 안 읽음) | 추천(**Q3**) | 예전 위치 기록이 없음(`logAssetMovement` 도 from 을 null 로 적음) |
| **V16** | 기록: 취소·되돌림은 `edits` 에 `{at, by, fields:['취소'|'취소 되돌림']}`(모양 그대로 — 값 없음), 이유 글은 `void_reason` 칸. 서버 로그엔 code 만 | 확정 | W26·§7-QA "edits 에 값 없음" |
| **V17** | **(다음 — Q4)** 작은 고치기: 요청자·사유·작성자·특이사항, 기기마다 부속품·메모. 카톡 안 보냄 · 시트 안 씀 · 저장된 카톡 글(`message`) 안 바꿈(나간 글의 기록 — 상세엔 "보낸 뒤 고친 칸" 표시). 조건부 update + `edits {fields}`. **업체·회수일·확인서·기기 번호·품목·상태·재고 위치는 안 됨** → 취소하고 다시 쓰기 | 추천(**Q4**) | 비고 꼬리·카톡·잠금과 안 얽히는 칸만 |
| **V18** | 원 설계 **W26 대체**. W26 의 "자산번호 나중에 적기"는 범위 밖(필요하면 따로) | 추천 | |

---

## 1. 한 줄 목표와 쓰는 사람

- **목표**: 잘못 보낸 반출 보고를 **취소**하고, 같은 사진으로 **맞는 보고를 다시 보내**, 카톡·영업 확인서·IT재고에 남은 잘못을 정리한다.
- **쓰는 사람**
  - PC(주로 취소): 사무실 IT팀 — 카톡방에서 잘못을 알아챔 → 상세에서 취소 → IT재고 "직접 확인" 기기 정리.
  - 핸드폰(주로 다시 쓰기): 현장 실무자 — 기기 앞에서 `✍ 같은 사진으로 다시 쓰기` → 확인서 없이 → 보내기. 현장이 바로 알아채면 핸드폰에서 취소도.

## 2. 조사 결과 · 방식 비교

### 2-1 지금 상태(코드 확인)
- 보낸 보고는 고칠 길이 없음. `deleteUnsentWithdrawalReport` 는 `sent_at is null` 만 지움(W15). `edits` 칸(배열)은 ① SQL 때 만들어 뒀고 아무도 안 씀.
- 사고 보고에서 이미 일어난 일:
  - **카톡**: 저장된 `message` 그대로 `'! IT 반출'` 에 감(OO상사·확인서 줄 포함). 지울 수 없음.
  - **영업 확인서**: `confirm_ids` 에 OO상사 철수 확인서 → 다음 보고에서 그 줄들 🔒 잠금(시험 아닌 보고) + `/confirm-form` 에 "반출 끝/일부"(철수 줄이면 접힘) — OO상사 진짜 회수를 그 확인서로 못 씀.
  - **기기 match**: 확인서 줄 기기는 OO상사 순번의 임대리스트 기록(`via:'confirm_seq'`)이 붙었거나 `confirm_only`.
    기기 번호가 **확인서 줄 값으로 미리 채워진 채**(`unitFromLine` — `이 줄로 들어옴`) 보냈다면 보고의 기기 = OO상사 기기(실제로 안 들어옴), 사람이 실제 번호로 고쳤다면 = △△상사 기기. **둘 다 있을 수 있음** → V15 상자가 기기마다 나눠 보여 줌.
  - **IT재고**: `stock_applied` 기기는 위치(오버홀대기·수리대기·모니터 선반)·비고 꼬리 `yy.mm.dd OO상사 회수` 가 써짐. **예전 위치는 어디에도 기록 안 됨**(`stock_applied` 는 열쇠만, `logAssetMovement` 는 fromLocation null). 쓰기 전 위치는 허용 넷(임대중·빈 칸·오버홀대기·수리대기) 중 하나였던 것만 앎.
  - **앨범**: `confirms[].image`(OO상사 확인서 그림 — 연락처·금액 보임)가 △△상사 현장 사진과 같이 보임.
- 참고(별건): 캡처의 "IT재고 반영 6/12 — 6대는 지금 위치가 PM 이라 안 바꿈"은 W21 규칙(허용 넷 밖이면 안 바꿈)대로 정상 동작. `PM` 이 "고객사에 나가 있음"과 같은 뜻이면 허용 목록(`WITHDRAWAL_STOCK_REPLACEABLE`)에 더할지 따로 물어볼 일 — 이 설계 범위 밖.

### 2-2 (A) 그 자리에서 고치기 vs (B) 취소 + 다시 쓰기

| | (A) 그 자리 고치기 — 업체·확인서·기기까지 | **(B) 취소 + 같은 사진으로 다시 쓰기 — 추천** |
|---|---|---|
| 보내기 검사(W7·확인서·남은 줄 이유·잠금) | 보낸 보고용으로 **한 벌 더** 만들어야 함(submit 250줄을 "기기 열쇠 유지 + 고친 칸만"으로) | **지금 보내기 그대로**(새 보고) |
| 카톡 | 이미 간 글과 DB 글이 달라짐 → 정정 카톡 길을 새로(두 번째 outbox 차지 칸) | 새 보고 글 맨 위 정정 한 줄 — **보내는 길 diff 0** |
| IT재고 | 기기를 바꾸면 `stock_applied` 열쇠의 뜻이 바뀜(옛 기기는 써졌는데 열쇠는 새 기기) → 열쇠·결과 정리 규칙 필요, 업체를 바꾸면 꼬리 교체 | 옛 보고 결과는 그대로 기록, 새 보고가 새 열쇠로 넣음 + 꼬리 교체(V14) 한 곳 |
| 확인서 잠금·반출 끝 | 고칠 때마다 다시 계산(떼기·바꾸기·안 들어옴 이유 다시) | 취소 = `confirm_ids` 비움 한 번 |
| 앨범·사진 | 확인서 그림 떼기·붙이기 규칙(I14 "붙은 그림은 못 바꿈")과 충돌 | 옛 앨범은 띠만, 새 보고는 새 앨범 |
| "삭제하고 다시 올리기"(요청 ②) | 따로 또 만들어야 함 | **이게 그 기능** |
| 작업량 | 큼(서버 2~3일급, 위험 높음) | 중간(반나절) |

→ **B 먼저**. A 중 "카톡·재고와 안 얽히는 칸"만 V17 작은 고치기로 나중에(Q4).

### 2-3 진짜 지우기 vs 취소(숨김)

| | 진짜 지우기 | **취소(숨김) — 추천** |
|---|---|---|
| 카톡의 사진 링크 | "앨범을 찾을 수 없어요" | 열림 + "취소된 보고" 띠 + 맞는 보고 링크 |
| 누가·왜 | 안 남음(로그인 없음 → 아무나 지움) | `voided_by`·`void_reason`·`edits` |
| 확인서 잠금·반출 끝 | 풀림 | 풀림(`confirm_ids` 비움) |
| IT재고에서 바뀐 기기 | 무엇을 바꿨는지 모름 | `stock_applied` 로 목록(V15) |
| 다시 쓰기 사진 | 지우기 전에 옮겨야 함 | 언제든 옮김 |
| 되돌리기 | 불가 | `↩ 취소 되돌리기`(V7) |
| SQL | 없음 | 블록 D(칸 4개) |

## 3. 다시 쓰는 것 / 고치는 곳 (파일:함수)

| 무엇 | 파일:함수 | 어떻게 |
|---|---|---|
| 보고 읽기 칸 | `lib/withdrawal/store.ts` `REPORT_COLS`·`LIST_COLS`·`STOCK_SOURCE_COLS`·`toReport`·`toListItem` | 블록 D 칸 더함 + 칸 없음이면 지금 칸으로 다시 읽기(블록 C 의 `isMissingConfirmColumns` 와 같은 방식 — 새 `isMissingVoidColumns`, 순서 D+C → C → 옛 칸) |
| 취소·되돌림 쓰기 | `store.ts` 새 `voidWithdrawalReportRow`·`restoreWithdrawalReportRow`·`readReplacementOf`(옛 id → 대신 쓴 보고 id·회수일·업체) | 조건부 update(V5·V7) |
| 잠금 확인(되돌림) | `lib/withdrawal/confirmSource.ts earlierReportsByConfirm(ids, {excludeReportId})` | **그대로 import 만** |
| 잠금·반출 끝 풀기 | `confirmSource.ts`·`returnProgressSource.ts` | **diff 0**(`confirm_ids` 를 비우므로) |
| 사진 복사 | `lib/withdrawal/storage.ts` 새 `copyWithdrawalPhotos(oldId, newId, photos)` | `storage.from(bucket).copy(from, to)`(supabase-js 2.45 에 있음 — 서버 안 복사라 전송량 거의 0), 이름은 서버가 정함 |
| 되살리기 | `components/withdrawal/draftStorage.ts saveDraft/loadDraft` + `WithdrawalForm` 되살리기 `useEffect`·`runBatchLookup` | 브라우저 기억에 미리 채운 draft 를 넣고 이동 → 지금 되살리기 길 그대로. draft 선택 칸 `replacesId` 하나 더(없으면 옛 기억) |
| 보내기 | `app/withdrawal/actions.ts submitWithdrawalReport`·`cleanDraft` | `replacesId` 검사(V11)·INSERT 칸·글 입력 하나씩만 더함 |
| 글 | `lib/withdrawal/message.ts buildWithdrawalMessage` | 선택 입력 `replaces`(V12) |
| 재고 판정 | `lib/withdrawal/stockRules.ts judgeStockRow` + 새 순수 `replaceTailInHistory` | 선택 인자 `replaceTail`(V14) |
| 재고 실행 | `lib/withdrawal/stock.ts claimStock`·`startWithdrawalStock`·`runClaimed`·`saveStockLocations` | `voided_at is null` 조건·취소 보고 거절·`replaceTail` 넘김 |
| 앨범 | `lib/withdrawal/album.ts getWithdrawalAlbum` + `app/album/page.tsx` | 취소 띠·대신 보고 링크·확인서 그림 숨김 |
| 취소하는 사람 명단 | `app/shipment-prep/actions.ts listPrepPeople` | 읽기만(작성자와 같은 명단) |
| 재고 지금 값 보기 | `app/withdrawal/actions.ts previewWithdrawalStock` 과 같은 길 | 취소 보고 기기로 1번 읽기만 |

새 파일: `lib/withdrawal/voidRules.ts`(순수 — 이유 칩·확인 입력 검사·`carryDraft`·`voidNoticeText`·`handoverOf`(V15 나눔)), 화면 `components/withdrawal/ui/VoidSheet.tsx`·`ui/VoidBanner.tsx`·`ui/VoidStockBox.tsx`.

## 4. 데이터 설계 — SQL 블록 D (`supabase/withdrawal_schema.sql` 맨 끝)

보안 모델 그대로(같은 표 — RLS 켜고 정책 없음 + anon·authenticated 회수, 서버 service_role 만). 데이터 바꾸는 문장 없음, 여러 번 실행 안전, 블록 C 처럼 "같은 이름 다른 모양이면 멈춤" 먼저 확인.

```sql
alter table public.it_withdrawal_reports
  add column if not exists voided_at   timestamptz,                         -- 취소한 때(null = 살아 있음)
  add column if not exists voided_by   text not null default '',            -- 취소한 사람(20자 — 앱 검사)
  add column if not exists void_reason text not null default '',            -- '칩 — 글'(200자 — 앱 검사)
  add column if not exists replaces_id uuid                                  -- 이 보고가 대신하는 취소된 보고
    constraint it_withdrawal_reports_replaces_id_fkey
    references public.it_withdrawal_reports(id) on delete set null;

-- DO 블록(같은 이름 지우고 다시 — 틈 없음)
--   it_withdrawal_reports_void_only_sent : voided_at is null or (not is_test and sent_at is not null)
--   it_withdrawal_reports_replaces_not_self : replaces_id is null or replaces_id <> id
create index if not exists it_withdrawal_reports_replaces_id_idx
  on public.it_withdrawal_reports (replaces_id) where replaces_id is not null;
notify pgrst, 'reload schema';
```
- 기존 줄: 새 칸 null·'' → 전부 "살아 있음". 기존 검사(`test_not_sent` 등)와 안 부딪힘.
- `void_only_sent` 와 카톡 되돌림: 차지 뒤 "확실한 거절"로 `sent_at=null` 되돌림이 취소된 줄에선 23514 로 실패 → 지금 코드가 "되돌림 실패 — uncertain"으로 처리(안전). V3 이 카톡 처리 중엔 취소를 막아 실제로는 안 생김.
- FK `on delete set null`: 대신 쓴 보고가 안 보낸 채 지워져도(🗑) 옛 보고는 그대로. 취소된 보고는 `sent_at` 이 있어 못 지우니 끊긴 링크 없음.
- 칸이 없을 때(SQL 전): 읽기는 지금 칸으로 다시(취소 없음으로 봄), 취소·되돌림·다시 쓰기·`replacesId` 보내기는 "SQL 블록 D 먼저" — 판정은 42703/PGRST204 + 칸 이름 낱말 경계(`isMissingVoidColumns`), 권한 오류는 오류로.
- **SQL 실행 → 배포** 순서(지금 돌고 있는 앱은 새 칸을 안 읽음). 롤백 주석: 칸 4개 drop — "취소한 보고가 다시 살아 있는 보고로 보이고 확인서 잠금은 `confirm_ids` 를 비운 채라 안 돌아옴"을 꼭 적을 것.
- 표 이름 상수 그대로(`WITHDRAWAL_REPORTS_TABLE`). 시트·works 칸 변화 없음.

## 5. 화면 흐름

### 5-1 취소 (PC 모달 / 핸드폰 아래 시트)
1. 상세 맨 아래(지금 🗑 자리) — 보낸 보고면 `🚫 이 보고 취소하기`(빨간 테두리 버튼), 안 보낸·시험 보고는 지금처럼 `🗑 이 보고 지우기`.
2. 취소 창: 안내 3줄("카톡 글은 지워지지 않아요 — 다시 쓰면 '정정'으로 올라가요 / 고른 영업 확인서가 풀려요 / IT재고는 다시 쓴 보고가 비고를 고치고, 안 들어온 기기는 직접") → 이유 칩 → (기타) 글 → 취소하는 사람 → "업체명 **OO상사** 를 똑같이 적어 주세요" → `취소하기`(조건이 다 차야 켜짐). 입력칸 16px.
3. 취소 뒤 상세: 맨 위 회색 띠 `🚫 취소된 보고 · 12/2 15:30 홍길동 · 다른 현장·업체를 잘못 고름` + 단추 `✍ 같은 사진으로 다시 쓰기`(주) · `📋 취소 안내 글 복사` · `↩ 취소 되돌리기`(작게). 카톡 상자·재고 다시 넣기·그림 붙이기 숨김. 아래 "📦 IT재고에서 바뀐 기기" 상자(V15).
4. 대신 쓴 보고가 생기면 띠에 `대신 쓴 보고 → 12/2 △△상사` 링크, `✍`·`↩` 숨김.

### 5-2 다시 쓰기 (핸드폰·PC 같음)
1. `✍ 같은 사진으로 다시 쓰기` → "사진 5장 옮기는 중…"(서버 액션 한 번, 보통 몇 초).
2. 브라우저 기억에 미리 채운 칸 저장 → `/withdrawal/new?id=<새>&replaces=<옛>`.
3. 새 보고 화면 맨 위 파란 띠: "취소한 12/2 OO상사 보고를 대신하는 보고예요 — 카톡 맨 위에 '정정' 한 줄이 붙어요." 확인서 고르기 단계부터(사고 원인) — 이번 사고는 `확인서 없이 쓰기`.
4. 사진은 이미 들어와 있고, 기기 카드는 번호가 채워진 채 임대리스트를 묶어서 찾음 → 확실한 것은 지금 규칙대로 저절로 잇기, 나머지는 `이 기록이 맞아요`. 실제로 안 들어온 기기 카드는 빼기.
5. 보낼 글 확인(정정 두 줄이 보임) → `보내기` → 카톡 1번 + IT재고(같은 기기는 꼬리 교체).
- 핸드폰: 지금 새 보고 화면 그대로(맨 아래 붙는 단추 줄). PC: 같은 화면 넓게.

### 5-3 목록·앨범
- 목록 위 칩 `취소 n`(기본 숨김). 켜면 취소 줄은 회색·`취소` 딱지·줄 그음(`m-cards` 의 badge 칸 그대로 — 핸드폰 카드도 같은 딱지).
- 앨범: 맨 위 "🚫 이 보고는 취소됐어요(잘못 올림) — 맞는 보고 사진은 [여기]"(대신 보고가 있을 때만 링크), 영업 확인서 그림 칸 없음, 현장 사진 그대로.

## 6. 작업 분해 (겹치지 않게 — 파일 주인 한 명)

| 누구 | 할 일 | 파일 |
|---|---|---|
| **db-schema**(opus) | 블록 D(§4) — 먼저 확인·칸 4개·검사 2개·FK·색인·칸 설명·롤백 주석(취소한 보고·확인서 잠금이 어떻게 되는지) | `supabase/withdrawal_schema.sql`(맨 끝에 덧붙임만) |
| **sql-review** | 블록 D 검사 → 사용자에게 건넴 → 사용자 실행 | — |
| **integration-rules**(전) | V12 정정 줄(정정 없는 글 글자까지 같음)·V14 꼬리 교체 규칙·V5/V6 가 outbox·시트를 안 부르는지 설계 검사 | — |
| **developer A**(서버, opus) | ① `store.ts`: 블록 D 칸 읽기(+칸 없음 fallback 세 단계)·`voidWithdrawalReportRow`·`restoreWithdrawalReportRow`·`readReplacementOf`·`readWithdrawalStockSource` 에 `voidedAt`·`replaces {reportDate, company} \| null` 추가(developer B 가 씀) — **`deliverWithdrawalKakao`·`confirmWithdrawalKakaoManually`·`insertWithdrawalReport` 의 23505 처리 diff 0** ② `types.ts`: Report·ListItem·StockSource 에 voided 칸, draft `replacesId` ③ `voidRules.ts`(새, 순수) ④ `storage.ts` `copyWithdrawalPhotos` ⑤ `actions.ts`: `voidWithdrawalReport`·`restoreWithdrawalReport`·`startWithdrawalRewrite`(V9 — 사진 복사 + carryDraft)·`submitWithdrawalReport` 의 `replacesId`(V11)·`retryWithdrawalStock`·`handoffWithdrawalToReceiving`·위치 넣기에서 취소 보고 거절, `getWithdrawalVoidStock`(V15 지금 값 — 읽기만). revalidatePath 안 부름 ⑥ `message.ts` `replaces` ⑦ `album.ts` + `app/album/page.tsx` 띠·그림 숨김 | `lib/withdrawal/{store,types,voidRules,storage,message,album}.ts`, `app/withdrawal/actions.ts`, `app/album/page.tsx` |
| **developer B**(재고, sonnet) | `stockRules.ts`: `replaceTailInHistory`(순수)·`judgeStockRow(…, opts?: {replaceTail})` — opts 없으면 결과 지금과 같음. `stock.ts`: `claimStock` 에 `.is('voided_at', null)`, `startWithdrawalStock` 취소 보고 거절(`reason:'voided'`), `runClaimed` 가 `src.replaces` 로 oldTail 을 만들어 넘김, `saveStockLocations` 취소 보고 거절. 시트 쓰기 함수·두 칸·before 규칙 **diff 0** | `lib/withdrawal/stockRules.ts`, `lib/withdrawal/stock.ts` |
| **ui-designer**(sonnet) | 보여 주기만(props): 취소 창(칩·글·이름·업체명 확인·안내 3줄 — 핸드폰 아래 시트), 상세 회색 띠(단추 자리 props), IT재고에서 바뀐 기기 상자(이어받음/직접 확인 두 묶음·지금 값 줄), 새 보고 파란 띠, 목록 `취소` 딱지·칩 모양. CSS `.wd-void-*`(PC 는 핸드폰 블록 앞, 핸드폰은 블록 끝) | `components/withdrawal/ui/{VoidSheet,VoidBanner,VoidStockBox}.tsx`(새), `app/globals.css` |
| **developer C**(화면, sonnet) | 상세: 단추·창 연결, 취소 보고면 카톡 상자·재고 다시 넣기·그림 붙이기·위치 넣기 숨김 + 확인서 상자는 `confirms` 사본을 "그때 고른 확인서(취소됨)"로 읽기만(`confirmIds` 가 비어도 사본으로 그림), 되돌리기, 다시 쓰기(액션 → `saveDraft(새 id)` → 이동). 목록: 기본 숨김·칩·needsStock 에서 뺌. 새 보고: `replaces` 주소 값 → page 가 옛 보고 머리(회수일·업체·대수·취소됨)를 읽어 띠 → draft `replacesId` 를 보내기에 실음(되살리기 길 그대로, flow 'pick' 유지 확인). 설명서·업데이트 기록 | `components/withdrawal/WithdrawalDetail.tsx`, `components/withdrawal/WithdrawalListPage.tsx`, `components/withdrawal/WithdrawalForm.tsx`, `components/withdrawal/draftStorage.ts`, `app/withdrawal/new/page.tsx`, `lib/manual/docs/withdrawal.ts`, `lib/releases.ts` |
| **integration-rules**(후) | 아래 §7-연동 기준으로 diff 검사 — 실패면 그 코드 푸시 안 함 | — |
| **qa-checker** | §7-QA | — |
| **deploy-check** | 배포 전후 | — |

순서: db-schema → sql-review → (사용자 SQL 실행) / 동시에 integration-rules(전) → developer A·B·ui-designer 동시 → developer C → integration-rules(후) → qa-checker → deploy-check.
팀장: A 의 `store.ts` 조건부 update 와 B 의 `stock.ts` diff 는 직접 볼 것. CLAUDE.md 「반출」 절에 한 덩어리("보낸 보고 취소·다시 쓰기") 추가.

### 설명서(`lib/manual/docs/withdrawal.ts`, `updated` 바꿈)
- `photos-rule`("사진과 지우기" → "사진·지우기·취소"): 보낸 보고 = 취소(목록에서 숨김·사진 링크 그대로)·누가 취소했는지 남음·되돌리기.
- 새 꼭지 `fix-sent`("잘못 보냈을 때"): 취소 → 같은 사진으로 다시 쓰기 순서, 카톡엔 정정 한 줄, 확인서가 풀림, IT재고(같은 기기 = 앱이 비고 고침, 안 들어온 기기 = 직접 — 위치 대개 `임대중`).
- `confirm-first` 70줄: "보고를 **지우면**" → "보고를 지우거나 **취소하면**".
- `kakao`: 정정 줄 예시(OO상사·△△상사), `stock`: 꼬리 바꿔 쓰기.
- `buttons`: `🚫 이 보고 취소하기`·`✍ 같은 사진으로 다시 쓰기`·`📋 취소 안내 글 복사`·`↩ 취소 되돌리기`·`📦 IT재고 지금 값 보기`. `faq`: "잘못된 확인서로 보냈어요".
- (V17 을 만들면) `✎ 작은 고치기`.

## 7. 검사 기준

### 7-QA
- `npx tsc --noEmit`, `npm run build`(prebuild 포함).
- Node 24 로 순수 함수: `voidRules`(업체명 확인 — 공백·대소문자, 업체명 빔 → '취소', 이유 칩·글 길이, `carryDraft` 가 chosen·confirmLine·사진 칩을 안 옮기고 '업체 잘못'이면 업체 4칸 비움), `message`(정정 없는 글 = 지금 글 — 기존 예시 3개 + 확인서 있는 글 1개 글자 비교, 정정 두 줄 모양), `stockRules`(`replaceTail` 없음 = 지금 결과 표 그대로, 토막 하나 교체·0개 붙임·2개 이상 안 씀·새 꼬리 이미 있음 → 옛 토막만 뺌·업체명 `/`·`*` 정리 후 비교·이미 목표 위치 + 새 꼬리만 있음 → applied).
- 서버 액션: 안 보낸·시험·이미 취소·updated_at 다름·재고 넣는 중·업체명 다름 → 거절, 쓴 줄 0. 취소 뒤 `earlierReportsByConfirm`·`returnProgressForConfirms` 결과에서 빠짐, **두 파일 diff 0**. 취소 보고: 재고 다시 넣기·위치 넣기·입고 대장·그림 붙이기 거절, 카톡 다시 보내기 outbox 호출 0. 되돌리기: 대신 보고 있음·다른 보고가 줄을 가져감 → 거절.
- 다시 쓰기: 복사본 이름이 `FILE_NAME` 꼴, 원본 폴더 그대로, cf- 안 옮김, 새 보고 사진 목록에 보임, 보내기 `replacesId` → 취소 안 된 보고면 거절·대신 보고 이미 있으면 거절, INSERT 에 replaces_id.
- 앨범: 취소 띠·그림 숨김·현장 사진 그대로·없는 id 는 지금처럼.
- 블록 D 전: 상세·목록·앨범·재고 화면이 안 죽고, 취소 단추는 "SQL 블록 D 먼저".
- 화면 1920·1280·390(배포 화면 + Playwright, 메모리 규칙): 취소 창 아래 시트·16px·회색 띠·목록 칩·새 보고 파란 띠.
- 비밀값·로그: 로그·응답에 code 만, 취소 이유 글·이름은 화면·표에만.

### 7-연동 기준 (integration-rules 전후)
- **카톡**: outbox import 는 `store.ts` 한 곳 그대로, `deliverWithdrawalKakao` diff 0, 취소·되돌림·다시 쓰기·작은 고치기 = outbox 호출 0, 보고당 INSERT 최대 1번 그대로, 정정은 새 보고의 저장된 `message` 안에만, 정정 없는 글 글자까지 같음, 방 이름 상수 그대로.
- **IT재고 시트**: 쓰는 칸 = 위치·비고 둘 그대로, `updateAssetInSheet(번호, {...방금 읽은 줄, …}, 방금 읽은 줄)` 그대로(before 필수·바뀐 칸만·RAW·수식 칸 안 씀), 꼬리 교체는 `replaces_id` 있는 보고에서만 + 토막 하나일 때만, 2개 이상·충돌은 안 쓰고 issue(**applied 로 안 적음**), 취소 보고는 `stock_started_at` 차지 자체가 실패(DB 조건), 취소·되돌림 = 시트 호출 0, `IT재고 지금 값 보기` = 읽기 1번(batchGet)·쓰기 0, page 에서 시트 안 읽음.
- **저장소**: 보낸·취소한 보고의 사진·cf- 는 지우지 않음(W15), 복사는 새 폴더에만, 경로는 서버가 정함.

### 7-연동 사전 검사 조건 (integration-rules 2026-12-02 — 조건부 통과, 구현 때 꼭 지킬 것)
- **C1** 정정 줄 값(날짜·업체·대수)은 **서버가 옛 보고 줄에서** 읽음 — 화면이 보낸 draft.replacesId 말고는 안 믿음. 날짜는 isValidYmd 통과만, 업체 = 옛 보고 company, 대수 = 옛 보고 units.length(stock_applied 수 아님), 업체 비면 `(미입력)`.
- **C2** 정정 줄 업체명은 message.ts `one()` 을 거치고 30자 안팎으로 자름(줄바꿈 금지).
- **C3** 화면 미리보기(WithdrawalForm 의 buildWithdrawalMessage 부르는 곳)에도 같은 replaces 를 넘김(미리보기 = 실제 글).
- **C4** replaces 없을 때 글이 예전과 **글자까지 같음**을 Node 로 비교(기존 예시 3개 + 확인서 있는 글 1개) — 안 하면 통과 아님.
- **C5** 꼬리 교체 대상 = **옛 보고의 stock_applied 에 그 기기 열쇠가 있는 기기만**(skipped·not_found 였던 기기 제외). 옛 업체가 비어 꼬리가 `yy.mm.dd 회수` 면 교체 건너뛰고 붙이기.
- **C6** 토막 문자열만 정확히 치환 — split('/')→join(' / ') 재조립 금지(사람이 쓴 `a/b` 를 바꿈). 새 꼬리가 이미 있어 옛 토막을 뺄 땐 그 토막과 이웃 구분 `/` 만. historyChanges 는 최종 문자열이 row.history 와 다를 때만, updateAssetInSheet before 비교 그대로. 토막 0개 = 지금처럼 끝에 붙임, 2개 이상 = 안 씀(issue, applied 아님).
- **C7** 위치 판정이 skipped 면 꼬리도 안 바꿈(위치 가드 풀지 말 것) — issue 문구에 "옛 꼬리(업체)가 남아 있음 — 직접 정리" 덧붙임.
- **C8** (a) 취소 update 는 updated_at 조건부(재고 차지와 엇갈리면 한쪽 0줄) (b) 블록 D 전 배포 대비: claimStock 의 `.is('voided_at', null)` 이 42703/PGRST204 면 `isMissingVoidColumns` 로 조건 없이 다시(안전망 — 순서는 SQL → 배포) (c) retryWithdrawalStock·handoffWithdrawalToReceiving·saveStockLocations(위치 넣기) 는 서버에서 voidedAt 직접 확인해 거절.
- 후검사: deliverWithdrawalKakao·confirmWithdrawalKakaoManually·insertWithdrawalReport diff 0, 취소·되돌림·다시 쓰기에서 outbox·시트 호출 0, judgeStockRow 선택 인자 없으면 결과 같음(Node 표).

## 8. 위험·남는 것

1. **예전 위치를 모름** — 실제로 안 들어온 기기의 위치 되돌리기는 사람 몫(V15). 다음에 할 수 있는 것: 재고 넣을 때 쓰기 전 위치를 보고 줄에 남기는 칸(`stock_before`) → 그 뒤 취소부터는 "예전 위치 임대중으로 되돌리기" 단추(시트 쓰기 — integration-rules). 이번 범위 밖.
2. **취소만 하고 다시 안 쓰면** 카톡엔 정정이 안 감 → 상세 띠에 "카톡방에 안내 글을 붙여 넣었나요? `📋 취소 안내 글 복사`" 늘 보임(Q2 대안을 고르면 자동).
3. **로그인 전** — 누구나 취소 가능. 막는 장치: 업체명 입력·이름·이유·기록·되돌리기. 로그인 붙일 때 `voidWithdrawalReport`·`restoreWithdrawalReport`·`startWithdrawalRewrite` 도 같이 막을 것(CLAUDE.md "로그인 붙일 때 같이 막을 곳"에 추가).
4. 대신 보고 두 개가 동시에 나가는 경쟁(V11) — 드묾, 둘째를 취소.
5. 다시 쓰기를 두 번 누르면 새 폴더가 둘(안 쓴 쪽 사진은 저장소에 남음 — "버린 사진 정리"는 원래 범위 밖).
6. 꼬리 교체는 "같은 토막 하나"일 때만 — 사람이 비고를 손으로 바꿔 꼬리 글자가 달라졌으면 지금처럼 끝에 붙음(두 꼬리) → 사람이 정리.
7. 취소한 보고의 확인서 그림(cf-) 파일은 저장소에 남고 앨범에서만 숨김 — 그림 주소를 이미 받은 사람은 열 수 있음(지금 확인서 그림 규칙과 같음 — 지우려면 관리자가 저장소에서).
8. `PM` 위치(§2-1 참고) — 별건.

## 9. 하지 않을 것 (범위 밖)

- 보낸 보고를 진짜로 지우기(Q1 대안을 고르지 않는 한), 나간 카톡 글을 지우거나 고치기(불가능).
- 업체·회수일·확인서·기기 번호를 그 자리에서 고치기(A) — 취소하고 다시 쓰기로.
- 취소할 때 따로 카톡 보내기(Q2 대안), IT재고 위치를 앱이 예전 값으로 되돌리기(예전 값 모름 — §8-1), 취소한 보고에만 있던 기기의 비고 꼬리를 앱이 지우기.
- 영업 확인서 처리여부·①~⑤ 표에 쓰기(지금처럼 계산만), works·임대리스트 사본 쓰기.
- W26 의 자산번호 나중에 적기, ⑤ 출고 준비 연결, 버린 사진 정리, 로그인.
- 작은 고치기(V17)는 **Q4 답에 따라** — 오늘 B1 에는 안 넣음.
