/**
 * IT 재고 — 구글시트와 앱 DB 를 견주는 **순수 함수**(①단계 대조·점검 화면).
 * 설계 docs/tasks/2026-12-16-inventory-leave-sheets.md §6 ①("그 자체로 쓸모" ⓐⓑ).
 *
 * ── 이 파일의 약속 ──
 *  - **import 는 타입만**(`import type`) — 실행 코드는 아무것도 끌어오지 않습니다.
 *    그래서 Node 로 바로 돌려 볼 수 있습니다(`node --experimental-strip-types 시험.ts` — Node 24는 기본).
 *  - 바깥(구글시트·Supabase·네이버·카톡)을 부르지 않습니다. 받은 값으로 세고 견주기만 합니다.
 *  - **브라우저로 가는 글자는 여기서 한 번 더 줄입니다** — 비고(history)는 앞 40자,
 *    구입처·매입가·담당자는 값 대신 "값 있음(n자)" 로만(업체명·금액·사람 이름이 화면·로그에 안 나가게).
 *
 * ── 줄 짝 짓기 ──
 *  열쇠는 **(품목, 시트 줄 번호)** 입니다. 시트 줄 번호는 `listAllAssets` 가 주지 않아서
 *  담기(lib/inventory/importFromSheets.ts)와 **똑같이** 품목 안 차례로 매깁니다(firstDataRow + 차례).
 *  → 시트 가운데에 줄이 하나 끼면 그 뒤가 전부 한 칸씩 밀려 "자산번호가 다름"으로 쭉 나옵니다.
 *    그건 값이 틀린 게 아니라 **줄이 밀린 것**이니, 담기를 한 번 더 돌리면 맞춰집니다.
 *
 * ── 못 읽은 탭(failedTabs) ──
 *  그 품목은 **견주지 않습니다**(`tabFailed: true` 로만 알림). 시트를 못 읽었는데 "앱 DB 에만 있음"으로 세면
 *  멀쩡한 줄 수백 개가 "시트에서 사라진 듯"으로 보여, 이 저장소가 늘 경계하는
 *  "못 읽은 탭을 조용히 빈 목록으로 보기"와 같은 잘못이 됩니다(lib/inventory/tabRead.ts 머리 주석).
 */
import type { Asset } from '@/lib/types';
import type {
  ModelScreenRow,
  StockAssetKeyRow,
  StockAssetRow,
  StockSyncState,
  StockValueField,
} from './assetStore';
import { dupAssetKey, skipAssetIdCheck } from './assetIdDup';
import { tidySpace } from './derive';
import type { InventoryImportResultCode, InventoryImportTab } from './importFromSheets';

// ───────── 밖으로 나가는 모양(화면이 그대로 그림) ─────────

/** 품목 한 줄 — 시트 n줄 / 앱 DB n줄 / 다른 줄 n */
export type MigrationCountRow = {
  category: string;
  /** 시트에서 읽은 줄 수 */
  sheet: number;
  /** 앱 DB 줄 수(removed_at 빈 것) */
  db: number;
  /** 시트에만 있음 */
  onlySheet: number;
  /** 앱 DB 에만 있음(시트에서 사라진 듯) */
  onlyDb: number;
  /** 양쪽에 있는데 값이 다름 */
  diff: number;
  same: number;
  /** 그 품목 탭을 못 읽음 — 숫자를 믿으면 안 됨(이때는 견주지 않아 onlySheet·onlyDb·diff·same 이 전부 0) */
  tabFailed: boolean;
};

/** 다른 칸 하나 — `field` 는 **사람이 보는 칸 이름**(예 '모델명'), 값은 아래 보기 규칙대로 줄인 글자 */
export type MigrationFieldDiff = { field: string; sheet: string; db: string };

export type MigrationDiffRow = {
  /** `${category}#${sheetRow}` */
  key: string;
  category: string;
  sheetRow: number;
  /** 시트 쪽 값(없으면 DB 쪽) */
  assetId: string;
  kind: 'only_sheet' | 'only_db' | 'diff';
  /** kind 'diff' 일 때만, 최대 MIGRATION_FIELD_MAX 개 */
  fields: MigrationFieldDiff[];
};

export type MigrationCompare = {
  counts: MigrationCountRow[];
  rows: MigrationDiffRow[];
  rowsCapped: boolean;
  /**
   * **앱이 만든 줄**(시트 줄 번호가 없음 — ③ W-F 뒤에 생김). 시트와 짝지을 자리가 없으므로
   * 대조(시트에만·DB에만·다름)에서 **빼고** 여기에만 셉니다.
   * 예전에는 `Number(null)` 이 **0** 이 되어 `품목#0` 한 자리에 몰려 "DB에만"으로 보였습니다(2026-12-20 고침).
   */
  appOnly: number;
  /**
   * **앱에서 지운 줄**(`app_deleted_at` — 시트에는 그대로 남아 있음, ③ W-E2).
   * 그 시트 줄은 "시트에만"으로 세지 않습니다(지운 게 맞으니 손볼 것이 아님).
   */
  appDeleted: number;
};

export type MigrationIssueKind = 'dup_asset_id' | 'blank_asset_id' | 'blank_model' | 'blank_spec' | 'dup_model_key';

export type MigrationIssueRow = {
  kind: MigrationIssueKind;
  /** 사람이 보는 한 줄(예 자산번호 또는 모델명) */
  label: string;
  /** 걸린 줄이 여러 품목이면 '여러 품목', 모델 사전이면 '품목항목' */
  category: string;
  /** 몇 줄이 걸렸나(중복이면 2 이상) */
  count: number;
  samples: { category: string; sheetRow: number; assetId: string; model: string }[];
};

export type MigrationIssues = {
  rows: MigrationIssueRow[];
  /** 갈래마다 **줄 수**(겹친 자산번호·모델은 "번호 개수", 빈 칸은 "기기 줄 수") — rows 가 잘려도 이 숫자는 전부 셈 */
  totals: Record<MigrationIssueKind, number>;
};

// ───────── 한도 ─────────

/** 화면에 보낼 다른 줄 수(숫자는 전부 세고 목록만 자름) */
export const MIGRATION_ROW_MAX = 300;
/** 한 줄에서 보여 줄 "다른 칸" 수 */
export const MIGRATION_FIELD_MAX = 6;
/** 점검 갈래 하나에 보낼 줄 수(totals 는 전부 셈) */
export const MIGRATION_ISSUE_MAX = 200;
/** 한 갈래 줄에 보여 줄 보기(samples) 수 */
export const MIGRATION_SAMPLE_MAX = 5;
/** 비고처럼 긴 글은 앞 40자만 보고 견주고, 보여 줄 때도 40자까지 */
const HEAD_LEN = 40;
/** 보통 칸을 보여 줄 때의 길이 */
const SHOW_LEN = 120;

// ───────── 칸마다: 값 꺼내기 · 보여 주기 규칙 ─────────

/**
 * - `full`  = 값 전체를 견주고 120자까지 보여 줌
 * - `short` = 값 전체를 견주고 **40자까지만** 보여 줌(업체명·종료일 — 대조에 필요해서 보여 주되 짧게)
 * - `head`  = **길이와 앞 40자만** 견주고 40자까지 보여 줌(비고 — 업체명이 섞여 있고 아주 긺)
 * - `hidden`= 값 전체를 견주되 **값은 안 보여 줌**(구입처·매입가·담당자 — 금액·사람 이름)
 */
type FieldView = 'full' | 'short' | 'head' | 'hidden';

type FieldRule = {
  /** 사람이 보는 칸 이름 */
  label: string;
  view: FieldView;
  /** 시트에서 온 Asset 에서 이 칸 값 꺼내기 */
  of: (a: Asset) => string;
};

const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));

/**
 * **lib/inventory/importFromSheets.ts 의 `valuesOf` 와 같은 짝이어야 합니다 — 한쪽을 고치면 둘 다 고칠 것.**
 * (담기가 넣은 값과 다른 길로 꺼내면 멀쩡한 줄이 "다름"으로 보입니다.)
 * 칸이 늘면 TypeScript 가 여기서 "빠진 칸" 오류를 냅니다(StockValueField 를 전부 적어야 하는 모양이라서).
 * 차례 = 화면에 보여 줄 차례(위에 있을수록 사람이 먼저 봄).
 */
const FIELDS: { [K in StockValueField]: FieldRule } = {
  asset_id: { label: '자산번호', view: 'full', of: (a) => str(a.assetId) },
  model: { label: '모델명', view: 'full', of: (a) => str(a.model) },
  brand: { label: '제조사', view: 'full', of: (a) => str(a.brand) },
  location: { label: '위치', view: 'full', of: (a) => str(a.location) },
  serial_no: { label: '시리얼', view: 'full', of: (a) => str(a.serialNo) },
  spec_label: { label: '사양', view: 'full', of: (a) => str(a.specLabel) },
  screen: { label: '화면크기', view: 'full', of: (a) => str(a.screen) },
  sub_item: { label: '품목', view: 'full', of: (a) => str(a.subItem) },
  gubun_code: { label: '구분', view: 'full', of: (a) => str(a.gubunCode) },
  vga: { label: 'VGA', view: 'full', of: () => '' },
  client_name: { label: '업체명', view: 'short', of: (a) => str(a.clientName) },
  end_date: { label: '종료일', view: 'short', of: (a) => str(a.endDate) },
  history: { label: '비고', view: 'head', of: (a) => str(a.history) },
  overhaul_date: { label: '오버홀날짜', view: 'full', of: (a) => str(a.overhaulDate) },
  usage_class: { label: '용도구분', view: 'full', of: (a) => str(a.usageClass) },
  reserved_by: { label: '예약자', view: 'full', of: (a) => str(a.reservedBy) },
  reserved_at: { label: '예약일', view: 'full', of: (a) => str(a.reservedAt) },
  vendor: { label: '구입처', view: 'hidden', of: (a) => str(a.vendor) },
  purchase_price: { label: '매입가', view: 'hidden', of: (a) => str(a.purchasePrice) },
  manager: { label: '담당자', view: 'hidden', of: (a) => str(a.manager) },
  os: { label: 'OS', view: 'full', of: (a) => str(a.os) },
  cpu: { label: 'CPU', view: 'full', of: (a) => str(a.cpu) },
  motherboard: { label: '메인보드', view: 'full', of: (a) => str(a.motherboard) },
  memory: { label: '메모리', view: 'full', of: (a) => str(a.ram) },
  gpu: { label: '그래픽', view: 'full', of: (a) => str(a.gpu) },
  ssd: { label: 'SSD', view: 'full', of: (a) => str(a.ssd) },
  hdd: { label: 'HDD', view: 'full', of: (a) => str(a.hdd) },
  power: { label: '파워', view: 'full', of: (a) => str(a.power) },
  case_name: { label: '케이스', view: 'full', of: (a) => str(a.caseName) },
};

/** 견줄 차례 = 위 FIELDS 에 적은 차례(빠진 칸이 생기지 않게 목록을 따로 만들지 않습니다) */
const FIELD_ORDER = Object.keys(FIELDS) as StockValueField[];

/**
 * 견줄 때 쓰는 글자 — 'head'(비고) 만 "길이 + 앞 40자" 로 줄여서 봅니다.
 *
 * **공백은 접어서 견줍니다**(`tidySpace`) — 담기가 모델명·사양의 겹친 공백을 다듬어 넣기 때문에,
 * 접지 않으면 우리가 일부러 정리한 줄이 영영 "칸이 달라요"로 쌓입니다(2026-12-19).
 * 비고는 담을 때 원문 그대로 넣지만, 여기서는 **양쪽에 같은 함수**를 쓰므로 길이도 같은 기준이 됩니다.
 */
function compareKey(view: FieldView, v: string): string {
  const t = tidySpace(v);
  return view === 'head' ? `${t.length}\u0000${t.slice(0, HEAD_LEN)}` : t;
}

/** 보여 줄 글자 — 줄바꿈·겹친 공백은 한 칸으로(표가 깨지지 않게) */
function show(view: FieldView, v: string): string {
  if (view === 'hidden') return v === '' ? '(비어 있음)' : `(값 있음 · ${v.length}자)`;
  const one = v.replace(/\s+/g, ' ').trim();
  if (one === '') return '(비어 있음)';
  const cap = view === 'full' ? SHOW_LEN : HEAD_LEN;
  return one.length <= cap ? one : `${one.slice(0, cap)}… (총 ${v.length}자)`;
}

/** 짧게 보여 줄 글자(자산번호·모델명 같은 한 줄 값) */
function brief(v: unknown, cap = 60): string {
  const one = str(v).replace(/\s+/g, ' ').trim();
  return one.length <= cap ? one : `${one.slice(0, cap)}…`;
}

/** 앱 DB 줄이 값 칸까지 있는 줄인지(가벼운 읽기 `readStockAssetKeys` 는 자산번호만 있음) */
function withValues(row: StockAssetKeyRow | StockAssetRow): StockAssetRow | null {
  return typeof (row as StockAssetRow).model === 'string' ? (row as StockAssetRow) : null;
}

/**
 * 시트 줄 하나 ↔ 앱 DB 줄 하나의 다른 칸.
 * 가벼운 DB 줄(StockAssetKeyRow)을 넘기면 **자산번호만** 견줍니다(줄이 밀렸는지·빠졌는지는 그것만으로도 보임).
 */
export function diffFieldsOf(asset: Asset, row: StockAssetKeyRow | StockAssetRow): MigrationFieldDiff[] {
  const full = withValues(row);
  const out: MigrationFieldDiff[] = [];
  for (const field of FIELD_ORDER) {
    if (!full && field !== 'asset_id') continue;
    const rule = FIELDS[field];
    const sheetValue = rule.of(asset);
    const dbValue = full ? str(full[field]) : str(row.asset_id);
    if (compareKey(rule.view, sheetValue) === compareKey(rule.view, dbValue)) continue;
    out.push({ field: rule.label, sheet: show(rule.view, sheetValue), db: show(rule.view, dbValue) });
    if (out.length >= MIGRATION_FIELD_MAX) break;
  }
  return out;
}

// ───────── 대조 ─────────

export type CompareInput = {
  assets: readonly Asset[];
  dbRows: readonly StockAssetKeyRow[] | readonly StockAssetRow[];
  /** 이번에 못 읽은 탭(품목) 이름 */
  failedTabs: readonly string[];
  /**
   * **앱에서 지운 줄**(`assetStore.readAppDeletedStockRows`) — 그 시트 줄을 "시트에만"으로 세지 않으려고 받습니다.
   * 안 주면 예전과 글자까지 같습니다(운영에서는 ③ W-E2 를 켜기 전까지 늘 0줄).
   */
  appDeleted?: readonly { category: string; sheetRow: number | null }[];
  /** 화면에 보낼 다른 줄 수(기본 MIGRATION_ROW_MAX) */
  rowMax?: number;
  /**
   * 시트 데이터가 시작하는 줄 번호 — 액션이 `STOCK_SHEET_FIRST_DATA_ROW`(lib/inventory/config.ts)를 넘깁니다.
   * 여기에 숫자를 적어 두면 사본이 되므로 **값은 부르는 쪽에서** 받습니다(Node 시험용 기본값만 2).
   */
  firstDataRow?: number;
};

export function compareSheetAndDb(input: CompareInput): MigrationCompare {
  const rowMax = Math.max(0, Math.trunc(input.rowMax ?? MIGRATION_ROW_MAX));
  const firstRow = Math.trunc(input.firstDataRow ?? 2);
  const failed = new Set(input.failedTabs.map((t) => str(t)));

  // 품목 차례 = 시트에서 온 차례(= CATEGORIES 차례) → 앱 DB 에만 있는 품목 → 못 읽은 탭
  const order: string[] = [];
  const seenCategory = new Set<string>();
  const addCategory = (c: string) => {
    if (c === '' || seenCategory.has(c)) return;
    seenCategory.add(c);
    order.push(c);
  };

  // ⓐ 시트 쪽 — 담기와 **같은 규칙**으로 줄 번호를 매깁니다(품목 안 차례)
  const sheetByCategory = new Map<string, Map<number, Asset>>();
  for (const asset of input.assets) {
    const category = str(asset.category);
    if (category === '' || failed.has(category)) continue;
    addCategory(category);
    let rows = sheetByCategory.get(category);
    if (!rows) {
      rows = new Map<number, Asset>();
      sheetByCategory.set(category, rows);
    }
    rows.set(firstRow + rows.size, asset);
  }

  // ⓑ 앱 DB 쪽 — "사라짐" 표시가 붙은 줄은 세지 않습니다.
  //    **앱이 만든 줄(시트 줄 번호 없음)은 짝지을 자리가 없어** 대조에서 빼고 따로 셉니다(appOnly).
  const dbByCategory = new Map<string, Map<number, StockAssetKeyRow | StockAssetRow>>();
  const appOnlyByCategory = new Map<string, number>();
  let appOnly = 0;
  for (const row of input.dbRows) {
    if (row.removed_at) continue;
    const category = str(row.category);
    if (category === '') continue;
    addCategory(category);
    const sheetRow = row.sheet_row;
    if (typeof sheetRow !== 'number' || !Number.isFinite(sheetRow)) {
      appOnly += 1;
      appOnlyByCategory.set(category, (appOnlyByCategory.get(category) ?? 0) + 1);
      continue;
    }
    let rows = dbByCategory.get(category);
    if (!rows) {
      rows = new Map<number, StockAssetKeyRow | StockAssetRow>();
      dbByCategory.set(category, rows);
    }
    rows.set(sheetRow, row);
  }

  // ⓒ 앱에서 지운 줄 — 그 시트 줄은 "시트에만"으로 세지 않습니다(지운 게 맞으니 손볼 것이 아님)
  const appDeletedKeys = new Set<string>();
  for (const r of input.appDeleted ?? []) {
    const category = str(r.category);
    if (category === '' || typeof r.sheetRow !== 'number' || !Number.isFinite(r.sheetRow)) continue;
    appDeletedKeys.add(`${category}#${r.sheetRow}`);
  }
  const appDeleted = input.appDeleted?.length ?? 0;

  for (const tab of failed) addCategory(tab);

  const counts: MigrationCountRow[] = [];
  const rows: MigrationDiffRow[] = [];
  let rowsCapped = false;
  const push = (row: MigrationDiffRow) => {
    if (rows.length < rowMax) rows.push(row);
    else rowsCapped = true;
  };

  for (const category of order) {
    const sheetRows = sheetByCategory.get(category) ?? new Map<number, Asset>();
    const dbRows = dbByCategory.get(category) ?? new Map<number, StockAssetKeyRow | StockAssetRow>();
    const line: MigrationCountRow = {
      category,
      sheet: sheetRows.size,
      // 앱 DB 줄 수 = 시트와 짝지을 줄 + 앱이 만든 줄(둘 다 살아 있는 줄이라 "앱 DB 줄" 숫자는 예전 그대로)
      db: dbRows.size + (appOnlyByCategory.get(category) ?? 0),
      onlySheet: 0,
      onlyDb: 0,
      diff: 0,
      same: 0,
      tabFailed: failed.has(category),
    };
    // 못 읽은 탭은 **견주지 않습니다**(머리 주석 참고) — 담긴 줄 수만 보여 줍니다
    if (line.tabFailed) {
      counts.push(line);
      continue;
    }

    const numbers = [...new Set([...sheetRows.keys(), ...dbRows.keys()])].sort((a, b) => a - b);
    for (const sheetRow of numbers) {
      const asset = sheetRows.get(sheetRow);
      const row = dbRows.get(sheetRow);
      const key = `${category}#${sheetRow}`;
      if (asset && !row) {
        // 앱에서 지운 줄이면 시트에 남아 있는 게 맞습니다 — "시트에만"으로 세지 않습니다(위 appDeleted 로 따로 셈)
        if (appDeletedKeys.has(key)) continue;
        line.onlySheet += 1;
        push({ key, category, sheetRow, assetId: brief(asset.assetId), kind: 'only_sheet', fields: [] });
        continue;
      }
      if (!asset && row) {
        line.onlyDb += 1;
        push({ key, category, sheetRow, assetId: brief(row.asset_id), kind: 'only_db', fields: [] });
        continue;
      }
      if (!asset || !row) continue;
      const fields = diffFieldsOf(asset, row);
      if (!fields.length) {
        line.same += 1;
        continue;
      }
      line.diff += 1;
      push({ key, category, sheetRow, assetId: brief(asset.assetId) || brief(row.asset_id), kind: 'diff', fields });
    }
    counts.push(line);
  }

  return { counts, rows, rowsCapped, appOnly, appDeleted };
}

// ───────── 점검(중복 자산번호·빈 칸) ─────────

/**
 * 자산번호 묶는 열쇠 — 규칙은 `./assetIdDup` **한 곳**(IT 재고 리스트 경고와 숫자가 같아야 합니다).
 */
const loseAssetKey = dupAssetKey;

/** 모델 사전에서 "같은 모델"로 보는 열쇠 — 담기가 넣어 둔 model_key 를 그대로 씁니다(없으면 소문자) */
function modelKeyOf(row: ModelScreenRow): string {
  const key = str(row.model_key).trim();
  return key !== '' ? key : str(row.model_raw).trim().toLowerCase();
}

/** 모델 사전 줄을 보여 줄 때 '품목' 자리에 넣는 글자(기기 줄과 구별되게) */
const MODEL_ISSUE_CATEGORY = '품목항목';

type Sample = MigrationIssueRow['samples'][number];

/** 앱이 만든 줄은 시트 줄 번호가 없습니다(null) → 0 으로 두면 화면이 '-' 로 그립니다 */
function sheetRowNum(v: number | null | undefined): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function sampleOf(row: StockAssetRow): Sample {
  return {
    category: str(row.category),
    sheetRow: sheetRowNum(row.sheet_row),
    assetId: brief(row.asset_id),
    model: brief(row.model, 80),
  };
}

export type IssuesInput = { dbRows: readonly StockAssetRow[]; modelRows: readonly ModelScreenRow[] };

/**
 * 겹친 자산번호가 **몇 가지**인지만 셉니다(목록은 findStockIssues 가 만듭니다).
 * 첫 화면 숫자 카드용 — 가벼운 읽기(`readStockAssetKeys`)만으로 돌게 자산번호 칸 하나만 봅니다.
 * 묶는 규칙은 `loseAssetKey` 한 곳이라 findStockIssues 의 `dup_asset_id` 숫자와 **반드시 같습니다**.
 */
export function countDupAssetIds(
  rows: readonly Pick<StockAssetKeyRow, 'asset_id' | 'removed_at'>[],
): number {
  const seen = new Map<string, number>();
  for (const row of rows) {
    if (row.removed_at) continue;
    // 번호가 원래 없는 기기(`없음`·`미부착` …)는 겹침으로 세지 않습니다 — assetIdDup 머리 주석
    if (skipAssetIdCheck(row.asset_id)) continue;
    const key = loseAssetKey(row.asset_id);
    if (key === '') continue;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  let dup = 0;
  for (const n of seen.values()) if (n > 1) dup += 1;
  return dup;
}

/**
 * 담긴 줄에서 **사람이 손봐야 할 것**을 찾습니다(지금은 어느 화면에서도 못 보던 것들).
 *  - `dup_asset_id` — 같은 자산번호가 두 줄 이상(**품목이 달라도 중복**. 이 화면의 가장 큰 쓸모)
 *  - `blank_asset_id` · `blank_model` · `blank_spec` — 빈 칸
 *  - `dup_model_key` — '품목항목' 사전에 같은 모델이 두 줄 이상(시트 MATCH 가 엉뚱한 줄을 찾을 수 있음)
 *
 * 빈 칸은 **그 품목에서 그 칸을 한 줄이라도 채운 적이 있을 때만** 셉니다 —
 * 그 탭에 칸 자체가 없는 품목(예: 사양 칸이 없는 탭)을 통째로 "빈 칸"으로 걸고넘어지지 않게.
 */
export function findStockIssues(input: IssuesInput): MigrationIssues {
  const totals: Record<MigrationIssueKind, number> = {
    dup_asset_id: 0,
    blank_asset_id: 0,
    blank_model: 0,
    blank_spec: 0,
    dup_model_key: 0,
  };
  const rows: MigrationIssueRow[] = [];

  const byAssetKey = new Map<string, StockAssetRow[]>();
  const blankAssetId: StockAssetRow[] = [];
  const blankModel: StockAssetRow[] = [];
  const blankSpec: StockAssetRow[] = [];
  const hasModel = new Set<string>();
  const hasSpec = new Set<string>();

  for (const row of input.dbRows) {
    if (row.removed_at) continue;
    const category = str(row.category);
    // 번호가 원래 없는 기기는 겹침·빈칸 **어느 쪽으로도** 세지 않습니다(사람이 일부러 적은 글자).
    const noId = skipAssetIdCheck(row.asset_id);
    const key = noId ? '' : loseAssetKey(row.asset_id);
    if (noId) { /* 세지 않음 */ }
    else if (key === '') blankAssetId.push(row);
    else {
      const list = byAssetKey.get(key);
      if (list) list.push(row);
      else byAssetKey.set(key, [row]);
    }
    if (str(row.model).trim() === '') blankModel.push(row);
    else hasModel.add(category);
    if (str(row.spec_label).trim() === '') blankSpec.push(row);
    else hasSpec.add(category);
  }

  // ⓐ 겹친 자산번호 — 많이 겹친 것부터
  const dups = [...byAssetKey.values()].filter((list) => list.length > 1);
  dups.sort((a, b) => b.length - a.length || loseAssetKey(a[0].asset_id).localeCompare(loseAssetKey(b[0].asset_id)));
  totals.dup_asset_id = dups.length;
  for (const list of dups.slice(0, MIGRATION_ISSUE_MAX)) {
    const cats = new Set(list.map((r) => str(r.category)));
    rows.push({
      kind: 'dup_asset_id',
      label: brief(list[0].asset_id),
      category: cats.size === 1 ? [...cats][0] : '여러 품목',
      count: list.length,
      samples: list.slice(0, MIGRATION_SAMPLE_MAX).map(sampleOf),
    });
  }

  // ⓑ 빈 칸 — 줄마다 한 줄씩
  const blanks: { kind: MigrationIssueKind; list: StockAssetRow[]; only: Set<string> | null }[] = [
    { kind: 'blank_asset_id', list: blankAssetId, only: null },
    { kind: 'blank_model', list: blankModel, only: hasModel },
    { kind: 'blank_spec', list: blankSpec, only: hasSpec },
  ];
  for (const { kind, list, only } of blanks) {
    const picked = only ? list.filter((r) => only.has(str(r.category))) : list;
    totals[kind] = picked.length;
    for (const row of picked.slice(0, MIGRATION_ISSUE_MAX)) {
      rows.push({
        kind,
        label: brief(row.asset_id) || '(자산번호 없음)',
        category: str(row.category),
        count: 1,
        samples: [sampleOf(row)],
      });
    }
  }

  // ⓒ '품목항목' 사전에 겹친 모델
  const byModel = new Map<string, ModelScreenRow[]>();
  for (const row of input.modelRows) {
    if (row.removed_at) continue;
    const key = modelKeyOf(row);
    if (key === '') continue;
    const list = byModel.get(key);
    if (list) list.push(row);
    else byModel.set(key, [row]);
  }
  const modelDups = [...byModel.values()].filter((list) => list.length > 1);
  modelDups.sort((a, b) => b.length - a.length || modelKeyOf(a[0]).localeCompare(modelKeyOf(b[0])));
  totals.dup_model_key = modelDups.length;
  for (const list of modelDups.slice(0, MIGRATION_ISSUE_MAX)) {
    rows.push({
      kind: 'dup_model_key',
      label: brief(list[0].model_raw, 80),
      category: MODEL_ISSUE_CATEGORY,
      count: list.length,
      samples: list.slice(0, MIGRATION_SAMPLE_MAX).map((r) => ({
        category: MODEL_ISSUE_CATEGORY,
        sheetRow: Number(r.sheet_row),
        assetId: '',
        model: brief(r.model_raw, 80),
      })),
    });
  }

  return { rows, totals };
}

// ───────── 액션이 돌려주는 모양(화면이 쓰는 타입) ─────────
//
// 'use server' 파일은 **async 함수만** export 할 수 있어서, 액션 결과 타입은 여기(lib)에 둡니다.
// (CLAUDE.md "상수·목록·타입은 lib/ 로" — lib/feedback.ts 와 같은 까닭)

export type MigrationFailCode = 'not_same_site' | 'no_table' | 'no_config' | 'no_sheet' | 'db_error' | 'internal';
export type MigrationFail = { ok: false; code: MigrationFailCode; message: string };

/** 마지막 담기 상태 — **숫자와 탭 이름만**(자산번호·업체명은 담기 쪽에서도 안 적습니다) */
export type MigrationSyncView = {
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  errorCode: string | null;
  /** 쉬운 말 한 줄('' = 괜찮음) */
  error: string;
  counts: Record<string, number>;
  tabs: InventoryImportTab[];
};

export type MigrationOverviewOk = {
  ok: true;
  code: 'ok';
  message: string;
  /** 담기 스위치(INVENTORY_IMPORT_ENABLED) */
  importOn: boolean;
  /** 표를 만드는 SQL 순서표 번호 */
  sqlStep: number;
  /** 품목별 담긴 줄 수 */
  categories: { category: string; db: number }[];
  dbTotal: number;
  /** '품목항목' 사본 줄 수 */
  modelRows: number;
  modelTab: string;
  /**
   * 겹친 자산번호 수(같은 번호가 두 줄 이상 — **품목이 달라도 중복**). 이 화면의 가장 큰 쓸모라
   * 첫 화면 카드에 바로 보입니다. 앱 DB 가벼운 읽기 한 번으로 셉니다(구글시트는 안 읽음).
   * null = 못 셈(읽기 실패 등) — 0 과 다릅니다.
   */
  dupAssetIds: number | null;
  sync: MigrationSyncView | null;
  /**
   * 아래 둘은 `sync` 안에 있는 값을 **한 겹 밖에도 둔 것**(화면 카드가 바로 읽게) —
   * 값을 만드는 곳은 `syncViewOf` 한 곳이니 서로 달라질 일은 없습니다.
   */
  lastImportAt: string;
  lastError: string;
};
export type MigrationOverviewResult = MigrationOverviewOk | MigrationFail;

export type MigrationCompareOk = {
  ok: true;
  code: 'ok';
  message: string;
  /** 고른 품목('' = 전부) */
  category: string;
  /**
   * 칸 값까지 견줬는지. **전부 보기는 자산번호만** 견줍니다(앱 DB 를 가볍게 읽어 전송량을 아낍니다) —
   * 칸 값을 보려면 품목을 하나 고르세요.
   */
  valueCompared: boolean;
  /** 이번에 못 읽은 탭(품목) 이름 */
  failedTabs: string[];
  /** 시트를 읽은 때 */
  readAt: string;
  compare: MigrationCompare;
};
export type MigrationCompareResult = MigrationCompareOk | MigrationFail;

export type MigrationIssuesOk = {
  ok: true;
  code: 'ok';
  message: string;
  /** 살펴본 줄 수 */
  checkedRows: number;
  checkedModelRows: number;
  issues: MigrationIssues;
};
export type MigrationIssuesResult = MigrationIssuesOk | MigrationFail;

/** [지금 담기] 결과 — 담기 쪽 결과에서 **숫자와 탭 이름만** 옮겨 담은 것 */
export type MigrationImportView = {
  startedAt: string;
  ms: number;
  read: number;
  added: number;
  updated: number;
  same: number;
  removed: number;
  failed: number;
  models: number;
  /** 줄이 밀려 **한 칸도 안 건드린** 줄 수(앱이 고쳐 둔 줄인데 시트 자산번호가 다름 — ③ W-E2 ★1) */
  ownerConflict: number;
  skippedTabs: string[];
  tabs: InventoryImportTab[];
  /** 담기 기록(상태 줄)까지 남겼는지 */
  stateSaved: boolean;
};
/**
 * 담기는 "못 했음"에도 사람이 알아야 할 갈래가 많아(스위치 꺼짐 import_off · 방금 돌았음 skipped …)
 * 실패를 따로 나누지 않고 **한 모양**으로 돌려줍니다(화면이 `ok` 와 `message` 만 보면 됩니다).
 */
export type MigrationImportResult = {
  ok: boolean;
  code: InventoryImportResultCode | MigrationFailCode;
  message: string;
  /** 담기를 실제로 해 본 경우에만(문 앞에서 막혔으면 null) */
  run: MigrationImportView | null;
};

// ───────── 담기 상태 줄 → 화면 모양(값이 아닌 것만 골라 담음) ─────────

/** jsonb 에서 숫자만 골라 담기(모르는 칸·글자는 버림) */
function numbersOf(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!value || typeof value !== 'object') return out;
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
  }
  return out;
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** 담기 상태 줄의 last_tabs(jsonb) → 탭 줄 목록. 모양이 달라도 조용히 넘어갑니다(옛 기록) */
function tabsOf(value: unknown): InventoryImportTab[] {
  if (!value || typeof value !== 'object') return [];
  const out: InventoryImportTab[] = [];
  for (const [tab, raw] of Object.entries(value as Record<string, unknown>)) {
    const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    out.push({
      tab: brief(tab, 40),
      ok: v.ok !== false,
      code: brief(v.code, 40),
      rows: num(v.rows),
      added: num(v.added),
      updated: num(v.updated),
      same: num(v.same),
      removed: num(v.removed),
      failed: num(v.failed),
    });
  }
  return out;
}

/** 담기 상태 한 줄 → 화면 모양(칸 이름을 적어 옮겨 담음 — 펼치기 금지) */
export function syncViewOf(state: StockSyncState | null): MigrationSyncView | null {
  if (!state) return null;
  return {
    lastAttemptAt: state.last_attempt_at ?? null,
    lastSuccessAt: state.last_success_at ?? null,
    errorCode: state.last_error_code ?? null,
    error: str(state.last_error),
    counts: numbersOf(state.last_counts),
    tabs: tabsOf(state.last_tabs),
  };
}
