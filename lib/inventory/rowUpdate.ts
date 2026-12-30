/**
 * IT 재고 — **줄 하나의 값 수정 · 사양(PC라벨) 바꾸기 · 줄 지우기 입구**
 * (③단계 W-E2, 설계 `docs/tasks/2026-12-19-inventory-write-to-db.md`).
 *
 * 부르는 쪽(`app/actions.ts` · 출고 준비 완료 보고 · 오버홀 · 반출 회수 입고)은 **이 파일만** 부릅니다.
 * 어디에 쓸지(구글시트 ↔ 앱 DB)는 **여기 한 곳**에서 갈라집니다 — 화면·서버 액션이 스위치를 직접 보면
 * 갈래가 수십 곳으로 흩어져 한쪽만 고쳐지고 값이 조용히 어긋납니다.
 *
 * ── 스위치(세 겹) ──
 *   `inventoryRowUpdateToDb(품목)` = `INVENTORY_WRITE_SOURCE==='db'` + scope `'row-update'` + 그 품목이 `INVENTORY_DB_WRITE_CATEGORIES` 에.
 *   셋 중 하나라도 아니면 **예전 그대로 구글시트**(`lib/inventory/sheets.ts` — 그 파일은 이번 조각에서 한 글자도 안 고쳤습니다).
 *
 * ── 왜 수정·사양·지우기가 **한 스위치**인가(설계 ★1) ──
 *   시트에서 줄을 지우면 **그 아래 줄 번호가 전부 하나씩 밀립니다**. 앱 DB 의 열쇠는 (품목, 시트 줄 번호)라,
 *   지우기만 시트에 남겨 두면 앱이 고쳐 둔 줄들이 통째로 **남의 줄**을 가리키게 됩니다.
 *   그래서 지우기도 같이 앱 DB 로 옮기고(= `removed_at`+`app_deleted_at` 만 찍고 **시트 줄은 그대로** 두어 번호가 안 밀림),
 *   셋을 따로 켤 수 없게 했습니다. 품목 바꾸기는 "새 줄 + 옛 줄 지우기"라 한동안 막았다가 **2026-12-22 `moveCategory.ts` 로 켬**(★4).
 *
 * ── 앱 DB 쪽에서 지키는 것 ──
 *   · 줄은 **id 로만** 지정(자산번호로 쓰지 않음 — 겹친 번호가 남의 줄을 고침). 같은 번호가 두 줄이면 **아무것도 안 씀**.
 *   · **한 문장 조건부 update** — 바꾸는 칸마다 `.eq(칸, 방금 읽은 원문)` + `.eq('updated_at', 읽은 값)`. 영향 0 이면 충돌.
 *   · **`before` 와 다른 칸만** 씀 — 계획은 순수 `sheetCellPlan.planCellWrites` 를 **그대로** 씁니다(시트와 같은 규칙).
 *   · 칸 주인(`app_fields`)은 **여덟 칸 묶음**으로 한꺼번에 잡고 **지우지 않습니다**(안 그러면 다음 담기가 나머지 칸을 시트 값으로 되돌림).
 *   · 시트가 계산하던 칸은 앱이 계산(`./derive` 한 곳) — 구분(A)·화면크기·모니터 사양(B).
 *
 * ── 안 하는 것 ──
 *   거울(앱 DB → 시트 베껴 적기) 없음(설계 W4 — 사용자 결정). 새 줄 만들기(W-F1)·자산번호 바꾸기(W-G)는 2026-12-20, 품목 바꾸기(W-F2)는 2026-12-22 에 앱 DB 로 켬 — 시트에 남은 길은 품목 바꾸기뿐(막혀 있음).
 */
import 'server-only';

import type { Asset } from '@/lib/types';
import {
  readModelScreenEntries,
  readRowUpdateRow,
  writeRowUpdateCells,
  markStockAssetAppDeleted,
  ROW_UPDATE_VALUE_FIELDS,
  type RowUpdateDbRow,
  type StockValueField,
} from './assetStore';
import { inventoryMoveToDb, inventoryRowUpdateToDb, inventoryRowUpdateToDbAny, inventoryWritesToDb } from './config';
import {
  deriveGubun,
  deriveMonitorSpec,
  deriveScreenInch,
  deriveSubItem,
  isMonitorSpecDerived,
  isPcCategory,
  isScreenDerived,
  type ModelScreenEntry,
} from './derive';
import { moveCategoryInDb, moveMixedText } from './moveCategory';
import { logAssetMovement } from './movements';
import {
  ROLE_LABELS,
  assetRoleValues,
  compareText,
  planCellWrites,
} from './sheetCellPlan';
import {
  NO_TABLE_TEXT,
  ROLE_COLUMN,
  ROLE_SLOT,
  cellsOf,
  colsOf,
  dbConflictError,
  dbText,
  storedText,
  throwWriteFailure,
} from './rowCells';
import {
  SheetWriteRefused,
  deleteAssetFromSheet,
  readAssetSpecFromSheet,
  updateAssetInSheet,
  updateAssetSpecInSheet,
  type SheetAssetSpec,
  type SheetSpecSaveOutcome,
  type SheetUpdateOutcome,
} from './sheets';
import { planSpecEdit } from './specLabel';
import { parseLocationStatus_ } from './status';
import { whatOf } from './assetWhat';

// ───────── 역할 ↔ 앱 DB 칸 ─────────
// ROLE_COLUMN·ROLE_SLOT·dbText·storedText·cellsOf·colsOf·dbConflictError·throwWriteFailure 는
// **`./rowCells` 한 곳**에 있습니다(③ W-F2 에서 품목 바꾸기 `./moveCategory` 와 나눠 쓰려고 옮김 — 사본 금지).

// ───────── 오류 ─────────

const DUP_TEXT = '같은 자산번호가 두 줄이에요 — 어느 줄인지 몰라 아무것도 안 바꿨어요(재고 DB 옮기기 › 점검에서 먼저 정리해 주세요).';
const MOVE_PAUSED_TEXT =
  '품목 바꾸기는 지금 잠시 막혀 있어요 — 새 품목으로 등록한 뒤 원래 줄을 지워 주세요(IT재고를 앱 DB 로 옮기는 중이라 줄을 옮기면 다른 줄이 밀립니다).';

/**
 * ③ W-E2 K-1 — **앱에서 이미 지운 줄**. 시트 길로 넘기지 않습니다:
 * 넘기면 `deleteAssetFromSheet` 가 시트 줄을 진짜로 지워 그 탭 아래 줄 번호가 전부 밀리고,
 * 담기 열쇠 (품목, 줄 번호)가 어긋나 **앱이 고쳐 둔 값이 남의 기기에 붙습니다**(★1).
 */
const APP_DELETED_TEXT =
  '앱에서 이미 지운 기기예요 — 목록을 새로 고쳐 주세요. (구글시트에는 줄이 남아 있지만 앱은 그 줄을 안 써요.)';

/** 읽기 결과 → 실패면 던짐, 성공이면 줄 */
function rowOrThrow(
  read: Awaited<ReturnType<typeof readRowUpdateRow>>,
  notFoundText: string,
): RowUpdateDbRow {
  if (read.kind === 'ok') return read.row;
  if (read.kind === 'not_found') throw new SheetWriteRefused('not_found', notFoundText);
  if (read.kind === 'app_deleted') throw new SheetWriteRefused('not_found', APP_DELETED_TEXT);
  if (read.kind === 'duplicate') throw new SheetWriteRefused('invalid', DUP_TEXT);
  if (read.kind === 'no_table') throw new Error(NO_TABLE_TEXT);
  throw new Error(`IT재고(앱 DB)를 못 읽었어요(${read.code}) — 아무것도 안 바꿨어요.`);
}

// ───────── 줄 하나 값 수정 ─────────

/**
 * ③ W-F2-b(2026-12-20) — **시트 길로 넘길 때 품목 바꾸기를 허락할지**.
 *
 * 한 품목이라도 앱 DB 로 켜져 있으면 `allowMove: false` → 시트 길 `moveRowToCategory`(= 옛 탭 **시트 줄을 진짜로 지움**)가
 * 아예 안 돌아갑니다. 줄을 지우면 그 탭 아래 줄 번호가 전부 밀려 앱 DB 열쇠 (품목, 줄 번호)가 어긋나고,
 * **앱이 고쳐 둔 값이 남의 기기에 붙습니다**(설계 ★1). 지금 남은 유일한 "시트 줄 지우기" 통로라 여기서 막습니다.
 *
 * 전부 시트인 상태(= 2026-12-19 이전으로 완전히 되돌린 상태)에서는 `true` 라 **예전과 글자까지 같습니다**.
 */
function sheetOpts(): { allowMove: boolean } {
  return { allowMove: !inventoryRowUpdateToDbAny() };
}

/**
 * 「✎ 한 번에 바꾸기」(묶음) 길이 넘기는 선택 칸 — **안 넘기면 예전과 글자까지 같습니다**(2026-12-30).
 * 부르는 곳은 `app/inventoryBulkEditActions.ts` 하나입니다.
 */
export type RowUpdateOpts = {
  /**
   * 품목 바꾸기 금지. 묶음은 `before.category` 를 **브라우저가 들고 있던 값**으로 받으므로,
   * 그 사이 다른 사람이 품목을 옮겼으면 위치만 바꾸려다 **품목을 옛 값으로 되돌리고 줄이 하나 더 생깁니다**.
   */
  noMove?: boolean;
  /**
   * 구글시트 길로 **넘기지 않음**. 2026-12-20 부터 시트 값은 낡아 있어, 넘어가면
   * ⓐ "구글 쓰기 0" 약속이 깨지고 ⓑ 낡은 시트 값을 `before` 로 견주게 돼 거의 다 충돌로 거절됩니다.
   * 그 줄만 `not_found` 로 거절하고 묶음은 다음 줄로 갑니다.
   */
  noSheet?: boolean;
};

const BATCH_NO_SHEET_TEXT =
  '이 기기는 앱 재고에 줄이 없어 한 번에 바꾸기로는 못 바꿔요 — 🔄 다시 읽기 뒤에 기기 수정 창에서 해 주세요.';
const BATCH_NO_MOVE_TEXT =
  '그 사이 품목이 바뀌었어요 — 🔄 다시 읽기 뒤에 다시 해 주세요(한 번에 바꾸기는 품목을 못 바꿔요).';

/**
 * 자산 한 줄 수정 — 시트 `updateAssetInSheet` 의 입구.
 * DB 길에서도 돌려주는 모양(`SheetUpdateOutcome`)과 던지는 오류(`SheetWriteRefused`)는 **그대로**입니다
 * (DB 길에선 `row_moved`·`formula` 가 안 납니다 — 앱 DB 엔 줄 밀림·수식 칸이 없어서.
 *  `partial` 은 **품목 바꾸기에서만** 납니다 — 새 줄은 만들었는데 옛 줄에 묘비를 못 찍은 경우).
 */
export async function updateInventoryAsset(
  originalAssetId: string,
  asset: Asset,
  before?: Asset,
  opts?: RowUpdateOpts,
): Promise<SheetUpdateOutcome> {
  if (!inventoryRowUpdateToDbAny()) {
    if (opts?.noSheet) throw new SheetWriteRefused('not_found', BATCH_NO_SHEET_TEXT);
    return updateAssetInSheet(originalAssetId, asset, before, sheetOpts());
  }

  const idKey = String(originalAssetId ?? '').trim();
  if (!idKey) throw new SheetWriteRefused('invalid', '자산번호가 비었어요.');
  if (asset.assetId.trim().toUpperCase() !== idKey.toUpperCase()) {
    throw new SheetWriteRefused('invalid', '자산번호는 수정에서 바꿀 수 없어요 — 새로 등록한 뒤 원래 줄을 지워 주세요.');
  }

  const read = await readRowUpdateRow(idKey);
  if (read.kind === 'app_deleted') throw new SheetWriteRefused('not_found', APP_DELETED_TEXT);
  // 묶음 길은 앱 DB 줄이 아니면(없음·겹침·표 없음) **시트로 안 넘기고** 그 줄만 거절합니다
  if (opts?.noSheet && read.kind !== 'ok') rowOrThrow(read, BATCH_NO_SHEET_TEXT);
  // 앱 DB 에 줄이 없으면(아직 안 담긴 새 줄 등) 시트 길로 — 시트가 "어느 탭에도 없음"까지 판단합니다
  if (read.kind === 'not_found') return updateAssetInSheet(originalAssetId, asset, before, sheetOpts());
  // 겹친 번호인데 그 줄들이 **전부 아직 시트 길인 품목**이면 예전 그대로 시트로(앱 DB 로 옮긴 품목만 막습니다)
  if (read.kind === 'duplicate' && !read.categories.some((c) => inventoryRowUpdateToDb(c))) {
    return updateAssetInSheet(originalAssetId, asset, before, sheetOpts());
  }
  const row = rowOrThrow(read, `자산번호 ${originalAssetId}를 IT재고에서 찾지 못했어요.`);

  // ── 품목 바꾸기(③ W-F2-c) ──
  //   ⓐ 스위치 `'move'` + 두 품목 다 앱 DB 길  → 앱 DB 안에서(새 줄 + 옛 줄 묘비, 구글시트 호출 0)
  //   ⓑ 한쪽만 앱 DB(섞인 상태)            → 거절(설계 M16 — 두 집 살림이 되면 끊겼을 때 어느 쪽이 맞는지 모름)
  //   ⓒ 스위치 `'move'` 가 꺼짐             → **지금과 글자까지 같은** 안내(MOVE_PAUSED_TEXT)
  //   ⓓ 전부 시트 품목                      → 예전 시트 길(그래도 sheetOpts 가 한 번 더 봅니다 — 설계 §7 넷째 줄)
  if (row.category !== asset.category) {
    // 묶음 길은 품목을 **못 바꿉니다** — 쓰기 전에 그 줄만 거절(위 RowUpdateOpts.noMove 주석)
    if (opts?.noMove) throw new SheetWriteRefused('invalid', BATCH_NO_MOVE_TEXT);
    if (inventoryMoveToDb(row.category, asset.category)) return moveCategoryInDb(row, asset, before);
    if (inventoryRowUpdateToDb(row.category) || inventoryRowUpdateToDb(asset.category)) {
      throw new SheetWriteRefused(
        'invalid',
        inventoryWritesToDb('move') ? moveMixedText(row.category, asset.category) : MOVE_PAUSED_TEXT,
      );
    }
    return updateAssetInSheet(originalAssetId, asset, before, sheetOpts());
  }
  if (!inventoryRowUpdateToDb(row.category)) {
    if (opts?.noSheet) throw new SheetWriteRefused('not_found', BATCH_NO_SHEET_TEXT);
    return updateAssetInSheet(originalAssetId, asset, before, sheetOpts());
  }

  return updateRowInDb(row, asset, before);
}

async function updateRowInDb(row: RowUpdateDbRow, asset: Asset, before: Asset | undefined): Promise<SheetUpdateOutcome> {
  const category = row.category;
  const pc = isPcCategory(category);

  // 사양(PC라벨): 노트북·데스크탑이고 before 가 있고 사람이 바꿨을 때만 — 서버가 바뀐 자리로 다시 만들어 형식 검사(시트 길과 같음)
  let specEdit: Extract<ReturnType<typeof planSpecEdit>, { ok: true }> | null = null;
  const beforeSpec = before?.specLabel ?? '';
  if (pc && before && (asset.specLabel ?? '').trim() !== beforeSpec.trim()) {
    const plan = planSpecEdit(beforeSpec, asset.specLabel ?? '');
    if (!plan.ok) throw new SheetWriteRefused('invalid', `사양(PC라벨) 칸: ${plan.error}`, { field: ROLE_LABELS.spec });
    specEdit = plan;
  }
  const includeSpec = specEdit !== null;

  const desired = assetRoleValues(asset, includeSpec, specEdit?.label);
  const beforeRoles = before ? assetRoleValues(before, includeSpec) : undefined;
  const cells = cellsOf(row);
  const plan = planCellWrites({ cols: colsOf(category), current: cells, desired, before: beforeRoles });
  if (plan.kind === 'conflict') throw dbConflictError(plan.role, plan.current);
  if (plan.kind === 'formula') throw new SheetWriteRefused('formula', `${ROLE_LABELS[plan.role]} 칸은 앱에서 못 바꿔요 — 아무것도 안 바꿨어요.`, {
    field: ROLE_LABELS[plan.role],
  });
  if (plan.kind === 'bad_column') throw new Error('IT재고 칸 계획이 이상해요 — 아무것도 안 바꿨어요.');

  const warnings: string[] = [];
  // 화면크기를 사람이 바꾸려 했는데 앱이 계산하는 품목이면 — 시트에서 수식이라 건너뛰던 것과 같은 안내
  if (isScreenDerived(category) && triedToChangeScreen(desired, beforeRoles, storedText(row, 'screen'))) {
    warnings.push('화면크기 칸은 앱이 모델명으로 계산해요 — 그 칸만 빼고 저장했어요.');
  }

  if (plan.writes.length === 0) return { written: [], warnings };

  // ── 쓸 값 만들기(사람이 바꾼 칸 + 앱이 계산하는 칸) ──
  const values: Partial<Record<StockValueField, string>> = {};
  const expect: Partial<Record<StockValueField, string>> = {};
  for (const w of plan.writes) {
    const field = ROLE_COLUMN[w.role];
    values[field] = dbText(field, w.value);
    expect[field] = storedText(row, field);
  }

  const wroteSpec = plan.writes.some((w) => w.role === 'spec');
  const wroteModel = plan.writes.some((w) => w.role === 'model');
  const wroteBrand = plan.writes.some((w) => w.role === 'brand');

  // ① 화면크기 — 모델명을 바꿨을 때만 모델 사전을 읽습니다(약 290줄)
  let screenNow = storedText(row, 'screen');
  if (wroteModel && isScreenDerived(category)) {
    const dict = await readModelScreenEntries();
    if (dict.kind !== 'ok') {
      throw new Error('모델 사전(품목항목)을 못 읽어 화면크기를 계산하지 못했어요 — 아무것도 안 바꿨어요.');
    }
    const next = dbText('screen', deriveScreenInch(values.model ?? '', dict.entries as readonly ModelScreenEntry[]));
    if (next !== screenNow) {
      values.screen = next;
      screenNow = next;
    }
  }

  // ② 모니터 사양(B) = 제조사 + 화면크기(시트 수식 자리)
  if (isMonitorSpecDerived(category) && (wroteBrand || values.screen !== undefined)) {
    const brandNow = values.brand ?? storedText(row, 'brand');
    const next = dbText('spec_label', deriveMonitorSpec(brandNow, screenNow));
    if (next !== storedText(row, 'spec_label')) values.spec_label = next;
  }

  // ③ 구분(A) — 사양(B)을 바꾼 노트북·데스크탑만
  if (wroteSpec && pc) {
    const next = deriveGubun(category, values.spec_label ?? '', storedText(row, 'asset_id'));
    if (next !== storedText(row, 'gubun_code')) values.gubun_code = next;
  }

  const res = await writeRowUpdateCells({
    id: row.id,
    updatedAt: row.updatedAt,
    values,
    expect,
    appFields: row.appFields,
    claimFields: ROW_UPDATE_VALUE_FIELDS,
  });
  if (res.kind !== 'written') throwWriteFailure(res);

  // ── 여기부터는 쓰기 성공 뒤 ──
  // 위치가 실제로 바뀐 경우만 이동 이력(시트 길과 **같은 글자·같은 값** — lib/assetOutbound.ts 가 10분 짝짓기로 이 줄에 기댑니다)
  if (plan.writes.some((w) => w.role === 'location')) {
    const oldLocation = storedText(row, 'location');
    const oldRemark = storedText(row, 'history');
    const oldStatus = parseLocationStatus_(oldLocation, category, oldRemark).status;
    const newStatus = parseLocationStatus_(asset.location, asset.category, asset.history).status;
    const logged = await logAssetMovement({
      assetNumber: asset.assetId,
      category: asset.category,
      fromLocation: oldLocation || null,
      toLocation: asset.location || null,
      fromStatus: oldStatus,
      toStatus: newStatus,
      memo: '위치 수정',
      // 시트 길 whatFromSnap 과 같게 — **쓰기 전 줄** 값에 방금 쓴 사양·모델만 덮어씀(구분은 쓰기 전 값 그대로)
      what: whatOf({
        category,
        gubunCode: pc ? storedText(row, 'gubun_code') : '',
        specLabel: wroteSpec && specEdit ? specEdit.label : storedText(row, 'spec_label'),
        model: asset.model.trim() || storedText(row, 'model'),
        screen: storedText(row, 'screen'),
        subItem: deriveSubItem(category, storedText(row, 'sub_item')),
      }),
    });
    if (!logged) warnings.push('IT재고는 바뀌었는데 자산 이력(위치 수정)에 못 남겼어요.');
  }

  return {
    written: plan.writes.map((w) => w.role),
    warnings,
    specChange:
      wroteSpec && specEdit
        ? { before: storedText(row, 'spec_label'), after: specEdit.label, change: specEdit.change, mode: specEdit.mode }
        : undefined,
  };
}

/** 화면크기를 바꾸려 했나 — planCellWrites 가 '칸 없음'으로 조용히 건너뛰기 전에 봐야 안내를 할 수 있습니다 */
function triedToChangeScreen(
  desired: ReturnType<typeof assetRoleValues>,
  before: ReturnType<typeof assetRoleValues> | undefined,
  stored: string,
): boolean {
  const raw = desired.screen;
  if (raw === undefined) return false;
  const want = compareText('screen', raw);
  const b = before?.screen;
  if (b !== undefined && compareText('screen', b) === want) return false;
  return compareText('screen', stored) !== want;
}

// ───────── 사양(PC라벨) 읽기·쓰기 ─────────

const PC_CATEGORY_LIST = ['노트북', '데스크탑'] as const;

function pcCategory(category: string): '노트북' | '데스크탑' | null {
  return category === '노트북' || category === '데스크탑' ? category : null;
}

/**
 * 사양 창을 열 때 — 지금 값을 새로 읽음. **쓰기와 같은 길에서 읽어야** 합니다(한쪽은 시트, 한쪽은 앱 DB 면 늘 충돌).
 * `autoCalc` 는 앱 DB 엔 뜻이 없어 늘 true(구분은 앱이 계산하므로 "멈춘 줄"이 없습니다).
 */
export async function readInventoryAssetSpec(assetId: string, categoryHint?: string): Promise<SheetAssetSpec> {
  if (!inventoryRowUpdateToDbAny()) return readAssetSpecFromSheet(assetId, categoryHint);
  const id = String(assetId ?? '').trim();

  const read = await readRowUpdateRow(id, { categories: PC_CATEGORY_LIST });
  if (read.kind === 'app_deleted') throw new SheetWriteRefused('not_found', APP_DELETED_TEXT);
  if (read.kind === 'not_found') return readAssetSpecFromSheet(assetId, categoryHint);
  if (read.kind === 'duplicate' && !read.categories.some((c) => inventoryRowUpdateToDb(c))) {
    return readAssetSpecFromSheet(assetId, categoryHint);
  }
  const row = rowOrThrow(read, `노트북·데스크탑에서 자산번호 ${id}를 찾지 못했어요.`);
  const category = pcCategory(row.category);
  if (!category) throw new SheetWriteRefused('not_found', `노트북·데스크탑에서 자산번호 ${id}를 찾지 못했어요.`);
  if (!inventoryRowUpdateToDb(category)) return readAssetSpecFromSheet(assetId, categoryHint);

  return {
    assetId: storedText(row, 'asset_id'),
    category,
    label: storedText(row, 'spec_label'),
    gubun: storedText(row, 'gubun_code'),
    autoCalc: true,
    overhaul: {
      cpu: storedText(row, 'cpu'),
      ram: storedText(row, 'memory'),
      ssd: storedText(row, 'ssd'),
      hdd: storedText(row, 'hdd'),
      gpu: storedText(row, 'gpu'),
    },
  };
}

/**
 * 사양(PC라벨) 한 칸만 갈아 끼움 — 시트 `updateAssetSpecInSheet` 의 입구.
 * 앱 DB 길에서는 **구분(A)도 같이** 새로 계산해 적고(시트는 수식이 하던 일), 돌려주는 `gubun` 은 **새 구분**입니다
 * (시트 길은 쓰기 전 값을 돌려줘 이력 메모에 옛 등급이 남았음).
 */
export async function updateInventoryAssetSpec(input: {
  assetId: string;
  category: string;
  before: string;
  after: string;
}): Promise<SheetSpecSaveOutcome> {
  if (!inventoryRowUpdateToDbAny()) return updateAssetSpecInSheet(input);

  const id = String(input.assetId ?? '').trim();
  const category = pcCategory(String(input.category ?? '').trim());
  if (!category) throw new SheetWriteRefused('invalid', '사양 바꾸기는 노트북·데스크탑만 돼요.');
  if (!inventoryRowUpdateToDb(category)) return updateAssetSpecInSheet(input);

  const edit = planSpecEdit(input.before, input.after);
  if (!edit.ok) throw new SheetWriteRefused('invalid', edit.error, { field: ROLE_LABELS.spec });
  if (edit.same) throw new SheetWriteRefused('invalid', '바뀐 칸이 없어요.', { field: ROLE_LABELS.spec });

  const read = await readRowUpdateRow(id, { categories: [category] });
  if (read.kind === 'app_deleted') throw new SheetWriteRefused('not_found', APP_DELETED_TEXT);
  if (read.kind === 'not_found') return updateAssetSpecInSheet(input);
  const row = rowOrThrow(read, `${category}에서 자산번호 ${id}를 찾지 못했어요.`);

  const beforeText = storedText(row, 'spec_label');
  const plan = planCellWrites({
    cols: { spec: ROLE_SLOT.spec },
    current: [{ text: beforeText, formula: false }],
    desired: { spec: edit.label },
    before: { spec: input.before },
  });
  if (plan.kind === 'conflict') throw dbConflictError('spec', plan.current);
  if (plan.kind !== 'write') throw new Error('사양 칸 계획이 이상해요 — 아무것도 안 바꿨어요.');
  if (plan.writes.length === 0) {
    // 이미 새 값(그 사이 같은 값으로 고쳤거나, 앞서 쓴 저장이 응답만 못 받음) — 쓰지 않고 성공
    return { label: beforeText, before: beforeText, change: edit.change, mode: edit.mode, wrote: false, warnings: [], gubun: storedText(row, 'gubun_code') };
  }

  const specNow = dbText('spec_label', edit.label);
  const gubunNow = deriveGubun(category, specNow, storedText(row, 'asset_id'));
  const values: Partial<Record<StockValueField, string>> = { spec_label: specNow };
  if (gubunNow !== storedText(row, 'gubun_code')) values.gubun_code = gubunNow;

  const res = await writeRowUpdateCells({
    id: row.id,
    updatedAt: row.updatedAt,
    values,
    expect: { spec_label: beforeText },
    appFields: row.appFields,
    claimFields: ROW_UPDATE_VALUE_FIELDS,
  });
  if (res.kind !== 'written') throwWriteFailure(res);

  return { label: edit.label, before: beforeText, change: edit.change, mode: edit.mode, wrote: true, warnings: [], gubun: gubunNow };
}

// ───────── 줄 지우기 ─────────

/**
 * 자산 줄 지우기 — 앱 DB 길에서는 **진짜 삭제가 아니라** `removed_at`·`app_deleted_at` 을 찍습니다.
 * **시트 줄은 그대로 둡니다**(★1 — 지우면 아래 줄 번호가 전부 밀려 앱이 고쳐 둔 줄이 남의 줄을 가리키게 됨).
 * 담기는 `app_deleted_at` 이 있는 줄을 **되살리지 않습니다**(importFromSheets).
 */
export async function deleteInventoryAsset(assetId: string, category?: string): Promise<void> {
  if (!inventoryRowUpdateToDbAny()) return deleteAssetFromSheet(assetId, category);

  const id = String(assetId ?? '').trim();
  const read = await readRowUpdateRow(id);
  if (read.kind === 'app_deleted') throw new SheetWriteRefused('not_found', APP_DELETED_TEXT);
  if (read.kind === 'not_found') {
    // ③ W-E2 K-1 — 품목을 알고 그 품목이 앱 DB 길이면 **시트 줄을 지우지 않습니다**.
    //   앱 DB 에 없는데 시트에 있는 줄 = 아직 안 담긴 새 줄(사람이 시트에 직접 적은 것)일 수 있고,
    //   그 줄을 지우면 그 탭 아래 줄 번호가 전부 밀립니다.
    const cat = String(category ?? '').trim();
    if (cat && inventoryRowUpdateToDb(cat)) {
      throw new SheetWriteRefused('not_found', `자산번호 ${assetId}를 IT재고에서 찾지 못했어요 — 목록을 새로 고친 뒤 다시 해 주세요.`);
    }
    return deleteAssetFromSheet(assetId, category);
  }
  if (read.kind === 'duplicate' && !read.categories.some((c) => inventoryRowUpdateToDb(c))) {
    return deleteAssetFromSheet(assetId, category);
  }
  const row = rowOrThrow(read, `자산번호 ${assetId}를 IT재고에서 찾지 못했어요.`);
  if (!inventoryRowUpdateToDb(row.category)) return deleteAssetFromSheet(assetId, category);

  const oldLocation = storedText(row, 'location');
  const oldRemark = storedText(row, 'history');
  const oldStatus = parseLocationStatus_(oldLocation, row.category, oldRemark).status;
  const deletedWhat = whatOf({
    category: row.category,
    gubunCode: isPcCategory(row.category) ? storedText(row, 'gubun_code') : '',
    specLabel: storedText(row, 'spec_label'),
    model: storedText(row, 'model'),
    screen: storedText(row, 'screen'),
    subItem: deriveSubItem(row.category, storedText(row, 'sub_item')),
  });

  const res = await markStockAssetAppDeleted({ id: row.id, updatedAt: row.updatedAt });
  if (res.kind !== 'written') throwWriteFailure(res);

  await logAssetMovement({
    assetNumber: storedText(row, 'asset_id') || id,
    category: row.category,
    fromLocation: oldLocation || null,
    toLocation: null,
    fromStatus: oldStatus,
    toStatus: '삭제됨',
    memo: '앱에서 삭제됨',
    what: deletedWhat,
  });
}
