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


-- ==================================================================
-- 블록 G (2026-12-17) — "같이 등록한 묶음"(batch_id) 한 칸
--
-- ※ 위를 이미 실행한 DB 는 **이 블록만** 복사해서 SQL Editor 에서 한 번 실행하세요(New query 에 붙여넣고 Run).
--   파일 전체를 다시 실행해도 결과는 같습니다(위쪽은 전부 if not exists · drop trigger if exists).
--
-- 왜(쉬운 말): 같은 업체에서 한 번에 여러 대가 들어올 때, 등록은 한 번에 하는데(수량 n · 붙여넣기 · 구매입력)
--   입고완료 처리는 줄을 하나씩 다시 찾아 골라야 했습니다. 사용자 요청(2026-12-17):
--   "입고대기등록 할때 한번에 여러개 같은업체에서 들어오는걸 등록하는건 입고완료 등록을 할때도 한번에 선택할수있게 해줘"
--   사용자 답: 고르는 기준은 **"같이 등록한 묶음"** — 그 한 번의 등록으로 같이 생긴 줄끼리만.
--   그런데 입고 대장에는 "어느 등록으로 생긴 줄인가"를 적어 둔 칸이 없어서, 그 칸 하나를 더합니다.
--
-- 무엇:
--   칸 1개   batch_id uuid (null 허용 — 기본값 없음)
--            한 번의 등록(사람이 [저장]을 한 번 누른 것)으로 같이 만든 줄에 **같은 값**을 넣습니다.
--            값은 앱이 만듭니다(crypto.randomUUID()). 줄 하나짜리 등록에도 넣을 수 있습니다(묶음 크기 1).
--            빈 값(null) = **묶음을 모름** — 이 칸이 생기기 전에 만든 줄, 그리고 한 줄씩 생기는 길
--            (수리 발주 · 반출 보고 → 입고 대장 넘기기)은 null 입니다. 화면은 null 이면 "묶음으로 고르기"를 숨깁니다.
--   색인 1개 it_receiving_log_batch_idx — (batch_id), batch_id 가 있는 줄만(부분 색인).
--            서버가 "그 묶음의 줄"을 다시 읽어 확인할 때 씁니다. 옛 줄(null)은 색인에 안 들어가 거의 안 커집니다.
--
-- 안 만드는 것: 묶음 표(it_receiving_batches) · 묶음 크기 칸 · 등록한 사람 칸 · 외래키(FK) ·
--   유일 제약(한 묶음에 줄이 여러 개여야 하므로 유일하면 안 됨).
--   "같은 업체로 고르기"는 사용자가 안 고른 기준이라 이 블록과 무관합니다(칸도 안 만듦).
--
-- 기존 줄: batch_id 는 null 로 보입니다 — 기본값이 없어 표를 다시 쓰지 않고 바로 끝납니다(옛 줄을 되채우는 문장 없음).
-- 데이터를 바꾸는 문장 없음(insert · update · delete 없음). 기존 칸 · 색인 · 트리거 · FK(calendar_event_id) ·
--   블록 S 가 만든 spec_label · it_receiving_log_completed_idx 는 건드리지 않습니다.
-- 색인을 만드는 동안 이 표 쓰기는 잠깐 기다립니다(1행 = 1대라 표가 작아 금방 — 실제 줄 수는 DB 를 못 봐서 모름).
-- 여러 번 실행해도 안전: add column if not exists / create index if not exists / comment 는 덮어씀.
-- 같은 이름의 칸 · 색인이 이미 다른 모양으로 있으면(이 파일 밖에서 만든 것) 아무것도 바꾸기 전에 멈춥니다(맨 앞 확인).
-- 권한: 같은 표라 위의 RLS(켬 · 정책 없음)가 새 칸에도 그대로 — 서버(관리자 키)만 읽고 씁니다. 정책 · grant 를 만들지 않습니다.
--
-- 실행 순서: 앱 배포 전 · 후 아무 때나 — 다만 배포 **전에** 실행하길 권합니다.
--   지금 돌고 있는 앱: 이 칸에 아무것도 안 넣으므로 그대로입니다(입고 대장 화면은 `select('*')` 라 칸이 생기면
--   같이 읽히지만, 줄을 화면 값으로 옮겨 담는 rowToReceiving 이 모르는 칸이라 그냥 버려집니다).
--   새 앱은 칸이 없어도 동작합니다 — 칸이 없다는 오류(42703/PGRST204 + 칸 이름 batch_id)일 때만 그 칸 없이 저장하고,
--   그때 만든 줄은 묶음을 모르는 줄(null)이 되어 "묶음으로 고르기"가 안 보입니다.
--
-- 되돌리기(롤백):
--   색인만 지우기(데이터 그대로, 묶음 다시 읽기만 조금 느려짐):
--     drop index if exists public.it_receiving_log_batch_idx;
--   칸까지 지우기:
--   !! 지우면 영구히 사라집니다: 어느 줄이 같이 등록된 묶음이었는지. 입고 대장 줄 자체 · 재고 · 시트는 그대로입니다.
--      데이터가 있으면 먼저 Table Editor 에서 it_receiving_log 를 CSV 로 내보내 두세요. 앱은 칸이 없어도 동작합니다. !!
--     alter table public.it_receiving_log drop column if exists batch_id;
--     notify pgrst, 'reload schema';
--
-- 옛 줄 되채우기 예시 — **실행 금지**(팀장이 확인하고 따로 결정한 뒤에만):
--   이 칸이 생기기 전 줄은 묶음을 모릅니다. 다만 한 번의 등록은 INSERT 한 문장이라 created_at(= now())이
--   줄마다 **똑같습니다** → 같은 created_at 끼리 한 묶음으로 볼 수 있습니다. 다만 ① 사진으로 일괄 등록처럼
--   한 줄씩 넣은 길은 created_at 이 달라 묶이지 않고 ② 서로 다른 등록이 같은 순간이면(거의 없지만 0은 아님)
--   잘못 묶입니다. 그래서 자동 실행하지 않습니다.
--     update public.it_receiving_log t
--        set batch_id = g.bid
--       from (select created_at, gen_random_uuid() as bid
--               from public.it_receiving_log
--              where batch_id is null
--              group by created_at
--             having count(*) > 1) g
--      where t.batch_id is null
--        and t.created_at = g.created_at;
-- ==================================================================

-- 먼저 확인(아무것도 바꾸기 전에 — 쉬운 말로 멈춤)
--   ① 표가 없으면(위쪽 SQL 전)
--   ② batch_id 가 이미 있는데 모양(uuid · null 허용 · 기본값 없음)이 다르면
--   ③ 같은 이름(it_receiving_log_batch_idx)이 이미 있는데 이 표 (batch_id) 부분 색인이 아니면
--   (add column / create index if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뛰어서 — 그대로 두면 앱이 엉뚱하게 깨짐)
do $$
declare
  tbl regclass := to_regclass('public.it_receiving_log');
  idx regclass := to_regclass('public.it_receiving_log_batch_idx');
  bad text;
begin
  if tbl is null then
    raise exception '입고 대장 표(it_receiving_log)가 없어요 — supabase/receiving_schema.sql 파일 전체를 먼저 실행해 주세요.';
  end if;

  select a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
         || case when a.attnotnull then ' not null' else ' (null 허용)' end
         || case when a.atthasdef then ' default 있음' else '' end
    into bad
    from pg_attribute a
   where a.attrelid = tbl
     and a.attname = 'batch_id'
     and a.attnum > 0
     and not a.attisdropped
     and (format_type(a.atttypid, a.atttypmod) <> 'uuid' or a.attnotnull or a.atthasdef);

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
       and a.attname = 'batch_id'
       and lower(regexp_replace(coalesce(pg_get_expr(i.indpred, i.indrelid), ''), '[[:space:]()]', '', 'g')) = 'batch_idisnotnull'
  ) then
    raise exception '같은 이름(it_receiving_log_batch_idx)의 다른 색인·표가 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;
end
$$;

-- 칸 1개. 기본값이 없어 기존 줄은 null(= 묶음 모름)로 보이고, 표를 다시 쓰지 않습니다.
alter table public.it_receiving_log
  add column if not exists batch_id uuid;

comment on column public.it_receiving_log.batch_id is '블록 G(2026-12-17) — 같이 등록한 묶음. 한 번의 등록(수량 n·붙여넣기·구매입력·사진 일괄)으로 같이 만든 줄에 같은 값. null = 묶음 모름(이 칸 전 줄·한 줄씩 생기는 길). 입고완료 창에서 "같이 등록한 n건 고르기"에만 씀 — 재고·시트·카톡과 무관';

-- 묶음으로 다시 읽기(서버가 화면 값을 안 믿고 batch_id 로 줄을 다시 확인). batch_id 가 있는 줄만 담는 부분 색인.
create index if not exists it_receiving_log_batch_idx
  on public.it_receiving_log (batch_id)
  where batch_id is not null;

comment on index public.it_receiving_log_batch_idx is '블록 G(2026-12-17) — 같이 등록한 묶음(batch_id)으로 줄 찾기. 묶음을 아는 줄만(옛 줄 null 은 안 들어감)';

notify pgrst, 'reload schema';
