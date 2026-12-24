import 'server-only';
/**
 * IT 재고 앱 DB 세 표(it_stock_assets · it_stock_model_screen · it_stock_sync_state)를
 * **읽고 쓰는 유일한 곳**. SQL = supabase/stock_assets_schema.sql(순서표 57번).
 * 설계 docs/tasks/2026-12-16-inventory-leave-sheets.md §5·§6 ①단계.
 *
 * 지킬 것(SQL 파일 머리 주석과 우리 관례)
 *  - **진짜 삭제 없음** — service_role 에 delete 권한이 없습니다. 시트에서 사라진 줄은 removed_at 에 때를 적습니다.
 *  - **못 읽은 탭 줄은 한 줄도 건드리지 않습니다** — markRemovedStockAssets 에 "읽기 성공한 품목"만 넘기세요.
 *  - `select('*')` 금지 — 필요한 칸만 이름을 적어 읽습니다. 1,000줄 잘림을 피하려고 읽기는 전부 range 페이지.
 *  - 넣기는 묶음 upsert(onConflict '(category,sheet_row)' / '(sheet_row)'), 한 번에 INVENTORY_IMPORT_CHUNK 줄.
 *  - 표 없음 = **42P01/PGRST205 만**(권한 오류를 "없음"으로 보지 않음) → code 'no_table'.
 *    칸 없음 = 42703/PGRST204 + 칸 이름.
 *  - 오류는 **code 만** 로그·응답에(Supabase 오류의 details 에는 줄 값이 통째로 들어 있음).
 *    로그는 `[inventory-import]` + code·건수·ms 만 — 자산번호·업체명·비고 값은 절대 찍지 않습니다.
 *  - 상태(상품화완료·임대중 …)는 **저장하지 않습니다** — 위치 글자로 매번 계산(lib/inventory/status.ts).
 *  - 기기 줄에 쓰는 함수는 **다섯뿐**입니다 — 담기 `upsertStockAssets`·`updateOwnedStockAssets`(칸 주인 있는 줄)·`markRemovedStockAssets`,
 *    write-through `applyWrittenCells`(앱이 구글시트에 쓴 줄을 바로 옮겨 적기, 2026-12-18 M3-A),
 *    **앱 DB 가 원본인 예약 칸** `writeReserveRow`(③ W-C, 2026-12-19 — 부르는 곳은 lib/stockReserve/apply.ts 한 곳),
 *    줄 수정·지우기 `writeRowUpdateCells`·`markStockAssetAppDeleted`(③ W-E2 — lib/inventory/rowUpdate.ts 한 곳),
 *    그리고 **앱이 만드는 새 줄** `insertAppStockAsset`(③ W-F1, 2026-12-20 — lib/inventory/createRow.ts 한 곳).
 *
 * 이 파일은 바깥(구글시트·네이버·카톡·works·영업웹)을 **부르지 않습니다**. Supabase 만 씁니다.
 */
import { createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { CATEGORIES } from '@/lib/types';
// 느슨한 자산번호 열쇠(NFKC·공백 전부 뗌·대문자) — 규칙은 그 파일 **한 곳**(정규식 사본 금지)
import { dupAssetKey } from './assetIdDup';
import type { ModelScreenEntry } from './derive';
// 인치 글자 만들기 — 규칙은 itemCatalog.ts 한 곳(사본 금지). 검사(checkInch)는 modelDict.ts 가 합니다.
import { formatInch } from './itemCatalog';
import {
  MODEL_DICT_APP_ROWS,
  MODEL_DICT_LOG_TAG,
  MODEL_DICT_READ_MAX,
  MODEL_DICT_TABLE,
  MODEL_DICT_USE_MIRROR,
} from './itemCatalogConfig';
import {
  INVENTORY_IMPORT_CHUNK,
  INVENTORY_LOG_TAG,
  INVENTORY_MISSING_TABLE_MESSAGE,
  INVENTORY_READ_PAGE,
  STOCK_ASSETS_TABLE,
  STOCK_APP_CREATE_BY,
  STOCK_APP_DELETED_BY,
  STOCK_APP_DUP_CANCEL_BY,
  STOCK_ASSET_ID_MIN,
  STOCK_FIELD_MAX,
  STOCK_IMPORT_BY,
  STOCK_MODEL_FIELD_MAX,
  STOCK_MODEL_ROW_MIN,
  STOCK_MODEL_SCREEN_TABLE,
  STOCK_READ_SETS,
  STOCK_ROW_MAX,
  STOCK_ROW_MIN,
  STOCK_SOURCE_APP,
  STOCK_SOURCE_SHEET,
  STOCK_SYNC_STATE_ID,
  STOCK_SYNC_STATE_TABLE,
  STOCK_WRITE_THROUGH_BY,
} from './config';

// ───────── 칸 ─────────

/**
 * 시트 한 줄에서 담는 값 칸(이 차례가 곧 지문(sheet_fingerprint) 차례 — **순서를 바꾸면 모든 줄이 "바뀜"으로 보입니다**).
 * 여기 없는 칸(status·spec·isNew·malicious·cpuType·storage)은 **읽을 때 계산하는 값**이라 표에 칸이 없습니다.
 */
export const STOCK_VALUE_FIELDS = [
  'asset_id',
  'spec_label',
  'model',
  'brand',
  'location',
  'serial_no',
  'history',
  'screen',
  'sub_item',
  'gubun_code',
  'vga',
  'client_name',
  'end_date',
  'overhaul_date',
  'vendor',
  'purchase_price',
  'usage_class',
  'reserved_by',
  'reserved_at',
  'manager',
  'os',
  'cpu',
  'motherboard',
  'memory',
  'gpu',
  'ssd',
  'hdd',
  'power',
  'case_name',
] as const satisfies readonly (keyof typeof STOCK_FIELD_MAX)[];
export type StockValueField = (typeof STOCK_VALUE_FIELDS)[number];
export type StockAssetValues = Record<StockValueField, string>;

/** '품목항목' 사본의 값 칸(지문 차례도 이것) */
export const STOCK_MODEL_FIELDS = [
  'model_raw',
  'model_key',
  'screen',
  'item',
  'maker',
  'gubun',
  'origin',
  'note',
] as const satisfies readonly (keyof typeof STOCK_MODEL_FIELD_MAX)[];
export type StockModelField = (typeof STOCK_MODEL_FIELDS)[number];
export type StockModelValues = Record<StockModelField, string>;

/** 담기가 넣는 기기 한 줄(id·시각은 DB 가) */
export type NewStockAsset = StockAssetValues & {
  category: string;
  /** 시트 줄 번호 — importFromSheets 의 sheet_row 주석을 꼭 읽을 것(지금은 품목 목록 안 차례) */
  sheet_row: number;
  sheet_fingerprint: string;
};

/** 담기가 넣는 모델 사전 한 줄 */
export type NewModelScreenRow = StockModelValues & {
  sheet_row: number;
  sheet_fingerprint: string;
};

/** 가벼운 읽기(담기 대조·지우기 판정용 — 비고·사양 같은 큰 칸을 안 읽음) */
export type StockAssetKeyRow = {
  id: string;
  category: string;
  /**
   * 시트 줄 번호 — **앱이 만든 줄(③ W-F)은 null** 입니다(SQL 67번 ⓑ 로 not null 을 풀었음).
   * 2026-12-20 W-F0 에서 `number` → `number | null` 로 넓혔습니다: `Number(null)` 이 **0** 이 되어
   * 앱이 만든 줄이 `품목#0` 으로 대조에 섞여 들어가던 것을 막으려고요(lib/inventory/compare.ts).
   */
  sheet_row: number | null;
  asset_id: string;
  sheet_fingerprint: string;
  removed_at: string | null;
  import_run: string | null;
  imported_at: string | null;
  updated_at: string;
};

/** 화면 대조용 전체 읽기 — **비고(history)에 업체명이 섞여 있습니다**(밖으로 내보내지 말 것) */
export type StockAssetRow = StockAssetKeyRow &
  StockAssetValues & {
    source: string;
    updated_by: string;
    created_at: string;
  };

export type ModelScreenRow = StockModelValues & {
  id: string;
  sheet_row: number;
  sheet_fingerprint: string;
  removed_at: string | null;
  import_run: string | null;
  imported_at: string | null;
  updated_at: string;
};

export type StockSyncState = {
  id: string;
  last_attempt_at: string | null;
  last_success_at: string | null;
  last_run_id: string | null;
  last_error_code: string | null;
  last_error: string;
  last_counts: Record<string, unknown>;
  last_tabs: Record<string, unknown>;
  updated_at: string;
};

const KEY_COL_NAMES = [
  'id',
  'category',
  'sheet_row',
  'asset_id',
  'sheet_fingerprint',
  'removed_at',
  'import_run',
  'imported_at',
  'updated_at',
];
const KEY_COLS = KEY_COL_NAMES.join(',');
/** 전체 읽기 = 가벼운 칸 + 값 칸(asset_id 겹침 빼고) + 기록 칸 */
const FULL_COLS = [...new Set([...KEY_COL_NAMES, ...STOCK_VALUE_FIELDS, 'source', 'updated_by', 'created_at'])].join(',');

const MODEL_COLS = [
  'id',
  'sheet_row',
  ...STOCK_MODEL_FIELDS,
  'sheet_fingerprint',
  'removed_at',
  'import_run',
  'imported_at',
  'updated_at',
].join(',');

const STATE_COLS =
  'id,last_attempt_at,last_success_at,last_run_id,last_error_code,last_error,last_counts,last_tabs,updated_at';

/** 자산번호 묶음 조회를 한 번에 보낼 개수(주소 길이·질의 크기) */
const KEY_CHUNK = 100;

// ───────── 오류 ─────────

type PgErr = { code?: string | null; message?: string | null } | null | undefined;

/** 표 오류 — message 는 쉬운 말(값 없음), code 는 DB code 만 */
export class StockStoreError extends Error {
  readonly code: string;
  readonly missingTable: boolean;
  constructor(code: string, message: string, missingTable = false) {
    super(message);
    this.name = 'StockStoreError';
    this.code = code;
    this.missingTable = missingTable;
  }
}

export function isStockStoreError(err: unknown): err is StockStoreError {
  return err instanceof StockStoreError || (err instanceof Error && err.name === 'StockStoreError' && 'code' in err);
}

/** 표가 아직 없음(SQL 57번 전) — 42P01·PGRST205 만. 권한 오류 등은 그냥 오류로 */
export function isMissingStockTable(err: PgErr): boolean {
  return err?.code === '42P01' || err?.code === 'PGRST205';
}

/** 칸이 아직 없음 — 42703/PGRST204 + 낱말 경계 칸 이름일 때만(②③에서 칸이 늘 때 씀) */
export function isMissingStockColumn(err: PgErr, column: string): boolean {
  if (err?.code !== '42703' && err?.code !== 'PGRST204') return false;
  return new RegExp(`\\b${column}\\b`).test(String(err?.message ?? ''));
}

function storeFail(step: string, err: PgErr): StockStoreError {
  const code = String(err?.code ?? 'unknown');
  if (isMissingStockTable(err)) return new StockStoreError(code, INVENTORY_MISSING_TABLE_MESSAGE, true);
  console.warn(`${INVENTORY_LOG_TAG} code=db_error step=${step} pg=${code}`);
  return new StockStoreError(
    code,
    `IT 재고 담기 표를 ${step.startsWith('read') ? '읽지' : '저장하지'} 못했어요(${code}) — 잠시 뒤 다시 해 주세요.`,
  );
}

/** 한 줄 값 때문에 묶음이 거절된 오류(그 묶음만 한 줄씩 다시) — 유일·검사·길이·not null */
const ROW_LEVEL_CODES = new Set(['23505', '23514', '22001', '23502', '22007', '22008', '22P02']);

function admin() {
  if (!isSupabaseConfigured()) {
    throw new StockStoreError('no_config', 'Supabase 설정이 없어요 — 관리자에게 알려 주세요.');
  }
  return createAdminClient();
}

// ───────── 작은 도구 ─────────

async function readPages<R>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: PgErr }>,
  step: string,
): Promise<R[]> {
  const out: R[] = [];
  for (let from = 0; ; from += INVENTORY_READ_PAGE) {
    const { data, error } = await page(from, from + INVENTORY_READ_PAGE - 1);
    if (error) throw storeFail(step, error);
    const rows = (Array.isArray(data) ? data : []) as R[];
    out.push(...rows);
    if (rows.length < INVENTORY_READ_PAGE) return out;
  }
}

function chunks<V>(list: readonly V[], size: number): V[][] {
  const out: V[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** 기기 줄 열쇠 = (품목, 시트 줄 번호) — 담기·지우기 판정이 같이 쓰는 글자 */
export function stockRowKey(category: string, sheetRow: number): string {
  return `${category}\u0000${sheetRow}`;
}

const nowIso = () => new Date().toISOString();

// ───────── 넣기 전 값 검사(DB 검사와 같은 기준 — 넘는 줄은 그 줄만 건너뜀) ─────────

/** 담지 못하는 줄이면 까닭(칸 이름만 — **값은 담지 않음**), 괜찮으면 null */
export function checkStockAssetRow(row: NewStockAsset): { field: string; why: 'too_long' | 'empty' | 'range' } | null {
  if (!CATEGORIES.includes(row.category as (typeof CATEGORIES)[number])) return { field: 'category', why: 'range' };
  if (!Number.isInteger(row.sheet_row) || row.sheet_row < STOCK_ROW_MIN || row.sheet_row > STOCK_ROW_MAX) {
    return { field: 'sheet_row', why: 'range' };
  }
  if (row.asset_id.length < STOCK_ASSET_ID_MIN) return { field: 'asset_id', why: 'empty' };
  for (const f of STOCK_VALUE_FIELDS) {
    if (row[f].length > STOCK_FIELD_MAX[f]) return { field: f, why: 'too_long' };
  }
  if (row.sheet_fingerprint.length > STOCK_FIELD_MAX.sheet_fingerprint) {
    return { field: 'sheet_fingerprint', why: 'too_long' };
  }
  return null;
}

export function checkModelScreenRow(row: NewModelScreenRow): { field: string; why: 'too_long' | 'range' } | null {
  if (!Number.isInteger(row.sheet_row) || row.sheet_row < STOCK_MODEL_ROW_MIN || row.sheet_row > STOCK_ROW_MAX) {
    return { field: 'sheet_row', why: 'range' };
  }
  for (const f of STOCK_MODEL_FIELDS) {
    if (row[f].length > STOCK_MODEL_FIELD_MAX[f]) return { field: f, why: 'too_long' };
  }
  if (row.sheet_fingerprint.length > STOCK_MODEL_FIELD_MAX.sheet_fingerprint) {
    return { field: 'sheet_fingerprint', why: 'too_long' };
  }
  return null;
}

// ───────── 읽기 ─────────

/** 품목별 담긴 줄 수(시트에서 사라진 줄 removed_at 은 빼고) — 건수는 count head 로만 셉니다 */
export async function readStockAssetCount(): Promise<Record<string, number>> {
  const sb = admin();
  const out: Record<string, number> = {};
  for (const category of CATEGORIES) {
    const { count, error } = await sb
      .from(STOCK_ASSETS_TABLE)
      .select('id', { count: 'exact', head: true })
      .eq('category', category)
      .is('removed_at', null);
    if (error) throw storeFail('readStockAssetCount', error);
    out[category] = count ?? 0;
  }
  return out;
}

/** 모델 사전에 담긴 줄 수(사라진 줄 빼고) */
export async function readModelScreenCount(): Promise<number> {
  const sb = admin();
  const { count, error } = await sb
    .from(STOCK_MODEL_SCREEN_TABLE)
    .select('id', { count: 'exact', head: true })
    .is('removed_at', null);
  if (error) throw storeFail('readModelScreenCount', error);
  return count ?? 0;
}

export type StockReadOpts = {
  /** 이 품목만(안 주면 전부) */
  categories?: readonly string[];
  /** 시트에서 사라진 줄(removed_at 있는 줄)도 같이 */
  includeRemoved?: boolean;
};

/**
 * 가벼운 칸만 끝까지(담기 대조·지우기 판정) — 비고·사양 같은 큰 칸을 안 읽어 전송량이 작습니다.
 */
export async function readStockAssetKeys(opts: StockReadOpts = {}): Promise<StockAssetKeyRow[]> {
  const sb = admin();
  const cats = opts.categories;
  return readPages<StockAssetKeyRow>((from, to) => {
    let q = sb.from(STOCK_ASSETS_TABLE).select(KEY_COLS);
    if (cats && cats.length) q = q.in('category', [...cats]);
    if (!opts.includeRemoved) q = q.is('removed_at', null);
    return q.order('category', { ascending: true }).order('sheet_row', { ascending: true }).range(from, to);
  }, 'readStockAssetKeys');
}

/** 담기 전용 가벼운 지문 줄 — 칸 다섯(category·sheet_row·sheet_fingerprint·asset_id + 사라짐 판정용 removed_at) + (SQL 67번 뒤) 칸 주인 둘 */
export type StockDigestRow = {
  category: string;
  /** 앱이 만든 줄은 null(SQL 67번 ⓑ 뒤에만 생김 — 그 전에는 늘 숫자) */
  sheet_row: number | null;
  sheet_fingerprint: string;
  asset_id: string;
  removed_at: string | null;
  /** 앱이 원본인 칸 이름들(SQL 67번 전·`ownerAware` 가 아니면 없음 = 빈 목록으로 봄) */
  app_fields?: string[] | null;
  /** 앱에서 지운 때(SQL 67번 전·`ownerAware` 가 아니면 없음) */
  app_deleted_at?: string | null;
};

const DIGEST_COLS = 'category,sheet_row,sheet_fingerprint,asset_id,removed_at';
/** 칸 주인 판정까지 읽을 때(SQL 67번 뒤) */
const DIGEST_OWNER_COLS = `${DIGEST_COLS},app_fields,app_deleted_at`;

/**
 * 칸 주인 칸(SQL 67번 ⓐⓒ)이 DB 에 있는가 — **작은 질의 하나**(1줄)로 확인합니다. 담기 한 번에 한 번만 부르세요.
 *  - 있으면 true / 칸 없음(42703·PGRST204 + 칸 이름 낱말 경계)이면 false → 호출자가 **옛 모양 그대로** 돕니다.
 *  - 그 밖 오류(권한·연결)는 **던집니다** — 모르는 채로 옛 모양으로 가면 앱이 만든 줄을 쓸어낼 수 있어서입니다.
 */
export async function probeStockOwnerColumns(): Promise<boolean> {
  const sb = admin();
  const { error } = await sb.from(STOCK_ASSETS_TABLE).select('app_fields,app_deleted_at').limit(1);
  if (!error) return true;
  if (isMissingStockColumn(error, 'app_fields') || isMissingStockColumn(error, 'app_deleted_at')) return false;
  throw storeFail('probeStockOwnerColumns', error);
}

/**
 * 담기가 지문 비교에 쓰는 가벼운 읽기(2026-12-17 M0-D) — 필요한 칸만, 1,000줄 페이지로 끝까지.
 * (readStockAssetKeys 는 id·import_run 같은 칸까지 읽어 무겁고 다른 곳이 쓰므로 그대로 둠.
 *  removed_at 은 "사라짐 표시가 있으면 지문이 같아도 다시 쓴다" 판정에 필요해서 더함.)
 *
 * `ownerAware: true`(2026-12-19 W-A3) 이면 칸 주인 둘(app_fields·app_deleted_at)도 같이 읽습니다 —
 * **SQL 67번 뒤에만** 넘기세요(`probeStockOwnerColumns()` 가 true 일 때). 안 넘기면 예전과 글자까지 같음.
 */
export async function readStockAssetDigests(
  opts: { categories?: readonly string[]; ownerAware?: boolean } = {},
): Promise<StockDigestRow[]> {
  const sb = admin();
  const cats = opts.categories;
  const cols = opts.ownerAware ? DIGEST_OWNER_COLS : DIGEST_COLS;
  return readPages<StockDigestRow>((from, to) => {
    let q = sb.from(STOCK_ASSETS_TABLE).select(cols);
    if (cats && cats.length) q = q.in('category', [...cats]);
    return q.order('category', { ascending: true }).order('sheet_row', { ascending: true }).range(from, to);
  }, 'readStockAssetDigests');
}

/**
 * 담긴 기기 줄 전부(대조 화면) — 칸 이름을 적어 읽고, 1,000줄 잘림 없이 페이지로 끝까지.
 * `assetIds` 를 주면 그 번호만(겹친 번호 확인 — 같은 번호가 여러 줄 나올 수 있음).
 */
export async function readStockAssets(opts: StockReadOpts & { assetIds?: readonly string[] } = {}): Promise<StockAssetRow[]> {
  const sb = admin();
  const cats = opts.categories;
  if (opts.assetIds) {
    const ids = [...new Set(opts.assetIds.filter(Boolean))];
    if (!ids.length) return [];
    const out: StockAssetRow[] = [];
    for (const part of chunks(ids, KEY_CHUNK)) {
      out.push(
        ...(await readPages<StockAssetRow>((from, to) => {
          let q = sb.from(STOCK_ASSETS_TABLE).select(FULL_COLS).in('asset_id', part);
          if (cats && cats.length) q = q.in('category', [...cats]);
          if (!opts.includeRemoved) q = q.is('removed_at', null);
          return q.order('category', { ascending: true }).order('sheet_row', { ascending: true }).range(from, to);
        }, 'readStockAssets')),
      );
    }
    return out;
  }
  return readPages<StockAssetRow>((from, to) => {
    let q = sb.from(STOCK_ASSETS_TABLE).select(FULL_COLS);
    if (cats && cats.length) q = q.in('category', [...cats]);
    if (!opts.includeRemoved) q = q.is('removed_at', null);
    return q.order('category', { ascending: true }).order('sheet_row', { ascending: true }).range(from, to);
  }, 'readStockAssets');
}

/**
 * 칸 묶음으로 **좁혀** 읽을 때 고를 수 있는 칸 이름 — 값 칸 + 줄 열쇠 둘.
 * (같은 목록이 lib/inventory/config.ts 의 `STOCK_READ_SETS` 에도 쓰입니다. 그 파일은 **import 0** 이어야 해서
 *  타입을 거기서 따로 적어 두었습니다 — 칸을 더하면 두 곳 다 보세요.)
 */
export type StockReadColumn = StockValueField | 'category' | 'sheet_row';

/**
 * 칸 묶음으로 좁혀 읽은 줄 — **고른 칸만** 들어 있습니다(안 고른 칸은 `undefined`).
 * 그대로 `lib/inventory/dbAsset.ts dbAssetToAsset` 에 넣을 수 있습니다(빈 칸 = 시트가 빈칸일 때와 같은 값).
 */
export type StockAssetPartialRow = Partial<StockAssetRow> & { category: string };

/** 좁혀 읽어도 늘 같이 읽는 칸 — 품목(줄을 가르는 열쇠)과 사라짐 표시(한 번 더 거르는 안전핀) */
const ALWAYS_COLS: readonly string[] = ['category', 'removed_at'];

/**
 * **화면이 쓰는 칸만** 끝까지 읽기(2026-12-18 M1) — 읽기 입구 `readSource.readInventoryAssets` 가 부릅니다.
 *
 * 왜 따로 만들었나: `readStockAssets` 는 값 칸을 **전부**(오버홀 펼침 OS·CPU·메인보드 … 와 금액까지) 읽어
 * 2,900줄이면 한 번에 몇 MB 입니다. Supabase 전송량은 영업웹·택배와 **한 통(월 250GB)**을 쓰므로,
 * 목록 화면은 `lib/inventory/config.ts STOCK_READ_SETS` 의 묶음으로 좁혀 읽습니다(설계 R12 · §4-6).
 * `readStockAssets` 는 `/inventory-migration` 대조가 쓰므로 **그대로 둡니다.**
 *
 * 규칙은 다른 읽기와 같음 — `select('*')` 금지(칸 이름을 적어 보냄) · 1,000줄 페이지로 끝까지 ·
 * 사라진 줄(removed_at)은 기본으로 뺌 · 차례는 품목 → 시트 줄 번호.
 *
 * `assetIds` 를 주면 **그 자산번호 줄만** 읽습니다(2026-12-18 M3 — 자산 이력·외부AS 처럼 한두 대만 찾는 길).
 * 글자 그대로 견줍니다(대소문자·공백을 안 맞춰 줌 — 구글시트 `findAssetsInSheets` 와 **같은 규칙**).
 * 같은 번호가 여러 줄일 수 있어 **여러 줄이 올 수 있습니다** — 어느 줄을 고를지는 부르는 쪽(readSource)이 정합니다.
 */
export async function readStockAssetsFields(
  columns: readonly StockReadColumn[],
  opts: StockReadOpts & { assetIds?: readonly string[] } = {},
): Promise<StockAssetPartialRow[]> {
  const sb = admin();
  const cats = opts.categories;
  const cols = [...new Set([...ALWAYS_COLS, ...columns])].join(',');
  const page = (ids: readonly string[] | null) =>
    readPages<StockAssetPartialRow>((from, to) => {
      let q = sb.from(STOCK_ASSETS_TABLE).select(cols);
      if (ids) q = q.in('asset_id', [...ids]);
      if (cats && cats.length) q = q.in('category', [...cats]);
      if (!opts.includeRemoved) q = q.is('removed_at', null);
      // order 는 고르지 않은 칸으로도 됩니다(sheet_row 가 'count' 묶음엔 없음)
      return q.order('category', { ascending: true }).order('sheet_row', { ascending: true }).range(from, to);
    }, 'readStockAssetsFields');

  if (!opts.assetIds) return page(null);
  const ids = [...new Set(opts.assetIds.filter(Boolean))];
  if (!ids.length) return [];
  const out: StockAssetPartialRow[] = [];
  // 한 번에 보내는 번호 수를 끊음(주소가 너무 길어지지 않게 — readStockAssets 와 같은 크기)
  for (const part of chunks(ids, KEY_CHUNK)) out.push(...(await page(part)));
  return out;
}

/** 모델 사전 전부(작은 표 — 담기 대조와 ③ 인치 찾기가 같이 씀). 사라진 줄도 같이 주려면 includeRemoved */
export async function readModelScreenRows(opts: { includeRemoved?: boolean } = {}): Promise<ModelScreenRow[]> {
  const sb = admin();
  return readPages<ModelScreenRow>((from, to) => {
    const q = sb.from(STOCK_MODEL_SCREEN_TABLE).select(MODEL_COLS);
    return (opts.includeRemoved ? q : q.is('removed_at', null))
      .order('sheet_row', { ascending: true })
      .range(from, to);
  }, 'readModelScreenRows');
}

// ───────── 담기 상태 한 줄 ─────────

/** 담기 상태 한 줄('main') — 줄이 없으면 null(SQL 은 했는데 줄이 지워진 경우) */
export async function readSyncState(): Promise<StockSyncState | null> {
  const sb = admin();
  const { data, error } = await sb
    .from(STOCK_SYNC_STATE_TABLE)
    .select(STATE_COLS)
    .eq('id', STOCK_SYNC_STATE_ID)
    .maybeSingle();
  if (error) throw storeFail('readSyncState', error);
  return (data as StockSyncState | null) ?? null;
}

export type SyncStatePatch = Partial<Omit<StockSyncState, 'id' | 'updated_at'>>;

/** 상태 줄 갱신(줄이 없으면 만들어 넣음) — 보낸 칸만 바꿉니다 */
export async function writeSyncState(patch: SyncStatePatch): Promise<void> {
  const sb = admin();
  const { error } = await sb
    .from(STOCK_SYNC_STATE_TABLE)
    .upsert({ id: STOCK_SYNC_STATE_ID, ...patch }, { onConflict: 'id' });
  if (error) throw storeFail('writeSyncState', error);
}

export type ClaimResult = { kind: 'claimed'; row: StockSyncState } | { kind: 'skipped'; row: StockSyncState | null };

/**
 * 담기 겹침 막기 — 상태 줄의 last_attempt_at 을 **조건부 update** 로 한 명만 차지합니다
 * (공지·ITAS 가져오기와 같은 방식). gapMs 안에 이미 누가 차지했으면 skipped(오류 아님).
 *
 * 표에 '지금 도는 중' 칸이 없어서, 담기가 끝나기 전에 끊기면 **다음 차지는 gapMs 가 지난 뒤**에 됩니다
 * (사람이 누르는 길은 INVENTORY_IMPORT_FORCE_GAP_MS 라 금방 풀립니다).
 */
export async function claimStockImportRun(gapMs: number): Promise<ClaimResult> {
  const sb = admin();
  const now = Date.now();
  const cutoff = new Date(now - gapMs).toISOString();
  const claim = await sb
    .from(STOCK_SYNC_STATE_TABLE)
    .update({ last_attempt_at: new Date(now).toISOString() })
    .eq('id', STOCK_SYNC_STATE_ID)
    .or(`last_attempt_at.is.null,last_attempt_at.lt."${cutoff}"`)
    .select(STATE_COLS);
  if (claim.error) throw storeFail('claimStockImportRun', claim.error);
  const got = ((claim.data ?? []) as StockSyncState[])[0];
  if (got) return { kind: 'claimed', row: got };

  // 못 차지함 — 줄이 있어서(다른 담기가 방금 돌았음)인지, 줄 자체가 없어서인지 가립니다
  const { data, error } = await sb
    .from(STOCK_SYNC_STATE_TABLE)
    .select(STATE_COLS)
    .eq('id', STOCK_SYNC_STATE_ID)
    .maybeSingle();
  if (error) throw storeFail('claimStockImportRun', error);
  if (data) return { kind: 'skipped', row: data as StockSyncState };

  // SQL 은 했는데 상태 줄이 없음 → 만들고 진행(동시에 만들면 한쪽만 — id 가 기본키)
  const ins = await sb
    .from(STOCK_SYNC_STATE_TABLE)
    .upsert({ id: STOCK_SYNC_STATE_ID, last_attempt_at: new Date(now).toISOString() }, { onConflict: 'id', ignoreDuplicates: true })
    .select(STATE_COLS);
  if (ins.error) throw storeFail('claimStockImportRun', ins.error);
  const made = ((ins.data ?? []) as StockSyncState[])[0];
  return made ? { kind: 'claimed', row: made } : { kind: 'skipped', row: null };
}

// ───────── 쓰기(담기) ─────────

export type StockWriteFail = { category: string; sheet_row: number; code: string; field: string };
export type StockWriteOutcome = {
  /** 실제로 DB 에 넣거나 고친 줄 수 */
  written: number;
  /** 담지 못한 줄(값·길이 때문) — **자산번호·값은 담지 않고 칸 이름만** */
  failed: StockWriteFail[];
};

function assetPayload(row: NewStockAsset, runId: string, at: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const f of STOCK_VALUE_FIELDS) values[f] = row[f];
  return {
    ...values,
    category: row.category,
    sheet_row: row.sheet_row,
    sheet_fingerprint: row.sheet_fingerprint,
    // ③ 전에는 전부 'sheet' 입니다. 앱이 만든 줄('app')이 생기면 담기가 그 줄을 덮지 않게 이 자리부터 다시 볼 것.
    source: STOCK_SOURCE_SHEET,
    import_run: runId,
    imported_at: at,
    // 시트에 다시 나타난 줄은 "사라짐" 표시를 지웁니다
    removed_at: null,
    updated_by: STOCK_IMPORT_BY,
  };
}

/**
 * 기기 줄 묶음 넣기(있으면 고침) — 열쇠 (category, sheet_row).
 * **보내는 줄마다 칸 이름이 똑같아야** PostgREST 묶음 upsert 가 칸을 섞지 않습니다(assetPayload 한 곳에서 만듦).
 */
export async function upsertStockAssets(rows: readonly NewStockAsset[], runId: string): Promise<StockWriteOutcome> {
  const out: StockWriteOutcome = { written: 0, failed: [] };
  const ok: NewStockAsset[] = [];
  for (const row of rows) {
    const bad = checkStockAssetRow(row);
    if (bad) out.failed.push({ category: row.category, sheet_row: row.sheet_row, code: bad.why, field: bad.field });
    else ok.push(row);
  }
  if (!ok.length) return out;

  const sb = admin();
  const at = nowIso();
  for (const part of chunks(ok, INVENTORY_IMPORT_CHUNK)) {
    const { error } = await sb
      .from(STOCK_ASSETS_TABLE)
      .upsert(part.map((r) => assetPayload(r, runId, at)), { onConflict: 'category,sheet_row' });
    if (!error) {
      out.written += part.length;
      continue;
    }
    if (!ROW_LEVEL_CODES.has(String(error.code ?? ''))) throw storeFail('upsertStockAssets', error);
    // 한 줄 값 때문에 묶음이 거절됨 → 그 묶음만 한 줄씩(어느 줄인지 가려내기)
    for (const r of part) {
      const one = await sb.from(STOCK_ASSETS_TABLE).upsert([assetPayload(r, runId, at)], { onConflict: 'category,sheet_row' });
      if (!one.error) out.written += 1;
      else if (ROW_LEVEL_CODES.has(String(one.error.code ?? ''))) {
        out.failed.push({ category: r.category, sheet_row: r.sheet_row, code: String(one.error.code ?? 'unknown'), field: '' });
      } else throw storeFail('upsertStockAssets', one.error);
    }
  }
  return out;
}

/**
 * **칸 주인이 있는 줄만** 한 줄씩 고치기(2026-12-19 W-A3) — `excludeFields` 에 든 칸은 **시트 값으로 덮지 않습니다**
 * (앱이 원본인 칸). 묶음 upsert 는 줄마다 칸을 달리 보낼 수 없어서 이 줄들만 따로 다룹니다(운영: 당분간 0줄).
 * 열쇠 (category, sheet_row) 로 **update 만**(없는 줄을 새로 만들지 않음 — 주인이 있다는 건 줄이 이미 있다는 뜻).
 * 앱이 지운 줄은 부르는 쪽이 아예 안 넘깁니다.
 */
export async function updateOwnedStockAssets(
  items: readonly { row: NewStockAsset; excludeFields: readonly string[] }[],
  runId: string,
): Promise<StockWriteOutcome> {
  const out: StockWriteOutcome = { written: 0, failed: [] };
  if (!items.length) return out;
  const sb = admin();
  const at = nowIso();
  for (const { row, excludeFields } of items) {
    const bad = checkStockAssetRow(row);
    if (bad) {
      out.failed.push({ category: row.category, sheet_row: row.sheet_row, code: bad.why, field: bad.field });
      continue;
    }
    const payload = assetPayload(row, runId, at);
    for (const f of excludeFields) delete payload[f];
    const { error } = await sb
      .from(STOCK_ASSETS_TABLE)
      .update(payload)
      .eq('category', row.category)
      .eq('sheet_row', row.sheet_row);
    if (!error) {
      out.written += 1;
      continue;
    }
    if (ROW_LEVEL_CODES.has(String(error.code ?? ''))) {
      out.failed.push({ category: row.category, sheet_row: row.sheet_row, code: String(error.code ?? 'unknown'), field: '' });
    } else throw storeFail('updateOwnedStockAssets', error);
  }
  return out;
}

export type RemovedOutcome = { removed: number; byCategory: Record<string, number> };

/**
 * 이번 담기에서 **안 보인 줄**에 removed_at 을 찍습니다(진짜 삭제 없음).
 *
 * `categories` 에는 **이번에 읽기에 성공한 품목만** 넘기세요 — 못 읽은 탭 줄은 한 줄도 건드리면 안 됩니다
 * (빈 목록으로 지우면 대수가 조용히 모자랍니다 — SQL 머리 주석 1번).
 * `seenKeys` 는 stockRowKey(품목, 줄 번호) 모음입니다.
 */
export async function markRemovedStockAssets(
  runId: string,
  seenKeys: ReadonlySet<string>,
  categories: readonly string[],
  /**
   * 2026-12-19 W-A3 — true 면 **앱이 만든 줄(sheet_row 가 null)** 과 **앱에서 지운 줄(app_deleted_at)** 을 쓸어내기에서 뺍니다.
   * **SQL 67번 뒤에만** true 로 넘기세요(`probeStockOwnerColumns()`). 안 넘기면 예전과 글자까지 같음.
   */
  opts: { ownerAware?: boolean } = {},
): Promise<RemovedOutcome> {
  const out: RemovedOutcome = { removed: 0, byCategory: {} };
  if (!categories.length) return out;
  const sb = admin();
  const ownerAware = Boolean(opts.ownerAware);
  const alive = await readPages<{ id: string; category: string; sheet_row: number | null; app_deleted_at?: string | null }>(
    (from, to) =>
      sb
        .from(STOCK_ASSETS_TABLE)
        .select(ownerAware ? 'id,category,sheet_row,app_deleted_at' : 'id,category,sheet_row')
        .in('category', [...categories])
        .is('removed_at', null)
        .order('category', { ascending: true })
        .order('sheet_row', { ascending: true })
        .range(from, to),
    'readStockAssetKeys',
  );
  const gone = alive.filter((r) => {
    // 앱이 만든·앱이 지운 줄은 시트에 없는 게 정상 — 쓸어내지 않음
    if (ownerAware && (r.sheet_row == null || r.app_deleted_at)) return false;
    return r.sheet_row != null && !seenKeys.has(stockRowKey(r.category, r.sheet_row));
  });
  if (!gone.length) return out;

  const at = nowIso();
  for (const part of chunks(gone, INVENTORY_IMPORT_CHUNK)) {
    const { error } = await sb
      .from(STOCK_ASSETS_TABLE)
      .update({ removed_at: at, import_run: runId, imported_at: at, updated_by: STOCK_IMPORT_BY })
      .in('id', part.map((r) => r.id));
    if (error) throw storeFail('markRemovedStockAssets', error);
    out.removed += part.length;
    for (const r of part) out.byCategory[r.category] = (out.byCategory[r.category] ?? 0) + 1;
  }
  return out;
}

// ───────── 쓰기(write-through — 앱이 구글시트에 쓴 줄을 앱 DB 에도 바로) ─────────
//
// 설계 docs/tasks/2026-12-17-inventory-read-from-db.md §4-3(가)·R5 · 스위치 config.ts INVENTORY_WRITE_THROUGH.
// **it_stock_assets 에 쓰는 길은 담기(upsertStockAssets·markRemovedStockAssets)와 이 함수뿐입니다** —
// 다른 파일에서 이 표에 직접 쓰지 마세요. 부르는 곳은 lib/inventory/writeThrough.ts 한 곳(거기서 예외를 다 받아 냅니다).

/** write-through 가 고치는 칸(쓴 칸만) — 값은 **시트에 실제로 쓴 글자**여야 합니다 */
export type StockCellPatch = Partial<Record<StockValueField, string>>;

/**
 * written = 한 줄을 고치거나 넣음 · no_row = 그 열쇠로 살아 있는 줄을 못 찾음(다음 담기가 맞춤) ·
 * nothing = 보낼 값이 없거나 값이 DB 검사에 걸려 **아무것도 안 함**
 */
export type ApplyWrittenOutcome = 'written' | 'no_row' | 'nothing';

/**
 * 앱이 구글시트에 **확실히 쓴 뒤** 그 한 줄을 앱 DB 에도 같이 적기.
 *
 * 지키는 것
 *  - 열쇠는 **(category, sheet_row)** — 자산번호로 찾지 않습니다(겹친 번호가 있어 남의 기기를 고침).
 *    `expectAssetId` 를 주면 그 줄의 자산번호까지 같을 때만 고칩니다(줄이 밀렸을 때의 안전핀).
 *  - **쓴 칸만** 고치고 나머지 칸은 그대로 둡니다. 같이 적는 것은 `sheet_fingerprint=''`(→ 다음 담기가 이 줄을
 *    **반드시** 다시 씀)과 `updated_by='앱쓰기'` 뿐이고, `source` 는 'sheet' 그대로입니다.
 *  - **읽을 때 계산하는 칸(상태·사양 등급·새기기 …)은 표에 칸이 없어 적을 것이 없습니다.**
 *  - 사라진 줄(removed_at)은 **되살리지 않습니다** — 고치기는 살아 있는 줄만(created 일 때만 되살림).
 *  - 값이 DB 검사(길이)에 걸리면 **한 칸도 안 씁니다**(반쯤 쓰지 않음) — 다음 담기가 맞춥니다.
 *
 * `created: true` = 앱이 시트 맨 아래에 **방금 만든 줄**. 그 열쇠에 옛 줄(사라짐 표시)이 남아 있을 수 있어
 * 값 칸을 **전부**(모르는 칸은 빈 글자로) 적어 옛 기기 값이 섞이지 않게 합니다.
 */
export async function applyWrittenCells(input: {
  category: string;
  sheetRow: number;
  /** 시트에서 방금 읽은 그 줄의 자산번호(고치기 때 안전핀) */
  expectAssetId?: string;
  values: StockCellPatch;
  /** 앱이 방금 만든 새 줄이면 true(넣기) */
  created?: boolean;
}): Promise<ApplyWrittenOutcome> {
  const category = String(input.category ?? '');
  const sheetRow = input.sheetRow;
  if (!CATEGORIES.includes(category as (typeof CATEGORIES)[number])) return 'nothing';
  if (!Number.isInteger(sheetRow) || sheetRow < STOCK_ROW_MIN || sheetRow > STOCK_ROW_MAX) return 'nothing';

  // 값 고르기 — 아는 칸만, 길이가 넘으면 **아무것도 안 함**
  const values: Record<string, string> = {};
  for (const f of STOCK_VALUE_FIELDS) {
    const v = input.values[f];
    if (v === undefined) continue;
    const t = String(v);
    if (t.length > STOCK_FIELD_MAX[f]) return 'nothing';
    values[f] = t;
  }
  if (!input.created && Object.keys(values).length === 0) return 'nothing';

  const sb = admin();
  const common = { sheet_fingerprint: '', updated_by: STOCK_WRITE_THROUGH_BY };

  if (input.created) {
    // 값 칸을 전부 채움(모르는 칸 = 빈 글자) — 옛 줄이 같은 열쇠에 남아 있어도 값이 섞이지 않게
    const full: Record<string, string> = {};
    for (const f of STOCK_VALUE_FIELDS) full[f] = values[f] ?? '';
    if (full.asset_id.length < STOCK_ASSET_ID_MIN) return 'nothing';
    const { error } = await sb.from(STOCK_ASSETS_TABLE).upsert(
      { ...full, ...common, category, sheet_row: sheetRow, source: STOCK_SOURCE_SHEET, removed_at: null },
      { onConflict: 'category,sheet_row' },
    );
    if (error) throw storeFail('applyWrittenCells', error);
    return 'written';
  }

  let q = sb
    .from(STOCK_ASSETS_TABLE)
    .update({ ...values, ...common })
    .eq('category', category)
    .eq('sheet_row', sheetRow)
    .is('removed_at', null);
  const expect = String(input.expectAssetId ?? '');
  if (expect) q = q.eq('asset_id', expect);
  const { data, error } = await q.select('id');
  if (error) throw storeFail('applyWrittenCells', error);
  return (Array.isArray(data) ? data.length : 0) > 0 ? 'written' : 'no_row';
}

// ───────── 예약 칸(예약자·예약일)이 **앱 DB 원본** — ③ W-C (2026-12-19) ─────────
//
// 설계 docs/tasks/2026-12-19-inventory-write-to-db.md §4 W-C · 검사실(연동희) 착수 전 검사.
// 부르는 곳은 **lib/stockReserve/apply.ts 한 곳**(IT 화면 서버 액션·영업웹 쓰기 창구가 같이 쓰는 한 길)이고,
// 갈래(시트냐 앱 DB 냐)도 거기서만 집니다 — 화면·라우트가 `INVENTORY_WRITE_SOURCE` 를 직접 보지 않습니다.
//
// 시트 길(sheets.ts readReservationRow·writeReservation)에서 **사라지는 것**(시트에만 있던 것):
//   머리줄 글자 정확 일치 검사 · 줄 번호 색인 · 쓰기 직전 줄 재확인 · 스냅샷 WeakMap · RAW/USER_ENTERED ·
//   수식 칸 검사(앱 DB 는 늘 false) · 한 칸씩 두 번 쓰기와 그 중간 상태(completed 0/1) · 429 한도.
// 시트 길에서 **그대로 옮겨 온 것**:
//   ★ 걸기는 예약자가 비었을 때만(남의 예약을 덮지 않음) · ★ 풀기는 방금 읽은 그 예약자일 때만 ·
//   ★ 날짜만 남은 줄 정리(C14) · 이름 다듬기·50자·제어문자 막기(그건 부르는 쪽에서 — 여기는 길이만 봄) ·
//   "열쇠를 다시 확인한다 · 바꾸려는 칸만 쓴다 · 계산 칸은 안 쓴다".
// 시트에는 없던 **더 강해진 것**: 두 칸을 **한 문장**에서 조건부로 쓰므로 읽기~쓰기 틈이 아예 없고,
//   날짜만 써진 반쪽 상태가 생길 수 없습니다.
//
// ★ 꼭 지킬 것
//  1) 줄 지정은 **반드시 `id`** — 자산번호(겹친 번호 12건)·(category, sheet_row)(앱이 만든 줄은 비어 있음)로 찾지 말 것.
//  2) **`app_fields` 에 'reserved_by'·'reserved_at' 을 같은 문장에서** 넣습니다 — 안 넣으면 다음 담기(10분)가
//     시트의 빈 예약 칸으로 덮어 **예약이 조용히 사라집니다**. 그래서 칸이 없으면(SQL 67번 전) **아예 안 씁니다**.
//  3) `app_fields` 는 **중복 없이 합치기** — 걸기에서 넣은 주인을 풀기에서 지우지 않습니다(옛 예약 줄은 비어 있을 수 있음).
//  4) `sheet_fingerprint=''` + `updated_by` 는 write-through(`applyWrittenCells`)와 **같은 규약**.

/** 예약 길이 쓰는 두 칸 — `app_fields`(칸 주인)에 넣는 이름과 같습니다 */
const RESERVE_VALUE_FIELDS = ['reserved_by', 'reserved_at'] as const satisfies readonly StockValueField[];

/** `app_fields` 에 들어갈 수 있는 이름(DB 검사가 받는 29개) — 모르는 이름은 읽을 때 버립니다 */
const VALUE_FIELD_SET: ReadonlySet<string> = new Set(STOCK_VALUE_FIELDS);

/** 자산번호 열쇠 = 앞뒤 공백 빼고 대문자 — 시트 길 `rowOf`(정확히 → 대문자 비교)와 **같은 결과** */
function assetIdKey(v: unknown): string {
  return String(v ?? '').trim().toUpperCase();
}

/** 예약 길이 읽은 줄 하나(쓰기 전 모습) — lib/inventory/sheets.ts `ReservationTarget` 의 앱 DB 짝 */
export type ReserveDbRow = {
  /** 줄 id — 조건부 update 는 **반드시 이 값으로**(위 ★1) */
  id: string;
  /** `lib/inventory/dbAsset.ts dbAssetToAsset` 에 그대로 넣을 수 있는 값 칸(`STOCK_READ_SETS.list` 묶음) */
  values: StockAssetPartialRow;
  /** 지금 예약자·예약일 **원문** — 조건부 update 의 조건에 **그대로** 씁니다(다듬지 말 것) */
  reservedByRaw: string;
  reservedAtRaw: string;
  /** 이 줄에서 앱이 원본인 칸 이름(아는 값 칸만) */
  appFields: string[];
};

export type ReserveDbReadResult =
  | { kind: 'ok'; row: ReserveDbRow }
  | { kind: 'not_found' }
  /** 같은 자산번호가 두 줄 이상 — 어느 줄인지 못 골라 **아무것도 안 씁니다**(③ 전에 겹침을 0 으로 만들어야 하는 까닭) */
  | { kind: 'duplicate'; rows: number }
  /** 표가 없음(SQL 57번 전) 또는 칸 주인 칸이 없음(SQL 67번 전) — 앱 DB 쓰기 길을 쓰면 안 되는 상태 */
  | { kind: 'no_table' }
  | { kind: 'failed'; code: string };

/**
 * 예약 길의 줄 읽기(앱 DB) — 그 품목 탭에서 자산번호 하나.
 * 사라진 줄(`removed_at`)·앱에서 지운 줄(`app_deleted_at`)은 **없는 것으로** 봅니다(쓰기 조건과 같은 거르기).
 * 예외를 던지지 않습니다 — 결과로 돌려줍니다(부르는 쪽 apply.ts 와 같은 방식).
 */
export async function readReserveRow(category: string, assetId: string): Promise<ReserveDbReadResult> {
  const key = assetIdKey(assetId);
  if (!key) return { kind: 'not_found' };
  let sb: ReturnType<typeof createAdminClient>;
  try {
    sb = admin();
  } catch {
    return { kind: 'failed', code: 'no_config' };
  }
  // 값 칸은 목록 묶음 그대로 — 상태 판정(위치·비고)·구분·사양·모델·예약까지 다 들어 있습니다(config.ts STOCK_READ_SETS 주석)
  const cols = [...new Set(['id', 'app_fields', 'removed_at', ...STOCK_READ_SETS.list])].join(',');
  // 시트 길 rowOf 가 대소문자를 안 가려서 같게 맞춤(담긴 값은 앞뒤 공백이 이미 떼어져 있음)
  const raw = String(assetId ?? '').trim();
  const variants = [...new Set([raw, raw.toUpperCase(), raw.toLowerCase()])];
  let data: unknown;
  let error: PgErr;
  try {
    const res = await sb
      .from(STOCK_ASSETS_TABLE)
      .select(cols)
      .eq('category', category)
      .in('asset_id', variants)
      .is('removed_at', null)
      .is('app_deleted_at', null)
      .order('sheet_row', { ascending: true })
      .limit(5);
    data = res.data;
    error = res.error;
  } catch {
    return { kind: 'failed', code: 'network' };
  }
  if (error) {
    if (isMissingStockTable(error)) return { kind: 'no_table' };
    // SQL 67번 전 — 칸 주인을 못 적으므로 앱 DB 에 쓰면 다음 담기가 덮습니다 → 쓰기 길이 거절하게 'no_table'
    if (isMissingStockColumn(error, 'app_fields') || isMissingStockColumn(error, 'app_deleted_at')) return { kind: 'no_table' };
    const code = String(error?.code ?? 'unknown');
    console.warn(`${INVENTORY_LOG_TAG} code=db_error step=readReserveRow pg=${code}`);
    return { kind: 'failed', code };
  }
  type Raw = StockAssetPartialRow & { id?: string | null; app_fields?: string[] | null };
  const rows = (Array.isArray(data) ? data : []) as Raw[];
  const hit = rows.filter((r) => assetIdKey(r.asset_id) === key);
  if (hit.length === 0) return { kind: 'not_found' };
  if (hit.length > 1) return { kind: 'duplicate', rows: hit.length };

  const r = hit[0];
  // 칸 이름을 적어 옮겨 담음(펼치기 금지) — id·app_fields 가 Asset 쪽으로 새어 나가지 않게
  const values: Record<string, unknown> = {};
  for (const c of STOCK_READ_SETS.list) values[c] = (r as unknown as Record<string, unknown>)[c];
  // 품목은 상태·구분·사양 판정의 바탕이라 비면 안 됩니다(읽을 때 쓴 값으로 한 번 더 못 박음)
  values.category = String(r.category ?? category);
  return {
    kind: 'ok',
    row: {
      id: String(r.id ?? ''),
      values: values as StockAssetPartialRow,
      reservedByRaw: r.reserved_by == null ? '' : String(r.reserved_by),
      reservedAtRaw: r.reserved_at == null ? '' : String(r.reserved_at),
      appFields: Array.isArray(r.app_fields) ? r.app_fields.filter((f) => VALUE_FIELD_SET.has(f)) : [],
    },
  };
}

/** 예약 쓰기 한 번 — 걸기(set) · 풀기(clear) · 날짜만 정리(date_only) */
export type ReserveDbOp =
  | { kind: 'set'; by: string; date: string }
  | { kind: 'clear' }
  | { kind: 'date_only' };

export type ReserveDbWriteResult =
  | { kind: 'written' }
  /** 조건이 안 맞아 **한 줄도 안 바뀜**(그 사이 누가 바꿈 · 줄이 사라짐) — **확실히 안 씀** */
  | { kind: 'conflict' }
  | { kind: 'no_table' }
  /** DB 가 문장을 거절 — **확실히 안 씀**(되돌아감) */
  | { kind: 'failed'; code: string }
  /** 응답을 못 받음(끊김·시간 초과) — 썼는지 **모름** */
  | { kind: 'uncertain' };

/**
 * 예약 칸 쓰기(앱 DB) — **조건부 update 한 문장**.
 *  - 걸기: `reserved_by` 가 **방금 읽은 그 값**(= 빈 글자)일 때만 → 남의 예약을 덮지 않습니다.
 *  - 풀기: `reserved_by` 가 **방금 읽은 그 예약자 원문**일 때만(`expectBy` 일치는 planReservation 이 먼저 봄).
 *  - 날짜만 정리: 예약자가 그대로 비어 있고 예약일도 방금 읽은 그 값일 때만.
 * 어느 쪽이든 사라진 줄·앱에서 지운 줄은 조건에서 빠집니다. 영향 줄 0 이면 `conflict`(아무것도 안 씀).
 */
export async function writeReserveRow(input: {
  id: string;
  op: ReserveDbOp;
  /** 방금 읽은 예약자 **원문**(조건) */
  expectByRaw: string;
  /** 날짜만 정리할 때 방금 읽은 예약일 원문(조건) */
  expectAtRaw?: string;
  /** 방금 읽은 칸 주인 — 여기에 예약 두 칸을 더해 **같은 문장**에서 적습니다 */
  appFields: readonly string[];
}): Promise<ReserveDbWriteResult> {
  const id = String(input.id ?? '');
  if (!id) return { kind: 'failed', code: 'no_id' };

  const op = input.op;
  const values: Record<string, string> = {};
  if (op.kind === 'set') {
    const by = String(op.by ?? '');
    const date = String(op.date ?? '');
    // 길이만 봅니다(다듬기·제어문자·빈 이름은 부르는 쪽이 이미 막음 — sheets.ts writeReservation 과 같은 기준)
    if (!by || by.length > STOCK_FIELD_MAX.reserved_by || date.length > STOCK_FIELD_MAX.reserved_at) {
      return { kind: 'failed', code: 'bad_value' };
    }
    values.reserved_by = by;
    values.reserved_at = date;
  } else if (op.kind === 'clear') {
    values.reserved_by = '';
    values.reserved_at = '';
  } else {
    values.reserved_at = '';
  }

  // 칸 주인 합치기(중복 없이) — 주인은 **지우지 않습니다**(풀기도 그대로 둠)
  const appFields = [...new Set([...input.appFields.filter((f) => VALUE_FIELD_SET.has(f)), ...RESERVE_VALUE_FIELDS])];

  let sb: ReturnType<typeof createAdminClient>;
  try {
    sb = admin();
  } catch {
    return { kind: 'failed', code: 'no_config' };
  }
  let data: unknown;
  let error: PgErr;
  try {
    let q = sb
      .from(STOCK_ASSETS_TABLE)
      .update({ ...values, app_fields: appFields, sheet_fingerprint: '', updated_by: STOCK_WRITE_THROUGH_BY })
      .eq('id', id)
      .is('removed_at', null)
      .is('app_deleted_at', null)
      .eq('reserved_by', input.expectByRaw);
    if (op.kind === 'date_only') q = q.eq('reserved_at', String(input.expectAtRaw ?? ''));
    const res = await q.select('id');
    data = res.data;
    error = res.error;
  } catch {
    // 문장을 보내 놓고 답을 못 받음 — 썼는지 모릅니다(부르는 쪽이 '확인 필요'로)
    return { kind: 'uncertain' };
  }
  if (error) {
    if (isMissingStockTable(error)) return { kind: 'no_table' };
    if (isMissingStockColumn(error, 'app_fields') || isMissingStockColumn(error, 'app_deleted_at')) return { kind: 'no_table' };
    const code = String(error?.code ?? 'unknown');
    console.warn(`${INVENTORY_LOG_TAG} code=db_error step=writeReserveRow pg=${code}`);
    return { kind: 'failed', code };
  }
  return (Array.isArray(data) ? data.length : 0) > 0 ? { kind: 'written' } : { kind: 'conflict' };
}

// ───────── ③ W-E2 — 줄 하나 값 수정·지우기(앱 DB) ─────────
// 부르는 곳은 `lib/inventory/rowUpdate.ts` 하나(시트 길 `sheets.ts` updateAssetInSheet·updateAssetSpecInSheet·deleteAssetFromSheet 의 짝).
// 위 예약 길(readReserveRow·writeReserveRow)과 **같은 규칙**:
//   · 줄 지정은 **id 로만**(자산번호로 쓰지 않음 — 겹친 번호가 남의 줄을 고침)
//   · **한 문장 조건부 update** — 바꾸는 칸마다 `.eq(칸, 방금 읽은 원문)` + `.eq('updated_at', 읽은 값)` → 영향 0 이면 conflict
//   · 칸 주인(app_fields)은 **같은 문장에서** 합치고 **지우지 않음**
//   · 사라진 줄(removed_at)·앱에서 지운 줄(app_deleted_at)은 읽기·쓰기 조건에서 똑같이 뺌

/**
 * 줄 수정 길이 **주인으로 잡는** 칸 묶음(설계 W-E2 — 첫 쓰기에서 여덟 칸 한꺼번에).
 * 한 칸만 잡으면 그다음 담기가 **나머지 칸을 시트 값으로 되돌려** 한 줄 안에서 값이 섞입니다
 * (보기: 앱에서 위치만 고쳤는데 담기가 비고를 옛 시트 값으로 덮음).
 */
export const ROW_UPDATE_VALUE_FIELDS = [
  'spec_label',
  'gubun_code',
  'model',
  'brand',
  'location',
  'serial_no',
  'history',
  'screen',
] as const satisfies readonly StockValueField[];

/** 줄 수정 길이 읽는 값 칸 — 목록 묶음 + 사양 창이 보여 주는 오버홀 넉 칸(RAM·SSD·HDD·그래픽). 한 줄이라 넓게 읽어도 쌉니다. */
const ROW_UPDATE_READ_COLS: readonly string[] = [...new Set([...STOCK_READ_SETS.list, 'memory', 'ssd', 'hdd', 'gpu'])];

/** 줄 수정 길이 읽은 줄 하나(쓰기 전 모습) */
export type RowUpdateDbRow = {
  /** 줄 id — 조건부 update 는 **반드시 이 값으로** */
  id: string;
  category: string;
  /** 시트에서 온 줄이면 줄 번호, 앱이 만든 줄이면 null */
  sheetRow: number | null;
  /** 조건부 update 의 두 번째 겹 — DB 가 준 글자 **그대로**(JS Date 로 바꾸면 µs 가 잘려 늘 충돌) */
  updatedAt: string;
  /** 이 줄에서 앱이 원본인 칸 이름(아는 값 칸만) */
  appFields: string[];
  /** `lib/inventory/dbAsset.ts dbAssetToAsset` 에 그대로 넣을 수 있는 값 칸 */
  values: StockAssetPartialRow;
};

export type RowUpdateReadResult =
  | { kind: 'ok'; row: RowUpdateDbRow }
  | { kind: 'not_found' }
  /**
   * **앱에서 지운 줄**(app_deleted_at) — 살아 있는 줄은 없고 지운 줄만 있음.
   * `not_found` 와 꼭 나눠야 합니다(③ W-E2 K-1): 부르는 쪽이 `not_found` 면 시트 길로 넘기는데,
   * 그러면 `deleteAssetFromSheet` 가 **시트 줄을 진짜로 지워** 그 탭 아래 줄 번호가 전부 밀립니다
   * (= 앱이 고쳐 둔 값이 남의 기기에 붙음 — ★1 이 막으려던 바로 그 사고).
   */
  | { kind: 'app_deleted'; categories: string[] }
  /**
   * 같은 자산번호가 두 줄 이상 — 어느 줄인지 못 골라 **아무것도 안 씁니다**(③ 전에 겹침을 0 으로 만들어야 하는 까닭).
   * `categories` 는 그 줄들의 품목 — 전부 아직 시트 길인 품목이면 부르는 쪽이 **예전처럼 시트로** 보낼 수 있게.
   */
  | { kind: 'duplicate'; rows: number; categories: string[] }
  /** 표가 없음(SQL 57번 전) 또는 칸 주인 칸이 없음(SQL 67번 전) — 앱 DB 쓰기 길을 쓰면 안 되는 상태 */
  | { kind: 'no_table' }
  | { kind: 'failed'; code: string };

/**
 * 줄 수정 길의 줄 읽기(앱 DB) — 자산번호 하나.
 * `categories` 를 주면 그 품목들 안에서만 찾습니다(사양 길은 노트북·데스크탑만 — 시트 `findPcAsset` 과 같게).
 * 예외를 던지지 않습니다 — 결과로 돌려줍니다.
 */
export async function readRowUpdateRow(
  assetId: string,
  opts: { categories?: readonly string[] } = {},
): Promise<RowUpdateReadResult> {
  const key = assetIdKey(assetId);
  if (!key) return { kind: 'not_found' };
  let sb: ReturnType<typeof createAdminClient>;
  try {
    sb = admin();
  } catch {
    return { kind: 'failed', code: 'no_config' };
  }
  const cols = [...new Set(['id', 'app_fields', 'updated_at', 'removed_at', 'app_deleted_at', ...ROW_UPDATE_READ_COLS])].join(',');
  // 시트 길 rowOf 가 대소문자를 안 가려서 같게 맞춤(담긴 값은 앞뒤 공백이 이미 떼어져 있음)
  const raw = String(assetId ?? '').trim();
  const variants = [...new Set([raw, raw.toUpperCase(), raw.toLowerCase()])];
  const cats = opts.categories ? [...new Set(opts.categories.map((c) => String(c ?? '')))] : null;
  let data: unknown;
  let error: PgErr;
  try {
    let q = sb.from(STOCK_ASSETS_TABLE).select(cols).in('asset_id', variants);
    if (cats) q = q.in('category', cats);
    // ③ W-E2 K-1 — removed_at·app_deleted_at 으로 거르지 **않고** 다 읽어 아래에서 가릅니다
    //   (앱에서 지운 줄을 'not_found' 로 보면 부르는 쪽이 시트 길로 넘겨 시트 줄을 진짜로 지웁니다)
    const res = await q.order('sheet_row', { ascending: true }).limit(10);
    data = res.data;
    error = res.error;
  } catch {
    return { kind: 'failed', code: 'network' };
  }
  if (error) {
    if (isMissingStockTable(error)) return { kind: 'no_table' };
    // SQL 67번 전 — 칸 주인을 못 적으므로 앱 DB 에 쓰면 다음 담기가 덮습니다 → 쓰기 길이 거절하게 'no_table'
    if (isMissingStockColumn(error, 'app_fields') || isMissingStockColumn(error, 'app_deleted_at')) return { kind: 'no_table' };
    const code = String(error?.code ?? 'unknown');
    console.warn(`${INVENTORY_LOG_TAG} code=db_error step=readRowUpdateRow pg=${code}`);
    return { kind: 'failed', code };
  }
  type Raw = StockAssetPartialRow & {
    id?: string | null;
    updated_at?: string | null;
    app_fields?: string[] | null;
    removed_at?: string | null;
    app_deleted_at?: string | null;
  };
  const rows = (Array.isArray(data) ? data : []) as Raw[];
  const all = rows.filter((r) => assetIdKey(r.asset_id) === key);
  const hit = all.filter((r) => !r.removed_at && !r.app_deleted_at);
  if (hit.length === 0) {
    // ③ W-E2 K-1 — 앱에서 지운 줄이 있으면 'not_found' 가 아니라 'app_deleted'(시트로 넘기면 안 되는 상태)
    const gone = all.filter((r) => r.app_deleted_at);
    if (gone.length > 0) {
      return { kind: 'app_deleted', categories: [...new Set(gone.map((r) => String(r.category ?? '')))] };
    }
    // 시트에서 사라진 줄(removed_at 만 찍힘)은 예전처럼 'not_found' — 시트가 "어느 탭에도 없음"을 판단합니다
    return { kind: 'not_found' };
  }
  // 같은 번호가 두 줄 이상이면(같은 탭이든 다른 탭이든) 안 고릅니다 — 시트 길은 한 줄을 골라 쓰지만
  // 앱 DB 는 줄 번호가 아니라 id 로 쓰기 때문에 잘못 고르면 영영 엉뚱한 줄을 고치게 됩니다.
  if (hit.length > 1) {
    return { kind: 'duplicate', rows: hit.length, categories: [...new Set(hit.map((r) => String(r.category ?? '')))] };
  }

  const r = hit[0];
  // 칸 이름을 적어 옮겨 담음(펼치기 금지) — id·app_fields·updated_at 이 Asset 쪽으로 새어 나가지 않게
  const values: Record<string, unknown> = {};
  for (const c of ROW_UPDATE_READ_COLS) values[c] = (r as unknown as Record<string, unknown>)[c];
  values.category = String(r.category ?? '');
  const sheetRow = (r as unknown as Record<string, unknown>).sheet_row;
  return {
    kind: 'ok',
    row: {
      id: String(r.id ?? ''),
      category: String(r.category ?? ''),
      sheetRow: typeof sheetRow === 'number' ? sheetRow : null,
      updatedAt: String(r.updated_at ?? ''),
      appFields: Array.isArray(r.app_fields) ? r.app_fields.filter((f) => VALUE_FIELD_SET.has(f)) : [],
      values: values as StockAssetPartialRow,
    },
  };
}

export type RowUpdateWriteResult =
  | { kind: 'written' }
  /** 조건이 안 맞아 **한 줄도 안 바뀜**(그 사이 누가 바꿈 · 줄이 사라짐) — **확실히 안 씀** */
  | { kind: 'conflict' }
  | { kind: 'no_table' }
  /** DB 가 문장을 거절 — **확실히 안 씀**(되돌아감). code 'too_long' 은 보내기 전에 막은 것 */
  | { kind: 'failed'; code: string }
  /** 응답을 못 받음(끊김·시간 초과) — 썼는지 **모름** */
  | { kind: 'uncertain' };

/**
 * 값 칸 쓰기(앱 DB) — **조건부 update 한 문장**.
 * `expect` 에 담긴 칸이 **방금 읽은 그 원문**이고 `updated_at` 도 그대로일 때만 바뀝니다. 영향 줄 0 이면 conflict(아무것도 안 씀).
 * 글자가 칸 길이를 넘으면 **한 칸도 안 쓰고** `failed/too_long`(자르지 않음 — 비고 꼬리가 잘리면 회수·출고 판정이 깨집니다).
 */
export async function writeRowUpdateCells(input: {
  id: string;
  /** 방금 읽은 updated_at 원문(조건) */
  updatedAt: string;
  /** 바꿀 칸 → 새 값 */
  values: Partial<Record<StockValueField, string>>;
  /** 조건 — 방금 읽은 **그 칸의 원문**(바꾸는 칸마다. 다듬지 말 것) */
  expect: Partial<Record<StockValueField, string>>;
  /** 방금 읽은 칸 주인 */
  appFields: readonly string[];
  /** 이 줄에서 앱이 원본이 되는 칸 묶음(보통 ROW_UPDATE_VALUE_FIELDS) */
  claimFields: readonly StockValueField[];
}): Promise<RowUpdateWriteResult> {
  const id = String(input.id ?? '');
  if (!id) return { kind: 'failed', code: 'no_id' };
  const updatedAt = String(input.updatedAt ?? '');
  if (!updatedAt) return { kind: 'failed', code: 'no_version' };

  const values: Record<string, string> = {};
  for (const [f, v] of Object.entries(input.values)) {
    if (!VALUE_FIELD_SET.has(f)) return { kind: 'failed', code: 'bad_field' };
    const text = String(v ?? '');
    const max = STOCK_FIELD_MAX[f as keyof typeof STOCK_FIELD_MAX];
    if (typeof max === 'number' && text.length > max) return { kind: 'failed', code: 'too_long' };
    values[f] = text;
  }
  if (Object.keys(values).length === 0) return { kind: 'failed', code: 'nothing' };

  // 칸 주인 합치기(중복 없이) — 주인은 **지우지 않습니다**
  const appFields = [
    ...new Set([...input.appFields.filter((f) => VALUE_FIELD_SET.has(f)), ...input.claimFields.filter((f) => VALUE_FIELD_SET.has(f))]),
  ];

  let sb: ReturnType<typeof createAdminClient>;
  try {
    sb = admin();
  } catch {
    return { kind: 'failed', code: 'no_config' };
  }
  let data: unknown;
  let error: PgErr;
  try {
    let q = sb
      .from(STOCK_ASSETS_TABLE)
      .update({ ...values, app_fields: appFields, sheet_fingerprint: '', updated_by: STOCK_WRITE_THROUGH_BY })
      .eq('id', id)
      .is('removed_at', null)
      .is('app_deleted_at', null)
      .eq('updated_at', updatedAt);
    for (const [f, v] of Object.entries(input.expect)) {
      if (!VALUE_FIELD_SET.has(f)) return { kind: 'failed', code: 'bad_field' };
      q = q.eq(f, String(v ?? ''));
    }
    const res = await q.select('id');
    data = res.data;
    error = res.error;
  } catch {
    // 문장을 보내 놓고 답을 못 받음 — 썼는지 모릅니다(부르는 쪽이 '확인 필요'로)
    return { kind: 'uncertain' };
  }
  if (error) {
    if (isMissingStockTable(error)) return { kind: 'no_table' };
    if (isMissingStockColumn(error, 'app_fields') || isMissingStockColumn(error, 'app_deleted_at')) return { kind: 'no_table' };
    const code = String(error?.code ?? 'unknown');
    console.warn(`${INVENTORY_LOG_TAG} code=db_error step=writeRowUpdateCells pg=${code}`);
    return { kind: 'failed', code };
  }
  return (Array.isArray(data) ? data.length : 0) > 0 ? { kind: 'written' } : { kind: 'conflict' };
}

/**
 * 앱에서 줄 지우기 — **진짜 삭제가 아닙니다**(service_role 에 delete 권한 없음).
 * `removed_at`·`app_deleted_at`·`app_deleted_by` 를 **같은 문장**에서 찍습니다(DB 검사 it_stock_assets_app_deleted_shape).
 * 시트 줄은 그대로 두므로 **아래 줄 번호가 안 밀립니다**(설계 ★1 — 그래서 지우기도 이 조각에서 같이 옮김).
 */
export async function markStockAssetAppDeleted(input: {
  id: string;
  updatedAt: string;
  by?: string;
}): Promise<RowUpdateWriteResult> {
  const id = String(input.id ?? '');
  if (!id) return { kind: 'failed', code: 'no_id' };
  const updatedAt = String(input.updatedAt ?? '');
  if (!updatedAt) return { kind: 'failed', code: 'no_version' };
  const by = String(input.by ?? STOCK_APP_DELETED_BY).slice(0, 50);

  let sb: ReturnType<typeof createAdminClient>;
  try {
    sb = admin();
  } catch {
    return { kind: 'failed', code: 'no_config' };
  }
  const at = new Date().toISOString();
  let data: unknown;
  let error: PgErr;
  try {
    const res = await sb
      .from(STOCK_ASSETS_TABLE)
      .update({ removed_at: at, app_deleted_at: at, app_deleted_by: by, sheet_fingerprint: '', updated_by: STOCK_WRITE_THROUGH_BY })
      .eq('id', id)
      .is('removed_at', null)
      .is('app_deleted_at', null)
      .eq('updated_at', updatedAt)
      .select('id');
    data = res.data;
    error = res.error;
  } catch {
    return { kind: 'uncertain' };
  }
  if (error) {
    if (isMissingStockTable(error)) return { kind: 'no_table' };
    if (isMissingStockColumn(error, 'app_deleted_at') || isMissingStockColumn(error, 'app_deleted_by')) return { kind: 'no_table' };
    const code = String(error?.code ?? 'unknown');
    console.warn(`${INVENTORY_LOG_TAG} code=db_error step=markStockAssetAppDeleted pg=${code}`);
    return { kind: 'failed', code };
  }
  return (Array.isArray(data) ? data.length : 0) > 0 ? { kind: 'written' } : { kind: 'conflict' };
}

// ───────── ③ W-G — 자산번호 바꾸기(앱 DB) ─────────
//
// 설계 docs/tasks/2026-12-19-inventory-write-to-db.md §4 W-G · 검사실(연동희) 사전 검사 매듭 ①~⑥.
// 부르는 곳은 `lib/inventory/assetIdChange.ts`(바꾸기)·`assetIdPreview.ts`(미리 보기) 둘뿐입니다.
//
// ★ 위 줄 수정 길(readRowUpdateRow)과 **일부러 다른 점 하나** — 여기서는 **같은 번호가 두 줄이어도 거절하지 않습니다.**
//   이 기능이 고치려는 것이 바로 **겹친 자산번호**라서요. 대신 안전핀을 넷 둡니다:
//     ⓐ 사람이 미리 보기 목록에서 **줄 하나(id)를 직접 고름** → 번호로 줄을 찾지 않음
//     ⓑ 쓰기 직전 그 `id` 한 줄을 다시 읽어 **품목·옛 자산번호·시리얼 뒤 4자리·모델명**이 화면이 본 값과 같은지
//     ⓒ 한 문장 조건부 update — `updated_at` + `asset_id` + `history` **원문**이 그대로일 때만(영향 0 이면 conflict)
//     ⓓ 새 번호는 **살아 있는 줄 어디에도 없어야** 함(`findAssetIdInUse` — 읽기가 실패하면 거절, '없음'으로 보지 않음)
//
// 쓰기는 **새 함수를 만들지 않고** 위 `writeRowUpdateCells` 를 그대로 씁니다
// (`values`/`expect` 에 asset_id·history, `claimFields` 에 `ASSET_ID_VALUE_FIELDS`) — 조건·칸 주인 합치기·길이 검사가 똑같아야 하니까.

/**
 * 자산번호 바꾸기가 **주인으로 잡는** 칸 — 자산번호와 비고 둘.
 * ★ 비고(`history`)는 꼬리를 **안 붙인 경우에도** 같이 잡습니다: 안 잡으면 나중에 사람이 시트 번호를 손으로 맞춘 뒤
 *   담기가 되살아나면서 **시트의 옛 비고(= 꼬리 없는 글자)로 덮어** `구번호 …` 꼬리가 사라집니다.
 */
export const ASSET_ID_VALUE_FIELDS = ['asset_id', 'history'] as const satisfies readonly StockValueField[];

/** 자산번호 바꾸기 길이 읽은 줄 하나(쓰기 전 모습) — 시트 길 `sheets.ts AssetIdTarget` 의 앱 DB 짝 */
export type AssetIdDbRow = {
  /** 줄 id — 조건부 update 는 **반드시 이 값으로** */
  id: string;
  category: string;
  /** 시트에서 온 줄이면 줄 번호, 앱이 만든 줄(W-F 뒤)이면 null → 바꾸기가 `app_made` 로 거절 */
  sheetRow: number | null;
  /** 조건부 update 의 두 번째 겹 — DB 가 준 글자 **그대로** */
  updatedAt: string;
  appFields: string[];
  /** 지금 자산번호·비고 **원문** — 조건과 꼬리 계획의 재료(다듬지 말 것) */
  assetIdRaw: string;
  historyRaw: string;
  /** 줄 확인용(브라우저로는 시리얼 뒤 4자리만 나갑니다 — 부르는 쪽이 가림) */
  serialNo: string;
  model: string;
  location: string;
};

export type AssetIdDbReadResult =
  | { kind: 'ok'; row: AssetIdDbRow }
  | { kind: 'not_found' }
  | { kind: 'no_table' }
  | { kind: 'failed'; code: string };

/** 줄 id 로 한 줄만 — `.in`·자산번호로 찾지 않습니다(겹친 번호가 남의 줄을 고침) */
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

const ASSET_ID_ROW_COLS =
  'id,category,sheet_row,updated_at,app_fields,asset_id,history,serial_no,model,location,removed_at,app_deleted_at';

/**
 * 자산번호 바꾸기 길의 줄 읽기 — **줄 id 로만**. 살아 있는 줄(사라짐·앱 삭제 아님)만 돌려줍니다.
 * 예외를 던지지 않습니다 — 결과로 돌려줍니다.
 */
export async function readAssetIdDbRow(id: string): Promise<AssetIdDbReadResult> {
  const rowId = String(id ?? '').trim();
  if (!rowId || !UUID_RE.test(rowId)) return { kind: 'not_found' };
  let sb: ReturnType<typeof createAdminClient>;
  try {
    sb = admin();
  } catch {
    return { kind: 'failed', code: 'no_config' };
  }
  let data: unknown;
  let error: PgErr;
  try {
    const res = await sb
      .from(STOCK_ASSETS_TABLE)
      .select(ASSET_ID_ROW_COLS)
      .eq('id', rowId)
      .is('removed_at', null)
      .is('app_deleted_at', null)
      .limit(1);
    data = res.data;
    error = res.error;
  } catch {
    return { kind: 'failed', code: 'network' };
  }
  if (error) {
    if (isMissingStockTable(error)) return { kind: 'no_table' };
    // SQL 67번 전 — 칸 주인을 못 적으므로 앱 DB 에 쓰면 다음 담기가 덮습니다 → 쓰기 길이 거절하게 'no_table'
    if (isMissingStockColumn(error, 'app_fields') || isMissingStockColumn(error, 'app_deleted_at')) return { kind: 'no_table' };
    const code = String(error?.code ?? 'unknown');
    console.warn(`${INVENTORY_LOG_TAG} code=db_error step=readAssetIdDbRow pg=${code}`);
    return { kind: 'failed', code };
  }
  type Raw = {
    id?: string | null;
    category?: string | null;
    sheet_row?: number | null;
    updated_at?: string | null;
    app_fields?: string[] | null;
    asset_id?: string | null;
    history?: string | null;
    serial_no?: string | null;
    model?: string | null;
    location?: string | null;
  };
  const rows = (Array.isArray(data) ? data : []) as Raw[];
  if (rows.length === 0) return { kind: 'not_found' };
  const r = rows[0];
  return {
    kind: 'ok',
    row: {
      id: String(r.id ?? ''),
      category: String(r.category ?? ''),
      sheetRow: typeof r.sheet_row === 'number' ? r.sheet_row : null,
      updatedAt: String(r.updated_at ?? ''),
      appFields: Array.isArray(r.app_fields) ? r.app_fields.filter((f) => VALUE_FIELD_SET.has(f)) : [],
      assetIdRaw: r.asset_id == null ? '' : String(r.asset_id),
      historyRaw: r.history == null ? '' : String(r.history),
      serialNo: String(r.serial_no ?? ''),
      model: String(r.model ?? ''),
      location: String(r.location ?? ''),
    },
  };
}

/** 미리 보기 한 줄 — `history` 는 **상태 계산 재료**라 같이 주지만 브라우저로 내보내지 마세요(업체명이 섞여 있음) */
export type AssetIdDbListRow = {
  id: string;
  category: string;
  sheetRow: number | null;
  assetId: string;
  model: string;
  serialNo: string;
  location: string;
  history: string;
};

export type AssetIdDbListResult =
  | { kind: 'ok'; rows: AssetIdDbListRow[] }
  | { kind: 'no_table' }
  | { kind: 'failed'; code: string };

/** ilike 패턴에서 `% _ \` 를 글자 그대로 취급 — 대소문자만 무시하고 **정확히 같은 글자**를 찾습니다 */
function ilikeExactText(v: string): string {
  return v.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * 그 자산번호를 쓰는 **살아 있는 줄 전부**(미리 보기 목록 · 새 번호 "이미 있나" 검사 둘 다 이 함수).
 * 대소문자는 무시(`ilike`)하고, 받은 줄을 다시 `assetIdKey`(앞뒤 공백 뗌 + 대문자)로 걸러 정확히 같은 것만 돌려줍니다.
 *
 * 알고 가는 것: `A 0001` 처럼 **가운데에 공백이 든** 번호는 같은 번호로 안 봅니다(`ilike` 가 글자 그대로 찾으므로).
 * 그런 줄은 `/inventory-migration` 의 겹친 자산번호 점검에 잡힙니다.
 */
export async function readAssetIdDbRowsByNumber(assetId: string): Promise<AssetIdDbListResult> {
  const key = assetIdKey(assetId);
  const raw = String(assetId ?? '').trim();
  if (!key || !raw) return { kind: 'ok', rows: [] };
  let sb: ReturnType<typeof createAdminClient>;
  try {
    sb = admin();
  } catch {
    return { kind: 'failed', code: 'no_config' };
  }
  let data: unknown;
  let error: PgErr;
  try {
    const res = await sb
      .from(STOCK_ASSETS_TABLE)
      .select('id,category,sheet_row,asset_id,model,serial_no,location,history')
      .ilike('asset_id', ilikeExactText(raw))
      .is('removed_at', null)
      .is('app_deleted_at', null)
      .order('category', { ascending: true })
      .order('sheet_row', { ascending: true, nullsFirst: false })
      .limit(20);
    data = res.data;
    error = res.error;
  } catch {
    return { kind: 'failed', code: 'network' };
  }
  if (error) {
    if (isMissingStockTable(error)) return { kind: 'no_table' };
    if (isMissingStockColumn(error, 'app_deleted_at')) return { kind: 'no_table' };
    const code = String(error?.code ?? 'unknown');
    console.warn(`${INVENTORY_LOG_TAG} code=db_error step=readAssetIdDbRowsByNumber pg=${code}`);
    return { kind: 'failed', code };
  }
  type Raw = {
    id?: string | null;
    category?: string | null;
    sheet_row?: number | null;
    asset_id?: string | null;
    model?: string | null;
    serial_no?: string | null;
    location?: string | null;
    history?: string | null;
  };
  const rows = (Array.isArray(data) ? data : []) as Raw[];
  return {
    kind: 'ok',
    rows: rows
      .filter((r) => assetIdKey(r.asset_id) === key)
      .map((r) => ({
        id: String(r.id ?? ''),
        category: String(r.category ?? ''),
        sheetRow: typeof r.sheet_row === 'number' ? r.sheet_row : null,
        assetId: String(r.asset_id ?? ''),
        model: String(r.model ?? ''),
        serialNo: String(r.serial_no ?? ''),
        location: String(r.location ?? ''),
        history: r.history == null ? '' : String(r.history),
      })),
  };
}

// ───────── ③ W-F0 — 새 줄 중복 막기 · 앱이 지운 줄 (2026-12-20) ─────────
//
// 설계 docs/tasks/2026-12-19-inventory-write-to-db.md §4 W-F(겹친 자산번호 막기는 **앱 쓰기 길에서** — W13).
// 부르는 곳: `lib/inventory/createGuard.ts`(중복 막기) · `app/inventory-migration/actions.ts`(대조 정리) 둘뿐입니다.
// 둘 다 **읽기만** 하고 **예외를 던지지 않습니다**(쓰기 길에서 부르므로 — 못 읽으면 부르는 쪽이 멈춰야 함).

/** 그 자산번호를 쓰고 있는 **살아 있는** 줄 하나(중복 막기에 필요한 칸만 — 비고·사양·금액은 안 읽음) */
export type LiveAssetIdRow = {
  id: string;
  category: string;
  /** 앱이 만든 줄이면 null */
  sheetRow: number | null;
  /** 담긴 글자 그대로(열쇠로 접기 전) */
  assetId: string;
};

export type LiveAssetIdResult =
  | { kind: 'ok'; rows: LiveAssetIdRow[] }
  /** 표가 없음(SQL 57번 전) 또는 칸 주인 칸이 없음(SQL 67번 전) — 중복을 못 보는 상태 */
  | { kind: 'no_table' }
  | { kind: 'failed'; code: string };

/**
 * 자산번호 여러 개를 **한 번에** 보고 "이미 쓰고 있는 살아 있는 줄"을 돌려줍니다(③ W-F0 중복 막기).
 *
 * 거르기는 쓰기 길과 **같습니다** — 시트에서 사라진 줄(`removed_at`)·앱에서 지운 줄(`app_deleted_at`)은
 * **없는 것으로** 봅니다(= 그 번호로 다시 등록할 수 있음 — W-E2 로 지운 기기를 다시 넣는 길이 막히지 않게).
 *
 * 글자 변형은 `readRowUpdateRow`·`readReserveRow` 와 **같은 방식**(앞뒤 공백 뗀 글자 · 대문자 · 소문자)에
 * **공백을 뗀 느슨한 열쇠**(`A 0001` 로 적고 `A0001` 로 담긴 줄) 둘을 더해 찾습니다.
 * 알고 가는 것: 반대 경우(담긴 값에 가운데 공백이 있고 찾는 값엔 없음)는 못 찾습니다 —
 * 그런 줄은 `/inventory-migration` 의 **겹친 자산번호** 점검에 잡힙니다.
 */
export async function readLiveAssetIdRows(assetIds: readonly string[]): Promise<LiveAssetIdResult> {
  const wanted: string[] = [];
  for (const raw of assetIds) {
    const text = String(raw ?? '').trim();
    if (!text) continue;
    const loose = dupAssetKey(text);
    for (const v of [text, text.toUpperCase(), text.toLowerCase(), loose, loose.toLowerCase()]) {
      if (v) wanted.push(v);
    }
  }
  const variants = [...new Set(wanted)];
  if (!variants.length) return { kind: 'ok', rows: [] };

  let sb: ReturnType<typeof createAdminClient>;
  try {
    sb = admin();
  } catch {
    return { kind: 'failed', code: 'no_config' };
  }

  type Raw = {
    id?: string | null;
    category?: string | null;
    sheet_row?: number | null;
    asset_id?: string | null;
  };
  const out: LiveAssetIdRow[] = [];
  for (const part of chunks(variants, KEY_CHUNK)) {
    for (let from = 0; ; from += INVENTORY_READ_PAGE) {
      let data: unknown;
      let error: PgErr;
      try {
        const res = await sb
          .from(STOCK_ASSETS_TABLE)
          .select('id,category,sheet_row,asset_id')
          .in('asset_id', part)
          .is('removed_at', null)
          .is('app_deleted_at', null)
          .order('id', { ascending: true })
          .range(from, from + INVENTORY_READ_PAGE - 1);
        data = res.data;
        error = res.error;
      } catch {
        return { kind: 'failed', code: 'network' };
      }
      if (error) {
        if (isMissingStockTable(error)) return { kind: 'no_table' };
        if (isMissingStockColumn(error, 'app_deleted_at')) return { kind: 'no_table' };
        const code = String(error?.code ?? 'unknown');
        console.warn(`${INVENTORY_LOG_TAG} code=db_error step=readLiveAssetIdRows pg=${code}`);
        return { kind: 'failed', code };
      }
      const rows = (Array.isArray(data) ? data : []) as Raw[];
      for (const r of rows) {
        out.push({
          id: String(r.id ?? ''),
          category: String(r.category ?? ''),
          sheetRow: typeof r.sheet_row === 'number' ? r.sheet_row : null,
          assetId: String(r.asset_id ?? ''),
        });
      }
      if (rows.length < INVENTORY_READ_PAGE) break;
    }
  }
  return { kind: 'ok', rows: out };
}

/** **앱에서 지운 줄**(시트에는 그대로 남아 있음) — 대조 화면이 그 시트 줄을 '시트에만' 으로 세지 않게 */
export type AppDeletedStockRow = { category: string; sheetRow: number | null; assetId: string };

/**
 * 앱에서 지운 줄 목록(③ W-E2 `markStockAssetAppDeleted` 가 찍은 줄).
 * **칸이 없으면(SQL 67번 전) 빈 목록** — 그때는 앱이 지운 줄이 있을 수 없습니다. 그 밖 오류는 던집니다.
 * 운영에서는 보통 0줄이라 아주 가벼운 질의입니다.
 */
export async function readAppDeletedStockRows(categories?: readonly string[]): Promise<AppDeletedStockRow[]> {
  const sb = admin();
  const cats = categories && categories.length ? [...new Set(categories.map((c) => String(c ?? '')))] : null;
  type Raw = { category?: string | null; sheet_row?: number | null; asset_id?: string | null };
  const out: AppDeletedStockRow[] = [];
  for (let from = 0; ; from += INVENTORY_READ_PAGE) {
    let q = sb
      .from(STOCK_ASSETS_TABLE)
      .select('category,sheet_row,asset_id')
      .not('app_deleted_at', 'is', null);
    if (cats) q = q.in('category', cats);
    const { data, error } = await q
      .order('category', { ascending: true })
      .order('sheet_row', { ascending: true, nullsFirst: false })
      .range(from, from + INVENTORY_READ_PAGE - 1);
    if (error) {
      // SQL 67번 전 — 칸이 없으면 앱이 지운 줄도 있을 수 없습니다(옛 모양 그대로 돌아감)
      if (isMissingStockColumn(error, 'app_deleted_at')) return [];
      throw storeFail('readAppDeletedStockRows', error);
    }
    const rows = (Array.isArray(data) ? data : []) as Raw[];
    for (const r of rows) {
      out.push({
        category: String(r.category ?? ''),
        sheetRow: typeof r.sheet_row === 'number' ? r.sheet_row : null,
        assetId: String(r.asset_id ?? ''),
      });
    }
    if (rows.length < INVENTORY_READ_PAGE) return out;
  }
}

// ───────── ③ W-F1 — **앱이 만드는 새 줄**(2026-12-20) ─────────
// (2026-12-20 켬 — 다섯 품목 전부 이 길로 만듭니다. 구글시트에는 줄이 안 생깁니다.)
//
// 설계 docs/tasks/2026-12-19-inventory-write-to-db.md §4 W-F · 검사실(연동희) 사전 검사 ★2.
// 부르는 곳은 `lib/inventory/createRow.ts` **한 곳**이고, 갈래(시트냐 앱 DB 냐)도 거기서만 집니다.
//
// ★ 꼭 지킬 것
//  1) `sheet_row` 는 **비웁니다(null)** — 시트에 줄이 없습니다. 그때 DB 검사 `it_stock_assets_app_row_source` 가
//     `source = 'app'` 을 요구합니다(둘은 **같은 문장**에서 같이 보냅니다).
//  2) `app_fields` 는 **값 칸 29개 전부**(`STOCK_VALUE_FIELDS`) — 줄 수정 길의 여덟 칸이 아닙니다.
//     담기는 `(category, sheet_row)` 열쇠라 이 줄을 **애초에 못 찾지만**, 나중에 스위치 조합이 바뀌어
//     같은 번호의 시트 줄이 생겨도 앱 값이 조용히 안 덮이게 처음부터 전부 잡아 둡니다.
//  3) **`applyWrittenCells`(write-through)를 쓰지 않습니다** — 그 함수는 (품목, 시트 줄 번호)로 찾아
//     `sheet_row` 가 빈 줄은 영영 `no_row` 입니다. 여기서는 **insert 가 곧 원본**입니다.
//  4) **넣은 바로 뒤 같은 번호의 살아 있는 줄을 다시 셉니다** — 나 말고 또 있으면 **내가 만든 줄에 묘비**(`app_deleted_at`)를
//     찍고 거절합니다. `asset_id` 에는 DB 유일 색인이 없어서(겹침을 찾아내려고 일부러 — W13, 유일 색인은 ④)
//     동시 등록을 DB 가 막아 주지 않습니다.
//  5) 값이 칸 길이를 넘으면 **보내기 전에** 거절합니다(자르지 않음 — 비고 꼬리가 잘리면 회수·출고 판정이 깨집니다).

/**
 * 앱이 만든 줄의 결과.
 * `dupCheck:'unknown'` = 줄은 만들었는데 **겹침을 다시 못 세어 봤음**(읽기 실패) — 부르는 쪽이 경고만 답니다.
 * `duplicate.rolledBack:false` = 겹침을 봤는데 **내 줄에 묘비를 못 찍었음**(같은 번호가 두 줄로 남음 — 사람이 정리).
 */
export type AppStockCreateResult =
  /** `updatedAt` = 방금 만든 줄의 `updated_at` 원문 — ③ W-F2 가 되돌릴 때 조건으로 씁니다(못 읽었으면 '') */
  | { kind: 'created'; id: string; updatedAt: string; dupCheck: 'ok' | 'unknown' }
  | { kind: 'duplicate'; where: string; rolledBack: boolean }
  /** 표가 없음(SQL 57번 전) 또는 ③ 칸이 없음(SQL 67번 전) — 앱 DB 에 만들면 안 되는 상태 */
  | { kind: 'no_table' }
  /** DB 가 문장을 거절 — **확실히 안 만들어짐** */
  | { kind: 'failed'; code: string }
  /** 응답을 못 받음(끊김·시간 초과) — 만들어졌는지 **모름** */
  | { kind: 'uncertain' };

/** SQL 67번(블록 A) 전이라 앱 줄을 만들 수 없는 오류인가 — 칸 없음 · sheet_row not null · 줄 번호 범위 검사 */
function isPre67CreateError(err: PgErr): boolean {
  if (isMissingStockTable(err)) return true;
  for (const col of ['app_fields', 'app_deleted_at', 'app_deleted_by']) {
    if (isMissingStockColumn(err, col)) return true;
  }
  const code = String(err?.code ?? '');
  const message = String(err?.message ?? '');
  if (code === '23502' && /\bsheet_row\b/.test(message)) return true;
  if (code === '23514' && /it_stock_assets_(row_range|app_row_source|app_fields_shape|app_deleted_shape)/.test(message)) return true;
  return false;
}

/**
 * **앱이 새 기기 한 줄을 만듦**(③ W-F1). 구글시트는 한 글자도 안 건드립니다.
 * 값 칸은 **적어 보낸 것만** 채우고 나머지는 빈 글자입니다(시트 수식 칸 = 품목·업체명·종료일·오버홀 펼침·VGA·용도구분).
 */
export async function insertAppStockAsset(input: {
  category: string;
  values: Partial<Record<StockValueField, string>>;
  /** updated_by 에 적을 글자(50자 한도) */
  by?: string;
  /**
   * ③ W-F2(2026-12-20) — **넣은 뒤 겹침 다시 세기에서 뺄 줄 id**. 기본 `[]`(= 안 넘기면 예전과 글자까지 같음).
   *
   * 품목 바꾸기만 씁니다: 옮기는 그 기기는 **자기 자신이 이미 같은 번호로 살아 있어서**(옛 품목 줄 — 묘비는 이 insert 뒤에 찍습니다)
   * 빼 주지 않으면 다시 세기가 늘 걸려 **스스로 되돌리고 100% 실패**합니다(설계 M6).
   * `ignoreIds` 를 뺐는데도 또 있으면 진짜 중복이므로 예전처럼 되돌리고 거절합니다.
   */
  ignoreIds?: readonly string[];
}): Promise<AppStockCreateResult> {
  const category = String(input.category ?? '');
  if (!CATEGORIES.includes(category as (typeof CATEGORIES)[number])) return { kind: 'failed', code: 'bad_category' };

  // 값 고르기 — 아는 칸만, 길이가 넘으면 **아무것도 안 만듦**
  const full: Record<string, string> = {};
  for (const f of STOCK_VALUE_FIELDS) {
    const text = String(input.values[f] ?? '');
    if (text.length > STOCK_FIELD_MAX[f]) return { kind: 'failed', code: 'too_long' };
    full[f] = text;
  }
  const assetId = full.asset_id;
  if (assetId.length < STOCK_ASSET_ID_MIN) return { kind: 'failed', code: 'no_asset_id' };

  let sb: ReturnType<typeof createAdminClient>;
  try {
    sb = admin();
  } catch {
    return { kind: 'failed', code: 'no_config' };
  }

  let data: unknown;
  let error: PgErr;
  try {
    const res = await sb
      .from(STOCK_ASSETS_TABLE)
      .insert({
        ...full,
        category,
        // ★ 둘은 같은 문장에서(DB 검사 it_stock_assets_app_row_source)
        sheet_row: null,
        source: STOCK_SOURCE_APP,
        app_fields: [...STOCK_VALUE_FIELDS],
        sheet_fingerprint: '',
        updated_by: String(input.by ?? STOCK_APP_CREATE_BY).slice(0, 50),
        removed_at: null,
        app_deleted_at: null,
        app_deleted_by: '',
      })
      .select('id,updated_at')
      .single();
    data = res.data;
    error = res.error;
  } catch {
    return { kind: 'uncertain' };
  }
  if (error) {
    if (isPre67CreateError(error)) return { kind: 'no_table' };
    const code = String(error?.code ?? 'unknown');
    console.warn(`${INVENTORY_LOG_TAG} code=db_error step=insertAppStockAsset pg=${code}`);
    return { kind: 'failed', code };
  }
  const row = (data ?? {}) as { id?: string | null; updated_at?: string | null };
  const id = String(row.id ?? '');
  const updatedAt = String(row.updated_at ?? '');
  if (!id) return { kind: 'uncertain' };

  // ★ 넣은 뒤 겹침 다시 세기 — 나 말고 살아 있는 줄이 또 있으면 내 줄을 거둠(동시 등록 막기)
  const live = await readLiveAssetIdRows([assetId]);
  if (live.kind !== 'ok') {
    console.warn(`${INVENTORY_LOG_TAG} code=create_dupcheck_failed step=insertAppStockAsset`);
    return { kind: 'created', id, updatedAt, dupCheck: 'unknown' };
  }
  const key = dupAssetKey(assetId);
  // 품목 바꾸기(③ W-F2)가 넘긴 **옮기는 그 줄**은 셈에서 뺍니다 — 기본값은 빈 목록이라 다른 호출자는 영향 0
  const ignore = new Set((input.ignoreIds ?? []).map((v) => String(v ?? '')).filter(Boolean));
  const others = live.rows.filter((r) => r.id !== id && !ignore.has(r.id) && dupAssetKey(r.assetId) === key);
  if (others.length === 0) return { kind: 'created', id, updatedAt, dupCheck: 'ok' };

  const undo = updatedAt
    ? await markStockAssetAppDeleted({ id, updatedAt, by: STOCK_APP_DUP_CANCEL_BY })
    : ({ kind: 'failed', code: 'no_version' } as RowUpdateWriteResult);
  if (undo.kind !== 'written') {
    console.error(`${INVENTORY_LOG_TAG} code=create_dup_rollback_failed step=insertAppStockAsset`);
  }
  return { kind: 'duplicate', where: others[0].category, rolledBack: undo.kind === 'written' };
}

// ───────── ③ W-F2 — 품목 바꾸기가 **옮겨 담을 나머지 값 칸**(2026-12-20) ─────────
//
// 설계 docs/tasks/2026-12-20-category-move-to-db.md §6-1·M11.
// 부르는 곳은 `lib/inventory/moveCategory.ts` 한 곳입니다. **읽기만** 하고 예외를 안 던집니다.
//
// 왜 따로 읽나: 줄 수정 길(`readRowUpdateRow`)은 목록에 쓰는 17칸만 읽습니다. 품목을 바꾸면 **새 줄을 만드는 것**이라
// 나머지 칸(구입처·매입가·담당자·오버홀 펼침 …)도 같이 옮겨야 합니다 — 안 옮기면 지금 구글시트 길처럼 **조용히 사라집니다**.

/**
 * 줄 수정 길이 **안 읽는** 값 칸 = 품목 바꾸기가 따로 읽어 옮겨야 하는 칸.
 * `STOCK_VALUE_FIELDS` 에서 `ROW_UPDATE_READ_COLS` 에 든 칸을 뺀 나머지라 **칸을 더해도 저절로 따라옵니다**(빠짐 없음).
 */
export const CARRY_VALUE_FIELDS: readonly StockValueField[] = STOCK_VALUE_FIELDS.filter(
  (f) => !ROW_UPDATE_READ_COLS.includes(f),
);

export type CarryValuesResult =
  | { kind: 'ok'; values: Partial<Record<StockValueField, string>>; updatedAt: string }
  /** 살아 있는 줄이 없음(그 사이 지워짐·묘비) */
  | { kind: 'not_found' }
  | { kind: 'no_table' }
  | { kind: 'failed'; code: string };

/**
 * 줄 하나의 **나머지 값 칸**(`CARRY_VALUE_FIELDS`) + `updated_at` 을 읽습니다 — 줄은 **id 로만**.
 * `updated_at` 을 같이 주는 까닭: 부르는 쪽이 앞서 읽은 값과 견줘 **그 사이 바뀌었으면 옮기지 않게**(옛 값을 베껴 담지 않게).
 */
export async function readStockAssetCarryValues(id: string): Promise<CarryValuesResult> {
  const rowId = String(id ?? '');
  if (!rowId) return { kind: 'not_found' };
  let sb: ReturnType<typeof createAdminClient>;
  try {
    sb = admin();
  } catch {
    return { kind: 'failed', code: 'no_config' };
  }
  const cols = [...CARRY_VALUE_FIELDS, 'updated_at'].join(',');
  let data: unknown;
  let error: PgErr;
  try {
    const res = await sb
      .from(STOCK_ASSETS_TABLE)
      .select(cols)
      .eq('id', rowId)
      .is('removed_at', null)
      .is('app_deleted_at', null)
      .limit(1);
    data = res.data;
    error = res.error;
  } catch {
    return { kind: 'failed', code: 'network' };
  }
  if (error) {
    if (isMissingStockTable(error)) return { kind: 'no_table' };
    if (isMissingStockColumn(error, 'app_deleted_at')) return { kind: 'no_table' };
    const code = String(error?.code ?? 'unknown');
    console.warn(`${INVENTORY_LOG_TAG} code=db_error step=readStockAssetCarryValues pg=${code}`);
    return { kind: 'failed', code };
  }
  const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
  if (rows.length === 0) return { kind: 'not_found' };
  const r = rows[0];
  // 칸 이름을 적어 옮겨 담음(펼치기 금지)
  const values: Partial<Record<StockValueField, string>> = {};
  for (const f of CARRY_VALUE_FIELDS) values[f] = String(r[f] ?? '');
  return { kind: 'ok', values, updatedAt: String(r.updated_at ?? '') };
}

// ───────── 모델 사전 앱 줄(`it_model_dict` · SQL 순서표 72번) ─────────
//
// 시트 사본(it_stock_model_screen)과 **다른 표**입니다. 사본은 담기가 계속 덮어쓰고,
// 이 표에는 **사람이 앱에서 정하거나 새로 넣은 줄**만 들어갑니다. 앱 줄이 사본을 이깁니다.
// 구글시트에는 한 글자도 쓰지 않습니다.

/** 화면이 보는 앱 사전 한 줄 — 칸 이름을 적어 옮겨 담습니다(펼치기 금지) */
export type ModelDictRow = {
  id: string;
  /** catalogModelKey(모델명) — 유일 열쇠 */
  modelKey: string;
  /** sheetMatchKey(모델명) — 쓰기 길이 찾는 열쇠(유일 아님) */
  matchKey: string;
  modelRaw: string;
  item: string;
  /** state==="use" 일 때만 값이 있음 */
  inch: number | null;
  maker: string;
  state: 'use' | 'off';
  why: string;
  decidedFrom: number | null;
  createdBy: string;
  updatedBy: string;
  updatedAt: string;
};

/** 저장할 값 — 두 열쇠는 **서버가 모델명 원문에서 다시 만들어** 넘깁니다(화면 값을 안 믿음) */
export type ModelDictWrite = {
  modelKey: string;
  matchKey: string;
  modelRaw: string;
  item: string;
  inch: number | null;
  maker: string;
  state: 'use' | 'off';
  why: string;
  decidedFrom: number | null;
  by: string;
};

const MODEL_DICT_COLS =
  'id,model_key,match_key,model_raw,item,inch,maker,state,why,decided_from,created_by,updated_by,updated_at';

function dictRowOf(r: Record<string, unknown>): ModelDictRow {
  // numeric 은 Supabase 가 글자로 줄 수 있어 숫자로 바꿔 담습니다
  const raw = r.inch;
  const n = raw == null || raw === '' ? null : Number(raw);
  return {
    id: String(r.id ?? ''),
    modelKey: String(r.model_key ?? ''),
    matchKey: String(r.match_key ?? ''),
    modelRaw: String(r.model_raw ?? ''),
    item: String(r.item ?? ''),
    inch: n != null && Number.isFinite(n) ? n : null,
    maker: String(r.maker ?? ''),
    state: r.state === 'off' ? 'off' : 'use',
    why: String(r.why ?? ''),
    decidedFrom: r.decided_from == null ? null : Number(r.decided_from),
    createdBy: String(r.created_by ?? ''),
    updatedBy: String(r.updated_by ?? ''),
    updatedAt: String(r.updated_at ?? ''),
  };
}

/**
 * 앱 사전 전체(화면·계산 공용) — **예외를 안 던집니다**.
 * 스위치가 꺼져 있으면 'off', SQL 72번 전이면 'no_table'(둘 다 "앱 줄이 없다" = 시트 사본만 씁니다).
 */
export async function readModelDictRows(): Promise<
  | { kind: 'ok'; rows: ModelDictRow[] }
  | { kind: 'off' }
  | { kind: 'no_table' }
  | { kind: 'failed'; code: string }
> {
  if (!MODEL_DICT_APP_ROWS) return { kind: 'off' };
  let sb: ReturnType<typeof createAdminClient>;
  try {
    sb = admin();
  } catch {
    return { kind: 'failed', code: 'no_config' };
  }
  let data: unknown;
  let error: PgErr;
  try {
    const res = await sb
      .from(MODEL_DICT_TABLE)
      .select(MODEL_DICT_COLS)
      .order('model_key', { ascending: true })
      .limit(MODEL_DICT_READ_MAX);
    data = res.data;
    error = res.error;
  } catch {
    return { kind: 'failed', code: 'network' };
  }
  if (error) {
    if (isMissingStockTable(error)) return { kind: 'no_table' };
    const code = String(error?.code ?? 'unknown');
    console.warn(`${MODEL_DICT_LOG_TAG} code=db_error step=readModelDictRows pg=${code}`);
    return { kind: 'failed', code };
  }
  const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
  return { kind: 'ok', rows: rows.map(dictRowOf) };
}

/**
 * 앱 사전 한 줄 넣기·고치기 — `model_key` 하나 = 한 줄.
 *  - `seenUpdatedAt` 을 넘기면 **그 값이 같을 때만** 고칩니다(동시 수정은 DB 가 준 글자 그대로 `.eq`).
 *  - 안 넘기면 새 줄로 넣고, 같은 열쇠가 이미 있으면 'exists'(화면이 다시 읽어 고치기로 가야 함).
 * 두 열쇠·인치·품목 검사는 **부르는 쪽(modelDict.ts)** 이 끝낸 값이어야 합니다.
 */
export async function upsertModelDictRow(
  input: ModelDictWrite,
  seenUpdatedAt?: string,
): Promise<
  | { kind: 'ok'; row: ModelDictRow }
  | { kind: 'off' }
  | { kind: 'no_table' }
  | { kind: 'exists' }
  | { kind: 'changed' }
  | { kind: 'failed'; code: string }
> {
  if (!MODEL_DICT_APP_ROWS) return { kind: 'off' };
  let sb: ReturnType<typeof createAdminClient>;
  try {
    sb = admin();
  } catch {
    return { kind: 'failed', code: 'no_config' };
  }
  const values = {
    model_key: input.modelKey,
    match_key: input.matchKey,
    model_raw: input.modelRaw,
    item: input.item,
    inch: input.state === 'use' ? input.inch : null,
    maker: input.maker,
    state: input.state,
    why: input.why,
    decided_from: input.decidedFrom,
    updated_by: input.by,
  };
  let data: unknown;
  let error: PgErr;
  try {
    if (typeof seenUpdatedAt === 'string' && seenUpdatedAt !== '') {
      const res = await sb
        .from(MODEL_DICT_TABLE)
        .update(values)
        .eq('model_key', input.modelKey)
        .eq('updated_at', seenUpdatedAt)
        .select(MODEL_DICT_COLS);
      data = res.data;
      error = res.error;
    } else {
      const res = await sb
        .from(MODEL_DICT_TABLE)
        .insert({ ...values, created_by: input.by })
        .select(MODEL_DICT_COLS);
      data = res.data;
      error = res.error;
    }
  } catch {
    return { kind: 'failed', code: 'network' };
  }
  if (error) {
    if (isMissingStockTable(error)) return { kind: 'no_table' };
    const code = String(error?.code ?? 'unknown');
    if (code === '23505') return { kind: 'exists' };
    // 23514(검사) 등 — details 에 줄 값이 통째로 들어오므로 **code 만** 남깁니다
    console.warn(`${MODEL_DICT_LOG_TAG} code=db_error step=upsertModelDictRow pg=${code}`);
    return { kind: 'failed', code };
  }
  const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
  if (rows.length === 0) return { kind: 'changed' };
  return { kind: 'ok', row: dictRowOf(rows[0]) };
}

/**
 * 쓰기 길·읽기 보정이 쓰는 모양(`{model_key, screen}`)으로 앱 줄만.
 * 열쇠 자리에 `match_key`(시트 사본과 같은 눈), 값 자리에 state='use' 면 인치 글자·'off' 면 ''.
 */
async function readModelDictEntries(): Promise<
  { kind: 'ok'; entries: ModelScreenEntry[] } | { kind: 'failed'; code: string }
> {
  const r = await readModelDictRows();
  if (r.kind === 'off' || r.kind === 'no_table') return { kind: 'ok', entries: [] };
  if (r.kind === 'failed') return r;
  return {
    kind: 'ok',
    entries: r.rows.map((x) => ({
      model_key: x.matchKey,
      screen: x.state === 'use' && x.inch != null ? formatInch(x.inch) : '',
    })),
  };
}

/**
 * 모델 사전에서 **열쇠·인치 두 칸만** — 화면크기 계산용(앱 줄 + 시트 사본 약 290줄).
 * `readModelScreenRows` 와 달리 **예외를 안 던집니다**(쓰기 길에서 부르므로 — 못 읽으면 사양·인치를 안 바꾸고 멈춰야 함).
 *
 * ★ **앱 줄이 맨 앞** — `derive.deriveScreenInch` 가 `find` 로 처음 맞는 줄을 쓰므로 앱이 이깁니다.
 *   앱 줄이 `off`(이 모델은 인치 없음)면 값이 `` 라 `checkInch` 가 떨어뜨려 빈칸이 됩니다.
 * ★ **앱 표를 못 읽으면 `failed`** — 시트 사본만으로 계산하면 앱에서 정한 인치가 **조용히 시트 값으로 되돌아갑니다**
 *   (SQL 72번 전이나 스위치 꺼짐은 'ok' + 빈 목록 = 지금까지와 같은 값).
 * 시트 사본은 MATCH 처럼 **위 줄이 이김** → 줄 차례(sheet_row)로 돌려줍니다.
 */
export async function readModelScreenEntries(): Promise<
  { kind: 'ok'; entries: ModelScreenEntry[] } | { kind: 'failed'; code: string }
> {
  const app = await readModelDictEntries();
  if (app.kind === 'failed') return app;
  if (!MODEL_DICT_USE_MIRROR) return { kind: 'ok', entries: app.entries };

  let sb: ReturnType<typeof createAdminClient>;
  try {
    sb = admin();
  } catch {
    return { kind: 'failed', code: 'no_config' };
  }
  let data: unknown;
  let error: PgErr;
  try {
    const res = await sb
      .from(STOCK_MODEL_SCREEN_TABLE)
      .select('model_key,screen')
      .is('removed_at', null)
      .order('sheet_row', { ascending: true })
      .limit(INVENTORY_READ_PAGE);
    data = res.data;
    error = res.error;
  } catch {
    return { kind: 'failed', code: 'network' };
  }
  if (error) {
    const code = String(error?.code ?? 'unknown');
    console.warn(`${INVENTORY_LOG_TAG} code=db_error step=readModelScreenEntries pg=${code}`);
    return { kind: 'failed', code };
  }
  const rows = (Array.isArray(data) ? data : []) as { model_key?: string | null; screen?: string | null }[];
  return {
    kind: 'ok',
    entries: [
      ...app.entries,
      ...rows.map((r) => ({ model_key: String(r.model_key ?? ''), screen: String(r.screen ?? '') })),
    ],
  };
}

function modelPayload(row: NewModelScreenRow, runId: string, at: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const f of STOCK_MODEL_FIELDS) values[f] = row[f];
  return {
    ...values,
    sheet_row: row.sheet_row,
    sheet_fingerprint: row.sheet_fingerprint,
    import_run: runId,
    imported_at: at,
    removed_at: null,
  };
}

/** 모델 사전 묶음 넣기(있으면 고침) — 열쇠 (sheet_row) */
export async function upsertModelScreenRows(rows: readonly NewModelScreenRow[], runId: string): Promise<StockWriteOutcome> {
  const out: StockWriteOutcome = { written: 0, failed: [] };
  const ok: NewModelScreenRow[] = [];
  for (const row of rows) {
    const bad = checkModelScreenRow(row);
    if (bad) out.failed.push({ category: '', sheet_row: row.sheet_row, code: bad.why, field: bad.field });
    else ok.push(row);
  }
  if (!ok.length) return out;

  const sb = admin();
  const at = nowIso();
  for (const part of chunks(ok, INVENTORY_IMPORT_CHUNK)) {
    const { error } = await sb
      .from(STOCK_MODEL_SCREEN_TABLE)
      .upsert(part.map((r) => modelPayload(r, runId, at)), { onConflict: 'sheet_row' });
    if (!error) {
      out.written += part.length;
      continue;
    }
    if (!ROW_LEVEL_CODES.has(String(error.code ?? ''))) throw storeFail('upsertModelScreenRows', error);
    for (const r of part) {
      const one = await sb.from(STOCK_MODEL_SCREEN_TABLE).upsert([modelPayload(r, runId, at)], { onConflict: 'sheet_row' });
      if (!one.error) out.written += 1;
      else if (ROW_LEVEL_CODES.has(String(one.error.code ?? ''))) {
        out.failed.push({ category: '', sheet_row: r.sheet_row, code: String(one.error.code ?? 'unknown'), field: '' });
      } else throw storeFail('upsertModelScreenRows', one.error);
    }
  }
  return out;
}

/** 모델 사전에서 이번에 안 보인 줄에 removed_at(진짜 삭제 없음). 탭을 못 읽었으면 **부르지 마세요** */
export async function markRemovedModelScreenRows(runId: string, seenRows: ReadonlySet<number>): Promise<number> {
  const sb = admin();
  const alive = await readPages<{ id: string; sheet_row: number }>(
    (from, to) =>
      sb
        .from(STOCK_MODEL_SCREEN_TABLE)
        .select('id,sheet_row')
        .is('removed_at', null)
        .order('sheet_row', { ascending: true })
        .range(from, to),
    'readModelScreenRows',
  );
  const gone = alive.filter((r) => !seenRows.has(r.sheet_row));
  if (!gone.length) return 0;

  const at = nowIso();
  let removed = 0;
  for (const part of chunks(gone, INVENTORY_IMPORT_CHUNK)) {
    const { error } = await sb
      .from(STOCK_MODEL_SCREEN_TABLE)
      .update({ removed_at: at, import_run: runId, imported_at: at })
      .in('id', part.map((r) => r.id));
    if (error) throw storeFail('markRemovedModelScreenRows', error);
    removed += part.length;
  }
  return removed;
}
