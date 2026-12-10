# 출고 준비 — 택배·퀵 표시 + 누가 가는지(★·위탁) + 상호 읽기 고침 (2026-12-10, 확정판)

설계: 기획실 도면우 · 요청: 사용자 신고 2026-12-10("이런 두 가지 실수가 생기지 않도록 해 줘") · 최종 결정: 팀장(혼합안)
관련 설계: `2026-11-27-sales-confirm-prep-merge.md`(4-0 F28~F30 직송 · 4-1 짝짓기 · 4-2 보고 기기). **이 문서가 F28 "위탁은 보통 건"보다 우선.**
실데이터 조사: 네이버 CalDAV **읽기만**(2026-11-20~12-16, '납품철수교체…' 캘린더 356건 · IT 일정 115건) + 영업 웹앱 GitHub **읽기만**(main 391dfbb). DB 는 로컬 키가 없어 못 읽음.

## 사용자 답 · 최종 결정 (2026-12-10) — 이 문서의 기준

| 질문 | 사용자 답 | 최종 결정 |
|---|---|---|
| 위탁을 직송처럼 빼나 | "위탁이어도 IT가 준비하는 경우가 있어 — 업체가 우리한테 물건을 주기도 해" | 위탁이라는 이유만으로 안 뺌 |
| 누가 가는지 어떻게 아나 | "우리가 안 가는 건 검정 별표로 하라고 했었다" · "출고팀에서 선택하게 하거나 … 어떤 방법이 좋은지 모르겠음" | **혼합안**: 기본값 = 제목 맨 앞 ★(U+2605) → 상대방이 감 / ★ 없는 위탁 → 우리가 감. 위탁·★ 건에 **[우리가 가요] [상대방이 가요]** 단추 — 누르면 저장, **저장값이 기본값보다 우선**(DM3~DM6). 네이버 제목을 사람이 고치는 방식은 안 씀 |
| ★ 건 숨기나 | 추천대로 | 숨기지 않음 — **맨 아래 회색 + 숫자에서 뺌** |
| 택배·퀵 표시 | 둘 다 표시 | DM9·DM10 |
| 영업에 칸 부탁 | 부탁 안 함 | 영업 부탁 글 없음 |
| IT 택배 단추 / 종이·카톡에 넣기 | (답 없음 → 추천대로 **확정**) | 택배 단추 없음 · 출력 종이·카톡 글 그대로 |
| 출고 준비 상호 읽기 버그 | **같이 고침** | §5 — 카톡·IT재고 비고로 가는 길이라 **integration-rules 전후** |
| 12/10 위탁 건 노트북 | 안 나감(창고에 있음) | 재고 되돌리기는 팀장이 따로 |

**사용자에게 더 물을 것: 없음.** 단추 글자(예: `우리가 가요`/`상대방이 가요`)는 디자인실이 정하고 팀장이 확인.

---

## 1. 한 줄 목표 · 쓰는 사람

**"이 건을 어떻게 내보내는지(우리 운영팀 / 택배·퀵 / 상대방이 감 / 직송)"를 준비를 결정하는 모든 화면에서 한눈에 보이게 하고, 상대방이 가는 건은 '준비할 것' 숫자에서 뺀다. 출고팀이 한 번 눌러 바꿀 수 있다.**
쓰는 사람: IT팀원 PC(1920·1280 — 확인서 목록·출고 준비 표), 창고·현장 핸드폰(390 — 출고 준비 카드, 확인서 m-cards).

---

## 2. 찾은 사실 (요약)

### 2-1. 두 건

| 건 | 네이버 일정 제목(가림) | 무엇이 어디에 |
|---|---|---|
| 택배 건 (OO상사, 12/10 목 21:00 = 수도권E) | `<IT담당>완료 목요일까지 수령할 수 있게끔 택배 발송-IT/납품(현장)/퍼스트/운영팀/증설/OO상사-OO현장/I5고설데(리퍼) 1대, 27모니터(리퍼) 1대, 소모품/확인서서명필수` | 택배 = **제목 앞머리글**(영업 확인서 `head`) + 메모 특이사항. ★ 없음 · 네이버 '중요' 켜짐 |
| 위탁 건 (OO협회, 12/10 09:00) | `<IT담당>완료 ★IT/위탁납품(현장)/OO텍/증설/OO협회-본사 단기/I5 고급사무용 노트북(리퍼) 2대/확인서서명필수` | **맨 앞 ★** + 구분 칸 `위탁납품` + 위탁사 `OO텍`. 네이버 '중요' 꺼짐 |

### 2-2. 택배·퀵·앞머리글 (IT 115건)
- 앞머리글 있는 일정 **96/115** — 영업이 특별 지시를 적는 곳("택배발송", "금일 퀵 발송", "OO 직송", "IT팀 방문 필요" …).
- 택배 9건 중 8건이 제목 앞머리글, 퀵 2건 모두 앞머리글. '택배' 칸은 영업 확인서·export·우리 코드 어디에도 없음.
- 메모의 '위탁'은 보통 일정에도 `장비소유주(위탁/퍼스트)` 머리 글자로 있음(7건) → 메모는 안 봄.

### 2-3. ★(U+2605) — 팀 규칙과 데이터가 딱 맞음 (IT 115건, 준비 태그 뗀 뒤 맨 앞)

| 갈래 | 전체 | 맨 앞 ★ | 네이버 '중요'(PRIORITY:1) |
|---|---|---|---|
| 위탁납품 | 4 | 4 | 0 |
| 위탁철수 | 2 | 1 | 0 |
| 앞머리글에만 '위탁'(구분은 퍼스트/운영팀) | 1 | 1 | 0 |
| 직송 | 11 | 11 | 0 |
| 택배 / 퀵 | 7 / 2 | 0 / 0 | 5 / 2 |
| 보통 퍼스트/운영팀 | 61 | **0** | 59 |
| 철수 꼴(퍼스트) | 28 | 0 | 0 |

- 맨 앞 ★ 17건 = **전부 위탁 또는 직송**. ★ 와 '중요'는 캘린더 전체에서도 한 번도 안 겹침. ⭐(U+2B50)·☆·제목 중간 ★ 는 다른 것(IT 일정에 중간 ★ 0건).
- 영업 앱(`confTitle.join`)은 **위탁사 칸만 채우면 ★를 저절로** 붙임(위탁·직송 둘 다). 영업의 교체·철수 제목은 위탁이어도 '위탁' 글자 없이 위탁사 이름만 → **★ 가 '위탁' 글자보다 넓게 잡음**.
- 영업 데이터에 "위탁 — 우리에게 줌 / 현장 직접" 칸 **없음**(영업 `TitleBox.tsx` 단추 `위탁`·`직송` 두 개뿐, 안 누르면 '위탁').

### 2-4. 출고 준비 리스트에 위탁이 들어온 원인
- 동기화 `isNaverImportant`(`lib/naverCaldav.ts:146`) = PRIORITY 1~4 **또는 제목에 ★☆✩✪✰ 가 있음**(원본 백오피스 규칙) → `naver_important`. 네이버 '중요'는 실측상 `PRIORITY:1` 로만 옴.
- 리스트 = `naver_important OR 앱 ⭐` 중 `isItPrepTarget`. **66건 중 60건은 '중요'로, 6건은 제목 ★ 하나로 들어옴 — 그 6건이 전부 ★ 위탁.** "우리가 안 가는 건" 표시가 오히려 리스트에 넣고 빨간 `잔여`에 세게 함.
- `isNaverImportant`·동기화는 **안 고침**(통합 캘린더가 같이 씀) — 출고 준비 쪽이 제목 ★ 를 따로 읽어 처리.

### 2-5. 화면별로 왜 안 보였나
- `/confirm-form` 목록·상세: 앞머리글 **안 보임**, 특이사항은 메모 칸 2줄 잘림, `consignName` 은 `directShip` 일 때만 그림.
- `/shipment-prep`: 전체 제목이 11.5px 회색으로만. 구분 배지 `납품`. **위탁·철수 제목은 상호 자리에 품목이 나옴**(§5). `🚨 잔여`·홈 `준비 잔여`에 셈.
- 📋 확인서 줄은 `확인서는 직송` pill 만. 완료 보고 창은 제목 한 줄뿐. 재고 '출고 예정'은 ★ 위탁 기기도 우리 창고에서 나갈 것으로 셈.

---

## 3. 결정 표 (DM1~DM20)

| # | 결정 | 근거 |
|---|---|---|
| **DM1** | **판정 한 곳** = `lib/salesConfirms/deliveryMode.ts`(순수, import 없음 — 화면·서버 공용). 기존 `isDirectShip`·`consignOf`·`deliveryModeFromPayload` 는 **결과 글자까지 그대로** | 모든 화면 숫자가 같은 함수를 써야 서로 맞음 |
| **DM2** | **제목 ★** = 준비 태그(`^(?:\S+?(?:완료|준비중|오버홀)\s+)+`)·앞 공백을 뗀 뒤 첫 글자가 `★`(U+2605). ⭐·☆·중간 ★ 는 아님 | §2-3 |
| **DM3** | **누가 가는지(who)** = `'ours'`(우리가 감) / `'consignor'`(상대방이 감 — 위탁사·매입처). **저장값이 있으면 저장값**, 없으면 **기본값**: 제목 ★ → consignor, ★ 없음 → ours | 사용자 답 + 팀장 혼합안 |
| **DM4** | **단추를 보일 건(askable)** = (제목 ★ 또는 위탁) 이고 직송 아님. 위탁 = 확인서 위탁사 칸(직송 아님) / 일정 구분 칸 `위탁…` / ★ 건의 위탁사 자리. 그 밖의 건은 단추 없음·저장값 무시(늘 ours) | 보통 건 화면을 안 어지럽힘 |
| **DM5** | **저장** = `it_prep_events` 새 칸 `consign_prep`(`''`·`'ours'`·`'consignor'`)·`consign_prep_by`·`consign_prep_at`(SQL 블록 W, §7). 원본은 **출고 준비 일정**(4-merge "준비중·완료는 출고 준비 단추가 원본"과 같음). `''` = 기본값(★)대로 — [기본값으로] 로 되돌릴 수 있음. **네이버 쓰기 0**(제목 태그도 안 바꿈 — `syncPrepTitleTag` 안 부름) | 두 곳에 따로 저장하면 어긋남. `prep_checks` 는 사람 이름 키로 태그·완료를 돌려 섞으면 안 됨 |
| **DM6** | **줄 만들기** = 준비 단추(`setPrepStage`)와 같은 방식 — `upsert({event_id, consign_prep, consign_prep_by, consign_prep_at, updated_at}, {onConflict:'event_id'})`. 이 네 칸만 보내므로 없으면 새 줄(`prep_checks` 기본 `{}`), 있으면 `prep_checks` 를 안 건드림. 반대로 `setPrepStage` upsert 도 새 칸을 안 건드림. 동시에 둘이 누르면 나중 값(누가·언제가 보임) | 기존 쓰기와 안 부딪힘 |
| **DM7** | **SQL 실행 전** = 읽기에서 42703/PGRST204 **+ 칸 이름 `consign_prep`** 일 때만 "칸 없음" → 옛 칸으로 다시 읽고 저장값 '' 로 봄(기본값 ★ 대로 동작), 단추는 잠그고 "SQL 블록 W 실행 전" 한 줄. 그 밖 오류는 오류로 | 권한 오류를 '없음'으로 보지 않게 좁게 |
| **DM8** | **단추 자리** = 출고 준비 리스트(PC 표·핸드폰 카드·캘린더 내용 창) + 확인서 상세(이어진 일정에 씀 — 저장 연결이든 화면 계산 자동 연결이든). 연결 없으면 "출고 준비 일정과 이어지면 고를 수 있어요". 누를 때 **누가** = 출고 준비 담당자 명단(확인서 상세는 처리자 명단)에서 칩 하나 고름 | 출고팀이 쓰는 두 화면 |
| **DM9** | **누르면 4-1 자동 짝도 굳힘**: 그 일정에 화면 계산 자동(computed)으로 이어진 확인서가 있으면 기존 `saveComputedAutoLink` 로 'auto' 저장(4-1 F4 "사람이 무언가 할 때" 그대로, 실패는 로그 code 만·단추는 성공) | 확인서 쪽 서버 숫자는 저장 연결만 보므로(DM12) 같은 값을 보게 |
| **DM10** | **숫자에서 빼는 건 `who = consignor` 하나** — 출고 준비 `🚨 잔여`·`✅ 완료`(옆에 `상대방이 감 n`), 홈 `준비 잔여`, 확인서 '준비하는 날' 숫자 카드, 홈 확인서 `준비 안 끝남`, 재고 '출고 예정'(새 `ex: 'notOurs'` = "상대방이 가는 건(우리 창고에서 안 나감)", 영업웹 창구 `excluded` 에 줄 하나 — 칸 추가라 `it-stock/1` 그대로). 목록에서는 **맨 아래 회색 묶음**(지우지 않음). 준비 단추·완료 보고는 그대로 됨 | 사용자 답 Q2 |
| **DM11** | 직송은 지금 그대로(확인서 `직송` 항목, 출고 준비는 '직송' 낱말로 이미 빠짐) — who 판정보다 먼저 | 4-0 F28~F30 |
| **DM12** | **확인서 쪽 who** = ③ 저장 연결 일정(`prep_event_id`)이 있으면 그 일정의 제목 ★ + 저장값, 없으면 **영업 제목** ★(손 제목 `doc.title`/`title` 맨 앞 ★ → 없으면 위탁사 칸 있음(유지보수 제외 — `titleSvc` 는 유지보수에서 위탁사를 안 씀) 또는 앞머리글이 ★로 시작)로 기본값. 목록·홈·재고 예측 세 곳이 **같은 서버 함수** | 서버 세 곳 같은 값 |
| **DM13** | 위탁 표시 `🤝 위탁 · OO텍`(정보) — 위탁사 이름 = 확인서 `consign` / 일정은 구분 칸·★ 다음 칸(§5 와 같은 자리) | 위탁이어도 우리가 갈 수 있음 |
| **DM14** | **택배·퀵**: `택배`(붙여 쓴 꼴 포함) → `📦 택배`, `퀵` → `🛵 퀵`. 낱말 뒤 4글자 안에 `불가`·`X`·`안 `·`아님`·`금지`·`말고`면 아님. 확인서: 앞머리글 → 손 제목 → 특이사항 → 주소 → 품목 요청사항(place) 순, 처음 찾은 곳 = `parcelFrom` / 일정: 제목 전체(태그 뗌). 메모 안 봄. **표시만**(숫자 그대로) | §2-2 |
| **DM15** | **앞머리글** `📌 <앞머리글>` 한 줄(80자, 넘으면 …, 마우스 올리면 전체): 확인서 목록 상호 아래 · 상세 맨 위 · 출고 준비 카드 상호 아래 · 캘린더 내용 창 · 완료 보고 창 머리. 확인서 = head, 일정 = 제목에서(태그·★⭐ 뗌, `IT/` 또는 구분 칸 앞, 끝 `-` 뗌) | 96/115 |
| **DM16** | 4-1 📋 확인서 줄: `확인서는 위탁 · OO텍` · `확인서에 택배` pill, 일정 제목 ★ 와 영업 제목 ★ 가 다르면 `영업 제목엔 ★ 있음/없음` pill(일정 쪽이 기준) | 어긋남을 숨기지 않음 |
| **DM17** | 완료 보고 창 맨 위 띠: who=consignor 면 주황 "상대방이 가는 건으로 되어 있어요 — 우리 기기가 나가는 게 아니면 보내지 마세요(보내면 IT재고가 '임대중'으로 바뀌어요)", 택배면 파란 "📦 택배로 보내는 건". **보내기·저장 길은 한 글자도 안 바꿈** | 마지막 단계 안내 |
| **DM18** | **출고 준비 상호 읽기 고침**(§5) — 퍼스트/운영팀 제목은 결과 글자까지 같음 | 사용자 답 Q3 |
| **DM19** | `isNaverImportant`·동기화·4-1 짝짓기·"출고 일정 없음" 알림은 안 바꿈(`titleKey` 는 `IT/` 앞을 버려 ★ 와 무관) | 범위 최소 |
| **DM20** | 검사실: SQL 블록 W → **sql-review**, §5 상호 읽기 → **integration-rules 전후**(§6), 새 액션은 네이버·시트·카톡 0 | — |

---

## 4. 판정 함수 명세 (developer A — `lib/salesConfirms/deliveryMode.ts`)

```ts
export type ConsignPrep = '' | 'ours' | 'consignor';
export interface DeliveryHints {
  /** 제목 맨 앞 ★(DM2) — 기본값의 근거 */
  leadStar: boolean;
  leadStarFrom: 'event' | 'salesTitle' | 'consign' | 'head' | null;
  /** 위탁(위탁사 칸·구분 칸 위탁·★ 건의 위탁사 자리) */
  consign: boolean;
  consignName: string;
  /** 직송(기존 isDirectShip 그대로) */
  direct: boolean;
  parcel: '택배' | '퀵' | null;
  parcelFrom: 'head' | 'title' | 'special' | 'address' | 'place' | null;
  /** 앞머리글(80자 자름, 없으면 '') */
  head: string;
}
export interface WhoGoes {
  who: 'ours' | 'consignor';
  from: 'saved' | 'star' | 'default';
  /** 단추를 보일 건(DM4) */
  askable: boolean;
  /** 숫자에서 뺄 건 = askable && who === 'consignor' */
  notOurs: boolean;
}
export function eventDeliveryHints(title: string): DeliveryHints;                 // 일정 제목만
export function confirmDeliveryHints(input: ConfirmDeliveryInput): DeliveryHints;  // consign·shipType·head·title·special·address·places·kind
export function withLinkedEventTitle(h: DeliveryHints, eventTitle: string | null): DeliveryHints; // DM12 — leadStar 만 일정 제목으로
export function whoGoes(h: DeliveryHints, saved: ConsignPrep): WhoGoes;            // DM3·DM4 — 저장값 우선
export function titleLeadStar(title: string): boolean;
export function headOfEventTitle(title: string): string;
```
- 별 글자는 `'★'` 하나만. 구분 칸 꼴은 `lib/shipmentPrep.ts` `KIND_SEG`·`prepLinkRules.ts` `KIND_SEG` 와 같은 모양 — import 없이 사본 + 주석 "같이 고칠 것".
- 로그 없음(업체 메모라).

---

## 5. 출고 준비 상호 읽기 고침 (`lib/shipmentPrep.ts parseEventTitle` — developer A, integration-rules 전후)

### 5-1. 지금 규칙과 문제
구분 칸(`(납품|교체|철수|회수)(…)$`) 위치 k 에서 **k+4 = 상호, k+5 = 품목**으로 고정. 영업 제목(`confTitle`)은 구분 칸 뒤 "누가" 칸 수가 다름:
`퍼스트/운영팀`(납품·교체·판매 — 2칸) · `퍼스트`(철수·이전·IT 유지보수 — 1칸) · `위탁사`(위탁이면 1칸, 교체·철수는 '위탁' 글자 없이 ★ + 위탁사). 1칸 꼴은 상호 자리에 품목이 읽힘.

### 5-2. 고친 규칙 (구분 칸 찾기·`guessCompany`·`ITEM_NOISE` 는 그대로)
1. `parts[k+1] === '퍼스트' && parts[k+2] === '운영팀'` → 상호 = k+4, 품목 = k+5 (**지금과 같음**)
2. `parts[k+1] === '퍼스트'` → 상호 = k+3, 품목 = k+4
3. 구분 칸이 `위탁…` 이거나 제목 맨 앞 ★(DM2) → 상호 = k+3, 품목 = k+4 (k+1 = 위탁사 — DM13 이 같은 자리)
4. 그 밖 → 지금과 같음(k+4·k+5). 상호 칸이 비면 지금처럼 `{company:'', items:[]}` → `guessCompany` 대신 찾기

### 5-3. 결과가 달라지는 경우 (가린 예 — Node 로 지금 함수와 새 규칙 비교함)

| 제목 꼴 | 지금 상호 / 품목 | 고친 뒤 상호 / 품목 |
|---|---|---|
| 퍼스트/운영팀 납품 `…IT/납품(일반)/퍼스트/운영팀/증설/OO상사-본사/I5 노트북(리퍼) 2대, 소모품/전자` | OO상사-본사 / I5 노트북(리퍼) 2대 | **같음** |
| 퍼스트/운영팀 + 태그·택배 앞머리글 | OO상사-OO현장 / 품목 2개 | **같음** |
| 퍼스트/운영팀 유입경로 빈칸 `IT/납품(일반)/퍼스트/운영팀/OO상사/노트북 1대/수기` | 노트북 1대 / 수기 | **같음**(알려진 틀림 — 팀장 기준 "퍼스트/운영팀은 글자까지 같게"로 안 고침) |
| 교체 퍼스트/운영팀 · 판매 퍼스트/운영팀 · ★OO텍 위탁-IT/납품/퍼스트/운영팀 | 맞음 | **같음** |
| 위탁납품 `★IT/위탁납품(현장)/OO텍/증설/OO협회-본사 단기/I5 … 노트북(리퍼) 2대/확인서서명필수` | **I5 … 노트북(리퍼) 2대** / (없음) | OO협회-본사 단기 / I5 … 노트북(리퍼) 2대 |
| 위탁철수 `★위탁철수(일반)/OO텍/현장종료/OO협회-본사 단기/노트북 2대/…` | **노트북 2대** / (없음) | OO협회-본사 단기 / 노트북 2대 |
| 철수 `…-철수(일반)/퍼스트/현장종료/(주) OO상사-OO현장/24모니터 1대/…` | **24모니터 1대** / (없음) | (주) OO상사-OO현장 / 24모니터 1대 |
| 교체 위탁사 `★IT/교체(일반)/OO사/고장/OO상사/노트북->X 노트북(리퍼)/전자` | **노트북->X …** / (없음) | OO상사 / 노트북->X … |
| IT 유지보수 `IT/납품(일반)/퍼스트/증설/OO상사/… 유지보수 4대/수기` | **… 유지보수 4대** / 수기 | OO상사 / … 유지보수 4대 |
| 구분 칸 없는 손 제목 · 이전 · 위탁사 교체인데 ★ 없음 | — | **같음** |

**실데이터(IT 115건)**: 퍼스트/운영팀 꼴 61건(납품 49·교체 9·판매 3) **전부 같음**, 구분 칸 없음 8·★ 없는 위탁사 교체 1 같음. 달라짐 45건 = 철수 26 · 위탁납품 4 · 위탁철수 2 · 위탁사·직송 판매 10 · 위탁사·직송 납품 3 — **45건 모두 지금 상호가 품목 꼴이고 새 상호는 아님**, 품목 칸도 0개 → 1~6개로 채워짐. (출고 준비 리스트에 실제 뜨는 건 이 중 '중요'·★ 있는 것 — ★ 위탁 6건 등. 철수 28건은 '중요'가 없어 대부분 안 뜸. 직송은 낱말로 빠짐.)

### 5-4. 이 값이 가는 길과 영향

| 단계 | 어디 | 영향 |
|---|---|---|
| ① 카드 상호·품목 | `listPrepEvents`·`getPrepEventRow` → `PrepEventRow.company`·`items` → 출고 준비 카드·캘린더 내용 창·홈 출고 준비 목록(`HomeSections`) | 위 표대로 바르게 보임. 품목이 제목에서 나오면 메모 `물품 :` 줄 대신 제목 품목(지금 퍼스트/운영팀과 같은 방식) |
| ② 완료 보고 창 기본값 | `PrepReportModal` `useState(event.company)`, `setCompany(r.company \|\| event.company)` · 기기 줄 수 `countUnits(event.items)` · 자산번호 찾기 힌트 `${title} ${items}` | **저장된 보고가 없거나 업체가 빈 보고만** 새 기본값. 이미 저장된 `it_prep_reports.company` 는 그대로. 기기 줄 수가 1 → 품목 "n대" 합(최대 50)으로(확인서 연결 모드는 확인서 기기라 무관) |
| ③ 카톡 글 | `sendPrepReport` → `buildPrepMessage({company: report.company})` → `업체명 : …` | 새로 저장하는 보고만 바른 업체명. 보내는 길·글 모양 변화 0. [🔁 다시 보내기]는 저장된 값 |
| ④ IT재고 비고 꼬리 | `applyStockUnit` → `${yy.mm.dd} ${ctx.company \|\| '출고'}`(ctx.company = report.company), 같은 꼬리면 안 씀(`history.includes(tag)`) | 납품·교체만(철수 제외). 저장된 보고 값을 쓰므로 재발송·🔁 재고 다시 반영의 "이미 반영" 판정이 안 흔들림 |
| ⑤ 자산 이력 메모 | `prepStockMemo({company})` = `출고 준비 완료 보고 — 업체 (YYYY-MM-DD 종류)` | 글자 모양은 그대로(업체 자리 값만 바름) |
| ⑥ 나간 기기 집계 | `parsePrepStockMemo` → `([\s\S]*) \(날짜 종류\)$` — 업체는 아무 글이나 받음(괄호 든 품목 글도 지금 읽힘) | **옛 줄·새 줄 다 그대로 읽힘.** 업체는 표시에만 쓰고 묶기·세기(같은 날 1대·3일 합치기·되돌림)는 자산번호·시각으로 → 숫자 변화 없음. 옛 줄은 옛 글자(품목)가 그대로 보임(되써 넣지 않음) |
| ⑦ 예전 확인서 시트 연결 | `lib/confirmLink.ts isSameJob` — 두 제목을 같은 함수로 읽어 비교 | 양쪽이 같이 바뀌어 짝 판정 변화 거의 없음(위탁·철수 제목은 이제 상호까지 비교됨) |

### 5-5. 안 바꾸는 것
`buildPrepMessage`·`applyStockUnit`·`prepStockMemo`·`parsePrepStockMemo`·`eventKindOf`·`isItPrepTarget`·`guessCompany`(본문)·`countUnits`·`syncPrepTitleTag`·`rewriteSummaryTags` 글자 그대로. 저장된 보고 값을 되써 넣지 않음.

---

## 6. integration-rules '전' 검사로 넘길 요약

- **무엇**: ⓐ `lib/shipmentPrep.ts parseEventTitle` 상호·품목 칸 위치를 §5-2 규칙으로(퍼스트 1칸·위탁사 1칸 꼴만 k+3, 퍼스트/운영팀과 모르는 꼴은 지금 그대로). ⓑ 새 서버 액션 `setConsignPrep` — `it_prep_events` 새 칸 세 개만 upsert(DB 만).
- **왜**: 위탁·철수·위탁사 교체·IT 유지보수 제목에서 품목을 상호로 읽어 → 출고 준비 카드, 완료 보고 업체 기본값 → 카톡 `업체명 :` → IT재고 비고 꼬리 → 자산 이력 메모에 품목 글이 들어감. 실데이터 45건.
- **안 바꾸는 것**: 퍼스트/운영팀 제목 결과(실데이터 61건 글자까지 같음 — 유입경로 빈칸 꼴의 알려진 틀림도 그대로), 카톡 글 모양·보내는 길(선점·되돌림·🔁), IT재고 쓰기(`updateAssetInSheet` 두 칸·꼬리 모양·이미 반영 판정 — 저장된 `report.company` 사용), `prepStockMemo`/`parsePrepStockMemo` 글자, 저장된 보고 값, 네이버 쓰기(제목 태그 포함 0 — `setConsignPrep` 은 `syncPrepTitleTag` 를 **부르지 않음**).
- **같이 볼 것**: ① 새 기본값이 저장된 업체명을 덮지 않는지(`r.company || event.company`) ② `consign_prep` 만 있는 `it_prep_events` 줄이 생기면 통합 캘린더 제목 수정·복제본 정리가 그 일정을 "출고 준비 기록 있음"으로 보고 `syncPrepTitleTag` 를 부름 → `prep_checks` 가 `{}` 라 태그가 없고 제목에 우리 태그가 없으면 `rewriteSummaryTags` 가 null → **PUT 없음(읽기 1번)**. 이 동작이 맞는지 확인 ③ 기기 줄 미리 채우기 수 변화(②)가 보낼 때 빈 줄로 남지 않는지(빈 줄은 지금도 거름 `filter(u => u.serial || u.assetId)`).
- **'후' 검사**: 위 표 예 전부 + 실데이터 비교 스크립트(저장소 밖, 이름 출력 없이 SAME/DIFF 수만) 다시 돌려 퍼스트/운영팀 61건 SAME, diff 에 카톡·재고·태그 파일 변화 0.

---

## 7. 데이터 설계

### 7-1. SQL 블록 W (db-schema → sql-review → 사용자 실행) — `supabase/shipment_prep_schema.sql` 맨 끝
```sql
-- 블록 W (2026-12-10) 위탁·★ 일정 — 누가 가는지(우리 / 상대방). 출고 준비·확인서 상세의 단추만 씀.
alter table public.it_prep_events
  add column if not exists consign_prep    text not null default '',
  add column if not exists consign_prep_by text not null default '',
  add column if not exists consign_prep_at timestamptz;
-- check (consign_prep in ('', 'ours', 'consignor')) — 이름 붙인 제약, 다시 실행해도 되게(do 블록 + pg_constraint 확인)
```
- 보안 모델 그대로(RLS 켜짐·정책 없음, service_role 만). 인덱스 없음(event_id PK 로만 읽음). 일정이 지워지면 cascade(지금과 같음).
- 실행 전에도 앱은 안 죽음(DM7).

### 7-2. 읽기
- **일정**: `listPrepEvents`·`getPrepEventRow` 가 이미 읽는 `it_prep_events` select 에 `consign_prep,consign_prep_by,consign_prep_at` 를 더함(칸 없음이면 옛 select 로 1번 더). 줄마다 `delivery: eventDeliveryHints(title)` + `consignPrep`. 추가 왕복 0.
- **확인서**: `readDeliveryModes`(listQuery.ts) select 에 `payload->>title`·`payload->doc->>title` 두 칸만(jsonb 통째 금지). 새 서버 함수 `readDeliveryHints(supabase, confirms, workRows)` = 그 칸 + ③ `prep_event_id` 가 있는 확인서의 일정 `id,title`(it_calendar_events) + `it_prep_events` `event_id,consign_prep`(칸 없음 판정 DM7) → 확인서마다 `{hints, who}`. 목록(`rowsFor`)·홈·재고 예측(`stockForecast/load.ts`)이 이것 하나만 부름. 상세 = `work.ts detailDeliveryMode` 가 같은 함수(+ 화면 계산 자동 연결 일정 id 는 단추 쓰기용으로만).
- 전송량: 목록 60초 읽기에 줄당 ~100바이트 + 연결 일정 제목·저장값(저장 연결 수만큼, 칸 3개).
- 브라우저로 가는 새 값 = 앞머리글(80자)·배지 결과·누가 가는지(이름·시각). 주소·특이사항 원문은 안 보냄(찾은 곳 이름만).

### 7-3. 쓰기 — `setConsignPrep(eventId, who: ConsignPrep, actor, expectedAt?)` (`app/shipment-prep/actions.ts`)
- 검사: eventId uuid · who 세 값 중 하나 · actor 는 다른 출고 준비 액션과 같은 이름 검사(빈 값 거절·길이 자름) · 일정이 있고 askable(DM4 — 서버가 제목·확인서로 다시 판정, 아니면 거절).
- DM6 upsert → DM9 자동 짝 굳히기(최선노력) → `{ ok, consignPrep, by, at }`. revalidatePath 안 부름(화면이 그 줄만 바꿈). 네이버·시트·카톡 0.
- 로그인 붙일 때 같이 막을 곳에 추가.

---

## 8. 화면 흐름

**출고 준비 리스트 (PC 표 · 핸드폰 카드)**
1. 준비하는 날 → `🚨 잔여` = 상대방이 가는 건을 뺀 수, 옆에 `상대방이 감 n`.
2. 줄/카드: `[납품] [📦 택배]` 상호 › / `📌 앞머리글` / 회색 제목(그대로) / 📋 확인서 줄.
3. 위탁·★ 건: `🤝 위탁 · OO텍` + `★ 상대방이 가요(기본)` 또는 `우리가 가요` + 단추 **[우리가 가요] [상대방이 가요]**(지금 값이 눌린 모양, 고른 사람·시각 작게, [기본값으로]).
4. 상대방이 가는 건 → 맨 아래 회색 묶음. 단추로 `우리가 가요` → 바로 보통 자리·숫자에 들어감(목록 다시 읽기 없이 그 줄만).
5. 완료 보고 창 맨 위 띠(DM17).

**확인서 목록 '준비하는 날'** — 줄마다 `📌 앞머리글` + `📦 택배`/`🛵 퀵`/`🤝 위탁 · OO텍`/`상대방이 감`. 상대방이 가는 건은 맨 아래 회색 `상대방이 가는 건 n건`, 숫자 카드에 안 셈. 단추는 없음(상세에서).
**확인서 상세** — 맨 위 띠 + 이어진 일정이 있으면 같은 단추(그 일정에 씀).
**핸드폰(390)** — 확인서 목록은 상호 칸이 m-cards `title` 이라 배지·📌 줄이 카드 제목 아래. 출고 준비는 900px 미만 자체 카드 첫 줄(구분 배지 옆)·상호 아래, 단추 두 개 한 줄(손가락 크기, 글자 16px), 배지 줄바꿈 허용.

---

## 9. 작업 분해 (파일 단위 — 같은 파일을 둘이 안 만짐)

**순서**: 팀장 사전(타입) → **db-schema** → **sql-review** → 사용자 SQL 실행(언제든 — 전에도 앱은 동작) ∥ **integration-rules 전**(§6) → **developer A ∥ ui-designer** → **developer B** → **integration-rules 후** → **qa-checker** → (커밋 전후) **deploy-check**.

| 누가 | 할 일 | 파일(이 사람만 만짐) |
|---|---|---|
| 팀장(사전) | 타입: `DeliveryHints`·`WhoGoes`·`ConsignPrep` 를 import 해서 `SalesConfirmListRow.delivery?`·`who?` · 상세 데이터 `delivery?`·`who?`·`whoEventId?`(단추가 쓸 일정) · `PrepConfirmBadgeItem` 에 `consignName`·`parcel`·`leadStar` · `ForecastConfirm.notOurs` | `lib/salesConfirms/types.ts`, `lib/stockForecast/types.ts` |
| **db-schema** | 블록 W 확정(§7-1, 이름 붙인 check, 다시 실행 안전, 머리 주석에 "실행 전에도 앱 동작") | `supabase/shipment_prep_schema.sql` |
| **developer A** (판정·서버·상호 읽기) | §4 함수 · §5 `parseEventTitle` · `readDeliveryModes` 칸 2개 + `readDeliveryHints` · `rowsFor` 가 `delivery`·`who` · 상세 `detailDeliveryMode` · 4-1 배지 항목 칸(+ ★ 다름 pill 값) · `PrepEventRow` 타입·`listPrepEvents`·`getPrepEventRow`(`delivery`·`consignPrep*`, DM7) · 새 액션 `setConsignPrep`(§7-3) · 홈 출고 준비 `준비 잔여`·확인서 `준비 안 끝남`에서 notOurs 뺌 · 재고 예측 `ex: 'notOurs'` · 시험 표(§11, 저장소 밖 Node) + §5-3 실데이터 비교 스크립트(이름 출력 없이) | `lib/salesConfirms/deliveryMode.ts`, `lib/shipmentPrep.ts`, `lib/salesConfirms/listQuery.ts`, `lib/salesConfirms/work.ts`, `lib/salesConfirms/prepLink.ts`, `lib/salesConfirms/prepLinkRules.ts`(배지 항목 칸만), `app/shipment-prep/actions.ts`, `lib/homeDashboard.ts`, `lib/stockForecast/forecast.ts`, `lib/stockForecast/load.ts` |
| **ui-designer** | 공용 표시 `DeliveryBadges`(📦 택배·🛵 퀵·🤝 위탁·`상대방이 감`·직송 + 📌 앞머리글 줄, 'use client' 아님) · 단추 `ConsignPrepButtons`('use client' — 두 단추 + [기본값으로] + 담당자 칩 고르기 → `setConsignPrep` → 결과를 부모 콜백으로, SQL 전이면 잠김 문구) · 회색 묶음 모양(`.dlv-away` — 두 목록이 같은 클래스) · CSS `.dlv-*`(PC 규칙은 핸드폰 블록 앞, 핸드폰은 블록 끝). 색은 기존 뜻과 안 겹치게: 빨강(지움·오늘)·amber(요청과 다름·수정됨)·보라(보류)·남색(출력함)·초록(연결·완료) 피함, `★ 상대방이 감` = 검정·진회색 채움, 택배 = 다른 계열 채움, 위탁 = 테두리형. 확인서 목록 상호 칸(기존 "직송 · 매입처" 줄을 `DeliveryBadges` 로), 상세 띠 + `ConsignPrepButtons`(이어진 일정), 📋 확인서 줄 pill, 완료 보고 창 맨 위 띠(띠만). 1920·1280·390 실제 확인 | `components/DeliveryBadges.tsx`(새), `components/ConsignPrepButtons.tsx`(새), `app/globals.css`, `components/salesConfirms/SalesConfirmTable.tsx`, `components/salesConfirms/SalesConfirmDetail.tsx`, `components/shipmentPrep/PrepConfirmBadge.tsx`, `components/shipmentPrep/PrepReportModal.tsx`(띠만) |
| **developer B** (목록 셈·자리) | 확인서 목록: 준비하는 날 보기에서 `who.notOurs` 줄 맨 아래 회색 묶음 + `prepScope`·`prepLeft`·`prepDone` 에서 뺌(그날 n 안내 — `directOnTarget` 옆). 출고 준비: notOurs 맨 아래 회색, `잔여`·`완료`에서 빼고 `상대방이 감 n`, `DeliveryBadges`·`ConsignPrepButtons` 를 PC 표·핸드폰 카드·캘린더 내용 창에 넣기, 단추 결과로 그 줄의 `consignPrep` 만 바꿈. 설명서(+ `updated`): 출고 준비·확인서 꼭지에 ★·단추·택배·앞머리글, FAQ 한 줄, 재고 상자 '안 세는 것'에 "상대방이 가는 건" | `components/salesConfirms/SalesConfirmListPage.tsx`, `components/shipmentPrep/ShipmentPrepPage.tsx`, `lib/manual/docs/shipping.ts`, `lib/manual/docs/basic.ts`, `lib/manual/docs/inventory.ts` |
| 팀장(끝) | `lib/releases.ts` 맨 위 쉬운 말, CLAUDE.md 출고 준비 절·4-0 줄에 규칙(★ 기본값 + `it_prep_events.consign_prep` 저장값 우선, `isNaverImportant` 가 제목 ★ 도 별표로 봐서 리스트엔 들어옴, 상호 읽기 규칙, F28 대체) + 로그인 막을 곳에 `setConsignPrep`, 커밋 `투입:` | `lib/releases.ts`, `CLAUDE.md` |
| **qa-checker** | ① `npx tsc --noEmit`·`npm run build` ② §11 표 + `isDirectShip` = 사본 `statusDeliverer` 표(4-0 F28) ③ 화면 1920·1280·390: 확인서 목록(준비하는 날·전체·직송), 상세 띠·단추, 출고 준비 표·핸드폰 카드·캘린더 내용 창·완료 보고 창 — 배지·단추 줄바꿈에 안 잘림 ④ 숫자: 출고 준비 잔여 = 홈 준비 잔여, 확인서 카드 = 홈 확인서, 재고 상자 '숫자에 안 넣은 것'에 줄, 단추를 누르면 세 곳이 같이 바뀜 ⑤ SQL 전(칸 없음) 화면이 안 죽고 단추만 잠김·★ 기본값대로 ⑥ 범위: 카톡·재고 반영·네이버 태그·동기화·시트 쓰기 diff 0(§5 함수 제외), `setPrepStage` upsert 가 새 칸을 안 지움, select 에 jsonb 통째 없음 ⑦ 설명서·주석에 실제 업체명 없음 | — |

예상 크기: **중간** — 순수 함수 1개 + 상호 읽기 + 서버 9파일 + 새 액션 1 + SQL 블록 1 + 화면 9파일 + CSS + 설명서. 외부 쓰기 0. 병렬로 하루 안쪽(검사실 포함).

---

## 10. 위험·열린 점

1. **기본값이 틀린 건**(★ 인데 우리가 감 / ★ 없는데 상대방이 감): 목록에서 안 사라지고(회색 맨 아래) 단추로 한 번에 바로잡음. 영업 앱이 위탁사 칸만 채우면 ★를 저절로 붙이는 게 근본 원인(영업에 안 부탁하기로 함).
2. **확인서 쪽은 저장 연결만 봄**(DM12): 자동 짝이 굳기 전엔 영업 제목 기준. 단추를 누르면 DM9 로 굳히고, 완료 보고 저장도 4-2 가 굳힘. 📋 pill(DM16)로 어긋남이 보임.
3. **★ 를 사람이 네이버에서 지우거나 붙이면** 기본값이 바뀜(저장값이 있으면 저장값이 이김). ★ 만 지우고 '중요'를 안 켠 일정은 리스트에서 빠짐(§2-4 — 앱이 막을 수 없음, 설명서에 한 줄).
4. 택배 글자 찾기의 한계: 영업이 '택배'를 아무 데도 안 적으면 못 잡음 → 앞머리글을 같이 보여 줌.
5. 영업웹 창구 숫자가 상대방이 가는 건만큼 바뀜(남는 재고가 늘어남 — 더 정확). 스키마 그대로.
6. 상호 읽기: 퍼스트/운영팀 유입경로 빈칸 꼴은 여전히 품목을 상호로 읽음(팀장 기준 — 안 고침). 옛 보고·옛 이력 메모의 틀린 업체명은 그대로.
7. 앞머리글에 전화번호가 들어올 수 있음 — 이미 같은 값이 보이는 화면들이라 새 노출 아님, 80자, 로그 금지.
8. 로그인 전이라 누구나 `setConsignPrep` 을 부를 수 있음(다른 출고 준비 액션과 같음) — 누가·언제를 남김.
9. 조사는 3주·한 캘린더 기준.

---

## 11. 시험 표 (qa · developer A — Node, 저장소 밖)

| # | 입력(가린 꼴) | 기대 |
|---|---|---|
| 1 | 일정 `<담당>완료 목요일까지 수령할 수 있게끔 택배 발송-IT/납품(현장)/퍼스트/운영팀/…` | leadStar false · askable false · who ours · parcel 택배 · head `목요일까지 수령할 수 있게끔 택배 발송` |
| 2 | 일정 `<담당>완료 ★IT/위탁납품(현장)/OO텍/증설/OO협회-본사 단기/…` , 저장 '' | leadStar · consign `OO텍` · askable · who consignor(star) · notOurs |
| 3 | 2번 + 저장 `ours` | who ours(saved) · notOurs false |
| 4 | 일정 `IT/위탁납품(현장)/OO텍/…`(★ 없음), 저장 '' / `consignor` | who ours(default) · askable / who consignor(saved) |
| 5 | 일정 `★위탁철수(일반)/OO텍/현장종료/OO협회-본사 단기/노트북 2대/…` | consignor(star) |
| 6 | 일정 `★IT/교체(일반)/OO사/고장/OO상사/…`(위탁 글자 없음) | leadStar · consign `OO사` · askable |
| 7 | 일정 `★OO텍 위탁-IT/납품(현장)/퍼스트/운영팀/…` | leadStar · askable · consignor · head `OO텍 위탁` |
| 8 | 일정 `⭐금일 택배발송-IT/납품(현장)/퍼스트/운영팀/…` | leadStar false(⭐) · parcel 택배 · askable false |
| 9 | 일정 제목 중간 ★ / `☆…` | leadStar false |
| 10 | 보통 일정 + 저장 `consignor`(예전에 눌렀는데 ★·위탁이 사라짐) | askable false → 저장값 무시, ours |
| 11 | `금일 퀵 발송-IT/…` / `택배 불가-IT/…` | parcel 퀵 / null |
| 12 | 확인서 consign `OO텍`, 손 제목 없음, 연결 없음 | leadStar(consign) · consignor |
| 13 | 12번 + 저장 연결 일정 제목 ★ 없음 · 저장값 '' | ours(일정 기준) |
| 14 | 12번 + 저장 연결 일정 저장값 `ours` | ours(saved) |
| 15 | 확인서 손 제목 `IT/위탁납품(현장)/OO텍/…`(★ 없음) | leadStar false · consign · ours |
| 16 | 확인서 유지보수 + consign `OO` | leadStar false(titleSvc 규칙) |
| 17 | 확인서 consign `OO`, shipType `직송` | direct(isDirectShip 그대로) · askable false |
| 18 | 확인서 special `기본 배송 : 택배 …` | parcel 택배(special) |
| 19 | 확인서 칸 전부 빈 옛 원문 | 보통 건(4-0 과 같음) |
| 20 | 숫자: 같은 날 ★위탁(저장 '')·★위탁(저장 ours)·★없는 위탁·택배·보통 | 잔여 4(첫 줄만 빠짐) |
| 21 | §5-3 표 전부 + 실데이터 퍼스트/운영팀 61건 SAME | `parseEventTitle` |
| 22 | `parsePrepStockMemo` 옛 메모(업체 자리에 `I5 … 노트북(리퍼) 2대`)·새 메모(`OO협회-본사 단기`) | 둘 다 읽힘, 날짜·종류 같음 |
| 23 | SQL 전: select 42703 + `consign_prep` / 42703 다른 칸 / 42501 | 칸 없음(기본값) / 오류 / 오류 |

---

## 12. 하지 않을 것 (범위 밖)

- `isNaverImportant`·네이버 동기화 고치기, 네이버 제목 쓰기(★ 붙이기·지우기·태그 포함), 카톡 글·출력 종이 바꾸기, IT 택배 단추, 영업 웹앱에 칸 부탁, 택배 송장번호·발송 시각.
- 퍼스트/운영팀 유입경로 빈칸 꼴 상호 읽기, 옛 보고·옛 자산 이력 메모의 업체명 되써 넣기.
- 택배 건을 하루 먼저 '오늘 준비할 것'에 띄우기.
- 위탁철수 **확인서**의 반출 보고 고르기(📌)·미회수 — 반출 쪽 별도.
- 12/10 위탁 건 IT재고 되돌리기(팀장이 따로). 통합 캘린더 화면 표시.
