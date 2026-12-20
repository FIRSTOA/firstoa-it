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
 *   셋을 따로 켤 수 없게 했습니다. 품목 바꾸기(`moveRowToCategory`)는 "새 줄 + 옛 줄 지우기"라 같은 까닭으로 **잠시 막습니다**(★4).
 *
 * ── 앱 DB 쪽에서 지키는 것 ──
 *   · 줄은 **id 로만** 지정(자산번호로 쓰지 않음 — 겹친 번호가 남의 줄을 고침). 같은 번호가 두 줄이면 **아무것도 안 씀**.
 *   · **한 문장 조건부 update** — 바꾸는 칸마다 `.eq(칸, 방금 읽은 원문)` + `.eq('updated_at', 읽은 값)`. 영향 0 이면 충돌.
 *   · **`before` 와 다른 칸만** 씀 — 계획은 순수 `sheetCellPlan.planCellWrites` 를 **그대로** 씁니다(시트와 같은 규칙).
 *   · 칸 주인(`app_fields`)은 **여덟 칸 묶음**으로 한꺼번에 잡고 **지우지 않습니다**(안 그러면 다음 담기가 나머지 칸을 시트 값으로 되돌림).
 *   · 시트가 계산하던 칸은 앱이 계산(`./derive` 한 곳) — 구분(A)·화면크기·모니터 사양(B).
 *
 * ── 안 하는 것 ──
 *   거울(앱 DB → 시트 베껴 적기) 없음(설계 W4 — 사용자 결정). 새 줄 만들기(W-F1)·자산번호 바꾸기(W-G)도 2026-12-20 에 앱 DB 로 켬 — 시트에 남은 길은 품목 바꾸기뿐(막혀 있음).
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
  type RowUpdateWriteResult,
  type StockValueField,
} from './assetStore';
import { inventoryRowUpdateToDb, inventoryRowUpdateToDbAny } from './config';
import {
  deriveGubun,
  deriveMonitorSpec,
  deriveScreenInch,
  deriveSubItem,
  isMonitorSpecDerived,
  isPcCategory,
  isScreenDerived,
  tidySpace,
  type ModelScreenEntry,
} from './derive';
import { logAssetMovement } from './movements';
import {
  ROLE_LABELS,
  assetRoleValues,
  compareText,
  planCellWrites,
  type RoleCols,
  type RowCell,
  type WritableRole,
} from './sheetCellPlan';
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

/** 시트 역할 → 앱 DB 칸 이름. `lib/inventory/writeThrough.ts ROLE_COLUMN` 과 **같아야 합니다**(한쪽만 고치지 말 것). */
const ROLE_COLUMN: Record<WritableRole, StockValueField> = {
  spec: 'spec_label',
  remark: 'history',
  model: 'model',
  brand: 'brand',
  location: 'location',
  serial: 'serial_no',
  screen: 'screen',
};

/** planCellWrites 가 쓰는 '칸 번호' — 앱 DB 엔 칸이 없어 역할마다 자리만 하나씩 줍니다(겹치면 bad_column 이 됨) */
const ROLE_SLOT: Record<WritableRole, number> = { spec: 0, remark: 1, model: 2, brand: 3, location: 4, serial: 5, screen: 6 };

/**
 * 앱 DB 에 넣을 글자로 다듬기 — **담기(`importFromSheets.valuesOf`)와 같은 규칙**이어야 합니다.
 * ★ 비고(`history`)는 **앞뒤 공백만** 뗍니다. 가운데 겹친 공백·줄바꿈을 건드리면
 *   `history.stripNewTag`·`replaceTailInHistory`·`judge.historySegments`·`stockRules.SEG_DATE_RE` 가
 *   토막을 **글자 그대로** 잘라 붙이므로 회수·출고·새기기 판정이 통째로 깨집니다.
 */
function dbText(field: StockValueField, raw: string): string {
  const v = String(raw ?? '');
  if (field === 'history') return v.trim();
  if (field === 'model' || field === 'spec_label') return tidySpace(v);
  // 화면크기는 빈 칸을 '-' 로 담습니다(Asset.screen 이 '-' 라 담기도 그렇게 넣음 — dbAsset 이 그대로 되읽음)
  if (field === 'screen') return v.trim() || '-';
  return v.trim();
}

// ───────── 오류 ─────────

/** `sheets.ts conflictError` 와 같은 뜻·같은 모양(그 함수는 내보내지 않아 여기에 둠 — '시트' 만 'IT재고' 로) */
function dbConflictError(role: WritableRole, current: string): SheetWriteRefused {
  return new SheetWriteRefused(
    'conflict',
    `그 사이 IT재고에서 ${ROLE_LABELS[role]} 칸이 바뀌어 아무것도 안 썼어요 — 지금 값을 다시 읽고(다시 열기) 해 주세요.`,
    { field: ROLE_LABELS[role], current },
  );
}

const ROW_CHANGED_TEXT = '그 사이 IT재고가 바뀌어 아무것도 안 썼어요 — 지금 값을 다시 읽고(다시 열기) 해 주세요.';
const NO_TABLE_TEXT = 'IT재고 표(앱 DB)가 아직 준비되지 않았어요 — SQL 67번을 먼저 해 주세요. 아무것도 안 바꿨어요.';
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

/** 앱 DB 쓰기 결과 → 시트 길과 같은 모양의 실패로. **성공이 아니면 반드시 던집니다**(값으로 돌려주면 '반영됨'으로 적힘). */
function throwWriteFailure(res: Exclude<RowUpdateWriteResult, { kind: 'written' }>): never {
  if (res.kind === 'conflict') throw new SheetWriteRefused('conflict', ROW_CHANGED_TEXT);
  if (res.kind === 'no_table') throw new Error(NO_TABLE_TEXT);
  if (res.kind === 'uncertain') {
    // 문장을 보내 놓고 답을 못 받음 — 썼는지 모릅니다(다시 하면 updated_at 이 달라 충돌로 멈춤)
    throw new Error('IT재고(앱 DB)에 썼는지 확인이 안 됐어요 — 새로 고쳐 지금 값을 보고 다시 해 주세요.');
  }
  if (res.code === 'too_long') throw new SheetWriteRefused('invalid', '적은 글자가 칸 길이를 넘었어요 — 아무것도 안 바꿨어요.');
  throw new Error(`IT재고(앱 DB)에 못 썼어요(${res.code}) — 아무것도 안 바뀌었어요.`);
}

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

function storedText(row: RowUpdateDbRow, field: StockValueField): string {
  return String((row.values as unknown as Record<string, unknown>)[field] ?? '');
}

/** 앱 DB 줄 → planCellWrites 가 보는 '칸' 배열(수식은 없음 — 앱 DB 엔 수식 칸이 없습니다) */
function cellsOf(row: RowUpdateDbRow): RowCell[] {
  const cells: RowCell[] = [];
  for (const role of Object.keys(ROLE_SLOT) as WritableRole[]) {
    cells[ROLE_SLOT[role]] = { text: storedText(row, ROLE_COLUMN[role]), formula: false };
  }
  return cells;
}

/** 이 품목에서 앱이 쓸 수 있는 칸(앱이 계산하는 칸은 -1 = 화면 값을 버림) */
function colsOf(category: string): RoleCols {
  const cols: RoleCols = {
    remark: ROLE_SLOT.remark,
    model: ROLE_SLOT.model,
    brand: ROLE_SLOT.brand,
    location: ROLE_SLOT.location,
    serial: ROLE_SLOT.serial,
  };
  // 사양(B): 노트북·데스크탑만 사람이 적습니다(모니터는 제조사+화면크기에서 계산)
  if (isPcCategory(category)) cols.spec = ROLE_SLOT.spec;
  // 화면크기: 노트북·모니터는 모델 사전에서 계산 — 화면이 보낸 값을 안 씁니다(시트에서 수식 칸이던 자리)
  if (!isScreenDerived(category)) cols.screen = ROLE_SLOT.screen;
  return cols;
}

/**
 * 자산 한 줄 수정 — 시트 `updateAssetInSheet` 의 입구.
 * DB 길에서도 돌려주는 모양(`SheetUpdateOutcome`)과 던지는 오류(`SheetWriteRefused`)는 **그대로**입니다
 * (DB 길에선 `row_moved`·`formula`·`partial` 이 안 납니다 — 앱 DB 엔 줄 밀림·수식 칸이 없어서).
 */
export async function updateInventoryAsset(originalAssetId: string, asset: Asset, before?: Asset): Promise<SheetUpdateOutcome> {
  if (!inventoryRowUpdateToDbAny()) return updateAssetInSheet(originalAssetId, asset, before);

  const idKey = String(originalAssetId ?? '').trim();
  if (!idKey) throw new SheetWriteRefused('invalid', '자산번호가 비었어요.');
  if (asset.assetId.trim().toUpperCase() !== idKey.toUpperCase()) {
    throw new SheetWriteRefused('invalid', '자산번호는 수정에서 바꿀 수 없어요 — 새로 등록한 뒤 원래 줄을 지워 주세요.');
  }

  const read = await readRowUpdateRow(idKey);
  if (read.kind === 'app_deleted') throw new SheetWriteRefused('not_found', APP_DELETED_TEXT);
  // 앱 DB 에 줄이 없으면(아직 안 담긴 새 줄 등) 시트 길로 — 시트가 "어느 탭에도 없음"까지 판단합니다
  if (read.kind === 'not_found') return updateAssetInSheet(originalAssetId, asset, before);
  // 겹친 번호인데 그 줄들이 **전부 아직 시트 길인 품목**이면 예전 그대로 시트로(앱 DB 로 옮긴 품목만 막습니다)
  if (read.kind === 'duplicate' && !read.categories.some((c) => inventoryRowUpdateToDb(c))) {
    return updateAssetInSheet(originalAssetId, asset, before);
  }
  const row = rowOrThrow(read, `자산번호 ${originalAssetId}를 IT재고에서 찾지 못했어요.`);

  // 품목 바꾸기 — 둘 중 한쪽이라도 앱 DB 길이면 막습니다(★4: 시트 줄을 지우면 아래 줄 번호가 밀림)
  if (row.category !== asset.category) {
    if (inventoryRowUpdateToDb(row.category) || inventoryRowUpdateToDb(asset.category)) {
      throw new SheetWriteRefused('invalid', MOVE_PAUSED_TEXT);
    }
    return updateAssetInSheet(originalAssetId, asset, before);
  }
  if (!inventoryRowUpdateToDb(row.category)) return updateAssetInSheet(originalAssetId, asset, before);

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
