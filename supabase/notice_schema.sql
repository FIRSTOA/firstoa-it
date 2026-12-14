-- ==================================================================
-- 공지 · 카톡 예약 — 표 3개 it_notices · it_notice_rules · it_notice_sends (2026-12-14)
--   순서표 43번 = 이 파일의 본문(맨 끝 "블록 W" 머리 줄 앞까지) · 순서표 44번 = 맨 끝 블록 W(예약 깨우는 장치)
--
-- 목적(쉬운 말):
--   /notice(공지 메뉴)에서 IT팀이 공지(제목 + 글 + 사진)를 정해 둔 카톡방에 **지금 바로** 또는
--   **매일·평일·요일·한 번 예약**으로 보내고, 보낸 기록·실패·"갔는지 모름"을 한 화면에서 보는 기능의 우리 기록입니다.
--     it_notices       공지 하나 = 한 줄(제목·글·보낼 방 열쇠·사진 앨범 열쇠). 진짜 삭제 없음 — 보관(archived_at).
--     it_notice_rules  예약 규칙 — 공지당 하나(켬/끔·요일·시각·시작/끝나는 날·다음 보낼 때 next_run_at·한 번 건너뛰기).
--     it_notice_sends  보낸 기록 — 회차 하나 = 한 줄(바로 보내기 한 번 = 한 줄, 예약 회차 하나 = 한 줄 — 건너뜀·놓침도 한 줄).
--                      회차 열쇠 occ_key 가 유일 → 두 번 누름·두 번 깨움이어도 줄 하나 = 카톡 한 번.
--   설계: docs/tasks/2026-12-11-notice-kakao.md (맨 위 "사용자 답" 2026-12-14 Q1~Q4 → §4 데이터 → §6 서버 흐름 → §10 NT1~NT22).
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다.
--    카톡 메신저(outbox)·CS 앱·영업웹 쪽 Supabase 에서 실행하지 마세요 — 거기엔 아무것도 만들지 않습니다. !!
--
-- 실행 방법(43번): Supabase SQL Editor → New query 에 **이 본문만**(맨 끝 "-- 블록 W (2026-12-14)" 줄 **앞까지**) 붙여넣고 Run, 한 번.
--   앱 배포 전·후 아무 때나.
--   !! 파일 전체를 붙여넣으면 블록 W(44번)까지 같이 돕니다 — Vault 값을 아직 안 넣었으면 블록 W 맨 앞 확인에서 멈추고,
--      SQL Editor 는 한 번 Run 을 한 묶음으로 처리해서 앞의 43번 내용까지 같이 취소될 수 있어요. 43번 범위만 복사하세요. !!
--
-- 실행 전에도 앱이 도나요: 네.
--   · 지금 돌고 있는 앱은 이 표들을 모릅니다 — 먼저 실행해도 그대로입니다.
--   · 공지 화면 판이 이 SQL 보다 먼저 배포되면 공지 화면만 "순서표 43번 SQL 먼저" 띠(표 없음 판정 42P01/PGRST205 만) — 다른 화면은 그대로.
--
-- 먼저 있어야 하는 것: 없음 — 세 표는 서로만 가리킴. updated_at 함수 public.set_updated_at() 은 이 파일이 같은 내용으로 다시 만듦
--   (supabase/schema.sql·receiving_report_schema.sql 과 글자까지 같은 함수 — 다른 표의 트리거도 그대로 씀).
--
-- 여러 번 실행해도 안전합니다: create table if not exists / create index if not exists / drop trigger if exists /
--   create or replace / 검사(check)는 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션 — 틈 없음, 중간에 실패하면 그 블록 전부 원래대로).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 검사·트리거를 같은 이름으로 지우고 바로 다시 만드는 줄
--   (drop constraint if exists · drop trigger if exists)과 아래 되돌리기 예시 글자 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
-- 맨 앞 확인에서 **아무것도 바꾸기 전에** 쉬운 말로 멈추는 경우: 세 이름이 표가 아닌 것(뷰 등)으로 있음 ·
--   표가 이미 다른 모양(칸·기본 열쇠·겹침 막기·연결)으로 있음 · 색인·열쇠 이름이 다른 것에 쓰여 있음 · 검사 이름이 검사 아닌 것에 쓰여 있음.
-- 데이터를 바꾸는 문장 없음(insert·update·delete 없음). 기존 표는 건드리지 않습니다.
-- 새 표라 칸은 create table 안에만 있습니다 — 나중에 칸을 더할 땐 이 파일 맨 끝(블록 W 뒤)에 새 블록(add column if not exists)으로.
-- 표 이름 상수: lib/supabase/server.ts NOTICES_TABLE · NOTICE_RULES_TABLE · NOTICE_SENDS_TABLE.
--
-- 보안: 다른 it_* 대장과 같은 모델 — 세 표 모두 RLS 켜고 정책 없음 + anon·authenticated 권한 회수 → 서버(관리자 키, service_role)로만.
--   정책·grant·뷰·함수(트리거 함수 빼고)를 만들지 않습니다. 기본 열쇠가 모두 uuid 라 번호 시퀀스가 없어 시퀀스 권한 회수는 필요 없습니다.
--   공개 앨범 /album?id=<album_id> 도 브라우저가 이 표를 직접 읽는 길이 아니라 **서버 페이지**가 관리자 키로 읽어 그립니다
--   (it_notices 에서 album_id 로 title 한 칸만 — 설계 §6-5·NT17).
--   들어가는 것: 공지 제목·글(사람이 일부러 쓰는 글 — 문의 전화가 들어갈 수 있음) · 보낸 카톡 글 그대로 · 방 이름 · 로그인 이름(20자).
--   → 서버 로그·오류 문구·응답에 글·방·이름 값을 넣지 말 것(code 만). 특히 23514·23505 오류의 details("Failing row contains (…)")에는
--     줄 값이 통째로 들어 있음. Supabase 관리 화면에 들어가는 사람은 이 표들을 볼 수 있습니다(다른 대장과 같음).
--
-- 앱이 지킬 약속(이 파일이 막지 못하는 코드 쪽 — 공지·규칙은 lib/notice/store.ts, 보낸 기록은 lib/notice/sendStore.ts·dispatch.ts):
--   · 표 없음 판정은 42P01/PGRST205 **만** → "순서표 43번 SQL 먼저". 권한 오류(42501) 등을 "없음"으로 보지 말 것.
--   · 문자열 칸은 not null default ''(빈 값은 '') — null 을 보내면 23502. 기본값을 **일부러 안 둔** 칸(빼먹으면 23502):
--     it_notices.title·room_key · it_notice_rules.notice_id·days·at_time·starts_on · it_notice_sends.notice_id·kind·occ_key.
--   · it_notices: 글 고치기 동시 수정 = DB 가 준 updated_at 문자열 그대로 .eq(JS Date 로 바꾸면 µs 가 잘려 늘 충돌).
--     깨움(dispatch)은 이 표에 쓰지 않음(updated_at 은 사람만 바꿈). album_id 는 만든 뒤 바꾸지 말 것(사진 폴더 이름·보낸 카톡 링크가 그 값).
--     보관 = archived_at·archived_by update(진짜 삭제 없음 — 이 표 셋에 delete 를 쓰는 코드를 만들지 말 것).
--   · it_notice_rules: 공지당 하나(notice_id 유일 — 둘째 insert = 23505 + it_notice_rules_notice_id_key = busy).
--     사람이 저장할 때만 rev + 1, 동시 수정 검사는 rev 로(updated_at 은 깨움도 바꿔 가짜 충돌 — 설계 NT8).
--     next_run_at·skip_at 은 enabled 일 때만(검사) → **끌 때(enabled=false)는 next_run_at·skip_at 을 같은 update 에서 null**
--     (보관·bad_rule·켬/끔 모두 — 하나라도 남기면 23514). 켜 둔 채 끝난 규칙은 enabled=true · next_run_at null 이 됨(괜찮음).
--     깨움의 규칙 옮기기 = update … where id = … and next_run_at = <읽은 값>(조건부). **깨운 뒤 next_run_at 은 반드시 앞으로 가거나 null**(NT14).
--   · it_notice_sends: 회차 열쇠 occ_key 꼴은 검사가 kind 와 같이 봄(it_notice_sends_kind_shape):
--       바로(kind 'now')      = 'now:' + 화면이 만든 **소문자** uuid(parseWithdrawalId 처럼 소문자로 바꾼 값). rule_id·scheduled_for 는 null.
--       예약(kind 'schedule') = rule_id 와 scheduled_for 가 꼭 있고 occ_key = '<rule id>@YYYY-MM-DDTHH:MM'
--                               (scheduled_for 를 **한국 시각**으로 바꾼 분 — 예 '…@2026-12-15T09:00', lib/notice/schedule.ts occKey 와 같은 글자).
--     같은 occ_key 둘째 insert = 23505 + it_notice_sends_occ_key_key = "이미 맡음"(보내지 않음 — NT6).
--     **깨움에서 기록 줄 insert 가 23505 말고 다른 오류(23514 등)로 실패해도 규칙 옮기기(next_run_at)는 꼭 할 것** —
--     안 그러면 pg_cron 이 1분마다 같은 규칙으로 앱을 다시 깨움.
--     보내는 줄(outcome '') = message 1~2000자·room 1~60자(서버가 DB 값으로 만든 글 그대로 — 앱은 1,500자 안).
--     건너뜀·놓침(outcome 'skipped'·'missed') = message ''·sent_at null·kakao_error ''. 'skipped' 는 skip_reason 이 꼭 있음,
--     보내는 줄은 skip_reason ''. missed_count 는 'missed' 줄에만(그 밖 0).
--     차지 = .is('sent_at', null) 조건부 update(kakao_error = 'in_flight'), 되돌림은 내가 차지한 sent_at 문자열 .eq 일 때만. 차지 뒤 sent_at 다시 안 씀.
--     kakao_error·skip_reason 은 우리 코드만(소문자·숫자·밑줄 — 글·방 이름·outbox 오류 글이 못 들어감, 검사).
--     [확인함](kakao_confirmed_at)은 sent_at 이 있어야(검사) — "직접 보냈어요"는 sent_at 을 같은 update 에서.
--   · 읽기: Supabase 는 한 번에 최대 1000줄 — 건수는 count: 'exact', head: true(하루 한도는 created_at 색인), 목록·기록은 필요한 칸만
--     (message·body 는 상세·펼침 때만), 전체가 필요하면 .order().range() 페이지.
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 정말 지워야 할 때 팀장과 확인하고 sql-review 를 거친 뒤 한 번만.
--   앱을 먼저 공지 기능 전으로 되돌린 뒤에(앱이 남아 있으면 공지 화면만 "순서표 43번 SQL 먼저" 띠 — 다른 화면은 그대로).
--   !! 44번(블록 W)을 실행했다면 **먼저** 블록 W 끝의 "끄기 예시"(cron.unschedule)를 — 안 하면 깨우는 일이 1분마다 없는 표를 읽다 실패합니다. !!
--   !! 지우면 영구히 사라짐:
--      · 공지 글·예약 규칙·보낸 기록(언제·누가·무슨 글을 어느 방에 보냈는지, "갔는지 모름" 표시).
--      · 공지 앨범 열쇠 — **이미 카톡으로 보낸 "📷 사진 n장 보기" 링크가 전부 "앨범을 찾을 수 없어요"가 됩니다.**
--        표를 다시 만들어도 새 열쇠가 매겨져 옛 링크·옛 사진 폴더와 다시 이어지지 않습니다.
--      먼저 셈:
--        select count(*) from public.it_notice_sends where sent_at is not null;   -- 0 이 아니면 그만큼 카톡에 나간 기록이 사라짐
--        select count(*) from public.it_notices;
--      데이터가 있으면 먼저 Table Editor 에서 세 표를 CSV 로 내보내 두세요(글·로그인 이름이 들어 있으니 다 쓴 뒤 지우세요). !!
--   사진 파일은 표를 지워도 Storage(prep-photos 버킷의 notice/ 폴더)에 **그대로 남습니다** — 공개 버킷이라 주소를 아는 사람은 계속 열 수 있음.
--     지우려면 사람이 Supabase Storage 화면에서 notice/ 폴더를 직접(이 예시는 사진을 지우지 않음).
--   보낸 기록 → 예약 규칙 → 공지 순서로(서로 가리킴 — 지우기 막음이라 순서가 틀리면 멈춤, 데이터가 조용히 지워지지는 않음):
--   drop table if exists public.it_notice_sends;
--   drop table if exists public.it_notice_rules;
--   drop table if exists public.it_notices;
--   notify pgrst, 'reload schema';
--   (색인·트리거·검사는 표와 같이 지워짐. public.set_updated_at() 함수는 다른 표들도 쓰므로 지우지 않습니다.)
-- ==================================================================


-- ------------------------------------------------------------------
-- 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤, 읽기만)
--   (가) 세 이름이 표가 아닌 것(뷰 등)으로 있나
--   (나) 표가 이미 있으면(create table if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뜀)
--        칸 모양(종류 · not null · 기본값 있음/없음 — 둘 다 봄) · 기본 열쇠(id) · 겹침 막기(유일) · 연결(지우기 막음)
--   (다) 색인·열쇠 이름이 다른 것에 쓰였나(보통 색인은 모양이 달라도 빠르기만 달라짐 — 이름만 봄)
--   (라) 아래에서 "지우고 다시 만들" 검사 이름이 검사 아닌 것(열쇠·연결 등)에 쓰였나 — 그것을 지우지 않게
--   처음 실행이면 표가 없어 (나)·(라)는 건너뜀. 다시 실행이면 이 파일이 만든 모양이라 늘 통과.
--   (나중 블록이 칸을 더해도 그대로 통과 — 여기 목록의 칸만 봄)
-- ------------------------------------------------------------------
do $$
declare
  bad text;
  t   text;
  rk  "char";
  r   record;
begin
  -- (가) 같은 이름이 표가 아닌 것으로
  foreach t in array array['it_notices', 'it_notice_rules', 'it_notice_sends'] loop
    rk := null;
    select c.relkind into rk from pg_class c where c.oid = to_regclass('public.' || t);
    if rk is not null and rk not in ('r', 'p') then
      raise exception '% 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', t;
    end if;
  end loop;

  -- (나-1) 칸 모양 — 있는 표만. 기본값은 "있어야 함/없어야 함" 둘 다 봄(예: title·occ_key 에 기본값이 있으면 빼먹은 값이 조용히 들어감)
  select string_agg(
           w.tbl || '.' || w.col || coalesce(
             ' (지금: ' || format_type(a.atttypid, a.atttypmod)
               || case when a.attnotnull then ' not null' else '' end
               || case when a.atthasdef then ' default' else '' end || ')',
             ' (칸 없음)'),
           ', ' order by w.tbl, w.ord)
    into bad
    from (values
      ('it_notices',       1, 'id',                 'uuid',                     true,  true ),
      ('it_notices',       2, 'title',              'text',                     true,  false),
      ('it_notices',       3, 'body',               'text',                     true,  true ),
      ('it_notices',       4, 'room_key',           'text',                     true,  false),
      ('it_notices',       5, 'album_id',           'uuid',                     true,  true ),
      ('it_notices',       6, 'created_by',         'text',                     true,  true ),
      ('it_notices',       7, 'updated_by',         'text',                     true,  true ),
      ('it_notices',       8, 'archived_at',        'timestamp with time zone', false, false),
      ('it_notices',       9, 'archived_by',        'text',                     true,  true ),
      ('it_notices',      10, 'created_at',         'timestamp with time zone', true,  true ),
      ('it_notices',      11, 'updated_at',         'timestamp with time zone', true,  true ),
      ('it_notice_rules',  1, 'id',                 'uuid',                     true,  true ),
      ('it_notice_rules',  2, 'notice_id',          'uuid',                     true,  false),
      ('it_notice_rules',  3, 'enabled',            'boolean',                  true,  true ),
      ('it_notice_rules',  4, 'days',               'smallint',                 true,  false),
      ('it_notice_rules',  5, 'at_time',            'text',                     true,  false),
      ('it_notice_rules',  6, 'starts_on',          'date',                     true,  false),
      ('it_notice_rules',  7, 'ends_on',            'date',                     false, false),
      ('it_notice_rules',  8, 'next_run_at',        'timestamp with time zone', false, false),
      ('it_notice_rules',  9, 'skip_at',            'timestamp with time zone', false, false),
      ('it_notice_rules', 10, 'rev',                'integer',                  true,  true ),
      ('it_notice_rules', 11, 'updated_by',         'text',                     true,  true ),
      ('it_notice_rules', 12, 'created_at',         'timestamp with time zone', true,  true ),
      ('it_notice_rules', 13, 'updated_at',         'timestamp with time zone', true,  true ),
      ('it_notice_sends',  1, 'id',                 'uuid',                     true,  true ),
      ('it_notice_sends',  2, 'notice_id',          'uuid',                     true,  false),
      ('it_notice_sends',  3, 'rule_id',            'uuid',                     false, false),
      ('it_notice_sends',  4, 'kind',               'text',                     true,  false),
      ('it_notice_sends',  5, 'occ_key',            'text',                     true,  false),
      ('it_notice_sends',  6, 'scheduled_for',      'timestamp with time zone', false, false),
      ('it_notice_sends',  7, 'outcome',            'text',                     true,  true ),
      ('it_notice_sends',  8, 'skip_reason',        'text',                     true,  true ),
      ('it_notice_sends',  9, 'missed_count',       'smallint',                 true,  true ),
      ('it_notice_sends', 10, 'room',               'text',                     true,  true ),
      ('it_notice_sends', 11, 'message',            'text',                     true,  true ),
      ('it_notice_sends', 12, 'photo_count',        'smallint',                 true,  true ),
      ('it_notice_sends', 13, 'sent_at',            'timestamp with time zone', false, false),
      ('it_notice_sends', 14, 'kakao_tried_at',     'timestamp with time zone', false, false),
      ('it_notice_sends', 15, 'kakao_error',        'text',                     true,  true ),
      ('it_notice_sends', 16, 'kakao_confirmed_at', 'timestamp with time zone', false, false),
      ('it_notice_sends', 17, 'kakao_confirmed_by', 'text',                     true,  true ),
      ('it_notice_sends', 18, 'sent_by',            'text',                     true,  true ),
      ('it_notice_sends', 19, 'created_at',         'timestamp with time zone', true,  true ),
      ('it_notice_sends', 20, 'updated_at',         'timestamp with time zone', true,  true )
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
    raise exception '공지 표가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;

  -- (나-2) 기본 열쇠 = id(세 표 모두)
  foreach t in array array['it_notices', 'it_notice_rules', 'it_notice_sends'] loop
    if to_regclass('public.' || t) is not null
       and not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = to_regclass('public.' || t) and c.contype = 'p' and c.conkey = array[a.attnum]) then
      raise exception '공지 표 %에 기본 열쇠(id)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', t;
    end if;
  end loop;

  -- (나-3) 겹침 막기(유일) — 이 이름으로, 이 칸 하나에. 빠지면 소리 없이 중복이 들어감
  --   occ_key = 회차 하나 = 줄 하나(두 번 깨움·두 번 누름 → 카톡 두 번을 막는 핵심) · notice_id = 공지당 예약 하나 · album_id = 공개 앨범 열쇠
  for r in
    select * from (values
      ('it_notices',      'it_notices_album_id_key',       'album_id'),
      ('it_notice_rules', 'it_notice_rules_notice_id_key', 'notice_id'),
      ('it_notice_sends', 'it_notice_sends_occ_key_key',   'occ_key')
    ) as v(tbl, con, col)
  loop
    if to_regclass('public.' || r.tbl) is not null
       and not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = r.col and a.attnum > 0 and not a.attisdropped
          where c.conrelid = to_regclass('public.' || r.tbl) and c.contype = 'u'
            and c.conname = r.con and c.conkey = array[a.attnum]) then
      raise exception '공지 표 %에 겹침 막기 %(% 한 칸)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', r.tbl, r.con, r.col;
    end if;
  end loop;

  -- (나-4) 연결(가리키는 줄을 지우려 하면 막음 = on delete restrict)
  for r in
    select * from (values
      ('it_notice_rules', 'notice_id', 'it_notices'),
      ('it_notice_sends', 'notice_id', 'it_notices'),
      ('it_notice_sends', 'rule_id',   'it_notice_rules')
    ) as v(tbl, col, ref)
  loop
    if to_regclass('public.' || r.tbl) is not null
       and not exists (
         select 1
           from pg_constraint c
           join pg_attribute a  on a.attrelid  = c.conrelid  and a.attname  = r.col and a.attnum  > 0 and not a.attisdropped
           join pg_attribute fa on fa.attrelid = c.confrelid and fa.attname = 'id'  and fa.attnum > 0 and not fa.attisdropped
          where c.conrelid    = to_regclass('public.' || r.tbl)
            and c.contype     = 'f'
            and c.confrelid   = to_regclass('public.' || r.ref)
            and c.conkey      = array[a.attnum]
            and c.confkey     = array[fa.attnum]
            and c.confdeltype = 'r') then
      raise exception '공지 표 %의 % 칸에 % 로 이어 주는 연결(지우기 막음)이 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', r.tbl, r.col, r.ref;
    end if;
  end loop;

  -- (다) 색인·열쇠 이름: 있으면 그 표의 색인이어야 함(표가 없는데 이 이름이 있으면 다른 것 — 그대로 두면 아래 만들기가 중간에 실패)
  for r in
    select * from (values
      ('it_notices_pkey',                    'it_notices'),
      ('it_notices_album_id_key',            'it_notices'),
      ('it_notices_archived_updated_idx',    'it_notices'),
      ('it_notice_rules_pkey',               'it_notice_rules'),
      ('it_notice_rules_notice_id_key',      'it_notice_rules'),
      ('it_notice_rules_due_idx',            'it_notice_rules'),
      ('it_notice_sends_pkey',               'it_notice_sends'),
      ('it_notice_sends_occ_key_key',        'it_notice_sends'),
      ('it_notice_sends_notice_created_idx', 'it_notice_sends'),
      ('it_notice_sends_created_idx',        'it_notice_sends'),
      ('it_notice_sends_attention_idx',      'it_notice_sends')
    ) as v(name, tbl)
  loop
    if to_regclass('public.' || r.name) is not null
       and not exists (select 1 from pg_index i
                        where i.indexrelid = to_regclass('public.' || r.name)
                          and i.indrelid   = to_regclass('public.' || r.tbl)) then
      raise exception '% 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', r.name;
    end if;
  end loop;

  -- (라) 검사 이름이 검사 아닌 종류로 쓰였으면 멈춤(아래 drop constraint if exists 가 그것을 지우지 않게)
  select string_agg(k.conname, ', ' order by k.conname)
    into bad
    from pg_constraint k
   where k.conrelid in (select x.rel
                          from (values (to_regclass('public.it_notices')),
                                       (to_regclass('public.it_notice_rules')),
                                       (to_regclass('public.it_notice_sends'))) as x(rel)
                         where x.rel is not null)
     and k.contype <> 'c'
     and k.conname in (
       'it_notices_title_len',
       'it_notices_body_len',
       'it_notices_room_key_form',
       'it_notices_by_len',
       'it_notice_rules_days_range',
       'it_notice_rules_at_time_form',
       'it_notice_rules_ends_range',
       'it_notice_rules_next_only_enabled',
       'it_notice_rules_skip_only_enabled',
       'it_notice_rules_rev_positive',
       'it_notice_rules_updated_by_len',
       'it_notice_sends_kind_values',
       'it_notice_sends_kind_shape',
       'it_notice_sends_outcome_values',
       'it_notice_sends_skip_reason_form',
       'it_notice_sends_skip_reason_rule',
       'it_notice_sends_missed_count_range',
       'it_notice_sends_room_len',
       'it_notice_sends_message_len',
       'it_notice_sends_photo_count_range',
       'it_notice_sends_kakao_error_form',
       'it_notice_sends_not_sending_clean',
       'it_notice_sends_confirm_has_sent',
       'it_notice_sends_by_len');

  if bad is not null then
    raise exception '공지 표에 검사 이름과 같은 이름의 다른 제약(열쇠·연결 등)이 있어요 — %: 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;
end
$$;


-- ------------------------------------------------------------------
-- ① 공지 — 공지 하나 = 한 줄. lib/notice/store.ts 만 읽고 씀(공개 앨범 lib/notice/album.ts 는 album_id 로 title 한 칸만 읽음).
--    방 글자는 코드 상수(lib/notice/config.ts NOTICE_ROOMS) 한 곳 — 이 표엔 방 **열쇠**(room_key)만(설계 NT9).
-- ------------------------------------------------------------------
create table if not exists public.it_notices (
  id           uuid not null default gen_random_uuid()
               constraint it_notices_pkey primary key,          -- 화면 주소 /notice/<id>
  title        text not null,                                   -- 제목 1~40자(검사). 기본값 없음
  body         text not null default '',                        -- 본문 0~1000자(글이나 사진 중 하나는 있어야 보냄 — 앱이 막음)
  room_key     text not null,                                   -- 보낼 방 열쇠(소문자·숫자·밑줄 1~20자 — 검사). 기본값 없음
  album_id     uuid not null default gen_random_uuid()
               constraint it_notices_album_id_key unique,       -- 공개 앨범 /album?id=<album_id> 열쇠 + 사진 폴더 notice/<album_id>/ (≠ id, 무작위)
  created_by   text not null default '',                        -- 만든 사람(로그인 이름 20자)
  updated_by   text not null default '',                        -- 마지막으로 고친 사람(20자)
  archived_at  timestamptz,                                     -- 보관한 때(진짜 삭제 없음 — 보관하면 예약도 꺼짐). null = 진행 중
  archived_by  text not null default '',                        -- 보관한 사람(20자)
  created_at   timestamptz not null default now(),
  -- 글 고치기 동시 수정 확인(트리거가 모든 update 에서 갱신 — 깨움은 이 표를 안 씀). 비교는 DB 가 준 문자열 그대로 .eq
  updated_at   timestamptz not null default now()
);


-- ------------------------------------------------------------------
-- ② 예약 규칙 — 공지당 하나(나중에 여러 개로 풀 수 있게 표는 따로). lib/notice/store.ts 가 읽고 씀(깨움은 store 의 readDueRules·advanceRule).
--    요일 비트: 월=1 · 화=2 · 수=4 · 목=8 · 금=16 · 토=32 · 일=64 → 매일 127 · 평일 31. '한 번' = starts_on = ends_on + 그 요일 비트 하나.
--    next_run_at = 계산값(서버만 씀 — lib/notice/schedule.ts nextOccurrence). pg_cron 의 "보낼 게 있나?"·깨움·홈이 이 칸만 봄(부분 색인).
-- ------------------------------------------------------------------
create table if not exists public.it_notice_rules (
  id           uuid not null default gen_random_uuid()
               constraint it_notice_rules_pkey primary key,
  notice_id    uuid not null
               constraint it_notice_rules_notice_id_key unique   -- 공지당 예약 하나(둘째 insert = 23505 = busy)
               constraint it_notice_rules_notice_id_fkey
               references public.it_notices(id) on delete restrict,  -- 공지를 지우려 하면 막음
  enabled      boolean not null default false,                  -- 켬/끔
  days         smallint not null,                               -- 요일 비트 1~127(검사). 기본값 없음
  at_time      text not null,                                   -- 'HH:MM' 한국 시각(검사 — 00:00~23:59 꼴, 06:00~22:00 은 앱이 막음). 기본값 없음
  starts_on    date not null,                                   -- 시작일(한국 날짜). 기본값 없음
  ends_on      date,                                            -- 끝나는 날(null = 끝 없음) — starts_on 이상 · starts_on + 366일 이하(검사)
  next_run_at  timestamptz,                                     -- 다음 보낼 때(계산값) — enabled 일 때만(검사). 켜 둔 채 끝났으면 null
  skip_at      timestamptz,                                     -- [다음 한 번 건너뛰기] 할 회차 — enabled 일 때만(검사)
  rev          integer not null default 1,                      -- 사람이 저장할 때만 +1 — 동시 수정 검사는 이 칸으로(설계 NT8)
  updated_by   text not null default '',                        -- 마지막으로 저장한 사람(20자)
  created_at   timestamptz not null default now(),
  -- 트리거가 모든 update 에서 갱신 — 깨움(규칙 옮기기)도 바꾸므로 동시 수정 검사에 쓰지 않음(rev 를 씀)
  updated_at   timestamptz not null default now()
);


-- ------------------------------------------------------------------
-- ③ 보낸 기록 — 회차 하나 = 한 줄(진짜 삭제 없음). lib/notice/sendStore.ts(바로 보내기·카톡 한 길)·dispatch.ts(깨움)가 씀.
--    상태(설계 §5-2 noticeSendState): outcome 'skipped'·'missed' 그대로 · sent_at 없음 + kakao_error 'rejected_*' = 실패 ·
--      sent_at 없음 + 빈 값 = 대기 · sent_at 있음 + uncertain_*·revert_failed·2분 넘은 in_flight = 모름 · sent_at 있음 + 빈 값 = 보냄.
--    카톡 한 길(설계 §6-2 — 입고·반출·ITAS 보고와 같은 규칙): sent_at is null 조건부 차지(kakao_error = 'in_flight') → outbox →
--      확실한 거절만 내가 차지한 값(.eq sent_at 문자열)일 때 되돌림. 차지 뒤 sent_at 다시 안 씀. 자동 재시도 없음.
-- ------------------------------------------------------------------
create table if not exists public.it_notice_sends (
  id                  uuid not null default gen_random_uuid()
                      constraint it_notice_sends_pkey primary key,
  notice_id           uuid not null
                      constraint it_notice_sends_notice_id_fkey
                      references public.it_notices(id) on delete restrict,       -- 공지를 지우려 하면 막음
  rule_id             uuid
                      constraint it_notice_sends_rule_id_fkey
                      references public.it_notice_rules(id) on delete restrict,  -- 예약 회차만(바로 보내기는 null — 검사)
  kind                text not null,                     -- 'now'(지금 보내기) · 'schedule'(예약 회차). 기본값 없음
  occ_key             text not null
                      constraint it_notice_sends_occ_key_key unique,  -- 회차 열쇠(꼴은 검사 it_notice_sends_kind_shape). 기본값 없음
  scheduled_for       timestamptz,                       -- 예약 회차 시각(kind 'schedule' 이면 꼭 — 검사)
  outcome             text not null default '',          -- '' = 보내는 줄 · 'skipped'(건너뜀) · 'missed'(늦어서 놓침)
  skip_reason         text not null default '',          -- skip_once · switch_off · daily_cap · late · archived · empty · room_unknown · too_long · bad_rule · uncertain_open (소문자·숫자·밑줄 24자)
  missed_count        smallint not null default 0,       -- 늦어서 건너뛴 회차 수(0~400, 'missed' 줄에만)
  room                text not null default '',          -- 그때 방 글자(보내는 줄은 1~60자 — 상수를 나중에 바꿔도 어디로 갔는지 남음)
  message             text not null default '',          -- 보낸(보낼) 글 그대로(보내는 줄은 1~2000자, 건너뜀·놓침은 '') — 상세·펼침만, 로그 금지
  photo_count         smallint not null default 0,       -- 그때 사진 장 수(0~20)
  sent_at             timestamptz,                       -- 카톡 차지 = 보냄(sent_at is null 조건부). 차지 뒤 다시 안 씀
  kakao_tried_at      timestamptz,                       -- 마지막으로 outbox 에 넣으려 한 때
  kakao_error         text not null default '',          -- '' | in_flight · uncertain_* · rejected_* · revert_failed (소문자·숫자·밑줄 40자 — 쉬운 말은 화면이 코드로)
  kakao_confirmed_at  timestamptz,                       -- "갔는지 모름"·"직접 보냈어요"를 사람이 [확인함](sent_at 이 있어야 — 검사)
  kakao_confirmed_by  text not null default '',          -- (20자)
  sent_by             text not null default '',          -- 바로 = 누른 사람(로그인 이름) · 예약 = '예약' (20자 — 'by' 는 SQL 낱말이라 피함)
  created_at          timestamptz not null default now(),
  -- 트리거가 모든 update 에서 갱신. 카톡 차지·되돌림의 조건은 sent_at 문자열(이 칸 아님)
  updated_at          timestamptz not null default now()
);


-- ------------------------------------------------------------------
-- 검사 — 설계 §4 의 검사 그대로, 이름을 붙여 같은 이름으로 지우고 다시 만듦
--   (한도·값 목록을 바꾸면 이 파일 맨 끝에 새 블록으로 같은 이름을 지우고 다시 — 앱 lib/notice/config.ts 상수와 같이).
-- DO 블록 하나 = 한 트랜잭션 → 지우고 다시 만드는 사이에 검사 없는 틈이 없고, 중간에 실패하면 전부 원래대로.
-- 글자 수는 char_length(코드포인트 하나 = 1 — 한글 한 글자 = 1, 앱의 코드포인트 셈과 같음).
-- ------------------------------------------------------------------
do $$
begin
  -- ① 공지 ------------------------------------------------------------
  alter table public.it_notices drop constraint if exists it_notices_title_len;
  alter table public.it_notices add constraint it_notices_title_len
    check (char_length(title) between 1 and 40);

  alter table public.it_notices drop constraint if exists it_notices_body_len;
  alter table public.it_notices add constraint it_notices_body_len
    check (char_length(body) <= 1000);

  -- 방 열쇠: 소문자·숫자·밑줄 1~20자(방 글자 자체는 코드 상수 한 곳 — 표엔 열쇠만)
  alter table public.it_notices drop constraint if exists it_notices_room_key_form;
  alter table public.it_notices add constraint it_notices_room_key_form
    check (room_key ~ '^[a-z0-9_]{1,20}$');

  alter table public.it_notices drop constraint if exists it_notices_by_len;
  alter table public.it_notices add constraint it_notices_by_len
    check (char_length(created_by) <= 20 and char_length(updated_by) <= 20 and char_length(archived_by) <= 20);

  -- ② 예약 규칙 ------------------------------------------------------
  -- 요일 비트 1~127(월=1 … 일=64). 0 이면 영영 안 감, 128 이상은 없는 요일
  alter table public.it_notice_rules drop constraint if exists it_notice_rules_days_range;
  alter table public.it_notice_rules add constraint it_notice_rules_days_range
    check (days between 1 and 127);

  -- 'HH:MM' 두 자리씩(00:00~23:59). '9:00'·'24:00' 은 거절. 06:00~22:00 범위는 앱이 막음(설계 — 한밤 카톡)
  alter table public.it_notice_rules drop constraint if exists it_notice_rules_at_time_form;
  alter table public.it_notice_rules add constraint it_notice_rules_at_time_form
    check (at_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

  -- 끝나는 날: 없거나, 시작일 이상 · 시작일 + 366일 이하
  alter table public.it_notice_rules drop constraint if exists it_notice_rules_ends_range;
  alter table public.it_notice_rules add constraint it_notice_rules_ends_range
    check (ends_on is null or (ends_on >= starts_on and ends_on <= starts_on + 366));

  -- 다음 보낼 때는 켜진 규칙에만 — 끈 규칙이 pg_cron "보낼 게 있나?" 에 걸리지 않게(끌 때 같은 update 에서 null)
  alter table public.it_notice_rules drop constraint if exists it_notice_rules_next_only_enabled;
  alter table public.it_notice_rules add constraint it_notice_rules_next_only_enabled
    check (next_run_at is null or enabled);

  -- 한 번 건너뛰기도 켜진 규칙에만 — 껐다 켠 뒤 옛 건너뛰기가 엉뚱한 회차를 건너뛰지 않게(끌 때 같은 update 에서 null)
  alter table public.it_notice_rules drop constraint if exists it_notice_rules_skip_only_enabled;
  alter table public.it_notice_rules add constraint it_notice_rules_skip_only_enabled
    check (skip_at is null or enabled);

  alter table public.it_notice_rules drop constraint if exists it_notice_rules_rev_positive;
  alter table public.it_notice_rules add constraint it_notice_rules_rev_positive
    check (rev >= 1);

  alter table public.it_notice_rules drop constraint if exists it_notice_rules_updated_by_len;
  alter table public.it_notice_rules add constraint it_notice_rules_updated_by_len
    check (char_length(updated_by) <= 20);

  -- ③ 보낸 기록 ------------------------------------------------------
  alter table public.it_notice_sends drop constraint if exists it_notice_sends_kind_values;
  alter table public.it_notice_sends add constraint it_notice_sends_kind_values
    check (kind in ('now', 'schedule'));

  -- 종류마다 모양(설계 §4-3 occ_key·rule_id·scheduled_for):
  --   now      = rule_id·scheduled_for 없음 + occ_key 'now:<소문자 uuid>'
  --   schedule = rule_id·scheduled_for 있음 + occ_key = '<rule id>@' + scheduled_for 의 한국 시각 분(YYYY-MM-DDTHH:MM)
  --   → 같은 회차는 어느 깨움이 만들어도 같은 열쇠 = 유일(it_notice_sends_occ_key_key)이 두 번째 줄을 막음.
  --   case 로 순서를 정함(종류가 다르면 다른 칸을 보기 전에 거절 — 오류 대신 23514). 한국 = Asia/Seoul(서머타임 없음 — 앱의 UTC+9 고정과 같음).
  alter table public.it_notice_sends drop constraint if exists it_notice_sends_kind_shape;
  alter table public.it_notice_sends add constraint it_notice_sends_kind_shape
    check (
      case kind
        when 'now' then
          rule_id is null and scheduled_for is null
          and occ_key ~ '^now:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        when 'schedule' then
          rule_id is not null and scheduled_for is not null
          and occ_key = rule_id::text || '@'
                        || to_char(scheduled_for at time zone 'Asia/Seoul', 'YYYY-MM-DD"T"HH24:MI')
        else false
      end
    );

  alter table public.it_notice_sends drop constraint if exists it_notice_sends_outcome_values;
  alter table public.it_notice_sends add constraint it_notice_sends_outcome_values
    check (outcome in ('', 'skipped', 'missed'));

  -- 건너뛴 이유 코드는 우리 코드만: 소문자·숫자·밑줄 24자(글·방 이름이 못 들어오게)
  alter table public.it_notice_sends drop constraint if exists it_notice_sends_skip_reason_form;
  alter table public.it_notice_sends add constraint it_notice_sends_skip_reason_form
    check (skip_reason ~ '^[a-z0-9_]{0,24}$');

  -- 보내는 줄은 이유 없음 · 건너뜀은 이유 꼭 · 놓침은 비워도 되고 'late' 등을 적어도 됨
  alter table public.it_notice_sends drop constraint if exists it_notice_sends_skip_reason_rule;
  alter table public.it_notice_sends add constraint it_notice_sends_skip_reason_rule
    check ((outcome = '' and skip_reason = '')
           or (outcome = 'skipped' and skip_reason <> '')
           or outcome = 'missed');

  -- 놓친 회차 수 0~400(1년 남짓), 'missed' 줄에만(그 밖 0)
  alter table public.it_notice_sends drop constraint if exists it_notice_sends_missed_count_range;
  alter table public.it_notice_sends add constraint it_notice_sends_missed_count_range
    check (missed_count between 0 and 400 and (missed_count = 0 or outcome = 'missed'));

  -- 방 글자: 보내는 줄은 1~60자, 건너뜀·놓침은 60자까지(비어도 됨)
  alter table public.it_notice_sends drop constraint if exists it_notice_sends_room_len;
  alter table public.it_notice_sends add constraint it_notice_sends_room_len
    check (case when outcome = '' then char_length(room) between 1 and 60 else char_length(room) <= 60 end);

  -- 글: 보내는 줄은 1~2000자(앱은 1,500자 안으로 만듦), 건너뜀·놓침은 빈 값(보낸 적 없는 글을 남기지 않음)
  alter table public.it_notice_sends drop constraint if exists it_notice_sends_message_len;
  alter table public.it_notice_sends add constraint it_notice_sends_message_len
    check (case when outcome = '' then char_length(message) between 1 and 2000 else message = '' end);

  -- 사진 장 수 0~20(앱 한도 10 보다 넓게 — 동시에 올려 조금 넘은 때도 보내기가 검사에 걸려 멈추지 않게)
  alter table public.it_notice_sends drop constraint if exists it_notice_sends_photo_count_range;
  alter table public.it_notice_sends add constraint it_notice_sends_photo_count_range
    check (photo_count between 0 and 20);

  -- 카톡 상태 코드는 우리 코드만: 소문자·숫자·밑줄 40자(outbox 오류 글·글·방 이름이 못 들어오게)
  alter table public.it_notice_sends drop constraint if exists it_notice_sends_kakao_error_form;
  alter table public.it_notice_sends add constraint it_notice_sends_kakao_error_form
    check (kakao_error ~ '^[a-z0-9_]{0,40}$');

  -- 건너뜀·놓침 줄은 카톡에 안 감: 차지 표시·카톡 상태 없음
  alter table public.it_notice_sends drop constraint if exists it_notice_sends_not_sending_clean;
  alter table public.it_notice_sends add constraint it_notice_sends_not_sending_clean
    check (outcome = '' or (sent_at is null and kakao_error = ''));

  -- [확인함]은 보낸(또는 직접 보냈다고 한) 줄에만
  alter table public.it_notice_sends drop constraint if exists it_notice_sends_confirm_has_sent;
  alter table public.it_notice_sends add constraint it_notice_sends_confirm_has_sent
    check (kakao_confirmed_at is null or sent_at is not null);

  alter table public.it_notice_sends drop constraint if exists it_notice_sends_by_len;
  alter table public.it_notice_sends add constraint it_notice_sends_by_len
    check (char_length(sent_by) <= 20 and char_length(kakao_confirmed_by) <= 20);
end
$$;


-- ------------------------------------------------------------------
-- 색인(설계 §4)
-- ------------------------------------------------------------------
-- 공지 목록(진행 중 / 보관함 — 최근 고친 순)
create index if not exists it_notices_archived_updated_idx
  on public.it_notices (archived_at, updated_at desc);

-- "지금 보낼 예약이 있나?" — 블록 W 의 pg_cron 일(1분마다)·깨움 라우트·홈이 이것만 봄(켜진 규칙만 든 작은 색인)
create index if not exists it_notice_rules_due_idx
  on public.it_notice_rules (next_run_at)
  where enabled;

-- 공지 하나의 보낸 기록(상세 — 최근 순) + 공지를 지울 때 연결(restrict)이 이 표를 찾는 색인 · 같은 공지 오늘 바로 보내기 셈
create index if not exists it_notice_sends_notice_created_idx
  on public.it_notice_sends (notice_id, created_at desc);

-- 하루 한도 셈(오늘 한국 0시 이후 보내는 줄 — count head)·홈
create index if not exists it_notice_sends_created_idx
  on public.it_notice_sends (created_at desc);

-- 홈 '실패·모름' — 보내는 줄 중 카톡 상태가 남은 것만(작은 색인)
create index if not exists it_notice_sends_attention_idx
  on public.it_notice_sends (sent_at)
  where outcome = '' and kakao_error <> '';


-- ------------------------------------------------------------------
-- updated_at 자동 갱신(schema.sql 의 것과 내용이 똑같음 — 없을 때를 대비해 다시 만들어 둠)
-- ------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists it_notices_set_updated_at on public.it_notices;
create trigger it_notices_set_updated_at
  before update on public.it_notices
  for each row execute function public.set_updated_at();

drop trigger if exists it_notice_rules_set_updated_at on public.it_notice_rules;
create trigger it_notice_rules_set_updated_at
  before update on public.it_notice_rules
  for each row execute function public.set_updated_at();

drop trigger if exists it_notice_sends_set_updated_at on public.it_notice_sends;
create trigger it_notice_sends_set_updated_at
  before update on public.it_notice_sends
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근(다른 it_* 대장과 같은 방식).
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated 권한을 자동으로 주므로 명시적으로 회수. 시퀀스 없음 — 회수할 것 없음)
-- 공개 앨범 /album 은 서버 페이지가 관리자 키로 읽음 — 정책으로 여는 것이 아님.
-- ------------------------------------------------------------------
alter table public.it_notices      enable row level security;
alter table public.it_notice_rules enable row level security;
alter table public.it_notice_sends enable row level security;

revoke all on table
  public.it_notices,
  public.it_notice_rules,
  public.it_notice_sends
from anon, authenticated;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on table  public.it_notices             is '공지 — 공지 하나 = 한 줄(제목·글·방 열쇠·사진 앨범 열쇠). lib/notice/store.ts 만 읽고 씀. 진짜 삭제 없음(보관). 서버만';
comment on column public.it_notices.title       is '제목 1~40자';
comment on column public.it_notices.body        is '본문 0~1000자(글이나 사진 중 하나는 있어야 보냄 — 앱이 막음)';
comment on column public.it_notices.room_key    is '보낼 방 열쇠(방 글자는 코드 lib/notice/config.ts NOTICE_ROOMS 한 곳)';
comment on column public.it_notices.album_id    is '공개 앨범 /album?id= 열쇠 + 사진 폴더 notice/<album_id>/ — id 와 다름(무작위), 만든 뒤 바꾸지 않음. 링크를 아는 사람은 로그인 없이 제목·사진을 봄';
comment on column public.it_notices.archived_at is '보관한 때(null = 진행 중) — 보관하면 예약도 꺼짐';
comment on column public.it_notices.updated_at  is '글 고치기 동시 수정 확인(트리거) — DB 가 준 문자열 그대로 .eq. 사람만 바꿈(깨움은 이 표를 안 씀)';

comment on table  public.it_notice_rules             is '공지 예약 규칙 — 공지당 하나(켬/끔·요일 비트·시각·시작/끝나는 날·다음 보낼 때). 서버만';
comment on column public.it_notice_rules.days        is '요일 비트 1~127 — 월=1 화=2 수=4 목=8 금=16 토=32 일=64(매일 127 · 평일 31)';
comment on column public.it_notice_rules.at_time     is '보낼 시각 HH:MM(한국) — 06:00~22:00 은 앱이 막음';
comment on column public.it_notice_rules.ends_on     is '끝나는 날(null = 끝 없음) — 시작일 이상 · 시작일 + 366일 이하';
comment on column public.it_notice_rules.next_run_at is '다음 보낼 때(서버 계산값) — 켜진 규칙에만. pg_cron(블록 W)이 이 칸이 지났는지만 봄. 깨운 뒤엔 늘 앞으로 가거나 null';
comment on column public.it_notice_rules.skip_at     is '[다음 한 번 건너뛰기] 할 회차 — 켜진 규칙에만';
comment on column public.it_notice_rules.rev         is '사람이 저장할 때만 +1 — 동시 수정 검사(updated_at 은 깨움도 바꿔서 안 씀)';

comment on table  public.it_notice_sends                    is '공지 보낸 기록 — 회차 하나 = 한 줄(바로·예약, 건너뜀·놓침 포함). occ_key 유일 = 카톡 한 번. 진짜 삭제 없음. message 는 상세만·로그 금지';
comment on column public.it_notice_sends.kind               is 'now(지금 보내기) · schedule(예약 회차)';
comment on column public.it_notice_sends.occ_key            is '회차 열쇠 — now:<소문자 uuid> · <rule id>@YYYY-MM-DDTHH:MM(scheduled_for 의 한국 시각 분). 유일 — 두 번 누름·두 번 깨움 = 23505';
comment on column public.it_notice_sends.scheduled_for      is '예약 회차 시각(schedule 이면 꼭)';
comment on column public.it_notice_sends.outcome            is '빈 값 = 보내는 줄 · skipped(건너뜀 — skip_reason 꼭) · missed(늦어서 놓침 — missed_count)';
comment on column public.it_notice_sends.skip_reason        is 'skip_once · switch_off · daily_cap · late · archived · empty · room_unknown · too_long · bad_rule · uncertain_open — 우리 코드만';
comment on column public.it_notice_sends.room               is '그때 방 글자(보내는 줄은 1~60자)';
comment on column public.it_notice_sends.message            is '보낸(보낼) 글 그대로 — 다시 보내기는 이 글 그대로. 건너뜀·놓침은 빈 값';
comment on column public.it_notice_sends.sent_at            is '카톡 차지 = 보냄(sent_at is null 조건부). 차지 뒤 다시 안 씀. 확실한 거절 + 내가 차지한 값일 때만 되돌림';
comment on column public.it_notice_sends.kakao_error        is '빈 값 · in_flight · uncertain_* · rejected_* · revert_failed — 우리 코드만(소문자·숫자·밑줄), 쉬운 말은 화면이 코드로 만듦';
comment on column public.it_notice_sends.kakao_confirmed_at is '"갔는지 모름"·"직접 보냈어요"를 사람이 [확인함] — sent_at 이 있어야(검사)';
comment on column public.it_notice_sends.sent_by            is '바로 = 누른 사람(로그인 이름) · 예약 = 예약';

notify pgrst, 'reload schema';


-- ==================================================================
-- 블록 W (2026-12-14) — 공지 예약 깨우는 장치(pg_cron·pg_net·Vault)
--   순서표 44번. **예약을 켤 때만** — 공지 화면을 쓰는 것·'지금 보내기'에는 필요 없습니다(그건 43번만).
--
-- 무엇을 하나(쉬운 말):
--   Supabase 안의 예약 기능(pg_cron)이 **1분마다** "지금 보낼 공지 예약이 있나"만 봅니다(it_notice_rules 의 켜진 규칙 중
--   next_run_at 이 지난 것 — 작은 색인 하나 보는 일, 앱·인터넷은 안 부름). **있을 때만** pg_net 으로 우리 앱의
--   /api/cron/notice-dispatch 를 한 번 부릅니다(Authorization: Bearer <비밀값>). 판정·보내기·중복 막기는 전부 앱 코드(설계 §6-3).
--   같이 넣는 정리 일: pg_cron 실행 기록 표(cron.job_run_details)가 1분마다 한 줄씩 쌓이므로 하루 한 번 우리 일(이름 'it-' 로 시작)의
--   7일 넘은 기록만 지움(다른 일의 기록은 안 건드림). pg_net 응답 기록(net._http_response)은 pg_net 이 몇 시간 뒤 스스로 지움.
--   설계: docs/tasks/2026-12-11-notice-kakao.md §3·§4-4 (사용자 답 Q4 — Supabase pg_cron + pg_net + Vault).
--
-- !! 실행 **전에** 사람이 할 일(한 사람이, 두 분 합의 뒤) — 이 순서로:
--    ① Vercel 환경값 CRON_SECRET: 이미 있고 값을 아는 사람이 있으면 그 값 그대로. 없거나 아무도 값을 모르면 새 값(32자 이상, 띄어쓰기 없이 — 앱 라우트가 32자 미만이면 503)으로
--       넣고(바꾸고) 재배포 — Vercel 의 하루 1번 네이버 동기화 예약은 새 값을 저절로 실어 보내므로 안 끊깁니다.
--       값은 대화·저장소·화면 캡처에 쓰지 마세요(이름만).
--    ② Supabase 화면에서 Vault(비밀값 보관함)에 값 2개 — 왼쪽 메뉴 Integrations → Vault(예전 화면은 Project Settings → Vault)
--       → Secrets → Add new secret. Name 칸에 아래 이름을 **글자 그대로**, Secret 칸에 값:
--         it_notice_cron_base    = 우리 앱 배포 주소 — https:// 로 시작, 끝에 / 없이, 뒤에 경로 없이(주소 앞부분만)
--         it_notice_cron_secret  = ① 의 CRON_SECRET 과 **똑같은 값**
--       SQL 로 넣지 마세요(vault.create_secret 등 — 값이 SQL Editor 기록에 남음). 이 파일·저장소에는 두 값이 없고 이름만 있습니다.
--    ③ 그다음 이 블록(맨 위 "-- 블록 W (2026-12-14)" 줄부터 파일 끝까지)을 SQL Editor 에서 Run 한 번.
--       맨 앞 확인이 Vault 이름 두 개가 있는지·값 모양(주소 꼴·비밀값 길이)을 보고, 아니면 **아무것도 바꾸기 전에** 멈춥니다
--       (값은 DB 안에서 모양만 보고 화면·오류 글에 내지 않음).
--    ④ 끝에 나오는 확인 표: '일' 두 줄(it-notice-dispatch · it-cron-history-cleanup — 켜짐) + 'Vault 이름' 두 줄이면 됨.
--    ⑤ 팀장이 앱 스위치(NOTICE_SCHEDULE_ENABLED)를 켜는 커밋은 사용자 승인 뒤 — 이 블록만으로는 카톡이 안 갑니다
--       (스위치가 꺼져 있으면 앱이 깨어나도 "꺼짐" 기록만 남기고 규칙을 옮김 — 설계 NT13). !!
--
-- 먼저 있어야 하는 것: 43번(it_notice_rules 표 — 1분마다 보는 표). 없으면 맨 앞 확인에서 멈춤.
--   Vault 확장(supabase_vault)은 Supabase 에 기본으로 켜져 있음 — 꺼져 있으면 맨 앞 확인에서 안내하고 멈춤.
--   pg_cron·pg_net 확장은 이 블록이 켭니다(create extension if not exists — Supabase 화면 Database → Extensions 에서 켜도 같음).
--   켜다가 권한 오류가 나면 Database → Extensions 에서 pg_cron·pg_net 을 켠 뒤 이 블록을 다시 Run.
--
-- 여러 번 실행해도 안전합니다: 확장은 if not exists, 일(job)은 cron.schedule 이 **같은 이름이면 고쳐 씀**(일이 두 개로 늘지 않음).
--   CRON_SECRET·배포 주소를 바꾸면 Vault 값만 바꾸면 됨(일 글자엔 값이 없고 1분마다 Vault 에서 꺼냄 — 이 블록을 다시 안 돌려도 됨).
--   데이터를 바꾸는 문장 없음(공지 표에 insert·update·delete 없음 — 정리 일은 pg_cron 기록 표의 우리 일 옛 줄만, 하루 1번).
--
-- 보안: 주소·비밀값은 Vault 에만(암호화 보관). pg_cron 일 글자(cron.job.command)엔 Vault **이름**만 있음.
--   일은 실행한 사람(SQL Editor = postgres) 권한으로 돌고, Vault 를 읽을 수 있는 건 그 권한뿐입니다.
--   Supabase 화면 Project Settings → API 의 Exposed schemas 에 cron·net·vault 를 **넣지 마세요**(브라우저가 부를 수 있게 됨).
--   앱 쪽 라우트는 CRON_SECRET 이 없으면 503, 틀리면 401 — DB 를 읽기 전에(설계 NT20). 응답·로그엔 숫자·code 만(NT16).
--
-- 끄기·되돌리기(롤백) — 이 블록 맨 끝의 **실행 금지 예시**를 보세요(cron.unschedule). 확장(pg_cron·pg_net)은 끄지 않습니다
--   (pg_cron 을 끄면 그 DB 의 모든 예약 일이 같이 지워짐 — 다른 일이 생겼을 수 있음).
-- ==================================================================


-- ------------------------------------------------------------------
-- W 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤, 읽기만)
--   (가) 43번: it_notice_rules 표와 1분마다 보는 칸(enabled·next_run_at)이 있나
--   (나) Vault 확장이 켜져 있고, 이름 두 개(it_notice_cron_base · it_notice_cron_secret)가 들어 있나 — 이름만 봄
--   (다) 값 모양 — 주소는 https://주소 꼴(끝 / ·경로·띄어쓰기 없음), 비밀값은 32자 이상(앱 라우트와 같은 기준)·띄어쓰기/줄바꿈 없음.
--        값은 DB 안에서만 보고 오류 글·화면에 내지 않음(일도 1분마다 같은 방식으로 꺼내 씀).
-- ------------------------------------------------------------------
do $$
declare
  missing text;
  v       text;
begin
  -- (가) 43번
  if to_regclass('public.it_notice_rules') is null
     or not exists (select 1 from pg_attribute a
                     where a.attrelid = to_regclass('public.it_notice_rules') and a.attname = 'enabled'
                       and a.attnum > 0 and not a.attisdropped and format_type(a.atttypid, a.atttypmod) = 'boolean')
     or not exists (select 1 from pg_attribute a
                     where a.attrelid = to_regclass('public.it_notice_rules') and a.attname = 'next_run_at'
                       and a.attnum > 0 and not a.attisdropped and format_type(a.atttypid, a.atttypmod) = 'timestamp with time zone') then
    raise exception '공지 예약 표(it_notice_rules)가 아직 없어요 — 순서표 43번(이 파일 위쪽 본문)을 먼저 실행한 뒤 블록 W 를 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  -- (나) Vault 확장·이름
  if to_regclass('vault.secrets') is null or to_regclass('vault.decrypted_secrets') is null then
    raise exception 'Vault(비밀값 보관함 — 확장 supabase_vault)가 꺼져 있어요 — Supabase 화면 Database → Extensions 에서 supabase_vault 를 켜고, Vault 에 값 2개(it_notice_cron_base · it_notice_cron_secret)를 넣은 뒤 다시 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  select string_agg(w.name, ', ' order by w.name)
    into missing
    from (values ('it_notice_cron_base'), ('it_notice_cron_secret')) as w(name)
   where not exists (select 1 from vault.secrets s where s.name = w.name);

  if missing is not null then
    raise exception 'Vault 에 이 이름의 값이 아직 없어요: % — Supabase 화면 Integrations → Vault(예전 화면은 Project Settings → Vault) → Add new secret 에서 이름을 글자 그대로 넣은 뒤 다시 실행해 주세요(이 블록 머리 주석 ②). 아무것도 바꾸지 않았어요.', missing;
  end if;

  -- (다) 값 모양(값은 오류 글에 넣지 않음)
  select s.decrypted_secret into v from vault.decrypted_secrets s where s.name = 'it_notice_cron_base';
  if v is null or v !~ '^https://[A-Za-z0-9.-]+$' then
    v := null;
    raise exception 'Vault 의 it_notice_cron_base 값 모양이 달라요(값은 보여 주지 않아요) — https:// 로 시작하고, 끝에 / 없이, 뒤에 경로·띄어쓰기 없이 주소 앞부분만 넣어 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  select s.decrypted_secret into v from vault.decrypted_secrets s where s.name = 'it_notice_cron_secret';
  if v is null or char_length(v) < 32 or v ~ '\s' then
    v := null;
    raise exception 'Vault 의 it_notice_cron_secret 값 모양이 달라요(값은 보여 주지 않아요) — Vercel 의 CRON_SECRET 과 똑같은 값(32자 이상, 띄어쓰기·줄바꿈 없이 — 앞에 Bearer 붙이지 않음)을 넣어 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  v := null;
end
$$;


-- ------------------------------------------------------------------
-- 확장 켜기(이미 켜져 있으면 그대로). Supabase 화면 Database → Extensions 에서 켠 것과 같은 자리:
--   pg_cron = pg_catalog(일 표는 늘 cron 스키마) · pg_net = extensions(함수는 늘 net 스키마 — net.http_get).
-- ------------------------------------------------------------------
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net  with schema extensions;


-- ------------------------------------------------------------------
-- 일 1 — it-notice-dispatch: 1분마다, 보낼 예약이 **있을 때만** 앱을 깨움.
--   select … where exists (…) — 조건이 거짓이면 net.http_get·Vault 읽기를 아예 부르지 않음(전송량 0).
--   "있나?" 는 it_notice_rules_due_idx(켜진 규칙만 든 부분 색인)를 씀. 6줄 넘게 밀렸으면 앱이 한 번에 6건만 하고, 남은 건 다음 1분에 또 깨움.
--   timeout 60초 = 앱 라우트 최대 시간(maxDuration 60)과 같음. 응답은 읽지 않음(pg_net 이 몇 시간 뒤 스스로 지움).
--   같은 이름으로 다시 실행하면 고쳐 씀. 시각은 pg_cron 기준(UTC)이지만 1분마다라 상관없음.
-- ------------------------------------------------------------------
select cron.schedule(
  'it-notice-dispatch',
  '* * * * *',
  $job$
  select net.http_get(
           url := (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'it_notice_cron_base')
                  || '/api/cron/notice-dispatch',
           headers := jsonb_build_object(
                        'Authorization',
                        'Bearer ' || (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'it_notice_cron_secret')),
           timeout_milliseconds := 60000)
   where exists (select 1 from public.it_notice_rules r where r.enabled and r.next_run_at <= now());
  $job$
);


-- ------------------------------------------------------------------
-- 일 2 — it-cron-history-cleanup: 하루 한 번(UTC 03:17 = 한국 12:17) pg_cron 실행 기록 중 **우리 일**(이름 'it-' 로 시작)의
--   7일 넘은 줄만 지움(1분 일이라 안 지우면 1년에 50만 줄). 다른 일의 기록은 안 건드림. 끝나는 시각이 비어 있는(멈춘) 줄은 시작 시각으로 봄.
-- ------------------------------------------------------------------
select cron.schedule(
  'it-cron-history-cleanup',
  '17 3 * * *',
  $job$
  delete from cron.job_run_details d
   where coalesce(d.end_time, d.start_time) < now() - interval '7 days'
     and d.jobid in (select j.jobid from cron.job j where j.jobname like 'it-%');
  $job$
);


-- ------------------------------------------------------------------
-- 확인(읽기만 — 사람이 보는 표). '일' 두 줄이 켜짐이고 'Vault 이름' 두 줄이 있으면 됨.
--   Vault 는 **이름만** 봄 — 값(decrypted_secret)은 읽지 않음.
-- ------------------------------------------------------------------
select '일' as "무엇",
       j.jobname as "이름",
       j.schedule || case when j.active then ' · 켜짐' else ' · 꺼짐' end as "상태"
  from cron.job j
 where j.jobname in ('it-notice-dispatch', 'it-cron-history-cleanup')
union all
select 'Vault 이름', s.name, '있음(값은 안 봄)'
  from vault.secrets s
 where s.name in ('it_notice_cron_base', 'it_notice_cron_secret')
 order by 1, 2;


-- ------------------------------------------------------------------
-- 끄기·되돌리기 — **실행 금지: 예시입니다.** 필요할 때 팀장이 확인한 뒤 그 줄만.
--   보통은 앱 스위치(NOTICE_SCHEDULE_ENABLED = false 커밋)나 화면에서 예약 끄기로 충분합니다.
--   (가) 잠시 멈추기(일은 남김 — 다시 켜기는 active := true):
--     select cron.alter_job((select jobid from cron.job where jobname = 'it-notice-dispatch'), active := false);
--   (나) 일 지우기(깨움이 완전히 멈춤 — 다시 켜려면 이 블록을 다시 Run):
--     select cron.unschedule('it-notice-dispatch');
--     select cron.unschedule('it-cron-history-cleanup');
--     ※ 43번 표를 지우기 전에는 꼭 (나)를 먼저(안 하면 1분마다 없는 표를 읽다 실패 기록이 쌓임).
--   (다) Vault 값 지우기(일을 지운 뒤에만 — 일이 남아 있으면 1분마다 빈 주소로 부르다 실패):
--     Supabase 화면 Integrations → Vault 에서 it_notice_cron_base · it_notice_cron_secret 을 지움.
--   확장 pg_cron·pg_net 은 끄지 않음(머리 주석).
--
-- 깨움이 잘 가는지 볼 때(읽기만 — 예시, 필요할 때만):
--   최근 우리 일 실행 기록:
--     select j.jobname, d.status, d.start_time from cron.job_run_details d join cron.job j using (jobid)
--      where j.jobname like 'it-%' order by d.start_time desc limit 10;
--   최근 앱 응답 번호(200 = 됨 · 401 = 비밀값이 Vercel CRON_SECRET 과 다름 · 503 = Vercel 에 CRON_SECRET 없음 · 404 = 주소 틀림):
--     select id, status_code, timed_out, created from net._http_response order by created desc limit 10;
-- ------------------------------------------------------------------
