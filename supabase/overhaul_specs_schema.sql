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


-- ==================================================================
-- 블록 D (2026-12-15) — CMD 창구로 받은 사양 원문함(기록이 된 것·손볼 것) — 새 표 it_overhaul_inbox
--
-- ※ 위 블록(본문·B·C)을 이미 실행한 DB 는 **이 블록만** 복사해서 SQL Editor 에서 한 번 실행하세요(New query 에 붙여넣고 Run).
--   파일 전체를 다시 실행해도 결과는 같습니다(앞 블록들도 두 번 실행 안전) — 그래도 이 블록만이 빠르고 덜 헷갈립니다. 순서표 47번.
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase** SQL Editor 입니다. CS 앱·메신저·영업웹 쪽이 아닙니다. !!
--
-- **블록 C(45번 — MAC 주소)와 상관없습니다.** 이 블록은 it_overhaul_specs 의 **id 하나만** 가리키고,
--   그 표에 칸을 더하지도 읽지도 않습니다(mac_address·work_minutes 를 쓰는 줄이 한 줄도 없음)
--   → 45번을 아직 안 한 DB 에서도, 45번 뒤에도 똑같이 돌아갑니다. 순서표 '먼저' = **36번(본문)** 하나뿐.
--
-- 무엇을 위한 블록인가(쉬운 말):
--   오버홀한 PC 에서 수집 스크립트가 창구(POST /api/export/overhaul/collect)로 **사양 원문을 바로 올립니다.**
--   그 PC 에는 파일을 하나도 안 남기므로(파이프로만 보냄) **올라온 원문의 유일한 사본이 이 표**입니다.
--   it_overhaul_inbox — 올라온 원문 한 덩어리(기기 한 대) = 한 줄.
--     · 바로 기록이 된 것      → state 'done' + spec_id(어느 기록이 됐는지) + done_via 'collect'
--     · 기록을 못 만든 것      → state 'new' + problem(이유 코드) — 사람이 /overhaul 화면에서 [담기] → [미리보기] → [저장]
--     · 쓸모 없어 치운 것      → state 'void'(보관 — 진짜 삭제 없음. **같은 글이 다시 올라와도 안 받음** — 2026-12-17 사용자 결정)
--   설계: docs/tasks/2026-12-15-overhaul-collect.md (§0 결정표 → §2-3 처리 순서 → §2-4 손볼 것 → §3 칸).
--   **올리는 길은 구글시트·IT재고에 한 글자도 안 씁니다**(시트 등록 🔁·선반 위치는 나중에 사람이 화면에서).
--   it_overhaul_specs 에는 **새 칸을 만들지 않습니다** — "사람이 아직 안 봤음"은 이 표의 state·done_via 로 충분하고,
--   source 값 목록은 'app'|'sheet' 그대로입니다(창구가 만든 기록도 source = 'app').
--   데이터를 바꾸는 문장 없음(insert·update·delete 없음). 기존 표(기록·원문)는 바꾸지 않습니다 — 새 표가 기록 표를 가리키기만.
--
-- 실행 전에도 앱이 도나요: 네. 지금 돌고 있는 앱은 이 표를 모릅니다(먼저 실행해도 그대로).
--   이 기능 판이 이 블록보다 먼저 배포되면 창구는 **503 no_table**(아무 기록도 안 만듦 — 반쪽 상태 금지),
--   화면은 "SQL 먼저 — 받은 원문함 표(47번)를 아직 안 만들었어요" 띠. 붙여넣기·저장·시트 거울·위치 적기는 그대로 됩니다.
--
-- 먼저 있어야 하는 것: 이 파일 **본문**(36번 — 기록 표 it_overhaul_specs + updated_at 함수 public.set_updated_at).
--   없으면 맨 앞 확인에서 아무것도 바꾸기 전에 쉬운 말로 멈춥니다.
-- 여러 번 실행해도 안전합니다: create table if not exists / create index if not exists / drop trigger if exists /
--   검사는 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션 — 틈 없고, 중간에 실패하면 그 블록 전부 원래대로).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 검사·트리거를 같은 이름으로 지우고 바로 다시 만드는 줄
--   (drop constraint if exists · drop trigger if exists) 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
-- 맨 앞 확인에서 멈추는 경우: 본문(36번)이 없음 · updated_at 함수가 없거나 내용이 다름 · 이 이름이 표가 아닌 것(뷰 등)으로 있음 ·
--   표가 이미 다른 모양(칸·기본 열쇠·지문 유일·기록 연결)으로 있음 · 색인·열쇠 이름이 이미 다른 것에 쓰여 있음.
--
-- 보안: 다른 it_* 대장과 같은 모델 — RLS 켜고 **정책은 만들지 않음** + anon·authenticated 권한 회수
--   → 서버(관리자 키, service_role)로만. 정책·grant·뷰를 만들지 않습니다(뷰는 anon 권한이 자동으로 붙고 RLS 를 건너뜀).
--   기본 열쇠가 uuid 라 번호 시퀀스가 없어 시퀀스 권한 회수는 필요 없습니다.
--   개인정보: **raw_text 는 수집 스크립트 출력 원문**이라 컴퓨터 이름·사용자 이름이 섞일 수 있습니다(기록 원문 표와 같은 수준).
--     → 목록·로그·창구 응답·오류 문구에 **절대 싣지 말 것**. asset_hint(자산번호 힌트)·done_by·voided_by(사람 이름 20~40자)만 화면에.
--
-- 앱이 지킬 약속(이 블록이 막지 못하는 코드 쪽 — lib/overhaulSpec/collectStore.ts **한 파일만** 이 표를 읽고 씁니다):
--   · 표 없음 판정은 42P01/PGRST205 **만**(권한 오류 42501 등을 "없음"으로 보지 말 것) → 창구 503 no_table·화면 "SQL 먼저".
--   · 담기는 insert — 같은 글(raw_hash)이 이미 있으면 23505. 묶음으로 넣다가 한 줄이라도 23505 면 그 묶음 전체가 안 들어가므로
--     **지문으로 먼저 거른 뒤** 넣고, 그래도 23505 가 나면 그 묶음만 한 줄씩 다시(기록 표와 같은 방식).
--   · 목록 select 에 **raw_text 를 적지 말 것**(그래서 text_chars 칸을 따로 둠 — "2,310자"는 이 칸으로 보여 줌).
--     원문이 브라우저로 가는 길은 [담기](readInboxTexts — 사람이 고른 줄만) 하나뿐.
--   · 글자 칸은 not null default '' 또는 기본값 없음 — null 을 보내면 23502(batch_id·batch_index·raw_text·raw_hash·text_chars·
--     raw_format·charset 은 기본값이 없어 빼먹으면 바로 걸립니다).
--   · 'done' 으로 바꿀 때 done_at·done_via 를 **같은 update 에서**(검사가 막음 — 23514), problem 도 같은 update 에서 비울 것
--     (problem 비우기는 검사가 아니라 약속 — 안 비우면 '기록됨'인데 이유가 남아 헷갈립니다).
--   · 'void' 로 바꿀 때 voided_at 을 같은 update 에서(검사). 되살림은 state 만 'new' 로 — voided_at·voided_by 는 지난 기록으로 남겨 둡니다.
--   · spec_id 는 **쓴 뒤 표시**일 뿐입니다. 기록을 지우면(앱은 안 지움 — 취소만) 이 칸만 null 이 되고 줄은 남습니다(on delete set null).
--     그래서 "done 이면 spec_id 가 있다"는 검사를 **일부러 만들지 않았습니다** — 그 검사가 있으면 set null 이 막혀 기록 지우기가 실패합니다.
--   · 동시 수정 확인은 DB 가 준 updated_at 문자열 그대로 .eq(JS Date 로 바꾸면 µs 가 잘려 늘 충돌 — 다른 표와 같음).
--   · 오류는 로그·응답·화면에 **code 만**(Supabase 오류 details 에는 줄 값 — 원문 — 이 통째로 들어갑니다).
--   · 폭주 막기(창구): state='new' 가 200줄 이상이면 429 inbox_full · 최근 10분에 받은 줄이 60줄 이상이면 429 rate_limited.
--   · 진짜 삭제 없음: 이 표에 delete 를 쓰는 코드를 만들지 말 것(치우기 = state 'void').
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 필요하면 팀장이 sql-review 를 거쳐 한 번만.
--   !! 이 표가 **CMD 로 올라온 원문의 유일한 사본**입니다(오버홀 PC 에는 파일을 안 남김).
--      지우면 아직 기록이 안 된 '손볼 것' 원문이 영구히 사라집니다(이미 기록이 된 것은 it_overhaul_specs·it_overhaul_spec_raw 에 남음).
--      지우기 전에 Table Editor 에서 CSV 로 내보내 두세요(원문에 컴퓨터·사용자 이름이 섞일 수 있으니 보관 주의). !!
--   먼저 셈: select count(*) from public.it_overhaul_inbox where state = 'new';
--   drop table if exists public.it_overhaul_inbox;
--   notify pgrst, 'reload schema';
--   (색인·트리거·검사는 표와 같이 지워짐. public.set_updated_at() 함수는 다른 표들도 쓰므로 지우지 않습니다.)
--   ※ 이 블록을 실행한 DB 에서 **본문(36번)의 되돌리기**(drop table it_overhaul_specs)는 이 표가 기록 표를 가리켜서 멈춥니다
--     (데이터가 조용히 지워지지는 않음) → 그때는 이 블록 되돌리기를 먼저.
-- ==================================================================


-- ------------------------------------------------------------------
-- D 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤, 읽기만)
--   (가) 본문(36번)의 기록 표가 있고 id 가 기본 열쇠인가(새 표가 가리킴 — 칸은 하나도 안 봄: 블록 B·C 와 무관)
--   (나) updated_at 함수가 있고 다른 파일들과 같은 내용인가(새 표 트리거가 씀 — 이 블록은 함수를 다시 만들지 않음)
--   (다) 이 이름이 표가 아닌 것(뷰 등)으로 있나
--   (라) 표가 이미 있으면(create table if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뜀)
--        칸 모양(종류 · not null · 기본값 있음/없음 — 둘 다 봄) · 기본 열쇠(id) · 지문 유일(raw_hash) · 기록 연결(set null)
--   (마) 색인·열쇠 이름이 이미 다른 것에 쓰였나(그대로 두면 아래 만들기가 중간에 실패)
--   처음 실행이면 표가 없어 (라)는 건너뜀. 다시 실행이면 이 블록이 만든 모양이라 늘 통과.
-- ------------------------------------------------------------------
do $$
declare
  bad     text;
  rk      "char";
  fn_ret  oid;
  fn_lang text;
  fn_src  text;
  ix      record;
begin
  -- (가) 본문(36번)의 기록 표
  if to_regclass('public.it_overhaul_specs') is null then
    raise exception '오버홀 기록 표(it_overhaul_specs)가 아직 없어요 — 이 파일 본문(순서표 36번)을 먼저 실행한 뒤 블록 D 를 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_overhaul_specs');
  if rk not in ('r', 'p')
     or not exists (
       select 1 from pg_constraint c
         join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
        where c.conrelid = 'public.it_overhaul_specs'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
    raise exception '오버홀 기록 표(it_overhaul_specs)가 표가 아니거나 id 기본 열쇠가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (나) updated_at 함수(본문 맨 앞 확인과 같은 기준)
  if to_regprocedure('public.set_updated_at()') is null then
    raise exception 'updated_at 함수(public.set_updated_at)가 없어요 — 이 파일 본문(순서표 36번)을 먼저 실행해 주세요. 아무것도 바꾸지 않았어요.';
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

  -- (다) 같은 이름이 표가 아닌 것으로
  rk := null;
  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_overhaul_inbox');
  if rk is not null and rk not in ('r', 'p') then
    raise exception 'it_overhaul_inbox 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (라) 받은 원문함 표
  if to_regclass('public.it_overhaul_inbox') is not null then
    bad := null;
    -- 기본값은 "있어야 함/없어야 함" 둘 다 봄 — 예: raw_hash·charset 에 기본값이 생기면 빼먹은 값이 조용히 들어감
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
        ( 2, 'batch_id',    'uuid',                     true,  false),
        ( 3, 'batch_index', 'integer',                  true,  false),
        ( 4, 'raw_text',    'text',                     true,  false),
        ( 5, 'raw_hash',    'text',                     true,  false),
        ( 6, 'text_chars',  'integer',                  true,  false),
        ( 7, 'raw_format',  'text',                     true,  false),
        ( 8, 'asset_hint',  'text',                     true,  true ),
        ( 9, 'charset',     'text',                     true,  false),
        (10, 'via',         'text',                     true,  true ),
        (11, 'received_at', 'timestamp with time zone', true,  true ),
        (12, 'state',       'text',                     true,  true ),
        (13, 'problem',     'text',                     true,  true ),
        (14, 'spec_id',     'uuid',                     false, false),
        (15, 'done_via',    'text',                     true,  true ),
        (16, 'done_at',     'timestamp with time zone', false, false),
        (17, 'done_by',     'text',                     true,  true ),
        (18, 'voided_at',   'timestamp with time zone', false, false),
        (19, 'voided_by',   'text',                     true,  true ),
        (20, 'updated_at',  'timestamp with time zone', true,  true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = 'public.it_overhaul_inbox'::regclass
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or a.atthasdef  <> w.def;

    if bad is not null then
      raise exception '받은 원문함 표(it_overhaul_inbox)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    -- 기본 열쇠 = id
    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_overhaul_inbox'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
      raise exception '받은 원문함 표(it_overhaul_inbox)에 기본 열쇠(id)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    -- 지문 유일(raw_hash) — 같은 글을 두 번 올려도 한 줄. 이게 없으면 다시 올릴 때마다 줄이 늘어남
    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'raw_hash' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_overhaul_inbox'::regclass and c.contype = 'u' and c.conkey = array[a.attnum]) then
      raise exception '받은 원문함 표(it_overhaul_inbox)에 지문 유일(raw_hash)이 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    -- 받은 원문 → 기록(기록을 지우면 이 칸만 비움 = on delete set null. restrict 면 기록 쪽이 막힘)
    if not exists (
         select 1
           from pg_constraint c
           join pg_attribute a  on a.attrelid  = c.conrelid  and a.attname  = 'spec_id' and a.attnum  > 0 and not a.attisdropped
           join pg_attribute fa on fa.attrelid = c.confrelid and fa.attname = 'id'      and fa.attnum > 0 and not fa.attisdropped
          where c.conrelid    = 'public.it_overhaul_inbox'::regclass
            and c.contype     = 'f'
            and c.confrelid   = 'public.it_overhaul_specs'::regclass
            and c.conkey      = array[a.attnum]
            and c.confkey     = array[fa.attnum]
            and c.confdeltype = 'n') then
      raise exception '받은 원문함 표(it_overhaul_inbox)에 기록 표로 이어 주는 연결(spec_id → it_overhaul_specs.id, 지우면 비움)이 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;

  -- (마) 색인·열쇠 이름: 있으면 이 표의 것이어야 함(표가 없는데 이 이름이 있으면 다른 것)
  for ix in
    select * from (values
      ('it_overhaul_inbox_pkey',         'it_overhaul_inbox'),
      ('it_overhaul_inbox_raw_hash_key', 'it_overhaul_inbox'),
      ('it_overhaul_inbox_new_idx',      'it_overhaul_inbox'),
      ('it_overhaul_inbox_state_recent_idx', 'it_overhaul_inbox')
    ) as v(name, tbl)
  loop
    if to_regclass('public.' || ix.name) is not null
       and not exists (select 1 from pg_index i
                        where i.indexrelid = to_regclass('public.' || ix.name)
                          and i.indrelid   = to_regclass('public.' || ix.tbl)) then
      raise exception '% 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', ix.name;
    end if;
  end loop;
end
$$;


-- ------------------------------------------------------------------
-- 받은 원문함 — 창구로 올라온 원문 한 덩어리(기기 한 대) = 한 줄.
--   lib/overhaulSpec/collectStore.ts 한 파일만 읽고 씀(창구 app/api/export/overhaul/collect · 화면 액션 app/overhaul/inboxActions.ts).
--   원문은 정리한 글자(config overhaulRawCanonical — BOM 뗌·CRLF→LF·줄 끝 공백 뗌) — raw_hash 가 이 글자의 sha256.
-- ------------------------------------------------------------------
create table if not exists public.it_overhaul_inbox (
  id          uuid not null default gen_random_uuid()
              constraint it_overhaul_inbox_pkey primary key,

  batch_id    uuid    not null,                 -- 한 번에 올린 묶음(여러 대여도 요청 하나) — 기본값 없음(빼먹으면 23502)
  batch_index integer not null,                 -- 그 묶음 안 몇 번째 조각인지(0부터)

  raw_text    text    not null,                 -- 받은 원문(정리한 글자, 1~20,000자). **오버홀 PC 에 파일이 없으니 여기가 유일한 사본**
                                                --   컴퓨터·사용자 이름이 섞일 수 있음 → 목록 select 에 넣지 말 것(로그·응답 금지)
  raw_hash    text    not null                  -- 원문 정리 글자의 sha256(hex 64자, rawStore.overhaulRawHash 그대로)
              constraint it_overhaul_inbox_raw_hash_key unique,  -- 같은 글을 두 번 올려도 한 줄(두 번째 insert = 23505)
  text_chars  integer not null,                 -- 원문 글자 수 — 목록이 raw_text 를 **안 읽고** "2,310자"를 보여 주려고
  raw_format  text    not null,                 -- 원문 판: new([자산번호]) | hostname([호스트네임]) | old(PC 정보 보고서) — paste.rawFormatOf
  asset_hint  text    not null default '',      -- 원문에서 읽은 자산번호 힌트(paste.rawAssetIdOf, 60자). '' = 번호를 못 읽음 → 목록 "번호 없음"
  charset     text    not null,                 -- 바이트를 어느 쪽으로 읽었는지: utf-8 | euc-kr (글자 깨짐 추적용 — 글은 안 남김)
  via         text    not null default 'cmd',   -- 어느 길로 올라왔나(지금은 cmd 하나 — 나중에 다른 길이 생길 때)
  received_at timestamptz not null default now(),

  state       text    not null default 'new',   -- new 손볼 것 | done 기록됨 | void 치움(보관 — 진짜 삭제 없음, 다시 올라와도 void 그대로 — 2026-12-17)
  problem     text    not null default '',      -- new 인 이유 코드(쉬운 말은 화면이): no_asset_id · unreadable · broken_text ·
                                                --   too_long · same_day · stock_read_failed · db_error. 값·원문·메시지를 넣지 말 것(검사 = 코드 꼴)
  spec_id     uuid                              -- **쓴 뒤 표시 — 어느 기록이 됐는지.** 기록을 지우면 이 칸만 비고 줄은 남음
              constraint it_overhaul_inbox_spec_id_fkey
              references public.it_overhaul_specs(id) on delete set null,
  done_via    text    not null default '',      -- '' 아직 | collect 창구가 바로 | screen 사람이 화면에서 [담기] → [저장]
  done_at     timestamptz,                      -- 기록이 된 때(state = done 이면 꼭 — 검사)
  done_by     text    not null default '',      -- 화면에서 저장한 사람 이름(40자). 창구는 '' (CMD 는 사람을 모름)
  voided_at   timestamptz,                      -- 치운 때(state = void 이면 꼭 — 검사). 되살려도 지난 기록으로 남겨 둠
  voided_by   text    not null default '',

  -- 동시 수정 확인용(트리거가 모든 update 에서 갱신 — DB 가 준 문자열 그대로 .eq)
  updated_at  timestamptz not null default now()
);


-- ------------------------------------------------------------------
-- 검사 — 같은 이름으로 지우고 다시 만듦(값 목록·한도를 바꾸면 이 블록을 고쳐 다시 실행 — 앱 lib/overhaulSpec/config.ts 와 같이).
-- DO 블록 하나 = 한 트랜잭션 → 틈 없음, 중간에 실패하면 전부 원래대로. 글자 수는 char_length(한글 한 글자 = 1).
-- 일부러 안 만든 검사: "state = done 이면 spec_id 가 있어야 함" — 그 검사가 있으면 기록을 지울 때 on delete set null 이
--   이 줄을 못 고쳐 기록 지우기가 통째로 실패합니다(머리 주석 '앱이 지킬 약속' 참고).
-- ------------------------------------------------------------------
do $$
begin
  -- 줄 상태 셋(앱 상수와 같은 글자)
  alter table public.it_overhaul_inbox drop constraint if exists it_overhaul_inbox_state_values;
  alter table public.it_overhaul_inbox add constraint it_overhaul_inbox_state_values
    check (state in ('new', 'done', 'void'));

  -- 원문 판 — 머리말이 있는 조각만 담음(paste.rawFormatOf 의 other·none 은 담지 않음 → 창구가 400 no_header)
  alter table public.it_overhaul_inbox drop constraint if exists it_overhaul_inbox_raw_format_values;
  alter table public.it_overhaul_inbox add constraint it_overhaul_inbox_raw_format_values
    check (raw_format in ('new', 'hostname', 'old'));

  -- 어느 쪽으로 읽었나(설계 §2-2 — 머리말이 보이는 쪽을 고름)
  alter table public.it_overhaul_inbox drop constraint if exists it_overhaul_inbox_charset_values;
  alter table public.it_overhaul_inbox add constraint it_overhaul_inbox_charset_values
    check (charset in ('utf-8', 'euc-kr'));

  alter table public.it_overhaul_inbox drop constraint if exists it_overhaul_inbox_done_via_values;
  alter table public.it_overhaul_inbox add constraint it_overhaul_inbox_done_via_values
    check (done_via in ('', 'collect', 'screen'));

  -- 지문은 hex 64자(빈 값 없음 — 원문이 있어야 줄이 생김)
  alter table public.it_overhaul_inbox drop constraint if exists it_overhaul_inbox_raw_hash_form;
  alter table public.it_overhaul_inbox add constraint it_overhaul_inbox_raw_hash_form
    check (raw_hash ~ '^[0-9a-f]{64}$');

  -- 원문 길이(붙여넣기 조각 하나 최대 = 20,000자 — 원문 표 it_overhaul_spec_raw 와 같은 한도)
  alter table public.it_overhaul_inbox drop constraint if exists it_overhaul_inbox_raw_text_len;
  alter table public.it_overhaul_inbox add constraint it_overhaul_inbox_raw_text_len
    check (char_length(raw_text) between 1 and 20000);

  -- 글자 수는 보여 주기용 숫자(세는 자리가 달라도 막지 않게 범위만 봄 — raw_text 와 같은지는 검사하지 않음)
  alter table public.it_overhaul_inbox drop constraint if exists it_overhaul_inbox_text_chars_range;
  alter table public.it_overhaul_inbox add constraint it_overhaul_inbox_text_chars_range
    check (text_chars between 1 and 20000);

  -- 묶음 안 자리(한 번에 40조각까지 — 한도를 올려도 안 걸리게 넉넉히)
  alter table public.it_overhaul_inbox drop constraint if exists it_overhaul_inbox_batch_index_range;
  alter table public.it_overhaul_inbox add constraint it_overhaul_inbox_batch_index_range
    check (batch_index between 0 and 999);

  -- 이유·길은 **코드 꼴만**(영문 소문자·숫자·밑줄) — 사람 말·값·원문이 들어오지 못하게. 이유는 빈 값 허용(= 이유 없음)
  alter table public.it_overhaul_inbox drop constraint if exists it_overhaul_inbox_problem_form;
  alter table public.it_overhaul_inbox add constraint it_overhaul_inbox_problem_form
    check (problem ~ '^[a-z0-9_]{0,40}$');

  alter table public.it_overhaul_inbox drop constraint if exists it_overhaul_inbox_via_form;
  alter table public.it_overhaul_inbox add constraint it_overhaul_inbox_via_form
    check (via ~ '^[a-z0-9_]{1,20}$');

  -- 글자 길이(앱 OVERHAUL_FIELD_MAX 와 같은 값 — asset_hint 60 · 이름 40)
  alter table public.it_overhaul_inbox drop constraint if exists it_overhaul_inbox_lengths;
  alter table public.it_overhaul_inbox add constraint it_overhaul_inbox_lengths
    check (char_length(asset_hint) <= 60
           and char_length(done_by) <= 40
           and char_length(voided_by) <= 40);

  -- 기록됨이면 언제·어느 길로인지 같이(spec_id 는 일부러 안 봄 — 위 주석)
  alter table public.it_overhaul_inbox drop constraint if exists it_overhaul_inbox_done_shape;
  alter table public.it_overhaul_inbox add constraint it_overhaul_inbox_done_shape
    check (state <> 'done' or (done_at is not null and done_via <> ''));

  -- 치움이면 언제인지(되살림은 state 만 바꿈 — voided_at 은 남겨 둬도 됨)
  alter table public.it_overhaul_inbox drop constraint if exists it_overhaul_inbox_void_shape;
  alter table public.it_overhaul_inbox add constraint it_overhaul_inbox_void_shape
    check (state <> 'void' or voided_at is not null);
end
$$;


-- ------------------------------------------------------------------
-- 색인
-- ------------------------------------------------------------------
-- 손볼 것 목록·"손볼 것 n건"·폭주 막기(state='new' 가 200줄 이상이면 그만 받음) — 가장 자주 읽는 길
create index if not exists it_overhaul_inbox_new_idx
  on public.it_overhaul_inbox (received_at desc)
  where state = 'new';

-- 접힌 "받은 것 전부"(상태별 최근 50줄)
create index if not exists it_overhaul_inbox_state_recent_idx
  on public.it_overhaul_inbox (state, received_at desc);

-- (최근 10분에 받은 줄 세기는 표가 작아 훑어도 됩니다 — 많이 쌓이면 received_at 색인을 따로 만들 것.
--  spec_id 로 거슬러 찾는 길도 지금은 없음 — 기록은 지우지 않고 취소만 하므로 연결 확인이 거의 안 돌아감)


-- ------------------------------------------------------------------
-- updated_at 자동 갱신 — 본문과 같은 함수(맨 앞 확인에서 내용이 같은지 봤음 — 이 블록은 함수를 다시 만들지 않음)
-- ------------------------------------------------------------------
drop trigger if exists it_overhaul_inbox_set_updated_at on public.it_overhaul_inbox;
create trigger it_overhaul_inbox_set_updated_at
  before update on public.it_overhaul_inbox
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근(본문과 같은 방식).
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated 권한을 자동으로 주므로 명시적으로 회수. 시퀀스 없음 — 회수할 것 없음)
-- ------------------------------------------------------------------
alter table public.it_overhaul_inbox enable row level security;

revoke all on table public.it_overhaul_inbox from anon, authenticated;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on table  public.it_overhaul_inbox             is 'CMD 창구로 받은 오버홀 사양 원문함 — 올라온 원문 한 덩어리(기기 한 대) = 한 줄. 기록이 됐으면 done + spec_id, 아니면 new + problem(손볼 것). 진짜 삭제 없음(치움 = void). 서버 lib/overhaulSpec/collectStore.ts 만 읽고 씀';
comment on column public.it_overhaul_inbox.batch_id    is '한 번에 올린 묶음(요청 하나) — 여러 대를 한 번에 올려도 묶음 하나';
comment on column public.it_overhaul_inbox.raw_text    is '받은 원문(정리한 글자, 1~20,000자). 오버홀 PC 에 파일이 없으니 여기가 유일한 사본 — 컴퓨터·사용자 이름이 섞일 수 있어 목록 select·로그·응답에 넣지 말 것([담기] 때만 브라우저로)';
comment on column public.it_overhaul_inbox.raw_hash    is '원문 정리 글자의 sha256(hex 64자) — 같은 글을 두 번 올려도 한 줄(유일), 기록(it_overhaul_specs.raw_hash)과 잇는 열쇠';
comment on column public.it_overhaul_inbox.text_chars  is '원문 글자 수 — 목록이 raw_text 를 안 읽고 "2,310자"를 보여 주려고(보여 주기용 숫자)';
comment on column public.it_overhaul_inbox.raw_format  is '원문 판: new([자산번호]) / hostname([호스트네임]) / old(PC 정보 보고서) — paste.rawFormatOf';
comment on column public.it_overhaul_inbox.asset_hint  is '원문에서 읽은 자산번호 힌트(paste.rawAssetIdOf). 빈 값 = 못 읽음 → 화면 "번호 없음"';
comment on column public.it_overhaul_inbox.charset     is '바이트를 어느 쪽으로 읽었는지: utf-8 / euc-kr (글자 깨짐 추적 — 글자는 안 남김)';
comment on column public.it_overhaul_inbox.state       is 'new 손볼 것 / done 기록됨 / void 치움(보관 — 진짜 삭제 없음, 같은 글이 다시 올라오면 new 로 되살림)';
comment on column public.it_overhaul_inbox.problem     is 'new 인 이유 코드(쉬운 말은 화면이): no_asset_id / unreadable / broken_text / too_long / same_day / stock_read_failed / db_error. 코드 꼴만(값·원문 금지 — 검사)';
comment on column public.it_overhaul_inbox.spec_id     is '어느 기록(it_overhaul_specs)이 됐는지 — 쓴 뒤 표시. 기록을 지우면 이 칸만 비고 줄은 남음(on delete set null)';
comment on column public.it_overhaul_inbox.done_via    is '빈 값 아직 / collect 창구가 바로 / screen 사람이 화면에서 [담기] → [저장]';
comment on column public.it_overhaul_inbox.updated_at  is '동시 수정 확인(트리거) — DB 가 준 문자열 그대로 .eq';

notify pgrst, 'reload schema';


-- ==================================================================
-- 블록 E (2026-12-16) — 남의 기기(고객 소유 PC) 표시: device_owner · vendor_name · foreign_key
--
-- ※ 위 블록(본문·B·C·D)을 이미 실행한 DB 는 **이 블록만** 복사해서 SQL Editor 에서 한 번 실행하세요(New query 에 붙여넣고 Run).
--   파일 전체를 다시 실행해도 결과는 같습니다(앞 블록들도 두 번 실행 안전) — 그래도 이 블록만이 빠르고 덜 헷갈립니다. 순서표 51번.
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase** SQL Editor 입니다. CS 앱·메신저·영업웹 쪽이 아닙니다. !!
--
-- **블록 C(45번 — MAC 주소)·블록 D(47번 — 받은 원문함)와 상관없습니다.** 이 블록은 기록 표(it_overhaul_specs)에만 칸을 더하고
--   it_overhaul_inbox 는 읽지도 건드리지도 않습니다 → 45·47 을 아직 안 한 DB 에서도, 한 뒤에도 똑같이 돌아갑니다.
--   순서표 '먼저' = **36번(본문)** 하나뿐.
--
-- 무엇을 위한 블록인가(쉬운 말):
--   오버홀 수집 스크립트를 **고객 소유 PC**(유지보수 계약 거래처 기기)에서도 돌릴 수 있게 됩니다.
--   그 기록은 "남의 기기"로 표시해 **구글시트 '오버홀사양'·IT재고·영업웹 창구·판(기기 목록)에 한 글자도 안 보냅니다.**
--     device_owner  'ours' 우리 기기 / 'foreign' 남의 기기 — **남의 기기 표시는 이 칸 하나뿐**
--     vendor_name   업체명(남의 기기면 반드시 있고, 우리 기기면 반드시 빈 칸 — 아래 검사가 양쪽을 다 못 박음)
--     foreign_key   남의 기기 '같은 날 하나' 열쇠(업체열쇠|A:자산번호 · S:시리얼 · M:MAC 중 하나). 우리 기기는 늘 빈 칸
--   **자산번호는 남의 기기여도 버리지 않습니다**(사용자 2026-12-16: "남의 기기여도 유지보수 계약을 맺어서 자산번호를 부여할수도있어
--   입력이 있다면 버리지말아") → 남의 기기 번호가 **우리 번호와 겹칠 수 있고**, '같은 날 하나' 열쇠를 device_owner 로 가릅니다(아래 색인 둘).
--   설계: docs/tasks/2026-12-16-overhaul-foreign-device.md (§0 사용자 답 표 → §6 → §7-1).
--   데이터를 바꾸는 문장 없음(insert·update·delete 없음) — 이미 있는 줄은 전부 기본값 ours·빈 칸·빈 칸이 되어 아래 검사를 그대로 통과합니다
--   (2026-12-16 기준 약 1,050줄, 전부 우리 기기 — 옮겨 적을 데이터 없음. 그래서 not valid·나중 validate 가 필요 없습니다).
--
-- ★ 이 블록이 하는 일 가운데 하나는 **36번이 만든 색인 it_overhaul_specs_asset_day_uq 를 같은 이름으로 다시 만드는 것**입니다
--   (조건에 and device_owner = 'ours' 를 더함 — 그래야 '우리 A0001' 과 'OO상사 A0001' 이 같은 날 따로 저장됩니다).
--     · 이름이 같아서 점검 SQL(check_applied.sql) 36번은 **그대로 ✅** 입니다.
--     · 지우고 다시 만드는 일이 **DO 블록 하나(= 한 트랜잭션)** 안이라 "색인 없는 틈"이 없고, 중간에 실패하면 전부 원래대로 돌아갑니다.
--     · 새 조건은 옛 조건보다 **좁기만** 해서(조건이 하나 늘어남) 다시 만들 때 "이미 같은 열쇠가 있다"로 실패할 수 없습니다.
--
-- 실행 전에도 앱이 도나요: 네. 새 칸이 없으면 앱이 **그 칸만 빼고** 저장합니다(42703/PGRST204 + 칸 이름으로 판정 — 블록 C 와 같은 방식).
--   그동안 **남의 기기만** 기록이 안 만들어지고 '손볼 것'(no_vendor_column)으로 남습니다 — 표시할 칸이 없는데 만들면 우리 기기로 섞이기 때문입니다.
--   우리 기기 기록·시트 거울·IT재고 반영·위치 적기는 블록 E 전에도 그대로 됩니다.
--
-- 여러 번 실행해도 안전합니다: add column if not exists · 검사와 색인은 **같은 이름으로 지우고 바로 다시 만듦** — 전부 DO 블록 하나 안이라 틈이 없습니다.
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 방금 말한 drop constraint·drop index 줄 때문입니다
--   — 표·데이터는 지우지 않으니 그대로 실행하세요.
-- 맨 앞 확인에서 멈추는 경우(아무것도 바꾸기 전에 쉬운 말로): 본문(36번)이 없음 · 기록 표가 표가 아니거나 id 기본 열쇠가 없음 ·
--   색인이 쓰는 칸(asset_key·overhaul_date·voided_at)이 없음 · 새 칸 셋 중 하나가 다른 모양으로 이미 있음 ·
--   같은 날 색인이 없거나(36번 먼저) 다른 모양(유일이 아님·다른 칸)으로 있음 · 새 색인·검사 이름이 이미 다른 것에 쓰여 있음.
--
-- 보안: 새 표가 없어 RLS·권한은 그대로입니다(it_overhaul_specs 는 이미 RLS 켜짐 + anon·authenticated 회수 — 서버 관리자 키로만).
--   정책·grant·뷰를 만들지 않습니다. vendor_name 은 **업체 이름 한 칸만** — 사람 이름·연락처·주소를 넣지 말 것(앱이 걸러 넣음).
--
-- 앱이 지킬 약속(이 블록이 막지 못하는 코드 쪽 — 설계 §8 '불변식 F'):
--   · **asset_key(자산번호)로 좁히는 읽기는 전부 device_owner = 'ours' 로 같이 좁힌다**(lib/overhaulSpec/store.ts 의 oursOnly 한 곳).
--     남의 기기 번호가 우리 번호와 같아도 판·IT재고·시트 거울·영업웹 기기 상세에 섞이지 않게 하는 **유일한** 장치입니다(DB 는 번호를 안 막음).
--   · 남의 기기 기록은 mirror_state 를 **'off'** 로 넣는다(시트에 영영 안 붙음) — 새 상태값을 만들지 말 것.
--   · 'ours'·'foreign' 글자는 lib/overhaulSpec/owner.ts 한 곳에만.
--   · 블록 E 전(칸 없음)에는 남의 기기를 기록으로 만들지 않는다(손볼 것 no_vendor_column — 블록 D 의 problem 은 코드 꼴만 보므로 SQL 불필요).
--   · 길이·값 목록은 lib/overhaulSpec/config.ts·owner.ts 와 같음(넘으면 23514) — 넣기 전에 서버가 먼저 검사.
--   · 오류는 로그·응답·화면에 **code 만**(Supabase 오류 details 에는 줄 값 — 업체명·자산번호 — 이 통째로 들어갑니다).
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 필요하면 팀장이 sql-review 를 거쳐 한 번만.
--   !! 칸을 지우면 "남의 기기" 표시가 사라져 그 기록들이 **우리 기기로 섞입니다** — 시트 거울·IT재고·영업웹으로 샐 수 있어요.
--      먼저 셈: select count(*) from public.it_overhaul_specs where device_owner = 'foreign';
--      0 이 아니면 그 기록을 먼저 화면에서 [취소]하거나 CSV 로 내보낸 뒤에만. !!
--   -- (가) 색인을 36번 모양으로 되돌리기 — '우리 A0001' 과 '남의 A0001' 이 같은 날 있으면 23505 로 멈춥니다(먼저 한쪽을 취소)
--   drop index if exists public.it_overhaul_specs_foreign_day_uq;
--   drop index if exists public.it_overhaul_specs_asset_day_uq;
--   create unique index it_overhaul_specs_asset_day_uq
--     on public.it_overhaul_specs (asset_key, overhaul_date)
--     where asset_key <> '' and overhaul_date is not null and voided_at is null;
--   -- (나) 검사 넷·칸 셋
--   alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_device_owner_values;
--   alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_vendor_owner_match;
--   alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_foreign_key_shape;
--   alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_owner_lengths;
--   alter table public.it_overhaul_specs drop column if exists foreign_key;
--   alter table public.it_overhaul_specs drop column if exists vendor_name;
--   alter table public.it_overhaul_specs drop column if exists device_owner;
--   notify pgrst, 'reload schema';
-- ==================================================================


-- ------------------------------------------------------------------
-- E 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤). **읽기만** — 표 안의 줄은 한 줄도 안 읽습니다(카탈로그만).
--   (가) 본문(36번)의 기록 표가 있고, 표이고, id 기본 열쇠가 있나 + 색인이 쓰는 칸(asset_key·overhaul_date·voided_at)이 있나
--   (나) 새 칸 셋이 이미 있으면 모양(text · not null · 기본값 있음)이 맞나
--   (다) 같은 날 색인(it_overhaul_specs_asset_day_uq)이 **이 표의 유일 색인**이고 칸이 (asset_key, overhaul_date) 인가
--        — 없으면 36번부터, 다른 모양이면 멈춤(이 블록이 그 이름으로 다시 만들기 때문)
--   (라) 새 색인 이름이 이미 다른 것에 쓰였나 · 새 검사 이름이 이미 검사가 아닌 것(연결·열쇠)으로 있나
--   이 블록은 트리거·함수를 만들지 않으므로 updated_at 함수는 보지 않습니다(36번이 이미 만들어 두었고 그대로 씁니다).
--   처음 실행이면 (나)는 건너뜀. 다시 실행이면 이 블록이 만든 모양이라 늘 통과.
-- ------------------------------------------------------------------
do $$
declare
  rk   "char";
  ct   "char";
  bad  text;
  miss text;
  def  text;
  nm   text;
begin
  -- (가) 본문(36번)의 기록 표
  if to_regclass('public.it_overhaul_specs') is null then
    raise exception '오버홀 기록 표(it_overhaul_specs)가 아직 없어요 — 이 파일 본문(순서표 36번)을 먼저 실행한 뒤 블록 E 를 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_overhaul_specs');
  if rk not in ('r', 'p')
     or not exists (
       select 1 from pg_constraint c
         join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
        where c.conrelid = 'public.it_overhaul_specs'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
    raise exception '오버홀 기록 표(it_overhaul_specs)가 표가 아니거나 id 기본 열쇠가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- 색인이 쓰는 칸(본문 36번이 만든 것)
  select string_agg(w.col, ', ' order by w.ord) into miss
    from (values (1, 'asset_key'), (2, 'overhaul_date'), (3, 'voided_at')) as w(ord, col)
   where not exists (select 1 from pg_attribute a
                      where a.attrelid = 'public.it_overhaul_specs'::regclass
                        and a.attname = w.col and a.attnum > 0 and not a.attisdropped);
  if miss is not null then
    raise exception '오버홀 기록 표에 칸이 없어요(%) — 이 파일 본문(순서표 36번)을 먼저 실행해 주세요. 아무것도 바꾸지 않았어요.', miss;
  end if;

  -- (나) 새 칸 셋이 이미 다른 모양으로 있나(없으면 아래에서 만듦)
  select string_agg(w.col || ' (지금: ' || format_type(a.atttypid, a.atttypmod)
                      || case when a.attnotnull then ' not null' else ' (null 허용)' end
                      || case when a.atthasdef then ' default' else ' (기본값 없음)' end || ')',
                    ', ' order by w.ord)
    into bad
    from (values (1, 'device_owner'), (2, 'vendor_name'), (3, 'foreign_key')) as w(ord, col)
    join pg_attribute a
      on a.attrelid = 'public.it_overhaul_specs'::regclass
     and a.attname = w.col and a.attnum > 0 and not a.attisdropped
   where format_type(a.atttypid, a.atttypmod) <> 'text'
      or not a.attnotnull
      or not a.atthasdef;
  if bad is not null then
    raise exception 'it_overhaul_specs 에 새 칸이 다른 모양으로 이미 있어요 — % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;

  -- (다) 같은 날 색인 — 이 블록이 같은 이름으로 다시 만들기 때문에 먼저 모양을 봄
  if to_regclass('public.it_overhaul_specs_asset_day_uq') is null then
    raise exception '우리 기기 같은 날 색인(it_overhaul_specs_asset_day_uq)이 없어요 — 이 파일 본문(순서표 36번)을 먼저 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  if not exists (select 1 from pg_index i
                  where i.indexrelid = to_regclass('public.it_overhaul_specs_asset_day_uq')
                    and i.indrelid   = 'public.it_overhaul_specs'::regclass) then
    raise exception 'it_overhaul_specs_asset_day_uq 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  def := regexp_replace(lower(pg_get_indexdef(to_regclass('public.it_overhaul_specs_asset_day_uq'))), '\s', '', 'g');
  if position('createuniqueindex' in def) <> 1
     or position('(asset_key,overhaul_date)where' in def) = 0 then
    raise exception '우리 기기 같은 날 색인이 36번·블록 E 와 다른 모양이에요 — 지금: % — 블록 E 는 이 색인을 같은 이름으로 다시 만들기 때문에 멈췄어요. 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.',
      pg_get_indexdef(to_regclass('public.it_overhaul_specs_asset_day_uq'));
  end if;

  -- (라) 새 색인 이름이 이미 다른 것에 쓰였나
  if to_regclass('public.it_overhaul_specs_foreign_day_uq') is not null
     and not exists (select 1 from pg_index i
                      where i.indexrelid = to_regclass('public.it_overhaul_specs_foreign_day_uq')
                        and i.indrelid   = 'public.it_overhaul_specs'::regclass) then
    raise exception 'it_overhaul_specs_foreign_day_uq 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- 새 검사 이름이 검사가 아닌 것(연결·열쇠 등)으로 있나 — 아래에서 이름으로 지우고 다시 만들기 때문
  foreach nm in array array['it_overhaul_specs_device_owner_values',
                            'it_overhaul_specs_vendor_owner_match',
                            'it_overhaul_specs_foreign_key_shape',
                            'it_overhaul_specs_owner_lengths'] loop
    ct := null;
    select c.contype into ct
      from pg_constraint c
     where c.conrelid = 'public.it_overhaul_specs'::regclass and c.conname = nm;
    if ct is not null and ct <> 'c' then
      raise exception '% 라는 이름이 검사(check)가 아닌 것으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', nm;
    end if;
  end loop;
end
$$;


-- ------------------------------------------------------------------
-- 칸 셋 + 검사 넷 + 색인 둘 — **DO 블록 하나 = 한 트랜잭션.**
--   색인을 지우고 다시 만드는 사이에 다른 접속이 끼어들 틈이 없고(지우기가 표를 잠금), 중간에 실패하면 전부 원래대로.
--   다시 실행하면 같은 자리에 같은 모양으로 다시 만들 뿐이라 결과가 같습니다(기존 줄은 안 건드림).
-- ------------------------------------------------------------------
do $$
begin
  -- 칸(이미 있으면 그대로 둠 — 기존 줄은 기본값 ours·빈 칸·빈 칸으로 보입니다)
  alter table public.it_overhaul_specs add column if not exists device_owner text not null default 'ours';
  alter table public.it_overhaul_specs add column if not exists vendor_name  text not null default '';
  alter table public.it_overhaul_specs add column if not exists foreign_key  text not null default '';

  -- 값 목록(앱 lib/overhaulSpec/owner.ts 의 OWNER_OURS·OWNER_FOREIGN 과 같은 글자)
  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_device_owner_values;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_device_owner_values
    check (device_owner in ('ours', 'foreign'));

  -- 업체명이 있다 ⟺ 남의 기기 (한 줄로 양쪽을 다 못 박음 — 사람 머릿속 규칙 "우리 자산이 아니면 업체명을 적는다"와 글자 그대로 같음)
  --   · 남의 기기인데 업체명이 비면 23514 · 우리 기기인데 업체명이 있으면 23514
  --   · **자산번호(asset_id·asset_key)에 대한 검사는 일부러 없음** — 남의 기기도 유지보수 계약 번호를 가질 수 있음(사용자 2026-12-16).
  --     그래서 번호가 우리 번호와 겹칠 수 있고, 섞이지 않게 막는 것은 DB 가 아니라 앱의 불변식 F(머리 주석)입니다.
  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_vendor_owner_match;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_vendor_owner_match
    check ((device_owner = 'foreign') = (vendor_name <> ''));

  -- 우리 기기는 남의 기기 열쇠를 안 가짐. 남의 기기는 열쇠가 비어도 됨(= 그 줄만 같은 날 막기 없음 — 덜 막는 쪽이 안전)
  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_foreign_key_shape;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_foreign_key_shape
    check (device_owner <> 'ours' or foreign_key = '');

  -- 글자 길이(앱 config.ts OVERHAUL_FIELD_MAX 와 같은 값). 본문 36번의 it_overhaul_specs_lengths 와 **따로 둔 이유**:
  --   본문을 다시 실행하면 그 검사를 같은 이름으로 지우고 다시 만들기 때문에, 거기 끼워 넣으면 새 칸 검사가 조용히 사라집니다.
  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_owner_lengths;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_owner_lengths
    check (char_length(vendor_name) <= 60 and char_length(foreign_key) <= 120);

  -- ★ 우리 기기 '같은 날 하나' — 36번이 만든 색인을 **같은 이름으로** 다시 만듦(조건에 device_owner = 'ours' 를 더함).
  --   새 조건은 옛 조건보다 좁기만 해서 실패할 수 없지만, 만에 하나를 위해 쉬운 말 안내를 붙여 둡니다(그때는 전부 원래대로).
  begin
    drop index if exists public.it_overhaul_specs_asset_day_uq;
    create unique index it_overhaul_specs_asset_day_uq
      on public.it_overhaul_specs (asset_key, overhaul_date)
      where asset_key <> '' and overhaul_date is not null and voided_at is null
        and device_owner = 'ours';
  exception when unique_violation then
    raise exception '우리 기기 같은 날 색인(it_overhaul_specs_asset_day_uq)을 다시 만들 수 없어요 — 취소 안 된 기록 중 같은 자산번호·같은 날이 두 줄 이상 있어요. 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end;

  -- ★ 남의 기기 '같은 날 하나' — 열쇠는 업체열쇠|A:자산번호 · S:시리얼 · M:MAC 중 하나(앱 owner.ts foreignKeyOf).
  --   열쇠가 빈 줄(업체명만 있고 번호·시리얼·MAC 이 다 없음)은 색인에서 빠짐 = 같은 날 두 번 올려도 안 막힘(일부러).
  begin
    drop index if exists public.it_overhaul_specs_foreign_day_uq;
    create unique index it_overhaul_specs_foreign_day_uq
      on public.it_overhaul_specs (foreign_key, overhaul_date)
      where foreign_key <> '' and overhaul_date is not null and voided_at is null;
  exception when unique_violation then
    raise exception '남의 기기 같은 날 색인(it_overhaul_specs_foreign_day_uq)을 다시 만들 수 없어요 — 취소 안 된 기록 중 같은 업체·같은 기기·같은 날이 두 줄 이상 있어요. 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end;
end
$$;


-- 칸 설명(Supabase Table Editor 에 보임)
comment on column public.it_overhaul_specs.device_owner is '기기 주인: ours 우리 기기 / foreign 남의 기기(고객 소유 — 유지보수 계약 거래처). 남의 기기 표시는 이 칸 하나뿐이고 자산번호는 남의 기기여도 그대로 저장 — 섞이지 않게 막는 것은 앱(asset_key 로 좁히는 읽기를 전부 ours 로 같이 좁힘 — 불변식 F)';
comment on column public.it_overhaul_specs.vendor_name  is '업체명 — 남의 기기면 반드시 있고 우리 기기면 반드시 빈 칸(검사 it_overhaul_specs_vendor_owner_match 가 양쪽을 못 박음). 업체 이름 한 칸만(사람 이름·연락처·주소 금지), 60자';
comment on column public.it_overhaul_specs.foreign_key  is '남의 기기 같은 날 하나 열쇠: 업체열쇠|A:자산번호 또는 S:시리얼 또는 M:MAC(앱 owner.ts foreignKeyOf). 빈 값 = 그 줄만 같은 날 막기 없음. 우리 기기는 늘 빈 칸';

notify pgrst, 'reload schema';


-- ==================================================================
-- 블록 F (2026-12-16) — 오버홀 기기 목록에서 줄 치우기(숨기기): list_hidden 칸 하나
--
-- ※ 위 블록(본문·B·C·D·E)을 이미 실행한 DB 는 **이 블록만** 복사해서 SQL Editor 에서 한 번 실행하세요(New query 에 붙여넣고 Run).
--   파일 전체를 다시 실행해도 결과는 같습니다(앞 블록들도 두 번 실행 안전) — 그래도 이 블록만이 빠르고 덜 헷갈립니다. **순서표 56번.**
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase** SQL Editor 입니다. CS 앱·메신저·영업웹 쪽이 아닙니다. !!
--
-- **블록 B(38번)·C(45번)·D(47번)·E(51번)와 상관없습니다.** 이 블록은 기록 표(it_overhaul_specs)에 **칸 하나만** 더하고
--   색인·트리거·다른 검사는 한 글자도 건드리지 않습니다 — 특히 **블록 E 가 다시 만든 색인
--   it_overhaul_specs_asset_day_uq(조건 … and device_owner = 'ours')를 그대로 둡니다**(이 블록엔 drop index 가 없습니다).
--   순서표 '먼저' = **36번(본문)** 하나뿐.
--
-- 무엇을 위한 블록인가(쉬운 말):
--   /overhaul ③ '오버홀 기기 목록'에 손쓸 방법이 없는 줄(사양 다름 · 확인 필요 · 위치 적기)이 쌓입니다.
--   그 줄을 **목록에서만** 치웁니다(숨김) — 오버홀 기록은 그대로라 사양·MAC·작업자·소요시간·IT재고·구글시트·
--   영업웹 기기 상세(it-device/1)에 **한 글자도 안 바뀝니다**. 기록을 없애는 [취소](voided_at)와는 **전혀 다른 뜻**입니다.
--   사용자 결정(2026-12-16): ① 기한으로 저절로 되살리지 않음(까닭이 달라지면 다시 뜸) ② '위치 적기' 줄도 치울 수 있음
--   ③ 치울 때 까닭을 안 적어도 바로 치워짐(칩 하나가 저절로 붙음).
--   설계: docs/tasks/2026-12-16-overhaul-list-dismiss.md (§3 되살아나는 규칙 → §4-1 칸·모양).
--
-- 칸 하나: list_hidden jsonb not null default '{}'::jsonb — 칩마다 '치웠다는 쪽지' 하나.
--   {"specDiff": {"at": "2026-12-16T05:00:00.000Z", "by": "홍길동", "why": "그대로 둘래요", "key": "U5/225/16/512/X/내장<구분글자>i5/8/8/256/X/내장"}}
--     at   치운 때(글자 — ISO 시각)        by  치운 사람(없으면 빈 글자)
--     why  저절로 붙는 까닭 칩(나중에 · 그대로 둘래요 · 확인했어요)
--     key  치울 때 본 상태 지문(앱 lib/overhaulSpec/hide.ts hiddenKeyOf — 60자로 자름).
--          지금 지문과 다르면 앱이 숨김을 무시하고 **다시 보여 줍니다**(설계 R3 — 사양이 또 바뀜·위치 상태가 바뀜·확인 이유가 늘어남).
--   칩 열쇠는 place(위치 적기) · specDiff(사양 다름) · check(확인 필요) 셋뿐 — 칩마다 따로 숨깁니다(설계 R4).
--   {} = 아무것도 안 치움(기존 줄 전부 이 값). 새 기록은 늘 {} 라 **다시 오버홀하면 저절로 다시 뜹니다**(설계 R1 — 코드가 깜빡할 수 없음).
--   지문에 쓰는 보이지 않는 구분 글자(U+0001)는 jsonb 에 그대로 들어갑니다(jsonb 가 못 받는 것은 \u0000 하나뿐).
--
-- DB 검사는 **모양만**(값의 뜻은 앱 몫 — 글자가 바뀌어도 23514 가 안 나게):
--   · list_hidden 은 객체(object) · 통째로 1,000자까지(::text 기준 — 칩 셋을 다 채워도 500자 안팎이라 넉넉한 울타리)
--   · 열쇠는 place · specDiff · check 셋만(그 밖 열쇠가 하나라도 있으면 23514)
--   · 쪽지는 객체이고, 그 안 열쇠는 at · by · why · key 넷만, at 은 반드시 있는 글자, by·why·key 는 있으면 글자
--   · 지문 글자의 내용·길이, 칩 이름(why)의 글자는 **안 봄** — 앱이 먼저 자르고 거릅니다.
--
-- 색인은 **만들지 않습니다**(설계대로) — 목록을 그릴 때 그 기록 줄을 이미 통째로 읽고 있어 더 좁힐 필요가 없습니다.
-- 트리거도 그대로 — 본문 36번이 만든 updated_at 트리거가 이 칸을 고칠 때도 같이 돕니다(새로 만들지 않음).
--
-- 데이터를 바꾸는 문장 없음(insert·update·delete·truncate 없음) — 이미 있는 줄은 전부 기본값 {} 가 되어
--   아래 검사를 그대로 통과합니다(2026-12-16 기준 약 1,050줄). 그래서 not valid·나중 validate 가 필요 없습니다.
--
-- 실행 전에도 앱이 도나요: 네. 칸이 없으면 앱이 **그 칸만 빼고** 읽고 씁니다
--   (42703/PGRST204 + 낱말 경계 칸 이름일 때만 — 블록 C·E 와 같은 방식. lib/overhaulSpec/store.ts 의
--    OPTIONAL_COLUMN_GROUPS 에 hide: ['list_hidden'] 한 줄). 그동안 목록·판정·저장·위치 적기는 그대로이고,
--   치우기 단추 자리에만 "SQL 56번 먼저" 안내가 보입니다.
--
-- 여러 번 실행해도 안전합니다: add column if not exists · 검사는 **같은 이름으로 지우고 바로 다시 만듦**(전부 DO 블록 하나 안이라 틈 없음).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 방금 말한 drop constraint 줄 때문입니다
--   — 표·데이터·색인은 지우지 않으니 그대로 실행하세요.
-- 맨 앞 확인에서 멈추는 경우(아무것도 바꾸기 전에 쉬운 말로): 본문(36번)이 없음 · 기록 표가 표가 아님 ·
--   list_hidden 칸이 다른 모양(jsonb 아님·null 허용·기본값 없음)으로 이미 있음 · 새 검사 이름이 이미 검사가 아닌 것으로 있음.
--
-- 보안: 새 표가 없어 RLS·권한은 그대로입니다(it_overhaul_specs 는 본문 36번에서 이미 RLS 켜짐 + 정책 없음 +
--   anon·authenticated 권한 회수 → 서버 관리자 키(service_role)로만. 브라우저가 직접 읽는 길 없음).
--   이 블록은 정책·grant·뷰를 **다시 선언하지 않습니다**(확인만 — 다시 선언하면 그때그때 권한을 되살릴 위험이 있어서).
--   쪽지에는 **사람 이름 한 칸(by)과 사양 지문**만 들어갑니다 — 연락처·업체명·주소를 넣지 말 것(앱이 걸러 넣음).
--
-- 앱이 지킬 약속(이 블록이 막지 못하는 코드 쪽 — 설계 §4-3·§7):
--   · 이 칸을 OVERHAUL_VALUE_FIELDS · OVERHAUL_SHEET_DB_MAP · sheetSource.VALUE_COLS 에 **넣지 말 것**
--     (넣으면 시트 들여오기·거울이 이 칸을 읽거나 쓰려 합니다 — 구글시트로 샐 길).
--   · mirror_written 에 넣지 말 것(본문 검사가 막음) · EXPORT_COLS(영업웹 기기 상세)에 넣지 말 것 · ④ 최근 기록(recordView)과도 무관.
--   · 쓰기는 .eq('id', …).is('voided_at', null) + **화면이 본 updated_at 문자열 그대로** .eq
--     (DB 가 준 글자 그대로 — JS Date 로 바꾸면 µs 가 잘려 늘 충돌).
--   · 쪽지를 지울 때는 열쇠째 빼기(list_hidden - 'place'). {"place": null} 처럼 null 을 넣으면 23514 입니다.
--   · 같은 날 기록을 덮어 저장하면(replaceOverhaulRecord) 이 칸을 **같이 비움**(설계 R2).
--   · 남의 기기(device_owner = 'foreign') 줄에는 쓰지 말 것 — ③ 목록에 아예 안 들어옵니다(블록 E 불변식 F 와 무관).
--   · 오류는 로그·응답·화면에 **code 만**(Supabase 오류 details 에는 줄 값 — 자산번호·사양 — 이 통째로 들어갑니다).
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 필요하면 팀장이 sql-review 를 거쳐 한 번만.
--   칸을 지우면 "치웠다"는 쪽지만 사라져 그 줄들이 목록에 **다시 전부 보입니다**. 오버홀 기록·구글시트·IT재고는 그대로입니다.
--   alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_list_hidden_note_shape;
--   alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_list_hidden_shape;
--   alter table public.it_overhaul_specs drop column if exists list_hidden;
--   notify pgrst, 'reload schema';
-- ==================================================================


-- ------------------------------------------------------------------
-- F 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤). **읽기만** — 표 안의 줄은 한 줄도 안 읽습니다(카탈로그만).
--   (가) 본문(36번)의 기록 표가 있고, 표인가
--   (나) list_hidden 칸이 이미 있으면 모양(jsonb · not null · 기본값 있음)이 맞나
--   (다) 새 검사 두 이름이 이미 검사(check)가 아닌 것(연결·열쇠 등)으로 있나 — 아래에서 이름으로 지우고 다시 만들기 때문
--   색인·트리거·updated_at 함수는 보지 않습니다(이 블록이 만들지도 고치지도 않음).
--   처음 실행이면 (나)는 건너뜀. 다시 실행이면 이 블록이 만든 모양이라 늘 통과.
-- ------------------------------------------------------------------
do $$
declare
  rk  "char";
  ct  "char";
  bad text;
  nm  text;
begin
  -- (가) 본문(36번)의 기록 표
  if to_regclass('public.it_overhaul_specs') is null then
    raise exception '오버홀 기록 표(it_overhaul_specs)가 아직 없어요 — 이 파일 본문(순서표 36번)을 먼저 실행한 뒤 블록 F 를 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_overhaul_specs');
  if rk not in ('r', 'p') then
    raise exception '오버홀 기록 표(it_overhaul_specs)가 표가 아닌 것(뷰 등)으로 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (나) 새 칸이 이미 다른 모양으로 있나(없으면 아래에서 만듦)
  select 'list_hidden (지금: ' || format_type(a.atttypid, a.atttypmod)
           || case when a.attnotnull then ' not null' else ' (null 허용)' end
           || case when a.atthasdef then ' default' else ' (기본값 없음)' end || ')'
    into bad
    from pg_attribute a
   where a.attrelid = 'public.it_overhaul_specs'::regclass
     and a.attname = 'list_hidden'
     and a.attnum > 0
     and not a.attisdropped
     and (format_type(a.atttypid, a.atttypmod) <> 'jsonb' or not a.attnotnull or not a.atthasdef);
  if bad is not null then
    raise exception 'it_overhaul_specs 에 새 칸이 다른 모양으로 이미 있어요 — % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;

  -- (다) 새 검사 이름이 검사가 아닌 것으로 있나
  foreach nm in array array['it_overhaul_specs_list_hidden_shape',
                            'it_overhaul_specs_list_hidden_note_shape'] loop
    ct := null;
    select c.contype into ct
      from pg_constraint c
     where c.conrelid = 'public.it_overhaul_specs'::regclass and c.conname = nm;
    if ct is not null and ct <> 'c' then
      raise exception '% 라는 이름이 검사(check)가 아닌 것으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', nm;
    end if;
  end loop;
end
$$;


-- ------------------------------------------------------------------
-- 칸 하나 + 검사 둘 — **DO 블록 하나 = 한 트랜잭션.** 중간에 실패하면 전부 원래대로.
--   다시 실행하면 같은 자리에 같은 모양으로 다시 만들 뿐이라 결과가 같습니다(기존 줄은 안 건드림 — 검사만 다시 훑음).
--   검사 안의 case 는 **순서를 못 박으려고** 쓴 것입니다: and 로 늘어놓으면 Postgres 가 순서를 바꿀 수 있어,
--   객체가 아닌 값에 - 연산자가 먼저 닿으면 23514(검사 위반) 대신 엉뚱한 오류가 납니다.
-- ------------------------------------------------------------------
do $$
begin
  -- 칸(이미 있으면 그대로 둠 — 기존 줄은 기본값 {} 로 보입니다. 기본값이 고정값이라 표를 다시 쓰지 않아 빠릅니다)
  alter table public.it_overhaul_specs add column if not exists list_hidden jsonb not null default '{}'::jsonb;

  -- (1) 겉모양 — 객체 · 통째 1,000자 · 칩 열쇠 셋만(앱 lib/overhaulSpec/hide.ts 의 칩 열쇠와 같은 글자)
  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_list_hidden_shape;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_list_hidden_shape
    check (
      case
        when jsonb_typeof(list_hidden) is distinct from 'object'                       then false
        when char_length(list_hidden::text) > 1000                                     then false
        when list_hidden - array['place', 'specDiff', 'check']::text[] <> '{}'::jsonb  then false
        when (list_hidden ? 'place')
             and jsonb_typeof(list_hidden -> 'place')    is distinct from 'object'     then false
        when (list_hidden ? 'specDiff')
             and jsonb_typeof(list_hidden -> 'specDiff') is distinct from 'object'     then false
        when (list_hidden ? 'check')
             and jsonb_typeof(list_hidden -> 'check')    is distinct from 'object'     then false
        else true
      end);

  -- (2) 쪽지 안 모양 — 열쇠는 at·by·why·key 넷만, at 은 반드시 있는 글자, 나머지는 있으면 글자.
  --     칩이 없거나 객체가 아니면 여기서는 통과시키고 (1) 이 거절합니다(검사 순서를 Postgres 가 정하므로).
  alter table public.it_overhaul_specs drop constraint if exists it_overhaul_specs_list_hidden_note_shape;
  alter table public.it_overhaul_specs add constraint it_overhaul_specs_list_hidden_note_shape
    check (
      (case
         when jsonb_typeof(list_hidden -> 'place') is distinct from 'object' then true
         when (list_hidden -> 'place') - array['at', 'by', 'why', 'key']::text[] <> '{}'::jsonb then false
         when jsonb_typeof(list_hidden -> 'place' -> 'at') is distinct from 'string' then false
         when ((list_hidden -> 'place') ? 'by')  and jsonb_typeof(list_hidden -> 'place' -> 'by')  is distinct from 'string' then false
         when ((list_hidden -> 'place') ? 'why') and jsonb_typeof(list_hidden -> 'place' -> 'why') is distinct from 'string' then false
         when ((list_hidden -> 'place') ? 'key') and jsonb_typeof(list_hidden -> 'place' -> 'key') is distinct from 'string' then false
         else true
       end)
      and
      (case
         when jsonb_typeof(list_hidden -> 'specDiff') is distinct from 'object' then true
         when (list_hidden -> 'specDiff') - array['at', 'by', 'why', 'key']::text[] <> '{}'::jsonb then false
         when jsonb_typeof(list_hidden -> 'specDiff' -> 'at') is distinct from 'string' then false
         when ((list_hidden -> 'specDiff') ? 'by')  and jsonb_typeof(list_hidden -> 'specDiff' -> 'by')  is distinct from 'string' then false
         when ((list_hidden -> 'specDiff') ? 'why') and jsonb_typeof(list_hidden -> 'specDiff' -> 'why') is distinct from 'string' then false
         when ((list_hidden -> 'specDiff') ? 'key') and jsonb_typeof(list_hidden -> 'specDiff' -> 'key') is distinct from 'string' then false
         else true
       end)
      and
      (case
         when jsonb_typeof(list_hidden -> 'check') is distinct from 'object' then true
         when (list_hidden -> 'check') - array['at', 'by', 'why', 'key']::text[] <> '{}'::jsonb then false
         when jsonb_typeof(list_hidden -> 'check' -> 'at') is distinct from 'string' then false
         when ((list_hidden -> 'check') ? 'by')  and jsonb_typeof(list_hidden -> 'check' -> 'by')  is distinct from 'string' then false
         when ((list_hidden -> 'check') ? 'why') and jsonb_typeof(list_hidden -> 'check' -> 'why') is distinct from 'string' then false
         when ((list_hidden -> 'check') ? 'key') and jsonb_typeof(list_hidden -> 'check' -> 'key') is distinct from 'string' then false
         else true
       end));
end
$$;


-- 칸 설명(Supabase Table Editor 에 보임)
comment on column public.it_overhaul_specs.list_hidden is '오버홀 기기 목록에서 치운(숨긴) 칩별 쪽지 {place|specDiff|check: {at 치운 때, by 치운 사람, why 까닭 칩, key 치울 때 본 상태 지문}} — 목록 보기만 바뀜(기록·구글시트·IT재고·영업웹은 그대로, 취소 voided_at 와 다름). {} = 안 치움. 새 기록은 늘 {} 라 다시 오버홀하면 저절로 다시 보임, 지문이 달라져도 다시 보임';

notify pgrst, 'reload schema';
