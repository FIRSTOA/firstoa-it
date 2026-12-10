-- =============================================================================
-- 출고 준비 리스트 (출고 메뉴) — 원본: first-as-search 백오피스 출고 준비 기능 이식
--   일정 원본은 통합캘린더(it_calendar_events, 네이버 CalDAV 동기화)를 그대로 씁니다.
--   (원본처럼 Edge Function / pg_cron / naver_events 를 새로 만들지 않음)
-- 여러 번 실행해도 안전합니다(if not exists).
-- =============================================================================

-- 1) 네이버 "중요(★)" 표시 — 동기화가 채움. 앱의 important(앱 전용 별표)와는 별개.
alter table public.it_calendar_events
  add column if not exists naver_important boolean not null default false;
create index if not exists it_calendar_events_naver_important_idx
  on public.it_calendar_events (date) where naver_important or important;

-- 2) 일정별 준비 상태 — 사람마다 { overhaul_at, started_at, completed_at, handed_off }
create table if not exists public.it_prep_events (
  event_id    uuid primary key references public.it_calendar_events(id) on delete cascade,
  prep_checks jsonb not null default '{}'::jsonb,
  prep_note   text not null default '',
  updated_at  timestamptz not null default now()
);
alter table public.it_prep_events enable row level security;

-- 3) 준비 담당자 명단(👥 담당자 관리)
create table if not exists public.it_prep_people (
  name       text primary key,
  sort_order integer not null default 0,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.it_prep_people enable row level security;

-- 4) 완료 보고 사진 체크리스트 항목(화면에서 추가/삭제)
create table if not exists public.it_prep_photo_items (
  label      text primary key,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
alter table public.it_prep_photo_items enable row level security;
insert into public.it_prep_photo_items (label, sort_order) values
  ('확인서', 1),
  ('제품 라벨(모델·시리얼)', 2),
  ('자산번호 스티커', 3),
  ('부팅/윈도우 정품인증', 4),
  ('사양 화면(CPU·RAM·SSD)', 5),
  ('필수 프로그램 설치', 6),
  ('인터넷 연결', 7),
  ('구성품(어댑터·케이블·키보드·마우스)', 8),
  ('외관(정면·옆면·뒷면)', 9)
on conflict (label) do nothing;

-- 5) 완료 보고 — 일정 1건당 1개. 사진/기기는 jsonb, 보고 id 가 공개 앨범(/album?id=) 키.
create table if not exists public.it_prep_reports (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null unique references public.it_calendar_events(id) on delete cascade,
  company       text not null default '',
  model         text not null default '',
  author        text not null default '',
  units         jsonb not null default '[]'::jsonb,  -- [{ serial, assetId, grade }]
  photos        jsonb not null default '[]'::jsonb,  -- [{ path, url, at }]
  checked_items jsonb not null default '[]'::jsonb,  -- 체크한 사진 항목 label 목록
  note          text not null default '',
  message       text not null default '',
  sent_at       timestamptz,
  stock_applied jsonb not null default '[]'::jsonb,  -- 재고 위치를 이미 바꾼 자산번호(재발송 시 중복 방지)
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.it_prep_reports enable row level security;

-- 6) 별표 표시를 기존 일정에도 채우기 위해 동기화 지문을 비웁니다(일정 데이터는 안 지움).
--    다음 동기화부터 일정 본문을 다시 읽어 naver_important 를 채워요(몇 분에 걸쳐 나눠 처리).
delete from public.it_naver_sync_state;
update public.it_naver_calendars set ctag = '';

notify pgrst, 'reload schema';

-- ── 롤백(down) ─────────────────────────────────────────────────
-- drop table if exists public.it_prep_reports;
-- drop table if exists public.it_prep_photo_items;
-- drop table if exists public.it_prep_people;
-- drop table if exists public.it_prep_events;
-- drop index if exists public.it_calendar_events_naver_important_idx;
-- alter table public.it_calendar_events drop column if exists naver_important;

-- ── 2026-11-20 추가: 재고 반영 결과(stock_issues) ──────────────────
-- ※ 이미 위 파일을 실행한 DB 는 **이 블록만** 복사해서 실행하세요. 파일 전체를 다시 실행해도 표·데이터는
--   안 지워지지만, 6) 이 네이버 동기화 지문을 비워 일정 본문을 처음부터 다시 읽게 해요(몇 분 걸림).
-- 무엇: 완료 보고를 보낸 뒤 IT재고 위치를 '임대중'으로 못 바꾼 기기를 자산번호별로 적어 둠.
--   예) {"A123": {"reason": "not_found", "message": "IT재고에 없는 자산번호예요", "at": "2026-11-20T01:23:45Z"}}
--   reason: not_found(IT재고에 없음) / error(시트 쓰기 실패 등). 반영되면 그 번호는 여기서 빠지고 stock_applied 로 감.
-- 왜: 재고 반영은 카톡 발송 응답 뒤(after)에 돌아서 실패해도 화면에 못 알렸음 → 완료 보고 창·출고 준비 목록·홈 카드가
--   이 칸을 읽어 "재고 반영 안 됨 n대 · 재고 다시 반영"을 보여 줌.
-- 여러 번 실행해도 안전(if not exists). 실행 전에도 앱은 돌아감(이 칸이 없으면 "기기 − stock_applied"로만 셈).
-- 되돌리기: alter table public.it_prep_reports drop column if exists stock_issues;
alter table public.it_prep_reports add column if not exists stock_issues jsonb not null default '{}'::jsonb;
notify pgrst, 'reload schema';

-- ── 2026-12-10 추가: 블록 W — 위탁·★ 일정은 누가 가는지(consign_prep) ──────────
-- ※ 어디서: **IT 웹앱 Supabase** 의 SQL Editor 에서 **이 블록만** 복사해서 한 번 실행하세요(CS 앱·메신저 Supabase 아님).
--   파일 전체를 다시 실행해도 표·데이터는 안 지워지지만, 위 6) 이 네이버 동기화 지문을 비워 일정 본문을
--   처음부터 다시 읽게 해요(몇 분 걸림).
-- 무엇: 출고 준비 일정마다 "누가 가는지"를 적어 두는 칸 3개(it_prep_events).
--   consign_prep    = 빈 값(기본값 — 제목 맨 앞에 ★ 이 있으면 상대방이 감, 없으면 우리가 감)
--                     / 'ours'(우리가 감) / 'consignor'(상대방 — 위탁사·매입처가 감). 이 세 값만 들어가게 검사를 걺.
--   consign_prep_by = 마지막으로 고른 사람 이름, consign_prep_at = 고른 시각.
--   출고 준비·확인서 상세의 [우리가 가요] [상대방이 가요] [기본값으로] 단추만 씀. 저장값이 ★ 기본값보다 우선.
--   네이버·시트·카톡에는 안 씀. 기존 줄은 빈 값(기본값대로)으로 채워져 실행 직후 화면은 지금과 같음.
-- 실행 전에도 앱은 돌아감: 칸이 없으면 단추만 잠기고("SQL 블록 W 실행 전") 제목 ★ 기본값대로 셈.
-- 보안은 이 표 그대로(RLS 켜짐·정책 없음 → 서버만 읽고 씀). 색인 없음(event_id 기본 열쇠로만 읽음).
-- 여러 번 실행해도 안전: 칸은 if not exists, 검사는 이름으로 찾아 있으면 건너뜀,
--   같은 이름의 칸이 다른 모양으로 이미 있으면 아무것도 안 바꾸고 멈춤.
-- 되돌리기(저장한 "누가 가는지"가 지워지고 앱은 ★ 기본값대로 돌아감 — 지우기 전 Table Editor 에서 CSV 로 내보내 두면 안전):
--   alter table public.it_prep_events drop constraint if exists it_prep_events_consign_prep_check;
--   alter table public.it_prep_events
--     drop column if exists consign_prep_at, drop column if exists consign_prep_by, drop column if exists consign_prep;
--   notify pgrst, 'reload schema';
-- 설계 docs/tasks/2026-12-10-delivery-mode-badges.md DM5~DM7 · §7-1.

-- 먼저 확인: 표가 있는지 · 같은 이름의 칸이 다른 모양으로 이미 있지 않은지(있으면 아무것도 안 바꾸고 멈춤)
do $$
declare
  bad text;
begin
  if to_regclass('public.it_prep_events') is null then
    raise exception '출고 준비 표(it_prep_events)가 없어요 — supabase/shipment_prep_schema.sql 파일 전체를 먼저 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
                    || case when a.attnotnull then ' not null' else '' end
                    || case when a.atthasdef then ' default' else '' end,
                    ', ' order by a.attnum)
    into bad
    from pg_attribute a
    join (values
           ('consign_prep',    'text',                     true,  true),
           ('consign_prep_by', 'text',                     true,  true),
           ('consign_prep_at', 'timestamp with time zone', false, false)
         ) as w(col, typ, want_notnull, want_default)
      on w.col = a.attname
   where a.attrelid = 'public.it_prep_events'::regclass
     and a.attnum > 0
     and not a.attisdropped
     and (format_type(a.atttypid, a.atttypmod) <> w.typ
          or a.attnotnull <> w.want_notnull
          or a.atthasdef  <> w.want_default);

  if bad is not null then
    raise exception '출고 준비 표에 같은 이름의 칸(%)이 다른 모양으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;
end
$$;

-- 칸 3개(한 문장 — 셋이 같이 생기거나 같이 안 생김). 기존 줄은 ''·''·null 로 채워짐(= ★ 기본값대로).
alter table public.it_prep_events
  add column if not exists consign_prep    text not null default '',
  add column if not exists consign_prep_by text not null default '',
  add column if not exists consign_prep_at timestamptz;

-- 검사: consign_prep 은 '' · 'ours' · 'consignor' 셋만. 이름 고정 — 이미 있으면 건너뜀.
do $$
begin
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.it_prep_events'::regclass
                   and conname  = 'it_prep_events_consign_prep_check') then
    alter table public.it_prep_events
      add constraint it_prep_events_consign_prep_check check (consign_prep in ('', 'ours', 'consignor'));
  end if;
end
$$;

-- 칸 설명(Supabase Table Editor 에 보임)
comment on column public.it_prep_events.consign_prep    is '누가 가는지 — 빈 값 = 기본값(제목 맨 앞 ★ 면 상대방, 아니면 우리) · ours = 우리가 감 · consignor = 상대방(위탁사·매입처)이 감. 출고 준비·확인서 상세 단추만 씀(블록 W)';
comment on column public.it_prep_events.consign_prep_by is '누가 가는지를 마지막으로 고른 사람(블록 W)';
comment on column public.it_prep_events.consign_prep_at is '누가 가는지를 마지막으로 고른 시각(블록 W)';

notify pgrst, 'reload schema';
