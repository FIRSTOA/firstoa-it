-- ==================================================================
-- ITAS(IT AS 접수·처리) — 블록 A(①'' 판 — CS 앱 접수 + 'IT AS접수' 시트 읽기만): 표 3개 (2026-12-07)
--
-- 목적(쉬운 말): CS 앱(서비스접수 → IT)에 들어온 IT AS 접수와 'IT AS접수' 누적 시트에 적힌 IT 접수를
--       IT 웹앱 ITAS 메뉴 한 목록에서 보고, IT 가 처리자·시작/종료·처리여부·처리내용·이관 메모를 적어 두는 우리 기록.
--       이번 단계는 CS 앱과 시트를 **읽기만** 합니다 — CS 쪽(다른 팀 저장 공간)·시트에는 표도 칸도 만들지 않고 아무것도 쓰지 않습니다.
--         ① it_itas_tickets       접수 하나 = 한 줄(앱 접수·시트 줄). 같은 접수가 양쪽에 있으면 **확실할 때만** 한 줄로 합침 —
--                                 흡수된 줄은 지우지 않고 merged_into 로 남은 줄을 가리킴(설계 K11~K14).
--                                 가져오기(lib/itas/importer.ts)만 씀 — 단 has_work 한 칸만 화면(lib/itas/work.ts)이 씀(K14).
--         ② it_itas_work          IT 처리 기록(접수 하나 = 한 줄) — 화면 액션(lib/itas/work.ts)만 씀
--         ③ it_itas_import_state  가져오기 상태 세 줄('main' 앱 목록 받기 · 'one' 앱 한 건 받기 · 'sheet' 시트 받기) — 가져오기만 씀
--       접수 사본(①)과 IT 값(②)을 표로 나눔(설계 I6) — CS·시트가 접수를 고쳐 다시 받아도 IT 가 적은 처리는 안 덮임.
--       칸 이름은 lib/itas/types.ts 맨 위 주석과 1:1(코드가 이 이름으로 읽고 씀 — 바꾸지 말 것).
--       설계: docs/tasks/2026-12-03-itas.md 「①' 읽기만」 절 ①'-6(J17 + "데이터실 — 바뀐 칸" 상자)·①'-S(K1~K10)·①'-L(K11~K16)·①'-7·①'-9
--             — 처음 설계의 §4 블록 A 는 쓰지 않음.
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase** SQL Editor 입니다.
--    카톡 outbox 가 있는 CS 쪽 Supabase(MESSENGER_SUPABASE_URL)에서 실행하지 마세요 — 거기엔 아무것도 만들지 않습니다. !!
--
-- 개인정보: ① address·receiver_name·receiver_phone(앱 접수자 성함·연락처·주소, 시트 연락처·주소)과
--       symptom·notes(손님 번호가 섞여 올 수 있음). IT 가 전화·방문해야 해서 우리 표에 저장합니다(설계 J16).
--       **서버 전용 — 상세 화면에만 보이고, 목록·홈·가져오기 응답·③ 상태 표·서버 로그·오류 문구에는 넣지 않습니다**(코드 규칙).
--       지금은 로그인 전이라 화면 잠금 없음(사용자 결정 — 로그인을 붙일 때 /itas·/itas/[id]·app/itas/actions.ts·/api/itas/import 를 같이 막음).
--       시트의 금액·키맨·특이사항·비고 칸은 읽지 않으므로 이 표들에 칸이 없습니다(K2).
--
-- 실행 방법: Supabase SQL Editor 에서 한 번 실행 (New query 에 이 파일 전체를 붙여넣고 Run).
-- 실행 순서: ① 이 파일 → ② ITAS 앱 배포 → ③ 팀장이 배포된 /itas 에서 읽기 확인(diag — 값 없이 건수·칸 이름만).
--   먼저 있어야 하는 것: 없음(다른 표를 가리키는 연결 없음 — 처리자 이름은 it_staff_names 를 코드가 읽기만 함).
--   지금 돌고 있는 앱은 이 표들을 모르므로 먼저 실행해도 그대로입니다.
--   이 표들이 없으면(SQL 전) ITAS 화면은 "SQL 을 먼저 실행해 주세요" 띠만 보입니다(판정은 42P01/PGRST205 만 — 다른 화면은 그대로).
-- 여러 번 실행해도 안전합니다 (create table if not exists / create index if not exists / drop trigger if exists /
--   create or replace / insert … on conflict do nothing / 검사는 같은 이름으로 지우고 다시 만듦 — DO 블록 하나라 틈 없음).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 검사·트리거를 같은 이름으로 지우고 바로 다시 만드는 줄
--   (drop constraint if exists · drop trigger if exists) 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
-- 같은 이름의 표가 이미 다른 모양으로 있거나(이 파일 밖에서 만든 것 — 이 파일의 앞 판(①' 판, source_key 칸)을 시험으로 실행한 DB 포함)
--   updated_at 함수 내용이 다르면 맨 앞 확인에서 **아무것도 바꾸기 전에** 쉬운 말로 멈춥니다.
-- 데이터를 바꾸는 문장: ③ 에 상태 줄 'main'·'one'·'sheet' 세 줄을 넣는 것뿐(이미 있으면 건너뜀). 기존 표는 건드리지 않습니다.
--
-- 보안: 다른 it_* 대장과 같은 모델 — RLS 켜고 정책 없음 + anon·authenticated 권한 회수(표)
--       → 서버(관리자 키, service_role)로만 접근. 브라우저가 직접 읽는 길은 없습니다. 정책·grant 를 만들지 않습니다.
--       ①② id 는 uuid·③ id 는 글자라 번호 시퀀스가 없어 시퀀스 권한 회수는 필요 없습니다.
--
-- 되돌리기(롤백): 앱을 먼저 ITAS 전으로 되돌린 뒤에(앱이 남아 있으면 ITAS 화면이 "SQL 먼저" 띠로 바뀜 — 다른 화면은 그대로),
--   아래를 **이 순서로**(② 가 ① 을 가리키므로 ② 먼저). 색인·트리거·검사도 같이 지워집니다(① 안의 merged_into 연결은 ① 과 같이 없어짐).
--   !! ② it_itas_work 는 IT 가 화면에서 적은 처리자·시작/종료·처리여부·처리내용·이관 메모가 있는 유일한 곳 —
--      이번 단계에서는 CS 앱·시트에 저절로 안 가므로 지우면 영구히 사라집니다.
--      ① 은 다시 받을 수 있지만 앱은 90일·시트는 4개월 안 접수만이고, CS 에서 이미 지운 접수는 다시 안 생기며,
--      우리 열쇠(id — 주소 /itas/<id>)·"처음 받은 때"(새 표시)·같은 접수 합친 결과가 새로 매겨져 예전에 복사해 둔 ITAS 링크가 열리지 않습니다.
--      데이터가 있으면 먼저 Table Editor 에서 it_itas_work·it_itas_tickets 를 CSV 로 내보내 두세요
--      (it_itas_tickets CSV 에는 연락처·주소가 들어 있으니 다 쓴 뒤 지우세요). !!
--   drop table if exists public.it_itas_work;
--   drop table if exists public.it_itas_tickets;
--   drop table if exists public.it_itas_import_state;
--   notify pgrst, 'reload schema';
-- (public.set_updated_at() 함수는 다른 표들도 쓰므로 지우지 않습니다.)
--
-- 잘못 합친 접수 되돌리기(설계 K16 — 화면 없음, 드묾) — **실행 금지: 예시입니다.** 생기면 팀장이 두 줄 id 를 확인해
--   값을 넣고(importer 가 나온 뒤 아래 "앱 쪽 칸" 목록을 코드와 다시 맞춰 볼 것) sql-review 를 거친 뒤 한 번만 실행.
--   처리 기록(it_itas_work)은 남은 줄 id 에 그대로 남습니다 — 그 처리가 어느 접수의 것이었는지는 사람이 보고 정함(옮기는 SQL 은 이 예에 없음).
--   순서가 중요: 열쇠 칸이 unique 라 ① 남은 줄에서 옮겨 온 열쇠를 먼저 떼고 ② 흡수된 줄에 되돌림. DO 블록 하나 = 한 트랜잭션,
--   고친 줄이 각각 1줄이 아니면 멈추고 전부 원래대로. 해시를 비워 다음 받기 때 원본(앱·시트) 값으로 다시 쓰이게 함.
--   흡수된 줄은 열쇠만 비우고 해시(app_hash·sheet_hash)는 남긴다고 봄(K13) — 그 해시로 흡수된 줄이 시트 줄인지 앱 줄인지 확인하므로
--   side 를 잘못 고르면 0줄로 멈춤(앱 열쇠가 시트 줄로 옮겨지는 일 없음). 가져오기 코드가 흡수 때 해시까지 비우면 이 예도 멈춤 → 그때 고칠 것.
--   먼저 확인: select id, app_key, sheet_key, merged_into, has_work, link_rule, linked_at from public.it_itas_tickets
--             where id in ('<남은 줄 id>', '<흡수된 줄 id>');
--   do $$
--   declare
--     keep_id   uuid := '00000000-0000-0000-0000-000000000000';  -- 남은 줄(합친 뒤 보이는 줄) id
--     absorb_id uuid := '00000000-0000-0000-0000-000000000000';  -- 흡수된 줄(merged_into = keep_id) id
--     side      text := 'sheet';  -- 흡수된 줄이 무엇이었나: 'sheet'(시트 줄 — 보통) | 'app'(앱 접수 — 시트 줄에만 처리 기록이 있었을 때)
--     k  text;
--     fp text;
--     n  int;
--   begin
--     if side = 'sheet' then
--       select sheet_key, sheet_fp into k, fp from public.it_itas_tickets
--        where id = keep_id and app_key is not null and sheet_key is not null and merged_into is null;
--       if k is null then raise exception '남은 줄에 앱·시트 열쇠가 둘 다 있지 않아요 — 멈춤'; end if;
--       update public.it_itas_tickets            -- ① 남은 줄(앱 접수)에서 시트 쪽을 뗌
--          set sheet_key = null, sheet_fp = '', sheet_row_no = null, sheet_handling = '{}'::jsonb, sheet_hash = '',
--              sheet_gone = false, link_rule = '', linked_at = null, app_hash = ''
--        where id = keep_id and sheet_key = k;
--       get diagnostics n = row_count; if n <> 1 then raise exception '남은 줄 고치기 %줄 — 멈춤', n; end if;
--       update public.it_itas_tickets            -- ② 흡수된 시트 줄을 되살림(시트 줄이었는지 = 시트 해시만 있음 — 아니면 0줄로 멈춤)
--          set sheet_key = k, sheet_fp = case when sheet_fp = '' then fp else sheet_fp end, sheet_hash = '',
--              merged_into = null, link_rule = '', linked_at = null
--        where id = absorb_id and merged_into = keep_id and app_key is null and sheet_key is null
--          and sheet_hash <> '' and app_hash = '';
--       get diagnostics n = row_count; if n <> 1 then raise exception '흡수된 줄 되살리기 %줄 — 멈춤', n; end if;
--     else
--       select app_key into k from public.it_itas_tickets
--        where id = keep_id and app_key is not null and sheet_key is not null and merged_into is null;
--       if k is null then raise exception '남은 줄에 앱·시트 열쇠가 둘 다 있지 않아요 — 멈춤'; end if;
--       update public.it_itas_tickets            -- ① 남은 줄(시트 줄)에서 앱 쪽을 뗌(앱 쪽 칸: 사진·처리 칸·상태·지움·연락처 성함·유상·참고)
--          set app_key = null, app_hash = '', via = 'direct', cs_state = '', cs_handling = '{}'::jsonb, cs_sheet_row = null,
--              cs_deleted = false, cs_not_it = false, cs_done = false, photos = '[]'::jsonb, photo_count = 0,
--              receiver_name = '', paid = '', notes = '', title = '', hanjo = '',
--              sheet_hash = '', link_rule = '', linked_at = null
--        where id = keep_id and app_key = k;
--       get diagnostics n = row_count; if n <> 1 then raise exception '남은 줄 고치기 %줄 — 멈춤', n; end if;
--       update public.it_itas_tickets            -- ② 흡수된 앱 접수를 되살림(앱 줄이었는지 = 앱 해시만 있음 — 아니면 0줄로 멈춤)
--          set app_key = k, app_hash = '', merged_into = null, link_rule = '', linked_at = null
--        where id = absorb_id and merged_into = keep_id and app_key is null and sheet_key is null
--          and app_hash <> '' and sheet_hash = '';
--       get diagnostics n = row_count; if n <> 1 then raise exception '흡수된 줄 되살리기 %줄 — 멈춤', n; end if;
--     end if;
--   end
--   $$;
--
-- 다음 블록 자리(이 파일 맨 끝에 덧붙임 — 아직 없음):
--   블록 A2(② CS 로 되돌려 쓰기) = it_itas_work 에 push_state·push_fields·push_base·push_remote·push_error_code·
--     push_attempts·pushed_at·push_started_at 을 alter table … add column if not exists 로. cs_base·cs_unsent_at 은 여기 블록 A 에 이미 있음.
--   블록 B(③ 이관·점검표) = it_itas_transfers · it_itas_checklists.
-- ==================================================================


-- ------------------------------------------------------------------
-- 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤)
--   (가) updated_at 함수 public.set_updated_at() 이 이미 있으면 다른 파일들(schema.sql 등)과 같은 내용인지
--        — 아래 create or replace 가 다른 표 20여 개가 쓰는 함수를 조용히 바꾸지 않게.
--   (나) 세 이름이 표가 아닌 것(뷰 등)으로 있으면
--   (다) 표가 이미 있으면(create table if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뜀)
--        칸 이름·종류·not null·기본값 있음 여부, 그리고 열쇠·연결:
--        ① id 기본 열쇠 · app_key·sheet_key 겹침 막기 · merged_into → ① id 연결(지우기 막음)
--        ② ticket_id 기본 열쇠 · ② → ① 연결(지우기 막음) · ③ id 기본 열쇠
--   처음 실행이면 표가 없어 (다)는 건너뜀. 다시 실행이면 이 파일이 만든 모양이라 늘 통과.
--   (나중 블록이 칸을 더해도 그대로 통과 — 여기 목록의 칸만 봄. 앞 판(source_key·cs_hash)으로 만든 표는 app_key 가 없어 멈춤)
-- ------------------------------------------------------------------
do $$
declare
  bad text;
  t   text;
  rk  "char";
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
  foreach t in array array['it_itas_tickets', 'it_itas_work', 'it_itas_import_state'] loop
    select c.relkind into rk from pg_class c where c.oid = to_regclass('public.' || t);
    if rk is not null and rk not in ('r', 'p') then
      raise exception '% 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', t;
    end if;
    rk := null;
  end loop;

  -- (다-①) 접수
  if to_regclass('public.it_itas_tickets') is not null then
    select string_agg(
             w.col || coalesce(
               ' (지금: ' || format_type(a.atttypid, a.atttypmod)
                 || case when a.attnotnull then ' not null' else '' end
                 || case when a.atthasdef then ' default' else '' end || ')',
               ' (칸 없음)'),
             ', ' order by w.ord)
      into bad
      from (values
        ( 1, 'id',              'uuid',                     true,  true ),
        ( 2, 'app_key',         'text',                     false, false),
        ( 3, 'sheet_key',       'text',                     false, false),
        ( 4, 'sheet_fp',        'text',                     true,  true ),
        ( 5, 'sheet_row_no',    'integer',                  false, false),
        ( 6, 'via',             'text',                     true,  true ),
        ( 7, 'received_at',     'timestamp with time zone', true,  false),
        ( 8, 'receipt_date',    'date',                     true,  false),
        ( 9, 'cs_type',         'text',                     true,  true ),
        (10, 'cs_author',       'text',                     true,  true ),
        (11, 'route',           'text',                     true,  true ),
        (12, 'hanjo',           'text',                     true,  true ),
        (13, 'vendor',          'text',                     true,  true ),
        (14, 'lease_no',        'text',                     true,  true ),
        (15, 'asset_no',        'text',                     true,  true ),
        (16, 'serial',          'text',                     true,  true ),
        (17, 'model',           'text',                     true,  true ),
        (18, 'item',            'text',                     true,  true ),
        (19, 'grade',           'text',                     true,  true ),
        (20, 'region',          'text',                     true,  true ),
        (21, 'title',           'text',                     true,  true ),
        (22, 'symptom',         'text',                     true,  true ),
        (23, 'summary',         'text',                     true,  true ),
        (24, 'paid',            'text',                     true,  true ),
        (25, 'notes',           'text',                     true,  true ),
        (26, 'address',         'text',                     true,  true ),
        (27, 'receiver_name',   'text',                     true,  true ),
        (28, 'receiver_phone',  'text',                     true,  true ),
        (29, 'photos',          'jsonb',                    true,  true ),
        (30, 'photo_count',     'integer',                  true,  true ),
        (31, 'cs_state',        'text',                     true,  true ),
        (32, 'cs_done',         'boolean',                  true,  true ),
        (33, 'cs_handling',     'jsonb',                    true,  true ),
        (34, 'sheet_handling',  'jsonb',                    true,  true ),
        (35, 'cs_sheet_row',    'integer',                  false, false),
        (36, 'cs_deleted',      'boolean',                  true,  true ),
        (37, 'cs_not_it',       'boolean',                  true,  true ),
        (38, 'sheet_gone',      'boolean',                  true,  true ),
        (39, 'app_hash',        'text',                     true,  true ),
        (40, 'sheet_hash',      'text',                     true,  true ),
        (41, 'merged_into',     'uuid',                     false, false),
        (42, 'link_rule',       'text',                     true,  true ),
        (43, 'linked_at',       'timestamp with time zone', false, false),
        (44, 'has_work',        'boolean',                  true,  true ),
        (45, 'first_seen_at',   'timestamp with time zone', true,  true ),
        (46, 'changed_at',      'timestamp with time zone', true,  true ),
        (47, 'last_seen_at',    'timestamp with time zone', true,  true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = 'public.it_itas_tickets'::regclass
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or (w.def and not a.atthasdef);

    if bad is not null then
      raise exception 'ITAS 접수 표(it_itas_tickets)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_itas_tickets'::regclass and c.contype = 'p' and c.conkey = array[a.attnum])
       or not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'app_key' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_itas_tickets'::regclass and c.contype = 'u' and c.conkey = array[a.attnum])
       or not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'sheet_key' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_itas_tickets'::regclass and c.contype = 'u' and c.conkey = array[a.attnum]) then
      raise exception 'ITAS 접수 표(it_itas_tickets)에 열쇠(id 기본 열쇠 또는 app_key·sheet_key 겹침 막기)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    -- 흡수된 줄 → 남은 줄 연결(같은 표, 남은 줄을 지우려 하면 막음 = on delete restrict)
    if not exists (
         select 1
           from pg_constraint c
           join pg_attribute a  on a.attrelid  = c.conrelid  and a.attname  = 'merged_into' and a.attnum  > 0 and not a.attisdropped
           join pg_attribute fa on fa.attrelid = c.confrelid and fa.attname = 'id'          and fa.attnum > 0 and not fa.attisdropped
          where c.conrelid    = 'public.it_itas_tickets'::regclass
            and c.contype     = 'f'
            and c.confrelid   = 'public.it_itas_tickets'::regclass
            and c.conkey      = array[a.attnum]
            and c.confkey     = array[fa.attnum]
            and c.confdeltype = 'r') then
      raise exception 'ITAS 접수 표(it_itas_tickets)에 merged_into 를 같은 표로 이어 주는 연결(지우기 막음)이 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;

  -- (다-②) 처리 기록
  if to_regclass('public.it_itas_work') is not null then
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
        ( 1, 'ticket_id',       'uuid',                     true,  false),
        ( 2, 'status',          'text',                     true,  true ),
        ( 3, 'handler',         'text',                     true,  true ),
        ( 4, 'start_hm',        'text',                     true,  true ),
        ( 5, 'end_hm',          'text',                     true,  true ),
        ( 6, 'result',          'text',                     true,  true ),
        ( 7, 'handled',         'text',                     true,  true ),
        ( 8, 'transfer_note',   'text',                     true,  true ),
        ( 9, 'cs_base',         'jsonb',                    true,  true ),
        (10, 'cs_unsent_at',    'timestamp with time zone', false, false),
        (11, 'first_opened_at', 'timestamp with time zone', false, false),
        (12, 'created_at',      'timestamp with time zone', true,  true ),
        (13, 'updated_at',      'timestamp with time zone', true,  true ),
        (14, 'updated_by',      'text',                     true,  true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = 'public.it_itas_work'::regclass
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or (w.def and not a.atthasdef);

    if bad is not null then
      raise exception 'ITAS 처리 기록 표(it_itas_work)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'ticket_id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_itas_work'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
      raise exception 'ITAS 처리 기록 표(it_itas_work)에 기본 열쇠(ticket_id)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    -- ② → ① 연결(접수를 지우려 하면 막음 = on delete restrict). 접수 표가 없으면 연결도 없음 → 멈춤.
    if to_regclass('public.it_itas_tickets') is null
       or not exists (
         select 1
           from pg_constraint c
           join pg_attribute a  on a.attrelid  = c.conrelid  and a.attname  = 'ticket_id' and a.attnum  > 0 and not a.attisdropped
           join pg_attribute fa on fa.attrelid = c.confrelid and fa.attname = 'id'        and fa.attnum > 0 and not fa.attisdropped
          where c.conrelid    = 'public.it_itas_work'::regclass
            and c.contype     = 'f'
            and c.confrelid   = to_regclass('public.it_itas_tickets')
            and c.conkey      = array[a.attnum]
            and c.confkey     = array[fa.attnum]
            and c.confdeltype = 'r') then
      raise exception 'ITAS 처리 기록 표(it_itas_work)에 접수 표로 이어 주는 연결(지우기 막음)이 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;

  -- (다-③) 가져오기 상태
  if to_regclass('public.it_itas_import_state') is not null then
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
        (1, 'id',              'text',                     true,  false),
        (2, 'last_attempt_at', 'timestamp with time zone', false, false),
        (3, 'last_success_at', 'timestamp with time zone', false, false),
        (4, 'last_deep_at',    'timestamp with time zone', false, false),
        (5, 'last_error_code', 'text',                     false, false),
        (6, 'last_error',      'text',                     true,  true ),
        (7, 'last_counts',     'jsonb',                    true,  true ),
        (8, 'updated_at',      'timestamp with time zone', true,  true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = 'public.it_itas_import_state'::regclass
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or (w.def and not a.atthasdef);

    if bad is not null then
      raise exception 'ITAS 가져오기 상태 표(it_itas_import_state)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_itas_import_state'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
      raise exception 'ITAS 가져오기 상태 표(it_itas_import_state)에 기본 열쇠(id)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;
end
$$;


-- ------------------------------------------------------------------
-- ① 접수 — 접수 하나 = 한 줄(앱 접수 줄·시트 줄). 가져오기만 씀(화면 액션은 has_work 한 칸만 — K14).
--    앱 접수는 app_key 로, 시트 줄은 sheet_key 로 덮어씀(upsert onConflict 'app_key' / 'sheet_key'). 바뀐 것만 씀(app_hash·sheet_hash — J14).
--    같은 접수가 앱·시트 양쪽에 있으면 확실할 때만(K12) 한 줄로: 남은 줄이 두 열쇠를 다 갖고, 흡수된 줄은 열쇠를 비우고
--    merged_into = 남은 줄 id(지우지 않음 — 옛 주소 /itas/<옛 id> 를 남은 줄로 넘기려고). 이 표를 지우는 코드 없음.
--    CS 에서 지운 접수·IT 가 아닌 종류로 바뀐 접수·시트에서 사라진 줄도 줄은 남기고 표시만(cs_deleted·cs_not_it·sheet_gone — J7·K9).
--    내용 칸(업체·자산·증상…) = 앱 값 먼저, 빈 칸만 시트 값(K15). 앱 쪽 칸(via·cs_state·cs_handling·photos·cs_deleted·cs_not_it·cs_sheet_row)은
--    시트만 줄이면 기본값.
--    문자열 칸은 not null default ''(다른 대장처럼 — 빈 값은 ''). null 을 보내면 23502(app_key·sheet_key 는 null 허용 — 열쇠가 없으면 null).
--    글자 수·사진 수 한도(아래 검사)를 넘으면 23514 → 가져오기 코드(normalize)가 넣기 전에 잘라야 함(묶음째 실패 방지).
-- ------------------------------------------------------------------
create table if not exists public.it_itas_tickets (
  id              uuid not null default gen_random_uuid()
                  constraint it_itas_tickets_pkey primary key,      -- 우리 열쇠(주소 /itas/<id>) — 열쇠가 바뀌거나 합쳐져도 그대로

  -- 앱 접수 열쇠 'app:<CS 접수 id>'(①'·나중 CS 창구 R1 같은 꼴). 시트만 줄·흡수된 줄은 null. 같은 열쇠 두 줄 금지(upsert 대상).
  app_key         text
                  constraint it_itas_tickets_app_key_key unique,
  -- 시트 열쇠 'sheet:<YYYY-MM>:<순2>' 또는 'sheet:<YYYY-MM>:h<지문 앞 12자>'(K7). 앱만 줄·흡수된 줄은 null. 같은 열쇠 두 줄 금지.
  sheet_key       text
                  constraint it_itas_tickets_sheet_key_key unique,
  sheet_fp        text not null default '',       -- 시트 지문(K7 — 월|접수일|시각|접수자|상호 앞 6자의 sha256) — 열쇠가 바뀌어도 찾기(K8)
  sheet_row_no    integer,                        -- 마지막으로 읽은 시트 줄 번호 — [그 줄 열기] 링크용(열쇠 아님, 읽을 때마다 고침)

  via             text not null default 'direct', -- 앱 접수를 받은 길: 'direct'(①' CS 표 직접 읽기) | 'feed'(CS 창구 R1)

  received_at     timestamptz not null,           -- 앱 created_at, 시트만 줄은 접수일+접수 시각(한국 시간 — K4). 기본값 없음(빼먹으면 23502)
  receipt_date    date not null,                  -- 앱 receipt_date, 시트만 줄은 접수일(한국 날짜). 기본값 없음

  cs_type         text not null default '',       -- 앱 IT 탭 기준 종류(IT 판정이면 'IT', 아니면 CS type 원문 — J3)
  cs_author       text not null default '',       -- 접수자(직원) — 앱 먼저, 없으면 시트 접수자
  route           text not null default '',       -- 유입(카카오/전화/메일/사내) — 앱 먼저, 없으면 시트 유입경로
  hanjo           text not null default '',       -- 한조처리(앱 — IT 판정 글자, J3)

  vendor          text not null default '',       -- 업체(시트 상호)
  lease_no        text not null default '',       -- 순번
  asset_no        text not null default '',       -- 자산번호(시트 '사양' 칸)
  serial          text not null default '',       -- 시리얼
  model           text not null default '',       -- 모델(시트 '기종')
  item            text not null default '',       -- 품목(앱 CS 표엔 없음 — 시트 품목 또는 R1)
  grade           text not null default '',       -- 등급(앱만 — 시트 등급 칸은 안 읽음)
  region          text not null default '',       -- 지역
  title           text not null default '',       -- 제목(앱)

  symptom         text not null default '',       -- 증상 원문(4000자 — 상세만, 손님 번호가 섞일 수 있음)
  summary         text not null default '',       -- 목록 한 줄(120자 — 전화 꼴 가림, rules.ts maskPhones)
  paid            text not null default '',       -- 유상/무상(앱만)
  notes           text not null default '',       -- 참고사항(앱만, 상세만)

  -- 개인정보 — 서버 전용. 상세 화면에만, 목록·홈·가져오기 응답·상태 표·로그·오류 문구 금지(J16).
  -- 앱 값 먼저, 없으면 시트 연락처(receiver_phone 에 원문)·주소.
  address         text not null default '',
  receiver_name   text not null default '',
  receiver_phone  text not null default '',

  photos          jsonb not null default '[]'::jsonb,  -- 앱 사진 주소 ["https://…", …] 12장까지(옮기지 않음 — 링크만)
  photo_count     integer not null default 0,          -- 목록용 사진 수(목록에서 photos 를 안 읽게)

  cs_state        text not null default '',       -- 앱 status 원문
  cs_done         boolean not null default false, -- CS 쪽 끝남 = 앱 기준 끝남 또는 시트 처리여부가 끝난 꼴(K15 — rules.ts csDoneOf)
  -- 앱 처리 칸 지금 값 {handler, result, handled, start, end, extraCount, linked, csTransferAt, csTransferBy} 만
  cs_handling     jsonb not null default '{}'::jsonb,
  -- 시트 처리 칸 지금 값 {handler, result(원문), handled} 만
  sheet_handling  jsonb not null default '{}'::jsonb,
  cs_sheet_row    integer,                        -- 앱이 기억하는 원격 시트 줄 번호(표시용) — 없으면 null

  cs_deleted      boolean not null default false, -- 앱에서 지움(J7)
  cs_not_it       boolean not null default false, -- 앱에서 IT 가 아닌 종류로 바뀜(J7) — 다시 IT 면 false
  sheet_gone      boolean not null default false, -- 시트에서 사라짐(K9 — 지우지 않음, 다시 나오면 false)

  -- 받은 줄의 sha256 — 같으면 안 씀(J14). 빈칸이면 다음 받기 때 다시 씀(다르다고 보므로 저절로 맞춰짐).
  app_hash        text not null default '',       -- 앱 줄(키 정렬 JSON). 시트만 줄은 ''
  sheet_hash      text not null default '',       -- 시트 줄(K2 칸). 앱만 줄은 ''

  -- 흡수된 줄 → 남은 줄(K13). 남은 줄을 지우려 하면 막음(restrict). 흡수된 줄은 열쇠·처리 기록이 없음(아래 검사).
  merged_into     uuid
                  constraint it_itas_tickets_merged_into_fkey
                  references public.it_itas_tickets(id) on delete restrict,
  link_rule       text not null default '',       -- 합친 근거: '' | 'time'(접수 시각) | 'asset'(자산·시리얼)
  linked_at       timestamptz,                    -- 합친 때

  -- 처리 줄(②)이 있음 — **화면만 씀**(처음 열 때 merged_into is null 조건부로 true). 가져오기는 이 칸을 절대 안 씀.
  -- 합치기는 흡수될 줄을 has_work = false and merged_into is null 조건부로만 고침 → 처리 기록이 붙은 줄은 흡수되지 않음(K14).
  has_work        boolean not null default false,

  first_seen_at   timestamptz not null default now(),  -- 처음 받은 때
  changed_at      timestamptz not null default now(),  -- 앱·시트 내용이 바뀌어 다시 쓴 때
  last_seen_at    timestamptz not null default now()   -- 마지막으로 받은 창에 있었던 때(deep 받기 때만 한 번에 갱신)
);


-- ------------------------------------------------------------------
-- ② IT 처리 기록 — 접수 하나에 한 줄(처음 열 때 만듦 — J19). 화면 액션만 씀(가져오기 코드는 이 표를 import 도 안 함 — I6).
--    이번 단계에서는 CS 앱·시트로 저절로 안 감(쓰기 0). ① 을 지우려 하면 막음(restrict) — IT 가 적은 값이 조용히 사라지지 않게.
--    흡수된 접수 줄에는 처리 줄이 생기지 않음(K14 — ① has_work 조건부 열기).
--    보류 체크는 칸 없이 status '보류' 로 남음(J18 — status 는 서버가 계산, 화면 값 안 믿음).
--    문자열 칸은 not null default ''. 글자 수·시각 꼴 한도(아래 검사)를 넘으면 23514 —
--    처음 열 때 CS·시트 값으로 채울 때도(J19) 서버가 먼저 맞춰 넣어야 함(원문은 cs_base 에 그대로).
-- ------------------------------------------------------------------
create table if not exists public.it_itas_work (
  ticket_id        uuid not null
                   constraint it_itas_work_pkey primary key
                   constraint it_itas_work_ticket_id_fkey
                   references public.it_itas_tickets(id) on delete restrict,

  status           text not null default '대기',   -- '대기' | '처리중' | '보류' | '이관' | '완료'(아래 검사)
  handler          text not null default '',       -- 처리자(it_staff_names 이름, 20자)
  start_hm         text not null default '',       -- 시작 'HH:mm' 또는 ''(CS 시트 칸과 같은 꼴)
  end_hm           text not null default '',       -- 종료 'HH:mm' 또는 ''
  result           text not null default '',       -- 처리여부(20자 — 목록은 코드 상수 ITAS_RESULT_OPTIONS, DB 값 목록 검사 없음 — J15)
  handled          text not null default '',       -- 처리내용(2000자 — ② 때 CS 로 감)
  transfer_note    text not null default '',       -- 이관 메모(500자 — 우리만, ③ 전 임시)

  -- 마지막으로 저장할 때 본 CS·시트 처리 칸 { app: {handler, result, handled, start, end}, sheet: {handler, result, handled} }
  -- — 화면 비교(J21)·② 충돌 판단 기준. DB 는 객체인지만 봄(안 모양은 lib/itas/types.ts ItasWork.csBase).
  cs_base          jsonb not null default '{}'::jsonb,
  cs_unsent_at     timestamptz,                    -- "CS 로 아직 안 보낸 변경" 자리 — 저장 때 우리 값 ≠ 앱 또는 시트 사본이면 시각, 같으면 null(②가 비움)

  first_opened_at  timestamptz,                    -- 처음 연 때("새" = 이 줄 없음 또는 이 칸 없음)

  created_at       timestamptz not null default now(),
  -- 동시 수정 확인용(트리거가 모든 update 에서 갱신). 비교는 DB 가 준 문자열 그대로 .eq (JS Date 로 바꾸면 µs 가 잘려 늘 충돌).
  updated_at       timestamptz not null default now(),
  updated_by       text not null default ''        -- 저장한 사람(20자 — 이름 직접, 브라우저 기억)
);


-- ------------------------------------------------------------------
-- ③ 가져오기 상태 — 'main'(앱 목록 받기)·'one'(앱 한 건 받기)·'sheet'(시트 받기) 세 줄(아래에서 만들어 둠). 가져오기만 씀.
--    it_sales_import_state 와 같은 꼴. 겹침 막기(줄마다 따로 — 한쪽이 실패·건너뛰어도 다른 쪽은 함, J13):
--      update … set last_attempt_at = 지금 where id = '<줄>' and (last_attempt_at is null or last_attempt_at < 기준) returning *
--      → 동시에 둘이 와도 줄 잠금 뒤 두 번째는 조건을 다시 보고 0줄(한 명만 잡음).
--      기준 = main 100초·🔄 10초 / one 3초 / sheet 280초·🔄 30초.
--    last_error_code 는 성공이면 null(영업 가져오기와 같음 — '' 도 됨). 원문·연락처·키·업체명·시트 칸 값은 어느 칸에도 넣지 않음.
--    시트 사라짐 판단(K9)용 "지난 deep 줄 수"는 'sheet' 줄 last_counts 안에.
-- ------------------------------------------------------------------
create table if not exists public.it_itas_import_state (
  id               text not null
                   constraint it_itas_import_state_pkey primary key,  -- 'main' | 'one' | 'sheet'(아래 검사)
  last_attempt_at  timestamptz,               -- 마지막으로 받기를 시작한 때(겹침 막기 기준)
  last_success_at  timestamptz,
  last_deep_at     timestamptz,               -- 길게 받은 때(앱 90일·시트 4개월 — 한국 날짜로 그날 첫 한 번)
  -- 앱: no_key·forbidden·not_found·unreachable·bad_shape·too_many / 시트: no_key·quota·forbidden·header_changed·moved·unreachable·too_many
  -- / 공통: no_table·db_error — 또는 null(성공)
  last_error_code  text,
  last_error       text not null default '',  -- 쉬운 말 이유만(원문 없음)
  -- 건수 {fetched, created, changed, same, deleted, notIt, rechecked, rekeyed, dup, shifted, badShape …}
  last_counts      jsonb not null default '{}'::jsonb,
  updated_at       timestamptz not null default now()
);

insert into public.it_itas_import_state (id) values ('main'), ('one'), ('sheet')
on conflict (id) do nothing;


-- ------------------------------------------------------------------
-- 검사 — 같은 이름으로 지우고 다시 만듦(한도·값 목록을 바꾸면 이 파일을 고쳐 다시 실행 — 앱 한도와 같이).
-- DO 블록 하나 = 한 트랜잭션 → 지우고 다시 만드는 사이에 검사 없는 틈이 없고, 중간에 실패하면 전부 원래대로.
-- 글자 수는 char_length(한글 한 글자 = 1).
-- ------------------------------------------------------------------
do $$
begin
  -- ① 접수 ----------------------------------------------------------
  -- 열쇠 꼴: 'app:' / 'sheet:' 로 시작하고 뒤가 빈칸이 아님, 200자까지(null = 열쇠 없음 → 통과).
  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_app_key_form;
  alter table public.it_itas_tickets add constraint it_itas_tickets_app_key_form
    check (app_key is null
           or (char_length(app_key) <= 200 and app_key like 'app:%' and btrim(substr(app_key, 5)) <> ''));

  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_sheet_key_form;
  alter table public.it_itas_tickets add constraint it_itas_tickets_sheet_key_form
    check (sheet_key is null
           or (char_length(sheet_key) <= 200 and sheet_key like 'sheet:%' and btrim(substr(sheet_key, 7)) <> ''));

  -- 줄마다 앱 열쇠·시트 열쇠·남은 줄 가리킴 중 하나는 꼭 있음(열쇠도 연결도 없는 줄은 다시 찾을 길이 없음).
  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_has_key;
  alter table public.it_itas_tickets add constraint it_itas_tickets_has_key
    check (app_key is not null or sheet_key is not null or merged_into is not null);

  -- 흡수된 줄(merged_into 있음): 자기 자신을 가리킬 수 없음 · 열쇠는 비움(K13 — 남은 줄이 가져감. 흡수된 줄이 열쇠를 쥐고 있으면
  -- 다음 받기가 숨은 줄만 고치고 남은 줄은 낡음) · 처리 기록 표시 없음(K14 — 처리 기록이 붙은 줄은 흡수되지 않음).
  -- 앱의 조건부 update(has_work = false and merged_into is null / merged_into is null)가 막는 것을 DB 도 한 번 더 막음.
  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_merged_not_self;
  alter table public.it_itas_tickets add constraint it_itas_tickets_merged_not_self
    check (merged_into is null or merged_into <> id);

  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_merged_no_keys;
  alter table public.it_itas_tickets add constraint it_itas_tickets_merged_no_keys
    check (merged_into is null or (app_key is null and sheet_key is null));

  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_merged_no_work;
  alter table public.it_itas_tickets add constraint it_itas_tickets_merged_no_work
    check (merged_into is null or not has_work);

  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_link_rule_values;
  alter table public.it_itas_tickets add constraint it_itas_tickets_link_rule_values
    check (link_rule in ('', 'time', 'asset'));

  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_via_values;
  alter table public.it_itas_tickets add constraint it_itas_tickets_via_values
    check (via in ('direct', 'feed'));

  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_symptom_len;
  alter table public.it_itas_tickets add constraint it_itas_tickets_symptom_len
    check (char_length(symptom) <= 4000);

  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_summary_len;
  alter table public.it_itas_tickets add constraint it_itas_tickets_summary_len
    check (char_length(summary) <= 120);

  -- 사진은 배열([…])만, 12장까지. case 로 순서를 정함(배열이 아니면 길이 함수를 부르기 전에 거절 — 오류 대신 23514).
  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_photos_shape;
  alter table public.it_itas_tickets add constraint it_itas_tickets_photos_shape
    check (case when jsonb_typeof(photos) = 'array' then jsonb_array_length(photos) <= 12 else false end);

  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_photo_count_nonneg;
  alter table public.it_itas_tickets add constraint it_itas_tickets_photo_count_nonneg
    check (photo_count >= 0);

  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_cs_handling_is_object;
  alter table public.it_itas_tickets add constraint it_itas_tickets_cs_handling_is_object
    check (jsonb_typeof(cs_handling) = 'object');

  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_sheet_handling_is_object;
  alter table public.it_itas_tickets add constraint it_itas_tickets_sheet_handling_is_object
    check (jsonb_typeof(sheet_handling) = 'object');

  -- ② 처리 기록 ------------------------------------------------------
  -- 값을 더하려면 여기 목록과 lib/itas/types.ts ItasStatus 를 같이.
  alter table public.it_itas_work drop constraint if exists it_itas_work_status_values;
  alter table public.it_itas_work add constraint it_itas_work_status_values
    check (status in ('대기', '처리중', '보류', '이관', '완료'));

  alter table public.it_itas_work drop constraint if exists it_itas_work_handler_len;
  alter table public.it_itas_work add constraint it_itas_work_handler_len
    check (char_length(handler) <= 20);

  -- 'HH:mm'(00:00~23:59, 두 자리) 또는 ''. '9:30'·'24:00'·'09:30:00' 은 거절.
  alter table public.it_itas_work drop constraint if exists it_itas_work_start_hm_form;
  alter table public.it_itas_work add constraint it_itas_work_start_hm_form
    check (start_hm = '' or start_hm ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

  alter table public.it_itas_work drop constraint if exists it_itas_work_end_hm_form;
  alter table public.it_itas_work add constraint it_itas_work_end_hm_form
    check (end_hm = '' or end_hm ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

  alter table public.it_itas_work drop constraint if exists it_itas_work_result_len;
  alter table public.it_itas_work add constraint it_itas_work_result_len
    check (char_length(result) <= 20);

  alter table public.it_itas_work drop constraint if exists it_itas_work_handled_len;
  alter table public.it_itas_work add constraint it_itas_work_handled_len
    check (char_length(handled) <= 2000);

  alter table public.it_itas_work drop constraint if exists it_itas_work_transfer_note_len;
  alter table public.it_itas_work add constraint it_itas_work_transfer_note_len
    check (char_length(transfer_note) <= 500);

  alter table public.it_itas_work drop constraint if exists it_itas_work_cs_base_is_object;
  alter table public.it_itas_work add constraint it_itas_work_cs_base_is_object
    check (jsonb_typeof(cs_base) = 'object');

  alter table public.it_itas_work drop constraint if exists it_itas_work_updated_by_len;
  alter table public.it_itas_work add constraint it_itas_work_updated_by_len
    check (char_length(updated_by) <= 20);

  -- ③ 가져오기 상태 --------------------------------------------------
  alter table public.it_itas_import_state drop constraint if exists it_itas_import_state_id_values;
  alter table public.it_itas_import_state add constraint it_itas_import_state_id_values
    check (id in ('main', 'one', 'sheet'));

  alter table public.it_itas_import_state drop constraint if exists it_itas_import_state_last_counts_is_object;
  alter table public.it_itas_import_state add constraint it_itas_import_state_last_counts_is_object
    check (jsonb_typeof(last_counts) = 'object');
end
$$;


-- ------------------------------------------------------------------
-- 색인 (app_key·sheet_key 는 위 unique 가 색인을 겸함 — null 은 여러 줄이어도 됨)
-- ------------------------------------------------------------------
-- 목록(기간 30·90·365일)·deep 비교("90일 안 줄이 있나")·합치기 후보(최근 14일)
create index if not exists it_itas_tickets_receipt_date_idx on public.it_itas_tickets (receipt_date desc);
-- 시트 지문으로 찾기(K8 — 열쇠가 바뀐 줄) — 지문 있는 줄만.
create index if not exists it_itas_tickets_sheet_fp_idx
  on public.it_itas_tickets (sheet_fp)
  where sheet_fp <> '';
-- 확인 읽기(J5 — 앱 접수 중 CS 기준 안 끝났고 지움·IT 아님·흡수됨이 아닌 줄 중 접수 120일 안) — 그런 줄만.
create index if not exists it_itas_tickets_open_idx
  on public.it_itas_tickets (received_at)
  where app_key is not null and not cs_done and not cs_deleted and not cs_not_it and merged_into is null;
-- 흡수된 줄 찾기(K16 되돌리기·남은 줄 쪽에서) + 남은 줄을 지울 때 연결(restrict)이 이 표를 찾는 색인 — 흡수된 줄만.
create index if not exists it_itas_tickets_merged_into_idx
  on public.it_itas_tickets (merged_into)
  where merged_into is not null;
-- 숫자 카드·홈(처리 중 n 등)
create index if not exists it_itas_work_status_idx on public.it_itas_work (status);


-- ------------------------------------------------------------------
-- updated_at 자동 갱신(schema.sql 등 다른 파일의 것과 내용이 똑같음 — 맨 앞 확인에서 같은지 봤음. 없을 때를 대비해 다시 만들어 둠)
-- ① 은 updated_at 이 없음(first_seen_at·changed_at·last_seen_at·linked_at 을 가져오기가 직접 씀).
-- ------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists it_itas_work_set_updated_at on public.it_itas_work;
create trigger it_itas_work_set_updated_at
  before update on public.it_itas_work
  for each row execute function public.set_updated_at();

drop trigger if exists it_itas_import_state_set_updated_at on public.it_itas_import_state;
create trigger it_itas_import_state_set_updated_at
  before update on public.it_itas_import_state
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근.
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated 권한을 자동으로 주므로 명시적으로 회수)
-- ------------------------------------------------------------------
alter table public.it_itas_tickets      enable row level security;
alter table public.it_itas_work         enable row level security;
alter table public.it_itas_import_state enable row level security;

revoke all on table
  public.it_itas_tickets,
  public.it_itas_work,
  public.it_itas_import_state
from anon, authenticated;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on table public.it_itas_tickets      is 'ITAS — IT AS 접수(앱 접수·IT AS접수 시트 줄, 접수 하나 = 한 줄, 가져오기만 씀 — has_work 만 화면). 흡수된 줄은 merged_into. address·receiver_name·receiver_phone 은 개인정보(서버 전용)';
comment on table public.it_itas_work         is 'ITAS — IT 처리 기록(접수 하나 = 한 줄, 화면만 씀). 이번 단계에서는 CS 앱·시트로 안 감 — IT 가 적은 값이 있는 유일한 곳';
comment on table public.it_itas_import_state is 'ITAS — 받기 상태(main 앱 목록·one 앱 한 건·sheet 시트, 원문·연락처 없음)';

comment on column public.it_itas_tickets.app_key        is '앱 접수 열쇠 app:<CS 접수 id> — 겹침 막기(upsert 대상). 시트만 줄·흡수된 줄은 null';
comment on column public.it_itas_tickets.sheet_key      is '시트 열쇠 sheet:<YYYY-MM>:<순2> 또는 sheet:<YYYY-MM>:h<지문 12자> — 겹침 막기. 앱만 줄·흡수된 줄은 null';
comment on column public.it_itas_tickets.sheet_fp       is '시트 지문(sha256) — 열쇠가 바뀐 줄 찾기(K8). 응답에 안 보냄';
comment on column public.it_itas_tickets.sheet_row_no   is '마지막으로 읽은 시트 줄 번호 — 링크용(열쇠 아님)';
comment on column public.it_itas_tickets.cs_type        is '앱 IT 탭 기준 종류 — IT 판정이면 IT, 아니면 CS type 원문';
comment on column public.it_itas_tickets.symptom        is '증상 원문(4000자) — 상세만. 손님 번호가 섞일 수 있어 로그·응답·목록 금지(목록은 summary)';
comment on column public.it_itas_tickets.summary        is '목록 한 줄(120자) — 전화 꼴 가림(rules.ts maskPhones)';
comment on column public.it_itas_tickets.notes          is '참고사항(앱) — 상세만. 손님 번호가 섞일 수 있어 로그·응답·목록 금지';
comment on column public.it_itas_tickets.address        is '개인정보 — 서버 전용, 상세 화면에만. 로그·응답·목록·홈·상태 표 금지';
comment on column public.it_itas_tickets.receiver_name  is '개인정보(접수자 성함) — 서버 전용, 상세 화면에만. 로그·응답·목록·홈·상태 표 금지';
comment on column public.it_itas_tickets.receiver_phone is '개인정보(접수자 연락처 — 앱 또는 시트 원문) — 서버 전용, 상세 화면에만(tel: 링크). 로그·응답·목록·홈·상태 표 금지';
comment on column public.it_itas_tickets.photos         is '앱 사진 주소 배열(12장까지, 옮기지 않음) — 상세에서 누를 때만 불러옴';
comment on column public.it_itas_tickets.cs_done        is 'CS 쪽 끝남 = 앱 기준 끝남 또는 시트 처리여부가 끝난 꼴(K15)';
comment on column public.it_itas_tickets.cs_handling    is '앱 처리 칸 지금 값 {handler, result, handled, start, end, extraCount, linked, csTransferAt, csTransferBy}';
comment on column public.it_itas_tickets.sheet_handling is '시트 처리 칸 지금 값 {handler, result(원문), handled}';
comment on column public.it_itas_tickets.sheet_gone     is '시트에서 사라짐(K9 — 지우지 않음, 다시 나오면 false)';
comment on column public.it_itas_tickets.app_hash       is '앱 줄(키 정렬 JSON) sha256 — 같으면 안 씀, 빈칸이면 다음 받기 때 다시 씀. 응답에 안 보냄';
comment on column public.it_itas_tickets.sheet_hash     is '시트 줄(K2 칸) sha256 — 같으면 안 씀, 빈칸이면 다음 받기 때 다시 씀. 응답에 안 보냄';
comment on column public.it_itas_tickets.merged_into    is '흡수된 줄 → 남은 줄 id(K13, 같은 표 연결·지우기 막음). 흡수된 줄은 열쇠 없음·has_work 없음(검사)';
comment on column public.it_itas_tickets.link_rule      is '합친 근거: time(접수 시각) · asset(자산·시리얼) · 빈 값';
comment on column public.it_itas_tickets.has_work       is '처리 줄이 있음 — 화면만 씀(처음 열 때 merged_into is null 조건부). 가져오기는 안 씀(K14)';
comment on column public.it_itas_work.status            is '서버가 계산(J18): 보류 체크 → 보류 / 방문·A/S·교체이관 → 이관 / 처리여부·종료 → 완료 / 시작·처리자 → 처리중 / 그 밖 대기';
comment on column public.it_itas_work.cs_base           is '마지막으로 저장할 때 본 처리 칸 {app: {handler, result, handled, start, end}, sheet: {handler, result, handled}} — 비교(J21)·② 충돌 기준';
comment on column public.it_itas_work.cs_unsent_at      is 'CS 로 아직 안 보낸 변경이 생긴 때(우리 값 ≠ 앱 또는 시트 사본) — 같으면 null, ② 보내기가 비움';
comment on column public.it_itas_work.updated_at        is '동시 수정 확인(트리거) — DB 가 준 문자열 그대로 .eq';

notify pgrst, 'reload schema';
