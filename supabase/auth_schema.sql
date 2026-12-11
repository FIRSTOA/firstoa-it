-- ==================================================================
-- 그룹웨어 로그인 기록 — 표 1개 it_auth_sessions (2026-12-11)
--
-- 목적(쉬운 말):
--   퍼스트전산 그룹웨어로 로그인(SSO)할 때마다 "누가 언제 들어왔고, 언제 로그아웃했나"를 한 줄씩 남기는 기록 표입니다.
--     it_auth_sessions  로그인 한 번 = 한 줄(id = 로그인 쿠키 안의 sid). 로그아웃하면 그 줄에 revoked_at·revoked_reason 을 한 번 적음.
--   ①단계에서는 **기록용뿐**입니다 — 문지기(middleware)·서버는 로그인했는지 판단할 때 이 표를 읽지 않습니다
--   (판단은 서명 쿠키로만 — 설계 G9·G16). 사람 한 명만 끊기·로그인 기록 보는 화면은 ②단계.
--   설계: docs/tasks/2026-12-11-groupware-login.md (맨 위 사용자 답 Q1·Q2 → 결정 G16 → §7 데이터 설계). 순서표 42번.
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다.
--    그룹웨어·영업웹·CS 앱·카톡 메신저 쪽 Supabase 에서 실행하지 마세요 — 거기엔 아무것도 만들지 않습니다. !!
--
-- 실행 방법: Supabase SQL Editor → New query 에 이 파일 전체를 붙여넣고 Run, 한 번. 앱 배포 전·후 아무 때나.
--
-- 실행 전에도 앱이 도나요: 네.
--   · 지금 돌고 있는 앱은 이 표를 모릅니다 — 먼저 실행해도 그대로입니다.
--   · 로그인 판이 이 SQL 보다 먼저 배포돼도 **로그인·로그아웃은 됩니다**(설계 G16) — 기록 줄만 안 남고
--     서버 로그 [auth] 에 code 만 남음(표 없음 = 42P01 또는 PGRST205). 그 밖의 DB 오류가 나도 로그인을 막지 않습니다.
--   · 그래서 SQL 실행 순서에 로그인이 묶이지 않습니다 — 시험 날(설계 §8-3) 아무 때나 실행하면 됩니다.
--
-- 먼저 있어야 하는 것: 없음 — 다른 표를 가리키지 않고, updated_at 칸·트리거도 없습니다
--   (줄은 insert 한 번 + 로그아웃 때 update 한 번뿐 — public.set_updated_at() 함수를 쓰지도 만들지도 않음).
--
-- 여러 번 실행해도 안전합니다: create table if not exists / create index if not exists /
--   검사(check)는 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션 — 틈 없음, 중간에 실패하면 그 블록 전부 원래대로).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 검사를 같은 이름으로 지우고 바로 다시 만드는 줄
--   (drop constraint if exists)과 아래 되돌리기 예시 글자 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
-- 맨 앞 확인에서 **아무것도 바꾸기 전에** 쉬운 말로 멈추는 경우: 이 이름이 표가 아닌 것(뷰 등)으로 있음 ·
--   표가 이미 다른 모양(칸·기본 열쇠)으로 있음 · 색인·열쇠 이름이 다른 것에 쓰여 있음 · 검사 이름이 검사 아닌 것(열쇠 등)에 쓰여 있음.
-- 데이터를 바꾸는 문장 없음(insert·update·delete 없음). 기존 표는 건드리지 않습니다.
-- 새 표라 칸은 create table 안에만 있습니다 — 나중에 칸을 더할 땐 이 파일 맨 끝에 블록(add column if not exists)으로.
-- 표 이름 상수(lib/supabase/server.ts AUTH_SESSIONS_TABLE)는 이 파일이 아니라 개발실이 더합니다.
--
-- 보안: 다른 it_* 대장과 같은 모델 — RLS 켜고 정책 없음 + anon·authenticated 권한 회수 → 서버(관리자 키, service_role)로만.
--   정책·grant·뷰·함수를 만들지 않습니다. 기본 열쇠가 uuid(앱이 정함)라 번호 시퀀스가 없어 시퀀스 권한 회수는 필요 없습니다.
--   들어가는 것: 그룹웨어 사람 열쇠(sub)·아이디·이름·사번·부서·직급·권한(role)·로그인/끝/로그아웃 시각·기기 꼴('iPhone · Safari')·IP 해시.
--   **안 들어가는 것**: 이메일 · IP 원문(ip_hash = 세션 비밀에서 뽑은 열쇠로 HMAC 한 값만) · 그룹웨어 token · 쿠키 값 · 비밀번호(우리는 받지도 않음).
--   이름·사번·부서는 개인정보 → 서버 로그·오류 문구·응답에 값을 넣지 말 것(code 만).
--   특히 23514·23505 오류의 details("Failing row contains (…)")에는 줄 값이 통째로 들어 있음.
--   Supabase 관리 화면에 들어가는 사람은 이 표를 볼 수 있습니다(다른 대장과 같음).
--
-- 앱이 지킬 약속(이 파일이 막지 못하는 코드 쪽 — lib/auth/sessionStore.ts **한 곳만** 이 표를 읽고 씀):
--   · 넣기 = 콜백(/auth/callback)에서 그룹웨어 userinfo 가 ok 이고 세션 쿠키를 만들 때 insert 한 번.
--     id = 쿠키 안 sid(randomUUID — 기본값을 일부러 두지 않음: 빼먹으면 23502), expires_at = 쿠키 exp 와 같은 시각,
--     created_at 은 보내지 않음(DB 의 now()). 표가 없거나(42P01/PGRST205) 다른 오류여도 **로그인은 계속**(로그 [auth] code 만).
--   · 글자 칸은 넣기 전에 앱이 한도대로 자름(아래 검사 — 넘으면 23514 로 기록만 실패). null 을 보내면 23502(revoked_at 만 null 허용).
--     sub 는 1~100자(빈 값이면 세션을 만들지 않음), role 은 ADMIN·MANAGER·STAFF 셋 밖이면 'STAFF'(가장 좁게)로 넣고 로그 role_unknown.
--     device = 계약 잠금 shortDevice 와 같은 꼴(60자). ip_hash = HMAC 16진수(64자까지) — **IP 원문을 이 칸이나 다른 칸에 넣지 말 것**.
--     이메일은 그룹웨어가 주더라도 저장하지 않음(칸 없음).
--   · 로그아웃 = update … set revoked_at = <지금>, revoked_reason = 'logout' where id = <sid> and revoked_at is null
--     — 두 칸을 **같은 update 에서**(검사 it_auth_sessions_revoked_pair — 하나만 바꾸면 23514). 두 번 눌러도 처음 값 그대로.
--     실패해도 로그아웃(쿠키 지우기)은 진행(설계 G25). revoked_reason 'admin' 은 ②단계(사람 한 명 끊기) 자리 — ①에선 안 씀.
--   · ①에서 읽는 곳 없음(문지기·서버 판단에 안 씀). ②에서 읽을 땐 필요한 칸만 + .order().range() 페이지(한 번에 1000줄 한도).
--   · 진짜 삭제 없음(①) — 이 표에 delete 를 쓰는 코드를 만들지 말 것. 1년 지난 줄 정리는 ②에서 따로(어림 1년 260줄).
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 정말 지워야 할 때 팀장과 확인하고 sql-review 를 거친 뒤 한 번만.
--   표를 지워도 로그인·로그아웃은 그대로 됩니다(위 "실행 전에도 앱이 도나요"와 같은 상태 — 기록만 안 남음).
--   !! 표를 지운다고 로그인한 사람이 끊기지 않습니다(①은 쿠키 서명만 봄) — 모두 다시 로그인시키려면 설계 G12(SESSION_NOT_BEFORE 커밋). !!
--   !! 지우면 누가 언제 로그인·로그아웃했는지 기록이 영구히 사라집니다.
--      데이터가 있으면 먼저 Table Editor 에서 it_auth_sessions 를 CSV 로 내보내 두세요(이름·사번·부서가 들어 있으니 다 쓴 뒤 지우세요). !!
--   먼저 셈: select count(*) from public.it_auth_sessions;
--   drop table if exists public.it_auth_sessions;
--   notify pgrst, 'reload schema';
--   (색인·검사는 표와 같이 지워짐. 이 표를 가리키는 다른 표 없음.)
-- ==================================================================


-- ------------------------------------------------------------------
-- 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤, 읽기만)
--   (가) 이 이름이 표가 아닌 것(뷰 등)으로 있나
--   (나) 표가 이미 있으면(create table if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뜀)
--        칸 모양(종류 · not null · 기본값 있음/없음 — 둘 다 봄) · 기본 열쇠(id)
--   (다) 색인·열쇠 이름이 다른 것에 쓰였나(보통 색인이라 모양이 달라도 빠르기만 달라짐 — 이름만 봄)
--   (라) 아래에서 "지우고 다시 만들" 검사 이름이 이 표에서 검사 아닌 것(열쇠·연결 등)에 쓰였나 — 그것을 지우지 않게
--   처음 실행이면 표가 없어 (나)·(라)는 건너뜀. 다시 실행이면 이 파일이 만든 모양이라 늘 통과.
--   (나중 블록이 칸을 더해도 그대로 통과 — 여기 목록의 칸만 봄)
-- ------------------------------------------------------------------
do $$
declare
  bad text;
  rk  "char";
  ix  record;
begin
  -- (가) 같은 이름이 표가 아닌 것으로
  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_auth_sessions');
  if rk is not null and rk not in ('r', 'p') then
    raise exception 'it_auth_sessions 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (나) 로그인 기록 표
  if to_regclass('public.it_auth_sessions') is not null then
    bad := null;
    -- 기본값은 "있어야 함/없어야 함" 둘 다 봄 — 예: id·expires_at·role 에 기본값이 있으면 앱이 빼먹어도 조용히 들어감
    select string_agg(
             w.col || coalesce(
               ' (지금: ' || format_type(a.atttypid, a.atttypmod)
                 || case when a.attnotnull then ' not null' else '' end
                 || case when a.atthasdef then ' default' else '' end || ')',
               ' (칸 없음)'),
             ', ' order by w.ord)
      into bad
      from (values
        ( 1, 'id',             'uuid',                     true,  false),
        ( 2, 'sub',            'text',                     true,  false),
        ( 3, 'username',       'text',                     true,  true ),
        ( 4, 'name',           'text',                     true,  true ),
        ( 5, 'emp_no',         'text',                     true,  true ),
        ( 6, 'department',     'text',                     true,  true ),
        ( 7, 'position',       'text',                     true,  true ),
        ( 8, 'role',           'text',                     true,  false),
        ( 9, 'created_at',     'timestamp with time zone', true,  true ),
        (10, 'expires_at',     'timestamp with time zone', true,  false),
        (11, 'revoked_at',     'timestamp with time zone', false, false),
        (12, 'revoked_reason', 'text',                     true,  true ),
        (13, 'device',         'text',                     true,  true ),
        (14, 'ip_hash',        'text',                     true,  true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = 'public.it_auth_sessions'::regclass
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or a.atthasdef  <> w.def;

    if bad is not null then
      raise exception '로그인 기록 표(it_auth_sessions)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    -- 기본 열쇠 = id(쿠키 sid — 같은 sid 로 두 번 넣으면 23505)
    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = 'public.it_auth_sessions'::regclass and c.contype = 'p' and c.conkey = array[a.attnum]) then
      raise exception '로그인 기록 표(it_auth_sessions)에 기본 열쇠(id)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;

  -- (다) 색인·열쇠 이름: 있으면 이 표의 색인이어야 함(표가 없는데 이 이름이 있으면 다른 것 — 그대로 두면 아래 만들기가 중간에 실패)
  for ix in
    select * from (values
      ('it_auth_sessions_pkey'),
      ('it_auth_sessions_sub_created_idx'),
      ('it_auth_sessions_created_idx')
    ) as v(name)
  loop
    if to_regclass('public.' || ix.name) is not null
       and not exists (select 1 from pg_index i
                        where i.indexrelid = to_regclass('public.' || ix.name)
                          and i.indrelid   = to_regclass('public.it_auth_sessions')) then
      raise exception '% 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', ix.name;
    end if;
  end loop;

  -- (라) 검사 이름이 이 표에서 검사 아닌 종류로 쓰였으면 멈춤(아래 drop constraint if exists 가 그것을 지우지 않게)
  if to_regclass('public.it_auth_sessions') is not null then
    bad := null;
    select string_agg(k.conname, ', ' order by k.conname)
      into bad
      from pg_constraint k
     where k.conrelid = 'public.it_auth_sessions'::regclass
       and k.contype <> 'c'
       and k.conname in (
         'it_auth_sessions_sub_len',
         'it_auth_sessions_username_len',
         'it_auth_sessions_name_len',
         'it_auth_sessions_emp_no_len',
         'it_auth_sessions_department_len',
         'it_auth_sessions_position_len',
         'it_auth_sessions_role_values',
         'it_auth_sessions_revoked_reason_values',
         'it_auth_sessions_device_len',
         'it_auth_sessions_ip_hash_len',
         'it_auth_sessions_expires_after_created',
         'it_auth_sessions_revoked_pair');

    if bad is not null then
      raise exception '로그인 기록 표(it_auth_sessions)에 검사 이름과 같은 이름의 다른 제약(열쇠·연결 등)이 있어요 — %: 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;
  end if;
end
$$;


-- ------------------------------------------------------------------
-- 로그인 기록 — 로그인 한 번 = 한 줄. lib/auth/sessionStore.ts 만 읽고 씀.
--    넣기 = 콜백에서 insert 한 번, 로그아웃 = revoked_at·revoked_reason 을 같은 update 한 번. updated_at 칸·트리거 없음(설계 §7).
--    문자열 칸은 not null default ''(다른 대장처럼 — 빈 값은 ''). null 을 보내면 23502.
-- ------------------------------------------------------------------
create table if not exists public.it_auth_sessions (
  -- 쿠키 안 sid — 앱이 randomUUID 로 정함. 기본값을 일부러 두지 않음(빼먹으면 23502 — 쿠키와 다른 id 의 줄이 생기지 않게)
  id              uuid not null
                  constraint it_auth_sessions_pkey primary key,
  sub             text not null,                      -- 그룹웨어 사람 열쇠(1~100자 — 검사). 기본값 없음(빈 값이면 앱이 세션을 안 만듦)
  username        text not null default '',           -- 그룹웨어 아이디(100자)
  name            text not null default '',           -- 이름(50자) — 개인정보, 로그 금지
  emp_no          text not null default '',           -- 사번(30자) — ② 인사DB 잇기용, 쿠키엔 안 넣음
  department      text not null default '',           -- 부서(50자) — 그룹웨어 글자 그대로
  position        text not null default '',           -- 직급(50자)
  role            text not null,                      -- ADMIN · MANAGER · STAFF(검사 — 셋 밖이면 앱이 STAFF 로). 기본값 없음
  created_at      timestamptz not null default now(), -- 로그인한 때(앱은 안 보냄 — DB 시각)
  expires_at      timestamptz not null,               -- 로그인이 끝나는 때 = 쿠키 exp(7일 뒤 새벽 4시 한국 — 설계 Q2·G11). 기본값 없음
  revoked_at      timestamptz,                        -- 로그아웃한 때(아직이면 null)
  revoked_reason  text not null default '',           -- '' 아직 · logout 로그아웃 · admin(② — 사람 한 명 끊기)
  device          text not null default '',           -- 'iPhone · Safari' 꼴(60자 — 계약 잠금 shortDevice 와 같은 모양)
  ip_hash         text not null default ''            -- IP 를 HMAC 한 값(64자까지 — 세션 비밀에서 뽑은 열쇠). IP 원문 칸은 없음
);


-- ------------------------------------------------------------------
-- 검사 — 설계 §7 의 check 들 그대로, 이름을 붙여 같은 이름으로 지우고 다시 만듦
--   (한도·값 목록을 바꾸면 이 파일 맨 끝에 새 블록으로 같은 이름을 지우고 다시 — 앱 lib/auth/sessionStore.ts 의 자르기 한도와 같이).
-- DO 블록 하나 = 한 트랜잭션 → 지우고 다시 만드는 사이에 검사 없는 틈이 없고, 중간에 실패하면 전부 원래대로.
-- 글자 수는 char_length(한글 한 글자 = 1).
-- ------------------------------------------------------------------
do $$
begin
  alter table public.it_auth_sessions drop constraint if exists it_auth_sessions_sub_len;
  alter table public.it_auth_sessions add constraint it_auth_sessions_sub_len
    check (char_length(sub) between 1 and 100);

  alter table public.it_auth_sessions drop constraint if exists it_auth_sessions_username_len;
  alter table public.it_auth_sessions add constraint it_auth_sessions_username_len
    check (char_length(username) <= 100);

  alter table public.it_auth_sessions drop constraint if exists it_auth_sessions_name_len;
  alter table public.it_auth_sessions add constraint it_auth_sessions_name_len
    check (char_length(name) <= 50);

  alter table public.it_auth_sessions drop constraint if exists it_auth_sessions_emp_no_len;
  alter table public.it_auth_sessions add constraint it_auth_sessions_emp_no_len
    check (char_length(emp_no) <= 30);

  alter table public.it_auth_sessions drop constraint if exists it_auth_sessions_department_len;
  alter table public.it_auth_sessions add constraint it_auth_sessions_department_len
    check (char_length(department) <= 50);

  alter table public.it_auth_sessions drop constraint if exists it_auth_sessions_position_len;
  alter table public.it_auth_sessions add constraint it_auth_sessions_position_len
    check (char_length(position) <= 50);

  -- 그룹웨어 권한 세 값(설계 §7) — 셋 밖이면 앱이 'STAFF'(가장 좁게)로 바꿔 넣음
  alter table public.it_auth_sessions drop constraint if exists it_auth_sessions_role_values;
  alter table public.it_auth_sessions add constraint it_auth_sessions_role_values
    check (role in ('ADMIN', 'MANAGER', 'STAFF'));

  -- '' 아직 · logout 로그아웃 · admin(② 사람 한 명 끊기)
  alter table public.it_auth_sessions drop constraint if exists it_auth_sessions_revoked_reason_values;
  alter table public.it_auth_sessions add constraint it_auth_sessions_revoked_reason_values
    check (revoked_reason in ('', 'logout', 'admin'));

  alter table public.it_auth_sessions drop constraint if exists it_auth_sessions_device_len;
  alter table public.it_auth_sessions add constraint it_auth_sessions_device_len
    check (char_length(device) <= 60);

  alter table public.it_auth_sessions drop constraint if exists it_auth_sessions_ip_hash_len;
  alter table public.it_auth_sessions add constraint it_auth_sessions_ip_hash_len
    check (char_length(ip_hash) <= 64);

  -- 끝나는 때는 로그인한 때보다 뒤
  alter table public.it_auth_sessions drop constraint if exists it_auth_sessions_expires_after_created;
  alter table public.it_auth_sessions add constraint it_auth_sessions_expires_after_created
    check (expires_at > created_at);

  -- 로그아웃 시각 있음 ⇔ 이유 있음(두 칸을 같은 update 에서 — 하나만 바꾸면 23514)
  alter table public.it_auth_sessions drop constraint if exists it_auth_sessions_revoked_pair;
  alter table public.it_auth_sessions add constraint it_auth_sessions_revoked_pair
    check ((revoked_at is null) = (revoked_reason = ''));
end
$$;


-- ------------------------------------------------------------------
-- 색인(설계 §7 — 둘). ①에선 읽는 곳이 없지만 ②(사람별 기록·최근 로그인 보기)를 위해 미리.
--   사람별 최근 로그인(sub = … order by created_at desc) · 전체 최근 로그인(order by created_at desc).
--   로그아웃 update 는 기본 열쇠(id) 색인으로 찾음.
-- ------------------------------------------------------------------
create index if not exists it_auth_sessions_sub_created_idx on public.it_auth_sessions (sub, created_at desc);
create index if not exists it_auth_sessions_created_idx     on public.it_auth_sessions (created_at desc);


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근(다른 it_* 대장과 같은 방식).
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated 권한을 자동으로 주므로 명시적으로 회수. 시퀀스 없음 — 회수할 것 없음)
-- ------------------------------------------------------------------
alter table public.it_auth_sessions enable row level security;

revoke all on table public.it_auth_sessions from anon, authenticated;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on table  public.it_auth_sessions                is '그룹웨어 로그인 기록 — 로그인 한 번 = 한 줄(①: 기록용, 문지기·서버 판단에 안 씀). lib/auth/sessionStore.ts 만 읽고 씀. 이메일·IP 원문·token 없음. 진짜 삭제 없음';
comment on column public.it_auth_sessions.id             is '쿠키 안 sid(앱이 randomUUID — 기본값 없음)';
comment on column public.it_auth_sessions.sub            is '그룹웨어 사람 열쇠(1~100자)';
comment on column public.it_auth_sessions.username       is '그룹웨어 아이디(100자)';
comment on column public.it_auth_sessions.name           is '이름(50자) — 개인정보, 로그·응답 금지';
comment on column public.it_auth_sessions.emp_no         is '사번(30자) — ② 인사DB 잇기용, 쿠키엔 안 넣음. 개인정보';
comment on column public.it_auth_sessions.department     is '부서(50자) — 그룹웨어 글자 그대로';
comment on column public.it_auth_sessions.position       is '직급(50자)';
comment on column public.it_auth_sessions.role           is 'ADMIN · MANAGER · STAFF — 그룹웨어 값이 셋 밖이면 앱이 STAFF 로';
comment on column public.it_auth_sessions.created_at     is '로그인한 때(DB 시각)';
comment on column public.it_auth_sessions.expires_at     is '로그인이 끝나는 때 = 쿠키 exp(7일 뒤 새벽 4시 한국)';
comment on column public.it_auth_sessions.revoked_at     is '로그아웃한 때(아직이면 null) — revoked_reason 과 같은 update 에서';
comment on column public.it_auth_sessions.revoked_reason is '빈 값(아직) · logout · admin(② 사람 한 명 끊기)';
comment on column public.it_auth_sessions.device         is '기기 꼴(iPhone · Safari 등, 60자)';
comment on column public.it_auth_sessions.ip_hash        is 'IP 를 HMAC 한 값(64자까지, 세션 비밀에서 뽑은 열쇠) — IP 원문 없음';

notify pgrst, 'reload schema';
