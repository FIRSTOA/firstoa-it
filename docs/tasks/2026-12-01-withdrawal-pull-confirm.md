# 반출 보고 — "영업 철수·교체 확인서 먼저" 설계안 (2026-12-01)

> **사용자 답 (2026-12-01, 이 문서의 모든 결정보다 우선)**: 설계 진행 중 "응 진행해" — 열린 질문 Q1~Q4 는 **전부 추천안**으로 정함
> (Q1 새 보고 첫 단계 = 오늘·어제·내일 철수·교체 확인서 고르기 · Q2 수기 칸 = 실제 번호·상태·부속품·메모 + 특이사항 ·
> Q3 확인서 없는 회수도 지금처럼 · Q4 안 들어온 기기 이유 칩 필수, 영업 처리여부 자동으로 안 바꿈).
> 같은 날 Supabase 조직 전송량(egress)이 한도 87% — **새 코드는 주기적으로 다시 읽기(폴링) 없음, select 는 필요한 칸만**(P4) 을 꼭 지킬 것.

사용자 말(2026-12-01): "반출 보고에 자산번호를 넣었더니 엉뚱한 업체가 나온다 — **철수 확인서에서 먼저 자산번호가 조회**되고, **그 확인서에 맞춰 들어온 자산이 찍혀 있어야** 한다."
"확인서를 불러오는 것뿐 아니라 **우리가 수기로 적는 부분**도 필요하다."

크기: **큰 일** — 새 API 1개·새 순수 파일 2개·서버 파일 1개, 보내기 규칙 바뀜, 화면(새 보고·상세·목록) 바뀜, **SQL 블록 1개**(`withdrawal_schema.sql` 맨 끝 블록 C).
외부 쓰기: 카톡 글 모양만 바뀜(보내는 길·시험 모드 그대로) → integration-rules **구현 뒤** 1번. 새 SQL → sql-review. 영업 서버·시트·네이버·IT재고 쓰기 없음.
이 설계는 `docs/tasks/2026-11-30-it-withdrawal-report.md`(W1~W31) **위에 덮어씀** — 바뀌는 W 는 §10 표.

---

## 쉬운 말 요약 (사용자에게 보여 줄 한 쪽)

**왜 엉뚱한 업체가 나왔나요**
- 임대리스트(works)는 "기기 이력"이 아니라 **임대 자리(순번)마다 지금 들어가 있는 기기**를 적어 둬요.
- 고장 **교체**를 하면 그 순번의 자산번호가 **새 기기 번호로 바뀌어요.** 그래서 가져온 옛 기기 번호로 찾으면 지금 업체는 안 나오고, 그 기기가 **예전에(몇 달·몇 년 전) 갔던 다른 업체의 끝난 임대**만 나와요.
- 이번 기기가 딱 그랬어요 — 지금 업체의 순번에는 이미 교체 후 새 기기 번호가 적혀 있었어요. (자산 이력 화면에는 지금 업체가 보였는데, 그건 앱의 임대리스트 사본이 교체 **전**에 마지막으로 맞춰져서예요. 다음에 맞추면 그것도 사라져요.)

**어떻게 바꾸나요**
- 영업 웹앱의 **철수 확인서**(앱에 이미 36건이 들어와 있어요 — 확인서 메뉴 `철수·이전·판매`)와 **교체 확인서의 '교체 전 기기'**를 먼저 찾아요.
  - 이번 기기는 교체로 들어온 기기라 **교체 확인서**에 있어요 → 바뀐 뒤엔 지금 업체가 맨 위에 나와요.
- 새 반출 보고를 열면 먼저 **"어떤 회수인가요?"** — 오늘·어제·내일 철수·교체 확인서 목록에서 고르면 그 확인서의 **기기 목록이 체크표**로 나와요.
  - 가져온 기기의 자산번호·S/N 을 치면 표에서 그 줄이 **✅ 들어옴**으로 바뀌어요.
  - 확인서에 있는데 안 가져온 기기는 이유(고객 보관·분실·다음에 회수 등)를 한 번 눌러 주세요.
  - 확인서에 없는데 가져온 기기는 `＋ 확인서에 없는 기기` — 지금처럼 임대리스트에서 찾아요.
- **수기로 적는 칸**: 기기마다 실제 자산번호·S/N(확인서와 다르거나 비었을 때), 상태(정상·고장·파손), 부속품(전원선·어댑터 등), 메모 — 보고 전체에 특이사항.
- 확인서가 없는 회수(서비스팀 고장 교체·택배 반납 등)도 **지금처럼** 쓸 수 있어요.
- 카톡 글에 "확인서 번호 · 3대 중 2대 들어옴 · 안 들어온 기기"가 붙어요. **지금은 시험 모드라 카톡은 여전히 안 가요.**
- 표(SQL)는 **한 번만** 더 실행해 주시면 돼요(칸 4개 추가).

### 열린 질문 — 한 번에 (추천안 먼저)

**Q1. 새 반출 보고는 어디서 시작할까요?**
- **추천: 새 보고를 열면 먼저 "오늘·어제·내일 철수·교체 확인서" 목록에서 고르기.** 자산번호부터 쳐도 확인서에서 먼저 찾아 "이 확인서 불러오기"를 보여 줘요. 확인서가 없으면 `확인서 없이 쓰기`.
- 대안 가: 목록 없이, 자산번호를 칠 때만 확인서에서 찾기.
- 대안 나: 영업 확인서 화면(`철수·이전·판매`)의 확인서마다 `📥 반출 보고` 단추로만 시작.

**Q2. "수기로 적는 부분"은 어떤 칸인가요?**
- **추천: 기기마다 ① 실제 자산번호·S/N(확인서 값과 다르거나 비었을 때만) ② 상태 [정상·고장·파손] ③ 부속품 체크(노트북 = 어댑터·가방·마우스 / 데스크탑 = 전원선·키보드·마우스 / 모니터 = 전원선·신호선) ④ 메모. 보고 전체에 특이사항 한 칸.**
- 대안 가: 상태·메모만(부속품 없음 — 더 빠름).
- 대안 나: 종이 철수 확인서에 현장에서 손으로 적는 칸을 그대로 옮김 — **종이에 손으로 적는 칸이 있으면 사진 한 장 보내 주세요**(파손 점검표 등).

**Q3. 영업 확인서가 없는 회수도 지금처럼 쓰나요?** (서비스팀 고장 교체, 택배 반납 등 — 이번 같은 교체도 영업 교체 확인서가 없는 경우가 있어요)
- **추천: 네, 지금처럼.** 확인서가 없으면 임대리스트 기록을 고르거나 "확인서·임대리스트 어디에도 없는 기기"에 체크해야 보내져요.
- 대안 가: 확인서 필수(없으면 못 보냄).
- 대안 나: 확인서 없이 쓸 때는 "왜 확인서가 없는지" 한 줄 필수.

**Q4. 확인서에 있는데 안 가져온 기기, 그리고 영업 확인서의 처리여부는?**
- **추천: 안 가져온 기기는 이유 칩 하나 필수(`남은 것 전부: 다음에 회수` 한 번에 가능). 같은 확인서로 나중에 다시 보고하면 이미 들어온 줄은 잠기고 남은 줄만 나와요. 영업 확인서의 처리여부는 자동으로 안 바꿔요**(2단계에서 확인서 목록에 "📥 반출 2/3" 표시만).
- 대안 가: 이유는 안 받고 "안 들어옴"으로만 표시.
- 대안 나: 다 들어오면 영업 확인서 처리여부를 '출고'(끝)로 자동으로 바꿈.

---

## 결정 표 (맨 위 사용자 답이 생기면 그게 우선 · 이 표에서는 위가 우선)

| # | 결정 | 상태 | 이유(근거) |
|---|---|---|---|
| **P1** | 찾는 순서: **① 영업 확인서**(철수 = 기기 줄, 교체 = 교체 전 기기) → **② 임대리스트**(works 실시간 → 사본, 지금 `lookupRental` 그대로). 화면에서는 확인서 결과 상자가 임대리스트 상자 **위** | 확정(사용자 말) | §2 원인 — 교체 회수는 works 로 못 찾음 |
| **P2** | 확인서 종류 = ① `type` **'철수'·'교체'** 만. '이전'(옮겨 설치)·'판매'·출고 준비 종류는 안 봄. 영업에서 지운 확인서(`sales_state='지움'`)는 고르기 목록에서 빼고, 자산번호로 찾았을 때만 흐리게 "영업에서 지움". ③ 처리여부 '취소'도 흐리게 | 추천 | 교체 확인서는 영업 export 가 IT 교체만 보냄(설계 2026-11-27 G2). 철수는 복합기까지 다 옴(아래 P3) |
| **P3** | 확인서 줄 중 **데스크탑·노트북·모니터만** 고를 수 있음(`rentalItemToCategory(item, model)` — W3 와 같은 함수). 복합기 등은 회색 "반출 보고 대상 아님". IT 줄이 0인 확인서는 고르기 목록에 안 나옴(찾기에서도 안 잡힘) | 확정(Q1 답 2026-11-30) | 영업에 "IT 것만 고르기 어려우면 전부 보내 달라"고 했음(2026-11-27 요청 글) — 실제로 철수 목록에 복합기 철수가 섞여 있음 |
| **P4** | 읽는 곳 = **우리 DB ① `it_sales_confirms`**(영업 가져오기가 이미 받아 둔 것). 영업 서버·영업 Supabase 를 직접 부르지 않음. **select 는 필요한 칸만**: `id,doc_no,ver,type,company,region,delivery_date,sales_rep,sales_state,replace_info->before` + `payload->leaseNo`·`payload->items`·`payload->doc->units`·`payload->doc->before`·`payload->doc->leaseNo`·`payload->doc->requester`·`payload->doc->type`·`payload->doc->reason`·`payload->reason`. **연락처(contacts·custRequester·siteManager)·임대료(rent)·주소는 안 읽음**, 브라우저로 보내는 줄에서 rent 도 뺌 | 추천 | 목록 화면 `readDeliveryModes` 가 이미 `payload->doc->>…` 일부 읽기를 씀. 확인서 화면은 지금도 로그인 없이 열리지만(D7) 반출 쪽은 필요한 것만 |
| **P5** | 줄 읽기(순수 함수 하나 `confirmLines.ts`): **철수** = `payload.items[]`(영업 391dfbb — asset·sn·leaseNo) → 없으면 `payload.doc.units[]`(no·item·model·maker·sn·asset). **교체** = ① `replace_info.before`(item·model·maker·sn·asset) → 없으면 `payload.doc.before`. 줄 순번 = 줄의 leaseNo/no → 없으면 확인서 leaseNo(교체는 확인서 leaseNo, 숫자 토막 하나일 때만) | 추천 | normalize 의 `otherItemsFromDoc` 는 자산번호·S/N 을 버림 — **normalize 는 안 고침**(가져오기·hash·칸 다시 맞추기에 영향 0). 원문(payload)에서 다시 읽는 건 확인서 상세와 같은 방식 |
| **P6** | 줄 열쇠 `lineKey` = 종류 + 순서 + 지문(순번·자산번호·serialKey·모델 — 짧은 해시). 보낼 때 서버는 **지문으로 먼저** 같은 줄을 찾음(영업이 고쳐 순서가 밀려도) | 추천 | 영업 확인서는 저장마다 판(ver)이 바뀔 수 있음 |
| **P7** | 기간: 철수일·교체일(`delivery_date`) **오늘 −60일 ~ +30일**(고르기·찾기 둘 다). 날짜를 고르면 그 날 ±1일. 1000줄 넘으면 페이지로 끝까지 | 추천 | 철수는 날짜 전에 미리 만들어 둠(목록에 4주 뒤 철수까지 있음). 회수 보고는 며칠 늦게도 씀 |
| **P8** | 새 보고 첫 단계 **"어떤 회수인가요?"**: 확인서 고르기(기본 오늘·어제·내일, 지역 칩, 검색 = 업체·순번·자산번호·S/N) / `확인서 없이 쓰기`. 자산번호부터 쳐도 확인서에서 먼저 찾음 → `이 확인서 불러오기` | 추천(**Q1**) | 현장은 "오늘 어디 철수"를 알고 감. 한 번 고르면 업체·순번·기기 목록이 다 채워짐 |
| **P9** | 보고 하나에 확인서 **최대 5개**(기본 1, `＋ 확인서 더`). 같은 업체여야 하는 검사는 안 함(사람이 고름) — 다르면 노란 알림 | 추천 | 같은 업체·같은 현장 철수 확인서가 두 장인 경우가 실제 목록에 있음 |
| **P10** | 확인서를 불러오면 IT 줄이 **체크표**: 줄마다 위(PC 왼쪽) "확인서" 값(품목·모델·자산번호·S/N·순번 — 읽기만) / 아래(PC 오른쪽) "실제" 칸(P14) / 결과(✅ 들어옴 · ⏸ 안 들어옴 + 이유 · 🔒 이미 보고됨). 자산번호·S/N 을 치면 **그 확인서 줄에 자동으로 맞춤**(자산번호 같음 → S/N 같음 → serialKey 같음, 순수 `confirmMatch.ts`). 확인서 줄에 번호가 비어 있으면 사람이 "이 줄로 들어옴"을 고름 | 추천 | "그 확인서에 맞춰서 들어온 자산이 찍혀 있어야"(사용자 말). 납품 확인서의 "작성시 요청 / 출고시 기재" 와 같은 모양 |
| **P11** | 실제 값과 확인서 값이 **둘 다 있고 다르면** 노란 "확인서와 다름" + ☐ 확인(`lineAck`). 서버도 확인 없으면 거절. 카톡·재고(③)에는 **실제 값**이 감 | 추천 | 영업이 옛 번호를 적은 경우가 있음 — 막으면 현장이 못 보냄, 그냥 두면 잘못 고른 줄을 모름 |
| **P12** | **근거 규칙(Q4 "임대리스트 매칭 필수"를 넓힘)**: 기기마다 셋 중 하나 — ① 확인서 줄 ② 임대리스트 기록(`이 기록이 맞아요` — 지금처럼) ③ "확인서·임대리스트 어디에도 없는 기기" 체크. **확인서 줄로 이은 기기는 `이 기록이 맞아요`를 안 눌러도 됨** | 추천(**Q3**) | 사용자 말 "우선적으로 철수 확인서". 확인서가 영업의 회수 지시 원본 |
| **P13** | 확인서 줄로 이은 기기는 **서버가 순번으로 임대리스트 기록을 붙임**: works `classification_number in (…)` → 실패면 사본 `seq`. **교체 전 기기는 자산번호·S/N 을 비교하지 않음**(works 기록엔 이미 새 기기가 적혀 있는 게 정상). 철수 기기는 둘 다 있고 다르면 주황 "임대리스트 기록과 다름"(막지 않음). 못 찾음·못 읽음 → `match.state='confirm_only'`(이유 none/error) — **막지 않음**(확인서가 근거), 상세에 표시. **한 순번에 기록이 여럿이면(2026-12-01 팀장 규칙, `confirmMatch.ts pickSeqRecord`)**: 철수 줄 = 자산번호 → S/N(serialKey)이 맞는 기록 → 없으면 `sortCandidates` 첫 번째(임대중 → 계약일 최근), 교체 전 기기 = 번호 비교 없이 `sortCandidates` 첫 번째. (구현 덧붙임: 둘 다 기기와 같은 품목 기록이 있으면 그중에서만 고름 — 한 순번에 복합기·노트북이 같이 있을 때 복합기 기록이 붙지 않게) | 추천 | P1 원인 그대로 — 순번이 자산번호보다 믿을 만함(교체해도 순번은 그대로) |
| **P14** | **수기 칸**(Q2 추천): 기기마다 실제 자산번호·S/N(확인서 값이 있으면 미리 채움, 고칠 수 있음)·상태 `정상|고장|파손`·부속품 체크(품목별 목록 — config 상수)·메모 100자. 보고 전체 특이사항 300자(`note`). 고장·파손 = `broken: true`(③ 재고는 수리대기 — ③ 때 다시 확인), 파손 내용은 메모 | 추천(**Q2**) | 철수 확인서 종이는 "파손 점검은 현장에서 종이에 직접"(영업 `pull.ts` 머리 주석) — 그 칸을 앱으로 |
| **P15** | 확인서에서 채우는 머리 칸: 업체 = 확인서 상호(짧게는 사람이 고침), 지역, 순번 = 확인서 순번, 회수사유 = 철수 구분·사유(예 "계약종료 — 계약기간 만료") / 교체 사유(예 "교체 — 기기고장"), 요청자 = 확인서 철수 요청(영업) → 없으면 영업담당. 전부 고칠 수 있음. 회수일 기본 = 오늘 | 추천 | 손으로 다시 안 적게. 요청자 인사DB 확인(②)은 그대로 나중 |
| **P16** | 확인서에 있는데 안 들어온 IT 줄: 보내기 전에 줄마다 **이유 칩 하나 필수**(고객 보관·분실·다음에 회수·확인서 잘못·기타+글), `남은 것 전부: 다음에 회수` 한 번에. 저장 = `missing_units`. 같은 확인서로 나중에 다시 보고하면 **이미 보낸 보고(시험 아님)에 들어온 줄은 🔒 잠금**(그 보고 날짜), 남은 줄만 체크 | 추천(**Q4**) | "들어온 자산이 찍혀 있어야" — 안 들어온 것도 남아야 다음 회수 때 보임. 일부 철수('기타(일부반출·보관)')가 영업 구분에 있음 |
| **P17** | 확인서에 없는데 들어온 기기 = `＋ 확인서에 없는 기기` → **지금 흐름 그대로**(임대리스트 찾기 → `이 기록이 맞아요` / 어디에도 없음 체크). 카톡·상세에 "(확인서 없음)" | 확정 | W5~W7 재사용 |
| **P18** | 저장 모양: `units[]` 안에 `confirmLine {confirmId, lineKey}`·`lineAck`·`condition`·`accessories`·`note` 추가(jsonb 안 — SQL 없음, `broken` 은 그대로 둠 = condition≠정상). 새 칸 `confirm_ids text[]`(GIN 색인)·`confirms jsonb`(보낼 때 확인서 **사본** — 머리 + IT 줄, 연락처·임대료 없음)·`missing_units jsonb`·`note text` → **SQL 블록 C** | 확정 | 영업이 나중에 확인서를 고치거나 지워도 "그때 무엇을 보고 맞췄나"가 남음. W8 "INSERT 한 줄" 유지 |
| **P19** | 보내기 서버 재확인(W7 에 더함): 화면이 보낸 확인서 id 로 ① 을 **다시 읽어**(우리 DB 1번) 줄이 지문으로 그대로 있는지·지움 아닌지 → 아니면 저장 안 하고 `needRecheck{reason:'confirm_changed'}`(화면이 확인서를 다시 불러 그 줄만 다시 맞춤). 이미 다른 보낸 보고에 들어온 줄을 또 "들어옴" → 저장은 하되 노란 경고(막지 않음 — 시험 보고는 따로 "시험 보고에 있음") | 추천 | 로그인 없는 앱 — 화면 값을 그대로 믿지 않음(W7 과 같은 원칙) |
| **P20** | **못 읽음 ≠ 없음**: 확인서 찾기 결과 `found | none | error` + `fresh`(영업 가져오기 ⑤ 'main' 마지막 성공 시각·오류 코드). `error`(우리 DB 못 읽음) = "확인서를 못 읽었어요 — 다시 찾기", 임대리스트 찾기·보내기는 그대로(임대리스트 근거로) + 주황 띠. 가져오기가 **30분 넘게** 성공 못 함 또는 오류 코드 있음 → 주황 "영업 확인서를 ○분 전까지만 받았어요 — 방금 만든 확인서는 안 보일 수 있어요 `🔄 영업 확인서 다시 받기`"(기존 `POST /api/sales-confirms/import` trigger 'page' — 영업 쪽 코드 안 바꿈). `none` = "이 번호가 든 철수·교체 확인서가 없어요(○/○~○/○)" | 확정(원칙) | 확인서 가져오기는 누가 확인서 목록·홈을 열 때만 돎(cron 없음) |
| **P21** | 고르기 단계를 열 때 화면이 가져오기를 1번 부름(trigger 'page', 55초 겹침 막기는 가져오기가 함) | 추천 | 확인서 목록 화면이 이미 하는 것과 같은 요청(①②⑤만 씀 — 반출 코드는 ①~⑤ 에 안 씀) |
| **P22** | 임대리스트 찾기 결과가 **전부 임대종료**이고 마지막 종료가 30일 넘게 지났으면 노란 안내 "끝난 지 오래된 임대예요 — 교체로 가져온 기기면 지금 업체 순번에는 새 기기 번호가 적혀 있어 안 나와요. 교체 확인서를 고르거나 맞는 기록이 없으면 '어디에도 없는 기기'에 체크" | 추천 | 영업 확인서가 없는 교체(Q3)에서 이번 같은 잘못 고르기를 막음 |
| **P23** | 카톡 글: 확인서가 있으면 `확인서 : R-○○ 철수 (IT 3대 중 2대 들어옴)` 줄, 안 들어온 기기 `안 들어옴 : 1) 노트북 / A0003 (고객 보관)`, 확인서 밖 기기 `(확인서 없음)`, 특이사항(있을 때만). 확인서 없는 보고는 **지금 글과 글자까지 같음**. 보내는 길(`deliverWithdrawalKakao`)·방 이름·시험 모드 그대로 | 추천 | §7 |
| **P24** | 영업 확인서 ③ 처리여부는 **자동으로 안 바꿈**(반출 코드는 `it_sales_*` 표에 쓰지 않음 — 구조로). 2단계: 확인서 목록(철수 칸)·상세에 "📥 반출 n/m" 읽기 표시 | 추천(**Q4**) | CLAUDE.md "③ 처리여부는 자동으로 안 바꿈" 원칙과 같음 |
| **P25** | 지정표 `it_rental_asset_assignments` 는 **이번엔 찾기에 안 넣음** — 지금 0건이고, 이번 원인(교체로 works 번호가 새 기기로 바뀜)엔 효과 없음. works 자산번호가 빈 임대 건이 147개라 지정이 쌓이면 2단계 후보(그땐 오류를 `[]` 로 삼키는 `assignedRentalRowsForAsset` 말고 "못 읽음"을 돌려주는 새 함수) | 판단 | 팀장 요청 |
| **P26** | 임대리스트 사본(`it_rental_list`)을 정식 찾기 곳으로 더 쓰지 않음(지금처럼 works 못 읽을 때만) | 판단 | 사본이 늦게 바뀌어 이번엔 우연히 맞았을 뿐 — 다음 "대조→반영" 뒤엔 사라짐 |
| **P27** | 핸드폰: 체크표는 카드 한 장 = 확인서 줄 하나(위 흐린 "확인서" 한 줄 + 아래 실제 칸·상태 칩·부속품 칩), 46대 같은 큰 철수도 스크롤로. 입력 16px, 아래 단추 줄 그대로 | 확정(핸드폰 규칙) | CLAUDE.md "핸드폰 화면" |
| **P28** | 확인서 IT 줄 + 확인서 밖 기기 합이 50대(W2)를 넘으면 "나눠서 보내 주세요" — 같은 확인서로 다음 보고(P16 잠금으로 이어짐) | 확정 | W2 상한 그대로 |

---

## 1. 목표와 쓰는 사람

- **한 줄 목표**: 반출 보고가 영업 철수·교체 확인서를 먼저 찾아 불러오고, 확인서의 기기 목록에 실제로 들어온 기기를 표시하며, IT 가 상태·부속품·메모를 손으로 적게 한다.
- **쓰는 사람**: 현장 IT팀원 핸드폰(홈 화면 앱 → `📥 반출 보고 쓰기`), 사무실 PC(목록·상세·나머지 회수 확인).

## 2. 원인 — 왜 자산번호로 엉뚱한 업체가 나왔나 (팀장 질문 1)

코드 길: `WithdrawalForm` 0.45초 → `POST /api/withdrawal/lookup` → `lib/withdrawal/rentalLookup.ts lookupRental` → `search(worksReader…)` →
`fetchWorksAssetsWhere({assetCodeIlike})`(works `assets.asset_code ILIKE 번호`) → 맞으면 **거기서 끝**(S/N 찾기 안 함) → `sortCandidates`(임대중 먼저 → 계약일 최근).

데이터(2026-12-01 배포 사이트에서 읽기만으로 확인 — 실제 값은 팀장 보고에만):
1. works 에서 그 자산번호를 가진 줄은 **1줄** — 다른 업체의 **끝난** 임대(작년 계약, 임대종료).
2. 지금 업체의 임대 건(같은 순번)은 works 에서 **교체 후 새 기기 번호**(자산번호·S/N 둘 다)로 바뀌어 있음 — 새 번호로 찾으면 그 업체가 나옴.
3. 서비스팀 AS 기록: 11월 중순 납품 → 고장 → 11/30 **교체**(교체 전 = 이 기기, 교체 후 = 새 기기). 영업 **교체 확인서**도 앱에 있음(교체일 11/30).
4. 앱의 임대리스트 사본(`it_rental_list`)은 아직 지금 업체 순번 = 이 기기 → **마지막 "대조→반영"이 교체 전**이라서. 자산 이력 화면(`getAssetLifecycle` — 사본을 읽음)에 지금 업체가 보인 이유.
5. 청구 배분 지정표는 **0건**(이 기기 지정 없음).

결론: works 임대리스트는 **순번(임대 자리)마다 지금 기기**만 적음 → 교체로 회수한 옛 기기는 지금 업체 순번에서 사라지고 예전 임대만 남음.
철수(교체 아님)는 보통 works 줄에 번호가 남아 지금 방식으로도 찾지만, 같은 기기의 예전 임대가 여럿이면 날짜 정렬에 기댐.
→ **회수 지시 원본(영업 철수·교체 확인서)의 순번·기기 목록을 먼저** 보는 게 맞음(P1). 확인 못 한 것: 교체 확인서의 '교체 전 기기' 칸에 자산번호가 실제로 적혀 있는지(확인서 상세를 열면 `first_opened_at` 이 써져서 안 열었음 — 구현 첫 단계 §8-0).

## 3. 철수 확인서가 앱에 들어오고 있나 (팀장 질문 · 조사)

- **들어오고 있음.** 배포 `/confirm-form` 목록의 종류 단추(`.sc-group-btn` — 칩이 아니라 단추라서 `button.chip` 으로는 안 잡힘) `철수·이전·판매` = **36건**(철수 27 · 판매 6 · 이전 3, 그중 이전 2건은 영업에서 지움). 가장 이른 건 11/23 저장, 철수일은 11/24 ~ 12/28.
  `출고 준비 확인서` 20 · `직송` 1. 철수 줄 안에 복합기 철수도 섞여 있음(P3).
- 코드 길: 영업 export(영업 391dfbb 배포됨) → `importer.ts`(종류로 거르지 않음) → ① → `isOtherSalesType('철수') = true` → 목록 따로 보기. `normalize` 는 철수 줄을 `items`(맨 위, `itemOf` — 자산번호·S/N 칸 버림) 또는 `doc.units`(자산번호·S/N 버림)로 만듦 → **① `items` 칸엔 번호가 없고, ① `payload` 원문에만 있음**(P5 가 원문에서 읽는 이유).
- 확인 못 한 것: 맨 위 `items[]` 의 칸 이름이 정말 `asset`·`sn`·`leaseNo` 인지(CLAUDE.md 기록뿐) → §8-0 에서 칸 이름만 확인(값 출력 금지). 아니어도 `doc.units[]`(영업 `PullDoc.units` = no·item·model·sn·asset·rent) 로 읽음.
- 교체 확인서(`C-…`)는 출고 준비 쪽 목록에 4건(이번 업체 1건 포함). 교체 전 기기는 ① `replace_info.before`(실측 모양 `{item, model, maker, sn, asset, spec, sw}`).

## 4. 다시 쓰는 것 / 고치는 곳 (파일:함수)

| 무엇 | 파일:함수 | 어떻게 |
|---|---|---|
| 임대리스트 찾기 | `lib/withdrawal/rentalLookup.ts lookupRental`·`readRentalRecordsByIds` | 그대로 + **새 `readRentalRecordsBySeq(seqs)`**(works → 사본, 둘 다 실패면 throw — 부르는 쪽이 `confirm_only/error`) |
| works 몇 줄 읽기 | `lib/works/client.ts fetchWorksAssetsWhere` | `WorksAssetsFilter` 에 **`{ seqs: string[] }` 한 갈래 추가**(숫자 토막만, `classification_number=in.(…)`) — 기존 세 갈래·`fetchAllWorksRows`·`fetchWorksAssetsByItems` 그대로 |
| 매칭 규칙 | `lib/withdrawal/matchRules.ts` | `checkUnitAgainstRecord` 그대로(직접 고른 기록용). 확인서 줄 비교는 새 `confirmMatch.ts` |
| serialKey | `lib/withdrawal/serialKey.ts` | 그대로(확인서 줄 비교에도) |
| 품목 판정 | `lib/rentals/spec.ts rentalItemToCategory` | 서버 파일(`confirmSource.ts`)에서 불러 줄마다 category 를 붙여 순수 함수에 넘김(순수 파일은 import 없이) |
| 가져오기 상태 | `lib/salesConfirms/importer.ts readSalesImportState` | 읽기만(⑤ 'main' 마지막 성공·오류 코드) |
| 영업 가져오기 | `POST /api/sales-confirms/import` | 화면이 trigger 'page' 로 1번(P21) — 영업 쪽 코드 변경 0 |
| 일부 칸 읽기 방식 | `lib/salesConfirms/listQuery.ts readDeliveryModes` | 같은 `payload->…` select 방식을 따라 씀(파일은 안 고침) |
| 카톡 한 길 | `lib/withdrawal/store.ts deliverWithdrawalKakao`, `lib/messengerOutbox.ts` | **변경 0** |
| 글 | `lib/withdrawal/message.ts buildWithdrawalMessage` | 입력에 확인서·안 들어옴·특이사항 추가(없으면 지금 글 그대로) |
| 보내기 | `app/withdrawal/actions.ts submitWithdrawalReport`·`cleanDraft` | 확인서 재확인·순번 기록 붙이기·안 들어옴 검사 추가 |
| 같은 사이트 확인 | `lib/withdrawal/requestGuard.ts isSameSiteRequest` | 새 API 에도 |

**새로 만드는 것**
- `lib/withdrawal/confirmLines.ts`(순수, import 없음 — 타입만): 확인서 원문 조각 → 줄 목록(P5·P6), 순번 토막 읽기(`"(순 10001)"`, `"10001, 10002"`), lineKey·지문.
- `lib/withdrawal/confirmMatch.ts`(순수): 실제 기기 ↔ 줄 맞추기(P10), 다름 판정(P11), 줄 상태(들어옴/안 들어옴/이미 보고됨), 보고 요약(n/m).
- `lib/withdrawal/confirmSource.ts`(server-only, **읽기만**): `listReturnConfirms({from,to})`, `findReturnConfirms({assetId,serial,seq,text})`, `readReturnConfirmsByIds(ids)`, `earlierReportsByConfirm(ids)`(우리 반출 표 `confirm_ids cs`), `importFreshness()`. `it_sales_*` 표에 **쓰는 코드 없음**.
- `app/api/withdrawal/confirms/route.ts`: `POST {mode:'day',date} | {mode:'find',assetId?,serial?,seq?,text?} | {mode:'ids',ids}` → `ConfirmLookupResult`(연락처·임대료·주소 없음).

## 5. 데이터 설계

### 5-1 SQL — `supabase/withdrawal_schema.sql` 맨 끝 **블록 C**(여러 번 실행 안전, 같은 표라 RLS·revoke 그대로)
```sql
-- 블록 C (2026-12-01) — 영업 철수·교체 확인서 연결 + 수기 칸. 설계 docs/tasks/2026-12-01-withdrawal-pull-confirm.md P18
alter table public.it_withdrawal_reports add column if not exists confirm_ids   text[] not null default '{}';
alter table public.it_withdrawal_reports add column if not exists confirms      jsonb  not null default '[]'::jsonb;
alter table public.it_withdrawal_reports add column if not exists missing_units jsonb  not null default '[]'::jsonb;
alter table public.it_withdrawal_reports add column if not exists note          text   not null default '';
-- 모양 검사(drop if exists → add): confirms·missing_units 는 배열, confirm_ids 는 5개까지
--   it_withdrawal_reports_confirms_is_array      check (jsonb_typeof(confirms) = 'array')
--   it_withdrawal_reports_missing_units_is_array check (jsonb_typeof(missing_units) = 'array')   ← 파일의 <칸>_is_array 이름 규칙(데이터실)
--   it_withdrawal_reports_confirm_ids_max        check (cardinality(confirm_ids) <= 5)
create index if not exists it_withdrawal_reports_confirm_ids_idx on public.it_withdrawal_reports using gin (confirm_ids);
-- comment on column … (값 없음·연락처 없음 명시) / notify pgrst, 'reload schema';
-- 되돌리기: alter table public.it_withdrawal_reports drop column if exists confirm_ids, drop column if exists confirms, drop column if exists missing_units, drop column if exists note;
```
- `confirm_ids` 에 FK 없음(배열이라 못 걺 — ① 지우는 코드도 없음). 길이 검사 칸은 서버가(note 300·메모 100).
- **블록 C 전 판정** = 42703/PGRST204 + 칸 이름(confirm_ids·confirms·missing_units·note) **만**. `store.ts` 의 `REPORT_COLS`·`LIST_COLS` 에 새 칸을 넣으면 SQL 전엔 목록·상세가 다 깨지므로: 그 오류면 **옛 칸으로 한 번 더 읽고** `confirmColumnsMissing` 표시 → 화면 "SQL 블록 C 먼저" 띠 + 확인서 불러오기 끔(옛 흐름은 됨). 배포 순서는 SQL → 배포.

### 5-2 jsonb 모양(코드가 기준 — `lib/withdrawal/types.ts`)
```
confirms[]      : { id, docNo, type:'철수'|'교체', ver, company, region, date /*철수·교체일*/, leaseNo, reasonLabel, requester,
                    salesDeleted:boolean, lines:[{ lineKey, kind:'pull'|'swap_before', item, model, maker, assetId, serial, seq,
                    category:'데스크탑'|'노트북'|'모니터'|'', selectable }], otherLineCount /*복합기 등*/ }   ← 보낼 때 사본(연락처·임대료 없음)
units[] 에 더함  : confirmLine?: { confirmId, lineKey }, lineAck?: boolean, condition: '정상'|'고장'|'파손', accessories: string[], note: string
                    match 에 state 'confirm_only' { reason:'none'|'error', checkedAt } 추가, 'matched' 에 via?: 'confirm_seq'|'direct'(없으면 direct)
missing_units[] : { confirmId, lineKey, reason:'고객 보관'|'분실'|'다음에 회수'|'확인서 잘못'|'기타', text }
```
- `broken` 은 지우지 않음(= condition ≠ '정상') — ③ 재고·목록 숫자·옛 보고 읽기가 그대로.
- 옛 보고(블록 C 전·확인서 없음)는 confirms `[]`, units 에 새 칸 없음 → 읽을 때 기본값.

### 5-3 화면 → 서버 draft 에 더함
`confirmIds: string[]`, units[].`confirmLine`·`lineAck`·`condition`·`accessories`·`note`, `missing: {confirmId, lineKey, reason, text}[]`, `note`. 시험 여부·글·확인서 사본은 서버가 만듦(화면 값 안 믿음).

## 6. 서버 흐름

### 6-1 확인서 고르기·찾기 — `POST /api/withdrawal/confirms`
1. 같은 사이트 확인 → 입력 검사(날짜 꼴·번호 30자·글 40자).
2. ① 에서 `type in ('철수','교체')` + `delivery_date` 기간(P7) + 필요한 칸만(P4) — 1000줄 넘으면 페이지. ③ `status` 를 id 로 함께(취소 흐리게).
3. 서버가 `rentalItemToCategory` 로 줄마다 category → `confirmLines` → IT 줄 0개인 확인서 뺌.
4. find 면 `confirmMatch` 로 맞는 줄(자산번호 → S/N → serialKey, 순번은 숫자 같음, 글은 상호 포함) → 확인서마다 `hits[{lineKey, matchedBy}]`. 정렬: 철수일·교체일이 오늘에 가까운 것 → 늦게 저장된 것.
5. `earlierReportsByConfirm` 로 이미 보낸 보고의 들어온 줄(보고 날짜·시험 여부).
6. 응답 `{state, confirms, fresh, earlier}` — DB 못 읽음 = `error`(none 아님).

### 6-2 보내기 — `submitWithdrawalReport` (W8 순서에 더함)
1. 입력 검사(+ confirmIds ≤ 5·uuid 아님 16자 영문숫자 꼴(`SALES_ID_PATTERN`)·condition 값·부속품은 config 목록 안·메모 길이).
2. 사진(그대로).
3. **확인서 다시 읽기** `readReturnConfirmsByIds` → 없음·지움 → 거절(그 확인서 빼라고), 줄을 지문으로 못 찾음 → `needRecheck confirm_changed`. 실제 값 ≠ 줄 값인데 lineAck 없음 → `badUnits`.
4. **안 들어온 줄 검사**: 고른 확인서의 IT 줄 = (이 보고에 들어옴) ∪ (이미 보낸 보고에 들어옴) ∪ (missing 에 이유 있음). 빠진 줄 있으면 거절(P16).
5. 매칭: 직접 고른 기록 = 지금 `readRentalRecordsByIds` + `checkUnitAgainstRecord`. 확인서 줄 기기 = `readRentalRecordsBySeq` 1번(못 읽으면 confirm_only/error, 없으면 confirm_only/none — 저장은 함). 교체 전 기기는 번호 비교 안 함(P13).
6. 글(P23) → INSERT 한 줄(units·confirms 사본·confirm_ids·missing_units·note 포함) → 시험이 아니면 카톡(그대로).
7. 이미 보낸 보고에 들어온 줄을 또 → 응답 `warning`(저장은 됨).

### 6-3 못 읽음·없음 정리(팀장 질문 5)
| 상황 | 화면 | 보내기 |
|---|---|---|
| ① 읽기 실패(우리 DB) | 확인서 상자 빨강 "못 읽었어요 — 다시 찾기" + 임대리스트 결과는 아래 그대로 | 확인서 없이(임대리스트 근거)는 됨. 확인서를 고른 보고는 보낼 때 다시 읽기 실패 → 거절 "잠시 뒤" |
| 가져오기 30분 넘게 성공 없음 / ⑤ 오류 코드(키 없음·영업 응답 없음 등) | 주황 "○분 전까지 받음" + `🔄 영업 확인서 다시 받기` | 막지 않음 |
| 영업 export 에 철수가 안 옴(배포 되돌림 등) | 고르기 목록이 비면 "철수·교체 확인서가 없어요 — 영업 확인서 메뉴의 `철수·이전·판매` 가 비어 있으면 영업 쪽 확인 필요" | 확인서 없이 쓰기 |
| 확인서는 있는데 IT 줄 0(복합기만) | 고르기 목록에 안 나옴 | — |
| 확인서 줄에 번호가 다 비어 있음 | 자동 체크 안 됨 → 사람이 "이 줄로 들어옴" | 됨 |
| 순번으로 임대리스트 못 찾음/못 읽음 | 상세 "임대리스트 기록 없이(확인서 기준)" | 됨(P13) |

## 7. 카톡·시험 모드·IT재고 영향 (팀장 질문 6)

- **카톡**: 보내는 길·방 이름·차지·되돌림·`🔁 다시 보내기`(저장된 글 그대로) **변경 0**. 글만 바뀜(보낼 때 서버가 한 번 만들고 저장). 지금 시험 모드라 실제로는 안 감.
  ```
  [IT 반출 보고] 12/1(화)
  업체명 : OO상사
  확인서 : R-000000-01 철수 (IT 3대 중 2대 들어옴)
  기기 : 2대 (품목 / 모델명 / 시리얼 / 자산번호)
  1) 노트북 / NT950XXX / ABC12345 / A0001
  2) 모니터 / (미입력) / XYZ98765 / A0002 (파손)
  안 들어옴 : 1) 노트북 / A0003 (고객 보관)
  요청자 : 홍길동
  회수사유 : 계약종료
  작성자 : 홍길동
  특이사항 : 어댑터 1개 없음

  📷 현장사진 3장 모아보기:
  https://<앱 주소>/album?id=<보고 id>
  ```
  1대면 지금 모양(모델명·시리얼·자산번호 줄) + 확인서 줄. 확인서 밖 기기는 `(확인서 없음)`, 확인서 없는 보고는 지금 글과 **글자까지 같음**(QA 로 비교). '(임대리스트 없음)' 꼬리표 → '(어디에도 없음)'으로 바꿀지는 Q3 답에 따라(추천: 확인서 없는 보고에선 그대로 '(임대리스트 없음)').
- **시험 모드(is_test)**: 그대로 — 서버가 정함, DB check 그대로. 시험 보고에 들어온 줄은 P16 잠금에 **안 셈**(대신 "시험 보고에 있음" 흐린 표시).
- **보낼 때 다시 확인**: 6-2 3·4·5. 임대리스트 재확인은 직접 고른 기록만 엄격, 확인서 줄은 확인서 재확인 + 순번 기록 붙이기.
- **IT재고(③ 아직 꺼짐)**: 이번에 코드 없음. ③ 만들 때 — 대상은 `units`(들어온 기기)만, 안 들어온 줄은 안 건드림. 고장·파손 = 수리대기(③ 때 확인). 비고 꼬리 업체명은 확인서 상호가 있으면 그것.
- **영업 쪽**: 쓰기 0. 확인서 ③ 처리여부 안 바꿈(P24).

## 8. 화면 흐름

### 8-0 구현 첫 단계(팀장·developer A, 쓰기 없음)
- ① 철수 원문의 칸 **이름만** 확인: 맨 위 `items[]` 에 asset·sn·leaseNo 가 있는지, `doc.units[]`·`replace_info.before` 모양(값 출력 금지 — `describeShape` 같은 이름·종류만). 결과로 P5 순서 확정.

### 8-1 핸드폰(현장)
1. 홈 `📥 반출 보고 쓰기` → **"어떤 회수인가요?"**: 날짜 칩 [어제][오늘][내일][다른 날] · 지역 칩 · 검색칸(업체·순번·자산번호·S/N) → 확인서 카드(번호·철수/교체·업체·날짜·지역·IT n대·이미 들어옴 k대) / 맨 아래 `확인서 없이 쓰기`. (가져오기 오래됨이면 주황 띠 + `🔄`)
2. 확인서 고름 → 머리 칸 채워짐(P15), **체크표**: 카드마다 "확인서: 노트북 · NT950XXX · A0001 · 순번 10001" + 실제 자산번호·S/N 칸 + 상태 칩 + 부속품 칩 + 메모. 맨 위 "들어옴 2 / 3".
3. 사진(지금과 같음 — 1장 이상).
4. 번호를 치면 맞는 줄이 ✅(다른 줄에 맞으면 그 줄로 옮김, 다르면 노란 확인). `＋ 확인서에 없는 기기` → 지금 기기 카드(임대리스트 찾기, P22 안내).
5. 남은 줄 이유 칩(`남은 것 전부: 다음에 회수`).
6. 보낼 글 확인(P23) → `📨 보내기(시험)` → 결과 = 상세.
- 확인서 없이 시작했는데 자산번호가 확인서에서 잡히면 기기 카드 위에 "이 기기가 든 확인서: R-… OO상사 철수 12/1 `이 확인서 불러오기`"(불러오면 그 기기가 ✅로 옮겨 감).

### 8-2 PC
- 새 보고: 왼쪽 사진, 오른쪽 위 확인서 고르기 → 체크표는 표 모양(왼쪽 확인서 칸 / 오른쪽 실제 칸·상태·부속품·메모 / 결과).
- 상세 `/withdrawal/<id>`: "확인서 R-… — 3대 중 2대 들어옴" 상자(줄마다 ✅·⏸ 이유·🔒 다른 보고), 확인서 밖 기기, 특이사항. `같은 확인서로 나머지 보고 쓰기`(남은 줄이 있을 때 — 새 보고 `?confirm=<id>`).
- 목록: 칸 `확인서`(번호 · n/m), 칩 `[확인서 있음][확인서 없음][안 들어온 기기 있음]`.

## 9. 작업 분해 (파일이 안 겹치게)

순서: developer A 가 `lib/withdrawal/types.ts`·`config.ts` 를 **먼저** 올림(반나절) → 나머지 병렬. db-schema 는 처음부터 병렬.

| 누가 | 할 일 | 파일 |
|---|---|---|
| **db-schema** | 블록 C(§5-1) + 칸 설명 → **sql-review** → 사용자에게 건넴 | `supabase/withdrawal_schema.sql`(맨 끝만) |
| **developer A** (서버, opus 권함) | §8-0 칸 이름 확인 → 타입·상수 → 순수 두 파일 → 확인서 읽기(읽기만) → works 순번 갈래 → 순번 기록 읽기 → 글 → 보내기 재확인 → 새 API → store 새 칸·블록 C 전 되읽기 | `lib/withdrawal/{types,config,message}.ts`, 새 `lib/withdrawal/{confirmLines,confirmMatch}.ts`(순수), 새 `lib/withdrawal/confirmSource.ts`(server-only), `lib/withdrawal/{rentalLookup,store}.ts`, `lib/works/client.ts`(갈래 추가만), `app/withdrawal/actions.ts`, 새 `app/api/withdrawal/confirms/route.ts` |
| **ui-designer** | 보여 주기만 하는 부품(props 만) + CSS | 새 `components/withdrawal/ui/{ConfirmPicker,ConfirmChecklist,ConfirmMatchBox,ManualFields,MissingReasonChips,ConfirmSummaryBox}.tsx`, `components/withdrawal/ui/UnitCard.tsx`(ManualFields 자리·P22 안내 자리), `components/withdrawal/ui/RentalMatchBox.tsx`(P22 노란 안내), `app/globals.css`(`.wd-cf-*` — PC 규칙은 핸드폰 블록 앞, 핸드폰은 블록 안) |
| **developer B** (화면) | 첫 단계·체크표 상태·자동 맞춤·확인서 찾기 호출·가져오기 1번(P21)·이유 칩·draft·상세 상자·목록 칸·`?confirm=`·설명서 | `components/withdrawal/{WithdrawalForm,WithdrawalDetail,WithdrawalListPage}.tsx`, `components/withdrawal/{draftStorage,wdFormat}.ts`(draft v2 — v1 읽기 유지), `app/withdrawal/new/page.tsx`, `lib/manual/docs/withdrawal.ts` |
| **integration-rules** | 구현 **뒤**: §11 기준 | — |
| **qa-checker** | §9-QA | — |
| 팀장 | diff 직접 보기(특히 store·actions·confirmSource 에 쓰기 없음), `lib/releases.ts`·CLAUDE.md 반출 절, deploy-check 전후 | — |

**안 건드림(1단계)**: `lib/salesConfirms/**`·`components/salesConfirms/**`·`app/confirm-form/**`(가져오기·확인서 화면 변경 0), `lib/messengerOutbox.ts`, `deliverWithdrawalKakao`, 출고 준비 전부, `lib/billingAllocation.ts`.

**2단계(사용자 확인 뒤)**: 확인서 목록(철수 칸)·상세에 "📥 반출 n/m"(읽기만 — `components/salesConfirms/SalesConfirmTable.tsx`·`SalesConfirmDetail.tsx`, `lib/salesConfirms/listQuery.ts`), 지정표 찾기(P25), ⑤ 출고 준비 교체·철수 줄 `📥 반출 보고 ?confirm=` 연결.

### 9-QA 검사 목록
- **공통**: `npx tsc --noEmit`, `npm run build`(설명서 key/id), 바뀐 파일이 위 표 안인지, `lib/salesConfirms/**`·`components/salesConfirms/**`·`app/confirm-form/**`·`lib/messengerOutbox.ts` diff 0, 비밀값·실제 상호/이름/자산번호 없음, 'use server' 파일엔 async 함수만 export, 로그·응답엔 code 만.
- **순수 함수(Node 24 로 바로)**: `confirmLines` — 맨 위 items(asset·sn·leaseNo) / 없을 때 doc.units / 교체 replace_info.before / 없을 때 doc.before / 복합기 줄 selectable false / 순번 토막(`"(순 10001)"`·`"10001, 10002"`·빈 값) / lineKey 가 같은 입력에 늘 같고 순서가 바뀌어도 지문으로 찾힘. `confirmMatch` — 자산번호 → S/N → serialKey, 줄 번호 빔 = 자동 안 맞춤, 같은 모델 두 줄 = 자동 안 맞춤, 다름 = lineAck 필요, 이미 보고된 줄 잠금(시험 보고는 안 잠금). `message` — 확인서 없는 보고 글이 **지금 글과 글자까지 같음**(기존 예시 3개), 1대+확인서, 여러 대+안 들어옴+확인서 없음, 특이사항 비면 줄 없음.
- **서버**: 확인서 지움·줄 사라짐 → needRecheck, lineAck 없음 → badUnits, 남은 줄 이유 없음 → 거절, ① 읽기 실패 → `error`(none 아님), 가져오기 오래됨 띠, 순번 works 실패 → 사본 → 둘 다 실패면 confirm_only/error 로 저장됨, 교체 전 기기는 번호 달라도 통과, 직접 고른 기록은 지금처럼 엄격, 시험 모드 outbox 호출 0(코드로), **API 응답에 contacts·custRequester·siteManager·phone·rent·address 칸 없음**(grep), 반출 코드에 `it_sales_*` insert/update/upsert/delete 없음(grep).
- **SQL 전후**: 블록 C 전 배포 = 목록·상세 열림(옛 칸) + "SQL 블록 C 먼저" 띠 + 확인서 불러오기 꺼짐, 후 = 새 칸 저장·읽기. 옛 보고(확인서 없음) 상세 그대로.
- **화면**: 1920·1280·390(배포 화면 + 새 CSS 덧입히기 — 로컬 Supabase 키 없음), 체크표 46줄 스크롤·아래 단추 줄이 홈바에 안 가림·입력 16px, 확인서 없이 쓰기 = 예전 흐름 그대로, draft v1 남은 기기에서 열어도 안 깨짐.

## 10. 2026-11-30 설계(W)에서 바뀌는 것

| 원래 | 바뀜 |
|---|---|
| Q4·W7 "임대리스트 매칭 필수, 예외는 '임대리스트에 없는 기기' 체크" | 근거 셋 중 하나 — 확인서 줄 / 임대리스트 기록 / 어디에도 없음 체크(P12, Q3) |
| W5 찾기 순서(자산번호 → S/N → serialKey, works) | 그 앞에 확인서(P1). works 순서는 그대로 |
| W6 `이 기록이 맞아요` 를 눌러야 붙음 | 확인서 줄 기기는 서버가 순번으로 붙임(P13). 직접 찾은 기기는 그대로 |
| W2 보고 하나 = 한 업체 한 번 회수 | 그대로 + 확인서 최대 5개(P9) |
| §4 units 모양 | + confirmLine·lineAck·condition·accessories·note, match 'confirm_only'(P18) |
| §5-4 글 모양 | + 확인서·안 들어옴·특이사항 줄(P23) |
| §11 "영업 철수 확인서에서 기기 불러오기 — 이번엔 안 함" | 이번에 함 |

## 11. 연동 규칙 기준 (integration-rules — 구현 뒤 1번)
- 카톡: `deliverWithdrawalKakao`·`lib/messengerOutbox.ts`·방 이름 상수 diff 0, `enqueueOutbox` import 는 store.ts 한 곳 그대로, 시험 여부는 INSERT 때 서버 스위치만, 다시 보내기는 저장된 글 그대로, 글 만드는 함수는 순수·보낼 때 한 번.
- 영업·works·사본: **읽기만** — 반출 코드(`lib/withdrawal/**`·`app/withdrawal/**`·`app/api/withdrawal/**`)에 `it_sales_*`·works·`it_rental_list` 쓰기 0, 영업 서버 직접 호출 0(가져오기는 기존 라우트를 화면이 부름), works 새 갈래는 숫자 토막만·encodeURIComponent·8초·no-store.
- 개인정보: 확인서 select 에 contacts·custRequester·siteManager·address·rent 없음, 응답·로그·`confirms` 사본에도 없음. 로그는 code 만.

## 12. 위험

1. **영업이 확인서 줄에 자산번호·S/N 을 안 적은 경우**(영업은 기기 번호를 모를 때가 많음) → 자동 체크가 안 되고 줄을 손으로 골라야 함. 순번은 보통 있음 → 순번 기록의 번호를 흐리게 같이 보여 줌(P13 의 읽기를 고르기 단계에서도 — 1번 더 읽음).
2. **교체 확인서의 교체 전 칸이 비어 있으면** 이번 같은 기기를 번호로는 못 찾음 → 날짜·업체로 고르기(P8)·P22 안내로 막음. §8-0 에서 실제로 적혀 있는지 확인.
3. **영업이 확인서를 고친 뒤**(ver↑) 보낼 때 줄이 바뀜 → P19 다시 맞춤. 보낸 보고는 사본으로 남음(P18).
4. **가져오기가 오래됨**(누가 확인서 목록·홈을 안 열면 안 돎) → P20·P21.
5. **같은 기기가 확인서 두 장에**(교체 확인서 + 나중 철수 확인서) → 후보 둘 다, 날짜 가까운 것 먼저.
6. **영업 확인서 없는 교체**(서비스팀 AS 교체) → 여전히 works 가 예전 임대만 줌 → P22 안내로 잘못 고르기를 막고, "어디에도 없음" 체크. 서비스팀 AS 접수 시트(교체 전 자산번호가 글로 있음)를 읽는 건 범위 밖(시트 한도·자유 글).
7. **이미 보낸 보고와 겹침**(두 사람이 같은 확인서로) → P19 경고 + 상세 🔒 표시. 막지는 않음(나눠 회수가 정상일 수 있음).
8. 46대 같은 큰 철수 — 핸드폰 스크롤·50대 상한(P28).
9. 로그인 없는 앱 — 새 API 도 같은 사이트 확인만. 확인서 정보는 지금도 `/confirm-form` 에서 보이므로 새로 드러나는 것은 없고, 반출 API 는 그보다 좁게(P4).

## 13. 하지 않을 것 (범위 밖)

- 영업 확인서 처리여부·③④ 표에 쓰기, 영업 쪽 되돌려 쓰기, 영업 철수 종이 양식에 IT 값 찍어 출력(영업 pull 렌더러 사본 없음).
- normalize·가져오기 코드 고치기(철수 줄 번호를 ① `items` 에 넣는 것 포함).
- 서비스팀 AS 접수 시트 읽기, 출고 준비 완료 보고·IT재고 비고로 "마지막으로 내보낸 곳" 찾기(다음 후보).
- 지정표 찾기(P25 — 2단계 후보), 사본을 정식 찾기 곳으로(P26).
- 확인서 목록·상세의 "📥 반출 n/m" 표시, ⑤ 출고 준비 연결(2단계).
- ② OCR·인사DB, ③ IT재고, ④ 고치기 — 원래 단계대로.
- 복합기 철수 줄(P3).
