-- ==================================================================
-- IT 운영 보고서 — 표 2개 it_ops_reports · it_ops_report_runs (2026-12-16)
--   순서표 49번 = 이 파일의 블록 A(맨 끝 "-- 블록 B (2026-12-16)" 머리 줄 **앞까지**).
--   순서표 50번 = 블록 B(매월 1일 자동 초안 예약) — **예약을 켤 때만. 지금은 실행하지 마세요**(사용자 지시 2026-12-16). · 순서표 55번 = 블록 C(업체 등록·전송 상태) · 순서표 60번 = 블록 D(업체 지우기 권한) · 순서표 63번 = 맨 끝 블록 E(보정 저장 칸 늘리기).
--
-- 목적(쉬운 말):
--   /ops-report(ITAS › IT 운영 보고서)에서 ITAS 접수·처리 데이터로 업체별 월간·연간 IT 운영 보고서를 만들고,
--   담당자가 고친 글과 상태(초안·검토 완료·확정)를 남기는 우리 기록입니다.
--     it_ops_reports      업체 하나 × 기간 하나 = 한 줄. 같은 업체·같은 기간은 유일(두 번 만들어도 한 줄).
--                         auto = 자동 집계 사본(접수·완료·진행 건수 등 숫자) · manual = 담당자가 쓴 칸. 두 칸이 달라 서로 안 지움.
--     it_ops_report_runs  초안 만들기 한 번(사람 단추·매월 자동) = 한 줄 — 결과 숫자·실패 code. 한 번에 하나만(running 유일 색인).
--   ITAS 표(it_itas_tickets·it_itas_work)·고객사 데이터는 읽기만 하고 이 파일은 그 표들을 건드리지 않습니다.
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다.
--    그룹웨어·영업웹·CS 앱·카톡 메신저 쪽 Supabase 에서 실행하지 마세요. !!
--
-- 실행 방법(49번): SQL Editor → New query 에 **블록 A 만**(맨 끝 "-- 블록 B (2026-12-16)" 줄 **앞까지**) 붙여넣고 Run, 한 번.
--   파일 전체를 붙여넣으면 블록 B(50번 — 매월 자동 예약)까지 같이 등록됩니다. 그렇게 했다면 블록 B 끝의 "끄기 예시"(cron.unschedule)로 지우세요.
--
-- 실행 전에도 앱이 도나요: 네.
--   · IT 운영 보고서 화면은 표가 없으면 "SQL 49번 먼저" 띠를 보이고 미리보기(지금 데이터로 계산)만 보여 줍니다 — 저장·초안 만들기만 막힘.
--   · 다른 화면(ITAS 포함)은 이 표들을 모릅니다 — 그대로입니다.
--
-- 먼저 있어야 하는 것: 없음 — 두 표는 다른 표를 가리키지 않음(ITAS 표와 연결 없음 — 업체 열쇠는 글자).
--   updated_at 함수 public.set_updated_at() 은 이 파일이 같은 내용으로 다시 만듦(schema.sql·ai_subscription_schema.sql 과 글자까지 같은 함수).
--
-- 여러 번 실행해도 안전합니다: create table if not exists / create index if not exists / drop trigger if exists /
--   create or replace / 검사(check)는 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 검사·트리거를 같은 이름으로 지우고 바로 다시 만드는 줄과
--   아래 되돌리기 예시 글자 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
-- 맨 앞 확인에서 **아무것도 바꾸기 전에** 쉬운 말로 멈추는 경우: 두 이름이 표가 아닌 것으로 있음 · 표가 이미 다른 모양으로 있음 ·
--   색인·열쇠 이름이 다른 것에 쓰여 있음 · 검사 이름이 검사 아닌 것에 쓰여 있음.
-- 데이터를 바꾸는 문장 없음(insert·update·delete 없음). 기존 표는 건드리지 않습니다.
-- 표 이름 상수(lib/supabase/server.ts OPS_REPORTS_TABLE · OPS_REPORT_RUNS_TABLE)는 개발실이 더함.
--
-- 보안: 다른 it_* 대장과 같은 모델 — RLS 켜고 정책 없음 + anon·authenticated 권한 회수 → 서버(관리자 키, service_role)로만.
--   들어가는 것: 업체명·업체 열쇠·기간·접수 건수·접수 요약(전화 꼴은 가져올 때 이미 가림)·모델·자산번호·담당자가 쓴 글·사람 이름.
--   **안 들어가는 것**: 연락처·주소·거래처 코드·비밀값.
--   → 서버 로그·오류 문구·응답에 값을 넣지 말 것(code·건수만). 23505·23514 오류 details 에는 줄 값이 통째로 있음.
--
-- 앱이 지킬 약속(읽고 쓰기는 lib/opsReport/store.ts 한 곳):
--   · 표 없음 판정은 42P01/PGRST205 **만** → "SQL 49번 먼저".
--   · 업체 열쇠(company_key)는 lib/opsReport/company.ts companyKeyOf 결과 — 이 함수를 바꾸면 저장된 보고서와 끊김.
--   · 자동 집계(auto·auto_at·company_name)는 status = 'draft' 일 때만 씀(사람이 상세에서 누른 다시 하기만 'reviewed' 도). 'final' 은 절대 안 씀.
--   · 사람 수정(manual·status)은 rev 조건 + rev+1(사람만 올림). 진짜 삭제 없음.
--   · 초안 만들기는 runs 에 'running' 한 줄을 먼저 넣고 시작 — 23505(it_ops_report_runs_one_running) = "다른 만들기가 도는 중".
--     15분 넘은 running 은 앱이 failed('stale')로 바꿈.
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 정말 지워야 할 때 팀장과 확인한 뒤 한 번만.
--   50번(블록 B)을 실행했다면 **먼저** 블록 B 끝의 끄기 예시(cron.unschedule('it-ops-report-draft')).
--   !! 지우면 영구히 사라짐: 담당자가 쓴 결론·의견·계획 · 검토·확정 기록. 숫자(auto)는 ITAS 에서 다시 계산할 수 있지만 사람이 쓴 글은 못 되살림.
--      데이터가 있으면 먼저 Table Editor 에서 CSV 로 내보내 두세요(업체명이 들어 있으니 다 쓴 뒤 지우세요). !!
--   drop table if exists public.it_ops_report_runs;
--   drop table if exists public.it_ops_reports;
--   notify pgrst, 'reload schema';
-- ==================================================================


-- ------------------------------------------------------------------
-- 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤, 읽기만)
--   (가) 두 이름이 표가 아닌 것(뷰 등)으로 있나
--   (나) 표가 이미 있으면 칸 모양(종류 · not null · 기본값 있음/없음) · 기본 열쇠 · 겹침 막기(업체+기간 유일)
--   (다) 색인·열쇠 이름이 다른 것에 쓰였나
--   (라) 아래에서 지우고 다시 만들 검사 이름이 검사 아닌 것에 쓰였나
-- ------------------------------------------------------------------
do $$
declare
  bad text;
  t   text;
  rk  "char";
  r   record;
begin
  -- (가)
  foreach t in array array['it_ops_reports', 'it_ops_report_runs'] loop
    rk := null;
    select c.relkind into rk from pg_class c where c.oid = to_regclass('public.' || t);
    if rk is not null and rk not in ('r', 'p') then
      raise exception '% 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', t;
    end if;
  end loop;

  -- (나-1) 칸 모양 — 있는 표만
  select string_agg(
           w.tbl || '.' || w.col || coalesce(
             ' (지금: ' || format_type(a.atttypid, a.atttypmod)
               || case when a.attnotnull then ' not null' else '' end
               || case when a.atthasdef then ' default' else '' end || ')',
             ' (칸 없음)'),
           ', ' order by w.tbl, w.ord)
    into bad
    from (values
      ('it_ops_reports',      1, 'id',            'uuid',                     true,  true ),
      ('it_ops_reports',      2, 'company_key',   'text',                     true,  false),
      ('it_ops_reports',      3, 'company_name',  'text',                     true,  true ),
      ('it_ops_reports',      4, 'period',        'text',                     true,  false),
      ('it_ops_reports',      5, 'status',        'text',                     true,  true ),
      ('it_ops_reports',      6, 'auto',          'jsonb',                    false, false),
      ('it_ops_reports',      7, 'auto_at',       'timestamp with time zone', false, false),
      ('it_ops_reports',      8, 'manual',        'jsonb',                    true,  true ),
      ('it_ops_reports',      9, 'rev',           'integer',                  true,  true ),
      ('it_ops_reports',     10, 'created_via',   'text',                     true,  true ),
      ('it_ops_reports',     11, 'created_by',    'text',                     true,  true ),
      ('it_ops_reports',     12, 'updated_by',    'text',                     true,  true ),
      ('it_ops_reports',     13, 'reviewed_by',   'text',                     true,  true ),
      ('it_ops_reports',     14, 'reviewed_at',   'timestamp with time zone', false, false),
      ('it_ops_reports',     15, 'finalized_by',  'text',                     true,  true ),
      ('it_ops_reports',     16, 'finalized_at',  'timestamp with time zone', false, false),
      ('it_ops_reports',     17, 'created_at',    'timestamp with time zone', true,  true ),
      ('it_ops_reports',     18, 'updated_at',    'timestamp with time zone', true,  true ),
      ('it_ops_report_runs',  1, 'id',            'uuid',                     true,  true ),
      ('it_ops_report_runs',  2, 'period',        'text',                     true,  false),
      ('it_ops_report_runs',  3, 'trigger_kind',  'text',                     true,  false),
      ('it_ops_report_runs',  4, 'state',         'text',                     true,  false),
      ('it_ops_report_runs',  5, 'counts',        'jsonb',                    true,  true ),
      ('it_ops_report_runs',  6, 'error_code',    'text',                     true,  true ),
      ('it_ops_report_runs',  7, 'error_codes',   'text[]',                   true,  true ),
      ('it_ops_report_runs',  8, 'by_name',       'text',                     true,  true ),
      ('it_ops_report_runs',  9, 'started_at',    'timestamp with time zone', true,  true ),
      ('it_ops_report_runs', 10, 'finished_at',   'timestamp with time zone', false, false)
    ) as w(tbl, ord, col, typ, nn, def)
    left join pg_attribute a
      on a.attrelid = to_regclass('public.' || w.tbl)
     and a.attname = w.col
     and a.attnum > 0
     and not a.attisdropped
   where to_regclass('public.' || w.tbl) is not null
     and (a.attname is null
          or format_type(a.atttypid, a.atttypmod) <> w.typ
          or a.attnotnull <> w.nn
          or a.atthasdef  <> w.def);

  if bad is not null then
    raise exception 'IT 운영 보고서 표가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;

  -- (나-2) 기본 열쇠 = id · id
  for r in
    select * from (values
      ('it_ops_reports',     'it_ops_reports_pkey'),
      ('it_ops_report_runs', 'it_ops_report_runs_pkey')
    ) as v(tbl, con)
  loop
    if to_regclass('public.' || r.tbl) is not null
       and not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = to_regclass('public.' || r.tbl) and c.contype = 'p'
            and c.conname = r.con and c.conkey = array[a.attnum]) then
      raise exception 'IT 운영 보고서 표 %에 기본 열쇠 %(id)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', r.tbl, r.con;
    end if;
  end loop;

  -- (나-3) 겹침 막기 = (company_key, period) 두 칸 유일 — 빠지면 같은 업체·같은 달 보고서가 소리 없이 두 줄
  if to_regclass('public.it_ops_reports') is not null
     and not exists (
       select 1
         from pg_constraint c
         join pg_attribute a1 on a1.attrelid = c.conrelid and a1.attname = 'company_key' and a1.attnum > 0 and not a1.attisdropped
         join pg_attribute a2 on a2.attrelid = c.conrelid and a2.attname = 'period'      and a2.attnum > 0 and not a2.attisdropped
        where c.conrelid = to_regclass('public.it_ops_reports')
          and c.contype  = 'u'
          and c.conname  = 'it_ops_reports_company_period_key'
          and c.conkey   = array[a1.attnum, a2.attnum]) then
    raise exception 'IT 운영 보고서 표 it_ops_reports 에 겹침 막기 it_ops_reports_company_period_key(company_key, period)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (다) 색인·열쇠 이름
  for r in
    select * from (values
      ('it_ops_reports_pkey',                'it_ops_reports'),
      ('it_ops_reports_company_period_key',  'it_ops_reports'),
      ('it_ops_reports_period_idx',          'it_ops_reports'),
      ('it_ops_report_runs_pkey',            'it_ops_report_runs'),
      ('it_ops_report_runs_one_running',     'it_ops_report_runs'),
      ('it_ops_report_runs_started_idx',     'it_ops_report_runs')
    ) as v(name, tbl)
  loop
    if to_regclass('public.' || r.name) is not null
       and not exists (select 1 from pg_index i
                        where i.indexrelid = to_regclass('public.' || r.name)
                          and i.indrelid   = to_regclass('public.' || r.tbl)) then
      raise exception '% 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', r.name;
    end if;
  end loop;

  -- (다-2) "한 번에 하나만" 색인이 이미 있으면 유일·조건(state = 'running')이어야 함 — 아니면 초안 만들기가 겹쳐 돔
  if to_regclass('public.it_ops_report_runs_one_running') is not null
     and not exists (select 1 from pg_index i
                      where i.indexrelid = to_regclass('public.it_ops_report_runs_one_running')
                        and i.indisunique
                        and i.indpred is not null) then
    raise exception 'it_ops_report_runs_one_running 색인이 유일·조건 색인이 아니에요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (라) 검사 이름이 검사 아닌 종류로 쓰였으면 멈춤
  select string_agg(k.conname, ', ' order by k.conname)
    into bad
    from pg_constraint k
   where k.conrelid in (select x.rel
                          from (values (to_regclass('public.it_ops_reports')),
                                       (to_regclass('public.it_ops_report_runs'))) as x(rel)
                         where x.rel is not null)
     and k.contype <> 'c'
     and k.conname in (
       'it_ops_reports_company_key_len',
       'it_ops_reports_company_name_len',
       'it_ops_reports_period_form',
       'it_ops_reports_status_values',
       'it_ops_reports_auto_shape',
       'it_ops_reports_manual_shape',
       'it_ops_reports_rev_range',
       'it_ops_reports_created_via_values',
       'it_ops_reports_by_len',
       'it_ops_report_runs_period_form',
       'it_ops_report_runs_trigger_values',
       'it_ops_report_runs_state_values',
       'it_ops_report_runs_counts_shape',
       'it_ops_report_runs_error_code_form',
       'it_ops_report_runs_error_codes_form',
       'it_ops_report_runs_by_len');

  if bad is not null then
    raise exception 'IT 운영 보고서 표에 검사 이름과 같은 이름의 다른 제약이 있어요 — %: 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;
end
$$;


-- ------------------------------------------------------------------
-- ① 보고서 — 업체 하나 × 기간 하나 = 한 줄. 진짜 삭제 없음.
-- ------------------------------------------------------------------
create table if not exists public.it_ops_reports (
  id             uuid not null default gen_random_uuid()
                 constraint it_ops_reports_pkey primary key,
  company_key    text not null,                      -- 업체 열쇠(company.ts companyKeyOf — 상호 정리 글자, 80자). 기본값 없음
  company_name   text not null default '',           -- 보이는 업체명(120자 — 자동 집계 때 새로)
  period         text not null,                      -- 'YYYY-MM'(월간) 또는 'YYYY'(연간). 기본값 없음
  status         text not null default 'draft',      -- draft 초안 · reviewed 검토 완료 · final 확정
  auto           jsonb,                              -- 자동 집계 사본(lib/opsReport/types.ts OpsAuto — 숫자·접수 요약). null = 아직 없음
  auto_at        timestamptz,                        -- 자동 집계한 때
  manual         jsonb not null default '{}'::jsonb, -- 담당자가 쓴 칸(OpsManual — 결론·영역 의견·성과·관리 필요·계획·자산 메모)
  rev            integer not null default 0,         -- 사람 수정 번호(사람이 저장·상태를 바꿀 때만 +1 — 동시 수정 확인)
  created_via    text not null default 'manual',     -- manual 사람 단추 · cron 매월 자동
  created_by     text not null default '',           -- 처음 만든 사람(이름 50자 — 자동은 '자동')
  updated_by     text not null default '',           -- 마지막으로 고친 사람
  reviewed_by    text not null default '',           -- 검토 완료로 바꾼 사람
  reviewed_at    timestamptz,
  finalized_by   text not null default '',           -- 확정한 사람
  finalized_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(), -- 트리거가 모든 update 에서 갱신
  constraint it_ops_reports_company_period_key unique (company_key, period)
);


-- ------------------------------------------------------------------
-- ② 초안 만들기 기록 — 한 번 = 한 줄(숫자·실패 code 만 — 업체명·글 없음).
-- ------------------------------------------------------------------
create table if not exists public.it_ops_report_runs (
  id             uuid not null default gen_random_uuid()
                 constraint it_ops_report_runs_pkey primary key,
  period         text not null,                      -- 대상 기간. 기본값 없음
  trigger_kind   text not null,                      -- manual 사람 단추 · cron 매월 자동. 기본값 없음
  state          text not null,                      -- running · ok · partial(일부 실패) · failed · switch_off(자동 스위치 꺼짐 — 기록만). 기본값 없음
  counts         jsonb not null default '{}'::jsonb, -- 만든·새로 고친·그대로 둔·실패 **숫자만**
  error_code     text not null default '',           -- 첫 실패 code(소문자·숫자·밑줄)
  error_codes    text[] not null default '{}',       -- 실패 code 들(10개까지)
  by_name        text not null default '',           -- 누른 사람(자동은 '자동')
  started_at     timestamptz not null default now(),
  finished_at    timestamptz
);


-- ------------------------------------------------------------------
-- 검사 — 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션). 글자 수는 char_length(한글 한 글자 = 1).
-- ------------------------------------------------------------------
do $$
begin
  -- ① 보고서 ----------------------------------------------------------
  alter table public.it_ops_reports drop constraint if exists it_ops_reports_company_key_len;
  alter table public.it_ops_reports add constraint it_ops_reports_company_key_len
    check (char_length(company_key) between 1 and 80);

  alter table public.it_ops_reports drop constraint if exists it_ops_reports_company_name_len;
  alter table public.it_ops_reports add constraint it_ops_reports_company_name_len
    check (char_length(company_name) <= 120);

  -- 'YYYY-MM'(달은 01~12) 또는 'YYYY'
  alter table public.it_ops_reports drop constraint if exists it_ops_reports_period_form;
  alter table public.it_ops_reports add constraint it_ops_reports_period_form
    check (period ~ '^[0-9]{4}(-(0[1-9]|1[0-2]))?$');

  alter table public.it_ops_reports drop constraint if exists it_ops_reports_status_values;
  alter table public.it_ops_reports add constraint it_ops_reports_status_values
    check (status in ('draft', 'reviewed', 'final'));

  -- 객체만, 통째로 20만 자까지(접수 줄은 앱이 80줄로 자름)
  alter table public.it_ops_reports drop constraint if exists it_ops_reports_auto_shape;
  alter table public.it_ops_reports add constraint it_ops_reports_auto_shape
    check (auto is null or (jsonb_typeof(auto) = 'object' and char_length(auto::text) <= 200000));

  -- 객체만, 4만 자까지(앱 한도: 긴 글 2000자 × 5 + 영역 의견 300자 × 7)
  alter table public.it_ops_reports drop constraint if exists it_ops_reports_manual_shape;
  alter table public.it_ops_reports add constraint it_ops_reports_manual_shape
    check (jsonb_typeof(manual) = 'object' and char_length(manual::text) <= 40000);

  alter table public.it_ops_reports drop constraint if exists it_ops_reports_rev_range;
  alter table public.it_ops_reports add constraint it_ops_reports_rev_range
    check (rev >= 0);

  alter table public.it_ops_reports drop constraint if exists it_ops_reports_created_via_values;
  alter table public.it_ops_reports add constraint it_ops_reports_created_via_values
    check (created_via in ('manual', 'cron'));

  alter table public.it_ops_reports drop constraint if exists it_ops_reports_by_len;
  alter table public.it_ops_reports add constraint it_ops_reports_by_len
    check (char_length(created_by) <= 50 and char_length(updated_by) <= 50
           and char_length(reviewed_by) <= 50 and char_length(finalized_by) <= 50);

  -- ② 초안 만들기 기록 -------------------------------------------------
  alter table public.it_ops_report_runs drop constraint if exists it_ops_report_runs_period_form;
  alter table public.it_ops_report_runs add constraint it_ops_report_runs_period_form
    check (period ~ '^[0-9]{4}(-(0[1-9]|1[0-2]))?$');

  alter table public.it_ops_report_runs drop constraint if exists it_ops_report_runs_trigger_values;
  alter table public.it_ops_report_runs add constraint it_ops_report_runs_trigger_values
    check (trigger_kind in ('manual', 'cron'));

  alter table public.it_ops_report_runs drop constraint if exists it_ops_report_runs_state_values;
  alter table public.it_ops_report_runs add constraint it_ops_report_runs_state_values
    check (state in ('running', 'ok', 'partial', 'failed', 'switch_off'));

  -- 숫자만 든 객체(업체명·글이 못 들어오게), 1000자까지
  alter table public.it_ops_report_runs drop constraint if exists it_ops_report_runs_counts_shape;
  alter table public.it_ops_report_runs add constraint it_ops_report_runs_counts_shape
    check (
      case when jsonb_typeof(counts) = 'object'
           then char_length(counts::text) <= 1000
                and not jsonb_path_exists(counts, 'strict $.* ? (@.type() != "number")')
           else false
      end
    );

  alter table public.it_ops_report_runs drop constraint if exists it_ops_report_runs_error_code_form;
  alter table public.it_ops_report_runs add constraint it_ops_report_runs_error_code_form
    check (error_code ~ '^[a-z0-9_]{0,40}$');

  alter table public.it_ops_report_runs drop constraint if exists it_ops_report_runs_error_codes_form;
  alter table public.it_ops_report_runs add constraint it_ops_report_runs_error_codes_form
    check (cardinality(error_codes) <= 10
           and array_to_string(error_codes, ',', '!') ~ '^([a-z0-9_]{1,40}(,[a-z0-9_]{1,40})*)?$');

  alter table public.it_ops_report_runs drop constraint if exists it_ops_report_runs_by_len;
  alter table public.it_ops_report_runs add constraint it_ops_report_runs_by_len
    check (char_length(by_name) <= 50);
end
$$;


-- ------------------------------------------------------------------
-- 색인
-- ------------------------------------------------------------------
-- 기간 안 보고서 목록(목록 화면·초안 만들기 — period 로 찾음. 유일 열쇠는 company_key 가 앞이라 따로)
create index if not exists it_ops_reports_period_idx
  on public.it_ops_reports (period, company_key);

-- 초안 만들기는 한 번에 하나만(running 줄 하나만 — 둘째 insert = 23505)
create unique index if not exists it_ops_report_runs_one_running
  on public.it_ops_report_runs (state)
  where state = 'running';

-- 마지막 실행(목록 화면 아래 한 줄)
create index if not exists it_ops_report_runs_started_idx
  on public.it_ops_report_runs (started_at desc);


-- ------------------------------------------------------------------
-- updated_at 자동 갱신(schema.sql 의 것과 내용이 똑같음). 기록 표엔 updated_at 이 없음.
-- ------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists it_ops_reports_set_updated_at on public.it_ops_reports;
create trigger it_ops_reports_set_updated_at
  before update on public.it_ops_reports
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책 없음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만. service_role 읽기·쓰기는 글자로 적어 둠.
-- ------------------------------------------------------------------
alter table public.it_ops_reports     enable row level security;
alter table public.it_ops_report_runs enable row level security;

revoke all on table
  public.it_ops_reports,
  public.it_ops_report_runs
from anon, authenticated;

grant select, insert, update, delete on table
  public.it_ops_reports,
  public.it_ops_report_runs
to service_role;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on table  public.it_ops_reports              is 'IT 운영 보고서 — 업체 하나 × 기간 하나 = 한 줄(업체+기간 유일). auto 자동 집계 · manual 담당자 글. 진짜 삭제 없음. lib/opsReport/store.ts 만 읽고 씀. 서버만';
comment on column public.it_ops_reports.company_key  is '업체 열쇠 — lib/opsReport/company.ts companyKeyOf(상호 정리 글자). 바꾸면 저장된 보고서와 끊김';
comment on column public.it_ops_reports.period       is 'YYYY-MM(월간) 또는 YYYY(연간)';
comment on column public.it_ops_reports.status       is 'draft 초안 · reviewed 검토 완료 · final 확정(자동 집계가 덮지 않음)';
comment on column public.it_ops_reports.auto         is '자동 집계 사본(OpsAuto) — 초안일 때만 자동으로 새로 씀';
comment on column public.it_ops_reports.manual       is '담당자가 쓴 칸(OpsManual) — 자동 집계가 절대 안 씀';
comment on column public.it_ops_reports.rev          is '사람 수정 번호 — 사람이 저장·상태를 바꿀 때만 +1(동시 수정 확인)';

comment on table  public.it_ops_report_runs          is 'IT 운영 보고서 — 초안 만들기 한 번 = 한 줄(숫자·실패 code 만). running 은 한 번에 하나. 서버만';
comment on column public.it_ops_report_runs.state    is 'running · ok · partial · failed · switch_off(자동 스위치 꺼짐 — 기록만)';
comment on column public.it_ops_report_runs.counts   is '만든·새로 고친·그대로 둔·실패 숫자만';

notify pgrst, 'reload schema';


-- ==================================================================
-- 블록 B (2026-12-16) — 매월 1일 09:00(한국) 지난달 초안 자동 만들기 예약(pg_cron·pg_net·Vault)
--   순서표 50번. **예약을 켤 때만 — 지금은 실행하지 마세요**(사용자 지시 2026-12-16 "실제 운영 스케줄을 바로 활성화하지 마세요").
--   보고서 화면·[월간 보고서 생성] 단추에는 필요 없습니다(그건 49·55번).
--
-- 무엇을 하나(쉬운 말):
--   Supabase 예약 기능(pg_cron)이 매월 1일 UTC 00:00(= 한국 09:00)에 우리 앱의 /api/cron/ops-report-draft 를 한 번 부릅니다
--   (Authorization: Bearer <비밀값>). 앱이 한국 기준 지난달 보고서 초안을 업체마다 만듭니다
--   (이미 있는 초안은 숫자만 새로, 검토 완료·확정·담당자 글은 그대로, 같은 업체·같은 달은 한 줄).
--   주소·비밀값은 공지 예약(순서표 44번)이 쓰는 Vault 값 두 개를 **같이** 씁니다(새로 넣을 것 없음):
--     it_notice_cron_base(우리 앱 주소) · it_notice_cron_secret(Vercel CRON_SECRET 과 같은 값).
--   실행 기록 정리는 44번의 it-cron-history-cleanup 이 이름 'it-' 로 시작하는 일을 이미 정리합니다.
--
-- 켜는 순서(사용자 승인 뒤, 한 사람이):
--   ① 앱 스위치 lib/opsReport/config.ts OPS_REPORT_AUTO_ENABLED 를 true 로 바꾼 커밋을 배포(꺼져 있으면 깨워도 기록 한 줄만 남김).
--   ② 44번(공지 블록 W)을 이미 실행했는지 확인 — Vault 값 두 개가 그때 들어감. 안 했으면 notice_schema.sql 블록 W 머리 주석 ①②대로 Vault 값부터.
--   ③ 이 블록("-- 블록 B (2026-12-16)" 줄부터 블록 C 앞까지)을 SQL Editor 에서 Run 한 번.
--   ④ 끝에 나오는 확인 표: '일' 한 줄(it-ops-report-draft · 0 0 1 * * · 켜짐)이면 됨.
--
-- 먼저 있어야 하는 것: 49번(블록 A — 보고서 표) · Vault 이름 두 개 · pg_cron·pg_net 확장(44번이 켬 — 아니면 이 블록이 켬).
-- 여러 번 실행해도 안전합니다: cron.schedule 은 같은 이름이면 고쳐 씀(일이 두 개로 늘지 않음). 데이터를 바꾸는 문장 없음.
-- 보안: 일 글자(cron.job.command)엔 Vault **이름**만. 앱 라우트는 CRON_SECRET 이 없으면 503, 틀리면 401 — DB 를 읽기 전에.
-- 끄기 — 이 블록 맨 끝의 **실행 금지 예시**(cron.unschedule).
-- ==================================================================


-- ------------------------------------------------------------------
-- B 먼저 확인 — 아무것도 바꾸기 전에(읽기만)
-- ------------------------------------------------------------------
do $$
declare
  missing text;
begin
  if to_regclass('public.it_ops_reports') is null or to_regclass('public.it_ops_report_runs') is null then
    raise exception 'IT 운영 보고서 표가 아직 없어요 — 순서표 49번(이 파일 위쪽 블록 A)을 먼저 실행한 뒤 블록 B 를 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  if to_regclass('vault.secrets') is null then
    raise exception 'Vault(비밀값 보관함 — 확장 supabase_vault)가 꺼져 있어요 — 공지 예약(순서표 44번) 머리 주석대로 Vault 를 켜고 값 2개를 넣은 뒤 다시 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  select string_agg(w.name, ', ' order by w.name)
    into missing
    from (values ('it_notice_cron_base'), ('it_notice_cron_secret')) as w(name)
   where not exists (select 1 from vault.secrets s where s.name = w.name);

  if missing is not null then
    raise exception 'Vault 에 이 이름의 값이 아직 없어요: % — 공지 예약(순서표 44번 — notice_schema.sql 블록 W) 머리 주석 ①②대로 넣은 뒤 다시 실행해 주세요. 아무것도 바꾸지 않았어요.', missing;
  end if;
end
$$;


create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net  with schema extensions;


-- ------------------------------------------------------------------
-- 일 — it-ops-report-draft: 매월 1일 UTC 00:00(= 한국 09:00). pg_cron 시각은 UTC.
--   timeout 60초 = 앱 라우트 최대 시간(maxDuration 60). 응답은 읽지 않음.
--   다른 예약(it-notice-dispatch 1분마다 · it-cron-history-cleanup 매일 UTC 03:17 · Vercel 네이버 동기화)과 이름·주소가 달라 겹치지 않음.
-- ------------------------------------------------------------------
select cron.schedule(
  'it-ops-report-draft',
  '0 0 1 * *',
  $job$
  select net.http_get(
           url := (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'it_notice_cron_base')
                  || '/api/cron/ops-report-draft',
           headers := jsonb_build_object(
                        'Authorization',
                        'Bearer ' || (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'it_notice_cron_secret')),
           timeout_milliseconds := 60000);
  $job$
);


-- 확인(읽기만)
select '일' as "무엇",
       j.jobname as "이름",
       j.schedule || case when j.active then ' · 켜짐' else ' · 꺼짐' end as "상태"
  from cron.job j
 where j.jobname = 'it-ops-report-draft';


-- ------------------------------------------------------------------
-- 끄기 — **실행 금지: 예시입니다.** 필요할 때 그 줄만.
--   보통은 앱 스위치(OPS_REPORT_AUTO_ENABLED = false 커밋)로 충분합니다(깨워도 기록 한 줄만).
--   (가) 잠시 멈추기(일은 남김 — 다시 켜기는 active := true):
--     select cron.alter_job((select jobid from cron.job where jobname = 'it-ops-report-draft'), active := false);
--   (나) 일 지우기(다시 켜려면 이 블록을 다시 Run):
--     select cron.unschedule('it-ops-report-draft');
--   Vault 값은 공지 예약도 쓰므로 지우지 않습니다.
--
-- 잘 돌았는지 볼 때(읽기만 — 예시):
--     select period, trigger_kind, state, counts, error_code, started_at from public.it_ops_report_runs order by started_at desc limit 5;
-- ------------------------------------------------------------------


-- ==================================================================
-- 블록 C (2026-12-16) — 보고서 관리 화면: 업체 등록 · 전송 상태 · 변경·전송 기록
--   순서표 55번. 49번(블록 A — 보고서 표)이 먼저. 50번(블록 B — 매월 자동 예약)과는 상관없습니다(예약을 켜지 않음).
--
-- 목적(쉬운 말):
--   IT 운영 보고서 관리 화면에서 보고서를 만들 업체를 등록하고, 작성 상태(초안·검토 완료·확정)와 따로
--   전송 상태(미전송·전송 대기·전송 완료·전송 실패)를 남기기 위한 자리입니다.
--     새 표 it_ops_companies      보고서 관리 대상 업체(업체 열쇠 하나 = 한 줄) + 담당자·자동 생성·발송 설정
--     새 표 it_ops_report_events  작성 상태·전송 상태가 바뀔 때마다, 담당자 글을 저장할 때마다 한 줄(더하기만 — 고치기·지우기 권한 없음)
--     새 칸 it_ops_reports        send_status · send_at · send_method · send_by · send_fail · send_note · send_tries · change_note
--     새 트리거 it_ops_reports_log 위 기록을 DB 가 저절로 남김 — 상태만 바뀌고 기록이 빠지는 일이 없게(한 트랜잭션)
--   **확정 전에는 전송할 수 없음**을 DB 검사(it_ops_reports_send_final)로도 막습니다.
--
-- 실행 방법: 이 블록("-- 블록 C (2026-12-16)" 줄부터 아래 "-- 블록 D (2026-12-17)" 머리 줄 앞까지)만 SQL Editor(IT 웹앱 Supabase — 서울)에 붙여넣고 Run, 한 번.
-- 실행 전에도 앱이 도나요: 네. 관리 화면이 "SQL 55번 먼저" 띠를 보이고 업체 등록·전송 기록만 막힙니다. 49번만 실행한 상태면 보고서 저장·상태는 됩니다.
-- 여러 번 실행해도 안전합니다: create table if not exists / add column if not exists / 검사·트리거는 같은 이름으로 지우고 바로 다시 만듦.
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면 그 줄들 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
-- 데이터를 바꾸는 문장 없음(트리거 안의 insert 는 앞으로 보고서가 바뀔 때만). ITAS 표·임대리스트·고객사 데이터는 건드리지 않습니다.
--
-- 보안: 다른 it_* 대장과 같음 — RLS 켜고 정책 없음 + anon·authenticated 권한 회수 → 서버(service_role)로만.
--   recipient(고객 수신처)에는 메일·전화가 들어올 수 있음 → 목록·로그·오류 문구에 넣지 말 것(설정·전송 기록 창에서만 봄).
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 정말 지워야 할 때 팀장과 확인한 뒤 한 번만.
--   !! 지우면 영구히 사라짐: 업체 등록·발송 설정, 전송 기록, 변경 이력. 블록 A 를 되돌릴 때도 이 예시가 먼저(기록 표가 보고서 표를 가리킴). !!
--   drop trigger if exists it_ops_reports_log on public.it_ops_reports;
--   drop function if exists public.it_ops_report_log();
--   drop table if exists public.it_ops_report_events;
--   drop table if exists public.it_ops_companies;
--   alter table public.it_ops_reports drop constraint if exists it_ops_reports_send_final, drop constraint if exists it_ops_reports_send_shape,
--     drop constraint if exists it_ops_reports_send_len, drop column if exists send_status, drop column if exists send_at, drop column if exists send_method,
--     drop column if exists send_by, drop column if exists send_fail, drop column if exists send_note, drop column if exists send_tries, drop column if exists change_note;
--   notify pgrst, 'reload schema';
-- ==================================================================


-- ------------------------------------------------------------------
-- C 먼저 확인 — 아무것도 바꾸기 전에(읽기만)
-- ------------------------------------------------------------------
do $$
declare
  bad text;
  t   text;
  rk  "char";
begin
  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_ops_reports');
  if rk is null or rk not in ('r', 'p') then
    raise exception 'IT 운영 보고서 표(it_ops_reports)가 아직 없어요 — 순서표 49번(이 파일 위쪽 블록 A)을 먼저 실행한 뒤 블록 C 를 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  foreach t in array array['it_ops_companies', 'it_ops_report_events'] loop
    rk := null;
    select c.relkind into rk from pg_class c where c.oid = to_regclass('public.' || t);
    if rk is not null and rk not in ('r', 'p') then
      raise exception '% 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', t;
    end if;
  end loop;

  -- 이미 있으면 칸 종류가 같아야 함(있는 표·있는 칸만)
  select string_agg(w.tbl || '.' || w.col || coalesce(' (지금: ' || format_type(a.atttypid, a.atttypmod) || ')', ' (칸 없음)'), ', ' order by w.tbl, w.col)
    into bad
    from (values
      ('it_ops_companies',     'id',            'uuid',                     true),
      ('it_ops_companies',     'company_key',   'text',                     true),
      ('it_ops_companies',     'company_name',  'text',                     true),
      ('it_ops_companies',     'active',        'boolean',                  true),
      ('it_ops_companies',     'auto_generate', 'boolean',                  true),
      ('it_ops_companies',     'send_enabled',  'boolean',                  true),
      ('it_ops_companies',     'manager',       'text',                     true),
      ('it_ops_companies',     'send_method',   'text',                     true),
      ('it_ops_companies',     'recipient',     'text',                     true),
      ('it_ops_companies',     'send_day',      'smallint',                 true),
      ('it_ops_companies',     'rev',           'integer',                  true),
      ('it_ops_companies',     'stopped_at',    'timestamp with time zone', true),
      ('it_ops_report_events', 'id',            'uuid',                     true),
      ('it_ops_report_events', 'report_id',     'uuid',                     true),
      ('it_ops_report_events', 'kind',          'text',                     true),
      ('it_ops_report_events', 'from_state',    'text',                     true),
      ('it_ops_report_events', 'to_state',      'text',                     true),
      ('it_ops_report_events', 'happened_at',   'timestamp with time zone', true),
      ('it_ops_report_events', 'fields',        'text[]',                   true),
      ('it_ops_reports',       'send_status',   'text',                     false),
      ('it_ops_reports',       'send_at',       'timestamp with time zone', false),
      ('it_ops_reports',       'send_method',   'text',                     false),
      ('it_ops_reports',       'send_by',       'text',                     false),
      ('it_ops_reports',       'send_fail',     'text',                     false),
      ('it_ops_reports',       'send_note',     'text',                     false),
      ('it_ops_reports',       'send_tries',    'integer',                  false),
      ('it_ops_reports',       'change_note',   'text',                     false)
    ) as w(tbl, col, typ, must)
    left join pg_attribute a
      on a.attrelid = to_regclass('public.' || w.tbl) and a.attname = w.col and a.attnum > 0 and not a.attisdropped
   where to_regclass('public.' || w.tbl) is not null
     and ((a.attname is null and w.must) or (a.attname is not null and format_type(a.atttypid, a.atttypmod) <> w.typ));
  if bad is not null then
    raise exception '보고서 관리 표·칸이 이미 다른 모양으로 있어요 — %: 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;
end
$$;


-- ------------------------------------------------------------------
-- C-① 보고서 관리 대상 업체 — 업체 열쇠 하나 = 한 줄. 중지해도 줄은 남김(active = false) — 지난 보고서·전송 기록도 그대로.
-- ------------------------------------------------------------------
create table if not exists public.it_ops_companies (
  id             uuid not null default gen_random_uuid()
                 constraint it_ops_companies_pkey primary key,
  company_key    text not null,                      -- 업체 열쇠 — it_ops_reports.company_key 와 같은 규칙(lib/opsReport/company.ts)
  company_name   text not null default '',           -- 보이는 업체명(등록할 때 ITAS 업체 목록의 이름)
  active         boolean not null default true,      -- 등록 사용(true)·중지(false)
  auto_generate  boolean not null default true,      -- [월간 보고서 생성] 대상인가
  send_enabled   boolean not null default true,      -- 보고서 발송 대상인가(false 면 확정해도 '전송 대기'로 안 감)
  manager        text not null default '',           -- 보고서 담당자
  send_method    text not null default '',           -- '' 아직 · kakao 카카오톡 · email 이메일 · manual 수동 전달
  recipient      text not null default '',           -- 고객 수신처(메일·카톡방·받는 분 — 100자)
  send_day       smallint,                           -- 매월 발송 예정일(1~31, null = 안 정함)
  rev            integer not null default 0,         -- 설정 수정 번호(동시 수정 확인)
  created_by     text not null default '',
  updated_by     text not null default '',
  stopped_by     text not null default '',
  stopped_at     timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint it_ops_companies_company_key_key unique (company_key)
);


-- ------------------------------------------------------------------
-- C-② 보고서 표에 전송 칸(작성 상태 status 와 따로)
-- ------------------------------------------------------------------
alter table public.it_ops_reports add column if not exists send_status text not null default 'none';      -- none 미전송 · waiting 전송 대기 · sent 전송 완료 · failed 전송 실패
alter table public.it_ops_reports add column if not exists send_at     timestamptz;                       -- 마지막으로 전달을 시도한 때(완료·실패)
alter table public.it_ops_reports add column if not exists send_method text not null default '';          -- kakao · email · manual
alter table public.it_ops_reports add column if not exists send_by     text not null default '';          -- 전송 담당자
alter table public.it_ops_reports add column if not exists send_fail   text not null default '';          -- 실패 사유
alter table public.it_ops_reports add column if not exists send_note   text not null default '';          -- 전송 메모(선택)
alter table public.it_ops_reports add column if not exists send_tries  integer not null default 0;        -- 전송 결과를 적은 횟수(늘 때마다 전송 기록 한 줄)
alter table public.it_ops_reports add column if not exists change_note text not null default '';          -- 마지막 상태 변경의 사유(확정 풀기·전송 되돌리기)


-- ------------------------------------------------------------------
-- C-③ 변경·전송 기록 — 더하기만. 보고서 표의 트리거가 넣음(앱이 직접 넣지 않음).
-- ------------------------------------------------------------------
create table if not exists public.it_ops_report_events (
  id            uuid not null default gen_random_uuid()
                constraint it_ops_report_events_pkey primary key,
  report_id     uuid not null
                constraint it_ops_report_events_report_fkey references public.it_ops_reports (id),
  company_key   text not null,
  company_name  text not null default '',
  period        text not null,
  kind          text not null,                       -- status 작성 상태 · send_state 전송 상태(대기·되돌리기) · send 전송 결과 · edit 담당자 글 저장
  from_state    text not null default '',
  to_state      text not null default '',
  by_name       text not null default '',
  note          text not null default '',            -- 사유·메모
  method        text not null default '',            -- 전송 방법(send 만)
  fail_reason   text not null default '',            -- 실패 사유(send 만)
  happened_at   timestamptz,                         -- 전송 시각(send 만 — 담당자가 적은 때)
  fields        text[] not null default '{}',        -- 고친 칸 이름(edit 만 — 글 내용은 안 남김)
  created_at    timestamptz not null default clock_timestamp()
);

create index if not exists it_ops_report_events_report_idx
  on public.it_ops_report_events (report_id, created_at desc);


-- ------------------------------------------------------------------
-- C 검사 — 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션)
-- ------------------------------------------------------------------
do $$
begin
  alter table public.it_ops_companies drop constraint if exists it_ops_companies_len;
  alter table public.it_ops_companies add constraint it_ops_companies_len
    check (char_length(company_key) between 1 and 80 and char_length(company_name) <= 120
           and char_length(manager) <= 50 and char_length(recipient) <= 100
           and char_length(created_by) <= 50 and char_length(updated_by) <= 50 and char_length(stopped_by) <= 50);

  alter table public.it_ops_companies drop constraint if exists it_ops_companies_values;
  alter table public.it_ops_companies add constraint it_ops_companies_values
    check (send_method in ('', 'kakao', 'email', 'manual') and (send_day is null or send_day between 1 and 31) and rev >= 0
           and (active or stopped_at is not null));

  -- 확정한 보고서만 전송 쪽으로 갈 수 있음
  alter table public.it_ops_reports drop constraint if exists it_ops_reports_send_final;
  alter table public.it_ops_reports add constraint it_ops_reports_send_final
    check (send_status = 'none' or status = 'final');

  -- 완료·실패는 시각·방법·담당자가 있어야 하고, 실패는 사유도 있어야 함
  alter table public.it_ops_reports drop constraint if exists it_ops_reports_send_shape;
  alter table public.it_ops_reports add constraint it_ops_reports_send_shape
    check (send_status in ('none', 'waiting', 'sent', 'failed')
           and send_method in ('', 'kakao', 'email', 'manual')
           and send_tries >= 0
           and (send_status not in ('sent', 'failed') or (send_at is not null and send_method <> '' and send_by <> ''))
           and (send_status <> 'failed' or send_fail <> ''));

  alter table public.it_ops_reports drop constraint if exists it_ops_reports_send_len;
  alter table public.it_ops_reports add constraint it_ops_reports_send_len
    check (char_length(send_by) <= 50 and char_length(send_fail) <= 200 and char_length(send_note) <= 200 and char_length(change_note) <= 200);

  alter table public.it_ops_report_events drop constraint if exists it_ops_report_events_shape;
  alter table public.it_ops_report_events add constraint it_ops_report_events_shape
    check (kind in ('status', 'send_state', 'send', 'edit')
           and (kind <> 'send' or (to_state in ('sent', 'failed') and method <> '' and happened_at is not null)));

  alter table public.it_ops_report_events drop constraint if exists it_ops_report_events_len;
  alter table public.it_ops_report_events add constraint it_ops_report_events_len
    check (char_length(by_name) <= 50 and char_length(note) <= 200 and char_length(fail_reason) <= 200 and cardinality(fields) <= 40);
end
$$;


-- ------------------------------------------------------------------
-- C 트리거 — 보고서 줄이 생기거나 상태·전송·담당자 글이 바뀌면 기록 한 줄(같은 트랜잭션 — 기록을 못 남기면 바꾸기도 안 됨)
--   자동 집계(auto)만 새로 쓸 때는 기록하지 않음.
-- ------------------------------------------------------------------
create or replace function public.it_ops_report_log() returns trigger language plpgsql set search_path = '' as $$
declare
  changed text[];
begin
  if tg_op = 'INSERT' then
    insert into public.it_ops_report_events (report_id, company_key, company_name, period, kind, to_state, by_name)
    values (new.id, new.company_key, new.company_name, new.period, 'status', new.status, new.created_by);
    return null;
  end if;

  if new.manual is distinct from old.manual then
    select coalesce(array_agg(x.k order by x.k), '{}')
      into changed
      from (select jsonb_object_keys(old.manual) as k union select jsonb_object_keys(new.manual)) x
     where (old.manual -> x.k) is distinct from (new.manual -> x.k);
    insert into public.it_ops_report_events (report_id, company_key, company_name, period, kind, from_state, to_state, by_name, fields)
    values (new.id, new.company_key, new.company_name, new.period, 'edit', old.status, new.status, new.updated_by, changed[1:40]);
  end if;

  if new.status is distinct from old.status then
    insert into public.it_ops_report_events (report_id, company_key, company_name, period, kind, from_state, to_state, by_name, note)
    values (new.id, new.company_key, new.company_name, new.period, 'status', old.status, new.status, new.updated_by, new.change_note);
  end if;

  if new.send_tries <> old.send_tries then
    insert into public.it_ops_report_events (report_id, company_key, company_name, period, kind, from_state, to_state, by_name, note, method, fail_reason, happened_at)
    values (new.id, new.company_key, new.company_name, new.period, 'send', old.send_status, new.send_status, new.send_by, new.send_note, new.send_method, new.send_fail, new.send_at);
  elsif new.send_status is distinct from old.send_status then
    insert into public.it_ops_report_events (report_id, company_key, company_name, period, kind, from_state, to_state, by_name, note)
    values (new.id, new.company_key, new.company_name, new.period, 'send_state', old.send_status, new.send_status, new.updated_by,
            case when new.status is distinct from old.status then '' else new.change_note end);
  end if;
  return null;
end;
$$;

drop trigger if exists it_ops_reports_log on public.it_ops_reports;
create trigger it_ops_reports_log
  after insert or update on public.it_ops_reports
  for each row execute function public.it_ops_report_log();

drop trigger if exists it_ops_companies_set_updated_at on public.it_ops_companies;
create trigger it_ops_companies_set_updated_at
  before update on public.it_ops_companies
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- C 보안 — RLS 켜고 정책 없음 + anon·authenticated 권한 회수. 기록 표는 service_role 도 읽기·더하기만, 업체 표는 지우기 없음.
-- ------------------------------------------------------------------
alter table public.it_ops_companies     enable row level security;
alter table public.it_ops_report_events enable row level security;

revoke all on table public.it_ops_companies, public.it_ops_report_events from anon, authenticated, service_role;
grant select, insert, update on table public.it_ops_companies     to service_role;
grant select, insert         on table public.it_ops_report_events to service_role;


comment on table  public.it_ops_companies             is 'IT 운영 보고서 — 관리 대상 업체(업체 열쇠 하나 = 한 줄) + 담당자·자동 생성·발송 설정. 중지는 active=false(지우지 않음). 서버만';
comment on column public.it_ops_companies.recipient   is '고객 수신처(메일·카톡방·받는 분) — 목록·로그에 넣지 말 것';
comment on table  public.it_ops_report_events         is 'IT 운영 보고서 — 작성 상태·전송 상태 변경·전송 결과·담당자 글 저장 기록(더하기만). it_ops_reports 트리거가 넣음. 서버만';
comment on column public.it_ops_reports.send_status   is 'none 미전송 · waiting 전송 대기 · sent 전송 완료 · failed 전송 실패 — 확정(final)일 때만 none 밖으로';
comment on column public.it_ops_reports.send_tries    is '전송 결과(완료·실패)를 적을 때마다 +1 — 늘면 트리거가 전송 기록 한 줄을 남김';

notify pgrst, 'reload schema';


-- ==================================================================
-- 블록 D (2026-12-17) — 잘못 등록한 업체 지우기 권한(it_ops_companies 한 표, 서버만)
--   순서표 60번. 55번(블록 C — 업체 표)이 먼저. 50번(블록 B)과는 상관없습니다.
--
-- 목적(쉬운 말):
--   IT 운영 보고서 관리 화면의 업체 [삭제] 단추가 **등록 업체 표의 줄 하나**를 지울 수 있게 서버에 지우기 권한을 줍니다.
--   블록 C 에서는 이 표에 읽기·더하기·고치기만 주었습니다(중지만 있고 삭제가 없었음).
--   새 표·새 칸·새 정책 없음. 이 SQL 자체는 **아무 줄도 지우지 않습니다**.
--
-- 지워도 되는지는 앱 서버가 봅니다(lib/opsReport/query.ts checkOpsCompanyDelete): 그룹웨어 로그인 관리자(ADMIN)이고,
--   AS 접수(처리완료 포함)와 저장된 보고서가 하나도 없는 업체만. ITAS 접수·보고서·기록 표의 권한은 바꾸지 않습니다
--   (기록 표 it_ops_report_events 는 그대로 읽기·더하기만).
--
-- 실행 방법: 이 블록("-- 블록 D (2026-12-17)" 줄부터 아래 "-- 블록 E (2026-12-17)" 머리 줄 앞까지)만 SQL Editor(IT 웹앱 Supabase — 서울)에 붙여넣고 Run, 한 번.
-- 실행 전에도 앱이 도나요: 네. [삭제]를 끝까지 눌렀을 때만 "SQL 순서표 60번을 먼저 실행해 주세요"가 나오고 아무것도 지워지지 않습니다.
-- 여러 번 실행해도 안전합니다.
--
-- 보안: RLS 켜짐·정책 없음 그대로, anon·authenticated 는 여전히 아무 권한 없음 → 브라우저에서 바로 지울 수 없음(서버만).
-- 되돌리기(권한만 다시 거둠 — 데이터는 그대로): revoke delete on table public.it_ops_companies from service_role;
-- ==================================================================
do $$
begin
  if to_regclass('public.it_ops_companies') is null then
    raise exception '등록 업체 표(it_ops_companies)가 아직 없어요 — 순서표 55번(이 파일의 블록 C)을 먼저 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;
  grant delete on table public.it_ops_companies to service_role;
end
$$;


-- ==================================================================
-- 블록 E (2026-12-17) — 보고서 담당자 칸(manual) 저장 한도 4만 자 → 20만 자
--   순서표 63번. 49번(블록 A — 보고서 표)이 먼저. 50·55·60번과는 상관없습니다.
--
-- 목적(쉬운 말):
--   부록에서 자산번호·장애 증상·실제 조치 내용·지원 방식·지원시간을 한 건씩 고치고 변경 전후 값을 남기게 되면서,
--   한 달에 수십 건을 고치면 담당자 칸(it_ops_reports.manual)의 글자 수 검사(4만 자)에 걸릴 수 있습니다. 그 검사의 숫자만 20만으로 올립니다
--   (자동 집계 칸 auto 와 같은 한도). 새 표·새 칸·새 권한 없음. 저장된 보고서는 한 줄도 안 바뀝니다.
--
-- 실행 방법: 이 블록("-- 블록 E (2026-12-17)" 줄부터 아래 "-- 블록 F (2026-12-21)" 머리 줄 앞까지)만 SQL Editor(IT 웹앱 Supabase — 서울)에 붙여넣고 Run, 한 번.
-- 실행 전에도 앱이 도나요: 네. 보정 저장·집계·PDF 가 모두 됩니다. 고친 것이 아주 많은 보고서만 오래된 변경 이력이 먼저 빠지고(빠진 수는 화면에 나옴),
--   이력을 다 빼도 안 들어가면 저장하지 않고 "SQL 순서표 63번" 안내가 나옵니다.
-- 여러 번 실행해도 안전합니다(같은 이름으로 지우고 바로 다시 만듦 — DO 블록 하나 = 한 트랜잭션). Editor 가 "위험한 작업" 창을 띄워도 그대로 실행하세요.
--   블록 A(49번)를 이 뒤에 다시 실행하면 한도가 4만 자로 돌아갑니다 → 이 블록을 한 번 더 실행.
--
-- 되돌리기: 아래 200000 을 40000 으로 바꿔 실행(4만 자가 넘는 보고서가 있으면 거절되고 아무것도 안 바뀜).
-- ==================================================================
do $$
begin
  if to_regclass('public.it_ops_reports') is null then
    raise exception 'IT 운영 보고서 표(it_ops_reports)가 아직 없어요 — 순서표 49번(이 파일 위쪽 블록 A)을 먼저 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;
  alter table public.it_ops_reports drop constraint if exists it_ops_reports_manual_shape;
  alter table public.it_ops_reports add constraint it_ops_reports_manual_shape
    check (jsonb_typeof(manual) = 'object' and char_length(manual::text) <= 200000);
end
$$;


-- ==================================================================
-- 블록 F (2026-12-21) — 통합 보고서: 여러 지점을 대표 계약 업체 하나로 묶는 칸 둘(it_ops_companies.branches · branch_log)
--   순서표 69번. 55번(블록 C — 업체 표)이 먼저. 49·50·60·63번과는 상관없습니다.
--
-- 목적(쉬운 말):
--   계약은 한 곳인데 ITAS 에는 지점마다 다른 업체명으로 들어와 월간 보고서가 지점 수만큼 갈렸습니다.
--   담당자가 [+ 업체 등록] → [통합 보고서 등록]에서 체크한 지점만, 대표 계약 업체의 등록 줄에 적어 두고 보고서를 1개로 만듭니다.
--   - branches   = 묶은 지점들(대표 포함, ITAS 업체 열쇠 · 보고서에 보이는 지점 이름 · 묶은 때·사람). 비어 있으면 보통 업체.
--   - branch_log = 지점 연결 변경 이력(만듦·추가·제외·이름 변경·대표 계약 업체명 변경·통합 풂) — 앱은 덧붙이기만 하고 지우지 않습니다.
--   새 표·새 권한 없음(블록 C 의 표 권한 그대로). 이미 있는 줄은 빈 목록([])으로 채워질 뿐 한 글자도 안 바뀝니다.
--   ITAS·FIRSTOA CS·임대리스트·저장된 보고서는 건드리지 않습니다.
--
-- 실행 방법: 이 블록("-- 블록 F (2026-12-21)" 줄부터 아래 "-- 블록 G (2026-12-24)" 머리 줄 앞까지)만 SQL Editor(IT 웹앱 Supabase — 서울)에 붙여넣고 Run, 한 번.
-- 실행 전에도 앱이 도나요: 네. 보고서·업체 등록은 예전과 같고, [통합 보고서 등록] 탭만 "SQL 순서표 69번 먼저" 안내와 함께 막혀 있습니다(저장되는 것처럼 보이지 않게).
-- 여러 번 실행해도 안전합니다(칸은 없을 때만 더하고, 검사는 같은 이름으로 지우고 바로 다시 만듦 — DO 블록 하나 = 한 트랜잭션).
--   같은 이름의 칸이 다른 모양으로 이미 있으면 아무것도 바꾸지 않고 멈춥니다. Editor 가 "위험한 작업" 창을 띄워도 그대로 실행하세요.
--
-- 되돌리기(통합 보고서를 모두 푼 뒤에만 — 묶음과 이력이 지워집니다):
--   alter table public.it_ops_companies drop column branch_log, drop column branches;
-- ==================================================================
do $$
declare
  t text;
begin
  if to_regclass('public.it_ops_companies') is null then
    raise exception '등록 업체 표(it_ops_companies)가 아직 없어요 — 순서표 55번(이 파일의 블록 C)을 먼저 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;
  -- 이미 있으면 멈춤 — 같은 이름인데 jsonb 가 아니면(다른 작업이 만든 칸) 덮지 않음
  for t in
    select format_type(a.atttypid, a.atttypmod) from pg_attribute a
     where a.attrelid = 'public.it_ops_companies'::regclass and a.attname in ('branches', 'branch_log') and a.attnum > 0 and not a.attisdropped
  loop
    if t <> 'jsonb' then
      raise exception 'it_ops_companies 에 branches 또는 branch_log 칸이 다른 모양(%)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', t;
    end if;
  end loop;

  alter table public.it_ops_companies add column if not exists branches   jsonb not null default '[]'::jsonb;
  alter table public.it_ops_companies add column if not exists branch_log jsonb not null default '[]'::jsonb;

  -- 꼴·크기 검사 — 지점은 40곳까지(앱 OPS_BRANCHES_MAX), 이력은 20만 자까지(앱은 15만 자가 넘으면 이력을 지우지 않고 저장을 멈춤)
  alter table public.it_ops_companies drop constraint if exists it_ops_companies_branches_shape;
  alter table public.it_ops_companies add constraint it_ops_companies_branches_shape
    check (jsonb_typeof(branches) = 'array' and jsonb_array_length(branches) <= 40 and char_length(branches::text) <= 20000);
  alter table public.it_ops_companies drop constraint if exists it_ops_companies_branch_log_shape;
  alter table public.it_ops_companies add constraint it_ops_companies_branch_log_shape
    check (jsonb_typeof(branch_log) = 'array' and char_length(branch_log::text) <= 200000);
end
$$;

notify pgrst, 'reload schema';


-- ==================================================================
-- 블록 G (2026-12-24) — 신규 업체 수동 등록: ITAS 접수 이력이 없는 업체의 등록 정보 칸 하나(it_ops_companies.profile)
--   순서표 71번. 55번(블록 C — 업체 표)이 먼저. 49·50·60·63·69번과는 상관없습니다(69번을 아직 안 했어도 됨).
--
-- 목적(쉬운 말):
--   지금은 ITAS 에 접수 이력이 있는 업체만 보고서 관리에 등록할 수 있습니다. ITAS 에 아직 없는 신규 유지보수 고객도
--   [+ 업체 등록] → [+ 신규 업체 수동 등록]으로 등록하고 월간 보고서를 빈 양식으로 쓸 수 있게, 등록 줄에 칸 하나를 더합니다.
--   - profile = 손으로 등록한 업체의 정보(업체명 · 지점명 · 고객 담당자 · 연락처 · 계약 시작일 · 비고 · 등록한 때·사람).
--               비어 있으면({}) 예전처럼 ITAS 업체 목록에서 등록한 업체입니다.
--   새 표·새 권한 없음(블록 C 의 표 권한 그대로). 이미 있는 줄은 빈 값({})으로 채워질 뿐 한 글자도 안 바뀝니다.
--   ITAS·FIRSTOA CS·임대리스트·저장된 보고서는 건드리지 않습니다. 빈 양식 보고서는 이 칸 없이도 저장됩니다(보고서 표 그대로).
--   연락처에는 전화번호가 들어올 수 있음 → 앱은 목록·로그·오류 문구에 넣지 않습니다(업체 정보 수정 창에서만 봄).
--
-- 실행 방법: 이 블록("-- 블록 G (2026-12-24)" 줄부터 파일 끝까지)만 SQL Editor(IT 웹앱 Supabase — 서울)에 붙여넣고 Run, 한 번.
-- 실행 전에도 앱이 도나요: 네. 보고서·업체 등록·통합 보고서는 예전과 같고, [+ 신규 업체 수동 등록]만 "SQL 순서표 71번 먼저" 안내와 함께 막혀 있습니다(저장되는 것처럼 보이지 않게).
-- 여러 번 실행해도 안전합니다(칸은 없을 때만 더하고, 검사는 같은 이름으로 지우고 바로 다시 만듦 — DO 블록 하나 = 한 트랜잭션).
--   같은 이름의 칸이 다른 모양으로 이미 있으면 아무것도 바꾸지 않고 멈춥니다. Editor 가 "위험한 작업" 창을 띄워도 그대로 실행하세요.
--
-- 되돌리기(손으로 등록한 업체의 정보가 지워집니다 — 등록 줄과 보고서는 남음): **실행 금지: 예시입니다.**
--   alter table public.it_ops_companies drop column profile;
-- ==================================================================
do $$
declare
  t text;
begin
  if to_regclass('public.it_ops_companies') is null then
    raise exception '등록 업체 표(it_ops_companies)가 아직 없어요 — 순서표 55번(이 파일의 블록 C)을 먼저 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;
  -- 이미 있으면 멈춤 — 같은 이름인데 jsonb 가 아니면(다른 작업이 만든 칸) 덮지 않음
  select format_type(a.atttypid, a.atttypmod) into t from pg_attribute a
   where a.attrelid = 'public.it_ops_companies'::regclass and a.attname = 'profile' and a.attnum > 0 and not a.attisdropped;
  if t is not null and t <> 'jsonb' then
    raise exception 'it_ops_companies 에 profile 칸이 다른 모양(%)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', t;
  end if;

  alter table public.it_ops_companies add column if not exists profile jsonb not null default '{}'::jsonb;

  -- 꼴·크기 검사 — 한 업체의 정보는 4천 자까지(앱은 칸마다 글자 수를 넘으면 저장하지 않음: 업체명 60 · 지점명 30 · 담당자 20 · 연락처 20 · 비고 300)
  alter table public.it_ops_companies drop constraint if exists it_ops_companies_profile_shape;
  alter table public.it_ops_companies add constraint it_ops_companies_profile_shape
    check (jsonb_typeof(profile) = 'object' and char_length(profile::text) <= 4000);
end
$$;

notify pgrst, 'reload schema';
