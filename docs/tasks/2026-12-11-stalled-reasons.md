[기획실 도면우]

# ITAS 멈춘 이유 · 며칠째 · 홈 "7일 이상 멈춤" — 설계안 (2026-12-11)

작성: 기획실 도면우 · 상태: **사용자 답 받음(2026-12-11 — 셋 다 추천안) · 구현 중**
크기: **보통 — 하루 일**(SQL 블록 1 · 새 파일 4 · 고칠 파일 6, 외부 쓰기 0). "작은 일"은 아님(SQL·목록·상세·홈 네 곳).
배경: 사용자가 CSNet24 의 '미결 리스트(자재대기·입금대기·출고대기)'·'약속일자별 미결'을 보고 추천안 1번을 고름
(2026-12-11 "응 추천 순서대로 1번부터 해줘"). 팀장이 말한 1번 = "ITAS 미처리·외부AS이관 진행 중인 건에 '부품 대기 / 고객 연락 대기 / 업체 대기 / 방문 약속' 칩 + 며칠째 숫자, 홈 카드에 '7일 넘은 것 n건'".

> **사용자 답(받으면 여기에 — 이 블록이 아래 본문보다 우선)**
> - Q1 칩 종류: **이대로 6개**(부품 대기·고객 연락 대기·업체 대기·방문 약속(날짜)·교체기 준비·그 밖(메모)) — 2026-12-11
> - Q2 며칠째 기준: **7일 이상**(접수일부터 달력, D+7 부터 빨강·홈 숫자 — 외부AS이관과 같음) — 2026-12-11
> - Q3 외부AS이관: **이번엔 칩 안 붙임**(홈 외부AS 숫자는 ②단계 뒤 작은 일로 따로) — 2026-12-11

---

## 1. 한 줄 목표 · 쓰는 사람

- **목표**: ITAS 에서 아직 안 끝난 접수마다 **접수 후 며칠째(D+n)** 와 **왜 멈춰 있나(칩 하나 + 방문 약속이면 날짜)** 를 보이고, 홈 ITAS 카드에 **"7일 이상 멈춤 n"** 을 띄워 오래 묵은 건을 놓치지 않게.
- **쓰는 사람**: IT팀원 PC(목록에서 오래된 것 거르기·정렬) + 현장·창고 핸드폰(상세에서 칩 한 번 눌러 저장, 목록 카드에서 D+n·칩 보기).
- **CS 와 섞지 않음**: 이유·날짜·메모는 **우리 DB 에만**. CS 로 보내는 다섯 칸(처리자·처리여부·처리내용·시작·종료), [붙일 값], 카톡 처리 보고 글, AI 안내 어디에도 안 들어감(구조로 막음 — ST4·ST5).

---

## 2. 조사 결과 — 이미 있는 것

### 2-1. ITAS
| 무엇 | 지금 | 이번에 쓰는 법 |
|---|---|---|
| 며칠째 | **없음.** 목록은 접수 시각(`fmtDateTime(receivedAt)`)만, 상세 머리엔 상태 배지만, 홈엔 숫자 3개뿐 | 새로 — 기준은 접수 표 `receipt_date`(한국 날짜, not null — 목록 기간 거르기·홈 "새 접수"가 이미 이 칸) |
| 미처리 판정 | `lib/itas/rules.ts isOpenForIt` 한 곳(처리중·보류 = 미처리, '대기'는 CS 쪽을 따름 — 사용자 2026-12-10) | 그대로 씀 — "멈춤" = 미처리 + 며칠째 |
| 처리 상태 | `ItasStatus` 다섯(대기·처리중·**보류**·이관·완료), 보류 = 처리 폼 체크(`hold`), CS 로 안 감 | 안 바꿈 — 칩은 상태와 별개(ST11) |
| 처리여부 9개 | `ITAS_RESULT_OPTIONS` = 처리완료·재접수·A/S이관·자체해결·방문이관·교체이관·접수취소·A/S접수·중복접수 — **"대기" 종류 없음**, 그리고 이 값은 CS 로 감 | 칩을 여기에 섞지 않음(섞으면 CS 로 나감) |
| 이관 메모 | `it_itas_work.transfer_note`(500자, 우리만) — 처리 폼 안, 저장하면 CS 보내기가 돎 | 안 씀(저장 길이 CS 보내기와 묶여 있음 — ST5) |
| 처리 줄 `updated_at` | **보내기·카톡·화면이 다 이 값을 봄**: 열린 입력 창 동시 수정(`saveItasWork .eq`), CS 보내기 끝낼 때 "그새 저장됨이면 queued"(`push.ts finish` C4), 자동 보내기 "이미 보냄" 판정(`pushed_work_at`), 카톡 보고 draft(`reportDraft.ts`) | **그래서 처리 표에 칸을 더하지 않음**(ST4) |
| 처리 기록 있는 줄 합치기 | `link.ts` — 한쪽만 처리 기록이 있으면 **그쪽이 남음**, 둘 다면 안 합침 | 이유는 처리 줄이 열린 접수에만 저장 → 합쳐져도 이유가 남은 줄에 있음 |
| 받기 범위 | CS 창구 그날 첫 받기 90일·누적 시트 4개월 다시 받음 → 90일 안은 "CS 끝남" 값이 맞음 | 홈 숫자 범위 = 90일(ST3) |
| 목록 기간 | 기본 30일(`receipt_date`), 칩 30·90·1년 | '7일 이상' 보기는 30일이면 90일로 넓혀 읽음(ST3) |
| 자동 새로 고침 | 목록 2분·상세 5분 받기(`useAttentivePolling`) — 받기 결과가 바뀌었을 때만 목록 다시 읽음 | 새 폴링 0 — 목록 읽기에 얹고, 상세 상자는 열 때·저장 뒤만 |

### 2-2. 외부AS이관 (지금 다른 개발자가 ②단계 쓰기를 같은 작업 트리에서 고치는 중 — 커밋 전)
- **이미 다 있음**: 표 '경과' 칸 `D+n`(`.xa-days`, 7일 이상 빨강 `.late` — `lib/externalAs/rules.ts daysOf`·`isLate`, 기준 `EXTERNAL_AS_LATE_DAYS = 7` "7일 이상"), 숫자 카드 **"7일 이상 지연"**(빨강, 누르면 거름), 진행중 상태 3단계(접수대기·접수완료·처리중) 자체가 "업체 대기"의 단계, 메모 칸(복합기 표).
- **이유 칩을 못 붙이는 까닭**: 원본이 복합기 표 `external_as_transfers` 하나이고 우리 DB 엔 사본이 없음, 창구(`external-as/1`)에 칸을 더하려면 복합기 쪽을 고쳐야 함. 우리 DB 에 "외부AS 건 id → 칩" 표를 따로 둘 수는 있지만, 그러려면 `components/externalAs/*`·`lib/externalAs/*` 를 고쳐야 해서 ②단계와 겹침.
- **결론(Q3 추천)**: 이번엔 외부AS 파일을 하나도 안 고침. 이유는 그 건의 '메모'(② 쓰기 켠 뒤 IT 건)에 적음. 홈에 외부AS 숫자를 띄우는 것은 ② 배포 뒤 **따로 작은 단계**(홈이 열릴 때마다 복합기 창구를 부르게 되므로 Suspense 자리·시간 제한을 따로 정해야 함).

### 2-3. 홈
- ITAS 카드 = `lib/homeDashboard.ts loadItasCard` ← `lib/itas/listQuery.ts loadItasCounts`(새 접수 count head · 처리 중 count head · 90일 안 처리 줄 + 그 접수 조각 읽기로 "CS 에 안 보냄" 계산). 숫자 3칸(+받기 둘 다 실패면 1칸), 띠 색 = 새 접수 있으면 주황.
- 카드 숫자 칸은 핸드폰에서 한 줄 4칸(`.home-card-metrics` @media `repeat(4,…)`) → **4칸 안에 맞춤**.

### 2-4. 같이 움직이는 설계 — 「ITAS 세 곳 맞추기」(`docs/tasks/2026-12-11-itas-three-way-sync.md`, 사용자 답 일부 기다림)
- 그 설계가 **SQL 순서표 41**(블록 이름 A3)을 적어 두었고, `lib/itas/listQuery.ts`·`components/itas/ItasListView.tsx`·`ItasDetailView.tsx`·`app/globals.css`·설명서·업데이트 기록을 같이 고침(목록에 칸·칩도 더함).
- **이 일은 작고 사용자가 지금 고른 일 → 먼저 끝내고 커밋**, 세 곳 맞추기는 그 뒤 pull 해서 시작. 이 일의 SQL 은 블록 이름 **B3**(A3 와 안 겹침), 번호는 **만들 때 pull 뒤 순서표 마지막 +1**(지금이면 41 → 세 곳 맞추기 문서의 "41"은 구현 때 42 로 — 팀장이 그 문서 머리에 한 줄).
- 고칠 때 겹침을 줄이려고 이 일은 **새 파일에 몰고**, 기존 파일엔 몇 줄만 얹음(§7).

---

## 3. 결정 표 (ST — 본문보다 우선)

| # | 결정 | 근거 |
|---|---|---|
| ST1 | **며칠째 = 오늘(한국) − 접수일 `receipt_date`(한국) 달력 날수 n**, 표시 `D+n`(접수 당일 D+0). **미처리(`isOpenForIt`) 줄에만**, 끝난 줄은 '-' | 외부AS 화면 `D+n` 과 같은 글자·같은 셈(요청일 기준). 처리 기록 시각은 상세를 열기만 해도 생겨 "멈춤"을 못 잼. 목록 기간·홈 새 접수도 `receipt_date` |
| ST2 | **오래 멈춤 = 미처리 && n ≥ 7**, 글자 "7일 이상 멈춤", D+n 이 빨강 | 외부AS "7일 이상 지연"(`EXTERNAL_AS_LATE_DAYS = 7`, n ≥ 7)과 같게. 사용자 말 "7일 넘은"과 하루 차이 → **Q2** |
| ST3 | **홈 숫자 범위 = 접수 90일 안**. 목록 '7일 이상' 보기를 고르면 기간이 30일일 때 **90일로 넓혀 읽음** → 홈 숫자와 같은 수. 1년 보기에선 90일 넘은 것도 보임(안내 한 줄) | 받기가 매일 90일을 다시 받아 그 안의 "CS 끝남"만 믿을 수 있음. 30일만 보면 가장 오래 묵은 건이 빠짐 |
| ST4 | 이유·날짜·메모 = **새 표 `it_itas_stall`**(접수 하나 한 줄). **처리 표 `it_itas_work` 에 칸을 더하지 않음** | 처리 줄 `updated_at` 이 바뀌면 ① 열린 입력 창 가짜 충돌 ② CS 보내기가 끝날 때 "그새 저장됨"으로 보고 queued 로 남아 "보냈는지 모름"이 됨(push.ts C4) ③ 카톡 보고 draft 비교가 흔들림. 따로 두면 push·pushPlan·copyFields·report·ai 가 이 표를 **모름** = CS 에 구조로 안 섞임 |
| ST5 | 저장 = **새 액션 파일 `app/itas/stallActions.ts`**(처리 저장 `saveItasTicketWork` 와 따로) — `queueItasPush`·`after()`·CS 창구·시트·네이버·카톡 호출 **0**, `revalidatePath` 0 | 이유만 바꿀 때 CS 로 보내기가 돌지 않게. `app/itas/actions.ts` 머리 "CS 보내기 시작점은 이 파일 둘뿐"도 그대로 |
| ST6 | 칩 **6개, 하나만 고름**(Q1): 🔩 부품 대기(`parts`) · 📞 고객 연락 대기(`customer`) · 🏢 업체 대기(`vendor` — 외부 수리·제조사 AS·외부AS이관 결과) · 📅 방문 약속(`visit`, **날짜 필수**) · 💻 교체기 준비(`swap` — 대체·교체 장비 출고 기다림) · ✎ 그 밖(`other`, **메모 필수**). 상수 한 곳 `lib/itas/stall.ts STALL_REASONS`, DB 는 키 목록 검사 | CSNet24 자재대기·출고대기에 해당하는 IT 일. 누적 시트 처리여부 예에 "교체 결정 대기중"이 실제로 있음. 입금대기(유상)는 '고객 연락 대기'·'그 밖'으로 |
| ST7 | 메모 = 선택(그 밖만 필수), **100자**, **상세에만**(목록·홈 응답 타입에 칸 없음) | 이름·전화가 섞일 수 있음 — 목록 응답엔 연락처를 안 싣는 ITAS 규칙 그대로 |
| ST8 | 방문 약속 = **날짜만**(시간 없음), 통합 캘린더·네이버와 **안 이음**. 목록 칩: 지난 날 빨강 "📅 12/09 약속 지남" · 오늘 주황 "📅 오늘 방문" · 앞날 회색 "📅 12/13 방문". 홈: 미처리 중 약속 지남이 있으면 카드 빨강 + 한 줄 | CSNet24 '약속일자별 미결'의 가장 작은 판. 네이버 쓰기는 integration-rules·412 처리가 따라와 하루 일이 아님 |
| ST9 | `since` = 이유를 처음 고르거나 **다른 이유로 바꾼 때**(서버가 정함), 날짜·메모만 고치면 그대로. 이유를 지우면(`''`) since·날짜·메모 비움(줄은 남김 — 지우는 코드 없음) | 상세에 "12/08부터" — 접수 D+n 과 "멈춘 지"를 나눠 봄 |
| ST10 | 끝난 접수(`isOpenForIt` false)엔 칩·D+n 안 보임. **값은 자동으로 안 지움**(쓰기 0). 다시 미처리가 되면 다시 보임. 상세 상자는 흐리게 "끝난 접수라 목록엔 안 보여요" | 자동 쓰기를 만들지 않음(받기·저장에 얹지 않음) |
| ST11 | 칩을 골라도 처리 상태(대기·처리중·보류)는 **안 바뀜**. 보류는 지금처럼 처리 폼 체크 | 상태를 바꾸려면 처리 저장 길(= CS 보내기)을 타야 함 |
| ST12 | 이유 저장 조건 = 접수 줄 `has_work = true`(처리 줄이 열림) · `merged_into` 없음. 흡수된 줄이면 남은 줄 주소(redirectTo) | 상세를 열면 처리 줄이 저절로 열림. 합치기는 처리 기록 있는 쪽이 남음(link.ts) |
| ST13 | 동시 수정 = stall 줄 `updated_at` **DB 문자열 그대로 `.eq`**, 처음은 insert(23505 → "다른 사람이 먼저 적었어요") | 다른 ITAS 표와 같은 방식 |
| ST14 | **새 폴링 0**: 상세 상자 = 열 때 1번 + 저장 뒤, 목록 = 기존 목록 읽기(`loadItasList`)에 얹음 | Supabase 전송량 규칙 |
| ST15 | 목록 읽기 = 처리 줄 있는 접수만 stall 읽음(ID 150개씩, 칸 `ticket_id, reason, promise_date` 셋, `reason <> ''`). **표 없음 → 칩 없이 목록 그대로, 그 밖 오류 → 목록 그대로 + 안내 한 줄**(목록 전체를 실패로 안 돌림) | 보여 주기만 하는 칸이라 목록을 죽이지 않음. 이 값으로 쓰는 일은 없음 |
| ST16 | 홈 추가 읽기 = **count head 1번**(처리 줄 없는 접수 중 7일 이상) + **stall select 1번**(방문 약속 지난 줄 `ticket_id` 만) + 이미 읽는 접수 조각 select 에 칸 셋(`receipt_date, cs_done, merged_into`) | "count 한 번 정도" — 처리 줄 있는 접수는 이미 도는 90일 고리 안에서 셈 |
| ST17 | 외부AS이관 파일은 **이번에 안 고침**(Q3) | 이미 D+n·7일 이상 지연 있음 + ② 진행 중 |
| ST18 | 정렬: '7일 이상' 보기 = **오래된 것 위**, 이유 거르기 '방문 약속' = **약속 날짜 빠른 것 위**, 그 밖은 지금처럼(접수 최신 위) | 화면에서만(서버 정렬 안 바꿈) |

---

## 4. 데이터 설계

### 4-1. 새 표 — `supabase/itas_schema.sql` 맨 끝 **블록 B3**
머리 한 줄: `-- 블록 B3 (2026-12-11) — ITAS 멈춘 이유(부품 대기·고객 연락 대기·업체 대기·방문 약속·교체기 준비·그 밖) — 새 표 it_itas_stall(우리만 — CS 로 안 감)`

| 칸 | 꼴 | 뜻·검사 |
|---|---|---|
| `ticket_id` | uuid not null, PK `it_itas_stall_pkey`, FK `it_itas_stall_ticket_id_fkey` → `it_itas_tickets(id)` **on delete restrict** | 접수 하나 한 줄 |
| `reason` | text not null default `''` | 검사 `it_itas_stall_reason_values`: `''`·`parts`·`customer`·`vendor`·`visit`·`swap`·`other` |
| `promise_date` | date null | 검사 `it_itas_stall_promise_rule`: `reason = 'visit'` ⇔ `promise_date is not null` |
| `note` | text not null default `''` | 검사 `it_itas_stall_note_len`: `char_length(note) <= 100` · `it_itas_stall_other_note`: `reason <> 'other' or note <> ''` |
| `since` | timestamptz null | 검사 `it_itas_stall_since_rule`: `(reason = '') = (since is null)` |
| `created_at` | timestamptz not null default now() | |
| `updated_at` | timestamptz not null default now() | 트리거 `it_itas_stall_set_updated_at` → 기존 `public.set_updated_at()` |
| `updated_by` | text not null default `''` | 검사 `it_itas_stall_by_len`: `char_length(updated_by) <= 20` |

- 색인: `it_itas_stall_visit_idx on (promise_date) where reason = 'visit'`(홈 "약속 지남" 읽기). 표가 작아 그 밖 색인 없음.
- **보안 모델**: RLS 켜고 정책 없음 + `revoke all … from anon, authenticated`(다른 ITAS 표와 같음, 서버 service_role 만).
- 블록 B2 처럼: 맨 앞 "이미 다른 모양으로 있으면 멈춤" DO 검사(PK·FK 확인), `create table if not exists`, 검사는 drop if exists → add, 표·칸 `comment`, 머리 주석에 **되돌리기 예시(실행 금지)** `drop table if exists public.it_itas_stall;`(이유 기록만 사라짐 — 처리·CS 영향 없음).
- 순서표: `supabase/README.md` 맨 아래 새 번호(pull 뒤 마지막 +1 — 지금 41) 한 줄 + "지금 실행할 것" 한 줄("안 하면: 상세 '멈춘 이유' 상자에 'SQL n번 먼저', 목록 칩·홈 약속 지남 없음 — D+n·7일 이상 숫자는 됨"). `supabase/check_applied.sql` steps·want 같은 번호(표 1줄 + 색인 1 + 트리거 1, 검사는 create table 안이라 표 한 줄로 충분 — README 규칙 3).
- 상수: `lib/supabase/server.ts` `ITAS_STALL_TABLE = 'it_itas_stall'`.
- 블록 이름 규칙: 기존 파일 이름·블록 이름·줄 안 고침, 파일 머리 "블록 목록"에 B3 한 줄만.

### 4-2. 시트·네이버·카톡·CS
- **안 씀, 안 읽음.** 구글 API 0, 네이버 0, outbox 0, CS 창구 0 → integration-rules 해당 없음(§8 에서 push·report 파일 diff 0 을 qa 가 확인).

### 4-3. 응답에 실리는 것
| 어디 | 실리는 이유 칸 |
|---|---|
| 목록 행 | `receiptDate` + `stall: { reason, promiseDate } \| null` (메모·since·이름 없음) + 목록 응답 `today`·`stallState` |
| 상세 상자 | reason·promiseDate·note·since·updatedAt·updatedBy + today·receiptDate |
| 홈 | 숫자 둘(stale·promiseOverdue)만 |

---

## 5. 계약 — 개발실·디자인실이 같은 모양으로 (파일이 안 겹치게 먼저 못 박음)

### 5-1. 순수 `lib/itas/stall.ts` (새 — import 는 `./rules`·`./types` 만, 'use client' 화면도 import)
```ts
export const STALL_REASONS = [
  { key: 'parts', icon: '🔩', label: '부품 대기' },
  { key: 'customer', icon: '📞', label: '고객 연락 대기' },
  { key: 'vendor', icon: '🏢', label: '업체 대기' },
  { key: 'visit', icon: '📅', label: '방문 약속' },
  { key: 'swap', icon: '💻', label: '교체기 준비' },
  { key: 'other', icon: '✎', label: '그 밖' },
] as const;
export type StallReason = (typeof STALL_REASONS)[number]['key'];
export const STALE_DAYS = 7;            // n ≥ 7 = 오래 멈춤(Q2)
export const STALE_WINDOW_DAYS = 90;    // 홈 숫자·'7일 이상' 보기 범위
export const STALL_NOTE_MAX = 100;

export type ItasStallBrief = { reason: StallReason; promiseDate: string | null };          // 목록(메모 없음)
export type ItasStall = ItasStallBrief & { note: string; since: string | null; updatedAt: string; updatedBy: string }; // 상세만
export type ItasListRowStall = { receiptDate: string; stall: ItasStallBrief | null };
export type StallInput = { ticketId: string; reason: StallReason | ''; promiseDate: string; note: string; by: string };

export function ageDays(receiptDate: string, today: string): number | null;   // 'YYYY-MM-DD' 둘 — UTC 자정끼리 빼기, 음수는 0, 꼴 틀리면 null
export function isStale(row: { csDone: boolean; receiptDate: string; work: { status: ItasStatus } | null }, today: string): boolean; // isOpenForIt && age ≥ STALE_DAYS
export function promiseState(promiseDate: string | null, today: string): '' | 'past' | 'today' | 'future';
export function stallMeta(reason: StallReason): { icon: string; label: string };
export function isStallReason(v: unknown): v is StallReason;
export function checkStallInput(input: StallInput, today: string): string | null;  // 쉬운 말 한 줄 또는 null
```
`checkStallInput`: 접수 번호 uuid · 이유 = 목록 또는 '' · 방문 약속이면 날짜 필수(YYYY-MM-DD, 실제 있는 날, 오늘 −365일 ~ +365일) · 방문 약속 아니면 날짜는 무시(서버가 null) · 메모 100자 · 그 밖이면 메모 필수 · 이름 1~20자(제어 문자 → 공백 뒤 trim).

### 5-2. 서버 `lib/itas/stallStore.ts` (새 — `import 'server-only'`, **`ITAS_STALL_TABLE` 을 읽고 쓰는 파일은 이것 하나**)
```ts
// 목록용 — 처리 줄 있는 접수 id 만 넘김. 표 없음(42P01/PGRST205) → no_table, 그 밖 → error(로그 code 만). 던지지 않음
export async function readStallBriefs(sb, ticketIds: string[]): Promise<{ map: Map<string, ItasStallBrief>; state: 'ok' | 'no_table' | 'error' }>;
// 홈용 — reason='visit' && promise_date < today 인 ticket_id. 던지지 않음
export async function readVisitOverdueIds(sb, today: string): Promise<{ ids: Set<string>; state: 'ok' | 'no_table' | 'error' }>;
// 상세 상자용 — 접수 receipt_date·merged_into 와 stall 한 줄
export async function readItasStall(ticketId: string): Promise<
  | { ok: true; today: string; receiptDate: string; stall: ItasStall | null }
  | { ok: false; code: 'no_table' | 'not_found' | 'merged' | 'db_error'; error: string; redirectTo?: string }>;
// 저장 — ST9·ST12·ST13. expectedUpdatedAt '' = "아직 줄 없음"으로 본 화면
export async function saveItasStall(input: StallInput, expectedUpdatedAt: string): Promise<
  | { ok: true; stall: ItasStall | null }   // 이유를 지웠으면 null
  | { ok: false; code: 'conflict' | 'invalid' | 'merged' | 'no_work' | 'no_table' | 'db_error'; error: string; redirectTo?: string }>;
```
저장 순서: 입력 다듬기·`checkStallInput` → 접수 `id, merged_into, has_work` 읽기(흡수면 남은 줄 — `work.ts followMerged` 와 같은 따라가기를 이 파일에 작게, 최대 4번) → `has_work` 아니면 no_work("화면을 새로 열어 주세요") → stall 줄 읽기 → expected 와 줄 있음/없음이 안 맞으면 conflict → since 계산(이유 바뀜·처음 = 지금, 같은 이유 = 그대로, '' = null) → 없으면 insert(23505 → conflict) / 있으면 update `.eq('updated_at', expected)`(0줄 → conflict) → 저장된 줄 돌려줌. **이유 '' 로 지울 때도 update**(delete 코드 없음). 로그 `[itas-stall] 실패(code)` 만.

### 5-3. 액션 `app/itas/stallActions.ts` (새 — 'use server', async 만 export)
```ts
export async function getItasStall(ticketId: string);                                   // → readItasStall
export async function saveItasTicketStall(input: StallInput, expectedUpdatedAt: string); // → saveItasStall (after·queueItasPush·revalidatePath 없음)
```
머리 주석: "CS·시트·네이버·카톡 호출 0 — 이유만 바꿔도 CS 로 보내기가 안 돎. 로그인 붙일 때 같이 막을 곳."

### 5-4. 목록·홈 (기존 파일에 얹기)
- `lib/itas/listQuery.ts loadItasList`: 행에 `receiptDate`(이미 select 하는 `receipt_date`)·`stall`(처리 줄 있는 접수 id 로 `readStallBriefs` 한 번 — `readWorkAndHandling` 뒤 따로 부름, 그 함수는 안 고침), 응답에 `today: string`(`kstYmd(Date.now())`)·`stallState`. 행 타입 = `ItasListRowFull & ItasListRowStall`. counts 는 안 바꿈.
- `lib/itas/listQuery.ts loadItasCounts`: 돌려주는 값에 `stale: number`·`promiseOverdue: number` 더함.
  - ⓐ 처리 줄 없는 접수: 기존 "새 접수" count head 와 같은 거르기(merged_into null·has_work false·cs_done false·cs_deleted false·cs_not_it false·숨김 시트 줄 빼기 — `cs_sheet_key` 칸이 있으면 `or(app_key.not.is.null, cs_sheet_key.not.is.null, sheet_gone.eq.false)` 로 목록 `flagOf` 와 맞춤) + `receipt_date` between `today − 90` and `today − 7` → count head 1번.
  - ⓑ 처리 줄 있는 접수: 이미 도는 90일 처리 줄 고리 — 접수 조각 select(`tCols`)에 `receipt_date, cs_done, merged_into` 더해 `merged_into` 없음 && `isOpenForIt` && `receipt_date ≥ today − 90` && `ageDays ≥ 7` 셈. 그 고리에서 미처리 접수 id 모음도 만듦.
  - ⓒ `readVisitOverdueIds` 1번 → ⓑ 의 미처리 id 와 겹치는 수 = promiseOverdue.
  - "새 접수"·"처리 중"·"CS 에 안 보냄" 계산은 글자까지 그대로.
- `lib/homeDashboard.ts loadItasCard`: 숫자 칸 = **새 접수 · 처리 중 · 7일 이상 멈춤 · CS 에 안 보냄**(4칸 — 핸드폰 한 줄), `7일 이상 멈춤` tone = n>0 주황/0 초록. 띠 색 = 약속 지남 > 0 → **bad** · 새 접수·7일 이상 > 0 → warn · 그 밖 good · 받기 둘 다 실패 → muted(지금 그대로). 한 줄(alert) = 있는 것만 `' · '` 로: `방문 약속 지남 n건` · `7일 이상 멈춘 ITAS n건` · `새 ITAS 접수 n건`. 카드 주소는 `/itas` 그대로.

---

## 6. 화면 흐름

### 6-1. ITAS 목록 (`/itas`) — PC
1. 지금처럼 열림(미처리 · 30일). 미처리 줄마다 **접수 칸 시각 아래 작은 `D+n`**(7 이상 빨강 굵게, 그 아래는 회색).
2. 새 칸 **'멈춘 이유'**(상태 다음): 칩 `🔩 부품 대기` / `📅 12/13 방문`(오늘 주황 "📅 오늘 방문", 지남 빨강 "📅 12/09 약속 지남"), 이유 없으면 '-'. 끝난 줄은 '-'.
3. '보기' 칩 줄: **미처리 · 7일 이상 멈춤 · 완료 · 전체**. '7일 이상 멈춤'을 누르면 기간이 30일이면 90일로 바꿔 다시 읽고(`pickDays(90)` 와 같은 길), 오래된 것 위로. 안내 줄 "7일 이상은 90일 안 접수에서 찾아요 — 홈 숫자와 같은 범위".
4. 새 칩 줄 **'멈춘 이유'**: 전체 · 🔩 부품 · 📞 고객 연락 · 🏢 업체 · 📅 방문 약속 · 💻 교체기 · ✎ 그 밖 · 이유 없음 — 이미 읽은 목록을 화면에서 거름(서버 안 부름). '방문 약속'이면 약속 날짜 빠른 것 위. 처리자 칩 줄과 같이 `MobileFilterRows` 안.
5. 숫자 카드 4개는 그대로(5번째 카드 안 만듦 — 핸드폰 4칸 격자가 깨짐).
6. `stallState === 'error'` 면 목록 위 회색 한 줄 "멈춘 이유를 못 읽었어요 — 🔄 로 다시". `'no_table'` 이면 아무것도 안 보임(D+n·7일 이상은 됨).

### 6-2. ITAS 목록 — 핸드폰(390, m-cards)
- 접수 칸(`data-m="inline"`)에 시각 + `D+n` 이 한 줄로, '멈춘 이유' 칸 `<th data-m="inline" data-label="멈춘 이유">` → 이유 없으면 '-' 라 `data-m-empty` 로 숨김. 필터는 "⚙︎ 필터" 안.
- 1280 폭에서 칸이 하나 늘어도 **가로 스크롤 없이** — 넘치면 디자인실이 '멈춘 이유'를 상태 배지 아래로 옮기는 것까지 판단(핸드폰은 inline 칸 유지).

### 6-3. ITAS 상세 (`/itas/[id]`) — PC·핸드폰 같음
1. 오른쪽 맨 위(🛠 IT 처리 위)에 **⏸ 멈춘 이유 상자**(`StallBox`) — 처리 줄이 열린 뒤에만. 머리 "⏸ 멈춘 이유 · 접수 D+n".
2. 열 때 `getItasStall` 1번 → 지금 이유가 있으면 그 칩이 눌려 있고 "12/08부터 · 홍길동".
3. 칩 하나 누름(다시 누르면 풀림) → 방문 약속이면 날짜 칸(필수), 그 밖이면 메모 칸(필수), 나머지는 메모 칸(선택).
4. **[이유 저장]**(칩을 바꾼 뒤에만 켜짐) · 저장된 이유가 있으면 **[이유 지우기]**. 이름은 처리 폼의 "저장하는 사람"(`by`)을 같이 씀 — 비었으면 단추 꺼짐 + "아래 🛠 IT 처리의 '저장하는 사람'에 이름을 먼저 적어 주세요".
5. 저장되면 "저장됨 ✓ — CS 로는 안 가요(이 앱에만)". 충돌이면 "다른 사람이 먼저 바꿨어요 — [새로 보기]", 흡수된 줄이면 남은 줄로 이동, 표 없음이면 "SQL 순서표 n번을 먼저 실행해야 써요".
6. 끝난 접수면 상자 흐리게 + "끝난 접수라 목록엔 안 보여요"(바꾸기는 됨).
- 핸드폰: 칩은 줄바꿈 2~3개씩·누르기 높이 40px 이상, 날짜·메모 입력 16px(아이폰 확대 막기). 상자는 처리 폼(sticky 저장 막대) **밖** 형제라 가려지지 않음.

### 6-4. 홈 (`/home`)
1. ITAS 카드 숫자 4칸: 새 접수 · 처리 중 · **7일 이상 멈춤** · CS 에 안 보냄.
2. 약속 지남이 있으면 카드 빨강 + "⚠ 방문 약속 지남 1건 · 7일 이상 멈춘 ITAS 3건", 없으면 주황/초록. 맨 위 오른쪽 모음(bad·warn 카드 한 줄)에도 같이 뜸(기존 동작).
3. 카드를 누르면 `/itas`(지금처럼) → '7일 이상 멈춤' 칩.

---

## 7. 작업 분해 (파일이 안 겹치게)

| 누가 | 할 일 | 건드릴 파일 |
|---|---|---|
| **db-schema** 정규화 | §4-1 블록 B3(맨 앞 모양 검사 DO·표·검사 5·색인·트리거·RLS·revoke·comment·되돌리기 예시), 파일 머리 블록 목록 한 줄, 순서표 새 번호(pull 뒤 마지막 +1) + "지금 실행할 것", 점검 steps·want, 표 이름 상수 | `supabase/itas_schema.sql`(맨 끝) · `supabase/README.md` · `supabase/check_applied.sql` · `lib/supabase/server.ts`(상수 한 줄) |
| → **sql-review** 방화벽 | 블록 B3 만 검사(실행 금지 예시·revoke·FK restrict·다시 실행 안전) — 통과 뒤 팀장이 사용자에게 그 블록만 | (읽기만) |
| **developer** 구동민 | §5-1 순수 · §5-2 서버 · §5-3 액션 · §5-4 목록·홈 얹기 · Node 시험(저장소 밖 스크래치 — ageDays 달·해 넘김, promiseState, checkStallInput, isStale 이 isOpenForIt 와 같은 판정) · 설명서 꼭지 "멈춘 이유·며칠째"(칩 6개·CS 로 안 감·7일 이상·90일 범위·방문 약속은 캘린더에 안 들어감) + `updated` · 업데이트 기록 · CLAUDE.md 「ITAS」 절 묶음 | `lib/itas/stall.ts`(새) · `lib/itas/stallStore.ts`(새) · `app/itas/stallActions.ts`(새) · `lib/itas/listQuery.ts` · `lib/homeDashboard.ts`(loadItasCard 만) · `lib/manual/docs/itas.ts` · `lib/releases.ts` · `CLAUDE.md` |
| **ui-designer** 고화질 (developer 와 병렬 가능 — §5 계약대로) | `StallBox`(§6-3) · 목록 D+n·'멈춘 이유' 칸·'7일 이상 멈춤' 보기 칩·'멈춘 이유' 칩 줄·정렬(§6-1·6-2) · 상세에 상자 한 줄 끼우기 · CSS `.itas-days`(+`.is-late`)·`.itas-stall-chip`(+`.is-past`·`.is-today`)·`.itas-stallbox*` — PC 규칙은 ITAS PC 자리(핸드폰 블록 앞), 핸드폰은 파일 끝 ITAS 핸드폰 자리 · 1920·1280·390 실제 확인 | `components/itas/StallBox.tsx`(새) · `components/itas/ItasListView.tsx` · `components/itas/ItasDetailView.tsx`(import + JSX 한 줄 — `open = isOpenForIt({csDone: ticket.csDone}, work ? {status: work.status} : null)`) · `app/globals.css` |
| **qa-checker** 이상무 | §8 전부 | (읽기만) |
| **deploy-check** 안정빈 | 커밋·푸시 전후 | (읽기만) |
| integration-rules | **안 부름** — 시트·네이버·카톡·CS 쓰기 코드 변경 0(qa 가 diff 0 확인) | |

**건드리지 않음**: `lib/itas/push.ts`·`pushPlan.ts`·`work.ts`·`rules.ts`·`types.ts`·`importer.ts`·`report*.ts`·`ai*.ts`·`similar*.ts`·`window.ts`·`feedRow.ts`·`normalize.ts`(kstYmd·shiftYmd import 만)·`link.ts`·`app/itas/actions.ts`·`HandlingForm.tsx`·`PushPanel.tsx`·`CopyHelper.tsx`·**`lib/externalAs/*`·`components/externalAs/*`·`app/external-as/*`**·`components/home/*`.

**순서**: pull → db-schema ∥ (developer ∥ ui-designer) → sql-review → 팀장 diff 검토 → qa → (사용자 SQL 실행 — 코드가 표 없음을 견디므로 배포 전후 어느 쪽도 됨, 권장은 실행 뒤 배포) → deploy-check → 커밋(`투입:` 실제로 부른 직원만) → 배포 화면 확인.

---

## 8. 검사 기준 (qa-checker)

1. `npx tsc --noEmit` · `npm run build` 통과.
2. **CS 에 안 섞임(grep, 하나라도 걸리면 실패)**: `stall` 을 import 하는 파일 = `stallStore.ts`·`stallActions.ts`·`listQuery.ts`·`homeDashboard.ts`(loadItasCounts 결과만)·`StallBox.tsx`·`ItasListView.tsx`·`ItasDetailView.tsx` 뿐 — `push.ts`·`pushPlan.ts`·`rules.ts`·`work.ts`·`report*.ts`·`ai*.ts`·`importer.ts` 는 0. `ITAS_STALL_TABLE` 쓰는 곳 = `stallStore.ts`(+ server.ts 상수).
3. `stallActions.ts` 에 `after(`·`queueItasPush`·`runItasAutoPush`·`revalidatePath`·`enqueueOutbox`·구글/네이버 import **0**.
4. `git diff` 줄 수 0: `lib/itas/push.ts`·`pushPlan.ts`·`work.ts`·`rules.ts`·`types.ts`·`app/itas/actions.ts`·`lib/externalAs/`·`components/externalAs/`·`app/external-as/`.
5. `setInterval` 새로 0 · `select('*')` 새로 0 · 목록·홈 응답 타입에 `note` 없음 · 로그에 값 없음(code·건수만).
6. 홈 "새 접수"·"처리 중"·"CS 에 안 보냄" 계산 줄이 그대로(diff 로 확인).
7. 순수 함수 Node 시험 결과(개발실이 남긴 스크립트 출력) 확인 — 특히 12-31→01-01, 2월 말, 오전 9시 전(UTC 날짜 어긋남) 경우.
8. 화면(배포 사이트 Playwright — 새 CSS 덧입혀 봄, 고객 값 스크린숏은 확인 뒤 지움): 목록 1920·1280(가로 스크롤 없음, '멈춘 이유' 칸 잘림 없음)·390(카드에 D+n·칩, 빈 칩 줄 숨김, 필터 접힘 안에 새 칩 줄) / 상세 상자 1920·1280·390(칩 줄바꿈·날짜 칸 16px·저장 막대에 안 가림) / 홈 ITAS 카드 390(숫자 4칸 한 줄, 라벨 넘침 없음).
9. 표 없음(SQL 전) 상태 흉내: `stallState 'no_table'` 이면 목록·홈이 그대로 뜨는지(코드 읽기로).
10. `globals.css` 커밋에 외부AS ②단계 변경이 섞이지 않았는지(§9 R3).

---

## 9. 위험 · 열린 질문

### 9-1. 사용자에게 물을 것 (한 번에)

> **Q1. 멈춘 이유 칩, 이 6개로 할까요?** (하나만 고름)
> 🔩 부품 대기 · 📞 고객 연락 대기 · 🏢 업체 대기 · 📅 방문 약속(날짜 같이 적음) · 💻 교체기 준비 · ✎ 그 밖(짧은 메모 같이)
> **추천: 이대로.** 말씀드린 4개에 IT 일에 자주 있는 "교체기 준비"(대체·교체 장비 나가기를 기다림)와 "그 밖"을 더했어요. 빼거나 이름을 바꾸셔도 하루 일 그대로예요.

> **Q2. "며칠째"는 접수한 날부터 달력으로 세고(주말 포함), 7일째부터 빨강·홈 숫자에 넣을까요?**
> 화면엔 `D+9`처럼 보여요 — 외부AS이관 화면의 '경과'와 같은 모양이고, 외부AS의 "7일 이상 지연"과 같은 기준(7일 이상)이에요. 말씀하신 "7일 넘은"과는 하루 차이(7일째도 셈).
> **추천: 외부AS와 같게 "7일 이상".** 홈 숫자는 최근 90일 안 접수만 셉니다(그보다 오래된 건 CS 쪽 끝남 여부를 더 받지 않아 숫자가 틀릴 수 있어서 — 목록 '1년' 보기에선 보여요).

> **Q3. 외부AS이관에는 이번에 칩을 안 붙여도 될까요?**
> 외부AS 화면엔 이미 '경과 D+n'과 빨간 "7일 이상 지연" 카드가 있고, 그 기록은 복합기 프로그램 표라 우리가 칸을 더할 수 없어요. 지금 다른 작업(외부AS 등록·고치기)이 그 화면을 고치는 중이기도 해요.
> **추천: 이번엔 ITAS 만.** 외부AS 건의 이유는 그 건 '메모'에 적고, 홈에 "외부AS 7일 이상 지연" 숫자를 띄우는 건 외부AS 등록·고치기가 끝난 뒤 작은 일로 따로 하겠습니다.

### 9-2. 위험 (알고 감 · 대응)
- **R1 SQL 번호**: 「ITAS 세 곳 맞추기」 설계가 순서표 41 을 적어 둠 → 먼저 만드는 쪽이 41(pull 뒤 마지막 +1), 블록 이름은 B3(그쪽은 A3 — 안 겹침). 이 일이 먼저면 그 문서 머리에 "SQL 은 42" 한 줄(팀장).
- **R2 겹치는 파일**: 세 곳 맞추기와 `listQuery.ts`·`ItasListView.tsx`·`ItasDetailView.tsx`·`globals.css`·설명서·업데이트 기록이 겹침 → 이 일을 먼저 작게 끝내 커밋하고, 세 곳 맞추기는 그 뒤 pull. 그쪽도 목록에 칸을 더하므로 그때 1280 폭을 다시 잼.
- **R3 작업 트리에 남의 변경**: 지금 이 PC 작업 트리에 외부AS ②단계의 커밋 전 변경(`app/globals.css` 포함)이 있음 → **② 커밋 뒤에 이 일을 커밋**(그 전엔 `globals.css` 를 커밋하지 말 것 — 남의 줄이 같이 들어감), `git add` 는 파일 이름으로만, `.codex/` 는 커밋 금지.
- **R4 90일 넘은 미처리**: 홈 숫자에서 빠짐(ST3) — 목록 1년 보기에선 보여 숫자가 다를 수 있음(안내 줄로).
- **R5 달력 날수**: 금요일 접수 → 월요일 D+3. 영업일로 세기는 안 함(Q2).
- **R6 끝난 뒤 다시 열린 접수**: 예전 이유가 다시 보일 수 있음 — "12/08부터"로 구분, 사람이 지움(자동 지우기 없음 — ST10).
- **R7 메모에 이름·전화**: 상세에만, 로그 금지. **로그인 붙일 때 같이 막을 곳에 `app/itas/stallActions.ts` 추가**(CLAUDE.md 「ITAS」 절).
- **R8 홈 카드가 늘 주황일 수 있음**: 7일 이상이 하나라도 있으면 주황 — 의도. 시끄러우면 `STALE_DAYS` 한 줄로 14일(외부AS 와 기준이 달라짐).
- **R9 처리 상태 '대기' + CS 끝남**: 미처리가 아니라 칩·D+n 안 보임(사용자 2026-12-10 결정 그대로).
- **R10 has_work 인데 처리 줄이 없는 드문 줄**(열기 도중 실패): 목록과 홈 숫자가 하나 다를 수 있음 — 안 고침.
- **R11 CS 방문 이관(④⑤)과 헷갈림**: '방문 약속' 칩 = IT 가 직접 가거나 고객과 잡은 날. CS 방문 이관은 처리여부 '방문이관'(= 끝남)이라 칩이 안 보임. ④⑤ 를 만들 때 이관 표 `visit_date` 와 이 날짜를 잇는지는 그때 정함.

---

## 10. 하지 않을 것 (범위 밖)

- 외부AS이관 화면·파일 변경(이유 칩, 홈 외부AS 숫자) — ② 배포 뒤 필요하면 따로(Q3).
- 방문 약속을 통합 캘린더·네이버 일정으로 만들기, 약속 전날 카톡 알림.
- 이유를 CS 로 보내기·[붙일 값]·카톡 처리 보고·AI 안내에 넣기.
- 처리 상태를 칩에 따라 자동 '보류'로 바꾸기, 끝나면 이유 자동 지우기.
- 이유 바꾼 기록(이력) 남기기.
- 영업일(주말·공휴일 빼기) 계산.
- 목록 기본 기간(30일) 바꾸기, 숫자 카드 5번째 추가, 홈 카드 누르면 '7일 이상' 보기로 바로 열기(`?view=` 받기 — 나중 후보).
- 누적 'IT AS접수' 시트·CS 앱에서 '대기' 글을 읽어 칩을 저절로 채우기(세 곳 맞추기 뒤에 볼 후보).

---

## 11. 끝낼 때

- `lib/releases.ts` 맨 위(쉬운 말): "ITAS 목록에 접수 며칠째(D+n)와 멈춘 이유 칩 — 상세에서 '부품 대기·방문 약속' 등을 고르면 목록·홈에 보여요(CS 로는 안 가요). 홈 ITAS 카드에 '7일 이상 멈춤'."
- CLAUDE.md 「ITAS」 절에 묶음 한 개: 표 `it_itas_stall`(처리 표에 칸 안 더한 이유 — updated_at·push C4), 읽고 쓰는 파일 `stallStore.ts` 한 곳, 저장 = `stallActions.ts`(CS 보내기 0), 기준 `receipt_date`·n ≥ 7·홈 90일, 칩 상수 `stall.ts` 한 곳, 로그인 막을 곳.
- 설명서 `itas` 꼭지 + `updated` 날짜.
- 보고의 "이제 지워도 되는 것": 없음(새로 만든 바탕화면 파일·시트 탭 없음). "아직 안 되는 것": 외부AS이관 칩·홈 숫자(② 뒤), 방문 약속 캘린더 연결(안 함).
