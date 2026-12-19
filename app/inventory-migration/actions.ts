'use server';

import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import {
  isStockStoreError,
  readAppDeletedStockRows,
  readModelScreenCount,
  readModelScreenRows,
  readStockAssetCount,
  readStockAssetKeys,
  readStockAssets,
  readStockAssetsFields,
  readSyncState,
} from '@/lib/inventory/assetStore';
import { compareDerived, type DeriveResult } from '@/lib/inventory/deriveCompare';
import {
  INVENTORY_IMPORT_ENABLED,
  INVENTORY_MISSING_TABLE_MESSAGE,
  INVENTORY_SQL_STEP,
  STOCK_MODEL_TAB_LABEL,
  STOCK_SHEET_FIRST_DATA_ROW,
} from '@/lib/inventory/config';
import {
  compareSheetAndDb,
  countDupAssetIds,
  findStockIssues,
  syncViewOf,
  type MigrationCompareResult,
  type MigrationFail,
  type MigrationImportResult,
  type MigrationIssuesResult,
  type MigrationOverviewResult,
} from '@/lib/inventory/compare';
import { runInventoryImport } from '@/lib/inventory/importFromSheets';
import { isInventorySheetConfigured, listAllAssets } from '@/lib/inventory/sheets';
import { CATEGORIES } from '@/lib/types';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';

/**
 * IT 재고 — 구글시트 ↔ 앱 DB 대조·점검 화면(①단계)의 서버 액션. **읽기만**.
 * 설계 docs/tasks/2026-12-16-inventory-leave-sheets.md §6 ①·§7(developer B).
 *
 * ── 지키는 것 ──
 *  - 액션마다 첫 줄 `requireUser()`('test' 모드면 사람 없이도 통과, 'on' 이면 로그인 필요) + 같은 사이트 확인.
 *  - **`revalidatePath` 를 부르지 않습니다** — `/`(IT 재고 리스트) page 가 시트 5탭을 다시 읽습니다.
 *  - 구글시트는 **대조할 때 `listAllAssets()` 1회**뿐. 그 밖에는 Supabase 읽기만, **쓰기는 [지금 담기] 하나**
 *    (그마저도 바깥에는 한 글자도 안 씀 — 담기 길이 구글시트를 읽기만 합니다).
 *  - 예외를 던지지 않습니다(화면이 빨간 화면이 되지 않게) — 전부 `{ ok, code, message, … }`.
 *    표가 아직 없으면(SQL 57번 전) code 'no_table' + 쉬운 말.
 *  - **브라우저로 가는 칸은 이름을 적어 옮겨 담습니다**(펼치기 금지). 비고 원문·구입처·매입가·담당자는 나가지 않습니다
 *    (줄이는 규칙은 lib/inventory/compare.ts 한 곳).
 *  - 로그는 `[inventory-migration]` + code·건수·ms 만.
 *
 * 로그인 붙일 때 같이 막을 곳: 이 파일 전부 + `/inventory-migration` 화면(자산번호·업체명이 나감).
 */

const LOG = '[inventory-migration]';

/** 액션 문 앞 — 막혔으면 그 까닭, 괜찮으면 null */
async function guard(): Promise<MigrationFail | null> {
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, code: 'not_same_site', message: '이 앱 화면에서만 할 수 있어요.' };
  return null;
}

/** 읽다 난 문제 → 화면에 보일 모양(값 없음, code 만 로그) */
function failOf(err: unknown, step: string): MigrationFail {
  if (isStockStoreError(err)) {
    if (err.missingTable) {
      console.warn(`${LOG} code=no_table step=${step}`);
      return { ok: false, code: 'no_table', message: INVENTORY_MISSING_TABLE_MESSAGE };
    }
    if (err.code === 'no_config') {
      console.warn(`${LOG} code=no_config step=${step}`);
      return { ok: false, code: 'no_config', message: err.message };
    }
    console.warn(`${LOG} code=db_error step=${step} pg=${err.code}`);
    return { ok: false, code: 'db_error', message: err.message };
  }
  console.warn(`${LOG} code=error step=${step}`);
  return { ok: false, code: 'internal', message: '잠깐 문제가 생겼어요 — 잠시 뒤에 다시 눌러 주세요.' };
}

/** 숫자 카드 + 마지막 담기 상태(앱 DB 만 읽음 — 구글시트 0회) */
export async function getMigrationOverview(): Promise<MigrationOverviewResult> {
  await requireUser();
  const blocked = await guard();
  if (blocked) return blocked;

  const started = Date.now();
  try {
    // 겹친 자산번호는 이 화면의 가장 큰 쓸모라 첫 화면에 바로 보여 줍니다.
    // readStockAssetKeys 는 **가벼운 칸만**(자산번호·품목·줄번호 …) 읽습니다 — 구글시트는 안 읽어요.
    // 읽기가 실패해도 나머지 숫자는 보여야 하므로 이것만 따로 잡아 null 로 둡니다.
    const [byCategory, modelRows, state, dupAssetIds] = await Promise.all([
      readStockAssetCount(),
      readModelScreenCount(),
      readSyncState(),
      readStockAssetKeys()
        .then((rows) => countDupAssetIds(rows))
        .catch(() => null),
    ]);
    const categories = Object.entries(byCategory).map(([category, db]) => ({ category, db }));
    const dbTotal = categories.reduce((sum, c) => sum + c.db, 0);
    const sync = syncViewOf(state);
    console.log(`${LOG} code=ok step=overview db=${dbTotal} models=${modelRows} dup=${dupAssetIds ?? -1} ms=${Date.now() - started}`);
    return {
      ok: true,
      code: 'ok',
      message: '',
      importOn: INVENTORY_IMPORT_ENABLED,
      sqlStep: INVENTORY_SQL_STEP,
      categories,
      dbTotal,
      modelRows,
      modelTab: STOCK_MODEL_TAB_LABEL,
      dupAssetIds,
      sync,
      lastImportAt: sync?.lastSuccessAt ?? '',
      lastError: sync?.error ?? '',
    };
  } catch (err) {
    return failOf(err, 'overview');
  }
}

/**
 * 시트 ↔ 앱 DB 대조. 품목을 고르면 **칸 값까지**, 안 고르면 **자산번호만** 견줍니다
 * (전부를 값까지 읽으면 비고까지 3,000줄을 끌어와 전송량이 큽니다 — CLAUDE.md "Supabase 전송량").
 *
 * 구글시트는 `listAllAssets()` **1회**(다섯 탭 batchGet 한 번) — 품목을 골라도 읽기 횟수는 같습니다.
 * 못 읽은 탭이 있으면 그 품목은 견주지 않고 "못 읽음"으로만 보여 줍니다.
 */
export async function getMigrationCompare(category?: string): Promise<MigrationCompareResult> {
  await requireUser();
  const blocked = await guard();
  if (blocked) return blocked;

  const want = CATEGORIES.find((c) => c === category) ?? '';
  const started = Date.now();
  if (!isInventorySheetConfigured()) {
    console.warn(`${LOG} code=no_sheet step=compare`);
    return {
      ok: false,
      code: 'no_sheet',
      message: '구글시트 설정(시트 ID·서비스계정)이 없어서 대조할 수 없어요 — 관리자에게 알려 주세요.',
    };
  }

  try {
    const read = await listAllAssets();
    const assets = want ? read.assets.filter((a) => a.category === want) : read.assets;
    const failedTabs = read.failed.map((f) => f.tab).filter((tab) => !want || tab === want);
    // 품목 하나 = 값까지 보는 전체 읽기 / 전부 = 가벼운 읽기(자산번호만)
    // 앱에서 지운 줄은 `removed_at` 때문에 위 읽기에 안 들어와, 시트 쪽만 "시트에만"으로 남습니다 →
    // 따로 한 번 읽어 그 줄을 빼 줍니다(③ W-E2 를 켜기 전까지는 늘 0줄짜리 가벼운 질의).
    const [dbRows, appDeleted] = await Promise.all([
      want ? readStockAssets({ categories: [want] }) : readStockAssetKeys(),
      readAppDeletedStockRows(want ? [want] : undefined),
    ]);
    const compare = compareSheetAndDb({
      assets,
      dbRows,
      failedTabs,
      appDeleted,
      firstDataRow: STOCK_SHEET_FIRST_DATA_ROW,
    });

    const differs = compare.counts.reduce((n, c) => n + c.onlySheet + c.onlyDb + c.diff, 0);
    const parts: string[] = [];
    if (!want) parts.push('품목을 하나 고르면 칸 값까지 견줘요(지금은 자산번호만 견줬어요).');
    if (failedTabs.length) {
      parts.push(`${failedTabs.join('·')} 탭은 못 읽어 견주지 않았어요 — 1분쯤 뒤에 🔄 해 주세요.`);
    }
    if (compare.rowsCapped) parts.push('다른 줄이 많아 목록은 앞부분만 보여 줘요(숫자는 전부 셌어요).');
    if (!differs && !failedTabs.length) parts.push('시트와 앱 DB 가 같아요.');

    console.log(
      `${LOG} code=ok step=compare cat=${want || 'all'} sheet=${assets.length} db=${dbRows.length}` +
        ` differs=${differs} appOnly=${compare.appOnly} appDeleted=${compare.appDeleted}` +
        ` failedTabs=${failedTabs.length} ms=${Date.now() - started}`,
    );
    return {
      ok: true,
      code: 'ok',
      message: parts.join(' '),
      category: want,
      valueCompared: Boolean(want),
      failedTabs,
      readAt: new Date().toISOString(),
      compare,
    };
  } catch (err) {
    return failOf(err, 'compare');
  }
}

/** 담긴 줄에서 손봐야 할 것(겹친 자산번호·빈 칸·겹친 모델) — **앱 DB 만** 읽습니다(구글시트 0회) */
export async function getMigrationIssues(): Promise<MigrationIssuesResult> {
  await requireUser();
  const blocked = await guard();
  if (blocked) return blocked;

  const started = Date.now();
  try {
    const [dbRows, modelRows] = await Promise.all([readStockAssets(), readModelScreenRows()]);
    const issues = findStockIssues({ dbRows, modelRows });
    const { dup_asset_id: dup, blank_asset_id: noId, blank_model: noModel, blank_spec: noSpec, dup_model_key: dupModel } =
      issues.totals;

    const parts: string[] = [];
    if (dup) parts.push(`같은 자산번호가 두 줄 이상인 번호 ${dup}개`);
    if (noId) parts.push(`자산번호가 빈 줄 ${noId}줄`);
    if (noModel) parts.push(`모델명이 빈 줄 ${noModel}줄`);
    if (noSpec) parts.push(`사양이 빈 줄 ${noSpec}줄`);
    if (dupModel) parts.push(`'${STOCK_MODEL_TAB_LABEL}' 에 겹친 모델 ${dupModel}개`);
    const message = parts.length ? `${parts.join(' · ')} 을(를) 찾았어요.` : '손볼 것이 없어요.';

    console.log(
      `${LOG} code=ok step=issues rows=${dbRows.length} models=${modelRows.length}` +
        ` dup=${dup} blankId=${noId} blankModel=${noModel} blankSpec=${noSpec} dupModel=${dupModel}` +
        ` ms=${Date.now() - started}`,
    );
    return {
      ok: true,
      code: 'ok',
      message,
      checkedRows: dbRows.length,
      checkedModelRows: modelRows.length,
      issues,
    };
  } catch (err) {
    return failOf(err, 'issues');
  }
}

/**
 * [지금 담기] — 시트를 읽어 앱 DB 에 담기 한 번(`runInventoryImport` 를 그대로 부릅니다).
 * 스위치(`INVENTORY_IMPORT_ENABLED`)가 꺼져 있으면 담기 길이 **구글시트 열쇠를 읽기 전에** 멈추고 code 'import_off'.
 * 담기는 바깥(시트·네이버·카톡·works·영업웹)에 한 글자도 쓰지 않습니다 — 구글시트는 읽기만.
 */
export async function runMigrationImportNow(): Promise<MigrationImportResult> {
  await requireUser();
  const blocked = await guard();
  if (blocked) return { ok: false, code: blocked.code, message: blocked.message, run: null };

  try {
    const r = await runInventoryImport({ trigger: 'manual' });
    // 칸 이름을 적어 옮겨 담음(펼치기 금지 — 담기 결과에 칸이 늘어도 저절로 화면으로 새지 않게)
    return {
      ok: r.ok,
      code: r.code,
      message: r.message,
      run: {
        startedAt: r.startedAt,
        ms: r.ms,
        read: r.counts.read,
        added: r.counts.added,
        updated: r.counts.updated,
        same: r.counts.same,
        removed: r.counts.removed,
        failed: r.counts.failed,
        models: r.counts.models,
        ownerConflict: r.counts.ownerConflict,
        skippedTabs: [...r.skippedTabs],
        tabs: r.tabs.map((t) => ({
          tab: t.tab,
          ok: t.ok,
          code: t.code,
          rows: t.rows,
          added: t.added,
          updated: t.updated,
          same: t.same,
          removed: t.removed,
          failed: t.failed,
        })),
        stateSaved: r.stateSaved,
      },
    };
  } catch (err) {
    // 담기 길은 스스로 결과를 돌려주므로 여기까지 오는 건 드뭅니다 — 그래도 던지지 않습니다
    const fail = failOf(err, 'import');
    return { ok: false, code: fail.code, message: fail.message, run: null };
  }
}

/**
 * ③ W-A5 — 앱 계산(derive.ts) ↔ 담긴 시트 값 대조. **앱 DB 읽기만**(구글시트·쓰기 0), 누를 때만.
 * 읽는 칸 = 자산번호·품목·제조사·모델·사양·화면크기·구분 일곱 + 품목항목 사본. 비고는 안 읽음.
 */
export async function getMigrationDerivedCompare(): Promise<DeriveResult> {
  await requireUser();
  const blocked = await guard();
  if (blocked) return blocked;

  const started = Date.now();
  try {
    const [rows, models] = await Promise.all([
      readStockAssetsFields(['asset_id', 'category', 'brand', 'model', 'spec_label', 'screen', 'gubun_code']),
      readModelScreenRows(),
    ]);
    const result = compareDerived(
      rows.map((r) => ({
        category: r.category,
        asset_id: r.asset_id,
        brand: r.brand,
        model: r.model,
        spec_label: r.spec_label,
        screen: r.screen,
        gubun_code: r.gubun_code,
      })),
      models.map((m) => ({ model_key: m.model_key, screen: m.screen })),
    );
    console.log(`${LOG} code=ok step=derived rows=${rows.length} models=${models.length} diff=${result.totalDiff} ms=${Date.now() - started}`);
    return {
      ok: true,
      code: 'ok',
      message: result.totalDiff ? `다른 칸 ${result.totalDiff}개를 찾았어요.` : '앱 계산과 시트 값이 모두 같아요.',
      readAt: new Date().toISOString(),
      result,
    };
  } catch (err) {
    return failOf(err, 'derived');
  }
}
