-- ==================================================================
-- 소모품 가격표 — 구글시트 '소모품구매판매' 탭을 앱 DB 로 (2026-12-19)
--   표 2개: it_consumables(가격표 줄 하나 = 한 줄) · it_consumables_settings(머리 안내 글 한 줄)
--   순서표 68번 = 이 파일 전체.
--
-- 목적(쉬운 말):
--   소모품 가격표는 **글자와 금액뿐이고 다른 데이터와 이어진 곳이 없습니다**(사용자 결정 2026-12-19
--   "소모품 가격표는 택스트데이터 뿐이야 연동필요없어 DB를 웹에서 직접 수정할수만 있으면되").
--   그래서 구글시트를 거치지 않고 **앱 DB 를 원본으로** 바꾸고, 옮긴 뒤 시트 연결을 끊습니다.
--     · `it_consumables`          = 가격표 줄. 지금 시트 데이터 21줄이 그대로 21줄이 됩니다.
--     · `it_consumables_settings` = 시트 1행에 적혀 있던 **머리 안내 글**(예 "책정날짜 : …") 한 줄.
--   **마진은 저장하지 않습니다** — 구매단가·판매단가에서 늘 계산합니다(아래 "마진" 설명).
--   **실제 가격·매입처·거래처 이름은 이 파일에 한 글자도 없습니다**(공개 저장소). 21줄 옮기기는 따로.
--
-- 지금 시트 실측(2026-12-19, 읽기 전용 — 데이터 21줄):
--   · 1행 = 안내 글 한 줄("책정날짜 : …", 사람 이름 포함) · 2행 = 머리줄 · 3행부터 데이터
--   · 머리줄 A~J = 구분 · 사양 · 매입처 · 구매단가 · 품목 · 모델명 · 제조사 · 판매단가 · 마진 · 인터넷가격 (+ 사람이 더하는 '비고')
--   · 글자 칸은 전부 짧음(가장 긴 값 23자) · 비고가 있는 줄 1개(값은 빈 글자)
--   · 구매단가 19/21(2줄 비어 있음) · 판매단가 21/21 — **전부 원 단위 숫자**(소수 없음)
--   · 인터넷가격 19/21 중 **숫자는 10줄뿐**, 나머지 9줄은 `9,900원 (OO몰)` 같은 "금액 (출처)" 글자
--     (실제 금액·사이트 이름은 적지 않습니다 — 공개 저장소라 모양만)
--     (앱 `품목조회` 단추가 components/consumables/ConsumableModal.tsx 에서 `금액 (출처)` 로 넣음 — 사람이 직접 칠 수도 있음)
--   · 마진 칸은 모양이 섞여 있었음(0~1 소수와 1 이상) — **안 옮기므로 상관없음**
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다.
--    그룹웨어·영업웹·CS 앱·복합기 백오피스·카톡 메신저 쪽 Supabase 에서 실행하지 마세요. !!
--
-- 실행 방법: SQL Editor → New query 에 이 파일 전체를 붙여넣고 Run, 한 번.
--
-- 실행 전에도 앱이 그대로 도나요: **네.** 지금 이 표를 아는 코드는 **하나도 없습니다**(화면은 계속 구글시트).
--   표를 만들어 두고, 그다음에 ① 21줄 옮기기 ② 화면을 앱 DB 로 바꾸기 ③ 시트 끊기 차례로 갑니다.
--   소모품 가격표를 읽는 다른 곳(IT 운영 보고서 개선 제안 금액 `lib/opsReport/prices.ts`)도 그대로입니다.
--
-- 먼저 있어야 하는 것: **없음.** 다른 표를 가리키는 연결(FK)이 없습니다.
--   updated_at 함수 public.set_updated_at() 은 이 파일이 같은 내용으로 다시 만듭니다(supabase/schema.sql 의 것과 글자까지 같음).
--
-- !! 기존 표는 한 글자도 건드리지 않습니다 !! — 이 파일에는 it_assets·it_stock_assets·it_receiving_log·
--    it_dispatch_log·asset_movements 등 다른 표를 고치는 문장이 없습니다. 새 표 둘만 만듭니다.
--    **구글시트는 읽지도 쓰지도 않습니다**(사용자 결정 12-18 "시트 연동 끊어").
--
-- 여러 번 실행해도 안전합니다: create table if not exists / create index if not exists /
--   drop trigger if exists → create trigger / create or replace function /
--   검사(check)는 같은 이름으로 지우고 바로 다시 만듦(DO 블록 하나 = 한 트랜잭션 → 검사 없는 틈이 없음) /
--   안내 글 줄은 insert … on conflict do nothing.
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 검사·트리거를 같은 이름으로 지우고 바로 다시 만드는
--   줄과 아래 되돌리기 예시 글자 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
--   맨 앞 확인에서 **아무것도 바꾸기 전에** 쉬운 말로 멈추는 경우: 두 이름이 표가 아닌 것(뷰 등)으로 있음 ·
--   표가 이미 다른 모양으로 있음(칸 이름·종류가 다름).
-- 데이터를 바꾸는 문장: 안내 글 줄 'main' 한 줄을 넣는 것뿐(이미 있으면 건너뜀). 가격표 줄은 한 줄도 안 넣습니다.
--
-- 보안: 다른 it_* 대장과 같은 모델 — **RLS 켜고 정책은 만들지 않음** + anon·authenticated 권한 회수
--       → 서버(관리자 키, service_role)로만 접근. 브라우저가 직접 읽는 길은 없습니다.
--   service_role 에도 **select·insert·update 만** 줍니다 — **진짜 삭제 없음**(지우기는 deleted_at 표시).
--   (Supabase 관리 화면 Table Editor 에서는 사람이 지울 수 있습니다 — 그러지 마세요.)
--   민감한 값: `vendor`(매입처)·`buy_price`(구매단가)는 **우리 원가**이고, `updated_by`·`deleted_by`·
--     `it_consumables_settings.notice`(안내 글에 담당자 이름이 들어감)는 **사람 이름**입니다
--     → DB·사내 화면에만. 서버 로그·오류 문구·영업웹 창구 응답·고객에게 나가는 종이에 넣지 마세요.
--     (IT 운영 보고서 `lib/opsReport/prices.ts` 는 지금도 **이름과 판매단가만** 내보냅니다 — 그 규칙 그대로.)
--   23505·23514 오류의 details 에는 줄 값이 통째로 들어 있으니 그대로 싣지 말 것(Supabase 오류는 **code 만**).
--   이름(updated_by)은 **본인 확인이 아닙니다** — 권한 판단에 쓰지 마세요.
--   열쇠가 uuid·글자라 번호(identity) 시퀀스가 없어 시퀀스 권한 회수는 필요 없습니다.
--
-- ------------------------------------------------------------------
-- 왜 이런 모양인가 — 세 가지 고른 까닭
-- ------------------------------------------------------------------
-- (1) **마진 칸이 없습니다**(사용자 결정: "마진율은 각행마다 웹에서 변경할수있게").
--     마진 = (판매단가 − 구매단가) ÷ **구매단가** (앱 `computeMarginPercent` — 2026-12-07 사용자 결정.
--     시트 수식은 ÷판매단가였지만 앱은 ÷구매단가입니다. 그래서 시트 마진 값은 **안 옮깁니다**).
--     저장하면 단가와 마진이 어긋난 줄이 생기므로, 두 단가에서 **볼 때마다 계산**합니다.
--     사람이 마진율을 고치면 화면이 **판매단가를 다시 계산해** 저장합니다(저장되는 것은 늘 판매단가).
--     → 구매단가가 비어 있거나 0인 줄은 마진을 구할 수 없습니다(실측 2줄) — 그 줄은 화면이 마진율 입력을 막습니다.
--     → 마진율로 판매단가를 되계산하면 **원 단위 반올림** 때문에 되읽은 마진율이 1/100 % 쯤 다를 수 있습니다(정상).
--
-- (2) **금액은 `integer`(원 단위 정수)** 입니다 — numeric 이 아닙니다.
--     까닭 ⓐ 실측 21줄의 구매·판매단가가 **전부 원 단위 정수**였습니다(소수 없음 — 추측이 아니라 확인된 값).
--          ⓑ numeric 은 supabase-js 가 **글자(문자열)로** 돌려줘 `"9000" > "10000"` 같은 **조용한 버그**를 부릅니다.
--             금액을 견주고 더하는 화면(마진율·가격표에서 고르기)이 있어 위험합니다.
--          ⓒ 한국 원은 소수가 없고, 마진율 → 판매단가 되계산도 **원 단위 반올림**이 맞습니다.
--          ⓓ 나중에 소수가 꼭 필요해지면 `alter table … alter column … type numeric(14,2)` 한 줄이면 됩니다(21줄짜리 표).
--     **null 을 허용합니다 — 0원과 "안 적음"은 다릅니다**(실측: 구매단가 2줄이 비어 있음).
--     검사는 0 ~ 1,000,000,000(10억) — 0 을 더 친 오타를 막습니다. 그보다 큰 값은 21억(integer 한계)을 넘으면
--     검사(23514)가 아니라 22003 이 납니다 → **앱이 먼저 10억으로 거릅니다**.
--
-- (3) **인터넷가격은 두 칸** — `net_price`(금액, 정수·null 허용) + `net_price_source`(출처, 글자).
--     실측 19줄 중 **숫자는 10줄뿐**이고 9줄이 `9,900원 (OO몰)` 꼴이라, 숫자 한 칸만 두면 그 9줄을 못 담습니다.
--     화면은 지금처럼 **한 칸**으로 받고(사람이 치는 것도 그대로), 서버가 나눠 저장합니다:
--       · `9,900원 (OO몰)` → 금액 9900 · 출처 `OO몰`
--       · `9,900원`        → 금액 9900 · 출처 `` (빈 글자)
--       · 금액을 못 읽으면      → **금액 null · 출처에 원문 전체**(값을 잃지 않게)
--     다시 보여 줄 때는 `금액 (출처)` 로 합치면 **지금 화면과 글자까지 같습니다**.
--     구매·판매단가에는 이 칸을 만들지 않았습니다 — 실측이 전부 숫자이고, 숫자가 아닌 단가는 앱이 거절해야 맞습니다.
--
-- ------------------------------------------------------------------
-- 글자 길이 한도 — 앱 상수와 **같은 숫자**로 맞출 것(넘으면 23514)
--   gubun 100 · spec 300 · vendor 100 · item 200 · model 200 · maker 100 · note 1000 ·
--   net_price_source 200 · updated_by 50 · deleted_by 50 ·
--   it_consumables_settings.notice 300 · notice_by 50
--   (실측 글자 칸은 가장 긴 값이 23자라 아주 넉넉합니다. `net_price_source` 만 200자인 까닭 =
--    금액을 못 읽었을 때 **원문 전체**가 들어가므로, 화면 입력 한도도 200자로 맞출 것.)
-- ------------------------------------------------------------------
--
-- 앱이 지킬 것(DB 가 막아 주지 못하는 코드 쪽 약속 — 이 두 표를 읽고 쓰는 곳은 server-only **한 파일**로.
--   이름 보기: `lib/consumablesStore.ts`. 아직 없습니다 — 개발실이 만들 때 다른 파일에서 이 표를 직접 건드리지 마세요):
--   1) **진짜 삭제 없음.** 지우기는 `deleted_at`(+ `deleted_by`)를 적는 update 입니다(delete 권한이 없어 그렇게만 됩니다).
--      목록은 `deleted_at is null` 로 거르고, 되살리기는 **두 칸을 같은 update 에서** 비웁니다
--      (`deleted_at = null` · `deleted_by = ''` — 아래 검사가 "이름만 남은 줄"을 막습니다).
--   2) **차례(sort_no)** 는 10 단위로 띄워 둡니다(10, 20, 30 …). 가운데 끼워 넣기는 앞·뒤의 가운데 값,
--      자리가 없으면(차이가 1) 그 표를 **10 단위로 다시 펴기**(21줄이라 한 번에 update 해도 가볍습니다).
--      **유일(unique)을 일부러 안 걸었습니다** — 여러 줄을 한꺼번에 미룰 때 중간 상태에서 23505 로 막히면 사람이 못 고칩니다.
--      같은 번호가 생겨도 괜찮게 **읽을 때 `order by sort_no, created_at, id`** 로 차례를 고정하세요(보조 열쇠를 빼면 차례가 흔들립니다).
--   3) **마진은 저장하지 않습니다**(위 "왜 이런 모양인가" (1)). `margin` 이라는 칸·값을 DB 에 보내지 마세요.
--   4) **금액은 정수**로 보냅니다(`Number.isInteger`, 0 ~ 1,000,000,000). 안 적음은 **null**(빈 글자 `''` 가 아님 — 23502).
--      `12,000원`·`₩ 12,000` 같은 글자는 앱이 숫자로 읽어 보내고, 못 읽으면 **거절**합니다(조용히 0 으로 만들지 말 것).
--   5) **인터넷가격 나누기**는 순수 함수 **한 곳**에서(위 "왜 이런 모양인가" (3) 규칙).
--      합치기(`금액 (출처)`)도 같은 파일에서 — 두 곳에 사본을 만들지 마세요.
--   6) **동시 수정**은 DB 가 준 `updated_at` **글자 그대로** `.eq` 로 겁니다(JS Date 로 바꾸면 µs 가 잘려 늘 충돌).
--   7) **표 없음 판정은 42P01 / PGRST205 만** — 그때만 "SQL 68번 먼저" 띠. 권한·연결 오류를 "표 없음"으로 보지 마세요.
--   8) 문자열 칸에 null 을 보내면 23502(전부 not null default ''). 길이·범위를 넘으면 23514 → 넣기 전에 앱이 먼저 검사.
--   9) 품목(item)이 비면 안 되는 것은 **앱 규칙**입니다(지금 `app/consumables/actions.ts validate`).
--      DB 는 막지 않습니다 — 옮기는 21줄에 빈 칸이 있어도 통째로 막히지 않게(옮긴 뒤 화면에서 채웁니다).
--
-- 옮기기(21줄) — **이 파일에는 없습니다.** 팀장이 따로 만드는 한 번짜리 파일에서:
--   · 칸 이름 짝: 구분→gubun · 사양→spec · 매입처→vendor · 구매단가→buy_price · 품목→item · 모델명→model ·
--     제조사→maker · 판매단가→sell_price · 인터넷가격→net_price + net_price_source · 비고→note
--     (**마진 칸은 안 옮깁니다** — 계산값이고 식도 다릅니다)
--   · `sort_no` = 시트 줄 차례대로 10, 20, 30 … (3행 → 10, 4행 → 20 …)
--   · `updated_by` = '시트 옮기기'
--   · 시트 1행 안내 글은 `it_consumables_settings` 의 'main' 줄 `notice` 로 `update`
--   · 넣은 뒤 **줄 수(21)와 금액 합계를 시트와 견줄 것**(한 줄이라도 다르면 멈추고 다시)
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 정말 지워야 할 때 팀장과 확인하고 sql-review 를 거친 뒤 한 번만.
--   !! 옮기고 시트를 끊은 뒤라면 이 표가 **가격표의 유일한 사본**입니다 — 지우면 되돌릴 수 없습니다.
--      먼저 Table Editor 에서 CSV 로 내보내 두세요(매입처·원가가 들어 있으니 다 쓴 뒤 지우세요). !!
--   drop table if exists public.it_consumables;
--   drop table if exists public.it_consumables_settings;
--   notify pgrst, 'reload schema';
--   (public.set_updated_at() 함수는 다른 표 20여 개가 같이 쓰므로 지우지 않습니다.)
--
-- "지운 줄"을 셀 때 — **읽기만 하는 예시**(값 없이 건수만):
--   select count(*) from public.it_consumables where deleted_at is not null;
--   !! 이 줄들을 SQL 로 진짜 지우지 마세요 — 되돌릴 수 있어야 한다는 것이 이 표의 약속입니다. !!
-- ==================================================================


-- ------------------------------------------------------------------
-- 먼저 확인 — 아무것도 바꾸기 전에(읽기만). 같은 이름이 이미 다른 모양으로 있으면 쉬운 말로 멈춤
--   (가) 이름이 표가 아닌 것(뷰 등)으로 있으면
--   (나) 표가 이미 있으면 칸 이름·종류까지(create table if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뜀)
-- ------------------------------------------------------------------
do $$
declare
  bad text;
  t   text;
  rk  "char";
begin
  foreach t in array array['it_consumables', 'it_consumables_settings'] loop
    rk := null;
    select c.relkind into rk from pg_class c where c.oid = to_regclass('public.' || t);
    if rk is not null and rk not in ('r', 'p') then
      raise exception '% 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', t;
    end if;
  end loop;

  select string_agg(w.tbl || '.' || w.col || coalesce(' (지금: ' || format_type(a.atttypid, a.atttypmod) || ')', ' (칸 없음)'), ', ' order by w.tbl, w.col)
    into bad
    from (values
      ('it_consumables',          'id',               'uuid'),
      ('it_consumables',          'sort_no',          'integer'),
      ('it_consumables',          'gubun',            'text'),
      ('it_consumables',          'spec',             'text'),
      ('it_consumables',          'vendor',           'text'),
      ('it_consumables',          'item',             'text'),
      ('it_consumables',          'model',            'text'),
      ('it_consumables',          'maker',            'text'),
      ('it_consumables',          'note',             'text'),
      ('it_consumables',          'buy_price',        'integer'),
      ('it_consumables',          'sell_price',       'integer'),
      ('it_consumables',          'net_price',        'integer'),
      ('it_consumables',          'net_price_source', 'text'),
      ('it_consumables',          'deleted_at',       'timestamp with time zone'),
      ('it_consumables',          'deleted_by',       'text'),
      ('it_consumables',          'updated_by',       'text'),
      ('it_consumables',          'created_at',       'timestamp with time zone'),
      ('it_consumables',          'updated_at',       'timestamp with time zone'),
      ('it_consumables_settings', 'id',               'text'),
      ('it_consumables_settings', 'notice',           'text'),
      ('it_consumables_settings', 'notice_by',        'text'),
      ('it_consumables_settings', 'updated_at',       'timestamp with time zone')
    ) as w(tbl, col, typ)
    left join pg_attribute a
      on a.attrelid = to_regclass('public.' || w.tbl) and a.attname = w.col and a.attnum > 0 and not a.attisdropped
   where to_regclass('public.' || w.tbl) is not null
     and (a.attname is null or format_type(a.atttypid, a.atttypmod) <> w.typ);

  if bad is not null then
    raise exception '소모품 가격표 표가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;
end
$$;


-- ------------------------------------------------------------------
-- ① it_consumables — 가격표 줄 하나 = 한 줄
--
-- **유일(unique) 열쇠를 일부러 안 걸었습니다.**
--   품목·모델명이 거의 같은 줄이 실제로 있어(지금 시트 쪽 코드도 줄을 알아보려고 글자 칸 **6개**를 같이 봅니다 —
--   lib/inventory/consumablesCellPlan.ts KEY_FIELDS), 유일을 걸면 옮기기가 23505 로 통째로 막힙니다.
--   같은 줄이 두 번 들어가는 것(더블클릭)은 앱이 막고, 잘못 들어간 줄은 사람이 지웁니다(표시만 — 되살릴 수 있음).
--
-- **담지 않는 것(= 읽을 때 계산하는 값)**: **마진**. 구매단가·판매단가에서 매번 계산합니다(머리 주석 (1)).
-- ------------------------------------------------------------------
create table if not exists public.it_consumables (
  id               uuid not null default gen_random_uuid()
                   constraint it_consumables_pkey primary key,
  sort_no          integer not null default 0,          -- 화면에 보일 차례(10 단위 — 유일 아님, 보조 열쇠로 차례 고정)

  -- 글자 칸(전부 not null default '' — null 을 보내면 23502)
  gubun            text not null default '',            -- 구분
  spec             text not null default '',            -- 사양
  vendor           text not null default '',            -- 매입처 ★ 우리 원가 쪽 값 — 밖으로 내보내지 말 것
  item             text not null default '',            -- 품목(앱에서는 필수 — DB 는 안 막음)
  model            text not null default '',            -- 모델명
  maker            text not null default '',            -- 제조사(지금 앱 타입 이름은 manufacturer — 짝을 맞출 것)
  note             text not null default '',            -- 비고(가격 근거 — "12/5 측정" 같은 글)

  -- 금액(원 단위 정수). **null = 안 적음**(0원과 다름)
  buy_price        integer,                             -- 구매단가 ★ 우리 원가 — 밖으로 내보내지 말 것
  sell_price       integer,                             -- 판매단가(마진율을 고치면 이 값이 다시 계산되어 저장됨)
  net_price        integer,                             -- 인터넷가격 금액 — 못 읽었으면 null(원문은 아래 칸에)
  net_price_source text not null default '',            -- 인터넷가격 출처(쿠팡·다나와 …).
                                                        --   금액을 못 읽었으면 **원문 전체**가 여기에(값을 잃지 않게)

  -- 지우기 = 표시만(진짜 삭제 없음 — service_role 에 delete 권한 없음)
  deleted_at       timestamptz,                         -- null = 목록에 보임
  deleted_by       text not null default '',            -- 지운 사람 이름(급히 지울 땐 비어 있어도 됨)

  updated_by       text not null default '',            -- 마지막으로 고친 사람 이름(옮긴 줄은 '시트 옮기기')
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);


-- ------------------------------------------------------------------
-- ② it_consumables_settings — 머리 안내 글 한 줄('main')
--   시트 1행에 사람이 적어 두던 "책정날짜 : …" 글입니다. **값 하나뿐**이라 따로 칸을 늘리지 않고 한 줄짜리 표로 둡니다
--   (가격표 줄마다 같은 글을 넣으면 21줄이 서로 어긋납니다 — 그래서 가격표 표에 칸을 더하지 않았습니다).
--   같은 모양의 전례: it_stock_sync_state(id='main' 한 줄). **id 는 'main' 하나뿐**입니다(다른 글자를 넣으면 23514).
--   나중에 머리에 보여 줄 값이 또 생기면 **칸을 더하세요** — 아무 열쇠나 담는 서랍(key-value)으로 열지 말 것
--   (무엇이 들어 있는지 코드만 봐서는 알 수 없게 됩니다).
-- ------------------------------------------------------------------
create table if not exists public.it_consumables_settings (
  id         text not null
             constraint it_consumables_settings_pkey primary key,  -- 'main'
  notice     text not null default '',                  -- 머리 안내 글 ★ 담당자 이름이 들어감 — 밖으로 내보내지 말 것
  notice_by  text not null default '',                  -- 안내 글을 마지막으로 고친 사람 이름
  updated_at timestamptz not null default now()
);

insert into public.it_consumables_settings (id) values ('main')
on conflict (id) do nothing;


-- ------------------------------------------------------------------
-- 검사 — 같은 이름으로 지우고 바로 다시 만듦(DO 블록 하나 = 한 트랜잭션 → 검사 없는 틈이 없음).
-- 글자 수는 char_length(한글 한 글자 = 1). 숫자는 머리 주석 "글자 길이 한도"와 **같아야** 합니다.
-- ------------------------------------------------------------------
do $$
begin
  -- 차례 — 0 이상(맨 위로 올릴 자리). 10 단위로 띄워 쓰므로 아주 넉넉합니다
  alter table public.it_consumables drop constraint if exists it_consumables_sort_range;
  alter table public.it_consumables add constraint it_consumables_sort_range
    check (sort_no between 0 and 2000000000);

  -- 글자 길이
  alter table public.it_consumables drop constraint if exists it_consumables_lengths;
  alter table public.it_consumables add constraint it_consumables_lengths
    check (char_length(gubun) <= 100
           and char_length(spec) <= 300
           and char_length(vendor) <= 100
           and char_length(item) <= 200
           and char_length(model) <= 200
           and char_length(maker) <= 100
           and char_length(note) <= 1000
           and char_length(net_price_source) <= 200
           and char_length(updated_by) <= 50
           and char_length(deleted_by) <= 50);

  -- 금액 — **null 은 통과**(안 적음), 적었으면 0 ~ 10억 원. 음수 금액은 없습니다
  alter table public.it_consumables drop constraint if exists it_consumables_prices;
  alter table public.it_consumables add constraint it_consumables_prices
    check ((buy_price  is null or buy_price  between 0 and 1000000000)
           and (sell_price is null or sell_price between 0 and 1000000000)
           and (net_price  is null or net_price  between 0 and 1000000000));

  -- 지운 줄 — "지운 사람 이름만 있고 지운 때가 없는 줄"을 막음(되살리기는 두 칸을 같은 update 에서 비울 것).
  --   때만 있고 이름이 빈 것은 **통과**합니다(급히 지울 때 이름 때문에 막히지 않게).
  alter table public.it_consumables drop constraint if exists it_consumables_deleted_shape;
  alter table public.it_consumables add constraint it_consumables_deleted_shape
    check (deleted_at is not null or deleted_by = '');

  -- 안내 글 줄
  alter table public.it_consumables_settings drop constraint if exists it_consumables_settings_id_values;
  alter table public.it_consumables_settings add constraint it_consumables_settings_id_values
    check (id in ('main'));

  alter table public.it_consumables_settings drop constraint if exists it_consumables_settings_lengths;
  alter table public.it_consumables_settings add constraint it_consumables_settings_lengths
    check (char_length(notice) <= 300
           and char_length(notice_by) <= 50);
end
$$;


-- ------------------------------------------------------------------
-- 색인 — 줄 수가 21(앞으로도 수십)이라 아주 작습니다. 목록 차례용 하나만 둡니다.
--   읽을 때는 `order by sort_no, created_at, id` — **보조 열쇠를 빼면 같은 sort_no 끼리 차례가 흔들립니다.**
--   찾기(검색)는 지금처럼 앱이 받아 온 목록 안에서 합니다(filterConsumables) — 색인이 필요 없습니다.
-- ------------------------------------------------------------------
create index if not exists it_consumables_sort_idx
  on public.it_consumables (sort_no, created_at)
  where deleted_at is null;


-- ------------------------------------------------------------------
-- updated_at 자동 갱신(supabase/schema.sql 의 것과 내용이 똑같음)
-- ------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists it_consumables_set_updated_at on public.it_consumables;
create trigger it_consumables_set_updated_at
  before update on public.it_consumables
  for each row execute function public.set_updated_at();

drop trigger if exists it_consumables_settings_set_updated_at on public.it_consumables_settings;
create trigger it_consumables_settings_set_updated_at
  before update on public.it_consumables_settings
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근.
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated 권한을 자동으로 주므로 명시적으로 회수)
-- service_role 에 **delete 를 주지 않습니다** — 진짜 삭제 없음(지우기는 deleted_at 표시).
-- ------------------------------------------------------------------
alter table public.it_consumables          enable row level security;
alter table public.it_consumables_settings enable row level security;

revoke all on table
  public.it_consumables,
  public.it_consumables_settings
from anon, authenticated;

grant select, insert, update on table public.it_consumables          to service_role;
grant select, insert, update on table public.it_consumables_settings to service_role;


comment on table  public.it_consumables is
  '소모품 가격표(구글시트 ''소모품구매판매'' 탭을 2026-12-19 앱 DB 로 옮김). 줄 하나 = 가격표 한 줄. 유일 열쇠 없음(품목·모델이 거의 같은 줄이 실제로 있음). 마진은 저장하지 않고 두 단가로 계산. 진짜 삭제 없음(deleted_at). 서버만';
comment on column public.it_consumables.sort_no is
  '화면에 보일 차례 — 10 단위로 띄워 씀(10, 20, 30 …). **유일 아님**(여러 줄을 한꺼번에 미룰 때 막히지 않게) → 읽을 때 order by sort_no, created_at, id 로 차례를 고정할 것';
comment on column public.it_consumables.maker is
  '제조사. 지금 앱 타입(lib/consumables.ts)의 이름은 manufacturer 입니다 — 짝을 맞추는 곳을 한 파일에만 둘 것';
comment on column public.it_consumables.buy_price is
  '구매단가(원 단위 정수). **null = 안 적음**(0원과 다름 — 실측 2줄이 비어 있고, 그 줄은 마진을 구할 수 없음). 우리 원가라 밖으로 내보내지 말 것';
comment on column public.it_consumables.sell_price is
  '판매단가(원 단위 정수). 사람이 마진율을 고치면 화면이 이 값을 다시 계산해 저장함(마진은 저장하지 않음)';
comment on column public.it_consumables.net_price is
  '인터넷가격 금액(원 단위 정수). 글자에서 금액을 못 읽으면 **null** 이고 원문 전체가 net_price_source 에 들어감';
comment on column public.it_consumables.net_price_source is
  '인터넷가격 출처(쿠팡·다나와 … — 앱 품목조회가 "금액 (출처)" 로 넣던 뒷부분). 금액을 못 읽었으면 **원문 전체**. 보여 줄 때 "금액 (출처)" 로 합치면 예전 화면과 글자까지 같음';
comment on column public.it_consumables.deleted_at is
  '지운 때(진짜 삭제 없음 — 목록에서만 빠짐). 되살리기는 deleted_by 와 **같은 update 에서** 비울 것';
comment on table  public.it_consumables_settings is
  '소모품 가격표 머리 안내 글 한 줄(''main'') — 시트 1행에 적던 "책정날짜 : …". 담당자 이름이 들어가므로 밖으로 내보내지 말 것. 서버만';

notify pgrst, 'reload schema';


-- ------------------------------------------------------------------
-- 확인 — 이름·개수만(표 안의 줄은 한 줄도 읽지 않습니다). 여덟 줄 모두 '맞음' 이면 끝.
-- ------------------------------------------------------------------
select 1 as "순서", '표 둘(it_consumables · it_consumables_settings)' as "확인할 것",
       case when to_regclass('public.it_consumables') is not null
             and to_regclass('public.it_consumables_settings') is not null
            then '맞음' else '팀장에게 알려 주세요' end as "확인"
union all
select 2, '금액 칸 셋이 정수(buy_price · sell_price · net_price)',
       case when (select count(*) from pg_attribute a
                   where a.attrelid = to_regclass('public.it_consumables') and a.attnum > 0 and not a.attisdropped
                     and a.attname in ('buy_price', 'sell_price', 'net_price')
                     and format_type(a.atttypid, a.atttypmod) = 'integer') = 3
            then '맞음' else '팀장에게 알려 주세요' end
union all
select 3, '금액 칸은 비워 둘 수 있음(0원과 "안 적음"을 가름)',
       case when (select count(*) from pg_attribute a
                   where a.attrelid = to_regclass('public.it_consumables') and a.attnum > 0 and not a.attisdropped
                     and a.attname in ('buy_price', 'sell_price', 'net_price') and not a.attnotnull) = 3
            then '맞음' else '팀장에게 알려 주세요' end
union all
select 4, '검사 넷(sort_range · lengths · prices · deleted_shape)',
       case when (select count(*) from pg_constraint k
                   where k.conrelid = to_regclass('public.it_consumables') and k.contype = 'c'
                     and k.conname in ('it_consumables_sort_range',
                                       'it_consumables_lengths',
                                       'it_consumables_prices',
                                       'it_consumables_deleted_shape')) = 4
            then '맞음' else '팀장에게 알려 주세요' end
union all
select 5, '안내 글 검사 둘(id_values · lengths)',
       case when (select count(*) from pg_constraint k
                   where k.conrelid = to_regclass('public.it_consumables_settings') and k.contype = 'c'
                     and k.conname in ('it_consumables_settings_id_values',
                                       'it_consumables_settings_lengths')) = 2
            then '맞음' else '팀장에게 알려 주세요' end
union all
select 6, '색인 하나 + 트리거 둘',
       case when exists (select 1 from pg_indexes i
                          where i.schemaname = 'public' and i.tablename = 'it_consumables'
                            and i.indexname = 'it_consumables_sort_idx')
             and exists (select 1 from pg_trigger g
                          where g.tgrelid = to_regclass('public.it_consumables')
                            and g.tgname = 'it_consumables_set_updated_at' and not g.tgisinternal)
             and exists (select 1 from pg_trigger g
                          where g.tgrelid = to_regclass('public.it_consumables_settings')
                            and g.tgname = 'it_consumables_settings_set_updated_at' and not g.tgisinternal)
            then '맞음' else '팀장에게 알려 주세요' end
union all
select 7, 'RLS 켬 · 정책 0 · anon·authenticated 권한 0(표 둘 다)',
       case when (select bool_and(c.relrowsecurity) from pg_class c
                   where c.oid in (to_regclass('public.it_consumables'), to_regclass('public.it_consumables_settings')))
             and (select count(*) from pg_policy p
                   where p.polrelid in (to_regclass('public.it_consumables'), to_regclass('public.it_consumables_settings'))) = 0
             and (select count(*)
                    from pg_class c
                    cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) as e
                    join pg_roles ro on ro.oid = e.grantee
                   where c.oid in (to_regclass('public.it_consumables'), to_regclass('public.it_consumables_settings'))
                     and ro.rolname in ('anon', 'authenticated')) = 0
            then '맞음' else '팀장에게 알려 주세요' end
union all
select 8, 'service_role 은 읽기·넣기·고치기만(지우기 없음 — 진짜 삭제 없음)',
       case when (select count(*) filter (where e.privilege_type in ('SELECT', 'INSERT', 'UPDATE')) = 6
                       and count(*) filter (where e.privilege_type = 'DELETE') = 0
                    from pg_class c
                    cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) as e
                    join pg_roles ro on ro.oid = e.grantee
                   where c.oid in (to_regclass('public.it_consumables'), to_regclass('public.it_consumables_settings'))
                     and ro.rolname = 'service_role')
            then '맞음' else '팀장에게 알려 주세요' end
 order by 1;
