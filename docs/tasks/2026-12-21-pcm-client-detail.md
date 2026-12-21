[기획실 도면우]

# PC 유지보수 — 목록에 주소 · 거래처 상세(몇 대·자산번호·사양) · 점검일자 기록 (설계안, 2026-12-21)

사용자 요청(2026-12-21, 그대로): "pc유지보수업체 임대리스트에서 가져오는거니깐 주소까지 보이게 해줘봐 / 그리고 클릭해서 들어가면 점검일자 기록하게 해주고 / 클릭해서 들어가면 총 몇대 어떤 스펙 자산번호가 뭐고 있는지 보이게 해야지"

크기: **중간**(작은 일 아님) — 새 표 1개(SQL 70번) + 새 창 1개 + 서버 파일 5~6개. 외부(시트·네이버·카톡)에 쓰는 코드 0 → integration-rules 불필요, 새 SQL 이라 sql-review 필요.
흐름: 이 설계안 사용자 확인 → 팀장 사전(타입·표 이름 상수) → db-schema ∥ ui-designer ∥ developer → sql-review → qa-checker → deploy-check.

---

## 사용자에게 물을 것 (추천안 먼저 — 3개)

| # | 물을 것 | 추천 | 다른 길 |
|---|---|---|---|
| Q1 | 점검 기록을 어떻게 남길까요? | **거래처에 한 번 다녀온 것 = 한 줄**(점검한 날짜 · 점검한 사람 · 메모). 그날 그 거래처 유지보수 대수는 앱이 저절로 같이 남겨요. 핸드폰에서 10초면 끝나요. | 기기마다 "점검함" 체크(몇 대 중 몇 대 봤는지까지 남음 — 대신 화면이 길어지고 현장에서 오래 걸려요) |
| Q2 | 고객 PC 사양은 현장에서 오버홀 CMD 를 돌려 올린 기록에서 가져와요. 그 기록에 **업체명이 거래처 이름과 다르게** 적혀 있으면? | **보여 주되 "⚠ 업체명 다름(적힌 이름)" 표시.** 자산번호(M으로 시작하는 번호)가 같으면 같은 기기일 가능성이 높고, 업체명은 사람이 손으로 쳐서 달라지기 쉬워요. 단, **S/N 까지 다르면 사양을 비워요**(다른 기기일 수 있어서). | 업체명이 맞는 기록만 보여 주기(나머지는 "사양 기록 없음") |
| Q3 | 점검 **주기**(매월·분기)와 "밀린 곳" 알림도 이번에 같이 할까요? | **이번엔 날짜 기록만.** 목록에 "마지막 점검 12-03 (18일 전)" 칸만 생겨요. 주기는 써 보고 다음에. | 이번에 같이(거래처 표에 칸이 늘고 SQL·화면이 커져요) |

### 질문은 아니고 알려 드릴 것

- **이 기기들은 IT재고에 없어요.** PC유지보수 줄의 자산번호 220개는 전부 `M`+4자리이고, IT재고 번호(P·X·S·D·A·B로 시작) 2,858개와 **한 개도 안 겹쳐요**(2026-12-21 실측). 그래서 사양은 **오버홀 기록(현장 CMD)**에서만 나오고, CMD 를 안 돌린 기기는 "사양 기록 없음"으로 보여요.
- PC유지보수 328줄 중 **107줄은 자산번호 칸이 번호가 아니라 글자**예요(한글 — 예: 미부착 같은 말). 이 줄은 "번호 없음"으로 보이고 모델명만 나와요. 모델명이 'IT소프트웨어'인 줄도 있어(11-20 실측 142줄) 상세에서 **모델별로 나눠** 보여 드려요 — 이 줄들을 대수에서 빼야 하면 말씀해 주세요.
- 점검 기록을 저장하려면 **SQL 한 번(순서표 70번)**이 필요해요. 마침 69번(IT 운영 보고서 통합 보고서)이 아직 안 돌았으니 **69·70번을 한 번에** 드릴게요.
- 로그인이 아직 시험 모드라, 주소를 아는 사람은 **고객 주소도 볼 수 있어요**(임대리스트·외부AS이관과 같은 수준). 로그인을 켜면 저절로 로그인한 사람만.
- 고객 PC 에서 CMD 를 돌릴 때 **업체명 칸을 꼭 적어 주세요** — 안 적으면 "우리 기기"로 저장돼 오버홀 화면에서 헷갈려요(상세에는 "업체명 없이 올린 기록"으로 보여요).

---

## 0. 조사 결과 (근거)

| # | 사실 | 위치 / 방법 |
|---|---|---|
| F1 | 지금 PC유지보수 화면 = `components/contracts/PcmClientList.tsx`(읽기만, 쓰기 0, 줄을 눌러도 아무 일 없음 — `cursor:default`). 값 = `lib/contracts/clients.ts buildContractsOverview('pcm')` | 코드 |
| F2 | works 읽기 `lib/contracts/worksSource.ts` — 옛 열쇠 `fetchWorksAssetsByItems`, 칸 12개(**주소·제조사 없음**). 소프트웨어·PC유지보수 두 품목을 한 번에 읽음. 실패하면 `it_rental_list` 사본 — **사본엔 주소·제조사 칸이 없음** | 코드, `supabase/rentals_schema.sql` |
| F3 | works 주소 칸 = `address_raw`(주소 원문) → 비면 `delivery_address_basic`(실납품주소-기본). 외부AS `gapSource.addressOf` 와 같은 차례. 새 창구로 옮길 때 두 칸 다 묶음 **`lease.contact`**(`openMap.ts` 76·77줄), `manufacturer` 는 `lease`. `WORKS_SOURCE.contracts` 는 `'db'` 그대로(이번 범위 밖) | 코드 |
| F4 | **실측(2026-12-21, 배포 화면 읽기 전용 — 숫자만, 받은 파일은 지움)**: PC유지보수 거래처 **22곳 · 줄 328(임대 중 326 · 끝남 2)** · 자산번호 칸이 `M`+4자리 **220** / 한글 글자 **107** / 그 밖 1 · 서로 다른 번호 208 · **22곳 전부 이미 우리 표에 저장된 거래처**(열쇠가 uuid — `new:` 없음) · 현장 칸이 있는 곳 12 · 현장 2곳 이상 5 · 최대 8 | 배포 화면 RSC 값을 Node 로 셈 |
| F5 | **IT재고 2,858대와 대조 → M번호 220개 중 0개 일치.** IT재고 번호 앞 글자 = P 1,296 · X 891 · S 406 · D 131 · A 106 · B 15(M 0) → **IT재고는 사양 출처가 못 됨** | 같은 방법 |
| F6 | 오버홀 기록 중 M번호가 몇 개인지·남의 기기로 저장됐는지 = **못 잼**(오버홀 화면은 열 때 액션으로 읽어 배포 화면 첫 응답에 값이 없음) | 시도함 |
| F7 | 주소 칸이 PC유지보수 줄에 얼마나 채워져 있는지 = **못 잼**(지금 화면이 주소를 안 읽음). 배포 뒤 상세를 열면 바로 보임 | — |
| F8 | 오버홀 **불변식 F**: `asset_key` 로 좁히는 읽기는 전부 `oursOnly`. 예외("일부러 안 좁힘")는 `readOverhaulRecent`·`searchOverhaulRecords` 등 **화면 보여 주기 전용**만, 목록은 `owner.ts`·`store.ts` 머리 주석. 남의 기기 = `device_owner='foreign'` + `vendor_name` + `foreign_key`(`업체열쇠|A:번호`) | `lib/overhaulSpec/owner.ts`·`store.ts` |
| F9 | 오버홀 기록 요약 칸 = `spec_label`(CPU/세대/RAM/SSD/HDD/그래픽 6조각)·`gubun`·`overhaul_date`·`serial_raw` | `store.ts SEARCH_COL_NAMES` |
| F10 | 계약 표 6개 중 jsonb 칸 = `it_sw_seats.source_raw` 하나뿐. `it_contract_clients` 엔 jsonb 없음(memo text). `it_contract_settings`(key/value text)는 "`secrets.ts` 한 파일만 읽고 씀" 표 | `supabase/contracts_schema.sql` |
| F11 | `isMissingContractTable` 은 **아무 42P01/PGRST205** 나 "계약 표 없음"으로 봄 → 새 표 없음 오류가 이 함수로 들어가면 목록의 저장 거래처가 통째로 사라짐 | `clients.ts` 56줄 |
| F12 | `deleteClient`(소프트웨어 창)는 계약 상품 0개면 거래처 줄을 진짜 지움 → 점검 기록 표가 거래처를 `restrict` 로 가리키면 23503 으로 막힘(기록 보호 — 문구만 손볼 것) | `app/contracts/actions.ts` 255줄 |
| F13 | 처음 계약 설계(11-20) 2단계 = `it_pcm_visits`(방문 기록 — 종류·사진·손본 기기·보완 기록) + 거래처 주기 칸. **그 이름을 그대로 쓰되 이번엔 칸을 최소로**(나머지는 그때 ALTER) | `docs/tasks/2026-11-20-contract-management.md` §5 2단계 |
| F14 | SQL 순서표 마지막 = **69(⬜ 아직)** → 새 번호 70(만들 때 `git pull` 뒤 다시 확인) | `supabase/README.md` |

---

## 1. 목표와 쓰는 사람

**PC 유지보수 거래처 목록에 주소를 보이고, 거래처를 누르면 유지보수 기기(몇 대·자산번호·모델·사양·현장)를 보고 그 자리에서 점검일자를 남긴다.**
- 목록·기기 보기: PC(사무실). 점검 기록: **핸드폰**(현장, 홈 화면 앱) — 창은 핸드폰에서 점검 기록 칸이 맨 위.

## 2. 재사용·확장 지점

| 파일:함수 | 어떻게 |
|---|---|
| `lib/contracts/worksSource.ts readWorks`·`WORKS_COLS` | 칸 셋 더함(`address_raw`·`delivery_address_basic`·`manufacturer`). 사본 갈래는 `''` |
| `lib/contracts/clients.ts summarize`·`loadOverviewDb`·`buildContractsOverview` | pcm 일 때만 주소 목록·마지막 점검일 채움. `resolveEntries`·`entryLines`·`matchesNewKey` 는 **export 만** 더함(상세 조립이 같은 맞추기를 쓰게) |
| `lib/contracts/clients.ts ensureClient`·`mergeKeys` | 점검 저장 때 거래처 id(이미 22곳 다 저장됨 — `new:` 는 드묾). works 를 두 번 읽지 않게 "읽은 줄로 맞은 키 더하기"를 작게 export |
| `lib/overhaulSpec/store.ts` | **새 읽기 하나**(§3-3). 기존 함수는 안 고침 |
| `lib/overhaulSpec/config.ts overhaulAssetKey`·`isGenericSerial` · `lib/contracts/nameKey.ts nameKey` · `lib/inventory/assetIdDup.ts isNoAssetIdText` · `lib/customerEnv/rules.ts secretIn` · `lib/contracts/renewal.ts kstTodayYmd` | **import**(사본 금지) — 번호 열쇠·S/N 기본값·업체 이름 맞추기·번호 아닌 글자·메모 비밀 글자·한국 날짜 |
| `lib/withdrawal/requestGuard.ts isSameSiteRequest` · `lib/auth/session.ts requireUser` | 새 액션 첫 줄 |
| **쓰지 말 것** | `SwClientModal`·`buildClientDetail`(비밀 칸·열람 기록 길) · `lib/contracts/secrets.ts` · `readInventoryAssets`/새 INVENTORY scope(F5 — 맞는 것이 0) |

## 3. 데이터 설계

### 3-1. 주소(works)
- 줄마다 주소 = `address_raw` → 비면 `delivery_address_basic`(외부AS 와 같은 차례). 정리 = 제어 글자 → 빈칸 · 겹친 빈칸 하나 · 앞뒤 자름 · 300자. 같은 주소 판정 = 빈칸 지우고 앞 우편번호(`(12345)`·`12345 `) 뗀 글자.
- **목록**: 그 거래처 임대 중 줄의 주소를 많은 차례로 → `📍 첫 주소` + `외 n곳`(전부는 PC 에서 마우스를 올리면). 사본으로 읽은 때는 주소 줄 대신 띠 "주소는 works 를 읽을 때만 보여요".
- **상세**: 주소마다 묶어 "주소 → 그 주소의 현장·대수".
- 소프트웨어 탭은 주소를 **안 보냄**(pcm 일 때만 채움 — 필요 없는 고객 정보를 브라우저로 안 보냄).
- 새 창구로 옮길 때(범위 밖) 토큰에 `lease.contact` 묶음이 켜져 있어야 주소가 옴(12-18 실측 켜짐).

### 3-2. 사양 출처 — 결정

| 출처 | 실측 | 결정 |
|---|---|---|
| ① IT재고(앱 DB) | 220개 중 **0개** 일치(F5) | **안 씀** — 새 `INVENTORY_DB_SCOPES` 이름 안 만듦 |
| ② 오버홀 기록(현장 CMD) | 못 잼(F6) | **씀** — 요약 사양(`spec_label`)·구분·점검(오버홀) 날짜 |
| ③ works `model_name`·`manufacturer` | 늘 있음(일부 'IT소프트웨어') | **씀** — 기본 줄 |

### 3-3. 오버홀 기록 읽기 — 불변식 F 의 새 예외 하나

- `lib/overhaulSpec/store.ts` 에 **`readOverhaulForPcmView(assetKeys)`** 새 함수: `.in('asset_key', 100개씩)` · `.is('voided_at', null)` · 칸 = `id, asset_key, device_owner, vendor_name, overhaul_date, gubun, spec_label, serial_raw, created_at` 만(**원문·MAC·작업자·부품 긴 글 안 읽음**).
- **`oursOnly` 를 일부러 안 거침** — 고객 PC 는 대부분 남의 기기(`foreign`)로 저장되기 때문. 대신:
  1. 돌려주는 타입이 **새 타입 `OverhaulPcmViewRow`**(OverhaulSpecRow 아님) → 판·IT재고 반영(`apply`)·시트 거울·영업웹 `it-device/1` 함수에 타입이 안 맞아 못 넘김.
  2. 이 함수를 import 하는 파일은 **`lib/contracts/pcmDetail.ts` 하나**. qa 가 grep.
  3. `owner.ts`·`store.ts` 머리 주석의 "일부러 안 좁히는 읽기" 목록 + CLAUDE.md 계약 절에 한 줄.
- 번호 열쇠 = `overhaulAssetKey(works asset_code)`. `isNoAssetIdText` 인 칸(한글 글자뿐)은 안 찾음.
- 기기마다 가장 새 기록 하나(`overhaul_date` → `created_at`). 표시 꼬리표:
  - 업체: `foreign` + `nameKey(vendor_name)` 가 그 거래처 이름 키(저장 이름·별칭·works 이름)에 들면 **맞음** / `foreign` 인데 다르면 **⚠ 업체명 다름(적힌 이름)**(Q2) / `ours` 면 **업체명 없이 올린 기록**.
  - S/N: works `device_sn` 과 기록 `serial_raw` 를 `overhaulAssetKey` 로 견줌(기본값 S/N 은 `isGenericSerial` 로 뺌). **다르면 사양 칸을 비우고** "⚠ S/N 다름 — 다른 기기일 수 있어요"(영업웹 기기 상세 `serial_mismatch` 와 같은 생각). 한쪽이 비면 "확인 못 함"(사양은 보임).
- 읽기 실패 = "사양을 못 읽었어요 [다시]" — **"사양 기록 없음"으로 보지 않음**.

### 3-4. 점검 기록 저장 자리 — CLAUDE.md 차례대로 봄

| 차례 | 후보 | 판단 |
|---|---|---|
| ① 이미 있는 jsonb | `it_sw_seats.source_raw`(F10) | ✗ — 소프트웨어 좌석이라 점검을 넣으면 소프트웨어 탭에 가짜 상품·좌석이 생김. 고객 환경 파악·운영 보고서 jsonb 는 열쇠(`nameCore`)·뜻이 달라 ✗ |
| ② 기존 표의 안 쓰는 칸 | `it_contract_clients.memo` / `it_contract_settings` | ✗ — memo 는 사람 메모와 섞이고 여러 번·누가·언제를 못 담음. settings 는 `secrets.ts` 한 파일만 쓰는 표(쿠키 서명 값이 있음) |
| ③ 새 표 | **`it_pcm_visits`**(11-20 설계 D1 이 정해 둔 이름) | ✅ 이번에 쓸 칸만. **SQL 순서표 70번** = 새 파일 `supabase/pcm_visits_schema.sql`, **69번과 묶어 한 번에** |

**`it_pcm_visits`** — 점검 한 번 = 한 줄, 진짜 삭제 없음

| 칸 | 형 | 뜻 |
|---|---|---|
| id | uuid primary key (**default 없음**) | 창을 열 때 브라우저가 만든 값 — 두 번 눌러도 23505 → 같은 줄로 "저장됨" |
| client_id | uuid not null references `it_contract_clients(id)` **on delete restrict** | 거래처 |
| client_name | text not null, 빈 글자 금지, 200자 | 그때 이름(사본) |
| visited_on | date not null, `>= '2020-01-01'` | 점검한 날(한국 날짜, 미래 날짜는 앱이 거절) |
| checker | text not null, 빈 글자 금지, 20자 | 점검한 사람(로그인 이름 → 없으면 적은 이름) |
| memo | text not null default '', 1,000자 | 메모(라이선스 키·비밀번호 꼴은 앱이 거절 — `secretIn`) |
| unit_count | integer null, 0~9999 | 그때 임대 중 유지보수 줄 수(서버가 셈 — 화면 값 안 믿음, works 못 읽으면 null) |
| created_by | text not null default '' | 적은 사람 |
| created_at / updated_at | timestamptz default now() + `set_updated_at` 트리거 | |
| voided_at / voided_by / void_reason | timestamptz null / text '' / text '' (200자) | 잘못 적은 줄 **지움 표시**(목록에서 빠짐, 줄은 남음). 검사: `voided_at is null or btrim(voided_by) <> ''` |

- 색인 `(client_id, visited_on desc)` · `(visited_on desc)`.
- RLS 켜고 정책 없음, `revoke all … from anon, authenticated, service_role` 뒤 **service_role 에 select·insert·update 만**(delete·truncate 없음 — 자산기번 66번과 같은 방식). 두 번 실행해도 안전, 끝에 `notify pgrst`. 건드리는 기존 표 0.
- 쓰기: 넣기 = insert 하나(서로 안 부딪힘). 지움 표시 = `.eq('id').is('voided_at', null)` 조건부 update(이미 지운 줄이면 "이미 지웠어요"). 고치기는 **없음**(지우고 다시 적기).
- 같은 날 같은 거래처 기록이 이미 있으면 화면이 "오늘 홍길동이 이미 적었어요 — 그래도 저장?" 한 번 물음(막지는 않음).
- 표가 없으면(42P01/PGRST205 + 표 이름 `it_pcm_visits`) 점검 칸만 "SQL 70번 먼저", 목록·기기 보기는 그대로. **이 판정은 `isMissingContractTable` 을 쓰지 말고 따로**(F11).

### 3-5. 화면으로 가는 모양(팀장 사전 — `lib/contracts/types.ts`)
- `ClientSummary` 에 `addresses: string[]`(pcm 만, 최대 8) · `addressCount: number` · `lastVisitOn: string | null` · `visitCount: number`(소프트웨어 탭은 `[]`·0·null·0). `ContractsOverview` 에 `visitsMissing?: boolean`.
- `PcmLine` = 순번·자산번호·제조사·모델·S/N·현장·주소·상태·계약일(**칸 이름을 적어 옮겨 담음 — 펼치기 금지**, 거래처 코드 없음).
- `PcmSpec` = 구분·요약 사양·오버홀 날짜·업체 꼬리표(same/other/none)·적힌 업체명(other 일 때만)·S/N 꼬리표(same/diff/unknown).
- `PcmVisit` = id·날짜·점검한 사람·메모·대수·적은 때 / `PcmClientDetail` = 거래처 요약 + 줄(임대 중·끝남) + 사양 맵(못 읽으면 null) + 점검 기록(최근 50, 지운 것 수) + works 출처 + 띠 글.

## 4. 화면 흐름

**PC**
1. 계약관리 › PC 유지보수 — 거래처 줄마다 이름 · 현장 · **📍 주소 외 n곳** · 대수 · **마지막 점검 12-03 (18일 전)**(없으면 "점검 기록 없음"). 검색에 주소도 걸림.
2. 줄(거래처 이름)을 누르면 **거래처 창**(`PcmClientModal`) — 위: 이름·상태·**총 n대**(끝난 m대 따로)·주소 목록.
3. **점검 기록** 칸: 날짜(기본 오늘) · 점검한 사람(로그인 이름 또는 기억한 이름) · 메모 → `[점검 기록 저장]` → 바로 아래 기록 목록 맨 위에 붙음(목록 [지우기] = 이유 고르고 지움 표시).
4. **기기 n대** 칸: 모델별 칩(예 "데스크탑 모델 A 12 · IT소프트웨어 4") · 사양별 칩("i5/12/16/512/X/내장 8 · 사양 기록 없음 5") → 표: 순번 · 자산번호 · 제조사 · 모델 · 사양(오버홀 MM-DD, 꼬리표) · S/N · 현장. 끝난 줄은 아래 접힘.
5. 창을 닫으면 저장한 게 있을 때만 목록을 조용히 다시 읽음(마지막 점검일 갱신).

**핸드폰(≤640)** — 창은 아래 시트 전체 화면, 순서는 **점검 기록 칸이 맨 위**(현장에서 바로) → 기록 목록 → 기기(접힘, 표는 `m-cards` — 자산번호 title · 모델 inline · 사양 sub · S/N·현장 sub). 목록 줄은 지금처럼 카드 + 주소 한 줄(말줄임).

- 자동 새로 고침 없음(열 때 1번 + 🔄 + 저장 뒤). `revalidatePath` 안 부름(부르면 /contracts 가 works 를 또 읽음).
- 주소 `?client=` 링크는 이번엔 안 만듦(새 거래처 열쇠 `new:code:…` 에 거래처 코드가 들어 있어 주소창·공유로 새어 나갈 수 있음).

## 5. 작업 분해 (겹치지 않게)

| 누가 | 할 일 | 파일 |
|---|---|---|
| **팀장 사전** | §3-5 타입, 표 이름 상수 `PCM_VISITS_TABLE='it_pcm_visits'` | `lib/contracts/types.ts`, `lib/supabase/server.ts` |
| **db-schema** → **sql-review** | §3-4 표 SQL(새 파일), 순서표 70번 줄 + "지금 실행할 것"에 69·70 함께, 점검 SQL `steps`·`want` 70 | `supabase/pcm_visits_schema.sql`(새), `supabase/README.md`, `supabase/check_applied.sql` |
| **developer** | ① works 칸 셋 + 줄에 주소·제조사 ② 목록 요약(pcm 만 주소·마지막 점검일, 점검 표 읽기는 **따로 try/catch** — F11) + 맞추기 함수 export ③ 점검 표 읽고 쓰기 **한 곳**(넣기·지움 표시·거래처별 최근·요약, 표 없음 판정) ④ 순수 규칙(날짜·이름·메모 검사, 주소 정리·묶기, 업체 꼬리표·S/N 꼬리표, 모델·사양 집계) ⑤ 상세 조립 ⑥ 오버홀 새 읽기(§3-3, 머리 주석 목록 갱신) ⑦ 액션 셋 `getPcmClientDetail`·`addPcmVisit`·`voidPcmVisit`(첫 줄 `requireUser` + 같은 사이트, `revalidatePath` 0, Supabase 오류는 code 만 로그) ⑧ `friendly()` 23503 문구에 "점검 기록" 더함 ⑨ 설명서 `contracts-pcm` 꼭지 갱신(주소·창·점검·사양 출처·CMD 업체명 적기, `updated`) | ① `lib/contracts/worksSource.ts` ② `lib/contracts/clients.ts` ③ `lib/contracts/pcmVisits.ts`(새, server-only) ④ `lib/contracts/pcmRules.ts`(새, 순수 — Node 시험) ⑤ `lib/contracts/pcmDetail.ts`(새, server-only) ⑥ `lib/overhaulSpec/store.ts`·`owner.ts`(주석만) ⑦ `app/contracts/pcmActions.ts`(새) ⑧ `app/contracts/actions.ts`(한 줄) ⑨ `lib/manual/docs/rentalContract.ts` |
| **ui-designer** | 목록에 주소 줄·마지막 점검 칸·이름 누르면 열기·검색에 주소 / 거래처 창(§4) / 페이지가 pcm 일 때 새 창 띄우고 닫을 때 바뀌었으면 `load('pcm', true)` / CSS **따로 파일**(접두 `.pcm-` — `app/globals.css` 안 건드림) | `components/contracts/PcmClientList.tsx`, `components/contracts/PcmClientModal.tsx`(새), `components/contracts/pcm.css`(새), `components/contracts/ContractsPage.tsx` |
| **qa-checker** | tsc·build · 1920·1280·390 실제 열기(점검 표 전이면 "SQL 70번 먼저" 띠, 배포 화면 + CSS 덧입힘) · grep: `readOverhaulForPcmView` import 가 `pcmDetail.ts` 하나뿐 · pcm 파일이 `secrets.ts`·`SwClientModal` 을 안 씀 · 새 `revalidatePath`·`setInterval` 0 · `it_pcm_visits` 를 읽고 쓰는 파일 `pcmVisits.ts` 하나 · 소프트웨어 탭 응답에 주소 없음 · 로그에 주소·메모·업체명 없음 | — |
| **팀장 끝** | CLAUDE.md 계약 관리 절("PC 유지보수 = 거래처 목록부터" 줄 갱신 + 불변식 F 예외 한 줄 + 로그인 막을 곳), `lib/releases.ts`, 커밋 `투입:` | — |

## 6. 위험 (3)

1. **오버홀 기록을 남의 기기까지 자산번호로 읽는 새 예외**(불변식 F) — 잘못 쓰면 남의 사양이 판·영업웹 견적으로 샐 수 있음. → 새 타입·import 한 곳·주석 목록·qa grep(§3-3). 업체명이 달라도 보이는 것(Q2)은 S/N 다르면 비우는 것으로 막음.
2. **주소가 비어 있거나 사본으로 대체될 때** — PC유지보수 줄의 주소 채움 정도는 못 잼(F7), works 를 못 읽으면 사본엔 주소·제조사가 없음 → "주소 없음 / works 를 읽을 때만" 으로 구분해 보여 줌(빈칸을 '없음'이라고 거짓말 안 함). 로그인 전엔 주소가 URL 아는 사람에게 보임.
3. **점검 표 없음 판정이 계약 표 없음으로 번짐**(F11) — 같은 `isMissingContractTable` 을 쓰면 SQL 70번 전 목록의 저장 거래처가 전부 사라짐. → 점검 표 읽기는 따로 try/catch + 표 이름까지 보는 좁은 판정.

알고 감: 새 거래처 열쇠(`new:code:…`)에 거래처 코드가 이미 브라우저로 가고 있음(지금 PC유지보수 22곳은 전부 저장돼 해당 없음 — 손볼지 팀장 판단) · 점검 기록 줄은 고치기가 없음(지우고 다시 적기).

## 7. 하지 않을 것 (범위 밖)

- 점검 주기·밀린 곳·홈 카드 숫자(Q3 답에 따라 다음) · 사진·점검 종류·손본 기기·카톡·네이버 일정(11-20 설계 2단계 나머지).
- works 를 새 열쇠(읽기 전용 창구)로 옮기기(`WORKS_SOURCE.contracts` — 경영지원 답 대기) · works 쓰기 · `it_rental_list` 사본에 주소 칸 더하기.
- IT재고에서 사양 읽기(F5) · 오버홀 기록을 이 화면에서 고치거나 업체를 바꾸기 · 자산번호 없이 올린 오버홀 기록을 S/N·MAC 으로 잇기.
- 소프트웨어 계약 화면·`SwClientModal`·비밀 칸 변경.

## 8. 로그인 붙일 때 · 설명서

- **로그인 붙일 때 같이 막을 곳**: `app/contracts/pcmActions.ts` 전부(이미 `requireUser` — 주소·자산번호·S/N·점검 메모가 나감) · `/contracts?tab=pcm` 화면.
- 이름 = 로그인 이름 → 없으면 화면 "점검한 사람"(localStorage `it_pcm_by` — 본인 확인 아님, 권한 판단에 쓰지 말 것).
- 설명서 `lib/manual/docs/rentalContract.ts` 의 `contracts-pcm`(752줄 근처): "방문 기록은 앞으로" 글을 고치고 꼭지 셋(목록의 주소 · 거래처 창 기기·사양 출처 · 점검 기록 남기기/지우기) + 팁 "고객 PC 에서 CMD 를 돌릴 땐 업체명을 적기", `updated: '2026-12-21'`. key 는 바꾸지 말 것.
