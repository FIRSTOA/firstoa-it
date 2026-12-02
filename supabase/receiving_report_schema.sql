-- ==================================================================
-- 입고 보고 카톡 — 표 1개 (2026-12-02)
--
-- 목적: /receiving(입고 대장)에서 입고완료한 기기를 사진·자산번호와 함께 한 묶음으로
--       카톡방 '! IT 입고' 에 알리는 "입고 보고"의 우리 기록.
--         it_receiving_reports  입고 보고 — 입고완료 창 [확인] 한 번 = 보고 하나 = 카톡 한 번(기기 1~50대).
--                               id = 사진 폴더(저장소 prep-photos 의 receiving/<id>/)·공개 앨범(/album?id=) 키.
--                               units 는 보낼 때의 기기 사본(매입가·구매 링크·비고·연락처 없음 — 구매입고 줄만 요청자·요청일, 설계 T6)
--                               → 입고 대장 줄을 나중에 지워도 카톡 글·앨범은 그대로.
--       설계: docs/tasks/2026-12-02-receiving-kakao.md §3 (맨 위 "사용자 답" → 결정 R1~R20 이 우선)
--
-- 실행 방법: Supabase SQL Editor 에서 한 번 실행 (New query 에 이 파일 전체를 붙여넣고 Run). 앱 배포 전에.
-- 여러 번 실행해도 안전합니다 (create table if not exists / create index if not exists /
-- drop trigger if exists / create or replace / 개수 검사는 같은 이름으로 지우고 다시 만듦 — DO 블록 하나라 틈 없음).
-- 같은 이름의 표가 이미 다른 모양으로 있으면(이 파일 밖에서 만든 것) 색인·검사·권한을 바꾸기 전에 멈춥니다.
-- 데이터를 바꾸는 문장 없음(insert·update·delete 없음).
-- 기존 표는 건드리지 않습니다 — it_receiving_log 에 칸을 더하지 않고 FK 도 걸지 않습니다
--   (receiving_ids 는 배열이라 FK 를 못 걸고, 입고 줄을 지워도 보고·앨범은 남아야 해서 — 설계 §3).
-- 먼저 있어야 하는 것: 없음(FK 없음. updated_at 함수 public.set_updated_at() 은 이 파일이 같은 내용으로 다시 만듦).
-- 새 표라 칸은 create table 안에만 있습니다 — 나중에 칸을 더할 땐 이 파일 맨 끝에 add column if not exists 블록으로.
--
-- 이 표가 없으면(SQL 전): 입고완료 창의 카톡 상자 자리에 "SQL 을 먼저 실행해 주세요" 한 줄,
--   입고완료(IT재고 반영)는 예전처럼 됨(판정은 42P01/PGRST205 만 — 설계 R20).
--
-- 보안: 다른 it_* 대장과 같은 모델 — RLS 켜고 정책 없음 + anon·authenticated 권한 회수(표)
--       → 서버(관리자 키, service_role)로만 접근. 브라우저가 직접 읽는 길은 없습니다(공개 앨범도 서버가 읽어 그림).
--       id 가 uuid(DB 기본값 없음)라 번호 시퀀스가 없어 시퀀스 권한 회수는 필요 없습니다.
--       이 표에는 작성자 이름·특이사항·카톡 글 전문과 기기 사본(업체·모델·시리얼·자산번호·위치)이 들어갑니다.
--
-- 되돌리기(롤백): 아래 두 줄. 색인·트리거·검사도 같이 지워집니다.
--   !! 보낸 입고 보고가 있으면 지우는 순간 카톡에 나간 앨범 링크(/album?id=)가 "없는 앨범"이 되고,
--      보고 내용(기기 사본·작성자·특이사항·카톡 글·발송 상태)이 영구히 사라집니다.
--      입고 대장(it_receiving_log)과 IT재고 시트는 이 표와 따로라 그대로 남습니다.
--      데이터가 있으면 먼저 Table Editor 에서 it_receiving_reports 를 CSV 로 내보내 두세요.
--      사진 파일(저장소 prep-photos 의 receiving/ 폴더)은 표를 지워도 남습니다(필요하면 Storage 화면에서 따로). !!
--   drop table if exists public.it_receiving_reports;
--   notify pgrst, 'reload schema';
-- (public.set_updated_at() 함수는 다른 표들도 쓰므로 지우지 않습니다.)
-- ==================================================================


-- ------------------------------------------------------------------
-- 입고 보고 — 보고 하나 = 한 줄(기기 1~50대). 서버 액션만 씀(lib/receivingReport/store.ts·album.ts).
--    문자열 칸은 not null default ''(다른 대장처럼 — 빈 값은 ''). null 을 보내면 23502.
--    jsonb 칸도 not null — null 을 보내면 23502, 모양(배열이 아님)이 다르면 23514.
-- ------------------------------------------------------------------
create table if not exists public.it_receiving_reports (
  -- 창을 열 때 서버가 정한 uuid — 사진 폴더·공개 앨범 키.
  -- 기본값을 일부러 두지 않음: 앱이 id 를 빼먹으면 23502 로 실패(사진 폴더와 다른 id 의 보고가 생기지 않게).
  -- 같은 id 로 두 번 INSERT = 23505 → 앱은 그 줄을 읽어 "이미 저장됨".
  id              uuid primary key,

  report_date     date not null default ((now() at time zone 'Asia/Seoul')::date),  -- 보고한 날(한국 날짜)

  -- 이 보고에 든 입고 대장 줄 id(it_receiving_log.id 와 같은 uuid). 1~50개, 빈 배열·null 원소 금지(아래 검사).
  -- 기본값을 일부러 두지 않음(설계 표의 default '{}' 는 아래 검사에 늘 걸리므로 — 빼먹으면 23502 로 바로 알게).
  -- FK 없음(배열). 같은 줄이 두 보고에 드는 것은 DB 가 막지 못함 — 서버가 INSERT 전에 && 로 겹침을 찾아 뺌(설계 R7).
  receiving_ids   uuid[] not null,

  -- 보낼 때의 기기 사본 [{ receivingId, kind, category, brand, model, assetId, serial, location, vendor, quantity, requester?, requestDate? }]
  -- 매입가·구매 링크·비고(notes)·연락처는 넣지 않음. 요청자(manager 정리본)·요청일은 구매입고 줄만(사용자 답 Q4 — 설계 T1~T6).
  units           jsonb not null default '[]'::jsonb
                  constraint it_receiving_reports_units_is_array check (jsonb_typeof(units) = 'array'),
  -- 사진 [{ path, url, at }] 올린 순서 — 보낼 때 서버가 폴더를 다시 읽은 목록. path 는 서버가 정한 'receiving/<id>/…' 만.
  photos          jsonb not null default '[]'::jsonb
                  constraint it_receiving_reports_photos_is_array check (jsonb_typeof(photos) = 'array'),

  author          text not null default '',   -- 작성자(출고 준비 담당자 명단에서 고르거나 직접 입력 — 앱이 필수 검사)
  note            text not null default '',   -- 특이사항(300자 한도는 서버가 검사)
  message         text not null default '',   -- 카톡 글 전문(서버가 DB 값으로 만듦 — 🔁 다시 보내기는 이 값 그대로)

  -- 카톡(outbox) 넣음. 비었을 때만 조건부 update 로 먼저 차지 → 확실한 거절이면
  -- DB 가 준 sent_at 문자열 그대로 비교해 내가 차지한 값일 때만 null 로 되돌림(설계 R6). 차지 뒤엔 다시 안 씀.
  sent_at         timestamptz,
  kakao_error     text not null default '',   -- 마지막 카톡 실패 이유·처리 중 표시(쉬운 말만 — 키·원문 없음). 성공하면 ''
  kakao_tried_at  timestamptz,                -- 마지막 카톡 시도

  created_at      timestamptz not null default now(),
  -- 동시 수정 확인용(트리거가 **모든 update** 에서 갱신 — 카톡 차지도 바꿈).
  -- 비교는 DB 가 준 문자열 그대로 .eq (JS Date 로 바꾸면 µs 가 잘려 늘 충돌).
  updated_at      timestamptz not null default now()
);


-- 먼저 확인 — 같은 이름의 표가 이 파일 밖에서 다른 모양으로 이미 있었으면(create table if not exists 는 조용히 건너뜀)
-- 아래 색인·검사·트리거·권한을 바꾸기 전에 쉬운 말로 멈춤. 처음 실행이면 방금 만든 표라 늘 통과.
-- (칸 이름·종류·not null·기본값 있음 여부만 봄. 나중에 이 파일 끝에 칸을 더하면 여기 목록은 그대로 둬도 됨 — 없는 칸만 찾음)
do $$
declare
  bad text;
begin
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
      ( 2, 'report_date',    'date',                     true,  true ),
      ( 3, 'receiving_ids',  'uuid[]',                   true,  false),
      ( 4, 'units',          'jsonb',                    true,  true ),
      ( 5, 'photos',         'jsonb',                    true,  true ),
      ( 6, 'author',         'text',                     true,  true ),
      ( 7, 'note',           'text',                     true,  true ),
      ( 8, 'message',        'text',                     true,  true ),
      ( 9, 'sent_at',        'timestamp with time zone', false, false),
      (10, 'kakao_error',    'text',                     true,  true ),
      (11, 'kakao_tried_at', 'timestamp with time zone', false, false),
      (12, 'created_at',     'timestamp with time zone', true,  true ),
      (13, 'updated_at',     'timestamp with time zone', true,  true )
    ) as w(ord, col, typ, nn, def)
    left join pg_attribute a
      on a.attrelid = 'public.it_receiving_reports'::regclass
     and a.attname = w.col
     and a.attnum > 0
     and not a.attisdropped
   where a.attname is null
      or format_type(a.atttypid, a.atttypmod) <> w.typ
      or a.attnotnull <> w.nn
      or (w.def and not a.atthasdef);

  if bad is not null then
    raise exception '입고 보고 표(it_receiving_reports)가 이미 다른 모양으로 있어요 — 칸: % — 색인·검사·권한은 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;
end
$$;


create index if not exists it_receiving_reports_created_idx on public.it_receiving_reports (created_at desc);
-- 겹침 찾기(설계 R7 — receiving_ids && 이번 ids, PostgREST .overlaps = ov)·"이 줄이 든 보고"(@>, cs).
-- GIN 배열 기본 방식이 && · @> 둘 다 씀.
create index if not exists it_receiving_reports_receiving_ids_idx
  on public.it_receiving_reports using gin (receiving_ids);


-- 개수 검사 — 같은 이름으로 지우고 다시 만듦(한도를 바꾸면 이 파일을 고쳐 다시 실행 — 앱 한도 R18 과 같이).
-- DO 블록 하나 = 한 트랜잭션 → 지우고 다시 만드는 사이에 검사 없는 틈이 없고, 중간에 실패하면 전부 원래대로.
do $$
begin
  -- 입고 대장 줄 1~50개(설계 R18), 1차원, null 원소 없음.
  -- case 로 순서를 정함: 빈 배열은 array_ndims 가 null → 거절, 다차원 배열은 array_position 을 부르기 전에 거절.
  -- 같은 id 가 두 번 든 배열은 DB 가 막지 않음(앱이 중복을 뺀 뒤 보냄).
  alter table public.it_receiving_reports drop constraint if exists it_receiving_reports_receiving_ids_count;
  alter table public.it_receiving_reports add constraint it_receiving_reports_receiving_ids_count
    check (
      case
        when array_ndims(receiving_ids) = 1
          then cardinality(receiving_ids) between 1 and 50
               and array_position(receiving_ids, null) is null
        else false
      end
    );
end
$$;


-- ------------------------------------------------------------------
-- updated_at 자동 갱신(schema.sql 의 것과 내용이 똑같음 — 없을 때를 대비해 다시 만들어 둠)
-- ------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists it_receiving_reports_set_updated_at on public.it_receiving_reports;
create trigger it_receiving_reports_set_updated_at
  before update on public.it_receiving_reports
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근.
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated 권한을 자동으로 주므로 명시적으로 회수)
-- ------------------------------------------------------------------
alter table public.it_receiving_reports enable row level security;

revoke all on table public.it_receiving_reports from anon, authenticated;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on table public.it_receiving_reports is '입고 보고 카톡(! IT 입고) — 입고완료 창 [확인] 한 번 = 한 줄(기기 1~50대·사진·카톡 글). id = 사진 폴더·공개 앨범 키. 서버만 씀';

comment on column public.it_receiving_reports.id             is '서버가 창 열 때 정한 uuid(기본값 없음) — 사진 폴더 prep-photos/receiving/<id>/·/album?id= 키';
comment on column public.it_receiving_reports.report_date    is '보고한 날(한국 날짜)';
comment on column public.it_receiving_reports.receiving_ids  is '이 보고에 든 입고 대장 줄 it_receiving_log.id — 1~50개(검사), FK 없음. 겹침 찾기 GIN';
comment on column public.it_receiving_reports.units          is '보낼 때 기기 사본 [{receivingId, kind, category, brand, model, assetId, serial, location, vendor, quantity, requester?, requestDate?}] — 매입가·링크·비고·연락처 없음, 요청자·요청일은 구매입고 줄만';
comment on column public.it_receiving_reports.photos         is '사진 [{path, url, at}] — 보낼 때 서버가 receiving/<id>/ 폴더를 다시 읽은 목록';
comment on column public.it_receiving_reports.author         is '작성자';
comment on column public.it_receiving_reports.note           is '특이사항(300자 한도는 서버가 검사)';
comment on column public.it_receiving_reports.message        is '카톡 글 전문(서버가 만듦) — 다시 보내기는 이 값 그대로';
comment on column public.it_receiving_reports.sent_at        is '카톡 넣음 — 비었을 때만 조건부 update 로 차지, 확실한 거절이면 차지한 값일 때만 되돌림';
comment on column public.it_receiving_reports.kakao_error    is '마지막 카톡 실패 이유·처리 중 표시(쉬운 말만 — 키·원문 없음). 성공하면 빈 값';
comment on column public.it_receiving_reports.kakao_tried_at is '마지막 카톡 시도';

notify pgrst, 'reload schema';
