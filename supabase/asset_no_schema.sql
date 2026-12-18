-- ==================================================================
-- 자산기번 발번(번호 뽑기) — 번호 줄 it_asset_no_series · 뽑은 기록 it_asset_no_issues (2026-12-18)
--   순서표 66번 = 이 파일 전체.
--
-- 목적(쉬운 말):
--   라벨에 붙이는 **자산기번을 카톡 붙여넣기 대신 앱이 줍니다** — 두 사람이 같은 순간에 눌러도 같은 번호가
--   두 번 나가지 않게, 그리고 **쓰면 안 되는 번호대는 저절로 건너뛰게**.
--     · `it_asset_no_series`  = **번호 줄**. 사람이 말하는 "1번"(slot_no) 하나 = 한 줄.
--       쓸 수 있는 구간(range_start~range_end) · 건너뛸 구간(blocks) · 마지막으로 쓴 번호(last_no)를 사람이 넣습니다.
--     · `it_asset_no_issues`  = **뽑은 기록**. 한 번 뽑기 = 한 줄(토막까지 pieces 에).
--   번호 글자는 접두 + 0으로 채운 번호(보기: 접두 'A' · 자리수 4 → A0001). **실제 접두·번호대·거래처 이름은 이 파일에 없습니다**
--   — 전부 사람이 화면에서 넣는 값입니다(설계 D7: 금지 번호대를 코드·SQL 에 박지 않음).
--
--   중복이 안 나오는 까닭 = 울타리 셋(설계 §2-2). 셋 다 이 파일에 있습니다.
--     ① 줄의 rev 조건부 update — 두 요청이 같은 "마지막 번호"를 보고 둘 다 올리는 것을 Postgres 가 한쪽만 통과시킴
--     ② 유일 색인 it_asset_no_issues_start_uq (series_id, start_no) — ①이 어떤 이유로든 뚫려도 같은 시작 번호 두 줄은 23505
--     ③ 유일 색인 it_asset_no_issues_request_uq (request_id) — 같은 요청이 두 번 들어오는 것(더블클릭·창구 재시도)
--
-- 설계: docs/tasks/2026-12-18-asset-number-issue.md §4-1(표) · 결정 D1~D5(중복 막기) · D6~D12(번호 구간) ·
--       D13~D15(되돌리기 없음·고친 기록) · D16(이 파일) · D21(창구 허용 줄).
--
-- !! 설계 표와 **일부러 다르게** 한 두 가지(까닭을 적어 둡니다) !!
--   (1) 번호 칸(range_start·range_end·last_no·start_no·end_no)은 integer 가 아니라 **bigint** 입니다.
--       자리수(digits)를 10 까지 쓸 수 있는데 10자리 최대값 9,999,999,999 는 integer(최대 2,147,483,647)에 안 들어갑니다.
--       설계가 정한 "자리수 1~10"을 그대로 두려고 칸 종류를 넓혔습니다(앱에서는 그대로 숫자 — 2^53 보다 훨씬 작음).
--   (2) 뽑은 기록에 **updated_at 한 칸 + 트리거**를 더했습니다(설계 표에는 created_at 만).
--       이 표는 한 줄의 상태가 바뀝니다(issuing → done · 카톡 차지) — 다른 대장(반출·입고·ITAS·자산번호 바꾸기)과 같게
--       "마지막으로 바뀐 때"를 남깁니다. 앱이 안 적어도 트리거가 넣습니다.
--
-- 누가 읽고 쓰나: **lib/assetNo/store.ts 한 곳**(server-only — 개발실이 만듦).
--   뽑기는 그 위의 **lib/assetNo/issue.ts issueAssetNumbers 한 길**만 씁니다(화면·창구 둘 다 이것).
--   다른 파일에서 이 두 표를 직접 읽거나 쓰지 마세요. 화면(브라우저)은 이 표를 직접 못 봅니다(아래 보안).
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다.
--    그룹웨어·영업웹·CS 앱·복합기 백오피스·카톡 메신저 쪽 Supabase 에서 실행하지 마세요. !!
--
-- 실행 방법: SQL Editor → New query 에 이 파일 전체를 붙여넣고 Run, 한 번.
--
-- 실행 전에도 앱이 그대로 도나요: **네.** 이 표를 아는 코드는 자산기번 발번 화면(/asset-no)뿐입니다.
--   표가 없으면(42P01 / PGRST205 일 때만) 그 화면이 "SQL 66번 먼저" 띠를 보이고 줄 만들기·번호 뽑기를 막습니다.
--   그 밖의 Supabase 오류(권한·연결)는 "표 없음"으로 보지 않습니다.
--   IT 재고 리스트·입고·반출·실재고 조사·출고 준비·오버홀·ITAS·영업웹 창구는 **전부 그대로**입니다.
--
-- 먼저 있어야 하는 것: **없음.** 다른 표를 가리키는 연결(FK)이 없습니다(두 표끼리만 이어집니다).
--   updated_at 함수 public.set_updated_at() 은 이 파일이 같은 내용으로 다시 만듭니다(supabase/schema.sql 의 것과 글자까지 같음).
--
-- !! 기존 표는 한 글자도 건드리지 않습니다 !! — 이 파일에는 it_assets·it_stock_assets·it_receiving_log·asset_movements·
--    it_asset_id_changes 등 다른 표를 고치는 문장이 없습니다. 새 표 둘만 만듭니다.
--    **구글시트는 읽지도 쓰지도 않습니다**(설계 D17 — 사용자 결정 12-18 "시트 연동 끊어").
--
-- 여러 번 실행해도 안전합니다: create table if not exists / create index if not exists / create unique index if not exists /
--   drop trigger if exists → create trigger / create or replace function /
--   검사(check)는 같은 이름으로 지우고 바로 다시 만듦(DO 블록 하나 = 한 트랜잭션).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 검사·트리거를 같은 이름으로 지우고 바로 다시 만드는
--   줄과 아래 되돌리기 예시 글자 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
--   맨 앞 확인에서 **아무것도 바꾸기 전에** 쉬운 말로 멈추는 경우: 이름이 표가 아닌 것(뷰 등)으로 있음 ·
--   표가 이미 다른 모양으로 있음 · 색인 이름이 다른 것에 쓰여 있음 · **유일 색인 셋이 중복을 막는 모양이 아님**.
-- 데이터를 바꾸는 문장 없음(insert·update·delete 없음). 번호 줄 13개는 사람이 화면에서 넣습니다(설계 §11).
--
-- 보안: 다른 it_* 대장과 같은 모델 — **RLS 켜고 정책은 만들지 않음** + anon·authenticated 권한 회수
--       → 서버(관리자 키, service_role)로만 접근. 브라우저가 직접 읽는 길은 없습니다.
--   service_role 에도 **select·insert·update 만** 적습니다 — 진짜 삭제 없음(설계 D5·D13: 줄은 쉼(active=false),
--   뽑은 기록은 지우지 않고 '안 씀' 표시도 만들지 않음).
--   (Supabase 기본 권한이 남아 있어 관리 화면 Table Editor 에서는 사람이 지울 수 있습니다 — 그러지 마세요.)
--   민감한 값: label(쓰임)에 **거래처 이름**이 섞일 수 있고 by_name·updated_by·kakao_confirmed_by 는 **사람 이름**입니다
--     → **DB·화면·카톡 글에만**. 저장소(코드·SQL 파일·설계 글)·서버 로그·오류 문구·**창구 응답**에 넣지 마세요(설계 §7).
--     23505·23514 오류의 details 에는 줄 값이 통째로 들어 있으니 그대로 싣지 말 것(Supabase 오류는 **code 만**).
--   이름(by_name)은 **본인 확인이 아닙니다** — 권한 판단에 쓰지 마세요.
--   열쇠가 uuid 라 번호(identity) 시퀀스가 없어 시퀀스 권한 회수는 필요 없습니다.
--
-- 앱이 지킬 것(이 파일이 막지 못하는 코드 쪽 약속 — lib/assetNo/issue.ts · store.ts):
--   1) **뽑는 차례는 셋**(설계 §2-1·D2):
--      ① 기록 줄 먼저 넣어 차지 — state 'issuing' · 번호 칸은 아직 비움 · request_id 로 같은 요청 두 번 막기
--         (23505 = 이미 들어온 요청 → **첫 결과를 그대로 돌려줌**, 번호를 새로 뽑지 않음)
--      ② 줄의 마지막 번호 조건부 올리기 — update ... set last_no = 계산한 끝번호, rev = 읽은rev + 1
--         where id = 그 줄 and rev = 읽은rev and active. **1줄 바뀜 = 내가 이김 / 0줄 = 남이 먼저**
--      ③ 기록 마치기 — start_no·end_no·pieces·state 'done'
--      ②가 실패하면 번호가 **하나도 안 나갑니다**(기록 'failed', 줄의 last_no 그대로).
--   2) ②가 부딪히면 **최대 2번 더**(50·150ms) 다시 읽고 다시 — 그래도 지면 거절(설계 D3). 카톡·시트 쪽 자동 재시도 0 규칙은 그대로.
--   3) **번호 계산은 순수 함수 한 곳** lib/assetNo/ranges.ts — 구간 − 건너뛸 구간(blocks) → 쓸 수 있는 토막.
--      화면·서버·창구가 같은 함수를 써야 "화면엔 A2000, 실제론 A1000" 같은 어긋남이 안 생깁니다(설계 D8).
--      **이 파일(DB)은 blocks·pieces 의 모양만 봅니다** — "구간 안인지·서로 겹치는지·다른 줄과 겹치는지"는 앱이 봅니다(D11).
--   4) **요청 개수를 다 못 채우면 한 개도 안 뽑음**(D10) · 토막은 5개까지(D9) · 한 번에 500개까지(설계 Q4).
--   5) **되돌리기 없음**(D13). 마지막 번호 고치기는 kind 'adjust' **새 줄 하나**로 남깁니다(옛 값 → 새 값 + 이유 + 이름).
--      내리기는 그 줄에서 앱으로 한 번도 안 뽑았을 때만(D14 — 화면·서버 몫, DB 는 안 봄).
--   6) 'issuing' 인 채 90초가 지난 줄은 **화면이 "확인 필요"로 보여 주기만** 합니다 — 번호는 이미 나갔고
--      다음 사람의 뽑기를 **막지 않습니다**(줄 차지는 rev 로 하지, 이 줄로 하지 않습니다). 저절로 state 를 바꾸지 마세요.
--   7) 문자열 칸에 null 을 보내면 23502. 길이·꼴(아래 검사)을 넘으면 23514 → 넣기 전에 앱이 먼저 검사.
--   8) 창구(ⓑ)는 **allow_api = true 인 줄에서만**(D21 — 상대 앱 실수로 IT 줄이 말라붙지 않게). DB 는 이 칸을 보지 않습니다.
--   9) 접두(prefix)·요청 열쇠(request_id)는 앱이 **앞뒤 공백을 떼고** 넣습니다(접두는 대문자로 — 줄끼리 겹침 검사와
--      번호 글자가 어긋나지 않게). DB 는 길이·공백만 봅니다.
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 정말 지워야 할 때 팀장과 확인하고 sql-review 를 거친 뒤 한 번만.
--   !! 지우면 "어느 줄에서 누가 언제 어떤 번호를 뽑았나"가 영구히 사라집니다. 라벨은 이미 나가 있으므로
--      **다시 만들면 마지막 번호를 모른 채 처음부터 넣어야 하고, 그날 중복이 납니다.**
--      먼저 Table Editor 에서 CSV 로 내보내 두세요(이름·쓰임이 들어 있으니 다 쓴 뒤 지우세요). !!
--   drop table if exists public.it_asset_no_issues;   -- 기록부터(번호 줄을 가리킴 — on delete restrict)
--   drop table if exists public.it_asset_no_series;
--   notify pgrst, 'reload schema';
--   (public.set_updated_at() 함수는 다른 표 20여 개가 같이 쓰므로 지우지 않습니다.)
--
-- "확인 필요"(마치지 못한 줄)를 셀 때 — **읽기만 하는 예시**(값 없이 건수·시각만):
--   select count(*), min(created_at) from public.it_asset_no_issues
--    where state = 'issuing' and created_at < now() - interval '90 seconds';
--   !! 이 줄들의 state 를 SQL 로 바꾸지 마세요 — 번호가 나갔는지 아닌지는 줄의 last_no 와 견줘 **사람이** 봅니다. !!
-- ==================================================================


-- ------------------------------------------------------------------
-- 먼저 확인 — 아무것도 바꾸기 전에(읽기만). 같은 이름이 이미 다른 모양으로 있으면 쉬운 말로 멈춤
--   (가) 이름이 표가 아닌 것(뷰 등)으로 있으면
--   (나) 표가 이미 있으면 칸 이름·종류(create table if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뜀)
--   (다) 쓰려는 색인 이름이 다른 것에 쓰여 있으면
--   (라) **유일 색인 셋**이 이미 있으면 그 모양까지 — 중복을 막는 마지막 울타리라 조용히 안 걸리면 안 됨
--        (create unique index if not exists 도 같은 이름이 있으면 모양을 안 보고 건너뜀)
-- ------------------------------------------------------------------
do $$
declare
  bad text;
  rk  "char";
  r   record;
begin
  -- (가)
  for r in select * from (values ('it_asset_no_series'), ('it_asset_no_issues')) as v(tbl)
  loop
    select c.relkind into rk from pg_class c where c.oid = to_regclass('public.' || r.tbl);
    if rk is not null and rk not in ('r', 'p') then
      raise exception '% 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', r.tbl;
    end if;
  end loop;

  -- (나) 칸 이름·종류(이미 있는 표만 봄)
  select string_agg(w.tbl || '.' || w.col
           || coalesce(' (지금: ' || format_type(a.atttypid, a.atttypmod) || ')', ' (칸 없음)'),
           ', ' order by w.tbl, w.ord)
    into bad
    from (values
      ('it_asset_no_series',  1, 'id',                 'uuid'),
      ('it_asset_no_series',  2, 'slot_no',            'integer'),
      ('it_asset_no_series',  3, 'prefix',             'text'),
      ('it_asset_no_series',  4, 'digits',             'integer'),
      ('it_asset_no_series',  5, 'range_start',        'bigint'),
      ('it_asset_no_series',  6, 'range_end',          'bigint'),
      ('it_asset_no_series',  7, 'blocks',             'jsonb'),
      ('it_asset_no_series',  8, 'last_no',            'bigint'),
      ('it_asset_no_series',  9, 'label',              'text'),
      ('it_asset_no_series', 10, 'owner_team',         'text'),
      ('it_asset_no_series', 11, 'allow_api',          'boolean'),
      ('it_asset_no_series', 12, 'active',             'boolean'),
      ('it_asset_no_series', 13, 'rev',                'integer'),
      ('it_asset_no_series', 14, 'updated_by',         'text'),
      ('it_asset_no_series', 15, 'created_at',         'timestamp with time zone'),
      ('it_asset_no_series', 16, 'updated_at',         'timestamp with time zone'),
      ('it_asset_no_issues',  1, 'id',                 'uuid'),
      ('it_asset_no_issues',  2, 'series_id',          'uuid'),
      ('it_asset_no_issues',  3, 'slot_no',            'integer'),
      ('it_asset_no_issues',  4, 'prefix',             'text'),
      ('it_asset_no_issues',  5, 'digits',             'integer'),
      ('it_asset_no_issues',  6, 'kind',               'text'),
      ('it_asset_no_issues',  7, 'state',              'text'),
      ('it_asset_no_issues',  8, 'start_no',           'bigint'),
      ('it_asset_no_issues',  9, 'end_no',             'bigint'),
      ('it_asset_no_issues', 10, 'pieces',             'jsonb'),
      ('it_asset_no_issues', 11, 'count',              'integer'),
      ('it_asset_no_issues', 12, 'by_name',            'text'),
      ('it_asset_no_issues', 13, 'purpose',            'text'),
      ('it_asset_no_issues', 14, 'source',             'text'),
      ('it_asset_no_issues', 15, 'source_team',        'text'),
      ('it_asset_no_issues', 16, 'request_id',         'text'),
      ('it_asset_no_issues', 17, 'message',            'text'),
      ('it_asset_no_issues', 18, 'kakao_sent_at',      'timestamp with time zone'),
      ('it_asset_no_issues', 19, 'kakao_error',        'text'),
      ('it_asset_no_issues', 20, 'kakao_confirmed_at', 'timestamp with time zone'),
      ('it_asset_no_issues', 21, 'kakao_confirmed_by', 'text'),
      ('it_asset_no_issues', 22, 'created_at',         'timestamp with time zone'),
      ('it_asset_no_issues', 23, 'updated_at',         'timestamp with time zone')
    ) as w(tbl, ord, col, typ)
    left join pg_attribute a
      on a.attrelid = to_regclass('public.' || w.tbl)
     and a.attname = w.col and a.attnum > 0 and not a.attisdropped
   where to_regclass('public.' || w.tbl) is not null
     and (a.attname is null or format_type(a.atttypid, a.atttypmod) <> w.typ);

  if bad is not null then
    raise exception '자산기번 표가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;

  -- (다) 색인 이름이 다른 표에 쓰여 있으면(표가 아직 없는데 이 이름이 있으면 남의 것)
  for r in
    select * from (values
      ('it_asset_no_series_slot_uq',           'it_asset_no_series'),
      ('it_asset_no_issues_start_uq',          'it_asset_no_issues'),
      ('it_asset_no_issues_request_uq',        'it_asset_no_issues'),
      ('it_asset_no_issues_series_created_idx','it_asset_no_issues'),
      ('it_asset_no_issues_created_idx',       'it_asset_no_issues')
    ) as v(idx, tbl)
  loop
    if to_regclass('public.' || r.idx) is not null
       and (to_regclass('public.' || r.tbl) is null
            or not exists (select 1 from pg_index i
                            where i.indexrelid = to_regclass('public.' || r.idx)
                              and i.indrelid   = to_regclass('public.' || r.tbl))) then
      raise exception '% 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', r.idx;
    end if;
  end loop;

  -- (라-1) 줄 번호는 하나뿐 — 고유 · 칸 slot_no · 조건 없음
  if to_regclass('public.it_asset_no_series_slot_uq') is not null
     and not exists (
       select 1 from pg_index i
        where i.indexrelid = to_regclass('public.it_asset_no_series_slot_uq')
          and i.indisunique and i.indisvalid and i.indisready
          and i.indnatts = 1 and i.indexprs is null and i.indpred is null
          and i.indkey[0] = (select a.attnum from pg_attribute a
                              where a.attrelid = i.indrelid and a.attname = 'slot_no' and not a.attisdropped)) then
    raise exception '줄 번호 유일 색인(it_asset_no_series_slot_uq)이 "slot_no 하나뿐" 모양이 아니에요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (라-2) 같은 줄에서 같은 시작 번호 두 번 금지 — 고유 · 칸 series_id, start_no · 조건 kind='issue' and start_no is not null
  if to_regclass('public.it_asset_no_issues_start_uq') is not null
     and not exists (
       select 1 from pg_index i
        where i.indexrelid = to_regclass('public.it_asset_no_issues_start_uq')
          and i.indisunique and i.indisvalid and i.indisready
          and i.indnatts = 2 and i.indexprs is null
          and i.indkey[0] = (select a.attnum from pg_attribute a
                              where a.attrelid = i.indrelid and a.attname = 'series_id' and not a.attisdropped)
          and i.indkey[1] = (select a.attnum from pg_attribute a
                              where a.attrelid = i.indrelid and a.attname = 'start_no' and not a.attisdropped)
          and regexp_replace(lower(coalesce(pg_get_expr(i.indpred, i.indrelid), '')), '[[:space:]()]', '', 'g')
              = 'kind=''issue''::textandstart_noisnotnull') then
    raise exception '중복 막는 유일 색인(it_asset_no_issues_start_uq)이 "줄마다 시작 번호 하나" 모양이 아니에요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (라-3) 같은 요청 두 번 금지 — 고유 · 칸 request_id · 조건 request_id <> ''
  if to_regclass('public.it_asset_no_issues_request_uq') is not null
     and not exists (
       select 1 from pg_index i
        where i.indexrelid = to_regclass('public.it_asset_no_issues_request_uq')
          and i.indisunique and i.indisvalid and i.indisready
          and i.indnatts = 1 and i.indexprs is null
          and i.indkey[0] = (select a.attnum from pg_attribute a
                              where a.attrelid = i.indrelid and a.attname = 'request_id' and not a.attisdropped)
          and regexp_replace(lower(coalesce(pg_get_expr(i.indpred, i.indrelid), '')), '[[:space:]()]', '', 'g')
              = 'request_id<>''''::text') then
    raise exception '같은 요청 막는 유일 색인(it_asset_no_issues_request_uq)이 "빈 것 빼고 request_id 하나" 모양이 아니에요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;
end
$$;


-- ------------------------------------------------------------------
-- ① 번호 줄 — 사람이 말하는 "1번" 하나 = 한 줄(13줄쯤). lib/assetNo/store.ts 만 읽고 씀. 진짜 삭제 없음(쉼 = active false).
--   줄의 일생: 사람이 만듦(구간·건너뛸 구간·마지막 번호) → 뽑을 때마다 last_no 가 올라감(rev 조건부 update)
--             → 다 쓰면 새 구간을 받아 range_end 를 늘리거나 새 줄.
--   **번호대 값은 여기(DB)에만 있습니다** — 코드·SQL·설계 글에는 보기(A0001)뿐입니다.
-- ------------------------------------------------------------------
create table if not exists public.it_asset_no_series (
  id           uuid not null default gen_random_uuid()
               constraint it_asset_no_series_pkey primary key,

  slot_no      integer not null,                     -- 사람이 말하는 "1번"(1~999) — **화면 차례가 아니라 저장된 값**(설계 D4). 유일(아래 색인)
  prefix       text not null default '',             -- 접두 글자(0~8자, 공백 없음). 보기: 'A' → A0001. 앱이 대문자로 만들어 넣음
  digits       integer not null,                     -- 0으로 채울 자리수(1~10). 보기: 4 → 0001

  range_start  bigint not null,                      -- 쓸 수 있는 구간 시작(0 이상)
  range_end    bigint not null,                      -- 쓸 수 있는 구간 끝(시작 이상 · 10^digits 미만). **비울 수 없음**(설계 Q7 — 끝이 없으면 옆 줄 번호를 먹음)
  blocks       jsonb not null default '[]'::jsonb,   -- 건너뛸 구간 [{"from":n,"to":m}, …] 0~10개(설계 D7). 쓰면 안 되는 번호대 — 앱이 건너뜀

  last_no      bigint,                               -- 마지막으로 쓴 번호. **null = 아직 하나도 안 뽑음**

  label        text not null default '',             -- 쓰임(60자) — **거래처 이름이 섞일 수 있음**. 로그·창구 응답 금지
  owner_team   text not null default '',             -- 쓰는 부서(20자)
  allow_api    boolean not null default false,       -- 창구(다른 부서 앱)로 뽑을 수 있는 줄인가(설계 D21 — 기본 꺼짐)
  active       boolean not null default true,        -- false = 쉼(진짜 삭제 없음 — 설계 D5)

  rev          integer not null default 0,           -- **동시 뽑기 울타리 ①** — 뽑기·고치기 둘 다 "내가 읽은 rev 일 때만" update 하고 +1
  updated_by   text not null default '',             -- 마지막으로 고친 사람(20자) — **본인 확인 아님. 권한 판단에 쓰지 말 것**

  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()    -- 트리거가 모든 update 에서 갱신(뽑기로 last_no 가 올라갈 때도)
);


-- ------------------------------------------------------------------
-- ② 뽑은 기록 — 한 번 뽑기 = 한 줄. 되돌리기 없음·'안 씀' 표시 없음(설계 D13).
--   줄의 일생: insert(state 'issuing' = 요청 차지, 번호는 아직 없음) → 줄의 last_no 조건부 올리기
--             → id 로 update(start_no·end_no·pieces·state 'done'). 줄의 last_no 를 못 올리면 'failed'(번호 안 나감).
--   마지막 번호를 사람이 고친 것도 여기에 kind 'adjust' 한 줄로 남깁니다(옛 값 start_no → 새 값 end_no + 이유 purpose + 이름).
--     adjust 는 내려갈 수도 있어(첫날 오타 — 설계 D14) 아래 "끝 ≥ 시작 + 개수 − 1" 검사를 kind 'issue' 에만 겁니다.
-- ------------------------------------------------------------------
create table if not exists public.it_asset_no_issues (
  id                 uuid not null default gen_random_uuid()
                     constraint it_asset_no_issues_pkey primary key,

  -- 어느 줄에서 — **on delete restrict**: 뽑은 기록이 있는 줄은 지울 수 없음(줄은 쉼으로 둠)
  series_id          uuid not null
                     constraint it_asset_no_issues_series_id_fkey
                     references public.it_asset_no_series (id) on delete restrict,

  -- 그때 줄 값의 사본(줄을 고쳐도 기록은 그때 모습 — 번호 글자를 다시 만들 수 있게)
  slot_no            integer not null,
  prefix             text not null default '',
  digits             integer not null,

  kind               text not null default 'issue',      -- issue(뽑기) · adjust(마지막 번호 고침 — 설계 D15)
  state              text not null default 'issuing',    -- issuing(차지 — 번호 아직 없음) · done · failed

  start_no           bigint,                             -- 첫 토막 시작(adjust 면 옛 마지막 번호 — null = 아직 하나도 안 뽑았던 줄)
  end_no             bigint,                             -- 마지막 토막 끝(adjust 면 새 마지막 번호)
  -- 토막 목록 [{"from":n,"to":m}, …] — 건너뛸 구간을 가로지르면 나뉨(설계 D9, 1~5개). 끝난 뽑기만 1개 이상
  pieces             jsonb not null default '[]'::jsonb,
  -- 실제 개수(issue 1~500 / adjust 0). 'count' 는 함수 이름과 같지만 칸 이름으로 써도 됩니다(예약어 아님)
  count              integer not null,

  by_name            text not null,                      -- 요청자(1~20자, **빈 것 거절** — 설계 §4-1). 본인 확인 아님
  purpose            text not null default '',           -- 무엇에 쓰려고(60자, 선택) · adjust 면 고친 이유
  source             text not null default 'web',        -- web(우리 화면) · api(창구)
  source_team        text not null default '',           -- 창구로 들어왔을 때 그쪽이 적은 부서 이름(20자)
  -- **같은 요청 두 번 막기 울타리 ③**(40자, 공백 없음). 빈 글자면 색인에서 빠짐 — 화면은 비워도 되고 창구는 필수(설계 §7)
  request_id         text not null default '',

  message            text not null default '',           -- 카톡 글 전문(서버가 DB 값으로 만듦 — 🔁 다시 보내기는 이 값 그대로)
  -- 카톡(outbox) 넣음. 비었을 때만 조건부 update 로 먼저 차지 → 확실한 거절이면
  -- DB 가 준 문자열 그대로 비교해 내가 차지한 값일 때만 null 로 되돌림. 차지 뒤엔 다시 안 씀.
  kakao_sent_at      timestamptz,
  kakao_error        text not null default '',           -- 우리 코드만(소문자·숫자·밑줄 40자) — 글·방 이름·outbox 오류 글 금지
  kakao_confirmed_at timestamptz,                        -- "갔는지 모름"을 사람이 [확인함](보낸 줄에만 — 검사)
  kakao_confirmed_by text not null default '',           -- (20자)

  created_at         timestamptz not null default now(), -- 차지한 때(90초 넘은 issuing = 화면 "확인 필요")
  updated_at         timestamptz not null default now()  -- 트리거가 모든 update 에서 갱신(마친 때·카톡 차지)
);


-- ------------------------------------------------------------------
-- 검사 — 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션 → 중간에 멈추면 이 블록이 만든 검사도 전부 원래대로).
-- 글자 수는 char_length(한글 한 글자 = 1) — 앱(JS .length)과 같은 셈.
-- **DB 는 모양만 봅니다.** "건너뛸 구간이 쓸 수 있는 구간 안인지 · 서로 겹치는지 · 다른 줄과 겹치는지(설계 D11) ·
--   마지막 번호가 쓸 수 있는 자리인지"는 앱(lib/assetNo/ranges.ts checkSeries·overlapsOthers)이 봅니다.
-- ------------------------------------------------------------------
do $$
declare
  r record;
begin
  -- 검사 이름이 검사 아닌 것(열쇠·연결)으로 쓰였으면 멈춤(아래 drop constraint if exists 가 그것을 지우지 않게)
  for r in
    select * from (values
      ('it_asset_no_series', 'it_asset_no_series_slot_range'),
      ('it_asset_no_series', 'it_asset_no_series_prefix_form'),
      ('it_asset_no_series', 'it_asset_no_series_digits_range'),
      ('it_asset_no_series', 'it_asset_no_series_range_shape'),
      ('it_asset_no_series', 'it_asset_no_series_last_no_range'),
      ('it_asset_no_series', 'it_asset_no_series_blocks_shape'),
      ('it_asset_no_series', 'it_asset_no_series_lengths'),
      ('it_asset_no_series', 'it_asset_no_series_rev_range'),
      ('it_asset_no_issues', 'it_asset_no_issues_kind_values'),
      ('it_asset_no_issues', 'it_asset_no_issues_state_values'),
      ('it_asset_no_issues', 'it_asset_no_issues_source_values'),
      ('it_asset_no_issues', 'it_asset_no_issues_slot_range'),
      ('it_asset_no_issues', 'it_asset_no_issues_prefix_form'),
      ('it_asset_no_issues', 'it_asset_no_issues_no_range'),
      ('it_asset_no_issues', 'it_asset_no_issues_pieces_shape'),
      ('it_asset_no_issues', 'it_asset_no_issues_count_range'),
      ('it_asset_no_issues', 'it_asset_no_issues_done_shape'),
      ('it_asset_no_issues', 'it_asset_no_issues_by_name_len'),
      ('it_asset_no_issues', 'it_asset_no_issues_lengths'),
      ('it_asset_no_issues', 'it_asset_no_issues_request_form'),
      ('it_asset_no_issues', 'it_asset_no_issues_kakao_error_form'),
      ('it_asset_no_issues', 'it_asset_no_issues_confirm_has_sent')
    ) as v(tbl, con)
  loop
    if exists (select 1 from pg_constraint k
                where k.conrelid = to_regclass('public.' || r.tbl)
                  and k.conname = r.con and k.contype <> 'c') then
      raise exception '% 에 % 라는 다른 제약(열쇠·연결 등)이 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', r.tbl, r.con;
    end if;
  end loop;

  -- ① 번호 줄 ---------------------------------------------------------
  -- 사람이 말하는 "1번"(설계 D4). 유일은 아래 색인 it_asset_no_series_slot_uq
  alter table public.it_asset_no_series drop constraint if exists it_asset_no_series_slot_range;
  alter table public.it_asset_no_series add constraint it_asset_no_series_slot_range
    check (slot_no between 1 and 999);

  -- 접두: 0~8자 · 앞뒤 공백 없음 · 공백 한 글자도 없음(겹침 검사와 번호 글자가 어긋나지 않게)
  alter table public.it_asset_no_series drop constraint if exists it_asset_no_series_prefix_form;
  alter table public.it_asset_no_series add constraint it_asset_no_series_prefix_form
    check (char_length(prefix) <= 8 and prefix = btrim(prefix) and prefix !~ '[[:space:]]');

  alter table public.it_asset_no_series drop constraint if exists it_asset_no_series_digits_range;
  alter table public.it_asset_no_series add constraint it_asset_no_series_digits_range
    check (digits between 1 and 10);

  -- 쓸 수 있는 구간: 0 ≤ 시작 ≤ 끝 < 10^자리수 (끝을 비울 수 없는 것은 not null 이 막음 — 설계 Q7)
  alter table public.it_asset_no_series drop constraint if exists it_asset_no_series_range_shape;
  alter table public.it_asset_no_series add constraint it_asset_no_series_range_shape
    check (range_start >= 0 and range_start <= range_end
           and range_end < power(10::numeric, digits));

  -- 마지막으로 쓴 번호도 같은 자리수 안(null = 아직 하나도 안 뽑음)
  alter table public.it_asset_no_series drop constraint if exists it_asset_no_series_last_no_range;
  alter table public.it_asset_no_series add constraint it_asset_no_series_last_no_range
    check (last_no is null or (last_no >= 0 and last_no < power(10::numeric, digits)));

  -- 건너뛸 구간: 배열 · 0~10개 · 각 칸이 {"from":정수,"to":정수} 뿐이고 from ≤ to (설계 §4-1 "모양만")
  --   · 앞의 정규식이 "열쇠 둘·0 이상 정수·소수점/지수/글자 없음"까지 한 번에 봅니다
  --     (jsonb 는 열쇠를 길이순으로 정렬해 보통 "to" 가 먼저 적히므로 두 차례를 다 받아 둡니다)
  --   · 뒤의 jsonb_path 는 from ≤ to 인 칸만 세어 전체 칸 수와 같은지 봅니다(하나라도 어긋나면 거절 — 막는 쪽)
  --   · case 로 순서를 정함: 배열이 아니면 길이를 세기 전에 거절(오류 대신 23514)
  alter table public.it_asset_no_series drop constraint if exists it_asset_no_series_blocks_shape;
  alter table public.it_asset_no_series add constraint it_asset_no_series_blocks_shape
    check (
      case when jsonb_typeof(blocks) = 'array' then
        jsonb_array_length(blocks) <= 10
        and char_length(blocks::text) <= 1000
        and blocks::text ~
            ('^\[ *(\{ *"(to|from)" *: *[0-9]+ *, *"(to|from)" *: *[0-9]+ *\}'
             || '( *, *\{ *"(to|from)" *: *[0-9]+ *, *"(to|from)" *: *[0-9]+ *\})*)? *\]$')
        and jsonb_array_length(jsonb_path_query_array(blocks, 'lax $[*] ? (@.to >= @.from)'))
            = jsonb_array_length(blocks)
      else false end
    );

  -- 길이만 봅니다(꼴은 안 봄). label 에는 거래처 이름이 섞일 수 있음 — 로그·창구 응답 금지
  alter table public.it_asset_no_series drop constraint if exists it_asset_no_series_lengths;
  alter table public.it_asset_no_series add constraint it_asset_no_series_lengths
    check (char_length(label) <= 60
           and char_length(owner_team) <= 20
           and char_length(updated_by) <= 20);

  alter table public.it_asset_no_series drop constraint if exists it_asset_no_series_rev_range;
  alter table public.it_asset_no_series add constraint it_asset_no_series_rev_range
    check (rev >= 0);

  -- ② 뽑은 기록 -------------------------------------------------------
  alter table public.it_asset_no_issues drop constraint if exists it_asset_no_issues_kind_values;
  alter table public.it_asset_no_issues add constraint it_asset_no_issues_kind_values
    check (kind in ('issue', 'adjust'));

  alter table public.it_asset_no_issues drop constraint if exists it_asset_no_issues_state_values;
  alter table public.it_asset_no_issues add constraint it_asset_no_issues_state_values
    check (state in ('issuing', 'done', 'failed'));

  alter table public.it_asset_no_issues drop constraint if exists it_asset_no_issues_source_values;
  alter table public.it_asset_no_issues add constraint it_asset_no_issues_source_values
    check (source in ('web', 'api'));

  -- 그때 줄 값의 사본도 줄과 같은 테두리 안
  alter table public.it_asset_no_issues drop constraint if exists it_asset_no_issues_slot_range;
  alter table public.it_asset_no_issues add constraint it_asset_no_issues_slot_range
    check (slot_no between 1 and 999 and digits between 1 and 10);

  alter table public.it_asset_no_issues drop constraint if exists it_asset_no_issues_prefix_form;
  alter table public.it_asset_no_issues add constraint it_asset_no_issues_prefix_form
    check (char_length(prefix) <= 8 and prefix = btrim(prefix) and prefix !~ '[[:space:]]');

  -- 번호가 적혀 있으면 0 … 10^자리수 − 1 (차지만 한 줄·실패한 줄은 둘 다 null)
  alter table public.it_asset_no_issues drop constraint if exists it_asset_no_issues_no_range;
  alter table public.it_asset_no_issues add constraint it_asset_no_issues_no_range
    check ((start_no is null or (start_no >= 0 and start_no < power(10::numeric, digits)))
           and (end_no is null or (end_no >= 0 and end_no < power(10::numeric, digits))));

  -- 토막 목록: 배열 · 0~5개(설계 D9) · 모양은 건너뛸 구간과 같은 규칙. 끝난 뽑기의 "1개 이상"은 아래 done_shape
  alter table public.it_asset_no_issues drop constraint if exists it_asset_no_issues_pieces_shape;
  alter table public.it_asset_no_issues add constraint it_asset_no_issues_pieces_shape
    check (
      case when jsonb_typeof(pieces) = 'array' then
        jsonb_array_length(pieces) <= 5
        and char_length(pieces::text) <= 600
        and pieces::text ~
            ('^\[ *(\{ *"(to|from)" *: *[0-9]+ *, *"(to|from)" *: *[0-9]+ *\}'
             || '( *, *\{ *"(to|from)" *: *[0-9]+ *, *"(to|from)" *: *[0-9]+ *\})*)? *\]$')
        and jsonb_array_length(jsonb_path_query_array(pieces, 'lax $[*] ? (@.to >= @.from)'))
            = jsonb_array_length(pieces)
      else false end
    );

  -- 개수: 뽑기는 1~500(설계 Q4) · 마지막 번호 고치기(adjust)는 0
  alter table public.it_asset_no_issues drop constraint if exists it_asset_no_issues_count_range;
  alter table public.it_asset_no_issues add constraint it_asset_no_issues_count_range
    check ((kind = 'issue' and count between 1 and 500)
           or (kind = 'adjust' and count = 0));

  -- 끝난 뽑기는 범위·토막이 있어야 함.
  --   **끝 번호 = 시작 + 개수 − 1 이 아니라 '크거나 같다'**(설계 §3-3) — 건너뛸 구간을 가로지르면 그만큼 벌어집니다.
  --   adjust 는 번호를 내릴 수도 있어(설계 D14) 이 검사에서 뺍니다.
  alter table public.it_asset_no_issues drop constraint if exists it_asset_no_issues_done_shape;
  alter table public.it_asset_no_issues add constraint it_asset_no_issues_done_shape
    check (
      kind <> 'issue' or state <> 'done'
      or (start_no is not null and end_no is not null
          and end_no >= start_no + count - 1
          and jsonb_typeof(pieces) = 'array'
          and jsonb_array_length(pieces) between 1 and 5)
    );

  -- 요청자는 빈 것 거절(설계 §4-1) — 누가 뽑았는지 모르는 줄을 만들지 않음
  alter table public.it_asset_no_issues drop constraint if exists it_asset_no_issues_by_name_len;
  alter table public.it_asset_no_issues add constraint it_asset_no_issues_by_name_len
    check (char_length(by_name) between 1 and 20 and btrim(by_name) <> '');

  alter table public.it_asset_no_issues drop constraint if exists it_asset_no_issues_lengths;
  alter table public.it_asset_no_issues add constraint it_asset_no_issues_lengths
    check (char_length(purpose) <= 60
           and char_length(source_team) <= 20
           and char_length(message) <= 4000
           and char_length(kakao_confirmed_by) <= 20);

  -- 같은 요청 두 번 막기 열쇠: 40자 · 앞뒤 공백 없음 · 공백 한 글자도 없음
  --   (' x' 와 'x ' 가 서로 다른 열쇠가 되면 아래 유일 색인을 비켜 가 번호가 두 번 나갑니다)
  alter table public.it_asset_no_issues drop constraint if exists it_asset_no_issues_request_form;
  alter table public.it_asset_no_issues add constraint it_asset_no_issues_request_form
    check (char_length(request_id) <= 40
           and request_id = btrim(request_id)
           and request_id !~ '[[:space:]]');

  -- 우리 코드만(소문자·숫자·밑줄) — 카톡 글·방 이름·outbox 오류 글이 못 들어가게
  alter table public.it_asset_no_issues drop constraint if exists it_asset_no_issues_kakao_error_form;
  alter table public.it_asset_no_issues add constraint it_asset_no_issues_kakao_error_form
    check (kakao_error ~ '^[a-z0-9_]{0,40}$');

  -- [확인함]은 보낸 줄에만
  alter table public.it_asset_no_issues drop constraint if exists it_asset_no_issues_confirm_has_sent;
  alter table public.it_asset_no_issues add constraint it_asset_no_issues_confirm_has_sent
    check (kakao_confirmed_at is null or kakao_sent_at is not null);
end
$$;


-- ------------------------------------------------------------------
-- 색인 — **유일 색인 셋이 중복 방어의 마지막 울타리**(설계 §2-2). 지우거나 조건을 넓히지 마세요.
-- ------------------------------------------------------------------
-- 사람이 말하는 "1번"은 하나뿐. 쉰 줄(active=false)도 그 번호를 그대로 들고 있습니다
--   — 같은 번호를 새 줄에 다시 쓰려면 옛 줄의 slot_no 를 먼저 옮겨야 합니다(일부러: "1번 100개"가 딴 줄을 가리키면 안 됨 — 설계 D4).
create unique index if not exists it_asset_no_series_slot_uq
  on public.it_asset_no_series (slot_no);

-- **울타리 ②** — 같은 줄에서 같은 시작 번호로 두 번 뽑기 금지.
--   두 번째 넣기 = 23505(메시지에 이 색인 이름 — details 에는 번호가 있으니 로그 금지).
--   차지만 한 줄(start_no null)·마지막 번호 고침(adjust)은 조건에서 빠집니다.
--   부분 고유 색인이라 PostgREST upsert(on_conflict)로는 고를 수 없음(42P10) → 앱은 insert·update 만 하고 23505 를 "남이 먼저"로 봄.
--   기록을 마칠 때(③) 여기서 23505 가 나면 ①②가 어긋난 사고입니다 — 번호는 이미 나갔고 줄은 'issuing' 으로 남아
--   화면 "확인 필요"에 뜹니다(덮어쓰지 말고 사람이 범위를 확인).
create unique index if not exists it_asset_no_issues_start_uq
  on public.it_asset_no_issues (series_id, start_no)
  where kind = 'issue' and start_no is not null;

-- **울타리 ③** — 같은 요청 두 번 금지(더블클릭·창구 재시도). 빈 글자는 색인에서 빠짐(화면에서 안 적어도 됨).
--   23505 면 **번호를 새로 뽑지 말고 첫 결과를 그대로 돌려줄 것**(설계 §7 — 창구의 가장 중요한 약속).
create unique index if not exists it_asset_no_issues_request_uq
  on public.it_asset_no_issues (request_id)
  where request_id <> '';

-- 줄마다 최근 기록(줄 상세·"마지막으로 누가 뽑았나"). 번호 줄을 지우려 할 때 연결(restrict)이 이 색인으로 찾습니다
create index if not exists it_asset_no_issues_series_created_idx
  on public.it_asset_no_issues (series_id, created_at desc);

-- 최근 기록 목록 · 마치지 못한 줄("확인 필요") 찾기
create index if not exists it_asset_no_issues_created_idx
  on public.it_asset_no_issues (created_at desc);


-- ------------------------------------------------------------------
-- updated_at 자동 갱신(supabase/schema.sql 의 것과 내용이 똑같음)
-- ------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists it_asset_no_series_set_updated_at on public.it_asset_no_series;
create trigger it_asset_no_series_set_updated_at
  before update on public.it_asset_no_series
  for each row execute function public.set_updated_at();

drop trigger if exists it_asset_no_issues_set_updated_at on public.it_asset_no_issues;
create trigger it_asset_no_issues_set_updated_at
  before update on public.it_asset_no_issues
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근.
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated·service_role 권한을 자동으로 주므로 명시적으로 회수.)
-- 진짜 삭제 없음(설계 D5·D13) → service_role 도 전부 거둔 뒤 select·insert·update 만 다시 줌(delete·truncate 없음). 시퀀스 없음.
-- ------------------------------------------------------------------
alter table public.it_asset_no_series enable row level security;
alter table public.it_asset_no_issues enable row level security;

revoke all on table
  public.it_asset_no_series,
  public.it_asset_no_issues
from anon, authenticated, service_role;

grant select, insert, update on table public.it_asset_no_series to service_role;
grant select, insert, update on table public.it_asset_no_issues to service_role;


comment on table  public.it_asset_no_series             is '자산기번 발번 — 번호 줄(사람이 말하는 "1번" 하나 = 한 줄). 쓸 수 있는 구간·건너뛸 구간·마지막으로 쓴 번호. lib/assetNo/store.ts 만 읽고 씀 — 서버만. 번호대·쓰임(거래처)은 로그 금지';
comment on column public.it_asset_no_series.slot_no     is '사람이 말하는 "1번"(1~999, 유일) — 화면 차례가 아니라 저장된 값. 이 값이 바뀌면 "1번 100개"가 딴 줄을 가리킴';
comment on column public.it_asset_no_series.prefix      is '접두 글자(0~8자, 공백 없음) — 번호 글자 = 접두 + 0으로 채운 번호(보기 A0001)';
comment on column public.it_asset_no_series.digits      is '0으로 채울 자리수(1~10). 번호 칸이 bigint 인 까닭 — 10자리 최대값이 integer 에 안 들어감';
comment on column public.it_asset_no_series.range_start is '쓸 수 있는 구간 시작(0 이상)';
comment on column public.it_asset_no_series.range_end   is '쓸 수 있는 구간 끝 — 비울 수 없음(끝이 없으면 옆 줄 번호를 먹음). 다 쓰면 새 구간을 받아 늘림';
comment on column public.it_asset_no_series.blocks      is '건너뛸 구간 [{"from":n,"to":m}, …] 0~10개 — 쓰면 안 되는 번호대. DB 는 모양만 보고, 구간 안인지·서로 겹치는지는 앱(lib/assetNo/ranges.ts)이 봄';
comment on column public.it_asset_no_series.last_no     is '마지막으로 쓴 번호(null = 아직 하나도 안 뽑음). **다음 번호는 +1 이 아니라 건너뛸 구간을 지난 다음 번호**';
comment on column public.it_asset_no_series.label       is '쓰임(60자) — 거래처 이름이 섞일 수 있음. 화면·카톡에만, 저장소·로그·창구 응답 금지';
comment on column public.it_asset_no_series.allow_api   is '창구(다른 부서 앱)로 뽑을 수 있는 줄인가 — 기본 꺼짐. 상대 앱 실수로 IT 줄이 말라붙지 않게';
comment on column public.it_asset_no_series.active      is 'false = 쉼(진짜 삭제 없음). 뽑기는 active 인 줄에서만';
comment on column public.it_asset_no_series.rev         is '동시 뽑기 울타리 ① — "내가 읽은 rev 일 때만" update 하고 +1. 0줄 바뀜 = 남이 먼저(다시 읽고 최대 2번 더)';
comment on column public.it_asset_no_series.updated_by  is '마지막으로 고친 사람(20자) — 본인 확인이 아님. 권한 판단에 쓰지 말 것';

comment on table  public.it_asset_no_issues                 is '자산기번 발번 — 뽑은 기록(한 번 뽑기 = 한 줄, 토막까지). 되돌리기·''안 씀'' 표시 없음. lib/assetNo/store.ts 만 읽고 씀 — 서버만. 번호·이름은 로그 금지';
comment on column public.it_asset_no_issues.series_id       is '어느 줄에서 — on delete restrict(뽑은 기록이 있는 줄은 못 지움, 쉼으로 둠)';
comment on column public.it_asset_no_issues.slot_no         is '그때 줄 값의 사본(줄을 고쳐도 기록은 그때 모습)';
comment on column public.it_asset_no_issues.kind            is 'issue(뽑기) · adjust(마지막 번호 고침 — 옛 값 start_no → 새 값 end_no, 이유는 purpose)';
comment on column public.it_asset_no_issues.state           is 'issuing(차지 — 번호 아직 없음) · done(나감) · failed(줄의 마지막 번호를 못 올림 = 번호 안 나감). 90초 넘은 issuing 은 화면 "확인 필요"일 뿐, 다음 뽑기를 막지 않음';
comment on column public.it_asset_no_issues.start_no        is '첫 토막 시작 — 울타리 ②(줄마다 유일). adjust 면 옛 마지막 번호';
comment on column public.it_asset_no_issues.end_no          is '마지막 토막 끝 — 건너뛴 만큼 시작 + 개수 − 1 보다 클 수 있음';
comment on column public.it_asset_no_issues.pieces          is '토막 목록 [{"from":n,"to":m}, …] 1~5개 — 건너뛸 구간을 가로지르면 나뉨. 화면·카톡·창구가 토막마다 한 줄';
comment on column public.it_asset_no_issues.count           is '실제 개수(뽑기 1~500 / 고침 0). 요청 개수를 다 못 채우면 한 개도 안 뽑음(부분 발급 없음)';
comment on column public.it_asset_no_issues.by_name         is '요청자(1~20자, 빈 것 거절) — 본인 확인이 아님. 권한 판단에 쓰지 말 것';
comment on column public.it_asset_no_issues.source          is 'web(우리 화면) · api(창구 — allow_api 인 줄만)';
comment on column public.it_asset_no_issues.request_id      is '울타리 ③ — 같은 요청 두 번 막기(40자, 공백 없음). 23505 면 번호를 새로 뽑지 말고 첫 결과를 그대로 돌려줄 것';
comment on column public.it_asset_no_issues.message         is '카톡 글 전문(서버가 DB 값으로 만듦) — 다시 보내기는 이 값 그대로';
comment on column public.it_asset_no_issues.kakao_sent_at   is '카톡 차지 = 보냄(is null 조건부). 차지 뒤 다시 안 씀. 확실한 거절 + 내가 차지한 값일 때만 되돌림. **카톡이 실패해도 번호는 나간 것**';
comment on column public.it_asset_no_issues.kakao_error     is '우리 코드만(소문자·숫자·밑줄 40자) — 카톡 글·방 이름·outbox 오류 글 금지';
comment on column public.it_asset_no_issues.created_at      is '차지한 때 — 90초 넘은 issuing 은 화면이 "확인 필요"로 보여 주기만(SQL 로 state 를 바꾸지 말 것)';

notify pgrst, 'reload schema';


-- ------------------------------------------------------------------
-- 확인 — 이름·개수만(값 없음, 표 안의 줄은 한 줄도 안 읽음). 두 줄 다 "확인" 칸이 '맞음' 이면 끝.
--   기대: 번호 줄  칸 16 · 검사 8  · 색인 2(기본 열쇠 + 유일 1) · 트리거 1
--         뽑은 기록 칸 23 · 검사 14 · 색인 5(기본 열쇠 + 유일 2 + 2) · 트리거 1
--   둘 다 RLS 켬 · 정책 0 · anon·authenticated 권한 0
--   (service_role 의 "지우기 권한 없음"은 보지 않습니다 — Supabase 기본 권한이 남아 있을 수 있어서. 앱에 지우는 코드가 없는 것이 약속)
-- ------------------------------------------------------------------
select x."표", x."칸", x."검사", x."색인", x."트리거", x."RLS", x."정책", x."anon·authenticated 권한",
       case when x."칸" = x.want_cols and x."검사" = x.want_checks and x."색인" = x.want_idx
                 and x."트리거" = 1 and x."RLS" and x."정책" = 0 and x."anon·authenticated 권한" = 0
            then '맞음' else '팀장에게 알려 주세요' end as "확인"
  from (
    select v.ord,
           v.tbl    as "표",
           v.cols   as want_cols,
           v.checks as want_checks,
           v.idx    as want_idx,
           (select count(*) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as "칸",
           (select count(*) from pg_constraint k where k.conrelid = c.oid and k.contype = 'c')                    as "검사",
           (select count(*) from pg_index i where i.indrelid = c.oid)                                             as "색인",
           (select count(*) from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal)                     as "트리거",
           c.relrowsecurity                                                                                       as "RLS",
           (select count(*) from pg_policy p where p.polrelid = c.oid)                                            as "정책",
           (select count(*)
              from aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) as e
              join pg_roles ro on ro.oid = e.grantee
             where ro.rolname in ('anon', 'authenticated'))                        as "anon·authenticated 권한"
      from (values (1, 'it_asset_no_series', 16,  8, 2),
                   (2, 'it_asset_no_issues', 23, 14, 5)) as v(ord, tbl, cols, checks, idx)
      join pg_class c on c.oid = to_regclass('public.' || v.tbl)
  ) as x
 order by x.ord;
