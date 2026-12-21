-- ==================================================================
-- PC 유지보수 점검 기록 — 새 표 it_pcm_visits (2026-12-21)
--   순서표 70번 = 이 파일 전체. 69번(ops_report_schema.sql 블록 F)과 **한 번에** 실행해도 됩니다(서로 상관없음).
--
-- 목적(쉬운 말):
--   계약관리 › PC 유지보수 거래처 창에서 **"언제 누가 점검했나"**를 적어 둡니다. 점검 한 번 = 한 줄.
--   목록에 거래처마다 "마지막 점검 12-03 (18일 전)"이 보이고, 창 안에 점검 기록이 날짜 늦은 차례로 쌓입니다.
--   잘못 적은 줄은 **지움 표시**(voided_at)만 하고 줄은 남깁니다 — 진짜 삭제 없음. 고치기도 없음(지우고 다시 적기).
--
-- 왜 새 표인가(CLAUDE.md "SQL 실행 요청 줄이기" 차례대로 봄 — 설계 §3-4):
--   ① 이미 있는 jsonb — it_sw_seats.source_raw 는 소프트웨어 좌석이라 점검을 넣으면 소프트웨어 탭에 가짜 상품·좌석이 생김 ✗
--   ② 기존 표의 안 쓰는 칸 — it_contract_clients.memo 는 사람 메모와 섞이고 여러 번·누가·언제를 못 담음,
--      it_contract_settings 는 secrets.ts 한 파일만 쓰는 표(쿠키 서명 값) ✗
--   ③ 새 표 — 이름은 11-20 계약 설계 D1 이 정해 둔 it_pcm_visits 그대로, **이번에 쓸 칸만**(종류·사진·손본 기기 등은 그때 ALTER).
--
-- 설계: docs/tasks/2026-12-21-pcm-client-detail.md §3-4(표) · §4(화면 흐름) · §5(작업 분해)
--       (처음 계약 설계 docs/tasks/2026-11-20-contract-management.md §5 2단계의 표를 최소 칸으로 줄인 것)
--
-- 설계 표와 **더한 것 하나**(까닭을 적어 둡니다):
--   created_by · voided_by 에 **40자 한도**를 걸었습니다(설계 표에는 길이가 없음). 이름 칸이라 길 까닭이 없고,
--   같은 계약 표들의 이름 기록(secrets.ts updated_by)도 40자로 자릅니다. checker(점검한 사람)는 설계대로 20자.
--
-- 누가 읽고 쓰나: **lib/contracts/pcmVisits.ts 한 곳**(server-only — 개발실이 만듦). 표 이름 상수 PCM_VISITS_TABLE(lib/supabase/server.ts).
--   다른 파일에서 이 표를 직접 읽거나 쓰지 마세요. 화면(브라우저)은 이 표를 직접 못 봅니다(아래 보안).
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다.
--    그룹웨어·영업웹·CS 앱·복합기 백오피스·카톡 메신저·works 쪽 Supabase 에서 실행하지 마세요. !!
--
-- 실행 방법: SQL Editor → New query 에 이 파일 전체를 붙여넣고 Run, 한 번.
--
-- 실행 전에도 앱이 그대로 도나요: **네.** 이 표를 아는 코드는 PC 유지보수 거래처 목록·창의 "점검 기록" 칸뿐입니다.
--   표가 없으면(42P01 / PGRST205 + 표 이름 it_pcm_visits 일 때만) 점검 칸만 "SQL 70번 먼저" 띠를 보이고 저장을 막습니다.
--   거래처 목록·주소·기기 보기는 그대로입니다. 그 밖의 Supabase 오류(권한·연결)는 "표 없음"으로 보지 않습니다.
--   (이 판정은 계약관리의 isMissingContractTable 을 쓰지 않고 따로 합니다 — 설계 F11)
--
-- 먼저 있어야 하는 것: **순서표 22번**(contracts_schema.sql 본문 — 거래처 표 it_contract_clients). 이 표가 거래처를 가리킵니다.
--   없으면 맨 앞 확인에서 아무것도 바꾸지 않고 멈춥니다.
--   updated_at 함수 public.set_updated_at() 은 이 파일이 같은 내용으로 다시 만듭니다(supabase/schema.sql 의 것과 글자까지 같음).
--
-- !! 기존 표는 한 글자도 건드리지 않습니다 !! — it_contract_clients·it_sw_*·it_contract_settings·works 사본 등 다른 표를 고치는
--    문장이 없습니다. 새 표 하나만 만듭니다. 구글시트·works·네이버·카톡에는 아무것도 안 씁니다.
--    (거래처 표가 이 표를 "가리킴 받는" 쪽이 될 뿐 — 점검 기록이 있는 거래처는 지울 수 없게 됩니다. 아래 "앱이 지킬 것" 3)
--
-- 여러 번 실행해도 안전합니다: create table if not exists / create index if not exists / drop trigger if exists → create trigger /
--   create or replace function / 검사(check)는 같은 이름으로 지우고 바로 다시 만듦(DO 블록 하나 = 한 트랜잭션).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 검사·트리거를 같은 이름으로 지우고 바로 다시 만드는
--   줄과 아래 되돌리기 예시 글자 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
--   맨 앞 확인에서 **아무것도 바꾸기 전에** 쉬운 말로 멈추는 경우: 거래처 표가 없음(22번 먼저) · 이름이 표가 아닌 것(뷰 등)으로 있음 ·
--   표가 이미 다른 모양으로 있음 · 색인 이름이 다른 것에 쓰여 있음 · **거래처 연결이 "지우기 막음(restrict)" 모양이 아님**.
-- 데이터를 바꾸는 문장 없음(insert·update·delete 없음).
--
-- 보안: 다른 it_* 대장과 같은 모델 — **RLS 켜고 정책은 만들지 않음** + anon·authenticated 권한 회수
--       → 서버(관리자 키, service_role)로만 접근. 브라우저가 직접 읽는 길은 없습니다.
--   service_role 에도 **select·insert·update 만** 적습니다 — 진짜 삭제 없음(설계 §3-4 — 자산기번 66번과 같은 방식).
--   (Supabase 기본 권한이 남아 있어 관리 화면 Table Editor 에서는 사람이 지울 수 있습니다 — 그러지 마세요.)
--   민감한 값: client_name 은 **거래처 이름**, checker·created_by·voided_by 는 **사람 이름**, memo 에는 현장 이야기가 들어갑니다
--     → **DB·화면에만**. 저장소(코드·SQL 파일·설계 글)·서버 로그·오류 문구에 넣지 마세요.
--     23502·23514 오류의 details 에는 줄 값이 통째로 들어 있으니 그대로 싣지 말 것(Supabase 오류는 **code 만**).
--   이름(checker·created_by)은 **본인 확인이 아닙니다**(로그인 시험 모드인 동안은 적은 이름) — 권한 판단에 쓰지 마세요.
--   열쇠가 uuid 라 번호(identity) 시퀀스가 없어 시퀀스 권한 회수는 필요 없습니다.
--
-- 앱이 지킬 것(이 파일이 막지 못하는 코드 쪽 약속 — lib/contracts/pcmVisits.ts):
--   1) **id 는 창을 열 때 브라우저가 만든 uuid**(default 없음 — 일부러). 같은 창에서 [저장]을 두 번 눌러도 두 번째 넣기가
--      23505(기본 열쇠 it_pcm_visits_pkey) → "이미 저장됨"으로 보고 **같은 한 줄**로 다룰 것. 서버가 id 를 새로 만들지 말 것.
--   2) 넣기 = insert 하나(서로 안 부딪힘). 지움 표시 = id 로 **voided_at is null 일 때만** 조건부 update
--      (voided_at·voided_by·void_reason 를 **같은 문장**에서 — 아래 검사가 voided_by 빈 지움을 막음).
--      0줄 바뀜 = 이미 지운 줄(또는 없는 줄) → "이미 지웠어요". 고치기는 없음.
--   3) **거래처 연결은 지우기 막음(on delete restrict)** — 점검 기록이 있는 거래처를 계약관리에서 지우면 23503(연결 위반)이 납니다
--      (PGlite 17 로 시험함 — restrict 라도 23001 이 아니라 23503).
--      거래처 지우기 쪽 안내 글(app/contracts/actions.ts friendly — 23001·23503)에 "점검 기록"을 더할 것.
--      없는 거래처 id 로 넣으면 23503 → 화면 "거래처를 다시 열어 주세요".
--   4) unit_count = 그때 임대 중 유지보수 줄 수를 **서버가 셈**(화면 값 안 믿음). works 를 못 읽으면 null(0 이 아님).
--   5) visited_on 은 한국 날짜(Asia/Seoul) YYYY-MM-DD. **미래 날짜는 앱이 거절**(DB 는 2020-01-01 이후만 봄).
--   6) memo 의 라이선스 키·비밀번호 꼴은 앱이 거절(secretIn). DB 는 길이만 봄.
--   7) 문자열 칸에 null 을 보내면 23502. 길이·꼴(아래 검사)을 넘으면 23514 → 넣기 전에 앱이 먼저 검사.
--   8) 목록·창에서 읽을 때는 voided_at is null 인 줄만(지운 줄은 수만 셈). 거래처마다 최근 50줄(색인 it_pcm_visits_client_visited_idx).
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 정말 지워야 할 때 팀장과 확인하고 sql-review 를 거친 뒤 한 번만.
--   !! 지우면 모든 거래처의 점검 기록(언제·누가·메모)이 영구히 사라집니다. 먼저 Table Editor 에서 CSV 로 내보내 두세요
--      (거래처·사람 이름이 들어 있으니 다 쓴 뒤 지우세요). !!
--   drop table if exists public.it_pcm_visits;
--   notify pgrst, 'reload schema';
--   (public.set_updated_at() 함수는 다른 표 20여 개가 같이 쓰므로 지우지 않습니다. 거래처 표 it_contract_clients 는 그대로.)
-- ==================================================================


-- ------------------------------------------------------------------
-- 먼저 확인 — 아무것도 바꾸기 전에(읽기만). 같은 이름이 이미 다른 모양으로 있으면 쉬운 말로 멈춤
--   (가) 가리킬 거래처 표 it_contract_clients 가 있나(22번)
--   (나) 이름이 표가 아닌 것(뷰 등)으로 있으면
--   (다) 표가 이미 있으면 칸 이름·종류(create table if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뜀)
--   (라) 쓰려는 색인 이름이 다른 것에 쓰여 있으면
--   (마) 표가 이미 있으면 거래처 연결(it_pcm_visits_client_id_fkey)이 "it_contract_clients(id) 를 가리키고 지우기 막음" 모양인지
--        — 연쇄 지우기(cascade)·비우기(set null)면 거래처를 지울 때 점검 기록이 조용히 사라지거나 고아가 됨
-- ------------------------------------------------------------------
do $$
declare
  bad text;
  rk  "char";
begin
  -- (가)
  if to_regclass('public.it_contract_clients') is null then
    raise exception '계약관리 거래처 표(it_contract_clients)가 아직 없어요 — 순서표 22번(contracts_schema.sql 본문)을 먼저 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  -- (나)
  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_pcm_visits');
  if rk is not null and rk not in ('r', 'p') then
    raise exception 'it_pcm_visits 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (다) 칸 이름·종류(이미 있는 표만 봄)
  select string_agg(w.col
           || coalesce(' (지금: ' || format_type(a.atttypid, a.atttypmod) || ')', ' (칸 없음)'),
           ', ' order by w.ord)
    into bad
    from (values
      ( 1, 'id',          'uuid'),
      ( 2, 'client_id',   'uuid'),
      ( 3, 'client_name', 'text'),
      ( 4, 'visited_on',  'date'),
      ( 5, 'checker',     'text'),
      ( 6, 'memo',        'text'),
      ( 7, 'unit_count',  'integer'),
      ( 8, 'created_by',  'text'),
      ( 9, 'created_at',  'timestamp with time zone'),
      (10, 'updated_at',  'timestamp with time zone'),
      (11, 'voided_at',   'timestamp with time zone'),
      (12, 'voided_by',   'text'),
      (13, 'void_reason', 'text')
    ) as w(ord, col, typ)
    left join pg_attribute a
      on a.attrelid = to_regclass('public.it_pcm_visits')
     and a.attname = w.col and a.attnum > 0 and not a.attisdropped
   where to_regclass('public.it_pcm_visits') is not null
     and (a.attname is null or format_type(a.atttypid, a.atttypmod) <> w.typ);

  if bad is not null then
    raise exception '점검 기록 표(it_pcm_visits)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;

  -- (라) 색인 이름이 다른 표에 쓰여 있으면(표가 아직 없는데 이 이름이 있으면 남의 것)
  for bad in
    select v.idx from (values
      ('it_pcm_visits_client_visited_idx'),
      ('it_pcm_visits_visited_idx')
    ) as v(idx)
    where to_regclass('public.' || v.idx) is not null
      and (to_regclass('public.it_pcm_visits') is null
           or not exists (select 1 from pg_index i
                           where i.indexrelid = to_regclass('public.' || v.idx)
                             and i.indrelid   = to_regclass('public.it_pcm_visits')))
  loop
    raise exception '% 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end loop;

  -- (마) 거래처 연결 모양(이미 있는 표만 봄) — 이름이 맞고 · 연결(f) · it_contract_clients 를 가리키고 · 지우기 막음(restrict = 'r')
  --      + 이 표에서 나가는 연결 중 연쇄 지우기·비우기('c'·'n'·'d')가 하나도 없음
  if to_regclass('public.it_pcm_visits') is not null then
    if not exists (
         select 1 from pg_constraint k
          where k.conrelid = to_regclass('public.it_pcm_visits')
            and k.conname  = 'it_pcm_visits_client_id_fkey'
            and k.contype  = 'f'
            and k.confrelid = to_regclass('public.it_contract_clients')
            and k.confdeltype = 'r')
       or exists (
         select 1 from pg_constraint k
          where k.conrelid = to_regclass('public.it_pcm_visits')
            and k.contype  = 'f'
            and k.confdeltype in ('c', 'n', 'd')) then
      raise exception '점검 기록 표(it_pcm_visits)의 거래처 연결이 "지우기 막음(on delete restrict)" 모양이 아니에요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;
end
$$;


-- ------------------------------------------------------------------
-- 점검 기록 — 점검 한 번 = 한 줄. lib/contracts/pcmVisits.ts 만 읽고 씀. 진짜 삭제 없음(지움 표시 = voided_at).
--   줄의 일생: insert(id = 창을 열 때 브라우저가 만든 값) → (잘못 적었으면) voided_at·voided_by·void_reason 를 한 번 채움.
--   고치기 없음 — 지우고 다시 적기.
-- ------------------------------------------------------------------
create table if not exists public.it_pcm_visits (
  -- **default 없음(일부러)** — 창을 열 때 브라우저가 만든 uuid. 두 번 눌러도 23505 → 같은 한 줄
  id           uuid not null
               constraint it_pcm_visits_pkey primary key,

  -- 거래처 — **on delete restrict**: 점검 기록이 있는 거래처는 지울 수 없음(기록이 고아가 되거나 같이 사라지지 않게)
  client_id    uuid not null
               constraint it_pcm_visits_client_id_fkey
               references public.it_contract_clients (id) on delete restrict,
  client_name  text not null,                     -- 그때 거래처 이름 사본(1~200자, 빈 글자 금지) — 거래처 이름이 바뀌어도 그때 모습

  visited_on   date not null,                     -- 점검한 날(한국 날짜, 2020-01-01 이후 — 미래 날짜는 앱이 거절)
  checker      text not null,                     -- 점검한 사람(1~20자, 빈 글자 금지) — 로그인 이름 → 없으면 적은 이름. 본인 확인 아님
  memo         text not null default '',          -- 메모(1,000자) — 라이선스 키·비밀번호 꼴은 앱이 거절
  unit_count   integer,                           -- 그때 임대 중 유지보수 줄 수(0~9999, 서버가 셈) — **null = works 를 못 읽음**(0 과 다름)

  created_by   text not null default '',          -- 적은 사람(40자)
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(), -- 트리거가 모든 update 에서 갱신(지움 표시 때)

  -- 지움 표시(목록에서 빠짐, 줄은 남음). 셋을 같은 update 에서 한 번 채움
  voided_at    timestamptz,
  voided_by    text not null default '',          -- (40자) 지운 사람 — voided_at 이 있으면 빈 글자 금지(아래 검사)
  void_reason  text not null default ''           -- (200자) 지운 이유
);


-- ------------------------------------------------------------------
-- 검사 — 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션 → 중간에 멈추면 이 블록이 만든 검사도 전부 원래대로).
-- 글자 수는 char_length(한글 한 글자 = 1) — 앱(JS .length)과 같은 셈.
-- ------------------------------------------------------------------
do $$
declare
  r record;
begin
  -- 검사 이름이 검사 아닌 것(열쇠·연결)으로 쓰였으면 멈춤(아래 drop constraint if exists 가 그것을 지우지 않게)
  for r in
    select * from (values
      ('it_pcm_visits_client_name_len'),
      ('it_pcm_visits_visited_on_range'),
      ('it_pcm_visits_checker_len'),
      ('it_pcm_visits_unit_count_range'),
      ('it_pcm_visits_lengths'),
      ('it_pcm_visits_void_shape')
    ) as v(con)
  loop
    if exists (select 1 from pg_constraint k
                where k.conrelid = to_regclass('public.it_pcm_visits')
                  and k.conname = r.con and k.contype <> 'c') then
      raise exception 'it_pcm_visits 에 % 라는 다른 제약(열쇠·연결 등)이 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', r.con;
    end if;
  end loop;

  -- 거래처 이름 사본: 1~200자 · 공백만은 안 됨
  alter table public.it_pcm_visits drop constraint if exists it_pcm_visits_client_name_len;
  alter table public.it_pcm_visits add constraint it_pcm_visits_client_name_len
    check (char_length(client_name) between 1 and 200 and btrim(client_name) <> '');

  -- 점검한 날: 2020-01-01 이후(미래 날짜는 앱이 거절 — DB 는 "오늘"을 모름)
  alter table public.it_pcm_visits drop constraint if exists it_pcm_visits_visited_on_range;
  alter table public.it_pcm_visits add constraint it_pcm_visits_visited_on_range
    check (visited_on >= date '2020-01-01');

  -- 점검한 사람: 1~20자 · 공백만은 안 됨(누가 점검했는지 모르는 줄을 만들지 않음)
  alter table public.it_pcm_visits drop constraint if exists it_pcm_visits_checker_len;
  alter table public.it_pcm_visits add constraint it_pcm_visits_checker_len
    check (char_length(checker) between 1 and 20 and btrim(checker) <> '');

  -- 그때 대수: 비었거나(works 못 읽음) 0~9999
  alter table public.it_pcm_visits drop constraint if exists it_pcm_visits_unit_count_range;
  alter table public.it_pcm_visits add constraint it_pcm_visits_unit_count_range
    check (unit_count is null or unit_count between 0 and 9999);

  -- 길이만 봅니다(꼴은 안 봄). memo 에는 현장 이야기가 들어감 — 로그 금지
  alter table public.it_pcm_visits drop constraint if exists it_pcm_visits_lengths;
  alter table public.it_pcm_visits add constraint it_pcm_visits_lengths
    check (char_length(memo) <= 1000
           and char_length(void_reason) <= 200
           and char_length(created_by) <= 40
           and char_length(voided_by) <= 40);

  -- 지움 표시는 누가 지웠는지와 같이(설계 §3-4)
  alter table public.it_pcm_visits drop constraint if exists it_pcm_visits_void_shape;
  alter table public.it_pcm_visits add constraint it_pcm_visits_void_shape
    check (voided_at is null or btrim(voided_by) <> '');
end
$$;


-- ------------------------------------------------------------------
-- 색인
-- ------------------------------------------------------------------
-- 거래처 창의 점검 기록 목록(최근 50) · 목록의 "마지막 점검일" · 거래처를 지우려 할 때 연결(restrict)이 이 색인으로 찾음
create index if not exists it_pcm_visits_client_visited_idx
  on public.it_pcm_visits (client_id, visited_on desc);

-- 날짜로 훑기(최근 점검 전체)
create index if not exists it_pcm_visits_visited_idx
  on public.it_pcm_visits (visited_on desc);


-- ------------------------------------------------------------------
-- updated_at 자동 갱신(supabase/schema.sql 의 것과 내용이 똑같음)
-- ------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists it_pcm_visits_set_updated_at on public.it_pcm_visits;
create trigger it_pcm_visits_set_updated_at
  before update on public.it_pcm_visits
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근.
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated·service_role 권한을 자동으로 주므로 명시적으로 회수.)
-- 진짜 삭제 없음 → service_role 도 전부 거둔 뒤 select·insert·update 만 다시 줌(delete·truncate 없음). 시퀀스 없음.
-- ------------------------------------------------------------------
alter table public.it_pcm_visits enable row level security;

revoke all on table public.it_pcm_visits from anon, authenticated, service_role;

grant select, insert, update on table public.it_pcm_visits to service_role;


comment on table  public.it_pcm_visits             is 'PC 유지보수 점검 기록 — 점검 한 번 = 한 줄. 진짜 삭제 없음(voided_at 지움 표시), 고치기 없음. lib/contracts/pcmVisits.ts 만 읽고 씀 — 서버만. 거래처·사람 이름·메모는 로그 금지';
comment on column public.it_pcm_visits.id          is '창을 열 때 브라우저가 만든 uuid(default 없음) — 두 번 눌러도 23505 → 같은 한 줄';
comment on column public.it_pcm_visits.client_id   is '거래처 it_contract_clients(id) — on delete restrict(점검 기록이 있는 거래처는 못 지움 — 23503)';
comment on column public.it_pcm_visits.client_name is '그때 거래처 이름 사본(1~200자)';
comment on column public.it_pcm_visits.visited_on  is '점검한 날(한국 날짜, 2020-01-01 이후 — 미래 날짜는 앱이 거절)';
comment on column public.it_pcm_visits.checker     is '점검한 사람(1~20자) — 본인 확인이 아님. 권한 판단에 쓰지 말 것';
comment on column public.it_pcm_visits.memo        is '메모(1,000자) — 라이선스 키·비밀번호 꼴은 앱이 거절. 로그 금지';
comment on column public.it_pcm_visits.unit_count  is '그때 임대 중 유지보수 줄 수(서버가 셈). null = works 를 못 읽음(0 과 다름)';
comment on column public.it_pcm_visits.voided_at   is '지움 표시(목록에서 빠짐, 줄은 남음) — voided_at is null 조건부 update 로 한 번만. voided_by 와 같은 문장에서';

notify pgrst, 'reload schema';


-- ------------------------------------------------------------------
-- 확인 — 이름·개수만(값 없음, 표 안의 줄은 한 줄도 안 읽음). "확인" 칸이 '맞음' 이면 끝.
--   기대: 칸 13 · 검사 6 · 색인 3(기본 열쇠 + 2) · 트리거 1 · RLS 켬 · 정책 0 · anon·authenticated 권한 0 ·
--         서버 권한 INSERT,SELECT,UPDATE(지우기 없음) · 거래처 연결 = 지우기 막음
-- ------------------------------------------------------------------
select x."칸", x."검사", x."색인", x."트리거", x."RLS", x."정책", x."anon·authenticated 권한", x."서버 권한", x."거래처 연결",
       case when x."칸" = 13 and x."검사" = 6 and x."색인" = 3 and x."트리거" = 1 and x."RLS" and x."정책" = 0
                 and x."anon·authenticated 권한" = 0 and x."서버 권한" = 'INSERT,SELECT,UPDATE'
                 and x."거래처 연결" = '지우기 막음'
            then '맞음' else '팀장에게 알려 주세요' end as "확인"
  from (
    select (select count(*) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as "칸",
           (select count(*) from pg_constraint k where k.conrelid = c.oid and k.contype = 'c')                    as "검사",
           (select count(*) from pg_index i where i.indrelid = c.oid)                                             as "색인",
           (select count(*) from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal)                     as "트리거",
           c.relrowsecurity                                                                                       as "RLS",
           (select count(*) from pg_policy p where p.polrelid = c.oid)                                            as "정책",
           (select count(*)
              from aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) as e
              join pg_roles ro on ro.oid = e.grantee
             where ro.rolname in ('anon', 'authenticated'))                                                       as "anon·authenticated 권한",
           (select coalesce(string_agg(e.privilege_type, ',' order by e.privilege_type), '')
              from aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) as e
              join pg_roles ro on ro.oid = e.grantee
             where ro.rolname = 'service_role')                                                                   as "서버 권한",
           (select case k.confdeltype when 'r' then '지우기 막음' else '다른 모양' end
              from pg_constraint k
             where k.conrelid = c.oid and k.conname = 'it_pcm_visits_client_id_fkey')                             as "거래처 연결"
      from pg_class c
     where c.oid = to_regclass('public.it_pcm_visits')
  ) as x;
