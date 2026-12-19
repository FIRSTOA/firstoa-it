'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { createAsset, updateAsset } from '@/app/actions';
import { writeReceivedPurchaseInfo } from '@/lib/inventory/purchaseInfo';
import { DATA_SOURCE } from '@/lib/dataSource';
import { isFormulaCategory } from '@/lib/inventory/formulaFill';
import { findInventoryAssets } from '@/lib/inventory/readSource';
import { fillAutoFormulas } from '@/lib/inventory/sheets';
import { checkSpecLabel, upperSpecLabel } from '@/lib/inventory/specLabel';
import { isKakaoBotConfigured, KAKAO_ROOM_PURCHASE_APPROVAL, queueKakaoBotMessage } from '@/lib/kakaoBot';
import {
  blankFillFields,
  checkFillValue,
  COMPLETE_FILL_FIELDS,
  COMPLETE_FILL_LABELS,
  type CompleteFills,
  isMissingBatchIdColumn,
  isMissingSpecLabelColumn,
  missingRequiredFields,
  receivingInputToRow,
  rowToReceiving,
  type ReceivingEntry,
  type ReceivingInput,
  type ReceivingRow,
} from '@/lib/receiving';
import { markRepairCalendarEventComplete, scheduleRepairCalendarEvent } from '@/lib/repairCalendar';
import { rowToAsset, type Asset, type AssetRow } from '@/lib/types';
import { ASSET_MOVEMENTS_TABLE, ASSETS_TABLE, createAdminClient, RECEIVING_TABLE } from '@/lib/supabase/server';

/**
 * warnings = 저장은 됐고 사람이 알면 좋은 것(화면 주황). created = 입고완료가 IT재고 시트에 새 줄을 만든 때(탭·줄 번호) —
 * 화면은 created 가 있는 입고 줄 id 만 모아 끝에 fillReceivedFormulas 를 한 번 부름(설계 receiving-gubun-stats F8).
 */
export type ActionResult =
  | { ok: true; warnings?: string[]; created?: { category: string; rowNumber: number | null } }
  | { ok: false; error: string };

// ── 사양(PC라벨) 칸 spec_label (설계 receiving-gubun-stats G4) ──
const PC_CATEGORIES = new Set(['노트북', '데스크탑']);
const SPEC_SQL_WARNING = '사양은 표 준비(SQL) 전이라 입고 대장에 저장하지 못했어요 — 나머지는 저장했어요(관리자에게 알려 주세요).';

/**
 * 화면이 보낸 사양 → 저장할 값. undefined = 칸을 안 보냄. 문자열이면 노트북·데스크탑만 checkSpecLabel(앞뒤 공백 정리, 빈 글자는 그대로 ''),
 * 그 밖 품목은 '' 로(모니터 등에 PC 사양이 남지 않게).
 */
function specLabelFor(category: string, specLabel: unknown): { ok: true; value: string | undefined } | { ok: false; error: string } {
  if (specLabel === undefined || specLabel === null) return { ok: true, value: undefined };
  if (typeof specLabel !== 'string') return { ok: false, error: '사양 글자가 올바르지 않아요.' };
  if (!PC_CATEGORIES.has(category)) return { ok: true, value: '' };
  const t = upperSpecLabel(specLabel.trim()); // 입고 대장은 before 가 없어 안전 — 영문은 대문자로
  if (!t) return { ok: true, value: '' };
  const problem = checkSpecLabel(t);
  if (problem) return { ok: false, error: `사양(PC라벨): ${problem}` };
  return { ok: true, value: t };
}

/** 입고 줄 입력의 사양을 정리한 사본 — 오류면 문구 */
function withCheckedSpec(entry: ReceivingInput): { ok: true; entry: ReceivingInput } | { ok: false; error: string } {
  const spec = specLabelFor(entry.category, (entry as { specLabel?: unknown }).specLabel);
  if (!spec.ok) return spec;
  return { ok: true, entry: { ...entry, specLabel: spec.value } };
}

type DbErr = { code?: string; message: string };

/**
 * SQL 을 아직 안 돌린 DB 에서도 나머지는 저장되게 — 칸이 없다는 오류(42703/PGRST204 + 칸 이름)가 나면
 * **오류가 가리키는 그 칸만** 빼고 다시 합니다. 선택 칸이 둘(spec_label 블록 S · batch_id 블록 G)이라
 * 둘 다 없는 DB 에서는 최대 2번까지 다시 합니다(한 번에 하나씩 — 오류가 말해 준 칸만 빼야 멀쩡한 칸이 안 빠짐).
 *  - lostSpec = 빼고 저장했는데 빈 글자가 아닌 사양이 있었음(화면 주황 안내용)
 *  - lostBatch = 묶음을 못 남김 — **사람에게 안 알림**(목록의 `같이 등록한 n건` 단추만 안 보일 뿐이라 할 일이 없음)
 */
const OPTIONAL_COLUMNS = [
  { name: 'spec_label', isMissing: isMissingSpecLabelColumn },
  { name: 'batch_id', isMissing: isMissingBatchIdColumn },
] as const;

async function runWithOptionalColumns<R extends { error: DbErr | null }>(
  rows: Record<string, unknown>[],
  run: (rows: Record<string, unknown>[]) => PromiseLike<R>,
): Promise<{ res: R; lostSpec: boolean; lostBatch: boolean }> {
  let current = rows;
  let res = await run(current);
  const dropped: string[] = [];
  while (dropped.length < OPTIONAL_COLUMNS.length) {
    const err = res.error;
    if (!err) break;
    const hit = OPTIONAL_COLUMNS.find((c) => !dropped.includes(c.name) && c.isMissing(err) && current.some((r) => c.name in r));
    if (!hit) break;
    dropped.push(hit.name);
    current = current.map((r) => {
      const copy = { ...r };
      delete copy[hit.name];
      return copy;
    });
    res = await run(current);
  }
  return {
    res,
    lostSpec: dropped.includes('spec_label') && rows.some((r) => typeof r.spec_label === 'string' && r.spec_label !== ''),
    lostBatch: dropped.includes('batch_id'),
  };
}

function okWith(warnings: string[]): ActionResult {
  return warnings.length > 0 ? { ok: true, warnings } : { ok: true };
}

/** 입고 대장 줄의 '입고완료' 글자 — 이 파일 안에서 한 곳 */
const RECEIVING_COMPLETED = '입고완료';
/** 일괄 수정·입고 건 수정으로 '입고완료'를 새로 켜려 할 때(그 길은 IT재고에 안 씀) */
const BULK_COMPLETE_REFUSED =
  "상태를 '입고완료'로 바꾸는 것은 여기서 못 해요 — 그러면 IT재고에 줄이 안 생겨요. 줄을 고른 뒤 [입고완료 처리] 단추를 눌러 주세요.";

function validate(entry: ReceivingInput): string | null {
  if ((entry.kind === '렌탈입고예정' || entry.kind === '수리입고예정') && !entry.assetId.trim()) {
    return `${entry.kind}은 자산번호가 필수예요.`;
  }
  if (!entry.model.trim() && entry.kind === '구매입고예정') {
    return '모델명은 필수예요.';
  }
  return null;
}

function toMessage(error: { code?: string; message: string }): string {
  if (error.code === '42P01') return '테이블이 없어요. supabase/receiving_schema.sql 을 먼저 실행하세요.';
  return `저장에 실패했어요: ${error.message}`;
}

/**
 * 신규 자산 등록 시 자산 이력(/asset-history)에 "언제 어디서 얼마에 매입했는지"가 남도록,
 * 입고 대장에 이미 있는 발주처/매입가를 등록 메모에 넣습니다. 나중에 자산번호로 이력을
 * 검색하면 이 메모가 맨 처음(가장 오래된) 행으로 나와요.
 */
function buildPurchaseMemo(entry: ReceivingEntry): string {
  const kind = entry.kind === '렌탈입고예정' ? '렌탈입고' : '구매입고';
  const parts = [kind];
  if (entry.vendor.trim()) parts.push(`발주처: ${entry.vendor.trim()}`);
  if (entry.purchasePrice.trim()) parts.push(`매입가: ${entry.purchasePrice.trim()}`);
  return parts.join(' / ');
}

/**
 * 수량만큼 행을 만듭니다. **기타주변기기는 예외**(소모성 재고 — 랜선/어댑터 등은 개별
 * 자산번호로 관리하지 않음) — 행을 늘리지 않고 1행에 quantity로 수량을 담습니다.
 * 나머지 품목은 기존대로 1행 = 1대 기준으로 수량만큼 행을 복제합니다.
 * 2026-12-17: 이 한 번의 등록으로 생기는 줄에 같은 `batch_id`(같이 등록한 묶음) — 입고완료 때 한 번에 고르려고.
 */
export async function createReceiving(input: ReceivingInput, quantity: number): Promise<ActionResult> {
  const invalid = validate(input);
  if (invalid) return { ok: false, error: invalid };
  const checked = withCheckedSpec(input);
  if (!checked.ok) return checked;
  const entry = checked.entry;
  const batchId = randomUUID();

  const supabase = createAdminClient();

  if (entry.category === '기타주변기기') {
    const qty = Math.min(Math.max(Math.trunc(quantity) || 1, 1), 999999);
    const { res, lostSpec } = await runWithOptionalColumns([{ ...receivingInputToRow(entry), quantity: qty, batch_id: batchId }], (rows) =>
      supabase.from(RECEIVING_TABLE).insert(rows[0]).select('id').single(),
    );
    const { data, error } = res;
    if (error) {
      console.error('[receiving] createReceiving(소모성) 실패:', error.code ?? '', error.message);
      return { ok: false, error: toMessage(error) };
    }
    if (entry.kind === '수리입고예정' && data) {
      await scheduleRepairCalendarEvent((data as { id: string }).id, entry);
    }
    revalidatePath('/receiving');
    return okWith(lostSpec ? [SPEC_SQL_WARNING] : []);
  }

  const count = Math.min(Math.max(Math.trunc(quantity) || 1, 1), 50);
  const { res, lostSpec } = await runWithOptionalColumns(
    Array.from({ length: count }, () => ({ ...receivingInputToRow(entry), batch_id: batchId })),
    (rows) => supabase.from(RECEIVING_TABLE).insert(rows).select('id'),
  );
  const { data, error } = res;
  if (error) {
    console.error('[receiving] createReceiving 실패:', error.code ?? '', error.message);
    return { ok: false, error: toMessage(error) };
  }
  if (entry.kind === '수리입고예정' && data) {
    for (const row of data as { id: string }[]) {
      await scheduleRepairCalendarEvent(row.id, entry);
    }
  }

  revalidatePath('/receiving');
  return okWith(lostSpec ? [SPEC_SQL_WARNING] : []);
}

/**
 * 붙여넣기 파싱(lib/receivingParser.ts) 미리보기에서 이미 펼쳐진 행들을 한 번에 등록합니다.
 * createReceiving과 달리 quantity 반복이 없고, 호출부가 넘긴 배열을 그대로 insert합니다.
 * 2026-12-17: 이 한 번의 등록(붙여넣기·구매입력)으로 생기는 줄 전부에 같은 `batch_id`(같이 등록한 묶음).
 */
export async function createReceivingBatch(entries: ReceivingInput[]): Promise<ActionResult> {
  if (entries.length === 0) return { ok: false, error: '등록할 내용이 없어요.' };

  const batchId = randomUUID();
  const checkedRows: Record<string, unknown>[] = [];
  for (let i = 0; i < entries.length; i++) {
    const checked = withCheckedSpec(entries[i]);
    if (!checked.ok) return { ok: false, error: `${i + 1}번째 줄 — ${checked.error}` };
    checkedRows.push({ ...receivingInputToRow(checked.entry), batch_id: batchId });
  }
  // 여러 줄 insert 는 칸이 줄마다 같아야 함(빠진 칸은 null 로 들어가 not null 칸이 실패) — 사양을 준 줄이 있으면 나머지는 ''(기본값과 같음)
  if (checkedRows.some((r) => 'spec_label' in r)) {
    for (const r of checkedRows) if (!('spec_label' in r)) r.spec_label = '';
  }

  const supabase = createAdminClient();
  const { res, lostSpec } = await runWithOptionalColumns(checkedRows, (rows) => supabase.from(RECEIVING_TABLE).insert(rows));
  const { error } = res;
  if (error) {
    console.error('[receiving] createReceivingBatch 실패:', error.code ?? '', error.message);
    return { ok: false, error: toMessage(error) };
  }

  revalidatePath('/receiving');
  return okWith(lostSpec ? [SPEC_SQL_WARNING] : []);
}

export type BatchCompleteResult = {
  ok: true;
  successCount: number;
  failures: string[];
  /** 입고완료까지 성공한 입고 대장 줄 id(입고 보고 카톡용 — 시트·완료 동작과 무관) */
  successIds: string[];
  /** 입고완료는 됐고 사람이 알면 좋은 것(IT재고 새 줄 자동 계산 칸을 못 채움·사양 SQL 전 등) */
  warnings?: string[];
} | { ok: false; error: string };

/**
 * 사진 일괄 OCR 등록(PhotoBatchImportModal) 전용 — 품목(예: 모니터 10대)을 한 번에 등록하면서
 * 바로 입고완료까지 처리합니다(위치를 이미 입력받았으므로). 각 건을 insert 후 그 id로
 * completeReceiving을 그대로 재사용해서, 자산번호 자동생성/귀환자산 처리 등 기존 로직을
 * 중복 구현하지 않습니다. 건별로 실패해도 나머지는 계속 진행하고, 실패 목록을 모아 반환합니다.
 * 2026-12-03(설계 receiving-gubun-stats F8): IT재고 새 줄의 자동 계산 칸(시트 수식)은 줄마다 붙이지 않고(defer) 끝에 탭마다 한 번(fillAutoFormulas).
 */
export async function createAndCompleteReceivingBatch(entries: ReceivingInput[]): Promise<BatchCompleteResult> {
  if (entries.length === 0) return { ok: false, error: '등록할 내용이 없어요.' };

  // 사진 일괄도 한 번의 등록 — 줄 하나씩 insert 하지만 묶음은 **루프 밖에서 한 번**(전부 같은 값)
  const batchId = randomUUID();
  const supabase = createAdminClient();
  let successCount = 0;
  const failures: string[] = [];
  const successIds: string[] = [];
  const warnings: string[] = [];
  const addWarning = (w: string) => {
    if (!warnings.includes(w)) warnings.push(w);
  };
  const createdByCategory = new Map<string, { assetId: string; rowHint?: number }[]>();

  for (const input of entries) {
    const invalid = validate(input);
    if (invalid) {
      failures.push(`${input.assetId || input.model}: ${invalid}`);
      continue;
    }
    const checked = withCheckedSpec(input);
    if (!checked.ok) {
      failures.push(`${input.assetId || input.model}: ${checked.error}`);
      continue;
    }
    const entry = checked.entry;
    const { res, lostSpec } = await runWithOptionalColumns([{ ...receivingInputToRow(entry), batch_id: batchId }], (rows) =>
      supabase.from(RECEIVING_TABLE).insert(rows[0]).select('id').single(),
    );
    const { data, error } = res;
    if (error || !data) {
      failures.push(`${entry.assetId || entry.model}: ${toMessage(error ?? { message: '알 수 없는 오류' })}`);
      continue;
    }
    if (lostSpec) addWarning(SPEC_SQL_WARNING);
    const result = await completeReceivingCore((data as { id: string }).id, {
      formulaFill: 'defer',
      specLabelOverride: lostSpec ? entry.specLabel : undefined,
    });
    if (result.ok) {
      successCount++;
      successIds.push((data as { id: string }).id);
      for (const w of result.warnings ?? []) addWarning(w);
      if (result.created && isFormulaCategory(result.created.category)) {
        const list = createdByCategory.get(result.created.category) ?? [];
        list.push({ assetId: result.created.assetId, rowHint: result.created.rowNumber ?? undefined });
        createdByCategory.set(result.created.category, list);
      }
    } else failures.push(`${entry.assetId || entry.model}: ${result.error}`);
  }

  // 새 줄 자동 계산 칸 — 탭마다 읽기 1·쓰기 1. 실패해도 입고완료는 그대로(경고만)
  for (const [category, targets] of createdByCategory) {
    const fill = await fillAutoFormulas(category, targets);
    for (const w of fill.warnings) addWarning(w);
  }

  revalidatePath('/receiving');
  return warnings.length > 0
    ? { ok: true, successCount, failures, successIds, warnings }
    : { ok: true, successCount, failures, successIds };
}

export async function updateReceiving(id: string, input: ReceivingInput): Promise<ActionResult> {
  const invalid = validate(input);
  if (invalid) return { ok: false, error: invalid };
  const checked = withCheckedSpec(input);
  if (!checked.ok) return checked;

  const supabase = createAdminClient();
  // 2026-12-16 신고("입고완료라고 되어있는데 재고에 왜 안 나와, 2시간 넘었어"):
  // 이 길은 입고 대장 줄만 고치고 IT재고 시트에는 아무것도 안 씁니다. 여기서 상태를 '입고완료'로 바꾸면
  // 재고에 줄이 없는 채로 완료 표시만 되어 조용히 빠집니다(completed_at 도 빔) → **새로 켜는 것만** 거절합니다.
  // 이미 '입고완료'인 줄을 그대로 다시 저장하는 것(입고 건 수정 창)은 막지 않습니다.
  if (checked.entry.status === RECEIVING_COMPLETED) {
    const { data: cur, error: curError } = await supabase.from(RECEIVING_TABLE).select('status').eq('id', id).single();
    if (curError) {
      console.error('[receiving] updateReceiving 상태 확인 실패:', curError.code ?? '', curError.message);
      return { ok: false, error: toMessage(curError) };
    }
    if (String((cur as { status?: string } | null)?.status ?? '') !== RECEIVING_COMPLETED) {
      return { ok: false, error: BULK_COMPLETE_REFUSED };
    }
  }
  const { res, lostSpec } = await runWithOptionalColumns([receivingInputToRow(checked.entry)], (rows) =>
    supabase.from(RECEIVING_TABLE).update(rows[0]).eq('id', id),
  );
  const { error } = res;
  if (error) {
    console.error('[receiving] updateReceiving 실패:', error.code ?? '', error.message);
    return { ok: false, error: toMessage(error) };
  }

  revalidatePath('/receiving');
  return okWith(lostSpec ? [SPEC_SQL_WARNING] : []);
}

/**
 * 입고완료 처리 팝업(ReceivingCompleteModal)에서 위치/자산번호/시리얼번호를 입력받은 뒤,
 * 그 값들을 행에 먼저 반영하고 바로 completeReceiving을 재사용합니다. 기타주변기기는
 * 팝업에서 아예 입력을 안 받으므로 details가 빈 문자열이어도(기존 값 그대로) 괜찮습니다 —
 * missingRequiredFields가 기타주변기기는 자산번호/위치를 요구하지 않습니다.
 *
 * 2026-12-03(설계 receiving-gubun-stats G6·G7·F8):
 * - specLabel = 이 창에서 적은 PC 사양(빈 노트북·데스크탑 줄만). 빈 글자·undefined 면 줄에 저장된 사양 그대로(지우지 않음).
 *   노트북·데스크탑만 checkSpecLabel, 그 밖 품목은 무시. SQL 전이면 줄엔 못 남겨도 IT재고 새 줄 B칸엔 씀 + 경고.
 * - IT재고 새 줄의 자동 계산 칸은 여기서 안 붙임(defer) → created(탭·줄 번호)를 돌려주면 화면이 다 끝난 뒤 fillReceivedFormulas 한 번.
 *
 * 2026-12-11(신고 "0건 처리, 1건 실패 — 다음 항목을 먼저 입력해주세요: 브랜드"):
 * - fills = 이 창에서 채운 품목·브랜드·모델명(입고 대장에 비어 있던 칸만 — lib/receiving.ts blankFillFields). 서버가 checkFillValue 로 다시 검사하고,
 *   **방금 읽은 줄에서 비어 있는 칸에만** 넣음(그사이 누가 적었으면 그 값 그대로 + 주황 안내). 그 뒤 입고완료 본체는 예전 그대로(필수값 검사 포함).
 *   귀환자산(IT재고에 이미 있는 번호)은 본체가 위치만 바꾸므로 여기서 채운 브랜드 등은 입고 대장에만 남고 시트엔 안 씀(예전 규칙).
 *   fills 가 없으면 예전과 같은 길(줄 읽기도 사양을 적었을 때만).
 */
export async function completeReceivingWithDetails(
  id: string,
  details: { location: string; assetId: string; serialNumber: string; specLabel?: string; fills?: CompleteFills },
): Promise<ActionResult> {
  if (typeof id !== 'string' || !id.trim() || !details || typeof details !== 'object') {
    return { ok: false, error: '입고 건을 찾지 못했어요.' };
  }
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const supabase = createAdminClient();

  // 창에서 채운 필수값 — 화면 값을 그대로 믿지 않고 다시 검사(빈 글자는 안 채움 → 본체 필수값 검사가 막음)
  const fills: CompleteFills = {};
  const fillsIn = (details as { fills?: unknown }).fills;
  if (fillsIn !== undefined && fillsIn !== null) {
    if (typeof fillsIn !== 'object' || Array.isArray(fillsIn)) return { ok: false, error: '창에서 채운 값이 올바르지 않아요.' };
    for (const field of COMPLETE_FILL_FIELDS) {
      const checked = checkFillValue(field, (fillsIn as Record<string, unknown>)[field]);
      if (!checked.ok) return checked;
      if (checked.value) fills[field] = checked.value;
    }
  }
  const hasFills = Object.keys(fills).length > 0;

  // 사양 — 적었을 때만(그 줄 품목을 읽어 노트북·데스크탑일 때만 검사·저장). 채울 값이 있을 때도 그 줄을 한 번 읽음(빈 칸 확인)
  let specLabel: string | undefined;
  const fillPatch: CompleteFills = {};
  const fillWarnings: string[] = [];
  const typedSpec = text((details as { specLabel?: unknown }).specLabel);
  if (typedSpec || hasFills) {
    const { data: row, error: readError } = await supabase
      .from(RECEIVING_TABLE)
      .select('category,brand,model')
      .eq('id', id)
      .maybeSingle();
    if (readError || !row) {
      if (readError) console.error('[receiving] completeReceivingWithDetails 품목 읽기 실패:', readError.code ?? '');
      return { ok: false, error: '입고 건을 찾지 못했어요.' };
    }
    const current = row as { category?: string | null; brand?: string | null; model?: string | null };
    const blank = new Set(blankFillFields(current));
    for (const field of COMPLETE_FILL_FIELDS) {
      const value = fills[field];
      if (!value) continue;
      if (blank.has(field)) fillPatch[field] = value;
      else if (String(current[field] ?? '').trim() !== value) {
        fillWarnings.push(`${COMPLETE_FILL_LABELS[field]} 칸은 그사이 입고 대장에 적힌 값을 그대로 썼어요(창에 적은 값은 안 씀).`);
      }
    }
    if (typedSpec) {
      const spec = specLabelFor(fillPatch.category ?? String(current.category ?? ''), typedSpec);
      if (!spec.ok) return spec;
      if (spec.value) specLabel = spec.value;
    }
  }

  const patch: Record<string, unknown> = {
    location: text(details.location),
    asset_id: text(details.assetId),
    serial_number: text(details.serialNumber),
    ...fillPatch,
    ...(specLabel !== undefined ? { spec_label: specLabel } : {}),
  };
  const { res, lostSpec } = await runWithOptionalColumns([patch], (rows) => supabase.from(RECEIVING_TABLE).update(rows[0]).eq('id', id));
  if (res.error) {
    console.error('[receiving] completeReceivingWithDetails 업데이트 실패:', res.error.code ?? '', res.error.message);
    return { ok: false, error: toMessage(res.error) };
  }
  const result = await completeReceivingCore(id, {
    formulaFill: 'defer',
    specLabelOverride: lostSpec ? specLabel : undefined,
  });
  if (!result.ok) return result;
  const warnings = [...(lostSpec ? [SPEC_SQL_WARNING] : []), ...fillWarnings, ...(result.warnings ?? [])];
  const out: ActionResult = okWith(warnings);
  if (out.ok && result.created) out.created = { category: result.created.category, rowNumber: result.created.rowNumber };
  return out;
}

export async function deleteReceiving(id: string): Promise<ActionResult> {
  const supabase = createAdminClient();
  const { error } = await supabase.from(RECEIVING_TABLE).delete().eq('id', id);
  if (error) {
    console.error('[receiving] deleteReceiving 실패:', error);
    return { ok: false, error: `삭제에 실패했어요: ${error.message}` };
  }

  revalidatePath('/receiving');
  return { ok: true };
}

/**
 * 자산번호 없이 입고완료 처리하는 경우(기타주변기기 중 케이블/마우스처럼 개별 번호를 안 붙이는
 * 품목, 또는 거래처로 바로 직송되는 건) 자동으로 번호를 만들어줍니다. "AUTO-" 접두어로 실제
 * 자산 번호와 눈에 띄게 구분되게 합니다.
 */
function generateAssetId(): string {
  const now = new Date();
  const y = String(now.getFullYear()).slice(2);
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `AUTO-${y}${m}${d}-${rand}`;
}

/**
 * DATA_SOURCE에 맞는 쪽에서 자산번호로 기존 자산을 찾습니다 (귀환자산 판별용).
 *
 * ③ W-E1 ⓕ(2026-12-19): 읽기 입구 한 곳으로 — 구글시트면 5탭 batchGet **1회**(예전 getAssetFromSheets 는
 * 서버가 새로 뜨면 번호 하나에 최대 11회), 앱 DB('receiving-complete' 스위치가 켜졌을 때)면 그 번호 줄만.
 * 칸 묶음 'list' 로 넉넉합니다 — 쓰는 것은 "있나 없나" 와 {...existing, location} 로 넘기는 위치 한 칸뿐이고,
 * 시트에 쓰는 칸(사양·비고·모델명·제조사·위치·시리얼·화면크기)은 **전부 'list' 안**이며 before = 같은 existing 이라
 * 위치 말고는 "바뀐 칸"이 안 됩니다. validate 가 보는 assetId·model 도 'list' 안.
 *
 * **못 읽은 것을 "없음"으로 보지 않습니다** — 없음으로 보면 귀환자산에 IT재고 **새 줄**을 만들어 버립니다
 * (createAssetInSheet 의 중복 검사가 한 번 더 막지만, 여기서 먼저 멈추는 게 맞습니다).
 */
async function findExistingAsset(assetId: string): Promise<Asset | null> {
  if (DATA_SOURCE === 'sheets') {
    const { found, failed } = await findInventoryAssets('receiving-complete', [assetId], { fields: 'list' });
    const asset = found.get(assetId) ?? null;
    if (!asset && failed.length > 0) {
      throw new Error('IT재고를 못 읽어서 이미 있는 기기인지 확인하지 못했어요 — 잠시 뒤 다시 해 주세요.');
    }
    return asset;
  }

  const supabase = createAdminClient();
  const { data } = await supabase.from(ASSETS_TABLE).select('*').eq('asset_id', assetId).maybeSingle();
  return data ? rowToAsset(data as AssetRow) : null;
}

/**
 * 입고완료 처리: 입고 대장 행을 실제 IT재고에 반영합니다.
 * - **기타주변기기(소모성)도 개별 자산 행으로 IT재고 시트(기타주변기기 탭)에 반영합니다** —
 *   수량만 의미 있는 재고라도, 사용자가 시트에 기록이 남기를 원해서 다른 품목과 동일하게
 *   자산번호(대개 비어있어 AUTO- 자동생성)로 한 행을 씁니다. 다만 quantity는 재고 자산에는
 *   없는 개념이라 시트에는 반영되지 않고(자산 1건으로만 기록), 수량 자체는 입고 대장 쪽에
 *   그대로 남습니다.
 * - 그 외 품목: 자산번호가 재고에 이미 있으면(렌탈 등으로 나갔다가 돌아오는 귀환자산) 새로
 *   만들지 않고 기존 자산의 위치만 입고 대장의 위치로 업데이트합니다(브랜드/모델/사양 등
 *   나머지는 재고 쪽 기존 값을 그대로 유지 — 입고 대장 값으로 덮어쓰지 않음). 없으면 신규
 *   등록하고, 자산번호가 비어있으면 AUTO- 접두어로 번호를 자동 생성합니다.
 * 기존 createAsset/updateAsset(app/actions.ts)을 그대로 호출합니다 — DATA_SOURCE에 따른
 * 시트/Supabase 분기, 검증, 재고 화면 revalidate가 이미 다 처리돼 있습니다. 재고 쪽이
 * 실패하면(예: 검증 오류) 입고 행은 '입고대기' 그대로 남겨서 입고 기록이 깨지지 않게 합니다.
 * 이 단독 액션은 새 줄 자동 계산 칸(시트 수식)을 바로 붙임(inline). 입고완료 창·사진 일괄은 completeReceivingCore(defer).
 */
export async function completeReceiving(id: string): Promise<ActionResult> {
  const result = await completeReceivingCore(id, { formulaFill: 'inline' });
  if (!result.ok) return result;
  return okWith(result.warnings ?? []);
}

type CoreResult =
  | { ok: true; warnings?: string[]; created?: { category: string; rowNumber: number | null; assetId: string } }
  | { ok: false; error: string };

/**
 * 입고완료 본체(export 안 함 — 화면이 직접 못 부름). completeReceiving 설명 그대로 + 2026-12-03(설계 receiving-gubun-stats G7·F8):
 * - 새 자산이면 노트북·데스크탑은 줄 사양(spec_label — SQL 전이면 specLabelOverride)을 IT재고 B칸에도(createAsset → createAssetInSheet 의 검사 그대로).
 *   형식이 안 맞는 사양은 빼고 입고완료 + 경고(Q4 — 사양 때문에 입고완료를 막지 않음). 귀환자산은 사양 안 씀(위치만 — 예전 그대로).
 * - formulaFill 'defer' 면 새 줄 자동 계산 칸을 안 붙이고 created(탭·줄 번호·자산번호)를 돌려줌 → 부른 쪽이 모아서 fillAutoFormulas.
 */
async function completeReceivingCore(
  id: string,
  opts: { formulaFill: 'inline' | 'defer'; specLabelOverride?: string },
): Promise<CoreResult> {
  const supabase = createAdminClient();
  const { data, error } = await supabase.from(RECEIVING_TABLE).select('*').eq('id', id).single();
  if (error || !data) {
    console.error('[receiving] completeReceiving 조회 실패:', error);
    return { ok: false, error: '입고 건을 찾지 못했어요.' };
  }

  const entry = rowToReceiving(data as ReceivingRow);
  if (entry.status === '입고완료') return { ok: false, error: '이미 입고완료 처리된 건이에요.' };

  const missing = missingRequiredFields(entry);
  if (missing.length > 0) {
    console.error('[receiving] completeReceiving 필수값 누락:', entry.assetId || entry.seq, missing);
    return { ok: false, error: `다음 항목을 먼저 입력해주세요: ${missing.join(', ')}` };
  }

  const enteredAssetId = entry.assetId.trim();
  const isAutoGenerated = !enteredAssetId;
  const trimmedAssetId = isAutoGenerated ? generateAssetId() : enteredAssetId;
  // 번호가 없던 건은 (신규 생성이니) 기존 자산을 찾아볼 필요가 없습니다.
  const existing = isAutoGenerated ? null : await findExistingAsset(trimmedAssetId);

  // 새 줄에 넣을 사양(PC라벨) — 노트북·데스크탑만, 형식이 안 맞으면 빼고 경고(입고완료는 막지 않음)
  const warnings: string[] = [];
  let newSpecLabel = '';
  if (!existing && PC_CATEGORIES.has(entry.category)) {
    const raw = (opts.specLabelOverride ?? entry.specLabel ?? '').trim();
    if (raw) {
      if (checkSpecLabel(raw)) warnings.push('입고 대장의 사양 글자 형식이 맞지 않아 IT재고에 사양은 안 넣었어요 — IT 재고 수정에서 적어 주세요.');
      else newSpecLabel = raw;
    }
  }

  const result = existing
    ? await updateAsset(trimmedAssetId, { ...existing, location: entry.location }, existing)
    : await createAsset(
        {
          assetId: trimmedAssetId,
          category: entry.category,
          brand: entry.brand,
          model: entry.model,
          cpu: entry.cpu,
          spec: entry.spec || '확인필요',
          specLabel: newSpecLabel,
          cpuType: '',
          gubunCode: '',
          subItem: '',
          ram: entry.ram,
          storage: entry.storage,
          screen: entry.screen || '-',
          location: entry.location,
          status: '상품화준비중',
          history: entry.kind === '렌탈입고예정' ? '렌탈입고' : '새기기 / 구매입고',
          isNew: true,
          malicious: false,
          serialNo: entry.serialNumber,
        },
        buildPurchaseMemo(entry),
        { formulaFill: opts.formulaFill },
      );
  if (!result.ok) {
    console.error('[receiving] completeReceiving 자산 반영 실패:', trimmedAssetId, result.error);
    return result;
  }
  for (const w of result.warnings ?? []) warnings.push(w);
  // 구매입고로 새 자산을 만든 때만 구입처·구매금액을 앱 DB 에 남김(빈 칸만 — 실패해도 입고완료는 계속)
  if (!existing && entry.kind === '구매입고예정') {
    const info = await writeReceivedPurchaseInfo({ assetId: trimmedAssetId, vendor: entry.vendor, priceRaw: entry.purchasePrice });
    if (!info.ok) {
      console.error('[receiving] 구입처·구매금액 저장 실패 code=', info.code);
      warnings.push('구입처·구매금액을 자산에 못 적었어요 — 자산 상세 ✎ 수정에서 적어 주세요.');
    }
  }
  const created =
    !existing && result.created ? { category: result.created.category, rowNumber: result.created.rowNumber, assetId: trimmedAssetId } : undefined;

  const { error: updateError } = await supabase
    .from(RECEIVING_TABLE)
    .update({
      status: '입고완료',
      completed_at: new Date().toISOString(),
      ...(isAutoGenerated ? { asset_id: trimmedAssetId } : {}),
    })
    .eq('id', id);
  if (updateError) {
    console.error('[receiving] completeReceiving 상태 업데이트 실패:', updateError);
    let fillNote = '';
    if (created && opts.formulaFill === 'defer') {
      // 시트 새 줄은 생겼는데 입고 줄이 입고대기로 남음 → 화면이 모아 채우기를 안 부르므로 여기서 바로 채움(실패는 문구에 덧붙임)
      const fill = await fillAutoFormulas(created.category, [{ assetId: created.assetId, rowHint: created.rowNumber ?? undefined }]);
      if (fill.warnings.length > 0) fillNote = ` / ${fill.warnings.join(' / ')}`;
    }
    return { ok: false, error: `${toMessage(updateError)}${fillNote}` };
  }

  if (entry.calendarEventId) {
    await markRepairCalendarEventComplete(entry.calendarEventId);
  }

  revalidatePath('/receiving');
  return { ok: true, ...(warnings.length > 0 ? { warnings } : {}), ...(created ? { created } : {}) };
}

/** fillReceivedFormulas 가 받는 입고 줄 — 입고완료한 지 이만큼 안 된 것만(설계 F9) */
const FILL_RECENT_MS = 10 * 60 * 1000;
const FILL_MAX_IDS = 200;

/**
 * 입고완료 창이 줄마다 입고완료(defer)를 끝낸 뒤 **한 번** 부름 — IT재고 새 줄의 자동 계산 칸(구분·업체명 등 시트 수식)을 탭마다 모아서 붙임.
 * 누구나 부를 수 있는 액션이라 **입고 줄 id 만** 받음: 서버가 그 줄을 다시 읽어 입고완료 · completed_at 10분 안 · 자산번호 있음 ·
 * 노트북·데스크탑·모니터인 것만. 시트 쪽은 fillAutoFormulas 가 그 자산번호 줄을 다시 읽어 자산번호·새 줄 모양(자동 칸에 수식 0)을 확인함.
 * revalidatePath 없음(설계 F9·연동 규칙 — 시트 읽기를 다시 부르지 않게). 시트 실패는 warnings(던지지 않음).
 */
export async function fillReceivedFormulas(
  receivingIds: string[],
): Promise<{ ok: true; warnings: string[] } | { ok: false; error: string }> {
  if (!Array.isArray(receivingIds)) return { ok: false, error: '채울 입고 줄이 올바르지 않아요.' };
  const ids = [
    ...new Set(
      receivingIds.filter((v): v is string => typeof v === 'string').map((v) => v.trim()).filter((v) => /^[0-9a-f-]{8,64}$/i.test(v)),
    ),
  ];
  if (ids.length === 0) return { ok: true, warnings: [] };
  if (ids.length > FILL_MAX_IDS) return { ok: false, error: `한 번에 ${FILL_MAX_IDS}줄까지만 채울 수 있어요.` };
  if (DATA_SOURCE !== 'sheets') return { ok: true, warnings: [] };

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from(RECEIVING_TABLE)
    .select('id,status,category,asset_id,completed_at')
    .in('id', ids);
  if (error) {
    console.error('[receiving] fillReceivedFormulas 입고 대장 읽기 실패:', error.code ?? '');
    return { ok: false, error: '입고 대장을 읽지 못해 IT재고 자동 계산 칸을 못 채웠어요 — 시트에서 위 줄 수식을 끌어 내려 주세요.' };
  }

  const now = Date.now();
  const recent: { category: string; assetId: string }[] = [];
  const tooOld: string[] = [];
  for (const row of (data ?? []) as { status: string; category: string; asset_id: string | null; completed_at: string | null }[]) {
    const assetId = (row.asset_id ?? '').trim();
    if (row.status !== '입고완료' || !assetId || !isFormulaCategory(row.category)) continue;
    const doneAt = row.completed_at ? Date.parse(row.completed_at) : NaN;
    if (!Number.isFinite(doneAt) || now - doneAt > FILL_RECENT_MS || doneAt - now > 60_000) {
      tooOld.push(assetId);
      continue;
    }
    recent.push({ category: row.category, assetId });
  }

  const warnings: string[] = [];
  const idsText = (list: string[]) => (list.length <= 5 ? list.join(', ') : `${list.slice(0, 5).join(', ')} 외 ${list.length - 5}대`);
  if (tooOld.length > 0) {
    warnings.push(`입고완료한 지 10분이 지난 줄(${idsText(tooOld)})은 IT재고 자동 계산 칸을 안 채웠어요 — 시트에서 위 줄 수식을 끌어 내려 주세요.`);
  }
  if (recent.length === 0) return { ok: true, warnings };

  // 이 입고완료가 IT재고에 **새 줄을 만든** 자산만(귀환자산 = 이미 있던 줄은 안 건드림 — 설계 §7).
  // 표시 = 새 줄을 만들 때 남는 자산 이력 '신규 등록' 줄(createAssetInSheet — 메모가 구매입고/렌탈입고로 시작, 이전 위치 없음).
  const { data: moves, error: moveError } = await supabase
    .from(ASSET_MOVEMENTS_TABLE)
    .select('asset_number,memo,from_location,from_status')
    .in(
      'asset_number',
      recent.map((r) => r.assetId),
    )
    .gte('moved_at', new Date(now - FILL_RECENT_MS - 5 * 60_000).toISOString());
  if (moveError) {
    console.error('[receiving] fillReceivedFormulas 자산 이력 읽기 실패:', moveError.code ?? '');
    return {
      ok: true,
      warnings: [...warnings, `새로 만든 IT재고 줄인지 확인하지 못해 자동 계산 칸을 안 채웠어요(${idsText(recent.map((r) => r.assetId))}) — 시트에서 위 줄 수식을 끌어 내려 주세요.`],
    };
  }
  const createdNow = new Set(
    ((moves ?? []) as { asset_number: string | null; memo: string | null; from_location: string | null; from_status: string | null }[])
      .filter((m) => m.from_location === null && m.from_status === null && /^(구매입고|렌탈입고)/.test(m.memo ?? ''))
      .map((m) => String(m.asset_number ?? '').trim()),
  );
  const byCategory = new Map<string, { assetId: string }[]>();
  const unconfirmed: string[] = [];
  for (const r of recent) {
    if (!createdNow.has(r.assetId)) {
      unconfirmed.push(r.assetId);
      continue;
    }
    const list = byCategory.get(r.category) ?? [];
    list.push({ assetId: r.assetId });
    byCategory.set(r.category, list);
  }
  if (unconfirmed.length > 0) {
    console.warn('[receiving] fillReceivedFormulas — 새 줄 기록이 없어 안 채움:', unconfirmed.join(','));
    warnings.push(`새로 만든 IT재고 줄인지 확인하지 못해 자동 계산 칸을 안 채웠어요(${idsText(unconfirmed)}) — 새 줄이면 시트에서 위 줄 수식을 끌어 내려 주세요.`);
  }
  // 탭마다 읽기 1·쓰기 1(줄이 밀렸으면 그 탭 색인 1번 더)
  for (const [category, targets] of byCategory) {
    const fill = await fillAutoFormulas(category, targets);
    for (const w of fill.warnings) if (!warnings.includes(w)) warnings.push(w);
  }
  return { ok: true, warnings };
}

/** 구매입력 "매입승인요청" 문구를 "신)매입 승인방"에 자동으로 올립니다(이미지는 지원 안 함 — 텍스트만). */
export async function sendPurchaseApprovalToKakaoBot(text: string): Promise<ActionResult> {
  if (!isKakaoBotConfigured()) {
    return { ok: false, error: '카톡봇 연동이 아직 설정되지 않았어요 — 관리자에게 문의하세요.' };
  }
  if (!text.trim()) return { ok: false, error: '보낼 내용이 비어있어요.' };

  try {
    await queueKakaoBotMessage(KAKAO_ROOM_PURCHASE_APPROVAL, text);
    return { ok: true };
  } catch (err) {
    console.error('[receiving] sendPurchaseApprovalToKakaoBot 실패:', err);
    return { ok: false, error: err instanceof Error ? err.message : '전송에 실패했어요.' };
  }
}
