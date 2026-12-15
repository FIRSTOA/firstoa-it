-- ==================================================================
-- 출고/접수 대장 (구 "IT확인서리스트" 스프레드시트)
--
-- 실행 방법: Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run
-- 여러 번 실행해도 안전합니다 (if not exists).
-- 상태/구분 값은 실제 운영 스프레드시트 기준 자유 텍스트로 두고
-- (오탈자·예외값이 섞여 있었음) DB 단에서 CHECK 로 강제하지 않습니다.
-- ==================================================================

create table if not exists public.it_dispatch_log (
  id             uuid primary key default gen_random_uuid(),
  seq            bigint generated always as identity,

  delivery_date  date,
  received_date  date,
  received_time  text not null default '',
  start_time     text not null default '',
  end_time       text not null default '',
  status         text not null default '접수',
  receiver       text not null default '',
  processor      text not null default '',
  type           text not null default '납품',
  notes          text not null default '',
  company        text not null default '',
  contact        text not null default '',
  item           text not null default '',
  direct_spec    text not null default '',
  asset_id       text not null default '',
  remarks        text not null default '',
  serial_number  text not null default '',

  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists it_dispatch_log_created_at_idx on public.it_dispatch_log (created_at desc, seq desc);
create index if not exists it_dispatch_log_status_idx     on public.it_dispatch_log (status);
create index if not exists it_dispatch_log_type_idx       on public.it_dispatch_log (type);

drop trigger if exists it_dispatch_log_set_updated_at on public.it_dispatch_log;
create trigger it_dispatch_log_set_updated_at
  before update on public.it_dispatch_log
  for each row execute function public.set_updated_at();

-- it_assets 와 동일한 보안 모델: RLS 켜고 정책은 만들지 않음 → service_role 서버 코드만 접근
alter table public.it_dispatch_log enable row level security;


-- ==================================================================
-- 블록 A (2026-12-15) — 내부 출고(확인서 없이 나가는 기기): 받는 곳·기기 목록·재고 반영 기록
--
-- ※ 위(출고/접수 대장 본문 = 순서표 3번)를 이미 실행한 DB 는 **이 블록만** 복사해서
--   SQL Editor 에서 한 번 실행하세요(New query 에 붙여넣고 Run).
--   파일 전체를 다시 실행해도 결과는 같습니다(위쪽은 create table if not exists / create index if not exists /
--   drop trigger if exists + create trigger 라 두 번 실행해도 안전).
--   설계: docs/tasks/2026-12-15-internal-dispatch.md (맨 위 "A-0. 사용자 답(2026-12-15)" 절이 그 아래 A 표·본문보다 우선)
--
-- 왜(쉬운 말): 확인서도 일정도 없이 나가는 기기(사내 지급·임시 대여·급한 교체)를 출고 메뉴에서
--   "언제 · 누구한테 · 어떤 기기 몇 대"로 한 줄 적고, 원하면 그 기기를 IT재고에서도 나간 것으로 바꿉니다.
--   사용자 말: "출고 메뉴에는 접수등록이 아니라 임의로 내부 출고같이 확인서없이 나가는것 출고될수있게 해야해 /
--   날짜와 누구한테 나갔는지 적을수있게하고"
--
-- 무엇(칸 5개 — jsonb 안의 모양은 앱 타입 파일이 기준):
--   out_to           text        not null default '' — 받는 곳(사람·부서·업체 아무거나 자유 글자). 내부 출고 줄만 채움
--   units            jsonb       not null default '[]' — 기기 목록 [{assetId, category, serialNo, fromLocation}]
--                    fromLocation = IT재고에 적기 **직전** 위치 → 잘못 적었을 때 "원래 위치는 OO 였어요" 안내용
--   stock_started_at timestamptz null — 재고 반영을 한 번만 하도록 차지하는 값(시트에 쓰기 **전에** 조건부로 씀)
--   stock_applied    jsonb       not null default '[]' — 재고에 **실제로** 반영된 자산번호 ["<자산번호>", …]
--   stock_issues     jsonb       not null default '[]' — 못 한 기기와 이유 [{assetId, reason, message, at}]
--
-- 새로 만들지 **않는** 것(일부러):
--   · 내부 출고 줄 구분 칸 — 기존 `type`(구분) 칸에 '내부출고' 를 넣어 가립니다. type 은 CHECK 가 없는 자유 글자라
--     기존 줄·정식 납품확인서에서 들어오는 줄(delivery_form_id 가 있는 줄)은 **그대로**입니다.
--     걸러 보기도 이미 있는 색인 it_dispatch_log_type_idx 를 그대로 씁니다 → **새 칸·새 색인 없음**.
--   · 받는 곳이 사내인지 고객인지 가리는 칸(out_scope) — 사용자 답 Q2 "나간건는 무조건 임대중이야" 라
--     위치 글자가 늘 하나뿐이라 필요 없습니다(그 칸을 쓰는 코드도 만들지 않습니다).
--   · 취소 칸 — 처리여부(status)에 이미 '취소' 가 있어서 그것을 씁니다(사용자 답 Q4).
--   · 적은 사람(processor)·나간 날(delivery_date) — 기존 칸을 그대로 씁니다.
--
-- 검사(느슨하게 — 앱이 칸을 더해도 23514 가 안 나게):
--   · units 는 배열([…])이고 한 건 50대까지. **사람이 쓰는 한도 20대는 앱이 막습니다**(친절한 안내 글이 나가야 하고,
--     나중에 한도를 20→30 으로 바꿔도 SQL 을 다시 실행하지 않아도 되게). DB 쪽 50 은 "버그로 수천 대가 들어와
--     목록 읽기(select * 1000줄)가 무거워지는 것"만 막는 넉넉한 안전망입니다.
--   · stock_applied·stock_issues 는 **배열인지만** 봅니다(안의 칸 이름·개수는 안 봄 — 앱이 칸을 더해도 그대로 돎).
--   · out_to 는 200자까지(앱이 먼저 더 짧게 검사). 안의 글자는 안 봅니다.
--   기존 칸·검사·색인·트리거·RLS 는 **하나도 고치거나 지우지 않습니다.**
--
-- 기존 줄(접수·납품·확인서에서 들어온 1,000여 줄): 새 칸은 상수 기본값('' · '[]' · null)으로 보입니다 —
--   값을 넣는 UPDATE 가 없어 표를 다시 쓰지 않고 바로 끝납니다. 데이터를 바꾸는 문장 없음(insert·update·delete 없음).
-- 여러 번 실행해도 안전: add column if not exists / 검사는 같은 이름으로 지우고 다시 만듦
--   (DO 블록 하나 = 한 트랜잭션이라 틈이 없고, 중간에 실패하면 그 블록 전부 원래대로).
-- 같은 이름의 칸이 이미 다른 모양으로 있으면(이 파일 밖에서 만든 것) 아무것도 바꾸기 전에 멈춥니다(맨 앞 확인).
-- 권한: 같은 표라 위의 보안 모델(RLS 켜고 정책 없음)이 새 칸에도 그대로 — 서버 코드(service_role)만 읽고 씁니다.
--   정책·grant 를 만들지 않습니다(블록 끝에서 RLS 를 한 번 더 켜 두기만 — 이미 켜져 있으면 아무 일도 없음).
--
-- 실행 순서: 이 블록 → 앱 배포. 지금 돌고 있는 앱은 새 칸을 읽지도 쓰지도 않으므로 먼저 실행해도 화면은 그대로입니다.
--   앱이 먼저 배포돼도 안 죽음 — 새 칸이 없다는 오류(42703/PGRST204 + 칸 이름)일 때만
--   "SQL 46번을 먼저 실행해 주세요" 띠 + [＋ 내부 출고] 단추가 안내만 하고, 예전 접수 등록·목록·확인서 줄은 그대로 됩니다.
--   (권한 오류를 "칸 없음"으로 보지 말 것 — 좁게 판정)
--
-- 되돌리기(롤백) — **실행 금지 예시**(팀장이 확인하고, 앱을 블록 A 전으로 되돌린 뒤에만):
--   !! 지우면 영구히 사라집니다: 내부 출고 줄의 받는 곳(out_to)·기기 목록(units, 원래 위치 fromLocation 포함)·
--      재고 반영 기록(stock_started_at·stock_applied·stock_issues).
--      **이미 IT재고(구글시트)에 쓴 위치·비고는 되돌아가지 않습니다**(사람이 IT 재고 리스트에서 고침) —
--      그런데 "원래 위치가 어디였나"를 적어 둔 units 가 없어져 되돌릴 근거가 사라집니다.
--      대장 줄 자체(날짜·구분 '내부출고'·메모)는 남습니다.
--      데이터가 있으면 먼저 Table Editor 에서 it_dispatch_log 를 CSV 로 내보내 두세요.
--      칸을 지우면 그 칸의 검사도 같이 지워집니다. !!
--   alter table public.it_dispatch_log
--     drop column if exists out_to,
--     drop column if exists units,
--     drop column if exists stock_started_at,
--     drop column if exists stock_applied,
--     drop column if exists stock_issues;
--   notify pgrst, 'reload schema';
-- ==================================================================

-- 먼저 확인(아무것도 바꾸기 전에 — 쉬운 말로 멈춤)
--   ① 표가 없으면(순서표 3번 전) ② 다섯 칸 중 이미 있는 칸이 모양(종류·null 허용·기본값)이 다르면
--      (add column if not exists 는 같은 이름이 있으면 조용히 건너뛰어서 — 그대로 두면 아래 검사·앱이 엉뚱하게 깨짐)
do $$
declare
  bad text;
begin
  if to_regclass('public.it_dispatch_log') is null then
    raise exception '출고/접수 대장 표(it_dispatch_log)가 없어요 — supabase/dispatch_schema.sql 파일 전체(순서표 3번)를 먼저 실행해 주세요.';
  end if;

  select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod), ', ' order by a.attnum)
    into bad
    from pg_attribute a
    join (values
            ('out_to',           'text',                     true,  true),
            ('units',            'jsonb',                    true,  true),
            ('stock_started_at', 'timestamp with time zone', false, false),
            ('stock_applied',    'jsonb',                    true,  true),
            ('stock_issues',     'jsonb',                    true,  true)
         ) as w(col, typ, want_notnull, want_default)
      on w.col = a.attname
   where a.attrelid = 'public.it_dispatch_log'::regclass
     and a.attnum > 0
     and not a.attisdropped
     and (format_type(a.atttypid, a.atttypmod) <> w.typ
          or a.attnotnull <> w.want_notnull
          or a.atthasdef <> w.want_default);

  if bad is not null then
    raise exception '출고 대장에 같은 이름의 칸(%)이 다른 모양으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;
end
$$;

-- 칸 5개(한 문장 — 다섯이 같이 생기거나 같이 안 생김). 기존 줄은 기본값으로 보임(표를 다시 쓰지 않음).
alter table public.it_dispatch_log
  add column if not exists out_to           text  not null default '',
  add column if not exists units            jsonb not null default '[]'::jsonb,
  add column if not exists stock_started_at timestamptz,
  add column if not exists stock_applied    jsonb not null default '[]'::jsonb,
  add column if not exists stock_issues     jsonb not null default '[]'::jsonb;

-- 모양 검사 — 같은 이름으로 지우고 다시 만듦(DO 블록 하나라 틈 없음). 기본값('' · '[]')은 전부 통과.
do $$
begin
  -- 기기 목록은 배열([…])만, 한 건 50대까지(사람이 쓰는 한도 20대는 앱이 막음 — 위 머리 주석).
  -- jsonb_array_length 는 배열이 아니면 오류라 case 로 감쌈(and 는 순서가 보장되지 않음).
  alter table public.it_dispatch_log drop constraint if exists it_dispatch_log_units_shape;
  alter table public.it_dispatch_log add constraint it_dispatch_log_units_shape
    check (case when jsonb_typeof(units) = 'array' then jsonb_array_length(units) <= 50 else false end);

  -- 재고 반영 결과 둘은 "배열인지"만(안의 칸 이름·개수는 앱 몫 — 칸을 더해도 23514 가 안 나게).
  alter table public.it_dispatch_log drop constraint if exists it_dispatch_log_stock_applied_is_array;
  alter table public.it_dispatch_log add constraint it_dispatch_log_stock_applied_is_array
    check (jsonb_typeof(stock_applied) = 'array');

  alter table public.it_dispatch_log drop constraint if exists it_dispatch_log_stock_issues_is_array;
  alter table public.it_dispatch_log add constraint it_dispatch_log_stock_issues_is_array
    check (jsonb_typeof(stock_issues) = 'array');

  -- 받는 곳은 길이만(안의 글자는 안 봄 — 사람·부서·업체 아무거나). 앱이 먼저 더 짧게 검사.
  alter table public.it_dispatch_log drop constraint if exists it_dispatch_log_out_to_len;
  alter table public.it_dispatch_log add constraint it_dispatch_log_out_to_len
    check (char_length(out_to) <= 200);
end
$$;

-- 칸 설명(Supabase Table Editor 에 보임)
comment on column public.it_dispatch_log.out_to           is '블록 A — 내부 출고가 나간 곳(사람·부서·업체 자유 글자, 200자까지). 구분이 ''내부출고'' 가 아닌 줄은 빈 글자';
comment on column public.it_dispatch_log.units            is '블록 A — 내부 출고 기기 [{assetId, category, serialNo, fromLocation}] · fromLocation = IT재고에 적기 직전 위치(되돌릴 때 안내용). 한 건 20대는 앱이 막음(DB 는 50대)';
comment on column public.it_dispatch_log.stock_started_at is '블록 A — IT재고 반영 차지(한 건에 한 실행만 — 시트에 쓰기 전에 조건부로 씀). null = 아직 안 함';
comment on column public.it_dispatch_log.stock_applied    is '블록 A — 재고에 실제로 반영된 자산번호 ["<자산번호>", …] — 시트에 못 쓴 기기는 넣지 않음';
comment on column public.it_dispatch_log.stock_issues     is '블록 A — 재고에 못 넣은 기기 [{assetId, reason, message, at}] — reason 글자는 앱이 정함(없음·건너뜀·충돌·오류 …)';

-- 보안 모델 그대로: RLS 켜고 정책은 만들지 않음 → service_role 서버 코드만 접근(이미 켜져 있으면 아무 일도 없음)
alter table public.it_dispatch_log enable row level security;

notify pgrst, 'reload schema';
