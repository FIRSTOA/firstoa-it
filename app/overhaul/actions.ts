'use server';

/**
 * 오버홀 사양 화면 액션(설계 docs/tasks/2026-12-10-spec-paste-overhaul.md §3-3 — 화면은 lib/overhaulSpec/types.ts 의 "액션 입출력" 타입만 봄).
 * async 함수만 export('use server'). revalidatePath 없음(돌려준 값으로 화면이 갱신 — CLAUDE.md 속도 절).
 * 로그인 전이라 누구나 부를 수 있음 → 같은 사이트 요청만(isSameSiteRequest) + 화면 값을 믿지 않음:
 *   [저장]은 원문을 서버가 다시 나누고·다시 읽고(M3·M4), IT재고·판정·위치 검사도 서버가 다시.
 * 요청당 읽기: 오버홀 시트 values.get 1번(거울 쓰기 직전 확인 1번 더) + IT재고 listAllAssets 1번 + Supabase(필요한 칸만).
 * 원문은 응답·로그에 없음(M15) — 미리보기 응답도 읽은 결과만, 화면이 붙인 글을 들고 있다가 [저장] 때 다시 보냄.
 * 스위치(config): 거울 OVERHAUL_SHEET_MIRROR·IT재고 OVERHAUL_STOCK_WRITE 가 꺼져 있으면 시트·IT재고 쓰기 호출 0(sheetMirror·apply 가 확인).
 * 로그인 붙일 때 같이 막을 곳: 이 파일 전부 · /overhaul(V22).
 */
import { headers } from 'next/headers';
import type { Asset } from '@/lib/types';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { isSameSiteRequest, parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import { applyOverhaulStock, type OverhaulStockTask } from '@/lib/overhaulSpec/apply';
import {
  OVERHAUL_FIELD_MAX,
  OVERHAUL_IMPORT_AUTO_MAX,
  OVERHAUL_IMPORT_BATCH,
  OVERHAUL_LOG_TAG,
  OVERHAUL_MIN_REMAINING_MS,
  OVERHAUL_PASTE_DATE_PAST_DAYS,
  OVERHAUL_SHELF_HINT_COUNT,
  OVERHAUL_STOCK_MAX_DEVICES,
  overhaulAssetKey,
  overhaulSheetSwitches,
  type OverhaulCategory,
} from '@/lib/overhaulSpec/config';
import { addDays, existingSameDay, isOverhaulPc, judgeDevice, kstTodayOf, locationStatusOf, shelfHints } from '@/lib/overhaulSpec/judge';
import { macAddressText, parseOverhaulRaw } from '@/lib/overhaulSpec/parse';
import { duplicateFlags, splitOverhaulPaste } from '@/lib/overhaulSpec/paste';
import { recordFingerprint, sheetBottomDiffers } from '@/lib/overhaulSpec/mirrorPlan';
import { overhaulRawHash, sha256Hex } from '@/lib/overhaulSpec/rawStore';
import { runOverhaulMirror, type OverhaulMirrorRun } from '@/lib/overhaulSpec/sheetMirror';
import {
  backfillFromSheet,
  importOverhaulLines,
  OVERHAUL_PARSE_VERSION,
  overhaulSheetLines,
  planOverhaulImport,
  shouldAutoImport,
  type OverhaulSheetLine,
} from '@/lib/overhaulSpec/sheetSource';
import {
  findOverhaulDevice,
  readOverhaulInventory,
  readOverhaulMovements,
  readOverhaulSheet,
  readOverhaulWithdrawalUnits,
  type OverhaulInventory,
} from '@/lib/overhaulSpec/source';
import {
  countOverhaulMirrorPending,
  createOverhaulRecords,
  isOverhaulStoreError,
  OVERHAUL_MISSING_TABLE_MESSAGE,
  readOverhaulActiveByKeys,
  readOverhaulIndex,
  readOverhaulLatestByKeys,
  readOverhaulRecent,
  readOverhaulWorkMinutes,
  replaceOverhaulRecord,
  setOverhaulWorkMinutes,
  voidOverhaulRecordRow,
  type NewOverhaulRecord,
  type OverhaulSpecRow,
} from '@/lib/overhaulSpec/store';
import { parseWorkTime, workTimeText } from '@/lib/overhaulSpec/workTime';
import { applySlotEdits, cleanPartText, emptyParts, OVERHAUL_PART_FIELDS, serialText, summarizeOverhaul, summaryFromSlots } from '@/lib/overhaulSpec/summary';
import type {
  DeviceJudgement,
  JudgeMovement,
  JudgeRecord,
  JudgeWithdrawalUnit,
  MirrorResult,
  OverhaulAssetMac,
  OverhaulBoardResult,
  OverhaulDeviceFind,
  OverhaulDeviceView,
  OverhaulExisting,
  OverhaulImportResult,
  OverhaulParts,
  OverhaulPlaceInput,
  OverhaulPlaceResult,
  OverhaulPreviewInput,
  OverhaulPreviewResult,
  OverhaulRecordView,
  OverhaulRetryMirrorInput,
  OverhaulRetryMirrorResult,
  OverhaulSaveEdit,
  OverhaulSaveInput,
  OverhaulSaveResult,
  OverhaulSaveRow,
  OverhaulSheetStatus,
  OverhaulSlots,
  OverhaulStockView,
  OverhaulSummary,
  OverhaulVoidInput,
  OverhaulVoidResult,
  OverhaulWorkTimeInput,
  OverhaulWorkTimeResult,
  PasteBlock,
  PasteBlockView,
  StockResult,
} from '@/lib/overhaulSpec/types';
import { requireUser } from '@/lib/auth/session';

/** page maxDuration(300초)과 맞춤 — 남은 시간이 OVERHAUL_MIN_REMAINING_MS 미만이면 IT재고 쓰기를 멈춤 */
const FUNCTION_MAX_MS = 300_000;
/** 판의 "최근 기록"·확인 필요(임대중인데 오버홀 끝) 후보 날수 */
const RECENT_DAYS = 60;
const RECENT_LIMIT = 100;
/** 판 대상에서 빼는 지금 상태(재고 밖) — 단 최근 기록 기기는 확인 필요(임대중인데 오버홀 끝)를 보려고 따로 넣음 */
const OUT_OF_STOCK = new Set(['임대중', '판매', '폐기']);

/** 표 없음(SQL 전) — 화면 "SQL 먼저" 띠 */
type MissingTable = { ok: false; error: string; missingTable: true };
type Fail = { ok: false; error: string };

const fail = (error: string): Fail => ({ ok: false, error });

async function guard(): Promise<string | null> {
  const h = await headers();
  return isSameSiteRequest(h) ? null : '이 앱 화면에서만 할 수 있어요.';
}

/** 예외 → 화면 문구(값 없음). 표 없음은 missingTable */
function failFrom(err: unknown, step: string): Fail | MissingTable {
  if (isOverhaulStoreError(err)) {
    if (err.missingTable) return { ok: false, error: err.message, missingTable: true };
    return { ok: false, error: err.message };
  }
  const e = err as { code?: unknown; name?: unknown } | null;
  console.error(`${OVERHAUL_LOG_TAG} ${step} 실패`, String(e?.code ?? e?.name ?? 'unknown'));
  // source.ts 의 읽기 실패는 쉬운 말(값 없음)을 담음 — 그 밖은 일반 문구
  if (err instanceof Error && typeof (err as { code?: unknown }).code === 'string' && /못 읽었어요/.test(err.message)) return { ok: false, error: err.message };
  return { ok: false, error: '처리하지 못했어요 — 잠시 뒤 다시 해 주세요.' };
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

/** 오버홀 날짜(M2) — 한국 날짜 30일 전~오늘 */
function checkDate(v: unknown, today: string): { ok: true; date: string } | { ok: false; error: string } {
  const d = typeof v === 'string' ? v.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return { ok: false, error: '오버홀 날짜를 골라 주세요.' };
  if (d > today) return { ok: false, error: '오버홀 날짜가 오늘보다 뒤예요.' };
  if (d < addDays(today, -OVERHAUL_PASTE_DATE_PAST_DAYS)) return { ok: false, error: `오버홀 날짜는 ${OVERHAUL_PASTE_DATE_PAST_DAYS}일 전까지만 골라요.` };
  return { ok: true, date: d };
}

// ───────── 판정 재료 ─────────

type JudgeCtx = {
  inv: OverhaulInventory;
  withdrawals: JudgeWithdrawalUnit[];
  movements: Map<string, JudgeMovement[]>;
  today: string;
};

/** 반출 보고 + 그 기기들의 자산 이력(후보 번호만) */
async function loadJudgeCtx(inv: OverhaulInventory, stocks: readonly Asset[], today: string): Promise<JudgeCtx> {
  const [withdrawals, movements] = await Promise.all([
    readOverhaulWithdrawalUnits(),
    readOverhaulMovements(stocks.map((a) => a.assetId)),
  ]);
  return { inv, withdrawals, movements, today };
}

function judge(ctx: JudgeCtx, record: JudgeRecord, stock: Asset | undefined): DeviceJudgement {
  return judgeDevice({
    record,
    stock: stock ?? null,
    withdrawals: ctx.withdrawals,
    movements: stock ? ctx.movements.get(overhaulAssetKey(stock.assetId)) ?? [] : [],
    today: ctx.today,
  });
}

function stockView(a: Asset | undefined): OverhaulStockView | undefined {
  if (!a || !isOverhaulPc(a.category)) return undefined;
  return { category: a.category, model: a.model, gubun: a.gubunCode, location: a.location, specLabel: a.specLabel };
}

const judgeRecordOf = (r: OverhaulSpecRow): JudgeRecord => ({
  overhaulDate: r.overhaul_date,
  serialRaw: r.serial_raw,
  specLabel: r.spec_label,
  assetId: r.asset_id,
  rawAssetId: r.raw_asset_id,
});

// ───────── 붙여넣기 조각 준비(미리보기·저장 공용 — 서버가 다시 나누고 다시 읽음) ─────────

type Prepared = {
  block: PasteBlock;
  assetId: string;
  assetKey: string;
  find: OverhaulDeviceFind;
  stock?: Asset;
  category: OverhaulCategory;
  parts: OverhaulParts;
  summary: OverhaulSummary;
  serialRaw: string;
  /** MAC 주소 한 칸 글자(원문 `[MAC 주소]` 토막 — 2026-12-12). 없으면 '' */
  macAddress: string;
  power: string;
  caseName: string;
  /** 소요시간(분) — null = 안 적음 */
  workMinutes: number | null;
  /** 소요시간 글을 못 읽음(그 기기는 저장 안 함) */
  workTimeError: string;
  rawHash: string;
  problem: PasteBlockView['problem'];
  slotErrors: string[];
};

function prepareBlock(block: PasteBlock, inv: OverhaulInventory, edit: OverhaulSaveEdit | undefined): Prepared {
  const parsed = block.format === 'headless' ? null : parseOverhaulRaw(block.text);
  const editedId = edit && typeof edit.assetId === 'string' ? str(edit.assetId, OVERHAUL_FIELD_MAX.asset_id + 1) : undefined;
  const assetId = (editedId ?? block.rawAssetId).normalize('NFKC').trim();
  const assetKey = overhaulAssetKey(assetId);
  const found = assetKey ? findOverhaulDevice(inv, assetId) : { find: 'not_found' as const };
  const stock = found.find === 'found' ? found.asset : undefined;
  const category: OverhaulCategory = stock && isOverhaulPc(stock.category) ? stock.category : '';

  // 부품: 읽은 값 위에 사람이 고친 칸(✎)만
  const base = parsed ? summarizeOverhaul(parsed, category) : null;
  const parts: OverhaulParts = base ? { ...base.parts } : emptyParts();
  let partsEdited = false;
  if (edit?.parts && typeof edit.parts === 'object') {
    for (const f of OVERHAUL_PART_FIELDS) {
      const v = (edit.parts as Record<string, unknown>)[f.key];
      if (typeof v === 'string') {
        parts[f.key] = cleanPartText(f.key, v);
        if (parts[f.key]) partsEdited = true;
      }
    }
  }
  const baseSlots: OverhaulSlots = base ? base.slots : ['?', '?', '?', '?', '?', '?'];
  const edited = Array.isArray(edit?.slots) ? edit.slots.slice(0, 6).map((s) => (typeof s === 'string' ? s : undefined)) : undefined;
  const { slots, errors } = applySlotEdits(baseSlots, edited);
  const summary = summaryFromSlots(parts, slots, category);

  const wt = parseWorkTime(edit?.workTime);

  let problem: PasteBlockView['problem'] = '';
  if (block.format === 'headless') problem = 'headless';
  else if (block.tooLong) problem = 'too_long';
  else if (!assetKey || assetId.length > OVERHAUL_FIELD_MAX.asset_id) problem = 'no_asset_id';
  else if (parsed && !parsed.readable && !partsEdited) problem = 'unreadable';

  return {
    block,
    assetId,
    assetKey,
    find: found.find,
    stock,
    category,
    parts,
    summary,
    serialRaw: parsed ? serialText(parsed.serialRaw) : '',
    // MAC 은 부품을 못 읽는 판에서도 읽음(parse.ts). macAddressText 가 이미 200자 안이지만 서버에서 한 번 더 자름
    macAddress: parsed ? macAddressText(parsed.nics).slice(0, OVERHAUL_FIELD_MAX.mac_address) : '',
    power: cleanPartText('power', str(edit?.power, OVERHAUL_FIELD_MAX.power + 10)),
    caseName: cleanPartText('case_name', str(edit?.caseName, OVERHAUL_FIELD_MAX.case_name + 10)),
    workMinutes: wt.ok ? wt.minutes : null,
    workTimeError: wt.ok ? '' : wt.error,
    rawHash: overhaulRawHash(block.text),
    problem,
    slotErrors: errors,
  };
}

/** 같은 기기·같은 날 기록(취소 안 된 것) — 표가 없으면 null(미리보기는 됨) */
async function readSameDay(keys: string[], date: string): Promise<Map<string, OverhaulSpecRow[]> | null> {
  try {
    const rows = await readOverhaulActiveByKeys(keys);
    const m = new Map<string, OverhaulSpecRow[]>();
    for (const r of rows) {
      if (r.overhaul_date !== date) continue;
      const list = m.get(r.asset_key) ?? [];
      list.push(r);
      m.set(r.asset_key, list);
    }
    return m;
  } catch (err) {
    if (isOverhaulStoreError(err) && err.missingTable) return null;
    throw err;
  }
}

// ───────── ① 미리보기 ─────────

/** 붙여넣기 미리보기 — 쓰기 0. 원문은 응답에 없음. 표가 없으면 missingTable(미리보기는 같이 돌려줌 — existing 은 'none') */
export async function previewOverhaulPaste(
  input: OverhaulPreviewInput,
): Promise<OverhaulPreviewResult | (Extract<OverhaulPreviewResult, { ok: true }> & { missingTable?: true; error?: string })> {
  await requireUser();
  const g = await guard();
  if (g) return fail(g);
  try {
    const today = kstTodayOf(Date.now());
    const d = checkDate(input?.date, today);
    if (!d.ok) return fail(d.error);
    const split = splitOverhaulPaste(typeof input?.text === 'string' ? input.text : '');
    if (!split.ok) return fail(split.message);

    const inv = await readOverhaulInventory();
    const prepared = split.blocks.map((b) => prepareBlock(b, inv, undefined));
    const dup = duplicateFlags(prepared.map((p) => (p.problem === 'headless' ? '' : p.assetId)));
    const ctx = await loadJudgeCtx(inv, prepared.flatMap((p) => (p.stock ? [p.stock] : [])), today);
    const same = isSupabaseConfigured() ? await readSameDay(prepared.map((p) => p.assetKey), d.date) : null;

    const blocks: PasteBlockView[] = prepared.map((p, i) => {
      const j = judge(ctx, { overhaulDate: d.date, serialRaw: p.serialRaw, specLabel: p.summary.specLabel, assetId: p.assetId, rawAssetId: p.block.rawAssetId }, p.stock);
      const existing: OverhaulExisting = same && p.assetKey ? existingSameDay((same.get(p.assetKey) ?? []).map((r) => ({ rawHash: r.raw_hash })), p.rawHash) : 'none';
      return {
        index: p.block.index,
        format: p.block.format,
        assetId: p.assetId,
        parts: p.parts,
        slots: p.summary.slots,
        unknown: p.summary.unknown,
        gubun: p.summary.gubun,
        serialRaw: p.serialRaw,
        macAddress: p.macAddress,
        device: p.find,
        stock: stockView(p.stock),
        serial: j.serial,
        existing,
        duplicateInPaste: dup[i],
        verdict: j.verdict,
        base: j.base,
        reshipped: j.reshipped,
        specDiffers: j.specDiffers,
        specToStockDefault: j.specToStockDefault,
        place: j.placeCheck,
        shelfHints: j.placeCheck.place && p.stock ? shelfHints(inv.assets, p.stock.category, p.stock.gubunCode, OVERHAUL_SHELF_HINT_COUNT) : [],
        problem: p.problem,
      };
    });
    const ok = { ok: true as const, blocks, inventoryFailed: inv.failedTabs };
    if (same === null && isSupabaseConfigured()) {
      return { ...ok, missingTable: true as const, error: OVERHAUL_MISSING_TABLE_MESSAGE };
    }
    return ok;
  } catch (err) {
    return failFrom(err, 'preview');
  }
}

// ───────── ② 저장 ─────────

function newRecordOf(p: Prepared, date: string, worker: string, j: DeviceJudgement, mirrorOn: boolean): NewOverhaulRecord {
  return {
    asset_id: p.assetId,
    asset_key: p.assetKey,
    raw_asset_id: p.block.rawAssetId,
    overhaul_date: date,
    category: p.category,
    gubun: p.summary.gubun,
    os: p.parts.os,
    cpu: p.parts.cpu,
    board: p.parts.board,
    memory: p.parts.memory,
    gpu: p.parts.gpu,
    ssd: p.parts.ssd,
    hdd: p.parts.hdd,
    power: p.power,
    case_name: p.caseName,
    worker,
    spec_label: p.summary.specLabel,
    spec_unknown: p.summary.unknown,
    serial_raw: p.serialRaw,
    mac_address: p.macAddress,
    serial_check: j.serial.state,
    raw_format: p.block.format === 'headless' ? 'other' : p.block.format,
    raw_hash: p.rawHash,
    parse_version: OVERHAUL_PARSE_VERSION,
    source: 'app',
    sheet_fingerprint: null,
    sheet_row_hint: null,
    mirror_state: mirrorOn ? 'pending' : 'off', // M14 — 꺼진 동안 만든 기록은 off(나중에 켜도 안 붙임)
    mirror_written: {},
    mirrored_at: null,
    created_by: worker,
  };
}

const WORK_TIME_NO_COLUMN_TEXT = '소요시간은 아직 못 적어요 — SQL(오버홀 블록 B)을 먼저 실행해야 해요.';

/** [저장] 결과 중 저장된(새로·바꿈·이미 있음) 기기에 소요시간을 적음. 빈 칸은 안 건드림(이미 적힌 값 그대로) */
async function writeSaveWorkTimes(results: OverhaulSaveRow[], minutesByIndex: Map<number, number | null>): Promise<void> {
  let noColumn = false;
  for (const r of results) {
    const minutes = minutesByIndex.get(r.index) ?? null;
    if (minutes === null || !r.recordId || (r.saved !== 'new' && r.saved !== 'updated' && r.saved !== 'already')) continue;
    if (noColumn) {
      r.workTime = { state: 'no_column', text: WORK_TIME_NO_COLUMN_TEXT };
      continue;
    }
    try {
      const res = await setOverhaulWorkMinutes(r.recordId, minutes);
      if (res.kind === 'ok') r.workTime = { state: 'written', text: `소요시간 ${workTimeText(minutes)}` };
      else if (res.kind === 'no_column') {
        noColumn = true;
        r.workTime = { state: 'no_column', text: WORK_TIME_NO_COLUMN_TEXT };
      } else r.workTime = { state: 'failed', text: '소요시간은 못 적었어요 — 아래 최근 기록에서 다시 적어 주세요.' };
    } catch {
      r.workTime = { state: 'failed', text: '소요시간은 못 적었어요 — 아래 최근 기록에서 다시 적어 주세요.' };
    }
  }
}

/**
 * [저장] — 서버가 원문을 다시 나누고 다시 읽음(M3·M4) → 앱 DB(insert, 23505 = 이미 있음) → (거울 켬) 시트 → (IT재고 켬·☑) B.
 * 결과 = 조각마다 new·updated·already·skipped·failed + 거울·IT재고 결과.
 */
export async function saveOverhaulPaste(input: OverhaulSaveInput): Promise<OverhaulSaveResult | MissingTable> {
  await requireUser();
  const startedAt = Date.now();
  const g = await guard();
  if (g) return fail(g);
  try {
    if (!isSupabaseConfigured()) return fail('Supabase 설정이 없어 저장할 수 없어요 — 관리자에게 알려 주세요.');
    const today = kstTodayOf(startedAt);
    const d = checkDate(input?.date, today);
    if (!d.ok) return fail(d.error);
    const worker = str(input?.worker, OVERHAUL_FIELD_MAX.worker + 1);
    if (!worker) return fail('작업자 이름을 적어 주세요.');
    if (worker.length > OVERHAUL_FIELD_MAX.worker) return fail(`작업자 이름은 ${OVERHAUL_FIELD_MAX.worker}자까지예요.`);
    const split = splitOverhaulPaste(typeof input?.text === 'string' ? input.text : '');
    if (!split.ok) return fail(split.message);

    const edits = new Map<number, OverhaulSaveEdit>();
    for (const e of Array.isArray(input?.edits) ? input.edits.slice(0, 200) : []) {
      if (e && Number.isInteger(e.index)) edits.set(e.index, e);
    }
    const skip = new Set((Array.isArray(input?.skip) ? input.skip : []).filter((n) => Number.isInteger(n)));

    const inv = await readOverhaulInventory();
    const prepared = split.blocks.map((b) => prepareBlock(b, inv, edits.get(b.index)));
    const dup = duplicateFlags(prepared.map((p) => (p.problem === 'headless' || skip.has(p.block.index) ? '' : p.assetId)));
    const ctx = await loadJudgeCtx(inv, prepared.flatMap((p) => (p.stock ? [p.stock] : [])), today);
    const same = await readSameDay(prepared.map((p) => p.assetKey), d.date);
    if (same === null) {
      return { ok: false, error: OVERHAUL_MISSING_TABLE_MESSAGE, missingTable: true };
    }
    const mirrorOn = overhaulSheetSwitches().mirror;

    const results: OverhaulSaveRow[] = [];
    const savedIds: string[] = [];
    /** 거울 'off' 기록(거울이 꺼져 있을 때 만든 것 — M14, 나중에 켜도 안 붙임) */
    const offIds = new Set<string>();
    /** IT재고에 쓸 기기 — spec = ☑ 사양도 바꾸기 · location = 사람이 적은 선반(빈 칸이면 위치 안 씀) */
    const stockWanted: { index: number; recordId: string; p: Prepared; spec: boolean; location: string }[] = [];
    for (let i = 0; i < prepared.length; i++) {
      const p = prepared[i];
      const idx = p.block.index;
      const edit = edits.get(idx);
      if (skip.has(idx)) {
        results.push({ index: idx, saved: 'skipped', reason: '저장 안 함으로 골랐어요.' });
        continue;
      }
      if (p.problem === 'headless') {
        results.push({ index: idx, saved: 'skipped', reason: '머리말([자산번호] 등) 앞 글이라 저장하지 않아요.' });
        continue;
      }
      if (p.problem === 'too_long') {
        results.push({ index: idx, saved: 'failed', reason: `원문이 ${OVERHAUL_FIELD_MAX.raw_text.toLocaleString()}자를 넘어요.` });
        continue;
      }
      if (p.problem === 'no_asset_id') {
        results.push({
          index: idx,
          saved: 'failed',
          reason: p.assetId.length > OVERHAUL_FIELD_MAX.asset_id ? `자산번호가 너무 길어요(${OVERHAUL_FIELD_MAX.asset_id}자까지).` : '자산번호를 적어 주세요.',
        });
        continue;
      }
      if (p.problem === 'unreadable') {
        results.push({ index: idx, saved: 'failed', reason: '원문에서 부품을 못 읽었어요 — ✎ 고치기로 부품 칸을 직접 적어 주세요.' });
        continue;
      }
      if (p.slotErrors.length) {
        results.push({ index: idx, saved: 'failed', reason: p.slotErrors[0] });
        continue;
      }
      if (p.workTimeError) {
        results.push({ index: idx, saved: 'failed', reason: `소요시간 — ${p.workTimeError}` });
        continue;
      }
      if (dup[i]) {
        results.push({ index: idx, saved: 'skipped', reason: '같은 자산번호가 한 번에 두 번 붙었어요 — 뒤 것은 저장하지 않아요.' });
        continue;
      }
      const j = judge(ctx, { overhaulDate: d.date, serialRaw: p.serialRaw, specLabel: p.summary.specLabel, assetId: p.assetId, rawAssetId: p.block.rawAssetId }, p.stock);
      const sameDay = same.get(p.assetKey) ?? [];
      const sameRaw = sameDay.find((r) => r.raw_hash !== '' && r.raw_hash === p.rawHash);
      const wantSpec = edit?.specToStock === true;
      // 위치는 필수가 아님 — 적었을 때만 IT재고 J 를 씀(서버가 checkPlaceLocation·판정을 다시 봄)
      const wantLocation = str(edit?.location, OVERHAUL_FIELD_MAX.placed_location + 1);
      const wantStock = wantSpec || wantLocation !== '';
      const stockOf = (recordId: string) => ({ index: idx, recordId, p, spec: wantSpec, location: wantLocation });
      if (sameRaw) {
        results.push({ index: idx, saved: 'already', recordId: sameRaw.id, reason: '같은 원문이 이미 저장돼 있어요.' });
        if (wantStock) stockWanted.push(stockOf(sameRaw.id));
        continue;
      }
      if (sameDay.length) {
        if (edit?.replaceSameDay !== true) {
          results.push({ index: idx, saved: 'skipped', reason: '오늘 이 기기 기록이 이미 있어요(다른 원문) — ☑ 나중 것으로 바꾸기를 고르면 바꿔요.' });
          continue;
        }
        const cur = sameDay[0];
        const rec = newRecordOf(p, d.date, worker, j, mirrorOn);
        const res = await replaceOverhaulRecord(
          cur,
          {
            asset_id: rec.asset_id,
            raw_asset_id: rec.raw_asset_id,
            category: rec.category,
            gubun: rec.gubun,
            os: rec.os,
            cpu: rec.cpu,
            board: rec.board,
            memory: rec.memory,
            gpu: rec.gpu,
            ssd: rec.ssd,
            hdd: rec.hdd,
            power: rec.power,
            case_name: rec.case_name,
            worker: rec.worker,
            spec_label: rec.spec_label,
            spec_unknown: rec.spec_unknown,
            serial_raw: rec.serial_raw,
            mac_address: rec.mac_address,
            serial_check: rec.serial_check,
            raw_format: rec.raw_format,
            raw_hash: rec.raw_hash,
            parse_version: rec.parse_version,
            // 거울: 이미 off 면 그대로, 아니면 다시 맞춤(M11 — 이어진 줄은 칸 채우기만, 원문 N 은 안 씀)
            mirror_state: cur.mirror_state === 'off' ? 'off' : 'pending',
            created_by: worker,
          },
          p.block.text,
        );
        if (res.kind === 'updated') {
          results.push({ index: idx, saved: 'updated', recordId: cur.id });
          savedIds.push(cur.id);
          if (cur.mirror_state === 'off') offIds.add(cur.id);
          if (wantStock) stockWanted.push(stockOf(cur.id));
        } else if (res.kind === 'conflict') {
          results.push({ index: idx, saved: 'failed', reason: '그 사이 다른 곳에서 이 기록이 바뀌었어요 — 다시 읽기 후 해 주세요.' });
        } else if (res.kind === 'invalid') {
          results.push({ index: idx, saved: 'failed', reason: res.problem });
        } else {
          results.push({ index: idx, saved: 'failed', reason: '원문을 저장하지 못했어요 — 잠시 뒤 다시 해 주세요.' });
        }
        continue;
      }
      const [out] = await createOverhaulRecords([{ record: newRecordOf(p, d.date, worker, j, mirrorOn), rawText: p.block.text }]);
      if (out.kind === 'inserted') {
        results.push({ index: idx, saved: 'new', recordId: out.id });
        savedIds.push(out.id);
        if (!mirrorOn) offIds.add(out.id);
        if (wantStock) stockWanted.push(stockOf(out.id));
      } else if (out.kind === 'duplicate' && out.index === 'asset_day') {
        // 그 사이 같은 기기·같은 날 기록이 생김(다른 창) — 같은 원문인지 다시 봄
        const again = (await readSameDay([p.assetKey], d.date))?.get(p.assetKey) ?? [];
        const hit = again.find((r) => r.raw_hash === p.rawHash);
        if (hit) results.push({ index: idx, saved: 'already', recordId: hit.id, reason: '같은 원문이 이미 저장돼 있어요.' });
        else results.push({ index: idx, saved: 'skipped', reason: '그 사이 이 기기 오늘 기록이 다른 원문으로 저장됐어요 — 다시 읽기 후 ☑ 나중 것으로 바꾸기.' });
      } else if (out.kind === 'invalid') {
        results.push({ index: idx, saved: 'failed', reason: out.problem ?? `저장할 수 없는 값이 있어요(${out.code}).` });
      } else {
        results.push({ index: idx, saved: 'failed', reason: '저장하지 못했어요 — 잠시 뒤 다시 해 주세요.' });
      }
    }

    // 소요시간(적은 기기만 — 거울·IT재고 전에, 앱 DB 만). 칸이 없으면(SQL 블록 B 전) 나머지도 안 부름
    await writeSaveWorkTimes(results, new Map(prepared.map((p) => [p.block.index, p.workMinutes])));

    // 시트 거울(스위치·환경값이 꺼져 있으면 시트 호출 0)
    if (savedIds.length) {
      let mirror: OverhaulMirrorRun | null = null;
      try {
        mirror = await runOverhaulMirror({ ids: savedIds });
      } catch (err) {
        const e = err as { code?: unknown } | null;
        console.warn(`${OVERHAUL_LOG_TAG} save mirror 실패`, String(e?.code ?? 'unknown'));
      }
      for (const r of results) {
        if (!r.recordId || (r.saved !== 'new' && r.saved !== 'updated')) continue;
        if (offIds.has(r.recordId) && mirror?.state !== 'off') {
          r.mirror = { state: 'off', text: '시트 거울이 꺼져 있을 때 만든 기록이라 오버홀 시트에는 안 적어요.' };
          continue;
        }
        r.mirror =
          mirror?.byId.get(r.recordId) ??
          (mirror?.state === 'off'
            ? { state: 'off', text: mirror.message }
            : ({ state: 'pending', text: mirror?.message || '오버홀 시트에는 아직 못 적었어요 — 🔁 다시 적기를 눌러 주세요.' } satisfies MirrorResult));
      }
    }

    // IT재고 B(☑ 한 것만)·J(위치를 적은 것만) — 그 기기 가장 최근 기록일 때만, 서버가 판정을 다시
    if (stockWanted.length) {
      const latest = await readOverhaulLatestByKeys(stockWanted.map((w) => w.p.assetKey));
      const tasks: OverhaulStockTask[] = [];
      for (const w of stockWanted) {
        const res = results.find((r) => r.index === w.index);
        const rec = latest.get(w.p.assetKey);
        if (!res) continue;
        if (!rec || rec.id !== w.recordId) {
          const skipped = { state: 'skipped' as const, text: '이 기기에 더 최근 오버홀 기록이 있어 IT재고를 안 바꿨어요.' };
          if (w.spec) res.stockSpec = skipped;
          if (w.location) res.stockPlace = skipped;
          continue;
        }
        tasks.push({
          key: String(w.index),
          row: w.p.stock ?? null,
          missing: w.p.find === 'found' ? undefined : w.p.find === 'not_pc' || w.p.find === 'read_failed' ? w.p.find : 'not_found',
          record: { id: rec.id, specLabel: rec.spec_label, overhaulDate: rec.overhaul_date },
          judgement: judge(ctx, judgeRecordOf(rec), w.p.stock),
          location: w.location || undefined,
          spec: w.spec,
        });
      }
      const applied = await applyOverhaulStock(tasks, { stopAtMs: startedAt + FUNCTION_MAX_MS - OVERHAUL_MIN_REMAINING_MS });
      for (const o of applied.results) {
        const res = results.find((r) => String(r.index) === o.key);
        if (!res) continue;
        if (o.spec) res.stockSpec = o.spec;
        if (o.location) res.stockPlace = o.location;
      }
    }
    console.info(`${OVERHAUL_LOG_TAG} save`, results.length, results.filter((r) => r.saved === 'new' || r.saved === 'updated').length);
    return { ok: true, results };
  } catch (err) {
    return failFrom(err, 'save');
  }
}

// ───────── ③ 판 읽기 ─────────

function recordView(r: OverhaulSpecRow, workMinutes: Map<string, number> | null | undefined): OverhaulRecordView {
  return {
    id: r.id,
    assetId: r.asset_id,
    overhaulDate: r.overhaul_date,
    category: r.category,
    gubun: r.gubun,
    specLabel: r.spec_label,
    specUnknown: r.spec_unknown ?? [],
    macAddress: r.mac_address ?? '',
    worker: r.worker,
    source: r.source,
    rawFormat: r.raw_format,
    serialCheck: r.serial_check,
    mirrorState: r.mirror_state,
    mirrorNote: r.mirror_note,
    placedLocation: r.placed_location,
    placedAt: r.placed_at,
    stockSpecAt: r.stock_spec_at,
    voidedAt: r.voided_at,
    voidReason: r.void_reason,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    workMinutes: workMinutes?.get(r.id) ?? null,
  };
}

const SHEET_OFF: OverhaulSheetStatus = { state: 'off', message: '오버홀 시트 들여오기가 꺼져 있어요.', rows: 0, importable: 0, imported: 0, rawConflicts: 0 };

/**
 * 판 읽기 — 시트 들여오기(M7 — 모르는 줄이 OVERHAUL_IMPORT_AUTO_MAX 이하면 저절로, 앱 DB 만 씀)·되받기(M9)
 * + 위치 적기·사양 다름·확인 필요 목록 + 최근 기록. 화면 열 때·🔄 때만(자동 새로 고침 없음).
 */
export async function loadOverhaulBoard(): Promise<OverhaulBoardResult | MissingTable> {
  await requireUser();
  const g = await guard();
  if (g) return fail(g);
  try {
    if (!isSupabaseConfigured()) return fail('Supabase 설정이 없어요 — 관리자에게 알려 주세요.');
    const now = Date.now();
    const today = kstTodayOf(now);
    const sw = overhaulSheetSwitches();
    const [sheet, inv, index] = await Promise.all([
      sw.import || sw.mirror ? readOverhaulSheet() : Promise.resolve(null),
      readOverhaulInventory(),
      sw.import ? readOverhaulIndex() : Promise.resolve([]), // 지문 목록(약 1,050줄 × 가벼운 칸) — 들여오기 켰을 때만
    ]);

    // 시트 상태·들여오기·되받기
    let status: OverhaulSheetStatus = SHEET_OFF;
    let lines: OverhaulSheetLine[] = [];
    if (sheet && !sheet.ok) {
      status = { ...SHEET_OFF, state: sheet.code === 'header' ? 'header' : sheet.code === 'not_configured' ? 'off' : 'failed', message: sheet.message };
    } else if (sheet && sheet.ok) {
      lines = overhaulSheetLines(sheet.rows);
      status = { state: 'ok', message: '', rows: lines.length, importable: 0, imported: 0, rawConflicts: 0 };
      if (sw.import) {
        const plan = planOverhaulImport(lines, index);
        status.importable = plan.unknown.length;
        if (shouldAutoImport(plan)) {
          // macReady = 같은 요청에서 읽은 시트 R1 머리줄(2026-12-12) — 아니면 R(MAC IP) 칸은 안 읽음
          const run = await importOverhaulLines(plan, index, inv.pcByKey, OVERHAUL_IMPORT_AUTO_MAX, sheet.macReady);
          status.imported = run.imported;
          status.rawConflicts = run.rawConflicts;
          // 같은 날 다른 원문·값 문제 줄은 다음에도 남음(모르는 줄로 셈)
          status.importable = run.remaining + run.rawConflicts + run.failed;
          if (run.rawConflicts) status.message = `시트와 앱에 같은 기기·같은 날 다른 원문이 ${run.rawConflicts}줄 있어요 — 확인이 필요해요(들여오지 않았어요).`;
        } else if (plan.unknown.length) {
          status.message = `시트에 앱에 없는 줄이 ${plan.unknown.length}줄 있어요 — 📥 시트 기록 들여오기(한 번에 ${OVERHAUL_IMPORT_BATCH}줄)를 눌러 주세요.`;
        }
        await backfillFromSheet(plan);
      } else {
        status.message = '오버홀 시트 들여오기가 꺼져 있어요(읽기만).';
      }
    }

    // 판 대상 기기: 재고 쪽(임대중·판매·폐기 아님) 노트북·데스크탑 + 최근 기록 기기
    const recent = await readOverhaulRecent({ limit: RECENT_LIMIT, sinceYmd: addDays(today, -RECENT_DAYS) });
    const candidates = new Map<string, Asset>();
    for (const [key, a] of inv.pcByKey) {
      if (OUT_OF_STOCK.has(locationStatusOf(a))) continue;
      candidates.set(key, a);
    }
    for (const r of recent) {
      const a = r.asset_key ? inv.pcByKey.get(r.asset_key) : undefined;
      if (a) candidates.set(r.asset_key, a);
    }
    const latest = await readOverhaulLatestByKeys([...candidates.keys()]);
    const withRecord = [...latest.entries()].flatMap(([key, rec]) => {
      const a = candidates.get(key);
      return a ? [{ key, rec, a }] : [];
    });
    const ctx = await loadJudgeCtx(inv, withRecord.map((x) => x.a), today);
    const sheetRows = sheet?.ok ? sheet.rows : [];
    const showBottom = sheet?.ok === true && sw.mirror; // 거울 전환기에만(IT재고 O~Y 가 시트 맨 아래 줄을 봄 — M12)

    const devices: OverhaulDeviceView[] = [];
    let waiting = 0;
    for (const { key, rec, a } of withRecord) {
      if (!isOverhaulPc(a.category)) continue;
      const j = judge(ctx, judgeRecordOf(rec), a);
      if (j.lists.waiting) waiting += 1;
      if (!j.lists.place && !j.lists.specDiff && !j.lists.check && !j.lists.rentedLater) continue;
      devices.push({
        assetId: a.assetId,
        category: a.category,
        model: a.model,
        gubun: a.gubunCode,
        location: a.location,
        stockSpecLabel: a.specLabel,
        recordId: rec.id,
        overhaulDate: rec.overhaul_date,
        worker: rec.worker,
        specLabel: rec.spec_label,
        serialRaw: rec.serial_raw,
        serial: j.serial,
        base: j.base,
        verdict: j.verdict,
        reshipped: j.reshipped,
        placeCheck: j.placeCheck,
        specDiffers: j.specDiffers,
        specToStockDefault: j.specToStockDefault,
        lists: j.lists,
        checkReasons: j.checkReasons,
        sheetBottomDiffers:
          showBottom &&
          sheetBottomDiffers(sheetRows, lines, key, rec.sheet_fingerprint ?? recordFingerprint({ assetId: rec.asset_id, overhaulDate: rec.overhaul_date, rawHash: rec.raw_hash }, sha256Hex)),
        shelfHints: j.lists.place ? shelfHints(inv.assets, a.category, a.gubunCode, OVERHAUL_SHELF_HINT_COUNT) : [],
      });
    }
    const mirrorPending = await countOverhaulMirrorPending();
    // 소요시간(칸이 없으면 null — 적기 숨김. 못 읽어도 판은 보여 줌)
    let workMinutes: Map<string, number> | null | undefined;
    try {
      workMinutes = await readOverhaulWorkMinutes(recent.map((r) => r.id));
    } catch {
      workMinutes = undefined;
    }
    // rented = 임대중인데 오버홀 기록이 더 늦은 기기(judge lists.rentedLater) — 타입엔 없는 덤 칸(화면은 devices 에서 직접 셈)
    const counts = {
      place: devices.filter((x) => x.lists.place).length,
      specDiff: devices.filter((x) => x.lists.specDiff).length,
      check: devices.filter((x) => x.lists.check).length,
      waiting,
      importable: status.importable,
      rented: devices.filter((x) => x.lists.rentedLater).length,
    };
    return {
      ok: true,
      readAt: new Date(now).toISOString(),
      sheet: status,
      inventoryFailed: inv.failedTabs,
      devices,
      recent: recent.map((r) => recordView(r, workMinutes)),
      mirrorPending,
      counts,
      workTimeColumn: workMinutes === null ? 'no_column' : workMinutes === undefined ? 'read_failed' : 'ready',
    };
  } catch (err) {
    return failFrom(err, 'board');
  }
}

/** 📥 시트 기록 들여오기 — 한 번에 OVERHAUL_IMPORT_BATCH 줄(시트 위에서부터, 앱 DB 만 씀) */
export async function importOverhaulSheet(): Promise<OverhaulImportResult | MissingTable> {
  await requireUser();
  const g = await guard();
  if (g) return fail(g);
  try {
    if (!overhaulSheetSwitches().import) return fail('오버홀 시트 들여오기가 꺼져 있어요.');
    const [sheet, inv, index] = await Promise.all([readOverhaulSheet(), readOverhaulInventory(), readOverhaulIndex()]);
    if (!sheet.ok) return fail(sheet.message);
    const plan = planOverhaulImport(overhaulSheetLines(sheet.rows), index);
    const run = await importOverhaulLines(plan, index, inv.pcByKey, OVERHAUL_IMPORT_BATCH, sheet.macReady);
    return { ok: true, imported: run.imported, linked: run.linked, rawConflicts: run.rawConflicts, failed: run.failed, remaining: run.remaining };
  } catch (err) {
    return failFrom(err, 'import');
  }
}

// ───────── ④ 위치 적기 ─────────

/** 위치 적기 — 기기마다 IT재고 J(+ ☑ 면 B). 서버가 판정·위치 검사를 다시(apply.ts). 한 번에 OVERHAUL_STOCK_MAX_DEVICES 대 */
export async function placeOverhaulDevices(input: OverhaulPlaceInput): Promise<OverhaulPlaceResult | MissingTable> {
  await requireUser();
  const startedAt = Date.now();
  const g = await guard();
  if (g) return fail(g);
  try {
    const list = (Array.isArray(input?.devices) ? input.devices : [])
      .map((d) => ({ assetId: str(d?.assetId, OVERHAUL_FIELD_MAX.asset_id), location: str(d?.location, 60), spec: d?.spec === true }))
      .filter((d) => d.assetId);
    if (!list.length) return fail('위치를 적을 기기를 골라 주세요.');
    const seen = new Set<string>();
    const devices = list.filter((d) => {
      const k = overhaulAssetKey(d.assetId);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const over = devices.slice(OVERHAUL_STOCK_MAX_DEVICES);
    const work = devices.slice(0, OVERHAUL_STOCK_MAX_DEVICES);

    const today = kstTodayOf(startedAt);
    const inv = await readOverhaulInventory();
    const found = work.map((d) => ({ d, f: findOverhaulDevice(inv, d.assetId) }));
    const latest = await readOverhaulLatestByKeys(work.map((d) => overhaulAssetKey(d.assetId)));
    const ctx = await loadJudgeCtx(inv, found.flatMap((x) => (x.f.asset ? [x.f.asset] : [])), today);

    const tasks: OverhaulStockTask[] = found.map(({ d, f }) => {
      const rec = latest.get(overhaulAssetKey(d.assetId)) ?? null;
      return {
        key: d.assetId,
        row: f.asset ?? null,
        missing: f.find === 'found' ? undefined : f.find === 'not_pc' || f.find === 'read_failed' ? f.find : 'not_found',
        record: rec ? { id: rec.id, specLabel: rec.spec_label, overhaulDate: rec.overhaul_date } : null,
        judgement: rec ? judge(ctx, judgeRecordOf(rec), f.asset) : null,
        location: d.location || undefined, // 빈 위치 = 위치는 안 씀(사양 ☑ 만 가능)
        spec: d.spec,
      };
    });
    const applied = await applyOverhaulStock(tasks, { stopAtMs: startedAt + FUNCTION_MAX_MS - OVERHAUL_MIN_REMAINING_MS });
    const stoppedRes: StockResult = { state: 'stopped', text: `한 번에 ${OVERHAUL_STOCK_MAX_DEVICES}대까지예요 — 남은 기기는 다시 눌러 주세요.` };
    const results = [
      ...applied.results.map((o) => ({
        assetId: o.key,
        location: o.location ?? { state: 'skipped' as const, text: '위치를 안 적었어요.' },
        ...(o.spec ? { spec: o.spec } : {}),
      })),
      ...over.map((d) => ({ assetId: d.assetId, location: stoppedRes, ...(d.spec ? { spec: stoppedRes } : {}) })),
    ];
    return { ok: true, results, stopped: applied.stopped + over.length };
  } catch (err) {
    return failFrom(err, 'place');
  }
}

// ───────── ⑤ 거울 다시·기록 취소 ─────────

/** 🔁 다시 적기 — 못 적은 기록(pending·error·5분 넘은 writing·conflict). ids 를 주면 그 기록만 */
export async function retryOverhaulMirror(input: OverhaulRetryMirrorInput): Promise<OverhaulRetryMirrorResult | MissingTable> {
  await requireUser();
  const g = await guard();
  if (g) return fail(g);
  try {
    const ids = Array.isArray(input?.ids) ? input.ids.map(parseUuid).filter((v): v is string => v !== null).slice(0, 200) : undefined;
    const run = await runOverhaulMirror({ ids, includeConflict: true });
    if (run.state === 'off') return fail(run.message);
    if (run.state === 'blocked') return fail(run.message);
    return { ok: true, ...run.counts };
  } catch (err) {
    return failFrom(err, 'mirror');
  }
}

/** 기록 취소(M19 — 진짜 삭제 없음, 이유 필수). 시트에 이미 쓴 줄은 안 지움(sheetRowLeft) */
export async function voidOverhaulRecord(input: OverhaulVoidInput): Promise<OverhaulVoidResult | MissingTable> {
  await requireUser();
  const g = await guard();
  if (g) return fail(g);
  try {
    const id = parseUuid(input?.id);
    if (!id) return fail('기록을 찾지 못했어요.');
    const updatedAt = typeof input?.updatedAt === 'string' ? input.updatedAt : '';
    if (!updatedAt) return fail('기록을 다시 읽은 뒤 해 주세요.');
    const reason = str(input?.reason, OVERHAUL_FIELD_MAX.void_reason);
    if (!reason) return fail('취소 이유를 적어 주세요.');
    const by = str(input?.by, OVERHAUL_FIELD_MAX.voided_by);
    if (!by) return fail('이름을 적어 주세요.');
    const res = await voidOverhaulRecordRow({ id, updatedAt, by, reason });
    if (res.kind === 'not_found') return fail('기록을 찾지 못했어요.');
    if (res.kind === 'conflict') return { ok: false, error: '그 사이 기록이 바뀌었어요(또는 이미 취소됨) — 다시 읽은 뒤 해 주세요.', conflict: true };
    const r = res.row;
    return { ok: true, sheetRowLeft: r.sheet_fingerprint !== null || r.mirror_state === 'done' || r.mirror_state === 'conflict' || r.mirror_state === 'writing' };
  } catch (err) {
    return failFrom(err, 'void');
  }
}

// ───────── ⑥ 소요시간 적기·고치기(최근 기록) ─────────

/** 최근 기록 소요시간 적기·고치기·지우기(빈 칸) — 앱 DB 한 칸만(시트·IT재고 안 씀). updated_at 조건부 */
export async function setOverhaulWorkTime(input: OverhaulWorkTimeInput): Promise<OverhaulWorkTimeResult | MissingTable> {
  await requireUser();
  const g = await guard();
  if (g) return fail(g);
  try {
    const id = parseUuid(input?.id);
    if (!id) return fail('기록을 찾지 못했어요.');
    const updatedAt = typeof input?.updatedAt === 'string' ? input.updatedAt : '';
    if (!updatedAt) return fail('기록을 다시 읽은 뒤 해 주세요.');
    const wt = parseWorkTime(typeof input?.text === 'string' ? input.text : '');
    if (!wt.ok) return fail(`소요시간 — ${wt.error}`);
    const res = await setOverhaulWorkMinutes(id, wt.minutes, updatedAt);
    if (res.kind === 'ok') return { ok: true, minutes: wt.minutes, updatedAt: res.updatedAt };
    if (res.kind === 'no_column') return { ok: false, error: WORK_TIME_NO_COLUMN_TEXT, noColumn: true };
    if (res.kind === 'conflict') return { ok: false, error: '그 사이 기록이 바뀌었어요 — 🔄 다시 읽은 뒤 적어 주세요.', conflict: true };
    return fail('기록을 찾지 못했어요(취소됐을 수 있어요).');
  } catch (err) {
    return failFrom(err, 'work_time');
  }
}

// ───────── ⑦ IT 재고 자산 상세에서 MAC 보기 ─────────

/**
 * 자산 상세(components/AssetDetailModal)에서 보여 줄 MAC — 그 기기의 가장 최근 오버홀 기록 한 줄.
 * 앱 DB 만 읽음(시트·IT재고 읽기 0, 쓰기 0). 표·칸이 없거나 읽기가 실패하면 빈 값으로 — 상세 화면을 막지 않음.
 */
export async function getAssetOverhaulMac(assetId: string): Promise<OverhaulAssetMac> {
  await requireUser();
  const none: OverhaulAssetMac = { mac: '', at: null };
  if (await guard()) return none;
  const key = overhaulAssetKey(typeof assetId === 'string' ? assetId : '');
  if (!key || !isSupabaseConfigured()) return none;
  try {
    const row = (await readOverhaulLatestByKeys([key])).get(key);
    if (!row) return none;
    return { mac: String(row.mac_address ?? ''), at: row.overhaul_date ?? null };
  } catch {
    return none;
  }
}
