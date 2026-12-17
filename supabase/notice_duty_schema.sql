-- ==================================================================
-- 공지 · 담당 돌아가기(먼지 없애는 날 등) — 표 1개 it_notice_duties (2026-12-17)
--   순서표 59번 = 이 파일 전체.
--
-- 목적(쉬운 말):
--   /notice(공지) 상세의 '🧹 담당 돌아가기' 상자에서 **구역 목록·사람 목록**을 한 번 넣어 두면, 매주 한 칸씩 돌아가는 담당을
--   카톡 글과 화면 팝업에 같이 보여 주는 기능의 **설정**입니다. 공지 하나에 한 줄.
--   이번 주 담당이 누구인지는 여기에 저장하지 않습니다 — 기준 주(base_week)와 날짜로 앱이 그때그때 계산합니다(lib/notice/duty.ts).
--   실제로 카톡에 나간 담당표는 지금처럼 it_notice_sends.message 에 글로 남습니다.
--   언제 보낼지(화요일 08:50 등)도 여기 없습니다 — 지금 있는 예약 it_notice_rules 그대로 씁니다.
--   설계: docs/tasks/2026-12-17-duty-rotation.md (맨 위 OR1~OR14 우선 → §4).
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다.
--    카톡 메신저(outbox)·CS 앱·영업웹·그룹웨어 쪽 Supabase 에서 실행하지 마세요. !!
--
-- 실행 방법: SQL Editor → New query 에 이 파일 전체를 붙여넣고 Run, 한 번. 앱 배포 전·후 아무 때나.
--
-- 실행 전에도 앱이 도나요: 네. 공지(글·예약·지금 보내기)는 지금 그대로이고, 담당 상자만 "SQL 59번 먼저" 띠가 나옵니다(팝업 없음).
-- 실행해도 저절로 나가는 것은 없습니다 — 사람이 화면에서 구역·사람을 넣고 켜야 시작합니다.
--
-- 먼저 있어야 하는 것: 순서표 43번(it_notices 표 — 이 표가 가리킴). 없으면 맨 앞 확인에서 멈춥니다.
--   updated_at 함수 public.set_updated_at() 은 이 파일이 같은 내용으로 다시 만듦(schema.sql 의 것과 글자까지 같음).
--
-- 여러 번 실행해도 안전합니다: create table if not exists / drop trigger if exists / create or replace /
--   검사(check)는 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션 — 틈 없음, 중간에 실패하면 그 블록 전부 원래대로).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 검사·트리거를 같은 이름으로 지우고 바로 다시 만드는 줄과
--   아래 되돌리기 예시 글자 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
-- 맨 앞 확인에서 **아무것도 바꾸기 전에** 쉬운 말로 멈추는 경우: 43번 표가 없음 · 같은 이름이 표가 아닌 것(뷰 등)으로 있음 ·
--   표가 이미 다른 모양(칸·기본 열쇠·연결)으로 있음 · 열쇠·검사 이름이 다른 것에 쓰여 있음.
-- 데이터를 바꾸는 문장 없음(insert·update·delete 없음). 공지 표 셋(it_notices·it_notice_rules·it_notice_sends)은 한 글자도 고치지 않습니다
--   — 공지 표에 칸을 더하지 않고 새 표로 둔 까닭: 공지 표는 **모든 예약이 카톡을 보낼 때 읽는 표**라 거기를 건드리면 다른 예약까지 멈출 수 있음.
--
-- 보안: 공지 표와 같은 모델 — RLS 켜고 정책 없음 + anon·authenticated 권한 회수 → 서버(관리자 키, service_role)로만.
--   정책·뷰·함수(트리거 함수 빼고)를 만들지 않습니다. 열쇠가 uuid 라 번호 시퀀스가 없어 시퀀스 권한 회수는 필요 없습니다.
--   들어가는 것: 구역 이름·할 일 글 · 담당 이름 · 총괄 이름 · 마지막으로 저장한 사람 이름.
--   → **실제 이름·구역은 DB 에만** — 저장소(이 파일·코드·설계 글)에 적지 말 것. 예시는 홍길동.
--   → 서버 로그·오류 문구·응답에는 code 만. 23514·23505 오류의 details("Failing row contains (…)")에는 줄 값이 통째로 들어 있음.
--
-- 앱이 지킬 약속(이 파일이 막지 못하는 코드 쪽 — lib/notice/dutyStore.ts 한 곳만 읽고 씀):
--   · 표 없음 판정은 42P01/PGRST205 **만** → "담당 없음 + SQL 59번 먼저". 권한 오류(42501) 등을 "없음"으로 보지 말 것.
--   · 기본값을 **일부러 안 둔** 칸(빼먹으면 23502): notice_id · zones · people · base_week.
--   · 공지당 하나 — 둘째 insert = 23505(it_notice_duties_pkey). 없는(막 지워진) 공지면 23503(it_notice_duties_notice_id_fkey).
--   · 사람이 저장할 때만 rev + 1, 동시 수정 검사는 rev 조건(.eq('rev', 본 값))으로.
--   · base_week = 월요일 'YYYY-MM-DD'(한국 날짜). 명단을 저장할 때마다 다음 회차가 든 주로 다시 잡음(설계 §3-3).
--   · zones = [{"zone":"…","todo":"…"}] 차례 = 구역 번호. 할 일이 없으면 todo 는 '' 로(칸이 아예 없어도 받음, null 은 거절).
--   · DB 가 **안 보는 것**(앱 검사 몫): 사람·목록 한 칸마다의 글자 수(DB 는 합친 길이만) · 이름 겹침 · 전화/메일/주소(URL) 꼴 ·
--     앞뒤 빈칸 · 구역/사람 칸 밖의 다른 칸 · 시작 시각이 이른 새벽·늦은 밤인지.
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 정말 지워야 할 때 팀장과 확인한 뒤 한 번만.
--   보통은 화면에서 담당 [끔] 이나 앱 스위치(lib/notice/config.ts)로 충분합니다.
--   !! 지우면 구역·사람 목록과 순번 기준이 영구히 사라짐(이미 나간 카톡 기록은 it_notice_sends 에 남음) — 먼저 Table Editor 에서 CSV 로. !!
--   지워도 공지·예약은 그대로 나갑니다(담당표만 빠짐 — 앱은 "담당 없음"으로 봄).
--   drop table if exists public.it_notice_duties;
--   notify pgrst, 'reload schema';
--   (public.set_updated_at() 함수는 다른 표들도 쓰므로 지우지 않습니다.)
-- ==================================================================


-- ------------------------------------------------------------------
-- 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤, 읽기만)
--   (가) 43번: it_notices 표와 기본 열쇠 id(uuid)가 있나
--   (나) it_notice_duties 가 이미 있으면 표인지 · 칸 모양(종류 · not null · 기본값 있음/없음) · 기본 열쇠 · 연결(공지를 지우면 같이)
--   (다) 기본 열쇠 이름이 다른 것에 쓰였나   (라) 아래에서 "지우고 다시 만들" 검사 이름이 검사 아닌 것에 쓰였나
--   처음 실행이면 (나)·(라)는 건너뜀. 다시 실행이면 이 파일이 만든 모양이라 늘 통과(나중에 칸을 더해도 여기 목록의 칸만 봄).
-- ------------------------------------------------------------------
do $$
declare
  bad text;
  rk  "char";
  rel regclass := to_regclass('public.it_notice_duties');
begin
  -- (가) 43번
  if not exists (
       select 1 from pg_constraint c
         join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
        where c.conrelid = to_regclass('public.it_notices') and c.contype = 'p' and c.conkey = array[a.attnum]
          and format_type(a.atttypid, a.atttypmod) = 'uuid') then
    raise exception '공지 표(it_notices)가 아직 없어요 — 순서표 43번(notice_schema.sql 본문)을 먼저 실행한 뒤 59번을 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  -- (나) 이미 있으면 모양
  if rel is not null then
    select c.relkind into rk from pg_class c where c.oid = rel;
    if rk not in ('r', 'p') then
      raise exception 'it_notice_duties 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    select string_agg(
             w.col || coalesce(
               ' (지금: ' || format_type(a.atttypid, a.atttypmod)
                 || case when a.attnotnull then ' not null' else '' end
                 || case when a.atthasdef then ' default' else '' end || ')',
               ' (칸 없음)'),
             ', ' order by w.ord)
      into bad
      from (values
        ( 1, 'notice_id',    'uuid',                     false),
        ( 2, 'enabled',      'boolean',                  true ),
        ( 3, 'start_at',     'text',                     true ),
        ( 4, 'minutes',      'integer',                  true ),
        ( 5, 'zones',        'jsonb',                    false),
        ( 6, 'people',       'text[]',                   false),
        ( 7, 'deep_on',      'boolean',                  true ),
        ( 8, 'deep_minutes', 'integer',                  true ),
        ( 9, 'deep_items',   'text[]',                   true ),
        (10, 'desk_items',   'text[]',                   true ),
        (11, 'lead',         'text',                     true ),
        (12, 'base_week',    'date',                     false),
        (13, 'rev',          'integer',                  true ),
        (14, 'updated_by',   'text',                     true ),
        (15, 'created_at',   'timestamp with time zone', true ),
        (16, 'updated_at',   'timestamp with time zone', true )
      ) as w(ord, col, typ, def)
      left join pg_attribute a
        on a.attrelid = rel and a.attname = w.col and a.attnum > 0 and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or not a.attnotnull                                   -- 이 표의 칸은 전부 not null
        or a.atthasdef <> w.def;

    if bad is not null then
      raise exception '담당 표(it_notice_duties)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    -- 기본 열쇠 = notice_id(공지당 한 줄)
    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'notice_id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = rel and c.contype = 'p' and c.conname = 'it_notice_duties_pkey' and c.conkey = array[a.attnum]) then
      raise exception '담당 표(it_notice_duties)에 기본 열쇠(notice_id — 공지당 한 줄)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    -- 연결 = it_notices(id), 공지를 지우면 같이 지움(on delete cascade)
    if not exists (
         select 1
           from pg_constraint c
           join pg_attribute a  on a.attrelid  = c.conrelid  and a.attname  = 'notice_id' and a.attnum  > 0 and not a.attisdropped
           join pg_attribute fa on fa.attrelid = c.confrelid and fa.attname = 'id'        and fa.attnum > 0 and not fa.attisdropped
          where c.conrelid    = rel
            and c.contype     = 'f'
            and c.confrelid   = to_regclass('public.it_notices')
            and c.conkey      = array[a.attnum]
            and c.confkey     = array[fa.attnum]
            and c.confdeltype = 'c') then
      raise exception '담당 표(it_notice_duties)에 공지로 이어 주는 연결(공지를 지우면 같이)이 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    -- (라) 검사 이름이 검사 아닌 종류로 쓰였으면 멈춤(아래 drop constraint if exists 가 그것을 지우지 않게)
    select string_agg(k.conname, ', ' order by k.conname)
      into bad
      from pg_constraint k
     where k.conrelid = rel
       and k.contype <> 'c'
       and k.conname in (
         'it_notice_duties_start_at_form',
         'it_notice_duties_minutes_range',
         'it_notice_duties_zones_shape',
         'it_notice_duties_people_shape',
         'it_notice_duties_deep_minutes_range',
         'it_notice_duties_items_shape',
         'it_notice_duties_lead_len',
         'it_notice_duties_base_week_monday',
         'it_notice_duties_rev_positive',
         'it_notice_duties_updated_by_len');
    if bad is not null then
      raise exception '담당 표에 검사 이름과 같은 이름의 다른 제약(열쇠·연결 등)이 있어요 — %: 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;
  end if;

  -- (다) 기본 열쇠 이름: 있으면 이 표의 색인이어야 함
  if to_regclass('public.it_notice_duties_pkey') is not null
     and not exists (select 1 from pg_index i
                      where i.indexrelid = to_regclass('public.it_notice_duties_pkey') and i.indrelid = rel) then
    raise exception 'it_notice_duties_pkey 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;
end
$$;


-- ------------------------------------------------------------------
-- 담당 돌아가기 설정 — 공지 하나 = 한 줄. lib/notice/dutyStore.ts 만 읽고 씀.
--   담당 = 사람[(구역 번호 − 기준 주부터 지난 주 수) mod 사람 수] — 매주 사람이 다음 구역으로 한 칸씩(설계 OR3, 계산은 앱).
--   설정일 뿐 기록이 아니라서 공지를 진짜 지우면 같이 지워집니다(cascade — 보낸 기록 표의 restrict 와 일부러 다름).
--   보관(archived_at)은 줄을 지우는 것이 아니라 이 줄도 그대로 남습니다.
-- ------------------------------------------------------------------
create table if not exists public.it_notice_duties (
  notice_id     uuid not null
                constraint it_notice_duties_pkey primary key               -- 공지당 하나(둘째 insert = 23505)
                constraint it_notice_duties_notice_id_fkey
                references public.it_notices(id) on delete cascade,        -- 공지를 진짜 지우면 설정도 같이
  enabled       boolean not null default false,                            -- 담당표·팝업 켬/끔(예약 켬/끔은 it_notice_rules.enabled)
  start_at      text    not null default '09:00',                          -- 시작 시각 'HH:MM' 한국(글·팝업에 적는 값 — 보내는 시각은 it_notice_rules.at_time)
  minutes       integer not null default 15,                               -- 몇 분 동안(5~120)
  zones         jsonb   not null,                                          -- [{"zone":"구역 이름","todo":"할 일"}] 1~12개, 차례 = 구역 번호. 기본값 없음
  people        text[]  not null,                                          -- 사람 이름 1~20명, base_week 주의 차례. 기본값 없음
  deep_on       boolean not null default true,                             -- 매월 마지막 회차를 집중 청소로 할지
  deep_minutes  integer not null default 30,                               -- 집중 청소는 몇 분(5~240)
  deep_items    text[]  not null default '{}',                             -- 집중 청소 때 할 일 0~10개
  desk_items    text[]  not null default '{}',                             -- '먼저 내 자리 5분' 목록 0~10개(처음 값은 앱이 넣음)
  lead          text    not null default '',                               -- 총괄 이름(30자, 비워도 됨)
  base_week     date    not null,                                          -- 기준 주의 월요일(검사). 기본값 없음
  rev           integer not null default 1,                                -- 사람이 저장할 때만 +1 — 동시 수정 검사
  updated_by    text    not null default '',                               -- 마지막으로 저장한 사람(20자)
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()                         -- 트리거가 모든 update 에서 갱신
);


-- ------------------------------------------------------------------
-- 검사 — 이름을 붙여 같은 이름으로 지우고 다시 만듦(한도를 바꾸면 이 파일 맨 끝에 새 블록으로 — 앱 lib/notice/config.ts 와 같이).
-- 글자 수는 char_length(코드포인트 하나 = 1 — 한글 한 글자 = 1).
-- ------------------------------------------------------------------
do $$
begin
  -- 'HH:MM' 두 자리씩(00:00~23:59). '9:00'·'24:00' 은 거절 — it_notice_rules.at_time 과 같은 꼴
  alter table public.it_notice_duties drop constraint if exists it_notice_duties_start_at_form;
  alter table public.it_notice_duties add constraint it_notice_duties_start_at_form
    check (start_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

  alter table public.it_notice_duties drop constraint if exists it_notice_duties_minutes_range;
  alter table public.it_notice_duties add constraint it_notice_duties_minutes_range
    check (minutes between 5 and 120);

  -- 구역 1~12개, 칸마다 zone = 빈칸만은 아닌 한 줄 글 1~20자(꼭), todo = 한 줄 글 0~60자(없어도 됨 — null·숫자는 거절).
  --   함수·서브쿼리 없이 jsonpath 로: "맞는 칸 수 = 전체 칸 수"라 모르는 꼴은 전부 거절 쪽. strict = 배열 속 배열을 저절로 풀어 보지 않음.
  --   like_regex 의 . 은 줄바꿈을 안 받음(카톡 한 줄 글). 전체 4000자 = 모르는 칸이 잔뜩 붙는 것 막기.
  alter table public.it_notice_duties drop constraint if exists it_notice_duties_zones_shape;
  alter table public.it_notice_duties add constraint it_notice_duties_zones_shape
    check (
      case when jsonb_typeof(zones) = 'array' then
        jsonb_array_length(zones) between 1 and 12
        and char_length(zones::text) <= 4000
        and jsonb_array_length(jsonb_path_query_array(zones,
              'strict $[*] ? (@.zone like_regex "^.{1,20}$" && @.zone like_regex "[^[:space:]]")')) = jsonb_array_length(zones)
        and not jsonb_path_exists(zones,
              'strict $[*] ? (@.todo.type() != "string" || !(@.todo like_regex "^.{0,60}$"))')
      else false end
    );

  -- 사람 1~20명, 한 줄 목록, 빈 글자·null 없음. 한 사람 글자 수·이름 겹침은 앱이 봄 — DB 는 합친 길이(400자 = 20명 × 20자)만
  alter table public.it_notice_duties drop constraint if exists it_notice_duties_people_shape;
  alter table public.it_notice_duties add constraint it_notice_duties_people_shape
    check (cardinality(people) between 1 and 20
           and array_ndims(people) = 1
           and array_position(people, null) is null
           and array_position(people, '') is null
           and char_length(array_to_string(people, '')) <= 400);

  alter table public.it_notice_duties drop constraint if exists it_notice_duties_deep_minutes_range;
  alter table public.it_notice_duties add constraint it_notice_duties_deep_minutes_range
    check (deep_minutes between 5 and 240);

  -- 두 목록 다 0~10개, 빈 글자·null 없음(빈 목록은 '{}'). 한 줄 글자 수는 앱이 봄 — DB 는 합친 길이(1000자 = 10개 × 100자)만
  alter table public.it_notice_duties drop constraint if exists it_notice_duties_items_shape;
  alter table public.it_notice_duties add constraint it_notice_duties_items_shape
    check (cardinality(deep_items) <= 10
           and coalesce(array_ndims(deep_items), 1) = 1
           and array_position(deep_items, null) is null
           and array_position(deep_items, '') is null
           and char_length(array_to_string(deep_items, '')) <= 1000
           and cardinality(desk_items) <= 10
           and coalesce(array_ndims(desk_items), 1) = 1
           and array_position(desk_items, null) is null
           and array_position(desk_items, '') is null
           and char_length(array_to_string(desk_items, '')) <= 1000);

  alter table public.it_notice_duties drop constraint if exists it_notice_duties_lead_len;
  alter table public.it_notice_duties add constraint it_notice_duties_lead_len
    check (char_length(lead) <= 30);

  -- 기준 주는 꼭 월요일 — 아니면 "지난 주 수"가 어긋나 담당이 통째로 밀림
  alter table public.it_notice_duties drop constraint if exists it_notice_duties_base_week_monday;
  alter table public.it_notice_duties add constraint it_notice_duties_base_week_monday
    check (isfinite(base_week) and extract(isodow from base_week) = 1);

  alter table public.it_notice_duties drop constraint if exists it_notice_duties_rev_positive;
  alter table public.it_notice_duties add constraint it_notice_duties_rev_positive
    check (rev >= 1);

  alter table public.it_notice_duties drop constraint if exists it_notice_duties_updated_by_len;
  alter table public.it_notice_duties add constraint it_notice_duties_updated_by_len
    check (char_length(updated_by) <= 20);
end
$$;

-- 색인 없음 — 담당이 있는 공지는 몇 개뿐이고, 공지로 찾기·공지 지울 때 찾기는 기본 열쇠(notice_id)가 함.


-- ------------------------------------------------------------------
-- updated_at 자동 갱신(schema.sql 의 것과 내용이 똑같음 — 없을 때를 대비해 다시 만들어 둠)
-- ------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists it_notice_duties_set_updated_at on public.it_notice_duties;
create trigger it_notice_duties_set_updated_at
  before update on public.it_notice_duties
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책 없음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만(공지 표와 같음).
-- service_role 은 공지 표와 같은 범위 — 공지 표는 Supabase 가 새 표에 저절로 준 권한이고, 여기는 글자로 적어 둠(48번부터의 방식, 결과는 같음).
-- ------------------------------------------------------------------
alter table public.it_notice_duties enable row level security;

revoke all on table public.it_notice_duties from anon, authenticated;
grant select, insert, update, delete on table public.it_notice_duties to service_role;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on table  public.it_notice_duties              is '공지 담당 돌아가기 설정 — 공지 하나 = 한 줄. lib/notice/dutyStore.ts 만 읽고 씀. 이번 주 담당은 저장하지 않음(앱이 계산). 공지를 지우면 같이 지워짐. 서버만';
comment on column public.it_notice_duties.enabled      is '담당표·팝업 켬/끔 — 예약이 꺼져 있으면(it_notice_rules.enabled) 켜 두어도 아무것도 안 나감';
comment on column public.it_notice_duties.start_at     is '시작 시각 HH:MM(한국) — 글·팝업에 적는 값. 카톡 보내는 시각은 it_notice_rules.at_time';
comment on column public.it_notice_duties.minutes      is '몇 분 동안(5~120)';
comment on column public.it_notice_duties.zones        is '구역 [{"zone":"이름 1~20자","todo":"할 일 0~60자"}] 1~12개, 차례 = 구역 번호. todo 는 팝업에만(카톡엔 안 넣음)';
comment on column public.it_notice_duties.people       is '사람 이름 1~20명 — base_week 주의 차례(첫 사람 = 첫 구역)';
comment on column public.it_notice_duties.deep_on      is '매월 마지막 회차를 집중 청소로(그 회차 + 7일이 다음 달이면 마지막 — 앱이 계산)';
comment on column public.it_notice_duties.deep_minutes is '집중 청소는 몇 분(5~240)';
comment on column public.it_notice_duties.deep_items   is '집중 청소 때 할 일 0~10개';
comment on column public.it_notice_duties.desk_items   is '먼저 내 자리 5분 목록 0~10개';
comment on column public.it_notice_duties.lead         is '총괄 이름(30자, 비워도 됨)';
comment on column public.it_notice_duties.base_week    is '기준 주의 월요일 — 명단을 저장할 때마다 다음 회차가 든 주로 다시 잡음';
comment on column public.it_notice_duties.rev          is '사람이 저장할 때만 +1 — 동시 수정 검사';

notify pgrst, 'reload schema';


-- ==================================================================
-- 블록 B (2026-12-17) — 돌아가기 켬/끔 칸 rotate · 순서표 62번 = 이 블록만(파일 맨 끝까지)
--   사용자 2026-12-17 "담당자는 매일 그 구역을 담당하는거야" → 공지마다 [늘 같은 장소] / [매주 한 칸씩 돌아가기] 를 고름.
--   rotate = true(기본) → 예전과 같음(매주 한 칸씩) · false → 적은 짝(구역 i ↔ 사람 i) 그대로.
--   이미 저장된 줄은 기본값 true 로 채워져 예전과 똑같이 돎(담당이 바뀌지 않음). 데이터를 바꾸는 문장 없음(insert·update·delete 없음).
--   먼저 있어야 하는 것: 59번(이 파일 1~330줄 — 이 표). 여러 번 실행해도 됨(칸은 if not exists, 검사는 같은 이름으로 지우고 다시 — DO 블록 하나).
--   실행 전에도 앱은 돎 — '늘 같은 장소'로 저장할 때만 "SQL 62번 먼저"(lib/notice/dutyStore.ts 가 42703/PGRST204 + 칸 이름 rotate 로 판단).
--   SQL Editor 가 "위험한 작업" 창을 띄우면: 검사를 같은 이름으로 지우고 바로 다시 만드는 줄과 아래 되돌리기 예시 글자 때문 — 그대로 실행.
--   되돌리기(실행 금지 예시): alter table public.it_notice_duties drop column if exists rotate; notify pgrst, 'reload schema';
--     → 늘 같은 장소로 저장한 담당은 다음 회차부터 매주 돌아가게 됨(검사 it_notice_duties_fixed_pairs 도 칸과 같이 지워짐).
-- ==================================================================
do $$
declare
  rel regclass := to_regclass('public.it_notice_duties');
  bad text;
begin
  if rel is null then
    raise exception '담당 표(it_notice_duties)가 아직 없어요 — 순서표 59번(이 파일 1~330줄)을 먼저 실행한 뒤 62번을 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;
  -- rotate 칸이 이미 다른 모양으로 있으면 멈춤(다시 실행이면 이 블록이 만든 모양이라 통과)
  select format_type(a.atttypid, a.atttypmod)
           || case when a.attnotnull then ' not null' else '' end
           || case when a.atthasdef then ' default' else '' end
    into bad
    from pg_attribute a
   where a.attrelid = rel and a.attname = 'rotate' and a.attnum > 0 and not a.attisdropped;
  if bad is not null and bad <> 'boolean not null default' then
    raise exception '담당 표에 rotate 칸이 이미 다른 모양(%)으로 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;
  -- 검사 이름이 검사 아닌 것(열쇠·연결)으로 쓰였으면 멈춤(아래 drop constraint if exists 가 그것을 지우지 않게)
  if exists (select 1 from pg_constraint k
              where k.conrelid = rel and k.conname = 'it_notice_duties_fixed_pairs' and k.contype <> 'c') then
    raise exception '담당 표에 it_notice_duties_fixed_pairs 라는 다른 제약이 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- 기본값 true = 이미 저장된 줄은 예전처럼 매주 돎(상수 기본값이라 표를 다시 쓰지 않음)
  alter table public.it_notice_duties add column if not exists rotate boolean not null default true;

  -- 늘 같은 장소(false)면 구역 수 = 사람 수(줄마다 짝 — 앱 cleanDuty 'pairs' 와 같은 규칙). 돌아가면(true) 안 봄
  alter table public.it_notice_duties drop constraint if exists it_notice_duties_fixed_pairs;
  alter table public.it_notice_duties add constraint it_notice_duties_fixed_pairs
    check (rotate or (jsonb_typeof(zones) = 'array' and cardinality(people) = jsonb_array_length(zones)));
end
$$;

comment on column public.it_notice_duties.rotate is 'true = 매주 한 칸씩 돌아감(기본) · false = 늘 같은 장소(구역 i ↔ 사람 i 짝 그대로, 구역 수 = 사람 수)';

notify pgrst, 'reload schema';
