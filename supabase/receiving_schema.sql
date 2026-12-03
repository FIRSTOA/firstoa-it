-- ==================================================================
-- 입고 대장 (구매입고예정 / 렌탈입고예정)
--
-- 실행 방법: Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run
-- 여러 번 실행해도 안전합니다 (if not exists).
-- 블록 S 추가(2026-12-03) — 맨 끝 블록(입고 때 적는 사양 spec_label + 입고완료 기간 색인). 위를 이미 실행한 DB 는 그 블록만 실행.
-- 1행 = 1대 기준입니다 — 여러 대를 구매할 땐 등록 화면에서 수량만큼 행을 여러 개
-- 만듭니다(수량 자체는 저장하지 않음).
--
-- calendar_event_id 컬럼이 it_calendar_events를 참조하므로, calendar_schema.sql을 먼저
-- (또는 같이) 실행해야 합니다.
-- ==================================================================

create table if not exists public.it_receiving_log (
  id             uuid primary key default gen_random_uuid(),
  seq            bigint generated always as identity,

  kind           text not null default '구매입고예정', -- 구매입고예정 | 렌탈입고예정
  status         text not null default '입고대기',     -- 입고대기 | 입고완료 | 취소

  category       text not null default '',
  brand          text not null default '',
  model          text not null default '',
  cpu            text not null default '',
  spec           text not null default '',
  ram            text not null default '',
  storage        text not null default '',
  screen         text not null default '',

  vendor         text not null default '', -- 발주처 (구매만 의미, 렌탈은 빈 값)
  purchase_price text not null default '', -- 매입가 원문 (예: "116,000원(vat별도)")
  expected_date  date,
  manager        text not null default '',
  notes          text not null default '',

  asset_id       text not null default '',
  serial_number  text not null default '',
  location       text not null default '', -- 입고완료 처리 시 상태 계산에 씀
  quantity       integer not null default 1, -- 기타주변기기(소모성)만 실제 의미 있음 — 나머지는 항상 1

  completed_at   timestamptz,

  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- 기존에 이미 테이블이 있는 경우(create table if not exists가 no-op)에도 새 컬럼이 생기도록.
alter table public.it_receiving_log add column if not exists purchase_price text not null default '';
alter table public.it_receiving_log add column if not exists quantity integer not null default 1;
alter table public.it_receiving_log add column if not exists purchase_url text not null default ''; -- 쿠팡 등 온라인 구매 링크
-- 수리입고예정 등록 시 자동으로 만든 통합캘린더 일정("IT접수/익일통합/...") 연결 — 입고완료
-- 처리 시 이 일정을 완료로 표시하는 데 씁니다.
alter table public.it_receiving_log add column if not exists calendar_event_id uuid references public.it_calendar_events(id) on delete set null;

create index if not exists it_receiving_log_created_at_idx on public.it_receiving_log (created_at desc, seq desc);
create index if not exists it_receiving_log_status_idx     on public.it_receiving_log (status);
create index if not exists it_receiving_log_kind_idx       on public.it_receiving_log (kind);

drop trigger if exists it_receiving_log_set_updated_at on public.it_receiving_log;
create trigger it_receiving_log_set_updated_at
  before update on public.it_receiving_log
  for each row execute function public.set_updated_at();

-- it_dispatch_log 와 동일한 보안 모델: RLS 켜고 정책은 만들지 않음 → service_role 서버 코드만 접근
alter table public.it_receiving_log enable row level security;

-- ==================================================================
-- 블록 S (2026-12-03) — 입고 때 적는 사양(PC라벨) + 입고완료 기간 색인
--
-- ※ 위를 이미 실행한 DB 는 **이 블록만** 복사해서 SQL Editor 에서 한 번 실행하세요(New query 에 붙여넣고 Run).
--   파일 전체를 다시 실행해도 결과는 같습니다(위쪽은 전부 if not exists·drop trigger if exists).
--   설계: docs/tasks/2026-12-03-receiving-gubun-stats.md §3 SQL (G1·G4·G7·T7)
--
-- 왜(쉬운 말): 입고 등록·입고완료 창에서 노트북·데스크탑 사양 여섯 칸(CPU/세대/RAM/SSD/HDD/그래픽)을 적으면
--   구분(예 U5고사노)이 저절로 계산되게 하는데, 적은 사양을 입고 대장 줄에 남겨 둘 칸이 없었습니다.
--   또 📊 구매·나감 상자가 "입고완료한 날" 기간으로 입고 대장을 읽어서, 그 읽기가 빠르도록 색인을 하나 더합니다.
--
-- 무엇:
--   칸 1개   spec_label text not null default '' — 노트북·데스크탑만 사양(PC라벨, 예 U5/225/16/512/X/내장).
--            그 밖 품목·안 적은 줄은 '' (형식 검사는 앱 서버가 저장 전에 — checkSpecLabel).
--   색인 1개 it_receiving_log_completed_idx — (completed_at), 입고완료 줄만(status = '입고완료' — 앱이 쓰는 글자 그대로).
--   구분코드 칸은 만들지 않습니다(사양으로 계산하는 값 — 저장해 두면 시트 수식과 어긋날 때 무엇이 맞는지 모름).
--
-- 기존 줄: spec_label 은 '' 로 보입니다 — 상수 기본값이라 표를 다시 쓰지 않고 바로 끝남. 옛 줄을 되채우는 문장은 없습니다.
-- 데이터를 바꾸는 문장 없음(insert·update·delete 없음). 기존 칸·색인·트리거·FK(calendar_event_id)는 건드리지 않습니다.
-- 색인을 만드는 동안 이 표 쓰기는 잠깐 기다립니다(1행 = 1대라 표가 작아 금방 — 실제 줄 수는 DB 를 못 봐서 모름).
-- 여러 번 실행해도 안전: add column if not exists / create index if not exists / comment 는 덮어씀.
-- 같은 이름의 칸·색인이 이미 다른 모양으로 있으면(이 파일 밖에서 만든 것) 아무것도 바꾸기 전에 멈춥니다(맨 앞 확인).
-- 권한: 같은 표라 위의 RLS(켬·정책 없음)가 새 칸에도 그대로 — 서버(관리자 키)만 읽고 씀. 정책·grant 를 만들지 않습니다.
--
-- 실행 순서: 앱 배포 전·후 아무 때나 — 다만 ② 배포(입고 창 사양 적기) **전에** 실행하길 권합니다.
--   지금 돌고 있는 앱: 넣을 때 이 칸을 안 보내(기본값 '') 그대로이고, 📊 는 이 칸을 먼저 읽어 보고 없으면 빼고 다시 읽습니다
--   (실행하면 그 헛읽기 한 번이 없어짐).
--   ② 앱은 칸이 없어도 동작 — 칸이 없다는 오류(42703/PGRST204 + 칸 이름 spec_label)일 때만 그 칸 없이 저장하고
--   입고 창에 주황 "사양은 SQL 실행 뒤 저장돼요"(설계 G4·T7). 그동안 적은 사양은 입고 대장에 안 남습니다.
--
-- 되돌리기(롤백):
--   색인만 지우기(데이터 그대로, 📊 읽기만 조금 느려짐):
--     drop index if exists public.it_receiving_log_completed_idx;
--   칸까지 지우기:
--   !! 지우면 영구히 사라집니다: 입고 대장 줄마다 적은 사양(PC라벨). IT재고 시트 B칸에 이미 들어간 값은 시트에 남습니다.
--      데이터가 있으면 먼저 Table Editor 에서 it_receiving_log 를 CSV 로 내보내 두세요. 앱은 칸이 없어도 동작합니다(위 G4). !!
--     alter table public.it_receiving_log drop column if exists spec_label;
--     notify pgrst, 'reload schema';
-- ==================================================================

-- 먼저 확인(아무것도 바꾸기 전에 — 쉬운 말로 멈춤)
--   ① 표가 없으면(위쪽 SQL 전) ② 색인이 쓰는 두 칸(status text · completed_at timestamptz)이 없거나 다른 모양이면
--   ③ spec_label 이 이미 있는데 모양(text·not null·기본값 있음)이 다르면
--   ④ 같은 이름(it_receiving_log_completed_idx)이 이미 있는데 이 표 (completed_at) 입고완료 색인이 아니면
--   (add column / create index if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뛰어서 — 그대로 두면 앱이 엉뚱하게 깨짐)
do $$
declare
  tbl regclass := to_regclass('public.it_receiving_log');
  idx regclass := to_regclass('public.it_receiving_log_completed_idx');
  bad text;
begin
  if tbl is null then
    raise exception '입고 대장 표(it_receiving_log)가 없어요 — supabase/receiving_schema.sql 파일 전체를 먼저 실행해 주세요.';
  end if;

  select string_agg(v.col || ' ' || coalesce(format_type(a.atttypid, a.atttypmod), '없음'), ', ')
    into bad
    from (values ('status', 'text'), ('completed_at', 'timestamp with time zone')) as v(col, typ)
    left join pg_attribute a
      on a.attrelid = tbl and a.attname = v.col and a.attnum > 0 and not a.attisdropped
   where a.attname is null or format_type(a.atttypid, a.atttypmod) <> v.typ;

  if bad is not null then
    raise exception '입고 대장 표의 칸(%)이 예상과 달라요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;

  select a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
    into bad
    from pg_attribute a
   where a.attrelid = tbl
     and a.attname = 'spec_label'
     and a.attnum > 0
     and not a.attisdropped
     and (format_type(a.atttypid, a.atttypmod) <> 'text' or not a.attnotnull or not a.atthasdef);

  if bad is not null then
    raise exception '입고 대장 표에 같은 이름의 칸(%)이 다른 모양으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;

  if idx is not null and not exists (
    select 1
      from pg_index i
      join pg_class c on c.oid = i.indexrelid
      join pg_am am on am.oid = c.relam
      join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
     where i.indexrelid = idx
       and i.indrelid = tbl
       and am.amname = 'btree'
       and i.indnatts = 1
       and not i.indisunique
       and i.indexprs is null
       and a.attname = 'completed_at'
       and regexp_replace(coalesce(pg_get_expr(i.indpred, i.indrelid), ''), '[[:space:]()]', '', 'g') like 'status=''입고완료''%'
  ) then
    raise exception '같은 이름(it_receiving_log_completed_idx)의 다른 색인·표가 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;
end
$$;

-- 칸 1개. 기존 줄은 '' 로 채워짐(표를 다시 쓰지 않음).
alter table public.it_receiving_log
  add column if not exists spec_label text not null default '';

comment on column public.it_receiving_log.spec_label is '블록 S(2026-12-03) — 입고 때 적은 사양(PC라벨 CPU/세대/RAM/SSD/HDD/그래픽, 예 U5/225/16/512/X/내장). 노트북·데스크탑만, 그 밖·안 적음·이 칸 전 줄 = 빈 값. 구분코드는 이 값으로 계산(저장 안 함)';

-- 📊 구매·나감 기간 읽기(입고완료 + completed_at 기간) · 홈 "이번 달 입고완료" 숫자. 입고완료 줄만 담는 색인.
create index if not exists it_receiving_log_completed_idx
  on public.it_receiving_log (completed_at)
  where status = '입고완료';

comment on index public.it_receiving_log_completed_idx is '블록 S(2026-12-03) — 입고완료 줄의 completed_at(입고완료한 시각). 📊 구매·나감 기간 읽기용';

notify pgrst, 'reload schema';
