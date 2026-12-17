/**
 * IT 재고 — 구글시트에서 앱 DB(Supabase)로 옮기기: **스위치와 상수 한 곳**.
 * 순수 파일 — **import 0줄**(화면·서버·Node 시험이 같이 읽음, 비밀값 없음). 오버홀 lib/overhaulSpec/config.ts 와 같은 방식.
 * 설계 docs/tasks/2026-12-16-inventory-leave-sheets.md §6(네 단계)·§5(표).
 *
 * ── 네 단계와 스위치 ──
 *   ① INVENTORY_IMPORT_ENABLED   시트 → 앱 DB 담기만(시트가 그대로 원본, 화면은 아무것도 안 바뀜)
 *   ② INVENTORY_READ_SOURCE      화면이 어디서 읽나
 *   ③ INVENTORY_WRITE_SOURCE     쓰기를 어디에 하나
 *   ③~④ INVENTORY_SHEET_MIRROR   앱 DB → 시트 거울
 *
 * **②③④ 값은 아직 아무 코드도 읽지 않습니다**(지금은 ①단계 — 화면·창구·쓰기는 전부 구글시트 그대로).
 * 그 세 줄은 단계마다 비상 되돌리기가 "한 줄"이 되게 미리 자리만 잡아 둔 것입니다 — ①에서는 건드리지 마세요.
 */

/**
 * ① 시트 5탭 + '품목항목' 탭을 읽어 앱 DB(it_stock_assets·it_stock_model_screen)에 담을지.
 *
 * **꺼져 있으면 시트 열쇠를 읽기 전에 멈춥니다**(구글 호출 0 · DB 쓰기 0 — 담기 상태 줄에 'switch_off' 만 적음).
 * 켜는 커밋은 **사용자 승인 뒤**. 담기는 바깥(시트·네이버·카톡·works·영업웹)에 **한 글자도 쓰지 않습니다** —
 * 구글시트는 읽기만(listAllAssets 1회 + '품목항목' 1회)이라 integration-rules 없이도 켤 수 있게 만들었습니다.
 *
 * 비상 끄기 = **이 줄을 false 로** 한 줄 커밋. 담긴 줄은 ②단계 전까지 아무 화면도 읽지 않으므로 그대로 둬도 무해합니다.
 */
export const INVENTORY_IMPORT_ENABLED = true; // 2026-12-17 켬 — 사용자 승인("둘다해")

/**
 * ② 화면·창구가 재고를 어디서 읽나. **아직 아무 코드도 읽지 않는 값**(②단계에서 lib/inventory/sheets.ts 읽기 함수가 봅니다).
 * 'sheets' = 지금처럼 구글시트 / 'db' = 앱 DB. ①에서는 'sheets' 그대로 두세요.
 */
export const INVENTORY_READ_SOURCE: 'sheets' | 'db' = 'sheets';

/**
 * ③ 재고 쓰기를 어디에 하나. **아직 아무 코드도 읽지 않는 값**.
 * 'sheets' = 지금처럼 구글시트 / 'db' = 앱 DB(+ 아래 거울). ①에서는 'sheets' 그대로 두세요.
 */
export const INVENTORY_WRITE_SOURCE: 'sheets' | 'db' = 'sheets';

/**
 * ③~④ 앱 DB 에 쓴 것을 구글시트에도 따라 적을지(거울). **아직 아무 코드도 읽지 않는 값**.
 * 켜는 커밋은 사용자 승인 + integration-rules 뒤입니다(시트 쓰기라서).
 */
export const INVENTORY_SHEET_MIRROR = false;

// ───────── 표 이름(SQL 순서표 57번 = supabase/stock_assets_schema.sql) ─────────
//
// 이 세 표를 읽고 쓰는 곳은 lib/inventory/assetStore.ts **한 곳뿐**입니다.
// (다른 it_* 표 이름은 lib/supabase/server.ts 에 모여 있지만, 이 파일은 import 0 이어야 해서 여기에 둡니다 —
//  ②단계에서 server.ts 로 옮길 때 이름만 그대로 옮기면 됩니다.)

/** 시트 줄 하나 = 한 줄. 열쇠 = (품목, 시트 줄 번호) — 자산번호는 유일 아님(겹침을 찾아내려고 일부러) */
export const STOCK_ASSETS_TABLE = 'it_stock_assets';
/** '품목항목' 탭 사본(모델명 → 화면 인치). 열쇠 = 시트 줄 번호 */
export const STOCK_MODEL_SCREEN_TABLE = 'it_stock_model_screen';
/** 담기 상태 한 줄 */
export const STOCK_SYNC_STATE_TABLE = 'it_stock_sync_state';
/** 담기 상태 줄 id — **'main' 하나뿐**(다른 글자를 넣으면 DB 검사 23514) */
export const STOCK_SYNC_STATE_ID = 'main';

/** 표를 만드는 SQL 순서표 번호 — 화면 안내 글에 씀("SQL 57번 먼저") */
export const INVENTORY_SQL_STEP = 57;

/** 표가 아직 없을 때(42P01/PGRST205) 화면에 보일 쉬운 말 */
export const INVENTORY_MISSING_TABLE_MESSAGE =
  `IT 재고 담기 표가 아직 없어요 — Supabase SQL Editor 에서 supabase/stock_assets_schema.sql(순서표 ${INVENTORY_SQL_STEP}번)을 먼저 실행해 주세요. 그동안 화면은 구글시트 그대로 돌아갑니다.`;

// ───────── 담기 주기·크기 ─────────

/**
 * ① 담기 주기 = **하루 한 번**(저절로 도는 길이 생기면 이 간격 안에서는 건너뜁니다).
 * 20시간으로 둔 까닭: 하루 한 번 깨우는 쪽이 조금 일찍·늦게 와도 "오늘은 이미 담았음"으로 빠지지 않게.
 */
export const INVENTORY_IMPORT_GAP_MS = 20 * 60 * 60 * 1000;

/** 홈 화면이 열릴 때 응답 뒤(after)에 저절로 담는 최소 간격 — 사용자가 10분을 고름(2026-12-17) */
export const INVENTORY_IMPORT_AUTO_GAP_MS = 10 * 60 * 1000;

/** 사람이 [지금 담기] 를 누를 때의 최소 간격 — 두 번 눌러도 한 번만 돕니다(겹침 막기도 겸함) */
export const INVENTORY_IMPORT_FORCE_GAP_MS = 60 * 1000;

/**
 * 담기 한 번이 이보다 오래 걸리면 사고로 봅니다(실측 목표: 시트 읽기 1~3초 + DB 쓰기 몇 초).
 * 담기가 끝나기 전에 끊기면 그 담기는 다음 간격(위 두 값)이 지날 때까지만 다음 담기를 막습니다 —
 * 표에 '지금 도는 중' 칸이 따로 없어서, 겹침 막기는 last_attempt_at 조건부 update 한 가지입니다.
 */
export const INVENTORY_IMPORT_STALE_MS = 15 * 60 * 1000;

/** 한 번에 넣을 줄 수(묶음 upsert) */
export const INVENTORY_IMPORT_CHUNK = 500;

/** Supabase 읽기 한 쪽 크기 — 한 번에 1,000줄까지만 주므로 이 크기로 끝까지 페이지 */
export const INVENTORY_READ_PAGE = 1000;

/**
 * 시트 데이터가 시작하는 줄 번호(머리줄이 1행). 담기는 **품목 목록 안 차례**로 줄 번호를 매깁니다 —
 * 자세한 까닭과 한계는 lib/inventory/importFromSheets.ts 의 sheet_row 주석을 보세요.
 */
export const STOCK_SHEET_FIRST_DATA_ROW = 2;

/** it_stock_assets.source — 'sheet' = 시트에서 담은 줄 · 'app' = ③부터 앱이 만든 줄(DB 검사가 이 둘만 받음) */
export const STOCK_SOURCE_SHEET = 'sheet';
export const STOCK_SOURCE_APP = 'app';

/** it_stock_assets.updated_by — ①단계 담기가 적는 글자(50자 한도) */
export const STOCK_IMPORT_BY = '담기';

/** 로그 머리 — 로그에는 code·건수·ms 만 적습니다(자산번호·업체명·값 금지) */
export const INVENTORY_LOG_TAG = '[inventory-import]';

// ───────── 글자 길이 한도 — supabase/stock_assets_schema.sql 의 검사(check)와 **같아야 함**(고치면 둘 다) ─────────
//
// 넘는 줄을 담으면 그 묶음이 통째로 23514 로 거절되므로, 담기 전에 여기서 걸러 "담지 못한 줄 n"으로 셉니다.
// **값을 자르지 않습니다** — 자르면 대조가 늘 "다른 줄"로 보입니다(SQL 머리 주석).

export const STOCK_ASSET_ID_MIN = 1;

export const STOCK_FIELD_MAX = {
  asset_id: 60,
  spec_label: 300,
  model: 300,
  brand: 100,
  location: 200,
  serial_no: 200,
  history: 8000,
  screen: 100,
  sub_item: 200,
  gubun_code: 100,
  vga: 100,
  client_name: 300,
  end_date: 60,
  overhaul_date: 60,
  vendor: 200,
  purchase_price: 60,
  usage_class: 100,
  reserved_by: 100,
  reserved_at: 60,
  manager: 100,
  os: 300,
  cpu: 300,
  motherboard: 300,
  memory: 500,
  gpu: 500,
  ssd: 500,
  hdd: 500,
  power: 300,
  case_name: 300,
  sheet_fingerprint: 120,
  updated_by: 50,
} as const;

export const STOCK_MODEL_FIELD_MAX = {
  model_raw: 200,
  model_key: 200,
  screen: 60,
  item: 60,
  maker: 100,
  gubun: 100,
  origin: 60,
  note: 500,
  sheet_fingerprint: 120,
} as const;

/** 시트 줄 번호 한도(DB 검사와 같음) — 기기 줄은 2부터, 모델 사전은 1부터 */
export const STOCK_ROW_MIN = 2;
export const STOCK_MODEL_ROW_MIN = 1;
export const STOCK_ROW_MAX = 1000000;

/** 담기 상태 줄의 last_error_code 로 쓸 수 있는 글자(40자 한도 — DB 검사) */
export const INVENTORY_IMPORT_CODES = [
  /** 스위치가 꺼져 있음 */
  'switch_off',
  /** 다른 담기가 방금 돌았거나 돌고 있음 */
  'skipped',
  /** Supabase 설정이 없음 */
  'no_config',
  /** 표가 아직 없음(SQL 57번 전) */
  'no_table',
  /** 구글시트 설정(시트 ID·서비스계정)이 없음 */
  'no_sheet',
  /** 다섯 탭을 전부 못 읽음(읽기 한도 등) */
  'sheet_failed',
  /** '품목항목' 탭 머리줄이 달라짐 */
  'header_changed',
  /** DB 쓰기·읽기 실패 */
  'db_error',
  /** 그 밖 */
  'error',
] as const;
export type InventoryImportCode = (typeof INVENTORY_IMPORT_CODES)[number];

/** 모델 사전 탭 이름 — 로그·결과 표에서 품목(탭) 이름과 나란히 쓰는 글자 */
export const STOCK_MODEL_TAB_LABEL = '품목항목';
