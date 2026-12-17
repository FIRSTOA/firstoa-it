-- ==================================================================
-- IT 기기 예약 걸기·풀기 — 기록·잠금 표 + 앱이 건 예약 표식 표 (2026-12-10)
--
-- 목적(쉬운 말):
--   IT재고 시트의 예약 칸(예약자·예약일)에 쓰는 길이 둘이 됩니다 — 영업웹 쓰기 창구(POST /api/export/it-stock/reserve)와
--   IT 재고 리스트의 예약·취소 버튼. 두 길이 같은 기기에 동시에 쓰지 않게 막고, 누가 언제 걸고 풀었는지 남기려고 표 2개를 만듭니다.
--   **예약의 원본은 여전히 IT재고 시트**입니다 — 이 표들은 기록·잠금·표식일 뿐, 시트 대신 예약을 들고 있지 않습니다.
--     ① it_stock_reserve_log    예약 걸기·풀기 시도 한 번 = 한 줄(영업웹·IT 화면 둘 다, 성공·거절·실패 모두).
--                               · 잠금: 진행 중 줄(state = 'pending')은 **자산번호마다 하나만**(부분 고유 색인) — 같은 기기를
--                                 두 쪽이 동시에 쓰면 나중 쪽은 넣기가 막혀(23505) 기다렸다 다시 읽습니다.
--                               · 폭주 막기: 영업웹 줄을 최근 60초 동안 셉니다(인스턴스와 상관없이 같은 숫자).
--                               · 읽기 창구 "마지막으로 예약이 바뀐 시각"(changed 줄의 finished_at 최댓값).
--                               · 영업웹이 IT 가 건 예약을 풀면 결과 코드 released_it + 쓰기 전 예약자·예약일(prev_by·prev_date)을 남김.
--     ② it_stock_reserve_marks  지금 걸린 예약 중 **앱이 건 것의 표식**(자산번호마다 한 줄 — 출처·이름·날짜·메모·영업 확인서 id).
--                               걸면 덮어쓰고(upsert) 풀면 지움. 영업웹 읽기 창구의 reservedVia('sales'·'it')를 정하는 데만 씀 —
--                               시트 예약자와 이름이 다르면(사람이 시트에서 고침) 표식을 무시하고 'it' 로 봄(낡아도 거짓말 안 함).
--   설계: docs/tasks/2026-12-10-it-stock-reserve.md (맨 위 사용자 답 Q1~Q4 → §12 검사실 조건 C1~C16 → 결정 RS1~RS22 → §5-2).
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다.
--    영업웹·CS 앱·카톡 메신저 쪽 Supabase 에서 실행하지 마세요 — 거기엔 아무것도 만들지 않습니다. !!
--
-- 실행 방법: SQL Editor → New query 에 이 파일 전체를 붙여넣고 Run, 한 번. 앱 배포 전·후 아무 때나(설계 RS20).
--   끝에 결과 표 두 줄이 나옵니다 — 두 줄 모두 "확인" 칸이 '맞음' 이면 끝.
--
-- 실행 전에도 앱이 도나요: 네(설계 RS20·C13).
--   · 지금 돌고 있는 앱은 이 표들을 모릅니다 — 먼저 실행해도 그대로입니다.
--   · 예약 새 판이 이 SQL 보다 먼저 배포되면(표 없음 = 오류 코드 42P01 또는 PGRST205 일 때만):
--       IT 재고 리스트 예약·취소 → 잠금·기록 없이 "줄 확인 쓰기"만 합니다(화면 경고 없음 — 서버 로그에 code 만).
--       영업웹 창구 → 503 not_configured(reason no_table) — 기록·잠금 없이 다른 팀과 같이 쓰는 시트에 쓰지 않습니다.
--   · 그 밖의 Supabase 오류(권한·연결 등)는 "표 없음"으로 보지 않고 **쓰지 않고 거절**합니다.
--
-- 여러 번 실행해도 안전합니다(시험 DB 에서 세 번 이어 실행해 확인함):
--   create table if not exists / create (unique) index if not exists /
--   검사(check)는 pg_constraint 에 같은 이름이 없을 때만 만듦 / 트리거는 pg_trigger 에 같은 이름이 없을 때만 만듦.
--   **실행되는 문장 중에 지우는 것(drop·delete)이 없습니다** — 되돌리기·잠금 풀기 예시는 이 머리 주석 안에 글로만 있음.
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면 그 주석 속 예시 글자 때문입니다 — 그대로 실행하세요.
-- 아무것도 바꾸기 전에 먼저 확인하고, 이상하면 쉬운 말로 멈춥니다:
--   updated_at 함수(public.set_updated_at)가 없거나 다른 내용 / 같은 이름이 표가 아닌 것(뷰 등)으로 있음 /
--   같은 이름의 표가 다른 모양(칸·열쇠·연결)으로 있음 / 쓰려는 색인·트리거 이름이 다른 것에 쓰여 있음 /
--   잠금 색인이 "자산번호마다 진행 중 한 줄" 모양이 아님 / 같은 이름의 검사가 다른 종류·다른 칸으로 있음.
--   (검사 식의 글자까지는 비교하지 않습니다 — 한도를 바꿀 땐 이 파일 맨 끝에 새 블록으로 같은 이름을 지우고 다시 만드세요.)
-- 데이터를 바꾸는 문장 없음(insert·update·delete 없음). 기존 표는 건드리지 않습니다.
-- 먼저 있어야 하는 것: updated_at 함수 public.set_updated_at() (supabase/schema.sql — 다른 표 20여 개가 같이 씀).
--   이 파일은 그 함수를 다시 만들지 않고 내용이 같은지만 봅니다.
-- 새 표라 칸은 create table 안에만 있습니다 — 나중에 칸을 더할 땐 이 파일 맨 끝에 add column if not exists 블록으로.
-- 표 이름 상수(lib/supabase/server.ts — STOCK_RESERVE_LOG_TABLE·STOCK_RESERVE_MARKS_TABLE)는 이 파일이 아니라 개발실이 더합니다.
--
-- 보안: 다른 it_* 대장과 같은 모델 — 두 표 모두 RLS 켜고 정책 없음 + anon·authenticated 권한 회수
--       → 서버(관리자 키, service_role)로만 접근. 브라우저가 직접 읽는 길은 없습니다. 정책·grant·뷰·함수를 만들지 않습니다.
--       id 가 uuid·글자라 번호 시퀀스가 없어 시퀀스 권한 회수는 필요 없습니다.
--       이 표들에는 자산번호·영업 사원/IT 직원 이름·예약 메모(거래처 이름이 들어갈 수 있음)·영업 확인서 id 가 들어갑니다
--       → 서버 로그·오류 문구·응답에 값을 넣지 말 것(code 만). 특히 23505·23514 오류의 details 에는 자산번호·줄 값이 통째로 들어 있음.
--
-- 앱이 지킬 것(이 파일이 막지 못하는 코드 쪽 약속 — lib/stockReserve/store.ts·apply.ts):
--   · 기록 줄은 **본문 검사를 통과한 시도부터** 남깁니다(400 bad_request·401·설정 503 은 이 표에 안 남음 —
--     자산번호가 없거나 길이를 넘을 수 있어서. 서버 로그 [it-stock-reserve] 에 HTTP·code 만).
--   · 잠금 잡기(C5 — 시트 줄을 읽기 **전에**): ① 90초 지난 진행 중 줄 버리기
--       update … set state = 'abandoned', finished_at = <지금> where asset_key = <열쇠> and state = 'pending' and created_at < <지금 − 90초>
--       (code 는 건드리지 않음 — 이 문장이 어떤 검사에도 걸리지 않게 state·finished_at 두 칸만)
--     ② 내 줄 넣기 insert (state 기본값 'pending', finished_at 안 보냄) → 23505(색인 it_stock_reserve_log_one_pending) = 다른 쪽이 그 기기를 쓰는 중
--       → 1.5초 뒤 ①② 한 번 더 → 그래도 23505 면 state 'refused'·finished_at·code 'busy' 로 **따로 한 줄** 넣고 409 busy.
--     잠금을 잡은 동안의 시트 호출에는 시간 제한을 둘 것(한 기기 잠금이 90초를 넘지 않게 — 넘으면 다른 쪽이 버리고 들어옴).
--   · 폭주 막기(C6 — 영업웹만): 내 줄을 **먼저 넣은 뒤** source = 'sales' and created_at >= <지금 − 60초> 개수(head count, 자기 포함)
--     > 10 이면 내 줄을 refused·rate_limited 로 마감하고 429. busy·404 등 거절 줄도 셈에 들어감.
--   · 끝내기(finishLog — 성공·거절·실패 모두): id 로만 update(state·finished_at·changed·code·reason·prev_by·prev_date 한 번에).
--     실패하면 같은 값으로 한 번 더(C5) — id 로만 고르므로 두 번 해도 같음. changed = true 면 finished_at 을 꼭 같이(검사).
--     prev_by 는 앞 200자·prev_date 는 앞 40자로 잘라서(null = 시트 줄을 안 읽음, '' = 읽었고 비어 있었음).
--   · 표식(②): 걸기로 시트를 실제로 바꾼 때만 upsert(onConflict 'asset_key'), 풀기로 바꾼 때만 delete(asset_key).
--     reserved_on = 시트 예약일에 쓴 바로 그 한국 날짜 글자(kstTodayYmd — 새로 계산하지 말 것). 이름만 같아 바뀐 게 없으면 안 씀(C7).
--   · 자산번호 열쇠(asset_key) = 앞뒤 공백 빼고 대문자 — 영업웹·IT 두 길이 **같은 함수**로 만들어야 잠금이 통함.
--   · 읽기: log 를 통째로 읽는 곳 없음(개수 = count head, 마지막 바뀐 시각 = changed 줄 finished_at desc limit 1).
--     marks 를 읽을 땐 필요한 칸만 + .order('asset_key').range() 페이지로 끝까지(1000줄 한도 — 지금은 넘을 일 없음).
--   · 문자열 칸은 null 을 보내면 23502(prev_by·prev_date 만 null 허용). 길이·꼴(아래 검사)을 넘으면 23514 → 넣기 전에 앱이 검사.
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 정말 지워야 할 때 팀장과 확인하고 sql-review 를 거친 뒤 한 번만.
--   표를 지워도 앱은 멈추지 않습니다(위 "실행 전에도 앱이 도나요"와 같은 상태로 돌아감 — IT 화면은 잠금·기록 없이, 영업웹 창구는 503).
--   !! 지우면 영구히 사라집니다: 누가 언제 어떤 기기 예약을 걸고 풀었는지(영업웹이 IT 예약을 푼 기록 released_it 포함)와
--      영업웹으로 건 예약 표식 — 표식이 없으면 영업웹 읽기 창구의 reservedVia 가 'unknown' 이 됩니다.
--      IT재고 시트의 예약 칸(예약자·예약일)은 이 표들과 따로라 그대로 남습니다.
--      데이터가 있으면 먼저 Table Editor 에서 두 표를 CSV 로 내보내 두세요(이름·메모가 들어 있으니 다 쓴 뒤 지우세요). !!
--   ② 가 ① 을 가리키므로 ② 먼저:
--   drop table if exists public.it_stock_reserve_marks;
--   drop table if exists public.it_stock_reserve_log;
--   notify pgrst, 'reload schema';
-- (public.set_updated_at() 함수는 다른 표들도 쓰므로 지우지 않습니다.)
--
-- 잠금이 안 풀릴 때(드묾 — 앱이 90초 지난 잠금을 저절로 버리므로 보통 필요 없음) — **실행 금지: 예시입니다.**
--   먼저 확인(값 대신 건수·시각만): select count(*), min(created_at) from public.it_stock_reserve_log where state = 'pending';
--   update public.it_stock_reserve_log set state = 'abandoned', finished_at = now()
--    where state = 'pending' and created_at < now() - interval '90 seconds';
-- ==================================================================


-- ------------------------------------------------------------------
-- 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤, 읽기만)
--   (가) updated_at 함수 public.set_updated_at() 이 있고 다른 파일들(schema.sql 등)과 같은 내용인지
--        — 표식 표 트리거가 이 함수를 씀. 이 파일은 함수를 다시 만들지 않음(다른 표 20여 개가 같이 씀).
--   (나) 두 이름이 표가 아닌 것(뷰 등)으로 있으면
--   (다) 표가 이미 있으면(create table if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뜀)
--        칸 이름·종류·not null·기본값 있음/없음 + 기본 열쇠 + 표식 → 기록 연결(지우면 비움 = on delete set null)
--   (라) 쓰려는 색인 이름이 다른 것에 쓰여 있으면 · 잠금 색인이 이미 있으면 그 모양
--        (고유 · 칸 asset_key 하나 · 조건 state = 'pending' · 쓸 수 있는 상태)
--   (마) 표식 표 트리거 이름이 이미 있으면 그 모양(update 전에 · 줄마다 · public.set_updated_at)
--   처음 실행이면 표가 없어 (다)~(마)는 거의 건너뜀. 다시 실행이면 이 파일이 만든 모양이라 늘 통과.
-- ------------------------------------------------------------------
do $$
declare
  bad      text;
  t        text;
  rk       "char";
  fn_ret   oid;
  fn_lang  text;
  fn_src   text;
  r        record;
begin
  -- (가) updated_at 함수
  if to_regprocedure('public.set_updated_at()') is null then
    raise exception 'updated_at 함수(public.set_updated_at)가 없어요 — supabase/schema.sql 을 먼저 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  select p.prorettype, l.lanname, p.prosrc
    into fn_ret, fn_lang, fn_src
    from pg_proc p
    join pg_language l on l.oid = p.prolang
   where p.oid = to_regprocedure('public.set_updated_at()');

  if fn_ret <> 'trigger'::regtype
     or fn_lang <> 'plpgsql'
     or regexp_replace(lower(fn_src), '\s', '', 'g') <> 'beginnew.updated_at=now();returnnew;end;' then
    raise exception 'updated_at 함수(public.set_updated_at)가 다른 파일들과 다른 내용으로 바뀌어 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (나) 같은 이름이 표가 아닌 것으로
  foreach t in array array['it_stock_reserve_log', 'it_stock_reserve_marks'] loop
    rk := null;
    select c.relkind into rk from pg_class c where c.oid = to_regclass('public.' || t);
    if rk is not null and rk not in ('r', 'p') then
      raise exception '% 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', t;
    end if;
  end loop;

  -- (다-①) 기록 표 — 기본값은 "있어야 함/없어야 함" 둘 다 봄
  --        (예: finished_at 에 기본값(now() 등)이 있으면 진행 중 줄이 끝난 줄처럼 생김 → 잠금이 깨짐)
  if to_regclass('public.it_stock_reserve_log') is not null then
    bad := null;
    select string_agg(
             w.col || coalesce(
               ' (지금: ' || format_type(a.atttypid, a.atttypmod)
                 || case when a.attnotnull then ' not null' else '' end
                 || case when a.atthasdef then ' default' else '' end || ')',
               ' (칸 없음)'),
             ', ' order by w.ord)
      into bad
      from (values
        ( 1, 'id',          'uuid',                     true,  true ),
        ( 2, 'created_at',  'timestamp with time zone', true,  true ),
        ( 3, 'finished_at', 'timestamp with time zone', false, false),
        ( 4, 'state',       'text',                     true,  true ),
        ( 5, 'source',      'text',                     true,  false),
        ( 6, 'action',      'text',                     true,  false),
        ( 7, 'asset_key',   'text',                     true,  false),
        ( 8, 'asset_id',    'text',                     true,  false),
        ( 9, 'category',    'text',                     true,  false),
        (10, 'by_name',     'text',                     true,  true ),
        (11, 'expect_by',   'text',                     true,  true ),
        (12, 'note',        'text',                     true,  true ),
        (13, 'sales_id',    'text',                     true,  true ),
        (14, 'request_id',  'text',                     true,  true ),
        (15, 'prev_by',     'text',                     false, false),
        (16, 'prev_date',   'text',                     false, false),
        (17, 'changed',     'boolean',                  true,  true ),
        (18, 'code',        'text',                     true,  true ),
        (19, 'reason',      'text',                     true,  true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = 'public.it_stock_reserve_log'::regclass
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or a.atthasdef  <> w.def;

    if bad is not null then
      raise exception '예약 기록 표(it_stock_reserve_log)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_stock_reserve_log'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
      raise exception '예약 기록 표(it_stock_reserve_log)에 기본 열쇠(id)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;

  -- (다-②) 표식 표
  if to_regclass('public.it_stock_reserve_marks') is not null then
    bad := null;
    select string_agg(
             w.col || coalesce(
               ' (지금: ' || format_type(a.atttypid, a.atttypmod)
                 || case when a.attnotnull then ' not null' else '' end
                 || case when a.atthasdef then ' default' else '' end || ')',
               ' (칸 없음)'),
             ', ' order by w.ord)
      into bad
      from (values
        ( 1, 'asset_key',   'text',                     true,  false),
        ( 2, 'asset_id',    'text',                     true,  false),
        ( 3, 'category',    'text',                     true,  false),
        ( 4, 'source',      'text',                     true,  false),
        ( 5, 'by_name',     'text',                     true,  false),
        ( 6, 'reserved_on', 'date',                     true,  false),
        ( 7, 'note',        'text',                     true,  true ),
        ( 8, 'sales_id',    'text',                     true,  true ),
        ( 9, 'log_id',      'uuid',                     false, false),
        (10, 'updated_at',  'timestamp with time zone', true,  true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = 'public.it_stock_reserve_marks'::regclass
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or a.atthasdef  <> w.def;

    if bad is not null then
      raise exception '예약 표식 표(it_stock_reserve_marks)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'asset_key' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_stock_reserve_marks'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
      raise exception '예약 표식 표(it_stock_reserve_marks)에 기본 열쇠(asset_key)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    -- 표식 → 기록 연결(기록 줄을 지우면 표식의 log_id 만 비움 = on delete set null). 기록 표가 없으면 연결도 없음 → 멈춤.
    if to_regclass('public.it_stock_reserve_log') is null
       or not exists (
         select 1
           from pg_constraint c
           join pg_attribute a  on a.attrelid  = c.conrelid  and a.attname  = 'log_id' and a.attnum  > 0 and not a.attisdropped
           join pg_attribute fa on fa.attrelid = c.confrelid and fa.attname = 'id'     and fa.attnum > 0 and not fa.attisdropped
          where c.conrelid    = 'public.it_stock_reserve_marks'::regclass
            and c.contype     = 'f'
            and c.confrelid   = to_regclass('public.it_stock_reserve_log')
            and c.conkey      = array[a.attnum]
            and c.confkey     = array[fa.attnum]
            and c.confdeltype = 'n') then
      raise exception '예약 표식 표(it_stock_reserve_marks)에 기록 표로 이어 주는 연결(log_id, 지우면 비움)이 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;

  -- (라) 색인 이름 — 있으면 그 표의 색인이어야 함(표가 없는데 이 이름이 있으면 다른 것)
  for r in
    select * from (values
      ('it_stock_reserve_log_one_pending',      'it_stock_reserve_log'),
      ('it_stock_reserve_log_source_created',   'it_stock_reserve_log'),
      ('it_stock_reserve_log_changed_finished', 'it_stock_reserve_log'),
      ('it_stock_reserve_log_asset_created',    'it_stock_reserve_log')
    ) as v(idx, tbl)
  loop
    if to_regclass('public.' || r.idx) is not null
       and not exists (select 1 from pg_index i
                        where i.indexrelid = to_regclass('public.' || r.idx)
                          and i.indrelid   = to_regclass('public.' || r.tbl)) then
      raise exception '% 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', r.idx;
    end if;
  end loop;

  -- 잠금 색인은 모양까지(create unique index if not exists 는 같은 이름이 있으면 모양을 안 보고 건너뜀 → 잠금이 조용히 안 될 수 있음)
  if to_regclass('public.it_stock_reserve_log_one_pending') is not null
     and not exists (
       select 1
         from pg_index i
        where i.indexrelid = to_regclass('public.it_stock_reserve_log_one_pending')
          and i.indisunique and i.indisvalid and i.indisready
          and i.indnatts = 1
          and i.indexprs is null
          and i.indkey[0] = (select a.attnum from pg_attribute a
                              where a.attrelid = i.indrelid and a.attname = 'asset_key' and not a.attisdropped)
          and regexp_replace(lower(coalesce(pg_get_expr(i.indpred, i.indrelid), '')), '[[:space:]()]', '', 'g')
              = 'state=''pending''::text') then
    raise exception '잠금 색인(it_stock_reserve_log_one_pending)이 "자산번호마다 진행 중 한 줄" 모양이 아니에요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (마) 표식 표 트리거 이름(tgtype 19 = 줄마다 1 + update 전에 2 + update 16)
  --      표가 없으면 트리거도 없음. 표 이름을 ::regclass 로 바로 쓰면 표가 없을 때 그 자리에서 오류라 to_regclass 로.
  if exists (select 1 from pg_trigger g
              where g.tgrelid = to_regclass('public.it_stock_reserve_marks')
                and g.tgname  = 'it_stock_reserve_marks_set_updated_at')
     and not exists (select 1 from pg_trigger g
                      where g.tgrelid = to_regclass('public.it_stock_reserve_marks')
                        and g.tgname  = 'it_stock_reserve_marks_set_updated_at'
                        and g.tgfoid  = to_regprocedure('public.set_updated_at()')
                        and g.tgtype  = 19
                        and not g.tgisinternal) then
    raise exception '예약 표식 표 트리거(it_stock_reserve_marks_set_updated_at)가 이미 다른 모양으로 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;
end
$$;


-- ------------------------------------------------------------------
-- ① 예약 기록·잠금 — 시도 한 번 = 한 줄. lib/stockReserve/store.ts 만 씀. 이 표를 지우는 코드 없음(하루 수십 줄 — 1년 수만 줄 이하).
--    줄의 일생: 넣을 때 state 'pending'(= 그 기기 잠금) → 끝낼 때 done·refused·failed 중 하나 + finished_at
--              → (앱이 죽어 못 끝낸 줄은 90초 뒤 다음 요청이) 'abandoned'.
--    busy(잠금을 못 잡음) 같은 줄은 처음부터 refused·finished_at 을 넣어 따로 한 줄.
--    넣을 때 정하는 칸(source·action·asset_*·category·by_name·expect_by·note·sales_id·request_id)은 검사가 엄격 —
--      걸리면 넣기가 실패하고 앱은 시트에 쓰지 않음(안전한 쪽).
--    끝낼 때 정하는 칸(state·finished_at·changed·code·reason·prev_*)은 검사를 최소로 — 시트를 쓴 뒤라 걸리면 기록만 잃음.
-- ------------------------------------------------------------------
create table if not exists public.it_stock_reserve_log (
  id           uuid not null default gen_random_uuid()
               constraint it_stock_reserve_log_pkey primary key,

  created_at   timestamptz not null default now(),   -- 시도 시작 = 잠금 잡은 때. 폭주 세기(60초)·잠금 버리기(90초) 기준
  finished_at  timestamptz,                          -- 끝난 때. 진행 중(pending)이면 비어 있어야 함(검사)
  state        text not null default 'pending',      -- pending(진행 중 = 잠금) | done | refused | failed | abandoned

  source       text not null,                        -- 'sales'(영업웹 창구) | 'it'(IT 재고 리스트) — 기본값 없음(빼먹으면 23502)
  action       text not null,                        -- 'reserve'(걸기) | 'release'(풀기) — 기본값 없음
  asset_key    text not null,                        -- 잠금 열쇠 = 자산번호 앞뒤 공백 빼고 대문자(두 길이 같은 함수로)
  asset_id     text not null,                        -- 요청에 온 자산번호(앞뒤 공백만 뺌) — 40자까지
  category     text not null,                        -- 품목(노트북·데스크탑·모니터·빔프로젝트·기타주변기기 — 목록은 앱이 검사, DB 는 20자까지)

  by_name      text not null default '',             -- 영업웹 = 보낸 이름(1~20자, 우리가 진짜인지 확인 못 함) · IT = 화면에서 넣은 이름(50자까지, 풀기는 '' 가능)
  expect_by    text not null default '',             -- 풀 때 화면에 보였던 예약자(영업웹 풀기는 필수) — 앞 200자
  note         text not null default '',             -- 메모(100자 — 시트엔 안 씀, 거래처 이름이 들어갈 수 있음)
  sales_id     text not null default '',             -- 영업 확인서 id(영문·숫자·_·- 64자)
  request_id   text not null default '',             -- 영업웹이 만든 추적값(64자)

  prev_by      text,                                 -- 쓰기 전 시트 예약자(앞 200자). null = 시트 줄을 안 읽음(잠금·폭주에서 멈춤), '' = 읽었고 비어 있었음
  prev_date    text,                                 -- 쓰기 전 시트 예약일(보이는 글자 앞 40자). null·'' 은 위와 같음
  changed      boolean not null default false,       -- 시트 예약 칸을 실제로 바꿈(= 응답 changed). 읽기 창구 "마지막으로 바뀐 시각"은 이 줄만 봄
  code         text not null default '',             -- 결과 코드(소문자·숫자·밑줄 40자) — ok · released_it · not_found · not_available · already_reserved ·
                                                     --   cannot_release · busy · rate_limited · not_configured · sheet_unavailable · uncertain · internal
  reason       text not null default ''              -- 이유(같은 꼴) — status · assigned · category · changed · it_reservation · locked · row_moved ·
                                                     --   quota · network · formula · no_reserve_columns · ''
);


-- ------------------------------------------------------------------
-- ② 앱이 건 예약 표식 — 자산번호마다 한 줄. lib/stockReserve/store.ts 만 씀.
--    걸기로 시트를 실제로 바꾼 때 upsert(onConflict 'asset_key'), 풀기로 바꾼 때 delete. 걸린 예약 수만큼(수십~수백 줄).
--    시트 예약자 칸과 이름이 다르면 앱이 이 줄을 무시(= 'it') — 사람이 시트에서 고쳐도 거짓말을 안 함.
-- ------------------------------------------------------------------
create table if not exists public.it_stock_reserve_marks (
  asset_key    text not null
               constraint it_stock_reserve_marks_pkey primary key,   -- 기록 표 asset_key 와 같은 열쇠
  asset_id     text not null,                        -- 자산번호(40자)
  category     text not null,                        -- 품목(20자)
  source       text not null,                        -- 'sales' | 'it' — 누가 건 예약인가
  by_name      text not null,                        -- 시트 예약자 칸에 쓴 이름(1~50자, 영업웹은 20자까지)
  reserved_on  date not null,                        -- 시트 예약일에 쓴 한국 날짜(기본값 없음 — 시트에 쓴 값 그대로 보낼 것)
  note         text not null default '',             -- 메모(100자)
  sales_id     text not null default '',             -- 영업 확인서 id(64자)
  log_id       uuid
               constraint it_stock_reserve_marks_log_id_fkey
               references public.it_stock_reserve_log(id) on delete set null,  -- 이 표식을 쓴 기록 줄
  updated_at   timestamptz not null default now()    -- 마지막으로 쓴 때(트리거가 update 마다 갱신)
);


-- ------------------------------------------------------------------
-- 검사 — pg_constraint 에 같은 이름이 없을 때만 만듦(지우지 않음). 같은 이름이 있으면 종류(check)와 칸이 맞는지만 보고 그대로 둠.
-- DO 블록 하나 = 한 트랜잭션 → 중간에 멈추면 이 블록에서 만든 검사도 전부 원래대로.
-- 글자 수는 char_length(한글 한 글자 = 1). 앱(JS .length)이 같은 한도로 먼저 검사 — 한글·영문은 두 셈이 같음.
-- 표마다 [이름, 쓰는 칸(이름순), 식] 한 줄씩.
-- ------------------------------------------------------------------
do $$
declare
  r     record;
  ct    "char";
  cols  text;
begin
  for r in
    select * from (values
      -- ① 기록 ---------------------------------------------------------------------------------------------
      ( 1, 'it_stock_reserve_log', 'it_stock_reserve_log_state_values', 'state',
           $c$check (state in ('pending', 'done', 'refused', 'failed', 'abandoned'))$c$),
      ( 2, 'it_stock_reserve_log', 'it_stock_reserve_log_source_values', 'source',
           $c$check (source in ('sales', 'it'))$c$),
      ( 3, 'it_stock_reserve_log', 'it_stock_reserve_log_action_values', 'action',
           $c$check (action in ('reserve', 'release'))$c$),
      -- 잠금 열쇠: 1~40자 · 앞뒤 공백 없음 · 영문 소문자 없음(앞뒤 공백 빼고 대문자로 만든 값만 — 안 맞으면 두 길의 잠금이 엇갈림)
      ( 4, 'it_stock_reserve_log', 'it_stock_reserve_log_asset_key_form', 'asset_key',
           $c$check (char_length(asset_key) between 1 and 40 and asset_key = btrim(asset_key) and asset_key !~ '[a-z]')$c$),
      ( 5, 'it_stock_reserve_log', 'it_stock_reserve_log_asset_id_len', 'asset_id',
           $c$check (char_length(asset_id) between 1 and 40 and btrim(asset_id) <> '')$c$),
      ( 6, 'it_stock_reserve_log', 'it_stock_reserve_log_category_len', 'category',
           $c$check (char_length(category) between 1 and 20)$c$),
      -- 이름: 누구든 50자까지(IT) · 영업웹은 1~20자 · 걸기는 이름 필수(빈 예약자를 시트에 쓰지 않게)
      ( 7, 'it_stock_reserve_log', 'it_stock_reserve_log_by_name_len', 'by_name',
           $c$check (char_length(by_name) <= 50)$c$),
      ( 8, 'it_stock_reserve_log', 'it_stock_reserve_log_sales_by_name', 'by_name,source',
           $c$check (source <> 'sales' or char_length(by_name) between 1 and 20)$c$),
      ( 9, 'it_stock_reserve_log', 'it_stock_reserve_log_reserve_has_by', 'action,by_name',
           $c$check (action <> 'reserve' or btrim(by_name) <> '')$c$),
      (10, 'it_stock_reserve_log', 'it_stock_reserve_log_expect_by_len', 'expect_by',
           $c$check (char_length(expect_by) <= 200)$c$),
      -- 영업웹 풀기는 화면에 보였던 예약자가 꼭 있어야 함(C8 — 앱은 없으면 400, 이 줄까지 오지 않음)
      (11, 'it_stock_reserve_log', 'it_stock_reserve_log_sales_release_expect', 'action,expect_by,source',
           $c$check (not (source = 'sales' and action = 'release') or btrim(expect_by) <> '')$c$),
      (12, 'it_stock_reserve_log', 'it_stock_reserve_log_note_len', 'note',
           $c$check (char_length(note) <= 100)$c$),
      (13, 'it_stock_reserve_log', 'it_stock_reserve_log_sales_id_form', 'sales_id',
           $c$check (sales_id ~ '^[A-Za-z0-9_-]{0,64}$')$c$),
      (14, 'it_stock_reserve_log', 'it_stock_reserve_log_request_id_len', 'request_id',
           $c$check (char_length(request_id) <= 64)$c$),
      (15, 'it_stock_reserve_log', 'it_stock_reserve_log_prev_len', 'prev_by,prev_date',
           $c$check (coalesce(char_length(prev_by), 0) <= 200 and coalesce(char_length(prev_date), 0) <= 40)$c$),
      -- 결과 코드·이유: 우리 코드만(소문자·숫자·밑줄 40자) — 구글·Supabase 오류 글이 이 칸에 못 들어오게
      (16, 'it_stock_reserve_log', 'it_stock_reserve_log_code_form', 'code',
           $c$check (char_length(code) <= 40 and code ~ '^[a-z0-9_]*$')$c$),
      (17, 'it_stock_reserve_log', 'it_stock_reserve_log_reason_form', 'reason',
           $c$check (char_length(reason) <= 40 and reason ~ '^[a-z0-9_]*$')$c$),
      -- 진행 중(잠금) 줄은 끝난 때가 비어 있음 · 시트를 바꾼 줄은 끝난 때가 꼭 있음("마지막으로 바뀐 시각"에 빈 값이 안 나오게)
      --   (끝난 줄에 finished_at 이 꼭 있어야 한다는 검사는 일부러 안 둠 — 잠금 버리기 update 가 어떤 경우에도 막히지 않게)
      (18, 'it_stock_reserve_log', 'it_stock_reserve_log_pending_not_finished', 'finished_at,state',
           $c$check (state <> 'pending' or finished_at is null)$c$),
      (19, 'it_stock_reserve_log', 'it_stock_reserve_log_changed_finished', 'changed,finished_at',
           $c$check (not changed or finished_at is not null)$c$),

      -- ② 표식 ---------------------------------------------------------------------------------------------
      (21, 'it_stock_reserve_marks', 'it_stock_reserve_marks_asset_key_form', 'asset_key',
           $c$check (char_length(asset_key) between 1 and 40 and asset_key = btrim(asset_key) and asset_key !~ '[a-z]')$c$),
      (22, 'it_stock_reserve_marks', 'it_stock_reserve_marks_asset_id_len', 'asset_id',
           $c$check (char_length(asset_id) between 1 and 40 and btrim(asset_id) <> '')$c$),
      (23, 'it_stock_reserve_marks', 'it_stock_reserve_marks_category_len', 'category',
           $c$check (char_length(category) between 1 and 20)$c$),
      (24, 'it_stock_reserve_marks', 'it_stock_reserve_marks_source_values', 'source',
           $c$check (source in ('sales', 'it'))$c$),
      (25, 'it_stock_reserve_marks', 'it_stock_reserve_marks_by_name_len', 'by_name',
           $c$check (char_length(by_name) between 1 and 50 and btrim(by_name) <> '')$c$),
      (26, 'it_stock_reserve_marks', 'it_stock_reserve_marks_sales_by_name', 'by_name,source',
           $c$check (source <> 'sales' or char_length(by_name) <= 20)$c$),
      (27, 'it_stock_reserve_marks', 'it_stock_reserve_marks_note_len', 'note',
           $c$check (char_length(note) <= 100)$c$),
      (28, 'it_stock_reserve_marks', 'it_stock_reserve_marks_sales_id_form', 'sales_id',
           $c$check (sales_id ~ '^[A-Za-z0-9_-]{0,64}$')$c$)
    ) as v(ord, tbl, con, cols, def)
    order by ord
  loop
    ct := null;
    cols := null;
    select c.contype,
           (select string_agg(a.attname::text, ',' order by a.attname::text)
              from unnest(c.conkey) as k(n)
              join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n)
      into ct, cols
      from pg_constraint c
     where c.conrelid = ('public.' || r.tbl)::regclass
       and c.conname  = r.con;

    if ct is null then
      execute format('alter table public.%I add constraint %I %s', r.tbl, r.con, r.def);
    elsif ct <> 'c' or cols is distinct from r.cols then
      raise exception '% 표에 검사 이름 % 이(가) 다른 모양(종류 %, 칸 %)으로 이미 있어요 — 이 블록은 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.',
        r.tbl, r.con, ct, coalesce(cols, '없음');
    end if;
  end loop;
end
$$;


-- ------------------------------------------------------------------
-- 색인
-- ------------------------------------------------------------------
-- 잠금: 자산번호마다 진행 중(pending) 한 줄만. 두 번째 넣기 = 23505(메시지에 이 색인 이름 — details 에는 자산번호가 있으니 로그 금지).
--   부분 고유 색인이라 PostgREST upsert(on_conflict)로는 고를 수 없음(42P10) → 앱은 insert 만 하고 23505 를 "잠김"으로 봄.
create unique index if not exists it_stock_reserve_log_one_pending
  on public.it_stock_reserve_log (asset_key)
  where state = 'pending';

-- 폭주 막기: source = 'sales' and created_at >= 60초 전 개수(영업웹 IT 예약 풀기 별도 한도를 두면 같은 색인 + code 거르기)
create index if not exists it_stock_reserve_log_source_created
  on public.it_stock_reserve_log (source, created_at desc);

-- 읽기 창구 "마지막으로 예약이 바뀐 시각"(RS16): where changed order by finished_at desc limit 1
create index if not exists it_stock_reserve_log_changed_finished
  on public.it_stock_reserve_log (finished_at desc)
  where changed;

-- 기기별 기록 보기(나중 화면·사람이 SQL 로 볼 때)
create index if not exists it_stock_reserve_log_asset_created
  on public.it_stock_reserve_log (asset_key, created_at desc);

-- 표식 표는 기본 열쇠(asset_key)만 — 작은 표라 통째로 읽음.


-- ------------------------------------------------------------------
-- updated_at 자동 갱신(표식 표만 — 기록 표는 finished_at 이 대신함). 함수는 이미 있는 public.set_updated_at() 그대로
-- (맨 앞 확인에서 내용이 같은지 봤음). 같은 이름 트리거가 없을 때만 만듦(지우지 않음).
-- ------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_trigger
                  where tgrelid = 'public.it_stock_reserve_marks'::regclass
                    and tgname  = 'it_stock_reserve_marks_set_updated_at') then
    create trigger it_stock_reserve_marks_set_updated_at
      before update on public.it_stock_reserve_marks
      for each row execute function public.set_updated_at();
  end if;
end
$$;


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근.
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated 권한을 자동으로 주므로 명시적으로 회수)
-- ------------------------------------------------------------------
alter table public.it_stock_reserve_log   enable row level security;
alter table public.it_stock_reserve_marks enable row level security;

revoke all on table public.it_stock_reserve_log, public.it_stock_reserve_marks from anon, authenticated;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on table  public.it_stock_reserve_log              is 'IT 기기 예약 걸기·풀기 시도 한 번 = 한 줄(영업웹 창구·IT 화면). state pending = 그 기기 잠금(자산번호마다 하나). 서버만 씀 — 이름·메모·자산번호는 로그 금지';
comment on column public.it_stock_reserve_log.created_at   is '시도 시작 = 잠금 잡은 때. 폭주 세기 60초·잠금 버리기 90초 기준';
comment on column public.it_stock_reserve_log.finished_at  is '끝난 때 — pending 이면 비어 있음, changed 면 꼭 있음';
comment on column public.it_stock_reserve_log.state        is 'pending(진행 중 = 잠금) · done · refused · failed · abandoned(90초 넘게 못 끝내 버림)';
comment on column public.it_stock_reserve_log.source       is 'sales(영업웹 창구) · it(IT 재고 리스트)';
comment on column public.it_stock_reserve_log.action       is 'reserve(걸기) · release(풀기)';
comment on column public.it_stock_reserve_log.asset_key    is '잠금 열쇠 — 자산번호 앞뒤 공백 빼고 대문자';
comment on column public.it_stock_reserve_log.asset_id     is '요청에 온 자산번호';
comment on column public.it_stock_reserve_log.category     is '품목(5품목 이름)';
comment on column public.it_stock_reserve_log.by_name      is '영업웹 = 보낸 이름(확인 못 하는 값, 20자) · IT = 화면에서 넣은 이름(50자) · IT 풀기는 빈 값 가능';
comment on column public.it_stock_reserve_log.expect_by    is '풀 때 화면에 보였던 예약자(앞 200자) — 영업웹 풀기는 필수';
comment on column public.it_stock_reserve_log.note         is '메모(100자) — 시트엔 안 씀, 거래처 이름이 들어갈 수 있음';
comment on column public.it_stock_reserve_log.sales_id     is '영업 확인서 id(영문·숫자·_·-)';
comment on column public.it_stock_reserve_log.request_id   is '영업웹 추적값';
comment on column public.it_stock_reserve_log.prev_by      is '쓰기 전 시트 예약자(앞 200자) — null = 시트 줄 안 읽음';
comment on column public.it_stock_reserve_log.prev_date    is '쓰기 전 시트 예약일 보이는 글자(앞 40자) — null = 시트 줄 안 읽음';
comment on column public.it_stock_reserve_log.changed      is '시트 예약 칸을 실제로 바꿈 — 읽기 창구 "마지막으로 바뀐 시각"이 이 줄만 봄';
comment on column public.it_stock_reserve_log.code         is '결과 코드(소문자·숫자·밑줄) — ok · released_it(영업웹이 IT 예약을 풂) · busy · rate_limited … 글은 코드로 만듦';
comment on column public.it_stock_reserve_log.reason       is '이유(같은 꼴) — status · assigned · category · changed · it_reservation · locked · row_moved · quota · network · formula …';

comment on table  public.it_stock_reserve_marks             is '지금 걸린 예약 중 앱이 건 것의 표식(자산번호마다 한 줄) — 영업웹 읽기 창구 reservedVia 용. 시트 예약자와 이름이 다르면 무시. 서버만 씀';
comment on column public.it_stock_reserve_marks.asset_key   is '자산번호 열쇠(기록 표와 같음)';
comment on column public.it_stock_reserve_marks.source      is 'sales(영업웹으로 건 예약) · it(IT 화면으로 건 예약)';
comment on column public.it_stock_reserve_marks.by_name     is '시트 예약자 칸에 쓴 이름';
comment on column public.it_stock_reserve_marks.reserved_on is '시트 예약일에 쓴 한국 날짜';
comment on column public.it_stock_reserve_marks.note        is '메모(100자) — 거래처 이름이 들어갈 수 있음';
comment on column public.it_stock_reserve_marks.sales_id    is '영업 확인서 id';
comment on column public.it_stock_reserve_marks.log_id      is '이 표식을 쓴 기록 줄(기록을 지우면 비움)';

notify pgrst, 'reload schema';


-- ==================================================================
-- 블록 A (2026-12-18) — 예약 표식에 업체명·출고예상일 칸 4개
--   목적: IT 재고 리스트 `예약` 창에서 받는 업체명·출고예상일을 앱 DB 에만 담습니다(구글시트에는 새 칸을 만들지 않음 —
--         시트는 예약자·예약일 두 칸 그대로). 출고예상일은 비워도 됩니다(업체명·예약자만 있으면 예약).
--   칸 4개: client_name(업체명) · due_date(출고예상일 — 비움 가능) · due_by(마지막으로 고친 사람) · due_at(그때).
--   여러 번 실행해도 안전(add column if not exists · 같은 이름 검사가 없을 때만 더함). 기존 칸·검사·색인·트리거·권한은 안 건드립니다.
--   업체명은 고객사 이름 — 오류 글의 줄 값이 로그·화면에 나가지 않게 앱은 오류 code 만 씁니다.
--   이 블록을 실행하기 전에도 앱은 예전처럼(업체명·출고일 없이) 예약을 걸고 풉니다.
-- ==================================================================
alter table public.it_stock_reserve_marks add column if not exists client_name text not null default '';
alter table public.it_stock_reserve_marks add column if not exists due_date    date;
alter table public.it_stock_reserve_marks add column if not exists due_by      text not null default '';
alter table public.it_stock_reserve_marks add column if not exists due_at      timestamptz;

do $$
declare
  w record;
begin
  for w in
    select * from (values
      ('it_stock_reserve_marks_client_len', 'char_length(client_name) <= 60'),
      ('it_stock_reserve_marks_due_range',  'due_date is null or (due_date >= date ''2020-01-01'' and due_date <= date ''2100-01-01'')'),
      ('it_stock_reserve_marks_due_by_len', 'char_length(due_by) <= 50')
    ) as t(cname, expr)
  loop
    if not exists (select 1 from pg_constraint
                    where conrelid = 'public.it_stock_reserve_marks'::regclass and conname = w.cname) then
      execute format('alter table public.it_stock_reserve_marks add constraint %I check (%s)', w.cname, w.expr);
    end if;
  end loop;
end
$$;

comment on column public.it_stock_reserve_marks.client_name is '업체명(60자) — IT 화면 예약 창에서 적음. 빈 값 = 안 적음(영업웹이 건 예약 등). 고객사 이름';
comment on column public.it_stock_reserve_marks.due_date    is '출고예상일(한국 날짜) — 비어 있을 수 있음. 시트 예약일(= 예약을 건 날)과 다른 값';
comment on column public.it_stock_reserve_marks.due_by      is '업체명·출고예상일을 마지막으로 적은 사람 이름(50자)';
comment on column public.it_stock_reserve_marks.due_at      is '업체명·출고예상일을 마지막으로 적은 때';

notify pgrst, 'reload schema';


-- ------------------------------------------------------------------
-- 확인 — 이름·개수만(값 없음). 두 줄 모두 "확인" 이 '맞음' 이면 끝.
--   기대: 기록 표 칸 19 · 검사 19 · 색인 5(기본 열쇠 + 4) · 트리거 0 / 표식 표 칸 14 · 검사 11 · 색인 1 · 트리거 1
--         두 표 모두 RLS 켬 · 정책 0 · anon·authenticated 권한 0
-- ------------------------------------------------------------------
select x.name                                            as "표",
       x.cols                                            as "칸",
       x.checks                                          as "검사",
       x.idx                                             as "색인",
       x.trg                                             as "트리거",
       x.rls                                             as "RLS",
       x.pol                                             as "정책",
       x.grants                                          as "anon·authenticated 권한",
       case when x.cols = x.want_cols and x.checks = x.want_checks and x.idx = x.want_idx and x.trg = x.want_trg
                 and x.rls and x.pol = 0 and x.grants = 0
            then '맞음' else '팀장에게 알려 주세요' end      as "확인"
  from (
    select t.ord, t.name, t.want_cols, t.want_checks, t.want_idx, t.want_trg,
           (select count(*) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped)  as cols,
           (select count(*) from pg_constraint k where k.conrelid = c.oid and k.contype = 'c')                   as checks,
           (select count(*) from pg_index i where i.indrelid = c.oid)                                             as idx,
           (select count(*) from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal)                     as trg,
           c.relrowsecurity                                                                                       as rls,
           (select count(*) from pg_policy p where p.polrelid = c.oid)                                            as pol,
           (select count(*)
              from aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) as e
              join pg_roles ro on ro.oid = e.grantee
             where ro.rolname in ('anon', 'authenticated'))                                                       as grants
      from (values
        (1, 'it_stock_reserve_log',   19, 19, 5, 0),
        (2, 'it_stock_reserve_marks', 14, 11, 1, 1)
      ) as t(ord, name, want_cols, want_checks, want_idx, want_trg)
      join pg_class c on c.oid = to_regclass('public.' || t.name)
  ) as x
 order by x.ord;
