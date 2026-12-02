# 반출 보고 — 진짜로 쓰기: 카톡 켜기 + ③ IT재고 회수 입고 + 기기마다 '재고 위치' 칸 (2026-12-01 보충)

> 사용자 말(2026-12-01): "시험모드로 하지마 이제 직접 하게 해주고 재고에도 반영이 되고 그러니깐 재고에 위치 넣는 칸도 필요한 거야 그래서 완료하면 카톡 전송되게 해야 하고"
> 이 문서는 `docs/tasks/2026-11-30-it-withdrawal-report.md` 의 ③(W19~W24·§5-5·§7 ③·§8 B)을 **지금 코드(0229d37 — 확인서 먼저·상태 정상/고장/파손·missing_units)** 에 맞춘 보충.
> 우선순위: 맨 아래 §6 사용자 답(생기면) → 이 문서 S1~S16 → 11-30 W19~W24(바뀐 것은 §8 표).
> 봇 초대(방 `! IT 반출`)는 팀장이 따로 물음 — 여기선 안 물음.
>
> **사용자 답 (2026-12-01 — 이 문서의 S 결정보다 우선)**
> - **봇 초대: "초대했어요"** → 카톡 스위치는 ③ 기다리지 않고 **먼저 켬**(팀장 커밋, 스위치 + 설명서·releases 만). 켠 뒤 보낸 보고는 시험이 아니라서 ③ 배포 뒤 `🔁 재고 다시 넣기`로 재고에 넣을 수 있음.
> - **재고 위치(S1 을 바꿈)**: "데스크탑 노트북은 오버홀대기로 빼고 모니터는 바로 재고로 잡아서 위치가 A1 이런 게 필요한 거야"
>   - **데스크탑·노트북**: 위치 = `오버홀대기`(고장·파손이면 `수리대기` — 11-30 Q3 답 유지). 칸은 칩만(`오버홀대기`·`수리대기`·`재고 안 바꿈`), 직접 적기 없음.
>   - **모니터**: 정상이면 **선반 위치(A1 등)를 적어야 함** — 빈 칸으로 시작, `it_zone_locations` 목록 제안(datalist) + 글로 적기, **비면 보내기 막음**("모니터 위치를 적어 주세요" — `재고 안 바꿈` 을 고르면 통과). 고장·파손 모니터는 `수리대기` 로 미리 채움(바꿀 수 있음).
>   - S4 의 "선반 꼴이면 상품화완료로 보여요" 노란 안내는 **모니터에선 안 띄움**(의도한 것). 데스크탑·노트북에는 직접 적기가 없으니 해당 없음.
>   - 위치 없이 보낸 옛 보고(카톡만 켜진 사이)의 모니터는 ③ 이 쓰지 않고 issue `need_location` → 상세 재고 상자에서 위치를 적고 `🔁 재고 다시 넣기`(그 칸은 서버가 같은 S4 규칙으로 검사해 units[].stock.location 에 조건부 update).
> - **Q1(시험 보고)**: 추천안 — 그대로 연습으로 둠(카톡·재고 안 감). 실제 회수였던 시험 보고는 지우고 새로 씀(설명서·releases 에). **반출 끝(R4)은 시험 보고를 안 셈**으로 바뀜(`2026-12-01-withdrawal-confirm-image.md` 머리 참고).
> - **Q3(첫 진짜 보고)**: 다음 실제 회수 한 건으로 카톡 확인. 재고 스위치는 ③ 배포 + integration-rules 후 검사 통과 뒤 팀장이 켬(사용자 말 "재고에도 반영" = 승인).

크기: **큰 일**(서버 새 파일 2 + 화면 4~5 파일). **SQL 없음**(③ 칸 `stock_applied`·`stock_issues`·`stock_started_at`·`receiving_links` 와 검사 `it_withdrawal_reports_test_no_stock` 은 11-30 SQL 에 이미 있음 — `supabase/withdrawal_schema.sql` 95~112·153줄 확인).
외부 쓰기 2곳: **카톡**(스위치) · **IT재고 시트**(위치·비고) → integration-rules **구현 전·후**(§4).

---

## 0. 쉬운 말 요약

- **카톡**: 이 작업이 배포되면 `📨 보내기` = 카톡방 `! IT 반출` 에 바로 가요. 맨 위 "🧪 시험 모드" 띠가 사라져요. 지금까지 시험으로 저장한 보고는 그대로 시험이에요(Q1).
- **재고 위치 칸(새로)**: 기기마다 "재고 위치" — 상태를 고르면 **저절로 채워져요**(정상 → `오버홀대기`, 고장·파손 → `수리대기`). 칩으로 바꾸거나 `직접 적기`(목록에서 고르거나 글로), `재고 안 바꿈` 도 있어요.
- **보내면**: 카톡이 가고, 몇 초~1분 안에 IT재고 시트의 그 기기 **위치**가 고른 곳으로, **비고** 끝에 `26.12.01 OO상사 회수` 가 붙어요. 상세 화면 "📦 IT재고 반영" 상자에서 한 대씩 결과가 보여요.
- IT재고에 그 기기가 이미 **선반(J2 등)·판매·폐기**처럼 다른 위치로 적혀 있으면 **안 바꾸고** "지금 위치 J2 라 안 바꿨어요"(11-30 답 Q9 그대로).
- IT재고에 없는 기기는 `📦 입고 대장으로 넘기기` → 입고 대장에 렌탈입고예정 한 줄(11-30 답 Q11 그대로).
- 못 쓴 기기는 `🔁 재고 다시 넣기`(카톡은 다시 안 가요).

---

## 1. 카톡 켜기

### 1-1 스위치 하나로 되는가 — **된다**(코드로 확인)
- `lib/withdrawal/config.ts` `WITHDRAWAL_KAKAO_ENABLED = true` → `app/withdrawal/actions.ts submitWithdrawalReport` 의 `isTest = !WITHDRAWAL_KAKAO_ENABLED`(716줄)가 false → INSERT `is_test=false` → `deliver(rid)` → `lib/withdrawal/store.ts deliverWithdrawalKakao`(줄 읽기 → `.eq('is_test', false).is('sent_at', null)` 차지 → `enqueueOutbox(WITHDRAWAL_KAKAO_ROOM, row.message)`).
- 환경값 `MESSENGER_SUPABASE_URL`·`MESSENGER_SUPABASE_ANON_KEY` 는 출고 준비가 이미 Production 에서 씀 → 추가 설정 없음.
- **이미 저장된 시험 보고는 그대로 시험**: `deliverWithdrawalKakao` 는 스위치가 아니라 **줄의 `is_test`** 만 봄 → 'test'. 다시 보내기 액션도 시험 보고 거절(actions.ts 806·812줄). DB 검사 `test_not_sent`·`test_no_stock` 이 시험 보고의 sent_at·stock_started_at 을 막음 → **시험 보고는 카톡·재고 둘 다 영영 안 감**(Q1 에서 "진짜로 보내기"를 고르지 않는 한).

### 1-2 화면에서 '시험' 이 사라지는 곳 / 남는 곳
| 곳 | 켜면 |
|---|---|
| 새 보고 맨 위 `TestModeBand`(WithdrawalForm 1652줄) · 목록 위(WithdrawalListPage 151줄) | 사라짐(스위치로 감싸져 있음) |
| 보낼 글 미리 보기 `SendPreview testMode` | "카톡방 "! IT 반출" 에 갈 글" 로 바뀜 |
| 보낸 뒤 안내 `kakaoStateMessage` | test 문구 대신 sent/uncertain/failed |
| 상세 `🧪 시험` 딱지·"시험 보고라 지울 수 있어요" · 목록 칩 `시험` | **남음 — 옛 시험 보고에만**(줄의 is_test) |
| 보내기 확인 창 문구(WithdrawalForm 1567~1569줄) | 이미 스위치로 나뉘어 있음 |
| 설명서 `lib/manual/docs/withdrawal.ts`("지금은 시험 모드" 문장들) · `lib/releases.ts` | **사람이 고쳐야 함**(developer B·팀장) |

### 1-3 켜기 전 확인할 것
1. 봇이 방 `! IT 반출`(느낌표 뒤 띄어쓰기)에 있음 — 팀장이 묻는 중.
2. 첫 진짜 보고는 **사용자 허락 뒤 1대짜리 실제 회수 한 건**(CLAUDE.md "카톡 = 화면 확인 + 봇 초대 + 시험 글 1번 허락 뒤") → 카톡방에 왔는지 + 홈 "카톡 발송 대기" 0 으로 돌아오는지(봇이 가져가면 지움).
3. 앨범 주소가 운영 주소인지 — `siteOrigin()` = `NEXT_PUBLIC_SITE_URL` → 없으면 요청 host. 사람이 운영 주소로 쓰면 그 주소(미리보기 배포 주소에서 보내면 그 주소가 글에 박힘 — 운영에서만 보낼 것).
4. 시험 모드에서 outbox 호출이 0 이던 것(QA 검사)을 이제 "켜진 뒤 보고당 최대 1번"으로 바꿔 검사.

### 1-4 카톡 글 모양 점검(실제로 나가도 되나) — **됨, 주의 2개**
지금 글(`lib/withdrawal/message.ts buildWithdrawalMessage`, 보낼 때 서버가 한 번 만들어 저장 → 다시 보내기도 저장된 글 그대로):
```
[IT 반출 보고] 12/1(월)
업체명 : OO상사
확인서 : R-000000-01 철수 (IT 3대 중 2대 들어옴)
기기 : 2대 (품목 / 모델명 / 시리얼 / 자산번호)
1) 노트북 / NT950XXX / ABC12345 / A0001
2) 모니터 / (미입력) / XYZ98765 / A0002 (파손)
안 들어옴 : 1) 노트북 / A0003 (고객 보관)
요청자 : 홍길동
회수사유 : 계약종료 — 계약기간 만료
작성자 : 홍길동
특이사항 : 어댑터 1개 없음

📷 현장사진 3장 모아보기:
https://<앱 주소>/album?id=<보고 id>
```
- 연락처·주소·금액 없음(P4) ✓, 빈 칸 "(미입력)" ✓, 특이사항 줄바꿈은 한 줄로 ✓, 확인서 없는 보고는 11-30 모양 그대로 ✓.
- 주의 ① **큰 철수(40대 넘게)는 글이 길어짐**(줄당 ~50자 → 2천 자 넘음). 카톡방에서 "전체보기"로 접힐 뿐이지만 봇이 긴 글을 자르는지는 확인 못 함 → 첫 큰 보고 때 확인(위험 §7-3).
- 주의 ② **재고 위치는 글에 안 넣음**(S14) — 글은 INSERT 때 만들고 재고 결과는 그 뒤라, 넣으면 "결과"가 아니라 "계획"이 됨.

---

## 2. ③ IT재고 회수 입고 + 재고 위치 칸

### 2-1 결정 표 (S)

| # | 결정 | 상태 | 근거·지금 코드 |
|---|---|---|---|
| **S1** | 기기마다 **재고 위치 칸**. 기본값 = 상태로(정상 → `오버홀대기`, 고장·파손 → `수리대기`). 사람이 칩 `오버홀대기`·`수리대기`·`직접 적기`·`재고 안 바꿈` 으로 바꿈. 사람이 직접 고친 뒤엔 상태를 바꿔도 위치는 안 따라감(`locationTouched`) | 추천(팀장 안 + 사용자 말) | W19(Q3 답)를 기기별 칸으로 넓힘. `lib/inventory/status.ts` — 시트엔 상태 칸이 없고 **위치 글자로 상태를 판정**(오버홀 → 상품화준비중, 수리 → 수리중) → 위치만 쓰면 됨 |
| **S2** | 칸 자리 = **`components/withdrawal/ui/ManualFields.tsx`**(상태·부속품·메모 묶음) 안 — 확인서 체크표(`ConfirmChecklist`)·확인서 밖 기기(`UnitCard`)가 같이 씀 → 한 곳만 고치면 둘 다 | 확정 | 지금 구조 |
| **S3** | `직접 적기` 고를 목록 = **Supabase `it_zone_locations`**(재고 현황판 위치 목록 — `app/inventoryStatus/actions.ts listZoneLocations`, 이름만) 를 화면 열 때 1번 → `<datalist>`. **시트 안 읽음**(분당 60회 한도) | 추천 | 위치 후보를 시트 5탭에서 뽑으면 새 보고를 열 때마다 batchGet 1회. 표에 무엇이 들어 있는지는 구현 첫날 확인(비었으면 칩 두 개 + 글로만) |
| **S4** | 서버 검사(위치 글): 앞뒤 공백 뗌, 1~30자, 줄바꿈·제어 문자 없음, **`임대중` 금지**(회수 기기), 빈 값 = 기본값. `재고 안 바꿈` = `stock.want=false`. 선반 꼴(`A1`·`J2` 등 `^[A-FIL]\d+$`)이면 화면에 노란 "선반 위치면 IT재고에 바로 '상품화완료'로 보여요 — 오버홀 전이면 오버홀대기로"(막지 않음) | 추천 | status.ts 판정 규칙 |
| **S5** | 저장: `units[].stock = { want, location }`(jsonb — **SQL 없음**). 옛 보고·카톡만 켜고 재고 끈 사이 보고는 location 없음 → 재고 넣을 때 그 순간 상태로 기본값 | 확정 | types.ts `stock: { want }` 에 칸 하나 |
| **S6** | 대상 기기 = 이 보고 `units` 전부(들어온 기기만) 중 `stock.want` — **확인서 줄 기기(match `confirm_only` 포함)·임대리스트 기록 기기·어디에도 없는 기기 모두 찾음**(자산번호·S/N 이 있으면). **안 들어온 줄(missing_units)은 units 가 아니라 절대 안 씀** | 확정 | 확인서만 있고 자산번호만 있는 기기도 IT재고엔 그 번호로 있는 게 정상 |
| **S7** | 찾기(W20 그대로): 보고 한 번 실행에 **`listAllAssets` 1번**(batchGet) → 자산번호(같은 번호 두 탭이면 기기 품목 탭) → S/N 같음 → serialKey. **그 기기 품목 탭을 못 읽었으면 `error`("노트북 탭을 못 읽었어요")** — not_found 아님. 번호가 둘 다 없으면 `not_found`("번호가 없어 못 찾음") | 확정 | `lib/inventory/tabRead.ts`·CLAUDE.md 속도 절 |
| **S8** | 판정(순수 `stockRules.ts`): 못 찾음 `not_found` · 찾은 줄 자산번호 빔 `no_asset_id`(앱은 자산번호 칸을 못 씀 — W22) · 줄 자산번호 ≠ 보고 자산번호 `conflict` · **지금 위치가 `임대중`·빈 칸·`오버홀대기`·`수리대기` 가 아니면 `skipped`**("지금 위치 J2 라 안 바꿨어요" + `IT 재고에서 보기` 링크 `/?asset=A0001`) · 이미 목표 위치 + 비고에 같은 꼬리 → `applied`(안 씀) | 확정 | **W21 가드는 사람이 적은 위치여도 유지**: 가드는 "목표"가 아니라 시트의 "지금 위치"를 보는 것 — 늦게 쓴 보고가 이미 선반에 올린 기기를 되돌리는 위험은 목표가 누구 것이든 같음. 덮어쓰기 단추는 안 만듦(그 기기는 IT 재고 화면에서 사람이 직접) |
| **S9** | 쓰기(W19 그대로): `updateAssetInSheet(줄 자산번호, {...줄, location: 목표, history: 비고 + ' / ' + 꼬리}, 줄)` — **before = 방금 읽은 줄**(동시 수정 검사·바뀐 칸만·RAW·수식 칸 안 씀·쓰기 직전 그 줄 다시 읽어 자산번호 확인은 함수가 함). 꼬리 = `yy.mm.dd 업체명 회수`(**회수일 report_date** 기준, 업체명의 `/`·`*` 뺌). `SheetWriteRefused` → `error`(이유 문구 `lib/syncFailure.ts`) — **applied 로 안 적음**. 성공 → `logAssetMovement`(메모 "반출 보고 — OO상사 회수(고장)") | 확정 | `lib/inventory/sheets.ts updateAssetInSheet`(862줄) · `sheetCellPlan.WRITABLE_ROLES` 에 `location`·`remark` 있음 → 금지 칸 아님 |
| **S10** | 11-30 §5-5-3 의 "S/N 으로 찾은 줄은 쓰기 전 getAssetFromSheets 로 한 번 더" **뺌** — S/N 으로 찾은 줄도 쓰는 건 그 줄의 **자산번호**로 하고, `updateAssetInSheet` 가 쓰기 직전 그 줄을 다시 읽어 자산번호를 확인하므로 같은 기기가 보장됨. `getAssetFromSheets` 는 번호 하나에 최대 11회 읽기(CLAUDE.md) | 판단 | 읽기 한도 |
| **S11** | 비고 꼬리에 상태(고장·파손) 글자를 **넣지 않음** | 확정 | status.ts — 모니터는 비고에 '파손'이 있으면 상태가 '기타'로 바뀜(의도치 않은 상태 변경) |
| **S12** | 실행 = 보내기 응답 **뒤 `after()`**(시험 아님 + `WITHDRAWAL_STOCK_ENABLED` + 대상 1대 이상). **한 번에 한 실행만**: `stock_started_at` 조건부 차지(비었거나 5분 지남, 또는 지난 실행이 다 끝남) → 시트 쓰기 **전에** 차지. 기기마다 결과를 바로 보고 줄에 기록(`stock_applied` 에 열쇠 / `stock_issues` 에 이유 — 넣으면 issues 에서 뺌) | 확정 | W23 · 출고 준비 `applyStockForReport`·`readStockState` 방식. 차지는 after() 와 🔁 가 겹쳐 같은 배열을 덮어쓰지 않게(출고 준비엔 없던 보강) |
| **S13** | 한도: 실행 하나 = 읽기 1(batchGet) + 기기마다 읽기 1(쓰기 직전 줄)·쓰기 1. **12대 넘으면 기기 사이 3초 쉼**(분당 20대 — 앱 전체가 같이 쓰는 분당 60회 안), 남은 시간이 30초 아래면 멈추고 나머지는 "끊김 → 🔁"(page `maxDuration = 300` 이미 있음). 50대 ≈ 3분 | 추천 | W20·CLAUDE.md 실재고 429 사고 |
| **S14** | 화면 결과: 상세 "📦 IT재고 반영" 상자 — 기기마다 `✅ 오버홀대기로` / `⏸ 지금 위치 J2 — 안 바꿈` / `❓ IT재고에 없음 [📦 입고 대장으로 넘기기]` / `⚠ 못 씀(이유)`. 보낸 직후·🔁 직후에만 **3초마다 최대 90초** `getWithdrawalStock(id)`(그 4칸만 select)로 갱신, 결과 없는 기기는 5분 지나면 "끊김". `🔁 재고 다시 넣기`(카톡 안 감, 실행 중엔 꺼짐). 목록 `재고` 칸·`재고 안 넣음` 칩은 이미 있음(스위치로 켜짐) | 확정 | W23. 3초 갱신은 **사람이 누른 뒤 90초로 끝나는** 읽기라 `useAttentivePolling` 규칙(켜 둔 화면의 무기한 자동 새로 고침) 예외 — 코드 주석에 이유를 적을 것 |
| **S15** | IT재고에 없는 기기(W24 그대로): `📦 입고 대장으로 넘기기` = `it_receiving_log` 렌탈입고예정 한 줄(입고대기·품목·모델·자산번호·S/N·업체·예정일 = 회수일·**위치 = 그 기기 재고 위치**·메모 "반출 보고 <날짜> OO상사"). `receiving_links`(기기 열쇠 → {receivingId, at})로 두 번 눌러도 한 줄. 쓰기는 `lib/receiving.ts receivingInputToRow` + insert `.select('id')` (기존 `createReceiving` 은 id 를 안 돌려주고 revalidatePath('/receiving') 를 부름 → 반출 쪽 server-only 함수에서 직접) | 확정(Q11 답) | `app/confirmForm/actions.ts` 의 철수 간단 등록과 같은 줄 모양 |
| **S16** | 미리 보기: 보내기 위 `📦 IT재고 미리 보기` 단추(누를 때만 batchGet 1번) — 기기마다 "지금 임대중 → 오버홀대기" / "지금 J2 — 안 바꿀 거예요" / "IT재고에 없음". **안 눌러도 보내짐** | 추천 | 11-30 `previewWithdrawalStock`. 자동으로 읽으면 화면 열 때마다 시트 한도를 씀 |

### 2-2 데이터(SQL 없음)
```
units[].stock : { want: boolean, location?: string }     ← location 새로(S5)
stock_applied  : ["<unit key>", …]                         ← 이미 있음
stock_issues   : { "<unit key>": { reason:'not_found'|'no_asset_id'|'conflict'|'skipped'|'error', message, at, currentLocation?, sheetAssetId? } }  ← 이미 있음(타입 그대로)
stock_started_at, receiving_links                          ← 이미 있음
draft units[] 에 stockLocation?: string, stockWant?: boolean(이미 있음 — 화면이 아직 안 보냄)
```
- 브라우저 임시 기억(`components/withdrawal/draftStorage.ts` v2)에 `stockLocation`·`locationTouched` 를 **선택 칸으로** 더함(v2 그대로 읽힘 — 없으면 상태로 기본값).
- 새 상수(config.ts — `WITHDRAWAL_FIELD_MAX` 에 넣지 말 것, FIELD_LABEL 이 그 키 전부를 요구): `WITHDRAWAL_STOCK_LOCATION_BY_CONDITION`, `WITHDRAWAL_STOCK_LOCATION_CHIPS = ['오버홀대기','수리대기']`, `WITHDRAWAL_STOCK_REPLACEABLE = ['임대중','','오버홀대기','수리대기']`, `WITHDRAWAL_STOCK_LOCATION_MAX = 30`, `WITHDRAWAL_STOCK_FORBIDDEN = ['임대중']`.

### 2-3 흐름
- **핸드폰(현장)**: 기기 카드(또는 체크표 줄)마다 상태 칩 아래 "재고 위치 [오버홀대기✓][수리대기][직접 적기][재고 안 바꿈]" → 고장 누르면 수리대기로 저절로 → (선택) `📦 IT재고 미리 보기` → `📨 보내기` → 상세: 카톡 상태 + "📦 IT재고 반영 2/3…" 이 몇 초 안에 채워짐.
- **PC**: 같은 칸(체크표 오른쪽 수기 칸 안). 상세 상자에서 `🔁 재고 다시 넣기`·`📦 입고 대장으로 넘기기`·`IT 재고에서 보기`.
- **서버**: submit — INSERT(stock.location 은 서버가 검사·기본값) → 카톡(한 길) → `after()` `applyWithdrawalStock(id)`(S12 차지 → S7 → S8 → S9 → 기록). 🔁 = 같은 함수(아직 결과 없거나 issue 인 기기만, 카톡 안 부름).
- **페이지에서 시트를 읽지 말 것**(`app/withdrawal/**/page.tsx` — 액션의 revalidatePath 가 page 를 다시 그림). 새 액션은 revalidatePath 를 부르지 않거나, 불러도 시트 안 읽는 page 만.

---

## 3. 순서 · 작업 분해

### 3-1 추천 순서
**(가) 카톡 켜기 + ③ 재고·위치 칸 → 먼저 배포** → **(나) 확인서 그림·반출 끝**(`docs/tasks/2026-12-01-withdrawal-confirm-image.md`).
- (가) 안에서도 **스위치 두 개는 각각 마지막 커밋**: 코드 배포(스위치 끈 채 — 화면에 위치 칸만 보이고 쓰기 없음) → integration-rules 후 검사 통과 → 카톡 스위치 켜는 커밋(봇 초대·사용자 허락 뒤) → 첫 진짜 보고 1대로 IT재고까지 확인 → 재고 스위치 켜는 커밋. (카톡만 켜진 사이에 보낸 보고도 나중에 🔁 로 재고에 넣을 수 있음 — 시험 보고가 아니라서.)
  사용자가 "한 번에"를 원하면 두 스위치를 같은 커밋으로(단, 첫 보고는 1대짜리로).

### 3-2 (가)·(나) 파일 겹침 나누기
겹치는 파일: `lib/withdrawal/{types,config,store}.ts`, `app/withdrawal/actions.ts`, `components/withdrawal/{WithdrawalForm,WithdrawalDetail}.tsx`, `app/globals.css`, `lib/manual/docs/withdrawal.ts`, `lib/releases.ts`.
- **(가)가 먼저 이 파일들을 고쳐 배포**. 그동안 (나)는 **새 파일만** 만듦: 스파이크, `lib/withdrawal/{confirmImage,confirmImageRules,returnProgress}.ts`, `components/withdrawal/{useConfirmImages.ts,ui/ConfirmImageCard.tsx}`, `public/vendor/html2canvas-1.4.1.min.js`, `app/confirm-form/withdrawalBadgeActions.ts`, `components/salesConfirms/*`(반출 끝 — (가)와 안 겹침).
- (가) 배포 뒤 (나)가 겹치는 파일에 끼워 넣음(같은 developer 가 연달아 맡으면 충돌이 적음). `actions.ts submitWithdrawalReport` 는 (가)가 `after()` 한 덩어리, (나)가 "그림 붙이기" 한 덩어리 — 서로 다른 단계라 줄이 안 겹치게 함수로 빼 둘 것(`scheduleStock(...)`, `serverConfirmImages(...)`).

### 3-3 (가) 누가 무엇을

| 누가 | 할 일 | 파일 |
|---|---|---|
| **integration-rules** | **구현 전**: §4 기준 확인(특히 S8 가드·S9 쓰기·S12 차지) | — |
| **developer A** (서버, opus 권함) | 상수·타입(S5) → 순수 `stockRules.ts`(찾기·판정·꼬리·위치 검사·기본값) → `stock.ts`(차지·listAllAssets 1번·기기마다 쓰기·결과 기록·쉼·입고 대장 넘기기) → actions: cleanDraft 위치 검사, submit `after()`, `getWithdrawalStock`·`retryWithdrawalStock`·`previewWithdrawalStock`·`handoffWithdrawalToReceiving` → store 읽기 칸(stock 4칸 작은 select) | `lib/withdrawal/{types,config,store}.ts`, 새 `lib/withdrawal/stockRules.ts`(순수 — import 는 같은 폴더 순수 파일·타입만), 새 `lib/withdrawal/stock.ts`(server-only, 'use server' 아님), `app/withdrawal/actions.ts` |
| **ui-designer** | `ManualFields` 에 재고 위치 줄(칩 4 + 직접 적기 칸 16px + datalist 자리 + 선반 꼴 노란 안내), 새 `StockBox`(결과 상자·🔁·넘기기·IT 재고 링크·끊김), 미리 보기 줄 모양 | `components/withdrawal/ui/ManualFields.tsx`, 새 `components/withdrawal/ui/StockBox.tsx`, `app/globals.css`(`.wd-stock-*` — PC 는 핸드폰 블록 앞, 핸드폰은 블록 안) |
| **developer B** (화면) | 위치 상태(기본값·touched·상태 바꾸면 따라감)·draft·`listZoneLocations` 1번·보낼 때 draft 에 stockLocation/stockWant·미리 보기 단추 → 상세 StockBox 연결(보낸 직후·🔁 직후 3초×90초)·넘기기 → 체크표·기기 카드에 props 넘기기 → 설명서(시험 모드 문장 정리 + 재고 위치·결과·다시 넣기·넘기기) | `components/withdrawal/{WithdrawalForm,WithdrawalDetail}.tsx`, `components/withdrawal/draftStorage.ts`, `components/withdrawal/ui/{ConfirmChecklist,UnitCard}.tsx`(props 통과만), `lib/manual/docs/withdrawal.ts` |
| **qa-checker** | §5 | — |
| **integration-rules** | **구현 후**: §4 — 실패면 그 코드 푸시 안 함 | — |
| 팀장 | diff 직접(stock.ts 전부·actions after()), 스위치 커밋 2개(사용자 허락 뒤), `lib/releases.ts`(시험 모드 끝·재고 위치), CLAUDE.md 반출 절(시험 모드 문장 → 운영 + ③ 규칙), deploy-check 전후, 첫 진짜 보고 확인 | `lib/withdrawal/config.ts`(스위치 줄만), `lib/releases.ts`, `CLAUDE.md` |

**안 건드림**: `lib/inventory/**`(부르기만 — updateAssetInSheet·listAllAssets·sheetCellPlan 변경 0), `lib/messengerOutbox.ts`·`deliverWithdrawalKakao`·`WITHDRAWAL_KAKAO_ROOM`, 출고 준비 전부(`applyStockUnit` 포함), `app/receiving/actions.ts`(import 안 함 — 'use server'), `supabase/**`, `lib/salesConfirms/**`.
홈 카드 "반출 재고 안 넣음 n대"(11-30 ③ 표의 `lib/homeDashboard.ts`)는 (가) 다음 작은 일로(목록 칩으로 먼저 충분).

---

## 4. 연동 규칙 기준 (integration-rules — 구현 전·후, 11-30 §8 A·B 재사용 + 보강)

- **A 카톡(11-30 §8 A·A 보강 그대로)**: 방 이름 상수 반출 쪽 한 곳 · 보고당 outbox INSERT 최대 1번 · `sent_at is null` 조건부 차지·차지한 값일 때만 되돌림 · 시험 여부는 INSERT 때 서버 스위치만, 그 뒤엔 줄의 is_test 만 · 다시 보내기는 저장된 글 그대로 · **재고 실행·🔁 재고·입고 넘기기는 outbox 를 안 부름** · 출고 준비 카톡 경로 diff 0.
  + 보강: 스위치 켜는 커밋은 **config.ts 한 줄**(다른 변경과 섞지 않음), 켠 뒤 시험 보고의 카톡·재고는 여전히 불가(줄 is_test·DB 검사).
- **B IT재고 시트(11-30 §8 B 그대로)**: 위치·비고 **두 칸만** · `updateAssetInSheet` 에 before(방금 읽은 줄) · category 안 바꿈 · 자산번호 칸 안 씀 · 쓰기 직전 줄 다시 읽기는 함수가 · 실행 하나에 `listAllAssets` 1번(반복문 안 시트 읽기 = 함수 안 줄 1개뿐) · 못 읽은 탭 ≠ 없음 · 거절·실패를 applied 로 안 적음 · `stock_applied` 로 중복 없음 · 허용 위치 밖이면 안 씀 · 결과 보관(캐시) 없음.
  + 보강: ① 목표 위치 = 서버가 검사한 값(1~30자·`임대중` 금지·빈 값은 상태 기본값) — **화면 값을 그대로 쓰지 않음** ② 가드(S8)는 사람이 적은 목표에도 적용 ③ 한 번에 한 실행(`stock_started_at` 조건부 차지 — 시트 쓰기 전) ④ 12대 넘으면 쉼·시간 다 되면 멈춤(S13) ⑤ `is_test` 보고·`WITHDRAWAL_STOCK_ENABLED=false` 면 시트 호출 0(코드로) ⑥ 비고 꼬리에 `/`·`*`·상태 글자 없음 ⑦ 입고 대장 넘기기 = 앱 표만(시트 0), `receiving_links` 로 한 줄 ⑧ page 에서 시트 안 읽음.
- **C 공통**: works·사본·영업 표 읽기만 · 로그·응답엔 code 만(시트 오류 원문·행 값 금지) · 시험 중 실제 카톡·시트 쓰기 금지.

## 5. qa-checker 검사 목록
- 공통: `npx tsc --noEmit`, `npm run build`, 바뀐 파일이 §3-3 표 안, "안 건드림" diff 0, 'use server' 엔 async 만 export, 비밀값·실제 상호/이름/자산번호 없음.
- 순수(Node 24): `stockRules` — 자산번호 → S/N → serialKey, 두 탭 같은 번호 = 품목 탭, 품목 탭 못 읽음 = error(not_found 아님), 번호 둘 다 없음, 줄 자산번호 빔 = no_asset_id, 다름 = conflict, 허용 위치 4가지(빈 칸 포함)·그 밖(`J2`·`판매`·사람 이름) = skipped, 이미 목표+같은 꼬리 = 안 씀, 꼬리(회수일·`/`·`*` 빠짐·상태 글자 없음), 위치 검사(30자·줄바꿈·`임대중` 거절·빈 값 = 상태 기본값·파손 = 수리대기), 선반 꼴 판정.
- 서버: `is_test` 보고에 재고 실행 0, 스위치 끔 = 시트 호출 0, 차지 실패면 실행 안 함, `SheetWriteRefused` → issue(applied 아님), 🔁 가 applied 기기 안 건드림·outbox 안 부름, 입고 넘기기 두 번 = 한 줄, missing 줄은 대상 아님, 확인서 줄 기기(confirm_only)도 대상.
- 카톡: 스위치 켠 상태 = 새 보고 is_test false·outbox 1번(가짜 fetch 로 — 실제 발송 금지), 옛 시험 보고 retry 거절, 글은 지금과 글자까지 같음(위치 안 들어감).
- 화면: 1920·1280·390, 위치 칩 기본값이 상태 따라감·직접 고친 뒤엔 안 따라감, 입력 16px, 시험 띠 사라짐(스위치 켠 빌드), 옛 시험 보고 상세 `🧪 시험` 남음, StockBox 4상태, 3초 갱신이 90초 뒤 멈춤.

---

## 6. 사용자에게 물을 것 (쉬운 말, 추천안 먼저)

**Q1. 지금까지 '시험'으로 저장한 반출 보고는 어떻게 할까요?**
- **추천: 그대로 둬요(연습용으로 봄) — 카톡·재고에 안 가요.** 그중 **실제 회수였던 게 있으면 새로 써 주세요**(그 시험 보고는 지우면 돼요). 그리고 확인서 목록의 "반출 끝" 계산에서 **시험 보고는 이제 빼요** — 그래야 연습에 쓴 철수 확인서가 목록에 다시 나와 진짜 보고를 쓸 수 있어요(확인서 그림 설계 R4 를 이렇게 바꿈).
- 대안: 시험 보고 상세에 `🚀 진짜로 보내기` 단추(카톡 + 재고까지 — 사진 다시 안 올려도 됨). 연습으로 만든 보고를 실수로 누르면 카톡방에 잘못 가요.

**Q2. 재고 위치 칸 — 이렇게 할까요?**
- **추천: 기기마다 상태로 미리 채움(정상 → 오버홀대기, 고장·파손 → 수리대기) + `오버홀대기`·`수리대기`·`직접 적기`·`재고 안 바꿈` 중에서 바꾸기.** `직접 적기`는 재고 현황판의 위치 목록에서 고르거나 글로 적어요(예: 선반 번호). 선반 번호를 적으면 IT재고에 바로 "상품화완료"로 보이니 오버홀 전이면 오버홀대기로 두세요.
- 대안 가: `오버홀대기`·`수리대기` 두 개만(직접 적기 없음 — 실수가 적음).
- 대안 나: 위치 칸 없이 상태로만 정함(11-30 처음 설계).

**Q3. 첫 진짜 보고로 확인해도 될까요?**
- **추천: 다음 실제 회수 중 기기 1대짜리 한 건으로** — 카톡방에 글이 오는지, IT재고 시트의 그 기기 위치·비고가 바뀌는지 같이 봐요. 그 전까지 재고 반영은 꺼 둘 수 있어요(카톡만 먼저).

(이미 답한 것 — 다시 안 물음: IT재고가 선반·판매 등 다른 위치면 안 바꿈(11-30 Q9) · IT재고에 없으면 입고 대장 렌탈입고예정(Q11) · 비고 꼬리 `yy.mm.dd 업체명 회수`(Q3) · 봇 초대(팀장).)

## 7. 위험
1. **카톡 방 글자·봇** — 방 이름이 한 글자라도 다르면 outbox 에 쌓이기만 함 → 홈 "카톡 발송 대기" 로 확인(§1-3).
2. **IT재고 잘못된 줄** — S/N 표기 차이로 다른 기기를 고름 → 자산번호가 있는 줄만 쓰고(S8 no_asset_id), 쓰기 직전 자산번호 재확인(함수), 허용 위치 가드.
3. **큰 철수의 시간·한도** — 50대 ≈ 3분, 다른 화면(실재고 조사 등)이 같은 분에 시트를 많이 쓰면 429 → 그 기기는 error → 🔁. 카톡 글도 길어짐(§1-4).
4. **after() 가 끊김**(배포·함수 시간 초과) → 결과 없는 기기 5분 뒤 "끊김" + 🔁(S14). 차지가 5분 뒤 풀림.
5. **사람이 적은 위치가 오타** — 선반 꼴 안내·datalist 로 줄이지만 막지는 않음. 시트에서 사람이 고침.
6. **입고 대장 두 길** — 예전 "철수 확인서 간단 등록"(렌탈입고예정)과 반출 보고 넘기기를 둘 다 하면 입고완료가 위치를 한 번 더 바꿈 → 설명서에 "반출 보고를 쓰면 간단 등록의 철수는 안 해도 돼요"(11-30 위험 7 그대로).
7. **(나)와 겹치는 파일** — §3-2 순서를 지키지 않으면 WithdrawalForm·actions.ts 충돌. (나)는 (가) 배포 뒤 겹치는 파일에 손댐.
8. **3초 갱신 규칙 예외** — 사람이 누른 뒤 90초만. 무기한 자동 새로 고침으로 바꾸지 말 것(CLAUDE.md 전송량).

## 8. 11-30 설계에서 바뀌는 것
| 11-30 | 이 문서 |
|---|---|
| W19 위치 = 상태로만(정상 오버홀대기 / 고장 수리대기) | 기기마다 위치 칸, 상태는 기본값만(S1~S5). 파손도 수리대기 |
| W19 "상태 상품화준비중·수리중" | 시트에 상태 칸 없음 — 위치 글자로 판정되므로 위치만 씀 |
| §5-5-3 S/N 으로 찾은 줄은 쓰기 전 getAssetFromSheets 한 번 더 | 뺌(S10 — updateAssetInSheet 의 자산번호 재확인으로 충분, 읽기 한도) |
| W23 재고 실행 | + 한 번에 한 실행 차지(S12)·12대 넘으면 쉼(S13) |
| ③ 대상 = matched·not_in_list 기기 | + 확인서 줄 기기(confirm_only). 안 들어온 줄은 대상 아님(S6) |
| §7 ③ 표의 홈 카드 | (가) 다음으로 미룸 |
| 확인서 그림 설계 R4 "시험 보고도 끝으로 셈" | 카톡을 켠 뒤엔 시험 보고 안 셈(Q1 추천 — 답에 따라) |

## 9. 하지 않을 것
- 카톡 글에 재고 위치·결과 넣기(S14 주의 ②), 시험 보고를 진짜로 바꾸기(Q1 대안을 고르지 않는 한), 허용 위치 밖 덮어쓰기 단추, IT재고에 새 줄 만들기(W24), 위치 후보를 시트에서 뽑기(S3), ④ 보낸 보고 고치기·⑤ 출고 준비 연결·② OCR·인사DB(원래 단계대로), 홈 카드(다음 작은 일).
