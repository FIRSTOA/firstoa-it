-- ==================================================================
-- 오버홀 사양 기록 — 표 2개 (2026-12-10)
--
-- 목적: 오버홀할 때 PC 정보 수집 스크립트가 낸 사양 원문을 앱 화면('오버홀 사양' /overhaul)에 붙여 넣으면
--       부품(OS·CPU·메인보드·메모리·그래픽·SSD·HDD)·사양 요약(6조각)·시리얼 대조 결과를 기록으로 남깁니다.
--       **이 표가 원본**입니다. 구글시트 '오버홀사양' 탭은 전환기 동안 두 가지만 합니다:
--         (1) 들여오기 — 사람이 시트에 붙인 줄(옛 기록 약 1,050줄 포함)을 이 표로 옮김
--         (2) 거울    — 앱에서 저장한 기록을 시트에도 적음(IT재고 상세 사양이 시트에서 가져가므로, 시트를 끊기 전까지)
--         it_overhaul_specs     오버홀 기록 — 한 줄 = 기기 하나·하루 한 번의 측정.
--                               취소 안 된 기록 중 같은 기기·같은 날은 하나만(아래 부분 유일 색인).
--         it_overhaul_spec_raw  사양 원문 — 기록 하나에 원문 하나. 직원 이름·컴퓨터 이름이 섞일 수 있어 따로 둠
--                               (목록을 읽을 때 실수로 딸려 오지 않게 — 앱은 lib/overhaulSpec/rawStore.ts 한 파일만 읽고 씀).
--       설계: docs/tasks/2026-12-10-spec-paste-overhaul.md (맨 위 사용자 답 → §A 결정 M1~M20 → §3-1)
--
-- 실행할 곳: **IT 웹앱 Supabase**(서울)의 SQL Editor — CS 앱·메신저 쪽 Supabase 가 아닙니다.
-- 실행 방법: New query 에 이 파일 전체를 붙여넣고 Run, 한 번. 앱 배포 전에.
-- 여러 번 실행해도 안전합니다(create table if not exists / create index if not exists / drop trigger if exists /
--   create or replace / 검사는 같은 이름으로 지우고 다시 만듦 — DO 블록 하나라 틈 없음).
-- 아무것도 바꾸기 전에 먼저 확인하고, 이상하면 쉬운 말로 멈춥니다:
--   updated_at 함수가 다른 내용으로 바뀌어 있음 / 같은 이름이 표가 아닌 것으로 있음 / 같은 이름의 표가 다른 모양으로 있음.
-- 데이터를 바꾸는 문장 없음(insert·update·delete 없음). 기존 표는 건드리지 않습니다(asset_overhaul_records 포함 — 그 표는 그대로).
-- 먼저 있어야 하는 것: 없음(updated_at 함수 public.set_updated_at() 은 이 파일이 같은 내용으로 다시 만듦).
-- 새 표라 칸은 create table 안에만 있습니다 — 나중에 칸을 더할 땐 이 파일 맨 끝에 add column if not exists 블록으로.
--
-- 이 표가 없으면(SQL 전): 화면이 "SQL 을 먼저 실행해 주세요" 띠 + 붙여넣기 미리보기만(저장·들여오기는 막음).
--   판정은 42P01/PGRST205 만(app/home/feedbackActions.ts missingTable 방식 — 권한 오류를 "없음"으로 보지 않음).
--
-- 보안: 다른 it_* 대장과 같은 모델 — 두 표 모두 RLS 켜고 정책 없음 + anon·authenticated 권한 회수
--       → 서버(관리자 키, service_role)로만 접근. 브라우저가 직접 읽는 길은 없습니다. 정책·grant 를 만들지 않습니다.
--       id 가 uuid 라 번호 시퀀스가 없어 시퀀스 권한 회수는 필요 없습니다.
--       뷰(view)는 일부러 만들지 않습니다 — Supabase 는 public 의 새 뷰에도 anon 권한을 자동으로 주고,
--       뷰는 만든 사람 권한으로 돌아 RLS 를 건너뛸 수 있어서(원문·작업자 이름이 새어 나갈 길이 생김).
--       "기기마다 가장 최근 기록"은 앱이 아래 색인으로 바로 읽습니다(아래 '앱이 지킬 것').
--       이 표에는 자산번호·시리얼·작업자 이름·부품 사양, 원문 표에는 PC 정보 수집 원문(컴퓨터 이름·사용자 이름이 섞일 수 있음)이 들어갑니다.
--
-- 앱이 지킬 것(이 파일이 막지 못하는 코드 쪽 약속 — lib/overhaulSpec/store.ts·rawStore.ts):
--   · 넣기는 insert 만. 23505 = "이미 있음"으로 처리(upsert·on conflict 안 씀).
--     까닭: "같은 기기·같은 날 하나" 열쇠가 부분 유일 색인(취소한 기록은 빼고 셈)이라 PostgREST on_conflict 로 고를 수 없음(42P10).
--     어느 열쇠에 걸렸는지는 오류 message 의 색인 이름으로만 구분(it_overhaul_specs_asset_day_uq / it_overhaul_specs_sheet_fp_uq).
--     오류 details 에는 자산번호 값이 들어가므로 로그·응답·화면에 details 를 내보내지 말 것(code·색인 이름만).
--   · 여러 줄을 한 번에 넣다가 한 줄이라도 23505 면 그 묶음 전체가 안 들어감 → 들여오기는 지문·열쇠로 미리 거른 뒤 넣고,
--     23505 가 나면 그 묶음만 한 줄씩 다시.
--   · 원문 표는 기록을 넣은 뒤 같은 id 로 넣음(spec_id = 기록 id). "나중 것으로 바꾸기"(M6)는 원문 표를 spec_id 로 upsert(기본 열쇠라 on conflict 됨).
--   · 읽기는 1000줄 넘음(옛 기록만 약 1,050) → .order().range() 페이지로 끝까지. 칸은 필요한 것만(mirror_written 은 거울 실행 때만).
--     기기마다 가장 최근 = .in('asset_key', 100개씩).is('voided_at', null).order(asset_key).order(overhaul_date desc nulls last).order(created_at desc) → 열쇠마다 첫 줄.
--   · 문자열 칸은 not null default '' — null 을 보내면 23502. 길이·값 목록은 lib/overhaulSpec/config.ts(OVERHAUL_FIELD_MAX 등)와 같음 — 넣기 전에 서버가 검사.
--   · 동시 수정 확인은 DB 가 준 updated_at 문자열 그대로 .eq(JS Date 로 바꾸면 µs 가 잘려 늘 충돌).
--
-- 되돌리기(롤백) — **실행 금지 예시**(정말 지워야 할 때 팀장과 확인한 뒤에만). 색인·트리거·검사도 같이 지워집니다.
--   !! 이 표가 오버홀 기록의 **원본**입니다. 지우는 순간 앱에서 붙여 넣은 기록·원문·위치 기록이 영구히 사라집니다.
--      시트 거울을 켜기 전(①단계)에 앱에만 저장한 기록은 시트에도 없습니다.
--      지우기 전에 Table Editor 에서 두 표를 CSV 로 내보내 두세요(원문 표 CSV 는 직원 이름이 섞일 수 있으니 보관 주의).
--      IT재고 시트·오버홀 시트는 이 표와 따로라 그대로 남습니다. !!
--   drop table if exists public.it_overhaul_spec_raw;
--   drop table if exists public.it_overhaul_specs;
--   notify pgrst, 'reload schema';
-- (public.set_updated_at() 함수는 다른 표들도 쓰므로 지우지 않습니다.)
-- ==================================================================


-- ------------------------------------------------------------------
-- 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤)
--   (가) updated_at 함수 public.set_updated_at() 이 이미 있으면 다른 파일들(schema.sql 등)과 같은 내용인지
--        — 아래 create or replace 가 다른 표 여러 개가 쓰는 함수를 조용히 바꾸지 않게.
--   (나) 두 이름이 표가 아닌 것(뷰 등)으로 있으면
--   (다) 표가 이미 있으면(create table if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뜀)
--        칸 이름·종류·not null·기본값 있음 여부 + 기본 열쇠·원문 → 기록 연결.
--   처음 실행이면 표가 없어 (다)는 건너뜀. 다시 실행이면 이 파일이 만든 모양이라 늘 통과.
--   (나중 블록이 칸을 더해도 그대로 통과 — 여기 목록의 칸만 봄)
-- ------------------------------------------------------------------
do $$
declare
  bad     text;
  t       text;
  rk      "char";
  fn_ret  oid;
  fn_lang text;
  fn_src  text;
begin
  -- (가) updated_at 함수
  if to_regprocedure('public.set_updated_at()') is not null then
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
  end if;

  -- (나) 같은 이름이 표가 아닌 것으로
  foreach t in array array['it_overhaul_specs', 'it_overhaul_spec_raw'] loop
    rk := null;
    select c.relkind into rk from pg_class c where c.oid = to_regclass('public.' || t);
    if rk is not null and rk not in ('r', 'p') then
      raise exception '% 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', t;
    end if;
  end loop;

  -- (다-1) 기록 표
  if to_regclass('public.it_overhaul_specs') is not null then
    select string_agg(
             w.col || coalesce(
               ' (지금: ' || format_type(a.atttypid, a.atttypmod)
                 || case when a.attnotnull then ' not null' else '' end
                 || case when a.atthasdef then ' default' else '' end || ')',
               ' (칸 없음)'),
             ', ' order by w.ord)
      into bad
      from (values
        ( 1, 'id',                'uuid',                     true,  true ),
        ( 2, 'asset_id',          'text',                     true,  true ),
        ( 3, 'asset_key',         'text',                     true,  true ),
        ( 4, 'raw_asset_id',      'text',                     true,  true ),
        ( 5, 'overhaul_date',     'date',                     false, false),
        ( 6, 'category',          'text',                     true,  true ),
        ( 7, 'gubun',             'text',                     true,  true ),
        ( 8, 'os',                'text',                     true,  true ),
        ( 9, 'cpu',               'text',                     true,  true ),
        (10, 'board',             'text',                     true,  true ),
        (11, 'memory',            'text',                     true,  true ),
        (12, 'gpu',               'text',                     true,  true ),
        (13, 'ssd',               'text',                     true,  true ),
        (14, 'hdd',               'text',                     true,  true ),
        (15, 'power',             'text',                     true,  true ),
        (16, 'case_name',         'text',                     true,  true ),
        (17, 'worker',            'text',                     true,  true ),
        (18, 'spec_label',        'text',                     true,  true ),
        (19, 'spec_unknown',      'text[]',                   true,  true ),
        (20, 'serial_raw',        'text',                     true,  true ),
        (21, 'serial_check',      'text',                     true,  true ),
        (22, 'raw_format',        'text',                     true,  true ),
        (23, 'raw_hash',          'text',                     true,  true ),
        (24, 'parse_version',     'integer',                  true,  true ),
        (25, 'source',            'text',                     true,  false),
        (26, 'sheet_fingerprint', 'text',                     false, false),
        (27, 'sheet_row_hint',    'integer',                  false, false),
        (28, 'mirror_state',      'text',                     true,  true ),
        (29, 'mirror_claimed_at', 'timestamp with time zone', false, false),
        (30, 'mirror_written',    'jsonb',                    true,  true ),
        (31, 'mirror_note',       'text',                     true,  true ),
        (32, 'mirrored_at',       'timestamp with time zone', false, false),
        (33, 'stock_spec_at',     'timestamp with time zone', false, false),
        (34, 'placed_location',   'text',                     true,  true ),
        (35, 'placed_at',         'timestamp with time zone', false, false),
        (36, 'created_by',        'text',                     true,  true ),
        (37, 'voided_at',         'timestamp with time zone', false, false),
        (38, 'voided_by',         'text',                     true,  true ),
        (39, 'void_reason',       'text',                     true,  true ),
        (40, 'created_at',        'timestamp with time zone', true,  true ),
        (41, 'updated_at',        'timestamp with time zone', true,  true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = 'public.it_overhaul_specs'::regclass
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or (w.def and not a.atthasdef);

    if bad is null and not exists (
      select 1 from pg_constraint
       where conrelid = 'public.it_overhaul_specs'::regclass and contype = 'p'
         and conkey = array[(select attnum from pg_attribute
                              where attrelid = 'public.it_overhaul_specs'::regclass and attname = 'id')]::int2[]
    ) then
      bad := 'id 기본 열쇠 없음';
    end if;

    if bad is not null then
      raise exception '오버홀 기록 표(it_overhaul_specs)가 이미 다른 모양으로 있어요 — %. 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;
  end if;

  -- (다-2) 원문 표
  if to_regclass('public.it_overhaul_spec_raw') is not null then
    select string_agg(
             w.col || coalesce(
               ' (지금: ' || format_type(a.atttypid, a.atttypmod)
                 || case when a.attnotnull then ' not null' else '' end
                 || case when a.atthasdef then ' default' else '' end || ')',
               ' (칸 없음)'),
             ', ' order by w.ord)
      into bad
      from (values
        (1, 'spec_id',    'uuid',                     true, false),
        (2, 'raw_text',   'text',                     true, false),
        (3, 'created_at', 'timestamp with time zone', true, true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = 'public.it_overhaul_spec_raw'::regclass
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or (w.def and not a.atthasdef);

    if bad is null and not exists (
      select 1 from pg_constraint
       where conrelid = 'public.it_overhaul_spec_raw'::regclass and contype = 'p'
         and conkey = array[(select attnum from pg_attribute
                              where attrelid = 'public.it_overhaul_spec_raw'::regclass and attname = 'spec_id')]::int2[]
    ) then
      bad := 'spec_id 기본 열쇠 없음';
    end if;

    if bad is null and to_regclass('public.it_overhaul_specs') is not null and not exists (
      select 1 from pg_constraint
       where conrelid = 'public.it_overhaul_spec_raw'::regclass and contype = 'f'
         and confrelid = 'public.it_overhaul_specs'::regclass
    ) then
      bad := '기록 표로 이어지는 연결(spec_id → it_overhaul_specs.id) 없음';
    end if;

    if bad is not null then
      raise exception '오버홀 원문 표(it_overhaul_spec_raw)가 이미 다른 모양으로 있어요 — %. 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;
  end if;
end
$$;


-- ------------------------------------------------------------------
-- 오버홀 기록 — 한 줄 = 기기 하나·하루 한 번의 측정. 서버만 씀(lib/overhaulSpec/store.ts).
--   시트 칸 ↔ 이 표 칸: A↔overhaul_date(`yyyy. m. d` 글자) · B↔asset_id · C↔gubun · D↔os · E↔cpu · F↔board · G↔memory
--   · H↔gpu · I↔ssd · J↔hdd · K↔power · L↔case_name · M↔worker · N↔it_overhaul_spec_raw.raw_text · P↔spec_label · Q↔serial_raw
--   (O 소요시간·R 작업내역·S 난이도는 앱과 무관). 짝 표 원본은 lib/overhaulSpec/config.ts OVERHAUL_SHEET_DB_MAP.
-- ------------------------------------------------------------------
create table if not exists public.it_overhaul_specs (
  id                uuid primary key default gen_random_uuid(),

  asset_id          text not null default '',        -- 자산번호 적힌 그대로(앞뒤 공백만 뗌). '' = 번호 없음
  asset_key         text not null default '',        -- 찾기 열쇠: NFKC·띄어쓰기 없앰·대문자(config overhaulAssetKey). '' = 번호 없음
  raw_asset_id      text not null default '',        -- 원문 속 자산번호(새 판 [자산번호] 그대로 · 호스트네임 판·옛 판은 호스트네임이 자산번호 꼴일 때만 — 컴퓨터 이름은 안 넣음). 사람이 고친 번호와 다르면 화면 노랑
  overhaul_date     date,                            -- 오버홀한 날(한국 날짜). null = 시트 날짜 글자를 못 읽음(같은 기기·같은 날 열쇠에서 빠짐)
  category          text not null default '',        -- '' | 노트북 | 데스크탑 — 저장할 때 IT재고에서 본 품목

  gubun             text not null default '',        -- 시트 C 구분
  os                text not null default '',        -- D
  cpu               text not null default '',        -- E
  board             text not null default '',        -- F 메인보드(제조사 및 모델)
  memory            text not null default '',        -- G
  gpu               text not null default '',        -- H 그래픽카드
  ssd               text not null default '',        -- I
  hdd               text not null default '',        -- J
  power             text not null default '',        -- K POWER/배터리(사람이 적음 — 줄바꿈 있음)
  case_name         text not null default '',        -- L 케이스(사람이 적음 — 줄바꿈 있음)
  worker            text not null default '',        -- M 작업자(= IT재고 오버홀 담당자)
  spec_label        text not null default '',        -- P 사양 6조각 CPU/세대/RAM/SSD/HDD/그래픽. '' = 못 정함(IT재고 B 안 씀)
  spec_unknown      text[] not null default '{}',    -- 자신 없던 조각 이름(CPU·세대·RAM·SSD·HDD·그래픽 중)
  serial_raw        text not null default '',        -- Q 원문 S/N 줄 그대로
  serial_check      text not null default '',        -- 저장할 때 시리얼 판정(참고 — 화면은 늘 지금 IT재고로 다시 계산)

  raw_format        text not null default 'none',    -- 원문 판: new([자산번호]) | hostname([호스트네임]) | old(PC 정보 보고서) | other | none(원문 없음)
  raw_hash          text not null default '',        -- 원문 정리 뒤 sha256(hex 64자, config overhaulRawCanonical). '' = 원문 없음
  parse_version     integer not null default 1,      -- 원문 읽기 규칙 판(규칙을 고치면 올림 — 다시 비교·다시 읽기 기준)
  source            text not null,                   -- 처음 들어온 곳: app(앱 붙여넣기) | sheet(시트 들여오기). 기본값 없음 — 빼먹으면 23502

  -- 시트 거울(전환기 — 시트를 끊으면 안 씀)
  sheet_fingerprint text,                            -- 연결된 시트 줄 지문 sha256(asset_key|A 날짜 글자|raw_hash). null = 시트 줄 없음/모름
  sheet_row_hint    integer,                         -- 마지막으로 본 시트 줄 번호(참고만 — 줄이 밀리면 지문으로 다시 찾음)
  mirror_state      text not null default 'off',     -- pending | writing | done | conflict | error | off. 기본 off(코드가 빼먹어도 시트에 안 붙음)
  mirror_claimed_at timestamptz,                     -- writing 으로 차지한 때(5분 넘으면 다음 실행이 시트를 다시 읽어 판단 — M13)
  mirror_written    jsonb not null default '{}'::jsonb, -- 앱이 시트에 마지막으로 쓴 값 {칸 글자: 값}. N(원문)·O·R·S 는 넣지 않음(검사)
  mirror_note       text not null default '',        -- 거울 결과 code·칸 이름만(값·원문·자산번호 금지)
  mirrored_at       timestamptz,                     -- 거울 마지막으로 끝난 때

  -- IT재고 쓰기 결과(참고 — 판정은 늘 IT재고 지금 값으로)
  stock_spec_at     timestamptz,                     -- 이 기록 사양으로 IT재고 B 를 바꾼 때
  placed_location   text not null default '',        -- 위치 적기로 IT재고 J 에 쓴 선반
  placed_at         timestamptz,

  created_by        text not null default '',        -- 앱에서 저장한 사람(작업자와 다를 수 있음). 시트 들여오기는 ''
  voided_at         timestamptz,                     -- 취소(진짜 삭제 없음 — M19). 취소한 기록은 같은 기기·같은 날 열쇠에서 빠짐
  voided_by         text not null default '',
  void_reason       text not null default '',

  created_at        timestamptz not null default now(),
  -- 동시 수정 확인용(트리거가 모든 update 에서 갱신). 비교는 DB 가 준 문자열 그대로 .eq
  updated_at        timestamptz not null default now()
);


-- ------------------------------------------------------------------
-- 원문 — 기록 하나에 원문 하나(spec_id = 기록 id). 서버 rawStore.ts 만 읽고 씀. 브라우저·로그로 안 보냄(M15).
--   원문은 정리한 글자(config overhaulRawCanonical — CRLF→LF·줄 끝 공백 뗌) — raw_hash 가 이 글자의 sha256.
--   기록을 지우면 원문도 같이 지워짐(on delete cascade) — 앱은 기록을 지우지 않음(취소만).
-- ------------------------------------------------------------------
create table if not exists public.it_overhaul_spec_raw (
  spec_id    uuid primary key references public.it_overhaul_specs(id) on delete cascade,
  raw_text   text not null,
  created_at timestamptz not null default now()
);


-- ------------------------------------------------------------------
-- 색인
-- ------------------------------------------------------------------
-- 논리 열쇠(M5): 기기 하나 하루 한 기록 — 취소 안 됐고 번호·날짜가 있는 것만. 두 번째 insert = 23505("이미 있음").
-- 부분 색인이라 on conflict(PostgREST on_conflict)로는 못 고름(42P10) → 앱은 insert + 23505.
create unique index if not exists it_overhaul_specs_asset_day_uq
  on public.it_overhaul_specs (asset_key, overhaul_date)
  where asset_key <> '' and overhaul_date is not null and voided_at is null;

-- 시트 줄 연결: 같은 시트 줄을 두 번 들여오지 않음(취소한 기록도 그 줄 지문을 계속 가짐 → 다시 안 들여옴)
create unique index if not exists it_overhaul_specs_sheet_fp_uq
  on public.it_overhaul_specs (sheet_fingerprint)
  where sheet_fingerprint is not null;

-- 기기마다 가장 최근 기록(날짜 → 같으면 나중에 만든 것 — M17) 찾기
create index if not exists it_overhaul_specs_asset_latest_idx
  on public.it_overhaul_specs (asset_key, overhaul_date desc nulls last, created_at desc)
  where voided_at is null;

-- 최근 기록 목록(날짜순)
create index if not exists it_overhaul_specs_recent_idx
  on public.it_overhaul_specs (overhaul_date desc nulls last, created_at desc)
  where voided_at is null;

-- 거울 할 일(못 적은 것·진행 중·충돌·실패)만
create index if not exists it_overhaul_specs_mirror_todo_idx
  on public.it_overhaul_specs (mirror_state, mirror_claimed_at)
  where mirror_state in ('pending', 'writing', 'conflict', 'error');


-- ------------------------------------------------------------------
-- 검사 — 같은 이름으로 지우고 다시 만듦(값 목록·길이를 바꾸면 이 파일을 고쳐 다시 실행 — lib/overhaulSpec/config.ts 와 같이).
-- DO 블록 하나 = 한 트랜잭션 → 지우고 다시 만드는 사이에 검사 없는 틈이 없고, 중간에 실패하면 전부 원래대로.
-- ------------------------------------------------------------------
do $$
begin
  -- 값 목록(config.ts OVERHAUL_CATEGORIES·SOURCES·RAW_FORMATS·MIRROR_STATES·SERIAL_CHECKS 와 같음)
  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_category_check;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_category_check
    check (category in ('', '노트북', '데스크탑'));

  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_source_check;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_source_check
    check (source in ('app', 'sheet'));

  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_raw_format_check;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_raw_format_check
    check (raw_format in ('new', 'hostname', 'old', 'other', 'none'));

  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_mirror_state_check;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_mirror_state_check
    check (mirror_state in ('pending', 'writing', 'done', 'conflict', 'error', 'off'));

  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_serial_check_check;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_serial_check_check
    check (serial_check in ('', 'same', 'close', 'generic', 'stock_empty', 'paste_empty', 'different', 'not_found'));

  -- 자신 없던 조각 이름만(빈 배열 허용, null 원소·다른 글자 금지 — null 원소는 <@ 가 거짓이 됨)
  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_spec_unknown_check;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_spec_unknown_check
    check (spec_unknown <@ array['CPU', '세대', 'RAM', 'SSD', 'HDD', '그래픽']::text[]);

  -- 찾기 열쇠 모양: 영문 소문자·띄어쓰기 없음, 번호가 있으면 열쇠도 있음(둘 다 비거나 둘 다 있음)
  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_asset_key_check;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_asset_key_check
    check (asset_key !~ '[a-z[:space:]]' and ((asset_id = '') = (asset_key = '')));

  -- 원문 지문(hex 64자 또는 빈 값) · 시트 줄 지문(hex 64자 또는 null)
  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_hash_check;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_hash_check
    check (raw_hash ~ '^([0-9a-f]{64})?$'
           and (sheet_fingerprint is null or sheet_fingerprint ~ '^[0-9a-f]{64}$'));

  -- 날짜·숫자 범위(연도 오타는 화면 "날짜 이상"이 따로 — 여기는 말도 안 되는 값만)
  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_range_check;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_range_check
    check ((overhaul_date is null or overhaul_date between date '2015-01-01' and date '2099-12-31')
           and parse_version between 0 and 1000
           and (sheet_row_hint is null or sheet_row_hint >= 2));

  -- 거울 기록: 앱이 쓴 값은 {칸 글자: 값} 객체, 원문(N)·O·R·S 칸은 넣지 않음(원문은 원문 표에만 — M15)
  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_mirror_written_check;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_mirror_written_check
    check (jsonb_typeof(mirror_written) = 'object'
           and not (mirror_written ?| array['N', 'O', 'R', 'S'])
           and pg_column_size(mirror_written) <= 16384);

  -- 거울 상태가 맞는지: 진행 중(writing)이면 차지한 때가 있음, 끝남(done)이면 시트 줄 지문이 있음
  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_mirror_state_shape;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_mirror_state_shape
    check ((mirror_state <> 'writing' or mirror_claimed_at is not null)
           and (mirror_state <> 'done' or sheet_fingerprint is not null));

  -- 취소에는 이유가 있어야
  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_void_check;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_void_check
    check (voided_at is null or void_reason <> '');

  -- 글자 길이(config.ts OVERHAUL_FIELD_MAX 와 같음 — 실측 최대의 약 2~5배)
  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_lengths;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_lengths
    check (char_length(asset_id) <= 60 and char_length(asset_key) <= 60 and char_length(raw_asset_id) <= 60
           and char_length(gubun) <= 60 and char_length(os) <= 100 and char_length(cpu) <= 200
           and char_length(board) <= 200 and char_length(memory) <= 300 and char_length(gpu) <= 300
           and char_length(ssd) <= 300 and char_length(hdd) <= 300
           and char_length(power) <= 300 and char_length(case_name) <= 300 and char_length(worker) <= 40
           and char_length(spec_label) <= 60 and char_length(serial_raw) <= 100
           and char_length(mirror_note) <= 300 and char_length(placed_location) <= 30
           and char_length(created_by) <= 40 and char_length(voided_by) <= 40 and char_length(void_reason) <= 200);

  -- 원문 길이(붙여넣기 조각 하나 최대 = 20,000자, 실측 최대 2,319자)
  alter table public.it_overhaul_spec_raw drop constraint if exists it_overhaul_spec_raw_len;
  alter table public.it_overhaul_spec_raw add constraint it_overhaul_spec_raw_len
    check (char_length(raw_text) between 1 and 20000);
end
$$;


-- ------------------------------------------------------------------
-- updated_at 자동 갱신(schema.sql 의 것과 내용이 똑같음 — 없을 때를 대비해 다시 만들어 둠. 위 (가)에서 같은지 먼저 확인함)
-- 원문 표는 넣은 뒤 거의 안 바뀌어 updated_at 이 없음.
-- ------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists it_overhaul_specs_set_updated_at on public.it_overhaul_specs;
create trigger it_overhaul_specs_set_updated_at
  before update on public.it_overhaul_specs
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근.
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated 권한을 자동으로 주므로 명시적으로 회수)
-- ------------------------------------------------------------------
alter table public.it_overhaul_specs    enable row level security;
alter table public.it_overhaul_spec_raw enable row level security;

revoke all on table public.it_overhaul_specs    from anon, authenticated;
revoke all on table public.it_overhaul_spec_raw from anon, authenticated;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on table public.it_overhaul_specs    is '오버홀 사양 기록(원본) — 한 줄 = 기기 하나·하루 한 번의 측정. 시트 오버홀사양은 들여오기·거울만. 서버만 씀(lib/overhaulSpec/store.ts)';
comment on table public.it_overhaul_spec_raw is '오버홀 사양 원문(PC 정보 수집 출력 — 컴퓨터·사용자 이름이 섞일 수 있음). 기록 하나에 하나. 서버 rawStore.ts 만, 브라우저·로그로 안 보냄';

comment on column public.it_overhaul_specs.asset_key         is '찾기 열쇠(NFKC·띄어쓰기 없앰·대문자). 취소 안 된 기록 중 (asset_key, overhaul_date) 하나 — it_overhaul_specs_asset_day_uq';
comment on column public.it_overhaul_specs.raw_asset_id      is '원문 [자산번호] 값(새 판만). 사람이 고친 asset_id 와 다르면 화면 노랑';
comment on column public.it_overhaul_specs.overhaul_date     is '오버홀한 날(한국 날짜) — 시트 A 글자 yyyy. m. d. null = 시트 날짜를 못 읽음';
comment on column public.it_overhaul_specs.spec_label        is '사양 6조각 CPU/세대/RAM/SSD/HDD/그래픽(시트 P·IT재고 B 꼴). 빈 값 = 못 정함(IT재고 B 안 씀)';
comment on column public.it_overhaul_specs.raw_hash          is '원문 정리 글자의 sha256(hex). 같은 측정인지 확인용';
comment on column public.it_overhaul_specs.source            is '처음 들어온 곳: app(앱 붙여넣기) / sheet(시트 들여오기)';
comment on column public.it_overhaul_specs.sheet_fingerprint is '연결된 시트 줄 지문 sha256(asset_key|A 날짜 글자|raw_hash) — 같은 시트 줄 두 번 들여오기 막음(취소해도 유지)';
comment on column public.it_overhaul_specs.mirror_state      is '시트 거울: off(안 붙임·기본) / pending / writing(차지) / done / conflict(사람 칸과 다름) / error';
comment on column public.it_overhaul_specs.mirror_written    is '앱이 시트에 마지막으로 쓴 값 {칸 글자: 값} — 다음 채우기 때 사람이 고친 칸인지 비교. 원문 N·O·R·S 없음';
comment on column public.it_overhaul_specs.mirror_note       is '거울 결과 code·칸 이름만(값 없음)';
comment on column public.it_overhaul_specs.voided_at         is '취소(진짜 삭제 없음). 취소한 기록은 같은 기기·같은 날 열쇠에서 빠짐, 시트에 쓴 줄은 안 지움';
comment on column public.it_overhaul_spec_raw.raw_text       is '정리한 원문(CRLF→LF·줄 끝 공백 뗌, 1~20,000자). raw_hash 의 재료';

notify pgrst, 'reload schema';


-- ==================================================================
-- 블록 B (2026-12-10) — 소요시간(오버홀에 걸린 시간, 분 단위)
--   사용자: "오버홀 날짜는 나오는데 얼마나 걸렸는지 쓰는 란이 없네".
--   시트 '오버홀사양' O 칸 '소요시간'과 짝(그 칸은 지금까지 0줄 — 거울은 아직 이 칸을 안 씀).
--   null = 안 적음. 1분 ~ 72시간(4,320분) — 앱 lib/overhaulSpec/workTime.ts WORK_MINUTES_MAX 와 같은 값.
--   이 블록만 실행해도 되고, 파일 전체를 다시 실행해도 됩니다(칸이 있으면 건너뜀·검사는 이름으로 확인).
--   데이터를 바꾸는 문장 없음. 블록 B 전에는 앱이 소요시간 적기만 숨기고 나머지는 그대로 됩니다.
-- ==================================================================
alter table public.it_overhaul_specs add column if not exists work_minutes integer;

do $$
declare
  typ text;
begin
  select format_type(a.atttypid, a.atttypmod) into typ
    from pg_attribute a
   where a.attrelid = 'public.it_overhaul_specs'::regclass
     and a.attname = 'work_minutes'
     and a.attnum > 0
     and not a.attisdropped;
  if typ is distinct from 'integer' then
    raise exception 'it_overhaul_specs.work_minutes 칸이 다른 모양(%)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', coalesce(typ, '없음');
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.it_overhaul_specs'::regclass
       and conname = 'it_overhaul_specs_work_minutes_check'
  ) then
    alter table public.it_overhaul_specs
      add constraint it_overhaul_specs_work_minutes_check
      check (work_minutes is null or work_minutes between 1 and 4320);
  end if;
end $$;

comment on column public.it_overhaul_specs.work_minutes is '소요시간(분) — 사람이 적음(붙여넣기 미리보기·최근 기록). null = 안 적음. 1~4320(72시간). 시트 O 소요시간과 짝(거울은 아직 안 씀)';

notify pgrst, 'reload schema';


-- ==================================================================
-- 블록 C (2026-12-12) — MAC 주소(랜카드 물리 주소)
--   사용자: "맥아이피도 추가되었어 MAC IP 추가로 들어가게 해줘" — PC 정보 수집 스크립트 출력에
--   [MAC 주소] 토막이 새로 생겼습니다. **MAC 만** 넣습니다(IP 는 안 읽음 — 사용자 결정).
--   랜카드가 여러 개면 전부(앱이 한 줄 글로 합쳐 넣음. 예: AA:BB:CC:DD:EE:FF, A1:B2:C3:D4:E5:F6).
--   시트 '오버홀사양' R 칸 'MAC IP'와 짝(거울이 이 칸을 쓰기 전까지는 앱 DB 에만 쌓입니다).
--   다른 글자 칸(os·cpu·board …)과 같은 모양 — text not null default ''(null 을 보내면 23502).
--   빈 값('') = 원문에 MAC 토막이 없거나 못 읽음. 길이는 200자까지(앱 OVERHAUL_FIELD_MAX 와 같은 값).
--   이 블록만 실행해도 되고, 파일 전체를 다시 실행해도 됩니다(칸이 있으면 건너뜀·검사는 이름으로 확인).
--   데이터를 바꾸는 문장 없음(insert·update·delete 없음) — 이미 있는 줄은 기본값 빈 글자로 보입니다.
--   블록 C 전에는 앱이 MAC 주소만 빼고 그대로 저장합니다(42703/PGRST204 + 칸 이름으로 판정).
-- ==================================================================
alter table public.it_overhaul_specs add column if not exists mac_address text not null default '';

do $$
declare
  typ text;
  nn  boolean;
  def boolean;
begin
  select format_type(a.atttypid, a.atttypmod), a.attnotnull, a.atthasdef
    into typ, nn, def
    from pg_attribute a
   where a.attrelid = 'public.it_overhaul_specs'::regclass
     and a.attname = 'mac_address'
     and a.attnum > 0
     and not a.attisdropped;
  if typ is distinct from 'text' or nn is distinct from true or def is distinct from true then
    raise exception 'it_overhaul_specs.mac_address 칸이 다른 모양(%)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.',
      coalesce(typ || case when nn then ' not null' else ' (null 허용)' end
                   || case when def then ' default' else ' (기본값 없음)' end, '칸 없음');
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.it_overhaul_specs'::regclass
       and conname = 'it_overhaul_specs_mac_address_check'
  ) then
    alter table public.it_overhaul_specs
      add constraint it_overhaul_specs_mac_address_check
      check (char_length(mac_address) <= 200);
  end if;
end $$;

comment on column public.it_overhaul_specs.mac_address is 'MAC 주소(랜카드 물리 주소) — 원문 [MAC 주소] 토막, 랜카드가 여러 개면 전부. IP 는 안 넣음. 빈 값 = 없음/못 읽음. 시트 ''오버홀사양'' R 칸 ''MAC IP''와 짝';

notify pgrst, 'reload schema';
