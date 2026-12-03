-- ==================================================================
-- 자산 생애주기 1단계 · 이동 이력(asset_movements) + 오버홀 이력(asset_overhaul_records)
--
-- 실행 방법: Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run
-- schema.sql을 먼저 실행해서 public.set_updated_at() 함수가 있어야 합니다.
-- 여러 번 실행해도 안전합니다 (if not exists).
-- 블록 A 추가(2026-12-03) — 맨 끝 블록(이력 줄마다 그때 세부 구분·사양·모델명). 위를 이미 실행한 DB 는 그 블록만 실행.
--
-- 설계 메모: IT부서_ERP_요구사항명세서.md 4번 섹션의 asset_movements는 원래 신규 assets
-- 마스터 테이블을 FK로 참조하는 구조입니다. 하지만 지금 firstoa-it의 실제 마스터 데이터는
-- 구글시트(INVENTORY_DATA_SOURCE=sheets)라서, 여기서 별도 assets 마스터를 또 만들면 "무엇이
-- 진짜 소스인지" 이중화되는 문제가 생깁니다. 그래서 asset_number(자산번호) + category를
-- 자연키로 써서 구글시트 쪽 자산을 가리키도록 했습니다. assets/locations 마스터 테이블은
-- 나중에 "구글시트 → Supabase 완전 전환" 단계에서 다시 설계합니다.
-- ==================================================================

create table if not exists public.asset_movements (
  id              uuid primary key default gen_random_uuid(),

  asset_number    text        not null,
  category        text        not null,

  moved_at        timestamptz not null default now(),
  from_location   text,
  to_location     text,
  from_status     text,
  to_status       text,
  receiving_type  text        check (receiving_type in ('구매입고', '반납입고')),
  actor           text        not null default '',
  memo            text        not null default '',

  -- copier-inventory 저장소의 패턴 참고: 물리 삭제 대신 반대 이벤트로 취소 기록.
  -- 지금은 이 컬럼을 채우는 로직이 없지만, 나중에 "이동 취소" 기능을 붙일 때를 대비해 미리 둡니다.
  canceled_by_id  uuid references public.asset_movements(id),

  created_at      timestamptz not null default now()
);

create index if not exists asset_movements_asset_number_idx on public.asset_movements (asset_number);
create index if not exists asset_movements_moved_at_idx     on public.asset_movements (moved_at desc);

alter table public.asset_movements enable row level security;

-- ------------------------------------------------------------------
-- 오버홀 이력 — 이번 단계에서는 테이블만 만듭니다. 오버홀 대기→착수→완료 워크플로우
-- 자체가 아직 앱에 없어서, 실제로 이 테이블에 기록하는 화면은 다음 단계에서 추가합니다.
-- ------------------------------------------------------------------
create table if not exists public.asset_overhaul_records (
  id              uuid primary key default gen_random_uuid(),

  asset_number    text        not null,
  category        text        not null,

  wait_started_at date,
  started_at      date,
  completed_at    date,
  work_content    text        not null default '',
  cost            numeric,
  actor           text        not null default '',

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists asset_overhaul_records_asset_number_idx on public.asset_overhaul_records (asset_number);

drop trigger if exists asset_overhaul_records_set_updated_at on public.asset_overhaul_records;
create trigger asset_overhaul_records_set_updated_at
  before update on public.asset_overhaul_records
  for each row execute function public.set_updated_at();

alter table public.asset_overhaul_records enable row level security;

-- ==================================================================
-- 블록 A (2026-12-03) — 자산 이력 줄마다 "그때 무엇이었나"(세부 구분·사양·모델명)
--
-- ※ 위를 이미 실행한 DB 는 **이 블록만** 복사해서 SQL Editor 에서 한 번 실행하세요(New query 에 붙여넣고 Run).
--   파일 전체를 다시 실행해도 결과는 같습니다(위쪽은 전부 if not exists·drop trigger if exists).
--   설계: docs/tasks/2026-12-02-asset-history-spec-forecast.md §3 A (H1~H7)
--
-- 왜(쉬운 말): 자산 이력에 자산번호만 있어서 그 기기가 무엇인지(예 U5고사노 · U5/225/16/512/X/내장) 안 보였습니다.
--   기록하는 순간의 값을 그 줄에 같이 남겨, 나중에 사양을 바꾸거나 시트에서 줄을 지워도 "그때 무엇이 나갔나"가 남고
--   나간 기기 집계가 구글시트를 안 읽어도 되게 합니다.
--
-- 무엇(칸 3개 — 값은 앱이 기록 때 IT재고 그 줄에서 채움):
--   detail_code text not null default '' — 세부 구분(노트북·데스크탑 A구분 / 모니터 화면크기 / 빔 모델 / 기타 품목)
--   spec_label  text not null default '' — 사양(B칸, 예 I5/11/8/256/X/내장)
--   model       text not null default '' — 모델명
--   새 색인 없음 — 기간 읽기는 위 moved_at 색인(asset_movements_moved_at_idx)으로, '임대중' 거르기는 그 안에서.
--
-- 기존 줄: 새 칸은 '' 로 보입니다 — 상수 기본값이라 표를 다시 쓰지 않고 바로 끝남.
--   옛 줄을 되채우는 문장은 없습니다(그때 값인 척 안 하게 — 화면이 짝 줄 값 또는 IT재고 지금 값을 흐리게 보여 줌, 설계 H4).
-- 데이터를 바꾸는 문장 없음(insert·update·delete 없음). 기존 칸·색인·자기 참조(canceled_by_id)는 건드리지 않습니다.
-- 여러 번 실행해도 안전: add column if not exists / comment 는 덮어씀.
-- 같은 이름의 칸이 이미 다른 모양으로 있으면(이 파일 밖에서 만든 것) 아무것도 바꾸기 전에 멈춥니다(맨 앞 확인).
-- 권한: 같은 표라 위의 RLS(켬·정책 없음)가 새 칸에도 그대로 — 서버(관리자 키)만 읽고 씀. 정책·grant 를 만들지 않습니다.
--
-- 실행 순서: 앱 배포 전·후 아무 때나. 지금 돌고 있는 앱은 칸 이름을 적어서 넣고 아는 칸만 읽어서 새 칸이 있어도 그대로입니다.
--   코드는 칸이 없어도 동작 — 칸이 없다는 오류(42703/PGRST204 + 칸 이름)일 때만 옛 칸으로 다시 넣고·읽음(설계 H6).
--   다만 이 블록 전에 남은 이력은 칸이 비어 "지금 값"으로만 보이므로 배포보다 먼저 실행하길 권합니다.
--
-- 되돌리기(롤백):
--   !! 지우면 영구히 사라집니다: 줄마다 남긴 그때의 세부 구분·사양·모델명(나간 기기 집계의 구분별 숫자가 "지금 값" 기준으로 바뀜).
--      데이터가 있으면 먼저 Table Editor 에서 asset_movements 를 CSV 로 내보내 두세요. 앱은 칸이 없어도 동작합니다(위 H6). !!
--   alter table public.asset_movements
--     drop column if exists detail_code,
--     drop column if exists spec_label,
--     drop column if exists model;
--   notify pgrst, 'reload schema';
-- ==================================================================

-- 먼저 확인(아무것도 바꾸기 전에 — 쉬운 말로 멈춤)
--   ① 표가 없으면(위쪽 SQL 전) ② 세 칸 중 이미 있는 칸의 모양(text·not null·기본값 있음)이 다르면
--      (add column if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뛰어서 — 그대로 두면 앱이 엉뚱하게 깨짐)
do $$
declare
  bad text;
begin
  if to_regclass('public.asset_movements') is null then
    raise exception '자산 이력 표(asset_movements)가 없어요 — supabase/asset_lifecycle_schema.sql 파일 전체를 먼저 실행해 주세요.';
  end if;

  select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod), ', ' order by a.attnum)
    into bad
    from pg_attribute a
   where a.attrelid = 'public.asset_movements'::regclass
     and a.attname in ('detail_code', 'spec_label', 'model')
     and a.attnum > 0
     and not a.attisdropped
     and (format_type(a.atttypid, a.atttypmod) <> 'text' or not a.attnotnull or not a.atthasdef);

  if bad is not null then
    raise exception '자산 이력 표에 같은 이름의 칸(%)이 다른 모양으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;
end
$$;

-- 칸 3개(한 문장 — 셋이 같이 생기거나 같이 안 생김). 기존 줄은 '' 로 채워짐.
alter table public.asset_movements
  add column if not exists detail_code text not null default '',
  add column if not exists spec_label  text not null default '',
  add column if not exists model       text not null default '';

comment on column public.asset_movements.detail_code is '블록 A(2026-12-03) — 기록 때 세부 구분(노트북·데스크탑 A구분 / 모니터 화면크기 / 빔 모델 / 기타 품목). 빈 값 = 값 없음(이 칸 전에 남은 줄 포함)';
comment on column public.asset_movements.spec_label  is '블록 A(2026-12-03) — 기록 때 사양(IT재고 B칸, 예 I5/11/8/256/X/내장). 빈 값 = 값 없음(이 칸 전에 남은 줄 포함)';
comment on column public.asset_movements.model       is '블록 A(2026-12-03) — 기록 때 모델명. 빈 값 = 값 없음(이 칸 전에 남은 줄 포함)';

notify pgrst, 'reload schema';
