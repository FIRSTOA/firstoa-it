-- ==================================================================
-- 반출(회수) 기기 보고 — 표 2개 (2026-11-30)
--
-- 목적: /withdrawal "반출 보고" 화면이 쓰는 우리 기록.
--       현장에서 회수한 IT 기기(데스크탑·노트북·모니터)를 사진·자산번호·S/N 으로 보고하면
--       임대리스트(firstoa-works) 기록과 이어 붙여 카톡방 '! IT 반출' 에 알리고, (③단계부터) IT재고에 회수 입고.
--         ① it_withdrawal_reports  반출 보고 — 한 업체 한 번 회수 = 한 줄(기기 여러 대·사진·카톡 글이 이 한 줄 안).
--                                  보내기는 INSERT 한 줄로 끝남(반쯤 저장 없음 — 설계 W8).
--                                  id = 사진 폴더(저장소 prep-photos 의 withdrawal/<id>/)·공개 앨범(/album?id=) 키.
--         ② it_ocr_usage           사진 글자 읽기(OCR) 하루 한도 — 부를 때마다 한 줄(그림·읽은 값 없음).
--                                  반출뿐 아니라 앱의 모든 OCR 이 같은 한도로 셈(②단계 — 설계 W17).
--       ②~⑤단계가 쓰는 칸(재고 결과·입고 대장 넘김·고친 기록·출고 준비 연결)도 처음부터 만들어 둠
--       → SQL 은 ①단계 전에 이 파일 한 번이면 됩니다.
--       출고 준비 표(it_prep_*)에는 칸을 붙이지 않습니다(설계 W28).
--       설계: docs/tasks/2026-11-30-it-withdrawal-report.md §4 (맨 위 "사용자 답" Q1~Q12 → 결정 W1~W31 이 우선)
--
-- 실행 방법: Supabase SQL Editor 에서 한 번 실행 (New query 에 붙여넣고 Run). 앱 ①단계 배포 전에.
-- 여러 번 실행해도 안전합니다 (create table if not exists / create index if not exists /
-- drop trigger if exists / create or replace / 값 목록 검사는 같은 이름으로 지우고 다시 만듦 — DO 블록 하나라 틈 없음).
-- 데이터를 바꾸는 문장 없음. 기존 표는 건드리지 않습니다(①이 it_calendar_events 를 FK 로 가리키기만 함).
-- 먼저 있어야 하는 것: it_calendar_events(supabase/calendar_schema.sql — 통합 캘린더를 쓰고 있으면 이미 있음).
-- 새 표라 칸은 create table 안에만 있습니다 — 나중에 칸을 더할 땐 이 파일 맨 끝에 add column if not exists 블록으로.
--
-- 이 표들이 없으면(SQL 전): 반출 보고 화면은 "SQL 을 먼저 실행해 주세요" 안내(판정은 42P01/PGRST205 만),
--   기존 OCR(판매·실재고·입고·간단 등록·출고 준비)은 하루 한도 없이 예전처럼 돎(설계 §5-6).
--
-- 보안: 다른 it_* 대장과 같은 모델 — RLS 켜고 정책 없음 + anon·authenticated 권한 회수(표·시퀀스)
--       → 서버(관리자 키, service_role)로만 접근. 브라우저가 직접 읽는 길은 없습니다(공개 앨범도 서버가 읽어 그림).
--       ①에는 요청자·작성자 이름과 카톡 글 전문이 들어갑니다. 키맨 이름·전화는 넣지 않습니다(설계 W30).
--
-- 되돌리기(롤백): 아래 세 줄(두 표 사이 FK 없음 — 순서 상관없음). 색인·트리거·검사·번호 시퀀스도 같이 지워집니다.
--   !! 보낸 반출 보고가 있으면 지우는 순간 카톡에 나간 앨범 링크(/album?id=)가 "없는 앨범"이 되고,
--      보고 내용·기기·IT재고 반영 결과가 영구히 사라집니다.
--      데이터가 있으면 먼저 Table Editor 에서 it_withdrawal_reports 를 CSV 로 내보내 두세요.
--      사진 파일(저장소 prep-photos 의 withdrawal/ 폴더)은 표를 지워도 남습니다(필요하면 Storage 화면에서 따로). !!
--   drop table if exists public.it_withdrawal_reports;
--   drop table if exists public.it_ocr_usage;
--   notify pgrst, 'reload schema';
-- (public.set_updated_at() 함수는 다른 표들도 쓰므로 지우지 않습니다.)
-- ==================================================================


-- 먼저 있어야 하는 표 확인(없으면 아무것도 만들지 않고 멈춤 — 쉬운 말로)
do $$
begin
  if to_regclass('public.it_calendar_events') is null then
    raise exception 'it_calendar_events 표가 없어요 — supabase/calendar_schema.sql 을 먼저 실행한 뒤 이 파일을 다시 실행해 주세요.';
  end if;
end
$$;


-- ------------------------------------------------------------------
-- ① 반출 보고 — 한 업체 한 번 회수 = 한 줄(기기 1~50대). 서버 액션만 씀.
--    문자열 칸은 not null default ''(다른 대장처럼 — 빈 값은 ''). null 을 보내면 23502.
--    jsonb 칸도 not null — null 을 보내면 23502, 모양(배열/객체)이 다르면 23514.
-- ------------------------------------------------------------------
create table if not exists public.it_withdrawal_reports (
  -- 새 보고를 열 때 서버가 정한 uuid(/withdrawal/new?id=…) — 사진 폴더·공개 앨범 키.
  -- 기본값을 일부러 두지 않음: 앱이 id 를 빼먹으면 23502 로 실패(사진 폴더와 다른 id 의 보고가 생기지 않게).
  -- 같은 id 로 두 번 INSERT = 23505 → 앱은 그 줄을 읽어 "이미 저장됨"(설계 W8).
  id               uuid primary key,

  report_date      date not null default ((now() at time zone 'Asia/Seoul')::date),  -- 회수일(한국 날짜)

  company          text not null default '',   -- 업체명(짧게 — 카톡 글·IT재고 비고 꼬리 'yy.mm.dd 업체명 회수')
  company_full     text not null default '',   -- 상호 전체(임대리스트 거래처명)
  region           text not null default '',   -- 지역(works manager 칸 값 — 수도권A 등)
  lease_no         text not null default '',   -- 순번(works classification_number)
  requester        text not null default '',   -- 요청자(빈칸 허용)
  requester_check  text not null default '',   -- 요청자 확인: '' 확인 안 함 · 'ok' 인사DB 재직자 · 'unavailable' 인사DB 못 읽음(아래 검사)
  reason           text not null default '',   -- 회수사유(카톡 글 줄 이름 '회수사유' — 사용자 답 Q7)
  author           text not null default '',   -- 작성자(출고 준비 담당자 명단에서 고르거나 직접 입력)

  -- 기기 목록 [{ key, category: '데스크탑'|'노트북'|'모니터', model, assetId, serial, broken,
  --            match: { state: 'matched'|'not_in_list', source: 'works'|'rental_copy', rentalRow, seq, vendor, site,
  --                     region, status, contractDate, endDate, item, model, assetCode, serial, checkedAt },
  --            stock: { want } }]
  -- key 는 서버가 만들고 바뀌지 않음(재고 결과·고친 기록이 이것으로 가리킴). 대수 1~50 은 앱이 검사.
  -- match 는 보낼 때의 임대리스트 기록 사본(키맨 이름·전화 없음).
  units            jsonb not null default '[]'::jsonb
                   constraint it_withdrawal_reports_units_is_array check (jsonb_typeof(units) = 'array'),
  -- 사진 [{ path, url, at }] 올린 순서. path 는 서버가 정한 'withdrawal/<id>/…' 만.
  photos           jsonb not null default '[]'::jsonb
                   constraint it_withdrawal_reports_photos_is_array check (jsonb_typeof(photos) = 'array'),
  message          text not null default '',   -- 카톡 글 전문(서버가 만듦)

  -- 시험 모드 보고(서버가 정함 — 카톡 스위치가 꺼져 있을 때 만든 보고). 카톡·IT재고에 안 씀.
  -- DB 도 막음(아래 검사): 시험 보고는 sent_at·stock_started_at 을 가질 수 없음.
  is_test          boolean not null default false,

  -- 카톡(outbox) 넣음. 비었을 때만 조건부 update 로 먼저 차지 → outbox 넣기 실패면
  -- DB 가 준 sent_at 문자열 그대로 비교해 내가 차지한 값일 때만 null 로 되돌림(설계 W9).
  sent_at          timestamptz,
  kakao_error      text not null default '',   -- 마지막 카톡 실패 이유(쉬운 말만 — 키·원문 없음). 성공하면 ''
  kakao_tried_at   timestamptz,                -- 마지막 카톡 시도

  -- ③ IT재고 회수 입고 결과 — 기기 열쇠(units[].key) 기준(자산번호는 비었거나 ④에서 바뀔 수 있어서).
  -- stock_applied: 넣은 기기 열쇠 목록 ["<key>", …] — 다시 넣기 중복 방지.
  stock_applied    jsonb not null default '[]'::jsonb
                   constraint it_withdrawal_reports_stock_applied_is_array check (jsonb_typeof(stock_applied) = 'array'),
  -- stock_issues: 기기 열쇠 → { reason, message, at, currentLocation?, sheetAssetId? }
  --   reason(앱 규칙 — DB 검사 없음): not_found · no_asset_id · conflict · skipped · error.
  --   넣으면 그 열쇠는 여기서 빠지고 stock_applied 로 감.
  stock_issues     jsonb not null default '{}'::jsonb
                   constraint it_withdrawal_reports_stock_issues_is_object check (jsonb_typeof(stock_issues) = 'object'),
  -- 마지막으로 재고 넣기를 시작한 때("끊김" 판정 — 5분). 시트에 쓰기 **전에** 먼저 씀.
  stock_started_at timestamptz,
  -- ③(사용자 답 Q11) IT재고에 없는 기기를 입고 대장(it_receiving_log 렌탈입고예정)으로 넘긴 기록
  --   기기 열쇠 → { receivingId, at } — 두 번 눌러도 입고 대장 줄이 하나만 생기게(설계 §4 에 없던 칸 — W24 보충).
  receiving_links  jsonb not null default '{}'::jsonb
                   constraint it_withdrawal_reports_receiving_links_is_object check (jsonb_typeof(receiving_links) = 'object'),

  -- ⑤ 출고 준비 일정(철수·교체 줄의 📥 반출 보고). ①~④ 코드는 안 씀.
  -- 일정이 지워지면(네이버 동기화 정리·복제본 정리) 연결만 풀림(set null) — 보고는 남음.
  -- 일정 하나에 보고 여럿도 허용(unique 아님 — 한 일정에서 두 번 나눠 가져올 수 있음).
  prep_event_id    uuid
                   constraint it_withdrawal_reports_prep_event_id_fkey
                   references public.it_calendar_events(id) on delete set null,

  -- ④ 고친 기록 [{ at, by, fields: [칸 이름…] }] — 값은 적지 않음.
  edits            jsonb not null default '[]'::jsonb
                   constraint it_withdrawal_reports_edits_is_array check (jsonb_typeof(edits) = 'array'),

  created_at       timestamptz not null default now(),
  -- 동시 수정 확인용(트리거가 **모든 update** 에서 갱신 — 카톡 차지·재고 결과 기록도 바꿈).
  -- 비교는 DB 가 준 문자열 그대로 .eq (JS Date 로 바꾸면 µs 가 잘려 늘 충돌).
  updated_at       timestamptz not null default now()
);

create index if not exists it_withdrawal_reports_created_idx on public.it_withdrawal_reports (created_at desc);
create index if not exists it_withdrawal_reports_date_idx    on public.it_withdrawal_reports (report_date desc);
-- ⑤ "이 일정에 반출 보고 있음" 읽기 + 일정이 지워질 때 FK(set null)가 이 표를 찾는 색인 — 연결된 줄만.
create index if not exists it_withdrawal_reports_prep_event_id_idx
  on public.it_withdrawal_reports (prep_event_id) where prep_event_id is not null;


-- ①의 값 목록·시험 보고 검사 — 같은 이름으로 지우고 다시 만듦(목록을 바꾸면 이 파일을 고쳐 다시 실행).
-- DO 블록 하나 = 한 트랜잭션 → 지우고 다시 만드는 사이에 검사 없는 틈이 없고, 중간에 실패하면 전부 원래대로.
do $$
begin
  -- 요청자 확인 값(설계 §4·W18). 값을 더하려면(②) 여기 목록과 앱을 같이.
  alter table public.it_withdrawal_reports drop constraint if exists it_withdrawal_reports_requester_check_values;
  alter table public.it_withdrawal_reports add constraint it_withdrawal_reports_requester_check_values
    check (requester_check in ('', 'ok', 'unavailable'));

  -- 시험 보고는 카톡을 "보냄"으로 차지할 수 없음(W11 — 카톡 차지가 outbox 넣기보다 먼저라 실제 발송 전에 막힘).
  alter table public.it_withdrawal_reports drop constraint if exists it_withdrawal_reports_test_not_sent;
  alter table public.it_withdrawal_reports add constraint it_withdrawal_reports_test_not_sent
    check (not is_test or sent_at is null);

  -- 시험 보고는 IT재고 넣기를 시작할 수 없음(W11 — 시트에 쓰기 전에 stock_started_at 을 먼저 쓰므로 거기서 막힘).
  alter table public.it_withdrawal_reports drop constraint if exists it_withdrawal_reports_test_no_stock;
  alter table public.it_withdrawal_reports add constraint it_withdrawal_reports_test_no_stock
    check (not is_test or stock_started_at is null);
end
$$;


-- ------------------------------------------------------------------
-- ② OCR 하루 한도 — 부를 때마다 한 줄(그림·읽은 값·이름 없음). lib/ocr.ts 한 곳만 씀(②단계).
--    하루 한도 = 오늘(한국 날짜 0시 이후) 줄 수(ok 와 상관없이 모두 셈). 보고당 12번 = ref 로 셈.
--    오래 쌓여도 작음(하루 ≤ 한도). 지우기는 범위 밖.
-- ------------------------------------------------------------------
create table if not exists public.it_ocr_usage (
  -- 번호는 DB 가 매김(generated always) — 앱은 id 를 보내지 말 것(보내면 428C9). insert(…).select('id') 로 받음.
  id       bigint generated always as identity primary key,
  at       timestamptz not null default now(),
  -- 어디서 불렀나: 'withdrawal' · 'label' · 'withdrawal-form' · 'prep' · 'text' 등.
  -- DB 검사 없음 — 값이 늘 수 있고, 검사에 걸리면 한도 기록이 실패해 OCR 전체가 막히므로.
  feature  text not null default '',
  ref      text not null default '',   -- 반출 보고 id 등(없으면 '')
  ok       boolean                     -- null = 부르는 중/모름 · true 성공 · false 실패(부른 뒤 그 줄 id 로 update — 선택)
);

create index if not exists it_ocr_usage_at_idx  on public.it_ocr_usage (at desc);
-- "이 보고에서 몇 번 불렀나"(보고당 12번 — 설계 W17) — ref 가 있는 줄만.
create index if not exists it_ocr_usage_ref_idx on public.it_ocr_usage (ref) where ref <> '';


-- ------------------------------------------------------------------
-- updated_at 자동 갱신(schema.sql 의 것과 내용이 똑같음 — 없을 때를 대비해 다시 만들어 둠)
-- ② 는 updated_at 이 없음(ok 칸만 앱이 고침).
-- ------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists it_withdrawal_reports_set_updated_at on public.it_withdrawal_reports;
create trigger it_withdrawal_reports_set_updated_at
  before update on public.it_withdrawal_reports
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근.
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated 권한을 자동으로 주므로 명시적으로 회수)
-- ------------------------------------------------------------------
alter table public.it_withdrawal_reports enable row level security;
alter table public.it_ocr_usage          enable row level security;

revoke all on table
  public.it_withdrawal_reports,
  public.it_ocr_usage
from anon, authenticated;

-- ②의 번호(identity) 시퀀스도 같은 이유로 회수(시퀀스 이름은 DB 에서 직접 찾음).
do $$
declare
  seq_name text := pg_get_serial_sequence('public.it_ocr_usage', 'id');
begin
  if seq_name is not null then
    execute format('revoke all on sequence %s from anon, authenticated', seq_name);
  end if;
end
$$;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on table public.it_withdrawal_reports is '반출(회수) 보고 — 한 업체 한 번 회수 = 한 줄(기기·사진·카톡 글 포함). id = 사진 폴더·공개 앨범 키. 서버만 씀';
comment on table public.it_ocr_usage          is 'OCR 하루 한도 — 부를 때마다 한 줄(그림·읽은 값 없음). lib/ocr.ts 만 씀';

comment on column public.it_withdrawal_reports.units           is '기기 [{key, category, model, assetId, serial, broken, match, stock}] — key 는 서버가 만들고 안 바뀜. 키맨 이름·전화 없음';
comment on column public.it_withdrawal_reports.is_test         is '시험 모드 보고 — 카톡·IT재고 안 씀(sent_at·stock_started_at 을 DB 가 막음)';
comment on column public.it_withdrawal_reports.sent_at         is '카톡 넣음 — 비었을 때만 조건부 update 로 차지, 실패면 차지한 값일 때만 되돌림';
comment on column public.it_withdrawal_reports.stock_issues    is '③ 기기 열쇠 → {reason, message, at, currentLocation?, sheetAssetId?} — reason: not_found·no_asset_id·conflict·skipped·error';
comment on column public.it_withdrawal_reports.receiving_links is '③ 입고 대장으로 넘긴 기기 — 기기 열쇠 → {receivingId, at}';
comment on column public.it_withdrawal_reports.prep_event_id   is '⑤ 출고 준비 일정 연결 — ①~④ 코드는 안 씀';
comment on column public.it_withdrawal_reports.edits           is '④ 고친 기록 [{at, by, fields}] — 값 없음';

notify pgrst, 'reload schema';


-- ==================================================================
-- 블록 C (2026-12-01) — 영업 철수·교체 확인서 연결 + 현장에서 손으로 적는 특이사항
--
-- ※ 위(①단계 표)를 이미 실행한 DB 는 **이 블록만** 복사해서 SQL Editor 에서 한 번 실행하세요(New query 에 붙여넣고 Run).
--   파일 전체를 다시 실행해도 결과는 같습니다(위쪽은 전부 if not exists·create or replace·같은 이름으로 다시 만듦).
--   설계: docs/tasks/2026-12-01-withdrawal-pull-confirm.md (맨 위 "사용자 답" Q1~Q4 → 결정 P18 → §5-1·§5-2)
--
-- 왜(쉬운 말): 반출 보고가 영업 철수·교체 확인서를 먼저 불러오게 바뀝니다. 그래서 보고 한 줄에
--   "어느 확인서로 보고했나 · 그때 확인서에 무엇이 적혀 있었나 · 확인서에 있는데 안 가져온 기기와 이유 · 특이사항"을 남깁니다.
--   영업이 나중에 확인서를 고치거나 지워도 "그때 무엇을 보고 맞췄나"가 남고,
--   같은 확인서로 다음에 보고할 때 이미 들어온 기기를 잠글 수 있습니다(설계 P16).
--
-- 무엇(칸 4개 — jsonb 안 모양은 lib/withdrawal/types.ts 가 기준):
--   confirm_ids   text[] not null default '{}' — 이 보고가 고른 영업 확인서 id(it_sales_confirms.id), 최대 5개(P9).
--                 FK 없음(배열이라 못 걺 — 확인서를 지우는 코드도 없음). 같은 확인서의 이전 보고 찾기용 GIN 색인.
--   confirms      jsonb  not null default '[]' — 보낼 때 서버가 만든 확인서 사본(머리 + IT 줄). 연락처·주소·임대료 없음.
--   missing_units jsonb  not null default '[]' — 확인서에 있는데 안 들어온 IT 줄과 이유.
--   note          text   not null default ''   — 보고 전체 특이사항(300자 한도는 서버가 검사).
--   기기마다 적는 칸(상태·부속품·메모·확인서 줄 연결)은 기존 units(jsonb) 안에 들어가서 칸을 더하지 않습니다.
--
-- 기존 줄(시험 보고들): 새 칸은 기본값('{}'·'[]'·'')으로 채워집니다 — 상수 기본값이라 표를 다시 쓰지 않고 바로 끝남.
--   아래 검사(배열·5개까지)는 기본값에서 통과합니다. 기존 칸·검사·색인·트리거는 건드리지 않습니다.
-- 데이터를 바꾸는 문장 없음(insert·update·delete 없음).
-- 여러 번 실행해도 안전: add column if not exists / create index if not exists /
--   검사는 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션 — 틈 없음, 중간에 실패하면 그 블록 전부 원래대로).
-- 같은 이름의 칸이 이미 다른 모양으로 있으면(이 파일 밖에서 만든 것) 아무것도 바꾸기 전에 멈춥니다(맨 앞 확인).
-- 권한: 같은 표라 위의 RLS(정책 없음)·anon·authenticated 권한 회수가 새 칸에도 그대로 — 서버(관리자 키)만 읽고 씀.
--   정책·grant 를 만들지 않습니다.
--
-- 실행 순서: 이 블록 → 앱 배포(설계 §5-1). 지금 돌고 있는 앱은 새 칸을 읽지도 쓰지도 않으므로 먼저 실행해도 그대로입니다.
--   앱이 먼저 배포돼도 화면은 안 죽음 — 새 칸이 없다는 오류(42703/PGRST204 + 칸 이름)면 앱이 옛 칸으로 다시 읽고
--   "SQL 블록 C 를 먼저 실행해 주세요" 띠 + 확인서 불러오기만 꺼짐(확인서 없이 쓰는 예전 흐름은 됨).
--
-- 되돌리기(롤백) — 앱을 먼저 블록 C 전으로 되돌린 뒤에:
--   !! 지우면 영구히 사라집니다: 보고마다 고른 확인서 번호(confirm_ids)·그때의 확인서 사본(confirms)·
--      안 들어온 기기와 이유(missing_units)·특이사항(note). 같은 확인서의 "이미 들어옴" 잠금도 풀립니다.
--      기기마다 적은 상태·부속품·메모는 units 안이라 남지만, 어느 확인서 줄이었는지 보여 줄 사본이 없어집니다.
--      이미 나간 카톡 글은 message 칸에 그대로 남습니다.
--      데이터가 있으면 먼저 Table Editor 에서 it_withdrawal_reports 를 CSV 로 내보내 두세요.
--      칸을 지우면 그 칸의 검사·색인도 같이 지워집니다. !!
--   alter table public.it_withdrawal_reports
--     drop column if exists confirm_ids,
--     drop column if exists confirms,
--     drop column if exists missing_units,
--     drop column if exists note;
--   notify pgrst, 'reload schema';
-- ==================================================================

-- 먼저 확인(아무것도 바꾸기 전에 — 쉬운 말로 멈춤)
--   ① 표가 없으면(①단계 SQL 전) ② 네 칸 중 이미 있는 칸이 모양(종류·not null·기본값)이 다르면
--      (add column if not exists 는 같은 이름이 있으면 조용히 건너뛰어서 — 그대로 두면 아래 검사·앱이 엉뚱하게 깨짐)
do $$
declare
  bad text;
begin
  if to_regclass('public.it_withdrawal_reports') is null then
    raise exception '반출 보고 표(it_withdrawal_reports)가 없어요 — supabase/withdrawal_schema.sql 파일 전체를 먼저 실행해 주세요.';
  end if;

  select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod), ', ' order by a.attnum)
    into bad
    from pg_attribute a
    join (values ('confirm_ids', 'text[]'), ('confirms', 'jsonb'), ('missing_units', 'jsonb'), ('note', 'text')) as w(col, typ)
      on w.col = a.attname
   where a.attrelid = 'public.it_withdrawal_reports'::regclass
     and a.attnum > 0
     and not a.attisdropped
     and (format_type(a.atttypid, a.atttypmod) <> w.typ or not a.attnotnull or not a.atthasdef);

  if bad is not null then
    raise exception '반출 보고 표에 같은 이름의 칸(%)이 다른 모양으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;
end
$$;

-- 칸 4개(한 문장 — 넷이 같이 생기거나 같이 안 생김). 기존 줄은 기본값으로 채워짐.
alter table public.it_withdrawal_reports
  add column if not exists confirm_ids   text[] not null default '{}'::text[],
  add column if not exists confirms      jsonb  not null default '[]'::jsonb,
  add column if not exists missing_units jsonb  not null default '[]'::jsonb,
  add column if not exists note          text   not null default '';

-- 모양 검사 — 같은 이름으로 지우고 다시 만듦(위 ①의 값 목록 검사와 같은 방식, DO 블록 하나라 틈 없음).
do $$
begin
  -- 확인서 사본·안 들어온 줄은 배열([…])만(위 units·photos 와 같은 꼴). 기본값 '[]' 은 통과.
  alter table public.it_withdrawal_reports drop constraint if exists it_withdrawal_reports_confirms_is_array;
  alter table public.it_withdrawal_reports add constraint it_withdrawal_reports_confirms_is_array
    check (jsonb_typeof(confirms) = 'array');

  alter table public.it_withdrawal_reports drop constraint if exists it_withdrawal_reports_missing_units_is_array;
  alter table public.it_withdrawal_reports add constraint it_withdrawal_reports_missing_units_is_array
    check (jsonb_typeof(missing_units) = 'array');

  -- 보고 하나에 확인서 5개까지(P9). 기본값 '{}' = 0개 → 통과. id 꼴(16자 영문·숫자)은 서버가 검사.
  alter table public.it_withdrawal_reports drop constraint if exists it_withdrawal_reports_confirm_ids_max;
  alter table public.it_withdrawal_reports add constraint it_withdrawal_reports_confirm_ids_max
    check (cardinality(confirm_ids) <= 5);
end
$$;

-- "이 확인서로 이미 보낸 보고" 찾기(earlierReportsByConfirm — confirm_ids @> 또는 && 로 찾음).
-- GIN(배열 기본 방식)은 @>(PostgREST cs)·&&(ov) 둘 다 씀. 확인서 없는 보고('{}')도 들어가지만 작음.
create index if not exists it_withdrawal_reports_confirm_ids_idx
  on public.it_withdrawal_reports using gin (confirm_ids);

-- 칸 설명(Supabase Table Editor 에 보임)
comment on column public.it_withdrawal_reports.confirm_ids   is '블록 C — 고른 영업 확인서 id(it_sales_confirms.id) 최대 5개. FK 없음. 같은 확인서의 이전 보고 찾기(GIN)';
comment on column public.it_withdrawal_reports.confirms      is '블록 C — 보낼 때 확인서 사본 [{id, docNo, type, ver, company, region, date, leaseNo, reasonLabel, requester, salesDeleted, lines, otherLineCount}] — 연락처·주소·임대료 없음';
comment on column public.it_withdrawal_reports.missing_units is '블록 C — 확인서에 있는데 안 들어온 IT 줄 [{confirmId, lineKey, reason, text}] — reason: 고객 보관·분실·다음에 회수·확인서 잘못·기타';
comment on column public.it_withdrawal_reports.note          is '블록 C — 보고 전체 특이사항(300자 한도는 서버가 검사)';

notify pgrst, 'reload schema';
