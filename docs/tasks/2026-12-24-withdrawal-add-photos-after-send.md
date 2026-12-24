# 반출 보고 — 보낸 뒤에도 사진 더 올리기 (2026-12-24, 기획실)

사용자 요청(2026-12-24): **"사진 이미지를 한번에 다 못넣어 같은 확인서로 사진만 추가로 더 넣을수있게 해줘"**

한 줄 목표 — **이미 카톡으로 보낸 반출 보고에, 같은 보고(= 같은 확인서·같은 사진 모아보기 링크)로 현장 사진을 더 올리고, 카톡방에 "사진 더 올렸어요" 한 줄을 알린다.**
쓰는 사람 — **창고·현장 핸드폰이 주**(사진을 찍어 올리는 흐름), PC 는 붙여넣기로 보조. 화면은 보고 상세 `/withdrawal/<id>`.

**크기** — 작은 일 아님(파일 새 3 + 고침 5, **카톡 발송 길이 하나 늘어남**). 차례 = 설계 → **integration-rules(구현 전)** → developer → **integration-rules(구현 후)** → qa-checker.
**SQL 0 · 새 표 0 · 새 칸 0 · 새 환경값 0 · 구글시트·네이버·works·영업웹 변화 0.**

---

## §0 사용자 답 (2026-12-24 — 이 표가 본문보다 우선)

| # | 물음 | **사용자 답** |
|---|---|---|
| **A1** | 사진을 더 넣으면 카톡에 알릴까? | **ⓑ 카톡에 한 줄 더 보냄** — 추천안 ⓐ(안 보냄)를 **뒤집음**. "같은 건으로 카톡이 여러 번 가고, 두 번 보내는 것을 막으려면 DB 칸이 새로 필요할 수 있다(SQL 1회)"를 설명하고 받은 답 = **알고 고름** |
| **A2** | 넣기 전 사진만 × 로 뺄 수 있게? | **네**(추천안 그대로) |
| **A3** | 고르기 → 미리 보고 → `보고에 넣기` 한 번? | **네**(추천안 그대로) |
| B1 | 취소한 보고에는 못 넣음 | 그대로 |
| B2 | 시험 보고에는 넣을 수 있음 | 그대로 |
| B3 | 사진 40장 한도 그대로 | 그대로 |
| B4 | 글자 읽기(OCR) 안 붙임 | 그대로 |
| B5 | 누가 언제 넣었는지 기록만(화면엔 아직 안 보임) | 그대로 |

### A1 을 ⓑ 로 받고 **다시 조사한 결과 — SQL 은 결국 0 입니다**

설명드릴 때 "새 칸이 필요할 수 있다"고 말씀드렸지만, CLAUDE.md 「SQL 순서표」의 차례(① 이미 있는 jsonb → ② 안 쓰는 칸 → ③ 새 칸)대로 끝까지 보니 **①에서 끝납니다.** 자세한 근거는 §2.
→ **SQL 실행 요청 0회 · sql-review 안 붙음 · db-schema 안 부름.** (다만 **integration-rules 는 전·후 2회 필요** — 카톡에 쓰는 코드가 늘어납니다.)

---

## §1 조사 결과 — 팀장이 물은 10가지

### 1. 보낸 보고의 사진 목록은 어디에서 오나 — **둘 다 DB 사본입니다**

| 보는 곳 | 어디서 읽나 | 근거 |
|---|---|---|
| 상세 화면 `r.photos` | **DB 칸 `it_withdrawal_reports.photos`**(jsonb 사본) | `lib/withdrawal/store.ts:312` `photos: toPhotos(r.photos)` |
| **공개 앨범 `/album?id=`** | **DB 칸 `photos`** | `lib/withdrawal/album.ts:94` — select 가 `company,report_date,units,photos,confirms,voided_at` |
| 목록 화면 사진 수 | **DB 칸 `photos`** | `store.ts:379` `photoCount: toPhotos(r.photos).length` |
| 쓰는 중(안 보낸) 보고 | 저장소 폴더 | `GET /api/withdrawal/photo?id=` → `listWithdrawalFolder` |

> **★ 결론**: 저장소 폴더에 파일만 올려선 **상세에도 앨범에도 안 보입니다.** DB `photos` 칸을 꼭 갱신해야 합니다.
> 뒤집어 보면, 올리다 끊겨 폴더에만 남은 파일은 **아무 데도 안 보이고 아무것도 안 망가집니다**(안전한 쪽).

### 2. DB `photos` 칸 갱신 — 확인서 그림(I14)과 **같은 모양**

본보기 = `attachWithdrawalConfirmImage`(`app/withdrawal/actions.ts:1152`) + `updateWithdrawalConfirms`(`store.ts:681`).
`.eq('updated_at', DB 가 준 문자열 그대로)` 조건부 update → 0줄이면 **한 번만** 다시 읽어 같은 검사를 다시 하고, 그래도 바뀌면 "화면을 다시 읽어 주세요".
**덮어쓰기가 아니라 더하기** — 보낼 때 `serverPhotos(folder, d.photoPaths)`(actions.ts:544)가 폴더의 **일부만** 저장할 수 있으므로 "폴더 목록으로 통째 교체"는 **사람이 일부러 뺀 사진을 되살려** 쓰면 안 됩니다.

### 3. 카톡 글과의 관계 — **글에 장 수가 적혀 있습니다 → ⓑ 로 새 한 줄을 보냅니다**

`lib/withdrawal/message.ts:205`
```
📷 현장사진 {photoCount}장{ · 확인서 m장} 모아보기:
https://<앱>/album?id=<보고 id>
```
원래 보고 글(`message` 칸)은 **절대 안 건드립니다** — `🔁 다시 보내기` 가 저장된 글을 **그대로** 보내므로(`store.ts deliverWithdrawalKakao` 3번), 숫자만 고쳐 두면 "처음 보낸 글 ≠ 다시 보낸 글" 이 됩니다.
대신 **새 짧은 글 한 줄**을 같은 방(`! IT 반출`)에 보냅니다 — 자세한 글자·보내는 길·중복 막기는 **§3** 에 따로 적었습니다.

### 4. 지우기는 계속 막아야 하나 — **동의(막음) + 좁은 예외 하나**

- **보고에 들어간(= DB `photos` 에 있는) 사진은 계속 못 지움**(W15 — 카톡 링크 → 앨범 → 거기 있던 사진이 사라지면 안 됨).
- **아직 보고에 안 들어간 사진**(폴더에만 있는 경로)만 × 로 지울 수 있게(A2). 그 사진은 **카톡 앨범에 한 번도 안 보인 사진**이라 W15 와 무관합니다.
- 이미 넣은 사진을 잘못 올렸으면 ITAS 사진과 같게 — **사람이 Supabase Storage 에서**(설명서 한 줄).

### 5. 막아야 할 보고 상태

| 상태 | 사진 더 넣기 | 카톡 알림 | 까닭 |
|---|---|---|---|
| 보낸 보고(보통) | ✅ | ✅ | 이번 일의 대상 |
| **취소된 보고(`voided_at`)** | ❌ | ❌ | 다른 액션과 같은 결 — `retryWithdrawalStock`·`saveStockLocations`(actions.ts:1241·1251)·`handoffWithdrawalToReceiving`(:1328)이 전부 `src.voidedAt` 이면 거절. 글: *"취소한 보고에는 사진을 더 넣지 않아요 — 다시 쓴 보고에 넣어 주세요."* |
| 시험 보고(`is_test`) | ✅ | ❌(`{kakao:'test'}`) | 확인서 그림과 같은 규칙. 카톡은 기존 길과 똑같이 **줄의 `is_test`** 로 막음 |
| **아직 안 보낸 보고(`sent_at` 없음)** | (이 길 안 씀) | ❌ | 쓰는 화면에서 올리면 됨. 알림도 "원글이 아직 안 갔는데 추가 알림"은 말이 안 됨 → `sent_at` 이 없으면 거절 |
| 다른 보고를 대신 쓴 보고(살아 있음) | ✅ | ✅ | 보통 보고 |
| 블록 C·D 칸 없음 | ✅ | ✅ | `photos` 는 처음부터 있음. 취소 판정은 블록 D 전이면 `isMissingVoidColumns` 로 칸 없이 다시 읽고 "취소 없음"으로(앨범 `album.ts:83` 과 같은 결) |

> 곁가지(이번 범위 밖): 지금 `attachWithdrawalConfirmImage` 에는 **취소 검사가 없습니다**. 새로 만드는 사진 쪽에는 처음부터 넣고, 확인서 쪽은 고치려면 따로.

### 6. 40장 한도 — **그대로**

"한번에 다 못넣어"는 한도 때문이 아닐 가능성이 큽니다(초안에서 이미 40장·3장씩 동시). 흔한 원인은 ⓐ 핸드폰 고르기 창에서 몇 장만 골라짐 ⓑ 전파가 약해 몇 장 실패 ⓒ **다 올리기 전에 보내기를 누름** — 셋 다 "보낸 뒤 더 넣기"로 풀립니다.
올릴 때 같이 볼 곳: `WITHDRAWAL_PHOTO_MAX_COUNT`(config.ts:40) 한 줄 → 라우트·`serverPhotos`·**다시 쓰기 복사 상한**(actions.ts:1554)이 따라감 · **공개 앨범이 원본 JPEG 를 썸네일로 받음**(장당 ~400KB — 40장이면 한 번에 ~16MB).

### 7. cf-(확인서 그림)와 섞이지 않나 — **구조적으로 안 섞임**

| | 이름 규칙 |
|---|---|
| 현장 사진 | `<13자리 시각>-<16진 12자>.jpg` (`storage.ts:18 FILE_NAME`) |
| 확인서 그림 | `cf-<확인서 id>-<13자리>-p<k>of<n>-<16진 8>.jpg` (`confirmImageRules.ts:36`) |

`listWithdrawalFolder` 가 두 갈래로 나눠 담고, DB 에 넣기 전 **`isWithdrawalPhotoPath` 로 거르므로** cf- 경로는 `photos` 에 들어갈 수 없습니다. 카톡 원글의 `· 확인서 m장`(보낼 때 센 값)·앨범의 "📄 영업 확인서" 칸(= `confirms[].image`) 변화 0.
**새 알림 글에도 확인서 장 수는 안 넣습니다**(현장 사진만 늘어나므로 — 괜히 숫자가 두 개 돌아다니지 않게).

### 8. 사진으로 기기 채우기(`read:true`) — **안 붙임(동의)**

보낸 보고는 기기 칸(`units`)을 고칠 길이 없고(고치기는 ④단계), 글자 읽기는 돈이 들며 **하루 300장 한도를 다른 기능과 같이 씁니다**. 구현에서 **대놓고 막습니다** — 추가 길 요청에 `read:true` 가 오면 400(조용히 무시하지 않음).

### 9. 다시 쓰기와 겹치지 않나 — 쓰임이 다름. 안내 글로 가름

| | 언제 | 무슨 일 |
|---|---|---|
| 📷 **사진 더 올리기**(새것) | 보고는 맞는데 **사진만 모자람** | 같은 보고에 사진만 늘어남 + **카톡 짧은 알림 한 줄**. 재고 0, 확인서 그대로, 원글 그대로 |
| ✍ **같은 사진으로 다시 쓰기** | **보고 자체가 틀림** | 🚫 취소 → 사진 복사 → 새 보고를 **다시 보냄**(정정 줄) |

고칠 안내 글 두 곳(`components/withdrawal/WithdrawalDetail.tsx`):
- **931줄** → *"사진은 **더 올릴 수 있어요**(카톡방에도 '사진 n장 더 올렸어요' 한 줄이 가요). 한 번 넣은 사진은 지울 수 없어요(카톡의 사진 주소가 깨지지 않게)."*
- **948줄**(🚫 취소 옆) 끝에 한 문장 → *"**사진만 더 넣고 싶으면 취소하지 말고** 위 사진 칸의 `📷 사진 더 올리기` 를 써 주세요."*

### 10. SQL — **0**(§2 에서 자세히)

---

## §2 ★ SQL 0 으로 가는 길 (CLAUDE.md 「SQL 순서표」 ①)

### ① 이미 있는 jsonb 칸에 묻어갈 수 있나 → **예. 여기서 끝납니다**

필요한 것은 둘뿐입니다: **(가) 어느 사진이 "보낸 뒤 더 넣은 것"이고 "알림이 갔는지"** · **(나) 두 번 보내지 않게 하는 원자적 차지(claim)**.

**(가) = `photos` 칸 안에 묻어감.** `photos` 는
```sql
photos jsonb not null default '[]'::jsonb
  constraint it_withdrawal_reports_photos_is_array check (jsonb_typeof(photos) = 'array')   -- withdrawal_schema.sql:84
```
**배열이기만 하면 됨 — 원소 모양 검사가 없습니다.** 그리고 읽는 쪽 `toPhotos`(store.ts:271)는
```ts
return arr(v).filter((p): p is WithdrawalPhoto => { … });   // ← map 이 아니라 filter
```
**거르기만 하고 원소를 다시 만들지 않습니다 → 우리가 더한 키가 그대로 살아남습니다.** (앨범 `album.ts:94` 도 같은 모양의 filter.)

사진 원소에 선택 칸 둘을 더합니다(타입 `WithdrawalPhoto` 에 `?` 로):

| 칸 | 뜻 |
|---|---|
| `addedAt?: string` | **보낸 뒤 더 넣은 사진**(ISO). 원래 보고와 같이 간 사진에는 **없음** — 그래서 둘이 구분됩니다 |
| `notice?: { round: number; state: 'sending' \| 'sent' \| 'uncertain'; at: string; why?: string }` | 그 사진이 **몇 번째 알림으로** 카톡에 알려졌는지와 그 상태 |

**(나) = `updated_at` 조건부 update**(이 표가 이미 쓰는 방식 — `updateWithdrawalConfirms`·`voidWithdrawalReportRow`). 트리거가 **모든 update 에서** `updated_at` 을 갱신하므로(`withdrawal_schema.sql:192`) 두 요청이 동시에 와도 **하나만 이깁니다.**

누가 언제 보냈는지 사람이 볼 기록은 **`edits` 칸에 지금 모양 그대로**(`{at, by, fields:['사진 추가'|'사진 카톡']}`) 한 줄씩 — `edits` 도 배열 검사뿐이고(`:122`) 읽기는 `arr(r.edits)`(store.ts:324)라 안전합니다. **`edits` 의 원소 모양은 한 글자도 안 바꿉니다**(`withEdit` 그대로 — 모양을 바꾸면 취소·되돌림이 쓰는 `withEdit` 과 어긋남).

### ② 기존 표의 안 쓰는 칸 → **볼 필요 없음**(①에서 끝남)

### ③ 새 칸 → **안 만듦**

> 만약 나중에 "사진 알림을 누가 몇 번 보냈나"를 **목록 화면에서 세어 보여 줘야** 한다면(= jsonb 안을 SQL 로 세야 한다면) 그때 칸을 생각합니다. 지금은 보고 하나를 열었을 때만 보면 되므로 jsonb 로 충분합니다.
> 그때 만들 칸 이름·종류만 미리 적어 둡니다(**지금 만들지 말 것 · SQL 파일도 쓰지 말 것 — 다음 SQL 때 다른 작업과 묶어 한 번에**): `photo_notice_count int not null default 0` 하나면 됩니다.

---

## §3 ★ 카톡 알림 설계 (A1 = ⓑ)

### 3-1 보낼 글 — 글자 그대로

새 순수 함수 `buildWithdrawalPhotoNotice`(`lib/withdrawal/message.ts` 맨 아래에 **더하기만** — **`buildWithdrawalMessage` 는 한 글자도 안 바꿈**). `one()`·`reportDateLabel()` 를 그대로 재사용.

**첫 번째 알림(round 1)**
```
[IT 반출 보고 · 사진 추가] 12/24(수)
업체명 : OO상사
※ 앞서 보낸 반출 보고에 현장사진 5장을 더 올렸어요(모두 12장).

📷 현장사진 12장 모아보기:
https://<앱 주소>/album?id=<보고 id>
```

**두 번째부터(round ≥ 2)** — 셋째 줄만 달라집니다
```
※ 앞서 보낸 반출 보고에 현장사진 3장을 더 올렸어요(모두 15장 · 2번째 알림).
```

- 머리 `[IT 반출 보고 · 사진 추가]` — 기존 `[IT 반출 보고]`·`[IT 반출 보고 · 정정]` 과 같은 결이라 한눈에 갈립니다.
- 날짜 = **회수일**(`report_date`) — 원글 머리와 같은 날짜라 "그 보고"를 알아봅니다. 업체명도 같이.
- 링크 = **같은 앨범 링크**(`${siteOrigin()}/album?id=${id}` — 원글과 글자까지 같은 주소).
- 기기 목록·요청자·사유·확인서 줄은 **안 넣음**(원글에 있음 — 짧게).
- 글 상한 1,000자(업체명은 `company` 칸이 100자라 안전 — 자르지 않음, 원글과 같은 `one()` 처리).
- **값은 서버가 DB 에서 읽은 것만**(화면이 보낸 숫자·글자 금지).

### 3-2 보내는 길 — `lib/withdrawal/store.ts` **안**에 새 함수

`deliverWithdrawalPhotoNotice(id, by)` 를 `deliverWithdrawalKakao` **바로 아래**에 둡니다.
→ **`lib/messengerOutbox.ts` 머리 주석의 "enqueueOutbox 를 부르는 파일 다섯"은 안 바뀝니다**(팀장 추천대로 — 새 파일을 만들지 않음).
→ 대신 **`store.ts` 머리 주석(6줄)** 의 *"카톡 = deliverWithdrawalKakao 하나 … enqueueOutbox 를 import 하는 곳은 여기뿐"* 은 *"이 파일 안 **두 함수**(보고 글 `deliverWithdrawalKakao` · 사진 추가 알림 `deliverWithdrawalPhotoNotice`) — import 하는 **파일**은 여기뿐"* 으로 고칩니다. **CLAUDE.md 반출 절의 같은 문장도 같이.**

### 3-3 중복 발송 막기 — 차지 자리

`deliverWithdrawalKakao` 의 `sent_at` 차지는 **이미 차 있어** 못 씁니다. 대신 **두 겹**으로 막습니다.

| 겹 | 무엇 | 왜 이걸로 충분한가 |
|---|---|---|
| **1겹 — 보낼 것이 있나** | `targets` = `photos` 중 `p.addedAt` 이 있고 `p.notice` 가 **없는** 것. 0개면 `{kakao:'already'}`(outbox 안 부름) | 더블클릭·새로 고침 뒤 다시 누르기가 **구조적으로** 한 번만 감 |
| **2겹 — 원자적 차지** | 한 문장 조건부 update: `targets` 의 `notice = {round, state:'sending', at}` 를 찍으면서 `.eq('id', id).eq('updated_at', 방금 읽은 값).is('voided_at', null).eq('is_test', false).not('sent_at','is',null)` → `.select('updated_at')` | 두 요청이 동시에 1겹을 통과해도 **update 는 하나만 이깁니다**(트리거가 매 update 마다 `updated_at` 을 바꿈). 진 쪽은 0줄 → outbox 를 **안 부르고** `{kakao:'not_started'}` |

`round` = `max(지금 photos 의 notice.round) + 1`(없으면 1).

**기존 네 규칙 그대로**
- ⓐ **차지가 성공한 뒤에만** `enqueueOutbox` 를 부름.
- ⓑ **확실한 거절**(408 뺀 4xx·키 없음 = `outboxMaybeQueued === false`)만 **내가 차지한 값일 때**(`.eq('updated_at', 차지로 받은 값)`) 되돌림 → 그 사진들의 `notice` 를 **지움**(다시 알릴 수 있게) + `edits` 에 기록 없음.
- ⓒ **시간 초과·끊김·5xx = 모름** → 되돌리지 않고 `notice.state = 'uncertain'`, `why` 에 `HTTP 500`·`시간 초과` 같은 짧은 글만 → 화면이 *"카톡방 "! IT 반출" 에 글이 왔는지 봐 주세요"* + **[확인함]**(= `uncertain` → `sent`, **outbox 안 부름**).
- ⓓ **자동 재시도 0** — 사람이 다시 누를 때만.

**처리 중(in-flight)**: `notice.state === 'sending'` 이고 `at` 이 **2분 안**이면 "지금 보내는 중이에요 — 2분쯤 뒤에 다시 눌러 주세요"(outbox 안 부름). 2분이 지난 `sending` 은 끊긴 것으로 보고 **`uncertain` 처럼 다룸**(사람이 카톡방을 보고 [확인함] 또는 다시 보내기).

**스위치 두 겹**(아래 §3-6)을 **차지 전에** 확인 — 꺼져 있으면 DB 를 한 글자도 안 바꾸고 멈춤.

### 3-4 폭주 막기 — 보고당 **5번**까지

- `lib/withdrawal/config.ts` 에 한 줄: `export const WITHDRAWAL_PHOTO_NOTICE_MAX = 5;`
- 세는 법 = 지금 `photos` 의 `notice.round` **가장 큰 값**(= 지금까지 보낸 묶음 수). `round > MAX` 면 거절.
- 거절해도 **사진 넣기는 계속 됩니다** — 글: *"카톡 알림은 한 보고에 5번까지예요. 사진은 계속 넣을 수 있고, 모아보기 링크를 열면 다 보여요."*
- **"n분 안에는 한 번으로 묶기"는 안 합니다.** 까닭: 알림이 **사람이 누르는 단추**(§3-5)라, 창고에서 세 번 나눠 올려도 보통은 **다 올린 뒤 한 번** 누릅니다. 시간 묶기를 넣으면 "눌렀는데 안 갔다"가 생겨 더 헷갈립니다. 대신 화면이 *"아직 알리지 않은 사진 5장"* 을 모아 보여 주어 **자연스럽게 한 번에 묶이게** 합니다.
- 5번인 까닭: 같은 현장을 5번 넘게 나눠 올리는 일은 사실상 없고, 실수로 다섯 번을 넘기면 받는 사람이 시끄럽습니다. 넉넉하되 사고는 막는 선.

### 3-5 보내는 단추 자리 — **따로 누르는 `📨 카톡에 알리기`**(저절로 안 감)

추천 = **사진을 넣어도 카톡은 저절로 안 가고, `보고에 넣기` 뒤에 나타나는 `📨 카톡에 알리기` 를 눌러야 갑니다.** 까닭:
1. **A3 이 "미리 보고 넣기"** 라 이미 "사람이 확인하고 누르는" 흐름입니다 — 알리기도 같은 결이어야 자연스럽습니다.
2. **세 번 나눠 올려도 카톡은 한 번** — 다 올린 뒤 한 번 누르면 됩니다(§3-4 의 폭주 막기를 사람 손으로 자연스럽게 해결).
3. **잘못 넣었을 때 카톡까지 가 버리는 사고를 막습니다**(넣은 사진은 못 지우는데 카톡까지 가면 되돌릴 길이 없음).
4. 저장소 안 다른 기능과 같은 결 — ITAS 처리 보고(사용자 답 QA4 *"카톡은 [📨 카톡 보내기] 단추로만"*)·공지가 모두 이 방식입니다.

화면에는 넣은 직후 **노란 줄**로 남겨 잊지 않게 합니다: *"아직 카톡에 안 알린 사진 5장 — [📨 카톡에 알리기]"*. 안 눌러도 **사진은 이미 앨범에 보입니다**(알림은 "알려 주는 것"일 뿐).

### 3-6 스위치 — 두 겹

| 스위치 | 뜻 |
|---|---|
| 기존 **`WITHDRAWAL_KAKAO_ENABLED`**(config.ts:18) | 새 함수 **첫 줄에서 확인** — 꺼져 있으면 DB 를 안 바꾸고 `{kakao:'not_started'}`. **기존 `deliverWithdrawalKakao` 는 이 스위치를 안 보지만**(저장할 때만 봄 — 줄의 `is_test` 로 판단), **새 길은 봅니다**: 팀장 요청대로 "카톡 스위치를 끄면 이 길도 같이 막혀야" 하기 때문 |
| 새 **`WITHDRAWAL_PHOTO_NOTICE_ENABLED`**(config.ts 한 줄, `true`) | **사진 알림만** 끄는 비상 스위치. 끄면 사진 넣기·앨범은 그대로 돌고 알림만 멈춤 |

- **방 이름은 `WITHDRAWAL_KAKAO_ROOM`(`'! IT 반출'`) 그대로** — 같은 보고 이야기라 같은 방. **새 방·새 상수를 만들지 않습니다**(봇 초대도 이미 돼 있음).
- 사용자 승인은 A1 에서 이미 받았으므로 **켠 채 배포**하되, **첫 1건은 사용자와 같이** 보냅니다(기존 카톡 켜기와 같은 절차).
- 비상 끄기 = `WITHDRAWAL_PHOTO_NOTICE_ENABLED = false` 한 줄(이미 간 글은 안 돌아옴 — 설명서·릴리스 글도 같이 되돌릴 것).

### 3-7 알림이 바꾸지 않는 것 (꼭)

- **`message` 칸** — 한 글자도 안 씀(🔁 다시 보내기가 그 글을 그대로 보냄).
- **`sent_at`·`kakao_error`·`kakao_tried_at`** — 안 씀(원글 발송 상태. 건드리면 `🔁 다시 보내기`·[확인함]·목록 칩이 흔들림).
- `units`·`confirms`·`confirm_ids`·`missing_units`·`stock_*`·`receiving_links` — 안 씀.
- `withdrawalKakaoState`(message.ts:210) — 안 고침(원글 상태 계산 그대로).

---

## §4 데이터 설계

**새 표·새 칸 0.** 쓰는 곳은 이미 있는 두 칸뿐이고, 보안 모델 그대로(RLS 켜고 정책 없음 · 서버에서 `service_role` 로만).

| 칸 | 어떻게 |
|---|---|
| `photos`(jsonb 배열) | 뒤에 **더하기만**. 원소 = 지금 모양 `{path,url,at}` + 선택 `addedAt?`(보낸 뒤 더 넣음) + 선택 `notice?{round,state,at,why?}`(알림 상태) |
| `edits`(jsonb 배열) | 같은 update 문에 `{at, by: 로그인 이름, fields:['사진 추가']}` 또는 `['사진 카톡']` 한 줄. **원소 모양은 지금 그대로**(`withEdit` 재사용, 최근 200개) |

저장소는 기존 공개 버킷 `prep-photos` 의 `withdrawal/<보고 id>/` **그대로**(새 버킷·새 폴더 없음).

**타입 변경 한 곳** — `lib/withdrawal/types.ts:16`
```ts
export type WithdrawalPhoto = { path: string; url: string; at: string; addedAt?: string; notice?: WithdrawalPhotoNotice };
```
`storage.ts` 가 만드는 사진에는 두 칸이 없습니다(선택이라 그대로 통과).
**`copyWithdrawalPhotos`(다시 쓰기)는 `{path,url,at}` 를 새로 만들어** 두 칸이 **안 따라갑니다 — 그게 맞습니다**(새 보고는 처음부터 다시 보냄).

---

## §5 화면 흐름

### 핸드폰(390px — 주 사용처)

1. 카톡 보고를 보고 "사진이 몇 장 빠졌네" → 그 보고 상세를 엶(`/withdrawal/<id>`).
2. 사진 칸 제목 줄의 **`📷 사진 더 올리기`** → 아래로 펼쳐짐.
3. **`📷 찍기`** / **`🖼 앨범에서 고르기`** → "올리는 중… 2/5" 뒤 **미리 보기 줄**에 쌓임.
4. 잘못 찍힌 게 있으면 그 사진 **×**(아직 보고에 안 들어갔으므로 지워짐).
5. **`보고에 넣기 5장`** → 위 사진 줄에 합쳐지고 `사진 12장` 으로 바뀜. 초록 한 줄 *"5장을 보고에 넣었어요."*
6. 바로 아래 **노란 줄**: *"아직 카톡에 안 알린 사진 5장"* + **`📨 카톡에 알리기`** → 누르면 §3-1 글이 `! IT 반출` 방으로 한 번. 초록 *"카톡방에 알렸어요."*
7. (모름이면) *"카톡에 들어갔는지 확실하지 않아요(시간 초과). 카톡방 "! IT 반출" 에 글이 왔는지 봐 주세요"* + **[확인함]** / **[🔁 다시 알리기]**.

### PC(1280·1920)

1~2 같음 → 3' **붙여넣기 칸**(Ctrl+V·끌어다 놓기·＋ 로 파일 고르기 — 지금 쓰는 화면과 같은 `PasteDropZone`) → 4~7 같음.

### 끊겼을 때

- **올리다 끊김** → 폴더에만 남고 보고에는 안 들어감(아무 데도 안 보임). 상자를 다시 열면 *"올렸는데 아직 안 넣은 사진 3장"* + `보고에 넣기`(※ 이 되살리기 줄은 **빼도 되는 조각**).
- **알리다 끊김** → `sending` 이 2분 지나면 "확인 필요"로 보이고 [확인함]·[🔁 다시 알리기].

### 안 보이는 자리

- **목록 화면**에는 단추 없음(상세에서만). **취소된 보고** 상세에는 회색 한 줄만: *"취소한 보고에는 사진을 더 넣지 않아요."*

---

## §6 작업 분해 (서로 안 겹치게)

> **integration-rules 전·후 2회 필수**(카톡에 쓰는 코드가 늘어남). **sql-review·db-schema 는 안 부름**(§2 — SQL 0).

### ⓪ integration-rules — 구현 **전**

- 볼 것: 차지 자리(§3-3)가 "차지 성공 뒤에만 outbox"·"확실한 거절만 되돌림"·"모름은 [확인함]"·"자동 재시도 0" 네 규칙을 지키는가 · 방 이름이 상수 하나(`WITHDRAWAL_KAKAO_ROOM`)에서만 오는가 · 스위치 두 겹이 **차지 전**에 걸리는가 · `message`·`sent_at` 을 안 건드리는가 · 로그에 업체명·사진 경로·글 내용이 안 남는가(code·장 수만).

### ① developer — 서버

| 할 일 | 파일 |
|---|---|
| 순수 `buildWithdrawalPhotoNotice`(§3-1) — **`buildWithdrawalMessage` diff 0** | `lib/withdrawal/message.ts`(더하기만) |
| 타입 `WithdrawalPhoto` 에 선택 칸 둘 + `WithdrawalPhotoNotice` | `lib/withdrawal/types.ts` |
| 상한·스위치 두 줄(`WITHDRAWAL_PHOTO_NOTICE_MAX`·`WITHDRAWAL_PHOTO_NOTICE_ENABLED`) | `lib/withdrawal/config.ts` |
| `readPhotoAddTarget(id)` — `id,photos,edits,voided_at,is_test,sent_at,company,report_date,updated_at` 작게. 블록 D 전이면 `isMissingVoidColumns` 로 다시 | `lib/withdrawal/store.ts`(더하기만) |
| `updateWithdrawalPhotos(id, photos, edits, expectedUpdatedAt)` — 두 칸만, `.eq('updated_at', 글자 그대로)` + `.is('voided_at', null)`, 0줄이면 false. `updateWithdrawalConfirms`(:681) 바로 아래 같은 모양 | 같은 파일 |
| **`deliverWithdrawalPhotoNotice(id, by)`**(§3-2·§3-3) — `deliverWithdrawalKakao` 바로 아래. 머리 주석 6줄도 같이 고침 | 같은 파일 |
| `confirmWithdrawalPhotoNotice(id, expectedUpdatedAt)` — `uncertain` → `sent`(**outbox 안 부름**) | 같은 파일 |
| 라우트 POST **좁은 예외** — `body.add === true` 일 때만 저장된 보고를 받음: ⓐ `read===true` 면 400 ⓑ 존재·취소 검사 ⓒ 폴더 사진 + 1 > 40 이면 409 ⓓ `storeWithdrawalPhoto`. **`add` 가 없으면 지금 글자 그대로 409** | `app/api/withdrawal/photo/route.ts` |
| 라우트 DELETE **좁은 예외**(A2) — 저장된 보고라도 **그 경로가 DB `photos` 에 없을 때만**. 들어 있으면 지금 글자 그대로 409 | 같은 파일 |
| 액션 `attachWithdrawalPhotos(id, paths)` — 첫 줄 `requireUser()`(이름을 `by` 로) → 경로마다 `isWithdrawalPhotoPath` → 폴더 다시 읽기 → 이미 있는 경로 건너뜀 → 40장 넘으면 거절(자르지 않음) → `addedAt` 찍어 더하기 + `edits` → 조건부 update(한 번만 재시도). **`revalidatePath`·카톡 0** | `app/withdrawal/actions.ts` |
| 액션 `notifyWithdrawalPhotos(id)` — `requireUser` → `deliverWithdrawalPhotoNotice` → 새 보고 돌려줌. **`revalidatePath` 0** | 같은 파일 |
| 액션 `confirmWithdrawalPhotoNoticeSent(id, expectedUpdatedAt)` | 같은 파일 |

### ② ui-designer + developer — 화면(①과 파일이 안 겹침)

| 할 일 | 파일 |
|---|---|
| 올리기 묶음(크기 줄이기 1800·0.82 → 2MB 넘으면 1400·0.7, 3장씩, `{id, base64, mediaType, add:true}`). **`WithdrawalForm.tsx` 는 안 고침** | **새** `components/withdrawal/photoUpload.ts` |
| `AddPhotosBox` — 접기/펼치기 · 찍기·앨범(핸드폰)·`PasteDropZone`(PC) · 올리는 중 n/m · 미리 보기 ×(안 넣은 것만) · `보고에 넣기 n장` · **노란 줄 + `📨 카톡에 알리기`** · 모름이면 [확인함]·[🔁 다시 알리기] · 오류 줄 · "안 넣은 사진 n장" 되살리기 | **새** `components/withdrawal/ui/AddPhotosBox.tsx` |
| CSS — **`app/globals.css` 안 건드림**, 접두 `.wda-`. **★ `.wd-photo-btns` 재사용 금지** — globals.css:1134 가 PC 에서 `display:none` 이라 PC 단추가 사라짐 | **새** `components/withdrawal/addPhotos.css` |
| 상세 사진 칸에 상자 끼우기(제목 줄 단추 + 기존 `PhotoStrip` 위) · **안내 글 931·948줄** · 넣은/알린 뒤 `setReport` 로 그 자리에서 갱신 | `components/withdrawal/WithdrawalDetail.tsx` |

### ③ integration-rules — 구현 **후**

- diff 로 확인: `enqueueOutbox` 호출이 **`store.ts` 한 파일 안 두 함수**뿐인가 · 방 이름 사본 0 · `message`·`sent_at` diff 0 · 자동 재시도 0 · 로그에 값 없음 · `lib/messengerOutbox.ts` 머리 주석 목록이 **안 바뀌어도 맞는가**.

### ④ qa-checker

- `tsc` · `npm run build` · 금지 파일 diff 0(`lib/withdrawal/stock.ts`·`album.ts`·`app/globals.css`·`supabase/*`·`lib/stockExport/*`)
- **글자까지 같음**: `buildWithdrawalMessage` 결과가 예전과 같은지(Node 로 몇 건 비교) · `add` 없는 사진 요청의 응답이 한 글자도 안 바뀌는지
- 시나리오: 보낸 보고 / 취소된 보고 / 시험 보고 / **알리기 두 번 누르기(카톡 1번)** / 5번 넘기기 / 모름 → [확인함] → 다시 못 감 / 확실한 거절 → 되돌아와 다시 알릴 수 있음 / 40장 경계 / 올리다 끊고 다시 열기 / 앨범 즉시 반영
- **화면 폭** 1920·1280·390 넘침·겹침·잘림 0(핸드폰 단추 48px·입력칸 16px)

---

## §7 깨지기 쉬운 것 (구현할 때 꼭)

1. **`message` 칸을 다시 쓰지 말 것** — `🔁 다시 보내기`가 저장된 글을 그대로 보냄.
2. **`sent_at`·`kakao_error` 를 건드리지 말 것** — 원글 발송 상태. 새 알림은 `photos[].notice` 로만.
3. **`photos` 를 폴더 목록으로 통째 교체 금지** — `serverPhotos` 의 `wanted` 때문에 사람이 뺀 사진이 되살아남. **지금 값 + 새 경로로 더하기**만.
4. **`edits` 원소 모양을 바꾸지 말 것** — `withEdit`(actions.ts:1385)을 취소·되돌림이 같이 씀.
5. **`toPhotos`(store.ts:271)·앨범의 filter 를 map 으로 바꾸지 말 것** — 바꾸는 순간 `addedAt`·`notice` 가 조용히 사라져 **같은 사진을 또 알립니다.**
6. 경로는 **서버가 다시 검사**(`isWithdrawalPhotoPath`) — cf- 경로·남의 폴더가 `photos` 에 못 들어가게.
7. **`updated_at` 은 DB 가 준 문자열 그대로 `.eq`** — `new Date()` 로 바꾸면 µs 가 잘려 늘 충돌.
8. **차지 전에 스위치 두 겹** — 꺼져 있으면 DB 를 한 글자도 안 바꿈.
9. 라우트 기본 동작을 바꾸지 말 것 — `add` 없는 요청은 **지금 글자 그대로 409**.
10. **`read:true` + `add:true` 는 400**(조용히 무시하면 나중에 돈이 샘).
11. 재고 반영이 도는 중엔 `updated_at` 이 자주 바뀜 → **한 번 재시도 뒤엔 "잠시 뒤 다시"**(무한 재시도 금지).
12. **`revalidatePath` 금지**(상세 재고 폴링·확인서 읽기가 같이 돎).
13. 로그는 `[withdrawal]` + code·장 수만 — **업체명·사진 경로·글 내용 금지**(Supabase 오류 `details` 에 줄 값이 통째로 들어옴 → **code 만**).

---

## §8 위험

| 위험 | 크기 | 어떻게 |
|---|---|---|
| **같은 보고로 카톡이 여러 번 감** | 중 | 사용자가 알고 고름(A1=ⓑ). 사람 단추 + 보고당 5번 + 머리글 `· 사진 추가`·`n번째 알림` 로 구분 |
| 원글의 "현장사진 3장"과 앨범 수가 다름 | 소 | 새 알림 글이 "모두 12장"으로 **최신 숫자**를 알려 줌 |
| **알림이 두 번 감** | 중 | 두 겹(§3-3) — targets 0 이면 안 보냄 + `updated_at` 조건부 차지는 하나만 이김. 다만 **"모름" 뒤 사람이 [🔁 다시 알리기]를 누르면 두 번 갈 수 있음**(기존 반출·입고·ITAS 와 같은 성질 — 그래서 [확인함]을 먼저 권함) |
| 잘못 올린 사진을 **못 지움**(넣은 뒤) | 중 | 넣기 전 ×(A2) + 미리 보기. 넣었으면 Storage 에서 사람이 |
| 올리다 끊겨 **폴더에 외톨이 파일** | 소 | 아무 데도 안 보임. 상자를 다시 열면 "안 넣은 사진 n장" |
| 두 사람이 동시에 넣기·알리기 | 소 | 조건부 update → 한쪽은 "다시 읽어 주세요"(사진은 폴더에 남음) |
| 앨범이 무거워짐 | 소~중 | 지금도 있는 위험(원본 썸네일). 40장 한도 유지로 막음 |

---

## §9 하지 않을 것 (범위 밖)

- **원글(`message`) 고치기·`🔁 다시 보내기` 길 바꾸기** — 안 함.
- 보낸 보고의 **기기·업체·요청자·확인서 고치기** — 안 함(④단계).
- 보낸 보고 사진 **지우기**(넣은 것) — 안 함(W15).
- **확인서 그림(cf-) 쪽 규칙 바꾸기** — 안 함(취소된 보고에 그림이 붙는 틈도 이번엔 안 건드림).
- **글자 읽기(OCR)** 를 추가 길에 붙이기 · 40장 한도 올리기 · **목록 화면**에서 올리기 — 안 함.
- **새 카톡방·새 방 상수** — 안 만듦(`! IT 반출` 그대로).
- 사진 알림을 **저절로**(저장하면 바로) 보내기 — 안 함(§3-5).
- 안 보낸 보고 쪽 흐름(`WithdrawalForm.tsx`) 손대기 — **diff 0**.
- IT재고·works·영업웹·네이버 — 한 글자도 안 건드림.

---

## §10 끝난 뒤 고칠 글

| 파일 | 고칠 것(글자 그대로) |
|---|---|
| `lib/manual/docs/withdrawal.ts` **342줄** | *"보낸 뒤에도 **사진은 더 올릴 수 있어요**(상세 사진 칸 `📷 사진 더 올리기`). 넣은 뒤 `📨 카톡에 알리기` 를 누르면 카톡방 "! IT 반출" 에 **"현장사진 n장을 더 올렸어요"** 한 줄이 가요(처음 보낸 보고 글은 그대로예요 — 모아보기 링크도 같아요). 카톡 알림은 한 보고에 **5번까지**. 한 번 넣은 사진은 지울 수 없어요(넣기 전에는 × 로 뺄 수 있어요). 취소한 보고에는 못 넣어요."* + `updated` 날짜 |
| `lib/releases.ts` 맨 위 | *"**반출 보고, 보낸 뒤에도 사진을 더 올릴 수 있어요.** 보고 상세 사진 칸의 `📷 사진 더 올리기` 로 넣고, `📨 카톡에 알리기` 를 누르면 카톡방에 "현장사진 n장을 더 올렸어요" 한 줄이 가요. 처음 보낸 보고 글과 사진 모아보기 링크는 그대로예요. 한 번 넣은 사진은 지울 수 없어요."* |
| `CLAUDE.md` 반출 절 「**카톡**」 줄 | *"카톡 = `lib/withdrawal/store.ts` **두 함수**(보고 글 `deliverWithdrawalKakao` · 사진 추가 알림 `deliverWithdrawalPhotoNotice` — 차지 자리가 `photos[].notice`(SQL 0), 보고당 5번, 스위치 `WITHDRAWAL_PHOTO_NOTICE_ENABLED`). `enqueueOutbox` import 는 이 **파일** 한 곳."* + 「**사진**」 줄에 "보낸 보고도 `attachWithdrawalPhotos` 로 더할 수 있음(더하기만·취소된 보고 거절·`message` 안 건드림)" |
| `lib/withdrawal/store.ts` 머리 주석 6줄 | "카톡 = `deliverWithdrawalKakao` 하나" → "이 파일 안 **두 함수**" |
| `lib/messengerOutbox.ts` 머리 주석 | **안 바뀜**(부르는 **파일**은 그대로 다섯) |

---

## §11 같은 화면을 다른 기획실도 봅니다

같은 시각 다른 기획실이 `docs/tasks/2026-12-24-withdrawal-more-categories.md`(반출 품목 넓히기)를 쓰고 있어 **`components/withdrawal/WithdrawalDetail.tsx`·`lib/withdrawal/config.ts`·`types.ts`** 가 겹칠 수 있습니다(품목 넓히기도 `WITHDRAWAL_CATEGORIES`·`WithdrawalCategory` 를 건드립니다).
이 설계는 `WithdrawalForm.tsx` 를 **diff 0**, `WithdrawalDetail.tsx` 는 **세 군데**(제목 줄 단추 1 + 상자 1 + 안내 글 2줄), CSS 는 새 파일(`.wda-`)이라 `app/globals.css` 도 안 건드립니다. 그래도 `config.ts`·`types.ts` 는 **둘 다 더하기만** 하므로, **한쪽이 끝난 뒤 `git pull --rebase` 하고 시작**하시는 편이 안전합니다.
