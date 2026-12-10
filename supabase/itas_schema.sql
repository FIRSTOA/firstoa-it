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
--   !! 블록 A2 를 실행한 DB: 이 예시는 창구 원격 탭 열쇠(cs_sheet_key)를 모릅니다. 두 줄 중 하나라도 cs_sheet_key 가 있거나
--      link_rule 이 'cs'(CS 가 이어 준 줄)면 **이 예시를 쓰지 마세요** — 'cs' 로 합친 줄은 흡수된 줄의 창구 열쇠까지 남은 줄로
--      옮겨져 있어서, 예시대로 하면 창구 열쇠가 남은 줄에 그대로 남고 창구 받기가 되살린 줄 대신 남은 줄을 계속 고칩니다.
--      그때는 팀장이 cs_sheet_key 까지 옮기는 판을 따로 만들어 sql-review 를 거친 뒤 실행. 아래 먼저 확인 때 같이 보세요(A2 뒤에만 —
--      A2 전 DB 에는 이 칸이 없어 오류): select id, cs_sheet_key from public.it_itas_tickets where id in ('<남은 줄 id>', '<흡수된 줄 id>'); !!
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
-- 다음 블록(이 파일 맨 끝에 덧붙임):
--   블록 A2(② CS 창구 — 2026-12-10, 설계 docs/tasks/2026-12-10-itas-window.md §8) = 접수 표에 창구 원격 탭 열쇠 칸 cs_sheet_key +
--     새 표 it_itas_push(CS 로 보내기 차례·잠금·결과·보류 칸·기준값). 처리 표 it_itas_work 는 바꾸지 않음
--     (처음 계획의 "it_itas_work 에 push_* 칸" 대신 — 설계 M29). cs_base·cs_unsent_at 은 여기 블록 A 에 이미 있음.
--     아래 검사 DO 블록은 cs_sheet_key 칸이 있으면(= A2 를 실행한 DB) 열쇠·합친 줄·합친 근거 검사 셋을 A2 모양으로 만듦
--     → A2 뒤에 파일 전체를 다시 실행해도 검사가 옛 모양으로 돌아가지 않음.
--   블록 B1(⑥-a 점검표 · ④⑤ CS 방문 이관 — 2026-12-10, 설계 docs/tasks/2026-12-10-itas-stage3.md §8) = 새 표 둘:
--     it_itas_checklists(점검표 한 장 — id 가 공개 링크 /checklist?id= 열쇠) · it_itas_transfers(이관 요청 한 건 — 일정·처리여부·카톡 단계).
--     둘 다 ① 접수를 가리킴(지우기 막음) → B1 을 실행한 DB 에서 위 되돌리기(① 지우기)는 멈춤 — B1 되돌리기(B1 머리 주석)를 먼저.
--   블록 B2(⑥-b AI·양식)·B3(⑥-c 현장 결과) = 아직 없음(설계 §8).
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
-- 블록 A2(이 파일 맨 끝)를 실행한 DB 면 접수 표에 cs_sheet_key 칸이 있음 → 검사 셋(has_key·merged_no_keys·link_rule_values)을
--   A2 모양(창구 원격 탭 열쇠·합친 근거 'cs' 포함 — 맨 끝 A2 의 것과 글자까지 같음)으로, 칸이 없으면 ①'' 모양으로 만듦.
--   그래서 A2 뒤에 파일 전체를 다시 실행해도 검사 셋이 옛 모양으로 돌아가지 않음(A2 의 되돌리기로 칸을 지운 뒤면 ①'' 모양 — 그것도 맞음).
--   cs_sheet_key 를 쓰는 문장은 칸이 있을 때의 if 안에만 있음(plpgsql 은 실행하는 문장만 해석 — 칸이 없는 DB 에서도 오류 없음).
-- ------------------------------------------------------------------
do $$
declare
  has_cs boolean;
begin
  has_cs := exists (select 1 from pg_attribute a
                     where a.attrelid = 'public.it_itas_tickets'::regclass
                       and a.attname = 'cs_sheet_key'
                       and a.attnum > 0
                       and not a.attisdropped);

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
  --   A2 뒤(has_cs)에는 창구 원격 탭 열쇠(cs_sheet_key)만 있는 줄도 됨.
  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_has_key;
  if has_cs then
    alter table public.it_itas_tickets add constraint it_itas_tickets_has_key
      check (app_key is not null or sheet_key is not null or cs_sheet_key is not null or merged_into is not null);
  else
    alter table public.it_itas_tickets add constraint it_itas_tickets_has_key
      check (app_key is not null or sheet_key is not null or merged_into is not null);
  end if;

  -- 흡수된 줄(merged_into 있음): 자기 자신을 가리킬 수 없음 · 열쇠는 비움(K13 — 남은 줄이 가져감. 흡수된 줄이 열쇠를 쥐고 있으면
  -- 다음 받기가 숨은 줄만 고치고 남은 줄은 낡음) · 처리 기록 표시 없음(K14 — 처리 기록이 붙은 줄은 흡수되지 않음).
  -- 앱의 조건부 update(has_work = false and merged_into is null / merged_into is null)가 막는 것을 DB 도 한 번 더 막음.
  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_merged_not_self;
  alter table public.it_itas_tickets add constraint it_itas_tickets_merged_not_self
    check (merged_into is null or merged_into <> id);

  --   A2 뒤(has_cs)에는 흡수된 줄의 창구 원격 탭 열쇠(cs_sheet_key)도 비움.
  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_merged_no_keys;
  if has_cs then
    alter table public.it_itas_tickets add constraint it_itas_tickets_merged_no_keys
      check (merged_into is null or (app_key is null and sheet_key is null and cs_sheet_key is null));
  else
    alter table public.it_itas_tickets add constraint it_itas_tickets_merged_no_keys
      check (merged_into is null or (app_key is null and sheet_key is null));
  end if;

  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_merged_no_work;
  alter table public.it_itas_tickets add constraint it_itas_tickets_merged_no_work
    check (merged_into is null or not has_work);

  -- 합친 근거: A2 뒤(has_cs)에는 'cs'(CS 가 이어 준 줄) 더함.
  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_link_rule_values;
  if has_cs then
    alter table public.it_itas_tickets add constraint it_itas_tickets_link_rule_values
      check (link_rule in ('', 'time', 'asset', 'cs'));
  else
    alter table public.it_itas_tickets add constraint it_itas_tickets_link_rule_values
      check (link_rule in ('', 'time', 'asset'));
  end if;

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



-- ==================================================================
-- 블록 A2 (2026-12-10) — ITAS ② CS 쪽 IT 창구: ① 접수 표에 창구 원격 탭 열쇠 칸 ② CS 로 보내기 결과 표
--
-- ※ 위 블록 A 를 이미 실행한 DB 는 **이 블록만** 복사해서 SQL Editor 에서 한 번 실행하세요(New query 에 붙여넣고 Run).
--   다시 실행할 일이 생겨도 보통은 이 블록 A2 만. 파일 전체를 다시 실행해도 결과는 같습니다 —
--   위 블록 A 의 검사 DO 블록이 cs_sheet_key 칸을 보고(있으면) 검사 셋(has_key·merged_no_keys·link_rule_values)을
--   이 블록과 같은 모양으로 만들므로, 창구 열쇠만 있는 접수나 합친 근거 'cs' 줄이 있어도 멈추거나 옛 모양으로 돌아가지 않습니다.
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase** SQL Editor 입니다.
--    CS 쪽 Supabase(카톡 outbox·CS 창구가 있는 곳)에서 실행하지 마세요 — 거기엔 아무것도 만들지 않습니다. !!
--
-- 무엇을 위한 블록인가(쉬운 말):
--   ITAS 가 CS 앱 접수를 공개 키로 직접 읽던 것을 CS 가 열어 준 IT 전용 창구로 바꾸고(받기),
--   ITAS 에 적은 처리(처리자·시작·종료·처리여부·처리내용)를 저장할 때 저절로 그 창구로 CS 에 돌려씁니다(보내기).
--   'IT AS접수' 누적 시트는 지금처럼 같이 읽습니다(사용자 답 Q2).
--   설계: docs/tasks/2026-12-10-itas-window.md (맨 위 사용자 답 Q1~Q4 → 결정 M1~M47 → §8).
--   처음 계획(it_itas_work 에 push_* 칸) 대신 — 처리 표(it_itas_work)는 바꾸지 않습니다(M29 — 보내기 결과는 새 표에만).
--
-- 무엇이 바뀌나:
--   ① 접수 표(it_itas_tickets)에 칸 하나 — cs_sheet_key text (null 허용, 기본값 없음, 같은 열쇠 두 줄 금지)
--        = CS 창구가 주는 **원격 탭 줄** 열쇠 'sheet:<YYYY-MM>:<순번>'. 창구 받기만 씀(M16·M17).
--        누적 시트 열쇠 sheet_key 와 따로 둡니다 — 보통 글자가 같지만, 순번이 겹치거나 빈 줄에서
--        두 받기가 한 칸을 서로 바꿔 쓰며 출렁이지 않게.
--      검사 넷: 새 cs_sheet_key 꼴 + 블록 A 검사 셋을 **같은 이름으로** 다시(넓히기만 — 지금 줄은 전부 그대로 통과.
--        블록 A 의 검사 DO 블록도 이 칸이 있으면 같은 모양으로 만듦):
--        it_itas_tickets_has_key          열쇠 하나는 꼭 있음 — 앱 · 누적 시트 · **창구 원격 탭** · 남은 줄 가리킴 중 하나
--        it_itas_tickets_merged_no_keys   합친(흡수된) 줄은 열쇠를 비움 — 앱 · 누적 시트 · **창구 원격 탭** 셋 다
--        it_itas_tickets_link_rule_values 합친 근거에 **'cs'**(CS 가 이어 준 줄 — M18) 더함
--   ② 새 표 it_itas_push — CS 로 보내기 차례·잠금·결과·보류 칸·보낸 뒤 기준값(접수 하나 = 한 줄, M29·M41~M44).
--        처리 줄(it_itas_work)이 있는 접수에만 생김(연결 — 보내기 기록이 있는 처리 줄을 지우려 하면 막음).
--        보내기는 처리 표를 고치지 않으므로 열려 있는 입력 창이 가짜 "다른 사람이 먼저 저장" 충돌을 내지 않습니다.
--   데이터를 바꾸는 문장 없음(insert·update·delete 없음). 기존 접수 줄의 cs_sheet_key 는 null(표를 다시 쓰지 않고 바로 끝남).
--   검사를 다시 만들 때 접수 표를 한 번 훑으며 잠깐 잠급니다(줄이 수천 개 안쪽이라 순간 — 그 사이 받기는 잠깐 기다렸다 이어짐).
--
-- 실행 전에도 앱이 도나요: 네.
--   지금 돌고 있는 앱(①'' 읽기만 판)은 새 칸·새 표를 모릅니다 — 먼저 실행해도 나중에 실행해도 그대로입니다.
--   ②-a 판(스위치 ITAS_FEED_SOURCE='direct' · ITAS_PUSH_MODE='off')도 새 칸을 쓰지 않습니다.
--   ②판이 이 블록보다 먼저 배포되면 보내기 상자만 "SQL A2 먼저", 저장·받기는 그대로(설계 §8 — 앱 쪽 "칸 없음" 판정은 개발실이 넣음).
--   **'feed'(②-b)로 켜기 전에 이 블록이 먼저 있어야** 창구 원격 탭 줄을 받고 CS 로 보낼 수 있습니다.
--
-- 먼저 있어야 하는 것: 위 블록 A(접수·처리 표, updated_at 함수). 없으면 맨 앞 확인에서 멈춥니다.
-- 여러 번 실행해도 안전합니다: add column if not exists / create table if not exists / create index if not exists /
--   drop trigger if exists / 겹침 막기(unique)는 pg_constraint 에 같은 이름이 없을 때만 만듦 /
--   검사는 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션 — 틈 없음, 중간에 실패하면 그 블록 전부 원래대로).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 검사·트리거를 같은 이름으로 지우고 바로 다시 만드는 줄
--   (drop constraint if exists · drop trigger if exists) 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
-- 맨 앞 확인에서 **아무것도 바꾸기 전에** 쉬운 말로 멈추는 경우: 블록 A 가 없음 · updated_at 함수 내용이 다름 ·
--   cs_sheet_key 칸이나 it_itas_push 표가 이미 다른 모양으로 있음 · 쓰려는 이름이 다른 것에 쓰여 있음 ·
--   지금 접수 줄 중 새 검사에 걸리는 줄이 있음(건수만 알려 줌 — 넓히기만 하므로 보통 0).
--
-- 보안: 다른 it_* 대장과 같은 모델 — it_itas_push 도 RLS 켜고 정책 없음 + anon·authenticated 권한 회수
--   → 서버(관리자 키, service_role)로만. 정책·grant 를 만들지 않습니다. 번호 시퀀스 없음(열쇠 = 접수 uuid).
--   접수 표의 새 칸은 같은 표라 블록 A 의 RLS·권한 회수가 그대로 적용됩니다.
--   it_itas_push 의 held·ack 에는 처리내용 글(우리 값·CS 값)이 들어갑니다 — it_itas_work.handled 와 같은 급
--   (서버 전용·상세 화면만·로그 금지). history 에는 값이 없습니다(때·이름·칸 이름·결과 코드만).
--   code 는 우리 코드만 — 소문자·숫자·밑줄 40자(검사로 막음 → CS 가 보낸 오류 글이 이 표에 들어갈 수 없음).
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 필요하면 팀장이 sql-review 를 거쳐 한 번만.
--   (가) 보내기만 되돌림 — 앱을 먼저 ITAS_PUSH_MODE='off' 로(스위치 한 줄 + 배포). 그 뒤:
--     !! 지우면 영구히 사라짐: 언제·누가 무엇을 CS 로 보냈는지, 보류 칸(CS 에서 바뀌어 안 보낸 칸), 보낸 뒤 기준값(ack).
--        CS 에 이미 들어간 값은 CS 쪽에 그대로 남습니다. 데이터가 있으면 먼저 Table Editor 에서 it_itas_push 를 CSV 로
--        내보내 두세요(held·ack 에 처리내용 글이 있으니 다 쓴 뒤 지우세요). !!
--     drop table if exists public.it_itas_push;
--     notify pgrst, 'reload schema';
--   (나) 접수 표 칸까지 되돌림 — 앱을 먼저 ITAS_FEED_SOURCE='direct' 로(배포) + 위 (가). 그 뒤 먼저 셈:
--     select count(*) filter (where cs_sheet_key is not null and app_key is null and sheet_key is null and merged_into is null) as cs_key_only,
--            count(*) filter (where link_rule = 'cs') as cs_linked
--       from public.it_itas_tickets;
--     cs_key_only 가 0 이 아니면 멈춤 — 그 접수는 열쇠가 창구 열쇠 하나뿐이라 칸을 지우면 다시 찾을 길이 없고 옛 has_key 도 못 맞춤.
--     cs_linked 가 0 이 아니면 멈춤 — 옛 link_rule 검사를 못 맞춤(그 줄을 어떻게 할지 팀장이 정함).
--     둘 다 0 일 때만 아래(검사를 옛 모양으로 **먼저** — 칸부터 지우면 그 칸을 쓰는 has_key·merged_no_keys 검사가 소리 없이 같이 지워짐.
--     DO 블록 하나라 중간에 실패하면 전부 원래대로):
--     do $$
--     begin
--       alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_has_key;
--       alter table public.it_itas_tickets add constraint it_itas_tickets_has_key
--         check (app_key is not null or sheet_key is not null or merged_into is not null);
--       alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_merged_no_keys;
--       alter table public.it_itas_tickets add constraint it_itas_tickets_merged_no_keys
--         check (merged_into is null or (app_key is null and sheet_key is null));
--       alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_link_rule_values;
--       alter table public.it_itas_tickets add constraint it_itas_tickets_link_rule_values
--         check (link_rule in ('', 'time', 'asset'));
--       alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_cs_sheet_key_form;
--       alter table public.it_itas_tickets drop column if exists cs_sheet_key;   -- 겹침 막기(unique)·색인도 같이 지워짐
--     end
--     $$;
--     notify pgrst, 'reload schema';
--     (창구 열쇠가 있던 접수는 앱 열쇠·누적 시트 열쇠로 그대로 이어지고, 나중에 'feed' 를 다시 켜면 M17 순서로 창구 열쇠가 다시 붙음)
--     (되돌린 뒤 블록 A 를 다시 실행해도 칸이 없으므로 검사 셋은 ①'' 모양 그대로 — 맞음)
--
-- 블록 A 머리 주석의 "잘못 합친 접수 되돌리기"(K16) 예시는 cs_sheet_key 를 모릅니다 — cs_sheet_key 가 찬 줄이나
--   합친 근거 'cs' 줄에는 그 예시를 쓰지 말고 팀장이 따로(sql-review). 까닭은 그 예시 위 경고에 적음.
-- ==================================================================


-- ------------------------------------------------------------------
-- A2 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤, 읽기만)
--   (가) 블록 A 의 접수·처리 표가 있나
--   (나) updated_at 함수가 있고 다른 파일들과 같은 내용인가(새 표 트리거가 씀 — 이 블록은 함수를 다시 만들지 않음)
--   (다) cs_sheet_key 칸이 이미 있으면 모양(text · null 허용 · 기본값 없음)과 같은 칸의 다른 겹침 막기,
--        겹침 막기 이름(it_itas_tickets_cs_sheet_key_key)이 다른 것에 쓰였는지
--        (add column if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뛰어서)
--   (라) it_itas_push 가 이미 있으면 표인지 · 칸 모양(종류 · not null · 기본값 있음/없음) · 기본 열쇠 · 처리 표로 이어 주는 연결(지우기 막음),
--        색인 이름이 다른 것에 쓰였는지(create … if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뛰어서)
--   (마) 지금 접수 줄이 새 검사 넷에 걸리나 — 건수만(값은 안 보여 줌)
-- ------------------------------------------------------------------
do $$
declare
  bad      text;
  rk       "char";
  cs_att   smallint;
  fn_ret   oid;
  fn_lang  text;
  fn_src   text;
  n_key    bigint;
  n_merged bigint;
  n_rule   bigint;
  n_form   bigint;
begin
  -- (가) 블록 A
  if to_regclass('public.it_itas_tickets') is null or to_regclass('public.it_itas_work') is null then
    raise exception 'ITAS 접수·처리 표(it_itas_tickets·it_itas_work)가 아직 없어요 — 이 파일 위쪽 블록 A 를 먼저 실행한 뒤 블록 A2 를 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  -- (나) updated_at 함수(블록 A 의 맨 앞 확인과 같은 기준)
  if to_regprocedure('public.set_updated_at()') is null then
    raise exception 'updated_at 함수(public.set_updated_at)가 없어요 — 이 파일 위쪽 블록 A 를 먼저 실행해 주세요. 아무것도 바꾸지 않았어요.';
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

  -- (다) 창구 원격 탭 열쇠 칸
  select a.attnum
    into cs_att
    from pg_attribute a
   where a.attrelid = 'public.it_itas_tickets'::regclass
     and a.attname = 'cs_sheet_key'
     and a.attnum > 0
     and not a.attisdropped;

  if cs_att is not null then
    select format_type(a.atttypid, a.atttypmod)
             || case when a.attnotnull then ' not null' else '' end
             || case when a.atthasdef then ' default' else '' end
      into bad
      from pg_attribute a
     where a.attrelid = 'public.it_itas_tickets'::regclass
       and a.attnum = cs_att
       and (format_type(a.atttypid, a.atttypmod) <> 'text' or a.attnotnull or a.atthasdef);

    if bad is not null then
      raise exception 'ITAS 접수 표에 cs_sheet_key 칸이 이미 다른 모양(%)으로 있어요 — text·null 허용·기본값 없음이어야 해요. 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    -- 같은 칸에 다른 이름의 겹침 막기(unique)·기본 열쇠가 있으면 같은 일을 하는 색인이 둘이 됨
    select string_agg(c.conname, ', ')
      into bad
      from pg_constraint c
     where c.conrelid = 'public.it_itas_tickets'::regclass
       and c.contype in ('u', 'p')
       and c.conkey = array[cs_att]
       and c.conname <> 'it_itas_tickets_cs_sheet_key_key';

    if bad is not null then
      raise exception 'ITAS 접수 표의 cs_sheet_key 칸에 다른 이름의 겹침 막기(%)가 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;
  end if;

  if exists (select 1 from pg_constraint c
              where c.conrelid = 'public.it_itas_tickets'::regclass
                and c.conname  = 'it_itas_tickets_cs_sheet_key_key') then
    if cs_att is null
       or not exists (select 1 from pg_constraint c
                       where c.conrelid = 'public.it_itas_tickets'::regclass
                         and c.conname  = 'it_itas_tickets_cs_sheet_key_key'
                         and c.contype  = 'u'
                         and c.conkey   = array[cs_att]) then
      raise exception 'ITAS 접수 표에 it_itas_tickets_cs_sheet_key_key 라는 이름이 cs_sheet_key 겹침 막기가 아닌 것으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  elsif to_regclass('public.it_itas_tickets_cs_sheet_key_key') is not null then
    raise exception 'it_itas_tickets_cs_sheet_key_key 라는 이름이 이미 다른 것(색인 등)에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (라) 보내기 결과 표
  if to_regclass('public.it_itas_push') is not null then
    select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_itas_push');
    if rk not in ('r', 'p') then
      raise exception 'it_itas_push 가 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    bad := null;
    -- 기본값은 "있어야 함/없어야 함" 둘 다 봄 — 예: 잠금 칸(started_at)에 기본값(now() 등)이 있으면 새 줄이 잠긴 채 생김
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
        ( 2, 'state',           'text',                     true,  true ),
        ( 3, 'queued_at',       'timestamp with time zone', false, false),
        ( 4, 'queued_work_at',  'text',                     true,  true ),
        ( 5, 'started_at',      'timestamp with time zone', false, false),
        ( 6, 'push_key',        'text',                     true,  true ),
        ( 7, 'target',          'text',                     true,  true ),
        ( 8, 'db_result',       'text',                     true,  true ),
        ( 9, 'sheet_result',    'text',                     true,  true ),
        (10, 'code',            'text',                     true,  true ),
        (11, 'sheet_row',       'integer',                  false, false),
        (12, 'conflict_fields', 'jsonb',                    true,  true ),
        (13, 'held',            'jsonb',                    true,  true ),
        (14, 'attempted_at',    'timestamp with time zone', false, false),
        (15, 'ok_at',           'timestamp with time zone', false, false),
        (16, 'attempts',        'integer',                  true,  true ),
        (17, 'pushed_by',       'text',                     true,  true ),
        (18, 'ack',             'jsonb',                    true,  true ),
        (19, 'ack_at',          'timestamp with time zone', false, false),
        (20, 'pushed_work_at',  'text',                     true,  true ),
        (21, 'history',         'jsonb',                    true,  true ),
        (22, 'created_at',      'timestamp with time zone', true,  true ),
        (23, 'updated_at',      'timestamp with time zone', true,  true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = 'public.it_itas_push'::regclass
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or a.atthasdef  <> w.def;

    if bad is not null then
      raise exception 'ITAS 보내기 결과 표(it_itas_push)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'ticket_id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_itas_push'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
      raise exception 'ITAS 보내기 결과 표(it_itas_push)에 기본 열쇠(ticket_id)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    -- it_itas_push → 처리 표 연결(처리 줄을 지우려 하면 막음 = on delete restrict)
    if not exists (
         select 1
           from pg_constraint c
           join pg_attribute a  on a.attrelid  = c.conrelid  and a.attname  = 'ticket_id' and a.attnum  > 0 and not a.attisdropped
           join pg_attribute fa on fa.attrelid = c.confrelid and fa.attname = 'ticket_id' and fa.attnum > 0 and not fa.attisdropped
          where c.conrelid    = 'public.it_itas_push'::regclass
            and c.contype     = 'f'
            and c.confrelid   = 'public.it_itas_work'::regclass
            and c.conkey      = array[a.attnum]
            and c.confkey     = array[fa.attnum]
            and c.confdeltype = 'r') then
      raise exception 'ITAS 보내기 결과 표(it_itas_push)에 처리 표로 이어 주는 연결(지우기 막음)이 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;

  -- 색인 이름: 있으면 it_itas_push 의 색인이어야 함(표가 없는데 이 이름이 있으면 다른 것)
  if to_regclass('public.it_itas_push_attention_idx') is not null
     and not exists (select 1 from pg_index i
                      where i.indexrelid = to_regclass('public.it_itas_push_attention_idx')
                        and i.indrelid   = to_regclass('public.it_itas_push')) then
    raise exception 'it_itas_push_attention_idx 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (마) 지금 줄이 새 검사 넷에 걸리나(검사와 같은 식 — 식이 거짓인 줄만 셈, null 은 검사처럼 통과)
  --      cs_sheet_key 칸이 아직 없으면(처음 실행) 그 칸은 전부 null 로 보고 셈.
  if cs_att is not null then
    execute $q$
      select count(*) filter (where not (app_key is not null or sheet_key is not null or cs_sheet_key is not null or merged_into is not null)),
             count(*) filter (where not (merged_into is null or (app_key is null and sheet_key is null and cs_sheet_key is null))),
             count(*) filter (where not (link_rule in ('', 'time', 'asset', 'cs'))),
             count(*) filter (where not (cs_sheet_key is null
                                         or (char_length(cs_sheet_key) <= 200 and cs_sheet_key like 'sheet:%'
                                             and btrim(substr(cs_sheet_key, 7)) <> '')))
        from public.it_itas_tickets
    $q$ into n_key, n_merged, n_rule, n_form;
  else
    select count(*) filter (where not (app_key is not null or sheet_key is not null or merged_into is not null)),
           count(*) filter (where not (merged_into is null or (app_key is null and sheet_key is null))),
           count(*) filter (where not (link_rule in ('', 'time', 'asset', 'cs')))
      into n_key, n_merged, n_rule
      from public.it_itas_tickets;
    n_form := 0;
  end if;

  if n_key + n_merged + n_rule + n_form > 0 then
    raise exception 'ITAS 접수 표에 새 검사에 걸리는 줄이 있어요 — 열쇠 없음 %줄 · 합친 줄에 남은 열쇠 %줄 · 합친 근거가 목록 밖 %줄 · 창구 열쇠 꼴이 틀림 %줄. 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.',
      n_key, n_merged, n_rule, n_form;
  end if;
end
$$;


-- ------------------------------------------------------------------
-- ① 접수 표 — 창구 원격 탭 열쇠 칸 + 겹침 막기 + 검사 넷(DO 블록 하나 = 한 트랜잭션: 칸·겹침 막기·검사가 같이 생기거나 같이 안 생김.
--    지우고 다시 만드는 사이에 검사 없는 틈이 없고, 중간에 실패하면 이 블록 전부 원래대로 — 칸도 안 생김)
--    cs_sheet_key: 창구 받기만 씀. null = 창구 원격 탭 줄과 안 이어짐(앱만·누적만 접수, 흡수된 줄).
--    같은 열쇠 두 줄 금지(upsert onConflict 'cs_sheet_key' 대상 — null 은 여러 줄이어도 됨).
--    흡수된 줄은 이 칸도 비움(아래 merged_no_keys) → 합칠 때 흡수될 줄에서 먼저 비우고 남은 줄에 넣음(겹침 막기 때문에 순서 중요).
-- ------------------------------------------------------------------
do $$
begin
  alter table public.it_itas_tickets add column if not exists cs_sheet_key text;

  -- 겹침 막기 — 이름으로 있으면 건너뜀(모양은 맨 앞 확인에서 봤음)
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.it_itas_tickets'::regclass
                    and conname  = 'it_itas_tickets_cs_sheet_key_key') then
    alter table public.it_itas_tickets
      add constraint it_itas_tickets_cs_sheet_key_key unique (cs_sheet_key);
  end if;

  -- 꼴: 'sheet:' 로 시작하고 뒤가 빈칸이 아님, 200자까지(null = 열쇠 없음 → 통과). sheet_key 꼴 검사와 같은 식.
  --   CS 창구 열쇠 'sheet:<YYYY-MM>:<순번>' · 같은 달 같은 순번 둘째 줄 '<순번>~<지문6>' · 빈 순번 'h:<12자>' 모두 이 꼴.
  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_cs_sheet_key_form;
  alter table public.it_itas_tickets add constraint it_itas_tickets_cs_sheet_key_form
    check (cs_sheet_key is null
           or (char_length(cs_sheet_key) <= 200 and cs_sheet_key like 'sheet:%' and btrim(substr(cs_sheet_key, 7)) <> ''));

  -- 블록 A 검사 셋 — 같은 이름으로 지우고 넓혀서 다시(블록 A 판보다 늘 넓음 → 블록 A 를 통과한 줄은 전부 통과)
  -- 줄마다 앱 열쇠·누적 시트 열쇠·창구 원격 탭 열쇠·남은 줄 가리킴 중 하나는 꼭 있음(열쇠도 연결도 없는 줄은 다시 찾을 길이 없음).
  --   창구 원격 탭 줄만 있는 접수(누적 시트에 아직 안 옮겨 적힌 줄)는 cs_sheet_key 하나만 가짐.
  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_has_key;
  alter table public.it_itas_tickets add constraint it_itas_tickets_has_key
    check (app_key is not null or sheet_key is not null or cs_sheet_key is not null or merged_into is not null);

  -- 흡수된 줄(merged_into 있음)은 열쇠 셋 다 비움(K13·M18 — 남은 줄이 가져감. 흡수된 줄이 열쇠를 쥐고 있으면
  --   다음 받기가 숨은 줄만 고치고 남은 줄은 낡음).
  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_merged_no_keys;
  alter table public.it_itas_tickets add constraint it_itas_tickets_merged_no_keys
    check (merged_into is null or (app_key is null and sheet_key is null and cs_sheet_key is null));

  -- 합친 근거: '' | 'time'(접수 시각) | 'asset'(자산·시리얼) | 'cs'(CS 가 앱 접수와 원격 탭 줄을 이어 줌 — M18)
  alter table public.it_itas_tickets drop constraint if exists it_itas_tickets_link_rule_values;
  alter table public.it_itas_tickets add constraint it_itas_tickets_link_rule_values
    check (link_rule in ('', 'time', 'asset', 'cs'));
end
$$;


-- ------------------------------------------------------------------
-- ② CS 로 보내기 결과 — 접수 하나 = 한 줄(M29). lib/itas/push.ts 만 씀(work.ts 는 ack 를 읽기만 — 기준값 M31).
--    처리 줄(it_itas_work)이 있는 접수에만 만들 수 있음(연결 — 없으면 23503). 처리 줄을 지우려 하면 막음(restrict).
--    차례(M41): 저장 액션이 state 'queued'·queued_at·queued_work_at(보내는 중인 줄은 state 를 안 바꿈).
--    잠금(M42·M44): started_at 이 비었거나 120초 지났을 때만 조건부 update 로 잡음 → 잡은 값(DB 가 준 문자열 그대로)이
--      같을 때만 결과를 쓰고 started_at 을 비워 풂. updated_at 은 잠금 값으로 쓰지 말 것(트리거가 모든 update 에서 바꿈).
--    문자열 칸은 not null default ''(null 을 보내면 23502). 글자 수·값 목록·꼴(아래 검사)을 넘으면 23514.
-- ------------------------------------------------------------------
create table if not exists public.it_itas_push (
  ticket_id        uuid not null
                   constraint it_itas_push_pkey primary key
                   constraint it_itas_push_ticket_id_fkey
                   references public.it_itas_work(ticket_id) on delete restrict,

  -- 차례·잠금
  state            text not null default '',            -- '' | queued | sending | ok | partial | skipped | conflict | refused | failed
  queued_at        timestamptz,                         -- 마지막으로 차례에 넣은 때
  queued_work_at   text not null default '',            -- 그때 처리 줄 updated_at — DB 가 준 문자열 그대로(64자)
  started_at       timestamptz,                         -- 잠금(비었거나 120초 지나면 잡을 수 있음). 풀면 null

  -- 결과(설계 §6-3) — CS 의 error·message 글은 어느 칸에도 넣지 않음
  push_key         text not null default '',            -- 보낸 창구 열쇠 'app:…' | 'sheet:…'(200자)
  target           text not null default '',            -- 갈 곳(M28): '' | app_and_sheet | app_only_no_sheet | app_only_past_month | sheet_only | nowhere
  db_result        text not null default '',            -- CS 앱 DB: '' | applied | same
  sheet_result     text not null default '',            -- 원격 시트: '' | queued | skipped | failed
  code             text not null default '',            -- 우리 이유 코드(§6-3 — ok·nothing·conflict·timeout·sheet_edit_off …, 소문자·숫자·밑줄 40자)
  sheet_row        integer,                             -- CS 가 알려 준 원격 시트 줄 번호(1 이상) — 없으면 null
  conflict_fields  jsonb not null default '[]'::jsonb,  -- 409 때 CS 가 다르다고 한 칸 이름만 ["handled", …]
  held             jsonb not null default '{}'::jsonb,  -- 보류 칸(M26) {칸: {reason: cs_changed|clear|blocked|cs_moved, cs: 값|null, note}} — 상세 [그래도 보내기]
  attempted_at     timestamptz,                         -- 마지막으로 CS 를 부른 때
  ok_at            timestamptz,                         -- 마지막으로 CS 에 들어간 때(ok·partial)
  attempts         integer not null default 0,          -- R2 를 부른 횟수
  pushed_by        text not null default '',            -- 마지막으로 보낸 사람(R2 by — 20자)

  -- 보낸 뒤 기준값(M31) — 보낸 뒤 CS = 우리인 칸 {칸: 값}. 처리 줄 저장 시각과 칸마다 더 나중 것을 기준으로.
  ack              jsonb not null default '{}'::jsonb,
  ack_at           timestamptz,
  pushed_work_at   text not null default '',            -- 마지막으로 보낸(또는 "보낼 것 없음"으로 본) 처리 줄 updated_at 문자열(M42 — 같으면 저절로 다시 안 보냄)

  history          jsonb not null default '[]'::jsonb,  -- 최근 20번 [{at, by, trigger: auto|manual, key, fields[], held[], db, sheet, code}] — 값 없음

  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()   -- 트리거가 모든 update 에서 갱신(잠금 값 아님)
);


-- ------------------------------------------------------------------
-- 검사 — 같은 이름으로 지우고 다시 만듦(값 목록·한도를 바꾸면 이 블록을 고쳐 다시 실행 — lib/itas/types.ts 와 같이).
-- DO 블록 하나 = 한 트랜잭션 → 틈 없음, 중간에 실패하면 전부 원래대로. 글자 수는 char_length(한글 한 글자 = 1).
-- ------------------------------------------------------------------
do $$
begin
  alter table public.it_itas_push drop constraint if exists it_itas_push_state_values;
  alter table public.it_itas_push add constraint it_itas_push_state_values
    check (state in ('', 'queued', 'sending', 'ok', 'partial', 'skipped', 'conflict', 'refused', 'failed'));

  alter table public.it_itas_push drop constraint if exists it_itas_push_target_values;
  alter table public.it_itas_push add constraint it_itas_push_target_values
    check (target in ('', 'app_and_sheet', 'app_only_no_sheet', 'app_only_past_month', 'sheet_only', 'nowhere'));

  alter table public.it_itas_push drop constraint if exists it_itas_push_db_result_values;
  alter table public.it_itas_push add constraint it_itas_push_db_result_values
    check (db_result in ('', 'applied', 'same'));

  alter table public.it_itas_push drop constraint if exists it_itas_push_sheet_result_values;
  alter table public.it_itas_push add constraint it_itas_push_sheet_result_values
    check (sheet_result in ('', 'queued', 'skipped', 'failed'));

  -- 우리 코드만: 소문자·숫자·밑줄 40자(CS 코드의 '-' 는 '_' 로 바꿔 넣음 — 예 sheet_masked_content). CS 글이 못 들어오게.
  alter table public.it_itas_push drop constraint if exists it_itas_push_code_form;
  alter table public.it_itas_push add constraint it_itas_push_code_form
    check (char_length(code) <= 40 and code ~ '^[a-z0-9_]*$');

  alter table public.it_itas_push drop constraint if exists it_itas_push_key_form;
  alter table public.it_itas_push add constraint it_itas_push_key_form
    check (push_key = ''
           or (char_length(push_key) <= 200 and (push_key like 'app:%' or push_key like 'sheet:%')));

  alter table public.it_itas_push drop constraint if exists it_itas_push_sheet_row_positive;
  alter table public.it_itas_push add constraint it_itas_push_sheet_row_positive
    check (sheet_row is null or sheet_row > 0);

  alter table public.it_itas_push drop constraint if exists it_itas_push_queued_work_at_len;
  alter table public.it_itas_push add constraint it_itas_push_queued_work_at_len
    check (char_length(queued_work_at) <= 64);

  alter table public.it_itas_push drop constraint if exists it_itas_push_pushed_work_at_len;
  alter table public.it_itas_push add constraint it_itas_push_pushed_work_at_len
    check (char_length(pushed_work_at) <= 64);

  alter table public.it_itas_push drop constraint if exists it_itas_push_pushed_by_len;
  alter table public.it_itas_push add constraint it_itas_push_pushed_by_len
    check (char_length(pushed_by) <= 20);

  alter table public.it_itas_push drop constraint if exists it_itas_push_attempts_nonneg;
  alter table public.it_itas_push add constraint it_itas_push_attempts_nonneg
    check (attempts >= 0);

  alter table public.it_itas_push drop constraint if exists it_itas_push_conflict_fields_is_array;
  alter table public.it_itas_push add constraint it_itas_push_conflict_fields_is_array
    check (jsonb_typeof(conflict_fields) = 'array');

  alter table public.it_itas_push drop constraint if exists it_itas_push_held_is_object;
  alter table public.it_itas_push add constraint it_itas_push_held_is_object
    check (jsonb_typeof(held) = 'object');

  alter table public.it_itas_push drop constraint if exists it_itas_push_ack_is_object;
  alter table public.it_itas_push add constraint it_itas_push_ack_is_object
    check (jsonb_typeof(ack) = 'object');

  -- 기록은 배열([…])만, 20개까지(넣기 전에 앱이 잘라야 함). case 로 순서를 정함(배열이 아니면 길이 함수를 부르기 전에 거절 — 오류 대신 23514).
  alter table public.it_itas_push drop constraint if exists it_itas_push_history_shape;
  alter table public.it_itas_push add constraint it_itas_push_history_shape
    check (case when jsonb_typeof(history) = 'array' then jsonb_array_length(history) <= 20 else false end);
end
$$;


-- ------------------------------------------------------------------
-- 색인 — ticket_id 는 기본 열쇠가 색인을 겸함(상세 한 줄·목록 ticket_id in (…)·처리 줄을 지울 때 연결이 이 표를 찾는 것 모두).
-- 손볼 것만(숫자 카드 "못 보냄"·끊김 찾기 M44) — ok·'' 줄은 뺌.
-- ------------------------------------------------------------------
create index if not exists it_itas_push_attention_idx
  on public.it_itas_push (state)
  where state in ('queued', 'sending', 'skipped', 'partial', 'conflict', 'refused', 'failed');


-- ------------------------------------------------------------------
-- updated_at 자동 갱신 — 블록 A 와 같은 함수(맨 앞 확인에서 내용이 같은지 봤음 — 이 블록은 함수를 다시 만들지 않음)
-- ------------------------------------------------------------------
drop trigger if exists it_itas_push_set_updated_at on public.it_itas_push;
create trigger it_itas_push_set_updated_at
  before update on public.it_itas_push
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근(블록 A 와 같은 방식).
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated 권한을 자동으로 주므로 명시적으로 회수)
-- ------------------------------------------------------------------
alter table public.it_itas_push enable row level security;

revoke all on table public.it_itas_push from anon, authenticated;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on column public.it_itas_tickets.cs_sheet_key   is '블록 A2 — CS 창구 원격 탭 줄 열쇠 sheet:<YYYY-MM>:<순번>(창구 받기만 씀, M16). 누적 시트 열쇠 sheet_key 와 따로 — 보통 글자가 같음. 겹침 막기. 흡수된 줄은 null';
comment on column public.it_itas_tickets.link_rule      is '합친 근거: time(접수 시각) · asset(자산·시리얼) · cs(CS 가 이어 준 줄 — 블록 A2) · 빈 값';

comment on table  public.it_itas_push                   is 'ITAS — CS 로 보내기 차례·잠금·결과(접수 하나 = 한 줄, lib/itas/push.ts 만 씀). 처리 표는 안 바꿈. held·ack 에 처리내용 글 — 서버 전용·상세만·로그 금지';
comment on column public.it_itas_push.state             is '빈 값 · queued(저장 뒤 차례) · sending(잠금 잡고 보내는 중) · ok · partial(CS 앱만 들어감) · skipped · conflict · refused · failed';
comment on column public.it_itas_push.queued_work_at    is '차례에 넣을 때 처리 줄 updated_at — DB 가 준 문자열 그대로';
comment on column public.it_itas_push.started_at        is '잠금 — 비었거나 120초 지났을 때만 조건부로 잡음, 잡은 값이 같을 때만 결과를 쓰고 비움(M42·M44). updated_at 은 잠금 값 아님';
comment on column public.it_itas_push.push_key          is '보낸 창구 열쇠 app:… 또는 sheet:…';
comment on column public.it_itas_push.target            is '갈 곳(M28): app_and_sheet · app_only_no_sheet · app_only_past_month · sheet_only · nowhere · 빈 값';
comment on column public.it_itas_push.code              is '우리 이유 코드(설계 §6-3, 소문자·숫자·밑줄) — CS 오류 글은 넣지 않음. 화면 글은 코드로 만듦';
comment on column public.it_itas_push.conflict_fields   is '409 때 CS 가 다르다고 한 칸 이름만(값 없음)';
comment on column public.it_itas_push.held              is '보류 칸(M26) {칸: {reason, cs, note}} — cs 에 CS 처리 값(처리내용 포함)이 들어감. 상세 응답에만, 로그 금지';
comment on column public.it_itas_push.ack               is '보낸 뒤 CS = 우리인 칸의 값 {칸: 값} — 기준값(M31). 처리내용 글이 들어감. 상세 응답에만, 로그 금지';
comment on column public.it_itas_push.pushed_work_at    is '마지막으로 보낸(또는 보낼 것 없다고 본) 처리 줄 updated_at 문자열 — 같으면 저절로 다시 안 보냄(M42)';
comment on column public.it_itas_push.history           is '최근 20번 [{at, by, trigger, key, fields, held, db, sheet, code}] — 칸 이름·코드만, 값 없음';
comment on column public.it_itas_push.updated_at        is '트리거가 모든 update 에서 갱신 — 잠금·동시 수정 확인에 쓰지 않음(잠금은 started_at)';

notify pgrst, 'reload schema';



-- ==================================================================
-- 블록 B1 (2026-12-10) — ITAS ⑥-a 점검표 · ④⑤ CS 방문 이관: 새 표 두 개(it_itas_checklists · it_itas_transfers)
--
-- ※ 위 블록 A(·A2)를 이미 실행한 DB 는 **이 블록만** 복사해서 SQL Editor 에서 한 번 실행하세요(New query 에 붙여넣고 Run).
--   파일 전체를 다시 실행해도 결과는 같습니다(블록 A·A2 도 두 번 실행 안전) — 그래도 이 블록만이 빠르고 덜 헷갈립니다.
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase** SQL Editor 입니다.
--    CS 쪽 Supabase(카톡 outbox·CS 창구가 있는 곳)에서 실행하지 마세요 — 거기엔 아무것도 만들지 않습니다. !!
--
-- 사용자 말(12-10, 요지): "접수와 비슷한 증상이 있으면 처리 추천 · CS 로 이관이면 이관요청 카톡 · 익일 A/S 캘린더로 올라감 ·
--   **점검표가 생성되어 나옴**" → "응 점검표부터 진행해"(⑥-a).
--   설계: docs/tasks/2026-12-10-itas-stage3.md §8 블록 B1(+ §8 머리 공통 규칙 · §3 S15·S16 · §6-2·6-4 이관 칸 뜻 · §7 점검표).
--
-- 무엇을 위한 블록인가(쉬운 말):
--   ① it_itas_checklists — 점검표 한 장 = 한 줄. 접수마다 여러 장. 만들 때 양식 내용을 통째로 복사(body — 양식을 나중에 고쳐도
--        이미 낸 점검표는 그대로, S15). 상태 draft(만드는 중) → confirmed(확정) → void(지움 표시 — 진짜 삭제 없음).
--        **확정한 것만** 인쇄·공개 링크·(④⑤) 카톡 글로 나감. id(무작위 uuid)가 공개 링크 /checklist?id=<id> 의 열쇠(로그인 없음 — S16).
--   ② it_itas_transfers  — 이관 요청 한 건 = 한 줄(진짜 삭제 없음 — 취소는 canceled_* 칸). ④⑤ CS 방문 이관 때 씀:
--        ① 네이버 '익일통합as' 일정(cal_*) → ② 처리여부 '방문이관' 저장(work_*) → ③ 지역 AS 카톡방 글(kakao_*), 그리고 취소(cancel_*).
--        ⑥-a 에서는 표만 만들어 둠(앱이 아직 안 씀 — 설계가 B1 에 같이 넣음). IT 팀원·그 밖('it'·'other')은 자리만(S12 — 일정·카톡 칸은 늘 빈 값).
--   데이터를 바꾸는 문장 없음(insert·update·delete 없음). 기존 표(접수·처리·보내기)는 바꾸지 않습니다 — 새 표 둘이 접수 표를 가리키기만.
--
-- 실행 전에도 앱이 도나요: 네. 지금 돌고 있는 앱은 이 표들을 모릅니다(먼저 실행해도 그대로).
--   ⑥-a 판이 이 블록보다 먼저 배포되면 상세의 "🚚 이관·점검표" 상자만 "SQL B1 먼저" 띠 — 받기·처리 저장·CS 로 보내기는 그대로(설계 §8).
--
-- 먼저 있어야 하는 것: 위 블록 A(접수 표 it_itas_tickets · updated_at 함수). 없으면 맨 앞 확인에서 쉬운 말로 멈춥니다.
--   블록 A2 와는 서로 안 기댐(A2 를 안 한 DB 에서도 됨 — 순서표 번호만 A2 뒤).
-- 여러 번 실행해도 안전합니다: create table if not exists / create index if not exists / drop trigger if exists /
--   검사는 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션 — 틈 없음, 중간에 실패하면 그 블록 전부 원래대로).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 검사·트리거를 같은 이름으로 지우고 바로 다시 만드는 줄
--   (drop constraint if exists · drop trigger if exists) 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
-- 맨 앞 확인에서 **아무것도 바꾸기 전에** 쉬운 말로 멈추는 경우: 블록 A 가 없음 · updated_at 함수가 없거나 내용이 다름 ·
--   두 이름이 표가 아닌 것(뷰 등)으로 있음 · 표가 이미 다른 모양(칸·기본 열쇠·연결)으로 있음 · 색인 이름이 다른 것에 쓰여 있음.
--
-- 보안: 다른 it_* 대장과 같은 모델 — 두 표 모두 RLS 켜고 정책 없음 + anon·authenticated 권한 회수
--   → 서버(관리자 키, service_role)로만. 정책·grant·뷰를 만들지 않습니다. 번호 시퀀스 없음(열쇠 = uuid).
--   공개 링크 /checklist 도 브라우저가 이 표를 직접 읽는 길이 아니라 **서버 페이지**가 관리자 키로 읽어 그립니다(/album 과 같은 방식).
--   개인정보:
--     · 점검표의 title·body·head 는 **공개 링크로 그대로 나가는 칸** — 양식 글 + 업체명·점검일·담당자(head 세 칸)뿐.
--       연락처·주소·자산번호·시리얼·증상 원문을 넣지 말 것(head 는 세 칸 밖의 이름을 검사가 막음 — 아래 it_itas_checklists_head_shape).
--     · 이관의 kakao_message 에는 현장 주소·접수자 성함·연락처가 들어갑니다(S10 — 현장 방문에 필요, CS [CS 이관] 글과 같은 정도)
--       → 서버 전용·상세 응답에만·로그 금지(it_itas_tickets.address 와 같은 급). reason·cal_summary 도 상세에만.
--     · 상태 칸(cal_error·kakao_error·cancel_cal_state·cancel_kakao_error)은 우리 코드만(검사 — 글·방 이름·연락처가 못 들어감, K7).
--
-- 앱이 지킬 약속(이 블록이 막지 못하는 코드 쪽 — lib/itas/checklist.ts · app/checklist/page.tsx · (④⑤) lib/itas/transfer.ts):
--   · 표 없음 판정은 42P01/PGRST205 **만** → 그 상자만 "SQL B1 먼저" 띠. 권한 오류(42501) 등을 "없음"으로 보지 말 것.
--     칸 없음(나중 블록 B2 의 ai_run_id·B3 의 answers 를 읽을 때) = 42703/PGRST204 **+ 메시지에 그 칸 이름**이 있을 때만.
--   · 동시 수정 확인은 DB 가 준 updated_at 문자열 그대로 .eq(JS Date 로 바꾸면 µs 가 잘려 늘 충돌) — 확정·지움·머리 고치기·이관 단계 전부.
--   · 공개 링크(/checklist?id=)는 id 가 uuid 꼴인지 먼저 보고(아니면 바로 "없는 점검표예요" — 틀린 꼴을 .eq 하면 22P02 오류),
--     **id·title·body·head·state·confirmed_at 만** select · 접수 표 join 0 · state 가 confirmed 가 아니면 draft·void·없는 id 와 같은 문구.
--   · 오류는 로그·응답·화면에 **code 만**(Supabase 오류 details 에 줄 값 — 점검표 글·이유·카톡 글·주소 — 이 통째로 들어감).
--   · 진짜 삭제 없음: delete 를 쓰는 코드를 만들지 말 것(점검표 = state 'void' + void_at · 이관 = canceled_at·cancel_reason).
--   · 점검표·이관은 **흡수되지 않은 접수(merged_into is null)에, 처리 줄을 연 뒤(has_work = true)** 만듦 — 상세 열기가 처리 줄을 먼저 만드므로
--     보통 저절로 됨. 처리 줄이 있는 접수는 합치기에서 흡수되지 않아(블록 A merged_no_work 검사·합치기 조건) 점검표·이관이 숨은 줄에 남지 않음.
--   · 문자열 칸은 not null default '' — null 을 보내면 23502. source·target_kind·body 는 기본값 없음(빼먹으면 23502 — 일부러).
--     글자 수·값 목록·크기(아래 검사)를 넘으면 23514 → 넣기 전에 서버가 먼저 맞춤(checklistBody.validateBody 한도가 이 검사보다 좁음).
--   · 이관: 접수당 살아 있는 CS 이관 하나(부분 유일 색인 it_itas_transfers_live_cs_uq) — 23505 + 메시지에 그 색인 이름 = "이미 이관 요청이 있어요".
--     부분 색인이라 upsert(on conflict)로 못 고름(42P10) → insert + 23505. 이관에 붙일 점검표 = **같은 접수의 confirmed 만**
--     (연결 checklist_id 는 점검표 id 만 봄 — 같은 접수인지·확정인지는 앱이 넣기 전에 확인).
--   · 이관 상태 칸은 우리 코드만: 소문자·숫자·밑줄 40자('preview'·'sending'·'timeout' 등). 쉬운 말 이유는 화면이 코드로 만듦
--     (반출·입고 카톡의 kakao_error 쉬운 말 방식을 그대로 옮기면 23514 — 설계 S21·K7).
--   · 읽기: 접수 하나의 점검표·이관은 몇 줄뿐. 홈·목록 숫자는 count head, 전체가 필요하면 .order().range() 페이지(1000줄 잘림).
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 필요하면 팀장이 sql-review 를 거쳐 한 번만.
--   앱을 먼저 ⑥-a 전으로 되돌린 뒤에(앱이 남아 있으면 상자만 "SQL B1 먼저" 띠 — 다른 화면은 그대로).
--   블록 B2 를 실행한 DB 면 B2 되돌리기를 먼저(B2 의 표·칸이 점검표 표를 가리킴 — 그대로 하면 아래 drop 이 멈춤).
--   !! 지우면 영구히 사라짐: 만든 점검표 전부(이미 보낸 공개 링크·카톡 속 링크가 "없는 점검표"가 됨),
--      이관 요청 기록 — 특히 네이버 '익일통합as' 에 올린 일정의 열쇠(uid itas-<이관 id>)와 우리가 쓴 제목·시각(취소 때 비교값)이 사라져
--      그 일정을 앱에서 취소·지울 길이 없어집니다(네이버에서 사람이 직접). 먼저 셈:
--        select count(*) from public.it_itas_transfers where target_kind = 'cs' and canceled_at is null and not is_test;
--      0 이 아니면 멈춤 — 그 이관을 앱에서 먼저 취소. 데이터가 있으면 Table Editor 에서 두 표를 CSV 로 내보내 두세요
--      (it_itas_transfers CSV 의 kakao_message 에 주소·연락처가 있으니 다 쓴 뒤 지우세요). !!
--   이관 표가 점검표 표를 가리키므로 이관 표 먼저:
--   drop table if exists public.it_itas_transfers;
--   drop table if exists public.it_itas_checklists;
--   notify pgrst, 'reload schema';
--   (색인·트리거·검사는 표와 같이 지워짐. public.set_updated_at() 함수는 다른 표들도 쓰므로 지우지 않습니다.)
--   ※ 이 블록을 실행한 DB 에서 블록 A 의 되돌리기(접수 표 지우기)는 두 표가 접수 표를 가리켜서 멈춥니다
--     (데이터가 조용히 지워지지는 않음) → 그때는 이 B1 되돌리기를 먼저.
-- ==================================================================


-- ------------------------------------------------------------------
-- B1 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤, 읽기만)
--   (가) 블록 A 의 접수 표가 있고 id 가 기본 열쇠인가(두 새 표가 가리킴)
--   (나) updated_at 함수가 있고 다른 파일들과 같은 내용인가(새 표 트리거가 씀 — 이 블록은 함수를 다시 만들지 않음)
--   (다) 두 이름이 표가 아닌 것(뷰 등)으로 있나
--   (라) 표가 이미 있으면(create table if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뜀)
--        칸 모양(종류 · not null · 기본값 있음/없음 — 둘 다 봄) · 기본 열쇠 · 연결(지우기 막음):
--        점검표 → 접수 · 이관 → 접수 · 이관 → 점검표
--   (마) 색인 이름이 다른 것에 쓰였나 · 살아 있는 CS 이관 하나 색인이 이미 있으면 그 모양(유일 · ticket_id 하나 · 조건 셋)
--   처음 실행이면 표가 없어 (라)는 건너뜀. 다시 실행이면 이 블록이 만든 모양이라 늘 통과.
--   (나중 블록 B2·B3 이 칸을 더해도 그대로 통과 — 여기 목록의 칸만 봄)
-- ------------------------------------------------------------------
do $$
declare
  bad     text;
  t       text;
  rk      "char";
  fn_ret  oid;
  fn_lang text;
  fn_src  text;
  ix      record;
  pred    text;
begin
  -- (가) 블록 A 의 접수 표
  if to_regclass('public.it_itas_tickets') is null then
    raise exception 'ITAS 접수 표(it_itas_tickets)가 아직 없어요 — 이 파일 위쪽 블록 A 를 먼저 실행한 뒤 블록 B1 을 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_itas_tickets');
  if rk not in ('r', 'p')
     or not exists (
       select 1 from pg_constraint c
         join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
        where c.conrelid = 'public.it_itas_tickets'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
    raise exception 'ITAS 접수 표(it_itas_tickets)가 표가 아니거나 id 기본 열쇠가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (나) updated_at 함수(블록 A·A2 의 맨 앞 확인과 같은 기준)
  if to_regprocedure('public.set_updated_at()') is null then
    raise exception 'updated_at 함수(public.set_updated_at)가 없어요 — 이 파일 위쪽 블록 A 를 먼저 실행해 주세요. 아무것도 바꾸지 않았어요.';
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
  foreach t in array array['it_itas_checklists', 'it_itas_transfers'] loop
    rk := null;
    select c.relkind into rk from pg_class c where c.oid = to_regclass('public.' || t);
    if rk is not null and rk not in ('r', 'p') then
      raise exception '% 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', t;
    end if;
  end loop;

  -- (라-①) 점검표
  if to_regclass('public.it_itas_checklists') is not null then
    bad := null;
    -- 기본값은 "있어야 함/없어야 함" 둘 다 봄 — 예: source·body 에 기본값이 있으면 빼먹은 값이 조용히 들어감
    select string_agg(
             w.col || coalesce(
               ' (지금: ' || format_type(a.atttypid, a.atttypmod)
                 || case when a.attnotnull then ' not null' else '' end
                 || case when a.atthasdef then ' default' else '' end || ')',
               ' (칸 없음)'),
             ', ' order by w.ord)
      into bad
      from (values
        ( 1, 'id',           'uuid',                     true,  true ),
        ( 2, 'ticket_id',    'uuid',                     true,  false),
        ( 3, 'source',       'text',                     true,  false),
        ( 4, 'template_key', 'text',                     true,  true ),
        ( 5, 'template_rev', 'integer',                  true,  true ),
        ( 6, 'title',        'text',                     true,  true ),
        ( 7, 'body',         'jsonb',                    true,  false),
        ( 8, 'head',         'jsonb',                    true,  true ),
        ( 9, 'state',        'text',                     true,  true ),
        (10, 'confirmed_at', 'timestamp with time zone', false, false),
        (11, 'confirmed_by', 'text',                     true,  true ),
        (12, 'void_at',      'timestamp with time zone', false, false),
        (13, 'void_by',      'text',                     true,  true ),
        (14, 'created_by',   'text',                     true,  true ),
        (15, 'updated_by',   'text',                     true,  true ),
        (16, 'created_at',   'timestamp with time zone', true,  true ),
        (17, 'updated_at',   'timestamp with time zone', true,  true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = 'public.it_itas_checklists'::regclass
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or a.atthasdef  <> w.def;

    if bad is not null then
      raise exception 'ITAS 점검표 표(it_itas_checklists)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_itas_checklists'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
      raise exception 'ITAS 점검표 표(it_itas_checklists)에 기본 열쇠(id)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    -- 점검표 → 접수(접수를 지우려 하면 막음 = on delete restrict)
    if not exists (
         select 1
           from pg_constraint c
           join pg_attribute a  on a.attrelid  = c.conrelid  and a.attname  = 'ticket_id' and a.attnum  > 0 and not a.attisdropped
           join pg_attribute fa on fa.attrelid = c.confrelid and fa.attname = 'id'        and fa.attnum > 0 and not fa.attisdropped
          where c.conrelid    = 'public.it_itas_checklists'::regclass
            and c.contype     = 'f'
            and c.confrelid   = 'public.it_itas_tickets'::regclass
            and c.conkey      = array[a.attnum]
            and c.confkey     = array[fa.attnum]
            and c.confdeltype = 'r') then
      raise exception 'ITAS 점검표 표(it_itas_checklists)에 접수 표로 이어 주는 연결(지우기 막음)이 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;

  -- (라-②) 이관
  if to_regclass('public.it_itas_transfers') is not null then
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
        ( 1, 'id',                   'uuid',                     true,  true ),
        ( 2, 'ticket_id',            'uuid',                     true,  false),
        ( 3, 'target_kind',          'text',                     true,  false),
        ( 4, 'team',                 'text',                     true,  true ),
        ( 5, 'target_name',          'text',                     true,  true ),
        ( 6, 'reason',               'text',                     true,  true ),
        ( 7, 'visit_date',           'date',                     false, false),
        ( 8, 'visit_time',           'text',                     true,  true ),
        ( 9, 'checklist_id',         'uuid',                     false, false),
        (10, 'requested_by',         'text',                     true,  true ),
        (11, 'requested_at',         'timestamp with time zone', true,  true ),
        (12, 'is_test',              'boolean',                  true,  true ),
        (13, 'cal_state',            'text',                     true,  true ),
        (14, 'cal_started_at',       'timestamp with time zone', false, false),
        (15, 'cal_done_at',          'timestamp with time zone', false, false),
        (16, 'cal_name',             'text',                     true,  true ),
        (17, 'cal_summary',          'text',                     true,  true ),
        (18, 'cal_dtstart',          'text',                     true,  true ),
        (19, 'cal_error',            'text',                     true,  true ),
        (20, 'cal_manual_by',        'text',                     true,  true ),
        (21, 'work_state',           'text',                     true,  true ),
        (22, 'work_saved_at',        'timestamp with time zone', false, false),
        (23, 'kakao_room',           'text',                     true,  true ),
        (24, 'kakao_message',        'text',                     true,  true ),
        (25, 'kakao_sent_at',        'timestamp with time zone', false, false),
        (26, 'kakao_error',          'text',                     true,  true ),
        (27, 'kakao_confirmed_at',   'timestamp with time zone', false, false),
        (28, 'kakao_confirmed_by',   'text',                     true,  true ),
        (29, 'canceled_at',          'timestamp with time zone', false, false),
        (30, 'canceled_by',          'text',                     true,  true ),
        (31, 'cancel_reason',        'text',                     true,  true ),
        (32, 'cancel_cal_state',     'text',                     true,  true ),
        (33, 'cancel_kakao_message', 'text',                     true,  true ),
        (34, 'cancel_kakao_sent_at', 'timestamp with time zone', false, false),
        (35, 'cancel_kakao_error',   'text',                     true,  true ),
        (36, 'created_at',           'timestamp with time zone', true,  true ),
        (37, 'updated_at',           'timestamp with time zone', true,  true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = 'public.it_itas_transfers'::regclass
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or a.atthasdef  <> w.def;

    if bad is not null then
      raise exception 'ITAS 이관 표(it_itas_transfers)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_itas_transfers'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
      raise exception 'ITAS 이관 표(it_itas_transfers)에 기본 열쇠(id)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    -- 이관 → 접수(지우기 막음)
    if not exists (
         select 1
           from pg_constraint c
           join pg_attribute a  on a.attrelid  = c.conrelid  and a.attname  = 'ticket_id' and a.attnum  > 0 and not a.attisdropped
           join pg_attribute fa on fa.attrelid = c.confrelid and fa.attname = 'id'        and fa.attnum > 0 and not fa.attisdropped
          where c.conrelid    = 'public.it_itas_transfers'::regclass
            and c.contype     = 'f'
            and c.confrelid   = 'public.it_itas_tickets'::regclass
            and c.conkey      = array[a.attnum]
            and c.confkey     = array[fa.attnum]
            and c.confdeltype = 'r') then
      raise exception 'ITAS 이관 표(it_itas_transfers)에 접수 표로 이어 주는 연결(지우기 막음)이 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    -- 이관 → 점검표(점검표를 지우려 하면 막음). 점검표 표가 없으면 연결도 없음 → 멈춤.
    if to_regclass('public.it_itas_checklists') is null
       or not exists (
         select 1
           from pg_constraint c
           join pg_attribute a  on a.attrelid  = c.conrelid  and a.attname  = 'checklist_id' and a.attnum  > 0 and not a.attisdropped
           join pg_attribute fa on fa.attrelid = c.confrelid and fa.attname = 'id'           and fa.attnum > 0 and not fa.attisdropped
          where c.conrelid    = 'public.it_itas_transfers'::regclass
            and c.contype     = 'f'
            and c.confrelid   = to_regclass('public.it_itas_checklists')
            and c.conkey      = array[a.attnum]
            and c.confkey     = array[fa.attnum]
            and c.confdeltype = 'r') then
      raise exception 'ITAS 이관 표(it_itas_transfers)에 점검표 표로 이어 주는 연결(지우기 막음)이 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;

  -- (마) 색인 이름: 있으면 그 표의 색인이어야 함(표가 없는데 이 이름이 있으면 다른 것)
  for ix in
    select * from (values
      ('it_itas_checklists_ticket_idx',      'it_itas_checklists'),
      ('it_itas_transfers_live_cs_uq',       'it_itas_transfers'),
      ('it_itas_transfers_ticket_idx',       'it_itas_transfers'),
      ('it_itas_transfers_requested_at_idx', 'it_itas_transfers'),
      ('it_itas_transfers_attention_idx',    'it_itas_transfers')
    ) as v(name, tbl)
  loop
    if to_regclass('public.' || ix.name) is not null
       and not exists (select 1 from pg_index i
                        where i.indexrelid = to_regclass('public.' || ix.name)
                          and i.indrelid   = to_regclass('public.' || ix.tbl)) then
      raise exception '% 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', ix.name;
    end if;
  end loop;

  -- 살아 있는 CS 이관 하나 — 이미 있으면 모양까지(create unique index if not exists 는 이름만 보고 건너뛰어서,
  --   유일이 아니거나 조건이 다르면 "두 번 이관 막기"가 소리 없이 빠짐)
  if to_regclass('public.it_itas_transfers_live_cs_uq') is not null then
    select pg_get_expr(i.indpred, i.indrelid)
      into pred
      from pg_index i
     where i.indexrelid = to_regclass('public.it_itas_transfers_live_cs_uq')
       and i.indisunique
       and i.indnatts = 1
       and i.indexprs is null
       and i.indkey[0] = (select a.attnum from pg_attribute a
                           where a.attrelid = i.indrelid and a.attname = 'ticket_id'
                             and a.attnum > 0 and not a.attisdropped);

    if pred is null
       or strpos(pred, 'target_kind = ''cs''') = 0
       or strpos(pred, 'canceled_at IS NULL') = 0
       or strpos(pred, 'NOT is_test') = 0 then
      raise exception 'it_itas_transfers_live_cs_uq 색인이 이미 다른 모양으로 있어요(유일 · ticket_id 하나 · 조건 target_kind=cs·취소 안 됨·시험 아님이어야 함) — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;
end
$$;


-- ------------------------------------------------------------------
-- ① 점검표 — 한 장 = 한 줄(접수마다 여러 장). 화면 액션(app/itas/checklistActions.ts → lib/itas/checklist.ts)만 씀.
--    body = 만들 때 고른 양식 내용 통째 사본(§7-1 ChecklistBody 모양 — 모양 검사는 앱 checklistBody.validateBody, DB 는 객체·크기만).
--    상태: draft → confirmed(확정 — 인쇄·공개 링크·이관 글에 나감, 그 뒤엔 head 만 고침) → void(지움 표시). 진짜 삭제 없음.
--    공개 링크는 id·title·body·head·state·confirmed_at 만 읽음 → 이 줄의 title·body·head 는 공개로 나가는 값.
-- ------------------------------------------------------------------
create table if not exists public.it_itas_checklists (
  id            uuid not null default gen_random_uuid()
                constraint it_itas_checklists_pkey primary key,      -- 공개 링크 /checklist?id=<id> 열쇠(무작위 — 순서 번호 아님)
  ticket_id     uuid not null
                constraint it_itas_checklists_ticket_id_fkey
                references public.it_itas_tickets(id) on delete restrict,  -- 접수를 지우려 하면 막음

  source        text not null,                    -- 만든 길: builtin(코드 기본 양식) | template(IT 가 남긴 양식 — B2) | ai(AI 초안 — B2) | blank(빈 양식). 기본값 없음
  template_key  text not null default '',         -- 고른 양식 열쇠(코드 key 예 'share-folder' 또는 DB 양식 key). AI·빈 양식은 '' 일 수 있음(40자)
  template_rev  integer not null default 0,       -- 고른 양식 판(rev). 0 = 판 없음

  title         text not null default '',         -- 점검표 제목(120자 — 공개로 나감)
  body          jsonb not null,                   -- 양식 내용 사본 {v:1, title, subtitle, warning, boxes, flow, record, principle, shortName}. 기본값 없음(32KB 미만 — 공개로 나감)
  head          jsonb not null default '{}'::jsonb,  -- 머리 칸 {vendor 업체명, date 점검일, person 담당자} 이 세 이름만(2KB 미만 — 공개로 나감)

  state         text not null default 'draft',    -- draft | confirmed | void
  confirmed_at  timestamptz,                      -- 확정한 때(confirmed 면 꼭 있음 — 검사)
  confirmed_by  text not null default '',         -- 확정한 사람(20자 — 이름 직접, 브라우저 기억)
  void_at       timestamptz,                      -- 지움 표시한 때(void 면 꼭 있음 — 검사)
  void_by       text not null default '',         -- 지움 표시한 사람(20자)

  created_by    text not null default '',         -- 만든 사람(20자)
  updated_by    text not null default '',         -- 마지막으로 고친 사람(20자)
  created_at    timestamptz not null default now(),
  -- 동시 수정 확인용(트리거가 모든 update 에서 갱신). 비교는 DB 가 준 문자열 그대로 .eq
  updated_at    timestamptz not null default now()
);


-- ------------------------------------------------------------------
-- ② 이관 요청 — 한 건 = 한 줄(진짜 삭제 없음 — 취소는 canceled_*). ④⑤ 실행기(lib/itas/transfer.ts)만 씀 — ⑥-a 에서는 아무도 안 씀.
--    단계(설계 §6-2): ① 일정 cal_*(cal_started_at 조건부 차지 — 비었거나 60초 지났을 때) → ② 처리 줄 저장 work_*
--      → ③ 카톡 kakao_*(kakao_sent_at is null 조건부 차지, kakao_error = 처리 중 코드) → ④ CS 는 ② 보내기 길(이 표 밖).
--    취소(§6-4): canceled_* 조건부(updated_at) → 일정 지우기 결과 cancel_cal_state → 취소 카톡 cancel_kakao_*(cancel_kakao_sent_at 조건부 차지).
--    preview 모드 = is_test true(살아 있는 이관 셈·부분 유일 색인에서 빠짐, 카톡·일정 안 감 — 검사).
--    네이버 일정 uid = 'itas-' || id. 캘린더 id·주소는 저장하지 않음(cal_name 은 이름 글자만).
-- ------------------------------------------------------------------
create table if not exists public.it_itas_transfers (
  id                    uuid not null default gen_random_uuid()
                        constraint it_itas_transfers_pkey primary key,   -- 네이버 uid 'itas-<id>' 의 재료
  ticket_id             uuid not null
                        constraint it_itas_transfers_ticket_id_fkey
                        references public.it_itas_tickets(id) on delete restrict,

  target_kind           text not null,                  -- cs(CS 방문 — ④⑤) | it(IT 팀원 — 자리만) | other(그 밖 — 자리만). 기본값 없음
  team                  text not null default '',       -- CS 팀 '' | A~E(cs 면 꼭 있음 — 검사)
  target_name           text not null default '',       -- it·other 용 받는 사람 이름(40자 — 나중)
  reason                text not null default '',       -- 이관 이유 칩 + 글(500자 — 상세만)
  visit_date            date,                           -- 방문 날짜(한국 날짜)
  visit_time            text not null default '',       -- '' 또는 'HH:MM'(팀 시간 — 표시·일정용)
  checklist_id          uuid
                        constraint it_itas_transfers_checklist_id_fkey
                        references public.it_itas_checklists(id) on delete restrict,  -- 붙인 확정 점검표(없으면 null)

  requested_by          text not null default '',       -- 요청한 사람(20자)
  requested_at          timestamptz not null default now(),
  is_test               boolean not null default false, -- preview 모드(글·일정을 만들어 보여 주기만 — 밖으로 안 감)

  -- ① 네이버 '익일통합as' 일정
  cal_state             text not null default '',       -- '' | working | ok | failed | uncertain | manual(사람이 직접 올림) | off | preview
  cal_started_at        timestamptz,                    -- 차지(비었거나 60초 지나면 다시 잡음)
  cal_done_at           timestamptz,                    -- 끝난 때
  cal_name              text not null default '',       -- 캘린더 이름 글자(id·주소 아님, 100자)
  cal_summary           text not null default '',       -- 우리가 쓴 제목(탭 8칸, 400자 — 취소 때 비교값. preview 는 만들 제목)
  cal_dtstart           text not null default '',       -- 우리가 쓴 시작 값(60자 — 취소 때 비교값)
  cal_error             text not null default '',       -- 실패·모름 코드만(소문자·숫자·밑줄 40자)
  cal_manual_by         text not null default '',       -- [네이버에 직접 올렸어요] 누른 사람(20자)

  -- ② 처리 줄 처리여부 '방문이관' 저장
  work_state            text not null default '',       -- '' | saved | conflict | waiting
  work_saved_at         timestamptz,

  -- ③ 지역 AS 카톡방 글
  kakao_room            text not null default '',       -- 보낸(보낼) 방 이름(100자)
  kakao_message         text not null default '',       -- 보낸(보낼) 글 그대로(2000자 — 주소·접수자 성함·연락처 들어감: 서버 전용·상세만·로그 금지)
  kakao_sent_at         timestamptz,                    -- 차지 = 보냄(차지 뒤 다시 안 씀. 확실한 거절 + 내가 차지한 값일 때만 되돌림)
  kakao_error           text not null default '',       -- '' | preview | 처리 중·실패·모름 코드(소문자·숫자·밑줄 40자)
  kakao_confirmed_at    timestamptz,                    -- "갔는지 모름"을 사람이 방에서 보고 [확인함]
  kakao_confirmed_by    text not null default '',       -- (20자)

  -- 취소
  canceled_at           timestamptz,                    -- 취소한 때(살아 있는 이관 = null)
  canceled_by           text not null default '',       -- (20자)
  cancel_reason         text not null default '',       -- 취소 이유 칩 + 글(300자 — 취소했으면 꼭 있음)
  cancel_cal_state      text not null default '',       -- 일정 지우기 결과 코드(지웠음·이미 없음·CS 가 손대 안 지움 등 — 소문자·숫자·밑줄 40자)
  cancel_kakao_message  text not null default '',       -- 취소 카톡 글(2000자)
  cancel_kakao_sent_at  timestamptz,                    -- 취소 카톡 차지 = 보냄(카톡과 같은 규칙)
  cancel_kakao_error    text not null default '',       -- 취소 카톡 코드(소문자·숫자·밑줄 40자)

  created_at            timestamptz not null default now(),
  -- 동시 수정 확인용(트리거가 모든 update 에서 갱신 — 단계 차지는 cal_started_at·kakao_sent_at 으로, 이 칸 아님)
  updated_at            timestamptz not null default now()
);


-- ------------------------------------------------------------------
-- 검사 — 같은 이름으로 지우고 다시 만듦(값 목록·한도를 바꾸면 이 블록을 고쳐 다시 실행 — 앱 한도와 같이).
-- DO 블록 하나 = 한 트랜잭션 → 틈 없음, 중간에 실패하면 전부 원래대로. 글자 수는 char_length(한글 한 글자 = 1),
-- jsonb 크기는 pg_column_size(저장 바이트 — 한글 한 글자 ≈ 3바이트).
-- ------------------------------------------------------------------
do $$
begin
  -- ① 점검표 --------------------------------------------------------
  alter table public.it_itas_checklists drop constraint if exists it_itas_checklists_source_values;
  alter table public.it_itas_checklists add constraint it_itas_checklists_source_values
    check (source in ('builtin', 'template', 'ai', 'blank'));

  alter table public.it_itas_checklists drop constraint if exists it_itas_checklists_state_values;
  alter table public.it_itas_checklists add constraint it_itas_checklists_state_values
    check (state in ('draft', 'confirmed', 'void'));

  alter table public.it_itas_checklists drop constraint if exists it_itas_checklists_template_key_len;
  alter table public.it_itas_checklists add constraint it_itas_checklists_template_key_len
    check (char_length(template_key) <= 40);

  alter table public.it_itas_checklists drop constraint if exists it_itas_checklists_template_rev_nonneg;
  alter table public.it_itas_checklists add constraint it_itas_checklists_template_rev_nonneg
    check (template_rev >= 0);

  alter table public.it_itas_checklists drop constraint if exists it_itas_checklists_title_len;
  alter table public.it_itas_checklists add constraint it_itas_checklists_title_len
    check (char_length(title) <= 120);

  alter table public.it_itas_checklists drop constraint if exists it_itas_checklists_by_len;
  alter table public.it_itas_checklists add constraint it_itas_checklists_by_len
    check (char_length(confirmed_by) <= 20 and char_length(void_by) <= 20
           and char_length(created_by) <= 20 and char_length(updated_by) <= 20);

  -- 양식 사본: 객체({…})만, 32KB 미만. case 로 순서를 정함(객체가 아니면 크기를 보기 전에 거절 — 오류 대신 23514).
  alter table public.it_itas_checklists drop constraint if exists it_itas_checklists_body_shape;
  alter table public.it_itas_checklists add constraint it_itas_checklists_body_shape
    check (case when jsonb_typeof(body) = 'object' then pg_column_size(body) < 32768 else false end);

  -- 머리 칸: 객체, 이름은 vendor·date·person 셋 중에서만(공개 링크로 나가는 칸 — 연락처·주소 같은 칸이 못 붙게), 2KB 미만.
  alter table public.it_itas_checklists drop constraint if exists it_itas_checklists_head_shape;
  alter table public.it_itas_checklists add constraint it_itas_checklists_head_shape
    check (case when jsonb_typeof(head) = 'object'
                then (head - array['vendor', 'date', 'person']) = '{}'::jsonb and pg_column_size(head) < 2048
                else false end);

  -- 확정이면 확정한 때가 있음 · 지움 표시면 지운 때가 있음(설계 §8 — 지움 쪽은 같은 꼴로 더함)
  alter table public.it_itas_checklists drop constraint if exists it_itas_checklists_confirmed_has_at;
  alter table public.it_itas_checklists add constraint it_itas_checklists_confirmed_has_at
    check (state <> 'confirmed' or confirmed_at is not null);

  alter table public.it_itas_checklists drop constraint if exists it_itas_checklists_void_has_at;
  alter table public.it_itas_checklists add constraint it_itas_checklists_void_has_at
    check (state <> 'void' or void_at is not null);

  -- ② 이관 ----------------------------------------------------------
  alter table public.it_itas_transfers drop constraint if exists it_itas_transfers_target_kind_values;
  alter table public.it_itas_transfers add constraint it_itas_transfers_target_kind_values
    check (target_kind in ('cs', 'it', 'other'));

  alter table public.it_itas_transfers drop constraint if exists it_itas_transfers_team_values;
  alter table public.it_itas_transfers add constraint it_itas_transfers_team_values
    check (team in ('', 'A', 'B', 'C', 'D', 'E'));

  -- CS 방문 이관은 팀이 꼭 있음(설계 S7·K3 — 팀 없음 = 거절, 팀 → 방·시간)
  alter table public.it_itas_transfers drop constraint if exists it_itas_transfers_cs_has_team;
  alter table public.it_itas_transfers add constraint it_itas_transfers_cs_has_team
    check (target_kind <> 'cs' or team <> '');

  -- 'HH:MM'(00:00~23:59, 두 자리) 또는 ''(처리 표 start_hm 과 같은 꼴)
  alter table public.it_itas_transfers drop constraint if exists it_itas_transfers_visit_time_form;
  alter table public.it_itas_transfers add constraint it_itas_transfers_visit_time_form
    check (visit_time = '' or visit_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

  alter table public.it_itas_transfers drop constraint if exists it_itas_transfers_cal_state_values;
  alter table public.it_itas_transfers add constraint it_itas_transfers_cal_state_values
    check (cal_state in ('', 'working', 'ok', 'failed', 'uncertain', 'manual', 'off', 'preview'));

  alter table public.it_itas_transfers drop constraint if exists it_itas_transfers_work_state_values;
  alter table public.it_itas_transfers add constraint it_itas_transfers_work_state_values
    check (work_state in ('', 'saved', 'conflict', 'waiting'));

  -- 상태 코드 칸은 우리 코드만: 소문자·숫자·밑줄 40자(설계 S21·K7 — 오류 글·방 이름·연락처가 못 들어오게)
  alter table public.it_itas_transfers drop constraint if exists it_itas_transfers_codes_form;
  alter table public.it_itas_transfers add constraint it_itas_transfers_codes_form
    check (char_length(cal_error) <= 40              and cal_error ~ '^[a-z0-9_]*$'
           and char_length(kakao_error) <= 40        and kakao_error ~ '^[a-z0-9_]*$'
           and char_length(cancel_cal_state) <= 40   and cancel_cal_state ~ '^[a-z0-9_]*$'
           and char_length(cancel_kakao_error) <= 40 and cancel_kakao_error ~ '^[a-z0-9_]*$');

  -- 글자 수(설계 §8: target_name 40 · reason 500 · requested_by 20 · cal_summary 400 · kakao_message 2000 · cancel_reason 300.
  --   §8 에 숫자가 없는 칸은 넉넉히: cal_name·kakao_room 100 · cal_dtstart 60 · 사람 이름 20 · cancel_kakao_message 2000)
  alter table public.it_itas_transfers drop constraint if exists it_itas_transfers_text_len;
  alter table public.it_itas_transfers add constraint it_itas_transfers_text_len
    check (char_length(target_name) <= 40 and char_length(reason) <= 500 and char_length(requested_by) <= 20
           and char_length(cal_name) <= 100 and char_length(cal_summary) <= 400 and char_length(cal_dtstart) <= 60
           and char_length(cal_manual_by) <= 20
           and char_length(kakao_room) <= 100 and char_length(kakao_message) <= 2000 and char_length(kakao_confirmed_by) <= 20
           and char_length(canceled_by) <= 20 and char_length(cancel_reason) <= 300
           and char_length(cancel_kakao_message) <= 2000);

  -- CS 방문이 아닌 이관(it·other)은 일정·카톡 칸이 늘 빈 값(설계 §8 · S12 — 일정·카톡은 CS 방문만, 취소 쪽 일정·카톡 칸 포함)
  alter table public.it_itas_transfers drop constraint if exists it_itas_transfers_not_cs_no_channels;
  alter table public.it_itas_transfers add constraint it_itas_transfers_not_cs_no_channels
    check (target_kind = 'cs'
           or (cal_state = '' and cal_started_at is null and cal_done_at is null and cal_name = '' and cal_summary = ''
               and cal_dtstart = '' and cal_error = '' and cal_manual_by = ''
               and kakao_room = '' and kakao_message = '' and kakao_sent_at is null and kakao_error = ''
               and kakao_confirmed_at is null and kakao_confirmed_by = ''
               and cancel_cal_state = '' and cancel_kakao_message = '' and cancel_kakao_sent_at is null and cancel_kakao_error = ''));

  -- preview(시험) 이관은 카톡이 안 가고 일정도 안 올라감(설계 §8·§6-2 — 코드 실수를 DB 가 한 번 더 막음)
  alter table public.it_itas_transfers drop constraint if exists it_itas_transfers_test_no_send;
  alter table public.it_itas_transfers add constraint it_itas_transfers_test_no_send
    check (not is_test or (kakao_sent_at is null and cancel_kakao_sent_at is null and cal_state in ('', 'preview')));

  -- 일정 올리는 중(working)이면 차지한 때가 있음(그래야 60초 지난 차지를 다시 잡을 수 있음)
  alter table public.it_itas_transfers drop constraint if exists it_itas_transfers_cal_working_has_start;
  alter table public.it_itas_transfers add constraint it_itas_transfers_cal_working_has_start
    check (cal_state <> 'working' or cal_started_at is not null);

  -- 취소에는 이유가 있어야(설계 §6-4 — 이유 칩 필수)
  alter table public.it_itas_transfers drop constraint if exists it_itas_transfers_cancel_has_reason;
  alter table public.it_itas_transfers add constraint it_itas_transfers_cancel_has_reason
    check (canceled_at is null or cancel_reason <> '');
end
$$;


-- ------------------------------------------------------------------
-- 색인
-- ------------------------------------------------------------------
-- 한 접수의 점검표 목록(최근 먼저) + 접수를 지울 때 연결(restrict)이 이 표를 찾는 색인. 공개 링크는 id(기본 열쇠).
create index if not exists it_itas_checklists_ticket_idx
  on public.it_itas_checklists (ticket_id, created_at desc);

-- 접수당 살아 있는 CS 이관 하나(설계 S4 ⓑ·K6) — 취소한 것·preview(시험)는 빼고 셈. 두 번째 insert = 23505("이미 이관 요청이 있어요").
-- 부분 색인이라 upsert(on conflict)로 못 고름 → 앱은 insert + 23505(메시지의 색인 이름으로 구분).
create unique index if not exists it_itas_transfers_live_cs_uq
  on public.it_itas_transfers (ticket_id)
  where target_kind = 'cs' and canceled_at is null and not is_test;

-- 한 접수의 이관 목록(상세 이관 상자) + 접수를 지울 때 연결이 이 표를 찾는 색인
create index if not exists it_itas_transfers_ticket_idx
  on public.it_itas_transfers (ticket_id, requested_at desc);

-- 최근 이관(목록 배지·홈)
create index if not exists it_itas_transfers_requested_at_idx
  on public.it_itas_transfers (requested_at desc);

-- 문제 세기(홈 "이관 문제 n" — 일정 실패·모름, 카톡 처리 중·실패·모름) — 그런 줄만
create index if not exists it_itas_transfers_attention_idx
  on public.it_itas_transfers (ticket_id)
  where canceled_at is null and (cal_state in ('failed', 'uncertain') or kakao_error not in ('', 'preview'));


-- ------------------------------------------------------------------
-- updated_at 자동 갱신 — 블록 A 와 같은 함수(맨 앞 확인에서 내용이 같은지 봤음 — 이 블록은 함수를 다시 만들지 않음)
-- ------------------------------------------------------------------
drop trigger if exists it_itas_checklists_set_updated_at on public.it_itas_checklists;
create trigger it_itas_checklists_set_updated_at
  before update on public.it_itas_checklists
  for each row execute function public.set_updated_at();

drop trigger if exists it_itas_transfers_set_updated_at on public.it_itas_transfers;
create trigger it_itas_transfers_set_updated_at
  before update on public.it_itas_transfers
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근(블록 A 와 같은 방식).
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated 권한을 자동으로 주므로 명시적으로 회수)
-- 공개 링크 /checklist 는 서버 페이지가 관리자 키로 읽음 — 정책으로 여는 것이 아님.
-- ------------------------------------------------------------------
alter table public.it_itas_checklists enable row level security;
alter table public.it_itas_transfers  enable row level security;

revoke all on table
  public.it_itas_checklists,
  public.it_itas_transfers
from anon, authenticated;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on table  public.it_itas_checklists              is 'ITAS — 점검표 한 장(접수마다 여러 장, 화면 액션만 씀). id = 공개 링크 /checklist?id= 열쇠. title·body·head 는 공개로 나감(확정만) — 연락처·주소·자산·시리얼 금지. 진짜 삭제 없음(void)';
comment on column public.it_itas_checklists.id           is '공개 링크 열쇠(무작위 uuid). 공개 페이지는 id·title·body·head·state·confirmed_at 만 읽음';
comment on column public.it_itas_checklists.source       is '만든 길: builtin(코드 기본 양식) · template(IT 가 남긴 양식) · ai(AI 초안) · blank(빈 양식)';
comment on column public.it_itas_checklists.template_key is '고른 양식 열쇠(코드 key 또는 DB 양식 key) — 빈 값 가능';
comment on column public.it_itas_checklists.body         is '만들 때 양식 내용 통째 사본(ChecklistBody — 양식을 고쳐도 그대로, S15). 모양 검사는 앱, DB 는 객체·32KB 미만. 공개로 나감';
comment on column public.it_itas_checklists.head         is '머리 칸 {vendor 업체명, date 점검일, person 담당자} 이 셋만(검사) — 공개로 나감, 확정 뒤에도 고칠 수 있음';
comment on column public.it_itas_checklists.state        is 'draft(만드는 중) · confirmed(확정 — 인쇄·링크·이관 글에 나감) · void(지움 표시)';
comment on column public.it_itas_checklists.updated_at   is '동시 수정 확인(트리거) — DB 가 준 문자열 그대로 .eq';

comment on table  public.it_itas_transfers                      is 'ITAS — 이관 요청 한 건(④⑤ CS 방문: 익일통합as 일정 → 처리여부 방문이관 → 지역 AS 카톡, 진짜 삭제 없음 — 취소는 canceled_*). kakao_message 에 주소·연락처 — 서버 전용·상세만·로그 금지';
comment on column public.it_itas_transfers.id                   is '네이버 일정 uid itas-<id> 의 재료';
comment on column public.it_itas_transfers.target_kind          is 'cs(CS 방문 — 일정·카톡) · it(IT 팀원) · other(그 밖) — it·other 는 일정·카톡 칸이 늘 빈 값(검사)';
comment on column public.it_itas_transfers.is_test              is 'preview 모드 — 글·일정을 만들어 보여 주기만. 살아 있는 이관 셈(부분 유일 색인)에서 빠짐, 카톡·일정 안 감(검사)';
comment on column public.it_itas_transfers.cal_state            is '일정 단계: 빈 값 · working(차지) · ok · failed · uncertain(올라갔는지 모름) · manual(사람이 직접) · off · preview';
comment on column public.it_itas_transfers.cal_summary          is '우리가 쓴 일정 제목(취소 때 네이버 지금 값과 비교 — 같을 때만 지움). preview 는 만들 제목';
comment on column public.it_itas_transfers.cal_dtstart          is '우리가 쓴 일정 시작 값(취소 때 비교값)';
comment on column public.it_itas_transfers.cal_error            is '일정 실패·모름 코드만(소문자·숫자·밑줄) — 네이버 응답 글 없음';
comment on column public.it_itas_transfers.work_state           is '처리여부 방문이관 저장: 빈 값 · saved · conflict(다른 사람이 먼저 저장) · waiting(일정 기다림)';
comment on column public.it_itas_transfers.kakao_message        is '보낸(보낼) 카톡 글 그대로 — 주소·접수자 성함·연락처 포함. 서버 전용·상세 응답에만, 로그 금지. 다시 보내기는 이 글 그대로';
comment on column public.it_itas_transfers.kakao_sent_at        is '카톡 차지 = 보냄(kakao_sent_at is null 조건부). 차지 뒤 다시 안 씀';
comment on column public.it_itas_transfers.kakao_error          is '빈 값 · preview · 처리 중·실패·모름 코드(소문자·숫자·밑줄) — 쉬운 말은 화면이 코드로 만듦';
comment on column public.it_itas_transfers.cancel_cal_state     is '취소 때 일정 지우기 결과 코드(소문자·숫자·밑줄) — 빈 값 = 안 함';
comment on column public.it_itas_transfers.updated_at           is '동시 수정 확인(트리거) — DB 가 준 문자열 그대로 .eq. 단계 차지는 cal_started_at·kakao_sent_at·cancel_kakao_sent_at';

notify pgrst, 'reload schema';
