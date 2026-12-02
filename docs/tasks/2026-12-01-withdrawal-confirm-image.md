# 반출 보고 — ① 영업 확인서 그림을 사진 모아보기에 · ② 반출 보고가 끝난 철수 확인서는 목록에서 접기 (2026-12-01)

> **사용자 답 (이 문서의 모든 결정보다 우선)**
> - **개인정보 가리기 — "그대로 올릴꺼야"**(2026-12-01, 팀장 전달). 확인서 그림은 **가리지 않고 영업 양식 그대로** 사진 모아보기(공개 앨범)에 올림.
>   사용자는 앨범이 **링크만 있으면 로그인 없이 열린다**는 것(→ 교체·철수 요청자 이름·휴대폰 번호·주소·임대료·미수금·위약금이 그림으로 보임)을 알고 정함.
>   그래서 가리기 설계·비용 조사는 이 문서에서 뺌. 단 **우리 DB·API 쪽 원칙(P4 — 확인서 사본·응답에 연락처·임대료·주소 없음)은 그대로** — 그 값은 그림(JPEG)에만 들어감.
> - ② "반출 끝" 표시는 팀장이 사용자에게 추천안(아래 R1~R8)으로 미리 설명해 둠.
> - **Q1~Q4(§9) — 2026-12-01 사용자 답: 전부 추천안.** Q1 그림 없이 보내고 상세에서 나중에 붙이기(I14) · Q2 그림 붙은 보고만 카톡 사진 줄 `· 확인서 m장`(I21) ·
>   Q3 서명 받은 종이는 지금처럼 현장 사진으로 · Q4 교체 확인서는 `📥 반출 끝` 표시만(안 접음, R6).
> - **R4 바뀜(2026-12-01, 카톡을 켜서 — `2026-12-01-withdrawal-go-live-stock.md` 사용자 답 Q1)**: 시험 보고는 연습으로 보고 **반출 끝·일부 계산에서 뺌**(잠금 P16 과 같은 기준 = `is_test=false` 보고만).
>   시험 보고만 있는 확인서는 배지 없이 보통 자리(필요하면 `🧪 시험 보고 있음` 흐린 글자만).
> - **스파이크 결과(§8-0, 2026-12-01 개발실) — I5·I6·I9 를 바꿈**: html2canvas 1.4.1·modern-screenshot 은 sandbox(출처 null) 안에서 **실패**(내부 복제 iframe 이 다른 불투명 출처가 됨).
>   **html-to-image 1.11.13**(SVG foreignObject, iframe 안 만듦)은 Chromium·WebKit 둘 다 **성공** — 가짜 교체 확인서·실제 철수 확인서 모두 1240×1819, 장당 255~264KB, 로고·글꼴 정상.
>   - 사본 `public/vendor/html-to-image-1.11.13.min.js`(npm 파일 그대로, UMD 전역 `htmlToImage`, 머리 라이선스 주석), 호출 `htmlToImage.toCanvas(pageEl, { pixelRatio: 1240 / 장 실측 폭, backgroundColor: '#fff', style: { margin: '0' }, fontEmbedCSS })` — **`style.margin '0'` 필수**(없으면 오른쪽 잘림).
>   - **글꼴**: `skipFonts:true` 금지(줄바꿈·체크박스 깨짐), 기본값은 Pretendard 전부(4.6~21MB) → **부모가 필요한 글자만**: Pretendard 동적 서브셋 CSS(jsdelivr — 영업 양식과 같은 의존)에서 문서 글자에 걸리는 `unicode-range` 의 woff2 만 받아 data URL `fontEmbedCSS`(12~14파일·~330KB, 0.4~1.3초) → capture 메시지에 실어 보냄. 제목 `→` 가 `->` 로 찍히는 작은 차이(글자 목록에 `→` 등 더해 확인).
>   - I15 확정: Chromium 은 **화면 밖·스크롤 밖 iframe 에선 안 끝남** → 보이는 카드 안 작은 축소 미리보기(transform scale) 에서 캡처(되는 것 확인), `display:none` 금지. iframe 높이는 `sales-confirm:size` 의 height 로 키울 것(아래 장 잘림).
>   - I7: `sales-confirm:size` 받은 뒤 capture(따로 지연 불필요), 장 = `.page`(실제 철수 1장·토끼 로고 외 그림 0). I8 다시 굽기 `createImageBitmap` 두 브라우저 OK.
>   - 시험 코드: 스크래치패드 `cfspike\`(가짜 자료만). 아이폰 실기기·카톡 안 브라우저는 아직 — 배포 뒤 꼭.

사용자 말: "반출보고에서도 확인서도 같이 보여져야 하는데 현장사진과 함께 사진 url 에 있어야 하는 거야 / 어차피 확인서 이미지 데이터가 있잖아"(+ 영업 교체 확인서 그림·현장 사진 2장 보냄),
"철수된 것을 데이터에서 골라서 올리는 거니까 반출 보고 하면 철수에서 빠지는 게 맞지?"

크기: **큰 일**(두 덩어리, 파일 20개 안팎). **SQL 없음.** 외부 쓰기: 카톡 글 한 줄(Q2 답이 "예"일 때만) → integration-rules 구현 뒤 1번. 영업 서버·시트·네이버·IT재고 쓰기 없음.
덮어쓰는 설계: `docs/tasks/2026-12-01-withdrawal-pull-confirm.md`(P1~P28) — 바뀌는 것은 맨 끝 §12 표. 그 설계의 "2단계 — 확인서 목록에 📥 반출 n/m"을 이번에 ②로 함.

---

## 0. 쉬운 말 요약 (사용자에게 보여 줄 한 쪽)

**① 확인서 그림**
- 반출 보고에서 영업 철수·교체 확인서를 고르면, 앱이 **영업 웹앱의 그 확인서를 그대로 그림(JPEG)으로 떠서** 현장 사진과 같은 곳에 올려 둬요(몇 초).
- 카톡의 "사진 모아보기" 주소를 열면 **맨 위에 📄 영업 확인서 그림**, 그 아래 📷 현장 사진이 나와요. 확인서가 2장이면 그림도 2장.
- 그림은 **보고할 때 모습 그대로 남아요** — 나중에 영업이 확인서를 고쳐도 그림은 안 바뀌어요.
- 영업 웹앱에 연결이 안 돼 그림을 못 만들면 보내기는 그대로 되고, "확인서 그림 없이"로 저장돼요(Q1 — 나중에 붙이기 추천).
- 그림은 영업 웹앱 **화면** 그대로라 **서명 칸은 비어 있어요**. 고객 서명 받은 종이는 지금처럼 사진으로 찍어 주세요(Q3).

**② 반출 보고가 끝난 철수 확인서 접기**
- 확인서의 IT 기기가 **전부 처리**되면(보고에 '들어옴' 또는 '다음에 회수'가 아닌 이유로 '안 들어옴') → 반출 보고의 확인서 고르기 목록과
  영업 확인서 메뉴의 `철수·이전·판매` 목록에서 **아래 접힌 "✅ 반출 보고 끝 n장"으로** 내려가요. 번호·업체로 찾으면 그대로 나와요.
- 일부만 끝났으면 목록에 남고 `📥 반출 1/2` 표시.
- 영업 확인서의 처리여부(접수·출고 등)는 **자동으로 안 바꿔요** — 반출 보고를 보고 계산해서 보여 주기만. 보고를 지우면 다시 나타나요.
- 지금은 카톡 시험 모드라 보고가 전부 "시험" — **시험 보고도 '끝'으로 셈**해요(연습으로 만든 보고 때문에 숨은 확인서는 그 보고를 지우면 다시 나와요).

---

## 1. 목표와 쓰는 사람

- **한 줄 목표**: ① 반출 보고 공개 앨범에 그 보고의 영업 철수·교체 확인서를 **보고 당시 그림**으로 현장 사진과 함께 남긴다. ② 반출 보고로 끝난 확인서를 고르기·확인서 목록에서 접는다.
- **쓰는 사람**: 현장 IT팀원 핸드폰(홈 화면 앱 — 확인서 고르기 → 그림이 저절로 만들어짐), 사무실 PC(상세·`철수·이전·판매` 목록), 카톡방 `! IT 반출` 사람들(앨범 — 로그인 없음, 핸드폰).

---

## 2. 조사 — 지금 있는 것

### 2-1 확인서 "그림 파일"은 없다
- 우리에게 있는 것은 ① `it_sales_confirms.payload`(원문 JSON)와 **영업 실시간 HTML 중계** `POST /api/sales-confirms/form-html {id}`(JSON 으로만 감쌈, 2MB·4초, ⑤ `'html'` 줄로 **2초 간격** 막기)뿐. 영업 웹앱도 그림을 만들어 두지 않음(HTML 로 그림).
- 교체 = 우리 사본 렌더러(`lib/salesConfirms/salesForm/swapDoc.ts renderSwap`)가 있음. **철수 = 사본 렌더러 없음**(`salesForm/pull.ts` 는 모양·카톡 파싱만, 그리는 코드는 영업에만) → 철수는 **영업 실시간 HTML 만**.
- 출력 창(`components/salesConfirms/SalesPrintDialog.tsx`)의 '영업 원본 보기'·`buildOtherPrint` = DOMParser → `itFill.applyFillPlan(빈 plan)`(토끼 로고를 우리 `public/confirm/rabbit.png` 로 바꾸고 인쇄·높이 신호 스크립트 FILL_JS 를 붙임) → `serializeFilled` → iframe `srcDoc` + `sandbox="allow-scripts allow-modals"`. **이 길을 그대로 씀**(I5).
- 영업 양식 글꼴 = jsdelivr 의 Pretendard CSS(`confirmDoc.ts FONT_LINK`), 그림 = 토끼 로고 하나(119KB PNG). 앱에 CSP 없음(`next.config.mjs`·`vercel.json` 확인).

### 2-2 그림을 서버에서 만들 수 있나 → 안 됨
- Vercel 함수에서 HTML → 그림은 헤드리스 크롬(50MB 한도·느림)이 필요 → 안 씀. **브라우저가 만든다.**

### 2-3 html2canvas 가 샌드박스 안에서 되는지 (코드로 확인한 것)
- 의존성 `html2canvas 1.4.1`(`node_modules/html2canvas/dist/html2canvas.min.js` UMD 있음). 지금은 `lib/captureImage.ts`(재고현황판 캡처, 우리 문서에서)만 씀.
- **영업 HTML 은 우리 문서에 못 넣음**(CLAUDE.md 「출력 1차」) → html2canvas 를 **sandbox iframe 안에서** 돌려야 함. 부모는 iframe DOM 을 못 만짐(출처가 다름) → 그림만 postMessage 로 받음.
- html2canvas 의 그림 처리(`CacheStorage` — esm 5687·5736줄): 문서 출처와 다른 그림은 `useCORS`·`allowTaint` 가 꺼져 있으면 **그리지 않고 건너뜀**(캔버스가 오염되지 않음), `data:` 그림은 그대로 그림.
  sandbox 문서의 출처는 'null'(about:srcdoc) → 우리 주소의 토끼 로고도 "다른 출처" → 그냥 두면 로고만 빠짐. **부모가 로고를 data URL 로 바꿔 끼우면** 로고까지 나오고 캔버스는 깨끗함(I6).
- html2canvas 는 문서를 **자기 안에 iframe 을 하나 더 만들어** 복제한 뒤 그림 — 샌드박스 문서가 만든 빈 iframe 은 같은(불투명) 출처를 물려받아 접근 가능할 것으로 봄(명세상). **실제로 되는지는 확인 못 함 → §8-0 시험(스파이크)이 첫 일**(실패하면 멈추고 보고).
- 글꼴: html2canvas 1.4.1 은 복제 문서의 `document.fonts.ready` 를 기다림(esm 5241줄). jsdelivr 는 CORS 를 열어 둠 → 글꼴 문제 없음(글꼴은 캔버스를 오염시키지 않음).
- html2canvas 를 iframe 안에 넣는 법: `<script src="https://<우리 앱>/vendor/html2canvas-1.4.1.min.js">` — **우리 public 사본**(npm 파일과 바이트까지 같게, 판 번호를 파일 이름에). CDN 안 씀(제3자 의존 추가 없음).
  스크립트 글자를 srcDoc 에 직접 넣지 않음(min.js 안에 `</` 가 있을 수 있어 `<script>` 가 끊김 — FILL_JS 와 같은 규칙).

### 2-4 사진·앨범 지금 모양
- 사진 = 공개 버킷 `prep-photos` 의 `withdrawal/<보고 id>/<13자리 시각>-<16진 12>.jpg`(서버가 이름 정함, `lib/withdrawal/storage.ts FILE_NAME`), JPEG 2MB·40장, **보고가 저장되면 올리기·지우기 거절**(`app/api/withdrawal/photo/route.ts`).
- 보내기(`app/withdrawal/actions.ts submitWithdrawalReport`)가 폴더를 다시 읽어(`serverPhotos`) `photos` jsonb 에 저장, 카톡 글 `📷 현장사진 n장 모아보기:`(`message.ts`).
- 앨범 `app/album/page.tsx` → 출고 준비 `getAlbum` → 없으면 `lib/withdrawal/album.ts getWithdrawalAlbum`(company·report_date·units·photos 만 읽음) → `components/shipmentPrep/AlbumGallery.tsx`(정사각 썸네일 + `PhotoLightbox` — 손가락 확대 0.3~5배 있음).
- 보고 표 `confirms` jsonb(블록 C — 사용자가 실행함) = 보낼 때 확인서 **사본**(`confirmLines.ts confirmSnapshot` — 머리 + IT 줄, 연락처 없음). 목록(`store.ts LIST_COLS`)도 `confirms` 를 읽음.

### 2-5 "반출 끝" 지금 모양
- 반출 고르기(`components/withdrawal/ui/ConfirmPicker.tsx`): 이미 보고한 확인서도 그대로, 카드에 "이미 들어옴 n대"(`earlierByLine` — **시험 아닌** 보고의 들어온 줄만 셈 = 두 번 보고 막는 잠금).
  API `app/api/withdrawal/confirms/route.ts` 가 `earlierReportsByConfirm`(`id,report_date,is_test,units` · `confirm_ids && ids`) 한 번 읽음 — **안 들어옴 이유(missing_units)는 안 읽음**.
- 영업 확인서 목록(`components/salesConfirms/SalesConfirmListPage.tsx`, `/confirm-form`): `철수·이전·판매` 항목(group 'other')은 반출 보고를 전혀 모름.
  **자동 새로 고침(1분, `useAttentivePolling`)은 영업 가져오기만** 부르고, 목록 다시 읽기(`reload`)는 바뀐 게 있을 때만, 출고 일정 배지(`loadBadges`)는 **열 때·🔄 때만**. 숫자 `groupCounts` 는 숨김과 상관없이 전체 줄 수.
- 교체 확인서는 `출고 준비 확인서` 항목(group 'ship')에 있음 — 새 기기 출고가 남은 확인서라 반출이 끝나도 출고 쪽은 안 끝남(R6).

---

## 3. 결정 표 — ① 확인서 그림 (I)

| # | 결정 | 상태 | 이유 |
|---|---|---|---|
| **I1** | 그림 = **영업 실시간 HTML('영업 원본 그대로' — IT 값 없음)** 을 브라우저가 JPEG 으로 뜸. 가리기 없음 | 확정(사용자 답) | 사용자가 보낸 그림이 영업 양식 그대로 |
| **I2** | **언제**: 확인서를 **고르는 순간** 앱이 저절로 만들어 올려 둠(확인서마다, 차례로). [보내기] 때 만들지 않음 | 추천(팀장 생각과 같음) | 보내기 순간을 느리게·실패하게 만들지 않음. 미리보기로 사람이 그림을 봄 |
| **I3** | 대안 "앨범을 열 때마다 서버가 다시 그림"은 **안 함** | 판단 | 서버는 HTML 을 그림으로 못 바꿈(§2-2) → 앨범 화면에 영업 HTML 을 iframe 으로 띄우는 길뿐인데: 로그인 없는 공개 화면이 열릴 때마다 영업 서버를 부름(남이 링크로 영업 서버를 두드릴 수 있음·⑤ 2초 간격에 걸려 "busy"), 영업이 고치면 앨범도 바뀜(회수 때 기록이 아님), 영업이 꺼지면 앨범이 깨짐, 카톡 안 브라우저에서 확대·저장이 안 됨 |
| **I4** | 사본 렌더러로 대신 그리기(교체만 가능)는 **안 함** — 영업 HTML 을 못 받으면 그림 없이(I13) | 추천 | 철수는 사본이 없어 어차피 같은 처리가 필요. 사본은 11-27 판이라 지금 영업 종이와 다를 수 있음. 교체 formDoc(연락처 포함)을 브라우저로 보내는 새 길도 안 만듦 |
| **I5** | HTML 받기 = 기존 `POST /api/sales-confirms/form-html` 을 **화면이 부름**(반출 서버 코드는 `it_sales_*`·⑤ 에 손대지 않음 — 0229d37 QA 규칙 유지). 받은 HTML → DOMParser → `itFill.applyFillPlan(doc, 빈 plan, 'confirm')`(= 원본 보기와 같은 한 길, 값 안 넣음) → 아래 I6 → `serializeFilled` → **새 iframe `sandbox="allow-scripts"`**(인쇄 안 하니 allow-modals 도 뺌, **allow-same-origin 절대 금지**) | 확정(규칙) | 출력 창과 같은 안전 규칙. salesConfirms 파일은 import 만 |
| **I6** | DOMParser 문서에 우리가 더하는 것(전부 DOM API — `setAttribute`·`createElement`·`textContent`, innerHTML·HTML 정규식 금지): ⓐ 우리 주소 `/confirm/…` 그림(applyFillPlan 이 바꿔 둔 토끼)을 **data URL** 로(부모가 `fetch('/confirm/rabbit.png')` 한 번 → FileReader, 창마다 기억) ⓑ `<script src="<origin>/vendor/html2canvas-1.4.1.min.js">` ⓒ 우리 캡처 스크립트 `CAPTURE_JS`(글자 상수, `</` 없음 — FILL_JS 와 같은 규칙) | 확정 | 캔버스 오염 막기(§2-3). 모르는 다른 그림은 html2canvas 가 건너뜀(실패 아님) |
| **I7** | 캡처 신호(이름 `WD_CAPTURE_MSG_*`, source `'wd-confirm'`): 부모 → iframe `{type:'wd-confirm:capture', width:1240}` / iframe → 부모 `{type:'wd-confirm:page', index, total, blob}`(장마다) · `{type:'wd-confirm:fail', reason}`. iframe 은 FILL_JS 의 `sales-confirm:size`(글꼴 준비 뒤) 신호가 온 뒤에야 부모가 capture 를 보냄. 장 = 영업 `.page` 요소(없으면 body 하나, 높이 A4 3장에서 자름), 확인서당 **최대 6장** | 추천 | 출력 창 신호 규칙과 같은 모양 |
| **I8** | 부모 검사: `e.source === 이 iframe.contentWindow`·source·type·index/total 정수 범위·`blob instanceof Blob`·`type==='image/jpeg'`·3MB 이하. 그다음 **부모가 다시 구움**: `createImageBitmap(blob)`(안 되면 Image+object URL) → 가로 600~2400·세로 600~4000px 검사 → 우리 캔버스에 가로 **1240px**(A4 150dpi)로 → `toBlob('image/jpeg', 0.8)` → 2MB 넘으면 0.65 로 한 번 더 → 그래도 넘으면 실패 | 확정 | 우리가 올리는 것은 늘 우리 코드가 만든 순수 JPEG. 받은 blob 은 출처가 없어 부모 캔버스를 오염시키지 않음 |
| **I9** | 크기 목표 **장당 300~500KB**(상한 2MB = 지금 사진 한도). html2canvas `scale = 1240 / 장 폭`, `backgroundColor '#fff'`, `useCORS:false`·`allowTaint:false`, `logging:false`, `imageTimeout 8000` | 추천 | 핸드폰에서 손가락으로 키워 전화번호·S/N 이 읽히는 크기. 전송량은 §7 |
| **I10** | 파일 이름(서버가 정함) `withdrawal/<보고 id>/cf-<확인서 id>-<batch 13자리>-p<k>of<n>-<16진 8>.jpg` — batch = 화면이 캡처를 시작한 시각(ms, 서버가 지금 ±24시간인지 검사). **지금 사진 이름(FILE_NAME)과 안 겹치게** 해서 `listWithdrawalPhotos`·사진 줄·"사진 1장 이상"·`photos` 칸·카톡 "현장사진 n장"이 **그대로**(확인서 그림은 현장 사진 수에 안 들어감) | 확정 | 옛 코드가 cf- 파일을 모르고 지나가게 — 회귀 위험 0에 가깝게 |
| **I11** | 보낼 때 서버: 폴더를 다시 읽어 **고른 확인서마다 가장 새 "다 갖춘" batch**(p1~pn 이 다 있음)만 골라 `confirms[i].image = { pages:[{path, at}], capturedAt }` 로 **확인서 사본 안에** 저장(jsonb — **SQL 없음**). URL 은 저장 안 하고 읽을 때 `getPublicUrl` 로 만듦(목록 `LIST_COLS` 가 confirms 를 읽으므로 글자 줄이기). 고르지 않은 확인서·옛 batch 파일은 INSERT 성공 뒤 **최선노력으로 지움**(실패는 code 로그만) | 추천 | 사진 칸(photos)은 현장 사진만으로 둬 기존 계산이 안 흔들림 |
| **I12** | 그림이 없는 확인서가 있어도 **보내기를 막지 않음** → 응답 `confirmWarnings` "확인서 R-… 그림 없이 저장했어요"(+ Q1 이 추천안이면 "상세에서 붙일 수 있어요") | 추천(**Q1**) | 영업 웹앱이 잠깐 꺼져도 현장 보고는 되어야 함 |
| **I13** | 화면 [보내기]: 그림을 **만드는 중**이면 끝날 때까지(최대 30초) 단추가 "확인서 그림 만드는 중…" — 실패한 확인서는 확인 창에 "확인서 그림: R-… 못 만듦(그림 없이 보내요)" 한 줄 | 추천 | 반쯤 올라간 batch 로 보내지 않게(서버도 "다 갖춘" batch 만 — I11) |
| **I14** | 나중에 붙이기(**Q1 추천안**): 보고 상세에서 그림 없는 확인서마다 `📄 확인서 그림 붙이기` — **더하기만**(이미 있는 그림은 못 바꿈·못 지움). 사진 라우트가 저장된 보고에 cf- 파일 올리기를 받는 **좁은 예외**: 그 보고 `confirm_ids` 에 있고 사본에 그림이 아직 없는 확인서만 → 다 올린 뒤 서버 액션 `attachWithdrawalConfirmImage(reportId, confirmId)` 가 폴더를 다시 읽어 그 확인서의 새 batch 로 `confirms` 를 **`updated_at` 조건부 update**(DB 가 준 문자열 그대로 `.eq`). 카톡 글은 안 바뀜(이미 보낸 글), 앨범에는 바로 보임 | 추천(**Q1**) | 철수는 사본이 없어 영업이 꺼진 날 그림을 영영 못 남김. 카톡 링크는 그대로라 W15(보낸 사진 못 지움) 정신을 지킴. 오늘 저장한 시험 보고에도 이걸로 붙여 볼 수 있음 |
| **I15** | 캡처 iframe 은 **화면에 보이는 자리**에 둠(확인서 블록 맨 위 `ConfirmImageCard` 안 작은 미리보기 — 794px 문서를 축소). 화면 밖에 숨기지 않음 | 추천(§8-0 결과로 확정) | 크롬은 화면 밖 다른 출처 iframe 의 그리기를 멈춤 → 캡처가 안 끝날 수 있음. 보이면 사람도 그림을 미리 봄 |
| **I16** | 차례: 확인서마다 하나씩(HTML 받기 → 캡처 → 장마다 올리기). form-html 이 'busy'(⑤ 2초)면 2.1초 뒤 한 번 더(출력 창 `fetchFormHtml` 과 같은 규칙 — 그 함수는 컴포넌트 안 비공개라 **반출 쪽에 30줄 복사**, salesConfirms 파일은 안 고침) | 확정 | 확인서 2장을 빨리 고르면 두 번째가 busy |
| **I17** | 다시 만들기: `🔄 다시 만들기`(사람) · 보내기 실패 `confirm_changed` 로 확인서를 다시 불러 판(ver)이 바뀌었을 때(저절로). 새 batch 가 다 올라가면 옛 batch 를 DELETE(안 보낸 보고만 — 지금 라우트 규칙). 확인서를 빼면 그 확인서 그림도 DELETE(실패해도 보낼 때 서버가 무시) | 추천 | — |
| **I18** | 새로 고침·끊김 뒤 이어 쓰기: 사진 GET 이 `confirmImages`(확인서별 가장 새 다 갖춘 batch)도 돌려줌 → 카드 "✅ 준비됨 n장"(그림은 누를 때만 내려받음 — 전송량) | 추천 | draft 에 그림 상태를 따로 안 둠 |
| **I19** | 앨범: 반출 보고면 **📄 영업 확인서**(확인서 순서·장 순서) 줄을 맨 위, 그 아래 📷 현장사진. 머리 "12/1(월) · 현장사진 3장 · 확인서 1장". 확인서 그림 이름표 "R-000000-01 철수 확인서 (1/2)". `AlbumGallery`(출고 준비와 같이 씀)는 **안 고치고** 두 번 씀 | 추천 | 출고 준비 앨범 회귀 0 |
| **I20** | 앨범 페이지에 `robots: noindex, nofollow` 메타(출고 준비 앨범에도 같이 붙음 — 해 없음) | 추천 | 링크로만 여는 화면. 전화번호가 든 그림이 검색에 잡히지 않게(사용자 결정을 거스르지 않는 최소한) |
| **I21** | 카톡 글: 그림이 1장 이상 붙은 보고만 마지막 줄을 `📷 현장사진 3장 · 확인서 1장 모아보기:` 로(확인서 n장 = 그림 장 수). **확인서 없는 보고·그림 없이 보낸 보고는 지금 글과 글자까지 같음** | 추천(**Q2**) | 앨범에 확인서가 있다는 걸 카톡에서 알게 |
| **I22** | 상세 `/withdrawal/<id>`: 확인서 상자(`ConfirmSummaryBox`)에 "📄 확인서 그림 2장 · 12/1 14:03 영업 양식" + `보기`(누르면 PhotoLightbox — 그때 내려받음), 없으면 "그림 없음" + I14 단추 | 추천 | 전송량(상세를 열 때마다 400KB 내려받지 않게) |
| **I23** | 보고 지우기·쓰던 보고 버리기: `removeWithdrawalFolder` 가 cf- 파일까지 지움. 지울 때 확인 문구 "사진 n장·확인서 그림 m장도" | 확정 | 지금 함수는 FILE_NAME 만 지워 cf- 가 남음 |
| **I24** | 저장소 한도: cf- 파일 보고당 **20개**(모든 batch 합 — 넘으면 올리기 거절 "다시 만들기를 너무 많이 눌렀어요"), 확인서당 6장 | 추천 | 다시 만들기 남용 막기 |

## 4. 결정 표 — ② 반출 끝 (R)

| # | 결정 | 상태 | 이유 |
|---|---|---|---|
| **R1** | 확인서 **IT 줄마다** 상태를 저장된 반출 보고 전부(시험 포함)로 계산: **들어옴**(어느 보고든 기기가 그 줄) > **끝난 안 들어옴**(이유가 '다음에 회수'가 아닌 것 — 고객 보관·분실·확인서 잘못·기타) > **나중**('다음에 회수') > **안 정함**(보고에 없음). 옛 열쇠는 지문(`findLineByKey`)으로 **지금 ① 줄**에 맞춤 | 확정(팀장 안) | 사용자 말 "반출 보고 하면 철수에서 빠지는 게 맞지" |
| **R2** | **끝** = IT 줄이 1개 이상이고 전부 들어옴·끝난 안 들어옴. **일부** = 보고가 있는데 끝이 아님(`📥 반출 1/2` — 분자 = 들어옴 + 끝난 안 들어옴, 분모 = IT 줄). 보고 없음 = 표시 없음 | 확정 | — |
| **R3** | 영업이 보고 **뒤에** 확인서를 고쳐 줄이 바뀌면, 지문으로 못 맞춘 줄은 '안 정함' → 저절로 "일부"로 돌아와 목록에 다시 나옴(+ "영업이 고침" 표시는 안 함 — 숫자로 충분) | 추천 | 안전한 쪽(숨겨서 놓치는 일 없음) |
| **R4** | **시험 보고도 셈**(끝·일부 둘 다). 두 번 보고 막는 **잠금 규칙(P16 — 시험 아닌 보고만)은 그대로**. 카드·배지에 시험 보고만 있으면 "(시험)" | 확정(팀장 안) | 지금은 전부 시험이라 안 세면 써 볼 수 없음. 시험 기간에 실제로 회수한 것도 기록이므로 카톡을 켠 뒤에도 셈 |
| **R5** | 영업 ③ 처리여부·①~⑤ 에 **아무것도 안 씀**(계산해서 보여 주기만). 보고를 지우면 다시 나옴 | 확정 | CLAUDE.md "③ 처리여부는 자동으로 안 바꿈" |
| **R6** | `/confirm-form` 에서 접는 것은 **`철수·이전·판매` 항목의 철수 줄만**(이전·판매는 반출 대상 아님). 교체 확인서(`출고 준비 확인서` 항목)는 **안 접고** 배지 `📥 반출 끝`만 — 새 기기 출고가 남은 확인서 | 추천(**Q4**) | 반출이 끝나도 출고 쪽은 안 끝났을 수 있음 |
| **R7** | 접는 조건 = 그 항목 + 처리여부 거르기 '기본' + 검색 글 없음 + (출고 준비) 날짜 보기 아님. 접힌 것은 표 아래 `<details>` "✅ 반출 보고 끝 n장"(펼치면 같은 표). 검색·'전체'·'처리여부 고름'이면 표 안에 배지와 같이. `isHiddenByDefault`(types.ts — 홈도 씀)는 **안 고침**, 숫자 `groupCounts` 도 그대로(지금도 숨김과 상관없는 전체 수) | 추천 | 숨김 규칙 "한 곳" 원칙을 안 흔듦 |
| **R8** | 배지 `📥 반출 끝 12/1` / `📥 반출 1/2` 를 누르면 **그 반출 보고 상세**(가장 최근 보고 — 여러 개면 상세의 확인서 상자에 다 보임). 줄 자체를 누르면 지금처럼 확인서 상세 | 추천 | "누르면 그 보고로"(팀장 안). 표 줄 누르기와 안 섞이게 배지만 링크 |
| **R9** | 반출 고르기 목록(`ConfirmPicker`): 날짜 보기에서 끝난 확인서는 아래 접힌 "✅ 반출 보고 끝 n장", 일부는 카드에 `📥 반출 1/2`(지금 "이미 들어옴 n대" 자리를 이걸로 — 잠긴 줄 수는 체크표가 그대로 보여 줌). **찾기(번호·업체)에선 끝난 것도 보통 자리**에 배지와 함께. 끝난 카드는 `보고 보기`(주) + `이 확인서로 다시 쓰기`(작게 — 시험 보고만 있는 확인서를 카톡을 켠 뒤 진짜로 보낼 때) | 추천 | 잘못 끝으로 센 경우의 출구 |
| **R10** | 읽기(전송량): ⓐ 반출 고르기 API 는 **지금 읽는 그 쿼리에 `missing_units` 칸만 더함**(추가 요청 0). ⓑ `/confirm-form` 은 **열 때 1번 + 🔄(manual·날짜 받기) + 목록이 바뀌어 다시 읽은 뒤**에만 — 1분 자동 새로 고침에는 **절대 안 붙임**(§7-2). 보낼 id = 목록의 철수·교체 줄(지운 건 제외, 최대 500). 서버는 **반출 보고 먼저**(`confirm_ids && ids`, GIN 색인) 읽고 → 보고가 있는 확인서만 ① 줄을 읽음 | 확정 | 보고 없는 확인서는 ① 을 안 읽음 |

---

## 5. 데이터 설계 (SQL 없음)

### 5-1 저장소(공개 버킷 `prep-photos`, 기존 폴더)
```
withdrawal/<보고 id>/<13자리>-<hex12>.jpg                            ← 현장 사진(지금 그대로)
withdrawal/<보고 id>/cf-<확인서 id>-<batch 13자리>-p<k>of<n>-<hex8>.jpg  ← 확인서 그림(새, 서버가 이름 정함)
   CONFIRM_FILE_NAME = /^cf-([a-z0-9]{6,32})-(\d{13})-p([1-6])of([1-6])-[0-9a-f]{8}\.jpg$/   (k ≤ n)
```
- 확인서 id 꼴은 `WITHDRAWAL_CONFIRM_ID_PATTERN`(config.ts)과 같게. 공개 URL 은 지금처럼 `getPublicUrl`.

### 5-2 보고 표 `confirms` jsonb 사본에 더하는 칸(코드 기준 = `lib/withdrawal/types.ts`)
```
confirms[i].image? : { capturedAt: string /*ISO = batch*/, pages: { path: string, at: string }[] /*p1..pn 순*/ }
```
- `readStoredConfirms`(confirmLines.ts)가 모양 검사(path 는 `cf-…` 꼴 + 그 보고 폴더 안인지는 store 가 id 로 확인) → 화면 모양엔 `url` 을 붙여 돌려줌.
- 옛 보고·그림 없는 확인서 = `image` 없음. **SQL·check 바꿀 것 없음**(`confirms` 는 배열이기만 하면 됨).
- draft(`draftStorage.ts` v2)는 안 바뀜 — `readStoredConfirms` 가 `image` 를 읽어도 draft 엔 없음.

### 5-3 API·모양 더하기
- 사진 라우트 POST 본문에 `kind:'confirm', confirmId, batch, page, pages` (없으면 지금 사진 그대로). GET 응답에 `confirmImages: {confirmId, batch, pages:[{path,url,at}]}[]`. DELETE 는 cf- 경로도 받음(안 보낸 보고만).
- `ConfirmLookupResult`(found)에 `progress?: Record<confirmId, ReturnDone>`.
- `ReturnDone = { state:'done'|'partial', done:number, total:number, later:number, testOnly:boolean, reportId:string /*가장 최근*/, reportDate:string, reports:number }`.
- `/confirm-form` 배지 액션 `listWithdrawalBadges({confirmIds}) → { ok, data: Record<confirmId, ReturnDone> } | { ok:false, error }`(읽기만).

### 5-4 보안 모델
- 표·RLS 변화 없음(서버 service_role 만, RLS 켜고 정책 없음 그대로). 공개 버킷에 파일이 늘 뿐 — 버킷 목록은 anon 이 못 봄(지금과 같음), 이름의 hex 로 추측 어려움.
- **새로 드러나는 것**: 앨범 링크를 가진 사람은 영업 확인서 전체(연락처·금액)를 봄 — 사용자 결정(맨 위). 링크가 밖으로 새면 되돌릴 길은 Supabase Storage 화면에서 파일을 손으로 지우는 것뿐(설명서에 적음).
- 로그인 붙일 때 같이 막을 곳에 더함: `attachWithdrawalConfirmImage`, `listWithdrawalBadges`.

---

## 6. 서버·화면 흐름

### 6-1 새 보고 — 핸드폰(현장)
1. 확인서를 고름(지금 그대로) → 그 확인서 블록 맨 위에 **📄 확인서 그림 카드**: "만드는 중…"(작은 미리보기에 영업 확인서가 보임 — 2~5초).
2. 끝나면 "✅ 앨범에 같이 들어가요 · 1장" + 작은 그림(이 기기 메모리의 그림 — 내려받기 없음) · `크게` · `🔄 다시 만들기`.
   못 만들면 "⚠ 확인서 그림을 못 만들었어요 — 영업 웹앱 연결 안 됨" + `🔄 다시 만들기`(보내기는 막지 않음).
3. 사진·체크표·이유(지금 그대로). 사진 칸 안내 한 줄: "영업 확인서는 앱이 그림으로 넣어요 — 서명 받은 종이가 있으면 그건 찍어 주세요."
4. `📨 보내기` → 확인 창에 "확인서 그림 1장(R-…)" 줄. 만드는 중이면 단추가 기다림(I13).
5. 저장 → 상세. 카톡(시험 모드라 안 감) 글 마지막 줄은 Q2.

### 6-2 PC
- 새 보고: 같은 카드가 오른쪽 확인서 블록 위(미리보기 조금 크게). 상세: 확인서 상자 안 "📄 확인서 그림 n장 `보기`" / 없으면 `📄 확인서 그림 붙이기`(Q1).
- 앨범(핸드폰·PC 같음): 📄 영업 확인서 줄 → 📷 현장사진 줄. 누르면 전체 화면(손가락 확대).

### 6-3 보내기 서버 순서(`submitWithdrawalReport` — 지금 순서에 한 칸)
입력 검사 → 사진(`serverPhotos` 그대로) → **확인서 그림 목록(`serverConfirmImages(rid, confirmIds)` — 저장소 목록 1번, 못 읽어도 막지 않고 그림 없이 + 경고)** → 확인서 다시 확인(지금 그대로) → 매칭 → 글(`confirmImageCount`) → INSERT(사본에 image) → (최선노력) 안 쓴 cf- 지우기 → 카톡(시험이면 안 감).
- 그림 목록 읽기를 사진 목록과 **한 번의 list 호출**로 합침(`listWithdrawalFolder` — 두 종류로 나눠 돌려줌).

### 6-4 `/confirm-form` (② 반출 끝)
1. 목록을 열면 지금 `loadBadges` 옆에서 `loadWithdrawalBadges()` 1번(철수·교체 줄 id).
2. `철수·이전·판매` 항목: 기본 보기에서 끝난 철수 줄은 표에서 빠져 아래 "✅ 반출 보고 끝 n장"(접힘). 일부는 처리여부 칸 아래 `📥 반출 1/2`.
3. 검색칸에 글이 있으면 끝난 줄도 표에 그대로(배지).
4. 배지를 누르면 `/withdrawal/<보고 id>`.
5. `출고 준비 확인서` 항목의 교체 줄: 배지만(R6).
6. 🔄·날짜 받기·목록이 바뀌어 다시 읽으면 배지도 다시(1분 자동은 아님).

### 6-5 반출 고르기(② 반출 끝)
- API 가 `progress` 를 같이 줌 → 날짜 보기: 끝난 것은 접힌 줄, 일부는 `📥 반출 1/2`. 찾기: 전부 보통 자리 + 배지. 끝난 카드 = `보고 보기` / `이 확인서로 다시 쓰기`.

---

## 7. 전송량(egress)·비용 추정

### 7-1 ① 그림
- 올리기(Storage 업로드)는 들어오는 쪽이라 한도에 거의 안 셈. 나가는 쪽 = 그림을 **볼 때**만.
- 장당 ~0.4MB(목표 300~500KB). 하루 보고 10건 × 확인서 1장 × 앨범 열람 3번 ≈ 12MB/일 → **~0.4GB/월**(조직 250GB 의 0.15%). 새 보고 화면은 로컬 그림이라 0, 상세는 `보기` 누를 때만(I22).
- 영업 웹앱 쪽: 확인서 고를 때 HTML 1번(지금 출력 창과 같은 요청, 2MB 상한·보통 수십 KB). Vercel 쪽: html2canvas 사본 ~200KB 를 캡처마다 내려받음(Vercel 전송량 — Supabase 아님).

### 7-2 ② 반출 끝 (팀장 요청 추정)
- 보고 한 줄 읽기 = units(기기당 ~0.8~1KB — 임대리스트 기록 사본 포함) + missing_units(~0.1KB/줄) + confirm_ids. 기기 3대 보고 ≈ **3~4KB**. ① 줄 읽기(보고 있는 확인서만) ≈ **1~2KB/장**.
- `/confirm-form` 한 번 읽기: 보고가 붙은 확인서 30장이면 ≈ 30×4 + 30×1.5 ≈ **0.17MB**(보고 없는 확인서는 GIN 색인 겹침 쿼리만 — 거의 0).
  열 때·🔄 때만, 하루 20~40번 → 3~7MB/일 → **0.1~0.2GB/월**.
  **1분 자동 새로 고침에 붙였다면**: 0.17MB × 60 × 9시간 × 22일 ≈ **2GB/월(켜 둔 PC 한 대당)** → 그래서 안 붙임(R10).
- 반출 고르기 API: 지금 쿼리에 missing_units 칸만 → 확인서당 수백 바이트 더.
- 더 줄이는 길(이번엔 안 함): 보낼 때 사본에 `outcome`(줄 열쇠·상태만)을 같이 적고 그것만 읽기 — units 를 안 읽어 ~70% 줄지만 옛 보고는 따로 읽어야 해 코드가 두 갈래. 보고가 수천 건이 되면 그때.

---

## 8. 작업 분해 (파일이 안 겹치게)

**순서**: §8-0 스파이크(그림이 실제로 되는지 — 안 되면 여기서 멈추고 팀장 보고) → developer A 가 `types.ts`·`config.ts` 먼저(30분) → 나머지 병렬 → integration-rules(Q2 가 "예"면) → qa-checker → deploy-check.
**SQL 없음 → db-schema·sql-review 안 부름.**

### 8-0 스파이크 (developer B, 반나절, **커밋 없음**, 결과는 숫자·성공 여부만 보고)
1. 스크래치패드에 정적 시험 페이지: 부모 문서 + `iframe sandbox="allow-scripts" srcdoc=…`(내용 = `renderSwap`(가짜 자료 OO상사·홍길동·A0001)로 만든 HTML → DOMParser → applyFillPlan(빈) → 토끼 data URL → html2canvas `<script src>` → CAPTURE_JS).
2. Playwright **Chromium + WebKit**(아이폰 사파리 대신)으로: 캡처 성공·걸린 시간·장당 JPEG 크기·로고 나옴·글꼴(Pretendard) 나옴·`toBlob` SecurityError 없음 · **iframe 이 화면 밖일 때**도 끝나는지(I15 결정).
3. 배포 사이트에서(읽기만) 철수 확인서 1장의 영업 실시간 HTML 로 같은 캡처 — `.page` 가 있는지·장 수·모르는 그림이 있는지. **실제 고객 내용이 든 그림·HTML 은 스크래치패드에만, 보고엔 숫자만, 끝나면 지움.**
4. 실패하면: 대안 — (가) 우리가 그리는 "확인서 요약 그림"(우리 사본 값만, 영업 양식 아님) (나) 앨범에 요약 표(그림 아님). 팀장이 사용자에게 다시 물음.

### 8-1 누가 무엇을

| 누가 | 할 일 | 파일 |
|---|---|---|
| **developer A** (서버, opus 권함) | ① 타입·상수(I10·I24·ReturnDone) ② 저장소: `CONFIRM_FILE_NAME`·`storeConfirmImage`·`listWithdrawalFolder`(사진·그림 한 번에)·`removeWithdrawalFolder` 가 cf- 까지 ③ 순수 새 파일 둘 ④ 사진 라우트(kind confirm·GET confirmImages·DELETE cf-·저장된 보고 좁은 예외 I14) ⑤ 보내기(I11·I12)·`attachWithdrawalConfirmImage`(I14 — Q1 답 전엔 만들되 화면 단추는 B 가 Q1 답 뒤에) ⑥ `readStoredConfirms` image 읽기·store 조건부 update ⑦ 글(I21 — Q2 답 뒤) ⑧ 앨범 읽기(confirms 칸 — 블록 C 전 42703/PGRST204 이면 옛 칸으로 다시)·앨범 화면(I19·I20) ⑨ ② 읽기: `readConfirmReports(ids)`(units·missing_units 한 번, 지금 `earlierReportsByConfirm` 은 이걸 써서 **같은 결과**를 내게) + `returnProgressForConfirms(ids)`(보고 먼저 → 보고 있는 확인서만 ①) ⑩ 반출 고르기 API 에 `progress` | `lib/withdrawal/{types,config,storage,store,album,confirmLines,confirmSource,message}.ts`, 새 `lib/withdrawal/confirmImageRules.ts`(순수 — 이름 읽기·확인서별 가장 새 다 갖춘 batch 고르기·지울 것 고르기), 새 `lib/withdrawal/returnProgress.ts`(순수 — R1~R4), `app/api/withdrawal/{photo,confirms}/route.ts`, `app/withdrawal/actions.ts`, `app/album/page.tsx` |
| **ui-designer** | 보여 주기만(props) + CSS: 그림 카드(만드는 중 미리보기 자리·준비됨·실패·다시 만들기·크게), 확인서 상자 그림 줄·붙이기 단추 자리, 고르기 목록 접힌 줄·`📥 반출 n/m` 배지·끝난 카드 두 단추, `/confirm-form` 배지·접힌 줄 모양 클래스 | 새 `components/withdrawal/ui/ConfirmImageCard.tsx`, `components/withdrawal/ui/{ConfirmPicker,ConfirmSummaryBox}.tsx`, `app/globals.css`(`.wd-cfimg-*`·`.wd-cf-done-*`·`.sc-wd-*` — PC 규칙은 핸드폰 블록 **앞**, 핸드폰은 블록 안) |
| **developer B** (화면 — 그림) | §8-0 스파이크 → 캡처 모듈(I5~I9·I16: form-html 부르기·DOMParser·applyFillPlan·data URL·스크립트 꽂기·신호 검사·다시 굽기·올리기) → 훅(차례·다시 만들기·확인서 빼면 지우기·GET 으로 되살리기·보내기 기다림) → 새 보고·상세에 붙이기(I13·I14·I22) → html2canvas 사본 → 설명서 | 새 `lib/withdrawal/confirmImage.ts`(**브라우저 전용** — 'use client' 쪽에서만 import, server 파일 import 금지), 새 `components/withdrawal/useConfirmImages.ts`, `components/withdrawal/{WithdrawalForm,WithdrawalDetail}.tsx`(카드 자리·props 넘기기·`found.progress` 를 ConfirmPicker 로), 새 `public/vendor/html2canvas-1.4.1.min.js`(npm 파일 그대로 복사, 머리 라이선스 주석 포함), `lib/manual/docs/withdrawal.ts` |
| **developer C** (화면 — `/confirm-form` 반출 끝) | 배지 읽기 액션(읽기만) · 목록 열 때/🔄/다시 읽은 뒤 1번 · 철수 줄 접기(R7) · 표 배지 링크(R8) · 교체 줄 배지만(R6) · 설명서 꼭지 | 새 `app/confirm-form/withdrawalBadgeActions.ts`('use server' — async 함수만 export, `lib/withdrawal/confirmSource.ts returnProgressForConfirms` 만 부름), `components/salesConfirms/{SalesConfirmListPage,SalesConfirmTable}.tsx`, `lib/manual/docs/shipping.ts`('철수·이전·판매 — 따로 보기' 꼭지) |
| **integration-rules** | 구현 **뒤**: §8-3 기준(카톡 글 한 줄이 바뀌면) | — |
| **qa-checker** | §8-2 | — |
| 팀장 | diff 직접(특히 캡처 모듈의 sandbox·신호 검사, 사진 라우트 예외, 조건부 update), `lib/releases.ts`, CLAUDE.md 반출 절, deploy-check 전후 | — |

**안 건드림**: `lib/salesConfirms/**`(import 만 — itFill·types), `components/salesConfirms/SalesPrintDialog.tsx`, `app/api/sales-confirms/**`, `components/shipmentPrep/AlbumGallery.tsx`, `components/PhotoLightbox.tsx`, `lib/messengerOutbox.ts`, `deliverWithdrawalKakao`, `isHiddenByDefault`, 출고 준비 전부, `supabase/**`.

### 8-2 qa-checker 검사 목록
- **공통**: `npx tsc --noEmit`, `npm run build`(설명서 key/id), 바뀐 파일이 위 표 안, "안 건드림" diff 0, 비밀값·실제 상호/이름/전화/자산번호 없음, 'use server' 는 async 만 export, 로그·응답엔 code 만.
- **순수(Node 24 로 바로)**: `confirmImageRules` — 이름 꼴(k>n·7장·다른 보고 폴더·옛 사진 이름 거절), 확인서별 가장 새 **다 갖춘** batch(p2 만 빠진 새 batch 는 버리고 옛 다 갖춘 batch), 고르지 않은 확인서 무시, 장 순서. `returnProgress` — 들어옴 > 끝난 안 들어옴 > 나중 > 안 정함, '다음에 회수'만 남으면 partial, 시험 보고만으로 done + testOnly, 옛 열쇠 지문 맞춤, 영업이 줄을 더하면 done → partial, 보고 0이면 없음, IT 줄 0이면 없음.
  `message` — 그림 0장이면 **지금 글과 글자까지 같음**(기존 예시 전부 + 확인서 있는 예시), 그림 있으면 마지막 앞 줄만 다름.
- **캡처 모듈(grep·읽기)**: iframe `sandbox` 값이 `allow-scripts` 뿐(`allow-same-origin` 없음), `innerHTML`·`dangerouslySetInnerHTML`·`outerHTML =`·HTML 문자열 정규식 치환 없음, 받는 쪽이 `e.source === iframe.contentWindow` 확인, blob 형식·크기·가로세로 검사 뒤 부모 캔버스로 다시 구움, CAPTURE_JS 안에 `</` 없음, `public/vendor/html2canvas-1.4.1.min.js` 가 `node_modules/html2canvas/dist/html2canvas.min.js` 와 sha256 같음.
- **서버**: 저장된 보고에 cf- 올리기 = 그 보고 confirm_ids 에 있고 그림 없는 확인서만(그 밖 409), 일반 사진 올리기는 여전히 저장된 보고 거절, DELETE 는 안 보낸 보고만, GET confirmImages, 보고 지우기가 cf- 까지 지움, 보내기에 그림 없음 → 저장 + 경고(막지 않음), photos·photoCount·"사진 1장 이상" 그대로(그림이 사진 수에 안 들어감), attach 조건부 update(그 사이 바뀌면 다시 읽으라고), 반출 코드에 `it_sales_*` insert/update/upsert/delete 0(grep — form-html 은 화면이 기존 라우트를 부름), `earlierReportsByConfirm` 결과가 리팩터 전과 같음.
- **앨범**: 출고 준비 앨범 화면 글자·순서 그대로, 반출 보고(그림 있음·없음·블록 C 전 칸 없음) 셋 다 열림, noindex 메타.
- **② 반출 끝**: `/confirm-form` 1분 자동 새로 고침 콜백(useAttentivePolling)에 배지 읽기가 **없음**, 접기는 기본 거르기+검색 없음일 때만, 교체 줄은 안 접힘, 배지 링크가 줄 클릭과 안 겹침, 숫자 groupCounts 그대로, 서버 로그에 읽은 장 수·KB(값 없음).
- **화면**: 1920·1280·390(배포 화면 + 새 CSS 덧입히기 — 로컬 Supabase 키 없음), 그림 카드 3상태, 앨범 핸드폰 손가락 확대, 아이폰 입력 16px 영향 없음, 접힌 줄 핸드폰 카드(m-cards).
- **실기기(배포 뒤, 시험 모드)**: 아이폰 사파리·안드로이드 크롬·**카톡 안 브라우저(둘 다)** 에서 확인서 고르기 → 그림 생김 → 앨범에 보임.

### 8-3 integration-rules 기준(구현 뒤 1번 — 카톡 글이 바뀔 때)
- `deliverWithdrawalKakao`·`lib/messengerOutbox.ts`·방 이름 diff 0, `enqueueOutbox` import 는 store.ts 한 곳, 시험 여부는 INSERT 때 서버 스위치만, 다시 보내기는 저장된 글 그대로, 글은 보낼 때 한 번 만들고 저장.
- 그림 수는 **서버가 저장소에서 다시 센 값**(화면 값 아님). 그림 0장 보고 글 = 지금 글과 글자까지 같음.
- 영업: 반출 코드는 영업 서버를 직접 안 부름(화면이 기존 form-html 라우트를 부름), `it_sales_*` 쓰기 0.

---

## 9. 열린 질문 — 한 번에 (쉬운 말, 추천안 먼저)

**Q1. 영업 웹앱이 잠깐 안 돼서 확인서 그림을 못 만들면?**
- **추천: 보내기는 그대로 되고 "그림 없이" 저장. 나중에 보고 상세에서 `📄 확인서 그림 붙이기`로 한 번 더할 수 있게**(더하기만 — 이미 붙은 그림은 못 바꾸고 못 지움. 카톡에 간 사진 모아보기 주소는 그대로라 거기에 그림이 생겨요). 오늘 시험으로 저장한 보고에도 이걸로 붙여 볼 수 있어요.
- 대안 가: 그림이 없으면 못 보냄(영업 웹앱이 꺼진 날엔 반출 보고도 못 함).
- 대안 나: 나중에 붙이기 없음(그날 못 만들면 그 보고엔 끝까지 그림 없음 — 철수 확인서는 앱에 대신 그릴 양식이 없어요).

**Q2. 카톡 글의 사진 줄을 바꿀까요?**
- **추천: 확인서 그림이 붙은 보고만 `📷 현장사진 3장 · 확인서 1장 모아보기:` 로.** 확인서가 없거나 그림 없이 보낸 보고는 지금 글 그대로. (지금은 시험 모드라 실제로 카톡은 안 가요.)
- 대안: 카톡 글은 그대로 두고 앨범에만 그림.

**Q3. 그림은 영업 웹앱 화면 그대로라 서명 칸이 비어 있어요. 고객 서명 받은 종이 확인서는?**
- **추천: 지금처럼 현장 사진으로 찍어 주세요**(서명 증거는 종이 사진으로 남기고, 그림은 "영업이 무엇을 회수하라고 했나" 확인용).
- 대안: 그림이 있으니 종이는 안 찍음(서명이 남지 않아요).

**Q4. 교체 확인서는 반출이 끝나도 `출고 준비 확인서` 목록에서 안 빼고 `📥 반출 끝` 표시만 할까요?**
- **추천: 네.** 교체는 새 기기 출고가 같이 걸린 확인서라, 반출이 끝났다고 출고 목록에서 숨기면 출고 준비를 놓칠 수 있어요. `철수·이전·판매`의 철수 확인서만 접어요.
- 대안: 교체도 반출이 끝나면 접음.

(이미 정해진 것 — 다시 묻지 않음: 그림 가리기 없음 · 시험 보고도 '끝'으로 셈 · 영업 처리여부 자동으로 안 바꿈 · 보고 지우면 다시 나타남.)

---

## 10. 위험·주의

1. **html2canvas 가 sandbox(출처 없음) 안에서 안 될 수 있음** — 특히 아이폰 사파리·카톡 안 브라우저. → §8-0 스파이크가 첫 일, 실패면 멈춤(대안 §8-0 4). 배포 뒤 실기기 확인 필수.
2. **화면 밖이면 멈춤**: 크롬이 화면 밖 다른 출처 iframe 그리기를 멈춰 캡처가 안 끝날 수 있음 → 보이는 카드 안에서(I15). 30초 넘으면 실패 + 다시 만들기.
3. **그림이 영업 인쇄와 픽셀까지 같지는 않음**(html2canvas 는 CSS 를 다시 그림 — 그림자·일부 CSS 는 다르게). 내용·배치는 같음. 스파이크에서 눈으로 비교.
4. **모르는 그림은 빠짐**: 영업 HTML 에 토끼 말고 다른 그림(도장 등)이 생기면 그 그림은 캔버스에 안 나옴(오류는 아님). 영업이 새 그림을 쓰면 우리 `public/confirm/` 사본 + data URL 목록에 더할 것(CLAUDE.md 「출력 1차」 토끼 로고 규칙과 같은 곳).
5. **철수는 영업 실시간 HTML 뿐** — 영업이 꺼지면 그날 그림 없음(Q1). ⑤ `'html'` 2초 간격 → 확인서 차례로(I16).
6. **공개 링크에 연락처·금액**(사용자 결정). 보낸 보고 그림은 못 지움 → 링크가 새면 Supabase Storage 에서 손으로 지우는 것뿐. 설명서에 "사진 모아보기 주소를 밖으로 보내지 마세요".
7. **스냅숏**: 영업이 보고 뒤에 확인서를 고쳐도 그림은 그대로(의도). 고르고 보내기 사이에 고치면 `confirm_changed` 뒤 저절로 다시 만듦(I17).
8. **핸드폰 메모리**: 확인서 6장 × 1240×1754 캔버스 — 장마다 만들고 바로 버림. 46대 큰 철수가 여러 장이면 시간이 걸림(카드에 "2/4장").
9. **② 연습 보고가 진짜 확인서를 숨김**: 시험 보고도 셈(R4) → 연습으로 만든 보고는 지울 것(안 보낸·시험 보고는 지울 수 있음). 설명서에.
10. **② 1분 자동 새로 고침에 배지 읽기를 붙이면 전송량이 10배 이상**(§7-2) — QA 검사 항목. 나중에 "자동으로 갱신 안 돼요" 신고가 와도 자동에 붙이지 말고 🔄 안내.
11. **② 표시만 늦을 수 있음**: 다른 사람이 반출 보고를 보내도 열어 둔 `/confirm-form` 은 🔄 전까지 안 바뀜(의도).
12. `readStoredConfirms` 를 draft 도 씀 → image 칸이 draft 에 안 섞이는지(draft 저장 함수가 사본을 그대로 쓰는지) QA.

## 11. 하지 않을 것 (범위 밖)

- 그림 가리기(사용자 결정), 서버에서 그림 만들기(헤드리스 크롬), 앨범을 열 때마다 다시 그리기(I3), 사본 렌더러로 대신 그리기(I4), 영업 HTML 을 저장소에 HTML 로 두기.
- 이미 붙은 확인서 그림 바꾸기·지우기, 보고 상세에서 현장 사진 더하기(그림만 Q1 예외).
- 영업 ③ 처리여부 자동 변경, 영업 쪽 되돌려 쓰기, `isHiddenByDefault`·홈 숫자 변경, 영업 확인서 **상세** 화면의 반출 표시(다음 후보 — 같은 액션으로 한 장만 읽으면 됨).
- 출고 준비 완료 보고 앨범에 확인서 그림(같은 방법으로 가능 — 다음 후보), IT재고 ③·OCR ②(원래 단계대로).
- 전송량 더 줄이기(사본 outcome — §7-2 끝), 썸네일 따로 만들기.

## 12. `docs/tasks/2026-12-01-withdrawal-pull-confirm.md`(P)에서 바뀌는 것

| 원래 | 바뀜 |
|---|---|
| 공개 앨범 = 제목·회수일·사진만(W14, `album.ts` 머리 주석 "기기 번호·요청자 안 보냄") | + 영업 확인서 그림(연락처·금액 포함 — 사용자 결정). DB·API 원칙 P4 는 그대로 |
| P18 confirms 사본 = 머리 + IT 줄 | + `image {capturedAt, pages[{path, at}]}`(그림이 있을 때만) |
| P16·P19 잠금 = 시험 아닌 보고의 들어온 줄 | 그대로. 별도로 "반출 끝/일부" 표시는 시험 포함·안 들어옴 이유까지 셈(R1~R4) |
| P24 "2단계: 확인서 목록·상세에 📥 반출 n/m" | 목록(철수 접기·배지)은 이번에(R6~R10), 상세는 여전히 다음 |
| P23 카톡 글 `📷 현장사진 n장 모아보기:` | 그림이 붙은 보고만 `· 확인서 m장` 덧붙임(Q2) |
| W15 저장된 보고의 사진 목록은 안 바뀜 | 현장 사진은 그대로, 확인서 그림만 "없을 때 한 번 더하기"(Q1·I14) |
