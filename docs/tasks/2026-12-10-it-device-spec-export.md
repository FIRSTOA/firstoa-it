# 영업웹 기기 상세 사양 창구 (`GET /api/export/it-stock/device`) — 설계안 (2026-12-10)

> 기획실 도면우. 코드 0줄, 시트·DB 쓰기 0. 조사는 **코드만**(시트 값·머리줄은 안 읽음 — 칸 이름은 `lib/inventory/sheets.ts` 머리줄 찾기·`lib/overhaulSpec/config.ts` 상수 기준).
> 요청(영업웹 → 사용자 전달): 영업웹 'IT 재고' 화면에서 자산번호를 누르면 IT 웹앱 기기 상세의 사양을 **견적서 칸 순서대로** 보여 주고 견적서에 옮기고 싶음. it-stock/1 의 축약 사양(`I5/13/16/256/X/내장`)으론 견적을 못 씀.
> **사용자 답(2026-12-10)**: Q1 = **추천안** — 시리얼이 다르면 사양 칸을 비우고 "IT 에 확인 필요"만(`DEVICE_SERIAL_MISMATCH = 'blank'`). "응 추천대로 진행해".
> **영업웹 답장(2026-12-10)**: 추천안 동의 · 읽기 키 공유·60초 재사용 좋음 · **응답에 `specStatus` 칸 하나 더**("ok" 사양 있음 / "mismatch" S/N 불일치로 비움 / "none" 기록 없음 — 영업웹은 mismatch·none 이면 [엑셀용 복사]·[견적서에 넣기]를 막고 "IT에 확인 필요") → 더함(DeviceSpecStatus, deviceBuild 한 곳). 창구가 열리면 응답 칸 이름 목록(값 없이)과 시험할 자산번호 1개를 알려 달라고 함.
> 상태: ~~사용자 답 기다림(Q1 하나)~~ → 구현 · 크기 **중간, 한 단계** — 새 파일 4개 + `lib/overhaulSpec/store.ts` 읽기 함수 1개 + 문서. SQL 없음 · IT 화면 없음 · 시트·네이버·카톡 쓰기 없음.
> 앞 설계와의 관계: 읽기 창구 `2026-12-09-it-stock-export.md`(it-stock/1) §3-3 "오버홀 상세 안 보냄"은 **그 창구에선 그대로**. 이번 창구(it-device/1)만 기기 **하나**의 상세 사양을 보냄 — 담당자(작업자) 이름은 여기서도 안 보냄.
> 예시 값은 전부 가짜(A0001·OO상사·홍길동·예시모델).

---

## 사용자에게 물을 것

**Q1. 오버홀 기록의 시리얼번호가 IT재고 시리얼과 다른 기기는, 영업웹에 사양을 어떻게 보낼까요?**
(오버홀 사양 화면에서 빨간 "시리얼이 IT재고와 달라요"가 뜨는 기기 — 자산번호를 잘못 적어 **다른 PC 의 사양**이 붙었을 수 있는 경우)
- **추천: 사양 칸을 비우고 "IT 에 확인 필요"만 보내요.** 다른 PC 사양이 견적서에 들어가는 걸 막아요. 영업은 IT 에 물어보면 되고, IT 가 오버홀 화면에서 기록을 고치면 다음 누름부터 바로 나가요.
- 다른 답: 사양은 그대로 보내고 "시리얼 확인 필요" 경고만 붙여요(영업이 경고를 못 보고 지나가면 틀린 견적이 나갈 수 있어요).
- (답은 코드 한 줄 스위치라, 답 전에 추천안으로 만들어 두고 답에 맞춰 바꿀 수 있어요.)

**알려 드릴 것(질문 아님 — 하실 일 없음)**
- **새 열쇠(키)는 안 만들어요.** 영업웹이 이미 가진 IT 재고 **읽기** 키를 그대로 써요(이유: 결정 DV2).
- 영업웹에 나가는 사양 = IT 웹앱 기기 상세에 보이는 **오버홀 사양**(OS·CPU·메인보드·메모리·그래픽·SSD·HDD·파워/배터리·케이스)과 같은 자료 + 오버홀 사양 화면에 붙여 넣은 새 기록.
  **작업자(담당자) 이름·시리얼·업체명·위치·구입처·매입가·비고·종료일은 안 나가요.**
- IT 에 **원래 없는 칸**(노트북 무게·해상도, 데스크탑 쿨러, 모니터 해상도·밝기·명암비·응답속도·단자·스탠드·구성품)은 빈칸으로 가고 영업웹엔 "IT 에 기록 없음"이라고 알려요. 지어 채우지 않아요.
- 오버홀 화면의 **옛 기록 옮기기(약 1,050줄)를 아직 안 누르셨어도** 이 창구는 IT재고 시트의 상세 사양으로 채워져요. 누르시면 옛 기록에도 시리얼 확인(Q1)이 같이 돼요.
- 돌아와서 아직 손보기 전인 기기(오버홀 대기)는 **지난번 오버홀 사양**이 나가요 → 영업웹에 "지난 임대 전 기록 — 지금과 다를 수 있음" 표시가 같이 가요.
- 목록과 같이 **최대 1분 늦을 수 있어요**(구글시트 읽기 한도 보호).

---

## 결정 표 (DV1~DV18)

| # | 결정 | 이유 |
|---|---|---|
| DV1 | 주소 **`GET /api/export/it-stock/device?assetId=<자산번호>&category=<품목>`**(영업웹 제안 그대로), 헤더 `x-export-key`. 파일 `app/api/export/it-stock/device/route.ts` | 예약 창구(`…/it-stock/reserve`)와 같은 자리 |
| DV2 | **키 = 읽기 키 `IT_STOCK_EXPORT_KEY` 그대로**(새 환경값 없음). 비교는 `lib/stockExport/keyCheck.ts keyMatchesEnv`(목록·예약 창구와 같은 함수) | 같은 호출자(영업웹 서버)·같은 권한(**읽기만**)·같은 자료 등급(내부재고). "키마다 다른 값" 원칙은 **권한이 다른 창구**(쓰기 예약 vs 읽기, 방향이 반대인 확인서 가져오기)를 떼어 놓으려는 것 — 읽기끼리 나누면 막아 주는 건 없고 사용자가 키를 하나 더 만들고·옮기고·바꿀 일만 늘어남. 이 창구만 끄는 길은 DV16 |
| DV3 | **범위 = 내부재고만**(`INTERNAL_STOCK_STATUSES` = 상품화준비중·상품화완료) — 목록 창구와 같음. 상태는 다시 계산 안 함(`listAllAssets` 가 매긴 값). 다른 상태면 404 `not_in_stock` + `status`(예약 창구 실패 본문과 같은 꼴) | 영업웹은 목록에서만 누름 → 내부재고 밖이면 "그 사이 나감" |
| DV4 | `category` **필수**(5품목 — 목록 `devices[].category` 그대로), 그 탭에서만 찾음. 자산번호는 앞뒤 공백만 떼고 **글자 그대로** 비교(목록 `devices[].assetId` 와 같은 글), 1~30자·제어 문자 없음(예약 창구 `RESERVE_ASSET_ID_MAX_SALES` 와 같음) | 같은 번호가 두 탭에 있는 드문 경우에도 답이 하나. 예약 창구와 같은 요청 꼴 |
| DV5 | **시트 읽기 = 이 창구 전용 60초 재사용 사본** — `listAllAssets()`(batchGet **1회** · 다섯 탭 전체 · O~Y 오버홀 펼침 칸까지 Asset 에 들어 있음). 동시에 온 요청은 진행 중 읽기를 같이 기다림, 결과(일부 탭 실패 포함)는 60초 담고 예외(500)는 안 담음 — 목록 창구 serve.ts 와 같은 규칙. **기기 하나씩 시트를 읽지 않음** | 한 줄 읽기 길(`getAssetFromSheets`·`readReservationRow`)은 누를 때마다 1~3회(색인이 식었으면 3회) → 영업 여럿이 누르면 분당 60회 한도(앱 전체 공유)에 닿음. 사본이면 누름 수와 상관없이 **인스턴스마다 1분에 1회** |
| DV6 | 사본에서 못 찾음·내부재고 아님인데 **사본이 15초 넘었으면 한 번만 새로 읽고** 다시 봄(15초 바닥 — 1분 4회 넘게 안 읽음) | 목록(60초 사본, 다른 인스턴스일 수 있음)에 막 보인 기기를 "없음"으로 오래 두지 않게(예약 길 `RESERVE_INDEX_RETRY_AGE_MS` 15초와 같은 생각) |
| DV7 | 사본은 **`lib/stockExport/deviceServe.ts`(server-only)에만**, 이 라우트만 import. 목록 창구 `serve.ts`·`build.ts`·`types.ts` 는 **안 고침**(사본을 둘이 나눠 쓰지 않음) | Vercel 은 라우트마다 다른 함수로 뜰 수 있어 나눠 쓰기가 보장 안 됨 + it-stock/1 회귀 위험 0. "구글시트 읽은 결과 캐시 금지"의 예외가 **영업웹 창구 두 곳**이 됨 → CLAUDE.md 에 적고 qa 가 grep(팀장 확인 지점) |
| DV8 | 앱 DB 오버홀 기록 = **요청마다** `lib/overhaulSpec/store.ts` 새 함수 `readOverhaulLatestForExport(assetKey)` 한 번(필요한 칸만, `limit 1`, 색인 `it_overhaul_specs_asset_latest_idx` 그대로). 60초 사본에 안 넣음. 노트북·데스크탑일 때만 부름 | 오버홀 화면에 붙여 넣은 사양이 바로 보여야 함. 한 줄 약 1KB. store.ts 가 이 표를 읽는 유일한 파일(오버홀 규칙) — 기존 `readOverhaulLatestByKeys` 는 목록 칸 전부(작업자 이름·원문 시리얼·저장한 사람)를 읽어서 좁은 함수를 따로 |
| DV9 | **specFrom 고르기**(노트북·데스크탑만): 후보 ⓐ 앱 DB 그 기기 가장 최근 기록(취소 안 된 것, 날짜 → 만든 순) ⓑ IT재고 줄의 O~Y 펼침. **부품 글이 한 칸이라도 있는 후보만**. 둘 다 있으면 **날짜가 늦은 쪽**, 같거나 시트 날짜를 못 읽으면 앱 DB. 하나만 있으면 그것, 없으면 `none`. **한 기록만 씀**(두 기록 칸을 섞지 않음 — 측정한 날이 다름) | 요청은 "앱 DB → 시트 → none" 순서. 그런데 전환기엔 시트에 직접 붙인 새 줄이 앱 DB 에 아직 없을 수 있음(들여오기는 오버홀 화면을 열 때만) → 순서만 보면 옛 기록을 줌. 날짜로 고르면 늘 가장 최근 측정이고, 날짜가 같으면 원본인 앱 DB |
| DV10 | **specAt** = 고른 기록의 오버홀 날짜 `'YYYY-MM-DD'` — 앱 DB `overhaul_date` / 시트는 O 칸 글(`yyyy. m. d`)을 `parseOverhaulDateText` 로(못 읽으면 null). `none` 이면 null | 같은 함수가 오버홀 들여오기에서 이미 씀 |
| DV11 | **시리얼은 서버 안에서 "같은 PC 인가" 확인에만** — `checkSerial(기록 serial_raw, IT재고 시리얼)`(오버홀 화면과 같은 순수 함수). 응답·로그엔 시리얼 없음. `different` 면 Q1(추천 = 사양 칸 전부 비움 + `specFrom:'none'` + 경고 `serial_mismatch`, 다른 답 = 그대로 + 경고 `serial_check_needed`). same·close·조립PC 기본값·한쪽 빈칸은 그대로 씀. 스위치 `DEVICE_SERIAL_MISMATCH = 'blank' \| 'warn'` | 기기 맞추기 열쇠는 자산번호(`overhaulAssetKey` — 오버홀 기록과 같은 열쇠). 시리얼은 "다른 PC 기록"을 걸러 내는 검사. **시트 펼침(O~Y)엔 시리얼 칸이 없어** 시트 쪽은 검사 못 함(R3 — 알고 감) |
| DV12 | **지난 임대 전 기록 경고** `spec_before_return`: IT재고 비고의 날짜 토막(회수·출고)으로 "마지막으로 들어온 날"을 `findBaseDate`(반출 보고·이동 기록 없이 — 빈 배열)로 잡고 `judgeVerdict(specAt, …)` 가 `before`·`same_day` 면 경고. 사양은 그대로 보냄 | 오버홀 대기 기기의 흔한 경우. 오버홀 화면과 같은 함수, 시트·DB 추가 읽기 0(오버홀 화면 판정보다는 약함 — R11) |
| DV13 | `brand`·`model`·`specLabel`·`screen`·`status` 는 늘 **IT재고 줄**에서. 부품 칸만 specFrom 에서 | 기기 정체는 IT재고가 기준(목록과 같은 글) |
| DV14 | 칸 = 견적서 이름 그대로, **늘 같은 칸 전부**(해당 없으면 `''`). IT 에 원래 없는 칸은 응답에 만들지 않고 **`notTracked`** 목록으로(품목마다 고정). 사람이 적은 글은 제어 문자 떼고 300자에서 자름 | 영업웹이 "이 기기는 비어 있음"과 "IT 가 원래 안 적음"을 나눠 보여 줄 수 있음. 나중에 IT 가 칸을 갖게 되면 칸 더하기(schema 1 그대로) |
| DV15 | 응답 `schema: 'it-device/1'`. 200·400·401·404·405·429·503·500, **전부 `Cache-Control: no-store`, CORS 헤더 없음**, GET 만(그 밖 405 + `Allow: GET` — 예약 창구처럼 직접 답해 no-store 유지). 칸 더하기는 1 그대로, 빼거나 뜻 바꾸면 `it-device/2` + 영업웹에 먼저 | 목록 창구와 같은 꼴 |
| DV16 | 끄기: 키를 지우면 목록 창구와 **같이** 꺼짐(503). **이 창구만** 끄기 = `lib/stockExport/deviceTypes.ts` `DEVICE_EXPORT_ENABLED = false` 한 줄 커밋 → 503 `not_configured` | 환경값을 하나 더 두지 않음 |
| DV17 | 폭주 막기: 키가 맞은 요청을 **인스턴스마다 최근 60초 120회** 넘으면 429 `rate_limited` + `Retry-After: 60`(메모리 셈 — DB 안 씀) | 시트는 DV5 로 이미 막힘. Supabase 한 줄 읽기·함수 시간 보호용 안전장치(영업웹 약속 = 누를 때만·같은 기기 60초 안 다시 안 부름) |
| DV18 | 로그 = `[it-stock-device] <HTTP> <code> from=<specFrom\|-> reused=<true\|false> <ms>ms` 만 — **자산번호·키·값·본문·IP 없음**, Supabase 오류는 code 만 | 목록·예약 창구 규칙 |

**팀장 확인 지점(사용자에게 안 물음)**: DV2(읽기 키 재사용) · DV7(시트 사본 예외가 두 곳) · DV9(요청의 "순서" 대신 "날짜가 늦은 쪽").

---

## 1. 칸마다 IT 쪽 근거 (①) — 실제로 있는 칸만

근거 표기: **DB** = 앱 DB `it_overhaul_specs` 그 칸 · **시트** = IT재고 그 품목 탭 줄(`listAllAssets` → `Asset`, 머리줄 찾기는 `sheets.ts buildHeaderMap`) · 노트북·데스크탑의 O~Y 는 오버홀 시트 '오버홀사양' A·M·D~L 을 XLOOKUP 으로 펼친 칸(같은 자산번호의 **맨 아래 줄**).

### 1-1 공통 (5품목)

| 칸 | 근거 | 값 꼴 · 주의 |
|---|---|---|
| `assetId` | 시트 '자산번호'(`Asset.assetId`) | 목록 창구와 같은 글 |
| `category` | 찾은 탭 = 요청 category | `노트북`·`데스크탑`·`모니터`·`빔프로젝트`·`기타주변기기` |
| `status` | `Asset.status` | `상품화완료` · `상품화준비중`(다시 계산 안 함) |
| `brand` | 시트 '제조사'(`Asset.brand`) | 사람이 적은 글(`조립PC` 포함) |
| `model` | 시트 '모델명'(`Asset.model`) | 조립PC 는 `데스크탑`처럼 종류 이름뿐일 수 있음 — 그대로 보냄 |
| `specLabel` | 시트 B '사양'(`Asset.specLabel`) | 목록 창구와 같은 축약 사양. 모니터는 `제조사 인치`(시트 수식) |
| `os` | 노트북·데스크탑: **DB** `os` / **시트** 'OS'(`Asset.os`, Q) — 그 밖 `''` | DB 꼴 `Windows 11 Pro`(앞 `Microsoft ` 뗌). 시트 들여온 옛 기록은 사람 글 |

### 1-2 노트북

| 칸 | 근거 (DB / 시트) | 값 꼴 · 주의 |
|---|---|---|
| `cpu` | `cpu` / 'CPU'(`Asset.cpu`, R) | DB: `인텔 코어 i5-1155G7 (11세대) 4코어 8스레드`(코드명 안 넣음 — 오버홀 V7) · 라이젠 `AMD 라이젠 5 5600U 6코어 12스레드` |
| `memory` | `memory` / '메모리'(`Asset.ram`, T) | DB: `삼성 DDR4-3200 8GB × 2 (총 16GB)`(용량이 다르면 `8GB × 1 + 16GB × 1`) |
| `gpu` | `gpu` / '그래픽카드'(`Asset.gpu`, U) | DB: 실제 그래픽 **이름 하나**(외장 우선, 원격·가상 화면 어댑터 뺌) — PC 가 알려 준 영문 이름 |
| `ssd` | `ssd` / 'SSD'(`Asset.ssd`, V) | DB: **첫 저장장치** `모델 (512GB)`(용량은 표기 급으로 맞춤) |
| `hdd` | `hdd` / 'HDD'(`Asset.hdd`, W) | DB: **나머지 저장장치**(` / ` 로 이음) — 둘째가 SSD 여도 여기(시트 관례). 하나뿐이면 `''` |
| `power` | `power` / 'POWER'(`Asset.power`, X) | **사람이 적는 칸**(시트 'POWER/배터리' — 실측 약 73% 채움) — 꼴 일정하지 않음 |
| `screen` | 시트 '화면크기'(`Asset.screen`, D — 시트가 모델명으로 '품목항목' 탭에서 찾는 수식) | `NN인치` — **크기만, 해상도 없음**. 시트 `-` 는 `''` |
| (무게) | **IT 에 없음** | `notTracked: ['weight']` |

노트북엔 `mainboard`·`case` 를 `''` 로 보냄(요청에 없음 — DB `board` 는 노트북이면 메인보드가 아니라 PC 제조사·모델 글이라 헷갈림).

### 1-3 데스크탑

| 칸 | 근거 (DB / 시트) | 값 꼴 · 주의 |
|---|---|---|
| `cpu`·`memory`·`gpu`·`ssd`·`hdd` | 노트북과 같음 | 같음 |
| `mainboard` | `board` / '메인보드'(`Asset.motherboard`, S) | **PC 가 스스로 알려 준 제조사+모델**(`[제조사 및 모델]`) — 조립PC 는 보드 이름이거나 `To be filled by O.E.M.` 같은 기본 글자, 완제품 PC 는 **완제품 모델명**일 수 있음 |
| `case` | `case_name` / '케이스'(`Asset.caseName`, Y) | **사람이 적는 칸**(실측 약 81% 채움) |
| `power` | `power` / 'POWER'(X) | **사람이 적는 칸** |
| `screen` | — | `''`(데스크탑 탭엔 화면크기 칸 없음) |
| (쿨러) | **IT 에 없음** | `notTracked: ['cooler']` |

### 1-4 모니터 · 빔 · 기타주변기기

| 품목 | 보내는 것 | IT 에 없음(`notTracked`) |
|---|---|---|
| 모니터 | `screen` = 시트 '화면크기'(A — 수식, `NN인치`) + 공통 칸. 부품 칸 전부 `''`, `specFrom:'none'` | `resolution`·`brightness`·`contrast`·`response`·`ports`·`stand`·`accessories` — **"상세정보 한 칸 글"도 없음**(B 사양은 `제조사 인치` 수식뿐, '품목항목' 탭도 모델 → 인치만) |
| 빔프로젝트 | `screen` = 시트 '화면크기'(값) + 공통 칸 | 요청 없음(`[]`) |
| 기타주변기기 | 공통 칸만 | 요청 없음(`[]`) |

### 1-5 specFrom · specAt (②)

```
노트북·데스크탑만 (그 밖 = none, specAt null, 앱 DB 안 읽음)
  rec   = readOverhaulLatestForExport(overhaulAssetKey(assetId))   // 실패 → rec 없음 + 경고 overhaul_db_unavailable
  dbC   = rec 의 부품 9칸(os·cpu·board·memory·gpu·ssd·hdd·power·case_name) 중 하나라도 글 → { date: rec.overhaul_date }
  shC   = Asset 의 os·cpu·motherboard·ram·gpu·ssd·hdd·power·caseName 중 하나라도 글 → { date: parseOverhaulDateText(Asset.overhaulDate) }
  고름  = 둘 다 → shC.date && (!dbC.date || shC.date > dbC.date) ? 'sheet' : 'overhaul'
          하나 → 그것 / 없음 → 'none'
  'overhaul' 이면 checkSerial(rec.serial_raw, Asset.serialNo).state === 'different'
          → blank(추천): 부품 칸 전부 '' · specFrom 'none' · specAt null · 경고 serial_mismatch
          → warn       : 그대로 · 경고 serial_check_needed
  specFrom ≠ 'none' 이면 base = findBaseDate({ assetId, serials: [], history: Asset.history, withdrawals: [], movements: [], today })
          judgeVerdict(specAt, base, today).state ∈ { before, same_day } → 경고 spec_before_return
```
- 오버홀 기록의 **품목 칸**(category '' · 노트북 · 데스크탑)은 안 봄 — 자산번호가 같으면 그 기기 기록(오버홀 화면과 같음). 모니터 등 PC 아닌 탭이면 DB 를 아예 안 읽음.
- 시트 펼침은 "같은 자산번호의 맨 아래 줄"(오버홀 M12) — 사람이 옛 날짜 줄을 아래에 붙이면 그 줄이 보임(IT 상세 화면도 같음).

---

## 2. 응답 모양 (⑥) — `schema: 'it-device/1'`

```ts
// lib/stockExport/deviceTypes.ts (타입·상수만)
export const DEVICE_EXPORT_SCHEMA = 'it-device/1' as const;
export const DEVICE_EXPORT_ENABLED = true;                       // DV16 — 이 창구만 끄기
export const DEVICE_SERIAL_MISMATCH: 'blank' | 'warn' = 'blank';  // DV11·Q1
export const DEVICE_REUSE_MS = 60_000;          // DV5
export const DEVICE_MISS_REREAD_MS = 15_000;    // DV6
export const DEVICE_RATE_PER_MIN = 120;         // DV17
export const DEVICE_TEXT_MAX = 300;             // DV14
export const DEVICE_ASSET_ID_MAX = 30;          // DV4

/** 품목마다 IT 에 원래 없는 칸(응답 칸으로 안 만듦) */
export const DEVICE_NOT_TRACKED: Record<'노트북'|'데스크탑'|'모니터'|'빔프로젝트'|'기타주변기기', readonly string[]> = {
  노트북: ['weight'],
  데스크탑: ['cooler'],
  모니터: ['resolution', 'brightness', 'contrast', 'response', 'ports', 'stand', 'accessories'],
  빔프로젝트: [],
  기타주변기기: [],
};

export type DeviceExportDevice = {
  assetId: string; category: string; status: string;
  brand: string; model: string; specLabel: string;
  os: string; cpu: string; mainboard: string; memory: string; gpu: string;
  ssd: string; hdd: string; case: string; power: string;
  screen: string;
};

export type DeviceExportWarning =
  | 'serial_mismatch'          // 오버홀 기록 시리얼 ≠ IT재고 시리얼 → 부품 칸 비움(Q1 추천)
  | 'serial_check_needed'      // 같은 경우인데 Q1 = 경고만
  | 'spec_before_return'       // 사양 날짜 ≤ 마지막으로 들어온 날(지난 임대 전 기록일 수 있음)
  | 'overhaul_db_unavailable'; // 앱 DB 를 못 읽어 IT재고 시트 상세 사양만 봄

export type DeviceExportOk = {
  ok: true;
  schema: typeof DEVICE_EXPORT_SCHEMA;
  readAt: string;     // IT재고 시트를 실제로 읽은 시각(ISO) — 재사용이면 그 전 시각
  servedAt: string;
  reused: boolean;
  device: DeviceExportDevice;
  specFrom: 'overhaul' | 'sheet' | 'none';
  specAt: string | null;           // 'YYYY-MM-DD'
  warnings: DeviceExportWarning[];
  notTracked: string[];
};

export type DeviceExportFailCode =
  | 'bad_request' | 'unauthorized' | 'not_found' | 'not_in_stock'
  | 'rate_limited' | 'not_configured' | 'sheet_unavailable' | 'internal';

export type DeviceExportFail = {
  ok: false;
  schema: typeof DEVICE_EXPORT_SCHEMA;
  code: DeviceExportFailCode;
  message: string;                       // 쉬운 말 한 줄(값 없음)
  field?: 'assetId' | 'category' | 'method';
  status?: string;                       // not_in_stock 일 때 지금 상태(예 '임대중')
  retryAfterSec?: number;
};
```

| HTTP | code | 언제 | 헤더 |
|---|---|---|---|
| 200 | — | 찾음(사양이 없어도 200 — `specFrom:'none'`) | no-store |
| 400 | `bad_request` | assetId 없음·30자 넘음·제어 문자 / category 가 5품목 밖(`field`) | no-store |
| 401 | `unauthorized` | 키 없음·틀림(구분 안 함) | no-store |
| 404 | `not_found` | 그 품목 탭에 그 자산번호 없음(DV6 다시 읽기 뒤에도) | no-store |
| 404 | `not_in_stock` | 있지만 내부재고 아님(+ `status`) | no-store |
| 405 | `bad_request`(`field:'method'`) | GET 말고 | no-store · `Allow: GET` |
| 429 | `rate_limited` | DV17 | no-store · `Retry-After: 60` |
| 503 | `not_configured` | 키 없음·32자 미만 / 시트 설정 없음 / Supabase 모드(`DATA_SOURCE !== 'sheets'`) / `DEVICE_EXPORT_ENABLED=false` | no-store |
| 503 | `sheet_unavailable` | 요청 품목 탭을 못 읽음(429 등 — **못 읽은 탭을 "없음"으로 보지 않음**) · (2026-12-10 더함) 읽기가 15초 안에 안 끝남(message "…오래 걸리고 있어요…" — 읽기는 계속, 끝나면 재사용) | no-store · `Retry-After: 60` |
| 500 | `internal` | 예상 못 한 예외 | no-store |

순서: 설정(503) → 키(401) → 폭주(429) → 요청 검사(400) → 사본(503/500) → 찾기(404) → 앱 DB(실패는 경고만) → 만들기 → 200.
Supabase 설정이 없어도 창구는 켬(앱 DB 만 못 읽음 → `overhaul_db_unavailable`).

### 2-1 안 보내는 칸 (명시 — build 가 칸 이름을 적어 옮겨 담으므로 저절로 안 나감)

| 칸 | 왜 |
|---|---|
| 시리얼(`Asset.serialNo`·DB `serial_raw`·`serial_check`) | 요청 "빼 달라". 같은 PC 확인에만 씀(DV11) |
| 업체명·종료일(`clientName`·`endDate`) | 요청 "빼 달라" — 임대처 |
| 위치(`location`)·놓은 선반(DB `placed_location`) | 요청 "빼 달라"·준비중 위치엔 사람 글 |
| 구입처·구매단가(`vendor`·`purchasePrice`) | 요청 "빼 달라" — 매입가 |
| **담당자**(IT재고 P = 오버홀 작업자 이름)·DB `worker`·`created_by`·`voided_by` | 요청 "빼 달라" — 직원 이름 |
| **비고**(`history`) | 회수·출고 꼬리에 업체명 섞임(목록 창구와 같은 이유). `spec_before_return` 판정에만 쓰고 글은 안 보냄 |
| **예약자·예약일**(`reservedBy`·`reservedAt`·`reservedVia`) | 목록 창구에 이미 있음 — 같은 화면이 이미 가짐, 보내는 곳은 한 곳으로 |
| 구분코드·CPU종류·사양분류·용도구분·새기기·악성 | 목록 창구에 있음(요청 없음) |
| 오버홀 원문·DB id·raw_format·raw_hash·spec_label(DB)·spec_unknown·mirror_*·sheet_fingerprint·취소 칸 | 내부 기록. 원문엔 직원 이름·호스트 이름이 섞일 수 있음(rawStore 는 아예 안 부름) |
| IT재고 O 칸 원문(`overhaulDate`) | `specAt` 으로만(정리한 날짜) |

---

## 3. 조사 — 코드로 확인한 것

- **IT 웹앱 기기 상세가 사양을 읽는 곳**: `components/AssetDetailModal.tsx`(259~270줄) — 목록이 이미 읽은 `Asset` 그대로(오버홀날짜·담당자·OS·CPU·메인보드·메모리·그래픽카드·SSD·HDD·POWER·케이스·용도구분). 즉 **IT재고 시트 O~Y 펼침**. 앱 DB(`it_overhaul_specs`)는 아직 안 봄(오버홀 설계 M18 — §12 시트 끊기 단계에서 바꿀 예정).
- **`listAllAssets` 가 읽는 범위**: batchGet `ranges = 탭 이름`(탭 전체) → `mapRowToAsset` 이 펼침 칸까지 채움. 머리줄 찾기: 'OS'·'CPU'·'SSD'·'HDD'·'POWER' 는 **글자 정확히**, '메모리'·'메인보드'·'그래픽카드'·'케이스'·'담당자'·'오버홀'·'화면크기' 는 **포함**. → 시트 쪽 상세 사양은 **추가 읽기 0**.
- **모니터 탭**: 화면크기(A 수식)·사양(B = 제조사+화면크기 수식)·모델명·제조사뿐(설계 `2026-12-03-receiving-gubun-stats.md`·`2026-11-27-pc-spec-edit.md` 실측). 해상도·밝기 등 칸 없음.
- **앱 DB**: 한 줄 = 기기·하루 한 측정. 부품 칸 os·cpu·board·memory·gpu·ssd·hdd(원문에서 읽음 — `summary.ts partsOf`), power·case_name(사람), worker(작업자 이름), serial_raw, overhaul_date. 읽기·쓰기는 `store.ts` 한 곳(원문은 `rawStore.ts` 한 곳). 가장 최근 찾기 색인 `it_overhaul_specs_asset_latest_idx (asset_key, overhaul_date desc nulls last, created_at desc) where voided_at is null` 있음.
  지금 든 것 = 앱에 붙여 넣은 기록 + 자동 들여오기(모르는 시트 줄 50 이하일 때) — 옛 1,047줄은 사용자가 아직 안 옮김. 거울 꺼짐 → **앱에만 있는 새 기록은 IT재고 O~Y(= IT 상세 화면)에 아직 안 보임**(R2).
- **재사용할 순수 함수**: `lib/overhaulSpec/judge.ts` `checkSerial`·`findBaseDate`·`judgeVerdict`·`kstTodayOf`(import = config·specLabel·status·serialKey — 전부 순수), `config.ts` `overhaulAssetKey`·`parseOverhaulDateText`, `lib/stockExport/keyCheck.ts`, `lib/filters.ts INTERNAL_STOCK_STATUSES`, `lib/inventory/tabRead.ts isQuotaFailure`.
- **비슷한 기존 것**: 목록 창구 `deviceOf`(축약 사양만 — 확장하면 목록 응답이 커지고 it-stock/1 §3-3 을 깨므로 새 창구가 맞음), 예약 창구 한 줄 읽기(쓰기라 시트를 새로 읽어야 하지만 이 창구는 읽기라 사본으로 충분).

---

## 4. 단계 — 한 단계 (작업 분해)

ui-designer·db-schema·sql-review·integration-rules **없음**: 화면 없음 · SQL 없음(있는 색인으로 select 하나) · 시트·네이버·카톡에 **쓰는** 코드 0.

### 4-1 흐름 (서버, 요청 하나)
1. 설정 확인 — `DEVICE_EXPORT_ENABLED` · 읽기 키 32자↑(`exportKeyConfigured('IT_STOCK_EXPORT_KEY')`) · `DATA_SOURCE==='sheets'` · `isInventorySheetConfigured()` → 아니면 503.
2. 키 — `keyMatchesEnv(헤더, 'IT_STOCK_EXPORT_KEY')` → 아니면 401.
3. 폭주 셈(DV17) → 429.
4. 요청 검사(DV4) → 400.
5. 사본 `getDeviceSnapshot()`(DV5) → 요청 품목 탭이 `failed` 면 503 `sheet_unavailable`.
6. 찾기 → 없거나 내부재고 아님 + 사본 15초↑ → 다시 읽어 한 번 더(DV6) → 404 `not_found` / `not_in_stock`.
7. 노트북·데스크탑이면 `readOverhaulLatestForExport` (실패·표 없음·Supabase 설정 없음 → 경고).
8. `buildDeviceExport({ asset, record, recordFailed, now })`(순수) → 200.
9. 로그 한 줄(DV18).

영업웹 쪽 흐름(화면은 영업웹 몫, PC·핸드폰 같음): 'IT 재고' 목록 → 자산번호 누름 → 영업웹 서버가 이 창구 → 견적서 칸 순서로 상세 + `specAt`("오버홀 2026-12-01 기록") + 경고 → [견적서에 옮기기].

### 4-2 developer (1명, sonnet) — 파일

| 파일 | 할 일 |
|---|---|
| `lib/stockExport/deviceTypes.ts` (새) | §2 타입·상수(실행 코드 없음). 머리 주석: 안 보내는 칸(§2-1) — 여기 타입에 칸을 만들지 말 것 |
| `lib/stockExport/deviceBuild.ts` (새, **순수** — server-only 아님, import = deviceTypes·`lib/overhaulSpec/judge`·`config`·`lib/filters`·`lib/types` 타입) | `buildDeviceExport(input)` → `{ device, specFrom, specAt, warnings, notTracked }`. §1-5 고르기, 품목별 칸 채우기(§1), 제어 문자 떼기·300자, `notTracked = [...DEVICE_NOT_TRACKED[category]]`. **Asset·기록 객체를 `...` 로 펼치지 말 것 — 칸 이름을 적어 옮겨 담음**(목록 창구 build.ts 와 같은 규칙). 입력 기록 타입은 좁은 타입(`{ overhaulDate, os, cpu, board, memory, gpu, ssd, hdd, power, caseName, serialRaw, createdAt }`) |
| `lib/stockExport/deviceServe.ts` (새, server-only) | ① 설정 확인 ② 60초 사본 + 진행 중 Promise 공유 + `refreshIfOlderThan(15초)`(DV5·DV6) — `listAllAssets` 를 감싸거나 고치지 않고 부르기만 ③ 폭주 셈(배열 시각, 60초 창) ④ 앱 DB 읽기(store 함수 부르기, 오류는 code 만 경고 로그) ⑤ 200·실패 본문 만들기. 머리 주석: **"app/api/export/it-stock/device/route.ts 만 import — IT 화면·서버 액션·홈·다른 라우트 금지"** |
| `app/api/export/it-stock/device/route.ts` (새) | `GET` + 그 밖 방식 405(예약 라우트처럼), `dynamic='force-dynamic'`, `maxDuration = 30`, 순서 §4-1, `json()` 헬퍼(no-store), 로그 DV18. 예외는 `catch` → 500(이름만 로그) |
| `lib/overhaulSpec/store.ts` | 함수 하나 더함: `readOverhaulLatestForExport(assetKey: string)` → 좁은 기록 \| null. select = `overhaul_date,os,cpu,board,memory,gpu,ssd,hdd,power,case_name,serial_raw,created_at` **만**(worker·created_by·원문·mirror 안 읽음), `.eq('asset_key', key).is('voided_at', null).order('overhaul_date', {ascending:false, nullsFirst:false}).order('created_at', {ascending:false}).limit(1)`. 오류 = 기존 `storeFail`(code 만). 다른 함수는 안 고침 |

**개발 중 검사(저장소 밖 스크래치, 예전처럼 tsc 로 옮겨 적어 Node)** — `buildDeviceExport` 만:
1. 가짜 Asset(비고 `25.12.01 OO상사 회수`, 시리얼 `SN-TEST-1`, 업체명 `OO상사`, 구매단가 `123456`, 구입처 `OO유통`, 위치 `C2`, 담당자 `홍길동`, 예약자 `홍길순`) + 가짜 기록(작업자 칸이 있어도) → `JSON.stringify` 에 `OO상사`·`SN-TEST-1`·`123456`·`OO유통`·`홍길동`·`홍길순` **하나도 없음**, 키 이름 `serialNo`·`history`·`clientName`·`location`·`vendor`·`purchasePrice`·`manager`·`worker`·`reservedBy` 없음.
2. 고르기: DB 날짜 > 시트 → overhaul · 시트 > DB → sheet · 같은 날 → overhaul · 시트 날짜 못 읽음 → overhaul · DB 부품 전부 빈칸 + 시트 있음 → sheet · 둘 다 없음 → none.
3. 시리얼: different → blank(부품 전부 `''`·none·serial_mismatch) / warn 스위치 → 그대로 + serial_check_needed · same·close·`Default`·IT재고 빈칸 → 그대로·경고 없음.
4. `spec_before_return`: 비고 회수 토막 날짜 > specAt → 경고, 같은 날 → 경고, 앞 → 없음, 비고에 날짜 없음 → 없음.
5. 모니터 → screen 만·부품 `''`·none·notTracked 7개 / 데스크탑 → screen `''`·mainboard·case 채움 / 노트북 → mainboard·case `''`.
6. 300자 넘는 글·제어 문자 → 잘림·뗌.

### 4-3 qa-checker (sonnet)
- `npx tsc --noEmit`, `npm run build`(prebuild 포함) 통과.
- 범위: 바뀐 파일 = §4-2 + 문서(§4-5)뿐. **`lib/stockExport/serve.ts`·`build.ts`·`types.ts`, `app/api/export/it-stock/route.ts`·`reserve/route.ts`, `lib/inventory/sheets.ts` 안 바뀜**. store.ts 는 함수 하나 더한 것뿐(기존 함수 diff 0).
- `grep -r "stockExport/deviceServe"` → device route 하나뿐. `grep -r "stockExport/serve"` → 목록 route 하나뿐(그대로).
- deviceBuild.ts·route 응답 만들기: `...asset`·`...a`·`...rec`·`...row` 펼치기 없음.
- 모든 응답 갈래(400·401·404·405·429·503·500)에 `Cache-Control: no-store`, `Access-Control-*` 없음.
- 로그 줄에 자산번호·헤더 값·본문 없음. 코드·문서·주석에 키 값·실제 거래처·사람 이름·시트 ID·실제 자산번호 없음.
- 핸드폰 화면: 해당 없음(IT 화면 변화 없음).

### 4-4 deploy-check (haiku) — 배포 전후
- 전: qa 결과 + 커밋에 `.env*`·키 값 없음.
- 후: 키 없이 `GET …/device?assetId=A0001&category=노트북` → **401**(읽기 키가 이미 켜져 있으므로) · 그 자리에서 만든 무작위 일회용 키 → **401** · `-I` 로 `cache-control: no-store` · `OPTIONS`·`POST` → 405 + no-store, `access-control-allow-origin` **없음** · 목록 창구 `/api/export/it-stock` 키 없이 → 401(회귀 없음).
- **맞는 키로 부르는 건 우리가 안 함**(키를 모름) → 영업웹 첫 호출 보고(§7 "알려 줄 것")로 확인.

### 4-5 팀장 (문서)
- `CLAUDE.md` "영업웹 IT 재고 창구" 절에 소절 **"기기 상세 창구 (`GET /api/export/it-stock/device`) — it-device/1"**: 읽기 키 공유 · 내부재고만 · specFrom 날짜 규칙 · 시리얼은 확인만 · 안 보내는 칸(담당자·비고·예약 포함) · **deviceServe.ts 는 이 라우트만 import, 60초 사본 = "시트 캐시 금지" 예외 두 번째** · build 펼치기 금지 · 끄기(`DEVICE_EXPORT_ENABLED`) · it-stock/1 §3-3 은 그대로. "속도" 절의 예외 문장도 "영업웹 창구 두 곳"으로.
- `lib/releases.ts` 맨 위: "영업웹에서 IT 재고 기기를 누르면 오버홀 상세 사양(CPU·메모리·저장장치 등)을 볼 수 있게 했어요 — 작업자 이름·시리얼·업체명은 안 나가요, 최대 1분 늦을 수 있어요."
- 설명서: `lib/manual/docs/overhaul.ts` 에 한 줄 "여기 저장한 사양은 영업웹 견적 화면에도 보여요(작업자 이름은 안 나감) — 시리얼이 빨간 기기는 영업웹엔 사양이 안 나가요(Q1 추천일 때)" + `updated`. `lib/manual/docs/inventory.ts` 영업웹 창구 꼭지가 있으면 한 줄 + `updated`.
- 커밋 본문 `투입:` 줄 — 실제로 부른 직원만.

---

## 5. 위험 · 열린 질문

열린 질문은 맨 위 Q1 하나.

| # | 위험 | 대응 |
|---|---|---|
| R1 | 키가 새면 기기별 부품 사양까지 보임 | 이름·시리얼·업체·매입가·위치·비고는 애초에 안 나감. 키 바꾸기는 목록 창구 §6-3 그대로(한 번에 둘 다 바뀜) |
| R2 | **전환기엔 IT 상세 화면과 영업웹 사양이 다를 수 있음** — 앱에 붙여 넣은 새 기록은 거울이 꺼져 IT재고 O~Y(IT 상세)에 안 보이는데 영업웹엔 나감 | 영업웹이 `specFrom`·`specAt` 을 보여 줌. IT 직원이 다르다고 하면 "오버홀 사양 화면 기록이 더 새 것". 근본은 오버홀 §12 1단계(IT 상세도 앱 DB 최신 기록) — 이번 범위 밖, 다음 후보 |
| R3 | 시트 펼침(O~Y)은 시리얼 칸이 없어 다른 PC 기록인지 못 봄 | 옛 기록을 앱으로 옮기면(오버홀 화면 버튼) 그 기록부터는 DB 경로라 검사됨. 그 전엔 IT 상세 화면과 같은 수준 |
| R4 | 사람이 적는 칸(power·case·시트에서 온 부품 글)에 이상한 글 | 부품 칸에 이름을 적는 관례 없음(받아들임). 제어 문자 떼고 300자. 이상하면 그 칸 빼고 `it-device/2` |
| R5 | `mainboard` 가 보드 이름이 아닐 수 있음(완제품 = PC 모델명, 조립PC = 기본 글자) | 영업웹 답장에 적음 — 견적에 옮기기 전 사람이 봄 |
| R6 | 시트 펼침은 "맨 아래 줄"이라 날짜순이 아닐 수 있음(오버홀 M12) | IT 상세 화면과 같은 동작. DV9 의 날짜 비교는 그 줄 날짜로 |
| R7 | 최대 1분 늦음 + 인스턴스마다 사본이 달라 목록과 상세가 잠깐 어긋남 | DV6(못 찾으면 15초 바닥으로 다시 읽기). 응답 `readAt` |
| R8 | "시트 캐시 금지" 예외가 둘이 됨 → 언젠가 IT 화면이 이 사본을 import 할 위험 | 파일 머리 주석 + CLAUDE.md + qa grep(목록 창구와 같은 장치) |
| R9 | `hdd` 칸에 SSD 가 들어갈 수 있음(둘째 저장장치 관례) | DB 글엔 모델 이름이 있어 구분 가능 — 답장에 적음 |
| R10 | 오버홀 대기 기기의 지난 사양 | `spec_before_return` 경고(DV12) |
| R11 | `spec_before_return` 은 비고 날짜만 봄(반출 보고·이동 기록 안 봄) — 비고에 날짜가 없으면 경고 없음 | 오버홀 화면 판정보다 약함을 알고 감. 반출 보고 회수도 비고 꼬리(`yy.mm.dd 업체 회수`)를 남기므로 대부분 잡힘 |
| R12 | 폭주 셈이 인스턴스마다 따로 | 안전장치일 뿐(시트는 DV5 가 막음). 진짜 막기는 키 바꾸기 |
| R13 | 로그인을 붙일 때 | `/api/export/*` 예외(이미 CLAUDE.md 에 있음) — 이 창구도 키로만 |

---

## 6. 하지 않을 것 (범위 밖)

- 영업웹 화면·견적서 옮기기 코드(영업웹 몫 — §7 지침만).
- IT 웹앱 기기 상세를 앱 DB 기록으로 바꾸기(오버홀 §12 1단계 — 따로), 오버홀 시트 거울 켜기, 옛 기록 들여오기 대신 누르기.
- IT 에 없는 칸 새로 만들기: 노트북 무게·해상도, 데스크탑 쿨러, 모니터 상세 사양표(모델별 해상도·밝기 등 — 필요해지면 따로 설계: 모델 단위 표).
- 원문의 `[배터리 상태]` 블록을 읽어 power 채우기(오버홀 파서 고침 — 따로).
- 목록 창구(it-stock/1)에 상세 칸 더하기, 여러 기기 한 번에 묻기(묶음 요청), 쓰기.
- 영업웹이 짐작해 채우는 것 허용(지침에 금지로 적음).

---

## 7. 영업웹에 보낼 답장 초안

아래 "여기부터"~"여기까지"를 영업웹 담당(또는 영업웹 Claude)에게 그대로 붙여 넣으세요. 키 값은 이 글에 없어요 — **새 키가 없으니 따로 보낼 것도 없어요**(지금 쓰는 IT 재고 읽기 키 그대로).

----- 여기부터 -----

# IT 웹앱 "기기 상세 사양 창구" 연결 지침 (영업웹용, 2026-12-10, schema `it-device/1`)

요청하신 기기 상세 창구를 엽니다. 제안하신 주소·방식 그대로이고, 키는 **지금 쓰는 IT 재고 읽기 키(`it-stock/1` 에 쓰는 것) 그대로** 쓰시면 됩니다 — 새 키 없음.

## 1. 부르는 법
- `GET https://firstoa-it.vercel.app/api/export/it-stock/device?assetId=<자산번호>&category=<품목>`
  - `assetId` = `it-stock/1` 의 `devices[].assetId` 그대로(`encodeURIComponent`), `category` = `devices[].category` 그대로(`노트북`·`데스크탑`·`모니터`·`빔프로젝트`·`기타주변기기`). **둘 다 필수.**
- 헤더 `x-export-key: <IT 재고 읽기 키>`, `accept: application/json`. fetch `cache: 'no-store'`, 시간 제한 20초.
- 약속해 주신 것 그대로 지켜 주세요: 자산번호를 누를 때만 · 서버에서만 · 로그인한 사람만 · 같은 기기 60초 안 다시 안 부름 · DB 저장 안 함 · 로그엔 HTTP 상태·`code` 만. 자동 새로 고침·목록 전체를 미리 불러 두기는 하지 마세요.

## 2. 응답 (200)
```json
{
  "ok": true,
  "schema": "it-device/1",
  "readAt": "2026-12-10T01:00:00.000Z",
  "servedAt": "2026-12-10T01:00:20.000Z",
  "reused": true,
  "device": {
    "assetId": "A0001", "category": "노트북", "status": "상품화완료",
    "brand": "삼성", "model": "예시모델", "specLabel": "I5/11/16/512/X/내장",
    "os": "Windows 11 Pro",
    "cpu": "인텔 코어 i5-1155G7 (11세대) 4코어 8스레드",
    "mainboard": "",
    "memory": "삼성 DDR4-3200 8GB × 2 (총 16GB)",
    "gpu": "Intel(R) Iris(R) Xe Graphics",
    "ssd": "예시 SSD 모델 (512GB)",
    "hdd": "",
    "case": "",
    "power": "",
    "screen": "15.6인치"
  },
  "specStatus": "ok",
  "specFrom": "overhaul",
  "specAt": "2026-12-01",
  "warnings": [],
  "notTracked": ["weight"]
}
```
(값은 모양 예시입니다.)

### 칸 뜻
- **`device` 칸은 품목과 상관없이 늘 같은 칸**이 옵니다. 그 품목에 해당 없거나 IT 기록이 비었으면 `""`. **비어 있으면 비워 두세요 — 다른 칸·모델명으로 짐작해 채우지 마세요.**
- 공통: `brand` 제조사 · `model` 모델명(조립 PC 는 `데스크탑`처럼 종류 이름뿐일 수 있음) · `specLabel` 축약 사양(목록과 같은 글) · `status` `상품화완료` / `상품화준비중` · `os`(노트북·데스크탑).
- **노트북**: `cpu`·`memory`·`gpu`·`ssd`·`hdd`·`screen`·`power`.
- **데스크탑**: `cpu`·`mainboard`·`memory`·`gpu`·`ssd`·`hdd`·`case`·`power`.
- **모니터**: `screen` 만(크기). **빔프로젝트**: `screen`. **기타주변기기**: 공통 칸만.
- 값 꼴(IT 가 오버홀 때 PC 에서 읽은 기록 기준 — 옛 기록은 사람이 적은 글이라 꼴이 제각각일 수 있음):
  - `cpu` `인텔 코어 i5-12400 (12세대) 6코어 12스레드` 꼴(코드명 없음).
  - `memory` `삼성 DDR4-3200 8GB × 2 (총 16GB)` 꼴(용량이 다르면 `8GB × 1 + 16GB × 1`).
  - `gpu` 실제 그래픽 이름 하나(외장이 있으면 외장) — PC 가 알려 준 영문 이름.
  - `ssd` = **첫 저장장치** `모델 (용량GB)`, `hdd` = **나머지 저장장치**(여럿이면 ` / ` 로 이음 — 둘째 장치가 SSD 여도 여기에 옵니다. 모델 이름으로 구분하세요).
  - `mainboard` = PC 가 스스로 알려 준 제조사·모델 — 조립 PC 는 보드 이름이 아닌 기본 글자(`To be filled by O.E.M.` 등), 완제품 PC 는 완제품 모델명일 수 있어요.
  - `power`(노트북 = 배터리·어댑터, 데스크탑 = 파워)·`case` 는 **IT 직원이 손으로 적는 칸**이라 비어 있는 기기가 많고 꼴이 일정하지 않아요.
  - `screen` = `NN인치` 크기만(**해상도 없음**).
- **`notTracked`**: 그 품목에서 IT 가 **원래 기록하지 않는 칸** — 화면엔 "IT 기록 없음"으로 보여 주세요(위 `device` 칸의 `""` 는 "이 기기는 비어 있음"). 지금:
  - 노트북 `weight`(무게) — 해상도도 없음(`screen` 이 크기만)
  - 데스크탑 `cooler`(쿨러)
  - 모니터 `resolution`·`brightness`·`contrast`·`response`·`ports`·`stand`·`accessories` — "상세정보 한 칸 글"도 IT 에 없음
  - IT 가 나중에 칸을 갖게 되면 `notTracked` 에서 빠지고 `device` 에 칸이 **더해집니다**(같은 `it-device/1`).
- **`specStatus`**: `ok` = 사양 있음(오버홀 기록 그대로) · `mismatch` = 오버홀 기록 S/N 이 IT재고 S/N 과 달라 **사양 칸을 전부 비움**(경고 `serial_mismatch`) · `none` = 오버홀 기록 없음(**모니터·빔·기타주변기기는 부품 사양이 원래 없어 늘 `none`** — 화면크기·모델은 `device` 칸에 있어요). `spec_before_return` 경고가 있어도 `ok` 예요.
- **`specFrom`**: 부품 칸(os·cpu·mainboard·memory·gpu·ssd·hdd·case·power)을 어디서 가져왔나.
  - `overhaul` = IT 웹앱 오버홀 사양 기록 · `sheet` = IT재고 시트 상세 사양(오버홀 기록 시트) · `none` = 상세 기록 없음(모니터 등 포함).
  - 둘 다 있으면 **날짜가 늦은 쪽**을 줍니다. 두 기록 칸을 섞지 않아요.
- **`specAt`**: 그 기록의 오버홀 날짜 `YYYY-MM-DD`(모르면 `null`). 화면에 "IT 오버홀 기록 2026-12-01"처럼 꼭 보여 주세요 — 오래된 기록일 수 있어요.
- **`warnings`**(있으면 견적서 옮기기 버튼 옆에 주황 글로):
  - `serial_mismatch` — IT 오버홀 기록이 다른 PC 것일 수 있어 **사양을 비워 보냈어요** → "IT 에 확인 필요".
  - `serial_check_needed` — 같은 경우인데 사양을 보냈어요 → "IT 확인 뒤 사용".
  - `spec_before_return` — 이 기록이 **마지막 임대에서 돌아오기 전** 것이에요(오버홀 대기 기기 등) → "지금 부품과 다를 수 있음 — IT 확인".
  - `overhaul_db_unavailable` — IT 오버홀 기록을 잠깐 못 읽어 시트 기록만 봤어요(다시 누르면 나아질 수 있음).
- `readAt`·`reused`: IT 가 IT재고 시트를 읽은 때(최대 1분 늦음 — 목록과 같은 이유).

## 3. 실패 응답
본문 `{ "ok": false, "schema": "it-device/1", "code": "…", "message": "…" }` — `message` 는 쉬운 말이라 그대로 보여 줘도 됩니다.

| HTTP | `code` | 영업웹 화면 |
|---|---|---|
| 400 | `bad_request` | (영업웹 코드 문제 — `field` 가 `assetId`/`category`) 개발 쪽에서 확인 |
| 401 | `unauthorized` | "IT 연결 키가 맞지 않아요 — 관리자에게" |
| 404 | `not_found` | "IT재고에서 이 기기를 못 찾았어요 — 목록을 새로 읽어 주세요" |
| 404 | `not_in_stock` | "이 기기는 방금 재고에서 빠졌어요(지금 상태: `status`) — 목록을 새로 읽어 주세요" |
| 429 | `rate_limited` | "요청이 너무 많아요 — 1분 뒤". 자동으로 다시 부르지 마세요 |
| 503 | `not_configured` | "IT 기기 상세 창구가 꺼져 있어요" |
| 503 + `Retry-After: 60` | `sheet_unavailable` | "IT재고 시트를 지금 못 읽어요 — 1분 뒤 다시 눌러 주세요". 자동 재시도 금지 |
| 500 / 시간 초과 | `internal` | "IT 기기 상세를 못 읽었어요 — 잠시 뒤 다시" |

## 4. 꼭 지킬 것(추가)
1. `schema` 가 `it-device/1` 이 아니면 "IT 창구 모양이 바뀌었어요 — IT 팀에 알려 주세요"만 띄우고 칸을 그리지 마세요. 모르는 칸이 **더 생기는 건** 무시하면 됩니다.
2. 견적서에 옮길 때 **사람이 한 번 보고 옮기게**(자동으로 견적서에 넣지 말고 [옮기기] 버튼). `warnings` 가 있으면 버튼 옆에 같이.
3. 응답에 **시리얼·업체명·위치·구입처·매입가·담당자·비고·종료일은 없습니다**(요청대로). 예약자는 목록(`it-stock/1`)의 `reservedBy` 를 쓰세요 — 이 창구엔 없어요.
4. 내부재고(상품화완료·상품화준비중)만 답합니다 — 목록과 같은 범위.

## 5. 처음 연결하고 IT 쪽에 알려 줄 것 (값 말고 모양만)
- 배포 시각, 이 창구를 부르는 화면·버튼 이름.
- 첫 호출 몇 건: HTTP 상태, `schema`, `specFrom`, `warnings`, `notTracked` 길이, `device` 의 `Object.keys`(값은 출력하지 마세요).
- IT 화면과 사양이 다르다는 신고가 오면 그때의 `specFrom`·`specAt`·`readAt` 과 어느 칸이 달랐는지(값 말고 칸 이름).
- 더 필요한 칸이 생기면 **요청으로** 보내 주세요 — 지금 없는 칸을 다른 칸에서 짐작해 만들지 마세요.

----- 여기까지 -----
