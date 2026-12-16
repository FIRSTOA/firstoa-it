-- ==================================================================
-- 고객 환경 파악 — 표 2개 it_customer_env · it_customer_env_history (2026-12-16)
--   순서표 52번 = 이 파일 전체.
--
-- 목적(쉬운 말):
--   /customer-env(매출증대 › 고객 환경 파악)에서 업체마다 관리영역 6개(PC·노트북 / 네트워크 / 저장·백업·복구 / 계정·권한 /
--   보안·업데이트 / 소프트웨어)를 점검한 내용을 남기는 우리 기록입니다.
--     it_customer_env          업체 하나 × 영역 하나 = 한 줄. 질문 답 · 확인 내용 · 점검일·점검자 · 장비(프로그램)와 사진 목록 · 상태.
--     it_customer_env_history  저장 한 번 = 한 줄(누가 · 언제 · 무엇이 바뀌었나 · 상태를 바꾼 까닭). 더하기만 함.
--   업체 열쇠(company_key)는 IT 운영 보고서(it_ops_reports.company_key)와 같은 글자라 나중에 보고서·분석에서 그대로 이어 볼 수 있습니다.
--   고객사 표는 새로 만들지 않습니다(업체 목록은 works 임대리스트를 읽기만). 소프트웨어 계약 표도 읽기만 하고 건드리지 않습니다.
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다.
--    그룹웨어·영업웹·CS 앱·카톡 메신저 쪽 Supabase 에서 실행하지 마세요. !!
--
-- 실행 방법: SQL Editor → New query 에 이 파일 전체를 붙여넣고 Run, 한 번.
--
-- 실행 전에도 앱이 도나요: 네. 고객 환경 파악 화면만 "SQL 52번 먼저" 띠가 나오고 저장이 막힙니다(써 보기는 됨). 다른 화면은 그대로.
--
-- 먼저 있어야 하는 것: 없음(다른 표를 가리키지 않음).
-- 사진 파일은 이 SQL 이 만들지 않습니다 — 첫 사진을 저장할 때 앱이 **비공개** 저장소 customer-env-photos 를 만듭니다(공개로 바뀌어 있으면 올리지 않음).
--
-- 여러 번 실행해도 안전합니다: create table if not exists / create index if not exists / create or replace /
--   검사(check)·트리거는 같은 이름으로 지우고 바로 다시 만듦.
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면 그 줄과 아래 되돌리기 예시 글자 때문입니다 —
--   표·데이터는 지우지 않으니 그대로 실행하세요.
-- 데이터를 바꾸는 문장 없음(insert·update·delete 없음). 기존 표는 건드리지 않습니다.
--
-- 보안: 다른 it_* 대장과 같은 모델 — RLS 켜고 정책 없음 + anon·authenticated 권한 회수 → 서버(관리자 키, service_role)로만.
--   들어가는 것: 업체명·업체 열쇠·점검 답·담당자가 쓴 글·장비 제조사/모델·사람 이름·사진 경로(업체명이 안 드러나는 글자).
--   **안 들어가는 것**: 라이선스 키·시리얼 번호·비밀번호(앱이 그렇게 보이는 글자를 저장 전에 돌려보냄) · 연락처 · 거래처 코드.
--   → 서버 로그·오류 문구에 값을 넣지 말 것(code 만).
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 정말 지워야 할 때 팀장과 확인한 뒤 한 번만.
--   !! 지우면 점검 기록·수정 이력이 영구히 사라짐 — 먼저 Table Editor 에서 CSV 로 내보내 두세요. 사진 파일은 Storage 에 따로 남음. !!
--   drop table if exists public.it_customer_env_history;
--   drop table if exists public.it_customer_env;
--   notify pgrst, 'reload schema';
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
  foreach t in array array['it_customer_env', 'it_customer_env_history'] loop
    rk := null;
    select c.relkind into rk from pg_class c where c.oid = to_regclass('public.' || t);
    if rk is not null and rk not in ('r', 'p') then
      raise exception '% 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', t;
    end if;
  end loop;

  select string_agg(w.tbl || '.' || w.col || coalesce(' (지금: ' || format_type(a.atttypid, a.atttypmod) || ')', ' (칸 없음)'), ', ' order by w.tbl, w.col)
    into bad
    from (values
      ('it_customer_env',         'id',              'uuid'),
      ('it_customer_env',         'company_key',     'text'),
      ('it_customer_env',         'company_name',    'text'),
      ('it_customer_env',         'area',            'text'),
      ('it_customer_env',         'answers',         'jsonb'),
      ('it_customer_env',         'content',         'text'),
      ('it_customer_env',         'checked_on',      'date'),
      ('it_customer_env',         'checker',         'text'),
      ('it_customer_env',         'devices',         'jsonb'),
      ('it_customer_env',         'auto_status',     'text'),
      ('it_customer_env',         'override_status', 'text'),
      ('it_customer_env',         'override_reason', 'text'),
      ('it_customer_env',         'override_by',     'text'),
      ('it_customer_env',         'override_at',     'timestamp with time zone'),
      ('it_customer_env',         'status',          'text'),
      ('it_customer_env',         'checked',         'boolean'),
      ('it_customer_env',         'rev',             'integer'),
      ('it_customer_env',         'created_by',      'text'),
      ('it_customer_env',         'updated_by',      'text'),
      ('it_customer_env',         'created_at',      'timestamp with time zone'),
      ('it_customer_env',         'updated_at',      'timestamp with time zone'),
      ('it_customer_env_history', 'id',              'uuid'),
      ('it_customer_env_history', 'company_key',     'text'),
      ('it_customer_env_history', 'area',            'text'),
      ('it_customer_env_history', 'rev',             'integer'),
      ('it_customer_env_history', 'by_name',         'text'),
      ('it_customer_env_history', 'changes',         'jsonb'),
      ('it_customer_env_history', 'reason',          'text'),
      ('it_customer_env_history', 'at',              'timestamp with time zone')
    ) as w(tbl, col, typ)
    left join pg_attribute a
      on a.attrelid = to_regclass('public.' || w.tbl) and a.attname = w.col and a.attnum > 0 and not a.attisdropped
   where to_regclass('public.' || w.tbl) is not null
     and (a.attname is null or format_type(a.atttypid, a.atttypmod) <> w.typ);

  if bad is not null then
    raise exception '고객 환경 파악 표가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;

  -- 겹침 막기(업체 + 영역 유일)가 빠진 표면 같은 업체·같은 영역이 소리 없이 두 줄
  if to_regclass('public.it_customer_env') is not null
     and not exists (select 1 from pg_constraint c
                      where c.conrelid = to_regclass('public.it_customer_env')
                        and c.contype = 'u' and c.conname = 'it_customer_env_company_area_key') then
    raise exception 'it_customer_env 표에 겹침 막기 it_customer_env_company_area_key(company_key, area)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;
end
$$;


-- ------------------------------------------------------------------
-- ① 점검 — 업체 하나 × 영역 하나 = 한 줄. 진짜 삭제 없음.
-- ------------------------------------------------------------------
create table if not exists public.it_customer_env (
  id               uuid not null default gen_random_uuid()
                   constraint it_customer_env_pkey primary key,
  company_key      text not null,                      -- 업체 열쇠(lib/opsReport/company.ts nameCore — IT 운영 보고서와 같음)
  company_name     text not null default '',           -- 보이는 업체명
  area             text not null,                      -- pc · network · backup · account · security · software
  answers          jsonb not null default '{}'::jsonb, -- 질문 id → ok 정상 · bad 문제 있음 · unknown 확인 못함(답 없는 질문은 칸이 없음)
  content          text not null default '',           -- 확인 내용(담당자 글 — 비우면 화면이 답으로 만든 글을 보임)
  checked_on       date,                               -- 점검일
  checker          text not null default '',           -- 점검자
  devices          jsonb not null default '[]'::jsonb, -- 장비(프로그램) 목록 — 제조사·모델·비고·라이선스 형태·수량·만료일·사진 경로와 설명
  auto_status      text not null default 'none',       -- 자동 판정
  override_status  text,                               -- 담당자가 바꾼 상태(null = 자동 판정 그대로)
  override_reason  text not null default '',           -- 바꾼 까닭
  override_by      text not null default '',           -- 바꾼 사람
  override_at      timestamptz,                        -- 바꾼 때
  status           text not null default 'none',       -- 보이는 상태: good 양호 · watch 주의 · action 조치 필요 · none 미점검
  checked          boolean not null default false,     -- 실제로 확인한 영역인가(점검 완료 수에 셈)
  rev              integer not null default 0,         -- 저장 번호(동시 수정 확인)
  created_by       text not null default '',
  updated_by       text not null default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint it_customer_env_company_area_key unique (company_key, area)
);


-- ------------------------------------------------------------------
-- ② 수정 이력 — 저장 한 번 = 한 줄. 앱은 더하기만 함.
-- ------------------------------------------------------------------
create table if not exists public.it_customer_env_history (
  id           uuid not null default gen_random_uuid()
               constraint it_customer_env_history_pkey primary key,
  company_key  text not null,
  area         text not null,
  rev          integer not null default 0,             -- 그 저장 뒤의 저장 번호
  by_name      text not null default '',               -- 고친 사람
  changes      jsonb not null default '[]'::jsonb,     -- 바뀐 내용 글 줄들
  reason       text not null default '',               -- 상태를 바꾼 까닭(상태를 바꿨을 때만)
  at           timestamptz not null default now()
);


-- ------------------------------------------------------------------
-- 검사 — 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션)
-- ------------------------------------------------------------------
do $$
begin
  alter table public.it_customer_env drop constraint if exists it_customer_env_company_len;
  alter table public.it_customer_env add constraint it_customer_env_company_len
    check (char_length(company_key) between 1 and 80 and char_length(company_name) <= 120);

  alter table public.it_customer_env drop constraint if exists it_customer_env_area_values;
  alter table public.it_customer_env add constraint it_customer_env_area_values
    check (area in ('pc', 'network', 'backup', 'account', 'security', 'software'));

  alter table public.it_customer_env drop constraint if exists it_customer_env_status_values;
  alter table public.it_customer_env add constraint it_customer_env_status_values
    check (status in ('good', 'watch', 'action', 'none')
           and auto_status in ('good', 'watch', 'action', 'none')
           and (override_status is null or override_status in ('good', 'watch', 'action', 'none')));

  -- 담당자가 상태를 바꿨으면 누가·언제·왜가 반드시 있어야 함
  alter table public.it_customer_env drop constraint if exists it_customer_env_override_full;
  alter table public.it_customer_env add constraint it_customer_env_override_full
    check (override_status is null or (override_reason <> '' and override_by <> '' and override_at is not null));

  alter table public.it_customer_env drop constraint if exists it_customer_env_shapes;
  alter table public.it_customer_env add constraint it_customer_env_shapes
    check (jsonb_typeof(answers) = 'object' and char_length(answers::text) <= 4000
           and jsonb_typeof(devices) = 'array' and char_length(devices::text) <= 200000);

  alter table public.it_customer_env drop constraint if exists it_customer_env_lengths;
  alter table public.it_customer_env add constraint it_customer_env_lengths
    check (char_length(content) <= 500 and char_length(checker) <= 50 and char_length(override_reason) <= 500
           and char_length(override_by) <= 50 and char_length(created_by) <= 50 and char_length(updated_by) <= 50 and rev >= 0);

  alter table public.it_customer_env_history drop constraint if exists it_customer_env_history_shapes;
  alter table public.it_customer_env_history add constraint it_customer_env_history_shapes
    check (char_length(company_key) between 1 and 80
           and area in ('pc', 'network', 'backup', 'account', 'security', 'software')
           and jsonb_typeof(changes) = 'array' and char_length(changes::text) <= 40000
           and char_length(by_name) <= 50 and char_length(reason) <= 500 and rev >= 0);
end
$$;


-- 이력은 업체·영역의 새것부터 읽음(점검 표는 겹침 막기 열쇠가 업체부터라 따로 색인 없음)
create index if not exists it_customer_env_history_company_idx
  on public.it_customer_env_history (company_key, area, at desc);


-- ------------------------------------------------------------------
-- updated_at 자동 갱신(schema.sql 의 것과 내용이 똑같음)
-- ------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists it_customer_env_set_updated_at on public.it_customer_env;
create trigger it_customer_env_set_updated_at
  before update on public.it_customer_env
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책 없음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만
-- ------------------------------------------------------------------
alter table public.it_customer_env         enable row level security;
alter table public.it_customer_env_history enable row level security;

revoke all on table public.it_customer_env, public.it_customer_env_history from anon, authenticated;
grant select, insert, update on table public.it_customer_env to service_role;
grant select, insert on table public.it_customer_env_history to service_role;


comment on table  public.it_customer_env             is '고객 환경 파악 — 업체 하나 × 관리영역 하나 = 한 줄. lib/customerEnv/store.ts 만 읽고 씀. 서버만';
comment on column public.it_customer_env.company_key is '업체 열쇠 — lib/opsReport/company.ts nameCore(it_ops_reports.company_key 와 같음). 바꾸면 저장된 점검과 끊김';
comment on column public.it_customer_env.answers     is '질문 id → ok · bad · unknown. 답 없는 질문은 칸이 없음(정상으로 치지 않음)';
comment on column public.it_customer_env.devices     is '장비(프로그램) 목록 + 사진 경로·설명. 라이선스 키·시리얼은 넣지 않음';
comment on column public.it_customer_env.checked     is '실제로 확인한 영역(점검 완료 수)';
comment on table  public.it_customer_env_history     is '고객 환경 파악 — 저장 한 번 = 한 줄(누가·언제·바뀐 내용·상태를 바꾼 까닭). 더하기만. 서버만';

notify pgrst, 'reload schema';
