-- ==================================================================
-- IT 재고 — 구글시트 5탭을 앱 DB 에 담기(①단계) — 표 3개
--   it_stock_assets · it_stock_model_screen · it_stock_sync_state (2026-12-17)
--   순서표 57번 = 이 파일 전체.
--
-- 목적(쉬운 말):
--   IT재고 구글시트 5탭(노트북·데스크탑·모니터·빔프로젝트·기타주변기기)과 모델 사전 탭('품목항목')을
--   **읽어서 그대로 담아 두는** 우리 사본입니다. **시트가 그대로 원본이고, 화면은 아무것도 바뀌지 않습니다.**
--     it_stock_assets        시트 줄 하나 = 한 줄(품목 + 시트 줄 번호가 열쇠). 시트가 보여 주는 글자를 칸마다 그대로.
--     it_stock_model_screen  '품목항목' 탭 사본(모델명 → 화면 인치). ③부터 앱이 여기서 인치를 찾습니다.
--     it_stock_sync_state    담기 상태 한 줄('main') — 언제 담았나 · 탭마다 성공/실패·몇 줄 · 겹침 막기.
--   담은 값으로 ①단계 대조 화면("시트 n줄 / 앱 DB n줄 / 다른 줄 n")과 점검 목록(중복 자산번호·빈 사양·빈 모델)을 보여 줍니다.
--   설계: docs/tasks/2026-12-16-inventory-leave-sheets.md §5·§6 ①(설계 글의 "53번"은 그 사이 번호가 늘어 **57번**이 됨).
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다.
--    그룹웨어·영업웹·CS 앱·카톡 메신저 쪽 Supabase 에서 실행하지 마세요. !!
--
-- 실행 방법: SQL Editor → New query 에 이 파일 전체를 붙여넣고 Run, 한 번.
--
-- 실행 전에도 앱이 그대로 도나요: **네.** 이 표들을 아는 코드는 ①단계 담기·대조 화면뿐이고,
--   표가 없으면 그 화면만 "SQL 57번 먼저" 띠를 보입니다(판정은 42P01/PGRST205 만).
--   IT 재고 리스트·입고·반출·실재고 조사·출고 준비·오버홀·영업웹 창구 셋은 **전부 구글시트 그대로**입니다.
--   실행한 뒤에도 사람이 보는 화면은 그대로입니다 — 담긴 줄은 ②단계 전까지 아무 화면도 읽지 않습니다.
--
-- 먼저 있어야 하는 것: **없음.** 다른 표를 가리키는 연결(FK)이 없습니다.
--   순서표 55·56번을 아직 실행하지 않았어도 됩니다(서로 상관없는 표입니다).
--   updated_at 함수 public.set_updated_at() 은 이 파일이 같은 내용으로 다시 만듦(schema.sql 의 것과 글자까지 같음).
--
-- !! 옛 표는 한 글자도 건드리지 않습니다 !!
--   it_assets(순서표 1번)·asset_history 는 **그대로 둡니다** — 칸이 한참 모자라고(사양·구분·예약·업체명·오버홀 …),
--   상태 검사가 '판매'·'폐기'를 받지 못하며, seed.sql(2번, 실행 금지)과 "샘플 데이터로 초기화" 단추가 그 표를 노립니다
--   (설계 §2-2). 그래서 **새 표**로 갑니다. 이 파일에는 it_assets·asset_history 를 고치는 문장이 없습니다.
--
-- 여러 번 실행해도 안전합니다: create table if not exists / create index if not exists / drop trigger if exists /
--   create or replace / 검사(check)는 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션) /
--   상태 줄은 insert … on conflict do nothing.
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 검사·트리거를 같은 이름으로 지우고 바로
--   다시 만드는 줄과 아래 되돌리기 예시 글자 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
--   맨 앞 확인에서 **아무것도 바꾸기 전에** 쉬운 말로 멈추는 경우: 세 이름이 표가 아닌 것(뷰 등)으로 있음 ·
--   표가 이미 다른 모양으로 있음 · 겹침 막기(유일 열쇠)가 빠진 표가 있음.
-- 데이터를 바꾸는 문장: ③ 상태 줄 'main' 한 줄을 넣는 것뿐(이미 있으면 건너뜀). 기존 표는 건드리지 않습니다.
--
-- 보안: 다른 it_* 대장과 같은 모델 — RLS 켜고 정책 없음 + anon·authenticated 권한 회수 → 서버(관리자 키, service_role)로만.
--   브라우저가 직접 읽는 길은 없습니다.
--   들어가는 것: 자산번호·모델·제조사·시리얼·위치·비고(업체명이 섞임)·사양·예약자 이름·업체명·구입처·매입가.
--   **안 들어가는 것**: 연락처·주소·거래처 코드·비밀값·라이선스 키.
--   → 서버 로그·오류 문구·응답에는 code·건수만. 23505·23514 오류의 details 에는 줄 값이 통째로 들어 있으니 그대로 싣지 말 것.
--   열쇠가 uuid·글자라 번호(identity) 시퀀스가 없어 시퀀스 권한 회수는 필요 없습니다.
--   service_role 에도 **delete 를 주지 않습니다** — 진짜 삭제 없음(시트에서 사라진 줄은 removed_at).
--
-- 담는 규칙(DB 가 막아 주지 못하는 것 — 담기 코드가 지킬 것):
--   1) **못 읽은 탭은 통째로 건너뜀** — 그 품목 줄은 한 줄도 건드리지 말 것(removed_at 을 찍지도 말 것).
--      빈 목록으로 지우면 대수가 조용히 모자랍니다(lib/inventory/tabRead.ts 와 같은 생각).
--   2) **진짜 삭제 없음** — 시트에서 사라진 줄은 removed_at 에 때를 적습니다(service_role 에 delete 권한을 주지 않음).
--   3) 상태(상품화완료·임대중 …)는 **담지 않습니다** — 아래 it_stock_assets 설명 참고.
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 정말 지워야 할 때 팀장과 확인한 뒤 한 번만.
--   ①단계에서는 이 표를 아무 화면도 읽지 않고 **시트가 그대로 원본**이라, 지워도 잃는 것은 "담아 둔 사본"뿐입니다
--   (다음 담기에서 다시 채워집니다). 그래도 대조 기록이 필요하면 먼저 Table Editor 에서 CSV 로 내보내 두세요.
--   drop table if exists public.it_stock_assets;
--   drop table if exists public.it_stock_model_screen;
--   drop table if exists public.it_stock_sync_state;
--   notify pgrst, 'reload schema';
--   (public.set_updated_at() 함수는 다른 표들도 쓰므로 지우지 않습니다. it_assets·asset_history 도 그대로 둡니다.)
-- ==================================================================


-- ------------------------------------------------------------------
-- 먼저 확인 — 아무것도 바꾸기 전에(읽기만). 같은 이름이 이미 다른 모양으로 있으면 쉬운 말로 멈춤
-- ------------------------------------------------------------------
do $$
declare
  bad text;
  t   text;
  rk  "char";
begin
  foreach t in array array['it_stock_assets', 'it_stock_model_screen', 'it_stock_sync_state'] loop
    rk := null;
    select c.relkind into rk from pg_class c where c.oid = to_regclass('public.' || t);
    if rk is not null and rk not in ('r', 'p') then
      raise exception '% 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', t;
    end if;
  end loop;

  select string_agg(w.tbl || '.' || w.col || coalesce(' (지금: ' || format_type(a.atttypid, a.atttypmod) || ')', ' (칸 없음)'), ', ' order by w.tbl, w.col)
    into bad
    from (values
      ('it_stock_assets',       'id',                'uuid'),
      ('it_stock_assets',       'category',          'text'),
      ('it_stock_assets',       'sheet_row',         'integer'),
      ('it_stock_assets',       'asset_id',          'text'),
      ('it_stock_assets',       'spec_label',        'text'),
      ('it_stock_assets',       'gubun_code',        'text'),
      ('it_stock_assets',       'vga',               'text'),
      ('it_stock_assets',       'model',             'text'),
      ('it_stock_assets',       'brand',             'text'),
      ('it_stock_assets',       'location',          'text'),
      ('it_stock_assets',       'serial_no',         'text'),
      ('it_stock_assets',       'history',           'text'),
      ('it_stock_assets',       'screen',            'text'),
      ('it_stock_assets',       'sub_item',          'text'),
      ('it_stock_assets',       'reserved_by',       'text'),
      ('it_stock_assets',       'reserved_at',       'text'),
      ('it_stock_assets',       'vendor',            'text'),
      ('it_stock_assets',       'purchase_price',    'text'),
      ('it_stock_assets',       'client_name',       'text'),
      ('it_stock_assets',       'end_date',          'text'),
      ('it_stock_assets',       'overhaul_date',     'text'),
      ('it_stock_assets',       'manager',           'text'),
      ('it_stock_assets',       'os',                'text'),
      ('it_stock_assets',       'cpu',               'text'),
      ('it_stock_assets',       'motherboard',       'text'),
      ('it_stock_assets',       'memory',            'text'),
      ('it_stock_assets',       'gpu',               'text'),
      ('it_stock_assets',       'ssd',               'text'),
      ('it_stock_assets',       'hdd',               'text'),
      ('it_stock_assets',       'power',             'text'),
      ('it_stock_assets',       'case_name',         'text'),
      ('it_stock_assets',       'usage_class',       'text'),
      ('it_stock_assets',       'extra',             'jsonb'),
      ('it_stock_assets',       'source',            'text'),
      ('it_stock_assets',       'sheet_fingerprint', 'text'),
      ('it_stock_assets',       'import_run',        'uuid'),
      ('it_stock_assets',       'imported_at',       'timestamp with time zone'),
      ('it_stock_assets',       'removed_at',        'timestamp with time zone'),
      ('it_stock_assets',       'updated_by',        'text'),
      ('it_stock_assets',       'created_at',        'timestamp with time zone'),
      ('it_stock_assets',       'updated_at',        'timestamp with time zone'),
      ('it_stock_model_screen', 'id',                'uuid'),
      ('it_stock_model_screen', 'sheet_row',         'integer'),
      ('it_stock_model_screen', 'model_raw',         'text'),
      ('it_stock_model_screen', 'model_key',         'text'),
      ('it_stock_model_screen', 'screen',            'text'),
      ('it_stock_model_screen', 'item',              'text'),
      ('it_stock_model_screen', 'maker',             'text'),
      ('it_stock_model_screen', 'gubun',             'text'),
      ('it_stock_model_screen', 'origin',            'text'),
      ('it_stock_model_screen', 'note',              'text'),
      ('it_stock_model_screen', 'sheet_fingerprint', 'text'),
      ('it_stock_model_screen', 'import_run',        'uuid'),
      ('it_stock_model_screen', 'imported_at',       'timestamp with time zone'),
      ('it_stock_model_screen', 'removed_at',        'timestamp with time zone'),
      ('it_stock_model_screen', 'created_at',        'timestamp with time zone'),
      ('it_stock_model_screen', 'updated_at',        'timestamp with time zone'),
      ('it_stock_sync_state',   'id',                'text'),
      ('it_stock_sync_state',   'last_attempt_at',   'timestamp with time zone'),
      ('it_stock_sync_state',   'last_success_at',   'timestamp with time zone'),
      ('it_stock_sync_state',   'last_run_id',       'uuid'),
      ('it_stock_sync_state',   'last_error_code',   'text'),
      ('it_stock_sync_state',   'last_error',        'text'),
      ('it_stock_sync_state',   'last_counts',       'jsonb'),
      ('it_stock_sync_state',   'last_tabs',         'jsonb'),
      ('it_stock_sync_state',   'updated_at',        'timestamp with time zone')
    ) as w(tbl, col, typ)
    left join pg_attribute a
      on a.attrelid = to_regclass('public.' || w.tbl) and a.attname = w.col and a.attnum > 0 and not a.attisdropped
   where to_regclass('public.' || w.tbl) is not null
     and (a.attname is null or format_type(a.atttypid, a.atttypmod) <> w.typ);

  if bad is not null then
    raise exception 'IT 재고 담기 표가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;

  -- 겹침 막기(품목 + 시트 줄 번호 유일)가 빠진 표면 같은 줄이 소리 없이 두 번 담김
  if to_regclass('public.it_stock_assets') is not null
     and not exists (select 1 from pg_constraint c
                      where c.conrelid = to_regclass('public.it_stock_assets')
                        and c.contype = 'u' and c.conname = 'it_stock_assets_category_row_key') then
    raise exception 'it_stock_assets 표에 겹침 막기 it_stock_assets_category_row_key(category, sheet_row)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  if to_regclass('public.it_stock_model_screen') is not null
     and not exists (select 1 from pg_constraint c
                      where c.conrelid = to_regclass('public.it_stock_model_screen')
                        and c.contype = 'u' and c.conname = 'it_stock_model_screen_row_key') then
    raise exception 'it_stock_model_screen 표에 겹침 막기 it_stock_model_screen_row_key(sheet_row)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;
end
$$;


-- ------------------------------------------------------------------
-- ① it_stock_assets — IT재고 시트 줄 하나 = 한 줄
--
-- 열쇠는 **(품목, 시트 줄 번호)** 입니다. 자산번호에는 **유일(unique) 을 걸지 않습니다** —
--   5탭을 합치면 같은 자산번호가 실제로 여러 줄 있고, 그걸 찾아내는 것이 ①단계 점검 목록의 쓸모입니다.
--   (③단계에서 앱 DB 가 원본이 될 때 "중복 막기"를 어떻게 걸지는 그때 사용자와 정합니다 — 지금 걸면 담기가 통째로 멈춥니다.)
--
-- **담지 않는 것(= 읽을 때 계산하는 값)** — 저장하면 두 곳이 어긋납니다:
--   · 상태(상품화준비중·상품화완료·임대중·수리중·판매·폐기·미정·기타) — 위치 글자로 매번 판정(lib/inventory/status.ts parseLocationStatus_,
--     I·K 선반 제외 규칙 포함). 그래서 이 표에 status 칸이 **없습니다**.
--   · 사양등급(사무용·설계용·저사양·확인필요)·CPU 종류 — 구분(A)+사양(B)에서 계산(lib/inventory/specClassification.ts).
--   · 새기기·악성 — 비고(history) 글자에서 판정(lib/inventory/status.ts deriveIsNew·deriveMalicious).
--   · 저장용량(storage) — ssd + ' / ' + hdd 를 이어 붙인 값.
--
-- 칸은 **시트가 보여 주는 글자 그대로**(수식 칸이어도 보이는 값). 숫자·날짜도 text 입니다 — 시트가 글자라서,
--   담을 때 모양을 바꾸면 대조가 "다른 줄"로 보입니다.
-- ------------------------------------------------------------------
create table if not exists public.it_stock_assets (
  id                uuid not null default gen_random_uuid()
                    constraint it_stock_assets_pkey primary key,
  category          text not null,                       -- 품목 = 탭 이름(노트북·데스크탑·모니터·빔프로젝트·기타주변기기)
  sheet_row         integer not null,                    -- 시트 줄 번호(1-based, 머리줄이 1행이라 2부터)
  asset_id          text not null,                       -- 자산번호(M) — **유일 아님**(탭을 합치면 겹침이 실제로 있음)

  -- 사람이 적는 값 칸(앱이 시트에 쓰는 칸과 1:1 — lib/inventory/sheetCellPlan.ts 의 허용 칸)
  spec_label        text not null default '',            -- B '사양(PC라벨)'/'사양' (예 U5/225/16/512/X/내장 · 모니터는 "삼성 24인치")
  model             text not null default '',            -- H 모델명
  brand             text not null default '',            -- I 제조사(모니터 부가기능 글자도 여기에 섞여 있음)
  location          text not null default '',            -- J 위치 — **상태는 이 글자로 매번 계산**(칸으로 저장하지 않음)
  serial_no         text not null default '',            -- N 시리얼
  history           text not null default '',            -- F 비고(새기기·악성·회수 꼬리·출고 날짜 토막이 들어 있음)
  screen            text not null default '',            -- 화면크기(노트북 D·모니터 A = 수식, 빔프로젝트는 값).
                                                         --   빈 칸이면 앱 Asset.screen 은 '-' 로 보여 줍니다 — 담을 때는 시트 글자 그대로를 권합니다.
  sub_item          text not null default '',            -- '품목' 칸 원문. 기타주변기기만 세부 이름(나스·마우스 …),
                                                         --   다른 탭은 품목 이름이 그대로 들어오는 수식 칸입니다(앱 Asset.subItem 은 기타주변기기일 때만 채움).

  -- 시트가 수식으로 만드는 칸(앱은 절대 쓰지 않음 — 담기도 보이는 값만 읽음)
  gubun_code        text not null default '',            -- A 구분(노트북·데스크탑 등급 코드. 수식 = lib/inventory/gubunRule.ts 의 원본)
  vga               text not null default '',            -- C VGA(사양 6번째 조각의 숫자)
                                                         --   ※ ①단계 담기(listAllAssets → Asset)는 이 칸을 **안 읽습니다** → 비어 있는 것이 정상.
                                                         --     값이 필요해지면 ② 에서 읽는 코드를 더할 때 채웁니다(칸은 미리 만들어 둠).
  client_name       text not null default '',            -- K 업체명(시트 XLOOKUP — 시트 안 '임대리스트' 탭이 12-03쯤부터 멈춰 낡았을 수 있음)
  end_date          text not null default '',            -- L 종료일(같은 XLOOKUP)
  overhaul_date     text not null default '',            -- O 오버홀날짜(수식이 아래 P~Y 11칸을 펼침)

  -- 값 칸(앱이 안 쓰고 보여 주기만 — 자산 상세 창)
  vendor            text not null default '',            -- 구입처(데스크탑 D) — 앱 DB 쪽 원본은 it_asset_purchase_info(2026-12-15)
  purchase_price    text not null default '',            -- 구매단가(E) — 위와 같음(시트 값은 이미 낡은 사본)
  usage_class       text not null default '',            -- Z 용도구분(모니터, 예 "2.사무용")

  -- 예약(앱이 쓰는 두 칸 — lib/stockReserve/apply.ts writeReservation 한 길만 씀)
  reserved_by       text not null default '',            -- AA 예약자
  reserved_at       text not null default '',            -- AB 예약일(시트 글자 그대로 — 날짜로 바꾸지 않음)

  -- 오버홀 펼침(P~Y) — 시트에서는 O 수식이 펼쳐 주는 칸. 앱 DB 쪽 원본은 it_overhaul_specs(2026-12-10)
  manager           text not null default '',            -- P 담당자(작업자)
  os                text not null default '',            -- Q OS
  cpu               text not null default '',            -- R CPU(오버홀이 잰 긴 글 — 사양(B)의 CPU 조각과 다름)
  motherboard       text not null default '',            -- S 메인보드
  memory            text not null default '',            -- T 메모리(앱 Asset.ram)
  gpu               text not null default '',            -- U 그래픽카드
  ssd               text not null default '',            -- V SSD
  hdd               text not null default '',            -- W HDD
  power             text not null default '',            -- X POWER
  case_name         text not null default '',            -- Y 케이스

  -- 앱이 아직 안 읽는 시트 칸을 넣어 둘 자리(노트북 E 발매일·모니터 C 높이변경 등).
  -- ①단계에서는 **비어 있습니다**(읽는 코드가 없음). 칸을 늘리지 않고 담으려고 미리 둔 자리 — 통째로 쏟아붓지 말 것.
  extra             jsonb not null default '{}'::jsonb,

  -- 어디서 왔나 · 담기 기록
  source            text not null default 'sheet',       -- 'sheet' 시트에서 담음 · 'app'(③부터 앱이 만든 줄)
  sheet_fingerprint text not null default '',            -- 시트 줄 지문 — 담기가 **바뀐 줄만** 쓰게(같으면 건너뜀)
  import_run        uuid,                                -- 이 줄을 마지막으로 담은 담기 번호(it_stock_sync_state.last_run_id)
  imported_at       timestamptz,                         -- 그때
  removed_at        timestamptz,                         -- 시트에서 사라진 줄(진짜 삭제 없음). null = 시트에 있음.
                                                         --   **못 읽은 탭 줄에는 찍지 말 것** — 그 탭은 통째로 건너뜁니다.
  updated_by        text not null default '',            -- '담기'(①) 또는 사람 이름(③부터)
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint it_stock_assets_category_row_key unique (category, sheet_row)
);


-- ------------------------------------------------------------------
-- ② it_stock_model_screen — '품목항목' 탭(모델 사전) 사본: 모델명 → 화면 인치
--   시트 노트북 D·모니터 A 화면크기 수식이 이 탭을 MATCH 로 찾습니다(열쇠 = 모델명 소문자).
--   여기도 **줄 번호가 열쇠**입니다 — 같은 모델이 두 줄인 경우가 실제로 있어(lib/inventory/itemCatalog.ts 의 'duplicate' 거절)
--   model_key 에 유일을 걸면 담기가 통째로 멈춥니다. 겹친 모델은 화면이 점검 목록으로 보여 줍니다.
-- ------------------------------------------------------------------
create table if not exists public.it_stock_model_screen (
  id                uuid not null default gen_random_uuid()
                    constraint it_stock_model_screen_pkey primary key,
  sheet_row         integer not null,                    -- '품목항목' 탭 줄 번호(머리줄은 맨 위 몇 줄 안에서 찾음 — 보통 2행)
  model_raw         text not null default '',            -- E 모델명 원문(앞뒤 공백 포함 — 시트 MATCH 는 공백을 가리지 않음)
  model_key         text not null default '',            -- 찾기 열쇠 = 모델명 **소문자만**(lib/inventory/itemCatalog.ts sheetMatchKey 와 같은 규칙)
  screen            text not null default '',            -- D 화면(인치) — 시트 글자 그대로(숫자로 바꾸지 않음)
  item              text not null default '',            -- A 품목(모니터·노트북 …)
  maker             text not null default '',            -- B 제조사
  gubun             text not null default '',            -- C 사양코드/구분
  origin            text not null default '',            -- Q 출처 칸 원문('IT앱' 이면 앱이 적은 줄).
                                                         --   ※ 위 it_stock_assets.source('sheet'/'app')와 **뜻이 다릅니다** — 그래서 이름을 달리 둠
  note              text not null default '',            -- R 비고
  sheet_fingerprint text not null default '',
  import_run        uuid,
  imported_at       timestamptz,
  removed_at        timestamptz,                         -- 시트에서 사라진 줄(진짜 삭제 없음)
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint it_stock_model_screen_row_key unique (sheet_row)
);


-- ------------------------------------------------------------------
-- ③ it_stock_sync_state — 담기 상태 한 줄('main')
--   하루 한 번 + 화면 [지금 담기] 단추가 같은 줄을 봅니다. 겹침 막기 = last_attempt_at 조건부 update
--   (공지·ITAS 가져오기와 같은 방식 — 먼저 차지한 쪽만 담습니다).
--   **id 는 'main' 하나뿐**입니다(다른 글자를 넣으면 23514). 줄을 더 쓰려면 이 파일 뒤에 블록으로 검사를 넓힐 것.
-- ------------------------------------------------------------------
create table if not exists public.it_stock_sync_state (
  id               text not null
                   constraint it_stock_sync_state_pkey primary key,  -- 'main'
  last_attempt_at  timestamptz,                          -- 마지막으로 담기를 시작한 때(겹침 막기 기준)
  last_success_at  timestamptz,                          -- 마지막으로 끝까지 담은 때(화면의 "n분 전 시트 기준")
  last_run_id      uuid,                                 -- 그때의 담기 번호(줄의 import_run 과 같음)
  -- no_key · quota · forbidden · header_changed · unreachable · db_error · switch_off 또는 null(성공)
  last_error_code  text,
  last_error       text not null default '',             -- 쉬운 말 이유만(시트 원문·값 없음)
  -- 건수 {read, inserted, updated, same, removed, models, skippedTabs …}
  last_counts      jsonb not null default '{}'::jsonb,
  -- 탭마다 결과 {"노트북": {"ok": true, "rows": 433}, "모니터": {"ok": false, "code": "quota"}, "품목항목": {…}}
  -- ok=false 인 탭은 **그 품목 줄을 한 줄도 건드리지 않았다**는 뜻입니다.
  last_tabs        jsonb not null default '{}'::jsonb,
  updated_at       timestamptz not null default now()
);

insert into public.it_stock_sync_state (id) values ('main')
on conflict (id) do nothing;


-- ------------------------------------------------------------------
-- 검사 — 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션 → 검사 없는 틈이 없음).
-- 글자 수는 char_length(한글 한 글자 = 1). 한도는 **넉넉히** 잡았습니다 —
--   시트 값이 한도를 넘으면 그 줄만 23514(검사에 걸림)로 담기 실패(화면이 "담기 실패 n줄"로 보여 줌)이므로,
--   실제로 걸리면 한도를 올려 이 파일을 다시 실행하세요(값을 자르지 말 것 — 자르면 대조가 늘 "다른 줄"이 됩니다).
-- ------------------------------------------------------------------
do $$
begin
  -- ① 기기 줄
  alter table public.it_stock_assets drop constraint if exists it_stock_assets_category_values;
  alter table public.it_stock_assets add constraint it_stock_assets_category_values
    check (category in ('노트북', '데스크탑', '모니터', '빔프로젝트', '기타주변기기'));

  alter table public.it_stock_assets drop constraint if exists it_stock_assets_row_range;
  alter table public.it_stock_assets add constraint it_stock_assets_row_range
    check (sheet_row between 2 and 1000000);

  alter table public.it_stock_assets drop constraint if exists it_stock_assets_source_values;
  alter table public.it_stock_assets add constraint it_stock_assets_source_values
    check (source in ('sheet', 'app'));

  -- 자산번호 없는 줄은 담지 않습니다(시트 읽기도 자산번호 빈 줄을 건너뜀)
  alter table public.it_stock_assets drop constraint if exists it_stock_assets_lengths;
  alter table public.it_stock_assets add constraint it_stock_assets_lengths
    check (char_length(asset_id) between 1 and 60
           and char_length(spec_label) <= 300
           and char_length(model) <= 300
           and char_length(brand) <= 100
           and char_length(location) <= 200
           and char_length(serial_no) <= 200
           and char_length(history) <= 8000
           and char_length(screen) <= 100
           and char_length(sub_item) <= 200
           and char_length(gubun_code) <= 100
           and char_length(vga) <= 100
           and char_length(client_name) <= 300
           and char_length(end_date) <= 60
           and char_length(overhaul_date) <= 60
           and char_length(vendor) <= 200
           and char_length(purchase_price) <= 60
           and char_length(usage_class) <= 100
           and char_length(reserved_by) <= 100
           and char_length(reserved_at) <= 60);

  -- 오버홀 펼침 칸(P~Y) + 담기 기록 칸
  alter table public.it_stock_assets drop constraint if exists it_stock_assets_spec_lengths;
  alter table public.it_stock_assets add constraint it_stock_assets_spec_lengths
    check (char_length(manager) <= 100
           and char_length(os) <= 300
           and char_length(cpu) <= 300
           and char_length(motherboard) <= 300
           and char_length(memory) <= 500
           and char_length(gpu) <= 500
           and char_length(ssd) <= 500
           and char_length(hdd) <= 500
           and char_length(power) <= 300
           and char_length(case_name) <= 300
           and char_length(sheet_fingerprint) <= 120
           and char_length(updated_by) <= 50);

  alter table public.it_stock_assets drop constraint if exists it_stock_assets_extra_shape;
  alter table public.it_stock_assets add constraint it_stock_assets_extra_shape
    check (jsonb_typeof(extra) = 'object' and char_length(extra::text) <= 4000);

  -- ② 모델 사전
  alter table public.it_stock_model_screen drop constraint if exists it_stock_model_screen_row_range;
  alter table public.it_stock_model_screen add constraint it_stock_model_screen_row_range
    check (sheet_row between 1 and 1000000);

  alter table public.it_stock_model_screen drop constraint if exists it_stock_model_screen_lengths;
  alter table public.it_stock_model_screen add constraint it_stock_model_screen_lengths
    check (char_length(model_raw) <= 200
           and char_length(model_key) <= 200
           and char_length(screen) <= 60
           and char_length(item) <= 60
           and char_length(maker) <= 100
           and char_length(gubun) <= 100
           and char_length(origin) <= 60
           and char_length(note) <= 500
           and char_length(sheet_fingerprint) <= 120);

  -- ③ 담기 상태
  alter table public.it_stock_sync_state drop constraint if exists it_stock_sync_state_id_values;
  alter table public.it_stock_sync_state add constraint it_stock_sync_state_id_values
    check (id in ('main'));

  alter table public.it_stock_sync_state drop constraint if exists it_stock_sync_state_error_form;
  alter table public.it_stock_sync_state add constraint it_stock_sync_state_error_form
    check ((last_error_code is null or char_length(last_error_code) between 1 and 40)
           and char_length(last_error) <= 500);

  alter table public.it_stock_sync_state drop constraint if exists it_stock_sync_state_shapes;
  alter table public.it_stock_sync_state add constraint it_stock_sync_state_shapes
    check (jsonb_typeof(last_counts) = 'object' and char_length(last_counts::text) <= 4000
           and jsonb_typeof(last_tabs) = 'object' and char_length(last_tabs::text) <= 4000);
end
$$;


-- ------------------------------------------------------------------
-- 색인 — 줄 수가 약 3,000 이라 작습니다.
--   (품목, 시트 줄 번호)는 위 유일 열쇠가 색인을 겸합니다(시트 순서대로 페이지 읽기에도 그대로 씀).
-- ------------------------------------------------------------------
-- 자산번호로 찾기 + 중복 자산번호 점검(유일 아님 — 일부러)
create index if not exists it_stock_assets_asset_id_idx
  on public.it_stock_assets (asset_id);

-- 품목·위치로 세기(재고 현황판·대조 화면)
create index if not exists it_stock_assets_category_location_idx
  on public.it_stock_assets (category, location);

-- 최근에 바뀐 줄부터
create index if not exists it_stock_assets_updated_at_idx
  on public.it_stock_assets (updated_at desc);

-- 모델명으로 인치 찾기(③부터) — 겹친 모델도 보여야 해서 유일 아님
create index if not exists it_stock_model_screen_model_key_idx
  on public.it_stock_model_screen (model_key);


-- ------------------------------------------------------------------
-- updated_at 자동 갱신(schema.sql 의 것과 내용이 똑같음)
-- ------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists it_stock_assets_set_updated_at on public.it_stock_assets;
create trigger it_stock_assets_set_updated_at
  before update on public.it_stock_assets
  for each row execute function public.set_updated_at();

drop trigger if exists it_stock_model_screen_set_updated_at on public.it_stock_model_screen;
create trigger it_stock_model_screen_set_updated_at
  before update on public.it_stock_model_screen
  for each row execute function public.set_updated_at();

drop trigger if exists it_stock_sync_state_set_updated_at on public.it_stock_sync_state;
create trigger it_stock_sync_state_set_updated_at
  before update on public.it_stock_sync_state
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근.
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated 권한을 자동으로 주므로 명시적으로 회수)
-- service_role 에 **delete 를 주지 않습니다** — 진짜 삭제 없음(사라진 줄은 removed_at).
-- ------------------------------------------------------------------
alter table public.it_stock_assets       enable row level security;
alter table public.it_stock_model_screen enable row level security;
alter table public.it_stock_sync_state   enable row level security;

revoke all on table
  public.it_stock_assets,
  public.it_stock_model_screen,
  public.it_stock_sync_state
from anon, authenticated;

grant select, insert, update on table public.it_stock_assets       to service_role;
grant select, insert, update on table public.it_stock_model_screen to service_role;
grant select, insert, update on table public.it_stock_sync_state   to service_role;


comment on table  public.it_stock_assets        is 'IT 재고 — 구글시트 5탭 사본(①단계: 담기만, 시트가 원본). 열쇠 = (품목, 시트 줄 번호). 자산번호는 유일 아님(겹침을 찾아내려고). 서버만';
comment on column public.it_stock_assets.sheet_row    is '시트 줄 번호(머리줄 1행 → 데이터 2행부터). 줄이 밀리면 같은 번호에 다른 기기가 담길 수 있음 — 그래서 자산번호를 같이 봄';
comment on column public.it_stock_assets.asset_id     is '자산번호 — **유일(unique) 없음**. 5탭을 합치면 겹치는 번호가 실제로 있고, 그 목록을 보여 주는 것이 ①단계의 쓸모';
comment on column public.it_stock_assets.location     is '위치 원문. 상태(임대중·상품화완료 …)는 저장하지 않고 이 글자로 매번 계산(lib/inventory/status.ts parseLocationStatus_)';
comment on column public.it_stock_assets.history      is '비고 원문 — 새기기·악성·회수 꼬리·출고 날짜 토막 판정의 근거. 업체명이 섞여 있어 밖으로 내보내지 말 것';
comment on column public.it_stock_assets.vga          is 'C VGA(수식) — ①단계 담기는 이 칸을 안 읽음(비어 있는 것이 정상)';
comment on column public.it_stock_assets.extra        is '앱이 아직 안 읽는 시트 칸 자리(발매일·높이변경 등). ①에서는 비어 있음 — 통째로 쏟아붓지 말 것';
comment on column public.it_stock_assets.removed_at   is '시트에서 사라진 줄(진짜 삭제 없음). **못 읽은 탭 줄에는 찍지 말 것** — 그 탭은 통째로 건너뜀';
comment on table  public.it_stock_model_screen  is 'IT 재고 — 시트 ''품목항목'' 탭 사본(모델명 → 화면 인치). 읽기만 담음. 서버만';
comment on column public.it_stock_model_screen.model_key is '찾기 열쇠 = 모델명 소문자만(시트 MATCH 와 같은 규칙 — lib/inventory/itemCatalog.ts sheetMatchKey). 유일 아님(겹친 모델 점검용)';
comment on table  public.it_stock_sync_state    is 'IT 재고 담기 상태 한 줄(''main'') — 겹침 막기·탭마다 성공/실패·건수. 서버만';
comment on column public.it_stock_sync_state.last_tabs is '탭마다 {ok, rows, code}. ok=false 인 탭은 그 품목 줄을 한 줄도 건드리지 않았다는 뜻';

notify pgrst, 'reload schema';


-- ==================================================================
-- 블록 A (2026-12-19) — ③단계 준비: 칸 주인(app_fields) · 앱이 만든 줄(sheet_row 비움) · 앱에서 지운 줄(app_deleted_at)
--   순서표 67번 = 이 블록(이 파일 맨 끝). 위 본문 1~503줄은 57번이고 **한 글자도 바뀌지 않았습니다.**
--
-- 목적(쉬운 말):
--   지금(②단계)은 **구글시트가 원본**입니다 — 앱은 시트에 쓴 뒤 그 값을 앱 DB 에 같이 적습니다(write-through).
--   ③단계는 그 방향을 뒤집어 **앱 DB 가 원본**이 됩니다. 그런데 10분마다 도는 담기가 시트 값으로 줄을 통째로 덮기 때문에,
--   "이 칸은 앱이 원본"이라고 **줄마다 적어 두지 않으면 앱에서 고친 값이 10분 뒤 조용히 되돌아갑니다.**
--   이 블록은 그 자리(칸 셋)를 만들고, 앱이 만들거나 지운 줄을 담기가 건드리지 않게 할 바탕을 놓습니다.
--
--   ⓐ `app_fields text[]`  — 이 줄에서 **앱이 원본인 칸 이름**들. 담기가 **그 칸만 빼고** 시트 값으로 덮습니다.
--        기본값은 빈 목록 `{}` 이라 **지금 담긴 약 2,900줄은 전부 예전과 똑같이** 다뤄집니다.
--        왜 "줄 단위"가 아니라 "칸 단위"인가: 전환기에는 한 줄 안에서 `예약 두 칸은 앱 원본 · 위치·비고는 아직 시트 원본`
--        이 섞입니다. 줄 단위로 "이 줄은 앱 것"이라고 하면 예약을 건 기기의 **위치 변경이 앱에 안 들어옵니다.**
--   ⓑ `sheet_row` 를 **비워 둘 수 있게**(not null 풀기) — 앱이 만든 기기는 시트에 줄이 없습니다.
--        겹침 막기 `it_stock_assets_category_row_key (category, sheet_row)` 는 **그대로 둡니다** —
--        Postgres 는 빈 값(null)끼리 겹친다고 보지 않아 앱이 만든 줄이 여럿이어도 괜찮습니다
--        (맨 앞 확인이 그 열쇠가 "빈 값끼리도 겹침"(NULLS NOT DISTINCT) 모양인지도 봅니다).
--   ⓒ `app_deleted_at` · `app_deleted_by` — **앱에서 지운 줄**. 시트에는 그 줄이 그대로 있어서,
--        이 표시가 없으면 다음 담기가 **지운 기기를 되살립니다.** 진짜 삭제는 여전히 없습니다(목록에서만 빠짐).
--
-- 설계: docs/tasks/2026-12-19-inventory-write-to-db.md §5(데이터 설계) · 결정 W3·W12·W13·W17·W18·W19 ·
--       §3-1 ①④⑤(공존하면 깨지는 것).
--
-- !! 일부러 **안 하는 것** !!
--   · `asset_id` 유일(unique) 색인 — **④단계에서**(W13). 지금 걸면 사람이 시트에 겹친 번호를 넣는 순간 담기가 그 줄에서
--     23505 로 걸립니다(담기는 ④까지 살아 있어야 합니다). 겹친 번호(12-17 실측 12건)는 사람이 화면에서 고치는 중입니다.
--   · 상태(상품화완료·임대중 …)·사양등급·CPU 종류·새기기·악성·저장용량 칸 — **계속 읽을 때 계산**(W18).
--   · 앱에만 있는 새 기능 칸(사양 6칸 쪼개기·일괄 수정 기록·되돌리기 표 …) — **④ 뒤**(W19).
--     앱에만 있는 칸이 생기면 시트로 못 돌아갑니다.
--   · 권한은 **표 단위**라 새 칸에도 그대로 적용됩니다 — 새로 줄 것이 없고,
--     service_role 에 **delete 는 여전히 주지 않습니다**(진짜 삭제 없음 — W17).
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다. !!
-- 실행 방법: SQL Editor → New query 에 **이 블록만**(바로 위 칸막이 `-- ====` 줄부터 맨 아래 `order by 1;` 까지)
--   붙여넣고 Run, 한 번. 파일 전체를 다시 실행해도 결과는 같습니다(위 본문도 전부 if not exists · 같은 이름 다시 만들기).
--
-- 먼저 있어야 하는 것: **57번**(이 파일 본문 1~503줄). 없으면 맨 앞 확인이 "57번 먼저"라고 멈춥니다.
--
-- 실행 전에도 앱이 그대로 도나요: **네.**
--   담기는 이 칸들이 있는지 **작은 질의 하나**로 먼저 보고(lib/inventory/assetStore.ts `probeStockOwnerColumns` —
--   42703 / PGRST204 + 칸 이름일 때만 "없음"으로 봄), 없으면 **예전 모양 그대로**(글자까지 같게) 돕니다.
--   ②단계 읽기 12곳 · write-through · 영업웹 창구 셋 · IT 재고 리스트 · 입고 · 반출 · 실재고 조사 · 오버홀 전부 그대로입니다.
--   **W-C(예약을 앱 DB 로)부터는 이 블록이 먼저**입니다 — 안 하면 앱에서 건 예약이 10분 뒤 시트 값으로 덮입니다.
--
-- 여러 번 실행해도 안전합니다: add column if not exists / alter column drop not null(이미 비울 수 있으면 아무 일 없음) /
--   create index if not exists / 검사(check)는 같은 이름으로 지우고 바로 다시 만듦(DO 블록 하나 = 한 트랜잭션 →
--   검사 없는 틈이 없음). SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면 그 줄과 아래
--   되돌리기 예시 글자 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
--   맨 앞 확인에서 **아무것도 바꾸기 전에** 쉬운 말로 멈추는 경우: 표가 아직 없음(57번 먼저) · 표가 아닌 것(뷰 등)으로 있음 ·
--   sheet_row 칸이 없음 · 새 칸이 이미 **다른 종류**로 있음 · 겹침 막기가 없거나 "빈 값끼리도 겹침" 모양 ·
--   source 검사가 'app' 을 안 받음.
-- 데이터를 바꾸는 문장 없음(insert·update·delete 없음) — 이미 담긴 줄은 app_fields 가 빈 목록이 되고 나머지 칸은 그대로입니다.
--
-- 보안: 본문과 같은 모델 — RLS 켜고 정책 없음 + anon·authenticated 권한 회수 → 서버(service_role)로만.
--   `app_deleted_by` 는 **사람 이름**입니다 → DB·화면에만. 서버 로그·오류 문구·영업웹 창구 응답에 싣지 마세요.
--   23514·23505 오류의 details 에는 줄 값이 통째로 들어 있으니 그대로 싣지 말 것(Supabase 오류는 **code 만**).
--
-- 앱이 지킬 것(DB 가 막아 주지 못하는 코드 쪽 약속 — lib/inventory/importFromSheets.ts · assetStore.ts):
--   1) `app_fields` 에 넣는 글자는 **assetStore.ts 의 `STOCK_VALUE_FIELDS` 와 같아야** 합니다
--      (아래 검사가 그 **29개만** 받습니다 — 오타는 23514). 값 칸을 늘리면 **이 검사도 같이 넓힐 것**(새 블록으로).
--   2) 담기는 묶음 upsert 라 줄마다 칸을 달리 보낼 수 없습니다 → **주인이 있는 줄만 한 줄씩 update**(주인 칸을 뺀 채).
--      `updateOwnedStockAssets`. 주인이 없는 줄(= 거의 전부)은 지금처럼 묶음 upsert.
--   3) 쓸어내기(`markRemovedStockAssets`)에서 **`sheet_row` 가 비었거나 `app_deleted_at` 이 있는 줄을 뺄 것** —
--      안 빼면 앱이 만든 기기가 담기마다 "사라짐"으로 찍히고, 앱에서 지운 기기가 되살아납니다.
--   4) ★ **앱이 만든 줄(`sheet_row` 비움)은 묶음 upsert 의 열쇠 `(category, sheet_row)` 로 영영 안 맞습니다**
--      (Postgres 는 빈 값을 충돌로 보지 않음) → 그 줄은 **`id` 로** 고칠 것. 열쇠로 upsert 하면 **같은 기기가 누를 때마다
--      새 줄로 늘어납니다.**
--   5) 앱에서 지우기는 `removed_at` · `app_deleted_at` · `app_deleted_by` 를 **같은 update 에서**
--      (아래 검사가 "이름만 있고 때가 없음"과 "지웠다면서 목록에는 남아 있음"을 막습니다).
--      되살리기도 세 칸을 **같은 update 에서** 비울 것(`removed_at`·`app_deleted_at` = null · `app_deleted_by` = '').
--   6) `app_fields` 는 지문(`sheet_fingerprint`) 재료가 **아닙니다** — 주인을 바꿔도 지문은 그대로입니다.
--   7) 앱이 만든 줄은 `source = 'app'`(아래 검사가 봅니다). 시트에서 담은 줄은 `'sheet'` 그대로.
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 정말 되돌려야 할 때 팀장과 확인하고 sql-review 를 거친 뒤 한 번만.
--   !! 되돌리면 "어느 칸이 앱 원본인지"를 잃어 **다음 담기가 앱에서 고친 값을 시트 값으로 전부 덮습니다.**
--      앱이 만든 줄(sheet_row 가 빈 줄)이 하나라도 있으면 맨 아래 `set not null` 이 실패합니다 —
--      그 기기들을 어떻게 할지 먼저 정하세요(시트에 다시 적거나, 줄을 그대로 둘지).
--   !! 되돌리기 전에 **스위치부터**: lib/inventory/config.ts 의 `INVENTORY_WRITE_SOURCE = 'sheets'` +
--      `INVENTORY_IMPORT_RESPECT_APP_OWNED = false` 를 먼저 배포할 것.
--   alter table public.it_stock_assets drop constraint if exists it_stock_assets_app_fields_shape;
--   alter table public.it_stock_assets drop constraint if exists it_stock_assets_app_deleted_shape;
--   alter table public.it_stock_assets drop constraint if exists it_stock_assets_app_row_source;
--   drop index if exists public.it_stock_assets_app_rows_idx;
--   drop index if exists public.it_stock_assets_app_fields_idx;
--   alter table public.it_stock_assets drop column if exists app_fields;
--   alter table public.it_stock_assets drop column if exists app_deleted_at;
--   alter table public.it_stock_assets drop column if exists app_deleted_by;
--   alter table public.it_stock_assets alter column sheet_row set not null;   -- 앱이 만든 줄이 있으면 실패(위 경고)
--   alter table public.it_stock_assets drop constraint if exists it_stock_assets_row_range;
--   alter table public.it_stock_assets add constraint it_stock_assets_row_range
--     check (sheet_row between 2 and 1000000);
--   notify pgrst, 'reload schema';
-- ==================================================================


-- ------------------------------------------------------------------
-- 먼저 확인 — 아무것도 바꾸기 전에(읽기만)
-- ------------------------------------------------------------------
do $$
declare
  rel oid;
  rk  "char";
  bad text;
  def text;
begin
  rel := to_regclass('public.it_stock_assets');
  if rel is null then
    raise exception 'it_stock_assets 표가 아직 없어요 — 순서표 57번(이 파일 본문)을 먼저 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  select c.relkind into rk from pg_class c where c.oid = rel;
  if rk not in ('r', 'p') then
    raise exception 'it_stock_assets 이(가) 표가 아닌 것(뷰 등)으로 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  if not exists (select 1 from pg_attribute a
                  where a.attrelid = rel and a.attname = 'sheet_row' and a.attnum > 0 and not a.attisdropped) then
    raise exception 'it_stock_assets.sheet_row 칸이 없어요 — 순서표 57번을 먼저 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  -- 새로 더할 칸이 이미 **다른 종류**로 있으면 멈춤(값이 섞이지 않게)
  select string_agg(w.col || '(지금: ' || format_type(a.atttypid, a.atttypmod) || ' · 기대: ' || w.typ || ')', ', ' order by w.col)
    into bad
    from (values
      ('app_fields',     'text[]'),
      ('app_deleted_at', 'timestamp with time zone'),
      ('app_deleted_by', 'text')
    ) as w(col, typ)
    join pg_attribute a
      on a.attrelid = rel and a.attname = w.col and a.attnum > 0 and not a.attisdropped
   where format_type(a.atttypid, a.atttypmod) <> w.typ;

  if bad is not null then
    raise exception '칸이 이미 다른 종류로 있어요 — % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;

  -- 겹침 막기(품목 + 시트 줄 번호) — 있어야 하고, "빈 값끼리도 겹침" 모양이면 앱이 만든 줄을 하나밖에 못 넣음
  select pg_get_constraintdef(k.oid) into def
    from pg_constraint k
   where k.conrelid = rel and k.contype = 'u' and k.conname = 'it_stock_assets_category_row_key';
  if def is null then
    raise exception 'it_stock_assets 에 겹침 막기 it_stock_assets_category_row_key(category, sheet_row)가 없어요 — 순서표 57번을 먼저 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;
  if strpos(def, 'NULLS NOT DISTINCT') > 0 then
    raise exception '겹침 막기 it_stock_assets_category_row_key 가 "빈 값끼리도 겹침"(NULLS NOT DISTINCT) 모양이라 앱이 만든 줄을 한 줄밖에 못 넣어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- 앱이 만든 줄은 source 가 'app' 입니다(57번 검사가 그 값을 받아야 함)
  select pg_get_constraintdef(k.oid) into def
    from pg_constraint k
   where k.conrelid = rel and k.contype = 'c' and k.conname = 'it_stock_assets_source_values';
  if def is null or strpos(def, '''app''') = 0 then
    raise exception 'it_stock_assets 의 source 검사가 ''app'' 을 받지 않아요 — 순서표 57번을 다시 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;
end
$$;


-- ------------------------------------------------------------------
-- 칸 더하기 · 줄 번호 비울 수 있게
--   (이미 담긴 줄은 app_fields 가 빈 목록 `{}`, app_deleted_at 은 빈 값 → **다뤄지는 모양이 예전과 같습니다**)
-- ------------------------------------------------------------------
alter table public.it_stock_assets add column if not exists app_fields     text[] not null default '{}'::text[];
alter table public.it_stock_assets add column if not exists app_deleted_at timestamptz;
alter table public.it_stock_assets add column if not exists app_deleted_by text not null default '';

-- 앱이 만든 줄은 시트 줄 번호가 없습니다(두 번 실행해도 아무 일 없음)
alter table public.it_stock_assets alter column sheet_row drop not null;


-- ------------------------------------------------------------------
-- 검사 — 같은 이름으로 지우고 바로 다시 만듦(DO 블록 하나 = 한 트랜잭션 → 검사 없는 틈이 없음)
-- ------------------------------------------------------------------
do $$
begin
  -- 줄 번호를 비워 둘 수 있게(57번이 만든 같은 이름 검사를 지우고 바로 다시 만듦 — 점검표 57번은 그대로 ✅)
  alter table public.it_stock_assets drop constraint if exists it_stock_assets_row_range;
  alter table public.it_stock_assets add constraint it_stock_assets_row_range
    check (sheet_row is null or (sheet_row between 2 and 1000000));

  -- ⓐ 칸 주인 — **아는 칸 이름만**(assetStore.ts STOCK_VALUE_FIELDS 29개와 같아야 함).
  --   오타가 들어가면 담기가 그 칸을 계속 덮어 "고쳤는데 되돌아감"이 조용히 생기므로 DB 가 막습니다.
  --   빈 목록 `{}` 은 통과(기본값) · 2차원 배열·빈 값(null) 조각·모르는 이름은 23514.
  --   길이 검사는 따로 두지 않았습니다 — 아는 이름 안에 있어야 하므로 길이는 저절로 14자 아래입니다.
  alter table public.it_stock_assets drop constraint if exists it_stock_assets_app_fields_shape;
  alter table public.it_stock_assets add constraint it_stock_assets_app_fields_shape
    check (coalesce(array_ndims(app_fields), 1) = 1
           and coalesce(array_length(app_fields, 1), 0) <= 29
           and app_fields <@ array[
             'asset_id', 'spec_label', 'model', 'brand', 'location', 'serial_no', 'history', 'screen', 'sub_item',
             'gubun_code', 'vga', 'client_name', 'end_date', 'overhaul_date', 'vendor', 'purchase_price',
             'usage_class', 'reserved_by', 'reserved_at', 'manager', 'os', 'cpu', 'motherboard', 'memory',
             'gpu', 'ssd', 'hdd', 'power', 'case_name'
           ]::text[]);

  -- ⓑ 줄 번호가 빈 줄 = **앱이 만든 줄**(source 'app'). 시트에서 담은 줄은 줄 번호가 꼭 있어야 합니다.
  --   (줄 번호 없이 source 'sheet' 로 들어오면 담기 쓸어내기가 그 줄을 "사라짐"으로 찍습니다 — 그래서 막습니다)
  alter table public.it_stock_assets drop constraint if exists it_stock_assets_app_row_source;
  alter table public.it_stock_assets add constraint it_stock_assets_app_row_source
    check (sheet_row is not null or source = 'app');

  -- ⓒ 앱에서 지운 줄 — 이름만 있고 때가 없는 줄, "지웠다면서 목록에는 남아 있는 줄"(removed_at 이 빔)을 막음.
  --   지우기·되살리기는 세 칸을 **같은 update 에서** 바꾸세요.
  alter table public.it_stock_assets drop constraint if exists it_stock_assets_app_deleted_shape;
  alter table public.it_stock_assets add constraint it_stock_assets_app_deleted_shape
    check (char_length(app_deleted_by) <= 50
           and ((app_deleted_at is null and app_deleted_by = '')
                or (app_deleted_at is not null and removed_at is not null)));
end
$$;


-- ------------------------------------------------------------------
-- 색인 — 둘 다 **부분 색인**이라 아주 작습니다(해당하는 줄이 지금은 0개).
-- ------------------------------------------------------------------
-- 앱이 만든 줄만(담기 쓸어내기에서 빼기 · 대조 화면 "앱이 만든 기기 n")
create index if not exists it_stock_assets_app_rows_idx
  on public.it_stock_assets (category, asset_id)
  where sheet_row is null;

-- 주인이 있는 줄만(담기가 한 줄씩 다루는 줄 · "앱이 원본인 칸이 있는 기기 n")
create index if not exists it_stock_assets_app_fields_idx
  on public.it_stock_assets (category)
  where app_fields <> '{}'::text[];


comment on column public.it_stock_assets.app_fields is
  '이 줄에서 **앱이 원본인 칸 이름**들(assetStore.ts STOCK_VALUE_FIELDS 와 같은 글자). 담기가 그 칸만 빼고 시트 값으로 덮음. 빈 목록 = 전부 시트가 원본(③단계 전 모든 줄)';
comment on column public.it_stock_assets.sheet_row is
  '시트 줄 번호(머리줄 1행 → 데이터 2행부터). 줄이 밀리면 같은 번호에 다른 기기가 담길 수 있음 — 그래서 자산번호를 같이 봄. **빈 값 = 앱이 만든 줄**(시트에 없음, source=''app'' — 2026-12-19 블록 A). 빈 값끼리는 겹침으로 보지 않으므로 묶음 upsert 열쇠 (category, sheet_row) 로는 못 찾음 — 그 줄은 id 로 고칠 것';
comment on column public.it_stock_assets.app_deleted_at is
  '앱에서 지운 때(진짜 삭제 없음 — 목록에서만 빠짐). 이 표시가 있는 줄은 담기가 **되살리지 않음**. removed_at 과 같은 update 에서 적을 것';
comment on column public.it_stock_assets.app_deleted_by is
  '앱에서 지운 사람 이름(50자) — 사람 이름이라 로그·오류 문구·영업웹 창구 응답에 싣지 말 것. 본인 확인이 아님(권한 판단에 쓰지 말 것)';

notify pgrst, 'reload schema';


-- ------------------------------------------------------------------
-- 확인 — 이름·개수만(표 안의 줄은 한 줄도 읽지 않음). 여덟 줄 모두 '맞음' 이면 끝.
-- ------------------------------------------------------------------
select 1 as "순서", '새 칸 셋(app_fields text[] · app_deleted_at · app_deleted_by)' as "확인할 것",
       case when (select count(*) from pg_attribute a
                   where a.attrelid = to_regclass('public.it_stock_assets') and a.attnum > 0 and not a.attisdropped
                     and ((a.attname = 'app_fields'     and format_type(a.atttypid, a.atttypmod) = 'text[]')
                       or (a.attname = 'app_deleted_at' and format_type(a.atttypid, a.atttypmod) = 'timestamp with time zone')
                       or (a.attname = 'app_deleted_by' and format_type(a.atttypid, a.atttypmod) = 'text'))) = 3
            then '맞음' else '팀장에게 알려 주세요' end as "확인"
union all
select 2, 'sheet_row 를 비워 둘 수 있음(앱이 만든 줄)',
       case when exists (select 1 from pg_attribute a
                          where a.attrelid = to_regclass('public.it_stock_assets')
                            and a.attname = 'sheet_row' and a.attnum > 0 and not a.attisdropped and not a.attnotnull)
            then '맞음' else '팀장에게 알려 주세요' end
union all
select 3, '겹침 막기(category, sheet_row)가 빈 값끼리는 안 겹침',
       case when exists (select 1 from pg_constraint k
                          where k.conrelid = to_regclass('public.it_stock_assets')
                            and k.conname = 'it_stock_assets_category_row_key' and k.contype = 'u'
                            and strpos(pg_get_constraintdef(k.oid), 'NULLS NOT DISTINCT') = 0)
            then '맞음' else '팀장에게 알려 주세요' end
union all
select 4, '검사 셋(app_fields_shape · app_row_source · app_deleted_shape)',
       case when (select count(*) from pg_constraint k
                   where k.conrelid = to_regclass('public.it_stock_assets') and k.contype = 'c'
                     and k.conname in ('it_stock_assets_app_fields_shape',
                                       'it_stock_assets_app_row_source',
                                       'it_stock_assets_app_deleted_shape')) = 3
            then '맞음' else '팀장에게 알려 주세요' end
union all
select 5, '줄 번호 검사(row_range)가 빈 값을 받음',
       case when exists (select 1 from pg_constraint k
                          where k.conrelid = to_regclass('public.it_stock_assets')
                            and k.conname = 'it_stock_assets_row_range'
                            and strpos(pg_get_constraintdef(k.oid), 'sheet_row IS NULL') > 0)
            then '맞음' else '팀장에게 알려 주세요' end
union all
select 6, '색인 둘(app_rows_idx · app_fields_idx)',
       case when (select count(*) from pg_indexes i
                   where i.schemaname = 'public' and i.tablename = 'it_stock_assets'
                     and i.indexname in ('it_stock_assets_app_rows_idx', 'it_stock_assets_app_fields_idx')) = 2
            then '맞음' else '팀장에게 알려 주세요' end
union all
select 7, 'RLS 켬 · 정책 0 · anon·authenticated 권한 0',
       case when (select c.relrowsecurity from pg_class c where c.oid = to_regclass('public.it_stock_assets'))
             and (select count(*) from pg_policy p where p.polrelid = to_regclass('public.it_stock_assets')) = 0
             and (select count(*)
                    from pg_class c
                    cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) as e
                    join pg_roles ro on ro.oid = e.grantee
                   where c.oid = to_regclass('public.it_stock_assets')
                     and ro.rolname in ('anon', 'authenticated')) = 0
            then '맞음' else '팀장에게 알려 주세요' end
union all
select 8, 'service_role 은 읽기·넣기·고치기만(지우기 없음 — 진짜 삭제 없음)',
       case when (select count(*) filter (where e.privilege_type in ('SELECT', 'INSERT', 'UPDATE')) = 3
                       and count(*) filter (where e.privilege_type = 'DELETE') = 0
                    from pg_class c
                    cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) as e
                    join pg_roles ro on ro.oid = e.grantee
                   where c.oid = to_regclass('public.it_stock_assets')
                     and ro.rolname = 'service_role')
            then '맞음' else '팀장에게 알려 주세요' end
 order by 1;
