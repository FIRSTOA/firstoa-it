-- ==================================================================
-- AI 구독 결제(메일 영수증) — 표 3개 it_ai_import_batches · it_ai_receipts · it_ai_fx (2026-12-15)
--   순서표 48번 = 이 파일 전체.
--
-- 목적(쉬운 말):
--   /ai-subscription(계약관리 › AI 구독 결제)에서 Claude·ChatGPT·Supabase·Vercel 같은 서비스의 결제 영수증을 모아
--   서비스별·월별 금액과 "확인 필요"를 보는 기능의 우리 기록입니다. 메일은 어사이드(이 PC 의 AI 브라우저)가 읽고,
--   사람이 그 결과를 화면에 붙여넣어 [저장]할 때만 이 표에 쌓입니다(서버는 메일에 붙지 않음).
--     it_ai_import_batches  붙여넣기 한 번 = 한 줄(누가·언제·어느 메일함·어느 기간·숫자). **올린 글 원문 칸 없음.**
--     it_ai_receipts        영수증 하나 = 한 줄. 중복 열쇠 dedup_key 가 유일 → 같은 영수증을 또 올려도 한 줄.
--                           진짜 삭제 없음 — 숫자에서 빼기는 state 'void'.
--     it_ai_fx              달러 → 원화 환율(기본 'base' 한 줄 + 달마다 'YYYY-MM' 한 줄). 원화 금액은 화면에서 계산 — 저장 안 함.
--   설계: docs/tasks/2026-12-15-ai-subscription-mail.md (맨 위 "사용자 답" → 결정 표 AM → §5 데이터 → §4-2 검사).
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다.
--    그룹웨어·영업웹·CS 앱·카톡 메신저·카드 결의서 화면(firstoa-system) 쪽 Supabase 에서 실행하지 마세요. !!
--
-- 실행 방법: Supabase SQL Editor 에서 한 번 실행 — New query 에 이 파일 전체를 붙여넣고 Run. 앱 배포 전·후 아무 때나.
--
-- 실행 전에도 앱이 도나요: 네.
--   · 지금 돌고 있는 앱은 이 표들을 모릅니다 — 먼저 실행해도 그대로입니다.
--   · AI 구독 결제 화면 판이 이 SQL 보다 먼저 배포되면 그 화면만 "SQL 48번 먼저" 띠(표 없음 판정 42P01/PGRST205 만) — 다른 화면은 그대로.
--
-- 먼저 있어야 하는 것: 없음 — 세 표는 서로만 가리킴. updated_at 함수 public.set_updated_at() 은 이 파일이 같은 내용으로 다시 만듦
--   (supabase/schema.sql·notice_schema.sql 과 글자까지 같은 함수 — 다른 표의 트리거도 그대로 씀).
--
-- 여러 번 실행해도 안전합니다: create table if not exists / create index if not exists / drop trigger if exists /
--   create or replace / 검사(check)는 같은 이름으로 지우고 다시 만듦(DO 블록 하나 = 한 트랜잭션 — 틈 없음, 중간에 실패하면 그 블록 전부 원래대로).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 검사·트리거를 같은 이름으로 지우고 바로 다시 만드는 줄
--   (drop constraint if exists · drop trigger if exists)과 아래 되돌리기 예시 글자 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
-- 맨 앞 확인에서 **아무것도 바꾸기 전에** 쉬운 말로 멈추는 경우: 세 이름이 표가 아닌 것(뷰 등)으로 있음 ·
--   표가 이미 다른 모양(칸·기본 열쇠·겹침 막기·연결)으로 있음 · 색인·열쇠 이름이 다른 것에 쓰여 있음 · 검사 이름이 검사 아닌 것에 쓰여 있음.
-- 데이터를 바꾸는 문장 없음(insert·update·delete 없음 — 기본 환율도 사람이 화면에서 처음 넣음). 기존 표는 건드리지 않습니다.
-- 새 표라 칸은 create table 안에만 있습니다 — 나중에 칸을 더할 땐 이 파일 맨 끝에 블록(add column if not exists)으로.
-- 표 이름 상수(lib/supabase/server.ts)는 이 파일이 아니라 개발실이 더합니다.
--
-- 보안: 다른 it_* 대장과 같은 모델 — 세 표 모두 RLS 켜고 정책 없음 + anon·authenticated 권한 회수 → 서버(관리자 키, service_role)로만.
--   정책·뷰를 만들지 않습니다. 기본 열쇠가 uuid·글자라 번호 시퀀스가 없어 시퀀스 권한 회수는 필요 없습니다.
--   service_role 에게만 읽기·쓰기를 **글자로 적어** 줍니다(grant) — 지금까지는 Supabase 가 새 표에 저절로 주던 권한이라 결과는 같고,
--   그 기본값이 바뀌어도 앱이 막히지 않게 하려는 것입니다. 브라우저(anon·authenticated)에는 아무것도 주지 않습니다.
--   들어가는 것: 서비스·상품·결제일·금액·좌석·영수증 번호·메일 받은 날·보낸 곳 도메인·메일 제목·카드 끝 4자리·올린/고친 사람 이름.
--   **안 들어가는 것**: 메일 본문·첨부·올린 글 원문 · 카드 번호 · 메일 주소 · 전화 · 청구 이름·주소 · 사업자 번호(앱이 넣기 전에 가림 — 설계 §4-2).
--   → 서버 로그·오류 문구·응답에 값을 넣지 말 것(code·건수만). 특히 23514·23505 오류의 details("Failing row contains (…)")에는
--     줄 값이 통째로 들어 있음(제약 이름은 message 에 있음 — 이름만 보고 판단). Supabase 관리 화면에 들어가는 사람은 이 표들을 볼 수 있습니다.
--
-- 앱이 지킬 약속(이 파일이 막지 못하는 코드 쪽 — 읽고 쓰기는 lib/aiSubscription/store.ts 한 곳):
--   · 표 없음 판정은 42P01/PGRST205 **만** → "SQL 48번 먼저". 권한 오류(42501) 등을 "없음"으로 보지 말 것.
--   · 문자열 칸은 not null default ''(모르는 값은 '') — 어사이드 JSON 의 null 을 그대로 보내면 23502 → '' 로 바꿔 넣을 것.
--     null 이 되는 칸은 mail_date·kind_override·subtotal·tax·krw_actual·seats·batch_id·edited_at·period_from·period_to·collected_at 뿐.
--     기본값을 **일부러 안 둔** 칸(빼먹으면 23502): it_ai_receipts 의 dedup_key·source·vendor_key·kind·state·paid_on·currency·total ·
--     it_ai_import_batches.fingerprint · it_ai_fx 의 key·rate.
--   · 여러 줄을 한 번에 insert 하면 **한 줄만 검사에 걸려도 그 묶음이 전부 안 들어감** → 넣기 전에 앱이 거름:
--     '못 읽음'(저장 안 함)으로 볼 것 = total 이 소수 2자리로 맞춘 뒤 0 이하·1조 이상(numeric(14,2) 한도 — 넘으면 22003) · 통화가 영문 대문자 3글자 아님 · 결제일 없음/날짜 아님.
--     '확인 필요'(저장함, state 'check') = 그 밖 전부. 한도가 있는 글자는 넣기 전에 자름(아래 검사의 숫자 — char_length 는 한글 한 글자 = 1,
--     자바스크립트 문자열 길이가 아니라 코드포인트로 셀 것: Array.from(s).slice(0, n).join('')).
--   · dedup_key 는 **처음 넣은 뒤 바꾸지 않음** — 사람이 화면에서 서비스·날짜·금액을 고쳐도 그대로(바꾸면 같은 글을 다시 올릴 때 새 줄이 생김).
--     같은 열쇠 둘째 insert = 23505 + it_ai_receipts_dedup_key_key = "이미 누가 넣음"
--     (한 번에 넣을 땐 upsert onConflict 'dedup_key' + ignoreDuplicates = on conflict do nothing).
--   · 순서: 묶음(it_ai_import_batches) 한 줄을 **먼저** 넣고 그 id 를 영수증 batch_id 에(연결이라 묶음이 먼저 있어야 함 — 아니면 23503).
--   · 사람이 고침 = edited_fields 에 고친 칸 이름을 더함 — 이름은 **lib/aiSubscription/types.ts AiEditField 글자 그대로**(예 'paidOn' — DB 칸 이름 paid_on 아님).
--     두 꼴을 섞으면 "안 덮음" 비교가 조용히 어긋나므로 한 가지로만. check_reasons 는 code 만(소문자_밑줄). 값·제목을 넣지 말 것.
--   · 동시 수정 = DB 가 준 updated_at **문자열 그대로** .eq(JS Date 로 바꾸면 µs 가 잘려 늘 충돌). 트리거가 모든 update 에서 갱신.
--   · 진짜 삭제 없음 — 영수증·묶음에 delete 를 쓰는 코드를 만들지 말 것('void' 로). 환율은 칸을 비우면 그 달 줄을 지움(기본 환율로 돌아감).
--   · 읽기: Supabase 는 한 번에 최대 1000줄 — 건수는 count: 'exact', head: true, 합계는 .order('paid_on').order('id').range() 페이지로 끝까지, 필요한 칸만.
--     "이미 있나" 는 열쇠 목록으로만(.in('dedup_key', …) 200개씩).
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 정말 지워야 할 때 팀장과 확인하고 sql-review 를 거친 뒤 한 번만.
--   앱을 먼저 이 기능 전으로 되돌린 뒤에(앱이 남아 있으면 그 화면만 "SQL 48번 먼저" 띠 — 다른 화면은 그대로).
--   !! 지우면 영구히 사라짐: 모은 영수증 · **사람이 고친 값(서비스·종류·카드 실제 원화·메모)·숫자에서 뺀 표시** · 환율 · 언제 누가 올렸는지 기록.
--      메일은 그대로 남아 있어 어사이드로 다시 모을 수는 있지만, 사람이 고친 것은 되살릴 수 없습니다.
--      데이터가 있으면 먼저 Table Editor 에서 세 표를 CSV 로 내보내 두세요(금액·이름이 들어 있으니 다 쓴 뒤 지우세요). !!
--   먼저 셈:
--     select count(*) from public.it_ai_receipts;
--     select count(*) from public.it_ai_receipts where edited_at is not null or state = 'void';   -- 사람이 손댄 줄
--   영수증 → 묶음 순서로(영수증이 묶음을 가리킴 — 순서가 틀리면 멈춤):
--   drop table if exists public.it_ai_receipts;
--   drop table if exists public.it_ai_import_batches;
--   drop table if exists public.it_ai_fx;
--   notify pgrst, 'reload schema';
--   (색인·트리거·검사는 표와 같이 지워짐. public.set_updated_at() 함수는 다른 표들도 쓰므로 지우지 않습니다.)
-- ==================================================================


-- ------------------------------------------------------------------
-- 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤, 읽기만)
--   (가) 세 이름이 표가 아닌 것(뷰 등)으로 있나
--   (나) 표가 이미 있으면(create table if not exists 는 같은 이름이 있으면 모양을 안 보고 조용히 건너뜀)
--        칸 모양(종류 · not null · 기본값 있음/없음 — 둘 다 봄) · 기본 열쇠 · 겹침 막기(유일) · 연결(묶음을 지우면 비움)
--   (다) 색인·열쇠 이름이 다른 것에 쓰였나(보통 색인은 모양이 달라도 빠르기만 달라짐 — 이름만 봄)
--   (라) 아래에서 "지우고 다시 만들" 검사 이름이 검사 아닌 것(열쇠·연결 등)에 쓰였나 — 그것을 지우지 않게
--   처음 실행이면 표가 없어 (나)·(라)는 건너뜀. 다시 실행이면 이 파일이 만든 모양이라 늘 통과.
--   (나중 블록이 칸을 더해도 그대로 통과 — 여기 목록의 칸만 봄)
-- ------------------------------------------------------------------
do $$
declare
  bad text;
  t   text;
  rk  "char";
  r   record;
begin
  -- (가) 같은 이름이 표가 아닌 것으로
  foreach t in array array['it_ai_import_batches', 'it_ai_receipts', 'it_ai_fx'] loop
    rk := null;
    select c.relkind into rk from pg_class c where c.oid = to_regclass('public.' || t);
    if rk is not null and rk not in ('r', 'p') then
      raise exception '% 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', t;
    end if;
  end loop;

  -- (나-1) 칸 모양 — 있는 표만. 기본값은 "있어야 함/없어야 함" 둘 다 봄(예: state·total 에 기본값이 있으면 빼먹은 값이 조용히 들어감)
  select string_agg(
           w.tbl || '.' || w.col || coalesce(
             ' (지금: ' || format_type(a.atttypid, a.atttypmod)
               || case when a.attnotnull then ' not null' else '' end
               || case when a.atthasdef then ' default' else '' end || ')',
             ' (칸 없음)'),
           ', ' order by w.tbl, w.ord)
    into bad
    from (values
      ('it_ai_import_batches',  1, 'id',            'uuid',                     true,  true ),
      ('it_ai_import_batches',  2, 'fingerprint',   'text',                     true,  false),
      ('it_ai_import_batches',  3, 'mailboxes',     'text[]',                   true,  true ),
      ('it_ai_import_batches',  4, 'period_from',   'date',                     false, false),
      ('it_ai_import_batches',  5, 'period_to',     'date',                     false, false),
      ('it_ai_import_batches',  6, 'collected_at',  'timestamp with time zone', false, false),
      ('it_ai_import_batches',  7, 'aside_session', 'text',                     true,  true ),
      ('it_ai_import_batches',  8, 'counts',        'jsonb',                    true,  true ),
      ('it_ai_import_batches',  9, 'uploaded_by',   'text',                     true,  true ),
      ('it_ai_import_batches', 10, 'uploaded_at',   'timestamp with time zone', true,  true ),
      ('it_ai_receipts',        1, 'id',            'uuid',                     true,  true ),
      ('it_ai_receipts',        2, 'dedup_key',     'text',                     true,  false),
      ('it_ai_receipts',        3, 'source',        'text',                     true,  false),
      ('it_ai_receipts',        4, 'mailbox',       'text',                     true,  true ),
      ('it_ai_receipts',        5, 'mail_date',     'date',                     false, false),
      ('it_ai_receipts',        6, 'from_domain',   'text',                     true,  true ),
      ('it_ai_receipts',        7, 'subject',       'text',                     true,  true ),
      ('it_ai_receipts',        8, 'vendor_key',    'text',                     true,  false),
      ('it_ai_receipts',        9, 'vendor_text',   'text',                     true,  true ),
      ('it_ai_receipts',       10, 'product',       'text',                     true,  true ),
      ('it_ai_receipts',       11, 'kind',          'text',                     true,  false),
      ('it_ai_receipts',       12, 'kind_override', 'text',                     false, false),
      ('it_ai_receipts',       13, 'state',         'text',                     true,  false),
      ('it_ai_receipts',       14, 'check_reasons', 'text[]',                   true,  true ),
      ('it_ai_receipts',       15, 'receipt_no',    'text',                     true,  true ),
      ('it_ai_receipts',       16, 'paid_on',       'date',                     true,  false),
      ('it_ai_receipts',       17, 'currency',      'text',                     true,  false),
      ('it_ai_receipts',       18, 'subtotal',      'numeric(14,2)',            false, false),
      ('it_ai_receipts',       19, 'tax',           'numeric(14,2)',            false, false),
      ('it_ai_receipts',       20, 'total',         'numeric(14,2)',            true,  false),
      ('it_ai_receipts',       21, 'amount_text',   'text',                     true,  true ),
      ('it_ai_receipts',       22, 'krw_actual',    'numeric(14,0)',            false, false),
      ('it_ai_receipts',       23, 'seats',         'integer',                  false, false),
      ('it_ai_receipts',       24, 'card_last4',    'text',                     true,  true ),
      ('it_ai_receipts',       25, 'confidence',    'text',                     true,  true ),
      ('it_ai_receipts',       26, 'batch_id',      'uuid',                     false, false),
      ('it_ai_receipts',       27, 'edited_by',     'text',                     true,  true ),
      ('it_ai_receipts',       28, 'edited_at',     'timestamp with time zone', false, false),
      ('it_ai_receipts',       29, 'edited_fields', 'text[]',                   true,  true ),
      ('it_ai_receipts',       30, 'void_reason',   'text',                     true,  true ),
      ('it_ai_receipts',       31, 'note',          'text',                     true,  true ),
      ('it_ai_receipts',       32, 'created_by',    'text',                     true,  true ),
      ('it_ai_receipts',       33, 'created_at',    'timestamp with time zone', true,  true ),
      ('it_ai_receipts',       34, 'updated_at',    'timestamp with time zone', true,  true ),
      ('it_ai_fx',              1, 'key',           'text',                     true,  false),
      ('it_ai_fx',              2, 'rate',          'numeric(10,2)',            true,  false),
      ('it_ai_fx',              3, 'set_by',        'text',                     true,  true ),
      ('it_ai_fx',              4, 'updated_at',    'timestamp with time zone', true,  true )
    ) as w(tbl, ord, col, typ, nn, def)
    left join pg_attribute a
      on a.attrelid = to_regclass('public.' || w.tbl)
     and a.attname = w.col
     and a.attnum > 0
     and not a.attisdropped
   where to_regclass('public.' || w.tbl) is not null
     and (a.attname is null
          or format_type(a.atttypid, a.atttypmod) <> w.typ
          or a.attnotnull <> w.nn
          or a.atthasdef  <> w.def);

  if bad is not null then
    raise exception 'AI 구독 결제 표가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;

  -- (나-2) 기본 열쇠 = id · id · key / 겹침 막기(유일) = dedup_key 한 칸(같은 영수증 두 번을 막는 핵심 — 빠지면 소리 없이 두 줄)
  for r in
    select * from (values
      ('it_ai_import_batches', 'p', 'it_ai_import_batches_pkey',    'id'),
      ('it_ai_receipts',       'p', 'it_ai_receipts_pkey',          'id'),
      ('it_ai_receipts',       'u', 'it_ai_receipts_dedup_key_key', 'dedup_key'),
      ('it_ai_fx',             'p', 'it_ai_fx_pkey',                'key')
    ) as v(tbl, typ, con, col)
  loop
    if to_regclass('public.' || r.tbl) is not null
       and not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = r.col and a.attnum > 0 and not a.attisdropped
          where c.conrelid = to_regclass('public.' || r.tbl) and c.contype::text = r.typ
            and c.conname = r.con and c.conkey = array[a.attnum]) then
      raise exception 'AI 구독 결제 표 %에 열쇠 %(% 한 칸)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', r.tbl, r.con, r.col;
    end if;
  end loop;

  -- (나-3) 연결: 영수증 batch_id → 묶음 id(묶음을 지우면 영수증은 남고 batch_id 만 비움 = on delete set null)
  if to_regclass('public.it_ai_receipts') is not null
     and not exists (
       select 1
         from pg_constraint c
         join pg_attribute a  on a.attrelid  = c.conrelid  and a.attname  = 'batch_id' and a.attnum  > 0 and not a.attisdropped
         join pg_attribute fa on fa.attrelid = c.confrelid and fa.attname = 'id'       and fa.attnum > 0 and not fa.attisdropped
        where c.conrelid    = to_regclass('public.it_ai_receipts')
          and c.contype     = 'f'
          and c.conname     = 'it_ai_receipts_batch_id_fkey'
          and c.confrelid   = to_regclass('public.it_ai_import_batches')
          and c.conkey      = array[a.attnum]
          and c.confkey     = array[fa.attnum]
          and c.confdeltype = 'n') then
    raise exception 'AI 구독 결제 표 it_ai_receipts 의 batch_id 칸에 it_ai_import_batches 로 이어 주는 연결(지우면 비움)이 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (다) 색인·열쇠 이름: 있으면 그 표의 색인이어야 함(표가 없는데 이 이름이 있으면 다른 것 — 그대로 두면 아래 만들기가 중간에 실패)
  for r in
    select * from (values
      ('it_ai_import_batches_pkey',      'it_ai_import_batches'),
      ('it_ai_receipts_pkey',            'it_ai_receipts'),
      ('it_ai_receipts_dedup_key_key',   'it_ai_receipts'),
      ('it_ai_receipts_paid_on_idx',     'it_ai_receipts'),
      ('it_ai_receipts_state_check_idx', 'it_ai_receipts'),
      ('it_ai_receipts_vendor_paid_idx', 'it_ai_receipts'),
      ('it_ai_fx_pkey',                  'it_ai_fx')
    ) as v(name, tbl)
  loop
    if to_regclass('public.' || r.name) is not null
       and not exists (select 1 from pg_index i
                        where i.indexrelid = to_regclass('public.' || r.name)
                          and i.indrelid   = to_regclass('public.' || r.tbl)) then
      raise exception '% 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', r.name;
    end if;
  end loop;

  -- (라) 검사 이름이 검사 아닌 종류로 쓰였으면 멈춤(아래 drop constraint if exists 가 그것을 지우지 않게)
  select string_agg(k.conname, ', ' order by k.conname)
    into bad
    from pg_constraint k
   where k.conrelid in (select x.rel
                          from (values (to_regclass('public.it_ai_import_batches')),
                                       (to_regclass('public.it_ai_receipts')),
                                       (to_regclass('public.it_ai_fx'))) as x(rel)
                         where x.rel is not null)
     and k.contype <> 'c'
     and k.conname in (
       'it_ai_import_batches_fingerprint_form',
       'it_ai_import_batches_mailboxes_values',
       'it_ai_import_batches_period_order',
       'it_ai_import_batches_aside_session_len',
       'it_ai_import_batches_counts_shape',
       'it_ai_import_batches_uploaded_by_len',
       'it_ai_receipts_dedup_key_len',
       'it_ai_receipts_source_values',
       'it_ai_receipts_mailbox_values',
       'it_ai_receipts_from_domain_form',
       'it_ai_receipts_subject_len',
       'it_ai_receipts_vendor_key_form',
       'it_ai_receipts_vendor_text_len',
       'it_ai_receipts_product_len',
       'it_ai_receipts_kind_values',
       'it_ai_receipts_kind_override_values',
       'it_ai_receipts_state_values',
       'it_ai_receipts_check_reasons_form',
       'it_ai_receipts_receipt_no_len',
       'it_ai_receipts_currency_form',
       'it_ai_receipts_total_positive',
       'it_ai_receipts_amount_text_len',
       'it_ai_receipts_krw_actual_positive',
       'it_ai_receipts_seats_range',
       'it_ai_receipts_card_last4_form',
       'it_ai_receipts_confidence_values',
       'it_ai_receipts_edited_fields_form',
       'it_ai_receipts_void_reason_len',
       'it_ai_receipts_note_len',
       'it_ai_receipts_by_len',
       'it_ai_fx_key_form',
       'it_ai_fx_rate_range',
       'it_ai_fx_set_by_len');

  if bad is not null then
    raise exception 'AI 구독 결제 표에 검사 이름과 같은 이름의 다른 제약(열쇠·연결 등)이 있어요 — %: 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;
end
$$;


-- ------------------------------------------------------------------
-- ① 묶음 — 붙여넣기(파일 올리기) 한 번 = 한 줄. 넣은 뒤엔 숫자(counts)만 한 번 고칠 수 있음(updated_at 칸·트리거 없음).
--    "마지막으로 모은 날"·"지난달 아직 안 모음" 알림의 근거(mailboxes + period_to, 없으면 uploaded_at).
--    **올린 글 원문·영수증 제목·금액은 이 표에 없음.**
-- ------------------------------------------------------------------
create table if not exists public.it_ai_import_batches (
  id             uuid not null default gen_random_uuid()
                 constraint it_ai_import_batches_pkey primary key,
  fingerprint    text not null,                      -- 정리한 내용의 sha256(소문자 16진수 64자 — 검사). "이미 올린 묶음이에요" 안내용 — 유일 아님. 기본값 없음
  mailboxes      text[] not null default '{}',       -- 이 묶음에 든 메일함: gmail · daum(검사 — 그 밖 값·null 금지)
  period_from    date,                               -- 답에 적힌 기간 시작(없으면 null)
  period_to      date,                               -- 답에 적힌 기간 끝(없으면 null) — period_from 이상(검사)
  collected_at   timestamptz,                        -- 어사이드가 적은 모은 시각(없으면 null)
  aside_session  text not null default '',           -- 겉봉투의 어사이드 대화 번호(80자, 없으면 '')
  counts         jsonb not null default '{}'::jsonb, -- 새로·같음·바뀜·확인 필요·못 읽음·영수증 아님 **숫자만**(값·제목 금지 — 검사)
  uploaded_by    text not null default '',           -- 올린 사람(로그인 이름 50자)
  uploaded_at    timestamptz not null default now()
);


-- ------------------------------------------------------------------
-- ② 영수증 — 하나 = 한 줄. 진짜 삭제 없음(숫자에서 빼기 = state 'void').
--    종류(kind) 4가지 글자는 카드 결의서 화면(firstoa-system)의 Kind 와 같음: sub 구독·계정 · api API·토큰 · credit 충전·발송 · infra 인프라.
-- ------------------------------------------------------------------
create table if not exists public.it_ai_receipts (
  id             uuid not null default gen_random_uuid()
                 constraint it_ai_receipts_pkey primary key,
  -- 중복 열쇠(설계 AM9): '서비스|영수증 번호' 또는 번호가 없으면 'n:서비스|결제일|통화|합계'(같은 묶음 안 여럿이면 #1·#2). 처음 넣은 뒤 바꾸지 않음. 기본값 없음
  dedup_key      text not null
                 constraint it_ai_receipts_dedup_key_key unique,
  source         text not null,                      -- aside(붙여넣기) · manual(직접 넣기). 기본값 없음
  mailbox        text not null default '',           -- gmail · daum · ''(직접 넣기 등)
  mail_date      date,                               -- 메일 받은 날(한국 날짜)
  from_domain    text not null default '',           -- 보낸 곳 **도메인만**(120자 — '@' 가 들어 있으면 거절)
  subject        text not null default '',           -- 메일 제목(200자 — 사람이 메일함에서 원본을 찾을 때)
  vendor_key     text not null,                      -- 서비스 사전 열쇠(소문자·숫자·밑줄), '' = 모르는 서비스(확인 필요). 기본값 없음
  vendor_text    text not null default '',           -- 어사이드가 적은 서비스 글자 그대로(80자)
  product        text not null default '',           -- 상품(120자 — 예 Claude Team)
  kind           text not null,                      -- 규칙 판정: sub · api · credit · infra. 기본값 없음
  kind_override  text,                               -- 사람 판정(있으면 우선) — null = 사람이 안 정함
  state          text not null,                      -- ok · check(확인 필요) · void(숫자에서 뺌). 기본값 없음
  check_reasons  text[] not null default '{}',       -- 확인 필요 이유 code(low_confidence · unknown_vendor · masked … — 소문자·숫자·밑줄)
  receipt_no     text not null default '',           -- 영수증 번호(60자, 없으면 '')
  paid_on        date not null,                      -- 결제일. 기본값 없음
  currency       text not null,                      -- 통화 USD · KRW …(영문 대문자 3글자). 기본값 없음
  subtotal       numeric(14,2),                      -- 세금 전(메일에 있을 때만)
  tax            numeric(14,2),                      -- 세금(메일에 있을 때만)
  total          numeric(14,2) not null,             -- 세금 포함 합계(0보다 큼). 기본값 없음
  amount_text    text not null default '',           -- 메일에 적힌 합계 글자 그대로(40자 — 예 $150.00)
  krw_actual     numeric(14,0),                      -- 카드에 실제 청구된 원화(사람이 넣음 — 있으면 환율보다 우선)
  seats          integer,                            -- 좌석(계정) 수 0~10000 — null = 안 적혀 있음
  card_last4     text not null default '',           -- 카드 끝 4자리(숫자 4자리 또는 '')
  confidence     text not null default '',           -- 어사이드 확신도 high · medium · low · ''
  batch_id       uuid
                 constraint it_ai_receipts_batch_id_fkey
                 references public.it_ai_import_batches(id) on delete set null,  -- 처음 넣은 묶음(직접 넣기는 null)
  edited_by      text not null default '',           -- 마지막으로 고친 사람(50자)
  edited_at      timestamptz,                        -- 마지막으로 고친 때
  edited_fields  text[] not null default '{}',       -- 사람이 고친 칸 이름(types.ts AiEditField 글자 그대로 — 예 paidOn). 다음 붙여넣기가 이 칸은 안 덮음
  void_reason    text not null default '',           -- 숫자에서 뺀 이유(200자)
  note           text not null default '',           -- 메모(500자)
  created_by     text not null default '',           -- 처음 넣은 사람(로그인 이름 50자)
  created_at     timestamptz not null default now(),
  -- 동시 수정 확인용(트리거가 모든 update 에서 갱신). 비교는 DB 가 준 문자열 그대로 .eq
  updated_at     timestamptz not null default now()
);


-- ------------------------------------------------------------------
-- ③ 환율 — 'base'(기본) 한 줄 + 달마다 'YYYY-MM' 한 줄. 1달러 = 몇 원. 안 넣은 달은 기본 환율(앱이 계산).
-- ------------------------------------------------------------------
create table if not exists public.it_ai_fx (
  key         text not null
              constraint it_ai_fx_pkey primary key,  -- 'base' 또는 'YYYY-MM'(검사). 기본값 없음
  rate        numeric(10,2) not null,                -- 500~3000(검사 — 자릿수 실수 막기). 기본값 없음
  set_by      text not null default '',              -- 넣은 사람(로그인 이름 50자)
  updated_at  timestamptz not null default now()     -- 트리거가 모든 update 에서 갱신
);


-- ------------------------------------------------------------------
-- 검사 — 설계 §4-2·§5 의 숫자 그대로, 이름을 붙여 같은 이름으로 지우고 다시 만듦
--   (한도·값 목록을 바꾸면 이 파일 맨 끝에 새 블록으로 같은 이름을 지우고 다시 — 앱 lib/aiSubscription/config.ts 상수와 같이).
--   걸리면 23514 + 오류 message 에 검사 이름(어느 칸인지 이름만 보고 알 수 있게 칸마다 하나씩).
-- DO 블록 하나 = 한 트랜잭션 → 지우고 다시 만드는 사이에 검사 없는 틈이 없고, 중간에 실패하면 전부 원래대로.
-- 글자 수는 char_length(한글 한 글자 = 1).
-- ------------------------------------------------------------------
do $$
begin
  -- ① 묶음 ------------------------------------------------------------
  alter table public.it_ai_import_batches drop constraint if exists it_ai_import_batches_fingerprint_form;
  alter table public.it_ai_import_batches add constraint it_ai_import_batches_fingerprint_form
    check (fingerprint ~ '^[0-9a-f]{64}$');

  -- 빈 배열 허용, null 원소·다른 값 금지(null 원소는 <@ 가 거짓이 됨)
  alter table public.it_ai_import_batches drop constraint if exists it_ai_import_batches_mailboxes_values;
  alter table public.it_ai_import_batches add constraint it_ai_import_batches_mailboxes_values
    check (mailboxes <@ array['gmail', 'daum']::text[]);

  -- 기간이 뒤집히면 "지난달 아직 안 모음" 알림이 틀림 — 앱이 뒤집힌 기간은 null 로 넣을 것
  alter table public.it_ai_import_batches drop constraint if exists it_ai_import_batches_period_order;
  alter table public.it_ai_import_batches add constraint it_ai_import_batches_period_order
    check (period_from is null or period_to is null or period_from <= period_to);

  alter table public.it_ai_import_batches drop constraint if exists it_ai_import_batches_aside_session_len;
  alter table public.it_ai_import_batches add constraint it_ai_import_batches_aside_session_len
    check (char_length(aside_session) <= 80);

  -- 숫자만 든 객체(글자·배열·객체 값이 하나라도 있으면 거절 — 제목·금액 글자가 못 들어오게), 통째로 500자까지.
  -- case 로 순서를 정함: 객체가 아니면 경로를 보기 전에 거절(오류 대신 23514)
  alter table public.it_ai_import_batches drop constraint if exists it_ai_import_batches_counts_shape;
  alter table public.it_ai_import_batches add constraint it_ai_import_batches_counts_shape
    check (
      case when jsonb_typeof(counts) = 'object'
           then char_length(counts::text) <= 500
                and not jsonb_path_exists(counts, 'strict $.* ? (@.type() != "number")')
           else false
      end
    );

  alter table public.it_ai_import_batches drop constraint if exists it_ai_import_batches_uploaded_by_len;
  alter table public.it_ai_import_batches add constraint it_ai_import_batches_uploaded_by_len
    check (char_length(uploaded_by) <= 50);

  -- ② 영수증 ----------------------------------------------------------
  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_dedup_key_len;
  alter table public.it_ai_receipts add constraint it_ai_receipts_dedup_key_len
    check (char_length(dedup_key) between 1 and 200);

  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_source_values;
  alter table public.it_ai_receipts add constraint it_ai_receipts_source_values
    check (source in ('aside', 'manual'));

  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_mailbox_values;
  alter table public.it_ai_receipts add constraint it_ai_receipts_mailbox_values
    check (mailbox in ('gmail', 'daum', ''));

  -- 도메인만(메일 주소째 들어오지 못하게 '@' 금지)
  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_from_domain_form;
  alter table public.it_ai_receipts add constraint it_ai_receipts_from_domain_form
    check (char_length(from_domain) <= 120 and strpos(from_domain, '@') = 0);

  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_subject_len;
  alter table public.it_ai_receipts add constraint it_ai_receipts_subject_len
    check (char_length(subject) <= 200);

  -- 사전 열쇠 꼴(lib/aiSubscription/vendors.ts — 예 google_ws). '' = 모르는 서비스. 원문 글자는 vendor_text 에
  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_vendor_key_form;
  alter table public.it_ai_receipts add constraint it_ai_receipts_vendor_key_form
    check (vendor_key ~ '^[a-z0-9_]{0,40}$');

  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_vendor_text_len;
  alter table public.it_ai_receipts add constraint it_ai_receipts_vendor_text_len
    check (char_length(vendor_text) <= 80);

  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_product_len;
  alter table public.it_ai_receipts add constraint it_ai_receipts_product_len
    check (char_length(product) <= 120);

  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_kind_values;
  alter table public.it_ai_receipts add constraint it_ai_receipts_kind_values
    check (kind in ('sub', 'api', 'credit', 'infra'));

  -- null = 사람이 안 정함('' 은 거절 — "안 정함"이 두 가지 모양이 되지 않게)
  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_kind_override_values;
  alter table public.it_ai_receipts add constraint it_ai_receipts_kind_override_values
    check (kind_override is null or kind_override in ('sub', 'api', 'credit', 'infra'));

  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_state_values;
  alter table public.it_ai_receipts add constraint it_ai_receipts_state_values
    check (state in ('ok', 'check', 'void'));

  -- 우리 code 만(소문자로 시작, 소문자·숫자·밑줄 40자) 20개까지 — 값·제목·메일 주소가 이유 칸에 섞이지 않게. null 원소는 '!' 로 바뀌어 거절
  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_check_reasons_form;
  alter table public.it_ai_receipts add constraint it_ai_receipts_check_reasons_form
    check (cardinality(check_reasons) <= 20
           and array_to_string(check_reasons, ',', '!') ~ '^([a-z][a-z0-9_]{0,39}(,[a-z][a-z0-9_]{0,39})*)?$');

  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_receipt_no_len;
  alter table public.it_ai_receipts add constraint it_ai_receipts_receipt_no_len
    check (char_length(receipt_no) <= 60);

  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_currency_form;
  alter table public.it_ai_receipts add constraint it_ai_receipts_currency_form
    check (currency ~ '^[A-Z]{3}$');

  -- 0원·마이너스(환불)는 영수증으로 안 셈 — 앱이 '못 읽음'/skipped 로
  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_total_positive;
  alter table public.it_ai_receipts add constraint it_ai_receipts_total_positive
    check (total > 0);

  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_amount_text_len;
  alter table public.it_ai_receipts add constraint it_ai_receipts_amount_text_len
    check (char_length(amount_text) <= 40);

  -- 안 넣음 = null(0 을 넣으면 그 결제가 0원으로 합쳐짐)
  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_krw_actual_positive;
  alter table public.it_ai_receipts add constraint it_ai_receipts_krw_actual_positive
    check (krw_actual is null or krw_actual > 0);

  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_seats_range;
  alter table public.it_ai_receipts add constraint it_ai_receipts_seats_range
    check (seats is null or seats between 0 and 10000);

  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_card_last4_form;
  alter table public.it_ai_receipts add constraint it_ai_receipts_card_last4_form
    check (card_last4 ~ '^([0-9]{4})?$');

  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_confidence_values;
  alter table public.it_ai_receipts add constraint it_ai_receipts_confidence_values
    check (confidence in ('high', 'medium', 'low', ''));

  -- 칸 이름만(types.ts AiEditField — 예 paidOn · krwActual. 영문으로 시작, 영문·숫자·밑줄 40자) 30개까지 — 값이 섞이지 않게. null 원소 거절
  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_edited_fields_form;
  alter table public.it_ai_receipts add constraint it_ai_receipts_edited_fields_form
    check (cardinality(edited_fields) <= 30
           and array_to_string(edited_fields, ',', '!') ~ '^([a-z][A-Za-z0-9_]{0,39}(,[a-z][A-Za-z0-9_]{0,39})*)?$');

  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_void_reason_len;
  alter table public.it_ai_receipts add constraint it_ai_receipts_void_reason_len
    check (char_length(void_reason) <= 200);

  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_note_len;
  alter table public.it_ai_receipts add constraint it_ai_receipts_note_len
    check (char_length(note) <= 500);

  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_by_len;
  alter table public.it_ai_receipts add constraint it_ai_receipts_by_len
    check (char_length(created_by) <= 50 and char_length(edited_by) <= 50);

  -- ③ 환율 ------------------------------------------------------------
  -- 'base' 또는 'YYYY-MM'(달은 01~12 — '2026-13'·'2026-1' 은 거절)
  alter table public.it_ai_fx drop constraint if exists it_ai_fx_key_form;
  alter table public.it_ai_fx add constraint it_ai_fx_key_form
    check (key = 'base' or key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');

  alter table public.it_ai_fx drop constraint if exists it_ai_fx_rate_range;
  alter table public.it_ai_fx add constraint it_ai_fx_rate_range
    check (rate between 500 and 3000);

  alter table public.it_ai_fx drop constraint if exists it_ai_fx_set_by_len;
  alter table public.it_ai_fx add constraint it_ai_fx_set_by_len
    check (char_length(set_by) <= 50);
end
$$;


-- ------------------------------------------------------------------
-- 색인(설계 §5-1 — 중복 열쇠 유일 색인은 표와 같이 생김: it_ai_receipts_dedup_key_key).
--   묶음·환율은 1년에 몇십 줄이라 색인을 더 두지 않음.
-- ------------------------------------------------------------------
-- 기간 안 영수증(대시보드 — paid_on 사이)
create index if not exists it_ai_receipts_paid_on_idx
  on public.it_ai_receipts (paid_on);

-- '확인 필요' 건수·목록(확인 필요 줄만 든 작은 색인)
create index if not exists it_ai_receipts_state_check_idx
  on public.it_ai_receipts (state)
  where state = 'check';

-- 서비스별 결제 흐름(마지막 결제일·다음 결제 예상·서비스 칩)
create index if not exists it_ai_receipts_vendor_paid_idx
  on public.it_ai_receipts (vendor_key, paid_on);


-- ------------------------------------------------------------------
-- updated_at 자동 갱신(schema.sql 의 것과 내용이 똑같음 — 없을 때를 대비해 다시 만들어 둠). 묶음 표엔 updated_at 이 없음.
-- ------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists it_ai_receipts_set_updated_at on public.it_ai_receipts;
create trigger it_ai_receipts_set_updated_at
  before update on public.it_ai_receipts
  for each row execute function public.set_updated_at();

drop trigger if exists it_ai_fx_set_updated_at on public.it_ai_fx;
create trigger it_ai_fx_set_updated_at
  before update on public.it_ai_fx
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근(다른 it_* 대장과 같은 방식).
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated 권한을 자동으로 줄 수 있으므로 명시적으로 회수. 시퀀스 없음 — 회수할 것 없음)
-- service_role 은 서버만 쓰는 관리자 키 — 읽기·쓰기를 글자로 적어 둠(Supabase 가 저절로 주던 것과 같은 범위).
-- ------------------------------------------------------------------
alter table public.it_ai_import_batches enable row level security;
alter table public.it_ai_receipts       enable row level security;
alter table public.it_ai_fx             enable row level security;

revoke all on table
  public.it_ai_import_batches,
  public.it_ai_receipts,
  public.it_ai_fx
from anon, authenticated;

grant select, insert, update, delete on table
  public.it_ai_import_batches,
  public.it_ai_receipts,
  public.it_ai_fx
to service_role;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on table  public.it_ai_import_batches               is 'AI 구독 결제 — 영수증 붙여넣기 한 번 = 한 줄(누가·언제·메일함·기간·숫자). 올린 글 원문 없음. lib/aiSubscription/store.ts 만 읽고 씀. 서버만';
comment on column public.it_ai_import_batches.fingerprint   is '정리한 내용의 sha256(소문자 16진수 64자) — "이미 올린 묶음" 안내용, 유일 아님';
comment on column public.it_ai_import_batches.mailboxes     is '이 묶음에 든 메일함 — gmail · daum';
comment on column public.it_ai_import_batches.period_to     is '답에 적힌 기간 끝 — "지난달 아직 안 모음" 알림의 근거(없으면 올린 날로)';
comment on column public.it_ai_import_batches.collected_at  is '어사이드가 적은 모은 시각';
comment on column public.it_ai_import_batches.aside_session is '겉봉투의 어사이드 대화 번호(있을 때만)';
comment on column public.it_ai_import_batches.counts        is '새로·같음·바뀜·확인 필요·못 읽음·영수증 아님 숫자만 — 값·제목 금지';

comment on table  public.it_ai_receipts                is 'AI 구독 결제 — 결제 영수증 하나 = 한 줄(서비스·결제일·금액·좌석). 진짜 삭제 없음(state void). 메일 본문·카드 번호·메일 주소 없음. lib/aiSubscription/store.ts 만 읽고 씀. 서버만';
comment on column public.it_ai_receipts.dedup_key      is '중복 열쇠(유일) — 서비스|영수증 번호, 번호가 없으면 n:서비스|결제일|통화|합계. 처음 넣은 뒤 바꾸지 않음(사람이 값을 고쳐도)';
comment on column public.it_ai_receipts.source         is 'aside(어사이드 결과 붙여넣기) · manual(직접 넣기)';
comment on column public.it_ai_receipts.mailbox        is 'gmail · daum · 빈 값(직접 넣기)';
comment on column public.it_ai_receipts.mail_date      is '메일 받은 날(한국 날짜)';
comment on column public.it_ai_receipts.from_domain    is '보낸 곳 도메인만(메일 주소 금지)';
comment on column public.it_ai_receipts.subject        is '메일 제목(사람이 메일함에서 원본을 찾을 때) — 로그 금지';
comment on column public.it_ai_receipts.vendor_key     is '서비스 사전 열쇠(lib/aiSubscription/vendors.ts) — 빈 값 = 모르는 서비스';
comment on column public.it_ai_receipts.vendor_text    is '어사이드가 적은 서비스 글자 그대로';
comment on column public.it_ai_receipts.kind           is '규칙 판정 — sub 구독·계정 · api API·토큰 · credit 충전·발송 · infra 인프라';
comment on column public.it_ai_receipts.kind_override  is '사람 판정(있으면 우선), null = 안 정함';
comment on column public.it_ai_receipts.state          is 'ok · check(확인 필요) · void(숫자에서 뺌 — void_reason)';
comment on column public.it_ai_receipts.check_reasons  is '확인 필요 이유 code 만 — 쉬운 말은 화면이 code 로';
comment on column public.it_ai_receipts.paid_on        is '결제일';
comment on column public.it_ai_receipts.total          is '세금 포함 합계(통화 원금액, 0보다 큼) — 합계는 이 칸 기준';
comment on column public.it_ai_receipts.amount_text    is '메일에 적힌 합계 글자 그대로(다시 읽어 total 과 맞춰 봄)';
comment on column public.it_ai_receipts.krw_actual     is '카드에 실제 청구된 원화(사람이 넣음) — 있으면 환율 계산보다 우선';
comment on column public.it_ai_receipts.seats          is '좌석(계정) 수 — null = 메일에 안 적혀 있음';
comment on column public.it_ai_receipts.batch_id       is '처음 넣은 묶음(직접 넣기는 null)';
comment on column public.it_ai_receipts.edited_fields  is '사람이 고친 칸 이름(lib/aiSubscription/types.ts AiEditField 글자 그대로 — 예 paidOn) — 다음 붙여넣기가 이 칸은 안 덮음';
comment on column public.it_ai_receipts.updated_at     is '동시 수정 확인(트리거) — DB 가 준 문자열 그대로 .eq';

comment on table  public.it_ai_fx       is 'AI 구독 결제 — 달러 환율(1달러 = 몇 원). 원화 금액은 화면에서 계산, 저장 안 함. 서버만';
comment on column public.it_ai_fx.key   is 'base(기본 환율) 또는 YYYY-MM(그 달)';
comment on column public.it_ai_fx.rate  is '500~3000';

notify pgrst, 'reload schema';


-- ==================================================================
-- 블록 A (2026-12-16) — AI 결제 매일 자동 받기: 실행 기록 · 아는 메일함 · 남겨 둔 영수증 + 영수증 표에 메일 받은 시각 한 칸
--
-- ※ 위 본문(순서표 48번)을 이미 실행한 DB 는 **이 블록만** 복사해서 SQL Editor 에서 한 번 실행하세요(New query 에 붙여넣고 Run). 순서표 53번.
--   파일 전체를 다시 실행해도 결과는 같습니다(본문도 두 번 실행 안전) — 그래도 이 블록만이 빠르고 덜 헷갈립니다.
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다.
--    그룹웨어·영업웹·CS 앱·카톡 메신저·카드 결의서 화면 쪽 Supabase 에서 실행하지 마세요. !!
--
-- 사용자 말(12-16, 요지): "매달 하는 게 아니라 매일 올 때마다 캐치해서 자동으로" · 하루 한 번 · 다음메일 + 지메일 2~3개 계정.
--   설계: docs/tasks/2026-12-16-ai-subscription-auto.md (맨 위 "팀장 결정" → §6 → §4).
--
-- 무엇을 위한 블록인가(쉬운 말):
--   매일 아침 어사이드(AI 브라우저)가 메일함들과 ChatGPT 결제 화면을 읽고, 우리 전용 화면에 붙여넣으면 영수증이 저절로 들어갑니다.
--   사람이 안 보는 저장이라 "정말 돌았는지"·"어느 메일함을 못 봤는지"·"이상해서 안 넣은 것"을 남길 자리가 필요합니다.
--     it_ai_auto_runs   한 번 돈 것 = 한 줄. 메일함마다 봤음/못 봤음·숫자·알림 종류만(**붙여넣은 글 원문·금액·제목 없음**).
--     it_ai_auto_boxes  한 번이라도 나온 메일함 = 한 줄(지메일 1 · 다음메일 같은 **번호 이름만 — 메일 주소 없음**) + 사람이 붙인 별명.
--     it_ai_holds       이상해서 **합계에 안 넣고 남겨 둔** 영수증 = 한 줄. 사람이 [넣기]/[버리기]. 진짜 삭제 없음.
--     it_ai_receipts.mail_time  메일 받은 시각 "09:12"(모르면 null) — 번호 없는 충전 영수증이 같은 메일의 사본인지 따로 낸 돈인지 가름.
--   데이터를 바꾸는 문장 없음(insert·update·delete 없음). 이미 있는 영수증 줄은 mail_time 이 null 일 뿐 그대로이고, 기존 검사도 안 바꿉니다.
--
-- 실행 전에도 앱이 도나요: 네.
--   · 지금 돌고 있는 앱은 이 표들과 새 칸을 모릅니다 — 먼저 실행해도 그대로입니다(기존 읽기는 칸 이름을 하나씩 적어 읽음).
--   · 자동 받기 판이 이 블록보다 먼저 배포되면 전용 화면만 "꺼져 있음"(표 없음 판정 42P01/PGRST205 만), 나머지 AI 구독 결제 화면은 그대로.
--
-- 먼저 있어야 하는 것: 이 파일 본문(48번 — 영수증·묶음 표, updated_at 함수). 없으면 맨 앞 확인에서 쉬운 말로 멈춥니다.
-- 여러 번 실행해도 안전합니다: create table / add column / create index 는 if not exists, 검사·트리거는 같은 이름으로 지우고 바로 다시 만듦
--   (검사는 DO 블록 하나 = 한 트랜잭션 — 틈 없음, 중간에 실패하면 그 블록 전부 원래대로).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 방금 말한 drop constraint if exists · drop trigger if exists 줄과
--   아래 되돌리기 예시 글자 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
-- 나중에 본문(48번)을 다시 실행해도 이 블록이 만든 칸·검사·표는 그대로 남습니다(본문은 자기 검사 이름만 지우고 다시 만듦).
-- 맨 앞 확인에서 **아무것도 바꾸기 전에** 멈추는 경우: 48번이 없음 · updated_at 함수가 없거나 내용이 다름 · 새 표 이름이 표가 아닌 것(뷰 등)으로 있음 ·
--   새 표·새 칸이 이미 다른 모양(칸·열쇠·연결)으로 있음 · 색인·검사 이름이 다른 것에 쓰여 있음.
--
-- 보안: 본문의 세 표와 같은 모델 — RLS 켜고 정책 없음 + anon·authenticated 권한 회수 → 서버(관리자 키, service_role)로만. 시퀀스 없음.
--   **안 들어가는 것**: 메일 주소(메일함은 번호 이름만) · 메일 본문·붙여넣은 글 원문 · 카드 번호(끝 4자리만) · 알림 메일의 제목·내용.
--   it_ai_holds.receipt 에는 정리된 영수증 값(제목·금액·영수증 번호)이 들어감 → 로그·오류 문구·전용 화면에 쓰지 말 것.
--   오류의 details("Failing row contains (…)")에도 줄 값이 통째로 들어 있음 — 로그·응답엔 code 만.
--
-- 앱이 지킬 약속(이 블록이 막지 못하는 코드 쪽 — 새 표 셋을 읽고 쓰기는 lib/aiSubscription/autoStore.ts 한 곳):
--   · 순서(설계 §4-1): 실행 기록 한 줄(status 'running' · complete false) → 저장 켬이면 묶음 → 영수증 → finishBatch + 남겨 둠
--     → 실행 기록 마무리(status 와 complete 를 같은 update 에서). 실행 기록이 먼저 있어야 남겨 둠 run_id 가 들어감(아니면 23503).
--   · 기본값을 **일부러 안 둔** 칸(빼먹으면 23502): runs 의 run_day·mode · boxes 의 box · holds 의 hold_key·kind·receipt.
--     null 이 되는 칸은 runs 의 prompt_version·batch_id · boxes 의 retired_at · holds 의 receipt_id·run_id·decided_at · 영수증의 mail_time 뿐 —
--     그 밖의 글자 칸(code·alias·decided_by)은 null 을 보내면 23502 → ''.
--   · 메일함 이름은 넣기 전에 앱이 정해진 이름으로 바꿈 — '@' 가 하나라도 남으면(메일 주소째 적힘) 실행 기록이 23514 로 안 들어감.
--   · 남겨 둠 넣기 = upsert onConflict 'hold_key' + ignoreDuplicates(on conflict do nothing) — 다음 날 같은 줄이 또 와도 안 늘고, 버린 줄이 안 되살아남.
--     hold_key = 중복 열쇠(dedup_key) 그대로, '바뀜'이면 뒤에 금액·날짜를 붙임(다른 값으로 또 바뀌면 새 줄).
--     여러 줄을 한 번에 넣으면 한 줄만 검사에 걸려도 전부 안 들어감 → receipt 는 정리된 값만·4,096자 안으로.
--   · [넣기]/[버리기] = update … where state = 'open'(0줄이면 이미 처리됨) — decided_at 을 같은 update 에서 꼭(state 와 짝 — 검사).
--     다시 open 으로 되돌리면 decided_at 은 null.
--   · mail_time 은 'HH:MM'(24시간, 앞자리 0) 아니면 null — '9:12'·'' 는 23514. **사람 붙여넣기 길은 53번 전에도 돌아야 하므로**
--     값이 있을 때만 이 칸을 보내거나, 없는 칸(42703/PGRST204 + 'mail_time')이면 빼고 한 번 다시.
--   · 새 표에 delete 를 쓰는 코드를 만들지 말 것(메일함은 retired_at, 남겨 둠은 state 로).
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 정말 지워야 할 때 팀장과 확인하고 sql-review 를 거친 뒤 한 번만.
--   앱 스위치(AI_AUTO_MODE)를 끄고 어사이드 루틴을 멈춘 뒤에. 들어간 영수증(it_ai_receipts)은 그대로 남습니다.
--   !! 지우면 영구히 사라짐: 언제 무엇을 봤는지 기록(→ "어디까지 읽었나"를 잊어 처음부터 다시 읽음) · 메일함 별명 ·
--      **아직 안 정한 남겨 둠**과 "버림" 표시(→ 버렸던 줄이 다시 뜸) · 메일 받은 시각(→ 번호 없는 충전의 사본 가리기가 약해짐). !!
--   먼저 셈: select count(*) from public.it_ai_holds where state = 'open';   -- 0 이 아니면 화면에서 먼저 정리
--   drop table if exists public.it_ai_holds;        -- 실행 기록·영수증을 가리키므로 먼저
--   drop table if exists public.it_ai_auto_runs;
--   drop table if exists public.it_ai_auto_boxes;
--   alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_mail_time_form;
--   alter table public.it_ai_receipts drop column if exists mail_time;
--   notify pgrst, 'reload schema';
--   ※ 본문(48번)의 되돌리기(영수증·묶음 표 지우기)는 이 블록의 표가 그 표들을 가리켜서 멈춥니다(조용히 지워지지 않음) → 그때는 이 되돌리기를 먼저.
-- ==================================================================


-- ------------------------------------------------------------------
-- A 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤, 읽기만 — 표 안의 줄은 안 읽음)
--   (가) 본문(48번)의 영수증·묶음 표가 있고 id 가 기본 열쇠인가(새 표가 가리킴)
--   (나) updated_at 함수가 있고 다른 파일들과 같은 내용인가(새 표 트리거가 씀 — 이 블록은 함수를 다시 만들지 않음)
--   (다) 새 표 이름이 표가 아닌 것(뷰 등)으로 있나
--   (라) 새 표·새 칸이 이미 있으면 모양(종류 · not null · 기본값 있음/없음) · 열쇠 · 연결(지우면 비움)
--   (마) 색인·열쇠 이름이 다른 것에 쓰였나 · 아래에서 "지우고 다시 만들" 검사 이름이 검사 아닌 것에 쓰였나
--   처음 실행이면 (라)는 건너뜀. 다시 실행이면 이 블록이 만든 모양이라 늘 통과(나중 블록이 칸을 더해도 통과).
-- ------------------------------------------------------------------
do $$
declare
  bad     text;
  t       text;
  rk      "char";
  fn_ret  oid;
  fn_lang text;
  fn_src  text;
  r       record;
begin
  -- (가) 본문(48번)의 두 표
  foreach t in array array['it_ai_receipts', 'it_ai_import_batches'] loop
    if to_regclass('public.' || t) is null then
      raise exception 'AI 구독 결제 표(%)가 아직 없어요 — 이 파일 본문(순서표 48번)을 먼저 실행한 뒤 블록 A 를 실행해 주세요. 아무것도 바꾸지 않았어요.', t;
    end if;
    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = to_regclass('public.' || t) and c.contype = 'p' and c.conkey = array[a.attnum]) then
      raise exception 'AI 구독 결제 표(%)에 기본 열쇠(id)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', t;
    end if;
  end loop;

  -- (나) updated_at 함수
  select p.prorettype, l.lanname, p.prosrc
    into fn_ret, fn_lang, fn_src
    from pg_proc p
    join pg_language l on l.oid = p.prolang
   where p.oid = to_regprocedure('public.set_updated_at()');

  if fn_src is null then
    raise exception 'updated_at 함수(public.set_updated_at)가 없어요 — 이 파일 본문(순서표 48번)을 먼저 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;
  if fn_ret <> 'trigger'::regtype
     or fn_lang <> 'plpgsql'
     or regexp_replace(lower(fn_src), '\s', '', 'g') <> 'beginnew.updated_at=now();returnnew;end;' then
    raise exception 'updated_at 함수(public.set_updated_at)가 다른 파일들과 다른 내용으로 바뀌어 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (다) 같은 이름이 표가 아닌 것으로
  foreach t in array array['it_ai_auto_runs', 'it_ai_auto_boxes', 'it_ai_holds'] loop
    rk := null;
    select c.relkind into rk from pg_class c where c.oid = to_regclass('public.' || t);
    if rk is not null and rk not in ('r', 'p') then
      raise exception '% 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', t;
    end if;
  end loop;

  -- (라-1) 칸 모양 — 새 표는 있을 때만, 영수증 표의 새 칸은 그 칸이 있을 때만
  select string_agg(
           w.tbl || '.' || w.col || coalesce(
             ' (지금: ' || format_type(a.atttypid, a.atttypmod)
               || case when a.attnotnull then ' not null' else '' end
               || case when a.atthasdef then ' default' else '' end || ')',
             ' (칸 없음)'),
           ', ' order by w.tbl, w.ord)
    into bad
    from (values
      ('it_ai_auto_runs',   1, 'id',             'uuid',                     true,  true ),
      ('it_ai_auto_runs',   2, 'run_day',        'date',                     true,  false),
      ('it_ai_auto_runs',   3, 'created_at',     'timestamp with time zone', true,  true ),
      ('it_ai_auto_runs',   4, 'mode',           'text',                     true,  false),
      ('it_ai_auto_runs',   5, 'status',         'text',                     true,  true ),
      ('it_ai_auto_runs',   6, 'complete',       'boolean',                  true,  true ),
      ('it_ai_auto_runs',   7, 'prompt_version', 'integer',                  false, false),
      ('it_ai_auto_runs',   8, 'boxes',          'jsonb',                    true,  true ),
      ('it_ai_auto_runs',   9, 'missed',         'integer',                  true,  true ),
      ('it_ai_auto_runs',  10, 'counts',         'jsonb',                    true,  true ),
      ('it_ai_auto_runs',  11, 'signals',        'jsonb',                    true,  true ),
      ('it_ai_auto_runs',  12, 'code',           'text',                     true,  true ),
      ('it_ai_auto_runs',  13, 'batch_id',       'uuid',                     false, false),
      ('it_ai_auto_boxes',  1, 'box',            'text',                     true,  false),
      ('it_ai_auto_boxes',  2, 'alias',          'text',                     true,  true ),
      ('it_ai_auto_boxes',  3, 'retired_at',     'timestamp with time zone', false, false),
      ('it_ai_auto_boxes',  4, 'created_at',     'timestamp with time zone', true,  true ),
      ('it_ai_auto_boxes',  5, 'updated_at',     'timestamp with time zone', true,  true ),
      ('it_ai_holds',       1, 'id',             'uuid',                     true,  true ),
      ('it_ai_holds',       2, 'hold_key',       'text',                     true,  false),
      ('it_ai_holds',       3, 'kind',           'text',                     true,  false),
      ('it_ai_holds',       4, 'receipt',        'jsonb',                    true,  false),
      ('it_ai_holds',       5, 'receipt_id',     'uuid',                     false, false),
      ('it_ai_holds',       6, 'reasons',        'text[]',                   true,  true ),
      ('it_ai_holds',       7, 'state',          'text',                     true,  true ),
      ('it_ai_holds',       8, 'run_id',         'uuid',                     false, false),
      ('it_ai_holds',       9, 'created_at',     'timestamp with time zone', true,  true ),
      ('it_ai_holds',      10, 'decided_at',     'timestamp with time zone', false, false),
      ('it_ai_holds',      11, 'decided_by',     'text',                     true,  true ),
      ('it_ai_holds',      12, 'updated_at',     'timestamp with time zone', true,  true ),
      ('it_ai_receipts',    1, 'mail_time',      'text',                     false, false)
    ) as w(tbl, ord, col, typ, nn, def)
    left join pg_attribute a
      on a.attrelid = to_regclass('public.' || w.tbl)
     and a.attname = w.col
     and a.attnum > 0
     and not a.attisdropped
   where to_regclass('public.' || w.tbl) is not null
     and not (w.tbl = 'it_ai_receipts' and a.attname is null)   -- 새 칸은 아직 없는 게 정상(아래에서 만듦)
     and (a.attname is null
          or format_type(a.atttypid, a.atttypmod) <> w.typ
          or a.attnotnull <> w.nn
          or a.atthasdef  <> w.def);

  if bad is not null then
    raise exception 'AI 결제 자동 받기 표가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;

  -- (라-2) 기본 열쇠 · 겹침 막기(유일) · 연결(가리키는 줄을 지우면 그 칸만 비움 = on delete set null)
  for r in
    select * from (values
      ('it_ai_auto_runs',  'p', 'it_ai_auto_runs_pkey',          'id',         null::text),
      ('it_ai_auto_runs',  'f', 'it_ai_auto_runs_batch_id_fkey', 'batch_id',   'it_ai_import_batches'),
      ('it_ai_auto_boxes', 'p', 'it_ai_auto_boxes_pkey',         'box',        null),
      ('it_ai_holds',      'p', 'it_ai_holds_pkey',              'id',         null),
      ('it_ai_holds',      'u', 'it_ai_holds_hold_key_key',      'hold_key',   null),
      ('it_ai_holds',      'f', 'it_ai_holds_receipt_id_fkey',   'receipt_id', 'it_ai_receipts'),
      ('it_ai_holds',      'f', 'it_ai_holds_run_id_fkey',       'run_id',     'it_ai_auto_runs')
    ) as v(tbl, typ, con, col, ref)
  loop
    if to_regclass('public.' || r.tbl) is not null
       and not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = r.col and a.attnum > 0 and not a.attisdropped
          where c.conrelid = to_regclass('public.' || r.tbl) and c.contype::text = r.typ
            and c.conname = r.con and c.conkey = array[a.attnum]
            and (r.ref is null or (c.confrelid = to_regclass('public.' || r.ref) and c.confdeltype = 'n'))) then
      raise exception 'AI 결제 자동 받기 표 %에 열쇠·연결 %(% 칸)이 없거나 모양이 달라요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', r.tbl, r.con, r.col;
    end if;
  end loop;

  -- (마-1) 색인·열쇠 이름: 있으면 그 표의 색인이어야 함(표가 없는데 이 이름이 있으면 다른 것)
  for r in
    select * from (values
      ('it_ai_auto_runs_pkey',        'it_ai_auto_runs'),
      ('it_ai_auto_runs_run_day_idx', 'it_ai_auto_runs'),
      ('it_ai_auto_boxes_pkey',       'it_ai_auto_boxes'),
      ('it_ai_holds_pkey',            'it_ai_holds'),
      ('it_ai_holds_hold_key_key',    'it_ai_holds'),
      ('it_ai_holds_open_idx',        'it_ai_holds')
    ) as v(name, tbl)
  loop
    if to_regclass('public.' || r.name) is not null
       and not exists (select 1 from pg_index i
                        where i.indexrelid = to_regclass('public.' || r.name)
                          and i.indrelid   = to_regclass('public.' || r.tbl)) then
      raise exception '% 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', r.name;
    end if;
  end loop;

  -- (마-2) 검사 이름이 검사 아닌 종류로 쓰였으면 멈춤(아래 drop constraint if exists 가 그것을 지우지 않게)
  bad := null;
  select string_agg(k.conname, ', ' order by k.conname)
    into bad
    from pg_constraint k
   where k.conrelid in (select x.rel
                          from (values (to_regclass('public.it_ai_auto_runs')),
                                       (to_regclass('public.it_ai_auto_boxes')),
                                       (to_regclass('public.it_ai_holds')),
                                       (to_regclass('public.it_ai_receipts'))) as x(rel)
                         where x.rel is not null)
     and k.contype <> 'c'
     and k.conname in (
       'it_ai_auto_runs_mode_values',
       'it_ai_auto_runs_status_values',
       'it_ai_auto_runs_complete_rule',
       'it_ai_auto_runs_test_no_batch',
       'it_ai_auto_runs_prompt_version_range',
       'it_ai_auto_runs_boxes_shape',
       'it_ai_auto_runs_missed_range',
       'it_ai_auto_runs_counts_shape',
       'it_ai_auto_runs_signals_shape',
       'it_ai_auto_runs_code_form',
       'it_ai_auto_boxes_box_values',
       'it_ai_auto_boxes_alias_form',
       'it_ai_holds_hold_key_len',
       'it_ai_holds_kind_values',
       'it_ai_holds_receipt_shape',
       'it_ai_holds_reasons_form',
       'it_ai_holds_state_values',
       'it_ai_holds_decided_pair',
       'it_ai_holds_decided_by_len',
       'it_ai_receipts_mail_time_form');

  if bad is not null then
    raise exception 'AI 결제 표에 검사 이름과 같은 이름의 다른 제약(열쇠·연결 등)이 있어요 — %: 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;
end
$$;


-- ------------------------------------------------------------------
-- A-① 실행 기록 — 자동 받기 한 번 = 한 줄. 영수증이 0건이어도 남음(그래서 "조용한 날"과 "멈춘 날"이 구별됨).
--    하루 6번 제한·"오늘 모음"·메일함마다 어디까지 봤는지(밀린 날 메우기)의 근거. updated_at 칸·트리거 없음(처음 한 번 넣고 끝날 때 한 번 고침).
-- ------------------------------------------------------------------
create table if not exists public.it_ai_auto_runs (
  id              uuid not null default gen_random_uuid()
                  constraint it_ai_auto_runs_pkey primary key,
  run_day         date not null,                      -- 돈 날(한국 날짜). 기본값 없음 — 앱이 오늘(한국)을 넣음
  created_at      timestamptz not null default now(), -- 시작한 때(오래 'running' 이면 중간에 멈춘 것)
  mode            text not null,                      -- test(판정만, 영수증 안 넣음) · on(저장까지). 기본값 없음
  status          text not null default 'running',    -- running 도는 중 · saved 끝남(test 는 판정까지) · held_all 통째로 남겨 둠 · failed 실패
  complete        boolean not null default false,     -- 끝까지 했고 **아는 메일함을 전부 봄**(= "오늘 모음"). 하나라도 못 봤으면 false("일부만")
  prompt_version  integer,                            -- 어사이드 지시문 판(답에 안 적혀 있으면 null)
  boxes           jsonb not null default '[]'::jsonb, -- 메일함마다 [{box, done, listed, why, periods}] — **메일 주소 금지**(검사: '@' 거절)
  missed          integer not null default 0,         -- 못 본 곳 수
  counts          jsonb not null default '{}'::jsonb, -- 새로·같음·남겨 둠 … **숫자만**(검사)
  signals         jsonb not null default '[]'::jsonb, -- 알림 메일 [{서비스 열쇠, 날짜, 종류}] — 제목·내용 금지
  code            text not null default '',           -- 실패·멈춘 까닭 code 만(값·문장 금지)
  batch_id        uuid
                  constraint it_ai_auto_runs_batch_id_fkey
                  references public.it_ai_import_batches(id) on delete set null   -- 이 실행이 만든 묶음(test·실패면 null)
);


-- ------------------------------------------------------------------
-- A-② 아는 메일함 — 한 번이라도 결과에 나온 곳 = 한 줄. **메일 주소는 저장하지 않음**(번호 이름과 사람이 붙인 별명만).
-- ------------------------------------------------------------------
create table if not exists public.it_ai_auto_boxes (
  box         text not null
              constraint it_ai_auto_boxes_pkey primary key,  -- 지메일 1~지메일 9 · 다음메일 · ChatGPT 결제 화면 · 새 지메일(검사). 기본값 없음
  alias       text not null default '',             -- 사람이 붙인 별명(20자, '@' 금지)
  retired_at  timestamptz,                          -- [이제 안 봄]을 누른 때 — null = 보는 중
  created_at  timestamptz not null default now(),   -- 처음 나온 때
  updated_at  timestamptz not null default now()    -- 트리거가 모든 update 에서 갱신
);


-- ------------------------------------------------------------------
-- A-③ 남겨 둠 — 이상해서 **합계에 안 넣은** 영수증 = 한 줄. 사람이 [넣기](added)·[버리기](dropped).
--    진짜 삭제 없음(버린 줄이 남아 있어야 다음 날 같은 줄이 또 안 뜸).
-- ------------------------------------------------------------------
create table if not exists public.it_ai_holds (
  id           uuid not null default gen_random_uuid()
               constraint it_ai_holds_pkey primary key,
  hold_key     text not null
               constraint it_ai_holds_hold_key_key unique,  -- 중복 열쇠(dedup_key) 그대로, '바뀜'이면 + 금액·날짜. 기본값 없음
  kind         text not null,                        -- new 새 영수증 · changed 이미 있는 줄과 값이 다름. 기본값 없음
  receipt      jsonb not null,                       -- 정리된 영수증 값(4,096자 — 원문·카드 번호·메일 주소 없음). 기본값 없음
  receipt_id   uuid
               constraint it_ai_holds_receipt_id_fkey
               references public.it_ai_receipts(id) on delete set null,   -- 바뀜이면 이미 있는 그 줄, 새 줄이면 [넣기] 뒤 생긴 줄(없으면 null)
  reasons      text[] not null default '{}',         -- 남겨 둔 까닭 code(쉬운 말은 화면이)
  state        text not null default 'open',         -- open 아직 · added 넣음 · dropped 버림
  run_id       uuid
               constraint it_ai_holds_run_id_fkey
               references public.it_ai_auto_runs(id) on delete set null,  -- 처음 남겨 둔 실행
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,                          -- 넣거나 버린 때 — state 'open' 이면 null(검사가 짝을 봄)
  decided_by   text not null default '',             -- 정한 사람(50자)
  updated_at   timestamptz not null default now()    -- 트리거가 모든 update 에서 갱신
);


-- ------------------------------------------------------------------
-- A-④ 영수증에 메일 받은 시각 한 칸 + 검사 — DO 블록 하나 = 한 트랜잭션(틈 없음, 중간에 실패하면 전부 원래대로).
--   본문(48번)의 검사 이름은 하나도 안 건드림. 글자 수는 char_length(한글 한 글자 = 1).
--   값 목록·한도를 바꾸면 이 블록을 고쳐 다시 실행 — 앱 상수(lib/aiSubscription)와 같이.
-- ------------------------------------------------------------------
do $$
begin
  -- 영수증 — 'HH:MM'(24시간, 앞자리 0). null = 모름(예전 줄·사람이 넣은 줄). '' 은 거절("없음"이 두 모양이 되지 않게)
  alter table public.it_ai_receipts add column if not exists mail_time text;

  alter table public.it_ai_receipts drop constraint if exists it_ai_receipts_mail_time_form;
  alter table public.it_ai_receipts add constraint it_ai_receipts_mail_time_form
    check (mail_time is null or mail_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

  -- ① 실행 기록 -------------------------------------------------------
  alter table public.it_ai_auto_runs drop constraint if exists it_ai_auto_runs_mode_values;
  alter table public.it_ai_auto_runs add constraint it_ai_auto_runs_mode_values
    check (mode in ('test', 'on'));

  alter table public.it_ai_auto_runs drop constraint if exists it_ai_auto_runs_status_values;
  alter table public.it_ai_auto_runs add constraint it_ai_auto_runs_status_values
    check (status in ('running', 'saved', 'held_all', 'failed'));

  -- "오늘 모음"은 끝난 실행만(도는 중·실패인데 모음으로 보이면 멈춘 것을 모름)
  alter table public.it_ai_auto_runs drop constraint if exists it_ai_auto_runs_complete_rule;
  alter table public.it_ai_auto_runs add constraint it_ai_auto_runs_complete_rule
    check (not complete or status in ('saved', 'held_all'));

  -- 시험 모드는 영수증을 안 넣으므로 묶음이 있을 수 없음
  alter table public.it_ai_auto_runs drop constraint if exists it_ai_auto_runs_test_no_batch;
  alter table public.it_ai_auto_runs add constraint it_ai_auto_runs_test_no_batch
    check (mode = 'on' or batch_id is null);

  alter table public.it_ai_auto_runs drop constraint if exists it_ai_auto_runs_prompt_version_range;
  alter table public.it_ai_auto_runs add constraint it_ai_auto_runs_prompt_version_range
    check (prompt_version is null or prompt_version between 0 and 100000);

  -- 메일함 목록: 객체만 든 배열 30개·8,000자까지, 글자 어디에도 '@' 없음(메일 주소 막기). 이름은 여기서 느슨하게 — 정확한 이름 검사는 ② box.
  -- case 로 순서를 정함: 배열이 아니면 안을 보기 전에 거절(오류 대신 23514)
  alter table public.it_ai_auto_runs drop constraint if exists it_ai_auto_runs_boxes_shape;
  alter table public.it_ai_auto_runs add constraint it_ai_auto_runs_boxes_shape
    check (
      case when jsonb_typeof(boxes) = 'array'
           then jsonb_array_length(boxes) <= 30
                and char_length(boxes::text) <= 8000
                and strpos(boxes::text, '@') = 0
                and not jsonb_path_exists(boxes, 'strict $[*] ? (@.type() != "object")')
           else false
      end
    );

  alter table public.it_ai_auto_runs drop constraint if exists it_ai_auto_runs_missed_range;
  alter table public.it_ai_auto_runs add constraint it_ai_auto_runs_missed_range
    check (missed between 0 and 1000);

  -- 숫자만 든 객체 1,000자까지(본문 it_ai_import_batches.counts 와 같은 방식)
  alter table public.it_ai_auto_runs drop constraint if exists it_ai_auto_runs_counts_shape;
  alter table public.it_ai_auto_runs add constraint it_ai_auto_runs_counts_shape
    check (
      case when jsonb_typeof(counts) = 'object'
           then char_length(counts::text) <= 1000
                and not jsonb_path_exists(counts, 'strict $.* ? (@.type() != "number")')
           else false
      end
    );

  -- 알림 메일: 객체만 든 배열 100개·8,000자까지, '@' 없음(주소가 섞이지 않게)
  alter table public.it_ai_auto_runs drop constraint if exists it_ai_auto_runs_signals_shape;
  alter table public.it_ai_auto_runs add constraint it_ai_auto_runs_signals_shape
    check (
      case when jsonb_typeof(signals) = 'array'
           then jsonb_array_length(signals) <= 100
                and char_length(signals::text) <= 8000
                and strpos(signals::text, '@') = 0
                and not jsonb_path_exists(signals, 'strict $[*] ? (@.type() != "object")')
           else false
      end
    );

  -- 우리 code·DB 오류 code(예 broken_json · 23514 · PGRST204)만 — 문장·값 금지
  alter table public.it_ai_auto_runs drop constraint if exists it_ai_auto_runs_code_form;
  alter table public.it_ai_auto_runs add constraint it_ai_auto_runs_code_form
    check (code ~ '^[A-Za-z0-9_.:-]{0,60}$');

  -- ② 아는 메일함 -----------------------------------------------------
  -- 정해진 이름만(번호 이름 — 메일 주소가 들어올 수 없음). 지메일이 10개를 넘으면 이 줄을 고쳐 다시 실행
  alter table public.it_ai_auto_boxes drop constraint if exists it_ai_auto_boxes_box_values;
  alter table public.it_ai_auto_boxes add constraint it_ai_auto_boxes_box_values
    check (box in ('지메일 1', '지메일 2', '지메일 3', '지메일 4', '지메일 5', '지메일 6', '지메일 7', '지메일 8', '지메일 9',
                   '다음메일', 'ChatGPT 결제 화면', '새 지메일'));

  alter table public.it_ai_auto_boxes drop constraint if exists it_ai_auto_boxes_alias_form;
  alter table public.it_ai_auto_boxes add constraint it_ai_auto_boxes_alias_form
    check (char_length(alias) <= 20 and strpos(alias, '@') = 0);

  -- ③ 남겨 둠 ---------------------------------------------------------
  -- 중복 열쇠(200자까지) + 바뀜이면 금액·날짜
  alter table public.it_ai_holds drop constraint if exists it_ai_holds_hold_key_len;
  alter table public.it_ai_holds add constraint it_ai_holds_hold_key_len
    check (char_length(hold_key) between 1 and 300);

  alter table public.it_ai_holds drop constraint if exists it_ai_holds_kind_values;
  alter table public.it_ai_holds add constraint it_ai_holds_kind_values
    check (kind in ('new', 'changed'));

  alter table public.it_ai_holds drop constraint if exists it_ai_holds_receipt_shape;
  alter table public.it_ai_holds add constraint it_ai_holds_receipt_shape
    check (case when jsonb_typeof(receipt) = 'object' then char_length(receipt::text) <= 4096 else false end);

  -- 우리 code 만 20개까지(본문 check_reasons 와 같은 꼴). null 원소는 '!' 로 바뀌어 거절
  alter table public.it_ai_holds drop constraint if exists it_ai_holds_reasons_form;
  alter table public.it_ai_holds add constraint it_ai_holds_reasons_form
    check (cardinality(reasons) <= 20
           and array_to_string(reasons, ',', '!') ~ '^([a-z][a-z0-9_]{0,39}(,[a-z][a-z0-9_]{0,39})*)?$');

  alter table public.it_ai_holds drop constraint if exists it_ai_holds_state_values;
  alter table public.it_ai_holds add constraint it_ai_holds_state_values
    check (state in ('open', 'added', 'dropped'));

  -- 아직(open) ⇔ 정한 때 없음
  alter table public.it_ai_holds drop constraint if exists it_ai_holds_decided_pair;
  alter table public.it_ai_holds add constraint it_ai_holds_decided_pair
    check ((state = 'open') = (decided_at is null));

  alter table public.it_ai_holds drop constraint if exists it_ai_holds_decided_by_len;
  alter table public.it_ai_holds add constraint it_ai_holds_decided_by_len
    check (char_length(decided_by) <= 50);
end
$$;


-- ------------------------------------------------------------------
-- A 색인(설계 §6) — 겹침 막기(hold_key)·기본 열쇠 색인은 표와 같이 생김. 메일함 표는 많아야 12줄이라 없음.
-- ------------------------------------------------------------------
-- 최근 실행·오늘 몇 번 돌았나·지난 60일 어디까지 봤나
create index if not exists it_ai_auto_runs_run_day_idx
  on public.it_ai_auto_runs (run_day desc, created_at desc);

-- 남겨 둠 건수·목록(아직인 줄만 든 작은 색인)
create index if not exists it_ai_holds_open_idx
  on public.it_ai_holds (state)
  where state = 'open';


-- ------------------------------------------------------------------
-- A updated_at 자동 갱신 — 본문과 같은 함수(맨 앞 확인에서 내용이 같은지 봤음 — 이 블록은 함수를 다시 만들지 않음)
-- ------------------------------------------------------------------
drop trigger if exists it_ai_auto_boxes_set_updated_at on public.it_ai_auto_boxes;
create trigger it_ai_auto_boxes_set_updated_at
  before update on public.it_ai_auto_boxes
  for each row execute function public.set_updated_at();

drop trigger if exists it_ai_holds_set_updated_at on public.it_ai_holds;
create trigger it_ai_holds_set_updated_at
  before update on public.it_ai_holds
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- A 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만(본문과 같은 방식)
-- ------------------------------------------------------------------
alter table public.it_ai_auto_runs  enable row level security;
alter table public.it_ai_auto_boxes enable row level security;
alter table public.it_ai_holds      enable row level security;

revoke all on table
  public.it_ai_auto_runs,
  public.it_ai_auto_boxes,
  public.it_ai_holds
from anon, authenticated;

grant select, insert, update, delete on table
  public.it_ai_auto_runs,
  public.it_ai_auto_boxes,
  public.it_ai_holds
to service_role;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on column public.it_ai_receipts.mail_time         is '메일 받은 시각 HH:MM(24시간) — 번호 없는 영수증이 같은 메일의 사본인지 가릴 때. null = 모름(예전 줄·사람이 넣은 줄)';

comment on table  public.it_ai_auto_runs                  is 'AI 구독 결제 — 매일 자동 받기 한 번 = 한 줄(메일함마다 봤음/못 봤음·숫자·알림 종류). 붙여넣은 글 원문·금액·제목·메일 주소 없음. lib/aiSubscription/autoStore.ts 만 읽고 씀. 서버만';
comment on column public.it_ai_auto_runs.run_day          is '돈 날(한국 날짜) — 하루 6번 제한·"오늘 자동 받기가 아직" 알림의 근거';
comment on column public.it_ai_auto_runs.mode             is 'test(판정만 — 영수증 안 넣음, batch_id 없음) · on(저장까지)';
comment on column public.it_ai_auto_runs.status           is 'running 도는 중(오래되면 멈춘 것) · saved 끝남 · held_all 한꺼번에 너무 많거나 커서 통째로 남겨 둠 · failed 실패(code)';
comment on column public.it_ai_auto_runs.complete         is '끝까지 했고 아는 메일함을 전부 봄 = "오늘 모음". false 인데 saved 면 "일부만"(missed)';
comment on column public.it_ai_auto_runs.boxes            is '메일함마다 [{box, done, listed, why, periods}] — 번호 이름만, 메일 주소 금지';
comment on column public.it_ai_auto_runs.counts           is '판정·저장 숫자만 — 금액·제목 금지';
comment on column public.it_ai_auto_runs.signals          is '알림 메일 [{서비스 열쇠, 날짜, 종류}] — 사용량 경고·결제 실패 등, 제목·내용 금지';
comment on column public.it_ai_auto_runs.batch_id         is '이 실행이 만든 묶음(it_ai_import_batches) — 시험·실패면 null';

comment on table  public.it_ai_auto_boxes                 is 'AI 구독 결제 — 자동 받기가 아는 메일함(번호 이름). 메일 주소는 저장하지 않음. 서버만';
comment on column public.it_ai_auto_boxes.box             is '지메일 1~지메일 9 · 다음메일 · ChatGPT 결제 화면 · 새 지메일(번호 없는 계정이 보임)';
comment on column public.it_ai_auto_boxes.alias           is '사람이 붙인 별명(20자, 메일 주소 금지) — 어사이드가 여는 전용 화면에는 보이지 않게';
comment on column public.it_ai_auto_boxes.retired_at      is '[이제 안 봄]을 누른 때 — null = 보는 중';

comment on table  public.it_ai_holds                      is 'AI 구독 결제 — 이상해서 합계에 안 넣고 남겨 둔 영수증. 사람이 넣기/버리기. 진짜 삭제 없음(버린 줄이 다시 안 뜨게). 합계·홈·예상에 섞지 말 것. 서버만';
comment on column public.it_ai_holds.hold_key             is '겹침 막기(유일) — 중복 열쇠 그대로, 바뀜이면 + 금액·날짜. 넣기는 on conflict do nothing';
comment on column public.it_ai_holds.kind                 is 'new 새 영수증 · changed 이미 있는 줄(receipt_id)과 값이 다름';
comment on column public.it_ai_holds.receipt              is '정리된 영수증 값(원문·카드 번호·메일 주소 없음) — 로그·전용 화면 금지';
comment on column public.it_ai_holds.reasons              is '남겨 둔 까닭 code 만 — 쉬운 말은 화면이';
comment on column public.it_ai_holds.state                is 'open 아직 · added 넣음 · dropped 버림(같은 줄이 또 와도 안 뜸)';
comment on column public.it_ai_holds.run_id               is '처음 남겨 둔 실행(it_ai_auto_runs)';

notify pgrst, 'reload schema';


-- ==================================================================
-- 블록 B (2026-12-16) — AI 결제 비용 예상: 하루 한 줄(이번 달·다음 달 예상과 설명 글) — 새 표 it_ai_outlooks
--
-- ※ 위 본문(순서표 48번)을 이미 실행한 DB 는 **이 블록만** 복사해서 SQL Editor 에서 한 번 실행하세요(New query 에 붙여넣고 Run). 순서표 54번.
--   블록 A(53번 — 자동 받기)와는 서로 안 기댑니다 — 어느 쪽을 먼저 해도, 하나만 해도 됩니다.
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다. 다른 앱 쪽 Supabase 가 아닙니다. !!
--
-- 무엇을 위한 블록인가(쉬운 말):
--   하루에 한 번, 이미 들어온 영수증으로 "이번 달은 얼마쯤 나오겠다 · 지난달보다 늘겠다/줄겠다 · 다음 달은 얼마쯤"을 계산해 그날 한 줄로 남깁니다.
--   어제 줄과 오늘 줄의 차이가 곧 "이번 달 움직임"이고, 홈은 이 한 줄만 읽습니다(영수증 전체를 안 읽음).
--   **금액은 전부 코드가 계산** — AI 는 설명 글과 "더 나올 것 같다/아니다" 의견만(lean). 예상 금액을 영수증으로 저장하지 않습니다.
--   사용자 말(12-16, 요지): "액션이 발생될 때마다 AI 판단하에 이번 달이 늘어나겠다 줄어들겠다, 마지막 달에는 다음 달 예상 비용".
--   설계: docs/tasks/2026-12-16-ai-subscription-auto.md (맨 위 "팀장 결정" → §6 → §5).
--   데이터를 바꾸는 문장 없음. 기존 표는 읽지도 바꾸지도 않습니다(새 표 하나뿐).
--
-- 실행 전에도 앱이 도나요: 네. 지금 앱은 이 표를 모릅니다. 예상 기능 판이 먼저 배포되면 저장된 설명 글·"이번 달 움직임"만 없고
--   나머지는 그대로(표 없음 판정 42P01/PGRST205 만).
--
-- 먼저 있어야 하는 것: updated_at 함수(본문 48번이 만듦). 없으면 맨 앞 확인에서 쉬운 말로 멈춥니다.
-- 여러 번 실행해도 안전합니다: create table if not exists · 검사·트리거는 같은 이름으로 지우고 바로 다시 만듦(검사는 DO 블록 하나 = 한 트랜잭션).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면 그 줄들과 아래 되돌리기 예시 글자 때문입니다 — 데이터는 지우지 않으니 그대로 실행하세요.
--
-- 보안: 본문의 세 표와 같은 모델 — RLS 켜고 정책 없음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만. 시퀀스 없음.
--   들어가는 것은 합계 금액·서비스별 사실·설명 글뿐 — 영수증 번호·카드·메일 제목·사람 이름·상품 원문은 넣지 말 것(설계 §5-4).
--
-- 앱이 지킬 약속(이 블록이 막지 못하는 코드 쪽 — 읽고 쓰기는 lib/aiSubscription/outlookStore.ts 한 곳):
--   · 하루 한 줄 = upsert onConflict 'day'(한국 날짜 — **day 가 기본 열쇠, id 칸 없음**). 날짜는 앱이 오늘(한국)을 넣음.
--   · 금액은 **원 단위 정수**로 반올림해서(소수를 보내면 22P02). low ≤ mid ≤ high · next_low ≤ next_mid ≤ next_high(뒤집히면 23514).
--     못 구한 값은 0 이 아니라 null — null 이 되는 칸은 prev_actual·next_mid·next_low·next_high·direction·lean·input_tokens·output_tokens 뿐.
--     기본값을 일부러 안 둔 칸(빼먹으면 23502): day·month·paid·low·mid·high.
--   · AI 가 글을 못 쓴 날 = text_source 'rule'(틀 문장) · model '' · lean null.
--   · [다시 쓰기] 한도는 tries(AI 를 부른 횟수)로 — 부르기 전에 tries 를 조건부 update 로 하나 올려 차지.
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 필요하면 팀장이 sql-review 를 거쳐 한 번만.
--   앱을 먼저 예상 기능 전으로 되돌린 뒤에. 지우면 날마다의 예상 기록("이번 달 움직임")과 설명 글이 사라집니다 — 영수증은 영향 없음, 오늘 예상은 다시 계산됨.
--   drop table if exists public.it_ai_outlooks;
--   notify pgrst, 'reload schema';
-- ==================================================================


-- ------------------------------------------------------------------
-- B 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤, 읽기만)
--   (가) updated_at 함수가 있고 다른 파일들과 같은 내용인가  (나) 새 표 이름이 표가 아닌 것으로 있나
--   (다) 표가 이미 있으면 칸 모양·기본 열쇠(day)             (라) 열쇠·검사 이름이 다른 것에 쓰였나
--   다시 실행이면 이 블록이 만든 모양이라 늘 통과(나중 블록이 칸을 더해도 통과).
-- ------------------------------------------------------------------
do $$
declare
  bad     text;
  rk      "char";
  fn_ret  oid;
  fn_lang text;
  fn_src  text;
begin
  -- (가) updated_at 함수
  select p.prorettype, l.lanname, p.prosrc
    into fn_ret, fn_lang, fn_src
    from pg_proc p
    join pg_language l on l.oid = p.prolang
   where p.oid = to_regprocedure('public.set_updated_at()');

  if fn_src is null then
    raise exception 'updated_at 함수(public.set_updated_at)가 없어요 — 이 파일 본문(순서표 48번)을 먼저 실행한 뒤 블록 B 를 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;
  if fn_ret <> 'trigger'::regtype
     or fn_lang <> 'plpgsql'
     or regexp_replace(lower(fn_src), '\s', '', 'g') <> 'beginnew.updated_at=now();returnnew;end;' then
    raise exception 'updated_at 함수(public.set_updated_at)가 다른 파일들과 다른 내용으로 바뀌어 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (나) 같은 이름이 표가 아닌 것으로
  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_ai_outlooks');
  if rk is not null and rk not in ('r', 'p') then
    raise exception 'it_ai_outlooks 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  if rk is not null then
    -- (다) 칸 모양
    select string_agg(
             w.col || coalesce(
               ' (지금: ' || format_type(a.atttypid, a.atttypmod)
                 || case when a.attnotnull then ' not null' else '' end
                 || case when a.atthasdef then ' default' else '' end || ')',
               ' (칸 없음)'),
             ', ' order by w.ord)
      into bad
      from (values
        ( 1, 'day',           'date',                     true,  false),
        ( 2, 'month',         'text',                     true,  false),
        ( 3, 'paid',          'bigint',                   true,  false),
        ( 4, 'low',           'bigint',                   true,  false),
        ( 5, 'mid',           'bigint',                   true,  false),
        ( 6, 'high',          'bigint',                   true,  false),
        ( 7, 'prev_actual',   'bigint',                   false, false),
        ( 8, 'next_mid',      'bigint',                   false, false),
        ( 9, 'next_low',      'bigint',                   false, false),
        (10, 'next_high',     'bigint',                   false, false),
        (11, 'direction',     'text',                     false, false),
        (12, 'facts',         'jsonb',                    true,  true ),
        (13, 'text',          'jsonb',                    true,  true ),
        (14, 'text_source',   'text',                     true,  true ),
        (15, 'lean',          'text',                     false, false),
        (16, 'model',         'text',                     true,  true ),
        (17, 'input_tokens',  'integer',                  false, false),
        (18, 'output_tokens', 'integer',                  false, false),
        (19, 'tries',         'integer',                  true,  true ),
        (20, 'created_at',    'timestamp with time zone', true,  true ),
        (21, 'updated_at',    'timestamp with time zone', true,  true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = to_regclass('public.it_ai_outlooks')
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or a.atthasdef  <> w.def;

    if bad is not null then
      raise exception 'AI 결제 예상 표(it_ai_outlooks)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    -- 기본 열쇠 = day(하루 한 줄 — on conflict (day) 가 이것에 기댐)
    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'day' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = to_regclass('public.it_ai_outlooks') and c.contype = 'p'
            and c.conname = 'it_ai_outlooks_pkey' and c.conkey = array[a.attnum]) then
      raise exception 'AI 결제 예상 표(it_ai_outlooks)에 기본 열쇠(day)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;

  -- (라) 열쇠 이름 · 검사 이름
  if to_regclass('public.it_ai_outlooks_pkey') is not null
     and not exists (select 1 from pg_index i
                      where i.indexrelid = to_regclass('public.it_ai_outlooks_pkey')
                        and i.indrelid   = to_regclass('public.it_ai_outlooks')) then
    raise exception 'it_ai_outlooks_pkey 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  bad := null;
  select string_agg(k.conname, ', ' order by k.conname)
    into bad
    from pg_constraint k
   where k.conrelid = to_regclass('public.it_ai_outlooks')
     and k.contype <> 'c'
     and k.conname in (
       'it_ai_outlooks_month_form',
       'it_ai_outlooks_amounts_nonneg',
       'it_ai_outlooks_range_order',
       'it_ai_outlooks_direction_values',
       'it_ai_outlooks_facts_shape',
       'it_ai_outlooks_text_shape',
       'it_ai_outlooks_text_source_values',
       'it_ai_outlooks_lean_values',
       'it_ai_outlooks_model_form',
       'it_ai_outlooks_tokens_nonneg',
       'it_ai_outlooks_tries_range');
  if bad is not null then
    raise exception 'AI 결제 예상 표에 검사 이름과 같은 이름의 다른 제약(열쇠·연결 등)이 있어요 — %: 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;
end
$$;


-- ------------------------------------------------------------------
-- B 예상 — 하루(한국 날짜) = 한 줄. 금액은 원 단위 정수.
-- ------------------------------------------------------------------
create table if not exists public.it_ai_outlooks (
  day            date not null
                 constraint it_ai_outlooks_pkey primary key,  -- 계산한 날(한국 날짜) — 하루 한 줄. 기본값 없음
  month          text not null,                       -- 예상한 달 'YYYY-MM'. 기본값 없음
  paid           bigint not null,                     -- 이번 달 이미 낸 돈(원). 기본값 없음
  low            bigint not null,                     -- 이번 달 예상 — 낮게 잡으면
  mid            bigint not null,                     -- 이번 달 예상 — 가운데
  high           bigint not null,                     -- 이번 달 예상 — 높게 잡으면
  prev_actual    bigint,                              -- 지난달 실제(자료가 없으면 null)
  next_mid       bigint,                              -- 다음 달 예상 — 가운데(못 구하면 null)
  next_low       bigint,
  next_high      bigint,
  direction      text,                                -- up 늘어남 · same 비슷 · down 줄어듦 · null = 견줄 지난달이 없음
  facts          jsonb not null default '{}'::jsonb,  -- 코드가 만든 사실(AI 에게 준 것) 8,192자까지
  "text"         jsonb not null default '{}'::jsonb,  -- 설명 글 {headline, why, next, leanWhy …} 4,096자까지
  text_source    text not null default 'rule',        -- ai · rule(틀 문장)
  lean           text,                                -- AI 의견 more 더 나올 듯 · same · less — null = 의견 없음. 예상 숫자는 안 바꿈
  model          text not null default '',            -- 쓴 모델 이름(틀 문장이면 '')
  input_tokens   integer,                             -- 비용 확인용(안 불렀거나 모르면 null)
  output_tokens  integer,
  tries          integer not null default 0,          -- 그날 AI 를 부른 횟수(0~20)
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()   -- 트리거가 모든 update 에서 갱신
);


-- ------------------------------------------------------------------
-- B 검사 — DO 블록 하나 = 한 트랜잭션. 한도·값 목록을 바꾸면 이 블록을 고쳐 다시 실행(앱 상수와 같이).
-- ------------------------------------------------------------------
do $$
begin
  alter table public.it_ai_outlooks drop constraint if exists it_ai_outlooks_month_form;
  alter table public.it_ai_outlooks add constraint it_ai_outlooks_month_form
    check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');

  -- null 은 통과(못 구한 값)
  alter table public.it_ai_outlooks drop constraint if exists it_ai_outlooks_amounts_nonneg;
  alter table public.it_ai_outlooks add constraint it_ai_outlooks_amounts_nonneg
    check (paid >= 0 and low >= 0 and mid >= 0 and high >= 0
           and (prev_actual is null or prev_actual >= 0)
           and (next_mid is null or next_mid >= 0)
           and (next_low is null or next_low >= 0)
           and (next_high is null or next_high >= 0));

  -- 범위가 뒤집히면 화면 "○○~○○원"이 거짓말이 됨
  alter table public.it_ai_outlooks drop constraint if exists it_ai_outlooks_range_order;
  alter table public.it_ai_outlooks add constraint it_ai_outlooks_range_order
    check (low <= mid and mid <= high
           and (next_low is null or next_mid is null or next_low <= next_mid)
           and (next_mid is null or next_high is null or next_mid <= next_high));

  alter table public.it_ai_outlooks drop constraint if exists it_ai_outlooks_direction_values;
  alter table public.it_ai_outlooks add constraint it_ai_outlooks_direction_values
    check (direction is null or direction in ('up', 'same', 'down'));

  -- 사실 목록: 객체 또는 배열, 8,192자까지. case 로 순서를 정함(오류 대신 23514)
  alter table public.it_ai_outlooks drop constraint if exists it_ai_outlooks_facts_shape;
  alter table public.it_ai_outlooks add constraint it_ai_outlooks_facts_shape
    check (case when jsonb_typeof(facts) in ('object', 'array') then char_length(facts::text) <= 8192 else false end);

  alter table public.it_ai_outlooks drop constraint if exists it_ai_outlooks_text_shape;
  alter table public.it_ai_outlooks add constraint it_ai_outlooks_text_shape
    check (case when jsonb_typeof("text") = 'object' then char_length("text"::text) <= 4096 else false end);

  alter table public.it_ai_outlooks drop constraint if exists it_ai_outlooks_text_source_values;
  alter table public.it_ai_outlooks add constraint it_ai_outlooks_text_source_values
    check (text_source in ('ai', 'rule'));

  alter table public.it_ai_outlooks drop constraint if exists it_ai_outlooks_lean_values;
  alter table public.it_ai_outlooks add constraint it_ai_outlooks_lean_values
    check (lean is null or lean in ('more', 'same', 'less'));

  -- 모델 이름 꼴(예 claude-opus-5-5): 소문자·숫자·점·하이픈 80자
  alter table public.it_ai_outlooks drop constraint if exists it_ai_outlooks_model_form;
  alter table public.it_ai_outlooks add constraint it_ai_outlooks_model_form
    check (model ~ '^[a-z0-9.-]{0,80}$');

  alter table public.it_ai_outlooks drop constraint if exists it_ai_outlooks_tokens_nonneg;
  alter table public.it_ai_outlooks add constraint it_ai_outlooks_tokens_nonneg
    check ((input_tokens is null or input_tokens >= 0) and (output_tokens is null or output_tokens >= 0));

  alter table public.it_ai_outlooks drop constraint if exists it_ai_outlooks_tries_range;
  alter table public.it_ai_outlooks add constraint it_ai_outlooks_tries_range
    check (tries between 0 and 20);
end
$$;

-- 색인은 기본 열쇠(day)로 충분 — 1년에 365줄, 읽기는 늘 날짜 순.


-- B updated_at 자동 갱신 — 본문과 같은 함수(이 블록은 함수를 다시 만들지 않음)
drop trigger if exists it_ai_outlooks_set_updated_at on public.it_ai_outlooks;
create trigger it_ai_outlooks_set_updated_at
  before update on public.it_ai_outlooks
  for each row execute function public.set_updated_at();


-- B 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만(본문과 같은 방식)
alter table public.it_ai_outlooks enable row level security;

revoke all on table public.it_ai_outlooks from anon, authenticated;

grant select, insert, update, delete on table public.it_ai_outlooks to service_role;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on table  public.it_ai_outlooks              is 'AI 구독 결제 — 하루 한 줄 비용 예상(이번 달·다음 달)과 설명 글. 금액은 코드가 계산(AI 가 만든 금액 없음). lib/aiSubscription/outlookStore.ts 만 읽고 씀. 서버만';
comment on column public.it_ai_outlooks.day          is '계산한 날(한국 날짜) — 하루 한 줄(기본 열쇠)';
comment on column public.it_ai_outlooks.month        is '예상한 달 YYYY-MM';
comment on column public.it_ai_outlooks.paid         is '그날까지 이번 달에 이미 낸 돈(원)';
comment on column public.it_ai_outlooks.mid          is '이번 달 예상(원) — 범위는 low~high';
comment on column public.it_ai_outlooks.prev_actual  is '지난달 실제(원) — 자료가 없으면 null(0 으로 넣지 말 것)';
comment on column public.it_ai_outlooks.next_mid     is '다음 달 예상(원) — 범위는 next_low~next_high, 못 구하면 null';
comment on column public.it_ai_outlooks.direction    is '지난달 대비 — up 늘어남 · same 비슷 · down 줄어듦 · null 견줄 것이 없음(코드가 정함)';
comment on column public.it_ai_outlooks.facts        is '코드가 만든 사실(AI 에게 준 것) — 영수증 번호·카드·메일 제목·사람 이름 금지';
comment on column public.it_ai_outlooks."text"       is '화면에 보일 설명 글(값을 끼워 넣은 뒤)';
comment on column public.it_ai_outlooks.text_source  is 'ai · rule(틀 문장 — AI 를 끄거나 실패한 날)';
comment on column public.it_ai_outlooks.lean         is 'AI 의견 — more · same · less, null 의견 없음. 예상 숫자를 바꾸지 않음';
comment on column public.it_ai_outlooks.tries        is '그날 AI 를 부른 횟수 — 다시 쓰기 한도';

notify pgrst, 'reload schema';


-- ==================================================================
-- 블록 C (2026-12-30) — 자동 받기 멈춤 카톡: 점검 기록 표 · 실행 기록 로그인 끝 칸 · 깨움 일
--
-- ※ 위 블록 A(순서표 53번)와 공지 블록 W(44번)를 이미 실행한 DB 는 **이 블록만** 복사해서 SQL Editor 에서 한 번 실행하세요
--   (New query 에 붙여넣고 Run — "-- 블록 C (2026-12-30)" 줄부터 파일 끝까지). 순서표 74번.
--   파일 전체를 다시 실행해도 결과는 같습니다(본문·블록 A·B 도 두 번 실행 안전) — 그래도 이 블록만이 빠르고 덜 헷갈립니다.
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다.
--    그룹웨어·영업웹·CS 앱·카톡 메신저·카드 결의서 화면 쪽 Supabase 에서 실행하지 마세요. !!
--
-- 사용자 말(12-30, 글자 그대로): "멈추면 카톡으로 알려주는거 만들어줘" → 설계안에 "추천대로 해줘"
--   (Q1 IT 공지방 · Q2 평일 10:40, 공휴일 뺌, 놓치면 11:40 · Q3 로그인 풀리기 전날 미리 알림 예).
--   설계: docs/tasks/2026-12-30-ai-auto-stop-kakao.md (맨 위 사용자 답 → §0 D5·D6 → §4 → §9).
--
-- 무엇을 위한 블록인가(쉬운 말):
--   12-29·12-30 아침 10시 어사이드(AI 브라우저) 매일 받기가 IT 웹앱 로그인 풀림(7일마다 새벽 4시)으로 멈췄는데,
--   사람이 앱을 열기 전까지 아무도 몰랐습니다. 그래서 **매일 한국 10:40(놓치면 11:40)에 앱이 스스로 점검**하고,
--   멈췄거나 메일함 로그인이 풀렸거나 **내일 로그인이 끝날 예정이면** IT 공지방에 카톡 한 통을 보냅니다.
--   이 블록이 만드는 것 셋:
--     C-① it_ai_auto_watch           점검한 날 하루 = 한 줄. **하루 한 줄 = 카톡 하루 한 통의 열쇠**(10:40·11:40 두 번 깨워도 한 통).
--                                     점검 결과(이상 없음·알림·건너뜀) · 보낸(보낼) 글 · 카톡 차지·[확인함]. 진짜 삭제 없음.
--     C-② it_ai_auto_runs.session_until  자동 받기 한 번마다 "어사이드 브라우저의 IT 웹앱 로그인이 언제 끝나나"(null = 모름).
--                                     "내일 새벽 4시에 로그인이 풀려요 — 오늘 다시 로그인해 두세요" 예고의 근거.
--     C-③ pg_cron 일 it-ai-auto-watch  매일 UTC 01:40·02:40(= 한국 10:40·11:40)에 우리 앱 /api/cron/ai-auto-watch 를 한 번 부름.
--                                     **점검일(평일·공휴일 아님)인지는 앱이 판단** — 이 일은 매일 두 번 부르기만 합니다.
--   데이터를 바꾸는 문장 없음(insert·update·delete 없음). 기존 표·기존 칸·기존 검사는 한 글자도 안 바꿉니다
--   (it_ai_auto_runs 에는 **빈 칸 하나만 더함** — 이미 있는 실행 줄은 그 칸이 null 일 뿐 그대로).
--
-- 실행 전에도 앱이 도나요: 네.
--   · 지금 돌고 있는 앱은 이 표와 새 칸을 모릅니다 — 먼저 실행해도 그대로입니다(실행 기록 읽기는 칸 이름을 하나씩 적어 읽음).
--   · 멈춤 알림 판이 이 블록보다 먼저 배포되면: 점검 라우트만 503 no_table(표 없음 판정 42P01/PGRST205 만 — 부르는 일도 아직 없음),
--     자동 받기는 새 칸이 없으면(42703/PGRST204 + 칸 이름 session_until) 그 칸만 빼고 한 번 다시 넣어 **그대로 돕니다**.
--   · 이 블록을 실행하고 코드가 아직이면: 10:40·11:40 에 부르는 주소가 404 — 아무것도 안 바뀌고 pg_net 응답 기록에 404 만 남습니다.
--
-- 먼저 있어야 하는 것(없으면 맨 앞 확인에서 쉬운 말로 멈춤 — 아무것도 바꾸기 전에):
--   · 53번(블록 A — 실행 기록 표 it_ai_auto_runs) · updated_at 함수(본문 48번)
--   · 44번(공지 블록 W) — pg_cron·pg_net 확장 + Vault 이름 두 개 it_notice_cron_base · it_notice_cron_secret
--     (**새로 넣을 Vault 값 없음** — 공지 예약·IT 운영 보고서 예약과 같은 두 값을 그대로 씀. 이 블록은 확장을 켜지 않습니다.)
--   · pg_cron 시각 기준이 UTC 인가(cron.timezone) — 다르면 10:40 이 아니라 엉뚱한 시각(예: 새벽 1:40)에 깨워
--     루틴이 돌기도 전에 "오늘 받은 기록이 없어요" 헛알림이 매일 갑니다 → 맨 앞 확인에서 멈춤.
--
-- 여러 번 실행해도 안전합니다: create table / add column 은 if not exists, 검사·트리거는 같은 이름으로 지우고 바로 다시 만듦
--   (검사는 DO 블록 하나 = 한 트랜잭션 — 틈 없음, 중간에 실패하면 그 블록 전부 원래대로).
--   일(job)은 cron.schedule 이 **같은 이름이면 그 일을 고쳐 씀**(일이 두 개로 늘지 않고 일 번호도 그대로 — 실행 기록 정리 일이 계속 따라감).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: drop constraint if exists · drop trigger if exists 줄과
--   아래 되돌리기 예시 글자 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
--   맨 앞 확인에서 **아무것도 바꾸기 전에** 멈추는 경우: 53·44번이 없음 · updated_at 함수가 없거나 내용이 다름 · cron 시각 기준이 UTC 아님 ·
--   새 표 이름이 표가 아닌 것(뷰 등)으로 있음 · 새 표·새 칸이 이미 다른 모양으로 있음 · 열쇠·검사 이름이 다른 것에 쓰여 있음.
--
-- 73번(모델 사전 거울 옮기기)과 한 붙여넣기로 묶을 때: **이 블록(74) → 73 차례**. 73 은 두 번째 실행이면 맨 앞에서 멈추고,
--   SQL Editor 는 한 번에 한 트랜잭션이라 그때 74 까지 같이 취소됩니다 → 73 을 이미 했으면 이 블록만.
--
-- 보안: 이 파일의 다른 표와 같은 모델 — **RLS 켜고 정책 없음** + anon·authenticated 권한 회수 → 서버(관리자 키, service_role)로만.
--   service_role 에도 **select·insert·update 만** 적습니다 — 진짜 삭제 없음(점검 기록은 지우지 않음. 하루 한 줄이라 1년에 365줄).
--   (Supabase 관리 화면 Table Editor 에서는 사람이 지울 수 있습니다 — 그러지 마세요. 그날 줄을 지우면 그날 카톡이 한 번 더 갈 수 있음.)
--   **카톡 글(message)에 '@' 가 들어가면 DB 가 거절**(검사) — 메일 주소가 카톡방에 새지 않게(설계 D10).
--   글에 들어가는 것은 메일함 번호 이름(지메일 3)·사람이 붙인 별명·날짜·할 일·앱 주소뿐 — 금액·메일 제목·상품 이름·사람 이름 없음.
--   일 글자(cron.job.command)엔 Vault **이름**만 있고 주소·비밀값은 Vault 에만(이 파일·저장소에 없음).
--   앱 라우트는 CRON_SECRET 이 없거나 32자 미만이면 503, 다르면 401 — DB 를 읽기 전에. 응답·로그 [ai-watch] 엔 code·숫자·ms 만.
--   Supabase 오류의 details("Failing row contains (…)")에는 줄 값(카톡 글 포함)이 통째로 들어 있음 — 로그·응답엔 code 만.
--   번호 시퀀스 없음(열쇠 = 날짜).
--
-- 앱이 지킬 약속(이 블록이 막지 못하는 코드 쪽 — 새 표 읽고 쓰기는 lib/aiSubscription/watchStore.ts 한 곳):
--   · 점검 줄 넣기 = insert(day = 오늘 한국 날짜). **23505(같은 날 줄이 이미 있음) = 다른 깨움이 맡음 → 카톡 보내지 않음**.
--     upsert·update 로 그날 줄을 덮어쓰지 말 것(덮으면 하루 한 통이 깨짐). 도는 중(wait)이면 **줄을 넣지 않고** 끝(11:40 이 다시 봄).
--   · 기본값을 **일부러 안 둔** 칸(빼먹으면 23502): day · mode · outcome. 글자 칸(skip_reason·message·room·kakao_error·kakao_confirmed_by)에
--     null 을 보내면 23502 → ''. reasons 는 빈 배열 '{}'.
--   · 칸끼리 짝(검사 — 어기면 23514):
--       outcome 'skipped' ⇔ skip_reason 이 비지 않음(소문자·밑줄 24자, 예 day_off · auto_off)
--       outcome 'alert'   ⇔ reasons 1개 이상(no_run · failed · box_logged_out · box_missed · login_soon 같은 우리 code — 꼴만 봄, 20개까지)
--       outcome 'alert'   ⇔ message 1~1,000자 / 그 밖(ok·skipped)은 message ''
--       카톡 칸(sent_at · kakao_tried_at · kakao_error)은 **mode 'on' 이고 outcome 'alert' 인 줄에만** — 시험(test) 줄·이상 없음 줄은 늘 비움
--       [확인함](kakao_confirmed_at)은 sent_at 이 있는 줄에만
--   · 카톡 한 길 = deliverAiWatchKakao(반출·입고·ITAS·공지·자산기번과 같은 규칙):
--       차지 = update … set sent_at = now(), kakao_tried_at = now(), kakao_error = 'in_flight'
--              where day = 그날 and sent_at is null and mode = 'on' and outcome = 'alert'   → 1줄 바뀜 = 내가 보냄 / 0줄 = 이미 보냄
--       → outbox 1번 → 확실한 거절(408 뺀 4xx·키 없음)만 **내가 차지한 값일 때** sent_at 을 되돌림 · 시간 초과·끊김·5xx 는 '모름'(uncertain_*)
--       · 자동 재시도 0 · 다시 보내기는 저장된 message 그대로(이 기능은 다시 보내기 단추 없음 — 다음 점검일이 새 글을 보냄).
--   · [확인함] = update … set kakao_confirmed_at = now(), kakao_confirmed_by = 이름(20자)
--              where day = 그날 and sent_at is not null and kakao_confirmed_at is null and updated_at = 화면이 본 값(DB 문자열 그대로).
--   · message 는 넣기 전에 앱이 '@'·1,000자를 먼저 봄(DB 거절은 마지막 울타리 — 거절되면 그날 알림이 안 남음).
--   · session_until 은 실행 줄을 넣을 때 값이 있을 때만 보냄. 칸이 없으면(42703/PGRST204 + 'session_until') 그 칸만 빼고 **한 번** 다시 —
--     매일 받기의 뜨거운 길이라 이 갈래를 틀리면 자동 받기 자체가 멈춤.
--   · 새 표에 delete 를 쓰는 코드를 만들지 말 것(권한도 없음 — 42501).
--
-- 되돌리기(롤백) — 이 블록 맨 끝의 **실행 금지 예시**를 보세요. 보통은 앱 스위치(AI_WATCH_MODE = 'off' 한 줄 커밋)로 충분합니다
--   (라우트가 DB 도 안 읽음 — 깨움은 계속 와도 200 switch_off 만). 확장(pg_cron·pg_net)과 Vault 값은 공지 예약이 같이 쓰므로 건드리지 않습니다.
-- ==================================================================


-- ------------------------------------------------------------------
-- C 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤, 읽기만 — 표 안의 줄은 안 읽음, Vault 는 **이름만** 봄·값은 안 읽음)
--   (가) 53번: 실행 기록 표(it_ai_auto_runs)가 표로 있나
--   (나) updated_at 함수가 있고 다른 파일들과 같은 내용인가(새 표 트리거가 씀 — 이 블록은 함수를 다시 만들지 않음)
--   (다) 44번: pg_cron·pg_net 확장이 켜져 있나 · Vault 에 이름 두 개가 있나
--   (라) pg_cron 시각 기준이 UTC 인가(아래 일 시각 '40 1,2 * * *' 은 UTC 로 적었음)
--   (마) 새 표 이름이 표가 아닌 것(뷰 등)으로 있나 · 새 표가 이미 있으면 칸 모양(종류·not null·기본값 있음/없음)·기본 열쇠(day)
--   (바) 새 칸(session_until)이 이미 있으면 모양(timestamptz · null 허용 · 기본값 없음)
--   (사) 열쇠 이름이 다른 것에 쓰였나 · 아래에서 "지우고 다시 만들" 검사 이름이 검사 아닌 것에 쓰였나
--   처음 실행이면 (마)(바)의 "이미 있으면"은 건너뜀. 다시 실행이면 이 블록이 만든 모양이라 늘 통과(나중 블록이 칸을 더해도 통과).
-- ------------------------------------------------------------------
do $$
declare
  bad     text;
  missing text;
  rk      "char";
  fn_ret  oid;
  fn_lang text;
  fn_src  text;
  tz      text;
begin
  -- (가) 53번 — 실행 기록 표
  rk := null;
  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_ai_auto_runs');
  if rk is null or rk not in ('r', 'p') then
    raise exception 'AI 결제 자동 받기 실행 기록 표(it_ai_auto_runs)가 아직 없어요 — 이 파일 블록 A(순서표 53번)를 먼저 실행한 뒤 블록 C 를 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  -- (나) updated_at 함수
  select p.prorettype, l.lanname, p.prosrc
    into fn_ret, fn_lang, fn_src
    from pg_proc p
    join pg_language l on l.oid = p.prolang
   where p.oid = to_regprocedure('public.set_updated_at()');

  if fn_src is null then
    raise exception 'updated_at 함수(public.set_updated_at)가 없어요 — 이 파일 본문(순서표 48번)을 먼저 실행한 뒤 블록 C 를 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;
  if fn_ret <> 'trigger'::regtype
     or fn_lang <> 'plpgsql'
     or regexp_replace(lower(fn_src), '\s', '', 'g') <> 'beginnew.updated_at=now();returnnew;end;' then
    raise exception 'updated_at 함수(public.set_updated_at)가 다른 파일들과 다른 내용으로 바뀌어 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (다) 44번 — 확장 · Vault 이름(값은 안 읽음)
  select string_agg(w.name, ', ' order by w.name)
    into missing
    from (values ('pg_cron'), ('pg_net')) as w(name)
   where not exists (select 1 from pg_extension x where x.extname = w.name);

  if missing is not null then
    raise exception '확장이 꺼져 있어요: % — 공지 예약(순서표 44번 — notice_schema.sql 블록 W)을 먼저 실행하거나 Supabase 화면 Database → Extensions 에서 켠 뒤 다시 실행해 주세요. 아무것도 바꾸지 않았어요.', missing;
  end if;

  if to_regclass('vault.secrets') is null then
    raise exception 'Vault(비밀값 보관함 — 확장 supabase_vault)가 꺼져 있어요 — 공지 예약(순서표 44번) 머리 주석대로 Vault 를 켜고 값 2개를 넣은 뒤 다시 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  missing := null;
  select string_agg(w.name, ', ' order by w.name)
    into missing
    from (values ('it_notice_cron_base'), ('it_notice_cron_secret')) as w(name)
   where not exists (select 1 from vault.secrets s where s.name = w.name);

  if missing is not null then
    raise exception 'Vault 에 이 이름의 값이 아직 없어요: % — 공지 예약(순서표 44번 — notice_schema.sql 블록 W) 머리 주석 ①②대로 넣은 뒤 다시 실행해 주세요. 아무것도 바꾸지 않았어요.', missing;
  end if;

  -- (라) pg_cron 시각 기준 — 설정이 없으면(옛 pg_cron) 늘 UTC
  tz := current_setting('cron.timezone', true);
  if tz is not null and tz <> ''
     and lower(tz) not in ('gmt', 'utc', 'etc/utc', 'etc/gmt', 'gmt0', 'etc/gmt0', 'utc0', 'universal', 'etc/universal', 'zulu', 'etc/zulu', 'z') then
    raise exception 'pg_cron 시각 기준(cron.timezone)이 UTC 가 아니에요(지금: %) — 이 블록의 깨움 시각은 UTC 로 적어서 한국 10:40 이 아닌 다른 시각에 깨우게 됩니다. 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', tz;
  end if;

  -- (마) 새 표 — 같은 이름이 표가 아닌 것으로 · 이미 있으면 모양
  rk := null;
  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_ai_auto_watch');
  if rk is not null and rk not in ('r', 'p') then
    raise exception 'it_ai_auto_watch 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  if rk is not null then
    bad := null;
    select string_agg(
             w.col || coalesce(
               ' (지금: ' || format_type(a.atttypid, a.atttypmod)
                 || case when a.attnotnull then ' not null' else '' end
                 || case when a.atthasdef then ' default' else '' end || ')',
               ' (칸 없음)'),
             ', ' order by w.ord)
      into bad
      from (values
        ( 1, 'day',                'date',                     true,  false),
        ( 2, 'mode',               'text',                     true,  false),
        ( 3, 'outcome',            'text',                     true,  false),
        ( 4, 'skip_reason',        'text',                     true,  true ),
        ( 5, 'reasons',            'text[]',                   true,  true ),
        ( 6, 'message',            'text',                     true,  true ),
        ( 7, 'room',               'text',                     true,  true ),
        ( 8, 'sent_at',            'timestamp with time zone', false, false),
        ( 9, 'kakao_tried_at',     'timestamp with time zone', false, false),
        (10, 'kakao_error',        'text',                     true,  true ),
        (11, 'kakao_confirmed_at', 'timestamp with time zone', false, false),
        (12, 'kakao_confirmed_by', 'text',                     true,  true ),
        (13, 'created_at',         'timestamp with time zone', true,  true ),
        (14, 'updated_at',         'timestamp with time zone', true,  true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = to_regclass('public.it_ai_auto_watch')
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or a.atthasdef  <> w.def;

    if bad is not null then
      raise exception '점검 기록 표(it_ai_auto_watch)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    -- 기본 열쇠 = day(하루 한 줄 — "카톡 하루 한 통"이 이것에 기댐)
    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'day' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = to_regclass('public.it_ai_auto_watch') and c.contype = 'p'
            and c.conname = 'it_ai_auto_watch_pkey' and c.conkey = array[a.attnum]) then
      raise exception '점검 기록 표(it_ai_auto_watch)에 기본 열쇠(day)가 없거나 모양이 달라요 — 하루 한 통을 못 지켜요. 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;

  -- (바) 새 칸 — 이미 있으면 모양
  bad := null;
  select format_type(a.atttypid, a.atttypmod)
           || case when a.attnotnull then ' not null' else '' end
           || case when a.atthasdef then ' default' else '' end
    into bad
    from pg_attribute a
   where a.attrelid = to_regclass('public.it_ai_auto_runs')
     and a.attname = 'session_until'
     and a.attnum > 0
     and not a.attisdropped
     and (format_type(a.atttypid, a.atttypmod) <> 'timestamp with time zone' or a.attnotnull or a.atthasdef);

  if bad is not null then
    raise exception '실행 기록 표(it_ai_auto_runs)에 session_until 칸이 이미 다른 모양으로 있어요(지금: %) — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;

  -- (사-1) 열쇠 이름: 있으면 그 표의 색인이어야 함(표가 없는데 이 이름이 있으면 다른 것)
  if to_regclass('public.it_ai_auto_watch_pkey') is not null
     and not exists (select 1 from pg_index i
                      where i.indexrelid = to_regclass('public.it_ai_auto_watch_pkey')
                        and i.indrelid   = to_regclass('public.it_ai_auto_watch')) then
    raise exception 'it_ai_auto_watch_pkey 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (사-2) 검사 이름이 검사 아닌 종류로 쓰였으면 멈춤(아래 drop constraint if exists 가 그것을 지우지 않게)
  bad := null;
  select string_agg(k.conname, ', ' order by k.conname)
    into bad
    from pg_constraint k
   where k.conrelid = to_regclass('public.it_ai_auto_watch')
     and k.contype <> 'c'
     and k.conname in (
       'it_ai_auto_watch_mode_values',
       'it_ai_auto_watch_outcome_values',
       'it_ai_auto_watch_skip_reason_form',
       'it_ai_auto_watch_skip_pair',
       'it_ai_auto_watch_reasons_form',
       'it_ai_auto_watch_reasons_pair',
       'it_ai_auto_watch_message_shape',
       'it_ai_auto_watch_message_no_at',
       'it_ai_auto_watch_room_len',
       'it_ai_auto_watch_kakao_only_on_alert',
       'it_ai_auto_watch_kakao_error_form',
       'it_ai_auto_watch_kakao_confirmed_by_len',
       'it_ai_auto_watch_confirm_has_sent');

  if bad is not null then
    raise exception '점검 기록 표에 검사 이름과 같은 이름의 다른 제약(열쇠·연결 등)이 있어요 — %: 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;
end
$$;


-- ------------------------------------------------------------------
-- C-① 점검 기록 — 점검한 날(한국) 하루 = 한 줄. **하루 한 줄 = 카톡 하루 한 통의 열쇠**(10:40·11:40 두 번 깨워도 둘째는 23505).
--    도는 중(wait)이면 줄을 안 넣음 · 이상 없음(ok)·건너뜀(skipped — 주말·공휴일·자동 받기 꺼짐)도 한 줄(감시가 살아 있다는 표시).
--    진짜 삭제 없음(service_role 에 지우기 권한 없음).
-- ------------------------------------------------------------------
create table if not exists public.it_ai_auto_watch (
  day                 date not null
                      constraint it_ai_auto_watch_pkey primary key,  -- 점검한 날(한국 날짜). 기본값 없음 — 앱이 오늘(한국)을 넣음
  mode                text not null,                      -- 그때 스위치 AI_WATCH_MODE: test(판정·기록만 — 카톡 안 감) · on(카톡까지). 기본값 없음
  outcome             text not null,                      -- ok 이상 없음 · alert 알림 · skipped 건너뜀(skip_reason). 기본값 없음
  skip_reason         text not null default '',           -- 건너뛴 까닭 code(day_off 점검일 아님 · auto_off 자동 받기 꺼짐) — skipped 일 때만
  reasons             text[] not null default '{}',       -- 알린 까닭 code(no_run · failed · box_logged_out · box_missed · login_soon) — alert 일 때만, 쉬운 말은 글·화면이
  message             text not null default '',           -- 보낸(보낼) 카톡 글 그대로(1,000자, '@' 금지 — 메일 주소 막기). alert 일 때만. 시험이면 "보냈을 글"
  room                text not null default '',           -- 그때 카톡 방 글자(상수를 나중에 바꿔도 어디로 갔는지 남음, 60자)
  sent_at             timestamptz,                        -- 카톡 차지 = 보냄(sent_at is null 조건부). on + alert 줄에만. 차지 뒤 다시 안 씀
  kakao_tried_at      timestamptz,                        -- 마지막으로 outbox 에 넣으려 한 때(on + alert 줄에만)
  kakao_error         text not null default '',           -- '' | in_flight · uncertain_timeout · uncertain_disconnected · uncertain_http_5xx · uncertain_unknown ·
                                                          --   rejected_no_key · rejected_http_4xx · revert_failed (소문자·숫자·밑줄 40자 — 쉬운 말은 화면이 코드로)
  kakao_confirmed_at  timestamptz,                        -- "갔는지 모름"을 사람이 카톡방을 보고 [확인함](sent_at 이 있어야 — 검사)
  kakao_confirmed_by  text not null default '',           -- [확인함] 누른 사람(20자 — 본인 확인 아님)
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()  -- 트리거가 모든 update 에서 갱신([확인함] 동시 수정 확인용 — DB 문자열 그대로 비교)
);


-- ------------------------------------------------------------------
-- C-② 실행 기록에 칸 하나 — 어사이드 브라우저의 IT 웹앱 로그인이 끝나는 때(null = 모름: 예전 줄·로그인 꺼짐·사람이 넣은 줄).
--    전용 화면에서 넣을 때 그 브라우저 로그인의 끝 시각을 앱이 적음. 이미 있는 줄은 null 로 남음(데이터 안 바꿈).
-- ------------------------------------------------------------------
alter table public.it_ai_auto_runs add column if not exists session_until timestamptz;


-- ------------------------------------------------------------------
-- C 검사 — DO 블록 하나 = 한 트랜잭션(틈 없음, 중간에 실패하면 전부 원래대로). 글자 수는 char_length(한글 한 글자 = 1).
--   기존 표(it_ai_auto_runs 등)의 검사는 하나도 안 건드림. 값 목록·한도를 바꾸면 이 블록을 고쳐 다시 실행 — 앱 상수(lib/aiSubscription/watchConfig.ts)와 같이.
-- ------------------------------------------------------------------
do $$
begin
  alter table public.it_ai_auto_watch drop constraint if exists it_ai_auto_watch_mode_values;
  alter table public.it_ai_auto_watch add constraint it_ai_auto_watch_mode_values
    check (mode in ('test', 'on'));

  alter table public.it_ai_auto_watch drop constraint if exists it_ai_auto_watch_outcome_values;
  alter table public.it_ai_auto_watch add constraint it_ai_auto_watch_outcome_values
    check (outcome in ('ok', 'alert', 'skipped'));

  -- 건너뛴 까닭 code: 소문자·밑줄 24자(예 day_off · auto_off)
  alter table public.it_ai_auto_watch drop constraint if exists it_ai_auto_watch_skip_reason_form;
  alter table public.it_ai_auto_watch add constraint it_ai_auto_watch_skip_reason_form
    check (skip_reason ~ '^[a-z_]{0,24}$');

  -- 건너뜀 ⇔ 까닭이 있음
  alter table public.it_ai_auto_watch drop constraint if exists it_ai_auto_watch_skip_pair;
  alter table public.it_ai_auto_watch add constraint it_ai_auto_watch_skip_pair
    check ((outcome = 'skipped') = (skip_reason <> ''));

  -- 알린 까닭: 우리 code 만 20개까지(블록 A it_ai_holds_reasons_form 과 같은 꼴 — 값 목록은 안 묶음: 이유를 더해도 SQL 이 필요 없게).
  --   null 원소는 '!' 로 바뀌어 거절
  alter table public.it_ai_auto_watch drop constraint if exists it_ai_auto_watch_reasons_form;
  alter table public.it_ai_auto_watch add constraint it_ai_auto_watch_reasons_form
    check (cardinality(reasons) <= 20
           and array_to_string(reasons, ',', '!') ~ '^([a-z][a-z0-9_]{0,39}(,[a-z][a-z0-9_]{0,39})*)?$');

  -- 알림 ⇔ 까닭 1개 이상(이상 없음·건너뜀은 빈 배열)
  alter table public.it_ai_auto_watch drop constraint if exists it_ai_auto_watch_reasons_pair;
  alter table public.it_ai_auto_watch add constraint it_ai_auto_watch_reasons_pair
    check ((outcome = 'alert') = (cardinality(reasons) >= 1));

  -- 알림 줄은 글 1~1,000자, 그 밖은 '' (case 로 순서를 정함 — 오류 대신 23514)
  alter table public.it_ai_auto_watch drop constraint if exists it_ai_auto_watch_message_shape;
  alter table public.it_ai_auto_watch add constraint it_ai_auto_watch_message_shape
    check (case when outcome = 'alert' then char_length(message) between 1 and 1000
                else message = '' end);

  -- 카톡 글에 '@' 금지 — 메일 주소가 여러 사람이 보는 카톡방에 새지 않게(설계 D10. 별명 칸도 블록 A 에서 '@' 금지)
  alter table public.it_ai_auto_watch drop constraint if exists it_ai_auto_watch_message_no_at;
  alter table public.it_ai_auto_watch add constraint it_ai_auto_watch_message_no_at
    check (strpos(message, '@') = 0);

  alter table public.it_ai_auto_watch drop constraint if exists it_ai_auto_watch_room_len;
  alter table public.it_ai_auto_watch add constraint it_ai_auto_watch_room_len
    check (char_length(room) <= 60);

  -- 카톡 칸(보냄·시도·오류 code)은 on + alert 줄에만 — 시험(test) 줄·이상 없음·건너뜀 줄은 늘 비움(시험 모드가 카톡방에 새지 않게)
  alter table public.it_ai_auto_watch drop constraint if exists it_ai_auto_watch_kakao_only_on_alert;
  alter table public.it_ai_auto_watch add constraint it_ai_auto_watch_kakao_only_on_alert
    check ((mode = 'on' and outcome = 'alert')
           or (sent_at is null and kakao_tried_at is null and kakao_error = ''));

  -- 우리 code 만(소문자·숫자·밑줄) — 카톡 글·방 이름·outbox 오류 글이 못 들어가게
  alter table public.it_ai_auto_watch drop constraint if exists it_ai_auto_watch_kakao_error_form;
  alter table public.it_ai_auto_watch add constraint it_ai_auto_watch_kakao_error_form
    check (kakao_error ~ '^[a-z0-9_]{0,40}$');

  alter table public.it_ai_auto_watch drop constraint if exists it_ai_auto_watch_kakao_confirmed_by_len;
  alter table public.it_ai_auto_watch add constraint it_ai_auto_watch_kakao_confirmed_by_len
    check (char_length(kakao_confirmed_by) <= 20);

  -- [확인함]은 보낸 줄에만
  alter table public.it_ai_auto_watch drop constraint if exists it_ai_auto_watch_confirm_has_sent;
  alter table public.it_ai_auto_watch add constraint it_ai_auto_watch_confirm_has_sent
    check (kakao_confirmed_at is null or sent_at is not null);
end
$$;

-- 색인은 기본 열쇠(day)로 충분 — 1년에 365줄, 최근 줄 = order by day desc limit 1.


-- C updated_at 자동 갱신 — 본문과 같은 함수(맨 앞 확인에서 내용이 같은지 봤음 — 이 블록은 함수를 다시 만들지 않음)
drop trigger if exists it_ai_auto_watch_set_updated_at on public.it_ai_auto_watch;
create trigger it_ai_auto_watch_set_updated_at
  before update on public.it_ai_auto_watch
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- C 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만(이 파일의 다른 표와 같은 방식).
--   진짜 삭제 없음 → service_role 도 전부 거둔 뒤 select·insert·update 만 다시 줌(delete·truncate 없음 — 자산기번 표와 같은 방식).
--   (Supabase 는 public 스키마의 새 표에 anon·authenticated·service_role 권한을 저절로 주므로 글자로 거둠.)
-- ------------------------------------------------------------------
alter table public.it_ai_auto_watch enable row level security;

revoke all on table public.it_ai_auto_watch from anon, authenticated, service_role;

grant select, insert, update on table public.it_ai_auto_watch to service_role;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on table  public.it_ai_auto_watch                    is 'AI 구독 결제 — 자동 받기 멈춤 점검 하루 한 줄(= 카톡 하루 한 통의 열쇠). 이상 없음·알림·건너뜀 + 보낸 글·카톡 차지·[확인함]. 진짜 삭제 없음. lib/aiSubscription/watchStore.ts 만 읽고 씀. 서버만';
comment on column public.it_ai_auto_watch.day                is '점검한 날(한국 날짜) — 기본 열쇠. 같은 날 두 번째 넣기는 23505 → 카톡 안 보냄';
comment on column public.it_ai_auto_watch.mode               is '그때 스위치 — test(판정·기록만, 카톡 칸 늘 비움) · on(카톡까지)';
comment on column public.it_ai_auto_watch.outcome            is 'ok 이상 없음 · alert 알림(reasons·message) · skipped 건너뜀(skip_reason)';
comment on column public.it_ai_auto_watch.skip_reason        is '건너뛴 까닭 code — day_off(주말·공휴일) · auto_off(자동 받기 꺼짐). skipped 일 때만';
comment on column public.it_ai_auto_watch.reasons            is '알린 까닭 code — no_run · failed · box_logged_out · box_missed · login_soon. alert 일 때만(쉬운 말은 글·화면이)';
comment on column public.it_ai_auto_watch.message            is '보낸(보낼) 카톡 글 그대로(1,000자) — 메일 주소(@)·금액·메일 제목·상품 이름·사람 이름 금지. 로그·응답에 싣지 말 것';
comment on column public.it_ai_auto_watch.room               is '그때 카톡 방 글자(IT 공지방 — lib/notice/config.ts NOTICE_IT_ROOM)';
comment on column public.it_ai_auto_watch.sent_at            is '카톡 차지 = 보냄(is null 조건부, on + alert 줄에만). 확실한 거절 + 내가 차지한 값일 때만 되돌림';
comment on column public.it_ai_auto_watch.kakao_error        is '우리 code 만(소문자·숫자·밑줄 40자) — in_flight · uncertain_* · rejected_* · revert_failed. 카톡 글·outbox 오류 글 금지';
comment on column public.it_ai_auto_watch.kakao_confirmed_at is '"갔는지 모름"을 사람이 카톡방을 보고 [확인함] — sent_at 이 있어야(검사)';
comment on column public.it_ai_auto_watch.kakao_confirmed_by is '[확인함] 누른 사람(20자) — 본인 확인 아님, 권한 판단에 쓰지 말 것';

comment on column public.it_ai_auto_runs.session_until       is '어사이드 브라우저의 IT 웹앱 로그인이 끝나는 때(전용 화면에서 넣을 때 앱이 적음) — "로그인 곧 끝남" 예고의 근거. null = 모름';


-- ------------------------------------------------------------------
-- C-③ 깨움 일 — it-ai-auto-watch: 매일 UTC 01:40·02:40(= 한국 10:40·11:40). pg_cron 시각은 UTC(맨 앞 확인 (라)).
--   어사이드 루틴이 10:00 에 시작해 보통 3~7분 — 40분 여유. 10:40 에 도는 중이면 앱이 줄 없이 끝내고 11:40 이 다시 봄,
--   10:40 호출이 배포·순간 장애로 실패해도 11:40 이 메움. 둘 다 같은 날 열쇠라 카톡은 하루 최대 한 통.
--   점검일(평일·공휴일 아님)인지는 앱이 판단(lib/notice/duty.ts DUTY_HOLIDAYS) — 여기선 매일 두 번 부르기만.
--   주소·비밀값은 공지 예약(44번)이 쓰는 Vault 값 두 개를 **그대로**(새로 넣을 것 없음). 일 글자엔 Vault **이름**만.
--   timeout 60초 = 앱 라우트 최대 시간(maxDuration 60). 응답은 읽지 않음(pg_net 이 몇 시간 뒤 스스로 지움).
--   이름이 'it-' 로 시작 → 44번의 it-cron-history-cleanup 이 7일 넘은 실행 기록을 저절로 지움.
--   같은 이름으로 다시 실행하면 그 일을 고쳐 씀(두 개로 안 늘어남). 다른 예약(it-notice-dispatch · it-cron-history-cleanup ·
--   it-ops-report-draft · Vercel 네이버 동기화)과 이름·주소가 달라 겹치지 않음.
-- ------------------------------------------------------------------
select cron.schedule(
  'it-ai-auto-watch',
  '40 1,2 * * *',
  $job$
  select net.http_get(
           url := (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'it_notice_cron_base')
                  || '/api/cron/ai-auto-watch',
           headers := jsonb_build_object(
                        'Authorization',
                        'Bearer ' || (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'it_notice_cron_secret')),
           timeout_milliseconds := 60000);
  $job$
);

notify pgrst, 'reload schema';


-- ------------------------------------------------------------------
-- C 확인(읽기만 — 사람이 보는 표, 표 안의 줄·Vault 값은 안 읽음). 세 줄 다 아래처럼 나오면 끝:
--   표 it_ai_auto_watch        → '있음 · RLS 켬 · 정책 0 · 서버 권한 INSERT, SELECT, UPDATE'(DELETE 없음)
--   칸 it_ai_auto_runs.session_until → '있음'
--   일 it-ai-auto-watch        → '40 1,2 * * * · 켜짐'
-- ------------------------------------------------------------------
select '표' as "무엇",
       'it_ai_auto_watch' as "이름",
       coalesce((select '있음 · RLS ' || case when c.relrowsecurity then '켬' else '꺼짐(팀장에게)' end
                        || ' · 정책 ' || (select count(*) from pg_policy p where p.polrelid = c.oid)
                        || ' · 서버 권한 ' || coalesce((select string_agg(e.privilege_type, ', ' order by e.privilege_type)
                                                       from aclexplode(c.relacl) e
                                                       join pg_roles ro on ro.oid = e.grantee
                                                      where ro.rolname = 'service_role'), '없음')
                   from pg_class c
                  where c.oid = to_regclass('public.it_ai_auto_watch')), '없음') as "상태"
union all
select '칸', 'it_ai_auto_runs.session_until',
       case when exists (select 1 from pg_attribute a
                          where a.attrelid = to_regclass('public.it_ai_auto_runs') and a.attname = 'session_until'
                            and a.attnum > 0 and not a.attisdropped) then '있음' else '없음' end
union all
select '일', 'it-ai-auto-watch',
       coalesce((select j.schedule || case when j.active then ' · 켜짐' else ' · 꺼짐' end
                   from cron.job j where j.jobname = 'it-ai-auto-watch'), '없음');


-- ------------------------------------------------------------------
-- 끄기·되돌리기 — **실행 금지: 예시입니다.** 필요할 때 팀장이 확인하고(지우는 것은 sql-review 를 거쳐) 그 줄만.
--   보통은 앱 스위치(lib/aiSubscription/watchConfig.ts AI_WATCH_MODE = 'off' 커밋)로 충분합니다 — 깨움이 와도 DB 를 안 읽음.
--   (가) 잠시 멈추기(일은 남김 — 다시 켜기는 active := true):
--     select cron.alter_job((select jobid from cron.job where jobname = 'it-ai-auto-watch'), active := false);
--   (나) 일 지우기(깨움이 완전히 멈춤 — 다시 켜려면 C-③ 을 다시 Run):
--     select cron.unschedule('it-ai-auto-watch');
--   (다) 표·칸까지 지우기 — 앱을 멈춤 알림 전 판으로 되돌리고 (나)를 먼저 한 뒤에만.
--     !! 지우면 날마다의 점검 기록(언제 무엇을 알렸나·보낸 글·[확인함])이 영구히 사라지고, 칸을 지우면 로그인 끝 예고가 다음 실행까지 멈춤.
--        영수증·실행 기록 줄은 영향 없음(칸 하나만 빠짐). !!
--     drop table if exists public.it_ai_auto_watch;
--     alter table public.it_ai_auto_runs drop column if exists session_until;
--     notify pgrst, 'reload schema';
--   Vault 값·확장(pg_cron·pg_net)은 공지 예약도 쓰므로 건드리지 않습니다.
--
-- 잘 돌았는지 볼 때(읽기만 — 예시, 필요할 때만. 카톡 글(message)은 별명이 들어 있어 안 뽑음):
--   최근 점검:
--     select day, mode, outcome, skip_reason, reasons, sent_at, kakao_error, kakao_confirmed_at from public.it_ai_auto_watch order by day desc limit 7;
--   최근 깨움 실행 기록:
--     select j.jobname, d.status, d.start_time from cron.job_run_details d join cron.job j using (jobid)
--      where j.jobname = 'it-ai-auto-watch' order by d.start_time desc limit 6;
--   최근 앱 응답 번호(200 = 됨 · 401 = Vault 비밀값이 Vercel CRON_SECRET 과 다름 · 503 = Vercel 에 CRON_SECRET 없음·표 없음 · 404 = 코드 배포 전/주소 틀림):
--     select id, status_code, timed_out, created from net._http_response order by created desc limit 10;
-- ------------------------------------------------------------------


-- ==================================================================
-- 블록 D (2026-12-30) — 새 결제 카톡 보고: 보고 기록 표
--
-- ※ 위 본문(순서표 48번)을 이미 실행한 DB 는 **이 블록만** 복사해서 SQL Editor 에서 한 번 실행하세요
--   (New query 에 붙여넣고 Run — "-- 블록 D (2026-12-30)" 줄부터 파일 끝까지). 순서표 75번.
--   파일 전체를 다시 실행해도 결과는 같습니다(본문·블록 A·B·C 도 두 번 실행 안전) — 그래도 이 블록만이 빠르고 덜 헷갈립니다.
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다.
--    그룹웨어·영업웹·CS 앱·카톡 메신저·카드 결의서 화면 쪽 Supabase 에서 실행하지 마세요. !!
--
-- 사용자 요청(12-30): AI 구독 결제에 새 데이터가 들어오면 사람이 안 해도 TFT 카톡방에 저절로 알림. 답: 금액 보여도 됨 ·
--   멈춤 알림(74번)은 IT 공지방 그대로, 새 결제 보고만 TFT 방.
--   설계: docs/tasks/2026-12-30-ai-new-payment-kakao.md (§0 N1~N12 — 특히 N4 하루 한 통 · N8 스위치 · N9 이 표).
--
-- 무엇을 위한 블록인가(쉬운 말):
--   평일 10:40(놓치면 11:40) — 74번이 만든 깨움(it-ai-auto-watch)이 멈춤 점검을 한 **뒤에** — 지난 보고 뒤로 새로 들어온
--   영수증(it_ai_receipts.created_at 기준 — 결제일 아님)을 모아 TFT 방에 카톡 한 통을 보냅니다. 새 영수증이 0건이면 안 보냄(줄도 안 만듦).
--   이 블록이 만드는 것 하나:
--     D-① it_ai_report_sends   보고한 날(한국) 하루 = 한 줄. **하루 한 줄 = 카톡 하루 한 통의 열쇠**(10:40·11:40 두 번 깨워도 한 통).
--                               몇 건 · 다룬 구간(since_at, until_at] · 보낸(보낼) 글 · 방 · 카톡 차지 · [확인함]. 진짜 삭제 없음.
--                               **다음 보고는 가장 늦은 줄의 until_at 부터** — 그래서 한 영수증이 두 번 보고되거나 빠지지 않음.
--   **새 cron 일 없음** — 74번 it-ai-auto-watch 깨움을 같이 씀(새로 넣을 Vault 값도 없음).
--   데이터를 바꾸는 문장 없음(insert·update·delete 없음). 기존 표·기존 칸·기존 검사는 한 글자도 안 바꿉니다(영수증 표는 읽기만 — 칸 0 더함).
--
-- 실행 전에도 앱이 도나요: 네.
--   · 지금 돌고 있는 앱은 이 표를 모릅니다 — 먼저 실행해도 그대로입니다.
--   · 새 결제 보고 판이 이 블록보다 먼저 배포되면: 깨움 안의 ②단계(새 결제 보고)만 no_table(표 없음 판정 42P01/PGRST205 만)로 끝나고,
--     ①단계(멈춤 점검 — 74번)는 그대로 돕니다(설계 N11 — 서로 예외를 안 넘김).
--
-- 먼저 있어야 하는 것(없으면 맨 앞 확인에서 쉬운 말로 멈춤 — 아무것도 바꾸기 전에):
--   · 48번(본문) — 영수증 표 it_ai_receipts(보고가 읽는 표 · 엉뚱한 Supabase 에서 실행하는 것도 이것으로 막음) · updated_at 함수.
--   · 74번(블록 C — 깨움 일)은 이 표를 만드는 데는 안 기댐(확인 안 함). 다만 74번이 없으면 표만 생기고 아무도 부르지 않습니다(이미 ✅ 12-30).
--
-- 여러 번 실행해도 안전합니다: create table 은 if not exists, 검사·트리거는 같은 이름으로 지우고 바로 다시 만듦
--   (검사는 DO 블록 하나 = 한 트랜잭션 — 틈 없음, 중간에 실패하면 그 블록 전부 원래대로).
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: drop constraint if exists · drop trigger if exists 줄과
--   아래 되돌리기 예시 글자 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
--   맨 앞 확인에서 **아무것도 바꾸기 전에** 멈추는 경우: 48번이 없음 · updated_at 함수가 없거나 내용이 다름 ·
--   새 표 이름이 표가 아닌 것(뷰 등)으로 있음 · 새 표가 이미 다른 모양으로 있음 · 열쇠·검사 이름이 다른 것에 쓰여 있음.
--
-- 보안: 이 파일의 다른 표와 같은 모델 — **RLS 켜고 정책 없음** + anon·authenticated 권한 회수 → 서버(관리자 키, service_role)로만.
--   service_role 에도 **select·insert·update 만** 적습니다 — 진짜 삭제 없음(보고 기록은 지우지 않음. 하루 한 줄이라 1년에 많아야 365줄).
--   (Supabase 관리 화면 Table Editor 에서는 사람이 지울 수 있습니다 — 그러지 마세요. 가장 늦은 줄을 지우면 그 줄이 다룬 영수증이
--    다음 보고에 **한 번 더** 나갑니다.)
--   **카톡 글(message)에 '@' 가 들어가면 DB 가 거절**(검사) — 메일 주소가 여러 사람이 보는 카톡방에 새지 않게(74번과 같은 결, 설계 N7).
--   글에 들어가는 것 = 서비스 사전 이름·종류·결제일(MM-DD)·금액·이번 달 합계·앱 주소뿐 — 메일 주소·메일 제목·보낸 곳·카드 끝 4자리·
--   영수증 번호·메모·사람 이름·어사이드가 적은 원문(vendor_text·product) 없음(설계 N7 — 앱이 지킴, DB 는 '@' 만 막음).
--   앱 로그엔 code·숫자·ms 만. Supabase 오류의 details("Failing row contains (…)")에는 줄 값(카톡 글·금액 포함)이 통째로 들어 있음 — 로그·응답엔 code 만.
--   번호 시퀀스 없음(열쇠 = 날짜).
--
-- 앱이 지킬 약속(이 블록이 막지 못하는 코드 쪽 — 새 표 읽고 쓰기는 lib/aiSubscription/watchStore.ts 한 곳):
--   · 보고 줄 넣기 = insert(day = 오늘 한국 날짜). **23505(같은 날 줄이 이미 있음) = 다른 깨움이 맡음** → 그 줄의 글·구간은 덮지 않음.
--     11:40 은 그 줄이 아직 차지 안 됐을 때(mode 'on' · sent_at null · kakao_error '')만 차지를 시도(멈춤 알림 C2 와 같은 결).
--     upsert·update 로 그날 줄의 구간·글·건수를 덮어쓰지 말 것(덮으면 하루 한 통·구간 이어짐이 깨짐).
--   · 새 영수증이 0건이면 **줄을 넣지 않음**(until_at 이 안 움직여 다음 보고가 같은 구간부터 다시 봄 — 설계 N3).
--   · 다음 구간 시작(since_at) = 가장 늦은 줄(order by day desc limit 1)의 until_at, 줄이 하나도 없으면 그날 한국 00:00.
--     읽기 = created_at > since_at and created_at <= until_at (구간 (since, until] — 경계 영수증이 두 번 안 나가게) · state 가 void 아님.
--     until_at = 깨운 시각 − 5분(watchConfig.ts AI_REPORT_GRACE_MIN — 설계 N13·R7), 줄을 만들 때 한 번 정하고 안 바꿈.
--     created_at 은 넣은 트랜잭션의 시작 시각이라, 읽는 순간 아직 커밋되지 않은 줄이 이미 지나간 구간에 떨어지면 영영 빠짐 → 5분 여유(그 안의 것은 다음 보고로).
--   · 기본값을 **일부러 안 둔** 칸(빼먹으면 23502): day · mode · receipt_count · since_at · until_at · message · room.
--     글자 칸(kakao_error·kakao_confirmed_by)에 null 을 보내면 23502 → ''.
--   · 칸끼리 짝(검사 — 어기면 23514):
--       receipt_count 1~500 · until_at > since_at · message 1~1,000자(그리고 '@' 없음) · room 1~60자
--       카톡 칸(sent_at · kakao_tried_at · kakao_error · kakao_confirmed_at · kakao_confirmed_by)은 **mode 'on' 줄에만** — 시험(test) 줄은 늘 비움
--       [확인함](kakao_confirmed_at)은 sent_at 이 있는 줄에만 · 확인한 사람 이름(kakao_confirmed_by)은 kakao_confirmed_at 이 있을 때만
--       (이름 없이 [확인함]은 됨 — 74번 confirmAiWatch 가 이름 빈칸('')을 허용하므로 같게 둠)
--       kakao_error 는 우리 code 만(소문자·숫자·밑줄 40자 — watchStore safeCode 와 같은 길이)
--   · 카톡 한 길 = deliverAiReportKakao(watchStore.ts — deliverAiWatchKakao 와 같은 규칙):
--       차지 = update … set sent_at = now(), kakao_tried_at = now(), kakao_error = 'in_flight'
--              where day = 그날 and sent_at is null and mode = 'on' and kakao_error = '' and room = 지금 방 글자   → 1줄 = 내가 보냄 / 0줄 = 이미 보냄
--       → outbox 1번 → 확실한 거절(408 뺀 4xx·키 없음)만 **내가 차지한 값일 때** sent_at 을 되돌림 · 시간 초과·끊김·5xx 는 '모름'(uncertain_*)
--       · 자동 재시도 0 · 다시 보내기는 저장된 message 그대로.
--   · [확인함] = update … set kakao_error = '', kakao_confirmed_at = now(), kakao_confirmed_by = 이름(20자, 빈칸 가능)
--              where day = 그날 and mode = 'on' and sent_at is not null and updated_at = 화면이 본 값(DB 문자열 그대로).
--   · message 는 넣기 전에 앱이 '@'·1,000자를 먼저 봄(DB 거절은 마지막 울타리 — 거절되면 그날 보고가 안 남음).
--   · 새 표에 delete 를 쓰는 코드를 만들지 말 것(권한도 없음 — 42501).
--
-- 되돌리기(롤백) — 이 블록 맨 끝의 **실행 금지 예시**를 보세요. 보통은 앱 스위치(watchConfig.ts AI_REPORT_MODE = 'off' 한 줄 커밋)로 충분합니다
--   (②단계가 표를 안 읽음 — 깨움·멈춤 점검은 그대로).
-- ==================================================================


-- ------------------------------------------------------------------
-- D 먼저 확인 — 아무것도 바꾸기 전에(쉬운 말로 멈춤, 읽기만 — 표 안의 줄은 안 읽음)
--   (가) 48번: 영수증 표(it_ai_receipts)가 표로 있나
--   (나) updated_at 함수가 있고 다른 파일들과 같은 내용인가(새 표 트리거가 씀 — 이 블록은 함수를 다시 만들지 않음)
--   (다) 새 표 이름이 표가 아닌 것(뷰 등)으로 있나 · 새 표가 이미 있으면 칸 모양(종류·not null·기본값 있음/없음)·기본 열쇠(day)
--   (라) 열쇠 이름이 다른 것에 쓰였나 · 아래에서 "지우고 다시 만들" 검사 이름이 검사 아닌 것에 쓰였나
--   처음 실행이면 (다)의 "이미 있으면"은 건너뜀. 다시 실행이면 이 블록이 만든 모양이라 늘 통과(나중 블록이 칸을 더해도 통과).
-- ------------------------------------------------------------------
do $$
declare
  bad     text;
  rk      "char";
  fn_ret  oid;
  fn_lang text;
  fn_src  text;
begin
  -- (가) 48번 — 영수증 표
  rk := null;
  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_ai_receipts');
  if rk is null or rk not in ('r', 'p') then
    raise exception 'AI 구독 결제 영수증 표(it_ai_receipts)가 아직 없어요 — 이 파일 본문(순서표 48번)을 먼저 실행한 뒤 블록 D 를 실행해 주세요(IT 웹앱 Supabase 가 맞는지도 확인). 아무것도 바꾸지 않았어요.';
  end if;

  -- (나) updated_at 함수
  select p.prorettype, l.lanname, p.prosrc
    into fn_ret, fn_lang, fn_src
    from pg_proc p
    join pg_language l on l.oid = p.prolang
   where p.oid = to_regprocedure('public.set_updated_at()');

  if fn_src is null then
    raise exception 'updated_at 함수(public.set_updated_at)가 없어요 — 이 파일 본문(순서표 48번)을 먼저 실행한 뒤 블록 D 를 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;
  if fn_ret <> 'trigger'::regtype
     or fn_lang <> 'plpgsql'
     or regexp_replace(lower(fn_src), '\s', '', 'g') <> 'beginnew.updated_at=now();returnnew;end;' then
    raise exception 'updated_at 함수(public.set_updated_at)가 다른 파일들과 다른 내용으로 바뀌어 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (다) 새 표 — 같은 이름이 표가 아닌 것으로 · 이미 있으면 모양
  rk := null;
  select c.relkind into rk from pg_class c where c.oid = to_regclass('public.it_ai_report_sends');
  if rk is not null and rk not in ('r', 'p') then
    raise exception 'it_ai_report_sends 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  if rk is not null then
    bad := null;
    select string_agg(
             w.col || coalesce(
               ' (지금: ' || format_type(a.atttypid, a.atttypmod)
                 || case when a.attnotnull then ' not null' else '' end
                 || case when a.atthasdef then ' default' else '' end || ')',
               ' (칸 없음)'),
             ', ' order by w.ord)
      into bad
      from (values
        ( 1, 'day',                'date',                     true,  false),
        ( 2, 'mode',               'text',                     true,  false),
        ( 3, 'receipt_count',      'integer',                  true,  false),
        ( 4, 'since_at',           'timestamp with time zone', true,  false),
        ( 5, 'until_at',           'timestamp with time zone', true,  false),
        ( 6, 'message',            'text',                     true,  false),
        ( 7, 'room',               'text',                     true,  false),
        ( 8, 'sent_at',            'timestamp with time zone', false, false),
        ( 9, 'kakao_tried_at',     'timestamp with time zone', false, false),
        (10, 'kakao_error',        'text',                     true,  true ),
        (11, 'kakao_confirmed_at', 'timestamp with time zone', false, false),
        (12, 'kakao_confirmed_by', 'text',                     true,  true ),
        (13, 'created_at',         'timestamp with time zone', true,  true ),
        (14, 'updated_at',         'timestamp with time zone', true,  true )
      ) as w(ord, col, typ, nn, def)
      left join pg_attribute a
        on a.attrelid = to_regclass('public.it_ai_report_sends')
       and a.attname = w.col
       and a.attnum > 0
       and not a.attisdropped
     where a.attname is null
        or format_type(a.atttypid, a.atttypmod) <> w.typ
        or a.attnotnull <> w.nn
        or a.atthasdef  <> w.def;

    if bad is not null then
      raise exception '새 결제 보고 기록 표(it_ai_report_sends)가 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    -- 기본 열쇠 = day(하루 한 줄 — "카톡 하루 한 통"이 이것에 기댐)
    if not exists (
         select 1 from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'day' and a.attnum > 0 and not a.attisdropped
          where c.conrelid = to_regclass('public.it_ai_report_sends') and c.contype = 'p'
            and c.conname = 'it_ai_report_sends_pkey' and c.conkey = array[a.attnum]) then
      raise exception '새 결제 보고 기록 표(it_ai_report_sends)에 기본 열쇠(day)가 없거나 모양이 달라요 — 하루 한 통을 못 지켜요. 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;

  -- (라-1) 열쇠 이름: 있으면 그 표의 색인이어야 함(표가 없는데 이 이름이 있으면 다른 것)
  if to_regclass('public.it_ai_report_sends_pkey') is not null
     and not exists (select 1 from pg_index i
                      where i.indexrelid = to_regclass('public.it_ai_report_sends_pkey')
                        and i.indrelid   = to_regclass('public.it_ai_report_sends')) then
    raise exception 'it_ai_report_sends_pkey 라는 이름이 이미 다른 것에 쓰여 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
  end if;

  -- (라-2) 검사 이름이 검사 아닌 종류로 쓰였으면 멈춤(아래 drop constraint if exists 가 그것을 지우지 않게)
  bad := null;
  select string_agg(k.conname, ', ' order by k.conname)
    into bad
    from pg_constraint k
   where k.conrelid = to_regclass('public.it_ai_report_sends')
     and k.contype <> 'c'
     and k.conname in (
       'it_ai_report_sends_mode_values',
       'it_ai_report_sends_count_range',
       'it_ai_report_sends_window_order',
       'it_ai_report_sends_message_len',
       'it_ai_report_sends_message_no_at',
       'it_ai_report_sends_room_len',
       'it_ai_report_sends_kakao_only_on',
       'it_ai_report_sends_kakao_error_form',
       'it_ai_report_sends_kakao_confirmed_by_len',
       'it_ai_report_sends_confirm_has_sent',
       'it_ai_report_sends_confirm_by_needs_at');

  if bad is not null then
    raise exception '새 결제 보고 기록 표에 검사 이름과 같은 이름의 다른 제약(열쇠·연결 등)이 있어요 — %: 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
  end if;
end
$$;


-- ------------------------------------------------------------------
-- D-① 보고 기록 — 보고한 날(한국) 하루 = 한 줄. **하루 한 줄 = 카톡 하루 한 통의 열쇠**(10:40·11:40 두 번 깨워도 둘째는 23505).
--    새 영수증이 0건이면 줄을 안 넣음(until_at 이 안 움직임). 진짜 삭제 없음(service_role 에 지우기 권한 없음).
-- ------------------------------------------------------------------
create table if not exists public.it_ai_report_sends (
  day                 date not null
                      constraint it_ai_report_sends_pkey primary key,  -- 보고한 날(한국 날짜). 기본값 없음 — 앱이 오늘(한국)을 넣음
  mode                text not null,                      -- 그때 스위치 AI_REPORT_MODE: test(판정·"보냈을 글"만 — 카톡 안 감) · on(카톡까지). 기본값 없음
  receipt_count       integer not null,                   -- 이번 보고에 든 새 영수증 수(1~500 — 0건이면 줄을 안 만듦). 기본값 없음
  since_at            timestamptz not null,               -- 이번 보고가 다룬 구간 시작(이 시각은 안 듦) = 지난 줄의 until_at, 첫 보고는 그날 한국 00:00. 기본값 없음
  until_at            timestamptz not null,               -- 구간 끝(이 시각까지 듦) — 다음 보고는 여기부터. 영수증 created_at 기준. 기본값 없음
  message             text not null,                      -- 보낸(보낼) 카톡 글 그대로(1~1,000자, '@' 금지 — 메일 주소 막기). 시험이면 "보냈을 글". 기본값 없음
  room                text not null,                      -- 그때 카톡 방 글자(1~60자 — 상수를 나중에 바꿔도 어디로 갔는지 남음). 기본값 없음
  sent_at             timestamptz,                        -- 카톡 차지 = 보냄(sent_at is null 조건부). on 줄에만. 차지 뒤 다시 안 씀
  kakao_tried_at      timestamptz,                        -- 마지막으로 outbox 에 넣으려 한 때(on 줄에만)
  kakao_error         text not null default '',           -- '' | in_flight · uncertain_timeout · uncertain_disconnected · uncertain_http_5xx · uncertain_unknown ·
                                                          --   rejected_no_key · rejected_http_4xx · revert_failed (소문자·숫자·밑줄 40자 — 쉬운 말은 화면이 코드로)
  kakao_confirmed_at  timestamptz,                        -- "갔는지 모름"을 사람이 카톡방을 보고 [확인함](sent_at 이 있어야 — 검사)
  kakao_confirmed_by  text not null default '',           -- [확인함] 누른 사람(20자 — 본인 확인 아님, 빈칸 가능)
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()  -- 트리거가 모든 update 에서 갱신([확인함] 동시 수정 확인용 — DB 문자열 그대로 비교)
);


-- ------------------------------------------------------------------
-- D 검사 — DO 블록 하나 = 한 트랜잭션(틈 없음, 중간에 실패하면 전부 원래대로). 글자 수는 char_length(한글 한 글자 = 1).
--   기존 표(it_ai_receipts·it_ai_auto_watch 등)의 검사는 하나도 안 건드림. 값 목록·한도를 바꾸면 이 블록을 고쳐 다시 실행 — 앱 상수(lib/aiSubscription/watchConfig.ts)와 같이.
-- ------------------------------------------------------------------
do $$
begin
  alter table public.it_ai_report_sends drop constraint if exists it_ai_report_sends_mode_values;
  alter table public.it_ai_report_sends add constraint it_ai_report_sends_mode_values
    check (mode in ('test', 'on'));

  -- 0건이면 줄을 안 만듦 → 1 이상. 위는 한 번에 넉넉히 500(하루에 그만큼 들어올 일은 없음 — 숫자가 터무니없으면 거절)
  alter table public.it_ai_report_sends drop constraint if exists it_ai_report_sends_count_range;
  alter table public.it_ai_report_sends add constraint it_ai_report_sends_count_range
    check (receipt_count between 1 and 500);

  -- 구간 (since_at, until_at] — 끝이 시작보다 뒤(같거나 거꾸로면 빈 구간·뒤집힌 구간)
  alter table public.it_ai_report_sends drop constraint if exists it_ai_report_sends_window_order;
  alter table public.it_ai_report_sends add constraint it_ai_report_sends_window_order
    check (until_at > since_at);

  alter table public.it_ai_report_sends drop constraint if exists it_ai_report_sends_message_len;
  alter table public.it_ai_report_sends add constraint it_ai_report_sends_message_len
    check (char_length(message) between 1 and 1000);

  -- 카톡 글에 '@' 금지 — 메일 주소가 여러 사람이 보는 카톡방에 새지 않게(74번 it_ai_auto_watch_message_no_at 과 같은 결, 설계 N7)
  alter table public.it_ai_report_sends drop constraint if exists it_ai_report_sends_message_no_at;
  alter table public.it_ai_report_sends add constraint it_ai_report_sends_message_no_at
    check (strpos(message, '@') = 0);

  alter table public.it_ai_report_sends drop constraint if exists it_ai_report_sends_room_len;
  alter table public.it_ai_report_sends add constraint it_ai_report_sends_room_len
    check (char_length(room) between 1 and 60);

  -- 카톡 칸(보냄·시도·오류 code·[확인함])은 on 줄에만 — 시험(test) 줄은 늘 비움(시험 모드가 카톡방에 새지 않게. 74번 kakao_only_on_alert 와 같은 결)
  alter table public.it_ai_report_sends drop constraint if exists it_ai_report_sends_kakao_only_on;
  alter table public.it_ai_report_sends add constraint it_ai_report_sends_kakao_only_on
    check (mode = 'on'
           or (sent_at is null and kakao_tried_at is null and kakao_error = ''
               and kakao_confirmed_at is null and kakao_confirmed_by = ''));

  -- 우리 code 만(소문자·숫자·밑줄 40자 — watchStore safeCode 와 같은 길이) — 카톡 글·방 이름·outbox 오류 글이 못 들어가게
  alter table public.it_ai_report_sends drop constraint if exists it_ai_report_sends_kakao_error_form;
  alter table public.it_ai_report_sends add constraint it_ai_report_sends_kakao_error_form
    check (kakao_error ~ '^[a-z0-9_]{0,40}$');

  alter table public.it_ai_report_sends drop constraint if exists it_ai_report_sends_kakao_confirmed_by_len;
  alter table public.it_ai_report_sends add constraint it_ai_report_sends_kakao_confirmed_by_len
    check (char_length(kakao_confirmed_by) <= 20);

  -- [확인함]은 보낸 줄에만
  alter table public.it_ai_report_sends drop constraint if exists it_ai_report_sends_confirm_has_sent;
  alter table public.it_ai_report_sends add constraint it_ai_report_sends_confirm_has_sent
    check (kakao_confirmed_at is null or sent_at is not null);

  -- 확인한 사람 이름은 [확인함] 시각이 있을 때만(이름만 남은 줄 금지). 거꾸로(시각만 · 이름 '')는 허용 — 74번 [확인함]이 빈 이름을 받으므로 같게
  alter table public.it_ai_report_sends drop constraint if exists it_ai_report_sends_confirm_by_needs_at;
  alter table public.it_ai_report_sends add constraint it_ai_report_sends_confirm_by_needs_at
    check (kakao_confirmed_by = '' or kakao_confirmed_at is not null);
end
$$;

-- 색인은 기본 열쇠(day)로 충분 — 1년에 많아야 365줄, 가장 늦은 줄 = order by day desc limit 1.


-- D updated_at 자동 갱신 — 본문과 같은 함수(맨 앞 확인에서 내용이 같은지 봤음 — 이 블록은 함수를 다시 만들지 않음)
drop trigger if exists it_ai_report_sends_set_updated_at on public.it_ai_report_sends;
create trigger it_ai_report_sends_set_updated_at
  before update on public.it_ai_report_sends
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- D 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만(이 파일의 다른 표와 같은 방식).
--   진짜 삭제 없음 → service_role 도 전부 거둔 뒤 select·insert·update 만 다시 줌(delete·truncate 없음 — 74번 점검 기록 표와 같은 방식).
--   (Supabase 는 public 스키마의 새 표에 anon·authenticated·service_role 권한을 저절로 주므로 글자로 거둠.)
-- ------------------------------------------------------------------
alter table public.it_ai_report_sends enable row level security;

revoke all on table public.it_ai_report_sends from anon, authenticated, service_role;

grant select, insert, update on table public.it_ai_report_sends to service_role;


-- 표·칸 설명(Supabase Table Editor 에 보임)
comment on table  public.it_ai_report_sends                    is 'AI 구독 결제 — 새 결제 카톡 보고 하루 한 줄(= 카톡 하루 한 통의 열쇠). 몇 건·다룬 구간(since, until]·보낸 글·방·카톡 차지·[확인함]. 다음 보고는 가장 늦은 줄의 until_at 부터. 진짜 삭제 없음. lib/aiSubscription/watchStore.ts 만 읽고 씀. 서버만';
comment on column public.it_ai_report_sends.day                is '보고한 날(한국 날짜) — 기본 열쇠. 같은 날 두 번째 넣기는 23505 → 그 줄 글·구간은 안 덮음';
comment on column public.it_ai_report_sends.mode               is '그때 스위치 — test(판정·"보냈을 글"만, 카톡 칸 늘 비움) · on(카톡까지)';
comment on column public.it_ai_report_sends.receipt_count      is '이번 보고에 든 새 영수증 수(1~500). 0건이면 줄을 안 만듦';
comment on column public.it_ai_report_sends.since_at           is '다룬 구간 시작(이 시각은 안 듦) — 지난 줄의 until_at, 첫 보고는 그날 한국 00:00. it_ai_receipts.created_at 기준';
comment on column public.it_ai_report_sends.until_at           is '다룬 구간 끝(이 시각까지 듦) — 다음 보고의 since_at. 영수증을 읽기 전에 앱이 정함';
comment on column public.it_ai_report_sends.message            is '보낸(보낼) 카톡 글 그대로(1,000자) — 메일 주소(@)·메일 제목·카드·영수증 번호·사람 이름 금지(금액은 사용자 허락). 로그·응답에 싣지 말 것';
comment on column public.it_ai_report_sends.room               is '그때 카톡 방 글자(lib/aiSubscription/watchConfig.ts AI_REPORT_ROOM)';
comment on column public.it_ai_report_sends.sent_at            is '카톡 차지 = 보냄(is null 조건부, on 줄에만). 확실한 거절 + 내가 차지한 값일 때만 되돌림';
comment on column public.it_ai_report_sends.kakao_error        is '우리 code 만(소문자·숫자·밑줄 40자) — in_flight · uncertain_* · rejected_* · revert_failed. 카톡 글·outbox 오류 글 금지';
comment on column public.it_ai_report_sends.kakao_confirmed_at is '"갔는지 모름"을 사람이 카톡방을 보고 [확인함] — sent_at 이 있어야(검사)';
comment on column public.it_ai_report_sends.kakao_confirmed_by is '[확인함] 누른 사람(20자, 빈칸 가능) — 본인 확인 아님, 권한 판단에 쓰지 말 것';

notify pgrst, 'reload schema';


-- ------------------------------------------------------------------
-- D 확인(읽기만 — 사람이 보는 표, 표 안의 줄은 안 읽음). 세 줄 다 아래처럼 나오면 끝:
--   표 it_ai_report_sends → '있음 · RLS 켬 · 정책 0 · 서버 권한 INSERT, SELECT, UPDATE'(DELETE 없음)
--   검사                   → '11개'
--   트리거                 → '있음'
-- ------------------------------------------------------------------
select '표' as "무엇",
       'it_ai_report_sends' as "이름",
       coalesce((select '있음 · RLS ' || case when c.relrowsecurity then '켬' else '꺼짐(팀장에게)' end
                        || ' · 정책 ' || (select count(*) from pg_policy p where p.polrelid = c.oid)
                        || ' · 서버 권한 ' || coalesce((select string_agg(e.privilege_type, ', ' order by e.privilege_type)
                                                       from aclexplode(c.relacl) e
                                                       join pg_roles ro on ro.oid = e.grantee
                                                      where ro.rolname = 'service_role'), '없음')
                   from pg_class c
                  where c.oid = to_regclass('public.it_ai_report_sends')), '없음') as "상태"
union all
select '검사', 'it_ai_report_sends_*',
       (select count(*) from pg_constraint k
         where k.conrelid = to_regclass('public.it_ai_report_sends') and k.contype = 'c') || '개'
union all
select '트리거', 'it_ai_report_sends_set_updated_at',
       case when exists (select 1 from pg_trigger g
                          where g.tgrelid = to_regclass('public.it_ai_report_sends')
                            and g.tgname = 'it_ai_report_sends_set_updated_at' and not g.tgisinternal) then '있음' else '없음' end;


-- ------------------------------------------------------------------
-- 끄기·되돌리기 — **실행 금지: 예시입니다.** 필요할 때 팀장이 확인하고(지우는 것은 sql-review 를 거쳐) 그 줄만.
--   보통은 앱 스위치(lib/aiSubscription/watchConfig.ts AI_REPORT_MODE = 'off' 커밋)로 충분합니다 — ②단계가 표를 안 읽음(깨움·멈춤 점검은 그대로).
--   표 지우기 — 앱을 새 결제 보고 전 판으로 되돌린 뒤에만:
--     !! 지우면 날마다의 보고 기록(언제 몇 건·다룬 구간·보낸 글·[확인함])이 영구히 사라지고, 다시 만들면 첫 보고가 그날 한국 00:00 부터라
--        지운 때까지 보고 안 된 영수증은 카톡으로 안 나갑니다(영수증 자체는 그대로 — 화면에는 다 있음). !!
--     drop table if exists public.it_ai_report_sends;
--     notify pgrst, 'reload schema';
--   깨움 일(it-ai-auto-watch)·Vault 값·확장은 74번·공지 예약이 같이 쓰므로 건드리지 않습니다.
--
-- 잘 돌았는지 볼 때(읽기만 — 예시, 필요할 때만. 카톡 글(message)은 금액이 들어 있어 안 뽑음):
--   select day, mode, receipt_count, since_at, until_at, sent_at, kakao_error, kakao_confirmed_at from public.it_ai_report_sends order by day desc limit 7;
-- ------------------------------------------------------------------
