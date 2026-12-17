-- ==================================================================
-- 자산번호 바꾸기 — 바꾼 기록·잠금 표 it_asset_id_changes (2026-12-17)
--   순서표 61번 = 이 파일 전체.
--
-- 목적(쉬운 말):
--   IT 재고(구글시트)의 **자산번호를 고칠 때**(같은 번호가 두 줄이거나 옛 체계 번호일 때) 그 한 번을 남기는 우리 기록입니다.
--   줄 하나 = 자산번호 한 번 바꾸기(A0001 → B0002).
--     · 시트에 쓰기 **전에** state = 'writing' 한 줄을 넣어 **그 시트 줄을 차지**합니다(잠금) → 끝나면 done · failed · unknown.
--       그래서 응답을 못 받아도(끊김·429) **무엇을 하려 했는지가 남습니다**(반출 카톡 sent_at 차지·오버홀 거울 mirror_state 와 같은 방식).
--     · 같은 시트 줄을 **두 창에서 동시에** 못 바꿉니다(아래 부분 유일 색인 it_asset_id_changes_one_writing).
--   이전 번호는 세 곳에 남습니다 — ⓐ 시트 비고 꼬리 `구번호 A0001` ⓑ 자산 이력(asset_movements) 두 줄 ⓒ **이 표**(누가·언제·왜).
--   설계: docs/tasks/2026-12-17-asset-id-change.md §4-1 · 결정 A9(기록·잠금) · A10(되돌리기 없음) · A18(로그에 code 만).
--     (설계 글에는 "순서표 57번"이라고 적혀 있지만 그 사이 57~60 번이 쓰여 **61번**입니다.)
--
-- 누가 읽고 쓰나: **lib/inventory/assetIdChange.ts 한 곳**(server-only — 개발실이 ②단계에서 만듦).
--   다른 파일에서 이 표를 직접 읽거나 쓰지 마세요. 화면(브라우저)은 이 표를 직접 못 봅니다(아래 보안).
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다.
--    그룹웨어·영업웹·CS 앱·복합기 백오피스·카톡 메신저 쪽 Supabase 에서 실행하지 마세요. !!
--
-- 실행 방법: SQL Editor → New query 에 이 파일 전체를 붙여넣고 Run, 한 번.
--
-- 실행 전에도 앱이 그대로 도나요: **네.** 이 표를 아는 코드는 자산번호 바꾸기뿐입니다.
--   표가 없으면(42P01 / PGRST205 일 때만) 바꾸기 창이 "SQL 61번 먼저" 띠를 보이고 **[바꾸기] 단추를 막습니다**
--   — 기록 없이 시트를 바꾸면 안 되기 때문입니다(설계 §4-1). 그 밖의 Supabase 오류(권한·연결)는 "표 없음"으로 보지 않습니다.
--   IT 재고 리스트·입고·반출·실재고 조사·출고 준비·오버홀·영업웹 창구는 **전부 그대로**입니다.
--
-- 먼저 있어야 하는 것: **없음.** 다른 표를 가리키는 연결(FK)이 없습니다.
--   updated_at 함수 public.set_updated_at() 은 이 파일이 같은 내용으로 다시 만듭니다(supabase/schema.sql 의 것과 글자까지 같음).
--
-- !! 기존 표는 한 글자도 건드리지 않습니다 !! — 이 파일에는 it_assets·asset_movements·it_stock_assets·it_receiving_log 등
--    다른 표를 고치는 문장이 없습니다. 새 표 하나만 만듭니다.
--
-- 여러 번 실행해도 안전합니다: create table if not exists / create index if not exists / create unique index if not exists /
--   drop trigger if exists → create trigger / create or replace function /
--   검사(check)는 같은 이름으로 지우고 바로 다시 만듦(DO 블록 하나 = 한 트랜잭션).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 검사·트리거를 같은 이름으로 지우고 바로 다시 만드는
--   줄과 아래 되돌리기 예시 글자 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
--   맨 앞 확인에서 **아무것도 바꾸기 전에** 쉬운 말로 멈추는 경우: 이름이 표가 아닌 것(뷰 등)으로 있음 ·
--   표가 이미 다른 모양으로 있음 · 색인 이름이 다른 것에 쓰여 있음 · 잠금 색인이 "그 시트 줄마다 진행 중 한 줄" 모양이 아님.
-- 데이터를 바꾸는 문장 없음(insert·update·delete 없음).
--
-- 보안: 다른 it_* 대장과 같은 모델 — **RLS 켜고 정책은 만들지 않음** + anon·authenticated 권한 회수
--       → 서버(관리자 키, service_role)로만 접근. 브라우저가 직접 읽는 길은 없습니다.
--   들어가는 것: 자산번호(옛·새)·품목·그때 시트 줄 번호·이유 칩·사람이 적은 한 줄 메모(거래처 이름이 섞일 수 있음)·쓰는 분 이름.
--   **안 들어가는 것**: 비고 원문 · 모델명 · 시리얼 · 업체명 · 연락처 · 매입가 · 구글시트 ID.
--   → 서버 로그·응답·오류 문구에는 **code·품목·줄 번호·ms 만**(A18). 23505·23514 오류의 details 에는 줄 값이 통째로
--     들어 있으니 그대로 싣지 말 것(Supabase 오류는 code 만).
--   이름(by_name)은 **본인 확인이 아닙니다** — 권한 판단에 쓰지 마세요.
--   열쇠가 uuid 라 번호(identity) 시퀀스가 없어 시퀀스 권한 회수는 필요 없습니다.
--
-- 앱이 지킬 것(이 파일이 막지 못하는 코드 쪽 약속 — lib/inventory/assetIdChange.ts):
--   1) **잠금은 시트를 읽기 전에**: state 기본값 'writing' 으로 한 줄 insert → 23505(색인 it_asset_id_changes_one_writing)면
--      다른 창이 그 줄을 바꾸는 중 → **거절**(자동 재시도 0 — A14). 90초 넘은 'writing' 줄은 'unknown' 으로 돌리고 나서 다시.
--   2) **끝내기는 id 로만** update(state·fail_code·follow 한 번에). state 를 'done' 으로 적는 것은 **시트 응답이 성공일 때만** —
--      실패(throw)·모름(429·끊김·시간 초과)을 'done' 으로 적지 말 것(failed / unknown).
--   3) **되돌리기 없음 — "다시 바꾸기"뿐**(A10). 새 번호 → 옛 번호도 **새 줄 하나**입니다. 이 표의 줄을 지우는 코드는 없습니다.
--   4) 한 요청에 **한 대**(A14). 끝나고 60초 쿨다운.
--   5) 문자열 칸에 null 을 보내면 23502. 길이·꼴(아래 검사)을 넘으면 23514 → 넣기 전에 앱이 먼저 검사.
--   6) old_key·new_key 는 **앞뒤 공백 뗌 + NFKC + 대문자**(A17 — lib/overhaulSpec/config.ts overhaulAssetKey 와 같은 규칙).
--      시트에 쓰는 글자는 new_asset_id 쪽입니다.
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 정말 지워야 할 때 팀장과 확인하고 sql-review 를 거친 뒤 한 번만.
--   !! 지우면 "누가 언제 어떤 번호를 왜 바꿨나"가 영구히 사라집니다. 구글시트의 번호·비고 꼬리와 자산 이력 두 줄은
--      이 표와 따로라 그대로 남지만, **이유·메모·사람·따라 옮긴 결과는 이 표에만 있습니다.**
--      먼저 Table Editor 에서 CSV 로 내보내 두세요(이름·메모가 들어 있으니 다 쓴 뒤 지우세요). !!
--   drop table if exists public.it_asset_id_changes;
--   notify pgrst, 'reload schema';
--   (public.set_updated_at() 함수는 다른 표 20여 개가 같이 쓰므로 지우지 않습니다.)
--
-- 잠금이 안 풀릴 때(드묾 — 앱이 90초 지난 잠금을 저절로 돌림) — **실행 금지: 예시입니다.**
--   먼저 확인(값 대신 건수·시각만): select count(*), min(created_at) from public.it_asset_id_changes where state = 'writing';
--   update public.it_asset_id_changes set state = 'unknown'
--    where state = 'writing' and created_at < now() - interval '90 seconds';
-- ==================================================================


-- ------------------------------------------------------------------
-- 먼저 확인 — 아무것도 바꾸기 전에(읽기만). 같은 이름이 이미 다른 모양으로 있으면 쉬운 말로 멈춤
--   (가) 이름이 표가 아닌 것(뷰 등)으로 있으면
--   (나) 표가 이미 있으면 칸 이름·종류(create table if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뜀)
--   (다) 쓰려는 색인 이름이 다른 것에 쓰여 있으면
--   (라) 잠금 색인이 이미 있으면 그 모양(고유 · 칸 category, row_number · 조건 state = 'writing')
--        — create unique index if not exists 도 같은 이름이 있으면 모양을 안 보고 건너뛰므로, 잠금이 조용히 안 될 수 있음
-- ------------------------------------------------------------------
do $$
declare
  bad text;
  rk  "char";
  r   record;
begin
  -- (가)
  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_asset_id_changes');
  if rk is not null and rk not in ('r', 'p') then
    raise exception 'it_asset_id_changes 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (나)
  if to_regclass('public.it_asset_id_changes') is not null then
    select string_agg(w.col || coalesce(' (지금: ' || format_type(a.atttypid, a.atttypmod) || ')', ' (칸 없음)'), ', ' order by w.ord)
      into bad
      from (values
        ( 1, 'id',           'uuid'),
        ( 2, 'old_key',      'text'),
        ( 3, 'old_asset_id', 'text'),
        ( 4, 'new_key',      'text'),
        ( 5, 'new_asset_id', 'text'),
        ( 6, 'category',     'text'),
        ( 7, 'row_number',   'integer'),
        ( 8, 'reason',       'text'),
        ( 9, 'memo',         'text'),
        (10, 'by_name',      'text'),
        (11, 'state',        'text'),
        (12, 'fail_code',    'text'),
        (13, 'follow',       'jsonb'),
        (14, 'created_at',   'timestamp with time zone'),
        (15, 'updated_at',   'timestamp with time zone')
      ) as w(ord, col, typ)
      left join pg_attribute a
        on a.attrelid = to_regclass('public.it_asset_id_changes')
       and a.attname = w.col and a.attnum > 0 and not a.attisdropped
     where a.attname is null or format_type(a.atttypid, a.atttypmod) <> w.typ;

    if bad is not null then
      raise exception '자산번호 바꾼 기록 표(it_asset_id_changes)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;
  end if;

  -- (다) 색인 이름이 다른 표에 쓰여 있으면(표가 아직 없는데 이 이름이 있으면 남의 것)
  for r in
    select * from (values
      ('it_asset_id_changes_one_writing'),
      ('it_asset_id_changes_old_key_idx'),
      ('it_asset_id_changes_new_key_idx'),
      ('it_asset_id_changes_created_idx')
    ) as v(idx)
  loop
    if to_regclass('public.' || r.idx) is not null
       and (to_regclass('public.it_asset_id_changes') is null
            or not exists (select 1 from pg_index i
                            where i.indexrelid = to_regclass('public.' || r.idx)
                              and i.indrelid   = to_regclass('public.it_asset_id_changes'))) then
      raise exception '% 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', r.idx;
    end if;
  end loop;

  -- (라) 잠금 색인 모양까지
  if to_regclass('public.it_asset_id_changes_one_writing') is not null
     and not exists (
       select 1
         from pg_index i
        where i.indexrelid = to_regclass('public.it_asset_id_changes_one_writing')
          and i.indisunique and i.indisvalid and i.indisready
          and i.indnatts = 2
          and i.indexprs is null
          and i.indkey[0] = (select a.attnum from pg_attribute a
                              where a.attrelid = i.indrelid and a.attname = 'category' and not a.attisdropped)
          and i.indkey[1] = (select a.attnum from pg_attribute a
                              where a.attrelid = i.indrelid and a.attname = 'row_number' and not a.attisdropped)
          and regexp_replace(lower(coalesce(pg_get_expr(i.indpred, i.indrelid), '')), '[[:space:]()]', '', 'g')
              = 'state=''writing''::text') then
    raise exception '잠금 색인(it_asset_id_changes_one_writing)이 "같은 시트 줄마다 진행 중 한 줄" 모양이 아니에요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;
end
$$;


-- ------------------------------------------------------------------
-- 바꾼 기록·잠금 — 자산번호 한 번 바꾸기 = 한 줄. lib/inventory/assetIdChange.ts 만 읽고 씀. 진짜 삭제 없음.
--   줄의 일생: insert(state 'writing' = 그 시트 줄 잠금) → 시트 2칸 쓰기 → 끝낼 때 id 로 update
--             (done 바꿈 · failed 확실히 안 씀 · unknown 썼는지 모름). 못 끝낸 줄은 90초 뒤 다음 요청이 'unknown' 으로.
--   한 해에 몇십~몇백 줄이라 작습니다 — 지우는 코드 없음.
-- ------------------------------------------------------------------
create table if not exists public.it_asset_id_changes (
  id            uuid not null default gen_random_uuid()
                constraint it_asset_id_changes_pkey primary key,

  old_key       text not null,                        -- 비교 열쇠 — 앞뒤 공백 뗌 + NFKC + 대문자(A17). 옛 번호로 찾기(③·④)에 씀
  old_asset_id  text not null,                        -- 시트에 적혀 있던 그대로(대소문자·꼴 그대로)
  new_key       text not null,                        -- 같은 규칙으로 만든 새 번호 열쇠
  new_asset_id  text not null,                        -- 시트에 쓴 글자(대문자로 바꾼 그 글자)

  category      text not null,                        -- 그때 그 탭: 노트북 · 데스크탑 · 모니터 · 빔프로젝트 · 기타주변기기
  row_number    integer not null,                     -- 그때 시트 줄 번호 — **참고용이자 잠금 열쇠**(기기를 가리키는 열쇠는 아님)

  reason        text not null default '',             -- 이유 칩: 중복 · 옛 번호 · 그 밖 ('' = 안 고름, 기본값)
  memo          text not null default '',             -- 사람이 적은 한 줄(120자) — 거래처 이름이 섞일 수 있음
  by_name       text not null default '',             -- 쓰는 분 이름(20자) — **본인 확인 아님. 권한 판단에 쓰지 말 것**

  state         text not null default 'writing',      -- writing(진행 중 = 그 시트 줄 잠금) | done | failed | unknown
  fail_code     text not null default '',             -- 우리 코드만(40자) — 구글·Supabase **오류 문구·줄 값을 넣지 말 것**(A18)
  follow        jsonb not null default '{}'::jsonb,   -- ③ 따라 옮긴 결과 숫자 {"purchase":1,"zone":0,"assign":2, …} — 값·이름 금지

  created_at    timestamptz not null default now(),   -- 잠금 잡은 때(90초 넘으면 다음 요청이 unknown 으로 돌림)
  updated_at    timestamptz not null default now()    -- 끝낸 때(트리거가 update 마다 갱신)
);


-- ------------------------------------------------------------------
-- 검사 — 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션 → 중간에 멈추면 이 블록이 만든 검사도 전부 원래대로).
-- 글자 수는 char_length(한글 한 글자 = 1) — 앱(JS .length)과 같은 셈.
-- ------------------------------------------------------------------
do $$
begin
  -- 같은 번호로 "바꾸기"는 없음(A10 — 되돌리기가 아니라 늘 새 줄로 다시 바꾸기)
  alter table public.it_asset_id_changes drop constraint if exists it_asset_id_changes_keys_differ;
  alter table public.it_asset_id_changes add constraint it_asset_id_changes_keys_differ
    check (old_key <> new_key);

  -- 열쇠 꼴: 1~30자 · 앞뒤 공백 없음 · 공백 한 글자도 없음 · 영문 소문자 없음(= 대문자로 만든 값만)
  --   안 맞으면 옛 번호로 찾기(③·④)와 잠금이 엇갈립니다
  alter table public.it_asset_id_changes drop constraint if exists it_asset_id_changes_key_form;
  alter table public.it_asset_id_changes add constraint it_asset_id_changes_key_form
    check (char_length(old_key) between 1 and 30
           and old_key = btrim(old_key) and old_key !~ '[a-z]' and old_key !~ '[[:space:]]'
           and char_length(new_key) between 1 and 30
           and new_key = btrim(new_key) and new_key !~ '[a-z]' and new_key !~ '[[:space:]]');

  -- 빈 자산번호 금지(설계 Q8 — 시트 '품목' 수식이 자산번호가 비면 빈칸이 됨)
  alter table public.it_asset_id_changes drop constraint if exists it_asset_id_changes_asset_id_len;
  alter table public.it_asset_id_changes add constraint it_asset_id_changes_asset_id_len
    check (char_length(old_asset_id) between 1 and 60 and btrim(old_asset_id) <> ''
           and char_length(new_asset_id) between 1 and 60 and btrim(new_asset_id) <> '');

  alter table public.it_asset_id_changes drop constraint if exists it_asset_id_changes_category_values;
  alter table public.it_asset_id_changes add constraint it_asset_id_changes_category_values
    check (category in ('노트북', '데스크탑', '모니터', '빔프로젝트', '기타주변기기'));

  -- 시트 머리줄 1행 → 데이터는 2행부터
  alter table public.it_asset_id_changes drop constraint if exists it_asset_id_changes_row_range;
  alter table public.it_asset_id_changes add constraint it_asset_id_changes_row_range
    check (row_number between 2 and 1000000);

  -- 이유 칩 세 값. 빈 글자('')도 받습니다 — 기본값이 '' 이고(설계 §4-1 칸 정의), 이유를 안 고른 채 보냈을 때
  --   **넣기가 막혀 바꾸기 길이 통째로 멈추면 안 되기 때문**입니다. "이유를 꼭 고르게" 하는 것은 화면·서버 몫.
  alter table public.it_asset_id_changes drop constraint if exists it_asset_id_changes_reason_values;
  alter table public.it_asset_id_changes add constraint it_asset_id_changes_reason_values
    check (reason in ('중복', '옛 번호', '그 밖', ''));

  alter table public.it_asset_id_changes drop constraint if exists it_asset_id_changes_state_values;
  alter table public.it_asset_id_changes add constraint it_asset_id_changes_state_values
    check (state in ('writing', 'done', 'failed', 'unknown'));

  -- 길이만 봅니다(꼴은 안 봄) — 시트에 쓴 뒤 결과를 적는 칸이라, 여기서 걸려 update 가 막히면 기록만 잃습니다
  alter table public.it_asset_id_changes drop constraint if exists it_asset_id_changes_lengths;
  alter table public.it_asset_id_changes add constraint it_asset_id_changes_lengths
    check (char_length(memo) <= 120
           and char_length(by_name) <= 20
           and char_length(fail_code) <= 40);

  -- ③ 결과는 "무엇이 몇 건" 숫자만(이름·값을 쏟아붓지 말 것)
  alter table public.it_asset_id_changes drop constraint if exists it_asset_id_changes_follow_shape;
  alter table public.it_asset_id_changes add constraint it_asset_id_changes_follow_shape
    check (jsonb_typeof(follow) = 'object' and char_length(follow::text) <= 2000);
end
$$;


-- ------------------------------------------------------------------
-- 색인
-- ------------------------------------------------------------------
-- 잠금: **같은 시트 줄(품목 + 줄 번호)마다 진행 중(writing) 한 줄만.**
--   두 번째 넣기 = 23505(메시지에 이 색인 이름 — details 에는 자산번호가 있으니 로그 금지).
--   부분 고유 색인이라 PostgREST upsert(on_conflict)로는 고를 수 없음(42P10) → 앱은 insert 만 하고 23505 를 "다른 창이 쓰는 중"으로 봄.
--   끝난 줄(done·failed·unknown)은 조건에서 빠지므로 같은 줄을 여러 번 바꾼 기록이 얼마든지 쌓입니다.
create unique index if not exists it_asset_id_changes_one_writing
  on public.it_asset_id_changes (category, row_number)
  where state = 'writing';

-- 옛 번호로 찾기(④ — /asset-history?q=A0001 이 "B0002 로 바뀌었어요" 띠를 띄울 때)
create index if not exists it_asset_id_changes_old_key_idx
  on public.it_asset_id_changes (old_key);

-- 새 번호로 거슬러 올라가기(그 기기가 전에 어떤 번호였나)
create index if not exists it_asset_id_changes_new_key_idx
  on public.it_asset_id_changes (new_key);

-- 최근에 바꾼 것부터(목록·잠금 돌리기)
create index if not exists it_asset_id_changes_created_idx
  on public.it_asset_id_changes (created_at desc);


-- ------------------------------------------------------------------
-- updated_at 자동 갱신(supabase/schema.sql 의 것과 내용이 똑같음)
-- ------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists it_asset_id_changes_set_updated_at on public.it_asset_id_changes;
create trigger it_asset_id_changes_set_updated_at
  before update on public.it_asset_id_changes
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근.
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated 권한을 자동으로 주므로 명시적으로 회수)
-- service_role 에는 select·insert·update 만 적어 둡니다 — **앱에는 이 표를 지우는 코드가 없습니다**(A10).
--   (Supabase 기본 권한이 남아 있어 관리 화면 Table Editor 에서는 사람이 지울 수 있습니다 — 그러지 마세요.)
-- ------------------------------------------------------------------
alter table public.it_asset_id_changes enable row level security;

revoke all on table public.it_asset_id_changes from anon, authenticated;

grant select, insert, update on table public.it_asset_id_changes to service_role;


comment on table  public.it_asset_id_changes              is '자산번호 바꾸기 — 한 번 바꾸기 = 한 줄(기록이자 잠금). state writing = 그 시트 줄 잠금(품목+줄 번호마다 하나). lib/inventory/assetIdChange.ts 만 읽고 씀 — 서버만. 자산번호·이름·메모는 로그 금지';
comment on column public.it_asset_id_changes.old_key      is '옛 번호 열쇠 — 앞뒤 공백 뗌 + NFKC + 대문자(lib/overhaulSpec/config.ts overhaulAssetKey 와 같은 규칙)';
comment on column public.it_asset_id_changes.old_asset_id is '시트에 적혀 있던 옛 번호 그대로';
comment on column public.it_asset_id_changes.new_key      is '새 번호 열쇠(같은 규칙)';
comment on column public.it_asset_id_changes.new_asset_id is '시트에 쓴 새 번호 글자';
comment on column public.it_asset_id_changes.category     is '그때 그 탭(5품목)';
comment on column public.it_asset_id_changes.row_number   is '그때 시트 줄 번호 — 잠금 열쇠이자 참고용. 줄이 밀리면 같은 번호가 다른 기기일 수 있어 기기를 가리키는 열쇠로 쓰지 말 것';
comment on column public.it_asset_id_changes.reason       is '이유 칩: 중복 · 옛 번호 · 그 밖 (빈 글자 = 안 고름 — 화면이 고르게 함)';
comment on column public.it_asset_id_changes.memo         is '사람이 적은 한 줄(120자) — 거래처 이름이 섞일 수 있음';
comment on column public.it_asset_id_changes.by_name      is '쓰는 분 이름(20자) — 본인 확인이 아님. 권한 판단에 쓰지 말 것';
comment on column public.it_asset_id_changes.state        is 'writing(진행 중 = 잠금) · done(시트에 씀) · failed(확실히 안 씀) · unknown(썼는지 모름 — 429·끊김·시간 초과). 시트 응답이 성공일 때만 done';
comment on column public.it_asset_id_changes.fail_code    is '우리 코드만(40자) — 구글·Supabase 오류 문구·줄 값 금지';
comment on column public.it_asset_id_changes.follow       is '③ 따라 옮긴 결과 숫자만(구입처·구역·청구 지정·예약 표식·오버홀 …) — 이름·값은 넣지 말 것';
comment on column public.it_asset_id_changes.created_at   is '잠금 잡은 때 — 90초 넘은 writing 은 다음 요청이 unknown 으로 돌림';

notify pgrst, 'reload schema';


-- ------------------------------------------------------------------
-- 확인 — 이름·개수만(값 없음, 표 안의 줄은 한 줄도 안 읽음). "확인" 칸이 '맞음' 이면 끝.
--   기대: 칸 15 · 검사 9 · 색인 5(기본 열쇠 + 4) · 트리거 1 · RLS 켬 · 정책 0 · anon·authenticated 권한 0
-- ------------------------------------------------------------------
select x.cols   as "칸",
       x.checks as "검사",
       x.idx    as "색인",
       x.trg    as "트리거",
       x.rls    as "RLS",
       x.pol    as "정책",
       x.grants as "anon·authenticated 권한",
       case when x.cols = 15 and x.checks = 9 and x.idx = 5 and x.trg = 1
                 and x.rls and x.pol = 0 and x.grants = 0
            then '맞음' else '팀장에게 알려 주세요' end as "확인"
  from (
    select (select count(*) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as cols,
           (select count(*) from pg_constraint k where k.conrelid = c.oid and k.contype = 'c')                    as checks,
           (select count(*) from pg_index i where i.indrelid = c.oid)                                             as idx,
           (select count(*) from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal)                     as trg,
           c.relrowsecurity                                                                                       as rls,
           (select count(*) from pg_policy p where p.polrelid = c.oid)                                            as pol,
           (select count(*)
              from aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) as e
              join pg_roles ro on ro.oid = e.grantee
             where ro.rolname in ('anon', 'authenticated'))                                                       as grants
      from pg_class c
     where c.oid = to_regclass('public.it_asset_id_changes')
  ) as x;
