-- ==================================================================
-- 모델 사전(품목항목) — **앱이 원본인 줄** 한 표 `it_model_dict` (2026-12-24)
--   순서표 72번 = 이 파일 **맨 위부터 블록 A 앞까지**(맨 끝 블록 A = 73번은 따로 실행합니다).
--
-- 목적(쉬운 말):
--   "모델 이름 → 화면 인치" 사전에서 **사람이 앱에서 정하거나 새로 넣은 값**만 담습니다.
--   구글시트 '품목항목' 사본(it_stock_model_screen · 순서표 57번)은 **그대로 둡니다** — 담기가 계속 덮어쓰고,
--   앱은 "**앱 줄 먼저, 없으면 시트 사본**" 차례로 찾습니다. **구글시트에는 한 글자도 쓰지 않습니다.**
--
--   왜 필요한가: 지금은 품목항목에 없는 모델의 인치를 넣으려면 **구글시트 '품목항목' 탭에 줄을 써야** 했습니다
--   (lib/inventory/itemCatalogSheet.ts). 사용자 결정 2026-12-18 "구글시트는 연동을 끊을거야" 로 그 길을 끄는 대신,
--   같은 일을 **앱 DB 에만** 적는 자리가 이 표입니다.
--   같은 날 인치 계산이 "저장된 값 읽기" → "**읽을 때 계산**" 으로 바뀌므로, 이 표의 한 줄이
--   **그 모델을 쓰는 기기 전부의 화면크기**를 바로 채웁니다(IT 재고 리스트·재고 현황판·출고 예정·영업웹 견적까지).
--
--   설계: docs/tasks/2026-12-18-item-catalog-app-source.md §4(결정 K1·K2·K5·K6 — 표 이름만 `it_model_screen` →
--         **`it_model_dict`** 로 바꿨습니다: 거울 `it_stock_model_screen` 과 한 글자 차이라 눈으로 안 구분되고,
--         코드 이름(modelDict.ts · readModelDict · ModelDict)과 같은 말이라서).
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다.
--    그룹웨어·영업웹·CS 앱·카톡 메신저 쪽 Supabase 에서 실행하지 마세요. !!
--
-- 실행 방법: SQL Editor → New query 에 이 파일 전체를 붙여넣고 Run, **한 번**.
--
-- 먼저 있어야 하는 것: **없음.** 다른 표를 가리키는 연결(FK)이 없습니다.
--   57번(시트 사본)을 아직 안 했어도 표는 만들어집니다 — 다만 앱이 "앱 줄 + 시트 사본"을 같이 보므로
--   실제로 쓰려면 57번이 되어 있어야 합니다(이미 ✅ 2026-12-17).
--   updated_at 함수 public.set_updated_at() 은 이 파일이 같은 내용으로 다시 만듦(schema.sql 의 것과 글자까지 같음).
--
-- 실행 전에도 앱이 그대로 도나요: **네.**
--   이 표를 아는 코드는 모델 사전 읽기 한 곳(lib/inventory/modelDict.ts)과 `/model-catalog` 고치기뿐이고,
--   표가 없으면(42P01/PGRST205) **앱 줄이 없는 것으로 보고 시트 사본만** 씁니다(= 지금과 같은 값).
--   `/model-catalog` 의 고치기·새 모델 넣기 단추만 "SQL 72번 먼저" 안내로 막힙니다.
--   IT 재고 리스트·입고·반출·실재고 조사·출고 준비·오버홀·영업웹 창구 셋은 그대로입니다.
--
-- 여러 번 실행해도 안전합니다: create table if not exists / create or replace / drop trigger if exists /
--   검사(check)는 같은 이름으로 지우고 바로 다시 만듦(DO 블록 하나 = 한 트랜잭션 → 검사 없는 틈이 없음).
--   72번 본문에는 **줄을 넣는 문장이 아예 없습니다** — 두 번 실행해도 같은 줄이 두 번 들어갈 수가 없습니다.
--   (맨 끝 **블록 A = 73번**에는 줄을 넣는 문장이 하나 있습니다 — 그 블록은 "이미 옮겼으면 멈춤"이 두 번째 실행을 막습니다.)
--   SQL Editor 가 "위험한 작업(destructive operation)" 확인 창을 띄우면: 검사·트리거를 같은 이름으로 지우고
--   바로 다시 만드는 줄과 아래 되돌리기 예시 글자 때문입니다 — 표·데이터는 지우지 않으니 그대로 실행하세요.
--   맨 앞 확인에서 **아무것도 바꾸기 전에** 쉬운 말로 멈추는 경우: 같은 이름이 표가 아닌 것(뷰 등)으로 있음 ·
--   표가 이미 다른 모양으로 있음 · 겹침 막기(유일 열쇠)가 빠진 표가 있음.
-- 데이터를 바꾸는 문장: 72번 본문은 **없음**(insert·update·delete 0). 기존 표는 한 글자도 건드리지 않습니다.
--   (블록 A = 73번만 insert 한 문장 — update·delete 는 거기에도 없습니다.)
--
-- 보안: 다른 it_* 대장과 같은 모델 — RLS 켜고 **정책 없음** + anon·authenticated 권한 회수 → 서버(관리자 키,
--   service_role)로만. 브라우저가 직접 읽는 길은 없습니다.
--   들어가는 것: 모델명·인치·제조사·품목 · 정한 까닭 · **적은 사람 이름**.
--   **안 들어가는 것**: 자산번호·시리얼·업체명·연락처·금액·비밀값.
--   → `created_by`·`updated_by` 는 사람 이름입니다 — DB·화면에만. 서버 로그·오류 문구·영업웹 창구 응답에 싣지 마세요.
--     (본인 확인이 아닙니다 — 권한 판단에 쓰지 말 것)
--   → 23505·23514 오류의 details 에는 줄 값이 통째로 들어 있으니 그대로 싣지 말 것(Supabase 오류는 **code 만**).
--   service_role 에도 **delete 를 주지 않습니다** — 진짜 삭제 없음(안 쓰는 줄은 state='off').
--
-- 앱이 지킬 것(DB 가 막아 주지 못하는 코드 쪽 약속):
--   1) **두 열쇠는 서버가 같은 모델명 원문에서 만듭니다** — 화면이 보낸 열쇠를 믿지 말 것.
--        model_key = catalogModelKey(model_raw)   (NFKC · 겹친 공백 하나 · 앞뒤 공백 뗌 · 소문자)
--        match_key = sheetMatchKey(model_raw)     (소문자만 — 구글시트 MATCH 와 같은 눈)
--      규칙은 lib/inventory/itemCatalog.ts **한 곳**(정규식 사본 금지).
--   2) **앱 줄이 시트 사본을 이깁니다.** 두 길 모두 앱 줄을 **먼저** 보게 할 것:
--        · 읽기(화면 계산) — lib/inventory/modelDict.ts `readModelDict` 가 두 표를 읽어
--          `dictRowFromApp` + `dictRowFromSheet` 로 `buildModelDict` 에 넣음 → `modelScreen.screenOf` 는 **0줄 수정**
--          (그 함수의 4번 갈래 `dict.app` 이 5번 `sheet_exact` 보다 이미 앞입니다).
--        · 쓰기(줄 수정·새 줄·품목 바꾸기) — lib/inventory/assetStore.ts `readModelScreenEntries` 가
--          **앱 줄을 목록 맨 앞에** 붙여 돌려줌(열쇠 자리에 `match_key`, 값 자리에 state='use' 면 인치 글자·'off' 면 '')
--          → `derive.deriveScreenInch` 는 **0줄 수정**(맨 앞에서 먼저 걸림).
--      ★ **이 표를 못 읽으면 `readModelScreenEntries` 는 `failed` 를 돌려줄 것** — 시트 사본만으로 계산하면
--        앱에서 정한 인치가 **조용히 시트 값으로 되돌아갑니다**(앱이 정한 '인치 없음'도 풀립니다).
--   3) 쓰기는 `model_key` 로 upsert, **방금 읽은 `updated_at` 이 같을 때만**(동시 수정은 DB 가 준 글자 그대로 `.eq`).
--   4) 인치는 서버가 `itemCatalog.checkInch` 로 다시 검사(10~110 · 소수 한 자리), 품목은 `isItemCatalogCategory`.
--   5) `state='off'`(이 모델은 인치 없음)로 바꾸거나 남이 정한 줄을 고칠 때는 **까닭(`why`)을 받을 것**
--      — DB 는 길이만 봅니다(사람이 못 적어 막히는 일이 없게).
--   6) 로그는 `[model-dict] code= rows= ms=` 만. 모델명·사람 이름·Supabase 오류 글을 찍지 말 것.
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 정말 지워야 할 때 팀장과 확인하고 sql-review 를 거친 뒤 한 번만.
--   !! 지우면 **사람이 앱에서 정한 인치가 전부 사라지고** 그 모델들은 시트 사본 값(또는 빈칸)으로 돌아갑니다.
--      먼저 Table Editor 에서 CSV 로 내보내 두세요.
--   !! 되돌리기 전에 **스위치부터**: lib/inventory/itemCatalogConfig.ts 의 `MODEL_DICT_APP_ROWS = false` 를 먼저 배포할 것.
--   drop table if exists public.it_model_dict;
--   notify pgrst, 'reload schema';
--   (public.set_updated_at() 함수는 다른 표들도 쓰므로 지우지 않습니다. it_stock_model_screen 도 그대로 둡니다.)
--
-- 다음에 할 일 → **끝났습니다**: 맨 끝 **블록 A(순서표 73번, 2026-12-28)** 가 "거울 → 이 표로 한 번 옮기기" 입니다.
--   옮긴 뒤 `MODEL_DICT_USE_MIRROR = false` 를 배포하면 앱이 구글시트 '품목항목' 탭을 더는 읽지 않습니다.
-- ==================================================================


-- ------------------------------------------------------------------
-- 먼저 확인 — 아무것도 바꾸기 전에(읽기만). 같은 이름이 이미 다른 모양으로 있으면 쉬운 말로 멈춤
-- ------------------------------------------------------------------
do $$
declare
  rel oid;
  rk  "char";
  bad text;
begin
  rel := to_regclass('public.it_model_dict');

  if rel is not null then
    select c.relkind into rk from pg_class c where c.oid = rel;
    if rk not in ('r', 'p') then
      raise exception 'it_model_dict 이(가) 표가 아닌 것(뷰 등)으로 이미 있어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;

    select string_agg(w.col || coalesce(' (지금: ' || format_type(a.atttypid, a.atttypmod) || ')', ' (칸 없음)'), ', ' order by w.col)
      into bad
      from (values
        ('id',           'uuid'),
        ('model_key',    'text'),
        ('match_key',    'text'),
        ('model_raw',    'text'),
        ('item',         'text'),
        ('inch',         'numeric(4,1)'),
        ('maker',        'text'),
        ('state',        'text'),
        ('why',          'text'),
        ('decided_from', 'integer'),
        ('created_by',   'text'),
        ('updated_by',   'text'),
        ('created_at',   'timestamp with time zone'),
        ('updated_at',   'timestamp with time zone')
      ) as w(col, typ)
      left join pg_attribute a
        on a.attrelid = rel and a.attname = w.col and a.attnum > 0 and not a.attisdropped
     where a.attname is null or format_type(a.atttypid, a.atttypmod) <> w.typ;

    if bad is not null then
      raise exception '모델 사전 표 it_model_dict 이(가) 이미 다른 모양으로 있어요 — 칸: % — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.', bad;
    end if;

    -- 겹침 막기(모델 열쇠 유일)가 빠진 표면 같은 모델에 "정답"이 두 줄 생겨 어느 쪽이 맞는지 알 수 없게 됩니다
    if not exists (select 1 from pg_constraint k
                    where k.conrelid = rel and k.contype = 'u' and k.conname = 'it_model_dict_key_uq') then
      raise exception 'it_model_dict 표에 겹침 막기 it_model_dict_key_uq(model_key)가 없어요 — 아무것도 바꾸지 않았어요. 팀장에게 알려 주세요.';
    end if;
  end if;
end
$$;


-- ------------------------------------------------------------------
-- 표 — 모델 하나 = 한 줄
--
-- 열쇠가 **둘**인 까닭(둘 다 같은 모델명 원문에서 서버가 만듦):
--   · model_key = catalogModelKey  — 사람 눈에 같은 모델(NFKC·겹친 공백 하나·앞뒤 공백 뗌·소문자). **유일 열쇠**.
--       구글시트 MATCH 가 못 찾던 "앞뒤 공백·전각 글자"까지 앱은 이것으로 찾습니다.
--       `AB-1234` 와 `AB-1234 `(뒤 공백)가 **두 줄이 되지 않게** 하는 것이 이 유일 열쇠의 쓸모입니다.
--   · match_key = sheetMatchKey    — 구글시트 `MATCH(…,0)` 과 같은 눈(소문자만). **유일 아님**.
--       줄 수정·새 줄·품목 바꾸기(쓰기 길)가 이 열쇠로 찾습니다 — 거울 줄과 같은 눈이어야 값이 갈라지지 않습니다.
--
-- 시트 사본(it_stock_model_screen)에 있는 칸 중 **안 만드는 것**: sheet_row(앱 줄은 시트에 없음) ·
--   gubun(C 사양코드) · origin(Q 출처) · note(R 비고) · sheet_fingerprint · import_run · imported_at · removed_at.
--   전부 "시트 줄이라서 있는 칸"이고 앱 줄에는 뜻이 없습니다(안 쓸 칸은 만들지 않습니다).
-- ------------------------------------------------------------------
create table if not exists public.it_model_dict (
  id           uuid not null default gen_random_uuid()
               constraint it_model_dict_pkey primary key,

  model_key    text not null,                       -- catalogModelKey(모델명) — 유일 열쇠(아래 it_model_dict_key_uq)
  match_key    text not null,                       -- sheetMatchKey(모델명) — 쓰기 길이 찾는 열쇠(유일 아님)
  model_raw    text not null default '',            -- 사람이 적은 모델명 원문(화면에 보여 주기용)

  item         text not null,                       -- '모니터' | '노트북' (화면크기가 뜻 있는 품목 — itemCatalog.ITEM_CATALOG_CATEGORIES)
  inch         numeric(4,1),                        -- 10.0~110.0 · 소수 한 자리. **state='use' 일 때만 값이 있고 'off' 면 비어 있음**
                                                    --   ※ numeric(4,1) 이라 소수 둘째 자리는 DB 가 반올림합니다 —
                                                    --     그런 값은 앱 checkInch 가 **먼저** 거절하므로 실제로는 안 들어옵니다.
  maker        text not null default '',            -- 제조사(목록에서 어느 제품인지 알아보려고 — 계산에는 안 씀)

  state        text not null default 'use',         -- use = 이 인치를 씀 | off = **이 모델은 인치 없음**(시트에 값이 있어도 안 씀)
  why          text not null default '',            -- 왜 이렇게 정했나(겹친 모델 고르기 · 시트 값 바로잡기 · 새 모델 …)
  decided_from integer,                             -- 겹친 모델에서 고른 '품목항목' 시트 줄 번호(근거. 없으면 비움)

  created_by   text not null default '',            -- 사람 이름 — 로그·창구 응답에 싣지 말 것
  updated_by   text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  constraint it_model_dict_key_uq unique (model_key)
);


-- ------------------------------------------------------------------
-- 검사 — 같은 이름으로 지우고 바로 다시 만듦(DO 블록 하나 = 한 트랜잭션 → 검사 없는 틈이 없음).
--   `create table if not exists` 는 표가 이미 있으면 통째로 건너뛰므로, 검사를 **표 밖에서** 다시 만들어야
--   이 파일을 다시 실행했을 때 최신 검사가 붙습니다.
--   글자 수는 char_length(한글 한 글자 = 1), 한도는 넉넉히 — 걸리면 그 줄만 23514 로 저장이 막힙니다(값을 자르지 말 것).
-- ------------------------------------------------------------------
do $$
begin
  -- 두 열쇠는 비어 있으면 안 됩니다(비면 모든 모델이 그 줄에 걸리거나 아무 데도 안 걸립니다)
  alter table public.it_model_dict drop constraint if exists it_model_dict_keys;
  alter table public.it_model_dict add constraint it_model_dict_keys
    check (char_length(model_key) between 1 and 200
           and char_length(match_key) between 1 and 200);

  alter table public.it_model_dict drop constraint if exists it_model_dict_lengths;
  alter table public.it_model_dict add constraint it_model_dict_lengths
    check (char_length(model_raw) <= 200
           and char_length(maker) <= 100
           and char_length(why) <= 300
           and char_length(created_by) <= 50
           and char_length(updated_by) <= 50);

  -- 화면크기가 뜻 있는 품목만(빔프로젝트는 값 칸이라 수정 창에서 바로 고칩니다 — 사전을 안 씁니다)
  alter table public.it_model_dict drop constraint if exists it_model_dict_item_ok;
  alter table public.it_model_dict add constraint it_model_dict_item_ok
    check (item in ('모니터', '노트북'));

  alter table public.it_model_dict drop constraint if exists it_model_dict_state_ok;
  alter table public.it_model_dict add constraint it_model_dict_state_ok
    check (state in ('use', 'off'));

  alter table public.it_model_dict drop constraint if exists it_model_dict_inch_ok;
  alter table public.it_model_dict add constraint it_model_dict_inch_ok
    check (inch is null or (inch >= 10 and inch <= 110));

  -- **쓰는 줄은 인치 필수 · 끈 줄은 비어 있어야 함** — "off 인데 인치가 남아 있는" 애매한 줄을 막습니다
  alter table public.it_model_dict drop constraint if exists it_model_dict_use_inch;
  alter table public.it_model_dict add constraint it_model_dict_use_inch
    check ((state = 'use') = (inch is not null));

  alter table public.it_model_dict drop constraint if exists it_model_dict_from_ok;
  alter table public.it_model_dict add constraint it_model_dict_from_ok
    check (decided_from is null or decided_from between 1 and 1000000);
end
$$;


-- ------------------------------------------------------------------
-- 색인 — 줄 수가 수십~수백이라 아주 작습니다. 유일 열쇠(model_key)가 색인을 겸하고,
--   앱은 사전을 **통째로 읽어 메모리에서 찾으므로** match_key 색인은 두지 않습니다(안 쓸 색인은 만들지 않음).
-- ------------------------------------------------------------------


-- ------------------------------------------------------------------
-- updated_at 자동 갱신(schema.sql 의 것과 내용이 똑같음)
-- ------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists it_model_dict_set_updated_at on public.it_model_dict;
create trigger it_model_dict_set_updated_at
  before update on public.it_model_dict
  for each row execute function public.set_updated_at();


-- ------------------------------------------------------------------
-- 보안: RLS 켜고 정책은 만들지 않음 + anon·authenticated 권한 회수 → 서버(관리자 키)로만 접근.
-- (Supabase 는 public 스키마의 새 표에 anon·authenticated 권한을 자동으로 주므로 명시적으로 회수)
-- service_role 에 **delete 를 주지 않습니다** — 진짜 삭제 없음(안 쓰는 줄은 state='off').
-- ------------------------------------------------------------------
alter table public.it_model_dict enable row level security;

revoke all on table public.it_model_dict from anon, authenticated;

grant select, insert, update on table public.it_model_dict to service_role;


comment on table  public.it_model_dict is
  '모델 사전 — **앱이 원본인 줄**(모델명 → 화면 인치). 구글시트 ''품목항목'' 사본(it_stock_model_screen)보다 **먼저** 봅니다. 시트에는 안 씀. 서버만';
comment on column public.it_model_dict.model_key is
  '유일 열쇠 = catalogModelKey(모델명)(NFKC·겹친 공백 하나·앞뒤 공백 뗌·소문자 — lib/inventory/itemCatalog.ts). 앞뒤 공백만 다른 같은 모델이 두 줄이 되지 않게 함';
comment on column public.it_model_dict.match_key is
  '구글시트 MATCH 와 같은 눈 = sheetMatchKey(모델명)(소문자만). 줄 수정·새 줄·품목 바꾸기(쓰기 길 derive.deriveScreenInch)가 이 열쇠로 찾음 — 유일 아님';
comment on column public.it_model_dict.inch is
  '화면 인치 10.0~110.0(소수 한 자리). state=''use'' 일 때만 값이 있음. 기기 화면크기는 이 값으로 **읽을 때 계산**하고 저장하지 않음';
comment on column public.it_model_dict.state is
  '''use'' 이 인치를 씀 | ''off'' **이 모델은 인치 없음**(시트 사본에 값이 있어도 안 씀 — 진짜 삭제 대신 쓰는 표시)';
comment on column public.it_model_dict.decided_from is
  '겹친 모델에서 고른 ''품목항목'' 시트 줄 번호(왜 이 값인지의 근거). 새 모델이면 비어 있음';
comment on column public.it_model_dict.updated_by is
  '마지막으로 고친 사람 이름 — 로그·오류 문구·영업웹 창구 응답에 싣지 말 것. 본인 확인이 아님(권한 판단에 쓰지 말 것)';

notify pgrst, 'reload schema';


-- ------------------------------------------------------------------
-- 확인 — 이름·개수만(표 안의 줄은 한 줄도 읽지 않음). 네 줄 모두 '맞음' 이면 끝.
-- ------------------------------------------------------------------
select 1 as "순서", '표 it_model_dict 와 칸 14개' as "확인할 것",
       case when (select count(*) from pg_attribute a
                   where a.attrelid = to_regclass('public.it_model_dict') and a.attnum > 0 and not a.attisdropped) = 14
            then '맞음' else '팀장에게 알려 주세요' end as "확인"
union all
select 2, '겹침 막기(model_key 유일) · 검사 7개 · 트리거',
       case when exists (select 1 from pg_constraint k
                          where k.conrelid = to_regclass('public.it_model_dict')
                            and k.contype = 'u' and k.conname = 'it_model_dict_key_uq')
             and (select count(*) from pg_constraint k
                   where k.conrelid = to_regclass('public.it_model_dict') and k.contype = 'c'
                     and k.conname in ('it_model_dict_keys', 'it_model_dict_lengths', 'it_model_dict_item_ok',
                                       'it_model_dict_state_ok', 'it_model_dict_inch_ok',
                                       'it_model_dict_use_inch', 'it_model_dict_from_ok')) = 7
             and exists (select 1 from pg_trigger g
                          where g.tgrelid = to_regclass('public.it_model_dict')
                            and g.tgname = 'it_model_dict_set_updated_at' and not g.tgisinternal)
            then '맞음' else '팀장에게 알려 주세요' end
union all
select 3, 'RLS 켬 · 정책 0 · anon·authenticated 권한 0',
       case when (select c.relrowsecurity from pg_class c where c.oid = to_regclass('public.it_model_dict'))
             and (select count(*) from pg_policy p where p.polrelid = to_regclass('public.it_model_dict')) = 0
             and (select count(*)
                    from pg_class c
                    cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) as e
                    join pg_roles ro on ro.oid = e.grantee
                   where c.oid = to_regclass('public.it_model_dict')
                     and ro.rolname in ('anon', 'authenticated')) = 0
            then '맞음' else '팀장에게 알려 주세요' end
union all
select 4, 'service_role 은 읽기·넣기·고치기만(지우기 없음 — 진짜 삭제 없음)',
       case when (select count(*) filter (where e.privilege_type in ('SELECT', 'INSERT', 'UPDATE')) = 3
                       and count(*) filter (where e.privilege_type = 'DELETE') = 0
                    from pg_class c
                    cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) as e
                    join pg_roles ro on ro.oid = e.grantee
                   where c.oid = to_regclass('public.it_model_dict')
                     and ro.rolname = 'service_role')
            then '맞음' else '팀장에게 알려 주세요' end
 order by 1;


-- ==================================================================
-- 블록 A (2026-12-28) — 거울 한 번 옮기기: 구글시트 '품목항목' 사본(it_stock_model_screen) → 앱 사전(it_model_dict)
--   순서표 73번 = 이 블록(위 72번 본문은 한 글자도 안 바뀜).
--
-- 목적(쉬운 말):
--   지금은 모델 → 인치 사전을 **두 군데**서 봅니다 — 앱 줄(이 표)이 먼저, 없으면 구글시트 사본.
--   이 블록은 시트 사본에 있는 줄을 **앱 표로 한 번 베껴 옮깁니다.** 옮기고 나면 앱 표 하나만 보면 되므로
--   앱이 구글시트 '품목항목' 탭을 **더는 읽지 않아도** 됩니다(사용자 결정 2026-12-18 "구글시트는 연동을 끊을거야").
--
--   ★ 옮긴 뒤 **코드 스위치를 꺼야** 실제로 끊깁니다:
--     lib/inventory/itemCatalogConfig.ts 의 `MODEL_DICT_USE_MIRROR = false` (팀장이 한 줄 커밋 + 배포)
--     — 그 전까지는 두 군데를 다 보고, 앱 줄이 이기므로 **보이는 값은 달라지지 않습니다.**
--
-- !! 어느 Supabase 에서 실행하나: **IT 웹앱(이 앱)의 Supabase**(서울) SQL Editor 입니다. !!
--
-- 실행 방법: SQL Editor → New query 에 **이 블록만** 붙여넣고 Run, **한 번**.
--
-- 먼저 있어야 하는 것: 57번(시트 사본 `it_stock_model_screen`) · 72번(앱 사전 `it_model_dict`). 둘 다 ✅.
--   하나라도 없으면 **아무것도 바꾸지 않고** 쉬운 말로 멈춥니다.
--   옮기기 전에 사본이 낡지 않았는지 보려면 앱 화면 `재고관리 › 재고 DB 옮기기` 의 마지막 담기 시각을 보세요.
--
-- ★ 데이터를 바꾸는 문장이 **있습니다**(이 파일에서 유일) — insert 한 문장.
--   update·delete 는 **없습니다.** 기존 줄은 한 글자도 안 바뀝니다.
--
-- 두 번 실행하면: **맨 앞에서 멈춥니다**(아래 "이미 옮겼으면 멈춤"). 옮긴 줄은 `created_by='시트 옮기기'` 로 표가 납니다.
--   (멈춤이 없어도 `on conflict (model_key) do nothing` 이 중복을 막지만, 2026-12-19 소모품 42건 사고와 같은 모양을
--    두 겹으로 막습니다.) insert 는 한 문장이라 중간에 실패하면 **한 줄도 안 들어갑니다** — 그때는 그대로 다시 실행하면 됩니다.
--
-- 사람이 앱에서 이미 정한 줄은 **절대 안 덮습니다**(`on conflict (model_key) do nothing`).
--
-- 옮기는 줄의 조건(하나라도 안 맞으면 건너뜀 — 아래 확인 select 가 까닭별로 세어 보여 줍니다):
--   · 시트에서 사라지지 않은 줄(removed_at is null)
--   · 품목이 '모니터' 또는 '노트북'(앱 표 검사 it_model_dict_item_ok 가 이 둘만 받음 — 인치가 뜻 있는 품목)
--   · 인치(D칸)가 **숫자 꼴**이고 10~110 · 소수 한 자리까지(앱 itemCatalog.checkInch 와 같은 규칙).
--     '24인치' 같은 글자·빈칸·범위 밖은 **짐작하지 않고 건너뜁니다**(실측 36줄쯤이 글자).
--   · 모델명이 비지 않고 200자 이내 · 찾기 열쇠가 비지 않고 200자 이내
--   · 같은 모델이 여러 줄이면 **시트 위 줄**(sheet_row 작은 쪽) 하나만 — 지금 시트 수식 MATCH 가 쓰는 값과 같습니다.
--     (다만 위 줄 인치가 글자이고 아래 줄만 숫자이면 **아래 줄** 값이 옮겨집니다 — 옮긴 뒤 `품목항목` 화면에서 눈으로 보세요)
--
-- 옮긴 줄에 적히는 값: state='use' · why='구글시트 품목항목에서 한 번 옮김(SQL 순서표 73번)' ·
--   decided_from=그 시트 줄 번호(근거) · created_by=updated_by='시트 옮기기'.
--   제조사가 100자를 넘으면 그 칸만 비웁니다(계산에 안 쓰는 칸 — 줄 자체는 옮깁니다).
--
-- 되돌리기(롤백) — **실행 금지: 예시입니다.** 팀장 확인 + sql-review 뒤에만.
--   !! 사람이 앱에서 정한 줄까지 지우지 않도록 `created_by='시트 옮기기'` 로 좁혀야 합니다.
--   !! 되돌리기 전에 **스위치부터**: `MODEL_DICT_USE_MIRROR = true` 로 되돌려 배포할 것(안 하면 사전이 통째로 빕니다).
--   !! service_role 에는 delete 권한이 없습니다 — Supabase 대시보드(소유자)로만 됩니다.
--   delete from public.it_model_dict where created_by = '시트 옮기기' and updated_by = '시트 옮기기';
-- ==================================================================

do $$
declare
  n_moved integer := 0;
begin
  if to_regclass('public.it_model_dict') is null then
    raise exception '앱 사전 표 it_model_dict 이(가) 없어요 — SQL 순서표 72번을 먼저 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;
  if to_regclass('public.it_stock_model_screen') is null then
    raise exception '시트 사본 표 it_stock_model_screen 이(가) 없어요 — SQL 순서표 57번을 먼저 실행해 주세요. 아무것도 바꾸지 않았어요.';
  end if;

  -- 이미 옮겼으면 멈춤(두 번 옮겨 숫자가 흔들리지 않게)
  if exists (select 1 from public.it_model_dict where created_by = '시트 옮기기') then
    raise exception '이미 한 번 옮겼어요 — 아무것도 바꾸지 않았어요. 정말 다시 해야 하면 팀장에게 알려 주세요.';
  end if;

  with src as (
    select
      m.sheet_row,
      m.model_raw,
      m.model_key as match_key,
      m.item,
      m.maker,
      -- CASE 는 앞 조건이 맞을 때만 뒤를 계산합니다 — 글자가 든 칸을 숫자로 바꾸려다 멈추는 일이 없게
      case when m.screen ~ '^[0-9]{1,3}(\.[0-9])?$' then m.screen::numeric(4,1) end as inch
    from public.it_stock_model_screen m
    where m.removed_at is null
      and m.item in ('모니터', '노트북')
      and btrim(m.model_raw) <> ''
      and char_length(m.model_raw) <= 200
      and m.model_key <> ''
      and char_length(m.model_key) <= 200
  ),
  ok as (
    select
      -- 앱 유일 열쇠 = catalogModelKey(모델명): NFKC · 겹친 공백 하나 · 앞뒤 공백 뗌 · 소문자
      --   (lib/inventory/itemCatalog.ts 와 같은 규칙 — 그 파일이 원본입니다)
      lower(btrim(regexp_replace(normalize(s.model_raw, NFKC), '\s+', ' ', 'g'))) as model_key,
      s.match_key,
      s.model_raw,
      s.item,
      s.inch,
      case when char_length(s.maker) <= 100 then s.maker else '' end as maker,
      case when s.sheet_row between 1 and 1000000 then s.sheet_row end as decided_from
    from src s
    where s.inch is not null
      and s.inch >= 10
      and s.inch <= 110
  )
  insert into public.it_model_dict
    (model_key, match_key, model_raw, item, inch, maker, state, why, decided_from, created_by, updated_by)
  select distinct on (o.model_key)
    o.model_key,
    o.match_key,
    o.model_raw,
    o.item,
    o.inch,
    o.maker,
    'use',
    '구글시트 품목항목에서 한 번 옮김(SQL 순서표 73번)',
    o.decided_from,
    '시트 옮기기',
    '시트 옮기기'
  from ok o
  where o.model_key <> ''
    and char_length(o.model_key) <= 200
  -- 같은 모델이 여러 줄이면 **시트 위 줄**이 이깁니다(시트 수식 MATCH 와 같은 눈)
  order by o.model_key, o.decided_from nulls last
  on conflict (model_key) do nothing;

  get diagnostics n_moved = row_count;
  raise notice '옮긴 줄: % 줄', n_moved;
end
$$;

notify pgrst, 'reload schema';


-- ------------------------------------------------------------------
-- 확인 — 개수만(모델명·사람 이름은 한 글자도 안 보여 줍니다).
--   2번이 이번에 옮긴 줄, 5~8번은 "왜 안 옮겼나" 까닭별 줄 수입니다(0 이 아니어도 정상 — 위 조건 설명 참고).
--   숫자 맞춰 보기: 4번 = 2번 + 5번 + 6번 + 7번 + 8번 (겹치는 줄이 있어 딱 맞지 않을 수 있습니다)
-- ------------------------------------------------------------------
select 1 as "순서", '앱 사전에 들어간 줄(전체)' as "무엇",
       (select count(*) from public.it_model_dict) as "줄 수"
union all
select 2, '그중 이번에 시트에서 옮긴 줄',
       (select count(*) from public.it_model_dict where created_by = '시트 옮기기')
union all
select 3, '사람이 앱에서 정한 줄(안 덮음)',
       (select count(*) from public.it_model_dict where created_by <> '시트 옮기기')
union all
select 4, '시트 사본 살아 있는 줄(전체)',
       (select count(*) from public.it_stock_model_screen where removed_at is null)
union all
select 5, '안 옮김 — 품목이 모니터·노트북이 아님',
       (select count(*) from public.it_stock_model_screen
         where removed_at is null and item not in ('모니터', '노트북'))
union all
select 6, '안 옮김 — 인치 칸이 숫자가 아니거나 범위 밖(짐작 안 함)',
       (select count(*) from public.it_stock_model_screen
         where removed_at is null and item in ('모니터', '노트북')
           -- CASE 로 감싸 **숫자 꼴일 때만** 숫자로 바꿉니다(평가 순서에 기대지 않게 — 위 insert 와 같은 방식)
           and coalesce(case when screen ~ '^[0-9]{1,3}(\.[0-9])?$' then screen::numeric end, -1) not between 10 and 110)
union all
select 7, '안 옮김 — 모델명이 비었거나 너무 김',
       (select count(*) from public.it_stock_model_screen
         where removed_at is null and item in ('모니터', '노트북')
           and (btrim(model_raw) = '' or char_length(model_raw) > 200 or model_key = '' or char_length(model_key) > 200))
union all
select 8, '안 옮김 — 같은 모델이 여러 줄이라 하나만 옮김(겹친 줄)',
       (select coalesce(sum(d.c - 1), 0) from (
          select lower(btrim(regexp_replace(normalize(model_raw, NFKC), '\s+', ' ', 'g'))) as k, count(*) as c
            from public.it_stock_model_screen
           where removed_at is null and item in ('모니터', '노트북')
             and btrim(model_raw) <> '' and char_length(model_raw) <= 200
             and model_key <> '' and char_length(model_key) <= 200
             and coalesce(case when screen ~ '^[0-9]{1,3}(\.[0-9])?$' then screen::numeric end, -1) between 10 and 110
           group by 1
         ) d where d.c > 1)
 order by 1;
