import 'server-only';
/**
 * IT 재고 — 구글시트를 읽어 앱 DB 에 **담기만** 하는 한 길(①단계).
 * 설계 docs/tasks/2026-12-16-inventory-leave-sheets.md §6 ①.
 *
 * ── 이 파일이 하는 일 ──
 *   ⓐ IT재고 5탭을 `listAllAssets()` 로 **한 번** 읽고(= 구글 읽기 1회)
 *   ⓑ '품목항목'(모델 → 인치) 탭을 `readItemCatalogAllRows()` 로 **한 번** 읽어
 *      — ④ 거울을 끊으면(`MODEL_DICT_USE_MIRROR` false) 이 ⓑ 는 **부르기 전에 건너뜁니다**(탭 결과 code `mirror_off`).
 *   ⓒ 앱 DB 세 표(lib/inventory/assetStore.ts)에 담습니다.
 *
 * ── 하지 않는 일(지킬 것) ──
 *   - **바깥에 한 글자도 쓰지 않습니다** — 구글시트·네이버·카톡·works·영업웹 쓰기 0. 구글시트는 **읽기 두 번**뿐입니다.
 *   - `listAllAssets` 를 감싸거나 고치지 않고 **그대로 부릅니다**(lib/inventory/sheets.ts 는 한 글자도 안 바뀜).
 *   - **못 읽은 탭은 그 품목을 통째로 건너뜁니다** — 빈 목록으로 지우지 않습니다(그러면 대수가 조용히 모자람).
 *   - `revalidatePath`·`after()` 를 부르지 않습니다. 서버 액션이 아니라 라이브러리입니다.
 *   - 결과·로그·담기 상태 줄에는 **숫자와 품목(탭) 이름만** — 자산번호·업체명·비고·시트 오류 원문은 담지 않습니다.
 *
 * ── 시트 줄 번호(sheet_row) 에 대해 ──
 *   `Asset.sheetRow`(진짜 시트 줄 번호 — parseTabValues 가 채움)를 **우선** 씁니다. 값이 없는 줄만 예전 방식
 *   (STOCK_SHEET_FIRST_DATA_ROW(2) + 품목 목록 안 차례 — 빈 줄을 건너뛰면 실제 줄보다 작음)으로 떨어집니다.
 *   열쇠가 (품목, 줄 번호)라 처음 한 번은 옛 차례 번호 줄이 "사라짐"(removed_at)이 되고 새 줄이 담깁니다(진짜 삭제는 없음).
 */
import { createHash, randomUUID } from 'crypto';
import { CATEGORIES, type Asset } from '@/lib/types';
import {
  INVENTORY_IMPORT_ENABLED,
  INVENTORY_IMPORT_RESPECT_APP_OWNED,
  INVENTORY_IMPORT_AUTO_GAP_MS,
  INVENTORY_IMPORT_FORCE_GAP_MS,
  INVENTORY_IMPORT_GAP_MS,
  INVENTORY_IMPORT_WRITE_GAP_MS,
  INVENTORY_LOG_TAG,
  INVENTORY_TAB_MIRROR_OFF,
  STOCK_MODEL_TAB_LABEL,
  STOCK_SHEET_FIRST_DATA_ROW,
  type InventoryImportCode,
} from './config';
import {
  claimStockImportRun,
  isStockStoreError,
  markRemovedModelScreenRows,
  markRemovedStockAssets,
  probeStockOwnerColumns,
  readModelScreenRows,
  readStockAssetDigests,
  readSyncState,
  stockRowKey,
  updateOwnedStockAssets,
  upsertModelScreenRows,
  upsertStockAssets,
  writeSyncState,
  STOCK_MODEL_FIELDS,
  STOCK_VALUE_FIELDS,
  type NewModelScreenRow,
  type NewStockAsset,
  type StockAssetValues,
  type StockDigestRow,
  type StockWriteFail,
} from './assetStore';
import { tidySpace } from './derive';
import { sheetMatchKey } from './itemCatalog';
import { MODEL_DICT_USE_MIRROR } from './itemCatalogConfig';
import {
  isItemCatalogSheetConfigured,
  isItemCatalogWriteRefused,
  isQuotaError,
  readItemCatalogAllRows,
  type ItemCatalogAllRows,
} from './itemCatalogSheet';
import { isInventorySheetConfigured, listAllAssets } from './sheets';
import { isQuotaFailure } from './tabRead';

// ───────── 결과 모양 ─────────

export type ImportTrigger = 'manual' | 'cron' | 'auto' | 'write';

/** 탭 하나(품목 다섯 + '품목항목') 결과 — **숫자와 탭 이름만** */
export type InventoryImportTab = {
  tab: string;
  ok: boolean;
  /**
   * 못 읽었을 때의 까닭 글자('' = 괜찮음) — quota · read_fail · header_changed · no_sheet · skipped ·
   * **mirror_off**(④ 거울 끊김 — 일부러 안 읽음. 화면이 "못 읽은 탭"으로 알리지 말 것: `INVENTORY_TAB_MIRROR_OFF`)
   */
  code: string;
  /** 시트에서 읽은 줄 수(못 읽었으면 0) */
  rows: number;
  added: number;
  updated: number;
  same: number;
  removed: number;
  /** 담지 못한 줄(값이 너무 길거나 DB 검사에 걸림) */
  failed: number;
};

export type InventoryImportCounts = {
  read: number;
  added: number;
  updated: number;
  same: number;
  removed: number;
  failed: number;
  /** 모델 사전에 담긴 줄 수(added + updated) */
  models: number;
  /** 못 읽어서 건너뛴 탭 수 */
  skippedTabs: number;
  /**
   * ③ W-E2 — **주인 칸이 있는 줄인데 시트 자산번호가 달라** 한 칸도 안 쓴 줄 수(설계 ★1).
   * 시트에서 줄을 지웠거나 끼워 넣어 줄 번호가 밀리면 (품목, 줄 번호) 열쇠가 **남의 줄**을 가리킵니다.
   * 그때 담으면 앱이 고쳐 둔 값 위에 **다른 기기 값**이 덮이므로, 세어서 보여 주기만 하고 건드리지 않습니다.
   */
  ownerConflict: number;
};

export type InventoryImportResultCode = 'ok' | 'import_off' | InventoryImportCode;

export type InventoryImportResult = {
  ok: boolean;
  code: InventoryImportResultCode;
  /** 사람에게 보일 쉬운 말 한 줄(값 없음) */
  message: string;
  trigger: ImportTrigger;
  runId: string | null;
  startedAt: string;
  ms: number;
  tabs: InventoryImportTab[];
  counts: InventoryImportCounts;
  /** 못 읽어서 통째로 건너뛴 품목(탭) 이름 */
  skippedTabs: string[];
  /** 담기 기록(상태 줄)까지 남겼는지 — false 면 담긴 줄은 맞는데 기록만 못 남긴 것 */
  stateSaved: boolean;
};

const EMPTY_COUNTS: InventoryImportCounts = {
  ownerConflict: 0,
  read: 0,
  added: 0,
  updated: 0,
  same: 0,
  removed: 0,
  failed: 0,
  models: 0,
  skippedTabs: 0,
};

function result(
  code: InventoryImportResultCode,
  message: string,
  base: {
    trigger: ImportTrigger;
    startedAt: string;
    started: number;
    runId?: string | null;
    tabs?: InventoryImportTab[];
    counts?: InventoryImportCounts;
    skippedTabs?: string[];
    stateSaved?: boolean;
  },
): InventoryImportResult {
  return {
    ok: code === 'ok',
    code,
    message,
    trigger: base.trigger,
    runId: base.runId ?? null,
    startedAt: base.startedAt,
    ms: Date.now() - base.started,
    tabs: base.tabs ?? [],
    counts: base.counts ?? EMPTY_COUNTS,
    skippedTabs: base.skippedTabs ?? [],
    stateSaved: base.stateSaved ?? false,
  };
}

// ───────── 시트 값 → 앱 DB 칸 ─────────

const text = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));

/**
 * Asset(앱 안 모양) → 앱 DB 칸. **칸 이름을 하나씩 적어 옮겨 담습니다 — `...asset` 펼치기 금지**
 * (Asset 에 칸이 늘어도 저절로 DB 로 새지 않게 — 영업웹 창구 build.ts 와 같은 규칙).
 *
 * 담지 않는 것(= 읽을 때 계산하는 값): status · spec · isNew · malicious · cpuType · storage.
 * 칸 이름이 다른 것: serialNo→serial_no · specLabel→spec_label · subItem→sub_item · gubunCode→gubun_code ·
 *   clientName→client_name · endDate→end_date · overhaulDate→overhaul_date · purchasePrice→purchase_price ·
 *   usageClass→usage_class · caseName→case_name · **ram→memory**.
 * `vga` 는 Asset 에 없어서 늘 '' 입니다(SQL 주석대로 — 값이 필요해지면 ②에서 읽는 코드를 더할 때 채웁니다).
 * `screen` 은 시트가 비었으면 Asset 이 '-' 로 바꿔 둔 글자가 그대로 들어옵니다(그래야 대조가 Asset 과 1:1).
 */
function valuesOf(a: Asset): StockAssetValues {
  return {
    asset_id: text(a.assetId),
    // 모델명·사양만 **공백을 다듬어** 담습니다(2026-12-19 — lib/inventory/derive.ts tidySpace 머리 주석).
    // 비고(history)는 원문 그대로 — replaceTailInHistory·stripNewTag 가 글자를 그대로 잘라 붙입니다.
    spec_label: tidySpace(a.specLabel),
    model: tidySpace(a.model),
    brand: text(a.brand),
    location: text(a.location),
    serial_no: text(a.serialNo),
    history: text(a.history),
    screen: text(a.screen),
    sub_item: text(a.subItem),
    gubun_code: text(a.gubunCode),
    vga: '',
    client_name: text(a.clientName),
    end_date: text(a.endDate),
    overhaul_date: text(a.overhaulDate),
    vendor: text(a.vendor),
    purchase_price: text(a.purchasePrice),
    usage_class: text(a.usageClass),
    reserved_by: text(a.reservedBy),
    reserved_at: text(a.reservedAt),
    manager: text(a.manager),
    os: text(a.os),
    cpu: text(a.cpu),
    motherboard: text(a.motherboard),
    memory: text(a.ram),
    gpu: text(a.gpu),
    ssd: text(a.ssd),
    hdd: text(a.hdd),
    power: text(a.power),
    case_name: text(a.caseName),
  };
}

/** 줄 지문 = 값 칸을 차례대로 이어 sha256(소문자 64자). 같으면 **DB 쓰기를 건너뜁니다**(전송량) */
function assetFingerprint(v: StockAssetValues): string {
  return createHash('sha256').update(STOCK_VALUE_FIELDS.map((f) => v[f]).join('\u0000'), 'utf8').digest('hex');
}

function modelFingerprint(v: Omit<NewModelScreenRow, 'sheet_row' | 'sheet_fingerprint'>): string {
  return createHash('sha256').update(STOCK_MODEL_FIELDS.map((f) => v[f]).join('\u0000'), 'utf8').digest('hex');
}

// ───────── 탭 결과 모으기 ─────────

function blankTab(tab: string): InventoryImportTab {
  return { tab, ok: true, code: '', rows: 0, added: 0, updated: 0, same: 0, removed: 0, failed: 0 };
}

function countFails(fails: readonly StockWriteFail[], keyOf: (f: StockWriteFail) => string): Map<string, number> {
  const out = new Map<string, number>();
  for (const f of fails) out.set(keyOf(f), (out.get(keyOf(f)) ?? 0) + 1);
  return out;
}

/** 담기 상태 줄 last_tabs 에 넣을 모양(4,000자 한도 — 숫자와 탭 이름만) */
function tabsForState(tabs: readonly InventoryImportTab[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const t of tabs) {
    out[t.tab] = t.ok
      ? { ok: true, rows: t.rows, added: t.added, updated: t.updated, same: t.same, removed: t.removed, failed: t.failed }
      : { ok: false, code: t.code };
  }
  return out;
}

function sumCounts(
  tabs: readonly InventoryImportTab[],
  modelTab: InventoryImportTab | null,
  extra?: { ownerConflict?: number },
): InventoryImportCounts {
  const counts = { ...EMPTY_COUNTS, ownerConflict: extra?.ownerConflict ?? 0 };
  for (const t of tabs) {
    counts.read += t.rows;
    counts.added += t.added;
    counts.updated += t.updated;
    counts.same += t.same;
    counts.removed += t.removed;
    counts.failed += t.failed;
    if (!t.ok) counts.skippedTabs += 1;
  }
  if (modelTab) {
    counts.models = modelTab.added + modelTab.updated;
    // ④ 거울 끊기(mirror_off)는 **일부러 안 읽은 것**이라 "못 읽은 탭"으로 세지 않습니다
    if (!modelTab.ok && modelTab.code !== INVENTORY_TAB_MIRROR_OFF) counts.skippedTabs += 1;
  }
  return counts;
}

// ───────── 담기 한 번 ─────────

/**
 * 시트 → 앱 DB 담기 한 번. 스위치가 꺼져 있으면 **시트를 읽기 전에** 끝냅니다.
 *
 * trigger: 'manual' = 사람이 [지금 담기] (최소 간격 1분) · 'cron' = 저절로(하루 한 번) ·
 * 'auto' = 홈·화면이 열릴 때 응답 뒤(최소 간격 10분) ·
 * 'write' = **시트에서 줄을 지운 바로 뒤**(최소 간격 10초 — 아래 줄 번호가 전부 밀려 열쇠가 어긋나므로 거의 바로,
 *   lib/inventory/writeThrough.ts noteSheetRowDeleted).
 * trigger 는 DB 에 저장하지 않음(로그 글자뿐 — DB 검사에 안 걸림).
 * 겹침 막기 = 담기 상태 줄 last_attempt_at 조건부 차지 — 이미 돌았으면 code 'skipped'(오류 아님).
 */
export async function runInventoryImport(input: { trigger: ImportTrigger }): Promise<InventoryImportResult> {
  const trigger = input.trigger;
  const started = Date.now();
  const startedAt = new Date(started).toISOString();
  const base = { trigger, startedAt, started };

  if (!INVENTORY_IMPORT_ENABLED) {
    // 스위치가 꺼짐 — 구글시트 열쇠도 안 읽고, 담기 상태 줄에 그 사실만 적습니다(차지도 안 함)
    const saved = await noteState({ last_error_code: 'switch_off', last_error: '담기 스위치가 꺼져 있어요.' });
    console.log(`${INVENTORY_LOG_TAG} code=import_off trigger=${trigger} ms=${Date.now() - started}`);
    return result('import_off', '지금은 시트 담기가 꺼져 있어요 — 화면은 구글시트 그대로예요.', { ...base, stateSaved: saved });
  }

  // 1) 겹침 막기 — 상태 줄 차지
  let runId: string;
  try {
    const claim = await claimStockImportRun(
      trigger === 'write'
        ? INVENTORY_IMPORT_WRITE_GAP_MS
        : trigger === 'manual'
          ? INVENTORY_IMPORT_FORCE_GAP_MS
          : trigger === 'auto'
            ? INVENTORY_IMPORT_AUTO_GAP_MS
            : INVENTORY_IMPORT_GAP_MS,
    );
    if (claim.kind === 'skipped') {
      console.log(`${INVENTORY_LOG_TAG} code=skipped trigger=${trigger} ms=${Date.now() - started}`);
      return result('skipped', '조금 전에 이미 담았어요 — 잠시 뒤에 다시 해 주세요.', { ...base, stateSaved: true });
    }
    runId = randomUUID();
  } catch (err) {
    return failResult(err, base);
  }

  // 2) 구글시트 설정 확인(없으면 읽지 않음)
  if (!isInventorySheetConfigured()) {
    const saved = await noteState({
      last_run_id: runId,
      last_error_code: 'no_sheet',
      last_error: '구글시트 설정(시트 ID·서비스계정)이 없어요.',
    });
    console.log(`${INVENTORY_LOG_TAG} code=no_sheet trigger=${trigger} ms=${Date.now() - started}`);
    return result('no_sheet', '구글시트 설정이 없어서 담지 못했어요 — 관리자에게 알려 주세요.', {
      ...base,
      runId,
      stateSaved: saved,
    });
  }

  try {
    // 3) IT재고 5탭 읽기 — listAllAssets 를 **그대로** 한 번(= 구글 읽기 1회)
    const read = await listAllAssets();
    const failedTabs = new Set(read.failed.map((f) => f.tab));
    const failCode = new Map(read.failed.map((f) => [f.tab, isQuotaFailure(f) ? 'quota' : 'read_fail']));
    const okCategories = CATEGORIES.filter((c) => !failedTabs.has(c));

    if (!okCategories.length) {
      const tabs = CATEGORIES.map((c) => ({ ...blankTab(c), ok: false, code: failCode.get(c) ?? 'read_fail' }));
      const saved = await noteState({
        last_run_id: runId,
        last_error_code: 'sheet_failed',
        last_error: 'IT재고 시트 다섯 탭을 모두 못 읽었어요(읽기 한도일 수 있어요).',
        last_tabs: tabsForState(tabs),
      });
      console.log(`${INVENTORY_LOG_TAG} code=sheet_failed trigger=${trigger} ms=${Date.now() - started}`);
      return result('sheet_failed', 'IT재고 시트를 못 읽어 한 줄도 담지 못했어요 — 1분쯤 뒤에 다시 해 주세요.', {
        ...base,
        runId,
        tabs,
        counts: sumCounts(tabs, null),
        skippedTabs: [...failedTabs],
        stateSaved: saved,
      });
    }

    // 4) 품목마다 담을 줄 만들기(시트 차례 = 줄 번호)
    const tabs: InventoryImportTab[] = CATEGORIES.map((c) =>
      failedTabs.has(c) ? { ...blankTab(c), ok: false, code: failCode.get(c) ?? 'read_fail' } : blankTab(c),
    );
    const tabOf = new Map(tabs.map((t) => [t.tab, t]));

    const seenKeys = new Set<string>();
    /** ③ W-E2 ★1 — 줄이 밀려 손대지 않은 줄 수 */
    let ownerConflict = 0;
    const planRows: NewStockAsset[] = [];
    /** 칸 주인이 있는 줄 — 묶음 upsert 가 칸을 달리 보낼 수 없어 한 줄씩(주인 칸을 뺀 채) 고칩니다 */
    const ownedPlans: { row: NewStockAsset; excludeFields: string[] }[] = [];
    const planKind = new Map<string, 'add' | 'update'>();
    const nextRow = new Map<string, number>();

    // W-A3 칸 주인 — SQL 67번 칸이 있을 때만(없으면 옛 모양 그대로). 스위치가 꺼져 있으면 질의도 안 함.
    const ownerAware = INVENTORY_IMPORT_RESPECT_APP_OWNED ? await probeStockOwnerColumns() : false;
    const existing = await readExistingDigests(okCategories, ownerAware);

    for (const asset of read.assets) {
      const category = text(asset.category);
      if (!okCategories.includes(category as (typeof CATEGORIES)[number])) continue;
      const seq = nextRow.get(category) ?? 0;
      nextRow.set(category, seq + 1);
      // 진짜 시트 줄 번호 우선, 없으면 품목 안 차례. 열쇠가 바뀌는 첫 담기에서 옛 줄은 "사라짐"이 되고 새 줄이 담김(진짜 삭제 없음).
      const sheetRow = asset.sheetRow ?? STOCK_SHEET_FIRST_DATA_ROW + seq;
      const key = stockRowKey(category, sheetRow);
      seenKeys.add(key);

      const tab = tabOf.get(category);
      if (tab) tab.rows += 1;

      const values = valuesOf(asset);
      const fingerprint = assetFingerprint(values);
      const prev = existing.get(key);
      // ③ W-E2 ★1 — 주인 칸이 있는 줄인데 시트 자산번호가 다르면 **한 칸도 안 씁니다**(줄이 밀려 남의 줄을 가리키는 것).
      // 사라짐 표시도 안 합니다(seenKeys 에는 이미 넣었음) — 사람이 시트를 보고 고칠 때까지 앱 값을 그대로 둡니다.
      if (prev && prev.ownedFields.length > 0 && prev.assetId && text(asset.assetId).toUpperCase() !== prev.assetId.toUpperCase()) {
        ownerConflict += 1;
        if (tab) tab.same += 1;
        continue;
      }
      // 앱에서 지운 줄은 시트에 그대로 있어도 되살리지 않습니다(진짜 삭제 없음 — removed_at 도 앱이 이미 찍어 둠)
      if (prev?.appDeleted) {
        if (tab) tab.same += 1;
        continue;
      }
      // 지문이 같고 "사라짐" 표시도 없으면 DB 를 건드리지 않습니다(전송량)
      if (prev && prev.fingerprint === fingerprint && !prev.removed) {
        if (tab) tab.same += 1;
        continue;
      }
      planKind.set(key, prev ? 'update' : 'add');
      if (tab) {
        if (prev) tab.updated += 1;
        else tab.added += 1;
      }
      const newRow: NewStockAsset = { ...values, category, sheet_row: sheetRow, sheet_fingerprint: fingerprint };
      if (prev && prev.ownedFields.length > 0) ownedPlans.push({ row: newRow, excludeFields: prev.ownedFields });
      else planRows.push(newRow);
    }

    // 5) 담기 — 묶음 upsert
    const wrote = await upsertStockAssets(planRows, runId);
    if (ownedPlans.length) {
      const ownedWrote = await updateOwnedStockAssets(ownedPlans, runId);
      wrote.written += ownedWrote.written;
      wrote.failed.push(...ownedWrote.failed);
    }
    const failByCategory = countFails(wrote.failed, (f) => f.category);
    for (const f of wrote.failed) {
      const tab = tabOf.get(f.category);
      if (!tab) continue;
      const kind = planKind.get(stockRowKey(f.category, f.sheet_row));
      if (kind === 'update') tab.updated = Math.max(0, tab.updated - 1);
      else tab.added = Math.max(0, tab.added - 1);
    }
    for (const [category, n] of failByCategory) {
      const tab = tabOf.get(category);
      if (tab) tab.failed += n;
    }

    // 6) 시트에서 사라진 줄 — **읽기에 성공한 품목만**
    const removed = await markRemovedStockAssets(runId, seenKeys, okCategories, { ownerAware });
    for (const [category, n] of Object.entries(removed.byCategory)) {
      const tab = tabOf.get(category);
      if (tab) tab.removed += n;
    }

    // 7) '품목항목' 탭(모델 → 인치) — 다섯 탭을 하나라도 읽었을 때만 한 번 더 읽습니다
    const modelTab = await importModelScreen(runId);

    const counts = sumCounts(tabs, modelTab, { ownerConflict });
    const allTabs = [...tabs, modelTab];
    const saved = await noteState({
      last_success_at: new Date().toISOString(),
      last_run_id: runId,
      last_error_code: null,
      last_error: '',
      last_counts: { ...counts },
      last_tabs: tabsForState(allTabs),
    });

    console.log(
      `${INVENTORY_LOG_TAG} code=ok trigger=${trigger} read=${counts.read} added=${counts.added} updated=${counts.updated}` +
        ` same=${counts.same} removed=${counts.removed} failed=${counts.failed} models=${counts.models}` +
        ` ownerConflict=${counts.ownerConflict}` +
        ` skippedTabs=${counts.skippedTabs} ms=${Date.now() - started}`,
    );
    return result('ok', messageOf(counts, [...failedTabs], modelTab), {
      ...base,
      runId,
      tabs: allTabs,
      counts,
      skippedTabs: [...failedTabs],
      stateSaved: saved,
    });
  } catch (err) {
    return failResult(err, { ...base, runId });
  }
}

// ───────── 화면이 열릴 때 저절로 담기(깨우기) ─────────

/**
 * **화면이 열릴 때 응답 뒤(`after()`)에 한 번 깨우기** — 2026-12-18 M2 에 홈 화면(app/home/page.tsx)에 있던
 * 판단을 그대로 옮겨 온 함수입니다(동작 변화 0). 부르는 곳은 **`after()` 안에서 한 줄**:
 *
 *   import { after } from 'next/server';
 *   after(wakeInventoryImport);
 *
 * ── 지키는 것 ──
 *  - **예외를 던지지 않습니다** — 깨우기가 실패해도 화면은 그대로 떠야 합니다(까닭만 서버 로그에).
 *  - 스위치가 꺼져 있으면 **DB 도 안 읽고** 바로 끝냅니다(`runInventoryImport` 를 부르면 담기 상태 줄에
 *    'switch_off' 를 적으므로 여기서 먼저 멈춥니다 — 예전 홈 코드와 같습니다).
 *  - 마지막 담기 성공이 `INVENTORY_IMPORT_AUTO_GAP_MS`(10분) 안이면 아무것도 안 합니다.
 *    그래도 겹침은 담기 쪽 `claimStockImportRun` 차지가 한 번 더 막습니다(두 사람이 동시에 열어도 한 번).
 *  - **`after()` 안에서는 `requireUser()` 를 부르지 마세요**(쿠키가 없습니다 — CLAUDE.md 규칙).
 *    이 함수도 로그인·사용자 정보를 한 줄도 읽지 않습니다.
 *  - 읽는 화면(②단계 M1·M2)에서도 부르므로, 홈을 안 거치고 바로 들어와도 값이 오래되지 않습니다.
 */
export async function wakeInventoryImport(): Promise<void> {
  if (!INVENTORY_IMPORT_ENABLED) return;
  try {
    const st = await readSyncState();
    const okAt = st?.last_success_at ? new Date(st.last_success_at).getTime() : 0;
    if (Date.now() - okAt <= INVENTORY_IMPORT_AUTO_GAP_MS) return;
    const r = await runInventoryImport({ trigger: 'auto' });
    if (!r.ok && r.code !== 'skipped') console.warn(`${INVENTORY_LOG_TAG} 저절로 담기 실패`, r.code);
  } catch (err) {
    console.warn(`${INVENTORY_LOG_TAG} 저절로 담기 오류`, err instanceof Error ? err.name : 'unknown');
  }
}

// ───────── 조각들 ─────────

/** 담겨 있는 줄의 지문 + 칸 주인 정보 */
type ExistingDigest = {
  fingerprint: string;
  removed: boolean;
  /** 앱이 원본인 칸 이름(알려진 값 칸만 — 모르는 이름은 버림). 비어 있으면 주인 없음 = 지금 그대로 묶음 */
  ownedFields: string[];
  /** 앱에서 지운 줄 */
  appDeleted: boolean;
  /** 지금 담겨 있는 자산번호(주인 칸이 있는 줄에서 시트 값과 견줌 — ③ W-E2 ★1) */
  assetId: string;
};

const KNOWN_VALUE_FIELDS: ReadonlySet<string> = new Set(STOCK_VALUE_FIELDS);

function ownedFieldsOf(r: StockDigestRow): string[] {
  return Array.isArray(r.app_fields) ? r.app_fields.filter((f) => KNOWN_VALUE_FIELDS.has(f)) : [];
}

/** 이미 담겨 있는 줄의 지문(열쇠 → 지문·사라짐 여부·칸 주인) — 가벼운 칸만 읽습니다 */
async function readExistingDigests(
  categories: readonly string[],
  ownerAware: boolean,
): Promise<Map<string, ExistingDigest>> {
  const rows = await readStockAssetDigests({ categories, ownerAware });
  const out = new Map<string, ExistingDigest>();
  for (const r of rows) {
    if (r.sheet_row == null) continue; // 앱이 만든 줄(SQL 67번 뒤) — 시트 줄 열쇠가 없어 담기와 만날 일이 없음
    out.set(stockRowKey(r.category, r.sheet_row), {
      fingerprint: text(r.sheet_fingerprint),
      removed: Boolean(r.removed_at),
      ownedFields: ownerAware ? ownedFieldsOf(r) : [],
      appDeleted: ownerAware ? Boolean(r.app_deleted_at) : false,
      assetId: text(r.asset_id),
    });
  }
  return out;
}

/** '품목항목' 탭 담기 — 못 읽어도 기기 줄 담기는 그대로 성공으로 둡니다(그 탭만 ok:false) */
async function importModelScreen(runId: string): Promise<InventoryImportTab> {
  const tab = blankTab(STOCK_MODEL_TAB_LABEL);
  // ④ 거울 끊기 — 사전은 앱 표(`it_model_dict`)가 원본이라 시트 탭을 **부르기 전에** 건너뜁니다(구글 호출 0).
  //   이미 담긴 사본 줄은 **지우지 않고 그대로** 둡니다(markRemovedModelScreenRows 도 안 돎).
  if (!MODEL_DICT_USE_MIRROR) return { ...tab, ok: false, code: INVENTORY_TAB_MIRROR_OFF };
  if (!isItemCatalogSheetConfigured()) return { ...tab, ok: false, code: 'no_sheet' };

  let rows: ItemCatalogAllRows['rows'];
  try {
    const read = await readItemCatalogAllRows();
    rows = read.rows;
  } catch (err) {
    const code = isItemCatalogWriteRefused(err) ? 'header_changed' : isQuotaError(err) ? 'quota' : 'read_fail';
    console.warn(`${INVENTORY_LOG_TAG} code=model_${code}`);
    return { ...tab, ok: false, code };
  }

  const prevRows = await readModelScreenRows({ includeRemoved: true });
  const prev = new Map(prevRows.map((r) => [r.sheet_row, { fingerprint: text(r.sheet_fingerprint), removed: Boolean(r.removed_at) }]));

  const seenRows = new Set<number>();
  const plan: NewModelScreenRow[] = [];
  const planKind = new Map<number, 'add' | 'update'>();
  for (const r of rows) {
    const values = {
      // 사전 모델명도 같은 규칙으로 — 재고 쪽 model 과 짝이 맞아야 인치를 찾습니다
      model_raw: tidySpace(r.model),
      model_key: sheetMatchKey(tidySpace(r.model)),
      screen: text(r.inchText),
      item: text(r.item),
      maker: text(r.maker),
      gubun: text(r.gubun),
      origin: text(r.source),
      note: text(r.note),
    };
    // 가운데 빈 줄은 담지 않습니다(시트에 값이 아무것도 없는 줄)
    if (STOCK_MODEL_FIELDS.every((f) => values[f] === '')) continue;
    tab.rows += 1;
    seenRows.add(r.rowNumber);
    const fingerprint = modelFingerprint(values);
    const was = prev.get(r.rowNumber);
    if (was && was.fingerprint === fingerprint && !was.removed) {
      tab.same += 1;
      continue;
    }
    planKind.set(r.rowNumber, was ? 'update' : 'add');
    if (was) tab.updated += 1;
    else tab.added += 1;
    plan.push({ ...values, sheet_row: r.rowNumber, sheet_fingerprint: fingerprint });
  }

  const wrote = await upsertModelScreenRows(plan, runId);
  for (const f of wrote.failed) {
    if (planKind.get(f.sheet_row) === 'update') tab.updated = Math.max(0, tab.updated - 1);
    else tab.added = Math.max(0, tab.added - 1);
    tab.failed += 1;
  }
  tab.removed = await markRemovedModelScreenRows(runId, seenRows);
  return tab;
}

/** 담기 상태 줄에 적기 — 여기서 실패해도 담긴 줄은 그대로입니다(로그만) */
async function noteState(patch: Parameters<typeof writeSyncState>[0]): Promise<boolean> {
  try {
    await writeSyncState(patch);
    return true;
  } catch (err) {
    const code = isStockStoreError(err) ? err.code : 'unknown';
    console.warn(`${INVENTORY_LOG_TAG} code=state_write_failed pg=${code}`);
    return false;
  }
}

function failResult(err: unknown, base: { trigger: ImportTrigger; startedAt: string; started: number; runId?: string | null }): InventoryImportResult {
  if (isStockStoreError(err)) {
    if (err.missingTable) {
      console.warn(`${INVENTORY_LOG_TAG} code=no_table`);
      return result('no_table', err.message, base);
    }
    if (err.code === 'no_config') {
      console.warn(`${INVENTORY_LOG_TAG} code=no_config`);
      return result('no_config', err.message, base);
    }
    console.warn(`${INVENTORY_LOG_TAG} code=db_error pg=${err.code}`);
    return result('db_error', err.message, base);
  }
  // 시트 읽기·그 밖 — 원문 문구는 담지 않고 code 만
  console.error(`${INVENTORY_LOG_TAG} code=error`);
  return result('error', '담기 중에 문제가 생겼어요 — 잠시 뒤에 다시 해 주세요.', base);
}

function messageOf(counts: InventoryImportCounts, skipped: readonly string[], modelTab: InventoryImportTab): string {
  const head = `시트 ${counts.read}줄을 읽어 새로 ${counts.added}줄 · 바뀜 ${counts.updated}줄 · 그대로 ${counts.same}줄`;
  const tail: string[] = [];
  if (counts.removed) tail.push(`시트에서 사라진 ${counts.removed}줄은 "사라짐"으로 표시했어요`);
  if (counts.failed) tail.push(`값이 너무 긴 ${counts.failed}줄은 담지 못했어요`);
  if (counts.ownerConflict) {
    tail.push(
      `시트 자산번호가 다른 ${counts.ownerConflict}줄은 건드리지 않았어요 — 앱에서 자산번호를 바꿨거나(정상), 시트에서 줄을 지웠거나 끼워 넣은 거예요`,
    );
  }
  if (skipped.length) tail.push(`${skipped.join('·')} 탭은 못 읽어 통째로 건너뛰었어요(그 품목 줄은 건드리지 않았어요)`);
  if (!modelTab.ok) {
    tail.push(
      modelTab.code === INVENTORY_TAB_MIRROR_OFF
        ? `시트 사전은 이제 안 읽어요(모델 사전은 앱이 원본이에요)`
        : `'${STOCK_MODEL_TAB_LABEL}' 탭은 못 읽었어요`,
    );
  }
  return tail.length ? `${head}. ${tail.join('. ')}.` : `${head}.`;
}
