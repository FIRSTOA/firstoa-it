import 'server-only';
/**
 * 오버홀 사양 기록 표(it_overhaul_specs) 읽기·쓰기 — **이 파일 한 곳만**(설계 docs/tasks/2026-12-10-spec-paste-overhaul.md §3-2·M1·M5·M6·M13·M19).
 * 원문(it_overhaul_spec_raw)은 rawStore.ts 만 — 여기서는 rawStore 함수를 부르기만 함.
 *
 * 지킬 것(supabase/overhaul_specs_schema.sql 머리 '앱이 지킬 것'):
 *  - 넣기 = insert 만, 23505 = "이미 있음"(upsert·on conflict 안 씀 — 부분 유일 색인이라 42P10). 어느 열쇠인지는 message 속 색인 이름으로만.
 *  - 여러 줄 넣다가 23505·23514(검사 — 날짜 범위 등)·22001·23502 가 나면 그 묶음만 한 줄씩 다시.
 *  - 오류는 code 만 로그·응답(details 에 자산번호 등 행 값이 들어감). 로그 머리 `[overhaul-spec]`.
 *  - 1000줄 넘는 읽기는 .range 페이지로 끝까지. 칸은 필요한 것만(mirror_written 은 거울 때만, 원문은 여기서 안 읽음).
 *  - 동시 수정 확인은 DB 가 준 updated_at 문자열 그대로 .eq(JS Date 로 바꾸지 않음).
 *  - 표 없음(SQL 전) = 42P01/PGRST205 만 → OverhaulStoreError.missingTable("SQL 먼저" 띠).
 *
 * ★ **불변식 F**(2026-12-16 남의 기기 — 설계 docs/tasks/2026-12-16-overhaul-foreign-device.md §8):
 *   **`asset_key`(자산번호)로 찾는 읽기는 전부 `oursOnly()` 를 거친다**(= `device_owner='ours'`).
 *   남의 기기도 자산번호를 가지고 그 번호가 우리 번호와 겹칠 수 있어서(사용자 답 Q4), 안 좁히면 남의 사양이
 *   우리 기기 판·IT재고·오버홀사양 시트·영업웹 기기 상세로 샌다. 거쳐야 하는 다섯 곳(§8-2) =
 *   readOverhaulActiveByKeys · readOverhaulLatestForExport · readOverhaulMirrorTodo · readOverhaulIndex · countOverhaulMirrorPending.
 *   **일부러 안 좁히는 읽기** = readOverhaulRecent(최근 기록에 남의 기기도 보여야 함) · searchOverhaulRecords(2026-12-17 기록 찾기 —
 *     업체명으로 찾는 일 자체가 남의 기기를 보려는 것. **화면에 보여 주기 전용**으로만 쓸 것) · id 로 읽는 것들(readOverhaulPartsByIds 포함 —
 *     2026-12-19 `📋 사양 표` 보기 전용 부품 칸, 원문 안 읽음, 판정·apply·시트·영업웹에 먹이지 말 것) · readOverhaulActiveByForeignKeys ·
 *     readOverhaulForPcmView(2026-12-21 PC 유지보수 거래처 창 — 고객 PC 는 남의 기기라 일부러 안 좁힘. 새 타입 OverhaulPcmViewRow,
 *     import 는 lib/contracts/pcmDetail.ts 하나, 요약 칸만 — **화면에 보여 주기 전용**).
 *   → 새 읽기를 만들 때 `asset_key` 로 좁히면 **반드시** `oursOnly`. 자세한 까닭은 lib/overhaulSpec/owner.ts 머리 주석.
 */
import { createAdminClient, isSupabaseConfigured, OVERHAUL_SPECS_TABLE } from '@/lib/supabase/server';
import {
  OVERHAUL_DATE_MAX,
  OVERHAUL_DATE_MIN,
  OVERHAUL_FIELD_MAX,
  OVERHAUL_LOG_TAG,
  OVERHAUL_MIRROR_RECLAIM_MS,
  OVERHAUL_MIRROR_WRITTEN_FORBIDDEN,
  OVERHAUL_SPEC_SLOT_NAMES,
  type OverhaulCategory,
  type OverhaulMirrorState,
  type OverhaulRawFormat,
  type OverhaulSerialCheck,
  type OverhaulSource,
} from './config';
import {
  readHidden,
  withHideNote,
  type OverhaulHidden,
  type OverhaulHideKind,
  type OverhaulHideNote,
} from './hide';
import {
  isForeignRecord,
  OVERHAUL_FOREIGN_KEY_COL,
  OVERHAUL_OWNER_COL,
  OVERHAUL_VENDOR_NAME_COL,
  OWNER_OURS,
  ownerValueProblem,
  toOverhaulOwner,
  type OverhaulOwner,
} from './owner';
import { insertOverhaulRaws, replaceOverhaulRaw } from './rawStore';
import { cleanOverhaulQuery, OVERHAUL_SEARCH_LIMIT, OVERHAUL_SEARCH_LIMIT_MAX, overhaulQueryRisky } from './search';

const T = OVERHAUL_SPECS_TABLE;
const PAGE = 1000;
const KEY_CHUNK = 100;
const ASSET_DAY_INDEX = 'it_overhaul_specs_asset_day_uq';
const SHEET_FP_INDEX = 'it_overhaul_specs_sheet_fp_uq';
const FOREIGN_DAY_INDEX = 'it_overhaul_specs_foreign_day_uq';

// ───────── 칸 ─────────

/**
 * 사람·원문에서 오는 값 칸(시트 C~M·P·Q 와 짝 — config OVERHAUL_SHEET_DB_MAP).
 * **mac_address(시트 T)는 여기 없음** — 그 칸은 SQL 블록 C 전인 DB 가 있을 수 있어 따로 다룸(아래 MAC_COL 절).
 */
export const OVERHAUL_VALUE_FIELDS = [
  'gubun',
  'os',
  'cpu',
  'board',
  'memory',
  'gpu',
  'ssd',
  'hdd',
  'power',
  'case_name',
  'worker',
  'spec_label',
  'serial_raw',
] as const;
export type OverhaulValueField = (typeof OVERHAUL_VALUE_FIELDS)[number];
export type OverhaulValues = Record<OverhaulValueField, string>;

/** 기록 한 줄(목록·판정용 — 원문·mirror_written 없음) */
export type OverhaulSpecRow = OverhaulValues & {
  id: string;
  asset_id: string;
  asset_key: string;
  raw_asset_id: string;
  /** MAC 주소 한 칸 글자(2026-12-12 — 시트 T). 블록 C 전 DB 에서 읽으면 '' */
  mac_address: string;
  /** 우리 기기 / 남의 기기(2026-12-16 — 블록 E). 블록 E 전 DB 에서 읽으면 'ours' */
  device_owner: OverhaulOwner;
  /** 업체명 — 남의 기기일 때만 값이 있음(DB 검사 `업체명이 있다 ⟺ 남의 기기`) */
  vendor_name: string;
  /** 남의 기기 같은 날 열쇠(§6-2) — 우리 기기는 늘 '' */
  foreign_key: string;
  /** ③ 기기 목록에서 치워 둔 칩 쪽지(2026-12-16 — 블록 F). 블록 F 전 DB 에서 읽으면 {} */
  list_hidden: OverhaulHidden;
  overhaul_date: string | null;
  category: OverhaulCategory;
  spec_unknown: string[];
  serial_check: OverhaulSerialCheck;
  raw_format: OverhaulRawFormat;
  raw_hash: string;
  parse_version: number;
  source: OverhaulSource;
  sheet_fingerprint: string | null;
  sheet_row_hint: number | null;
  mirror_state: OverhaulMirrorState;
  mirror_claimed_at: string | null;
  mirror_note: string;
  mirrored_at: string | null;
  stock_spec_at: string | null;
  placed_location: string;
  placed_at: string | null;
  created_by: string;
  voided_at: string | null;
  voided_by: string;
  void_reason: string;
  created_at: string;
  updated_at: string;
};

/** 거울 실행 때만 — 앱이 시트에 마지막으로 쓴 값 {칸 글자: 값} */
export type OverhaulSpecMirrorRow = OverhaulSpecRow & { mirror_written: Record<string, string> };

/**
 * MAC 주소 칸(SQL 블록 C, 2026-12-12). work_minutes 와 달리 **LIST_COLS 에 넣고**, 칸이 없는 DB 면
 * 그 칸만 빼고 한 번 다시 읽고 씁니다(아래 withMissingColumnRetry) — 거울·화면이 기록마다 MAC 을 늘 같이 봐야 해서
 * (work_minutes 는 쓰는 곳이 두 함수뿐이라 목록에서 빼는 쪽이 쌌음).
 */
const MAC_COL = 'mac_address';

/**
 * ③ 기기 목록 줄 치우기 칸(SQL 순서표 56번 = 블록 F, 2026-12-16). MAC 과 같은 방식으로 **LIST_COLS 에 넣고**,
 * 칸이 없는 DB 면 그 칸만 빼고 한 번 다시(아래 withMissingColumnRetry) — 목록을 그릴 때 그 기록 줄을 이미 읽고 있어서.
 * **넣으면 안 되는 곳**(설계 §4-3): OVERHAUL_VALUE_FIELDS · OVERHAUL_SHEET_DB_MAP · sheetSource.VALUE_COLS ·
 * mirror_written(DB 검사가 막음) · EXPORT_COLS(영업웹 기기 상세) · recordView(④ 최근 기록).
 */
const HIDE_COL = 'list_hidden';

const LIST_COL_NAMES = [
  'id',
  'asset_id',
  'asset_key',
  'raw_asset_id',
  MAC_COL,
  HIDE_COL,
  OVERHAUL_OWNER_COL,
  OVERHAUL_VENDOR_NAME_COL,
  OVERHAUL_FOREIGN_KEY_COL,
  'overhaul_date',
  'category',
  ...OVERHAUL_VALUE_FIELDS,
  'spec_unknown',
  'serial_check',
  'raw_format',
  'raw_hash',
  'parse_version',
  'source',
  'sheet_fingerprint',
  'sheet_row_hint',
  'mirror_state',
  'mirror_claimed_at',
  'mirror_note',
  'mirrored_at',
  'stock_spec_at',
  'placed_location',
  'placed_at',
  'created_by',
  'voided_at',
  'voided_by',
  'void_reason',
  'created_at',
  'updated_at',
];
const MIRROR_COL_NAMES = [...LIST_COL_NAMES, 'mirror_written'];

// ───────── 아직 없을 수 있는 칸(SQL 블록 뒤에 생김) — "빠진 칸 목록" 하나로 ─────────
//
// 블록마다 "그 칸만 빼고 한 번 더"(42703/PGRST204 + 낱말 경계 칸 이름일 때만 — 권한 오류 등은 그대로 오류).
// 칸이 다 있는 DB 에서는 **첫 번에 성공**합니다(빠진 목록이 비어 있으면 아무것도 안 뺌).

const OPTIONAL_COLUMN_GROUPS = {
  /** 블록 C(2026-12-12) — MAC 주소 */
  mac: [MAC_COL],
  /** 블록 E(2026-12-16) — 남의 기기(이 셋은 늘 같이 생기고 같이 없음) */
  owner: [OVERHAUL_OWNER_COL, OVERHAUL_VENDOR_NAME_COL, OVERHAUL_FOREIGN_KEY_COL],
  /** 블록 F(2026-12-16, 순서표 56번) — ③ 기기 목록 줄 치우기 */
  hide: [HIDE_COL],
} as const satisfies Record<string, readonly string[]>;
type OptionalGroup = keyof typeof OPTIONAL_COLUMN_GROUPS;

/** 이번 문장에서 쓸 수 있는 칸(빠진 묶음은 빼고) — withMissingColumnRetry 가 채워 줌 */
type OverhaulColumnSet = { readonly missing: ReadonlySet<OptionalGroup> };

/** 빠진 칸이 없는 DB(= 보통) */
const ALL_COLUMNS: OverhaulColumnSet = { missing: new Set<OptionalGroup>() };

/** 그 묶음 칸을 지금 쓸 수 있나 */
const hasCols = (cols: OverhaulColumnSet, group: OptionalGroup) => !cols.missing.has(group);

function droppedCols(cols: OverhaulColumnSet): ReadonlySet<string> {
  const out = new Set<string>();
  for (const g of cols.missing) for (const c of OPTIONAL_COLUMN_GROUPS[g]) out.add(c);
  return out;
}

/** 칸 이름 목록 → select 글자(빠진 칸은 뺌) */
function colsOf(names: readonly string[], cols: OverhaulColumnSet): string {
  if (!cols.missing.size) return names.join(',');
  const drop = droppedCols(cols);
  return names.filter((c) => !drop.has(c)).join(',');
}
const listCols = (cols: OverhaulColumnSet) => colsOf(LIST_COL_NAMES, cols);
const mirrorCols = (cols: OverhaulColumnSet) => colsOf(MIRROR_COL_NAMES, cols);

/**
 * ★ **불변식 F** — `asset_key` 로 찾는 읽기를 `device_owner='ours'` 로 좁히는 **한 곳**(§8-2 다섯 함수가 이것을 거침).
 * withOwner 가 false 면(= SQL 블록 E 전 DB) 그대로 — 그 DB 엔 남의 기기 기록이 생길 수 없어 결과가 같습니다.
 */
function oursOnly<Q>(q: Q, withOwner: boolean): Q {
  // 받은 질의를 그대로 돌려주는 한 줄(`extends` 로 묶으면 supabase 질의 타입이 너무 깊어져 tsc 가 멈춤 — TS2589)
  return withOwner ? (q as { eq: (column: string, value: string) => Q }).eq(OVERHAUL_OWNER_COL, OWNER_OURS) : q;
}

/** 들여오기 계획용 가벼운 칸(옛 기록 ~1,050줄 × 지문 — 판을 열 때 1번) */
export type OverhaulIndexRow = {
  id: string;
  asset_key: string;
  overhaul_date: string | null;
  raw_hash: string;
  sheet_fingerprint: string | null;
  voided_at: string | null;
  updated_at: string;
};
const INDEX_COLS = 'id,asset_key,overhaul_date,raw_hash,sheet_fingerprint,voided_at,updated_at';

/** 새 기록(id·시각은 DB 가) */
export type NewOverhaulRecord = OverhaulValues & {
  asset_id: string;
  asset_key: string;
  raw_asset_id: string;
  /** MAC 주소 한 칸 글자('' = 없음·못 읽음). 칸이 없는 DB 면 이 칸만 빼고 넣음 */
  mac_address: string;
  /**
   * 우리 기기 / 남의 기기(2026-12-16 — 블록 E). **안 넣으면 DB 기본값 'ours'**(시트 들여오기는 안 넣음 — 늘 우리 기기).
   * 남의 기기는 블록 E 전 DB 에 **넣지 않습니다**(§7-2 — 표시할 칸이 없는데 넣으면 '우리 기기'로 섞임 → no_vendor_column).
   */
  device_owner?: OverhaulOwner;
  /** 업체명 — 남의 기기면 필수, 우리 기기면 '' */
  vendor_name?: string;
  /** 남의 기기 같은 날 열쇠(§6-2) — 우리 기기는 '' */
  foreign_key?: string;
  overhaul_date: string | null;
  category: OverhaulCategory;
  spec_unknown: string[];
  serial_check: OverhaulSerialCheck;
  raw_format: OverhaulRawFormat;
  raw_hash: string;
  parse_version: number;
  source: OverhaulSource;
  sheet_fingerprint: string | null;
  sheet_row_hint: number | null;
  mirror_state: OverhaulMirrorState;
  mirror_written: Record<string, string>;
  mirrored_at: string | null;
  created_by: string;
};

// ───────── 오류 ─────────

type PgErr = { code?: string | null; message?: string | null } | null | undefined;

/** 표 오류 — message 는 쉬운 말(값 없음), code 는 DB code 만 */
export class OverhaulStoreError extends Error {
  readonly code: string;
  readonly missingTable: boolean;
  constructor(code: string, message: string, missingTable = false) {
    super(message);
    this.name = 'OverhaulStoreError';
    this.code = code;
    this.missingTable = missingTable;
  }
}

export function isOverhaulStoreError(err: unknown): err is OverhaulStoreError {
  return err instanceof OverhaulStoreError || (err instanceof Error && err.name === 'OverhaulStoreError' && 'code' in err);
}

/** 표가 아직 없음(SQL 전) — 42P01·PGRST205 만. 권한 오류 등은 오류로 */
export function isMissingOverhaulTable(err: PgErr): boolean {
  return err?.code === '42P01' || err?.code === 'PGRST205';
}

export const OVERHAUL_MISSING_TABLE_MESSAGE =
  '오버홀 사양 표가 아직 없어요 — Supabase SQL Editor 에서 supabase/overhaul_specs_schema.sql 을 먼저 실행해 주세요. 그동안은 미리보기만 돼요.';

/**
 * 아직 없는 칸 묶음 찾기 — **42703/PGRST204 + 낱말 경계 칸 이름일 때만**.
 * 권한 오류·다른 칸 오류를 "칸 없음"으로 보면 그 기능을 영영 안 쓰게 되므로 좁게 봄.
 */
function missingColumnGroup(err: PgErr): OptionalGroup | null {
  if (err?.code !== '42703' && err?.code !== 'PGRST204') return null;
  const m = String(err?.message ?? '');
  for (const g of Object.keys(OPTIONAL_COLUMN_GROUPS) as OptionalGroup[]) {
    if (OPTIONAL_COLUMN_GROUPS[g].some((c) => new RegExp(`\\b${c}\\b`).test(m))) return g;
  }
  return null;
}

/** MAC 주소 칸이 아직 없음(SQL 블록 C 전) */
export function isMissingMacColumn(err: PgErr): boolean {
  return missingColumnGroup(err) === 'mac';
}

/** 남의 기기 칸(device_owner·vendor_name·foreign_key)이 아직 없음(SQL 순서표 51번 = 블록 E 전) */
export function isMissingOwnerColumns(err: PgErr): boolean {
  return missingColumnGroup(err) === 'owner';
}

/** 줄 치우기 칸(list_hidden)이 아직 없음(SQL 순서표 56번 = 블록 F 전) — 치우기 단추만 막고 목록·저장은 그대로 */
export function isMissingListHiddenColumn(err: PgErr): boolean {
  return missingColumnGroup(err) === 'hide';
}

/** 블록 F 전 DB 에서 줄을 치우려 할 때 사람에게 보여 줄 한 줄 */
export const OVERHAUL_NO_HIDE_COLUMN_MESSAGE =
  '줄 치우기는 아직 못 해요 — Supabase SQL 순서표 56번(오버홀 블록 F)을 먼저 실행해 주세요.';

/** 블록 E 전 DB 에서 남의 기기를 넣으려 할 때 사람에게 보여 줄 한 줄 */
export const OVERHAUL_NO_OWNER_COLUMN_MESSAGE =
  '남의 기기를 적을 칸이 아직 없어요 — Supabase SQL 순서표 51번(오버홀 블록 E)을 먼저 실행해 주세요.';

/** 그 묶음 칸이 없는 DB — 부른 쪽(withMissingColumnRetry)이 그 칸만 빼고 한 번 다시 함. 아무도 안 잡으면 쉬운 말로 보임 */
class OverhaulColumnError extends OverhaulStoreError {
  readonly group: OptionalGroup;
  constructor(code: string, group: OptionalGroup) {
    super(
      code,
      group === 'mac'
        ? 'MAC 주소 칸이 아직 없어요 — Supabase SQL(오버홀 블록 C)을 먼저 실행해 주세요.'
        : group === 'hide'
          ? OVERHAUL_NO_HIDE_COLUMN_MESSAGE
          : OVERHAUL_NO_OWNER_COLUMN_MESSAGE,
    );
    this.group = group;
  }
}

/**
 * 아직 없는 칸이 있으면 **그 칸만 빼고 한 번 더**(묶음마다 한 번씩, 그 밖의 오류는 그대로 올림).
 * run 은 읽기 또는 "한 문장"짜리 쓰기여야 함 — 칸이 없으면 그 문장이 통째로 거절되므로(아무것도 안 들어감) 다시 해도 안전.
 * **칸이 다 있는 DB 에서는 첫 번에 성공**(빠진 목록이 비어 있어 아무것도 안 뺌).
 */
async function withMissingColumnRetry<R>(run: (cols: OverhaulColumnSet) => Promise<R>): Promise<R> {
  const missing = new Set<OptionalGroup>();
  for (;;) {
    try {
      return await run({ missing: new Set(missing) });
    } catch (err) {
      if (!(err instanceof OverhaulColumnError) || missing.has(err.group)) throw err;
      missing.add(err.group);
      console.warn(`${OVERHAUL_LOG_TAG} store 칸 없음(${err.group}) — 그 칸만 빼고 다시`);
    }
  }
}

/**
 * 읽은 줄에 없는 칸은 기본값으로 — MAC ''(블록 C 전: 거울은 빈 값이면 시트 R 을 안 씀) ·
 * 기기 주인 'ours' · 업체명·열쇠 ''(블록 E 전 DB 에는 남의 기기 기록이 생길 수 없음) ·
 * 치운 쪽지 {}(블록 F 전 — 아무것도 안 치운 것과 같음).
 */
function rowSafe<R>(row: R): R {
  const o = { ...(row as unknown as Record<string, unknown>) };
  if (typeof o[MAC_COL] !== 'string') o[MAC_COL] = '';
  o[HIDE_COL] = readHidden(o[HIDE_COL]);
  o[OVERHAUL_OWNER_COL] = toOverhaulOwner(o[OVERHAUL_OWNER_COL]);
  if (typeof o[OVERHAUL_VENDOR_NAME_COL] !== 'string') o[OVERHAUL_VENDOR_NAME_COL] = '';
  if (typeof o[OVERHAUL_FOREIGN_KEY_COL] !== 'string') o[OVERHAUL_FOREIGN_KEY_COL] = '';
  return o as R;
}

/** 넣을 값에서 아직 없는 칸을 뺀 사본 */
function fieldsFor<V extends object>(rec: V, cols: OverhaulColumnSet): Record<string, unknown> {
  const drop = cols.missing.size ? droppedCols(cols) : null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) if (!drop || !drop.has(k)) out[k] = v;
  return out;
}

/**
 * 블록 E 전 DB 에서는 **남의 기기를 기록으로 만들지 않음**(§7-2) — 표시할 칸이 없는데 만들면 "우리 기기"로 섞임.
 * 우리 기기(상황 1·2)는 블록 E 전에도 그대로 저장됩니다.
 */
function foreignNeedsColumns(rec: { device_owner?: string | null }, cols: OverhaulColumnSet): boolean {
  return isForeignRecord(rec) && !hasCols(cols, 'owner');
}

function storeFail(step: string, err: PgErr): OverhaulStoreError {
  const code = String(err?.code ?? 'unknown');
  if (isMissingOverhaulTable(err)) return new OverhaulStoreError(code, OVERHAUL_MISSING_TABLE_MESSAGE, true);
  const group = missingColumnGroup(err);
  if (group) return new OverhaulColumnError(code, group);
  console.warn(`${OVERHAUL_LOG_TAG} store ${step} 실패`, code);
  return new OverhaulStoreError(code, `오버홀 기록을 ${step.startsWith('read') ? '읽지' : '저장하지'} 못했어요(${code}) — 잠시 뒤 다시 해 주세요.`);
}

/** 한 줄 값 때문에 묶음이 거절된 오류(그 묶음만 한 줄씩 다시) — 유일·검사·길이·not null·날짜 꼴 */
const ROW_LEVEL_CODES = new Set(['23505', '23514', '22001', '23502', '22007', '22008', '22P02']);

/** 23505 가 어느 유일 색인인지 — foreign_day = 남의 기기 같은 날(§6-2, 블록 E) */
function duplicateIndexOf(err: PgErr): 'asset_day' | 'foreign_day' | 'sheet_fp' | 'unknown' {
  const m = String(err?.message ?? '');
  if (m.includes(ASSET_DAY_INDEX)) return 'asset_day';
  if (m.includes(FOREIGN_DAY_INDEX)) return 'foreign_day';
  if (m.includes(SHEET_FP_INDEX)) return 'sheet_fp';
  return 'unknown';
}

function admin() {
  if (!isSupabaseConfigured()) throw new OverhaulStoreError('no_config', 'Supabase 설정이 없어요 — 관리자에게 알려 주세요.');
  return createAdminClient();
}

async function readPages<R>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: PgErr }>, step: string): Promise<R[]> {
  const out: R[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw storeFail(step, error);
    const rows = (Array.isArray(data) ? data : []) as R[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

function chunks<V>(list: readonly V[], size: number): V[][] {
  const out: V[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

const uniq = (list: readonly string[]) => [...new Set(list.filter(Boolean))];

// ───────── 값 검사(넣기 전 — DB 검사와 같은 기준, 넘으면 그 줄만) ─────────

const LENGTH_FIELDS = [
  'asset_id',
  'asset_key',
  'raw_asset_id',
  ...OVERHAUL_VALUE_FIELDS,
  'mac_address',
  'created_by',
] as const satisfies readonly (keyof typeof OVERHAUL_FIELD_MAX)[];

const SLOT_NAME_SET: ReadonlySet<string> = new Set(OVERHAUL_SPEC_SLOT_NAMES);

/** 화면 문구용 칸 이름(값 없음) */
const FIELD_LABEL: Record<(typeof LENGTH_FIELDS)[number], string> = {
  asset_id: '자산번호',
  asset_key: '자산번호',
  raw_asset_id: '원문 자산번호',
  gubun: '구분',
  os: 'OS',
  cpu: 'CPU',
  board: '메인보드',
  memory: '메모리',
  gpu: '그래픽카드',
  ssd: 'SSD',
  hdd: 'HDD',
  power: 'POWER/배터리',
  case_name: '케이스',
  worker: '작업자',
  spec_label: '사양',
  serial_raw: '시리얼',
  mac_address: 'MAC 주소',
  created_by: '저장한 사람',
};

/** 날짜가 DB 범위 안인지(밖이면 null 로 넣어야 함 — 23514 막기) */
export function overhaulDateInRange(ymd: string | null | undefined): ymd is string {
  return typeof ymd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ymd) && ymd >= OVERHAUL_DATE_MIN && ymd <= OVERHAUL_DATE_MAX;
}

/** 넣을 수 없는 값이면 칸 이름(쉬운 말) — 값은 안 담음 */
export function overhaulRecordProblem(r: Partial<NewOverhaulRecord>): string | null {
  for (const f of LENGTH_FIELDS) {
    const v = (r as Record<string, unknown>)[f];
    if (typeof v === 'string' && v.length > OVERHAUL_FIELD_MAX[f]) return `${FIELD_LABEL[f]} 칸이 너무 길어요(${OVERHAUL_FIELD_MAX[f]}자까지)`;
  }
  if (r.overhaul_date != null && !overhaulDateInRange(r.overhaul_date)) return '오버홀 날짜가 범위 밖이에요';
  if (r.spec_unknown && r.spec_unknown.some((s) => !SLOT_NAME_SET.has(s))) return '자신 없는 조각 이름이 이상해요';
  if (r.raw_hash !== undefined && !/^([0-9a-f]{64})?$/.test(r.raw_hash)) return '원문 지문이 이상해요';
  if (r.sheet_fingerprint != null && !/^[0-9a-f]{64}$/.test(r.sheet_fingerprint)) return '시트 줄 지문이 이상해요';
  if (r.mirror_written && OVERHAUL_MIRROR_WRITTEN_FORBIDDEN.some((c) => c in (r.mirror_written as object))) return '거울 기록에 넣을 수 없는 칸이 있어요';
  if (r.asset_id !== undefined && r.asset_key !== undefined && (r.asset_id === '') !== (r.asset_key === '')) return '자산번호와 찾기 열쇠가 안 맞아요';
  // 남의 기기 칸(블록 E 검사와 같은 기준 — `업체명이 있다 ⟺ 남의 기기`). 잘못 만든 줄이 '우리 기기'로 섞이지 않게
  return ownerValueProblem(r);
}

// ───────── 읽기 ─────────

/**
 * 그 열쇠들의 취소 안 된 기록 전부(같은 기기·같은 날 확인 — M6). 열쇠 100개씩.
 * ★ 불변식 F — **우리 기기만**(oursOnly). 남의 기기는 번호가 겹칠 수 있어 여기 섞이면 안 됨(§8-2 1번).
 *   남의 기기 같은 날 확인은 readOverhaulActiveByForeignKeys 로 따로.
 */
export async function readOverhaulActiveByKeys(keys: readonly string[]): Promise<OverhaulSpecRow[]> {
  const list = uniq(keys);
  if (!list.length) return [];
  const supabase = admin();
  return withMissingColumnRetry(async (cols) => {
    const out: OverhaulSpecRow[] = [];
    for (const part of chunks(list, KEY_CHUNK)) {
      out.push(
        ...(await readPages<OverhaulSpecRow>(
          (from, to) =>
            oursOnly(supabase.from(T).select(listCols(cols)).in('asset_key', part), hasCols(cols, 'owner'))
              .is('voided_at', null)
              .order('asset_key', { ascending: true })
              .order('overhaul_date', { ascending: false, nullsFirst: false })
              .order('created_at', { ascending: false })
              .order('id', { ascending: true })
              .range(from, to),
          'read_by_keys',
        )),
      );
    }
    return out.map(rowSafe);
  });
}

/**
 * 남의 기기 같은 날 확인 전용(§6-2) — **`foreign_key` 로만** 찾음(불변식 F: 자산번호로는 절대 안 찾음).
 * SQL 블록 E 전 DB 면 [] — 그 DB 에는 남의 기기 기록이 생길 수 없음.
 */
export async function readOverhaulActiveByForeignKeys(keys: readonly string[]): Promise<OverhaulSpecRow[]> {
  const list = uniq(keys);
  if (!list.length) return [];
  const supabase = admin();
  return withMissingColumnRetry(async (cols) => {
    if (!hasCols(cols, 'owner')) return [];
    const out: OverhaulSpecRow[] = [];
    for (const part of chunks(list, KEY_CHUNK)) {
      out.push(
        ...(await readPages<OverhaulSpecRow>(
          (from, to) =>
            supabase
              .from(T)
              .select(listCols(cols))
              .in(OVERHAUL_FOREIGN_KEY_COL, part)
              .is('voided_at', null)
              .order(OVERHAUL_FOREIGN_KEY_COL, { ascending: true })
              .order('overhaul_date', { ascending: false, nullsFirst: false })
              .order('created_at', { ascending: false })
              .order('id', { ascending: true })
              .range(from, to),
          'read_by_foreign_keys',
        )),
      );
    }
    return out.map(rowSafe);
  });
}

/** 기기마다 가장 최근 기록(오버홀 날짜 → 같으면 나중에 만든 것 — M17). 열쇠 → 기록. 위 함수를 추려 쓰므로 **우리 기기만** */
export async function readOverhaulLatestByKeys(keys: readonly string[]): Promise<Map<string, OverhaulSpecRow>> {
  const out = new Map<string, OverhaulSpecRow>();
  for (const r of await readOverhaulActiveByKeys(keys)) {
    if (!out.has(r.asset_key)) out.set(r.asset_key, r); // 정렬이 열쇠마다 최근 것 먼저
  }
  return out;
}

/**
 * MAC 으로 지난 기록 찾기(2026-12-18 CMD 자동 처리 — 설계 §4-2·§8). 취소 안 된 **우리 기기** 기록의 (자산번호 열쇠, MAC 글자)만 — 필요한 두 칸.
 * ★ 불변식 F — **oursOnly** 를 거침(남의 기기 MAC 이 우리 기기 판정에 섞이면 안 됨).
 * 색인 없이 mac_address 글자 안에 그 MAC 이 들어 있는지(ilike)로 찾음 — 부른 쪽(mac.ts matchByMac)이 MAC 목록으로 한 번 더 정확히 맞춤.
 * MAC 꼴(AA:BB:CC:DD:EE:FF 대문자)이 아닌 값은 버림(질의 글자에 넣지 않음). MAC 칸이 아직 없는 DB(SQL 45번 전)는 [].
 */
export async function readOverhaulByMacKeys(macs: readonly string[]): Promise<{ assetKey: string; macAddress: string }[]> {
  const list = uniq(macs).filter((m) => /^[0-9A-F]{2}(?::[0-9A-F]{2}){5}$/.test(m));
  if (!list.length) return [];
  const supabase = admin();
  return withMissingColumnRetry(async (cols) => {
    if (!hasCols(cols, 'mac')) return [];
    const out: { assetKey: string; macAddress: string }[] = [];
    for (const part of chunks(list, 10)) {
      // 값에 콜론이 있어 큰따옴표로 감쌈(PostgREST 예약 글자)
      const orFilter = part.map((m) => `mac_address.ilike."%${m}%"`).join(',');
      const rows = await readPages<{ asset_key: string; mac_address: string }>(
        (from, to) =>
          oursOnly(supabase.from(T).select('id,asset_key,mac_address'), hasCols(cols, 'owner'))
            .is('voided_at', null)
            .or(orFilter)
            .order('id', { ascending: true })
            .range(from, to),
        'read_by_mac',
      );
      for (const r of rows) out.push({ assetKey: String(r.asset_key ?? ''), macAddress: String(r.mac_address ?? '') });
    }
    return out;
  });
}

/**
 * 최근 기록 목록(취소 안 된 것 — 날짜 → 만든 순). sinceYmd 가 있으면 그 날 이후만.
 * **일부러 안 좁힘**(oursOnly 없음) — 최근 기록 목록에는 남의 기기도 `🏢` 배지로 보여야 함(§8-2 "거르지 않는 읽기").
 */
export async function readOverhaulRecent(opts: { limit: number; sinceYmd?: string }): Promise<OverhaulSpecRow[]> {
  const limit = Math.max(1, Math.min(500, Math.floor(opts.limit)));
  return withMissingColumnRetry(async (cols) => {
    let q = admin().from(T).select(listCols(cols)).is('voided_at', null);
    if (opts.sinceYmd && /^\d{4}-\d{2}-\d{2}$/.test(opts.sinceYmd)) q = q.gte('overhaul_date', opts.sinceYmd);
    const { data, error } = await q
      .order('overhaul_date', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw storeFail('read_recent', error);
    return ((data ?? []) as unknown as OverhaulSpecRow[]).map(rowSafe);
  });
}

/**
 * **판(board) 후보용 자산번호 열쇠만**(2026-12-19 — 임대 중인 기기가 `확인 필요`·`사양 다름` 목록에서 조용히 빠지던 것을 고침).
 *
 * 왜 `readOverhaulRecent` 를 안 쓰고 따로 두나: 그 함수는 **화면 '최근 기록' 표용**이라 `listCols`(부품 긴 글 포함) × **최대 100건**입니다.
 * 임대 중인 기기는 판 후보 1차(창고 기기)에서 빠져 **그 100건 창으로만** 들어올 수 있는데, 더 새 기록이 100건 쌓이면
 * 그 아래가 통째로 사라져 **판정이 아예 안 돌았습니다**(칩 숫자에도 안 잡혀 고칠 길이 없음 — 2026-12-19 P1672 신고).
 * 그래서 후보 모으기는 **`asset_key` 한 칸만** 페이지로 끝까지 읽습니다(한 줄 ~60바이트 — CLAUDE.md 의 "1000줄 잘림" 교훈과 같은 고침).
 *
 * ★ 불변식 F — `oursOnly()` 를 거칩니다(남의 기기 번호가 우리 번호와 겹칠 수 있어, 거르지 않으면 남의 기록으로 우리 기기를 판정하게 됨).
 */
export async function readOverhaulRecentKeys(sinceYmd: string): Promise<string[]> {
  const supabase = admin();
  return withMissingColumnRetry(async (cols) => {
    const rows = await readPages<{ asset_key: string }>(
      (from, to) => {
        let q = oursOnly(supabase.from(T).select('asset_key'), hasCols(cols, 'owner')).is('voided_at', null);
        if (/^\d{4}-\d{2}-\d{2}$/.test(sinceYmd)) q = q.gte('overhaul_date', sinceYmd);
        // 보조 정렬 id — asset_key 는 같은 값이 여러 줄이라 그것만으로는 페이지 경계에서 차례가 흔들립니다
        return q.order('asset_key', { ascending: true }).order('id', { ascending: true }).range(from, to);
      },
      'read_recent_keys',
    );
    const out = new Set<string>();
    for (const r of rows) {
      const k = String(r.asset_key ?? '').trim();
      if (k) out.add(k);
    }
    return [...out];
  });
}

/**
 * 기록 찾기 결과 한 줄(2026-12-17) — **④ 최근 기록 표에 그리는 칸만**.
 * 원문·지문·MAC·부품 긴 글(os·cpu·memory·ssd …)·열쇠(asset_key·foreign_key)는 **안 읽음**(전송량 — 전 기간 ~1,000줄이 걸릴 수 있음).
 * mac_address 는 선택 칸으로만 둠(recordView 가 ''로 봄) — 찾기 결과에는 MAC 을 안 보여 줌.
 */
export type OverhaulSearchRow = {
  id: string;
  asset_id: string;
  device_owner: OverhaulOwner;
  vendor_name: string;
  overhaul_date: string | null;
  category: OverhaulCategory;
  gubun: string;
  spec_label: string;
  spec_unknown: string[];
  worker: string;
  source: OverhaulSource;
  raw_format: OverhaulRawFormat;
  serial_check: OverhaulSerialCheck;
  mirror_state: OverhaulMirrorState;
  mirror_note: string;
  placed_location: string;
  placed_at: string | null;
  stock_spec_at: string | null;
  voided_at: string | null;
  void_reason: string;
  created_at: string;
  updated_at: string;
  /** 찾기 결과에는 안 읽는 칸 — 최근 기록 줄(OverhaulSpecRow)과 같은 함수로 그리려고 선택 칸으로 둠 */
  mac_address?: string;
};

/** 찾기 결과에 읽는 칸(위 타입과 같아야 함) */
const SEARCH_COL_NAMES = [
  'id',
  'asset_id',
  OVERHAUL_OWNER_COL,
  OVERHAUL_VENDOR_NAME_COL,
  'overhaul_date',
  'category',
  'gubun',
  'spec_label',
  'spec_unknown',
  'worker',
  'source',
  'raw_format',
  'serial_check',
  'mirror_state',
  'mirror_note',
  'placed_location',
  'placed_at',
  'stock_spec_at',
  'voided_at',
  'void_reason',
  'created_at',
  'updated_at',
];

/** 찾기 결과 줄 — 없는 칸은 기본값으로(블록 E 전 DB: 주인 'ours'·업체명 '') */
function searchRowSafe(row: OverhaulSearchRow): OverhaulSearchRow {
  const r = row as unknown as Record<string, unknown>;
  return {
    ...row,
    device_owner: toOverhaulOwner(r[OVERHAUL_OWNER_COL]),
    vendor_name: typeof r[OVERHAUL_VENDOR_NAME_COL] === 'string' ? (r[OVERHAUL_VENDOR_NAME_COL] as string) : '',
    spec_unknown: Array.isArray(row.spec_unknown) ? row.spec_unknown : [],
  };
}

/**
 * 기록 찾기(2026-12-17 사용자 "업체명이나 자산번호 등으로 검색") — 자산번호·업체명·시리얼로 **전 기간**(취소한 것은 빼고).
 *
 * ★ **불변식 F — 일부러 안 좁힘**(oursOnly 없음): 업체명으로 찾는 일 자체가 남의 기기를 보려는 것이라 `device_owner` 를 안 건다.
 *   그래서 이 결과는 **화면에 보여 주기 전용** — 판(readOverhaulLatestByKeys)·IT재고 반영(apply)·시트 거울(sheetMirror)·
 *   영업웹 기기 상세(readOverhaulLatestForExport) 어디에도 먹이지 말 것(남의 기기 번호가 우리 번호와 겹칠 수 있음).
 *   줄마다 device_owner 를 같이 돌려주므로 화면이 `🏢 업체명` 으로 구분해 보여 준다.
 *
 * 찾는 글자 다듬기는 search.ts 한 곳(cleanOverhaulQuery) — 두 글자 미만이면 DB 를 안 읽고 빈 결과.
 */
export async function searchOverhaulRecords(input: { q: string; limit?: number }): Promise<{ rows: OverhaulSearchRow[]; capped: boolean }> {
  const clean = cleanOverhaulQuery(input.q);
  if (!clean.ok) return { rows: [], capped: false };
  // 빗장 — `.or(...)` 글자를 깨뜨릴 글자가 남아 있으면 아예 안 찾음(보통은 안 걸림)
  if (overhaulQueryRisky(clean.q) || overhaulQueryRisky(clean.key)) return { rows: [], capped: false };
  const limit = Math.max(1, Math.min(OVERHAUL_SEARCH_LIMIT_MAX, Math.floor(input.limit ?? OVERHAUL_SEARCH_LIMIT)));
  const supabase = admin();
  return withMissingColumnRetry(async (cols) => {
    const like = (col: string, v: string) => `${col}.ilike.%${v}%`;
    const or = [
      like('asset_id', clean.q),
      like('raw_asset_id', clean.q),
      like('serial_raw', clean.q),
      // 자산번호 열쇠(대문자·공백 뗌)로도 — `a-001` 로 쳐도 `A-001` 기록이 걸리게
      like('asset_key', clean.key),
      // 업체명은 남의 기기 칸(블록 E) — 칸이 없는 DB 면 그 조각을 빼고 찾음
      ...(hasCols(cols, 'owner') ? [like(OVERHAUL_VENDOR_NAME_COL, clean.q)] : []),
    ].join(',');
    const { data, error } = await supabase
      .from(T)
      .select(colsOf(SEARCH_COL_NAMES, cols))
      .is('voided_at', null)
      .or(or)
      .order('overhaul_date', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .limit(limit + 1); // 한 줄 더 읽어 "더 있음"만 봄
    if (error) throw storeFail('read_search', error);
    const rows = ((data ?? []) as unknown as OverhaulSearchRow[]).map(searchRowSafe);
    const capped = rows.length > limit;
    return { rows: capped ? rows.slice(0, limit) : rows, capped };
  });
}

/** PC 유지보수 거래처 창용 칸(원문·MAC·작업자·부품 긴 글 안 읽음). 이 목록에 raw_text·mac_address·worker 를 넣지 말 것 */
const PCM_VIEW_COL_NAMES = [
  'id',
  'asset_key',
  OVERHAUL_OWNER_COL,
  OVERHAUL_VENDOR_NAME_COL,
  'overhaul_date',
  'gubun',
  'spec_label',
  'serial_raw',
  'created_at',
];

/**
 * PC 유지보수 거래처 창 전용 줄 — **OverhaulSpecRow 와 일부러 다른 타입**(판·IT재고 반영·시트 거울·영업웹 창구 함수에 못 넘기게).
 */
export type OverhaulPcmViewRow = {
  id: string;
  asset_key: string;
  device_owner: OverhaulOwner;
  vendor_name: string;
  overhaul_date: string | null;
  gubun: string;
  spec_label: string;
  serial_raw: string;
  created_at: string;
};

/**
 * PC 유지보수 거래처 창(2026-12-21 — 설계 docs/tasks/2026-12-21-pcm-client-detail.md §3-3) — 그 거래처 works 자산번호의 오버홀 기록(취소한 것 빼고).
 *
 * ★ **불변식 F — 일부러 안 좁힘**(oursOnly 없음): 고객 PC 는 대부분 남의 기기(foreign)로 저장되므로 `device_owner` 를 안 건다.
 *   대신 ① 돌려주는 타입이 새 타입 `OverhaulPcmViewRow`(OverhaulSpecRow 아님) ② **import 하는 파일은 lib/contracts/pcmDetail.ts 하나**
 *   ③ 칸은 요약 사양·구분·날짜·S/N·주인·업체명만(원문·MAC·작업자 안 읽음) — **화면에 보여 주기 전용**. 판·apply·시트 거울·영업웹 창구에 먹이지 말 것.
 * 100개씩 `.in('asset_key')` + 페이지로 끝까지. 블록 E 전 DB 면 주인·업체명 칸만 빼고 한 번 다시('ours'·'' 로 채움).
 */
export async function readOverhaulForPcmView(assetKeys: readonly string[]): Promise<OverhaulPcmViewRow[]> {
  const keys = uniq(assetKeys);
  if (!keys.length) return [];
  const supabase = admin();
  return withMissingColumnRetry(async (cols) => {
    const out: OverhaulPcmViewRow[] = [];
    for (const part of chunks(keys, KEY_CHUNK)) {
      const rows = await readPages<Record<string, unknown>>(
        (from, to) =>
          supabase
            .from(T)
            .select(colsOf(PCM_VIEW_COL_NAMES, cols))
            .in('asset_key', part)
            .is('voided_at', null)
            .order('id', { ascending: true })
            .range(from, to),
        'read_pcm_view',
      );
      for (const r of rows) {
        const t = (k: string) => (typeof r[k] === 'string' ? (r[k] as string) : '');
        out.push({
          id: t('id'),
          asset_key: t('asset_key'),
          device_owner: toOverhaulOwner(r[OVERHAUL_OWNER_COL]),
          vendor_name: t(OVERHAUL_VENDOR_NAME_COL),
          overhaul_date: typeof r.overhaul_date === 'string' ? r.overhaul_date : null,
          gubun: t('gubun'),
          spec_label: t('spec_label'),
          serial_raw: t('serial_raw'),
          created_at: t('created_at'),
        });
      }
    }
    return out;
  });
}

/** 📋 사양 표 보기용 부품 칸(원문 raw_text 는 안 읽음 — 호스트네임이 섞임). 이 칸 목록에 raw_text 를 넣지 말 것 */
const PARTS_VIEW_COL_NAMES = ['id', 'os', 'cpu', 'board', 'memory', 'gpu', 'ssd', 'hdd', 'power', 'case_name', 'serial_raw', MAC_COL];

export type OverhaulPartsViewRow = {
  id: string;
  os: string;
  cpu: string;
  board: string;
  memory: string;
  gpu: string;
  ssd: string;
  hdd: string;
  power: string;
  case_name: string;
  serial_raw: string;
  mac_address: string;
};

/**
 * 📋 사양 표 보기(2026-12-19) — 화면에 보인 기록 id 의 부품 칸만. **id 로 읽으므로 안 좁힘**(불변식 F 의 "id 로 읽는 것들").
 * ★ 화면에 보여 주기 전용 — 판정·apply·시트 거울·영업웹 창구에 먹이지 말 것. 최대 100개·원문 없음·쓰기 0.
 */
export async function readOverhaulPartsByIds(ids: readonly string[]): Promise<OverhaulPartsViewRow[]> {
  const list = uniq(ids).slice(0, 100);
  if (!list.length) return [];
  const supabase = admin();
  return withMissingColumnRetry(async (cols) => {
    const { data, error } = await supabase.from(T).select(colsOf(PARTS_VIEW_COL_NAMES, cols)).in('id', list);
    if (error) throw storeFail('read_parts', error);
    return ((data ?? []) as unknown as Record<string, unknown>[]).map((r) => {
      const t = (k: string) => (typeof r[k] === 'string' ? (r[k] as string) : '');
      return {
        id: t('id'), os: t('os'), cpu: t('cpu'), board: t('board'), memory: t('memory'), gpu: t('gpu'), ssd: t('ssd'), hdd: t('hdd'),
        power: t('power'), case_name: t('case_name'), serial_raw: t('serial_raw'), mac_address: t(MAC_COL),
      };
    });
  });
}

/** id 로 읽기(취소된 것도) — withMirror 면 mirror_written 도. **id 로 읽으므로 안 좁힘**(섞일 수 없음) */
export async function readOverhaulByIds(ids: readonly string[], opts: { withMirror?: boolean } = {}): Promise<OverhaulSpecMirrorRow[]> {
  const list = uniq(ids);
  if (!list.length) return [];
  const supabase = admin();
  return withMissingColumnRetry(async (cols) => {
    const out: OverhaulSpecMirrorRow[] = [];
    for (const part of chunks(list, KEY_CHUNK)) {
      const { data, error } = await supabase.from(T).select(opts.withMirror ? mirrorCols(cols) : listCols(cols)).in('id', part);
      if (error) throw storeFail('read_by_ids', error);
      for (const r of (data ?? []) as unknown as OverhaulSpecMirrorRow[]) out.push(rowSafe({ ...r, mirror_written: obj(r.mirror_written) }));
    }
    return out;
  });
}

/**
 * 들여오기 계획용 — 전부(취소한 것도: 그 줄을 다시 안 들여오게). 가벼운 칸만.
 * ★ 불변식 F — **우리 기기만**(§8-2 4번): 남의 기록이 시트 줄과 "같은 기기·같은 날"로 잡혀 가짜 '확인 필요'가 남지 않게.
 */
export async function readOverhaulIndex(): Promise<OverhaulIndexRow[]> {
  const supabase = admin();
  return withMissingColumnRetry((cols) =>
    readPages<OverhaulIndexRow>(
      (from, to) =>
        oursOnly(supabase.from(T).select(INDEX_COLS), hasCols(cols, 'owner'))
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to),
      'read_index',
    ),
  );
}

/**
 * 지문(raw_hash)으로 기록 찾기 — 받은 원문함 줄을 '기록됨'으로 바꾸기 전 **서버가 다시 확인**할 때만
 * (설계 docs/tasks/2026-12-15-overhaul-collect.md C5 — 화면 말을 믿지 않음). 칸은 다섯 개만, 쓰기 0.
 * 취소된 기록도 같이 돌려줌 — 살아 있는 기록인지(voided_at === null)는 부르는 쪽이 봄.
 */
export type OverhaulRawHashRow = {
  id: string;
  raw_hash: string;
  asset_id: string;
  overhaul_date: string | null;
  voided_at: string | null;
};

const RAW_HASH_COLS = 'id,raw_hash,asset_id,overhaul_date,voided_at';

export async function readOverhaulIdsByRawHash(hashes: readonly string[]): Promise<OverhaulRawHashRow[]> {
  const list = uniq(hashes);
  if (!list.length) return [];
  const supabase = admin();
  const out: OverhaulRawHashRow[] = [];
  for (const part of chunks(list, KEY_CHUNK)) {
    const { data, error } = await supabase.from(T).select(RAW_HASH_COLS).in('raw_hash', part);
    if (error) throw storeFail('read_by_raw_hash', error);
    for (const r of (data ?? []) as unknown as Record<string, unknown>[]) {
      out.push({
        id: String(r.id ?? ''),
        raw_hash: String(r.raw_hash ?? ''),
        asset_id: String(r.asset_id ?? ''),
        overhaul_date: r.overhaul_date == null ? null : String(r.overhaul_date),
        voided_at: r.voided_at == null ? null : String(r.voided_at),
      });
    }
  }
  return out;
}

/**
 * 거울 할 일(M13) — pending · error · 5분 넘은 writing(+ includeConflict 면 conflict). ids 를 주면 그 기록만.
 * 한 번에 limit 개까지(오래된 것부터).
 * ★ 불변식 F — **우리 기기만**(§8-2 3번). runOverhaulMirror() 와 🔁(ids) 가 **둘 다 여기를 지나므로**,
 *   남의 기기는 어느 길로도 '오버홀사양' 시트에 붙지 않음(그래서 sheetMirror.ts·mirrorPlan.ts 는 변경 0).
 *   남의 기기 기록은 mirror_state 가 늘 'off' 라 상태로도 한 번 더 걸러짐(겹 자물쇠 — §8-3).
 */
export async function readOverhaulMirrorTodo(opts: { ids?: readonly string[]; includeConflict?: boolean; limit: number }): Promise<OverhaulSpecMirrorRow[]> {
  const states: OverhaulMirrorState[] = ['pending', 'error', 'writing'];
  if (opts.includeConflict) states.push('conflict');
  const limit = Math.max(1, Math.min(200, Math.floor(opts.limit)));
  return withMissingColumnRetry(async (cols) => {
    let q = oursOnly(admin().from(T).select(mirrorCols(cols)).in('mirror_state', states), hasCols(cols, 'owner')).is('voided_at', null);
    if (opts.ids) {
      const ids = uniq(opts.ids);
      if (!ids.length) return [];
      q = q.in('id', ids.slice(0, 200));
    }
    const { data, error } = await q.order('created_at', { ascending: true }).limit(limit);
    if (error) throw storeFail('read_mirror_todo', error);
    const staleBefore = Date.now() - OVERHAUL_MIRROR_RECLAIM_MS;
    return ((data ?? []) as unknown as OverhaulSpecMirrorRow[])
      .map((r) => rowSafe({ ...r, mirror_written: obj(r.mirror_written) }))
      .filter((r) => r.mirror_state !== 'writing' || !r.mirror_claimed_at || Date.parse(r.mirror_claimed_at) < staleBefore);
  });
}

/**
 * 지금 시트에 쓰는 중인 차지(writing, 5분 안) — 두 거울 실행이 같은 "맨 아래 빈 줄"에 새 줄을 겹쳐 쓰지 않게(sheetMirror 가 차지 뒤 확인).
 * 칸 id·mirror_claimed_at 만.
 */
export async function readOverhaulActiveClaims(): Promise<{ id: string; claimedAt: string }[]> {
  const since = new Date(Date.now() - OVERHAUL_MIRROR_RECLAIM_MS).toISOString();
  const { data, error } = await admin()
    .from(T)
    .select('id,mirror_claimed_at')
    .eq('mirror_state', 'writing')
    .gt('mirror_claimed_at', since)
    .limit(500);
  if (error) throw storeFail('read_claims', error);
  return ((data ?? []) as { id: string; mirror_claimed_at: string | null }[])
    .filter((r) => r.mirror_claimed_at)
    .map((r) => ({ id: String(r.id), claimedAt: String(r.mirror_claimed_at) }));
}

/**
 * 시트에 아직 못 적은 기록 수(pending·writing·error — 취소 안 된 것). count head.
 * ★ 불변식 F — **우리 기기만**(§8-2 5번): 시트에 영영 안 붙는 남의 기기가 이 숫자에 섞이지 않게(지금은 'off' 라 안 세지만 겹 자물쇠).
 */
export async function countOverhaulMirrorPending(): Promise<number> {
  return withMissingColumnRetry(async (cols) => {
    const { count, error } = await oursOnly(
      admin().from(T).select('id', { count: 'exact', head: true }).in('mirror_state', ['pending', 'writing', 'error']),
      hasCols(cols, 'owner'),
    ).is('voided_at', null);
    if (error) throw storeFail('read_count', error);
    return count ?? 0;
  });
}

function obj(v: unknown): Record<string, string> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) if (typeof val === 'string') out[k] = val;
  return out;
}

// ───────── 넣기(insert + 23505) ─────────

export type OverhaulInsertOutcome =
  | { kind: 'inserted'; id: string; updatedAt: string }
  | { kind: 'duplicate'; index: 'asset_day' | 'foreign_day' | 'sheet_fp' | 'unknown' }
  | { kind: 'invalid'; code: string; problem?: string }
  /** SQL 51번(블록 E) 전 DB 에 **남의 기기**를 넣으려 함 — 우리 기기로 섞이지 않게 안 넣음(§7-2) */
  | { kind: 'no_vendor_column' }
  | { kind: 'failed'; code: string };

/** 새 기록 + 원문(rawText 가 비면 원문 없음 — raw_format 'none' 시트 줄) */
export type OverhaulCreateItem = { record: NewOverhaulRecord; rawText: string };

/** 한 줄 넣기 — 23505 는 어느 열쇠인지, 값 문제(23514 등)는 invalid. 그 밖은 throw */
async function insertOne(rec: NewOverhaulRecord): Promise<OverhaulInsertOutcome> {
  const problem = overhaulRecordProblem(rec);
  if (problem) return { kind: 'invalid', code: 'precheck', problem };
  return withMissingColumnRetry(async (cols) => {
    if (foreignNeedsColumns(rec, cols)) return { kind: 'no_vendor_column' };
    const { data, error } = await admin()
      .from(T)
      .insert(fieldsFor(rec, cols))
      .select('id,updated_at')
      .single();
    if (error) {
      if (error.code === '23505') return { kind: 'duplicate', index: duplicateIndexOf(error) };
      if (ROW_LEVEL_CODES.has(String(error.code ?? ''))) {
        console.warn(`${OVERHAUL_LOG_TAG} store insert 한 줄 거절`, error.code);
        return { kind: 'invalid', code: String(error.code) };
      }
      throw storeFail('insert', error);
    }
    const row = data as { id: string; updated_at: string };
    return { kind: 'inserted', id: String(row.id), updatedAt: String(row.updated_at) };
  });
}

/** 묶음 넣기 — 모두 sheet_fingerprint 가 있어야 돌려받은 줄을 짝지을 수 있음. 한 줄 값 문제면 그 묶음만 한 줄씩 */
async function insertBatch(recs: NewOverhaulRecord[]): Promise<OverhaulInsertOutcome[]> {
  const fps = recs.map((r) => r.sheet_fingerprint);
  const pairable = fps.every((f): f is string => typeof f === 'string' && f.length === 64) && new Set(fps).size === fps.length;
  if (recs.length <= 1 || !pairable) {
    const out: OverhaulInsertOutcome[] = [];
    for (const r of recs) out.push(await insertOne(r));
    return out;
  }
  const data = await withMissingColumnRetry(async (cols) => {
    // 남의 기기가 섞여 있는데 칸이 없는 DB 면 한 줄씩(그 줄만 no_vendor_column, 나머지는 그대로 저장)
    if (recs.some((r) => foreignNeedsColumns(r, cols))) return null;
    const res = await admin()
      .from(T)
      .insert(recs.map((r) => fieldsFor(r, cols)))
      .select('id,updated_at,sheet_fingerprint');
    if (res.error) {
      if (ROW_LEVEL_CODES.has(String(res.error.code ?? ''))) {
        console.warn(`${OVERHAUL_LOG_TAG} store 묶음 넣기 거절 → 한 줄씩`, res.error.code, recs.length);
        return null; // 아래에서 한 줄씩(빠진 칸 판단도 insertOne 이 따로)
      }
      throw storeFail('insert', res.error);
    }
    return res.data;
  });
  if (data === null) {
    const out: OverhaulInsertOutcome[] = [];
    for (const r of recs) out.push(await insertOne(r));
    return out;
  }
  const byFp = new Map<string, { id: string; updated_at: string }>();
  for (const r of (data ?? []) as { id: string; updated_at: string; sheet_fingerprint: string | null }[]) {
    if (r.sheet_fingerprint) byFp.set(r.sheet_fingerprint, r);
  }
  return recs.map((r): OverhaulInsertOutcome => {
    const got = byFp.get(r.sheet_fingerprint as string);
    return got ? { kind: 'inserted', id: String(got.id), updatedAt: String(got.updated_at) } : { kind: 'failed', code: 'no_return' };
  });
}

/** 방금 만든 기록 되돌리기(원문을 못 넣었을 때만 — 원문 없는 기록이 남지 않게). 실패는 로그만 */
async function undoInserted(ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  const { error } = await admin().from(T).delete().in('id', ids);
  if (error) {
    console.error(`${OVERHAUL_LOG_TAG} store 원문 실패 뒤 기록 되돌리기도 실패`, error.code ?? 'unknown', ids.length);
    return false;
  }
  return true;
}

/**
 * 기록 여러 개 만들기 — 기록 insert(묶음, 한 줄 문제면 한 줄씩) → 원문 insert(같은 id).
 * 원문을 못 넣으면 그 묶음에서 방금 만든 기록을 지워 되돌림(원문 없는 기록·"이미 저장됨"인데 원문 없는 상태 방지) → failed 'raw'.
 * opts.batch = 들여오기(지문 있는 줄 여러 개) / 없으면 한 줄씩(앱 붙여넣기).
 */
export async function createOverhaulRecords(items: readonly OverhaulCreateItem[], opts: { batch?: boolean } = {}): Promise<OverhaulInsertOutcome[]> {
  if (!items.length) return [];
  const recs = items.map((it) => it.record);
  const outcomes = opts.batch ? await insertBatch(recs) : await Promise.all(recs.map((r) => insertOne(r)));
  const made = outcomes
    .map((o, i) => (o.kind === 'inserted' ? { i, id: o.id } : null))
    .filter((x): x is { i: number; id: string } => x !== null);
  if (!made.length) return outcomes;
  try {
    await insertOverhaulRaws(made.map((m) => ({ specId: m.id, text: items[m.i].rawText })));
  } catch {
    const undone = await undoInserted(made.map((m) => m.id));
    for (const m of made) outcomes[m.i] = { kind: 'failed', code: undone ? 'raw' : 'raw_orphan' };
  }
  return outcomes;
}

// ───────── 고치기 ─────────

/** "나중 것으로 바꾸기"(M6)로 덮는 칸 */
export type OverhaulReplacePatch = OverhaulValues & {
  asset_id: string;
  raw_asset_id: string;
  /** MAC 주소 — 새 원문에서 다시 읽은 값('' 면 비움). 칸이 없는 DB 면 이 칸만 빼고 씀 */
  mac_address: string;
  /**
   * 우리 기기 / 남의 기기 — **바꾸기로는 못 바꿈**(아래 replaceOverhaulRecord 가 거절).
   * ours → foreign 은 이미 시트에 붙었을 수 있어 "앱만 바꾸고 시트는 그대로"인 어긋난 상태가 됨(§9-5: [취소] → 다시 저장 한 길).
   */
  device_owner?: OverhaulOwner;
  vendor_name?: string;
  foreign_key?: string;
  category: OverhaulCategory;
  spec_unknown: string[];
  serial_check: OverhaulSerialCheck;
  raw_format: OverhaulRawFormat;
  raw_hash: string;
  parse_version: number;
  mirror_state: OverhaulMirrorState;
  created_by: string;
};

/**
 * 같은 기기·같은 날 기록을 새 원문·값으로(M6 ☑). 기록 update(updated_at 조건) → 원문 upsert.
 * 원문을 못 바꾸면 기록을 원래 값으로 되돌림(updated_at 조건) → 'failed'. 그 사이 바뀌었으면 'conflict'.
 * 시트 줄 지문(sheet_fingerprint)은 안 바꿈 — 이미 연결된 시트 줄은 M11 칸 채우기로만(원문 N 은 안 씀).
 */
export async function replaceOverhaulRecord(
  current: OverhaulSpecRow,
  patch: OverhaulReplacePatch,
  rawText: string,
): Promise<{ kind: 'updated'; updatedAt: string } | { kind: 'conflict' } | { kind: 'invalid'; problem: string } | { kind: 'failed'; code: string }> {
  const problem = overhaulRecordProblem(patch);
  if (problem) return { kind: 'invalid', problem };
  // 우리 기기 ↔ 남의 기기는 **덮어쓰기로 바꾸지 않음**(§9-5 — ours → foreign 은 이미 시트에 붙었을 수 있어
  // "앱만 바꾸고 시트는 그대로"인 어긋난 상태가 됨. [취소] → 다시 저장이 한 길).
  // 칸을 안 넘기면 '우리 기기'로 봄 — 그래야 남의 기기 기록이 옛 길(칸을 모르는 부르는 쪽)로 덮어써지지 않음.
  if ((patch.device_owner ?? OWNER_OURS) !== current.device_owner) {
    return { kind: 'invalid', problem: '우리 기기 / 남의 기기는 덮어쓰기로 못 바꿔요 — 그 기록을 [취소]한 뒤 다시 저장해 주세요.' };
  }
  const supabase = admin();
  /**
   * 덮어 쓰면 ③ 기기 목록에서 치워 둔 쪽지도 **같이 비움**(설계 R2 — 새 원문이면 다시 보여야 함).
   * 칸이 없는 DB(블록 F 전)면 fieldsFor 가 이 칸을 빼 줌.
   */
  const patchFull = { ...patch, [HIDE_COL]: {} as OverhaulHidden };
  /** 이번 update 에 어떤 칸이 들어갔는지(되돌릴 때도 같은 칸으로) */
  let writtenCols: OverhaulColumnSet = ALL_COLUMNS;
  const first = await withMissingColumnRetry(async (cols) => {
    writtenCols = cols;
    if (foreignNeedsColumns(patch, cols)) return { ok: false as const, problem: OVERHAUL_NO_OWNER_COLUMN_MESSAGE };
    const { data, error } = await supabase
      .from(T)
      .update(fieldsFor(patchFull, cols))
      .eq('id', current.id)
      .eq('updated_at', current.updated_at)
      .is('voided_at', null)
      .select('id,updated_at');
    if (error) {
      if (ROW_LEVEL_CODES.has(String(error.code ?? ''))) return { ok: false as const, problem: `값을 저장할 수 없어요(${error.code})` };
      throw storeFail('update_replace', error);
    }
    return { ok: true as const, rows: (data ?? []) as { id: string; updated_at: string }[] };
  });
  if (!first.ok) return { kind: 'invalid', problem: first.problem };
  const got = first.rows[0];
  if (!got) return { kind: 'conflict' };
  try {
    await replaceOverhaulRaw(current.id, rawText);
  } catch {
    const before: Record<string, unknown> = {};
    for (const k of Object.keys(patchFull)) before[k] = (current as unknown as Record<string, unknown>)[k];
    const back = fieldsFor(before, writtenCols);
    const { error: e2 } = await supabase.from(T).update(back).eq('id', current.id).eq('updated_at', got.updated_at);
    if (e2) console.error(`${OVERHAUL_LOG_TAG} store 바꾸기 — 원문 실패 뒤 되돌리기도 실패`, e2.code ?? 'unknown');
    return { kind: 'failed', code: e2 ? 'raw_mismatch' : 'raw' };
  }
  return { kind: 'updated', updatedAt: String(got.updated_at) };
}

/**
 * 시트 줄 지문 이어 붙이기(M7 — 앱에서 먼저 붙인 것을 사람이 시트에도 붙인 경우). 지문이 빈 기록에만.
 * 'taken' = 다른 기록이 이미 그 지문(23505).
 */
export async function linkOverhaulFingerprint(id: string, fingerprint: string, rowHint: number | null): Promise<'linked' | 'already' | 'taken'> {
  const { data, error } = await admin()
    .from(T)
    .update({ sheet_fingerprint: fingerprint, sheet_row_hint: rowHint })
    .eq('id', id)
    .is('sheet_fingerprint', null)
    .select('id');
  if (error) {
    if (error.code === '23505') return 'taken';
    throw storeFail('update_link', error);
  }
  return ((data ?? []) as unknown[]).length ? 'linked' : 'already';
}

/**
 * 시트 → 앱 빈 칸 되받기(M9) — 앱 칸이 빈 것만(부른 쪽이 고른 칸). updated_at 조건 — 그 사이 바뀌었으면 false.
 * 칸 이름은 값 칸만 허용.
 */
export async function backfillOverhaulBlanks(row: Pick<OverhaulSpecRow, 'id' | 'updated_at'> & Partial<OverhaulValues>, patch: Partial<OverhaulValues>): Promise<boolean> {
  const clean: Partial<OverhaulValues> = {};
  for (const f of OVERHAUL_VALUE_FIELDS) {
    const v = patch[f];
    if (typeof v !== 'string' || !v) continue;
    if (row[f] !== undefined && row[f] !== '') continue; // 앱 값이 있으면 안 바꿈(앱이 이김)
    if (v.length > OVERHAUL_FIELD_MAX[f]) continue;
    clean[f] = v;
  }
  if (!Object.keys(clean).length) return false;
  const { data, error } = await admin().from(T).update(clean).eq('id', row.id).eq('updated_at', row.updated_at).select('id');
  if (error) {
    if (ROW_LEVEL_CODES.has(String(error.code ?? ''))) return false;
    throw storeFail('update_backfill', error);
  }
  return ((data ?? []) as unknown[]).length > 0;
}

/** 기록 취소(M19 — 진짜 삭제 없음). 이유 필수. updated_at 조건 */
export async function voidOverhaulRecordRow(input: {
  id: string;
  updatedAt: string;
  by: string;
  reason: string;
}): Promise<{ kind: 'voided'; row: OverhaulSpecRow } | { kind: 'conflict' } | { kind: 'not_found' }> {
  const reason = input.reason.trim().slice(0, OVERHAUL_FIELD_MAX.void_reason);
  const by = input.by.trim().slice(0, OVERHAUL_FIELD_MAX.voided_by);
  if (!reason) throw new OverhaulStoreError('no_reason', '취소 이유를 적어 주세요.');
  const supabase = admin();
  // 돌려받는 칸에 아직 없는 칸이 있으면 update 가 통째로 거절됨(= 아무것도 안 바뀜) → 그 칸만 빼고 한 번 더.
  // **id 로 지우므로 안 좁힘** — 남의 기기 기록도 [취소]할 수 있어야 함(§8-2 "거르지 않는 읽기")
  const data = await withMissingColumnRetry(async (cols) => {
    const res = await supabase
      .from(T)
      .update({ voided_at: new Date().toISOString(), voided_by: by, void_reason: reason })
      .eq('id', input.id)
      .eq('updated_at', input.updatedAt)
      .is('voided_at', null)
      .select(listCols(cols));
    if (res.error) throw storeFail('update_void', res.error);
    return res.data;
  });
  const row = ((data ?? []) as unknown as OverhaulSpecRow[]).map(rowSafe)[0];
  if (row) return { kind: 'voided', row };
  const { data: exists, error: e2 } = await supabase.from(T).select('id').eq('id', input.id).maybeSingle();
  if (e2) throw storeFail('read_void', e2);
  return exists ? { kind: 'conflict' } : { kind: 'not_found' };
}

// ───────── 거울 차지(M13) ─────────

/**
 * 거울 차지 — 읽은 상태 그대로일 때만 'writing' + mirror_claimed_at = 지금(조건부 update, 이긴 실행 하나).
 * pending·error·conflict 는 상태가 같을 때, writing 은 5분 넘었고 차지 시각이 읽은 값 그대로일 때만.
 * 돌려준 token(DB 가 준 mirror_claimed_at 문자열)으로만 finishOverhaulMirror.
 */
export async function claimOverhaulMirror(row: Pick<OverhaulSpecRow, 'id' | 'mirror_state' | 'mirror_claimed_at'>): Promise<string | null> {
  const now = new Date().toISOString();
  let q = admin().from(T).update({ mirror_state: 'writing', mirror_claimed_at: now }).eq('id', row.id).is('voided_at', null);
  if (row.mirror_state === 'writing') {
    if (!row.mirror_claimed_at || Date.parse(row.mirror_claimed_at) >= Date.now() - OVERHAUL_MIRROR_RECLAIM_MS) return null;
    q = q.eq('mirror_state', 'writing').eq('mirror_claimed_at', row.mirror_claimed_at);
  } else if (row.mirror_state === 'pending' || row.mirror_state === 'error' || row.mirror_state === 'conflict') {
    q = q.eq('mirror_state', row.mirror_state);
  } else {
    return null; // off·done 은 차지 안 함
  }
  const { data, error } = await q.select('id,mirror_claimed_at');
  if (error) throw storeFail('update_claim', error);
  const got = ((data ?? []) as { id: string; mirror_claimed_at: string | null }[])[0];
  return got?.mirror_claimed_at ? String(got.mirror_claimed_at) : null;
}

export type OverhaulMirrorFinish = {
  state: Extract<OverhaulMirrorState, 'done' | 'conflict' | 'error' | 'pending'>;
  /** done 이면 꼭(DB 검사 — done 은 시트 줄 지문 있음). 이미 있으면 그대로 넘김 */
  sheetFingerprint?: string | null;
  sheetRowHint?: number | null;
  /** 앱이 지금까지 쓴 값 전부(이번 것 합친 것) — N·O·R·S 금지 */
  written?: Record<string, string>;
  /** code·칸 이름만(값 금지) */
  note: string;
  /** 시트에 실제로 썼거나 연결을 끝냈으면 true → mirrored_at */
  touched?: boolean;
};

/** 거울 끝 기록 — 내 차지(writing + 내 token)일 때만. false = 그 사이 다른 실행이 가져감 */
export async function finishOverhaulMirror(id: string, token: string, f: OverhaulMirrorFinish): Promise<'ok' | 'lost' | 'fp_taken'> {
  const patch: Record<string, unknown> = {
    mirror_state: f.state,
    mirror_note: f.note.slice(0, OVERHAUL_FIELD_MAX.mirror_note),
  };
  if (f.sheetFingerprint !== undefined) patch.sheet_fingerprint = f.sheetFingerprint;
  if (f.sheetRowHint !== undefined && f.sheetRowHint !== null && f.sheetRowHint >= 2) patch.sheet_row_hint = f.sheetRowHint;
  if (f.written) {
    const w: Record<string, string> = {};
    for (const [k, v] of Object.entries(f.written)) if (!OVERHAUL_MIRROR_WRITTEN_FORBIDDEN.includes(k as never)) w[k] = v;
    patch.mirror_written = w;
  }
  if (f.touched) patch.mirrored_at = new Date().toISOString();
  const { data, error } = await admin()
    .from(T)
    .update(patch)
    .eq('id', id)
    .eq('mirror_state', 'writing')
    .eq('mirror_claimed_at', token)
    .select('id');
  if (error) {
    if (error.code === '23505') return 'fp_taken';
    throw storeFail('update_mirror', error);
  }
  return ((data ?? []) as unknown[]).length ? 'ok' : 'lost';
}

// ───────── IT재고 쓰기 결과(참고) ─────────

/** IT재고 B·J 를 쓴 뒤 참고 칸(판정은 늘 IT재고 지금 값으로). 실패는 로그만 → false */
export async function recordOverhaulStock(id: string, r: { specWritten?: boolean; placedLocation?: string }): Promise<boolean> {
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {};
  if (r.specWritten) patch.stock_spec_at = now;
  if (r.placedLocation) {
    patch.placed_location = r.placedLocation.slice(0, OVERHAUL_FIELD_MAX.placed_location);
    patch.placed_at = now;
  }
  if (!Object.keys(patch).length) return true;
  try {
    const { error } = await admin().from(T).update(patch).eq('id', id);
    if (error) {
      console.warn(`${OVERHAUL_LOG_TAG} store IT재고 결과 기록 실패`, error.code ?? 'unknown');
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// ───────── 소요시간(SQL 블록 B — 칸이 없으면 이 기능만 꺼짐) ─────────
// work_minutes 는 LIST_COLS 에 넣지 않음 — 블록 B 전이면 모든 읽기가 42703 으로 깨지므로, 이 두 함수만 따로 읽고 씀.

const WORK_COL = 'work_minutes';

/** 블록 B 전(칸 없음) — 42703/PGRST204 + 칸 이름. 권한 오류 등은 오류로 */
export function isMissingWorkMinutesColumn(err: PgErr): boolean {
  return (err?.code === '42703' || err?.code === 'PGRST204') && String(err?.message ?? '').includes(WORK_COL);
}

/** 기록들의 소요시간(적힌 것만) — null = 칸 없음(SQL 블록 B 전). 기록이 없어도 칸이 있는지는 1줄로 확인 */
export async function readOverhaulWorkMinutes(ids: readonly string[]): Promise<Map<string, number> | null> {
  const list = uniq(ids);
  const supabase = admin();
  const out = new Map<string, number>();
  if (!list.length) {
    const { error } = await supabase.from(T).select(`id,${WORK_COL}`).limit(1);
    if (error) {
      if (isMissingWorkMinutesColumn(error)) return null;
      throw storeFail('read_work_minutes', error);
    }
    return out;
  }
  for (const part of chunks(list, KEY_CHUNK)) {
    const { data, error } = await supabase.from(T).select(`id,${WORK_COL}`).in('id', part).not(WORK_COL, 'is', null);
    if (error) {
      if (isMissingWorkMinutesColumn(error)) return null;
      throw storeFail('read_work_minutes', error);
    }
    for (const r of (data ?? []) as unknown as { id: string; work_minutes: number | null }[]) {
      if (typeof r.work_minutes === 'number') out.set(r.id, r.work_minutes);
    }
  }
  return out;
}

export type OverhaulWorkMinutesSet = { kind: 'ok'; updatedAt: string } | { kind: 'no_column' | 'conflict' | 'not_found' };

/**
 * 소요시간 적기·지우기(minutes null = 지움). 취소된 기록은 안 씀.
 * expectUpdatedAt 을 주면 그 값일 때만(최근 기록에서 고칠 때 — DB 가 준 글자 그대로 .eq). 저장 직후(방금 만든 기록)는 안 줌.
 */
export async function setOverhaulWorkMinutes(id: string, minutes: number | null, expectUpdatedAt?: string): Promise<OverhaulWorkMinutesSet> {
  const supabase = admin();
  let q = supabase.from(T).update({ [WORK_COL]: minutes }).eq('id', id).is('voided_at', null);
  if (expectUpdatedAt) q = q.eq('updated_at', expectUpdatedAt);
  const { data, error } = await q.select('id,updated_at');
  if (error) {
    if (isMissingWorkMinutesColumn(error)) return { kind: 'no_column' };
    throw storeFail('update_work_minutes', error);
  }
  const rows = (data ?? []) as unknown as { id: string; updated_at: string }[];
  if (rows.length) return { kind: 'ok', updatedAt: rows[0].updated_at };
  if (!expectUpdatedAt) return { kind: 'not_found' };
  const { data: again, error: e2 } = await supabase.from(T).select('id').eq('id', id).is('voided_at', null).limit(1);
  if (e2) throw storeFail('read_work_minutes', e2);
  return { kind: ((again ?? []) as unknown[]).length ? 'conflict' : 'not_found' };
}

// ───────── ③ 기기 목록 줄 치우기(SQL 순서표 56번 = 블록 F — 설계 2026-12-16-overhaul-list-dismiss) ─────────

export type OverhaulHideSet =
  | { kind: 'ok'; updatedAt: string; hidden: OverhaulHidden }
  /** 칸이 아직 없음(SQL 56번 전) — 치우기 단추만 막힘 */
  | { kind: 'no_column' }
  /** 그 사이 기록이 바뀜·취소됨 — 화면은 "🔄 다시 읽기"만 안내(쓴 글은 안 지움) */
  | { kind: 'conflict' }
  | { kind: 'not_found' }
  /** 남의 기기 줄에는 쓰지 않음(③ 목록에 아예 안 들어옴) */
  | { kind: 'foreign' }
  | { kind: 'invalid'; code: string };

/** 치우기 전 그 줄에서 읽는 칸(쪽지 합치기·주인·취소 확인용 — 사양·원문은 안 읽음) */
const HIDE_READ_COLS = ['id', 'updated_at', 'voided_at', OVERHAUL_OWNER_COL, HIDE_COL];

/**
 * 줄 치우기 칸이 있는 DB 인가(판을 읽을 때 1번 — 한 줄·두 칸만).
 * 없으면(SQL 56번 전) 화면이 치우기 단추 자리에 "SQL 56번 먼저"를 **누르기 전에** 보여 줍니다. 그 밖 오류는 throw.
 */
export async function readOverhaulHideReady(): Promise<boolean> {
  const { error } = await admin().from(T).select(`id,${HIDE_COL}`).limit(1);
  if (error) {
    if (isMissingListHiddenColumn(error)) return false;
    throw storeFail('read_hide_ready', error);
  }
  return true;
}

/**
 * ③ 기기 목록 쪽지 넣기·빼기(note null = 빼기 — **열쇠째**, `{"place": null}` 은 23514).
 * 지금 쪽지를 먼저 읽어 합친 뒤 **화면이 본 updated_at 글자 그대로** .eq + `.is('voided_at', null)` 로 씀
 * (기록 줄에 쓰면 updated_at 이 바뀌므로, 조건을 걸지 않으면 다른 창의 저장·소요시간과 가짜 충돌이 남).
 * 오버홀 기록 값(사양·MAC·작업자·거울)은 **한 칸도 안 건드림** — 구글시트·IT재고·영업웹에 가는 값과 무관.
 */
export async function setOverhaulListHidden(input: {
  id: string;
  kind: OverhaulHideKind;
  note: OverhaulHideNote | null;
  expectUpdatedAt: string;
}): Promise<OverhaulHideSet> {
  const supabase = admin();
  /** 이번에 쓸 수 있는 칸(블록 E·F 전 DB 면 그 칸이 빠짐) */
  let used: OverhaulColumnSet = ALL_COLUMNS;
  const row = await withMissingColumnRetry(async (cols) => {
    used = cols;
    const { data, error } = await supabase.from(T).select(colsOf(HIDE_READ_COLS, cols)).eq('id', input.id).maybeSingle();
    if (error) throw storeFail('read_hide', error);
    return (data ?? null) as Record<string, unknown> | null;
  });
  if (!hasCols(used, 'hide')) return { kind: 'no_column' };
  if (!row) return { kind: 'not_found' };
  if (isForeignRecord({ device_owner: toOverhaulOwner(row[OVERHAUL_OWNER_COL]) })) return { kind: 'foreign' };
  if (row.voided_at != null) return { kind: 'conflict' };
  if (String(row.updated_at ?? '') !== input.expectUpdatedAt) return { kind: 'conflict' };

  const next = withHideNote(readHidden(row[HIDE_COL]), input.kind, input.note);
  const { data, error } = await supabase
    .from(T)
    .update({ [HIDE_COL]: next })
    .eq('id', input.id)
    .eq('updated_at', input.expectUpdatedAt)
    .is('voided_at', null)
    .select('id,updated_at');
  if (error) {
    if (isMissingListHiddenColumn(error)) return { kind: 'no_column' };
    if (ROW_LEVEL_CODES.has(String(error.code ?? ''))) {
      console.warn(`${OVERHAUL_LOG_TAG} store 줄 치우기 거절`, String(error.code));
      return { kind: 'invalid', code: String(error.code) };
    }
    throw storeFail('update_hide', error);
  }
  const got = ((data ?? []) as { id: string; updated_at: string }[])[0];
  if (!got) return { kind: 'conflict' };
  return { kind: 'ok', updatedAt: String(got.updated_at), hidden: next };
}

// ───────── 영업웹 기기 상세 창구용 읽기(설계 2026-12-10-it-device-spec-export DV8) ─────────

/** 창구가 쓰는 좁은 기록 — 작업자·저장한 사람·원문·거울 칸은 읽지 않음(serialRaw 는 같은 PC 확인에만 쓰고 응답엔 안 나감) */
export type OverhaulExportRecord = {
  overhaulDate: string | null;
  os: string;
  cpu: string;
  board: string;
  memory: string;
  gpu: string;
  ssd: string;
  hdd: string;
  power: string;
  caseName: string;
  serialRaw: string;
  createdAt: string;
};

const EXPORT_COLS = 'overhaul_date,os,cpu,board,memory,gpu,ssd,hdd,power,case_name,serial_raw,created_at';

/**
 * 그 기기의 가장 최근 기록 하나(취소 안 된 것 — 날짜 → 만든 순). 없으면 null. 오류는 storeFail(code 만).
 * ★ 불변식 F — **우리 기기만**(§8-2 2번): 안 좁히면 번호가 겹친 남의 PC 사양이 **영업웹 견적(it-device/1)에 실림**.
 *   EXPORT_COLS 에는 새 칸을 **넣지 않음**(영업웹에 나가는 칸은 그대로 12개).
 */
export async function readOverhaulLatestForExport(assetKey: string): Promise<OverhaulExportRecord | null> {
  const key = String(assetKey ?? '');
  if (!key) return null;
  const rows = await withMissingColumnRetry(async (cols) => {
    const { data, error } = await oursOnly(admin().from(T).select(EXPORT_COLS).eq('asset_key', key), hasCols(cols, 'owner'))
      .is('voided_at', null)
      .order('overhaul_date', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .limit(1);
    if (error) throw storeFail('read_export_latest', error);
    return (data ?? []) as unknown as Record<string, string | null>[];
  });
  const r = rows[0];
  if (!r) return null;
  const t = (v: string | null | undefined) => String(v ?? '');
  return {
    overhaulDate: r.overhaul_date ? String(r.overhaul_date) : null,
    os: t(r.os),
    cpu: t(r.cpu),
    board: t(r.board),
    memory: t(r.memory),
    gpu: t(r.gpu),
    ssd: t(r.ssd),
    hdd: t(r.hdd),
    power: t(r.power),
    caseName: t(r.case_name),
    serialRaw: t(r.serial_raw),
    createdAt: t(r.created_at),
  };
}

/**
 * 자산번호 바꾸기(2026-12-17, 설계 docs/tasks/2026-12-17-asset-id-change.md §3-2) — 오버홀 기록의 번호를 새 번호로 **따라 옮김**.
 * ★ 불변식 F — 옛 번호를 찾는 읽기·고치는 쓰기 모두 `oursOnly`(= device_owner='ours'). 남의 기기(foreign_key)는 한 줄도 안 건드림.
 * - 살아 있는 기록만(voided_at 없음). 취소된 기록은 옮기지 않음.
 * - 한 줄씩 update — 새 번호에 같은 날 기록이 이미 있으면(23505) 그 줄만 건너뜀. 그 밖 오류는 거기서 멈추고 failed 로 알림.
 * - sheet_fingerprint·raw_asset_id 는 안 건드림(시트 줄 지문). 표 없음(SQL 전)은 OverhaulStoreError.missingTable 로 던짐.
 */
export async function moveOverhaulAssetKey(args: {
  oldKey: string;
  newKey: string;
  newAssetId: string;
}): Promise<{ moved: number; skipped: number; failed: number }> {
  const oldKey = String(args.oldKey ?? '');
  const newKey = String(args.newKey ?? '');
  const newAssetId = String(args.newAssetId ?? '').trim();
  if (!oldKey || !newKey || !newAssetId || oldKey === newKey) return { moved: 0, skipped: 0, failed: 0 };
  return withMissingColumnRetry(async (cols) => {
    const withOwner = hasCols(cols, 'owner');
    const { data, error } = await oursOnly(admin().from(T).select('id').eq('asset_key', oldKey), withOwner)
      .is('voided_at', null)
      .limit(PAGE);
    if (error) throw storeFail('read_move_key', error);
    const ids = ((data ?? []) as { id: string }[]).map((r) => r.id);
    let moved = 0;
    let skipped = 0;
    let failed = 0;
    for (const id of ids) {
      const { data: upd, error: uerr } = await oursOnly(
        admin().from(T).update({ asset_key: newKey, asset_id: newAssetId }).eq('id', id).eq('asset_key', oldKey),
        withOwner,
      )
        .is('voided_at', null)
        .select('id');
      if (uerr) {
        if (uerr.code === '23505') {
          skipped += 1;
          continue;
        }
        const e = storeFail('move_key', uerr); // 칸 없음·표 없음은 위로(재시도·null 처리)
        if (e instanceof OverhaulColumnError || e.missingTable) throw e;
        failed += 1;
        break;
      }
      if ((upd ?? []).length > 0) moved += 1;
    }
    return { moved, skipped, failed };
  });
}
