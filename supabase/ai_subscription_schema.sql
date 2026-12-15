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
