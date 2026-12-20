'use server';

import { revalidatePath } from 'next/cache';
import { DATA_SOURCE } from '@/lib/dataSource';
import { forgetAssetBriefs } from '@/lib/inventory/assetIndex';
import { newAssetIdProblem } from '@/lib/inventory/createGuard';
import { createInventoryAsset } from '@/lib/inventory/createRow';
import { logAssetMovement } from '@/lib/inventory/movements';
import { findInventoryAssets } from '@/lib/inventory/readSource';
import { whatOf } from '@/lib/inventory/assetWhat';
import { RENTED_STATUS } from '@/lib/inventory/repairPendingRules';
import {
  deleteInventoryAsset,
  readInventoryAssetSpec,
  updateInventoryAsset,
  updateInventoryAssetSpec,
} from '@/lib/inventory/rowUpdate';
import {
  isSheetWriteRefused,
  type SheetUpdateOutcome,
} from '@/lib/inventory/sheets';
import { splitSpecLabel } from '@/lib/inventory/specLabel';
import { lookupRentalByAssetId, searchRentalAssetsByPrefix } from '@/lib/rentals/server';
import type { RentalAssetHit } from '@/lib/rentals/spec';
import { scheduleRepairCalendarEvent } from '@/lib/repairCalendar';
import {
  ASSET_MOVEMENTS_TABLE,
  ASSETS_TABLE,
  createAdminClient,
  RECEIVING_TABLE,
  STAFF_NAMES_TABLE,
} from '@/lib/supabase/server';
import { seedData } from '@/lib/seed';
import { sheetFailReason } from '@/lib/syncFailure';
import { assetToRow, type Asset } from '@/lib/types';

/**
 * warnings = 저장은 됐고 사람이 알면 좋은 것(화면 주황 — 저절로 안 닫힘), conflict = 그 사이 시트에서 그 칸이 바뀌어 아무것도 안 씀
 * (field = 칸 이름, current = 그 칸의 지금 시트 값 — 화면에만 보여 줌). conflict 는 updateAsset 만 채움(설계 pc-spec-edit §3-3).
 * created = createAsset 이 **구글시트에** 새 줄을 만들었을 때 탭(품목)·줄 번호(설계 receiving-gubun-stats F8 — defer 로 미룬 수식 채우기 힌트).
 *   ★ ③ W-F1 부터 **앱 DB 에 만든 줄에는 이 칸이 없습니다** — 시트에 그 줄이 없어 수식을 붙일 수도, 붙일 까닭도 없습니다
 *     (시트가 계산하던 칸은 앱이 계산 — lib/inventory/derive.ts). 이 칸이 있는지로 "시트에 만들었나"를 가립니다.
 */
export type ActionResult =
  | { ok: true; warnings?: string[]; created?: { category: string; rowNumber: number | null } }
  | { ok: false; error: string; conflict?: { field: string; current: string } };
export type BulkResult = { ok: true; count: number } | { ok: false; error: string };

function validate(asset: Asset): string | null {
  if (!asset.assetId.trim()) return '자산번호는 필수예요.';
  if (!asset.model.trim()) return '모델명은 필수예요.';
  return null;
}

/** Supabase 오류를 사용자가 읽을 수 있는 한국어 메시지로 바꿉니다. */
function toMessage(error: { code?: string; message: string }): string {
  if (error.code === '23505') return '이미 존재하는 자산번호예요.';
  if (error.code === '23514') return '상태 또는 품목 값이 올바르지 않아요.';
  if (error.code === '42P01') return '테이블이 없어요. supabase/schema.sql 을 먼저 실행하세요.';
  return `저장에 실패했어요: ${error.message}`;
}

/** lib/inventory/sheets.ts 가 던진 에러를 토스트에 보여줄 메시지로 바꿉니다. */
function toSheetMessage(err: unknown): string {
  return err instanceof Error ? err.message : '구글시트 작업에 실패했어요.';
}

/**
 * IT재고 시트 쓰기(수정·사양 바꾸기) 실패 → 화면 결과. 일부러 멈춘 것(충돌·줄 위치 바뀜·수식 칸 등)은 그 문구 그대로,
 * 그 밖(한도·권한·연결)은 sheetFailReason 쉬운 말. 충돌이면 그 칸 이름·지금 값을 같이(화면에만 — 서버 로그엔 안 남김).
 */
function sheetWriteFailure(err: unknown): { ok: false; error: string; conflict?: { field: string; current: string } } {
  if (isSheetWriteRefused(err)) {
    if (err.kind === 'conflict') return { ok: false, error: err.message, conflict: { field: err.field, current: err.current ?? '' } };
    return { ok: false, error: err.message };
  }
  return { ok: false, error: `IT재고 시트에 못 썼어요(${sheetFailReason(err)})` };
}

/** 사양 변경 이력 메모(설계 G9) — "사양 변경 RAM 16→32 (U5/225/16/512/X/내장 → U5/225/32/512/X/내장) · IT 재고 리스트" */
function specChangeMemo(change: { before: string; after: string; change: string; mode: 'slots' | 'text' }, tail: string): string {
  const arrow = `(${change.before.trim() || '빈칸'} → ${change.after.trim()})`;
  return change.mode === 'slots' ? `사양 변경 ${change.change} ${arrow} · ${tail}` : `사양 변경 ${arrow} · ${tail}`;
}

/** 확인서·출고 준비의 자산번호 색인(assetIndex)에 든 칸 — 이것을 바꿨을 때만 색인을 무효화(G13) */
const BRIEF_ROLES = new Set(['spec', 'model', 'brand', 'serial']);

/**
 * opts.formulaFill: 'inline'(기본) = 새 줄 자동 계산 칸(시트 수식)을 바로 붙임 / 'defer' = 안 붙이고 created 만 돌려줌 —
 * 여러 줄을 모아 한 번에 붙이는 입고완료가 씀(lib/inventory/sheets.ts fillAutoFormulas). 붙이기 실패는 warnings(저장은 성공).
 */
export async function createAsset(
  asset: Asset,
  movementMemo?: string,
  opts?: { formulaFill?: 'inline' | 'defer' },
): Promise<ActionResult> {
  const invalid = validate(asset);
  if (invalid) return { ok: false, error: invalid };

  if (DATA_SOURCE === 'sheets') {
    // ③ W-F0 — 시트 색인만으로는 못 잡는 중복(앱에서 번호를 바꾼 줄)을 **만들기 전에** 막습니다.
    //   스위치(INVENTORY_CREATE_DB_GUARD)가 꺼져 있으면 앱 DB 를 한 번도 안 읽고 그냥 지나갑니다.
    const dup = await newAssetIdProblem(asset.assetId);
    if (dup) return { ok: false, error: dup };

    let out: Awaited<ReturnType<typeof createInventoryAsset>>;
    try {
      out = await createInventoryAsset(
        asset,
        movementMemo ? { fromLocation: null, fromStatus: null, memo: movementMemo } : undefined,
        { formulaFill: opts?.formulaFill === 'defer' ? 'defer' : 'inline' },
      );
    } catch (err) {
      return { ok: false, error: toSheetMessage(err) };
    }
    revalidatePath('/');
    // ★ ③ W-F1 — **앱 DB 에 만든 줄은 `created` 를 안 줍니다**(설계 ★1). `created` 는 "시트 새 줄에 수식을 붙여야 한다"는
    //   뜻이라, 앱 DB 줄에 주면 부르는 쪽이 `fillAutoFormulas` 를 불러 시트에서 그 번호를 못 찾고 경고만 냅니다.
    const created = out.where === 'sheet' ? { category: asset.category, rowNumber: out.rowNumber } : undefined;
    return out.warnings.length > 0
      ? { ok: true, warnings: out.warnings, ...(created ? { created } : {}) }
      : { ok: true, ...(created ? { created } : {}) };
  }

  const supabase = createAdminClient();
  const { error } = await supabase.from(ASSETS_TABLE).insert(assetToRow(asset));
  if (error) return { ok: false, error: toMessage(error) };

  revalidatePath('/');
  return { ok: true };
}

/**
 * before = 화면이 그 자산을 연 때의 값(수정 창) 또는 방금 읽은 값(입고·실재고·수리요청) — 시트 모드에서 동시 수정 검사와
 * "바꾸려는 칸"을 가리는 데 씀(바꾸지 않은 칸은 시트 값이 어떻든 안 씀). 안 넘기면 예전처럼 지금 시트 값과 다른 칸을 씀(검사 없음).
 * 시트 모드는 바뀐 칸만·수식 칸은 안 씀(lib/inventory/sheets.ts updateAssetInSheet). 사양(PC라벨)도 before 가 있으면 같이 씀.
 */
export async function updateAsset(originalAssetId: string, asset: Asset, before?: Asset): Promise<ActionResult> {
  const invalid = validate(asset);
  if (invalid) return { ok: false, error: invalid };

  if (DATA_SOURCE === 'sheets') {
    let out: SheetUpdateOutcome;
    try {
      out = await updateInventoryAsset(originalAssetId, asset, before);
    } catch (err) {
      if (isSheetWriteRefused(err) && err.kind === 'partial') {
        // 품목 바꾸기가 반쯤 됨(새 탭엔 줄이 생김) — 목록·색인은 지금 시트대로 다시
        forgetAssetBriefs();
        revalidatePath('/');
      }
      return sheetWriteFailure(err);
    }
    const warnings = [...out.warnings];
    if (out.specChange) {
      const logged = await logAssetMovement({
        assetNumber: asset.assetId,
        category: asset.category,
        fromLocation: null,
        toLocation: null,
        fromStatus: null,
        toStatus: null,
        memo: specChangeMemo(out.specChange, 'IT 재고 리스트'),
        what: whatOf({ ...asset, specLabel: out.specChange.after }),
      });
      if (!logged) warnings.push('시트는 바뀌었는데 자산 이력(사양 변경)에 못 남겼어요.');
    }
    if (out.moved || out.written.some((role) => BRIEF_ROLES.has(role))) forgetAssetBriefs();
    revalidatePath('/');
    return warnings.length > 0 ? { ok: true, warnings } : { ok: true };
  }

  const supabase = createAdminClient();
  const { error } = await supabase
    .from(ASSETS_TABLE)
    .update(assetToRow(asset))
    .eq('asset_id', originalAssetId);
  if (error) return { ok: false, error: toMessage(error) };

  revalidatePath('/');
  return { ok: true };
}

export async function deleteAsset(assetId: string, category?: string): Promise<ActionResult> {
  if (DATA_SOURCE === 'sheets') {
    try {
      await deleteInventoryAsset(assetId, category);
    } catch (err) {
      return { ok: false, error: toSheetMessage(err) };
    }
    revalidatePath('/');
    return { ok: true };
  }

  const supabase = createAdminClient();
  const { error } = await supabase.from(ASSETS_TABLE).delete().eq('asset_id', assetId);
  if (error) return { ok: false, error: `삭제에 실패했어요: ${error.message}` };

  revalidatePath('/');
  return { ok: true };
}

/** 엑셀 업로드로 읽은 자산을 자산번호 기준으로 한 번에 등록/수정합니다. */
export async function bulkUpsertAssets(assets: Asset[]): Promise<BulkResult> {
  if (assets.length === 0) return { ok: false, error: '가져올 데이터가 없어요.' };

  if (DATA_SOURCE === 'sheets') {
    return {
      ok: false,
      error:
        '지금은 구글시트로 운영 중이라 엑셀 일괄 업로드는 꺼져 있어요. "템플릿 다운로드" 형식으로 미리 준비해두시면, 나중에 다른 데이터 소스로 전환할 때 그대로 쓸 수 있어요.',
    };
  }

  const supabase = createAdminClient();
  const { error } = await supabase
    .from(ASSETS_TABLE)
    .upsert(assets.map(assetToRow), { onConflict: 'asset_id' });
  if (error) return { ok: false, error: toMessage(error) };

  revalidatePath('/');
  return { ok: true, count: assets.length };
}

/**
 * IT재고 리스트의 "수리요청" 버튼 — 외주 수리를 보낼 때 씁니다.
 * 1) 재고 쪽 위치를 "수리발주(업체명)"로 바꿉니다(parseLocationStatus_가 "수리"를 인식해서
 *    상태가 자동으로 수리중이 되고, 상품화완료/준비중 같은 "내부재고" 집계에서 자연히
 *    빠집니다 — 자산 자체를 지우지 않아서 돌아왔을 때 같은 행에 이력이 이어집니다).
 * 2) 입고 대장에 수리입고예정 건을 만들어서, 수리 끝나고 돌아오면 입고완료 처리로
 *    (귀환자산 로직 그대로 재사용) 위치만 원래대로 돌려놓을 수 있게 합니다.
 *
 * ★ **임대중인 기기는 위치를 바꾸지 않습니다**(2026-12-17 사용자 답 — "임대중 그대로 두기").
 *   고객 현장에서 가져와 고치는 것이라 임대가 끝난 게 아니므로, 임대중 칸에 그대로 남아야
 *   합니다. 대신 입고 대장 줄이 생기므로 `lib/filters.ts assetHasStatus` 가 그 기기를
 *   '수리중' 에도 같이 셉니다(= 임대중·수리중 둘 다에 보임). 구글시트 쓰기는 **0번**이고,
 *   돌아올 때 `입고완료 처리` 가 입고 줄 위치(= 원래 임대중)로 되돌립니다.
 */
export async function requestRepair(asset: Asset, repairVendor: string): Promise<ActionResult> {
  const vendor = repairVendor.trim();
  const newLocation = vendor ? `수리발주(${vendor})` : '수리발주';
  // 지금 임대중이면 시트를 건드리지 않음(위 주석 ★)
  const keepLocation = asset.status === RENTED_STATUS;

  let sheetWarnings: string[] | undefined;
  if (!keepLocation) {
    const updateResult = await updateAsset(asset.assetId, { ...asset, location: newLocation }, asset);
    if (!updateResult.ok) return updateResult;
    sheetWarnings = updateResult.warnings;
  }

  const supabase = createAdminClient();
  const notes = `수리 발주 — 기존 위치: ${asset.location || '-'}`;
  const { data, error } = await supabase
    .from(RECEIVING_TABLE)
    .insert({
      kind: '수리입고예정',
      status: '입고대기',
      category: asset.category,
      brand: asset.brand,
      model: asset.model,
      cpu: asset.cpu,
      spec: asset.spec,
      ram: asset.ram,
      storage: asset.storage,
      screen: asset.screen,
      vendor,
      purchase_price: '',
      expected_date: null,
      manager: '',
      notes,
      asset_id: asset.assetId,
      serial_number: asset.serialNo,
      // 돌아왔을 때 `입고완료 처리` 가 되돌릴 자리 — 임대중 기기는 원래 위치를 적어 둠
      location: keepLocation ? asset.location : '',
      quantity: 1,
    })
    .select('id')
    .single();
  if (error) {
    console.error('[actions] requestRepair 입고 대장 생성 실패:', error);
    return { ok: false, error: `재고는 수리중으로 바뀌었지만 입고 대장 등록에 실패했어요: ${error.message}` };
  }

  await scheduleRepairCalendarEvent((data as { id: string }).id, {
    category: asset.category,
    model: asset.model,
    assetId: asset.assetId,
    vendor,
    manager: '',
    notes,
  });

  revalidatePath('/receiving');
  return sheetWarnings ? { ok: true, warnings: sheetWarnings } : { ok: true };
}

// ───────── 사양(PC라벨) 바꾸기 — 노트북·데스크탑 IT재고 시트 B칸(설계 docs/tasks/2026-11-27-pc-spec-edit.md §3-3) ─────────

export type AssetSpecRead =
  | {
      ok: true;
      assetId: string;
      category: '노트북' | '데스크탑';
      /** 시트 B칸 글자 그대로 — 저장할 때 before 로 다시 넘김 */
      label: string;
      /** 6조각이면 조각 배열(빈 라벨은 빈 6칸), 아니면 null(글자 통째 고치기) — lib/inventory/specLabel.ts splitSpecLabel */
      slots: string[] | null;
      /** 구분(A) 글자 */
      gubun: string;
      /** 구분·VGA 칸이 수식인지(false = 굳은 줄 — 등급이 안 따라옴) */
      autoCalc: boolean;
      /** 오버홀 때 잰 값(참고 · 앱에서 못 바꿈) */
      overhaul: { cpu: string; ram: string; ssd: string; hdd: string; gpu: string };
    }
  | { ok: false; error: string };

export type AssetSpecSave =
  | { ok: true; label: string; change: string; warnings: string[] }
  | { ok: false; error: string; conflict?: { current: string } };

/** 사양 창을 열 때 — 지금 시트 값을 새로 읽음(읽기 1번). categoryHint 는 노트북·데스크탑 중 먼저 볼 탭 */
export async function getAssetSpec(assetId: string, categoryHint?: string): Promise<AssetSpecRead> {
  if (DATA_SOURCE !== 'sheets') return { ok: false, error: '사양 바꾸기는 구글시트 모드에서만 돼요.' };
  const id = typeof assetId === 'string' ? assetId.trim() : '';
  if (!id || id.length > 40) return { ok: false, error: '자산번호가 올바르지 않아요.' };
  const hint = typeof categoryHint === 'string' ? categoryHint : undefined;
  try {
    const spec = await readInventoryAssetSpec(id, hint);
    return { ok: true, ...spec, slots: splitSpecLabel(spec.label) };
  } catch (err) {
    if (isSheetWriteRefused(err)) return { ok: false, error: err.message };
    console.error('[actions] getAssetSpec 시트 읽기 실패:', id, sheetFailReason(err));
    return { ok: false, error: `IT재고 시트를 못 읽었어요(${sheetFailReason(err)})` };
  }
}

/** 이력 메모 끝 출처 글(예 '확인서 #12') — 보이지 않는 글자 빼고 40자까지 */
function cleanSourceNote(v: unknown): string {
  return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) : '';
}

/**
 * 사양 B칸 하나만 바꿈 — IT 재고 리스트(수정 창·자산 상세 ✎ 사양 바꾸기)와 확인서 줄(⇄ IT재고 사양도 바꾸기)이 같이 씀.
 * before = getAssetSpec 의 label 그대로, after = 화면이 만든 새 글자(칸마다 normalizeSlot 결과를 넣어 만든 것).
 * 시트 쓰기 실패·충돌 = ok:false(아무것도 안 바뀜). 이력 못 남김·굳은 줄 = ok:true + warnings(화면 주황).
 * source 'inventory' 면 IT 재고 리스트를 다시 그림(revalidatePath('/')). 쓰기 뒤 색인 무효화(forgetAssetBriefs — revalidateTag 라
 * 부른 화면도 응답에 다시 그려짐).
 */
export async function updateAssetSpec(input: {
  assetId: string;
  category: string;
  before: string;
  after: string;
  source: 'inventory' | 'confirm';
  sourceNote?: string;
}): Promise<AssetSpecSave> {
  if (DATA_SOURCE !== 'sheets') return { ok: false, error: '사양 바꾸기는 구글시트 모드에서만 돼요.' };
  if (!input || typeof input !== 'object') return { ok: false, error: '저장할 내용이 없어요.' };
  const assetId = typeof input.assetId === 'string' ? input.assetId.trim() : '';
  const category = typeof input.category === 'string' ? input.category.trim() : '';
  const before = typeof input.before === 'string' ? input.before : '';
  const after = typeof input.after === 'string' ? input.after : '';
  if (!assetId || assetId.length > 40) return { ok: false, error: '자산번호가 올바르지 않아요.' };
  if (category !== '노트북' && category !== '데스크탑') return { ok: false, error: '사양 바꾸기는 노트북·데스크탑만 돼요.' };
  if (before.length > 200 || after.length > 200) return { ok: false, error: '사양 글자가 너무 길어요.' };
  if (input.source !== 'inventory' && input.source !== 'confirm') return { ok: false, error: '어디서 바꿨는지 알 수 없어요.' };
  const note = cleanSourceNote(input.sourceNote);

  let out: Awaited<ReturnType<typeof updateInventoryAssetSpec>>;
  try {
    out = await updateInventoryAssetSpec({ assetId, category, before, after });
  } catch (err) {
    if (isSheetWriteRefused(err)) {
      if (err.kind === 'conflict') return { ok: false, error: err.message, conflict: { current: err.current ?? '' } };
      return { ok: false, error: err.message };
    }
    console.error('[actions] updateAssetSpec 시트 쓰기 실패:', assetId, sheetFailReason(err));
    return { ok: false, error: `IT재고 시트에 못 썼어요(${sheetFailReason(err)}) — 아무것도 안 바뀌었어요.` };
  }

  const warnings = [...out.warnings];
  if (out.wrote) {
    const tail = note || (input.source === 'inventory' ? 'IT 재고 리스트' : '확인서');
    const logged = await logAssetMovement({
      assetNumber: assetId,
      category,
      fromLocation: null,
      toLocation: null,
      fromStatus: null,
      toStatus: null,
      memo: specChangeMemo({ before: out.before, after: out.label, change: out.change, mode: out.mode }, tail),
      what: whatOf({ category, specLabel: out.label, gubunCode: out.gubun }),
    });
    if (!logged) warnings.push('시트는 바뀌었는데 자산 이력에 못 남겼어요.');
    forgetAssetBriefs();
    if (input.source === 'inventory') revalidatePath('/');
  }
  return { ok: true, label: out.label, change: out.change, warnings };
}

/**
 * 자산 상세 팝업의 "메모 추가" — 파손/분실 같은, 위치·상태 변경 없이 그냥 기록만 남기고
 * 싶은 내용을 자산 이력(/asset-history)에 남깁니다. 새 테이블을 만들지 않고 기존
 * asset_movements를 그대로 재사용합니다 — from/to가 전부 비어있는 행은 "위치 이동" 없이
 * 순수 메모 한 줄로 취급됩니다(AssetHistoryTable이 "(신규) → (없음)"처럼 보여주는 대신
 * memo만 읽도록 이미 메모 우선으로 표시함).
 */
export type AssetNoteEntry = { id: string; movedAt: string; memo: string; fromLocation: string | null; toLocation: string | null };

/**
 * 자산 상세 팝업의 "작업 이력(앱 기록)" — asset_movements를 자산번호로 조회합니다. 구글시트
 * 비고(이동/작업 이력 섹션, parseHistoryEntries)는 과거부터 수기로 적어온 원문이고, 이쪽은
 * 이 앱이 신규등록/위치수정/수리요청/메모 때마다 자동으로 쌓은 구조화된 기록이라 따로
 * 보여줍니다 — 상세 팝업을 열 때만 조회해서(목록엔 전체 Asset 데이터만 있고 이 로그는 없음)
 * 평소 재고 목록 로딩은 그대로 가볍게 유지합니다.
 */
export async function listAssetMovements(assetId: string): Promise<AssetNoteEntry[]> {
  const supabase = createAdminClient();
  const key = assetId.trim();
  // 입고 대장(수리/렌탈/구매입고예정) 등록·완료도 작업 이력으로 같이 보여줍니다 — 입고 등록
  // 화면에서 바로 등록한 수리입고예정은 asset_movements에 따로 기록되지 않기 때문.
  const [movRes, recvRes] = await Promise.all([
    supabase
      .from(ASSET_MOVEMENTS_TABLE)
      .select('id,moved_at,memo,from_location,to_location')
      .ilike('asset_number', key)
      .order('moved_at', { ascending: false })
      .limit(50),
    supabase
      .from(RECEIVING_TABLE)
      .select('id,kind,status,vendor,expected_date,notes,location,created_at,completed_at')
      .ilike('asset_id', key)
      .order('created_at', { ascending: false })
      .limit(30),
  ]);
  if (movRes.error) console.error('[actions] listAssetMovements 실패:', movRes.error);
  if (recvRes.error) console.error('[actions] listAssetMovements(입고 대장) 실패:', recvRes.error);

  const entries: AssetNoteEntry[] = (movRes.data ?? []).map((row) => ({
    id: row.id as string,
    movedAt: row.moved_at as string,
    memo: row.memo as string,
    fromLocation: row.from_location as string | null,
    toLocation: row.to_location as string | null,
  }));

  for (const r of (recvRes.data ?? []) as Record<string, string | null>[]) {
    const kind = r.kind ?? '';
    const vendorLabel = kind === '수리입고예정' ? '수리처' : kind === '렌탈입고예정' ? '회수처' : '발주처';
    const parts = [`입고 대장 · ${kind} 등록`];
    if (r.vendor) parts.push(`${vendorLabel}: ${r.vendor}`);
    if (r.expected_date) parts.push(`예상입고 ${r.expected_date}`);
    if (r.status === '취소') parts.push('(취소됨)');
    if (r.notes) parts.push(r.notes);
    entries.push({ id: `recv-${r.id}`, movedAt: r.created_at ?? '', memo: parts.join(' · '), fromLocation: null, toLocation: null });
    if (r.status === '입고완료' && r.completed_at) {
      entries.push({
        id: `recv-done-${r.id}`,
        movedAt: r.completed_at,
        memo: `입고 대장 · ${kind.replace('예정', '')} 완료${r.location ? ` — 위치: ${r.location}` : ''}`,
        fromLocation: null,
        toLocation: null,
      });
    }
  }
  return entries.sort((a, b) => b.movedAt.localeCompare(a.movedAt));
}

export async function logAssetNote(assetId: string, category: string, note: string): Promise<ActionResult> {
  const trimmed = note.trim();
  if (!trimmed) return { ok: false, error: '내용을 입력해주세요.' };

  const supabase = createAdminClient();
  const { error } = await supabase.from(ASSET_MOVEMENTS_TABLE).insert({
    asset_number: assetId,
    category,
    from_location: null,
    to_location: null,
    from_status: null,
    to_status: null,
    actor: '',
    memo: trimmed,
  });
  if (error) {
    console.error('[actions] logAssetNote 실패:', error);
    return { ok: false, error: `메모 저장에 실패했어요: ${error.message}` };
  }

  revalidatePath('/asset-history');
  return { ok: true };
}

export type RentalLookupActionResult =
  | { found: true; model: string | null; serialNo: string | null; specHint: string | null }
  | { found: false };

/** 자산번호로 임대리스트(구글시트)에서 모델명/시리얼을 조회합니다. AssetModal의 자동완성이 씁니다. */
export async function lookupRentalAsset(assetId: string): Promise<RentalLookupActionResult> {
  const result = await lookupRentalByAssetId(assetId);
  if (!result) return { found: false };
  return { found: true, model: result.model, serialNo: result.serialNo, specHint: result.specHint };
}

/** 입고 등록(렌탈/수리입고예정) 자산번호 검색 — 임대리스트에서 자산번호/시리얼 앞부분 일치. */
export async function searchRentalAssets(query: string): Promise<RentalAssetHit[]> {
  return searchRentalAssetsByPrefix(query);
}

export type KnownAssetLookupResult =
  | {
      found: true;
      source: 'inventory' | 'rental';
      category: string;
      brand: string;
      model: string;
      cpu: string;
      spec: string;
      ram: string;
      storage: string;
      screen: string;
      serialNo: string;
      /** 사양(PC라벨, IT재고 B칸) — 노트북·데스크탑을 IT재고에서 찾았을 때만, 그 밖(모니터 B '삼성 24인치' 등·임대리스트)은 '' */
      specLabel: string;
    }
  | { found: false };

/**
 * 자산번호로 "기존에 이미 있는 데이터"를 통합 조회합니다 — 먼저 IT재고 구글시트(더 정확/최신)를
 * 찾아보고, 없으면 임대리스트에서 재시도합니다. 입고 대장의 붙여넣기 등록(자산번호가 이미
 * 정해진 귀환자산 케이스)과 수동 등록 폼(ReceivingModal)의 자산번호 자동조회가 함께 씁니다.
 */
export async function lookupKnownAsset(assetId: string): Promise<KnownAssetLookupResult> {
  const trimmed = assetId.trim();
  if (!trimmed) return { found: false };

  if (DATA_SOURCE === 'sheets') {
    // ③ W-E1 ⓐ(2026-12-19) — 읽기 입구 한 곳으로. 구글시트면 예전 getAssetFromSheets(서버가 새로 뜨면 번호 하나에
    // 최대 11회) 대신 **batchGet 1회**, 앱 DB 면 그 번호 줄만 읽습니다.
    // 칸 묶음은 **'detail'** 이어야 합니다 — 이 답이 ram·storage(= DB memory·ssd·hdd)까지 돌려주는데 'list' 에는
    // 그 세 칸이 없어 **조용히 빈칸**이 됩니다(입고 등록 폼이 사양을 못 채움).
    const { found, failed } = await findInventoryAssets('asset-action', [trimmed], { fields: 'detail' });
    const asset = found.get(trimmed);
    // 못 읽었으면 "없음"으로 보지 않음 — 예전 getAssetFromSheets 도 탭을 못 읽으면 던졌습니다(임대리스트로 넘어가면
    // IT재고에 있는 기기를 "임대리스트에 있음"으로 잘못 채웁니다).
    if (!asset && failed.length > 0) {
      throw new Error('IT재고를 못 읽어서 자산번호를 확인하지 못했어요 — 잠시 뒤 다시 해 주세요.');
    }
    if (asset) {
      return {
        found: true,
        source: 'inventory',
        category: asset.category,
        brand: asset.brand,
        model: asset.model,
        cpu: asset.cpu,
        spec: asset.spec,
        ram: asset.ram,
        storage: asset.storage,
        screen: asset.screen,
        serialNo: asset.serialNo,
        specLabel: asset.category === '노트북' || asset.category === '데스크탑' ? asset.specLabel.trim() : '',
      };
    }
  }

  const hit = (await searchRentalAssetsByPrefix(trimmed, 1)).find((h) => h.assetId === trimmed.toUpperCase());
  if (hit) {
    return {
      found: true,
      source: 'rental',
      category: hit.category,
      brand: hit.manufacturer,
      model: hit.model,
      cpu: hit.cpu,
      spec: '',
      ram: hit.ram,
      storage: hit.storage,
      screen: '',
      serialNo: hit.serialNo,
      specLabel: '',
    };
  }

  return { found: false };
}

/**
 * 담당자 이름 드롭다운 — 실재고 조사 등 "담당자"를 입력받는 곳에서 공용으로 씁니다.
 * localStorage(기기별)가 아니라 공유 테이블이라, 한 명이 새 이름을 쓰면 다음부터 모두의
 * 드롭다운에 같이 뜹니다. 목록 자체는 작고 자주 안 바뀌니 단순하게 전체를 읽어옵니다.
 */
export async function listStaffNames(): Promise<string[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase.from(STAFF_NAMES_TABLE).select('name').order('name');
  if (error) {
    console.error('[actions] listStaffNames 실패:', error);
    return [];
  }
  return (data ?? []).map((r) => (r as { name: string }).name);
}

/** 드롭다운에 없는 새 이름으로 등록/조사를 시작하면 호출 — 실패해도 본 작업을 막지 않습니다. */
export async function addStaffNameIfNew(name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) return;
  const supabase = createAdminClient();
  const { error } = await supabase.from(STAFF_NAMES_TABLE).upsert({ name: trimmed }, { onConflict: 'name' });
  if (error) console.error('[actions] addStaffNameIfNew 실패:', error);
}

/** 테이블을 비우고 lib/seed.ts 의 샘플 데이터로 되돌립니다. */
export async function resetToSeed(): Promise<ActionResult> {
  const supabase = createAdminClient();

  const { error: deleteError } = await supabase.from(ASSETS_TABLE).delete().gt('seq', 0);
  if (deleteError) return { ok: false, error: `초기화에 실패했어요: ${deleteError.message}` };

  const { error: insertError } = await supabase
    .from(ASSETS_TABLE)
    .insert(seedData.map(assetToRow));
  if (insertError) return { ok: false, error: toMessage(insertError) };

  revalidatePath('/');
  return { ok: true };
}
