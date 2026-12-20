/**
 * IT 재고(앱 DB) — **줄 하나를 다룰 때 쓰는 작은 공용 도구**(③단계 W-F2, 2026-12-20).
 *
 * 2026-12-19(W-E2) 에 `lib/inventory/rowUpdate.ts` 안에만 있던 것을 그대로 옮겨 왔습니다 —
 * 품목 바꾸기(`./moveCategory`)가 **같은 규칙**으로 칸을 읽고·다듬고·충돌 글을 만들어야 하는데,
 * 두 파일이 서로를 import 하면 고리(circular import)가 생기기 때문입니다. **사본을 만들지 말고 여기만 고치세요.**
 *
 * 동작은 **한 글자도 안 바뀌었습니다**(옮기기만 — 이름·본문 그대로).
 */
import 'server-only';

import type { RowUpdateDbRow, RowUpdateWriteResult, StockAssetPartialRow, StockValueField } from './assetStore';
import { isPcCategory, isScreenDerived, tidySpace } from './derive';
import { ROLE_LABELS, type RoleCols, type RowCell, type WritableRole } from './sheetCellPlan';
import { SheetWriteRefused } from './sheets';

// ───────── 역할 ↔ 앱 DB 칸 ─────────

/** 시트 역할 → 앱 DB 칸 이름. `lib/inventory/writeThrough.ts ROLE_COLUMN` 과 **같아야 합니다**(한쪽만 고치지 말 것). */
export const ROLE_COLUMN: Record<WritableRole, StockValueField> = {
  spec: 'spec_label',
  remark: 'history',
  model: 'model',
  brand: 'brand',
  location: 'location',
  serial: 'serial_no',
  screen: 'screen',
};

/** planCellWrites 가 쓰는 '칸 번호' — 앱 DB 엔 칸이 없어 역할마다 자리만 하나씩 줍니다(겹치면 bad_column 이 됨) */
export const ROLE_SLOT: Record<WritableRole, number> = {
  spec: 0,
  remark: 1,
  model: 2,
  brand: 3,
  location: 4,
  serial: 5,
  screen: 6,
};

/**
 * 앱 DB 에 넣을 글자로 다듬기 — **담기(`importFromSheets.valuesOf`)와 같은 규칙**이어야 합니다.
 * ★ 비고(`history`)는 **앞뒤 공백만** 뗍니다. 가운데 겹친 공백·줄바꿈을 건드리면
 *   `history.stripNewTag`·`replaceTailInHistory`·`judge.historySegments`·`stockRules.SEG_DATE_RE` 가
 *   토막을 **글자 그대로** 잘라 붙이므로 회수·출고·새기기 판정이 통째로 깨집니다.
 */
export function dbText(field: StockValueField, raw: string): string {
  const v = String(raw ?? '');
  if (field === 'history') return v.trim();
  if (field === 'model' || field === 'spec_label') return tidySpace(v);
  // 화면크기는 빈 칸을 '-' 로 담습니다(Asset.screen 이 '-' 라 담기도 그렇게 넣음 — dbAsset 이 그대로 되읽음)
  if (field === 'screen') return v.trim() || '-';
  return v.trim();
}

/** 읽은 줄에서 값 칸 하나(안 읽은 칸은 빈 글자) */
export function storedText(row: { values: StockAssetPartialRow }, field: StockValueField): string {
  return String((row.values as unknown as Record<string, unknown>)[field] ?? '');
}

/** 앱 DB 줄 → planCellWrites·findMoveConflict 가 보는 '칸' 배열(수식은 없음 — 앱 DB 엔 수식 칸이 없습니다) */
export function cellsOf(row: RowUpdateDbRow): RowCell[] {
  const cells: RowCell[] = [];
  for (const role of Object.keys(ROLE_SLOT) as WritableRole[]) {
    cells[ROLE_SLOT[role]] = { text: storedText(row, ROLE_COLUMN[role]), formula: false };
  }
  return cells;
}

/** 이 품목에서 앱이 쓸 수 있는 칸(앱이 계산하는 칸은 없음 = 화면 값을 버림) */
export function colsOf(category: string): RoleCols {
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

// ───────── 오류 ─────────

export const ROW_CHANGED_TEXT = '그 사이 IT재고가 바뀌어 아무것도 안 썼어요 — 지금 값을 다시 읽고(다시 열기) 해 주세요.';
export const NO_TABLE_TEXT = 'IT재고 표(앱 DB)가 아직 준비되지 않았어요 — SQL 67번을 먼저 해 주세요. 아무것도 안 바꿨어요.';

/** `sheets.ts conflictError` 와 같은 뜻·같은 모양(그 함수는 내보내지 않아 여기에 둠 — '시트' 만 'IT재고' 로) */
export function dbConflictError(role: WritableRole, current: string): SheetWriteRefused {
  return new SheetWriteRefused(
    'conflict',
    `그 사이 IT재고에서 ${ROLE_LABELS[role]} 칸이 바뀌어 아무것도 안 썼어요 — 지금 값을 다시 읽고(다시 열기) 해 주세요.`,
    { field: ROLE_LABELS[role], current },
  );
}

/** 앱 DB 쓰기 결과 → 시트 길과 같은 모양의 실패로. **성공이 아니면 반드시 던집니다**(값으로 돌려주면 '반영됨'으로 적힘). */
export function throwWriteFailure(res: Exclude<RowUpdateWriteResult, { kind: 'written' }>): never {
  if (res.kind === 'conflict') throw new SheetWriteRefused('conflict', ROW_CHANGED_TEXT);
  if (res.kind === 'no_table') throw new Error(NO_TABLE_TEXT);
  if (res.kind === 'uncertain') {
    // 문장을 보내 놓고 답을 못 받음 — 썼는지 모릅니다(다시 하면 updated_at 이 달라 충돌로 멈춤)
    throw new Error('IT재고(앱 DB)에 썼는지 확인이 안 됐어요 — 새로 고쳐 지금 값을 보고 다시 해 주세요.');
  }
  if (res.code === 'too_long') throw new SheetWriteRefused('invalid', '적은 글자가 칸 길이를 넘었어요 — 아무것도 안 바꿨어요.');
  throw new Error(`IT재고(앱 DB)에 못 썼어요(${res.code}) — 아무것도 안 바뀌었어요.`);
}
