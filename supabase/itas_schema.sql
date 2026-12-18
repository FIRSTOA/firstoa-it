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
--   블록 B2(2026-12-11 · 순서표 40 — 🤖 AI 안내 기록·📷 처리 사진 앨범·📨 처리 보고 카톡 표 셋, ① 접수를 가리킴 → 위 되돌리기 전에 B2 되돌리기도 먼저 — 자세한 것은 B2 머리 주석) · B3(2026-12-11 · 순서표 41 — ⏸ 멈춘 이유 표 it_itas_stall, ① 접수를 가리킴 → 위 되돌리기 전에 B3 되돌리기도 먼저 · 처음 계획의 'B3' 자리 ⑥-c 현장 결과는 아직 없음 — 만들 때 다른 이름으로, B3 머리 주석) · B4(⑥-b AI 점검표 — 옛 B2 계획의 양식 표·점검표 ai_run_id) = 아직 없음.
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



-- ==================================================================
-- 블록 B2 (2026-12-11) — ITAS 🤖 AI 안내 기록 · 📷 처리 사진 앨범 · 📨 처리 보고 카톡: 새 표 셋(it_itas_ai_runs · it_itas_albums · it_itas_reports)
--
-- ※ 위 블록 A(·A2·B1)를 이미 실행한 DB 는 **이 블록만** 복사해서 SQL Editor 에서 한 번 실행하세요(New query 에 붙여넣고 Run).
--   파일 전체를 다시 실행해도 결과는 같습니다(블록 A·A2·B1 도 두 번 실행 안전) — 그래도 이 블록만이 빠르고 덜 헷갈립니다.
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase** SQL Editor 입니다.
--    CS 쪽 Supabase(카톡 outbox·CS 창구가 있는 곳)에서 실행하지 마세요 — 거기엔 아무것도 만들지 않습니다. !!
--
-- 사용자 말(12-11, 요지): "퍼스트가 당장 고객에게 안내할 수 있는 방법 3가지, 저렴하게 처리할 수 있는 방법 3가지 — 3가지만 우선 나오고 펼쳐서" ·
--   "it 처리할 때 처리 전후 사진 넣는 곳이 안 보여, 저장 완료하면 카톡방으로까지 가야 해"
--   → 사용자 답 QA1~QA7(AI 는 단추를 누를 때만·결과는 접수마다 저장 / 카톡은 [📨 카톡 보내기] 단추로만).
--   설계: docs/tasks/2026-12-11-itas-ai-guide-photos.md §6(+ 결정 N5·N13·N20~N24·N28~N33).
--   처음 계획(docs/tasks/2026-12-10-itas-stage3.md §8)의 B2(AI 기록 + 양식 표 + 점검표 ai_run_id)를 **다시 정의**한 블록입니다 —
--   양식 표·점검표 ai_run_id 는 ⑥-b 때 새 블록 B4 로 미룸. 위 B1 본문 주석의 "B2 의 ai_run_id"·"template/ai — B2" 는 이제 B4 를 뜻합니다.
--
-- 무엇을 위한 블록인가(쉬운 말):
--   ① it_itas_ai_runs — [🤖 AI 안내 받기]·[🔄 다시 만들기]를 누를 때마다 한 줄. AI 를 부르기 **전에** 넣음(나간 돈을 빠짐없이 셈).
--        하루 30번·접수당 하루 5번 한도를 이 표의 줄 수로 셈 — OCR 한도 표(it_ocr_usage)와 따로.
--        한 접수에 '부르는 중' 줄은 하나뿐(두 사람이 같이 눌러도 AI 는 한 번 — 둘째는 "다른 사람이 만들고 있어요").
--        검사를 통과한 안내(output — 방법 글 + 지난 접수 번호표)만 저장. 프롬프트·접수 글은 저장하지 않음(지문 input_fp·ticket_fp 만).
--   ② it_itas_albums — 접수마다 처리 사진 폴더(Storage 공개 버킷 prep-photos 의 itas/<id>/)와 공개 앨범(/album?id=<id>) 열쇠. 첫 사진을 올릴 때 한 줄.
--        id 는 무작위 — **접수 id 와 다름**(카톡 링크가 새어도 접수 상세 — 연락처·주소 — 로 못 감).
--   ③ it_itas_reports — 처리 보고 = 카톡 한 번 = 한 줄(n번째 — seq, 진짜 삭제 없음). 보낸 방 이름·글 그대로·그때 사진 경로(카톡에 든 사진 지우기 잠금)·카톡 상태 코드.
--        한 접수에서 번째가 겹치지 않고, 아직 안 간 줄(sent_at 비어 있음)은 하나뿐(두 사람이 같이 눌러도 카톡 한 번).
--   데이터를 바꾸는 문장 없음(insert·update·delete 없음). 기존 표(접수·처리·보내기·점검표·이관)는 바꾸지 않습니다 — 새 표 셋이 접수 표를 가리키기만.
--   사진 파일은 이 표가 아니라 Storage 에 있습니다 — 버킷 prep-photos 는 이미 있음(출고 준비·반출·입고와 같이 씀), 이 블록은 Storage 를 건드리지 않습니다.
--
-- 실행 전에도 앱이 도나요: 네. 지금 돌고 있는 앱은 이 표들을 모릅니다(먼저 실행해도 그대로).
--   이 기능 판이 이 블록보다 먼저 배포되면 상세의 🤖 AI 안내·📷 처리 사진·📨 카톡 보고 상자만 "SQL 40번 먼저" 띠 —
--   받기·처리 저장·CS 로 보내기·비슷한 지난 접수·점검표는 그대로(설계 N19·N33).
--
-- 먼저 있어야 하는 것: 위 블록 A(접수 표 it_itas_tickets · updated_at 함수). 없으면 맨 앞 확인에서 쉬운 말로 멈춥니다.
--   블록 A2·B1 과는 서로 안 기댐(A2·B1 을 안 한 DB 에서도 됨 — 순서표 번호만 그 뒤).
-- 여러 번 실행해도 안전합니다: create table if not exists / create index if not exists / drop trigger if exists /
--   검사는 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션 — 틈 없음, 중간에 실패하면 그 블록 전부 원래대로).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 검사·트리거를 같은 이름으로 지우고 바로 다시 만드는 줄
--   (drop constraint if exists · drop trigger if exists) 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
-- 맨 앞 확인에서 **아무것도 바꾸기 전에** 쉬운 말로 멈추는 경우: 블록 A 가 없음 · updated_at 함수가 없거나 내용이 다름 ·
--   세 이름이 표가 아닌 것(뷰 등)으로 있음 · 표가 이미 다른 모양(칸·기본 열쇠·겹침 막기·연결·번호 매김)으로 있음 ·
--   색인·열쇠 이름이 다른 것에 쓰여 있음 · 부분 유일 색인 둘(부르는 중 하나 · 안 간 보고 하나)이 이미 다른 모양으로 있음.
--
-- 보안: 다른 it_* 대장과 같은 모델 — 세 표 모두 RLS 켜고 정책 없음 + anon·authenticated 권한 회수
--   (① 의 번호 시퀀스도 회수 — withdrawal_schema.sql 의 it_ocr_usage 와 같은 방식) → 서버(관리자 키, service_role)로만.
--   정책·grant·뷰를 만들지 않습니다.
--   공개 앨범 /album?id= 도 브라우저가 이 표를 직접 읽는 길이 아니라 **서버 페이지**가 관리자 키로 읽어 그립니다(출고 준비·반출·입고 앨범과 같은 방식).
--   개인정보:
--     · ① 에는 접수 글·프롬프트를 저장하지 않음(지문만). output = AI 가 만든 안내 글(서버가 주소·전화 꼴을 지운 뒤 — 설계 N16)
--       + 지난 접수 번호표(우리 접수 id·접수일·처리여부) — 상세 화면에만, 로그 금지.
--     · ③ message = 카톡으로 나간 글 그대로 — 업체명·접수일·기기·증상 요약·처리여부·처리자·처리내용·사진 장 수·앨범 링크.
--       연락처·주소·자산번호·시리얼·접수 id·CS 열쇠는 넣지 않음(앱 규칙 — 설계 N27). 상세 응답에만, 로그 금지.
--     · ② 앨범 열쇠(링크)를 아는 사람은 로그인 없이 처리 사진·업체명·접수일을 봄. 앨범에 다른 칸은 안 나감(설계 N24).
--     · 상태 칸(① error_code·model, ③ kakao_error)은 우리 코드만(검사 — 글·방 이름·업체명·오류 글이 못 들어감, 설계 N3·K8).
--
-- 앱이 지킬 약속(이 블록이 막지 못하는 코드 쪽 — lib/itas/ai.ts · photoStore.ts · album.ts · reportStore.ts):
--   · 표 없음 판정은 42P01/PGRST205 **만** → 그 상자만 "SQL 40번 먼저" 띠. 권한 오류(42501) 등을 "없음"으로 보지 말 것.
--   · ① id 는 DB 가 매김(generated always) — 앱이 id 를 보내면 428C9. insert(…).select('id') 로 받음.
--     줄을 끝낼 때는 ok 와 done_at 을 **같은 update 에서** 씀(검사 it_itas_ai_runs_done_when_finished — ok 만 쓰면 23514).
--     한도 넘음(limit_day·limit_ticket)·abandoned 도 같음. output 은 ok = true 일 때 꼭, 그 밖엔 null(검사 it_itas_ai_runs_ok_output).
--     끝내기는 .eq('id', 내 줄).is('ok', null) 조건부(이 표엔 updated_at 트리거 없음).
--     접수·kind 마다 '부르는 중'(ok is null) 줄은 하나 — 둘째 insert = 23505 + 메시지에 it_itas_ai_runs_inflight_uq = busy(줄 안 남김).
--     부분 색인이라 upsert(on conflict)로 못 고름(42P10) → insert + 23505. 3분 넘은 '부르는 중' 줄은 넣기 전에 abandoned 로 끝냄(설계 N5).
--   · ② 첫 사진 때 insert … on conflict (ticket_id) do nothing → 다시 읽음(ticket_id 가 기본 열쇠라 on conflict 됨).
--     앨범 id 는 만든 뒤 바꾸지 말 것(사진 폴더 이름·보낸 카톡 링크가 그 값).
--   · ③ 새 보고 = insert(seq 는 앱이 정함). 23505 + 메시지에 it_itas_reports_ticket_seq_key 또는 it_itas_reports_one_unsent_uq
--     = "다른 사람이 방금 보냈어요"(아무것도 안 보냄). 안 간 줄 글 다시 쓰기·차지·되돌림은 sent_at 조건부(.is('sent_at', null) / .eq 차지한 문자열).
--     [확인함] 기록(kakao_confirmed_at)은 sent_at 이 있어야(검사 it_itas_reports_confirm_has_sent) — 실패 줄 "직접 보냈어요"는 sent_at 을 같은 update 에서.
--     room·message·author 는 기본값 없음(빼먹으면 23502 — 일부러). 다른 문자열 칸은 not null default '' — null 을 보내면 23502.
--     사진 장 수 검사는 종류마다 0~20·경로 40개까지 — 앱 한도(종류마다 15장·합 30)보다 조금 넓음: 두 사람이 동시에 올리면
--     드물게 1~2장 넘을 수 있어(설계 §5-2) 그때 카톡 보내기가 검사(23514)에 걸려 멈추지 않게. 한도는 앱이 먼저 지킴.
--   · 오류는 로그·응답·화면에 **code 만**(Supabase 오류 details 에 줄 값 — 카톡 글·안내 글 — 이 통째로 들어감).
--   · 진짜 삭제 없음: 이 표 셋에 delete 를 쓰는 코드를 만들지 말 것.
--   · 사진·카톡 보고는 흡수되지 않은 접수(merged_into is null)·처리 줄을 연 접수(has_work = true)에만(설계 N22) —
--     처리 줄이 있는 접수는 합치기에서 흡수되지 않아(블록 A merged_no_work 검사) 사진·보고가 숨은 줄에 남지 않음.
--   · 읽기: 접수 하나의 줄은 몇 개뿐. 한도 셈은 count head(오늘 한국 0시 이후 — at 색인), 전체가 필요하면 .order().range() 페이지(1000줄 잘림).
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 필요하면 팀장이 sql-review 를 거쳐 한 번만.
--   앱을 먼저 이 기능 전으로 되돌린 뒤에(앱이 남아 있으면 세 상자만 "SQL 40번 먼저" 띠 — 다른 화면은 그대로).
--   !! 지우면 영구히 사라짐:
--      · ② 앨범 열쇠 — **이미 카톡으로 보낸 '📷 사진 모아보기' 링크가 전부 "앨범을 찾을 수 없어요"가 됩니다.**
--        표를 다시 만들어도 새 id 가 매겨져 옛 링크·옛 사진 폴더와 다시 이어지지 않습니다.
--      · ③ 카톡 처리 보고 기록 — 언제·누가·몇 번째로 무슨 글을 보냈는지, "갔는지 모름" 표시, 카톡에 든 사진의 지우기 잠금.
--      · ① AI 안내 기록 — 만들어 둔 안내가 사라짐(다시 만들려면 돈이 다시 듦) · 오늘 한도 셈이 0 부터.
--      먼저 셈:
--        select count(*) from public.it_itas_reports where sent_at is not null;   -- 0 이 아니면 그만큼의 카톡 속 앨범 링크가 깨짐
--        select count(*) from public.it_itas_albums;
--      데이터가 있으면 먼저 Table Editor 에서 세 표를 CSV 로 내보내 두세요(it_itas_reports CSV 의 message 에 처리내용 글,
--      it_itas_ai_runs CSV 의 output 에 안내 글이 있으니 다 쓴 뒤 지우세요). !!
--   사진 파일은 표를 지워도 Storage(prep-photos 버킷의 itas/ 폴더)에 **그대로 남습니다** — 공개 버킷이라 사진 주소를 아는 사람은 계속 열 수 있음.
--     지우려면 사람이 Supabase Storage 화면에서 itas/ 폴더를 직접(이 예시는 사진을 지우지 않음).
--   세 표는 서로 안 가리킴 — 순서 상관없음:
--   drop table if exists public.it_itas_reports;
--   drop table if exists public.it_itas_albums;
--   drop table if exists public.it_itas_ai_runs;
--   notify pgrst, 'reload schema';
--   (색인·트리거·검사·① 번호 시퀀스는 표와 같이 지워짐. public.set_updated_at() 함수는 다른 표들도 쓰므로 지우지 않습니다.)
--   ※ 이 블록을 실행한 DB 에서 블록 A 의 되돌리기(접수 표 지우기)는 세 표가 접수 표를 가리켜서 멈춥니다
--     (데이터가 조용히 지워지지는 않음) → 그때는 이 B2 되돌리기를 먼저.
--     B1 되돌리기(점검표·이관)는 이 블록과 상관없음 — 이 B2 는 점검표 표를 안 가리킴(B1 머리 주석의 "B2 되돌리기를 먼저"는 옛 B2 계획 기준).
-- ==================================================================


-- ------------------------------------------------------------------
-- B2 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤, 읽기만)
--   (가) 블록 A 의 접수 표가 있고 id 가 기본 열쇠인가(새 표 셋이 가리킴)
--   (나) updated_at 함수가 있고 다른 파일들과 같은 내용인가(③ 트리거가 씀 — 이 블록은 함수를 다시 만들지 않음)
--   (다) 세 이름이 표가 아닌 것(뷰 등)으로 있나
--   (라) 표가 이미 있으면(create table if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뜀)
--        칸 모양(종류 · not null · 기본값 있음/없음 — 둘 다 봄) · 기본 열쇠 · 겹침 막기 · 연결(접수 → 지우기 막음) ·
--        ① id 가 DB 가 매기는 번호(generated always)인가
--   (마) 색인·열쇠 이름이 다른 것에 쓰였나 · 부분 유일 색인 둘이 이미 있으면 그 모양(유일 · 칸 · 조건)
--   처음 실행이면 표가 없어 (라)는 건너뜀. 다시 실행이면 이 블록이 만든 모양이라 늘 통과.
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
  ix      record;
  pred    text;
begin
  -- (가) 블록 A 의 접수 표
  if to_regclass('public.it_itas_tickets') is null then
    raise exception 'ITAS 접수 표(it_itas_tickets)가 아직 없어요 — 이 파일 위쪽 블록 A 를 먼저 실행한 뒤 블록 B2 를 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_itas_tickets');
  if rk not in ('r', 'p')
     or not exists (
       select 1 from pg_constraint c
         join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
        where c.conrelid = 'public.it_itas_tickets'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
    raise exception 'ITAS 접수 표(it_itas_tickets)가 표가 아니거나 id 기본 열쇠가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (나) updated_at 함수(블록 A·A2·B1 의 맨 앞 확인과 같은 기준)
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
  foreach t in array array['it_itas_ai_runs', 'it_itas_albums', 'it_itas_reports'] loop
    rk := null;
    select c.relkind into rk from pg_class c where c.oid = to_regclass('public.' || t);
    if rk is not null and rk not in ('r', 'p') then
      raise exception '% 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', t;
    end if;
  end loop;

  -- (라-①) AI 안내 기록
  if to_regclass('public.it_itas_ai_runs') is not null then
    bad := null;
    -- 기본값은 "있어야 함/없어야 함" 둘 다 봄 — 예: kind 에 기본값이 있으면 빼먹은 값이 조용히 들어감
    -- (id 는 번호 매김(identity)이라 기본값 칸이 없음 — 번호 매김은 아래에서 따로 봄)
    select string_agg(
             w.col || coalesce(
               ' (지금: ' || format_type(a.atttypid, a.atttypmod)
                 || case when a.attnotnull then ' not null' else '' end
                 || case when a.atthasdef then ' default' else '' end || ')',
               ' (칸 없음)'),
             ', ' order by w.ord)
      into bad
      from (values
        ( 1, 'id',         'bigint',                   true,  false),
        ( 2, 'at',         'timestamp with time zone', true,  true ),
        ( 3, 'kind',       'text',                     true,  false),
        ( 4, 'ticket_id',  'uuid',                     true,  false),
        ( 5, 'by',         'text',                     true,  true ),
        ( 6, 'ok',         'boolean',                  false, false),
        ( 7, 'error_code', 'text',                     true,  true ),
        ( 8, 'model',      'text',                     true,  true ),
        ( 9, 'input_fp',   'text',                     true,  true ),
        (10, 'ticket_fp',  'text',                     true,  true ),
        (11, 'in_tokens',  'integer',                  false, false),
        (12, 'out_tokens', 'integer',                  false, false),
        (13, 'ms',         'integer',                  false, false),
        (14, 'output',     'jsonb',                    false, false),
        (15, 'done_at',    'timestamp with time zone', false, false)
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = 'public.it_itas_ai_runs'::regclass
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or a.atthasdef  <> w.def;

    if bad is not null then
      raise exception 'ITAS AI 안내 기록 표(it_itas_ai_runs)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    -- id = DB 가 매기는 번호(generated always as identity) — 아니면 id 없이 넣는 앱 insert 가 23502
    if not exists (
         select 1 from pg_attribute a
          where a.attrelid = 'public.it_itas_ai_runs'::regclass and a.attname = 'id'
            and a.attnum > 0 and not a.attisdropped and a.attidentity = 'a') then
      raise exception 'ITAS AI 안내 기록 표(it_itas_ai_runs)의 id 가 DB 가 매기는 번호(generated always as identity)가 아니에요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_itas_ai_runs'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
      raise exception 'ITAS AI 안내 기록 표(it_itas_ai_runs)에 기본 열쇠(id)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    -- AI 기록 → 접수(접수를 지우려 하면 막음 = on delete restrict)
    if not exists (
         select 1
           from pg_constraint c
           join pg_attribute a  on a.attrelid  = c.conrelid  and a.attname  = 'ticket_id' and a.attnum  > 0 and not a.attisdropped
           join pg_attribute fa on fa.attrelid = c.confrelid and fa.attname = 'id'        and fa.attnum > 0 and not fa.attisdropped
          where c.conrelid    = 'public.it_itas_ai_runs'::regclass
            and c.contype     = 'f'
            and c.confrelid   = 'public.it_itas_tickets'::regclass
            and c.conkey      = array[a.attnum]
            and c.confkey     = array[fa.attnum]
            and c.confdeltype = 'r') then
      raise exception 'ITAS AI 안내 기록 표(it_itas_ai_runs)에 접수 표로 이어 주는 연결(지우기 막음)이 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;

  -- (라-②) 사진 앨범
  if to_regclass('public.it_itas_albums') is not null then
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
        ( 1, 'ticket_id',  'uuid',                     true,  false),
        ( 2, 'id',         'uuid',                     true,  true ),
        ( 3, 'created_by', 'text',                     true,  true ),
        ( 4, 'created_at', 'timestamp with time zone', true,  true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = 'public.it_itas_albums'::regclass
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or a.atthasdef  <> w.def;

    if bad is not null then
      raise exception 'ITAS 사진 앨범 표(it_itas_albums)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    -- 기본 열쇠 = ticket_id(접수 하나 = 앨범 하나 — on conflict (ticket_id) 가 이것에 기댐)
    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'ticket_id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_itas_albums'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
      raise exception 'ITAS 사진 앨범 표(it_itas_albums)에 기본 열쇠(ticket_id)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    -- 앨범 열쇠 id 겹침 막기(이 이름으로 — 공개 앨범이 id 로 한 줄을 찾음)
    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_itas_albums'::regclass and c.contype = 'u'
            and c.conname = 'it_itas_albums_id_key' and c.conkey = array[a.attnum]) then
      raise exception 'ITAS 사진 앨범 표(it_itas_albums)에 앨범 열쇠(id) 겹침 막기(it_itas_albums_id_key)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    -- 앨범 → 접수(지우기 막음)
    if not exists (
         select 1
           from pg_constraint c
           join pg_attribute a  on a.attrelid  = c.conrelid  and a.attname  = 'ticket_id' and a.attnum  > 0 and not a.attisdropped
           join pg_attribute fa on fa.attrelid = c.confrelid and fa.attname = 'id'        and fa.attnum > 0 and not fa.attisdropped
          where c.conrelid    = 'public.it_itas_albums'::regclass
            and c.contype     = 'f'
            and c.confrelid   = 'public.it_itas_tickets'::regclass
            and c.conkey      = array[a.attnum]
            and c.confkey     = array[fa.attnum]
            and c.confdeltype = 'r') then
      raise exception 'ITAS 사진 앨범 표(it_itas_albums)에 접수 표로 이어 주는 연결(지우기 막음)이 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;

  -- (라-③) 처리 보고(카톡)
  if to_regclass('public.it_itas_reports') is not null then
    bad := null;
    -- 기본값 없음이어야 하는 칸: ticket_id·seq·room·message·author(빼먹으면 23502 — 일부러)
    select string_agg(
             w.col || coalesce(
               ' (지금: ' || format_type(a.atttypid, a.atttypmod)
                 || case when a.attnotnull then ' not null' else '' end
                 || case when a.atthasdef then ' default' else '' end || ')',
               ' (칸 없음)'),
             ', ' order by w.ord)
      into bad
      from (values
        ( 1, 'id',                 'uuid',                     true,  true ),
        ( 2, 'ticket_id',          'uuid',                     true,  false),
        ( 3, 'seq',                'integer',                  true,  false),
        ( 4, 'room',               'text',                     true,  false),
        ( 5, 'message',            'text',                     true,  false),
        ( 6, 'photo_paths',        'jsonb',                    true,  true ),
        ( 7, 'photo_before',       'integer',                  true,  true ),
        ( 8, 'photo_after',        'integer',                  true,  true ),
        ( 9, 'work_updated_at',    'text',                     true,  true ),
        (10, 'author',             'text',                     true,  false),
        (11, 'sent_at',            'timestamp with time zone', false, false),
        (12, 'kakao_tried_at',     'timestamp with time zone', false, false),
        (13, 'kakao_error',        'text',                     true,  true ),
        (14, 'kakao_confirmed_at', 'timestamp with time zone', false, false),
        (15, 'kakao_confirmed_by', 'text',                     true,  true ),
        (16, 'created_at',         'timestamp with time zone', true,  true ),
        (17, 'updated_at',         'timestamp with time zone', true,  true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = 'public.it_itas_reports'::regclass
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or a.atthasdef  <> w.def;

    if bad is not null then
      raise exception 'ITAS 처리 보고 표(it_itas_reports)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_itas_reports'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
      raise exception 'ITAS 처리 보고 표(it_itas_reports)에 기본 열쇠(id)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    -- 한 접수에서 번째(seq) 겹침 막기(이 이름으로 — 같이 누른 둘째 insert 가 23505)
    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a1 on a1.attrelid = c.conrelid and a1.attname = 'ticket_id' and a1.attnum > 0 and not a1.attisdropped
           join pg_attribute a2 on a2.attrelid = c.conrelid and a2.attname = 'seq'       and a2.attnum > 0 and not a2.attisdropped
          where c.conrelid = 'public.it_itas_reports'::regclass and c.contype = 'u'
            and c.conname = 'it_itas_reports_ticket_seq_key' and c.conkey = array[a1.attnum, a2.attnum]) then
      raise exception 'ITAS 처리 보고 표(it_itas_reports)에 번째 겹침 막기(it_itas_reports_ticket_seq_key — 접수·seq)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    -- 보고 → 접수(지우기 막음)
    if not exists (
         select 1
           from pg_constraint c
           join pg_attribute a  on a.attrelid  = c.conrelid  and a.attname  = 'ticket_id' and a.attnum  > 0 and not a.attisdropped
           join pg_attribute fa on fa.attrelid = c.confrelid and fa.attname = 'id'        and fa.attnum > 0 and not fa.attisdropped
          where c.conrelid    = 'public.it_itas_reports'::regclass
            and c.contype     = 'f'
            and c.confrelid   = 'public.it_itas_tickets'::regclass
            and c.conkey      = array[a.attnum]
            and c.confkey     = array[fa.attnum]
            and c.confdeltype = 'r') then
      raise exception 'ITAS 처리 보고 표(it_itas_reports)에 접수 표로 이어 주는 연결(지우기 막음)이 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;

  -- (마) 색인·열쇠 이름: 있으면 그 표의 색인이어야 함(표가 없는데 이 이름이 있으면 다른 것 — 그대로 두면 아래 만들기가 중간에 실패)
  for ix in
    select * from (values
      ('it_itas_ai_runs_pkey',           'it_itas_ai_runs'),
      ('it_itas_ai_runs_at_idx',         'it_itas_ai_runs'),
      ('it_itas_ai_runs_ticket_idx',     'it_itas_ai_runs'),
      ('it_itas_ai_runs_inflight_uq',    'it_itas_ai_runs'),
      ('it_itas_albums_pkey',            'it_itas_albums'),
      ('it_itas_albums_id_key',          'it_itas_albums'),
      ('it_itas_reports_pkey',           'it_itas_reports'),
      ('it_itas_reports_ticket_seq_key', 'it_itas_reports'),
      ('it_itas_reports_one_unsent_uq',  'it_itas_reports')
    ) as v(name, tbl)
  loop
    if to_regclass('public.' || ix.name) is not null
       and not exists (select 1 from pg_index i
                        where i.indexrelid = to_regclass('public.' || ix.name)
                          and i.indrelid   = to_regclass('public.' || ix.tbl)) then
      raise exception '% 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', ix.name;
    end if;
  end loop;

  -- '부르는 중' 하나 — 이미 있으면 모양까지(create unique index if not exists 는 이름만 보고 건너뛰어서,
  --   유일이 아니거나 칸·조건이 다르면 "두 번 부르기 막기"가 소리 없이 빠짐)
  if to_regclass('public.it_itas_ai_runs_inflight_uq') is not null then
    pred := null;
    select pg_get_expr(i.indpred, i.indrelid)
      into pred
      from pg_index i
     where i.indexrelid = to_regclass('public.it_itas_ai_runs_inflight_uq')
       and i.indisunique
       and i.indnatts = 2
       and i.indexprs is null
       and i.indkey[0] = (select a.attnum from pg_attribute a
                           where a.attrelid = i.indrelid and a.attname = 'ticket_id'
                             and a.attnum > 0 and not a.attisdropped)
       and i.indkey[1] = (select a.attnum from pg_attribute a
                           where a.attrelid = i.indrelid and a.attname = 'kind'
                             and a.attnum > 0 and not a.attisdropped);

    if pred is distinct from '(ok IS NULL)' then
      raise exception 'it_itas_ai_runs_inflight_uq 색인이 이미 다른 모양으로 있어요(유일 · ticket_id·kind 두 칸 · 조건 ok 가 비었음이어야 함) — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;

  -- 안 간 보고 하나 — 같은 까닭으로 모양까지
  if to_regclass('public.it_itas_reports_one_unsent_uq') is not null then
    pred := null;
    select pg_get_expr(i.indpred, i.indrelid)
      into pred
      from pg_index i
     where i.indexrelid = to_regclass('public.it_itas_reports_one_unsent_uq')
       and i.indisunique
       and i.indnatts = 1
       and i.indexprs is null
       and i.indkey[0] = (select a.attnum from pg_attribute a
                           where a.attrelid = i.indrelid and a.attname = 'ticket_id'
                             and a.attnum > 0 and not a.attisdropped);

    if pred is distinct from '(sent_at IS NULL)' then
      raise exception 'it_itas_reports_one_unsent_uq 색인이 이미 다른 모양으로 있어요(유일 · ticket_id 한 칸 · 조건 sent_at 이 비었음이어야 함) — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;
end
$$;


-- ------------------------------------------------------------------
-- ① AI 안내 기록 — 부를 때마다 한 줄(부르기 **전에** 넣음). lib/itas/ai.ts 만 씀.
--    끝낼 때 한 번 .eq('id').is('ok', null) 조건부로 ok·error_code·output·model·토큰·ms·done_at 을 같이 씀(updated_at 트리거 없음).
--    한도 셈(설계 N13): 오늘(한국 0시~) 줄 수 · 이 접수 오늘 줄 수 — error_code 가 limit_day·limit_ticket 인 줄은 안 셈(abandoned 는 셈).
--    kind 'checklist' 는 ⑥-b(AI 점검표 초안 — 블록 B4) 자리 — 지금은 'guide' 만 씀. 한도는 kind 를 다 합쳐 셈.
-- ------------------------------------------------------------------
create table if not exists public.it_itas_ai_runs (
  -- 번호는 DB 가 매김(generated always) — 앱은 id 를 보내지 말 것(보내면 428C9). insert(…).select('id') 로 받음.
  id          bigint generated always as identity
              constraint it_itas_ai_runs_pkey primary key,
  at          timestamptz not null default now(),        -- 부른 때(한도 셈 기준)
  kind        text not null,                             -- guide(🤖 AI 안내) | checklist(⑥-b AI 점검표 초안 — 자리만). 기본값 없음
  ticket_id   uuid not null
              constraint it_itas_ai_runs_ticket_id_fkey
              references public.it_itas_tickets(id) on delete restrict,  -- 접수를 지우려 하면 막음
  by          text not null default '',                  -- 누른 사람(20자 — 이름 직접, 브라우저 기억)
  ok          boolean,                                   -- null = 부르는 중 · true = 성공(output 있음) · false = 실패·한도 넘음·abandoned
  error_code  text not null default '',                  -- 실패 이유 코드만(소문자·숫자·밑줄 40자 — limit_day·limit_ticket·abandoned·timeout·refusal 등)
  model       text not null default '',                  -- 실제로 답한 모델 이름(fallback 이면 다른 이름 — 소문자·숫자·점·하이픈 80자)
  input_fp    text not null default '',                  -- 보낸 프롬프트 지문(sha256 16진 64자) 또는 '' — 글은 저장 안 함
  ticket_fp   text not null default '',                  -- 접수 글(제목·증상·품목·모델) 지문 — 지금 지문과 다르면 화면이 "접수 내용이 바뀌었어요"(설계 N17)
  in_tokens   integer,                                   -- 입력 토큰 수(모르면 null)
  out_tokens  integer,                                   -- 출력 토큰 수
  ms          integer,                                   -- 걸린 시간(밀리초)
  output      jsonb,                                     -- 검사 통과한 안내 {v, now, cheap, caution, cases} — ok = true 일 때만(32KB 미만, 앱은 16KB 안)
  done_at     timestamptz                                -- 끝난 때 — ok 와 같이 씀(검사: 둘 다 비었거나 둘 다 있음)
);


-- ------------------------------------------------------------------
-- ② 사진 앨범 — 접수 하나 = 한 줄. 첫 사진을 올릴 때 insert … on conflict (ticket_id) do nothing → 다시 읽음(lib/itas/photoStore.ts).
--    id = 공개 앨범 /album?id=<id> 열쇠 + 사진 폴더 itas/<id>/ — 무작위 uuid, 접수 id 와 다름(설계 N21). 만든 뒤 바꾸지 않음.
--    공개 앨범(lib/itas/album.ts)은 id 로 이 표 두 칸(ticket_id·id)만 읽고 접수 표에서 vendor·receipt_date 만 읽음(설계 N24·K10).
-- ------------------------------------------------------------------
create table if not exists public.it_itas_albums (
  ticket_id   uuid not null
              constraint it_itas_albums_pkey primary key
              constraint it_itas_albums_ticket_id_fkey
              references public.it_itas_tickets(id) on delete restrict,  -- 접수 하나 = 앨범 하나, 접수를 지우려 하면 막음
  id          uuid not null default gen_random_uuid()
              constraint it_itas_albums_id_key unique,                    -- 공개 앨범 열쇠(무작위 — 순서 번호 아님)
  created_by  text not null default '',                                  -- 첫 사진을 올린 사람(20자)
  created_at  timestamptz not null default now()
);


-- ------------------------------------------------------------------
-- ③ 처리 보고 — 카톡 한 번 = 한 줄(진짜 삭제 없음). lib/itas/reportStore.ts 만 씀.
--    상태(설계 §5-4): sent_at 없음·kakao_error '' = pending · sent_at 없음·kakao_error 있음 = failed ·
--      sent_at 있음·kakao_error '' = sent · sent_at 있음·kakao_error 있음 = uncertain(갔는지 모름 → [확인함]).
--    카톡 한 길(설계 N28 — 입고 보고와 같은 규칙): sent_at is null 조건부 차지(kakao_error='in_flight') → outbox →
--      확실한 거절만 내가 차지한 값(.eq sent_at 문자열)일 때 되돌림. 차지 뒤 sent_at 다시 안 씀.
--    여러 번 보내기(설계 N29): 한 접수에 seq 1,2,… — (ticket_id, seq) 겹침 막기 + 안 간 줄 하나(부분 유일 색인).
-- ------------------------------------------------------------------
create table if not exists public.it_itas_reports (
  id                  uuid not null default gen_random_uuid()
                      constraint it_itas_reports_pkey primary key,
  ticket_id           uuid not null
                      constraint it_itas_reports_ticket_id_fkey
                      references public.it_itas_tickets(id) on delete restrict,  -- 접수를 지우려 하면 막음
  seq                 integer not null,                  -- n번째 보고(1~20 — 앱이 정함, 글 머리 "· n번째"). 기본값 없음
  room                text not null,                     -- 보낸(보낼) 카톡 방 이름 그대로(상수를 나중에 바꿔도 어디로 갔는지 남음 — 설계 N32). 기본값 없음
  message             text not null,                     -- 보낸(보낼) 글 그대로(2000자 — 연락처·주소 없음, 상세만·로그 금지). 다시 보내기는 이 글 그대로. 기본값 없음
  photo_paths         jsonb not null default '[]'::jsonb, -- 그때 사진 경로 ["itas/<앨범 id>/<ms>-<b|a>-<hex12>.jpg", …] — 이 경로의 사진은 못 지움(설계 N23)
  photo_before        integer not null default 0,        -- 처리 전 사진 장 수(글의 "처리 전 n장")
  photo_after         integer not null default 0,        -- 처리 후 사진 장 수
  work_updated_at     text not null default '',          -- 글을 만든 처리 줄(it_itas_work) updated_at — DB 가 준 문자열 그대로(40자)
  author              text not null,                     -- 보낸 사람(1~20자). 기본값 없음
  sent_at             timestamptz,                       -- 카톡 차지 = 보냄(sent_at is null 조건부). 차지 뒤 다시 안 씀
  kakao_tried_at      timestamptz,                       -- 마지막으로 outbox 에 넣으려 한 때
  kakao_error         text not null default '',          -- '' | in_flight · uncertain_timeout · uncertain_disconnected · uncertain_http_5xx ·
                                                         --   rejected_no_key · rejected_http_4xx · revert_failed (소문자·숫자·밑줄 40자 — 쉬운 말은 화면이 코드로)
  kakao_confirmed_at  timestamptz,                       -- "갔는지 모름"·"직접 보냈어요"를 사람이 [확인함](sent_at 이 있어야 — 검사)
  kakao_confirmed_by  text not null default '',          -- (20자)
  created_at          timestamptz not null default now(),
  -- 동시 수정 확인용(트리거가 모든 update 에서 갱신 — 카톡 차지는 sent_at 으로, 이 칸 아님)
  updated_at          timestamptz not null default now(),
  constraint it_itas_reports_ticket_seq_key unique (ticket_id, seq)  -- 한 접수에서 번째 겹침 막기(같이 누른 둘째 = 23505)
);


-- ------------------------------------------------------------------
-- 검사 — 같은 이름으로 지우고 다시 만듦(값 목록·한도를 바꾸면 이 블록을 고쳐 다시 실행 — 앱 상수와 같이).
-- DO 블록 하나 = 한 트랜잭션 → 틈 없음, 중간에 실패하면 전부 원래대로. 글자 수는 char_length(한글 한 글자 = 1),
-- jsonb 크기는 pg_column_size(저장 바이트 — 한글 한 글자 ≈ 3바이트).
-- ------------------------------------------------------------------
do $$
begin
  -- ① AI 안내 기록 ----------------------------------------------------
  alter table public.it_itas_ai_runs drop constraint if exists it_itas_ai_runs_kind_values;
  alter table public.it_itas_ai_runs add constraint it_itas_ai_runs_kind_values
    check (kind in ('guide', 'checklist'));

  alter table public.it_itas_ai_runs drop constraint if exists it_itas_ai_runs_by_len;
  alter table public.it_itas_ai_runs add constraint it_itas_ai_runs_by_len
    check (char_length(by) <= 20);

  -- 우리 코드만: 소문자·숫자·밑줄 40자(AI·SDK 오류 글이 못 들어오게)
  alter table public.it_itas_ai_runs drop constraint if exists it_itas_ai_runs_error_code_form;
  alter table public.it_itas_ai_runs add constraint it_itas_ai_runs_error_code_form
    check (error_code ~ '^[a-z0-9_]{0,40}$');

  -- 모델 이름 꼴(예 claude-opus-5-5): 소문자·숫자·점·하이픈 80자
  alter table public.it_itas_ai_runs drop constraint if exists it_itas_ai_runs_model_form;
  alter table public.it_itas_ai_runs add constraint it_itas_ai_runs_model_form
    check (model ~ '^[a-z0-9.-]{0,80}$');

  -- 지문: sha256 16진 64자(소문자) 또는 빈 값
  alter table public.it_itas_ai_runs drop constraint if exists it_itas_ai_runs_fp_form;
  alter table public.it_itas_ai_runs add constraint it_itas_ai_runs_fp_form
    check (input_fp ~ '^([0-9a-f]{64})?$' and ticket_fp ~ '^([0-9a-f]{64})?$');

  alter table public.it_itas_ai_runs drop constraint if exists it_itas_ai_runs_counts_nonneg;
  alter table public.it_itas_ai_runs add constraint it_itas_ai_runs_counts_nonneg
    check (in_tokens >= 0 and out_tokens >= 0 and ms >= 0);   -- null 은 통과(모름)

  -- 결과: 비었거나 객체({…}) 32KB 미만. case 로 순서를 정함(객체가 아니면 크기를 보기 전에 거절 — 오류 대신 23514).
  alter table public.it_itas_ai_runs drop constraint if exists it_itas_ai_runs_output_shape;
  alter table public.it_itas_ai_runs add constraint it_itas_ai_runs_output_shape
    check (output is null
           or case when jsonb_typeof(output) = 'object' then pg_column_size(output) < 32768 else false end);

  -- 성공(ok = true)이면 결과가 꼭 있고, 그 밖(부르는 중·실패)엔 결과가 없음
  alter table public.it_itas_ai_runs drop constraint if exists it_itas_ai_runs_ok_output;
  alter table public.it_itas_ai_runs add constraint it_itas_ai_runs_ok_output
    check ((ok is true and output is not null) or (ok is not true and output is null));

  -- 부르는 중(ok 비었음) ↔ 끝난 때 비었음 — 끝낼 때 ok·done_at 을 같이 씀
  alter table public.it_itas_ai_runs drop constraint if exists it_itas_ai_runs_done_when_finished;
  alter table public.it_itas_ai_runs add constraint it_itas_ai_runs_done_when_finished
    check ((ok is null) = (done_at is null));

  -- ② 사진 앨범 ------------------------------------------------------
  alter table public.it_itas_albums drop constraint if exists it_itas_albums_created_by_len;
  alter table public.it_itas_albums add constraint it_itas_albums_created_by_len
    check (char_length(created_by) <= 20);

  -- ③ 처리 보고 ------------------------------------------------------
  -- 접수당 20번까지(앱 ITAS_REPORT_MAX_PER_TICKET = 20 과 같이)
  alter table public.it_itas_reports drop constraint if exists it_itas_reports_seq_range;
  alter table public.it_itas_reports add constraint it_itas_reports_seq_range
    check (seq between 1 and 20);

  alter table public.it_itas_reports drop constraint if exists it_itas_reports_room_len;
  alter table public.it_itas_reports add constraint it_itas_reports_room_len
    check (char_length(room) between 1 and 60);

  -- 글 1~2000자(앱은 1,500자 안으로 만듦)
  alter table public.it_itas_reports drop constraint if exists it_itas_reports_message_len;
  alter table public.it_itas_reports add constraint it_itas_reports_message_len
    check (char_length(message) between 1 and 2000);

  alter table public.it_itas_reports drop constraint if exists it_itas_reports_author_len;
  alter table public.it_itas_reports add constraint it_itas_reports_author_len
    check (char_length(author) between 1 and 20);

  -- 사진 경로: 배열([…])만, 40개까지(앱 한도 합 30 보다 조금 넓게 — 머리 주석). case 로 순서를 정함(배열이 아니면 길이 함수를 부르기 전에 거절).
  alter table public.it_itas_reports drop constraint if exists it_itas_reports_photo_paths_shape;
  alter table public.it_itas_reports add constraint it_itas_reports_photo_paths_shape
    check (case when jsonb_typeof(photo_paths) = 'array' then jsonb_array_length(photo_paths) <= 40 else false end);

  -- 사진 장 수: 종류마다 0~20(앱 한도 15 보다 조금 넓게 — 동시에 올려 1~2장 넘은 때도 보내기가 안 멈추게)
  alter table public.it_itas_reports drop constraint if exists it_itas_reports_photo_counts;
  alter table public.it_itas_reports add constraint it_itas_reports_photo_counts
    check (photo_before between 0 and 20 and photo_after between 0 and 20);

  alter table public.it_itas_reports drop constraint if exists it_itas_reports_work_updated_at_len;
  alter table public.it_itas_reports add constraint it_itas_reports_work_updated_at_len
    check (char_length(work_updated_at) <= 40);

  -- 카톡 상태 코드는 우리 코드만: 소문자·숫자·밑줄 40자(설계 §5-4·K8 — 글·방 이름·outbox 오류 글이 못 들어오게)
  alter table public.it_itas_reports drop constraint if exists it_itas_reports_kakao_error_form;
  alter table public.it_itas_reports add constraint it_itas_reports_kakao_error_form
    check (kakao_error ~ '^[a-z0-9_]{0,40}$');

  alter table public.it_itas_reports drop constraint if exists it_itas_reports_kakao_confirmed_by_len;
  alter table public.it_itas_reports add constraint it_itas_reports_kakao_confirmed_by_len
    check (char_length(kakao_confirmed_by) <= 20);

  -- [확인함]은 보낸(또는 직접 보냈다고 한) 줄에만
  alter table public.it_itas_reports drop constraint if exists it_itas_reports_confirm_has_sent;
  alter table public.it_itas_reports add constraint it_itas_reports_confirm_has_sent
    check (kakao_confirmed_at is null or sent_at is not null);
end
$$;


-- ------------------------------------------------------------------
-- 색인
-- ------------------------------------------------------------------
-- 하루 한도 셈(오늘 한국 0시 이후 줄 수 — count head)
create index if not exists it_itas_ai_runs_at_idx
  on public.it_itas_ai_runs (at desc);

-- 한 접수의 최근 안내(열 때 최근 성공 1건)·접수당 하루 한도 셈 + 접수를 지울 때 연결(restrict)이 이 표를 찾는 색인
create index if not exists it_itas_ai_runs_ticket_idx
  on public.it_itas_ai_runs (ticket_id, kind, at desc);

-- 접수·kind 마다 '부르는 중' 하나(설계 N5) — 둘째 insert = 23505 + 이 색인 이름 = busy.
-- 부분 색인이라 upsert(on conflict)로 못 고름 → 앱은 insert + 23505(메시지의 색인 이름으로 구분).
create unique index if not exists it_itas_ai_runs_inflight_uq
  on public.it_itas_ai_runs (ticket_id, kind)
  where ok is null;

-- 접수당 안 간 보고(sent_at 비어 있음 — pending·failed) 하나(설계 N29 ⓒ) — 둘째 insert = 23505 + 이 색인 이름.
-- (ticket_id, seq) 는 위 겹침 막기의 색인이 한 접수의 보고 목록·연결 찾기를 겸함. ② 앨범은 기본 열쇠(ticket_id)·id 겹침 막기 색인으로 충분.
create unique index if not exists it_itas_reports_one_unsent_uq
  on public.it_itas_reports (ticket_id)
  where sent_at is null;


-- ------------------------------------------------------------------
-- updated_at 자동 갱신 — 블록 A 와 같은 함수(맨 앞 확인에서 내용이 같은지 봤음 — 이 블록은 함수를 다시 만들지 않음)
-- ① AI 기록·② 앨범은 updated_at 이 없음(① 은 끝낼 때 조건부 update 한 번, ② 는 만든 뒤 안 바꿈).
-- ------------------------------------------------------------------
drop trigger if exists it_itas_reports_set_updated_at on public.it_itas_reports;
create trigger it_itas_reports_set_updated_at
  before update on public.it_itas_reports
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근(블록 A 와 같은 방식).
-- (Supabase 는 public 스키마의 새 표·시퀀스에 anon·authenticated 권한을 자동으로 주므로 명시적으로 회수)
-- 공개 앨범 /album 은 서버 페이지가 관리자 키로 읽음 — 정책으로 여는 것이 아님.
-- ------------------------------------------------------------------
alter table public.it_itas_ai_runs enable row level security;
alter table public.it_itas_albums  enable row level security;
alter table public.it_itas_reports enable row level security;

revoke all on table
  public.it_itas_ai_runs,
  public.it_itas_albums,
  public.it_itas_reports
from anon, authenticated;

-- ① 의 번호(identity) 시퀀스도 같은 이유로 회수(시퀀스 이름은 DB 에서 직접 찾음 — withdrawal_schema.sql 의 it_ocr_usage 와 같은 방식).
do $$
declare
  seq_name text := pg_get_serial_sequence('public.it_itas_ai_runs', 'id');
begin
  if seq_name is not null then
    execute format('revoke all on sequence %s from anon, authenticated', seq_name);
  end if;
end
$$;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on table  public.it_itas_ai_runs            is 'ITAS — 🤖 AI 안내를 부를 때마다 한 줄(부르기 전에 넣음, lib/itas/ai.ts 만 씀). 하루 30·접수당 5 한도를 이 줄 수로 셈(OCR 표와 따로). 접수 글·프롬프트는 저장 안 함(지문만). 진짜 삭제 없음';
comment on column public.it_itas_ai_runs.id         is 'DB 가 매기는 번호(generated always) — 앱은 보내지 않음';
comment on column public.it_itas_ai_runs.kind       is 'guide(🤖 AI 안내) · checklist(⑥-b AI 점검표 초안 — 블록 B4 자리)';
comment on column public.it_itas_ai_runs.ok         is 'null = 부르는 중(접수·kind 마다 하나 — it_itas_ai_runs_inflight_uq) · true = 성공(output 있음) · false = 실패·한도·abandoned';
comment on column public.it_itas_ai_runs.error_code is '실패 이유 코드만(소문자·숫자·밑줄) — limit_day·limit_ticket 줄은 한도 셈에서 빠짐, abandoned(3분 넘게 끝나지 않은 줄)는 셈';
comment on column public.it_itas_ai_runs.model      is '실제로 답한 모델 이름(서버측 fallback 이면 다른 이름)';
comment on column public.it_itas_ai_runs.input_fp   is '보낸 프롬프트 sha256(16진) — 글은 저장 안 함';
comment on column public.it_itas_ai_runs.ticket_fp  is '그때 접수 글(제목·증상·품목·모델) sha256 — 지금과 다르면 화면이 "접수 내용이 바뀌었어요"';
comment on column public.it_itas_ai_runs.output     is '검사 통과한 안내 {v, now, cheap, caution, cases} — ok = true 일 때만. 상세 화면에만, 로그 금지';
comment on column public.it_itas_ai_runs.done_at    is '끝난 때 — ok 와 같이 씀(둘 다 비었거나 둘 다 있음 — 검사)';

comment on table  public.it_itas_albums             is 'ITAS — 접수마다 처리 사진 폴더(prep-photos 버킷 itas/<id>/)와 공개 앨범 /album?id=<id> 열쇠. id ≠ 접수 id(무작위). 지우면 보낸 카톡의 앨범 링크가 깨짐';
comment on column public.it_itas_albums.id          is '공개 앨범 열쇠 + 사진 폴더 이름(무작위 uuid) — 만든 뒤 바꾸지 않음. 링크를 아는 사람은 로그인 없이 사진·업체명·접수일을 봄';

comment on table  public.it_itas_reports                    is 'ITAS — 처리 보고 = 카톡 한 번 = 한 줄(n번째, 진짜 삭제 없음, lib/itas/reportStore.ts 만 씀). message 는 보낸 글 그대로(연락처·주소 없음) — 상세만·로그 금지';
comment on column public.it_itas_reports.seq                is 'n번째 보고(1~20) — 접수마다 겹치지 않음(it_itas_reports_ticket_seq_key)';
comment on column public.it_itas_reports.room               is '보낸(보낼) 카톡 방 이름 그대로 — 상수를 나중에 바꿔도 어디로 갔는지 남음';
comment on column public.it_itas_reports.message            is '보낸(보낼) 글 그대로 — 다시 보내기는 이 글 그대로. 연락처·주소·자산번호·시리얼·접수 id 없음';
comment on column public.it_itas_reports.photo_paths        is '그때 사진 경로 목록 — 여기 든 사진은 지울 수 없음(카톡 글의 장 수·앨범이 맞게)';
comment on column public.it_itas_reports.work_updated_at    is '글을 만든 처리 줄 updated_at — DB 가 준 문자열 그대로';
comment on column public.it_itas_reports.sent_at            is '카톡 차지 = 보냄(sent_at is null 조건부). 차지 뒤 다시 안 씀. 확실한 거절 + 내가 차지한 값일 때만 되돌림. 비어 있는 줄은 접수당 하나(it_itas_reports_one_unsent_uq)';
comment on column public.it_itas_reports.kakao_error        is '빈 값 · in_flight · uncertain_* · rejected_* · revert_failed — 우리 코드만(소문자·숫자·밑줄), 쉬운 말은 화면이 코드로 만듦';
comment on column public.it_itas_reports.kakao_confirmed_at is '"갔는지 모름"·"직접 보냈어요"를 사람이 [확인함] — sent_at 이 있어야(검사)';
comment on column public.it_itas_reports.updated_at         is '동시 수정 확인(트리거) — DB 가 준 문자열 그대로 .eq. 카톡 차지는 sent_at';

notify pgrst, 'reload schema';



-- ==================================================================
-- 블록 B3 (2026-12-11) — ITAS 멈춘 이유(부품 대기·고객 연락 대기·업체 대기·방문 약속·교체기 준비·그 밖) — 새 표 it_itas_stall(우리만 — CS 로 안 감)
--
-- ※ 위 블록 A(·A2·B1·B2)를 이미 실행한 DB 는 **이 블록만** 복사해서 SQL Editor 에서 한 번 실행하세요(New query 에 붙여넣고 Run).
--   파일 전체를 다시 실행해도 결과는 같습니다(앞 블록들도 두 번 실행 안전) — 그래도 이 블록만이 빠르고 덜 헷갈립니다. 순서표 41번.
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase** SQL Editor 입니다.
--    CS 쪽 Supabase(카톡 outbox·CS 창구가 있는 곳)에서 실행하지 마세요 — 거기엔 아무것도 만들지 않습니다. !!
--
-- 사용자 말(12-11, 요지): CSNet24 '미결 리스트'·'약속일자별 미결'처럼 — 안 끝난 ITAS 접수마다 며칠째인지·왜 멈춰 있는지,
--   홈에 "7일 이상 멈춤" → 사용자 답 Q1(칩 6개 그대로)·Q2(7일 이상)·Q3(외부AS이관엔 이번에 안 붙임).
--   설계: docs/tasks/2026-12-11-stalled-reasons.md §4-1(+ 결정 ST4·ST6~ST13).
--   블록 이름 주의: 처음 계획(docs/tasks/2026-12-10-itas-stage3.md)은 'B3' 을 ⑥-c(현장 결과 — 점검표 answers 칸) 자리로 적어 두었는데
--   이 블록이 그 이름을 먼저 씀 → ⑥-c 를 만들 때는 비어 있는 다른 이름(예: B5)으로. 위 B1 본문 주석의 "B3 의 answers"·
--   "B2·B3 이 칸을 더해도"의 B3 은 그 ⑥-c 를 뜻합니다(이 블록은 점검표 표를 안 건드림).
--
-- 무엇을 위한 블록인가(쉬운 말):
--   it_itas_stall — 접수 하나 = 한 줄. IT 가 상세의 ⏸ 멈춘 이유 상자에서 고른 이유 하나 + 방문 약속 날짜 + 짧은 메모 + 누가·언제.
--     이유(칩 6개 — 앱 상수 lib/itas/stall.ts STALL_REASONS 와 같은 글자):
--       parts 🔩 부품 대기 · customer 📞 고객 연락 대기 · vendor 🏢 업체 대기 · visit 📅 방문 약속(날짜 꼭) ·
--       swap 💻 교체기 준비 · other ✎ 그 밖(메모 꼭) · 빈 값 = 이유 없음(지움 — 줄은 남김, 진짜 삭제 없음).
--     since = 이 이유를 처음 고르거나 다른 이유로 바꾼 때(서버가 정함 — 날짜·메모만 고치면 그대로, 지우면 비움).
--   **CS 로 안 감**: 처리 표(it_itas_work)에 칸을 더하지 않고 따로 둔 까닭 — 처리 줄 updated_at 이 바뀌면 열린 입력 창 가짜 충돌·
--     CS 보내기 "그새 저장됨"(queued)·카톡 보고 글 비교가 흔들림(설계 ST4). CS 보내기·붙일 값·카톡 보고·AI 코드는 이 표를 모름.
--   방문 약속 날짜는 통합 캘린더·네이버 일정과 안 이음(설계 ST8).
--   데이터를 바꾸는 문장 없음(insert·update·delete 없음). 기존 표(접수·처리·보내기·점검표·이관·AI·사진·보고)는 바꾸지 않습니다
--   — 새 표가 접수 표를 가리키기만.
--
-- 실행 전에도 앱이 도나요: 네. 지금 돌고 있는 앱은 이 표를 모릅니다(먼저 실행해도 그대로).
--   이 기능 판이 이 블록보다 먼저 배포되면 상세 ⏸ 멈춘 이유 상자만 "SQL 먼저" 안내, 목록 이유 칩·홈 "방문 약속 지남" 없음 —
--   목록 D+n·홈 "7일 이상 멈춤" 숫자·받기·처리 저장·CS 로 보내기는 그대로(설계 ST15·§4-1).
--
-- 먼저 있어야 하는 것: 위 블록 A(접수 표 it_itas_tickets · updated_at 함수). 없으면 맨 앞 확인에서 쉬운 말로 멈춥니다.
--   블록 A2·B1·B2 와는 서로 안 기댐(그것들을 안 한 DB 에서도 됨 — 순서표 번호만 그 뒤).
-- 여러 번 실행해도 안전합니다: create table if not exists / create index if not exists / drop trigger if exists /
--   검사는 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션 — 틈 없음, 중간에 실패하면 그 블록 전부 원래대로).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 검사·트리거를 같은 이름으로 지우고 바로 다시 만드는 줄
--   (drop constraint if exists · drop trigger if exists) 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
-- 맨 앞 확인에서 **아무것도 바꾸기 전에** 쉬운 말로 멈추는 경우: 블록 A 가 없음 · updated_at 함수가 없거나 내용이 다름 ·
--   이 이름이 표가 아닌 것(뷰 등)으로 있음 · 표가 이미 다른 모양(칸·기본 열쇠·연결)으로 있음 · 색인·열쇠 이름이 다른 것에 쓰여 있음.
--
-- 보안: 다른 it_* 대장과 같은 모델 — RLS 켜고 정책 없음 + anon·authenticated 권한 회수 → 서버(관리자 키, service_role)로만.
--   정책·grant·뷰를 만들지 않습니다. 기본 열쇠가 uuid(ticket_id)라 번호 시퀀스가 없어 시퀀스 권한 회수는 필요 없습니다.
--   개인정보: note(100자)는 사람이 적는 짧은 메모라 이름·전화가 섞일 수 있음 → **상세 응답에만**(목록·홈 응답 타입에 칸 없음), 로그 금지.
--     updated_by = 저장한 IT 직원 이름(20자). 그 밖 칸(이유 코드·날짜·시각)은 개인정보 아님.
--
-- 앱이 지킬 약속(이 블록이 막지 못하는 코드 쪽 — lib/itas/stallStore.ts 한 곳만 이 표를 읽고 씀):
--   · 표 없음 판정은 42P01/PGRST205 **만** → 목록은 칩 없이 그대로, 상세 상자만 "SQL 먼저". 권한 오류(42501) 등을 "없음"으로 보지 말 것.
--   · 처음 = insert(23505 = 다른 사람이 먼저 적음 → conflict), 그 뒤 = update .eq('updated_at', DB 가 준 문자열 그대로)(0줄 → conflict).
--     JS Date 로 바꾸면 µs 가 잘려 늘 충돌(다른 ITAS 표와 같음).
--   · 이유를 지울 때(빈 값)도 update — 같은 update 에서 promise_date = null · note = '' · since = null
--     (검사 셋이 막음 — 하나라도 남기면 23514). 방문 약속(visit)은 promise_date 를 같은 update 에서 꼭, 그 밖 이유는 null.
--     그 밖(other)은 메모 꼭. 이유가 바뀌면 since 를 같은 update 에서(이유 있음 ⇔ since 있음).
--   · 문자열 칸은 not null default '' — null 을 보내면 23502.
--   · 이유를 고를 수 있는 접수 = has_work = true · merged_into is null(설계 ST12 — 처리 줄이 있는 접수는 합치기에서 흡수되지 않아
--     (블록 A merged_no_work 검사) 이유가 숨은 줄에 남지 않음). DB 는 이것을 못 막음(다른 표 칸) — 서버가 저장 직전에 확인.
--   · 오류는 로그·응답·화면에 **code 만**(Supabase 오류 details 에 줄 값 — 메모 — 이 통째로 들어감).
--   · 진짜 삭제 없음: 이 표에 delete 를 쓰는 코드를 만들지 말 것. 끝난 접수의 이유도 자동으로 안 지움(설계 ST10).
--   · 읽기: 목록 = 처리 줄 있는 접수 id 150개씩 .in + reason <> '' (칸 ticket_id·reason·promise_date 셋만, 기본 열쇠 색인),
--     홈 = reason = 'visit' and promise_date < 오늘(한국) 의 ticket_id 만(아래 부분 색인). 한 번에 1000줄까지(Supabase 한도).
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 필요하면 팀장이 sql-review 를 거쳐 한 번만.
--   앱을 먼저 이 기능 전으로 되돌린 뒤에(앱이 남아 있으면 상세 ⏸ 상자만 "SQL 먼저" — 다른 화면은 그대로).
--   지우면 사람이 고른 멈춘 이유·방문 약속 날짜·메모·"언제부터"가 영구히 사라집니다
--   (처리 기록·CS 로 보내기·카톡 보고·사진·AI 안내·점검표는 영향 없음 — 이 표를 가리키는 것이 없음).
--   먼저 셈: select count(*) from public.it_itas_stall where reason <> '';
--   데이터가 있으면 먼저 Table Editor 에서 it_itas_stall 을 CSV 로 내보내 두세요(note 에 이름·전화가 있을 수 있으니 다 쓴 뒤 지우세요).
--   drop table if exists public.it_itas_stall;
--   notify pgrst, 'reload schema';
--   (색인·트리거·검사는 표와 같이 지워짐. public.set_updated_at() 함수는 다른 표들도 쓰므로 지우지 않습니다.)
--   ※ 이 블록을 실행한 DB 에서 블록 A 의 되돌리기(접수 표 지우기)는 이 표가 접수 표를 가리켜서 멈춥니다
--     (데이터가 조용히 지워지지는 않음) → 그때는 이 B3 되돌리기를 먼저. B1·B2 되돌리기와는 서로 상관없음(서로 안 가리킴).
-- ==================================================================


-- ------------------------------------------------------------------
-- B3 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤, 읽기만)
--   (가) 블록 A 의 접수 표가 있고 id 가 기본 열쇠인가(새 표가 가리킴)
--   (나) updated_at 함수가 있고 다른 파일들과 같은 내용인가(새 표 트리거가 씀 — 이 블록은 함수를 다시 만들지 않음)
--   (다) 이 이름이 표가 아닌 것(뷰 등)으로 있나
--   (라) 표가 이미 있으면(create table if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뜀)
--        칸 모양(종류 · not null · 기본값 있음/없음 — 둘 다 봄) · 기본 열쇠(ticket_id) · 연결(접수 → 지우기 막음)
--   (마) 색인·열쇠 이름이 다른 것에 쓰였나(방문 약속 색인은 유일 색인이 아니라 모양이 달라도 빠르기만 달라짐 — 이름만 봄)
--   처음 실행이면 표가 없어 (라)는 건너뜀. 다시 실행이면 이 블록이 만든 모양이라 늘 통과.
--   (나중 블록이 칸을 더해도 그대로 통과 — 여기 목록의 칸만 봄)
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
  -- (가) 블록 A 의 접수 표
  if to_regclass('public.it_itas_tickets') is null then
    raise exception 'ITAS 접수 표(it_itas_tickets)가 아직 없어요 — 이 파일 위쪽 블록 A 를 먼저 실행한 뒤 블록 B3 을 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_itas_tickets');
  if rk not in ('r', 'p')
     or not exists (
       select 1 from pg_constraint c
         join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
        where c.conrelid = 'public.it_itas_tickets'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
    raise exception 'ITAS 접수 표(it_itas_tickets)가 표가 아니거나 id 기본 열쇠가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (나) updated_at 함수(블록 A·A2·B1·B2 의 맨 앞 확인과 같은 기준)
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
  rk := null;
  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_itas_stall');
  if rk is not null and rk not in ('r', 'p') then
    raise exception 'it_itas_stall 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (라) 멈춘 이유 표
  if to_regclass('public.it_itas_stall') is not null then
    bad := null;
    -- 기본값은 "있어야 함/없어야 함" 둘 다 봄 — 예: promise_date·since 에 기본값이 있으면 "이유 없음인데 날짜 있음"이 조용히 들어감
    select string_agg(
             w.col || coalesce(
               ' (지금: ' || format_type(a.atttypid, a.atttypmod)
                 || case when a.attnotnull then ' not null' else '' end
                 || case when a.atthasdef then ' default' else '' end || ')',
               ' (칸 없음)'),
             ', ' order by w.ord)
      into bad
      from (values
        (1, 'ticket_id',    'uuid',                     true,  false),
        (2, 'reason',       'text',                     true,  true ),
        (3, 'promise_date', 'date',                     false, false),
        (4, 'note',         'text',                     true,  true ),
        (5, 'since',        'timestamp with time zone', false, false),
        (6, 'created_at',   'timestamp with time zone', true,  true ),
        (7, 'updated_at',   'timestamp with time zone', true,  true ),
        (8, 'updated_by',   'text',                     true,  true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = 'public.it_itas_stall'::regclass
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or a.atthasdef  <> w.def;

    if bad is not null then
      raise exception 'ITAS 멈춘 이유 표(it_itas_stall)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    -- 기본 열쇠 = ticket_id(접수 하나 = 한 줄 — 같이 누른 둘째 insert 가 23505 = "다른 사람이 먼저 적었어요")
    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'ticket_id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_itas_stall'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
      raise exception 'ITAS 멈춘 이유 표(it_itas_stall)에 기본 열쇠(ticket_id)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    -- 멈춘 이유 → 접수(접수를 지우려 하면 막음 = on delete restrict)
    if not exists (
         select 1
           from pg_constraint c
           join pg_attribute a  on a.attrelid  = c.conrelid  and a.attname  = 'ticket_id' and a.attnum  > 0 and not a.attisdropped
           join pg_attribute fa on fa.attrelid = c.confrelid and fa.attname = 'id'        and fa.attnum > 0 and not fa.attisdropped
          where c.conrelid    = 'public.it_itas_stall'::regclass
            and c.contype     = 'f'
            and c.confrelid   = 'public.it_itas_tickets'::regclass
            and c.conkey      = array[a.attnum]
            and c.confkey     = array[fa.attnum]
            and c.confdeltype = 'r') then
      raise exception 'ITAS 멈춘 이유 표(it_itas_stall)에 접수 표로 이어 주는 연결(지우기 막음)이 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;

  -- (마) 색인·열쇠 이름: 있으면 이 표의 색인이어야 함(표가 없는데 이 이름이 있으면 다른 것 — 그대로 두면 아래 만들기가 중간에 실패)
  for ix in
    select * from (values
      ('it_itas_stall_pkey',      'it_itas_stall'),
      ('it_itas_stall_visit_idx', 'it_itas_stall')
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
-- 멈춘 이유 — 접수 하나 = 한 줄. lib/itas/stallStore.ts 만 읽고 씀(저장 액션 app/itas/stallActions.ts — CS·시트·네이버·카톡 호출 0).
--    처음 = insert, 그 뒤 = updated_at 조건부 update. 이유를 지워도 줄은 남김(reason 빈 값 — 진짜 삭제 없음).
-- ------------------------------------------------------------------
create table if not exists public.it_itas_stall (
  ticket_id     uuid not null
                constraint it_itas_stall_pkey primary key
                constraint it_itas_stall_ticket_id_fkey
                references public.it_itas_tickets(id) on delete restrict,  -- 접수 하나 = 한 줄, 접수를 지우려 하면 막음
  reason        text not null default '',          -- '' 이유 없음 · parts · customer · vendor · visit · swap · other (검사)
  promise_date  date,                              -- 방문 약속 날짜(한국 날짜, 시간 없음) — reason = 'visit' 일 때만 있음(검사)
  note          text not null default '',          -- 짧은 메모 100자(그 밖이면 꼭, 이유 없음이면 빈 값 — 검사). 상세만·로그 금지
  since         timestamptz,                       -- 이 이유를 처음 고르거나 다른 이유로 바꾼 때(서버가 정함) — 이유 있음 ⇔ 있음(검사)
  created_at    timestamptz not null default now(),
  -- 동시 수정 확인용(트리거가 모든 update 에서 갱신 — DB 가 준 문자열 그대로 .eq)
  updated_at    timestamptz not null default now(),
  updated_by    text not null default ''           -- 마지막으로 저장한 사람(20자 — 처리 폼의 "저장하는 사람")
);


-- ------------------------------------------------------------------
-- 검사 — 같은 이름으로 지우고 다시 만듦(값 목록·한도를 바꾸면 이 블록을 고쳐 다시 실행 — 앱 상수 lib/itas/stall.ts 와 같이).
-- DO 블록 하나 = 한 트랜잭션 → 틈 없음, 중간에 실패하면 전부 원래대로. 글자 수는 char_length(한글 한 글자 = 1).
-- ------------------------------------------------------------------
do $$
begin
  -- 이유 6개 + 빈 값(이유 없음) — 앱 STALL_REASONS 키와 같은 글자
  alter table public.it_itas_stall drop constraint if exists it_itas_stall_reason_values;
  alter table public.it_itas_stall add constraint it_itas_stall_reason_values
    check (reason in ('', 'parts', 'customer', 'vendor', 'visit', 'swap', 'other'));

  -- 방문 약속 ⇔ 날짜 있음(방문 약속이 아니면 날짜 없음 — 이유를 지우면 날짜도 비움)
  alter table public.it_itas_stall drop constraint if exists it_itas_stall_promise_rule;
  alter table public.it_itas_stall add constraint it_itas_stall_promise_rule
    check ((reason = 'visit') = (promise_date is not null));

  alter table public.it_itas_stall drop constraint if exists it_itas_stall_note_len;
  alter table public.it_itas_stall add constraint it_itas_stall_note_len
    check (char_length(note) <= 100);

  -- 그 밖(other)이면 메모 꼭
  alter table public.it_itas_stall drop constraint if exists it_itas_stall_other_note;
  alter table public.it_itas_stall add constraint it_itas_stall_other_note
    check (reason <> 'other' or note <> '');

  -- 이유를 지우면(빈 값) 메모도 비움(설계 ST9 — 날짜·since 는 위·아래 검사가 막음)
  alter table public.it_itas_stall drop constraint if exists it_itas_stall_cleared_note;
  alter table public.it_itas_stall add constraint it_itas_stall_cleared_note
    check (reason <> '' or note = '');

  -- 이유 있음 ⇔ since 있음(이유 없음이면 since 없음)
  alter table public.it_itas_stall drop constraint if exists it_itas_stall_since_rule;
  alter table public.it_itas_stall add constraint it_itas_stall_since_rule
    check ((reason = '') = (since is null));

  alter table public.it_itas_stall drop constraint if exists it_itas_stall_by_len;
  alter table public.it_itas_stall add constraint it_itas_stall_by_len
    check (char_length(updated_by) <= 20);
end
$$;


-- ------------------------------------------------------------------
-- 색인
-- ------------------------------------------------------------------
-- 홈 "방문 약속 지남"(reason = 'visit' and promise_date < 오늘 — ticket_id 만). 목록 읽기는 기본 열쇠(ticket_id) 색인으로 충분,
-- 접수를 지울 때 연결(restrict)이 이 표를 찾는 것도 기본 열쇠 색인. 표가 작아(접수 하나 한 줄) 그 밖 색인 없음.
create index if not exists it_itas_stall_visit_idx
  on public.it_itas_stall (promise_date)
  where reason = 'visit';


-- ------------------------------------------------------------------
-- updated_at 자동 갱신 — 블록 A 와 같은 함수(맨 앞 확인에서 내용이 같은지 봤음 — 이 블록은 함수를 다시 만들지 않음)
-- ------------------------------------------------------------------
drop trigger if exists it_itas_stall_set_updated_at on public.it_itas_stall;
create trigger it_itas_stall_set_updated_at
  before update on public.it_itas_stall
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근(블록 A 와 같은 방식).
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated 권한을 자동으로 주므로 명시적으로 회수. 시퀀스 없음 — 회수할 것 없음)
-- ------------------------------------------------------------------
alter table public.it_itas_stall enable row level security;

revoke all on table public.it_itas_stall from anon, authenticated;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on table  public.it_itas_stall              is 'ITAS — ⏸ 멈춘 이유(접수 하나 한 줄, lib/itas/stallStore.ts 만 읽고 씀). 우리 DB 에만 — CS 보내기·붙일 값·카톡 보고·AI 에 안 들어감. 진짜 삭제 없음(지움 = reason 빈 값)';
comment on column public.it_itas_stall.reason       is '빈 값(이유 없음·지움) · parts 부품 대기 · customer 고객 연락 대기 · vendor 업체 대기 · visit 방문 약속(promise_date 꼭) · swap 교체기 준비 · other 그 밖(note 꼭) — 앱 lib/itas/stall.ts STALL_REASONS 와 같은 글자';
comment on column public.it_itas_stall.promise_date is '방문 약속 날짜(한국 날짜, 시간 없음) — reason = visit 일 때만 있음(검사). 통합 캘린더·네이버와 안 이음';
comment on column public.it_itas_stall.note         is '짧은 메모(100자) — 이름·전화가 섞일 수 있어 상세 응답에만, 목록·홈·로그 금지. 그 밖(other)이면 꼭, 이유 없음이면 빈 값(검사)';
comment on column public.it_itas_stall.since        is '이 이유를 처음 고르거나 다른 이유로 바꾼 때(서버가 정함 — 날짜·메모만 고치면 그대로). 이유 있음 ⇔ 있음(검사)';
comment on column public.it_itas_stall.updated_by   is '마지막으로 저장한 사람(20자)';
comment on column public.it_itas_stall.updated_at   is '동시 수정 확인(트리거) — DB 가 준 문자열 그대로 .eq';

notify pgrst, 'reload schema';



-- ==================================================================
-- 블록 C1 (2026-12-18) — ITAS → 네이버 캘린더(완료 표시 · 제목 앞 처리자 이름 · 날짜 옮기기) 결과·잠금 — 새 표 it_itas_calendar
--
-- ※ 위 블록 A(·A2·B1·B2·B3)를 이미 실행한 DB 는 **이 블록만** 복사해서 SQL Editor 에서 한 번 실행하세요(New query 에 붙여넣고 Run).
--   파일 전체를 다시 실행해도 결과는 같습니다(앞 블록들도 두 번 실행 안전) — 그래도 이 블록만이 빠르고 덜 헷갈립니다. 순서표 65번.
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase** SQL Editor 입니다.
--    CS 쪽 Supabase(카톡 outbox·CS 창구가 있는 곳)에서 실행하지 마세요 — 거기엔 아무것도 만들지 않습니다. !!
--
-- 사용자 말(12-18, 요지): "우리가 완료하고 진행중이 되면 캘린더도 변경하게 · 이관하면 날짜 변경하면 캘린더도 변경되게"
--   → 답 Q1 "우리가 제목 앞에 이름"(제목 머리 `처리자-`) · Q2 상세 상자 단추 · Q3 이번엔 날짜만.
--   설계: docs/tasks/2026-12-18-itas-calendar-sheet.md — 맨 위 "★ 사용자 답"·"제목 머리 규칙 P1~P9"·"검사실 사전 검사"(C14·C17~C30)
--   → §4-1 표 → §7 C1~C16 순서로 우선.
--   블록 이름 주의: 설계 §4-1 은 예로 'B4' 를 적었지만, B4 는 ⑥-b(AI 점검표 — 위 B2 머리 주석·it_itas_ai_runs.kind 설명),
--   B5 는 ⑥-c(현장 결과 — 위 B3 머리 주석) 자리로 이미 적혀 있어 새 글자 C1 을 씀.
--
-- 무엇을 위한 블록인가(쉬운 말):
--   it_itas_calendar — 접수 하나 = 한 줄. CS 가 네이버 IT 캘린더에 만든 그 접수의 일정(UID 'firstoa-r-<CS 접수 id>' 하나)에
--     우리가 한 일의 **결과만** 적음: ① 완료 표시 ② 제목 앞 처리자 이름(예 `홍길동-`) ③ 날짜 옮기기 + 겹침 잠금 + 최근 20번 기록.
--   **일정 제목·설명·장소·거래처·연락처 글은 저장하지 않음**(사본을 늘리지 않음) — 제목에서 남기는 것은 우리가 붙인 머리 글자(title_prefix)뿐.
--   캘린더 id·일정 주소(href)·버전(etag)도 저장하지 않음 — 캘린더는 앱 설정의 이름 한 곳, 주소·버전은 쓸 때마다 네이버에서 새로 읽음(C17).
--   처리 표(it_itas_work)에 칸을 더하지 않고 따로 둔 까닭: 결과를 적을 때마다 처리 줄 updated_at 이 바뀌면 열린 입력 창의 가짜 충돌·
--     CS 보내기 "그새 저장됨"(queued)이 흔들림(it_itas_push·it_itas_stall 과 같은 까닭).
--   데이터를 바꾸는 문장 없음(insert·update·delete 없음). 기존 표는 바꾸지 않습니다 — 새 표가 처리 표를 가리키기만.
--
-- 실행 전에도 앱이 도나요: 네. 지금 돌고 있는 앱은 이 표를 모릅니다(먼저 실행해도 그대로).
--   이 기능 판이 이 블록보다 먼저 배포되면 상세 📅 네이버 일정 상자만 "SQL 65번 먼저" 띠 — 그리고 **네이버에도 쓰지 않음**
--   (기록 없이 바깥에 쓰지 않음 — 설계 §4-1). 받기·처리 저장·CS 로 보내기·멈춘 이유·카톡 보고는 그대로.
--
-- 먼저 있어야 하는 것: 위 블록 A(처리 표 it_itas_work · updated_at 함수). 없으면 맨 앞 확인에서 쉬운 말로 멈춥니다.
--   블록 A2·B1·B2·B3 와는 서로 안 기댐(그것들을 안 한 DB 에서도 됨 — 순서표 번호만 그 뒤).
-- 여러 번 실행해도 안전합니다: create table if not exists / drop trigger if exists / 권한은 전부 거둔 뒤 같은 것을 다시 줌 /
--   검사는 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션 — 틈 없음, 중간에 실패하면 그 블록 전부 원래대로).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 검사·트리거를 같은 이름으로 지우고 바로 다시 만드는 줄
--   (drop constraint if exists · drop trigger if exists)과 아래 되돌리기 예시 글자 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
-- 맨 앞 확인에서 **아무것도 바꾸기 전에** 쉬운 말로 멈추는 경우: 블록 A 가 없음 · 처리 표에 ticket_id 기본 열쇠가 없음 ·
--   updated_at 함수가 없거나 내용이 다름 · 이 이름이 표가 아닌 것(뷰 등)으로 있음 · 표가 이미 다른 모양(칸·기본 열쇠·연결)으로 있음 ·
--   기본 열쇠 이름이 다른 것에 쓰여 있음.
--
-- 보안: 다른 it_* 대장과 같은 모델 — RLS 켜고 정책 없음 + anon·authenticated 권한 회수 → 서버(관리자 키, service_role)로만.
--   **진짜 삭제 없음** → service_role 도 권한을 전부 거둔 뒤 읽기·더하기·고치기(select·insert·update)만 다시 줌
--   (delete·truncate 없음 — ops_report_schema.sql 블록 C 와 같은 방식). 정책·뷰를 만들지 않습니다.
--   기본 열쇠가 uuid(ticket_id)라 번호 시퀀스가 없어 시퀀스 권한 회수는 필요 없습니다.
--   개인정보: 고객 글(제목·설명·거래처·연락처)이 들어가는 칸 없음. title_prefix·moved_by·history 의 by = IT 직원 이름(20자) — 로그 금지(C13).
--
-- 앱이 지킬 약속(이 블록이 막지 못하는 코드 쪽 — lib/itas/calendar.ts 한 곳만 이 표를 읽고 씀):
--   · 표 없음 판정은 42P01/PGRST205 **만** → 상자 "SQL 65번 먼저" + 네이버에 안 씀. 권한 오류(42501) 등을 "없음"으로 보지 말 것.
--   · 줄은 처리 줄(it_itas_work)이 있는 접수에만 만들 수 있음(연결 — 없으면 23503). 처리 줄을 지우려 하면 막음(restrict).
--   · 잠금(C11): 줄이 없으면 insert 로 started_at 을 넣어 잡음 — 23505 = 다른 쪽이 먼저 잡음 → 이번엔 안 함.
--     줄이 있으면 started_at 이 비었거나 60초보다 오래됐을 때만 조건부 update 로 잡음(0줄 = 다른 쪽이 도는 중).
--     잡은 값(DB 가 준 문자열 그대로)이 같을 때만 결과를 쓰고, 같은 update 에서 started_at = null 로 풂.
--     updated_at 은 잠금 값으로 쓰지 말 것(트리거가 모든 update 에서 바꿈).
--   · 결과 낱말(done_state·title_state·move_state)은 아래 검사 목록 안에서만 — 목록 밖 = 23514. 낱말을 더하려면 이 블록 검사를
--     고쳐 다시 실행(앱 상수와 같이). done_state 'ok' 를 쓸 때는 같은 update 에서 done_at, move_state 'ok' 는 moved_to·moved_at 을 꼭(검사).
--   · title_prefix = **ICS 이스케이프하기 전 글자**(사람이 보는 꼴 `홍길동-`: 이름 1~20자 + 끝 '-', 이름에 '-'·탭·줄바꿈 없음,
--     이름 앞뒤 공백 없음 — 검사). SUMMARY 날 값과 견주거나 붙일 때 앱이 `,`·`;`·`\` 를 ICS 꼴로 이스케이프(C19).
--     PUT 이 ok 일 때만 저장(C29 — uncertain 이면 시도한 머리는 history 에만), 우리 머리를 뗐으면 ''.
--   · uid = 'firstoa-r-' + CS 접수 id(영문·숫자·하이픈 64자까지 — C2, 검사). 지금 CS 접수 id 는 uuid(36자)라 46자.
--     '-cs'·'-<일정id>' 같은 다른 UID 를 앱이 만들지 않음(DB 는 꼴만 봄 — 그 둘도 꼴로는 통과하므로 막는 곳은 앱).
--   · moved_to·moved_time = 마지막으로 **옮기기에 성공한** 날짜·시각(시각 'HH:MM' — 종일 일정이면 ''). 실패한 시도는 이 두 칸을 안 바꿈.
--   · code = 우리 이유 코드만(소문자·숫자·밑줄 40자) — 네이버 응답 글·Supabase 오류 글은 넣지 않음.
--   · history = 최근 20개 배열(넣기 전에 앱이 자름) [{at, kind: done|title|move, state, code, by, to?, prefix?}] —
--     **제목·설명·ICS 글은 넣지 않음**. 배열 전체 글자가 1만 자를 넘으면 거절(큰 글이 실수로 들어가지 않게 — 20개 × 약 250자면 넉넉함).
--   · 문자열 칸은 not null default '' — null 을 보내면 23502.
--   · 오류는 로그·응답·화면에 **code 만**(Supabase 오류 details 에 줄 값이 통째로 들어감).
--   · 진짜 삭제 없음: 서버 권한에 delete 가 없음(지우려 하면 42501). 이 표에 delete 를 쓰는 코드를 만들지 말 것.
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 필요하면 팀장이 sql-review 를 거쳐 한 번만.
--   앱을 먼저 이 기능 전으로 되돌린 뒤에(앱이 남아 있으면 📅 상자만 "SQL 먼저" + 네이버에 안 씀 — 다른 화면은 그대로).
--   지우면 완료 표시·제목 머리·날짜 옮기기 결과와 기록이 영구히 사라집니다. **네이버에 이미 쓴 완료 표시·제목 머리·날짜는 안 되돌아감**
--   (사람이 네이버에서). 특히 title_prefix 가 사라지면 앱이 "우리가 붙인 머리"를 몰라, 다시 만든 뒤 처리자가 바뀌어도 옛 머리를 못 뗌(P5).
--   먼저 셈: select count(*) filter (where title_prefix <> '') as 머리_붙인_접수, count(*) as 전체 from public.it_itas_calendar;
--   drop table if exists public.it_itas_calendar;
--   notify pgrst, 'reload schema';
--   (검사·트리거·권한은 표와 같이 지워짐. public.set_updated_at() 함수는 다른 표들도 쓰므로 지우지 않습니다.)
--   ※ 이 블록을 실행한 DB 에서 블록 A 의 되돌리기(처리 표 지우기)는 이 표가 처리 표를 가리켜서 멈춥니다
--     (데이터가 조용히 지워지지는 않음) → 그때는 이 C1 되돌리기를 먼저. A2·B1·B2·B3 되돌리기와는 서로 상관없음(서로 안 가리킴).
-- ==================================================================


-- ------------------------------------------------------------------
-- C1 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤, 읽기만)
--   (가) 블록 A 의 처리 표가 있고 ticket_id 가 기본 열쇠인가(새 표가 가리킴)
--   (나) updated_at 함수가 있고 다른 파일들과 같은 내용인가(새 표 트리거가 씀 — 이 블록은 함수를 다시 만들지 않음)
--   (다) 이 이름이 표가 아닌 것(뷰 등)으로 있나
--   (라) 표가 이미 있으면(create table if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뜀)
--        칸 모양(종류 · not null · 기본값 있음/없음 — 둘 다 봄) · 기본 열쇠(ticket_id) · 연결(처리 표 → 지우기 막음)
--   (마) 기본 열쇠 이름이 다른 것에 쓰였나(이 블록은 따로 색인을 만들지 않음 — 기본 열쇠 색인 하나)
--   처음 실행이면 표가 없어 (라)는 건너뜀. 다시 실행이면 이 블록이 만든 모양이라 늘 통과.
--   (나중 블록이 칸을 더해도 그대로 통과 — 여기 목록의 칸만 봄)
-- ------------------------------------------------------------------
do $$
declare
  bad     text;
  rk      "char";
  fn_ret  oid;
  fn_lang text;
  fn_src  text;
begin
  -- (가) 블록 A 의 처리 표
  if to_regclass('public.it_itas_work') is null then
    raise exception 'ITAS 처리 표(it_itas_work)가 아직 없어요 — 이 파일 위쪽 블록 A 를 먼저 실행한 뒤 블록 C1 을 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_itas_work');
  if rk not in ('r', 'p')
     or not exists (
       select 1 from pg_constraint c
         join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'ticket_id' and a.attnum > 0 and not a.attisdropped
        where c.conrelid = 'public.it_itas_work'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
    raise exception 'ITAS 처리 표(it_itas_work)가 표가 아니거나 ticket_id 기본 열쇠가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (나) updated_at 함수(블록 A·A2·B1·B2·B3 의 맨 앞 확인과 같은 기준)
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
  rk := null;
  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_itas_calendar');
  if rk is not null and rk not in ('r', 'p') then
    raise exception 'it_itas_calendar 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (라) 네이버 일정 결과 표
  if to_regclass('public.it_itas_calendar') is not null then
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
        ( 1, 'ticket_id',    'uuid',                     true,  false),
        ( 2, 'uid',          'text',                     true,  true ),
        ( 3, 'done_state',   'text',                     true,  true ),
        ( 4, 'done_at',      'timestamp with time zone', false, false),
        ( 5, 'title_state',  'text',                     true,  true ),
        ( 6, 'title_prefix', 'text',                     true,  true ),
        ( 7, 'move_state',   'text',                     true,  true ),
        ( 8, 'moved_to',     'date',                     false, false),
        ( 9, 'moved_time',   'text',                     true,  true ),
        (10, 'moved_at',     'timestamp with time zone', false, false),
        (11, 'moved_by',     'text',                     true,  true ),
        (12, 'code',         'text',                     true,  true ),
        (13, 'started_at',   'timestamp with time zone', false, false),
        (14, 'attempted_at', 'timestamp with time zone', false, false),
        (15, 'history',      'jsonb',                    true,  true ),
        (16, 'created_at',   'timestamp with time zone', true,  true ),
        (17, 'updated_at',   'timestamp with time zone', true,  true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = 'public.it_itas_calendar'::regclass
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or a.atthasdef  <> w.def;

    if bad is not null then
      raise exception 'ITAS 네이버 일정 결과 표(it_itas_calendar)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    -- 기본 열쇠 = ticket_id(접수 하나 = 한 줄 — 같이 잡은 둘째 insert 가 23505 = "다른 쪽이 먼저 잡음")
    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'ticket_id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_itas_calendar'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
      raise exception 'ITAS 네이버 일정 결과 표(it_itas_calendar)에 기본 열쇠(ticket_id)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    -- 결과 표 → 처리 표(처리 줄을 지우려 하면 막음 = on delete restrict)
    if not exists (
         select 1
           from pg_constraint c
           join pg_attribute a  on a.attrelid  = c.conrelid  and a.attname  = 'ticket_id' and a.attnum  > 0 and not a.attisdropped
           join pg_attribute fa on fa.attrelid = c.confrelid and fa.attname = 'ticket_id' and fa.attnum > 0 and not fa.attisdropped
          where c.conrelid    = 'public.it_itas_calendar'::regclass
            and c.contype     = 'f'
            and c.confrelid   = 'public.it_itas_work'::regclass
            and c.conkey      = array[a.attnum]
            and c.confkey     = array[fa.attnum]
            and c.confdeltype = 'r') then
      raise exception 'ITAS 네이버 일정 결과 표(it_itas_calendar)에 처리 표로 이어 주는 연결(지우기 막음)이 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;

  -- (마) 기본 열쇠 이름: 있으면 이 표의 색인이어야 함(표가 없는데 이 이름이 있으면 다른 것 — 그대로 두면 아래 만들기가 중간에 실패)
  if to_regclass('public.it_itas_calendar_pkey') is not null
     and not exists (select 1 from pg_index i
                      where i.indexrelid = to_regclass('public.it_itas_calendar_pkey')
                        and i.indrelid   = to_regclass('public.it_itas_calendar')) then
    raise exception 'it_itas_calendar_pkey 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;
end
$$;


-- ------------------------------------------------------------------
-- 네이버 일정 결과 — 접수 하나 = 한 줄. lib/itas/calendar.ts 만 읽고 씀(액션 app/itas/calendarActions.ts · 저장 뒤 after()).
--    처음 = insert(잠금 잡기 겸), 그 뒤 = started_at 조건부 update. 진짜 삭제 없음(서버 권한에 delete 없음).
-- ------------------------------------------------------------------
create table if not exists public.it_itas_calendar (
  ticket_id     uuid not null
                constraint it_itas_calendar_pkey primary key
                constraint it_itas_calendar_ticket_id_fkey
                references public.it_itas_work(ticket_id) on delete restrict,  -- 접수 하나 = 한 줄, 처리 줄을 지우려 하면 막음

  uid           text not null default '',          -- 다룬 일정 UID 'firstoa-r-<CS 접수 id>'(검사) — 빈 값 = 아직 못 만듦(누적 시트 접수 등)

  -- ① 완료 표시(C6·C30)
  done_state    text not null default '',          -- '' · ok · already · no_event · no_calendar · no_uid · skipped · refused · conflict · failed · uncertain
  done_at       timestamptz,                       -- 완료 표시가 들어간 때(done_state 'ok' 면 꼭 — 검사)

  -- ② 제목 앞 처리자 이름(P1~P9·C19~C21·C29)
  title_state   text not null default '',          -- '' · ok · same · cs_named · title_form · bad_name · no_event · no_calendar · no_uid · skipped · refused · conflict · failed · uncertain
  title_prefix  text not null default '',          -- 우리가 마지막으로 붙여 **지금 제목에 있다고 아는** 머리(이스케이프 전 `홍길동-`, 21자) — 뗐으면 ''. 제목 원문은 저장 안 함

  -- ③ 날짜 옮기기(C7·C24)
  move_state    text not null default '',          -- 위 완료 낱말 + out_of_range
  moved_to      date,                              -- 마지막으로 옮기기에 성공한 날짜(한국) — move_state 'ok' 면 꼭(검사)
  moved_time    text not null default '',          -- 그때 시각 'HH:MM'(화면 표시용 — 종일 일정이면 '')
  moved_at      timestamptz,                       -- 옮긴 때(move_state 'ok' 면 꼭 — 검사)
  moved_by      text not null default '',          -- 옮긴 사람(20자)

  -- 공통
  code          text not null default '',          -- 마지막 이유 코드(소문자·숫자·밑줄 40자) — 네이버·Supabase 오류 글은 넣지 않음
  started_at    timestamptz,                       -- 잠금(C11 — 비었거나 60초 지났을 때만 잡음). 풀면 null
  attempted_at  timestamptz,                       -- 마지막으로 네이버를 부른 때
  history       jsonb not null default '[]'::jsonb, -- 최근 20번 [{at, kind: done|title|move, state, code, by, to?, prefix?}] — 제목·설명·ICS 글 없음

  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()  -- 트리거가 모든 update 에서 갱신(잠금 값 아님 — 잠금은 started_at)
);


-- ------------------------------------------------------------------
-- 검사 — 같은 이름으로 지우고 다시 만듦(낱말 목록·한도를 바꾸면 이 블록을 고쳐 다시 실행 — 앱 상수 lib/itas/calendarPlan.ts 와 같이).
-- DO 블록 하나 = 한 트랜잭션 → 틈 없음, 중간에 실패하면 전부 원래대로. 글자 수는 char_length(한글 한 글자 = 1).
-- ------------------------------------------------------------------
do $$
begin
  -- UID 꼴(C2): 빈 값 또는 'firstoa-r-' + 영문·숫자·하이픈 1~64자(최대 74자)
  alter table public.it_itas_calendar drop constraint if exists it_itas_calendar_uid_form;
  alter table public.it_itas_calendar add constraint it_itas_calendar_uid_form
    check (uid = '' or uid ~ '^firstoa-r-[A-Za-z0-9-]{1,64}$');

  -- 완료 표시 결과 낱말
  alter table public.it_itas_calendar drop constraint if exists it_itas_calendar_done_state_values;
  alter table public.it_itas_calendar add constraint it_itas_calendar_done_state_values
    check (done_state in ('', 'ok', 'already', 'no_event', 'no_calendar', 'no_uid',
                          'skipped', 'refused', 'conflict', 'failed', 'uncertain'));

  -- 제목 머리 결과 낱말(P4: same · cs_named · title_form, P2: bad_name)
  alter table public.it_itas_calendar drop constraint if exists it_itas_calendar_title_state_values;
  alter table public.it_itas_calendar add constraint it_itas_calendar_title_state_values
    check (title_state in ('', 'ok', 'same', 'cs_named', 'title_form', 'bad_name', 'no_event', 'no_calendar', 'no_uid',
                           'skipped', 'refused', 'conflict', 'failed', 'uncertain'));

  -- 날짜 옮기기 결과 낱말(완료 낱말 + out_of_range — 오늘~+60일 밖)
  alter table public.it_itas_calendar drop constraint if exists it_itas_calendar_move_state_values;
  alter table public.it_itas_calendar add constraint it_itas_calendar_move_state_values
    check (move_state in ('', 'ok', 'already', 'no_event', 'no_calendar', 'no_uid',
                          'skipped', 'refused', 'conflict', 'failed', 'uncertain', 'out_of_range'));

  -- 완료 표시 'ok' 면 그때(done_at)를 같이
  alter table public.it_itas_calendar drop constraint if exists it_itas_calendar_done_ok_at;
  alter table public.it_itas_calendar add constraint it_itas_calendar_done_ok_at
    check (done_state <> 'ok' or done_at is not null);

  -- 옮기기 'ok' 면 옮긴 날짜·때를 같이
  alter table public.it_itas_calendar drop constraint if exists it_itas_calendar_move_ok_at;
  alter table public.it_itas_calendar add constraint it_itas_calendar_move_ok_at
    check (move_state <> 'ok' or (moved_to is not null and moved_at is not null));

  -- 우리 머리(P2·P8): 빈 값 또는 "이름 1~20자 + '-'" — 이름에 '-'·제어 글자(탭·줄바꿈) 없음, 이름 앞뒤 공백 없음
  alter table public.it_itas_calendar drop constraint if exists it_itas_calendar_title_prefix_form;
  alter table public.it_itas_calendar add constraint it_itas_calendar_title_prefix_form
    check (title_prefix = ''
           or title_prefix ~ '^[^-[:space:][:cntrl:]]([^-[:cntrl:]]{0,18}[^-[:space:][:cntrl:]])?-$');

  -- 옮긴 시각: 빈 값(종일·아직 안 옮김) 또는 옮긴 날짜가 있을 때 'HH:MM'
  alter table public.it_itas_calendar drop constraint if exists it_itas_calendar_moved_time_form;
  alter table public.it_itas_calendar add constraint it_itas_calendar_moved_time_form
    check (moved_time = ''
           or (moved_to is not null and moved_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'));

  -- 옮긴 날짜가 터무니없는 해가 아니게(앱은 오늘~+60일만 — C24. 여기는 잘못 친 해만 막음)
  alter table public.it_itas_calendar drop constraint if exists it_itas_calendar_moved_to_range;
  alter table public.it_itas_calendar add constraint it_itas_calendar_moved_to_range
    check (moved_to is null or (moved_to >= date '2020-01-01' and moved_to <= date '2100-01-01'));

  alter table public.it_itas_calendar drop constraint if exists it_itas_calendar_moved_by_len;
  alter table public.it_itas_calendar add constraint it_itas_calendar_moved_by_len
    check (char_length(moved_by) <= 20);

  -- 우리 코드만: 소문자·숫자·밑줄 40자(네이버 응답 글·오류 글이 못 들어오게)
  alter table public.it_itas_calendar drop constraint if exists it_itas_calendar_code_form;
  alter table public.it_itas_calendar add constraint it_itas_calendar_code_form
    check (char_length(code) <= 40 and code ~ '^[a-z0-9_]*$');

  -- 기록은 배열([…])만, 20개까지(넣기 전에 앱이 잘라야 함) + 전체 1만 자까지(제목·ICS 같은 큰 글이 실수로 들어가지 않게).
  -- case 로 순서를 정함(배열이 아니면 길이 함수를 부르기 전에 거절 — 오류 대신 23514).
  alter table public.it_itas_calendar drop constraint if exists it_itas_calendar_history_shape;
  alter table public.it_itas_calendar add constraint it_itas_calendar_history_shape
    check (case when jsonb_typeof(history) = 'array'
                then jsonb_array_length(history) <= 20 and char_length(history::text) <= 10000
                else false end);
end
$$;


-- ------------------------------------------------------------------
-- 색인 — 따로 만들지 않음. ticket_id 기본 열쇠가 색인을 겸함(상세 한 줄 읽기·잠금 update·처리 줄을 지울 때 연결이 이 표를 찾는 것 모두).
-- 목록·홈 숫자에 쓰지 않음(설계 §5 — 상자 하나만 읽음). 나중에 "손볼 것" 숫자가 필요하면 그때 부분 색인을 더함.
-- ------------------------------------------------------------------


-- ------------------------------------------------------------------
-- updated_at 자동 갱신 — 블록 A 와 같은 함수(맨 앞 확인에서 내용이 같은지 봤음 — 이 블록은 함수를 다시 만들지 않음)
-- ------------------------------------------------------------------
drop trigger if exists it_itas_calendar_set_updated_at on public.it_itas_calendar;
create trigger it_itas_calendar_set_updated_at
  before update on public.it_itas_calendar
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근(블록 A 와 같은 방식).
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated·service_role 권한을 자동으로 주므로 명시적으로 회수.)
-- 진짜 삭제 없음 → service_role 도 전부 거둔 뒤 select·insert·update 만 다시 줌(delete·truncate 없음). 시퀀스 없음.
-- ------------------------------------------------------------------
alter table public.it_itas_calendar enable row level security;

revoke all on table public.it_itas_calendar from anon, authenticated, service_role;
grant select, insert, update on table public.it_itas_calendar to service_role;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on table  public.it_itas_calendar              is 'ITAS — 네이버 IT 캘린더 그 접수 일정(UID firstoa-r-<CS 접수 id>)에 한 일의 결과·잠금(접수 하나 한 줄, lib/itas/calendar.ts 만 읽고 씀). 완료 표시·제목 앞 처리자 이름·날짜 옮기기. 제목·설명·캘린더 id 는 저장 안 함. 진짜 삭제 없음(서버 권한에 delete 없음)';
comment on column public.it_itas_calendar.uid          is '다룬 일정 UID firstoa-r-<CS 접수 id>(영문·숫자·하이픈 64자까지 — 검사). 빈 값 = 못 만듦(누적 시트 접수 등). -cs·두 번째 일정은 앱이 안 다룸';
comment on column public.it_itas_calendar.done_state   is '완료 표시 결과: 빈 값 · ok · already(이미 완료) · no_event · no_calendar · no_uid · skipped(스위치·시험 대상 아님) · refused · conflict · failed · uncertain(갔는지 모름)';
comment on column public.it_itas_calendar.done_at      is '완료 표시가 들어간 때 — done_state ok 면 꼭(검사). 완료 표시는 풀지 않음';
comment on column public.it_itas_calendar.title_state  is '제목 머리 결과: 빈 값 · ok · same(이미 그 이름) · cs_named(CS 가 담당자를 정함 — 안 씀) · title_form(그 밖 꼴) · bad_name · no_event · no_calendar · no_uid · skipped · refused · conflict · failed · uncertain';
comment on column public.it_itas_calendar.title_prefix is '우리가 붙여 지금 제목에 있다고 아는 머리 — 이스케이프 전 글자(예 홍길동-, 이름 1~20자 + ''-'' — 검사). PUT ok 일 때만 저장, 뗐으면 빈 값. 제목 원문은 저장 안 함';
comment on column public.it_itas_calendar.move_state   is '날짜 옮기기 결과: 완료 표시 낱말 + out_of_range(오늘~+60일 밖)';
comment on column public.it_itas_calendar.moved_to     is '마지막으로 옮기기에 성공한 날짜(한국) — move_state ok 면 꼭(검사). 실패한 시도는 안 바꿈';
comment on column public.it_itas_calendar.moved_time   is '그때 시각 HH:MM(화면 표시용) — 종일 일정·아직 안 옮김이면 빈 값';
comment on column public.it_itas_calendar.moved_by     is '옮긴 사람(20자) — 로그 금지';
comment on column public.it_itas_calendar.code         is '마지막 이유 코드(소문자·숫자·밑줄 40자) — 네이버·Supabase 오류 글은 넣지 않음. 화면 글은 코드로 만듦';
comment on column public.it_itas_calendar.started_at   is '잠금 — 비었거나 60초 지났을 때만 조건부로 잡음, 잡은 값이 같을 때만 결과를 쓰고 비움. updated_at 은 잠금 값 아님';
comment on column public.it_itas_calendar.attempted_at is '마지막으로 네이버를 부른 때';
comment on column public.it_itas_calendar.history      is '최근 20번 [{at, kind: done|title|move, state, code, by, to?, prefix?}] — 제목·설명·ICS 글 없음, 전체 1만 자까지(검사)';
comment on column public.it_itas_calendar.updated_at   is '트리거가 모든 update 에서 갱신 — 잠금·동시 수정 확인에 쓰지 않음(잠금은 started_at)';

notify pgrst, 'reload schema';
