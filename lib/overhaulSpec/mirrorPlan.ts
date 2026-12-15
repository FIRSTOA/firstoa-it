/**
 * 오버홀 사양 — 시트 '오버홀사양' 거울 계획(순수, M10·M11·M12·M13). 시트에 쓰는 건 sheetMirror.ts(developer B)가 이 계획대로만.
 * 실행 import = config·paste(순수). sha256 은 부르는 쪽이 넘김(서버 = node:crypto, 시험 = 같은 것) — 이 파일은 node 모듈을 안 부름.
 * 설계 docs/tasks/2026-12-10-spec-paste-overhaul.md §A M10~M13 · §8 A(연동 규칙 기준).
 *
 * ── 규칙 ──
 *  지문(M5): sheet_fingerprint = sha256(overhaulFingerprintInput(asset_key, A 글자, raw_hash)), raw_hash = sha256(overhaulRawCanonical(N)) — N 이 비면 ''.
 *    시트 줄의 asset_key = overhaulAssetKey(B), B 가 비면 원문 속 번호(paste.rawAssetIdOf). sheetSource.ts(들여오기)도 **sheetRowFingerprint 하나만** 쓸 것.
 *  이미 이어진 기록(sheetFingerprint 있음): 그 지문 줄을 찾아 칸 채우기(M11). 못 찾으면 row_gone(새 줄 안 붙임 — 사람이 줄을 고쳤을 수 있음).
 *  아직 안 이어진 기록(pending·오래된 writing — M13): 같은 기기·같은 날(A 글자를 날짜로 읽어 비교)·같은 원문 지문 줄이 있으면 **새 줄 대신 연결**(두 줄 방지)
 *    → 칸 채우기. 없으면 맨 아래 새 줄(마지막 값 있는 줄 바로 아래부터 차례로 — 그 아래는 같은 읽기에서 A~S 가 다 빈 줄).
 *  새 줄 칸 = A·B·C·D~J·K·L·M·N·P·Q(config newRowValues — O 는 '', R·S 는 범위 밖).
 *  칸 채우기(M11) = OVERHAUL_FILL_COLS(C·D~M·P·Q)만, 칸마다 **지금 빈 칸이거나 mirror_written 의 그 칸 값과 글자까지 같을 때만**.
 *    사람이 다른 글자를 적은 칸 = conflicts(칸 이름만). 기록 값이 빈 칸은 안 씀(시트 글자를 지우지 않음). 시트 값이 이미 같으면 안 씀.
 *    이미 있는 줄의 A·B·N·O·R·S 는 절대 안 씀.
 *  written(쓴 뒤 mirror_written) = 이전 값 + 이번에 실제로 쓴 칸(N·O·R·S 는 넣지 않음 — DB 검사와 같음).
 */
import {
  OVERHAUL_COLUMNS,
  OVERHAUL_FILL_COLS,
  OVERHAUL_MAC_COL,
  OVERHAUL_MIRROR_WRITTEN_FORBIDDEN,
  OVERHAUL_NEW_ROW_COLS,
  assertOverhaulMirrorCol,
  newRowValues,
  overhaulAssetKey,
  overhaulColIndex,
  overhaulDateText,
  overhaulFingerprintInput,
  overhaulRawCanonical,
  parseOverhaulDateText,
} from './config';
import type { OverhaulCol, OverhaulNewRowCol } from './config';
import { rawAssetIdOf } from './paste';
import type { MirrorBatchPlan, MirrorCellWrite, MirrorPlan, MirrorRecord, SheetRow, SheetRowFingerprint } from './types';

/** sha256 hex(소문자 64자) — 서버: `(t) => createHash('sha256').update(t, 'utf8').digest('hex')` */
export type Sha256 = (text: string) => string;

/** 구글시트 칸 하나 최대 글자(시트 한도 50,000) — 넘는 값은 안 씀 */
export const SHEET_CELL_MAX = 50_000;

// ───────── 시트 줄 ─────────

/** values.get(A1:S) 결과 → 데이터 줄들(1행 머리줄 뺌, rowNumber = 시트 줄 번호, cells = A~S 19칸 글자) */
export function sheetRowsFromValues(values: readonly (readonly unknown[])[] | null | undefined): SheetRow[] {
  const out: SheetRow[] = [];
  const v = values ?? [];
  for (let i = 1; i < v.length; i++) {
    const r = v[i] ?? [];
    out.push({ rowNumber: i + 1, cells: OVERHAUL_COLUMNS.map((_, k) => String(r[k] ?? '')) });
  }
  return out;
}

function cell(row: SheetRow, col: OverhaulCol): string {
  return String(row.cells[overhaulColIndex(col)] ?? '');
}

/** 줄의 A~S 가 전부 빈 글자인지(띄어쓰기 한 칸이라도 있으면 빈 줄 아님 — 새 줄 자리 고를 때 안전하게) */
export function isBlankSheetRow(row: SheetRow): boolean {
  return row.cells.every((c) => String(c ?? '') === '');
}

/** 마지막 값 있는 줄 번호(머리줄만 있으면 1) */
export function lastFilledRowNumber(rows: readonly SheetRow[]): number {
  let last = 1;
  for (const r of rows) if (!isBlankSheetRow(r) && r.rowNumber > last) last = r.rowNumber;
  return last;
}

/** 시트 줄 지문(빈 줄은 null) — 들여오기·거울이 같이 쓰는 한 함수 */
export function sheetRowFingerprint(row: SheetRow, sha256: Sha256): SheetRowFingerprint | null {
  if (isBlankSheetRow(row)) return null;
  const canonical = overhaulRawCanonical(cell(row, 'N'));
  const assetKey = overhaulAssetKey(cell(row, 'B')) || overhaulAssetKey(rawAssetIdOf(canonical));
  const dateText = cell(row, 'A').trim();
  const rawHash = canonical ? sha256(canonical) : '';
  return { rowNumber: row.rowNumber, assetKey, dateText, rawHash, fingerprint: sha256(overhaulFingerprintInput(assetKey, dateText, rawHash)) };
}

/** 앱 기록이 거울 새 줄로 들어갔을 때의 지문(번호·날짜가 없으면 null). rawHash = sha256(overhaulRawCanonical(원문)) */
export function recordFingerprint(rec: { assetId: string; overhaulDate: string | null; rawHash: string }, sha256: Sha256): string | null {
  const key = overhaulAssetKey(rec.assetId);
  const dateText = rec.overhaulDate ? overhaulDateText(rec.overhaulDate) : '';
  if (!key || !dateText) return null;
  return sha256(overhaulFingerprintInput(key, dateText, rec.rawHash));
}

/**
 * 기록 → 시트 칸 값(A~Q + R, O 없음). N = 원문(정리한 글).
 * R(MAC IP)는 새 줄 범위(A~Q) 밖이라 newRowValues 에 그대로 넘기면 안 됨 — newRowCellValues 로 거를 것.
 */
export function recordSheetValues(rec: MirrorRecord): Partial<Record<OverhaulCol, string>> {
  return {
    R: rec.macAddress,
    A: rec.overhaulDate ? overhaulDateText(rec.overhaulDate) : '',
    B: rec.assetId,
    C: rec.gubun,
    D: rec.os,
    E: rec.cpu,
    F: rec.board,
    G: rec.memory,
    H: rec.gpu,
    I: rec.ssd,
    J: rec.hdd,
    K: rec.power,
    L: rec.caseName,
    M: rec.worker,
    N: overhaulRawCanonical(rec.rawText),
    P: rec.specLabel,
    Q: rec.serialRaw,
  };
}

/** 위 값에서 **새 줄 범위(A~Q)** 칸만 — R(MAC IP)처럼 범위 밖 칸을 newRowValues 에 넘기지 않게 */
function newRowCellValues(all: Partial<Record<OverhaulCol, string>>): Partial<Record<OverhaulNewRowCol, string>> {
  const out: Partial<Record<OverhaulNewRowCol, string>> = {};
  for (const col of OVERHAUL_NEW_ROW_COLS) {
    const v = all[col];
    if (typeof v === 'string') out[col] = v;
  }
  return out;
}

/** mirror_written 에서 넣으면 안 되는 칸(N·O·R·S)·값 아닌 것 뺌 */
function cleanWritten(w: Partial<Record<OverhaulCol, string>> | null | undefined): Partial<Record<OverhaulCol, string>> {
  const out: Partial<Record<OverhaulCol, string>> = {};
  for (const col of OVERHAUL_COLUMNS) {
    if (OVERHAUL_MIRROR_WRITTEN_FORBIDDEN.includes(col)) continue;
    const v = w?.[col];
    if (typeof v === 'string') out[col] = v;
  }
  return out;
}

// ───────── 칸 채우기(M11) ─────────

/**
 * 이미 있는 줄 칸 채우기 계획 — cells(쓸 칸)·conflicts(사람이 다른 글자를 적어 안 쓴 칸)·written(쓴 뒤 mirror_written).
 * 칸마다: 기록 값 '' → 안 씀 / 시트 값 = 기록 값 → 안 씀 / 시트 칸이 빔(띄어쓰기만 포함) → 씀 / 시트 값 = mirror_written 그 칸 → 씀 / 그 밖 → conflict.
 */
export function planFillCells(
  rec: MirrorRecord,
  row: SheetRow,
  macReady = false,
): { cells: MirrorCellWrite[]; conflicts: OverhaulCol[]; written: Partial<Record<OverhaulCol, string>> } {
  const want = recordSheetValues(rec);
  const prev = cleanWritten(rec.mirrorWritten);
  const written = { ...prev };
  const cells: MirrorCellWrite[] = [];
  const conflicts: OverhaulCol[] = [];
  for (const col of OVERHAUL_FILL_COLS) {
    // R(MAC IP)는 사람이 시트 R1 머리줄을 만들었을 때만 — 아니면 읽지도 쓰지도 않음(2026-12-12)
    if (col === OVERHAUL_MAC_COL && !macReady) continue;
    assertOverhaulMirrorCol(col, 'fill');
    const desired = String(want[col] ?? '');
    if (desired === '' || desired.length > SHEET_CELL_MAX) continue;
    const current = cell(row, col);
    if (current === desired) continue;
    if (current.trim() === '' || (prev[col] !== undefined && current === prev[col])) {
      cells.push({ col, value: desired });
      // R(MAC IP)은 DB 검사가 mirror_written 키로 못 받음(23514) → 안 넣음.
      // 그래서 R 은 "빈 칸일 때만" 써집니다(사람이 적은 값을 덮지 않음 — 안전한 쪽).
      if (!OVERHAUL_MIRROR_WRITTEN_FORBIDDEN.includes(col)) written[col] = desired;
    } else {
      conflicts.push(col);
    }
  }
  return { cells, conflicts, written };
}

// ───────── 여러 기록 한 번에 ─────────

function bottomMost(list: readonly SheetRowFingerprint[]): SheetRowFingerprint | null {
  let best: SheetRowFingerprint | null = null;
  for (const f of list) if (!best || f.rowNumber > best.rowNumber) best = f;
  return best;
}

/**
 * 거울 계획 — records 는 이번 실행이 **차지한**(M13 — writing 조건부 update 를 이긴) 기록만, rows 는 같은 요청에서 방금 읽은 시트 줄(머리줄 확인 뒤).
 * lastValueRow = values.get 이 준 줄 수(마지막 값 있는 줄 — 공백만 든 줄까지 셈)를 주면 그 아래부터 새 줄.
 * gridRowCount(시트 격자 줄 수)를 주면 새 줄이 격자를 넘는 만큼 appendRows(appendDimension 으로 끝에 줄 더하기 — 중간 넣기 금지).
 * 같은 결과 = 같은 입력(순수). 새 줄 번호는 records 순서대로 차례로.
 */
export function planMirror(
  records: readonly MirrorRecord[],
  rows: readonly SheetRow[],
  opts: { sha256: Sha256; gridRowCount?: number; lastValueRow?: number; macReady?: boolean },
): MirrorBatchPlan {
  const { sha256 } = opts;
  const macReady = opts.macReady === true;
  const fps: SheetRowFingerprint[] = [];
  for (const r of rows) {
    const f = sheetRowFingerprint(r, sha256);
    if (f) fps.push(f);
  }
  const byRow = new Map<number, SheetRow>(rows.map((r) => [r.rowNumber, r]));
  const firstNewRow = Math.max(lastFilledRowNumber(rows), opts.lastValueRow ?? 1) + 1;
  let next = firstNewRow;
  const plans: MirrorPlan[] = [];

  for (const rec of records) {
    const fillFrom = (f: SheetRowFingerprint, link: boolean, duplicateRows: boolean): MirrorPlan => {
      const row = byRow.get(f.rowNumber) as SheetRow;
      const p = planFillCells(rec, row, macReady);
      return { kind: 'fill', recordId: rec.id, rowNumber: f.rowNumber, link, fingerprint: f.fingerprint, ...p, duplicateRows };
    };

    if (rec.sheetFingerprint) {
      const hits = fps.filter((f) => f.fingerprint === rec.sheetFingerprint);
      const hit = bottomMost(hits);
      plans.push(hit ? fillFrom(hit, false, hits.length > 1) : { kind: 'refuse', recordId: rec.id, code: 'row_gone' });
      continue;
    }

    const key = overhaulAssetKey(rec.assetId);
    if (!key || !rec.overhaulDate) {
      plans.push({ kind: 'refuse', recordId: rec.id, code: 'no_key' });
      continue;
    }
    const canonical = overhaulRawCanonical(rec.rawText);
    const rawHash = canonical ? sha256(canonical) : '';
    // 같은 기기·같은 날·같은 원문 줄(사람이 시트에도 붙였거나, 지난 실행이 쓰고 응답을 못 받은 줄) → 새 줄 대신 연결
    const same = rawHash
      ? fps.filter((f) => f.assetKey === key && f.rawHash === rawHash && parseOverhaulDateText(f.dateText) === rec.overhaulDate)
      : [];
    const hit = bottomMost(same);
    if (hit) {
      plans.push(fillFrom(hit, true, same.length > 1));
      continue;
    }
    if (!canonical) {
      plans.push({ kind: 'refuse', recordId: rec.id, code: 'no_raw' });
      continue;
    }
    const valuesByCol = recordSheetValues(rec);
    if (Object.values(valuesByCol).some((v) => String(v ?? '').length > SHEET_CELL_MAX)) {
      plans.push({ kind: 'refuse', recordId: rec.id, code: 'too_long' });
      continue;
    }
    const values = newRowValues(newRowCellValues(valuesByCol));
    // R(MAC IP)는 새 줄 범위(A~Q) 밖이라 줄을 만든 뒤 한 칸 따로 — 머리줄이 준비됐고 값이 있을 때만
    const macValue = String(valuesByCol[OVERHAUL_MAC_COL] ?? '');
    const extraCells: MirrorCellWrite[] =
      macReady && macValue && macValue.length <= SHEET_CELL_MAX ? [{ col: OVERHAUL_MAC_COL, value: macValue }] : [];
    const written: Partial<Record<OverhaulCol, string>> = {};
    for (const [col, v] of Object.entries(valuesByCol) as [OverhaulCol, string | undefined][]) {
      if (OVERHAUL_MIRROR_WRITTEN_FORBIDDEN.includes(col) || !v) continue;
      if (col === OVERHAUL_MAC_COL && !extraCells.length) continue; // 안 쓴 칸은 written 에 넣지 않음
      written[col] = v;
    }
    plans.push({
      kind: 'new_row',
      recordId: rec.id,
      rowNumber: next,
      values,
      extraCells,
      fingerprint: sha256(overhaulFingerprintInput(key, overhaulDateText(rec.overhaulDate), rawHash)),
      written,
    });
    next++;
  }

  const lastNew = next - 1;
  const appendRows = opts.gridRowCount != null && lastNew >= firstNewRow ? Math.max(0, lastNew - opts.gridRowCount) : 0;
  return { plans, firstNewRow, appendRows };
}

/** sheetMirror.ts 가 부르는 모양(developer B) — planMirror 와 같음 */
export function planOverhaulMirror(
  records: readonly MirrorRecord[],
  rows: readonly SheetRow[],
  lastValueRow: number,
  sha256: Sha256,
  macReady = false,
): MirrorBatchPlan {
  return planMirror(records, rows, { sha256, lastValueRow, macReady });
}

// ───────── IT재고 상세 사양이 보는 줄(M12) ─────────

/**
 * IT재고 O 수식(XLOOKUP 아래 줄부터, B 칸으로 찾음)이 잡는 줄 = 그 자산번호의 **맨 아래 줄**.
 * 그 줄의 지문이 앱 가장 최근 기록의 지문과 다르면 true("IT재고 상세 사양은 다른 줄을 보여 줘요" 노랑).
 * recordFp = 기록 sheet_fingerprint, 아직 없으면 recordFingerprint(…)(거울이 쓸 지문). 시트에 그 번호 줄이 없으면 false.
 */
export function sheetBottomDiffers(
  rows: readonly SheetRow[],
  fingerprints: readonly SheetRowFingerprint[],
  assetKey: string,
  recordFp: string | null,
): boolean {
  const key = overhaulAssetKey(assetKey);
  if (!key) return false;
  let bottom = 0;
  for (const r of rows) if (r.rowNumber > bottom && overhaulAssetKey(cell(r, 'B')) === key) bottom = r.rowNumber;
  if (!bottom) return false;
  const f = fingerprints.find((x) => x.rowNumber === bottom);
  return !f || f.fingerprint !== recordFp;
}
