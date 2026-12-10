import 'server-only';
/**
 * 오버홀 시트 '오버홀사양' → 앱 DB 들여오기·빈 칸 되받기(전환기 — 설계 docs/tasks/2026-12-10-spec-paste-overhaul.md M7·M8·M9, §8 A8).
 * **시트에 쓰지 않음**(앱 DB 만 — 기록은 store.ts, 원문은 store.createOverhaulRecords → rawStore).
 * 시트 모양(칸 글자·줄 번호) ↔ 앱 기록 바꾸기는 이 파일과 sheetMirror.ts 두 곳만(M16).
 *
 *  - 모르는 줄 = sheet_fingerprint 가 DB 에 없는 줄(취소한 기록의 지문도 "아는 줄" — 다시 안 들여옴).
 *  - 같은 기기·같은 날 기록이 이미 있고 원문 지문이 같으면 새로 안 만들고 지문만 이어 붙임 / 원문이 다르면 안 들여옴(rawConflicts — 확인 필요).
 *  - 값(M8): 시트에 사람이 적은 칸(C~M·P·Q)이 있으면 그 값, 빈 칸만 원문을 읽은 값. 날짜 = A 글자(못 읽거나 범위 밖이면 null = '날짜 못 읽음'),
 *    자산번호 = B(비면 원문 번호). 옛 판·못 읽는 원문도 들여옴.
 *  - 저절로(판 열 때)는 모르는 줄 OVERHAUL_IMPORT_AUTO_MAX 줄까지 · 넘으면 📥 버튼(한 번에 OVERHAUL_IMPORT_BATCH 줄, 시트 위에서부터).
 *  - 되받기(M9): 이미 아는 줄 중 최근 BACKFILL_DAYS 일 날짜 줄만 — 앱 칸이 비었고 시트 칸에 글자가 있으면 앱으로(둘 다 있으면 앱이 이김).
 * 로그 = `[overhaul-spec]` + 단계·건수·code 만.
 */
import type { Asset } from '@/lib/types';
import {
  OVERHAUL_FIELD_MAX,
  OVERHAUL_IMPORT_AUTO_MAX,
  OVERHAUL_IMPORT_BATCH,
  OVERHAUL_LOG_TAG,
  OVERHAUL_SHEET_DB_MAP,
  overhaulColIndex,
  overhaulRawCanonical,
  parseOverhaulDateText,
  type OverhaulCategory,
  type OverhaulCol,
} from './config';
import { rawAssetIdOf, rawFormatOf } from './paste';
import { parseOverhaulRaw } from './parse';
import { sheetRowFingerprint } from './mirrorPlan';
import { sha256Hex } from './rawStore';
import {
  backfillOverhaulBlanks,
  createOverhaulRecords,
  linkOverhaulFingerprint,
  overhaulDateInRange,
  overhaulRecordProblem,
  readOverhaulByIds,
  type NewOverhaulRecord,
  type OverhaulIndexRow,
  type OverhaulValueField,
  type OverhaulValues,
} from './store';
import { serialText, summarizeOverhaul } from './summary';
import type { SheetRow } from './types';

/** 되받기(M9)는 이 날수 안 날짜 줄만(사람이 작업자·케이스를 나중에 적는 기간 — 전송량 때문에 옛 줄은 안 봄) */
const BACKFILL_DAYS = 45;
/** 들여오기 묶음 크기(한 insert) */
const INSERT_CHUNK = 100;
/**
 * 원문 읽기 규칙 판(parse.ts·summary.ts 규칙을 바꾸면 올림 — 그 판을 developer A 가 정하면 그 상수로 바꿀 것).
 * 2 = 옛 판(`--- PC 정보 보고서 ---`)도 부품을 읽음(2026-12-10). 1 로 저장된 raw_format 'old' 기록은 부품을 사람이 적었거나 비어 있음. 새·호스트네임 판 결과는 1 과 같음.
 */
export const OVERHAUL_PARSE_VERSION = 2;

/** 시트 칸 ↔ 기록 값 칸(C~M·P·Q) — config OVERHAUL_SHEET_DB_MAP 에서 */
const VALUE_COLS = (Object.entries(OVERHAUL_SHEET_DB_MAP) as [OverhaulCol, string | null][]).filter(
  (e): e is [OverhaulCol, OverhaulValueField] =>
    e[1] !== null && !['overhaul_date', 'asset_id', 'raw_text'].includes(e[1]),
);

// ───────── 시트 줄 → 열쇠·지문 ─────────

export type OverhaulSheetLine = {
  rowNumber: number;
  cells: string[];
  /** A 글자(앞뒤 공백 뗌) */
  dateText: string;
  /** 'YYYY-MM-DD' 또는 null(못 읽음·범위 밖) */
  date: string | null;
  /** B(비면 원문 번호) */
  assetId: string;
  assetKey: string;
  /** 정리한 원문(N) — 서버 안에서만 */
  rawText: string;
  rawHash: string;
  fingerprint: string;
};

const cell = (cells: string[], col: OverhaulCol) => String(cells[overhaulColIndex(col)] ?? '');

/**
 * values.get 줄 → 열쇠·지문 붙인 줄. 지문은 mirrorPlan.sheetRowFingerprint **한 함수**(거울과 같은 재료 — 다르면 두 줄이 생김).
 * A~S 가 전부 빈 줄은 뺌.
 */
export function overhaulSheetLines(rows: readonly SheetRow[]): OverhaulSheetLine[] {
  const out: OverhaulSheetLine[] = [];
  for (const row of rows) {
    const f = sheetRowFingerprint(row, sha256Hex);
    if (!f) continue;
    const cells = row.cells;
    const rawText = overhaulRawCanonical(cell(cells, 'N'));
    const b = cell(cells, 'B').trim();
    const date = parseOverhaulDateText(f.dateText);
    out.push({
      rowNumber: row.rowNumber,
      cells,
      dateText: f.dateText,
      date: overhaulDateInRange(date) ? date : null,
      assetId: f.assetKey ? b || (rawText ? rawAssetIdOf(rawText) : '') : '',
      assetKey: f.assetKey,
      rawText,
      rawHash: f.rawHash,
      fingerprint: f.fingerprint,
    });
  }
  return out;
}

// ───────── 들여오기 계획(쓰기 없음) ─────────

export type OverhaulImportPlan = {
  /** 모르는 줄(지문이 DB 에 없음 — 시트 안 겹침 뺌) */
  unknown: OverhaulSheetLine[];
  /** 아는 줄 — 지문 → 기록 id */
  known: { line: OverhaulSheetLine; recordId: string }[];
  /** 시트 안에서 같은 지문이 또 나온 줄(뒤 것) */
  dupInSheet: number;
};

/** 시트 줄 ↔ DB 지문 나눔 */
export function planOverhaulImport(lines: readonly OverhaulSheetLine[], index: readonly OverhaulIndexRow[]): OverhaulImportPlan {
  const byFp = new Map<string, string>();
  for (const r of index) if (r.sheet_fingerprint) byFp.set(r.sheet_fingerprint, r.id);
  const seen = new Set<string>();
  const unknown: OverhaulSheetLine[] = [];
  const known: { line: OverhaulSheetLine; recordId: string }[] = [];
  let dupInSheet = 0;
  for (const line of lines) {
    if (seen.has(line.fingerprint)) {
      dupInSheet += 1;
      continue;
    }
    seen.add(line.fingerprint);
    const id = byFp.get(line.fingerprint);
    if (id) known.push({ line, recordId: id });
    else unknown.push(line);
  }
  return { unknown, known, dupInSheet };
}

// ───────── 줄 값(M8) ─────────

/** 원문을 읽은 값(시트 칸이 빈 곳만 씀). 품목을 알면 구분도 */
function valuesFromRaw(rawText: string, category: OverhaulCategory): { values: Partial<OverhaulValues>; unknown: string[] } {
  if (!rawText) return { values: {}, unknown: [] };
  const parsed = parseOverhaulRaw(rawText);
  const out: Partial<OverhaulValues> = { serial_raw: serialText(parsed.serialRaw) };
  if (!parsed.readable) return { values: out, unknown: [] };
  const s = summarizeOverhaul(parsed, category);
  return {
    values: {
      ...out,
      os: s.parts.os,
      cpu: s.parts.cpu,
      board: s.parts.board,
      memory: s.parts.memory,
      gpu: s.parts.gpu,
      ssd: s.parts.ssd,
      hdd: s.parts.hdd,
      spec_label: s.specLabel,
      gubun: s.gubun,
    },
    unknown: s.unknown,
  };
}

/** 시트 줄 → 새 기록(M8). 넣을 수 없으면 problem(칸 이름만) */
export function recordFromSheetLine(line: OverhaulSheetLine, stock: Asset | undefined): { record: NewOverhaulRecord; problem: string | null } {
  const category: OverhaulCategory = stock && (stock.category === '노트북' || stock.category === '데스크탑') ? stock.category : '';
  const fromRaw = valuesFromRaw(line.rawText, category);
  const values = {} as OverhaulValues;
  let fromSheetSpec = false;
  for (const [col, field] of VALUE_COLS) {
    const sheetVal = cell(line.cells, col).trim();
    if (sheetVal) {
      values[field] = sheetVal;
      if (field === 'spec_label') fromSheetSpec = true;
    } else values[field] = String(fromRaw.values[field] ?? '');
  }
  const rawFormat = rawFormatOf(line.rawText);
  const record: NewOverhaulRecord = {
    ...values,
    asset_id: line.assetId,
    asset_key: line.assetKey,
    raw_asset_id: line.rawText ? rawAssetIdOf(line.rawText, rawFormat) : '',
    overhaul_date: line.date,
    category,
    spec_unknown: fromSheetSpec ? [] : fromRaw.unknown,
    serial_check: '',
    raw_format: rawFormat,
    raw_hash: line.rawHash,
    parse_version: OVERHAUL_PARSE_VERSION,
    source: 'sheet',
    sheet_fingerprint: line.fingerprint,
    sheet_row_hint: line.rowNumber >= 2 ? line.rowNumber : null,
    mirror_state: 'done', // 이미 시트에 있는 줄(거울이 따로 붙이지 않음 — 칸 채우기도 앱이 쓴 값이 없어 안 함)
    mirror_written: {},
    mirrored_at: null,
    created_by: '',
  };
  let problem = overhaulRecordProblem(record);
  if (!problem && line.rawText.length > OVERHAUL_FIELD_MAX.raw_text) problem = '원문이 너무 길어요';
  return { record, problem };
}

// ───────── 들여오기 실행 ─────────

export type OverhaulImportRun = {
  /** 새로 만든 기록 */
  imported: number;
  /** 같은 기기·같은 날·같은 원문 기록에 지문만 이어 붙임 */
  linked: number;
  /** 같은 기기·같은 날 다른 원문(안 들여옴 — 확인 필요) */
  rawConflicts: number;
  /** 값 문제·저장 실패(그 줄만) */
  failed: number;
  /** 이번에 안 한 모르는 줄(다음 📥) */
  remaining: number;
};

/**
 * 모르는 줄 들여오기 — 시트 위에서부터 limit 줄. stock = 같은 요청에서 읽은 IT재고(품목만 봄 — 없으면 '').
 * 같은 기기·같은 날 판단은 DB 지금 값(index) + 이번에 만든 것까지.
 */
export async function importOverhaulLines(
  plan: OverhaulImportPlan,
  index: readonly OverhaulIndexRow[],
  stockByKey: ReadonlyMap<string, Asset>,
  limit: number,
): Promise<OverhaulImportRun> {
  const take = plan.unknown.slice(0, Math.max(0, Math.min(limit, OVERHAUL_IMPORT_BATCH)));
  const run: OverhaulImportRun = { imported: 0, linked: 0, rawConflicts: 0, failed: 0, remaining: plan.unknown.length - take.length };
  if (!take.length) return run;

  // 같은 기기·같은 날 취소 안 된 기록(열쇠|날짜 → 기록)
  const active = new Map<string, OverhaulIndexRow>();
  for (const r of index) if (!r.voided_at && r.asset_key && r.overhaul_date) active.set(`${r.asset_key}|${r.overhaul_date}`, r);

  const creates: { line: OverhaulSheetLine; record: NewOverhaulRecord; rawText: string }[] = [];
  const planned = new Map<string, OverhaulSheetLine>(); // 이번에 만들 같은 기기·같은 날
  for (const line of take) {
    const dayKey = line.assetKey && line.date ? `${line.assetKey}|${line.date}` : '';
    if (dayKey) {
      const ex = active.get(dayKey);
      if (ex) {
        if (ex.raw_hash === line.rawHash) {
          // 이미 다른 시트 줄(날짜 글자만 다른 같은 측정)에 이어진 기록 — 겹친 줄로 보고 넘어감
          if (ex.sheet_fingerprint) continue;
          const res = await linkOverhaulFingerprint(ex.id, line.fingerprint, line.rowNumber);
          if (res === 'linked') {
            run.linked += 1;
            ex.sheet_fingerprint = line.fingerprint;
          } else if (res === 'taken') run.failed += 1;
          continue;
        }
        run.rawConflicts += 1;
        continue;
      }
      const prev = planned.get(dayKey);
      if (prev) {
        if (prev.rawHash !== line.rawHash) run.rawConflicts += 1;
        continue; // 같은 원문이면 겹친 줄
      }
    }
    const { record, problem } = recordFromSheetLine(line, line.assetKey ? stockByKey.get(line.assetKey) : undefined);
    if (problem) {
      run.failed += 1;
      continue;
    }
    if (dayKey) planned.set(dayKey, line);
    creates.push({ line, record, rawText: line.rawText });
  }

  for (let i = 0; i < creates.length; i += INSERT_CHUNK) {
    const part = creates.slice(i, i + INSERT_CHUNK);
    const outcomes = await createOverhaulRecords(
      part.map((c) => ({ record: c.record, rawText: c.rawText })),
      { batch: true },
    );
    outcomes.forEach((o) => {
      if (o.kind === 'inserted') run.imported += 1;
      else if (o.kind === 'duplicate' && o.index === 'asset_day') run.rawConflicts += 1; // 그 사이 앱에서 같은 날 기록이 생김
      else if (o.kind !== 'duplicate') run.failed += 1; // sheet_fp 겹침 = 그 사이 다른 실행이 같은 줄을 들여옴(셈 안 함)
    });
  }
  if (run.imported || run.linked || run.failed || run.rawConflicts) {
    console.info(`${OVERHAUL_LOG_TAG} import`, `new=${run.imported}`, `linked=${run.linked}`, `conflict=${run.rawConflicts}`, `failed=${run.failed}`, `left=${run.remaining}`);
  }
  return run;
}

/** 저절로 들여올지(M7 — 모르는 줄이 OVERHAUL_IMPORT_AUTO_MAX 이하) */
export function shouldAutoImport(plan: OverhaulImportPlan): boolean {
  return plan.unknown.length > 0 && plan.unknown.length <= OVERHAUL_IMPORT_AUTO_MAX;
}

// ───────── 되받기(M9) ─────────

function kstYmdDaysAgo(days: number, nowMs = Date.now()): string {
  return new Date(nowMs + 9 * 3_600_000 - days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * 이미 아는 최근 줄(BACKFILL_DAYS) — 앱 칸이 비었고 시트 칸에 글자가 있으면 앱으로(앱 값이 있으면 안 바꿈).
 * 돌려줌: 채운 기록 수 · 시트와 앱이 다른 기록 id(표시용 — 자동 고침 없음).
 */
export async function backfillFromSheet(plan: OverhaulImportPlan): Promise<{ filled: number; differs: string[] }> {
  const since = kstYmdDaysAgo(BACKFILL_DAYS);
  const recent = plan.known.filter((k) => k.line.date && k.line.date >= since);
  if (!recent.length) return { filled: 0, differs: [] };
  const rows = await readOverhaulByIds(recent.map((k) => k.recordId));
  const byId = new Map(rows.map((r) => [r.id, r]));
  let filled = 0;
  const differs: string[] = [];
  for (const k of recent) {
    const row = byId.get(k.recordId);
    if (!row || row.voided_at) continue;
    const patch: Partial<OverhaulValues> = {};
    let differ = false;
    for (const [col, field] of VALUE_COLS) {
      const sheetVal = cell(k.line.cells, col).trim();
      if (!sheetVal) continue;
      const appVal = String(row[field] ?? '');
      if (!appVal) patch[field] = sheetVal;
      else if (appVal.trim() !== sheetVal) differ = true;
    }
    if (differ) differs.push(row.id);
    if (Object.keys(patch).length && (await backfillOverhaulBlanks(row, patch))) filled += 1;
  }
  if (filled) console.info(`${OVERHAUL_LOG_TAG} backfill`, filled);
  return { filled, differs };
}
