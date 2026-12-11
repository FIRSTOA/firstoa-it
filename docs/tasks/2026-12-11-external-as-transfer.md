[기획실 도면우]

# 외부AS이관 — 복합기 백오피스 화면을 IT 웹앱에도 + 두 앱이 같은 기록을 봄 — 설계안 (2026-12-11)

작성: 기획실 도면우 · 상태: **사용자 답 받음(2026-12-11) · 복합기 창구 배포됨(f8a7a4d) — 아래 「복합기 창구 실제 모양」·「구현 작업 분해」로 우리 구현 시작 가능** · 코드 0줄 · 복합기 창구 호출: 팀장의 키 없는 GET 1번(401)

> **사용자 답(2026-12-11) — 이 블록이 아래 본문보다 우선**
> - **Q1 = 창구를 부탁(추천안 (가))** — 복합기 DB 에 직접 붙지 않음, 복합기 쪽이 열어 준 IT 창구로만 읽고 씀. CLAUDE.md 원칙을 이렇게 좁힘(새 절에 날짜와 같이).
> - **Q2 = IT 건만 고치기(추천)** — 복합기 건은 우리 화면에서 보기만, 지우기는 IT 가 만든 건만.
> - **Q3 = 다 보이기(추천 아님)** — 복합기 건 고객 담당자 이름·전화도 창구가 그대로 보냄(contactHidden 없음), IT 건 전화도 목록에 그대로. 사용자는 "우리 화면은 로그인이 없어 주소를 알면 누구나 봄"을 듣고 고름.
>   → §4-6 추천·§5-B 의 'team=mfp 연락처 null' 줄은 **무효**. 로그 응답·오류 문구엔 여전히 연락처 금지, **로그인 붙일 때 `/external-as` 를 꼭 같이 막을 곳**.
> - **Q4 = 전체 · 진행중** — 처음 보기는 팀 칩 [전체], 상태 진행중. 숫자 카드도 고른 팀 기준.
> - **사용자 = 두 앱 담당**("내가 백오피스 담당자야", "나는 IT웹앱도 만들고 백오피스도 만들고 있어") → 사용자가 §5 글을 **백오피스 저장소의 Claude** 에게 줘서 그쪽이 만듦(이 저장소에선 FIRSTOA/first-as-search 에 쓰지 않음 — §11 그대로). 창구 키 2개는 IT 쪽이 만들어 바탕화면 파일로 줌(§5-E 대신).
> - **E1~E3 = 추천대로**(사용자 2026-12-11 "외부AS 질문은 추천대로 해줘") — E1 '유지보수업체' 탭 **안 넣음** · E2 지우기는 **IT 가 만든 접수대기 건만**(그 뒤는 상태 '취소') · E3 쓰기 켤 때 복합기 운영 목록에 `OO상사 시험` **1건 넣어 확인 후 우리 화면에서 지움**. 아래 「열린 질문」은 답 받음.

## 복합기 창구 실제 모양 (f8a7a4d 읽음, 2026-12-11)

> **이 절이 §5(부탁 글)·§4-7(실패 처리)보다 우선.** §5 본문은 부탁할 때 보낸 글이라 그대로 둠.
> 읽은 것(복합기 저장소 — 읽기만, 쓰기·커밋 0): 커밋 f8a7a4d 의 `backoffice/api/export/external-as.ts`(읽기) · `backoffice/api/export/external-as/write.ts`(쓰기) · `backoffice/src/lib/externalAsExport.ts`(응답·본문, 순수) · `backoffice/src/lib/externalAsPure.ts`(값 정리, 순수) · `supabase/migrations/20261211000001_external_as_it_link.sql`(칸·함수·트리거) · `docs/external-as-export-guide.md`(안내 글) · 화면 `ExternalAsPage.tsx`·`externalAs.ts` 의 IT 연동 부분.
> 그쪽 코드·안내 글의 실제 업체 이름·사람 이름·배포 주소는 옮기지 않음(예시는 OO정보·OO상사·홍길동·A0001).

### 한 줄 결론
- 부탁한 A~D 가 **그대로** 만들어졌고 더 해 준 것도 있음(409 에 다른 칸 이름 `fields`, 읽기 물음표 검사 400, 복합기 화면 저장도 "바뀐 칸만 + 칸마다 본 값 비교", 복합기 화면이 팀·만든 곳을 못 바꾸게 막는 트리거). **복합기 쪽에 꼭 고쳐 달라고 할 것은 없음** — 우리가 아래 실제 모양에 맞추면 됨.
- 배포 확인(팀장, 키 없이 GET): 401 `unauthorized` → 창구는 "꺼짐(키 환경값 32자 미만·DB 연결값 없음)" 검사를 키 검사보다 **먼저** 하므로, **복합기 Vercel 에 읽기 키 환경값과 DB 연결값은 들어가 있음**.
  **SQL 두 개(표 `20261210000002` → 칸·함수 `20261211000001`)가 운영에 실행됐는지는 아직 모름** — 키를 실어 읽었을 때 200 이면 칸까지 됨, 503 `not_configured` 면 SQL 전(또는 키 환경값 없음 — 둘을 못 가름). 쓰기 함수 3개가 있는지는 **첫 쓰기 때만** 앎(없으면 쓰기 503 `not_configured`).

### A. 공통
| 항목 | 실제 |
|---|---|
| 주소 | 복합기 배포 주소 + `/api/export/external-as`(읽기 GET) · `/api/export/external-as/write`(쓰기 POST). 우리 쪽은 주소를 환경값 `MFP_EXTERNAL_AS_URL` 에만 둠(저장소·문서에 주소 글자 금지) |
| 머리 | `x-export-key`(복합기가 앞뒤 공백 떼고 sha256 고정 시간 비교). 쓰기는 + `content-type: application/json` |
| 복합기 환경값 | `IT_EXTERNAL_AS_READ_KEY` · `IT_EXTERNAL_AS_WRITE_KEY` — 32자 미만이면 그 창구 꺼짐, **쓰기 키 = 읽기 키면 쓰기 503**. 값은 우리 `MFP_EXTERNAL_AS_READ_KEY`·`MFP_EXTERNAL_AS_WRITE_KEY` 와 같아야 함 |
| 판 | 모든 응답(실패 포함)에 `schema: 'external-as/1'`. 칸 **더하기**는 1 그대로, 칸 빼기·뜻 바꾸기·**상태 이름 바꾸기/더하기** = `external-as/2` + IT 에 먼저 알림(안내 글 §5) |
| 응답 머리 | 전부 `Cache-Control: no-store`, CORS 없음, Vercel edge 함수 |
| 실패 본문 | `{ ok:false, schema, code, message, field?, fields?, current? }` — `message` 는 복합기 글 → **우리는 code 만 읽고 글은 버림**(ITAS 창구 C10 과 같게) |
| 복합기 로그 | `[external-as-export]`·`[external-as-write]` 상태·action·code·ms 만(키·이름·거래처·연락처·본문 없음) |

### B. 읽기 `GET /api/export/external-as`
- 물음표: `team=it|mfp|all`(기본 all, 대소문자 무시) · `id=<uuid>`(한 줄만). **틀린 값이면 400 `bad_request` + `field`('team' 또는 'id')** — 설계에 없던 것.
- **없는 id 는 404 가 아니라 200 + `count:0`, `rows:[]`** — 우리는 "지워졌거나 없는 건"으로 봄.
- 재사용(캐시) 없음, 1000줄씩 끝까지(10만 줄 상한), 순서 = 요청일 최근 → 번호 큰 것.
- 200: `{ ok:true, schema, readAt, count, rows }` — `readAt` = 복합기 서버 시각 ISO(`…Z`).
- 실패: 401 `unauthorized` · 405 `method_not_allowed`(Allow GET) · 400 `bad_request` · **503 `not_configured` = 키 환경값 없음 또는 SQL 전(표·칸 없음)** · 503 `db_unavailable`(Retry-After 60) · 500 `internal`. 읽기엔 429 없음.

**rows 한 줄 (35칸, 칸 이름을 적어 옮겨 담음 — 펼치기 없음)**

| 칸 | 종류 | 뜻·주의 |
|---|---|---|
| `id` | uuid 글자 | 줄 열쇠(쓰기 id) |
| `transferNo` | 숫자 또는 null | 화면 번호 **X-n**(복합기 DB 가 매김) |
| `team` | `'mfp'`·`'it'` | 어느 팀 건. **모르는 값은 복합기가 'mfp' 로 바꿔 보냄** → 우리 화면엔 보기만이라 안전 |
| `createdVia` | `'backoffice'`·`'it'` | 어디서 만들었나(모르는 값 → 'backoffice'). 지우기 근거 |
| `sheetNo` | 글자 또는 null | 시트에서 옮겨 온 건의 '순' |
| `vendorName` · `requesterName` · `receiverName` · `requestDept` · `requestType` | 글자 또는 null | 유지보수업체·퍼스트 요청자·접수자·요청부서·요청품목 |
| `requestDate` | `'YYYY-MM-DD'` 또는 null | 요청일(DB 는 not null) |
| `symptom` | 글자 또는 null | 증상 — DB 값이 빈 글 `''` 이면 null 로 옴 |
| `customerName` · `modelName` · `serialNumber` · `assetNumber` | 글자 또는 null | 거래처·모델·S/N·자산번호(대문자) |
| `machineLinked` | 참·거짓 | 복합기 기기 표와 이어졌나(id 는 안 옴) |
| `contactName` · `contactPhone` | 글자 또는 null | 고객 담당자·연락처 — **두 팀 건 모두 옴**(Q3) |
| `status` | 글자 또는 null | DB check 로 5개만: `접수대기`·`접수완료`·`처리중`·`완료`·`취소`(창구는 다시 검사 안 함 — 우리가 검사) |
| `sentDate` · `doneDate` | `'YYYY-MM-DD'` 또는 null | 업체 접수일·처리일 |
| `checkerName` · `checkerDept` · `resultNote` | 글자 또는 null | 체크자·체크부서·특이사항 |
| `happyCallDone` · `ecountEntered` · `taxInvoiceDone` | 참·거짓 | 해피콜·이카운트·세금계산서 |
| `happyCallNote` · `memo` | 글자 또는 null | |
| `handledByName` | 글자 또는 null | 등록한 사람(IT 등록이면 우리가 보낸 `by`) |
| `updatedByName` · `updatedVia` | 글자 / `'backoffice'`·`'it'`·null | 마지막으로 고친 사람·곳. 등록만 하고 안 고친 건 null. 복합기 화면 저장은 트리거가 그쪽 직원 이름 + 'backoffice' |
| `createdAt` · `updatedAt` | DB 시각 글자 그대로 | 꼴 예 `2026-12-11T01:00:00.123456+00:00`(UTC·**마이크로초**) — **JS Date 로 바꾸지 말고 글자 그대로 들고 있다가 지우기 `expectUpdatedAt` 에 그대로** |

- 빈 값은 전부 null(`''` 은 안 옴). 안 오는 칸: `created_by` · `vendor_code` · `machine_serial_id` · `client_key`.

### C. 쓰기 `POST /api/export/external-as/write`
- 검사 순서: 405 → 503 꺼짐 → 401 → **429(인스턴스당 1분 60번, `Retry-After` 초)** → 본문 16KB(바이트) → JSON → 본문 검사(400 + `field`) → DB 함수(RPC).
- 공통 칸: `by` 1~20자(제어 문자 → 공백, 앞뒤 공백 뗌).
- `set` 에 받는 칸 24개(snake_case — **읽기 rows 는 camelCase 라 이름이 다름**): `vendor_name` `request_date` `requester_name` `receiver_name` `request_dept` `request_type` `symptom` `customer_name` `model_name` `serial_number` `asset_number` `contact_name` `contact_phone` `status` `sent_date` `done_date` `checker_name` `checker_dept` `result_note` `happy_call_done` `happy_call_note` `ecount_entered` `tax_invoice_done` `memo`. 그 밖 칸 → 400 `field`=그 칸 이름(`handled_by_name` 도 못 고침).
- 값 정리(복합기 화면 `clean()` 과 같은 함수 `xaCleanItValue`): 참거짓 3칸은 true/false 만 · 그 밖은 글자 또는 null · 여러 줄 4칸(symptom·result_note·happy_call_note·memo)은 `\r\n`→`\n`, 줄바꿈·탭 빼고 제어 문자 지움, **2000자** · 나머지는 제어 문자 → 공백, **200자** · 앞뒤 공백 뗌 · 빈 글 → null · 자산번호 대문자 · 상태 5개만 · 날짜 3칸 `YYYY-MM-DD` + 실제 있는 날짜 · **symptom·customer_name·status·request_date 는 null·빈 글 불가(400)**.

| 동작 | 본문 | 실제 규칙 |
|---|---|---|
| 등록 | `{ action:'create', clientKey(1~100자), by, set }` | set 에 symptom·customer_name 필수. 없으면 request_date = 한국 오늘, status = 접수대기, 참거짓 = false. team·created_via = 'it', handled_by_name = by, 기기 연결·시트 순번·업체 코드·created_by 비움. **같은 clientKey 가 이미 있으면 그 줄을 200 + `duplicate:true`, 이번 set 은 무시**(같은 순간 두 번이어도 unique 로 한 줄) |
| 고치기 | `{ action:'update', id, by, set(1칸 이상), before }` | set 칸마다 before 필수(없으면 400 `field:'before.<칸>'`), before 값 = null·글자·참거짓, 5000자까지, **before 는 정리하지 않고 그대로 비교**. 줄 잠금 → 없음 404 `not_found` → **team ≠ 'it' 이면 403 `not_ours`** → 칸마다 `NULLIF(지금 값 글자,'')` 과 `NULLIF(before 글자,'')` 비교(빈 글 = null 같게, 그 밖은 앞뒤 공백·대소문자까지 글자 그대로) → **하나라도 다르면 아무것도 안 쓰고 409 `conflict` + `current`(rows 한 줄, camelCase) + `fields`(다른 칸 이름 — snake_case)**. 쓰면 updated_by_name = by, updated_via = 'it', updated_at 은 트리거가 새로. set 에 없는 칸은 그대로. **상태를 바꿔도 업체 접수일·처리일·체크자를 자동으로 안 채움** |
| 지우기 | `{ action:'delete', id, by, expectUpdatedAt(64자까지, 시각 꼴) }` | 없음 404 → **created_via ≠ 'it' 이면 403** → updated_at ≠ expectUpdatedAt(timestamptz 로 비교) 이면 409 + `fields:['updatedAt']` + current. **진짜 삭제(DELETE)** — 복합기 쪽에 흔적이 안 남음(by 는 검사만 하고 어디에도 안 적힘). 성공 row = 지우기 직전 줄 |

- 성공 200: `{ ok:true, schema, action, row, duplicate(등록만) }` — row 는 읽기 rows 한 줄과 **같은 함수**.
- 실패: 400 `bad_request`(+`field` — DB 검사에 걸리면 `field:''`) · 401 · 403 `not_ours` · 404 `not_found` · 405(Allow POST) · 409 `conflict` · 429 `rate_limited` · 503 `not_configured`(키 없음·두 키 같음·**쓰기 함수 없음 = SQL 전**) · 503 `db_unavailable`(Retry-After 60) · 500 `internal`.
- **주의**: 쓰기 503 `db_unavailable`·500 은 "DB 가 거절해 되돌림"일 수도, "DB 는 썼는데 복합기 함수가 답을 못 받음(연결 끊김)"일 수도 있음 → 우리에겐 **모름(uncertain)**.

### D. 복합기 화면(참고 — 우리가 맞출 것 아님)
- 팀 고르기 = 칩이 아니라 선택칸 [팀 전체 · 복합기 · IT](기본 전체 — 1280 에서 칩 줄이 넘쳐서), 줄마다 무채색 `IT` 표시, 수정 창 아래 "등록 · 마지막 수정 (곳)".
- 복합기 저장(창·표의 상태·체크 모두) = **바뀐 칸만 + 칸마다 창을 열 때 값과 지금 값 비교**(다르면 안 쓰고 새 값으로 창을 다시 엶) → 설계 §10 위험 3("복합기 저장이 IT 가 고친 칸을 되돌림")은 **없어짐**.
- 복합기는 IT 건도 고칠 수 있음(마지막 수정 = 그쪽 이름·'백오피스'), 지우기는 그쪽 관리자만. 복합기 화면에서 만든 새 건은 트리거가 늘 복합기 팀으로 고정(그쪽에서 IT 건을 만들 수 없음).
- 새로 생긴 **유지보수업체 탭**(구글시트 업체 목록을 브라우저에서 바로 읽음, 업체 이름 추천에도 씀) — 우리 설계에 없던 것 → 아래 열린 질문 E1.

### E. 대조표 — 우리 §5 → 실제
| # | 항목 | 다름: 우리 설계 → 실제 | 처리 |
|---|---|---|---|
| 1 | 칸 5개·색인·함수 3개·service_role 만 | 같음 (+ 복합기 화면용 트리거) | — |
| 2 | 읽기 `team`·`id` | 같음 → + 틀린 값 400 `field`, 없는 id 는 200 `count:0` | **우리가 맞춤**: count 0 = "지워졌거나 없음" |
| 3 | 503 `not_configured` | "키 환경값 없음" → "키 없음 **또는 SQL 전**" | **우리가 맞춤**: 띠 글 "복합기 창구가 아직 준비 안 됨(키 또는 SQL)" · (선택 부탁) 이유 칸 |
| 4 | rows 칸 | 같은 이름 35칸 → 모르는 team·createdVia 는 'mfp'·'backoffice' 로 바뀌어 옴 | 맞춤: 우리 화면엔 보기만 |
| 5 | 연락처 | Q3 대로 두 팀 다 | — |
| 6 | 시각 | "DB 문자열 그대로" 같음 → 꼴은 ISO `+00:00`·마이크로초 | **맞춤**: 글자 그대로 보관·전달 |
| 7 | 두 키 같으면 503 | 같음 | 우리 두 환경값이 다른지 첫 진단으로 확인 |
| 8 | 16KB·1분 60번 | 같음(인스턴스당, Retry-After 초) | 맞춤: 429 는 자동 재시도 없이 "잠시 뒤" |
| 9 | 등록 clientKey | 같음 + 기본값(한국 오늘·접수대기·false) | 맞춤: 창 열 때 uuid, 성공 전까지 같은 값 |
| 10 | 고치기 before | 같음 → 비교 = 빈 글·null 같게, 그 밖 글자 그대로, before 는 정리 안 함 | **맞춤**: before = 읽은 값 그대로(정리하지 말 것) |
| 11 | 409 | `current` → `current` + `fields`(snake_case, 지우기는 `'updatedAt'`) | 맞춤: 칸 이름표로 바꿔 보여 줌 |
| 12 | 자동 날짜·체크자 | 우리가 계산(§4-3) → 실제도 창구가 안 채움 | 같음 — 우리 서버가 한국 날짜로 |
| 13 | 지우기 | 같음 → 진짜 삭제, 복합기에 흔적 0 | 열린 질문 E2 |
| 14 | 400 field | 칸 이름 → + DB 검사 걸림이면 `''` | 맞춤 |
| 15 | 쓰기 503·500 | "안 씀"으로 읽힘 → 실제는 모름일 수 있음 | **맞춤**: uncertain(다시 읽어 확인) |
| 16 | §5-D 바뀐 칸만 저장 | (선택 부탁) → 해 줌 | 위험 3 없어짐 |
| 17 | 키 전달 | IT 가 만든 키를 같은 이름으로 넣음 | 읽기 키는 들어감(401 로 확인), 쓰기 키는 첫 진단으로 |
| 18 | 유지보수업체 탭 | 설계 밖 | E1 |

- **복합기 쪽에 부탁할 것 — 꼭: 없음.** 선택 1개: 503 `not_configured` 에 이유 칸(`reason:'key'|'sql'`)을 **더하기**(칸 더하기라 external-as/1 그대로) — 첫 연결 때 SQL 실행 여부를 바로 알 수 있게. 사용자가 백오피스 담당이라 SQL 실행 여부를 직접 확인할 수 있으면 안 해도 됨.
- **확인만(하실 일)**: 복합기 운영 DB 에 SQL 두 개를 순서대로(표 → 칸·함수) 실행했는지.

---

## 구현 작업 분해 (실제 모양 반영, 2026-12-11 — §6·§8·§9 보다 우선)

크기: **큼**(새 화면 하나 + 다른 팀 DB 에 쓰는 길). 작은 일 아님 — 디자인실·개발실 2명·검사실.

### 결정 K1~K18
- **K1 우리 SQL 없음.** 사본 없음 + §6 ② 기록 표(42번 예정)도 **안 만듦** — 고친 사람·곳은 복합기 줄에 남음(handledByName·updatedByName·updatedVia), 남는 빈틈은 "지운 기록" 하나 → E2 로 지우기 범위를 좁혀 막음. 나중에 필요해지면 그때 따로(db-schema·sql-review).
- **K2 환경값 세 개를 읽는 파일 = `lib/externalAs/window.ts` 하나**(`import 'server-only'`). 쓰기 키는 그 안의 쓰기 함수에서만. 브라우저로 키·주소·복합기 오류 글이 가지 않음. `'use client'` 파일은 window.ts 를 import 하지 않음(서버 액션만 부름).
- **K3 주소 검사**(ITAS `checkedBase` 를 본뜸 — import 안 함): 앞뒤 공백 뗌 → `new URL` → https · 사용자/비밀번호/포트/`?`/`#` 없음 · 호스트가 `.vercel.app` 으로 끝남 · 경로가 `''`·`'/'`·**정확히 `/api/export/external-as`**(환경값을 읽기 주소 전체로 넣었을 때 — 떼어 냄) 중 하나. 아니면 **키를 싣기 전에** `no_config`(부르지 않음). 호스트 글자는 코드에 두지 않음(복합기가 다른 주소로 옮기면 이 검사 한 줄만).
- **K4 부르기**: `redirect:'error'` · `cache:'no-store'` · 시간 한도 목록 10초 · 한 건 8초 · 쓰기 15초 · 응답 8MB 넘으면 bad_shape · 키는 trim 해서 머리에. 로그 `[external-as]` + 무엇·HTTP·code·건수·ms 만(이름·거래처·연락처·키·주소·복합기 message·err.message 금지).
- **K5 응답 읽기 = 순수 `lib/externalAs/parse.ts`**: `schema !== 'external-as/1'` 이면 목록을 하나도 안 씀(빨강 "복합기 창구 판이 바뀌었어요 — 개발 담당에게"). 줄은 칸 이름을 적어 하나씩(펼치기 금지), id 없음·종류 틀린 줄은 빼고 수만 셈(주황 "n줄은 모양이 달라 뺐어요"). status 가 5개 밖이면 그 줄은 보기만·상태 고르기 없음·숫자 카드에 안 셈.
- **K6 쓰기 스위치 `EXTERNAL_AS_WRITE_ENABLED = false`**(`lib/externalAs/config.ts`) — false 면 쓰기 서버 액션이 창구를 부르지 않고 `write_off`, 화면은 쓰기 단추를 숨기고 "지금은 보기만" 한 줄. **켜는 커밋 = 사용자 승인 + integration-rules + 첫 시험 1건(E3).** 비상 끄기 = 이 한 줄 false.
- **K7 막는 곳**: 우리 서버는 고치기 전에 미리 읽어 팀을 확인하지 않음(부르기 2번 → 1번). 근거 = 복합기 함수가 **줄 잠금 안에서** team(고치기)·created_via(지우기)를 확인하는 403. 화면은 IT 줄에만 단추. 서버 액션은 먼저 `by` 1~20자 · id uuid · 칸 이름 24개 안 · 값 정리(복합기와 같은 규칙)를 검사해 400 을 미리 막음.
- **K8 바뀐 칸만**: 창을 연 때 본 줄(rows 한 줄)과 지금 칸 값을 **정리한 값끼리** 비교해 다른 칸만 `set`, `before` = 본 줄 그 칸의 **원래 값 그대로**(정리하지 않음). set 이 비면 부르지 않음("바뀐 게 없어요"). 창이 열린 동안 자동 새로 고침이 와도 창의 '본 값'은 바꾸지 않음.
- **K9 자동 칸**(복합기 `xaStatusPatch` + 화면 규칙 그대로): 상태 → 접수완료·처리중이고 업체 접수일이 비면 오늘 / 완료이고 처리일이 비면 오늘 / 완료이고 체크자가 비면 `by`. 창 저장에서도 상태가 완료인데 처리일이 비면 오늘. **오늘 = 서버가 한국 날짜로**(브라우저 날짜 안 믿음). 자동으로 넣는 칸도 before(본 값 — 보통 null)를 같이.
- **K10 결과 반영**: 성공 = 응답 `row` 로 그 줄만 바꿈(목록 다시 읽기 없음) · 등록 = 맨 위에 넣음 · 지우기 = 뺌. 409 = `current` 로 그 줄을 바꾸고 다른 칸 이름표 + "누가·어디서"(updatedByName·updatedVia) + [새 값으로 다시 열기](내가 적은 글은 창 안에 보여 줘 옮겨 적을 수 있게). 403 = "복합기 건은 복합기 앱에서 고쳐요". 404·count 0 = 목록에서 빼고 "지워졌어요". 429 = "잠시 뒤 다시". 400 = 칸 이름표 + "값을 확인해 주세요". **모름**(시간 초과·끊김·쓰기 503 db_unavailable·500) = "저장됐는지 몰라요" + [다시 읽어 확인](한 건 읽기 1번) — 등록만 [같은 내용 다시 보내기](같은 clientKey → 두 번 안 생김), 고치기·지우기·등록 모두 **자동 재시도 0**.
- **K11 clientKey** = 창을 열 때 `crypto.randomUUID()`, 성공(또는 duplicate) 뒤 창 닫고 버림, 실패·모름이면 창 안에 그대로 둠. 서버는 uuid 꼴만 받음.
- **K12 IT 등록 기본값**: 요청부서 `IT`, 요청일 오늘, 상태 접수대기, 퍼스트 요청자·접수자는 비움. 이름(`by`) = 브라우저에 기억한 값(없으면 먼저 적게). '등록한 사람'은 등록 뒤 못 고침(창구가 안 받음 — 보기만).
- **K13 지우기** = E2 답대로(추천: IT 가 만든 건 + 접수대기만) + 확인 칸에 `삭제` + 이름 + `expectUpdatedAt` = 그 줄 `updatedAt` 글자 그대로. 범위 판정은 순수 `rules.canDelete` 한 곳(화면·서버 같이 씀).
- **K14 읽기 빈도**: 열 때 1번 · [다시 읽기] · `useAttentivePolling` **5분**(자주 안 바뀌고 쓰기 뒤엔 응답 줄로 바로 고치므로 §4-8 의 3분 → 5분) — `setInterval` 금지. 서버 캐시 없음. 쓰기가 진행 중이면 자동 새로 고침 차례는 건너뜀.
- **K15 처음 보기(Q4)**: 팀 [전체] · 상태 진행중. 숫자 카드 5개 = 고른 팀·업체 기준(복합기와 같은 계산 — 진행중(업체 접수 전 n) · 7일 이상 지연(진행중만) · 해피콜 대기 · 청구 대기 · 이번 달 요청(전체 n)). 팀 고르기는 칩이 기본, 1280 에서 안 들어가면 디자인실 판단으로 복합기처럼 선택칸. 우리가 새로 등록했는데 [복합기]를 보는 중이면 [전체]로.
- **K16 기기 찾기**(②) = 누를 때만: 자산번호 → `findAssetsInSheets`(batchGet 1회) 모델명·S/N, 자산번호·S/N → `lookupRental`(works → 사본) 거래처. **빈 칸만** 채움, 시트·works 쓰기 0, 못 읽은 탭이 있으면 "모름"(없음 아님).
- **K17 첫 연결 진단 `diagExternalAs`**(⋯ 메뉴, 사람이 누를 때만): 읽기 `GET ?team=it` → HTTP·code·건수·칸 이름·종류만(값 없음, 전체 건수는 `team=all` 한 번 더) · 쓰기 `POST {}` → **400 `field:'action'` 이면 쓰기 키 맞음**(복합기가 본문 검사를 DB 함수 전에 해서 아무것도 안 씀 — ITAS R2 진단과 같은 방식, 스위치와 상관없이 이 빈 본문만) · 주소 꼴(원점만/읽기 주소 전체)도 글자 없이 종류만.
- **K18 라우트 대신 서버 액션**(같은 사이트 확인은 Next 가 함, revalidatePath 없음). 알고 감: 서버 액션은 한 화면에서 줄을 서므로 목록 읽기(최대 10초) 중에 누른 저장이 그만큼 기다릴 수 있음.

### 파일 (새 / 고침)
| 파일 | 새/고침 | 내용 | 담당 |
|---|---|---|---|
| `lib/externalAs/types.ts` | 새 | rows 한 줄 타입(camelCase 35칸), 상태 5개, 쓰기 칸 24개(snake_case)·칸↔이름표, code 목록, 액션 결과 타입 | 개발 A — **맨 먼저**(다른 사람이 이것을 봄) |
| `lib/externalAs/config.ts` | 새 | `EXTERNAL_AS_WRITE_ENABLED=false`, 시간 한도, 5분, schema 글자, 지연 7일 | 개발 A |
| `lib/externalAs/rules.ts` | 새(순수) | 경과·지연·진행중·해피콜/청구 대기·숫자 카드·거르기·검색, 값 정리(복합기 `xaCleanItValue` 와 같은 답), 바뀐 칸 계산(K8), 자동 칸(K9), `canDelete`(K13), 한국 오늘 | 개발 A |
| `lib/externalAs/parse.ts` | 새(순수) | 응답 읽기(K5), 진단 모양(칸 이름·종류·건수) | 개발 A |
| `lib/externalAs/window.ts` | 새(server-only) | K2~K4 — `fetchList`·`fetchOne`·(②)`postWrite`·`diagWindow` | 개발 A |
| `app/external-as/actions.ts` | 새 | ① `loadExternalAs`·`getExternalAsOne`·`diagExternalAs` ② `createExternalAs`·`updateExternalAs`·`setExternalAsStatus`·`toggleExternalAsCheck`·`deleteExternalAs`·`lookupExternalAsDevice` | 개발 A |
| `app/external-as/page.tsx` | 새 | Shell(activeMenu '외부AS이관') + 화면 — page 에서 창구·시트 안 읽음 | 개발 B |
| `components/externalAs/ExternalAsPage.tsx` | 새(client) | 상태·거르기·결과 띠·창 열고 닫기·액션 연결 | 개발 B |
| `components/externalAs/useExternalAs.ts` | 새(client) | 읽기·다시 읽기·5분 폴링·줄 바꿔 끼우기(K10) | 개발 B |
| `components/externalAs/ExternalAsKpis.tsx` · `ExternalAsFilters.tsx` · `ExternalAsTable.tsx` | 새(보여 주기만, props) | 숫자 카드 5개 · 팀/상태 칩·업체 고르기·검색(`MobileFilterRows`) · 표 10칸 + 팀 표시(`m-cards` + `data-m`) | 디자인실 |
| (②) `components/externalAs/ExternalAsForm.tsx` · `ExternalAsDeleteDialog.tsx` | 새(보여 주기만) | 등록·수정 창(핸드폰 아래 시트, 입력칸 16px, [진행·완료로] 바로가기), 409·모름·403 안내 자리, 삭제 확인 | 디자인실 |
| `app/globals.css` | 고침 | `.xa-*` — PC 는 핸드폰 블록 앞, 핸드폰은 블록 끝 | 디자인실(pull 직후, 같은 날 globals.css 다른 작업 없을 때) |
| `components/Shell.tsx` | 고침 | `SIDEBAR_SECTIONS` ITAS 묶음에 `{ label:'외부AS이관', href:'/external-as' }`, `tabForPath` 에 `/external-as` → 'ITAS' | 개발 B |
| `lib/manual/docs/externalAs.ts` · `lib/manual/index.ts` | 새 · 고침 | 설명서 하나(key `external-as`, group `itas`, 첫 줄 "유지보수업체에 넘긴 고객 AS — ITAS 접수와 다른 기능"), index 에 import·ALL·ORDER('itas' 다음) | 개발 B |
| `lib/releases.ts` · `CLAUDE.md`(외부AS이관 절) | 고침 | 사람이 알 변화 / "설계만" → 단계·K 요약·로그인 때 막을 곳 | 개발 B(마지막에, pull 직후) |

- 겹침 없음: 개발 A = `lib/externalAs/*`·`app/external-as/actions.ts` / 디자인실 = 보여 주기 컴포넌트 5개·CSS / 개발 B = page·컨테이너·hook·메뉴·설명서·releases·CLAUDE.md. 개발 B 는 디자인실 컴포넌트를 import 만(고치지 않음 — 필요하면 디자인실에 부탁).
- 개발자 수: **2명**(A 서버·규칙, B 화면 연결·메뉴·설명서). ①②가 같은 나눔.

### 단계와 순서
| 단계 | 하는 것 | 담당 순서 | 끝 조건 |
|---|---|---|---|
| ① 읽기만 | 목록·숫자 카드·거르기·핸드폰 카드·진단, 쓰기 코드 0 | 개발 A types → (디자인실 ∥ 개발 B ∥ 개발 A 나머지) → qa-checker → deploy-check → 푸시 | 배포 화면에서 진단 = 읽기 200(SQL 칸까지 됨)·쓰기 400 `action`(쓰기 키 맞음), 1920·1280·390 확인 |
| ② 쓰기(스위치 꺼짐) | 등록·수정·상태·체크·지우기·기기 찾기 | integration-rules(구현 **전** 기준) → 디자인실 ∥ 개발 A ∥ 개발 B → qa-checker → integration-rules(구현 **후** — 실패면 그 코드 푸시 안 함) → deploy-check → 푸시 | 스위치 false 에서 쓰기 POST 0 |
| ③ 켜기 | `EXTERNAL_AS_WRITE_ENABLED = true` 한 줄 | 사용자 승인(E3) → integration-rules → 첫 시험 1건(E3 순서) → 이상 없으면 그대로 | 복합기 화면에 같은 X-n, 시험 줄 지움 |

- **db-schema·sql-review: 부르지 않음**(우리 SQL 없음 — K1).
- **qa-checker 할 일**: tsc·`npm run build` · `rules.ts` 가 복합기 `xaDays`·`xaLate`·`xaStatusPatch`(+완료 체크자)·`xaCleanItValue` 와 같은 답인지 Node 비교(가짜 자료, 저장소 밖 스크립트 — 복합기 파일은 로컬 사본을 **읽기만**) · `parse.ts` 를 가짜 응답(200·각 code·schema 2·모양 틀린 줄)으로 · `MFP_EXTERNAL_AS_` 가 window.ts 밖에 없는지 grep · 주소·호스트·실제 업체/사람 이름이 코드·설명서·커밋에 없는지 · 'use client' 파일이 server 파일을 import 안 하는지 · 스위치 false 에서 쓰기 POST 0 · 로그에 이름·연락처 없음 · 1920·1280·390(배포 화면 Playwright, 스크린숏은 확인 뒤 지움 — 고객 이름·전화가 보임).
- **integration-rules 기준(②)**: K6~K13 + "쓰기 한 길(postWrite 한 곳)·바뀐 칸만·before 원래 값·clientKey·모름 = 다시 읽어 확인·자동 재시도 0·로그 code 만".

### 로그인 붙일 때 같이 막을 곳
`/external-as` 화면 · `app/external-as/actions.ts` **전부**(`loadExternalAs`·`getExternalAsOne` — 두 팀 연락처가 나감 · 쓰기·지우기 · `lookupExternalAsDevice` — 자산번호·거래처 · `diagExternalAs`).

### 열린 질문 (사용자에게 — 추천안 먼저) — **2026-12-11 답: 셋 다 추천대로**(맨 위 사용자 답 블록)
- **E1. 복합기 화면에 새로 생긴 '유지보수업체' 탭(업체 목록을 구글시트에서 바로 읽어 보여 줌)도 우리 화면에 넣을까요?**
  추천: **안 넣어요.** 그 시트 주소를 공개 저장소에 둘 수 없고, "시트는 임시 방편 — 새 흐름을 늘리지 않기"로 정했어요. 등록 창의 업체 이름 추천은 목록에 이미 있는 업체 이름으로 해요. (꼭 필요하면 나중에 복합기 창구에 업체 목록을 더해 달라고 하는 게 맞아요.)
- **E2. 우리 화면에서 '지우기'는 어디까지 할까요?**
  추천: **IT 가 만든 건 중 아직 업체에 안 넘긴 것(접수대기)만 지우고, 넘긴 뒤에는 상태를 '취소'로 바꿔요.** 지우면 복합기 쪽에도 흔적이 하나도 안 남고, 우리 화면은 로그인이 없어 누가 지웠는지 알 수 없어서예요(잘못 만든 건 정리용).
  대안: IT 가 만든 건이면 언제든 지움(복합기 관리자처럼).
- **E3. 저장 기능을 켤 때 복합기 운영 목록에 시험 1건을 넣어 봐도 될까요?**
  추천: **네.** 거래처 `OO상사 시험`으로 1건 등록 → 복합기 화면에 같은 X-번호로 보이는지 → 상태 하나 바꿔 보기 → 우리 화면에서 지움(접수대기라 지울 수 있음). 몇 분 동안 복합기 화면에 시험 줄이 보이고, X-번호 하나가 비게 돼요.

### 하실 일
1. 복합기 운영 DB 에 SQL 두 개를 **순서대로**(표 `20261210000002` → 칸·함수 `20261211000001`) 실행했는지 백오피스 쪽에서 확인(안 했으면 백오피스 PC 에서 실행).
2. E1~E3 답(답이 없으면 추천안으로).
3. 우리 Vercel 환경값 세 개는 이미 있음 — **더 넣거나 바꿀 것 없음**(두 쓰기·읽기 키 값이 서로 다른지·주소 꼴은 ① 진단이 글자 없이 알려 줌).

### 위험 (실제 모양을 보고 바뀐 것)
1. 로그인 없음 — 그대로(주소를 알면 두 팀 연락처를 보고 IT 건을 고칠 수 있음). 근본은 로그인.
2. ~~복합기 저장이 IT 가 고친 칸을 되돌림~~ → 없어짐(복합기도 바뀐 칸만 + 비교). 대신 복합기가 IT 건을 고치는 일이 있으니 우리 창에서 409 가 날 수 있음 — K10 으로 안내.
3. 지우기는 진짜 삭제·흔적 0 → E2.
4. 쓰기 503·500 은 모름 → K10(다시 읽어 확인, 등록은 clientKey 로 중복 없음).
5. 복합기 쪽 시험은 가짜 DB 에서 84개 통과라고 적혀 있으나 **운영 첫 연결 전엔 모름** — 특히 쓰기 함수의 "service_role 만" 검사가 운영 열쇠 종류에서 통과하는지(계속 503 `db_unavailable` 이면 복합기 쪽 확인). ③ 첫 시험에서 봄.
6. 전송량 — 목록 통째 읽기. 복합기 Supabase 가 같은 조직(월 한도 같이 씀)이면 우리 몫에 들어감 → 5분·손댈 때만. ① 진단 건수가 2,000 을 넘으면 `since`(바뀐 것만) 를 복합기에 부탁.
7. 서버 액션 줄 서기 — 읽기 10초 동안 저장이 기다릴 수 있음(K18).
8. 이름 헷갈림 — ITAS '이관'(CS 방문)과 다른 기능, 설명서 첫 줄에 분명히.

### 하지 않을 것 (실제 모양 반영 — §11 에 더함)
- 우리 DB 기록 표(§6 ②) — K1.
- 유지보수업체 탭·구글시트 업체 목록 읽기 — E1 추천.
- 복합기 쪽 창구·SQL·화면 고치기, 복합기 저장소에 쓰기(필요하면 사용자가 백오피스 PC 에서).
- 홈 카드 "외부AS 지연 n"·ITAS 'A/S이관' 연결 — §9 ③ 그대로 따로.

---

사용자 요청(그대로): "복합기웹앱에서 외부AS이관을 우리 IT웹앱에도 그대로 만들어주고 데이터도 서로 연동되게해줘 우리가 작성한것도 복합기에 보이고 복합기에 작성한것도 우리가 보일수있게 똑같이 만들어"
근거: 복합기 저장소(FIRSTOA/first-as-search, main — **읽기만**) 커밋 571ab6c(12-10 처음 만듦)·457b438(경과 '-' 고침), 파일 `supabase/migrations/20261210000002_external_as_transfers.sql` · `backoffice/src/lib/externalAs.ts` · `backoffice/src/pages/ExternalAsPage.tsx` · `backoffice/src/features/external_as/externalAs.css` · `backoffice/src/lib/navigation.ts` · 그쪽 CLAUDE.md '외부AS이관' 절 · 그쪽 영업웹 창구 `backoffice/api/export/machine-stock*.ts`(선례).
크기: **큼** — 다른 팀 DB 에 쓰는 일 + **복합기 쪽 작업이 먼저 있어야 시작 가능** + 우리 화면 새로 하나.

> **원칙이 바뀌는 갈림길(사용자 결정 필요 — Q1)**
> 지금까지 CLAUDE.md 규칙: "원본 백오피스 Supabase·Edge Function 은 쓰지 않고 건드리지 않음"(출고 준비 절), "복합기 백오피스 반출 보고를 IT 에 맞춰 옮김(그쪽 표·코드는 안 씀·안 건드림)"(반출 절).
> 이번 요청은 **두 앱이 같은 기록을 읽고 쓰는 것**이라 이 규칙을 그대로 지키면 할 수 없음.
> 추천안은 규칙을 **"복합기 DB 에 직접 붙지 않음 — 복합기 쪽이 열어 준 창구로만 읽고 씀"**으로 좁혀 고치는 것(CS 앱 ITAS 창구와 같은 방식). 답을 받으면 CLAUDE.md 새 절에 날짜와 같이 적음.

---

## 0. 한눈에

| | 내용 |
|---|---|
| 추천 연동 | **(가) 복합기 표 하나가 원본** — 복합기 쪽이 "IT 창구"(읽기·쓰기 주소 2개 + 키)를 열어 주고, 우리 서버가 키로 부름. **우리 DB 엔 사본 없음** → 두 화면이 늘 같은 줄·같은 번호(X-n) |
| 복합기 쪽이 할 일 | 표에 칸 5개 + 쓰기 함수 3개, 창구 2개(읽기·쓰기), 화면에 'IT' 표시·팀 칩, 키 2개 전달(§5 부탁 글 그대로 전달) |
| 우리가 할 일 | ① 화면 + 읽기만 → ② 등록·수정·삭제 → ③ 덤(홈 카드·ITAS 연결) |
| 우리 새 SQL | ① 없음 · ② 기록 표 하나(선택 — 순서표 **42번 예정**, 만들 때 pull 뒤 마지막 번호 +1 다시 확인) |
| 새 환경값(이름만) | 우리 Vercel: `MFP_EXTERNAL_AS_URL` · `MFP_EXTERNAL_AS_READ_KEY` · `MFP_EXTERNAL_AS_WRITE_KEY` / 복합기 Vercel: `IT_EXTERNAL_AS_READ_KEY` · `IT_EXTERNAL_AS_WRITE_KEY` |

---

## 1. 목표 · 쓰는 사람

- 한 줄 목표: 유지보수업체에 넘긴 고객 AS 를 **복합기 백오피스와 IT 웹앱이 같은 목록으로** 접수 → 처리 → 해피콜 → 청구까지 따라감. IT 가 적은 건은 복합기 화면에, 복합기가 적은 건은 IT 화면에 보임.
- 쓰는 사람: IT팀원 PC(등록·청구 체크가 대부분), 현장 핸드폰(상태 바꾸기·처리 내용 적기·지연 확인).
- 이름 주의: ITAS 의 "이관"(CS 방문 이관, 표 `it_itas_transfers`)과 **다른 기능**. 코드 이름은 `externalAs`·CSS `.xa-*` 로 따로 둠.

---

## 2. 복합기 기능 요약 (조사 결과)

### 2-1. 칸 (표 `external_as_transfers` — 구글시트 '접수관리'와 같은 묶음)

| 묶음 | 칸(화면 이름 → DB 칸) | 비고 |
|---|---|---|
| 번호 | X-n → `transfer_no`(BIGSERIAL, DB 가 매김) · 시트 순 → `sheet_no` | sheet_no 는 시트에서 옮겨 온 건만 |
| 접수관리 | 유지보수업체 `vendor_name` · 요청일 `request_date`(필수, 기본 오늘) · 요청품목 `request_type`(AS·토너·부품·설치·기타 — 자유 입력) · 퍼스트 요청자 `requester_name` · 퍼스트 접수자 `receiver_name` · 요청부서 `request_dept`(기본 '운영지원') | `vendor_code`(이카운트 거래처코드)는 화면에 없음 |
| 거래처·기기 | 거래처 `customer_name`(**필수**) · 모델명 `model_name` · 자산번호 `asset_number`(대문자) · S/N `serial_number` · 기기 연결 `machine_serial_id`(복합기 기기 표 FK) | "기기 기록에서 찾기" = 복합기 기기 표에서 찾아 빈 칸만 채움 |
| 고객 연락처 | 고객 담당자 `contact_name` · 고객 연락처 `contact_phone` | 그쪽은 이 칸 때문에 staff 이상만 봄 |
| 증상 | 증상(상태) `symptom`(**필수**) | |
| 진행·완료 | 상태 `status` · 업체 접수일 `sent_date` · 처리일 `done_date` · 체크자 `checker_name` · 체크부서 `checker_dept` · 특이사항 `result_note` | |
| 해피콜 | 해피콜 함 `happy_call_done` · 해피콜 내용 `happy_call_note` | |
| 청구관리 | 이카운트 입력 `ecount_entered` · 세금계산서 `tax_invoice_done` | |
| 기타 | 메모 `memo` · 등록한 사람 `handled_by_name` · `created_by`(로그인 id) · `created_at` · `updated_at`(트리거) | |

### 2-2. 상태 흐름
- 접수대기 → 접수완료 → 처리중 → 완료 / 취소 (DB check 로 다섯 개만).
- 바꿀 때 자동으로 채움(비어 있을 때만): 접수완료·처리중 → 업체 접수일 = 오늘, 완료 → 처리일 = 오늘 + 체크자 = 지금 사람 이름(`xaStatusPatch`).
- 표에서 줄마다 상태 고르기 상자로 바로 바꿈.

### 2-3. 계산 (저장 안 함)
- 경과 = 요청일 ~ 처리일(안 끝났으면 오늘) 날수. 끝났는데 처리일이 없으면 '-'(시트에서 옮긴 옛 건).
- 지연 = 취소가 아니고 경과 ≥ 7일(줄에는 완료 건도 '지연' 표시, 숫자 카드는 진행중만 셈).
- 해피콜 대기 = 완료인데 해피콜 안 함. 청구 대기 = 완료인데 이카운트·세금계산서 중 하나라도 안 함.

### 2-4. 화면
- 위: 제목 + [＋ 외부AS 이관].
- 숫자 카드 5개(누르면 거름): 진행중(업체 접수 전 n) · 7일 이상 지연 · 해피콜 대기 · 청구 대기 · 이번 달 요청(전체 n).
- 칩: 진행중 · 접수대기 · 접수완료 · 처리중 · 완료 · 취소 · 전체(+ 카드로 고른 거름 ✕) / 유지보수업체 고르기 / 검색(X-n·업체·거래처·사람·증상·기기·연락처·특이사항·해피콜·메모).
- 표 10칸: 요청(X-n·날짜·순) · 유지보수업체 · 거래처·기기(+☎ 담당자 전화) · 증상(품목 배지) · 요청·접수 · 상태(고르기) · 처리(날짜·체크자·특이사항) · 경과(+지연) · 해피콜·청구(완료만 체크 3개) · [수정]/[삭제].
- 줄 색: 진행중+지연 = 빨강 줄, 끝난 건 = 흐림.
- 등록·수정 창: 접수관리 6칸 → 거래처·기기 상자(찾기 단추) → 고객 담당자·연락처 → 증상 → 진행·완료 5칸 + 특이사항 → (완료거나 값이 있으면) 해피콜·청구 체크 + 해피콜 내용 → 메모 → 등록한 사람.

### 2-5. 권한·저장 방식 (중요)
- 그쪽은 화면(브라우저)이 **로그인한 사람 권한으로 Supabase 에 직접** 읽고 씀(서버 없음). RLS: 보기·등록·수정 = staff 이상(`is_stock_staff`), 지우기 = 등록한 본인 또는 관리자, 로그인 안 한 사람(anon) 권한 없음.
- 목록은 1000줄씩 끝까지 읽음.
- **창 [저장] = 줄 통째로 다시 씀, 동시 수정 검사 없음** → 누가 그 사이 고친 칸을 되돌릴 수 있음(표의 상태·체크는 그 칸만 씀).
- 핸드폰: 따로 카드 없음 — 표를 옆으로 밀고, 창의 칸만 한 줄로 쌓임.

### 2-6. 외부 연동 현황
- 구글시트 '접수관리'와 **잇는 코드 없음**(가져오기·거울 둘 다 저장소에 없음 — 한 번 옮긴 흔적 `sheet_no` 만).
- 이 표를 밖에서 부르는 창구 **없음**. 대신 같은 저장소에 영업웹용 창구 선례가 있음: `GET /api/export/machine-stock`·`POST …/reserve`(Vercel `/api`, 헤더 `x-export-key`, 읽기·쓰기 키 따로, 32자 이상, no-store·CORS 없음, service_role 은 그 함수 안에서만, 쓰기는 RPC) — **"IT 팀 요청·사용자 승인"으로 만들었고 우리 it-stock 창구와 같은 봉투 모양**. 그래서 같은 방식 부탁이 자연스러움.
- 처음 커밋 글에 "DB 아직 미적용"이라고 적혀 있음 → 운영 DB 에 표가 있는지 복합기 쪽에 확인 필요(§5 맨 위).

### 2-7. "그대로"의 범위

| 항목 | 복합기 | IT 웹앱(추천) | 다른 까닭 |
|---|---|---|---|
| 칸·상태 5개·자동 날짜·경과·지연 7일 | 위 그대로 | **같음**(같은 규칙을 순수 함수로 옮김) | |
| 숫자 카드 5개·상태 칩·업체 고르기·검색 | 위 그대로 | **같음** + 팀 칩 [IT][복합기][전체] | 두 팀 건이 한 목록이라 |
| 표 10칸 | 위 그대로 | **같음** + 줄마다 팀 배지 | |
| 등록·수정 창 | 위 그대로 | **같음**. 단 "기기 기록에서 찾기" = **IT재고·임대리스트**에서 찾기 | IT 기기는 복합기 기기 표에 없음 |
| 고치기 | staff 는 전부 | IT 건만(복합기 건은 보기만) — **Q2** | 우리 화면은 로그인이 없음 |
| 지우기 | 등록한 본인·관리자 | IT 가 만든 건만, 확인 글자 입력 | 같은 이유 |
| 고객 연락처 | staff 에게 보임 | 복합기 건은 안 보임, IT 건 전화는 수정 창에서만 — **Q3** | 같은 이유 |
| 핸드폰 | 옆으로 미는 표 | **카드**(`m-cards`) + 필터 접기 | 우리 핸드폰 화면 규칙 |
| 새로 고침 | 화면으로 돌아올 때 | 열 때·다시 읽기·저장 뒤 + 손댈 때만 3분(`useAttentivePolling`) | 전송량 규칙 |

---

## 3. 연동 방식 선택지

| | (가) **추천** — 복합기 표 하나 + 복합기가 IT 창구를 열어 줌 | (나) 우리가 복합기 Supabase 에 직접 붙음 | (다) 양쪽에 표를 따로 두고 서로 맞춤 | (라) 만들지 않고 IT 직원이 복합기 계정으로 그 화면을 씀 |
|---|---|---|---|---|
| 원본 | 복합기 표 하나 | 복합기 표 하나 | 둘(우리 `it_*` + 복합기) | 복합기 표 하나 |
| 복합기 쪽 일 | SQL 칸·함수, 창구 2개, 화면 배지 | 없음(키만 줌) | 창구 2개 + 우리 쪽을 부르는 코드 | IT 직원 계정 만들기(staff) |
| 우리 쪽 일 | 화면 + 창구 부르기 | 화면 + 직접 읽고 쓰기 | 화면 + 표 + 맞추기(받기·보내기) | 메뉴에 링크 하나 |
| 번호 X-n | 한 줄에 하나(복합기 DB 가 매김) | 같음 | **둘이 따로** — 맞추는 칸 필요 | 같음 |
| 같은 건 동시 수정 | 칸마다 "본 값" 비교(창구 함수 안 잠금) | 막는 장치 없음 | 양쪽 수정이 엇갈림(되돌림·무한 왕복 위험) | 복합기와 같음 |
| 고객 연락처 | 창구가 필요한 것만 보냄 | **전부 우리 서버로** | 사본이 우리 DB 에도 | 로그인으로 막힘 |
| 위험 | 복합기 쪽 일정에 매임 | **아래 '왜 안 되나'** | 복잡·버그 많음 | 두 앱을 오가야 함, IT 화면 아님 |

**(나)가 안 되는 까닭**
- 직접 붙으려면 복합기 Supabase 의 **service_role 키(만능 열쇠)**를 우리 Vercel 에 넣어야 함(그 표는 anon 권한이 없음). 그 키는 외부AS 표만이 아니라 **복합기 DB 전체(기기·거래처·재고·직원)**를 읽고 쓰고 지울 수 있음.
- 우리 사이트는 로그인이 없고 저장소는 공개 → 서버 액션 하나만 잘못 만들어도 복합기 DB 전체가 새거나 망가짐. 복합기 쪽 감사(누가 고쳤나)·RLS 가 전부 비켜 감.
- "staff 계정 하나를 우리 서버가 대신 로그인"도 같은 문제(공용 비밀번호, 누가 했는지 안 남음, 그 계정이 다른 메뉴도 볼 수 있음).
- CLAUDE.md 의 "원본 백오피스 Supabase 건드리지 않음" 원칙을 정면으로 깸.

**(다)가 안 좋은 까닭**: 같은 건이 두 줄·두 번호가 되고, 한쪽에서 지운 것·동시에 고친 것을 맞추는 규칙(ITAS 합치기처럼)이 계속 늘어남. 얻는 것은 "복합기 쪽이 꺼져도 우리 사본은 보임" 하나뿐.

**(라)**는 오늘 바로 되고 연락처가 로그인으로 지켜지는 장점이 있음 → (가)가 준비되는 동안의 **임시 방법**으로도 쓸 수 있음(복합기 쪽이 IT 직원 계정을 만들어 줘야 함).

---

## 4. 추천안 (가) 상세

### 4-1. IT 건 · 복합기 건 구분
- **복합기 표에 칸 `team`('mfp' | 'it', 기본 'mfp')을 더함** — 복합기 화면에서 만든 건 = 'mfp', 우리 창구로 만든 건 = 'it'(창구가 정함, 우리가 고를 수 없음).
- 요청부서·요청품목 글자로 가르는 방법(예: 요청부서 'IT팀')은 사람이 바꿔 쓰면 깨져서 **대안으로만**(복합기 쪽이 칸 추가를 거절할 때).
- 칸 `created_via`('backoffice' | 'it')도 같이 — "우리가 만든 건만 지우기"의 근거. team 과 거의 같지만 나중에 복합기 쪽이 IT 건을 대신 만들어 주는 경우를 가르기 위해 따로 둠.

### 4-2. 번호
- X-n 은 복합기 DB 의 `transfer_no` 그대로 — 두 화면이 같은 번호를 보임. 우리 쪽은 번호를 만들지 않음.
- `sheet_no` 는 읽기만(보여 주기 — "순 n").

### 4-3. 고치기 · 동시 수정
- 우리 화면에선 **IT 건만** 고침(Q2 추천). 서버 액션이 막고, 복합기 쪽 쓰기 함수도 한 번 더 막음(`not_ours`).
- 고칠 때 **바뀐 칸만** 보내고 칸마다 "창을 열 때 본 값(before)"을 같이 보냄 → 복합기 쪽 함수가 줄을 잠그고 지금 값 = before 인 칸일 때만 씀. 하나라도 다르면 **아무것도 안 쓰고** 409 + 지금 줄 → 화면이 "그 사이 ○○가 바뀌었어요 — 새 값으로 다시 열기"(ITAS CS 창구 R2 와 같은 방식).
- 표에서 상태 바꾸기·체크 3개도 같은 길(그 칸만 + before).
- 자동 날짜(업체 접수일·처리일·체크자)는 **우리 서버가 한국 날짜로** 계산해 보낼 칸에 넣음(복합기 `xaStatusPatch` 와 같은 규칙, 날짜만 Asia/Seoul — 서버 기본 시간대 UTC 라서).
- 복합기 창 [저장]이 줄 통째라 IT 가 고친 칸을 되돌릴 수 있음 → 복합기 쪽에 "바뀐 칸만 저장" 부탁(§5-D, 선택).

### 4-4. 지우기
- 진짜 지우기는 **우리가 만든 건(`created_via`='it')만**, 확인 칸에 `삭제` 입력 + 이름 필수 + updated_at 조건. 복합기 건은 상태 '취소'만(그것도 Q2 추천이면 우리 화면에선 못 함).
- 지운 뒤엔 복합기 쪽엔 흔적이 없으므로 우리 기록 표(②, 선택)에 번호·이름·시각만 남김.

### 4-5. `machine_serial_id`
- IT 기기는 복합기 기기 표에 없음 → IT 건은 늘 비움(창구가 이 칸을 받지 않음). 창구는 id 대신 `machineLinked`(참·거짓)만 보냄(복합기 건 표시용).
- 우리 "기기 찾기" = 누를 때만: IT재고 `findAssetsInSheets`(구글 읽기 1회) → 모델명·S/N, 임대리스트 `lookupRental`(works 실시간 → 사본) → 거래처 이름. **빈 칸만** 채움(복합기와 같은 규칙). 시트·works 에 쓰기 0.

### 4-6. 고객 연락처 (로그인 없음 위험)
- 복합기는 연락처 때문에 staff 로그인으로 막아 둠. 우리 화면은 로그인이 없어 **주소만 알면 누구나** 봄.
- 추천(Q3): ① 복합기 건 담당자 이름·전화는 **창구가 아예 안 보냄**(복합기 쪽에서 거름 — 데이터가 나오지도 않게) → 우리 화면 "복합기 앱에서 보기". ② IT 건 전화는 목록에선 가림(`010-****-1234`, ITAS `maskPhones` 와 같은 꼴), 수정 창(한 건 읽기)에서만 전부. 로그인 붙일 때 다시 정함.

### 4-7. 실패 처리
| 상황 | 화면 | 쓰는 것 |
|---|---|---|
| 환경값 없음·주소 꼴 틀림 | "복합기 창구 설정이 아직 없어요" 띠 | 부르지 않음(키를 싣기 전에 멈춤) |
| 401 · 503 not_configured | "복합기 창구 키가 맞지 않아요 / 꺼져 있어요" | 없음 |
| 503 db_unavailable · 시간 초과(읽기 10초) | 빨강 띠 + [다시 읽기] (저절로 재시도 없음) | 없음 — 사본이 없으니 빈 목록을 "0건"으로 보이지 않게 |
| 쓰기 시간 초과(15초)·연결 끊김 | "저장됐는지 모름 — [다시 읽어 확인]" | 등록은 `clientKey`(창 열 때 만든 uuid)를 복합기 칸 `client_key`(unique)에 → 다시 눌러도 **두 번 안 생김** |
| 409 conflict | 바뀐 칸 이름 + [새 값으로 다시 열기] | 아무것도 안 씀 |
| 403 not_ours | "복합기 건은 복합기 앱에서 고쳐요" | 없음 |
| 모르는 상태 이름·모양 다른 응답 | 그 줄은 보기만 / "창구 모양이 달라요" 띠 | schema 판 번호로 확인 |

### 4-8. 읽기 빈도 (전송량)
- 열 때 1번 · [다시 읽기] · 저장 뒤 · `useAttentivePolling` 3분(탭이 보이고 15분 안에 손댔을 때만). `setInterval` 금지.
- 목록은 통째(복합기 화면도 통째로 읽음). 복합기 창구는 **재사용(캐시)하지 않게** 부탁 — 쓰기 뒤 바로 보여야 해서(그쪽 재고 창구는 60초 재사용인데 이 표는 작음). 줄이 수천을 넘으면 그때 `since`(바뀐 것만) 추가.
- 복합기 Supabase 가 우리와 같은 조직 전송량 한도를 쓰는지 확인 필요(§10 위험 6).

### 4-9. 우리 화면 처음 보기 (Q4)
- 추천: **IT 건 · 진행중**. 숫자 카드 5개도 지금 고른 팀 기준. 팀 칩 [IT](기본) [복합기] [전체]. 복합기 화면은 그쪽이 정함(추천: 전체 + 팀 배지).

---

## 5. 복합기 쪽에 부탁할 글 (초안 — 사용자가 그대로 복사해 전달)

> 복합기 백오피스 담당께 — IT 웹앱 외부AS이관 연동 부탁 (2026-12-11, IT팀)
>
> IT 웹앱에도 '외부AS이관' 화면을 만들고, **두 앱이 같은 목록**을 보려고 합니다(IT 가 적은 건은 백오피스에, 백오피스가 적은 건은 IT 에 보이게).
> 백오피스 DB 에 직접 붙지 않고, 영업웹 재고 창구(`/api/export/machine-stock`)처럼 **창구를 열어 주시면 IT 서버가 키로 부르는 방식**으로 하고 싶습니다. 아래를 부탁드립니다.
>
> **0. 먼저 확인** — `external_as_transfers` 표가 운영 DB 에 실행돼 있나요?(처음 커밋 글에 "아직 미적용")
>
> **A. 표에 칸 더하기 + 쓰기 함수(SQL)**
> - `team text not null default 'mfp'` check ('mfp','it') — 어느 팀 건인지(백오피스에서 만든 건 'mfp')
> - `created_via text not null default 'backoffice'` check ('backoffice','it') — 어디서 만들었나
> - `client_key text unique` — IT 창구로 만든 건만(같은 등록을 두 번 보내도 한 줄만)
> - `updated_by_name text`, `updated_via text` check ('backoffice','it') — 마지막으로 고친 사람·곳(백오피스 화면 저장도 채워 주시면 좋음)
> - 색인 `team`
> - 쓰기 함수 3개(service_role 만 실행 — anon·authenticated 실행 권한 없음, 예약 창구 RPC 와 같은 방식): 등록 · 고치기(줄 잠금 안에서 칸마다 before 비교) · 지우기(created_via='it' 만)
>
> **B. 읽기 창구 `GET /api/export/external-as`**
> - 헤더 `x-export-key` = 백오피스 Vercel 환경값 **`IT_EXTERNAL_AS_READ_KEY`**(32자 이상, 다른 키와 다른 값, Production). 끄는 법 = 환경값 지우고 재배포 → 503 not_configured.
> - GET 만(그 밖 405), 모든 응답 `Cache-Control: no-store`, CORS 헤더 없음, **재사용(캐시) 없음**(IT 가 쓴 뒤 바로 보여야 해서), 1000줄씩 끝까지.
> - 물음표 뒤: `team=it|mfp|all`(기본 all) · `id=<uuid>`(한 줄만 — IT 수정 창이 열 때 씀).
> - 200: `{ ok:true, schema:'external-as/1', readAt, count, rows:[…] }`
> - rows 한 줄(칸 이름 적어 옮겨 담기 — `...row` 펼치기 말아 주세요):
>   `id, transferNo, team, createdVia, sheetNo, vendorName, requestDate, requesterName, receiverName, requestDept, requestType, symptom, customerName, modelName, serialNumber, assetNumber, machineLinked(참·거짓), contactName, contactPhone, status, sentDate, doneDate, checkerName, checkerDept, resultNote, happyCallDone, happyCallNote, ecountEntered, taxInvoiceDone, memo, handledByName, updatedByName, updatedVia, createdAt, updatedAt`
>   (날짜 'YYYY-MM-DD', 시각은 DB 문자열 그대로, 빈 값 null)
> - 안 보내는 칸: `created_by`(로그인 id) · `vendor_code` · `machine_serial_id`(대신 machineLinked).
> - 고객 담당자 이름·전화(contactName·contactPhone)는 **두 팀 건 모두 그대로** 보내 주세요(IT 쪽 결정 2026-12-11). 로그·오류 문구에는 넣지 말아 주세요.
> - 실패: 401 unauthorized · 405 · 503 not_configured · 503 db_unavailable(+ Retry-After 60) · 500 internal — 본문 `{ ok:false, schema, code, message }`.
> - 칸을 **더하는 것**은 external-as/1 그대로, **빼거나 뜻을 바꾸면** external-as/2 로 올리고 IT 에 먼저 알려 주세요(상태 이름을 바꾸거나 더할 때도).
>
> **C. 쓰기 창구 `POST /api/export/external-as/write`**
> - 헤더 `x-export-key` = **`IT_EXTERNAL_AS_WRITE_KEY`**(읽기 키와 같으면 503). POST 만, no-store, CORS 없음, 본문 16KB 까지, 인스턴스당 1분 60회 넘으면 429 rate_limited.
> - 등록: `{ action:'create', clientKey, by, set:{…} }` → team='it', created_via='it', handled_by_name=by, created_by·machine_serial_id·sheet_no·vendor_code 는 비움. 같은 clientKey 가 이미 있으면 그 줄을 200 + `duplicate:true`.
> - 고치기: `{ action:'update', id, by, set:{칸:새 값}, before:{칸:IT 가 본 값} }` — set 의 칸마다 before 필수. team 이 'it' 아니면 403 not_ours, 칸 하나라도 지금 값 ≠ before 면 **아무것도 안 쓰고** 409 conflict + `current`(지금 줄). 쓰면 updated_by_name=by, updated_via='it'.
> - 지우기: `{ action:'delete', id, by, expectUpdatedAt }` — created_via='it' 만(아니면 403 not_ours), updated_at 다르면 409.
> - 받을 수 있는 칸: vendor_name · request_date · requester_name · receiver_name · request_dept · request_type · symptom · customer_name · model_name · serial_number · asset_number · contact_name · contact_phone · status · sent_date · done_date · checker_name · checker_dept · result_note · happy_call_done · happy_call_note · ecount_entered · tax_invoice_done · memo. 그 밖 칸은 400.
> - 값 정리는 백오피스 화면 `clean()` 과 같게(앞뒤 공백, 빈 글 → null, 자산번호 대문자, 증상·거래처 필수, 상태 5개, 날짜 꼴, by 1~20자).
> - 성공 200 `{ ok:true, schema:'external-as/1', action, row }`(row = 읽기 창구 rows 한 줄과 같은 함수). 실패 400 bad_request(field) · 401 · 403 not_ours · 404 not_found · 409 conflict · 429 · 503 · 500.
> - 로그엔 상태·action·code·ms 만(키·이름·거래처·연락처 없음).
>
> **D. 백오피스 화면**
> - 줄마다 'IT' 배지 + 팀 칩 [전체][복합기][IT](기본값은 그쪽 판단 — IT 추천은 전체).
> - (가능하면) 수정 창 [저장]을 **바뀐 칸만** 보내게 — 지금은 줄 통째라 그 사이 IT 가 고친 칸을 되돌릴 수 있어요.
> - IT 건을 백오피스에서 고칠지는 그쪽 판단(로그인이 있으니 막지 않아도 됨). IT 웹앱에서는 IT 건만 고칩니다(백오피스 건은 보기만) — 쓰기 창구도 team='it' 가 아니면 403 not_ours 로 막아 주세요.
>
> **E. 키 전달** — 키 2개를 만들어 파일로 1:1 전달(대화방·커밋·문서에 값 금지). 안내 글(주소·헤더·모양)은 영업웹 안내 글처럼 한 장 주시면 됩니다. 배포 주소는 IT 쪽 환경값으로만 넣습니다.

---

## 6. 데이터 설계 (우리 쪽)

- **①단계: 새 표 없음.** 복합기 표가 원본, 우리 DB 엔 사본 없음.
- **②단계(선택, 추천): 기록 표 `it_external_as_log`** — 로그인 전이라 "IT 쪽에서 누가 언제 무엇을 했나"를 우리 쪽에도 남김(복합기에서 지운 줄은 흔적이 없어서).
  - 칸: `id uuid pk` · `at timestamptz default now()` · `action text`(create/update/status/check/delete) check · `transfer_id uuid`(FK 없음 — 다른 DB) · `transfer_no bigint` · `by_name text`(1~20) · `fields text[]`(바뀐 **칸 이름만** — 값·연락처 없음) · `result text`(ok·conflict·not_ours·uncertain·error code) · `client_key text`.
  - 색인 `(at desc)`, `(transfer_id, at desc)`. **RLS 켜고 정책 없음 + anon·authenticated revoke**(우리 보안 모델 — 서버 service_role 로만).
  - 파일 `supabase/external_as_log_schema.sql`(새 파일) · 순서표 **42번 예정**(지금 ITAS 가 40·41 을 씀 — 만들 때 pull 뒤 마지막 번호 +1) · `check_applied.sql` steps·want 같은 번호. 없음 판정 42P01/PGRST205 → 기록만 건너뛰고 쓰기는 진행(기록 때문에 저장을 막지 않음).
- 환경값(우리 Vercel — **넣는 건 두 사람 합의 뒤 한 사람**): `MFP_EXTERNAL_AS_URL`(복합기 백오피스 주소 — 저장소에 적지 않음) · `MFP_EXTERNAL_AS_READ_KEY` · `MFP_EXTERNAL_AS_WRITE_KEY`(②단계부터). 쓰기 키가 없으면 쓰기 단추가 안 보임(구조로 막힘).
- 구글시트: **안 씀**('접수관리' 시트 읽기·거울 없음 — 앱이 원본 원칙).

---

## 7. 화면 흐름

**PC (1920·1280)**
1. 왼쪽 메뉴 ITAS 묶음 → `외부AS이관`(`/external-as`). 틀이 먼저 뜨고 목록은 창구 읽기가 끝나면 채움.
2. 숫자 카드 5개 + 팀 칩(기본 IT) + 상태 칩·업체 고르기·검색 → 표 10칸 + 팀 배지.
3. [＋ 외부AS 이관] → 창(이름은 브라우저에 기억한 값, 없으면 먼저 적게) → 자산번호/S/N 적고 [기기 찾기](IT재고·임대리스트, 빈 칸만) → [등록] → 목록 다시 읽기 → 복합기 화면에도 같은 X-n.
4. IT 줄: 상태 고르기 상자로 바로 바꿈(날짜 자동), 완료 줄 해피콜·이카운트·세금계산서 체크. [수정] = 한 건 다시 읽고 창 → [저장] 은 바뀐 칸만. 409 면 안내 + [새 값으로 다시 열기].
5. 복합기 줄: 배지 '복합기', 상태·체크는 글자로만, [보기](연락처 "복합기 앱에서 보기").
6. 우리가 만든 줄만 [삭제] → 확인 칸 `삭제` 입력 → 지움.

**핸드폰 (390)**
1. 서랍 메뉴 → 외부AS이관. 숫자 카드(2줄) → "필터 · n개 적용" 단추 하나(팀·상태·업체·검색).
2. 카드: 제목 = 거래처 · 배지 = 상태(IT 건은 고르기 상자) · 아래 줄 = X-n·요청일·업체·경과(지연 빨강) · 증상 두 줄 · 완료면 체크 3개 · [수정].
3. 수정 창 = 아래 시트, 입력칸 16px. 현장에서 자주 하는 것(상태·처리일·특이사항)을 창 위쪽 '진행·완료' 묶음으로 바로 가게(묶음 순서는 복합기와 같게 두고 [진행·완료로] 바로가기 단추만).

---

## 8. 기존 코드 재사용·확장 지점

| 쓰임 | 파일:함수 | 방식 |
|---|---|---|
| 창구 부르기 꼴(주소 검사·토큰·redirect 'error'·시간 한도·로그) | `lib/itas/window.ts` `checkedBase` 등 | **본뜸**(import 안 함 — ITAS 파일 고치는 중) |
| 같은 사이트 요청 확인 | `lib/withdrawal/requestGuard.ts` `isSameSiteRequest` | import(읽기만) — 라우트를 만들 때만 |
| 전화 가리기 | `lib/itas/rules.ts` `maskPhones` | import 만(파일 안 고침). 걱정되면 `lib/externalAs/rules.ts` 에 같은 꼴 사본 |
| 기기 찾기 | `lib/inventory/sheets.ts` `findAssetsInSheets` · `lib/withdrawal/rentalLookup.ts` `lookupRental` | import(읽기만, 누를 때만) |
| 자동 새로 고침 | `lib/useAttentivePolling.ts` | 3분 |
| 핸드폰 카드·필터 접기 | `components/MobileTableCards.tsx` · `components/MobileFilterRows.tsx` | `m-cards` + `data-m` |
| 한국 날짜 | `lib/itas/normalize.ts` `kstYmd` 꼴 | 사본(ITAS 파일 고치는 중) |
| 메뉴 | `components/Shell.tsx` `SIDEBAR_SECTIONS`(ITAS 묶음에 한 줄)·`tabForPath`(`/external-as` → 'ITAS') | 확장 |
| 설명서 | `lib/manual/docs/externalAs.ts`(새 파일, 묶음 itas)·`lib/manual/index.ts` ORDER('itas' 다음) | `docs/itas.ts` 는 고치는 중이라 새 파일 |
| 복합기 규칙 | 복합기 `lib/externalAs.ts` `xaStatusPatch`·`xaDays`·`xaLate`·`clean` | 우리 `lib/externalAs/rules.ts` 에 **같은 결과**로 옮김(날짜만 KST) |

새로 만드는 것: `lib/externalAs/{types,rules,config}.ts`(순수) · `lib/externalAs/window.ts`(server-only — 환경값 세 개를 읽는 **유일한 파일**) · `lib/externalAs/log.ts`(②, server-only) · `app/external-as/{page.tsx,actions.ts}` · `components/externalAs/*` · CSS `.xa-*`.

---

## 9. 작업 분해

**⓪ 복합기 쪽(우리 일 아님)** — §5 부탁. 읽기 창구(B)가 배포되고 읽기 키를 받으면 ① 시작.

**① 우리 화면 + 읽기만** (쓰기 코드 0)
| 담당 | 할 일 | 건드릴 파일 |
|---|---|---|
| ui-designer | 화면 틀·PC 표(1920·1280 폭 합계)·핸드폰 카드 역할(`data-m`)·숫자 카드 핸드폰 2줄·팀 배지·복합기 줄 흐림 없이 구분·지연 빨강 | `components/externalAs/ExternalAsPage.tsx`·`ExternalAsTable.tsx`·`ExternalAsKpis.tsx`(마크업), `app/globals.css` `.xa-*`(PC 는 핸드폰 블록 앞, 핸드폰은 블록 끝) — **ITAS 작업이 globals.css 를 푸시한 뒤** |
| developer | 순수 규칙·타입, 창구 읽기(`window.ts` — 진단 모드: 값 없이 칸 이름·종류·건수), 액션 `loadExternalAs`·`getExternalAsOne`(revalidatePath 없음), page(틀만 — 시트·창구 읽기 page 에 두지 않음), 화면 데이터 연결·폴링, 메뉴, 설명서, `lib/releases.ts`·CLAUDE.md 새 절 | `lib/externalAs/types.ts`·`rules.ts`·`config.ts`·`window.ts`, `app/external-as/page.tsx`·`actions.ts`, `components/externalAs/useExternalAs.ts`, `components/Shell.tsx`, `lib/manual/docs/externalAs.ts`·`lib/manual/index.ts`, `lib/releases.ts`, `CLAUDE.md` |
| qa-checker | tsc·build, `rules.ts` 가 복합기 `xaDays`·`xaLate`·`xaStatusPatch`·`clean` 과 같은 답인지 Node 비교(가짜 자료, 저장소 밖 스크립트), 환경값·주소·키·실제 업체 이름이 코드·문서에 없는지, 복합기 줄에 연락처가 안 나가는지, 1920·1280·390 확인(배포 화면 Playwright, 스크린숏 확인 뒤 지움) | 읽기만 |
| deploy-check | 배포 전후, 첫 연결 진단 결과(칸 이름·건수만) | 읽기만 |

**② 쓰기(등록·수정·상태·체크·삭제) + 기기 찾기 + 기록 표**
| 담당 | 할 일 | 건드릴 파일 |
|---|---|---|
| db-schema | 기록 표 SQL(§6) + 순서표·점검 SQL | `supabase/external_as_log_schema.sql`(새), `supabase/README.md`, `supabase/check_applied.sql` — ITAS 작업이 푸시한 뒤 |
| sql-review | 위 SQL 검사(RLS 켜고 정책 없음·revoke·두 번 실행) | 읽기만 |
| integration-rules | **구현 전** 기준(칸만·before·clientKey·시간 초과 = uncertain·재시도 0·쓰기 한 길) / **구현 후** 검사 — 실패면 그 코드 푸시 안 함 | 읽기만 |
| ui-designer | 등록·수정 창(아래 시트), 409·uncertain·not_ours 안내, 삭제 확인 창 | `components/externalAs/ExternalAsForm.tsx`·`DeleteDialog.tsx`, `.xa-*` |
| developer | 쓰기 한 길 `window.ts postWrite`(이 파일만 쓰기 키를 읽음), 액션 `createExternalAs`·`updateExternalAs`·`setExternalAsStatus`·`toggleExternalAsCheck`·`deleteExternalAs`·`lookupExternalAsDevice`, 서버에서 IT 건 확인·자동 날짜(KST)·이름 필수, 기록 쓰기, 스위치 `EXTERNAL_AS_WRITE_ENABLED`(처음 false) | `lib/externalAs/window.ts`·`log.ts`·`config.ts`·`rules.ts`, `app/external-as/actions.ts`, `components/externalAs/useExternalAs.ts`, 설명서·releases·CLAUDE.md |
| qa-checker | 위 + 쓰기 스위치 꺼짐이면 쓰기 0, 복합기 줄 쓰기 서버 거절, 바뀐 칸만 보내는지 | 읽기만 |

**스위치 켜기**: `EXTERNAL_AS_WRITE_ENABLED = true` 커밋은 **사용자 승인 뒤** + integration-rules. 첫날 시험 1건(거래처 'OO상사 시험') → 복합기 화면에 같은 X-n 보이는지 → 우리 화면에서 지움.

**③ 덤(따로 설계)**: 홈 카드 "외부AS 지연 n" · ITAS 처리여부 'A/S이관' → [외부AS이관으로 넘기기](칸 미리 채움) · 로그인 붙일 때 막기.

**로그인 붙일 때 같이 막을 곳**: `/external-as`, `app/external-as/actions.ts`(특히 쓰기·삭제·한 건 읽기 — 연락처).

---

## 10. 위험 · 열린 질문

### 사용자에게 물을 것 (추천안 먼저)

**Q1. 어떻게 연결할까요?**
- **추천: 복합기 쪽에 "IT 창구"를 열어 달라고 부탁해요(§5 글을 그대로 전달).** 목록은 하나라 번호·내용이 두 앱에서 늘 같아요. 우리가 복합기 DB 열쇠를 받지 않아 안전해요. 대신 복합기 쪽이 먼저 만들어 줘야 시작할 수 있어요.
- 이건 지금까지의 규칙("복합기 쪽 DB 는 안 건드림")을 "복합기 쪽이 열어 준 창구로만 읽고 씀"으로 바꾸는 일이에요.
- 대안: 만들지 않고, IT 직원이 복합기 백오피스 계정을 받아 그 화면을 바로 써요(오늘 바로 됨, 우리 메뉴엔 바로가기만). 창구가 생길 때까지 임시로 써도 돼요.

**Q2. 서로의 건을 고칠 수 있게 할까요?**
- **추천: 보기는 서로 전부, 우리 화면에선 IT 건만 고치고 지워요(복합기 건은 보기만).** 우리 화면은 아직 로그인이 없어서, 주소만 알면 누구나 복합기 고객 기록을 바꿀 수 있게 되기 때문이에요. 로그인을 붙일 때 다시 정해요.
- 대안: 우리 화면에서도 복합기 건 상태·체크까지 고칠 수 있게.

**Q3. 복합기 건의 고객 담당자 이름·전화를 우리 화면에 보일까요?**
- **추천: 로그인을 붙일 때까지 안 보여요("복합기 앱에서 보기").** 복합기는 이 칸 때문에 로그인한 직원만 보게 막아 두었어요. IT 건 전화도 목록에선 가리고 수정 창에서만 보여요.
- 대안: 복합기 화면처럼 다 보이게.

**Q4. 처음 열었을 때 무엇을 보여 줄까요?**
- **추천: IT 건 · 진행중.** 숫자 카드(지연·해피콜 대기 등)도 IT 건만 세요. 칩 하나로 [복합기]·[전체]로 바꿔 봐요.
- 대안: 복합기 화면처럼 처음부터 전체.

### 하실 일
1. 위 Q1~Q4 답(답이 없으면 추천안으로 진행).
2. Q1 이 추천안이면: 복합기 백오피스 담당에게 §5 글을 그대로 전달 → 만들고 배포하면 **키 파일 2개(읽기·쓰기)**를 1:1로 받기(단체방·대화에 값 붙이지 말 것).
3. 키를 받으면 두 사람이 합의한 뒤 **한 사람만** 우리 Vercel 에 환경값 넣기 — ①단계: `MFP_EXTERNAL_AS_URL`·`MFP_EXTERNAL_AS_READ_KEY`, ②단계: `MFP_EXTERNAL_AS_WRITE_KEY`. 값은 화면·대화·커밋에 쓰지 말 것.
4. (알려 주세요) IT 가 외부 업체에 넘긴 예전 AS 기록이 어디 있는지(종이·시트·카톡) — 옮길지는 나중에 따로.

### 위험
1. **로그인 없음** — 우리 주소를 아는 사람은 IT 건 목록(거래처·증상·자산번호)과 복합기 건 거래처·증상을 보고, IT 건을 만들고 고칠 수 있음. 막는 것: 서버 액션(Next 의 출처 확인) + 이름 필수 + 기록 표 + Q2·Q3. 근본은 로그인.
2. **복합기 쪽 일정에 매임** — 읽기 창구 전엔 ①도 실데이터로 확인 불가. 가짜 데이터를 운영 DB 에 넣지 않으므로 창구가 생긴 뒤 시작(그 전엔 Q1 대안 (라)).
3. **동시 수정** — 복합기 창 [저장]이 줄 통째라 IT 가 고친 칸을 되돌릴 수 있음(§5-D 부탁, 안 되면 알고 감).
4. **쓰기 응답 못 받음** — 등록은 clientKey 로 중복 없음, 고치기는 다시 읽어 확인. 자동 재시도 없음.
5. **복합기 쪽 변경** — 상태 이름·칸을 바꾸면 우리 화면이 틀림 → schema 판 번호 약속, 모르는 상태는 보기만.
6. **전송량** — 복합기 Supabase 가 우리와 같은 조직(월 한도 같이 씀)인지 확인. 통째 읽기라 줄이 수천이 넘으면 `since` 추가.
7. **공개 저장소** — 복합기 코드 주석·그쪽 CLAUDE.md 에 실제 유지보수업체 이름·시트 ID 일부가 있음 → 우리 코드·설명서·커밋에 옮기지 말 것(예시는 OO정보·OO상사·홍길동·A0001). 복합기 주소도 환경값만.
8. **표가 아직 운영에 없을 수 있음** — §5 맨 위 확인.
9. **이름 헷갈림** — ITAS '이관'(CS 방문)과 다른 기능. 화면 제목·설명서 첫 줄에 "유지보수업체에 넘긴 고객 AS" 로 분명히.

---

## 11. 하지 않을 것 (범위 밖)
- 복합기 Supabase 에 직접 붙기(service_role·anon·공용 계정) — 안 함.
- 우리 DB 에 사본 두고 양쪽 맞추기 — 안 함.
- 구글시트 '접수관리' 읽기·쓰기·거울 — 안 함.
- 복합기 저장소에 코드·PR·이슈 — 안 함(부탁 글은 사용자가 전달).
- 카톡 알림, 업체에 자동 연락 — 안 함(원하면 따로).
- 홈 카드·ITAS 'A/S이관' 연결 — ③ 따로.
- 로그인 — 맨 뒤(사용자가 "이제 할 때").
- 예전 IT 외부 AS 기록 옮기기 — 하실 일 4 답 뒤 따로.
